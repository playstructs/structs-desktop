//! Is a contest running? (r24 B11)
//!
//! Sector Blitz is an event, not a permanent layer (owner decision
//! 2026-12-05): every contest element (contest points on a landing, Targets'
//! contest column, the Galaxy race, contest rows in the harm ledger) shows
//! only while a contest runs, and with none the layout closes up. This is the
//! one switch they read.
//!
//! The descriptor comes from the contest feed: every influence frame's
//! `context` names its contest's inclusive scoring bounds (`start_height`,
//! `end_height`) and status (`mcp/influence_stream.rs` keeps them, and the
//! tape cache keeps them across a restart). The contest list
//! (`/api/influence/contests`) fills in at launch and every half hour, since
//! a quiet contest can go a long time without a frame.
//!
//! A contest runs while the chain's tip is inside its scoring window and the
//! feed has not called it final or unavailable. `ContestChanged` goes to every
//! window when that answer changes. READ ONLY.

use serde::Serialize;
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};

/// The running contest, as the windows read it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Contest {
    pub contest_id: String,
    pub chain_id: Option<String>,
    /// The first and last scoring block (inclusive).
    pub start_height: u64,
    pub end_height: u64,
    pub status: Option<String>,
    pub scoring_mode: Option<String>,
    pub win_points: Option<u64>,
    pub claim_points: Option<u64>,
}

impl Contest {
    fn of(id: &str, d: &crate::mcp::influence_stream::ContestSeen) -> Option<Contest> {
        Some(Contest {
            contest_id: id.to_string(),
            chain_id: d.chain_id.clone(),
            start_height: d.start_height?,
            end_height: d.end_height?,
            status: d.status.clone(),
            scoring_mode: d.scoring_mode.clone(),
            win_points: d.win_points,
            claim_points: d.claim_points,
        })
    }
}

/// The feed's words for a contest that can award nothing more.
const OVER: &[&str] = &["final", "unavailable"];

/// The contest running at `tip`, of `list`. Pure. Inside the inclusive
/// scoring window and not called over; the newest start wins when two
/// overlap. With no chain clock yet (`tip` 0) only the feed's own `active`
/// counts.
pub fn running_at(list: &[Contest], tip: u64) -> Option<Contest> {
    list.iter()
        .filter(|c| !c.status.as_deref().is_some_and(|s| OVER.contains(&s)))
        .filter(|c| {
            if tip == 0 {
                c.status.as_deref() == Some("active")
            } else {
                c.start_height <= tip && tip <= c.end_height
            }
        })
        .max_by(|a, b| a.start_height.cmp(&b.start_height).then_with(|| a.contest_id.cmp(&b.contest_id)))
        .cloned()
}

/// Every contest with both bounds known.
pub fn known() -> Vec<Contest> {
    crate::mcp::influence_stream::descriptors().iter().filter_map(|(id, d)| Contest::of(id, d)).collect()
}

/// The chain's tip: the app's block clock, or the snapshot's own height if
/// that is newer.
fn tip() -> u64 {
    let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
}

/// The contest running now, if one is.
pub fn running() -> Option<Contest> {
    running_at(&known(), tip())
}

fn payload(c: &Option<Contest>) -> Value {
    json!({ "running": c })
}

/// The answer last told to the windows (`None` = never told).
static LAST: LazyLock<Mutex<Option<Option<Contest>>>> = LazyLock::new(|| Mutex::new(None));

/// Tell every window when the answer changed. Cheap; called after a
/// descriptor changes and once a minute (the tip crosses a bound with no
/// frame to say so).
pub fn check(app: &tauri::AppHandle) {
    let now = running();
    let changed = {
        let mut last = LAST.lock().unwrap_or_else(|p| p.into_inner());
        if last.as_ref() == Some(&now) {
            false
        } else {
            *last = Some(now.clone());
            true
        }
    };
    if changed {
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::ContestChanged(payload(&now)));
    }
}

/// Read the contest list from the guild API into the descriptors. A failed
/// read changes nothing (the last known descriptors stand).
pub async fn refresh() {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    match client.guild.get_whole("/api/influence/contests?limit=100").await {
        Ok(env) => {
            let rows = env.get("data").and_then(|d| d.as_array()).cloned().unwrap_or_default();
            crate::mcp::influence_stream::note_contests(&rows);
        }
        Err(e) => crate::mcp::telemetry::tlog("influence", crate::mcp::telemetry::Sev::Debug, format!("contest list not read: {e}")),
    }
}

/// Start the switch: the contest list shortly after launch and every half
/// hour; the answer re-checked every minute.
pub fn start(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(20)).await;
        let mut minute = 0u32;
        loop {
            if minute % 30 == 0 {
                refresh().await;
            }
            check(&app);
            minute = minute.wrapping_add(1);
            tokio::time::sleep(std::time::Duration::from_secs(60)).await;
        }
    });
}

/// The contest running now (`{running: Contest | null}`): what the contest
/// parts read at load, before the first `contest-changed`.
#[tauri::command(async)]
pub fn mcp_contest() -> Value {
    payload(&running())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blitz(status: &str) -> Contest {
        Contest {
            contest_id: "2".into(),
            chain_id: Some("structstestnet-111".into()),
            start_height: 3_743_186,
            end_height: 3_900_000,
            status: Some(status.into()),
            scoring_mode: Some("planet_sectors".into()),
            win_points: Some(300),
            claim_points: Some(200),
        }
    }

    #[test]
    fn the_flag_is_off_outside_the_descriptors_block_window() {
        let c = vec![blitz("active")];
        assert_eq!(running_at(&c, 3_743_185), None, "a block before the first scoring block");
        assert_eq!(running_at(&c, 3_743_186).map(|c| c.contest_id), Some("2".into()), "the first scoring block counts");
        assert!(running_at(&c, 3_800_000).is_some());
        assert!(running_at(&c, 3_900_000).is_some(), "the last scoring block counts");
        assert_eq!(running_at(&c, 3_900_001), None, "past the last scoring block");
        // The fixture's day (2,591,340) predates Sector Blitz: no contest.
        assert_eq!(running_at(&c, 2_591_340), None);
    }

    #[test]
    fn a_contest_called_over_is_not_running_and_the_newest_start_wins() {
        assert_eq!(running_at(&[blitz("final")], 3_800_000), None);
        assert_eq!(running_at(&[blitz("unavailable")], 3_800_000), None);
        assert!(running_at(&[blitz("scheduled")], 3_800_000).is_some(), "the tip is inside the window; the feed's word lags");
        let mut later = blitz("active");
        later.contest_id = "3".into();
        later.start_height = 3_750_000;
        assert_eq!(running_at(&[blitz("active"), later], 3_760_000).map(|c| c.contest_id), Some("3".into()));
        assert_eq!(running_at(&[], 3_760_000), None);
    }

    #[test]
    fn with_no_chain_clock_only_the_feeds_active_counts() {
        assert!(running_at(&[blitz("active")], 0).is_some());
        assert_eq!(running_at(&[blitz("scheduled")], 0), None);
    }

    #[test]
    fn a_descriptor_without_both_bounds_is_not_a_contest() {
        let mut d = crate::mcp::influence_stream::ContestSeen { start_height: Some(1), status: Some("active".into()), ..Default::default() };
        assert_eq!(Contest::of("2", &d), None);
        d.end_height = Some(9);
        assert_eq!(Contest::of("2", &d).map(|c| (c.start_height, c.end_height)), Some((1, 9)));
    }

    #[test]
    fn the_payload_says_running_or_null() {
        assert_eq!(payload(&None), json!({ "running": null }));
        assert_eq!(payload(&Some(blitz("active")))["running"]["end_height"], 3_900_000);
    }
}
