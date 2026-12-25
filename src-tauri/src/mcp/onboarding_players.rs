//! Every player on chain, with what the Telemetry card's player pages need:
//! guild, when they were created, when they last acted, and five lifetime
//! counters (ore mined, alpha refined, planets completed, raids initiated,
//! raids won).
//!
//! ## Sources, all from OUR guild's API (every guild indexes the whole chain)
//!
//! | figure | route | cost |
//! |---|---|---|
//! | id · guild · created_at | `/api/player/list/all` | 1 page of 10,000, then `updated_since` |
//! | last acted | `/api/grid/attribute-type/lastAction/object-type/player` | the same |
//! | planets completed | `/api/planet/list/all` (owner, status) | ~7 pages, then `updated_since` |
//! | fleet owners | `/api/fleet/list/all` | 1 page, then `updated_since` |
//! | raids initiated / won | `/api/planet-activity/category/raid_status` | every row, each refresh (a few thousand) |
//! | ore mined · alpha refined | `/api/ledger/list/player/{id}` | ONE READ PER PLAYER — no bulk route totals the ledger |
//! | names | `/api/guild/{id}/roster` | one read per guild |
//! | replicants | the LCD's `/structs/permission`, not the guild's | ~42 pages, whole, each crawl |
//!
//! Raids follow the server's own definitions (`PlayerManager::getPlayerRaidsLaunched`
//! / `getPlayerRaidsWon`): initiated = `raid_status=initiated` on a fleet the
//! player owns; won = `raidSuccessful` on their fleet, or `attackerDefeated`
//! on their planet — current owners, as the server joins them.
//!
//! "Last acted" is the chain's `lastAction` attribute (what the guild's own
//! `/api/player/active/count` counts), timed by when that grid row last
//! changed. A value of 0 or 1 means the player never acted. `lastAction` only
//! moves on game actions, so a player who only sends tokens reads as idle.
//!
//! `created_at` is the indexer's insert time: exact for players created
//! since the indexer last rebuilt its player table (late September on the
//! mirror), a floor before that. Play length after signup is therefore
//! measured from the onboarding telemetry's own `signup.employee_record`.
//!
//! ## Replicants
//!
//! A replicant grants its primary `PermAll` on its own player object (every
//! one this app launches does, `delegation.rs`); a human almost never hands
//! another player full control. So `1-X@1-Y` at full control, X ≠ Y, marks
//! 1-X as a replicant of 1-Y. The store is read whole each crawl from the
//! LCD (~42 pages of 1,000, ~3 s). The guild's `/api/permission/all` is only
//! the fallback: on 2026-11-05 it answered 9,205 of the chain's 12,579, every
//! missing grant an old one (index < 4,000, 2,900 of them 1-194's), and each
//! read as a human. Not `updated_since`: a revoked grant DELETES its row, so
//! an incremental read would keep it.
//!
//! A replicant that never granted is caught by a second marker: a name our
//! generators mint (`callsign::is_managed_name`), no game action, no ledger
//! and no telemetry (`Universe::likely`). ~1,500 such accounts arrived after
//! v0.22.0, and every human-only figure counted them. Names come from each
//! guild's roster, because `/api/player/list/all` has none.
//!
//! Neither marker is perfect: a human who gives an alt full control reads as
//! a replicant, and a bot with a name of its own reads as human.
//!
//! ## Test accounts
//!
//! The guilds keep their own exclusion lists, but those only filter their
//! report routes: the chain tables, every guild's members and Imperial One
//! (no API) never see them. So a name rule (`is_test_name`) marks the
//! accounts testers and QA scripts create, and `snapshot_for(false)` leaves
//! them out of every figure, the daily record included. The card's
//! "Include excluded players" brings them back. Data lists who the rule
//! caught, so a wrong catch is visible.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::mcp::guild_api::GuildApiClient;
use crate::mcp::onboarding::parse_ts;

const PAGE: usize = 10_000;
const MAX_PAGES: u32 = 20;
/// The busiest account (the primary everything sweeps into) has ~200k
/// ledger rows; a walk that hits this cap is kept but marked truncated.
const LEDGER_MAX_PAGES: u32 = 30;
const LEDGER_BUDGET: usize = 3_000;
const LEDGER_CONCURRENCY: usize = 6;
const LEDGER_MAX_ERRORS: usize = 20;
/// A player who acted since we read their ledger is read again, but not
/// more often than this.
const LEDGER_REFRESH_MS: i64 = 6 * 3_600_000;
/// Incremental reads overlap the last one by this much: `updated_since` is
/// a strict `>` on a timestamp the indexer writes, not a cursor.
const OVERLAP_SECS: i64 = 120;
const CACHE_NAME: &str = "onboarding_universe";
/// The fallback read, at the LCD's maximum page. v0.22.0 clamps every
/// Structs page to 1000 rows (it was ~3 pages of 10,000), so the walk
/// bound has to cover ~40+ pages now.
const PERM_PAGE: usize = 1_000;
const PERM_MAX_PAGES: usize = 200;
/// While a crawl is changing the tables, a read rebuilds the snapshot at most
/// this often.
const SNAPSHOT_MIN_AGE: Duration = Duration::from_secs(20);

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct PlayerFacts {
    #[serde(default)]
    pub guild: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub created_ms: Option<i64>,
    /// When `lastAction` last moved; `None` = never acted.
    #[serde(default)]
    pub last_active_ms: Option<i64>,
    #[serde(default)]
    pub mined_g: Option<f64>,
    #[serde(default)]
    pub refined_g: Option<f64>,
    #[serde(default)]
    pub ledger_ms: i64,
    #[serde(default)]
    pub ledger_truncated: bool,
    /// When the first ore credit / ualpha credit landed (the ledger's `time`).
    #[serde(default)]
    pub first_mined_ms: Option<i64>,
    #[serde(default)]
    pub first_refined_ms: Option<i64>,
    #[serde(default)]
    pub last_mined_ms: Option<i64>,
    #[serde(default)]
    pub last_refined_ms: Option<i64>,
    /// Days (`epoch_day`) with an ore credit / a ualpha credit, ascending.
    #[serde(default)]
    pub mine_days: Vec<i32>,
    #[serde(default)]
    pub refine_days: Vec<i32>,
    /// Which fold of the ledger the figures came from: an older one is read again.
    #[serde(default)]
    pub ledger_v: u8,
    /// Days (`epoch_day`, ascending) with a gameplay action in the activity
    /// feed (`PLAYED_ACTIONS`). The feed serves 30 days, so older days are
    /// the ones earlier reads kept.
    #[serde(default)]
    pub play_days: Vec<i32>,
    /// What happened on each of those days and on the days things were done TO
    /// the player: `epoch_day` → `category/role` → how many. Kept as the feed
    /// counts it, whole, so a question asked later (did they raid in week one,
    /// were they attacked the day they left) needs no second crawl. A day
    /// absent here inside the feed's 30 days had nothing in it.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub did: DayKinds,
    /// Which fold of the feed `did` came from: an older one is read again.
    #[serde(default)]
    pub activity_v: u8,
    /// When the activity feed was last read for this player; 0 = never.
    #[serde(default)]
    pub activity_ms: i64,
}

/// `epoch_day` → `category/role` → count.
pub type DayKinds = BTreeMap<i32, BTreeMap<String, u32>>;
/// The activity fold that also keeps WHAT: below this, a player's feed is read again.
pub const ACTIVITY_V: u8 = 1;

/// What counts as playing in the per-player activity feed, as (category,
/// role): the player DID it, not had it done to them. Mines, refines and raid
/// starts are also in the ledger and the raid log, which reach further back.
/// `struct_status` is left out: it also fires when a struct is destroyed, and
/// the daily counts cannot tell a finished deploy from a loss.
pub const PLAYED_ACTIONS: &[(&str, &str)] = &[
    ("struct_block_ore_mine_start", "owner"),
    ("struct_block_ore_refine_start", "owner"),
    ("raid_status", "fleet_owner"),
    ("struct_attack", "attacker"),
    ("struct_defense_add", "defender"),
    ("struct_defense_remove", "defender"),
    ("fleet_arrive", "fleet_owner"),
    ("fleet_depart", "fleet_owner"),
    ("struct_block_build_start", "owner"),
    ("struct_move", "owner"),
];
/// How far back the per-player activity feed reaches, in days.
pub(super) const ACTIVITY_DAYS: i32 = 30;
const ACTIVITY_BUDGET: usize = 1_500;
const ACTIVITY_CONCURRENCY: usize = 6;

/// The days a `/planet-activity/player/{id}/stats` answer says the player
/// played, merged into what was kept: days inside the feed's window are
/// replaced by the answer (a complete count there), older ones kept.
pub fn fold_play_days(kept: &[i32], rows: &[Value], today: i32) -> Vec<i32> {
    let floor = today - ACTIVITY_DAYS;
    let mut days: Vec<i32> = kept.iter().copied().filter(|d| *d < floor).collect();
    for r in rows {
        let (cat, role) = (text(r.get("category")), text(r.get("role")));
        if !PLAYED_ACTIONS.iter().any(|(c, ro)| *c == cat && *ro == role) || num(r.get("count")).map_or(true, |n| n <= 0.0) {
            continue;
        }
        if let Some(t) = r.get("bucket").and_then(|v| v.as_str()).and_then(crate::mcp::raid_view::parse_guild_time) {
            days.push(epoch_day(t as i64));
        }
    }
    days.sort_unstable();
    days.dedup();
    days
}

/// Every (day, category, role) count of the same answer, merged as
/// [`fold_play_days`] merges days: the answer replaces the days inside the
/// feed's window, and days it no longer serves are kept. Nothing is filtered
/// here; `PLAYED_ACTIONS` says which of them count as playing.
pub fn fold_day_kinds(kept: &DayKinds, rows: &[Value], today: i32) -> DayKinds {
    let floor = today - ACTIVITY_DAYS;
    let mut out: DayKinds = kept.range(..floor).map(|(d, k)| (*d, k.clone())).collect();
    for r in rows {
        let (cat, role) = (text(r.get("category")), text(r.get("role")));
        let n = num(r.get("count")).unwrap_or(0.0);
        if cat.is_empty() || n < 1.0 {
            continue;
        }
        if let Some(t) = r.get("bucket").and_then(|v| v.as_str()).and_then(crate::mcp::raid_view::parse_guild_time) {
            let slot = out.entry(epoch_day(t as i64)).or_default().entry(format!("{cat}/{role}")).or_insert(0);
            *slot = slot.saturating_add(n as u32);
        }
    }
    out
}

/// Whose activity to read now: humans who ever acted, never read (or read by
/// an older fold, `ACTIVITY_V`) first, then those who acted since their last
/// read (at least `LEDGER_REFRESH_MS` ago); newest player first. Replicants are not players, so never.
pub fn activity_plan(players: &HashMap<String, PlayerFacts>, is_replicant: impl Fn(&str) -> bool, now: i64) -> Vec<String> {
    let index = |id: &str| id.split_once('-').and_then(|(_, i)| i.parse::<u64>().ok()).unwrap_or(0);
    let mut tiers: [Vec<&String>; 2] = Default::default();
    for (id, p) in players {
        if !id.starts_with("1-") || is_replicant(id) || p.last_active_ms.is_none() {
            continue;
        }
        if p.activity_ms == 0 || p.activity_v < ACTIVITY_V {
            tiers[0].push(id);
        } else if p.last_active_ms.map_or(false, |a| a > p.activity_ms) && now - p.activity_ms > LEDGER_REFRESH_MS {
            tiers[1].push(id);
        }
    }
    for t in tiers.iter_mut() {
        t.sort_by_key(|id| std::cmp::Reverse(index(id)));
    }
    tiers.into_iter().flatten().take(ACTIVITY_BUDGET).cloned().collect()
}

/// The ledger fold that also keeps WHEN: below this, a player's ledger is read again.
pub const LEDGER_V: u8 = 2;
const DAY_MS: i64 = 86_400_000;

/// Whole days since the epoch, UTC: the unit every daily series counts in.
pub fn epoch_day(ms: i64) -> i32 {
    ms.div_euclid(DAY_MS) as i32
}

/// One `raid_status` event: planet, fleet, status, and when.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct RaidEvent {
    pub planet: String,
    pub fleet: String,
    pub status: String,
    #[serde(default)]
    pub ms: Option<i64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Planet {
    owner: String,
    complete: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Universe {
    pub players: HashMap<String, PlayerFacts>,
    planets: HashMap<String, Planet>,
    fleets: HashMap<String, String>,
    /// Before raid times were kept: read from an old cache, never written.
    #[serde(default, skip_serializing)]
    raids: Vec<(String, String, String)>,
    /// Every raid_status event, with its time.
    #[serde(default)]
    raid_log: Vec<RaidEvent>,
    /// unix seconds each table was last read from (for `updated_since`).
    #[serde(default)]
    since: HashMap<String, i64>,
    #[serde(default)]
    pub refreshed_ms: i64,
    /// replicant → its primary, from the chain's permission store.
    #[serde(default)]
    pub replicants: HashMap<String, String>,
    #[serde(default)]
    pub replicants_ms: i64,
    /// Where the map was last read from: `guild` or `chain`.
    #[serde(default)]
    pub replicants_source: String,
    /// Replicants that never granted: see `is_likely_replicant`.
    #[serde(default)]
    pub likely: HashSet<String>,
}

/// The five counters, derived from the tables. `None` = not known yet.
#[derive(Clone, Debug, Default, Serialize)]
pub struct PlayerStats {
    pub mined_g: Option<f64>,
    pub refined_g: Option<f64>,
    pub planets: f64,
    pub raids_initiated: f64,
    pub raids_won: f64,
    /// The first raid this player's fleet initiated, and the days it initiated any.
    pub first_raid_ms: Option<i64>,
    pub last_raid_ms: Option<i64>,
    pub raid_days: Vec<i32>,
}

pub static UNIVERSE: LazyLock<Mutex<Universe>> =
    LazyLock::new(|| Mutex::new(crate::mcp::cache_store::load(CACHE_NAME).unwrap_or_default()));

/// What a read needs, built once and shared: cloning the tables and folding
/// ~80k planets into counters on every 5-second poll cost more than the read.
#[derive(Default)]
pub struct Snapshot {
    pub players: HashMap<String, PlayerFacts>,
    pub stats: HashMap<String, PlayerStats>,
    pub replicants: HashMap<String, String>,
    pub likely: HashSet<String>,
    pub refreshed_ms: i64,
    pub replicants_ms: i64,
    pub replicants_source: String,
    /// Test accounts by name (`is_test_name`), id → (name, guild): in both
    /// views, so the card can list them; left out of `players`/`stats` in the trimmed one.
    pub tests: HashMap<String, (String, String)>,
}

impl Snapshot {
    /// Granted, or likely: everything the human-only figures leave out.
    pub fn is_replicant(&self, id: &str) -> bool {
        self.replicants.contains_key(id) || self.likely.contains(id)
    }
}

static GENERATION: AtomicU64 = AtomicU64::new(1);
/// (generation, built, everyone, test accounts left out)
type Views = (u64, Instant, Arc<Snapshot>, Arc<Snapshot>);
static SNAPSHOT: LazyLock<Mutex<Option<Views>>> = LazyLock::new(|| Mutex::new(None));

/// The tables changed: the next read may rebuild.
fn touch() {
    GENERATION.fetch_add(1, Ordering::SeqCst);
}

/// The card's one clock for "did something": in the snapshot every figure
/// reads, `last_active_ms` is the latest of `lastAction`, a mine, a refine,
/// a raid and a played day. `lastAction` alone lags the ledger and the raid
/// log, so a player who mined or raided could read as "never acted" on one
/// block and "acted" on the next. A played day counts from its start.
fn seen(p: &PlayerFacts, stats: Option<&PlayerStats>) -> PlayerFacts {
    let mut p = p.clone();
    p.last_active_ms = [
        p.last_active_ms,
        p.last_mined_ms,
        p.last_refined_ms,
        stats.and_then(|s| s.last_raid_ms),
        p.play_days.last().map(|d| *d as i64 * DAY_MS),
    ]
    .into_iter()
    .flatten()
    .max();
    p
}

/// Everyone, test accounts included.
pub fn snapshot() -> Arc<Snapshot> {
    snapshot_for(true)
}

/// One raid event as one of its two sides saw it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RaidSeen {
    pub ms: Option<i64>,
    /// Their own raid, not one on their planet.
    pub mine: bool,
    pub status: String,
}

/// Every raid event these players were on either side of, oldest first. By
/// today's owners, as the server's own raid counts join them.
pub fn raids_of(ids: &HashSet<String>) -> HashMap<String, Vec<RaidSeen>> {
    let u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
    let mut out: HashMap<String, Vec<RaidSeen>> = HashMap::new();
    for e in u.raid_events() {
        let sides = [(u.fleets.get(&e.fleet), true), (u.planets.get(&e.planet).map(|p| &p.owner), false)];
        for (who, mine) in sides {
            if let Some(id) = who.filter(|id| ids.contains(*id)) {
                out.entry(id.clone()).or_default().push(RaidSeen { ms: e.ms, mine, status: e.status.clone() });
            }
        }
    }
    out.values_mut().for_each(|v| v.sort_by_key(|r| r.ms));
    out
}

/// The shared view; `include_tests: false` leaves test accounts out of
/// `players` and `stats`, which is what every default figure reads.
pub fn snapshot_for(include_tests: bool) -> Arc<Snapshot> {
    let generation = GENERATION.load(Ordering::SeqCst);
    let mut held = SNAPSHOT.lock().unwrap_or_else(|p| p.into_inner());
    if let Some((built, at, all, trimmed)) = held.as_ref() {
        if *built == generation || at.elapsed() < SNAPSHOT_MIN_AGE {
            return if include_tests { all.clone() } else { trimmed.clone() };
        }
    }
    let (all, trimmed) = {
        let u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
        let stats = u.stats();
        let players: HashMap<String, PlayerFacts> = u.players.iter().map(|(id, p)| (id.clone(), seen(p, stats.get(id)))).collect();
        let tests: HashMap<String, (String, String)> = players
            .iter()
            .filter(|(id, p)| !u.replicants.contains_key(*id) && !u.likely.contains(*id) && is_test_name(&p.name))
            .map(|(id, p)| (id.clone(), (p.name.clone(), p.guild.clone())))
            .collect();
        let view = |players: HashMap<String, PlayerFacts>, stats: HashMap<String, PlayerStats>| Snapshot {
            players,
            stats,
            replicants: u.replicants.clone(),
            likely: u.likely.clone(),
            refreshed_ms: u.refreshed_ms,
            replicants_ms: u.replicants_ms,
            replicants_source: u.replicants_source.clone(),
            tests: tests.clone(),
        };
        let trimmed = view(
            players.iter().filter(|(id, _)| !tests.contains_key(*id)).map(|(k, v)| (k.clone(), v.clone())).collect(),
            stats.iter().filter(|(id, _)| !tests.contains_key(*id)).map(|(k, v)| (k.clone(), v.clone())).collect(),
        );
        (Arc::new(view(players, stats)), Arc::new(trimmed))
    };
    *held = Some((generation, Instant::now(), all.clone(), trimmed.clone()));
    if include_tests { all } else { trimmed }
}

/// A run of digits that reads as `yymmddHHMM` or `yyyymmddHHMM`. A person's
/// own long number (a phone, all nines) is not a date.
fn has_timestamp(name: &str) -> bool {
    name.split(|c: char| !c.is_ascii_digit()).filter(|r| (10..=14).contains(&r.len())).any(|run| {
        let d = if run.len() >= 12 && run.starts_with("20") { &run[2..] } else { run };
        let n = |i: usize| d[i..i + 2].parse::<u32>().unwrap_or(99);
        d.len() >= 10 && (25..=35).contains(&n(0)) && (1..=12).contains(&n(2)) && (1..=31).contains(&n(4)) && n(6) < 24 && n(8) < 60
    })
}

/// A test account, by the names testers and QA scripts give them:
/// - a timestamp after a T (`T2610231510`, `T261020-1555`, `T202711211234`);
/// - ending, digits aside, in "test" or "tester" (`claudetest2`, `deploytest01`,
///   `QATester`, `RegTester260926`), or starting with "test";
/// - carrying a whole date and time, year to minute (`DocSbjct2612231251re`):
///   109 of the 117 accounts made in the week to 2026-12-25, none of which acted;
/// - QA in capitals at either end (`LogoutQA972`, `QAbot`);
/// - starting with "tutorial" (`TutorialGuy2`): the tutorial's own testers.
/// A name of a human's own that happens to match is the cost; Data lists
/// every catch.
pub fn is_test_name(name: &str) -> bool {
    let name = name.trim();
    if let Some(rest) = name.strip_prefix('T') {
        let digits = rest.chars().filter(|c| c.is_ascii_digit()).count();
        if digits >= 8 && rest.chars().all(|c| c.is_ascii_digit() || c == '-') {
            return true;
        }
    }
    if has_timestamp(name) {
        return true;
    }
    let core = name.trim_end_matches(|c: char| c.is_ascii_digit() || c == '_' || c == '-');
    let lower = core.to_lowercase();
    lower.ends_with("test")
        || lower.ends_with("tester")
        || lower.starts_with("test")
        || lower.starts_with("tutorial")
        || core.starts_with("QA")
        || core.ends_with("QA")
}

fn text(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(o) => o.to_string(),
    }
}

fn num(v: Option<&Value>) -> Option<f64> {
    match v {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Walk a catalog list route at the server's maximum page size.
async fn walk(c: &GuildApiClient, base: &str, since: Option<i64>) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for page in 1..=MAX_PAGES {
        let q = match since {
            Some(s) => format!("{base}/page/{page}?limit={PAGE}&updated_since={s}"),
            None => format!("{base}/page/{page}?limit={PAGE}"),
        };
        let rows = match c.get_data(&q).await? {
            Value::Array(a) => a,
            Value::Null => Vec::new(),
            other => return Err(format!("{base}: expected a list, got {other}")),
        };
        let n = rows.len();
        out.extend(rows);
        if n < PAGE {
            break;
        }
    }
    Ok(out)
}

impl Universe {
    pub fn fold_players(&mut self, rows: &[Value]) {
        for r in rows {
            let id = text(r.get("id"));
            if id.is_empty() {
                continue;
            }
            let p = self.players.entry(id).or_default();
            p.guild = text(r.get("guild_id"));
            p.created_ms = parse_ts(&text(r.get("created_at"))).or(p.created_ms);
        }
    }

    pub fn fold_last_action(&mut self, rows: &[Value]) {
        for r in rows {
            let id = text(r.get("object_id"));
            if id.is_empty() {
                continue;
            }
            let acted = num(r.get("val")).unwrap_or(0.0) > 1.0;
            let p = self.players.entry(id).or_default();
            p.last_active_ms = if acted { parse_ts(&text(r.get("updated_at"))) } else { None };
        }
    }

    fn fold_planets(&mut self, rows: &[Value]) {
        for r in rows {
            let id = text(r.get("id"));
            if !id.is_empty() {
                self.planets.insert(id, Planet { owner: text(r.get("owner")), complete: text(r.get("status")) == "complete" });
            }
        }
    }

    fn fold_fleets(&mut self, rows: &[Value]) {
        for r in rows {
            let id = text(r.get("id"));
            if !id.is_empty() {
                self.fleets.insert(id, text(r.get("owner")));
            }
        }
    }

    pub fn set_raids(&mut self, rows: &[Value]) {
        self.raid_log = rows
            .iter()
            .map(|r| {
                // `detail_json` is the server's decode; `detail` the raw string.
                let d = r.get("detail_json").cloned().filter(|v| v.is_object()).unwrap_or_else(|| {
                    serde_json::from_str(&text(r.get("detail"))).unwrap_or(Value::Null)
                });
                RaidEvent { planet: text(r.get("planet_id")), fleet: text(d.get("fleet_id")), status: text(d.get("status")), ms: parse_ts(&text(r.get("time"))) }
            })
            .collect();
        self.raids.clear();
    }

    /// The raid log, or an old cache's untimed one until the next read replaces it.
    pub(super) fn raid_events(&self) -> Vec<RaidEvent> {
        if !self.raid_log.is_empty() || self.raids.is_empty() {
            return self.raid_log.clone();
        }
        self.raids.iter().map(|(p, f, s)| RaidEvent { planet: p.clone(), fleet: f.clone(), status: s.clone(), ms: None }).collect()
    }

    pub fn is_replicant(&self, id: &str) -> bool {
        self.replicants.contains_key(id)
    }

    /// Names from `/api/guild/{id}/roster` rows.
    pub fn fold_names(&mut self, rows: &[Value]) {
        for r in rows {
            let name = text(r.get("username"));
            if name.is_empty() {
                continue;
            }
            if let Some(p) = self.players.get_mut(&text(r.get("id"))) {
                p.name = name;
            }
        }
    }

    /// Recompute the second marker. `telemetry`: players with any recorded
    /// onboarding step or tutorial run.
    pub fn classify(&mut self, telemetry: &HashSet<String>) {
        let likely = self
            .players
            .iter()
            .filter(|(id, p)| !self.replicants.contains_key(*id) && is_likely_replicant(p, telemetry.contains(*id)))
            .map(|(id, _)| id.clone())
            .collect();
        self.likely = likely;
    }

    /// The counters for every player, in one pass over the tables.
    pub fn stats(&self) -> HashMap<String, PlayerStats> {
        let mut out: HashMap<String, PlayerStats> = self
            .players
            .iter()
            .map(|(id, p)| (id.clone(), PlayerStats { mined_g: p.mined_g, refined_g: p.refined_g, ..Default::default() }))
            .collect();
        for pl in self.planets.values() {
            if pl.complete {
                if let Some(s) = out.get_mut(&pl.owner) {
                    s.planets += 1.0;
                }
            }
        }
        for RaidEvent { planet, fleet, status, ms } in &self.raid_events() {
            let fleet_owner = self.fleets.get(fleet);
            let planet_owner = self.planets.get(planet).map(|p| &p.owner);
            match status.as_str() {
                "initiated" => {
                    if let Some(s) = fleet_owner.and_then(|o| out.get_mut(o)) {
                        s.raids_initiated += 1.0;
                        if let Some(t) = *ms {
                            s.first_raid_ms = Some(s.first_raid_ms.map_or(t, |f| f.min(t)));
                            s.last_raid_ms = Some(s.last_raid_ms.map_or(t, |f| f.max(t)));
                            s.raid_days.push(epoch_day(t));
                        }
                    }
                }
                "raidSuccessful" => {
                    if let Some(s) = fleet_owner.and_then(|o| out.get_mut(o)) {
                        s.raids_won += 1.0;
                    }
                }
                "attackerDefeated" => {
                    if let Some(s) = planet_owner.and_then(|o| out.get_mut(o)) {
                        s.raids_won += 1.0;
                    }
                }
                _ => {}
            }
        }
        for s in out.values_mut() {
            s.raid_days.sort_unstable();
            s.raid_days.dedup();
        }
        out
    }
}

/// What one read of a player's ledger says: totals, and when.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LedgerFacts {
    pub mined_g: f64,
    pub refined_g: f64,
    pub first_mined_ms: Option<i64>,
    pub first_refined_ms: Option<i64>,
    pub last_mined_ms: Option<i64>,
    pub last_refined_ms: Option<i64>,
    pub mine_days: Vec<i32>,
    pub refine_days: Vec<i32>,
}

/// Totals as `ledger_totals`, plus the first credit of each and the days
/// with any. A row with no readable `time` still counts toward the total.
pub fn ledger_facts(rows: &[Value]) -> LedgerFacts {
    let mut f = LedgerFacts::default();
    for r in rows {
        if text(r.get("direction")) != "credit" {
            continue;
        }
        let amount = num(r.get("amount_p")).unwrap_or(0.0);
        let at = parse_ts(&text(r.get("time")));
        let (total, first, last, days) = match (text(r.get("action")).as_str(), text(r.get("denom")).as_str()) {
            ("mined", "ore") => (&mut f.mined_g, &mut f.first_mined_ms, &mut f.last_mined_ms, &mut f.mine_days),
            ("refined", "ualpha") => (&mut f.refined_g, &mut f.first_refined_ms, &mut f.last_refined_ms, &mut f.refine_days),
            _ => continue,
        };
        *total += amount;
        if let Some(t) = at {
            *first = Some(first.map_or(t, |x| x.min(t)));
            *last = Some(last.map_or(t, |x| x.max(t)));
            days.push(epoch_day(t));
        }
    }
    f.refined_g /= 1_000_000.0;
    for d in [&mut f.mine_days, &mut f.refine_days] {
        d.sort_unstable();
        d.dedup();
    }
    f
}

/// Ore mined (grams) and alpha refined (grams) from a player's ledger rows.
/// `mined` is an ore credit; `refined` writes an ore debit AND a ualpha
/// credit, and only the credit is counted.
pub fn ledger_totals(rows: &[Value]) -> (f64, f64) {
    let f = ledger_facts(rows);
    (f.mined_g, f.refined_g)
}

/// A replicant that never granted: an account nobody has touched, carrying a
/// name our generators mint. An empty name is no evidence, and any sign of
/// play rules it out.
pub fn is_likely_replicant(p: &PlayerFacts, telemetry: bool) -> bool {
    !telemetry
        && p.last_active_ms.is_none()
        && p.mined_g.unwrap_or(0.0) == 0.0
        && p.refined_g.unwrap_or(0.0) == 0.0
        && !p.name.trim().is_empty()
        && crate::mcp::callsign::is_managed_name(&p.name)
}

/// Is this grant a player object handing ANOTHER player full control?
fn is_replicant_grant(obj: &str, who: &str, value: u64) -> bool {
    crate::mcp::delegation::has_full_control(value) && obj != who && obj.starts_with("1-") && who.starts_with("1-")
}

/// Replicant → primary from LCD permission records (`permissionId` is
/// `object@grantee`).
pub fn replicants_from(records: &[Value]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for r in records {
        let id = text(r.get("permissionId"));
        let Some((obj, who)) = id.split_once('@') else { continue };
        let value = text(r.get("value")).parse::<u64>().unwrap_or(0);
        if is_replicant_grant(obj, who, value) {
            out.insert(obj.to_string(), who.to_string());
        }
    }
    out
}

/// The same from `/api/permission/all` rows (`object_id`, `player_id`, `val`).
pub fn replicants_from_rows(rows: &[Value]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for r in rows {
        let (obj, who) = (text(r.get("object_id")), text(r.get("player_id")));
        if is_replicant_grant(&obj, &who, num(r.get("val")).unwrap_or(0.0) as u64) {
            out.insert(obj, who);
        }
    }
    out
}

/// The whole permission store from the chain, folded to replicant → primary.
pub async fn read_replicants() -> Result<HashMap<String, String>, String> {
    let c = crate::mcp::cosmos_client::CosmosClient::new();
    let mut records: Vec<Value> = Vec::new();
    let mut key: Option<String> = None;
    for _ in 0..PERM_MAX_PAGES {
        let mut path = format!("/structs/permission?pagination.limit={PERM_PAGE}");
        if let Some(k) = &key {
            path.push_str(&format!("&pagination.key={}", crate::mcp::cosmos_client::encode_pagination_key(k)));
        }
        let (v, _, _) = c.lcd_get_bulk(&path).await?;
        if let Some(Value::Array(rows)) = v.get("permissionRecords") {
            records.extend(rows.iter().cloned());
        }
        key = v.get("pagination").and_then(|p| p.get("next_key")).and_then(|k| k.as_str()).filter(|k| !k.is_empty()).map(String::from);
        if key.is_none() {
            return Ok(replicants_from(&records));
        }
    }
    Err(format!("permission store longer than {PERM_MAX_PAGES} pages"))
}

/// Refresh the replicant map, from the chain and else our guild's API, which
/// is known to run short (see the module docs). An empty answer is a failed
/// read: no chain has no permissions. If both fail the last map stays.
pub async fn refresh_replicants() -> Result<(), String> {
    let (map, source) = match read_replicants().await {
        Ok(m) if !m.is_empty() => (m, "chain"),
        other => {
            let c = crate::mcp::cosmos_client::CosmosClient::new().guild;
            match walk(&c, "/api/permission/all", None).await.map(|rows| replicants_from_rows(&rows)) {
                Ok(m) if !m.is_empty() => (m, "guild"),
                Ok(_) => return Err(format!("no permissions from either source (chain: {:?})", other.err())),
                Err(e) => return Err(format!("guild: {e} (chain: {:?})", other.err())),
            }
        }
    };
    let mut u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
    u.replicants = map;
    u.replicants_ms = now_ms();
    u.replicants_source = source.to_string();
    touch();
    Ok(())
}

/// Which players' ledgers to read now: never read first, then those who have
/// acted since and were read long enough ago; newest player first, and every
/// human before any replicant.
pub fn ledger_plan(players: &HashMap<String, PlayerFacts>, is_replicant: impl Fn(&str) -> bool, now: i64) -> Vec<String> {
    let index = |id: &str| id.split_once('-').and_then(|(_, i)| i.parse::<u64>().ok()).unwrap_or(0);
    // [human never, human stale, replicant never, replicant stale]
    let mut tiers: [Vec<&String>; 4] = Default::default();
    for (id, p) in players {
        if !id.starts_with("1-") {
            continue;
        }
        let r = if is_replicant(id) { 2 } else { 0 };
        if p.ledger_ms == 0 || p.ledger_v < LEDGER_V {
            tiers[r].push(id);
        } else if p.last_active_ms.map(|a| a > p.ledger_ms).unwrap_or(false) && now - p.ledger_ms > LEDGER_REFRESH_MS {
            tiers[r + 1].push(id);
        }
    }
    for t in tiers.iter_mut() {
        t.sort_by_key(|id| std::cmp::Reverse(index(id)));
    }
    tiers.into_iter().flatten().take(LEDGER_BUDGET).cloned().collect()
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct UniverseCrawl {
    pub tables_error: Option<String>,
    pub replicants_error: Option<String>,
    pub ledger_todo: usize,
    pub ledger_read: usize,
    pub ledger_errors: usize,
    pub ledger_last_error: Option<String>,
    pub activity_todo: usize,
    pub activity_read: usize,
    pub activity_errors: usize,
    pub activity_last_error: Option<String>,
}

pub static UNIVERSE_CRAWL: LazyLock<Mutex<UniverseCrawl>> = LazyLock::new(|| Mutex::new(UniverseCrawl::default()));

async fn refresh_tables(c: &GuildApiClient) -> Result<(), String> {
    let since = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner()).since.clone();
    let start = now_ms() / 1000 - OVERLAP_SECS;
    let s = |k: &str| since.get(k).copied();
    let (players, last, planets, fleets, raids) = tokio::join!(
        walk(c, "/api/player/list/all", s("player")),
        walk(c, "/api/grid/attribute-type/lastAction/object-type/player", s("lastAction")),
        walk(c, "/api/planet/list/all", s("planet")),
        walk(c, "/api/fleet/list/all", s("fleet")),
        walk(c, "/api/planet-activity/category/raid_status", None),
    );
    let mut u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
    let mut err = None;
    for (key, r) in [("player", players), ("lastAction", last), ("planet", planets), ("fleet", fleets)] {
        match r {
            Ok(rows) => {
                match key {
                    "player" => u.fold_players(&rows),
                    "lastAction" => u.fold_last_action(&rows),
                    "planet" => u.fold_planets(&rows),
                    _ => u.fold_fleets(&rows),
                }
                u.since.insert(key.to_string(), start);
            }
            Err(e) => err = Some(format!("{key}: {e}")),
        }
    }
    match raids {
        Ok(rows) => u.set_raids(&rows),
        Err(e) => err = Some(format!("raids: {e}")),
    }
    u.refreshed_ms = now_ms();
    touch();
    err.map_or(Ok(()), Err)
}

/// Every guild's names, from our own API: guilds without one still have rosters.
async fn refresh_names(c: &GuildApiClient, guilds: &[String]) {
    let rosters = futures_util::future::join_all(guilds.iter().map(|g| c.guild_roster_cached(g))).await;
    let mut u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
    for r in rosters {
        if let Ok(Value::Array(rows)) = r {
            u.fold_names(&rows);
        }
    }
}

async fn read_ledger(c: &GuildApiClient, pid: &str) -> Result<(LedgerFacts, bool), String> {
    let mut rows = Vec::new();
    let mut truncated = true;
    for page in 1..=LEDGER_MAX_PAGES {
        let got = match c.get_data(&format!("/api/ledger/list/player/{pid}/page/{page}?limit={PAGE}")).await? {
            Value::Array(a) => a,
            _ => Vec::new(),
        };
        let n = got.len();
        rows.extend(got);
        if n < PAGE {
            truncated = false;
            break;
        }
    }
    Ok((ledger_facts(&rows), truncated))
}

/// One round: the tables and names, then up to `LEDGER_BUDGET` ledgers,
/// humans first. The replicant map is read before this
/// (`refresh_replicants`); `finish_round` persists.
pub async fn crawl(replicants_error: Option<String>, guilds: Vec<String>, telemetry: HashSet<String>) {
    use futures_util::StreamExt;
    let c = crate::mcp::cosmos_client::CosmosClient::new().guild;
    let tables = refresh_tables(&c).await;
    refresh_names(&c, &guilds).await;
    let todo = {
        let mut u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
        u.classify(&telemetry);
        touch();
        ledger_plan(&u.players, |id| u.is_replicant(id) || u.likely.contains(id), now_ms())
    };
    {
        let mut st = UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner());
        *st = UniverseCrawl { tables_error: tables.err(), replicants_error, ledger_todo: todo.len(), ..Default::default() };
    }
    let mut results = futures_util::stream::iter(todo.into_iter().map(|pid| {
        let c = c.clone();
        async move {
            let r = read_ledger(&c, &pid).await;
            (pid, r)
        }
    }))
    .buffer_unordered(LEDGER_CONCURRENCY);
    let mut errors = 0;
    while let Some((pid, r)) = results.next().await {
        match r {
            Ok((f, truncated)) => {
                if let Some(p) = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner()).players.get_mut(&pid) {
                    p.mined_g = Some(f.mined_g);
                    p.refined_g = Some(f.refined_g);
                    p.first_mined_ms = f.first_mined_ms;
                    p.first_refined_ms = f.first_refined_ms;
                    p.last_mined_ms = f.last_mined_ms;
                    p.last_refined_ms = f.last_refined_ms;
                    p.mine_days = f.mine_days;
                    p.refine_days = f.refine_days;
                    p.ledger_v = LEDGER_V;
                    p.ledger_ms = now_ms();
                    p.ledger_truncated = truncated;
                }
                touch();
                UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner()).ledger_read += 1;
            }
            Err(e) => {
                errors += 1;
                let mut st = UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner());
                st.ledger_errors += 1;
                st.ledger_last_error = Some(e);
                if errors >= LEDGER_MAX_ERRORS {
                    break;
                }
            }
        }
    }
    read_activity(&c).await;
}

/// The per-player activity feed for the players `activity_plan` picks: the
/// days they played (`PLAYED_ACTIONS`). A guild without the route stops the
/// round at the first 404.
async fn read_activity(c: &GuildApiClient) {
    use futures_util::StreamExt;
    let todo = {
        let u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
        activity_plan(&u.players, |id| u.is_replicant(id) || u.likely.contains(id), now_ms())
    };
    UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner()).activity_todo = todo.len();
    let mut results = futures_util::stream::iter(todo.into_iter().map(|pid| {
        let c = c.clone();
        async move {
            let r = c.planet_activity_player_stats(&pid, None, None).await;
            (pid, r)
        }
    }))
    .buffer_unordered(ACTIVITY_CONCURRENCY);
    let mut errors = 0;
    while let Some((pid, r)) = results.next().await {
        match r {
            Ok((rows, _)) => {
                let now = now_ms();
                if let Some(p) = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner()).players.get_mut(&pid) {
                    p.play_days = fold_play_days(&p.play_days, &rows, epoch_day(now));
                    p.did = fold_day_kinds(&p.did, &rows, epoch_day(now));
                    p.activity_v = ACTIVITY_V;
                    p.activity_ms = now;
                }
                touch();
                UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner()).activity_read += 1;
            }
            Err(e) => {
                errors += 1;
                let stop = e.starts_with("Guild API 404 ") || errors >= LEDGER_MAX_ERRORS;
                let mut st = UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner());
                st.activity_errors += 1;
                st.activity_last_error = Some(e);
                if stop {
                    break;
                }
            }
        }
    }
}

/// The round is over: settle the second marker on what the crawls found, and persist.
pub fn finish_round(telemetry: &HashSet<String>) {
    let mut u = UNIVERSE.lock().unwrap_or_else(|p| p.into_inner());
    u.classify(telemetry);
    touch();
    crate::mcp::cache_store::save_in_background(CACHE_NAME, u.clone());
}

#[cfg(test)]
mod tests {
    #[test]
    fn last_seen_is_the_latest_of_every_clock() {
        let p = PlayerFacts { last_active_ms: None, last_mined_ms: Some(5 * DAY_MS), play_days: vec![3, 9], ..Default::default() };
        let r = PlayerStats { last_raid_ms: Some(7 * DAY_MS), ..Default::default() };
        assert_eq!(seen(&p, Some(&r)).last_active_ms, Some(9 * DAY_MS), "a played day beats a raid and a mine");
        assert_eq!(seen(&p, None).last_active_ms, Some(9 * DAY_MS));
        assert_eq!(seen(&PlayerFacts::default(), None).last_active_ms, None, "nothing on any clock: never acted");
        let q = PlayerFacts { last_active_ms: Some(20 * DAY_MS), last_refined_ms: Some(DAY_MS), ..Default::default() };
        assert_eq!(seen(&q, None).last_active_ms, Some(20 * DAY_MS));
    }

    use super::*;
    use serde_json::json;

    #[test]
    fn played_days_count_what_the_player_did_and_keep_what_the_feed_no_longer_serves() {
        let today = epoch_day(parse_ts("2026-11-20 12:00:00+00").unwrap());
        let row = |day: &str, cat: &str, role: &str, n: &str| json!({ "bucket": format!("{day} 00:00:00+00"), "category": cat, "role": role, "count": n });
        let rows = vec![
            row("2026-11-18", "struct_attack", "attacker", "3"),
            row("2026-11-17", "struct_attack", "target", "9"),      // attacked: done TO them
            row("2026-11-16", "struct_status", "owner", "1"),       // could be a loss
            row("2026-11-15", "fleet_depart", "fleet_owner", "1"),
            row("2026-11-14", "struct_defense_add", "defender", "0"), // nothing happened
            row("2026-11-13", "struct_block_build_start", "owner", "2"),
        ];
        let old = epoch_day(parse_ts("2026-09-01 00:00:00+00").unwrap());
        let stale = epoch_day(parse_ts("2026-11-10 00:00:00+00").unwrap());
        let d = fold_play_days(&[old, stale], &rows, today);
        let label = |d: i32| chrono::DateTime::from_timestamp_millis(d as i64 * DAY_MS).unwrap().format("%m-%d").to_string();
        assert_eq!(d.iter().map(|x| label(*x)).collect::<Vec<_>>(), ["09-01", "11-13", "11-15", "11-18"], "inside the feed's 30 days the answer replaces what was kept");
    }

    #[test]
    fn activity_is_read_for_humans_who_acted_newest_first_then_when_they_acted_since() {
        let now = 100 * 3_600_000;
        let mut p = HashMap::new();
        p.insert("1-5".into(), PlayerFacts { last_active_ms: Some(1), ..Default::default() });
        p.insert("1-9".into(), PlayerFacts { last_active_ms: Some(1), ..Default::default() });
        p.insert("1-6".into(), PlayerFacts { ..Default::default() }); // never acted
        p.insert("1-7".into(), PlayerFacts { last_active_ms: Some(50 * 3_600_000), activity_ms: 10 * 3_600_000, activity_v: ACTIVITY_V, ..Default::default() });
        p.insert("1-8".into(), PlayerFacts { last_active_ms: Some(5 * 3_600_000), activity_ms: 10 * 3_600_000, activity_v: ACTIVITY_V, ..Default::default() });
        p.insert("1-3".into(), PlayerFacts { last_active_ms: Some(5 * 3_600_000), activity_ms: 10 * 3_600_000, ..Default::default() }); // read before kinds were kept
        p.insert("1-4".into(), PlayerFacts { last_active_ms: Some(1), ..Default::default() }); // a replicant
        assert_eq!(activity_plan(&p, |id| id == "1-4", now), ["1-9", "1-5", "1-3", "1-7"]);
    }

    #[test]
    fn day_kinds_keep_both_sides_of_every_event_and_the_days_the_feed_dropped() {
        let today = epoch_day(parse_ts("2026-11-20 12:00:00+00").unwrap());
        let on = |day: &str| epoch_day(parse_ts(&format!("{day} 00:00:00+00")).unwrap());
        let row = |day: &str, cat: &str, role: &str, n: Value| json!({ "bucket": format!("{day} 00:00:00+00"), "category": cat, "role": role, "count": n });
        let kept: DayKinds = [
            (on("2026-09-01"), BTreeMap::from([("struct_attack/attacker".to_string(), 4)])),
            (on("2026-11-18"), BTreeMap::from([("struct_attack/attacker".to_string(), 99)])), // inside the window: the answer wins
        ]
        .into();
        let rows = vec![
            row("2026-11-18", "struct_attack", "attacker", json!("3")),
            row("2026-11-18", "struct_attack", "target", json!(9)),
            row("2026-11-17", "raid_status", "planet_owner", json!(1)),
            row("2026-11-16", "struct_move", "owner", json!(0)), // nothing happened
        ];
        let d = fold_day_kinds(&kept, &rows, today);
        assert_eq!(d.keys().copied().collect::<Vec<_>>(), [on("2026-09-01"), on("2026-11-17"), on("2026-11-18")]);
        assert_eq!(d[&on("2026-09-01")]["struct_attack/attacker"], 4, "a day the feed no longer serves stays");
        assert_eq!(d[&on("2026-11-18")], BTreeMap::from([("struct_attack/attacker".to_string(), 3), ("struct_attack/target".to_string(), 9)]));
        assert_eq!(fold_day_kinds(&d, &rows, today), d, "reading the same answer again changes nothing");
        // A cache written before this field existed still loads, and says so.
        let old: PlayerFacts = serde_json::from_value(json!({ "guild": "0-1", "play_days": [3], "activity_ms": 5 })).unwrap();
        assert!(old.did.is_empty() && old.activity_v == 0 && old.play_days == [3]);
    }

    #[test]
    fn ledger_totals_count_ore_credits_and_alpha_credits_only() {
        let rows = vec![
            json!({"action": "mined", "denom": "ore", "direction": "credit", "amount_p": 1}),
            json!({"action": "mined", "denom": "ore", "direction": "credit", "amount_p": "1"}),
            json!({"action": "refined", "denom": "ore", "direction": "debit", "amount_p": 1}),
            json!({"action": "refined", "denom": "ualpha", "direction": "credit", "amount_p": 1_000_000}),
            json!({"action": "received", "denom": "ualpha", "direction": "credit", "amount_p": 1_000_000}),
            json!({"action": "seized", "denom": "ore", "direction": "credit", "amount_p": 80}),
        ];
        assert_eq!(ledger_totals(&rows), (2.0, 1.0));
    }

    #[test]
    fn a_ledger_read_keeps_the_first_credit_and_the_days_with_any() {
        let rows = vec![
            json!({"action": "refined", "denom": "ualpha", "direction": "credit", "amount_p": "2000000", "time": "2026-11-18 10:00:00+00"}),
            json!({"action": "refined", "denom": "ualpha", "direction": "credit", "amount_p": 1_000_000, "time": "2026-11-18 09:00:00+00"}),
            json!({"action": "refined", "denom": "ore", "direction": "debit", "amount_p": 3, "time": "2026-11-01 09:00:00+00"}),
            json!({"action": "refined", "denom": "ualpha", "direction": "credit", "amount_p": 1_000_000, "time": "2026-11-02 09:00:00+00"}),
            json!({"action": "mined", "denom": "ore", "direction": "credit", "amount_p": 5}),
        ];
        let f = ledger_facts(&rows);
        assert_eq!((f.mined_g, f.refined_g), (5.0, 4.0), "an untimed row still counts toward the total");
        assert_eq!(f.first_refined_ms, parse_ts("2026-11-02 09:00:00+00"));
        assert_eq!(f.refine_days, vec![epoch_day(parse_ts("2026-11-02 09:00:00+00").unwrap()), epoch_day(parse_ts("2026-11-18 09:00:00+00").unwrap())]);
        assert_eq!((f.first_mined_ms, f.mine_days.len()), (None, 0));
    }

    #[test]
    fn an_old_ledger_read_is_read_again_with_the_humans_first() {
        let now = 100 * 3_600_000;
        let mut p: HashMap<String, PlayerFacts> = HashMap::new();
        p.insert("1-5".into(), PlayerFacts { ledger_ms: now - 1_000, ledger_v: 1, ..Default::default() });
        p.insert("1-6".into(), PlayerFacts { ledger_ms: now - 1_000, ledger_v: LEDGER_V, ..Default::default() });
        assert_eq!(ledger_plan(&p, |_| false, now), vec!["1-5"]);
    }

    #[test]
    fn a_raid_keeps_its_time_and_an_old_cache_still_counts() {
        let mut u = Universe::default();
        u.fold_players(&[json!({"id": "1-1"})]);
        u.fold_fleets(&[json!({"id": "9-1", "owner": "1-1"})]);
        u.raids = vec![("2-2".into(), "9-1".into(), "initiated".into())];
        assert_eq!((u.stats()["1-1"].raids_initiated, u.stats()["1-1"].first_raid_ms), (1.0, None), "the untimed cache until the next read");
        u.set_raids(&[
            json!({"planet_id": "2-2", "time": "2026-11-19 12:00:00+00", "detail_json": {"fleet_id": "9-1", "status": "initiated"}}),
            json!({"planet_id": "2-3", "time": "2026-11-10 12:00:00+00", "detail_json": {"fleet_id": "9-1", "status": "initiated"}}),
            json!({"planet_id": "2-3", "time": "2026-11-10 13:00:00+00", "detail_json": {"fleet_id": "9-1", "status": "initiated"}}),
        ]);
        let s = &u.stats()["1-1"];
        assert_eq!(s.raids_initiated, 3.0);
        assert_eq!(s.first_raid_ms, parse_ts("2026-11-10 12:00:00+00"));
        assert_eq!(s.raid_days.len(), 2, "one entry a day");
        assert!(serde_json::to_value(&u).unwrap().get("raids").is_none(), "the untimed log is never written back");
    }

    #[test]
    fn raids_and_planets_follow_the_servers_definitions() {
        let mut u = Universe::default();
        u.fold_players(&[json!({"id": "1-1", "guild_id": "0-1", "created_at": "2026-10-20 10:00:00+00"}), json!({"id": "1-2", "guild_id": "0-5"})]);
        u.fold_planets(&[json!({"id": "2-1", "owner": "1-1", "status": "complete"}), json!({"id": "2-2", "owner": "1-2", "status": "active"})]);
        u.fold_fleets(&[json!({"id": "9-1", "owner": "1-1"}), json!({"id": "9-2", "owner": "1-2"})]);
        u.set_raids(&[
            json!({"planet_id": "2-2", "detail_json": {"fleet_id": "9-1", "status": "initiated"}}),
            json!({"planet_id": "2-2", "detail": "{\"fleet_id\":\"9-1\",\"status\":\"raidSuccessful\"}"}),
            json!({"planet_id": "2-1", "detail_json": {"fleet_id": "9-2", "status": "initiated"}}),
            json!({"planet_id": "2-1", "detail_json": {"fleet_id": "9-2", "status": "attackerDefeated"}}),
        ]);
        let s = u.stats();
        assert_eq!((s["1-1"].planets, s["1-1"].raids_initiated, s["1-1"].raids_won), (1.0, 1.0, 2.0), "a raid won + a defence won");
        assert_eq!((s["1-2"].planets, s["1-2"].raids_initiated, s["1-2"].raids_won), (0.0, 1.0, 0.0));
        assert_eq!(s["1-1"].mined_g, None, "unread ledgers are unknown, not zero");
        assert_eq!(u.players["1-1"].created_ms, Some(1_792_490_400_000));
    }

    #[test]
    fn last_action_of_zero_or_one_is_never_acted() {
        let mut u = Universe::default();
        u.fold_last_action(&[
            json!({"object_id": "1-1", "val": "3290769", "updated_at": "2026-10-26 10:00:00+00"}),
            json!({"object_id": "1-2", "val": 1, "updated_at": "2026-10-24 20:48:00+00"}),
        ]);
        assert!(u.players["1-1"].last_active_ms.is_some());
        assert_eq!(u.players["1-2"].last_active_ms, None);
    }

    #[test]
    fn ledgers_are_read_newest_first_then_only_when_the_player_acted_since() {
        let now = 100 * 3_600_000;
        let mut p: HashMap<String, PlayerFacts> = HashMap::new();
        p.insert("1-5".into(), PlayerFacts::default());
        p.insert("1-50".into(), PlayerFacts::default());
        p.insert("1-7".into(), PlayerFacts { ledger_v: LEDGER_V, ledger_ms: 10 * 3_600_000, last_active_ms: Some(20 * 3_600_000), ..Default::default() });
        p.insert("1-8".into(), PlayerFacts { ledger_v: LEDGER_V, ledger_ms: 10 * 3_600_000, last_active_ms: Some(5 * 3_600_000), ..Default::default() });
        p.insert("1-9".into(), PlayerFacts { ledger_v: LEDGER_V, ledger_ms: now - 3_600_000, last_active_ms: Some(now), ..Default::default() });
        assert_eq!(ledger_plan(&p, |_| false, now), vec!["1-50", "1-5", "1-7"]);
        assert_eq!(ledger_plan(&p, |id| id == "1-50", now), vec!["1-5", "1-7", "1-50"], "every human before any replicant");
    }

    #[test]
    fn test_accounts_are_known_by_their_names() {
        for n in ["T2610231510", "T261020-1555", "T202711211234", "T2026112101221", "claudetest2", "deploytest01", "blitztest1",
                  "QATester", "RegTester260926", "TutorialTest", "TutorialGuy2", "LogoutQA972", "tester", "Test_7", "DocSbjct2612231251re", "probe202612250912"] {
            assert!(is_test_name(n), "{n}");
        }
        for n in ["Tutorian", "Tutorianly", "Thav", "T2", "Trollymog", "Contestant", "mr_robot", "Aqua", "raider", "Qlyve", "", "Jeffomy", "call5551234567", "x9999999999", "Nova2612", "seed2699231251"] {
            assert!(!is_test_name(n), "{n}");
        }
    }

    #[test]
    fn a_player_granting_another_full_control_is_a_replicant() {
        let rows = vec![
            json!({"permissionId": "1-300@1-194", "value": "33554431"}),
            json!({"permissionId": "1-301@1-301", "value": "33554431"}),
            json!({"permissionId": "1-302@1-194", "value": "15728640"}),
            json!({"permissionId": "1-303@1-194", "value": "16777215"}),
            json!({"permissionId": "2-9@1-194", "value": "33554431"}),
            json!({"permissionId": "1-304@8-1", "value": "33554431"}),
            json!({"permissionId": "garbage", "value": "33554431"}),
        ];
        let r = replicants_from(&rows);
        assert_eq!(r.len(), 1, "{r:?}");
        assert_eq!(r.get("1-300").map(String::as_str), Some("1-194"));
    }

    #[test]
    fn guild_rows_mark_the_same_replicants_as_lcd_records() {
        let rows = vec![
            json!({"id": "1-300@1-194", "object_id": "1-300", "player_id": "1-194", "val": "33554431"}),
            json!({"id": "1-301@1-194", "object_id": "1-301", "player_id": "1-194", "val": 33554431}),
            json!({"id": "1-301@1-301", "object_id": "1-301", "player_id": "1-301", "val": 33554431}),
            json!({"id": "1-302@1-194", "object_id": "1-302", "player_id": "1-194", "val": 15728640}),
            json!({"id": "2-9@1-194", "object_id": "2-9", "player_id": "1-194", "val": 33554431}),
        ];
        let r = replicants_from_rows(&rows);
        assert_eq!(r.len(), 2, "{r:?}");
        assert_eq!(r.get("1-301").map(String::as_str), Some("1-194"));
    }

    #[test]
    fn an_untouched_account_with_a_minted_name_is_a_likely_replicant() {
        let ghost = |name: &str| PlayerFacts { name: name.into(), ..Default::default() };
        // Names read off the live roster, 2026-11-05.
        for n in ["MAGMA-1606", "FLINT-8462", "PEREGRINE-6067", "TRITON-6132", "PENUMBRA-9948", "CASTOR-1969", "CANOPUS-1364", "GRANITE-4185", "KESTREL-4465", "ABYSSAL-5628", "MERLIN-3040", "PLASMA-4689"] {
            assert!(is_likely_replicant(&ghost(n), false), "{n}");
        }
        assert!(!is_likely_replicant(&ghost("Wixby"), false), "a name of their own");
        assert!(!is_likely_replicant(&ghost(""), false), "no name is no evidence");
        assert!(!is_likely_replicant(&ghost("MAGMA-1606"), true), "telemetry means someone was there");
        assert!(!is_likely_replicant(&PlayerFacts { name: "MAGMA-1606".into(), last_active_ms: Some(1), ..Default::default() }, false), "played");
        assert!(!is_likely_replicant(&PlayerFacts { name: "MAGMA-1606".into(), mined_g: Some(5.0), ..Default::default() }, false), "mined");
    }

    #[test]
    fn classify_leaves_granted_replicants_to_the_first_marker() {
        let mut u = Universe::default();
        u.fold_players(&[json!({"id": "1-1", "guild_id": "0-1"}), json!({"id": "1-2", "guild_id": "0-1"}), json!({"id": "1-3", "guild_id": "0-1"})]);
        u.fold_names(&[json!({"id": "1-1", "username": "MAGMA-1606"}), json!({"id": "1-2", "username": "FLINT-8462"}), json!({"id": "1-3", "username": "Wixby"}), json!({"id": "1-9", "username": "TRITON-6132"})]);
        u.replicants.insert("1-2".into(), "1-194".into());
        u.classify(&HashSet::new());
        assert_eq!(u.likely, HashSet::from(["1-1".to_string()]));
        u.classify(&HashSet::from(["1-1".to_string()]));
        assert!(u.likely.is_empty(), "telemetry clears it next round");
    }

    /// `cargo test --bin structs-app live_replicants -- --ignored --nocapture`
    /// Live raid_status rows (saved from the guild API, path in LIVE_RAIDS) through
    /// the real fold, against the real fleet table in the app's cache.
    #[test]
    #[ignore]
    fn live_raid_rows_date_the_first_raid() {
        let rows: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(std::env::var("LIVE_RAIDS").expect("LIVE_RAIDS")).unwrap()).unwrap();
        let mut u: Universe = crate::mcp::cache_store::load(CACHE_NAME).expect("universe cache");
        u.set_raids(&rows);
        let st = u.stats();
        for r in &rows {
            let fleet = r["detail_json"]["fleet_id"].as_str().unwrap();
            let owner = u.fleets.get(fleet).cloned().unwrap_or_default();
            let s = &st[&owner];
            eprintln!("{fleet} → {owner}: status {} at {} → initiated {} first {:?} last {:?} days {:?}", r["detail_json"]["status"], r["time"], s.raids_initiated, s.first_raid_ms, s.last_raid_ms, s.raid_days);
        }
        let initiated = rows.iter().find(|r| r["detail_json"]["status"] == "initiated").unwrap();
        let owner = &u.fleets[initiated["detail_json"]["fleet_id"].as_str().unwrap()];
        assert_eq!(st[owner].first_raid_ms, crate::mcp::onboarding::parse_ts(initiated["time"].as_str().unwrap()));
        assert!(st[owner].first_raid_ms.is_some(), "the live time format parses");
    }

    #[tokio::test]
    #[ignore]
    async fn live_replicants_come_from_the_whole_permission_store() {
        let r = read_replicants().await.expect("permission store");
        let primaries: std::collections::HashSet<&String> = r.values().collect();
        println!("{} replicants under {} primaries", r.len(), primaries.len());
        assert!(r.len() > 1_000 && primaries.len() < r.len() / 10);
        assert!(!primaries.iter().any(|p| r.contains_key(*p)), "no primary is itself a replicant");
    }
}
