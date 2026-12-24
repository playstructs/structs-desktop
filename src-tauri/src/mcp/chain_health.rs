//! Is the node we TRANSACT through keeping up with the chain?
//!
//! Two heads: the live one, from the guild's consensus feed (a GRASS `block`
//! frame every ~5 s), and the reactor LCD's own, polled once a minute. They
//! are normally within a block of each other. On 2026-09-12 at 20:35 EDT the
//! public LCD stopped syncing at 2586840 while the chain went on to 2587288;
//! every transaction this machine signed for the next forty minutes went into
//! that node's mempool and was never gossiped — harvest, crew, all of it —
//! and the only trace was a hundred `code 19` and "not yet found" lines at
//! debug level. The app said nothing and kept spending.
//!
//! This module says something, once, and lets the loops that spend hold.
//!
//! **One figure.** The lag is the distance between the two heads *as they
//! stood when the node was last read*: the node's head, and the chain's head
//! at that same moment. It used to be "the chain's head now, less the node's
//! head whenever it was last read", and the node was only read by the Cluster
//! work pass (need-gated, so minutes apart): the figure climbed a block every
//! block between reads — 122, 151, 159, 236 on three screens at once — while
//! the verdict, settled only by that same pass, went on saying OK. Now the
//! status loop reads the node on its own minute ([`poll_in_background`]), the
//! pair is stored together, and every surface reads the same number until the
//! next read. Past [`lag_blocks`] the node is behind (Degraded); past
//! [`stall_blocks`] it is stalled (Stopped).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::telemetry::{tlog, Sev};

/// Blocks the node may trail the chain before it is called stalled: five
/// minutes of them, which is longer than any inclusion wait. Counted at the
/// chain's own pace, or a faster chain calls a healthy node stalled.
pub fn stall_blocks() -> u64 {
    (crate::chain_clock::blocks_in(300.0).round() as u64).max(60)
}
/// Blocks the node may trail before it is called behind: read together the
/// two heads are within a block or two, so 100 seconds of them is not noise.
pub fn lag_blocks() -> u64 {
    (crate::chain_clock::blocks_in(100.0).round() as u64).max(20)
}
/// The two heads are comparable only when read this close together: a live
/// head older than this at the moment the node answered is no pair.
const PAIR_MAX_SKEW_MS: u64 = 60 * 1000;
/// Node reads that failed in a row before it is said not to answer.
pub const UNANSWERED_AFTER: u64 = 3;
/// A head reading older than this is no reading at all.
const READING_MAX_AGE_MS: u64 = 10 * 60 * 1000;
const POLL_MS: u64 = 60 * 1000;

static LIVE_HEAD: AtomicU64 = AtomicU64::new(0);
static LIVE_AT_MS: AtomicU64 = AtomicU64::new(0);
static LCD_HEAD: AtomicU64 = AtomicU64::new(0);
static LCD_AT_MS: AtomicU64 = AtomicU64::new(0);
/// The chain's head, and when it was heard, at the moment the node's head
/// was read: the other half of the pair the lag is measured on.
static PAIR_LIVE: AtomicU64 = AtomicU64::new(0);
static PAIR_LIVE_AT_MS: AtomicU64 = AtomicU64::new(0);
/// Node reads that failed since the last one that answered.
static POLL_FAILS: AtomicU64 = AtomicU64::new(0);
static POLLING: AtomicBool = AtomicBool::new(false);
static LAST_POLL_MS: AtomicU64 = AtomicU64::new(0);
static STALLED: AtomicBool = AtomicBool::new(false);

/// The chain's head, from the consensus feed.
pub fn note_live_head(height: u64) {
    if height == 0 {
        return;
    }
    LIVE_HEAD.store(height, Ordering::Relaxed);
    LIVE_AT_MS.store(now_millis() as u64, Ordering::Relaxed);
}

/// The reactor node's last reported head and how old that reading is (ms);
/// `None` before the first poll.
pub fn lcd_head() -> Option<(u64, u64)> {
    let h = LCD_HEAD.load(Ordering::Relaxed);
    (h > 0).then(|| (h, (now_millis() as u64).saturating_sub(LCD_AT_MS.load(Ordering::Relaxed))))
}

/// The reactor node's head, from its own latest-block endpoint.
pub fn note_lcd_head(height: u64) {
    if height == 0 {
        return;
    }
    store_pair(height, LIVE_HEAD.load(Ordering::Relaxed), LIVE_AT_MS.load(Ordering::Relaxed), now_millis() as u64);
}

/// The node's head with the chain's head as it stood at that moment.
fn store_pair(lcd: u64, live: u64, live_at: u64, now: u64) {
    PAIR_LIVE.store(live, Ordering::Relaxed);
    PAIR_LIVE_AT_MS.store(live_at, Ordering::Relaxed);
    LCD_HEAD.store(lcd, Ordering::Relaxed);
    LCD_AT_MS.store(now, Ordering::Relaxed);
}

/// The verdict, pure: how far behind is the node, given both heads and how
/// old each reading is. `live` is the chain's head as it stood when the
/// node's head was read (the pair), so the figure does not climb between
/// reads. `None` when there is not enough to say: a head missing, a reading
/// too old, or the two read too far apart to compare.
pub fn lag_of(live: u64, live_at: u64, lcd: u64, lcd_at: u64, now: u64) -> Option<u64> {
    if live == 0 || lcd == 0 {
        return None;
    }
    if lcd_at.abs_diff(live_at) > PAIR_MAX_SKEW_MS {
        return None;
    }
    if now.saturating_sub(live_at) > READING_MAX_AGE_MS || now.saturating_sub(lcd_at) > READING_MAX_AGE_MS {
        return None;
    }
    Some(live.saturating_sub(lcd))
}

pub fn lcd_lag() -> Option<u64> {
    lag_of(
        PAIR_LIVE.load(Ordering::Relaxed),
        PAIR_LIVE_AT_MS.load(Ordering::Relaxed),
        LCD_HEAD.load(Ordering::Relaxed),
        LCD_AT_MS.load(Ordering::Relaxed),
        now_millis() as u64,
    )
}

/// Is the node we transact through too far behind to trust with a
/// transaction? Unknown is NOT stalled: with no reading, the loops run as
/// they always have.
pub fn lcd_stalled() -> bool {
    STALLED.load(Ordering::Relaxed)
}

/// The node's grade for a lag, pure: `ok`, `behind` (past [`lag_blocks`]) or
/// `stalled` (past [`stall_blocks`]); `unknown` with no lag to judge.
pub fn grade(lag: Option<u64>) -> &'static str {
    match lag {
        None => "unknown",
        Some(l) if l > stall_blocks() => "stalled",
        Some(l) if l > lag_blocks() => "behind",
        Some(_) => "ok",
    }
}

/// The node stopped answering its head: reads have failed in a row.
pub fn lcd_unanswered() -> bool {
    POLL_FAILS.load(Ordering::Relaxed) >= UNANSWERED_AFTER
}

/// `lag` is THE figure: the status row, Intel's Data page, `mcp_health` and
/// the Cluster bus all read it from here. `live_head` is the chain's head
/// now; `lag_live_head` the one the lag was measured against.
pub fn status() -> Value {
    let lag = lcd_lag();
    let lcd_at = LCD_AT_MS.load(Ordering::Relaxed);
    json!({
        "live_head": LIVE_HEAD.load(Ordering::Relaxed),
        "lcd_head": LCD_HEAD.load(Ordering::Relaxed),
        "lag": lag,
        "lag_live_head": PAIR_LIVE.load(Ordering::Relaxed),
        "state": grade(lag),
        "stalled": lcd_stalled(),
        "unanswered": lcd_unanswered(),
        "read_ms": if lcd_at > 0 { Some(lcd_at) } else { None },
        "behind_after": lag_blocks(),
        "stalled_after": stall_blocks(),
    })
}

/// The node's own minute: called from the status loop's tick (every few
/// seconds), it starts a read when one is due and none is in flight, and
/// never makes that loop wait on the node.
pub fn poll_in_background(app: &tauri::AppHandle) {
    let now = now_millis() as u64;
    if now.saturating_sub(LAST_POLL_MS.load(Ordering::Relaxed)) < POLL_MS {
        return;
    }
    if POLLING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        poll(&app, &CosmosClient::new()).await;
        POLLING.store(false, Ordering::SeqCst);
    });
}

/// Poll the node's head (rate-limited) and settle the verdict. Called from
/// a loop that already runs every few seconds; cheap when it is not time.
pub async fn poll(app: &tauri::AppHandle, client: &CosmosClient) {
    let now = now_millis() as u64;
    if now.saturating_sub(LAST_POLL_MS.load(Ordering::Relaxed)) < POLL_MS {
        return;
    }
    LAST_POLL_MS.store(now, Ordering::Relaxed);
    let header = client.lcd_get("/cosmos/base/tendermint/v1beta1/blocks/latest").await.ok().and_then(|v| v.pointer("/block/header").cloned()).unwrap_or_default();
    let h = header.get("height").and_then(|h| h.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| h.as_u64())).unwrap_or(0);
    if h > 0 {
        if let Some(t) = header.get("time").and_then(|t| t.as_str()).and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()) {
            crate::chain_clock::note_time(h, t.timestamp_millis() as f64);
        }
        POLL_FAILS.store(0, Ordering::Relaxed);
        note_lcd_head(h);
    } else {
        POLL_FAILS.fetch_add(1, Ordering::Relaxed);
    }
    settle(app);
}

/// Move the verdict, and say so exactly at the moments it changes.
fn settle(app: &tauri::AppHandle) {
    let lag = lcd_lag();
    let stalled_now = lag.map(|l| l > stall_blocks()).unwrap_or(false);
    let was = STALLED.swap(stalled_now, Ordering::Relaxed);
    if stalled_now && !was {
        let msg = format!(
            "the node this app transacts through is {} blocks behind the chain (node {}, chain {}); \
             transactions sent to it will not land — holding crew work until it catches up",
            lag.unwrap_or(0),
            LCD_HEAD.load(Ordering::Relaxed),
            LIVE_HEAD.load(Ordering::Relaxed)
        );
        tlog("chain", Sev::Warn, msg.clone());
        let _ = app;
        crate::mcp::feed::report(chain_line(&msg, true));
    } else if !stalled_now && was {
        let msg = "the node has caught up with the chain; transactions will land again".to_string();
        tlog("chain", Sev::Notice, msg.clone());
        crate::mcp::feed::report(chain_line(&msg, false));
    }
}

/// The node's state as a line: the record's voice about the chain link,
/// its door System › Health. A stall is important, the catch-up a notice.
pub fn chain_line(words: &str, stalled: bool) -> crate::mcp::feed::FeedLine {
    use crate::mcp::feed::{Actor, FeedLine, Ref, Severity};
    FeedLine::new(Actor::Registry, words)
        .about(Ref::system("chain", "Chain node"))
        .sev(if stalled { Severity::Important } else { Severity::Notice })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Behind by more than the window is stalled; a block or two is not;
    /// a stale reading of either head is no verdict at all.
    #[test]
    fn a_node_is_behind_only_when_both_heads_are_fresh() {
        let now = 1_000_000_000u64;
        assert_eq!(lag_of(2_587_288, now, 2_586_840, now, now), Some(448));
        assert!(lag_of(2_587_288, now, 2_586_840, now, now).unwrap() > stall_blocks());
        assert_eq!(lag_of(100, now, 99, now, now), Some(1));
        assert_eq!(lag_of(100, now, 100, now, now), Some(0));
        assert_eq!(lag_of(0, now, 100, now, now), None, "no live head, no verdict");
        assert_eq!(lag_of(100, now, 0, now, now), None, "no node head, no verdict");
        assert_eq!(lag_of(100, now - READING_MAX_AGE_MS - 1, 50, now, now), None, "a stale live reading is no reading");
        assert_eq!(lag_of(100, now, 50, now - READING_MAX_AGE_MS - 1, now), None, "a stale node reading is no reading");
        assert_eq!(lag_of(50, now, 100, now, now), Some(0), "a node ahead of the feed is not behind");
    }

    /// The two heads are a pair: a chain head heard long before (or after)
    /// the node answered says nothing about how far behind the node is.
    #[test]
    fn heads_read_too_far_apart_are_no_pair() {
        let now = 1_000_000_000u64;
        assert_eq!(lag_of(500, now - PAIR_MAX_SKEW_MS - 1, 100, now, now), None);
        assert_eq!(lag_of(500, now, 100, now - PAIR_MAX_SKEW_MS - 1, now), None);
        assert_eq!(lag_of(103, now - 4_000, 100, now, now), Some(3), "a few seconds apart is a pair");
    }

    /// 2026-12-11: the node was read at 4,124,637 and not again for minutes;
    /// the chain went on a block every 1.5 s and the screens said 160, 173,
    /// 187 blocks behind, each a different number, with the verdict OK. The
    /// figure is the pair's, so it holds until the node is read again.
    #[test]
    fn the_lag_does_not_climb_between_node_reads() {
        let now = now_millis() as u64;
        store_pair(4_124_637, 4_124_638, now, now);
        let first = lcd_lag();
        assert_eq!(first, Some(1));
        note_live_head(4_124_797);
        note_live_head(4_124_824);
        assert_eq!(lcd_lag(), first, "the chain moving on is not the node falling behind");
        assert_eq!(status()["lag"], 1);
        assert_eq!(status()["lag_live_head"], 4_124_638u64);
        assert_eq!(status()["state"], "ok");
        // The next read finds it truly behind: the figure moves then.
        let behind = stall_blocks() + 1;
        store_pair(4_124_824 - behind, 4_124_824, now, now);
        assert_eq!(lcd_lag(), Some(behind));
        assert_eq!(status()["state"], "stalled");
    }

    #[test]
    fn a_lag_is_graded_behind_then_stalled() {
        assert_eq!(grade(None), "unknown");
        assert_eq!(grade(Some(0)), "ok");
        assert_eq!(grade(Some(lag_blocks())), "ok");
        assert_eq!(grade(Some(lag_blocks() + 1)), "behind");
        assert_eq!(grade(Some(stall_blocks())), "behind");
        assert_eq!(grade(Some(stall_blocks() + 1)), "stalled");
        assert!(lag_blocks() < stall_blocks());
    }
}
