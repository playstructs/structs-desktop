use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

/// Number-or-decimal-string → u64 for a required field. The v0.22 webapp keeps
/// every 64-bit work value (`block_start`, `difficulty_target`,
/// `block_checkpoint`, …) as an exact decimal string; older builds sent
/// JSON numbers. Both must deserialize.
fn lenient_u64<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    crate::mcp::types::numeric::<D, u64>(d)?
        .ok_or_else(|| serde::de::Error::custom("missing u64"))
}

/// Parameters received from the JS Worker shim.
/// Mirrors all TaskState fields needed to run the hasher and reconstruct state for JS.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct TaskParams {
    pub object_id: String,
    pub target_id: Option<String>,
    pub object_type: Option<String>,
    pub task_type: Option<String>,
    pub identity: Option<String>,
    pub prefix: String,
    pub postfix: String,
    #[serde(deserialize_with = "lenient_u64")]
    pub nonce_start: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub nonce_current: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub iterations: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub iterations_since_last_start: u64,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub difficulty_start: Option<u64>,
    #[serde(deserialize_with = "lenient_u64")]
    pub difficulty_target: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub block_start: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub block_checkpoint: u64,
    /// Milliseconds since epoch
    pub block_checkpoint_time: f64,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub block_current_estimated: Option<u64>,
    pub result_exists: bool,
    pub result_message: Option<String>,
    pub result_nonce: Option<String>,
    pub result_hash: Option<String>,
    #[serde(deserialize_with = "lenient_u64")]
    pub result_difficulty: u64,
    pub estimated_hashrate: f64,
    #[serde(deserialize_with = "lenient_u64")]
    pub estimated_block_start_offset: u64,
    pub status: String,
    /// v0.22 webapp: indexed height the task's rules (difficulty_target) were
    /// read at. Opaque to the hasher; echoed back so TaskManager keeps its
    /// rule-precedence and proof-retry decisions across worker replies.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub rules_height: Option<u64>,
}

impl TaskParams {
    /// Build params for an ore compute task (MINE/REFINE) on a struct.
    /// Prefix convention: `{struct_id}{TASK_TYPE}{block_height}NONCE`.
    pub fn for_ore(
        struct_id: &str,
        task_type: &str,
        block_height: u64,
        difficulty_target: u64,
    ) -> Self {
        let nonce_start = (SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
            % 10_000_000_000) as u64;
        // The difficulty checkpoint must be the CURRENT chain block, distinct
        // from block_start (the proof anchor: the PLANET's blockStartOreMine /
        // blockStartOreRefine since chain v0.21.0, else blockStartBuild/Raid).
        // age = checkpoint − block_start drives difficulty decay; if the anchor is
        // old (e.g. the planet's clock started long ago) the proof is already at
        // trivial difficulty, so seeding checkpoint=block_start would make it WAIT
        // hours for its fake age to grow. Use the live block height (clamped so a
        // fresh anchor still yields age 0). Falls back to block_height pre-sync.
        let checkpoint = crate::game_state::GAME_STATE
            .read()
            .ok()
            .map(|g| g.current_block_height)
            .filter(|&b| b > block_height)
            .unwrap_or(block_height);
        TaskParams {
            object_id: struct_id.to_string(),
            target_id: None,
            object_type: Some("struct".to_string()),
            task_type: Some(task_type.to_string()),
            identity: None,
            prefix: format!("{}{}{}NONCE", struct_id, task_type, block_height),
            postfix: String::new(),
            nonce_start,
            nonce_current: nonce_start,
            iterations: 0,
            iterations_since_last_start: 0,
            difficulty_start: None,
            difficulty_target,
            block_start: block_height,
            block_checkpoint: checkpoint,
            block_checkpoint_time: now_millis(),
            block_current_estimated: Some(checkpoint),
            result_exists: false,
            result_message: None,
            result_nonce: None,
            result_hash: None,
            result_difficulty: 0,
            estimated_hashrate: 300.0,
            estimated_block_start_offset: 0,
            rules_height: None,
            status: "starting".to_string(),
        }
    }

    /// Build params for a planet RAID compute task.
    /// Prefix convention: `{fleet_id}@{planet_id}RAID{block_height}NONCE`,
    /// object type `fleet` (matches the structs_hash RAID path).
    pub fn for_raid(
        fleet_id: &str,
        planet_id: &str,
        block_height: u64,
        difficulty_target: u64,
    ) -> Self {
        let mut p = Self::for_ore(fleet_id, "RAID", block_height, difficulty_target);
        p.target_id = Some(planet_id.to_string());
        p.object_type = Some("fleet".to_string());
        p.prefix = format!("{}@{}RAID{}NONCE", fleet_id, planet_id, block_height);
        p
    }
}

/// Mutable progress state updated by the hash worker threads.
#[derive(Debug, Clone)]
pub struct TaskProgress {
    pub status: String,
    pub nonce_current: u64,
    pub iterations: u64,
    pub iterations_since_last_start: u64,
    pub block_checkpoint: u64,
    pub block_checkpoint_time_ms: f64,
    pub block_current_estimated: u64,
    pub estimated_hashrate: f64,
    pub result_exists: bool,
    pub result_message: Option<String>,
    pub result_nonce: Option<String>,
    pub result_hash: Option<String>,
    pub result_difficulty: u64,
    pub process_start_time_ms: f64,
    /// When a POOL WORKER actually began grinding this task, as opposed to when
    /// it was created and queued.
    ///
    /// `process_start_time_ms` is stamped at construction, so any duration
    /// derived from it is **queue wait + solve**. The adaptive tuner lowers
    /// `max_concurrent` when "solve durations" degrade — and with a queue-
    /// inclusive measure that is a positive feedback loop: a deeper queue
    /// inflates the number, the tuner removes a worker, throughput drops, the
    /// queue deepens further. Observed 2026-08-18 pinned at the floor
    /// (`MIN_CONCURRENT = 2`) with a configured cap of 8 and 544 tasks pending,
    /// reporting a 68-minute "median solve". Recovery was impossible by
    /// construction: raising requires the ratio to fall back under 1.2, which
    /// requires draining the queue with the workers it had just taken away.
    ///
    /// `None` until a worker picks the task up.
    pub work_start_time_ms: Option<f64>,
    pub last_status_change_time_ms: f64,
    pub process_end_time_ms: Option<f64>,
}

impl TaskProgress {
    pub fn from_params(params: &TaskParams) -> Self {
        let now_ms = now_millis();
        Self {
            status: params.status.clone(),
            nonce_current: params.nonce_current,
            iterations: params.iterations,
            iterations_since_last_start: 0,
            block_checkpoint: params.block_checkpoint,
            block_checkpoint_time_ms: params.block_checkpoint_time,
            block_current_estimated: params.block_current_estimated.unwrap_or(params.block_checkpoint),
            estimated_hashrate: if params.estimated_hashrate <= 300.0 {
                HASHRATE_INITIAL_ESTIMATE
            } else {
                params.estimated_hashrate
            },
            result_exists: params.result_exists,
            result_message: params.result_message.clone(),
            result_nonce: params.result_nonce.clone(),
            result_hash: params.result_hash.clone(),
            result_difficulty: params.result_difficulty,
            process_start_time_ms: now_ms,
            work_start_time_ms: None,
            last_status_change_time_ms: now_ms,
            process_end_time_ms: None,
        }
    }
}

/// Snapshot sent back to JS via Tauri events.
/// Must include ALL TaskState fields for Object.assign(new TaskState(), obj) to work.
#[derive(Debug, Clone, Serialize)]
pub struct TaskStateSnapshot {
    pub status: String,
    pub object_id: String,
    pub target_id: Option<String>,
    pub object_type: Option<String>,
    pub task_type: Option<String>,
    pub identity: Option<String>,
    pub prefix: String,
    pub postfix: String,
    pub nonce_start: u64,
    pub nonce_current: u64,
    pub iterations: u64,
    pub iterations_since_last_start: u64,
    pub difficulty_start: Option<u64>,
    pub difficulty_target: u64,
    pub block_start: u64,
    pub block_checkpoint: u64,
    /// Sent as ms epoch — the JS shim converts to Date object
    pub block_checkpoint_time: f64,
    pub block_current_estimated: u64,
    pub result_exists: bool,
    pub result_message: Option<String>,
    pub result_nonce: Option<String>,
    pub result_hash: Option<String>,
    pub result_difficulty: u64,
    pub estimated_hashrate: f64,
    pub estimated_block_start_offset: u64,
    /// Sent as ms epoch — JS shim converts to Date
    pub process_start_time: f64,
    /// See [`TaskProgress::work_start_time_ms`] — `None` until a worker starts.
    pub work_start_time: Option<f64>,
    /// Sent as ms epoch — JS shim converts to Date
    pub last_status_change_time: f64,
    pub process_end_time: Option<f64>,
    /// Decimal string, as the v0.22 webapp keeps it; null when unknown.
    pub rules_height: Option<String>,
}

impl TaskStateSnapshot {
    pub fn build(params: &TaskParams, progress: &TaskProgress) -> Self {
        Self {
            status: progress.status.clone(),
            object_id: params.object_id.clone(),
            target_id: params.target_id.clone(),
            object_type: params.object_type.clone(),
            task_type: params.task_type.clone(),
            identity: params.identity.clone(),
            prefix: params.prefix.clone(),
            postfix: params.postfix.clone(),
            nonce_start: params.nonce_start,
            nonce_current: progress.nonce_current,
            iterations: progress.iterations,
            iterations_since_last_start: progress.iterations_since_last_start,
            difficulty_start: params.difficulty_start,
            difficulty_target: params.difficulty_target,
            block_start: params.block_start,
            block_checkpoint: progress.block_checkpoint,
            block_checkpoint_time: progress.block_checkpoint_time_ms,
            block_current_estimated: progress.block_current_estimated,
            result_exists: progress.result_exists,
            result_message: progress.result_message.clone(),
            result_nonce: progress.result_nonce.clone(),
            result_hash: progress.result_hash.clone(),
            result_difficulty: progress.result_difficulty,
            estimated_hashrate: progress.estimated_hashrate,
            estimated_block_start_offset: params.estimated_block_start_offset,
            process_start_time: progress.process_start_time_ms,
            work_start_time: progress.work_start_time_ms,
            last_status_change_time: progress.last_status_change_time_ms,
            process_end_time: progress.process_end_time_ms,
            rules_height: params.rules_height.map(|h| h.to_string()),
        }
    }
}

/// Handle for a running hash task. Shared between the Tauri command thread and the hasher.
pub struct TaskHandle {
    /// The same object can restart at the same block while its review is open.
    pub run_id: uuid::Uuid,
    pub cancel: AtomicBool,
    pub progress: Mutex<TaskProgress>,
    pub params: TaskParams,
    pub join_handle: Mutex<Option<JoinHandle<()>>>,
    /// Set by the pool when an otherwise idle worker takes this task before
    /// it decays to `difficulty_start`: the difficulty to grind at now (0 =
    /// wait for the start as usual). See `pool::choose`.
    pub grind_at: AtomicU64,
}

impl TaskHandle {
    pub fn new(params: TaskParams) -> Self {
        let progress = TaskProgress::from_params(&params);
        Self {
            run_id: uuid::Uuid::new_v4(),
            cancel: AtomicBool::new(false),
            progress: Mutex::new(progress),
            params,
            join_handle: Mutex::new(None),
            grind_at: AtomicU64::new(0),
        }
    }

    /// The difficulty this task may start grinding at: its own or the
    /// pool's `difficulty_start`, raised to `grind_at` when an idle worker
    /// took it early.
    pub fn start_difficulty(&self) -> u64 {
        let base = self.params.difficulty_start.unwrap_or_else(crate::hasher::difficulty_start);
        base.max(self.grind_at.load(Ordering::Relaxed))
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn snapshot(&self) -> TaskStateSnapshot {
        let progress = self.progress.lock().unwrap();
        TaskStateSnapshot::build(&self.params, &progress)
    }
}

/// Global registry of active hash tasks.
pub struct TaskRegistry {
    pub tasks: DashMap<String, Arc<TaskHandle>>,
}

impl TaskRegistry {
    pub fn new() -> Self {
        Self {
            tasks: DashMap::new(),
        }
    }
}

/// Initial hashrate estimate in hashes per millisecond.
/// ~20M h/s = 20000 h/ms, between CPU (~3M h/s) and GPU (~200M h/s).
pub const HASHRATE_INITIAL_ESTIMATE: f64 = 20000.0;

pub fn now_millis() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs_f64()
        * 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn worker_state(block_start: serde_json::Value, target: serde_json::Value) -> serde_json::Value {
        serde_json::json!({
            "status": "starting", "object_id": "5-12", "target_id": null, "object_type": "struct",
            "task_type": "BUILD", "identity": null, "prefix": "5-12BUILD3374000NONCE", "postfix": "",
            "nonce_start": 123, "nonce_current": 123, "iterations": 0, "iterations_since_last_start": 0,
            "difficulty_start": null, "difficulty_target": target, "rules_height": "3374001",
            "block_start": block_start, "block_checkpoint": block_start, "block_checkpoint_time": 1.0,
            "block_current_estimated": 3374000, "result_exists": false, "result_message": null,
            "result_nonce": null, "result_hash": null, "result_difficulty": 0,
            "estimated_hashrate": 300.0, "estimated_block_start_offset": 0
        })
    }

    #[test]
    fn task_params_accept_v022_string_work_values() {
        let p: TaskParams = serde_json::from_value(worker_state("3374000".into(), "10".into())).unwrap();
        assert_eq!((p.block_start, p.block_checkpoint, p.difficulty_target), (3_374_000, 3_374_000, 10));
        assert_eq!(p.rules_height, Some(3_374_001));
    }

    #[test]
    fn task_params_still_accept_legacy_numbers() {
        let p: TaskParams = serde_json::from_value(worker_state(3_374_000.into(), 700.into())).unwrap();
        assert_eq!((p.block_start, p.difficulty_target), (3_374_000, 700));
    }
}
