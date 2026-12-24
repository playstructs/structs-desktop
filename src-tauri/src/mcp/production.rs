//! Daily mining and refining: where each player stands, and what to do next.
//!
//! Since structsd v0.24.0 a player has one mine slot and one refine slot. Each
//! UTC day either can earn ONE step: switch the rig on, prove 600 million
//! hashes, and it switches itself off again until midnight. The third mine
//! step in a row takes one ore from the planet; the sixth refine step in a row
//! turns one stored ore into one Alpha. Miss a day and the run starts over.
//!
//! So the scarce things are days and hashes, not time on a clock:
//!
//! * a run in progress is worth protecting — a missed day costs every step so
//!   far — and goes before a fresh one;
//! * one player refines half of what it mines, so refining goes before mining,
//!   and a refiner that already holds a few days' ore need not mine more;
//! * each open step holds a rig's power, so a player runs one rig at a time.
//!
//! The chain is read once per player and then followed: our own completions
//! say what happened, and midnight is arithmetic ([`on_day`]).

use std::sync::LazyLock;

use dashmap::DashMap;
use serde::{Deserialize, Serialize};

use crate::hasher::job::{self, Job, Slot, Window};
use crate::chain_clock::now_ms;
use crate::hasher::work;
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::types::TaskType;

// ── The clock ───────────────────────────────────────────────────────────────

/// The chain's production day: UTC days since 1970 under the live rules, by the
/// chain's own clock, which a computer's may be minutes away from.
pub fn today() -> u64 {
    (now_ms() / 1000.0) as u64 / work::DEFAULT_WINDOW_SECONDS
}

/// Seconds until the daily reset.
pub fn secs_left() -> f64 {
    ((today() + 1) * work::DEFAULT_WINDOW_SECONDS) as f64 - now_ms() / 1000.0
}

/// About the first block of today, from the chain's measured pace. `None`
/// before a head has been seen.
pub fn day_start_height() -> Option<u64> {
    let tip = crate::game_state::GAME_STATE.read().ok()?.current_block_height;
    if tip == 0 {
        return None;
    }
    let since = now_ms() - (today() * work::DEFAULT_WINDOW_SECONDS) as f64 * 1000.0;
    // `ms_since` falls as height rises, so the first block of the day is the
    // lowest one no older than midnight. A day is under 200,000 blocks at any
    // pace the chain has run at.
    let (mut lo, mut hi) = (tip.saturating_sub(200_000), tip);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        if crate::chain_clock::ms_since(mid, tip) <= since {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    Some(lo)
}

// ── The book ────────────────────────────────────────────────────────────────

/// One slot, as far as planning needs it. The job itself is not kept: its
/// challenge is read when it is about to be hashed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Standing {
    /// The rig the run belongs to; empty until one has been switched on.
    pub rig: String,
    /// Steps done in the run.
    pub progress: u32,
    pub required: u32,
    pub solved_day: Option<u64>,
    /// A step is open now: the rig is on and unproven.
    pub open: bool,
    /// What the chain says is in the way of switching the rig on, or empty.
    pub blocker: String,
}

impl Standing {
    fn from_slot(s: &Slot) -> Self {
        Standing {
            rig: s.struct_id.clone(),
            progress: s.progress,
            required: s.required,
            solved_day: s.solved_day,
            open: s.job.is_some(),
            blocker: s.activation_blocker.clone(),
        }
    }

    pub fn done_on(&self, day: u64) -> bool {
        self.solved_day == Some(day)
    }

    /// The same slot as it reads on `day`, when it was last read on `read_day`.
    /// Nothing carries over midnight but the run, and that only by one day.
    pub fn on_day(&self, read_day: u64, day: u64) -> Self {
        if day <= read_day {
            return self.clone();
        }
        let alive = self.solved_day.is_some_and(|d| day - d <= 1);
        Standing { progress: if alive { self.progress } else { 0 }, open: false, blocker: String::new(), ..self.clone() }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Page {
    /// The day it was read or last changed.
    pub day: u64,
    pub mine: Standing,
    pub refine: Standing,
}

impl Page {
    pub fn of(&self, kind: TaskType) -> &Standing {
        if kind == TaskType::Refine { &self.refine } else { &self.mine }
    }
    fn of_mut(&mut self, kind: TaskType) -> &mut Standing {
        if kind == TaskType::Refine { &mut self.refine } else { &mut self.mine }
    }
    /// As it reads on `day`.
    pub fn on_day(&self, day: u64) -> Page {
        Page { day: day.max(self.day), mine: self.mine.on_day(self.day, day), refine: self.refine.on_day(self.day, day) }
    }
}

const CACHE: &str = "production_book";

static BOOK: LazyLock<DashMap<String, Page>> = LazyLock::new(|| {
    // Tests write their own pages.
    let kept: std::collections::HashMap<String, Page> = if cfg!(test) { Default::default() } else { crate::mcp::cache_store::load(CACHE).unwrap_or_default() };
    kept.into_iter().collect()
});

/// Keep the book across restarts: re-reading a fleet costs a request a player.
pub fn save() {
    let all: std::collections::HashMap<String, Page> = BOOK.iter().map(|e| (e.key().clone(), e.value().clone())).collect();
    crate::mcp::cache_store::save_in_background(CACHE, all);
}

/// Where `player` stands today. `None` = never read.
pub fn page(player: &str) -> Option<Page> {
    BOOK.get(player).map(|p| p.on_day(today()))
}

/// Forget a player: the next plan reads the chain again. Called when the chain
/// contradicts the book, and when a planet is left behind.
pub fn forget(player: &str) {
    BOOK.remove(player);
}

pub fn note_read(player: &str, w: &Window, mine: &Slot, refine: &Slot) {
    turn();
    BOOK.insert(player.to_string(), Page { day: w.day, mine: Standing::from_slot(mine), refine: Standing::from_slot(refine) });
}

/// Read `player`'s two slots from the chain.
pub async fn read(client: &CosmosClient, player: &str) -> Result<Page, String> {
    let (w, mine, refine) = job::read_player_production(client, player).await?;
    note_read(player, &w, &mine, &refine);
    page(player).ok_or_else(|| "the book lost a page".into())
}

fn change(player: &str, kind: TaskType, f: impl FnOnce(&mut Standing, u64)) {
    turn();
    let day = today();
    if let Some(mut p) = BOOK.get_mut(player) {
        *p = p.on_day(day);
        f(p.of_mut(kind), day);
    }
}

/// A rig of ours was switched on for today's step.
pub fn note_opened(player: &str, kind: TaskType, rig: &str) {
    change(player, kind, |s, _| {
        if s.rig != rig {
            // Another rig's run is not this one's.
            s.progress = 0;
        }
        s.rig = rig.to_string();
        s.open = true;
    });
}

/// A step of ours was credited. Answers whether it paid out.
pub fn note_credited(player: &str, kind: TaskType) -> bool {
    let mut paid = false;
    change(player, kind, |s, day| {
        s.progress += 1;
        paid = s.required > 0 && s.progress >= s.required;
        if paid {
            s.progress = 0;
        }
        s.solved_day = Some(day);
        s.open = false;
    });
    paid
}

/// Today's step for the mirror: `(step to earn, steps in a run, done today)`.
pub fn step_of(player: &str, kind: TaskType) -> Option<crate::mirror::world::DailyStep> {
    let s = page(player)?.of(kind).clone();
    Some(crate::mirror::world::DailyStep { step: s.progress + 1, required: s.required.max(1), done_today: s.done_on(today()) })
}

// ── The plan ────────────────────────────────────────────────────────────────

/// What the snapshot says about a player's two rigs and the ore they work on.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rigs {
    pub miner: Option<String>,
    pub refinery: Option<String>,
    /// Ore left in the planet; `None` = not known.
    pub buried: Option<u64>,
    pub stored: Option<u64>,
    /// A visiting fleet is at the planet: the chain takes no proof.
    pub raided: bool,
    /// This player turns its ore into Alpha (a bait's pile is the lure).
    pub refines: bool,
    pub power: Power,
}

/// Whether a player has the power for a rig.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Power {
    /// Enough, or not known: the chain decides.
    #[default]
    Fine,
    /// Online, with less to spare than a rig draws.
    Short,
    /// Drawing more than it has: it can do nothing at all.
    Dark,
}

impl Rigs {
    fn of(&self, kind: TaskType) -> &Option<String> {
        if kind == TaskType::Refine { &self.refinery } else { &self.miner }
    }
}

/// What one player can do for today.
#[derive(Clone, Debug, PartialEq)]
pub enum Next {
    /// A step is open: hash it.
    Prove { kind: TaskType, rig: String },
    /// Switch this rig on for today's step.
    SwitchOn { kind: TaskType, rig: String },
    /// Nothing more today, and why each kind has nothing.
    Rest { mine: &'static str, refine: &'static str },
}

/// How many days' ore a refiner keeps in hand before it stops mining more. One
/// ore is six days of refining, so two is most of a fortnight, and every ore in
/// the pile is one a raider can take.
pub const DEFAULT_ORE_BUFFER: u64 = 2;

/// One player's next act today. Refining first, then mining; one rig at a time.
/// Pure.
pub fn next(page: &Page, rigs: &Rigs, ore_buffer: u64) -> Next {
    let mut why = [""; 2];
    // A rig already on is finished before another is switched on.
    for kind in [TaskType::Refine, TaskType::Mine] {
        let s = page.of(kind);
        if s.open && !s.rig.is_empty() {
            return Next::Prove { kind, rig: s.rig.clone() };
        }
    }
    for (i, kind) in [TaskType::Refine, TaskType::Mine].into_iter().enumerate() {
        match (held_back(page, rigs, ore_buffer, kind), rigs.of(kind)) {
            (None, Some(rig)) => return Next::SwitchOn { kind, rig: rig.clone() },
            (w, _) => why[i] = w.unwrap_or("no_rig"),
        }
    }
    Next::Rest { refine: why[0], mine: why[1] }
}

/// Why today's step of `kind` cannot be begun; `None` = it can. Pure.
fn held_back(page: &Page, rigs: &Rigs, ore_buffer: u64, kind: TaskType) -> Option<&'static str> {
    let s = page.of(kind);
    let ore = if kind == TaskType::Refine { rigs.stored } else { rigs.buried };
    Some(match rigs.of(kind) {
        _ if s.done_on(page.day) => "done",
        _ if kind == TaskType::Refine && !rigs.refines => "not_wanted",
        None => "no_rig",
        Some(_) if ore == Some(0) => "no_ore",
        Some(_) if ore.is_none() => "ore_unknown",
        // A proof cannot be sent while a visitor stays. A run worth keeping
        // is started anyway: the raid may be over before midnight.
        Some(_) if rigs.raided && s.progress == 0 => "under_raid",
        // Mining on past what refining can use only fattens the pile. A run
        // already begun is finished: stopping would waste its steps.
        Some(_) if kind == TaskType::Mine && rigs.refines && rigs.refinery.is_some() && s.progress == 0 && rigs.stored.is_some_and(|o| o >= ore_buffer) => "enough_ore",
        Some(_) if matches!(s.blocker.as_str(), "building" | "destroyed" | "invalid_location" | "bound_elsewhere") => "blocked",
        // The chain switches no rig on for a player without the power for it.
        Some(_) if rigs.power == Power::Dark => "dark",
        Some(_) if rigs.power == Power::Short => "no_power",
        Some(_) => return None,
    })
}

/// Today's step of `kind` in one word: `open` (the rig is on), `todo`, `done`,
/// or what holds it back. Pure.
pub fn word_of(page: &Page, rigs: &Rigs, ore_buffer: u64, kind: TaskType) -> &'static str {
    if page.of(kind).open { "open" } else { held_back(page, rigs, ore_buffer, kind).unwrap_or("todo") }
}

/// A run that ends at midnight unless today's step is proven: `Some(true)` when
/// something stands in the way of that now. Pure.
pub fn at_risk(page: &Page, rigs: &Rigs, ore_buffer: u64, kind: TaskType) -> Option<bool> {
    let s = page.of(kind);
    (s.progress > 0 && !s.done_on(page.day)).then(|| rigs.raided || !matches!(word_of(page, rigs, ore_buffer, kind), "open" | "todo"))
}

/// Every step this player can still earn today, in the order it will be. Pure.
pub fn left_today(page: &Page, rigs: &Rigs, ore_buffer: u64) -> Vec<TaskType> {
    let (mut p, mut out) = (page.clone(), Vec::new());
    while let Next::Prove { kind, .. } | Next::SwitchOn { kind, .. } = next(&p, rigs, ore_buffer) {
        out.push(kind);
        let day = p.day;
        let s = p.of_mut(kind);
        (s.open, s.solved_day) = (false, Some(day));
    }
    out
}

/// The order open and possible steps are taken in: what a missed day would
/// cost, then refining before mining. Lower goes first. Pure.
pub fn rank(page: &Page, kind: TaskType) -> (std::cmp::Reverse<u32>, bool) {
    (std::cmp::Reverse(page.of(kind).progress), kind != TaskType::Refine)
}

/// How many steps may stand open at once for an engine making `rate` hashes a
/// second: about a quarter of an hour's work, so rigs are not left on (and
/// their power held) for hours before a proof is started. Fewer near midnight:
/// a step that cannot be proven today is not opened. Pure.
pub fn room(rate: f64, secs_left: f64) -> usize {
    const AHEAD_SECS: f64 = 900.0;
    // A proof still has to be signed and included.
    let usable = (secs_left - 180.0).max(0.0).min(AHEAD_SECS);
    let steps = usable * rate / work::PRODUCTION_WORK as f64;
    if usable <= 0.0 { 0 } else { (steps.floor() as usize).clamp(usize::from(steps >= 0.5), 400) }
}

// ── What a day came to ──────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Tally {
    pub day: u64,
    pub mine_steps: u64,
    pub refine_steps: u64,
    /// Runs finished: ore taken from a planet, Alpha made.
    pub ore: u64,
    pub alpha: u64,
    /// Runs that ended because this day passed without their step, and the
    /// steps they had.
    #[serde(default)]
    pub runs_lost: u64,
    #[serde(default)]
    pub steps_lost: u64,
}

impl Tally {
    pub fn words(&self) -> String {
        let lost = if self.runs_lost > 0 { format!(" · {} runs lost, {} steps with them", self.runs_lost, self.steps_lost) } else { String::new() };
        format!("{} mine and {} refine steps · {} ore mined · {} Alpha refined{lost}", self.mine_steps, self.refine_steps, self.ore, self.alpha)
    }
    pub fn count(&mut self, kind: TaskType, paid: bool) {
        let (steps, out) = if kind == TaskType::Refine { (&mut self.refine_steps, &mut self.alpha) } else { (&mut self.mine_steps, &mut self.ore) };
        *steps += 1;
        *out += u64::from(paid);
    }
}

static TALLY: LazyLock<std::sync::Mutex<Tally>> = LazyLock::new(|| std::sync::Mutex::new(if cfg!(test) { Tally::default() } else { crate::mcp::cache_store::load("production_tally").unwrap_or_default() }));

/// The days before today, oldest first.
const DAYS_CACHE: &str = "production_days";
const DAYS_KEPT: usize = 30;
static DAYS: LazyLock<std::sync::Mutex<Vec<Tally>>> = LazyLock::new(|| std::sync::Mutex::new(if cfg!(test) { Vec::new() } else { crate::mcp::cache_store::load(DAYS_CACHE).unwrap_or_default() }));

/// Today so far, and the days kept before it, oldest first.
pub fn days() -> (Tally, Vec<Tally>) {
    turn();
    let t = TALLY.lock().unwrap_or_else(|p| p.into_inner()).clone();
    (t, DAYS.lock().unwrap_or_else(|p| p.into_inner()).clone())
}

/// The runs that ended since `last`, the day last closed: `(day missed, steps
/// lost)` for each. A run already over by then was counted then. Pure.
fn lapsed<'a>(runs: impl Iterator<Item = &'a Standing>, last: u64, day: u64) -> Vec<(u64, u32)> {
    runs.filter(|s| s.progress > 0)
        .filter_map(|s| Some((s.solved_day? + 1, s.progress)))
        .filter(|(missed, _)| *missed < day && *missed >= last)
        .collect()
}

/// Add closed days to the record. The day and today's tally are saved apart, so
/// an app that stopped between the two closes the same day again: a day already
/// on record is left as it stands. Pure.
fn file_days(days: &mut Vec<Tally>, closed: Vec<Tally>) {
    for c in closed {
        if !days.iter().any(|d| d.day == c.day) {
            days.push(c);
        }
    }
    let over = days.len().saturating_sub(DAYS_KEPT);
    days.drain(..over);
}

/// Close the days that have ended since this was last asked: what each came to
/// goes to telemetry and to [`days`], with the runs midnight ended. The book is
/// read before anything moves it on, so every change of it asks this first.
pub fn turn() {
    static TURNED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    use std::sync::atomic::Ordering::Relaxed;
    let day = today();
    if TURNED.load(Relaxed) == day {
        return;
    }
    let mut t = TALLY.lock().unwrap_or_else(|p| p.into_inner());
    if t.day < day {
        if t.day > 0 {
            let mut closed = vec![t.clone()];
            let pages: Vec<Page> = BOOK.iter().map(|e| e.value().clone()).collect();
            for (missed, steps) in lapsed(pages.iter().flat_map(|p| [&p.mine, &p.refine]), t.day, day) {
                if !closed.iter().any(|c| c.day == missed) {
                    closed.push(Tally { day: missed, ..Default::default() });
                }
                if let Some(c) = closed.iter_mut().find(|c| c.day == missed) {
                    c.runs_lost += 1;
                    c.steps_lost += u64::from(steps);
                }
            }
            closed.sort_by_key(|c| c.day);
            for c in &closed {
                crate::mcp::telemetry::tlog_kv("harvest_day", crate::mcp::telemetry::Sev::Info, c.words(), serde_json::json!(c));
            }
            let mut days = DAYS.lock().unwrap_or_else(|p| p.into_inner());
            file_days(&mut days, closed);
            crate::mcp::cache_store::save_in_background(DAYS_CACHE, days.clone());
        }
        *t = Tally { day, ..Default::default() };
        crate::mcp::cache_store::save_in_background("production_tally", t.clone());
    }
    TURNED.store(day, Relaxed);
}

/// Count one credited step.
pub fn count(kind: TaskType, paid: bool) {
    turn();
    let mut t = TALLY.lock().unwrap_or_else(|p| p.into_inner());
    t.count(kind, paid);
    crate::mcp::cache_store::save_in_background("production_tally", t.clone());
}

/// The open job on `rig`, read now. The chain's word also corrects the book.
pub async fn open_job(client: &CosmosClient, player: &str, kind: TaskType, rig: &str) -> Result<Option<Job>, String> {
    let (_, slot) = job::read_struct_production(client, rig).await?;
    if slot.job.is_none() {
        // Off, solved, or never came on: not what the book thought.
        forget(player);
    }
    Ok(slot.job.filter(|j| j.kind == kind))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slot(progress: u32, solved_day: Option<u64>) -> Standing {
        Standing { rig: "5-1".into(), progress, required: 3, solved_day, open: false, blocker: String::new() }
    }
    fn page_with(mine: Standing, refine: Standing) -> Page {
        Page { day: 100, mine, refine: Standing { rig: "5-2".into(), required: 6, ..refine } }
    }
    fn rigs() -> Rigs {
        Rigs { miner: Some("5-1".into()), refinery: Some("5-2".into()), buried: Some(3), stored: Some(1), raided: false, refines: true, power: Power::Fine }
    }

    #[test]
    fn a_day_is_closed_once() {
        let day = |day, ore| Tally { day, ore, ..Default::default() };
        let mut days = vec![day(5, 3)];
        file_days(&mut days, vec![day(5, 9), day(6, 4)]);
        assert_eq!(days.iter().map(|d| (d.day, d.ore)).collect::<Vec<_>>(), [(5, 3), (6, 4)]);
    }

    #[test]
    fn a_run_survives_one_midnight_and_not_two() {
        let s = Standing { open: true, ..slot(2, Some(100)) };
        assert_eq!(s.on_day(100, 100), s, "the same day: as read");
        let next = s.on_day(100, 101);
        assert_eq!((next.progress, next.open, next.done_on(101)), (2, false, false));
        assert_eq!(s.on_day(100, 102).progress, 0, "a missed day loses the run");
        // Read on day 101 with the last step on day 100: still alive that day.
        assert_eq!(s.on_day(101, 102).progress, 0);
        assert_eq!(slot(1, None).on_day(100, 101).progress, 0, "never solved");
    }

    #[test]
    fn refining_goes_first_and_one_rig_runs_at_a_time() {
        let p = page_with(slot(0, None), slot(0, None));
        assert_eq!(next(&p, &rigs(), 2), Next::SwitchOn { kind: TaskType::Refine, rig: "5-2".into() });
        // Refinery on: prove that before anything else, even a mine run at stake.
        let mut on = page_with(slot(2, Some(99)), slot(0, None));
        on.refine.open = true;
        assert_eq!(next(&on, &rigs(), 2), Next::Prove { kind: TaskType::Refine, rig: "5-2".into() });
        // Refining done today: now the extractor.
        let done = page_with(slot(0, None), slot(1, Some(100)));
        assert_eq!(next(&done, &rigs(), 2), Next::SwitchOn { kind: TaskType::Mine, rig: "5-1".into() });
        let both = page_with(slot(1, Some(100)), slot(1, Some(100)));
        assert_eq!(next(&both, &rigs(), 2), Next::Rest { mine: "done", refine: "done" });
    }

    #[test]
    fn a_refiner_with_ore_in_hand_stops_mining_but_never_drops_a_run() {
        let done = |progress| page_with(slot(progress, Some(99)), slot(1, Some(100)));
        let full = Rigs { stored: Some(2), ..rigs() };
        assert_eq!(next(&done(0), &full, 2), Next::Rest { mine: "enough_ore", refine: "done" });
        assert!(matches!(next(&done(2), &full, 2), Next::SwitchOn { kind: TaskType::Mine, .. }), "one step from paying out");
        // Bait keeps mining: its pile is the point.
        let bait = Rigs { refines: false, stored: Some(50), ..rigs() };
        assert!(matches!(next(&page_with(slot(0, None), slot(0, None)), &bait, 2), Next::SwitchOn { kind: TaskType::Mine, .. }));
        // No refinery to use it: the pile is not a reason to stop.
        let no_refinery = Rigs { refinery: None, stored: Some(9), ..rigs() };
        assert!(matches!(next(&page_with(slot(0, None), slot(0, None)), &no_refinery, 2), Next::SwitchOn { kind: TaskType::Mine, .. }));
    }

    #[test]
    fn a_raid_stops_a_fresh_run_and_not_one_at_stake() {
        let raided = Rigs { raided: true, ..rigs() };
        assert_eq!(next(&page_with(slot(0, None), slot(0, None)), &raided, 2), Next::Rest { mine: "under_raid", refine: "under_raid" });
        assert!(matches!(next(&page_with(slot(0, None), slot(5, Some(99))), &raided, 2), Next::SwitchOn { kind: TaskType::Refine, .. }));
    }

    #[test]
    fn nothing_is_switched_on_for_ore_that_is_not_there_or_not_known() {
        let p = page_with(slot(0, None), slot(0, None));
        assert_eq!(next(&p, &Rigs { buried: Some(0), stored: Some(0), ..rigs() }, 2), Next::Rest { mine: "no_ore", refine: "no_ore" });
        assert_eq!(next(&p, &Rigs { buried: None, stored: None, ..rigs() }, 2), Next::Rest { mine: "ore_unknown", refine: "ore_unknown" });
        assert_eq!(next(&p, &Rigs::default(), 2), Next::Rest { mine: "no_rig", refine: "not_wanted" });
    }

    #[test]
    fn a_player_earns_both_steps_in_a_day() {
        let p = page_with(slot(0, None), slot(0, None));
        assert_eq!(left_today(&p, &rigs(), 2), [TaskType::Refine, TaskType::Mine]);
        assert_eq!(left_today(&p, &Rigs { stored: Some(0), ..rigs() }, 2), [TaskType::Mine]);
        assert!(left_today(&page_with(slot(1, Some(100)), slot(1, Some(100))), &rigs(), 2).is_empty());
    }

    #[test]
    fn what_a_missed_day_would_cost_decides_the_order() {
        let a = page_with(slot(2, Some(99)), slot(5, Some(99)));
        let b = page_with(slot(0, None), slot(0, None));
        let mut all = vec![("fresh mine", rank(&b, TaskType::Mine)), ("fresh refine", rank(&b, TaskType::Refine)), ("mine 2", rank(&a, TaskType::Mine)), ("refine 5", rank(&a, TaskType::Refine))];
        all.sort_by_key(|(_, r)| *r);
        assert_eq!(all.iter().map(|(n, _)| *n).collect::<Vec<_>>(), ["refine 5", "mine 2", "fresh refine", "fresh mine"]);
    }

    #[test]
    fn rigs_are_opened_no_faster_than_they_can_be_proven() {
        assert_eq!(room(1.0e8, 80_000.0), 150, "a quarter of an hour at 100 MH/s");
        assert_eq!(room(1.0e6, 80_000.0), 1, "a slow machine still does one at a time");
        assert_eq!(room(1.0e8, 240.0), 10, "the last minutes hold fewer");
        assert_eq!(room(1.0e8, 100.0), 0, "too late to prove and land one");
        assert_eq!(room(1.0e6, 240.0), 0, "a slow machine could not finish it");
    }

    #[test]
    fn our_own_acts_keep_the_book() {
        let who = "1-900001";
        BOOK.insert(who.into(), Page { day: today(), mine: slot(1, Some(today() - 1)), refine: Standing { required: 6, ..Default::default() } });
        note_opened(who, TaskType::Mine, "5-1");
        assert!(page(who).unwrap().mine.open);
        assert_eq!(step_of(who, TaskType::Mine).map(|s| (s.step, s.required, s.done_today)), Some((2, 3, false)));
        assert!(!note_credited(who, TaskType::Mine));
        let p = page(who).unwrap();
        assert_eq!((p.mine.progress, p.mine.open, p.mine.done_on(today())), (2, false, true));
        // The third step pays out and the next run starts from nothing.
        BOOK.get_mut(who).unwrap().mine.solved_day = Some(today() - 1);
        assert!(note_credited(who, TaskType::Mine));
        assert_eq!(page(who).unwrap().mine.progress, 0);
        // A replacement rig does not inherit the run.
        BOOK.get_mut(who).unwrap().mine = slot(2, Some(today() - 1));
        note_opened(who, TaskType::Mine, "5-77");
        assert_eq!(page(who).unwrap().mine.progress, 0);
        forget(who);
        assert_eq!(page(who), None);
        assert!(!note_credited("1-900002", TaskType::Mine), "an unread player stays unread");
    }

    #[test]
    fn a_day_adds_up() {
        let mut t = Tally { day: 100, ..Default::default() };
        t.count(TaskType::Mine, false);
        t.count(TaskType::Mine, true);
        t.count(TaskType::Refine, true);
        assert_eq!(t, Tally { day: 100, mine_steps: 2, refine_steps: 1, ore: 1, alpha: 1, ..Default::default() });
    }

    #[test]
    fn a_run_is_lost_once_and_on_the_day_it_missed() {
        let runs = [slot(2, Some(99)), slot(1, Some(100)), slot(2, Some(98)), slot(0, Some(97)), slot(1, None)];
        // Day 100 ends: the run last proven on day 99 missed it. The one of day
        // 98 was over when day 100 began, and one proven on day 100 still runs.
        assert_eq!(lapsed(runs.iter(), 100, 101), [(100, 2)]);
        // The app was shut for a while: each on its own day.
        assert_eq!(lapsed(runs.iter(), 100, 104), [(100, 2), (101, 1)]);
        assert!(lapsed(runs.iter(), 100, 100).is_empty(), "the day is not over");
    }

    #[test]
    fn a_step_says_what_holds_it_back() {
        let w = |p: &Page, r: &Rigs| (word_of(p, r, 2, TaskType::Mine), word_of(p, r, 2, TaskType::Refine));
        let p = page_with(slot(1, Some(100)), slot(2, Some(99)));
        assert_eq!(w(&p, &rigs()), ("done", "todo"));
        assert_eq!((at_risk(&p, &rigs(), 2, TaskType::Mine), at_risk(&p, &rigs(), 2, TaskType::Refine)), (None, Some(false)));
        let raided = Rigs { raided: true, ..rigs() };
        assert_eq!((w(&p, &raided).1, at_risk(&p, &raided, 2, TaskType::Refine)), ("todo", Some(true)), "begun all the same, and it cannot land yet");
        let dark = Rigs { power: Power::Dark, ..rigs() };
        assert_eq!((w(&p, &dark).1, at_risk(&p, &dark, 2, TaskType::Refine)), ("dark", Some(true)));
        assert_eq!(next(&p, &Rigs { power: Power::Short, ..rigs() }, 2), Next::Rest { mine: "done", refine: "no_power" });
        // A rig already on has its power.
        let mut on = p.clone();
        on.refine.open = true;
        assert_eq!(w(&on, &Rigs { power: Power::Short, ..rigs() }).1, "open");
        assert_eq!(w(&page_with(slot(0, None), slot(0, None)), &Rigs { refines: false, miner: None, ..rigs() }), ("no_rig", "not_wanted"));
    }
}
