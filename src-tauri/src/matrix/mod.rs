//! Comms — federated chat over the guild's Matrix homeserver.
//!
//! Guilds that run structs-tel publish their homeserver in guild.json's
//! `services.matrix`. This module discovers those, signs in with the player's
//! existing Cosmos key (see `auth`), keeps a `/sync` loop per signed-in guild
//! (see `client`), and exposes the whole thing to `frontend/chat.js` as a
//! handful of commands.
//!
//! Deliberately unadvertised for now: the only door is the Comms button at the
//! top of the Debug panel. Nothing here runs unless that window is opened —
//! `boot()` restores sync only for guilds the player has ALREADY signed into,
//! so an install that has never used chat makes no chat requests at all.

pub mod identity;
pub mod rooms;
pub mod avatar;
pub mod work;
pub mod sim;
pub mod ping; // P6-C
pub mod power_ask; // G1: Ask the guild for power
pub mod auth;
pub mod client;
pub mod directory;
pub mod discovery;
pub mod dns;
pub mod pins;
pub mod refs;
pub mod session;
pub mod store;

use serde_json::{json, Value};
use std::sync::RwLock;
use tauri::{Manager};

/// Why the last sign-in (or session) for a guild ended, kept until the next
/// successful connect. Without this, closing and reopening the window after a
/// failure shows a bare Connect button with no memory of what went wrong —
/// and the failure is usually the same one again.
static LAST_ERROR: std::sync::LazyLock<RwLock<std::collections::HashMap<String, String>>> =
    std::sync::LazyLock::new(|| RwLock::new(std::collections::HashMap::new()));

pub fn note_error(guild_id: &str, msg: impl Into<String>) {
    if let Ok(mut m) = LAST_ERROR.write() {
        m.insert(guild_id.to_string(), msg.into());
    }
}

pub fn clear_error(guild_id: &str) {
    if let Ok(mut m) = LAST_ERROR.write() {
        m.remove(guild_id);
    }
}

fn last_error(guild_id: Option<&str>) -> Option<String> {
    let id = guild_id?;
    LAST_ERROR.read().ok()?.get(id).cloned()
}

// ── Signing in, and signing in again ────────────────────────────────────────

/// One sign-in in flight per identity. A window and the re-auth loop asking
/// at the same moment get ONE ladder; the second waits and finds it done.
static SIGNING_IN: std::sync::LazyLock<
    std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<tokio::sync::Mutex<()>>>>,
> = std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::HashMap::new()));

fn sign_in_lock(key: &str) -> std::sync::Arc<tokio::sync::Mutex<()>> {
    let mut m = SIGNING_IN.lock().unwrap_or_else(|p| p.into_inner());
    m.entry(key.to_string())
        .or_insert_with(|| std::sync::Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

/// Climb the ladder for `key`, start its sync, and say so. The one path a
/// sign-in takes whether a window asked for it or the session expired on
/// its own — so the ladder, the state and the status pushes cannot differ
/// between the two.
pub async fn sign_in(app: &tauri::AppHandle, key: &str) -> Result<Vec<auth::Step>, String> {
    let lock = sign_in_lock(key);
    let _held = lock.lock().await;
    // Finished while we waited for the lock: nothing to climb.
    if session::phase(key).usable() && store::get(key).is_some() && client::is_syncing(key) {
        return Ok(Vec::new());
    }
    // A sign-in that follows a failure keeps saying why until it succeeds.
    let previous = session::identity(key).and_then(|i| i.reason);
    session::transition(app, key, session::Phase::Connecting, previous);
    let mut ladder = auth::Ladder::new();
    // Whose sign-in this is. Every chat window receives the broadcast, and a
    // ladder appearing in the wrong window is worse than no ladder — it says
    // an identity is connecting when it is not.
    let who = store::player_of(key).map(|p| p.to_string());
    let emit_app = app.clone();
    let emit_key = key.to_string();
    let emit_who = who.clone();
    // The window draws the ladder from these pushes, so a sign-in that stalls
    // on one hop is visibly stalled ON THAT HOP rather than just slow.
    let emit = move |l: &auth::Ladder| {
        let _ = crate::mcp::events::emit_matrix(
            &emit_app,
            "matrix::status",
            json!({ "connecting": true, "steps": l.steps(), "as_player": emit_who }),
        );
        session::set_step(&emit_app, &emit_key, l.active());
    };
    let result = auth::connect(app, key, &mut ladder, emit).await;
    let steps = ladder.steps();
    match result {
        Ok(connected) => {
            clear_error(key);
            // A real id from this homeserver settles what it is called.
            directory::learn_server_name(key, &connected.user_id);
            client::start_sync(app.clone(), key.to_string());
            session::transition(app, key, session::Phase::Live, None);
            let _ = crate::mcp::events::emit_matrix(
                app,
                "matrix::status",
                json!({ "connecting": false, "steps": steps, "error": null, "as_player": who }),
            );
            Ok(steps)
        }
        Err(e) => {
            note_error(key, e.clone());
            session::transition(app, key, session::Phase::Expired, Some(e.clone()));
            let _ = crate::mcp::events::emit_matrix(
                app,
                "matrix::status",
                json!({ "connecting": false, "steps": steps, "error": e, "as_player": who }),
            );
            // The steps ride along on the error path too — the caller shows
            // the ladder either way, and the failing hop is the whole point.
            Err(e)
        }
    }
}

/// Identities with a re-auth loop running.
static REAUTH: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::HashSet::new()));

const REAUTH_MIN_SECS: u64 = 2;
const REAUTH_MAX_SECS: u64 = 300;

/// Whether anybody is there to sign this identity in for. The primary is
/// always wanted. A roster player is wanted only while its own Comms window
/// is open: a thousand-player armada must not be a thousand chat sessions.
fn wanted(app: &tauri::AppHandle, key: &str) -> bool {
    match store::player_of(key) {
        None => own_guild(key),
        Some(p) => app.get_webview_window(&chat_window_label(Some(p))).is_some(),
    }
}

/// Sign `key` in again, by ourselves, after a little delay — and keep
/// trying, further apart each time, until it works or the player signs out.
/// No prompt and no alarm: the credential is the key the player is already
/// playing with, so there is nothing to ask them. Idempotent: a loop already
/// running for this identity is left to it.
pub fn reauth(app: tauri::AppHandle, key: String) {
    if session::phase(&key) != session::Phase::Expired {
        return;
    }
    if !wanted(&app, &key) {
        // Parked. `ensure_started` picks it up when its window opens.
        return;
    }
    {
        let mut r = REAUTH.lock().unwrap_or_else(|p| p.into_inner());
        if !r.insert(key.clone()) {
            return;
        }
    }
    tauri::async_runtime::spawn(async move {
        let mut wait = REAUTH_MIN_SECS;
        loop {
            if session::phase(&key) != session::Phase::Expired || !wanted(&app, &key) {
                break;
            }
            let due = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0)
                + wait * 1000;
            session::set_next_try(&app, &key, Some(due));
            tokio::time::sleep(std::time::Duration::from_secs(wait)).await;
            if session::phase(&key) != session::Phase::Expired {
                break;
            }
            match sign_in(&app, &key).await {
                Ok(_) => {
                    eprintln!("[Comms] {key}: signed in again");
                    break;
                }
                Err(e) => {
                    wait = (wait * 2).min(REAUTH_MAX_SECS);
                    eprintln!("[Comms] {key}: sign-in failed: {e} (again in {wait}s)");
                }
            }
        }
        REAUTH
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&key);
    });
}

/// Whether `key` belongs to the guild the player is in. A guild's server only
/// signs in its own members, so the identity on a guild they have left is
/// parked: kept, not synced, not retried.
pub(crate) fn own_guild(key: &str) -> bool {
    own_guild_id().is_none_or(|g| g == store::guild_of(key))
}

/// The player moved guild: speak from the new guild's homeserver. The identity
/// left behind parks; its sync loop ends at its next pass. The new one signs in
/// by itself when Comms was in use, and otherwise waits to be opened as ever.
pub fn guild_changed(app: &tauri::AppHandle, old: &str, new: &str) {
    if old == new {
        return;
    }
    let (from, to) = (store::key_for(old, None), store::key_for(new, None));
    let in_use = store::get(&from).is_some();
    client::stop_sync(&from);
    session::transition(app, &from, session::Phase::Idle, None);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let has_server = crate::guild_config::get_guild_configs()
            .iter()
            .any(|c| c.guild_id == store::guild_of(&to) && c.matrix_url.is_some());
        if store::get(&to).is_some() {
            client::start_sync(app.clone(), to.clone());
        } else if in_use && has_server {
            // The game window is reloading, and it is what signs; the first
            // try may come too soon. `reauth` keeps trying, further apart.
            session::transition(&app, &to, session::Phase::Expired, None);
            reauth(app.clone(), to.clone());
        }
        let _ = crate::mcp::events::emit_matrix(&app, "matrix::status", status_payload_as(&app, None).await);
    });
}

/// Make a stored identity live if it is wanted: start its sync if nothing
/// has, or schedule its sign-in if it expired while nobody was looking.
/// Called from every status read, which is how a roster player's window
/// opening is what brings that identity up.
pub(crate) fn ensure_started(app: &tauri::AppHandle, key: &str) {
    if store::get(key).is_none() || !wanted(app, key) {
        return;
    }
    match session::phase(key) {
        session::Phase::Idle => client::start_sync(app.clone(), key.to_string()),
        session::Phase::Expired => reauth(app.clone(), key.to_string()),
        _ => {}
    }
}

// ── Status ──────────────────────────────────────────────────────────────────

/// The guild this player actually belongs to, from live game state, falling
/// back to the active config before the first sync lands.
pub(crate) fn own_guild_id() -> Option<String> {
    let from_game = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.guild_id.clone())
        .filter(|g| !g.is_empty());
    from_game.or_else(|| crate::guild_config::get_active().map(|c| c.guild_id))
}

/// The player's own guild's homeserver — and ONLY that one.
///
/// Federation means you can talk to other guilds, but you cannot AUTHENTICATE
/// to them: a guild webapp only issues OIDC tokens for addresses approved on
/// its own guild, so offering another guild's server could only ever produce a
/// sign-in that fails at the wallet-login rung. Cross-guild conversation
/// happens inside rooms and DMs, over federation, from this one account.
///
/// Still returned as a list: the window's nav renders whatever it is given,
/// and an empty list is the honest answer when the guild runs no comms server.
fn networks() -> Vec<Value> {
    networks_as(None)
}

fn networks_as(as_player: Option<&str>) -> Vec<Value> {
    let Some(guild_id) = own_guild_id() else {
        return Vec::new();
    };
    crate::guild_config::get_guild_configs()
        .into_iter()
        .filter(|c| c.guild_id == guild_id)
        .filter_map(|c| {
            let homeserver = c.matrix_url.clone().filter(|m| !m.is_empty())?;
            let key = store::key_for(&c.guild_id, as_player);
            let session = store::get(&key);
            let id = session::identity(&key);
            Some(json!({
                // The KEY, so the window addresses its own identity on every
                // later call without having to remember the split.
                "guild_id": key,
                "as_player": as_player,
                "guild_name": c.name,
                "tag": c.guild_tag,
                "homeserver": homeserver,
                "active": true,
                // A STATE, not the existence of a file entry: a token the
                // issuer has refused was "logged in" by the old reading for
                // sixty hours.
                "logged_in": session.is_some() && session::phase(&key).usable(),
                "user_id": session.as_ref().map(|s| s.user_id.clone()),
                "state": id.as_ref().map(|i| i.phase).unwrap_or(session::Phase::Idle),
                "since_ms": id.as_ref().map(|i| i.since_ms),
                "reason": id.as_ref().and_then(|i| i.reason.clone()),
                "step": id.as_ref().and_then(|i| i.step.clone()),
                "next_try_ms": id.as_ref().and_then(|i| i.next_try_ms),
            }))
        })
        .collect()
}

/// The primary's session key — who every window OTHER than a Comms window
/// speaks as. A Comms window for a roster player always passes its own key;
/// nothing anywhere falls back to what some window happens to be looking
/// at. (There used to be a `SELECTED` network, set by the Comms window's nav
/// and read by the raid rail's and Team Ops' calls: a view preference of one
/// window deciding another window's identity.)
pub(crate) fn primary_key() -> Option<String> {
    own_guild_id().map(|g| store::key_for(&g, None))
}

/// The HUD's own numbers, formatted by the game's OWN unit ladders.
///
/// These are pre-rendered here rather than in JS on purpose. `gs.alpha` is in
/// WHOLE Alpha and `gs.total_load()` is in MILLIWATTS (the sync converts the
/// webapp's watts at the boundary), and each has its own ladder
/// (`format_alpha_whole`, `format_power`) already transcribed from the
/// server's UNIT_DISPLAY_FORMAT and used by Team Ops. Re-deriving that in the
/// window produced "128007K/133641K". One transcription, one answer.
///
/// `None` before the first sync; the window omits the row rather than showing
/// a placeholder number in a resource slot.
fn resources() -> Option<Value> {
    use crate::mcp::tools::format::{format_alpha_whole, format_power};
    let gs = crate::game_state::GAME_STATE.read().ok()?;
    if gs.player_id.is_none() {
        return None;
    }
    let load = gs.total_load();
    // Capacity is personal + substation, exactly as the HUD's
    // EnergyUsageComponent sums capacity + connection_capacity.
    let capacity = gs.total_capacity();
    Some(json!({
        "energy": format!("{}/{}", format_power(load), format_power(capacity)),
        // The HUD swaps to the insufficient-energy glyph when overloaded; so
        // does the window, from the same comparison.
        "overloaded": load > capacity,
        "alpha": gs.alpha.map(format_alpha_whole),
    }))
}

/// Status for ONE identity's window.
///
/// `as_player` is the roster player this window speaks as, or `None` for the
/// primary. Everything downstream keys off the session key, so a window only
/// has to know who it is once — at boot — and pass that key as its `guild_id`
/// from then on.
async fn status_payload_as(app: &tauri::AppHandle, as_player: Option<&str>) -> Value {
    // Identity for every player in the galaxy, so a timeline can show real
    // names and portraits and any player can be addressed. Cached with a TTL;
    // this is a no-op on all but the first call in 15 minutes.
    directory::ensure_fresh().await;
    /* The primary's window must show the PRIMARY. A session that authenticated
     * as another player has no business in that slot — see
     * `store::heal_primary_slot`. Checked on every status call rather than
     * once at boot, because the mis-keying can happen at any sign-in. */
    if as_player.is_none() {
        if let (Some(guild), Some(primary)) = (
            own_guild_id(),
            crate::game_state::GAME_STATE
                .read()
                .ok()
                .and_then(|g| g.player_id.clone()),
        ) {
            store::heal_primary_slot(&guild, &primary);
        }
    }
    let nets = networks_as(as_player);
    // The SESSION KEY, not the guild id: this is what the window echoes back
    // as `guild_id` on every later call, and it is what selects the identity.
    let key = own_guild_id().map(|g| store::key_for(&g, as_player));
    // A status read is a window saying it is here: the moment a roster
    // player's identity becomes wanted.
    if let Some(k) = key.as_deref() {
        ensure_started(app, k);
    }
    let profile = match key.as_deref().and_then(store::get) {
        Some(session) => client::profile(&session).await.ok(),
        None => None,
    };
    json!({
        "networks": nets,
        "selected": key,
        "as_player": as_player,
        "profile": profile,
        "resources": resources(),
        "error": last_error(key.as_deref()),
    })
}

// ── Commands ────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn matrix_status(app: tauri::AppHandle, as_player: Option<String>) -> Result<Value, String> {
    Ok(status_payload_as(&app, as_player.as_deref()).await)
}

/// The whole connection picture, for any window: every identity's state,
/// the unread totals, and a sequence number. `matrix::state` pushes the
/// same shape on every change.
#[tauri::command(async)]
pub fn matrix_state() -> Result<Value, String> {
    Ok(session::snapshot())
}

#[tauri::command]
pub async fn matrix_connect(app: tauri::AppHandle, guild_id: String) -> Result<Value, String> {
    match sign_in(&app, &guild_id).await {
        Ok(steps) => Ok(json!({ "ok": true, "steps": steps })),
        Err(e) => {
            // The window shows the failed rung; Rust tries again after a
            // little delay, without being asked.
            reauth(app.clone(), guild_id);
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn matrix_disconnect(app: tauri::AppHandle, guild_id: String) -> Result<Value, String> {
    if let Some(session) = store::get(&guild_id) {
        // Tell the homeserver first: after `store::remove` we no longer have
        // the token needed to revoke it.
        auth::logout(&session).await;
    }
    store::remove(&guild_id);
    client::stop_sync(&guild_id);
    // A deliberate sign-out is not a failure to remember — and not something
    // the re-auth loop may undo.
    clear_error(&guild_id);
    session::transition(&app, &guild_id, session::Phase::SignedOut, None);
    // For the identity that signed out. The emit is a broadcast and every chat
    // window receives it, so the payload names whose status it is and a window
    // for another identity ignores it.
    let _ = crate::mcp::events::emit_matrix(&app, 
        "matrix::status",
        status_payload_as(&app, store::player_of(&guild_id)).await,
    );
    Ok(json!({ "ok": true }))
}

/// The session for a guild, or a reason a player can act on.
///
/// The message is read by people, not only by logs: it surfaces on a roster
/// row in Team Ops and on a leaderboard in Game Stats, where "not signed in
/// to 0-5" names an identifier the player has never seen and gives them
/// nothing to do about it.
pub(crate) fn session_for(guild_id: &str) -> Result<store::Session, String> {
    session::usable(guild_id).map_err(|phase| {
        match phase {
            session::Phase::Connecting => "Comms is still signing in — try again in a moment",
            session::Phase::Expired => "Comms session expired — signing in again",
            _ => "Comms is not connected — open Comms to sign in",
        }
        .to_string()
    })
}

#[tauri::command]
pub async fn matrix_rooms(guild_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    // A directory failure is not a room-list failure: the joined rooms come
    // from sync and are already usable.
    if let Err(e) = client::refresh_directory(&guild_id, &session).await {
        eprintln!("[Comms] {} room directory: {}", guild_id, e);
    }
    let rally_room = client::guild_room(&guild_id).filter(|room| room.joined).map(|room| room.room_id);
    // room_id → when it last heard anything, and when a person last spoke:
    // what the window opens on, and why it is never a room of machine lines.
    let activity: serde_json::Map<String, Value> = client::activity_of(&guild_id)
        .into_iter()
        .map(|(room, (last, talk))| (room, json!({ "last_ts": last, "last_talk_ts": talk })))
        .collect();
    Ok(json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id), "rally_room_id": rally_room, "activity": activity }))
}

/// The homeserver's channel directory — everything public, not just what you
/// are already in. The channel list answers "where am I"; this answers "what
/// else is there", and conflating the two makes both worse.
/// The published room directory.
///
/// `server` browses ANOTHER homeserver's directory. Comms is decentralised —
/// every guild runs its own — but the community meets in channels published by
/// one of them, and a directory that only ever answers for your own guild's
/// server cannot show a new player where anyone is. Federation already carried
/// the join; only discovery stopped at the guild boundary.
///
/// Omitted, it is this session's own server, which is what "what else is on
/// mine" means.
#[tauri::command]
pub async fn matrix_browse(
    guild_id: String,
    query: Option<String>,
    server: Option<String>,
    since: Option<String>,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let page = client::browse(&guild_id, &session, query.as_deref(), server.as_deref(), since.as_deref()).await?;
    Ok(json!({ "guild_id": guild_id, "rooms": page.rooms, "server": server, "next_batch": page.next_batch, "directory_available": page.directory_available }))
}

/// Every homeserver a player could browse: their own, and every other guild's
/// that publishes one. The list comes from the guild configs the app already
/// discovers on chain, so a guild that stands up a homeserver appears here
/// without anything being typed anywhere.
#[tauri::command]
pub async fn matrix_servers() -> Result<Value, String> {
    let mine = own_guild_id();
    let list: Vec<Value> = crate::guild_config::get_guild_configs()
        .into_iter()
        .filter_map(|c| {
            let url = c.matrix_url.clone().filter(|m| !m.is_empty())?;
            // The SERVER NAME, not the base URL: `/publicRooms?server=` takes
            // the name a room id is suffixed with, not somewhere to connect to.
            let host = discovery::published_server(&url)?;
            Some(json!({
                "guild_id": c.guild_id,
                "name": c.name,
                "tag": c.guild_tag,
                "server": host,
                "mine": Some(&c.guild_id) == mine.as_ref(),
            }))
        })
        .collect();
    Ok(json!({ "servers": list }))
}

#[tauri::command]
pub async fn matrix_timeline(
    guild_id: String,
    room_id: String,
    limit: Option<u32>,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let (room, cached) = client::timeline_of(&guild_id, &room_id, &session.user_id);
    let want = limit.unwrap_or(60).min(200);

    // Sync only carries what arrived since we connected. Opening a room the
    // player has not watched all session would otherwise be an empty screen
    // even though the room is full of history.
    let messages = if cached.len() as u32 >= want {
        cached
    } else {
        match client::fetch_messages(&guild_id, &session, &room_id, want).await {
            Ok(fetched) => {
                client::seed_timeline(&guild_id, &room_id, fetched.clone());
                fetched
            }
            // Backfill is an enhancement; whatever sync gave us still renders.
            Err(e) => {
                eprintln!("[Comms] {} backfill: {}", room_id, e);
                cached
            }
        }
    };
    // Computed after any backfill: it is answered against the timeline this
    // window holds, and a moment ago that timeline may have been empty.
    let seen = client::seen_of(&guild_id, &room_id, &session.user_id);
    Ok(json!({ "room": room, "messages": messages, "seen": seen }))
}

/// Older history, one page at a time — what every chat log does when you
/// scroll up. `more` says whether the room has further back to go, so the
/// window stops asking at the beginning instead of retrying forever.
#[tauri::command]
pub async fn matrix_backfill(
    guild_id: String,
    room_id: String,
    limit: Option<u32>,
    expected_actor: Option<String>,
    before_event: Option<String>,
    cursor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let want = limit.unwrap_or(40).clamp(1, 100);
    if expected_actor.is_some() {
        let page = client::reader_history(&guild_id, &session, &room_id, want,
            before_event.as_deref(), cursor.as_deref()).await?;
        reviewed_actor_session(&guild_id, Some(&session.user_id))?;
        return Ok(page);
    }
    if before_event.is_some() || cursor.is_some() { return Err("Missing Comms account for history".into()); }
    // Older clients use the original per-room cursor.
    let (messages, more) = client::backfill(&guild_id, &session, &room_id, want).await?;
    Ok(json!({ "messages": messages, "more": more }))
}

/// What a reply is answering. The window already has all three on the
/// message being replied to, so asking for them costs nothing and saves a
/// fetch per reply on this side.
///
/// `rename_all` is load-bearing. Tauri converts the camelCase names of
/// top-level command ARGUMENTS to snake_case; it does nothing to the fields
/// INSIDE a struct one of them carries. Without this, the window's `eventId`
/// never became `event_id` and every reply failed with "missing field
/// event_id" — at send time, in front of the player, on a message they had
/// already written.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplyTarget {
    pub event_id: String,
    pub sender: String,
    pub body: String,
}

impl ReplyTarget {
    fn as_reply(&self) -> client::Reply<'_> {
        client::Reply { event_id: &self.event_id, sender: &self.sender, body: &self.body }
    }
}

#[tauri::command]
pub async fn matrix_send(
    guild_id: String,
    room_id: String,
    body: String,
    msgtype: Option<String>,
    mentions: Option<Vec<Value>>,
    reply_to: Option<ReplyTarget>,
    expected_actor: Option<String>,
    room_mentions_only: Option<bool>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let body = body.trim();
    if body.is_empty() {
        return Err("nothing to send".into());
    }
    // `/me` sends an emote; everything else is plain text. The allowlist lives
    // in client.rs so the wire format has exactly one gatekeeper.
    let kind = client::msgtype_or_text(msgtype.as_deref());

    let pairs = resolved_mentions(body, mentions, room_mentions_only.unwrap_or(false));

    // Replying carries what is being answered, so the fallback other clients
    // rely on can be built in one place — see `client::send_full`.
    let reply = reply_to.as_ref().map(ReplyTarget::as_reply);
    let event_id =
        client::send_full(&session, &room_id, body, kind, &pairs, reply).await?;
    Ok(json!({ "event_id": event_id, "msgtype": kind, "mentioned": pairs.len() }))
}

fn resolved_mentions(body: &str, mentions: Option<Vec<Value>>, room_mentions_only: bool) -> Vec<(String, String)> {
    // `@Name` runs the window matched to real people. Both halves matter:
    // `m.mentions` is what NOTIFIES them and the pill is what Element renders,
    // so a message addressed to someone reached them as neither until now.
    let pairs: Vec<(String, String)> = mentions
        .unwrap_or_default()
        .into_iter()
        .filter_map(|m| {
            let name = m.get("name")?.as_str()?.to_string();
            let user_id = m.get("user_id")?.as_str()?.to_string();
            // Only ever a real Matrix id: the pill becomes a link, and a
            // malformed one would be a link to nothing.
            if name.is_empty() || !user_id.starts_with('@') || !user_id.contains(':') {
                return None;
            }
            Some((name, user_id))
        })
        .collect();

    // A caller that resolved nothing gets the on-chain directory tried for it.
    //
    // Comms does its own resolution against the room's members, which reaches
    // people this cannot (a Matrix display name with no player behind it), so
    // its answer is preferred whenever it found something. But it is no longer
    // the ONLY window that sends: the raid view's Comms rail composes too, and
    // it has no address book, so `@Marklifer` typed there notified nobody and
    // said nothing about having failed. The same text in two windows must not
    // mean two different things.
    // A room composer can explicitly limit recipients to its own address book.
    if !room_mentions_only && pairs.is_empty() && body.contains('@') {
        mentions_from_directory(body)
    } else {
        pairs
    }
}

/// `@name` in a message body, matched against the on-chain player directory.
///
/// Longest name first, so `@Net` inside `@Netlag` resolves to Netlag rather
/// than truncating it — the same rule the window applies, for the same reason.
/// The match is bounded on the right so a name is not found inside a longer
/// one, and case-insensitive because nobody types a display name exactly.
fn mentions_from_directory(body: &str) -> Vec<(String, String)> {
    // The Matrix id is BUILT, not looked up: a player id is the localpart and
    // the guild's homeserver is the host, which is the whole reason any player
    // in the galaxy is addressable (see directory::server_name_for_guild).
    let mut people: Vec<(String, String, String)> = directory::all()
        .into_iter()
        .filter(|(_, i)| !i.username.trim().is_empty())
        .map(|(pid, i)| (i.username, pid, i.guild_id))
        .collect();
    people.sort_by(|a, b| b.0.len().cmp(&a.0.len()));

    let mut out: Vec<(String, String)> = Vec::new();
    for (name, player_id, guild_id) in people {
        if !body.match_indices('@').any(|(at, _)| client::mention_end(body, at, &name).is_some()) {
            continue;
        }
        let Some(server) = directory::server_name_for_guild(&guild_id) else { continue };
        let user_id = format!("@{player_id}:{server}");
        if out.iter().any(|(_, u)| *u == user_id) {
            continue;
        }
        out.push((name, user_id));
    }
    out
}

#[tauri::command]
pub async fn matrix_join(app: tauri::AppHandle, guild_id: String, room_id: String, via: Option<String>, expected_actor: Option<String>) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    if let Some(server) = via.as_deref().filter(|s| !s.is_empty()) {
        client::join_via(&session, &room_id, server).await?;
    } else {
        client::join(&session, &room_id).await?;
    }
    // Sync will report the room as joined on its next pass; nudge the window
    // now so the row stops offering a Join button it already honoured.
    if let Err(e) = client::refresh_directory(&guild_id, &session).await {
        eprintln!("[Comms] {} directory after join: {}", guild_id, e);
    }
    let _ = crate::mcp::events::emit_matrix(&app, 
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn matrix_leave(app: tauri::AppHandle, guild_id: String, room_id: String, expected_actor: Option<String>) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    client::leave(&session, &room_id).await?;
    let _ = crate::mcp::events::emit_matrix(&app, 
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    Ok(json!({ "ok": true }))
}

/// Open a direct message with any player.
///
/// Their address is public and total: the player id IS the Matrix localpart,
/// and their guild's homeserver is published in that guild's guild.json. So
/// this needs nothing from them — no handle to exchange, no friend request.
///
/// Idempotent: an existing DM with that player is returned rather than a
/// second room created beside it.
#[tauri::command]
pub async fn matrix_dm(
    app: tauri::AppHandle,
    guild_id: String,
    player_id: String,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let player_id = player_id.trim().trim_start_matches('#').to_string();
    if player_id.is_empty() {
        return Err("which player?".into());
    }
    directory::ensure_fresh().await;

    // Messaging yourself would create a room with one member and no purpose.
    if directory::player_id_of(&session.user_id).as_deref() == Some(player_id.as_str()) {
        return Err("that is you".into());
    }
    // Resolves from the chain when the directory has never met them — the
    // normal case now that the bulk roster route needs a login session.
    let their_id = directory::matrix_id_resolving(&player_id).await?;

    let session = reviewed_actor_session(&guild_id, Some(&session.user_id))?;
    let room_id = client::open_dm(&guild_id, &session, &their_id).await?;
    // We were handed a PLAYER id. Keep it against the room rather than letting
    // the window re-derive who this is from `m.direct`, `m.heroes` and the
    // galaxy directory — none of which is populated for a conversation whose
    // invitee has not accepted yet, which is every DM for its first minutes.
    client::note_dm_player(&guild_id, &room_id, player_id.trim());
    // Push the corrected list now. Sync rebuilds a room's entry only when that
    // room appears in a sync RESPONSE, and a DM nobody has spoken in yet never
    // does — so without this nudge the window keeps the entry it built before
    // it knew who the room was for, however long you stare at it.
    let _ = crate::mcp::events::emit_matrix(&app,
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    Ok(json!({ "room_id": room_id, "user_id": their_id, "player_id": player_id }))
}

/// Who can be messaged: every player the directory knows, for the window's
/// people picker. Excludes the player themselves and anyone whose guild runs
/// no homeserver — offering a name that cannot be reached is worse than
/// omitting it.
#[tauri::command]
pub async fn matrix_people(guild_id: String, query: Option<String>) -> Result<Value, String> {
    directory::ensure_fresh().await;
    let me = store::get(&guild_id)
        .and_then(|s| directory::player_id_of(&s.user_id))
        .unwrap_or_default();
    let q = query.unwrap_or_default().trim().to_lowercase();

    // Who is around right now, and who is a replicant: both decide the order.
    // The replicant map is empty until the universe has been read; then the
    // flag is left off rather than answered "no" for everyone.
    let present: std::collections::HashSet<String> = client::presence_by_player(&guild_id)
        .as_object()
        .map(|m| m.iter().filter(|(_, p)| p.get("state").and_then(|s| s.as_str()).is_some_and(|s| s != "offline")).map(|(pid, _)| pid.clone()).collect())
        .unwrap_or_default();
    let universe = crate::mcp::onboarding_players::snapshot();
    let replicants_known = !universe.replicants.is_empty();
    let my_guild = guild_id.split('#').next().unwrap_or("").to_string();

    let mut rows: Vec<Value> = directory::all()
        .into_iter()
        .filter(|(pid, ident)| {
            *pid != me
                && directory::server_name_for_guild(&ident.guild_id).is_some()
                && (q.is_empty()
                    || pid.to_lowercase().contains(&q)
                    || ident.username.to_lowercase().contains(&q))
        })
        .map(|(pid, ident)| {
            let mut row = json!({
                "player_id": pid,
                "username": ident.username,
                "tag": ident.tag,
                "guild_id": ident.guild_id,
                "pfp_attrs": ident.pfp_attrs,
            });
            if replicants_known {
                row["replicant"] = json!(universe.is_replicant(&pid));
            }
            row
        })
        .collect();
    let total = rows.len();
    let replicants = rows.iter().filter(|r| r.get("replicant").and_then(|v| v.as_bool()) == Some(true)).count();
    rows.sort_by_cached_key(|r| people_rank(r, &my_guild, &present));
    rows.truncate(200);
    let mut out = json!({ "people": rows, "total": total });
    if replicants_known {
        out["replicants"] = json!(replicants);
    }
    Ok(out)
}

/// Where a directory row sorts: people who are here now, then guild-mates,
/// then everyone else, replicants after every person, an unnamed row (just an
/// id) last in its group, and by name inside that. The list is cut at 200, so
/// the order decides who is listed at all.
fn people_rank(row: &Value, my_guild: &str, present: &std::collections::HashSet<String>) -> (bool, bool, bool, bool, String, u64) {
    let s = |k: &str| row.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let name = s("username");
    let index = s("player_id").rsplit('-').next().and_then(|n| n.parse::<u64>().ok()).unwrap_or(u64::MAX);
    (
        row.get("replicant").and_then(|v| v.as_bool()) == Some(true),
        !present.contains(s("player_id")),
        my_guild.is_empty() || s("guild_id") != my_guild,
        name.is_empty(),
        name.to_lowercase(),
        index,
    )
}

/// Report that the player is typing (or has stopped).
///
/// Deliberately best-effort: a typing notice that fails to send is not worth
/// an error in the window, and the homeserver expires the state on its own.
#[tauri::command]
pub async fn matrix_typing(
    guild_id: String,
    room_id: String,
    typing: bool,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    if let Err(e) = client::set_typing(&session, &room_id, typing).await {
        eprintln!("[Comms] typing: {}", e);
    }
    Ok(json!({ "ok": true }))
}

/// Put the unread count in the window title — the MSN/ICQ taskbar signal.
///
/// The window is the only thing that knows what the player is actually looking
/// at, so it owns the count and tells Rust; Rust owns the title bar.
#[tauri::command(async)]
pub fn matrix_badge(app: tauri::AppHandle, count: u32, mention: bool) -> Result<(), String> {
    let Some(w) = app.get_webview_window(&chat_window_label(None)) else {
        return Ok(());
    };
    // A bare count reads as noise; the marker makes "someone wants you"
    // distinguishable from "the room is busy" at a glance in the dock.
    let title = match (count, mention) {
        (0, _) => "Structs — Comms".to_string(),
        (n, true) => format!("({}!) Structs — Comms", n),
        (n, false) => format!("({}) Structs — Comms", n),
    };
    w.set_title(&title).map_err(|e| e.to_string())
}

/// Post a solved nonce back to the room that asked for it.
///
/// Called from the hasher when a borrowed task completes. Lives here rather
/// than there because it is a Comms concern; the hasher should not know what
/// a Matrix room is.
pub async fn post_work_result(
    guild_id: &str,
    room_id: &str,
    body: &str,
    work: Value,
    reply_to: &str,
) -> Result<String, String> {
    let session = session_for(guild_id)?;
    client::send_work(&session, room_id, body, work, Some(reply_to)).await
}

/// Post a work frame that answers nothing — a crew announcement rather than a
/// reply to an offer.
pub async fn post_work(
    guild_id: &str,
    room_id: &str,
    body: &str,
    work: Value,
) -> Result<String, String> {
    let session = session_for(guild_id)?;
    // On the bus a frame is its own event type: machines read it, people
    // do not. In a conversation it stays a message with the frame beside a
    // line, because somebody there is meant to read it.
    if is_work_bus(room_id) {
        return client::send_work_event(&session, room_id, work).await;
    }
    client::send_work(&session, room_id, body, work, None).await
}

// ── Simulator challenges (see sim.rs) ───────────────────────────────────────

/// The runs a set of messages claims on `battle`, each tagged with who.
fn sim_runs(battle: &str, messages: &[client::Message]) -> Vec<sim::Run> {
    messages
        .iter()
        .filter_map(|m| {
            let f = m.sim.as_ref()?;
            if f.get("battle").and_then(|b| b.as_str()) != Some(battle) {
                return None;
            }
            let result = f.get("result").and_then(|r| r.as_str())?;
            Some(sim::Run {
                sender: m.sender.clone(),
                name: m.sender_name.clone(),
                player_id: m.player_id.clone(),
                pfp_attrs: m.pfp_attrs.clone(),
                ts: m.ts,
                event_id: m.event_id.clone(),
                result: result.to_string(),
            })
        })
        .collect()
}

fn sim_person(m: &client::Message) -> Value {
    json!({
        "sender": m.sender, "name": m.sender_name, "tag": m.sender_tag,
        "player_id": m.player_id, "pfp_attrs": m.pfp_attrs, "self": m.is_self,
    })
}

/// Everything a challenge card or the simulator's challenge panel shows: the
/// battle, who posted it, the ladder and the talk in its thread.
///
/// The ladder counts the thread's results, the author's own run if the
/// challenge carried one, and any result for the SAME battle pasted into the
/// room as a link — a battle code is the identity, wherever it was typed.
async fn sim_thread_view(
    guild_id: &str,
    session: &store::Session,
    room_id: &str,
    event_id: &str,
) -> Result<Value, String> {
    let root = client::fetch_message(guild_id, session, room_id, event_id)
        .await?
        .ok_or("that challenge is gone")?;
    let frame = root.sim.clone().ok_or("that message is not a battle")?;
    let battle = frame.get("battle").and_then(|b| b.as_str()).unwrap_or("").to_string();
    // A thread that cannot be read still leaves the challenge playable.
    let (thread, frames) = client::thread_events(guild_id, session, room_id, event_id)
        .await
        .unwrap_or_else(|e| {
            eprintln!("[Comms] thread {event_id}: {e}");
            (Vec::new(), Vec::new())
        });
    // A live battle's state is its HOST's word — the invite's sender — and
    // nobody else's: anyone in the room could post a status frame.
    let live = frames
        .iter()
        .filter(|f| f.get("sender").and_then(|s| s.as_str()) == Some(root.sender.as_str()))
        .filter(|f| f["frame"]["kind"] == "status")
        .last()
        .map(|f| {
            let mut v = f["frame"].clone();
            v["ts"] = f["ts"].clone();
            // Names, faces and player ids from the chain directory, never
            // from the frame: the invite row draws both players as faces.
            for key in ["guest", "winner"] {
                if let Some(u) = v.get(key).and_then(|u| u.as_str()).map(String::from) {
                    let (name, pfp, pid) = person_of(&u);
                    v[format!("{key}_name")] = json!(name);
                    v[format!("{key}_pfp")] = json!(pfp);
                    v[format!("{key}_id")] = json!(pid);
                }
            }
            v
        });
    let mut pool: Vec<client::Message> = vec![root.clone()];
    for m in thread.iter().chain(client::cached_messages(guild_id, room_id).iter()) {
        if !pool.iter().any(|p| p.event_id == m.event_id) {
            pool.push(m.clone());
        }
    }
    let ladder = sim::ladder(&battle, &sim_runs(&battle, &pool));
    let talk: Vec<Value> = thread
        .iter()
        .filter(|m| m.sim.is_none() && (m.kind == "text" || m.kind == "emote"))
        .map(|m| {
            let mut p = sim_person(m);
            p["event_id"] = json!(m.event_id);
            p["body"] = json!(m.body);
            p["ts"] = json!(m.ts);
            p
        })
        .collect();
    let room_name = client::rooms_of(guild_id)
        .into_iter()
        .find(|r| r.room_id == room_id)
        .map(|r| r.name)
        .unwrap_or_default();
    let start = talk.len().saturating_sub(40);
    Ok(json!({
        "guild_id": guild_id,
        "room_id": room_id,
        "room_name": room_name,
        "event_id": event_id,
        "me": session.user_id,
        "author": sim_person(&root),
        "ts": root.ts,
        "frame": frame,
        "ladder": ladder,
        "reply_count": talk.len(),
        "replies": talk[start..].to_vec(),
        "live": live,
    }))
}

// ── Live battles (sim.rs, Live) ─────────────────────────────────────────────

/// Open a live battle and post the invite that names where it plays. In a
/// DM the battle plays in the DM itself: the two of them already have a
/// room, and their match chat is just their conversation. In any other room
/// it gets a match room of its own (anyone there may take it, and anyone
/// there may watch), so the ticks stay out of a busy channel.
#[tauri::command]
pub async fn matrix_sim_live_open(
    guild_id: Option<String>,
    room_id: Option<String>,
    to_player: Option<String>,
    battle: String,
    block_ms: Option<u64>,
) -> Result<Value, String> {
    let guild_id = match guild_id.filter(|g| !g.is_empty()) {
        Some(g) => g,
        None => primary_key().ok_or("no guild you belong to runs a comms server")?,
    };
    let session = session_for(&guild_id)?;
    let b = sim::decode_battle(&battle).ok_or("that is not a battle")?;
    // One tick per block, against the homeserver's send rate (Synapse's
    // default: 0.2 a second, burst 10). Past that the host merges the blocks
    // that wait behind a send into one tick (simulator-live.js), so a faster
    // battle costs the guest a block of lag, never a growing queue.
    let block_ms = block_ms.unwrap_or(4000);
    if !sim::LIVE_BLOCK_MS.contains(&block_ms) {
        return Err("a live battle runs at 2, 4 or 6 s blocks".into());
    }
    let mut guest: Option<(String, String)> = None; // (matrix id, name)
    let room_id = match (room_id.filter(|r| !r.is_empty()), to_player.as_deref().map(str::trim).filter(|p| !p.is_empty())) {
        (Some(r), _) => r,
        (None, Some(pid)) => {
            let their_id = directory::matrix_id_resolving(pid).await?;
            let room = client::open_dm(&guild_id, &session, &their_id).await?;
            client::note_dm_player(&guild_id, &room, pid);
            let name = directory::get(pid).map(|i| i.username).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| pid.to_string());
            guest = Some((their_id, name));
            room
        }
        (None, None) => return Err("post it where?".into()),
    };
    let match_room = match client::dm_peer(&guild_id, &room_id) {
        Some((user, player)) => {
            // Posted into a DM by room: it is for the one person there.
            if guest.is_none() {
                let user = match (user, player.as_deref()) {
                    (Some(u), _) => Some(u),
                    (None, Some(pid)) => directory::matrix_id_resolving(pid).await.ok(),
                    (None, None) => None,
                };
                guest = user.map(|u| {
                    let name = person_of(&u).0;
                    (u, name)
                });
            }
            room_id.clone()
        }
        None => {
            let title = format!("Live · {}", sim::name_of(&b));
            client::create_match_room(&session, &title, &room_id, guest.as_ref().map(|g| g.0.as_str())).await?
        }
    };
    let mut frame = json!({ "v": 1, "kind": "invite", "battle": battle, "match": match_room, "block_ms": block_ms });
    if let Some((u, _)) = guest.as_ref() {
        frame["to"] = json!([u]);
    }
    if sim::parse(&frame).is_none() {
        return Err("that invite does not hold together".into());
    }
    let body = sim::invite_body(&battle, &b, guest.as_ref().map(|g| g.1.as_str()));
    let mentions: Vec<String> = guest.iter().map(|g| g.0.clone()).collect();
    let invite_event = client::send_sim(&session, &room_id, &body, frame, None, &mentions).await?;
    Ok(json!({
        "guild_id": guild_id, "room_id": room_id, "match_room": match_room, "invite_event": invite_event,
        "me": session.user_id, "block_ms": block_ms, "guest": guest.map(|g| json!({ "user_id": g.0, "name": g.1 })),
    }))
}

/// One frame into a match room: a tick, a move, ready, hello… Checked for
/// shape and size (sim::parse_live); typed, so no person's client shows it.
#[tauri::command]
pub async fn matrix_sim_live_send(guild_id: String, room_id: String, frame: Value) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    if !room_id.starts_with('!') {
        return Err("not a room".into());
    }
    let frame = sim::parse_live(&frame).ok_or("that is not a frame a match carries")?;
    if frame["kind"] == "status" {
        return Err("a status goes under its invite".into());
    }
    let id = client::send_event(&session, &room_id, sim::EVENT_TYPE, frame).await?;
    Ok(json!({ "event_id": id }))
}

/// How a live battle stands, under its invite, for the card in the room.
#[tauri::command]
pub async fn matrix_sim_live_status(guild_id: String, room_id: String, invite_event: String, frame: Value) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let frame = sim::parse_live(&frame).ok_or("that is not a status")?;
    if frame["kind"] != "status" {
        return Err("that is not a status".into());
    }
    let id = client::send_event_in_thread(&session, &room_id, &invite_event, sim::EVENT_TYPE, frame).await?;
    Ok(json!({ "event_id": id }))
}

/// Where two players' simulators can meet directly (simulator-rtc.js): the
/// homeserver's TURN service, when it runs one. The credentials are short
/// lived and the homeserver's to hand out. Empty when it has none — the
/// battle then tries public STUN, and failing that stays on Matrix.
#[tauri::command]
pub async fn matrix_sim_ice(guild_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let turn = client::turn_server(&session).await.unwrap_or(Value::Null);
    let uris: Vec<String> = turn
        .get("uris")
        .and_then(|u| u.as_array())
        .map(|a| a.iter().filter_map(|u| u.as_str()).filter(|u| u.starts_with("turn:") || u.starts_with("turns:") || u.starts_with("stun:")).map(String::from).collect())
        .unwrap_or_default();
    if uris.is_empty() {
        return Ok(json!({ "servers": [] }));
    }
    Ok(json!({ "servers": [{
        "urls": uris,
        "username": turn.get("username").and_then(|u| u.as_str()).unwrap_or(""),
        "credential": turn.get("password").and_then(|u| u.as_str()).unwrap_or(""),
    }] }))
}

/// Done with a live battle: leave its match room and forget it. Refused for
/// any room that is not one — the simulator is an untrusted window, and this
/// must never be a way to leave the player's DM or their guild's channels.
#[tauri::command]
pub async fn matrix_sim_live_close(guild_id: String, room_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    if !client::is_match_room(&guild_id, &room_id) {
        return Ok(json!({ "left": false }));
    }
    client::leave_and_forget(&session, &room_id).await?;
    Ok(json!({ "left": true }))
}

/// Join a match room to play or to watch. Through the host's server: the
/// room may be one this homeserver has never seen. A battle in a DM plays
/// where the invite is, a room we are already in.
pub async fn live_join(guild_id: &str, room_id: &str, match_room: &str, host: &str) -> Result<(), String> {
    if match_room == room_id {
        return Ok(());
    }
    let session = session_for(guild_id)?;
    let server = host.split_once(':').map(|(_, s)| s).unwrap_or("");
    if server.is_empty() {
        client::join(&session, match_room).await
    } else {
        client::join_via(&session, match_room, server).await
    }
}

/// Who a Matrix id is: the simulator names a live opponent from the chain,
/// never from anything they sent.
#[tauri::command]
pub async fn matrix_person(user_id: String) -> Result<Value, String> {
    if let Some(pid) = directory::player_id_of(&user_id) {
        directory::resolve_many(&[pid]).await;
    }
    let (name, pfp, pid) = person_of(&user_id);
    Ok(json!({ "user_id": user_id, "name": name, "pfp_attrs": pfp, "player_id": pid }))
}

/// Who a Matrix id is, from the on-chain directory: name and portrait.
pub fn person_of(user_id: &str) -> (String, Option<String>, Option<String>) {
    let pid = directory::player_id_of(user_id);
    let ident = pid.as_deref().and_then(directory::get);
    let name = ident.as_ref().map(|i| i.username.clone()).filter(|n| !n.trim().is_empty())
        .or_else(|| pid.clone()).unwrap_or_else(|| user_id.to_string());
    (name, ident.and_then(|i| i.pfp_attrs), pid)
}

#[tauri::command]
pub async fn matrix_sim_thread(guild_id: String, room_id: String, event_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    sim_thread_view(&guild_id, &session, &room_id, &event_id).await
}

/// Post a battle to a room, or a result into a challenge's thread.
///
/// Called from the simulator, which is an untrusted window (it loads codes
/// other people paste), so it hands over CODES and nothing else: the text
/// that reaches the room is written here from what the codes decode to.
///
/// Into a thread, only a personal best goes — the rule the player chose: a
/// best posts itself, no other run does. The check is made here against the
/// thread as it stands, not trusted from the window.
#[tauri::command]
pub async fn matrix_sim_post(
    guild_id: Option<String>,
    room_id: Option<String>,
    to_player: Option<String>,
    battle: String,
    result: Option<String>,
    thread: Option<String>,
) -> Result<Value, String> {
    let guild_id = match guild_id.filter(|g| !g.is_empty()) {
        Some(g) => g,
        None => primary_key().ok_or("no guild you belong to runs a comms server")?,
    };
    let session = session_for(&guild_id)?;
    let b = sim::decode_battle(&battle).ok_or("that is not a battle")?;
    let outcome = match result.as_deref() {
        Some(r) => Some(sim::decode_result(r).ok_or("that is not a result")?),
        None => None,
    };

    let mut to_user: Option<String> = None;
    let room_id = match (room_id.filter(|r| !r.is_empty()), to_player.as_deref().map(str::trim).filter(|p| !p.is_empty())) {
        (Some(r), _) => r,
        (None, Some(pid)) => {
            let their_id = directory::matrix_id_resolving(pid).await?;
            let room = client::open_dm(&guild_id, &session, &their_id).await?;
            client::note_dm_player(&guild_id, &room, pid);
            to_user = Some(their_id);
            room
        }
        (None, None) => return Err("post it where?".into()),
    };

    if let Some(root) = thread.as_deref() {
        let (r, o) = match (result.as_deref(), outcome.as_ref()) {
            (Some(r), Some(o)) => (r, o),
            _ => return Err("a thread takes a result".into()),
        };
        let view = sim_thread_view(&guild_id, &session, &room_id, root).await?;
        if view["frame"]["battle"].as_str() != Some(battle.as_str()) {
            return Err("that result is for a different battle".into());
        }
        let ladder: Vec<Value> = view["ladder"].as_array().cloned().unwrap_or_default();
        if !sim::is_personal_best(&ladder, &session.user_id, r) {
            return Ok(json!({ "posted": false, "room_id": room_id, "best": false }));
        }
        let (top, beat) = sim::would_top(&ladder, &session.user_id, r);
        let mut frame = json!({ "v": 1, "kind": "result", "battle": battle, "result": r, "top": top });
        if let Some(u) = beat.as_deref() {
            frame["beat"] = json!(u);
        }
        let body = sim::result_body(&battle, r, &b, o);
        let mentions: Vec<String> = beat.iter().cloned().collect();
        let event_id = client::send_sim(&session, &room_id, &body, frame, Some(root), &mentions).await?;
        return Ok(json!({ "posted": true, "event_id": event_id, "room_id": room_id, "top": top, "beat": beat, "best": true }));
    }

    let mut frame = json!({ "v": 1, "kind": "challenge", "battle": battle });
    if let Some(r) = result.as_deref() {
        frame["result"] = json!(r);
    }
    if let Some(u) = to_user.as_deref() {
        frame["to"] = json!([u]);
    }
    if sim::parse(&frame).is_none() {
        return Err("that result does not fit its battle".into());
    }
    let body = sim::challenge_body(&battle, &b, result.as_deref().zip(outcome.as_ref()));
    let mentions: Vec<String> = to_user.iter().cloned().collect();
    let event_id = client::send_sim(&session, &room_id, &body, frame, None, &mentions).await?;
    Ok(json!({ "posted": true, "event_id": event_id, "room_id": room_id, "guild_id": guild_id }))
}

/// A line of talk in a challenge's thread, from the simulator's panel.
#[tauri::command]
pub async fn matrix_sim_reply(guild_id: String, room_id: String, event_id: String, body: String, mentions: Option<Vec<Value>>, expected_actor: Option<String>, room_mentions_only: Option<bool>) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    send_thread_message(&session, room_id, event_id, body, "m.text", mentions, None, room_mentions_only.unwrap_or(false)).await
}

#[tauri::command]
pub async fn matrix_thread_reply(
    guild_id: String, room_id: String, event_id: String, body: String,
    mentions: Option<Vec<Value>>, reply_to: ReplyTarget, msgtype: Option<String>, expected_actor: Option<String>, room_mentions_only: Option<bool>,
) -> Result<Value, String> {
    if reply_to.event_id.trim().is_empty() || reply_to.sender.trim().is_empty() {
        return Err("the message being answered is missing".into());
    }
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    send_thread_message(&session, room_id, event_id, body, client::msgtype_or_text(msgtype.as_deref()), mentions, Some(reply_to), room_mentions_only.unwrap_or(false)).await
}

async fn send_thread_message(
    session: &store::Session, room_id: String, event_id: String, body: String,
    msgtype: &str, mentions: Option<Vec<Value>>, reply_to: Option<ReplyTarget>, room_mentions_only: bool,
) -> Result<Value, String> {
    let body = body.trim();
    if body.is_empty() {
        return Err("nothing to send".into());
    }
    if body.chars().count() > 2000 {
        return Err("that is too long for one message".into());
    }
    let id = client::send_in_thread(session, &room_id, &event_id, body, msgtype, &resolved_mentions(body, mentions, room_mentions_only), reply_to.as_ref().map(ReplyTarget::as_reply)).await?;
    Ok(json!({ "event_id": id }))
}

/// The rooms the simulator can post a battle to: the conversations this
/// player is in, machine rooms and unreadable ones left out.
#[tauri::command(async)]
pub fn matrix_sim_rooms() -> Result<Value, String> {
    let guild_id = primary_key().ok_or("no guild you belong to runs a comms server")?;
    let rooms: Vec<Value> = client::rooms_of(&guild_id)
        .into_iter()
        .filter(|r| r.joined && !r.system && !r.superseded && !r.encrypted)
        .map(|r| {
            // Everything the channel list reads to draw a room's mark and
            // sub-line, so the simulator's Post to… list draws it the same way.
            let tag = r.player_id.as_deref().and_then(directory::get).map(|i| i.tag).filter(|t| !t.is_empty());
            json!({
                "room_id": r.room_id, "name": r.name, "section": r.section, "icon": r.icon,
                "pfp_attrs": r.pfp_attrs, "player_id": r.player_id, "home_rank": r.home_rank,
                "default_pin": r.default_pin, "members": r.members, "tag": tag,
            })
        })
        .collect();
    Ok(json!({ "guild_id": guild_id, "rooms": rooms }))
}

/// Ask a room for help with a proof.
///
/// The anchor comes from the CHAIN, never from the caller: a proof is
/// verified against the chain's own `blockStart*`, so an offer carrying a
/// guessed anchor would have every solver grinding a string that can never
/// be accepted.
#[tauri::command]
pub async fn matrix_work_offer(
    guild_id: String,
    room_id: String,
    object_id: String,
    task: String,
    block_start: u64,
    difficulty: u64,
    target_id: Option<String>,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let task = task.to_uppercase();
    if !client_work_kind(&task) {
        return Err(format!("{} is not a kind of work the chain issues proofs for", task));
    }
    if block_start == 0 {
        return Err("that object has no cycle running, so there is nothing to prove yet".into());
    }
    if task == "RAID" && target_id.as_deref().unwrap_or("").is_empty() {
        return Err("a raid proof is anchored to its target planet".into());
    }
    let work = json!({
        "v": 1, "kind": "offer", "task": task, "object": object_id,
        "target": target_id, "block_start": block_start, "difficulty": difficulty,
    });
    let body = match target_id.as_deref() {
        Some(t) => format!("Work wanted: {} on {} against {} (anchor {})", task, object_id, t, block_start),
        None => format!("Work wanted: {} on {} (anchor {})", task, object_id, block_start),
    };
    let event_id = client::send_work(&session, &room_id, &body, work, None).await?;
    Ok(json!({ "ok": true, "event_id": event_id }))
}

fn client_work_kind(task: &str) -> bool {
    work::KINDS.contains(&task)
}

/// Silence a room, or let it speak again.
#[tauri::command]
pub async fn matrix_mute(
    app: tauri::AppHandle,
    guild_id: String,
    room_id: String,
    muted: bool,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    client::set_muted(&session, &room_id, muted).await?;
    client::note_muted(&guild_id, &room_id, muted);
    // The room list carries the flag, so push the new one rather than making
    // the window wait for a sync to tell it what it just did.
    let _ = crate::mcp::events::emit_matrix(&app, 
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    Ok(json!({ "ok": true, "muted": muted }))
}

/// The anchor the chain is currently running for this object, or 0.
///
/// Factored out of `matrix_work_params` because three different callers need
/// the same answer: making an offer, deciding whether one is still worth
/// grinding, and telling a reader that a card has gone dead.
async fn live_anchor(object_id: &str, task: &str) -> Result<u64, String> {
    use crate::mcp::types::TaskType;
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    match TaskType::parse(task) {
        // Since chain v0.21.0 the ore clock lives on the PLANET, not the
        // struct. Reading the struct's own field returns 0 forever, which
        // reads as "no cycle" rather than as a bug.
        Some(kind @ (TaskType::Mine | TaskType::Refine)) => {
            let v = client.entity("struct", object_id).await?;
            let planet_id = v
                .get("Struct")
                .and_then(|s| s.get("locationId"))
                .and_then(|l| l.as_str())
                .map(str::to_string)
                .ok_or("that struct has no location, so it has no ore clock")?;
            let p = client.entity("planet", &planet_id).await?;
            Ok(crate::mcp::loop_util::planet_ore_anchor(Some(&p), kind))
        }
        Some(TaskType::Build) => {
            let v = client.entity("struct", object_id).await?;
            Ok(v.get("structAttributes")
                .and_then(|a| a.get("blockStartBuild"))
                .and_then(num_of)
                .unwrap_or(0))
        }
        // A raid's anchor lives on the fleet's own work record, which this
        // path cannot read. Unknown, never "dead".
        _ => Ok(0),
    }
}

/// Is an offer still worth anything?
///
/// `live` is false only when the chain is certainly running a DIFFERENT
/// cycle. A read failure, or a kind whose anchor this path cannot see, comes
/// back unknown — a card must never be greyed out on a guess.
#[tauri::command]
pub async fn matrix_work_status(
    object_id: String,
    task: String,
    block_start: u64,
) -> Result<Value, String> {
    let task = task.to_uppercase();
    let live = match live_anchor(&object_id, &task).await {
        Ok(a) => a,
        Err(_) => return Ok(json!({ "known": false })),
    };
    if live == 0 {
        return Ok(json!({ "known": false }));
    }
    Ok(json!({ "known": true, "live": live == block_start, "current": live }))
}

/// Everything an offer needs, resolved from the chain rather than guessed.
///
/// The window knows an object id and nothing else. The anchor in particular
/// must come from the chain: it is what the proof is verified against, and an
/// offer carrying a guessed one would have every solver grinding a string
/// that can never be accepted.
#[tauri::command]
pub async fn matrix_work_params(object_id: String, task: String) -> Result<Value, String> {
    let task = task.to_uppercase();
    if !work::KINDS.contains(&task.as_str()) {
        return Err(format!("{} is not a kind of work the chain issues proofs for", task));
    }
    let difficulty = {
        let gs = crate::game_state::GAME_STATE
            .read()
            .map_err(|_| "game state unavailable")?;
        gs.get_difficulty_for_struct(&object_id, &task).unwrap_or(0)
    };

    let block_start = live_anchor(&object_id, &task).await?;
    if block_start == 0 {
        return Err(format!(
            "{} has no {} cycle running, so there is nothing to prove yet",
            object_id, task
        ));
    }
    Ok(json!({ "object": object_id, "task": task,
               "block_start": block_start, "difficulty": difficulty }))
}

/// The chain height this app last saw. Zero while it does not know, which
/// `verify_at` treats as "refuse", never as "anything goes".
fn current_block() -> u64 {
    crate::game_state::GAME_STATE
        .read()
        .map(|g| g.current_block_height)
        .unwrap_or(0)
}

fn num_of(v: &Value) -> Option<u64> {
    v.as_u64()
        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
        .or_else(|| v.as_f64().map(|f| f as u64))
}

/// Submit a proof somebody else found.
///
/// Verified here first, from fields THIS side rebuilds — a result arriving
/// over federation is a claim, and submitting an unchecked one costs a
/// transaction and its charge to discover it was nonsense.
#[tauri::command]
pub async fn matrix_work_submit(
    app: tauri::AppHandle,
    object_id: String,
    task: String,
    block_start: u64,
    difficulty: u64,
    nonce: String,
    target_id: Option<String>,
) -> Result<Value, String> {
    let Some(kind) = crate::mcp::types::TaskType::parse(&task) else {
        return Err(format!("{} is not a kind of work with a completion", task.to_uppercase()));
    };
    let task = kind.as_str().to_string();
    // `difficulty` from the window is the struct type's RANGE, as the offer
    // carried it. The bar is derived from it and the current block here —
    // handing the range straight to the check demanded thousands of leading
    // zeros and refused every real proof.
    let at_block = current_block();
    let Some(proof) = work::verify_at(
        &object_id, &task, block_start, target_id.as_deref(), &nonce, difficulty, at_block,
    ) else {
        return Err("that nonce does not solve this task".into());
    };

    let type_url = kind.completion_type_url();
    let payload = kind.completion_payload(&object_id, &proof, &nonce);

    // The chain rebuilds the hashed input from its OWN clock, so the proof is
    // valid only while that clock still reads what was solved against. This
    // guard re-tests at broadcast, which is the only moment that counts —
    // and a proof that came over chat has waited longer than a local one.
    let guard = match (kind.is_ore(), crate::mcp::types::StructId::parse(&object_id)) {
        (true, Ok(sid)) => {
            // Source-switched read (mcp/verify.rs): resolves the rig's planet
            // and owner from the Guild API by default, the LCD on failover.
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            match crate::mcp::verify::solved_anchor_live(&client, &sid, kind).await {
                Ok((_, Some(planet_id), _owner)) => Some(crate::mcp::tx_retry::FreshAnchor {
                    planet_id,
                    task_type: kind,
                    solved_anchor: crate::mcp::types::Block::new(block_start),
                }),
                _ => None,
            }
        }
        _ => None,
    };

    // Index 0 is the primary's key: this is the owner submitting their own
    // work, whoever ground it.
    let res = crate::mcp::tx_retry::sign_with_retry_guarded(
        &app, 0, type_url, payload, "comms shared proof", guard,
    )
    .await?;
    Ok(json!({ "ok": true, "result": res }))
}

/// Take on somebody else's task.
///
/// Starts a local grind against the offer's own parameters and registers it
/// so that, on completion, the nonce is REPORTED rather than submitted — the
/// completion tx names its signer as `creator`, and only the owner's is
/// accepted.
#[tauri::command]
pub async fn matrix_work_accept(
    app: tauri::AppHandle,
    guild_id: String,
    room_id: String,
    offer_event: String,
    object_id: String,
    task: String,
    block_start: u64,
    difficulty: u64,
    target_id: Option<String>,
) -> Result<Value, String> {
    let task = task.to_uppercase();
    if !work::KINDS.contains(&task.as_str()) {
        return Err(format!("{} is not a kind of work the chain issues proofs for", task));
    }
    if block_start == 0 {
        return Err("that offer names no cycle to prove against".into());
    }
    if refs::parse_id(&object_id).is_none() {
        return Err(format!("{} is not an object id", object_id));
    }
    if task == "RAID" && target_id.as_deref().unwrap_or("").is_empty() {
        return Err("a raid proof is anchored to its target planet".into());
    }
    // Already grinding this one. Starting a second would spend a worker on a
    // nonce somebody here is about to find anyway.
    if crate::hasher::borrowed_hash(&object_id).is_some() {
        return Ok(json!({ "ok": true, "already": true }));
    }

    // An offer whose cycle has turned over is already worthless: the nonce
    // would be ground against an anchor the chain no longer holds. Checked
    // BEFORE a worker is spent rather than discovered an hour later — and
    // only refused when the chain certainly disagrees, never on a read
    // failure, which would make a working feature look broken offline.
    if let Ok(live) = live_anchor(&object_id, &task).await {
        if live != 0 && live != block_start {
            return Err(format!(
                "that offer is stale — {} is now on cycle {}, not {}",
                object_id, live, block_start
            ));
        }
    }

    let prefix = work::prefix(&object_id, &task, block_start, target_id.as_deref());
    let now_ms = crate::hasher::types::now_millis();
    let nonce_start = (std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos()
        % 10_000_000_000) as u64;

    let params = crate::hasher::types::TaskParams {
        object_id: object_id.clone(),
        target_id: target_id.clone(),
        object_type: Some(if task == "RAID" { "fleet" } else { "struct" }.to_string()),
        task_type: Some(task.clone()),
        identity: None,
        prefix,
        postfix: String::new(),
        nonce_start,
        nonce_current: nonce_start,
        iterations: 0,
        iterations_since_last_start: 0,
        difficulty_start: None,
        difficulty_target: difficulty,
        block_start,
        block_checkpoint: block_start,
        block_checkpoint_time: now_ms,
        block_current_estimated: Some(block_start),
        result_exists: false,
        result_message: None,
        result_nonce: None,
        result_hash: None,
        result_difficulty: 0,
        estimated_hashrate: 300.0,
        estimated_block_start_offset: 0,
        rules_height: None,
        status: "starting".to_string(),
    };

    crate::hasher::register_borrowed_hash(
        object_id.clone(),
        crate::hasher::BorrowedWork {
            guild_id: guild_id.clone(),
            room_id: room_id.clone(),
            offer_event,
            task: task.clone(),
            target: target_id,
            block_start,
            difficulty,
        },
    );
    use tauri::Manager;
    let registry = app
        .state::<std::sync::Arc<crate::hasher::types::TaskRegistry>>()
        .inner()
        .clone();
    if let Err(e) = crate::hasher::start_hash_task_core(params, app.clone(), &registry) {
        // Never leave a registration behind for a task that is not running:
        // the next completion for this object would report a proof nobody
        // here ground.
        crate::hasher::forget_borrowed_hash(&object_id);
        return Err(e);
    }
    Ok(json!({ "ok": true, "object": object_id, "task": task }))
}

/// Check a nonce somebody sent back.
///
/// Never trust the result's own account of what it solved. Everything except
/// the number is rebuilt from what the OFFER said, and the hash is recomputed
/// here — a forged result otherwise costs the owner a failed transaction and
/// its charge.
#[tauri::command]
pub async fn matrix_work_verify(
    object_id: String,
    task: String,
    block_start: u64,
    difficulty: u64,
    nonce: String,
    target_id: Option<String>,
) -> Result<Value, String> {
    let proof = work::verify_at(
        &object_id,
        &task.to_uppercase(),
        block_start,
        target_id.as_deref(),
        &nonce,
        difficulty,
        current_block(),
    );
    Ok(match proof {
        Some(hash) => json!({ "ok": true, "proof": hash }),
        None => json!({ "ok": false }),
    })
}

fn reviewed_actor_session(guild_id: &str, expected_actor: Option<&str>) -> Result<store::Session, String> {
    let session = session_for(guild_id)?;
    if expected_actor.is_some_and(|actor| actor != session.user_id) {
        return Err("Comms account changed. Review the action again.".into());
    }
    Ok(session)
}

/// Rewrite a message that has already been sent.
#[tauri::command]
pub async fn matrix_edit(
    guild_id: String,
    room_id: String,
    event_id: String,
    body: String,
    msgtype: Option<String>,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let kind = client::msgtype_or_text(msgtype.as_deref());
    let id = client::edit(&session, &room_id, &event_id, &body, kind).await?;
    Ok(json!({ "ok": true, "event_id": id }))
}

/// Take a message back.
#[tauri::command]
pub async fn matrix_redact(
    guild_id: String,
    room_id: String,
    event_id: String,
    reason: Option<String>,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    client::redact_with_reason(&session, &room_id, &event_id, reason.as_deref()).await?;
    Ok(json!({ "ok": true }))
}

/// Ids worth offering while someone is typing one.
///
/// Players talk in ids — "raid 2-15361", "5-2184 is stuck" — and typing one
/// from memory is how you end up referring to somebody else's planet. These
/// are the player's OWN objects, which is what they say most often; the
/// window adds whatever the room itself has already mentioned, which is the
/// other half of the answer and does not need Rust to know it.
#[tauri::command(async)]
pub fn matrix_id_suggestions() -> Result<Value, String> {
    let gs = crate::game_state::GAME_STATE
        .read()
        .map_err(|_| "game state unavailable")?;
    let mut out: Vec<Value> = Vec::new();
    let mut add = |id: &Option<String>, what: &str| {
        if let Some(id) = id.as_ref().filter(|i| !i.trim().is_empty()) {
            out.push(json!({ "id": id, "label": what }));
        }
    };
    add(&gs.player_id, "you");
    add(&gs.planet_id, "your planet");
    add(&gs.fleet_id, "your fleet");
    add(&gs.guild_id, "your guild");
    Ok(json!({ "ids": out }))
}

/// React to a message, or take the reaction back.
#[tauri::command]
pub async fn matrix_react(
    guild_id: String,
    room_id: String,
    event_id: String,
    key: String,
    on: bool,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    client::react(&session, &room_id, &event_id, &key, on).await?;
    if key == crate::mcp::guild_command::CONTRIBUTING || key == crate::mcp::guild_command::CANT {
        crate::mcp::needs_you::nudge();
    }
    // Sync confirms it a round trip away; the window needs an answer now.
    Ok(json!({ "ok": true, "reactions": client::reactions_of(&session, &room_id, &event_id) }))
}

/// The messages a room has pinned.
#[tauri::command]
pub async fn matrix_pinned(guild_id: String, room_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let messages = client::pinned(&session, &room_id).await?;
    Ok(json!({ "room_id": room_id, "messages": messages }))
}

/// Pin or unpin one message.
///
/// Whether this account may is the homeserver's call — see `client::set_pinned`
/// for why that is not decided here.
#[tauri::command]
pub async fn matrix_pin(
    guild_id: String,
    room_id: String,
    event_id: String,
    pin: bool,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let pinned = client::set_pinned(&session, &room_id, &event_id, pin).await?;
    Ok(json!({ "ok": true, "pinned": pinned }))
}

/// Find something that was said.
///
/// `room_id` narrows it to one conversation; omitted, it looks everywhere the
/// account is joined. The homeserver does the searching — see `client::search`
/// for why that is not optional.
#[tauri::command]
pub async fn matrix_search(
    guild_id: String,
    query: String,
    room_id: Option<String>,
    next_batch: Option<String>,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let page = client::search_page(&session, &query, room_id.as_deref(), 50, next_batch.as_deref()).await?;
    if let Some(actor) = expected_actor.as_deref() {
        reviewed_actor_session(&guild_id, Some(actor))?;
    }
    Ok(json!({ "actor": session.user_id, "hits": page.hits, "next_batch": page.next_batch, "query": query.trim() }))
}

/// Read one thread page without replacing the room timeline.
#[tauri::command]
pub async fn matrix_thread_page(
    guild_id: String, room_id: String, event_id: String, from: Option<String>, expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let page = client::thread_page(&guild_id, &session, &room_id, &event_id, from.as_deref()).await?;
    reviewed_actor_session(&guild_id, Some(&session.user_id))?;
    Ok(page)
}

#[tauri::command]
pub async fn matrix_room_threads(guild_id: String, room_id: String, participated: bool, from: Option<String>, expected_actor: String) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, Some(&expected_actor))?;
    let page = client::room_threads(&guild_id, &session, &room_id, participated, from).await?;
    reviewed_actor_session(&guild_id, Some(&expected_actor))?;
    Ok(page)
}

/// Read the surrounding conversation for one historical search result.
#[tauri::command]
pub async fn matrix_message_context(guild_id: String, room_id: String, event_id: String,
    direction: Option<String>, cursor: Option<String>, expected_actor: Option<String>) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    let page = match (direction, cursor) {
        (None, None) => client::message_context(&session, &room_id, &event_id).await,
        (Some(dir), Some(token)) if expected_actor.is_some() =>
            client::context_page(&session, &room_id, &event_id, &dir, &token).await,
        _ => Err("Reopen the message to read its surrounding conversation.".into()),
    }?;
    reviewed_actor_session(&guild_id, Some(&session.user_id))?;
    Ok(page)
}

/// What has been said about one game object, anywhere the player can read.
///
/// The spectator's version of chat. A raid window is where you are already
/// looking at a planet; "has anyone mentioned this" is the question that
/// belongs there, and it is a search the homeserver already knows how to
/// answer — no new room, no new protocol, no invented state.
///
/// Read-only on purpose. Sending from here would need a room to send TO, and
/// guessing which one is worse than handing the player to Comms with the id
/// already in the box, which `matrix_share` does.
#[tauri::command]
pub async fn matrix_object_chatter(
    guild_id: Option<String>,
    object_id: String,
    limit: Option<u32>,
) -> Result<Value, String> {
    let guild = guild_id.or_else(primary_key).unwrap_or_default();
    // Not signed in, or no homeserver: silence, not an error. A raid window
    // must open and work whether or not Comms is connected.
    let Ok(session) = session_for(&guild) else {
        return Ok(json!({ "connected": false, "hits": [], "guild_id": guild }));
    };
    if refs::parse_id(&object_id).is_none() {
        return Err(format!("{} is not an object id", object_id));
    }
    let hits = client::search(&session, &object_id, None, limit.unwrap_or(12).min(50)).await?;
    // The guild is ANSWERED, not just accepted. A caller that passed None got
    // the selected guild, and a window that wants to reply into what it just
    // read must send to the same guild it was read from — inferring it a
    // second time on the JS side is how the two drift apart.
    Ok(json!({ "connected": true, "hits": hits, "guild_id": guild }))
}

/// The line this player would publish about themselves, or None.
///
/// Derived from state that is already on a public chain — but see
/// `comms_status_enabled`: discoverable and broadcast are different things,
/// and which one applies is the player's call, not this function's.
///
/// Deliberately COARSE. "Fleet away" is already a tactical disclosure; a
/// target id would be a gift to whoever is reading.
pub fn status_line() -> Option<String> {
    let gs = crate::game_state::GAME_STATE.read().ok()?;
    let fleet = gs.fleet_status.as_deref().unwrap_or("");
    Some(match fleet {
        "away" => "Fleet away".to_string(),
        "onStation" => "On station".to_string(),
        _ => "Playing".to_string(),
    })
}

/// Publish, or stop publishing, a line about what this player is doing.
///
/// Turning it OFF clears the message rather than leaving the last one
/// standing: a status that stops updating is worse than none, because it
/// keeps asserting something that has stopped being true.
async fn push_status(guild_id: &str) {
    let Ok(session) = session_for(guild_id) else { return };
    let on = crate::mcp::config::McpConfig::load().comms_status_enabled;
    let msg = if on { status_line() } else { Some(String::new()) };
    if let Err(e) = client::publish_status(&session, "online", msg.as_deref()).await {
        eprintln!("[Comms] could not publish status: {}", e);
    }
}

/// Turn the status line on or off.
#[tauri::command]
pub async fn matrix_status_sharing(
    guild_id: Option<String>,
    enabled: bool,
) -> Result<Value, String> {
    let mut cfg = crate::mcp::config::McpConfig::load();
    cfg.comms_status_enabled = enabled;
    cfg.save().map_err(|e| e.to_string())?;
    let guild = guild_id.or_else(primary_key).unwrap_or_default();
    // Immediately, in both directions: switching it off must clear what is
    // already published, not merely stop refreshing it.
    push_status(&guild).await;
    Ok(json!({ "enabled": enabled, "status": if enabled { status_line() } else { None } }))
}

/// Who is online, keyed by player id.
///
/// For every window in the app, not only Comms: Team Ops lists players, the
/// raid views list players, and "are they actually here" is the same question
/// in all of them.
#[tauri::command(async)]
pub fn matrix_presence(guild_id: Option<String>) -> Result<Value, String> {
    let guild = guild_id.or_else(primary_key).unwrap_or_default();
    // What we ourselves are publishing, so the window can say so plainly
    // rather than the player having to ask another client.
    let sharing = crate::mcp::config::McpConfig::load().comms_status_enabled;
    Ok(json!({
        "sharing": sharing,
        "status": if sharing { status_line() } else { None },
        // False means the homeserver has never mentioned anyone's presence —
        // most likely it has presence turned off, which many do. Surfaces
        // must then show NOTHING rather than a wall of grey dots implying an
        // empty guild.
        "known": client::presence_known(&guild),
        "presence": client::presence_by_player(&guild),
    }))
}

/// Pin a room above every section of the list, or take it back out.
///
/// The guild's own channels are pinned for everyone by default; a player
/// may unpin those, and pin anything else, by the same rule. Per identity.
#[tauri::command]
pub async fn matrix_room_pin(
    app: tauri::AppHandle,
    guild_id: String,
    room_id: String,
    pinned: bool,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    client::set_room_pin(&guild_id, &session, &room_id, pinned)?;
    let _ = crate::mcp::events::emit_matrix(
        &app,
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    Ok(json!({ "ok": true, "room_id": room_id, "pinned": pinned }))
}

/// Move a pinned room one place up or down the Pinned group. Any pinned
/// room moves — a default as readily as the player's own.
#[tauri::command]
pub async fn matrix_room_pin_move(
    app: tauri::AppHandle,
    guild_id: String,
    room_id: String,
    up: bool,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let moved = client::move_room_pin(&guild_id, &session, &room_id, up)?;
    if moved {
        let _ = crate::mcp::events::emit_matrix(
            &app,
            "matrix::rooms",
            json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
        );
    }
    Ok(json!({ "ok": true, "room_id": room_id, "moved": moved }))
}

/// Is anything waiting in Comms?
///
/// For surfaces outside the Comms window — the door into it, most obviously.
/// The window pushes `matrix::unread` as it changes; this is the cold read
/// for anything that renders before the first sync of a session lands.
#[tauri::command(async)]
pub fn matrix_unread() -> Result<Value, String> {
    let (count, mention) = client::unread_totals();
    Ok(json!({ "count": count, "mention": mention }))
}

/// The room that belongs to a planet or a fleet.
///
/// A raid rail is a conversation ABOUT an object, and until now it faked one by
/// searching every room for the object's id — which meant a message that did
/// not name the planet was invisible in the very panel that sent it. A real
/// room removes the fake: the message simply belongs.
///
/// Three answers, and the caller must handle all of them:
///
/// * `room_id` set — the room exists, read and write it.
/// * `room_id` null and `can_create` true — it is OUR object, so we may make
///   it. Deliberately not created on sight: a room per planet anybody merely
///   LOOKED at would litter the directory. Create on the first message.
/// * `room_id` null and `can_create` false — another guild's object and they
///   have not made its room. Not an error; the rail falls back to search.
#[tauri::command]
pub async fn matrix_object_room(
    guild_id: Option<String>,
    object_id: String,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let guild = guild_id.or_else(primary_key).unwrap_or_default();
    let session = match reviewed_actor_session(&guild, expected_actor.as_deref()) {
        Ok(session) => session,
        Err(_) if expected_actor.is_none() => return Ok(json!({ "connected": false })),
        Err(error) => return Err(error),
    };
    // Only planets and fleets get a room at all.
    if rooms::alias_localpart(&object_id).is_none() {
        return Ok(json!({ "connected": true, "alias": null, "room_id": null,
                          "can_create": false, "joined": false, "guild_id": guild }));
    }
    /* Where this object's room lives: on its OWNER's guild homeserver, made
     * by that guild's API. Nothing is created from here — a homeserver on the
     * chat standard refuses a player's createRoom with a public preset or an
     * alias — so this lookup only says whether the room exists yet and
     * whether asking the owner guild to make it is possible at all.
     * `can_create` means "ensure would work", which needs the owner's guild
     * to publish an API and a homeserver. Most of the galaxy does not, and
     * then there is no room. */
    let Some(host) = rooms::owner_guild(&object_id).await else {
        return Ok(json!({ "connected": true, "alias": null, "room_id": null,
                          "can_create": false, "joined": false, "guild_id": guild }));
    };
    let Some(alias) = rooms::alias_on(&object_id, &host.server) else {
        return Ok(json!({ "connected": true, "alias": null, "room_id": null,
                          "can_create": false, "joined": false, "guild_id": guild }));
    };
    let room_id = client::room_id_for_alias(&session, &alias).await?;
    // Membership is the difference between a room we can READ and one we can
    // only see exists. Deliberately not joined here: a raid window opens on
    // every planet the player merely looks at, and auto-joining each one would
    // fill their channel list with rooms they never spoke in. Joining happens
    // when they say something — see `matrix_object_room_create`.
    let joined = room_id.as_deref().is_some_and(|id| {
        client::rooms_of(&guild).iter().any(|r| r.room_id == id && r.joined)
    });
    Ok(json!({
        "connected": true, "alias": alias, "can_create": room_id.is_none(),
        "room_id": room_id, "joined": joined, "guild_id": guild,
        "server_name": host.server,
    }))
}

#[derive(serde::Deserialize)]
pub struct ObjectRoomReview {
    actor: String,
    alias: String,
    room_id: Option<String>,
}

impl ObjectRoomReview {
    fn check(&self, alias: &str, room_id: Option<&str>) -> Result<(), String> {
        if self.alias != alias || self.room_id.as_deref() != room_id {
            return Err("Object conversation changed. Check the room before joining.".into());
        }
        Ok(())
    }
}

/// Join the room for an object — asking the owner guild's API to make it
/// first when the alias does not resolve.
///
/// Separate from the lookup because this is a WRITE (a join, and possibly the
/// room's creation) that should happen on a deliberate act — the first
/// message — rather than on opening a window. The ensure call is signed with
/// the player's chain key and works on any guild's API; a 409 is followed to
/// the guild it names, once. See `rooms::ensure`.
#[tauri::command]
pub async fn matrix_object_room_create(
    app: tauri::AppHandle,
    guild_id: Option<String>,
    object_id: String,
    review: Option<ObjectRoomReview>,
) -> Result<Value, String> {
    let guild = guild_id.or_else(primary_key).unwrap_or_default();
    let actor = review.as_ref().map(|r| r.actor.as_str());
    let session = reviewed_actor_session(&guild, actor)?;
    let host = rooms::owner_guild_or_why(&object_id).await?;
    let alias = rooms::alias_on(&object_id, &host.server)
        .ok_or_else(|| format!("{object_id} does not get a room"))?;
    // Only when the alias does not resolve: after the first ensure the room
    // exists, and from then on this is pure Matrix.
    let existing = client::room_id_for_alias(&session, &alias).await?;
    if let Some(review) = &review {
        review.check(&alias, existing.as_deref())?;
    }
    let session = reviewed_actor_session(&guild, Some(&session.user_id))?;
    if let Some(existing) = existing {
        client::join_via(&session, &existing, &host.server).await?;
        return Ok(json!({ "room_id": existing, "created": false, "joined": true,
                          "server_name": host.server }));
    }
    let made = rooms::ensure(&app, &guild, &object_id, &host).await?;
    // Through the hosting server by name: our homeserver has never heard of
    // a room that was made a moment ago on somebody else's.
    let session = reviewed_actor_session(&guild, Some(&session.user_id))?;
    client::join_via(&session, &made.room_id, &made.server).await?;
    Ok(json!({ "room_id": made.room_id, "created": made.created, "joined": true,
               "server_name": made.server }))
}

/// Open a Comms window that speaks AS one of our own roster players.
///
/// Every player on the Armada roster is a real player on chain with its own
/// authority to talk: the Matrix localpart IS the player id, so `1-271`
/// already has an identity on the guild's homeserver waiting to be used. This
/// signs it in beside the primary and gives it its own window, so two accounts
/// can hold two conversations at once.
///
/// Refuses anyone we do not hold a key for. `find` accepts a player id, an
/// address or an HD index, but only OUR roster is searched — this cannot be
/// pointed at another player.
#[tauri::command]
pub async fn matrix_open_as(
    app: tauri::AppHandle,
    player_id: String,
) -> Result<Value, String> {
    let pid = player_id.trim().to_string();
    let vp = crate::mcp::virtual_players::VirtualPlayerStore::load();
    let known = vp
        .find(&pid)
        .ok_or_else(|| format!("{pid} is not one of your players"))?;
    // Answer with the player id even if the caller passed an index or address,
    // so the window label and the session key cannot disagree.
    let pid = known
        .player_id
        .clone()
        .ok_or_else(|| format!("{pid} has no on-chain player id yet"))?;

    open_chat_window_as(app, Some(&pid))?;
    Ok(json!({ "player_id": pid, "window": chat_window_label(Some(&pid)) }))
}

/// Summarise the object ids a message mentioned.
///
/// Players talk in ids — "raid 2-15361", "5-2184 is stuck", "ask 1-61". The
/// window sends the ids it found; this answers with a card for each one it can
/// resolve, in the same shape Team Ops and the dashboard use. Unknown or
/// uninteresting ids simply come back absent and stay plain text.
#[tauri::command]
pub async fn matrix_refs(ids: Vec<String>) -> Result<Value, String> {
    // Bounded per call: a pasted log could otherwise name hundreds of objects
    // and turn one message into a burst of chain reads.
    const MAX: usize = 8;
    directory::ensure_fresh().await;
    // Player ids among the request resolve directly; owners named INSIDE a
    // card (a planet's owner, a struct's) come through the same cache.
    let players: Vec<String> = ids
        .iter()
        .filter(|id| refs::parse_id(id).map(|(k, _)| k) == Some(1))
        .cloned()
        .collect();
    directory::resolve_many(&players).await;

    // Together, not in turn: a miss is a whole chain read, and eight of them
    // end to end held a batch for nine seconds before the one id the chain
    // DID know could answer.
    let mut seen = std::collections::HashSet::new();
    let wanted: Vec<String> = ids
        .into_iter()
        .take(MAX * 4)
        .filter(|id| seen.insert(id.clone()))
        .take(MAX)
        .collect();
    let found = futures_util::future::join_all(wanted.iter().map(|id| refs::resolve(id))).await;
    let out: Vec<Value> = found.into_iter().flatten().collect();
    Ok(json!({ "refs": out }))
}

/// Open a link found in a chat message, in the SYSTEM browser.
///
/// Deliberately not the app's existing `updater::open_url`: that one opens
/// whatever it is handed, and this one is fed by federated strangers. Only
/// http and https pass — `javascript:`, `file:`, `tauri:` and every custom
/// scheme a host might have registered are refused here rather than trusted to
/// the OS. Opening externally is also the point: nothing in a chat message can
/// navigate the app itself.
#[tauri::command]
pub async fn matrix_open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let safe = openable(&url)?;
    app.opener()
        .open_url(safe, None::<&str>)
        .map_err(|e| e.to_string())
}

/// The decision half of `matrix_open_url`, split out so it can be tested.
///
/// A security control with no test is one that gets simplified away later by
/// somebody who cannot see what it was for — and this one is fed by federated
/// strangers.
fn openable(url: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(url.trim())
        .map_err(|_| format!("not a link: {}", url))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(format!("refusing to open a {} link", parsed.scheme()));
    }
    Ok(parsed.to_string())
}

/// Tell the homeserver how far you have read.
///
/// Without this, every other Matrix client the player uses still shows the
/// room as unread — and the desktop window's own notion of "read" would be
/// private to this machine.
#[tauri::command]
pub async fn matrix_mark_read(
    guild_id: String,
    room_id: String,
    event_id: String,
    expected_actor: Option<String>,
) -> Result<Value, String> {
    let session = reviewed_actor_session(&guild_id, expected_actor.as_deref())?;
    // A local echo has no server event id; marking one would be a 400.
    if !event_id.starts_with('$') {
        return Ok(json!({ "ok": false }));
    }
    client::mark_read(&session, &room_id, &event_id).await?;
    Ok(json!({ "ok": true }))
}

/// Rent capacity from a provider, straight from the card that advertised it.
///
/// The whole cost — `rate × capacity × duration` — is debited AT OPEN in the
/// provider's own denom, not metered per block and not necessarily in Alpha.
/// So this reports the quote it is about to commit to, and the window shows it
/// before the player confirms: an agreement is a purchase, and a purchase made
/// by accident from a chat message would be indefensible.
#[tauri::command]
pub async fn matrix_agreement_open(
    app: tauri::AppHandle,
    provider_id: String,
    capacity: u64,
    duration: u64,
) -> Result<Value, String> {
    agreement_open_for(app, provider_id, capacity, duration, None).await
}

/// R3: the same, for `owner` (a player or guild whose vault pays; absent =
/// the signing player). The caller checks the signer may spend for it.
pub async fn agreement_open_for(
    app: tauri::AppHandle,
    provider_id: String,
    capacity: u64,
    duration: u64,
    owner: Option<String>,
) -> Result<Value, String> {
    let provider_id = provider_id.trim().to_string();
    if refs::parse_id(&provider_id).map(|(k, _)| k) != Some(10) {
        return Err(format!("{} is not a provider", provider_id));
    }
    if capacity == 0 || duration == 0 {
        return Err("capacity and duration are both required".into());
    }

    // Re-read the provider rather than trusting numbers that came back from
    // the window: the card may be minutes old and the bounds are the chain's.
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let v = client
        .entity("provider", &provider_id)
        .await
        .map_err(|e| format!("provider {}: {}", provider_id, e))?;
    let p = v.get("Provider").cloned().unwrap_or(Value::Null);
    let n = |k: &str| -> u64 {
        p.get(k)
            .and_then(|x| x.as_str())
            .and_then(|s| s.parse().ok())
            .unwrap_or(0)
    };
    let (cmin, cmax) = (n("capacityMinimum"), n("capacityMaximum"));
    let (dmin, dmax) = (n("durationMinimum"), n("durationMaximum"));
    if cmax > 0 && (capacity < cmin || capacity > cmax) {
        return Err(format!("capacity must be between {} and {}", cmin, cmax));
    }
    if dmax > 0 && (duration < dmin || duration > dmax) {
        return Err(format!("duration must be between {} and {} blocks", dmin, dmax));
    }

    let creator = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.wallet_address.clone())
        .ok_or("not signed in to the game")?;

    let payload = json!({
        "creator": creator,
        "providerId": provider_id,
        "capacity": capacity.to_string(),
        "duration": duration.to_string(),
    });
    let mut payload = payload;
    if let Some(o) = owner.as_deref().map(str::trim).filter(|o| !o.is_empty()) {
        payload["ownerId"] = json!(o);
    }
    // Index 0 is the primary — the player themselves, not a virtual worker.
    let res = crate::mcp::tx_retry::sign_with_retry(
        &app,
        0,
        "/structs.structs.MsgAgreementOpen",
        payload,
        &format!("comms agreement {}", provider_id),
    )
    .await?;

    Ok(json!({
        "ok": true,
        "provider_id": provider_id,
        "tx": res.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("(pending)"),
    }))
}

/// The bytes of an image someone posted. Cached per (mxc, size) — a room
/// scrolled up and down would otherwise re-download every picture in it.
#[tauri::command]
pub async fn matrix_media(
    guild_id: String,
    mxc: String,
    size: Option<u32>,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    let size = size.unwrap_or(320);
    let key = format!("{}@{}", mxc, size);
    if let Some(hit) = MEDIA_CACHE.read().ok().and_then(|c| c.get(&key).cloned()) {
        return Ok(hit);
    }
    let (data_url, mime) = client::media_data_url(&session, &mxc, size).await?;
    let out = json!({ "data_url": data_url, "mime": mime });
    if let Ok(mut c) = MEDIA_CACHE.write() {
        // A handful of pictures, not a session's worth: these are base64 and
        // each is measured in tens of KB.
        if c.len() > 24 {
            c.clear();
        }
        c.insert(key, out.clone());
    }
    Ok(out)
}

static MEDIA_CACHE: std::sync::LazyLock<RwLock<std::collections::HashMap<String, Value>>> =
    std::sync::LazyLock::new(|| RwLock::new(std::collections::HashMap::new()));

/// Who is in this room.
#[tauri::command]
pub async fn matrix_members(guild_id: String, room_id: String) -> Result<Value, String> {
    Ok(json!({ "members": crew_members(&guild_id, &room_id).await? }))
}

/// Banned members remain discoverable for moderation review.
#[tauri::command]
pub async fn matrix_banned_members(guild_id: String, room_id: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    Ok(json!({ "members": client::banned_members(&session, &room_id).await? }))
}

async fn room_roles_snapshot(session: &store::Session, room_id: &str) -> Result<Value, String> {
    let state = client::room_state_all(session, room_id).await?;
    let events = state.as_array().ok_or("Room authority response is unavailable")?;
    let find = |kind: &str| events.iter().find(|e| e.get("type").and_then(Value::as_str) == Some(kind) && e.get("state_key").and_then(Value::as_str) == Some(""));
    let create = find("m.room.create").ok_or("Room creation state is unavailable")?;
    let levels = match find("m.room.power_levels") {
        Some(event) => event.get("content").filter(|c| c.is_object()).cloned().ok_or("Room power levels are malformed")?,
        None => Value::Null,
    };
    let membership = events.iter().find(|e| e["type"] == "m.room.member" && e["state_key"].as_str() == Some(&session.user_id))
        .and_then(|e| e["content"]["membership"].as_str());
    Ok(json!({ "levels": levels, "create": create, "actor": session.user_id, "actor_membership": membership, "room_id": room_id }))
}

fn changed_room_role(levels: &Value, create: &Value, user: &str, level: Option<i64>) -> Result<Value, String> {
    if !user.starts_with('@') || !user.contains(':') || user.chars().any(char::is_whitespace) { return Err("Use an exact Matrix member ID (@user:server)".into()); }
    if level.is_some_and(|n| !(-9007199254740991..=9007199254740991).contains(&n)) { return Err("Power level must be a safe integer".into()); }
    let content = create.get("content").ok_or("Room creation state is unavailable")?;
    let modern = content.get("room_version").and_then(Value::as_str).unwrap_or("1").parse::<u64>().is_ok_and(|v| v >= 12);
    let creator = if modern { create.get("sender") } else { content.get("creator").or_else(|| create.get("sender")) }.and_then(Value::as_str);
    if modern && (creator == Some(user) || content.get("additional_creators").and_then(Value::as_array).is_some_and(|ids| ids.iter().any(|id| id.as_str() == Some(user)))) {
        return Err("Creator authority cannot be changed in this room version".into());
    }
    let mut next = if levels.is_null() { json!({}) } else { levels.clone() };
    let object = next.as_object_mut().ok_or("Room power levels are malformed")?;
    let users = object.entry("users").or_insert_with(|| json!({})).as_object_mut().ok_or("Room user levels are malformed")?;
    if levels.is_null() && !modern {
        let owner = creator.ok_or("Room creator is unavailable")?;
        users.insert(owner.to_owned(), json!(100));
    }
    if let Some(value) = level { users.insert(user.to_owned(), json!(value)); } else { users.remove(user); }
    Ok(next)
}

#[tauri::command]
pub async fn matrix_room_roles(guild_id: String, room_id: String) -> Result<Value, String> {
    room_roles_snapshot(&session_for(&guild_id)?, &room_id).await
}

#[tauri::command]
pub async fn matrix_room_role_set(guild_id: String, room_id: String, user_id: String, level: Option<i64>, expected_levels: Value, expected_actor: String) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    if session.user_id != expected_actor { return Err("Account changed. Read room roles again before applying.".into()); }
    let snapshot = room_roles_snapshot(&session, &room_id).await?;
    if snapshot["levels"] != expected_levels { return Err("Room roles changed. Refresh and review your change again.".into()); }
    let content = changed_room_role(&snapshot["levels"], &snapshot["create"], &user_id, level)?;
    let event_id = client::send_state(&session, &room_id, "m.room.power_levels", "", content).await?;
    Ok(json!({ "ok": true, "event_id": event_id, "user_id": user_id, "room_id": room_id }))
}

/// Explicit member action from Comms; the homeserver owns authorization.
#[tauri::command]
pub async fn matrix_membership(
    guild_id: String,
    room_id: String,
    user_id: String,
    action: String,
    reason: Option<String>,
    expected_actor: Option<String>,
    manual_target: Option<bool>,
) -> Result<Value, String> {
    if !user_id.starts_with('@') || !user_id.contains(':') || user_id.chars().any(char::is_whitespace) {
        return Err("Use an exact Matrix member ID (@user:server)".into());
    }
    let session = session_for(&guild_id)?;
    if let Some(actor) = expected_actor {
        if session.user_id != actor {
            return Err("Comms account changed. Refresh members.".into());
        }
        // A manually entered ID has no observed membership to recheck.
        let expected = match (action.as_str(), manual_target) {
            (_, Some(true)) => None,
            ("kick" | "ban", _) => Some("join"),
            ("unban", _) => Some("ban"),
            _ => None,
        };
        if let Some(expected) = expected {
            let member = client::get_state(&session, &room_id, "m.room.member", &user_id).await?;
            if member["membership"].as_str() != Some(expected) {
                return Err("Membership changed. Refresh the member list and review again.".into());
            }
        }
    }
    client::membership(&session, &room_id, &action, &user_id, reason.as_deref()).await?;
    Ok(json!({ "ok": true, "room_id": room_id, "user_id": user_id, "action": action }))
}

/// Somewhere a proof result can be posted so that whoever CAN submit it will
/// see it.
///
/// This is the whole point of sharing over Comms rather than over permissions:
/// computing a proof needs no rights at all, so a helper with no grant is
/// still useful — they compute and post the number, and the account that holds
/// the authority signs it. A grant only becomes necessary when the helper
/// wants to submit for themselves.
///
/// Resolution, in order: the crew's own room when it has one; otherwise a DM
/// with the person it is about. `None` means there is nowhere to send, and a
/// proof with nowhere to go is not worth the GPU.
/// The one room every work frame is posted to and read from.
pub const DEFAULT_WORK_BUS: &str = "#bus:matrix.beta.playstructs.com";

/// `guild session -> room id` of the bus, once resolved and joined.
static WORK_BUS: std::sync::LazyLock<RwLock<std::collections::HashMap<String, String>>> =
    std::sync::LazyLock::new(|| RwLock::new(std::collections::HashMap::new()));

/// Whether the "bus unreachable" notice has been given for the current
/// failure. The sync loop asks for the bus every pass, so without this a
/// homeserver that is down for an hour would say so 120 times.
static BUS_WARNED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn bus_trouble(msg: String) {
    if !BUS_WARNED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        crate::mcp::telemetry::tlog("crew", crate::mcp::telemetry::Sev::Notice, msg);
    }
}

/// The bus room for a guild session: resolved from its alias, joined if we
/// are not in it, and remembered.
///
/// A crew decides WHICH work this machine does; it never decides where the
/// result goes. Every result, and every `done` that spends one, goes to this
/// one room and is read from this one room, whatever the crew was — a guild,
/// a friend, a chat room. The first live run posted into the guild's general
/// channel and read from every room the sync loop touched; a dedicated bus is
/// noisier to look at and far simpler to reason about, and nobody's
/// conversation is the transport any more.
///
/// `None` only when the alias cannot be resolved or joined — the caller falls
/// back to the room it would have used before the bus existed.
pub async fn work_bus(guild_id: &str) -> Option<(String, String)> {
    if let Some(r) = WORK_BUS.read().ok().and_then(|m| m.get(guild_id).cloned()) {
        return Some((guild_id.to_string(), r));
    }
    let alias = crate::mcp::crew_work::get().bus;
    if alias.is_empty() {
        return None;
    }
    let session = session_for(guild_id).ok()?;
    let room_id = match client::room_id_for_alias(&session, &alias).await {
        Ok(Some(r)) => r,
        Ok(None) => {
            bus_trouble(format!("work bus {alias} does not resolve; results will use the crew's own room"));
            return None;
        }
        Err(e) => {
            bus_trouble(format!("work bus {alias} could not be looked up ({e}); results will use the crew's own room"));
            return None;
        }
    };
    let joined = client::rooms_of(guild_id).iter().any(|r| r.room_id == room_id && r.joined);
    if !joined {
        // Joining by ALIAS is what lets the homeserver find the room across
        // the federation; by id it would need the server name spelled out.
        if let Err(e) = client::join(&session, &alias).await {
            bus_trouble(format!("could not join the work bus {alias}: {e}"));
            return None;
        }
        let _ = client::refresh_directory(guild_id, &session).await;
    }
    if let Ok(mut m) = WORK_BUS.write() {
        m.insert(guild_id.to_string(), room_id.clone());
    }
    BUS_WARNED.store(false, std::sync::atomic::Ordering::Relaxed);
    // Terms saved while the bus was unreachable were never published; now
    // it is, say what we pay (or that we do not).
    tauri::async_runtime::spawn(crate::mcp::crew_pay::publish_helpers_terms());
    Some((guild_id.to_string(), room_id))
}

/// Put our pay terms on the bus as state keyed by our own user id.
/// How the terms went out — which decides whether they must go out again.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TermsMode {
    /// Room state: the server keeps the latest for good.
    State,
    /// A timeline event: subject to the room's retention, so republished.
    Timeline,
}

pub async fn publish_pay_terms(guild_id: &str, terms: Value) -> Result<TermsMode, String> {
    // The cached room only: `work_bus` itself spawns this after joining,
    // and resolving through it here would make the future recursive.
    let bus = WORK_BUS
        .read()
        .ok()
        .and_then(|m| m.get(guild_id).cloned())
        .ok_or("no work bus joined yet to publish on")?;
    let session = session_for(guild_id)?;
    match client::send_state(&session, &bus, crate::mcp::crew_pay::PAY_STATE_TYPE, &session.user_id, terms.clone()).await {
        Ok(_) => Ok(TermsMode::State),
        /* A public room reserves state for power level 50; the bus's own
         * levels grant nobody anything (`users: {}`), so as members we
         * cannot set it — the live answer was `M_FORBIDDEN`. A timeline
         * event of the same type is open to every member, is vouched for by
         * its sender the same way, and only differs in being subject to the
         * room's retention — so it is republished on a schedule. */
        Err(e) if e.contains("M_FORBIDDEN") => client::send_event(&session, &bus, crate::mcp::crew_pay::PAY_STATE_TYPE, terms)
            .await
            .map(|_| TermsMode::Timeline),
        Err(e) => Err(e),
    }
}

/// Is this room the bus? Answered from the cache, so it is cheap enough for
/// the sync loop and honest: an unresolved bus is not the bus yet.
pub fn is_work_bus(room_id: &str) -> bool {
    WORK_BUS.read().map(|m| m.values().any(|r| r == room_id)).unwrap_or(false)
}

pub async fn report_room(
    guild_id: &str,
    crew_room: &str,
    about_player: &str,
) -> Option<(String, String)> {
    // The bus first, whatever the crew is. Everything below is the fallback
    // for a bus we could not reach.
    if let Some(bus) = work_bus(guild_id).await {
        return Some(bus);
    }
    if crew_room.starts_with('!') {
        return Some((guild_id.to_string(), crew_room.to_string()));
    }
    let session = session_for(guild_id).ok()?;
    // A crew that is one person is a conversation with that person.
    if let Some(pid) = crew_room.strip_prefix("player:") {
        let their_id = directory::matrix_id_resolving(pid).await.ok()?;
        let room = client::open_dm(guild_id, &session, &their_id).await.ok()?;
        return Some((guild_id.to_string(), room));
    }
    // A guild crew posts where the guild already talks — the first joined
    // room. Deliberately not a new room: creating one nobody is watching is
    // the same as having nowhere to send.
    if crew_room.starts_with("guild:") {
        let _ = about_player;
        // The guild's own pinned channel, which every member is auto-joined
        // to — lowest `home_rank` first. "The first joined room" was whatever
        // happened to sort first on THIS machine, and a result posted where
        // the owner is not listening is a proof that never lands.
        let mut rooms: Vec<_> = client::rooms_of(guild_id).into_iter().filter(|r| r.joined).collect();
        rooms.sort_by_key(|r| (r.home_rank.is_none(), r.home_rank.unwrap_or(u8::MAX), r.room_id.clone()));
        return rooms.into_iter().next().map(|r| (guild_id.to_string(), r.room_id));
    }
    None
}

/// The same list, for callers inside Rust.
///
/// `mcp::crew` needs a room's membership to answer who is in a crew, and it
/// has no business holding a Matrix session — sessions live here, behind
/// `session_for`, and that is the only place identity is resolved.
pub async fn crew_members(guild_id: &str, room_id: &str) -> Result<Vec<Value>, String> {
    let session = session_for(guild_id)?;
    client::members(&session, room_id).await
}

// ── The window ──────────────────────────────────────────────────────────────

/// The label of the window that speaks as `player_id` (`None` = the primary).
///
/// One window per identity. A shared window would have to switch accounts,
/// which is the version where you send as the wrong person — the point of the
/// feature is two conversations visible at once.
///
/// The Messages window (`console/messages.html`) has labels of its own,
/// `messages` / `messages-<player>`: it draws other players' words through the
/// Console's own code and signs in place, so the window gate trusts it as it
/// trusts the Console (owner, 2026-12-17). The old Comms window's `chat` /
/// `chat-<player>` stay untrusted, and nothing opens them any more.
pub fn chat_window_label(player_id: Option<&str>) -> String {
    match player_id {
        None => MESSAGES_LABEL.to_string(),
        Some(p) => format!("{MESSAGES_LABEL}-{p}"),
    }
}

/// The Messages window's label (the primary's); another identity's is `messages-<player>`.
pub const MESSAGES_LABEL: &str = "messages";

/// Idempotent: a second request raises the window already open rather than
/// stacking a duplicate, the way the raid windows do.
#[tauri::command(async)]
pub fn open_chat_window(app: tauri::AppHandle) -> Result<(), String> {
    open_chat_window_as(app, None)
}

pub fn open_chat_window_as(
    app: tauri::AppHandle,
    player_id: Option<&str>,
) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let label = chat_window_label(player_id);
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let url = chat_window_url(player_id);
    // No initialization_script, for the same reason the raid windows have
    // none: this document shares an origin with the game, and the game's init
    // script would give a non-game window the signing façades.
    let (w, h) = CHAT_WINDOW_SIZE;
    let (min_w, min_h) = CHAT_WINDOW_MIN;
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(match player_id {
            None => "Structs — Messages".to_string(),
            // Whose voice this window speaks in, in its title bar. Two
            // identical title bars is how you send as the wrong player.
            Some(p) => format!("Structs — Messages as {p}"),
        })
        .inner_size(w, h)
        .min_inner_size(min_w, min_h)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// The Messages window's page: the Console's own Messages code in a window of
/// its own (`console/messages.html`). The identity rides in the URL: the
/// window has to know who it is before it asks Rust anything, and its label is
/// not readable from the document.
pub fn chat_window_url(player_id: Option<&str>) -> String {
    match player_id {
        None => "console/messages.html".to_string(),
        Some(p) => format!("console/messages.html?as={p}"),
    }
}

/// Console-like: four columns (guild rail, conversations, the conversation,
/// who is here) at the Console's half-size-doubled scale.
pub const CHAT_WINDOW_SIZE: (f64, f64) = (1280.0, 800.0);
/// The smallest that still holds the layout (the context column gives way
/// first, then the rail folds into the conversation list).
pub const CHAT_WINDOW_MIN: (f64, f64) = (640.0, 400.0);

/// Close it again. The nav's X goes through Rust rather than the JS window
/// API for two reasons: the v1 `getCurrent()` spelling silently no-ops on
/// Tauri 2, and closing from JS depends on a window ACL this capability set
/// does not obviously grant. The window is opened from Rust; closing it from
/// Rust is one mechanism instead of two.
#[tauri::command(async)]
pub fn close_chat_window(window: tauri::WebviewWindow) -> Result<(), String> {
    if !is_chat_window(window.label()) {
        return Err("Close Comms from its own window.".into());
    }
    window.close().map_err(|e| e.to_string())
}

// The same Matrix room may be open for several local players or in multiple
// windows. A read receipt is persistent; this short-lived view state is local.
type ViewedRooms = std::collections::HashMap<String, (String, String)>;
static VIEWED_ROOMS: std::sync::LazyLock<std::sync::RwLock<ViewedRooms>> =
    std::sync::LazyLock::new(Default::default);

pub fn forget_viewed_room(label: &str) {
    VIEWED_ROOMS.write().unwrap().remove(label);
}

#[tauri::command(async)]
pub fn matrix_viewed_room(window: tauri::WebviewWindow, guild_id: Option<String>, room_id: Option<String>) -> Result<(), String> {
    let label = window.label();
    if !is_chat_window(label) && !crate::mcp::command_windows::is_console_label(label) {
        return Err("Report a conversation from its own window.".into());
    }
    match (guild_id, room_id) {
        (Some(guild), Some(room)) if crate::notifications::comms_target(&guild, &room, "").is_some() => {
            VIEWED_ROOMS.write().unwrap().insert(label.to_owned(), (guild, room));
        }
        (None, None) => forget_viewed_room(label),
        _ => return Err("Invalid conversation.".into()),
    }
    Ok(())
}

fn windows_reading(views: &ViewedRooms, guild: &str, room: &str) -> Vec<String> {
    views.iter().filter(|(_, (g, r))| g == guild && r == room).map(|(label, _)| label.clone()).collect()
}

fn conversation_is_watched(app: &tauri::AppHandle, guild: &str, room: &str) -> bool {
    // Release the registry lock before asking the native window manager.
    let labels = windows_reading(&VIEWED_ROOMS.read().unwrap(), guild, room);
    labels.iter().any(|label| app.get_webview_window(label).is_some_and(|w|
        w.is_focused().unwrap_or(false) && w.is_visible().unwrap_or(false)))
}

/// A Messages window, new (`messages`, `messages-1-N`) or old (`chat`, `chat-1-N`).
fn is_chat_window(label: &str) -> bool {
    let identity = |id: &str| !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit());
    label == "chat" || label == MESSAGES_LABEL
        || label.strip_prefix("chat-1-").is_some_and(identity)
        || label.strip_prefix("messages-1-").is_some_and(identity)
}

/// Message a player from ANYWHERE in the app.
///
/// Team Ops lists players constantly — the roster, the war board, raid
/// windows — and every one of those is a place where "talk to this person" is
/// the obvious next thought. This is the one call that turns a player id into
/// an open conversation: raise the window, resolve the DM, and tell the window
/// to show it.
#[tauri::command]
pub async fn matrix_message_player(
    app: tauri::AppHandle,
    player_id: String,
) -> Result<Value, String> {
    open_chat_window(app.clone())?;

    let guild_id = primary_key()
        .ok_or("no guild you belong to runs a comms server")?;
    // The window signs in by itself when it boots, but this call may arrive
    // before that has happened — say so plainly rather than failing obscurely.
    let session = session_for(&guild_id)?;
    let their_id = directory::matrix_id_resolving(player_id.trim()).await?;
    let room_id = client::open_dm(&guild_id, &session, &their_id).await?;

    // The window may still be booting, so this is also replayed: chat.js asks
    // for any pending target once it is ready.
    set_pending_room(&guild_id, &room_id);
    let _ = crate::mcp::events::emit_matrix(&app, 
        "matrix::show_room",
        json!({ "guild_id": guild_id, "room_id": room_id }),
    );
    Ok(json!({ "room_id": room_id, "player_id": player_id }))
}

/// Open the Comms window AT something — a room id, an alias, an object id, a
/// player id or a player's name — with an optional draft. One command behind
/// every ⌘K word that names a conversation: the Terminal has no chat of its
/// own any more; it points at the window that does.
///
/// A draft is a draft. `SAY 2-15361 shield is down` lands in the composer of
/// that room with the text ready, and the player presses send — one keystroke
/// from a launcher must never put words in front of other people.
#[tauri::command]
pub async fn matrix_open(
    app: tauri::AppHandle,
    subject: Option<String>,
    draft: Option<String>,
    route: Option<String>,
) -> Result<Value, String> {
    // A Console route (`comms/dm/1-61`, `comms/object/2-8812`,
    // `comms/0-1/!room:hs/event/$e`): every Messages door in the Console opens
    // the window at the conversation it names. Checked BEFORE anything opens,
    // with the Console's own route grammar.
    let route = match route.map(|r| r.trim().trim_start_matches('#').to_string()).filter(|r| !r.is_empty()) {
        Some(r) => Some(messages_route(&r)?),
        None => None,
    };
    open_chat_window(app.clone())?;
    if let Some(r) = route.as_deref() {
        set_pending_route(r);
        let _ = crate::mcp::events::emit_matrix(&app, "matrix::show_room", json!({ "route": r }));
    }
    let subject = subject.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let draft = draft.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
    let mut room_id: Option<String> = None;
    if let Some(s) = subject.as_deref() {
        let guild_id = primary_key().ok_or("no guild you belong to runs a comms server")?;
        let session = session_for(&guild_id)?;
        let id = resolve_subject(&guild_id, &session, s).await?;
        set_pending_room(&guild_id, &id);
        let _ = crate::mcp::events::emit_matrix(
            &app,
            "matrix::show_room",
            json!({ "guild_id": guild_id, "room_id": id }),
        );
        room_id = Some(id);
    }
    if let Some(d) = draft.as_deref() {
        set_pending_draft(d);
        let _ = crate::mcp::events::emit_matrix(&app, "matrix::compose", json!({ "text": d }));
    }
    Ok(json!({ "ok": true, "room_id": room_id, "draft": draft, "route": route }))
}

/// A Console Messages route the window may be opened at: `comms` or
/// `comms/…`, in the grammar `command_windows::console_route` accepts.
/// Anything else (another room's screen, a raw path) is refused.
pub(crate) fn messages_route(route: &str) -> Result<String, String> {
    let r = route.trim().trim_start_matches('#');
    if r.len() > 2048 || !(r == "comms" || r.starts_with("comms/"))
        || r.split('/').any(|part| part.is_empty() || part == "." || part == "..")
        || r.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Not a Messages route.".into());
    }
    crate::mcp::command_windows::console_route(r).map(str::to_string)
}

/// What a typed subject names, as a room the window can show. Chain ids by
/// their type: a player is a DM, a planet or fleet is its object room; a bare
/// word is a player's name from the directory; `#alias` and `!room` are
/// themselves.
async fn resolve_subject(guild_id: &str, session: &store::Session, s: &str) -> Result<String, String> {
    if s.starts_with('!') {
        return Ok(s.to_string());
    }
    // The work bus, by its name rather than its alias: the room is hidden
    // from the list, so this is the door to it.
    if s.eq_ignore_ascii_case("bus") {
        return work_bus(guild_id)
            .await
            .map(|(_, r)| r)
            .ok_or_else(|| "the work bus is switched off or unreachable".to_string());
    }
    if s.starts_with('#') {
        return client::resolve_alias(guild_id, session, s)
            .await?
            .ok_or_else(|| format!("no room called {s}"));
    }
    let kind = s.split_once('-').and_then(|(k, rest)| {
        if rest.chars().all(|c| c.is_ascii_digit()) && !rest.is_empty() { k.parse::<u32>().ok() } else { None }
    });
    match kind {
        Some(1) => {
            let their_id = directory::matrix_id_resolving(s).await?;
            let room_id = client::open_dm(guild_id, session, &their_id).await?;
            client::note_dm_player(guild_id, &room_id, s);
            Ok(room_id)
        }
        Some(2) | Some(9) => {
            let v = matrix_object_room(Some(guild_id.to_string()), s.to_string(), None).await?;
            v.get("room_id")
                .and_then(|r| r.as_str())
                .map(String::from)
                .ok_or_else(|| format!("no room for {s} yet — say something in it from the window"))
        }
        Some(_) => Err(format!("{s} is not a player, a planet or a fleet")),
        None => {
            let pid = player_id_by_name(s).ok_or_else(|| format!("no player called \u{201c}{s}\u{201d}"))?;
            let their_id = directory::matrix_id_resolving(&pid).await?;
            let room_id = client::open_dm(guild_id, session, &their_id).await?;
            client::note_dm_player(guild_id, &room_id, &pid);
            Ok(room_id)
        }
    }
}

/// The one player a name means: exact, then the one name that starts with
/// it, then the one that contains it. Case-insensitive; on-chain names only.
fn player_id_by_name(name: &str) -> Option<String> {
    let want = name.trim().to_lowercase();
    if want.is_empty() {
        return None;
    }
    let all = directory::all();
    let pick = |test: &dyn Fn(&str) -> bool| -> Option<String> {
        let hits: Vec<&(String, directory::Ident)> =
            all.iter().filter(|(_, i)| test(&i.username.to_lowercase())).collect();
        if hits.len() == 1 { Some(hits[0].0.clone()) } else { None }
    };
    pick(&|n| n == want)
        .or_else(|| pick(&|n| n.starts_with(&want)))
        .or_else(|| pick(&|n| n.contains(&want)))
}

/// A private room with any set of players, on any homeserver. The thing a
/// treaty, a trade or a raid plan needs and a DM cannot hold.
#[tauri::command]
pub async fn matrix_group(
    app: tauri::AppHandle,
    guild_id: String,
    player_ids: Vec<String>,
    name: Option<String>,
) -> Result<Value, String> {
    let session = session_for(&guild_id)?;
    directory::ensure_fresh().await;
    let me = directory::player_id_of(&session.user_id);
    let mut invites: Vec<String> = Vec::new();
    for p in player_ids {
        let p = p.trim().trim_start_matches('#');
        if p.is_empty() || me.as_deref() == Some(p) {
            continue;
        }
        invites.push(directory::matrix_id_resolving(p).await?);
    }
    if invites.is_empty() {
        return Err("who is in the group?".into());
    }
    let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    let room_id = client::create_group(&session, &invites, name.as_deref()).await?;
    let _ = crate::mcp::events::emit_matrix(
        &app,
        "matrix::rooms",
        json!({ "guild_id": guild_id, "rooms": client::rooms_of(&guild_id) }),
    );
    set_pending_room(&guild_id, &room_id);
    let _ = crate::mcp::events::emit_matrix(
        &app,
        "matrix::show_room",
        json!({ "guild_id": guild_id, "room_id": room_id }),
    );
    Ok(json!({ "room_id": room_id, "invited": invites.len() }))
}

/// Bring something from the game into a conversation.
///
/// The game is full of moments worth saying something about — a raid on your
/// planet, a provider selling cheap, a player who just took a fleet apart —
/// and chat sat beside all of it. This is the bridge: anywhere in the app can
/// hand Comms an object, and it arrives as a DRAFT.
///
/// Deliberately a draft and not a post. Sharing is one click from a game
/// window, and one click must never put a message in front of other people:
/// the player picks the room and presses send, and gets to say why first.
#[tauri::command]
pub async fn matrix_share(app: tauri::AppHandle, text: String) -> Result<Value, String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err("nothing to share".into());
    }
    open_chat_window(app.clone())?;
    set_pending_draft(&text);
    let _ = crate::mcp::events::emit_matrix(&app, "matrix::compose", json!({ "text": text }));
    Ok(json!({ "ok": true, "text": text }))
}

/// Hand a "send Alpha to this player" intent from Comms to Team Ops.
///
/// This command MOVES NO MONEY, and that is deliberate. `mcp_transfer_execute`
/// refuses Comms (`require_trusted`) and re-runs its own preview server-side precisely
/// so a stale or hand-crafted payload cannot skip the gates. Comms renders text
/// written by federated strangers, so it is the last window that should be able
/// to spend from the wallet. Chat therefore ASKS; Team Ops still decides.
///
/// The safety hinge is what crosses the boundary: chat passes a **player id**
/// and nothing else. The destination address is read from the CHAIN here, so a
/// hostile message cannot name where the money goes — the worst a forged card
/// can do is pre-fill a real player the sender did not mean to pay, which the
/// preview then shows by name before anything is signed.
/// A player id to the address the chain says they are paid at.
///
/// The one place a payment destination is decided. It is deliberately not
/// derived from anything typed, quoted or messaged: a chat message must never
/// be able to name where money goes, and neither must a search result's text.
/// Both the message hand-off and the Pay window's own recipient search come
/// through here, so both get the same lookup and the same refusals.
pub async fn resolve_payable(player_id: &str) -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let record = client.entity("player", player_id).await?;
    let address = record
        .get("Player")
        .and_then(|p| p.get("primaryAddress"))
        .and_then(|a| a.as_str())
        .map(str::trim)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| format!("the chain has no payable address for {player_id}"))?
        .to_string();
    // The same shape `mcp_transfer_preview` insists on. Checked here too, so a
    // malformed chain record fails with a readable message instead of
    // pre-filling a form with something that can never validate.
    if !address.starts_with("structs1") || address.len() < 39 {
        return Err(format!(
            "{player_id} has an unusable address on chain — nothing was pre-filled"
        ));
    }
    let name = crate::mcp::enrich::addresses_map()
        .get(&address)
        .cloned()
        .unwrap_or_else(|| player_id.to_string());
    Ok(json!({ "to": address, "playerId": player_id, "name": name }))
}

/// Resolve a recipient for a Pay surface that is ALREADY open — the window's
/// own search, or the Terminal's Pay card. Opens nothing.
#[tauri::command]
pub async fn matrix_resolve_payable(player_id: String) -> Result<Value, String> {
    let player_id = player_id.trim();
    let ok = {
        let mut parts = player_id.split('-');
        matches!((parts.next(), parts.next(), parts.next()),
                 (Some(a), Some(b), None) if !a.is_empty() && !b.is_empty()
                     && a.chars().all(|c| c.is_ascii_digit())
                     && b.chars().all(|c| c.is_ascii_digit()))
    };
    if !ok {
        return Err(format!("{player_id} is not a player id"));
    }
    resolve_payable(player_id).await
}

#[tauri::command]
pub async fn matrix_open_transfer(
    app: tauri::AppHandle,
    player_id: String,
) -> Result<Value, String> {
    let player_id = player_id.trim().to_string();
    // A player id is `<guild>-<index>`. Validated before it reaches the chain
    // so a crafted localpart cannot become part of a query path.
    let shaped = {
        let mut parts = player_id.split('-');
        match (parts.next(), parts.next(), parts.next()) {
            (Some(a), Some(b), None) => {
                !a.is_empty()
                    && !b.is_empty()
                    && a.bytes().all(|c| c.is_ascii_digit())
                    && b.bytes().all(|c| c.is_ascii_digit())
            }
            _ => false,
        }
    };
    if !shaped {
        return Err(format!("{player_id} is not a player id"));
    }

    let intent = resolve_payable(&player_id).await?;
    // Send lives in the Console's vault: it opens with this player named.
    crate::mcp::command_windows::open_console_workspace(app, format!("energy/vault/to/{player_id}"))?;
    Ok(intent)
}

/// A draft the app handed Comms before the window was listening. Same
/// replay problem as a pending room: the share usually OPENS the window, so
/// the event fires into nothing.
static PENDING_DRAFT: RwLock<Option<String>> = RwLock::new(None);

fn set_pending_draft(text: &str) {
    if let Ok(mut d) = PENDING_DRAFT.write() {
        *d = Some(text.to_string());
    }
}

/// Take whatever the app asked to be composed, if anything. Consuming: a
/// draft already delivered must not reappear on the next status poll.
#[tauri::command(async)]
pub fn matrix_take_pending_draft() -> Result<Value, String> {
    let taken = PENDING_DRAFT.write().ok().and_then(|mut d| d.take());
    Ok(match taken {
        Some(text) => json!({ "text": text }),
        None => Value::Null,
    })
}

/// A room the app has asked the window to show but which the window may not
/// have been alive to hear about. Claimed once, then forgotten.
static PENDING_ROOM: RwLock<Option<(String, String)>> = RwLock::new(None);

fn set_pending_room(guild_id: &str, room_id: &str) {
    if let Ok(mut p) = PENDING_ROOM.write() {
        *p = Some((guild_id.to_string(), room_id.to_string()));
    }
}

/// A Console route the window was asked to open at (`matrix_open`'s
/// `route`), held for a window that is still booting.
static PENDING_ROUTE: RwLock<Option<String>> = RwLock::new(None);

fn set_pending_route(route: &str) {
    if let Ok(mut p) = PENDING_ROUTE.write() {
        *p = Some(route.to_string());
    }
}

/// Take whatever the window was asked to show, if anything. Deliberately
/// consuming: a target already opened must not reopen on every status poll.
/// A room (`guild_id`, `room_id`), a Console route (`route`), or both.
#[tauri::command(async)]
pub fn matrix_take_pending_room() -> Result<Value, String> {
    let room = PENDING_ROOM.write().ok().and_then(|mut p| p.take());
    let route = PENDING_ROUTE.write().ok().and_then(|mut p| p.take());
    Ok(pending_answer(room, route))
}

fn pending_answer(room: Option<(String, String)>, route: Option<String>) -> Value {
    if room.is_none() && route.is_none() {
        return Value::Null;
    }
    let mut out = json!({});
    if let Some((guild_id, room_id)) = room {
        out["guild_id"] = json!(guild_id);
        out["room_id"] = json!(room_id);
    }
    if let Some(r) = route {
        out["route"] = json!(r);
    }
    out
}

/// Restore sync for guilds already signed in. Called once at startup.
///
/// Only touches guilds with a STORED session — a player who has never opened
/// Comms causes no chat traffic, which is what keeps this feature genuinely
/// hidden rather than merely unlinked.
pub fn boot(app: tauri::AppHandle) {
    for session in store::all() {
        // The primary only. A roster player's identity comes up when its
        // own window opens (`ensure_started`) — an armada is not a chat
        // connection per member.
        if session.player_id.is_some() || !own_guild(&session.guild_id) {
            continue;
        }
        client::start_sync(app.clone(), store::key_for(&session.guild_id, None));
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn people_list_people_here_then_guild_mates_and_replicants_last() {
        use serde_json::json;
        let row = |id: &str, name: &str, guild: &str, replicant: bool| json!({ "player_id": id, "username": name, "guild_id": guild, "replicant": replicant });
        let present: std::collections::HashSet<String> = ["1-900".to_string()].into();
        let mut rows = vec![
            row("1-406", "Abstrct", "0-5", false),
            row("1-13524", "ABYSSAL-0257", "0-1", true),
            row("1-61", "JPEG", "0-1", false),
            row("1-900", "Zed", "0-5", false),
            row("1-7", "", "0-1", false),
            row("1-195", "Reactin", "0-1", false),
        ];
        rows.sort_by_cached_key(|r| super::people_rank(r, "0-1", &present));
        let order: Vec<&str> = rows.iter().map(|r| r["player_id"].as_str().unwrap()).collect();
        assert_eq!(order, ["1-900", "1-61", "1-195", "1-7", "1-406", "1-13524"]);
    }

    #[test]
    fn object_room_review_matches_both_the_host_alias_and_room() {
        let mut review = super::ObjectRoomReview {
            actor: "@1-27:g".into(), alias: "#planet-2-19:g".into(), room_id: None,
        };
        assert!(review.check("#planet-2-19:g", None).is_ok());
        assert!(review.check("#planet-2-19:other", None).is_err());
        assert!(review.check("#planet-2-19:g", Some("!new:g")).is_err());
        review.room_id = Some("!original:g".into());
        assert!(review.check("#planet-2-19:g", None).is_err());
        assert!(review.check("#planet-2-19:g", Some("!replaced:g")).is_err());
        assert!(review.check("#planet-2-19:g", Some("!original:g")).is_ok());
    }

    #[test]
    fn reading_a_room_is_specific_to_the_receiving_session_and_window() {
        let mut views = super::ViewedRooms::new();
        for (label, guild, room) in [
            ("chat", "0-1", "!ops:g"),
            ("console-comms", "0-1#1-9", "!ops:g"),
            ("chat-1-9", "0-1#1-9", "!defence:g"),
        ] {
            views.insert(label.into(), (guild.into(), room.into()));
        }
        assert_eq!(super::windows_reading(&views, "0-1#1-9", "!ops:g"), ["console-comms"]);
        views.remove("console-comms");
        assert!(super::windows_reading(&views, "0-1#1-9", "!ops:g").is_empty());
        assert_eq!(super::windows_reading(&views, "0-1", "!ops:g"), ["chat"]);
    }

    #[test]
    fn the_messages_window_is_the_console_messages_page_at_a_console_size() {
        assert_eq!(super::chat_window_url(None), "console/messages.html");
        assert_eq!(super::chat_window_url(Some("1-271")), "console/messages.html?as=1-271");
        // The labels are unchanged: capabilities, is_chat_window and close keep working.
        // Labels of its own: trusted like the Console (the old chat / chat-1-N stay untrusted).
        assert_eq!(super::chat_window_label(None), "messages");
        assert_eq!(super::chat_window_label(Some("1-271")), "messages-1-271");
        assert_eq!(super::CHAT_WINDOW_SIZE, (1280.0, 800.0));
        assert_eq!(super::CHAT_WINDOW_MIN, (640.0, 400.0));
        // The page exists and loads the chat logic and the window drawn on it.
        let page = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../frontend/console/messages.html")).unwrap();
        assert!(page.contains("comms.js") && page.contains("tel-window.js"));
    }

    #[test]
    fn the_window_opens_only_at_a_messages_route() {
        for ok in ["comms", "#comms", "comms/dm/1-61", "comms/object/2-8812", "comms/about/4-1/1-61", "comms/0-1/!ops%3Ag/event/%24e", "comms/identity/connection"] {
            assert!(super::messages_route(ok).is_ok(), "{ok}");
        }
        for bad in ["armada", "commsx", "comms/../armada", "comms/", "comms//dm", "comms/dm/1-61 x", "lab/dossier/1-61", ""] {
            assert!(super::messages_route(bad).is_err(), "{bad}");
        }
        assert_eq!(super::messages_route("#comms/dm/1-61").unwrap(), "comms/dm/1-61");
    }

    #[test]
    fn a_pending_target_is_a_room_a_route_or_both() {
        use serde_json::json;
        assert_eq!(super::pending_answer(None, None), serde_json::Value::Null);
        assert_eq!(super::pending_answer(Some(("0-1".into(), "!r:g".into())), None), json!({ "guild_id": "0-1", "room_id": "!r:g" }));
        assert_eq!(super::pending_answer(None, Some("comms/dm/1-61".into())), json!({ "route": "comms/dm/1-61" }));
        assert_eq!(super::pending_answer(Some(("0-1".into(), "!r:g".into())), Some("comms".into())), json!({ "guild_id": "0-1", "room_id": "!r:g", "route": "comms" }));
    }

    #[test]
    fn comms_close_accepts_only_the_requesting_chat_window() {
        for label in [super::chat_window_label(None), super::chat_window_label(Some("1-27"))] {
            assert!(super::is_chat_window(&label));
        }
        // The old Comms window's labels still close and report what they show.
        for label in ["chat", "chat-1-27", "messages", "messages-1-27"] {
            assert!(super::is_chat_window(label), "{label}");
        }
        for label in ["main", "console-comms", "chat-1-", "chat-1-old", "messages-1-", "messages-x", "messagesx"] {
            assert!(!super::is_chat_window(label));
        }
    }

    #[test]
    fn room_role_change_preserves_rules_and_creator_authority() {
        let legacy = serde_json::json!({"sender":"@owner:x","content":{"room_version":"10"}});
        let levels = serde_json::json!({"users":{"@owner:x":100,"@member:x":20},"events":{"custom.event":75},"users_default":5,"ban":80});
        let changed = super::changed_room_role(&levels, &legacy, "@member:x", Some(50)).unwrap();
        assert_eq!(changed["users"]["@member:x"], 50);
        assert_eq!(changed["events"], levels["events"]);
        assert_eq!(changed["ban"], 80);
        let defaulted = super::changed_room_role(&levels, &legacy, "@member:x", None).unwrap();
        assert!(defaulted["users"].get("@member:x").is_none());
        assert_eq!(defaulted["users_default"], 5);
        let first = super::changed_room_role(&serde_json::Value::Null, &legacy, "@member:x", Some(50)).unwrap();
        assert_eq!(first["users"]["@owner:x"], 100);
        let modern = serde_json::json!({"sender":"@owner:x","content":{"room_version":"12","additional_creators":["@helper:x"]}});
        assert!(super::changed_room_role(&levels, &modern, "@owner:x", Some(0)).is_err());
        assert!(super::changed_room_role(&levels, &modern, "@helper:x", None).is_err());
        assert!(super::changed_room_role(&levels, &legacy, "bad id", Some(50)).is_err());
    }

    use super::directory::{self, Ident};

    /// `@name` has to mean the same thing wherever it is typed.
    ///
    /// Comms resolves mentions against the room's own members, which reaches
    /// people the chain does not know. The raid view's Comms rail has no such
    /// address book, so before this a name typed there notified nobody and
    /// gave no sign of having failed.
    #[test]
    fn a_mention_resolves_without_the_chat_window() {
        let mk = |name: &str| Ident {
            username: name.into(),
            tag: "SN.C".into(),
            guild_id: "7-9".into(),
            ..Default::default()
        };
        directory::learn_server_name("7-9", "@7-9001:matrix.test");
        directory::remember_for_test("7-9001", mk("Thessaly"));
        directory::remember_for_test("7-9002", mk("Orrick"));
        // A name that CONTAINS another: the boundary rule is what stops
        // "@Net" being found inside it.
        directory::remember_for_test("7-9003", mk("Vex"));
        directory::remember_for_test("7-9004", mk("Vexation"));

        let ids = |body: &str| -> Vec<String> {
            let mut v: Vec<String> = super::mentions_from_directory(body)
                .into_iter()
                .map(|(_, u)| u)
                .collect();
            v.sort();
            v
        };

        assert!(super::resolved_mentions("@Thessaly", Some(vec![]), true).is_empty());
        assert_eq!(super::resolved_mentions("@Thessaly", None, false).len(), 1);
        assert_eq!(ids("@Thessaly get over here"), vec!["@7-9001:matrix.test"]);
        // Case, because nobody types a display name exactly.
        assert_eq!(ids("thanks @orrick"), vec!["@7-9002:matrix.test"]);
        // Longest first: @Netlag is Netlag, not Net with a stray "lag".
        assert_eq!(ids("@Vexation ping"), vec!["@7-9004:matrix.test"]);
        // …and the shorter name still resolves on its own.
        assert_eq!(ids("@Vex ping"), vec!["@7-9003:matrix.test"]);
        // Two people, once each, however often they are named.
        assert_eq!(
            ids("@Orrick and @Thessaly and @Orrick again"),
            vec!["@7-9001:matrix.test", "@7-9002:matrix.test"],
        );
        // A name nobody has is not a mention, and neither is a bare word.
        assert!(ids("@nobody hello").is_empty());
        assert!(ids("Thessaly without the at sign").is_empty());

        for pid in ["7-9001", "7-9002", "7-9003", "7-9004"] {
            directory::forget_for_test(pid);
        }
    }

    /// Links in chat come from federated strangers, and this is the only
    /// thing standing between one of them and the OS's scheme handlers.
    #[test]
    fn only_web_links_open() {
        assert!(super::openable("https://playstructs.com/x").is_ok());
        assert!(super::openable("http://example.com").is_ok());
        // Case is normalised by the parser, so an uppercase scheme is not a
        // way past the check.
        assert!(super::openable("HTTPS://example.com").is_ok());
        // Surrounding whitespace is trimmed rather than making it unparseable.
        assert!(super::openable("  https://example.com  ").is_ok());

        for bad in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "tauri://localhost/x",
            "data:text/html,<script>x</script>",
            "vscode://file/etc/passwd",
            "mailto:someone@example.com",
        ] {
            assert!(super::openable(bad).is_err(), "should refuse: {}", bad);
        }
        // Not a link at all.
        assert!(super::openable("just some words").is_err());
        assert!(super::openable("").is_err());
    }

    use super::*;

    #[test]
    fn only_guilds_that_publish_a_homeserver_are_offered() {
        // networks() reads the live config, so this asserts the SHAPE rather
        // than the contents: every row must carry the fields chat.js reads,
        // and none may claim a homeserver it does not have.
        for n in networks() {
            let hs = n.get("homeserver").and_then(|h| h.as_str()).unwrap_or("");
            assert!(!hs.is_empty(), "a network row with no homeserver: {}", n);
            assert!(n.get("guild_id").is_some());
            assert!(n.get("logged_in").and_then(|l| l.as_bool()).is_some());
        }
    }
}
