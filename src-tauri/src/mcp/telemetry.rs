//! Persistent operational telemetry: a single SQLite database (`state.db`,
//! WAL) holding structured events, loop liveness rows, a transaction-attempt
//! ledger, and proof-of-work solve history. JSON configs remain the source of
//! *intent*; this DB is the system's memory of *what happened* — it powers the
//! watchdog, the adaptive controllers, and the `structs_system` MCP tool.
//!
//! Writes never block gameplay: producers `try_send` onto a bounded channel
//! consumed by one dedicated writer thread that batches inserts per
//! transaction. If the DB can't be opened, everything degrades to the
//! pre-existing eprintln-only behavior (persistence is best-effort, matching
//! `config_store::save_config`).

use rusqlite::Connection;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::config_store;

// ── Severity ──

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Sev {
    Debug,
    Info,
    Notice,
    Warn,
    Error,
}

impl Sev {
    pub fn as_str(self) -> &'static str {
        match self {
            Sev::Debug => "debug",
            Sev::Info => "info",
            Sev::Notice => "notice",
            Sev::Warn => "warn",
            Sev::Error => "error",
        }
    }

    /// Parse a severity name (for MCP filter params); unknown → None.
    pub fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "debug" => Some(Sev::Debug),
            "info" => Some(Sev::Info),
            "notice" => Some(Sev::Notice),
            "warn" | "warning" => Some(Sev::Warn),
            "error" => Some(Sev::Error),
            _ => None,
        }
    }
}

// ── Rows / messages ──

struct EventRow {
    ts_ms: f64,
    component: &'static str,
    severity: &'static str,
    message: String,
    kv: Option<String>,
}

pub struct TxAttemptRow {
    pub ts_ms: f64,
    pub context: String,
    pub action: String,
    pub player_id: Option<String>,
    pub attempt: u32,
    pub outcome: &'static str,
    pub tx_hash: Option<String>,
    pub code: Option<i64>,
    pub raw_error: Option<String>,
    pub translated: Option<String>,
    pub duration_ms: f64,
}

pub struct PowSolveRow {
    pub ts_ms: f64,
    pub object_id: String,
    pub task_type: String,
    pub engine: &'static str,
    pub difficulty: u64,
    /// The work range of a build or raid; 0 for a daily step, which has none.
    pub difficulty_target: u64,
    pub duration_ms: f64,
    pub iterations: Option<u64>,
    pub hashrate: Option<f64>,
    pub struct_type: Option<String>,
    /// The planet the proof's work sits on, and whose it is, read from the
    /// snapshot when the proof landed (`None` = the snapshot did not know).
    /// The heartbeat bins proofs by scope with these.
    pub planet_id: Option<String>,
    pub owner_id: Option<String>,
}

enum Msg {
    Event(EventRow),
    LoopStart {
        run_id: i64,
        loop_name: &'static str,
        started_ms: f64,
    },
    LoopFinish {
        run_id: i64,
        finished_ms: f64,
        players: u32,
        actions: u32,
        errors: u32,
        notes: Option<String>,
    },
    TxAttempt(TxAttemptRow),
    PowSolve(PowSolveRow),
    TxBuild(TxBuildRow),
    Grass(GrassRow),
    Ui(UiRow),
    /// r24 D2: one rule's decision; `keep` writes the row (counts always go
    /// to the rollup with it).
    Decision(DecisionRow),
}

/// A transaction at BUILD time — logged before the signer sees it.
pub struct TxBuildRow {
    pub ts_ms: f64,
    pub context: String,
    pub action: String,
    pub player_id: Option<String>,
    pub attempt: u32,
    pub priority: &'static str,
    pub payload: Option<String>,
}

pub struct GrassRow {
    pub ts_ms: f64,
    pub category: String,
    pub subject: Option<String>,
    pub detail: Option<String>,
    /// Whose frame it is ([`grass_owner`]), indexed with the category and
    /// time so a scoped chart never scans the whole galaxy's record.
    pub owner_id: Option<String>,
}

#[derive(serde::Deserialize)]
pub struct UiRow {
    pub ts_ms: f64,
    pub window: String,
    pub page: Option<String>,
    pub kind: String,
    pub label: Option<String>,
    pub target: Option<String>,
}

// ── Writer plumbing ──

/// Bounded queue between producers and the writer thread. 8192 messages
/// absorbs a full 182-player scan burst; overflow is dropped (counted).
const QUEUE_CAP: usize = 8192;
/// Max messages folded into one SQLite transaction.
const BATCH_MAX: usize = 256;
/// Retention sweep cadence: whichever comes first.
const RETENTION_EVERY_INSERTS: u64 = 10_000;
const RETENTION_EVERY_MS: f64 = 30.0 * 60_000.0;
/// ONE retention window for every table: seven days. Uniform on purpose — a
/// support bundle is only useful if all of its streams cover the same period,
/// and per-table windows (events 7d / tx 14d / pow 30d) made "what was
/// happening at 03:00 on Tuesday" answerable for some streams and not others.
const RETENTION_DAYS: f64 = 7.0;
const RETENTION_MS: f64 = RETENTION_DAYS * 86_400_000.0;
/// Row caps are a runaway SAFETY NET, not the primary bound — time is. The old
/// 200k events cap was the effective limit instead: at fleet scale it held only
/// ~1.5 days, so the 7-day promise was quietly not being kept. These are set
/// well above seven days of observed volume.
const EVENTS_MAX_ROWS: u64 = 2_000_000;
const GRASS_MAX_ROWS: u64 = 1_000_000;
const UI_MAX_ROWS: u64 = 500_000;
/// PoW solves are the highest-volume stream (670k rows / 46 MB observed before
/// the futile-mining fix); time retention alone let it dominate the DB.
const POW_MAX_ROWS: u64 = 500_000;
/// r24 D2: decisions are deduplicated per rule and subject (one row per ten
/// minutes while nothing changes), so this is a safety net only.
const DECISIONS_MAX_ROWS: u64 = 500_000;

static WRITER: LazyLock<Option<SyncSender<Msg>>> = LazyLock::new(init_writer);
/// Messages dropped because the queue was full (or the writer died) —
/// surfaced by `structs_system status` so backpressure is never silent.
static DROPPED: AtomicU64 = AtomicU64::new(0);
/// Client-side run_id disambiguator (see `next_run_id`).
static RUN_SEQ: AtomicU32 = AtomicU32::new(0);

pub fn dropped_count() -> u64 {
    DROPPED.load(Ordering::Relaxed)
}

pub fn db_path() -> Option<std::path::PathBuf> {
    config_store::config_path("state.db")
}

fn init_writer() -> Option<SyncSender<Msg>> {
    let path = db_path()?;
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let (tx, rx) = std::sync::mpsc::sync_channel::<Msg>(QUEUE_CAP);
    std::thread::Builder::new()
        .name("telemetry-writer".into())
        .spawn(move || writer_loop(path, rx))
        .ok()?;
    Some(tx)
}

fn send(msg: Msg) {
    // A `cargo test` process must never write into the LIVE app's telemetry:
    // it shares the same state.db path, and on 2026-09-06 a capacity test's
    // 90 "test pressure" adjustments landed in the running app's feed as
    // real warnings. Tests exercise the callers; the writer stays quiet.
    if cfg!(test) {
        return;
    }
    match WRITER.as_ref() {
        Some(tx) => match tx.try_send(msg) {
            Ok(()) => {}
            Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => {
                DROPPED.fetch_add(1, Ordering::Relaxed);
            }
        },
        None => {
            DROPPED.fetch_add(1, Ordering::Relaxed);
        }
    }
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS events (
  id        INTEGER PRIMARY KEY,
  ts_ms     REAL    NOT NULL,
  component TEXT    NOT NULL,
  severity  TEXT    NOT NULL,
  message   TEXT    NOT NULL,
  kv        TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts      ON events(ts_ms);
CREATE INDEX IF NOT EXISTS idx_events_comp_ts ON events(component, ts_ms);

CREATE TABLE IF NOT EXISTS loop_runs (
  run_id          INTEGER PRIMARY KEY,
  loop_name       TEXT NOT NULL,
  started_ms      REAL NOT NULL,
  finished_ms     REAL,
  players_scanned INTEGER NOT NULL DEFAULT 0,
  actions_fired   INTEGER NOT NULL DEFAULT 0,
  errors          INTEGER NOT NULL DEFAULT 0,
  notes           TEXT
);
CREATE INDEX IF NOT EXISTS idx_loop_runs_name ON loop_runs(loop_name, started_ms);

CREATE TABLE IF NOT EXISTS tx_attempts (
  id          INTEGER PRIMARY KEY,
  ts_ms       REAL NOT NULL,
  context     TEXT NOT NULL,
  action      TEXT NOT NULL,
  player_id   TEXT,
  attempt     INTEGER NOT NULL DEFAULT 1,
  outcome     TEXT NOT NULL,
  tx_hash     TEXT,
  code        INTEGER,
  raw_error   TEXT,
  translated  TEXT,
  duration_ms REAL
);
CREATE INDEX IF NOT EXISTS idx_tx_ts  ON tx_attempts(ts_ms);
CREATE INDEX IF NOT EXISTS idx_tx_player ON tx_attempts(player_id, id);
CREATE INDEX IF NOT EXISTS idx_tx_ctx ON tx_attempts(context, ts_ms);
CREATE INDEX IF NOT EXISTS idx_tx_accepted_hash ON tx_attempts(tx_hash COLLATE NOCASE) WHERE outcome='success';
CREATE INDEX IF NOT EXISTS idx_tx_settlement_hash ON tx_attempts(tx_hash COLLATE NOCASE) WHERE outcome='settle_failed';

CREATE TABLE IF NOT EXISTS pow_solves (
  id                INTEGER PRIMARY KEY,
  ts_ms             REAL NOT NULL,
  object_id         TEXT NOT NULL,
  task_type         TEXT NOT NULL,
  engine            TEXT NOT NULL,
  difficulty        INTEGER NOT NULL,
  difficulty_target INTEGER NOT NULL,
  duration_ms       REAL NOT NULL,
  iterations        INTEGER,
  hashrate          REAL,
  struct_type       TEXT,
  planet_id         TEXT,
  owner_id          TEXT
);
CREATE INDEX IF NOT EXISTS idx_pow_ts ON pow_solves(ts_ms);

-- Every transaction the client BUILDS, written before it is handed to the
-- signer. tx_attempts only ever recorded OUTCOMES, so a tx that was built and
-- then vanished (app killed mid-flight, façade never answered, queue dropped
-- it) left no trace at all — precisely the case worth investigating.
-- `payload` is the game message; it carries no keys or credentials.
CREATE TABLE IF NOT EXISTS tx_builds (
  id         INTEGER PRIMARY KEY,
  ts_ms      REAL NOT NULL,
  context    TEXT NOT NULL,
  action     TEXT NOT NULL,
  player_id  TEXT,
  attempt    INTEGER NOT NULL DEFAULT 1,
  priority   TEXT,
  payload    TEXT
);
CREATE INDEX IF NOT EXISTS idx_tx_builds_ts ON tx_builds(ts_ms);

-- Every GRASS message, block heartbeats included. The in-memory ring is 2000
-- entries (minutes at fleet scale) and drops `block`; this is the durable copy.
CREATE TABLE IF NOT EXISTS grass_events (
  id        INTEGER PRIMARY KEY,
  ts_ms     REAL NOT NULL,
  category  TEXT NOT NULL,
  subject   TEXT,
  detail    TEXT,
  owner_id  TEXT
);
CREATE INDEX IF NOT EXISTS idx_grass_ts  ON grass_events(ts_ms);
CREATE INDEX IF NOT EXISTS idx_grass_cat ON grass_events(category, ts_ms);

-- UI interactions: which control, in which window, on which page. Labels and
-- identities only — never field VALUES, so this can never capture what someone
-- typed (addresses, amounts, names).
-- r24 D2: what each doctrine rule decided (Fired · Held · Overruled), with
-- the rule id the Doctrine room counts by. Seven days, like every stream;
-- the counts also go to the daily rollup (owner 'doctrine') for longer windows.
CREATE TABLE IF NOT EXISTS decisions (
  id        INTEGER PRIMARY KEY,
  ts_ms     REAL NOT NULL,
  loop_name TEXT NOT NULL,
  rule      TEXT NOT NULL,
  outcome   TEXT NOT NULL,
  subject   TEXT,
  words     TEXT
);
CREATE INDEX IF NOT EXISTS idx_decisions_ts ON decisions(ts_ms);
CREATE INDEX IF NOT EXISTS idx_decisions_rule ON decisions(rule, ts_ms);

CREATE TABLE IF NOT EXISTS ui_events (
  id       INTEGER PRIMARY KEY,
  ts_ms    REAL NOT NULL,
  window   TEXT NOT NULL,
  page     TEXT,
  kind     TEXT NOT NULL,
  label    TEXT,
  target   TEXT
);
CREATE INDEX IF NOT EXISTS idx_ui_ts ON ui_events(ts_ms);
";

fn open_writer_conn(path: &std::path::Path) -> Result<Connection, rusqlite::Error> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "busy_timeout", 2000)?;
    conn.execute_batch(SCHEMA)?;
    migrate(&conn)?;
    crate::mcp::rollup::ensure_schema(&conn)?;
    Ok(conn)
}

/// Schema version (0 = fresh; 1 = the first layout; 2 = owner columns).
const SCHEMA_VERSION: i64 = 2;

/// Bring an older `state.db` up to [`SCHEMA_VERSION`]. Additive only: a
/// column is added when it is missing (a fresh file already has it from
/// [`SCHEMA`]), and the indexes that need it are created after.
///
/// Rows written before version 2 carry no `owner_id`; they are not rewritten
/// here (a million-row UPDATE on the writer thread would back up every
/// producer). [`backfill_grass_owners`] fills them in small slices off this
/// thread, and they age out of the seven-day record anyway.
pub(crate) fn migrate(conn: &Connection) -> Result<(), rusqlite::Error> {
    let has = |table: &str, col: &str| -> Result<bool, rusqlite::Error> {
        let mut st = conn.prepare(&format!("SELECT 1 FROM pragma_table_info('{table}') WHERE name = ?1"))?;
        st.exists([col])
    };
    for (table, col) in [("grass_events", "owner_id"), ("pow_solves", "planet_id"), ("pow_solves", "owner_id")] {
        if !has(table, col)? {
            conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col} TEXT"))?;
        }
    }
    // §4 risk 5: a scoped chart asks for one category, one owner, one span.
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_grass_cat_owner ON grass_events(category, owner_id, ts_ms);
         CREATE INDEX IF NOT EXISTS idx_pow_task_owner ON pow_solves(task_type, owner_id, ts_ms);",
    )?;
    let ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if ver < SCHEMA_VERSION {
        conn.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    }
    Ok(())
}

/// Fill `owner_id` on up to `max` older grass rows that have none (newest
/// first), on a connection of the caller's. Returns how many it set; 0 means
/// the record is done. Rows with no owner at all (a block, a module
/// account) get the empty string so they are not visited again.
pub(crate) fn backfill_grass_owners(conn: &Connection, max: usize) -> Result<usize, rusqlite::Error> {
    let n = conn.execute(
        "UPDATE grass_events SET owner_id = COALESCE(
             NULLIF(NULLIF(json_extract(detail, '$.owner_id'), ''), 'noPlayer'),
             NULLIF(NULLIF(json_extract(detail, '$.player_id'), ''), 'noPlayer'),
             NULLIF(json_extract(detail, '$.attackerPlayerId'), ''),
             '')
         WHERE id IN (SELECT id FROM grass_events WHERE owner_id IS NULL ORDER BY id DESC LIMIT ?1)",
        [max as i64],
    )?;
    Ok(n)
}

fn writer_loop(path: std::path::PathBuf, rx: Receiver<Msg>) {
    let conn = match open_writer_conn(&path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[Structs Telemetry] cannot open {}: {e} — persistence disabled", path.display());
            // Drain forever so senders see a live channel and try_send stays cheap.
            for _ in rx {
                DROPPED.fetch_add(1, Ordering::Relaxed);
            }
            return;
        }
    };
    let mut inserts_since_sweep: u64 = 0;
    let mut last_sweep_ms = now_millis();

    while let Ok(first) = rx.recv() {
        let mut batch = vec![first];
        while batch.len() < BATCH_MAX {
            match rx.try_recv() {
                Ok(m) => batch.push(m),
                Err(_) => break,
            }
        }
        let n = batch.len() as u64;
        if let Err(e) = apply_batch(&conn, batch) {
            eprintln!("[Structs Telemetry] write failed: {e}");
        }
        inserts_since_sweep += n;

        let now = now_millis();
        if inserts_since_sweep >= RETENTION_EVERY_INSERTS || now - last_sweep_ms >= RETENTION_EVERY_MS {
            if let Err(e) = sweep_retention(&conn, now) {
                eprintln!("[Structs Telemetry] retention sweep failed: {e}");
            }
            inserts_since_sweep = 0;
            last_sweep_ms = now;
        }
    }
}

fn insert_event(conn: &Connection, e: &EventRow) -> Result<usize, rusqlite::Error> {
    conn.execute(
        "INSERT INTO events (ts_ms, component, severity, message, kv) VALUES (?1,?2,?3,?4,?5)",
        rusqlite::params![e.ts_ms, e.component, e.severity, e.message, e.kv],
    )
}

fn apply_batch(conn: &Connection, batch: Vec<Msg>) -> Result<(), rusqlite::Error> {
    conn.execute_batch("BEGIN")?;
    let res = (|| -> Result<(), rusqlite::Error> {
        for msg in batch {
            match msg {
                Msg::Event(e) => {
                    insert_event(conn, &e)?;
                }
                Msg::LoopStart { run_id, loop_name, started_ms } => {
                    conn.execute(
                        "INSERT OR IGNORE INTO loop_runs (run_id, loop_name, started_ms) VALUES (?1,?2,?3)",
                        rusqlite::params![run_id, loop_name, started_ms],
                    )?;
                }
                Msg::LoopFinish { run_id, finished_ms, players, actions, errors, notes } => {
                    conn.execute(
                        "UPDATE loop_runs SET finished_ms=?2, players_scanned=?3, actions_fired=?4, errors=?5, notes=?6 WHERE run_id=?1",
                        rusqlite::params![run_id, finished_ms, players, actions, errors, notes],
                    )?;
                }
                Msg::TxAttempt(t) => {
                    conn.execute(
                        "INSERT INTO tx_attempts (ts_ms, context, action, player_id, attempt, outcome, tx_hash, code, raw_error, translated, duration_ms)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)",
                        rusqlite::params![
                            t.ts_ms, t.context, t.action, t.player_id, t.attempt, t.outcome,
                            t.tx_hash, t.code, t.raw_error, t.translated, t.duration_ms
                        ],
                    )?;
                }
                Msg::TxBuild(b) => {
                    conn.execute(
                        "INSERT INTO tx_builds (ts_ms, context, action, player_id, attempt, priority, payload)
                         VALUES (?1,?2,?3,?4,?5,?6,?7)",
                        rusqlite::params![
                            b.ts_ms, b.context, b.action, b.player_id, b.attempt, b.priority, b.payload
                        ],
                    )?;
                }
                Msg::Grass(g) => {
                    conn.execute(
                        "INSERT INTO grass_events (ts_ms, category, subject, detail, owner_id) VALUES (?1,?2,?3,?4,?5)",
                        rusqlite::params![g.ts_ms, g.category, g.subject, g.detail, g.owner_id.as_deref().unwrap_or("")],
                    )?;
                }
                Msg::Decision(d) => {
                    insert_decision(conn, &d)?;
                }
                Msg::Ui(u) => {
                    conn.execute(
                        "INSERT INTO ui_events (ts_ms, window, page, kind, label, target)
                         VALUES (?1,?2,?3,?4,?5,?6)",
                        rusqlite::params![u.ts_ms, u.window, u.page, u.kind, u.label, u.target],
                    )?;
                }
                Msg::PowSolve(p) => {
                    conn.execute(
                        "INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type, planet_id, owner_id)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
                        rusqlite::params![
                            p.ts_ms, p.object_id, p.task_type, p.engine, p.difficulty as i64,
                            p.difficulty_target as i64, p.duration_ms,
                            p.iterations.map(|v| v as i64), p.hashrate, p.struct_type,
                            p.planet_id, p.owner_id
                        ],
                    )?;
                }
            }
        }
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

/// Tables the seven-day sweep never touches: the daily rollup keeps its own
/// year ([`crate::mcp::rollup::prune`]). They are named here so the rule is
/// written down where the sweep is, and a test holds it.
pub(crate) const RETENTION_EXEMPT: &[&str] = &["daily_rollup", "pair_rollup", "rollup_slots"];

pub(crate) fn sweep_retention(conn: &Connection, now: f64) -> Result<(), rusqlite::Error> {
    let cutoff = now - RETENTION_MS;
    // Time is the real bound; every stream gets the same window (the rollup
    // tables in RETENTION_EXEMPT are not streams and are not listed).
    for (table, ts_col) in [
        ("events", "ts_ms"),
        ("loop_runs", "started_ms"),
        ("tx_attempts", "ts_ms"),
        ("tx_builds", "ts_ms"),
        ("pow_solves", "ts_ms"),
        ("grass_events", "ts_ms"),
        ("ui_events", "ts_ms"),
    ] {
        conn.execute(&format!("DELETE FROM {table} WHERE {ts_col} < ?1"), [cutoff])?;
    }
    // Runaway safety nets, oldest first.
    for (table, cap) in [
        ("events", EVENTS_MAX_ROWS),
        ("grass_events", GRASS_MAX_ROWS),
        ("ui_events", UI_MAX_ROWS),
        ("pow_solves", POW_MAX_ROWS),
    ] {
        conn.execute(
            &format!(
                "DELETE FROM {table} WHERE id IN (
                   SELECT id FROM {table} ORDER BY id DESC LIMIT -1 OFFSET ?1
                 )"
            ),
            [cap as i64],
        )?;
    }
    // r24 D2: the decision log keeps the same seven days. Tolerant: an older
    // database (or a test's) may not have the table yet.
    let _ = conn.execute("DELETE FROM decisions WHERE ts_ms < ?1", [cutoff]);
    let _ = conn.execute(
        "DELETE FROM decisions WHERE id IN (SELECT id FROM decisions ORDER BY id DESC LIMIT -1 OFFSET ?1)",
        [DECISIONS_MAX_ROWS as i64],
    );
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)");
    Ok(())
}

// ── Log facade ──

/// Console prefix for a component — keeps stderr output byte-identical to the
/// historical hand-written prefixes so existing grep habits keep working.
fn prefix(component: &str) -> String {
    match component {
        "auto_build" => "[Auto-Build]".into(),
        "auto_defend" => "[Auto-Defend]".into(),
        "auto_harvest" => "[Auto-Harvest]".into(),
        "auto_infuse" => "[Auto-Infuse]".into(),
        "auto_response" => "[Auto-Response]".into(),
        "auto_raid" => "[Auto-Raid]".into(),
        "auto" => "[Structs Auto]".into(),
        "tx" => "[Structs TX]".into(),
        "vplayer" => "[Structs VPlayer]".into(),
        "conn" => "[Structs Conn]".into(),
        "sync" => "[Structs Sync]".into(),
        "hasher" => "[Structs Hasher]".into(),
        "mcp" => "[Structs MCP]".into(),
        other => format!("[Structs {other}]"),
    }
}

/// Log to stderr (existing behavior) AND the persistent events table.
/// Sync, non-blocking, callable from any thread.
pub fn tlog(component: &'static str, sev: Sev, msg: impl AsRef<str>) {
    let msg = msg.as_ref();
    // A loop that logs is alive — feed the watchdog's progress stamp so long
    // scans are never mistaken for wedged ones.
    if let Some(name) = crate::mcp::watchdog::loop_name_of(component) {
        crate::mcp::watchdog::note_loop_progress(name);
        if matches!(sev, Sev::Warn | Sev::Error) {
            crate::mcp::watchdog::note_loop_warning(name, msg);
        }
    }
    eprintln!("{} {}", prefix(component), msg);
    send(Msg::Event(EventRow {
        ts_ms: now_millis(),
        component,
        severity: sev.as_str(),
        message: msg.to_string(),
        kv: None,
    }));
}

/// `tlog` with structured fields persisted as a JSON object in `events.kv`.
pub fn tlog_kv(component: &'static str, sev: Sev, msg: impl AsRef<str>, kv: Value) {
    let msg = msg.as_ref();
    if let Some(name) = crate::mcp::watchdog::loop_name_of(component) {
        crate::mcp::watchdog::note_loop_progress(name);
    }
    eprintln!("{} {} {}", prefix(component), msg, kv);
    send(Msg::Event(EventRow {
        ts_ms: now_millis(),
        component,
        severity: sev.as_str(),
        message: msg.to_string(),
        kv: Some(kv.to_string()),
    }));
}

/// `tlog` that also lands on the attributed feed (and Team Ops' copy of it)
/// so the player sees it. Warn is a notice line, Error an important one.
/// The component names the actor (`feed::actor_of_source`): a loop is its
/// ORDER, a part of the machine the record's voice.
pub fn tlog_feed(app: &tauri::AppHandle, component: &'static str, sev: Sev, msg: impl AsRef<str>) {
    let _ = app;
    let m = msg.as_ref().to_string();
    tlog(component, sev, &m);
    let feed_sev = match sev {
        Sev::Error => crate::mcp::feed::Severity::Important,
        Sev::Warn => crate::mcp::feed::Severity::Notice,
        _ => crate::mcp::feed::Severity::Info,
    };
    crate::mcp::feed::from_source(feed_sev, component, &m, None);
}

// ── 1A · the machine's verdict, kept (Health's Verdict lane) ──

/// The `events` component the verdict is recorded under.
pub const STATUS_COMPONENT: &str = "status";

/// One verdict row: written once a minute and on every change of verdict by
/// `status::start` (`message` = `Degraded · relay 2 · 11 of 12 OK`, `kv` =
/// `{verdict, words, ok, of, sick:[{key, state, since_ms}]}`).
#[derive(Debug, Clone, PartialEq)]
pub struct StatusRow {
    pub ts_ms: f64,
    pub severity: Sev,
    pub message: String,
    pub kv: Value,
}

impl StatusRow {
    fn event(&self) -> EventRow {
        EventRow {
            ts_ms: self.ts_ms,
            component: STATUS_COMPONENT,
            severity: self.severity.as_str(),
            message: self.message.clone(),
            kv: Some(self.kv.to_string()),
        }
    }
}

/// Keep a verdict row. Quiet: no stderr line (one a minute would bury the log).
pub fn record_status(row: StatusRow) {
    send(Msg::Event(row.event()));
}

/// Write a verdict row on `conn` exactly as the writer thread does.
pub(crate) fn write_status_row(conn: &Connection, row: &StatusRow) -> Result<usize, String> {
    insert_event(conn, &row.event()).map_err(|e| e.to_string())
}

/// The verdict rows since `since_ms`, oldest first: `{ts_ms, severity,
/// message, kv}`.
pub(crate) fn status_rows(conn: &Connection, since_ms: f64) -> Result<Vec<Value>, String> {
    let mut st = conn
        .prepare(
            "SELECT ts_ms, severity, message, kv FROM events
             WHERE component = ?1 AND ts_ms >= ?2 ORDER BY ts_ms ASC, id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![STATUS_COMPONENT, since_ms], |r| {
            Ok(json!({
                "ts_ms": r.get::<_, f64>(0)?,
                "severity": r.get::<_, String>(1)?,
                "message": r.get::<_, String>(2)?,
                "kv": r.get::<_, Option<String>>(3)?
                    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                    .unwrap_or(Value::Null),
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Health's Verdict lane: the verdict rows of the last `window_ms`.
pub fn status_history(window_ms: f64) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    status_rows(&conn, now_millis() - window_ms)
}

/// The schema, for a test that writes into an in-memory database.
#[cfg(test)]
pub(crate) const TEST_SCHEMA: &str = SCHEMA;

// ── Loop liveness handles ──

/// Client-generated primary key: ms timestamp × 1000 plus a wrapping counter,
/// so `LoopFinish` is a fire-and-forget UPDATE with no read round-trip.
fn next_run_id() -> i64 {
    (now_millis() as i64) * 1000 + (RUN_SEQ.fetch_add(1, Ordering::Relaxed) % 1000) as i64
}

/// One scan of one loop. Counters are atomics so the per-player bodies running
/// under `for_each_player_concurrent` can tally without locks.
/// loop name -> (why it couldn't act, when). In memory by design: this is a
/// CURRENT-state question ("is this loop stuck right now?"), not history, and
/// a stale reason surviving a restart would be worse than none.
static BLOCKED: LazyLock<Mutex<HashMap<&'static str, (String, f64)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// What each loop last reported it couldn't do, for the dashboard.
pub fn blocked_reasons() -> HashMap<String, (String, f64)> {
    BLOCKED
        .lock()
        .map(|m| {
            m.iter()
                .map(|(k, (r, t))| (k.to_string(), (r.clone(), *t)))
                .collect()
        })
        .unwrap_or_default()
}

pub struct LoopRun {
    run_id: i64,
    pub loop_name: &'static str,
    pub started_ms: f64,
    pub players: AtomicU32,
    pub actions: AtomicU32,
    pub errors: AtomicU32,
}

impl LoopRun {
    pub fn start(loop_name: &'static str) -> Arc<LoopRun> {
        let started_ms = now_millis();
        let run_id = next_run_id();
        send(Msg::LoopStart { run_id, loop_name, started_ms });
        crate::mcp::watchdog::note_loop_started(loop_name, started_ms);
        Arc::new(LoopRun {
            run_id,
            loop_name,
            started_ms,
            players: AtomicU32::new(0),
            actions: AtomicU32::new(0),
            errors: AtomicU32::new(0),
        })
    }

    pub fn finish(&self, notes: Option<String>) {
        let finished_ms = self.record_finish(notes);
        crate::mcp::watchdog::note_loop_finished(
            self.loop_name,
            finished_ms,
            self.actions.load(Ordering::Relaxed),
            self.errors.load(Ordering::Relaxed),
        );
    }

    /// Finish for a scan that was INVALIDATED mid-flight (a watchdog reset
    /// bumped the loop's run generation and a newer scan may already own the
    /// single-flight guard). Persists the SQLite row for the audit trail but
    /// does NOT touch the watchdog's liveness mirror — the newer scan's
    /// start/finish is the truth now.
    pub fn finish_stale(&self, notes: Option<String>) {
        self.record_finish(notes);
    }

    /// Record that this scan ran correctly but could NOT act, and why.
    ///
    /// "Enabled" and "working" are different states, and the gap between them
    /// was invisible: auto_response fired eight times against a live raid and
    /// every one ended "co-located shooters exist but none have charge ready".
    /// The loop was on, correct, and useless, and nothing said so. A loop that
    /// then succeeds clears the flag, so this always reflects the last outcome
    /// rather than an old grievance.
    pub fn blocked(&self, reason: impl Into<String>) {
        if let Ok(mut m) = BLOCKED.lock() {
            m.insert(self.loop_name, (reason.into(), now_millis()));
        }
    }

    /// Clear the blocked flag — a scan that acted is proof it isn't blocked.
    pub fn acted(&self) {
        if let Ok(mut m) = BLOCKED.lock() {
            m.remove(self.loop_name);
        }
    }

    fn record_finish(&self, notes: Option<String>) -> f64 {
        let finished_ms = now_millis();
        send(Msg::LoopFinish {
            run_id: self.run_id,
            finished_ms,
            players: self.players.load(Ordering::Relaxed),
            actions: self.actions.load(Ordering::Relaxed),
            errors: self.errors.load(Ordering::Relaxed),
            notes,
        });
        finished_ms
    }
}

// ── Direct recorders ──

pub fn record_tx_attempt(row: TxAttemptRow) {
    // Our own act may have changed a store the infra cache holds.
    if row.outcome == "success" {
        crate::mcp::infra::note_tx_landed(&row.action);
    }
    // Every loop action signs a tx, so this is the other universal sign of
    // life for the watchdog (contexts look like "auto_sweep:1-821").
    if let Some(name) = crate::mcp::watchdog::loop_name_of(&row.context) {
        crate::mcp::watchdog::note_loop_progress(name);
    }
    send(Msg::TxAttempt(row));
}

pub fn record_pow_solve(row: PowSolveRow) {
    send(Msg::PowSolve(row));
}

/// Record a transaction at BUILD time — before the signer is called, so a tx
/// that never returns still leaves evidence that it existed.
pub fn record_tx_build(row: TxBuildRow) {
    send(Msg::TxBuild(row));
}

/// Persist one GRASS message. Called for EVERY message including `block`
/// heartbeats, which the in-memory ring deliberately drops.
pub fn record_grass(category: &str, subject: &str, detail: &Value) {
    send(Msg::Grass(GrassRow {
        ts_ms: now_millis(),
        category: category.to_string(),
        subject: (!subject.is_empty()).then(|| subject.to_string()),
        detail: (!detail.is_null()).then(|| detail.to_string()),
        owner_id: grass_owner(detail),
    }));
}

/// Whose a GRASS frame is: a ledger row's `owner_id` (a player or a guild
/// vault), else a planet frame's `player_id`, else a volley's attacker.
/// `noPlayer` and empty strings are nobody. Pure.
pub fn grass_owner(detail: &Value) -> Option<String> {
    ["owner_id", "player_id", "attackerPlayerId"]
        .iter()
        .filter_map(|k| detail.get(*k).and_then(|v| v.as_str()))
        .find(|s| !s.is_empty() && *s != "noPlayer")
        .map(String::from)
}

/// The owner and planet of a proof's object, from the snapshot: a struct
/// (its owner; its planet, or its fleet's planet), a fleet (a raid), or a
/// planet. `(None, None)` when the snapshot does not hold it.
fn solve_owner(object_id: &str) -> (Option<String>, Option<String>) {
    let s_of = |v: Option<&Value>, k: &str| v.and_then(|r| r.get(k)).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from);
    crate::mcp::perception::with_snapshot(|s| {
        if let Some(row) = s.struct_row(object_id) {
            let planet = match row.location_type.as_str() {
                "planet" => Some(row.location_id.clone()).filter(|p| !p.is_empty()),
                "fleet" => s_of(s.fleet_row(&row.location_id), "locationId"),
                _ => None,
            };
            return (Some(row.owner.clone()).filter(|o| !o.is_empty()), planet);
        }
        if let Some(f) = s.fleet_row(object_id) {
            return (s_of(Some(f), "owner"), s_of(Some(f), "locationId"));
        }
        if let Some(p) = s.planet_row(object_id) {
            return (s_of(Some(p), "owner"), Some(object_id.to_string()));
        }
        (None, None)
    })
    .unwrap_or((None, None))
}

/// Record one UI interaction. Batched by the frontend; see `log_ui_events`.
pub fn record_ui(row: UiRow) {
    send(Msg::Ui(row));
}

/// On-disk size of the telemetry database (including WAL), for `status`.
pub fn db_size_bytes() -> u64 {
    let Some(p) = db_path() else { return 0 };
    ["", "-wal", "-shm"]
        .iter()
        .filter_map(|suffix| {
            let mut s = p.clone().into_os_string();
            s.push(suffix);
            std::fs::metadata(std::path::PathBuf::from(s)).ok()
        })
        .map(|m| m.len())
        .sum()
}

/// Record a completed proof-of-work solve from a task snapshot. Called from
/// the CPU/GPU completion paths; ignores snapshots without a real result.
pub fn record_solve(snap: &crate::hasher::types::TaskStateSnapshot, engine: &'static str) {
    if !snap.result_exists {
        return;
    }
    crate::mcp::game_stats::note_proof();
    let end = snap.process_end_time.unwrap_or(snap.last_status_change_time);
    // Measure the SOLVE, not the wait. `process_start_time` is stamped when the
    // task is created, so using it folds queue depth into every sample — and
    // the adaptive tuner treats that number as evidence to remove a worker,
    // which deepens the queue that inflated it. Fall back only for tasks that
    // somehow completed without a worker stamp.
    let started = snap.work_start_time.unwrap_or(snap.process_start_time);
    let duration_ms = (end - started).max(0.0);
    let struct_type = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.get_struct_type_name(&snap.object_id));
    let (owner_id, planet_id) = solve_owner(&snap.object_id);
    record_pow_solve(PowSolveRow {
        planet_id,
        owner_id,
        ts_ms: now_millis(),
        object_id: snap.object_id.clone(),
        task_type: snap.task_type.clone().unwrap_or_default(),
        engine,
        difficulty: snap.result_difficulty,
        difficulty_target: snap.range(),
        duration_ms,
        iterations: Some(snap.iterations),
        hashrate: Some(snap.estimated_hashrate),
        struct_type,
    });
}

// ── r24 D2: the per-rule decision log ──
//
// Every pick, veto, gate and act a combat loop decides carries the id of the
// doctrine rule that decided it, so the Doctrine room can say what each rule
// did: Fired (it acted), Held (it matched and a gate, the cap, a hold or a
// setting stopped it) or Overruled (a person or a higher rule undid it). The
// rows live seven days in `decisions`; each kept row also adds 1 to the daily
// rollup under the owner [`DECISION_OWNER`] (metric [`decision_metric`]), so
// a 14-day or 30-day count reads the rollup.

/// Rule ids, one per rule the Doctrine room draws (frontend/doctrine.js maps
/// them to `Raider · n` and their sentences). Stable: they are stored.
pub mod rule {
    // Raid
    pub const RAID_VETO: &str = "raid.veto";
    pub const RAID_REST: &str = "raid.rest";
    pub const RAID_OPEN_WINDOW: &str = "raid.open_window";
    pub const RAID_SIEGE: &str = "raid.siege";
    pub const RAID_RIVALS_FIRST: &str = "raid.rivals_first";
    pub const RAID_GIVE_UP: &str = "raid.give_up";
    pub const RAID_COOLDOWN: &str = "raid.cooldown";
    pub const RAID_SHIELD_GRIND: &str = "raid.shield_grind";
    pub const RAID_CMD_MOVE: &str = "raid.cmd_move";
    pub const RAID_MIN_SCORE: &str = "raid.min_score";
    pub const RAID_ONE_PER_PLANET: &str = "raid.one_per_planet";
    // Patrol
    pub const PATROL_HUNT: &str = "patrol.hunt";
    // Defend
    pub const DEFEND_GUARD: &str = "defend.guard";
    // Response
    pub const RESPONSE_GRUDGE: &str = "response.grudge";
    pub const RESPONSE_HOLD_CHARGE: &str = "response.hold_charge";
    pub const RESPONSE_REACTIVATE: &str = "response.reactivate";
    pub const RESPONSE_RECALL: &str = "response.recall";
    pub const RESPONSE_SHOOT: &str = "response.shoot";
    /// A rule the player wrote (T1:3), run by Response; the subject names it.
    pub const RESPONSE_PLAYER: &str = "response.player";
    /// Every id, for a reader that validates what it is given.
    pub const ALL: &[&str] = &[
        RAID_VETO, RAID_REST, RAID_OPEN_WINDOW, RAID_SIEGE, RAID_RIVALS_FIRST, RAID_GIVE_UP, RAID_COOLDOWN,
        RAID_SHIELD_GRIND, RAID_CMD_MOVE, RAID_MIN_SCORE, RAID_ONE_PER_PLANET, PATROL_HUNT, DEFEND_GUARD,
        RESPONSE_GRUDGE, RESPONSE_HOLD_CHARGE, RESPONSE_REACTIVATE, RESPONSE_RECALL, RESPONSE_SHOOT, RESPONSE_PLAYER,
    ];
}

/// The rollup owner the decision counts are kept under (never a player, a
/// guild or the galaxy, so no record reader sums them by accident).
pub const DECISION_OWNER: &str = "doctrine";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Outcome {
    Fired,
    Held,
    Overruled,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Outcome::Fired => "fired",
            Outcome::Held => "held",
            Outcome::Overruled => "overruled",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct DecisionRow {
    pub ts_ms: f64,
    pub loop_name: &'static str,
    pub rule: &'static str,
    pub outcome: Outcome,
    /// What it was about: a planet, a player, a struct (whole ids).
    pub subject: String,
    pub words: String,
}

/// `rule:raid.veto:held`, the rollup metric a decision counts under. Pure.
pub fn decision_metric(rule: &str, outcome: Outcome) -> String {
    format!("rule:{rule}:{}", outcome.as_str())
}

/// One row per (rule, outcome, subject) per this long while nothing
/// changes: a scan every two minutes over the same resting planet is one
/// decision, not thirty an hour.
const DECISION_REPEAT_MS: f64 = 10.0 * 60_000.0;

/// Is this decision worth a row, or a repeat of one written under ten
/// minutes ago? Fired is always kept (each is an act). Pure over `seen`.
pub fn keep_decision(seen: &mut HashMap<String, f64>, rule: &str, outcome: Outcome, subject: &str, now_ms: f64) -> bool {
    if outcome == Outcome::Fired {
        return true;
    }
    let key = format!("{rule}|{}|{subject}", outcome.as_str());
    match seen.get(&key) {
        Some(t) if now_ms - *t < DECISION_REPEAT_MS => false,
        _ => {
            if seen.len() > 20_000 {
                seen.retain(|_, t| now_ms - *t < DECISION_REPEAT_MS);
            }
            seen.insert(key, now_ms);
            true
        }
    }
}

static DECISION_SEEN: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Record one rule's decision. Never blocks: a repeat is dropped here, the
/// rest go to the writer thread.
pub fn decision(loop_name: &'static str, rule: &'static str, outcome: Outcome, subject: impl Into<String>, words: impl Into<String>) {
    let now = now_millis();
    let subject = subject.into();
    let keep = DECISION_SEEN.lock().map(|mut m| keep_decision(&mut m, rule, outcome, &subject, now)).unwrap_or(true);
    if !keep {
        return;
    }
    send(Msg::Decision(DecisionRow { ts_ms: now, loop_name, rule, outcome, subject, words: words.into() }));
}

/// Write a decision row and its count (the writer's half; tests call it on
/// an in-memory database).
pub(crate) fn insert_decision(conn: &Connection, d: &DecisionRow) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO decisions (ts_ms, loop_name, rule, outcome, subject, words) VALUES (?1,?2,?3,?4,?5,?6)",
        rusqlite::params![d.ts_ms, d.loop_name, d.rule, d.outcome.as_str(), d.subject, d.words],
    )?;
    crate::mcp::rollup::hook_add(conn, DECISION_OWNER, &decision_metric(d.rule, d.outcome), 1.0, d.ts_ms)?;
    Ok(())
}

/// Counts per rule over `[from_ms, to_ms)`: `{rule: {fired, held, overruled}}`.
/// Up to seven days read the rows themselves; longer windows read the
/// rollup's six-hour slots (each slot that meets the window counts whole).
/// A rule with no decision is absent, never 0.
pub fn decision_counts(conn: &Connection, from_ms: f64, to_ms: f64) -> Result<Value, String> {
    let mut out = serde_json::Map::new();
    let mut put = |rule: String, outcome: String, n: f64| {
        let e = out.entry(rule).or_insert_with(|| json!({}));
        if let Some(m) = e.as_object_mut() {
            let had = m.get(&outcome).and_then(|v| v.as_f64()).unwrap_or(0.0);
            m.insert(outcome, json!(had + n));
        }
    };
    if to_ms - from_ms <= RETENTION_MS {
        let mut st = conn
            .prepare("SELECT rule, outcome, COUNT(*) FROM decisions WHERE ts_ms >= ?1 AND ts_ms < ?2 GROUP BY rule, outcome")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![from_ms, to_ms], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (rule, outcome, n) = r.map_err(|e| e.to_string())?;
            put(rule, outcome, n as f64);
        }
    } else {
        let mut st = conn
            .prepare("SELECT metric, SUM(value) FROM daily_rollup WHERE owner_id = ?1 AND metric LIKE 'rule:%' AND slot_ms >= ?2 AND slot_ms < ?3 GROUP BY metric")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![DECISION_OWNER, crate::mcp::rollup::slot_start(from_ms), to_ms as i64], |r| Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (metric, n) = r.map_err(|e| e.to_string())?;
            let mut parts = metric.splitn(3, ':');
            let (Some(_), Some(rule), Some(outcome)) = (parts.next(), parts.next(), parts.next()) else { continue };
            put(rule.to_string(), outcome.to_string(), n);
        }
    }
    Ok(Value::Object(out))
}

/// Decision rows in `[from_ms, to_ms)`, oldest first; with `subject`, only
/// those about that object (a whole id, never a prefix).
pub fn decisions_in(conn: &Connection, from_ms: f64, to_ms: f64, subject: Option<&str>, limit: usize) -> Result<Vec<Value>, String> {
    let mut st = conn
        .prepare(
            "SELECT ts_ms, loop_name, rule, outcome, subject, words FROM decisions
             WHERE ts_ms >= ?1 AND ts_ms < ?2 AND (?3 IS NULL OR subject = ?3) ORDER BY ts_ms LIMIT ?4",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms, subject, limit.clamp(1, 5000) as i64], |r| {
            Ok(json!({
                "t_ms": r.get::<_, f64>(0)?, "loop": r.get::<_, String>(1)?, "rule": r.get::<_, String>(2)?,
                "outcome": r.get::<_, String>(3)?, "subject": r.get::<_, Option<String>>(4)?, "words": r.get::<_, Option<String>>(5)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

// ── Query API (read-only; call via spawn_blocking from async contexts) ──

/// A read-only connection to `state.db`, for modules that query it directly
/// (the viz queries, the rollup's reads). Call from a blocking context.
pub fn read_conn() -> Result<Connection, String> {
    open_read()
}

/// The context a transaction was signed under, by its hash. `None` = this app
/// did not sign it, or the ledger cannot be read. Blocking (one indexed row).
pub fn context_of_tx(hash: &str) -> Option<String> {
    context_of_tx_on(&read_conn().ok()?, hash)
}

fn context_of_tx_on(conn: &Connection, hash: &str) -> Option<String> {
    conn.query_row(
        "SELECT context FROM tx_attempts WHERE outcome='success' AND tx_hash=?1 COLLATE NOCASE ORDER BY id DESC LIMIT 1",
        [hash],
        |r| r.get(0),
    )
    .ok()
}

/// `(context, when)` of every transaction the chain took since `from`, oldest
/// first. Blocking.
pub fn landed_since(from: f64) -> Result<Vec<(String, f64)>, String> {
    landed_since_on(&read_conn()?, from).map_err(|e| e.to_string())
}

fn landed_since_on(conn: &Connection, from: f64) -> Result<Vec<(String, f64)>, rusqlite::Error> {
    conn.prepare("SELECT context, ts_ms FROM tx_attempts WHERE outcome='success' AND ts_ms>=?1 ORDER BY ts_ms")?
        .query_map([from], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
}

/// A read-write connection to `state.db` beside the writer thread's (WAL
/// lets both write; the busy timeout waits out the writer's batches). For
/// the rollup, which writes rarely and in one transaction. Blocking.
pub fn write_conn() -> Result<Connection, String> {
    let path = db_path().ok_or("no config dir")?;
    let conn = Connection::open(&path).map_err(|e| format!("telemetry db unavailable: {e}"))?;
    let _ = conn.pragma_update(None, "busy_timeout", 5000);
    Ok(conn)
}

fn open_read() -> Result<Connection, String> {
    let path = db_path().ok_or("no config dir")?;
    Connection::open_with_flags(
        &path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("telemetry db unavailable: {e}"))
}

pub struct EventFilter {
    pub component: Option<String>,
    pub severity_min: Option<Sev>,
    pub since_ms: Option<f64>,
    pub limit: usize,
}

/// Events matching the filter, newest first.
pub fn query_events(f: &EventFilter) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    // severity is stored as text; rank it for the min filter.
    let mut sql = String::from(
        "SELECT ts_ms, component, severity, message, kv FROM events WHERE 1=1",
    );
    let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
    if let Some(c) = &f.component {
        sql.push_str(" AND component = ?");
        params.push(Box::new(c.clone()));
    }
    if let Some(min) = f.severity_min {
        let allowed: Vec<&str> = [Sev::Debug, Sev::Info, Sev::Notice, Sev::Warn, Sev::Error]
            .iter()
            .filter(|s| **s >= min)
            .map(|s| s.as_str())
            .collect();
        sql.push_str(&format!(
            " AND severity IN ({})",
            allowed.iter().map(|_| "?").collect::<Vec<_>>().join(",")
        ));
        for a in allowed {
            params.push(Box::new(a.to_string()));
        }
    }
    if let Some(since) = f.since_ms {
        sql.push_str(" AND ts_ms >= ?");
        params.push(Box::new(since));
    }
    sql.push_str(" ORDER BY id DESC LIMIT ?");
    params.push(Box::new(f.limit.min(1000) as i64));

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())), |r| {
            let kv: Option<String> = r.get(4)?;
            Ok(json!({
                "ts_ms": r.get::<_, f64>(0)?,
                "component": r.get::<_, String>(1)?,
                "severity": r.get::<_, String>(2)?,
                "message": r.get::<_, String>(3)?,
                "kv": kv.and_then(|s| serde_json::from_str::<Value>(&s).ok()),
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// Per-loop health over a window: last run, average duration, error rate.
pub fn loop_health(window_ms: f64) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    let since = now_millis() - window_ms;
    let mut stmt = conn
        .prepare(
            "SELECT loop_name,
                    COUNT(*) AS runs,
                    MAX(started_ms) AS last_started,
                    MAX(finished_ms) AS last_finished,
                    AVG(CASE WHEN finished_ms IS NOT NULL THEN finished_ms - started_ms END) AS avg_duration_ms,
                    SUM(errors) AS errors,
                    SUM(actions_fired) AS actions,
                    SUM(players_scanned) AS players,
                    SUM(CASE WHEN finished_ms IS NULL THEN 1 ELSE 0 END) AS unfinished
             FROM loop_runs WHERE started_ms >= ?1 GROUP BY loop_name",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since], |r| {
            Ok(json!({
                "loop": r.get::<_, String>(0)?,
                "runs": r.get::<_, i64>(1)?,
                "last_started_ms": r.get::<_, Option<f64>>(2)?,
                "last_finished_ms": r.get::<_, Option<f64>>(3)?,
                "avg_duration_ms": r.get::<_, Option<f64>>(4)?,
                "errors": r.get::<_, i64>(5)?,
                "actions": r.get::<_, i64>(6)?,
                "players": r.get::<_, i64>(7)?,
                "unfinished_runs": r.get::<_, i64>(8)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    let mut out = rows.collect::<Result<Vec<Value>, _>>().map_err(|e| e.to_string())?;
    // Fold in the current blocked state, so "on but unable to act" is part of
    // a loop's health rather than something you'd only catch in the log.
    let blocked = blocked_reasons();
    for row in out.iter_mut() {
        let name = row.get("loop").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if let Some((reason, at)) = blocked.get(&name) {
            row["blocked_reason"] = json!(reason);
            row["blocked_at_ms"] = json!(at);
        }
    }
    Ok(out)
}

/// Per-context tx outcomes over a window plus the most common failure reasons.
/// Recent tx attempts, newest first — per-row detail (unlike `tx_summary`'s
/// aggregates). Feeds the board TX page's RECENT RESULTS section; covers the
/// vplayer fire-and-forget txs that never enter the primary's signing queue.
pub fn tx_attempts_recent(limit: usize, player: Option<&str>, order: Option<&str>, issues_only: bool) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    tx_attempts_on(&conn, limit, player, order, issues_only, now_millis())
}

fn tx_attempts_on(
    conn: &Connection,
    limit: usize,
    player: Option<&str>,
    order: Option<&str>,
    issues_only: bool,
    now: f64,
) -> Result<Vec<Value>, String> {
    attempt_rows(
        conn,
        limit,
        player,
        order,
        issues_only,
        now,
        AttemptWindow::Recent,
    )
}

enum AttemptWindow<'a> {
    Recent,
    Interval { start: f64, end: f64, include_end: bool, before: Option<(f64, i64)> },
    Exact { id: i64, at: f64 },
    After { id: i64, at: f64, action: &'a str },
    /// One lane's transactions, each as it ended (`signed::lane_of`; `failed` is every lane's failures).
    Lane { start: f64, end: f64, before: Option<(f64, i64)>, lane: &'a str },
}

/// A page of one lane (`signed.rs`), newest first; `before` is a row's id.
pub(crate) fn lane_rows(conn: &Connection, limit: usize, lane: &str, start: f64, end: f64, before: Option<&str>) -> Result<Vec<Value>, String> {
    let before = before
        .map(|raw| {
            let id = raw.parse::<i64>().ok().filter(|id| *id > 0).ok_or("Invalid attempt cursor.")?;
            let at: f64 = conn.query_row("SELECT ts_ms FROM tx_attempts WHERE id=?1", [id], |r| r.get(0)).map_err(|_| "This list has moved on. Read it again.")?;
            Ok::<_, String>((at, id))
        })
        .transpose()?;
    attempt_rows(conn, limit, None, None, lane == "failed", end, AttemptWindow::Lane { start, end, before, lane })
}

fn attempt_rows(
    conn: &Connection,
    limit: usize,
    player: Option<&str>,
    order: Option<&str>,
    issues_only: bool,
    now: f64,
    window: AttemptWindow<'_>,
) -> Result<Vec<Value>, String> {
    // A broadcast and its asynchronous failure are separate ledger events. Use the
    // settlement's timestamp/reason and the originating submission's Order/subject.
    // Keep standalone settlements when the hash or original event is unavailable.
    let mut sql = String::from(
        "SELECT a.ts_ms,COALESCE(origin.context,a.context),COALESCE(origin.action,a.action),
                COALESCE(origin.player_id,a.player_id),COALESCE(origin.attempt,a.attempt),a.outcome,
                a.tx_hash,a.code,a.raw_error,a.translated,COALESCE(origin.duration_ms,a.duration_ms),origin.ts_ms,a.id,COALESCE(origin.id,a.id)
         FROM tx_attempts a LEFT JOIN tx_attempts origin ON origin.id=(
             SELECT o.id FROM tx_attempts o WHERE a.outcome='settle_failed' AND length(a.tx_hash)=64
               AND a.tx_hash NOT GLOB '*[^0-9a-fA-F]*' AND o.outcome='success'
               AND o.tx_hash=a.tx_hash COLLATE NOCASE ORDER BY o.id DESC LIMIT 1
         )"
    );
    let mut conditions = if matches!(window, AttemptWindow::Interval { .. } | AttemptWindow::Exact { .. }) {
        // An interval accounts for individual ledger events. An exact trace also
        // needs its original event, even if a later settlement superseded it.
        Vec::new()
    } else { vec![
        "(a.outcome!='success' OR a.tx_hash IS NULL OR length(a.tx_hash)!=64 OR a.tx_hash GLOB '*[^0-9a-fA-F]*'
          OR NOT EXISTS (SELECT 1 FROM tx_attempts f WHERE f.outcome='settle_failed' AND f.tx_hash=a.tx_hash COLLATE NOCASE))",
        "(a.outcome!='settle_failed' OR origin.id IS NULL OR NOT EXISTS (
          SELECT 1 FROM tx_attempts f WHERE f.outcome='settle_failed' AND f.tx_hash=a.tx_hash COLLATE NOCASE AND f.id>a.id))"
    ] };
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    if let Some(player) = player {
        // Scope by indexed subjects and their hashes before inspecting receipts.
        conditions.push(
            "a.id IN (SELECT id FROM tx_attempts WHERE player_id=?1 UNION
            SELECT f.id FROM tx_attempts o JOIN tx_attempts f ON f.tx_hash=o.tx_hash COLLATE NOCASE
            WHERE o.player_id=?1 AND o.outcome='success' AND f.outcome='settle_failed')
            AND COALESCE(origin.player_id,a.player_id)=?1",
        );
        args.push(player.to_owned().into());
    }
    let definition = order
        .map(|id| crate::mcp::order_book::def(id).ok_or("Unknown Order"))
        .transpose()?;
    if definition.is_some() && matches!(window, AttemptWindow::Recent) {
        conditions.push("a.ts_ms BETWEEN ? AND ?");
        args.push((now - 3_600_000.0).into());
        args.push(now.into());
    }
    match window {
        AttemptWindow::Interval { start, end, include_end, before } => {
            conditions.push("a.outcome != 'skipped' AND a.ts_ms >= ?");
            conditions.push(if include_end { "a.ts_ms <= ?" } else { "a.ts_ms < ?" });
            args.extend([start.into(), end.into()]);
            if let Some((at, id)) = before {
                conditions.push("(a.ts_ms, a.id) < (?, ?)");
                args.extend([at.into(), id.into()]);
            }
        }
        AttemptWindow::Exact { id, at } => {
            conditions.push("a.id=? AND CAST(a.ts_ms AS INTEGER)=CAST(? AS INTEGER)");
            args.extend([id.into(), at.into()]);
        }
        AttemptWindow::After { id, at, action } => {
            conditions.push(
                "(COALESCE(origin.ts_ms,a.ts_ms),COALESCE(origin.id,a.id))>(?,?)
                AND COALESCE(origin.action,a.action)=?",
            );
            args.extend([at.into(), id.into(), action.to_string().into()]);
        }
        AttemptWindow::Lane { start, end, before, .. } => {
            conditions.push("a.outcome != 'skipped' AND a.ts_ms >= ? AND a.ts_ms < ?");
            args.extend([start.into(), end.into()]);
            if let Some((at, id)) = before {
                conditions.push("(a.ts_ms, a.id) < (?, ?)");
                args.extend([at.into(), id.into()]);
            }
        }
        AttemptWindow::Recent => {}
    }
    if issues_only {
        conditions.push("a.outcome != 'success'");
    }
    if !conditions.is_empty() {
        sql.push_str(" WHERE ");
        sql.push_str(&conditions.join(" AND "));
    }
    let limit = limit.min(200);
    if matches!(window, AttemptWindow::After { .. }) {
        sql.push_str(" ORDER BY COALESCE(origin.ts_ms,a.ts_ms),COALESCE(origin.id,a.id)");
    } else if matches!(window, AttemptWindow::Interval { .. }) {
        sql.push_str(" ORDER BY a.ts_ms DESC, a.id DESC LIMIT ?");
        args.push((limit as i64).into());
    } else if matches!(window, AttemptWindow::Lane { .. }) {
        // Newest first; a row of another lane is passed over before it is counted.
        sql.push_str(" ORDER BY a.ts_ms DESC, a.id DESC");
    } else if definition.is_some() {
        // Walk the indexed hour newest first. Apply the feed's attribution BEFORE
        // counting a result, including the proof kind in pow_complete contexts.
        sql.push_str(" ORDER BY a.ts_ms DESC, a.id DESC");
    } else {
        sql.push_str(" ORDER BY a.id DESC LIMIT ?");
        args.push((limit as i64).into());
    }
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map(rusqlite::params_from_iter(args), |r| {
        let context: String = r.get(1)?;
        let attributed = crate::mcp::feed::order_of(&context)
            .and_then(|name| crate::mcp::order_book::by_name(&name));
        if definition.is_some_and(|def| attributed.map(|o| o.id) != Some(def.id)) {
            return Ok(None);
        }
        if matches!(window, AttemptWindow::Lane { lane, .. } if lane != "failed" && crate::mcp::signed::lane_of(&context) != lane) {
            return Ok(None);
        }
        let mut row = json!({
            "ts_ms": r.get::<_, f64>(0)?, "context": context, "action": r.get::<_, String>(2)?,
            "order": attributed.map(|o| json!({"id":o.id, "name":o.name})),
            "player_id": r.get::<_, Option<String>>(3)?, "attempt": r.get::<_, i64>(4)?,
            "outcome": r.get::<_, String>(5)?, "tx_hash": r.get::<_, Option<String>>(6)?,
            "code": r.get::<_, Option<i64>>(7)?, "raw_error": r.get::<_, Option<String>>(8)?,
            "translated": r.get::<_, Option<String>>(9)?, "duration_ms": r.get::<_, Option<f64>>(10)?,
            "accepted_at_ms": r.get::<_, Option<f64>>(11)?, "record_id":r.get::<_,i64>(12)?.to_string()
        });
        if matches!(window, AttemptWindow::After { .. }) {
            row["submission_id"] = json!(r.get::<_, i64>(13)?.to_string());
        }
        Ok(Some(row))
    }).map_err(|e| e.to_string())?;
    rows.filter_map(Result::transpose)
        .take(limit)
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())
}

fn interval_attempts_on(
    conn: &Connection, start: f64, end: f64, include_end: bool, issues_only: bool, before_id: Option<&str>,
) -> Result<Value, String> {
    if !start.is_finite() || !end.is_finite() || start < 0.0 || end < start || end - start > 3_600_000.0 {
        return Err("Invalid health interval.".into());
    }
    let before = if let Some(raw) = before_id {
        let id = raw.parse::<i64>().ok().filter(|id| *id > 0).ok_or("Invalid attempt cursor.")?;
        let (at, outcome): (f64, String) = conn.query_row(
            "SELECT ts_ms,outcome FROM tx_attempts WHERE id=?1", [id], |row| Ok((row.get(0)?, row.get(1)?)),
        ).map_err(|_| "Attempt cursor unavailable. Reopen the interval.")?;
        if at < start || at > end || (!include_end && at == end) || outcome == "skipped" || (issues_only && outcome == "success") {
            return Err("The cursor is outside this selection.".into());
        }
        Some((at, id))
    } else { None };
    const PAGE: usize = 50;
    let mut rows = attempt_rows(conn, PAGE + 1, None, None, issues_only, end,
        AttemptWindow::Interval { start, end, include_end, before })?;
    let more = rows.len() > PAGE;
    rows.truncate(PAGE);
    Ok(json!({
        "start_ms":start, "end_ms":end, "include_end":include_end, "issues_only":issues_only,
        "next":if more { rows.last().and_then(|row| row["record_id"].as_str()) } else { None },
        "history":rows,
    }))
}

#[tauri::command(rename_all = "snake_case")]
pub async fn terminal_interval_attempts(start_ms: f64, end_ms: f64, include_end: bool, issues_only: bool, before_id: Option<String>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || interval_attempts_on(&open_read()?, start_ms, end_ms, include_end, issues_only, before_id.as_deref()))
        .await.map_err(|e| e.to_string())?
}

fn followups_on(conn: &Connection, id: i64, at: f64, after_id: Option<&str>) -> Result<Value, String> {
    let anchor = attempt_rows(
        conn,
        1,
        None,
        None,
        false,
        at,
        AttemptWindow::Exact { id, at },
    )?
    .pop()
    .ok_or("This attempt is no longer in the recorded history. Refresh Lab.")?;
    let subject = anchor["player_id"]
        .as_str()
        .ok_or("No subject recorded for this attempt.")?;
    let order = anchor["order"]["id"]
        .as_str()
        .ok_or("No Order attributed to this attempt.")?;
    let action = anchor["action"]
        .as_str()
        .ok_or("No action recorded for this attempt.")?;
    let anchor_time = anchor["ts_ms"].as_f64().ok_or("Missing attempt time.")?;
    let (start_time, start_id) = if let Some(cursor) = after_id {
        let cursor = cursor.parse::<i64>().map_err(|_| "Invalid retry cursor.")?;
        let time: f64 = conn.query_row("SELECT ts_ms FROM tx_attempts WHERE id=?", [cursor], |r| r.get(0))
            .map_err(|_| "Retry cursor expired. Reopen the attempt.")?;
        if (time, cursor) <= (anchor_time, id) { return Err("Invalid retry cursor.".into()); }
        (time, cursor)
    } else { (anchor_time, id) };
    let mut rows = attempt_rows(
        conn,
        6,
        Some(subject),
        Some(order),
        false,
        at,
        AttemptWindow::After {
            id: start_id,
            at: start_time,
            action,
        },
    )?;
    let more = rows.len() > 5;
    rows.truncate(5);
    let next = if more { rows.last().and_then(|r| r["submission_id"].as_str()) } else { None };
    Ok(
        json!({"record_id":id.to_string(),"recorded_ms":at,"subject":subject,"order":order,"action":action,"history":rows,"more":more,"next":next}),
    )
}

#[tauri::command(rename_all = "snake_case")]
pub async fn terminal_attempt_followups(
    record_id: String,
    recorded_ms: f64,
    after_id: Option<String>,
) -> Result<Value, String> {
    let id = record_id
        .parse::<i64>()
        .ok()
        .filter(|v| *v > 0)
        .ok_or("Invalid attempt ID.")?;
    if !recorded_ms.is_finite() || recorded_ms <= 0.0 {
        return Err("Invalid attempt time.".into());
    }
    tokio::task::spawn_blocking(move || followups_on(&open_read()?, id, recorded_ms, after_id.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

pub fn tx_summary(window_ms: f64) -> Result<Value, String> {
    let conn = open_read()?;
    let since = now_millis() - window_ms;
    let mut by_ctx = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                // Group by the context PREFIX (`auto_defend:1-928` -> `auto_defend`).
                // Callers tag each attempt with the player id, so at 683 players a
                // single busy loop produced 683 distinct contexts and filled the
                // whole LIMIT — every other loop, including auto_sweep, vanished
                // from this view. The per-player rows are still in tx_attempts for
                // drill-down; this is the rollup the panel actually wants.
                "SELECT CASE WHEN instr(context, ':') > 0
                             THEN substr(context, 1, instr(context, ':') - 1)
                             ELSE context END AS ctx,
                        COUNT(*) AS attempts,
                        SUM(CASE WHEN outcome='success' THEN 1 ELSE 0 END) AS successes,
                        SUM(CASE WHEN outcome IN ('chain_error','timeout','bridge_error','rate_limited','work_failure','block_quota') THEN 1 ELSE 0 END) AS failures,
                        SUM(CASE WHEN outcome='skipped' THEN 1 ELSE 0 END) AS skipped
                 FROM tx_attempts WHERE ts_ms >= ?1 GROUP BY ctx ORDER BY attempts DESC LIMIT 50",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([since], |r| {
                Ok(json!({
                    "context": r.get::<_, String>(0)?,
                    "attempts": r.get::<_, i64>(1)?,
                    "successes": r.get::<_, i64>(2)?,
                    "failures": r.get::<_, i64>(3)?,
                    "skipped": r.get::<_, i64>(4)?,
                }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            by_ctx.push(row.map_err(|e| e.to_string())?);
        }
    }
    let mut top_errors = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT COALESCE(translated, raw_error, outcome) AS reason, COUNT(*) AS n
                 FROM tx_attempts WHERE ts_ms >= ?1 AND outcome != 'success'
                 GROUP BY reason ORDER BY n DESC LIMIT 10",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([since], |r| {
                Ok(json!({ "reason": r.get::<_, String>(0)?, "count": r.get::<_, i64>(1)? }))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            top_errors.push(row.map_err(|e| e.to_string())?);
        }
    }
    Ok(json!({ "by_context": by_ctx, "top_errors": top_errors }))
}

/// Signed attempts (refusals included, our own skips not) since `since_ms`,
/// per (player, context head, action): what each player's Orders spent, for
/// the Set behaviour preview.
pub fn tx_signed_by_player(since_ms: f64) -> Result<Vec<(String, String, String, u64)>, String> {
    let conn = open_read()?;
    let mut stmt = conn
        .prepare(
            "SELECT player_id,
                    CASE WHEN instr(context, ':') > 0 THEN substr(context, 1, instr(context, ':') - 1) ELSE context END AS ctx,
                    action, COUNT(*)
             FROM tx_attempts WHERE ts_ms >= ?1 AND outcome != 'skipped' AND player_id IS NOT NULL
             GROUP BY player_id, ctx, action",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since_ms], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, i64>(3)?.max(0) as u64)))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    Ok(rows)
}

/// The newest solves in the record, newest first: what Work ▸ Finished lists
/// and what one solved proof's page is read from. `limit` is clamped to 200.
pub fn pow_recent(limit: usize) -> Result<Value, String> {
    let conn = open_read()?;
    pow_recent_from(&conn, limit)
}

fn pow_recent_from(conn: &Connection, limit: usize) -> Result<Value, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type, planet_id, owner_id
             FROM pow_solves ORDER BY ts_ms DESC, id DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let text = |v: Option<String>| v.filter(|s| !s.is_empty());
    let rows = stmt
        .query_map([limit.clamp(1, 200) as i64], |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?,
                "ts_ms": r.get::<_, f64>(1)?,
                "object_id": r.get::<_, String>(2)?,
                "task_type": r.get::<_, String>(3)?,
                "engine": r.get::<_, String>(4)?,
                "difficulty": r.get::<_, i64>(5)?,
                "difficulty_target": r.get::<_, i64>(6)?,
                "duration_ms": r.get::<_, f64>(7)?,
                "iterations": r.get::<_, Option<i64>>(8)?,
                "hashrate": r.get::<_, Option<f64>>(9)?,
                "struct_type": text(r.get::<_, Option<String>>(10)?),
                "planet_id": text(r.get::<_, Option<String>>(11)?),
                "owner_id": text(r.get::<_, Option<String>>(12)?),
            }))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(json!(out))
}

/// The solves that ended after `since` (ms) on the engine that made the newest
/// one, for [`crate::hasher::tuner::throughput`].
pub fn solves_since(since: f64) -> Result<Vec<crate::hasher::tuner::Solve>, String> {
    let conn = open_read()?;
    let mut stmt = conn
        .prepare(
            "SELECT ts_ms, duration_ms, iterations, hashrate FROM pow_solves WHERE ts_ms >= ?1 AND iterations > 0 AND hashrate > 0
             AND engine = (SELECT engine FROM pow_solves ORDER BY ts_ms DESC LIMIT 1)",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since], |r| {
            Ok(crate::hasher::tuner::Solve {
                end_ms: r.get(0)?,
                ran_ms: r.get(1)?,
                hashes: r.get::<_, i64>(2)? as f64,
                own_rate: r.get::<_, f64>(3)? * 1000.0,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

/// Per-engine PoW solve statistics over a window (count, median/p90 duration,
/// median difficulty, estimated sustained hashrate).
pub fn pow_stats(window_ms: f64) -> Result<Value, String> {
    let conn = open_read()?;
    let since = now_millis() - window_ms;
    let mut stmt = conn
        .prepare(
            "SELECT engine, difficulty, duration_ms, iterations, hashrate FROM pow_solves WHERE ts_ms >= ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<f64>>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    use std::collections::HashMap;
    let mut per: HashMap<String, Vec<(i64, f64, Option<i64>, Option<f64>)>> = HashMap::new();
    for row in rows {
        let (engine, diff, dur, iters, rate) = row.map_err(|e| e.to_string())?;
        per.entry(engine).or_default().push((diff, dur, iters, rate));
    }
    const MIN_P90_SAMPLES: usize = 10;
    let mut out = Vec::new();
    for (engine, mut solves) in per {
        solves.sort_by(|a, b| a.1.total_cmp(&b.1));
        let n = solves.len();
        let median = solves[n / 2].1;
        // The GRIND throughput: each solve's own `hashrate` (hashes per ms,
        // measured from the moment it started running to completion). This
        // is what the GPU actually did, independent of how long the task
        // waited in a queue or slept on an unripe anchor — and independent
        // of the difficulty, which multiplies duration 16× per digit.
        let mut grind: Vec<f64> = solves.iter().filter_map(|s| s.3).filter(|r| *r > 0.0).map(|r| r * 1000.0).collect();
        grind.sort_by(|a, b| a.total_cmp(b));
        let median_grind_hps = if grind.len() > MIN_P90_SAMPLES { Some(grind[grind.len() / 2]) } else { None };
        // A percentile needs a sample. `(n*9/10).min(n-1)` lands on the LAST
        // element for every n <= 10, so "p90" was literally the maximum — one
        // CPU solve that spanned a machine sleep reported a p90 of 7.9 hours
        // from 8 samples and made the engine look broken. Below the threshold
        // we report nothing rather than something false.
        let p90 = if n > MIN_P90_SAMPLES {
            Some(solves[(n * 9 / 10).min(n - 1)].1)
        } else {
            None
        };
        let mut diffs: Vec<i64> = solves.iter().map(|s| s.0).collect();
        diffs.sort_unstable();
        // Sustained hashrate estimate from iterations/duration where available.
        let mut rate_num = 0.0;
        let mut rate_den = 0.0;
        for (_, dur, iters, _) in &solves {
            if let Some(i) = iters {
                rate_num += *i as f64;
                rate_den += dur / 1000.0;
            }
        }
        out.push(json!({
            "engine": engine,
            "solves": n,
            "median_duration_ms": median,
            "p90_duration_ms": p90,
            "median_grind_hps": median_grind_hps,
            // So a caller can say "n too small" rather than guessing why p90 is null.
            "p90_min_samples": MIN_P90_SAMPLES,
            "median_difficulty": diffs[n / 2],
            // Same exposure: this is sum(iterations)/sum(seconds), so a single
            // multi-hour outlier drags it to a nonsense figure (80 h/s for a
            // CPU). Suppress it on a sample too small to absorb one.
            "est_hashrate_hps": if rate_den > 0.0 && n > MIN_P90_SAMPLES {
                Some(rate_num / rate_den)
            } else {
                None
            },
        }));
    }
    Ok(json!(out))
}


// ── The durable GRASS log, read back ────────────────────────────────────────
//
// The in-memory ring (`event_buffer`) is 2000 frames. Measured over the seven
// days this table retains, the stream runs at a median 3,566 frames an HOUR —
// about one a second — so the ring is roughly thirty minutes and a 40-row card
// is forty SECONDS. Every question worth asking of the feed ("was there a raid
// on Tuesday", "when did we lose 2,285 structs") is outside it. These two
// readers are the only way anything can see past the ring.

/// Memo for `grass_pulse`, keyed by window. Measured on the live 620k-row
/// table: 24 h costs 67 ms, 48 h 136 ms, and the 7-day window **682 ms** —
/// a full scan, since a week IS the retention. The card asks on mount and
/// again on every cadence tick, and only the newest bucket can have moved in
/// between, so a short TTL turns all but the first tick into nothing. Held
/// well under the card's own 60 s cadence so the live bar still breathes.
const PULSE_TTL_MS: f64 = 30_000.0;
static PULSE_MEMO: std::sync::LazyLock<std::sync::Mutex<HashMap<usize, (f64, Vec<Value>)>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(HashMap::new()));

/// The FEED card's pulse band: one bucket per hour.
///
/// Returns, newest last: `{ hour_ms, total, top, destroyed, combat }`. The
/// rollup exists because the alternative is shipping ~600k rows to draw 48
/// bars. Grouped by (hour, category) in SQL and folded here, so the dominant
/// category costs no extra pass.
pub fn grass_pulse(hours: usize) -> Result<Vec<Value>, String> {
    const HOUR_MS: f64 = 3_600_000.0;
    let hours = hours.clamp(1, 24 * 8);
    let now = now_millis();
    if let Ok(memo) = PULSE_MEMO.lock() {
        if let Some((at, cached)) = memo.get(&hours) {
            if now - at < PULSE_TTL_MS {
                return Ok(cached.clone());
            }
        }
    }
    let conn = open_read()?;
    let since = now - HOUR_MS * hours as f64;
    let mut stmt = conn
        .prepare(
            // 35 is the destroyed bit. `struct_status` is three different
            // events wearing one name — 0→1 build start, 1→7 online, 7→35
            // destroyed — and only the third is news, so it is counted apart
            // from the category it arrives under.
            "SELECT CAST(ts_ms / 3600000 AS INTEGER) AS hr,
                    category,
                    COUNT(*) AS n,
                    SUM(CASE WHEN category = 'struct_status'
                              AND json_extract(detail, '$.status') = 35
                             THEN 1 ELSE 0 END) AS destroyed
             FROM grass_events
             WHERE ts_ms >= ?1
             GROUP BY hr, category",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut tuples = Vec::new();
    for row in rows {
        tuples.push(row.map_err(|e| e.to_string())?);
    }
    let out = fold_pulse(tuples);
    if let Ok(mut memo) = PULSE_MEMO.lock() {
        memo.insert(hours, (now, out.clone()));
    }
    Ok(out)
}

/// `(hour, category, count, destroyed)` tuples → one bucket per hour.
///
/// Split out from the query so the folding rules are testable: `block` never
/// claims the dominant-category label (it wins nearly every hour and says
/// nothing), and combat is counted from a named list rather than a pattern.
fn fold_pulse(rows: Vec<(i64, String, i64, i64)>) -> Vec<Value> {
    const HOUR_MS: f64 = 3_600_000.0;
    // hour → (total, destroyed, combat, best category, its count)
    let mut buckets: std::collections::BTreeMap<i64, (i64, i64, i64, String, i64)> =
        std::collections::BTreeMap::new();
    for (hr, cat, n, destroyed) in rows {
        let e = buckets.entry(hr).or_insert((0, 0, 0, String::new(), 0));
        e.0 += n;
        e.1 += destroyed;
        if is_combat_category(&cat) {
            e.2 += n;
        }
        if cat != "block" && n > e.4 {
            e.3 = cat;
            e.4 = n;
        }
    }
    buckets
        .into_iter()
        .map(|(hr, (total, destroyed, combat, top, _))| {
            json!({
                "hour_ms": hr as f64 * HOUR_MS,
                "total": total,
                "top": if top.is_empty() { Value::Null } else { json!(top) },
                "destroyed": destroyed,
                "combat": combat,
            })
        })
        .collect()
}

/// Combat is 0.017% of the stream — 104 `struct_attack` frames in a week
/// against 92,301 `block`. Naming the categories rather than pattern-matching
/// them keeps that ratio honest: `shield_change` and `struct_defense_add` look
/// martial and are overwhelmingly peacetime housekeeping.
pub fn is_combat_category(cat: &str) -> bool {
    matches!(
        cat,
        "struct_attack" | "raid_status" | "block_raid_start" | "seized" | "forfeited"
    )
}

/// Durable frames in a time window, newest last — the shape `event_buffer`
/// hands out, so the same row renderer draws both.
///
/// `categories` empty means every category. `limit` is capped hard: this is a
/// card back-fill, not an export.
pub fn grass_history(
    since_ms: f64,
    until_ms: Option<f64>,
    categories: &[String],
    limit: usize,
) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    let mut sql = String::from(
        "SELECT ts_ms, category, subject, detail FROM grass_events WHERE ts_ms >= ?",
    );
    let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = vec![Box::new(since_ms)];
    if let Some(until) = until_ms {
        sql.push_str(" AND ts_ms < ?");
        params.push(Box::new(until));
    }
    if !categories.is_empty() {
        sql.push_str(&format!(
            " AND category IN ({})",
            categories.iter().map(|_| "?").collect::<Vec<_>>().join(",")
        ));
        for c in categories {
            params.push(Box::new(c.clone()));
        }
    }
    // Newest first out of SQL so the LIMIT keeps the RECENT end of the window,
    // then reversed for the caller.
    sql.push_str(" ORDER BY id DESC LIMIT ?");
    params.push(Box::new(limit.clamp(1, 2000) as i64));

    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(
            rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())),
            |r| {
                let detail: Option<String> = r.get(3)?;
                Ok(json!({
                    "timestamp": r.get::<_, f64>(0)?,
                    "category": r.get::<_, String>(1)?,
                    "subject": r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    "detail": detail
                        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                        .unwrap_or(Value::Null),
                }))
            },
        )
        .map_err(|e| e.to_string())?;
    let mut out = rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    out.reverse();
    Ok(out)
}

#[cfg(test)]
mod grass_pulse_tests {
    use super::*;

    fn rows() -> Vec<(i64, String, i64, i64)> {
        vec![
            // One hour dominated by `block` — 92,301 of the week's frames are
            // block heartbeats, so if `block` could win the label every hour
            // would read "block" and the band would say nothing.
            (100, "block".into(), 600, 0),
            (100, "struct_status".into(), 300, 250),
            (100, "ore".into(), 100, 0),
            // A quiet hour that contains the only combat of the day.
            (101, "block".into(), 400, 0),
            (101, "struct_attack".into(), 6, 0),
            (101, "raid_status".into(), 2, 0),
        ]
    }

    #[test]
    fn block_never_claims_the_label() {
        let out = fold_pulse(rows());
        assert_eq!(out[0]["top"], "struct_status");
        assert_eq!(out[1]["top"], "struct_attack");
    }

    #[test]
    fn totals_and_destroyed_are_summed_across_categories() {
        let out = fold_pulse(rows());
        assert_eq!(out[0]["total"], 1000);
        // 7→35 is a quarter of `struct_status`, and it is the only part of
        // that category that is news.
        assert_eq!(out[0]["destroyed"], 250);
        assert_eq!(out[0]["combat"], 0);
    }

    #[test]
    fn combat_survives_a_thousand_to_one_ratio() {
        // The whole point of the band: 8 combat frames in a 408-frame hour
        // must be visible as combat, not rounded away by volume.
        let out = fold_pulse(rows());
        assert_eq!(out[1]["combat"], 8);
        assert_eq!(out[1]["total"], 408);
    }

    #[test]
    fn hours_come_back_oldest_first_and_carry_a_timestamp() {
        let out = fold_pulse(rows());
        assert_eq!(out.len(), 2);
        assert_eq!(out[0]["hour_ms"], 100.0 * 3_600_000.0);
        assert!(out[0]["hour_ms"].as_f64() < out[1]["hour_ms"].as_f64());
    }

    #[test]
    fn martial_looking_housekeeping_is_not_combat() {
        // shield_change is 29,341 frames a week and struct_defense_add 14,652;
        // both are overwhelmingly peacetime. A regex on /defen|shield/ (which
        // is what the old tape used) makes every hour look like a war.
        assert!(!is_combat_category("shield_change"));
        assert!(!is_combat_category("struct_defense_add"));
        assert!(!is_combat_category("struct_health"));
        assert!(is_combat_category("struct_attack"));
        assert!(is_combat_category("raid_status"));
        assert!(is_combat_category("seized"));
    }

    #[test]
    fn an_hour_of_nothing_but_block_has_no_label() {
        let out = fold_pulse(vec![(7, "block".into(), 12, 0)]);
        assert_eq!(out[0]["top"], Value::Null);
        assert_eq!(out[0]["total"], 12);
    }
}

#[cfg(test)]
mod context_rollup_tests {
    use rusqlite::Connection;

    /// Mirrors the GROUP BY in `tx_summary`. The panel must show one row per
    /// LOOP, not one per player — at 683 players a single loop's per-player
    /// contexts filled the entire LIMIT 50 and hid every other loop.
    fn rollup(conn: &Connection) -> Vec<(String, i64)> {
        let mut st = conn
            .prepare(
                "SELECT CASE WHEN instr(context, ':') > 0
                             THEN substr(context, 1, instr(context, ':') - 1)
                             ELSE context END AS ctx,
                        COUNT(*) AS n
                 FROM tx_attempts GROUP BY ctx ORDER BY n DESC",
            )
            .unwrap();
        st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn db_with(contexts: &[&str]) -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute("CREATE TABLE tx_attempts (context TEXT)", []).unwrap();
        for ctx in contexts {
            c.execute("INSERT INTO tx_attempts (context) VALUES (?1)", [ctx]).unwrap();
        }
        c
    }

    #[test]
    fn per_player_contexts_collapse_to_one_row_per_loop() {
        let ctxs: Vec<String> = (0..100)
            .map(|i| format!("auto_defend:1-{i}"))
            .chain((0..3).map(|i| format!("auto_sweep:1-{i}")))
            .collect();
        let refs: Vec<&str> = ctxs.iter().map(|s| s.as_str()).collect();
        let rows = rollup(&db_with(&refs));
        assert_eq!(rows.len(), 2, "one row per loop, not per player: {rows:?}");
        assert_eq!(rows[0], ("auto_defend".into(), 100));
        assert_eq!(rows[1], ("auto_sweep".into(), 3));
    }

    /// A small loop must stay visible next to a busy one — the actual bug.
    #[test]
    fn a_quiet_loop_is_not_crowded_out() {
        let mut ctxs: Vec<String> = (0..683).map(|i| format!("auto_defend:1-{i}")).collect();
        ctxs.push("auto_sweep:1-1".into());
        let refs: Vec<&str> = ctxs.iter().map(|s| s.as_str()).collect();
        let rows = rollup(&db_with(&refs));
        assert!(rows.iter().any(|(c, _)| c == "auto_sweep"), "swept rows vanished: {rows:?}");
    }

    /// Contexts without a player suffix pass through unchanged.
    #[test]
    fn colonless_contexts_are_untouched() {
        let rows = rollup(&db_with(&["mcp:bank_send", "board:transfer", "plain"]));
        let names: Vec<&str> = rows.iter().map(|(c, _)| c.as_str()).collect();
        assert!(names.contains(&"plain"));
        assert!(names.contains(&"mcp"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interval_attempts_page_equal_times_and_preserve_event_boundaries() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        let hash = "ab".repeat(32);
        let add = |ts: f64, outcome: &str, hash: &str| {
            conn.execute("INSERT INTO tx_attempts(ts_ms,context,action,player_id,attempt,outcome,tx_hash)
                VALUES(?,'auto_raid:1-17','MsgFleetMove','1-17',1,?,?)", rusqlite::params![ts,outcome,hash]).unwrap();
        };
        add(9.75,"chain_error","");
        add(10.25,"success",&hash);
        for _ in 0..50 { add(12.5,"chain_error",""); }
        add(13.5,"skipped","");
        add(14.5,"settle_failed",&hash);
        let first = interval_attempts_on(&conn,10.25,14.5,false,false,None).unwrap();
        assert_eq!(first["history"].as_array().unwrap().len(),50);
        let next = first["next"].as_str().unwrap();
        let last = interval_attempts_on(&conn,10.25,14.5,false,false,Some(next)).unwrap();
        assert_eq!(last["history"].as_array().unwrap().len(),1);
        assert_eq!(last["history"][0]["outcome"],"success");
        assert!(last["next"].is_null());
        let failures = interval_attempts_on(&conn,10.25,14.5,true,true,None).unwrap();
        assert_eq!(failures["history"][0]["accepted_at_ms"],10.25);
        assert_eq!(failures["history"][0]["ts_ms"],14.5);
        assert!(interval_attempts_on(&conn,10.25,14.5,false,false,Some("1")).is_err());
        assert!(interval_attempts_on(&conn,0.0,3_600_001.0,true,false,None).is_err());
    }

    #[test]
    fn settled_order_attempts_keep_the_original_subject_and_final_failure() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        let hash = "ab".repeat(32);
        let add = |ts: u32, context: &str, who: Option<&str>, outcome: &str, hash: &str| {
            conn.execute("INSERT INTO tx_attempts(ts_ms,context,action,player_id,attempt,outcome,tx_hash)
                VALUES(?,?,'MsgFleetMove',?,2,?,?)",rusqlite::params![ts,context,who,outcome,hash]).unwrap();
        };
        add(100,"auto_raid:1-17",Some("1-17"),"success",&hash);
        // An unrelated action for the same subject and two notifications for the first hash.
        add(3600010,"auto_raid:1-17",Some("1-17"),"success",&"c".repeat(64));
        add(3600020,"settle:MsgFleetMove",None,"settle_failed",&hash.to_uppercase());
        add(3600021,"settle:MsgFleetMove",None,"settle_failed",&hash);
        // Same malformed hashes cannot establish a relationship.
        add(3600022,"auto_raid:1-9",Some("1-9"),"success","unknown");
        add(3600023,"settle:MsgFleetMove",None,"settle_failed","unknown");
        let now = 3600200.0;
        let rows = tx_attempts_on(&conn,1,Some("1-17"),Some("raid"),true,now).unwrap();
        assert_eq!(rows.len(),1);
        assert_eq!(rows[0]["outcome"],"settle_failed");
        assert_eq!(rows[0]["context"],"auto_raid:1-17");
        assert_eq!(rows[0]["accepted_at_ms"],100.0);
        assert_eq!(rows[0]["ts_ms"],3600021.0);
        assert_eq!(rows[0]["attempt"],2);
        assert_eq!(tx_attempts_on(&conn,10,Some("1-17"),None,false,now).unwrap().len(),2);
        assert!(tx_attempts_on(&conn,10,Some("1-9"),Some("raid"),true,now).unwrap().is_empty());
        let id=rows[0]["record_id"].as_str().unwrap().parse().unwrap();
        assert!(followups_on(&conn,id,3600020.0,None).is_err());
        // The record keeps fractions of a millisecond, and the page asks with them.
        assert!(followups_on(&conn,id,3600021.771,None).is_ok());
        // Later attempts can be beyond the latest-200 window, even on another day.
        for i in 0..250 {
            add(86400000+i,"auto_raid:1-17",Some("1-17"),"success","");
        }
        let next=followups_on(&conn,id,3600021.0,None).unwrap();
        assert_eq!(next["more"],true);
        assert_eq!(next["history"].as_array().unwrap().len(),5);
        assert_eq!(next["history"][0]["ts_ms"],86400000.0);
        let page = followups_on(&conn,id,3600021.0,Some(next["next"].as_str().unwrap())).unwrap();
        assert_eq!(page["history"][0]["ts_ms"],86400005.0);
        conn.execute("DELETE FROM tx_attempts WHERE ts_ms>=86400000",[]).unwrap();
        let all = tx_attempts_on(&conn,10,None,None,false,now).unwrap();
        assert_eq!(all.len(),4);
        assert!(all[0]["accepted_at_ms"].is_null());
    }

    #[test]
    fn order_attempts_select_the_attributed_hour_before_limiting_results() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        let now = 9_000_000.0;
        let add = |context: &str, ts: f64, outcome: &str| {
            conn.execute("INSERT INTO tx_attempts(ts_ms,context,action,outcome) VALUES(?,?,'sign',?)",
                rusqlite::params![ts, context, outcome]).unwrap();
        };
        add("auto_raid:1-1", now - 3_600_001.0, "timeout");
        add("auto_raid:1-2", now - 1000.0, "skipped");
        add("pow_complete:5-17:raid", now - 999.0, "chain_error");
        for i in 0..220 {
            add("auto_raid_hunt:1-3", now - 500.0 + f64::from(i), "timeout");
        }
        add("pow_complete:5-17:build", now, "chain_error");
        add("auto_raid:1-9", now, "success");
        let rows = tx_attempts_on(&conn, 2, None, Some("raid"), true, now).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["context"], "pow_complete:5-17:raid");
        assert_eq!(rows[0]["order"], json!({"id":"raid","name":"Raid"}));
        conn.execute("UPDATE tx_attempts SET player_id = '5-17' WHERE context LIKE 'pow_complete:5-17:%'", []).unwrap();
        let subject = tx_attempts_on(&conn, 200, Some("5-17"), Some("raid"), false, now).unwrap();
        assert_eq!(subject.len(), 1);
        assert_eq!(subject[0]["context"], "pow_complete:5-17:raid");
        assert_eq!(subject[0]["player_id"], "5-17");
        assert_eq!(rows[1]["context"], "auto_raid:1-2");
        assert_eq!(tx_attempts_on(&conn, 200, None, Some("raid"), false, now).unwrap().len(), 3);
        assert!(tx_attempts_on(&conn, 200, None, Some("unknown"), false, now).is_err());

        // The existing team and player views still span the retained history.
        conn.execute("UPDATE tx_attempts SET player_id = '1-1' WHERE context = 'auto_raid:1-1'", []).unwrap();
        let player = tx_attempts_on(&conn, 200, Some("1-1"), None, false, now).unwrap();
        assert_eq!(player.len(), 1);
        assert_eq!(player[0]["context"], "auto_raid:1-1");
        assert_eq!(tx_attempts_on(&conn, 1, None, None, false, now).unwrap()[0]["context"], "auto_raid:1-9");
    }


    /// Sev ordering drives the severity_min filter — keep it total and stable.
    #[test]
    fn severity_ordering() {
        assert!(Sev::Debug < Sev::Info);
        assert!(Sev::Info < Sev::Notice);
        assert!(Sev::Notice < Sev::Warn);
        assert!(Sev::Warn < Sev::Error);
        assert_eq!(Sev::parse("WARNING"), Some(Sev::Warn));
        assert_eq!(Sev::parse("bogus"), None);
    }

    /// A version-1 `state.db` gains the owner columns and their indexes; a
    /// second open changes nothing; old rows get their owner in slices.
    #[test]
    fn an_old_state_db_migrates_to_owner_columns() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE grass_events (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, category TEXT NOT NULL, subject TEXT, detail TEXT);
             CREATE TABLE pow_solves (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, object_id TEXT NOT NULL, task_type TEXT NOT NULL, engine TEXT NOT NULL,
               difficulty INTEGER NOT NULL, difficulty_target INTEGER NOT NULL, duration_ms REAL NOT NULL, iterations INTEGER, hashrate REAL, struct_type TEXT);
             PRAGMA user_version = 1;",
        )
        .unwrap();
        c.execute("INSERT INTO grass_events (ts_ms, category, detail) VALUES (1, 'mined', '{\"owner_id\":\"1-5\",\"player_id\":\"1-5\"}')", []).unwrap();
        c.execute("INSERT INTO grass_events (ts_ms, category, detail) VALUES (2, 'minted', '{\"owner_id\":null,\"player_id\":\"noPlayer\"}')", []).unwrap();
        c.execute("INSERT INTO grass_events (ts_ms, category, detail) VALUES (3, 'struct_attack', '{\"attackerPlayerId\":\"1-7\"}')", []).unwrap();
        migrate(&c).unwrap();
        migrate(&c).unwrap();
        let cols = |t: &str| -> Vec<String> {
            let mut st = c.prepare(&format!("SELECT name FROM pragma_table_info('{t}')")).unwrap();
            st.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        assert!(cols("grass_events").contains(&"owner_id".to_string()));
        assert!(cols("pow_solves").contains(&"planet_id".to_string()) && cols("pow_solves").contains(&"owner_id".to_string()));
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, SCHEMA_VERSION);
        let idx: i64 = c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('idx_grass_cat_owner','idx_pow_task_owner')", [], |r| r.get(0)).unwrap();
        assert_eq!(idx, 2);
        assert_eq!(backfill_grass_owners(&c, 2).unwrap(), 2);
        assert_eq!(backfill_grass_owners(&c, 10).unwrap(), 1);
        assert_eq!(backfill_grass_owners(&c, 10).unwrap(), 0, "a filled row is never visited again");
        let owners: Vec<String> = {
            let mut st = c.prepare("SELECT owner_id FROM grass_events ORDER BY id").unwrap();
            st.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        assert_eq!(owners, vec!["1-5", "", "1-7"]);
    }

    #[test]
    fn a_frame_s_owner_is_its_ledger_owner_then_its_player_then_its_attacker() {
        assert_eq!(grass_owner(&json!({"owner_id": "0-18", "player_id": "noPlayer"})).as_deref(), Some("0-18"));
        assert_eq!(grass_owner(&json!({"owner_id": null, "player_id": "1-9"})).as_deref(), Some("1-9"));
        assert_eq!(grass_owner(&json!({"player_id": "noPlayer"})), None);
        assert_eq!(grass_owner(&json!({"attackerPlayerId": "1-3"})).as_deref(), Some("1-3"));
        assert_eq!(grass_owner(&Value::Null), None);
    }

    /// run_ids must be unique across a rapid burst (same-millisecond starts).
    #[test]
    fn run_ids_unique_in_burst() {
        let ids: Vec<i64> = (0..100).map(|_| next_run_id()).collect();
        let mut dedup = ids.clone();
        dedup.sort_unstable();
        dedup.dedup();
        assert_eq!(dedup.len(), ids.len());
    }
}

#[cfg(test)]
mod pow_percentile_tests {
    /// Mirrors the index maths in `pow_stats`. For every n <= 10 the "p90"
    /// index is the LAST element — i.e. the maximum, not a percentile. This is
    /// why a single CPU solve that spanned a machine sleep was reported as a
    /// p90 of 7.9 hours from an 8-solve sample.
    fn p90_index(n: usize) -> usize {
        (n * 9 / 10).min(n - 1)
    }

    #[test]
    fn p90_is_just_the_maximum_on_small_samples() {
        for n in 1..=10 {
            assert_eq!(p90_index(n), n - 1, "n={n} should collapse onto the max");
        }
    }

    #[test]
    fn p90_becomes_meaningful_above_the_threshold() {
        assert!(p90_index(11) < 10, "n=11 must not be the max");
        assert!(p90_index(100) < 99);
    }

    /// The guard we ship: report nothing below the threshold.
    #[test]
    fn threshold_excludes_exactly_the_degenerate_range() {
        const MIN: usize = 10;
        for n in 1..=MIN {
            assert_eq!(p90_index(n), n - 1, "n={n} is degenerate and must be suppressed");
        }
        assert!(p90_index(MIN + 1) < MIN, "the first reported sample size is honest");
    }
}

#[cfg(test)]
mod decision_tests {
    use super::*;

    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(TEST_SCHEMA).unwrap();
        crate::mcp::rollup::ensure_schema(&c).unwrap();
        c
    }

    fn row(ts: f64, rule: &'static str, outcome: Outcome, subject: &str) -> DecisionRow {
        DecisionRow { ts_ms: ts, loop_name: "auto_raid", rule, outcome, subject: subject.into(), words: format!("{rule} on {subject}") }
    }

    /// r24 D2: each row carries the rule that decided it, and its count
    /// goes to the rollup under the doctrine owner (never a player's row).
    #[test]
    fn decision_rows_carry_rule_ids_and_counts_fold_into_the_rollup() {
        let c = db();
        let t0 = 1_764_000_000_000.0;
        insert_decision(&c, &row(t0, rule::RAID_VETO, Outcome::Held, "2-21")).unwrap();
        insert_decision(&c, &row(t0 + 1.0, rule::RAID_VETO, Outcome::Held, "2-210")).unwrap();
        insert_decision(&c, &row(t0 + 2.0, rule::RAID_OPEN_WINDOW, Outcome::Fired, "2-8812")).unwrap();
        insert_decision(&c, &row(t0 + 3.0, rule::RESPONSE_RECALL, Outcome::Held, "2-4410")).unwrap();

        let rows = decisions_in(&c, t0, t0 + 10.0, None, 100).unwrap();
        assert_eq!(rows.len(), 4);
        assert!(rows.iter().all(|r| rule::ALL.contains(&r["rule"].as_str().unwrap())), "every row names a rule");
        assert_eq!(rows[0]["rule"], "raid.veto");
        assert_eq!(rows[0]["outcome"], "held");
        // A whole id, never a prefix: 2-21 is not 2-210.
        assert_eq!(decisions_in(&c, t0, t0 + 10.0, Some("2-21"), 100).unwrap().len(), 1);

        let short = decision_counts(&c, t0, t0 + 3_600_000.0).unwrap();
        assert_eq!(short["raid.veto"]["held"], 2.0);
        assert_eq!(short["raid.open_window"]["fired"], 1.0);
        assert!(short.get("raid.rest").is_none(), "a rule with no decision is absent, not 0");

        let owners: Vec<String> = c
            .prepare("SELECT DISTINCT owner_id FROM daily_rollup").unwrap()
            .query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect();
        assert_eq!(owners, vec![DECISION_OWNER.to_string()]);
        let long = decision_counts(&c, t0 - 13.0 * 86_400_000.0, t0 + 86_400_000.0).unwrap();
        assert_eq!(long["raid.veto"]["held"], 2.0, "14 d reads the rollup: {long}");
        assert_eq!(long["response.recall"]["held"], 1.0);
        assert_eq!(decision_metric(rule::DEFEND_GUARD, Outcome::Fired), "rule:defend.guard:fired");
    }

    #[test]
    fn a_repeat_inside_ten_minutes_is_one_decision_but_an_act_is_always_kept() {
        let mut seen = HashMap::new();
        let t = 1_000_000.0;
        assert!(keep_decision(&mut seen, rule::RAID_REST, Outcome::Held, "2-5307", t));
        assert!(!keep_decision(&mut seen, rule::RAID_REST, Outcome::Held, "2-5307", t + 120_000.0));
        assert!(keep_decision(&mut seen, rule::RAID_REST, Outcome::Held, "2-530", t + 120_000.0), "another planet");
        assert!(keep_decision(&mut seen, rule::RAID_REST, Outcome::Held, "2-5307", t + 600_000.0), "ten minutes on");
        assert!(keep_decision(&mut seen, rule::RAID_OPEN_WINDOW, Outcome::Fired, "2-5307", t));
        assert!(keep_decision(&mut seen, rule::RAID_OPEN_WINDOW, Outcome::Fired, "2-5307", t + 1.0));
    }

    #[test]
    fn the_sweep_keeps_seven_days_of_decisions() {
        let c = db();
        let now = 1_764_000_000_000.0;
        insert_decision(&c, &row(now - 8.0 * 86_400_000.0, rule::RAID_VETO, Outcome::Held, "2-1")).unwrap();
        insert_decision(&c, &row(now - 86_400_000.0, rule::RAID_VETO, Outcome::Held, "2-2")).unwrap();
        sweep_retention(&c, now).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM decisions", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
    }
}

#[cfg(test)]
mod pow_recent_tests {
    use super::*;

    /// The solve record is read newest first, with what each solve was for;
    /// an empty text column is absent, not an empty string.
    #[test]
    fn newest_first_with_owner_and_planet() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "CREATE TABLE pow_solves (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, object_id TEXT NOT NULL, task_type TEXT NOT NULL, engine TEXT NOT NULL,
               difficulty INTEGER NOT NULL, difficulty_target INTEGER NOT NULL, duration_ms REAL NOT NULL, iterations INTEGER, hashrate REAL, struct_type TEXT, planet_id TEXT, owner_id TEXT);
             INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type, planet_id, owner_id)
               VALUES (1000, '2-223', 'refine', 'cpu', 6, 28000, 640, NULL, NULL, NULL, '2-223', '1-4384');
             INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type, planet_id, owner_id)
               VALUES (3000, '5-50834', 'build', 'gpu', 1, 3600, 8.6, 479232, 20000, 'Planetary Defense Cannon', '2-223', '');
             INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type, planet_id, owner_id)
               VALUES (2000, '2-80042', 'mine', 'gpu', 7, 28000, 72000, 172800000, 2400, NULL, '2-80042', '1-271');",
        )
        .unwrap();
        let all = pow_recent_from(&c, 50).unwrap();
        let rows = all.as_array().unwrap();
        assert_eq!(rows.iter().map(|r| r["object_id"].as_str().unwrap()).collect::<Vec<_>>(), vec!["5-50834", "2-80042", "2-223"]);
        assert_eq!(rows[0]["struct_type"], "Planetary Defense Cannon");
        assert_eq!(rows[0]["owner_id"], Value::Null, "an empty owner is absent");
        assert_eq!(rows[0]["duration_ms"], 8.6);
        assert_eq!(rows[1]["owner_id"], "1-271");
        assert_eq!(rows[2]["iterations"], Value::Null);
        assert_eq!(pow_recent_from(&c, 2).unwrap().as_array().unwrap().len(), 2);
        assert_eq!(pow_recent_from(&c, 0).unwrap().as_array().unwrap().len(), 1, "a limit is at least one row");
    }
}
