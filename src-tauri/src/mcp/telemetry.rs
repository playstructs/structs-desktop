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
use crate::mcp::board_feed;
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
    pub difficulty_target: u64,
    pub duration_ms: f64,
    pub iterations: Option<u64>,
    pub hashrate: Option<f64>,
    pub struct_type: Option<String>,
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
CREATE INDEX IF NOT EXISTS idx_tx_ctx ON tx_attempts(context, ts_ms);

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
  struct_type       TEXT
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
  detail    TEXT
);
CREATE INDEX IF NOT EXISTS idx_grass_ts  ON grass_events(ts_ms);
CREATE INDEX IF NOT EXISTS idx_grass_cat ON grass_events(category, ts_ms);

-- UI interactions: which control, in which window, on which page. Labels and
-- identities only — never field VALUES, so this can never capture what someone
-- typed (addresses, amounts, names).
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
    // Schema version for future migrations (0 = fresh; 1 = current layout).
    let ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if ver < 1 {
        conn.pragma_update(None, "user_version", 1)?;
    }
    Ok(conn)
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

fn apply_batch(conn: &Connection, batch: Vec<Msg>) -> Result<(), rusqlite::Error> {
    conn.execute_batch("BEGIN")?;
    let res = (|| -> Result<(), rusqlite::Error> {
        for msg in batch {
            match msg {
                Msg::Event(e) => {
                    conn.execute(
                        "INSERT INTO events (ts_ms, component, severity, message, kv) VALUES (?1,?2,?3,?4,?5)",
                        rusqlite::params![e.ts_ms, e.component, e.severity, e.message, e.kv],
                    )?;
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
                        "INSERT INTO grass_events (ts_ms, category, subject, detail) VALUES (?1,?2,?3,?4)",
                        rusqlite::params![g.ts_ms, g.category, g.subject, g.detail],
                    )?;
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
                        "INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, iterations, hashrate, struct_type)
                         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                        rusqlite::params![
                            p.ts_ms, p.object_id, p.task_type, p.engine, p.difficulty as i64,
                            p.difficulty_target as i64, p.duration_ms,
                            p.iterations.map(|v| v as i64), p.hashrate, p.struct_type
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

fn sweep_retention(conn: &Connection, now: f64) -> Result<(), rusqlite::Error> {
    let cutoff = now - RETENTION_MS;
    // Time is the real bound; every stream gets the same window.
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

/// `tlog` that also lands in the Team Ops board feed so the player sees it.
/// Warn maps to a Notice entry, Error to Important (which keeps the existing
/// consent-gated auto-open behavior in `board_feed::push`).
pub fn tlog_feed(app: &tauri::AppHandle, component: &'static str, sev: Sev, msg: impl AsRef<str>) {
    let m = msg.as_ref().to_string();
    tlog(component, sev, &m);
    let feed_sev = match sev {
        Sev::Error => board_feed::Severity::Important,
        Sev::Warn => board_feed::Severity::Notice,
        _ => board_feed::Severity::Info,
    };
    board_feed::push(app, feed_sev, component, m);
}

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
    }));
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
    record_pow_solve(PowSolveRow {
        ts_ms: now_millis(),
        object_id: snap.object_id.clone(),
        task_type: snap.task_type.clone().unwrap_or_default(),
        engine,
        difficulty: snap.result_difficulty,
        difficulty_target: snap.difficulty_target,
        duration_ms,
        iterations: Some(snap.iterations),
        hashrate: Some(snap.estimated_hashrate),
        struct_type,
    });
}

// ── Query API (read-only; call via spawn_blocking from async contexts) ──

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
pub fn tx_attempts_recent(limit: usize) -> Result<Vec<Value>, String> {
    let conn = open_read()?;
    let mut stmt = conn
        .prepare(
            "SELECT ts_ms, context, action, player_id, attempt, outcome,
                    tx_hash, code, raw_error, translated, duration_ms
             FROM tx_attempts ORDER BY id DESC LIMIT ?1",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([limit.min(200) as i64], |r| {
            Ok(serde_json::json!({
                "ts_ms": r.get::<_, f64>(0)?,
                "context": r.get::<_, String>(1)?,
                "action": r.get::<_, String>(2)?,
                "player_id": r.get::<_, Option<String>>(3)?,
                "attempt": r.get::<_, i64>(4)?,
                "outcome": r.get::<_, String>(5)?,
                "tx_hash": r.get::<_, Option<String>>(6)?,
                "code": r.get::<_, Option<i64>>(7)?,
                "raw_error": r.get::<_, Option<String>>(8)?,
                "translated": r.get::<_, Option<String>>(9)?,
                "duration_ms": r.get::<_, Option<f64>>(10)?,
            }))
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    Ok(rows)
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
