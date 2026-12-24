//! A piece of work as the chain states it: what to hash, and what will pass.
//!
//! Since v0.24.0 a challenge binds a block header and an attempt number, so
//! nothing here can be built from our own snapshot. Every proof this app
//! starts begins with one of these reads:
//!
//! | Work | Route |
//! |---|---|
//! | Build | `/structs/work/build/{struct}` |
//! | Raid | `/structs/work/raid/{fleet}` |
//! | Mine, refine | `/structs/production/struct/{struct}`, `/structs/production/player/{player}` |
//!
//! All are public consensus queries: no sign-in, and answered at a committed
//! height that is part of the answer.

use serde_json::Value;

use super::work;
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::types::{numeric_u64, TaskType};

/// How the chain prices a job.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pricing {
    /// Builds and raids: easier with age over `range` blocks.
    Timed { range: u64 },
    /// One daily mine or refine step: a fixed score limit until `deadline`
    /// (unix seconds; the block at that instant is already the next day).
    Daily { limit: u64, deadline: u64 },
    /// A ship's sale to a Fleet Depot: a fixed limit from the block after its
    /// reference height through `expires`, that block included.
    Sale { limit: u64, expires: u64 },
}

impl Pricing {
    /// The highest score the chain accepts at `height`; 0 = no proof would be
    /// accepted there.
    pub fn limit_at(&self, start: u64, first_legal: u64, height: u64) -> u64 {
        match *self {
            Pricing::Timed { range } => work::timed_target(start, range, height).limit,
            Pricing::Sale { limit, expires } if height > start && height <= expires => limit,
            Pricing::Sale { .. } => 0,
            Pricing::Daily { limit, .. } if height >= first_legal && height > start => limit,
            Pricing::Daily { .. } => 0,
        }
    }

    /// The score worth stopping at: what passes at `height`, or — before a
    /// timed job opens — what will pass the moment it does.
    pub fn goal_at(&self, start: u64, height: u64) -> u64 {
        match *self {
            Pricing::Timed { range } => work::timed_target(start, range, height).limit.max(work::OPENING_LIMIT),
            Pricing::Daily { limit, .. } | Pricing::Sale { limit, .. } => limit,
        }
    }

    /// Leading bits asked for at `height`. For a timed job this is the curve
    /// itself, above the opening gate too.
    pub fn bits_at(&self, start: u64, height: u64) -> u32 {
        match *self {
            Pricing::Timed { range } => work::timed_target(start, range, height).bits,
            Pricing::Daily { limit, .. } | Pricing::Sale { limit, .. } => work::limit_bits(limit),
        }
    }

    /// Hashes a proof costs on average at `height`.
    pub fn expected_hashes(&self, start: u64, height: u64) -> f64 {
        let goal = self.goal_at(start, height);
        if goal == 0 {
            f64::INFINITY
        } else {
            2f64.powi(64) / (goal as f64 + 1.0)
        }
    }

    /// Blocks until a proof is expected and the chain would take it, for an
    /// engine making `per_block` hashes a block with `done` behind it. Every
    /// hash counts towards a later block's easier target.
    pub fn blocks_to_solve(&self, start: u64, height: u64, per_block: f64, done: f64) -> u64 {
        const CAP: u64 = 100_000;
        let per_block = per_block.max(1.0);
        match *self {
            Pricing::Daily { .. } | Pricing::Sale { .. } => ((self.expected_hashes(start, height)) / per_block).ceil().min(CAP as f64) as u64,
            Pricing::Timed { range } => {
                let solved = |ahead: u64| {
                    let work = work::timed_target(start, range, height + ahead).work;
                    work != 0 && done + per_block * ahead as f64 >= work as f64
                };
                // Both sides of the test only ever move one way with time.
                let (mut lo, mut hi) = (0u64, CAP);
                while lo < hi {
                    let mid = lo + (hi - lo) / 2;
                    if solved(mid) {
                        hi = mid;
                    } else {
                        lo = mid + 1;
                    }
                }
                lo
            }
        }
    }

    pub fn is_daily(&self) -> bool {
        matches!(self, Pricing::Daily { .. })
    }

    /// The same cost however long it waits, so there is nothing to wait for.
    pub fn is_flat(&self) -> bool {
        !matches!(self, Pricing::Timed { .. })
    }
}

/// Where a daily step stands in its run.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Step {
    /// Counted from 1.
    pub step: u32,
    pub required: u32,
    pub day: u64,
    pub attempt: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Job {
    pub kind: TaskType,
    /// The struct, or for a raid the visiting fleet at the head of the queue.
    pub object_id: String,
    pub planet_id: Option<String>,
    pub challenge: [u8; 32],
    /// The opening block: `blockStartBuild`, `blockStartRaid`, or the block the
    /// rig was switched on at. The planet's `blockStartOre*` mirrors the last.
    pub start: u64,
    pub first_legal: u64,
    pub pricing: Pricing,
    pub step: Option<Step>,
    /// Why the chain would refuse a finished proof right now, or empty.
    pub blocker: String,
    /// The committed height this was read at.
    pub height: u64,
}

/// A `QueryFleetDepotSellWorkResponse`: the proof one ship's sale needs. Unlike
/// the others its challenge comes as hex, and it is told apart by its own
/// version string. The caller has checked the challenge itself
/// (`mcp::depots::challenge`).
pub fn from_sell_work(v: &Value) -> Result<Job, NoJob> {
    if text(v, "version") != crate::mcp::depots::PROOF_VERSION {
        return Err(NoJob::Unread(format!("sale proof version {:?}, this build makes {}", text(v, "version"), crate::mcp::depots::PROOF_VERSION)));
    }
    let start = need(v, "referenceHeight")?;
    let limit = work::score_limit(need(v, "work")?);
    if limit == 0 {
        return Err(NoJob::Unread("the sale has no work".into()));
    }
    Ok(Job {
        kind: TaskType::Sell,
        object_id: text(v, "structId"),
        planet_id: None,
        challenge: work::parse_challenge(&text(v, "challenge")).map_err(NoJob::Unread)?,
        start,
        first_legal: start + 1,
        pricing: Pricing::Sale { limit, expires: need(v, "expiresAt")? },
        step: None,
        blocker: String::new(),
        height: need(v, "height")?,
    })
}

/// Why there is nothing to hash.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum NoJob {
    /// The chain has no open job, in its own word (`closed`, `queued`,
    /// `inactive`, `solved_today`, …).
    Closed(String),
    /// The read failed, or the answer was not one this build understands.
    Unread(String),
}

impl std::fmt::Display for NoJob {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            NoJob::Closed(w) => write!(f, "no open job on the chain ({w})"),
            NoJob::Unread(e) => write!(f, "could not read the job from the chain: {e}"),
        }
    }
}

impl From<NoJob> for String {
    fn from(n: NoJob) -> String {
        n.to_string()
    }
}

fn text(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

fn num(v: &Value, k: &str) -> Option<u64> {
    numeric_u64(v.get(k))
}

fn need(v: &Value, k: &str) -> Result<u64, NoJob> {
    num(v, k).ok_or_else(|| NoJob::Unread(format!("{k} missing")))
}

fn version(v: &Value, k: &str) -> Result<(), NoJob> {
    match num(v, k) {
        Some(n) if n == work::PROOF_VERSION as u64 => Ok(()),
        other => Err(NoJob::Unread(format!("proof version {other:?}, this build makes {}", work::PROOF_VERSION))),
    }
}

/// Proto JSON carries bytes as base64.
fn challenge(v: &Value) -> Result<[u8; 32], NoJob> {
    use base64::Engine;
    let raw = v.get("challenge").and_then(Value::as_str).ok_or_else(|| NoJob::Unread("challenge missing".into()))?;
    base64::engine::general_purpose::STANDARD
        .decode(raw)
        .ok()
        .and_then(|b| <[u8; 32]>::try_from(b).ok())
        .ok_or_else(|| NoJob::Unread("challenge is not 32 bytes".into()))
}

/// A `WorkView` (build or raid).
pub fn from_work_view(kind: TaskType, v: &Value) -> Result<Job, NoJob> {
    let status = text(v, "status");
    if !matches!(status.as_str(), "waiting" | "eligible") {
        return Err(if status.is_empty() { NoJob::Unread("status missing".into()) } else { NoJob::Closed(status) });
    }
    version(v, "proofVersion")?;
    let planet = text(v, "planetId");
    Ok(Job {
        kind,
        object_id: text(v, "objectId"),
        planet_id: (!planet.is_empty()).then_some(planet),
        challenge: challenge(v)?,
        start: need(v, "startHeight")?,
        first_legal: need(v, "firstLegalHeight")?,
        pricing: Pricing::Timed { range: need(v, "workRange")? },
        step: None,
        blocker: String::new(),
        height: need(v, "height")?,
    })
}

/// One of a player's two daily slots, as `ProductionView` reports it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Slot {
    pub kind: TaskType,
    /// The rig the slot is bound to; empty until one has been switched on.
    pub struct_id: String,
    pub planet_id: String,
    pub required: u32,
    /// Steps already done in the current run; 0 once it pays out or lapses.
    pub progress: u32,
    pub solved_today: bool,
    /// The last day a step was credited, if any ever was.
    pub solved_day: Option<u64>,
    pub online: bool,
    /// Why the chain would refuse to switch the rig on, or empty.
    pub activation_blocker: String,
    /// Why the chain would refuse a proof, or empty.
    pub submission_blocker: String,
    pub has_ore: bool,
    /// The live job, when one is open.
    pub job: Option<Job>,
}

/// The clock every daily step runs on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Window {
    pub height: u64,
    pub day: u64,
    /// Unix seconds at which this day ends.
    pub deadline: u64,
    pub limit: u64,
    pub mine_steps: u32,
    pub refine_steps: u32,
}

pub fn window(v: &Value) -> Result<Window, NoJob> {
    let w = v.get("window").ok_or_else(|| NoJob::Unread("window missing".into()))?;
    version(w, "version")?;
    let rules = w.get("rules").cloned().unwrap_or(Value::Null);
    Ok(Window {
        height: need(w, "height")?,
        day: need(w, "day")?,
        deadline: need(w, "deadline")?,
        limit: need(w, "limit")?,
        mine_steps: num(&rules, "mineSteps").unwrap_or(work::DEFAULT_MINE_STEPS as u64) as u32,
        refine_steps: num(&rules, "refineSteps").unwrap_or(work::DEFAULT_REFINE_STEPS as u64) as u32,
    })
}

/// A `ProductionView` in its window.
pub fn slot(w: &Window, v: &Value) -> Result<Slot, NoJob> {
    let kind = match num(v, "kind") {
        Some(1) => TaskType::Mine,
        Some(2) => TaskType::Refine,
        other => return Err(NoJob::Unread(format!("production kind {other:?}"))),
    };
    let flag = |k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
    let (struct_id, planet_id) = (text(v, "structId"), text(v, "planetId"));
    let submission_blocker = text(v, "submissionBlocker");
    let required = need(v, "required")? as u32;
    let job = match v.get("job").filter(|j| j.is_object()) {
        // An expired booking can linger in the row; only today's is live.
        Some(j) if num(j, "day") == Some(w.day) => {
            version(j, "version")?;
            let limit = work::score_limit(need(j, "work")?);
            Some(Job {
                kind,
                object_id: struct_id.clone(),
                planet_id: (!planet_id.is_empty()).then(|| planet_id.clone()),
                challenge: challenge(j)?,
                start: need(j, "startHeight")?,
                first_legal: need(v, "firstLegalHeight")?,
                pricing: Pricing::Daily { limit, deadline: w.deadline },
                step: Some(Step { step: need(j, "step")? as u32, required, day: w.day, attempt: need(v, "attempt")? }),
                blocker: submission_blocker.clone(),
                height: w.height,
            })
        }
        _ => None,
    };
    Ok(Slot {
        kind,
        struct_id,
        planet_id,
        required,
        progress: need(v, "progress")? as u32,
        solved_today: flag("solvedToday"),
        solved_day: if flag("hasSolved") { num(v, "solvedDay") } else { None },
        online: flag("online"),
        activation_blocker: text(v, "activationBlocker"),
        submission_blocker,
        has_ore: flag("hasOre"),
        job,
    })
}

/// `/structs/production/player/{id}`: the clock and both slots.
pub fn from_player_production(v: &Value) -> Result<(Window, Slot, Slot), NoJob> {
    let w = window(v)?;
    let of = |k: &str| v.get(k).ok_or_else(|| NoJob::Unread(format!("{k} missing"))).and_then(|s| slot(&w, s));
    Ok((w, of("mine")?, of("refine")?))
}

/// `/structs/production/struct/{id}`: the job on one rig.
pub fn from_struct_production(v: &Value) -> Result<(Window, Slot), NoJob> {
    let w = window(v)?;
    let s = v.get("production").ok_or_else(|| NoJob::Unread("production missing".into())).and_then(|s| slot(&w, s))?;
    Ok((w, s))
}

async fn get(client: &CosmosClient, path: String) -> Result<Value, NoJob> {
    client.lcd_get(&path).await.map_err(NoJob::Unread)
}

pub async fn read_player_production(client: &CosmosClient, player: &str) -> Result<(Window, Slot, Slot), NoJob> {
    from_player_production(&get(client, format!("/structs/production/player/{player}")).await?)
}

pub async fn read_struct_production(client: &CosmosClient, struct_id: &str) -> Result<(Window, Slot), NoJob> {
    from_struct_production(&get(client, format!("/structs/production/struct/{struct_id}")).await?)
}

/// The open job of `kind` on `object_id` (a struct, or for a raid the FLEET).
pub async fn read(client: &CosmosClient, kind: TaskType, object_id: &str) -> Result<Job, NoJob> {
    match kind {
        TaskType::Build => from_work_view(kind, &get(client, format!("/structs/work/build/{object_id}")).await?),
        TaskType::Raid => from_work_view(kind, &get(client, format!("/structs/work/raid/{object_id}")).await?),
        TaskType::Sell => Err(NoJob::Closed("a sale is started from the depot".into())),
        TaskType::Mine | TaskType::Refine => {
            let (_, s) = read_struct_production(client, object_id).await?;
            if s.kind != kind {
                return Err(NoJob::Closed(format!("{object_id} does not {}", kind.as_str().to_ascii_lowercase())));
            }
            s.job.ok_or_else(|| {
                NoJob::Closed(match (s.solved_today, s.submission_blocker.as_str()) {
                    (true, _) => "solved_today".into(),
                    (_, "") => "inactive".into(),
                    (_, w) => w.to_string(),
                })
            })
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

    /// Verbatim from the live chain, 2026-12-24: a build stranded by the
    /// upgrade, repriced against the upgrade block's header.
    fn live_build() -> Value {
        json!({"category":"build","objectId":"5-1098759","planetId":"","status":"eligible","proofVersion":1,
            "challenge":"g9s3T3wg6SnSbMlhK+AG2TtpxntiAt5WFtI7j5Hoo8I=","height":"4800319","startHeight":"4793522",
            "firstLegalHeight":"4795020","workRange":"3600","displayedShield":"0","openingBits":31,"requiredBits":4,
            "work":"16","limit":"1152921504606846975"})
    }

    #[test]
    fn a_live_build_view_parses_and_our_rules_price_it_the_same() {
        let j = from_work_view(TaskType::Build, &live_build()).unwrap();
        assert_eq!((j.object_id.as_str(), j.start, j.planet_id.clone()), ("5-1098759", 4_793_522, None));
        assert_eq!(j.pricing, Pricing::Timed { range: 3_600 });
        assert_eq!(work::first_legal_height(j.start, 3_600), j.first_legal, "the chain's own first legal height");
        assert_eq!(j.pricing.limit_at(j.start, j.first_legal, j.height), 1_152_921_504_606_846_975);
        assert_eq!(j.pricing.bits_at(j.start, j.height), 4);
    }

    #[test]
    fn work_that_is_not_open_is_closed_not_unread() {
        // Verbatim: a fleet with no raid.
        let closed = json!({"category":"raid","objectId":"9-248","planetId":"2-19978","status":"closed","proofVersion":1,
            "challenge":null,"height":"4800319","startHeight":"0","firstLegalHeight":"0","workRange":"0",
            "displayedShield":"0","openingBits":31,"requiredBits":0,"work":"0","limit":"0"});
        assert_eq!(from_work_view(TaskType::Raid, &closed), Err(NoJob::Closed("closed".into())));
        let mut newer = live_build();
        newer["proofVersion"] = json!(2);
        assert!(matches!(from_work_view(TaskType::Build, &newer), Err(NoJob::Unread(_))), "a proof version we cannot make is never hashed");
        let mut bad = live_build();
        bad["challenge"] = json!("AAAA");
        assert!(matches!(from_work_view(TaskType::Build, &bad), Err(NoJob::Unread(_))));
    }

    /// The live window and an untouched slot, verbatim; the running refine
    /// slot follows the same schema (`ProductionView`).
    pub(crate) fn player_production(day: u64, refine: Value) -> Value {
        json!({"window":{"chainId":"structstestnet-111","version":1,"height":"4800016","day":day.to_string(),"deadline":"1798156800",
            "work":"600000000","limit":"30744573456","rules":{"work":"600000000","windowSeconds":86400,"mineSteps":3,"refineSteps":6},"requiredBits":29},
            "mine":{"playerId":"1-248","structId":"","planetId":"","kind":1,"required":3,"progress":0,"solvedToday":false,"online":false,
                "solvedDay":"0","hasSolved":false,"attempt":"0","job":null,"nextStep":1,"activationBlocker":"unbound","submissionBlocker":"inactive",
                "underRaid":false,"hasOre":false,"powerChecked":false,"firstLegalHeight":"0"},
            "refine": refine})
    }
    pub(crate) fn running_refine(job_day: u64) -> Value {
        json!({"playerId":"1-248","structId":"5-32","planetId":"2-9","kind":2,"required":6,"progress":5,"solvedToday":false,"online":true,
            "solvedDay":"20810","hasSolved":true,"attempt":"9","nextStep":6,"activationBlocker":"active","submissionBlocker":"under_raid",
            "underRaid":true,"hasOre":true,"powerChecked":false,"firstLegalHeight":"4799001",
            "job":{"day":job_day.to_string(),"startHeight":"4799000","startSeconds":"1798080000","startNanos":0,"draw":"500000","step":6,
                "work":"600000000","header":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=","challenge":"g9s3T3wg6SnSbMlhK+AG2TtpxntiAt5WFtI7j5Hoo8I=","version":1}})
    }

    #[test]
    fn both_slots_and_the_running_step_are_read() {
        let (w, mine, refine) = from_player_production(&player_production(20_811, running_refine(20_811))).unwrap();
        assert_eq!((w.day, w.deadline, w.mine_steps, w.refine_steps), (20_811, 1_798_156_800, 3, 6));
        assert_eq!((mine.kind, mine.activation_blocker.as_str(), mine.solved_day, mine.job.is_none()), (TaskType::Mine, "unbound", None, true));
        assert_eq!((refine.progress, refine.solved_day), (5, Some(20_810)));
        let j = refine.job.unwrap();
        assert_eq!(j.step, Some(Step { step: 6, required: 6, day: 20_811, attempt: 9 }));
        assert_eq!(j.blocker, "under_raid", "still worth hashing: the proof outlives the raid");
        assert_eq!(j.pricing, Pricing::Daily { limit: 30_744_573_456, deadline: 1_798_156_800 });
        assert_eq!(j.pricing.limit_at(j.start, j.first_legal, 4_799_000), 0, "not in the block that switched the rig on");
        assert_eq!(j.pricing.limit_at(j.start, j.first_legal, 4_799_001), 30_744_573_456);
        assert_eq!(j.pricing.limit_at(j.start, j.first_legal, 4_900_000), 30_744_573_456, "a daily step never gets easier");
    }

    #[test]
    fn yesterdays_booking_is_not_a_job() {
        let (_, _, refine) = from_player_production(&player_production(20_812, running_refine(20_811))).unwrap();
        assert!(refine.job.is_none());
    }

    #[test]
    fn a_fast_engine_waits_for_the_gate_and_a_slow_one_for_the_curve() {
        let p = Pricing::Timed { range: 700 };
        let gate = work::first_legal_height(1_000, 700) - 1_000;
        assert_eq!(p.blocks_to_solve(1_000, 1_000, 1e9, 0.0), gate, "ready the moment it opens");
        let slow = p.blocks_to_solve(1_000, 1_000, 1e3, 0.0);
        assert!(slow > gate && slow <= 700, "{slow}");
        assert_eq!(p.blocks_to_solve(1_000, 1_700, 100.0, 0.0), 1, "16 tries once it is as old as its range");
        assert_eq!(Pricing::Daily { limit: 30_744_573_456, deadline: 0 }.blocks_to_solve(0, 0, 1.5e8, 0.0), 4);
    }

    #[test]
    fn a_timed_job_is_worth_hashing_before_it_opens() {
        let p = Pricing::Timed { range: 175 };
        assert_eq!(p.limit_at(100, 201, 150), 0);
        assert_eq!(p.goal_at(100, 150), work::OPENING_LIMIT, "a score this good passes the moment it opens");
        assert!(p.goal_at(100, 260) > work::OPENING_LIMIT);
        assert!((p.expected_hashes(100, 150) - 2f64.powi(31)).abs() < 1.0);
        assert!((Pricing::Daily { limit: 30_744_573_456, deadline: 0 }.expected_hashes(0, 0) - 6.0e8).abs() < 10.0);
    }
}
