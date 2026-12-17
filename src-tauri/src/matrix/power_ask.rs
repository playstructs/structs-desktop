//! G1 · Ask the guild for power (Energy ▸ ASK THE GUILD).
//!
//! A newer player short of power asks their guild. The ask is not a chain
//! act: it is a message in the guild's own room, written for people (`Larch
//! asks the guild for power · needs 10KW · station 4-3`) with a frame beside
//! the body under `structs.power_ask`, the way a ping or an invitation rides.
//!
//! On every install whose player may add power for that guild (the guild's
//! owner, or whoever holds Source allocation or Substation connection on the
//! asker's station or on the guild, directly or by rank), the sync path folds
//! the frame and the ask lands in Needs you as ADD POWER
//! (`needs_you::note_power_ask`). It clears when:
//!
//! * somebody answers it: their app posts a `done` frame naming the ask, and
//!   every install that sees it drops the row (the asker's too);
//! * the asker's power is back (they were short when they asked and the
//!   snapshot no longer says so);
//! * a day has passed.
//!
//! Everything read here is other people's JSON. A frame is rebuilt from its
//! own fields or dropped whole, and an ask counts only when its sender is the
//! player it names: nobody asks on somebody else's behalf.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde_json::{json, Value};

/// The key a frame rides under beside a message body.
pub const KEY: &str = "structs.power_ask";
/// How long an ask stands.
pub const ASK_MS: f64 = 24.0 * 3_600_000.0;
/// The most power one ask may name (a terawatt, in milliwatts): past this the
/// number is a typo or a stranger's nonsense.
const MAX_MW: u64 = 1_000_000_000_000_000;
/// Whether this player may add power at a station is read again after this.
const MAY_TTL_MS: f64 = 600_000.0;
/// Asks kept in memory.
const KEEP: usize = 200;

fn now() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0)
}

/// `1-194` is a player, `4-3` a substation: the whole id, never a prefix.
fn is_id(s: &str, kind: &str) -> bool {
    s.split_once('-').is_some_and(|(k, n)| k == kind && !n.is_empty() && n.len() <= 12 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn is_event(s: &str) -> bool {
    s.starts_with('$') && s.len() > 1 && s.len() <= 255 && !s.chars().any(|c| c.is_control() || c.is_whitespace())
}

fn str_at<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

fn mw_at(v: &Value, k: &str) -> Option<u64> {
    let x = v.get(k)?;
    x.as_u64().or_else(|| x.as_f64().filter(|f| f.is_finite() && *f >= 0.0 && f.fract() == 0.0).map(|f| f as u64))
}

// ── The frames ──────────────────────────────────────────────────────────────

/// An ask: who, how much more power they want, how short they are now (0 when
/// online), and the station their share comes from (where added power lands).
pub fn ask_frame(player: &str, need_mw: u64, short_mw: u64, station: &str) -> Value {
    json!({ "v": 1, "kind": "ask", "player": player, "need_mw": need_mw, "short_mw": short_mw, "station": station })
}

/// The answer: the ask it closes (its event) and whose ask that was.
pub fn done_frame(ask: &str, player: &str) -> Value {
    json!({ "v": 1, "kind": "done", "ask": ask, "player": player })
}

/// The frame a message carries, whole and sound, or `None`. Rebuilt from its
/// own fields: nothing else a stranger wrote travels on.
pub fn parse(content: &Value) -> Option<Value> {
    let f = content.get(KEY)?;
    if f.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    match str_at(f, "kind") {
        "ask" => {
            let (player, station) = (str_at(f, "player"), str_at(f, "station"));
            let need = mw_at(f, "need_mw")?;
            let short = mw_at(f, "short_mw").unwrap_or(0);
            (is_id(player, "1") && is_id(station, "4") && need > 0 && need <= MAX_MW && short <= MAX_MW).then(|| ask_frame(player, need, short, station))
        }
        "done" => {
            let (ask, player) = (str_at(f, "ask"), str_at(f, "player"));
            (is_event(ask) && is_id(player, "1")).then(|| done_frame(ask, player))
        }
        _ => None,
    }
}

/// What a reader without this app sees.
pub fn body_for(f: &Value, name: &str) -> String {
    let who = if name.trim().is_empty() { str_at(f, "player") } else { name.trim() };
    match str_at(f, "kind") {
        "ask" => {
            let need = crate::mcp::tools::format::format_power(mw_at(f, "need_mw").unwrap_or(0) as f64);
            format!("{who} asks the guild for power · needs {need} · station {}", str_at(f, "station"))
        }
        _ => format!("Power added for {who}"),
    }
}

// ── The book: every ask this session has seen ───────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Ask {
    /// The ask's own event: what a `done` names.
    pub event: String,
    pub room: String,
    pub player: String,
    pub name: String,
    pub need_mw: f64,
    /// How short the asker was when they asked (0 = they were online).
    pub short_mw: f64,
    pub station: String,
    pub at_ms: f64,
    /// Asked by this player (from this install or another of theirs).
    pub mine: bool,
    /// Who answered it, and when.
    pub done_by: Option<String>,
    pub done_at: Option<f64>,
}

impl Ask {
    /// Still standing: unanswered and under a day old.
    pub fn open(&self, at: f64) -> bool {
        self.done_by.is_none() && at - self.at_ms < ASK_MS && at >= self.at_ms - 60_000.0
    }
}

#[derive(Clone, Debug, Default)]
pub struct Book {
    pub asks: Vec<Ask>,
}

/// Where a frame came from.
pub struct Seen<'a> {
    /// This install's player.
    pub me: &'a str,
    pub room: &'a str,
    pub event: &'a str,
    /// The player the sender's Matrix id names (the localpart). A claim, not a
    /// proof, but the same one every message in Comms rests on.
    pub player: &'a str,
    pub name: &'a str,
    pub is_self: bool,
    pub ts: f64,
}

/// Pure: fold one frame into the book. An ask counts only from the player it
/// names, once per event; a newer ask from the same player replaces the older.
/// A `done` closes the ask it names, in the same room, for the same player,
/// once (the first answer stands).
pub fn apply(b: &mut Book, f: &Value, s: &Seen) {
    match str_at(f, "kind") {
        "ask" => {
            let player = str_at(f, "player");
            if s.player.is_empty() || player != s.player || b.asks.iter().any(|a| a.event == s.event) {
                return;
            }
            if b.asks.iter().any(|a| a.player == player && a.at_ms > s.ts) {
                return; // an older ask read after a newer one (scrollback)
            }
            b.asks.retain(|a| a.player != player);
            b.asks.push(Ask {
                event: s.event.into(),
                room: s.room.into(),
                player: player.into(),
                name: s.name.into(),
                need_mw: mw_at(f, "need_mw").unwrap_or(0) as f64,
                short_mw: mw_at(f, "short_mw").unwrap_or(0) as f64,
                station: str_at(f, "station").into(),
                at_ms: s.ts,
                mine: s.is_self || (!s.me.is_empty() && player == s.me),
                done_by: None,
                done_at: None,
            });
            if b.asks.len() > KEEP {
                b.asks.remove(0);
            }
        }
        "done" => {
            let Some(a) = b.asks.iter_mut().find(|a| a.event == str_at(f, "ask") && a.room == s.room && a.player == str_at(f, "player")) else { return };
            if a.done_by.is_some() || s.ts + 60_000.0 < a.at_ms {
                return;
            }
            a.done_by = Some(if s.player.is_empty() { String::new() } else { s.player.to_string() });
            a.done_at = Some(s.ts);
        }
        _ => {}
    }
}

/// Pure: the asker's power is back. Only an ask made while short can say so
/// (an online player asking for more is answered or expires); `short_now`
/// `None` is unread, never "back".
pub fn restored(a: &Ask, short_now: Option<f64>) -> bool {
    a.short_mw > 0.0 && matches!(short_now, Some(s) if s <= 0.0)
}

/// Pure: whether the rights read on the asker's station and on the guild let
/// this player add power for the guild (owner, guild owner, a direct grant or
/// a rank grant of Source allocation or Substation connection).
pub fn may_from(rights: &[crate::mcp::signer::Rights]) -> bool {
    use crate::mcp::guild_admin::bits::{SOURCE_ALLOCATION, SUBSTATION_CONNECTION};
    rights.iter().any(|r| r.grants(SOURCE_ALLOCATION).is_some() || r.grants(SUBSTATION_CONNECTION).is_some())
}

/// Pure: what a station-wide allocation must carry for one player on it to
/// get `need_mw` more: a station hands out 90% of what comes in, in equal
/// shares (window.EnergyMath).
pub fn add_for(need_mw: f64, connections: u64) -> f64 {
    (need_mw * connections.max(1) as f64 / 0.9).ceil()
}

static BOOK: LazyLock<Mutex<Book>> = LazyLock::new(|| Mutex::new(Book::default()));
/// "player|station" → (may add power there, read at).
static MAY: LazyLock<Mutex<HashMap<String, (bool, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// One routing pass at a time.
static ROUTING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));
/// A later pass is waiting (one at a time).
static LATER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// With no snapshot yet (a launch: Comms syncs before the galaxy is read), the next pass comes this soon.
const RETRY_MS: u64 = 30_000;

fn primary() -> Option<String> {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).filter(|p| !p.is_empty())
}

/// The player's guild and rank, from the snapshot.
fn guild_of(player: &str) -> Option<(String, Option<u64>)> {
    crate::mcp::guild_command::member_of(player)
}

/// How short `player` is now (0 = online), from the snapshot; `None` unread.
pub fn short_of(player: &str) -> Option<f64> {
    crate::mcp::perception::with_snapshot(|s| {
        let row = s.player_row(player)?;
        let station = row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()).unwrap_or("");
        let share = s.grid_value(station, "connectionCapacity").unwrap_or(0) as f64;
        let ga = |k: &str| s.grid_attr(player, k).unwrap_or(0) as f64;
        Some(crate::mcp::substations::dark_need(ga("load") + ga("structsLoad"), ga("capacity"), share).map(|n| (n - share).max(0.0)).unwrap_or(0.0))
    })
    .flatten()
}

/// The player's station, its share each and how many share it, from the snapshot.
fn station_of(player: &str) -> Option<(String, f64, u64)> {
    crate::mcp::perception::with_snapshot(|s| {
        let row = s.player_row(player)?;
        let st = row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()).filter(|v| is_id(v, "4"))?.to_string();
        let share = s.grid_value(&st, "connectionCapacity").unwrap_or(0) as f64;
        let n = s.grid_value(&st, "connectionCount").unwrap_or(0);
        Some((st, share, n))
    })
    .flatten()
}

fn connections_of(station: &str) -> u64 {
    crate::mcp::perception::with_snapshot(|s| s.grid_value(station, "connectionCount").unwrap_or(0)).unwrap_or(0)
}

fn guild_name(guild: &str) -> String {
    crate::guild_config::get_guild_configs().into_iter().find(|c| c.guild_id == guild).map(|c| c.name).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| guild.to_string())
}

/// The guild room this install posts asks to and reads them from (joined).
fn room_of(guild: &str) -> Option<super::client::Room> {
    super::client::guild_room(&super::store::key_for(guild, None)).filter(|r| r.joined)
}

/// Messages just synced: fold any ask or answer posted in the guild's own
/// room (the primary's own sign-in only), then route.
pub fn on_messages(key: &str, room: &str, messages: &[super::client::Message]) {
    if key.contains(super::store::IDENT_SEP) || !messages.iter().any(|m| m.power_ask.is_some()) {
        return;
    }
    if super::client::guild_room(key).map(|r| r.room_id) != Some(room.to_string()) {
        return;
    }
    let me = primary().unwrap_or_default();
    if let Ok(mut b) = BOOK.lock() {
        for m in messages {
            let Some(f) = &m.power_ask else { continue };
            let pid = m.player_id.as_deref().unwrap_or("");
            apply(&mut b, f, &Seen { me: &me, room, event: &m.event_id, player: pid, name: &m.sender_name, is_self: m.is_self, ts: m.ts as f64 });
        }
    }
    tauri::async_runtime::spawn(async { route().await });
}

/// The asks this install should show in Needs you, noted; the rest cleared.
async fn route() {
    let _one = ROUTING.lock().await;
    let Some(me) = primary() else { return };
    let mine = guild_of(&me).map(|(g, _)| g);
    let at = now();
    let asks: Vec<Ask> = BOOK.lock().map(|b| b.asks.iter().filter(|a| !a.mine).cloned().collect()).unwrap_or_default();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let standing = asks.iter().any(|a| a.open(at));
    for a in asks {
        let same_guild = mine.is_some() && guild_of(&a.player).map(|(g, _)| g) == mine;
        let show = a.open(at) && same_guild && a.player != me && match &mine {
            Some(g) => may_answer(&client, &me, g, &a.station).await,
            None => false,
        };
        if show {
            crate::mcp::needs_you::note_power_ask(crate::mcp::needs_you::PowerAsk {
                player: a.player.clone(),
                name: if a.name.is_empty() { crate::mcp::feed::name_of(&a.player) } else { a.name.clone() },
                need_mw: a.need_mw,
                substation: a.station.clone(),
                at_ms: a.at_ms,
                event: a.event.clone(),
                short_mw: a.short_mw,
                connections: connections_of(&a.station),
            });
        } else {
            crate::mcp::needs_you::clear_power_ask(&a.player, &a.event);
        }
    }
    // Asks still standing are routed again: once the snapshot is read, and
    // whenever the rights read here are old (a grant given or taken away).
    if standing {
        later(if mine.is_none() { RETRY_MS } else { MAY_TTL_MS as u64 });
    }
}

fn later(ms: u64) {
    if LATER.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
        LATER.store(false, std::sync::atomic::Ordering::SeqCst);
        route().await;
    });
}

/// May `me` add power for `guild` at `station`? Cached a while; a failed read
/// is no, and read again next pass.
async fn may_answer(client: &crate::mcp::cosmos_client::CosmosClient, me: &str, guild: &str, station: &str) -> bool {
    let at = now();
    let key = format!("{me}|{station}");
    if let Some((v, t)) = MAY.lock().ok().and_then(|m| m.get(&key).copied()) {
        if at - t < MAY_TTL_MS {
            return v;
        }
    }
    let v = if crate::mcp::guild_command::owner_of(guild).as_deref() == Some(me) {
        true
    } else {
        let mut rights = Vec::new();
        for object in [station, guild] {
            if let Ok(chain) = crate::mcp::signer::owner_chain(client, object).await {
                rights.push(crate::mcp::signer::rights_of(client, me, &chain).await);
            }
        }
        may_from(&rights)
    };
    if let Ok(mut m) = MAY.lock() {
        m.insert(key, (v, at));
    }
    v
}

/// This player's newest ask, as the Energy page shows it.
fn my_ask(me: &str, at: f64) -> Option<Ask> {
    let b = BOOK.lock().ok()?;
    b.asks.iter().filter(|a| a.mine && a.player == me && at - a.at_ms < ASK_MS).max_by(|x, y| x.at_ms.total_cmp(&y.at_ms)).cloned()
}

fn ask_json(a: &Ask) -> Value {
    let mut v = json!({ "event_id": a.event, "room_id": a.room, "player_id": a.player, "name": a.name, "need_mw": a.need_mw, "short_mw": a.short_mw, "substation_id": a.station, "at_ms": a.at_ms });
    if let Some(by) = &a.done_by {
        v["done_by"] = json!(by);
        v["done_by_name"] = json!(if by.is_empty() { String::new() } else { crate::mcp::feed::name_of(by) });
        v["done_at_ms"] = json!(a.done_at);
    }
    v
}

/// Everything an ask needs before it is sent, or why it cannot be.
struct Facts {
    me: String,
    name: String,
    rank: Option<u64>,
    guild: String,
    station: String,
    share_mw: f64,
    connections: u64,
    short_mw: f64,
    /// The same, `None` when the snapshot could not say.
    short_now: Option<f64>,
    room: super::client::Room,
}

fn facts() -> Result<Facts, String> {
    let me = primary().ok_or("no player signed in")?;
    let (guild, rank) = guild_of(&me).ok_or("you are in no guild")?;
    let (station, share_mw, connections) = station_of(&me).ok_or("you are on no station")?;
    super::session_for(&super::store::key_for(&guild, None))?;
    let room = room_of(&guild).ok_or("no guild room joined yet")?;
    let short_now = short_of(&me);
    Ok(Facts { name: crate::mcp::feed::name_of(&me), short_mw: short_now.unwrap_or(0.0), short_now, me, rank, guild, station, share_mw, connections, room })
}

// ── Commands ────────────────────────────────────────────────────────────────

/// G1: what an ask would say and where it goes, and the ask already standing.
#[tauri::command]
pub async fn mcp_power_ask_preview() -> Result<Value, String> {
    let f = facts()?;
    let at = now();
    let standing = my_ask(&f.me, at).filter(|a| a.open(at) && !restored(a, f.short_now));
    Ok(json!({
        "player_id": f.me, "name": f.name, "rank": f.rank, "guild_id": f.guild, "guild_name": guild_name(&f.guild),
        "substation_id": f.station, "share_mw": f.share_mw, "connections": f.connections, "short_mw": f.short_mw,
        "room_id": f.room.room_id, "room_name": f.room.name,
        "open": standing.as_ref().map(ask_json),
    }))
}

/// G1: send the ask to the guild room. Not a chain act; nothing is signed.
#[tauri::command]
pub async fn mcp_power_ask_send(need_mw: f64) -> Result<Value, String> {
    if !need_mw.is_finite() || need_mw < 1.0 || need_mw > MAX_MW as f64 {
        return Err("name the power to ask for".into());
    }
    let f = facts()?;
    let need = need_mw.round() as u64;
    let frame = ask_frame(&f.me, need, f.short_mw.round() as u64, &f.station);
    let session = super::session_for(&super::store::key_for(&f.guild, None))?;
    let event = super::client::send_keyed(&session, &f.room.room_id, &body_for(&frame, &f.name), KEY, frame.clone()).await?;
    let at = now();
    if let Ok(mut b) = BOOK.lock() {
        apply(&mut b, &frame, &Seen { me: &f.me, room: &f.room.room_id, event: &event, player: &f.me, name: &f.name, is_self: true, ts: at });
    }
    Ok(json!({ "ok": true, "event_id": event, "at_ms": at, "room_id": f.room.room_id, "message": format!("asked {}", guild_name(&f.guild)) }))
}

/// G1: your standing ask (or the answer to it), and the asks this install
/// may answer (each as its Needs you row carries it).
#[tauri::command]
pub async fn mcp_power_ask_state() -> Result<Value, String> {
    let at = now();
    let me = primary().unwrap_or_default();
    let mine = my_ask(&me, at).filter(|a| a.done_by.is_some() || (a.open(at) && !restored(a, short_of(&me))));
    let answerable: Vec<Value> = crate::mcp::needs_you::power_asks()
        .iter()
        .filter(|a| at - a.at_ms < ASK_MS)
        .map(|a| json!({ "event_id": a.event, "player_id": a.player, "name": a.name, "need_mw": a.need_mw, "short_mw": a.short_mw, "substation_id": a.substation, "at_ms": a.at_ms, "add_mw": add_for(a.need_mw, a.connections) }))
        .collect();
    Ok(json!({ "mine": mine.as_ref().map(ask_json), "answerable": answerable }))
}

/// G1: close an ask for everyone: after power was added for it, or the asker
/// taking it back. Posts the answer in the room the ask was made in.
#[tauri::command]
pub async fn mcp_power_ask_done(event_id: String) -> Result<Value, String> {
    if !is_event(&event_id) {
        return Err("that is not an ask".into());
    }
    let me = primary().ok_or("no player signed in")?;
    let a = BOOK.lock().ok().and_then(|b| b.asks.iter().find(|a| a.event == event_id).cloned()).ok_or("that ask is not one this app has read")?;
    if a.done_by.is_some() {
        return Ok(json!({ "ok": true, "already": true }));
    }
    let (guild, _) = guild_of(&me).ok_or("you are in no guild")?;
    let session = super::session_for(&super::store::key_for(&guild, None))?;
    let frame = done_frame(&a.event, &a.player);
    let name = if a.name.is_empty() { crate::mcp::feed::name_of(&a.player) } else { a.name.clone() };
    let event = super::client::send_keyed(&session, &a.room, &body_for(&frame, &name), KEY, frame.clone()).await?;
    if let Ok(mut b) = BOOK.lock() {
        apply(&mut b, &frame, &Seen { me: &me, room: &a.room, event: &event, player: &me, name: "", is_self: true, ts: now() });
    }
    crate::mcp::needs_you::clear_power_ask(&a.player, &a.event);
    Ok(json!({ "ok": true, "event_id": event }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen<'a>(event: &'a str, player: &'a str, ts: f64) -> Seen<'a> {
        Seen { me: "1-9001", room: "!g:h", event, player, name: "Larch", is_self: false, ts }
    }

    #[test]
    fn an_ask_parses_whole_or_not_at_all() {
        let ok = json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": 10_000_000u64, "short_mw": 20_000u64, "station": "4-3", "evil": "<b>" } });
        let f = parse(&ok).expect("an ask");
        assert_eq!(f, ask_frame("1-5102", 10_000_000, 20_000, "4-3"), "rebuilt from its own fields only");
        for bad in [
            json!({ KEY: { "v": 2, "kind": "ask", "player": "1-5102", "need_mw": 1, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "2-5102", "need_mw": 1, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": 0, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": -5, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": 1.5, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": 1, "station": "4-3x" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": "10", "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "ask", "player": "1-5102", "need_mw": MAX_MW + 1, "station": "4-3" } }),
            json!({ KEY: { "v": 1, "kind": "nope" } }),
            json!({ "structs.ping": { "v": 1 } }),
        ] {
            assert!(parse(&bad).is_none(), "{bad}");
        }
        assert_eq!(parse(&json!({ KEY: { "v": 1, "kind": "done", "ask": "$abc", "player": "1-5102" } })), Some(done_frame("$abc", "1-5102")));
        assert!(parse(&json!({ KEY: { "v": 1, "kind": "done", "ask": "abc", "player": "1-5102" } })).is_none());
        assert!(parse(&json!({ KEY: { "v": 1, "kind": "done", "ask": "$a b", "player": "1-5102" } })).is_none());
    }

    #[test]
    fn the_body_reads_for_people() {
        assert_eq!(body_for(&ask_frame("1-5102", 10_000_000, 0, "4-3"), "Larch"), "Larch asks the guild for power · needs 10KW · station 4-3");
        assert_eq!(body_for(&done_frame("$a", "1-5102"), ""), "Power added for 1-5102");
    }

    #[test]
    fn an_ask_counts_only_from_the_player_it_names() {
        let mut b = Book::default();
        let f = ask_frame("1-5102", 9_000, 4_000, "4-3");
        apply(&mut b, &f, &seen("$1", "1-666", 1.0));
        assert!(b.asks.is_empty(), "nobody asks for somebody else");
        apply(&mut b, &f, &seen("$1", "", 1.0));
        assert!(b.asks.is_empty(), "a sender who is no player asks nothing");
        apply(&mut b, &f, &seen("$1", "1-5102", 1.0));
        apply(&mut b, &f, &seen("$1", "1-5102", 1.0));
        assert_eq!(b.asks.len(), 1, "once per event");
        assert!(!b.asks[0].mine);
        assert_eq!((b.asks[0].need_mw, b.asks[0].short_mw, b.asks[0].station.as_str()), (9_000.0, 4_000.0, "4-3"));
    }

    #[test]
    fn a_newer_ask_replaces_the_older_and_scrollback_does_not() {
        let mut b = Book::default();
        apply(&mut b, &ask_frame("1-5102", 9_000, 0, "4-3"), &seen("$1", "1-5102", 10.0));
        apply(&mut b, &ask_frame("1-5102", 20_000, 0, "4-3"), &seen("$2", "1-5102", 20.0));
        apply(&mut b, &ask_frame("1-5102", 5_000, 0, "4-3"), &seen("$0", "1-5102", 5.0));
        apply(&mut b, &ask_frame("1-5140", 1_000, 0, "4-3"), &seen("$3", "1-5140", 6.0));
        assert_eq!(b.asks.iter().map(|a| a.event.as_str()).collect::<Vec<_>>(), vec!["$2", "$3"]);
    }

    #[test]
    fn my_own_ask_is_mine_from_any_install() {
        let mut b = Book::default();
        apply(&mut b, &ask_frame("1-9001", 9_000, 0, "4-3"), &seen("$1", "1-9001", 1.0));
        assert!(b.asks[0].mine, "the same player on another install");
    }

    #[test]
    fn done_closes_the_ask_it_names_once_in_its_room() {
        let mut b = Book::default();
        apply(&mut b, &ask_frame("1-5102", 9_000, 0, "4-3"), &seen("$1", "1-5102", 100.0));
        apply(&mut b, &done_frame("$1", "1-5140"), &seen("$d0", "1-61", 200.0));
        assert!(b.asks[0].done_by.is_none(), "a done naming another player's ask closes nothing");
        let elsewhere = Seen { room: "!other:h", ..seen("$d1", "1-61", 200.0) };
        apply(&mut b, &done_frame("$1", "1-5102"), &elsewhere);
        assert!(b.asks[0].done_by.is_none(), "only in the ask's own room");
        apply(&mut b, &done_frame("$1", "1-5102"), &seen("$d2", "1-61", 300.0));
        apply(&mut b, &done_frame("$1", "1-5102"), &seen("$d3", "1-77", 400.0));
        assert_eq!((b.asks[0].done_by.as_deref(), b.asks[0].done_at), (Some("1-61"), Some(300.0)), "the first answer stands");
        assert!(!b.asks[0].open(301.0));
    }

    #[test]
    fn an_ask_stands_a_day() {
        let a = Ask { at_ms: 1_000.0, ..Default::default() };
        assert!(a.open(1_000.0 + ASK_MS - 1.0));
        assert!(!a.open(1_000.0 + ASK_MS));
    }

    #[test]
    fn power_back_clears_only_an_ask_made_while_short() {
        let short = Ask { short_mw: 4_000.0, ..Default::default() };
        let online = Ask { short_mw: 0.0, ..Default::default() };
        assert!(restored(&short, Some(0.0)));
        assert!(!restored(&short, Some(1_000.0)), "still short");
        assert!(!restored(&short, None), "unread is never back");
        assert!(!restored(&online, Some(0.0)), "asked for more while online: answered or expires");
    }

    #[test]
    fn who_may_add_power() {
        use crate::mcp::guild_admin::bits;
        use crate::mcp::signer::Rights;
        let base = Rights { who: "1-61".into(), owner: "0-1".into(), owner_guild_owner: Some("1-1".into()), direct: 0, ranked: 0, guild: "0-1".into(), rank: Some(3) };
        assert!(!may_from(&[base.clone()]), "a plain member");
        assert!(!may_from(&[]), "nothing read");
        assert!(may_from(&[Rights { direct: bits::SOURCE_ALLOCATION, ..base.clone() }]), "a direct grant on the station");
        assert!(may_from(&[base.clone(), Rights { ranked: bits::SUBSTATION_CONNECTION, ..base.clone() }]), "a rank grant on the guild");
        assert!(may_from(&[Rights { owner_guild_owner: Some("1-61".into()), ..base.clone() }]), "the guild's owner");
        assert!(may_from(&[Rights { owner: "1-61".into(), ..base.clone() }]), "the station's owner");
        assert!(!may_from(&[Rights { ranked: bits::SOURCE_ALLOCATION, rank: None, ..base }]), "a rank grant with no rank read");
    }

    #[test]
    fn what_reaches_one_player_on_a_shared_station() {
        assert_eq!(add_for(4_000.0, 4_852), 21_564_445.0, "4 W each on 4,852 is 21.6 KW in");
        assert_eq!(add_for(9_000.0, 0), 10_000.0, "a station with no count read is one player");
    }
}
