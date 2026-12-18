//! One emit path for every event Rust sends to a window.
//!
//! Before this, 15 event names left 14 files through three different calls
//! (`emit`, `emit_to`, `emit_filter`) and the two event bugs on record were
//! both found by a person, not the app: the board window's listeners were
//! silently dead until a capability entry existed, and plain `listen()`
//! received other windows' `emit_to` (the doubled grass stream). Now:
//!
//! * every event is a variant of [`AppEvent`], with its name and its
//!   AUDIENCE (main window, the board family, one named window, or all)
//!   decided here, once;
//! * [`emit`] is the only function that talks to Tauri, applies the audience
//!   through the same per-window filter the board already used (so the
//!   cross-delivery rule lives in one place), and counts what it sent;
//! * every window announces what it listens for (`events_listening`, called
//!   by `frontend/events.js` after its listeners are registered), so
//!   `structs_system status` → `events` shows, per name, how many times it
//!   was emitted and which windows are listening. A name emitted with no
//!   listener anywhere is listed under `unheard` — the class of bug that used
//!   to be invisible.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Emitter, Manager};

use crate::hasher::types::now_millis;

/// Who an event is for.
/// A raid-feed label that names a board card, not a window.
pub const BOARD_CARD_PREFIX: &str = "board:";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Audience {
    /// The game window only.
    Main,
    /// The board family (board, stream, gamestats) plus web viewers.
    Board,
    /// Exactly one named window.
    Window(String),
    /// Every window.
    All,
}

/// Every event Rust sends. Names are the wire strings the windows listen
/// for and are pinned by a test; add a variant, never a bare string.
#[derive(Debug, Clone)]
pub enum AppEvent {
    HashProgress(Value),
    HashComplete(Value),
    /// Primary-player transaction request to the webview signer.
    TxRequest(Value),
    VplayerRequest(Value),
    TxqRequest(Value),
    ForceResync { hard: bool },
    TaskOverrides { max_concurrent: u64 },
    HashEnabled { enabled: bool },
    SyncTick,
    UpdateProgress(f64),
    UpdateReady,
    /// An agent UI directive; `main` decides which window draws it.
    UiDirective { main: bool, directive: Value },
    /// The Console's own events (`grass-event`, `game-stats-update`, …).
    Board { name: &'static str, payload: Value },
    /// A raid window's events, namespaced by its label so two open raid
    /// windows cannot cross-deliver.
    Raid { label: String, name: &'static str, payload: Value },
    /// Comms keeps its `matrix::` namespace; it goes through the same path.
    Matrix { name: String, payload: Value },
    /// The desktop companion's whole state, pushed on a change.
    ///
    /// One event carrying everything rather than a stream of small ones: the
    /// pet is a 225x280 window that redraws in full, and a window that has to
    /// assemble its picture from four events is a window that can show half a
    /// picture.
    Companion(Value),
    /// The Replication card's whole state (queue, incubating, replicants,
    /// room), pushed on every change so a press and a birth both move the
    /// counts without a poll.
    Replication(Value),
    /// The sound system: `sound-config` (the whole JS-facing config, on every
    /// change) and `sound-trace` (cues fired in any window while the designer
    /// is tracing). Every window plays its own cues, so both go everywhere.
    Sound { name: &'static str, payload: Value },
    /// One attributed feed line (`mcp/feed.rs`), new or grown: a line whose
    /// `id` a window already holds replaces it. Board family, which includes
    /// the ⌘K overlay and every Dossier window.
    FeedLine(crate::mcp::feed::FeedLine),
    /// The Needs-you rows changed; `count` is how many (`mcp/needs_you.rs`).
    NeedsYouChanged { count: usize },
    /// An Order was held, resumed, re-set or reverted, or the signer was
    /// paused or resumed (`mcp/order_book.rs`): `reason` says which. Windows
    /// re-read `mcp_orders_status`.
    OrdersChanged { reason: &'static str },
    /// A multi-step Ticket act signed one more step (`mcp/ticket_acts.rs`):
    /// `{key, act, signed, total, msg, block, words, done}` — `Sell · 2 of 4
    /// signed · block N`.
    TicketProgress(Value),
    // P6-S: the B14:3 routing table (notifications.rs). `notify-route` is one
    // firing of a row (`{row, words, target, opens, alert, hud, cue}`): the
    // windows draw its Alert chip / HUD and play its cue. `notify-routes` is
    // the whole table after a change.
    NotifyRoute(Value),
    NotifyRoutes(Value),
    /// 1A: the machine's verdict or a part's state changed (`mcp/status.rs`);
    /// the payload is the whole `Status`. Every window: Command's System,
    /// the game window's HUD, the board family.
    StatusChanged(Value),
    /// r24 B11: whether a contest runs changed (`mcp/contest.rs`); the
    /// payload is `{running: Contest | null}`. Every contest part shows only
    /// while one runs.
    ContestChanged(Value),
}

impl AppEvent {
    pub fn name(&self) -> String {
        match self {
            Self::HashProgress(_) => "hash_progress".into(),
            Self::HashComplete(_) => "hash_complete".into(),
            Self::TxRequest(_) => "mcp_transaction_request".into(),
            Self::VplayerRequest(_) => "structs:vplayer-request".into(),
            Self::TxqRequest(_) => "structs:txq-request".into(),
            Self::ForceResync { .. } => "structs:force-resync".into(),
            Self::TaskOverrides { .. } => "structs:task-overrides".into(),
            Self::HashEnabled { .. } => "structs:hash-enabled".into(),
            Self::SyncTick => "structs://sync-tick".into(),
            Self::UpdateProgress(_) => "structs://update-progress".into(),
            Self::UpdateReady => "structs://update-ready".into(),
            Self::UiDirective { .. } => "mcp_ui_directive".into(),
            Self::Board { name, .. } => (*name).into(),
            Self::Raid { label, name, .. } => format!("{name}::{label}"),
            Self::Matrix { name, .. } => name.clone(),
            Self::Companion(_) => "companion".into(),
            Self::Replication(_) => "replication".into(),
            Self::Sound { name, .. } => (*name).into(),
            Self::FeedLine(_) => "feed-line".into(),
            Self::NeedsYouChanged { .. } => "needs-you-changed".into(),
            Self::OrdersChanged { .. } => "orders-changed".into(),
            Self::TicketProgress(_) => "ticket-progress".into(),
            Self::NotifyRoute(_) => "notify-route".into(),   // P6-S
            Self::NotifyRoutes(_) => "notify-routes".into(), // P6-S
            Self::StatusChanged(_) => "status-changed".into(),
            Self::ContestChanged(_) => "contest-changed".into(),
        }
    }

    pub fn audience(&self) -> Audience {
        match self {
            Self::HashProgress(_)
            | Self::HashComplete(_)
            | Self::TxRequest(_)
            | Self::VplayerRequest(_)
            | Self::TxqRequest(_)
            | Self::ForceResync { .. }
            | Self::TaskOverrides { .. }
            | Self::HashEnabled { .. }
            | Self::SyncTick
            | Self::UpdateProgress(_)
            | Self::UpdateReady => Audience::Main,
            Self::UiDirective { main: true, .. } => Audience::Main,
            Self::UiDirective { main: false, .. } | Self::Board { .. } => Audience::Board,
            // A raid feed for a Terminal CARD rather than a raid window:
            // the label is `board:<card>`, so it goes to the board family
            // (which the card's iframe hears through its parent), while the
            // event NAME still carries the label — two cards on two planets
            // can never cross-deliver.
            Self::Raid { label, .. } if label.starts_with(BOARD_CARD_PREFIX) => Audience::Board,
            Self::Raid { label, .. } => Audience::Window(label.clone()),
            Self::Matrix { .. } => Audience::All,
            Self::Companion(_) => Audience::Window(crate::mcp::companion::LABEL.into()),
            Self::Replication(_) => Audience::Board,
            Self::Sound { .. } => Audience::All,
            Self::FeedLine(_) => Audience::Board,
            // The game window's HUD strip draws both counts too, and used to
            // poll for them every 15 s because it never heard these.
            Self::NeedsYouChanged { .. } | Self::OrdersChanged { .. } => Audience::All,
            Self::TicketProgress(_) => Audience::Board,
            Self::NotifyRoute(_) | Self::NotifyRoutes(_) => Audience::All,   // P6-S
            Self::StatusChanged(_) => Audience::All,
            Self::ContestChanged(_) => Audience::All,
        }
    }

    pub fn payload(&self) -> Value {
        match self {
            Self::HashProgress(v) | Self::HashComplete(v) | Self::TxRequest(v) | Self::VplayerRequest(v)
            | Self::TxqRequest(v) | Self::Companion(v) | Self::Replication(v) => v.clone(),
            Self::ForceResync { hard } => json!({ "hard": hard }),
            Self::TaskOverrides { max_concurrent } => json!({ "maxConcurrent": max_concurrent }),
            Self::HashEnabled { enabled } => json!({ "enabled": enabled }),
            Self::SyncTick | Self::UpdateReady => Value::Null,
            Self::UpdateProgress(p) => json!(p),
            Self::UiDirective { directive, .. } => directive.clone(),
            Self::Board { payload, .. } | Self::Raid { payload, .. } | Self::Matrix { payload, .. } | Self::Sound { payload, .. } => payload.clone(),
            Self::FeedLine(line) => serde_json::to_value(line).unwrap_or(Value::Null),
            Self::NeedsYouChanged { count } => json!({ "count": count }),
            Self::OrdersChanged { reason } => json!({ "reason": reason }),
            Self::TicketProgress(v) => v.clone(),
            Self::NotifyRoute(v) | Self::NotifyRoutes(v) => v.clone(),   // P6-S
            Self::StatusChanged(v) => v.clone(),
            Self::ContestChanged(v) => v.clone(),
        }
    }
}

/// name → (times emitted, last emitted ms)
static EMITTED: LazyLock<Mutex<HashMap<String, (u64, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// window label → names it announced listeners for
static LISTENING: LazyLock<Mutex<HashMap<String, Vec<String>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Count an emission under `name`. `web_board::emit_board` calls this for
/// the board family so its twenty callers need not change.
pub fn record(name: &str) {
    if let Ok(mut m) = EMITTED.lock() {
        let e = m.entry(name.to_string()).or_insert((0, 0.0));
        e.0 += 1;
        e.1 = now_millis();
    }
}

/// The only function that hands an event to Tauri.
pub fn emit(app: &AppHandle, event: AppEvent) -> Result<(), String> {
    let name = event.name();
    let payload = event.payload();
    let res = match event.audience() {
        Audience::Board => {
            // emit_board records the name itself.
            crate::mcp::web_board::emit_board(app, &name, payload);
            return Ok(());
        }
        Audience::Main => app.emit_to("main", &name, payload),
        Audience::Window(label) => {
            if app.get_webview_window(&label).is_none() {
                return Ok(()); // a closed window hears nothing; not an error
            }
            app.emit_to(label.as_str(), &name, payload)
        }
        Audience::All => {
            // The web board is not a Tauri window: give its stream the copy
            // `app.emit` cannot deliver.
            crate::mcp::web_board::relay(&name, &payload);
            app.emit(&name, payload)
        }
    };
    record(&name);
    res.map_err(|e| format!("emit {name}: {e}"))
}

/// Comms events: `matrix::<name>` to every window, through the same path.
pub fn emit_matrix<S: serde::Serialize>(app: &AppHandle, name: &str, payload: S) -> Result<(), String> {
    let payload = serde_json::to_value(payload).unwrap_or(Value::Null);
    emit(app, AppEvent::Matrix { name: name.to_string(), payload })
}

/// A window says what it listens for (from `frontend/events.js`, after its
/// listeners are registered; re-sent when it registers more).
#[tauri::command(async)]
pub fn events_listening(window: tauri::Window, names: Vec<String>) {
    note_listening(window.label(), names);
}

pub fn note_listening(label: &str, names: Vec<String>) {
    if let Ok(mut m) = LISTENING.lock() {
        let entry = m.entry(label.to_string()).or_default();
        for n in names {
            if !entry.contains(&n) {
                entry.push(n);
            }
        }
    }
}

/// Which window labels are expected to listen for `name`, by the naming
/// conventions the variants follow. Used only to judge "unheard": a Comms
/// event with no Comms window open is not a dead listener, it is a closed
/// window.
fn expected_listeners(name: &str, announced: &[String]) -> Vec<String> {
    let pick = |f: &dyn Fn(&str) -> bool| announced.iter().filter(|l| f(l)).cloned().collect::<Vec<_>>();
    // The connection picture and the unread totals are for ANY window that
    // wants them (Team Ops' door, the game's badge, a raid rail); none is
    // obliged to, so nobody is ever "unheard" for them.
    if name == "matrix::state" || name == "matrix::unread" {
        return Vec::new();
    }
    // A raid rail reads the timeline of its object's room beside the Comms
    // windows.
    if name == "matrix::timeline" {
        return pick(&|l| l.starts_with("chat") || crate::mcp::web_board::is_messages_label(l) || l.starts_with("raid-"));
    }
    if name.starts_with("matrix::") {
        return pick(&|l| l.starts_with("chat") || crate::mcp::web_board::is_messages_label(l));
    }
    // A spectator feed (`raid-snapshot::raid-2-21740`) is for the one
    // window its suffix names. `raid:` matched nothing the app emits, so
    // every raid feed fell through to "main" and `status` reported a window
    // that WAS listening as unheard.
    if name.starts_with("raid") && name.contains("::") {
        return name.rsplit("::").next().map(|l| pick(&|x| x == l)).unwrap_or_default();
    }
    // The game's TaskManager listens for these only while it owns a hash
    // task; under the native pool it never does, so nobody listening is the
    // normal state, not a dead listener.
    if name == "hash_progress" || name == "hash_complete" {
        return Vec::new();
    }
    // The feed and the Needs-you count: a Console window draws them while
    // the screen that shows them is open, so nobody listening is a Console
    // on another room, not a dead listener.
    if name == "feed-line" || name == "needs-you-changed" || name == "orders-changed" || name == "ticket-progress"
        || name == "notify-route" || name == "notify-routes"   // P6-S: any window may hear a row fire
    {
        return Vec::new();
    }
    // The verdict is for any window that draws it; none is obliged to.
    if name == "status-changed" {
        return Vec::new();
    }
    if name.starts_with("board-") || name.starts_with("grass-") || name == "game-stats-update" {
        return pick(&|l| crate::mcp::web_board::is_board_window(l));
    }
    if name == "mcp_ui_directive" {
        return pick(&|l| l == "main" || crate::mcp::web_board::is_board_window(l));
    }
    pick(&|l| l == "main")
}

/// For `structs_system status`: every name emitted or listened for, who
/// listens, and the names that were emitted while a window of their audience
/// was open and not listening.
pub fn table() -> Value {
    let now = now_millis();
    let emitted = EMITTED.lock().map(|m| m.clone()).unwrap_or_default();
    let listening = LISTENING.lock().map(|m| m.clone()).unwrap_or_default();
    let mut names: Vec<String> = emitted.keys().cloned().collect();
    for ns in listening.values() {
        for n in ns {
            if !names.contains(n) {
                names.push(n.clone());
            }
        }
    }
    names.sort();
    let announced: Vec<String> = listening.keys().cloned().collect();
    let mut rows = Vec::new();
    let mut unheard = Vec::new();
    for n in names {
        let (count, last) = emitted.get(&n).copied().unwrap_or((0, 0.0));
        let mut listeners: Vec<&String> = listening.iter().filter(|(_, ns)| ns.contains(&n)).map(|(l, _)| l).collect();
        listeners.sort();
        let expected = expected_listeners(&n, &announced);
        if count > 0 && !expected.is_empty() && !expected.iter().any(|l| listeners.iter().any(|x| *x == l)) {
            unheard.push(n.clone());
        }
        rows.push(json!({
            "name": n,
            "emitted": count,
            "last_age_s": if last > 0.0 { json!(((now - last) / 1000.0).round()) } else { Value::Null },
            "listeners": listeners,
        }));
    }
    json!({ "events": rows, "unheard": unheard, "windows": listening.keys().collect::<Vec<_>>() })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The wire names every window listens for. Changing one is a
    /// frontend change; this test is where that shows up.
    #[test]
    fn event_names_are_the_wire_strings_the_windows_listen_for() {
        let pins: Vec<(AppEvent, &str)> = vec![
            (AppEvent::HashProgress(Value::Null), "hash_progress"),
            (AppEvent::HashComplete(Value::Null), "hash_complete"),
            (AppEvent::TxRequest(Value::Null), "mcp_transaction_request"),
            (AppEvent::VplayerRequest(Value::Null), "structs:vplayer-request"),
            (AppEvent::TxqRequest(Value::Null), "structs:txq-request"),
            (AppEvent::ForceResync { hard: true }, "structs:force-resync"),
            (AppEvent::TaskOverrides { max_concurrent: 3 }, "structs:task-overrides"),
            (AppEvent::HashEnabled { enabled: false }, "structs:hash-enabled"),
            (AppEvent::SyncTick, "structs://sync-tick"),
            (AppEvent::UpdateProgress(1.0), "structs://update-progress"),
            (AppEvent::UpdateReady, "structs://update-ready"),
            (AppEvent::UiDirective { main: true, directive: Value::Null }, "mcp_ui_directive"),
            (AppEvent::Board { name: "grass-event", payload: Value::Null }, "grass-event"),
            (AppEvent::Raid { label: "raid-2-1".into(), name: "raid:attack", payload: Value::Null }, "raid:attack::raid-2-1"),
            (AppEvent::Companion(Value::Null), "companion"),
            (AppEvent::Replication(Value::Null), "replication"),
            (AppEvent::Matrix { name: "matrix::rooms".into(), payload: Value::Null }, "matrix::rooms"),
            (AppEvent::Sound { name: "sound-config", payload: Value::Null }, "sound-config"),
            (AppEvent::FeedLine(crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::You, "x")), "feed-line"),
            (AppEvent::NeedsYouChanged { count: 4 }, "needs-you-changed"),
            (AppEvent::OrdersChanged { reason: "hold" }, "orders-changed"),
            (AppEvent::TicketProgress(Value::Null), "ticket-progress"),
            (AppEvent::NotifyRoute(Value::Null), "notify-route"),   // P6-S
            (AppEvent::NotifyRoutes(Value::Null), "notify-routes"), // P6-S
            (AppEvent::StatusChanged(Value::Null), "status-changed"),
            (AppEvent::ContestChanged(Value::Null), "contest-changed"),
        ];
        for (ev, name) in &pins {
            assert_eq!(ev.name(), *name);
        }
        let mut names: Vec<String> = pins.iter().map(|(e, _)| e.name()).collect();
        names.sort();
        names.dedup();
        assert_eq!(names.len(), pins.len(), "every variant has its own name");
    }

    #[test]
    fn audiences_keep_directives_and_raids_off_the_wrong_windows() {
        assert_eq!(AppEvent::UiDirective { main: true, directive: Value::Null }.audience(), Audience::Main);
        assert_eq!(AppEvent::UiDirective { main: false, directive: Value::Null }.audience(), Audience::Board);
        assert_eq!(AppEvent::Raid { label: "raid-2-9".into(), name: "raid:state", payload: Value::Null }.audience(), Audience::Window("raid-2-9".into()));
        // A card's feed goes to the board family, and keeps a name of its own.
        let card = AppEvent::Raid { label: "board:planet-1".into(), name: "raid-snapshot", payload: Value::Null };
        assert_eq!(card.audience(), Audience::Board);
        assert_eq!(card.name(), "raid-snapshot::board:planet-1");
        assert_eq!(AppEvent::TxRequest(Value::Null).audience(), Audience::Main);
        assert_eq!(AppEvent::Matrix { name: "matrix::seen".into(), payload: Value::Null }.audience(), Audience::All);
        // Every window plays its own cues, so the sound config and the trace go everywhere.
        assert_eq!(AppEvent::Sound { name: "sound-trace", payload: Value::Null }.audience(), Audience::All);
        assert_eq!(AppEvent::TaskOverrides { max_concurrent: 4 }.payload(), json!({ "maxConcurrent": 4 }));
        // The count reaches every window: the board family draws it and so
        // does the game window's HUD strip (which polled for it otherwise).
        assert_eq!(AppEvent::NeedsYouChanged { count: 2 }.audience(), Audience::All);
        assert_eq!(AppEvent::NeedsYouChanged { count: 2 }.payload(), json!({ "count": 2 }));
        let line = crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::Them, "Kestrin raided 2-4410");
        assert_eq!(AppEvent::FeedLine(line.clone()).audience(), Audience::Board);
        assert_eq!(AppEvent::FeedLine(line).payload()["actor"], "THEM");
        assert!(expected_listeners("feed-line", &["console".to_string()]).is_empty(), "a Console on another room need not listen");
        assert_eq!(AppEvent::OrdersChanged { reason: "hold" }.audience(), Audience::All);
        assert_eq!(AppEvent::OrdersChanged { reason: "signer" }.payload(), json!({ "reason": "signer" }));
        assert!(expected_listeners("orders-changed", &["board".to_string()]).is_empty());
        assert_eq!(AppEvent::TicketProgress(json!({ "signed": 2 })).audience(), Audience::Board);
        assert_eq!(AppEvent::TicketProgress(json!({ "signed": 2 })).payload()["signed"], 2);
        assert!(expected_listeners("ticket-progress", &["console".to_string()]).is_empty());
    }

    #[test]
    fn the_table_names_what_an_open_window_does_not_hear() {
        // Global registries: use names no other test emits.
        record("structs:only-emitted");
        record("structs:only-emitted");
        record("structs:heard");
        record("matrix::nobody-open");
        record("board-nobody-listens");
        note_listening("main", vec!["structs:heard".into(), "structs:only-listened".into()]);
        note_listening("console", vec!["feed-line".into()]);
        let t = table();
        let rows = t["events"].as_array().unwrap();
        let row = |n: &str| rows.iter().find(|r| r["name"] == n).cloned().unwrap();
        assert_eq!(row("structs:only-emitted")["emitted"], 2);
        assert_eq!(row("structs:heard")["listeners"][0], "main");
        assert_eq!(row("structs:only-listened")["emitted"], 0);
        let unheard: Vec<&str> = t["unheard"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
        assert!(unheard.contains(&"structs:only-emitted"), "main is open and does not listen");
        assert!(unheard.contains(&"board-nobody-listens"), "a Console is open and does not listen");
        assert!(!unheard.contains(&"matrix::nobody-open"), "no Comms window announced: closed, not dead");
        assert!(!unheard.contains(&"structs:heard"));
        assert!(!unheard.contains(&"structs:only-listened"), "never emitted is not unheard");
    }

    #[test]
    fn expected_listeners_follow_the_naming_conventions() {
        let open: Vec<String> = ["main", "console", "console-lab", "palette", "chat-0-1", "raid-2-9"].iter().map(|s| s.to_string()).collect();
        assert_eq!(expected_listeners("matrix::rooms", &open), vec!["chat-0-1"]);
        assert_eq!(expected_listeners("matrix::timeline", &open), vec!["chat-0-1", "raid-2-9"], "a raid rail reads its room");
        let messages: Vec<String> = ["console", "messages", "messages-1-61"].iter().map(|s| s.to_string()).collect();
        assert_eq!(expected_listeners("matrix::rooms", &messages), vec!["messages", "messages-1-61"], "the Messages window hears Comms");
        assert!(expected_listeners("matrix::state", &open).is_empty(), "anyone may listen, nobody must");
        assert!(expected_listeners("matrix::unread", &open).is_empty());
        assert_eq!(expected_listeners("raid-snapshot::raid-2-9", &open), vec!["raid-2-9"]);
        assert!(expected_listeners("raid-delta::raid-2-77", &open).is_empty(), "that window is closed, not deaf");
        assert_eq!(expected_listeners("grass-event", &open), vec!["console", "console-lab"], "the Console in any window; not the menu over the game");
        assert_eq!(expected_listeners("structs:force-resync", &open), vec!["main"]);
        assert!(expected_listeners("hash_progress", &open).is_empty(), "the game listens per task, optionally");
    }
}
