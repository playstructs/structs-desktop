//! Native auto-harvest loop: earns every player's daily mine and refine steps
//! without the agent having to ask.
//!
//! Since structsd v0.24.0 ore work is counted in days, not in ripening clocks
//! (see [`super::production`]): each day's step starts by switching the rig on,
//! takes one proof of a fixed 600 million hashes, and ends with the rig off
//! again until midnight UTC. So a scan
//!
//! 1. reads where each player stands (once; after that our own acts keep the
//!    book), and works out the one thing each can do next;
//! 2. hashes the steps already open;
//! 3. switches on as many more rigs as the engine can get through soon, the
//!    runs with most to lose first;
//! 4. explores for the players whose planet is mined out and pile refined.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::hasher::types::{now_millis, TaskParams, TaskRegistry};
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::production::{self, Next, Power, Rigs};
use crate::mcp::types::{PlayerId, TaskType};

const FILENAME: &str = "auto_harvest.json";

/// Players whose standing is read from the chain in one scan. A fleet's first
/// day is read over a few scans instead of in one burst.
const READS_PER_SCAN: usize = 400;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoHarvestConfig {
    /// Master on/off. Off by default — the operator opts in (it auto-signs txs).
    pub enabled: bool,
    /// Ore a refining player keeps in hand before it stops starting new mine
    /// runs. One ore is six days of refining, and a pile can be raided.
    pub ore_buffer: u64,
    /// Minimum seconds between scans (the loop is invoked far more often but
    /// throttles to this).
    pub interval_secs: u64,
    /// Also refine.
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
        Self { enabled: false, ore_buffer: production::DEFAULT_ORE_BUFFER, interval_secs: 60, refine: true, include_primary: false, auto_explore: true }
    }
}

static CONFIG: LazyLock<RwLock<AutoHarvestConfig>> = LazyLock::new(|| RwLock::new(load()));
/// Players whose explore the chain refuses.
static EXPLORE_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(10.0 * 60_000.0, 2.0 * 3_600_000.0));
/// Players whose rig the chain would not switch on, or whose standing it would
/// not give.
static STEP_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(5.0 * 60_000.0, 2.0 * 3_600_000.0));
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

// ── Reading the rigs ────────────────────────────────────────────────────────

/// One player's rigs from the snapshot. The rig a run belongs to is preferred
/// over any other of its kind: another rig would start the run over.
fn rigs_of(s: &crate::mcp::perception::Snapshot, kinds: &HashMap<String, TaskType>, rig_draw: u64, player: &str, page: Option<&production::Page>, refines: bool) -> Rigs {
    use crate::mcp::perception::status;
    let planet = s.player_row(player).and_then(|r| r.get("planetId")).and_then(|p| p.as_str()).filter(|p| !p.is_empty()).map(String::from);
    let Some(planet) = planet else { return Rigs { refines, ..Default::default() } };
    let mut rigs = Rigs {
        buried: s.grid_attr(&planet, "ore"),
        stored: s.grid_attr(player, "ore"),
        raided: s.planet_attr(&planet, "blockRaiderArrived").unwrap_or(0) > 0,
        refines,
        ..Default::default()
    };
    if let Some((has, draws)) = crate::mcp::raid_sides::power_of(s, player) {
        rigs.power = if draws > has { Power::Dark } else if has - draws < rig_draw { Power::Short } else { Power::Fine };
    }
    for sid in s.player_struct_ids(player) {
        let Some(row) = s.struct_row(&sid) else { continue };
        let Some(kind) = kinds.get(&row.type_id).copied() else { continue };
        let st = s.struct_status(&sid);
        if row.location_id != planet || st & status::BUILT == 0 || st & status::DESTROYED != 0 {
            continue;
        }
        let bound = page.map(|p| p.of(kind).rig.as_str()).unwrap_or("");
        let slot = if kind == TaskType::Refine { &mut rigs.refinery } else { &mut rigs.miner };
        if slot.is_none() || sid == bound {
            *slot = Some(sid);
        }
    }
    rigs
}

/// The struct types that mine or refine, by id.
pub fn rig_kinds() -> HashMap<String, TaskType> {
    let Ok(gs) = crate::game_state::GAME_STATE.read() else { return HashMap::new() };
    gs.struct_types
        .values()
        .filter_map(|t| {
            let kind = if t.ore_mining_difficulty > 0 { TaskType::Mine } else if t.ore_refining_difficulty > 0 { TaskType::Refine } else { return None };
            Some((t.id.to_string(), kind))
        })
        .collect()
}

/// What a rig draws while it is on, mW: the hungrier of the two. 0 = not read.
pub fn rig_draw() -> u64 {
    let Ok(gs) = crate::game_state::GAME_STATE.read() else { return 0 };
    gs.struct_types.values().filter(|t| t.ore_mining_difficulty > 0 || t.ore_refining_difficulty > 0).filter_map(|t| t.passive_draw).fold(0.0, f64::max) as u64
}

/// The players whose rigs are all off, of `rows` (owner, status) for the rigs
/// standing. A rig is on only while its step is open, so what these draw now is
/// a rig less than they will. Pure.
pub fn rigs_all_off<'a>(rows: impl Iterator<Item = (&'a str, u64)>) -> HashSet<String> {
    use crate::mcp::perception::status;
    let mut on: HashMap<&str, bool> = HashMap::new();
    for (owner, st) in rows.filter(|(_, st)| st & status::BUILT != 0 && st & status::DESTROYED == 0) {
        *on.entry(owner).or_default() |= st & status::ONLINE != 0;
    }
    on.into_iter().filter(|(_, on)| !on).map(|(o, _)| o.to_string()).collect()
}

/// Where the team stands today, from the book and the snapshot.
#[derive(Clone, Debug)]
pub struct Man {
    pub player: String,
    pub rigs: Rigs,
    /// `None` = the chain has not been asked yet.
    pub page: Option<production::Page>,
}

/// Every one of `players` (id, whether it refines).
pub fn standings(players: &[(String, bool)]) -> Option<Vec<Man>> {
    let kinds = rig_kinds();
    if kinds.is_empty() {
        return None;
    }
    let draw = rig_draw();
    crate::mcp::perception::with_snapshot(|s| {
        players
            .iter()
            .map(|(p, refines)| {
                let page = production::page(p);
                Man { player: p.clone(), rigs: rigs_of(s, &kinds, draw, p, page.as_ref(), *refines), page }
            })
            .collect()
    })
}

/// The players Harvest works for, and whether each refines.
pub fn team(cfg: &AutoHarvestConfig) -> Vec<(PlayerId, Option<u32>, crate::mcp::profile::Capabilities)> {
    // Refining and the explore precondition come from the player's PROFILE
    // rather than a role literal. Bait never refines: its ore pile IS the lure.
    crate::mcp::virtual_players::collect_targets(cfg.include_primary)
        .into_iter()
        .filter(|(pid, _, _)| !crate::mcp::order_players::off("harvest", pid.as_str()))
        .map(|(pid, idx, role)| {
            let caps = crate::mcp::profile::for_player(crate::mcp::virtual_players::profile_of(pid.as_str()).as_deref(), role).capabilities;
            (pid, idx, caps)
        })
        .collect()
}

// ── The plan ────────────────────────────────────────────────────────────────

/// One rig to work on this scan.
#[derive(Clone, Debug, PartialEq)]
pub struct Pick {
    pub player: String,
    pub rig: String,
    pub kind: TaskType,
    rank: (std::cmp::Reverse<u32>, bool),
}

/// What a scan does.
#[derive(Debug, Default)]
pub struct Plan {
    /// Steps already open, to hash.
    pub prove: Vec<Pick>,
    /// Rigs that could be switched on, dearest run first.
    pub switch_on: Vec<Pick>,
    /// Players with a rig whose standing is not read yet.
    pub unread: Vec<String>,
    /// Players with a rig and nothing more to do today, by reason.
    pub resting: BTreeMap<&'static str, u64>,
    /// Mined-out players with nothing left to refine: they can explore now.
    pub explore: HashSet<String>,
    pub has_refinery: HashSet<String>,
    /// Every step still to earn today, both of a player's counted.
    pub steps_left: usize,
}

/// Decide the scan. Pure.
pub fn plan(men: &[Man], ore_buffer: u64, drained_only: impl Fn(&str) -> bool) -> Plan {
    let mut out = Plan::default();
    for m in men {
        let r = &m.rigs;
        if r.refinery.is_some() {
            out.has_refinery.insert(m.player.clone());
        }
        // Stored ore survives an explore, but the refinery does not: a worker
        // with one refines its pile first.
        let pile = r.refinery.is_some() && drained_only(&m.player) && r.stored != Some(0);
        if r.miner.is_some() && r.buried == Some(0) && !pile {
            out.explore.insert(m.player.clone());
            continue;
        }
        if r.miner.is_none() && (r.refinery.is_none() || !r.refines) {
            continue;
        }
        let Some(page) = &m.page else {
            out.unread.push(m.player.clone());
            continue;
        };
        out.steps_left += production::left_today(page, r, ore_buffer).len();
        match production::next(page, r, ore_buffer) {
            Next::Prove { kind, rig } => out.prove.push(Pick { player: m.player.clone(), rig, kind, rank: production::rank(page, kind) }),
            Next::SwitchOn { kind, rig } => out.switch_on.push(Pick { player: m.player.clone(), rig, kind, rank: production::rank(page, kind) }),
            Next::Rest { mine, refine } => {
                // The one that could still change is the one worth naming.
                let why = if mine == "done" || mine == "no_rig" { refine } else { mine };
                *out.resting.entry(if why == "not_wanted" { mine } else { why }).or_insert(0) += 1;
            }
        }
    }
    for v in [&mut out.prove, &mut out.switch_on] {
        v.sort_by(|a, b| a.rank.cmp(&b.rank).then_with(|| a.player.cmp(&b.player)));
    }
    out
}

/// Whether a rig's step is already being worked: queued or grinding, or solved
/// and waiting to be signed.
fn in_hand(registry: &TaskRegistry, rig: &str) -> bool {
    registry.tasks.get(rig).is_some_and(|t| matches!(t.snapshot().status.as_str(), "running" | "waiting" | "starting"))
        || crate::hasher::completion_in_flight(rig).is_some()
}

/// Invoked each sync tick (cheap when throttled). Fire-and-forget; errors are
/// swallowed per struct. `force` bypasses the interval throttle.
pub async fn tick(app_handle: &tauri::AppHandle, force: bool) {
    let cfg = get();
    // Midnight ends runs whether or not Harvest is on.
    production::turn();
    read_the_rest(&cfg).await;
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
    run.finish(Some(format!("eff_conc={}", crate::mcp::capacity::reads_fanout())));
    if run.errors.load(Ordering::Relaxed) == 0 {
        crate::mcp::loop_util::report_clean_scan();
    }
    HARVESTING.store(false, Ordering::SeqCst);
}

/// Run generation: bumped by every watchdog reset. See auto_build::RUN_GEN —
/// a scan whose generation went stale must not clear the guard or report
/// liveness (a newer scan owns them).
static RUN_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Watchdog remediation: invalidate the wedged scan and clear the
/// single-flight guard so the next tick can scan again.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    HARVESTING.store(false, Ordering::SeqCst);
}

/// Read the standings `plan` lacked, a bounded number a scan.
async fn read_unread(client: &CosmosClient, unread: &[String], run: Option<&Arc<crate::mcp::telemetry::LoopRun>>) {
    let due: Vec<PlayerId> = unread.iter().filter(|p| STEP_BACKOFF.ready(p)).take(READS_PER_SCAN).filter_map(|p| PlayerId::parse(p).ok()).collect();
    if due.is_empty() {
        return;
    }
    let (c, r) = (client.clone(), run.cloned());
    let failed = Arc::new(Mutex::new(None::<String>));
    let f = failed.clone();
    crate::mcp::loop_util::for_each_player_concurrent(due, crate::mcp::capacity::reads_fanout(), move |pid| {
        let (client, run, failed) = (c.clone(), r.clone(), f.clone());
        async move {
            match production::read(&client, pid.as_str()).await {
                Ok(_) => STEP_BACKOFF.clear(pid.as_str()),
                Err(e) => {
                    if let Some(run) = &run {
                        run.errors.fetch_add(1, Ordering::Relaxed);
                    }
                    STEP_BACKOFF.fail(pid.as_str());
                    *failed.lock().unwrap_or_else(|p| p.into_inner()) = Some(e);
                }
            }
        }
    })
    .await;
    let failed = failed.lock().unwrap_or_else(|p| p.into_inner()).take();
    if let Some(e) = failed {
        crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Warn, format!("a player's daily standing could not be read: {e}"));
    }
}

/// Read whoever no scan reads: the account's own player, everyone Harvest is off
/// for, and those a scan only waits to move on. Their runs go on, and end, all the same, and the windows show them.
/// Once each: after that midnight is arithmetic.
async fn read_the_rest(cfg: &AutoHarvestConfig) {
    static READING: AtomicBool = AtomicBool::new(false);
    static LAST: Mutex<f64> = Mutex::new(0.0);
    {
        let mut last = LAST.lock().unwrap_or_else(|p| p.into_inner());
        if now_millis() - *last < 60_000.0 || READING.swap(true, Ordering::SeqCst) {
            return;
        }
        *last = now_millis();
    }
    let targets = if cfg.enabled { team(cfg) } else { Vec::new() };
    let drained: HashSet<&str> = targets.iter().filter(|(_, _, c)| c.explore_when_drained_only).map(|(p, _, _)| p.as_str()).collect();
    let who: Vec<(String, bool)> = targets.iter().map(|(p, _, c)| (p.as_str().to_string(), cfg.refine && c.refines)).collect();
    let theirs: HashSet<String> = plan(&standings(&who).unwrap_or_default(), cfg.ore_buffer, |p| drained.contains(p)).unread.into_iter().collect();
    let unread: Vec<String> = standings(&everyone(cfg))
        .unwrap_or_default()
        .into_iter()
        .filter(|m| m.page.is_none() && must_read(&m.rigs) && !theirs.contains(&m.player))
        .map(|m| m.player)
        .collect();
    if !unread.is_empty() {
        read_unread(&CosmosClient::new(), &unread, None).await;
        production::save();
    }
    READING.store(false, Ordering::SeqCst);
}

/// Start hashing the step open on `pick`'s rig. Answers whether it started.
async fn prove(app: &tauri::AppHandle, registry: &Arc<TaskRegistry>, client: &CosmosClient, pick: &Pick, index: u32) -> Result<bool, String> {
    let Some(job) = production::open_job(client, &pick.player, pick.kind, &pick.rig).await? else { return Ok(false) };
    // Registered first: a proof can be found before the next line runs.
    crate::hasher::register_vplayer_hash(pick.rig.clone(), index, pick.kind);
    crate::hasher::start_hash_task_core(TaskParams::from_job(&job), app.clone(), registry)?;
    let step = job.step.unwrap_or_default();
    crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Debug, format!("{} {} step {} of {}", pick.kind, pick.rig, step.step, step.required));
    Ok(true)
}

/// Is there still ore for `pick`'s step? Asked only until the first full read
/// of a run: the copy the loops scan before it can still show ore that was
/// seized or used up while the app was closed.
async fn ore_is_there(client: &CosmosClient, pick: &Pick, pid: &PlayerId) -> Result<bool, String> {
    if crate::mcp::perception::trusted() {
        return Ok(true);
    }
    let player = crate::mcp::verify::player_view_live(client, pid).await?;
    Ok(match (pick.kind, &player.planet_id) {
        (TaskType::Refine, _) => player.stored_ore > 0.0,
        (_, Some(planet)) => crate::mcp::verify::planet_ore_live(client, planet).await? > 0.0,
        (_, None) => false,
    })
}

/// Switch `pick`'s rig on for today's step, then start on it.
async fn switch_on(app: &tauri::AppHandle, registry: &Arc<TaskRegistry>, client: &CosmosClient, pick: &Pick, pid: &PlayerId, index: u32) -> Result<bool, String> {
    if !ore_is_there(client, pick, pid).await? {
        return Ok(false);
    }
    let signed = crate::mcp::tx_retry::sign_with_retry(
        app,
        index,
        "/structs.structs.MsgStructActivate",
        serde_json::json!({ "structId": pick.rig }),
        crate::mcp::types::Context::player_action("auto_harvest", pid),
    )
    .await?;
    production::note_opened(&pick.player, pick.kind, &pick.rig);
    // Accepted but not in a block yet: there is no job to read until it is. The
    // next scan finds the step open.
    if signed.get("async").and_then(|a| a.as_bool()) == Some(true) {
        return Ok(false);
    }
    prove(app, registry, client, pick, index).await
}

async fn scan(app_handle: &tauri::AppHandle, cfg: &AutoHarvestConfig, run: &Arc<crate::mcp::telemetry::LoopRun>) {
    let registry = match app_handle.try_state::<Arc<TaskRegistry>>() {
        Some(r) => r.inner().clone(),
        None => return,
    };
    if crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0) == 0 {
        return;
    }
    let client = CosmosClient::new();
    let targets = team(cfg);

    // Keep the shared perception snapshot current (no-op if fresh or already
    // refreshing), and never fan out to the chain just because the launch
    // refresh has not landed yet (that was ~59k LCD requests per launch).
    crate::mcp::perception::maybe_refresh(&client);
    crate::mcp::loop_util::ensure_perception(&client, "auto_harvest", 120_000.0).await;
    crate::mcp::perception::resolve_pending(&client, 50).await;

    let who: Vec<(String, bool)> = targets.iter().map(|(p, _, c)| (p.as_str().to_string(), cfg.refine && c.refines)).collect();
    let drained: HashSet<&str> = targets.iter().filter(|(_, _, c)| c.explore_when_drained_only).map(|(p, _, _)| p.as_str()).collect();
    let decide = || Some(plan(&standings(&who)?, cfg.ore_buffer, |p| drained.contains(p)));
    let Some(mut plan) = decide() else {
        crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Notice, "no snapshot or struct types yet — scan deferred");
        return;
    };
    if !plan.unread.is_empty() {
        read_unread(&client, &plan.unread, Some(run)).await;
        production::save();
        plan = decide().unwrap_or(plan);
    }

    // How many rigs to have on: what the engine gets through in a while, less
    // what is already on. Nothing is switched on while it could not be hashed.
    let hashing = crate::hasher::hash_enabled() && !crate::hasher::pause::paused();
    let rate = crate::hasher::tuner::engine_rate().unwrap_or(FIRST_GUESS_HPS);
    let left = production::secs_left();
    let room = if hashing { production::room(rate, left).saturating_sub(plan.prove.len()) } else { 0 };
    let mut starting = plan.switch_on.clone();
    starting.retain(|p| STEP_BACKOFF.ready(&p.player));
    let waiting = starting.len();
    starting.truncate(room);
    warn_if_the_day_is_short(plan.steps_left, rate, left);

    let explore_ready = if cfg.auto_explore { plan.explore.len() } else { 0 };
    // Something to do now, or the day's end: tell the scheduler which.
    let tip = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    let more = plan.prove.iter().any(|p| !in_hand(&registry, &p.rig)) || (hashing && waiting > 0) || !plan.unread.is_empty();
    let next_due = if more { tip + 1 } else { tip + crate::chain_clock::blocks_in(left + 5.0).ceil() as u64 };
    crate::mcp::schedule::report(
        "auto_harvest",
        Some(next_due),
        explore_ready,
        format!("{} steps open, {} to open ({} now), {explore_ready} explore-ready, resting {:?}", plan.prove.len(), plan.switch_on.len(), starting.len(), plan.resting),
    );

    let picks: HashMap<String, (Pick, bool)> = plan
        .prove
        .iter()
        .filter(|p| hashing && !in_hand(&registry, &p.rig))
        .map(|p| (p, false))
        .chain(starting.iter().map(|p| (p, true)))
        .map(|(p, on)| (p.player.clone(), (p.clone(), on)))
        .collect();
    // The dearest first through the signing queue, then whoever explores.
    let order: HashMap<&str, usize> = plan.prove.iter().chain(&starting).enumerate().map(|(i, p)| (p.player.as_str(), i)).collect();
    let mut targets: Vec<_> = targets.into_iter().filter(|(p, _, _)| picks.contains_key(p.as_str()) || plan.explore.contains(p.as_str())).collect();
    targets.sort_by_key(|(p, _, _)| order.get(p.as_str()).copied().unwrap_or(usize::MAX));

    let (plan, picks) = (Arc::new(plan), Arc::new(picks));
    let started = Arc::new(AtomicU32::new(0));
    let started_body = started.clone();
    let auto_explore = cfg.auto_explore;
    let app = app_handle.clone();
    let run_c = run.clone();
    crate::mcp::loop_util::for_each_player_concurrent(
        targets,
        crate::mcp::capacity::reads_fanout(),
        move |(pid, idx_opt, caps)| {
            let app = app.clone();
            let client = client.clone();
            let registry = registry.clone();
            let started = started_body.clone();
            let run = run_c.clone();
            let plan = plan.clone();
            let picks = picks.clone();
            async move {
                // Stand down while this player is answering a raid: charge is
                // one action per block and the response needs it. Deferral
                // only — the work happens on the next scan.
                if crate::mcp::combat_lists::is_held_for_combat(pid.as_str()) {
                    return;
                }
                run.players.fetch_add(1, Ordering::Relaxed);
                if let Some((pick, on)) = picks.get(pid.as_str()) {
                    if !crate::mcp::loop_util::COMPLETION_BACKOFF.ready(&pick.rig) {
                        return; // the chain refused this one's completion
                    }
                    // Index 0 is the primary's own key.
                    let index = idx_opt.unwrap_or(0);
                    let done = if *on { switch_on(&app, &registry, &client, pick, &pid, index).await } else { prove(&app, &registry, &client, pick, index).await };
                    match done {
                        Ok(true) => {
                            STEP_BACKOFF.clear(pid.as_str());
                            started.fetch_add(1, Ordering::Relaxed);
                            run.actions.fetch_add(1, Ordering::Relaxed);
                        }
                        Ok(false) => {}
                        Err(e) => {
                            // A hold on the Order is the operator's word, not a fault.
                            if crate::mcp::order_book::is_hold_refusal(&e) {
                                return;
                            }
                            run.errors.fetch_add(1, Ordering::Relaxed);
                            // The book may be what is wrong: read this player again.
                            production::forget(pid.as_str());
                            if !crate::mcp::tx_retry::worth_retrying_soon(&e) {
                                STEP_BACKOFF.fail(pid.as_str());
                            }
                            crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Warn, format!("{} {} for {pid}: {e}", pick.kind, pick.rig));
                        }
                    }
                    return;
                }
                let mined_out = plan.explore.contains(pid.as_str());
                let explore_ready = mined_out;
                let has_refinery = plan.has_refinery.contains(pid.as_str());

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
                        let drained_only = caps.explore_when_drained_only && has_refinery;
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
        production::save();
        crate::mcp::telemetry::tlog("auto_harvest", crate::mcp::telemetry::Sev::Info, format!("started {started} daily step(s)"));
        crate::mcp::feed::report(
            crate::mcp::feed::FeedLine::order("Harvest", format!("started {started} step(s)"))
                .about(crate::mcp::feed::Ref::system("hashing", "Hashing"))
                .sev(crate::mcp::feed::Severity::Info),
        );
    }
}

/// Today so far for the players Harvest works for.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Today {
    /// `[done, open, still to do]`.
    pub mine: [usize; 3],
    pub refine: [usize; 3],
    /// Players not read yet: their steps are in no count.
    pub unread: usize,
    /// Runs that end at midnight unless their step is proven, `[mine, refine]`.
    pub ends: [usize; 2],
    /// Runs with something in the way of today's step, `[mine, refine]`: they
    /// end too unless it clears.
    pub held: [usize; 2],
    /// Seconds the steps still to do need at the measured rate and inside
    /// Harvest's signature limit. `None` until a solve has been timed.
    pub needs_secs: Option<f64>,
    /// The two parts of it: hashing alone, and signing alone.
    pub hash_secs: Option<f64>,
    pub sign_secs: Option<f64>,
    /// The signature limit, not the hashing, is what sets `needs_secs`.
    pub by_limit: bool,
    /// What will not fit in the day; `None` where `needs_secs` is.
    pub miss: Option<Missed>,
    pub secs_left: f64,
}

/// Steps the day is too short for, `[mine, refine]`, and the runs that end with
/// them: the steps with most behind them are taken first, so a fresh one that
/// misses costs nothing but the day.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Missed {
    pub steps: [usize; 2],
    pub runs: usize,
}

/// Count a day's steps. Pure.
pub fn count_today(men: &[Man], ore_buffer: u64) -> Today {
    let mut t = Today::default();
    for m in men {
        let Some(p) = &m.page else {
            t.unread += usize::from(must_read(&m.rigs));
            continue;
        };
        let left = production::left_today(p, &m.rigs, ore_buffer);
        for (i, (kind, row)) in [(TaskType::Mine, &mut t.mine), (TaskType::Refine, &mut t.refine)].into_iter().enumerate() {
            let s = p.of(kind);
            row[0] += usize::from(s.done_on(p.day));
            row[1] += usize::from(s.open);
            row[2] += usize::from(!s.open && left.contains(&kind));
            match production::at_risk(p, &m.rigs, ore_buffer, kind) {
                Some(true) => t.held[i] += 1,
                Some(false) => t.ends[i] += 1,
                None => {}
            }
        }
    }
    t
}

/// What is in the way of a run whatever its page would say; `None` = the page
/// has to be read. Pure.
fn without_page(r: &Rigs, kind: TaskType) -> Option<&'static str> {
    let (rig, ore) = if kind == TaskType::Refine { (&r.refinery, r.stored) } else { (&r.miner, r.buried) };
    if kind == TaskType::Refine && !r.refines {
        Some("not_wanted")
    } else if rig.is_none() {
        Some("no_rig")
    } else if ore == Some(0) {
        Some("no_ore")
    } else {
        None
    }
}

fn must_read(r: &Rigs) -> bool {
    [TaskType::Mine, TaskType::Refine].into_iter().any(|k| without_page(r, k).is_none())
}

/// What is left out when only the first `fits` steps are taken, in the order a
/// scan takes them. Pure.
pub fn missed(men: &[Man], ore_buffer: u64, fits: usize) -> Missed {
    let mut steps: Vec<(bool, (std::cmp::Reverse<u32>, bool), TaskType)> = men
        .iter()
        .filter_map(|m| m.page.as_ref().map(|p| (m, p)))
        .flat_map(|(m, p)| production::left_today(p, &m.rigs, ore_buffer).into_iter().map(move |k| (!p.of(k).open, production::rank(p, k), k)))
        .collect();
    steps.sort_by(|a, b| (a.0, &a.1).cmp(&(b.0, &b.1)));
    let mut out = Missed::default();
    for (_, (std::cmp::Reverse(progress), _), kind) in steps.into_iter().skip(fits) {
        out.steps[usize::from(kind == TaskType::Refine)] += 1;
        out.runs += usize::from(progress > 0);
    }
    out
}

/// Seconds `n` signatures take under a limit of `limit` an hour with `used` of
/// it gone: what is left now, then an hour's worth each hour. Pure.
pub fn signing_needs(n: usize, limit: Option<u32>, used: usize) -> f64 {
    let Some(limit) = limit else { return 0.0 };
    let over = n.saturating_sub((limit as usize).saturating_sub(used));
    if over == 0 { 0.0 } else if limit == 0 { f64::INFINITY } else { over as f64 / f64::from(limit) * 3600.0 }
}

/// [`count_today`] for the live team, or for the account's own player where
/// there is no team. `None` = no snapshot yet.
pub fn today_now() -> Option<Today> {
    let cfg = get();
    let mut who: Vec<(String, bool)> = team(&cfg).iter().map(|(p, _, c)| (p.as_str().to_string(), cfg.refine && c.refines)).collect();
    if who.is_empty() && crate::mcp::virtual_players::collect_targets(false).is_empty() {
        who = everyone(&cfg);
    }
    let men = standings(&who)?;
    let mut t = count_today(&men, cfg.ore_buffer);
    t.secs_left = production::secs_left();
    let steps = t.mine[1] + t.mine[2] + t.refine[1] + t.refine[2];
    if steps == 0 {
        t.needs_secs = Some(0.0);
        t.hash_secs = Some(0.0);
        t.sign_secs = Some(0.0);
        t.miss = Some(Missed::default());
    } else if let Some(rate) = crate::hasher::tuner::engine_rate() {
        let limit = crate::mcp::orders::mandates().get("auto_harvest").and_then(|m| m.max_tx_per_hour);
        let used = crate::mcp::mandate::usage(now_millis()).get("auto_harvest").copied().unwrap_or(0);
        let (hash, sign) = (day_needs(steps, rate), signing_needs(t.mine[2] + t.refine[2], limit, used));
        let needs = hash.max(sign);
        t.by_limit = sign > hash;
        // Infinity is no number to a window: a limit of nothing never finishes.
        t.needs_secs = needs.is_finite().then_some(needs);
        t.hash_secs = hash.is_finite().then_some(hash);
        t.sign_secs = sign.is_finite().then_some(sign);
        let fits = if needs <= t.secs_left { steps } else { (steps as f64 * t.secs_left / needs) as usize };
        t.miss = Some(missed(&men, cfg.ore_buffer, fits));
    }
    Some(t)
}

/// The account's own player and all its replicants, with whether each refines.
pub fn everyone(cfg: &AutoHarvestConfig) -> Vec<(String, bool)> {
    crate::mcp::virtual_players::collect_targets(true)
        .into_iter()
        .map(|(p, _, role)| {
            let c = crate::mcp::profile::for_player(crate::mcp::virtual_players::profile_of(p.as_str()).as_deref(), role).capabilities;
            (p.as_str().to_string(), cfg.refine && c.refines)
        })
        .collect()
}

/// Each of `men`'s two runs, for a window: `{player: {mine: [steps, of, word],
/// refine: [..], visited}}`; the word is [`production::word_of`]'s, or `unread`.
pub fn day_rows(men: &[Man], ore_buffer: u64) -> HashMap<String, serde_json::Value> {
    men.iter()
        .map(|m| {
            let run = |kind| match &m.page {
                Some(p) => serde_json::json!([p.of(kind).progress, p.of(kind).required, production::word_of(p, &m.rigs, ore_buffer, kind)]),
                None => match without_page(&m.rigs, kind) {
                    Some(w) => serde_json::json!([0, 0, w]),
                    None => serde_json::json!([null, null, "unread"]),
                },
            };
            (m.player.clone(), serde_json::json!({ "mine": run(TaskType::Mine), "refine": run(TaskType::Refine), "visited": m.rigs.raided }))
        })
        .collect()
}

pub fn today_words() -> String {
    let Some(t) = today_now() else { return "Today: not read yet".into() };
    let row = |n: &str, r: &[usize; 3]| format!("{n} {} done, {} open, {} to do", r[0], r[1], r[2]);
    let unread = if t.unread > 0 { format!(" · {} players not read yet", t.unread) } else { String::new() };
    format!("Today: {} · {}{unread} · {} in {:.1} h", row("mining", &t.mine), row("refining", &t.refine), t.needs_secs.map_or("hashing speed not measured yet, the day ends".into(), |s| format!("{:.1} h of work left to do", s / 3600.0)), t.secs_left / 3600.0)
}

/// Hashes a second assumed until a solve has been timed.
const FIRST_GUESS_HPS: f64 = 20_000_000.0;

/// Seconds `steps` daily proofs take an engine making `rate` hashes a second in
/// all. Pure.
pub fn day_needs(steps: usize, rate: f64) -> f64 {
    steps as f64 * crate::hasher::work::PRODUCTION_WORK as f64 / rate.max(1.0)
}

/// Say so, once a day, when what is left to prove will not fit in what is left
/// of the day: some runs will lapse.
fn warn_if_the_day_is_short(steps: usize, rate: f64, left: f64) {
    static TOLD: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let need = day_needs(steps, rate);
    if need <= left || TOLD.swap(production::today(), Ordering::Relaxed) == production::today() {
        return;
    }
    crate::mcp::telemetry::tlog(
        "auto_harvest",
        crate::mcp::telemetry::Sev::Warn,
        format!("{steps} daily steps need {:.1} h of hashing and {:.1} h of the day are left: the runs with least to lose will miss today", need / 3600.0, left / 3600.0),
    );
}

/// May this player explore now? The planet must be out of ore; a worker
/// (`drained_only`) must also have refined its stored pile to nothing. Pure —
/// asked of the chain right before the sign.
fn explore_due(planet_ore: f64, stored_ore: f64, drained_only: bool) -> bool {
    planet_ore <= 0.0 && (!drained_only || stored_ore <= 0.0)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_rig_that_is_off_is_still_to_be_reckoned_with() {
        use super::rigs_all_off;
        let (off, on, gone) = (1 | 2, 1 | 2 | 4, 1 | 2 | 32);
        let rows = [("1-1", off), ("1-1", off), ("1-2", off), ("1-2", on), ("1-3", gone), ("1-4", 1)];
        assert_eq!(rigs_all_off(rows.into_iter()), std::collections::HashSet::from(["1-1".to_string()]), "one on is counted already; a wreck and a site have none");
    }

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
    use crate::mcp::production::{today, Page, Standing};

    #[test]
    fn default_is_off_and_an_old_config_still_reads() {
        let c = AutoHarvestConfig::default();
        assert!(!c.enabled && c.refine && !c.include_primary && c.auto_explore);
        // A file from before the daily rules: its difficulty levels mean
        // nothing now and are let go; the switches stay as they were set.
        let old: AutoHarvestConfig = serde_json::from_str(r#"{"enabled":true,"difficulty_threshold":8,"refine_threshold":6,"interval_secs":120,"refine":false,"include_primary":true,"auto_explore":false}"#).unwrap();
        assert!(old.enabled && !old.refine && old.include_primary && !old.auto_explore);
        assert_eq!((old.interval_secs, old.ore_buffer), (120, production::DEFAULT_ORE_BUFFER));
    }

    fn man(player: &str, rigs: Rigs, page: Option<Page>) -> Man {
        Man { player: player.into(), rigs, page }
    }
    fn both() -> Rigs {
        Rigs { miner: Some("5-1".into()), refinery: Some("5-2".into()), buried: Some(3), stored: Some(1), raided: false, refines: true, ..Default::default() }
    }
    fn standing(progress: u32, day: Option<u64>) -> Standing {
        Standing { progress, required: 6, solved_day: day, ..Default::default() }
    }
    fn page(mine: Standing, refine: Standing) -> Option<Page> {
        Some(Page { day: today(), mine, refine })
    }

    #[test]
    fn the_runs_with_most_to_lose_go_first() {
        let y = Some(today() - 1);
        let men = [
            man("1-1", both(), page(standing(0, None), standing(0, None))),
            man("1-2", both(), page(standing(0, None), standing(5, y))),
            man("1-3", both(), page(standing(2, y), standing(1, Some(today())))),
            man("1-4", both(), None),
            man("1-5", both(), page(standing(1, Some(today())), standing(1, Some(today())))),
        ];
        let p = plan(&men, 2, |_| true);
        assert_eq!(p.switch_on.iter().map(|x| (x.player.as_str(), x.kind)).collect::<Vec<_>>(), [("1-2", TaskType::Refine), ("1-3", TaskType::Mine), ("1-1", TaskType::Refine)]);
        assert_eq!(p.unread, ["1-4"], "nothing is switched on for a player not read");
        assert_eq!(p.resting.get("done"), Some(&1));
        assert_eq!(p.steps_left, 5, "1-1 and 1-2 both have two");
    }

    #[test]
    fn a_day_counts_what_is_done_open_and_left() {
        let mut open = page(standing(0, None), standing(0, None));
        open.as_mut().unwrap().refine = Standing { open: true, rig: "5-2".into(), ..standing(1, None) };
        let men = [man("1-1", both(), page(standing(1, Some(today())), standing(0, None))), man("1-2", both(), open), man("1-3", both(), None)];
        let t = count_today(&men, 2);
        assert_eq!((t.mine, t.refine, t.unread), ([1, 0, 1], [0, 1, 1], 1));
    }

    #[test]
    fn nobody_waits_to_be_read_who_has_nothing_to_work() {
        let spent = Rigs { buried: Some(0), stored: Some(0), ..both() };
        assert_eq!(count_today(&[man("1-1", spent.clone(), None), man("1-2", both(), None)], 2).unread, 1);
        let rows = day_rows(&[man("1-1", spent, None), man("1-2", both(), None)], 2);
        assert_eq!(rows["1-1"]["mine"][2], "no_ore");
        assert_eq!(rows["1-2"]["mine"], serde_json::json!([null, null, "unread"]), "not read is not nothing to do");
    }

    #[test]
    fn what_misses_is_what_has_least_to_lose() {
        let men = [
            man("1-1", both(), page(standing(2, Some(production::today() - 1)), standing(5, Some(production::today() - 1)))),
            man("1-2", both(), page(standing(0, None), standing(0, None))),
        ];
        assert_eq!(missed(&men, 2, 4), Missed::default());
        assert_eq!(missed(&men, 2, 2), Missed { steps: [1, 1], runs: 0 }, "the fresh ones go first");
        assert_eq!(missed(&men, 2, 1), Missed { steps: [2, 1], runs: 1 });
    }

    #[test]
    fn a_signature_limit_holds_the_day_back() {
        assert_eq!(signing_needs(500, None, 0), 0.0);
        assert_eq!(signing_needs(10, Some(40), 20), 0.0, "what is left of this hour is enough");
        assert_eq!(signing_needs(100, Some(40), 20), 7200.0);
        assert!(signing_needs(1, Some(0), 0).is_infinite());
    }

    #[test]
    fn a_mined_out_planet_is_left_once_the_pile_is_refined() {
        let dry = |stored, refinery: bool| Rigs { buried: Some(0), stored: Some(stored), refinery: refinery.then(|| "5-2".into()), ..both() };
        let pg = || page(standing(0, None), standing(0, None));
        let men = [man("1-1", dry(0, true), pg()), man("1-2", dry(2, true), pg()), man("1-3", dry(2, false), pg()), man("1-4", Rigs { buried: None, ..both() }, pg())];
        let p = plan(&men, 2, |_| true);
        assert!(p.explore.contains("1-1"));
        assert!(!p.explore.contains("1-2"), "refines its pile first");
        assert_eq!(p.switch_on.iter().find(|x| x.player == "1-2").map(|x| x.kind), Some(TaskType::Refine));
        assert!(p.explore.contains("1-3"), "no refinery: the pile goes with it");
        assert!(!p.explore.contains("1-4"), "ore not read is not ore gone");
        // Bait leaves with its pile.
        assert!(plan(&[man("1-2", dry(2, true), pg())], 2, |_| false).explore.contains("1-2"));
    }

    #[test]
    fn a_player_without_a_rig_is_not_read_or_counted() {
        let p = plan(&[man("1-1", Rigs { refines: true, ..Default::default() }, None)], 2, |_| true);
        assert!(p.unread.is_empty() && p.resting.is_empty() && p.explore.is_empty());
    }

    #[test]
    fn a_day_is_measured_against_the_engine() {
        assert_eq!(day_needs(6, 100.0e6), 36.0);
        assert!(day_needs(5_344, 100.0e6) < 86_400.0, "a fleet of 2,672 fits a day at 100 MH/s");
        assert!(day_needs(5_344, 30.0e6) > 86_400.0);
    }
}
