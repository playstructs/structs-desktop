use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::RwLock;

/// Ring capacity. The stream is the main way an operator watches the world,
/// and 1000 was under ten minutes of scrollback on a busy guild — raised so
/// the pop-out window is worth leaving open. Each event is a few hundred
/// bytes of JSON, so this is single-digit MB.
const MAX_EVENTS: usize = 2000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameEvent {
    pub category: String,
    pub subject: String,
    pub detail: serde_json::Value,
    pub timestamp: f64,
}

pub static EVENT_BUFFER: std::sync::LazyLock<RwLock<VecDeque<GameEvent>>> =
    std::sync::LazyLock::new(|| RwLock::new(VecDeque::with_capacity(MAX_EVENTS)));

pub fn push_event(event: GameEvent) {
    let mut buffer = EVENT_BUFFER.write().unwrap();
    if buffer.len() >= MAX_EVENTS {
        buffer.pop_front();
    }
    buffer.push_back(event);
}

/// Recent events, newest last.
///
/// `subject_token` matches a WHOLE dot-delimited segment of the subject, never a
/// substring. This used to be `subject_contains` doing `subject.contains(sub)`,
/// which is the trap that has bitten this codebase repeatedly: an id is a prefix
/// of every longer id in its decade, so filtering on `1-195` also returns
/// `1-1950`…`1-1959`, and filtering on `2-422` returns `2-4228`. No caller
/// relied on the substring behaviour, so the semantics are simply exact now.
pub fn get_recent(count: usize, category: Option<&str>, subject_token: Option<&str>) -> Vec<GameEvent> {
    let buffer = EVENT_BUFFER.read().unwrap();
    buffer
        .iter()
        .rev()
        .filter(|e| {
            if let Some(cat) = category {
                if e.category != cat {
                    return false;
                }
            }
            if let Some(tok) = subject_token {
                if !crate::mcp::types::Subject::parse(&e.subject).has_token(tok) {
                    return false;
                }
            }
            true
        })
        .take(count)
        .cloned()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect()
}

pub fn get_categories() -> Vec<String> {
    let buffer = EVENT_BUFFER.read().unwrap();
    let mut cats: Vec<String> = buffer
        .iter()
        .map(|e| e.category.clone())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    cats.sort();
    cats
}

// ── Tauri Commands ──

#[tauri::command]
pub async fn push_game_event(app: tauri::AppHandle, event: GameEvent) -> Result<(), String> {
    // The webview tap is the FALLBACK path. While the native NATS subscriber
    // (mcp/grass_native.rs) is live, every frame it forwards is a duplicate
    // of one Rust already ingested — except `tx_settled`, which the webview's
    // signer produces and nothing else can deliver.
    if event.category != "tx_settled" && crate::mcp::grass_native::authoritative() {
        crate::mcp::grass_native::note_webview_suppressed();
        return Ok(());
    }
    crate::mcp::grass_native::ingest_resolving(&app, event);
    Ok(())
}

/// One GRASS event into everything that consumes the stream: the durable
/// telemetry copy, the perception snapshot, settlement checks, the combat
/// nudge, the in-memory ring, name enrichment, and the GRASS page relay.
/// Shared by the native subscriber and the webview tap.
pub fn ingest(app: &tauri::AppHandle, event: GameEvent) {
    // Durable copy FIRST, and unconditionally — including `block` heartbeats.
    // The in-memory ring below is a working set (2000 entries = minutes at
    // fleet scale); this is the 7-day record that a support bundle carries.
    crate::mcp::telemetry::record_grass(&event.category, &event.subject, &event.detail);

    // The event log, kept for good and keyed so the API can fill what the
    // stream misses (mcp/history.rs).
    crate::mcp::history::on_grass(&event.category, &event.subject, &event.detail);

    // Fold the delta into the shared perception snapshot (a no-op until one
    // has been taken). The webapp subscribes `structs.>`, so every grid /
    // status / health / defense / move change in the galaxy passes here —
    // this is what keeps the bulk snapshot current between refreshes.
    crate::mcp::perception::on_grass(&event.category, &event.subject, &event.detail);

    // Alpha balances: ledger frames are deltas, kept against a height-stamped
    // base (mcp/ledger.rs) so the roster and auto_sweep need no balance reads.
    crate::mcp::ledger::on_grass(&event.subject, &event.detail);

    // A DROPPED settlement is the most dangerous event in the system and used
    // to be the quietest. The signing bridge acks "queued" the moment a message
    // is accepted — it must, because charge-gated messages settle minutes later
    // — so `tx_attempts` records success for a tx that may never reach the
    // chain. When the real receipt finally arrives as `tx_settled`, a failure
    // was going only to the webview console. That is the same blind spot that
    // hid 15 days of futile mining; surface it loudly instead.
    if event.category == "tx_settled" {
        note_failed_settlement(app, &event);
    }

    // An invite, request or its answer: refresh the cards that show it and
    // tell the people it concerns (guild_membership.rs decides who).
    if event.category == crate::mcp::guild_membership::CATEGORY {
        crate::mcp::guild_membership::on_grass(app, &event);
    }

    // The attributed feed: a raid on us folds to one THEM line, hits on our
    // structs are THEM, a request to our guild is GUILD (mcp/feed.rs).
    crate::mcp::feed::on_grass(&event);

    // The player's own row, guild included: a join from anywhere (this app,
    // another device, an approval or a kick) moves their connection with them.
    if event.category == "player_consensus" {
        crate::guild_directory::on_player_frame(app, &event.detail);
        crate::matrix::directory::note_player_frame(&event.detail);
    }
    // A guild re-published its guild.json: the directory's listing is old.
    if event.category == "guild_meta" {
        crate::guild_directory::on_guild_meta_frame();
    }

    // ── Combat events preempt the response cadence. ──
    // auto_response rides the sync tick at a 20 s internal cadence until it is
    // watching a raid, so the WORST-case gap between a raid arming and the first
    // defensive shot was a full scan interval — most of the 33 s seize lock
    // spent not knowing. The event that opens a fight is right here in our
    // hands: force a tick the moment one arrives. `tick` self-collapses
    // (RUNNING guard) and re-resolves everything from state, so a spurious
    // nudge on someone else's battle costs one ~100 ms no-op scan. Debounced
    // so a volley of health events during an exchange nudges once, not
    // per-shot; the normal cadence remains as the floor underneath.
    if matches!(
        event.category.as_str(),
        "raid_status" | "struct_attack" | "struct_health" | "fleet_arrive"
    ) {
        use std::sync::atomic::{AtomicU64, Ordering};
        static LAST_COMBAT_NUDGE_MS: AtomicU64 = AtomicU64::new(0);
        let now = crate::hasher::types::now_millis() as u64;
        let prev = LAST_COMBAT_NUDGE_MS.load(Ordering::Relaxed);
        if now.saturating_sub(prev) > 2_000
            && LAST_COMBAT_NUDGE_MS
                .compare_exchange(prev, now, Ordering::SeqCst, Ordering::Relaxed)
                .is_ok()
        {
            let app_nudge = app.clone();
            tauri::async_runtime::spawn(async move {
                crate::mcp::auto_response::tick(&app_nudge, true).await;
            });
        }
    }

    // ── A raid proof's decay range IS the target planet's shield. ──
    // `difficulty_target` is captured once into an immutable `TaskParams`, so
    // a proof that starts grinding is frozen against a number that keeps
    // moving: a defender who builds or onlines a contributor raises the
    // chain's requirement above ours and every solve from then on is a
    // guaranteed `work failure`, while a contributor destroyed (often by our
    // own siege — auto_raid::shield_grind_round shoots them for exactly this
    // reason) lowers it and we keep grinding the harder curve for nothing.
    // Retune here rather than on the loop cadence: the frame that moved the
    // shield is right in our hands. Hooked AFTER `perception::on_grass` above,
    // so the snapshot already carries the new value and its write lock is
    // released before we touch the task registry and the hasher pool.
    if event.category == "shield_change" {
        if let Some(planet) = event.detail.get("planet_id").and_then(|v| v.as_str()) {
            crate::hasher::retune::note_shield_change(app, planet);
        }
    }

    // `block` ticks (~every 6s) are RELAY-ONLY: buffered they'd drown the
    // 1000-entry ring (and every policy/threat scan over it) within the hour,
    // but the GRASS page wants the heartbeat.
    if event.category != "block" {
        push_event(event.clone());
    }
    // Queue background name lookups for any ids this event mentions (cheap
    // scan; fetches spawn; resolved names push to the board as grass-lookups).
    crate::mcp::enrich::note_event(app, &event);
    // The block heartbeat: advance the head every loop and window reads
    // charge against, and tell the raid windows so their batteries move per
    // block the way the game's do.
    if event.category == "block" {
        let height = event
            .detail
            .get("height")
            .and_then(|h| h.as_u64().or_else(|| h.as_f64().map(|f| f as u64)).or_else(|| h.as_str().and_then(|s| s.parse().ok())))
            .unwrap_or(0);
        crate::game_state::note_block(height);
        crate::mcp::spectator::note_block(app, height);
    }
    // Route live deltas to any open spectator window watching this planet. A
    // no-op (and near-free) unless Raid View is enabled AND a window is up.
    crate::mcp::spectator::note_event(app, &event);
    // Per-block sampling for the Game Stats window. Counter math only; the
    // per-block push inside is gated on that window existing.
    crate::mcp::game_stats::note_event(app, &event);
    // Kills and losses for the Replication card's K/D, from the same volley
    // frames the achievements fold reads — counted live, never re-walked.
    crate::mcp::rates::on_grass(&event);
    // Live-relay to the board windows' GRASS views when they exist. A board
    // closing mid-emit is a benign race: the event is already in the ring
    // for the next back-fill.
    crate::mcp::web_board::emit_board(app, "grass-event", &event);
}

/// Did this settlement fail to land?
///
/// The vocabulary is the webapp's `TX_STATUS`
/// (`structs-webapp/src/js/models/SigningTransaction.js`): `queued`,
/// `in_flight`, `succeeded`, `dropped`, `cancelled` — of which the last three
/// are terminal. Transcribed rather than guessed: an earlier version of this
/// allow-listed "success"/"settled"/"confirmed", none of which the queue ever
/// emits, so every SUCCESSFUL transaction was reported as a failure.
///
/// Non-terminal statuses are NOT failures — they simply have not finished, and
/// the real receipt arrives in a later event.
fn settlement_failed(status: &str, code: Option<i64>, error: Option<&str>) -> bool {
    match status {
        "succeeded" => {
            // Terminal-good, but the chain can still have rejected the message
            // inside a delivered tx (non-zero code carries the reason).
            code.is_some_and(|c| c != 0) || error.is_some_and(|e| !e.is_empty())
        }
        "dropped" | "cancelled" => true,
        // queued / in_flight / anything unrecognised: not yet settled.
        _ => false,
    }
}

/// Log + surface a settlement that did not land. Ledgered as a real tx failure
/// so `structs_system tx` and the board's Transactions page stop reporting a
/// success that never happened.
fn note_failed_settlement(app: &tauri::AppHandle, event: &GameEvent) {
    let d = &event.detail;
    let status = d.get("status").and_then(|v| v.as_str()).unwrap_or("unknown");
    let code = d.get("code").and_then(|v| v.as_i64());
    let error = d.get("error").and_then(|v| v.as_str());
    if !settlement_failed(status, code, error) {
        return;
    }
    let action = d
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or(&event.subject);
    let reason = error
        .or_else(|| d.get("rawLog").and_then(|v| v.as_str()))
        .unwrap_or(status);
    let msg = format!("{action} did NOT land: {reason}");
    // The settlement names nobody: its broadcast's own ledger row says who signed.
    let hash = d.get("transactionHash").and_then(|v| v.as_str());
    let origin = hash.and_then(crate::mcp::telemetry::context_of_tx);

    crate::mcp::telemetry::record_tx_attempt(crate::mcp::telemetry::TxAttemptRow {
        ts_ms: crate::hasher::types::now_millis(),
        context: format!("settle:{action}"),
        action: action.to_string(),
        player_id: None,
        attempt: 1,
        outcome: "settle_failed",
        tx_hash: hash.map(String::from),
        code,
        raw_error: Some(reason.to_string()),
        translated: Some(msg.clone()),
        duration_ms: 0.0,
    });
    crate::mcp::telemetry::tlog("tx", crate::mcp::telemetry::Sev::Warn, &msg);
    let _ = app;
    crate::mcp::feed::report(settle_line(action, reason, code, origin.as_deref()));
}

/// A transaction that was sent and did not land, as its signer's line:
/// `Start a build did not land · out of gas`, the chain's words under ⋯
/// (routed as a signing failure), its door System's signing view. `origin` is
/// the context it was signed under; without one it came from the game window,
/// and is YOU's.
pub fn settle_line(action: &str, reason: &str, code: Option<i64>, origin: Option<&str>) -> crate::mcp::feed::FeedLine {
    use crate::mcp::feed::{Actor, FeedLine, Ref, Severity};
    let what = crate::mcp::feed::act_words(action);
    let (actor, order) = origin.map_or((Actor::You, None), |c| crate::mcp::feed::actor_of(c, None));
    let why = crate::mcp::feed::short_words(&crate::mcp::signed::same_reason(reason));
    let why = why.strip_prefix(char::is_uppercase).map_or(why.clone(), |rest| format!("{}{rest}", why[..1].to_lowercase()));
    let words = format!("{what} did not land · {why}");
    let mut l = match order {
        Some(name) => FeedLine::order(&name, words),
        None => FeedLine::new(actor, words),
    }
        .about(Ref::system("signing", "Signing"))
        .sev(Severity::Notice);
    l.more = Some(serde_json::json!({ "code": code, "words": reason }));
    // Whoever signed it: an Order's line would file itself under routine work.
    l.route = Some(crate::mcp::feed::Route::SigningFailed);
    l
}

/// Back-fill for the board GRASS page: newest events (oldest→newest order for
/// direct newest-first insertion client-side) plus the distinct-category list
/// for the filter dropdown. Read-only — unguarded, like the other board reads.
#[tauri::command(async)]
pub fn mcp_grass_recent(limit: Option<usize>, category: Option<String>) -> serde_json::Value {
    serde_json::json!({
        "events": get_recent(limit.unwrap_or(500).min(MAX_EVENTS), category.as_deref(), None),
        "categories": get_categories(),
        "lookups": crate::mcp::enrich::lookups_json(),
    })
}

/// The FEED card's pulse band. One bucket per hour over `hours` (default 48),
/// read from the durable 7-day table rather than the ring — the ring is about
/// thirty minutes.
#[tauri::command]
pub async fn mcp_grass_pulse(hours: Option<usize>) -> Result<serde_json::Value, String> {
    let hours = hours.unwrap_or(48);
    let buckets = tokio::task::spawn_blocking(move || crate::mcp::telemetry::grass_pulse(hours))
        .await
        .map_err(|e| e.to_string())??;
    Ok(serde_json::json!({ "hours": hours, "buckets": buckets }))
}

/// Durable frames in a window — what the FEED card loads when the player
/// clicks an hour on the pulse. Oldest→newest, same row shape as
/// `mcp_grass_recent`, with the name lookups the tape needs to render ids.
#[tauri::command]
pub async fn mcp_grass_history(
    since_ms: f64,
    until_ms: Option<f64>,
    categories: Option<Vec<String>>,
    limit: Option<usize>,
) -> Result<serde_json::Value, String> {
    let cats = categories.unwrap_or_default();
    let limit = limit.unwrap_or(500);
    let events = tokio::task::spawn_blocking(move || {
        crate::mcp::telemetry::grass_history(since_ms, until_ms, &cats, limit)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(serde_json::json!({
        "events": events,
        "lookups": crate::mcp::enrich::lookups_json(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Statuses are TX_STATUS from the webapp's SigningTransaction model:
    // queued | in_flight | succeeded | dropped | cancelled.

    #[test]
    fn dropped_settlements_are_flagged() {
        // The exact shape that silently swallowed five allocation attempts:
        // bridge acked "queued", then the encoder rejected the message.
        assert!(settlement_failed("dropped", None, Some("Error: invalid int32: NaN")));
        assert!(settlement_failed("cancelled", None, None));
        // Delivered, but the chain rejected the message inside it.
        assert!(settlement_failed("succeeded", Some(11), None));
        assert!(settlement_failed("succeeded", None, Some("insufficient funds")));
    }

    #[test]
    fn genuine_settlements_are_not_flagged() {
        // REGRESSION: "succeeded" is the queue's real success value. Allow-
        // listing invented names ("success"/"settled") flagged every good tx.
        assert!(!settlement_failed("succeeded", Some(0), None));
        assert!(!settlement_failed("succeeded", None, None));
        assert!(!settlement_failed("succeeded", Some(0), Some("")));
    }

    #[test]
    fn in_flight_is_not_a_failure() {
        // Non-terminal: the receipt simply has not arrived yet. Treating these
        // as failures would fire a warning for every transaction submitted.
        assert!(!settlement_failed("queued", None, None));
        assert!(!settlement_failed("in_flight", None, None));
        assert!(!settlement_failed("unknown", None, None));
    }
}
