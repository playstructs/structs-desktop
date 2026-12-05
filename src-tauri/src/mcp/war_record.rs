//! r24 6A · the war's record, read for P1 (the raid's payoff) and H1
//! (characters and history). Reads only: nothing here writes the record.
//!
//! * `mcp_harm({window?})` — Harm per guild (P1:4): the pair rollup over the
//!   window, grouped by the other guild, in the war's units (ore, hours as
//!   blocks, structs; never α for ore), plus the window's erasure stories.
//!   A window the rollup never wrote is `heard: false` (the "no record" gap),
//!   never zeros.
//! * `mcp_erasures({window?, planet?, player?})` — the erasures that touched
//!   us (B10's telemetry rows), filtered by planet or by owner/attacker/raider.
//! * `mcp_service_record({player})` — a replicant's registry entry (callsign,
//!   born, behaviour), its hulls now from the snapshot and the hulls it lost
//!   in the record's detail (H1:3).
//! * `mcp_rival({player})` — what the app keeps on another player: the
//!   grudge, his guild and its members (to name a guild's raiders), and his
//!   stored ore (H1:2).
//! * `mcp_chronicle({guild, window?})` — a guild's week from the rollup's
//!   six-hour slots (raids each way, ore lost) and its member count now
//!   (H1:4). Contest points come from the influence tape the page reads.
//!
//! Hours are kept as blocks (2C's rule) and worded by the page with the
//! app's measured block time, wearing `~`.

use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet};

use crate::hasher::types::now_millis;
use crate::mcp::rollup::{self, SLOT_MS};

const HOUR_MS: f64 = 3_600_000.0;
const DAY_MS: f64 = 86_400_000.0;

/// The windows these reads take. 14d is the war account's (P1:4, D1:4).
pub fn window_ms(w: Option<&str>, default: f64) -> Result<f64, String> {
    Ok(match w.map(|x| x.trim().to_ascii_lowercase()).as_deref() {
        None | Some("") => default,
        Some("1h") => HOUR_MS,
        Some("8h") => 8.0 * HOUR_MS,
        Some("24h") | Some("1d") => DAY_MS,
        Some("7d") => 7.0 * DAY_MS,
        Some("14d") => 14.0 * DAY_MS,
        Some("30d") => 30.0 * DAY_MS,
        Some(o) => return Err(format!("unknown window '{o}' (1h, 8h, 24h, 7d, 14d, 30d)")),
    })
}

/// The pair metrics a Harm row reads, by their place in the row.
const HARM_METRICS: &[(&str, &str)] = &[
    ("raids_by_landed", "raids_by.landed"),
    ("raids_by_defeated", "raids_by.defeated"),
    ("raids_by_left", "raids_by.left"),
    ("raids_by_voided", "raids_by.voided"),
    ("raids_on_landed", "raids_on.landed"),
    ("raids_on_repelled", "raids_on.repelled"),
    ("raids_on_left", "raids_on.left"),
    ("raids_on_voided", "raids_on.voided"),
    ("ore_in", "ore_taken_g"),
    ("ore_out", "ore_lost_g"),
    ("hulls_killed", "structs_by_us"),
    ("hulls_lost", "structs_by_them"),
    ("erased_blocks_dealt", "erased_dealt"),
    ("erased_blocks_by_fire", "erased_by_fire"),
    ("erased_blocks_their_own_act", "erased_their_own_act"),
    ("alpha_paid_out", "alpha_paid_out_ualpha"),
    ("alpha_paid_in", "alpha_paid_in_ualpha"),
];

fn put_path(row: &mut Map<String, Value>, path: &str, v: f64) {
    match path.split_once('.') {
        Some((a, b)) => {
            let o = row.entry(a.to_string()).or_insert_with(|| json!({}));
            if let Some(m) = o.as_object_mut() {
                let cur = m.get(b).and_then(|x| x.as_f64()).unwrap_or(0.0);
                m.insert(b.to_string(), json!(cur + v));
            }
        }
        None => {
            let cur = row.get(path).and_then(|x| x.as_f64()).unwrap_or(0.0);
            row.insert(path.to_string(), json!(cur + v));
        }
    }
}

/// Fold pair rows `(their guild, metric, Σ)` into one Harm row per guild.
/// Every guild row carries every measure: a heard window with nothing for a
/// measure reads 0 there (a heard zero), the caller decides the gap. Pure.
pub fn harm_rows(rows: &[(String, String, f64)], ours: &BTreeSet<String>) -> Vec<Value> {
    let mut by: BTreeMap<String, Map<String, Value>> = BTreeMap::new();
    for (their, metric, v) in rows {
        if ours.contains(their) {
            continue; // a raid inside our own guilds is not harm between guilds
        }
        let Some((_, path)) = HARM_METRICS.iter().find(|(m, _)| m == metric) else { continue };
        let row = by.entry(their.clone()).or_insert_with(|| {
            let mut m = Map::new();
            for (_, p) in HARM_METRICS {
                put_path(&mut m, p, 0.0);
            }
            m
        });
        put_path(row, path, *v);
    }
    by.into_iter()
        .map(|(g, mut m)| {
            m.insert("guild_id".into(), json!(g));
            Value::Object(m)
        })
        .collect()
}

/// `(their, metric, Σ value)` over `[from, to)` for every pair row, and the
/// set of our guilds (every `our_guild` the rollup holds).
pub fn read_pairs(conn: &Connection, from_ms: i64, to_ms: i64) -> Result<(Vec<(String, String, f64)>, BTreeSet<String>), String> {
    let mut st = conn
        .prepare("SELECT their_guild, metric, SUM(value) FROM pair_rollup WHERE slot_ms >= ?1 AND slot_ms < ?2 GROUP BY their_guild, metric")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let mut st = conn.prepare("SELECT DISTINCT our_guild FROM pair_rollup").map_err(|e| e.to_string())?;
    let ours = st
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<BTreeSet<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok((rows, ours))
}

/// The slots the rollup wrote in `[from, to)` and its first slot ever.
fn coverage(conn: &Connection, from_ms: i64, to_ms: i64) -> Result<(usize, Option<i64>, Option<i64>), String> {
    let have = rollup::written_slots(conn, from_ms, to_ms)?;
    let first = rollup::first_slot(conn)?;
    let last = have.keys().next_back().copied();
    Ok((have.len(), first, last))
}

fn guild_name(gid: &str) -> Option<String> {
    let snap = crate::mcp::game_stats::snapshot();
    snap.get("guilds")?
        .as_array()?
        .iter()
        .find(|g| g.get("guild_id").and_then(|v| v.as_str()) == Some(gid))?
        .get("name")?
        .as_str()
        .filter(|n| !n.is_empty())
        .map(String::from)
}

fn standing_of(gid: &str) -> Option<&'static str> {
    use crate::mcp::combat_lists as cl;
    if cl::is_rival_guild(gid) {
        return Some("rival");
    }
    cl::ally_kind(gid).map(|k| if format!("{k:?}").eq_ignore_ascii_case("partner") { "partner" } else { "ally" })
}

/// Harm over a window from a connection. `now_ms` is the window's end.
pub fn harm(conn: &Connection, now_ms: f64, span_ms: f64) -> Result<Value, String> {
    let from = rollup::slot_start(now_ms - span_ms);
    let to = rollup::slot_start(now_ms) + SLOT_MS;
    let (rows, ours) = read_pairs(conn, from, to)?;
    let (written, first, last) = coverage(conn, from, to)?;
    let heard = written > 0 || !rows.is_empty();
    let guilds = if heard { harm_rows(&rows, &ours) } else { Vec::new() };
    Ok(json!({
        "from_ms": now_ms - span_ms,
        "to_ms": now_ms,
        "heard": heard,
        "slots": written,
        // The rollup's first day: a span before it is the gap, not a zero.
        "first_ms": first,
        "last_slot_ms": last,
        "ours": ours,
        "guilds": guilds,
    }))
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `mcp_harm({window?})` → per guild, in the war's units, over the window
/// (default 14d), with names, standings and the erasure stories.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_harm(window: Option<String>) -> Result<Value, String> {
    let span = window_ms(window.as_deref(), 14.0 * DAY_MS)?;
    let now = now_millis();
    let mut v = tokio::task::spawn_blocking(move || {
        let conn = crate::mcp::telemetry::read_conn()?;
        harm(&conn, now, span)
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(gs) = v.get_mut("guilds").and_then(|g| g.as_array_mut()) {
        for g in gs.iter_mut() {
            let gid = g.get("guild_id").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if let Some(n) = guild_name(&gid) {
                g["name"] = json!(n);
            }
            if let Some(s) = standing_of(&gid) {
                g["standing"] = json!(s);
            }
        }
    }
    let mut stories = tokio::task::spawn_blocking(move || crate::mcp::record_hooks::erasures(span)).await.map_err(|e| e.to_string())?.unwrap_or_default();
    // The people a story names, by name (the record keeps ids).
    for s in stories.iter_mut() {
        for (id_key, name_key) in [("owner", "owner_name"), ("attacker", "attacker_name"), ("raider", "raider_name")] {
            let id = s.get("kv").and_then(|kv| kv.get(id_key)).and_then(|v| v.as_str()).map(String::from);
            if let (Some(id), Some(kv)) = (id, s.get_mut("kv").and_then(|kv| kv.as_object_mut())) {
                kv.insert(name_key.into(), json!(crate::mcp::feed::name_of(&id)));
            }
        }
    }
    v["stories"] = json!(stories);
    v["window"] = json!(window.unwrap_or_else(|| "14d".into()));
    v["block_ms"] = json!(crate::mcp::record_hooks::block_ms());
    Ok(v)
}

/// Does an erasure row name `who` as owner, attacker or raider? Whole ids only.
pub fn erasure_names(row: &Value, planet: Option<&str>, who: Option<&str>) -> bool {
    let kv = row.get("kv").unwrap_or(&Value::Null);
    let f = |k: &str| kv.get(k).and_then(|v| v.as_str());
    if let Some(p) = planet {
        if f("planet") != Some(p) {
            return false;
        }
    }
    if let Some(w) = who {
        if f("owner") != Some(w) && f("attacker") != Some(w) && f("raider") != Some(w) {
            return false;
        }
    }
    true
}

/// `mcp_erasures({window?, planet?, player?})` → `{rows, block_ms}`, newest first.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_erasures(window: Option<String>, planet: Option<String>, player: Option<String>) -> Result<Value, String> {
    let span = window_ms(window.as_deref(), 14.0 * DAY_MS)?;
    let rows = tokio::task::spawn_blocking(move || crate::mcp::record_hooks::erasures(span)).await.map_err(|e| e.to_string())??;
    let (p, w) = (planet.as_deref().map(str::trim).filter(|s| !s.is_empty()), player.as_deref().map(str::trim).filter(|s| !s.is_empty()));
    let rows: Vec<Value> = rows.into_iter().filter(|r| erasure_names(r, p, w)).collect();
    Ok(json!({ "rows": rows, "block_ms": crate::mcp::record_hooks::block_ms() }))
}

/// The hulls a player lost in `[from, to]` from the record's detail
/// (struct_attack shots naming him as target, destroyed). Whole ids only.
pub fn lost_hulls(conn: &Connection, player: &str, from_ms: f64, to_ms: f64) -> Result<Vec<Value>, String> {
    let needle = format!("%\"targetPlayerId\":\"{player}\"%");
    let mut st = conn
        .prepare("SELECT ts_ms, subject, detail FROM grass_events WHERE category = 'struct_attack' AND ts_ms >= ?1 AND ts_ms <= ?2 AND detail LIKE ?3 ORDER BY ts_ms DESC LIMIT 500")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms, needle], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?)))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    let mut seen = BTreeSet::new();
    for r in rows {
        let (ts, subject, detail) = r.map_err(|e| e.to_string())?;
        let d: Value = detail.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
        let planet = subject.unwrap_or_default().split('.').nth(2).filter(|p| p.starts_with("2-")).map(String::from);
        for shot in d.get("eventAttackShotDetail").and_then(|x| x.as_array()).into_iter().flatten() {
            let s = |k: &str| shot.get(k).and_then(|v| v.as_str()).map(String::from);
            let destroyed = match shot.get("targetDestroyed") {
                Some(Value::Bool(b)) => *b,
                Some(Value::String(x)) => x == "true",
                _ => false,
            };
            if !destroyed || s("targetPlayerId").as_deref() != Some(player) {
                continue;
            }
            let id = s("targetStructId").unwrap_or_default();
            if !seen.insert(id.clone()) {
                continue;
            }
            out.push(json!({ "struct_id": id, "type": s("targetStructType"), "t_ms": ts, "planet": planet, "by": d.get("attackerPlayerId") }));
        }
    }
    Ok(out)
}

fn snapshot_hulls(pid: &str) -> Option<Value> {
    crate::mcp::perception::with_snapshot(|s| {
        let rows: Vec<Value> = s
            .player_structs(pid)
            .into_iter()
            .map(|mut r| {
                let sid = r.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                r["health"] = json!(s.struct_attr(&sid, "health"));
                r
            })
            .collect();
        let row = s.player_row(pid);
        let f = |k: &str| row.and_then(|r| r.get(k)).and_then(|v| v.as_str()).filter(|x| !x.is_empty()).map(String::from);
        json!({
            "structs": rows,
            "planet_id": f("planetId"),
            "fleet_id": f("fleetId"),
            "guild_id": f("guildId"),
            "stored_ore_g": s.grid_attr(pid, "ore"),
        })
    })
}

/// `mcp_service_record({player})` → the registry's record of one of our
/// replicants (callsign, born, behaviour), its hulls now, and the hulls it
/// lost in the record's detail (7 days).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_service_record(player: String) -> Result<Value, String> {
    let pid = player.trim().to_string();
    let entry = {
        let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
        reg.players.iter().find(|p| p.player_id.as_deref() == Some(pid.as_str())).map(|p| {
            json!({
                "index": p.index, "name": p.name, "created_at_ms": if p.created_at > 0.0 { json!(p.created_at) } else { Value::Null },
                "role": p.role.as_str(), "profile": p.profile,
                // The name the callsign generator gave it, kept since.
                "never_renamed": p.auto_name && crate::mcp::callsign::is_managed_name(&p.name),
            })
        })
    };
    let now = now_millis();
    let p2 = pid.clone();
    let lost = tokio::task::spawn_blocking(move || {
        let conn = crate::mcp::telemetry::read_conn()?;
        lost_hulls(&conn, &p2, now - 14.0 * DAY_MS, now)
    })
    .await
    .map_err(|e| e.to_string())?
    .ok();
    Ok(json!({ "player_id": pid, "registry": entry, "now": snapshot_hulls(&pid), "lost": lost }))
}

/// `mcp_rival({player})` → the grudge the app keeps on a player, his guild
/// and its members, and his stored ore (each `null` when not read).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_rival(player: String) -> Result<Value, String> {
    let pid = player.trim().to_string();
    let grudge = crate::mcp::combat_lists::get().grudges.into_iter().find(|g| g.player_id == pid).map(|g| serde_json::to_value(g).unwrap_or(Value::Null));
    let now = snapshot_hulls(&pid).map(|mut v| {
        v.as_object_mut().map(|m| m.remove("structs"));
        v
    });
    let gid = now.as_ref().and_then(|v| v.get("guild_id")).and_then(|v| v.as_str()).map(String::from);
    let members = gid.as_deref().and_then(|g| {
        crate::mcp::perception::with_snapshot(|s| {
            s.players
                .iter()
                .filter(|(_, r)| r.get("guildId").and_then(|v| v.as_str()) == Some(g))
                .map(|(id, _)| id.clone())
                .collect::<Vec<_>>()
        })
    });
    Ok(json!({
        "player_id": pid,
        "name": crate::mcp::feed::name_of(&pid),
        "grudge": grudge,
        "now": now,
        "guild": gid.as_deref().map(|g| json!({ "guild_id": g, "name": guild_name(g), "standing": standing_of(g), "members": members })),
    }))
}

/// A guild's slots from the rollup: `[{slot_ms, metrics}]` over `[from, to)`.
pub fn guild_slots(conn: &Connection, gid: &str, from_ms: i64, to_ms: i64) -> Result<Value, String> {
    let rows = rollup::read_owner_slots(conn, &[rollup::guild_key(gid)], from_ms, to_ms)?;
    let written = rollup::written_slots(conn, from_ms, to_ms)?;
    Ok(json!({
        "slots": rows.iter().map(|(s, m)| json!({ "slot_ms": s, "metrics": m })).collect::<Vec<_>>(),
        "written": written.keys().collect::<Vec<_>>(),
        "first_ms": rollup::first_slot(conn)?,
    }))
}

/// `mcp_chronicle({guild, window?})` → the guild's slots over the window
/// (default 7d), its name and its member count now.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_chronicle(guild: String, window: Option<String>) -> Result<Value, String> {
    let gid = guild.trim().to_string();
    if !gid.starts_with("0-") {
        return Err(format!("'{gid}' is not a guild id"));
    }
    let span = window_ms(window.as_deref(), 7.0 * DAY_MS)?;
    let now = now_millis();
    let g2 = gid.clone();
    let mut v = tokio::task::spawn_blocking(move || {
        let conn = crate::mcp::telemetry::read_conn()?;
        guild_slots(&conn, &g2, rollup::slot_start(now - span), rollup::slot_start(now) + SLOT_MS)
    })
    .await
    .map_err(|e| e.to_string())??;
    let members = crate::mcp::perception::with_snapshot(|s| s.players.values().filter(|r| r.get("guildId").and_then(|v| v.as_str()) == Some(gid.as_str())).count());
    v["guild_id"] = json!(gid);
    v["name"] = json!(guild_name(&gid));
    v["members_now"] = json!(members);
    v["from_ms"] = json!(now - span);
    v["to_ms"] = json!(now);
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        rollup::ensure_schema(&c).unwrap();
        c
    }
    const DAY: i64 = 86_400_000;

    /// CANON's 14 days (P1:4): Bad Kids 4,040 ore taken, Pell's Extractor and
    /// Halcyon's Command Ship by our fire with ~10 h 46 m (6,570 blocks), 11 h
    /// (6,710 blocks) lost in raids by their own acts; Rekt Gang dealt us 410
    /// ore and 7,210 blocks by their fire, 3 of our hulls, 1 of theirs.
    #[test]
    fn harm_reads_the_pair_rollup_per_guild_in_the_wars_units() {
        let c = db();
        let now = 20 * DAY as i64;
        let t = |d: i64| (now - d * DAY) as f64;
        let add = |their: &str, m: &str, v: f64, at: f64| rollup::pair_hook_add(&c, "0-1", their, m, v, at).unwrap();
        add("0-9", "ore_in", 140.0, t(7));
        add("0-9", "ore_in", 3_900.0, t(0) - 3_600_000.0);
        add("0-9", "raids_by_landed", 2.0, t(7));
        add("0-9", "hulls_killed", 2.0, t(2));
        add("0-9", "erased_blocks_dealt", 6_570.0, t(2));
        add("0-9", "erased_blocks_their_own_act", 6_710.0, t(0) - 3_600_000.0);
        add("0-12", "ore_out", 410.0, t(13));
        add("0-12", "erased_blocks_by_fire", 7_210.0, t(13));
        add("0-12", "hulls_lost", 3.0, t(5));
        add("0-12", "hulls_killed", 1.0, t(0) - 3_600_000.0);
        add("0-12", "raids_on_landed", 1.0, t(13));
        add("0-12", "raids_on_repelled", 2.0, t(4));
        // Older than the window: not counted.
        add("0-12", "ore_out", 999.0, t(16));
        // A raid inside our own guild is not harm.
        add("0-1", "ore_in", 50.0, t(1));
        let v = harm(&c, now as f64, 14.0 * DAY as f64).unwrap();
        assert_eq!(v["heard"], true);
        let gs = v["guilds"].as_array().unwrap();
        let g = |id: &str| gs.iter().find(|g| g["guild_id"] == id).cloned().unwrap();
        let bk = g("0-9");
        assert_eq!(bk["ore_taken_g"], 4_040.0);
        assert_eq!(bk["ore_lost_g"], 0.0, "a heard window reads a real 0");
        assert_eq!(bk["erased_dealt"], 6_570.0);
        assert_eq!(bk["erased_their_own_act"], 6_710.0);
        assert_eq!(bk["structs_by_us"], 2.0);
        assert_eq!(bk["raids_by"]["landed"], 2.0);
        let rg = g("0-12");
        assert_eq!(rg["ore_lost_g"], 410.0, "the 999 before the window is not read");
        assert_eq!(rg["erased_by_fire"], 7_210.0);
        assert_eq!(rg["structs_by_them"], 3.0);
        assert_eq!(rg["structs_by_us"], 1.0);
        assert_eq!(rg["raids_on"]["repelled"], 2.0);
        assert!(gs.iter().all(|g| g["guild_id"] != "0-1"), "our own guild is never a row");
        // No α field ever carries ore.
        assert!(bk.get("alpha_taken").is_none());
    }

    #[test]
    fn a_window_the_rollup_never_wrote_is_the_gap_not_zero() {
        let c = db();
        let v = harm(&c, (20 * DAY) as f64, 14.0 * DAY as f64).unwrap();
        assert_eq!(v["heard"], false);
        assert!(v["guilds"].as_array().unwrap().is_empty());
        assert!(v["first_ms"].is_null());
    }

    #[test]
    fn windows_include_fourteen_days() {
        assert_eq!(window_ms(Some("14d"), 0.0).unwrap(), 14.0 * DAY_MS);
        assert_eq!(window_ms(None, 7.0).unwrap(), 7.0);
        assert!(window_ms(Some("2w"), 0.0).is_err());
    }

    #[test]
    fn erasures_filter_by_whole_ids() {
        let row = json!({ "kv": { "planet": "2-4410", "owner": "1-195", "attacker": "1-2207", "raider": null } });
        assert!(erasure_names(&row, Some("2-4410"), None));
        assert!(!erasure_names(&row, Some("2-441"), None), "no substring match");
        assert!(erasure_names(&row, None, Some("1-2207")));
        assert!(!erasure_names(&row, None, Some("1-220")), "1-220 ⊂ 1-2207 never matches");
        assert!(!erasure_names(&row, None, Some("1-19")));
    }

    #[test]
    fn lost_hulls_read_the_record_by_whole_target_id() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE grass_events (ts_ms REAL, category TEXT, subject TEXT, detail TEXT);").unwrap();
        let shot = |pid: &str, sid: &str, ty: &str, destroyed: bool| json!({ "targetPlayerId": pid, "targetStructId": sid, "targetStructType": ty, "targetDestroyed": destroyed });
        let ins = |ts: f64, shots: Vec<Value>| {
            let d = json!({ "attackerPlayerId": "1-3366", "eventAttackShotDetail": shots });
            c.execute("INSERT INTO grass_events VALUES (?1,'struct_attack','structs.planet.2-5307.attack',?2)", rusqlite::params![ts, d.to_string()]).unwrap();
        };
        // Oriel-88 (1-4390) at Calder's 2-5307, 06:40: Starfighter and Stealth Bomber.
        ins(100.0, vec![shot("1-4390", "5-43901", "3", true), shot("1-4390", "5-43904", "4", false)]);
        ins(101.0, vec![shot("1-4390", "5-43902", "6", true)]);
        // Someone whose id holds Oriel-88's as a prefix.
        ins(102.0, vec![shot("1-43901", "5-1", "3", true)]);
        let l = lost_hulls(&c, "1-4390", 0.0, 1_000.0).unwrap();
        let ids: Vec<&str> = l.iter().map(|x| x["struct_id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["5-43902", "5-43901"], "newest first; the hit Frigate is not lost; 1-43901's is not his");
        assert_eq!(l[0]["planet"], "2-5307");
    }

    #[test]
    fn a_guild_s_slots_come_from_its_rollup_rows() {
        let c = db();
        let now = 20 * DAY;
        rollup::hook_add(&c, "guild:0-1", "raids_by_landed", 3.0, (now - DAY) as f64).unwrap();
        rollup::hook_add(&c, "guild:0-10", "raids_by_landed", 9.0, (now - DAY) as f64).unwrap();
        let v = guild_slots(&c, "0-1", now - 7 * DAY, now).unwrap();
        let slots = v["slots"].as_array().unwrap();
        assert_eq!(slots.len(), 1);
        assert_eq!(slots[0]["metrics"]["raids_by_landed"], 3.0, "0-10 is another guild, never folded into 0-1");
    }
}
