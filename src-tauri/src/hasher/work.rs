//! Proof of work as structsd v0.24.0 states it — the rules every engine, loop
//! and display in this app prices work by.
//!
//! 1. **The preimage** is 40 bytes: a 32-byte challenge the CHAIN issues, then
//!    the nonce as a big-endian u64. The object, its owner, the opening block
//!    and its header hash are inside the challenge, so the client hashes none
//!    of them itself.
//! 2. **The bar.** The first eight digest bytes, big-endian, are the proof's
//!    score. It must be no greater than `MaxU64 / work`. Low is good, and a
//!    good score stays good: neither height, range nor shield is hashed.
//! 3. **Builds and raids** get easier with age: `256 − max{k ≤ 252 : range^k ≤
//!    age^252}` leading bits, 4 once `age ≥ range`. While that is more than
//!    [`OPENING_BITS`] the chain refuses every proof, so a score at
//!    [`OPENING_LIMIT`] or below is as good as one can ever need to be.
//! 4. **Mining and refining** are flat: every daily step costs
//!    [`PRODUCTION_WORK`] hashes. Scarcity is the daily window, not the proof.
//!
//! The challenge is read from the chain (see [`super::job`]), never derived:
//! it binds a block header and an attempt number a client cannot know alone.
//!
//! Pinned to the vectors structsd fixes in `production_work_test.go` and
//! `timed_work_test.go`, by way of the webapp's `tools/proto/work.test.js`.

use sha2::{Digest, Sha256};

/// Little-endian u64 limbs × u64. `age^252` runs to 16,128 bits, and this is
/// the only big-number arithmetic the curve needs.
fn mul_small(n: &[u64], m: u64) -> Vec<u64> {
    let mut out = Vec::with_capacity(n.len() + 1);
    let mut carry: u128 = 0;
    for &limb in n {
        let p = limb as u128 * m as u128 + carry;
        out.push(p as u64);
        carry = p >> 64;
    }
    if carry > 0 {
        out.push(carry as u64);
    }
    out
}

fn cmp_limbs(a: &[u64], b: &[u64]) -> std::cmp::Ordering {
    let trim = |x: &[u64]| x.iter().rposition(|&l| l != 0).map_or(0, |i| i + 1);
    let (la, lb) = (trim(a), trim(b));
    la.cmp(&lb).then_with(|| a[..la].iter().rev().cmp(b[..lb].iter().rev()))
}

/// `types.OpeningBits`. A build or raid proof needing more bits than this is
/// refused rather than merely hard, so grinding one is wasted work.
pub const OPENING_BITS: u32 = 31;

/// The score limit at the opening gate. Limits only rise with age, so a proof
/// at or under this passes at the first legal height and at every one after,
/// whatever the shield does.
pub const OPENING_LIMIT: u64 = u64::MAX / (1 << OPENING_BITS);

/// Bits required once a build or raid is at least as old as its range —
/// the floor the curve lands on, not a special case of it.
pub const FLOOR_BITS: u32 = 4;

/// Bits reported when a job cannot be priced at all: no opening, no age, or a
/// range below 2. The chain says 256 and zero work; nothing can satisfy it.
pub const UNPRICEABLE_BITS: u32 = 256;

/// `types.PlanetaryShieldBase` — below this a planet cannot be raided at all.
pub const PLANETARY_SHIELD_BASE: u64 = 25;

/// `types.RaidBonusPercent`. Only the first 200 points above the base are
/// discounted; the base and anything past the band count in full.
const RAID_BONUS_PERCENT: u64 = 75;
const RAID_BONUS_BAND: u64 = 200;

/// `types.ProductionWork` — every mine and refine step, flat.
pub const PRODUCTION_WORK: u64 = 600_000_000;

/// `types.ProductionVersion` / `types.ProofVersion`.
pub const PROOF_VERSION: u32 = 1;

/// Steps per ore and per refine under the default rules. Read the live figures
/// from `/structs/production/window`; these are only what genesis sets.
pub const DEFAULT_MINE_STEPS: u32 = 3;
pub const DEFAULT_REFINE_STEPS: u32 = 6;

/// Seconds in a production window: one UTC day, so the index is
/// `unix_seconds / WINDOW_SECONDS` and rolls at midnight UTC.
pub const DEFAULT_WINDOW_SECONDS: u64 = 86_400;

/// The highest score that still passes for `work`, or 0 when nothing does.
///
/// `work` is the expected number of hashes, so the pass rate is `1 / work`.
pub fn score_limit(work: u64) -> u64 {
    if work == 0 {
        0
    } else {
        u64::MAX / work
    }
}

/// `base^exponent` as little-endian u64 limbs.
fn pow_limbs(base: u64, exponent: u32) -> Vec<u64> {
    (0..exponent).fold(vec![1u64], |n, _| mul_small(&n, base))
}

/// `types.TimedTarget`'s bit count: 256 less the largest `k ≤ 252` with
/// `range^k ≤ age^252`.
///
/// Returns [`UNPRICEABLE_BITS`] where the chain refuses to price the job, and
/// [`FLOOR_BITS`] once the job is at least as old as its range.
pub fn required_bits(age: u64, range: u64) -> u32 {
    if age < 2 || range < 2 {
        return UNPRICEABLE_BITS;
    }
    if age >= range {
        return FLOOR_BITS;
    }
    let ceiling = pow_limbs(age, 252);
    let (mut low, mut high) = (0u32, 252u32);
    while low + 1 < high {
        let middle = (low + high) / 2;
        if cmp_limbs(&pow_limbs(range, middle), &ceiling) != std::cmp::Ordering::Greater {
            low = middle;
        } else {
            high = middle;
        }
    }
    256 - low
}

/// What a job costs at `height`. `work` and `limit` are zero while the opening
/// gate is shut, which is the chain's way of saying "not yet", not "never".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Target {
    pub bits: u32,
    pub work: u64,
    pub limit: u64,
}

impl Target {
    /// Whether a proof may be submitted at all. The chain answers `waiting`
    /// rather than `eligible` while this is false.
    pub fn open(&self) -> bool {
        self.work != 0
    }
}

/// Price a build or raid job: `start` is its opening height, `range` its
/// difficulty range (a build type's `buildDifficulty`, or [`raid_range`]).
pub fn timed_target(start: u64, range: u64, height: u64) -> Target {
    let bits = if start == 0 || height < start {
        UNPRICEABLE_BITS
    } else {
        required_bits(height - start, range)
    };
    // 1 << bits only exists below 64, and the gate is far below it.
    let work = if bits <= OPENING_BITS { 1u64 << bits } else { 0 };
    Target { bits, work, limit: score_limit(work) }
}

/// `types.FirstLegalHeight` — the first height whose target is inside the
/// opening gate. 0 when the job can never open.
pub fn first_legal_height(start: u64, range: u64) -> u64 {
    if start == 0 || range < 2 {
        return 0;
    }
    let threshold = pow_limbs(range, 256 - OPENING_BITS);
    let (mut low, mut high) = (1u64, range);
    while low + 1 < high {
        let middle = low + (high - low) / 2;
        if cmp_limbs(&pow_limbs(middle, 252), &threshold) != std::cmp::Ordering::Less {
            high = middle;
        } else {
            low = middle;
        }
    }
    if high > u64::MAX - start {
        0
    } else {
        start + high
    }
}

/// `types.RaidRange` — what a DISPLAYED planetary shield is worth to a raid.
///
/// The shield itself is unchanged; this is only the range the raid proof is
/// priced against. 0 means no raid job can open.
pub fn raid_range(displayed: u64) -> u64 {
    if displayed < PLANETARY_SHIELD_BASE {
        return 0;
    }
    let band = (displayed - PLANETARY_SHIELD_BASE).min(RAID_BONUS_BAND);
    displayed - band + band * RAID_BONUS_PERCENT / 100
}

/// The 40-byte preimage: the challenge, then the nonce big-endian.
pub fn work_input(challenge: &[u8; 32], nonce: u64) -> [u8; 40] {
    let mut input = [0u8; 40];
    input[..32].copy_from_slice(challenge);
    input[32..].copy_from_slice(&nonce.to_be_bytes());
    input
}

/// `types.WorkDigest`.
pub fn work_digest(challenge: &[u8; 32], nonce: u64) -> [u8; 32] {
    Sha256::digest(work_input(challenge, nonce)).into()
}

/// The score a digest carries: its first eight bytes, big-endian.
pub fn proof_score(digest: &[u8; 32]) -> u64 {
    u64::from_be_bytes(digest[..8].try_into().expect("a digest has 32 bytes"))
}

/// `types.ScoreMeetsWork`.
pub fn score_meets_work(score: u64, work: u64) -> bool {
    work != 0 && score <= score_limit(work)
}

/// Leading zero bits a score limit asks for — the chain's `requiredBits`.
pub fn limit_bits(limit: u64) -> u32 {
    if limit == 0 {
        UNPRICEABLE_BITS
    } else {
        limit.leading_zeros()
    }
}

/// The chain's `difficulty` for a bit count (`hashSuccessEvent`): COMPLETE
/// leading hex zeros, so 28..=31 bits all read 7. Every threshold and figure
/// this app shows as a difficulty is in these units; prices are never
/// computed from them.
pub fn difficulty(bits: u32) -> u64 {
    (bits / 4) as u64
}

/// The most bits a job may still ask for while it reads as `difficulty`.
pub fn bits_at_difficulty(difficulty: u64) -> u32 {
    (difficulty.min(63) as u32) * 4 + 3
}

/// The smallest age at which a job of `range` asks for at most `bits` — the
/// inverse of [`required_bits`], by search over the integer rule itself.
/// `None` when no age gets there.
pub fn age_for_bits(range: u64, bits: u32) -> Option<u64> {
    if range < 2 || bits < FLOOR_BITS {
        return None;
    }
    let (mut low, mut high) = (2u64, range);
    while low < high {
        let middle = low + (high - low) / 2;
        if required_bits(middle, range) <= bits {
            high = middle;
        } else {
            low = middle + 1;
        }
    }
    Some(low)
}

/// The ages at which a job of `range` first asks for 31, 30, … 4 bits. Kept
/// per range: there are only as many as there are shields and build types.
pub fn bit_ages(range: u64) -> std::sync::Arc<Vec<(u32, u64)>> {
    static KEPT: std::sync::LazyLock<dashmap::DashMap<u64, std::sync::Arc<Vec<(u32, u64)>>>> = std::sync::LazyLock::new(dashmap::DashMap::new);
    if let Some(v) = KEPT.get(&range) {
        return v.clone();
    }
    let ages = std::sync::Arc::new((FLOOR_BITS..=OPENING_BITS).rev().filter_map(|b| Some((b, age_for_bits(range, b)?))).collect::<Vec<_>>());
    KEPT.insert(range, ages.clone());
    ages
}

/// The heights by which a build's or raid's proof has landed with each chance
/// in `qs` (0..1, ascending), hashing `per_block` a block from height `from`.
/// Before the opening gate a proof is looked for at the gate's own price and
/// waits for it to open. `None` for a job that can never open, or one too slow
/// to be worth a figure. Pure.
pub fn landing_heights(range: u64, start: u64, from: u64, per_block: f64, qs: &[f64]) -> Vec<Option<u64>> {
    let ages = bit_ages(range);
    let (Some(&(_, open)), true) = (ages.first(), start > 0 && per_block > 0.0 && per_block.is_finite()) else { return vec![None; qs.len()] };
    let from = from.max(start + 1);
    // (bits, first height past this stretch)
    let stretches: Vec<(u32, u64)> = std::iter::once((OPENING_BITS, start + open))
        .chain(ages.iter().enumerate().map(|(i, (b, _))| (*b, ages.get(i + 1).map_or(u64::MAX, |(_, a)| start + a))))
        .collect();
    qs.iter()
        .map(|q| {
            let mut need = -(1.0 - q.clamp(0.0, 0.999_999)).ln();
            let mut at = from;
            for (bits, end) in &stretches {
                if *end <= at {
                    continue;
                }
                let each = per_block / (1u64 << bits) as f64;
                let blocks = (need / each).ceil().max(1.0);
                if blocks <= (end - at) as f64 {
                    return (blocks < 10_000_000.0).then(|| (at + blocks as u64 - 1).max(start + open));
                }
                need -= each * (end - at) as f64;
                at = *end;
            }
            None
        })
        .collect()
}

/// A 64-character lowercase hex challenge as the chain serves it.
pub fn parse_challenge(hex: &str) -> Result<[u8; 32], String> {
    if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err(format!("a work challenge is 64 lowercase hex characters, got {:?}", hex));
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

/// Lowercase hex, as `proof` is submitted.
pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// Whether a nonce is spelled the way `CheckWorkProof` demands: decimal, 1–20
/// digits, no leading zero. A nonce the chain cannot parse is a refusal, not a
/// weak proof.
pub fn canonical_nonce(nonce: &str) -> bool {
    !nonce.is_empty()
        && nonce.len() <= 20
        && nonce.bytes().all(|b| b.is_ascii_digit())
        && (nonce.len() == 1 || !nonce.starts_with('0'))
        && nonce.parse::<u64>().is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The vectors structsd v0.24.0 (0cc3a0b9) fixes in its own tests, as the
    /// webapp carries them in tools/proto/work.test.js.
    const EXTRACT: &str = "879ca5f58008ccc782e6622f45e9209601d09c65c20319b021a678460c77f005";
    const RAID: &str = "de356aaeba5a939d6c166370a32bd22d8fe14e87ad821f71e896947eb0f7e2c4";

    #[test]
    fn consensus_vectors_reproduce_exactly() {
        for (challenge, nonce, proof) in [
            (EXTRACT, 24258u64, "0000b42cf43edec03a788ba0f7dab46f73d3a14b4107846174d05e8f12eff837"),
            (
                "9524bace7104fc9bf3f80c50b81f41e014837d98c958b8696fd8f353222614ad",
                7933,
                "0000d7da858bf518f33db1a8b2d464db65618514685baa1a44d806790aafd5f4",
            ),
            // The high word of the nonce carries: MaxU64 must not be truncated.
            (RAID, u64::MAX, "00036ceb6027a97bc2faa166675044372caa5634c0ce5b4df7664af84ae03e70"),
        ] {
            let c = parse_challenge(challenge).unwrap();
            assert_eq!(to_hex(&work_digest(&c, nonce)), proof, "{challenge} @ {nonce}");
        }
    }

    #[test]
    fn the_preimage_is_forty_bytes_of_challenge_then_big_endian_nonce() {
        let c = parse_challenge(EXTRACT).unwrap();
        let input = work_input(&c, 1);
        assert_eq!(&input[..32], &c[..]);
        assert_eq!(&input[32..], &[0, 0, 0, 0, 0, 0, 0, 1]);
    }

    #[test]
    fn score_limits_match_the_chain() {
        // The live production bar: /structs/production/window reports this
        // limit and requiredBits 29 for work 600,000,000.
        assert_eq!(score_limit(PRODUCTION_WORK), 30_744_573_456);
        assert_eq!(score_limit(PRODUCTION_WORK).leading_zeros(), 29);
        assert_eq!(score_limit(1u64 << 31), 8_589_934_591);
        assert_eq!(score_limit(0), 0);
    }

    #[test]
    fn a_vector_passes_the_bar_it_was_cut_for() {
        let c = parse_challenge(EXTRACT).unwrap();
        let digest = work_digest(&c, 24258);
        assert!(score_meets_work(proof_score(&digest), 65_536), "score {} over limit {}", proof_score(&digest), score_limit(65_536));
        // …and the same proof is nowhere near the flat production bar.
        assert!(!score_meets_work(proof_score(&digest), PRODUCTION_WORK));
    }

    #[test]
    fn work_is_zero_where_the_chain_cannot_price_the_job() {
        for (start, height, range) in
            [(0u64, 100u64, 25u64), (100, 99, 25), (1, 1, 25), (1, 2, 25), (1, 500, 1), (1, 500, 0)]
        {
            let t = timed_target(start, range, height);
            assert_eq!(t.work, 0, "start {start} height {height} range {range}");
            assert!(!t.open());
        }
    }

    #[test]
    fn the_curve_walks_one_bit_a_block_through_the_gate() {
        // structsd's own table: a 160-block build at ages 94..102.
        for (i, age) in [93u64, 95, 97, 99, 101].into_iter().enumerate() {
            let t = timed_target(1, 160, age + 1);
            let want = 31 - i as u32;
            assert_eq!((t.bits, t.work), (want, 1u64 << want), "age {age}");
        }
    }

    #[test]
    fn raid_range_discounts_only_the_first_two_hundred_points() {
        for (displayed, want) in [
            (0u64, 0u64),
            (24, 0),
            (PLANETARY_SHIELD_BASE, 25),
            (26, 25),
            (29, 28),
            (212, 165),
            (224, 174),
            (225, 175),
            (226, 176),
            (275, 225),
            (u64::MAX, u64::MAX - 50),
        ] {
            assert_eq!(raid_range(displayed), want, "shield {displayed}");
        }
    }

    #[test]
    fn first_legal_height_matches_the_chain() {
        assert_eq!(first_legal_height(6, 160), 99);
        assert_eq!(first_legal_height(1, raid_range(212)), 97);
        assert_eq!(first_legal_height(1, raid_range(225)), 102);
        // start + hi would overflow, so the job can never open.
        assert_eq!(first_legal_height(u64::MAX, 160), 0);
        assert_eq!(first_legal_height(0, 160), 0);
        assert_eq!(first_legal_height(100, 1), 0);
    }

    /// Every live build range, against an independent reference, at both edges
    /// of the opening gate — the webapp runs the same sweep.
    #[test]
    fn the_gate_opens_exactly_where_an_independent_reference_says() {
        for range in [10u64, 160, 200, 215, 220, 250, 305, 450, 455, 460, 515, 600, 700, 720, 765, 1440, 2880, 3600, 5000]
        {
            let open = first_legal_height(100, range);
            assert_ne!(open, 0, "range {range} never opens");
            for height in [open - 1, open, 100 + range - 1, 100 + range] {
                let ceiling = pow_limbs(height - 100, 252);
                let (mut power, mut want) = (vec![1u64], 256u32);
                while want > FLOOR_BITS {
                    power = mul_small(&power, range);
                    if cmp_limbs(&power, &ceiling) == std::cmp::Ordering::Greater {
                        break;
                    }
                    want -= 1;
                }
                let t = timed_target(100, range, height);
                assert_eq!(t.bits, want, "range {range} @ height {height}");
                assert_eq!(t.open(), height >= open, "range {range} @ height {height}");
            }
        }
    }

    #[test]
    fn a_nonce_the_chain_cannot_parse_is_refused_here_too() {
        for good in ["0", "1", "24258", "18446744073709551615"] {
            assert!(canonical_nonce(good), "{good}");
        }
        for bad in ["", "01", "1e3", "-1", "18446744073709551616", "000000000000000000000", "1 "] {
            assert!(!canonical_nonce(bad), "{bad}");
        }
    }

    #[test]
    fn a_challenge_must_be_sixty_four_lowercase_hex_characters() {
        assert!(parse_challenge(EXTRACT).is_ok());
        for bad in ["00", &EXTRACT.to_uppercase(), &EXTRACT[..63], &format!("{EXTRACT}0")] {
            assert!(parse_challenge(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_score_good_at_the_gate_is_good_for_ever_after() {
        assert_eq!(OPENING_LIMIT, 8_589_934_591);
        for range in [25u64, 160, 175, 5_000] {
            let open = first_legal_height(100, range);
            let mut last = 0;
            for h in (open..=100 + range + 5).step_by(1.max(range as usize / 40)) {
                let limit = timed_target(100, range, h).limit;
                assert!(limit >= OPENING_LIMIT && limit >= last, "range {range} @ {h}");
                last = limit;
            }
        }
    }

    #[test]
    fn the_age_for_a_bit_count_is_the_exact_inverse_of_the_curve() {
        for range in [10u64, 160, 175, 700, 5_000] {
            for bits in [FLOOR_BITS, 5, 16, 19, 28, OPENING_BITS] {
                let age = age_for_bits(range, bits).unwrap();
                assert!(required_bits(age, range) <= bits, "range {range} bits {bits}");
                assert!(age == 2 || required_bits(age - 1, range) > bits, "range {range} bits {bits} age {age}");
            }
            assert_eq!(100 + age_for_bits(range, OPENING_BITS).unwrap(), first_legal_height(100, range), "the gate, range {range}");
        }
        assert_eq!(age_for_bits(160, 3), None, "nothing asks for fewer than four bits");
        assert_eq!(age_for_bits(1, 31), None);
    }

    #[test]
    fn difficulty_reads_as_the_chain_reports_it() {
        assert_eq!(difficulty(31), 7, "the opening gate reports 7, not 8");
        assert_eq!(difficulty(limit_bits(score_limit(PRODUCTION_WORK))), 7);
        assert_eq!(difficulty(FLOOR_BITS), 1);
        for d in 1..=7 {
            assert_eq!(difficulty(bits_at_difficulty(d)), d);
            assert_eq!(difficulty(bits_at_difficulty(d) + 1), d + 1);
        }
    }

    #[test]
    fn a_proof_lands_no_earlier_than_the_gate_and_by_the_price_of_each_block() {
        let (range, start) = (165, 1_000);
        let open = first_legal_height(start, range);
        // A fast engine has it before the gate, and waits for it.
        assert_eq!(landing_heights(range, start, start + 1, 1.0e12, &[0.05, 0.95]), vec![Some(open), Some(open)]);
        // The same sum, block by block.
        let per = 5.0e7;
        let mut miss = 1.0f64;
        let mut by_hand = vec![];
        for h in start + 1.. {
            miss *= (-per / 2f64.powi(required_bits(h - start, range).min(OPENING_BITS) as i32)).exp();
            while by_hand.len() < 3 && 1.0 - miss >= [0.05, 0.5, 0.95][by_hand.len()] {
                by_hand.push(Some(h.max(open)));
            }
            if by_hand.len() == 3 {
                break;
            }
        }
        assert_eq!(landing_heights(range, start, start + 1, per, &[0.05, 0.5, 0.95]), by_hand);
        assert_eq!(landing_heights(0, start, start + 1, per, &[0.5]), vec![None], "a shield under the base opens no raid");
    }
}
