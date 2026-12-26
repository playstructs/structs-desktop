//! The daily rollup: what the seven-day record said, kept for a year.
//!
//! `grass_events` keeps seven days (and, at fleet scale, its 1M-row cap holds
//! fewer), so a 14-day war account or a 30-day chart has nothing to read once
//! a day has aged out. This module folds each completed six-hour slot of the
//! record into a few hundred rows in `state.db` and keeps them 365 days:
//!
//! * `daily_rollup` — per owner per slot, one row per metric. Owners are the
//!   players of ours (the primary and every replicant and founder), each
//!   guild seen in the slot as `guild:<id>`, and the galaxy as `*`. A day is
//!   the sum of its four slots; the 30-day rung draws the slots themselves
//!   (V1: 30d is 6-hour bins).
//! * `pair_rollup` — per (our guild, their guild) per slot: raids each way,
//!   ore each way, hulls, α paid each way. Built from the same facts as the
//!   owner rows for our players, so a guild's pair rows sum to its players'
//!   owner rows.
//! * `rollup_slots` — which slots were rolled up, and how many of their
//!   minutes the record covered. A slot with no row here is the "no record"
//!   gap; nothing reads it as zero.
//!
//! Writes are idempotent per slot: a slot's derived rows (`src = 'grass'`)
//! are deleted and rewritten in one transaction. Rows a hook writes
//! (`src = 'hook'`: hours erased, rebuilds, members moved; track 2C) add up
//! and survive a re-roll. The three tables are exempt from the seven-day
//! sweep (`telemetry::RETENTION_EXEMPT`); [`prune`] keeps 365 days.
//!
//! The frame classifier ([`facts_of`]) is shared with `viz`, so a chart over
//! the seven-day record and a chart over the rollup count the same things.

use rusqlite::Connection;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::hasher::types::now_millis;

pub const SLOT_MS: i64 = 6 * 3_600_000;
pub const DAY_MS: i64 = 86_400_000;
pub const KEEP_DAYS: i64 = 365;
#[allow(dead_code)]
const MINUTE_MS: i64 = 60_000;

/// The galaxy's owner key.
pub const GALAXY: &str = "*";

pub fn guild_key(gid: &str) -> String {
    format!("guild:{gid}")
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS daily_rollup (
  slot_ms  INTEGER NOT NULL,
  day      TEXT    NOT NULL,
  owner_id TEXT    NOT NULL,
  metric   TEXT    NOT NULL,
  value    REAL    NOT NULL,
  src      TEXT    NOT NULL DEFAULT 'grass',
  PRIMARY KEY (slot_ms, owner_id, metric)
);
CREATE INDEX IF NOT EXISTS idx_rollup_owner ON daily_rollup(owner_id, slot_ms);
CREATE TABLE IF NOT EXISTS pair_rollup (
  slot_ms     INTEGER NOT NULL,
  day         TEXT    NOT NULL,
  our_guild   TEXT    NOT NULL,
  their_guild TEXT    NOT NULL,
  metric      TEXT    NOT NULL,
  value       REAL    NOT NULL,
  src         TEXT    NOT NULL DEFAULT 'grass',
  PRIMARY KEY (slot_ms, our_guild, their_guild, metric)
);
CREATE INDEX IF NOT EXISTS idx_pair_rollup ON pair_rollup(our_guild, their_guild, slot_ms);
CREATE TABLE IF NOT EXISTS rollup_slots (
  slot_ms     INTEGER PRIMARY KEY,
  day         TEXT    NOT NULL,
  written_ms  REAL    NOT NULL,
  covered_min INTEGER NOT NULL
);
";

/// Create the rollup tables (called by the telemetry writer when it opens
/// `state.db`, and by tests on an in-memory database).
pub fn ensure_schema(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(SCHEMA)
}

pub fn day_of(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
}

pub fn slot_start(ms: f64) -> i64 {
    (ms as i64).div_euclid(SLOT_MS) * SLOT_MS
}

// ── One frame → facts ────────────────────────────────────────────────────────

/// One GRASS frame as the record holds it.
#[derive(Clone, Debug)]
pub struct Frame {
    pub ts_ms: f64,
    pub category: String,
    pub subject: String,
    pub detail: Value,
}

/// Something one frame says about one owner. `amount` is in the metric's
/// base unit: ore in grams, α in ualpha, everything else a count.
#[derive(Clone, Debug, PartialEq)]
pub struct Fact {
    pub ts_ms: f64,
    pub owner: String,
    /// The owner's guild as the frame states it (ledger rows), else `None`.
    pub guild: Option<String>,
    pub metric: &'static str,
    pub amount: f64,
    /// The other side: a counterparty, a raider, a defender.
    pub other: Option<String>,
    pub other_guild: Option<String>,
    /// The planet a raid or a volley happened at.
    pub planet: Option<String>,
    pub block: Option<u64>,
}

/// The ledger and combat categories the record is read for.
pub const LEDGER_CATEGORIES: &[&str] = &["mined", "refined", "seized", "forfeited", "infused", "sent", "received"];
pub const COMBAT_CATEGORIES: &[&str] = &["raid_status", "struct_attack"];

/// Who owns a fleet, a planet's guild, … — the snapshot's answers, behind
/// closures so tests can give their own.
pub struct Lookups<'a> {
    pub fleet_owner: &'a dyn Fn(&str) -> Option<String>,
    pub guild_of: &'a dyn Fn(&str) -> Option<String>,
}

impl Lookups<'static> {
    /// The live snapshot's answers.
    pub fn live() -> Lookups<'static> {
        fn fleet_owner(f: &str) -> Option<String> {
            crate::mcp::perception::with_snapshot(|s| {
                s.fleet_row(f).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from)
            })
            .flatten()
        }
        fn guild_of(p: &str) -> Option<String> {
            crate::mcp::perception::with_snapshot(|s| {
                s.player_row(p).and_then(|r| r.get("guildId").or_else(|| r.get("guild_id"))).and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from)
            })
            .flatten()
        }
        Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of }
    }
}

fn sv(d: &Value, k: &str) -> Option<String> {
    d.get(k).and_then(|v| v.as_str()).filter(|s| !s.is_empty() && *s != "noPlayer" && *s != "noGuild").map(String::from)
}

fn amount_of(d: &Value) -> f64 {
    let n = |k: &str| d.get(k).and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok())));
    n("amount_p_exact").or_else(|| n("amount_p")).or_else(|| n("amount")).unwrap_or(0.0)
}

fn block_of(d: &Value) -> Option<u64> {
    crate::mcp::types::numeric_u64(d.get("block_height"))
}

/// The two sides' words for a raid that ended: `(by the raider, on the
/// defender)`. `None` for a status that is not an end.
pub fn raid_outcome(status: &str) -> Option<(&'static str, &'static str)> {
    Some(match status {
        "raidSuccessful" => ("raids_by_landed", "raids_on_landed"),
        "attackerDefeated" => ("raids_by_defeated", "raids_on_repelled"),
        // The chain's one attackerRetreated: our fleet left, or theirs did.
        "attackerRetreated" => ("raids_by_left", "raids_on_left"),
        "demilitarized" | "raidVoided" => ("raids_by_voided", "raids_on_voided"),
        _ => return None,
    })
}

/// Every fact one frame states. Pure apart from the lookups.
///
/// A ledger action writes both legs of its double entry; each leg is its own
/// row with its own owner, so each row speaks only for its owner and in only
/// the denom the action moves (`refined` is an ore debit AND a ualpha credit:
/// two facts, ore refined and α refined; `infused` is a ualpha debit and a
/// `ualpha.infused` credit: only the debit is α infused).
pub fn facts_of(f: &Frame, lk: &Lookups) -> Vec<Fact> {
    let d = &f.detail;
    let mut out = Vec::new();
    let base = |owner: String, metric: &'static str, amount: f64| Fact {
        ts_ms: f.ts_ms,
        owner,
        guild: sv(d, "guild_id"),
        metric,
        amount,
        other: sv(d, "counterparty_owner_id").or_else(|| sv(d, "counterparty_player_id")),
        other_guild: sv(d, "counterparty_guild_id"),
        planet: None,
        block: block_of(d),
    };
    match f.category.as_str() {
        c @ ("mined" | "refined" | "seized" | "forfeited" | "infused" | "sent" | "received") => {
            if sv(d, "action").as_deref() != Some(c) {
                return out;
            }
            let Some(owner) = sv(d, "owner_id") else { return out };
            let denom = sv(d, "denom").unwrap_or_default();
            let dir = sv(d, "direction").unwrap_or_default();
            let amount = amount_of(d);
            if amount <= 0.0 {
                return out;
            }
            let metric = match (c, denom.as_str(), dir.as_str()) {
                ("mined", "ore", "credit") => "ore_mined",
                ("refined", "ore", "debit") => "ore_refined",
                ("refined", "ualpha", "credit") => "alpha_refined",
                ("seized", "ore", "credit") => "ore_seized_in",
                ("forfeited", "ore", "debit") => "ore_seized_out",
                ("infused", "ualpha", "debit") => "alpha_infused",
                ("sent", "ualpha", "debit") => "alpha_sent",
                ("received", "ualpha", "credit") => "alpha_received",
                _ => return out,
            };
            out.push(base(owner, metric, amount));
        }
        "raid_status" => {
            let status = sv(d, "status").unwrap_or_default();
            let Some((by, on)) = raid_outcome(&status) else { return out };
            let planet = sv(d, "planet_id");
            let defender = sv(d, "player_id");
            let raider = sv(d, "fleet_id").and_then(|fl| (lk.fleet_owner)(&fl));
            let mk = |owner: &String, metric: &'static str, other: &Option<String>| Fact {
                ts_ms: f.ts_ms,
                owner: owner.clone(),
                guild: None,
                metric,
                amount: 1.0,
                other: other.clone(),
                other_guild: None,
                planet: planet.clone(),
                block: block_of(d),
            };
            if let Some(r) = &raider {
                out.push(mk(r, by, &defender));
            }
            if let Some(dfd) = &defender {
                out.push(mk(dfd, on, &raider));
            }
            // The ore a landing took is the ledger's seized/forfeited rows,
            // not this frame's `seized_ore` (one movement, counted once).
        }
        "struct_attack" => {
            let attacker = sv(d, "attackerPlayerId");
            let planet = f.subject.split('.').nth(2).filter(|p| p.starts_with("2-")).map(String::from);
            for shot in d.get("eventAttackShotDetail").and_then(|s| s.as_array()).into_iter().flatten() {
                let destroyed = match shot.get("targetDestroyed") {
                    Some(Value::Bool(b)) => *b,
                    Some(Value::String(s)) => s == "true",
                    _ => false,
                };
                let target = sv(shot, "targetPlayerId");
                if !destroyed {
                    // r24 N1: a hull that took damage and lived is a hit (Now's
                    // Hulls lane, `hit · 1`): the chain's own health before and after.
                    let hp = |k: &str| shot.get(k).and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok())));
                    if let (Some(t), Some(before), Some(after)) = (&target, hp("targetHealthBefore"), hp("targetHealthAfter")) {
                        if after < before {
                            out.push(Fact { ts_ms: f.ts_ms, owner: t.clone(), guild: None, metric: "hulls_hit", amount: 1.0, other: attacker.clone(), other_guild: None, planet: planet.clone(), block: block_of(d) });
                        }
                    }
                    continue;
                }
                let mk = |owner: &String, metric: &'static str, other: &Option<String>| Fact {
                    ts_ms: f.ts_ms,
                    owner: owner.clone(),
                    guild: None,
                    metric,
                    amount: 1.0,
                    other: other.clone(),
                    other_guild: None,
                    planet: planet.clone(),
                    block: block_of(d),
                };
                if let Some(t) = &target {
                    out.push(mk(t, "hulls_lost", &attacker));
                }
                if let Some(a) = &attacker {
                    out.push(mk(a, "hulls_killed", &target));
                }
            }
        }
        _ => {}
    }
    out
}

/// The proof kinds the heartbeat and the rollup count (`pow_solves.task_type`).
pub const PROOF_KINDS: &[(&str, &str)] = &[("MINE", "proofs_mine"), ("REFINE", "proofs_refine"), ("BUILD", "proofs_build"), ("RAID", "proofs_raid")];

pub fn proof_metric(task: &str) -> Option<&'static str> {
    PROOF_KINDS.iter().find(|(t, _)| t.eq_ignore_ascii_case(task)).map(|(_, m)| *m)
}

// ── Reading the record ───────────────────────────────────────────────────────

/// Frames of `categories` in `[from, to)`. `owners` narrows the ledger
/// categories to those owners (the owner index; rows written before the
/// owner column existed are read too); combat categories are always read
/// whole, since our side of a raid or a volley may be the other party.
pub fn read_frames(conn: &Connection, from_ms: f64, to_ms: f64, owners: Option<&[String]>) -> Result<Vec<Frame>, String> {
    let mut out = Vec::new();
    let ledger = serde_json::to_string(LEDGER_CATEGORIES).unwrap_or_default();
    let combat = serde_json::to_string(COMBAT_CATEGORIES).unwrap_or_default();
    let mut push = |sql: &str, params: &[&dyn rusqlite::ToSql]| -> Result<(), String> {
        let mut st = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = st
            .query_map(params, |r| {
                let detail: Option<String> = r.get(3)?;
                Ok(Frame {
                    ts_ms: r.get(0)?,
                    category: r.get(1)?,
                    subject: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    detail: detail.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null),
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(())
    };
    match owners {
        Some(list) => {
            let ids = serde_json::to_string(list).unwrap_or_default();
            push(
                "SELECT ts_ms, category, subject, detail FROM grass_events
                 WHERE category IN (SELECT value FROM json_each(?1))
                   AND (owner_id IN (SELECT value FROM json_each(?2)) OR owner_id IS NULL)
                   AND ts_ms >= ?3 AND ts_ms < ?4",
                &[&ledger, &ids, &from_ms, &to_ms],
            )?;
        }
        None => push(
            "SELECT ts_ms, category, subject, detail FROM grass_events
             WHERE category IN (SELECT value FROM json_each(?1)) AND ts_ms >= ?2 AND ts_ms < ?3",
            &[&ledger, &from_ms, &to_ms],
        )?,
    }
    push(
        "SELECT ts_ms, category, subject, detail FROM grass_events
         WHERE category IN (SELECT value FROM json_each(?1)) AND ts_ms >= ?2 AND ts_ms < ?3",
        &[&combat, &from_ms, &to_ms],
    )?;
    out.sort_by(|a, b| a.ts_ms.total_cmp(&b.ts_ms));
    Ok(out)
}

/// Minutes (epoch minute numbers) in `[from, to)` the record holds a frame
/// for. The block heartbeat arrives every few seconds while the feed is up,
/// so a minute without one is a minute the app heard nothing.
pub fn covered_minutes(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<HashSet<i64>, String> {
    let mut st = conn
        .prepare("SELECT DISTINCT CAST(ts_ms / 60000 AS INTEGER) FROM grass_events WHERE category = 'block' AND ts_ms >= ?1 AND ts_ms < ?2")
        .map_err(|e| e.to_string())?;
    let rows = st.query_map(rusqlite::params![from_ms, to_ms], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string())?;
    rows.collect::<Result<HashSet<_>, _>>().map_err(|e| e.to_string())
}

/// `(ts_ms, task, owner)` of every proof in `[from, to)`.
pub fn read_proofs(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<Vec<(f64, String, Option<String>)>, String> {
    let mut st = conn
        .prepare("SELECT ts_ms, task_type, owner_id FROM pow_solves WHERE ts_ms >= ?1 AND ts_ms < ?2")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

// ── One slot → rows ──────────────────────────────────────────────────────────

/// What the rollup counts as ours.
pub struct Ours {
    pub team: HashSet<String>,
}

/// The rows one slot writes.
#[derive(Debug, Default, PartialEq)]
pub struct SlotRows {
    /// owner → metric → value
    pub owners: BTreeMap<String, BTreeMap<&'static str, f64>>,
    /// (our guild, their guild) → metric → value
    pub pairs: BTreeMap<(String, String), BTreeMap<&'static str, f64>>,
}

fn add(m: &mut BTreeMap<&'static str, f64>, k: &'static str, v: f64) {
    *m.entry(k).or_insert(0.0) += v;
}

/// Is `other` outside the bucket `owner` belongs to? For a player: anyone
/// else. For a guild bucket: another guild (or a module account). For the
/// galaxy: only a module account.
fn crosses(bucket: &str, f: &Fact) -> bool {
    match bucket {
        GALAXY => f.other.is_none(),
        b if b.starts_with("guild:") => f.other_guild.as_deref().map(guild_key).as_deref() != Some(b),
        b => f.other.as_deref() != Some(b),
    }
}

/// The metrics one fact adds to one bucket.
fn fold_into(m: &mut BTreeMap<&'static str, f64>, bucket: &str, f: &Fact, team: Option<&HashSet<String>>) {
    match f.metric {
        "alpha_sent" | "alpha_received" => {
            let sent = f.metric == "alpha_sent";
            if crosses(bucket, f) {
                add(m, if sent { "alpha_out" } else { "alpha_in" }, f.amount);
                if let (Some(team), Some(o)) = (team, f.other.as_deref()) {
                    if team.contains(o) {
                        add(m, if sent { "alpha_out_team" } else { "alpha_in_team" }, f.amount);
                    }
                }
            }
        }
        k => add(m, k, f.amount),
    }
}

/// Fold a slot's facts and proofs into rows. Pure.
pub fn rows_of(facts: &[Fact], proofs: &[(f64, String, Option<String>)], ours: &Ours, lk: &Lookups) -> SlotRows {
    let mut rows = SlotRows::default();
    let mut guild_cache: HashMap<String, Option<String>> = HashMap::new();
    let mut guild_of = |p: &str| -> Option<String> {
        guild_cache.entry(p.to_string()).or_insert_with(|| (lk.guild_of)(p)).clone()
    };
    for f in facts {
        let ours_owner = ours.team.contains(&f.owner);
        if ours_owner {
            fold_into(rows.owners.entry(f.owner.clone()).or_default(), &f.owner, f, Some(&ours.team));
        }
        // A guild vault's own rows carry its id as the owner.
        let g = f.guild.clone().or_else(|| if f.owner.starts_with("0-") { Some(f.owner.clone()) } else { guild_of(&f.owner) });
        let mut f2 = f.clone();
        if f2.other_guild.is_none() {
            f2.other_guild = f2.other.as_deref().and_then(|o| if o.starts_with("0-") { Some(o.to_string()) } else { guild_of(o) });
        }
        if let Some(g) = &g {
            let key = guild_key(g);
            fold_into(rows.owners.entry(key.clone()).or_default(), &key, &f2, None);
        }
        fold_into(rows.owners.entry(GALAXY.to_string()).or_default(), GALAXY, &f2, None);
        if ours_owner {
            if let Some(g) = &g {
                let their = f2.other_guild.clone().unwrap_or_else(|| "noGuild".into());
                let pm = rows.pairs.entry((g.clone(), their)).or_default();
                let metric = match f.metric {
                    "ore_seized_in" => Some("ore_in"),
                    "ore_seized_out" => Some("ore_out"),
                    "alpha_sent" => Some("alpha_paid_out"),
                    "alpha_received" => Some("alpha_paid_in"),
                    "hulls_lost" | "hulls_killed" => Some(f.metric),
                    m if m.starts_with("raids_") => Some(m),
                    _ => None,
                };
                if let Some(m) = metric {
                    add(pm, m, f.amount);
                }
            }
        }
    }
    for (_, task, owner) in proofs {
        let (Some(owner), Some(metric)) = (owner.as_deref(), proof_metric(task)) else { continue };
        if ours.team.contains(owner) {
            add(rows.owners.entry(owner.to_string()).or_default(), metric, 1.0);
        }
    }
    rows
}

/// Roll one slot up from the record and write it. Idempotent: the slot's
/// derived rows are replaced; hook rows stay. A slot the record holds no
/// frame for is not written (it stays the gap). Returns the minutes covered.
pub fn roll_slot(conn: &Connection, slot_ms: i64, ours: &Ours, lk: &Lookups, now_ms: f64) -> Result<u32, String> {
    let from = slot_ms as f64;
    let to = (slot_ms + SLOT_MS) as f64;
    let covered = covered_minutes(conn, from, to)?.len() as u32;
    if covered == 0 {
        return Ok(0);
    }
    let frames = read_frames(conn, from, to, None)?;
    let facts: Vec<Fact> = frames.iter().flat_map(|f| facts_of(f, lk)).collect();
    let proofs = read_proofs(conn, from, to)?;
    let rows = rows_of(&facts, &proofs, ours, lk);
    write_slot(conn, slot_ms, &rows, covered, now_ms).map_err(|e| e.to_string())?;
    Ok(covered)
}

pub fn write_slot(conn: &Connection, slot_ms: i64, rows: &SlotRows, covered: u32, now_ms: f64) -> Result<(), rusqlite::Error> {
    let day = day_of(slot_ms);
    conn.execute_batch("BEGIN")?;
    let res = (|| -> Result<(), rusqlite::Error> {
        conn.execute("DELETE FROM daily_rollup WHERE slot_ms = ?1 AND src = 'grass'", [slot_ms])?;
        conn.execute("DELETE FROM pair_rollup WHERE slot_ms = ?1 AND src = 'grass'", [slot_ms])?;
        {
            let mut st = conn.prepare(
                "INSERT INTO daily_rollup (slot_ms, day, owner_id, metric, value, src) VALUES (?1,?2,?3,?4,?5,'grass')
                 ON CONFLICT(slot_ms, owner_id, metric) DO UPDATE SET value = excluded.value, src = 'grass'",
            )?;
            for (owner, ms) in &rows.owners {
                for (m, v) in ms {
                    st.execute(rusqlite::params![slot_ms, day, owner, m, v])?;
                }
            }
        }
        {
            let mut st = conn.prepare(
                "INSERT INTO pair_rollup (slot_ms, day, our_guild, their_guild, metric, value, src) VALUES (?1,?2,?3,?4,?5,?6,'grass')
                 ON CONFLICT(slot_ms, our_guild, their_guild, metric) DO UPDATE SET value = excluded.value, src = 'grass'",
            )?;
            for ((ours, theirs), ms) in &rows.pairs {
                for (m, v) in ms {
                    st.execute(rusqlite::params![slot_ms, day, ours, theirs, m, v])?;
                }
            }
        }
        conn.execute(
            "INSERT INTO rollup_slots (slot_ms, day, written_ms, covered_min) VALUES (?1,?2,?3,?4)
             ON CONFLICT(slot_ms) DO UPDATE SET written_ms = excluded.written_ms, covered_min = excluded.covered_min",
            rusqlite::params![slot_ms, day, now_ms, covered],
        )?;
        Ok(())
    })();
    match res {
        Ok(()) => conn.execute_batch("COMMIT"),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

/// Drop everything older than [`KEEP_DAYS`].
pub fn prune(conn: &Connection, now_ms: f64) -> Result<usize, rusqlite::Error> {
    let cutoff = slot_start(now_ms) - KEEP_DAYS * DAY_MS;
    let mut n = 0;
    for t in ["daily_rollup", "pair_rollup", "rollup_slots"] {
        n += conn.execute(&format!("DELETE FROM {t} WHERE slot_ms < ?1"), [cutoff])?;
    }
    Ok(n)
}

/// Slots already written.
pub fn written_slots(conn: &Connection, from_ms: i64, to_ms: i64) -> Result<BTreeMap<i64, u32>, String> {
    let mut st = conn
        .prepare("SELECT slot_ms, covered_min FROM rollup_slots WHERE slot_ms >= ?1 AND slot_ms < ?2")
        .map_err(|e| e.to_string())?;
    let rows = st.query_map([from_ms, to_ms], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?.max(0) as u32))).map_err(|e| e.to_string())?;
    rows.collect::<Result<BTreeMap<_, _>, _>>().map_err(|e| e.to_string())
}

/// The first slot the rollup holds: the start of its record. Before it, a
/// rung reads "no record".
pub fn first_slot(conn: &Connection) -> Result<Option<i64>, String> {
    conn.query_row("SELECT MIN(slot_ms) FROM rollup_slots", [], |r| r.get::<_, Option<i64>>(0)).map_err(|e| e.to_string())
}

/// `slot → metric → Σ value` over `owners` in `[from, to)`.
pub fn read_owner_slots(conn: &Connection, owners: &[String], from_ms: i64, to_ms: i64) -> Result<BTreeMap<i64, BTreeMap<String, f64>>, String> {
    let ids = serde_json::to_string(owners).unwrap_or_default();
    let mut st = conn
        .prepare(
            "SELECT slot_ms, metric, SUM(value) FROM daily_rollup
             WHERE owner_id IN (SELECT value FROM json_each(?1)) AND slot_ms >= ?2 AND slot_ms < ?3
             GROUP BY slot_ms, metric",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![ids, from_ms, to_ms], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?)))
        .map_err(|e| e.to_string())?;
    let mut out: BTreeMap<i64, BTreeMap<String, f64>> = BTreeMap::new();
    for r in rows {
        let (s, m, v) = r.map_err(|e| e.to_string())?;
        out.entry(s).or_default().insert(m, v);
    }
    Ok(out)
}

/// `slot → (their guild, metric) → value` for one of our guilds.
pub fn read_pair_slots(conn: &Connection, our_guild: &str, from_ms: i64, to_ms: i64) -> Result<BTreeMap<i64, BTreeMap<(String, String), f64>>, String> {
    let mut st = conn
        .prepare("SELECT slot_ms, their_guild, metric, value FROM pair_rollup WHERE our_guild = ?1 AND slot_ms >= ?2 AND slot_ms < ?3")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![our_guild, from_ms, to_ms], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, f64>(3)?)))
        .map_err(|e| e.to_string())?;
    let mut out: BTreeMap<i64, BTreeMap<(String, String), f64>> = BTreeMap::new();
    for r in rows {
        let (s, g, m, v) = r.map_err(|e| e.to_string())?;
        *out.entry(s).or_default().entry((g, m)).or_insert(0.0) += v;
    }
    Ok(out)
}

// ── Hooks (track 2C writes through these) ────────────────────────────────────

/// Add `amount` to `metric` for `owner` in the slot holding `at_ms`. For
/// facts the record cannot rebuild (hours erased, a rebuild finished, a
/// member moved): they add up and survive a re-roll of the slot. Runs off
/// the caller's thread.
#[allow(dead_code)] // track 2C (record hooks) writes through this
pub fn note_hook(owner: &str, metric: &str, amount: f64, at_ms: f64) {
    if cfg!(test) || !amount.is_finite() {
        return;
    }
    let (owner, metric) = (owner.to_string(), metric.to_string());
    std::thread::spawn(move || {
        if let Ok(conn) = crate::mcp::telemetry::write_conn() {
            let _ = hook_add(&conn, &owner, &metric, amount, at_ms);
        }
    });
}

/// [`note_hook`] for a guild pair.
#[allow(dead_code)] // track 2C (record hooks) writes through this
pub fn note_pair_hook(our_guild: &str, their_guild: &str, metric: &str, amount: f64, at_ms: f64) {
    if cfg!(test) || !amount.is_finite() {
        return;
    }
    let (a, b, m) = (our_guild.to_string(), their_guild.to_string(), metric.to_string());
    std::thread::spawn(move || {
        if let Ok(conn) = crate::mcp::telemetry::write_conn() {
            let _ = pair_hook_add(&conn, &a, &b, &m, amount, at_ms);
        }
    });
}

pub fn hook_add(conn: &Connection, owner: &str, metric: &str, amount: f64, at_ms: f64) -> Result<(), rusqlite::Error> {
    let slot = slot_start(at_ms);
    conn.execute(
        "INSERT INTO daily_rollup (slot_ms, day, owner_id, metric, value, src) VALUES (?1,?2,?3,?4,?5,'hook')
         ON CONFLICT(slot_ms, owner_id, metric) DO UPDATE SET value = value + excluded.value",
        rusqlite::params![slot, day_of(slot), owner, metric, amount],
    )?;
    Ok(())
}

#[allow(dead_code)] // track 2C (record hooks) writes through this
pub fn pair_hook_add(conn: &Connection, our: &str, their: &str, metric: &str, amount: f64, at_ms: f64) -> Result<(), rusqlite::Error> {
    let slot = slot_start(at_ms);
    conn.execute(
        "INSERT INTO pair_rollup (slot_ms, day, our_guild, their_guild, metric, value, src) VALUES (?1,?2,?3,?4,?5,?6,'hook')
         ON CONFLICT(slot_ms, our_guild, their_guild, metric) DO UPDATE SET value = value + excluded.value",
        rusqlite::params![slot, day_of(slot), our, their, metric, amount],
    )?;
    Ok(())
}

// ── The background roll ──────────────────────────────────────────────────────

/// Everything ours, for the rollup: the primary and every registered player.
pub fn ours_live() -> Ours {
    let team = crate::mcp::virtual_players::collect_targets(true).into_iter().map(|(p, _, _)| p.as_str().to_string()).collect();
    Ours { team }
}

/// One pass: roll every completed slot the record reaches that is not
/// written yet, fill a slice of old rows' owner column, prune past a year.
/// Blocking; returns how many slots it wrote.
pub fn pass(now_ms: f64) -> Result<usize, String> {
    let conn = crate::mcp::telemetry::write_conn()?;
    ensure_schema(&conn).map_err(|e| e.to_string())?;
    let _ = crate::mcp::telemetry::backfill_grass_owners(&conn, 20_000);
    let last_done = slot_start(now_ms) - SLOT_MS;
    let first = slot_start(now_ms - 8.0 * DAY_MS as f64);
    let have = written_slots(&conn, first, last_done + SLOT_MS)?;
    let ours = ours_live();
    let lk = Lookups::live();
    let mut wrote = 0;
    let mut s = first;
    while s <= last_done {
        if !have.contains_key(&s) && roll_slot(&conn, s, &ours, &lk, now_ms)? > 0 {
            wrote += 1;
        }
        s += SLOT_MS;
    }
    prune(&conn, now_ms).map_err(|e| e.to_string())?;
    Ok(wrote)
}

/// Start the roll: shortly after launch, then every ten minutes.
pub fn start() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(std::time::Duration::from_secs(90)).await;
        loop {
            match tokio::task::spawn_blocking(|| pass(now_millis())).await {
                Ok(Ok(n)) if n > 0 => crate::mcp::telemetry::tlog("rollup", crate::mcp::telemetry::Sev::Info, format!("rolled up {n} slots")),
                Ok(Err(e)) => crate::mcp::telemetry::tlog("rollup", crate::mcp::telemetry::Sev::Warn, format!("rollup pass failed: {e}")),
                _ => {}
            }
            tokio::time::sleep(std::time::Duration::from_secs(600)).await;
        }
    });
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

    pub(crate) fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE grass_events (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, category TEXT NOT NULL, subject TEXT, detail TEXT, owner_id TEXT);
             CREATE TABLE pow_solves (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, object_id TEXT NOT NULL, task_type TEXT NOT NULL, engine TEXT NOT NULL,
               difficulty INTEGER NOT NULL, difficulty_target INTEGER NOT NULL, duration_ms REAL NOT NULL, iterations INTEGER, hashrate REAL, struct_type TEXT, planet_id TEXT, owner_id TEXT);",
        )
        .unwrap();
        ensure_schema(&c).unwrap();
        c
    }

    fn put(c: &Connection, ts: f64, cat: &str, subject: &str, d: Value) {
        let owner = crate::mcp::telemetry::grass_owner(&d).unwrap_or_default();
        c.execute(
            "INSERT INTO grass_events (ts_ms, category, subject, detail, owner_id) VALUES (?1,?2,?3,?4,?5)",
            rusqlite::params![ts, cat, subject, d.to_string(), owner],
        )
        .unwrap();
    }

    fn ledger(action: &str, denom: &str, dir: &str, owner: &str, guild: &str, amount: f64, other: Option<(&str, &str)>) -> Value {
        json!({
            "action": action, "denom": denom, "direction": dir, "owner_id": owner, "owner_type": "player",
            "player_id": owner, "guild_id": guild, "amount_p": amount,
            "counterparty_owner_id": other.map(|o| o.0), "counterparty_guild_id": other.map(|o| o.1).unwrap_or("noGuild"),
        })
    }

    fn lk_fn(f: &str) -> Option<String> {
        f.strip_prefix("9-").map(|n| format!("1-{n}"))
    }
    fn guild_fn(p: &str) -> Option<String> {
        match p {
            "1-1" | "1-2" | "1-3" => Some("0-1".into()),
            "1-50" | "1-51" => Some("0-9".into()),
            _ => None,
        }
    }
    fn lk() -> Lookups<'static> {
        Lookups { fleet_owner: &lk_fn, guild_of: &guild_fn }
    }
    fn ours() -> Ours {
        Ours { team: ["1-1", "1-2", "1-3"].iter().map(|s| s.to_string()).collect() }
    }

    const T0: i64 = 1_796_256_000_000; // a slot boundary (divisible by 6 h)

    fn fill(c: &Connection) {
        assert_eq!(T0 % SLOT_MS, 0);
        for m in 0..360 {
            put(c, (T0 + m * MINUTE_MS) as f64, "block", "structs.block", json!({"height": m}));
        }
        let t = |min: i64| (T0 + min * MINUTE_MS + 5_000) as f64;
        put(c, t(10), "mined", "s", ledger("mined", "ore", "credit", "1-2", "0-1", 3.0, None));
        put(c, t(11), "seized", "s", ledger("seized", "ore", "credit", "1-3", "0-1", 320.0, Some(("1-50", "0-9"))));
        put(c, t(11), "forfeited", "s", ledger("forfeited", "ore", "debit", "1-50", "0-9", 320.0, Some(("1-3", "0-1"))));
        put(c, t(12), "raid_status", "structs.planet.2-50.1-50", json!({"status": "raidSuccessful", "planet_id": "2-50", "player_id": "1-50", "fleet_id": "9-3", "seized_ore": "320"}));
        put(c, t(20), "refined", "s", ledger("refined", "ore", "debit", "1-2", "0-1", 1.0, None));
        put(c, t(20), "refined", "s", ledger("refined", "ualpha", "credit", "1-2", "0-1", 1_000_000.0, None));
        put(c, t(30), "sent", "s", ledger("sent", "ualpha", "debit", "1-2", "0-1", 1_000_000.0, Some(("1-1", "0-1"))));
        put(c, t(30), "received", "s", ledger("received", "ualpha", "credit", "1-1", "0-1", 1_000_000.0, Some(("1-2", "0-1"))));
        put(c, t(40), "sent", "s", ledger("sent", "ualpha", "debit", "1-1", "0-1", 2_000_000.0, Some(("1-51", "0-9"))));
        put(c, t(50), "raid_status", "structs.planet.2-1.1-1", json!({"status": "attackerDefeated", "planet_id": "2-1", "player_id": "1-1", "fleet_id": "9-51"}));
        c.execute("INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, owner_id) VALUES (?1,'5-1','MINE','gpu',5,14000,1.0,'1-2')", [t(9)]).unwrap();
    }

    #[test]
    fn a_slot_rolls_up_owner_guild_and_galaxy_rows() {
        let c = db();
        fill(&c);
        assert_eq!(roll_slot(&c, T0, &ours(), &lk(), 0.0).unwrap(), 360);
        let r = read_owner_slots(&c, &["1-2".into()], T0, T0 + SLOT_MS).unwrap();
        let m = &r[&T0];
        assert_eq!(m["ore_mined"], 3.0);
        assert_eq!(m["alpha_refined"], 1_000_000.0);
        assert_eq!(m["alpha_out"], 1_000_000.0);
        assert_eq!(m["alpha_out_team"], 1_000_000.0);
        assert_eq!(m["proofs_mine"], 1.0);
        let r = read_owner_slots(&c, &["1-3".into()], T0, T0 + SLOT_MS).unwrap();
        assert_eq!(r[&T0]["ore_seized_in"], 320.0);
        assert_eq!(r[&T0]["raids_by_landed"], 1.0);
        let r = read_owner_slots(&c, &["1-1".into()], T0, T0 + SLOT_MS).unwrap();
        assert_eq!(r[&T0]["raids_on_repelled"], 1.0);
        // The guild bucket: the sweep 1-2 → 1-1 stays inside 0-1; the bounty leaves.
        let g = read_owner_slots(&c, &[guild_key("0-1")], T0, T0 + SLOT_MS).unwrap();
        assert_eq!(g[&T0]["alpha_out"], 2_000_000.0);
        assert!(!g[&T0].contains_key("alpha_in"));
        // Outsiders are in the galaxy's row, never in an owner row of ours.
        let gx = read_owner_slots(&c, &[GALAXY.into()], T0, T0 + SLOT_MS).unwrap();
        assert_eq!(gx[&T0]["ore_seized_out"], 320.0);
        assert!(read_owner_slots(&c, &["1-50".into()], T0, T0 + SLOT_MS).unwrap().is_empty());
    }

    #[test]
    fn rolling_a_slot_twice_writes_the_same_rows_and_keeps_hook_rows() {
        let c = db();
        fill(&c);
        roll_slot(&c, T0, &ours(), &lk(), 0.0).unwrap();
        hook_add(&c, "1-1", "hours_erased_by_fire", 11.8, (T0 + 1000) as f64).unwrap();
        let count = |c: &Connection| c.query_row("SELECT COUNT(*), SUM(value) FROM daily_rollup", [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, f64>(1)?))).unwrap();
        let once = count(&c);
        roll_slot(&c, T0, &ours(), &lk(), 1.0).unwrap();
        assert_eq!(count(&c), once);
        let r = read_owner_slots(&c, &["1-1".into()], T0, T0 + SLOT_MS).unwrap();
        assert_eq!(r[&T0]["hours_erased_by_fire"], 11.8);
    }

    #[test]
    fn pair_rows_sum_to_our_owner_rows() {
        let c = db();
        fill(&c);
        roll_slot(&c, T0, &ours(), &lk(), 0.0).unwrap();
        let pairs = read_pair_slots(&c, "0-1", T0, T0 + SLOT_MS).unwrap();
        let p = &pairs[&T0];
        let sum = |m: &str| p.iter().filter(|((_, k), _)| k == m).map(|(_, v)| *v).sum::<f64>();
        let team: Vec<String> = ours().team.into_iter().collect();
        let owners = read_owner_slots(&c, &team, T0, T0 + SLOT_MS).unwrap();
        let o = &owners[&T0];
        assert_eq!(sum("ore_in"), o["ore_seized_in"]);
        assert_eq!(sum("raids_by_landed"), o["raids_by_landed"]);
        assert_eq!(sum("raids_on_repelled"), o["raids_on_repelled"]);
        // α paid both ways: every send of ours, inside the guild or out.
        let sent: f64 = facts_sum(&c, "alpha_sent");
        assert_eq!(sum("alpha_paid_out"), sent);
        assert_eq!(p[&("0-9".to_string(), "ore_in".to_string())], 320.0);
    }

    fn facts_sum(c: &Connection, metric: &str) -> f64 {
        let frames = read_frames(c, T0 as f64, (T0 + SLOT_MS) as f64, None).unwrap();
        let team = ours().team;
        frames.iter().flat_map(|f| facts_of(f, &lk())).filter(|f| f.metric == metric && team.contains(&f.owner)).map(|f| f.amount).sum()
    }

    #[test]
    fn an_unheard_slot_is_never_written_and_reads_as_absent() {
        let c = db();
        assert_eq!(roll_slot(&c, T0, &ours(), &lk(), 0.0).unwrap(), 0);
        assert!(written_slots(&c, T0, T0 + SLOT_MS).unwrap().is_empty());
        assert_eq!(first_slot(&c).unwrap(), None);
    }

    #[test]
    fn prune_keeps_a_year_and_nothing_older() {
        let c = db();
        let now = (T0 + 400 * DAY_MS) as f64;
        let old = SlotRows { owners: [("1-1".to_string(), [("ore_mined", 1.0)].into_iter().collect())].into_iter().collect(), ..Default::default() };
        write_slot(&c, T0, &old, 10, 0.0).unwrap();
        write_slot(&c, T0 + 100 * DAY_MS, &old, 10, 0.0).unwrap();
        prune(&c, now).unwrap();
        let left: Vec<i64> = written_slots(&c, 0, i64::MAX).unwrap().into_keys().collect();
        assert_eq!(left, vec![T0 + 100 * DAY_MS]);
        let rows: i64 = c.query_row("SELECT COUNT(*) FROM daily_rollup", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 1);
    }

    #[test]
    fn the_seven_day_sweep_leaves_the_rollup_alone() {
        let c = db();
        c.execute_batch(
            "CREATE TABLE events (id INTEGER PRIMARY KEY, ts_ms REAL); CREATE TABLE loop_runs (run_id INTEGER PRIMARY KEY, started_ms REAL);
             CREATE TABLE tx_attempts (id INTEGER PRIMARY KEY, ts_ms REAL); CREATE TABLE tx_builds (id INTEGER PRIMARY KEY, ts_ms REAL);
             CREATE TABLE ui_events (id INTEGER PRIMARY KEY, ts_ms REAL);",
        )
        .unwrap();
        fill(&c);
        roll_slot(&c, T0, &ours(), &lk(), 0.0).unwrap();
        let before: i64 = c.query_row("SELECT COUNT(*) FROM daily_rollup", [], |r| r.get(0)).unwrap();
        crate::mcp::telemetry::sweep_retention(&c, (T0 + 30 * DAY_MS) as f64).unwrap();
        let grass: i64 = c.query_row("SELECT COUNT(*) FROM grass_events", [], |r| r.get(0)).unwrap();
        assert_eq!(grass, 0, "the record itself is swept");
        let after: i64 = c.query_row("SELECT COUNT(*) FROM daily_rollup", [], |r| r.get(0)).unwrap();
        assert_eq!(before, after);
        assert_eq!(written_slots(&c, 0, i64::MAX).unwrap().len(), 1);
        for t in crate::mcp::telemetry::RETENTION_EXEMPT {
            let n: i64 = c.query_row(&format!("SELECT COUNT(*) FROM {t}"), [], |r| r.get(0)).unwrap();
            assert!(n > 0, "{t} emptied by the sweep");
        }
    }

    /// The classifier keeps `rates::fold_frame`'s leg rules: for the three
    /// production categories both count exactly the same.
    #[test]
    fn facts_agree_with_the_rates_fold() {
        let ours_fn = |p: &str| ours().team.contains(p);
        let frames = [
            ("mined", ledger("mined", "ore", "credit", "1-2", "0-1", 3.0, None)),
            ("mined", ledger("mined", "ore", "credit", "1-50", "0-9", 3.0, None)),
            ("refined", ledger("refined", "ore", "debit", "1-2", "0-1", 1.0, None)),
            ("refined", ledger("refined", "ualpha", "credit", "1-2", "0-1", 1e6, None)),
            ("seized", ledger("seized", "ore", "credit", "1-3", "0-1", 320.0, Some(("1-50", "0-9")))),
            ("forfeited", ledger("forfeited", "ore", "debit", "1-3", "0-1", 10.0, Some(("1-50", "0-9")))),
        ];
        for (kind, metric) in [(crate::mcp::rates::Kind::Mined, "ore_mined"), (crate::mcp::rates::Kind::Refined, "alpha_refined"), (crate::mcp::rates::Kind::Seized, "ore_seized_in")] {
            let a: f64 = frames.iter().flat_map(|(c, d)| crate::mcp::rates::fold_frame(c, d, ours_fn)).filter(|(k, _)| *k == kind).map(|(_, v)| v).sum();
            let b: f64 = frames
                .iter()
                .flat_map(|(c, d)| facts_of(&Frame { ts_ms: 0.0, category: c.to_string(), subject: String::new(), detail: d.clone() }, &lk()))
                .filter(|f| f.metric == metric && ours_fn(&f.owner))
                .map(|f| f.amount)
                .sum();
            assert_eq!(a, b, "{metric}");
        }
    }

    #[test]
    fn only_the_moved_denom_and_the_owner_s_own_leg_count() {
        let f = |cat: &str, d: Value| facts_of(&Frame { ts_ms: 0.0, category: cat.into(), subject: String::new(), detail: d }, &lk());
        // The infusion's stake leg is not α leaving.
        assert!(f("infused", ledger("infused", "ualpha.infused", "credit", "1-1", "0-1", 6e6, None)).is_empty());
        assert_eq!(f("infused", ledger("infused", "ualpha", "debit", "1-1", "0-1", 6e6, None))[0].metric, "alpha_infused");
        // A category and an action that disagree say nothing.
        assert!(f("mined", ledger("refined", "ore", "credit", "1-1", "0-1", 1.0, None)).is_empty());
        // A raid that has not ended is not an outcome.
        assert!(f("raid_status", json!({"status": "shieldsVulnerable", "player_id": "1-50", "fleet_id": "9-1"})).is_empty());
        let landed = f("raid_status", json!({"status": "raidSuccessful", "player_id": "1-50", "fleet_id": "9-1", "planet_id": "2-50"}));
        assert_eq!(landed.iter().map(|x| (x.owner.as_str(), x.metric)).collect::<Vec<_>>(), vec![("1-1", "raids_by_landed"), ("1-50", "raids_on_landed")]);
    }
}
