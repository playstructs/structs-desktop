// One raid played back (app round 5, X3): every activity row of the raid that
// ended at a given block on a planet, and its shots ready for the map to animate.
//
// A planet's index is paged newest-first by time and has no block parameter, so
// the page that holds the raid's end is found by galloping and halving (as the
// rally read does by time), then older pages are read until the raid's start.
//
// Where a raid starts: the raiding fleet's last arrival on the planet before the
// end; failing that, the block after the raid that ended before it. Neither seen
// within the pages read → the window runs to the oldest row read and is marked
// `partial`.
use super::activity_row;
use crate::mcp::guild_api::GuildPage;
use serde_json::{json, Value};
use std::future::Future;

const TERMINAL: [&str; 4] = ["raidSuccessful", "attackerDefeated", "attackerRetreated", "demilitarized"];
/// Older pages read past the one holding the end before the window is called partial.
const MAX_PAGES: u32 = 12;

/// Where a row sits in its planet's index: its block, or, on a server whose
/// planet index names no block (every one so far: only the per-player index
/// does), when it happened in ms. One planet's rows are all the one or all the
/// other, both only ever grow, and rows of one block share one time.
fn block_of(item: &Value) -> Option<u64> {
    item.get("block_height")
        .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
        .or_else(|| item.get("time").and_then(|t| t.as_str()).and_then(super::parse_guild_time).map(|t| t as u64))
}

/// A place in the index that is a time and not a block: no chain is 100 billion blocks long.
fn is_time(place: u64) -> bool {
    place >= 100_000_000_000
}

/// `detail` is a JSON string on this endpoint, an object in older rows.
fn detail_of(item: &Value) -> Value {
    match item.get("detail") {
        Some(Value::String(s)) => serde_json::from_str(s).unwrap_or(Value::Null),
        Some(other) => other.clone(),
        None => Value::Null,
    }
}

fn field(d: &Value, key: &str) -> String {
    match d.get(key) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn category(item: &Value) -> &str {
    item.get("category").and_then(|c| c.as_str()).unwrap_or("")
}

/// The status a raid ended in, for a `raid_status` row that ends one.
fn ended(item: &Value) -> Option<String> {
    if category(item) != "raid_status" {
        return None;
    }
    let status = field(&detail_of(item), "status");
    TERMINAL.contains(&status.as_str()).then_some(status)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Window {
    pub from: u64,
    pub to: u64,
    pub fleet: String,
    pub status: String,
    pub seized: String,
    /// The start was found (the fleet's arrival or the raid before); false → it runs to the oldest row read.
    pub bounded: bool,
}

/// The raid that ended at `end_block`, among rows read newest-first. Pure.
pub fn window_of(items: &[Value], end_block: u64) -> Result<Window, String> {
    let end = items
        .iter()
        .find(|i| block_of(i) == Some(end_block) && ended(i).is_some())
        .ok_or_else(|| if is_time(end_block) { "No raid ended here at that time.".to_string() } else { format!("No raid ended at block {end_block} on this planet.") })?;
    let d = detail_of(end);
    let fleet = field(&d, "fleet_id");
    let prev_end = items
        .iter()
        .filter(|i| ended(i).is_some())
        .filter_map(block_of)
        .filter(|b| *b < end_block)
        .max();
    let arrival = items
        .iter()
        .filter(|i| category(i) == "fleet_arrive" && !fleet.is_empty() && field(&detail_of(i), "fleet_id") == fleet)
        .filter_map(block_of)
        .filter(|b| *b <= end_block && prev_end.map_or(true, |p| *b > p))
        .max();
    let oldest = items.iter().filter_map(block_of).min().unwrap_or(end_block);
    Ok(Window {
        from: arrival.or(prev_end.map(|p| p + 1)).unwrap_or(oldest).min(end_block),
        to: end_block,
        fleet,
        status: field(&d, "status"),
        seized: field(&d, "seized_ore"),
        bounded: arrival.is_some() || prev_end.is_some(),
    })
}

/// The first page whose oldest row is at or before `end_block`.
async fn page_of_end<F, Fut>(read: &F, end_block: u64) -> Result<GuildPage<Value>, String>
where
    F: Fn(u32) -> Fut,
    Fut: Future<Output = Result<GuildPage<Value>, String>>,
{
    let newer = |p: &GuildPage<Value>| p.has_more && p.items.last().and_then(block_of).is_some_and(|b| b > end_block);
    let mut lo = 1;
    let mut page = read(1).await?;
    while newer(&page) {
        lo = page.page.checked_add(1).ok_or("Planet history exceeds the available pages.")?;
        page = read(page.page.checked_mul(2).ok_or("Planet history exceeds the available pages.")?).await?;
    }
    while lo < page.page {
        let mid = lo + (page.page - lo) / 2;
        let probe = read(mid).await?;
        if newer(&probe) {
            lo = mid + 1;
        } else {
            page = probe;
        }
    }
    Ok(page)
}

/// The block a raid's end was recorded at, from when it ended: the end nearest `end_ms`, within two minutes of it.
/// For a screen that knows a raid by its time (`mcp_raids` rows carry no block).
async fn end_near<F, Fut>(end_ms: f64, read: F) -> Result<u64, String>
where
    F: Fn(u32) -> Fut,
    Fut: Future<Output = Result<GuildPage<Value>, String>>,
{
    const NEAR_MS: f64 = 120_000.0;
    let at = |i: &Value| i.get("time").and_then(|t| t.as_str()).and_then(super::parse_guild_time);
    let mut best: Option<(f64, u64)> = None;
    for n in 1..=MAX_PAGES {
        let page = read(n).await?;
        for i in page.items.iter().filter(|i| ended(i).is_some()) {
            if let (Some(t), Some(b)) = (at(i), block_of(i)) {
                let off = (t - end_ms).abs();
                if off <= NEAR_MS && best.is_none_or(|(o, _)| off < o) {
                    best = Some((off, b));
                }
            }
        }
        // Newest first: once a page reaches past the time, nothing nearer follows.
        if !page.has_more || page.items.last().and_then(at).is_some_and(|t| t < end_ms - NEAR_MS) {
            break;
        }
    }
    best.map(|(_, b)| b).ok_or_else(|| "No raid ended here at that time.".to_string())
}

/// The raid's window and its raw rows (newest first), reading pages as needed.
async fn read_raid<F, Fut>(planet: &str, end_block: u64, read: F) -> Result<(Window, Vec<Value>, bool), String>
where
    F: Fn(u32) -> Fut,
    Fut: Future<Output = Result<GuildPage<Value>, String>>,
{
    if end_block == 0 {
        return Err("A raid's end block is required.".into());
    }
    let mut page = page_of_end(&read, end_block).await?;
    let mut items: Vec<Value> = Vec::new();
    let mut more = 0u32;
    let mut cut = false;
    loop {
        for item in &page.items {
            if item.get("planet_id").and_then(|p| p.as_str()).is_some_and(|p| p != planet) {
                return Err("Activity belongs to a different planet.".into());
            }
        }
        items.extend(page.items.iter().cloned());
        let oldest = page.items.last().and_then(block_of);
        if let Ok(w) = window_of(&items, end_block) {
            if w.bounded && oldest.is_some_and(|b| b < w.from) {
                break;
            }
        }
        if !page.has_more {
            break;
        }
        if more >= MAX_PAGES {
            cut = true;
            break;
        }
        more += 1;
        page = read(page.page.checked_add(1).ok_or("Planet history exceeds the available pages.")?).await?;
    }
    let w = window_of(&items, end_block)?;
    let rows = items
        .into_iter()
        .filter(|i| block_of(i).is_some_and(|b| b >= w.from && b <= w.to))
        .collect();
    let partial = cut || !w.bounded;
    Ok((w, rows, partial))
}

/// The replay's answer: the raid's log rows (newest first, as `mcp_raid_log`), its shots (oldest first, the
/// shape the map's `raid-attacks` feed carries), who the rows name, and the raid's end.
fn answer(planet: &str, w: &Window, raw: &[Value], partial: bool, players: Value) -> Value {
    let rows: Vec<Value> = raw.iter().map(|i| activity_row(i, true)).collect();
    let (attacks, _) = crate::mcp::spectator::collect_shots(raw, 0.0);
    json!({
        "planet_id": planet,
        // What ends the raid's own row: a block, or its `at_ms`.
        "from_block": (!is_time(w.from)).then_some(w.from),
        "to_block": (!is_time(w.to)).then_some(w.to),
        "to_ms": raw.iter().find(|i| block_of(i) == Some(w.to)).and_then(|i| i.get("time")).and_then(|t| t.as_str()).and_then(super::parse_guild_time),
        "fleet_id": w.fleet,
        "status": w.status,
        "seized_ore": w.seized,
        "partial": partial,
        "rows": rows,
        "attacks": attacks,
        "players": players,
    })
}

/// One raid on a planet, by the block its end was recorded at (the `block` of its `raid_status` row in
/// `mcp_raid_log`, or that row's `at_ms` where it names no block), or by when it ended (`end_ms`): the map window and
/// the War room play it back.
#[tauri::command]
pub async fn mcp_raid_replay(planet_id: String, end_block: Option<u64>, end_ms: Option<f64>) -> Result<Value, String> {
    let planet = crate::mcp::types::PlanetId::parse(&planet_id)
        .map_err(|_| format!("'{planet_id}' is not a planet id"))?
        .to_string();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let end_block = match (end_block.filter(|b| *b > 0), end_ms.filter(|t| t.is_finite() && *t > 0.0)) {
        (Some(b), _) => b,
        (None, Some(t)) => end_near(t, |n| client.guild.planet_activity_by_planet(&planet, n)).await?,
        _ => return Err("Say when the raid ended: end_block or end_ms.".into()),
    };
    let (w, raw, partial) = read_raid(&planet, end_block, |n| client.guild.planet_activity_by_planet(&planet, n)).await?;
    let rows: Vec<Value> = raw.iter().map(|i| activity_row(i, true)).collect();
    let players = super::identities_for(&rows, false).await;
    Ok(answer(&planet, &w, &raw, partial, players))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(block: u64, category: &str, detail: Value) -> Value {
        json!({ "planet_id": "2-18", "block_height": block, "seq": 0, "time": chrono::DateTime::from_timestamp(1_800_000_000 + block as i64 * 6, 0).unwrap().to_rfc3339(), "category": category, "detail": detail.to_string() })
    }
    fn end(block: u64, fleet: &str, status: &str) -> Value {
        row(block, "raid_status", json!({ "status": status, "fleet_id": fleet, "seized_ore": "12" }))
    }
    fn arrive(block: u64, fleet: &str) -> Value {
        row(block, "fleet_arrive", json!({ "fleet_id": fleet, "fleet_status": "away" }))
    }
    fn shot(block: u64) -> Value {
        row(block, "struct_attack", json!({ "attackerStructId": "5-1", "attackerStructType": "Battleship", "eventAttackShotDetail": [{ "targetStructId": "5-9", "damageDealt": "2" }] }))
    }

    #[test]
    fn a_raid_runs_from_its_fleets_arrival_to_its_end() {
        // Newest first: this raid (9-2) arrived at 50, shot at 60 and 70, ended at 80; the raid before ended at 30.
        let items = vec![end(80, "9-2", "raidSuccessful"), shot(70), shot(60), arrive(50, "9-2"), shot(40), end(30, "9-1", "attackerDefeated"), arrive(10, "9-1")];
        let w = window_of(&items, 80).unwrap();
        assert_eq!((w.from, w.to, w.fleet.as_str(), w.status.as_str(), w.seized.as_str(), w.bounded), (50, 80, "9-2", "raidSuccessful", "12", true));
        // The raid before: its own fleet's arrival, nothing of the next one.
        let w = window_of(&items, 30).unwrap();
        assert_eq!((w.from, w.to, w.fleet.as_str()), (10, 30, "9-1"));
    }

    #[test]
    fn with_no_arrival_seen_it_starts_after_the_raid_before() {
        let items = vec![end(80, "9-2", "attackerRetreated"), shot(70), end(30, "9-1", "raidSuccessful")];
        assert_eq!(window_of(&items, 80).unwrap().from, 31);
        // An arrival of the same fleet before the raid before does not belong to this raid.
        let items = vec![end(80, "9-2", "attackerRetreated"), end(30, "9-1", "raidSuccessful"), arrive(20, "9-2")];
        assert_eq!(window_of(&items, 80).unwrap().from, 31);
    }

    #[test]
    fn only_an_end_names_a_raid() {
        let items = vec![row(80, "raid_status", json!({ "status": "ongoing", "fleet_id": "9-2" })), shot(70)];
        assert!(window_of(&items, 80).is_err());
        assert!(window_of(&items, 81).is_err());
        let w = window_of(&[end(80, "9-2", "demilitarized"), shot(70)], 80).unwrap();
        assert!(!w.bounded && w.from == 70, "nothing older read: it runs to the oldest row");
    }

    #[tokio::test]
    async fn the_raid_is_found_deep_in_the_index_and_read_to_its_start() {
        // 300 blocks, a row a block, newest first, 7 rows a page: raids end at 250 (fleet 9-2, arrived 231) and 200.
        let mut all = Vec::new();
        for b in (1..=300u64).rev() {
            all.push(match b {
                250 => end(250, "9-2", "raidSuccessful"),
                231 => arrive(231, "9-2"),
                200 => end(200, "9-1", "attackerDefeated"),
                _ => shot(b),
            });
        }
        let read = |page: u32| {
            let items: Vec<Value> = all.iter().skip((page as usize - 1) * 7).take(7).cloned().collect();
            std::future::ready(Ok(GuildPage { has_more: items.len() == 7, items, page }))
        };
        let (w, rows, partial) = read_raid("2-18", 250, read).await.unwrap();
        assert_eq!((w.from, w.to, partial), (231, 250, false));
        assert_eq!(rows.len(), 20);
        assert_eq!(block_of(&rows[0]), Some(250));
        assert_eq!(block_of(rows.last().unwrap()), Some(231));
        let a = answer("2-18", &w, &rows, partial, json!({}));
        let shots = a["attacks"].as_array().unwrap();
        assert_eq!(shots.len(), 18, "every shot in the window, none outside it");
        assert!(shots.windows(2).all(|p| p[0]["at_ms"].as_f64() < p[1]["at_ms"].as_f64()), "oldest first, as the map plays them");
        assert_eq!(a["rows"].as_array().unwrap().len(), 20);
        assert_eq!(a["rows"][0]["category"], "raid_status");
        assert!(read_raid("2-19", 250, read).await.is_err(), "another planet's rows are refused");
        assert!(read_raid("2-18", 251, read).await.is_err(), "no raid ended there");
        assert!(read_raid("2-18", 0, read).await.is_err());
    }

    #[tokio::test]
    async fn a_server_that_names_no_block_replays_by_time() {
        // What the planet index really answers: `time`, `seq` and no `block_height`.
        let all: Vec<Value> = [shot(90), end(80, "9-2", "attackerDefeated"), shot(80), shot(70), arrive(60, "9-2"), end(30, "9-1", "raidSuccessful"), shot(5)]
            .into_iter()
            .map(|mut r| { r.as_object_mut().unwrap().remove("block_height"); r })
            .collect();
        let read = |page: u32| {
            let items: Vec<Value> = all.iter().skip((page as usize - 1) * 3).take(3).cloned().collect();
            std::future::ready(Ok(GuildPage { has_more: items.len() == 3, items, page }))
        };
        let ms = |b: u64| (1_800_000_000 + b * 6) * 1000;
        let at = end_near(ms(80) as f64 + 900.0, read).await.unwrap();
        assert_eq!(at, ms(80));
        let (w, rows, partial) = read_raid("2-18", at, read).await.unwrap();
        assert_eq!((w.from, w.to, w.fleet.as_str(), partial, rows.len()), (ms(60), ms(80), "9-2", false, 4));
        let a = answer("2-18", &w, &rows, partial, json!({}));
        assert!(a["to_block"].is_null() && a["from_block"].is_null(), "a time is never passed off as a block");
        assert_eq!(a["to_ms"].as_f64(), Some(ms(80) as f64));
        assert_eq!(a["rows"][0]["at_ms"].as_f64(), Some(ms(80) as f64));
        assert_eq!(a["attacks"].as_array().unwrap().len(), 2);
        assert!(read_raid("2-18", ms(75), read).await.unwrap_err().contains("at that time"));
    }

    #[tokio::test]
    async fn a_raid_is_found_by_when_it_ended() {
        // `row` puts block b at 1_800_000_000 s + 6 s a block.
        let all = [end(80, "9-2", "raidSuccessful"), shot(70), end(30, "9-1", "attackerDefeated"), shot(5)];
        let read = |page: u32| {
            let items: Vec<Value> = all.iter().skip((page as usize - 1) * 2).take(2).cloned().collect();
            std::future::ready(Ok(GuildPage { has_more: items.len() == 2, items, page }))
        };
        let ms = |b: f64| (1_800_000_000.0 + b * 6.0) * 1000.0;
        assert_eq!(end_near(ms(80.5), read).await, Ok(80));
        assert_eq!(end_near(ms(29.0), read).await, Ok(30), "on an older page");
        assert!(end_near(ms(55.0), read).await.is_err(), "nothing ended within two minutes of it");
    }
}
