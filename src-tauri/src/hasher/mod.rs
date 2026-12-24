pub mod cpu;
pub mod difficulty;
pub mod gpu;
mod grind;
pub mod job;
pub mod kept;
pub mod pause;
pub mod pool;
pub mod retune;
pub mod scheduler;
pub mod tuner;
pub mod types;
pub mod work;

use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, OnceLock};
use tauri::{AppHandle, State};
use types::{TaskHandle, TaskParams, TaskRegistry, TaskStateSnapshot};

/// Global GPU state — initialized once at first task
static GPU_AVAILABLE: AtomicBool = AtomicBool::new(false);
static GPU_DEVICE: OnceLock<Arc<wgpu::Device>> = OnceLock::new();
static GPU_QUEUE: OnceLock<Arc<wgpu::Queue>> = OnceLock::new();
static GPU_INFO: OnceLock<gpu::GpuInfo> = OnceLock::new();
/// GPU init runs exactly once, and every caller WAITS for it. It used to be
/// an AtomicBool set to "done" before the device existed, so a pool worker
/// asking during the seconds of init read "done, unavailable" and ground its
/// task on the CPU — 19 threads per task on this 20-core machine. On
/// 2026-11-08 that happened at every launch, and one launch with ~3 CPU tasks
/// (57 hashing threads allocating a String per nonce) aborted 30 s later on a
/// malloc guard-corruption check inside `run_cpu_hash`.
static GPU_INIT: std::sync::Once = std::sync::Once::new();

// ── Runtime hashing config (agent-controllable via the structs_hash tool) ──
/// Master on/off for the hashing system. When false, no new tasks start.
static HASH_ENABLED: AtomicBool = AtomicBool::new(true);
/// Engine preference for new tasks: 0 = auto, 1 = force CPU, 2 = prefer GPU.
static ENGINE_PREF: AtomicU8 = AtomicU8::new(0);
/// DIFFICULTY_START override; 0 = use the compile-time default in `difficulty`.
static DIFFICULTY_START_OVERRIDE: AtomicU64 = AtomicU64::new(0);
/// Concurrent-grind cap. CONSUMED LIVE by `scheduler::admit` (the native
/// admission gate), and mirrored to the webapp `TASK.MAX_CONCURRENT_PROCESSES`
/// spawner cap.
static MAX_CONCURRENT: AtomicU64 = AtomicU64::new(5);
/// Opt-in adaptive tuning of difficulty_start/max_concurrent from solve history.
static AUTO_TUNE: AtomicBool = AtomicBool::new(false);

/// The hashing engine's configuration and the GPU it found, for the log
/// bundle manifest — a player's "hashing never starts" report is unanswerable
/// without exactly these values.
pub fn config_snapshot() -> serde_json::Value {
    serde_json::json!({
        "enabled": hash_enabled(),
        "paused": pause::paused(),
        "engine_pref": engine_pref_label(),
        "gpu_available": GPU_AVAILABLE.load(Ordering::Relaxed),
        "gpu": GPU_INFO.get().map(|i| serde_json::json!({
            "name": i.name, "backend": i.backend, "device_type": i.device_type,
        })),
        "difficulty_start_effective": difficulty_start(),
        "difficulty_start_configured": DIFFICULTY_START_OVERRIDE.load(Ordering::Relaxed),
        "difficulty_start_default": difficulty::DIFFICULTY_START,
        "max_concurrent": max_concurrent(),
        "auto_tune": auto_tune(),
    })
}

pub fn set_auto_tune(v: bool) {
    AUTO_TUNE.store(v, Ordering::Relaxed);
}
pub fn auto_tune() -> bool {
    AUTO_TUNE.load(Ordering::Relaxed)
}

/// Persisted mirror of the runtime hash knobs. Before this existed the knobs
/// were memory-only atomics that silently reset to defaults on every restart.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct HashConfig {
    pub enabled: bool,
    /// "auto" | "cpu" | "gpu"
    pub engine: String,
    /// 0 = compile-time default.
    pub difficulty_start: u64,
    pub max_concurrent: u64,
    pub auto_tune: bool,
    /// Grinding stands still and nothing is lost (`pause`).
    #[serde(default)]
    pub paused: bool,
    /// Kinds of proof in the order a free worker takes them.
    #[serde(default = "pause::default_first")]
    pub first: Vec<String>,
}

impl Default for HashConfig {
    fn default() -> Self {
        Self { enabled: true, engine: "auto".into(), difficulty_start: 0, max_concurrent: 5, auto_tune: false, paused: false, first: pause::default_first() }
    }
}

const HASH_CONFIG_FILE: &str = "hash_config.json";

/// Apply the persisted knob values to the runtime atomics. Call once at startup.
pub fn load_persisted_config() {
    let cfg: HashConfig = crate::mcp::config_store::load_config(HASH_CONFIG_FILE);
    set_hash_enabled(cfg.enabled);
    set_engine_pref(match cfg.engine.as_str() {
        "cpu" => 1,
        "gpu" => 2,
        _ => 0,
    });
    set_difficulty_start(cfg.difficulty_start);
    set_max_concurrent(cfg.max_concurrent.clamp(1, 64));
    set_auto_tune(cfg.auto_tune);
    pause::set_first(&cfg.first);
    pause::set(cfg.paused, None);
}

/// Snapshot the runtime atomics to disk. Call after any knob change (the
/// structs_hash config handler and the tuner both do).
pub fn persist_config() {
    let cfg = HashConfig {
        enabled: hash_enabled(),
        engine: engine_pref_label().to_string(),
        difficulty_start: DIFFICULTY_START_OVERRIDE.load(Ordering::Relaxed),
        max_concurrent: max_concurrent(),
        auto_tune: auto_tune(),
        paused: pause::paused(),
        first: pause::first(),
    };
    crate::mcp::config_store::save_config(HASH_CONFIG_FILE, &cfg);
}

pub fn set_hash_enabled(v: bool) {
    HASH_ENABLED.store(v, Ordering::Relaxed);
}
pub fn hash_enabled() -> bool {
    HASH_ENABLED.load(Ordering::Relaxed)
}
pub fn set_engine_pref(p: u8) {
    ENGINE_PREF.store(p, Ordering::Relaxed);
}
pub fn engine_pref_label() -> &'static str {
    match ENGINE_PREF.load(Ordering::Relaxed) {
        1 => "cpu",
        2 => "gpu",
        _ => "auto",
    }
}
pub fn set_difficulty_start(v: u64) {
    DIFFICULTY_START_OVERRIDE.store(v, Ordering::Relaxed);
}
/// Effective DIFFICULTY_START — the difficulty a worker waits for before it
/// starts grinding. Read live by the CPU/GPU workers each loop.
pub fn difficulty_start() -> u64 {
    let o = DIFFICULTY_START_OVERRIDE.load(Ordering::Relaxed);
    if o == 0 {
        difficulty::DIFFICULTY_START
    } else {
        o
    }
}
pub fn set_max_concurrent(v: u64) {
    MAX_CONCURRENT.store(v, Ordering::Relaxed);
    // A live raise should take effect without waiting for the next enqueue.
    pool::ensure_workers();
}
pub fn max_concurrent() -> u64 {
    MAX_CONCURRENT.load(Ordering::Relaxed)
}

/// Whether a NEW task should run on the GPU, honoring the engine preference.
/// Force-CPU never touches the GPU; auto/prefer-GPU use it only when present.
pub fn resolve_use_gpu() -> bool {
    if ENGINE_PREF.load(Ordering::Relaxed) == 1 {
        false
    } else {
        ensure_gpu_init()
    }
}

// ── Virtual-player PoW completion ──
// Hashes started for a virtual player (object_id → (HD index, task_type)). On
// completion the worker calls `maybe_complete_virtual`, which signs the
// completion tx AS that virtual player via the façade (the webapp TaskManager
// only ever signs as the primary, so virtual PoW can't go through it).
static VPLAYER_HASHES: std::sync::LazyLock<dashmap::DashMap<String, (u32, crate::mcp::types::TaskType)>> =
    std::sync::LazyLock::new(dashmap::DashMap::new);

pub fn register_vplayer_hash(object_id: String, index: u32, task_type: crate::mcp::types::TaskType) {
    VPLAYER_HASHES.insert(object_id, (index, task_type));
}

/// Who signs this object's completion, if anyone. Read before a restart so the
/// registration can be carried across it (see `retune`).
pub fn vplayer_hash(object_id: &str) -> Option<(u32, crate::mcp::types::TaskType)> {
    VPLAYER_HASHES.get(object_id).map(|v| *v)
}

// ── Borrowed proof-of-work ──
// A task somebody else owns, offered in chat, being ground here on their
// behalf. On completion we do NOT submit: the completion tx carries the
// signer as `creator` and only the owner's is accepted. The nonce goes back
// as a message and they submit it themselves.
//
// Keyed by object id, like the virtual-player registry above, and for the
// same reason: the worker only knows which object it solved.
#[derive(Debug, Clone)]
pub struct BorrowedWork {
    pub guild_id: String,
    pub room_id: String,
    /// The offer this answers, so the result threads under it.
    pub offer_event: String,
    pub task: String,
    pub target: Option<String>,
    pub block_start: u64,
    pub difficulty: u64,
}

static BORROWED_HASHES: std::sync::LazyLock<dashmap::DashMap<String, BorrowedWork>> =
    std::sync::LazyLock::new(dashmap::DashMap::new);

pub fn register_borrowed_hash(object_id: String, work: BorrowedWork) {
    BORROWED_HASHES.insert(object_id, work);
}

pub fn forget_borrowed_hash(object_id: &str) {
    BORROWED_HASHES.remove(object_id);
}

pub fn borrowed_hash(object_id: &str) -> Option<BorrowedWork> {
    BORROWED_HASHES.get(object_id).map(|v| v.clone())
}

/// Whether a solved borrowed task is worth posting back.
///
/// Split out so the decision can be tested without a running app: the report
/// itself spawns a task and needs a live Matrix session, but the judgement
/// is arithmetic.
pub fn borrowed_report_is_worth_sending(
    solved_anchor: u64,
    offered_anchor: u64,
    nonce: Option<&str>,
) -> bool {
    // A nonce is only valid against the cycle it was ground for. If the
    // cycle turned over mid-grind the proof is already dead, and posting it
    // would only invite the owner to spend a transaction discovering that.
    solved_anchor == offered_anchor && nonce.is_some_and(|n| !n.is_empty())
}

/// A task ground for somebody else: report the nonce, never submit it.
///
/// Deliberately a sibling of `maybe_complete_virtual` rather than a branch
/// inside it. The two do opposite things with the same result — one spends
/// the player's charge, the other spends nothing — and a shared code path
/// with a flag is one edit away from submitting a stranger's proof as
/// yourself.
pub fn maybe_report_borrowed(app_handle: &AppHandle, snap: &TaskStateSnapshot) {
    if !snap.result_exists {
        return;
    }
    let Some((_k, work)) = BORROWED_HASHES.remove(&snap.object_id) else {
        return;
    };
    let Some(nonce) = snap.result_nonce.clone().filter(|n| !n.is_empty()) else {
        return;
    };
    let proof = snap.result_hash.clone().unwrap_or_default();

    if !borrowed_report_is_worth_sending(snap.block_start, work.block_start, Some(&nonce)) {
        eprintln!(
            "[Comms] borrowed {} solved against anchor {} but the offer said {}; not reporting",
            snap.object_id, snap.block_start, work.block_start
        );
        return;
    }

    let object_id = snap.object_id.clone();
    let app = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        let body = format!(
            "Solved {} {} @{}: nonce {}",
            object_id, work.task, work.block_start, nonce
        );
        let payload = serde_json::json!({
            "v": 1, "kind": "result",
            "task": work.task, "object": object_id,
            "target": work.target,
            "block_start": work.block_start,
            "difficulty": work.difficulty,
            "nonce": nonce, "proof": proof,
        });
        // Threaded under the offer when somebody asked; a plain message when
        // this was volunteered, which is how crew work reports.
        let posted = if work.offer_event.is_empty() {
            crate::matrix::post_work(&work.guild_id, &work.room_id, &body, payload).await
        } else {
            crate::matrix::post_work_result(
                &work.guild_id, &work.room_id, &body, payload, &work.offer_event,
            )
            .await
        };
        match posted
        {
            Ok(_) => {
                // Volunteered crew work: remember the cycle is answered, or
                // the next pass grinds and posts the same nonce again.
                if work.offer_event.is_empty() {
                    crate::mcp::crew_work::note_reported(&object_id, work.block_start);
                }
                eprintln!("[Comms] reported borrowed proof for {}", object_id)
            }
            Err(e) => eprintln!("[Comms] could not report borrowed proof: {}", e),
        }
        let _ = &app;
    });
}

// ── Crew proof-of-work ──
// A task somebody in our crew owns, which they have granted us the right to
// FINISH. Unlike borrowed work, this one is submitted here: the chain checks
// the single `PermHash*` bit matching the message against the owner's player
// object (`keeper/player_cache.go` → `CanMineHashedBy`), and a grant makes our
// signature as good as theirs for this one purpose.
//
// Deliberately a third registry rather than a flag on the other two. The three
// do different things with the same solved nonce — submit as ourselves, report
// and submit nothing, submit for someone else — and the distance between
// "report a number" and "sign a transaction naming a stranger's object" is
// exactly the distance that should not be one mistyped boolean.
#[derive(Debug, Clone)]
pub struct CrewWork {
    /// The player who owns the object. Not read from the task: read from the
    /// chain when the work was selected, and carried so the ledger can credit
    /// the right person without asking again.
    pub owner_player: String,
    /// The crew this was done for — a Matrix room id.
    pub room_id: String,
    pub task: crate::mcp::types::TaskType,
    /// HD index of the identity that signs. Zero is the primary.
    pub index: u32,
}

static CREW_HASHES: std::sync::LazyLock<dashmap::DashMap<String, CrewWork>> =
    std::sync::LazyLock::new(dashmap::DashMap::new);

pub fn register_crew_hash(object_id: String, work: CrewWork) {
    CREW_HASHES.insert(object_id, work);
}

pub fn forget_crew_hash(object_id: &str) {
    CREW_HASHES.remove(object_id);
}

pub fn crew_hash(object_id: &str) -> Option<CrewWork> {
    CREW_HASHES.get(object_id).map(|v| v.clone())
}

/// How many crew tasks are registered here right now.
pub fn crew_hash_count() -> u64 {
    CREW_HASHES.len() as u64
}

/// Is this object already being ground here, for anyone?
///
/// The registry is keyed by object id alone and `start_hash_task_core` cancels
/// any existing task with the same id — so enqueueing a crew task for an
/// object we are already working would silently evict our own work. Asked
/// before a crew task is ever started.
pub fn already_hashing(object_id: &str, registry: &TaskRegistry) -> bool {
    registry.tasks.contains_key(object_id)
}

/// A task ground for a crewmate: submit it on their behalf.
///
/// The sibling of `maybe_complete_virtual`, and it carries the same staleness
/// guard for the same reason — the completion message has no anchor in it, so
/// the chain checks the nonce against its own current clock and a cycle that
/// turned over mid-grind makes the proof dead on arrival. That risk is HIGHER
/// here, not lower: the object is somebody else's, so its cycle can also be
/// closed by its owner, or by another crewmate, while we are still grinding.
pub fn maybe_complete_for_crew(app_handle: &AppHandle, snap: &TaskStateSnapshot) {
    if !snap.result_exists {
        return;
    }
    let Some((_k, work)) = CREW_HASHES.remove(&snap.object_id) else {
        return;
    };
    let kind = work.task;
    let Some(solved) = kept::Kept::from_snapshot(snap, work.index, kind) else {
        return;
    };
    let type_url = kind.completion_type_url();
    let payload = kind.completion_payload(&solved.object_id, &solved.proof, &solved.nonce);

    let app = app_handle.clone();
    let object_id = solved.object_id.clone();
    let solved_anchor = solved.anchor;
    tauri::async_runtime::spawn(async move {
        if let Err(why) = wait_until_it_passes(&solved).await {
            crate::mcp::telemetry::tlog(
                "crew",
                crate::mcp::telemetry::Sev::Notice,
                format!("{kind} proof for {}'s {object_id} abandoned: {}", work.owner_player, why.words()),
            );
            return;
        }
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        let struct_id = crate::mcp::types::StructId::parse(&object_id).ok();
        let mut ore_planet: Option<crate::mcp::types::PlanetId> = None;
        if let (Some(_), Some(sid)) = (anchor_field_for(kind), struct_id.as_ref()) {
            if let Ok((live, planet, _owner)) =
                crate::mcp::verify::solved_anchor_live(&client, sid, kind).await
            {
                ore_planet = planet;
                let live = live.get();
                if live != 0 && live != solved_anchor {
                    crate::mcp::telemetry::tlog(
                        "crew",
                        crate::mcp::telemetry::Sev::Notice,
                        format!(
                            "{kind} proof for {}'s {object_id} abandoned: solved against {solved_anchor}, \
                             chain is now at {live} — somebody got there first",
                            work.owner_player
                        ),
                    );
                    return;
                }
            }
        }
        let guard = ore_planet.map(|planet_id| crate::mcp::tx_retry::FreshAnchor {
            planet_id,
            task_type: kind,
            solved_anchor: crate::mcp::types::Block::new(solved_anchor),
        });

        PENDING_COMPLETIONS.insert(object_id.clone(), solved_anchor);
        let signed = crate::mcp::tx_retry::sign_with_retry_guarded(
            &app,
            work.index,
            type_url,
            payload,
            &crate::mcp::types::Context::parse(&format!("crew_complete:{object_id}")),
            guard,
        )
        .await;
        release_claim(&object_id, solved_anchor, &signed);

        match signed {
            Ok(v) => {
                crate::mcp::telemetry::tlog(
                    "crew",
                    crate::mcp::telemetry::Sev::Info,
                    format!("finished {kind} on {object_id} for {}", work.owner_player),
                );
                crate::mcp::crew_work::note_helped(&work, &object_id);
                // Tell the room where the receipt is. The owner cannot credit
                // what they cannot find, and a transaction they did not sign
                // is not something their client would otherwise look at.
                if let Some(tx) = v
                    .get("transactionHash")
                    .or_else(|| v.get("txhash"))
                    .and_then(|h| h.as_str())
                {
                    crate::mcp::crew_pay::announce(&work, &object_id, solved_anchor, tx).await;
                }
            }
            Err(e) => {
                // A loss here is ordinary and cheap: the ante throttles proofs
                // to one per object per block, so a crewmate who beat us to it
                // costs a rejected transaction and nothing else.
                crate::mcp::telemetry::tlog(
                    "crew",
                    crate::mcp::telemetry::Sev::Notice,
                    format!("{kind} completion for {object_id} did not land: {e}"),
                );
            }
        }
    });
}

/// Completions that have been dispatched but not yet resolved, as
/// `object_id -> the anchor the proof was solved against`.
///
/// The signing façade is serial, so a completion can sit in the admission gate
/// for the best part of an hour when a backlog drains. For that whole time the
/// chain's clock still reads the OLD anchor — the cycle has not been closed
/// yet — so the harvest loop saw a ripe struct and re-issued the very same
/// proof. Measured over six hours: 3,076 of 3,233 structs were solved TWICE,
/// and 693 sent a second completion. The wasted GPU barely matters at
/// difficulty 1; the wasted QUEUE SLOTS do, because that is the scarce serial
/// resource the whole economy is throttled by.
static PENDING_COMPLETIONS: std::sync::LazyLock<dashmap::DashMap<String, u64>> =
    std::sync::LazyLock::new(dashmap::DashMap::new);

/// Release a completion's claim once its sign returns. A sync sign returns
/// after inclusion, so the claim goes now. An ASYNC sign returns at mempool
/// acceptance, a block before the chain's clock moves: releasing then let the
/// next scan see the old clock and solve the same proof again. So the claim
/// stays until the settlement window has passed. It can only ever block this
/// same anchor, and once the completion lands the clock has moved on; if it
/// was dropped, the struct is free to retry after the window.
fn release_claim(object_id: &str, anchor: u64, signed: &Result<serde_json::Value, String>) {
    let is_async = signed.as_ref().is_ok_and(|v| v.get("async").and_then(|a| a.as_bool()) == Some(true));
    if !is_async {
        PENDING_COMPLETIONS.remove(object_id);
        return;
    }
    let id = object_id.to_string();
    SETTLING.insert(id.clone(), ());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(ASYNC_CLAIM_SECS)).await;
        SETTLING.remove(&id);
        PENDING_COMPLETIONS.remove_if(&id, |_, a| *a == anchor);
    });
}

/// Completions accepted but not yet seen in a block: their claim is
/// [`release_claim`]'s to drop, nobody else's.
static SETTLING: std::sync::LazyLock<dashmap::DashMap<String, ()>> = std::sync::LazyLock::new(dashmap::DashMap::new);

/// How long an async completion keeps its claim: the settler's 90 s window
/// plus slack.
const ASYNC_CLAIM_SECS: u64 = 120;

/// Completions solved and waiting to be signed (object id → anchor).
pub fn completions_in_flight() -> Vec<(String, u64)> {
    PENDING_COMPLETIONS.iter().map(|e| (e.key().clone(), *e.value())).collect()
}

/// The anchor this object already has a completion in flight for, if any.
pub fn completion_in_flight(object_id: &str) -> Option<u64> {
    PENDING_COMPLETIONS.get(object_id).map(|v| *v)
}

/// Claim this cycle while a completion is being signed for it.
///
/// Held by every path that submits, not just the local harvest one: a proof
/// arriving from a crewmate has to take the same claim, or our own loop would
/// see a still-ripe struct and grind the very same proof beside it.
pub fn note_completion_in_flight(object_id: &str, anchor: u64) {
    PENDING_COMPLETIONS.insert(object_id.to_string(), anchor);
}

pub fn clear_completion_in_flight(object_id: &str) {
    PENDING_COMPLETIONS.remove(object_id);
}

/// If the completed task belongs to a virtual player, sign+broadcast its
/// completion tx (mine/refine/build/raid) as that player. No-op otherwise.
pub fn maybe_complete_virtual(app_handle: &AppHandle, snap: &TaskStateSnapshot) {
    if !snap.result_exists {
        return;
    }
    let Some((_k, (index, kind))) = VPLAYER_HASHES.remove(&snap.object_id) else {
        return;
    };
    let Some(solved) = kept::Kept::from_snapshot(snap, index, kind) else {
        crate::mcp::telemetry::tlog(
            "hasher",
            crate::mcp::telemetry::Sev::Error,
            format!("{kind} on {} finished without a usable proof", snap.object_id),
        );
        return;
    };
    // Claimed from the moment it is solved: it may wait for its opening gate,
    // and until it lands the job still looks open to the loops.
    PENDING_COMPLETIONS.insert(solved.object_id.clone(), solved.anchor);
    submit_virtual(app_handle, solved, false);
}

/// Why a solved proof is not going out now.
enum NotNow {
    /// Its job is over: let it go.
    Dead(&'static str),
    /// It stays good; try again when this has passed.
    Blocked(&'static str),
}

impl NotNow {
    fn words(&self) -> &'static str {
        match self {
            NotNow::Dead(w) | NotNow::Blocked(w) => w,
        }
    }
}

/// Hold a solved proof until the chain would take it. A build's or raid's can
/// be found before its opening gate; sent early it is refused, and the fee-free
/// allowance and the block's one proof slot go with it.
async fn wait_until_it_passes(solved: &kept::Kept) -> Result<(), NotNow> {
    loop {
        match kept::standing_now(solved) {
            kept::Standing::Passes => return Ok(()),
            kept::Standing::Dead(w) => return Err(NotNow::Dead(w)),
            kept::Standing::Blocked(w) => return Err(NotNow::Blocked(w)),
            kept::Standing::TooSoon => tokio::time::sleep(std::time::Duration::from_millis(400)).await,
        }
    }
}

/// Send one solved proof of a replicant's. Held up by its Order (or the
/// signer's pause) it is kept with its claim; any other end lets it go.
pub(crate) fn submit_virtual(app_handle: &AppHandle, solved: kept::Kept, by_hand: bool) {
    kept::signing(&solved);
    let app = app_handle.clone();
    tauri::async_runtime::spawn(async move {
        match send_virtual(&app, &solved, by_hand).await {
            Some(why) => kept::hold(&solved, &why),
            None => {
                kept::done(&solved.object_id, solved.anchor);
                // An async sign keeps its claim a while longer (release_claim).
                if !SETTLING.contains_key(&solved.object_id) {
                    PENDING_COMPLETIONS.remove_if(&solved.object_id, |_, a| *a == solved.anchor);
                }
            }
        }
    });
}

/// `Some(why)` when nothing was sent because something holds it.
async fn send_virtual(app: &AppHandle, solved: &kept::Kept, by_hand: bool) -> Option<String> {
    match wait_until_it_passes(solved).await {
        Ok(()) => {}
        Err(NotNow::Blocked(why)) => return Some(why.into()),
        Err(NotNow::Dead(why)) => {
            crate::mcp::telemetry::tlog(
                "hasher",
                crate::mcp::telemetry::Sev::Notice,
                format!("{} proof for {} abandoned: {why}", solved.kind, solved.object_id),
            );
            return None;
        }
    }
    let kept::Kept { index, kind, .. } = *solved;
    let (nonce, proof) = (&solved.nonce, &solved.proof);
    // Completion msg by task type. `creator` is injected by the façade signer.
    // The nonce is passed through as the string it is.
    let type_url = kind.completion_type_url();
    let payload = kind.completion_payload(&solved.object_id, proof, nonce);
    let object_id = solved.object_id.clone();
    let solved_anchor = solved.anchor;
    let task_kind = kind;
    let task_type = kind;
    {
        // ── Is the proof still anchored to a live cycle? ──────────────────
        // The completion message carries only {structId, proof, nonce} — NO
        // anchor. The chain verifies our nonce against ITS current
        // blockStartOre*, so if the cycle restarted between solving and
        // submitting, the proof is dead on arrival and the tx is wasted. That
        // is the "work failure for input (…)" class: the input in the error is
        // the CHAIN's reconstruction — its anchor, our nonce — which is why the
        // block in it always looks correct.
        //
        // Measured 6 of 457 completions (1.3%). Cheap to avoid: one read turns
        // a guaranteed chain rejection into a skip, and auto_harvest re-issues
        // against the new anchor on its next pass.
        // The ore planet is also remembered, so the SAME check can be repeated
        // after the admission gate — the wait there is where most staleness is
        // actually introduced (see tx_retry::FreshAnchor).
        let mut ore_planet: Option<crate::mcp::types::PlanetId> = None;
        let mut owner: Option<crate::mcp::types::PlayerId> = None;
        // A raid's object is a fleet and has no entry here; it goes unchecked.
        let struct_id = crate::mcp::types::StructId::parse(&object_id).ok();
        if let (Some(_), Some(sid)) = (anchor_field_for(task_kind), struct_id.as_ref()) {
            // Source-switched read (mcp/verify.rs): Guild API work view by
            // default, LCD on failover. Chain v0.21.0: the ore clock hangs off
            // the PLANET the rig stands on; verify resolves that itself.
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            if let Ok((live, planet, who)) =
                crate::mcp::verify::solved_anchor_live(&client, sid, task_kind).await
            {
                ore_planet = planet;
                owner = who;
                let live = live.get();
                if live != 0 && live != solved_anchor {
                    crate::mcp::telemetry::tlog(
                        "hasher",
                        crate::mcp::telemetry::Sev::Notice,
                        format!(
                            "{task_kind} proof for {object_id} abandoned: solved against anchor \
                             {solved_anchor}, chain is now at {live} (cycle restarted mid-solve)"
                        ),
                    );
                    return None;
                }
            }
        }
        // Re-tested once the gate slot is won, immediately before broadcast.
        if let (crate::mcp::types::TaskType::Build, Some(sid)) = (task_kind, struct_id.as_ref()) {
            // The struct may already be Online: its completion landed and the
            // struct_status frame was lost on the way into the snapshot, so
            // the build loop re-issued this task. One indexed read beats a
            // rejected tx ("is built but must be building") and a wasted
            // gate slot — 19 of them in one hour on 2026-09-04.
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            if let Ok(live) = crate::mcp::verify::struct_state_live(&client, sid).await {
                if live.built || live.destroyed {
                    crate::mcp::perception::note_struct_built(&object_id);
                    crate::mcp::telemetry::tlog(
                        "hasher",
                        crate::mcp::telemetry::Sev::Notice,
                        format!(
                            "BUILD proof for {object_id} abandoned: already {} on chain (snapshot missed the frame)",
                            if live.destroyed { "destroyed" } else { "built" }
                        ),
                    );
                    return None;
                }
            }
        }
        let clock_planet = ore_planet.clone();
        let guard = ore_planet.map(|planet_id| crate::mcp::tx_retry::FreshAnchor {
            planet_id,
            task_type: task_kind,
            solved_anchor: crate::mcp::types::Block::new(solved_anchor),
        });
        // Route through tx_retry — NOT vplayer_bridge directly. This is the
        // most important tx class in the economy (every mine/refine/build/raid
        // payoff), and signing it raw meant success AND failure were reported
        // only to stderr: nothing in `tx_attempts`, nothing in the board feed,
        // nothing queryable. A 15-day, ~600k-solve futile-mining incident went
        // undetected precisely because of that blind spot. Now every completion
        // is ledgered like any other tx (sequence-mismatch retry only).
        // `pow_complete:<struct>:<kind>` — or, for a raid, the fleet id, which
        // the free-form parse keeps verbatim (it names no player either way).
        let context = if by_hand { solved.hand_context() } else { solved.context() };
        // A completion is a charged action like any other: hold the owner's
        // charge window for it, and do not queue into a block in which a
        // build initiate or defense set is already spending it. The wait is
        // short (a block is ~5 s); a proof is never abandoned for it.
        let _charge = match owner.clone().filter(|_| crate::mcp::loop_util::is_charged_type(type_url)) {
            Some(pid) => {
                let r = crate::mcp::loop_util::reserve_charge_when_free(&pid, 20_000).await;
                if r.is_none() {
                    crate::mcp::telemetry::tlog(
                        "hasher",
                        crate::mcp::telemetry::Sev::Notice,
                        format!("{task_type} completion for {object_id}: {pid}'s charge window stayed busy for 20 s — queuing anyway"),
                    );
                }
                r
            }
            None => None,
        };
        let sent_on = crate::mcp::production::today();
        let signed = crate::mcp::tx_retry::sign_with_retry_guarded(
            app, index, type_url, payload, &context, guard,
        )
        .await;
        if let Err(e) = &signed {
            if crate::mcp::order_book::is_hold_refusal(e) {
                // The claim stays: this cycle is solved, only not sent.
                return Some(crate::mcp::order_book::refusal_why(&context.to_string()).unwrap_or_else(|| "dropped by a hold".into()));
            }
        }
        release_claim(&object_id, solved_anchor, &signed);
        match signed
        {
            Ok(v) => {
                crate::mcp::loop_util::COMPLETION_BACKOFF.clear(&object_id);
                crate::mcp::telemetry::tlog(
                    "hasher",
                    crate::mcp::telemetry::Sev::Debug,
                    format!("{task_type} completion signed for {object_id} (vplayer {index})"),
                );
                // A daily step: the rig is off and its clock clear until the
                // next one, and the run is a step further.
                if let Some(planet) = clock_planet.as_ref() {
                    crate::mcp::perception::note_step_landed(planet, task_kind);
                }
                if let Some(pid) = owner.as_ref().filter(|_| kind.is_ore()) {
                    step_landed(pid.as_str(), kind, v.get("async").and_then(|a| a.as_bool()) == Some(true), sent_on);
                }
            }
            // Good proof, wrong moment: a visitor arrived, or the ore was
            // taken, between the check above and the block. It keeps.
            Err(e) if solved.pricing.is_daily() && (e.contains("under_raid") || e.contains("requires ore")) => {
                PENDING_COMPLETIONS.insert(object_id.clone(), solved_anchor);
                return Some(if e.contains("under_raid") { "a raider is at the planet" } else { "no ore to refine" }.into());
            }
            Err(e) if e.contains("work failure") => {
                // The book thought a step was open that is not.
                if let Some(pid) = owner.as_ref() {
                    crate::mcp::production::forget(pid.as_str());
                }
                // Our anchor disagreed with the chain's clock: the snapshot is
                // stale for that planet. Refresh the clocks now, not in two
                // minutes, and say so.
                crate::mcp::telemetry::tlog(
                    "hasher",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("{task_type} completion REJECTED for {object_id} (vplayer {index}): stale anchor {solved_anchor} — forcing a clock refresh: {e}"),
                );
                crate::mcp::perception::request_hot_refresh(&crate::mcp::cosmos_client::CosmosClient::new());
                // A rejected ore/build anchor is a disagreement the proof
                // sampler may not have seen (the pick hashed unproven): put
                // every pick back on a full proof for the next hour.
                if task_type != crate::mcp::types::TaskType::Raid {
                    crate::mcp::verify::note_presign_rejected();
                }
            }
            Err(e) => {
                // Surface failures loudly: a completion that never lands leaves
                // the anchor frozen, so the harvest loop will re-issue the same
                // proof indefinitely. That treadmill must be visible — and, when
                // the refusal was a verdict, slowed.
                if !crate::mcp::tx_retry::worth_retrying_soon(&e) {
                    crate::mcp::loop_util::COMPLETION_BACKOFF.fail(&object_id);
                }
                crate::mcp::telemetry::tlog(
                    "hasher",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("{task_type} completion FAILED for {object_id} (vplayer {index}): {e}"),
                );
            }
        }
    }
    None
}

static STEP_LANDED_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Milliseconds since the chain last took a daily step of ours; `None` = not
/// since the app started.
pub fn step_landed_ago_ms() -> Option<f64> {
    let at = STEP_LANDED_MS.load(std::sync::atomic::Ordering::Relaxed);
    (at > 0).then(|| (types::now_millis() - at as f64).max(0.0))
}

/// A daily step of ours was taken: move the book on and count it. One only
/// accepted so far may still be dropped, so that player is read again once it
/// has had time to settle.
fn step_landed(player: &str, kind: crate::mcp::types::TaskType, is_async: bool, sent_on: u64) {
    STEP_LANDED_MS.store(types::now_millis() as u64, std::sync::atomic::Ordering::Relaxed);
    // Sent before midnight and answered after it: which day took it is the
    // chain's to say, and a wrong guess would skip today's step.
    let paid = if sent_on == crate::mcp::production::today() {
        crate::mcp::production::note_credited(player, kind)
    } else {
        crate::mcp::production::forget(player);
        false
    };
    crate::mcp::production::count(kind, paid);
    crate::mcp::production::save();
    if is_async {
        let player = player.to_string();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(ASYNC_CLAIM_SECS)).await;
            crate::mcp::production::forget(&player);
        });
    }
}

/// Where a task type's proof anchor lives on chain.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Anchor {
    /// A field on the struct's own `structAttributes`.
    StructField(&'static str),
    /// The shared ore clock on the PLANET the struct stands on.
    PlanetOreClock,
}

/// Which on-chain value anchors this task type's proof.
///
/// Chain v0.21.0 moved the mine/refine clocks off the struct and onto the
/// planet, so MINE and REFINE resolve through the struct's location. BUILD is
/// still a struct attribute. RAID anchors on the planet too, but its object_id
/// is a FLEET rather than a struct, so it has no entry here and is left
/// unchecked.
fn anchor_field_for(task_type: crate::mcp::types::TaskType) -> Option<Anchor> {
    use crate::mcp::types::TaskType;
    match task_type {
        TaskType::Mine | TaskType::Refine => Some(Anchor::PlanetOreClock),
        TaskType::Build => Some(Anchor::StructField("blockStartBuild")),
        TaskType::Raid | TaskType::Sell => None,
    }
}

#[cfg(test)]
mod completion_tests {
    use super::{completion_in_flight, PENDING_COMPLETIONS};

    /// The re-issue loop this prevents: a completion waits at the serial signing
    /// gate, the chain's clock therefore still reads the old anchor, the struct
    /// still looks ripe, and the harvest loop grinds the identical proof again.
    /// The claim must be keyed by ANCHOR, not merely by struct: releasing it on
    /// the next cycle is what lets the struct keep earning.
    #[test]
    fn a_queued_completion_claims_only_its_own_cycle() {
        PENDING_COMPLETIONS.insert("5-161258".to_string(), 2_303_353);

        // Same cycle → the loop must not re-issue.
        assert_eq!(completion_in_flight("5-161258"), Some(2_303_353));
        // A struct with nothing in flight is untouched.
        assert_eq!(completion_in_flight("5-999999"), None);
        // The NEXT cycle has a different anchor, so the guard cannot match it
        // and the struct is free to earn again.
        assert_ne!(completion_in_flight("5-161258"), Some(2_303_400));

        PENDING_COMPLETIONS.remove("5-161258");
        assert_eq!(completion_in_flight("5-161258"), None);
    }
}

#[cfg(test)]
mod anchor_tests {
    /// A borrowed proof is only worth posting while its cycle is still live.
    #[test]
    fn a_proof_from_a_turned_over_cycle_is_not_reported() {
        use super::borrowed_report_is_worth_sending as ok;

        assert!(ok(812004, 812004, Some("918273645")), "same anchor, real nonce");

        // The cycle turned over mid-grind. The nonce is already dead: the
        // chain verifies against ITS current anchor, so posting this would
        // only invite the owner to spend a transaction finding that out.
        assert!(!ok(812010, 812004, Some("918273645")), "cycle moved on");
        assert!(!ok(812004, 812010, Some("918273645")), "…in either direction");

        // A completion with no nonce is not a completion.
        assert!(!ok(812004, 812004, None));
        assert!(!ok(812004, 812004, Some("")));
    }

    use super::{anchor_field_for, Anchor};

    #[test]
    fn each_struct_task_type_knows_its_anchor() {
        // Chain v0.21.0: the ore clocks live on the PLANET, shared by every rig
        // on it. Resolving these against the struct reads a permanent 0, which
        // this guard treats as "unknown" and waves through — so pointing them
        // back at a struct field silently disables the staleness check.
        use crate::mcp::types::TaskType;
        assert_eq!(anchor_field_for(TaskType::Mine), Some(Anchor::PlanetOreClock));
        assert_eq!(anchor_field_for(TaskType::Refine), Some(Anchor::PlanetOreClock));
        assert_eq!(
            anchor_field_for(TaskType::Build),
            Some(Anchor::StructField("blockStartBuild"))
        );
        // RAID's object_id is a fleet, not a struct, so it must NOT be checked
        // here — doing so would abandon every raid proof.
        assert_eq!(anchor_field_for(TaskType::Raid), None);
        assert_eq!(TaskType::parse("nonsense"), None, "an unknown kind never reaches the anchor table");
    }

    /// A task restarted under the same pid (the watchdog's stall remedy, a raid
    /// retune) is registered BEFORE the old worker unwinds into `reap_self`.
    /// `reap_self` used to drop the vplayer mapping unconditionally, so the old
    /// worker silently unregistered the REPLACEMENT's completion signer: the
    /// new proof solved, `maybe_complete_virtual` found no entry and returned,
    /// and the work was thrown away with nothing logged.
    #[test]
    fn a_restarted_task_keeps_its_vplayer_registration() {
        use crate::hasher::types::{fixtures, TaskHandle, TaskRegistry};
        use crate::mcp::types::TaskType;
        use std::sync::Arc;

        let pid = "9-61-reap-test";
        let registry = Arc::new(TaskRegistry::new());
        let raid = || Arc::new(TaskHandle::new(fixtures::timed(TaskType::Raid, pid, 2_000_000, 175)).unwrap());
        let (old, new) = (raid(), raid());

        // The replacement is what the registry holds; the old handle is the one
        // whose worker is unwinding.
        registry.tasks.insert(pid.to_string(), new.clone());
        super::register_vplayer_hash(pid.to_string(), 7, TaskType::Raid);

        super::reap_self(&registry, pid, &old);
        assert!(
            super::vplayer_hash(pid).is_some(),
            "the superseded worker must not unregister the replacement's signer"
        );
        assert!(registry.tasks.contains_key(pid), "nor evict the replacement");

        // The genuine owner's reap still cleans up.
        super::reap_self(&registry, pid, &new);
        assert!(super::vplayer_hash(pid).is_none());
        assert!(!registry.tasks.contains_key(pid));
    }
    #[test]
    fn stopping_a_reviewed_proof_leaves_replacements_and_solutions_alone() {
        use crate::hasher::types::{fixtures, TaskHandle, TaskRegistry};
        use std::sync::Arc;
        let registry = TaskRegistry::new();
        let task = || TaskHandle::new(fixtures::timed(crate::mcp::types::TaskType::Raid, "9-61", 2_000_000, 175)).unwrap();
        let first = task();
        let replacement = Arc::new(task());
        registry.tasks.insert("9-61".into(), replacement.clone());
        let stop = |run: &uuid::Uuid| super::stop_proof(&registry, "9-61", Some(&run.to_string()));
        assert!(stop(&first.run_id).is_err());
        replacement.progress.lock().unwrap().result_exists = true;
        assert!(stop(&replacement.run_id).is_err());
        assert!(!replacement.is_cancelled());
        replacement.progress.lock().unwrap().result_exists = false;
        assert!(stop(&replacement.run_id).is_ok());
        assert!(replacement.is_cancelled());
        assert!(!registry.tasks.contains_key("9-61"));
    }

}

pub fn ensure_gpu_init() -> bool {
    // A panic inside init must not poison the Once — every later caller
    // (each pool worker, outside its catch_unwind) would panic too. A
    // panicking driver is "no GPU", as it was before.
    GPU_INIT.call_once(|| match std::panic::catch_unwind(gpu::try_init_gpu).ok().flatten() {
        Some((device, queue, info)) => {
            let _ = GPU_DEVICE.set(Arc::new(device));
            let _ = GPU_QUEUE.set(Arc::new(queue));
            let _ = GPU_INFO.set(info);
            GPU_AVAILABLE.store(true, std::sync::atomic::Ordering::SeqCst);
            eprintln!("[Structs Hasher] GPU available — will use GPU for hashing");
        }
        None => {
            eprintln!("[Structs Hasher] No GPU available — using CPU only");
        }
    });
    GPU_AVAILABLE.load(std::sync::atomic::Ordering::SeqCst)
}

/// Core hash start logic, usable from both Tauri commands and MCP tools
pub fn start_hash_task_core(
    params: TaskParams,
    app: AppHandle,
    registry: &Arc<TaskRegistry>,
) -> Result<(), String> {
    if !hash_enabled() {
        return Err("Hashing is disabled. Re-enable with structs_hash config { enabled: true }.".to_string());
    }
    let pid = params.object_id.clone();
    // Before anything is cancelled: work that cannot be ground must not evict
    // work that can.
    let handle = Arc::new(TaskHandle::new(params)?);

    // Cancel any existing task with the same PID
    if let Some(existing) = registry.tasks.remove(&pid) {
        existing.1.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    registry.tasks.insert(pid.clone(), handle.clone());

    // No thread here: the task waits in the pool's pending queue and a bounded
    // worker (≤ max_concurrent) picks it up once ripe. Thread-per-task at this
    // point is what drove the process past 1,500 threads at fleet scale.
    pool::enqueue(&app, registry, handle);
    Ok(())
}

/// Read `object_id`'s open job from the chain and start grinding it. The one
/// way our own loops and tools begin a proof: the challenge comes from the
/// chain or there is no proof. `difficulty_start` overrides the pool's for a
/// build. Returns the job, or why there is none.
pub async fn start_job(
    app: &AppHandle,
    registry: &Arc<TaskRegistry>,
    client: &crate::mcp::cosmos_client::CosmosClient,
    kind: crate::mcp::types::TaskType,
    object_id: &str,
    difficulty_start: Option<u64>,
) -> Result<job::Job, String> {
    let found = job::read(client, kind, object_id).await?;
    let params = TaskParams { difficulty_start, ..TaskParams::from_job(&found) };
    start_hash_task_core(params, app.clone(), registry)?;
    Ok(found)
}

/// Release a finished task's registry slot so the worker thread is reclaimed
/// (its retained JoinHandle drops with the TaskHandle instead of lingering as a
/// zombie — one leaked thread per completed proof was the source of the
/// grows-over-time thread/memory bloat). Ptr-eq guard: never evict a NEWER task
/// re-issued for the same struct while this one was running.
fn reap_self(registry: &Arc<TaskRegistry>, pid: &str, handle: &Arc<TaskHandle>) {
    registry.tasks.remove_if(pid, |_, registered| {
        if !Arc::ptr_eq(registered, handle) {
            return false;
        }
        // Check and release under the same registry entry lock. A review or
        // watchdog restart can install a replacement as the old worker exits.
        VPLAYER_HASHES.remove(pid);
        retune::forget(pid);
        true
    });
}

#[tauri::command]
pub async fn start_hash_task(
    params: TaskParams,
    app: AppHandle,
    registry: State<'_, Arc<TaskRegistry>>,
) -> Result<(), String> {
    // Same path as MCP-started tasks: registry insert + pool enqueue.
    start_hash_task_core(params, app, registry.inner())
}

/// The webapp read newer rules for work it already handed over: a moved shield,
/// a raider at the planet, a later limit. The grind goes on from where it is.
#[tauri::command]
pub async fn update_hash_task(params: TaskParams, registry: State<'_, Arc<TaskRegistry>>) -> Result<bool, String> {
    Ok(registry.tasks.get(&params.object_id).is_some_and(|t| t.update_rules(&params)))
}

#[tauri::command]
pub async fn stop_hash_task(
    pid: String,
    expected_run: Option<String>,
    registry: State<'_, Arc<TaskRegistry>>,
) -> Result<(), String> {
    stop_proof(&registry, &pid, expected_run.as_deref())
}

pub(crate) fn stop_proof(registry: &TaskRegistry, pid: &str, expected_run: Option<&str>) -> Result<(), String> {
    let removed = registry.tasks.remove_if(pid, |_, task| {
        if let Some(reviewed) = expected_run {
            if task.run_id.to_string() != reviewed {
                return false;
            }
            let progress = task.progress.lock().unwrap_or_else(|e| e.into_inner());
            if progress.result_exists || !matches!(progress.status.as_str(), "starting" | "running" | "waiting") {
                return false;
            }
            task.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
        } else {
            task.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        VPLAYER_HASHES.remove(pid);
        retune::forget(pid);
        forget_borrowed_hash(pid);
        crate::mcp::depots::forget_sale(pid);
        true
    });
    if expected_run.is_some() && removed.is_none() {
        return Err("This proof finished or restarted. Refresh the queue.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn list_hash_tasks(
    registry: State<'_, Arc<TaskRegistry>>,
) -> Result<serde_json::Value, String> {
    let mut tasks = vec![];
    for entry in registry.tasks.iter() {
        let s = entry.value().snapshot();
        tasks.push(serde_json::json!({
            "task_id": s.object_id,
            "task_type": s.task_type,
            "object_type": s.object_type,
            "target_id": s.target_id,
            "status": s.status,
            "hashrate": s.estimated_hashrate,
            "work_range": s.work_range,
            "score_limit": s.score_limit,
            "first_legal_height": s.first_legal_height,
            "deadline": s.deadline,
            "expires_height": s.expires_height,
            "step": s.step,
            "difficulty_now": s.difficulty_now(),
            "difficulty_start": s.difficulty_start,
            "result_exists": s.result_exists,
            "result_difficulty": s.result_difficulty,
            "result_nonce": s.result_nonce,
            "iterations": s.iterations,
            "iterations_since_last_start": s.iterations_since_last_start,
            "nonce_start": s.nonce_start,
            "nonce_current": s.nonce_current,
            "block_start": s.block_start,
            "block_checkpoint": s.block_checkpoint,
            "block_current_estimated": s.block_current_estimated,
            "process_start_time": s.process_start_time,
            "last_status_change_time": s.last_status_change_time,
            "process_end_time": s.process_end_time,
            "challenge": s.challenge,
        }));
    }

    // Engine — global since the GPU/CPU decision is shared across all tasks.
    let gpu_available = ensure_gpu_init();
    let engine = if gpu_available { "gpu" } else { "cpu" };

    let mut payload = serde_json::json!({
        "engine": engine,
        "gpu_available": gpu_available,
        "active_tasks": tasks.len(),
        "tasks": tasks,
    });

    if gpu_available {
        if let Some(info) = GPU_INFO.get() {
            payload["gpu_info"] = serde_json::json!({
                "name": info.name,
                "backend": info.backend,
                "device_type": info.device_type,
            });
        }
    } else {
        // For CPU mode, report the thread count we'd actually use (matches
        // the eprintln in start_hash_task_core: cpus - 1, min 1).
        let threads = num_cpus::get().saturating_sub(1).max(1);
        payload["cpu_threads"] = serde_json::json!(threads);
        payload["cpu_total_cores"] = serde_json::json!(num_cpus::get());
    }

    Ok(payload)
}

#[tauri::command]
pub async fn get_hash_task_progress(
    pid: String,
    registry: State<'_, Arc<TaskRegistry>>,
) -> Result<Option<TaskStateSnapshot>, String> {
    Ok(registry.tasks.get(&pid).map(|entry| entry.snapshot()))
}
