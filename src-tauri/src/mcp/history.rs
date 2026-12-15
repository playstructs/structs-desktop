//! The event log: every planet event and ledger movement once, kept for good.
//! Step 1 of `proposals/fold-store.md`; nothing reads it yet but its own
//! coverage counters.
//!
//! Two sides write the same rows under the same key, so nothing is counted
//! twice and arrival order does not matter:
//!
//! * **GRASS**, live: [`on_grass`], from `event_buffer::ingest`.
//! * **The guild API**, for what the stream could not deliver: the time the
//!   app was closed, and any break. [`run`] walks the feed newest-first until
//!   it is behind what the log already holds complete.
//!
//! | rows | key | live | catch-up |
//! |---|---|---|---|
//! | planet events | `(planet_id, seq)` | `structs.planet.*` | `/api/planet-activity/all` |
//! | ledger movements | the indexer's row `id` | `structs.inventory.*` | `/api/ledger/list/all` |
//!
//! **One file per guild server** (`history/<server>.db`). `seq` and the ledger
//! `id` are numbered by each guild's OWN indexer; two guilds' rows in one
//! table would collide. Deleting a file is safe: the next run fills a new one.
//!
//! **Complete window.** `source_cursors` says the log holds every event with
//! `begin_us <= t <= complete_us`. A catch-up sets it; after that each minute
//! of unbroken stream moves `complete_us` up to a minute behind the chain.
//! Anything that could lose a frame (a disconnect, a silence, a slow consumer,
//! our own full queue, an oversized frame that could not be fetched) is a gap:
//! the window stops moving until another catch-up has closed it.
//!
//! **Coverage.** Every row remembers which side delivered it. Twice an hour
//! everything the API has gained since is laid over the log
//! ([`AUDIT_EVERY_MS`]): a row the
//! API has and the stream should have delivered is a `hole`; one the stream
//! delivered and the API lacks is `grass_only`. `seq` has no gaps per planet,
//! so a missing number is a third, independent check, and is refilled from
//! that planet's own feed. Nothing may build on the log while holes turn up.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError};
use std::sync::{Arc, LazyLock, Mutex, RwLock};

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::guild_api::GuildApiClient;
use crate::mcp::telemetry::{tlog, Sev};

const MINUTE_US: i64 = 60_000_000;
/// How far behind the newest chain time the window stays: the rows of the
/// last blocks may still be arriving (oversized ones are fetched first).
const HEAD_LAG_US: i64 = MINUTE_US;
/// A catch-up reads this far past the window's end, to lay both sides over
/// each other at the seam.
const OVERLAP_US: i64 = 5 * MINUTE_US;
/// How far back a brand-new log reaches. Older history is seeded per scope by
/// the folds that need it, never by walking the galaxy.
const FIRST_DEPTH_US: i64 = 24 * 60 * MINUTE_US;
/// Planet sequences are checked for skipped numbers this far back.
const SEQ_CHECK_US: i64 = 7 * 24 * 60 * MINUTE_US;
/// The guild's page maximum (`PaginationLimits::MAX`).
const PAGE: usize = 10_000;
/// A catch-up that needs more pages than this stops, and the log begins where
/// it stopped. At ~68,000 planet events a day (the recorded average) that is
/// about a month offline.
const MAX_PAGES: u32 = 200;
const AUDIT_EVERY_MS: f64 = 30.0 * 60_000.0;
/// Planets whose missing numbers are refilled per audit.
const REFILL_PLANETS: usize = 20;
/// The webview tap drops frames, so behind it the log is filled by polling.
const UNVOUCHED_EVERY_MS: f64 = 10.0 * 60_000.0;
/// After launch, leave the guild to the snapshot and the loops first.
const START_DELAY_S: u64 = 60;
/// Let the indexer settle after a break before reading over it.
const SETTLE_MS: f64 = 5_000.0;
/// Catch-ups behind a flapping stream come no closer together than this.
const RECATCH_MS: f64 = 60_000.0;
const QUEUE_CAP: usize = 20_000;
const BATCH_MAX: usize = 2_000;

/// `src` bits.
const GRASS: i64 = 1;
const API: i64 = 2;
/// An audit read the API over this row's time and it was not there.
const API_LACKS: i64 = 4;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS planet_events (
  planet_id TEXT    NOT NULL,
  seq       INTEGER NOT NULL,
  t_us      INTEGER NOT NULL,
  height    INTEGER,
  category  TEXT    NOT NULL,
  player_id TEXT,
  detail    TEXT    NOT NULL,
  src       INTEGER NOT NULL,
  PRIMARY KEY (planet_id, seq)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_planet_events_t ON planet_events(t_us);
CREATE TABLE IF NOT EXISTS ledger_events (
  id           INTEGER PRIMARY KEY,
  t_us         INTEGER NOT NULL,
  height       INTEGER,
  action       TEXT    NOT NULL,
  direction    TEXT    NOT NULL,
  denom        TEXT    NOT NULL,
  amount_p     TEXT    NOT NULL,
  address      TEXT    NOT NULL,
  owner_id     TEXT,
  counterparty TEXT,
  src          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_events_t ON ledger_events(t_us);
CREATE INDEX IF NOT EXISTS idx_ledger_events_address ON ledger_events(address, t_us);
CREATE TABLE IF NOT EXISTS heard_minutes (minute INTEGER PRIMARY KEY) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS source_cursors (
  source      TEXT PRIMARY KEY,
  begin_us    INTEGER NOT NULL,
  complete_us INTEGER NOT NULL,
  updated_ms  REAL NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS coverage (
  day          TEXT    NOT NULL,
  source       TEXT    NOT NULL,
  live         INTEGER NOT NULL DEFAULT 0,
  api          INTEGER NOT NULL DEFAULT 0,
  both         INTEGER NOT NULL DEFAULT 0,
  holes        INTEGER NOT NULL DEFAULT 0,
  grass_only   INTEGER NOT NULL DEFAULT 0,
  conflicts    INTEGER NOT NULL DEFAULT 0,
  detail_diffs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source)
) WITHOUT ROWID;
PRAGMA user_version = 1;
";

// ── the rows ────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Source {
    Planet,
    Ledger,
}

impl Source {
    const ALL: [Source; 2] = [Source::Planet, Source::Ledger];
    fn name(self) -> &'static str {
        match self {
            Source::Planet => "planet_events",
            Source::Ledger => "ledger_events",
        }
    }
    fn route(self) -> &'static str {
        match self {
            Source::Planet => "/api/planet-activity/all",
            Source::Ledger => "/api/ledger/list/all",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlanetEvent {
    pub planet_id: String,
    pub seq: i64,
    pub t_us: i64,
    pub height: Option<i64>,
    pub category: String,
    pub player_id: Option<String>,
    /// The event's own fields as JSON, without the row's (planet, owner, seq,
    /// height, time), which are columns.
    pub detail: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LedgerEvent {
    pub id: i64,
    pub t_us: i64,
    pub height: Option<i64>,
    pub action: String,
    pub direction: String,
    pub denom: String,
    pub amount_p: String,
    pub address: String,
    pub owner_id: Option<String>,
    pub counterparty: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Row {
    Planet(PlanetEvent),
    Ledger(LedgerEvent),
}

impl Row {
    fn source(&self) -> Source {
        match self {
            Row::Planet(_) => Source::Planet,
            Row::Ledger(_) => Source::Ledger,
        }
    }
    fn t_us(&self) -> i64 {
        match self {
            Row::Planet(e) => e.t_us,
            Row::Ledger(e) => e.t_us,
        }
    }
}

/// Microseconds, from a frame's RFC 3339 time or the API's Postgres text.
pub fn time_us(raw: &str) -> Option<i64> {
    crate::mcp::raid_view::parse_guild_timestamp(raw).map(|d| d.timestamp_micros())
}

/// A field as text, whichever of string or number carries it. `None` when
/// absent, null, empty or the stream's "nobody" words.
fn text(v: &Value, k: &str) -> Option<String> {
    let s = match v.get(k)? {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => return None,
    };
    (!s.is_empty() && s != "noPlayer" && s != "noGuild").then_some(s)
}

fn int(v: &Value, k: &str) -> Option<i64> {
    text(v, k)?.parse().ok()
}

/// A planet event from a GRASS frame: the event's fields with the row's merged in.
fn planet_from_frame(category: &str, d: &Value) -> Option<PlanetEvent> {
    let planet_id = text(d, "planet_id")?;
    let mut own = d.as_object()?.clone();
    for k in ["planet_id", "player_id", "seq", "block_height", "time", "category", "subject"] {
        own.remove(k);
    }
    Some(PlanetEvent {
        seq: int(d, "seq")?,
        t_us: time_us(d.get("time")?.as_str()?)?,
        height: int(d, "block_height"),
        category: category.to_string(),
        player_id: text(d, "player_id"),
        detail: Value::Object(own).to_string(),
        planet_id,
    })
}

/// The same event from an API row (`/planet-activity/*`), whose fields sit in
/// `detail`. Some categories repeat `planet_id` inside; the column has it.
fn planet_from_api(r: &Value) -> Option<PlanetEvent> {
    let planet_id = text(r, "planet_id")?;
    let mut own = match (r.get("detail_json"), r.get("detail")) {
        (Some(Value::Object(o)), _) | (_, Some(Value::Object(o))) => o.clone(),
        (_, Some(Value::String(s))) => serde_json::from_str::<Value>(s).ok()?.as_object()?.clone(),
        _ => return None,
    };
    own.remove("planet_id");
    Some(PlanetEvent {
        seq: int(r, "seq")?,
        t_us: time_us(r.get("time")?.as_str()?)?,
        height: int(r, "block_height"),
        category: text(r, "category")?,
        player_id: None,
        detail: Value::Object(own).to_string(),
        planet_id,
    })
}

/// A ledger row from either side: the frame carries the API row's fields, with
/// `*_exact` twins for the numbers JSON could round, and the owner.
fn ledger_from(v: &Value) -> Option<LedgerEvent> {
    Some(LedgerEvent {
        id: int(v, "id_exact").or_else(|| int(v, "id"))?,
        t_us: time_us(v.get("time")?.as_str()?)?,
        height: int(v, "block_height_exact").or_else(|| int(v, "block_height")),
        action: text(v, "action")?,
        direction: text(v, "direction").unwrap_or_default(),
        denom: text(v, "denom")?,
        amount_p: text(v, "amount_p_exact").or_else(|| text(v, "amount_p"))?,
        address: text(v, "address").unwrap_or_default(),
        owner_id: text(v, "owner_id"),
        counterparty: text(v, "counterparty"),
    })
}

/// The log row a GRASS frame carries, if it carries one.
pub fn row_from_frame(category: &str, subject: &str, detail: &Value) -> Option<Row> {
    if subject.starts_with("structs.planet.") {
        planet_from_frame(category, detail).map(Row::Planet)
    } else if subject.starts_with("structs.inventory.") {
        ledger_from(detail).map(Row::Ledger)
    } else {
        None
    }
}

fn row_from_api(source: Source, r: &Value) -> Option<Row> {
    match source {
        Source::Planet => planet_from_api(r).map(Row::Planet),
        Source::Ledger => ledger_from(r).map(Row::Ledger),
    }
}

// ── the store ───────────────────────────────────────────────────────────

/// What writing one row found.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Put {
    New,
    /// The other side had delivered it; now both have.
    Both,
    Again,
    /// The key was held by a DIFFERENT event: the indexer was rebuilt and
    /// renumbered. The API's row, or the later of two frames, stands.
    Conflict,
}

/// What laying one API page over the log found.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PageStats {
    pub rows: u64,
    pub new: u64,
    pub both: u64,
    pub holes: u64,
    pub grass_only: u64,
    pub conflicts: u64,
    pub detail_diffs: u64,
}

impl PageStats {
    fn add(&mut self, o: PageStats) {
        self.rows += o.rows;
        self.new += o.new;
        self.both += o.both;
        self.holes += o.holes;
        self.grass_only += o.grass_only;
        self.conflicts += o.conflicts;
        self.detail_diffs += o.detail_diffs;
    }
}

/// `[begin_us, complete_us]`: the span of which the log holds every event.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Window {
    pub begin_us: i64,
    pub complete_us: i64,
}

fn open(path: &Path) -> Result<Connection, rusqlite::Error> {
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "busy_timeout", 2000)?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}

/// Two details say the same thing, whatever order their keys were written in.
fn same_detail(a: &str, b: &str) -> bool {
    a == b || matches!((serde_json::from_str::<Value>(a), serde_json::from_str::<Value>(b)), (Ok(x), Ok(y)) if x == y)
}

/// Whether the incoming side replaces a different event under the same key.
fn replaces(side: i64, incoming_us: i64, held_us: i64) -> bool {
    side == API || incoming_us > held_us
}

fn put_planet(c: &Connection, e: &PlanetEvent, side: i64) -> Result<(Put, bool), rusqlite::Error> {
    let held: Option<(i64, String, String, i64)> = c
        .prepare_cached("SELECT t_us, category, detail, src FROM planet_events WHERE planet_id = ?1 AND seq = ?2")?
        .query_row(params![e.planet_id, e.seq], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()?;
    let write = |src: i64| {
        c.prepare_cached(
            "INSERT OR REPLACE INTO planet_events (planet_id, seq, t_us, height, category, player_id, detail, src) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        )?
        .execute(params![e.planet_id, e.seq, e.t_us, e.height, e.category, e.player_id, e.detail, src])
    };
    let Some((t_us, category, detail, src)) = held else {
        write(side)?;
        return Ok((Put::New, false));
    };
    if t_us != e.t_us || category != e.category {
        if replaces(side, e.t_us, t_us) {
            write(side)?;
        }
        return Ok((Put::Conflict, false));
    }
    let differs = !same_detail(&detail, &e.detail);
    // The API reads the row itself, so its fields stand; a frame adds what the
    // galaxy feed leaves out (height, whose planet it was).
    let keep = if side == API && differs { &e.detail } else { &detail };
    let now = (src | side) & !API_LACKS;
    if now != src || (side == API && differs) {
        c.prepare_cached(
            "UPDATE planet_events SET src = ?3, detail = ?4, height = COALESCE(height, ?5), player_id = COALESCE(player_id, ?6) WHERE planet_id = ?1 AND seq = ?2",
        )?
        .execute(params![e.planet_id, e.seq, now, keep, e.height, e.player_id])?;
    }
    Ok((if src & side == 0 { Put::Both } else { Put::Again }, differs))
}

fn put_ledger(c: &Connection, e: &LedgerEvent, side: i64) -> Result<(Put, bool), rusqlite::Error> {
    let held: Option<(i64, String, String, String, i64)> = c
        .prepare_cached("SELECT t_us, action, amount_p, address, src FROM ledger_events WHERE id = ?1")?
        .query_row([e.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
        .optional()?;
    let write = |src: i64| {
        c.prepare_cached(
            "INSERT OR REPLACE INTO ledger_events (id, t_us, height, action, direction, denom, amount_p, address, owner_id, counterparty, src) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
        )?
        .execute(params![e.id, e.t_us, e.height, e.action, e.direction, e.denom, e.amount_p, e.address, e.owner_id, e.counterparty, src])
    };
    let Some((t_us, action, amount_p, address, src)) = held else {
        write(side)?;
        return Ok((Put::New, false));
    };
    if t_us != e.t_us || action != e.action || amount_p != e.amount_p || address != e.address {
        if replaces(side, e.t_us, t_us) {
            write(side)?;
        }
        return Ok((Put::Conflict, false));
    }
    let now = (src | side) & !API_LACKS;
    if now != src {
        c.prepare_cached("UPDATE ledger_events SET src = ?2, height = COALESCE(height, ?3), owner_id = COALESCE(owner_id, ?4) WHERE id = ?1")?
            .execute(params![e.id, now, e.height, e.owner_id])?;
    }
    Ok((if src & side == 0 { Put::Both } else { Put::Again }, false))
}

fn put(c: &Connection, row: &Row, side: i64) -> Result<(Put, bool), rusqlite::Error> {
    match row {
        Row::Planet(e) => put_planet(c, e, side),
        Row::Ledger(e) => put_ledger(c, e, side),
    }
}

fn window(c: &Connection, s: Source) -> Result<Option<Window>, rusqlite::Error> {
    c.prepare_cached("SELECT begin_us, complete_us FROM source_cursors WHERE source = ?1")?
        .query_row([s.name()], |r| Ok(Window { begin_us: r.get(0)?, complete_us: r.get(1)? }))
        .optional()
}

fn set_window(c: &Connection, s: Source, w: Window, now_ms: f64) -> Result<(), rusqlite::Error> {
    c.prepare_cached("INSERT OR REPLACE INTO source_cursors (source, begin_us, complete_us, updated_ms) VALUES (?1,?2,?3,?4)")?
        .execute(params![s.name(), w.begin_us, w.complete_us, now_ms])?;
    Ok(())
}

fn count(c: &Connection, s: Source, live: u64, p: PageStats, now_ms: f64) -> Result<(), rusqlite::Error> {
    if live == 0 && p == (PageStats { rows: p.rows, ..Default::default() }) {
        return Ok(());
    }
    c.prepare_cached(
        "INSERT INTO coverage (day, source, live, api, both, holes, grass_only, conflicts, detail_diffs) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
         ON CONFLICT(day, source) DO UPDATE SET live = live + excluded.live, api = api + excluded.api, both = both + excluded.both,
           holes = holes + excluded.holes, grass_only = grass_only + excluded.grass_only, conflicts = conflicts + excluded.conflicts,
           detail_diffs = detail_diffs + excluded.detail_diffs",
    )?
    .execute(params![
        crate::mcp::rollup::day_of(now_ms as i64),
        s.name(),
        live as i64,
        p.new as i64,
        p.both as i64,
        p.holes as i64,
        p.grass_only as i64,
        p.conflicts as i64,
        p.detail_diffs as i64
    ])?;
    Ok(())
}

/// One live row. Counts as `live` whichever side came first: it is how many
/// events the stream delivered.
fn put_live(c: &Connection, row: &Row, now_ms: f64) -> Result<(), rusqlite::Error> {
    let (p, differs) = put(c, row, GRASS)?;
    let stats = PageStats {
        both: (p == Put::Both) as u64,
        conflicts: (p == Put::Conflict) as u64,
        detail_diffs: differs as u64,
        ..Default::default()
    };
    count(c, row.source(), matches!(p, Put::New | Put::Both) as u64, stats, now_ms)
}

/// One API page over the log. `whole` = the page is the galaxy's feed, so
/// everything strictly between its oldest and newest row should be on it.
fn put_page(c: &Connection, s: Source, rows: &[Row], whole: bool, now_ms: f64) -> Result<PageStats, rusqlite::Error> {
    let held = window(c, s)?;
    let mut st = PageStats { rows: rows.len() as u64, ..Default::default() };
    for row in rows {
        let (p, differs) = put(c, row, API)?;
        st.detail_diffs += differs as u64;
        match p {
            Put::New => {
                st.new += 1;
                if held.is_some_and(|w| (w.begin_us..=w.complete_us).contains(&row.t_us())) {
                    st.holes += 1;
                }
            }
            Put::Both => st.both += 1,
            Put::Conflict => st.conflicts += 1,
            Put::Again => {}
        }
    }
    if let (true, Some(old), Some(new)) = (whole, rows.iter().map(Row::t_us).min(), rows.iter().map(Row::t_us).max()) {
        st.grass_only = c
            .prepare_cached(&format!("UPDATE {} SET src = src | {API_LACKS} WHERE t_us > ?1 AND t_us < ?2 AND src = {GRASS}", s.name()))?
            .execute(params![old, new])? as u64;
    }
    count(c, s, 0, st, now_ms)?;
    Ok(st)
}

/// Planets whose `seq` skips a number since `from_us`, and how many are missing.
fn seq_gaps(c: &Connection, from_us: i64) -> Result<Vec<(String, i64)>, rusqlite::Error> {
    let mut st = c.prepare_cached(
        "SELECT planet_id, MAX(seq) - MIN(seq) + 1 - COUNT(*) AS miss FROM planet_events WHERE t_us >= ?1 GROUP BY planet_id HAVING miss > 0 ORDER BY miss DESC",
    )?;
    let rows = st.query_map([from_us], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

// ── the window, pure ────────────────────────────────────────────────────

/// Rows per page for a walk reaching back `span_us`: a short break is one
/// small page, a night is the guild's largest. The busier feed averages 2,800
/// rows an hour.
fn page_rows(span_us: i64) -> usize {
    ((span_us / (60 * MINUTE_US) + 1) * 5_000).min(PAGE as i64) as usize
}

/// How far back a catch-up has to read.
fn target_us(held: Option<Window>, now_us: i64) -> i64 {
    match held {
        Some(w) => w.complete_us - OVERLAP_US,
        None => now_us - FIRST_DEPTH_US,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum End {
    /// Read past the target: the new span joins what was held.
    Reached,
    /// The feed ended first: there is nothing older.
    Feed,
    /// Too many pages: the log begins where the walk stopped.
    Capped,
}

fn walk_end(target: i64, oldest_us: Option<i64>, first_len: usize, len: usize, page: u32) -> Option<End> {
    if oldest_us.is_some_and(|t| t < target) {
        Some(End::Reached)
    } else if !crate::mcp::guild_api::page_walk_continues(first_len, len) {
        Some(End::Feed)
    } else if page >= MAX_PAGES {
        Some(End::Capped)
    } else {
        None
    }
}

/// The window after a walk that read from `newest_us` down to `oldest_us`.
fn window_after(held: Option<Window>, end: End, target: i64, oldest_us: i64, newest_us: i64) -> Window {
    let held_end = held.map_or(i64::MIN, |w| w.complete_us);
    let begin_us = match (held, end) {
        (Some(w), End::Reached | End::Feed) => w.begin_us,
        (None, End::Reached) => target,
        (None, End::Feed) => oldest_us.min(target),
        // The page's last block may be cut: complete from the one after it.
        (_, End::Capped) => oldest_us + 1,
    };
    Window { begin_us, complete_us: (newest_us - HEAD_LAG_US).max(held_end).max(begin_us) }
}

// ── the writer ──────────────────────────────────────────────────────────

type Reply<T> = tokio::sync::oneshot::Sender<Result<T, String>>;

enum Job {
    Live(Row),
    /// A minute of stream; `complete_us` when the stream vouches for it.
    Heard { minute: i64, complete_us: Option<i64> },
    Page { source: Source, rows: Vec<Row>, whole: bool, reply: Reply<PageStats> },
    Window { source: Source, reply: Reply<Option<Window>> },
    CaughtUp { source: Source, window: Window, reply: Reply<()> },
    Gaps { reply: Reply<Vec<(String, i64)>> },
}

struct Msg {
    server: Arc<str>,
    job: Job,
}

static WRITER: LazyLock<Option<SyncSender<Msg>>> = LazyLock::new(|| {
    let (tx, rx) = std::sync::mpsc::sync_channel::<Msg>(QUEUE_CAP);
    std::thread::Builder::new().name("history-writer".into()).spawn(move || writer_loop(rx)).ok()?;
    Some(tx)
});

fn file_of(server: &str) -> Option<PathBuf> {
    crate::mcp::config_store::config_path("history").map(|d| d.join(format!("{}.db", slug(server))))
}

/// A guild API base as a file name: `https://crew.oh.energy/api` → `crew.oh.energy-api`.
fn slug(server: &str) -> String {
    let bare = server.split_once("://").map_or(server, |(_, r)| r).trim_end_matches('/');
    bare.chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' { c.to_ascii_lowercase() } else { '-' }).collect()
}

/// Run a batch in one transaction. Answers are held until it commits.
fn apply(c: &Connection, jobs: Vec<Job>, now_ms: f64) -> Result<(), rusqlite::Error> {
    let mut answers: Vec<Box<dyn FnOnce()>> = Vec::new();
    c.execute_batch("BEGIN IMMEDIATE")?;
    let done = (|| -> Result<(), rusqlite::Error> {
        for job in jobs {
            match job {
                Job::Live(row) => put_live(c, &row, now_ms)?,
                Job::Heard { minute, complete_us } => {
                    c.prepare_cached("INSERT OR IGNORE INTO heard_minutes (minute) VALUES (?1)")?.execute([minute])?;
                    for s in Source::ALL {
                        if let (Some(to), Some(w)) = (complete_us, window(c, s)?) {
                            if to > w.complete_us {
                                set_window(c, s, Window { complete_us: to, ..w }, now_ms)?;
                            }
                        }
                    }
                }
                Job::Page { source, rows, whole, reply } => {
                    let st = put_page(c, source, &rows, whole, now_ms)?;
                    answers.push(Box::new(move || drop(reply.send(Ok(st)))));
                }
                Job::Window { source, reply } => {
                    let w = window(c, source)?;
                    answers.push(Box::new(move || drop(reply.send(Ok(w)))));
                }
                Job::CaughtUp { source, window: w, reply } => {
                    set_window(c, source, w, now_ms)?;
                    answers.push(Box::new(move || drop(reply.send(Ok(())))));
                }
                Job::Gaps { reply } => {
                    let from = window(c, Source::Planet)?.map_or(i64::MAX, |w| w.begin_us.max(w.complete_us - SEQ_CHECK_US));
                    let g = seq_gaps(c, from)?;
                    answers.push(Box::new(move || drop(reply.send(Ok(g)))));
                }
            }
        }
        Ok(())
    })();
    match done.and_then(|()| c.execute_batch("COMMIT")) {
        Ok(()) => {
            answers.into_iter().for_each(|f| f());
            Ok(())
        }
        Err(e) => {
            let _ = c.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

fn writer_loop(rx: Receiver<Msg>) {
    let mut held: Option<(Arc<str>, Connection)> = None;
    let mut next: Option<Msg> = None;
    let mut last_error = String::new();
    while let Some(first) = next.take().or_else(|| rx.recv().ok()) {
        let server = first.server.clone();
        let mut jobs = vec![first.job];
        while jobs.len() < BATCH_MAX {
            match rx.try_recv() {
                Ok(m) if m.server == server => jobs.push(m.job),
                Ok(m) => {
                    next = Some(m);
                    break;
                }
                Err(_) => break,
            }
        }
        let quiet = jobs.iter().all(|j| matches!(j, Job::Live(_)));
        let done = (|| -> Result<(), String> {
            if held.as_ref().is_none_or(|(s, _)| *s != server) {
                let path = file_of(&server).ok_or("no config directory")?;
                held = Some((server.clone(), open(&path).map_err(|e| format!("open {}: {e}", path.display()))?));
            }
            let Some((_, c)) = held.as_ref() else { return Err("not open".into()) };
            apply(c, jobs, now_millis()).map_err(|e| e.to_string())?;
            if !quiet {
                publish(&server, c);
            }
            Ok(())
        })();
        match done {
            Ok(()) => last_error.clear(),
            Err(e) => {
                // Those rows are lost to the log: a catch-up has to bring them.
                held = None;
                note_gap();
                if e != last_error {
                    tlog("history", Sev::Warn, format!("event log write failed: {e}"));
                    last_error = e;
                }
            }
        }
    }
}

fn send(server: Arc<str>, job: Job) {
    // Tests drive the store directly and never touch the live app's files.
    if cfg!(test) {
        return;
    }
    let sent = WRITER.as_ref().map(|tx| tx.try_send(Msg { server, job }));
    if !matches!(sent, Some(Ok(()))) {
        DROPPED.fetch_add(1, Ordering::Relaxed);
        note_gap();
    }
}

/// Put a question to the writer and wait for its answer. A full queue is
/// waited out (a page is 10,000 rows), off the async threads.
async fn ask<T: Send + 'static>(server: &Arc<str>, job: impl FnOnce(Reply<T>) -> Job) -> Result<T, String> {
    let (reply, answer) = tokio::sync::oneshot::channel();
    let mut msg = Msg { server: server.clone(), job: job(reply) };
    let tx = WRITER.as_ref().ok_or("the event log's writer did not start")?;
    loop {
        match tx.try_send(msg) {
            Ok(()) => break,
            Err(TrySendError::Full(back)) => {
                msg = back;
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
            Err(TrySendError::Disconnected(_)) => return Err("the event log's writer stopped".into()),
        }
    }
    answer.await.map_err(|_| "the event log could not write that page".to_string())?
}

// ── live ────────────────────────────────────────────────────────────────

/// The guild server whose stream is connected: whose numbering frames carry.
static SERVER: RwLock<Option<Arc<str>>> = RwLock::new(None);
static DROPPED: AtomicU64 = AtomicU64::new(0);
/// When a frame may last have been lost on OUR side of the stream.
static GAP_MS: AtomicU64 = AtomicU64::new(0);
static LAST_MINUTE: AtomicI64 = AtomicI64::new(0);
/// Per server, when the last catch-up that closed every gap STARTED.
static CAUGHT_UP: LazyLock<Mutex<HashMap<Arc<str>, f64>>> = LazyLock::new(Default::default);

pub fn set_server(base: &str) {
    let mut g = SERVER.write().unwrap_or_else(|e| e.into_inner());
    if g.as_deref() != Some(base) {
        *g = Some(base.into());
    }
}

fn server() -> Option<Arc<str>> {
    SERVER.read().unwrap_or_else(|e| e.into_inner()).clone()
}

/// A frame may have been lost. The next catch-up closes it.
pub fn note_gap() {
    GAP_MS.store(now_millis() as u64, Ordering::Relaxed);
}

/// When anything could last have been lost, on either side of the stream.
fn gap_ms() -> f64 {
    GAP_MS.load(Ordering::Relaxed).max(crate::mcp::grass_native::last_break_ms()) as f64
}

/// Pure: does the stream still vouch for everything since the last catch-up?
fn vouched(native: bool, caught_up_ms: Option<f64>, gap_ms: f64) -> bool {
    native && caught_up_ms.is_some_and(|at| at > gap_ms)
}

/// One GRASS frame, from `event_buffer::ingest`. Never blocks: a full queue
/// drops the row and marks a gap.
pub fn on_grass(category: &str, subject: &str, detail: &Value) {
    if category == "block" {
        let Some(beat) = detail.get("updated_at").and_then(Value::as_str).and_then(time_us) else { return };
        let minute = beat / MINUTE_US;
        if LAST_MINUTE.swap(minute, Ordering::Relaxed) == minute {
            return;
        }
        let Some(server) = server() else { return };
        let at = CAUGHT_UP.lock().unwrap_or_else(|e| e.into_inner()).get(&server).copied();
        let ok = vouched(crate::mcp::grass_native::authoritative(), at, gap_ms());
        send(server, Job::Heard { minute, complete_us: ok.then_some(beat - HEAD_LAG_US) });
    } else if let (Some(row), Some(server)) = (row_from_frame(category, subject, detail), server()) {
        send(server, Job::Live(row));
    }
}

// ── catch-up and audit ──────────────────────────────────────────────────

/// One API page as log rows, and how many rows the server sent. A row that
/// cannot be read fails the page: skipping it would leave a hole the window
/// calls complete.
async fn fetch(g: &GuildApiClient, s: Source, path: &str, limit: usize) -> Result<Vec<Row>, String> {
    let (items, _, _) = g.list_page_with_meta(path, limit).await?;
    items
        .iter()
        .map(|r| row_from_api(s, r).ok_or_else(|| format!("{path}: a row could not be read: {}", r.to_string().chars().take(200).collect::<String>())))
        .collect()
}

/// One walk of a source's feed, newest first, laid over the log.
struct Walk {
    stats: PageStats,
    pages: u32,
    end: End,
    oldest_us: i64,
    newest_us: i64,
}

/// Read one source newest-first until it is behind `target`. Pages in order:
/// the feed grows at its head, so a row can be read twice, not missed.
async fn walk(g: &GuildApiClient, server: &Arc<str>, s: Source, target: i64) -> Result<Walk, String> {
    let limit = page_rows((now_millis() * 1000.0) as i64 - target);
    let mut stats = PageStats::default();
    let (mut first_len, mut newest, mut oldest) = (None, None::<i64>, None::<i64>);
    for page in 1.. {
        let rows = fetch(g, s, &format!("{}/page/{page}", s.route()), limit).await?;
        let len = rows.len();
        newest = newest.max(rows.iter().map(Row::t_us).max());
        oldest = rows.iter().map(Row::t_us).chain(oldest).min();
        stats.add(ask(server, |reply| Job::Page { source: s, rows, whole: true, reply }).await?);
        if let Some(end) = walk_end(target, oldest, *first_len.get_or_insert(len), len, page) {
            let (Some(oldest_us), Some(newest_us)) = (oldest, newest) else { return Err(format!("{} is empty", s.route())) };
            return Ok(Walk { stats, pages: page, end, oldest_us, newest_us });
        }
    }
    unreachable!("walk_end stops at MAX_PAGES")
}

/// Read one source back to what the log already holds, and join the two.
async fn catch_up(g: &GuildApiClient, server: &Arc<str>, s: Source) -> Result<(PageStats, u32), String> {
    let held = ask(server, |reply| Job::Window { source: s, reply }).await?;
    let target = target_us(held, (now_millis() * 1000.0) as i64);
    let w = walk(g, server, s, target).await?;
    let window = window_after(held, w.end, target, w.oldest_us, w.newest_us);
    ask(server, |reply| Job::CaughtUp { source: s, window, reply }).await?;
    Ok((w.stats, w.pages))
}

/// Lay everything the API has since `since_ms` (the last time it was read)
/// over the log, then refill numbers planets skip.
async fn audit(g: &GuildApiClient, server: &Arc<str>, since_ms: f64) -> Result<(PageStats, u32, i64), String> {
    let mut total = PageStats::default();
    let mut pages = 0;
    for s in Source::ALL {
        let w = walk(g, server, s, (since_ms * 1000.0) as i64 - OVERLAP_US).await?;
        total.add(w.stats);
        pages += w.pages;
    }
    let gaps = ask(server, |reply| Job::Gaps { reply }).await?;
    for (planet, _) in gaps.iter().take(REFILL_PLANETS) {
        let rows = fetch(g, Source::Planet, &format!("/api/planet-activity/planet/{planet}/page/1"), PAGE).await?;
        total.add(ask(server, |reply| Job::Page { source: Source::Planet, rows, whole: false, reply }).await?);
    }
    Ok((total, pages, gaps.iter().map(|(_, n)| n).sum()))
}

fn report(what: &str, st: PageStats, pages: u32, missing_seq: i64, ms: f64) {
    let bad = st.holes + st.grass_only + st.conflicts + missing_seq as u64;
    let sev = if bad > 0 { Sev::Notice } else { Sev::Info };
    crate::mcp::telemetry::tlog_kv(
        "history",
        sev,
        what.to_string(),
        json!({
            "pages": pages, "rows": st.rows, "new": st.new, "both": st.both, "holes": st.holes, "grass_only": st.grass_only,
            "conflicts": st.conflicts, "detail_diffs": st.detail_diffs, "missing_seq": missing_seq, "ms": ms.round(),
        }),
    );
}

/// Keep the log complete: a catch-up at launch and after every gap, an audit
/// twice an hour.
pub fn init() {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if cfg!(test) || STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async {
        tokio::time::sleep(std::time::Duration::from_secs(START_DELAY_S)).await;
        run().await
    });
}

async fn run() {
    let backoff = crate::mcp::loop_util::Backoff::new(60_000.0, 30.0 * 60_000.0);
    let mut last_audit: HashMap<Arc<str>, f64> = HashMap::new();
    let mut slow_drops = crate::mcp::grass_native::slow_consumer_drops();
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        let drops = crate::mcp::grass_native::slow_consumer_drops();
        if drops != slow_drops {
            slow_drops = drops;
            note_gap();
        }
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        let base = client.guild.base_url();
        let native = crate::mcp::grass_native::authoritative();
        if crate::mcp::grass_native::source() == crate::mcp::grass_native::GrassSource::Webview {
            // No connection of ours names the server behind the webview's tap.
            set_server(&base);
        } else if !native {
            // Reading now would leave everything until the stream is back.
            continue;
        }
        let Some(server) = server().filter(|s| **s == *base) else { continue };
        if !backoff.ready(&server) {
            continue;
        }
        // Frozen to this server: a guild switch must not mix two numberings.
        let g = GuildApiClient::new(Arc::new(RwLock::new(base)));
        let now = now_millis();
        let at = CAUGHT_UP.lock().unwrap_or_else(|e| e.into_inner()).get(&server).copied();
        let due = match at {
            None => true,
            Some(t) if native => !vouched(native, at, gap_ms()) && now - gap_ms() > SETTLE_MS && now - t > RECATCH_MS,
            Some(t) => now - t > UNVOUCHED_EVERY_MS,
        };
        let outcome = if due {
            let mut total = PageStats::default();
            let mut pages = 0;
            let mut res = Ok(());
            for s in Source::ALL {
                match catch_up(&g, &server, s).await {
                    Ok((st, n)) => {
                        total.add(st);
                        pages += n;
                    }
                    Err(e) => {
                        res = Err(e);
                        break;
                    }
                }
            }
            if res.is_ok() {
                CAUGHT_UP.lock().unwrap_or_else(|e| e.into_inner()).insert(server.clone(), now);
                last_audit.insert(server.clone(), now);
                report("caught up", total, pages, 0, now_millis() - now);
            }
            res
        } else if let Some(since) = last_audit.get(&server).copied().filter(|t| now - t > AUDIT_EVERY_MS) {
            audit(&g, &server, since).await.map(|(st, pages, missing)| {
                last_audit.insert(server.clone(), now);
                report("audit", st, pages, missing, now_millis() - now);
                MISSING_SEQ.store(missing, Ordering::Relaxed);
            })
        } else {
            continue;
        };
        match outcome {
            Ok(()) => backoff.clear(&server),
            Err(e) => {
                backoff.fail(&server);
                tlog("history", Sev::Notice, format!("event log not brought up to date: {e}"));
            }
        }
    }
}

// ── status ──────────────────────────────────────────────────────────────

/// Numbers missing from planets' sequences at the last audit, before refill.
static MISSING_SEQ: AtomicI64 = AtomicI64::new(0);
static STATUS: Mutex<Value> = Mutex::new(Value::Null);

/// The last seven days' coverage and the windows, as the writer last saw them.
fn read_status(c: &Connection, now_ms: f64) -> Result<Value, rusqlite::Error> {
    let since = crate::mcp::rollup::day_of(now_ms as i64 - 6 * crate::mcp::rollup::DAY_MS);
    let mut out = json!({});
    for s in Source::ALL {
        let w = window(c, s)?;
        let cov = c
            .prepare_cached(
                "SELECT COALESCE(SUM(live),0), COALESCE(SUM(api),0), COALESCE(SUM(both),0), COALESCE(SUM(holes),0), COALESCE(SUM(grass_only),0), COALESCE(SUM(conflicts),0), COALESCE(SUM(detail_diffs),0) FROM coverage WHERE source = ?1 AND day >= ?2",
            )?
            .query_row(params![s.name(), since], |r| {
                Ok(json!({
                    "live": r.get::<_, i64>(0)?, "api": r.get::<_, i64>(1)?, "both": r.get::<_, i64>(2)?, "holes": r.get::<_, i64>(3)?,
                    "grass_only": r.get::<_, i64>(4)?, "conflicts": r.get::<_, i64>(5)?, "detail_diffs": r.get::<_, i64>(6)?,
                }))
            })?;
        out[s.name()] = json!({
            "complete_from_ms": w.map(|w| w.begin_us / 1000),
            "complete_to_ms": w.map(|w| w.complete_us / 1000),
            "last_7_days": cov,
        });
    }
    Ok(out)
}

fn publish(server: &str, c: &Connection) {
    if let Ok(mut v) = read_status(c, now_millis()) {
        v["server"] = json!(server);
        *STATUS.lock().unwrap_or_else(|e| e.into_inner()) = v;
    }
}

/// For `structs_system status`.
pub fn status_json() -> Value {
    let mut v = STATUS.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if !v.is_object() {
        v = json!({});
    }
    let server = server();
    let at = server.as_ref().and_then(|s| CAUGHT_UP.lock().unwrap_or_else(|e| e.into_inner()).get(s).copied());
    v["bytes"] = json!(server.as_deref().and_then(file_of).and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()));
    v["caught_up_age_s"] = json!(at.map(|t| ((now_millis() - t) / 1000.0).round()));
    v["live_vouched"] = json!(vouched(crate::mcp::grass_native::authoritative(), at, gap_ms()));
    v["missing_seq"] = json!(MISSING_SEQ.load(Ordering::Relaxed));
    v["dropped"] = json!(DROPPED.load(Ordering::Relaxed));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c
    }

    // Recorded 2026-12-15 from the stream and from the API, one event each way.
    fn raid_frame() -> Value {
        json!({"block_height":4259603,"fleet_id":"9-407","planet_id":"2-59430","player_id":"1-5723","seized_ore":"5","seq":53,"status":"raidSuccessful","time":"2026-12-14T15:12:00.992+00:00"})
    }
    fn raid_row() -> Value {
        json!({"category":"raid_status","detail":"{\"status\": \"raidSuccessful\", \"fleet_id\": \"9-407\", \"planet_id\": \"2-59430\", \"seized_ore\": \"5\"}","planet_id":"2-59430","seq":53,"time":"2026-12-14 15:12:00.992+00"})
    }
    fn sent_frame() -> Value {
        json!({"action":"sent","address":"structs1rwf","amount":1,"amount_p":1000000,"amount_p_exact":"1000000","block_height":4317564,"block_height_exact":"4317564","counterparty":"structs1fg3","denom":"ualpha","direction":"debit","id":3003080,"id_exact":"3003080","owner_id":null,"player_id":"noPlayer","time":"2026-12-15T15:33:45.960063+00:00"})
    }
    fn sent_row() -> Value {
        json!({"action":"sent","address":"structs1rwf","amount":"1","amount_p":"1000000","block_height":"4317564","counterparty":"structs1fg3","denom":"ualpha","direction":"debit","id":"3003080","time":"2026-12-15 15:33:45.960063+00"})
    }
    fn frame(category: &str, v: &Value) -> Row {
        let subject = if v.get("seq").is_some() { "structs.planet.2-1.1-1" } else { "structs.inventory.ualpha.0-1.1-1.a" };
        row_from_frame(category, subject, v).unwrap()
    }
    fn ev(planet: &str, seq: i64, t_us: i64) -> Row {
        Row::Planet(PlanetEvent { planet_id: planet.into(), seq, t_us, height: None, category: "struct_status".into(), player_id: None, detail: "{}".into() })
    }
    fn n(c: &Connection, sql: &str) -> i64 {
        c.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn a_frame_and_an_api_row_of_one_event_are_one_row() {
        for (category, f, r, s) in [("raid_status", raid_frame(), raid_row(), Source::Planet), ("sent", sent_frame(), sent_row(), Source::Ledger)] {
            for api_first in [false, true] {
                let c = db();
                let api = row_from_api(s, &r).unwrap();
                if api_first {
                    put_page(&c, s, &[api.clone()], true, 0.0).unwrap();
                    put_live(&c, &frame(category, &f), 0.0).unwrap();
                } else {
                    put_live(&c, &frame(category, &f), 0.0).unwrap();
                    assert_eq!(put_page(&c, s, &[api.clone()], true, 0.0).unwrap().both, 1);
                }
                let t = s.name();
                assert_eq!(n(&c, &format!("SELECT COUNT(*) FROM {t}")), 1);
                assert_eq!(n(&c, &format!("SELECT src FROM {t}")), GRASS | API);
                assert!(n(&c, &format!("SELECT height FROM {t}")) > 4_000_000, "the frame's height survives either order");
                assert_eq!(n(&c, "SELECT SUM(both) FROM coverage"), 1);
                assert_eq!(n(&c, "SELECT SUM(conflicts + detail_diffs + holes) FROM coverage"), 0, "the two sides say the same thing");
                // Either side again changes nothing.
                assert_eq!(put_page(&c, s, &[api], true, 0.0).unwrap(), PageStats { rows: 1, ..Default::default() });
            }
        }
    }

    #[test]
    fn the_owner_only_a_frame_knows_is_kept() {
        let c = db();
        put_page(&c, Source::Planet, &[row_from_api(Source::Planet, &raid_row()).unwrap()], true, 0.0).unwrap();
        put_live(&c, &frame("raid_status", &raid_frame()), 0.0).unwrap();
        let who: String = c.query_row("SELECT player_id FROM planet_events", [], |r| r.get(0)).unwrap();
        assert_eq!(who, "1-5723");
    }

    #[test]
    fn frames_that_are_not_events_are_left_alone() {
        let grid = json!({"attribute_type":"ore","object_id":"2-1","value":4,"updated_at":"2026-12-15T15:33:45+00:00"});
        assert!(row_from_frame("ore", "structs.grid.planet.2-1.1-1", &grid).is_none());
        assert!(row_from_frame("guild_meta", "structs.guild.0-1", &json!({})).is_none());
        assert!(row_from_frame("struct_status", "structs.planet.2-1.1-1", &json!({"planet_id":"2-1"})).is_none(), "no key, no row");
    }

    #[test]
    fn an_api_row_inside_the_complete_window_that_the_stream_never_gave_is_a_hole() {
        let c = db();
        set_window(&c, Source::Planet, Window { begin_us: 100, complete_us: 200 }, 0.0).unwrap();
        put_live(&c, &ev("2-1", 1, 150), 0.0).unwrap();
        let st = put_page(&c, Source::Planet, &[ev("2-1", 3, 250), ev("2-1", 2, 160), ev("2-1", 1, 150), ev("2-1", 0, 50)], true, 0.0).unwrap();
        assert_eq!((st.new, st.both, st.holes), (3, 1, 1), "only t=160 was vouched for and missing");
    }

    #[test]
    fn a_row_the_api_does_not_have_is_counted_once_and_only_inside_the_page() {
        let c = db();
        for (seq, t) in [(1, 100), (2, 150), (3, 200)] {
            put_live(&c, &ev("2-9", seq, t), 0.0).unwrap();
        }
        let page = [ev("2-1", 2, 200), ev("2-1", 1, 100)];
        assert_eq!(put_page(&c, Source::Planet, &page, true, 0.0).unwrap().grass_only, 1, "edge times may continue on the next page");
        assert_eq!(put_page(&c, Source::Planet, &page, true, 0.0).unwrap().grass_only, 0);
        assert_eq!(put_page(&c, Source::Planet, &[ev("2-9", 2, 150)], true, 0.0).unwrap().both, 1, "the API was only late");
        assert_eq!(n(&c, "SELECT src FROM planet_events WHERE planet_id='2-9' AND seq=2"), GRASS | API);
        let c = db();
        put_live(&c, &ev("2-9", 2, 150), 0.0).unwrap();
        assert_eq!(put_page(&c, Source::Planet, &page, false, 0.0).unwrap().grass_only, 0, "one planet's feed says nothing of another's");
    }

    #[test]
    fn a_renumbered_indexer_replaces_the_old_event() {
        let c = db();
        put_live(&c, &ev("2-1", 1, 100), 0.0).unwrap();
        put_live(&c, &ev("2-1", 1, 50), 0.0).unwrap();
        assert_eq!(n(&c, "SELECT t_us FROM planet_events"), 100, "an older frame does not displace a later one");
        assert_eq!(put_page(&c, Source::Planet, &[ev("2-1", 1, 70)], true, 0.0).unwrap().conflicts, 1);
        assert_eq!((n(&c, "SELECT t_us FROM planet_events"), n(&c, "SELECT src FROM planet_events")), (70, API), "the API's row stands");
    }

    #[test]
    fn a_skipped_number_is_found_per_planet() {
        let c = db();
        for (p, seq) in [("2-1", 5), ("2-1", 6), ("2-1", 9), ("2-2", 1), ("2-2", 2)] {
            put_live(&c, &ev(p, seq, 100 + seq), 0.0).unwrap();
        }
        assert_eq!(seq_gaps(&c, 0).unwrap(), vec![("2-1".to_string(), 2)]);
        assert!(seq_gaps(&c, 108).unwrap().is_empty());
    }

    #[test]
    fn a_walk_stops_where_the_log_is_already_complete() {
        let held = Some(Window { begin_us: 0, complete_us: 10 * OVERLAP_US });
        let target = target_us(held, 99 * OVERLAP_US);
        assert_eq!(target, 9 * OVERLAP_US);
        assert_eq!(walk_end(target, Some(target), 10, 10, 1), None, "rows at the target itself may continue on the next page");
        assert_eq!(walk_end(target, Some(target - 1), 10, 10, 1), Some(End::Reached));
        assert_eq!(walk_end(target, Some(target + 5), 10, 4, 3), Some(End::Feed));
        assert_eq!(walk_end(target, Some(target + 5), 10, 10, MAX_PAGES), Some(End::Capped));
        assert_eq!(walk_end(target, None, 0, 0, 1), Some(End::Feed));
        assert_eq!(target_us(None, FIRST_DEPTH_US + 7), 7);
        assert_eq!((page_rows(OVERLAP_US), page_rows(FIRST_DEPTH_US)), (5_000, PAGE));
    }

    #[test]
    fn the_window_joins_grows_and_never_shrinks_at_its_end() {
        let (m, held) = (MINUTE_US, Some(Window { begin_us: 5, complete_us: 100 * MINUTE_US }));
        assert_eq!(window_after(held, End::Reached, 0, 1, 200 * m), Window { begin_us: 5, complete_us: 199 * m });
        assert_eq!(window_after(held, End::Reached, 0, 1, 50 * m).complete_us, 100 * m, "a quiet galaxy takes nothing back");
        assert_eq!(window_after(None, End::Reached, 30 * m, 20 * m, 200 * m), Window { begin_us: 30 * m, complete_us: 199 * m });
        // Away too long: what lies between is missing, so the log begins later.
        assert_eq!(window_after(held, End::Capped, 0, 150 * m, 200 * m).begin_us, 150 * m + 1);
    }

    #[test]
    fn only_an_unbroken_native_stream_moves_the_window() {
        assert!(vouched(true, Some(10.0), 5.0));
        assert!(!vouched(true, Some(10.0), 11.0), "a break after the catch-up began");
        assert!(!vouched(true, None, 0.0));
        assert!(!vouched(false, Some(10.0), 5.0), "the webview tap drops frames");
        let c = db();
        let heard = |complete_us| apply(&c, vec![Job::Heard { minute: 1, complete_us }], 0.0).unwrap();
        heard(Some(500));
        assert_eq!(window(&c, Source::Planet).unwrap(), None, "no catch-up yet: nothing to extend");
        set_window(&c, Source::Planet, Window { begin_us: 1, complete_us: 100 }, 0.0).unwrap();
        heard(None);
        assert_eq!(window(&c, Source::Planet).unwrap().unwrap().complete_us, 100);
        heard(Some(500));
        heard(Some(400));
        assert_eq!(window(&c, Source::Planet).unwrap().unwrap(), Window { begin_us: 1, complete_us: 500 });
        assert_eq!(n(&c, "SELECT COUNT(*) FROM heard_minutes"), 1);
    }

    #[test]
    fn a_batch_answers_after_it_is_written_and_the_status_reads_back() {
        let c = db();
        let (tx, mut rx) = tokio::sync::oneshot::channel();
        let rows = vec![ev("2-1", 1, 100)];
        apply(&c, vec![Job::Live(ev("2-1", 2, 120)), Job::Page { source: Source::Planet, rows, whole: true, reply: tx }], 1.0e12).unwrap();
        assert_eq!(rx.try_recv().unwrap().unwrap().new, 1);
        let s = read_status(&c, 1.0e12).unwrap();
        assert_eq!(s["planet_events"]["last_7_days"]["live"], 1);
        assert_eq!(s["planet_events"]["last_7_days"]["api"], 1);
        assert!(s["planet_events"]["complete_to_ms"].is_null());
    }

    #[test]
    fn each_guild_server_has_its_own_file() {
        assert_eq!(slug("https://crew.oh.energy/api"), "crew.oh.energy-api");
        assert_ne!(slug("https://shell.crab.la/api"), slug("https://beta.playstructs.com/api"));
    }

    /// A guild that serves `rows` (newest first) and, like an older server,
    /// clamps every page to 50. `hidden` is left off the galaxy feed only: the
    /// row a tie in `time, seq` can drop between two pages.
    async fn fake_guild(rows: Arc<Mutex<Vec<Value>>>, hidden: (&'static str, i64)) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/api", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let rows = rows.clone();
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 8192];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let path = req.split_whitespace().nth(1).unwrap_or("").split('?').next().unwrap_or("").to_string();
                    let page: usize = path.rsplit('/').next().and_then(|p| p.parse().ok()).unwrap_or(1);
                    let mut all = rows.lock().unwrap().clone();
                    all.sort_by_key(|r| std::cmp::Reverse((r["time"].as_str().unwrap().to_string(), r["id"].as_str().map(|s| s.to_string()))));
                    let is_ledger = path.contains("/ledger/");
                    let planet = path.split("/planet/").nth(1).and_then(|p| p.split('/').next()).map(String::from);
                    let data: Vec<Value> = all
                        .into_iter()
                        .filter(|r| r.get("id").is_some() == is_ledger)
                        .filter(|r| match &planet {
                            Some(p) => r["planet_id"] == json!(p),
                            None => is_ledger || (&r["planet_id"], &r["seq"]) != (&json!(hidden.0), &json!(hidden.1)),
                        })
                        .skip((page - 1) * 50)
                        .take(50)
                        .collect();
                    let body = json!({"success": true, "errors": [], "data": data}).to_string();
                    let _ = sock
                        .write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).as_bytes())
                        .await;
                });
            }
        });
        base
    }

    fn api_time(t_us: i64) -> String {
        chrono::DateTime::from_timestamp_micros(t_us).unwrap().format("%Y-%m-%d %H:%M:%S%.6f+00").to_string()
    }
    fn api_planet(i: i64, t_us: i64) -> Value {
        json!({"category":"struct_health","detail":format!("{{\"health\": {i}}}"),"planet_id":format!("2-{}", i % 5),"seq":i / 5,"time":api_time(t_us)})
    }
    fn api_ledger(i: i64, t_us: i64) -> Value {
        json!({"action":"mined","address":"structs1a","amount_p":"1","block_height":"7","denom":"ore","direction":"credit","id":i.to_string(),"time":api_time(t_us)})
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_guild_server_fills_the_log_and_an_audit_finds_what_the_stream_missed() {
        let start = (now_millis() * 1000.0) as i64 - 300 * MINUTE_US;
        let at = |i: i64| start + i * MINUTE_US;
        let rows = Arc::new(Mutex::new((0..230).flat_map(|i| [api_planet(i, at(i)), api_ledger(i, at(i))]).collect::<Vec<_>>()));
        let base = fake_guild(rows.clone(), ("2-3", 20)).await;
        let g = GuildApiClient::new(Arc::new(RwLock::new(base.clone())));
        let server: Arc<str> = base.as_str().into();

        let (st, pages) = catch_up(&g, &server, Source::Planet).await.unwrap();
        assert_eq!((st.new, pages), (229, 5), "every page in turn; the feed lost one row");
        assert_eq!(catch_up(&g, &server, Source::Ledger).await.unwrap().0.new, 230);
        let w = ask(&server, |reply| Job::Window { source: Source::Planet, reply }).await.unwrap().unwrap();
        assert_eq!(w.complete_us, at(228), "a minute short of the newest row");

        // Twenty more: the stream delivers all but one, and says it heard every minute.
        let newer: Vec<Value> = (230..250).map(|i| api_planet(i, at(i))).collect();
        rows.lock().unwrap().extend(newer.clone());
        let mut batch: Vec<Job> = newer.iter().filter(|r| r["seq"] != json!(47) || r["planet_id"] != json!("2-1")).map(|r| Job::Live(row_from_api(Source::Planet, r).unwrap())).collect();
        assert_eq!(batch.len(), 19);
        batch.push(Job::Heard { minute: 1, complete_us: Some(at(249)) });
        for job in batch {
            WRITER.as_ref().unwrap().send(Msg { server: server.clone(), job }).unwrap();
        }
        let (st, _, missing) = audit(&g, &server, at(240) as f64 / 1000.0).await.unwrap();
        assert_eq!((st.holes, missing), (2, 1), "the missed frame, then the row its planet's numbers showed was gone");
        assert_eq!((st.both, st.grass_only, st.conflicts), (19, 0, 0));
        let (st, _, missing) = audit(&g, &server, at(240) as f64 / 1000.0).await.unwrap();
        assert_eq!((st.new, st.holes, missing), (0, 0, 0), "nothing left to find");

        // A short break later, one small page joins the log again.
        rows.lock().unwrap().push(api_planet(250, at(250)));
        let (st, pages) = catch_up(&g, &server, Source::Planet).await.unwrap();
        assert_eq!((st.new, st.holes, pages), (1, 0, 1));
        let s = read_status(&open(&file_of(&server).unwrap()).unwrap(), now_millis()).unwrap();
        assert_eq!(s["planet_events"]["last_7_days"]["live"], 19);
    }

    /// The app's own record through the store. Read-only on the source:
    /// `STRUCTS_STATE_DB=…/state.db cargo test replay_recorded -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn replay_recorded_frames() {
        let src = Connection::open_with_flags(std::env::var("STRUCTS_STATE_DB").unwrap(), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let path = std::env::temp_dir().join(format!("history-replay-{}.db", std::process::id()));
        let c = open(&path).unwrap();
        let from: f64 = std::env::var("FROM_MS").ok().and_then(|s| s.parse().ok()).unwrap_or(0.0);
        let mut st = src.prepare("SELECT category, subject, detail FROM grass_events WHERE ts_ms >= ?1 ORDER BY id").unwrap();
        let t0 = std::time::Instant::now();
        let (mut frames, mut unread, mut jobs) = (0u64, HashMap::<String, u64>::new(), Vec::new());
        let mut rows = st.query([from]).unwrap();
        while let Some(r) = rows.next().unwrap() {
            frames += 1;
            let (cat, sub, det): (String, Option<String>, Option<String>) = (r.get(0).unwrap(), r.get(1).unwrap(), r.get(2).unwrap());
            let sub = sub.unwrap_or_default();
            let det = det.and_then(|d| serde_json::from_str::<Value>(&d).ok()).unwrap_or(Value::Null);
            match row_from_frame(&cat, &sub, &det) {
                Some(row) => jobs.push(Job::Live(row)),
                None if sub.starts_with("structs.planet.") || sub.starts_with("structs.inventory.") => *unread.entry(cat).or_default() += 1,
                None => {}
            }
            if jobs.len() == BATCH_MAX {
                apply(&c, std::mem::take(&mut jobs), 0.0).unwrap();
            }
        }
        apply(&c, jobs, 0.0).unwrap();
        c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
        let gaps = seq_gaps(&c, 0).unwrap();
        println!(
            "{frames} frames in {:?}: planet {} ledger {}, conflicts {}, unread {unread:?}, {} planets skip {} numbers, {} MB",
            t0.elapsed(),
            n(&c, "SELECT COUNT(*) FROM planet_events"),
            n(&c, "SELECT COUNT(*) FROM ledger_events"),
            n(&c, "SELECT COALESCE(SUM(conflicts),0) FROM coverage"),
            gaps.len(),
            gaps.iter().map(|g| g.1).sum::<i64>(),
            std::fs::metadata(&path).unwrap().len() / 1_048_576
        );
        for ext in ["db", "db-wal", "db-shm"] {
            let _ = std::fs::remove_file(path.with_extension(ext));
        }
    }
}
