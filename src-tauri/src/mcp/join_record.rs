//! G2 (app round 5): the join record, kept here because no service keeps it.
//!
//! Nothing on chain or on the guild says which station a joiner landed on
//! and whether they stayed: the chain deletes a membership application the
//! moment it resolves, the snapshot holds only a player's CURRENT station,
//! and the station a join connects to (`guild_membership_cache.go`
//! `GetSubstationId`: the application's override, else the guild's entry at
//! that moment) is gone once the entry moves. So the app writes each join it
//! observes down, durably (`cache/join_record.json`):
//!
//! * **GRASS** `guild_membership` frames with status `approved`, read back
//!   from the durable record (`telemetry` `grass_events`, seven days), so a
//!   frame the in-memory ring dropped is still seen. An override station on
//!   the frame is where they landed.
//! * **Snapshot deltas**: a player whose guild differs from the last tick's
//!   (or a new player row that arrives in a guild). The time is bounded by the
//!   two ticks; the station is the one the snapshot shows, kept only when the
//!   bound is narrow (a join connects them at once, so the first station seen
//!   within [`CONNECT_WINDOW_MS`] is the landing one).
//! * **The indexer** (`/api/guild-membership-application/guild/{id}`): it
//!   keeps resolved applications with `updated_at`, which is the join time of
//!   an approved row. This is the honest backfill: 14 days of joins with the
//!   time the chain applied them, and the override station when there was one.
//!
//! A join with no override landed on the guild's entry AT THAT MOMENT. That is
//! known when the app's own entry history (every guild's entry, each tick)
//! covers the moment, or from the first `player_consensus` frame after the
//! join in the record (the station the chain connected them to). Otherwise
//! the join is kept UNPLACED and counted as such, never guessed.
//!
//! `mcp_entry_stayed(guildId)`: per station, joined in the last 7 and 14 days
//! and how many STAYED (still in the guild and acted within 7 days, by the
//! snapshot's `lastAction`). A window the record does not cover yet answers
//! `covered: false` with `from_ms`, and the Console says NOT YET RECORDED.
//! Replicants (ours, or any the Telemetry crawl marks) are left out.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;

const CACHE_NAME: &str = "join_record";
pub const DAY_MS: f64 = 86_400_000.0;
/// The stayed rule: acted within this long.
pub const ACTIVE_MS: f64 = 7.0 * DAY_MS;
/// A station first seen within this long of a join is where it landed.
pub const CONNECT_WINDOW_MS: f64 = 6.0 * 3_600_000.0;
/// Joins older than this are dropped.
const KEEP_MS: f64 = 60.0 * DAY_MS;
/// How far back the indexer is read.
const BACKFILL_MS: f64 = 14.0 * DAY_MS;
/// An indexer read is renewed after this long (closes the gaps the app was shut).
const BACKFILL_EVERY_MS: f64 = 6.0 * 3_600_000.0;
const TICK_S: u64 = 120;
const START_DELAY_S: u64 = 90;
/// A snapshot smaller than this share of the last one is a partial read, not departures.
const PARTIAL_SHARE: f64 = 0.9;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Join {
    pub player: String,
    pub guild: String,
    /// When it happened (the upper bound for a snapshot delta).
    pub t_ms: f64,
    /// The lower bound: equal to `t_ms` when the time is exact.
    pub t_lo_ms: f64,
    /// Where they landed; `None` = unplaced.
    pub station: Option<String>,
    /// How the station is known: `override` · `entry` · `connected` · `` (not yet).
    pub how: String,
    /// `grass` · `indexer` · `snapshot`.
    pub src: String,
    /// `direct` · `request` · `invite` · `proxy` · `` (a snapshot delta).
    pub kind: String,
    /// The record's frames were searched over this join's whole window.
    pub scanned: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    /// When this install began recording joins.
    pub since_ms: f64,
    pub joins: Vec<Join>,
    /// player → guild, as the last tick's snapshot had it (the baseline).
    pub members: HashMap<String, String>,
    pub members_ms: f64,
    /// The record (`grass_events`) has been read up to here.
    pub grass_ms: f64,
    /// guild → [(from ms, entry station)], each change as the ticks saw it.
    pub entries: HashMap<String, Vec<(f64, String)>>,
    /// guild → (read at, the record reaches back to) for the indexer backfill.
    pub backfill: HashMap<String, (f64, f64)>,
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| {
    let mut s: Store = crate::mcp::cache_store::load(CACHE_NAME).unwrap_or_default();
    if s.since_ms <= 0.0 {
        s.since_ms = now_millis();
    }
    Mutex::new(s)
});

fn save(s: &Store) {
    crate::mcp::cache_store::save_in_background(CACHE_NAME, s.clone());
}

// ── Pure rules ───────────────────────────────────────────────────────────────

/// Two observations of one join: same player and guild, and the times overlap
/// (each side's bounds, an hour of slack for clocks and indexer lag).
fn same_join(a: &Join, b: &Join) -> bool {
    const SLACK: f64 = 3_600_000.0;
    a.player == b.player && a.guild == b.guild && a.t_lo_ms - SLACK <= b.t_ms && b.t_lo_ms - SLACK <= a.t_ms
}

/// Write a join down, merging it with an observation of the same join: the
/// exact time wins over a bound, a known station over none, and an override
/// or entry reading over a connected one.
pub fn note_join(s: &mut Store, j: Join) -> bool {
    if j.player.is_empty() || j.guild.is_empty() || j.t_ms <= 0.0 {
        return false;
    }
    if let Some(old) = s.joins.iter_mut().find(|o| same_join(o, &j)) {
        let before = old.clone();
        let exact = |x: &Join| x.t_lo_ms >= x.t_ms;
        if exact(&j) && !exact(old) || (exact(&j) && exact(old) && j.t_ms < old.t_ms) {
            old.t_ms = j.t_ms;
            old.t_lo_ms = j.t_lo_ms;
        }
        let rank = |h: &str| match h {
            "override" | "entry" => 2,
            "connected" => 1,
            _ => 0,
        };
        if j.station.is_some() && (old.station.is_none() || rank(&j.how) > rank(&old.how)) {
            old.station = j.station.clone();
            old.how = j.how.clone();
        }
        if old.kind.is_empty() {
            old.kind = j.kind.clone();
        }
        if old.src == "snapshot" && j.src != "snapshot" {
            old.src = j.src.clone();
        }
        return *old != before;
    }
    s.joins.push(j);
    true
}

/// A GRASS frame or an indexer row (snake_case) as a join, when approved.
pub fn join_of_row(row: &Value, t_ms: f64, src: &str) -> Option<Join> {
    let a = crate::mcp::guild_membership::App::from_row(row);
    if a.status != "approved" || a.player.is_empty() || !a.guild.starts_with("0-") {
        return None;
    }
    let over = Some(a.substation.clone()).filter(|x| x.starts_with("4-"));
    Some(Join {
        player: a.player,
        guild: a.guild,
        t_ms,
        t_lo_ms: t_ms,
        how: if over.is_some() { "override".into() } else { String::new() },
        station: over,
        src: src.into(),
        kind: a.kind,
        scanned: false,
    })
}

/// One player as a tick's snapshot has them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    pub guild: String,
    pub station: String,
    pub created_ms: Option<f64>,
}

/// A tick's snapshot laid over the baseline: every player whose guild changed
/// (or who arrived already in one) is a join, bounded by the two ticks. The
/// first tick is the baseline only. A snapshot much smaller than the baseline
/// is a partial read and changes nothing. Answers the joins written.
pub fn apply_membership(s: &mut Store, now: f64, seen: &HashMap<String, Seen>) -> usize {
    if seen.is_empty() {
        return 0;
    }
    if s.members.is_empty() {
        s.members = seen.iter().filter(|(_, v)| !v.guild.is_empty()).map(|(p, v)| (p.clone(), v.guild.clone())).collect();
        s.members_ms = now;
        return 0;
    }
    if (seen.len() as f64) < (s.members.len() as f64) * PARTIAL_SHARE {
        return 0;
    }
    let lo = if s.members_ms > 0.0 { s.members_ms } else { now };
    let mut n = 0;
    for (p, v) in seen {
        let before = s.members.get(p).cloned();
        if v.guild.is_empty() {
            s.members.remove(p);
            continue;
        }
        if before.as_deref() == Some(v.guild.as_str()) {
            continue;
        }
        s.members.insert(p.clone(), v.guild.clone());
        // A brand-new player born in a guild: their creation is the join.
        let (t, t_lo) = match (before.is_none(), v.created_ms) {
            (true, Some(c)) if c >= lo - CONNECT_WINDOW_MS && c <= now => (c, c),
            _ => (now, lo),
        };
        let narrow = t - t_lo <= CONNECT_WINDOW_MS;
        let station = Some(v.station.clone()).filter(|x| narrow && x.starts_with("4-"));
        let j = Join {
            player: p.clone(),
            guild: v.guild.clone(),
            t_ms: t,
            t_lo_ms: t_lo,
            how: if station.is_some() { "connected".into() } else { String::new() },
            station,
            src: "snapshot".into(),
            kind: String::new(),
            scanned: false,
        };
        if note_join(s, j) {
            n += 1;
        }
    }
    s.members_ms = now;
    n
}

/// Record each guild's entry station; a change starts a new span.
pub fn note_entries(s: &mut Store, now: f64, entries: &HashMap<String, String>) -> bool {
    let mut changed = false;
    for (g, st) in entries {
        let hist = s.entries.entry(g.clone()).or_default();
        if hist.last().map(|(_, x)| x) != Some(st) {
            hist.push((now, st.clone()));
            changed = true;
        }
    }
    changed
}

/// The guild's entry at `t`, when the app's own history covers that moment.
pub fn entry_at(s: &Store, guild: &str, t: f64) -> Option<String> {
    let hist = s.entries.get(guild)?;
    hist.iter().rev().find(|(from, _)| *from <= t).map(|(_, st)| st.clone()).filter(|st| st.starts_with("4-"))
}

/// Place what can be placed honestly: an unplaced join from the entry history
/// (when it covers the join's whole time bound and the entry did not move in
/// it), else from the station the player is on now when the join is fresh
/// enough that they cannot have moved (`CONNECT_WINDOW_MS`).
pub fn resolve(s: &mut Store, now: f64, current: &HashMap<String, Seen>) -> usize {
    let mut n = 0;
    let entries = s.entries.clone();
    let view = Store { entries, ..Default::default() };
    for j in s.joins.iter_mut().filter(|j| j.station.is_none()) {
        if j.how.is_empty() && j.src != "snapshot" {
            let a = entry_at(&view, &j.guild, j.t_lo_ms);
            if a.is_some() && a == entry_at(&view, &j.guild, j.t_ms) {
                j.station = a;
                j.how = "entry".into();
                n += 1;
                continue;
            }
        }
        if now - j.t_lo_ms <= CONNECT_WINDOW_MS {
            if let Some(c) = current.get(&j.player).filter(|c| c.guild == j.guild && c.station.starts_with("4-")) {
                j.station = Some(c.station.clone());
                j.how = "connected".into();
                n += 1;
            }
        }
    }
    n
}

/// Place unplaced joins from the record's `player_consensus` frames: the first
/// frame at or after the join that has them in that guild on a station.
/// `frames` are `(ts_ms, player, guild, station)`, oldest first.
pub fn resolve_from_frames(s: &mut Store, frames: &[(f64, String, String, String)]) -> usize {
    let mut n = 0;
    for j in s.joins.iter_mut().filter(|j| j.station.is_none()) {
        let hit = frames.iter().find(|(t, p, g, st)| *t >= j.t_lo_ms - 60_000.0 && *t <= j.t_ms + CONNECT_WINDOW_MS && *p == j.player && *g == j.guild && st.starts_with("4-"));
        if let Some((_, _, _, st)) = hit {
            j.station = Some(st.clone());
            j.how = "connected".into();
            n += 1;
        }
    }
    n
}

/// One window's count at one station.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tally {
    pub joined: usize,
    pub stayed: usize,
    pub left: usize,
    pub unread: usize,
}

impl Tally {
    fn json(&self, covered: bool) -> Value {
        let known = self.joined - self.unread;
        let pct = (covered && known > 0).then(|| (self.stayed as f64 * 100.0 / known as f64).round());
        json!({ "joined": self.joined, "stayed": self.stayed, "left": self.left, "unread": self.unread, "pct": pct })
    }
}

/// How one joiner stands now: `Some(true)` stayed (still in the guild and
/// acted within the week), `Some(false)` did not, `None` cannot be read.
pub type Standing<'a> = &'a dyn Fn(&str, &str) -> Option<bool>;

/// Pure: per station, joined in the last 7 and 14 days and how many stayed.
/// `from_ms` is where the record of this guild's joins begins; a window that
/// reaches past it is not covered.
pub fn stayed_of(s: &Store, guild: &str, now: f64, from_ms: f64, leave_out: &dyn Fn(&str) -> bool, standing: Standing, in_guild: &dyn Fn(&str) -> Option<bool>) -> Value {
    let windows = [7.0, 14.0];
    let mut by: BTreeMap<String, [Tally; 2]> = BTreeMap::new();
    let mut unplaced = [0usize; 2];
    let mut left_out = 0usize;
    let mut seen: HashSet<&str> = HashSet::new();
    let mut joins: Vec<&Join> = s.joins.iter().filter(|j| j.guild == guild && j.t_ms > now - 14.0 * DAY_MS && j.t_ms <= now + 60_000.0).collect();
    // A player counts once per guild: their latest join.
    joins.sort_by(|a, b| b.t_ms.partial_cmp(&a.t_ms).unwrap_or(std::cmp::Ordering::Equal));
    for j in joins {
        if !seen.insert(j.player.as_str()) {
            continue;
        }
        if leave_out(&j.player) {
            left_out += 1;
            continue;
        }
        for (i, d) in windows.iter().enumerate() {
            if j.t_ms <= now - d * DAY_MS {
                continue;
            }
            let Some(st) = j.station.as_ref() else {
                unplaced[i] += 1;
                continue;
            };
            let t = &mut by.entry(st.clone()).or_default()[i];
            t.joined += 1;
            match standing(&j.player, guild) {
                Some(true) => t.stayed += 1,
                Some(false) => {}
                None => t.unread += 1,
            }
            if in_guild(&j.player) == Some(false) {
                t.left += 1;
            }
        }
    }
    let covered = |d: f64| from_ms <= now - d * DAY_MS;
    let entry = s.entries.get(guild).and_then(|h| h.last()).map(|(_, st)| st.clone());
    if let Some(e) = entry.as_ref().filter(|e| e.starts_with("4-")) {
        by.entry(e.clone()).or_default();
    }
    let stations: Vec<Value> = by
        .iter()
        .map(|(st, t)| json!({ "station": st, "entry": entry.as_deref() == Some(st.as_str()), "d7": t[0].json(covered(7.0)), "d14": t[1].json(covered(14.0)) }))
        .collect();
    json!({
        "guild_id": guild,
        "from_ms": from_ms,
        "since_ms": s.since_ms,
        "covered": { "d7": covered(7.0), "d14": covered(14.0) },
        "entry_substation_id": entry,
        "stations": stations,
        "unplaced": { "d7": unplaced[0], "d14": unplaced[1] },
        "replicants_left_out": left_out,
        "active_days": ACTIVE_MS / DAY_MS,
    })
}

/// Where the record of `guild`'s joins begins: recording, or the indexer
/// backfill when it reached further back.
pub fn from_of(s: &Store, guild: &str) -> f64 {
    let back = s.backfill.get(guild).map(|(_, reach)| *reach).filter(|r| *r > 0.0);
    back.map_or(s.since_ms, |r| r.min(s.since_ms))
}

fn prune(s: &mut Store, now: f64) {
    s.joins.retain(|j| j.t_ms > now - KEEP_MS);
}

// ── Gathering ────────────────────────────────────────────────────────────────

fn text(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

/// Every player in the snapshot (guild, station, creation time) and how
/// fresh it is (its read or its last applied frame).
fn snapshot_members() -> (HashMap<String, Seen>, f64) {
    crate::mcp::perception::with_snapshot(|s| {
        let fresh = s.taken_ms.max(s.last_event_ms);
        let rows = s
            .players
            .iter()
            .filter(|(p, _)| p.starts_with("1-"))
            .map(|(p, r)| {
                let created = r.get("createdAt").and_then(Value::as_str).and_then(crate::mcp::raid_view::parse_guild_time);
                (p.clone(), Seen { guild: text(r, "guildId"), station: text(r, "substationId"), created_ms: created })
            })
            .collect();
        (rows, fresh)
    })
    .unwrap_or_default()
}

/// Whether the snapshot has the player acting within the week, by
/// `lastAction` against the snapshot's height at the measured block time.
fn acted_within_week(pid: &str) -> Option<bool> {
    crate::mcp::perception::with_snapshot(|s| {
        if s.height == 0 {
            return None;
        }
        let last = s.grid_attr(pid, "lastAction")?;
        if last == 0 {
            return Some(false);
        }
        let blocks = s.height.saturating_sub(last) as f64;
        Some(blocks * crate::mcp::record_hooks::block_ms() <= ACTIVE_MS)
    })
    .flatten()
}

fn guild_now(pid: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| s.player_row(pid).map(|r| text(r, "guildId"))).flatten()
}


/// The approved membership frames the record holds since the cursor.
fn read_grass(since: f64) -> (Vec<Join>, f64) {
    let rows = crate::mcp::telemetry::grass_history(since, None, &[crate::mcp::guild_membership::CATEGORY.to_string()], 2000).unwrap_or_default();
    let mut top = since;
    let mut out = Vec::new();
    for r in rows {
        let t = r.get("ts_ms").and_then(Value::as_f64).unwrap_or(0.0);
        top = top.max(t);
        if let Some(j) = r.get("detail").and_then(|d| join_of_row(d, t, "grass")) {
            out.push(j);
        }
    }
    (out, top)
}

/// The record's `player_consensus` frames since `since` for these players:
/// `(ts, player, guild, station)`, oldest first.
fn consensus_frames(since: f64, until: f64, players: &HashSet<String>) -> Vec<(f64, String, String, String)> {
    if players.is_empty() {
        return Vec::new();
    }
    let Ok(conn) = crate::mcp::telemetry::read_conn() else { return Vec::new() };
    let Ok(mut st) = conn.prepare("SELECT ts_ms, detail FROM grass_events WHERE category = 'player_consensus' AND ts_ms >= ?1 AND ts_ms <= ?2 ORDER BY ts_ms LIMIT 200000") else { return Vec::new() };
    let rows = st.query_map([since, until], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, Option<String>>(1)?)));
    let Ok(rows) = rows else { return Vec::new() };
    rows.flatten()
        .filter_map(|(t, d)| {
            let v: Value = serde_json::from_str(d.as_deref()?).ok()?;
            let p = text(&v, "id");
            if !players.contains(&p) {
                return None;
            }
            Some((t, p, text(&v, "guild_id"), text(&v, "substation_id")))
        })
        .collect()
}

/// Every guild's entry station, through the shared infra cache.
async fn guild_entries() -> HashMap<String, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let rows = client.infra_list("guild", "Guild").await.unwrap_or_default();
    rows.iter()
        .filter_map(|g| {
            let id = text(g, "id");
            let st = Some(text(g, "entrySubstationId")).filter(|s| !s.is_empty()).unwrap_or_else(|| text(g, "entry_substation_id"));
            (id.starts_with("0-") && st.starts_with("4-")).then_some((id, st))
        })
        .collect()
}

/// The indexer's approved applications for `guild`, newest first, back to
/// `until`. Answers the joins and how far back the walk reached.
async fn read_indexer(guild: &str, until: f64) -> Result<(Vec<Join>, f64), String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let mut out = Vec::new();
    let mut reach = now_millis();
    let mut first: Option<usize> = None;
    for page in 1..=10u32 {
        let path = format!("/api/guild-membership-application/guild/{guild}/page/{page}");
        let (rows, _, _) = tokio::time::timeout(std::time::Duration::from_secs(8), client.guild.list_page_with_meta(&path, 1000))
            .await
            .map_err(|_| "the guild took too long to answer".to_string())??;
        let n = rows.len();
        let mut older = false;
        for r in &rows {
            let Some(t) = r.get("updated_at").and_then(Value::as_str).and_then(crate::mcp::raid_view::parse_guild_time) else { continue };
            reach = reach.min(t);
            if t < until {
                older = true;
                continue;
            }
            if let Some(j) = join_of_row(r, t, "indexer") {
                out.push(j);
            }
        }
        // The end of a list is a page shorter than the first (the server clamps `limit`).
        if older || n == 0 || n < *first.get_or_insert(n) {
            // The list ended or passed the window: the record reaches `until`.
            return Ok((out, until.min(reach)));
        }
    }
    Ok((out, reach))
}

/// Renew the indexer backfill for `guild` when it is missing or old.
async fn backfill(guild: &str, now: f64) {
    let last = STORE.lock().unwrap_or_else(|p| p.into_inner()).backfill.get(guild).copied();
    if last.is_some_and(|(at, _)| now - at < BACKFILL_EVERY_MS) {
        return;
    }
    let until = match last {
        Some((at, reach)) if reach > 0.0 => (at - 3_600_000.0).max(now - BACKFILL_MS),
        _ => now - BACKFILL_MS,
    };
    match read_indexer(guild, until).await {
        Ok((joins, reach)) => {
            let mut s = STORE.lock().unwrap_or_else(|p| p.into_inner());
            for j in joins {
                note_join(&mut s, j);
            }
            // The record reaches as far back as it ever did, if the reads joined up.
            let reach = match last {
                Some((_, old)) if old > 0.0 && reach <= until => old.min(reach),
                _ => reach,
            };
            s.backfill.insert(guild.to_string(), (now, reach));
            save(&s);
        }
        Err(e) => crate::mcp::telemetry::tlog("join_record", crate::mcp::telemetry::Sev::Info, format!("indexer joins for {guild} not read: {e}")),
    }
}

/// The record's frames are searched no more often than this.
const SCAN_EVERY_MS: f64 = 10.0 * 60_000.0;
static LAST_SCAN: Mutex<f64> = Mutex::new(0.0);

/// Place unplaced joins of the last week from the record's consensus frames
/// (only `guild`'s when given). A join whose whole window was searched is
/// not searched again.
async fn place_from_frames(now: f64, guild: Option<&str>) {
    {
        let mut last = LAST_SCAN.lock().unwrap_or_else(|p| p.into_inner());
        if now - *last < SCAN_EVERY_MS {
            return;
        }
        *last = now;
    }
    let open: Vec<(String, f64, f64)> = STORE
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .joins
        .iter()
        .filter(|j| j.station.is_none() && !j.scanned && j.t_ms > now - 7.0 * DAY_MS && guild.map_or(true, |g| j.guild == g))
        .map(|j| (j.player.clone(), j.t_lo_ms, j.t_ms))
        .collect();
    if open.is_empty() {
        return;
    }
    let from = open.iter().map(|(_, lo, _)| *lo).fold(now, f64::min) - 60_000.0;
    let until = open.iter().map(|(_, _, t)| *t).fold(0.0, f64::max) + CONNECT_WINDOW_MS;
    let players: HashSet<String> = open.into_iter().map(|(p, _, _)| p).collect();
    let frames = tokio::task::spawn_blocking(move || consensus_frames(from, until, &players)).await.unwrap_or_default();
    let mut s = STORE.lock().unwrap_or_else(|p| p.into_inner());
    resolve_from_frames(&mut s, &frames);
    for j in s.joins.iter_mut().filter(|j| j.station.is_none() && now >= j.t_ms + CONNECT_WINDOW_MS && guild.map_or(true, |g| j.guild == g)) {
        j.scanned = true;
    }
    save(&s);
}

/// One tick: the record's frames, the snapshot's deltas, the entries, then
/// place what can be placed.
async fn tick() {
    let now = now_millis();
    let entries = guild_entries().await;
    let since = STORE.lock().unwrap_or_else(|p| p.into_inner()).grass_ms;
    let since = if since > 0.0 { since } else { now - 7.0 * DAY_MS };
    let (grass, top) = tokio::task::spawn_blocking(move || read_grass(since)).await.unwrap_or_default();
    let (seen, fresh) = snapshot_members();
    {
        let mut s = STORE.lock().unwrap_or_else(|p| p.into_inner());
        note_entries(&mut s, now, &entries);
        for j in grass {
            note_join(&mut s, j);
        }
        s.grass_ms = s.grass_ms.max(top);
        // A snapshot no newer than the baseline (one restored from disk) says nothing new.
        if fresh > s.members_ms {
            apply_membership(&mut s, fresh.min(now), &seen);
        }
        resolve(&mut s, now, &seen);
        prune(&mut s, now);
        save(&s);
    }
    place_from_frames(now, None).await;
    if let Some(g) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()).filter(|g| g.starts_with("0-")) {
        backfill(&g, now).await;
    }
}

/// Start recording: a tick every two minutes after the snapshot has settled.
pub fn spawn() {
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(std::time::Duration::from_secs(START_DELAY_S)).await;
        loop {
            tick().await;
            tokio::time::sleep(std::time::Duration::from_secs(TICK_S)).await;
        }
    });
}

/// `mcp_entry_stayed`: per station of `guildId` (default: ours), joined in
/// the last 7 / 14 days and how many stayed. Absent readings are null.
#[tauri::command]
pub async fn mcp_entry_stayed(guild_id: Option<String>) -> Result<Value, String> {
    let guild = guild_id
        .map(|g| g.trim().to_string())
        .filter(|g| !g.is_empty())
        .or_else(|| crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()))
        .unwrap_or_default();
    if crate::mcp::types::GuildId::parse(&guild).is_err() {
        return Err(if guild.is_empty() { "you are in no guild".into() } else { format!("'{guild}' is not a guild id") });
    }
    let now = now_millis();
    backfill(&guild, now).await;
    let entries = guild_entries().await;
    {
        let mut s = STORE.lock().unwrap_or_else(|p| p.into_inner());
        if note_entries(&mut s, now, &entries) {
            save(&s);
        }
    }
    place_from_frames(now, Some(&guild)).await;
    let s = STORE.lock().unwrap_or_else(|p| p.into_inner()).clone();
    // Replicants: ours, and any the Telemetry crawl marks (granted or likely).
    let marked = crate::mcp::onboarding_players::snapshot();
    let leave_out = |p: &str| crate::mcp::virtual_players::is_team_player(p) || marked.is_replicant(p);
    let in_guild = |p: &str| guild_now(p).map(|g| g == guild);
    let standing = |p: &str, g: &str| match guild_now(p) {
        Some(now_in) if now_in != g => Some(false),
        Some(_) => acted_within_week(p),
        None => None,
    };
    Ok(stayed_of(&s, &guild, now, from_of(&s, &guild), &leave_out, &standing, &in_guild))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(guild: &str, station: &str) -> Seen {
        Seen { guild: guild.into(), station: station.into(), created_ms: None }
    }

    #[test]
    fn the_first_snapshot_is_a_baseline_and_a_change_is_a_join_bounded_by_the_ticks() {
        let mut s = Store::default();
        let mut m = HashMap::new();
        m.insert("1-5".to_string(), seen("0-1", "4-3"));
        m.insert("1-6".to_string(), seen("", ""));
        assert_eq!(apply_membership(&mut s, 1_000.0, &m), 0, "the baseline is not a join");
        m.insert("1-6".to_string(), seen("0-1", "4-3"));
        assert_eq!(apply_membership(&mut s, 2_000.0, &m), 1);
        let j = &s.joins[0];
        assert_eq!((j.player.as_str(), j.guild.as_str(), j.t_lo_ms, j.t_ms), ("1-6", "0-1", 1_000.0, 2_000.0));
        assert_eq!(j.station.as_deref(), Some("4-3"), "a narrow bound keeps the station seen");
        assert_eq!(apply_membership(&mut s, 3_000.0, &m), 0, "no change, no join");
    }

    #[test]
    fn a_wide_bound_leaves_the_join_unplaced_and_a_partial_snapshot_changes_nothing() {
        let mut s = Store::default();
        let mut m: HashMap<String, Seen> = (0..20).map(|i| (format!("1-{}", 100 + i), seen("0-2", "4-9"))).collect();
        apply_membership(&mut s, 1_000.0, &m);
        m.insert("1-100".into(), seen("0-1", "4-3"));
        let later = 1_000.0 + 2.0 * DAY_MS;
        assert_eq!(apply_membership(&mut s, later, &m), 1);
        assert_eq!(s.joins[0].station, None, "two days closed: the station now may not be where they landed");
        let few: HashMap<String, Seen> = m.iter().take(5).map(|(k, v)| (k.clone(), seen("0-7", &v.station))).collect();
        assert_eq!(apply_membership(&mut s, later + 1.0, &few), 0, "a partial read is not twenty departures");
    }

    #[test]
    fn a_new_player_born_in_a_guild_joins_at_creation() {
        let mut s = Store::default();
        let mut m = HashMap::new();
        m.insert("1-5".to_string(), seen("0-1", "4-3"));
        apply_membership(&mut s, 10_000.0, &m);
        m.insert("1-99".to_string(), Seen { guild: "0-1".into(), station: "4-3".into(), created_ms: Some(15_000.0) });
        apply_membership(&mut s, 20_000.0, &m);
        assert_eq!((s.joins[0].t_ms, s.joins[0].t_lo_ms), (15_000.0, 15_000.0));
    }

    #[test]
    fn frames_and_rows_merge_into_one_join_and_the_exact_time_wins() {
        let mut s = Store::default();
        note_join(&mut s, Join { player: "1-6".into(), guild: "0-1".into(), t_ms: 9_000_000.0, t_lo_ms: 1_000_000.0, src: "snapshot".into(), ..Default::default() });
        let row = json!({"guild_id": "0-1", "player_id": "1-6", "join_type": "proxy", "status": "approved", "substation_id": ""});
        let j = join_of_row(&row, 5_000_000.0, "indexer").unwrap();
        assert!(note_join(&mut s, j));
        assert_eq!(s.joins.len(), 1);
        assert_eq!((s.joins[0].t_ms, s.joins[0].kind.as_str(), s.joins[0].src.as_str()), (5_000_000.0, "proxy", "indexer"));
        let over = json!({"guild_id": "0-1", "player_id": "1-6", "join_type": 2, "status": 1, "substation_id": "4-40"});
        note_join(&mut s, join_of_row(&over, 5_000_000.0, "grass").unwrap());
        assert_eq!((s.joins[0].station.as_deref(), s.joins[0].how.as_str()), (Some("4-40"), "override"));
        assert!(join_of_row(&json!({"guild_id": "0-1", "player_id": "1-7", "status": "proposed"}), 1.0, "grass").is_none(), "an ask is not a join");
    }

    #[test]
    fn an_entry_join_is_placed_only_where_the_entry_history_covers_it() {
        let mut s = Store::default();
        note_entries(&mut s, 1_000.0, &HashMap::from([("0-1".to_string(), "4-3".to_string())]));
        note_entries(&mut s, 5_000.0, &HashMap::from([("0-1".to_string(), "4-12".to_string())]));
        assert_eq!(s.entries["0-1"].len(), 2);
        for (p, t) in [("1-1", 500.0), ("1-2", 2_000.0), ("1-3", 6_000.0)] {
            note_join(&mut s, Join { player: p.into(), guild: "0-1".into(), t_ms: t, t_lo_ms: t, src: "indexer".into(), ..Default::default() });
        }
        resolve(&mut s, 10.0 * DAY_MS, &HashMap::new());
        let at = |p: &str| s.joins.iter().find(|j| j.player == p).unwrap().station.clone();
        assert_eq!(at("1-1"), None, "before the history began: unplaced, never guessed");
        assert_eq!(at("1-2"), Some("4-3".into()));
        assert_eq!(at("1-3"), Some("4-12".into()));
    }

    #[test]
    fn a_consensus_frame_after_the_join_places_it() {
        let mut s = Store::default();
        note_join(&mut s, Join { player: "1-8".into(), guild: "0-1".into(), t_ms: 100_000.0, t_lo_ms: 100_000.0, src: "grass".into(), ..Default::default() });
        let frames = vec![(50_000.0, "1-8".into(), "0-2".into(), "4-1".into()), (101_000.0, "1-8".into(), "0-1".into(), "4-40".into())];
        assert_eq!(resolve_from_frames(&mut s, &frames), 1);
        assert_eq!(s.joins[0].station.as_deref(), Some("4-40"));
    }

    #[test]
    fn stayed_counts_per_station_and_window_and_an_uncovered_window_has_no_percent() {
        let now = 20.0 * DAY_MS;
        let mut s = Store { since_ms: now - 3.0 * DAY_MS, ..Default::default() };
        let mk = |p: &str, d: f64, st: Option<&str>| Join { player: p.into(), guild: "0-1".into(), t_ms: now - d * DAY_MS, t_lo_ms: now - d * DAY_MS, station: st.map(String::from), how: "entry".into(), src: "indexer".into(), ..Default::default() };
        s.joins = vec![mk("1-1", 1.0, Some("4-3")), mk("1-2", 2.0, Some("4-3")), mk("1-3", 10.0, Some("4-3")), mk("1-4", 3.0, None), mk("1-5", 1.0, Some("4-3")), mk("1-6", 1.0, Some("4-12"))];
        note_entries(&mut s, now - DAY_MS, &HashMap::from([("0-1".to_string(), "4-40".to_string())]));
        let standing = |p: &str, _: &str| match p {
            "1-1" | "1-3" => Some(true),
            "1-6" => None,
            _ => Some(false),
        };
        let in_guild = |p: &str| Some(p != "1-2");
        let out = stayed_of(&s, "0-1", now, s.since_ms, &|p| p == "1-5", &standing, &in_guild);
        let st = |id: &str| out["stations"].as_array().unwrap().iter().find(|x| x["station"] == id).cloned().unwrap();
        assert_eq!(st("4-3")["d7"]["joined"], 2);
        assert_eq!(st("4-3")["d7"]["stayed"], 1);
        assert_eq!(st("4-3")["d7"]["left"], 1);
        assert!(st("4-3")["d7"]["pct"].is_null(), "three days recorded do not cover a week");
        assert_eq!(st("4-3")["d14"]["joined"], 3);
        assert_eq!(st("4-12")["d7"]["unread"], 1);
        assert_eq!(st("4-40")["entry"], true, "the entry is listed with nobody yet");
        assert_eq!(out["unplaced"]["d7"], 1);
        assert_eq!(out["replicants_left_out"], 1);
        assert_eq!(out["covered"]["d7"], false);

        let covered = stayed_of(&s, "0-1", now, now - 15.0 * DAY_MS, &|p| p == "1-5", &standing, &in_guild);
        let st = |id: &str| covered["stations"].as_array().unwrap().iter().find(|x| x["station"] == id).cloned().unwrap();
        assert_eq!(st("4-3")["d7"]["pct"], 50.0);
        assert_eq!(st("4-3")["d14"]["pct"], 67.0);
        assert!(st("4-12")["d7"]["pct"].is_null(), "nobody read is not zero stayed");
        assert!(st("4-40")["d7"]["pct"].is_null(), "no joiners is not zero stayed");
    }

    #[test]
    fn a_player_counts_once_by_their_latest_join() {
        let now = 20.0 * DAY_MS;
        let mut s = Store::default();
        for (d, st) in [(5.0, "4-3"), (1.0, "4-12")] {
            s.joins.push(Join { player: "1-1".into(), guild: "0-1".into(), t_ms: now - d * DAY_MS, t_lo_ms: now - d * DAY_MS, station: Some(st.into()), ..Default::default() });
        }
        let out = stayed_of(&s, "0-1", now, 0.0, &|_| false, &|_, _| Some(true), &|_| Some(true));
        let st: Vec<&str> = out["stations"].as_array().unwrap().iter().map(|x| x["station"].as_str().unwrap()).collect();
        assert_eq!(st, vec!["4-12"]);
    }

    #[test]
    fn the_record_begins_at_the_backfill_when_it_reaches_further() {
        let mut s = Store { since_ms: 1_000.0, ..Default::default() };
        assert_eq!(from_of(&s, "0-1"), 1_000.0);
        s.backfill.insert("0-1".into(), (2_000.0, 200.0));
        assert_eq!(from_of(&s, "0-1"), 200.0);
        assert_eq!(from_of(&s, "0-2"), 1_000.0);
    }
}
