//! A raid proof follows the target planet's LIVE shield.
//!
//! A raid's work range comes from the planet's displayed `planetaryShield`
//! ([`work::raid_range`]), and the chain prices a completion against its own
//! current state. The shield moves for the whole raid: every contributing
//! struct built, brought online or destroyed changes it, so a range read once
//! at the start goes stale in both directions.
//!
//! Since v0.24.0 the challenge does not name the shield, so nothing already
//! hashed is lost when it moves. The running task is told its new range and
//! goes on from the same nonce; it no longer has to be cancelled and restarted.
//! That matters for [`crate::mcp::auto_raid`]'s `shield_grind_round`, which
//! spends shots killing the defender's shield structs to shorten our own proof.
//!
//! It lives in the hasher rather than in `auto_raid` because every raid origin
//! funnels into `TaskRegistry` — the autonomous loop, `structs_action`,
//! `structs_hash start`, the vplayer `act` path, crew/borrowed work, and the
//! game's own TaskManager through the Worker shim — and all of them should
//! track the shield.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

use dashmap::DashMap;
use tauri::{AppHandle, Manager};

use super::types::{now_millis, TaskHandle, TaskRegistry};
use super::work;
use crate::mcp::types::TaskType;

/// [`sweep`] self-throttle. A raid window is minutes long, so the watchdog's
/// once-a-minute cadence is too slow to host this.
const SWEEP_EVERY_MS: f64 = 15_000.0;

/// `object_id -> times its range has moved`.
static RETUNES: LazyLock<DashMap<String, u32>> = LazyLock::new(DashMap::new);
static LAST_SWEEP_MS: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
/// Range changes applied since launch, for `structs_system pow`.
static RETUNE_COUNT: AtomicU64 = AtomicU64::new(0);
/// Live RAID tasks at the last sweep, for `structs_system pow`.
static LIVE_RAID_TASKS: AtomicU64 = AtomicU64::new(0);

/// The live work range for a raid on `planet_id`, from the perception snapshot
/// (GRASS keeps it current, so this is free and needs no chain read). `None`
/// when the snapshot does not know the planet, holds no shield for it, or the
/// shield is below the base and no raid can open.
pub fn live_raid_range(planet_id: &str) -> Option<u64> {
    crate::mcp::perception::with_snapshot(|s| s.planet_attr(planet_id, "planetaryShield"))
        .flatten()
        .map(work::raid_range)
        .filter(|r| *r >= 2)
}

/// Drop a task's bookkeeping. Called when the task leaves the registry.
pub(crate) fn forget(pid: &str) {
    RETUNES.remove(pid);
}

/// Gauges for `structs_system pow`.
pub fn stats() -> serde_json::Value {
    serde_json::json!({
        "live_raid_tasks": LIVE_RAID_TASKS.load(Ordering::Relaxed),
        "retunes": RETUNE_COUNT.load(Ordering::Relaxed),
    })
}

/// How many times this task's range has moved, for `structs_hash list`.
pub fn retunes_for(pid: &str) -> u32 {
    RETUNES.get(pid).map(|v| *v).unwrap_or(0)
}

fn raids(registry: &TaskRegistry, planet: Option<&str>) -> Vec<Arc<TaskHandle>> {
    registry
        .tasks
        .iter()
        .filter(|e| e.params.kind() == Some(TaskType::Raid) && planet.map_or(true, |p| e.params.target_id.as_deref() == Some(p)))
        .map(|e| e.value().clone())
        .collect()
}

/// One planet's shield moved: tell any live RAID proof aimed at it.
///
/// Called from the GRASS ingest path on a `shield_change` frame, after
/// `perception::on_grass` has folded it in. Every shield move in the galaxy
/// arrives here and almost none concern a planet we are raiding, so the cheap
/// registry question is asked FIRST.
pub fn note_shield_change(app: &AppHandle, planet_id: &str) {
    if planet_id.is_empty() {
        return;
    }
    let Some(registry) = app.try_state::<Arc<TaskRegistry>>() else { return };
    let mine = raids(registry.inner(), Some(planet_id));
    if mine.is_empty() {
        return;
    }
    let Some(range) = live_raid_range(planet_id) else { return };
    for task in mine {
        retune_one(&task, planet_id, range);
    }
}

/// Re-check every live RAID task against the snapshot.
///
/// The backstop for the two cases no frame announces: a dropped `shield_change`
/// and a whole new snapshot installed by a refresh. Self-throttled, so it is
/// safe to call from the timer loop on every tick.
pub fn sweep(app: &AppHandle) {
    let now = now_millis();
    {
        let Ok(mut last) = LAST_SWEEP_MS.lock() else { return };
        if now - *last < SWEEP_EVERY_MS {
            return;
        }
        *last = now;
    }
    let Some(registry) = app.try_state::<Arc<TaskRegistry>>() else { return };
    let live = raids(registry.inner(), None);
    LIVE_RAID_TASKS.store(live.len() as u64, Ordering::Relaxed);
    for task in live {
        let Some(planet) = task.params.target_id.clone() else { continue };
        if let Some(range) = live_raid_range(&planet) {
            retune_one(&task, &planet, range);
        }
    }
    RETUNES.retain(|pid, _| registry.tasks.contains_key(pid));
}

fn retune_one(task: &TaskHandle, planet_id: &str, range: u64) {
    let opens_was = task.rules().first_legal;
    let Some(held) = task.set_range(range) else { return };
    let opens = task.rules().first_legal;
    let pid = &task.params.object_id;
    *RETUNES.entry(pid.clone()).or_insert(0) += 1;
    RETUNE_COUNT.fetch_add(1, Ordering::Relaxed);
    crate::mcp::telemetry::tlog(
        "hasher",
        crate::mcp::telemetry::Sev::Notice,
        format!(
            "RAID {pid}: {planet_id}'s shield {}, work range {held} → {range}, first legal block {opens_was} → {opens}",
            if range > held { "rose" } else { "fell" }
        ),
    );
    if opens < opens_was {
        crate::mcp::feed::report(
            crate::mcp::auto_raid::raid_line(
                format!("shield grind paid: {planet_id} can be taken {} blocks sooner", opens_was - opens),
                planet_id,
            )
            .sev(crate::mcp::feed::Severity::Important),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hasher::types::fixtures;

    #[test]
    fn only_raids_on_the_planet_whose_shield_moved_are_told() {
        let registry = TaskRegistry::new();
        for (kind, id, planet) in [(TaskType::Raid, "9-61", "2-855"), (TaskType::Raid, "9-62", "2-8550"), (TaskType::Build, "5-1", "2-855")] {
            let mut p = fixtures::timed(kind, id, 1_000, 175);
            p.target_id = Some(planet.into());
            registry.tasks.insert(id.into(), Arc::new(TaskHandle::new(p).unwrap()));
        }
        let ids = |p| raids(&registry, p).iter().map(|t| t.params.object_id.clone()).collect::<Vec<_>>();
        assert_eq!(ids(Some("2-855")), ["9-61"], "whole ids: 2-855 is inside 2-8550");
        assert_eq!(ids(None).len(), 2);
    }

    /// One Orbital Shield Generator (25) destroyed mid-raid, and one built.
    #[test]
    fn a_kill_brings_the_opening_forward_and_a_build_puts_it_back() {
        let t = TaskHandle::new(fixtures::timed(TaskType::Raid, "9-61", 1_000, work::raid_range(238))).unwrap();
        let armed = t.rules().first_legal;
        retune_one(&t, "2-855", work::raid_range(213));
        let after = t.rules().first_legal;
        assert!(after < armed, "{after} < {armed}");
        retune_one(&t, "2-855", work::raid_range(238));
        assert_eq!(t.rules().first_legal, armed);
        assert_eq!(retunes_for("9-61"), 2);
        forget("9-61");
    }
}
