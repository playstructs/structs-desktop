use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

use super::job::{Job, Pricing};
use super::work;

/// Number-or-decimal-string → u64 for a required field. The webapp keeps every
/// 64-bit work value (`block_start`, `block_checkpoint`, …) as an exact decimal
/// string; counters are JSON numbers. Both must deserialize.
fn lenient_u64<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    crate::mcp::types::numeric::<D, u64>(d)?
        .ok_or_else(|| serde::de::Error::custom("missing u64"))
}

/// One piece of work, as our own loops or the game's TaskManager hand it over.
///
/// The fields are the webapp's `TaskState` (v0.24.0), so a state posted to its
/// worker deserializes as it is and a snapshot goes back the same way. What is
/// hashed and what passes both come from the chain: see [`super::job`].
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct TaskParams {
    pub object_id: String,
    /// A raid's planet. The webapp repeats the struct id for other work.
    pub target_id: Option<String>,
    pub object_type: Option<String>,
    pub task_type: Option<String>,
    /// The chain's 32-byte challenge, as 64 lowercase hex characters. It alone
    /// identifies the work: two tasks with the same challenge are the same job.
    pub challenge: String,
    /// Range of a build or raid, which gets easier with age. `None` = a daily
    /// step, which has a fixed `score_limit` instead.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub work_range: Option<u64>,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub score_limit: Option<u64>,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub first_legal_height: Option<u64>,
    /// Unix seconds at which a daily step expires.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub deadline: Option<u64>,
    /// Ours, not the webapp's: the last block a ship's sale can land in.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub expires_height: Option<u64>,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub step: Option<u64>,
    #[serde(default)]
    pub submission_blocker: Option<String>,
    #[serde(deserialize_with = "lenient_u64")]
    pub nonce_start: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub nonce_current: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub iterations: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub iterations_since_last_start: u64,
    /// Ours, not the webapp's: the difficulty this task may start at, when it
    /// is not the pool's own.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub difficulty_start: Option<u64>,
    /// The opening block of the job.
    #[serde(deserialize_with = "lenient_u64")]
    pub block_start: u64,
    #[serde(deserialize_with = "lenient_u64")]
    pub block_checkpoint: u64,
    /// Milliseconds since epoch
    pub block_checkpoint_time: f64,
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub block_current_estimated: Option<u64>,
    #[serde(default)]
    pub result_exists: bool,
    #[serde(default)]
    pub result_nonce: Option<String>,
    #[serde(default)]
    pub result_hash: Option<String>,
    pub estimated_hashrate: f64,
    #[serde(deserialize_with = "lenient_u64")]
    pub estimated_block_start_offset: u64,
    pub status: String,
    /// Indexed height the task's rules were read at. Opaque to the hasher and
    /// echoed back, so the webapp keeps its rule-precedence decisions.
    #[serde(default, deserialize_with = "crate::mcp::types::numeric")]
    pub rules_height: Option<u64>,
}

impl TaskParams {
    /// Everything a grind needs, from the chain's own statement of the job.
    pub fn from_job(job: &Job) -> Self {
        let nonce_start = (SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
            % 10_000_000_000) as u64;
        let raid = job.kind == crate::mcp::types::TaskType::Raid;
        let (work_range, score_limit, deadline, expires_height) = parts(job.pricing);
        let height = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0).max(job.height);
        TaskParams {
            object_id: job.object_id.clone(),
            target_id: if raid { job.planet_id.clone() } else { None },
            object_type: Some(if raid { "fleet" } else { "struct" }.to_string()),
            task_type: Some(job.kind.as_str().to_string()),
            challenge: work::to_hex(&job.challenge),
            work_range,
            score_limit,
            first_legal_height: Some(job.first_legal),
            deadline,
            expires_height,
            step: job.step.map(|s| s.step as u64),
            submission_blocker: Some(job.blocker.clone()),
            nonce_start,
            nonce_current: nonce_start,
            iterations: 0,
            iterations_since_last_start: 0,
            difficulty_start: None,
            block_start: job.start,
            block_checkpoint: height,
            block_checkpoint_time: now_millis(),
            block_current_estimated: Some(height),
            result_exists: false,
            result_nonce: None,
            result_hash: None,
            estimated_hashrate: 0.0,
            estimated_block_start_offset: 0,
            rules_height: Some(job.height),
            status: "starting".to_string(),
        }
    }

    /// How this work is priced, or why it cannot be.
    pub fn pricing(&self) -> Result<Pricing, String> {
        match (self.score_limit.filter(|l| *l > 0), self.work_range.filter(|r| *r >= 2)) {
            (Some(limit), _) if self.expires_height.is_some() => Ok(Pricing::Sale { limit, expires: self.expires_height.unwrap_or(0) }),
            (Some(limit), _) => Ok(Pricing::Daily { limit, deadline: self.deadline.unwrap_or(u64::MAX) }),
            (None, Some(range)) => Ok(Pricing::Timed { range }),
            _ => Err(format!("{} has neither a work range nor a score limit", self.object_id)),
        }
    }

    pub fn kind(&self) -> Option<crate::mcp::types::TaskType> {
        self.task_type.as_deref().and_then(crate::mcp::types::TaskType::parse)
    }

    pub fn first_legal(&self) -> u64 {
        self.first_legal_height.unwrap_or(0)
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
    pub result_nonce: Option<String>,
    pub result_hash: Option<String>,
    /// What the chain asked for when the proof was found, as it reports it
    /// (complete leading hex zeros).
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
            // The webapp's own first guess is 1,000 (a browser); this engine's
            // is not that slow.
            estimated_hashrate: if params.estimated_hashrate <= 1000.0 {
                HASHRATE_INITIAL_ESTIMATE
            } else {
                params.estimated_hashrate
            },
            result_exists: params.result_exists,
            result_nonce: params.result_nonce.clone(),
            result_hash: params.result_hash.clone(),
            result_difficulty: 0,
            process_start_time_ms: now_ms,
            work_start_time_ms: None,
            last_status_change_time_ms: now_ms,
            process_end_time_ms: None,
        }
    }
}

/// A pricing as the fields a task carries it in: `(work_range, score_limit,
/// deadline, expires_height)`.
fn parts(p: Pricing) -> (Option<u64>, Option<u64>, Option<u64>, Option<u64>) {
    match p {
        Pricing::Timed { range } => (Some(range), None, None, None),
        Pricing::Daily { limit, deadline } => (None, Some(limit), Some(deadline), None),
        Pricing::Sale { limit, expires } => (None, Some(limit), None, Some(expires)),
    }
}

/// A 64-bit value the webapp keeps as an exact decimal string.
fn exact(v: Option<u64>) -> Option<String> {
    v.map(|n| n.to_string())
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
    pub challenge: String,
    pub work_range: Option<String>,
    pub score_limit: Option<String>,
    pub first_legal_height: Option<String>,
    pub deadline: Option<String>,
    pub expires_height: Option<String>,
    pub step: Option<u64>,
    pub submission_blocker: Option<String>,
    pub nonce_start: u64,
    pub nonce_current: u64,
    pub iterations: u64,
    pub iterations_since_last_start: u64,
    pub difficulty_start: Option<u64>,
    pub block_start: u64,
    pub block_checkpoint: u64,
    /// Sent as ms epoch — the JS shim converts to Date object
    pub block_checkpoint_time: f64,
    pub block_current_estimated: u64,
    pub result_exists: bool,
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
    pub rules_height: Option<String>,
    /// The pricing in force, for our own readers: the strings above are the
    /// webapp's spelling of the same thing.
    #[serde(skip)]
    pub pricing: Option<Pricing>,
}

impl TaskStateSnapshot {
    pub fn build(params: &TaskParams, rules: &Rules, progress: &TaskProgress) -> Self {
        let (work_range, score_limit, deadline, expires_height) = parts(rules.pricing);
        let deadline = deadline.filter(|d| *d != u64::MAX);
        Self {
            status: progress.status.clone(),
            object_id: params.object_id.clone(),
            target_id: params.target_id.clone(),
            object_type: params.object_type.clone(),
            task_type: params.task_type.clone(),
            challenge: params.challenge.clone(),
            work_range: exact(work_range),
            score_limit: exact(score_limit),
            first_legal_height: exact(Some(rules.first_legal)),
            deadline: exact(deadline),
            expires_height: exact(expires_height),
            step: params.step,
            submission_blocker: rules.blocker.clone(),
            nonce_start: params.nonce_start,
            nonce_current: progress.nonce_current,
            iterations: progress.iterations,
            iterations_since_last_start: progress.iterations_since_last_start,
            difficulty_start: params.difficulty_start,
            block_start: params.block_start,
            block_checkpoint: progress.block_checkpoint,
            block_checkpoint_time: progress.block_checkpoint_time_ms,
            block_current_estimated: progress.block_current_estimated,
            result_exists: progress.result_exists,
            result_nonce: progress.result_nonce.clone(),
            result_hash: progress.result_hash.clone(),
            result_difficulty: progress.result_difficulty,
            estimated_hashrate: progress.estimated_hashrate,
            estimated_block_start_offset: params.estimated_block_start_offset,
            process_start_time: progress.process_start_time_ms,
            work_start_time: progress.work_start_time_ms,
            last_status_change_time: progress.last_status_change_time_ms,
            process_end_time: progress.process_end_time_ms,
            rules_height: exact(rules.height),
            pricing: Some(rules.pricing),
        }
    }

    /// Blocks since the job opened, at the estimated height.
    pub fn age(&self) -> u64 {
        self.block_current_estimated.saturating_sub(self.block_start)
    }

    /// What the chain would ask for now, as it reports it.
    pub fn difficulty_now(&self) -> Option<u64> {
        self.pricing.map(|p| work::difficulty(p.bits_at(self.block_start, self.block_current_estimated + 1)))
    }

    /// The range a timed job decays over; 0 for a daily step, which has none.
    pub fn range(&self) -> u64 {
        match self.pricing {
            Some(Pricing::Timed { range }) => range,
            _ => 0,
        }
    }
}

/// The part of a job that can change while it is ground. The challenge cannot:
/// a different one is a different job.
#[derive(Debug, Clone, PartialEq)]
pub struct Rules {
    pub pricing: Pricing,
    pub first_legal: u64,
    pub blocker: Option<String>,
    /// The indexed or committed height they were read at.
    pub height: Option<u64>,
}

/// Handle for a running hash task. Shared between the Tauri command thread and the hasher.
pub struct TaskHandle {
    /// The same object can restart at the same block while its review is open.
    pub run_id: uuid::Uuid,
    pub cancel: AtomicBool,
    pub progress: Mutex<TaskProgress>,
    pub params: TaskParams,
    pub challenge: [u8; 32],
    rules: Mutex<Rules>,
    pub join_handle: Mutex<Option<JoinHandle<()>>>,
    /// Set by the pool when an otherwise idle worker takes this task before it
    /// is due.
    pub early: AtomicBool,
}

impl TaskHandle {
    /// Refuses work it could not grind: no challenge, or nothing to price it by.
    pub fn new(params: TaskParams) -> Result<Self, String> {
        let challenge = work::parse_challenge(&params.challenge)?;
        let pricing = params.pricing()?;
        let rules = Rules { pricing, first_legal: params.first_legal(), blocker: params.submission_blocker.clone(), height: params.rules_height };
        let progress = TaskProgress::from_params(&params);
        Ok(Self {
            run_id: uuid::Uuid::new_v4(),
            cancel: AtomicBool::new(false),
            progress: Mutex::new(progress),
            params,
            challenge,
            rules: Mutex::new(rules),
            join_handle: Mutex::new(None),
            early: AtomicBool::new(false),
        })
    }

    pub fn rules(&self) -> Rules {
        self.rules.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn pricing(&self) -> Pricing {
        self.rules.lock().unwrap_or_else(|e| e.into_inner()).pricing
    }

    /// A raid's range follows the live shield. The work already done stays good:
    /// the challenge does not name the shield. Returns the range it replaced.
    pub fn set_range(&self, range: u64) -> Option<u64> {
        let mut r = self.rules.lock().unwrap_or_else(|e| e.into_inner());
        match r.pricing {
            Pricing::Timed { range: held } if range >= 2 && range != held => {
                r.pricing = Pricing::Timed { range };
                r.first_legal = work::first_legal_height(self.params.block_start, range);
                Some(held)
            }
            _ => None,
        }
    }

    /// Newer rules for the same challenge (the webapp's `update`). Older ones,
    /// and rules for other work, are ignored.
    pub fn update_rules(&self, newer: &TaskParams) -> bool {
        if newer.challenge != self.params.challenge {
            return false;
        }
        let Ok(pricing) = newer.pricing() else { return false };
        let mut r = self.rules.lock().unwrap_or_else(|e| e.into_inner());
        if r.height.is_some() && newer.rules_height < r.height {
            return false;
        }
        *r = Rules { pricing, first_legal: newer.first_legal(), blocker: newer.submission_blocker.clone(), height: newer.rules_height };
        true
    }

    /// The height the chain is at by now, re-anchored to the last block seen.
    /// Never ahead of the chain by design: see hasher/difficulty.rs.
    pub fn observe_height(&self) -> u64 {
        let now_ms = now_millis();
        let mut p = self.progress.lock().unwrap_or_else(|e| e.into_inner());
        let (cp, cpt) = super::difficulty::refresh_checkpoint(p.block_checkpoint, p.block_checkpoint_time_ms, now_ms);
        p.block_checkpoint = cp;
        p.block_checkpoint_time_ms = cpt;
        p.block_current_estimated = super::difficulty::estimate_height(cp, cpt, now_ms);
        p.block_current_estimated
    }

    /// Whether a free worker should take this now, and what it would cost.
    ///
    /// A daily step or a sale never gets cheaper and a raid is a race, so they go at once
    /// (a raid's proof can be found before the chain will take it). A build
    /// waits for the difficulty it was told to start at.
    pub fn due(&self, height: u64) -> (bool, f64) {
        let pricing = self.pricing();
        let start = self.params.block_start;
        let cost = pricing.expected_hashes(start, height + 1);
        let raid = self.params.kind() == Some(crate::mcp::types::TaskType::Raid);
        let ripe = pricing.is_flat() || raid || work::difficulty(pricing.bits_at(start, height + 1)) <= self.start_difficulty();
        (ripe, cost)
    }

    /// The difficulty this task may start grinding at: its own, or the pool's.
    pub fn start_difficulty(&self) -> u64 {
        self.params.difficulty_start.unwrap_or_else(crate::hasher::difficulty_start)
    }

    /// Past the end of the day a daily step belongs to, or of the blocks a sale
    /// may land in: nothing it finds counts.
    pub fn expired(&self, now_ms: f64) -> bool {
        match self.pricing() {
            Pricing::Daily { deadline, .. } => now_ms / 1000.0 >= deadline as f64,
            Pricing::Sale { expires, .. } => self.observe_height() >= expires,
            Pricing::Timed { .. } => false,
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn snapshot(&self) -> TaskStateSnapshot {
        let rules = self.rules();
        let progress = self.progress.lock().unwrap();
        TaskStateSnapshot::build(&self.params, &rules, &progress)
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

/// Jobs for tests anywhere in the crate: a well-formed challenge and nothing
/// the chain has to be asked for.
#[cfg(test)]
pub(crate) mod fixtures {
    use super::*;
    use crate::hasher::job::Step;
    use crate::mcp::types::TaskType;

    pub fn job(kind: TaskType, object: &str, start: u64, pricing: Pricing) -> Job {
        let first_legal = match pricing {
            Pricing::Timed { range } => work::first_legal_height(start, range),
            Pricing::Daily { .. } | Pricing::Sale { .. } => start + 1,
        };
        Job {
            kind,
            object_id: object.into(),
            planet_id: Some("2-855".into()),
            challenge: [7; 32],
            start,
            first_legal,
            pricing,
            step: pricing.is_daily().then_some(Step { step: 1, required: 3, day: 20_811, attempt: 1 }),
            blocker: String::new(),
            height: start,
        }
    }

    pub fn timed(kind: TaskType, object: &str, start: u64, range: u64) -> TaskParams {
        TaskParams::from_job(&job(kind, object, start, Pricing::Timed { range }))
    }

    pub fn daily(object: &str, start: u64) -> TaskParams {
        TaskParams::from_job(&job(TaskType::Mine, object, start, Pricing::Daily { limit: work::score_limit(work::PRODUCTION_WORK), deadline: u64::MAX / 2 }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::types::TaskType;

    const CHALLENGE: &str = "879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005";

    /// What webapp 33b1d619's TaskProcess posts to its worker, Dates already
    /// turned to ms by the shim.
    fn worker_state(range: serde_json::Value, limit: serde_json::Value) -> serde_json::Value {
        serde_json::json!({
            "status": "starting", "object_id": "5-12", "target_id": "5-12", "object_type": "struct",
            "task_type": "BUILD", "challenge": CHALLENGE,
            "nonce_start": 4503599627370496u64, "nonce_current": 4503599627370496u64, "iterations": 0, "iterations_since_last_start": 0,
            "process_start_time": 1.0, "process_end_time": null,
            "work_range": range, "score_limit": limit, "first_legal_height": "4795020", "deadline": null, "step": null,
            "submission_blocker": null, "rules_height": "4800319", "block_start": "4793522", "block_checkpoint": "4800319",
            "block_checkpoint_time": 1.0, "block_current_estimated": 4800319, "result_exists": false,
            "result_nonce": null, "result_hash": null, "estimated_hashrate": 1000, "estimated_block_start_offset": 0,
            "last_status_change_time": 1.0
        })
    }

    #[test]
    fn a_state_posted_to_the_webapps_worker_is_a_task() {
        let p: TaskParams = serde_json::from_value(worker_state("3600".into(), serde_json::Value::Null)).unwrap();
        assert_eq!((p.block_start, p.block_checkpoint, p.rules_height), (4_793_522, 4_800_319, Some(4_800_319)));
        assert_eq!(p.pricing(), Ok(Pricing::Timed { range: 3_600 }));
        assert!(TaskHandle::new(p).is_ok());
        let d: TaskParams = serde_json::from_value(worker_state(serde_json::Value::Null, "30744573456".into())).unwrap();
        assert_eq!(d.pricing(), Ok(Pricing::Daily { limit: 30_744_573_456, deadline: u64::MAX }));
    }

    #[test]
    fn work_with_nothing_to_hash_or_price_is_refused() {
        let p: TaskParams = serde_json::from_value(worker_state(serde_json::Value::Null, serde_json::Value::Null)).unwrap();
        assert!(TaskHandle::new(p).is_err());
        let mut v = worker_state("3600".into(), serde_json::Value::Null);
        v["challenge"] = "5-12BUILD3374000NONCE".into();
        assert!(TaskHandle::new(serde_json::from_value(v).unwrap()).is_err(), "the pre-v0.24 preimage is not a challenge");
    }

    #[test]
    fn a_snapshot_goes_back_in_the_webapps_spelling() {
        let p: TaskParams = serde_json::from_value(worker_state("3600".into(), serde_json::Value::Null)).unwrap();
        let v = serde_json::to_value(TaskHandle::new(p).unwrap().snapshot()).unwrap();
        assert_eq!((v["work_range"].as_str(), v["first_legal_height"].as_str(), v["rules_height"].as_str()), (Some("3600"), Some("4795020"), Some("4800319")));
        assert!(v["score_limit"].is_null() && v["deadline"].is_null(), "null, not zero: TaskState.isDaily tests score_limit !== null");
        assert_eq!(v["challenge"], CHALLENGE);
    }

    #[test]
    fn a_moved_shield_changes_the_price_and_nothing_else() {
        let h = TaskHandle::new(fixtures::timed(TaskType::Raid, "9-61", 1_000, 175)).unwrap();
        assert_eq!(h.set_range(165), Some(175));
        assert_eq!((h.pricing(), h.rules().first_legal), (Pricing::Timed { range: 165 }, 1_096));
        assert_eq!(h.set_range(165), None, "already there");
        assert_eq!(h.set_range(0), None, "an unread shield never replaces a read one");
        let d = TaskHandle::new(fixtures::daily("5-1", 1_000)).unwrap();
        assert_eq!(d.set_range(165), None, "a daily step has no range");
    }

    #[test]
    fn only_newer_rules_for_the_same_challenge_are_taken() {
        let h = TaskHandle::new(serde_json::from_value(worker_state("3600".into(), serde_json::Value::Null)).unwrap()).unwrap();
        let mut newer: TaskParams = serde_json::from_value(worker_state("3000".into(), serde_json::Value::Null)).unwrap();
        newer.rules_height = Some(4_800_318);
        assert!(!h.update_rules(&newer), "an older reading");
        newer.rules_height = Some(4_800_320);
        assert!(h.update_rules(&newer));
        assert_eq!(h.pricing(), Pricing::Timed { range: 3_000 });
        newer.challenge = "0".repeat(64);
        newer.work_range = Some(10);
        assert!(!h.update_rules(&newer), "other work");
    }

    #[test]
    fn builds_wait_for_their_difficulty_but_raids_and_daily_steps_do_not() {
        let build = TaskHandle::new(TaskParams { difficulty_start: Some(4), ..fixtures::timed(TaskType::Build, "5-1", 1_000, 700) }).unwrap();
        assert!(!build.due(1_010).0);
        let cheap = 1_000 + work::age_for_bits(700, work::bits_at_difficulty(4)).unwrap();
        assert!(build.due(cheap).0 && !build.due(cheap - 2).0);
        assert!(TaskHandle::new(fixtures::timed(TaskType::Raid, "9-1", 1_000, 175)).unwrap().due(1_001).0, "a raid's proof can be found before it is legal");
        let (ripe, cost) = TaskHandle::new(fixtures::daily("5-2", 1_000)).unwrap().due(1_001);
        assert!(ripe && (cost - 6.0e8).abs() < 10.0);
    }

    #[test]
    fn a_daily_step_ends_with_its_day() {
        let mut p = fixtures::daily("5-1", 1_000);
        p.deadline = Some(1_798_156_800);
        let h = TaskHandle::new(p).unwrap();
        assert!(!h.expired(1_798_156_799_999.0));
        assert!(h.expired(1_798_156_800_000.0), "the block at the deadline is already tomorrow's");
        assert!(!TaskHandle::new(fixtures::timed(TaskType::Build, "5-1", 1, 700)).unwrap().expired(f64::MAX));
    }
}
