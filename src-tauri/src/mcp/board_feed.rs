//! Board (Team Ops window) event feed — the single sink for agent/automation
//! information the player should see. Nothing here touches the MAIN game
//! window: entries render only in the board window's EVENT FEED card. Any
//! backend source (auto-loops, policy engine, threat scans, vplayer bridge)
//! pipes entries in via `push()`. A ring buffer back-fills the card whenever
//! the window (re)opens. IMPORTANT entries auto-open the board window
//! (debounced) — but ONLY if the player opted in via the `board_auto_open`
//! policy; otherwise the window stays closed no matter what, because the
//! player, not the agent, decides when their screen changes.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};

use serde::Serialize;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

use crate::hasher::types::now_millis;

/// How loudly an entry is surfaced: the feed's own [`Severity`]
/// (`crate::mcp::feed::Severity`), re-exported for the old call sites.
pub use crate::mcp::feed::Severity;

#[derive(Debug, Clone, Serialize)]
pub struct FeedEntry {
    /// Wall-clock ms — the frontend renders a local HH:MM:SS.
    pub ts_ms: f64,
    pub severity: &'static str,
    /// Short source tag, e.g. "auto_defend", "threats", "policy".
    pub source: String,
    pub message: String,
    /// A planet or fleet id the row is about — the board draws a door that
    /// opens the Map Viewer there. Absent on rows about nothing in particular.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
}

const FEED_CAP: usize = 300;
/// Don't auto-open (and steal focus) more than once per this window; entries
/// still land in the feed and are back-filled when the window opens.
const AUTO_OPEN_DEBOUNCE_MS: f64 = 600_000.0; // 10 min

static FEED: LazyLock<Mutex<VecDeque<FeedEntry>>> =
    LazyLock::new(|| Mutex::new(VecDeque::with_capacity(FEED_CAP)));
static LAST_AUTO_OPEN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));

/// The shim (A6): a board-feed entry becomes a line on the attributed feed
/// (`feed::source_line` names its actor, subject and door), and every line
/// is copied back here by [`mirror`]. Nothing in the app calls this any
/// more; it stays for code that has not moved, until Phase 7 deletes the file.
#[allow(dead_code)]
pub fn push(app: &tauri::AppHandle, severity: Severity, source: &str, message: impl Into<String>) {
    push_target(app, severity, source, message, None);
}

/// [`push`] for a row about a place (a planet or fleet id).
#[allow(dead_code)]
pub fn push_target(app: &tauri::AppHandle, severity: Severity, source: &str, message: impl Into<String>, target: Option<String>) {
    let _ = app;
    let target = target.and_then(|t| crate::notifications::map_target(Some(&t)));
    crate::mcp::feed::from_board_feed(severity, source, &message.into(), target.as_deref());
}

/// Pure: a feed line as Team Ops' entry. Its source tag is the Order's name
/// or the actor's word; its target the place the line stands on.
pub fn entry_of(line: &crate::mcp::feed::FeedLine) -> FeedEntry {
    let source = line.order.clone().unwrap_or_else(|| line.actor.as_str().to_lowercase());
    let target = line
        .door
        .as_ref()
        .filter(|d| d.kind == "map")
        .map(|d| d.id.clone())
        .or_else(|| line.subject.as_ref().filter(|s| s.kind == "planet" || s.kind == "fleet").map(|s| s.id.clone()));
    let severity = match line.severity.as_deref().map(Severity::parse).unwrap_or(Severity::Info) {
        Severity::Important => "important",
        Severity::Notice => "notice",
        Severity::Info => "info",
    };
    FeedEntry { ts_ms: line.t_ms, severity, source, message: line.words.clone(), target }
}

/// Team Ops' copy of a feed line: its ring (the back-fill and the agent's
/// `structs_system feed`), its live row, and the consent-gated auto-open on
/// an important line. Called by `feed::push` for every line.
pub fn mirror(app: Option<&tauri::AppHandle>, line: &crate::mcp::feed::FeedLine) {
    let entry = entry_of(line);
    if let Ok(mut feed) = FEED.lock() {
        if feed.len() >= FEED_CAP {
            feed.pop_front();
        }
        feed.push_back(entry.clone());
    }
    let Some(app) = app else { return };
    if entry.severity == "important" {
        ensure_board_open(app);
    }
    // emit_to (not emit): Tauri v2 `emit` broadcasts to every window; target the
    // board explicitly so this never reaches the main game window.
    crate::mcp::web_board::emit_board(app, "board-feed", &entry);
}

/// Set true when the app is shutting down (from `RunEvent::ExitRequested`) so
/// the board window's close handler can distinguish an intentional user-dismiss
/// (clear the reopen flag) from the window being torn down as part of app exit
/// (leave the flag set, so a board that was open at quit reopens next launch).
static APP_QUITTING: AtomicBool = AtomicBool::new(false);

/// Record that the app is exiting. Call from the Tauri `RunEvent::ExitRequested`
/// handler, before windows are destroyed.
pub fn mark_app_quitting() {
    APP_QUITTING.store(true, Ordering::SeqCst);
    crate::mcp::terminal::note_app_quitting();
}

fn persist_path() -> Option<std::path::PathBuf> {
    dirs::config_dir().map(|d| d.join("structs-app").join("board_window.json"))
}

/// Whether the Team Ops window was open (and not user-dismissed) at last exit.
/// Set to `true` by `build_board_window`, which is reached by ANY MCP open
/// path — `structs_board open:true`, a prompt directive, or a consent-gated
/// important-event auto-open — so an agent-opened board persists across
/// restarts too. The invariant that matters still holds: a fresh player who
/// has never had the board open stays at the `false` default, so startup
/// reopen never fires as a surprise; and the player closing the window clears
/// the flag.
///
/// Platform note: the shutdown guard relies on `RunEvent::ExitRequested`
/// (which sets `APP_QUITTING`) firing before the window's `CloseRequested`.
/// That ordering holds on macOS (the shipping target); on Windows/Linux
/// `CloseRequested` can fire first, so quit-with-board-open would clear the
/// flag and NOT reopen — latent, benign (fails toward "closed"), revisit if
/// those platforms ship.
pub fn persisted_open() -> bool {
    persist_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("open").and_then(|o| o.as_bool()))
        .unwrap_or(false)
}

fn set_persisted_open(open: bool) {
    if let Some(p) = persist_path() {
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(p, serde_json::json!({ "open": open }).to_string());
    }
}

/// Build the Team Ops window and wire up reopen persistence. EVERY open path
/// (prompt directive, important-event auto-open, `structs_board open:true`, and
/// startup reopen) funnels through here so behaviour is consistent:
///  - records `open = true` so the window reopens on the next launch, and
///  - installs a `CloseRequested` handler that clears the flag when the PLAYER
///    dismisses the board window themselves — but NOT when the window is torn
///    down as part of app shutdown (guarded by `APP_QUITTING`), so "open at
///    quit" is preserved and reopens next time.
/// Callers still guard on `get_webview_window("board").is_none()` and apply any
/// consent gate (e.g. the `board_auto_open` policy) before calling.
pub fn build_board_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, tauri::Error> {
    build_board_window_at(app, None)
}

/// Follow-up: the board window opened on a Command section (`board.html#/power`;
/// board.html keeps the hash when it hands over to command.html, and Team Ops
/// falls back to its first page on a hash it does not know).
fn build_board_window_at(app: &tauri::AppHandle, section: Option<&str>) -> Result<tauri::WebviewWindow, tauri::Error> {
    let url = match section {
        Some(s) => format!("board.html#/{s}"),
        None => "board.html".to_string(),
    };
    let window = WebviewWindowBuilder::new(app, "board", WebviewUrl::App(url.into()))
        .title("Structs — Command")   // P6-S: N6
        // Wide enough for the fleet rows (avatar + identity + labeled stats) to
        // breathe and for the responsive grid to show a second column.
        .inner_size(774.0, 760.0)
        .build()?;
    // Command Center data spine: kick a roster sweep for the FLEET page (debounced
    // — a reopen within a minute reuses the snapshot) and make sure the 5-minute
    // background refresher is running for as long as the window keeps existing.
    crate::mcp::roster_cache::trigger_sweep(app.clone(), 60_000.0);
    crate::mcp::roster_cache::ensure_background_refresh(app.clone());
    window.on_window_event(|event| {
        if matches!(event, tauri::WindowEvent::CloseRequested { .. })
            && !APP_QUITTING.load(Ordering::SeqCst)
        {
            set_persisted_open(false);
        }
    });
    set_persisted_open(true);
    Ok(window)
}

/// Open (or focus) Team Ops from the game window itself.
///
/// Every other open path runs through the MCP tool surface, which makes the
/// dashboard invisible to a player who has never connected an agent — even
/// though everything on it (roster, energy, work queue, transactions) is local
/// Tauri state that needs no agent at all. This is the door for them: a direct
/// `invoke`, no MCP server, no bearer token, no connection state consulted.
///
/// Follow-up: `section` (`power`, `armada/replicate` — a Command section and
/// optional tab) lands the window there: a new window opens on it, an open one
/// is sent there by `Command.go` (Team Ops has no `Command` and only raises).
#[tauri::command(async)]
pub fn open_board_window(app: tauri::AppHandle, section: Option<String>) -> Result<(), String> {
    let section = section.as_deref().and_then(board_section);
    if let Some(w) = app.get_webview_window("board") {
        // Already open — raise it rather than stacking a duplicate.
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some((sec, tab)) = section.as_ref() {
            let js = format!(
                "window.Command && window.Command.go && window.Command.go({}, {});",
                serde_json::to_string(sec).unwrap_or_default(),
                tab.as_ref().map(|t| serde_json::to_string(t).unwrap_or_default()).unwrap_or_else(|| "null".into())
            );
            let _ = w.eval(&js);
        }
        return Ok(());
    }
    let hash = section.map(|(sec, tab)| match tab {
        Some(t) => format!("{sec}/{t}"),
        None => sec,
    });
    build_board_window_at(&app, hash.as_deref())
        .map(|w| {
            let _ = w.set_focus();
        })
        .map_err(|e| e.to_string())
}

/// Follow-up: a Command section arg, `section` or `section/tab`, as Command's
/// hash reads it (`[a-z]+`, then `[A-Za-z0-9_-]+`). Anything else is dropped,
/// so nothing but those characters reaches the window. Pure.
pub fn board_section(arg: &str) -> Option<(String, Option<String>)> {
    let mut it = arg.trim().trim_start_matches("#/").splitn(2, '/');
    let sec = it.next().filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase()))?;
    let tab = match it.next() {
        Some(t) if !t.is_empty() && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') => Some(t.to_string()),
        Some(t) if !t.is_empty() => return None,
        _ => None,
    };
    Some((sec.to_string(), tab))
}

/// Pop the live event stream out into its own window.
///
/// It runs the SAME board.html in a chrome-less mode (`?view=stream`), so the
/// stream keeps one implementation and one set of `grass-event` listeners
/// rather than growing a second renderer. `emit_board` fans out to every label
/// in `web_board::BOARD_WINDOWS`, so this window gets the live relay whether
/// or not the main Team Ops window is open.
#[tauri::command(async)]
pub fn open_stream_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("stream") {
        // Already open — bring it forward rather than stacking duplicates.
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(
        &app,
        "stream",
        WebviewUrl::App("board.html?view=stream".into()),
    )
    .title("Structs — Live Stream")
    // Tall and narrow: this is a log you keep parked beside the game, and the
    // rows are one subject line plus wrapped chips.
    .inner_size(560.0, 900.0)
    .build()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Open the Team Ops window if it isn't open — ONLY when the player opted in
/// via the `board_auto_open` policy (`structs_policy set board_auto_open true`).
/// Without that consent the window stays closed no matter how important the
/// event; the entry still lands in the feed for whenever they open it. Opening
/// is debounced so a burst of important events doesn't repeatedly grab the
/// player's attention, and focus is only taken when the window is created.
fn ensure_board_open(app: &tauri::AppHandle) {
    if app.get_webview_window("board").is_some() {
        return;
    }
    let opted_in = crate::mcp::policy::POLICY_ENGINE
        .read()
        .map(|e| e.is_enabled("board_auto_open"))
        .unwrap_or(false);
    if !opted_in {
        return;
    }
    {
        let mut last = LAST_AUTO_OPEN.lock().unwrap();
        let now = now_millis();
        if now - *last < AUTO_OPEN_DEBOUNCE_MS {
            return;
        }
        *last = now;
    }
    match build_board_window(app) {
        Ok(w) => {
            let _ = w.set_focus();
            eprintln!("[Board Feed] opened Team Ops window (important event)");
        }
        Err(e) => eprintln!("[Board Feed] couldn't open Team Ops window: {}", e),
    }
}

/// Spawn the Team Ops window unconditionally (no `board_auto_open` consent
/// gate) — used for PROMPT directives, which the player sanctioned themselves
/// (an ask-mode policy they configured, or an explicit agent elicitation) and
/// which need a surface to be answered on. Returns whether a window exists.
pub fn spawn_window(app: &tauri::AppHandle) -> bool {
    if app.get_webview_window("board").is_some() {
        return true;
    }
    match build_board_window(app) {
        Ok(w) => {
            let _ = w.set_focus();
            eprintln!("[Board Feed] opened Team Ops window (prompt directive)");
            true
        }
        Err(e) => {
            eprintln!("[Board Feed] couldn't open Team Ops window: {}", e);
            false
        }
    }
}

/// On app startup, reopen the Team Ops window iff it was open (and not
/// user-dismissed) at last exit. Because the persisted flag is only ever set
/// after an intentional MCP open, this never surprises a player who has not
/// opened the board — matching the "never open automatically unless the player
/// opened it via MCP first" rule. Does not steal focus from the game window.
pub fn reopen_if_persisted(app: &tauri::AppHandle) {
    if !persisted_open() || app.get_webview_window("board").is_some() {
        return;
    }
    match build_board_window(app) {
        Ok(_) => eprintln!("[Board Feed] reopened Team Ops window (was open at last exit)"),
        Err(e) => eprintln!("[Board Feed] couldn't reopen Team Ops window: {}", e),
    }
}

/// Recent entries, oldest→newest — the board window back-fills from this on load.
pub fn recent(limit: usize) -> Vec<FeedEntry> {
    FEED.lock()
        .map(|f| f.iter().rev().take(limit).rev().cloned().collect())
        .unwrap_or_default()
}

/// Tauri command the board window invokes on load to back-fill the feed card.
#[tauri::command(async)]
pub fn mcp_board_feed() -> Vec<FeedEntry> {
    recent(150)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_board_section_arg_is_a_command_hash_or_nothing() {
        // Follow-up: only Command's hash characters reach the window.
        assert_eq!(board_section("power"), Some(("power".into(), None)));
        assert_eq!(board_section("armada/replicate"), Some(("armada".into(), Some("replicate".into()))));
        assert_eq!(board_section("#/cluster"), Some(("cluster".into(), None)));
        assert_eq!(board_section(""), None);
        assert_eq!(board_section("Power"), None);
        assert_eq!(board_section("power');alert(1);//"), None);
        assert_eq!(board_section("power/x y"), None);
    }

    #[test]
    fn a_feed_line_is_team_ops_entry() {
        use crate::mcp::feed::{Door, FeedLine};
        let l = FeedLine::order("Defend", "set 4 defenders").sev(Severity::Notice).at("2-4410");
        let e = entry_of(&l);
        assert_eq!((e.source.as_str(), e.severity, e.message.as_str(), e.target.as_deref()), ("Defend", "notice", "set 4 defenders", Some("2-4410")));
        let y = FeedLine::new(crate::mcp::feed::Actor::You, "moved 5 α").door_to(Door::section("power", "Power"));
        let e = entry_of(&y);
        assert_eq!((e.source.as_str(), e.severity, e.target), ("you", "info", None));
    }

    #[test]
    fn severity_tags() {
        assert_eq!(Severity::Info.as_str(), "info");
        assert_eq!(Severity::Notice.as_str(), "notice");
        assert_eq!(Severity::Important.as_str(), "important");
    }

    #[test]
    fn ring_buffer_caps_and_orders() {
        // Direct buffer manipulation (push() needs an AppHandle; the ring logic
        // is what matters here).
        let mut feed = FEED.lock().unwrap();
        feed.clear();
        for i in 0..(FEED_CAP + 10) {
            if feed.len() >= FEED_CAP {
                feed.pop_front();
            }
            feed.push_back(FeedEntry {
                ts_ms: i as f64,
                severity: "info",
                source: "test".into(),
                message: format!("m{}", i),
                target: None,
            });
        }
        assert_eq!(feed.len(), FEED_CAP);
        assert_eq!(feed.front().unwrap().message, "m10");
        drop(feed);
        let r = recent(5);
        assert_eq!(r.len(), 5);
        assert_eq!(r.last().unwrap().message, format!("m{}", FEED_CAP + 9));
    }
}
