use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use crate::hasher::grind::{Grind, REPORT_MS};
use crate::hasher::types::{now_millis, TaskHandle};
use crate::hasher::work;

/// ONE pool for every CPU task. Each task used to build its own
/// `num_cpus - 1`-thread pool, so N concurrent CPU tasks ran N × 19 threads
/// on a 20-core machine, all contending for the same cores and allocator.
/// Tasks sharing this pool queue behind each other instead, and each one
/// finishes sooner.
static CPU_POOL: std::sync::LazyLock<rayon::ThreadPool> = std::sync::LazyLock::new(|| {
    rayon::ThreadPoolBuilder::new()
        .num_threads(cpu_threads())
        .thread_name(|i| format!("structs-cpu-hash-{i}"))
        .build()
        .expect("failed to build rayon pool")
});

fn cpu_threads() -> usize {
    num_cpus::get().saturating_sub(1).max(1)
}

/// Nonces a thread tries before it looks up: a few milliseconds' work, so a
/// cancel, a pause or a moved shield is seen at once.
const CHUNK: u64 = 1 << 16;

/// The first nonce in `from..from + count` scoring at or under `goal`.
pub(crate) fn scan(challenge: &[u8; 32], from: u64, count: u64, goal: u64) -> Option<u64> {
    use sha2::{Digest, Sha256};
    let mut input = work::work_input(challenge, 0);
    (from..from.saturating_add(count)).find(|nonce| {
        input[32..].copy_from_slice(&nonce.to_be_bytes());
        let digest = Sha256::digest(input);
        u64::from_be_bytes(digest[..8].try_into().expect("32 bytes")) <= goal
    })
}

/// Run the CPU hasher on the shared rayon pool.
pub fn run_cpu_hash(handle: Arc<TaskHandle>, app_handle: tauri::AppHandle) {
    let Some(grind) = Grind::begin(handle, app_handle, "cpu") else { return };
    let Some(first_goal) = grind.goal() else { return };
    let start = grind.first_nonce();
    // Threads take the next chunk of the nonce space as they finish one.
    let taken = AtomicU64::new(0);
    let done = AtomicU64::new(0);
    let goal = AtomicU64::new(first_goal);
    let stop = AtomicBool::new(false);
    let grind = &grind;

    CPU_POOL.scope(|s| {
        for thread_id in 0..cpu_threads() {
            let (taken, done, goal, stop) = (&taken, &done, &goal, &stop);
            s.spawn(move |_| {
                let mut reported = now_millis();
                while !stop.load(Ordering::Relaxed) {
                    crate::hasher::pause::stand(&grind.handle);
                    let from = start + taken.fetch_add(CHUNK, Ordering::Relaxed);
                    let now_goal = goal.load(Ordering::Relaxed);
                    let hit = scan(&grind.handle.challenge, from, CHUNK, now_goal);
                    let hashes = done.fetch_add(CHUNK, Ordering::Relaxed) + CHUNK;
                    if let Some(nonce) = hit {
                        // Two threads can hit in the same moment; one speaks.
                        if !stop.swap(true, Ordering::SeqCst) {
                            grind.found(nonce, now_goal, hashes);
                        }
                        return;
                    }
                    // One thread keeps the clock for all of them.
                    if thread_id == 0 && now_millis() - reported >= REPORT_MS {
                        reported = now_millis();
                        grind.progress(from, hashes);
                        match grind.goal() {
                            Some(g) => goal.store(g, Ordering::Relaxed),
                            None => stop.store(true, Ordering::SeqCst),
                        }
                    }
                }
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scan_finds_the_chains_own_nonce_and_not_one_before_it() {
        // structsd's wire vector: 24258 is a proof at work 65,536.
        let c = work::parse_challenge("879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005").unwrap();
        let goal = work::score_limit(65_536);
        let by_hand = (0..=24_258u64).find(|n| work::proof_score(&work::work_digest(&c, *n)) <= goal);
        assert_eq!(scan(&c, 0, 30_000, goal), by_hand);
        assert_eq!(scan(&c, 24_258, 1, goal), Some(24_258));
        assert_eq!(scan(&c, 24_258, 1, work::proof_score(&work::work_digest(&c, 24_258)) - 1), None, "the limit is inclusive, and only just");
        assert_eq!(scan(&c, u64::MAX, 10, u64::MAX), None, "the last nonce ends the space instead of wrapping");
    }
}
