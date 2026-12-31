use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, OnceLock, RwLock};

/// The app, for the one thing a notification does after it is delivered:
/// open the associated map or conversation when clicked. Set once from `main.rs` setup;
/// the macOS delegate is a bare C callback with no context of its own.
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
pub fn bind_app(app: &tauri::AppHandle) {
    let _ = APP.set(app.clone());
}

/// Where a click on an alert goes: a planet (`2-…`) or a fleet (`9-…`) the
/// Map Viewer can open on. Carried in the notification's `userInfo` on
/// macOS; the other platforms' toasts have no click path, so there it is
/// simply not sent. Anything that is not a map target is dropped here rather
/// than at click time, so a bad id never becomes a dead click.
pub fn map_target(target: Option<&str>) -> Option<String> {
    let t = target?.trim();
    let (planet, fleet) = if t.starts_with("2-") { (Some(t), None) } else { (None, Some(t)) };
    crate::mcp::raid_view::parse_target(planet, fleet).ok().map(|_| t.to_string())
}

/// Carry the reading Matrix session, including any secondary player, through a
/// cold launch or a click long after the foreground account has changed.
pub(crate) fn comms_target(network: &str, room: &str, event: &str) -> Option<String> {
    use std::fmt::Write;
    fn segment(value: &str, max: usize) -> Option<String> {
        if value.is_empty() || value.len() > max || !value.bytes().all(|b| b.is_ascii_graphic()) { return None; }
        let mut encoded = String::new();
        for b in value.bytes() {
            if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                encoded.push(char::from(b));
            } else {
                write!(encoded, "%{b:02X}").ok()?;
            }
        }
        Some(encoded)
    }
    if !room.starts_with('!') || room.len() < 2 { return None; }
    let mut route = format!("comms/{}/{}", segment(network, 1024)?, segment(room, 1024)?);
    if event.starts_with('$') && event.len() > 1 {
        if let Some(id) = segment(event, 255) { route.push_str("/event/"); route.push_str(&id); }
    }
    Some(route)
}

fn comms_click_route(target: &str) -> Option<&str> {
    let room = target.strip_prefix("comms/")?.split('/').nth(1)?;
    if !room.starts_with('!') || room.len() < 2 { return None; }
    crate::mcp::command_windows::console_route(target).ok()
}

/// The map target for an alert about the PRIMARY player: the fleet while
/// it is away (the fight is wherever the fleet is), the home planet
/// otherwise. `None` when the player has neither yet.
pub fn primary_target(planet_id: Option<&str>, fleet_id: Option<&str>, fleet_status: Option<&str>) -> Option<String> {
    let away = fleet_status.map(|s| s.eq_ignore_ascii_case("away")).unwrap_or(false);
    if away {
        if let Some(f) = map_target(fleet_id) {
            return Some(f);
        }
    }
    map_target(planet_id).or_else(|| map_target(fleet_id))
}

/// A clicked alert opens its conversation or map. Runs the
/// window work on the main thread — the delegate callback and the
/// WebviewWindowBuilder both insist on it on macOS.
pub fn open_target(target: &str) {
    let Some(app) = APP.get().cloned() else {
        eprintln!("[Structs] notification click before the app was bound: {target}");
        return;
    };
    if let Some(route) = comms_click_route(target) {
        let route = route.to_owned();
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Err(e) = crate::mcp::command_windows::open_console_workspace(app2, route) {
                eprintln!("[Structs] notification click could not open Comms: {e}");
            }
        });
        return;
    }
    let Some(t) = map_target(Some(target)) else { return };
    let (planet, fleet) = if t.starts_with("2-") { (Some(t.clone()), None) } else { (None, Some(t.clone())) };
    let Ok(target) = crate::mcp::raid_view::parse_target(planet.as_deref(), fleet.as_deref()) else { return };
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(e) = crate::mcp::raid_view::open_window(&app2, &target) {
            eprintln!("[Structs] notification click could not open the map: {e}");
        }
    });
}

static PERMISSION_GRANTED: AtomicBool = AtomicBool::new(false);

/// Whether macOS actually authorised us. A reading the Notifications section
/// shows, because "I turned it on and nothing arrives" is otherwise unanswerable
/// from inside the app.
pub fn permission_granted() -> bool {
    PERMISSION_GRANTED.load(Ordering::Relaxed)
}

// ── Channels ────────────────────────────────────────────────────────────────

/// Every notification this app can raise: `(key, label, group)`.
///
/// For grass-borne events the key IS the event category the webapp tap reads
/// off the wire, so the tap can pass it straight through without a second
/// mapping table to keep in step. Rust-side alerts (combat assessment, comms,
/// watchdog, updater) get their own keys in the same namespace.
///
/// Order here is the order the section renders in, groups included.
pub const CHANNELS: &[(&str, &str, &str)] = &[
    // Combat — the ones worth interrupting a player for.
    ("raid_status", "Raid status", "Combat"),
    ("struct_attack", "Structs under fire", "Combat"),
    ("fleet_arrive", "Fleet arrivals", "Combat"),
    ("fleet_depart", "Fleet departures", "Combat"),
    ("combat_alert", "Threat assessment", "Combat"),
    ("team_threat", "Team threats", "Combat"),
    // Ledger — Alpha moving in or out of the wallet.
    ("sent", "Alpha sent", "Ledger"),
    ("received", "Alpha received", "Ledger"),
    // Industry — the chattiest group; one line per struct per cycle.
    ("struct_block_build_start", "Build started", "Industry"),
    ("struct_block_ore_mine_start", "Mining started", "Industry"),
    ("struct_block_ore_refine_start", "Refining started", "Industry"),
    ("struct_status", "Struct status changes", "Industry"),
    // Power.
    ("load", "Power overload", "Power"),
    ("capacity", "Capacity changes", "Power"),
    // Guild — invites and requests waiting on you or your guild, and their outcomes.
    ("guild_membership", "Guild invites and requests", "Guild"),
    // Comms — Matrix chat.
    ("comms_dm", "Direct messages", "Comms"),
    ("comms_mention", "Mentions", "Comms"),
    // The app talking about itself.
    ("watchdog", "Watchdog escalations", "System"),
    ("update", "App updates", "System"),
];

fn known(key: &str) -> bool {
    CHANNELS.iter().any(|(k, _, _)| *k == key)
}

// ── Config ──────────────────────────────────────────────────────────────────

const FILE: &str = "notifications.json";

fn yes() -> bool {
    true
}

/// `channels` records only the channels that have been TOUCHED. An absent key
/// means "on", which is what every channel was before this setting existed —
/// so a build that adds a channel never silently mutes it, and neither does an
/// older config file.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct NotifyConfig {
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub channels: BTreeMap<String, bool>,
}

impl Default for NotifyConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            channels: BTreeMap::new(),
        }
    }
}

static CONFIG: LazyLock<RwLock<NotifyConfig>> =
    LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config(FILE)));

pub fn get() -> NotifyConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}

/// Is this channel allowed to interrupt the player right now?
///
/// Fails OPEN on an unknown key and on a poisoned lock: a notification the
/// player never asked to silence is noise, but one they DID ask for and never
/// receive is a bug they cannot see.
pub fn is_on(channel: &str) -> bool {
    // A copy, not the lock: the table's first read takes this lock itself.
    channel_on(&get(), &route_cfg(), channel) && channel_routed_os(channel)
}

/// Pure: the master switch, then the channel's own older flag. Once its row's
/// Desktop box has been set, the box alone decides: a flag no screen shows must
/// not overrule the one the player can see.
fn channel_on(cfg: &NotifyConfig, routes: &RouteConfig, channel: &str) -> bool {
    let boxed = row_of_channel(channel).and_then(|r| routes.rows.get(r)).is_some_and(|c| c.dests.contains_key("os"));
    cfg.enabled && (boxed || *cfg.channels.get(channel).unwrap_or(&true))
}

/// Pure: carry the older per-channel flags into the table, so a box shows what
/// happens. A row whose channels all agree takes that answer; a row they are
/// split over is left to the flags. `only` limits it to the rows of a change;
/// without it (at launch) a box already set is kept.
fn carry_channels(cfg: &NotifyConfig, routes: &mut RouteConfig, only: Option<&[&str]>) {
    for row in ROUTES {
        let mine: Vec<&str> = CHANNELS.iter().map(|c| c.0).filter(|c| row_of_channel(c) == Some(row.key)).collect();
        let flags: Vec<bool> = mine.iter().map(|c| *cfg.channels.get(*c).unwrap_or(&true)).collect();
        if mine.is_empty() {
            continue;
        }
        let all_off = flags.iter().all(|on| !on);
        match only {
            None => {
                let set = routes.rows.get(row.key).is_some_and(|c| c.dests.contains_key("os"));
                if all_off && !set {
                    routes.rows.entry(row.key.to_string()).or_default().dests.insert("os".into(), false);
                }
            }
            Some(changed) if mine.iter().any(|c| changed.contains(c)) => {
                let cell = routes.rows.entry(row.key.to_string()).or_default();
                if all_off || flags.iter().all(|on| *on) {
                    cell.dests.insert("os".into(), !all_off);
                } else {
                    cell.dests.remove("os");
                }
            }
            Some(_) => {}
        }
    }
}

/// The table after `channels` were switched the older way (agents, scripts).
fn follow_channels(cfg: &NotifyConfig, channels: &[&str]) {
    if let Ok(mut r) = ROUTE_CFG.write() {
        carry_channels(cfg, &mut r, Some(channels));
        if !cfg!(test) {
            crate::mcp::config_store::save_config(ROUTES_FILE, &*r);
        }
    }
}

fn save(cfg: &NotifyConfig) {
    crate::mcp::config_store::save_config(FILE, cfg);
}

pub fn set_enabled(on: bool) {
    let mut c = match CONFIG.write() {
        Ok(c) => c,
        Err(_) => return,
    };
    c.enabled = on;
    save(&c);
}

/// Rejects an unknown key rather than storing it. A typo that persists would
/// read back as a setting the player made and never take effect.
pub fn set_channel(key: &str, on: bool) -> Result<(), String> {
    if !known(key) {
        return Err(format!("unknown notification channel '{key}'"));
    }
    let mut c = match CONFIG.write() {
        Ok(c) => c,
        Err(_) => return Err("notification config unavailable".into()),
    };
    c.channels.insert(key.to_string(), on);
    save(&c);
    let now = c.clone();
    drop(c);
    follow_channels(&now, &[key]);
    Ok(())
}

/// Set every channel in one group at once. Returns how many were written.
pub fn set_group(group: &str, on: bool) -> usize {
    let keys: Vec<&str> = CHANNELS
        .iter()
        .filter(|(_, _, g)| *g == group)
        .map(|(k, _, _)| *k)
        .collect();
    if keys.is_empty() {
        return 0;
    }
    let mut c = match CONFIG.write() {
        Ok(c) => c,
        Err(_) => return 0,
    };
    for k in &keys {
        c.channels.insert((*k).to_string(), on);
    }
    save(&c);
    let now = c.clone();
    drop(c);
    follow_channels(&now, &keys);
    keys.len()
}

/// The shape the Notifications section renders from.
pub fn config_json() -> serde_json::Value {
    let c = get();
    let channels: Vec<serde_json::Value> = CHANNELS
        .iter()
        .map(|(k, label, group)| {
            json!({
                "key": k,
                "label": label,
                "group": group,
                "enabled": *c.channels.get(*k).unwrap_or(&true),
            })
        })
        .collect();
    json!({
        "enabled": c.enabled,
        "permission": permission_granted(),
        "channels": channels,
    })
}

// ── Delivery ────────────────────────────────────────────────────────────────

/// `channel` is optional so the command stays callable from anything that has
/// no channel to declare; without one only the master switch applies.
/// `target` — a planet or fleet id — makes the alert clickable: the Map
/// Viewer opens on it (macOS). Optional, so callers with nothing to open
/// keep sending as before.
#[tauri::command]
pub async fn send_notification(
    title: String,
    body: String,
    channel: Option<String>,
    target: Option<String>,
) -> Result<(), String> {
    if let Some(ch) = channel.as_deref() {
        let row = row_of_channel(ch).unwrap_or(ch);
        let label = route_row(row).map(|r| r.label).or_else(|| CHANNELS.iter().find(|c| c.0 == ch).map(|c| c.1)).unwrap_or(&title);
        crate::mcp::told::note(row, label, &told_words(&title, &body), target.as_deref(), if is_on(ch) && permission_granted() { &["os"] } else { &[] });
    }
    match channel.as_deref() {
        Some(ch) if !is_on(ch) => return Ok(()),
        None if !get().enabled => return Ok(()),
        _ => {}
    }
    if !PERMISSION_GRANTED.load(Ordering::Relaxed) {
        return Err("Notification permission not granted".into());
    }
    platform_send(&title, &body, map_target(target.as_deref()).as_deref()).map_err(|e| e.to_string())
}

/// Deliver a native alert with its optional map or Comms destination.
pub fn notify_target(title: &str, body: &str, target: Option<&str>) {
    if !PERMISSION_GRANTED.load(Ordering::Relaxed) {
        eprintln!("[Structs] notify skipped (no permission): {title} — {body}");
        return;
    }
    let map = map_target(target);
    if let Err(e) = platform_send(title, body, map.as_deref().or_else(|| target.and_then(comms_click_route))) {
        eprintln!("[Structs] notify failed: {e}");
    }
}

/// What the log keeps of a banner: its title and body on one line.
fn told_words(title: &str, body: &str) -> String {
    let all = if body.trim().is_empty() { title.to_string() } else { format!("{title} · {}", body.trim().replace('\n', " ")) };
    if all.chars().count() > 160 { all.chars().take(159).collect::<String>() + "…" } else { all }
}

/// `notify`, gated on one channel. Every Rust-side alert goes through this so
/// the section's switches are the whole truth about what can interrupt.
pub fn notify_on(channel: &str, title: &str, body: &str) {
    notify_on_target(channel, title, body, None);
}

/// `notify_on` for an alert about a place: clicking it opens the Map Viewer
/// there (the raided planet, the fleet under fire).
pub fn notify_on_target(channel: &str, title: &str, body: &str, target: Option<&str>) {
    let on = is_on(channel) && permission_granted();
    let row = row_of_channel(channel).unwrap_or(channel);
    let label = route_row(row).map(|r| r.label).or_else(|| CHANNELS.iter().find(|c| c.0 == channel).map(|c| c.1)).unwrap_or(title);
    crate::mcp::told::note(row, label, &told_words(title, body), target, if on { &["os"] } else { &[] });
    if on {
        notify_target(title, body, target);
    }
}

pub fn request_permission() {
    platform_request_permission();
}

// ── P6-S · Routes: the B14:3 table (rows × OS · Alert · Needs you · Feed · HUD · Sound) ──
//
// One table every surface reads: the OS banner (`is_on` above and `fire`),
// the command strip's alert chips and the HUD (`notify-route` events plus
// `mcp_notify_routes`), Sitrep's Needs you (`needs_you::compute`), the feed
// (`feed::route_quiet`) and a sound cue (a mount id from sound-catalogue.js,
// played by the window that hears `notify-route`). A cell a row's source can
// never reach is not offered (`allowed`), so it can never be switched on and
// silently do nothing. Only touched cells are stored; an absent cell is the
// row's default.

/// The five switchable destinations, in the table's column order.
pub const DESTS: &[&str] = &["os", "alert", "needs", "feed", "hud"];

/// One routing row: `(key, label, group, opens, allowed, defaults, locked, cue)`.
/// `allowed`, `defaults` and `locked` list destinations by name.
pub struct RouteRow {
    pub key: &'static str,
    pub label: &'static str,
    pub group: &'static str,
    /// Where a click goes (an OS banner, a chip, a feed line): its words.
    pub opens: &'static str,
    pub allowed: &'static [&'static str],
    pub defaults: &'static [&'static str],
    pub locked: &'static [&'static str],
    /// The default cue (a sound-catalogue mount id), `None` = none.
    pub cue: Option<&'static str>,
}

const ALL5: &[&str] = &["os", "alert", "needs", "feed", "hud"];
const NO_NEEDS_HUD: &[&str] = &["os", "alert", "feed"];

pub const ROUTES: &[RouteRow] = &[
    // Raids
    RouteRow { key: "raid_on_us", label: "Raid on us", group: "Raids", opens: "Map · Planet",
        allowed: &["os", "alert", "needs", "feed"], defaults: &["os", "alert", "needs", "feed"], locked: &[], cue: Some("alert.alarm") },
    RouteRow { key: "raid_outcome", label: "Raid on us · outcome", group: "Raids", opens: "Map · Planet",
        allowed: NO_NEEDS_HUD, defaults: &["os", "alert", "feed"], locked: &[], cue: Some("alert.chime") },
    RouteRow { key: "raid_at_risk", label: "Our raid at risk", group: "Raids", opens: "Map · Planet",
        allowed: &["os", "alert", "needs", "feed"], defaults: &["alert", "needs", "feed"], locked: &[], cue: Some("alert.alarm") },
    RouteRow { key: "struct_unguarded", label: "Struct unguarded", group: "Raids", opens: "Dossier · struct",
        allowed: &["os", "alert", "needs", "feed"], defaults: &["os", "needs", "feed"], locked: &[], cue: Some("alert.hit") },
    RouteRow { key: "raid_end_ours", label: "Raid end · ours", group: "Raids", opens: "Map · Planet",
        allowed: NO_NEEDS_HUD, defaults: &["feed"], locked: &[], cue: None },
    RouteRow { key: "fleet_moves", label: "Fleet arrived or left", group: "Raids", opens: "Map · Planet",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    // Power and guild
    RouteRow { key: "power_used", label: "Power used ≥ 90%", group: "Power and guild", opens: "Energy · Power",
        allowed: ALL5, defaults: &["os", "alert", "needs", "feed", "hud"], locked: &[], cue: Some("alert.low") },
    RouteRow { key: "member_offline", label: "Member offline", group: "Power and guild", opens: "Dossier · substation",
        allowed: &["os", "alert", "needs", "feed"], defaults: &["needs", "feed"], locked: &[], cue: None },
    RouteRow { key: "join_request", label: "Join request", group: "Power and guild", opens: "Guild · Members",
        allowed: &["os", "alert", "needs", "feed"], defaults: &["os", "alert", "needs", "feed"], locked: &[], cue: Some("alert.chime") },
    RouteRow { key: "capacity", label: "Capacity changed", group: "Power and guild", opens: "Energy · Capacity",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    // Alpha and structs: desktop banners only, raised by the game window.
    RouteRow { key: "sent", label: "Alpha sent", group: "Alpha and structs", opens: "You · History",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    RouteRow { key: "received", label: "Alpha received", group: "Alpha and structs", opens: "You · History",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    RouteRow { key: "struct_work", label: "Build, mine or refine started", group: "Alpha and structs", opens: "Map · Planet",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    RouteRow { key: "struct_status", label: "Struct changed state", group: "Alpha and structs", opens: "Map · Planet",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
    // Orders and signing (the key `seat_hold` is kept: saved settings name it)
    RouteRow { key: "order_blocked", label: "Order blocked", group: "Orders and signing", opens: "Armada · the Order",
        allowed: &["os", "alert", "feed", "hud"], defaults: &["feed", "hud"], locked: &[], cue: None },
    RouteRow { key: "agent_acted", label: "Agent acted", group: "Orders and signing", opens: "Intel · History",
        allowed: NO_NEEDS_HUD, defaults: &["feed"], locked: &[], cue: None },
    RouteRow { key: "order_acted", label: "Order acted", group: "Orders and signing", opens: "Armada · the Order",
        allowed: NO_NEEDS_HUD, defaults: &["feed"], locked: &[], cue: None },
    RouteRow { key: "seat_hold", label: "Orders held by guild", group: "Orders and signing", opens: "Armada · Orders",
        allowed: &["os", "alert", "feed"], defaults: &["alert", "feed"], locked: &[], cue: None },
    RouteRow { key: "cluster_bounty", label: "Cluster bounty owed", group: "Orders and signing", opens: "Work · Cluster",
        allowed: &["os", "alert", "feed", "hud"], defaults: &["feed", "hud"], locked: &[], cue: None },
    RouteRow { key: "signing_failed", label: "Signing failed", group: "Orders and signing", opens: "System · Signing",
        allowed: NO_NEEDS_HUD, defaults: &["feed"], locked: &[], cue: None },
    // The production day (v0.24.0): raised by told.rs.
    RouteRow { key: "run_at_risk", label: "Run about to break", group: "Orders and signing", opens: "Work · Proofs",
        allowed: &["os", "alert"], defaults: &["os", "alert"], locked: &[], cue: Some("alert.low") },
    RouteRow { key: "day_short", label: "Day too short for its steps", group: "Orders and signing", opens: "Work · Proofs",
        allowed: &["os", "alert"], defaults: &["os", "alert"], locked: &[], cue: Some("alert.low") },
    RouteRow { key: "depot_power", label: "Fleet Depot short of power", group: "Power and guild", opens: "Guild · Depot",
        allowed: &["os", "alert"], defaults: &["os", "alert"], locked: &[], cue: Some("alert.low") },
    RouteRow { key: "reactor_jailed", label: "Reactor jailed", group: "Power and guild", opens: "Energy · Capacity",
        allowed: &["os", "alert", "needs"], defaults: &["os", "alert", "needs"], locked: &[], cue: Some("alert.low") },
    // Comms and system
    RouteRow { key: "mention_direct", label: "Mention or Direct", group: "Comms and system", opens: "Comms · the room",
        allowed: &["os", "alert"], defaults: &["os"], locked: &[], cue: Some("alert.chime") },
    RouteRow { key: "system_degraded", label: "System degraded", group: "Comms and system", opens: "System · Status",
        allowed: NO_NEEDS_HUD, defaults: &["os", "alert", "feed"], locked: &[], cue: None },
    RouteRow { key: "update", label: "App update", group: "Comms and system", opens: "System · Health",
        allowed: &["os"], defaults: &["os"], locked: &[], cue: None },
];

/// The cues a row may bind (sound-catalogue.js mount ids; `alert.alarm` … `alert.low` are
/// the table's own, silent until a file is picked for them in SOUNDS).
pub const CUES: &[(&str, &str)] = &[
    ("alert.alarm", "Alarm"),
    ("alert.chime", "Chime"),
    ("alert.hit", "Hit"),
    ("alert.low", "Low"),
    ("raid.base_raided.alert", "Alpha Base Raided · Alert"),
    ("raid.shield_breach.alert", "Shield Breach Underway · Alert"),
    ("alert.alpha_received", "Alpha Matter Received"),
];

/// Which OS channel (the older per-event switches above) belongs to which
/// row. Every channel has one: a banner with no box in the table is a banner
/// the player cannot turn off.
pub fn row_of_channel(channel: &str) -> Option<&'static str> {
    Some(match channel {
        "raid_status" | "struct_attack" | "combat_alert" | "team_threat" => "raid_on_us",
        "load" => "power_used",
        "guild_membership" => "join_request",
        "comms_dm" | "comms_mention" => "mention_direct",
        "watchdog" => "system_degraded",
        "fleet_arrive" | "fleet_depart" => "fleet_moves",
        "struct_block_build_start" | "struct_block_ore_mine_start" | "struct_block_ore_refine_start" => "struct_work",
        "struct_status" => "struct_status",
        "capacity" => "capacity",
        "sent" => "sent",
        "received" => "received",
        "update" => "update",
        _ => return None,
    })
}

pub fn route_row(key: &str) -> Option<&'static RouteRow> {
    ROUTES.iter().find(|r| r.key == key)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct RouteCell {
    /// Touched destinations only (`os` → true/false).
    #[serde(default)]
    pub dests: BTreeMap<String, bool>,
    /// `Some(None)` = touched and set to none; absent = the row's default.
    #[serde(default, deserialize_with = "read_route_cue", skip_serializing_if = "Option::is_none")]
    pub cue: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mute_until_ms: Option<f64>,
}

// An explicit null disables a default cue. A missing field inherits it.
fn read_route_cue<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct RouteConfig {
    #[serde(default)]
    pub rows: BTreeMap<String, RouteCell>,
}

const ROUTES_FILE: &str = "notify_routes.json";

static ROUTE_CFG: LazyLock<RwLock<RouteConfig>> = LazyLock::new(|| {
    RwLock::new(if cfg!(test) {
        RouteConfig::default()
    } else {
        let mut c: RouteConfig = crate::mcp::config_store::load_config(ROUTES_FILE);
        carry_channels(&get(), &mut c, None);
        c
    })
});

fn route_cfg() -> RouteConfig {
    ROUTE_CFG.read().map(|c| c.clone()).unwrap_or_default()
}

/// Pure: is `dest` on for `row` under `cfg` (mute not applied)?
pub fn dest_on(cfg: &RouteConfig, row: &RouteRow, dest: &str) -> bool {
    if !row.allowed.contains(&dest) {
        return false;
    }
    if row.locked.contains(&dest) {
        return true;
    }
    cfg.rows
        .get(row.key)
        .and_then(|c| c.dests.get(dest).copied())
        .unwrap_or_else(|| row.defaults.contains(&dest))
}

/// Pure: the row's cue under `cfg`.
pub fn cue_of(cfg: &RouteConfig, row: &RouteRow) -> Option<String> {
    match cfg.rows.get(row.key).and_then(|c| c.cue.clone()) {
        Some(touched) => touched,
        None => row.cue.map(String::from),
    }
}

/// Pure: muted at `now`? A mute silences the interruptions (OS, Alert,
/// Sound); the record (Feed) and the work (Needs you) stay.
pub fn muted(cfg: &RouteConfig, row: &str, now: f64) -> bool {
    cfg.rows.get(row).and_then(|c| c.mute_until_ms).is_some_and(|t| t > now)
}

/// Is `dest` on for `row` right now (mute applied to the interruptions)?
/// Unknown rows fail OPEN (like `is_on`).
pub fn routed(row: &str, dest: &str) -> bool {
    let Some(r) = route_row(row) else { return true };
    let cfg = route_cfg();
    if matches!(dest, "os" | "alert" | "sound") && muted(&cfg, row, crate::hasher::types::now_millis()) {
        return false;
    }
    dest_on(&cfg, r, dest)
}

fn channel_routed_os(channel: &str) -> bool {
    row_of_channel(channel).map_or(true, |row| routed(row, "os"))
}

/// Pure: write one cell. `dest` is one of DESTS, `sound` (with `cue`) or
/// `mute` (with `minutes`; 0 unmutes).
pub fn apply_set(
    cfg: &mut RouteConfig,
    row: &str,
    dest: &str,
    on: Option<bool>,
    cue: Option<Option<String>>,
    minutes: Option<f64>,
    now: f64,
) -> Result<(), String> {
    let r = route_row(row).ok_or_else(|| format!("unknown notification row '{row}'"))?;
    let cell = cfg.rows.entry(r.key.to_string()).or_default();
    match dest {
        "sound" => {
            let c = cue.ok_or("sound takes a cue (null for none)")?;
            if let Some(id) = c.as_deref() {
                if !CUES.iter().any(|(k, _)| *k == id) {
                    return Err(format!("'{id}' is not a notification cue"));
                }
            }
            cell.cue = Some(c);
        }
        "mute" => {
            let m = minutes.unwrap_or(60.0);
            if !m.is_finite() || m < 0.0 {
                return Err("a mute lasts 0 minutes or more".into());
            }
            cell.mute_until_ms = (m > 0.0).then_some(now + m * 60_000.0);
        }
        d if DESTS.contains(&d) => {
            if !r.allowed.contains(&d) {
                return Err(format!("{} never reaches {}", r.label, dest_word(d)));
            }
            if r.locked.contains(&d) {
                return Err(format!("{} · {} is always on", r.label, dest_word(d)));
            }
            cell.dests.insert(d.to_string(), on.ok_or("a destination takes on: true or false")?);
        }
        other => return Err(format!("unknown destination '{other}'")),
    }
    Ok(())
}

fn dest_word(d: &str) -> &'static str {
    match d {
        "os" => "OS",
        "alert" => "Alert",
        "needs" => "Needs you",
        "feed" => "Feed",
        "hud" => "HUD",
        "sound" => "Sound cue",
        "mute" => "Mute",
        _ => "that surface",
    }
}

/// Pure: the table as the System / Notifications tab draws it.
pub fn routes_json(cfg: &RouteConfig, now: f64) -> serde_json::Value {
    let rows: Vec<serde_json::Value> = ROUTES
        .iter()
        .map(|r| {
            let dests: serde_json::Map<String, serde_json::Value> = DESTS
                .iter()
                .map(|d| {
                    (d.to_string(), json!({
                        "on": dest_on(cfg, r, d),
                        "allowed": r.allowed.contains(d),
                        "locked": r.locked.contains(d),
                    }))
                })
                .collect();
            let mute = cfg.rows.get(r.key).and_then(|c| c.mute_until_ms).filter(|t| *t > now);
            json!({
                "row": r.key,
                "label": r.label,
                "group": r.group,
                "opens": r.opens,
                "dests": dests,
                "cue": cue_of(cfg, r),
                "mute_until_ms": mute,
            })
        })
        .collect();
    let groups: Vec<&str> = ROUTES.iter().fold(Vec::new(), |mut g, r| {
        if !g.contains(&r.group) {
            g.push(r.group);
        }
        g
    });
    json!({
        "rows": rows,
        "groups": groups,
        "dests": DESTS,
        "cues": CUES.iter().map(|(id, label)| json!({ "id": id, "label": label })).collect::<Vec<_>>(),
        "permission": permission_granted(),
    })
}

/// `mcp_notify_routes()` → `{rows:[{row, label, group, opens, dests:{os:{on,allowed,locked},…}, cue, mute_until_ms}], groups, dests, cues, permission}`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_notify_routes() -> serde_json::Value {
    routes_json(&route_cfg(), crate::hasher::types::now_millis())
}

/// `mcp_notify_route_set({row, dest, on?, cue?, minutes?})` → the table.
/// `dest` ∈ os · alert · needs · feed · hud, or `sound` (`cue`: a mount id or
/// null) or `mute` (`minutes`, 0 unmutes). Trusted windows only.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_notify_route_set(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    row: String,
    dest: String,
    on: Option<bool>,
    cue: Option<serde_json::Value>,
    minutes: Option<f64>,
) -> Result<serde_json::Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    notify_route_set_impl(app, row, dest, on, cue, minutes)
}

// Normalize the IPC sound value before applying the existing route rules.
fn route_cue_arg(dest: &str, cue: Option<serde_json::Value>) -> Result<Option<Option<String>>, String> {
    match cue {
        Some(serde_json::Value::String(id)) => Ok(Some(Some(id))),
        // Tauri decodes an explicit JSON null into None for Option<Value>.
        None | Some(serde_json::Value::Null) if dest == "sound" => Ok(Some(None)),
        None => Ok(None),
        _ => Err("sound takes a cue ID or null".into()),
    }
}

/// `mcp_notify_route_set` past its window gate: the web board's route, where the
/// bearer token is the operator.
pub(crate) fn notify_route_set_impl(
    app: tauri::AppHandle,
    row: String,
    dest: String,
    on: Option<bool>,
    cue: Option<serde_json::Value>,
    minutes: Option<f64>,
) -> Result<serde_json::Value, String> {
    let cue = route_cue_arg(&dest, cue)?;
    commit_route_edit(app, |cfg, now| {
        let mut next = cfg.clone();
        apply_set(&mut next, &row, &dest, on, cue, minutes, now)?;
        Ok(next)
    })
}

#[derive(Deserialize)]
pub struct RouteEdit {
    before: serde_json::Value,
    after: serde_json::Value,
}

fn edited_route(cfg: &RouteConfig, key: &str, edits: &BTreeMap<String, RouteEdit>, now: f64) -> Result<RouteConfig, String> {
    let row = route_row(key).ok_or("Notification event unavailable.")?;
    if edits.is_empty() { return Err("No rule edits to save.".into()); }
    let mut next = cfg.clone();
    for (dest, edit) in edits {
        let observed = match dest.as_str() {
            "sound" => json!(cue_of(cfg, row)),
            "mute" => json!(cfg.rows.get(key).and_then(|c| c.mute_until_ms).filter(|t| *t > now)),
            d if DESTS.contains(&d) => json!(dest_on(cfg, row, d)),
            _ => return Err("Unknown delivery setting.".into()),
        };
        let same = if dest == "mute" && observed.is_number() {
            observed.as_f64() == edit.before.as_f64()
        } else {
            observed == edit.before
        };
        if !same {
            return Err(format!("{} changed elsewhere. Refresh and review this rule.", dest_word(dest)));
        }
        match dest.as_str() {
            "mute" => {
                let minutes = edit.after.as_u64().ok_or("Choose a whole number of minutes.")?;
                apply_set(&mut next, key, dest, None, None, Some(minutes as f64), now)?;
            }
            "sound" => {
                let cue = route_cue_arg(dest, Some(edit.after.clone()))?;
                apply_set(&mut next, key, dest, None, cue, None, now)?;
            }
            _ => apply_set(&mut next, key, dest, edit.after.as_bool(), None, None, now)?,
        }
    }
    Ok(next)
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_notify_route_edit(
    window: tauri::WebviewWindow, app: tauri::AppHandle, row: String, edits: BTreeMap<String, RouteEdit>,
) -> Result<serde_json::Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    notify_route_edit_impl(app, row, edits)
}

pub(crate) fn notify_route_edit_impl(
    app: tauri::AppHandle, row: String, edits: BTreeMap<String, RouteEdit>,
) -> Result<serde_json::Value, String> {
    commit_route_edit(app, |cfg, now| edited_route(cfg, &row, &edits, now))
}

fn commit_route_edit(
    app: tauri::AppHandle,
    edit: impl FnOnce(&RouteConfig, f64) -> Result<RouteConfig, String>,
) -> Result<serde_json::Value, String> {
    let now = crate::hasher::types::now_millis();
    let next = {
        let mut cfg = ROUTE_CFG.write().map_err(|_| "Notification routes unavailable.")?;
        let next = edit(&cfg, now)?;
        crate::mcp::config_store::try_save_config(ROUTES_FILE, &next)?;
        *cfg = next.clone();
        next
    };
    let out = routes_json(&next, now);
    let _ = crate::mcp::events::emit(&app, crate::mcp::events::AppEvent::NotifyRoutes(out.clone()));
    crate::mcp::needs_you::nudge();
    Ok(out)
}

// ── Firing a row ────────────────────────────────────────────────────────────

/// Pure: what one firing of `row` reaches (mute applied), as the
/// `notify-route` payload the windows act on. `None` when it reaches no
/// interrupting surface.
pub fn fire_payload(cfg: &RouteConfig, row: &str, words: &str, target: Option<&str>, now: f64) -> Option<serde_json::Value> {
    let r = route_row(row)?;
    let quiet = muted(cfg, row, now);
    let alert = !quiet && dest_on(cfg, r, "alert");
    let hud = dest_on(cfg, r, "hud");
    let cue = if quiet { None } else { cue_of(cfg, r) };
    if !alert && !hud && cue.is_none() {
        return None;
    }
    Some(json!({
        "row": r.key,
        "label": r.label,
        "words": words,
        "target": target,
        "opens": r.opens,
        "alert": alert,
        "hud": hud,
        "cue": cue,
    }))
}

static FIRED: LazyLock<std::sync::Mutex<std::collections::VecDeque<String>>> =
    LazyLock::new(|| std::sync::Mutex::new(std::collections::VecDeque::new()));

/// Fire `row` once per `cause` (a line id, a Needs-you key): the windows
/// draw the Alert chip / HUD / play the cue (`notify-route`), and the OS
/// banner goes out here when `os_here` (rows whose source has no OS path of
/// its own; a row with a channel keeps its own call, gated by `is_on`).
pub fn fire(row: &str, cause: &str, words: &str, target: Option<&str>, os_here: bool) {
    if cfg!(test) {
        return;
    }
    let key = format!("{row}|{cause}");
    {
        let mut f = FIRED.lock().unwrap_or_else(|e| e.into_inner());
        if f.contains(&key) {
            return;
        }
        if f.len() >= 512 {
            f.pop_front();
        }
        f.push_back(key);
    }
    let cfg = route_cfg();
    let now = crate::hasher::types::now_millis();
    let os = os_here && routed(row, "os") && get().enabled;
    let mut reached: Vec<&str> = if os && permission_granted() { vec!["os"] } else { vec![] };
    if let (Some(p), Some(app)) = (fire_payload(&cfg, row, words, target, now), APP.get()) {
        reached.extend(["alert", "hud"].into_iter().filter(|k| p[*k] == true));
        if !p["cue"].is_null() {
            reached.push("sound");
        }
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::NotifyRoute(p));
    }
    crate::mcp::told::note(row, route_row(row).map_or(row, |r| r.label), words, target, &reached);
    if os {
        let title = route_row(row).map(|r| r.label).unwrap_or("Structs");
        notify_target(title, words, target);
    }
}

#[cfg(test)]
mod route_tests {
    use super::*;

    #[test]
    fn rows_are_unique_and_defaults_stay_inside_what_a_row_reaches() {
        let mut seen = std::collections::HashSet::new();
        for r in ROUTES {
            assert!(seen.insert(r.key), "duplicate row {}", r.key);
            for d in r.defaults.iter().chain(r.locked.iter()) {
                assert!(r.allowed.contains(d), "{} defaults to {d} it never reaches", r.key);
            }
            if let Some(c) = r.cue {
                assert!(CUES.iter().any(|(k, _)| *k == c), "{} cue {c} is not offered", r.key);
            }
        }
        assert_eq!(ROUTES.len(), 27);
    }

    #[test]
    fn raid_on_us_never_reaches_the_hud() {
        // Raids on us are too common to hold a chip over the game (owner, 2026-12-03).
        let mut cfg = RouteConfig::default();
        let r = route_row("raid_on_us").unwrap();
        assert!(!dest_on(&cfg, r, "hud"));
        assert!(apply_set(&mut cfg, "raid_on_us", "hud", Some(true), None, None, 0.0).is_err());
        assert!(dest_on(&cfg, r, "needs") && dest_on(&cfg, r, "alert"));
    }

    #[test]
    fn a_surface_a_row_never_reaches_cannot_be_switched_on() {
        let mut cfg = RouteConfig::default();
        let e = apply_set(&mut cfg, "raid_end_ours", "hud", Some(true), None, None, 0.0).unwrap_err();
        assert_eq!(e, "Raid end · ours never reaches HUD");
        assert!(!dest_on(&cfg, route_row("raid_end_ours").unwrap(), "hud"));
        assert!(apply_set(&mut cfg, "no_row", "feed", Some(true), None, None, 0.0).is_err());
    }

    #[test]
    fn each_row_routes_to_its_chosen_destinations() {
        let mut cfg = RouteConfig::default();
        // Join request: Needs you off, Feed on, OS off.
        apply_set(&mut cfg, "join_request", "needs", Some(false), None, None, 0.0).unwrap();
        apply_set(&mut cfg, "join_request", "os", Some(false), None, None, 0.0).unwrap();
        let r = route_row("join_request").unwrap();
        assert!(!dest_on(&cfg, r, "needs"));
        assert!(!dest_on(&cfg, r, "os"));
        assert!(dest_on(&cfg, r, "feed"));
        assert!(dest_on(&cfg, r, "alert"));
        // Untouched rows keep their defaults.
        assert!(dest_on(&cfg, route_row("agent_acted").unwrap(), "feed"));
        assert!(!dest_on(&cfg, route_row("agent_acted").unwrap(), "alert"));
    }

    #[test]
    fn sound_binds_a_catalogue_cue_or_none() {
        assert_eq!(route_cue_arg("sound", None).unwrap(), Some(None));
        assert_eq!(route_cue_arg("sound", Some(serde_json::Value::Null)).unwrap(), Some(None));
        assert_eq!(route_cue_arg("feed", None).unwrap(), None);
        assert!(route_cue_arg("sound", Some(serde_json::Value::Bool(false))).is_err());
        let mut cfg = RouteConfig::default();
        let r = route_row("raid_end_ours").unwrap();
        assert_eq!(cue_of(&cfg, r), None);
        apply_set(&mut cfg, "raid_end_ours", "sound", None, Some(Some("alert.chime".into())), None, 0.0).unwrap();
        assert_eq!(cue_of(&cfg, r).as_deref(), Some("alert.chime"));
        apply_set(&mut cfg, "raid_on_us", "sound", None, Some(None), None, 0.0).unwrap();
        assert_eq!(cue_of(&cfg, route_row("raid_on_us").unwrap()), None);
        assert!(apply_set(&mut cfg, "raid_on_us", "sound", None, Some(Some("music.ambient".into())), None, 0.0).is_err());
    }

    #[test]
    fn a_mute_silences_interruptions_until_its_time() {
        let mut cfg = RouteConfig::default();
        apply_set(&mut cfg, "raid_outcome", "mute", None, None, Some(60.0), 1_000.0).unwrap();
        assert!(muted(&cfg, "raid_outcome", 1_000.0 + 59.0 * 60_000.0));
        assert!(!muted(&cfg, "raid_outcome", 1_000.0 + 61.0 * 60_000.0));
        assert!(fire_payload(&cfg, "raid_outcome", "Attacker left · 2-4410", Some("2-4410"), 2_000.0).is_none());
        let p = fire_payload(&cfg, "raid_outcome", "Attacker left · 2-4410", Some("2-4410"), 1_000.0 + 61.0 * 60_000.0).unwrap();
        assert_eq!(p["alert"], true);
        assert_eq!(p["cue"], "alert.chime");
        apply_set(&mut cfg, "raid_outcome", "mute", None, None, Some(0.0), 5_000.0).unwrap();
        assert!(!muted(&cfg, "raid_outcome", 5_000.0));
    }

    #[test]
    fn channels_follow_their_rows_os_column() {
        assert_eq!(row_of_channel("raid_status"), Some("raid_on_us"));
        assert_eq!(row_of_channel("comms_dm"), Some("mention_direct"));
        assert_eq!(row_of_channel("watchdog"), Some("system_degraded"));
        assert_eq!(row_of_channel("no_such_channel"), None);
    }

    #[test]
    fn every_banner_has_a_box_that_turns_it_off() {
        for (key, _, _) in CHANNELS {
            let row = row_of_channel(key).and_then(route_row).unwrap_or_else(|| panic!("'{key}' has no row"));
            assert!(row.allowed.contains(&"os") && row.defaults.contains(&"os"), "{key}");
            let mut routes = RouteConfig::default();
            apply_set(&mut routes, row.key, "os", Some(false), None, None, 0.0).unwrap();
            assert!(!dest_on(&routes, row, "os"), "{key}");
        }
    }

    #[test]
    fn the_box_the_player_sees_overrules_the_older_flag() {
        let old: NotifyConfig = serde_json::from_value(json!({ "channels": { "comms_dm": false, "comms_mention": false, "raid_status": false } })).unwrap();
        let mut routes = RouteConfig::default();
        carry_channels(&old, &mut routes, None);
        let (mention, raid) = (route_row("mention_direct").unwrap(), route_row("raid_on_us").unwrap());
        assert!(!dest_on(&routes, mention, "os"), "a row all of whose flags are off opens with its box off");
        assert!(dest_on(&routes, raid, "os") && !channel_on(&old, &routes, "raid_status") && channel_on(&old, &routes, "struct_attack"));
        apply_set(&mut routes, "mention_direct", "os", Some(true), None, None, 0.0).unwrap();
        carry_channels(&old, &mut routes, None);
        assert!(channel_on(&old, &routes, "comms_dm") && dest_on(&routes, mention, "os"), "ticked again, it sends again, and a relaunch keeps it");
        let off = NotifyConfig { enabled: false, ..old.clone() };
        assert!(!channel_on(&off, &routes, "comms_dm"), "the master switch still rules");
        carry_channels(&old, &mut routes, Some(&["comms_dm"]));
        assert!(!dest_on(&routes, mention, "os"), "a flag set the older way moves the box");
    }

    #[test]
    fn the_table_json_names_every_cell() {
        let j = routes_json(&RouteConfig::default(), 0.0);
        let rows = j["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 27);
        assert_eq!(j["groups"].as_array().unwrap().len(), 5);
        let raid = &rows[0];
        assert_eq!(raid["label"], "Raid on us");
        assert_eq!(raid["dests"]["hud"]["allowed"], false);
        let mention = rows.iter().find(|r| r["row"] == "mention_direct").unwrap();
        assert_eq!(mention["label"], "Mention or Direct");
        assert_eq!(mention["dests"]["feed"]["allowed"], false);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reviewed_notification_rule_saves_together_and_preserves_disabled_cue() {
        use super::*;
        let original = RouteConfig::default();
        let edits = serde_json::from_value(json!({
            "sound":{"before":"alert.low","after":null},
            "os":{"before":true,"after":false},
            "mute":{"before":null,"after":15}
        })).unwrap();
        let next = edited_route(&original,"power_used",&edits,1000.0).unwrap();
        assert!(!dest_on(&next,route_row("power_used").unwrap(),"os"));
        assert!(muted(&next,"power_used",900_999.0));
        let restored: RouteConfig = serde_json::from_value(json!(next)).unwrap();
        assert_eq!(cue_of(&restored,route_row("power_used").unwrap()),None);
        assert_eq!(cue_of(&restored,route_row("raid_on_us").unwrap()).as_deref(),Some("alert.alarm"));
        assert!(edited_route(&restored,"power_used",&edits,1000.0).is_err());
        let unmute = serde_json::from_value(json!({"mute":{"before":901000,"after":0}})).unwrap();
        let resumed = edited_route(&restored,"power_used",&unmute,1500.0).unwrap();
        assert!(!muted(&resumed,"power_used",1500.0));
        let invalid = serde_json::from_value(json!({
            "os":{"before":true,"after":false},"sound":{"before":"alert.low","after":"unknown"}
        })).unwrap();
        assert!(edited_route(&original,"power_used",&invalid,1000.0).is_err());
        assert!(original.rows.is_empty());
    }

    use super::*;

    #[test]
    fn every_channel_key_is_unique() {
        let mut seen = std::collections::HashSet::new();
        for (k, _, _) in CHANNELS {
            assert!(seen.insert(*k), "duplicate notification channel key '{k}'");
        }
    }

    #[test]
    fn unknown_channel_is_rejected_not_stored() {
        assert!(set_channel("no_such_channel", false).is_err());
    }

    #[test]
    fn only_map_targets_survive() {
        assert_eq!(map_target(Some("2-33978")).as_deref(), Some("2-33978"));
        assert_eq!(map_target(Some(" 9-271 ")).as_deref(), Some("9-271"));
        assert_eq!(map_target(Some("5-2428")), None);      // a struct is not a place
        assert_eq!(map_target(Some("1-194")), None);
        assert_eq!(map_target(Some("")), None);
        assert_eq!(map_target(None), None);
    }

    #[test]
    fn comms_notifications_keep_the_receiving_identity_and_original_event() {
        let room = "comms/0-1%231-9/!ops%3Ag";
        let event = format!("{room}/event/%24raid%2F8%3Ag");
        assert_eq!(comms_target("0-1#1-9", "!ops:g", "$raid/8:g").as_deref(), Some(event.as_str()));
        assert_eq!(comms_click_route(&event), Some(event.as_str()));
        for missing in ["", "local echo", "$", "$bad\n"] {
            assert_eq!(comms_target("0-1#1-9", "!ops:g", missing).as_deref(), Some(room));
        }
        assert!(comms_target("0-1", "ops:g", "$id").is_none());
        assert!(comms_target("0-1\n", "!ops:g", "$id").is_none());
        for bad in ["settings", "comms/0-1", "comms/0-1/room", "comms/0-1/!room/event/%24bad%00"] {
            assert!(comms_click_route(bad).is_none());
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_default_click_reads_the_exact_stored_destination_and_dismiss_ignores_it() {
        use objc2_foundation::NSString;
        use objc2_user_notifications::{UNNotificationDefaultActionIdentifier, UNNotificationDismissActionIdentifier, UNNotificationRequest};
        for target in [Some("comms/0-1%231-9/!ops%3Ag/event/%24report"), Some("2-17"), None] {
            let content = notification_content("Defence", "Report", target);
            let request = UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str("test"), &content, None);
            let stored = request.content();
            assert_eq!(response_target(unsafe { UNNotificationDefaultActionIdentifier }, &stored).as_deref(), target);
            assert!(response_target(unsafe { UNNotificationDismissActionIdentifier }, &stored).is_none());
        }
    }

    #[test]
    fn primary_alert_opens_the_fleet_only_while_it_is_away() {
        assert_eq!(primary_target(Some("2-223"), Some("9-194"), Some("onStation")).as_deref(), Some("2-223"));
        assert_eq!(primary_target(Some("2-223"), Some("9-194"), Some("away")).as_deref(), Some("9-194"));
        assert_eq!(primary_target(Some("2-223"), Some("9-194"), None).as_deref(), Some("2-223"));
        assert_eq!(primary_target(None, Some("9-194"), None).as_deref(), Some("9-194"));
        assert_eq!(primary_target(None, None, None), None);
    }

    /// An untouched channel is ON. This is what stops a new CHANNELS entry (or
    /// an older config file on disk) from arriving silently muted.
    #[test]
    fn absent_channel_defaults_on() {
        let c = NotifyConfig::default();
        assert!(*c.channels.get("raid_status").unwrap_or(&true));
    }
}

// ── macOS: UNUserNotificationCenter ──

#[cfg(target_os = "macos")]
fn is_bundled() -> bool {
    use objc2_foundation::NSBundle;
    let bundle = NSBundle::mainBundle();
    bundle.bundleIdentifier().is_some()
}

#[cfg(target_os = "macos")]
fn platform_request_permission() {
    if !is_bundled() {
        eprintln!("[Structs] Not running as .app bundle — notifications disabled in dev mode");
        return;
    }

    use objc2::runtime::Bool;
    use objc2_foundation::NSError;
    use objc2_user_notifications::{UNAuthorizationOptions, UNUserNotificationCenter};

    let center = UNUserNotificationCenter::currentNotificationCenter();

    // Install delegate for foreground notification delivery
    install_delegate();

    let options = UNAuthorizationOptions::Alert
        | UNAuthorizationOptions::Sound
        | UNAuthorizationOptions::Badge;

    let handler = block2::RcBlock::new(|granted: Bool, error: *mut NSError| {
        let granted = granted.as_bool();
        if !error.is_null() {
            let err = unsafe { &*error };
            eprintln!(
                "[Structs] Notification permission error: {}",
                err.localizedDescription()
            );
        }
        eprintln!("[Structs] Notification permission granted: {}", granted);
        PERMISSION_GRANTED.store(granted, Ordering::Relaxed);
    });

    center.requestAuthorizationWithOptions_completionHandler(options, &handler);
}

/// Install a delegate on UNUserNotificationCenter using raw ObjC FFI.
/// This tells macOS to show banner + sound even when the app is in the foreground.
#[cfg(target_os = "macos")]
fn install_delegate() {
    use objc2::runtime::{AnyClass, AnyObject};
    use objc2::sel;

    unsafe {
        // Create delegate class using raw FFI to avoid lifetime/type issues
        let superclass = objc2::ffi::objc_getClass(c"NSObject".as_ptr());
        let cls = objc2::ffi::objc_allocateClassPair(superclass as _, c"StructsNotificationDelegate".as_ptr(), 0);
        if cls.is_null() {
            // Class already exists (hot reload), get existing
            let cls = objc2::ffi::objc_getClass(c"StructsNotificationDelegate".as_ptr());
            if cls.is_null() {
                eprintln!("[Structs] Failed to create notification delegate class");
                return;
            }
            set_delegate(cls as _);
            return;
        }

        // willPresentNotification:withCompletionHandler:
        unsafe extern "C" fn will_present(
            _this: *mut std::ffi::c_void,
            _cmd: *mut std::ffi::c_void,
            _center: *mut std::ffi::c_void,
            _notification: *mut std::ffi::c_void,
            handler: *const block2::Block<dyn Fn(usize)>,
        ) {
            // Banner (1<<4=16) + Sound (1<<1=2) + List (1<<3=8)
            (*handler).call((16 | 2 | 8,));
        }

        let sel = sel!(userNotificationCenter:willPresentNotification:withCompletionHandler:);
        let imp: objc2::runtime::Imp = std::mem::transmute(will_present as *const ());
        objc2::ffi::class_addMethod(
            cls as *mut AnyClass,
            sel,
            imp,
            c"v@:@@@?".as_ptr(),
        );

        // userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:
        // — the player clicked (or acted on) a delivered alert. The alert's
        // `userInfo.target` identifies its map or Comms destination; an alert
        // without one (an update nudge, a watchdog line) opens nothing.
        // Dismissing is an action too, and must not open anything.
        unsafe extern "C" fn did_receive(
            _this: *mut std::ffi::c_void,
            _cmd: *mut std::ffi::c_void,
            _center: *mut std::ffi::c_void,
            response: *mut std::ffi::c_void,
            handler: *const block2::Block<dyn Fn()>,
        ) {
            if let Some(target) = clicked_target(response) {
                open_target(&target);
            }
            (*handler).call(());
        }

        let sel2 = sel!(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:);
        let imp2: objc2::runtime::Imp = std::mem::transmute(did_receive as *const ());
        objc2::ffi::class_addMethod(
            cls as *mut AnyClass,
            sel2,
            imp2,
            c"v@:@@@?".as_ptr(),
        );

        objc2::ffi::objc_registerClassPair(cls);
        set_delegate(cls as _);
    }

    unsafe fn set_delegate(cls: *const std::ffi::c_void) {
        let delegate: *mut AnyObject = objc2::msg_send![cls as *const AnyClass, new];
        let center_cls = AnyClass::get(c"UNUserNotificationCenter").unwrap();
        let center: *mut AnyObject = objc2::msg_send![center_cls, currentNotificationCenter];
        let _: () = objc2::msg_send![center, setDelegate: delegate];
        eprintln!("[Structs] Notification delegate installed (foreground delivery enabled)");
    }
}

/// The destination a clicked notification carries, if the click was the
/// default action (the banner itself) and the alert had one.
#[cfg(target_os = "macos")]
unsafe fn clicked_target(response: *mut std::ffi::c_void) -> Option<String> {
    use objc2_user_notifications::UNNotificationResponse;
    let response = (response as *const UNNotificationResponse).as_ref()?;
    response_target(&response.actionIdentifier(), &response.notification().request().content())
}

#[cfg(target_os = "macos")]
fn response_target(action: &objc2_foundation::NSString, content: &objc2_user_notifications::UNNotificationContent) -> Option<String> {
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSDictionary, NSString};
    if action != unsafe { objc2_user_notifications::UNNotificationDefaultActionIdentifier } {
        return None;
    }
    let info: objc2::rc::Retained<NSDictionary> = content.userInfo();
    let key = NSString::from_str(USER_INFO_TARGET);
    let value: objc2::rc::Retained<AnyObject> = info.objectForKey(&*key)?;
    let s: &NSString = value.downcast_ref::<NSString>()?;
    Some(s.to_string())
}

/// Property-list key holding the validated click destination.
const USER_INFO_TARGET: &str = "target";

#[cfg(target_os = "macos")]
fn notification_content(title: &str, body: &str, target: Option<&str>) -> objc2::rc::Retained<objc2_user_notifications::UNMutableNotificationContent> {
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSDictionary, NSString};
    use objc2_user_notifications::{UNMutableNotificationContent, UNNotificationSound};
    let content = UNMutableNotificationContent::new();
    content.setTitle(&NSString::from_str(title));
    content.setBody(&NSString::from_str(body));
    content.setSound(Some(&UNNotificationSound::defaultSound()));
    if let Some(t) = target {
        let key = NSString::from_str(USER_INFO_TARGET);
        let val = NSString::from_str(t);
        let val_obj: &AnyObject = &val;
        let info: objc2::rc::Retained<NSDictionary<NSString, AnyObject>> =
            NSDictionary::from_slices(&[&*key], &[val_obj]);
        // The dictionary holds only property-list values (one string), which
        // is what userInfo requires. `setUserInfo` is typed over untyped
        // keys; an NSString-keyed dictionary IS one, so the cast is sound.
        let info: objc2::rc::Retained<NSDictionary> = unsafe { objc2::rc::Retained::cast_unchecked(info) };
        unsafe { content.setUserInfo(&info) };
    }

    content
}

#[cfg(target_os = "macos")]
fn platform_send(title: &str, body: &str, target: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    use objc2_foundation::{NSError, NSString, NSUUID};
    use objc2_user_notifications::{UNNotificationRequest, UNUserNotificationCenter};
    let content = notification_content(title, body, target);
    let identifier = NSUUID::UUID().UUIDString().to_string();
    let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
        &NSString::from_str(&identifier),
        &content,
        None,
    );

    let center = UNUserNotificationCenter::currentNotificationCenter();

    let handler = block2::RcBlock::new(|error: *mut NSError| {
        if !error.is_null() {
            let err = unsafe { &*error };
            eprintln!(
                "[Structs] Failed to deliver notification: {}",
                err.localizedDescription()
            );
        } else {
            eprintln!("[Structs] Notification delivered successfully");
        }
    });

    center.addNotificationRequest_withCompletionHandler(&request, Some(&handler));

    Ok(())
}

// ── Windows / Linux: notify-rust ──

#[cfg(not(target_os = "macos"))]
fn platform_request_permission() {
    PERMISSION_GRANTED.store(true, Ordering::Relaxed);
}

#[cfg(not(target_os = "macos"))]
fn platform_send(title: &str, body: &str, _target: Option<&str>) -> Result<(), Box<dyn std::error::Error>> {
    // notify-rust has no click path we can hear on these platforms; the
    // target is carried for macOS only.
    notify_rust::Notification::new()
        .summary(title)
        .body(body)
        .show()?;
    Ok(())
}
