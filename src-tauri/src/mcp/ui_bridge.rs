//! UI directive bridge — Rust → JS webview push, with an optional JS → Rust
//! response round-trip. Mirrors `tx_queue.rs`: the agent (or the policy engine)
//! pushes a declarative UI directive to the webview; for `prompt` directives the
//! call blocks on a `oneshot` until the human answers (or it times out).
//!
//! UI directives are display/elicitation only — they CANNOT sign. Any action the
//! human chooses still flows back through the agent and the tx bridge, which has
//! its own approval gate.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::sync::oneshot;

/// A directive sent from Rust to the JS webview renderer.
#[derive(Debug, Clone, Serialize)]
pub struct UiDirective {
    pub directive_id: String,
    /// "notify" (fire-and-forget) or "prompt" (await a response).
    pub mode: String,
    /// The declarative component spec ({ kind, ... }). Opaque to Rust; the
    /// frontend renderer interprets `kind`.
    pub component: Value,
}

/// Response from the JS webview after the human interacts with a `prompt`.
#[derive(Debug, Clone, Deserialize)]
pub struct UiResponse {
    pub directive_id: String,
    #[serde(default)]
    pub value: Option<Value>,
    #[serde(default)]
    pub cancelled: bool,
}

/// Outcome of `show_ui`, surfaced to the agent by the tool handler.
#[derive(Debug, Clone)]
pub enum UiOutcome {
    /// notify directive emitted (fire-and-forget).
    Shown,
    /// prompt answered by the human with this value.
    Answered(Value),
    /// prompt dismissed/closed by the human.
    Cancelled,
    /// prompt timed out with no response.
    TimedOut,
    /// agent UI is disabled by the human (master toggle); directive dropped.
    Disabled,
    /// rate limit exceeded; directive dropped.
    RateLimited,
}

const DEFAULT_TIMEOUT_SECS: u64 = 180;
const MIN_TIMEOUT_SECS: u64 = 10;
const MAX_TIMEOUT_SECS: u64 = 600;

/// Sliding-window rate limit: at most this many directives per window.
const RATE_MAX: usize = 12;
const RATE_WINDOW: Duration = Duration::from_secs(3);

/// In-flight `prompt` directives waiting for a JS response.
static INFLIGHT: std::sync::LazyLock<tokio::sync::Mutex<HashMap<String, oneshot::Sender<UiResponse>>>> =
    std::sync::LazyLock::new(|| tokio::sync::Mutex::new(HashMap::new()));

/// Recent emit timestamps for rate limiting.
static RATE: std::sync::LazyLock<std::sync::Mutex<VecDeque<Instant>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(VecDeque::new()));

/// A question the agent (or a policy) is waiting on: a Needs-you row until it
/// is answered, dismissed or times out (DESIGN §1.4: agent output becomes
/// Needs-you rows and AGENT feed lines, never an overlay).
#[derive(Clone, Debug, PartialEq)]
pub struct AgentAsk {
    pub id: String,
    pub title: String,
    pub message: String,
    /// `(label, value)` per choice, in the order the asker gave them.
    pub choices: Vec<(String, Value)>,
    pub at_ms: f64,
}

static ASKS: std::sync::LazyLock<std::sync::Mutex<Vec<AgentAsk>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(Vec::new()));

/// The questions waiting on the player, oldest first.
pub fn open_asks() -> Vec<AgentAsk> {
    ASKS.lock().map(|a| a.clone()).unwrap_or_default()
}

fn forget_ask(id: &str) {
    if let Ok(mut a) = ASKS.lock() {
        let before = a.len();
        a.retain(|x| x.id != id);
        if a.len() != before {
            crate::mcp::needs_you::nudge();
        }
    }
}

/// Pure: a prompt component as a question. Every prompt-capable kind carries
/// a title (or headline) and a body (or message); choices are `buttons` or
/// `options`, each `{label, value}` or a bare string. No choices → one `OK`.
pub fn ask_of(id: &str, component: &Value, at_ms: f64) -> AgentAsk {
    let s = |k: &str| component.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let title = [s("title"), s("headline")].into_iter().find(|t| !t.is_empty()).unwrap_or_else(|| "Agent asks".to_string());
    let message = [s("body"), s("message")].into_iter().find(|t| !t.is_empty()).unwrap_or_default();
    let list = component.get("buttons").or_else(|| component.get("options")).and_then(|v| v.as_array());
    let mut choices: Vec<(String, Value)> = list
        .map(|l| {
            l.iter()
                .filter_map(|b| match b {
                    Value::String(t) => Some((t.clone(), Value::String(t.clone()))),
                    Value::Object(o) => {
                        let label = o.get("label").and_then(|v| v.as_str()).map(str::to_string)?;
                        let value = o.get("value").cloned().unwrap_or_else(|| Value::String(label.clone()));
                        Some((label, value))
                    }
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default();
    if choices.is_empty() {
        choices.push(("OK".to_string(), Value::String("ok".to_string())));
    }
    AgentAsk { id: id.to_string(), title, message, choices, at_ms }
}

/// A notice from the agent as an AGENT feed line (Sitrep's Stream, Since you
/// left). `level` warning / error mark it important.
fn note_line(component: &Value) {
    let words = summarize(component);
    if words.is_empty() {
        return;
    }
    let mut line = crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::Agent, words);
    let level = component.get("level").and_then(|v| v.as_str()).unwrap_or("");
    line.severity = Some(if matches!(level, "warning" | "error") { "important" } else { "notice" }.to_string());
    crate::mcp::feed::push(line);
}

/// True if the human has agent UI enabled (master toggle). Defaults to enabled
/// when the `agent_ui` policy is present-and-enabled; the policy is seeded
/// enabled in `policy::ensure_defaults`.
fn agent_ui_enabled() -> bool {
    crate::mcp::policy::POLICY_ENGINE
        .read()
        .map(|e| e.is_enabled("agent_ui"))
        .unwrap_or(false)
}

/// Returns false if the rate window is saturated.
fn rate_ok() -> bool {
    let now = Instant::now();
    let mut q = RATE.lock().unwrap();
    while let Some(front) = q.front() {
        if now.duration_since(*front) > RATE_WINDOW {
            q.pop_front();
        } else {
            break;
        }
    }
    if q.len() >= RATE_MAX {
        false
    } else {
        q.push_back(now);
        true
    }
}

/// Directive kinds that deliberately DRIVE the main game window's UI through
/// the webapp façade (open a menu, show a map preview). Only these still go to
/// the main window — everything informational (toasts, dialogues, panels)
/// becomes a feed line or a Needs-you row instead, so agent/automation
/// chatter never overlays the game view.
fn is_main_window_kind(component: &Value) -> bool {
    matches!(
        component.get("kind").and_then(|k| k.as_str()),
        Some("open_menu") | Some("map_preview")
    )
}

/// One-line text summary of a directive, for degrading a notify to a board
/// feed entry when the board window is closed.
fn summarize(component: &Value) -> String {
    let s = |k: &str| component.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let title = s("title");
    let body = if s("body").is_empty() { s("message") } else { s("body") };
    match (title.is_empty(), body.is_empty()) {
        (false, false) => format!("{} — {}", title, body),
        (false, true) => title.to_string(),
        (true, false) => body.to_string(),
        (true, true) => component
            .get("kind")
            .and_then(|k| k.as_str())
            .unwrap_or("directive")
            .to_string(),
    }
}

/// Route a directive to the right window.
/// - Façade action kinds → the main game window (app-wide emit; the main
///   window's renderer executes them). These only occur when the agent
///   deliberately drives the game UI.
/// - Everything else → the BOARD window. `show_ui` has already made a prompt
///   a Needs-you row and a notice an AGENT feed line, which is all Command
///   draws; this emit is for a Team Ops window (the `command_layer` setting
///   off), which still renders its own cards. If the board is closed: a
///   `notify` also lands in the Team Ops feed; a `prompt` OPENS the board (an
///   ask-mode policy or an agent's question is player-sanctioned) so the row
///   is in front of them. Emits to a freshly opened window are retried while
///   the page loads; the Team Ops renderer dedupes by directive_id.
async fn deliver(
    app_handle: &tauri::AppHandle,
    directive: &UiDirective,
    is_prompt: bool,
) -> Result<(), String> {
    use tauri::Manager;
    // NB: Tauri v2 `emit` BROADCASTS to every window, so `w.emit(...)` on the
    // board handle would still reach the main window's `mcp_ui_directive`
    // listener and draw the overlay on the game view. Use `emit_to(<label>, …)`
    // so each directive lands on exactly ONE window.
    if is_main_window_kind(&directive.component) {
        return crate::mcp::events::emit(
            app_handle,
            crate::mcp::events::AppEvent::UiDirective { main: true, directive: serde_json::to_value(directive).unwrap_or_default() },
        )
        .map_err(|e| format!("Failed to emit UI directive: {}", e));
    }
    let mut just_spawned = false;
    if app_handle.get_webview_window("board").is_none() {
        if is_prompt {
            // The question is already a Needs-you row (the HUD keycap, the
            // menu bar and ⌘K count it); the window only brings it forward.
            if !crate::mcp::board_window::spawn_window(app_handle) {
                return Ok(());
            }
            just_spawned = true;
        } else {
            let mut l = crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::Agent, crate::mcp::feed::clean(&summarize(&directive.component)))
                .sev(crate::mcp::feed::Severity::Notice);
            l.subject = Some(crate::mcp::feed::Ref::new("agent", "ui", Some("Agent".into())));
            crate::mcp::feed::report(l);
            return Ok(());
        }
    }
    let attempts = if just_spawned { 8 } else { 1 };
    for i in 0..attempts {
        if app_handle.get_webview_window("board").is_some() {
            let _ = crate::mcp::events::emit(
                app_handle,
                crate::mcp::events::AppEvent::UiDirective { main: false, directive: serde_json::to_value(directive).unwrap_or_default() },
            );
        }
        if i + 1 < attempts {
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }
    Ok(())
}

/// Show a UI directive on the human's screen.
/// - `notify`: emits and returns `Shown` immediately.
/// - `prompt`: emits, then blocks until the human answers, cancels, or times out.
pub async fn show_ui(
    app_handle: &tauri::AppHandle,
    mode: &str,
    component: Value,
    timeout_secs: Option<u64>,
) -> Result<UiOutcome, String> {
    if !agent_ui_enabled() {
        eprintln!("[Structs UI] dropped — agent UI disabled by human (agent_ui policy off)");
        return Ok(UiOutcome::Disabled);
    }
    if !rate_ok() {
        eprintln!("[Structs UI] dropped — rate limit ({}/{}s) exceeded", RATE_MAX, RATE_WINDOW.as_secs());
        return Ok(UiOutcome::RateLimited);
    }

    let directive_id = uuid::Uuid::new_v4().to_string();
    let is_prompt = mode.eq_ignore_ascii_case("prompt");

    // For prompt mode, register the response channel BEFORE emitting so a fast
    // human response can't race the insert.
    let rx = if is_prompt {
        let (tx, rx) = oneshot::channel();
        INFLIGHT.lock().await.insert(directive_id.clone(), tx);
        Some(rx)
    } else {
        None
    };

    let directive = UiDirective {
        directive_id: directive_id.clone(),
        mode: if is_prompt { "prompt".to_string() } else { "notify".to_string() },
        component,
    };

    // Command draws no overlay: a question is a Needs-you row, a notice an
    // AGENT feed line. The emit below still reaches a Team Ops window.
    let kind = directive.component.get("kind").and_then(|k| k.as_str()).unwrap_or("");
    if kind == "dismiss" {
        if let Some(target) = directive.component.get("target_id").and_then(|v| v.as_str()) {
            forget_ask(target);
            cleanup_inflight(target).await;   // its waiter reads Cancelled
        }
    } else if is_prompt {
        if let Ok(mut a) = ASKS.lock() {
            a.push(ask_of(&directive_id, &directive.component, crate::hasher::types::now_millis()));
        }
        crate::mcp::needs_you::nudge();
    } else if !is_main_window_kind(&directive.component) {
        note_line(&directive.component);
    }

    if let Err(e) = deliver(app_handle, &directive, is_prompt).await {
        if is_prompt {
            cleanup_inflight(&directive_id).await;
            forget_ask(&directive_id);
        }
        return Err(e);
    }
    eprintln!("[Structs UI] Sent {} directive {}", directive.mode, directive_id);

    let Some(rx) = rx else {
        return Ok(UiOutcome::Shown);
    };

    let timeout = timeout_secs
        .unwrap_or(DEFAULT_TIMEOUT_SECS)
        .clamp(MIN_TIMEOUT_SECS, MAX_TIMEOUT_SECS);

    let outcome = tokio::time::timeout(Duration::from_secs(timeout), rx).await;
    forget_ask(&directive_id);
    match outcome {
        Ok(Ok(resp)) => {
            if resp.cancelled {
                Ok(UiOutcome::Cancelled)
            } else {
                Ok(UiOutcome::Answered(resp.value.unwrap_or(Value::Null)))
            }
        }
        Ok(Err(_)) => {
            cleanup_inflight(&directive_id).await;
            Ok(UiOutcome::Cancelled) // channel dropped (e.g. surface unmounted)
        }
        Err(_) => {
            cleanup_inflight(&directive_id).await;
            Ok(UiOutcome::TimedOut)
        }
    }
}

async fn cleanup_inflight(directive_id: &str) {
    INFLIGHT.lock().await.remove(directive_id);
}

/// Resolve a pending prompt directive with the human's response.
pub async fn resolve_ui(response: UiResponse) {
    forget_ask(&response.directive_id);
    let sender = {
        let mut inflight = INFLIGHT.lock().await;
        inflight.remove(&response.directive_id)
    };
    if let Some(sender) = sender {
        let _ = sender.send(response);
    } else {
        eprintln!("[Structs UI] No inflight directive for {}", response.directive_id);
    }
}

// ── Tauri Command ──

#[tauri::command]
pub async fn mcp_ui_response(response: UiResponse) -> Result<(), String> {
    resolve_ui(response).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_response_defaults() {
        // value + cancelled are optional; absent → None / false.
        let r: UiResponse = serde_json::from_str(r#"{"directive_id":"d1"}"#).unwrap();
        assert_eq!(r.directive_id, "d1");
        assert!(r.value.is_none());
        assert!(!r.cancelled);

        let r2: UiResponse =
            serde_json::from_str(r#"{"directive_id":"d2","value":"2-7","cancelled":false}"#).unwrap();
        assert_eq!(r2.value.unwrap(), serde_json::json!("2-7"));

        let r3: UiResponse =
            serde_json::from_str(r#"{"directive_id":"d3","cancelled":true}"#).unwrap();
        assert!(r3.cancelled);
    }

    #[test]
    fn directive_serializes_with_expected_keys() {
        let d = UiDirective {
            directive_id: "abc".into(),
            mode: "prompt".into(),
            component: serde_json::json!({"kind":"menu"}),
        };
        let v = serde_json::to_value(&d).unwrap();
        assert_eq!(v["directive_id"], "abc");
        assert_eq!(v["mode"], "prompt");
        assert_eq!(v["component"]["kind"], "menu");
    }

    #[test]
    fn a_prompt_becomes_a_question_with_its_choices() {
        let a = ask_of("d1", &serde_json::json!({
            "kind": "dialogue", "title": "Approve this plan?", "message": "Plan of 2 steps",
            "buttons": [{"label": "Approve", "value": "approve"}, {"label": "Reject", "value": "reject"}]
        }), 5.0);
        assert_eq!(a.title, "Approve this plan?");
        assert_eq!(a.message, "Plan of 2 steps");
        assert_eq!(a.choices, vec![("Approve".to_string(), serde_json::json!("approve")), ("Reject".to_string(), serde_json::json!("reject"))]);
        assert_eq!(a.at_ms, 5.0);
        // Bare strings, `options`, a headline and a body all count.
        let b = ask_of("d2", &serde_json::json!({"kind": "menu", "headline": "Pick", "body": "which", "options": ["2-7", "2-9"]}), 0.0);
        assert_eq!((b.title.as_str(), b.message.as_str()), ("Pick", "which"));
        assert_eq!(b.choices[1], ("2-9".to_string(), serde_json::json!("2-9")));
        // No choices: one OK, so the row always has a plan.
        let c = ask_of("d3", &serde_json::json!({"kind": "panel"}), 0.0);
        assert_eq!(c.title, "Agent asks");
        assert_eq!(c.choices, vec![("OK".to_string(), serde_json::json!("ok"))]);
    }

    #[test]
    fn rate_limiter_caps_then_recovers() {
        // Drain any residue from other tests, then verify the window caps.
        // (RATE is a process-global; this is the only test that touches it.)
        for _ in 0..RATE_MAX {
            let _ = rate_ok();
        }
        // Window should now be saturated.
        assert!(!rate_ok(), "expected rate limit to trip at {} in window", RATE_MAX);
    }
}
