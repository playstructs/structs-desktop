//! Seats: the one right a shared deck can carry (P6-D; DESIGN §2 Deck / seat,
//! N14, D6, B13:4–4b).
//!
//! Vesk shares a deck with `Vesk's seat` and `Can hold Vesk's Orders`, Direct
//! to Orrin. Orrin's app then reads Vesk's Orders strip read only and may send
//! ONE kind of act: a Hold (Stand down, Hold all Orders) or the Resume of what
//! that seat held. It never pauses the signer and never signs anything.
//!
//! Transport (D6): a timeline event of type [`EVENT_TYPE`] in the room the
//! code was posted to (`matrix/decks.rs` sends and receives it). The RIGHT
//! lives here, in the receiving app: a [`Share`] Vesk made, persisted in
//! `seat_shares.json`, naming the code, the room, and the grantee's full
//! Matrix id as the directory resolved it when Vesk shared. Nothing in an
//! incoming event grants anything; [`judge`] reads every event as untrusted
//! and enforces only what a live share with `can_hold` allows:
//!
//!   1. the sender is the grantee's Matrix id exactly (a look-alike localpart
//!      on another homeserver is somebody else), and not this app itself;
//!   2. the event is in the room the code was posted to;
//!   3. the code names a share THIS player made with their own seat;
//!   4. the share is not revoked and carries `can_hold`;
//!   5. the event is fresh (sent after the share, within [`FRESH_MS`]) and
//!      never seen before (event ids are remembered), so a replay or a backlog
//!      replayed at sign-in holds nothing;
//!   6. the act is `hold` with scope `stand_down` or `all`, or `resume` of
//!      Orders this seat itself holds now — anything else is refused;
//!   7. at most [`MAX_PER_MIN`] acts a minute per share.
//!
//! An accepted act runs through `order_book::hold_voiced` / `resume_voiced`
//! with actor GUILD and the holder's voice, so Vesk's Activity reads
//! `GUILD Orrin stood down 6 Orders · Vesk's seat`. A refusal the grantee sent
//! is answered (`ack` with `ok:false`) and logged; an event from anyone else
//! gets no answer at all.
//!
//! ▲ Revoke code drops the right at once (no Undo returns it).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::feed::{self, Actor, FeedLine};
use crate::mcp::order_book::{self, HoldScope, Voice};

/// The timeline event type every seat frame travels as.
pub const EVENT_TYPE: &str = "structs.seat";
/// The frame version this app speaks.
pub const VERSION: u64 = 1;
/// How old an act may be when it arrives. A hold is a now-or-never act: one
/// that waited longer (the owner's app was closed) is not applied later.
pub const FRESH_MS: f64 = 120_000.0;
/// Clock skew allowed between the homeserver's stamp and this machine.
pub const SKEW_MS: f64 = 30_000.0;
/// Acts a minute one share may carry.
pub const MAX_PER_MIN: usize = 6;
/// Event ids remembered against replay.
const SEEN_CAP: usize = 500;
const FILE: &str = "seat_shares.json";

/// One code this player posted (a deck share). With `seat == "owner"` it is a
/// seat on this player; `can_hold` is the right.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Share {
    pub code: String,
    /// The deck (workspace) shared and its title.
    pub deck: String,
    pub title: String,
    /// This player (the seat's owner) and their name.
    pub owner: String,
    pub owner_name: String,
    /// `opener` (cards re-point to whoever opens it) or `owner`.
    pub seat: String,
    pub can_hold: bool,
    /// The room the code was posted to, and its words (`Direct · Orrin`).
    pub room_id: String,
    pub room_label: String,
    /// The one player a Direct post named; empty for a room post.
    #[serde(default)]
    pub grantee: String,
    #[serde(default)]
    pub grantee_name: String,
    /// The grantee's full Matrix id, resolved when the share was made.
    #[serde(default)]
    pub grantee_mxid: String,
    /// Where the deck itself is stored: `state` (room state, D7) or
    /// `event` (a timeline event, where the room keeps no state for us).
    #[serde(default)]
    pub stored: String,
    /// The message announcing it (redacted on revoke).
    #[serde(default)]
    pub message_id: String,
    pub created_ms: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revoked_ms: Option<f64>,
    /// The Orders this seat's holds hold now (only these may it resume).
    #[serde(default)]
    pub held: Vec<String>,
    /// When accepted acts landed (the per-minute cap).
    #[serde(default)]
    pub recent: Vec<f64>,
}

impl Share {
    pub fn live(&self) -> bool {
        self.revoked_ms.is_none()
    }
    /// `Vesk's seat`.
    pub fn seat_words(&self) -> String {
        format!("{}\u{2019}s seat", self.owner_name)
    }
    pub fn view(&self) -> Value {
        json!({
            "code": self.code, "deck": self.deck, "title": self.title, "seat": self.seat,
            "can_hold": self.can_hold, "room_id": self.room_id, "room_label": self.room_label,
            "grantee": self.grantee, "grantee_name": self.grantee_name, "stored": self.stored,
            "created_ms": self.created_ms, "revoked_ms": self.revoked_ms,
            "held": self.held.iter().filter(|id| order_book::is_held_by_seat(id, &self.code)).collect::<Vec<_>>(),
        })
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
struct SeatFile {
    #[serde(default)]
    shares: Vec<Share>,
    #[serde(default)]
    seen: Vec<String>,
}

static STORE: LazyLock<Mutex<SeatFile>> = LazyLock::new(|| Mutex::new(load()));

fn load() -> SeatFile {
    if cfg!(test) {
        return SeatFile::default();
    }
    crate::mcp::config_store::load_config(FILE)
}
fn save(f: &SeatFile) {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(FILE, f);
    }
}
fn store() -> std::sync::MutexGuard<'static, SeatFile> {
    STORE.lock().unwrap_or_else(|p| p.into_inner())
}

// Older holds stored a display name and the share stored its Order IDs.
// Recover a code only when those records identify a single share.
fn restore_old_holds() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let recorded = store().shares.clone();
        order_book::restore_seat_codes(&recorded);
    });
}

/// Every share this player made, newest first.
pub fn shares() -> Vec<Share> {
    restore_old_holds();
    let mut v = store().shares.clone();
    v.sort_by(|a, b| b.created_ms.partial_cmp(&a.created_ms).unwrap_or(std::cmp::Ordering::Equal));
    v
}
pub fn share(code: &str) -> Option<Share> {
    store().shares.iter().find(|s| s.code == code).cloned()
}
/// Record a new share (a code is never reused).
pub fn remember(s: Share) {
    let mut f = store();
    f.shares.retain(|x| x.code != s.code);
    f.shares.push(s);
    save(&f);
}
/// ▲ Revoke code: the code stops answering and the right is gone. Returns the
/// share as it was, or `None` for a code this player never posted.
pub fn revoke(code: &str) -> Option<Share> {
    let mut f = store();
    let s = f.shares.iter_mut().find(|s| s.code == code)?;
    if s.revoked_ms.is_none() {
        s.revoked_ms = Some(now_millis());
    }
    let out = s.clone();
    save(&f);
    Some(out)
}

// ── Incoming events ──────────────────────────────────────────────────────────

/// One seat event as sync delivered it. Every field is somebody else's.
#[derive(Clone, Debug, PartialEq)]
pub struct Incoming {
    pub room_id: String,
    pub sender: String,
    pub event_id: String,
    /// `origin_server_ts`.
    pub ts: f64,
    pub content: Value,
}

/// What the owner's app does with an incoming event.
#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    /// Hold Orders under this share.
    Hold { code: String, scope: HoldScope },
    /// Resume these (all held by this seat).
    Resume { code: String, ids: Vec<String> },
    /// Answer with the seat's status (read only).
    Status { code: String },
    /// The grantee asked for something the right does not cover: answered
    /// `ok:false` with these words, and logged.
    Refuse { code: String, why: String },
    /// Not for us, or from someone the share does not name: no answer.
    Ignore(&'static str),
}

/// The seat frame's op, if this is a frame this app speaks.
fn op_of(c: &Value) -> Option<&str> {
    if c.get("v").and_then(|v| v.as_u64()) != Some(VERSION) {
        return None;
    }
    c.get("op").and_then(|o| o.as_str())
}

/// Judge one event against this player's shares. Pure: `shares` and `seen`
/// are the store's, `me` this app's player id, `me_mxid` its Matrix id.
pub fn judge(shares: &[Share], seen: &[String], me: &str, me_mxid: &str, ev: &Incoming, now: f64) -> Verdict {
    if ev.sender == me_mxid {
        return Verdict::Ignore("own echo");
    }
    let Some(op) = op_of(&ev.content) else { return Verdict::Ignore("not a seat frame") };
    if op == "ack" || op == "status" {
        return Verdict::Ignore("an answer, not an ask");
    }
    if ev.event_id.is_empty() || seen.iter().any(|s| s == &ev.event_id) {
        return Verdict::Ignore("seen");
    }
    let code = ev.content.get("code").and_then(|c| c.as_str()).unwrap_or("");
    let Some(s) = shares.iter().find(|s| s.code == code && s.owner == me && s.seat == "owner") else {
        return Verdict::Ignore("no seat by that code");
    };
    if s.room_id != ev.room_id {
        return Verdict::Ignore("not the room the code was posted to");
    }
    // A Direct share names one Matrix id; a room post names nobody, so only a
    // read (ask) can come from its members, and it carries no right.
    if !s.grantee_mxid.is_empty() && ev.sender != s.grantee_mxid {
        return Verdict::Ignore("not the player the code was posted to");
    }
    if ev.content.get("owner").and_then(|o| o.as_str()) != Some(me) {
        return Verdict::Ignore("a seat on somebody else");
    }
    if ev.ts + SKEW_MS < s.created_ms || now - ev.ts > FRESH_MS || ev.ts > now + SKEW_MS {
        return Verdict::Ignore("stale");
    }
    let code = s.code.clone();
    if !s.live() {
        return Verdict::Refuse { code, why: "code revoked".into() };
    }
    match op {
        "ask" => Verdict::Status { code },
        "hold" | "resume" if !s.can_hold || s.grantee_mxid.is_empty() => {
            Verdict::Refuse { code, why: "this seat is read only".into() }
        }
        _ if s.recent.iter().filter(|t| now - **t < 60_000.0).count() >= MAX_PER_MIN => {
            Verdict::Refuse { code, why: "too many holds this minute".into() }
        }
        "hold" => match ev.content.get("scope").and_then(|x| x.as_str()) {
            Some("stand_down") => Verdict::Hold { code, scope: HoldScope::StandDown },
            Some("all") => Verdict::Hold { code, scope: HoldScope::All },
            _ => Verdict::Refuse { code, why: "a seat holds by Stand down or Hold all only".into() },
        },
        "resume" => {
            let mine: Vec<String> = s.held.clone();
            let asked: Vec<String> = match ev.content.get("ids").and_then(|x| x.as_array()) {
                Some(a) => a.iter().filter_map(|x| x.as_str()).map(String::from).collect(),
                None => mine.clone(),
            };
            let ids: Vec<String> = asked.into_iter().filter(|id| mine.contains(id)).collect();
            if ids.is_empty() {
                Verdict::Refuse { code, why: "nothing this seat holds".into() }
            } else {
                Verdict::Resume { code, ids }
            }
        }
        _ => Verdict::Refuse { code, why: "a seat carries Hold only".into() },
    }
}

// ── Frames (pure) ────────────────────────────────────────────────────────────

/// Orrin's app: hold `owner`'s Orders through `code`.
pub fn hold_frame(code: &str, owner: &str, scope: &str, nonce: &str) -> Value {
    json!({ "v": VERSION, "op": "hold", "code": code, "owner": owner, "scope": scope, "nonce": nonce })
}
/// Orrin's app: resume what the seat held (`ids` none = all of them).
pub fn resume_frame(code: &str, owner: &str, ids: Option<&[String]>, nonce: &str) -> Value {
    let mut f = json!({ "v": VERSION, "op": "resume", "code": code, "owner": owner, "nonce": nonce });
    if let Some(ids) = ids {
        f["ids"] = json!(ids);
    }
    f
}
/// Orrin's app: read the seat (the strip's counts).
pub fn ask_frame(code: &str, owner: &str, nonce: &str) -> Value {
    json!({ "v": VERSION, "op": "ask", "code": code, "owner": owner, "nonce": nonce })
}

/// The owner's strip, as the seat reads it: `Vesk's Orders 12 running ·
/// 1 holding · 1 blocked by power`. Pure over the rows.
pub fn status_of(rows: &[order_book::OrderRow], share: &Share) -> Value {
    let counts = order_book::counts(rows);
    let mut blocked_by: Vec<String> = Vec::new();
    for r in rows.iter().filter(|r| r.state == "blocked") {
        if let Some(b) = r.blocked_by.as_ref() {
            if !blocked_by.contains(b) {
                blocked_by.push(b.clone());
            }
        }
    }
    let held: Vec<&String> = share.held.iter().filter(|id| rows.iter().any(|r| r.id == id.as_str() && r.hold.as_ref().and_then(|h| h.seat_code.as_deref()) == Some(share.code.as_str()))).collect();
    json!({
        "owner": share.owner, "name": share.owner_name, "seat": share.seat_words(),
        "can_hold": share.can_hold && share.live(),
        "orders": counts, "blocked_by": blocked_by,
        "stand_down_n": order_book::stand_down_ids().len(), "all_n": rows.len(),
        "held_by_seat": held, "at_ms": now_millis(),
    })
}

/// The owner's power as the roster last read it (`{load, capacity}` in mW), for
/// the seat's Power card; `null` before the roster has swept.
fn primary_power(owner: &str) -> Value {
    let snap = crate::mcp::roster_cache::snapshot_json();
    snap.get("rows")
        .and_then(|r| r.as_array())
        .and_then(|rows| rows.iter().find(|r| r["role"] == "primary" && r["player_id"].as_str() == Some(owner) && r["err"].is_null()))
        .map(|r| json!({ "load": r.get("load").cloned().unwrap_or(Value::Null), "capacity": r.get("capacity").cloned().unwrap_or(Value::Null) }))
        .unwrap_or(Value::Null)
}
/// [`status_of`] with the owner's power: what an answer carries.
fn status_now(s: &Share) -> Value {
    let mut v = status_of(&order_book::rows(), s);
    if !cfg!(test) {
        v["power"] = primary_power(&s.owner);
    }
    v
}

/// The owner's answer to an act (`re` = the asker's nonce).
pub fn ack_frame(code: &str, re: &str, ok: bool, why: Option<&str>, result: Value, status: Value) -> Value {
    let mut f = json!({ "v": VERSION, "op": "ack", "code": code, "re": re, "ok": ok, "result": result, "status": status });
    if let Some(w) = why {
        f["why"] = json!(w);
    }
    f
}

// ── The owner's app: enforce ─────────────────────────────────────────────────

/// Mark an event seen (replay guard), whatever came of it.
pub fn note_seen(event_id: &str) {
    if event_id.is_empty() {
        return;
    }
    let mut f = store();
    if f.seen.iter().any(|s| s == event_id) {
        return;
    }
    f.seen.push(event_id.to_string());
    let n = f.seen.len();
    if n > SEEN_CAP {
        f.seen.drain(0..n - SEEN_CAP);
    }
    save(&f);
}

/// Judge `ev` against the store and carry out what the share allows. Returns
/// the answer frame to send back (`None`: send nothing). Blocking (a hold
/// flips Order switches): run it off the async runtime.
pub fn receive(me: &str, me_mxid: &str, ev: &Incoming) -> Option<Value> {
    let now = now_millis();
    let verdict = {
        let f = store();
        judge(&f.shares, &f.seen, me, me_mxid, ev, now)
    };
    if !matches!(verdict, Verdict::Ignore("seen") | Verdict::Ignore("own echo") | Verdict::Ignore("not a seat frame")) {
        note_seen(&ev.event_id);
    }
    let nonce = ev.content.get("nonce").and_then(|n| n.as_str()).unwrap_or("").chars().take(64).collect::<String>();
    enforce(verdict, &nonce, now)
}

/// The enforcement half of [`receive`], given a verdict.
pub fn enforce(verdict: Verdict, nonce: &str, now: f64) -> Option<Value> {
    if matches!(verdict, Verdict::Status { .. } | Verdict::Hold { .. } | Verdict::Resume { .. }) { restore_old_holds(); }
    match verdict {
        Verdict::Ignore(why) => {
            if why != "seen" && why != "own echo" && why != "not a seat frame" && why != "an answer, not an ask" {
                crate::mcp::telemetry::tlog("seat", crate::mcp::telemetry::Sev::Notice, format!("seat event ignored: {why}"));
            }
            None
        }
        Verdict::Status { code } => {
            let s = share(&code)?;
            Some(ack_frame(&code, nonce, true, None, Value::Null, status_now(&s)))
        }
        Verdict::Refuse { code, why } => {
            let s = share(&code);
            if let Some(s) = s.as_ref() {
                let mut line = FeedLine::new(Actor::Guild, format!("{}\u{2019}s act refused \u{b7} {why} \u{b7} {}", s.grantee_name, s.seat_words()));
                line.subject = Some(feed::Ref::new("player", &s.grantee, Some(s.grantee_name.clone())));
                line.severity = Some("warn".into());
                if !cfg!(test) {
                    feed::push(line);
                }
            }
            crate::mcp::telemetry::tlog("seat", crate::mcp::telemetry::Sev::Notice, format!("seat act refused on {code}: {why}"));
            Some(ack_frame(&code, nonce, false, Some(&why), Value::Null, Value::Null))
        }
        Verdict::Hold { code, scope } => {
            let s = share(&code)?;
            let voice = Voice { seat_code: code.clone(), who: s.grantee_name.clone(), who_id: s.grantee.clone(), tail: s.seat_words() };
            let r = order_book::hold_voiced(&scope, Actor::Guild, Some(&voice));
            let newly: Vec<String> = r["newly"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            let s = {
                let mut f = store();
                let Some(x) = f.shares.iter_mut().find(|x| x.code == code) else { return None };
                for id in newly {
                    if !x.held.contains(&id) {
                        x.held.push(id);
                    }
                }
                x.held.retain(|id| order_book::is_held_by_seat(id, &code));
                x.recent.retain(|t| now - *t < 60_000.0);
                x.recent.push(now);
                let out = x.clone();
                save(&f);
                out
            };
            let result = json!({
                "scope": match scope { HoldScope::StandDown => "stand_down", HoldScope::All => "all", HoldScope::Ids(_) => "ids" },
                "held": r["held"], "newly": r["newly"], "resume_n": s.held.len(), "dropped_writes": r["dropped_writes"], "line": r["line"],
            });
            Some(ack_frame(&code, nonce, true, None, result, status_now(&s)))
        }
        Verdict::Resume { code, ids } => {
            let s = share(&code)?;
            let voice = Voice { seat_code: code.clone(), who: s.grantee_name.clone(), who_id: s.grantee.clone(), tail: s.seat_words() };
            let r = order_book::resume_voiced(Some(ids), Actor::Guild, Some(&voice));
            let s = {
                let mut f = store();
                let Some(x) = f.shares.iter_mut().find(|x| x.code == code) else { return None };
                x.held.retain(|id| order_book::is_held_by_seat(id, &code));
                x.recent.retain(|t| now - *t < 60_000.0);
                x.recent.push(now);
                let out = x.clone();
                save(&f);
                out
            };
            let result = json!({ "resumed": r["resumed"], "resume_n": s.held.len(), "line": r["line"] });
            Some(ack_frame(&code, nonce, true, None, result, status_now(&s)))
        }
    }
}

// ── The holder's app: answers ────────────────────────────────────────────────

/// A seat this app opened (from a code), as the holder sees it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Opened {
    pub code: String,
    pub room_id: String,
    pub owner: String,
    pub owner_name: String,
    /// The owner's Matrix id: the sender of the deck record. Only its answers count.
    pub owner_mxid: String,
    pub can_hold: bool,
}

static OPENED: LazyLock<Mutex<Vec<Opened>>> = LazyLock::new(|| Mutex::new(Vec::new()));
type Waiter = tokio::sync::oneshot::Sender<Value>;
static WAITERS: LazyLock<Mutex<Vec<(String, Waiter)>>> = LazyLock::new(|| Mutex::new(Vec::new()));

pub fn note_opened(o: Opened) {
    let mut v = OPENED.lock().unwrap_or_else(|p| p.into_inner());
    v.retain(|x| x.code != o.code);
    v.push(o);
}
pub fn opened(code: &str) -> Option<Opened> {
    OPENED.lock().unwrap_or_else(|p| p.into_inner()).iter().find(|o| o.code == code).cloned()
}
/// Wait for the owner's answer to `nonce`.
pub fn wait_for(nonce: &str) -> tokio::sync::oneshot::Receiver<Value> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    WAITERS.lock().unwrap_or_else(|p| p.into_inner()).push((nonce.to_string(), tx));
    rx
}
pub fn forget_wait(nonce: &str) {
    WAITERS.lock().unwrap_or_else(|p| p.into_inner()).retain(|(n, _)| n != nonce);
}

/// Is this answer from the seat's owner, in the seat's room? Pure.
pub fn answer_ok(o: &Opened, ev: &Incoming) -> bool {
    !o.owner_mxid.is_empty()
        && ev.sender == o.owner_mxid
        && ev.room_id == o.room_id
        && op_of(&ev.content).is_some_and(|op| op == "ack" || op == "status")
}

/// An answer reached the holder's app: hand it to whoever waits on its
/// nonce. Returns the frame when it was a real answer (for the window's
/// `seat-status`), else `None`.
pub fn answered(ev: &Incoming) -> Option<Value> {
    let code = ev.content.get("code").and_then(|c| c.as_str())?;
    let o = opened(code)?;
    if !answer_ok(&o, ev) {
        return None;
    }
    let re = ev.content.get("re").and_then(|r| r.as_str()).unwrap_or("");
    let mut w = WAITERS.lock().unwrap_or_else(|p| p.into_inner());
    if let Some(i) = w.iter().position(|(n, _)| n == re) {
        let (_, tx) = w.remove(i);
        let _ = tx.send(ev.content.clone());
    }
    Some(ev.content.clone())
}

/// A fresh nonce for one ask.
pub fn nonce() -> String {
    use rand::Rng;
    let mut r = rand::thread_rng();
    (0..16).map(|_| format!("{:x}", r.gen_range(0..16u8))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const VESK: &str = "1-195";
    const VESK_MX: &str = "@1-195:hydro.example";
    const ORRIN: &str = "1-311";
    const ORRIN_MX: &str = "@1-311:hydro.example";
    const DM: &str = "!dm-vesk-orrin:hydro.example";
    const CODE: &str = "7Q4M-K2XA-9TBE";

    fn share(can_hold: bool, at: f64) -> Share {
        Share {
            code: CODE.into(), deck: "Night-shift".into(), title: "Night shift".into(),
            owner: VESK.into(), owner_name: "Vesk".into(), seat: "owner".into(), can_hold,
            room_id: DM.into(), room_label: "Direct · Orrin".into(),
            grantee: ORRIN.into(), grantee_name: "Orrin".into(), grantee_mxid: ORRIN_MX.into(),
            stored: "state".into(), message_id: "$m".into(), created_ms: at, ..Default::default()
        }
    }
    fn ev(sender: &str, room: &str, id: &str, ts: f64, content: Value) -> Incoming {
        Incoming { room_id: room.into(), sender: sender.into(), event_id: id.into(), ts, content }
    }

    #[test]
    fn the_grant_check_refuses_everything_the_right_does_not_cover() {
        let now = 1_000_000_000.0;
        let s = vec![share(true, now - 60_000.0)];
        let hold = hold_frame(CODE, VESK, "stand_down", "n1");
        let ok = ev(ORRIN_MX, DM, "$h1", now - 1000.0, hold.clone());
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &ok, now), Verdict::Hold { code: CODE.into(), scope: HoldScope::StandDown });
        // No grant at all: nothing, and no answer.
        assert_eq!(judge(&[], &[], VESK, VESK_MX, &ok, now), Verdict::Ignore("no seat by that code"));
        // The same localpart on another homeserver is somebody else.
        let spoof = ev("@1-311:evil.example", DM, "$h2", now - 1000.0, hold.clone());
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &spoof, now), Verdict::Ignore("not the player the code was posted to"));
        // Another room.
        let elsewhere = ev(ORRIN_MX, "!lobby:hydro.example", "$h3", now - 1000.0, hold.clone());
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &elsewhere, now), Verdict::Ignore("not the room the code was posted to"));
        // A replay of an event already handled.
        assert_eq!(judge(&s, &["$h1".into()], VESK, VESK_MX, &ok, now), Verdict::Ignore("seen"));
        // Sent before the share, or too long ago: a backlog holds nothing.
        let early = ev(ORRIN_MX, DM, "$h4", now - 120_000.0, hold.clone());
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &early, now), Verdict::Ignore("stale"));
        let old = ev(ORRIN_MX, DM, "$h5", now - FRESH_MS - 1.0, hold.clone());
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &old, now), Verdict::Ignore("stale"));
        // Somebody else's seat named in the frame.
        let other = ev(ORRIN_MX, DM, "$h6", now - 1000.0, hold_frame(CODE, "1-9", "stand_down", "n"));
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &other, now), Verdict::Ignore("a seat on somebody else"));
        // The app's own echo, a frame of another version.
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &ev(VESK_MX, DM, "$h7", now, hold.clone()), now), Verdict::Ignore("own echo"));
        let mut v2 = hold.clone();
        v2["v"] = json!(2);
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &ev(ORRIN_MX, DM, "$h8", now, v2), now), Verdict::Ignore("not a seat frame"));
        // A read-only seat: answered, refused.
        let ro = vec![share(false, now - 60_000.0)];
        assert_eq!(judge(&ro, &[], VESK, VESK_MX, &ok, now), Verdict::Refuse { code: CODE.into(), why: "this seat is read only".into() });
        // …but a read is fine.
        let ask = ev(ORRIN_MX, DM, "$a1", now, ask_frame(CODE, VESK, "n2"));
        assert_eq!(judge(&ro, &[], VESK, VESK_MX, &ask, now), Verdict::Status { code: CODE.into() });
        // Revoked.
        let mut rv = share(true, now - 60_000.0);
        rv.revoked_ms = Some(now - 10.0);
        assert_eq!(judge(&[rv], &[], VESK, VESK_MX, &ok, now), Verdict::Refuse { code: CODE.into(), why: "code revoked".into() });
        // Hold only: no pause, no signed act, no hold by ids.
        let pause = ev(ORRIN_MX, DM, "$p", now, json!({ "v": 1, "op": "pause_signer", "code": CODE, "owner": VESK }));
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &pause, now), Verdict::Refuse { code: CODE.into(), why: "a seat carries Hold only".into() });
        let ids = ev(ORRIN_MX, DM, "$i", now, json!({ "v": 1, "op": "hold", "code": CODE, "owner": VESK, "scope": { "ids": ["harvest"] } }));
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &ids, now), Verdict::Refuse { code: CODE.into(), why: "a seat holds by Stand down or Hold all only".into() });
        // Resume only what this seat holds.
        let res = ev(ORRIN_MX, DM, "$r", now, resume_frame(CODE, VESK, Some(&["harvest".into()]), "n3"));
        assert_eq!(judge(&s, &[], VESK, VESK_MX, &res, now), Verdict::Refuse { code: CODE.into(), why: "nothing this seat holds".into() });
        // The per-minute cap.
        let mut busy = share(true, now - 60_000.0);
        busy.recent = vec![now - 1.0; MAX_PER_MIN];
        assert_eq!(judge(&[busy], &[], VESK, VESK_MX, &ok, now), Verdict::Refuse { code: CODE.into(), why: "too many holds this minute".into() });
        // A room post names nobody: no right at all.
        let mut room = share(true, now - 60_000.0);
        room.grantee_mxid.clear();
        let any = ev("@1-500:hydro.example", DM, "$x", now, hold.clone());
        assert_eq!(judge(&[room], &[], VESK, VESK_MX, &any, now), Verdict::Refuse { code: CODE.into(), why: "this seat is read only".into() });
    }

    /// The two-app simulation (B13:4b): Orrin's app frames a Stand down, the
    /// event crosses as sync delivers it, Vesk's app enforces it under Vesk's
    /// grant and logs it GUILD; Vesk's answer reaches Orrin's app, which takes
    /// it only from Vesk. Without the grant the same event holds nothing.
    #[test]
    fn two_apps_orrin_holds_vesks_orders_under_the_grant_and_vesk_logs_it_guild() {
        let _l = order_book::test_lock();
        let _g = crate::mcp::tx_gate::test_exclusive();
        // Nothing held to start with (another test may have left a hold).
        order_book::resume(None, Actor::You);
        let now = now_millis();

        // ── Orrin's app: the frame its Hold ▾ › Stand down sends.
        note_opened(Opened { code: CODE.into(), room_id: DM.into(), owner: VESK.into(), owner_name: "Vesk".into(), owner_mxid: VESK_MX.into(), can_hold: true });
        let n = nonce();
        let frame = hold_frame(CODE, VESK, "stand_down", &n);
        let sync = json!({ "rooms": { "join": { DM: { "timeline": { "events": [
            { "type": EVENT_TYPE, "sender": ORRIN_MX, "event_id": "$sd1", "origin_server_ts": now - 500.0, "content": frame }
        ] } } } } });
        let incoming = crate::matrix::decks::seat_events_in(&sync);
        assert_eq!(incoming.len(), 1);

        // ── Vesk's app WITHOUT a grant: nothing happens, nobody is answered.
        {
            let mut f = store();
            f.shares.clear();
            f.seen.clear();
        }
        assert!(receive(VESK, VESK_MX, &incoming[0]).is_none());
        assert!(order_book::held_ids().is_empty(), "no grant, no hold");

        // ── Vesk's app WITH the grant (Share · Vesk's seat · Can hold · Direct Orrin).
        {
            let mut f = store();
            f.seen.clear();
        }
        remember(share(true, now - 60_000.0));
        let ack = receive(VESK, VESK_MX, &incoming[0]).expect("answered");
        assert_eq!(ack["ok"], true, "{ack}");
        assert_eq!(ack["re"], n.as_str());
        assert_eq!(ack["result"]["held"].as_array().unwrap().len(), 6, "Stand down holds the six: {ack}");
        assert_eq!(ack["result"]["resume_n"], 6);
        assert_eq!(ack["result"]["line"]["actor"], "GUILD");
        assert_eq!(ack["result"]["line"]["words"], "Orrin stood down 6 Orders \u{b7} Vesk\u{2019}s seat");
        assert_eq!(ack["status"]["orders"]["holding"].as_u64().map(|h| h >= 6), Some(true), "{ack}");
        assert!(order_book::is_held("raid") && order_book::is_held("response"));
        let held = order_book::rows().into_iter().find(|r| r.id == "raid").and_then(|r| r.hold).expect("held row");
        assert_eq!(held.by, "Orrin", "the row says who held it");

        // The same event again (a sync retried): no second hold, no answer.
        assert!(receive(VESK, VESK_MX, &incoming[0]).is_none());

        // ── Orrin's app takes the answer, and only from Vesk in that room.
        let rx = wait_for(&n);
        let fake = ev("@1-195:evil.example", DM, "$ack0", now, ack.clone());
        assert!(answered(&fake).is_none(), "an answer from a look-alike is ignored");
        let real = ev(VESK_MX, DM, "$ack1", now, ack.clone());
        assert!(answered(&real).is_some());
        let got = rx.blocking_recv().expect("delivered");
        assert_eq!(got["result"]["resume_n"], 6);

        // Resume just Raid. A subsequent local hold belongs to the owner,
        // even if an older status still listed Raid under this code.
        order_book::resume(Some(vec!["raid".into()]), Actor::You);
        order_book::hold(&HoldScope::Ids(vec!["raid".into()]), Actor::You);
        let partial = ev(ORRIN_MX, DM, "$partial", now_millis(),
            resume_frame(CODE, VESK, Some(&["raid".into(), "response".into()]), "n8"));
        let ack = receive(VESK, VESK_MX, &partial).expect("answered");
        assert_eq!(ack["result"]["resumed"], json!(["response"]));
        assert!(order_book::is_held("raid"));
        assert_eq!(ack["status"]["held_by_seat"].as_array().unwrap().len(), 4);

        // Resume the remaining holds placed through this code.
        let r = ev(ORRIN_MX, DM, "$rs1", now_millis(), resume_frame(CODE, VESK, None, "n9"));
        let ack = receive(VESK, VESK_MX, &r).expect("answered");
        assert_eq!(ack["ok"], true, "{ack}");
        assert_eq!(ack["result"]["resumed"].as_array().unwrap().len(), 4);
        assert_eq!(ack["result"]["line"]["words"], "Orrin resumed 4 Orders \u{b7} Vesk\u{2019}s seat");
        assert_eq!(order_book::held_ids(), vec!["raid"]);
        order_book::resume(Some(vec!["raid".into()]), Actor::You);

        // ── ▲ Revoke code: the next hold is refused, and answered as such.
        revoke(CODE);
        let again = ev(ORRIN_MX, DM, "$sd2", now_millis(), hold_frame(CODE, VESK, "all", "n10"));
        let ack = receive(VESK, VESK_MX, &again).expect("refused, answered");
        assert_eq!(ack["ok"], false);
        assert_eq!(ack["why"], "code revoked");
        assert!(order_book::held_ids().is_empty(), "a revoked code holds nothing");
        store().shares.clear();
    }

    #[test]
    fn a_seats_status_reads_the_owners_strip() {
        let s = share(true, 1.0);
        let v = status_of(&[], &s);
        assert_eq!(v["seat"], "Vesk\u{2019}s seat");
        assert_eq!(v["can_hold"], true);
        assert_eq!(v["stand_down_n"], 6);
    }
}
