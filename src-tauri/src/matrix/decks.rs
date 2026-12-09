//! Deck codes and seat traffic over Matrix (P6-D; DESIGN §2 Deck / seat, §5b
//! Deck row, D6, D7; boards B13:4, 4′, 4a, 4b).
//!
//! A SHORT CODE (`DECK 7Q4M-K2XA-9TBE`) names a deck record kept in the room
//! the code was posted to, as room state `structs.deck` keyed by the code
//! (D7). Where the room keeps no state for this player (a guild room reserves
//! state for power 50), the same record goes as a timeline event of that type
//! instead; both are indexed from sync. A message announcing the code goes
//! beside it, so every client reads `DECK 7Q4M-K2XA-9TBE · Night shift`.
//!
//! ▲ Revoke code overwrites the record with `{revoked:true}` (state) or posts
//! that tombstone (event), redacts the announcement, and drops the seat's
//! right in `mcp/seat.rs`. Nothing returns it: a new Share makes a new code.
//!
//! A record is somebody else's JSON. [`clean_record`] keeps only what a deck
//! is (title, tabs, cards with plain ids and small params) and refuses an
//! owner's seat offered by anyone but that owner: the record's `seat.owner`
//! must be the SENDER's own player id, so nobody can hand Orrin a seat on
//! Vesk that Vesk never shared.
//!
//! SEATS. Seat frames (`structs.seat`, see `mcp/seat.rs`) arrive here from
//! sync: asks and acts go to the owner's enforcement, answers to the holder's
//! waiters. Only the primary identity holds seats.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use crate::mcp::seat::{self, Incoming};

/// Room state (or timeline) type of a deck record.
pub const DECK_TYPE: &str = "structs.deck";
/// The key the announcement carries its summary under.
pub const DECK_KEY: &str = "structs.deck";
const ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTVWXYZ";
const MAX_CARDS: usize = 60;
const MAX_TABS: usize = 12;
const MAX_PARAMS: usize = 2048;

// ── Codes (pure) ─────────────────────────────────────────────────────────────

/// A fresh code: 12 characters from an alphabet with no 0/O, 1/I/L or U,
/// grouped 4-4-4 (`7Q4M-K2XA-9TBE`).
pub fn new_code() -> String {
    use rand::Rng;
    let mut r = rand::thread_rng();
    let raw: String = (0..12).map(|_| ALPHABET[r.gen_range(0..ALPHABET.len())] as char).collect();
    format!("{}-{}-{}", &raw[0..4], &raw[4..8], &raw[8..12])
}

/// `DECK 7q4m k2xa 9tbe`, `7Q4MK2XA9TBE` … → `7Q4M-K2XA-9TBE`; `None` for
/// anything that is not one.
pub fn parse_code(s: &str) -> Option<String> {
    let t = s.trim();
    let t = t.strip_prefix("DECK").or_else(|| t.strip_prefix("deck")).or_else(|| t.strip_prefix("Deck")).unwrap_or(t);
    let raw: String = t.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_ascii_uppercase();
    if raw.len() != 12 || !raw.bytes().all(|b| ALPHABET.contains(&b)) {
        return None;
    }
    Some(format!("{}-{}-{}", &raw[0..4], &raw[4..8], &raw[8..12]))
}

// ── Records (pure) ───────────────────────────────────────────────────────────

fn clean_text(v: Option<&Value>, max: usize) -> String {
    v.and_then(|x| x.as_str())
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .take(max)
        .collect::<String>()
        .trim()
        .to_string()
}
fn plain_id(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The record a share writes: the layout's tabs and cards, who shared it, and
/// the seat. Pure.
pub fn record(code: &str, title: &str, layout: &Value, from: (&str, &str), seat: (&str, bool)) -> Value {
    let (pid, name) = from;
    let (kind, can_hold) = seat;
    let cards: Vec<Value> = layout
        .get("cards")
        .and_then(|c| c.as_array())
        .map(|a| {
            a.iter()
                .map(|c| {
                    let mut o = json!({ "id": c["id"], "type": c["type"], "params": c.get("params").cloned().unwrap_or(json!({})), "w": c.get("w").cloned().unwrap_or(json!(1)) });
                    if let Some(t) = c.get("tab").filter(|t| t.is_string()) {
                        o["tab"] = t.clone();
                    }
                    if let Some(t) = c.get("title").filter(|t| t.is_string()) {
                        o["title"] = t.clone();
                    }
                    o
                })
                .collect()
        })
        .unwrap_or_default();
    let mut seat_v = json!({ "kind": kind });
    if kind == "owner" {
        seat_v["owner"] = json!(pid);
        seat_v["name"] = json!(name);
        seat_v["can_hold"] = json!(can_hold);
    }
    json!({
        "v": 1, "code": code, "title": title,
        "tabs": layout.get("tabs").cloned().unwrap_or(json!([])),
        "cards": cards,
        "from": { "player": pid, "name": name },
        "seat": seat_v,
        "at_ms": crate::hasher::types::now_millis(),
    })
}

/// A record as a reader may trust it, or why not. `sender_pid` is the
/// player id of the Matrix account that wrote it. Pure.
pub fn clean_record(v: &Value, sender_pid: &str) -> Result<Value, String> {
    if v.get("revoked").and_then(|r| r.as_bool()) == Some(true) {
        return Err("that code was revoked".into());
    }
    if v.get("v").and_then(|x| x.as_u64()) != Some(1) {
        return Err("not a deck this app reads".into());
    }
    let code = v.get("code").and_then(|c| c.as_str()).and_then(parse_code).ok_or("not a deck code")?;
    let title = {
        let t = clean_text(v.get("title"), 60);
        if t.is_empty() { "Deck".to_string() } else { t }
    };
    let mut tabs = Vec::new();
    for t in v.get("tabs").and_then(|t| t.as_array()).map(|a| a.as_slice()).unwrap_or(&[]).iter().take(MAX_TABS) {
        let key = t.get("key").and_then(|k| k.as_str()).unwrap_or("");
        if !plain_id(key, 32) {
            continue;
        }
        let label = clean_text(t.get("label"), 40);
        tabs.push(json!({ "key": key, "label": if label.is_empty() { key.to_string() } else { label } }));
    }
    let mut cards = Vec::new();
    for c in v.get("cards").and_then(|c| c.as_array()).map(|a| a.as_slice()).unwrap_or(&[]).iter().take(MAX_CARDS) {
        let id = c.get("id").and_then(|x| x.as_str()).unwrap_or("");
        let ty = c.get("type").and_then(|x| x.as_str()).unwrap_or("");
        if crate::mcp::terminal::sane_card_id(id).is_none() || !plain_id(ty, 32) {
            continue;
        }
        let params = c.get("params").cloned().filter(|p| p.is_object()).unwrap_or(json!({}));
        if params.to_string().len() > MAX_PARAMS {
            continue;
        }
        let w = c.get("w").and_then(|x| x.as_u64()).unwrap_or(1).clamp(1, 3);
        let mut o = json!({ "id": id, "type": ty, "params": params, "w": w });
        if let Some(tab) = c.get("tab").and_then(|x| x.as_str()).filter(|t| plain_id(t, 32)) {
            o["tab"] = json!(tab);
        }
        let ct = clean_text(c.get("title"), 60);
        if !ct.is_empty() {
            o["title"] = json!(ct);
        }
        cards.push(o);
    }
    let from_name = {
        let n = clean_text(v.get("from").and_then(|f| f.get("name")), 40);
        if n.is_empty() { sender_pid.to_string() } else { n }
    };
    let seat_in = v.get("seat").cloned().unwrap_or(json!({}));
    let seat = match seat_in.get("kind").and_then(|k| k.as_str()) {
        Some("owner") => {
            let owner = seat_in.get("owner").and_then(|o| o.as_str()).unwrap_or("");
            if owner != sender_pid {
                return Err("a seat offered by someone other than its owner".into());
            }
            json!({ "kind": "owner", "owner": owner, "name": from_name, "can_hold": seat_in.get("can_hold").and_then(|c| c.as_bool()).unwrap_or(false) })
        }
        _ => json!({ "kind": "opener" }),
    };
    Ok(json!({
        "code": code, "title": title, "tabs": tabs, "cards": cards,
        "from": { "player": sender_pid, "name": from_name },
        "seat": seat,
    }))
}

/// The announcement's words: `DECK 7Q4M-K2XA-9TBE · Night shift · 2 tabs ·
/// 8 cards · Vesk's seat · can hold`. Pure.
pub fn body_for(rec: &Value) -> String {
    let n = |k: &str| rec.get(k).and_then(|x| x.as_array()).map(|a| a.len()).unwrap_or(0);
    let plural = |n: usize, w: &str| format!("{n} {w}{}", if n == 1 { "" } else { "s" });
    let mut out = format!(
        "DECK {} \u{b7} {} \u{b7} {} \u{b7} {}",
        rec["code"].as_str().unwrap_or(""),
        rec["title"].as_str().unwrap_or("Deck"),
        plural(n("tabs").max(1), "tab"),
        plural(n("cards"), "card")
    );
    if rec["seat"]["kind"] == "owner" {
        out.push_str(&format!(" \u{b7} {}\u{2019}s seat", rec["from"]["name"].as_str().unwrap_or("")));
        if rec["seat"]["can_hold"] == true {
            out.push_str(" \u{b7} can hold");
        }
    }
    out
}

// ── Sync: the deck index and seat frames ─────────────────────────────────────

#[derive(Clone, Debug)]
struct Indexed {
    room_id: String,
    sender: String,
    content: Value,
}

/// Every deck record sync has shown this app, by code (latest wins).
static INDEX: LazyLock<Mutex<HashMap<String, Indexed>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn events_of<'a>(room: &'a Value, part: &str) -> &'a [Value] {
    room.get(part).and_then(|t| t.get("events")).and_then(|e| e.as_array()).map(|a| a.as_slice()).unwrap_or(&[])
}

/// Deck records in a sync batch: `(code, room, sender, content)`. Pure.
pub fn decks_in(sync: &Value) -> Vec<(String, String, String, Value)> {
    let mut out = Vec::new();
    let Some(rooms) = sync.get("rooms").and_then(|r| r.get("join")).and_then(|j| j.as_object()) else { return out };
    for (room_id, room) in rooms {
        for ev in events_of(room, "state").iter().chain(events_of(room, "timeline").iter()) {
            if ev.get("type").and_then(|t| t.as_str()) != Some(DECK_TYPE) {
                continue;
            }
            let content = ev.get("content").cloned().unwrap_or(Value::Null);
            let key = ev
                .get("state_key")
                .and_then(|k| k.as_str())
                .filter(|k| !k.is_empty())
                .or_else(|| content.get("code").and_then(|c| c.as_str()))
                .and_then(parse_code);
            let (Some(code), Some(sender)) = (key, ev.get("sender").and_then(|s| s.as_str())) else { continue };
            out.push((code, room_id.clone(), sender.to_string(), content));
        }
    }
    out
}

/// Seat frames in a sync batch, as untrusted [`Incoming`]s. Pure.
pub fn seat_events_in(sync: &Value) -> Vec<Incoming> {
    let mut out = Vec::new();
    let Some(rooms) = sync.get("rooms").and_then(|r| r.get("join")).and_then(|j| j.as_object()) else { return out };
    for (room_id, room) in rooms {
        for ev in events_of(room, "timeline") {
            if ev.get("type").and_then(|t| t.as_str()) != Some(seat::EVENT_TYPE) || ev.get("state_key").is_some() {
                continue;
            }
            let (Some(sender), Some(id)) = (ev.get("sender").and_then(|s| s.as_str()), ev.get("event_id").and_then(|s| s.as_str())) else {
                continue;
            };
            let Some(content) = ev.get("content").filter(|c| c.is_object()) else { continue };
            out.push(Incoming {
                room_id: room_id.clone(),
                sender: sender.to_string(),
                event_id: id.to_string(),
                ts: ev.get("origin_server_ts").and_then(|t| t.as_f64()).unwrap_or(0.0),
                content: content.clone(),
            });
        }
    }
    out
}

/// Called by the sync loop after every batch (client.rs, P6-D). Indexes deck
/// records; hands seat asks and acts to the owner's enforcement (primary
/// identity only) and answers to the holder's waiters.
pub fn on_sync(app: &tauri::AppHandle, guild_key: &str, session: &super::store::Session, v: &Value) {
    let decks = decks_in(v);
    if !decks.is_empty() {
        let mut ix = INDEX.lock().unwrap_or_else(|p| p.into_inner());
        for (code, room_id, sender, content) in decks {
            ix.insert(code, Indexed { room_id, sender, content });
        }
    }
    let seat_evs = seat_events_in(v);
    if seat_evs.is_empty() {
        return;
    }
    // Seats are the primary's: a replicant's identity holds none.
    if super::store::player_of(guild_key).is_some() {
        return;
    }
    let Some(me) = super::directory::player_id_of(&session.user_id) else { return };
    let me_mxid = session.user_id.clone();
    let app = app.clone();
    let session = session.clone();
    tauri::async_runtime::spawn(async move {
        for ev in seat_evs {
            let op = ev.content.get("op").and_then(|o| o.as_str()).unwrap_or("").to_string();
            if op == "ack" || op == "status" {
                if let Some(frame) = seat::answered(&ev) {
                    let _ = crate::mcp::events::emit(&app, crate::mcp::events::AppEvent::Board { name: "seat-status", payload: frame });
                }
                continue;
            }
            let (me2, mx2, ev2) = (me.clone(), me_mxid.clone(), ev.clone());
            let answer = tokio::task::spawn_blocking(move || seat::receive(&me2, &mx2, &ev2)).await.ok().flatten();
            if let Some(frame) = answer {
                if let Err(e) = super::client::send_event(&session, &ev.room_id, seat::EVENT_TYPE, frame).await {
                    crate::mcp::telemetry::tlog("seat", crate::mcp::telemetry::Sev::Warn, format!("seat answer not sent: {e}"));
                }
                let _ = crate::mcp::events::emit(&app, crate::mcp::events::AppEvent::Board { name: "deck-shares", payload: json!({ "reason": "seat" }) });
            }
        }
    });
}

// ── Commands ─────────────────────────────────────────────────────────────────

fn primary() -> Result<(String, super::store::Session), String> {
    let key = super::primary_key().ok_or("no guild you belong to runs a comms server")?;
    let s = super::session_for(&key)?;
    Ok((key, s))
}
fn me_of(session: &super::store::Session) -> Result<String, String> {
    super::directory::player_id_of(&session.user_id).ok_or_else(|| "this comms account is not a player".to_string())
}
fn name_of(pid: &str) -> String {
    super::directory::get(pid).map(|i| i.username).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| pid.to_string())
}

/// Share a deck (B13:4): post its code to `to` — a player id (`Direct ·
/// ‹name›`) or a room — with the opener's seat or the sharer's own, and with
/// `can_hold` (owner's seat, Direct only) the one right. Signs nothing.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_deck_share(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    deck: String,
    to: String,
    seat: Option<String>,
    can_hold: Option<bool>,
    code: Option<String>,
    expected_layout: Option<Value>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    share_impl(&app, &deck, &to, seat.as_deref().unwrap_or("opener"), can_hold.unwrap_or(false), code.as_deref(), expected_layout.as_ref()).await
}

fn require_reviewed_layout(current: &Value, expected: Option<&Value>) -> Result<(), String> {
    if expected.is_some_and(|reviewed| reviewed != current) {
        return Err("Deck changed since review. Refresh the layout review before sharing.".into());
    }
    Ok(())
}

/// `code`: the one the Share Ticket showed (and may have copied) before it
/// posted; a fresh one when absent. A code this player already posted is
/// never reused.
pub(crate) async fn share_impl(app: &tauri::AppHandle, deck: &str, to: &str, seat_kind: &str, can_hold: bool, code: Option<&str>, expected_layout: Option<&Value>) -> Result<Value, String> {
    let (key, session) = primary()?;
    let me = me_of(&session)?;
    let my_name = name_of(&me);
    let deck = crate::mcp::terminal::sane_card_id(deck).ok_or("that is not a deck")?;
    let layout = serde_json::to_value(crate::mcp::terminal::terminal_layout_get(Some(deck.clone()))).map_err(|e| e.to_string())?;
    require_reviewed_layout(&layout, expected_layout)?;
    if layout["cards"].as_array().map(|a| a.is_empty()).unwrap_or(true) {
        return Err("an empty deck has nothing to share".into());
    }
    let seat_kind = if seat_kind == "owner" { "owner" } else { "opener" };
    let to = to.trim();
    let direct = matches!(super::refs::parse_id(to), Some((1, _)));
    if can_hold && !(seat_kind == "owner" && direct) {
        return Err("Can hold goes Direct to one player, with your seat".into());
    }
    if direct && to == me {
        return Err("that is you".into());
    }
    let title = layout.get("title").and_then(|t| t.as_str()).filter(|t| !t.trim().is_empty()).map(String::from).unwrap_or_else(|| deck.replace(['-', '_'], " "));
    let room_id = super::resolve_subject(&key, &session, to).await?;
    let (grantee, grantee_name, grantee_mxid, room_label) = if direct {
        let mx = super::directory::matrix_id_resolving(to).await?;
        let n = name_of(to);
        (to.to_string(), n.clone(), mx, format!("Direct \u{b7} {n}"))
    } else {
        let label = super::client::rooms_of(&key).into_iter().find(|r| r.room_id == room_id).map(|r| r.name).unwrap_or_else(|| to.to_string());
        (String::new(), String::new(), String::new(), label)
    };
    let code = match code.and_then(parse_code) {
        Some(c) if seat::share(&c).is_none() => c,
        _ => new_code(),
    };
    let rec = record(&code, &title, &layout, (&me, &my_name), (seat_kind, can_hold));
    let stored = match super::client::send_state(&session, &room_id, DECK_TYPE, &code, rec.clone()).await {
        Ok(_) => "state",
        Err(_) => {
            super::client::send_event(&session, &room_id, DECK_TYPE, rec.clone()).await?;
            "event"
        }
    };
    let body = body_for(&rec);
    let summary = json!({ "code": code, "title": title, "seat": rec["seat"] });
    let message_id = super::client::send_keyed(&session, &room_id, &body, DECK_KEY, summary).await.unwrap_or_default();
    INDEX.lock().unwrap_or_else(|p| p.into_inner()).insert(code.clone(), Indexed { room_id: room_id.clone(), sender: session.user_id.clone(), content: rec.clone() });
    seat::remember(seat::Share {
        code: code.clone(), deck: deck.clone(), title: title.clone(), owner: me.clone(), owner_name: my_name.clone(),
        seat: seat_kind.into(), can_hold, room_id: room_id.clone(), room_label: room_label.clone(),
        grantee: grantee.clone(), grantee_name: grantee_name.clone(), grantee_mxid,
        stored: stored.into(), message_id, created_ms: crate::hasher::types::now_millis(), ..Default::default()
    });
    let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::Board { name: "deck-shares", payload: json!({ "reason": "share", "code": code }) });
    Ok(json!({
        "code": code, "room_id": room_id, "room_label": room_label, "stored": stored, "title": title,
        "seat": seat_kind, "can_hold": can_hold, "grantee": grantee, "grantee_name": grantee_name,
        "owner": me, "owner_name": my_name, "body": body,
    }))
}

/// ▲ Revoke code: the code stops opening, the right is gone, the post is taken back.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_deck_revoke(app: tauri::AppHandle, window: tauri::WebviewWindow, code: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    revoke_impl(&app, &code).await
}

pub(crate) async fn revoke_impl(app: &tauri::AppHandle, code: &str) -> Result<Value, String> {
    let code = parse_code(code).ok_or("not a deck code")?;
    // The right goes first and locally: whatever the homeserver says next,
    // this app refuses the seat from now on.
    let s = seat::revoke(&code).ok_or("you never posted that code")?;
    let tomb = json!({ "v": 1, "code": code, "revoked": true, "at_ms": crate::hasher::types::now_millis() });
    let mut warn = Vec::new();
    if let Ok((_, session)) = primary() {
        let sent = if s.stored == "state" {
            super::client::send_state(&session, &s.room_id, DECK_TYPE, &code, tomb.clone()).await.map(|_| ())
        } else {
            super::client::send_event(&session, &s.room_id, DECK_TYPE, tomb.clone()).await.map(|_| ())
        };
        if let Err(e) = sent {
            warn.push(format!("the room still holds the record: {e}"));
        }
        if !s.message_id.is_empty() {
            let _ = super::client::redact(&session, &s.room_id, &s.message_id).await;
        }
    } else {
        warn.push("comms is not connected: the room still holds the record".into());
    }
    INDEX.lock().unwrap_or_else(|p| p.into_inner()).insert(code.clone(), Indexed { room_id: s.room_id.clone(), sender: String::new(), content: tomb });
    let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::Board { name: "deck-shares", payload: json!({ "reason": "revoke", "code": code }) });
    Ok(json!({ "code": code, "revoked": true, "had_hold": s.can_hold, "warn": warn }))
}

/// The codes this player posted (newest first), with their seats and what each holds.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_deck_shares() -> Value {
    json!({ "shares": seat::shares().iter().map(|s| s.view()).collect::<Vec<_>>() })
}

/// Open a code (⌘K `DECK …`): the record, cleaned, with its seat. The window
/// adds it to My decks or opens it once; with the owner's seat this app
/// remembers whose answers to take.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_deck_import(code: String) -> Result<Value, String> {
    let code = parse_code(&code).ok_or("not a deck code")?;
    let (key, session) = primary()?;
    let hit = INDEX.lock().unwrap_or_else(|p| p.into_inner()).get(&code).cloned();
    let hit = match hit {
        Some(h) if !h.sender.is_empty() => Some(h),
        Some(h) => return Err(if h.content.get("revoked").is_some() { "that code was revoked".into() } else { "no deck by that code".into() }),
        None => scan_rooms(&key, &session, &code).await,
    };
    let h = hit.ok_or("no deck by that code in any room you are in")?;
    let sender_pid = super::directory::player_id_of(&h.sender).ok_or("that deck was not posted by a player")?;
    let mut rec = clean_record(&h.content, &sender_pid)?;
    if rec["code"] != code.as_str() {
        return Err("that record names another code".into());
    }
    rec["room_id"] = json!(h.room_id);
    let me = me_of(&session).unwrap_or_default();
    rec["mine"] = json!(sender_pid == me);
    if rec["seat"]["kind"] == "owner" && sender_pid != me {
        seat::note_opened(seat::Opened {
            code: code.clone(), room_id: h.room_id.clone(), owner: sender_pid.clone(),
            owner_name: rec["from"]["name"].as_str().unwrap_or("").to_string(), owner_mxid: h.sender.clone(),
            can_hold: rec["seat"]["can_hold"] == true,
        });
    }
    Ok(rec)
}

/// The rooms' own state, for a code sync has not shown (a record older than
/// this session's first batch never reaches the index otherwise).
async fn scan_rooms(key: &str, session: &super::store::Session, code: &str) -> Option<Indexed> {
    for r in super::client::rooms_of(key).into_iter().filter(|r| r.joined).take(60) {
        let Ok(all) = super::client::room_state_all(session, &r.room_id).await else { continue };
        for ev in all.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
            if ev.get("type").and_then(|t| t.as_str()) == Some(DECK_TYPE) && ev.get("state_key").and_then(|k| k.as_str()) == Some(code) {
                let sender = ev.get("sender").and_then(|s| s.as_str()).unwrap_or("").to_string();
                let content = ev.get("content").cloned().unwrap_or(Value::Null);
                if content.get("revoked").is_some() {
                    return None;
                }
                return Some(Indexed { room_id: r.room_id.clone(), sender, content });
            }
        }
    }
    None
}

/// `mcp_seat_grant({player, deck})`: Share the deck Direct to `player` with
/// your seat and Can hold — the grant, in one call.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_seat_grant(app: tauri::AppHandle, window: tauri::WebviewWindow, player: String, deck: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    share_impl(&app, &deck, &player, "owner", true, None, None).await
}

/// `mcp_seat_revoke({code})`: drop a seat's right (▲ Revoke code).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_seat_revoke(app: tauri::AppHandle, window: tauri::WebviewWindow, code: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    revoke_impl(&app, &code).await
}

/// The holder's Hold ▾ on a seat (B13:4b): `scope` `stand_down` · `all` ·
/// `resume` (with `ids`, or all the seat holds). Sends the act to the owner's
/// app and waits for its answer: `{ok, why?, result, status}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_seat_hold(
    window: tauri::WebviewWindow,
    code: String,
    scope: String,
    owner: Option<String>,
    ids: Option<Vec<String>>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    seat_hold_impl(code, scope, owner, ids).await
}

/// `mcp_seat_hold` past its window gate: the web board's route, where the
/// bearer token is the operator.
pub(crate) async fn seat_hold_impl(
    code: String,
    scope: String,
    owner: Option<String>,
    ids: Option<Vec<String>>,
) -> Result<Value, String> {
    let code = parse_code(&code).ok_or("not a deck code")?;
    let o = seat::opened(&code).ok_or("open that deck code first")?;
    if owner.as_deref().is_some_and(|w| w != o.owner) {
        return Err("that code is a seat on somebody else".into());
    }
    if !o.can_hold {
        return Err(format!("{}\u{2019}s seat is read only", o.owner_name));
    }
    let n = seat::nonce();
    let frame = match scope.as_str() {
        "stand_down" | "all" => seat::hold_frame(&code, &o.owner, &scope, &n),
        "resume" => seat::resume_frame(&code, &o.owner, ids.as_deref(), &n),
        _ => return Err("a seat holds by Stand down or Hold all, or resumes".into()),
    };
    ask(&o, &n, frame, 20).await
}

/// Read a seat's strip from its owner's app (`Vesk's Orders 12 running · …`).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_seat_status(code: String) -> Result<Value, String> {
    let code = parse_code(&code).ok_or("not a deck code")?;
    let o = seat::opened(&code).ok_or("open that deck code first")?;
    let n = seat::nonce();
    ask(&o, &n, seat::ask_frame(&code, &o.owner, &n), 8).await
}

async fn ask(o: &seat::Opened, nonce: &str, frame: Value, secs: u64) -> Result<Value, String> {
    let (_, session) = primary()?;
    let rx = seat::wait_for(nonce);
    if let Err(e) = super::client::send_event(&session, &o.room_id, seat::EVENT_TYPE, frame).await {
        seat::forget_wait(nonce);
        return Err(e);
    }
    match tokio::time::timeout(std::time::Duration::from_secs(secs), rx).await {
        Ok(Ok(v)) => Ok(v),
        _ => {
            seat::forget_wait(nonce);
            Err(format!("{}\u{2019}s app did not answer", o.owner_name))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sharing_requires_the_reviewed_layout() {
        let reviewed = json!({"version": 3, "title":"Watch", "cards":[{"id":"energy", "params":{"id":"1-1"}}]});
        assert!(require_reviewed_layout(&reviewed, Some(&reviewed)).is_ok());
        assert!(require_reviewed_layout(&reviewed, None).is_ok()); // Legacy callers retain their contract.
        for replacement in [json!({"id":"energy","params":{"id":"1-2"}}), json!({"id":"energy","params":{"id":"1-1"},"tab":"other"})] {
            let mut changed=reviewed.clone(); changed["cards"][0]=replacement;
            assert!(require_reviewed_layout(&changed, Some(&reviewed)).is_err());
        }
        let mut changed=reviewed.clone(); changed["title"]=json!("New name");
        assert!(require_reviewed_layout(&changed, Some(&reviewed)).is_err());
        changed=reviewed.clone(); changed["version"]=json!(4);
        assert!(require_reviewed_layout(&changed, Some(&reviewed)).is_err());
    }

    #[test]
    fn codes_are_short_and_read_back_however_typed() {
        let c = new_code();
        assert_eq!(c.len(), 14);
        assert_eq!(parse_code(&c), Some(c.clone()));
        assert_eq!(parse_code("DECK 7q4m k2xa 9tbe").as_deref(), Some("7Q4M-K2XA-9TBE"));
        assert_eq!(parse_code("7Q4MK2XA9TBE").as_deref(), Some("7Q4M-K2XA-9TBE"));
        assert_eq!(parse_code("7Q4M-K2XA-9TB0"), None, "0 is not in the alphabet");
        assert_eq!(parse_code("terminal:eyJjYXJkcyI6W119"), None);
    }

    #[test]
    fn a_record_keeps_only_what_a_deck_is_and_a_seat_only_from_its_owner() {
        let layout = json!({ "title": "Night shift", "tabs": [{ "key": "overnight", "label": "Overnight" }, { "key": "bad key!", "label": "x" }],
            "cards": [{ "id": "energy-1", "type": "energy", "params": {}, "w": 1, "tab": "overnight" },
                      { "id": "../x", "type": "energy", "params": {} },
                      { "id": "big-1", "type": "player", "params": { "blob": "x".repeat(4000) } }] });
        let rec = record("7Q4M-K2XA-9TBE", "Night shift", &layout, ("1-195", "Vesk"), ("owner", true));
        assert_eq!(body_for(&rec), "DECK 7Q4M-K2XA-9TBE \u{b7} Night shift \u{b7} 2 tabs \u{b7} 3 cards \u{b7} Vesk\u{2019}s seat \u{b7} can hold");
        let clean = clean_record(&rec, "1-195").expect("clean");
        assert_eq!(clean["tabs"].as_array().unwrap().len(), 1);
        assert_eq!(clean["cards"].as_array().unwrap().len(), 1, "{clean}");
        assert_eq!(clean["seat"], json!({ "kind": "owner", "owner": "1-195", "name": "Vesk", "can_hold": true }));
        // Mallory posts a record claiming Vesk's seat: refused.
        assert!(clean_record(&rec, "1-666").is_err());
        // An opener's seat from anyone is fine; it carries no right.
        let open = record("7Q4M-K2XA-9TBE", "Night shift", &layout, ("1-195", "Vesk"), ("opener", true));
        assert_eq!(clean_record(&open, "1-195").unwrap()["seat"], json!({ "kind": "opener" }));
        // A revoked record opens nothing.
        assert!(clean_record(&json!({ "v": 1, "code": "7Q4M-K2XA-9TBE", "revoked": true }), "1-195").is_err());
        // Names are text: control characters go, length is capped.
        let mut hostile = rec.clone();
        hostile["title"] = json!("<img src=x onerror=alert(1)>\u{0007}".to_string() + &"y".repeat(100));
        let c = clean_record(&hostile, "1-195").unwrap();
        assert!(c["title"].as_str().unwrap().chars().count() <= 60 && !c["title"].as_str().unwrap().contains('\u{0007}'));
    }

    #[test]
    fn sync_yields_deck_records_and_seat_frames() {
        let sync = json!({ "rooms": { "join": { "!dm:h": {
            "state": { "events": [{ "type": DECK_TYPE, "state_key": "7Q4M-K2XA-9TBE", "sender": "@1-195:h", "content": { "v": 1, "code": "7Q4M-K2XA-9TBE" } }] },
            "timeline": { "events": [
                { "type": seat::EVENT_TYPE, "sender": "@1-311:h", "event_id": "$1", "origin_server_ts": 5, "content": { "v": 1, "op": "hold" } },
                { "type": seat::EVENT_TYPE, "sender": "@1-311:h", "event_id": "$2", "state_key": "", "content": { "v": 1 } },
                { "type": "m.room.message", "sender": "@1-311:h", "event_id": "$3", "content": { "body": "hi" } }
            ] } } } } });
        let d = decks_in(&sync);
        assert_eq!(d.len(), 1);
        assert_eq!(d[0].0, "7Q4M-K2XA-9TBE");
        let s = seat_events_in(&sync);
        assert_eq!(s.len(), 1, "a state event of the seat type is not a frame");
        assert_eq!(s[0].event_id, "$1");
    }
}
