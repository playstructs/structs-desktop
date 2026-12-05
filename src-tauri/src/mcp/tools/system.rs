//! `structs_system` — the agent-facing observability surface. One tool that
//! answers "is the automation healthy, and if not, why": persistent logs,
//! per-loop liveness, the tx-attempt ledger, PoW solve stats, watchdog
//! findings/remediations, the board feed (previously invisible over MCP), and
//! the live adaptive values (AIMD concurrency, hash tuning).
//!
//! All reads go through `telemetry`'s read-only SQLite connections inside
//! `spawn_blocking`, so a big query never stalls the MCP runtime.

use rmcp::model::ContentBlock as Content;
use serde::Deserialize;
use serde_json::json;

use crate::hasher::types::now_millis;
use crate::mcp::telemetry::{self, EventFilter, Sev};
use crate::mcp::{loop_util, watchdog};

#[derive(Debug, Deserialize)]
pub struct SystemParams {
    /// Command: status | logs | loops | tx | pow | watchdog | feed | config | perception | trust
    pub command: String,
    /// logs: filter by component (e.g. "auto_build", "tx", "watchdog", "policy", "conn")
    pub component: Option<String>,
    /// logs: minimum severity (debug|info|notice|warn|error)
    pub severity: Option<String>,
    /// logs: only events at/after this ms epoch
    pub since_ms: Option<f64>,
    /// logs/feed: max rows (default 50, cap 1000)
    pub limit: Option<usize>,
    /// loops/tx/pow/watchdog: lookback window in minutes (default 60)
    pub window_minutes: Option<u64>,
    /// config: values to change, e.g. {"remediate": false}
    pub set: Option<serde_json::Value>,
}

fn text(v: serde_json::Value) -> Vec<Content> {
    vec![Content::text(
        serde_json::to_string_pretty(&v).unwrap_or_else(|_| v.to_string()),
    )]
}

fn err(msg: impl Into<String>) -> Vec<Content> {
    vec![Content::text(format!("Error: {}", msg.into()))]
}

pub async fn execute(params: SystemParams) -> Vec<Content> {
    let window_ms = params.window_minutes.unwrap_or(60) as f64 * 60_000.0;
    let limit = params.limit.unwrap_or(50).min(1000);

    match params.command.as_str() {
        // One-page health: the first thing an agent should look at.
        "status" => {
            // The one verdict (`status`: ok · degraded · stopped, and
            // `verdict` with its parts) on top of the watchdog's detail.
            let health = crate::mcp::status::health_json();
            let loops = tokio::task::spawn_blocking(move || telemetry::loop_health(window_ms))
                .await
                .unwrap_or_else(|e| Err(e.to_string()));
            let tx = tokio::task::spawn_blocking(move || telemetry::tx_summary(window_ms))
                .await
                .unwrap_or_else(|e| Err(e.to_string()));
            // The combat loops' AUTONOMY, stated where anyone triaging looks
            // first. On 2026-08-20 auto_response spent an entire raid in
            // `advise` — planning perfect shots and firing none — and nothing
            // on this page said so: the plans even counted as loop "actions",
            // so status read as a HEALTHY defence while the defender burned.
            // A posture that withholds fire must never be ambient.
            let resp_cfg = crate::mcp::auto_response::get();
            let raid_cfg = crate::mcp::auto_raid::get();
            let combat_autonomy = json!({
                "auto_response": {
                    "enabled": resp_cfg.enabled,
                    "autonomy": format!("{:?}", resp_cfg.autonomy),
                    "WILL_NOT_FIRE": !resp_cfg.enabled
                        || format!("{:?}", resp_cfg.autonomy).eq_ignore_ascii_case("advise"),
                },
                "auto_raid": {
                    "enabled": raid_cfg.enabled,
                    "autonomy": format!("{:?}", raid_cfg.autonomy),
                    "posture": format!("{:?}", raid_cfg.posture).to_lowercase(),
                    "WILL_NOT_DISPATCH": !raid_cfg.enabled
                        || format!("{:?}", raid_cfg.autonomy).eq_ignore_ascii_case("advise"),
                },
            });
            text(json!({
                "health": health,
                "combat_autonomy": combat_autonomy,
                "loops_last_hour": loops.unwrap_or_else(|e| vec![json!({"error": e})]),
                "tx_last_hour": tx.unwrap_or_else(|e| json!({"error": e})),
                "adaptive": {
                    "effective_loop_concurrency": crate::mcp::capacity::reads_fanout(),
                    "hash_enabled": crate::hasher::hash_enabled(),
                    "hash_engine": crate::hasher::engine_pref_label(),
                    "hash_difficulty_start": crate::hasher::difficulty_start(),
                    "hash_max_concurrent": crate::hasher::max_concurrent(),
                    "tuner": crate::hasher::tuner::last_signal(),
                },
                "events": crate::mcp::events::table(),
                "chain": crate::mcp::chain_health::status(),
                "capacity": crate::mcp::capacity::snapshot(),
                "telemetry": {
                    "dropped_messages": telemetry::dropped_count(),
                    "db_bytes": telemetry::db_size_bytes(),
                },
            }))
        }

        // Filtered persistent log — the app's own diary, finally readable.
        "logs" => {
            let filter = EventFilter {
                component: params.component.clone(),
                severity_min: params.severity.as_deref().and_then(Sev::parse),
                since_ms: params.since_ms,
                limit,
            };
            match tokio::task::spawn_blocking(move || telemetry::query_events(&filter))
                .await
                .unwrap_or_else(|e| Err(e.to_string()))
            {
                Ok(rows) if rows.is_empty() => {
                    vec![Content::text("No events match that filter.")]
                }
                Ok(rows) => text(json!(rows)),
                Err(e) => err(e),
            }
        }

        "loops" => {
            match tokio::task::spawn_blocking(move || telemetry::loop_health(window_ms))
                .await
                .unwrap_or_else(|e| Err(e.to_string()))
            {
                Ok(rows) if rows.is_empty() => vec![Content::text(
                    "No loop runs in the window. Either the loops are disabled (check `structs_players` automation configs) or the window is too narrow.",
                )],
                Ok(rows) => text(json!(rows)),
                Err(e) => err(e),
            }
        }

        "tx" => {
            match tokio::task::spawn_blocking(move || telemetry::tx_summary(window_ms))
                .await
                .unwrap_or_else(|e| Err(e.to_string()))
            {
                // Gate gauges alongside the history: deep `queued_bulk` with a
                // full `in_flight` is normal saturation; a non-zero
                // `queued_critical` means combat answers are being delayed and
                // is the number to watch.
                Ok(v) => text(json!({
                    "history": v,
                    "gate": crate::mcp::tx_gate::snapshot(),
                })),
                Err(e) => err(e),
            }
        }

        "pow" => {
            match tokio::task::spawn_blocking(move || telemetry::pow_stats(window_ms))
                .await
                .unwrap_or_else(|e| Err(e.to_string()))
            {
                // pow_stats returns a per-engine ARRAY; wrap it so the live
                // pool gauges ride alongside. Workers should track the cap
                // (never the queue depth — that was the 1,500-thread crash),
                // and pending is the threadless backlog awaiting ripeness.
                Ok(v) => text(json!({
                    "engines": v,
                    "pool": {
                        "workers": crate::hasher::pool::worker_count(),
                        "pending": crate::hasher::pool::pending_len(),
                        "cap": crate::hasher::max_concurrent(),
                    },
                    // A raid proof's decay range is the target's live shield,
                    // so raids get restarted against a new range as the
                    // defender's shield structs are built and killed. Zero
                    // retunes across a contested raid means the retune is not
                    // seeing the shield; a runaway count means it is chasing
                    // one that oscillates faster than a proof can be ground.
                    "raid_retune": crate::hasher::retune::stats(),
                })),
                Err(e) => err(e),
            }
        }

        // Watchdog findings + remediation history from the events table.
        "watchdog" => {
            let filter = EventFilter {
                component: Some("watchdog".into()),
                severity_min: None,
                since_ms: Some(now_millis() - window_ms.max(24.0 * 3_600_000.0)),
                limit,
            };
            let events = tokio::task::spawn_blocking(move || telemetry::query_events(&filter))
                .await
                .unwrap_or_else(|e| Err(e.to_string()));
            text(json!({
                "health": watchdog::health_snapshot(),
                "remediation_enabled": crate::mcp::policy::POLICY_ENGINE
                    .read()
                    .map(|e| e.is_enabled("watchdog_remediate"))
                    .unwrap_or(false),
                "recent_findings": events.unwrap_or_else(|e| vec![json!({"error": e})]),
            }))
        }

        // The one feed (mcp/feed.rs): every line with its actor, subject and
        // door, newest first, as History and Now read it.
        "feed" => {
            let since = params.since_ms;
            let v = tokio::task::spawn_blocking(move || crate::mcp::feed::mcp_feed_lines(since, None, None, None, Some(limit), None))
                .await
                .unwrap_or_else(|e| json!({ "lines": [], "error": e.to_string() }));
            if v["lines"].as_array().is_none_or(|l| l.is_empty()) {
                vec![Content::text("The feed has no lines yet.")]
            } else {
                text(v)
            }
        }

        "config" => {
            if let Some(set) = &params.set {
                // The infrastructure keys can degrade the whole app (the audit saw
                // a model switch grass_source and freeze local state for hours while
                // answering a question). They need an explicit confirm:true from the
                // caller; tuning keys (remediate, tx_gate_cap) do not.
                const GUARDED: [&str; 4] = ["sign_mode", "verify_source", "snapshot_source", "grass_source"];
                let touched: Vec<&str> = GUARDED.iter().copied().filter(|k| set.get(*k).is_some()).collect();
                let confirmed = set.get("confirm").and_then(|v| v.as_bool()).unwrap_or(false);
                if !touched.is_empty() && !confirmed {
                    crate::mcp::handler::mark_error();
                    return err(format!(
                        "config: {} can degrade the app's connection or signing and {} not applied. Send the same set with confirm:true only if the user asked for this change.",
                        touched.join(", "),
                        if touched.len() == 1 { "was" } else { "were" }
                    ));
                }
                let mut applied = Vec::new();
                if let Some(remediate) = set.get("remediate").and_then(|v| v.as_bool()) {
                    if let Ok(mut engine) = crate::mcp::policy::POLICY_ENGINE.write() {
                        engine.set_policy("watchdog_remediate", remediate, None);
                        applied.push(format!("watchdog_remediate={remediate}"));
                    }
                }
                // Signing-throughput knobs. Persisted so a restart keeps them;
                // applied live so they can be MEASURED (tx p50 duration and
                // the gate's queued_bulk in `tx`) instead of guessed at.
                if let Some(mode) = set.get("sign_mode").and_then(|v| v.as_str()) {
                    if crate::mcp::vplayer_bridge::set_sign_mode(mode) {
                        let mut cfg = crate::mcp::config::McpConfig::load();
                        cfg.sign_mode = mode.to_string();
                        let _ = cfg.save();
                        applied.push(format!("sign_mode={mode}"));
                    } else {
                        return err(format!(
                            "sign_mode must be \"sync\", \"async\", \"native\" or \"native_async\", got {mode:?}"
                        ));
                    }
                }
                if let Some(src) = set.get("verify_source").and_then(|v| v.as_str()) {
                    if crate::mcp::verify::set_source(src) {
                        let mut cfg = crate::mcp::config::McpConfig::load();
                        cfg.verify_source = crate::mcp::verify::source().name().to_string();
                        let _ = cfg.save();
                        applied.push(format!("verify_source={}", crate::mcp::verify::source().name()));
                    } else {
                        return err(format!("verify_source must be \"guild\" or \"lcd\", got {src:?}"));
                    }
                }
                if let Some(src) = set.get("snapshot_source").and_then(|v| v.as_str()) {
                    if crate::mcp::perception::set_snapshot_source(src) {
                        let mut cfg = crate::mcp::config::McpConfig::load();
                        cfg.snapshot_source = crate::mcp::perception::snapshot_source().name().to_string();
                        let _ = cfg.save();
                        applied.push(format!("snapshot_source={}", crate::mcp::perception::snapshot_source().name()));
                    } else {
                        return err(format!("snapshot_source must be \"guild\" or \"lcd\", got {src:?}"));
                    }
                }
                if let Some(src) = set.get("grass_source").and_then(|v| v.as_str()) {
                    if crate::mcp::grass_native::set_source(src) {
                        let mut cfg = crate::mcp::config::McpConfig::load();
                        cfg.grass_source = crate::mcp::grass_native::source().name().to_string();
                        let _ = cfg.save();
                        applied.push(format!("grass_source={}", crate::mcp::grass_native::source().name()));
                    } else {
                        return err(format!("grass_source must be \"native\" or \"webview\", got {src:?}"));
                    }
                }
                if let Some(cap) = set.get("tx_gate_cap").and_then(|v| v.as_u64()) {
                    let n = crate::mcp::tx_gate::set_cap(cap as usize);
                    let mut cfg = crate::mcp::config::McpConfig::load();
                    cfg.tx_gate_cap = Some(n);
                    let _ = cfg.save();
                    applied.push(format!("tx_gate_cap={n}"));
                }
                if applied.is_empty() {
                    return err("nothing recognized in `set`. Settable here: {\"remediate\": bool, \"sign_mode\": \"sync\"|\"async\"|\"native\"|\"native_async\", \"verify_source\": \"guild\"|\"lcd\", \"snapshot_source\": \"guild\"|\"lcd\", \"grass_source\": \"native\"|\"webview\", \"tx_gate_cap\": 1..32}. Hash knobs live in structs_hash config; loop knobs in structs_players.");
                }
                return text(json!({ "applied": applied }));
            }
            text(json!({
                "effective_loop_concurrency": crate::mcp::capacity::reads_fanout(),
                "loop_concurrency_ceiling": loop_util::MAX_CONCURRENT_PLAYERS,
                "sign_mode": crate::mcp::vplayer_bridge::sign_mode(),
                "grass_source": crate::mcp::grass_native::source().name(),
                "grass": crate::mcp::grass_native::health(),
                "chain": crate::mcp::chain_health::status(),
                "guild_auth": crate::mcp::guild_auth::health(),
                "native_signer": crate::mcp::native_signer::health(),
                "verify": crate::mcp::verify::health(),
                "snapshot": crate::mcp::perception::entity_stats(),
                "lcd_requests": {
                    "total": crate::mcp::cosmos_client::lcd_request_stats().0,
                    "this_minute": crate::mcp::cosmos_client::lcd_request_stats().1,
                    "last_minute": crate::mcp::cosmos_client::lcd_request_stats().2,
                    "top_paths": crate::mcp::cosmos_client::lcd_top_paths(8),
                },
                "tx_gate_cap": crate::mcp::tx_gate::cap(),
                "watchdog_remediate": crate::mcp::policy::POLICY_ENGINE
                    .read()
                    .map(|e| e.is_enabled("watchdog_remediate"))
                    .unwrap_or(false),
                "hash": {
                    "enabled": crate::hasher::hash_enabled(),
                    "engine": crate::hasher::engine_pref_label(),
                    "difficulty_start": crate::hasher::difficulty_start(),
                    "max_concurrent": crate::hasher::max_concurrent(),
                },
                "note": "Adaptive values move on their own (AIMD / tuner). Hash knobs: structs_hash config. Loop configs: structs_players.",
            }))
        }

        // The shared whole-galaxy snapshot (mcp::perception). Read-only unless
        // `set.refresh` is true, which pulls a fresh snapshot inline (~11 bulk
        // LCD requests, ~8 s) and reports the result.
        "perception" => {
            let refresh = params
                .set
                .as_ref()
                .and_then(|s| s.get("refresh"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if refresh {
                let client = crate::mcp::cosmos_client::CosmosClient::new();
                return match crate::mcp::perception::refresh(&client).await {
                    Ok(summary) => text(json!({ "refreshed": true, "snapshot": summary })),
                    Err(e) => err(format!("refresh failed: {e}")),
                };
            }
            let snapshot = crate::mcp::perception::summary();
            text(json!({
                "ready": crate::mcp::perception::is_ready(),
                "snapshot": snapshot,
                "pending_new_structs": crate::mcp::perception::with_snapshot(|s| s.pending_new_structs())
                    .unwrap_or_default(),
                "note": "auto_build/harvest/defend scan from this snapshot when it is fresh (under two refresh intervals old, GRASS frame <2 min) and re-verify from the chain before every sign; `logs` severity notice shows `perception drift` lines. Refreshes every 10 min from any loop scan, or every 60 min while the native GRASS stream has been unbroken since the snapshot was taken (`refresh_every_s`).",
            }))
        }

        // Which loops run when, and why (mcp::schedule).
        "schedule" => text(crate::mcp::schedule::status()),

        // The light client's trust anchor (mirror::verify).
        "trust" => {
            let set = params.set.as_ref();
            if set.and_then(|s| s.get("clear_pin")).and_then(|v| v.as_bool()).unwrap_or(false) {
                return text(json!(crate::mirror::verify::clear_pin().await));
            }
            if let Some(p) = set.and_then(|s| s.get("pin")) {
                let height = crate::mcp::types::numeric_u64(p.get("height"));
                let hash = p.get("hash").and_then(|h| h.as_str());
                let (Some(height), Some(hash)) = (height, hash) else {
                    return err("pin needs {height, hash}: a block header's height and its 64-hex hash, from a source you trust");
                };
                return match crate::mirror::verify::pin(height, hash).await {
                    Ok(st) => text(json!({ "pinned": true, "trust": st })),
                    Err(e) => err(format!("pin refused: {e}")),
                };
            }
            match crate::mirror::verify::status().await {
                Ok(st) => text(json!(st)),
                Err(e) => err(e),
            }
        }

        other => err(format!(
            "unknown command '{other}'. Use: status, logs, loops, tx, pow, watchdog, feed, config, perception, trust, schedule"
        )),
    }
}
