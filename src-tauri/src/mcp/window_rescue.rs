//! Brings back a window whose page has died.
//!
//! macOS runs each window's page in a process of its own and ends that process
//! when it misbehaves, or when the graphics process behind it does. WebKit would
//! reload the page by itself, but only when nobody claims the "it ended" signal,
//! and wry claims it and does nothing. What is left is a black window: no page,
//! no sync tick, so no Orders. On 2026-12-28 a stuck sound service did this on
//! two launches running, and nothing brought the window back.
//!
//! The watchdog's signer-link remedy ends in the same reload, but it gets there
//! from missed answers and needs many minutes. Here the process is asked for
//! directly: a page that has none is dead, whatever it was doing.
//!
//! A reload costs Rust nothing (proofs, loops and reads live here). It is still
//! spaced further apart each time, because what killed the page may still be
//! there, and it runs only while Damage control is on.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use tauri::Manager;

use crate::hasher::types::now_millis;
use crate::mcp::telemetry::{tlog, Sev};

/// How often every window is looked at. One number read per window.
const LOOK_EVERY: Duration = Duration::from_secs(5);
/// How long the main thread may take to answer before a look is given up.
const LOOK_TIMEOUT: Duration = Duration::from_secs(3);
/// The least time from one reload to the next, by how many there have been.
const WAITS_MS: [f64; 4] = [15_000.0, 60_000.0, 180_000.0, 600_000.0];
/// Up this long after a reload, and the trouble is over.
const STEADY_MS: f64 = 5.0 * 60_000.0;
/// The reload at which the player is told: it is not staying up.
const TELL_AT: u32 = 3;

#[derive(Debug, Clone, Copy, Default)]
struct Page {
    /// Its process has been seen: from then on, none means it died.
    seen: bool,
    alive_since_ms: f64,
    dead_looks: u32,
    reloads: u32,
    last_reload_ms: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Act {
    None,
    /// Reload it: the nth time since it was last steady.
    Reload(u32),
    /// It has stayed up after this many reloads.
    Steady(u32),
}

impl Page {
    fn look(&mut self, alive: bool, now: f64) -> Act {
        if alive {
            if self.alive_since_ms == 0.0 {
                self.alive_since_ms = now;
            }
            self.seen = true;
            self.dead_looks = 0;
            if self.reloads > 0 && now - self.alive_since_ms >= STEADY_MS {
                return Act::Steady(std::mem::take(&mut self.reloads));
            }
            return Act::None;
        }
        self.alive_since_ms = 0.0;
        self.dead_looks += 1;
        // A window just made may not have its process yet.
        if !self.seen && self.dead_looks < 2 {
            return Act::None;
        }
        if self.reloads > 0 {
            let wait = WAITS_MS[(self.reloads as usize - 1).min(WAITS_MS.len() - 1)];
            if now - self.last_reload_ms < wait {
                return Act::None;
            }
        }
        self.reloads += 1;
        self.last_reload_ms = now;
        Act::Reload(self.reloads)
    }
}

/// A window by the name the player knows it by.
fn name_of(label: &str) -> &'static str {
    match label {
        "main" => "game window",
        crate::mcp::companion::LABEL => "companion",
        crate::simulator::LABEL => "Simulator",
        crate::mcp::command_windows::PALETTE_LABEL => "Find",
        l if crate::mcp::web_board::is_messages_label(l) => "Messages",
        l if l.starts_with(crate::mcp::raid_view::LABEL_PREFIX) => "Map Viewer",
        l if crate::mcp::command_windows::is_console_label(l) => "Console",
        _ => "a window",
    }
}

/// The feed's line for a reload, when it is worth one: the first, and the one
/// that says it is not helping.
fn words(label: &str, nth: u32) -> Option<(Sev, String)> {
    let name = name_of(label);
    match nth {
        1 => Some((Sev::Notice, format!("reloaded {name} \u{b7} it had stopped"))),
        TELL_AT if label == "main" => Some((Sev::Error, format!("{name} keeps stopping \u{b7} Orders wait for it"))),
        TELL_AT => Some((Sev::Warn, format!("{name} keeps stopping"))),
        _ => None,
    }
}

/// Whether the window's page has a process. `None` when that cannot be told: not
/// macOS, the window is closing, or the main thread did not answer in time.
async fn alive(window: &tauri::WebviewWindow) -> Option<bool> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    window
        .with_webview(move |view| {
            #[cfg(target_os = "macos")]
            // SAFETY: `inner()` is this window's live WKWebView, and tauri runs
            // the closure on the main thread.
            let pid = unsafe { crate::macos_keepalive::web_process_id(view.inner()) };
            #[cfg(not(target_os = "macos"))]
            let pid: Option<i32> = {
                let _ = view;
                None
            };
            let _ = tx.send(pid);
        })
        .ok()?;
    tokio::time::timeout(LOOK_TIMEOUT, rx).await.ok()?.ok()?.map(|pid| pid > 0)
}

fn on() -> bool {
    crate::mcp::policy::POLICY_ENGINE.read().map(|e| e.is_enabled("watchdog_remediate")).unwrap_or(false)
}

fn act(window: &tauri::WebviewWindow, label: &str, act: Act) {
    match act {
        Act::None => {}
        Act::Steady(n) => {
            tlog("watchdog", Sev::Notice, format!("{} has stayed up for 5 min after {n} reload(s)", name_of(label)));
            if n >= TELL_AT {
                crate::mcp::watchdog::feed_line(Sev::Notice, &format!("{} is steady again", name_of(label)));
            }
        }
        Act::Reload(nth) => {
            let did = window.reload();
            if label == "main" {
                crate::mcp::watchdog::note_page_reloaded();
            }
            tlog(
                "watchdog",
                Sev::Error,
                format!(
                    "{} ({label}) had no page process: reload {nth}{}",
                    name_of(label),
                    did.err().map(|e| format!(" FAILED: {e}")).unwrap_or_default()
                ),
            );
            if let Some((sev, line)) = words(label, nth) {
                crate::mcp::watchdog::feed_line(sev, &line);
            }
            if nth == TELL_AT && label == "main" {
                crate::notifications::notify_on(
                    "watchdog",
                    "The game window keeps stopping",
                    &format!("Structs has reloaded it {TELL_AT} times and will keep trying. Your Orders wait until it stays up. If this goes on, restart your computer."),
                );
            }
        }
    }
}

/// Look at every window for as long as the app runs.
pub fn start(app: tauri::AppHandle) {
    if !cfg!(target_os = "macos") {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let pages: Mutex<HashMap<String, Page>> = Mutex::new(HashMap::new());
        loop {
            tokio::time::sleep(LOOK_EVERY).await;
            if !on() {
                continue;
            }
            let windows = app.webview_windows();
            pages.lock().unwrap_or_else(PoisonError::into_inner).retain(|l, _| windows.contains_key(l));
            for (label, window) in windows {
                let Some(up) = alive(&window).await else { continue };
                let what = pages.lock().unwrap_or_else(PoisonError::into_inner).entry(label.clone()).or_default().look(up, now_millis());
                act(&window, &label, what);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Looks every 5 s from `from` to `to`; the times it reloaded, in seconds.
    fn run(p: &mut Page, from: u32, to: u32, alive: impl Fn(u32, &[u32]) -> bool) -> Vec<u32> {
        let mut at = Vec::new();
        for s in (from..to).step_by(5) {
            if let Act::Reload(_) = p.look(alive(s, &at), 1e12 + f64::from(s) * 1000.0) {
                at.push(s);
            }
        }
        at
    }

    #[test]
    fn a_page_that_dies_is_reloaded_at_the_next_look_and_once() {
        let mut p = Page::default();
        assert_eq!(run(&mut p, 0, 1200, |s, r| s < 60 || r.first().is_some_and(|x| s > *x)), vec![60]);
        assert_eq!(p.reloads, 0, "steady for five minutes: the count starts over");
    }

    #[test]
    fn a_healthy_page_is_never_touched() {
        assert!(run(&mut Page::default(), 0, 86_400, |_, _| true).is_empty());
    }

    #[test]
    fn a_new_window_is_given_a_moment_for_its_process() {
        assert!(run(&mut Page::default(), 0, 600, |s, _| s >= 5).is_empty());
        let mut born_dead = Page::default();
        assert_eq!(run(&mut born_dead, 0, 10, |_, _| false), vec![5]);
    }

    /// The day this was written for: the page came up and was ended about 30 s
    /// later, every time.
    #[test]
    fn one_that_keeps_dying_is_tried_ever_less_often() {
        let mut p = Page::default();
        let at = run(&mut p, 0, 7200, |s, r| s < 30 || r.last().is_some_and(|x| s > *x && s < x + 30));
        assert_eq!(at[..4], [30, 60, 120, 300], "the third, when the player is told, is within two minutes");
        assert!(at.windows(2).skip(3).all(|w| w[1] - w[0] == 600), "{at:?}");
        assert!(at.len() < 20, "{at:?}");
    }

    #[test]
    fn staying_up_is_said_once_with_the_count() {
        let mut p = Page { seen: true, reloads: 3, ..Page::default() };
        assert_eq!(p.look(true, 1e12), Act::None);
        assert_eq!(p.look(true, 1e12 + STEADY_MS), Act::Steady(3));
        assert_eq!(p.look(true, 1e12 + STEADY_MS + 5e3), Act::None);
    }

    #[test]
    fn the_player_is_told_in_plain_words_and_not_every_time() {
        assert_eq!(words("main", 1).unwrap().1, "reloaded game window \u{b7} it had stopped");
        assert_eq!(words("main", 3).unwrap().1, "game window keeps stopping \u{b7} Orders wait for it");
        assert_eq!(words("console", 3).unwrap().1, "Console keeps stopping", "no Order runs in the Console");
        assert_eq!((words("main", 2), words("main", 4)), (None, None));
        assert_eq!([name_of("messages"), name_of("raid-2-1"), name_of("pet"), name_of("simulator")], ["Messages", "Map Viewer", "companion", "Simulator"]);
    }
}
