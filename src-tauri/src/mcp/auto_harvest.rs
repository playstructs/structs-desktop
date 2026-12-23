//! Native auto-harvest loop — periodically re-mines (and optionally re-refines)
//! the team's structs WITHOUT the agent having to ask. The key efficiency idea:
//! after each mine/refine the PoW anchor resets and the next proof is
//! expensive until it re-ages, so we only kick off a task once a struct's
//! CURRENT difficulty has decayed to ≤ a configurable threshold. The threshold
//! is the aggressiveness knob — higher = harvest sooner (cheaper-but-not-free
//! proofs), lower = wait for near-instant proofs. Settable via
//! `structs_players harvest`.
//!
//! Same loop drives MINE (extractors, type 14) and REFINE (refineries, type 16,
//! only when they hold stored ore) — refining is dormant until productive
//! players build refineries, but supported.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::hasher::types::{now_millis, TaskParams, TaskRegistry};
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_harvest.json";
// The roster sweep's per-player cycle ETA model. The harvest scan itself
// takes each rig's range from the chain's struct-type catalogue (mirror).
pub const MINE_TARGET: u64 = 14_000;
pub const REFINE_TARGET: u64 = 28_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoHarvestConfig {
    /// Master on/off. Off by default — the operator opts in (it auto-signs txs).
    pub enabled: bool,
    /// Kick off a task once the struct's current difficulty is ≤ this. Higher =
    /// more aggressive (mine sooner, pricier proof); lower = wait for cheaper.
    /// ~10 ≈ harvest ~6h after the last cycle; ~1 ≈ near-instant (~23h). Default
    /// 4 is deliberately patient: each proof is far cheaper (difficulty is
    /// exponential work), so one GPU can carry a much larger vplayer fleet.
    pub difficulty_threshold: u64,
    /// The same bar for refining alone. `None` = as for mining.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refine_threshold: Option<u64>,
    /// Minimum seconds between scans (the loop is invoked far more often but
    /// throttles to this). 60 = every minute.
    ///
    /// A long interval does NOT reduce work, it only DELAYS it: ripeness is
    /// decided per struct by `difficulty_threshold`, so a scan that finds
    /// nothing ripe is cheap, and one that finds ripe work should act on it
    /// now rather than leave proofs aging for another half hour. The cost of
    /// scanning is bounded elsewhere — the mined-out guard skips drained
    /// planets, and the tx gate bounds signing pressure — so the interval is
    /// free to be short. It was raised to 1800 while runaway futile mining was
    /// being diagnosed; with that cause fixed, throttling the scan is just lost
    /// production, most visibly right after launch when a backlog is waiting.
    pub interval_secs: u64,
    /// Also auto-refine refineries that hold stored ore.
    pub refine: bool,
    /// Also harvest the PRIMARY player's structs (default just the vplayers).
    pub include_primary: bool,
    /// When a vplayer's planet is mined out (planet ore = 0), auto-explore a fresh
    /// planet so mining/production can continue. The old planet's structs are
    /// destroyed on explore (chain), and auto-build rebuilds the extractor (+
    /// refinery for productive) on the new planet. On by default: a mined-out
    /// planet produces nothing, so leaving it is the only way the economy keeps
    /// running; the rebuild is the price of that, not a reason to sit idle.
    pub auto_explore: bool,
}

impl Default for AutoHarvestConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            difficulty_threshold: 4,
            refine_threshold: None,
            interval_secs: 60,
            refine: true,
            include_primary: false,
            auto_explore: true,
        }
    }
}

impl AutoHarvestConfig {
    /// The levels for mining and for refining.
    pub fn aims(&self) -> (u64, u64) {
        (self.difficulty_threshold, self.refine_threshold.unwrap_or(self.difficulty_threshold))
    }
    pub fn aim(&self, kind: crate::mcp::types::TaskType) -> u64 {
        if kind == crate::mcp::types::TaskType::Refine { self.aims().1 } else { self.aims().0 }
    }
}

static CONFIG: LazyLock<RwLock<AutoHarvestConfig>> = LazyLock::new(|| RwLock::new(load()));
/// Players whose explore the chain refuses.
static EXPLORE_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(10.0 * 60_000.0, 2.0 * 3_600_000.0));
static LAST_SCAN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static HARVESTING: AtomicBool = AtomicBool::new(false);

fn load() -> AutoHarvestConfig {
    crate::mcp::config_store::load_config(FILENAME)
}

pub fn get() -> AutoHarvestConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}

pub fn set(cfg: AutoHarvestConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    crate::mcp::config_store::save_config(FILENAME, &cfg);
}

/// Is work aged `age` against `difficulty_target` ripe at the threshold?
/// The chain's own integer curve (mirror::rules).
pub fn is_ripe(age: u64, difficulty_target: u64, threshold: u64) -> bool {
    crate::mirror::rules::difficulty(age, difficulty_target) <= threshold
}

/// The anchor age at which work becomes ripe at the threshold: the exact
/// inverse of the chain's curve (mirror::rules::ready_age). Used by the
/// roster sweep for per-player cycle ETAs.
pub fn ripe_age(difficulty_target: u64, threshold: u64) -> u64 {
    crate::mirror::rules::ready_age(difficulty_target, threshold).unwrap_or(difficulty_target)
}

/// One ripe rig the mirror says the chain will accept work from.
#[derive(Clone, Debug, PartialEq)]
pub struct Pick {
    pub struct_id: String,
    pub kind: crate::mcp::types::TaskType,
    pub anchor: u64,
    /// The struct TYPE's own difficulty range, from the chain's catalogue.
    pub range: u64,
    pub planet: String,
}

/// What a scan does, decided from the mirror's forecasts.
#[derive(Debug, Default)]
pub struct Plan {
    /// Ripe, accepted work per owner.
    pub picks: std::collections::HashMap<String, Vec<Pick>>,
    /// Owners whose extractor stands on a planet with no buried ore — the
    /// chain's own `empty` refusal, and the cue to explore.
    pub mined_out: std::collections::HashSet<String>,
    /// Ripe-or-blocked work NOT started, by the reason the chain would give.
    pub skipped: std::collections::BTreeMap<&'static str, u64>,
    /// The first height any WAITING work ripens at — when this loop next has
    /// something to start (the scheduler wakes it then).
    pub next_due: Option<u64>,
    /// Mined-out owners with no ore left to refine: they can explore now.
    pub explore_ready: usize,
    /// Who those are — the only players whose explore is checked live.
    pub explore_ready_owners: std::collections::HashSet<String>,
    /// Owners with an Ore Refinery standing (any refine forecast). A worker
    /// without one can never drain its pile, so the drained-only explore
    /// rule does not apply to it.
    pub has_refinery: std::collections::HashSet<String>,
}

impl Plan {
    /// Drop explore-ready owners that still hold ore they must refine first.
    pub fn hold_back_unrefined(&mut self, holds_ore: impl Fn(&str) -> bool) {
        self.explore_ready_owners.retain(|o| !holds_ore(o));
        self.explore_ready = self.explore_ready_owners.len();
    }
}

/// Whether a pick is already being worked: a task for the struct is queued or
/// grinding (completed ones linger in the registry — those may re-issue), or
/// a proof for this exact cycle is solved and waiting to be signed (the
/// chain's clock stays put until it lands, so it still looks ripe — see
/// hasher::PENDING_COMPLETIONS).
fn already_queued(registry: &TaskRegistry, pick: &Pick) -> bool {
    let queued = registry
        .tasks
        .get(&pick.struct_id)
        .is_some_and(|t| matches!(t.snapshot().status.as_str(), "running" | "waiting" | "starting"));
    queued || crate::hasher::completion_in_flight(&pick.struct_id) == Some(pick.anchor)
}

/// Turn forecasts into a scan plan. Pure. Work is started only when the
/// forecast is READY: ripe at the execution height and every precondition the
/// chain checks met. Blocked work is counted by the blocking rule; work with
/// an undecidable precondition is counted as `unsure` and not hashed — GPU
/// time is never spent on a proof the chain may refuse for a reason we can
/// already see.
pub fn plan(forecasts: &[crate::mirror::forecast::Forecast], may_refine: impl Fn(&str) -> bool) -> Plan {
    use crate::mirror::forecast::{CheckState, Kind, Status};
    use crate::mcp::types::TaskType;
    let mut out = Plan::default();
    // Owners whose refinery still has ore to work through: not explore-ready.
    let mut still_refining: std::collections::HashSet<&str> = std::collections::HashSet::new();
    for f in forecasts {
        if f.kind == Kind::Refine {
            out.has_refinery.insert(f.owner.clone());
        }
        let kind = match f.kind {
            Kind::Mine => TaskType::Mine,
            Kind::Refine if may_refine(&f.owner) => TaskType::Refine,
            _ => continue,
        };
        if kind == TaskType::Mine
            && f.checks.iter().any(|c| c.rule == "empty" && c.state == CheckState::Blocked && c.exact)
        {
            out.mined_out.insert(f.owner.clone());
        }
        if kind == TaskType::Refine && !f.checks.iter().any(|c| c.rule == "ore" && c.state == CheckState::Blocked) {
            still_refining.insert(f.owner.as_str());
        }
        match f.status {
            Status::Waiting => {
                if let Some(h) = f.ready_height {
                    out.next_due = Some(out.next_due.map_or(h, |d: u64| d.min(h)));
                }
            }
            Status::Blocked => {
                for c in f.checks.iter().filter(|c| c.state == CheckState::Blocked) {
                    *out.skipped.entry(c.rule).or_insert(0) += 1;
                }
            }
            Status::Uncertain => *out.skipped.entry("unsure").or_insert(0) += 1,
            Status::Ready => {
                let Some(planet) = f.planet.clone() else { continue };
                if f.anchor == 0 {
                    *out.skipped.entry("no_clock").or_insert(0) += 1;
                    continue;
                }
                out.picks.entry(f.owner.clone()).or_default().push(Pick {
                    struct_id: f.subject.clone(),
                    kind,
                    anchor: f.anchor,
                    range: f.range,
                    planet,
                });
            }
        }
    }
    out.explore_ready_owners = out.mined_out.iter().filter(|o| !still_refining.contains(o.as_str())).cloned().collect();
    out.explore_ready = out.explore_ready_owners.len();
    out
}


/// Invoked each sync tick (cheap when throttled). Scans owned extractors (and
/// refineries if enabled) and kicks off a PoW task for each ripe struct that
/// isn't already in flight. Fire-and-forget; errors are swallowed per struct.
/// `force` bypasses the interval throttle (manual trigger).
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
    // One scan at a time.
    if HARVESTING.swap(true, Ordering::SeqCst) {
        return;
    }
    let gen = RUN_GEN.load(Ordering::SeqCst);
    let run = crate::mcp::telemetry::LoopRun::start("auto_harvest");
    scan(app_handle, &cfg, &run).await;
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
    HARVESTING.store(false, Ordering::SeqCst);
}

/// Run generation: bumped by every watchdog reset. See auto_build::RUN_GEN —
/// a scan whose generation went stale must not clear the guard or report
/// liveness (a newer scan owns them).
static RUN_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

// PANIC-REFINE IS GONE, AND CANNOT COME BACK. It used to fire on a raid alarm
// to convert a seizable ore pile into unstealable Alpha before the raider took
// it. Chain v0.21.0 removed the opening: a planet under raid can neither mine
// nor refine, so a proof started on the alarm is refused no matter how fast we
// solve it. The call site was already retired; the body followed it here rather
// than sit around as a working-looking answer to "we're being raided".
// The defence that remains is combat, not economics — see auto_response.

/// Watchdog remediation: invalidate the wedged scan and clear the
/// single-flight guard so the next tick can scan again.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    HARVESTING.store(false, Ordering::SeqCst);
}

async fn scan(
    app_handle: &tauri::AppHandle,
    cfg: &AutoHarvestConfig,
    run: &Arc<crate::mcp::telemetry::LoopRun>,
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

    // (player_id, Some(vplayer index) | None for primary, capabilities).
    //
    // Refining and the explore precondition come from the player's PROFILE
    // rather than a role literal. The built-in profiles reproduce the old
    // reading exactly — bait never refines, because its ore pile IS the lure —
    // so nothing changes until an author says otherwise.
    let targets: Vec<(crate::mcp::types::PlayerId, Option<u32>, crate::mcp::profile::Capabilities)> =
        crate::mcp::virtual_players::collect_targets(cfg.include_primary)
            .into_iter()
            .filter(|(pid, _, _)| !crate::mcp::order_players::off("harvest", pid.as_str()))
            .map(|(pid, idx, role)| {
                let caps = crate::mcp::profile::for_player(
                    crate::mcp::virtual_players::profile_of(pid.as_str()).as_deref(),
                    role,
                )
                .capabilities;
                (pid, idx, caps)
            })
            .collect();

    // Keep the shared perception snapshot current (no-op if fresh or already
    // refreshing), and never fan out to the chain just because the launch
    // refresh has not landed yet (that was ~59k LCD requests per launch).
    crate::mcp::perception::maybe_refresh(&client);
    crate::mcp::loop_util::ensure_perception(&client, "auto_harvest", 120_000.0).await;
    crate::mcp::perception::resolve_pending(&client, 50).await;

    // ── WHAT TO HASH: the mirror decides. ──
    // One forecast over the whole team from the snapshot: the chain's own
    // rules — the planet's ore clock, the TYPE's own difficulty range, the
    // integer difficulty curve at the height a completion would execute — and
    // every precondition the chain checks beside them (offline, owner power,
    // no buried ore, no stored ore, under raid, mining/refining inactive).
    // Only work the chain would accept is started; anything blocked or
    // undecidable is counted, never hashed. This is where the futile-mining
    // and futile-refine guards now live, as the chain's rules rather than
    // hand-written skips.
    let owners: Vec<String> = targets.iter().map(|(p, _, _)| p.as_str().to_string()).collect();
    let opts = crate::mirror::forecast::Options { target: cfg.difficulty_threshold, ore: Some(cfg.aims()), within: None, project: false, verify: false };
    let Some(now) = crate::mirror::forecast_now(None, Some(&owners), &opts).await else {
        crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Notice, "no snapshot or chain clock yet — scan deferred");
        return;
    };
    let refiners: std::collections::HashSet<String> = targets
        .iter()
        .filter(|(_, _, caps)| cfg.refine && caps.refines)
        .map(|(p, _, _)| p.as_str().to_string())
        .collect();
    // B9: this scan's view of each cohort's wave; closed waves are logged.
    {
        let exec = crate::mirror::rules::earliest_execution(now.tip);
        let closed = WAVES.lock().unwrap_or_else(|p| p.into_inner()).observe(&now.forecasts, exec, now_millis(), |f| {
            f.kind == crate::mirror::forecast::Kind::Mine || refiners.contains(&f.owner)
        });
        for w in &closed {
            log_wave(w);
        }
    }
    let mut plan = plan(&now.forecasts, |owner| refiners.contains(owner));
    // A worker with no refinery has no refine forecast, so `plan` cannot
    // see its pile: on 0.1.507 five such workers sat "ready" every scan, kept
    // this loop waking each tick, and were refused live 25 of 25 times. The
    // snapshot's stored ore agreed with the chain on every read it was
    // measured against (`player_drained`), so it decides here; unknown
    // still goes to the live read.
    let has_refinery = plan.has_refinery.clone();
    plan.hold_back_unrefined(|owner| {
        refiners.contains(owner)
            && has_refinery.contains(owner)
            && crate::mcp::perception::with_snapshot(|s| s.grid_attr(owner, "ore")).flatten().is_some_and(|o| o > 0)
    });
    // Tell the scheduler when this loop next has work: the first waiting
    // rig's ripening height, and how many players can explore now.
    crate::mcp::schedule::report(
        "auto_harvest",
        plan.next_due,
        if cfg.auto_explore { plan.explore_ready } else { 0 },
        format!(
            "{} rigs ripe, {} explore-ready, skipped {:?}",
            plan.picks.values().map(Vec::len).sum::<usize>(),
            plan.explore_ready,
            plan.skipped
        ),
    );
    if !plan.skipped.is_empty() {
        let parts: Vec<String> = plan.skipped.iter().map(|(r, n)| format!("{r} {n}")).collect();
        crate::mcp::telemetry::tlog(
            "auto_harvest",
            crate::mcp::telemetry::Sev::Debug,
            format!("mirror: {} ripe, not started — {}", plan.picks.values().map(Vec::len).sum::<usize>(), parts.join(", ")),
        );
    }
    // Prove what each pick's last check reads — the rig's status and the
    // planet's clock — in ONE batch against a header the light client
    // verified. Unprovable facts fall back to the ordinary reads below.
    // Only picks this scan can actually start: one already queued or solved
    // is skipped below anyway, and proving it cost two RPC queries per pick
    // per scan (4,612 a minute with 2,306 refines queued on 2026-11-08).
    //
    // Behind an unbroken GRASS stream only one pick in PROOF_SAMPLE_EVERY is
    // proven (see verify::proof_sampling_allowed); the rest hash on the
    // snapshot's word and skip the re-verify below entirely.
    let sampling = crate::mcp::verify::proof_sampling_allowed();
    let mut trusted: std::collections::HashSet<String> = std::collections::HashSet::new();
    let facts: Vec<crate::mirror::verify::Fact> = plan
        .picks
        .values()
        .flatten()
        .filter(|p| !already_queued(&registry, p))
        .filter(|p| {
            if sampling && !crate::mcp::verify::take_proof_sample() {
                trusted.insert(p.struct_id.clone());
                return false;
            }
            true
        })
        .flat_map(|p| {
            use crate::mirror::verify::{Fact, Store};
            let clock = if p.kind == crate::mcp::types::TaskType::Mine { "blockStartOreMine" } else { "blockStartOreRefine" };
            [
                Fact { store: Store::Struct, attribute: "status", object: p.struct_id.clone() },
                Fact { store: Store::Planet, attribute: clock, object: p.planet.clone() },
            ]
        })
        .collect();
    let proven = Arc::new(crate::mirror::verify::prove_for("auto_harvest", &facts).await);
    let plan = Arc::new(plan);
    let trusted = Arc::new(trusted);

    // Fan out the per-player body with bounded concurrency so every player is
    // scanned in the same wave (≤ MAX_CONCURRENT_PLAYERS in flight) instead of
    // serially — the serial walk reached the tail cohort minutes late.
    let started = Arc::new(AtomicU32::new(0));
    let started_body = started.clone();
    let auto_explore = cfg.auto_explore;
    let app = app_handle.clone();
    let run_c = run.clone();
    let shared = Arc::new(cfg.clone());
    crate::mcp::loop_util::for_each_player_concurrent(
        targets,
        crate::mcp::capacity::reads_fanout(),
        move |(pid, idx_opt, caps)| {
            let app = app.clone();
            let cfg = shared.clone();
            let client = client.clone();
            let registry = registry.clone();
            let started = started_body.clone();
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
                run.players.fetch_add(1, Ordering::Relaxed);
                let mined_out = plan.mined_out.contains(pid.as_str());
                let explore_ready = plan.explore_ready_owners.contains(pid.as_str());
                for pick in plan.picks.get(pid.as_str()).into_iter().flatten() {
                    let sid = &pick.struct_id;
                    if already_queued(&registry, pick) {
                        WAVES.lock().unwrap_or_else(|p| p.into_inner()).note_tried(sid);
                        continue;
                    }
                    // ── CHAIN RE-VERIFY before committing GPU work. ──
                    // The forecast ran on the snapshot. The anchor and the
                    // rig's online state decide whether a proof can land (a
                    // wrong anchor is the futile-mining incident), so the two
                    // entities that decide this task are read from the chain
                    // now: one planet read + one struct read per ISSUED task.
                    // Both fold back into the snapshot. A disagreement is
                    // logged: it measures how far perception drifts.
                    let anchor = if trusted.contains(sid.as_str()) {
                        crate::mcp::verify::note_proof_skipped();
                        pick.anchor
                    } else {
                        use crate::mirror::verify::Store;
                        let clock = if pick.kind == crate::mcp::types::TaskType::Mine { "blockStartOreMine" } else { "blockStartOreRefine" };
                        let proven_status = proven.as_ref().as_ref().and_then(|b| b.get(Store::Struct, "status", sid));
                        let proven_clock = proven.as_ref().as_ref().and_then(|b| b.get(Store::Planet, clock, &pick.planet));
                        let (online, destroyed) = match proven_status {
                            Some(st) => (
                                st & crate::mcp::perception::status::ONLINE != 0,
                                st & crate::mcp::perception::status::DESTROYED != 0,
                            ),
                            None => {
                                let Ok(sid_t) = crate::mcp::types::StructId::parse(sid) else { continue };
                                let Ok(live_struct) = crate::mcp::verify::struct_state(&client, &sid_t).await else { continue };
                                (live_struct.online, live_struct.destroyed)
                            }
                        };
                        crate::mcp::verify::note_presign("presign_rig_online", true, online && !destroyed);
                        if !online || destroyed {
                            crate::mcp::telemetry::tlog(
                                "auto_harvest",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("perception drift: {sid} forecast online, chain says not — skipped"),
                            );
                            continue;
                        }
                        let live_anchor = match proven_clock {
                            Some(c) => crate::mcp::types::Block::new(c),
                            None => {
                                let Ok(planet_t) = crate::mcp::types::PlanetId::parse(&pick.planet) else { continue };
                                let Ok(a) = crate::mcp::verify::ore_anchor(&client, &planet_t, pick.kind).await else { continue };
                                a
                            }
                        };
                        let mut anchor = pick.anchor;
                        crate::mcp::verify::note_presign("presign_ore_clock", anchor, live_anchor.get());
                        if live_anchor.get() != anchor {
                            crate::mcp::telemetry::tlog(
                                "auto_harvest",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("perception drift: {sid} {} anchor {anchor} forecast vs {} on chain", pick.kind, live_anchor.get()),
                            );
                            anchor = live_anchor.get();
                            let exec = crate::mirror::rules::earliest_execution(now.tip);
                            let ripe = anchor != 0
                                && crate::mirror::rules::ready_height(anchor, pick.range, cfg.aim(pick.kind)).is_some_and(|h| h <= exec);
                            if !ripe || crate::hasher::completion_in_flight(sid) == Some(anchor) {
                                continue;
                            }
                        }
                        anchor
                    };
                    if !crate::mcp::loop_util::COMPLETION_BACKOFF.ready(sid) {
                        continue; // the chain refused this one's completion
                    }
                    let mut params = TaskParams::for_ore(sid, pick.kind.as_str(), anchor, pick.range);
                    // A level above the pool's own start is meant: grind from there.
                    let aim = cfg.aim(pick.kind);
                    if aim > crate::hasher::difficulty_start() {
                        params.difficulty_start = Some(aim);
                    }
                    if crate::hasher::start_hash_task_core(params, app.clone(), &registry).is_ok() {
                        WAVES.lock().unwrap_or_else(|p| p.into_inner()).note_tried(sid);
                        if let Some(idx) = idx_opt {
                            crate::hasher::register_vplayer_hash(sid.clone(), idx, pick.kind);
                        }
                        started.fetch_add(1, Ordering::Relaxed);
                        run.actions.fetch_add(1, Ordering::Relaxed);
                        // Debug, not Info: one line per struct per scan was
                        // 5,041 events/hour on a 750-player fleet.
                        crate::mcp::telemetry::tlog(
                            "auto_harvest",
                            crate::mcp::telemetry::Sev::Debug,
                            format!("{} {sid} (anchor {anchor}, range {}, aim {aim})", pick.kind, pick.range),
                        );
                    }
                }

                // ── Auto-explore when the planet is mined out (ore reserve = 0) ──
                // Explore a fresh planet so mining can continue. The chain only allows
                // explore when the planet is empty of ore, destroys the old planetary
                // structs (freeing 1-per-player), and migrates the fleet; auto-build then
                // rebuilds the extractor (+ refinery for productive) on the new planet.
                // VPLAYERS ONLY — never the primary/main player (its base must never be
                // auto-abandoned). Enforced by requiring a vplayer HD index below; the
                // primary has idx_opt == None and is always skipped here.
                // Exploring destroys ALL of the old planet's structs (incl. a PRODUCTIVE
                // worker's planetary Ore Refinery) and migrates the fleet; storedOre
                // carries over, and auto-build + auto-defend rebuild the new planet.
                //   • BAIT (`!may_refine`): explore as soon as the planet is mined out.
                //   • WORKERS (`may_refine`): explore only once FULLY drained — planet out
                //     AND not mid-refine AND storedOre refined to ~0 — so we never destroy
                //     the refinery mid-cycle or strand un-refined ore (refine-it-all-first;
                //     Alpha survives explore, the refinery rebuilds on the new planet).
                if auto_explore {
                    // The mirror found this player's extractor on a planet
                    // with no buried ore — the chain's own `empty` refusal.
                    if let (true, Some(idx)) = (mined_out, idx_opt) {
                        // The planet to judge is the player's CURRENT planet from
                        // the CHAIN, not the extractor's location. After an
                        // explore the rig can linger on the old, drained planet
                        // (and the snapshot's player row still points there
                        // until refresh), so keying off the struct re-signed
                        // explores every scan for six minutes — each one a
                        // wasted sign slot and a chain reject ("new planet
                        // cannot be explored while current planet has ore").
                        // One chain read; this is the pre-sign verify for explore.
                        // LIVE (guild → LCD), never the snapshot: the snapshot moved
                        // players only at refresh until the fleet_arrive arm landed,
                        // and 59 explores a day were signed against the planet the
                        // player had already left.
                        //
                        // But only once the MIRROR says the explore is due:
                        // mined out with nothing left to refine. On
                        // 2026-11-08 this pair of live reads ran ~960 times a
                        // minute — every mined-out worker, every scan, most of
                        // them still refining their stored pile — and agreed
                        // with the snapshot 9,098 times out of 9,098, for 41
                        // explores. (A first cut re-derived "due" from the
                        // snapshot's stored-ore field in this scan and
                        // signed no explores at all while the mirror counted
                        // five ready.) The live read still confirms right
                        // before the sign, and `explore_ready` in
                        // verify.live_reads counts a ready the chain refuses.
                        // 0.1.506 also re-checked every held-back player live
                        // each 5 min: 8,295 checks over 42 min, 100% agreement
                        // with the snapshot, and the launch sweep of ~1,014
                        // held-back players found none due — dropped.
                        if !explore_ready {
                            return;
                        }
                        let Ok(live_player) = crate::mcp::verify::player_view_live(&client, &pid).await else { return };
                        let Some(planet_id) = live_player.planet_id.clone() else {
                            return;
                        };
                        // unknown → don't explore
                        let planet_ore = crate::mcp::verify::planet_ore_live(&client, &planet_id).await.unwrap_or(1.0);
                        // Workers explore only once fully drained: stored ore <= 0 means
                        // every ore has been refined to Alpha (which survives explore).
                        // stored_ore already counts ore committed to an active refine cycle,
                        // so this alone prevents stranding — no separate "mid-refine" flag is
                        // needed. (That flag plus a residual sliver of un-refined ore was the
                        // deadlock that pinned mined-out workers: refine couldn't clear the
                        // ore because its cycle looked "stale", and the leftover ore then
                        // blocked the explore. With refines completing, the ore drains to 0
                        // and the worker moves on.)
                        // A worker with no refinery can never drain its pile (on
                        // 0.1.508, 1-2154..1-2158: all four land slots hold an
                        // extractor and bunkers), and stored ore carries over an
                        // explore — so for it, mined out is enough. Still
                        // vplayers only: the primary never reaches this branch.
                        let drained_only = caps.explore_when_drained_only && plan.has_refinery.contains(pid.as_str());
                        let due = explore_due(planet_ore, live_player.stored_ore, drained_only);
                        crate::mcp::verify::note_explore_ready(due);
                        if due && EXPLORE_BACKOFF.ready(pid.as_str()) {
                            let res = crate::mcp::tx_retry::sign_with_retry(
                                &app,
                                idx,
                                "/structs.structs.MsgPlanetExplore",
                                serde_json::json!({ "playerId": pid, "name": crate::mcp::planet_namer::generate() }),
                                crate::mcp::types::Context::player_action("auto_harvest", &pid),
                            )
                            .await;
                            match res {
                                Ok(_) => {
                                    // Planet changed → bust the owned-cache so threat
                                    // detection re-resolves this player's new planet.
                                    crate::mcp::virtual_players::invalidate_owned(pid.as_str());
                                    // The snapshot's player row now points at a
                                    // planet that no longer exists for this player
                                    // and nothing streams the new id: read from the
                                    // chain for this player until the next refresh.
                                    crate::mcp::perception::forget_player(pid.as_str());
                                    run.actions.fetch_add(1, Ordering::Relaxed);
                                    crate::mcp::telemetry::tlog(
                                        "auto_harvest",
                                        crate::mcp::telemetry::Sev::Notice,
                                        format!("explored (planet {} mined out) for {}", planet_id, pid),
                                    );
                                    crate::mcp::feed::report(
                                        crate::mcp::feed::FeedLine::order("Harvest", format!("{} explored to a fresh planet ({} mined out)", pid, planet_id))
                                            .about(crate::mcp::feed::Ref::player(pid.as_str()))
                                            .naming(crate::mcp::feed::Ref::place(planet_id.as_str()))
                                            .sev(crate::mcp::feed::Severity::Notice),
                                    );
                                }
                                Err(e) => {
                                    run.errors.fetch_add(1, Ordering::Relaxed);
                                    if !crate::mcp::tx_retry::worth_retrying_soon(&e) {
                                        EXPLORE_BACKOFF.fail(pid.as_str());
                                    }
                                    crate::mcp::telemetry::tlog(
                                        "auto_harvest",
                                        crate::mcp::telemetry::Sev::Warn,
                                        format!("explore failed for {pid}: {e}"),
                                    );
                                }
                            }
                        }
                    }
                }
            }
        },
    )
    .await;
    let started = started.load(Ordering::Relaxed);
    if started > 0 {
        crate::mcp::telemetry::tlog(
            "auto_harvest",
            crate::mcp::telemetry::Sev::Info,
            format!("started {} task(s)", started),
        );
        crate::mcp::feed::report(
            crate::mcp::feed::FeedLine::order("Harvest", format!("started {} mine/refine task(s)", started))
                .about(crate::mcp::feed::Ref::system("hashing", "Hashing"))
                .sev(crate::mcp::feed::Severity::Info),
        );
    }
}

/// May this player explore now? The planet must be out of ore; a worker
/// (`drained_only`) must also have refined its stored pile to nothing. Pure —
/// asked of the chain right before the sign.
fn explore_due(planet_ore: f64, stored_ore: f64, drained_only: bool) -> bool {
    planet_ore <= 0.0 && (!drained_only || stored_ore <= 0.0)
}

// ── The harvest wave log (r24 B9) ───────────────────────────────────────────
//
// A cohort's wave is the set of rigs whose ore clocks ripen together. Each
// scan, every mine (and wanted refine) forecast whose ripe height has come
// joins the open wave of its kind that ripened within WAVE_SPAN blocks of it,
// or opens one. A rig LANDED when its planet's clock moved past the anchor it
// ripened on (the chain restarted it: the proof was signed and included).
// WAVE_SETTLE blocks after its span the wave closes and is logged to
// telemetry (`harvest_wave`): its block, rigs, landings, and for every rig
// short its cause, read from the chain's own checks on the last scan that saw
// it (mined out · under raid · owner offline · rig offline · …). A rig the
// chain would have accepted that never landed is `hasher idle` (no proof was
// started for it) or `proof not landed` (one was). A rig with no check to go
// on is counted short with no cause: never a guess.

/// Rigs ripening within this many blocks of a wave's first ride with it.
pub const WAVE_SPAN: u64 = 600;
/// Blocks after the span before a wave is closed and logged.
pub const WAVE_SETTLE: u64 = 600;
/// The telemetry component the log is written under.
pub const WAVE_COMPONENT: &str = "harvest_wave";

#[derive(Clone, Debug, PartialEq)]
pub struct WaveRig {
    pub owner: String,
    pub planet: Option<String>,
    pub anchor: u64,
    pub due: u64,
    pub landed: bool,
    /// A proof task was started (or found running) for this rig's cycle.
    pub tried: bool,
    /// The last scan's word: `None` = ready (every check met), `Some(rule)`
    /// = the chain's blocking rule, `Some("")` = undecided.
    pub blocked: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Wave {
    pub kind: &'static str,
    /// The block its first rig ripened at.
    pub block: u64,
    pub opened_ms: f64,
    pub rigs: std::collections::BTreeMap<String, WaveRig>,
}

/// A closed wave, as logged.
#[derive(Clone, Debug, PartialEq)]
pub struct WaveLog {
    pub kind: &'static str,
    pub block: u64,
    pub rigs: usize,
    pub landed: usize,
    /// Short rigs by cause (the chain's words).
    pub causes: std::collections::BTreeMap<&'static str, usize>,
    /// Short rigs with nothing to go on.
    pub unread: usize,
    /// `(rig, owner, cause)` for each short rig.
    pub short: Vec<(String, String, Option<&'static str>)>,
}

impl WaveLog {
    /// `Mine wave at block 2,593,984 · 36 rigs · 34 landed · 2 short:
    /// mined out 2`.
    pub fn words(&self) -> String {
        let kind = if self.kind == "mine" { "Mine" } else { "Refine" };
        let mut w = format!(
            "{kind} wave at block {} · {} rig{} · {} landed",
            crate::mcp::ticket::fmt_block(self.block),
            self.rigs,
            if self.rigs == 1 { "" } else { "s" },
            self.landed
        );
        let short = self.rigs - self.landed;
        if short > 0 {
            let mut parts: Vec<String> = self.causes.iter().map(|(c, n)| format!("{c} {n}")).collect();
            if self.unread > 0 {
                parts.push(format!("no cause read {}", self.unread));
            }
            w.push_str(&format!(" · {short} short: {}", parts.join(" · ")));
        }
        w
    }
}

/// The chain's refusal rule in the log's words.
pub fn cause_words(rule: &str) -> &'static str {
    match rule {
        "empty" | "complete" => "mined out",
        "under_raid" => "under raid",
        "player_offline" => "owner offline",
        "offline" | "not_mining" | "not_refining" => "rig offline",
        "destroyed" => "rig destroyed",
        "ore" => "no ore to refine",
        _ => "refused",
    }
}

/// The order the chain's checks are read in for a cause: the rig first, then
/// its owner, then the planet.
const CAUSE_ORDER: &[&str] = &["destroyed", "offline", "player_offline", "under_raid", "empty", "complete", "not_mining", "not_refining", "ore"];

#[derive(Default)]
pub struct WaveBook {
    open: Vec<Wave>,
    /// rig → the anchor already logged (a blocked rig stays due on the same
    /// anchor; it is told once).
    told: std::collections::HashMap<String, u64>,
    /// The first execution height observed: rigs that ripened long before
    /// it were not watched ripening and are not logged.
    since: Option<u64>,
}

impl WaveBook {
    /// One scan's forecasts at execution height `exec`. Answers the waves
    /// that closed. Pure.
    pub fn observe(
        &mut self,
        forecasts: &[crate::mirror::forecast::Forecast],
        exec: u64,
        now_ms: f64,
        wanted: impl Fn(&crate::mirror::forecast::Forecast) -> bool,
    ) -> Vec<WaveLog> {
        use crate::mirror::forecast::{CheckState, Kind, Status};
        let since = *self.since.get_or_insert(exec);
        let mut seen: std::collections::HashSet<&str> = std::collections::HashSet::new();
        for f in forecasts {
            let kind = match f.kind {
                Kind::Mine => "mine",
                Kind::Refine => "refine",
                _ => continue,
            };
            if !wanted(f) {
                continue;
            }
            seen.insert(f.subject.as_str());
            // A rig already riding a wave: did its clock move on?
            if let Some(r) = self.open.iter_mut().filter(|w| w.kind == kind).find_map(|w| w.rigs.get_mut(&f.subject)) {
                if f.anchor > r.anchor {
                    r.landed = true;
                } else if f.anchor == r.anchor && !r.landed {
                    r.blocked = match f.status {
                        Status::Ready => None,
                        Status::Blocked => CAUSE_ORDER
                            .iter()
                            .find(|rule| f.checks.iter().any(|c| c.rule == **rule && c.state == CheckState::Blocked))
                            .copied()
                            .or_else(|| f.checks.iter().find(|c| c.state == CheckState::Blocked).map(|c| c.rule)),
                        Status::Uncertain | Status::Waiting => r.blocked.or(Some("")),
                    };
                }
                continue;
            }
            let Some(due) = f.ready_height.filter(|h| *h <= exec) else { continue };
            if f.anchor == 0 || self.told.get(&f.subject) == Some(&f.anchor) {
                continue;
            }
            if due + WAVE_SPAN < since {
                self.told.insert(f.subject.clone(), f.anchor);
                continue;
            }
            let blocked = match f.status {
                Status::Ready => None,
                Status::Blocked => CAUSE_ORDER
                    .iter()
                    .find(|rule| f.checks.iter().any(|c| c.rule == **rule && c.state == CheckState::Blocked))
                    .copied()
                    .or_else(|| f.checks.iter().find(|c| c.state == CheckState::Blocked).map(|c| c.rule)),
                _ => Some(""),
            };
            let rig = WaveRig { owner: f.owner.clone(), planet: f.planet.clone(), anchor: f.anchor, due, landed: false, tried: false, blocked };
            match self.open.iter_mut().find(|w| w.kind == kind && w.block.abs_diff(due) <= WAVE_SPAN) {
                Some(w) => {
                    w.block = w.block.min(due);
                    w.rigs.insert(f.subject.clone(), rig);
                }
                None => {
                    let mut rigs = std::collections::BTreeMap::new();
                    rigs.insert(f.subject.clone(), rig);
                    self.open.push(Wave { kind, block: due, opened_ms: now_ms, rigs });
                }
            }
        }
        // A rig the snapshot no longer forecasts (destroyed, moved, left the
        // roster) has no check to read: its old word no longer stands.
        for r in self.open.iter_mut().flat_map(|w| w.rigs.iter_mut()).filter(|(id, r)| !r.landed && !seen.contains(id.as_str())).map(|(_, r)| r) {
            r.blocked = Some("");
        }
        let (done, open): (Vec<Wave>, Vec<Wave>) = std::mem::take(&mut self.open).into_iter().partition(|w| exec > w.block + WAVE_SPAN + WAVE_SETTLE);
        self.open = open;
        let mut out: Vec<WaveLog> = done.into_iter().map(|w| self.close(w)).collect();
        out.sort_by_key(|l| (l.block, l.kind));
        out
    }

    fn close(&mut self, w: Wave) -> WaveLog {
        let mut log = WaveLog { kind: w.kind, block: w.block, rigs: w.rigs.len(), landed: 0, causes: Default::default(), unread: 0, short: vec![] };
        for (id, r) in w.rigs {
            self.told.insert(id.clone(), r.anchor);
            if r.landed {
                log.landed += 1;
                continue;
            }
            let cause = match r.blocked {
                None if r.tried => Some("proof not landed"),
                None => Some("hasher idle"),
                Some("") => None,
                Some(rule) => Some(cause_words(rule)),
            };
            match cause {
                Some(c) => *log.causes.entry(c).or_insert(0) += 1,
                None => log.unread += 1,
            }
            log.short.push((id, r.owner, cause));
        }
        log
    }

    /// A proof task was started (or is running) for `rig`.
    pub fn note_tried(&mut self, rig: &str) {
        for w in self.open.iter_mut() {
            if let Some(r) = w.rigs.get_mut(rig) {
                r.tried = true;
            }
        }
    }

    /// Rigs riding open waves.
    pub fn open_rigs(&self) -> usize {
        self.open.iter().map(|w| w.rigs.len()).sum()
    }
}

static WAVES: LazyLock<Mutex<WaveBook>> = LazyLock::new(|| Mutex::new(WaveBook::default()));

/// Write one closed wave to telemetry.
fn log_wave(w: &WaveLog) {
    let sev = if w.landed == w.rigs { crate::mcp::telemetry::Sev::Info } else { crate::mcp::telemetry::Sev::Notice };
    crate::mcp::telemetry::tlog_kv(
        WAVE_COMPONENT,
        sev,
        w.words(),
        serde_json::json!({
            "kind": w.kind, "block": w.block, "rigs": w.rigs, "landed": w.landed,
            "short": w.rigs - w.landed, "causes": w.causes, "unread": w.unread,
            "short_rigs": w.short.iter().take(100).map(|(id, owner, c)| serde_json::json!({ "id": id, "owner": owner, "cause": c })).collect::<Vec<_>>(),
        }),
    );
}

/// The waves logged in the last `window_ms`, newest first (`{ts_ms,
/// message, kv}`). Blocking (SQLite).
#[allow(dead_code)] // read by Phase 5/6 (Industry's heartbeat, the Record and History)
pub fn wave_log(window_ms: f64) -> Result<Vec<serde_json::Value>, String> {
    crate::mcp::telemetry::query_events(&crate::mcp::telemetry::EventFilter {
        component: Some(WAVE_COMPONENT.into()),
        severity_min: None,
        since_ms: Some(now_millis() - window_ms),
        limit: 1000,
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn explore_is_due_only_on_a_drained_planet_and_pile() {
        use super::explore_due;
        assert!(explore_due(0.0, 0.0, true));
        assert!(!explore_due(0.0, 3.0, true), "a worker refines its pile first");
        assert!(explore_due(0.0, 3.0, false), "bait has no pile to protect");
        assert!(!explore_due(1.0, 0.0, false), "ore left on the planet");
        assert!(!explore_due(1.0, 0.0, true));
    }

    use super::*;

    #[test]
    fn default_is_off_and_aggressive_threshold() {
        let c = AutoHarvestConfig::default();
        assert!(!c.enabled);
        assert_eq!(c.difficulty_threshold, 4);
        assert!(c.refine);
        assert!(!c.include_primary);
        // Re-planeting a mined-out planet is how the economy keeps running;
        // the loop's explore branch itself skips the primary (no HD index).
        assert!(c.auto_explore);
    }

    #[test]
    fn ripe_age_inverts_difficulty_decay() {
        for threshold in [1u64, 4, 10, 32] {
            for target in [MINE_TARGET, REFINE_TARGET] {
                let a = ripe_age(target, threshold);
                assert!(is_ripe(a, target, threshold), "age {a} should be ripe (t={threshold})");
                assert!(
                    a < 3 || !is_ripe(a * 9 / 10, target, threshold),
                    "10% younger than {a} should not be ripe (t={threshold})"
                );
            }
        }
    }

    #[test]
    fn ripeness_tracks_difficulty_decay() {
        // Fresh anchor (age ≤ 1) → difficulty 64, never ripe at threshold 10.
        assert!(!is_ripe(1, MINE_TARGET, 10));
        // Fully aged (huge age) → difficulty 1, ripe even at threshold 1.
        assert!(is_ripe(100_000, MINE_TARGET, 1));
        // ~6h of aging (~3600 blocks) → difficulty ~10, ripe at the aggressive default.
        let d = crate::mirror::rules::difficulty(3600, MINE_TARGET);
        assert_eq!(is_ripe(3600, MINE_TARGET, 10), d <= 10);
        // Lower threshold (efficient) rejects the same partially-aged struct.
        assert!(!is_ripe(3600, MINE_TARGET, 1));
    }

    fn fc(kind: crate::mirror::forecast::Kind, sid: &str, owner: &str, status: crate::mirror::forecast::Status, checks: Vec<crate::mirror::forecast::Check>) -> crate::mirror::forecast::Forecast {
        crate::mirror::forecast::Forecast {
            kind,
            subject: sid.into(),
            owner: owner.into(),
            label: "rig".into(),
            planet: Some("2-1".into()),
            anchor: 100,
            range: 14_000,
            target: 4,
            ready_height: Some(200),
            blocks_away: Some(0),
            difficulty_now: Some(4),
            status,
            exact: true,
            checks,
        }
    }

    /// A mine forecast for the wave tests: `anchor`, ripe at `due`.
    fn rig(sid: &str, anchor: u64, due: u64, status: crate::mirror::forecast::Status, checks: Vec<crate::mirror::forecast::Check>) -> crate::mirror::forecast::Forecast {
        let mut f = fc(crate::mirror::forecast::Kind::Mine, sid, "1-1", status, checks);
        f.anchor = anchor;
        f.ready_height = Some(due);
        f
    }

    #[test]
    fn a_wave_that_lands_whole_is_logged_once_with_its_block_and_rigs() {
        use crate::mirror::forecast::Status;
        let mut b = super::WaveBook::default();
        let at = 2_593_984;
        // Cohort B ripens: three rigs within a few blocks.
        let ripe = vec![rig("5-1", 2_586_000, at, Status::Ready, vec![]), rig("5-2", 2_586_002, at + 2, Status::Ready, vec![]), rig("5-3", 2_586_005, at + 5, Status::Ready, vec![])];
        assert!(b.observe(&ripe, at + 6, 0.0, |_| true).is_empty());
        assert_eq!(b.open_rigs(), 3);
        b.note_tried("5-1");
        // Their proofs land: each planet's clock restarts.
        let landed = vec![rig("5-1", at + 40, at + 8_000, Status::Waiting, vec![]), rig("5-2", at + 41, at + 8_000, Status::Waiting, vec![]), rig("5-3", at + 45, at + 8_000, Status::Waiting, vec![])];
        assert!(b.observe(&landed, at + 100, 0.0, |_| true).is_empty(), "still settling");
        let logs = b.observe(&landed, at + super::WAVE_SPAN + super::WAVE_SETTLE + 1, 0.0, |_| true);
        assert_eq!(logs.len(), 1);
        let w = &logs[0];
        assert_eq!((w.kind, w.block, w.rigs, w.landed), ("mine", at, 3, 3));
        assert_eq!(w.words(), "Mine wave at block 2,593,984 · 3 rigs · 3 landed");
        assert!(b.observe(&landed, at + 5_000, 0.0, |_| true).is_empty(), "told once");
    }

    #[test]
    fn a_short_wave_carries_the_chains_cause_never_a_guess() {
        use crate::mirror::forecast::Status;
        let mut b = super::WaveBook::default();
        let at = 10_000;
        let first = vec![
            rig("5-1", 1_000, at, Status::Ready, vec![]),
            rig("5-2", 1_000, at, Status::Blocked, vec![blocked("empty")]),
            rig("5-3", 1_000, at, Status::Blocked, vec![blocked("player_offline"), blocked("under_raid")]),
            rig("5-4", 1_000, at, Status::Ready, vec![]),
            rig("5-5", 1_000, at, Status::Uncertain, vec![]),
            rig("5-6", 1_000, at, Status::Ready, vec![]),
        ];
        b.observe(&first, at + 1, 0.0, |_| true);
        b.note_tried("5-4");
        // 5-1 lands; 5-4's proof was started but never landed; nothing was
        // started for 5-6; 5-5 was never decided.
        let later = vec![
            rig("5-1", at + 30, at + 9_000, Status::Waiting, vec![]),
            rig("5-2", 1_000, at, Status::Blocked, vec![blocked("empty")]),
            rig("5-3", 1_000, at, Status::Blocked, vec![blocked("player_offline"), blocked("under_raid")]),
            rig("5-4", 1_000, at, Status::Ready, vec![]),
            rig("5-5", 1_000, at, Status::Uncertain, vec![]),
            rig("5-6", 1_000, at, Status::Ready, vec![]),
        ];
        let w = b.observe(&later, at + super::WAVE_SPAN + super::WAVE_SETTLE + 1, 0.0, |_| true).remove(0);
        assert_eq!((w.rigs, w.landed), (6, 1));
        assert_eq!(w.causes.get("mined out"), Some(&1));
        assert_eq!(w.causes.get("owner offline"), Some(&1), "the rig's owner is read before the planet");
        assert_eq!(w.causes.get("proof not landed"), Some(&1));
        assert_eq!(w.causes.get("hasher idle"), Some(&1));
        assert_eq!(w.unread, 1, "an undecided rig gets no cause");
        assert_eq!(w.words(), "Mine wave at block 10,000 · 6 rigs · 1 landed · 5 short: hasher idle 1 · mined out 1 · owner offline 1 · proof not landed 1 · no cause read 1");
        // The mined-out rig stays due on the same anchor: it is not told again.
        assert!(b.observe(&later, at + 5_000, 0.0, |_| true).is_empty());
        assert_eq!(b.open_rigs(), 0);
    }

    #[test]
    fn rigs_ripe_long_before_the_first_scan_and_unwanted_refines_are_not_waves() {
        use crate::mirror::forecast::{Kind, Status};
        let mut b = super::WaveBook::default();
        let mut bait = fc(Kind::Refine, "5-9", "1-7", Status::Ready, vec![]);
        bait.ready_height = Some(50_000);
        let old = rig("5-1", 1_000, 10_000, Status::Blocked, vec![blocked("empty")]);
        b.observe(&[old.clone(), bait.clone()], 50_000, 0.0, |f| f.kind == Kind::Mine);
        assert_eq!(b.open_rigs(), 0, "the 10,000 rig was not watched ripening; the bait never refines");
        // Waves of different kinds, or far apart, are separate.
        let a = rig("5-2", 49_000, 50_100, Status::Ready, vec![]);
        let mut r = fc(Kind::Refine, "5-3", "1-1", Status::Ready, vec![]);
        r.ready_height = Some(50_100);
        b.observe(&[a, r], 50_200, 0.0, |_| true);
        assert_eq!(b.open.len(), 2);
    }

    fn blocked(rule: &'static str) -> crate::mirror::forecast::Check {
        crate::mirror::forecast::Check { rule, state: crate::mirror::forecast::CheckState::Blocked, exact: true, detail: String::new() }
    }

    #[test]
    fn only_ready_work_is_started() {
        use crate::mirror::forecast::{Kind, Status};
        let f = vec![
            fc(Kind::Mine, "5-1", "1-1", Status::Ready, vec![]),
            fc(Kind::Mine, "5-2", "1-2", Status::Waiting, vec![]),
            fc(Kind::Mine, "5-3", "1-3", Status::Uncertain, vec![]),
            fc(Kind::Refine, "5-4", "1-1", Status::Blocked, vec![blocked("ore")]),
        ];
        let p = plan(&f, |_| true);
        assert_eq!(p.picks.len(), 1);
        assert_eq!(p.picks["1-1"][0].struct_id, "5-1");
        assert_eq!(p.picks["1-1"][0].range, 14_000, "the type's own range, not a constant");
        assert_eq!(p.skipped.get("ore"), Some(&1));
        assert_eq!(p.skipped.get("unsure"), Some(&1));
    }

    #[test]
    fn an_empty_planet_marks_the_owner_for_explore_and_is_never_hashed() {
        use crate::mirror::forecast::{Kind, Status};
        let p = plan(&[fc(Kind::Mine, "5-1", "1-9", Status::Blocked, vec![blocked("empty")])], |_| true);
        assert!(p.mined_out.contains("1-9"));
        assert!(p.picks.is_empty());
    }

    #[test]
    fn refining_follows_the_owners_profile() {
        use crate::mirror::forecast::{Kind, Status};
        let f = vec![fc(Kind::Refine, "5-4", "1-1", Status::Ready, vec![])];
        assert!(plan(&f, |_| false).picks.is_empty(), "bait never refines");
        assert_eq!(plan(&f, |_| true).picks["1-1"][0].kind, crate::mcp::types::TaskType::Refine);
    }

    #[test]
    fn a_clear_clock_is_never_hashed() {
        use crate::mirror::forecast::{Kind, Status};
        let mut f = fc(Kind::Mine, "5-1", "1-1", Status::Ready, vec![]);
        f.anchor = 0;
        let p = plan(&[f], |_| true);
        assert!(p.picks.is_empty());
        assert_eq!(p.skipped.get("no_clock"), Some(&1));
    }

    #[test]
    fn the_plan_reports_when_work_is_next_due_and_who_can_explore() {
        use crate::mirror::forecast::{Kind, Status};
        let mut waiting = fc(Kind::Mine, "5-1", "1-1", Status::Waiting, vec![]);
        waiting.ready_height = Some(900);
        let mut later = fc(Kind::Mine, "5-2", "1-2", Status::Waiting, vec![]);
        later.ready_height = Some(1_200);
        let f = vec![
            waiting,
            later,
            // 1-3: mined out, pile empty → can explore.
            fc(Kind::Mine, "5-3", "1-3", Status::Blocked, vec![blocked("empty")]),
            fc(Kind::Refine, "5-4", "1-3", Status::Blocked, vec![blocked("ore")]),
            // 1-4: mined out, still refining → not yet.
            fc(Kind::Mine, "5-5", "1-4", Status::Blocked, vec![blocked("empty")]),
            fc(Kind::Refine, "5-6", "1-4", Status::Waiting, vec![]),
        ];
        let p = plan(&f, |_| true);
        assert_eq!(p.next_due, Some(200), "the earliest waiting work (5-6's default 200)");
        assert_eq!(p.mined_out.len(), 2);
        assert_eq!(p.explore_ready, 1);
        // The set the scan checks live is exactly the drained one.
        assert!(p.explore_ready_owners.contains("1-3"));
        assert!(!p.explore_ready_owners.contains("1-4"), "still refining: no live read");
    }

    #[test]
    fn a_worker_without_a_refinery_holding_ore_is_not_ready() {
        use crate::mirror::forecast::{Kind, Status};
        // Both mined out, neither has a refine forecast (no refinery).
        let f = vec![
            fc(Kind::Mine, "5-1", "1-1", Status::Blocked, vec![blocked("empty")]),
            fc(Kind::Mine, "5-2", "1-2", Status::Blocked, vec![blocked("empty")]),
        ];
        let mut p = plan(&f, |_| true);
        assert_eq!(p.explore_ready, 2, "plan alone cannot see the pile");
        p.hold_back_unrefined(|o| o == "1-1");
        assert_eq!(p.explore_ready, 1);
        assert!(p.explore_ready_owners.contains("1-2"));
    }

    #[test]
    fn has_refinery_counts_every_refinery_even_for_bait() {
        use crate::mirror::forecast::{Kind, Status};
        let f = vec![
            fc(Kind::Mine, "5-1", "1-1", Status::Blocked, vec![blocked("empty")]),
            fc(Kind::Refine, "5-2", "1-1", Status::Blocked, vec![blocked("ore")]),
            fc(Kind::Mine, "5-3", "1-2", Status::Blocked, vec![blocked("empty")]),
        ];
        let p = plan(&f, |_| false);
        assert!(p.has_refinery.contains("1-1"), "a refinery stands even when the owner may not refine");
        assert!(!p.has_refinery.contains("1-2"), "no refinery: mined out is enough to explore");
        // The live rule then: drained-only applies to 1-1, not to 1-2.
        assert!(!super::explore_due(0.0, 5.0, p.has_refinery.contains("1-1")));
        assert!(super::explore_due(0.0, 5.0, p.has_refinery.contains("1-2")));
    }
}
