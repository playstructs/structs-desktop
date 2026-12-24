//! How fast the chain runs, measured: the ONE block time the app uses.
//!
//! The block time is not a constant. It was 5.2 s until 2026-12-09 and has
//! been about 1.5 s since. Every module used to multiply by its own fixed
//! figure (5.28, 5.3, 5.76, 5.9, 6), so after the change every wait was said
//! about 3.4 times too long, and a rental entered in days was signed for that
//! many times too few blocks.
//!
//! * [`block_ms`] / [`block_secs`]: the pace NOW, for anything ahead of us.
//! * [`when`] / [`ms_since`]: the time of a block behind us, from dated marks,
//!   because blocks × today's pace is wrong across a change of pace.
//!
//! It is fed by the heads the app already receives ([`note`]); it reads
//! nothing from the network. The proof-age estimate does not use it, on
//! purpose: see `hasher::difficulty::SLOWEST_BLOCK_MS`.

use std::collections::VecDeque;
use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};

const FILENAME: &str = "chain_clock.json";
/// (height, ms): when the chain was at these blocks, from this app's record.
const KNOWN: [(u64, f64); 7] = [
    (3_929_016, 1_796_495_456_714.0),
    (3_982_878, 1_796_774_513_150.0),
    (3_998_588, 1_796_848_025_311.0),
    (4_006_468, 1_796_863_399_163.0),
    (4_068_690, 1_796_965_964_799.0),
    (4_510_374, 1_797_637_832_093.0),
    (4_778_822, 1_798_041_315_612.0),
];
/// The pace before the first mark (measured daily, 2026-07-30 on).
const BEFORE_MS: f64 = 5_200.0;
/// Slower or faster than this is a bad reading, not a pace.
const SANE_MS: std::ops::RangeInclusive<f64> = 400.0..=15_000.0;
/// The window a pace is measured over, and how far apart its readings are.
const WINDOW_MS: f64 = 60.0 * 60_000.0;
const STEP_MS: f64 = 30_000.0;
/// Watched for less than this is not measured yet.
const MIN_SPAN_MS: f64 = 3.0 * 60_000.0;
/// The pace said moves only for a change bigger than this, so a ticket's
/// preview and the act it signs count a day the same.
const STEADY: f64 = 0.01;
/// How far apart the dated marks are, and how many are kept (over a year).
const MARK_EVERY_MS: f64 = 6.0 * 3_600_000.0;
const MARKS_MAX: usize = 1_600;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Kept {
    #[serde(default)]
    block_ms: Option<f64>,
    #[serde(default)]
    marks: Vec<(u64, f64)>,
}

#[derive(Debug)]
struct Clock {
    /// Dated heights, oldest first, both rising.
    marks: Vec<(u64, f64)>,
    /// The last [`WINDOW_MS`] of heads, [`STEP_MS`] apart.
    recent: VecDeque<(u64, f64)>,
    /// The pace as it is said.
    said: Option<f64>,
}

fn pace_between(a: (u64, f64), b: (u64, f64)) -> Option<f64> {
    if b.0 <= a.0 || b.1 <= a.1 {
        return None;
    }
    Some((b.1 - a.1) / (b.0 - a.0) as f64)
}

impl Clock {
    fn new(kept: Kept) -> Self {
        let mut marks = KNOWN.to_vec();
        for m in kept.marks {
            if marks.last().is_some_and(|l| m.0 > l.0 && m.1 > l.1) {
                marks.push(m);
            }
        }
        Clock { marks, recent: VecDeque::new(), said: kept.block_ms.filter(|p| SANE_MS.contains(p)) }
    }

    fn kept(&self) -> Kept {
        Kept { block_ms: self.said, marks: self.marks.iter().filter(|m| m.0 > KNOWN[KNOWN.len() - 1].0).copied().collect() }
    }

    /// A head the app has just heard of. True when there is something to keep.
    fn note(&mut self, height: u64, now: f64) -> bool {
        if height == 0 || !now.is_finite() {
            return false;
        }
        // A chain that starts over has none of these dates.
        if self.marks.last().is_some_and(|m| height < m.0 / 2) {
            self.marks.clear();
            self.recent.clear();
            self.said = None;
        }
        if let Some(l) = self.recent.back() {
            // A clock set back makes every older reading a lie.
            if now < l.1 {
                self.recent.clear();
            } else if height <= l.0 || now - l.1 < STEP_MS {
                return false;
            }
        }
        self.recent.push_back((height, now));
        while self.recent.front().is_some_and(|f| now - f.1 > WINDOW_MS) {
            self.recent.pop_front();
        }
        let mut keep = false;
        if let Some(p) = self.measured() {
            if self.said.map_or(true, |s| (p - s).abs() / s > STEADY) {
                self.said = Some(p);
                keep = true;
            }
        }
        if self.marks.last().map_or(true, |m| height > m.0 && now - m.1 >= MARK_EVERY_MS) {
            self.marks.push((height, now));
            if self.marks.len() > MARKS_MAX {
                self.marks.remove(0);
            }
            keep = true;
        }
        keep
    }

    /// Time over blocks across the window, without the steps that are far from
    /// the usual one: a halted chain and a feed catching up are not its pace.
    fn measured(&self) -> Option<f64> {
        let (a, b) = (self.recent.front()?, self.recent.back()?);
        if b.1 - a.1 < MIN_SPAN_MS {
            return None;
        }
        let steps: Vec<(f64, f64, f64)> = self
            .recent
            .iter()
            .zip(self.recent.iter().skip(1))
            .filter_map(|(x, y)| Some((pace_between(*x, *y)?, y.1 - x.1, (y.0 - x.0) as f64)))
            .collect();
        let mut paces: Vec<f64> = steps.iter().map(|s| s.0).collect();
        paces.sort_by(f64::total_cmp);
        let usual = *paces.get(paces.len() / 2)?;
        let (ms, blocks) = steps.iter().filter(|s| s.0 < usual * 3.0 && s.0 > usual / 3.0).fold((0.0, 0.0), |t, s| (t.0 + s.1, t.1 + s.2));
        Some(ms / blocks).filter(|p| SANE_MS.contains(p))
    }

    /// The pace now: measured, else the last one measured, else the last two marks'.
    fn block_ms(&self) -> f64 {
        self.said
            .or_else(|| self.marks.iter().rev().zip(self.marks.iter().rev().skip(1)).next().and_then(|(b, a)| pace_between(*a, *b)))
            .filter(|p| SANE_MS.contains(p))
            .unwrap_or_else(|| pace_between(KNOWN[KNOWN.len() - 2], KNOWN[KNOWN.len() - 1]).unwrap_or(BEFORE_MS))
    }

    /// The pace at a moment: the two marks around it, else the pace now (or, before the record, the first one).
    fn pace_on(&self, ms: f64) -> f64 {
        let i = self.marks.partition_point(|m| m.1 <= ms);
        match (i, self.marks.first()) {
            (0, Some(f)) if f.0 == KNOWN[0].0 => BEFORE_MS,
            (0, _) => self.block_ms(),
            _ => self.marks.get(i).and_then(|b| pace_between(self.marks[i - 1], *b)).filter(|p| SANE_MS.contains(p)).unwrap_or_else(|| self.block_ms()),
        }
    }

    /// When the chain was, or will be, at `height`.
    fn when(&self, height: u64) -> Option<f64> {
        let mut last = *self.marks.last().or(self.recent.back())?;
        if let Some(r) = self.recent.back().filter(|r| r.0 > last.0) {
            if height >= last.0 && height < r.0 {
                return Some(last.1 + (height - last.0) as f64 * pace_between(last, *r)?);
            }
            last = *r;
        }
        if height >= last.0 {
            return Some(last.1 + (height - last.0) as f64 * self.block_ms());
        }
        let i = self.marks.partition_point(|m| m.0 <= height);
        if i == 0 {
            let first = self.marks.first()?;
            let pace = if first.0 == KNOWN[0].0 { BEFORE_MS } else { self.block_ms() };
            return Some(first.1 - (first.0 - height) as f64 * pace);
        }
        let (a, b) = (self.marks[i - 1], *self.marks.get(i)?);
        Some(a.1 + (height - a.0) as f64 * pace_between(a, b)?)
    }
}

static CLOCK: LazyLock<Mutex<Clock>> = LazyLock::new(|| Mutex::new(Clock::new(crate::mcp::config_store::load_config::<Kept>(FILENAME))));

fn with<R>(f: impl FnOnce(&mut Clock) -> R) -> R {
    f(&mut CLOCK.lock().unwrap_or_else(|e| e.into_inner()))
}

/// The chain's head, heard just now. Called wherever the head moves.
pub fn note(height: u64) {
    // The tests move the head to heights of their own; the pace is not theirs.
    if cfg!(test) {
        return;
    }
    let kept = with(|c| c.note(height, crate::hasher::types::now_millis()).then(|| c.kept()));
    if let Some(k) = kept {
        crate::mcp::config_store::save_config(FILENAME, &k);
    }
}

// ── The chain's own time ────────────────────────────────────────────────────

/// How far this computer's clock runs ahead of the chain's, from the last few
/// heads read. A head is always read late, never early, so the smallest is the
/// truest; one the node has already given says nothing new (a stuck node).
#[derive(Debug, Default)]
struct Ahead {
    height: u64,
    read: VecDeque<f64>,
}

const AHEAD_READS: usize = 15;

impl Ahead {
    fn note(&mut self, height: u64, block_ms: f64, now: f64) {
        let moved = self.height > 0 && height > self.height;
        self.height = height;
        if !moved || !(block_ms > 0.0) {
            return;
        }
        self.read.push_back(now - block_ms);
        if self.read.len() > AHEAD_READS {
            self.read.pop_front();
        }
    }
    fn ms(&self) -> f64 {
        self.read.iter().copied().reduce(f64::min).unwrap_or(0.0)
    }
}

static AHEAD: LazyLock<Mutex<Ahead>> = LazyLock::new(Default::default);

/// A head as the node gives it, with the time written in its header.
pub fn note_time(height: u64, block_ms: f64) {
    AHEAD.lock().unwrap_or_else(|e| e.into_inner()).note(height, block_ms, crate::hasher::types::now_millis());
}

/// Now, by the chain's clock: what decides which UTC day a daily step belongs
/// to. This computer's own until two heads have been read.
pub fn now_ms() -> f64 {
    crate::hasher::types::now_millis() - AHEAD.lock().unwrap_or_else(|e| e.into_inner()).ms()
}

/// Milliseconds a block takes, as the chain runs now.
pub fn block_ms() -> f64 {
    with(|c| c.block_ms())
}

/// Seconds a block takes, as the chain runs now.
pub fn block_secs() -> f64 {
    block_ms() / 1000.0
}

/// Seconds a block took when the chain was at `height`, for a recorded fight.
pub fn block_secs_at(height: u64) -> f64 {
    with(|c| c.when(height).zip(c.when(height + 1)).map(|(a, b)| b - a).filter(|p| SANE_MS.contains(p)).unwrap_or_else(|| c.block_ms())) / 1000.0
}

/// Milliseconds a block took at a moment behind us.
pub fn block_ms_on(ms: f64) -> f64 {
    with(|c| c.pace_on(ms))
}

/// Blocks in `secs` seconds, as the chain runs now.
pub fn blocks_in(secs: f64) -> f64 {
    secs / block_secs()
}

/// Blocks in a day, as the chain runs now.
pub fn blocks_per_day() -> f64 {
    blocks_in(86_400.0)
}

/// How long ago the chain was at `height`, when it is at `tip` now: read from
/// the dated marks, so a change of pace in between is counted.
pub fn ms_since(height: u64, tip: u64) -> f64 {
    if height >= tip {
        return 0.0;
    }
    with(|c| match (c.when(height), c.when(tip)) {
        (Some(a), Some(b)) if b > a => b - a,
        _ => (tip - height) as f64 * c.block_ms(),
    })
}

/// The pace, for the windows (`units.js` keeps it for every page).
#[tauri::command(async)]
pub fn mcp_chain_pace() -> serde_json::Value {
    serde_json::json!({ "block_ms": block_ms() })
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: f64 = 1_798_100_000_000.0;
    const H0: u64 = 4_800_000;

    #[test]
    fn the_chains_time_is_kept_apart_from_this_computers() {
        let mut a = Ahead::default();
        assert_eq!(a.ms(), 0.0, "nothing read: this computer's clock");
        // A clock ten minutes fast, heads read 2 s, 9 s and 3 s late.
        let fast = 600_000.0;
        a.note(H0, T0, T0 + fast + 2_000.0);
        assert_eq!(a.ms(), 0.0, "one head could be a stuck node's");
        a.note(H0 + 40, T0 + 60_000.0, T0 + 60_000.0 + fast + 9_000.0);
        a.note(H0 + 80, T0 + 120_000.0, T0 + 120_000.0 + fast + 3_000.0);
        assert_eq!(a.ms(), fast + 3_000.0, "the least late reading");
        // The node stops: the same head an hour on is not a clock an hour fast.
        a.note(H0 + 80, T0 + 120_000.0, T0 + 3_720_000.0 + fast);
        assert_eq!(a.ms(), fast + 3_000.0);
        // A slow clock reads as behind.
        let mut b = Ahead::default();
        b.note(H0, T0, T0 - 300_000.0);
        b.note(H0 + 1, T0 + 1_500.0, T0 + 1_500.0 - 300_000.0);
        assert_eq!(b.ms(), -300_000.0);
    }

    fn run(c: &mut Clock, from: (u64, f64), pace: f64, secs: f64) -> (u64, f64) {
        let mut at = from;
        while at.1 - from.1 < secs * 1000.0 {
            at = (at.0 + 1, at.1 + pace);
            c.note(at.0, at.1);
        }
        at
    }

    #[test]
    fn the_pace_is_what_the_heads_say() {
        let mut c = Clock::new(Kept::default());
        assert!((c.block_ms() - 1_503.0).abs() < 1.0, "unmeasured: the last pace on record, got {}", c.block_ms());
        run(&mut c, (H0, T0), 1_550.0, 60.0);
        assert_eq!(c.measured(), None, "a minute is not a measure");
        run(&mut c, (H0 + 100, T0 + 155_000.0), 1_550.0, 600.0);
        assert!((c.block_ms() - 1_550.0).abs() < 16.0, "got {}", c.block_ms());
    }

    #[test]
    fn a_new_pace_takes_over_within_the_window() {
        let mut c = Clock::new(Kept::default());
        let at = run(&mut c, (H0, T0), 1_550.0, 1_500.0);
        run(&mut c, at, 5_200.0, 3_700.0);
        assert!((c.block_ms() - 5_200.0).abs() < 60.0, "got {}", c.block_ms());
    }

    #[test]
    fn a_halt_and_a_catch_up_are_not_the_pace() {
        let mut c = Clock::new(Kept::default());
        let at = run(&mut c, (H0, T0), 1_500.0, 400.0);
        let at = run(&mut c, (at.0, at.1 + 300_000.0), 1_500.0, 200.0);
        run(&mut c, (at.0 + 900, at.1 + 1_000.0), 1_500.0, 200.0);
        assert!((c.block_ms() - 1_500.0).abs() < 20.0, "got {}", c.block_ms());
    }

    #[test]
    fn the_pace_said_does_not_flicker() {
        let mut c = Clock::new(Kept::default());
        let at = run(&mut c, (H0, T0), 1_500.0, 600.0);
        let said = c.block_ms();
        run(&mut c, at, 1_507.0, 3_700.0);
        assert_eq!(c.block_ms(), said, "half a percent is noise");
    }

    #[test]
    fn a_past_block_is_dated_by_the_pace_of_its_day() {
        let c = Clock::new(Kept::default());
        // 20,000 blocks before the change were 29 hours, not 8.
        let hours = (c.when(3_970_000).unwrap() - c.when(3_950_000).unwrap()) / 3_600_000.0;
        assert!((hours - 28.8).abs() < 0.3, "got {hours}");
        let hours = (c.when(4_600_000).unwrap() - c.when(4_580_000).unwrap()) / 3_600_000.0;
        assert!((hours - 8.35).abs() < 0.2, "got {hours}");
        assert!(c.when(3_000_000).unwrap() < c.when(3_929_016).unwrap());
        let mut last = 0.0;
        for h in (3_900_000..4_900_000).step_by(5_000) {
            let t = c.when(h).unwrap();
            assert!(t > last, "time runs one way at {h}");
            last = t;
        }
    }

    #[test]
    fn what_is_kept_comes_back_and_a_new_chain_forgets() {
        let mut c = Clock::new(Kept::default());
        run(&mut c, (H0, T0), 1_550.0, 600.0);
        let mut back = Clock::new(c.kept());
        assert_eq!(back.block_ms(), c.block_ms());
        assert_eq!(back.marks, c.marks);
        back.note(12, T0 + 700_000.0);
        assert_eq!(back.marks, vec![(12, T0 + 700_000.0)]);
        assert!(Clock::new(Kept { block_ms: Some(9e9), marks: vec![(5, 1.0)] }).block_ms() < 2_000.0, "nonsense on disk is not a pace");
    }

    #[test]
    fn a_past_day_has_its_own_pace() {
        let c = Clock::new(Kept::default());
        assert!((c.pace_on(1_796_600_000_000.0) - 5_180.0).abs() < 30.0, "8 December");
        assert!((c.pace_on(1_797_300_000_000.0) - 1_521.0).abs() < 30.0, "15 December");
        assert_eq!(c.pace_on(1_700_000_000_000.0), BEFORE_MS);
        assert_eq!(c.pace_on(9e15), c.block_ms());
    }

    #[test]
    fn a_day_is_a_day() {
        assert!((blocks_per_day() * block_secs() - 86_400.0).abs() < 1e-6);
        assert_eq!(ms_since(10, 10), 0.0);
        assert!((block_secs_at(3_960_000) - 5.18).abs() < 0.05 && (block_secs_at(4_600_000) - 1.5).abs() < 0.05);
        assert!((ms_since(4_700_000, 4_778_822) / 3_600_000.0 - 32.9).abs() < 0.2);
    }
}
