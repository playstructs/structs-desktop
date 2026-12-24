//! What height the chain is at between two heads, and when a build is worth
//! starting. The rules that price work are in [`super::work`].

/// The slowest the chain has run, in milliseconds a block: what a proof's age
/// is guessed with between two heads, and nothing else. For how long anything
/// takes, use `chain_clock`, which measures the pace (1.5 s since 2026-12-09).
///
/// Slow on purpose. A guess that runs ahead of the chain asks for an easier
/// proof than the chain will, and the proof is refused; one that runs behind
/// asks for a harder one, which is accepted. Every head re-anchors the guess
/// (`refresh_checkpoint`), so at a faster pace it is a block or two behind.
///
/// Measured against `structs.planet_activity` (3,500+ blocks/day
/// sampled over a week, 2026-07-30): **5.28 s**, steady at 5.277–5.341 daily.
/// Assuming 5.000 made the estimator run ~5.6% fast, so the estimate drifted
/// AHEAD of the chain — computing a lower (easier) difficulty than the real
/// age justifies and producing proofs the chain rejects. Drift grew with task
/// runtime because the checkpoint is only taken once at task start; see
/// `refresh_checkpoint`, which now re-anchors mid-task so it can't accumulate.
pub const SLOWEST_BLOCK_MS: f64 = 5280.0;

/// Difficulty at which a build starts grinding unless the config or the tuner
/// says otherwise, as the chain reports it: complete leading hex zeros.
///
/// 7 is the opening gate (28 to 31 bits), so a build starts the moment the
/// chain will take its proof. That is at most 2^31 tries: about 20 s at
/// 100 MH/s, and a minute or so on a laptop's processor.
pub const DIFFICULTY_START: u64 = 7;

/// The height the chain has surely reached: whole blocks at the slowest pace
/// since the last one seen.
pub fn estimate_height(block_checkpoint: u64, checkpoint_time_ms: f64, now_ms: f64) -> u64 {
    block_checkpoint + ((now_ms - checkpoint_time_ms).max(0.0) / SLOWEST_BLOCK_MS).floor() as u64
}

/// Re-anchor a task's block checkpoint to live chain state.
///
/// Without this the checkpoint is captured once at task start and every later
/// age estimate is pure extrapolation, so any error in `SLOWEST_BLOCK_MS`
/// compounds for the whole grind (hours, for REFINE). Re-anchoring at each
/// difficulty recalculation means the extrapolation only ever spans the time
/// since the last game-state sync (~10 s), so drift cannot accumulate.
///
/// `GAME_STATE.current_block_height` may itself lag the chain by a tick, which
/// biases the estimate slightly BEHIND — deliberately the safe direction: a
/// younger job asks for a lower score, so the proof we find is better than the
/// chain demands and is still accepted. Overshooting is
/// what gets proofs rejected.
pub fn refresh_checkpoint(block_checkpoint: u64, checkpoint_time_ms: f64, now_ms: f64) -> (u64, f64) {
    let live = crate::game_state::GAME_STATE
        .read()
        .ok()
        .map(|g| g.current_block_height)
        .unwrap_or(0);
    if live > block_checkpoint {
        (live, now_ms)
    } else {
        (block_checkpoint, checkpoint_time_ms)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn height_moves_in_whole_blocks_from_the_last_one_seen() {
        // 26,400 ms at 5,280 ms a block is exactly 5 blocks past the checkpoint.
        assert_eq!(estimate_height(110, 0.0, 26_400.0), 115);
        assert_eq!(estimate_height(110, 5_000.0, 1_000.0), 110, "a clock set back never rewinds it");
    }

    /// The estimate must never run AHEAD of the chain: that would take a score
    /// the chain does not accept yet.
    #[test]
    fn the_estimate_does_not_overshoot_the_chain() {
        const REAL_BLOCK_MS: f64 = 1_500.0;
        for minutes in [1.0_f64, 10.0, 60.0, 360.0] {
            let elapsed = minutes * 60_000.0;
            assert!(estimate_height(0, 0.0, elapsed) <= (elapsed / REAL_BLOCK_MS).floor() as u64, "after {minutes} min");
        }
    }

    #[test]
    fn refresh_checkpoint_only_moves_forward() {
        let _head = crate::game_state::HEAD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        // Live height unavailable in tests (GAME_STATE is 0) → keep the anchor.
        let (cp, cpt) = refresh_checkpoint(500, 1000.0, 9999.0);
        assert_eq!((cp, cpt), (500, 1000.0));
    }

    #[test]
    fn the_default_start_is_something_a_laptop_can_clear() {
        let tries = 2f64.powi(crate::hasher::work::OPENING_BITS as i32);
        assert_eq!(DIFFICULTY_START, crate::hasher::work::difficulty(crate::hasher::work::OPENING_BITS));
        assert!(tries / 20_000_000.0 < 2.0 * 60.0, "{tries} tries");
    }
}
