//! Pings: a ref card with live state, posted to a room (P6-C; DESIGN §5c
//! "Ping Ticket", §7; boards B12:2, B12:2r, B12:5, B12:6).
//!
//! A ping is meant to be read by a person, so it is an `m.room.message` — the
//! rule the work bus set: custom event types for machine traffic, a message
//! when somebody is meant to read it. The BODY is plain words written here
//! from the frame (`Need power · 4-7 · use Dockside`), so every other client
//! reads it and unfurls its ids; the frame rides beside the body under
//! `structs.ping`, and this app draws it as a card whose refs keep reading
//! live. A Status may also carry two historical transaction attempts captured
//! by the sender. Those readings stay with the message when a ref updates.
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
        "allocation" => Some(6),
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

/// A shared comparison is a captured reading from the sender's device. Local
/// record numbers are display data, never lookup keys on the receiving device.
fn add_comparison(frame: &mut Value, attempts: &Value) -> Result<(), String> {
    let invalid = || "Invalid transaction comparison.".to_string();
    let pair = attempts.as_array().filter(|rows| rows.len() == 2).ok_or_else(invalid)?;
    let refs = frame["refs"].as_array().ok_or_else(invalid)?;
    if frame["kind"] != "status" || !frame["subject"].is_null() { return Err(invalid()); }
    let mut subjects = Vec::new();
    for row in pair {
        let fields = row.as_object().ok_or_else(invalid)?;
        let id = row["player_id"].as_str().ok_or_else(invalid)?;
        if !refs.iter().any(|r| r["id"] == id) { return Err(invalid()); }
        if !subjects.contains(&id) { subjects.push(id); }
        if row["outcome"].as_str().unwrap_or("").is_empty() || !row["ts_ms"].is_number() { return Err(invalid()); }
        for (key, value) in fields {
            let valid = match key.as_str() {
                "player_id" | "record_id" | "outcome" => value.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 64),
                "action" | "context" | "order_name" | "order_id" => value.as_str().is_some_and(|s| s.chars().count() <= 256),
                "reason" => value.as_str().is_some_and(|s| s.chars().count() <= 1024),
                "tx_hash" => value.as_str().is_some_and(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit())),
                "ts_ms" | "accepted_at_ms" => value.as_f64().is_some_and(|n| n > 0.0 && n <= 8.64e15),
                "duration_ms" => value.as_f64().is_some_and(|n| n >= 0.0 && n <= 9.0e15),
                "attempt" | "code" => value.as_i64().is_some_and(|n| n.unsigned_abs() <= 9_007_199_254_740_991),
                _ => false,
            };
            if !valid { return Err(invalid()); }
        }
    }
    if refs.len() != subjects.len() { return Err(invalid()); }
    frame["comparison"] = attempts.clone();
    Ok(())
}

/// The ping a message carries, or `None`. Strict: the whole frame or nothing.
/// A rally (`structs.rally`, r24 G1) is a ping of kind `rally`.
pub fn parse(content: &Value) -> Option<Value> {
    if content.get(KEY).is_none() {
        return content.get(RALLY_KEY).and_then(parse_rally);
    }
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
    let mut parsed = frame(kind, f.get("subject"), &refs, note).ok()?;
    if let Some(comparison) = f.get("comparison") {
        // Preserve the ordinary status message if its optional attachment is malformed.
        let _ = add_comparison(&mut parsed, comparison);
    }
    Some(parsed)
}

/// The words every client reads: the kind, the ids (so they unfurl), the Note.
pub fn body_for(frame: &Value) -> String {
    let kind = frame.get("kind").and_then(|k| k.as_str()).unwrap_or("");
    if kind == "rally" {
        return rally_body(frame);
    }
    let mut parts = vec![label(kind).unwrap_or("Ping").to_string()];
    let mut ids = Vec::new();
    for object in frame.get("subject").into_iter().chain(frame["refs"].as_array().into_iter().flatten()) {
        if let Some(id) = object["id"].as_str() {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
    }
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

// ── r24 G1 · the Rally frame (board C1 frames 1–2c; CANON r12/r13) ─────────
//
// A rally is a ping for one raid on a member: the raid (planet, the member,
// the attacker and his fleet), the asks (Raid his home · Contribute · Watch),
// whether it also went to the member directly, and the poster's Note. It rides
// beside its body under `structs.rally` exactly as a ping rides under
// `structs.ping`, and `parse` hands it to the window as a ping of kind
// `rally`.
//
// **A rally never leaves the guild** (CANON r12): it posts only to the guild's
// private room and, optionally, to the raided member directly. It never
// resolves an object room — the planet's room is public and the raider reads
// it — and `rally_rooms` refuses one if it is ever handed one.

/// The key a rally frame rides under beside a message body.
pub const RALLY_KEY: &str = "structs.rally";
/// What a rally may ask for, in the Ticket's order.
pub const RALLY_ASKS: [&str; 3] = ["raid", "contribute", "watch"];

fn typed(id: Option<&str>, code: u8) -> Result<Option<String>, String> {
    match id.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(id) => match super::refs::parse_id(id) {
            Some((t, _)) if t == code => Ok(Some(id.to_string())),
            _ => Err(format!("{id} is not the thing a rally names there")),
        },
    }
}

/// The rally frame, validated: the one way one is made, sent or read.
///   planet   the member's planet under raid (`2-…`, required)
///   member   the raided member (`1-…`)
///   attacker the raider (`1-…`) and his fleet (`9-…`)
///   home     the raider's own planet, the target of `raid` (`2-…`)
pub fn rally_frame(
    planet: &str,
    member: Option<&str>,
    attacker: Option<&str>,
    fleet: Option<&str>,
    home: Option<&str>,
    asks: &[String],
    direct: bool,
    note: &str,
) -> Result<Value, String> {
    let planet = typed(Some(planet), 2)?.ok_or("a rally names the planet under raid")?;
    let member = typed(member, 1)?;
    let attacker = typed(attacker, 1)?;
    let fleet = typed(fleet, 9)?;
    let home = typed(home, 2)?;
    if home.as_deref() == Some(planet.as_str()) {
        return Err("the raider's home is not the planet under raid".into());
    }
    let mut out_asks: Vec<&str> = Vec::new();
    for a in asks {
        let a = a.trim();
        let Some(k) = RALLY_ASKS.iter().find(|k| **k == a) else {
            return Err(format!("{a} is not something a rally asks for"));
        };
        if !out_asks.contains(k) {
            out_asks.push(k);
        }
    }
    // In the Ticket's order, whatever order they came in.
    out_asks.sort_by_key(|a| RALLY_ASKS.iter().position(|k| k == a));
    if out_asks.contains(&"raid") && home.is_none() {
        return Err("Raid asks for the raider's home, and none is named".into());
    }
    if direct && member.is_none() {
        return Err("Direct names the raided member".into());
    }
    Ok(json!({
        "v": 1,
        "kind": "rally",
        "raid": { "planet": planet, "member": member, "attacker": attacker, "fleet": fleet },
        "home": home,
        "asks": out_asks,
        "direct": direct,
        "note": clean_note(note)?,
    }))
}

/// The rally a message carries, or `None`. Strict: the whole frame or nothing.
pub fn parse_rally(f: &Value) -> Option<Value> {
    if f.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let raid = f.get("raid")?;
    let s = |v: Option<&Value>| -> Option<Option<String>> {
        match v {
            None | Some(Value::Null) => Some(None),
            Some(Value::String(x)) => Some(Some(x.clone())),
            _ => None,
        }
    };
    let asks: Vec<String> = match f.get("asks") {
        Some(Value::Array(a)) => a.iter().map(|x| x.as_str().map(String::from)).collect::<Option<Vec<_>>>()?,
        None | Some(Value::Null) => Vec::new(),
        _ => return None,
    };
    let note = match f.get("note") {
        Some(Value::String(x)) => x.as_str(),
        None | Some(Value::Null) => "",
        _ => return None,
    };
    let planet = s(raid.get("planet"))??;
    let mut frame = rally_frame(
        &planet,
        s(raid.get("member"))?.as_deref(),
        s(raid.get("attacker"))?.as_deref(),
        s(raid.get("fleet"))?.as_deref(),
        s(f.get("home"))?.as_deref(),
        &asks,
        f.get("direct").and_then(|d| d.as_bool()).unwrap_or(false),
        note,
    )
    .ok()?;
    if frame["direct"] == true {
        if let Some(event) = f.get("guild_event_id").and_then(Value::as_str) {
            if event.starts_with('$') && (2..=255).contains(&event.len()) && event.bytes().all(|b| b.is_ascii_graphic()) {
                frame["guild_event_id"] = json!(event);
                if let Some(room) = f.get("guild_room_id").and_then(Value::as_str) {
                    if room.starts_with('!') && (2..=255).contains(&room.len()) && room.bytes().all(|b| b.is_ascii_graphic()) {
                        frame["guild_room_id"] = json!(room);
                    }
                }
            }
        }
    }
    Some(frame)
}

/// `Rally · 2-6377 · 2-5851 · Grell on Mirelle. His home is open.`
pub fn rally_body(frame: &Value) -> String {
    let mut parts = vec!["Rally".to_string()];
    let ids: Vec<&str> = [frame.pointer("/raid/planet"), frame.get("home")]
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str())
        .collect();
    if !ids.is_empty() {
        parts.push(ids.join(", "));
    }
    if let Some(n) = frame.get("note").and_then(|n| n.as_str()).filter(|n| !n.is_empty()) {
        parts.push(n.to_string());
    }
    parts.join(" \u{b7} ")
}

/// One room a rally could go to: its id and whether it is an object room.
#[derive(Debug, Clone, PartialEq)]
pub struct RallyRoom {
    pub room: String,
    pub object: bool,
}

/// Where a rally posts: the guild's own room, always, and the member's DM
/// when Direct is on — never anything else. Refuses an object room outright
/// (a planet's room is public: the raider reads it). Pure.
pub fn rally_rooms(guild: Option<RallyRoom>, direct: Option<RallyRoom>) -> Result<Vec<String>, String> {
    let guild = guild.ok_or("no guild room to rally in")?;
    let mut out = Vec::new();
    for r in std::iter::once(guild).chain(direct) {
        if r.object {
            return Err("a rally never posts in an object room: the planet's room is public".into());
        }
        if !r.room.starts_with('!') {
            return Err("that is not a room".into());
        }
        if !out.contains(&r.room) {
            out.push(r.room);
        }
    }
    Ok(out)
}

/// Where one ping posts: `room` first, then `rooms`, each once, blanks
/// dropped. Pure.
pub fn room_list(room: String, rooms: Vec<String>) -> Vec<String> {
    let mut wanted: Vec<String> = Vec::new();
    for r in std::iter::once(room).chain(rooms) {
        let r = r.trim().to_string();
        if !r.is_empty() && !wanted.contains(&r) {
            wanted.push(r);
        }
    }
    wanted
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
    rooms: Option<Vec<String>>,
    comparison: Option<Value>,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let guild_id = guild_or_primary(guild_id)?;
    let session = super::reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let mut f = frame(&kind, subject.as_ref(), &refs.unwrap_or_default(), words.as_deref().unwrap_or(""))?;
    if let Some(pair) = comparison { add_comparison(&mut f, &pair)?; }
    // r24 6E: one act may post to several rooms (Post in + Direct ▸); each
    // room once, in the order given, the first being `room`.
    let wanted = room_list(room, rooms.unwrap_or_default());
    if wanted.is_empty() {
        return Err("post it where?".into());
    }
    let body = body_for(&f);
    let mut posted: Vec<Value> = Vec::new();
    for r in &wanted {
        let room_id = super::resolve_subject(&guild_id, &session, r).await?;
        let event_id = super::client::send_keyed(&session, &room_id, &body, KEY, f.clone()).await?;
        posted.push(json!({ "event_id": event_id, "room_id": room_id }));
    }
    let first = posted[0].clone();
    Ok(json!({ "event_id": first["event_id"], "room_id": first["room_id"], "posted": posted, "guild_id": guild_id, "ping": f, "body": body }))
}

/// A thread post has one exact destination. A separate command keeps older
/// clients from accepting the message as a room-level post.
#[tauri::command(rename_all = "snake_case")]
pub async fn matrix_thread_ping_post(
    guild_id: String, room: String, thread_root: String, expected_actor: String,
    kind: String, subject: Option<Value>, refs: Option<Vec<Value>>, words: Option<String>,
) -> Result<Value, String> {
    let session = super::reviewed_actor_session(&guild_id, Some(&expected_actor))?;
    if !room.starts_with('!') || !thread_root.starts_with('$') || thread_root.len() < 2 || thread_root.chars().any(char::is_whitespace) {
        return Err("An exact room and thread are required.".into());
    }
    let f = frame(&kind, subject.as_ref(), &refs.unwrap_or_default(), words.as_deref().unwrap_or(""))?;
    let root = super::client::fetch_message(&guild_id, &session, &room, &thread_root).await?;
    if !root.is_some_and(|m| m.event_id == thread_root && m.thread_root.is_none()) {
        return Ok(json!({"posted":false, "reason":"The original thread could not be found in this room."}));
    }
    let writable = super::client::rooms_of(&guild_id).into_iter().any(|r| r.room_id == room && r.joined && !r.encrypted && !r.superseded && r.replaced_by.is_none());
    if !writable {
        return Ok(json!({"posted":false, "reason":"The thread’s room is unavailable for posting."}));
    }
    let session = super::reviewed_actor_session(&guild_id, Some(&expected_actor))?;
    let body = body_for(&f);
    let event_id = super::client::send_keyed_message(&session, &room, &body, KEY, f.clone(), Some(&thread_root)).await?;
    Ok(json!({"posted":true, "guild_id":guild_id, "room_id":room, "thread_root":thread_root, "event_id":event_id, "ping":f}))
}

/// Post a rally (r24 G1): to the guild's own room and, with `direct`, to the
/// raided member — in one act. Refused when the poster's on-chain rank is
/// below the guild's ladder for posting a rally (G9), and when any room it
/// would land in is an object room (it never asks for one).
#[tauri::command(rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)]
pub async fn matrix_rally_post(
    guild_id: Option<String>,
    planet: String,
    member: Option<String>,
    attacker: Option<String>,
    fleet: Option<String>,
    home: Option<String>,
    asks: Option<Vec<String>>,
    direct: Option<bool>,
    words: Option<String>,
) -> Result<Value, String> {
    let guild_id = guild_or_primary(guild_id)?;
    let session = super::session_for(&guild_id)?;
    let direct = direct.unwrap_or(false);
    let f = rally_frame(
        &planet,
        member.as_deref(),
        attacker.as_deref(),
        fleet.as_deref(),
        home.as_deref(),
        &asks.unwrap_or_default(),
        direct,
        words.as_deref().unwrap_or(""),
    )?;
    let chain_guild = super::store::guild_of(&guild_id).to_string();
    // Z: the account the session speaks as (a founder's, in its own guild) is the one whose rank counts.
    crate::mcp::guild_command::may_now_as(&chain_guild, super::store::player_of(&guild_id), crate::mcp::guild_command::Right::Rally)?;
    let guild = super::client::guild_room(&guild_id).map(|r| RallyRoom { object: super::client::is_object_room(&guild_id, &r.room_id), room: r.room_id });
    let dm = match (direct, f.pointer("/raid/member").and_then(|m| m.as_str())) {
        (true, Some(m)) => {
            let rid = super::resolve_subject(&guild_id, &session, m).await?;
            Some(RallyRoom { object: super::client::is_object_room(&guild_id, &rid), room: rid })
        }
        _ => None,
    };
    let rooms = rally_rooms(guild, dm)?;
    if direct && rooms.len() != 2 {
        return Err("The member’s direct room could not be distinguished from the guild room.".into());
    }
    let mut result = deliver_rally(&session, &rooms, &f).await?;
    result["guild_id"] = json!(guild_id);
    crate::mcp::guild_command::note_rally_posted(&chain_guild, &result["posted"][0], &f);
    Ok(result)
}

// A missing direct acknowledgement must never discard the guild post's receipt.
async fn deliver_rally(session: &super::store::Session, rooms: &[String], frame: &Value) -> Result<Value, String> {
    let body = rally_body(frame);
    let mut posted = Vec::<Value>::new();
    let mut unconfirmed_direct = None;
    for room in rooms {
        let mut copy = frame.clone();
        if let Some(original) = posted.first() {
            copy["guild_event_id"] = original["event_id"].clone();
            copy["guild_room_id"] = original["room_id"].clone();
        }
        let receipt = super::client::send_keyed(session, room, &body, RALLY_KEY, copy).await.and_then(|id| {
            if id.starts_with('$') && (2..=255).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_graphic()) {
                Ok(id)
            } else {
                Err("The homeserver returned an unreadable message receipt.".into())
            }
        });
        match receipt {
            Ok(event) => posted.push(json!({ "event_id": event, "room_id": room })),
            Err(error) if posted.is_empty() => return Err(error),
            Err(error) => {
                unconfirmed_direct = Some(json!({ "room_id": room, "error": error }));
                break;
            }
        }
    }
    Ok(json!({ "posted": posted, "rally": frame, "body": body, "unconfirmed_direct": unconfirmed_direct }))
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
            let v = super::matrix_object_room(Some(guild_id.clone()), id.clone(), None).await.unwrap_or(Value::Null);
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
    fn raid_warning_text_names_the_related_fleet_and_players() {
        let warning = frame("raid_warning", Some(&s("planet", "2-7")), &[s("fleet", "9-2"), s("player", "1-6")], "").unwrap();
        assert_eq!(body_for(&warning), "Raid warning · 2-7, 9-2, 1-6");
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
    fn allocation_messages_keep_the_exact_chain_reference() {
        let allocation = s("allocation", "6-21");
        let power = frame("need_power", Some(&allocation), &[], "restore flow").unwrap();
        assert_eq!(power["subject"], allocation);
        let status = frame("status", None, &[allocation.clone()], "").unwrap();
        assert_eq!(status["refs"][0], allocation);
        assert!(frame("need_power", Some(&s("allocation", "11-21")), &[], "").is_err());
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
    fn shared_attempts_round_trip_and_remain_scoped_to_the_posted_objects() {
        let mut status = frame("status", None, &[s("struct","5-17"), s("player","1-8")], "Two attempts").unwrap();
        let pair = json!([{"ts_ms":1000.5,"player_id":"5-17","outcome":"timeout","reason":"Block limit"},
                          {"ts_ms":2000,"player_id":"1-8","outcome":"success","duration_ms":0,"code":0}]);
        add_comparison(&mut status, &pair).unwrap();
        assert_eq!(parse(&json!({KEY:status})).unwrap()["comparison"], pair);
        assert_eq!(body_for(&status), "Status · 5-17, 1-8 · Two attempts");
        for invalid in [json!([]), {let mut p=pair.clone();p[1]["player_id"]=json!("1-9");p},
                        {let mut p=pair.clone();p[1]["command"]=json!("run");p},
                        {let mut p=pair.clone();p[1]["reason"]=json!("x".repeat(1025));p}] {
            assert!(add_comparison(&mut status, &invalid).is_err());
            status["comparison"]=invalid;
            assert!(parse(&json!({KEY:status})).unwrap().get("comparison").is_none());
        }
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

    fn grell_rally() -> Value {
        rally_frame("2-6377", Some("1-3371"), Some("1-2788"), Some("9-2788"), Some("2-5851"),
            &["watch".into(), "raid".into(), "contribute".into()], true, "Grell on Mirelle. His home is open.").unwrap()
    }

    #[test]
    fn a_rally_never_resolves_an_object_room() {
        let f = grell_rally();
        // The frame names the planet under raid, but carries no room at all:
        // the only rooms it can go to are the ones `rally_rooms` is handed.
        assert!(f.get("room").is_none());
        let guild = || Some(RallyRoom { room: "!oh:h".into(), object: false });
        let dm = Some(RallyRoom { room: "!dm:h".into(), object: false });
        assert_eq!(rally_rooms(guild(), dm).unwrap(), ["!oh:h", "!dm:h"], "the guild room, then her DM");
        assert_eq!(rally_rooms(guild(), None).unwrap(), ["!oh:h"]);
        // The planet's room, handed in by mistake as either, is refused.
        let planet = Some(RallyRoom { room: "!planet-2-6377:h".into(), object: true });
        assert!(rally_rooms(guild(), planet.clone()).unwrap_err().contains("never posts in an object room"));
        assert!(rally_rooms(planet, None).is_err());
        assert!(rally_rooms(None, None).unwrap_err().contains("no guild room"));
    }

    #[tokio::test]
    async fn rally_receipts_preserve_the_original_when_direct_delivery_is_uncertain() {
        use axum08::{http::Uri, Json, Router};
        use std::sync::{Arc, Mutex};
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = requests.clone();
        let server = Router::new().fallback(move |uri: Uri, Json(content): Json<Value>| {
            let seen = seen.clone();
            async move {
                let room = uri.path().split("/rooms/").nth(1).unwrap().split('/').next().unwrap().to_owned();
                seen.lock().unwrap().push((room.clone(), content[RALLY_KEY].clone()));
                Json(match room.as_str() {
                    "%21guild" => json!({"event_id":"$original"}),
                    "%21direct" => json!({"event_id":"$copy"}),
                    _ => json!({}),
                })
            }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let task = tokio::spawn(async move { axum08::serve(listener, server).await.unwrap(); });
        let session = serde_json::from_value(json!({
            "guild_id":"0-1","player_id":"1-2","user_id":"@pilot:test","device_id":"test",
            "homeserver":format!("http://{address}"),"access_token":"test","client_id":"test","token_endpoint":""
        })).unwrap();
        let frame = grell_rally();
        let partial = deliver_rally(&session, &["!guild".into(), "!unconfirmed".into()], &frame).await.unwrap();
        assert_eq!(partial["posted"], json!([{"room_id":"!guild","event_id":"$original"}]));
        assert_eq!(partial["unconfirmed_direct"]["room_id"], "!unconfirmed");
        let complete = deliver_rally(&session, &["!guild".into(), "!direct".into()], &frame).await.unwrap();
        assert_eq!(complete["posted"][1], json!({"room_id":"!direct","event_id":"$copy"}));
        assert!(complete["unconfirmed_direct"].is_null());
        assert!(deliver_rally(&session, &["!unconfirmed".into(), "!direct".into()], &frame).await.is_err());
        let sent = requests.lock().unwrap();
        assert_eq!(sent.iter().map(|(room, _)| room.as_str()).collect::<Vec<_>>(),
            ["%21guild", "%21unconfirmed", "%21guild", "%21direct", "%21unconfirmed"]);
        assert_eq!(sent[1].1["guild_room_id"], "!guild");
        assert_eq!(sent[1].1["guild_event_id"], "$original");
        task.abort();
    }

    #[test]
    fn a_rally_frame_is_whole_and_reads_back_as_a_ping() {
        let f = grell_rally();
        assert_eq!(f["kind"], "rally");
        assert_eq!(f["asks"], json!(["raid", "contribute", "watch"]), "the Ticket's order");
        assert_eq!(rally_body(&f), "Rally \u{b7} 2-6377, 2-5851 \u{b7} Grell on Mirelle. His home is open.");
        let content = json!({ "msgtype": "m.text", "body": rally_body(&f), RALLY_KEY: f.clone() });
        assert_eq!(parse(&content), Some(f.clone()), "the window reads the rally off `ping`");
        let mut copy = f.clone();
        copy["guild_event_id"] = json!("$original");
        assert_eq!(parse_rally(&copy), Some(copy.clone()));
        let old_copy = copy.clone();
        copy["guild_room_id"] = json!("!guild:test");
        assert_eq!(parse_rally(&copy), Some(copy.clone()));
        copy["guild_room_id"] = json!("!invalid room");
        assert_eq!(parse_rally(&copy), Some(old_copy));
        copy["guild_event_id"] = json!("$invalid reference");
        assert_eq!(parse_rally(&copy), Some(f.clone()));
        // Raid needs a home; Direct needs a member; ids are what they say.
        assert!(rally_frame("2-6377", None, None, None, None, &["raid".into()], false, "").is_err());
        assert!(rally_frame("2-6377", None, None, None, None, &[], true, "").is_err());
        assert!(rally_frame("1-3371", None, None, None, None, &[], false, "").is_err());
        assert!(rally_frame("2-6377", None, None, None, Some("2-6377"), &[], false, "").is_err());
        assert!(rally_frame("2-6377", None, None, None, None, &["shout".into()], false, "").is_err());
        let mut bad = f.clone();
        bad["raid"]["planet"] = json!("2-6377x");
        assert_eq!(parse(&json!({ RALLY_KEY: bad })), None);
    }

    #[test]
    fn one_ping_posts_once_per_room() {
        // matrix_ping_post's room list: `room` first, each once.
        assert_eq!(room_list("!oh:h".into(), vec!["1-3371".into(), "!oh:h".into(), " ".into()]), ["!oh:h", "1-3371"]);
        assert!(room_list(" ".into(), vec![]).is_empty());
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
