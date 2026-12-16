//! Diplomacy (r24 6B, board D1): what lies between our guilds and another.
//!
//! Fourteen days is past the seven the record keeps, so the war account and
//! the between-us chart read the rollup's `pair_rollup` (A5): per (our guild,
//! their guild) per six-hour slot, raids each way by outcome, ore each way,
//! hulls each way, α paid each way, and the hours a hook wrote (erased by
//! fire, dealt, their own act). Our side is every guild a player of ours
//! stands in: the pair rows of all of them add up.
//!
//! * A slot the rollup wrote is a value (a written slot with no row is a true
//!   0: nothing happened between us). A slot it has not written yet but the
//!   record still covers (the current slot, a pass not yet run) is folded
//!   from the record with the rollup's own classifier, so the two agree.
//!   Every other slot is the "no record" gap: `null`, never 0. Before the
//!   rollup's first slot there is nothing at all (§4 risk 6).
//! * Marks (the form guide and the chart's lanes) are the record's own raids
//!   and kills with who and where, inside the seven days it keeps; an older
//!   written slot gives its counts as one coarse mark per outcome.
//!
//! One command, `mcp_diplomacy({window?, guild?, yours?})`: with `guild` its
//! series and marks; without, every guild with something between us (totals
//! and marks), plus the combat lists with `Yours · Allies · Partners` counted
//! over `yours` (the guilds you hold; 2B's `snapshot_with`).

use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::rollup::{self, Fact, Frame, Lookups, SLOT_MS};

const MINUTE_MS: i64 = 60_000;
/// The most guilds the overview answers for (the busiest first).
const MAX_GUILDS: usize = 24;

// ── The window ───────────────────────────────────────────────────────────────

/// The rungs the rollup can answer: it keeps six-hour slots, so nothing
/// shorter than a week (D1's ladder draws 1h · 8h · 24h dim).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PairWindow {
    D7,
    D14,
    D30,
}

impl PairWindow {
    pub fn parse(s: Option<&str>) -> Result<PairWindow, String> {
        Ok(match s.map(|x| x.trim().to_ascii_lowercase()).as_deref().unwrap_or("14d") {
            "7d" => PairWindow::D7,
            "14d" | "" => PairWindow::D14,
            "30d" => PairWindow::D30,
            other => return Err(format!("window '{other}': between us is kept in 6-hour slots (7d, 14d, 30d)")),
        })
    }
    pub fn word(self) -> &'static str {
        match self {
            PairWindow::D7 => "7d",
            PairWindow::D14 => "14d",
            PairWindow::D30 => "30d",
        }
    }
    pub fn span_ms(self) -> i64 {
        rollup::DAY_MS
            * match self {
                PairWindow::D7 => 7,
                PairWindow::D14 => 14,
                PairWindow::D30 => 30,
            }
    }
    /// The slot starts, oldest first: the slot holding the window's start to
    /// the slot holding now.
    pub fn slots(self, now_ms: f64) -> Vec<i64> {
        let first = rollup::slot_start(now_ms - self.span_ms() as f64);
        let last = rollup::slot_start(now_ms);
        (0..=((last - first) / SLOT_MS)).map(|i| first + i * SLOT_MS).collect()
    }
}

// ── What one read holds ──────────────────────────────────────────────────────

/// One mark: a raid or a kill between us. `side` is `by` (ours on them) or
/// `on` (theirs on us); `kind` is the outcome (`landed` · `defeated` · `left`
/// · `voided` by us; `landed` · `repelled` · `attacker_left` · `voided` on
/// us) or a hull (`destroyed` by us, `lost` on us).
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct Mark {
    pub t_ms: f64,
    pub guild: String,
    pub side: &'static str,
    pub kind: &'static str,
    pub count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ours: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theirs: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub planet: Option<String>,
    /// From a rollup slot's counts, not the record: placed at the slot's middle.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub coarse: bool,
}

/// Everything one answer is folded from.
#[derive(Debug, Default)]
pub struct World {
    pub now_ms: f64,
    pub slots: Vec<i64>,
    /// The rollup's first slot (its record starts there).
    pub first_slot: Option<i64>,
    /// The record's (grass_events) first heard moment.
    pub record_from_ms: Option<f64>,
    /// Slots with a value: written by the rollup, or covered by the record.
    pub present: BTreeSet<i64>,
    /// their guild → slot → metric → value (our guilds summed).
    pub rows: BTreeMap<String, BTreeMap<i64, BTreeMap<String, f64>>>,
    /// Marks from the record (inside the seven days it keeps).
    pub marks: Vec<Mark>,
}

/// The raid and hull metrics, as a side and a kind.
fn mark_of(metric: &str) -> Option<(&'static str, &'static str)> {
    Some(match metric {
        "raids_by_landed" => ("by", "landed"),
        "raids_by_defeated" => ("by", "defeated"),
        "raids_by_left" => ("by", "left"),
        "raids_by_voided" => ("by", "voided"),
        "raids_on_landed" => ("on", "landed"),
        "raids_on_repelled" => ("on", "repelled"),
        "raids_on_left" => ("on", "attacker_left"),
        "raids_on_voided" => ("on", "voided"),
        "hulls_killed" => ("by", "destroyed"),
        "hulls_lost" => ("on", "lost"),
        _ => return None,
    })
}

/// The guild on the other side of a fact, by whole id.
fn their_guild(f: &Fact, lk: &Lookups) -> Option<String> {
    if let Some(g) = &f.other_guild {
        return Some(g.clone());
    }
    let o = f.other.as_deref()?;
    if o.starts_with("0-") {
        return Some(o.to_string());
    }
    (lk.guild_of)(o)
}

/// Marks from the record's facts: ours (owner on our team) against a player
/// of another guild. Hulls lost or killed in one volley at one planet in one
/// minute are one mark with their count. Pure.
pub fn marks_of(facts: &[Fact], team: &HashSet<String>, lk: &Lookups, only: Option<&str>, yours: &HashSet<String>) -> Vec<Mark> {
    let mut out = Vec::new();
    let mut hulls: BTreeMap<(i64, &'static str, String, String), Mark> = BTreeMap::new();
    for f in facts {
        if !team.contains(&f.owner) {
            continue;
        }
        let Some((side, kind)) = mark_of(f.metric) else { continue };
        let Some(g) = their_guild(f, lk) else { continue };
        if yours.contains(&g) || only.is_some_and(|o| o != g) {
            continue;
        }
        let m = Mark { t_ms: f.ts_ms, guild: g.clone(), side, kind, count: 1, ours: Some(f.owner.clone()), theirs: f.other.clone(), planet: f.planet.clone(), coarse: false };
        if f.metric.starts_with("hulls_") {
            let key = ((f.ts_ms as i64).div_euclid(MINUTE_MS), kind, g, f.planet.clone().unwrap_or_default());
            hulls.entry(key).and_modify(|x| x.count += 1).or_insert(m);
        } else {
            out.push(m);
        }
    }
    out.extend(hulls.into_values());
    out.sort_by(|a, b| a.t_ms.total_cmp(&b.t_ms));
    out
}

// ── Reading ──────────────────────────────────────────────────────────────────

/// `their → slot → metric → Σ value` over every one of our guilds.
pub fn read_pair_rows(conn: &Connection, from_ms: i64, to_ms: i64, only: Option<&str>) -> Result<BTreeMap<String, BTreeMap<i64, BTreeMap<String, f64>>>, String> {
    let mut st = conn
        .prepare(
            "SELECT slot_ms, their_guild, metric, SUM(value) FROM pair_rollup
             WHERE slot_ms >= ?1 AND slot_ms < ?2 AND (?3 IS NULL OR their_guild = ?3)
             GROUP BY slot_ms, their_guild, metric",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms, only], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, f64>(3)?)))
        .map_err(|e| e.to_string())?;
    let mut out: BTreeMap<String, BTreeMap<i64, BTreeMap<String, f64>>> = BTreeMap::new();
    for r in rows {
        let (s, g, m, v) = r.map_err(|e| e.to_string())?;
        *out.entry(g).or_default().entry(s).or_default().entry(m).or_insert(0.0) += v;
    }
    Ok(out)
}

fn record_from(conn: &Connection) -> Result<Option<f64>, String> {
    conn.query_row("SELECT MIN(ts_ms) FROM grass_events WHERE category = 'block'", [], |r| r.get::<_, Option<f64>>(0)).map_err(|e| e.to_string())
}

/// Combat frames (raids, volleys) in `[from, to)`.
fn combat_frames(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<Vec<Frame>, String> {
    let cats = serde_json::to_string(rollup::COMBAT_CATEGORIES).unwrap_or_default();
    let mut st = conn
        .prepare("SELECT ts_ms, category, subject, detail FROM grass_events WHERE category IN (SELECT value FROM json_each(?1)) AND ts_ms >= ?2 AND ts_ms < ?3 ORDER BY ts_ms")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![cats, from_ms, to_ms], |r| {
            let detail: Option<String> = r.get(3)?;
            Ok(Frame {
                ts_ms: r.get(0)?,
                category: r.get(1)?,
                subject: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                detail: detail.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null),
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Read what lies between us over `w`: the rollup's pair rows, the record's
/// fold for slots the rollup has not written, and the record's marks.
pub fn read_world(conn: &Connection, w: PairWindow, now_ms: f64, team: &HashSet<String>, lk: &Lookups, only: Option<&str>, yours: &HashSet<String>) -> Result<World, String> {
    let slots = w.slots(now_ms);
    let (first, end) = (slots[0], *slots.last().unwrap_or(&slots[0]) + SLOT_MS);
    let written = rollup::written_slots(conn, first, end)?;
    let mut rows = read_pair_rows(conn, first, end, only)?;
    let record_from_ms = record_from(conn)?;
    let mut present: BTreeSet<i64> = written.keys().copied().collect();
    let ours = rollup::Ours { team: team.clone() };
    let owners: Vec<String> = team.iter().cloned().collect();
    // Slots the rollup has not written that the record still covers.
    for &s in &slots {
        if written.contains_key(&s) || record_from_ms.map_or(true, |r| (s + SLOT_MS) as f64 <= r) {
            continue;
        }
        let to = ((s + SLOT_MS) as f64).min(now_ms + 1.0);
        if rollup::covered_minutes(conn, s as f64, to)?.is_empty() {
            continue;
        }
        present.insert(s);
        let frames = rollup::read_frames(conn, s as f64, to, Some(&owners))?;
        let facts: Vec<Fact> = frames.iter().flat_map(|f| rollup::facts_of(f, lk)).collect();
        for ((_our, their), ms) in rollup::rows_of(&facts, &[], &ours, lk).pairs {
            if only.is_some_and(|o| o != their) {
                continue;
            }
            let slot = rows.entry(their).or_default().entry(s).or_default();
            for (m, v) in ms {
                *slot.entry(m.to_string()).or_insert(0.0) += v;
            }
        }
    }
    // The record's marks, inside the window.
    let mut marks = Vec::new();
    if let Some(r) = record_from_ms {
        let from = (first as f64).max(r).max(now_ms - w.span_ms() as f64);
        let frames = combat_frames(conn, from, now_ms + 1.0)?;
        let facts: Vec<Fact> = frames.iter().flat_map(|f| rollup::facts_of(f, lk)).collect();
        marks = marks_of(&facts, team, lk, only, yours);
    }
    Ok(World { now_ms, slots, first_slot: rollup::first_slot(conn)?, record_from_ms, present, rows, marks })
}

// ── Folding an answer (pure) ─────────────────────────────────────────────────

/// The series one guild's chart draws, per slot (`null` = no record).
const SERIES: &[(&str, &[&str])] = &[
    ("ore_taken", &["ore_in"]),
    ("ore_lost", &["ore_out"]),
    ("hulls_killed", &["hulls_killed"]),
    ("hulls_lost", &["hulls_lost"]),
    ("erased_by_fire", &["erased_blocks_by_fire"]),
    ("erased_dealt", &["erased_blocks_dealt"]),
    ("erased_their_own_act", &["erased_blocks_their_own_act"]),
    ("raids_by", &["raids_by_landed", "raids_by_defeated", "raids_by_left", "raids_by_voided"]),
    ("raids_on", &["raids_on_landed", "raids_on_repelled", "raids_on_left", "raids_on_voided"]),
    ("alpha_paid_out", &["alpha_paid_out"]),
    ("alpha_paid_in", &["alpha_paid_in"]),
];

fn sum_of(m: Option<&BTreeMap<String, f64>>, keys: &[&str]) -> f64 {
    m.map(|m| keys.iter().map(|k| m.get(*k).copied().unwrap_or(0.0)).sum()).unwrap_or(0.0)
}

/// One guild's totals over the slots that have a value; `None` when no slot
/// in the window has one.
pub fn totals(world: &World, their: &str) -> Option<Value> {
    let rows = world.rows.get(their);
    let mut t: BTreeMap<String, f64> = BTreeMap::new();
    let mut any = false;
    for s in &world.slots {
        if !world.present.contains(s) {
            continue;
        }
        any = true;
        if let Some(m) = rows.and_then(|r| r.get(s)) {
            for (k, v) in m {
                *t.entry(k.clone()).or_insert(0.0) += v;
            }
        }
    }
    if !any {
        return None;
    }
    let g = |k: &str| t.get(k).copied().unwrap_or(0.0);
    let side = |pre: &str, keys: &[&str]| {
        let mut m = Map::new();
        let mut sum = 0.0;
        for k in keys {
            let v = g(&format!("raids_{pre}_{k}"));
            sum += v;
            m.insert((*k).to_string(), json!(v));
        }
        m.insert("total".into(), json!(sum));
        Value::Object(m)
    };
    let bms = crate::mcp::record_hooks::block_ms();
    let hours = |blocks: f64| if blocks > 0.0 { json!(crate::mcp::record_hooks::duration_words(blocks.round() as u64, bms)) } else { Value::Null };
    Some(json!({
        "raids_by": side("by", &["landed", "defeated", "left", "voided"]),
        "raids_on": side("on", &["landed", "repelled", "left", "voided"]),
        "ore_taken_g": g("ore_in"), "ore_lost_g": g("ore_out"),
        "hulls_killed": g("hulls_killed"), "hulls_lost": g("hulls_lost"),
        "erased_blocks": {
            "by_fire": g("erased_blocks_by_fire"), "dealt": g("erased_blocks_dealt"), "their_own_act": g("erased_blocks_their_own_act"),
            "by_fire_words": hours(g("erased_blocks_by_fire")), "dealt_words": hours(g("erased_blocks_dealt")),
            "their_own_act_words": hours(g("erased_blocks_their_own_act")),
        },
        "alpha_paid_out_ualpha": g("alpha_paid_out"), "alpha_paid_in_ualpha": g("alpha_paid_in"),
    }))
}

/// One guild's per-slot series (`null` where there is no record).
pub fn series(world: &World, their: &str) -> Value {
    let rows = world.rows.get(their);
    let mut out = Map::new();
    for (name, keys) in SERIES {
        let vals: Vec<Value> = world
            .slots
            .iter()
            .map(|s| if world.present.contains(s) { json!(sum_of(rows.and_then(|r| r.get(s)), keys)) } else { Value::Null })
            .collect();
        out.insert((*name).to_string(), Value::Array(vals));
    }
    Value::Object(out)
}

/// The record's marks for `their`, then one coarse mark per outcome for each
/// written slot older than the record.
pub fn guild_marks(world: &World, their: &str) -> Vec<Mark> {
    let mut out: Vec<Mark> = world.marks.iter().filter(|m| m.guild == their).cloned().collect();
    let rows = world.rows.get(their);
    for s in &world.slots {
        let older = world.record_from_ms.map_or(true, |r| ((*s + SLOT_MS) as f64) <= r);
        if !older || !world.present.contains(s) {
            continue;
        }
        let Some(m) = rows.and_then(|r| r.get(s)) else { continue };
        for (k, v) in m {
            let Some((side, kind)) = mark_of(k) else { continue };
            if *v >= 1.0 {
                out.push(Mark { t_ms: (*s + SLOT_MS / 2) as f64, guild: their.to_string(), side, kind, count: v.round() as u32, ours: None, theirs: None, planet: None, coarse: true });
            }
        }
    }
    out.sort_by(|a, b| a.t_ms.total_cmp(&b.t_ms));
    out
}

/// How much lies between us (for ordering the overview).
fn weight(world: &World, their: &str) -> f64 {
    let rows: f64 = world.rows.get(their).map(|r| r.values().flat_map(|m| m.values()).map(|v| v.abs().min(1.0)).sum()).unwrap_or(0.0);
    rows + world.marks.iter().filter(|m| m.guild == their).count() as f64
}

/// The answer: the window, and one entry per guild (with its series when
/// `guild` names it).
pub fn answer(world: &World, w: PairWindow, guild: Option<&str>, yours: &HashSet<String>) -> Value {
    let mut ids: Vec<String> = match guild {
        Some(g) => vec![g.to_string()],
        None => {
            let mut s: BTreeSet<String> = world.rows.keys().cloned().collect();
            s.extend(world.marks.iter().map(|m| m.guild.clone()));
            s.into_iter().filter(|g| g != "noGuild" && !yours.contains(g)).collect()
        }
    };
    ids.sort_by(|a, b| weight(world, b).total_cmp(&weight(world, a)).then(a.cmp(b)));
    ids.truncate(MAX_GUILDS);
    let guilds: Vec<Value> = ids
        .iter()
        .map(|g| {
            let mut v = json!({ "guild_id": g, "totals": totals(world, g), "marks": guild_marks(world, g) });
            if guild.is_some() {
                v["series"] = series(world, g);
            }
            v
        })
        .collect();
    json!({
        "window": w.word(),
        "now_ms": world.now_ms,
        "from_ms": world.now_ms - w.span_ms() as f64,
        "bin_ms": SLOT_MS,
        "bins": world.slots,
        // The pace hours are worded at (the totals' words use it; so must a chart).
        "block_ms": crate::mcp::record_hooks::block_ms(),
        // The rollup's record starts here; a slot before it is the "no record" gap.
        "first_record_ms": world.first_slot,
        "record_from_ms": world.record_from_ms,
        "gap_until_ms": world.slots.iter().find(|s| world.present.contains(s)).copied(),
        "guilds": guilds,
    })
}

// ── The command ──────────────────────────────────────────────────────────────

static CACHE: LazyLock<Mutex<HashMap<String, (i64, Value)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn own_guilds() -> Vec<String> {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()).filter(|g| !g.is_empty()).into_iter().collect()
}

/// Names for the players a mark names (the window draws them as text).
fn named(mut v: Value) -> Value {
    if let Some(gs) = v.get_mut("guilds").and_then(|g| g.as_array_mut()) {
        for g in gs {
            if let Some(ms) = g.get_mut("marks").and_then(|m| m.as_array_mut()) {
                for m in ms {
                    for (k, n) in [("ours", "ours_name"), ("theirs", "theirs_name")] {
                        if let Some(id) = m.get(k).and_then(|x| x.as_str()).map(String::from) {
                            let name = crate::mcp::feed::name_of(&id);
                            if !name.is_empty() && name != id {
                                m[n] = json!(name);
                            }
                        }
                    }
                }
            }
        }
    }
    v
}

/// `mcp_diplomacy({window?, guild?, yours?})` → `{window, now_ms, from_ms,
/// bin_ms, bins, first_record_ms, gap_until_ms, guilds:[{guild_id, totals|null,
/// marks, series?}], lists, directory?}`. `directory` (the overview only) is
/// every guild on chain, crossed or not: `[{guild_id, name|null}]`. `window` is 7d · 14d (default) · 30d; `yours`
/// the guilds you hold (counted as Yours with your own guild).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_diplomacy(window: Option<String>, guild: Option<String>, yours: Option<Vec<String>>) -> Result<Value, String> {
    let w = PairWindow::parse(window.as_deref())?;
    let guild = guild.map(|g| g.trim().to_string()).filter(|g| !g.is_empty());
    if let Some(g) = &guild {
        crate::mcp::types::GuildId::parse(g).map_err(|_| format!("guild '{g}' is not a guild id"))?;
    }
    let mut ours: Vec<String> = own_guilds();
    for g in yours.unwrap_or_default() {
        let g = g.trim().to_string();
        if crate::mcp::types::GuildId::parse(&g).is_ok() && !ours.contains(&g) {
            ours.push(g);
        }
    }
    let now = now_millis();
    let minute = (now as i64).div_euclid(MINUTE_MS);
    let key = format!("{}|{}|{}", w.word(), guild.clone().unwrap_or_default(), ours.join(","));
    let cached = CACHE.lock().ok().and_then(|c| c.get(&key).filter(|(m, _)| *m == minute).map(|(_, v)| v.clone()));
    let mut v = match cached {
        Some(v) => v,
        None => {
            let (g2, o2) = (guild.clone(), ours.clone());
            let v = tokio::task::spawn_blocking(move || -> Result<Value, String> {
                let conn = crate::mcp::telemetry::read_conn()?;
                let team: HashSet<String> = crate::mcp::virtual_players::collect_targets(true).into_iter().map(|(p, _, _)| p.as_str().to_string()).collect();
                let yours: HashSet<String> = o2.iter().cloned().collect();
                let lk = Lookups::live();
                let world = read_world(&conn, w, now, &team, &lk, g2.as_deref(), &yours)?;
                Ok(named(answer(&world, w, g2.as_deref(), &yours)))
            })
            .await
            .map_err(|e| e.to_string())??;
            if let Ok(mut c) = CACHE.lock() {
                c.retain(|_, (m, _)| *m == minute);
                c.insert(key, (minute, v.clone()));
            }
            v
        }
    };
    // The lists are local and change on a click: never from the cache.
    v["lists"] = crate::mcp::combat_lists::snapshot_with(&ours);
    // The tallies name only the guilds that crossed ours; a stance can be taken on any.
    if guild.is_none() {
        v["directory"] = crate::guild_directory::every_guild_json().await;
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: f64 = 1_796_109_180_000.0; // 07:13 Dec 1 (UTC)
    const DAY: f64 = 86_400_000.0;

    fn guild_of(p: &str) -> Option<String> {
        Some(match p {
            "1-2207" | "1-2604" | "1-3366" | "1-3127" => "0-12".into(),
            "1-3318" | "1-1093" | "1-1077" => "0-9".into(),
            _ => "0-1".into(),
        })
    }
    fn fleet_owner(f: &str) -> Option<String> {
        f.strip_prefix("9-").map(|n| format!("1-{n}"))
    }
    fn team() -> HashSet<String> {
        ["1-195", "1-4219", "1-4281", "1-8801"].iter().map(|s| s.to_string()).collect()
    }
    fn yours() -> HashSet<String> {
        ["0-1", "0-18"].iter().map(|s| s.to_string()).collect()
    }
    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE grass_events (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, category TEXT NOT NULL, subject TEXT, detail TEXT, owner_id TEXT);")
            .unwrap();
        rollup::ensure_schema(&c).unwrap();
        c
    }
    fn put(c: &Connection, ts: f64, cat: &str, subject: &str, d: Value) {
        c.execute("INSERT INTO grass_events (ts_ms, category, subject, detail) VALUES (?1,?2,?3,?4)", rusqlite::params![ts, cat, subject, d.to_string()]).unwrap();
    }
    /// A slot the rollup wrote, with Rekt Gang's pair rows.
    fn write(c: &Connection, at: f64, pairs: &[(&str, &'static str, f64)]) {
        let mut rows = rollup::SlotRows::default();
        for (their, m, v) in pairs {
            rows.pairs.entry(("0-1".to_string(), their.to_string())).or_default().insert(*m, *v);
        }
        rollup::write_slot(c, rollup::slot_start(at), &rows, 360, NOW).unwrap();
    }
    fn heartbeat(c: &Connection, from: f64, to: f64) {
        let mut t = from;
        while t < to {
            put(c, t, "block", "structs.block", json!({}));
            t += 60_000.0;
        }
    }

    #[test]
    fn the_window_is_six_hour_slots_and_shorter_rungs_are_refused() {
        assert_eq!(PairWindow::parse(None).unwrap(), PairWindow::D14);
        assert_eq!(PairWindow::D14.slots(NOW).len(), 57, "14 d of 6-hour slots, both ends partial");
        assert!(PairWindow::parse(Some("24h")).unwrap_err().contains("6-hour slots"));
        assert_eq!(PairWindow::parse(Some("30d")).unwrap().word(), "30d");
    }

    /// D1:4's account: Rekt Gang took 410 ore on Nov 18 and erased ~11 h 49 m
    /// (7,210 blocks); by us 2 raids, on us 4; their Battleship by our fire.
    /// The rollup began Nov 20, so Nov 17–19 is the gap, never 0.
    #[test]
    fn the_14d_series_reads_the_pair_rollup_and_is_a_gap_before_its_first_day() {
        let c = db();
        let first = rollup::slot_start(NOW - 11.0 * DAY); // the rollup's first slot: Nov 20
        let mut t = first;
        while t < rollup::slot_start(NOW) {
            write(&c, t as f64, &[]);
            t += SLOT_MS;
        }
        write(&c, NOW - 10.0 * DAY, &[("0-12", "raids_by_defeated", 1.0)]);
        write(&c, NOW - 4.0 * DAY, &[("0-12", "raids_on_repelled", 1.0), ("0-9", "raids_by_left", 1.0)]);
        write(&c, NOW - 1.0 * DAY, &[("0-12", "raids_on_repelled", 1.0), ("0-12", "ore_out", 0.0)]);
        rollup::pair_hook_add(&c, "0-1", "0-12", "erased_blocks_by_fire", 7210.0, NOW - 9.0 * DAY).unwrap();
        // A second guild of ours adds into the same account.
        rollup::pair_hook_add(&c, "0-18", "0-12", "ore_out", 410.0, NOW - 9.0 * DAY).unwrap();
        let lk = Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of };
        let w = read_world(&c, PairWindow::D14, NOW, &team(), &lk, Some("0-12"), &yours()).unwrap();
        let a = answer(&w, PairWindow::D14, Some("0-12"), &yours());
        let g = &a["guilds"][0];
        let s = g["series"]["ore_lost"].as_array().unwrap();
        let gap = w.slots.iter().take_while(|x| **x < first).count();
        assert!(gap >= 11, "Nov 17 → Nov 20 is the gap: {gap}");
        assert!(s[..gap].iter().all(Value::is_null), "no record before the first day, never 0");
        assert!(s[gap..s.len() - 1].iter().all(|v| v.is_number()), "every written slot is a value");
        assert_eq!(a["gap_until_ms"].as_i64(), Some(first));
        assert_eq!(a["first_record_ms"].as_i64(), Some(first));
        let t = &g["totals"];
        assert_eq!(t["ore_lost_g"], json!(410.0), "both our guilds' rows add up");
        assert_eq!(t["raids_on"]["repelled"], json!(2.0));
        assert_eq!(t["raids_by"]["defeated"], json!(1.0));
        assert_eq!(t["erased_blocks"]["by_fire"], json!(7210.0));
        assert!(t["erased_blocks"]["by_fire_words"].as_str().unwrap().starts_with('~'), "hours wear ~");
        assert_eq!(t["erased_blocks"]["dealt_words"], Value::Null, "0 hours dealt is not words");
        assert!(g["marks"].as_array().unwrap().iter().all(|m| m["coarse"] == json!(true)), "no record frames: coarse marks from the slots");
        // The current slot has no record: a gap at the end too.
        assert!(s.last().unwrap().is_null());
    }

    #[test]
    fn a_window_the_rollup_never_wrote_has_no_totals() {
        let c = db();
        let lk = Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of };
        let w = read_world(&c, PairWindow::D14, NOW, &team(), &lk, Some("0-12"), &yours()).unwrap();
        let a = answer(&w, PairWindow::D14, Some("0-12"), &yours());
        assert_eq!(a["guilds"][0]["totals"], Value::Null, "nothing heard is absent, not 0");
        assert!(a["guilds"][0]["series"]["raids_on"].as_array().unwrap().iter().all(Value::is_null));
        assert_eq!(a["gap_until_ms"], Value::Null);
    }

    /// The record's raids name who and where; a slot the rollup has not
    /// written yet is folded from the record (the rollup's own classifier).
    #[test]
    fn marks_come_from_the_record_with_sides_and_outcomes() {
        let c = db();
        let t0 = NOW - 5.0 * 3_600_000.0;
        heartbeat(&c, NOW - 6.0 * 3_600_000.0, NOW);
        // 03:10 Kestrin (fleet 9-2207) on Vesk's 2-4410: attacker left.
        put(&c, t0, "raid_status", "structs.planet.2-4410", json!({ "status": "attackerRetreated", "planet_id": "2-4410", "player_id": "1-195", "fleet_id": "9-2207" }));
        // 06:40 Oriel-88 (fleet 9-8801) at Calder's 2-5307: left.
        put(&c, t0 + 3.0 * 3_600_000.0, "raid_status", "structs.planet.2-5307", json!({ "status": "attackerRetreated", "planet_id": "2-5307", "player_id": "1-3366", "fleet_id": "9-8801" }));
        // 06:40 Calder's counters destroy two of Oriel-88's hulls in one volley.
        put(&c, t0 + 3.0 * 3_600_000.0, "struct_attack", "structs.planet.2-5307.struct", json!({ "attackerPlayerId": "1-3366",
            "eventAttackShotDetail": [{ "targetDestroyed": true, "targetPlayerId": "1-8801" }, { "targetDestroyed": true, "targetPlayerId": "1-8801" }] }));
        // Bad Kids, not asked for.
        put(&c, t0 + 60_000.0, "raid_status", "structs.planet.2-8812", json!({ "status": "raidSuccessful", "planet_id": "2-8812", "player_id": "1-3318", "fleet_id": "9-4219" }));
        let lk = Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of };
        let w = read_world(&c, PairWindow::D14, NOW, &team(), &lk, Some("0-12"), &yours()).unwrap();
        let a = answer(&w, PairWindow::D14, Some("0-12"), &yours());
        let marks = a["guilds"][0]["marks"].as_array().unwrap();
        let said: Vec<String> = marks.iter().map(|m| format!("{} {} {}", m["side"].as_str().unwrap(), m["kind"].as_str().unwrap(), m["count"])).collect();
        assert_eq!(said, vec!["on attacker_left 1", "by left 1", "on lost 2"], "{said:?}");
        assert_eq!(marks[0]["theirs"], json!("1-2207"));
        assert_eq!(marks[1]["planet"], json!("2-5307"));
        // The record fold: this slot is present, counted once each way.
        let t = &a["guilds"][0]["totals"];
        assert_eq!(t["raids_on"]["left"], json!(1.0));
        assert_eq!(t["raids_by"]["left"], json!(1.0));
        assert_eq!(t["hulls_lost"], json!(2.0));
        // The overview lists both guilds and none of ours.
        let w2 = read_world(&c, PairWindow::D14, NOW, &team(), &lk, None, &yours()).unwrap();
        let o = answer(&w2, PairWindow::D14, None, &yours());
        let ids: Vec<&str> = o["guilds"].as_array().unwrap().iter().map(|g| g["guild_id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["0-12", "0-9"], "busiest first; our own guilds never listed");
        assert!(o["guilds"][0].get("series").is_none(), "the overview carries no series");
    }

    /// Whole ids only: a player of 0-12 is not a player of 0-120.
    #[test]
    fn a_guild_is_matched_whole() {
        let lk = Lookups { fleet_owner: &fleet_owner, guild_of: &|p: &str| Some(if p == "1-9" { "0-120".to_string() } else { "0-12".to_string() }) };
        let f = Fact { ts_ms: NOW, owner: "1-195".into(), guild: None, metric: "raids_on_landed", amount: 1.0, other: Some("1-9".into()), other_guild: None, planet: None, block: None };
        assert!(marks_of(std::slice::from_ref(&f), &team(), &lk, Some("0-12"), &yours()).is_empty());
        assert_eq!(marks_of(&[f], &team(), &lk, Some("0-120"), &yours()).len(), 1);
    }
}
