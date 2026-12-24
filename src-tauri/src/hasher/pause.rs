//! A pause that keeps the work, and which kind of proof goes first.
//!
//! Switching hashing off cancels every running proof. A pause only stops the
//! grinding: a running proof stands where it is and goes on from the same
//! nonce, waiting ones keep their place, and what is already solved is still
//! sent. Nothing starts until it is lifted.

use crate::hasher::types::{now_millis, TaskHandle, TaskRegistry};
use crate::mcp::types::TaskType;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::RwLock;
use std::time::Duration;

static PAUSED: AtomicBool = AtomicBool::new(false);
static SINCE_MS: AtomicU64 = AtomicU64::new(0);

pub fn paused() -> bool {
    PAUSED.load(Ordering::Relaxed)
}

/// When the pause began (ms), while there is one.
pub fn since_ms() -> Option<u64> {
    paused().then(|| SINCE_MS.load(Ordering::Relaxed))
}

/// Pause or go on. Returns whether anything changed. Lifting it moves the
/// running proofs' clocks by the time they stood still, so a pause is never
/// read as slow hashing (the tuner takes workers away for that).
pub fn set(v: bool, registry: Option<&TaskRegistry>) -> bool {
    if PAUSED.load(Ordering::SeqCst) == v {
        return false;
    }
    let now = now_millis();
    if v {
        SINCE_MS.store(now as u64, Ordering::SeqCst);
        PAUSED.store(true, Ordering::SeqCst);
    } else {
        let since = SINCE_MS.load(Ordering::SeqCst) as f64;
        for e in registry.iter().flat_map(|r| r.tasks.iter()) {
            shift(e.value(), since, now);
        }
        PAUSED.store(false, Ordering::SeqCst);
        crate::hasher::pool::wake();
    }
    true
}

fn shift(handle: &TaskHandle, since: f64, now: f64) {
    let mut p = handle.progress.lock().unwrap_or_else(|e| e.into_inner());
    if p.status != "running" {
        return;
    }
    let stood = now - since;
    if let Some(w) = p.work_start_time_ms {
        // A proof picked up just as the pause fell stood still from then.
        p.work_start_time_ms = Some((w + stood).min(now));
    }
    p.last_status_change_time_ms = (p.last_status_change_time_ms + stood).min(now);
}

/// Stand still while paused. A cancelled proof stops waiting at once.
pub fn stand(handle: &TaskHandle) {
    while paused() && !handle.is_cancelled() {
        std::thread::sleep(Duration::from_millis(200));
    }
}

// ── Which kind goes first ────────────────────────────────────────────────────

/// Kinds in the order a free worker takes them. A kind not named comes after
/// those that are, with the easiest first. Raids are a race; the rest are not.
static FIRST: RwLock<Vec<TaskType>> = RwLock::new(Vec::new());

pub fn default_first() -> Vec<String> {
    vec![TaskType::Raid.as_str().to_string()]
}

/// Unknown words and repeats are dropped.
pub fn set_first(kinds: &[String]) {
    let mut v: Vec<TaskType> = Vec::new();
    for k in kinds.iter().filter_map(|k| TaskType::parse(k)) {
        if !v.contains(&k) {
            v.push(k);
        }
    }
    *FIRST.write().unwrap_or_else(|e| e.into_inner()) = v;
}

pub fn first() -> Vec<String> {
    FIRST.read().unwrap_or_else(|e| e.into_inner()).iter().map(|k| k.as_str().to_string()).collect()
}

/// A task's place in the order: 0 goes first. A sale the player has not placed
/// goes after the named kinds and before the rest: somebody asked for it and is
/// waiting, but it is not a race.
pub fn rank(task_type: Option<&str>) -> usize {
    let order = FIRST.read().unwrap_or_else(|e| e.into_inner());
    let kind = task_type.and_then(TaskType::parse);
    kind.and_then(|k| order.iter().position(|x| *x == k)).unwrap_or(order.len() + usize::from(kind != Some(TaskType::Sell)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn a_pause_keeps_the_proof_and_its_clock() {
        let _g = crate::hasher::pool::TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let reg = TaskRegistry::new();
        let h = Arc::new(TaskHandle::new(crate::hasher::types::fixtures::daily("5-771", 100)).unwrap());
        let now = now_millis();
        {
            let mut p = h.progress.lock().unwrap();
            p.status = "running".into();
            p.work_start_time_ms = Some(now - 5_000.0);
            p.last_status_change_time_ms = now - 5_000.0;
            p.iterations = 900;
        }
        reg.tasks.insert("5-771".into(), h.clone());
        assert!(set(true, Some(&reg)));
        assert!(!set(true, Some(&reg)), "already paused");
        // As if it had been paused for a minute.
        SINCE_MS.store((now - 60_000.0) as u64, Ordering::SeqCst);
        let waiting = {
            let h = h.clone();
            std::thread::spawn(move || stand(&h))
        };
        std::thread::sleep(Duration::from_millis(50));
        assert!(!waiting.is_finished(), "it stands still");
        assert!(set(false, Some(&reg)));
        waiting.join().unwrap();
        let p = h.progress.lock().unwrap();
        assert!(!h.is_cancelled());
        assert_eq!(p.iterations, 900);
        assert!(p.work_start_time_ms.unwrap() > now - 5_000.0, "the minute is not counted as work");
        assert!(p.work_start_time_ms.unwrap() <= now_millis());
    }

    #[test]
    fn cancelling_ends_the_wait() {
        let _g = crate::hasher::pool::TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let h = TaskHandle::new(crate::hasher::types::fixtures::daily("5-772", 100)).unwrap();
        h.cancel.store(true, Ordering::SeqCst);
        set(true, None);
        stand(&h);
        set(false, None);
    }

    #[test]
    fn the_order_takes_known_kinds_once() {
        let _g = crate::hasher::pool::TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_first(&["raid".into(), "SMELT".into(), "REFINE".into(), "RAID".into()]);
        assert_eq!(first(), ["RAID", "REFINE"]);
        assert_eq!((rank(Some("RAID")), rank(Some("refine")), rank(Some("SELL")), rank(Some("MINE")), rank(None)), (0, 1, 2, 3, 3));
        set_first(&[]);
        assert_eq!(rank(Some("RAID")), rank(Some("MINE")));
    }
}
