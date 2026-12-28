//! Watchdog: detects stale/stuck automation and (policy-gated) self-heals.
//!
//! The GrassManager incident established the failure class this guards
//! against: a loop dies or wedges while the surrounding process looks healthy,
//! and nobody notices until a raid lands unanswered. Every loop reports
//! liveness here (cheap in-memory mirror of the `loop_runs` table, so checks
//! never touch SQLite); `check()` runs from the always-alive Rust timer in
//! `main.rs` — deliberately NOT from the sync tick, because a stalled sync
//! tick is one of the conditions being detected.
//!
//! Remediation (reset a wedged single-flight guard, cancel a stalled hash
//! task, re-nudge the sync tick) runs only while the `watchdog_remediate`
//! policy is enabled (default on). Every finding and every remedy is logged to
//! the telemetry `events` table (component `watchdog`); a finding (once an
//! episode) and its first fix are ORDER Damage control's lines on the
//! attributed feed; a native notification fires only when the same remedy
//! has failed twice in a row — detection is loud, healing is quiet. The
//! machine's verdict is not decided here: `status::status()` judges what
//! [`watch`] measures.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use serde_json::{json, Value};
use tauri::{Emitter, Manager};

use crate::hasher::types::{now_millis, TaskRegistry};
use crate::mcp::policy::POLICY_ENGINE;
use crate::mcp::telemetry::{tlog, tlog_kv, Sev};
use crate::mcp::{auto_build, auto_defend, auto_harvest, auto_infuse};

/// Self-throttle: run detections at most this often.
const CHECK_EVERY_MS: f64 = 60_000.0;
/// A loop is OVERDUE when enabled and idle for this many × its interval.
const OVERDUE_FACTOR: f64 = 2.0;
/// A loop is WEDGED when a scan has been "running" this long (its single-flight
/// AtomicBool never cleared — a hang past an .await or a panic outside a body).
const LOOP_STUCK_MS: f64 = 15.0 * 60_000.0;
/// A hash task is STALLED when status is "running" but iterations haven't
/// moved for this long.
const HASH_STALL_MS: f64 = 5.0 * 60_000.0;
/// A task that has NEVER completed an iteration is not stalled — it is queued
/// behind easier work. The scheduler admits easiest-first, so the hardest proof
/// in a busy queue (a RAID at difficulty 46 behind 28 difficulty-8 mines) can
/// legitimately sit at zero iterations for a long time. Reaping it at the
/// 5-minute stall threshold is how a raid proof silently disappeared while its
/// window stayed open on-chain and its fleet sat parked at the target.
///
/// Zombies (workers that died without observing the cancel flag) also sit at
/// zero forever, so they still get collected — just on a horizon long enough
/// that real work is not mistaken for them.
const HASH_STARVED_MS: f64 = 45.0 * 60_000.0;
/// A stalled task is restarted in place (same pid, resuming nonce) this many
/// times before it is dropped and reported. Ten restarts at the 5-minute stall
/// horizon is ~an hour of a task making no progress at all — long past what a
/// slow-but-alive engine looks like.
const MAX_HASH_RESTARTS: u32 = 10;
/// The sync tick is STALLED when nothing has synced for this many × the
/// current sync interval.
const SYNC_STALL_FACTOR: f64 = 3.0;
/// Native notification threshold: same remedy failed this many checks in a row.
const NOTIFY_AFTER_FAILURES: u32 = 2;
/// A finding that persists is repeated in the feed no more often than this.
const FEED_REPEAT_MS: f64 = 30.0 * 60_000.0;
/// …and as a native notification no more often than this.
const NOTIFY_REPEAT_MS: f64 = 60.0 * 60_000.0;
/// A finding absent for this long is over; seen again sooner, it is the same
/// episode flapping and stays quiet.
const EPISODE_GAP_MS: f64 = 10.0 * 60_000.0;
/// A loop is FAILING when this many scans in a row erred without acting…
const FAILING_RUNS: u32 = 10;
/// …over at least this long (the response loop scans every few seconds).
const FAILING_MS: f64 = 10.0 * 60_000.0;
/// Don't reload the webview more often than this. A reload is cheap for Rust
/// (the GPU proofs and every loop live there) but it restarts the webapp's own
/// state, so a reload LOOP would be worse than the fault it heals.
const BRIDGE_RELOAD_COOLDOWN_MS: f64 = 5.0 * 60_000.0;
/// Probe the bridge once it has been this quiet. Comfortably longer than a
/// healthy sign round-trip (~5s) so a busy app never probes.
const BRIDGE_PROBE_AFTER_MS: f64 = 120_000.0;
/// Leave the bridge alone for this long after launch. Before the webapp has
/// loaded there is legitimately nothing on the other end, and "never answered"
/// is indistinguishable from "dead" — reloading a page that is still coming up
/// would restart the very load being waited on.
const BRIDGE_GRACE_MS: f64 = 180_000.0;

#[derive(Debug, Clone, Copy, Default)]
struct LoopStat {
    last_started_ms: f64,
    last_finished_ms: f64,
    /// Last sign of life DURING a scan (a tx attempt or a loop log line).
    /// Distinguishes "long scan, still working" from "guard held, thread gone":
    /// at fleet scale a healthy auto_build scan runs well past LOOP_STUCK_MS,
    /// and resetting its guard mid-run starts an OVERLAPPING scan that makes
    /// every loop slower (seen live at 870 vplayers: sweep/build/harvest all
    /// "wedged" every cycle while doing real work the whole time).
    last_progress_ms: f64,
    running: bool,
    /// Consecutive finished scans that erred and did nothing, and when the
    /// first of them finished. A loop can run on time, every time, and fail
    /// every time: auto_response did for a day behind a status of "ok".
    failing_runs: u32,
    failing_since_ms: f64,
}

impl LoopStat {
    fn note_outcome(&mut self, ts_ms: f64, actions: u32, errors: u32) {
        if errors > 0 && actions == 0 {
            if self.failing_runs == 0 {
                self.failing_since_ms = ts_ms;
            }
            self.failing_runs = self.failing_runs.saturating_add(1);
        } else {
            self.failing_runs = 0;
        }
    }

    fn is_failing(&self, now: f64) -> bool {
        self.failing_runs >= FAILING_RUNS && now - self.failing_since_ms >= FAILING_MS
    }
}

/// loop → its latest warning, so a "failing" finding can say why.
static LAST_WARNING: LazyLock<Mutex<HashMap<&'static str, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn note_loop_warning(name: &'static str, msg: &str) {
    lock_recover(&LAST_WARNING).insert(name, msg.chars().take(160).collect());
}

static LOOPS: LazyLock<Mutex<HashMap<&'static str, LoopStat>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static SYNC_LAST_RUN_MS: AtomicU64 = AtomicU64::new(0);
static LAST_CHECK_MS: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
/// Baseline for "never ran yet" loops — first time anything touches the
/// watchdog, which in practice is the first sync tick after launch.
static APP_START_MS: LazyLock<f64> = LazyLock::new(now_millis);

/// When this process started (ms). Forced at watchdog start; a caller before
/// that gets the time of its own first call, which is close enough.
pub fn app_start_ms() -> f64 {
    *APP_START_MS
}
/// task_id -> (last seen iterations, when they last changed).
/// pid → in-place restarts so far (see the stalled-task remedy). Pruned with
/// `HASH_PROGRESS` when the pid leaves the registry.
static HASH_RESTARTS: LazyLock<Mutex<HashMap<String, u32>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn note_hash_restart(id: &str) -> u32 {
    let mut m = lock_recover(&HASH_RESTARTS);
    let n = m.entry(id.to_string()).or_insert(0);
    *n += 1;
    *n
}

static HASH_PROGRESS: LazyLock<Mutex<HashMap<String, (u64, f64)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// A task was re-issued in place under this pid: judge it on its own evidence.
///
/// The stall detector remembers `(iterations, when they last changed)`, and a
/// re-issue carries `iterations` forward unchanged — so without this the fresh
/// task inherits a progress entry that already looks frozen and can be reaped
/// on its predecessor's record. Deliberately NOT `note_hash_restart`: that
/// count is the give-up budget for a dead engine, and a healthy raid proof
/// tracking a moving planetary shield is not a failure.
pub fn note_hash_restarted(id: &str) {
    lock_recover(&HASH_PROGRESS).remove(id);
}
/// finding key (e.g. "wedged:auto_build", "sync") -> consecutive checks the
/// condition survived a remediation attempt.
static EPISODES: LazyLock<Mutex<HashMap<String, Episode>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// One finding over time. Detection runs every minute and most conditions last
/// longer than that; what the user is told must follow the EPISODE, not the
/// check. On 2026-11-24 a read-saturation finding repeated itself in the feed
/// 956 times and raised a notification every two minutes.
#[derive(Debug, Clone, Copy, Default)]
struct Episode {
    first_seen_ms: f64,
    last_seen_ms: f64,
    /// Consecutive checks it has been seen, this episode.
    checks: u32,
    /// Remedies applied since the last remedy-failed notification.
    remedies: u32,
    last_fed_ms: f64,
    last_notified_ms: f64,
}

impl Episode {
    /// Note a sighting; true when the feed should carry it.
    fn sighted(&mut self, now: f64) -> bool {
        if self.checks == 0 || now - self.last_seen_ms > EPISODE_GAP_MS {
            *self = Episode { first_seen_ms: now, ..Episode::default() };
        }
        self.last_seen_ms = now;
        self.checks += 1;
        let feed = self.last_fed_ms == 0.0 || now - self.last_fed_ms >= FEED_REPEAT_MS;
        if feed {
            self.last_fed_ms = now;
        }
        feed
    }

    /// What to append to a native notification now, or `None` for silence.
    fn notification(&mut self, now: f64) -> Option<String> {
        if self.last_notified_ms > 0.0 && now - self.last_notified_ms < NOTIFY_REPEAT_MS {
            return None;
        }
        let why = if self.remedies >= NOTIFY_AFTER_FAILURES {
            format!("remediation failed {} times", self.remedies)
        } else if self.remedies == 0 && self.checks > NOTIFY_AFTER_FAILURES {
            format!("for {} min", ((now - self.first_seen_ms) / 60_000.0).round().max(1.0))
        } else {
            return None;
        };
        self.remedies = 0;
        self.last_notified_ms = now;
        Some(why)
    }
}
/// When the last webview reload was requested (0 = never).
/// Soft (event-based) reload attempts since the bridge was last healthy. The
/// first attempt of an outage is soft; once one full cooldown passes with the
/// bridge still down, the soft rung has provably failed and remediation
/// escalates to a NATIVE `Webview::reload()`, which recovers even a crashed
/// WebContent process (the black-window state the event rung cannot touch).
static BRIDGE_SOFT_RELOADS: AtomicU64 = AtomicU64::new(0);
static LAST_BRIDGE_RELOAD_MS: AtomicU64 = AtomicU64::new(0);

/// Lock a mutex, recovering from poisoning. The watchdog is the LAST line of
/// defense — if some earlier panic poisoned a mutex, propagating that panic
/// here would kill the whole resilience loop (the exact silent death this
/// module exists to prevent). The guarded data are plain liveness scalars, so
/// recovering the inner value is always safe.
fn lock_recover<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

// ── Liveness reporting (called by telemetry::LoopRun and sync_game_state) ──

pub fn note_loop_started(name: &'static str, ts_ms: f64) {
    let mut m = lock_recover(&LOOPS);
    let s = m.entry(name).or_default();
    s.last_started_ms = ts_ms;
    s.running = true;
}

pub fn note_loop_finished(name: &'static str, ts_ms: f64, actions: u32, errors: u32) {
    let mut m = lock_recover(&LOOPS);
    let s = m.entry(name).or_default();
    s.last_finished_ms = ts_ms;
    s.running = false;
    s.note_outcome(ts_ms, actions, errors);
}

/// Record a sign of life from a running scan. Called from the telemetry
/// choke points (every tx attempt and every loop log line), so no loop needs
/// to remember to heartbeat explicitly. Cheap: one mutex + two stores.
pub fn note_loop_progress(name: &'static str) {
    let mut m = lock_recover(&LOOPS);
    let s = m.entry(name).or_default();
    s.last_progress_ms = now_millis();
}

/// The native loop names (every one `loop_configs` checks) — used to map free-form telemetry components /
/// tx contexts back onto a loop's liveness entry.
pub const LOOP_NAMES: [&str; 9] = [
    "auto_harvest",
    "auto_build",
    "auto_defend",
    "auto_infuse",
    "auto_sweep",
    "auto_response",
    "auto_raid",
    "delegation",
    "auto_replicate",
];

/// Resolve a component name or tx context ("auto_sweep", "auto_sweep:1-821")
/// to its static loop name, if it belongs to a native loop.
pub fn loop_name_of(component_or_context: &str) -> Option<&'static str> {
    let head = component_or_context
        .split(':')
        .next()
        .unwrap_or(component_or_context);
    // The replication loop logs under its card's name.
    let head = if head == "replicate" { "auto_replicate" } else { head };
    LOOP_NAMES.iter().find(|n| **n == head).copied()
}

/// The main window was reloaded because its page had died (`window_rescue`): the
/// signer link starts over with it, and its own reload waits out its cooldown.
pub fn note_page_reloaded() {
    LAST_BRIDGE_RELOAD_MS.store(now_millis() as u64, Ordering::Relaxed);
    crate::mcp::vplayer_bridge::note_remediated();
}

pub fn note_sync_ran() {
    LazyLock::force(&APP_START_MS);
    SYNC_LAST_RUN_MS.store(now_millis() as u64, Ordering::Relaxed);
}

// ── Findings ──

struct Finding {
    /// Stable key for consecutive-failure tracking.
    key: String,
    severity: Sev,
    message: String,
    /// The same finding in the player's words, for Damage control's feed line
    /// (the log keeps `message`).
    words: String,
    /// Worth a native notification if it persists. False for a condition the
    /// app already adapts to by itself.
    notify: bool,
    /// Remedy to apply when `watchdog_remediate` is on. Returns a short
    /// description of what was done.
    remedy: Option<Box<dyn FnOnce(&tauri::AppHandle) -> String + Send>>,
}

/// The native loops: name → (enabled, interval_ms) from live config.
pub(crate) fn loop_configs() -> [(&'static str, bool, f64); 9] {
    let h = auto_harvest::get();
    let b = auto_build::get();
    let d = auto_defend::get();
    let i = auto_infuse::get();
    let sw = crate::mcp::auto_sweep::get();
    let r = crate::mcp::auto_response::get();
    let rd = crate::mcp::auto_raid::get();
    let dg = crate::mcp::delegation::get();
    let rp = crate::mcp::auto_replicate::get();
    [
        ("auto_harvest", h.enabled, h.interval_secs as f64 * 1000.0),
        ("auto_build", b.enabled, b.interval_secs as f64 * 1000.0),
        ("auto_defend", d.enabled, d.interval_secs as f64 * 1000.0),
        ("auto_infuse", i.enabled, i.interval_secs as f64 * 1000.0),
        ("auto_sweep", sw.enabled, sw.interval_secs as f64 * 1000.0),
        ("auto_response", r.enabled, r.interval_secs as f64 * 1000.0),
        ("auto_raid", rd.enabled, rd.interval_secs as f64 * 1000.0),
        ("delegation", dg.enabled, dg.interval_secs as f64 * 1000.0),
        ("auto_replicate", rp.enabled, rp.interval_secs as f64 * 1000.0),
    ]
}

/// A loop's Order name for a feed line (`auto_build` → `Build`).
fn order_word(loop_name: &str) -> String {
    crate::mcp::feed::order_of(loop_name).unwrap_or_else(|| loop_name.to_string())
}

/// What Damage control did about a finding, in the words of its feed line;
/// `None` for a finding with no remedy worth a line. Pure.
pub fn fix_words(key: &str) -> Option<String> {
    let (head, rest) = key.split_once(':').unwrap_or((key, ""));
    Some(match head {
        "sync" => "nudged the clock".to_string(),
        "vplayer_bridge" | "vplayer_client_saturated" => "restarted signer link".to_string(),
        "wedged" => format!("restarted {}", order_word(rest)),
        "hash" => format!("restarted proof {rest}"),
        _ => return None,
    })
}

/// Damage control's line on the attributed feed (the Faults lane) — the
/// watchdog's only voice there.
pub(crate) fn feed_line(sev: Sev, words: &str) {
    if cfg!(test) || words.is_empty() {
        return;
    }
    let mut line = crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::Order, words);
    line.order = Some("Damage control".into());
    line.severity = Some(
        match sev {
            Sev::Error => "important",
            Sev::Warn => "notice",
            _ => "info",
        }
        .into(),
    );
    crate::mcp::feed::push(line);
}

fn reset_loop_guard(name: &str) {
    match name {
        "auto_harvest" => auto_harvest::force_reset_running(),
        "auto_build" => auto_build::force_reset_running(),
        "auto_defend" => auto_defend::force_reset_running(),
        "auto_infuse" => auto_infuse::force_reset_running(),
        "auto_sweep" => crate::mcp::auto_sweep::force_reset_running(),
        "auto_response" => crate::mcp::auto_response::force_reset_running(),
        "auto_raid" => crate::mcp::auto_raid::force_reset_running(),
        "delegation" => crate::mcp::delegation::force_reset_running(),
        "auto_replicate" => crate::mcp::auto_replicate::force_reset_running(),
        _ => {}
    }
}

fn detect(app: &tauri::AppHandle, now: f64) -> Vec<Finding> {
    let mut findings = Vec::new();
    let app_start = *APP_START_MS;

    // Sync tick first: if sync is dead every loop is starved, so report the
    // root cause and skip the (noisy, misleading) per-loop overdue findings.
    let sync_last = SYNC_LAST_RUN_MS.load(Ordering::Relaxed) as f64;
    let sync_interval = crate::game_state::current_sync_interval_ms() as f64;
    let sync_baseline = if sync_last > 0.0 { sync_last } else { app_start };
    let sync_stalled = now - sync_baseline > SYNC_STALL_FACTOR * sync_interval;
    if sync_stalled {
        let age_s = ((now - sync_baseline) / 1000.0) as u64;
        findings.push(Finding {
            key: "sync".into(),
            severity: Sev::Error,
            message: format!(
                "sync tick stalled: no game-state sync for {age_s}s (interval {}s)",
                (sync_interval / 1000.0) as u64
            ),
            words: format!("clock stalled \u{b7} no sync for {age_s} s"),
            notify: true,
            remedy: Some(Box::new(|app: &tauri::AppHandle| {
                // The JS handler is debounced, so an extra tick is always safe.
                let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::SyncTick);
                "re-emitted structs://sync-tick".into()
            })),
        });
    }

    // Saturation, read from the capacity façade rather than inferred from
    // loop timings: a resource whose own measured signal says it is full.
    // Informational — the tuner and the AIMD are the policies that act; this
    // is where an operator sees that they are acting, and why.
    for (resource, why) in crate::mcp::capacity::saturated() {
        findings.push(Finding {
            key: format!("capacity:{}", resource.as_str()),
            severity: Sev::Warn,
            message: format!("{} saturated: {why}", resource.as_str()),
            words: format!("{} saturated", resource.as_str().replace('_', " ")),
            notify: false,
            remedy: None,
        });
    }

    // Per-loop overdue / wedged / failing.
    let stats = lock_recover(&LOOPS).clone();
    for (name, enabled, interval_ms) in loop_configs() {
        let stat = stats.get(name).copied().unwrap_or_default();

        if enabled && stat.is_failing(now) {
            let why = lock_recover(&LAST_WARNING).get(name).cloned();
            findings.push(Finding {
                key: format!("failing:{name}"),
                severity: Sev::Warn,
                message: format!(
                    "{name} failing: {} scans in a row did nothing over {} min{}",
                    stat.failing_runs,
                    ((now - stat.failing_since_ms) / 60_000.0) as u64,
                    why.map(|w| format!(" — {w}")).unwrap_or_default()
                ),
                words: format!("{} failing \u{b7} {} scans did nothing", order_word(name), stat.failing_runs),
                notify: true,
                remedy: None, // what it keeps being refused is the thing to fix
            });
        }

        // Wedged = guard held AND no sign of life. Run duration alone is NOT
        // wedged: at fleet scale a healthy scan legitimately outlives
        // LOOP_STUCK_MS, and resetting the guard mid-run lets the cadence
        // start an OVERLAPPING scan — doubling API + signing load and slowing
        // every loop further (the self-amplifying spiral seen at 870 players).
        // Progress is stamped by every tx attempt and loop log line, so a
        // working scan is never silent for LOOP_STUCK_MS.
        // Outstanding signs prove liveness on their own: a single explore has
        // been measured at 71 minutes, so a loop awaiting one is silent for
        // far longer than LOOP_STUCK_MS while being perfectly healthy. Only a
        // loop holding its guard with NOTHING outstanding and no log line is
        // actually wedged.
        let last_life = stat.last_progress_ms.max(stat.last_started_ms);
        if stat.running
            && now - stat.last_started_ms > LOOP_STUCK_MS
            && now - last_life > LOOP_STUCK_MS
            && crate::mcp::tx_gate::in_flight_for(name) == 0
        {
            let mins = ((now - last_life) / 60_000.0) as u64;
            let name_owned = name.to_string();
            findings.push(Finding {
                key: format!("wedged:{name}"),
                severity: Sev::Error,
                message: format!("{name} wedged: guard held with no sign of life for {mins} min"),
                words: format!("{} stuck \u{b7} no sign of life for {mins} min", order_word(name)),
                notify: true,
                remedy: Some(Box::new(move |_| {
                    reset_loop_guard(&name_owned);
                    format!("reset {name_owned} RUNNING guard")
                })),
            });
            continue;
        }

        if enabled && !sync_stalled && !stat.running {
            // A need-gated loop the scheduler is deliberately idling is
            // alive: on 0.1.508 auto_harvest waited for its next due height
            // and logged 106 false "overdue" warnings in 5 h. A scheduler
            // that stops ticking stops skipping too, so a real stall still shows.
            let baseline = stat.last_finished_ms.max(app_start).max(crate::mcp::schedule::last_skip_ms(name));
            if now - baseline > OVERDUE_FACTOR * interval_ms {
                let mins = ((now - baseline) / 60_000.0) as u64;
                findings.push(Finding {
                    key: format!("overdue:{name}"),
                    severity: Sev::Warn,
                    message: format!(
                        "{name} overdue: enabled but no completed scan for {mins} min (interval {}s)",
                        (interval_ms / 1000.0) as u64
                    ),
                    words: format!("{} overdue \u{b7} no scan for {mins} min", order_word(name)),
                    notify: true,
                    remedy: None, // next healthy sync tick runs it; nothing to force
                });
            }
        }
    }

    // The signing bridge: keys live in the webview, so EVERY write in the app
    // goes through one Rust→JS round-trip. When the webview stops answering,
    // nothing else notices — Rust keeps reading the chain, the sync tick keeps
    // ticking, no loop wedges — and not one transaction lands. That is exactly
    // how 2026-08-20 lost 18 minutes of writes while this very function
    // reported "ok". A human ended it by hand with resync{hard}; the remedy
    // below is that same page reload, applied automatically.
    if !crate::mcp::vplayer_bridge::is_down() {
        // Healthy bridge re-arms the ladder at the soft rung.
        BRIDGE_SOFT_RELOADS.store(0, Ordering::Relaxed);
    }
    if now - app_start > BRIDGE_GRACE_MS && crate::mcp::vplayer_bridge::is_down() {
        let h = crate::mcp::vplayer_bridge::health();
        let silent_s = h["silent_ms"].as_u64().unwrap_or(0) / 1000;
        let timeouts = h["consecutive_timeouts"].as_u64().unwrap_or(0);
        let since_reload = now - LAST_BRIDGE_RELOAD_MS.load(Ordering::Relaxed) as f64;
        findings.push(Finding {
            key: "vplayer_bridge".into(),
            severity: Sev::Error,
            message: format!(
                "signing bridge unresponsive: {timeouts} consecutive round-trips timed out, \
                 silent for {silent_s}s — no transaction can land until it answers"
            ),
            words: format!("signer link silent {silent_s} s \u{b7} {timeouts} answers missed"),
            notify: true,
            remedy: if since_reload < BRIDGE_RELOAD_COOLDOWN_MS {
                None // still inside the cooldown of the previous reload
            } else {
                Some(Box::new(|app: &tauri::AppHandle| {
                    LAST_BRIDGE_RELOAD_MS.store(now_millis() as u64, Ordering::Relaxed);
                    // Escalation ladder, because the two rungs fail differently:
                    //
                    //  1. `structs:force-resync` is an EVENT — JS inside the
                    //     webview hears it and reloads itself. Cheap, preserves
                    //     nothing it shouldn't, and completely inert when the
                    //     WebContent process is DEAD (black window): an event
                    //     delivered into a dead page reaches nobody. On
                    //     2026-08-20 this rung was requested three times over
                    //     100 minutes against a dead webview, and none landed.
                    //
                    //  2. `Webview::reload()` is NATIVE — WKWebView spawns a
                    //     fresh WebContent process for the load even when the
                    //     old one crashed. This is the only rung that recovers
                    //     a black window without human hands.
                    //
                    // First attempt in an outage takes rung 1 (a merely-wedged
                    // page keeps its in-flight state where possible); if the
                    // bridge is STILL down a full cooldown later, the soft rung
                    // demonstrably failed and every further attempt is native.
                    let soft_failed = BRIDGE_SOFT_RELOADS.fetch_add(1, Ordering::Relaxed) >= 1;
                    crate::mcp::vplayer_bridge::note_remediated();
                    if soft_failed {
                        let did = app
                            .get_webview_window("main")
                            .map(|w| match w.reload() {
                                Ok(()) => "native webview reload (soft resync did not land)".to_string(),
                                Err(e) => format!("native webview reload FAILED: {e}"),
                            })
                            .unwrap_or_else(|| "native reload skipped: no main window".into());
                        // A reloaded page needs the fresh-boot grace before the
                        // event rung makes sense again.
                        did
                    } else {
                        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::ForceResync { hard: true });
                        "requested webview reload (structs:force-resync hard)".into()
                    }
                }))
            },
        });
    }

    // The signing CLIENT (inside a perfectly responsive webview) unable to
    // reach the node — the saturation state that killed the webview on
    // 2026-08-20 after 100 minutes. The bridge's own fail-fast is the first
    // responder (it stops the inflow so the pool can drain); this finding
    // exists for the case where draining alone does not recover it, in which
    // case a page reload rebuilds the pool from nothing. Same ladder and
    // cooldown as the bridge-down remedy: soft event first, native second.
    if now - app_start > BRIDGE_GRACE_MS
        && !crate::mcp::vplayer_bridge::is_down()
        && crate::mcp::vplayer_bridge::is_saturated()
    {
        let since_reload = now - LAST_BRIDGE_RELOAD_MS.load(Ordering::Relaxed) as f64;
        findings.push(Finding {
            key: "vplayer_client_saturated".into(),
            severity: Sev::Error,
            message: "signing client saturated: the webview answers but cannot reach the node — \
                      signs are failing fast while the connection pool drains"
                .into(),
            words: "signer link saturated \u{b7} signs failing fast".into(),
            notify: true,
            remedy: if since_reload < BRIDGE_RELOAD_COOLDOWN_MS {
                None // give fail-fast + the previous reload their chance first
            } else {
                Some(Box::new(|app: &tauri::AppHandle| {
                    LAST_BRIDGE_RELOAD_MS.store(now_millis() as u64, Ordering::Relaxed);
                    let soft_failed = BRIDGE_SOFT_RELOADS.fetch_add(1, Ordering::Relaxed) >= 1;
                    crate::mcp::vplayer_bridge::note_remediated();
                    if soft_failed {
                        app.get_webview_window("main")
                            .map(|w| match w.reload() {
                                Ok(()) => "native webview reload (client saturated, soft resync did not clear it)".to_string(),
                                Err(e) => format!("native webview reload FAILED: {e}"),
                            })
                            .unwrap_or_else(|| "native reload skipped: no main window".into())
                    } else {
                        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::ForceResync { hard: true });
                        "requested webview reload (client saturated)".into()
                    }
                }))
            },
        });
    }

    // Hasher: a "running" task whose iteration counter stopped moving. While
    // paused they all have, on purpose; counting starts over when it lifts.
    if crate::hasher::pause::paused() {
        lock_recover(&HASH_PROGRESS).clear();
    } else if let Some(registry) = app.try_state::<Arc<TaskRegistry>>() {
        let mut progress = lock_recover(&HASH_PROGRESS);
        let mut live_ids = Vec::new();
        for entry in registry.tasks.iter() {
            let id = entry.key().clone();
            let snap = entry.value().snapshot();
            live_ids.push(id.clone());
            if snap.status != "running" {
                progress.remove(&id);
                continue;
            }
            let (last_iters, last_change) = *progress.get(&id).unwrap_or(&(snap.iterations, now));
            if snap.iterations != last_iters {
                progress.insert(id, (snap.iterations, now));
            } else {
                progress.insert(id.clone(), (last_iters, last_change));
                // Frozen AFTER doing work is a stall; frozen having never done
                // any is starvation. Same symptom, opposite remedy — killing a
                // starved task destroys work that only needed a turn.
                let ever_ran = snap.iterations > 0;
                let limit = if ever_ran { HASH_STALL_MS } else { HASH_STARVED_MS };
                if now - last_change > limit {
                    let handle = entry.value().clone();
                    let mins = ((now - last_change) / 60_000.0) as u64;
                    findings.push(Finding {
                        key: format!("hash:{id}"),
                        severity: Sev::Warn,
                        message: if ever_ran {
                            format!("hash task {id} stalled: status running, no progress for {mins} min")
                        } else {
                            format!(
                                "hash task {id} never started: admitted {mins} min ago and still \
                                 at zero iterations (starved behind easier proofs, or a dead worker)"
                            )
                        },
                        words: if ever_ran {
                            format!("proof {id} stalled \u{b7} no progress for {mins} min")
                        } else {
                            format!("proof {id} never started \u{b7} waiting {mins} min")
                        },
                        notify: true,
                        remedy: Some(Box::new(move |app: &tauri::AppHandle| {
                            // REMOVE + cancel, not just cancel: a zombie task
                            // whose worker died (e.g. unclean restart) never
                            // observes the cancel flag — it would sit in the
                            // registry as "running" forever and re-trigger
                            // this finding every cycle (seen live: 238 wedged
                            // MINE tasks, watchdog "2nd attempt" spam). Same
                            // remove-first shape as tools/hasher.rs stop_task
                            // (avoids the DashMap get-then-remove deadlock).
                            // A stalled RUNNING task may have its pool worker
                            // wedged in an unbounded block — write that worker
                            // off and spawn a replacement so the bounded pool
                            // never silently drains.
                            crate::hasher::pool::note_wedged();
                            let Some(reg) = app.try_state::<Arc<TaskRegistry>>() else {
                                handle.cancel.store(true, Ordering::SeqCst);
                                return format!("cancelled stalled hash task {id}");
                            };
                            let Some((_, old)) = reg.tasks.remove(&id) else {
                                handle.cancel.store(true, Ordering::SeqCst);
                                return format!("cancelled stalled hash task {id} (already gone)");
                            };
                            old.cancel.store(true, Ordering::SeqCst);
                            // Judge the restarted task on its own evidence, not
                            // the stall that got it here.
                            lock_recover(&HASH_PROGRESS).remove(&id);

                            // Then RESTART, do not drop. The task's owner is
                            // usually the webapp's TaskManager: it started the
                            // Rust task through the Worker shim and only ever
                            // learns about it through hash_progress /
                            // hash_complete events for this pid. A removed task
                            // emits neither, so the webapp keeps a live-looking
                            // TaskProcess forever and never re-spawns — which is
                            // how a player's builds "never start" (log bundle
                            // 2026-09-04: two structs reaped, both still
                            // unbuilt hours later). Re-issuing under the same
                            // pid, resuming at the nonce already searched, keeps
                            // that contract. Bounded so a truly dead engine is
                            // reported rather than retried forever.
                            let restarts = note_hash_restart(&id);
                            if restarts > MAX_HASH_RESTARTS {
                                // The end of the line for this task: said to
                                // the player, not only to the log.
                                tlog(
                                    "watchdog",
                                    Sev::Error,
                                    format!("hash task {id} dropped after {MAX_HASH_RESTARTS} restarts without progress"),
                                );
                                feed_line(Sev::Error, &format!("dropped proof {id} \u{b7} {MAX_HASH_RESTARTS} restarts without progress"));
                                return format!(
                                    "removed stalled hash task {id} after {MAX_HASH_RESTARTS} restarts — \
                                     the hash engine is not making progress on it"
                                );
                            }
                            let snap = old.snapshot();
                            let mut params = old.params.clone();
                            params.nonce_current = snap.nonce_current;
                            params.iterations = snap.iterations;
                            params.iterations_since_last_start = 0;
                            params.status = "starting".to_string();
                            match crate::hasher::start_hash_task_core(params, app.clone(), reg.inner()) {
                                Ok(()) => format!(
                                    "restarted stalled hash task {id} in place (restart {restarts}/{MAX_HASH_RESTARTS}, \
                                     resuming at nonce {})",
                                    snap.nonce_current
                                ),
                                Err(e) => format!("removed stalled hash task {id}; restart refused: {e}"),
                            }
                        })),
                    });
                }
            }
        }
        progress.retain(|id, _| live_ids.contains(id));
        lock_recover(&HASH_RESTARTS).retain(|id, _| live_ids.contains(id));
    }

    findings
}

// ── The periodic check ──

/// Run detections + remediation. Self-throttled to `CHECK_EVERY_MS`; safe to
/// call every timer tick. Sync (no awaits) so it can run anywhere.
pub fn check(app: &tauri::AppHandle) {
    let now = now_millis();
    {
        let mut last = lock_recover(&LAST_CHECK_MS);
        if now - *last < CHECK_EVERY_MS {
            return;
        }
        *last = now;
    }
    LazyLock::force(&APP_START_MS);

    // Adaptive PoW tuning rides the same cadence (no-op unless auto_tune is on).
    crate::hasher::tuner::maybe_tune();

    // Probe the signing bridge whenever it has been quiet. Real sign traffic
    // proves liveness for free, so this only fires in the gap where the app is
    // idle — which is precisely when a dead bridge would otherwise go unseen
    // until the next proof lands and pays 60s to discover it.
    if now - *APP_START_MS > BRIDGE_GRACE_MS
        && crate::mcp::vplayer_bridge::silent_ms() > BRIDGE_PROBE_AFTER_MS
    {
        crate::mcp::vplayer_bridge::spawn_liveness_probe(app);
    }

    let findings = detect(app, now);
    let remediate = POLICY_ENGINE
        .read()
        .map(|e| e.is_enabled("watchdog_remediate"))
        .unwrap_or(false);

    let mut episodes = lock_recover(&EPISODES);

    for f in findings {
        let ep = episodes.entry(f.key.clone()).or_default();
        if ep.sighted(now) {
            tlog("watchdog", f.severity, &f.message);
            feed_line(f.severity, &f.words);
        }

        // A key that was remediated last check and is still firing = the
        // remedy failed; one with no remedy that persists is the user's to
        // know about. Either way once per episode, then hourly.
        if f.notify {
            if let Some(why) = ep.notification(now) {
                crate::notifications::notify_on("watchdog", "Structs watchdog", &format!("{} — {why}", f.message));
            }
        }

        if let (true, Some(remedy)) = (remediate, f.remedy) {
            let did = remedy(app);
            ep.remedies += 1;
            // The fix is Damage control's line too, once an episode.
            if ep.remedies == 1 {
                if let Some(w) = fix_words(&f.key) {
                    feed_line(Sev::Notice, &w);
                }
            }
            tlog_kv(
                "watchdog",
                Sev::Notice,
                format!("remediation: {did}"),
                json!({ "finding": f.key, "attempt": ep.remedies }),
            );
        }
    }

    // Conditions that have stayed clear: forget them. A remedy only counts as
    // failed when the condition is there on the very next check.
    for ep in episodes.values_mut().filter(|e| e.last_seen_ms < now) {
        ep.remedies = 0;
    }
    episodes.retain(|_, e| now - e.last_seen_ms <= EPISODE_GAP_MS);
}

// ── What the watchdog measures (for `status()`, GET /health, structs_system) ──

/// The watchdog's measurements that `status::status()` judges: the sync
/// tick, the loops, and whether the signing bridge is past its launch grace.
/// No verdict here — the one verdict is `status()`'s.
#[derive(Debug, Clone, Default)]
pub struct Watch {
    /// A game-state sync has run at least once this launch.
    pub synced: bool,
    pub sync_age_ms: f64,
    pub sync_interval_ms: f64,
    pub sync_stalled: bool,
    pub loops_overdue: Vec<&'static str>,
    pub loops_wedged: Vec<&'static str>,
    pub loops_failing: Vec<&'static str>,
    pub uptime_ms: f64,
    /// Long enough since launch that a silent bridge is a dead one.
    pub past_bridge_grace: bool,
}

pub fn watch() -> Watch {
    let now = now_millis();
    let app_start = *APP_START_MS;
    let sync_last = SYNC_LAST_RUN_MS.load(Ordering::Relaxed) as f64;
    let sync_baseline = if sync_last > 0.0 { sync_last } else { app_start };
    let sync_age_ms = now - sync_baseline;
    let sync_interval = crate::game_state::current_sync_interval_ms() as f64;

    let stats = lock_recover(&LOOPS).clone();
    let mut overdue = Vec::new();
    let mut wedged = Vec::new();
    let mut failing = Vec::new();
    for (name, enabled, interval_ms) in loop_configs() {
        let stat = stats.get(name).copied().unwrap_or_default();
        if enabled && stat.is_failing(now) {
            failing.push(name);
        }
        // Same progress-aware test as the findings pass: a guard held for a
        // long time is NOT wedged while the scan keeps logging / signing txs.
        // The duration-only version here reported auto_defend's first
        // full-fleet wiring scan (30+ min, 1,200+ successful txs) as
        // "wedged"/degraded the whole way through.
        let last_life = stat.last_progress_ms.max(stat.last_started_ms);
        if stat.running
            && now - stat.last_started_ms > LOOP_STUCK_MS
            && now - last_life > LOOP_STUCK_MS
            && crate::mcp::tx_gate::in_flight_for(name) == 0
        {
            wedged.push(name);
        } else if enabled
            && !stat.running
            // Same baseline as the findings pass: a need-gated loop the
            // scheduler is deliberately idling is alive, not overdue.
            && now
                - stat
                    .last_finished_ms
                    .max(app_start)
                    .max(crate::mcp::schedule::last_skip_ms(name))
                > OVERDUE_FACTOR * interval_ms
        {
            overdue.push(name);
        }
    }
    Watch {
        synced: sync_last > 0.0,
        sync_age_ms,
        sync_interval_ms: sync_interval,
        sync_stalled: sync_age_ms > SYNC_STALL_FACTOR * sync_interval,
        loops_overdue: overdue,
        loops_wedged: wedged,
        loops_failing: failing,
        uptime_ms: now - app_start,
        past_bridge_grace: now - app_start > BRIDGE_GRACE_MS,
    }
}

/// The detail behind `status()`: every subsystem's own figures. Deliberately
/// contains no player data and no token — it is served unauthenticated on
/// the localhost-only MCP port (inside `status::health_json`). It carries no
/// verdict of its own: the one verdict is `status::status()`'s.
pub fn health_snapshot() -> Value {
    let w = watch();
    let bridge = crate::mcp::vplayer_bridge::health();
    json!({
        "signing_bridge": bridge,
        "chain": crate::mcp::chain_health::status(),
        "grass": crate::mcp::grass_native::health(),
        "guild_auth": crate::mcp::guild_auth::health(),
        "sync_age_ms": w.sync_age_ms as u64,
        "sync_interval_ms": w.sync_interval_ms as u64,
        "sync_stalled": w.sync_stalled,
        "loops_overdue": w.loops_overdue,
        "loops_wedged": w.loops_wedged,
        "loops_failing": w.loops_failing,
        "uptime_s": (w.uptime_ms / 1000.0) as u64,
        "telemetry_dropped": crate::mcp::telemetry::dropped_count(),
        // Our own pressure on the shared Guild API — total since launch plus
        // a per-minute rate, so "is this client hammering /api" is a lookup.
        "guild_api_requests": crate::mcp::guild_api::request_report(),
        // …and on the shared public LCD, plus which source the pre-sign
        // verify reads use and how often the guild path fell back.
        "lcd_requests": crate::mcp::cosmos_client::lcd_request_report(),
        "lcd_player_callers": crate::mcp::cosmos_client::lcd_player_callers(8),
        "verify": crate::mcp::verify::health(),
        "snapshot": crate::mcp::perception::entity_stats(),
        // Alpha balances held from the GRASS ledger stream (mcp/ledger.rs).
        "ledger": crate::mcp::ledger::status_json(),
        "infra": crate::mcp::infra::status_json(),
        // The event log: what span it holds complete, and whether either
        // side ever missed an event the other had (mcp/history.rs).
        "history": crate::mcp::history::status_json(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loop_name_of_maps_components_and_contexts() {
        assert_eq!(loop_name_of("auto_sweep"), Some("auto_sweep"));
        assert_eq!(loop_name_of("auto_sweep:1-821"), Some("auto_sweep"));
        assert_eq!(loop_name_of("auto_build:1-1044"), Some("auto_build"));
        // Non-loop telemetry must NOT stamp loop progress.
        assert_eq!(loop_name_of("launch:1-1165"), None);
        assert_eq!(loop_name_of("watchdog"), None);
        assert_eq!(loop_name_of("hasher"), None);
        // A context whose prefix merely STARTS with a loop name is not a match.
        assert_eq!(loop_name_of("auto_sweeper:1-1"), None);
    }

    /// A condition that lasts all day is not news every minute.
    #[test]
    fn a_persisting_finding_is_fed_and_notified_sparingly() {
        let min = 60_000.0;
        let mut ep = Episode::default();
        let (mut fed, mut notified) = (0, 0);
        for m in 1..=(24 * 60) {
            let now = m as f64 * min;
            fed += ep.sighted(now) as u32;
            notified += ep.notification(now).is_some() as u32;
        }
        assert_eq!(fed, 48, "every half hour");
        assert_eq!(notified, 24, "hourly");
    }

    #[test]
    fn a_finding_notifies_only_once_it_persists() {
        let min = 60_000.0;
        let mut ep = Episode::default();
        assert!(ep.sighted(min), "the rising edge is fed");
        assert_eq!(ep.notification(min), None);
        assert!(!ep.sighted(2.0 * min));
        assert_eq!(ep.notification(2.0 * min), None);
        assert!(!ep.sighted(3.0 * min));
        assert_eq!(ep.notification(3.0 * min).as_deref(), Some("for 2 min"), "no remedy was tried, so none failed");

        // Clears for one check and returns: the same episode, still quiet.
        assert!(!ep.sighted(5.0 * min));
        assert_eq!(ep.notification(5.0 * min), None);
        // Gone for good, then back: news.
        assert!(ep.sighted(30.0 * min));
    }

    #[test]
    fn a_failed_remedy_says_so() {
        let min = 60_000.0;
        let mut ep = Episode::default();
        for m in 1..=2 {
            ep.sighted(m as f64 * min);
            assert_eq!(ep.notification(m as f64 * min), None);
            ep.remedies += 1;
        }
        ep.sighted(3.0 * min);
        assert_eq!(ep.notification(3.0 * min).as_deref(), Some("remediation failed 2 times"));
    }

    /// The gap this closes: 245 of 245 scans an hour failed and nothing said so.
    #[test]
    fn a_loop_that_only_fails_is_failing() {
        let mut s = LoopStat::default();
        for i in 0..FAILING_RUNS {
            s.note_outcome(i as f64 * 1000.0, 0, 1);
        }
        assert!(!s.is_failing(20_000.0), "a short burst is not a failing loop");
        assert!(s.is_failing(FAILING_MS));
        // Any progress, or a clean idle scan, ends it.
        let mut acted = s;
        acted.note_outcome(FAILING_MS, 1, 3);
        assert!(!acted.is_failing(FAILING_MS * 2.0));
        s.note_outcome(FAILING_MS, 0, 0);
        assert!(!s.is_failing(FAILING_MS * 2.0));
    }

    /// A loop the wedge test judges must be one that can show signs of life.
    #[test]
    fn every_watched_loop_can_report_progress() {
        for (name, _, _) in loop_configs() {
            assert_eq!(loop_name_of(name), Some(name));
        }
        assert_eq!(loop_name_of("replicate"), Some("auto_replicate"));
    }

    #[test]
    fn progress_note_marks_liveness() {
        note_loop_started("auto_build", 1000.0);
        note_loop_progress("auto_build");
        let m = lock_recover(&LOOPS);
        let s = m.get("auto_build").unwrap();
        assert!(s.running);
        assert!(s.last_progress_ms > 0.0, "progress stamp recorded");
    }

    /// Damage control's fix lines speak the machine room's part names
    /// (CANON: `restarted signer link`), never the code's.
    #[test]
    fn a_fix_is_said_in_the_parts_words() {
        assert_eq!(fix_words("vplayer_bridge").as_deref(), Some("restarted signer link"));
        assert_eq!(fix_words("vplayer_client_saturated").as_deref(), Some("restarted signer link"));
        assert_eq!(fix_words("sync").as_deref(), Some("nudged the clock"));
        assert_eq!(fix_words("wedged:auto_build").as_deref(), Some("restarted Build"));
        assert_eq!(fix_words("hash:5-12").as_deref(), Some("restarted proof 5-12"));
        assert_eq!(fix_words("overdue:auto_sweep"), None, "no remedy, no fix line");
        assert_eq!(fix_words("capacity:reads"), None);
    }

    /// The watchdog measures; it no longer judges. `health_snapshot` carries
    /// no `status` of its own (the one verdict is `status::status()`).
    #[test]
    fn the_snapshot_has_no_verdict_of_its_own() {
        let src = include_str!("watchdog.rs");
        let body = &src[src.find("pub fn health_snapshot()").unwrap()..src.find("#[cfg(test)]\nmod tests").unwrap()];
        assert!(!body.contains("\"status\":"), "health_snapshot must not carry a verdict");
        assert!(!src[..src.find("#[cfg(test)]\nmod tests").unwrap()].contains("tlog_feed"), "Damage control speaks through feed::push");
    }
}
