//! One `status()`: the machine's verdict, said the same way by System's
//! Health, the rail, the menu bar, the HUD, `GET /health` and the agent's
//! `structs_system status` (MODEL §3 System, §6.4; Y1 note 1).
//!
//! * **Parts.** Twelve machine parts, each read from the module that owns
//!   it: Clock (the block and the sync tick), Relay 1 (the node we transact
//!   through), Relay 2 (the guild server), Sensor feed (the event stream),
//!   Snapshot, Signer (the queue), Signer link (the round-trip to the game
//!   window's keys), Work (proofs), Cluster, Comms, Agent, Build. A
//!   part the app has nothing to say about (no cluster, Comms never opened,
//!   no update check yet) is absent, never invented.
//! * **The worst part wins.** Each part is OK, Degraded (it is down and its
//!   fallback carries the work: relay 2 stalls, reads move to relay 1) or
//!   Stopped (work it carries has stopped: the signer link is silent, so no
//!   write lands). The verdict is the worst state; its words name the parts
//!   in that state (`Degraded · relay 2`). Prior art: a status page's
//!   component states (operational, degraded, outage).
//! * **Kept.** [`start`] recomputes every few seconds, emits
//!   `AppEvent::StatusChanged` when the verdict or a part's state moves, and
//!   writes a telemetry `events` row (component `status`) once a minute and
//!   on every change — Health's Verdict lane, which a Stopped shorter than a
//!   minute still reaches.
//!
//! Orders are not parts: a loop that is overdue, wedged or failing is its
//! Order's state (the Orders band) and Damage control's line; the watchdog's
//! lists stay in the detail (`health_json`).

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, OnceLock};

use crate::hasher::types::now_millis;
use crate::mcp::telemetry::{Sev, StatusRow};

// ── The verdict ─────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Ok,
    Degraded,
    Stopped,
}

impl Verdict {
    /// The wire word (`ok`, `degraded`, `stopped`).
    pub fn as_str(self) -> &'static str {
        match self {
            Verdict::Ok => "ok",
            Verdict::Degraded => "degraded",
            Verdict::Stopped => "stopped",
        }
    }
    /// The word a person reads (`OK`, `Degraded`, `Stopped`).
    pub fn word(self) -> &'static str {
        match self {
            Verdict::Ok => "OK",
            Verdict::Degraded => "Degraded",
            Verdict::Stopped => "Stopped",
        }
    }
}

/// One machine part as Health draws it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Part {
    pub key: &'static str,
    pub name: &'static str,
    /// Health's card: `relays` (Clock and relays), `work` (Writes and work),
    /// `uplink`.
    pub group: &'static str,
    pub state: Verdict,
    /// `state.word()`, so a window reads the word rather than deciding it.
    pub word: &'static str,
    /// What it says, a segment each (`block 2,591,340`, `3 queued`).
    pub words: Vec<String>,
    /// When it entered a state that is not OK.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub since_ms: Option<f64>,
    /// A clock time the window draws after the words (`last call · 07:13`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_ms: Option<f64>,
}

impl Part {
    fn new(key: &'static str, name: &'static str, group: &'static str, state: Verdict, words: Vec<String>) -> Part {
        Part { key, name, group, state, word: state.word(), words, since_ms: None, at_ms: None }
    }
    fn at(mut self, at_ms: Option<f64>) -> Part {
        self.at_ms = at_ms;
        self
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Status {
    pub verdict: Verdict,
    /// `verdict.word()`.
    pub word: &'static str,
    /// The parts in the verdict's state, by name (`relay 2`); empty when OK.
    pub words: String,
    /// The sentence the menu bar's first row and the pet say
    /// (`System degraded · relay 2`, `System OK`).
    pub line: String,
    pub ok: usize,
    pub of: usize,
    /// `11 of 12 OK`.
    pub ok_of: String,
    pub parts: Vec<Part>,
    pub at_ms: f64,
}

impl Status {
    /// What changes a window's picture: the verdict and every part's state.
    pub fn key(&self) -> String {
        let mut k = self.verdict.as_str().to_string();
        for p in &self.parts {
            k.push('|');
            k.push_str(p.key);
            k.push(':');
            k.push_str(p.state.as_str());
        }
        k
    }
    /// The part under `key`, if present.
    pub fn part(&self, key: &str) -> Option<&Part> {
        self.parts.iter().find(|p| p.key == key)
    }
}

/// A part's name inside a sentence: `Relay 2` → `relay 2`.
fn lower_first(name: &str) -> String {
    let mut c = name.chars();
    match c.next() {
        Some(f) => f.to_lowercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

/// The worst part wins. Pure.
pub fn verdict_of(parts: Vec<Part>, at_ms: f64) -> Status {
    let verdict = parts.iter().map(|p| p.state).max().unwrap_or(Verdict::Ok);
    let words = if verdict == Verdict::Ok {
        String::new()
    } else {
        parts.iter().filter(|p| p.state == verdict).map(|p| lower_first(p.name)).collect::<Vec<_>>().join(", ")
    };
    let line = if words.is_empty() {
        format!("System {}", verdict.word())
    } else {
        format!("System {} \u{b7} {words}", lower_first(verdict.word()))
    };
    let of = parts.len();
    let ok = parts.iter().filter(|p| p.state == Verdict::Ok).count();
    Status { verdict, word: verdict.word(), words, line, ok, of, ok_of: format!("{ok} of {of} OK"), parts, at_ms }
}

// ── What the parts read ─────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
pub enum Comms {
    #[default]
    Never,
    Connected,
    Reconnecting,
    Connecting,
    NotConnected,
}

/// Everything the twelve parts are judged on, read once. Plain data, so the
/// rule is testable without an app.
#[derive(Clone, Debug, Default)]
pub struct Inputs {
    pub now_ms: f64,
    /// Long enough since launch that silence means something.
    pub past_grace: bool,
    // Clock
    pub live_head: u64,
    pub synced: bool,
    pub sync_stalled: bool,
    pub sync_age_ms: f64,
    // Relay 1: the node we transact through
    pub node_lag: Option<u64>,
    pub node_stalled: bool,
    /// The node's head could not be read several times in a row.
    pub node_unanswered: bool,
    // Game rules: Some((the chain's release, this app's)) once read, and how
    // long ago the chain last took a daily step of ours.
    pub rules: Option<(String, String)>,
    pub step_landed_ms: Option<f64>,
    // Relay 2: the guild server
    pub reads_on_node: bool,
    pub relay2_failover_recent: bool,
    pub guild_login_failing: bool,
    pub guild_reads_minute: Option<u64>,
    // Sensor feed
    pub feed_native: bool,
    pub feed_connected: bool,
    pub feed_last_age_s: Option<u64>,
    // Snapshot
    pub snapshot_age_ms: Option<f64>,
    pub snapshot_trusted: bool,
    /// How long the read that replaces it has been running.
    pub snapshot_reading_ms: Option<f64>,
    // Signer
    pub queued: usize,
    pub signer_paused: bool,
    pub native_fallback_recent: bool,
    // Signer link
    pub link_down: bool,
    pub link_saturated: bool,
    pub link_silent_ms: u64,
    pub link_ever: bool,
    // Work
    pub hash_enabled: bool,
    pub hash_running: usize,
    pub hash_hps: f64,
    pub gpu_available: bool,
    pub gpu_preferred: bool,
    // Cluster: Some((in sync, pherals)) when the player is in one
    pub cluster: Option<(bool, usize)>,
    pub comms: Comms,
    pub agent_last_ms: Option<f64>,
    // Build: Some((available, publishing, latest)) once checked
    pub build: Option<(bool, bool, String)>,
}

/// Sensor feed silent this long is down (the webview tap carries it).
const FEED_SILENT_S: u64 = 90;

/// A whole-galaxy read past this is no longer "starting".
const SNAPSHOT_READ_MS: f64 = 12.0 * 60_000.0;

/// `3 s`, `14 min`, `1.5 h` (Health's durations). Pure.
pub fn dur(ms: f64) -> String {
    let s = (ms / 1000.0).max(0.0).round() as u64;
    if s < 60 {
        format!("{s} s")
    } else if s < 3600 {
        format!("{} min", (s as f64 / 60.0).round() as u64)
    } else {
        let tenths = (s as f64 / 360.0).round() / 10.0;
        if tenths.fract() == 0.0 {
            format!("{} h", tenths as u64)
        } else {
            format!("{tenths:.1} h")
        }
    }
}

fn plural(n: u64, one: &str, many: &str) -> String {
    format!("{} {}", crate::mcp::ticket::fmt_block(n), if n == 1 { one } else { many })
}

/// `12.4 MH/s`, `120 MH/s`.
fn mhs(hps: f64) -> String {
    let mh = hps / 1e6;
    if mh >= 100.0 {
        format!("{} MH/s", crate::mcp::ticket::fmt_block(mh.round() as u64))
    } else {
        format!("{mh:.1} MH/s")
    }
}

/// The twelve parts. Pure: the rule lives here and nowhere else.
pub fn parts_of(i: &Inputs) -> Vec<Part> {
    use Verdict::*;
    let mut out = Vec::new();

    // Clock: the block and the sync tick. A stalled tick starves every loop.
    let mut clock = vec![if i.live_head > 0 { format!("block {}", crate::mcp::ticket::fmt_block(i.live_head)) } else { "no block yet".into() }];
    let clock_state = if i.synced && i.sync_stalled {
        clock.push(format!("stalled {}", dur(i.sync_age_ms)));
        Stopped
    } else {
        if !i.synced {
            clock.push("no sync yet".into());
        }
        Ok
    };
    out.push(Part::new("clock", "Clock", "relays", clock_state, clock).at(Some(i.now_ms)));

    // Relay 1: every write goes to this node and nothing carries it. The
    // lag itself is judged here, not only the flag the minute poll settles:
    // past `lag_blocks` writes land late (Degraded), past `stall_blocks`
    // they do not land (Stopped). A node that stopped answering its head
    // is Degraded: there is no lag to read and no proof writes fail.
    use crate::mcp::chain_health::{lag_blocks, stall_blocks};
    let behind = |l: u64| plural(l, "block behind", "blocks behind");
    let r1 = match i.node_lag {
        Some(l) if i.node_stalled || l > stall_blocks() => Part::new("relay1", "Relay 1", "relays", Stopped, vec!["stalled".into(), behind(l)]),
        Some(l) if l > lag_blocks() => Part::new("relay1", "Relay 1", "relays", Degraded, vec!["behind".into(), behind(l)]),
        Some(l) => Part::new("relay1", "Relay 1", "relays", Ok, vec![behind(l)]),
        None if i.node_stalled => Part::new("relay1", "Relay 1", "relays", Stopped, vec!["stalled".into()]),
        None if i.node_unanswered && i.past_grace => Part::new("relay1", "Relay 1", "relays", Degraded, vec!["not answering".into()]),
        None => Part::new("relay1", "Relay 1", "relays", Ok, vec!["no head read".into()]),
    };
    out.push(r1);

    // Game rules: the release the chain runs against the one this app plays
    // by. A new release has changed the proofs before, and then nothing lands
    // while every other part looks well: it is Stopped until a step of ours is
    // seen to land all the same.
    if let Some((chain, ours)) = &i.rules {
        let v = |x: &str| format!("v{}", x.trim_start_matches('v'));
        let same = v(chain) == v(ours);
        let landing = i.step_landed_ms.is_some_and(|ms| ms < 86_400_000.0);
        let state = if same { Ok } else if landing || !crate::mirror::epoch::release_differs(chain, ours) { Degraded } else { Stopped };
        let mut words = vec![if same { v(chain) } else { format!("the chain runs {}", v(chain)) }];
        if !same {
            words.push(format!("this app plays {}", v(ours)));
            if i.build.as_ref().is_some_and(|b| b.0) {
                words.push("update ready".into());
            }
        }
        out.push(Part::new("rules", "Game rules", "relays", state, words));
    }

    // Relay 2: the guild server. When it fails, reads move to relay 1.
    let r2 = if i.relay2_failover_recent {
        Part::new("relay2", "Relay 2", "relays", Degraded, vec!["stalled".into(), "reads on relay 1".into()])
    } else if i.guild_login_failing {
        Part::new("relay2", "Relay 2", "relays", Degraded, vec!["login failing".into(), "reads on relay 1".into()])
    } else if i.reads_on_node {
        Part::new("relay2", "Relay 2", "relays", Ok, vec!["skipped".into(), "reads on relay 1".into()])
    } else {
        let words = match i.guild_reads_minute {
            Some(n) => vec![plural(n, "read this minute", "reads this minute")],
            None => vec![],
        };
        Part::new("relay2", "Relay 2", "relays", Ok, words)
    };
    out.push(r2);

    // Sensor feed: the event stream; the game window's tap carries it while
    // ours is down.
    let feed = if !i.feed_native {
        Part::new("sensor", "Sensor feed", "relays", Ok, vec!["game window".into()])
    } else if !i.feed_connected {
        if i.past_grace {
            Part::new("sensor", "Sensor feed", "relays", Degraded, vec!["silent".into()])
        } else {
            Part::new("sensor", "Sensor feed", "relays", Ok, vec!["connecting".into()])
        }
    } else {
        match i.feed_last_age_s {
            Some(a) if a > FEED_SILENT_S => Part::new("sensor", "Sensor feed", "relays", Degraded, vec![format!("silent {}", dur(a as f64 * 1000.0))]),
            Some(a) => Part::new("sensor", "Sensor feed", "relays", Ok, vec![format!("last frame {} ago", dur(a as f64 * 1000.0))]),
            None => Part::new("sensor", "Sensor feed", "relays", Ok, vec!["no frame yet".into()]),
        }
    };
    out.push(feed);

    // Snapshot: too old to trust, per-object reads carry the load.
    if let Some(age) = i.snapshot_age_ms {
        // The first whole-galaxy read after a launch takes about five minutes: that is starting, not failing.
        let reading = !i.snapshot_trusted && i.snapshot_reading_ms.is_some_and(|ms| ms < SNAPSHOT_READ_MS);
        let state = if !i.snapshot_trusted && i.past_grace && !reading { Degraded } else { Ok };
        let mut words = vec![format!("{} old", dur(age))];
        if reading {
            words.push("reading again".into());
        }
        out.push(Part::new("snapshot", "Snapshot", "relays", state, words));
    }

    // Signer: the queue. Native signing without its key falls back to the
    // game window.
    let mut signer = vec![if i.signer_paused { "paused".into() } else { format!("{} queued", crate::mcp::ticket::fmt_block(i.queued as u64)) }];
    let signer_state = if i.native_fallback_recent {
        signer.push("key not loaded".into());
        Degraded
    } else {
        Ok
    };
    out.push(Part::new("signer", "Signer", "work", signer_state, signer));

    // Signer link: the round-trip every write of the game window's keys takes.
    let link = if i.link_down && i.past_grace {
        Part::new("link", "Signer link", "work", Stopped, vec![format!("silent {}", dur(i.link_silent_ms as f64))])
    } else if i.link_saturated && i.past_grace {
        Part::new("link", "Signer link", "work", Stopped, vec!["saturated".into()])
    } else if !i.link_ever {
        Part::new("link", "Signer link", "work", Ok, vec!["no answer yet".into()])
    } else {
        Part::new("link", "Signer link", "work", Ok, vec![format!("answered {} ago", dur(i.link_silent_ms as f64))])
    };
    out.push(link);

    // Work: proofs. A GPU asked for and missing leaves the CPU carrying it.
    let work = if !i.hash_enabled {
        Part::new("work", "Work", "work", Ok, vec!["off".into()])
    } else if i.hash_running == 0 {
        Part::new("work", "Work", "work", Ok, vec!["idle".into()])
    } else {
        let engine = if i.gpu_available { "GPU" } else { "CPU" };
        let state = if i.gpu_preferred && !i.gpu_available { Degraded } else { Ok };
        Part::new("work", "Work", "work", state, vec![engine.into(), mhs(i.hash_hps)])
    };
    out.push(work);

    if let Some((in_sync, pherals)) = i.cluster {
        // The Work room's words for the same state: IN SYNC with N in the
        // Cluster, or ALONE. ("Pheral" is this code's word, never a screen's.)
        let words = if in_sync { vec!["in sync".into(), format!("{} in the cluster", crate::mcp::ticket::fmt_block(pherals as u64))] } else { vec!["alone".into()] };
        out.push(Part::new("cluster", "Cluster", "work", Ok, words));
    }

    let comms = match i.comms {
        Comms::Never => None,
        Comms::Connected => Some("connected"),
        Comms::Reconnecting => Some("reconnecting"),
        Comms::Connecting => Some("connecting"),
        Comms::NotConnected => Some("not connected"),
    };
    if let Some(w) = comms {
        out.push(Part::new("comms", "Comms", "uplink", Ok, vec![w.into()]));
    }

    out.push(match i.agent_last_ms {
        Some(t) => Part::new("agent", "Agent", "uplink", Ok, vec!["last call".into()]).at(Some(t)),
        None => Part::new("agent", "Agent", "uplink", Ok, vec!["no call yet".into()]),
    });

    if let Some((available, publishing, latest)) = &i.build {
        let mut words = vec![if *available { format!("update {latest}") } else { "current".into() }];
        if *publishing {
            words.push("next build publishing".into());
        }
        out.push(Part::new("build", "Build", "uplink", Ok, words));
    }
    out
}

/// Stamp each sick part with when it fell into its state (`since` remembers
/// the last state per part). Pure over `since`.
pub fn stamp(parts: &mut [Part], since: &mut HashMap<&'static str, (Verdict, f64)>, now: f64) {
    for p in parts.iter_mut() {
        let e = since.entry(p.key).or_insert((p.state, now));
        if e.0 != p.state {
            *e = (p.state, now);
        }
        p.since_ms = (p.state != Verdict::Ok).then_some(e.1);
    }
}

// ── Reading the app ─────────────────────────────────────────────────────────

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
static SINCE: LazyLock<Mutex<HashMap<&'static str, (Verdict, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static LAST: LazyLock<Mutex<Option<Status>>> = LazyLock::new(|| Mutex::new(None));

/// Counters that only grow (relay 2 failovers, native-signer fallbacks): when
/// each last grew, so "recent" can be judged.
#[derive(Default)]
struct Grown {
    seen: Option<u64>,
    at_ms: f64,
}
impl Grown {
    /// True when the count grew within `window_ms` of `now`. The first
    /// reading only sets the baseline.
    fn recent(&mut self, count: u64, now: f64, window_ms: f64) -> bool {
        match self.seen {
            Some(prev) if count > prev => self.at_ms = now,
            _ => {}
        }
        self.seen = Some(count);
        self.at_ms > 0.0 && now - self.at_ms <= window_ms
    }
}
const RECENT_MS: f64 = 5.0 * 60_000.0;
static FAILOVERS: LazyLock<Mutex<Grown>> = LazyLock::new(|| Mutex::new(Grown::default()));
static FALLBACKS: LazyLock<Mutex<Grown>> = LazyLock::new(|| Mutex::new(Grown::default()));

/// The game window's own queue length (`None` = it did not answer), and when read.
static WEBVIEW_QUEUED: LazyLock<Mutex<(Option<usize>, f64)>> = LazyLock::new(|| Mutex::new((None, 0.0)));
/// The last update check: `(available, publishing, latest)`, and when.
static BUILD: LazyLock<Mutex<(Option<(bool, bool, String)>, f64)>> = LazyLock::new(|| Mutex::new((None, 0.0)));
static BUILD_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
const QUEUE_EVERY_MS: f64 = 15_000.0;
const BUILD_EVERY_MS: f64 = 30.0 * 60_000.0;

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

fn read_inputs() -> Inputs {
    let now = now_millis();
    let w = crate::mcp::watchdog::watch();
    let chain = crate::mcp::chain_health::status();
    let verify = crate::mcp::verify::health();
    let ga = crate::mcp::guild_auth::health();
    let grass = crate::mcp::grass_native::health();
    let bridge = crate::mcp::vplayer_bridge::health();
    let hash = crate::hasher::config_snapshot();

    let failovers = verify["failovers_to_lcd"].as_u64().unwrap_or(0);
    let fallbacks = bridge.pointer("/native_signer/fallbacks_to_webview").and_then(|v| v.as_u64()).unwrap_or(0);
    let login_failing = ga["last_error"].as_str().is_some_and(|e| !e.is_empty())
        && ga["logins_failed"].as_u64().unwrap_or(0) > 0
        && ga["last_login_age_s"].as_u64().map_or(true, |a| a > 600);

    let (hash_running, hash_hps) = APP
        .get()
        .and_then(|app| {
            use tauri::Manager;
            app.try_state::<Arc<crate::hasher::types::TaskRegistry>>().map(|reg| {
                let mut n = 0usize;
                let mut hps = 0.0;
                for e in reg.tasks.iter() {
                    let s = e.value().snapshot();
                    if s.status == "running" {
                        n += 1;
                        hps += s.estimated_hashrate.max(0.0) * 1000.0;
                    }
                }
                (n, hps)
            })
        })
        .unwrap_or((0, 0.0));

    let crews = crate::mcp::crew::all();
    let cluster = (!crews.is_empty()).then(|| (crate::mcp::crew_work::get().enabled, crate::mcp::crew_submit::pherals().len()));

    let comms = {
        let snap = crate::matrix::session::snapshot();
        let phases: Vec<String> = snap["identities"]
            .as_object()
            .map(|m| m.values().filter_map(|v| v["phase"].as_str().map(String::from)).collect())
            .unwrap_or_default();
        if phases.is_empty() {
            Comms::Never
        } else if phases.iter().any(|p| p == "live" || p == "idle") {
            Comms::Connected
        } else if phases.iter().any(|p| p == "stalled") {
            Comms::Reconnecting
        } else if phases.iter().any(|p| p == "connecting") {
            Comms::Connecting
        } else {
            Comms::NotConnected
        }
    };

    let relay2_failover_recent = lock(&FAILOVERS).recent(failovers, now, RECENT_MS);
    let native_fallback_recent = lock(&FALLBACKS).recent(fallbacks, now, RECENT_MS);
    let webview_queued = lock(&WEBVIEW_QUEUED).0.unwrap_or(0);
    let build = lock(&BUILD).0.clone();

    Inputs {
        now_ms: now,
        past_grace: w.past_bridge_grace,
        live_head: chain["live_head"].as_u64().unwrap_or(0),
        synced: w.synced,
        sync_stalled: w.sync_stalled,
        sync_age_ms: w.sync_age_ms,
        node_lag: chain["lag"].as_u64(),
        node_stalled: chain["stalled"].as_bool().unwrap_or(false),
        node_unanswered: chain["unanswered"].as_bool().unwrap_or(false),
        rules: {
            let e = crate::mirror::epoch::current();
            e.chain.map(|c| (c, e.mirror))
        },
        step_landed_ms: crate::hasher::step_landed_ago_ms(),
        reads_on_node: verify["source"].as_str() == Some("lcd"),
        relay2_failover_recent,
        guild_login_failing: login_failing,
        guild_reads_minute: Some(crate::mcp::guild_api::request_stats().1),
        feed_native: grass["mode"].as_str() != Some("webview"),
        feed_connected: grass["connected"].as_bool().unwrap_or(false),
        feed_last_age_s: grass["last_msg_age_s"].as_u64(),
        snapshot_age_ms: crate::mcp::perception::with_snapshot(|s| s.age_ms()),
        snapshot_trusted: verify["snapshot_trusted"].as_bool().unwrap_or(false),
        snapshot_reading_ms: crate::mcp::perception::refreshing_for_ms(),
        queued: crate::mcp::tx_gate::queued_total() + webview_queued,
        signer_paused: crate::mcp::order_book::signer_paused(),
        native_fallback_recent,
        link_down: bridge["down"].as_bool().unwrap_or(false),
        link_saturated: bridge["client_saturated"].as_bool().unwrap_or(false),
        link_silent_ms: bridge["silent_ms"].as_u64().unwrap_or(0),
        link_ever: bridge["ever_responded"].as_bool().unwrap_or(false),
        hash_enabled: hash["enabled"].as_bool().unwrap_or(true),
        hash_running,
        hash_hps,
        gpu_available: hash["gpu_available"].as_bool().unwrap_or(false),
        gpu_preferred: hash["engine_pref"].as_str() == Some("gpu"),
        cluster,
        comms,
        agent_last_ms: crate::mcp::tools::board_pages::agent_last_call_ms().map(|t| t as f64),
        build,
    }
}

/// The machine's verdict now. The one function every surface reads.
pub fn status() -> Status {
    let i = read_inputs();
    let mut parts = parts_of(&i);
    stamp(&mut parts, &mut lock(&SINCE), i.now_ms);
    let s = verdict_of(parts, i.now_ms);
    *lock(&LAST) = Some(s.clone());
    s
}

/// The last verdict when it is a few seconds old, else a fresh one: for a
/// caller that reads often (the menu bar, the pet).
pub fn current() -> Status {
    if let Some(s) = lock(&LAST).clone() {
        if now_millis() - s.at_ms < 10_000.0 {
            return s;
        }
    }
    status()
}

/// `GET /health`, the agent's `structs_system status` and the board's
/// `mcp_health`: the watchdog's detail with the one verdict on top
/// (`status`: `ok` · `degraded` · `stopped`; `verdict`: the whole Status).
pub fn health_json() -> Value {
    let s = status();
    let mut h = crate::mcp::watchdog::health_snapshot();
    if let Some(obj) = h.as_object_mut() {
        obj.insert("status".into(), json!(s.verdict.as_str()));
        obj.insert("verdict".into(), serde_json::to_value(&s).unwrap_or(Value::Null));
    }
    h
}

/// Re-read what only an await can read: the node's head (once a minute, in
/// the background: Relay 1's lag and verdict are this loop's to keep, not a
/// work pass's), the game window's queue (every 15 s) and the update check
/// (every 30 min, in the background).
async fn refresh(app: &tauri::AppHandle) {
    crate::mcp::chain_health::poll_in_background(app);
    let now = now_millis();
    let stale = now - lock(&WEBVIEW_QUEUED).1 > QUEUE_EVERY_MS;
    if stale {
        let q = crate::mcp::txq_bridge::queued_len(app).await;
        *lock(&WEBVIEW_QUEUED) = (q, now_millis());
    }
    let due = now - lock(&BUILD).1 > BUILD_EVERY_MS;
    if due && !BUILD_IN_FLIGHT.swap(true, Ordering::SeqCst) {
        tauri::async_runtime::spawn(async {
            let got = crate::updater::check_for_update().await;
            let mut b = lock(&BUILD);
            b.1 = now_millis();
            if let Ok(u) = got {
                b.0 = Some((u.available, u.publishing, u.latest_version));
            }
            drop(b);
            BUILD_IN_FLIGHT.store(false, Ordering::SeqCst);
        });
    }
}

// ── Kept: the change event and the minute row ───────────────────────────────

/// Decides which verdict rows to keep: one each minute, and one on every
/// change of verdict or part state.
#[derive(Default)]
pub struct Recorder {
    minute: Option<i64>,
    key: Option<String>,
}

impl Recorder {
    pub fn row(&mut self, s: &Status) -> Option<StatusRow> {
        let minute = (s.at_ms / 60_000.0).floor() as i64;
        let key = s.key();
        let changed = self.key.as_deref() != Some(key.as_str());
        let new_minute = self.minute != Some(minute);
        if !changed && !new_minute {
            return None;
        }
        self.minute = Some(minute);
        self.key = Some(key);
        Some(row_of(s))
    }
}

/// A verdict as its telemetry row. Pure.
pub fn row_of(s: &Status) -> StatusRow {
    let message = if s.words.is_empty() {
        format!("{} \u{b7} {}", s.word, s.ok_of)
    } else {
        format!("{} \u{b7} {} \u{b7} {}", s.word, s.words, s.ok_of)
    };
    let sick: Vec<Value> = s
        .parts
        .iter()
        .filter(|p| p.state != Verdict::Ok)
        .map(|p| json!({ "key": p.key, "state": p.state.as_str(), "since_ms": p.since_ms }))
        .collect();
    StatusRow {
        ts_ms: s.at_ms,
        severity: match s.verdict {
            Verdict::Ok => Sev::Info,
            Verdict::Degraded => Sev::Notice,
            Verdict::Stopped => Sev::Warn,
        },
        message,
        kv: json!({ "verdict": s.verdict.as_str(), "words": s.words, "ok": s.ok, "of": s.of, "sick": sick }),
    }
}

const TICK_MS: u64 = 5_000;

/// Bind the app and keep the verdict: recompute every few seconds, emit
/// `StatusChanged` on a change (and refresh the menu bar), write the
/// minute row. Call once at setup.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app.clone());
    tauri::async_runtime::spawn(async move {
        let mut rec = Recorder::default();
        let mut shown: Option<String> = None;
        loop {
            refresh(&app).await;
            let s = status();
            let key = s.key();
            if shown.as_deref() != Some(key.as_str()) {
                shown = Some(key);
                let _ = crate::mcp::events::emit(
                    &app,
                    crate::mcp::events::AppEvent::StatusChanged(serde_json::to_value(&s).unwrap_or(Value::Null)),
                );
                crate::mcp::companion::push(&app);
            }
            if let Some(row) = rec.row(&s) {
                crate::mcp::telemetry::record_status(row);
            }
            tokio::time::sleep(std::time::Duration::from_millis(TICK_MS)).await;
        }
    });
}

/// The verdict and its parts (`Status`), for Health, the HUD and the strip.
#[tauri::command]
pub async fn mcp_status(app: tauri::AppHandle) -> Result<Value, String> {
    let _ = APP.set(app.clone());
    refresh(&app).await;
    serde_json::to_value(status()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::chain_health::{lag_blocks, stall_blocks};

    /// CANON's machine at 07:13: every part OK but relay 2, which stalled at
    /// 02:30 and left its reads to relay 1.
    fn canon() -> Inputs {
        Inputs {
            now_ms: 1_000_000_000.0,
            past_grace: true,
            live_head: 2_591_340,
            synced: true,
            sync_age_ms: 4_000.0,
            node_lag: Some(0),
            relay2_failover_recent: true,
            feed_native: true,
            feed_connected: true,
            feed_last_age_s: Some(3),
            snapshot_age_ms: Some(14.0 * 60_000.0),
            snapshot_trusted: true,
            queued: 3,
            link_ever: true,
            link_silent_ms: 1_000,
            hash_enabled: true,
            hash_running: 2,
            hash_hps: 12.4e6,
            gpu_available: true,
            cluster: Some((true, 14)),
            comms: Comms::Connected,
            agent_last_ms: Some(999_000_000.0),
            build: Some((false, false, "0.1.431".into())),
            ..Inputs::default()
        }
    }

    #[test]
    fn relay_2_down_with_relay_1_carrying_is_degraded() {
        let s = verdict_of(parts_of(&canon()), 0.0);
        assert_eq!(s.verdict, Verdict::Degraded);
        assert_eq!(s.word, "Degraded");
        assert_eq!(s.words, "relay 2");
        assert_eq!(s.line, "System degraded \u{b7} relay 2");
        let r2 = s.part("relay2").unwrap();
        assert_eq!(r2.words, vec!["stalled", "reads on relay 1"]);
        assert_eq!(s.part("relay1").unwrap().state, Verdict::Ok, "relay 1 carries the reads");
    }

    #[test]
    fn a_chain_on_another_release_is_a_fault_with_its_name() {
        let judge = |chain: &str, landed: Option<f64>| {
            let i = Inputs { relay2_failover_recent: false, rules: Some((chain.into(), "0.24.0".into())), step_landed_ms: landed, ..canon() };
            let s = verdict_of(parts_of(&i), 0.0);
            (s.verdict, s.words.clone(), s.part("rules").unwrap().words.clone())
        };
        assert_eq!(judge("0.24.0", None), (Verdict::Ok, String::new(), vec!["v0.24.0".into()]));
        assert_eq!(judge("v0.25.0", None), (Verdict::Stopped, "game rules".into(), vec!["the chain runs v0.25.0".into(), "this app plays v0.24.0".into()]));
        assert_eq!(judge("0.25.0", Some(60_000.0)).0, Verdict::Degraded, "steps still land");
        assert_eq!(judge("0.24.1", None).0, Verdict::Degraded, "a patch");
    }

    #[test]
    fn eleven_of_twelve_ok() {
        let s = verdict_of(parts_of(&canon()), 0.0);
        assert_eq!(s.of, 12, "{:?}", s.parts.iter().map(|p| p.key).collect::<Vec<_>>());
        assert_eq!(s.ok, 11);
        assert_eq!(s.ok_of, "11 of 12 OK");
        let names: Vec<&str> = s.parts.iter().map(|p| p.name).collect();
        assert_eq!(
            names,
            ["Clock", "Relay 1", "Relay 2", "Sensor feed", "Snapshot", "Signer", "Signer link", "Work", "Cluster", "Comms", "Agent", "Build"]
        );
    }

    #[test]
    fn the_signer_link_down_is_stopped_and_outranks_degraded() {
        let mut i = canon();
        i.link_down = true;
        i.link_silent_ms = 95_000;
        let s = verdict_of(parts_of(&i), 0.0);
        assert_eq!(s.verdict, Verdict::Stopped);
        assert_eq!(s.words, "signer link", "the worst parts name the verdict");
        assert_eq!(s.line, "System stopped \u{b7} signer link");
        assert_eq!(s.part("link").unwrap().words, vec!["silent 2 min"]);
        assert_eq!(s.ok_of, "10 of 12 OK", "relay 2 is still degraded underneath");
    }

    #[test]
    fn a_silent_link_at_launch_is_not_yet_a_dead_one() {
        let mut i = canon();
        i.relay2_failover_recent = false;
        i.past_grace = false;
        i.link_down = true;
        i.feed_connected = false;
        let s = verdict_of(parts_of(&i), 0.0);
        assert_eq!(s.verdict, Verdict::Ok);
        assert_eq!(s.line, "System OK");
        assert_eq!(s.words, "");
    }

    #[test]
    fn each_parts_rule() {
        let base = || {
            let mut i = canon();
            i.relay2_failover_recent = false;
            i
        };
        let judge = |i: &Inputs, key: &str| verdict_of(parts_of(i), 0.0).part(key).cloned().unwrap();
        assert_eq!(verdict_of(parts_of(&base()), 0.0).verdict, Verdict::Ok);
        // The node behind the chain: writes go nowhere.
        let mut i = base();
        i.node_lag = Some(448);
        i.node_stalled = true;
        let p = judge(&i, "relay1");
        assert_eq!((p.state, p.words.clone()), (Verdict::Stopped, vec!["stalled".to_string(), "448 blocks behind".into()]));
        // Behind, but under the stall line: writes land late. The lag alone
        // says so; no flag has to have been settled by anything.
        let mut i = base();
        i.node_lag = Some(lag_blocks() + 1);
        let p = judge(&i, "relay1");
        assert_eq!((p.state, p.words.clone()), (Verdict::Degraded, vec!["behind".to_string(), format!("{} blocks behind", lag_blocks() + 1)]));
        i.node_lag = Some(lag_blocks());
        assert_eq!(judge(&i, "relay1").state, Verdict::Ok);
        // Past the stall line with the flag not yet settled: still Stopped.
        i.node_lag = Some(stall_blocks() + 36);
        i.node_stalled = false;
        let p = judge(&i, "relay1");
        assert_eq!((p.state, p.words.clone()), (Verdict::Stopped, vec!["stalled".to_string(), format!("{} blocks behind", stall_blocks() + 36)]));
        // The node does not answer its head: Degraded once launch is behind us.
        let mut i = base();
        i.node_lag = None;
        i.node_unanswered = true;
        assert_eq!(judge(&i, "relay1").words, vec!["not answering"]);
        assert_eq!(judge(&i, "relay1").state, Verdict::Degraded);
        i.past_grace = false;
        assert_eq!(judge(&i, "relay1").state, Verdict::Ok);
        // A stalled sync tick starves every loop — but only once it has ever run.
        let mut i = base();
        i.sync_stalled = true;
        i.sync_age_ms = 45_000.0;
        assert_eq!(judge(&i, "clock").state, Verdict::Stopped);
        i.synced = false;
        assert_eq!(judge(&i, "clock").state, Verdict::Ok);
        assert_eq!(judge(&i, "clock").words, vec!["block 2,591,340", "no sync yet"]);
        // The feed silent past 90 s: the tap carries it.
        let mut i = base();
        i.feed_last_age_s = Some(95);
        assert_eq!(judge(&i, "sensor").state, Verdict::Degraded);
        assert_eq!(judge(&base(), "sensor").words, vec!["last frame 3 s ago"]);
        // A GPU asked for and missing.
        let mut i = base();
        i.gpu_preferred = true;
        i.gpu_available = false;
        let p = judge(&i, "work");
        assert_eq!((p.state, p.words.clone()), (Verdict::Degraded, vec!["CPU".to_string(), "12.4 MH/s".into()]));
        assert_eq!(judge(&base(), "work").words, vec!["GPU", "12.4 MH/s"]);
        // An untrusted snapshot: per-object reads carry the load.
        let mut i = base();
        i.snapshot_trusted = false;
        assert_eq!(judge(&i, "snapshot").state, Verdict::Degraded);
        // The read that replaces it is under way: starting, until it takes far too long.
        i.snapshot_reading_ms = Some(4.0 * 60_000.0);
        assert_eq!(judge(&i, "snapshot").state, Verdict::Ok);
        assert_eq!(judge(&i, "snapshot").words, vec!["14 min old", "reading again"]);
        i.snapshot_reading_ms = Some(SNAPSHOT_READ_MS);
        assert_eq!(judge(&i, "snapshot").state, Verdict::Degraded);
        assert_eq!(judge(&base(), "snapshot").words, vec!["14 min old"]);
        // Native signing fell back to the game window.
        let mut i = base();
        i.native_fallback_recent = true;
        assert_eq!(judge(&i, "signer").state, Verdict::Degraded);
        assert_eq!(judge(&base(), "signer").words, vec!["3 queued"]);
        // Words Y1 draws.
        assert_eq!(judge(&base(), "cluster").words, vec!["in sync", "14 in the cluster"]);
        let mut i = base();
        i.cluster = Some((false, 14));
        assert_eq!(judge(&i, "cluster").words, vec!["alone"]);
        assert!(!parts_of(&base()).iter().any(|p| p.words.iter().any(|w| w.contains("pheral"))), "an internal word never reaches a screen");
        assert_eq!(judge(&base(), "comms").words, vec!["connected"]);
        assert_eq!(judge(&base(), "link").words, vec!["answered 1 s ago"]);
        assert_eq!(judge(&base(), "relay1").words, vec!["0 blocks behind"]);
        assert_eq!(judge(&base(), "build").words, vec!["current"]);
        assert_eq!(judge(&base(), "agent").at_ms, Some(999_000_000.0));
    }

    /// 2026-12-11: "12 OF 12 OK" beside "Relay 1 · 183 blocks behind". A
    /// lagging node is never counted among the OK parts, the verdict names
    /// it, and the row's figure is the one `mcp_health` carries.
    #[test]
    fn a_node_hundreds_of_blocks_behind_is_never_twelve_of_twelve() {
        let mut i = canon();
        i.relay2_failover_recent = false;
        i.node_lag = Some(stall_blocks() + 1);
        let s = verdict_of(parts_of(&i), 0.0);
        assert_eq!(s.verdict, Verdict::Stopped);
        assert_eq!(s.ok_of, "11 of 12 OK");
        assert_eq!(s.line, "System stopped \u{b7} relay 1");
        i.node_lag = Some(lag_blocks() + 1);
        let s = verdict_of(parts_of(&i), 0.0);
        assert_eq!(s.verdict, Verdict::Degraded);
        assert_eq!(s.line, "System degraded \u{b7} relay 1");
        assert_eq!(s.ok_of, "11 of 12 OK");
    }

    /// The node is read on the status loop's own tick, not only by a work
    /// pass that may not run for minutes.
    #[test]
    fn the_status_loop_reads_the_node_itself() {
        let src = include_str!("status.rs");
        let refresh = src.split("async fn refresh").nth(1).unwrap_or("");
        assert!(refresh.split("\n}\n").next().unwrap_or("").contains("chain_health::poll_in_background"));
    }

    #[test]
    fn an_unknown_part_is_absent_never_invented() {
        let mut i = canon();
        i.cluster = None;
        i.comms = Comms::Never;
        i.build = None;
        i.snapshot_age_ms = None;
        let s = verdict_of(parts_of(&i), 0.0);
        assert_eq!(s.of, 8);
        assert!(s.part("cluster").is_none() && s.part("comms").is_none() && s.part("build").is_none() && s.part("snapshot").is_none());
    }

    #[test]
    fn a_sick_part_says_since_when() {
        let mut since = HashMap::new();
        let mut parts = parts_of(&canon());
        stamp(&mut parts, &mut since, 100.0);
        assert_eq!(parts.iter().find(|p| p.key == "relay2").unwrap().since_ms, Some(100.0));
        assert!(parts.iter().filter(|p| p.key != "relay2").all(|p| p.since_ms.is_none()), "an OK part has no since");
        let mut later = parts_of(&canon());
        stamp(&mut later, &mut since, 500.0);
        assert_eq!(later.iter().find(|p| p.key == "relay2").unwrap().since_ms, Some(100.0), "still the same episode");
    }

    /// The menu bar's `· !` is for Degraded and Stopped only; OK keeps the
    /// Needs-you count (or nothing).
    #[test]
    fn the_tray_title_marks_only_degraded_or_stopped() {
        let title = |i: &Inputs| {
            let s = verdict_of(parts_of(i), 0.0);
            let state = json!({ "trouble": crate::mcp::companion::trouble_of(&s), "needs": 4, "verdict": s.verdict.as_str(), "alpha_today": 140_000_000.0 });
            (crate::mcp::companion::tray_title(&state), crate::mcp::companion::tray_rows(&state).trouble)
        };
        // Y1 note 1: the verdict word, then the day's α net.
        let (t, row) = title(&canon());
        assert_eq!(t.trim(), "Degraded \u{b7} +140g today");
        assert_eq!(row.as_deref(), Some("System degraded \u{b7} relay 2"));
        let mut i = canon();
        i.link_down = true;
        let (t, row) = title(&i);
        assert_eq!(t.trim(), "Stopped \u{b7} +140g today");
        assert_eq!(row.as_deref(), Some("System stopped \u{b7} signer link"));
        let mut i = canon();
        i.relay2_failover_recent = false;
        let (t, row) = title(&i);
        assert_eq!(t.trim(), "+140g today", "OK: the net alone, no mark");
        assert_eq!(row, None);
    }

    /// One row a minute, one more on every change (so a Stopped shorter than
    /// a minute still lands in the Verdict lane), and the rows read back as
    /// they were written.
    #[test]
    fn a_minute_row_is_written() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::mcp::telemetry::TEST_SCHEMA).unwrap();
        let mut rec = Recorder::default();
        let t0 = 60_000.0 * 1_000.0;
        let ok = || {
            let mut i = canon();
            i.relay2_failover_recent = false;
            i
        };
        let mut stopped = ok();
        stopped.link_down = true;
        // 0 s, 5 s, 30 s: one row (the first). 61 s: the next minute. 62 s:
        // Stopped (a change). 64 s: OK again (a change). 70 s: nothing new.
        let seq = [(0.0, ok()), (5_000.0, ok()), (30_000.0, ok()), (61_000.0, ok()), (62_000.0, stopped), (64_000.0, ok()), (70_000.0, ok())];
        for (dt, i) in seq {
            let s = verdict_of(parts_of(&i), t0 + dt);
            if let Some(row) = rec.row(&s) {
                crate::mcp::telemetry::write_status_row(&conn, &row).unwrap();
            }
        }
        let rows = crate::mcp::telemetry::status_rows(&conn, 0.0).unwrap();
        let verdicts: Vec<&str> = rows.iter().map(|r| r["kv"]["verdict"].as_str().unwrap()).collect();
        assert_eq!(verdicts, ["ok", "ok", "stopped", "ok"], "{rows:?}");
        assert_eq!(rows[0]["ts_ms"], t0);
        assert_eq!(rows[2]["message"], "Stopped \u{b7} signer link \u{b7} 11 of 12 OK");
        assert_eq!(rows[2]["severity"], "warn");
        assert_eq!(rows[2]["kv"]["sick"][0]["key"], "link");
        assert_eq!(rows[1]["message"], "OK \u{b7} 12 of 12 OK");
    }

    #[test]
    fn durations_read_as_health_draws_them() {
        assert_eq!(dur(1_000.0), "1 s");
        assert_eq!(dur(59_000.0), "59 s");
        assert_eq!(dur(14.0 * 60_000.0), "14 min");
        assert_eq!(dur(90.0 * 60_000.0), "1.5 h");
        assert_eq!(dur(2.0 * 3_600_000.0), "2 h");
        assert_eq!(mhs(12.4e6), "12.4 MH/s");
        assert_eq!(mhs(1_234e6), "1,234 MH/s");
    }

    /// The verdict reaches every surface through this module only: nothing
    /// else in the app computes one.
    #[test]
    fn no_other_verdict_rule_is_left() {
        let companion = include_str!("companion.rs");
        assert!(!companion.contains("health_snapshot"), "the menu bar reads status(), not the watchdog");
        let server = include_str!("server.rs");
        assert!(server.contains("status::health_json"), "/health serves the one verdict");
        let system = include_str!("tools/system.rs");
        assert!(system.contains("status::health_json"), "the agent's status reads the one verdict");
        let pages = include_str!("tools/board_pages.rs");
        assert!(pages.contains("status::health_json"), "mcp_health reads the one verdict");
    }
}
