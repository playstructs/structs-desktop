//! G2 (app round 5): each device's activity over the last 14 days, recorded
//! here because the guild keeps only the latest moment.
//!
//! The guild's record of a player's addresses (`r2_reads::device_meta`) has
//! one `block_time` per address: when it last acted. Every reading of it
//! (each `mcp_devices`, and a slow timer) is written down as an observation
//! `(used_ms, seen_ms)`: the device acted at `used_ms` and not again until
//! `seen_ms`. From those a day is
//!
//! * USED when an observed last use falls in it (`uses` = the distinct uses
//!   seen, a lower bound),
//! * NOT USED when one observation's quiet span covers the whole day (today:
//!   up to the latest reading),
//! * NOT OBSERVED otherwise (the app was closed, or the device acted again
//!   before a reading saw the quiet): a gap, never a zero.
//!
//! Stored in `cache/device_activity.json`, keyed by the player and a hash of
//! the address; the address itself is never written there.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;

const CACHE_NAME: &str = "device_activity";
pub const DAY_MS: i64 = 86_400_000;
pub const DAYS: usize = 14;
const KEEP_MS: f64 = 30.0 * DAY_MS as f64;
const TIMER_S: u64 = 30 * 60;
const START_DELAY_S: u64 = 120;

/// One reading of a device's last use.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Obs {
    pub used_ms: f64,
    pub seen_ms: f64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    /// When this install began recording.
    pub since_ms: f64,
    /// `<player>:<address hash>` → readings, oldest first.
    pub devices: BTreeMap<String, Vec<Obs>>,
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| {
    let mut s: Store = crate::mcp::cache_store::load(CACHE_NAME).unwrap_or_default();
    if s.since_ms <= 0.0 {
        s.since_ms = now_millis();
    }
    Mutex::new(s)
});

/// The store's key for a device: the player and the first 16 hex of the
/// address's SHA-256.
pub fn key_of(player: &str, address: &str) -> String {
    let h = Sha256::digest(address.trim().as_bytes());
    let hex: String = h.iter().take(8).map(|b| format!("{b:02x}")).collect();
    format!("{player}:{hex}")
}

/// Pure: write one reading down. The same last use read again moves its
/// quiet span on; a new one is a new observation. Answers whether it changed.
pub fn note(list: &mut Vec<Obs>, used_ms: f64, seen_ms: f64) -> bool {
    if !(used_ms > 0.0) || !(seen_ms > 0.0) {
        return false;
    }
    let seen_ms = seen_ms.max(used_ms);
    if let Some(o) = list.iter_mut().find(|o| (o.used_ms - used_ms).abs() < 1_000.0) {
        if seen_ms > o.seen_ms {
            o.seen_ms = seen_ms;
            return true;
        }
        return false;
    }
    list.push(Obs { used_ms, seen_ms });
    list.sort_by(|a, b| a.used_ms.partial_cmp(&b.used_ms).unwrap_or(std::cmp::Ordering::Equal));
    true
}

/// Pure: the last `n` UTC days ending today, oldest first: `Some(uses)` for a
/// day observed (0 = observed, not used), `None` for a day not observed.
pub fn days_of(list: &[Obs], now: f64, n: usize) -> Vec<(i64, Option<u32>)> {
    let today = (now as i64).div_euclid(DAY_MS) * DAY_MS;
    let latest = list.iter().map(|o| o.seen_ms).fold(0.0, f64::max);
    (0..n as i64)
        .rev()
        .map(|back| {
            let start = today - back * DAY_MS;
            let (s, e) = (start as f64, (start + DAY_MS) as f64);
            let uses = list.iter().filter(|o| o.used_ms >= s && o.used_ms < e).count() as u32;
            if uses > 0 {
                return (start, Some(uses));
            }
            // Today runs only to the latest reading.
            let end = e.min(now).min(if back == 0 { latest } else { e });
            let quiet = end > s && list.iter().any(|o| o.used_ms < s && o.seen_ms >= end);
            (start, quiet.then_some(0))
        })
        .collect()
}

/// The strip for one device as `mcp_devices` carries it.
pub fn strip_json(list: &[Obs], now: f64, since_ms: f64) -> Value {
    let days: Vec<Value> = days_of(list, now, DAYS)
        .into_iter()
        .map(|(start, u)| json!({ "start_ms": start, "used": u.map(|x| x > 0), "uses": u }))
        .collect();
    let first = list.iter().map(|o| o.seen_ms).fold(f64::INFINITY, f64::min);
    json!({ "days": days, "since_ms": if first.is_finite() { first.min(now) } else { since_ms }, "span_days": DAYS })
}

/// Record a reading of `player`'s devices: address → last used (ms).
pub fn observe(player: &str, readings: &[(String, Option<f64>)], now: f64) {
    if player.is_empty() || readings.is_empty() {
        return;
    }
    let mut s = STORE.lock().unwrap_or_else(|p| p.into_inner());
    let mut changed = false;
    for (addr, used) in readings {
        if addr.is_empty() {
            continue;
        }
        let list = s.devices.entry(key_of(player, addr)).or_default();
        if let Some(u) = used {
            changed |= note(list, *u, now);
        }
        let before = list.len();
        list.retain(|o| o.seen_ms > now - KEEP_MS);
        changed |= list.len() != before;
    }
    if changed {
        crate::mcp::cache_store::save_in_background(CACHE_NAME, s.clone());
    }
}

/// The 14-day strip of one device.
pub fn strip(player: &str, address: &str, now: f64) -> Value {
    let s = STORE.lock().unwrap_or_else(|p| p.into_inner());
    let empty = Vec::new();
    let list = s.devices.get(&key_of(player, address)).unwrap_or(&empty);
    strip_json(list, now, s.since_ms)
}

/// Read the signed-in player's devices from the guild and write them down.
async fn read_once() {
    let player = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    if !player.starts_with("1-") {
        return;
    }
    if let Ok(meta) = crate::mcp::r2_reads::device_meta(&player).await {
        let readings: Vec<(String, Option<f64>)> = meta.into_iter().map(|(a, (_, last))| (a, last)).collect();
        observe(&player, &readings, now_millis());
    }
}

/// The slow timer: a reading every 30 minutes, so quiet days are seen even
/// when nobody opens Devices.
pub fn spawn() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(std::time::Duration::from_secs(START_DELAY_S)).await;
        loop {
            read_once().await;
            tokio::time::sleep(std::time::Duration::from_secs(TIMER_S)).await;
        }
    });
}

/// For `mcp_devices`: record this reading, then answer address → strip.
pub fn record_and_strips(player: &str, meta: &HashMap<String, (Option<&'static str>, Option<f64>)>, addresses: &[String]) -> HashMap<String, Value> {
    let now = now_millis();
    let readings: Vec<(String, Option<f64>)> = meta.iter().map(|(a, (_, last))| (a.clone(), *last)).collect();
    observe(player, &readings, now);
    addresses.iter().map(|a| (a.clone(), strip(player, a, now))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const D: f64 = DAY_MS as f64;

    #[test]
    fn the_key_hides_the_address_and_keeps_players_apart() {
        let k = key_of("1-5", "structs1abcdefghijkl");
        assert!(!k.contains("structs1"));
        assert_eq!(k.len(), "1-5:".len() + 16);
        assert_ne!(k, key_of("1-6", "structs1abcdefghijkl"));
        assert_eq!(k, key_of("1-5", " structs1abcdefghijkl "));
    }

    #[test]
    fn the_same_last_use_moves_its_quiet_span_and_a_new_one_is_added() {
        let mut l = Vec::new();
        assert!(note(&mut l, 100_000.0, 200_000.0));
        assert!(note(&mut l, 100_000.0, 300_000.0));
        assert!(!note(&mut l, 100_200.0, 250_000.0), "an older reading of the same use changes nothing");
        assert!(note(&mut l, 400_000.0, 500_000.0));
        assert_eq!(l, vec![Obs { used_ms: 100_000.0, seen_ms: 300_000.0 }, Obs { used_ms: 400_000.0, seen_ms: 500_000.0 }]);
        assert!(!note(&mut l, 0.0, 600_000.0), "no last use, nothing to note");
    }

    #[test]
    fn a_day_is_used_quiet_or_not_observed() {
        let now = 20.0 * D + 12.0 * 3_600_000.0; // midday, day 20
        // Used on day 15 at noon; readings until day 18 saw nothing newer.
        // Then used on day 19 (read at once), and read again today at 10:00.
        let l = vec![
            Obs { used_ms: 15.0 * D + 0.5 * D, seen_ms: 18.0 * D + 0.25 * D },
            Obs { used_ms: 19.0 * D + 0.1 * D, seen_ms: 20.0 * D + 10.0 * 3_600_000.0 },
        ];
        let days = days_of(&l, now, 7);
        let by: HashMap<i64, Option<u32>> = days.iter().map(|(s, u)| (*s / DAY_MS, *u)).collect();
        assert_eq!(by[&14], None, "before any reading: not observed");
        assert_eq!(by[&15], Some(1));
        assert_eq!(by[&16], Some(0), "covered by the quiet span");
        assert_eq!(by[&17], Some(0));
        assert_eq!(by[&18], None, "the span ended mid-day and the next use came later: a gap");
        assert_eq!(by[&19], Some(1));
        assert_eq!(by[&20], Some(0), "quiet so far today, up to the latest reading");
        assert_eq!(days.len(), 7);
        assert_eq!(days.last().unwrap().0, 20 * DAY_MS);
    }

    #[test]
    fn nothing_recorded_is_all_gaps_and_the_strip_says_its_span() {
        let v = strip_json(&[], 20.0 * D, 5.0 * D);
        let days = v["days"].as_array().unwrap();
        assert_eq!(days.len(), DAYS);
        assert!(days.iter().all(|d| d["used"].is_null() && d["uses"].is_null()));
        assert_eq!(v["since_ms"], 5.0 * D);
        assert_eq!(v["span_days"], 14);
    }
}
