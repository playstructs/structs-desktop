//! r24 D5 · By us, replayed (board T1:1, B6a).
//!
//! What a raid scan saw when it sent, kept so a doctrine version can be asked
//! what IT would have sent at the same moments:
//!
//! - **Record.** A scan that sends writes its board once (every candidate as
//!   auto_raid scored it) and one row per send: the target, the raider and
//!   its fleet. When the raid ends, the row takes its outcome: landed or not,
//!   the ore the chain said it seized, the raider's hulls lost meanwhile.
//! - **Re-pick.** At every recorded scan, a version picks as many sends as
//!   were really made, from the same board, with its own Raid rules
//!   (`gate`, `rank_key`, the score weights) and its own combat lists, at
//!   temperature 0, keeping its own target cooldowns. Pure.
//!
//! What cannot be re-picked is said, never guessed: players the lists of the
//! day kept off the board are not on it, and a guild a version hunts that was
//! not hunted then has no replicant reading.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::auto_raid::{self, AutoRaidConfig, Candidate};
use crate::mcp::combat_lists::CombatLists;

/// Scans older than this are pruned on the next write (the windows read 14 d).
const KEEP_MS: f64 = 31.0 * 86_400_000.0;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS raid_scans (scan_ms REAL PRIMARY KEY, block INTEGER, board TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS raid_scan_sends (
    scan_ms REAL NOT NULL, planet TEXT NOT NULL, player TEXT, raider TEXT, fleet TEXT,
    hunt INTEGER NOT NULL DEFAULT 0, started_ms REAL, outcome TEXT, ore REAL, hulls INTEGER
);
CREATE INDEX IF NOT EXISTS raid_scan_sends_scan ON raid_scan_sends(scan_ms);
";

pub fn ensure_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(SCHEMA).map_err(|e| e.to_string())
}

/// One send as it really went.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Sent {
    pub planet: String,
    pub player: String,
    pub raider: String,
    pub fleet: String,
    pub hunt: bool,
    /// `landed` · `not landed`; `None` while the raid is still out.
    pub outcome: Option<String>,
    pub ore: Option<f64>,
    pub hulls: Option<u32>,
}

/// A scan that sent: its board and its sends.
#[derive(Clone, Debug, Default)]
pub struct Scan {
    pub scan_ms: f64,
    pub block: u64,
    pub board: Vec<Candidate>,
    pub sends: Vec<Sent>,
}

// ── Record ───────────────────────────────────────────────────────────────────

/// Write a scan's board (once) and one send. Blocking.
pub fn write_send(conn: &Connection, scan_ms: f64, block: u64, board: &[Candidate], s: &Sent, started_ms: f64) -> Result<(), String> {
    ensure_schema(conn)?;
    let kept: Vec<&Candidate> = board.iter().filter(|c| !c.planet_id.is_empty()).collect();
    let board_json = serde_json::to_string(&kept).map_err(|e| e.to_string())?;
    conn.execute("INSERT OR IGNORE INTO raid_scans (scan_ms, block, board) VALUES (?1, ?2, ?3)", rusqlite::params![scan_ms, block as i64, board_json])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO raid_scan_sends (scan_ms, planet, player, raider, fleet, hunt, started_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![scan_ms, s.planet, s.player, s.raider, s.fleet, s.hunt as i64, started_ms],
    )
    .map_err(|e| e.to_string())?;
    let before = scan_ms - KEEP_MS;
    conn.execute("DELETE FROM raid_scan_sends WHERE scan_ms < ?1", [before]).map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM raid_scans WHERE scan_ms < ?1", [before]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Book a raid's end on its send row (the newest open one for this fleet and
/// planet). Blocking.
pub fn write_end(conn: &Connection, planet: &str, fleet: &str, started_ms: f64, landed: bool, ore: Option<f64>, hulls: Option<u32>) -> Result<usize, String> {
    ensure_schema(conn)?;
    conn.execute(
        "UPDATE raid_scan_sends SET outcome = ?1, ore = ?2, hulls = ?3
         WHERE rowid = (SELECT rowid FROM raid_scan_sends WHERE planet = ?4 AND fleet = ?5 AND outcome IS NULL
                        AND started_ms <= ?6 + 60000 ORDER BY started_ms DESC LIMIT 1)",
        rusqlite::params![if landed { "landed" } else { "not landed" }, ore, hulls.map(i64::from), planet, fleet, started_ms],
    )
    .map_err(|e| e.to_string())
}

/// A scan sent `target` with the raider whose expedition now stands for it.
/// Fire and forget: a write that fails costs this scan's row, never the raid.
pub fn note_send(scan_ms: f64, board: &[Candidate], target: &Candidate) {
    if cfg!(test) {
        return;
    }
    let ex = auto_raid::active_expeditions().into_iter().find(|e| e.target_planet == target.planet_id && e.returning.is_none());
    let s = Sent {
        planet: target.planet_id.clone(),
        player: target.player_id.as_str().to_string(),
        raider: ex.as_ref().map(|e| e.raider_player.clone()).unwrap_or_default(),
        fleet: ex.as_ref().map(|e| e.fleet_id.clone()).unwrap_or_default(),
        hunt: target.hunted,
        ..Default::default()
    };
    let started = ex.map(|e| e.started_ms).unwrap_or(scan_ms);
    let block = crate::mcp::roster_cache::chain_height();
    let board = board.to_vec();
    tokio::task::spawn_blocking(move || {
        if let Err(e) = crate::mcp::telemetry::write_conn().and_then(|c| write_send(&c, scan_ms, block, &board, &s, started)) {
            crate::mcp::telemetry::tlog("raid_scans", crate::mcp::telemetry::Sev::Notice, format!("scan not recorded: {e}"));
        }
    });
}

/// The ore a landing seized, from the chain's own `raidSuccessful` frame for
/// this fleet on this planet since `since_ms`. Pure over the rows
/// (`grass_events` detail JSON).
pub fn seized_ore(details: &[Value], planet: &str, fleet: &str) -> Option<f64> {
    details.iter().find_map(|d| {
        let is = |k: &str, want: &str| d.get(k).and_then(|x| x.as_str()) == Some(want);
        if !(is("status", "raidSuccessful") && is("planet_id", planet) && is("fleet_id", fleet)) {
            return None;
        }
        crate::mcp::types::numeric_f64(d.get("seized_ore"))
    })
}

/// A raid ended: book it on its send. Fire and forget.
pub fn note_end(ex: &auto_raid::Expedition, landed: bool) {
    if cfg!(test) {
        return;
    }
    let (planet, fleet, raider, started) = (ex.target_planet.clone(), ex.fleet_id.clone(), ex.raider_player.clone(), ex.started_ms);
    tokio::task::spawn_blocking(move || {
        let Ok(conn) = crate::mcp::telemetry::write_conn() else { return };
        let now = now_millis();
        let ore = if landed {
            conn.prepare("SELECT detail FROM grass_events WHERE category = 'raid_status' AND ts_ms >= ?1 AND detail LIKE ?2")
                .and_then(|mut st| {
                    let rows = st.query_map(rusqlite::params![started, format!("%{fleet}%")], |r| r.get::<_, Option<String>>(0))?;
                    Ok(rows.filter_map(|r| r.ok().flatten()).filter_map(|s| serde_json::from_str::<Value>(&s).ok()).collect::<Vec<_>>())
                })
                .ok()
                .and_then(|d| seized_ore(&d, &planet, &fleet))
        } else {
            Some(0.0)
        };
        let hulls = crate::mcp::war_record::lost_hulls(&conn, &raider, started, now).ok().map(|v| v.len() as u32);
        let _ = write_end(&conn, &planet, &fleet, started, landed, ore, hulls);
    });
}

/// The scans that sent in `[from_ms, to_ms)`, oldest first. Blocking.
pub fn read(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<Vec<Scan>, String> {
    ensure_schema(conn)?;
    let mut st = conn
        .prepare("SELECT scan_ms, block, board FROM raid_scans WHERE scan_ms >= ?1 AND scan_ms < ?2 ORDER BY scan_ms")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?)))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        let (scan_ms, block, board) = r.map_err(|e| e.to_string())?;
        let board: Vec<Candidate> = serde_json::from_str(&board).unwrap_or_default();
        out.push(Scan { scan_ms, block: block.max(0) as u64, board, sends: Vec::new() });
    }
    let mut st = conn
        .prepare("SELECT scan_ms, planet, player, raider, fleet, hunt, outcome, ore, hulls FROM raid_scan_sends WHERE scan_ms >= ?1 AND scan_ms < ?2 ORDER BY scan_ms, rowid")
        .map_err(|e| e.to_string())?;
    let sends = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| {
            Ok((
                r.get::<_, f64>(0)?,
                Sent {
                    planet: r.get(1)?,
                    player: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    raider: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    fleet: r.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    hunt: r.get::<_, i64>(5)? != 0,
                    outcome: r.get(6)?,
                    ore: r.get(7)?,
                    hulls: r.get::<_, Option<i64>>(8)?.map(|h| h.max(0) as u32),
                },
            ))
        })
        .map_err(|e| e.to_string())?;
    for r in sends {
        let (ms, s) = r.map_err(|e| e.to_string())?;
        if let Some(scan) = out.iter_mut().find(|x| x.scan_ms == ms) {
            scan.sends.push(s);
        }
    }
    Ok(out)
}

// ── Re-pick ──────────────────────────────────────────────────────────────────

/// One send a version would have made.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Pick {
    pub scan_ms: f64,
    pub block: u64,
    pub planet: String,
    pub player: String,
    pub name: String,
    pub guild: String,
    pub hunt: bool,
    pub score: f64,
    pub stored_ore: f64,
    /// The raider the real send at this moment used (the version flies the same one).
    pub raider: String,
    pub fleet: String,
}

/// What a re-pick could not read, counted.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct RepickGaps {
    /// Members of a guild this version hunts that the scan did not hunt: no
    /// replicant reading, so `hunt_bots_only` treats them as people.
    pub hunt_unread: usize,
    /// Moments where the version found fewer targets than were sent.
    pub held: usize,
}

/// A gate reason no version changes (one raid a planet, our own raid there,
/// a missing planet): kept as the scan read it.
fn fixed_block(why: &str) -> bool {
    match auto_raid::gate_rule(why) {
        None => true,
        Some(r) => r == crate::mcp::telemetry::rule::RAID_ONE_PER_PLANET,
    }
}

/// Re-pick every recorded scan under `cfg` and `lists`. Pure.
pub fn repick(scans: &[Scan], cfg: &AutoRaidConfig, lists: &CombatLists) -> (Vec<Pick>, RepickGaps) {
    let mut gaps = RepickGaps::default();
    let mut last: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    let mut out = Vec::new();
    for scan in scans {
        let n = scan.sends.len();
        if n == 0 {
            continue;
        }
        let now = scan.scan_ms;
        let board: Vec<Candidate> = scan
            .board
            .iter()
            .map(|c0| {
                let mut c = c0.clone();
                let in_guild = cfg.hunts(&c.guild_id);
                if in_guild && !c0.hunted && !c0.replicant {
                    gaps.hunt_unread += 1;
                }
                c.hunted = in_guild && (c.replicant || !cfg.hunt_bots_only);
                let kept = c0.blocked_by.as_deref().filter(|w| fixed_block(w)).map(String::from);
                let cooldown = last
                    .get(&c.planet_id)
                    .map(|t| f64::from(cfg.target_cooldown_mins) - (now - t) / 60_000.0)
                    .filter(|m| *m > 0.0)
                    .unwrap_or(0.0);
                c.blocked_by = kept.or_else(|| auto_raid::gate_with(&c, cfg, cooldown, lists));
                c.score = auto_raid::score_with(&c, cfg, lists, now);
                c
            })
            .collect();
        let rival = |p: &str| lists.rival_at(p, now);
        let picks = auto_raid::ordered_picks(&board, cfg, &rival);
        if picks.len() < n {
            gaps.held += 1;
        }
        for (c, s) in picks.into_iter().take(n).zip(scan.sends.iter()) {
            last.insert(c.planet_id.clone(), now);
            out.push(Pick {
                scan_ms: scan.scan_ms,
                block: scan.block,
                planet: c.planet_id.clone(),
                player: c.player_id.as_str().to_string(),
                name: c.name.clone(),
                guild: c.guild_id.clone(),
                hunt: c.hunted,
                score: c.score,
                stored_ore: c.stored_ore,
                raider: s.raider.clone(),
                fleet: s.fleet.clone(),
            });
        }
    }
    (out, gaps)
}

// ── The read for Military › Doctrine ─────────────────────────────────────────

fn window_ms(w: Option<&str>) -> f64 {
    match w.unwrap_or("14d") {
        "24h" => 86_400_000.0,
        "7d" => 7.0 * 86_400_000.0,
        "30d" => 30.0 * 86_400_000.0,
        _ => 14.0 * 86_400_000.0,
    }
}

/// The lived sends in a window, counted. Pure.
pub fn lived(scans: &[Scan]) -> Value {
    let sends: Vec<&Sent> = scans.iter().flat_map(|s| s.sends.iter()).collect();
    let ended: Vec<&&Sent> = sends.iter().filter(|s| s.outcome.is_some()).collect();
    let landed = ended.iter().filter(|s| s.outcome.as_deref() == Some("landed")).count();
    let ore: Option<f64> = if ended.iter().all(|s| s.ore.is_some()) { Some(ended.iter().filter_map(|s| s.ore).sum()) } else { None };
    let hulls: Option<u32> = if ended.iter().all(|s| s.hulls.is_some()) { Some(ended.iter().filter_map(|s| s.hulls).sum()) } else { None };
    json!({
        "sends": sends.len(),
        "hunts": sends.iter().filter(|s| s.hunt).count(),
        "ended": ended.len(),
        "landed": landed,
        "ore": ore,
        "hulls": hulls,
    })
}

/// One version's re-pick, summed. Pure.
pub fn version_view(v: &crate::mcp::doctrine_versions::Version, scans: &[Scan]) -> Value {
    let cfg: Result<AutoRaidConfig, _> = serde_json::from_value(v.snapshot.raid.clone());
    let lists: Result<CombatLists, _> = serde_json::from_value(v.snapshot.lists.clone());
    let (Ok(cfg), Ok(lists)) = (cfg, lists) else {
        return json!({ "v": v.v, "words": v.words, "read": false });
    };
    let (picks, gaps) = repick(scans, &cfg, &lists);
    let lived: std::collections::HashSet<&str> = scans.iter().flat_map(|s| s.sends.iter().map(|x| x.planet.as_str())).collect();
    json!({
        "v": v.v, "words": v.words, "at_ms": v.at_ms, "by": v.by, "read": true,
        "sends": picks.len(),
        "hunts": picks.iter().filter(|p| p.hunt).count(),
        "new_targets": picks.iter().filter(|p| !lived.contains(p.planet.as_str())).count(),
        "picks": picks,
        "gaps": gaps,
    })
}

/// The Raider-rule part of a version: what a re-pick reads. Two versions with
/// the same key pick the same.
fn rule_key(v: &crate::mcp::doctrine_versions::Version) -> String {
    format!("{}|{}", v.snapshot.raid, v.snapshot.lists)
}

/// Military › Doctrine › By us · replayed: the lived sends of the window and
/// each version's re-pick (a version that changed no Raider rule says whose
/// picks it shares). Blocking.
pub fn by_us(conn: &Connection, window: Option<&str>, now_ms: f64) -> Result<Value, String> {
    let from = now_ms - window_ms(window);
    let scans = read(conn, from, now_ms)?;
    if scans.is_empty() {
        return Ok(json!({ "heard": false, "from_ms": from, "to_ms": now_ms }));
    }
    let versions = crate::mcp::doctrine_versions::versions();
    let mut seen: Vec<(String, u32)> = Vec::new();
    let mut rows = Vec::new();
    for v in versions.iter().filter(|v| !v.protect_flip) {
        let key = rule_key(v);
        if let Some((_, same)) = seen.iter().find(|(k, _)| *k == key) {
            rows.push(json!({ "v": v.v, "words": v.words, "at_ms": v.at_ms, "by": v.by, "same_as": same }));
            continue;
        }
        seen.push((key, v.v));
        rows.push(version_view(v, &scans));
    }
    Ok(json!({
        "heard": true, "from_ms": from, "to_ms": now_ms,
        "first_ms": scans.first().map(|s| s.scan_ms), "scans": scans.len(),
        "lived": lived(&scans),
        "versions": rows,
        "private": true,
    }))
}

#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_doctrine_by_us(window: Option<String>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        let conn = crate::mcp::telemetry::write_conn()?;
        by_us(&conn, window.as_deref(), now_millis())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A pick, read as the chain held it at its scan's block: the target planet
/// (SimRaid's snapshot) and the raider that would fly (`opts.raider`). Read
/// only; cached, since versions share most picks.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_doctrine_pick_replay(planet: String, raider: String, height: u64) -> Result<Value, String> {
    use std::sync::{LazyLock, Mutex};
    static CACHE: LazyLock<Mutex<std::collections::HashMap<String, Value>>> = LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));
    let planet = crate::mcp::types::PlanetId::parse(&planet).map_err(|_| format!("'{planet}' is not a planet id"))?.to_string();
    let raider = crate::mcp::types::PlayerId::parse(&raider).map_err(|_| format!("'{raider}' is not a player id"))?.to_string();
    let key = format!("{planet}|{raider}|{height}");
    if let Some(v) = CACHE.lock().ok().and_then(|c| c.get(&key).cloned()) {
        return Ok(v);
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let snapshot = crate::mirror::backtest::simraid_at(&client, &planet, height).await?;
    let raider_side = crate::mirror::backtest::raider_at(&client, &raider, height).await?;
    let v = json!({ "planet": planet, "height": height, "snapshot": snapshot, "raider": raider_side, "private": true });
    if let Ok(mut c) = CACHE.lock() {
        if c.len() > 2_000 {
            c.clear();
        }
        c.insert(key, v.clone());
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cand(player: &str, guild: &str, planet: &str, ore: f64, vulnerable: bool) -> Candidate {
        let mut c: Candidate = serde_json::from_value(json!({ "player_id": player, "name": player, "guild_id": guild, "planet_id": planet, "stored_ore": ore, "vulnerable": vulnerable })).unwrap();
        c.score = 0.0;
        c
    }
    fn sent(planet: &str) -> Sent {
        Sent { planet: planet.into(), raider: "1-900".into(), fleet: "9-900".into(), ..Default::default() }
    }
    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE grass_events (ts_ms REAL, category TEXT, subject TEXT, detail TEXT);").unwrap();
        c
    }

    #[test]
    fn a_sending_scan_round_trips_with_its_board_and_outcome() {
        let c = conn();
        let board = vec![cand("1-10", "0-5", "2-10", 500.0, true), cand("1-11", "0-5", "", 900.0, true)];
        let s = Sent { player: "1-10".into(), ..sent("2-10") };
        write_send(&c, 1_000.0, 77, &board, &s, 1_000.0).unwrap();
        write_send(&c, 1_000.0, 77, &board, &Sent { planet: "2-12".into(), fleet: "9-901".into(), ..s.clone() }, 1_000.0).unwrap();
        assert_eq!(write_end(&c, "2-10", "9-900", 1_000.0, true, Some(480.0), Some(1)).unwrap(), 1);
        let scans = read(&c, 0.0, 2_000.0).unwrap();
        assert_eq!(scans.len(), 1, "one board per scan however many it sent");
        assert_eq!(scans[0].board.len(), 1, "a candidate with no planet is not kept");
        assert_eq!(scans[0].block, 77);
        assert_eq!(scans[0].sends.len(), 2);
        assert_eq!((scans[0].sends[0].outcome.as_deref(), scans[0].sends[0].ore, scans[0].sends[0].hulls), (Some("landed"), Some(480.0), Some(1)));
        assert_eq!(scans[0].sends[1].outcome, None, "the other raid is still out");
        let l = lived(&scans);
        assert_eq!((l["sends"].as_u64(), l["ended"].as_u64(), l["landed"].as_u64()), (Some(2), Some(1), Some(1)));
        assert_eq!(l["ore"].as_f64(), Some(480.0));
    }

    #[test]
    fn old_scans_are_pruned_on_the_next_write() {
        let c = conn();
        let board = vec![cand("1-10", "0-5", "2-10", 500.0, true)];
        write_send(&c, 1_000.0, 1, &board, &sent("2-10"), 1_000.0).unwrap();
        write_send(&c, 1_000.0 + KEEP_MS + 1.0, 2, &board, &sent("2-10"), 1_000.0 + KEEP_MS + 1.0).unwrap();
        assert_eq!(read(&c, 0.0, f64::MAX).unwrap().len(), 1);
    }

    #[test]
    fn seized_ore_is_the_chains_own_figure_for_this_fleet() {
        let rows = vec![
            json!({"status": "raidSuccessful", "planet_id": "2-10", "fleet_id": "9-9", "seized_ore": "300"}),
            json!({"status": "raidSuccessful", "planet_id": "2-10", "fleet_id": "9-900", "seized_ore": "480"}),
        ];
        assert_eq!(seized_ore(&rows, "2-10", "9-900"), Some(480.0));
        assert_eq!(seized_ore(&rows, "2-10", "9-90"), None, "whole-id match");
    }

    #[test]
    fn a_version_re_picks_by_its_own_rules_and_lists() {
        crate::mcp::combat_lists::set_for_test(CombatLists::default());
        let board = vec![cand("1-10", "0-5", "2-10", 5_000.0, true), cand("1-11", "0-6", "2-11", 50.0, true), cand("1-12", "0-7", "2-12", 2_000.0, true)];
        let scans = vec![Scan { scan_ms: 10.0, block: 5, board, sends: vec![sent("2-10")] }];
        let cfg = AutoRaidConfig { min_ore: 1.0, min_score: 0.0, ..Default::default() };
        let (p, _) = repick(&scans, &cfg, &CombatLists::default());
        assert_eq!(p.iter().map(|x| x.planet.as_str()).collect::<Vec<_>>(), vec!["2-10"], "richest first, as many as were sent");
        assert_eq!((p[0].raider.as_str(), p[0].block), ("1-900", 5), "flown by the raider that really went");
        // A version that protects 1-10 picks the next one.
        let lists = CombatLists { protected_players: vec!["1-10".into()], ..Default::default() };
        let (p, _) = repick(&scans, &cfg, &lists);
        assert_eq!(p[0].planet, "2-12");
        // A version hunting guild 0-6 hunts first, its member read as a person.
        let hunt = AutoRaidConfig { hunt_guilds: vec!["0-6".into()], hunt_bots_only: false, ..cfg.clone() };
        let (p, g) = repick(&scans, &hunt, &CombatLists::default());
        assert_eq!((p[0].planet.as_str(), p[0].hunt), ("2-11", true));
        assert_eq!(g.hunt_unread, 1, "nobody read whether 1-11 is a replicant");
        // Bots only: the unread member is not hunted, so the richest is picked again.
        let bots = AutoRaidConfig { hunt_bots_only: true, ..hunt };
        assert_eq!(repick(&scans, &bots, &CombatLists::default()).0[0].planet, "2-10");
    }

    #[test]
    fn a_re_pick_keeps_its_own_cooldowns_and_says_when_it_held() {
        crate::mcp::combat_lists::set_for_test(CombatLists::default());
        let board = vec![cand("1-10", "0-5", "2-10", 5_000.0, true)];
        let scans = vec![
            Scan { scan_ms: 0.0, block: 1, board: board.clone(), sends: vec![sent("2-10")] },
            Scan { scan_ms: 60_000.0, block: 2, board: board.clone(), sends: vec![sent("2-10")] },
        ];
        let cfg = AutoRaidConfig { min_ore: 1.0, min_score: 0.0, target_cooldown_mins: 120, ..Default::default() };
        let (p, g) = repick(&scans, &cfg, &CombatLists::default());
        assert_eq!(p.len(), 1, "the second moment finds 2-10 cooling down");
        assert_eq!(g.held, 1);
        // A block no version changes stays: someone else's fleet is there.
        let mut occupied = board[0].clone();
        occupied.blocked_by = Some("fleet 9-5 is already raiding here — a second fleet is inert".into());
        let scans = vec![Scan { scan_ms: 0.0, block: 1, board: vec![occupied], sends: vec![sent("2-10")] }];
        assert!(repick(&scans, &cfg, &CombatLists::default()).0.is_empty());
    }
}
