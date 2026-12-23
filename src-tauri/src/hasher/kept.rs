//! Our replicants' solved proofs, from solved to landed.
//!
//! A proof solved while its Order is on hold (or off for its player, or while
//! the signer is paused) used to be refused at signing and lost. It is kept
//! now, with its claim on the cycle, and goes out by itself once nothing
//! holds it; until then it can be sent or dropped by hand.

use crate::hasher::types::now_millis;
use crate::mcp::types::TaskType;
use serde_json::{json, Value};
use std::sync::LazyLock;
use tauri::AppHandle;

#[derive(Clone, Debug, PartialEq)]
pub enum State {
    /// On its way through the signing queue.
    Signing,
    /// Not sent, and why (`Order Raid holding`).
    Held(String),
}

#[derive(Clone, Debug)]
pub struct Kept {
    pub object_id: String,
    pub index: u32,
    pub kind: TaskType,
    pub nonce: String,
    pub proof: String,
    /// The cycle it was solved for.
    pub anchor: u64,
    pub difficulty: u64,
    pub solved_ms: f64,
    pub state: State,
}

impl Kept {
    /// The context its completion signs under, which is also what a hold asks
    /// about. A raid's object is its fleet, kept as it is.
    pub fn context(&self) -> crate::mcp::types::Context {
        match crate::mcp::types::StructId::parse(&self.object_id) {
            Ok(sid) => crate::mcp::types::Context::completion(&sid, self.kind),
            Err(_) => crate::mcp::types::Context::parse(&format!("pow_complete:{}:{}", self.object_id, self.kind.as_str().to_ascii_lowercase())),
        }
    }
    /// Sent by hand it is your act, not the Order's, so the Order's hold does
    /// not stop it (the signer's pause still does).
    pub fn hand_context(&self) -> crate::mcp::types::Context {
        crate::mcp::types::Context::parse(&format!("proof_sent:{}:{}", self.object_id, self.kind.as_str().to_ascii_lowercase()))
    }
    fn json(&self) -> Value {
        let (state, why) = match &self.state {
            State::Signing => ("signing", None),
            State::Held(w) => ("held", Some(w.as_str())),
        };
        json!({
            "object": self.object_id, "index": self.index, "kind": self.kind, "anchor": self.anchor,
            "difficulty": self.difficulty, "solved_ms": self.solved_ms, "state": state, "why": why,
        })
    }
}

static KEPT: LazyLock<dashmap::DashMap<String, Kept>> = LazyLock::new(dashmap::DashMap::new);

pub fn signing(k: &Kept) {
    KEPT.insert(k.object_id.clone(), Kept { state: State::Signing, ..k.clone() });
}

pub fn hold(k: &Kept, why: &str) {
    KEPT.insert(k.object_id.clone(), Kept { state: State::Held(why.to_string()), ..k.clone() });
}

/// Landed, refused or out of date. Only this cycle's: a newer proof for the
/// same struct is not this one's to clear.
pub fn done(object_id: &str, anchor: u64) {
    KEPT.remove_if(object_id, |_, k| k.anchor == anchor);
}

/// Take a held proof out to send it. `None` if there is none, or it is
/// already on its way.
fn take_held(object_id: &str) -> Option<Kept> {
    let mut e = KEPT.get_mut(object_id)?;
    if e.state == State::Signing {
        return None;
    }
    e.state = State::Signing;
    Some(e.clone())
}

/// The held proofs nothing holds any more. `why` answers for a context.
fn freed(why: impl Fn(&str) -> Option<String>) -> Vec<String> {
    KEPT.iter()
        .filter(|k| matches!(k.state, State::Held(_)))
        .filter(|k| why(&k.context().to_string()).is_none())
        .map(|k| k.object_id.clone())
        .collect()
}

/// Send what is free to go. Called every timer tick; costs nothing when
/// nothing is kept.
pub fn sweep(app: &AppHandle) {
    if KEPT.is_empty() {
        return;
    }
    for id in freed(crate::mcp::order_book::refusal_why) {
        if let Some(k) = take_held(&id) {
            super::submit_virtual(app, k, false);
        }
    }
}

pub fn list() -> Value {
    let mut rows: Vec<Kept> = KEPT.iter().map(|k| k.value().clone()).collect();
    rows.sort_by(|a, b| a.solved_ms.total_cmp(&b.solved_ms));
    json!({ "rows": rows.iter().map(Kept::json).collect::<Vec<_>>(), "read_at_ms": now_millis() })
}

/// Send one held proof now, whatever holds its Order.
pub fn send(app: &AppHandle, object_id: &str) -> Result<Value, String> {
    if crate::mcp::order_book::signer_paused() {
        return Err("Signing is paused.".into());
    }
    let k = take_held(object_id).ok_or("That proof has already gone.")?;
    super::submit_virtual(app, k, true);
    Ok(json!({ "ok": true, "object": object_id }))
}

/// Throw one held proof away. Its struct can be hashed again.
pub fn drop_one(object_id: &str) -> Result<Value, String> {
    let gone = KEPT.remove_if(object_id, |_, k| matches!(k.state, State::Held(_)));
    let (_, k) = gone.ok_or("That proof has already gone.")?;
    super::PENDING_COMPLETIONS.remove_if(object_id, |_, a| *a == k.anchor);
    Ok(json!({ "ok": true, "object": object_id }))
}

#[tauri::command(async)]
pub fn mcp_proofs_kept() -> Value {
    list()
}

#[tauri::command(async)]
pub fn mcp_proof_send(app: AppHandle, window: tauri::WebviewWindow, object: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    send(&app, object.trim())
}

#[tauri::command(async)]
pub fn mcp_proof_drop(window: tauri::WebviewWindow, object: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    drop_one(object.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept(id: &str, kind: TaskType, anchor: u64) -> Kept {
        Kept { object_id: id.into(), index: 3, kind, nonce: "7".into(), proof: "00ab".into(), anchor, difficulty: 4, solved_ms: 1.0, state: State::Signing }
    }

    #[test]
    fn a_held_proof_waits_goes_once_and_keeps_its_claim() {
        let k = kept("5-88101", TaskType::Mine, 500);
        hold(&k, "Order Harvest holding");
        super::super::note_completion_in_flight("5-88101", 500);
        assert!(!freed(|c| (c == "pow_complete:5-88101:mine").then(|| "Order Harvest holding".into())).contains(&"5-88101".to_string()));
        assert!(freed(|_| None).contains(&"5-88101".to_string()));
        assert_eq!(super::super::completion_in_flight("5-88101"), Some(500), "nobody solves it again meanwhile");
        assert!(take_held("5-88101").is_some());
        assert!(take_held("5-88101").is_none(), "one send, not two");
        assert!(drop_one("5-88101").is_err(), "on its way: too late to drop");
        done("5-88101", 499);
        assert!(KEPT.contains_key("5-88101"), "another cycle's end is not this one's");
        done("5-88101", 500);
        assert!(!KEPT.contains_key("5-88101"));
        super::super::clear_completion_in_flight("5-88101");
    }

    #[test]
    fn dropping_frees_the_struct() {
        hold(&kept("5-88102", TaskType::Refine, 700), "signer paused");
        super::super::note_completion_in_flight("5-88102", 700);
        drop_one("5-88102").unwrap();
        assert_eq!(super::super::completion_in_flight("5-88102"), None);
        assert!(drop_one("5-88102").is_err());
    }

    #[test]
    fn a_hold_asks_by_the_same_words_a_completion_signs_under() {
        let raid = kept("9-61", TaskType::Raid, 1);
        assert_eq!(raid.context().to_string(), "pow_complete:9-61:raid");
        assert_eq!(crate::mcp::order_book::order_of_context(&raid.context().to_string()).map(|o| o.id), Some("raid"));
        assert_eq!(crate::mcp::order_book::order_of_context(&raid.hand_context().to_string()).map(|o| o.id), None, "your act, not the Order's");
    }
}
