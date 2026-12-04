//! Pings: a ref card with live state, posted to a room (P6-C; DESIGN §5c
//! "Ping Ticket", §7; boards B12:2, B12:2r, B12:5, B12:6).
//!
//! A ping is meant to be read by a person, so it is an `m.room.message` — the
//! rule the work bus set: custom event types for machine traffic, a message
//! when somebody is meant to read it. The BODY is plain words written here
//! from the frame (`Need power · 4-7 · use Dockside`), so every other client
//! reads it and unfurls its ids; the frame rides beside the body under
//! `structs.ping`, and this app draws it as a card whose refs keep reading
//! live (the window re-reads them; nothing here is a snapshot of state).
//!
//! Five kinds: Raid warning · Need power · Cluster call · Target · Status. A
//! Status carries up to four refs and no subject; every other kind carries
//! exactly one subject. The Note is the poster's own words, one line.
//!
//! Its inverse is `Undo (Remove for everyone)`: a Matrix redaction of the
//! event (`matrix_ping_redact`). Only the poster may — the homeserver
//! enforces that, not this file.
//!
//! Rooms (D10): a planet and a fleet have object rooms; a SUBSTATION does
//! not. GUILD-CHAT-STANDARD's `chat/room/ensure` takes `planet` and `fleet`
//! only (`rooms::has_room`), and only `@guild-bot` may make public rooms, so
//! a client cannot make one either. A substation's ping posts to the guild's
//! room (its lobby channel) — `rooms_for` says so by offering no room of the
//! substation's own.
//!
//! Everything read here is other people's JSON. A frame that does not parse
//! whole is dropped whole: a half-read ping drawn as a live card would point
//! a reader at an object nobody named.

use serde_json::{json, Value};

/// The key a ping frame rides under beside a message body.
pub const KEY: &str = "structs.ping";

/// The kinds, in the order the Ticket's `Kind ▾` lists them, with their words.
pub const KINDS: [(&str, &str); 5] = [
    ("raid_warning", "Raid warning"),
    ("need_power", "Need power"),
    ("cluster_call", "Cluster call"),
    ("target", "Target"),
    ("status", "Status"),
];

/// A Status names up to four things (B12:5 draws three).
pub const MAX_REFS: usize = 4;
/// One line, in characters.
pub const MAX_NOTE: usize = 280;

/// The word a kind is drawn with, or `None` for a kind this app does not know.
pub fn label(kind: &str) -> Option<&'static str> {
    KINDS.iter().find(|(k, _)| *k == kind).map(|(_, w)| *w)
}

/// The subject kinds a ping can name, by their chain type code. `raid` is a
/// planet's raid, so its id is a planet id.
fn kind_code(kind: &str) -> Option<u8> {
    match kind {
        "guild" => Some(0),
        "player" | "replicant" => Some(1),
        "planet" | "raid" => Some(2),
        "reactor" => Some(3),
        "substation" => Some(4),
        "struct" => Some(5),
        "fleet" => Some(9),
        "provider" => Some(10),
        "agreement" => Some(11),
        _ => None,
    }
}

/// One `{kind, id}` ref, checked: a known kind whose type code is the id's.
/// `1-194` stays `1-194` — never a prefix, never a guess.
fn subject(v: &Value) -> Option<Value> {
    let kind = v.get("kind")?.as_str()?.trim();
    let id = v.get("id")?.as_str()?.trim();
    let code = kind_code(kind)?;
    let (t, _) = super::refs::parse_id(id)?;
    if t != code {
        return None;
    }
    Some(json!({ "kind": kind, "id": id }))
}

/// The Note as it may travel: one line, no control characters, trimmed.
fn clean_note(note: &str) -> Result<String, String> {
    let one: String = note
        .chars()
        .map(|c| if c.is_control() || c == '\u{2028}' || c == '\u{2029}' { ' ' } else { c })
        .collect();
    let one = one.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() > MAX_NOTE {
        return Err(format!("the note is longer than {MAX_NOTE} characters"));
    }
    Ok(one)
}

/// The frame a ping carries, validated: the one way one is made, sent or read.
pub fn frame(kind: &str, subj: Option<&Value>, refs: &[Value], note: &str) -> Result<Value, String> {
    label(kind).ok_or_else(|| format!("{kind} is not a kind of ping"))?;
    let note = clean_note(note)?;
    let subj = match subj.filter(|v| !v.is_null()) {
        Some(v) => Some(subject(v).ok_or("that subject is not one thing on the chain")?),
        None => None,
    };
    let mut out_refs: Vec<Value> = Vec::new();
    for r in refs {
        let r = subject(r).ok_or("a ref is not one thing on the chain")?;
        if !out_refs.contains(&r) {
            out_refs.push(r);
        }
    }
    if out_refs.len() > MAX_REFS {
        return Err(format!("a ping names at most {MAX_REFS} refs"));
    }
    if kind == "status" {
        if out_refs.is_empty() {
            return Err("a Status names at least one ref".into());
        }
    } else if subj.is_none() {
        return Err(format!("{} names a subject", label(kind).unwrap_or(kind)));
    }
    Ok(json!({
        "v": 1,
        "kind": kind,
        "subject": subj.unwrap_or(Value::Null),
        "refs": out_refs,
        "note": note,
    }))
}

/// The ping a message carries, or `None`. Strict: the whole frame or nothing.
pub fn parse(content: &Value) -> Option<Value> {
    let f = content.get(KEY)?;
    if f.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let kind = f.get("kind")?.as_str()?;
    let refs: Vec<Value> = match f.get("refs") {
        Some(Value::Array(a)) => a.clone(),
        None | Some(Value::Null) => Vec::new(),
        _ => return None,
    };
    let note = match f.get("note") {
        Some(Value::String(s)) => s.as_str(),
        None | Some(Value::Null) => "",
        _ => return None,
    };
    frame(kind, f.get("subject"), &refs, note).ok()
}

/// The words every client reads: the kind, the ids (so they unfurl), the Note.
pub fn body_for(frame: &Value) -> String {
    let kind = frame.get("kind").and_then(|k| k.as_str()).unwrap_or("");
    let mut parts = vec![label(kind).unwrap_or("Ping").to_string()];
    let ids: Vec<&str> = match frame.get("subject").and_then(|s| s.get("id")).and_then(|i| i.as_str()) {
        Some(id) => vec![id],
        None => frame
            .get("refs")
            .and_then(|r| r.as_array())
            .map(|a| a.iter().filter_map(|r| r.get("id").and_then(|i| i.as_str())).collect())
            .unwrap_or_default(),
    };
    if !ids.is_empty() {
        parts.push(ids.join(", "));
    }
    if let Some(n) = frame.get("note").and_then(|n| n.as_str()).filter(|n| !n.is_empty()) {
        parts.push(n.to_string());
    }
    parts.join(" \u{b7} ")
}

/// One `Post in ▾` choice: where a ping can go, with its audience.
#[derive(Debug, Clone, PartialEq)]
pub struct Choice {
    /// What `matrix_ping_post` takes as `room` (a room id).
    pub room: String,
    pub label: String,
    pub audience: String,
    /// "here" (the room Ping was pressed in) · "object" · "guild"
    pub kind: &'static str,
}

/// The rooms a ping about `subj` can post to, in `Post in ▾` order. Pure: the
/// caller reads the object's room and the guild's room and hands them in.
///   here      the room the Ticket opened in (Comms), first and the default
///   object    the subject's own room (planet, fleet, raid) when it exists
///   guild     the guild's room — a substation's (or a guild's) only room
pub fn rooms_for(here: Option<Choice>, object: Option<Choice>, guild: Option<Choice>) -> Vec<Choice> {
    let mut out: Vec<Choice> = Vec::new();
    for c in [here, object, guild].into_iter().flatten() {
        if !out.iter().any(|o| o.room == c.room) {
            out.push(c);
        }
    }
    out
}

/// Whether a subject kind has a room of its own under the chat standard.
/// A substation does not (see the module note); a guild's room is its channel.
pub fn has_own_room(kind: &str) -> bool {
    matches!(kind, "planet" | "fleet" | "raid")
}

/// `N members` / `open · N here`, the audience a `Post in ▾` item names.
pub fn audience(kind: &str, members: u64) -> String {
    match kind {
        "object" => format!("open \u{b7} {members} here"),
        _ => format!("{members} member{}", if members == 1 { "" } else { "s" }),
    }
}

impl Choice {
    pub fn to_json(&self) -> Value {
        json!({ "room": self.room, "label": self.label, "audience": self.audience, "kind": self.kind })
    }
}

// ── Commands ────────────────────────────────────────────────────────────────

/// The session a ping speaks as: a session key (`0-1`, `0-1#1-4127`), or
/// `#1-4127` — that player on the primary's guild (Command acting as a
/// replicant knows the player, not the key) — or the primary.
fn guild_or_primary(guild_id: Option<String>) -> Result<String, String> {
    let g = guild_id.map(|g| g.trim().to_string()).filter(|g| !g.is_empty());
    if let Some(pid) = g.as_deref().and_then(|g| g.strip_prefix('#')) {
        if !matches!(super::refs::parse_id(pid), Some((1, _))) {
            return Err("that is not a player".into());
        }
        let primary = super::primary_key().ok_or("no guild you belong to runs a comms server")?;
        return Ok(super::store::key_for(super::store::guild_of(&primary), Some(pid)));
    }
    g.or_else(super::primary_key)
        .ok_or_else(|| "no guild you belong to runs a comms server".to_string())
}

/// Post a ping. `room` is a room id, an alias, or an object or player id
/// (resolved as ⌘K's ROOM resolves one); the body is written HERE from the
/// validated frame — the window hands over ids and a note, never the text.
#[tauri::command(rename_all = "snake_case")]
pub async fn matrix_ping_post(
    guild_id: Option<String>,
    room: String,
    kind: String,
    subject: Option<Value>,
    refs: Option<Vec<Value>>,
    words: Option<String>,
) -> Result<Value, String> {
    let guild_id = guild_or_primary(guild_id)?;
    let session = super::session_for(&guild_id)?;
    let f = frame(&kind, subject.as_ref(), &refs.unwrap_or_default(), words.as_deref().unwrap_or(""))?;
    let room = room.trim();
    if room.is_empty() {
        return Err("post it where?".into());
    }
    let room_id = super::resolve_subject(&guild_id, &session, room).await?;
    let body = body_for(&f);
    let event_id = super::client::send_keyed(&session, &room_id, &body, KEY, f.clone()).await?;
    Ok(json!({ "event_id": event_id, "room_id": room_id, "guild_id": guild_id, "ping": f, "body": body }))
}

/// `Undo (Remove for everyone)`: redact the ping. The homeserver refuses
/// anyone but its poster (or a moderator), so the window offers it only to
/// the poster.
#[tauri::command(rename_all = "snake_case")]
pub async fn matrix_ping_redact(guild_id: Option<String>, room: String, event_id: String) -> Result<Value, String> {
    let guild_id = guild_or_primary(guild_id)?;
    let session = super::session_for(&guild_id)?;
    if !event_id.starts_with('$') {
        return Err("that is not a message".into());
    }
    super::client::redact(&session, &room, &event_id).await?;
    Ok(json!({ "ok": true, "room_id": room, "event_id": event_id }))
}

/// The `Post in ▾` choices for a ping about `subject`, opened in `here` (a
/// room id, from Comms) or anywhere else (Command: the guild's room leads).
#[tauri::command(rename_all = "snake_case")]
pub async fn matrix_ping_rooms(
    guild_id: Option<String>,
    subject: Option<Value>,
    here: Option<String>,
) -> Result<Value, String> {
    let Ok(guild_id) = guild_or_primary(guild_id) else {
        return Ok(json!({ "connected": false, "rooms": [] }));
    };
    if super::session_for(&guild_id).is_err() {
        return Ok(json!({ "connected": false, "guild_id": guild_id, "rooms": [] }));
    }
    let rooms = super::client::rooms_of(&guild_id);
    let named = |id: &str, kind: &'static str| -> Option<Choice> {
        let r = rooms.iter().find(|r| r.room_id == id)?;
        Some(Choice { room: r.room_id.clone(), label: r.name.clone(), audience: audience(kind, r.members), kind })
    };
    let here = here.as_deref().filter(|h| !h.is_empty()).and_then(|h| {
        let obj = super::client::is_object_room(&guild_id, h);
        named(h, if obj { "object" } else { "guild" }).map(|mut c| { c.kind = "here"; c })
    });
    let subj = subject.as_ref().and_then(subject_ref);
    let object = match subj.as_ref() {
        Some((k, id)) if has_own_room(k) => {
            let v = super::matrix_object_room(Some(guild_id.clone()), id.clone()).await.unwrap_or(Value::Null);
            v.get("room_id").and_then(|r| r.as_str()).and_then(|rid| {
                named(rid, "object").or_else(|| Some(Choice {
                    room: rid.to_string(),
                    label: format!("{} {id}", if k == "fleet" { "Fleet" } else { "Planet" }),
                    audience: audience("object", 0),
                    kind: "object",
                }))
            })
        }
        _ => None,
    };
    let guild = super::client::guild_room(&guild_id).map(|r| Choice {
        room: r.room_id.clone(),
        label: r.name.clone(),
        audience: audience("guild", r.members),
        kind: "guild",
    });
    let list = rooms_for(here, object, guild);
    Ok(json!({
        "connected": true,
        "guild_id": guild_id,
        "rooms": list.iter().map(Choice::to_json).collect::<Vec<_>>(),
        "own_room": subj.as_ref().map(|(k, _)| has_own_room(k)).unwrap_or(false),
    }))
}

/// ACTING AS (DESIGN §7, B12:4): a window that switched identity says so, and
/// the OTHER window offers the same switch (`Act as ‹name› here · Keep ‹name›`)
/// without making it. `from` is `comms` or `command`; nothing here switches.
#[tauri::command(async, rename_all = "snake_case")]
pub fn matrix_acting_as(app: tauri::AppHandle, from: String, player_id: String, name: Option<String>) -> Result<Value, String> {
    let from = match from.as_str() {
        "comms" | "command" => from,
        _ => return Err("from comms or command".into()),
    };
    match super::refs::parse_id(&player_id) {
        Some((1, _)) => {}
        _ => return Err("that is not a player".into()),
    }
    let name: String = name.unwrap_or_default().chars().filter(|c| !c.is_control()).take(64).collect();
    let payload = json!({ "from": from, "player_id": player_id, "name": name });
    crate::mcp::events::emit_matrix(&app, "matrix::acting_as", payload.clone())?;
    Ok(payload)
}

fn subject_ref(v: &Value) -> Option<(String, String)> {
    let s = subject(v)?;
    Some((s["kind"].as_str()?.to_string(), s["id"].as_str()?.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(kind: &str, id: &str) -> Value {
        json!({ "kind": kind, "id": id })
    }

    #[test]
    fn five_kinds_in_ticket_order() {
        let words: Vec<&str> = KINDS.iter().map(|(_, w)| *w).collect();
        assert_eq!(words, ["Raid warning", "Need power", "Cluster call", "Target", "Status"]);
        assert_eq!(label("need_power"), Some("Need power"));
        assert_eq!(label("shout"), None);
    }

    #[test]
    fn need_power_on_a_substation_is_a_frame_and_a_body() {
        let f = frame("need_power", Some(&s("substation", "4-7")), &[], "  use\nDockside ").unwrap();
        assert_eq!(f["subject"], s("substation", "4-7"));
        assert_eq!(f["note"], "use Dockside");
        assert_eq!(body_for(&f), "Need power \u{b7} 4-7 \u{b7} use Dockside");
    }

    #[test]
    fn status_takes_refs_not_a_subject() {
        let refs = [s("substation", "4-7"), s("substation", "4-9"), s("guild", "0-1"), s("substation", "4-7")];
        let f = frame("status", None, &refs, "next shift: feed 4-7 first").unwrap();
        assert_eq!(f["refs"].as_array().unwrap().len(), 3, "a repeated ref counts once");
        assert_eq!(body_for(&f), "Status \u{b7} 4-7, 4-9, 0-1 \u{b7} next shift: feed 4-7 first");
        assert!(frame("status", None, &[], "").is_err());
        let five = [s("substation", "4-1"), s("substation", "4-2"), s("substation", "4-3"), s("substation", "4-4"), s("substation", "4-5")];
        assert!(frame("status", None, &five, "").is_err());
    }

    #[test]
    fn a_subject_must_be_what_its_id_says() {
        assert!(frame("need_power", Some(&s("substation", "2-4410")), &[], "").is_err());
        assert!(frame("raid_warning", Some(&s("raid", "2-4410")), &[], "").is_ok());
        assert!(frame("raid_warning", Some(&s("planet", "2-4410x")), &[], "").is_err());
        assert!(frame("target", Some(&s("player", "1-194")), &[], "").is_ok());
        assert!(frame("target", None, &[], "").is_err(), "every kind but Status names a subject");
        assert!(frame("shout", Some(&s("player", "1-194")), &[], "").is_err());
    }

    #[test]
    fn the_note_is_one_short_line() {
        let long = "x".repeat(MAX_NOTE + 1);
        assert!(frame("target", Some(&s("player", "1-61")), &[], &long).is_err());
        let f = frame("target", Some(&s("player", "1-61")), &[], "a\u{2028}b\tc\u{7}").unwrap();
        assert_eq!(f["note"], "a b c");
    }

    #[test]
    fn parse_reads_a_whole_frame_or_nothing() {
        let f = frame("need_power", Some(&s("player", "1-195")), &[], "hm").unwrap();
        let content = json!({ "msgtype": "m.text", "body": body_for(&f), KEY: f.clone() });
        assert_eq!(parse(&content), Some(f));
        assert_eq!(parse(&json!({ "body": "Need power · 1-195" })), None, "words alone are not a ping");
        assert_eq!(parse(&json!({ KEY: { "v": 2, "kind": "target", "subject": s("player", "1-61") } })), None);
        assert_eq!(parse(&json!({ KEY: { "v": 1, "kind": "target", "subject": s("planet", "1-61") } })), None);
        assert_eq!(parse(&json!({ KEY: { "v": 1, "kind": "status", "refs": "4-7" } })), None);
        assert_eq!(parse(&json!({ KEY: { "v": 1, "kind": "target", "subject": s("player", "1-61"), "note": 5 } })), None);
        // `1-194` inside `1-1945` is a different player, never a match.
        assert_eq!(parse(&json!({ KEY: { "v": 1, "kind": "target", "subject": s("player", "1-1945") } }))
            .and_then(|f| f["subject"]["id"].as_str().map(String::from)), Some("1-1945".into()));
    }

    #[test]
    fn a_substation_has_no_room_of_its_own_so_the_guild_room_leads() {
        assert!(!has_own_room("substation"));
        assert!(has_own_room("planet") && has_own_room("fleet") && has_own_room("raid"));
        let guild = Choice { room: "!oh:h".into(), label: "Orbital Hydro".into(), audience: audience("guild", 40), kind: "guild" };
        let list = rooms_for(None, None, Some(guild.clone()));
        assert_eq!(list, vec![guild.clone()]);
        assert_eq!(list[0].audience, "40 members");
        let here = Choice { room: "!p:h".into(), label: "Planet 2-4410".into(), audience: audience("object", 6), kind: "here" };
        let obj = Choice { kind: "object", ..here.clone() };
        let list = rooms_for(Some(here.clone()), Some(obj), Some(guild.clone()));
        assert_eq!(list.iter().map(|c| c.room.as_str()).collect::<Vec<_>>(), ["!p:h", "!oh:h"], "a room is offered once");
        assert_eq!(list[0].audience, "open \u{b7} 6 here");
    }
}
