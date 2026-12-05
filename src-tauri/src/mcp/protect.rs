//! Protect my own planet and fleet (r24 B4; owner decision 2026-12-05).
//!
//! Defend and Response were built for the roster: Defend never wired a web on
//! the primary's own planet and Response never recalled the primary's fleet
//! or switched its Command Ship back on. That is why Nov 18 went unanswered
//! in the fixtures. Most players want the armada to cover their own planet
//! and fleet too, so this is one setting, default **on**:
//!
//! * **Defend** guards the primary's Command Ship (CANON: "Defend guards only
//!   the Command Ship"); the primary signs at index 0.
//! * **Response** recalls the primary's fleet, reactivates its Command Ship
//!   and starts its rebuild when it died, signing at index 0.
//!
//! Off is exactly the behaviour before this file existed. A player who steers
//! his own assets turns it off in Settings; nothing here ever writes it off.
//!
//! Each flip is a revision in the Orders log (`order_revisions`), so it has a
//! `set by`, an Undo and a place in every doctrine version. The first launch
//! that finds no file records `Protect on · default`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, RwLock};

use crate::mcp::feed::Actor;

const FILENAME: &str = "protect.json";
/// The id the Orders log keeps Protect's revisions under (`read_doc`).
pub const DOC_ID: &str = "protect";
/// The name its revisions carry.
pub const NAME: &str = "Protect";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Protect {
    /// Defend and Response cover the primary's own planet and fleet. On.
    pub protect_own: bool,
}

impl Default for Protect {
    fn default() -> Self {
        Self { protect_own: true }
    }
}

static STATE: LazyLock<RwLock<Protect>> = LazyLock::new(|| {
    RwLock::new(if cfg!(test) { Protect::default() } else { crate::mcp::config_store::load_config(FILENAME) })
});

pub fn get() -> Protect {
    STATE.read().map(|p| p.clone()).unwrap_or_default()
}

/// Is Protect on? Defend and Response read this once per scan.
pub fn on() -> bool {
    get().protect_own
}

/// Write the setting and keep it. No revision: [`flip`] records one, and the
/// Orders log's own Undo / Redo come through here (`write_doc`).
pub fn set(p: Protect) -> Result<(), String> {
    if !cfg!(test) {
        crate::mcp::config_store::try_save_config(FILENAME, &p)?;
    }
    if let Ok(mut s) = STATE.write() {
        *s = p;
    }
    crate::mcp::schedule::mark_dirty();
    Ok(())
}

/// The setting as the Orders log reads it: one switch, worded like an
/// Order's (`Protect on`, `Protect off`).
pub fn doc() -> Value {
    json!({ "enabled": on() })
}

/// The Orders log writing a document back (Undo / Redo).
pub fn write_doc(doc: &Value) -> Result<(), String> {
    let want = doc.get("enabled").and_then(|v| v.as_bool()).ok_or("Protect: enabled must be on or off")?;
    set(Protect { protect_own: want })
}

/// The version's words: `Protect on · from Settings`. Pure.
pub fn words(protect_own: bool, via: Option<&str>) -> String {
    let state = if protect_own { "on" } else { "off" };
    match via.filter(|v| !v.is_empty()) {
        Some(v) => format!("{NAME} {state} · {v}"),
        None => format!("{NAME} {state}"),
    }
}

/// Turn Protect on or off and record it as a revision by `actor`. A flip to
/// the state it already has records nothing.
pub fn flip(protect_own: bool, actor: Actor, via: Option<&str>) -> Result<Value, String> {
    let before = on();
    if before == protect_own {
        return Ok(view());
    }
    set(Protect { protect_own })?;
    crate::mcp::order_revisions::record_setting(
        actor.as_str(),
        DOC_ID,
        NAME,
        words(protect_own, via),
        vec![crate::mcp::order_revisions::Change { path: "enabled".into(), from: Some(json!(before)), to: Some(json!(protect_own)) }],
        false,
    );
    Ok(view())
}

/// `{protect_own, words}` for Settings and Doctrine.
pub fn view() -> Value {
    let p = get();
    json!({ "protect_own": p.protect_own, "words": words(p.protect_own, None) })
}

/// At launch: an install with no file has the default (on). Write it and
/// record `Protect on · default` once, so the change every existing install
/// sees on update is a version like any other. Never writes it off.
pub fn start() {
    let Some(path) = crate::mcp::config_store::config_path(FILENAME) else { return };
    if !matches!(crate::mcp::config_store::read_state::<Protect>(&path), crate::mcp::config_store::FileRead::Missing) {
        return;
    }
    let p = get();
    if set(p.clone()).is_err() {
        return;
    }
    crate::mcp::order_revisions::record_setting(
        Actor::You.as_str(),
        DOC_ID,
        NAME,
        words(p.protect_own, Some("default")),
        vec![crate::mcp::order_revisions::Change { path: "enabled".into(), from: None, to: Some(json!(p.protect_own)) }],
        true,
    );
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `{protect_own, words}`.
#[tauri::command]
pub async fn mcp_protect() -> Result<Value, String> {
    Ok(view())
}

/// Settings' switch: `{protect_own}` → the new state. Recorded as
/// `Protect on · from Settings` by whoever acts.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_protect_set(window: tauri::WebviewWindow, protect_own: bool) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    set_impl(protect_own).await
}

/// [`mcp_protect_set`] past its window gate (the web board's route).
pub async fn set_impl(protect_own: bool) -> Result<Value, String> {
    let by = crate::mcp::feed::acting_actor();
    tokio::task::spawn_blocking(move || flip(protect_own, by, Some("from Settings"))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protect_is_on_by_default_and_for_an_older_file() {
        assert!(Protect::default().protect_own, "default on (owner decision 2026-12-05)");
        let empty: Protect = serde_json::from_str("{}").unwrap();
        assert!(empty.protect_own, "a file without the field reads as on");
        let off: Protect = serde_json::from_str(r#"{"protect_own": false}"#).unwrap();
        assert!(!off.protect_own, "a player's off is kept");
    }

    #[test]
    fn a_version_reads_like_the_boards() {
        assert_eq!(words(true, Some("default")), "Protect on · default");
        assert_eq!(words(true, Some("from Settings")), "Protect on · from Settings");
        assert_eq!(words(false, Some("from Settings")), "Protect off · from Settings");
        assert_eq!(words(false, None), "Protect off");
    }

    /// A flip is one revision in the Orders log, with an Undo that puts it
    /// back through `write_doc`; a flip to the same state is none.
    #[test]
    fn a_flip_is_a_revision_and_undo_puts_it_back() {
        let _l = crate::mcp::order_book::test_lock();
        set(Protect::default()).unwrap();
        let before = crate::mcp::order_revisions::history(None, 500).len();
        flip(true, Actor::You, Some("from Settings")).unwrap();
        assert_eq!(crate::mcp::order_revisions::history(None, 500).len(), before, "on → on records nothing");

        let v = flip(false, Actor::You, Some("from Settings")).unwrap();
        assert_eq!(v["protect_own"], false);
        assert!(!on());
        let rows = crate::mcp::order_revisions::history(None, 500);
        let r = &rows[0];
        assert_eq!(r["words"], "Protect off · from Settings");
        assert_eq!(r["actor"], "YOU");
        assert_eq!(r["order"], "Protect");
        let rev = r["undo"]["rev"].as_u64().expect("an Undo");

        let u = crate::mcp::order_revisions::revert(rev, Actor::You).unwrap();
        assert!(on(), "Undo turns it back on");
        assert!(u.words.starts_with("Protect on"), "{}", u.words);
        assert!(!u.words.contains("Order"), "Protect is not an Order: {}", u.words);
        set(Protect::default()).unwrap();
    }
}
