//! Interface preferences the Rust side keeps (r24 A3): `Show accounts`.
//!
//! The app picks the signer and keeps accounts out of the way (MODEL §4):
//! opening views say `owner` / `member · rank 3`, and a founder or replicant
//! account appears only in a Ticket's Signs as row and the four ambiguities.
//! `show_accounts` makes the signer explicit everywhere for a player who
//! wants it; the Dossier, rows and Tickets read it.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, RwLock};

const FILENAME: &str = "ui_prefs.json";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct UiPrefs {
    /// Name the signing account everywhere (Settings ▸ Show accounts). Off.
    pub show_accounts: bool,
}

static PREFS: LazyLock<RwLock<UiPrefs>> = LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config(FILENAME)));

pub fn get() -> UiPrefs {
    PREFS.read().map(|p| p.clone()).unwrap_or_default()
}

#[allow(dead_code)] // for Rust rows that name accounts (needs_you, after 1D)
pub fn show_accounts() -> bool {
    get().show_accounts
}

/// Pure: `prefs` with the fields `patch` names changed.
pub fn patched(prefs: &UiPrefs, patch: &Value) -> UiPrefs {
    let mut out = prefs.clone();
    if let Some(b) = patch.get("show_accounts").and_then(|v| v.as_bool()) {
        out.show_accounts = b;
    }
    out
}

fn json_of(p: &UiPrefs) -> Value {
    json!({ "show_accounts": p.show_accounts })
}

/// The preferences: `{show_accounts}`.
#[tauri::command]
pub async fn mcp_ui_prefs() -> Result<Value, String> {
    Ok(json_of(&get()))
}

/// Change preferences; answers the whole set. Written before it answers.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_ui_prefs_set(show_accounts: Option<bool>) -> Result<Value, String> {
    let next = patched(&get(), &json!({ "show_accounts": show_accounts }));
    crate::mcp::config_store::try_save_config(FILENAME, &next)?;
    if let Ok(mut p) = PREFS.write() {
        *p = next.clone();
    }
    Ok(json_of(&next))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accounts_stay_out_of_the_way_by_default() {
        assert!(!UiPrefs::default().show_accounts);
        let old: UiPrefs = serde_json::from_str("{}").unwrap();
        assert!(!old.show_accounts, "a file from before the setting reads as off");
    }

    #[test]
    fn a_patch_changes_only_what_it_names() {
        let on = patched(&UiPrefs::default(), &json!({ "show_accounts": true }));
        assert!(on.show_accounts);
        assert_eq!(patched(&on, &json!({ "show_accounts": null })), on, "absent leaves it");
        assert!(!patched(&on, &json!({ "show_accounts": false })).show_accounts);
    }
}
