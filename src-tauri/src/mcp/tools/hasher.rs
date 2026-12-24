use rmcp::model::ContentBlock as Content;
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;

use crate::hasher;
use crate::hasher::types::TaskRegistry;

#[derive(Debug, Deserialize)]
pub struct HashParams {
    /// Command: list, start, progress, stop, config
    pub command: String,
    /// Task ID (object_id, e.g., "5-1386"). Required for start/progress/stop.
    pub task_id: Option<String>,
    /// Task type: MINE, REFINE, BUILD, RAID. Required for start.
    pub task_type: Option<String>,
    // ── config command ──
    /// Master on/off for the whole hashing system.
    pub enabled: Option<bool>,
    /// Required (true) with `enabled: false`, which cancels every running task.
    pub confirm: Option<bool>,
    /// Engine preference: "auto" | "cpu" | "gpu".
    pub engine: Option<String>,
    /// DIFFICULTY_START — the difficulty a worker waits for before grinding.
    pub difficulty_start: Option<u64>,
    /// MAX_CONCURRENT_PROCESSES — the webapp TaskManager's concurrent-job cap.
    pub max_concurrent: Option<u64>,
    /// Adaptive tuner: steer difficulty_start/max_concurrent from solve history.
    pub auto_tune: Option<bool>,
    /// Stop grinding and keep every proof where it is; false goes on.
    pub paused: Option<bool>,
    /// Kinds of proof in the order a free worker takes them.
    pub first: Option<Vec<String>>,
}

/// The difficulty a build or raid opens at: no proof is accepted above it.
pub(crate) const MAX_START: u64 = (hasher::work::OPENING_BITS / 4) as u64;

pub async fn execute(
    registry: &Arc<TaskRegistry>,
    app_handle: &tauri::AppHandle,
    params: HashParams,
) -> Vec<Content> {
    match params.command.as_str() {
        "list" => {
            let mut tasks = vec![];
            for entry in registry.tasks.iter() {
                let snapshot = entry.value().snapshot();
                tasks.push(task_summary(&snapshot));
            }
            vec![Content::text(
                serde_json::to_string_pretty(&json!({
                    "active_tasks": tasks.len(),
                    "config": hash_config_json(),
                    "tasks": tasks,
                }))
                .unwrap(),
            )]
        }

        "start" => {
            let Some(task_id) = &params.task_id else {
                return vec![Content::text("Error: task_id (struct ID like '5-1386') required for start command")];
            };
            let Some(task_type) = &params.task_type else {
                return vec![Content::text("Error: task_type (MINE/REFINE/BUILD/RAID) required for start command")];
            };

            let Some(kind) = crate::mcp::types::TaskType::parse(task_type) else {
                return vec![Content::text(format!("Error: '{task_type}' is not a kind of proof. Use MINE, REFINE, BUILD or RAID."))];
            };
            // What to hash, and what passes, is the chain's to say.
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            // A rig is on only while its daily step is open: say which it needs.
            if matches!(kind, crate::mcp::types::TaskType::Mine | crate::mcp::types::TaskType::Refine) {
                if let Ok((window, slot)) = hasher::job::read_struct_production(&client, task_id).await {
                    if slot.job.is_none() {
                        return vec![Content::text(format!("{} not started: {}", kind.as_str(), crate::mcp::tools::action::no_step_words(&window, &slot)))];
                    }
                }
            }
            match hasher::start_job(app_handle, registry, &client, kind, task_id, None).await {
                Ok(job) => {
                    let engine = if hasher::ensure_gpu_init() { "GPU" } else { "CPU" };
                    vec![Content::text(
                        serde_json::to_string_pretty(&json!({
                            "status": "started",
                            "task_id": task_id,
                            "task_type": kind.as_str(),
                            "block_start": job.start,
                            "first_legal_height": job.first_legal,
                            "expected_hashes": job.pricing.expected_hashes(job.start, job.height),
                            "step": job.step.map(|s| json!({ "step": s.step, "of": s.required })),
                            "held_by": (!job.blocker.is_empty()).then_some(job.blocker),
                            "engine": engine,
                        }))
                        .unwrap(),
                    )]
                }
                Err(e) => vec![Content::text(format!("Error starting {} on {task_id}: {e}", kind.as_str()))],
            }
        }

        "progress" => {
            let Some(task_id) = &params.task_id else {
                return vec![Content::text("Error: task_id required for progress command")];
            };
            match registry.tasks.get(task_id) {
                Some(entry) => {
                    let snapshot = entry.value().snapshot();
                    vec![Content::text(
                        serde_json::to_string_pretty(&task_summary(&snapshot)).unwrap(),
                    )]
                }
                None => vec![Content::text(format!(
                    "No active task with id '{}'",
                    task_id
                ))],
            }
        }

        "stop" => {
            let Some(task_id) = &params.task_id else {
                return vec![Content::text("Error: task_id required for stop command")];
            };
            if stop_task(registry, task_id) {
                vec![Content::text(format!("Task {} stopped", task_id))]
            } else {
                vec![Content::text(format!(
                    "No active task with id '{}'",
                    task_id
                ))]
            }
        }

        "config" => {
            let mut changes: Vec<String> = vec![];
            let mut errors: Vec<String> = vec![];

            // Master enable/disable. On disable: stop the Rust gate, cancel running
            // tasks, and pause the webapp TaskManager so it stops spawning. On
            // enable: lift the gate and resume the manager.
            if let Some(enabled) = params.enabled {
                if !enabled && params.confirm != Some(true) {
                    return crate::mcp::handler::fail(format!(
                        "Error: config enabled:false stops all hashing and cancels {} running task(s); not applied. Send it again with confirm:true only if the user asked for that.",
                        registry.tasks.len()
                    ));
                }
                hasher::set_hash_enabled(enabled);
                if !enabled {
                    let n = registry.tasks.len();
                    for entry in registry.tasks.iter() {
                        entry.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
                    }
                    // clear() AFTER the loop — the iter() RefMulti guards are dropped
                    // at the loop's end. Calling clear() (or remove) *inside* the loop
                    // would deadlock the shard (same footgun as the old `stop` bug).
                    registry.tasks.clear();
                    changes.push(format!("hashing → DISABLED (cancelled {} running task(s))", n));
                } else {
                    changes.push("hashing → enabled".into());
                }
                let _ = crate::mcp::events::emit(app_handle, crate::mcp::events::AppEvent::HashEnabled { enabled });
            }

            if let Some(p) = params.paused {
                if hasher::pause::set(p, Some(registry)) {
                    changes.push(if p { "proofs → paused (none lost)".into() } else { "proofs → running".into() });
                }
            }
            if let Some(first) = &params.first {
                hasher::pause::set_first(first);
                changes.push(format!("first → {:?}", hasher::pause::first()));
            }

            // Engine: auto | cpu | gpu
            if let Some(engine) = params.engine.as_deref() {
                match engine.to_ascii_lowercase().as_str() {
                    "auto" => { hasher::set_engine_pref(0); changes.push("engine → auto".into()); }
                    "cpu" => { hasher::set_engine_pref(1); changes.push("engine → cpu".into()); }
                    "gpu" => { hasher::set_engine_pref(2); changes.push("engine → gpu (used only if a GPU is present)".into()); }
                    other => errors.push(format!("engine '{}' invalid (use auto|cpu|gpu)", other)),
                }
            }

            // DIFFICULTY_START — a build or raid opens at 7, so nothing above it
            // is ever waited for.
            if let Some(ds) = params.difficulty_start {
                if (1..=MAX_START).contains(&ds) {
                    crate::mcp::capacity::set_gpu_difficulty(ds, "set by structs_hash config");
                    changes.push(format!("difficulty_start → {}", ds));
                } else {
                    errors.push(format!("difficulty_start {ds} out of range (1..={MAX_START}: the chain opens a build or raid at {MAX_START})"));
                }
            }

            // MAX_CONCURRENT_PROCESSES — consumed live by the native scheduler's
            // admission gate; also pushed to the webapp TaskManager spawner cap.
            if let Some(mc) = params.max_concurrent {
                if (1..=64).contains(&mc) {
                    crate::mcp::capacity::set_gpu_concurrency(mc, "set by structs_hash config");
                    hasher::tuner::note_user_max(mc);
                    let _ = crate::mcp::events::emit(app_handle, crate::mcp::events::AppEvent::TaskOverrides { max_concurrent: mc });
                    changes.push(format!("max_concurrent → {}", mc));
                } else {
                    errors.push(format!("max_concurrent {} out of range (1..=64)", mc));
                }
            }

            // Adaptive tuner opt-in: steer difficulty_start/max_concurrent from
            // solve history (runtime-only adjustments; config values stay yours).
            if let Some(at) = params.auto_tune {
                hasher::set_auto_tune(at);
                changes.push(format!("auto_tune → {}", if at { "on" } else { "off" }));
            }

            // Knobs survive restarts now (hash_config.json).
            if !changes.is_empty() {
                hasher::persist_config();
            }

            let mut out = serde_json::to_string_pretty(&hash_config_json()).unwrap();
            if !changes.is_empty() {
                out.push_str(&format!("\n\nApplied: {} (persisted)", changes.join(", ")));
            }
            if !errors.is_empty() {
                out.push_str(&format!("\n\n⚠ Ignored: {}", errors.join("; ")));
            }
            vec![Content::text(out)]
        }

        other => vec![Content::text(format!(
            "Unknown hash command '{}'. Use: list, start, progress, stop, config",
            other
        ))],
    }
}

/// Stop a hash task: remove it from the registry and signal cancel to its worker.
///
/// IMPORTANT: uses `remove` (which returns the value) rather than `get`-then-
/// `remove`. The latter DEADLOCKS DashMap — the `get` Ref holds a read lock on the
/// task's shard while `remove` waits for that shard's write lock on the same
/// thread, hanging forever (this was the reported "stop hangs the agent" bug).
/// The worker thread holds its own `Arc<TaskHandle>` clone, so setting `cancel`
/// on the removed handle still signals it to exit. Returns true if a task was found.
pub(crate) fn stop_task(registry: &Arc<TaskRegistry>, task_id: &str) -> bool {
    match registry.tasks.remove(task_id) {
        Some((_, handle)) => {
            handle.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
            true
        }
        None => false,
    }
}

/// Current hashing configuration (engine pref, effective DIFFICULTY_START,
/// concurrency cap, GPU availability) — shared by `config` and `list`.
pub(crate) fn hash_config_json() -> serde_json::Value {
    let gpu_available = hasher::ensure_gpu_init();
    let pref = hasher::engine_pref_label();
    // What a NEW task would actually run on, given the preference + hardware.
    let effective = if pref == "cpu" || !gpu_available { "cpu" } else { "gpu" };
    json!({
        "enabled": hasher::hash_enabled(),
        "paused": hasher::pause::paused(),
        "paused_since_ms": hasher::pause::since_ms(),
        "first": hasher::pause::first(),
        "engine_pref": pref,
        "effective_engine": effective,
        "gpu_available": gpu_available,
        "difficulty_start": hasher::difficulty_start(),
        "max_concurrent": hasher::max_concurrent(),
        "auto_tune": hasher::auto_tune(),
    })
}

/// Blocks until this proof is likely found at its measured pace, the wait for a
/// build's or raid's opening included.
pub(crate) fn blocks_left(snap: &crate::hasher::types::TaskStateSnapshot) -> u64 {
    if snap.result_exists {
        return 0;
    }
    let Some(pricing) = snap.pricing else { return 0 };
    // hashes per millisecond
    let rate = if snap.estimated_hashrate > 0.0 { snap.estimated_hashrate } else { crate::hasher::types::HASHRATE_INITIAL_ESTIMATE };
    pricing.blocks_to_solve(snap.block_start, snap.block_start + snap.age(), rate * crate::chain_clock::block_ms(), snap.iterations as f64)
}

/// Format a duration in milliseconds to human-readable string
fn format_duration(ms: f64) -> String {
    let seconds = ms / 1000.0;
    if seconds < 60.0 {
        format!("{:.0}s", seconds)
    } else if seconds < 3600.0 {
        format!("{:.0}m", seconds / 60.0)
    } else if seconds < 86400.0 {
        let hours = seconds / 3600.0;
        let mins = (seconds % 3600.0) / 60.0;
        if mins > 0.0 {
            format!("{:.0}h {:.0}m", hours.floor(), mins)
        } else {
            format!("{:.0}h", hours)
        }
    } else {
        format!("{:.1}d", seconds / 86400.0)
    }
}

/// Build a task summary with ETA for list/progress output
pub(crate) fn task_summary(snapshot: &crate::hasher::types::TaskStateSnapshot) -> serde_json::Value {
    let hashrate_display = if snapshot.estimated_hashrate > 1000.0 {
        format!("{:.0}M h/s", snapshot.estimated_hashrate / 1000.0)
    } else if snapshot.estimated_hashrate > 0.0 {
        format!("{:.0}K h/s", snapshot.estimated_hashrate)
    } else {
        "measuring...".to_string()
    };

    let current_age = snapshot.age();
    let blocks_remaining = blocks_left(snapshot);
    let time_remaining_ms = blocks_remaining as f64 * crate::chain_clock::block_ms();
    let total_blocks = current_age + blocks_remaining;
    // A daily step is a fixed amount of work: how far it is, is what it has hashed.
    let daily = snapshot.pricing.filter(|p| p.is_daily());
    let percent = if snapshot.result_exists {
        100.0
    } else if daily.is_some() {
        (snapshot.iterations as f64 / hasher::work::PRODUCTION_WORK as f64 * 100.0).min(99.0)
    } else if total_blocks > 0 {
        (current_age as f64 / total_blocks as f64 * 100.0).min(100.0)
    } else {
        0.0
    };

    let eta = if snapshot.status == "completed" {
        "Done!".to_string()
    } else {
        format_duration(time_remaining_ms)
    };

    json!({
        "task_id": snapshot.object_id,
        "task_type": snapshot.task_type,
        "status": snapshot.status,
        // A daily step's is hashes done against the average it takes: luck decides the rest.
        "percent_complete": format!("{:.1}%", percent),
        "step": daily.and(snapshot.step),
        "closes_at": daily.and(snapshot.deadline.as_deref()).and_then(|d| d.parse::<i64>().ok())
            .and_then(|t| chrono::DateTime::from_timestamp(t, 0)).map(|t| t.format("%Y-%m-%d %H:%M UTC").to_string()),
        "held_by": snapshot.submission_blocker.as_deref().filter(|b| !b.is_empty()),
        "eta": eta,
        // Leading hex zeros the chain asks for now; a daily step's never moves.
        "current_difficulty": snapshot.difficulty_now(),
        // What a build or raid eases over; a raid's is worked out from the
        // planet's LIVE shield, so it can move. 0 for a daily step.
        "range": snapshot.range(),
        "retunes": (snapshot.task_type.as_deref() == Some("RAID"))
            .then(|| crate::hasher::retune::retunes_for(&snapshot.object_id)),
        "hashrate": hashrate_display,
        "hashrate_per_ms": snapshot.estimated_hashrate,
        "iterations": snapshot.iterations,
        "block_start": snapshot.block_start,
        "block_age": current_age,
        "blocks_remaining": blocks_remaining,
        "result_exists": snapshot.result_exists,
        "result_hash": snapshot.result_hash,
        "result_nonce": snapshot.result_nonce,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hasher::types::TaskHandle;
    use std::sync::atomic::Ordering;

    // Regression guard for the "stop hangs the agent" DashMap deadlock: stop_task
    // must not get-then-remove the same key. If reintroduced, this test deadlocks
    // (CI timeout) instead of passing.
    #[test]
    fn stop_task_removes_and_cancels_without_deadlock() {
        let registry = Arc::new(TaskRegistry::new());
        let handle = Arc::new(TaskHandle::new(crate::hasher::types::fixtures::daily("5-2188", 100)).unwrap());
        registry.tasks.insert("5-2188".to_string(), handle.clone());

        assert!(stop_task(&registry, "5-2188"));
        assert!(handle.cancel.load(Ordering::SeqCst), "worker should be signalled to cancel");
        assert!(registry.tasks.get("5-2188").is_none(), "task should be removed");
    }

    #[test]
    fn stop_task_missing_returns_false() {
        let registry = Arc::new(TaskRegistry::new());
        assert!(!stop_task(&registry, "5-9999"));
    }
}
