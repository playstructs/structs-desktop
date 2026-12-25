//! What the player was told, and what they would have been: every alert that
//! fired in the last week with the surfaces it reached, the ones switched off
//! included. Settings reads it back, so a switch can be judged by what it did.
//!
//! The day's own alarms (v0.24.0) are raised here too: a run about to break, a
//! day too short for its steps, and a depot of ours short of power.
use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::production;

const COMPONENT: &str = "told";
/// Two reports of one thing this close together are one alert: a raid reaches
/// the desktop by its channel and the windows by its row.
const SAME_MS: f64 = 120_000.0;
/// The Orders and agents write a line for everything they do: those are kept
/// here only when they interrupted.
const CHATTY: &[&str] = &["order_acted", "agent_acted"];

/// Keep one alert. `reached` is the surfaces it got to (`os`, `alert`, `hud`,
/// `sound`); none of them is an alert that is switched off.
pub fn note(row: &str, label: &str, words: &str, target: Option<&str>, reached: &[&str]) {
    if cfg!(test) || (reached.is_empty() && CHATTY.contains(&row)) {
        return;
    }
    crate::mcp::telemetry::tlog_kv(COMPONENT, crate::mcp::telemetry::Sev::Info, words, json!({ "row": row, "label": label, "target": target, "reached": reached }));
}

/// `(ts_ms, words, kv)` newest first → the log's rows, one per alert. Pure.
fn fold(rows: Vec<(f64, String, Value)>) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for (ts, words, kv) in rows {
        let (row, target) = (kv["row"].clone(), kv["target"].clone());
        let same = out.iter_mut().rev().take_while(|o| o["t_ms"].as_f64().unwrap_or(0.0) - ts <= SAME_MS).find(|o| {
            o["row"] == row && (o["target"] == target || o["target"].is_null() || target.is_null())
        });
        let Some(o) = same else {
            out.push(json!({ "t_ms": ts, "row": row, "label": kv["label"], "words": words, "target": target, "reached": kv["reached"] }));
            continue;
        };
        if o["target"].is_null() {
            (o["target"], o["words"]) = (target, json!(words));
        }
        let more: Vec<Value> = kv["reached"].as_array().into_iter().flatten().filter(|r| !o["reached"].as_array().is_some_and(|a| a.contains(r))).cloned().collect();
        if let Some(a) = o["reached"].as_array_mut() {
            a.extend(more);
        }
    }
    out
}

fn log_on(conn: &rusqlite::Connection, from: f64) -> Result<Value, String> {
    let mut st = conn.prepare("SELECT ts_ms, message, kv FROM events WHERE component = ?1 AND ts_ms >= ?2 ORDER BY ts_ms DESC, id DESC LIMIT 2000").map_err(|e| e.to_string())?;
    let rows: Vec<(f64, String, Value)> = st
        .query_map(rusqlite::params![COMPONENT, from], |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, Option<String>>(2)?)))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .filter_map(|(t, w, kv)| Some((t, w, serde_json::from_str(&kv?).ok()?)))
        .collect();
    let first: Option<f64> = conn.query_row("SELECT MIN(ts_ms) FROM events WHERE component = ?1", [COMPONENT], |r| r.get(0)).map_err(|e| e.to_string())?;
    Ok(json!({ "from_ms": from, "kept_since_ms": first, "rows": fold(rows) }))
}

/// `system_told({hours?})` → `{from_ms, kept_since_ms, rows: [{t_ms, row, label,
/// words, target, reached: [os|alert|hud|sound]}]}`, newest first. `reached` is
/// empty for an alert that is switched off; `kept_since_ms` is `null` before the
/// first one was ever kept.
#[tauri::command(rename_all = "snake_case")]
pub async fn system_told(hours: Option<f64>) -> Result<Value, String> {
    let from = now_millis() - hours.filter(|h| h.is_finite()).unwrap_or(24.0).clamp(1.0, 168.0) * 3_600_000.0;
    tokio::task::spawn_blocking(move || log_on(&crate::mcp::telemetry::read_conn()?, from)).await.map_err(|e| e.to_string())?
}

// ── The day's own alarms ────────────────────────────────────────────────────

/// How near midnight a run with something in its way is worth a word: long
/// enough to clear a planet or light a player, short enough that most have
/// cleared on their own.
const RUN_SECS: f64 = 2.0 * 3600.0;

/// What today is worth saying, `(row, words)`. Pure.
fn day_alarms(t: &crate::mcp::auto_harvest::Today) -> Vec<(&'static str, String)> {
    let n = |n: usize, one: &str| format!("{n} {one}{}", if n == 1 { "" } else { "s" });
    let left = if t.secs_left >= 3600.0 { format!("{:.1} h", t.secs_left / 3600.0) } else { format!("{} min", (t.secs_left / 60.0).max(1.0) as u64) };
    let mut out = Vec::new();
    let held = t.held[0] + t.held[1];
    if held > 0 && t.secs_left <= RUN_SECS {
        out.push(("run_at_risk", format!("{} cannot take today's step yet · {left} left", n(held, "run"))));
    }
    if let Some(m) = t.miss.as_ref().filter(|m| m.steps[0] + m.steps[1] > 0) {
        let ends = if m.runs > 0 { format!(" · {} would end", n(m.runs, "run")) } else { String::new() };
        out.push(("day_short", format!("{} will not fit today{ends} · {left} left", n(m.steps[0] + m.steps[1], "step"))));
    }
    out
}

/// Look every five minutes. A day's alarm is given once a day; a depot's once
/// for as long as it stays short.
pub fn start() {
    tauri::async_runtime::spawn(async {
        let mut short: std::collections::HashMap<String, u64> = Default::default();
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(300)).await;
            if crate::mcp::auto_harvest::get().enabled {
                let today = tokio::task::spawn_blocking(crate::mcp::auto_harvest::today_now).await.ok().flatten();
                // Before every player is read the count is short, not the day.
                if let Some(t) = today.filter(|t| t.unread == 0) {
                    for (row, words) in day_alarms(&t) {
                        crate::notifications::fire(row, &production::today().to_string(), &words, None, true);
                    }
                }
            }
            let Ok(now) = crate::mcp::depots::ours_short().await else { continue };
            short.retain(|id, _| now.iter().any(|d| &d.0 == id));
            for (id, mw, ships) in now {
                let since = *short.entry(id.clone()).or_insert_with(|| now_millis() as u64);
                let lose = if ships > 0 { format!(" · {ships} ship{} can be destroyed", if ships == 1 { "" } else { "s" }) } else { String::new() };
                let words = format!("Fleet Depot {id} is short {}{lose}", crate::mcp::tools::format::format_power(mw as f64));
                crate::notifications::fire("depot_power", &format!("{id}@{since}"), &words, Some(&id), true);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::auto_harvest::{Missed, Today};

    fn kv(row: &str, target: Option<&str>, reached: &[&str]) -> Value {
        json!({ "row": row, "label": row, "target": target, "reached": reached })
    }

    #[test]
    fn one_raid_told_twice_is_one_alert_that_reached_both() {
        let got = fold(vec![
            (100_000.0, "Raid on Vesk".into(), kv("raid_on_us", Some("2-9"), &["alert", "sound"])),
            (99_000.0, "Under attack".into(), kv("raid_on_us", None, &["os"])),
            (98_000.0, "Raid on Mull".into(), kv("raid_on_us", Some("2-8"), &[])),
        ]);
        assert_eq!(got.iter().map(|g| (g["words"].as_str().unwrap(), g["reached"].as_array().unwrap().len())).collect::<Vec<_>>(), [("Raid on Vesk", 3), ("Raid on Mull", 0)]);
        // The same thing an hour later is another alert.
        let far = fold(vec![(9_000_000.0, "a".into(), kv("day_short", None, &[])), (1.0, "b".into(), kv("day_short", None, &[]))]);
        assert_eq!(far.len(), 2);
    }

    #[test]
    fn a_held_run_is_said_only_near_midnight_and_a_short_day_whenever_it_is() {
        let t = |secs_left, held, miss: Option<Missed>| Today { secs_left, held: [held, 0], miss, ..Default::default() };
        assert!(day_alarms(&t(9.0 * 3600.0, 4, Some(Missed::default()))).is_empty(), "most clear by themselves");
        assert_eq!(day_alarms(&t(5400.0, 1, None)), [("run_at_risk", "1 run cannot take today's step yet · 1.5 h left".to_string())]);
        assert_eq!(day_alarms(&t(1800.0, 0, Some(Missed { steps: [3, 1], runs: 2 }))), [("day_short", "4 steps will not fit today · 2 runs would end · 30 min left".to_string())]);
        assert!(day_alarms(&t(1800.0, 0, None)).is_empty(), "nothing has been timed: nothing is known to miss");
    }
}
