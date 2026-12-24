//! The part of a grind that is the same on every engine: taking a slot,
//! knowing which score to stop at, and saying what was found.

use std::sync::Arc;

use crate::hasher::types::{now_millis, TaskHandle};
use crate::hasher::work;

/// How often a running grind reports, and re-reads the height and the rules it
/// is priced by. A block is about 1.5 s.
pub const REPORT_MS: f64 = 1_000.0;

pub struct Grind {
    pub handle: Arc<TaskHandle>,
    app: tauri::AppHandle,
    engine: &'static str,
    initial_iterations: u64,
    started_ms: f64,
    _permit: Option<crate::hasher::scheduler::Permit>,
}

impl Grind {
    /// Take a slot and mark the task running. `None` = cancelled in the queue.
    pub fn begin(handle: Arc<TaskHandle>, app: tauri::AppHandle, engine: &'static str) -> Option<Self> {
        let (_, cost) = handle.due(handle.observe_height());
        // Cheapest first among those waiting for a slot.
        let permit = crate::mcp::capacity::admit_gpu(cost.min(u64::MAX as f64) as u64, &|| handle.is_cancelled())?;
        let now = now_millis();
        let initial_iterations = {
            let mut p = handle.progress.lock().unwrap();
            p.status = "running".to_string();
            p.last_status_change_time_ms = now;
            p.iterations
        };
        let g = Grind { handle, app, engine, initial_iterations, started_ms: now, _permit: Some(permit) };
        g.emit(false);
        Some(g)
    }

    /// The highest score worth stopping for now, or `None` when there is no
    /// point going on: cancelled, or the day this step belongs to is over.
    pub fn goal(&self) -> Option<u64> {
        if self.handle.is_cancelled() {
            return None;
        }
        if self.handle.expired(crate::chain_clock::now_ms()) {
            crate::mcp::telemetry::tlog(
                "hasher",
                crate::mcp::telemetry::Sev::Notice,
                format!("{} stopped: its time ran out before a proof was found", self.handle.params.object_id),
            );
            crate::mcp::depots::sale_ran_out(&self.handle.params.object_id);
            return None;
        }
        let height = self.handle.observe_height();
        // The proof executes in the NEXT block at the earliest.
        Some(self.handle.pricing().goal_at(self.handle.params.block_start, height + 1))
    }

    pub fn first_nonce(&self) -> u64 {
        self.handle.params.nonce_current.wrapping_add(1)
    }

    /// Report how far this has got.
    pub fn progress(&self, nonce: u64, hashes: u64) {
        let now = now_millis();
        {
            let mut p = self.handle.progress.lock().unwrap();
            p.nonce_current = nonce;
            p.iterations = self.initial_iterations + hashes;
            p.iterations_since_last_start = hashes;
            // `pause::shift` moves this forward by the time spent standing.
            let elapsed = now - p.last_status_change_time_ms.max(self.started_ms);
            if elapsed > 0.0 {
                p.estimated_hashrate = hashes as f64 / elapsed;
            }
        }
        self.emit(false);
    }

    /// An engine says `nonce` scores at or under `goal`. It is hashed again
    /// here, so a proof is only ever what this processor computed: `false` =
    /// the engine was wrong, and the grind goes on.
    pub fn found(&self, nonce: u64, goal: u64, hashes: u64) -> bool {
        let digest = work::work_digest(&self.handle.challenge, nonce);
        if work::proof_score(&digest) > goal {
            crate::mcp::telemetry::tlog(
                "hasher",
                crate::mcp::telemetry::Sev::Error,
                format!("{} engine reported nonce {nonce} for {}, which does not pass — discarded", self.engine, self.handle.params.object_id),
            );
            return false;
        }
        let now = now_millis();
        {
            let mut p = self.handle.progress.lock().unwrap();
            p.status = "completed".to_string();
            p.nonce_current = nonce;
            p.iterations = self.initial_iterations + hashes;
            p.iterations_since_last_start = hashes;
            p.result_exists = true;
            p.result_nonce = Some(nonce.to_string());
            p.result_hash = Some(work::to_hex(&digest));
            p.result_difficulty = work::difficulty(work::limit_bits(goal));
            let elapsed = now - p.last_status_change_time_ms.max(self.started_ms);
            if elapsed > 0.0 {
                p.estimated_hashrate = hashes as f64 / elapsed;
            }
            p.process_end_time_ms = Some(now);
            p.last_status_change_time_ms = now;
        }
        eprintln!("[Structs Hasher] {} solved on the {} after {} hashes", self.handle.params.object_id, self.engine, hashes);
        self.emit(true);
        true
    }

    fn emit(&self, complete: bool) {
        use crate::mcp::events::{emit, AppEvent};
        let snapshot = self.handle.snapshot();
        let payload = serde_json::to_value(&snapshot).unwrap_or_default();
        let _ = emit(&self.app, if complete { AppEvent::HashComplete(payload) } else { AppEvent::HashProgress(payload) });
        if complete {
            // Solve history feeds the adaptive tuner.
            crate::mcp::telemetry::record_solve(&snapshot, self.engine);
            // Whoever this was ground for decides what becomes of it.
            crate::hasher::maybe_complete_virtual(&self.app, &snapshot);
            crate::hasher::maybe_report_borrowed(&self.app, &snapshot);
            crate::hasher::maybe_complete_for_crew(&self.app, &snapshot);
            crate::mcp::depots::finish_sale(&self.app, &snapshot);
        }
    }
}
