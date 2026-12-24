//! Bounded worker pool for PoW tasks — the fix for thread-per-task bloat.
//!
//! Historically `start_hash_task_core` spawned ONE OS THREAD PER TASK at
//! enqueue. Each thread slept through the difficulty decay, then parked inside
//! `scheduler::admit` until one of `max_concurrent` slots freed — so the
//! process's thread count tracked the QUEUE DEPTH, not the concurrency cap.
//! With a large roster that meant >1,200 parked threads (observed live:
//! 1,529 threads at 1,305 queued tasks), the same failure family as the
//! historic 343-thread SIGABRT crash, and marching toward the macOS ~4k
//! per-process thread limit as the fleet grows. Every completed proof also
//! `notify_all`ed the whole herd awake just to re-park all but one.
//!
//! Now enqueue is threadless: a task waits in [`PENDING`] as a plain registry
//! entry, and a pool of at most `max_concurrent` workers pops the next task
//! that is DUE ([`TaskHandle::due`]) and runs the engine inline. Thread count
//! is now O(cap), not O(queue).
//!
//! `scheduler::admit` admits immediately (workers ≤ slots) while still
//! enforcing the cap correctly if `max_concurrent` is lowered mid-grind.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex, OnceLock};
use std::time::Duration;

use tauri::AppHandle;

use crate::hasher::types::{now_millis, TaskHandle, TaskRegistry};

/// Tasks enqueued but not yet picked by a worker. Order is irrelevant — the
/// pop scans for the easiest ripe task each time (the set is small enough that
/// an O(n) scan every few seconds is free, and difficulty changes as blocks
/// tick so a static ordering would go stale anyway).
static PENDING: LazyLock<Mutex<Vec<Arc<TaskHandle>>>> = LazyLock::new(|| Mutex::new(Vec::new()));
static CV: Condvar = Condvar::new();

/// Live worker-thread count; compared against [`pool_cap`] to grow on demand
/// and self-retire when the cap is lowered.
static WORKERS: AtomicU64 = AtomicU64::new(0);

/// App handle + registry captured on first enqueue; workers read from here so
/// the pool has no per-task closure state.
static CTX: OnceLock<(AppHandle, Arc<TaskRegistry>)> = OnceLock::new();

/// How long an idle worker parks between ripeness re-scans. Blocks tick every
/// ~5.8s, so ripeness changes on that timescale; 2s keeps pickup latency well
/// under one block without busy-scanning.
const IDLE_POLL_MS: u64 = 2000;

/// How long, on average, an idle worker may spend on one task it takes
/// before the task is due.
const EARLY_GRIND_SECS: f64 = 30.0;

/// Workers currently grinding a task taken early. Kept below the cap so one
/// worker is always free for work that is due.
static EARLY_GRINDS: AtomicU64 = AtomicU64::new(0);

fn pool_cap() -> u64 {
    crate::hasher::max_concurrent().clamp(1, 64)
}

/// Queue a task for the pool. The registry entry must already be inserted.
/// Status flips to "waiting" immediately so list/board snapshots never show a
/// queued task as its stale prior status.
pub fn enqueue(app: &AppHandle, registry: &Arc<TaskRegistry>, handle: Arc<TaskHandle>) {
    let _ = CTX.set((app.clone(), Arc::clone(registry)));
    {
        let mut progress = handle.progress.lock().unwrap();
        progress.status = "waiting".to_string();
        progress.last_status_change_time_ms = now_millis();
    }
    PENDING.lock().unwrap().push(handle);
    ensure_workers();
    CV.notify_all();
}

/// Grow the pool up to the current cap. Called on every enqueue and on live
/// `max_concurrent` raises; a no-op once at cap. Shrinking is handled by the
/// workers themselves (they retire after finishing a task when over cap).
pub fn ensure_workers() {
    if CTX.get().is_none() {
        return; // nothing has ever been enqueued; workers would have no context
    }
    let cap = pool_cap();
    loop {
        let cur = WORKERS.load(Ordering::SeqCst);
        if cur >= cap {
            return;
        }
        if WORKERS
            .compare_exchange(cur, cur + 1, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            continue; // raced another grower; re-read
        }
        if std::thread::Builder::new()
            .name("structs-hash-pool".into())
            .spawn(worker_loop)
            .is_err()
        {
            WORKERS.fetch_sub(1, Ordering::SeqCst);
            return; // OS refused a thread; existing workers keep draining
        }
    }
}

fn worker_loop() {
    let Some((app, registry)) = CTX.get().cloned() else {
        WORKERS.fetch_sub(1, Ordering::SeqCst);
        return;
    };
    loop {
        // Self-retire if the cap was lowered below the live worker count.
        loop {
            let cur = WORKERS.load(Ordering::SeqCst);
            if cur <= pool_cap() {
                break;
            }
            if WORKERS
                .compare_exchange(cur, cur - 1, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                return;
            }
        }

        let next = if super::pause::paused() { None } else { pop_ripest(&registry) };
        match next {
            Some((handle, early)) => {
                // Stamp the moment REAL work begins. Everything before this is
                // queue wait, and folding that into "solve duration" is what
                // drove the tuner into its concurrency collapse — see
                // TaskProgress::work_start_time_ms.
                if let Ok(mut p) = handle.progress.lock() {
                    p.work_start_time_ms = Some(now_millis());
                }
                run_one(&app, &registry, handle);
                if early {
                    EARLY_GRINDS.fetch_sub(1, Ordering::SeqCst);
                }
            }
            None => {
                let pending = PENDING.lock().unwrap();
                let _ = CV
                    .wait_timeout(pending, Duration::from_millis(IDLE_POLL_MS))
                    .unwrap();
            }
        }
    }
}

/// Which pending task a free worker takes. Pure.
///
/// Of the tasks that are due, the kind that goes first (`pause::rank`), then
/// the cheapest, then the earliest: the ordinary rule. With none, and
/// `early_ok`, the same among tasks costing at most `ceiling` hashes: a worker
/// that would otherwise sit idle grinds now instead of letting the task wait
/// for its cheap threshold. The proof keeps, so nothing is lost by finding it
/// before the chain will take it. Returns the index and whether it was taken
/// early.
pub(crate) fn choose(waiting: &[Waiting], ceiling: Option<f64>, early_ok: bool) -> Option<(usize, bool)> {
    let best = |ok: &dyn Fn(&Waiting) -> bool| {
        waiting
            .iter()
            .enumerate()
            .filter(|(_, w)| ok(w))
            .min_by(|(i, a), (j, b)| a.rank.cmp(&b.rank).then(a.cost.total_cmp(&b.cost)).then(i.cmp(j)))
            .map(|(i, _)| i)
    };
    if let Some(i) = best(&|w| w.due) {
        return Some((i, false));
    }
    ceiling.filter(|_| early_ok).and_then(|c| best(&|w| w.cost <= c)).map(|i| (i, true))
}

/// One pending task as [`choose`] sees it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Waiting {
    /// Its kind's place in the order; 0 goes first.
    pub rank: usize,
    /// Hashes a proof costs on average, starting now.
    pub cost: f64,
    /// Whether it is meant to start by now ([`TaskHandle::due`]).
    pub due: bool,
}

/// Pop the task a free worker should run (see [`choose`]), pruning entries
/// cancelled or superseded while queued. Also refreshes each pending task's
/// `block_current_estimated` so list/board ETAs stay live without a thread
/// per task. Returns `None` when nothing is worth grinding yet, and whether
/// the task was taken early.
fn pop_ripest(registry: &Arc<TaskRegistry>) -> Option<(Arc<TaskHandle>, bool)> {
    let mut pending = PENDING.lock().unwrap();

    // Same ptr-eq guard as reap_self: a task restarted for the same struct
    // while queued leaves a stale Arc here — drop it, never run it.
    pending.retain(|h| {
        !h.is_cancelled()
            && registry
                .tasks
                .get(&h.params.object_id)
                .is_some_and(|e| Arc::ptr_eq(e.value(), h))
    });

    let waiting: Vec<Waiting> = pending
        .iter()
        .map(|h| {
            let (due, cost) = h.due(h.observe_height());
            Waiting { rank: super::pause::rank(h.params.task_type.as_deref()), cost, due }
        })
        .collect();
    let ceiling = crate::hasher::tuner::measured_rate().map(|r| r * EARLY_GRIND_SECS);
    let early_ok = EARLY_GRINDS.load(Ordering::SeqCst) + 1 < pool_cap();
    let (i, early) = choose(&waiting, ceiling, early_ok)?;
    // `remove`, not `swap_remove`: equal work goes in the order it was asked for.
    let handle = pending.remove(i);
    if early {
        handle.early.store(true, Ordering::Relaxed);
        EARLY_GRINDS.fetch_add(1, Ordering::SeqCst);
    }
    Some((handle, early))
}

/// The old per-task thread body, run inline on a pool worker: engine dispatch,
/// panic isolation, and self-reaping. A panic poisons nothing — the worker
/// logs, reaps, and moves on to the next task.
fn run_one(app: &AppHandle, registry: &Arc<TaskRegistry>, handle: Arc<TaskHandle>) {
    let pid = handle.params.object_id.clone();
    let use_gpu = crate::hasher::resolve_use_gpu();
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if use_gpu {
            let device = super::GPU_DEVICE.get().unwrap().clone();
            let queue = super::GPU_QUEUE.get().unwrap().clone();
            eprintln!("[Structs Hasher] Starting task {} on GPU", pid);
            super::gpu::run_gpu_hash(handle.clone(), device, queue, app.clone());
        } else {
            eprintln!(
                "[Structs Hasher] Starting task {} on CPU ({} threads)",
                pid,
                num_cpus::get().saturating_sub(1).max(1)
            );
            super::cpu::run_cpu_hash(handle.clone(), app.clone());
        }
    }));
    if outcome.is_err() {
        eprintln!("[Structs Hasher] task {} worker panicked; pool worker continuing", pid);
    }
    super::reap_self(registry, &pid, &handle);
}

/// Write off one worker presumed wedged in an unbounded block and spawn a
/// replacement. Called by the watchdog when it reaps a stalled RUNNING task —
/// the GPU readback timeout makes real wedges rare, but any block site we
/// haven't bounded would otherwise silently drain the pool. If the written-off
/// thread later recovers it simply becomes one extra poller: `scheduler::admit`
/// still caps concurrent grinds, so the cap is never exceeded.
pub fn note_wedged() {
    let _ = WORKERS.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |c| c.checked_sub(1));
    ensure_workers();
}

/// Have idle workers look again now.
pub fn wake() {
    CV.notify_all();
}

/// Pending-queue depth (tasks enqueued but not yet picked). Telemetry only.
pub fn pending_len() -> usize {
    PENDING.lock().unwrap().len()
}

/// Live pool worker count. Telemetry only.
pub fn worker_count() -> u64 {
    WORKERS.load(Ordering::SeqCst)
}

/// PENDING and the pause are process-global; tests that touch them take turns.
#[cfg(test)]
pub(crate) static TEST_LOCK: Mutex<()> = Mutex::new(());

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hasher::types::{fixtures, TaskParams, TaskProgress, TaskRegistry};
    use crate::hasher::work;
    use crate::mcp::types::TaskType;

    /// Enqueue a build of range 700 that is `age` blocks old and may start at
    /// difficulty 4.
    fn task(registry: &Arc<TaskRegistry>, id: &str, age: u64) -> Arc<TaskHandle> {
        let mut params = TaskParams { difficulty_start: Some(4), ..fixtures::timed(TaskType::Build, id, 100, 700) };
        params.block_checkpoint = 100 + age;
        params.block_checkpoint_time = now_millis();
        let handle = Arc::new(TaskHandle::new(params).unwrap());
        registry.tasks.insert(id.to_string(), handle.clone());
        PENDING.lock().unwrap().push(handle.clone());
        handle
    }

    fn drain_pending() {
        PENDING.lock().unwrap().clear();
    }

    #[test]
    fn pop_prefers_the_cheapest_due_task_and_leaves_the_rest() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _head = crate::game_state::HEAD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let registry = Arc::new(TaskRegistry::new());
        drain_pending();
        let due = work::age_for_bits(700, work::bits_at_difficulty(4)).unwrap();
        task(&registry, "t-hard", due);
        task(&registry, "t-easy", 700);
        task(&registry, "t-unripe", 10);

        assert_eq!(pop_ripest(&registry).expect("the cheapest goes first").0.params.object_id, "t-easy");
        assert_eq!(pop_ripest(&registry).expect("then the next one due").0.params.object_id, "t-hard");
        assert!(pop_ripest(&registry).is_none(), "the young build waits");
        assert_eq!(pending_len(), 1);
        drain_pending();
    }

    #[test]
    fn pop_prunes_cancelled_and_superseded() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _head = crate::game_state::HEAD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let registry = Arc::new(TaskRegistry::new());
        drain_pending();
        let cancelled = task(&registry, "t-cancel", 700);
        cancelled.cancel.store(true, Ordering::SeqCst);
        // Superseded: registry now holds a DIFFERENT handle for the same pid.
        let stale = task(&registry, "t-super", 700);
        let fresh = Arc::new(TaskHandle::new(fixtures::timed(TaskType::Build, "t-super", 100, 700)).unwrap());
        registry.tasks.insert("t-super".to_string(), fresh);
        assert!(!Arc::ptr_eq(registry.tasks.get("t-super").unwrap().value(), &stale));

        assert!(pop_ripest(&registry).is_none());
        assert_eq!(pending_len(), 0, "cancelled + superseded entries pruned");
    }

    /// A task's duration must measure the SOLVE, not the queue wait. Stamping
    /// only at construction is what let a deep queue convince the tuner to
    /// remove workers, deepening the queue further until it pinned at
    /// MIN_CONCURRENT with a configured cap four times higher.
    #[test]
    fn work_start_is_unset_until_a_worker_picks_the_task_up() {
        let p = TaskProgress::from_params(&fixtures::daily("5-1", 1));
        assert!(p.work_start_time_ms.is_none(), "a queued task has not started work yet");
        assert!(p.process_start_time_ms > 0.0, "creation time is still stamped");
    }

    fn w(rank: usize, cost: f64, due: bool) -> Waiting {
        Waiting { rank, cost, due }
    }

    #[test]
    fn a_free_worker_takes_due_work_first_then_the_cheapest_it_can_afford() {
        let (c, big) = (1e6, 1e10);
        assert_eq!(choose(&[w(0, big, false), w(0, 5e5, true), w(0, 1e5, true), w(0, 1e5, true)], Some(c), true), Some((2, false)), "earliest on ties");
        assert_eq!(choose(&[w(0, 9e5, false), w(0, 2e5, false), w(0, big, false)], Some(c), true), Some((1, true)));
        // Too dear for the budget, no measured rate, or no spare worker: wait.
        assert_eq!(choose(&[w(0, big, false)], Some(c), true), None);
        assert_eq!(choose(&[w(0, 1.0, false)], None, true), None);
        assert_eq!(choose(&[w(0, 1.0, false)], Some(c), false), None);
        assert_eq!(choose(&[], Some(c), true), None);
    }

    #[test]
    fn a_raid_goes_before_cheaper_work_and_does_not_hold_it_up() {
        assert_eq!(choose(&[w(1, 10.0, true), w(0, 1e9, true)], None, true), Some((1, false)));
        assert_eq!(choose(&[w(1, 1e6, true), w(0, 1e12, false)], Some(1e6), true), Some((0, false)));
    }
}
