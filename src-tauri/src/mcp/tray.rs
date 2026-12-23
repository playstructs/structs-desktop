//! The menu-bar menu: what it can draw, what the player chose, and the menu
//! those two make.
//!
//! Everything here is pure or a lock away: a reading is in the catalogue only
//! if the app already holds its figure (the companion's state, the strip's
//! last read, the last Needs-you refresh, the game window's state push). The
//! menu never starts a chain read and has no timer of its own; `companion.rs`
//! draws the plan on the cadence it already had, and again when the settings
//! change.
//!
//! The settings are a file (`tray.json`), so Rust reads them with no window
//! open. Written through `mcp_config_set { domain: "tray" }`, read back in
//! `mcp_config_bundle().tray` and beside the catalogue in `mcp_tray_catalogue`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, RwLock};

const FILENAME: &str = "tray.json";
/// A menu is a glance: more rows than this and it is a window.
pub const MAX_ITEMS: usize = 8;
/// Needs listed under the count.
pub const MAX_NEEDS: usize = 3;
/// Live raids listed under the planet.
const MAX_RAIDS: usize = 3;
/// A menu row is one line; a need's title is cut to this many characters.
const ROW_CHARS: usize = 48;

// ── The catalogue ────────────────────────────────────────────────────────────

/// One reading the menu bar can draw.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Reading {
    pub id: &'static str,
    pub label: &'static str,
    /// What it shows, as the settings screen lists it.
    pub shows: &'static str,
    /// The Console screen a pick opens; `None` opens the menu overlay.
    pub route: Option<&'static str>,
    pub room: &'static str,
    /// It may be a row of the menu. `false`: the menu always carries it in
    /// its own place (Needs you, Messages), so it is offered as the title only.
    pub menu: bool,
}

const fn reading(id: &'static str, label: &'static str, shows: &'static str, route: Option<&'static str>, room: &'static str, menu: bool) -> Reading {
    Reading { id, label, shows, route, room, menu }
}

pub const CATALOGUE: &[Reading] = &[
    reading("alpha_today", "Alpha today", "Alpha earned less Alpha spent, last 24 hours", Some("lab/history/armada"), "Intel", true),
    reading("alpha", "Alpha held", "Alpha you hold", Some("assets"), "Assets", true),
    reading("alpha_hour", "Alpha an hour", "Alpha refined an hour, averaged over the day", Some("energy"), "Energy", true),
    reading("needs_you", "Needs you", "How many things wait for you", None, "Menu", false),
    reading("power_used", "Power used", "Draw as a share of supply", Some("energy/power"), "Energy", true),
    reading("headroom", "Headroom", "Supply less draw", Some("energy/power"), "Energy", true),
    reading("replicants", "Replicants", "How many Replicants you run", Some("armada/replicate"), "Armada", true),
    reading("cluster", "Cluster", "In sync or on your own, and with whom", Some("cluster/cluster"), "Work", true),
    reading("messages", "Messages", "Unread messages", Some("comms"), "Messages", false),
    reading("orders_blocked", "Orders stuck", "Orders that cannot act", Some("armada/orders"), "Armada", true),
    reading("proofs", "Proofs waiting", "Proofs waiting for the hash engine", Some("cluster/queue"), "Work", true),
    reading("hash_rate", "Hash rate", "What the hash engine is doing", Some("cluster/engine"), "Work", true),
    reading("raids_on_us", "Raids on us", "Live raids on your planets", Some("war/fights"), "War", true),
    reading("ore", "Ore held", "Ore waiting to be refined", Some("energy"), "Energy", true),
    reading("block", "Block", "The chain's height", Some("settings/status"), "System", true),
];

pub fn known(id: &str) -> Option<&'static Reading> {
    CATALOGUE.iter().find(|r| r.id == id)
}

/// The rail, as the menu's Open submenu lists it (`ROOMS` in console/menu.js).
pub const ROOMS: &[(&str, &str)] = &[
    ("command", "Command"), ("armada", "Armada"), ("war", "War"), ("energy", "Energy"), ("assets", "Assets"), ("guild", "Guild"), ("cluster", "Work"),
    ("lab", "Intel"), ("sim", "Sim"), ("settings", "System"),
];

// ── The settings ─────────────────────────────────────────────────────────────

/// What the player chose. The default is the menu as it was before it could
/// be changed: the day's Alpha in the menu bar, then power, Replicants and the
/// Cluster.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TraySettings {
    /// A reading's id, or `none` for the icon alone.
    #[serde(default = "default_title")]
    pub title: String,
    #[serde(default = "default_items")]
    pub items: Vec<String>,
    #[serde(default = "yes")]
    pub rooms: bool,
    #[serde(default = "yes")]
    pub maps: bool,
}

fn default_title() -> String { "alpha_today".into() }
fn default_items() -> Vec<String> { vec!["power_used".into(), "replicants".into(), "cluster".into()] }
fn yes() -> bool { true }

impl Default for TraySettings {
    fn default() -> Self {
        TraySettings { title: default_title(), items: default_items(), rooms: true, maps: true }
    }
}

/// A stored file made safe to draw: unknown readings and repeats dropped, not
/// refused, so a reading retired in a later build never empties the menu bar.
pub fn tidy(mut s: TraySettings) -> TraySettings {
    if s.title != "none" && known(&s.title).is_none() {
        s.title = default_title();
    }
    let mut seen = std::collections::HashSet::new();
    s.items.retain(|id| known(id).is_some_and(|r| r.menu) && seen.insert(id.clone()));
    s.items.truncate(MAX_ITEMS);
    s
}

/// A change from the settings screen, over what is saved now. Strict: a field
/// that is present must be right, and the refusal says which was not.
pub fn merge(now: &TraySettings, change: &Value) -> Result<TraySettings, String> {
    let obj = change.as_object().ok_or("tray: settings object required")?;
    let mut next = now.clone();
    for (k, v) in obj {
        match k.as_str() {
            "title" => {
                let id = v.as_str().ok_or("tray: title must be a reading or 'none'")?;
                if id != "none" && known(id).is_none() {
                    return Err(format!("'{id}' is not a reading the menu bar can show"));
                }
                next.title = id.to_string();
            }
            "items" => {
                let list = v.as_array().ok_or("tray: items must be a list of readings")?;
                if list.len() > MAX_ITEMS {
                    return Err(format!("The menu holds {MAX_ITEMS} readings at most"));
                }
                let mut items: Vec<String> = Vec::new();
                for it in list {
                    let id = it.as_str().ok_or("tray: items must be a list of readings")?;
                    match known(id) {
                        None => return Err(format!("'{id}' is not a reading the menu bar can show")),
                        Some(r) if !r.menu => return Err(format!("{} already has its own row in the menu", r.label)),
                        Some(_) if items.iter().any(|x| x == id) => return Err(format!("'{id}' is in the menu twice")),
                        Some(_) => items.push(id.to_string()),
                    }
                }
                next.items = items;
            }
            "rooms" => next.rooms = v.as_bool().ok_or("tray: rooms must be on or off")?,
            "maps" => next.maps = v.as_bool().ok_or("tray: maps must be on or off")?,
            other => return Err(format!("tray: '{other}' is not a setting")),
        }
    }
    Ok(next)
}

static SETTINGS: LazyLock<RwLock<TraySettings>> =
    LazyLock::new(|| RwLock::new(tidy(crate::mcp::config_store::load_config(FILENAME))));

pub fn get() -> TraySettings {
    SETTINGS.read().map(|s| s.clone()).unwrap_or_default()
}

/// Save a change. The file is written before the answer is given: a setting
/// the next launch would not find is not saved.
pub fn set(change: &Value) -> Result<TraySettings, String> {
    let mut slot = SETTINGS.write().map_err(|_| "Menu bar settings unavailable")?;
    let next = merge(&slot, change)?;
    crate::mcp::config_store::try_save_config(FILENAME, &next)?;
    *slot = next.clone();
    Ok(next)
}

/// The catalogue and the settings in one answer, for the settings screen.
pub fn catalogue_json() -> Value {
    json!({ "catalogue": CATALOGUE, "settings": get(), "max_items": MAX_ITEMS })
}

#[tauri::command(async)]
pub fn mcp_tray_catalogue() -> Result<Value, String> {
    Ok(catalogue_json())
}

// ── Where a need is fixed ────────────────────────────────────────────────────
// `needRoute` in console/menu.js, for a row as Rust holds it. A test below
// reads that file and holds the two tables together.

const NEED: &[(&str, &str)] = &[
    ("raid_on_us", "war/fights"), ("response", "war/fights"), ("unguarded", "armada/orders/defend"), ("raid_advise", "war/fights"),
    ("agent", "settings/status/agents"), ("join", "guild/members"), ("dark", "energy/stations"), ("rally", "guild/command"), ("war_plan", "guild/command"),
    ("invite", "guild/inbox"),
];
const NEED_ROOM: &[(&str, &str)] = &[("military", "armada"), ("industry", "energy"), ("galaxy", "guild"), ("system", "settings"), ("now", "command")];

fn is_id(v: Option<&Value>, kind: &str) -> Option<String> {
    let s = v?.as_str()?;
    let (k, n) = s.split_once('-')?;
    (k == kind && !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())).then(|| s.to_string())
}

/// The Console screen that answers a need. Pure.
pub fn need_route(kind: &str, room: &str, act: &str, args: &Value) -> String {
    if kind == "raid_on_us" && act == "map" {
        if let Some(p) = is_id(args.get("planet_id"), "2") { return format!("map/{p}"); }
    }
    if kind == "rally" && act == "map" {
        if let Some(p) = is_id(args.get("planet"), "2") { return format!("map/{p}"); }
    }
    // Someone asking to join opens the guild they asked, which may be a
    // founder's and not the one you serve in.
    if kind == "join" {
        if let Some(g) = is_id(args.get("guild_id"), "0") { return format!("guild/members/{g}"); }
    }
    // An invitation: the conversation it is in, or the guild's own members
    // when it came by code.
    if kind == "invite" {
        if let Some(p) = is_id(args.get("player_id"), "1") { return format!("comms/dm/{p}"); }
        if let Some(g) = is_id(args.get("guild_id"), "0") { return format!("guild/members/{g}"); }
    }
    if kind == "dark" {
        // A player with no power opens where that player IS (console/menu.js
        // needRoute): our replicant on the roster, anyone else among the
        // guild's members; several, the members on that station. A row that
        // carries a sized Feed, or names no one, opens the station.
        let station = is_id(args.get("substation_id"), "4");
        let dark: Vec<(String, bool)> = args.get("dark").and_then(|d| d.as_array()).map(|a| {
            a.iter().filter_map(|d| Some((is_id(d.get("id"), "1")?, d.get("ours").and_then(|o| o.as_bool()).unwrap_or(false)))).collect()
        }).unwrap_or_default();
        let sized = args.get("sources").and_then(|s| s.as_array()).is_some_and(|s| !s.is_empty());
        if !sized {
            if let [(id, ours)] = dark.as_slice() {
                return if *ours { format!("armada/roster/{id}") } else { format!("guild/members/player/{id}") };
            }
            if dark.len() > 1 && dark.iter().any(|(_, ours)| !ours) {
                if let Some(s) = &station { return format!("guild/members/station/{s}"); }
            }
        }
        if let Some(s) = station { return format!("energy/stations/{s}"); }
    }
    let pick = |table: &[(&str, &'static str)], key: &str| table.iter().find(|(k, _)| *k == key).map(|(_, r)| *r);
    pick(NEED, kind).or_else(|| pick(NEED_ROOM, room)).unwrap_or("armada").to_string()
}

fn snake<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v).ok().and_then(|v| v.as_str().map(String::from)).unwrap_or_default()
}

/// The last Needs-you rows as the menu lists them: `[{title, route}]`, and
/// the planets with a live raid on the account.
pub fn needs_json(rows: &[crate::mcp::needs_you::NeedRow]) -> (Value, Value) {
    let list: Vec<Value> = rows.iter().take(MAX_NEEDS).map(|r| {
        json!({ "title": r.title, "route": need_route(&snake(&r.kind), &snake(&r.room), &r.plan.act, &r.plan.args) })
    }).collect();
    let mut raids: Vec<String> = rows.iter()
        .filter(|r| r.kind == crate::mcp::needs_you::NeedKind::RaidOnUs)
        .filter_map(|r| is_id(r.plan.args.get("planet_id"), "2").or_else(|| is_id(Some(&json!(r.subject.id)), "2")))
        .collect();
    raids.sort();
    raids.dedup();
    (Value::Array(list), json!(raids))
}

// ── The words ────────────────────────────────────────────────────────────────

const DASH: &str = "\u{2014}";

fn num(state: &Value, key: &str) -> Option<f64> {
    state.get(key).and_then(|v| v.as_f64()).filter(|n| n.is_finite())
}
fn count(state: &Value, key: &str) -> Option<u64> {
    state.get(key).and_then(|v| v.as_u64())
}
fn labelled(label: &str, value: Option<String>) -> String {
    format!("{label} {}", value.unwrap_or_else(|| DASH.into()))
}

/// What a reading says, as a menu row and as the menu-bar title. A figure the
/// app has not read is an em dash, never a zero. Pure.
pub fn words(id: &str, state: &Value) -> Option<String> {
    use crate::mcp::companion::{day_net_words, group, tray_rows};
    use crate::mcp::tools::format::{format_alpha, format_alpha_whole, format_ore, format_power};
    let r = known(id)?;
    Some(match id {
        "alpha_today" => day_net_words(state),
        "alpha" => labelled(r.label, num(state, "alpha_held").map(format_alpha_whole)),
        "alpha_hour" => labelled(r.label, num(state, "alpha_per_hour").map(format_alpha)),
        "needs_you" => tray_rows(state).needs,
        "power_used" => tray_rows(state).power,
        "headroom" => labelled(r.label, num(state, "headroom_mw").map(format_power)),
        "replicants" => tray_rows(state).replicants,
        "cluster" => tray_rows(state).cluster,
        "messages" => messages_words(state).unwrap_or_else(|| labelled(r.label, None)),
        "orders_blocked" => labelled(r.label, count(state, "orders_blocked").map(group)),
        "proofs" => labelled(r.label, count(state, "proofs").map(group)),
        "hash_rate" => labelled(r.label, state.get("hash_rate").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from)),
        "raids_on_us" => labelled(r.label, state.get("raids").and_then(|v| v.as_array()).map(|a| group(a.len() as u64))),
        "ore" => labelled(r.label, num(state, "ore").map(format_ore)),
        "block" => labelled(r.label, count(state, "block").filter(|h| *h > 0).map(group)),
        _ => return None,
    })
}

/// `Messages · 3 unread`, `Messages` when all are read; `None` while not
/// signed in to chat (the row is absent).
fn messages_words(state: &Value) -> Option<String> {
    if state.get("chat").and_then(|v| v.as_bool()) != Some(true) {
        return None;
    }
    Some(match count(state, "unread") {
        Some(n) if n > 0 => format!("Messages \u{b7} {} unread", crate::mcp::companion::group(n)),
        _ => "Messages".into(),
    })
}

/// The menu-bar line: the verdict word while it is not OK, then the chosen
/// reading. `None`: the icon alone. Pure.
pub fn title(state: &Value, settings: &TraySettings) -> Option<String> {
    if settings.title == "none" {
        return None;
    }
    let reading = words(&settings.title, state)?;
    Some(match state.get("verdict").and_then(|v| v.as_str()) {
        Some("degraded") => format!(" Degraded \u{b7} {reading}"),
        Some("stopped") => format!(" Stopped \u{b7} {reading}"),
        _ => format!(" {reading}"),
    })
}

// ── The menu ─────────────────────────────────────────────────────────────────

pub const ID_NEEDS: &str = "tray_needs";
pub const ID_TROUBLE: &str = "tray_trouble";
pub const ID_BOARD: &str = "tray_board";
pub const ID_PET: &str = "tray_pet";
pub const ID_GAME: &str = "tray_game";
pub const ID_MESSAGES: &str = "tray_messages";
const GO: &str = "tray_go:";

/// One row: its id says what a pick does (`pick`), its text is what it reads.
#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub id: String,
    pub text: String,
    pub accel: Option<&'static str>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Item {
    Row(Row),
    Sep,
    Sub { text: &'static str, rows: Vec<Row> },
    Quit,
}

/// What a pick does.
#[derive(Debug, Clone, PartialEq)]
pub enum Pick {
    /// The menu overlay (⌘K).
    Menu,
    /// The Console where it was left.
    Console,
    /// The Console at a route.
    Route(String),
    Health,
    Pet,
    /// The game window, raised.
    Game,
    /// The Messages window, opened or raised.
    MessagesWindow,
}

/// A row that opens the Console at `route`. `slot` keeps ids apart when two
/// rows open the same screen.
fn go(slot: &str, route: &str, text: String) -> Row {
    Row { id: format!("{GO}{slot}:{route}"), text, accel: None }
}

/// The pick a menu id stands for; `None` for an id that is not ours or whose
/// route the Console would refuse.
pub fn pick(id: &str) -> Option<Pick> {
    match id {
        ID_NEEDS => Some(Pick::Menu),
        ID_BOARD => Some(Pick::Console),
        ID_TROUBLE => Some(Pick::Health),
        ID_PET => Some(Pick::Pet),
        ID_GAME => Some(Pick::Game),
        ID_MESSAGES => Some(Pick::MessagesWindow),
        _ => {
            let (_, route) = id.strip_prefix(GO)?.split_once(':')?;
            crate::mcp::command_windows::console_route(route).ok().map(|r| Pick::Route(r.to_string()))
        }
    }
}

/// Text from the chain or from strangers, as one menu line: no control
/// characters, cut to length, and `&` doubled (a lone one is read as a key
/// mnemonic by the native menu).
fn line(text: &str) -> String {
    let flat: String = text.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let flat = flat.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = if flat.chars().count() > ROW_CHARS {
        flat.chars().take(ROW_CHARS - 1).chain(std::iter::once('\u{2026}')).collect()
    } else {
        flat
    };
    cut.replace('&', "&&")
}

/// The whole menu for a state and the player's settings. `pet`: the
/// companion's row when that feature is on (its text says what a pick does).
/// Pure.
pub fn plan(state: &Value, settings: &TraySettings, pet: Option<&str>) -> Vec<Item> {
    let mut out: Vec<Item> = Vec::new();
    let section = |out: &mut Vec<Item>, rows: Vec<Row>| {
        if rows.is_empty() { return; }
        if !out.is_empty() { out.push(Item::Sep); }
        out.extend(rows.into_iter().map(Item::Row));
    };

    // A planet is said by its name where `planet_names` knows one, else by its id.
    let no_names = Value::Null;
    let names = state.get("planet_names").unwrap_or(&no_names);
    let place = |text: &str| crate::mcp::planet_names::in_words_from(text, names);

    // Trouble, then what waits for the player and where each is fixed.
    let mut head = Vec::new();
    if let Some(t) = state.get("trouble").and_then(|v| v.as_str()).filter(|t| !t.is_empty()) {
        head.push(Row { id: ID_TROUBLE.into(), text: line(t), accel: None });
    }
    head.push(Row { id: ID_NEEDS.into(), text: words("needs_you", state).unwrap_or_default(), accel: Some("CmdOrCtrl+K") });
    if count(state, "needs").is_some_and(|n| n > 0) {
        for (i, need) in state.get("need_rows").and_then(|v| v.as_array()).into_iter().flatten().take(MAX_NEEDS).enumerate() {
            let (Some(title), Some(route)) = (need.get("title").and_then(|v| v.as_str()), need.get("route").and_then(|v| v.as_str())) else { continue };
            if title.trim().is_empty() || crate::mcp::command_windows::console_route(route).is_err() { continue; }
            head.push(go(&format!("need{i}"), route, line(&place(title))));
        }
    }
    section(&mut out, head);

    // The player's readings, then Messages while signed in to chat.
    let mut readings: Vec<Row> = settings.items.iter()
        .filter_map(|id| known(id).filter(|r| r.menu))
        .filter_map(|r| Some(go(r.id, r.route?, words(r.id, state)?)))
        .collect();
    if let Some(text) = messages_words(state) {
        readings.push(go("messages", "comms", text));
    }
    section(&mut out, readings);

    if settings.maps {
        let mut maps = Vec::new();
        let home = is_id(state.get("planet"), "2");
        if let Some(p) = &home {
            // The planet's name, then its id: "Oymop Major (2-223)". With no name known, "Planet 2-223".
            let said = place(p);
            let text = if said == *p { format!("Planet {p}") } else { format!("{said} ({p})") };
            maps.push(go("planet", &format!("map/{p}"), line(&text)));
        }
        for p in state.get("raids").and_then(|v| v.as_array()).into_iter().flatten().filter_map(|p| is_id(Some(p), "2")).take(MAX_RAIDS) {
            maps.push(go(&format!("raid{p}"), &format!("map/{p}"), line(&place(&format!("Raid on {p}")))));
        }
        section(&mut out, maps);
    }

    if !out.is_empty() { out.push(Item::Sep); }
    out.push(Item::Row(Row { id: ID_GAME.into(), text: "Open Game".into(), accel: None }));
    out.push(Item::Row(Row { id: ID_BOARD.into(), text: "Open Console".into(), accel: None }));
    // The Messages window; the row above the maps ("Messages · 3 unread") is the Console's page.
    out.push(Item::Row(Row { id: ID_MESSAGES.into(), text: "Open Messages".into(), accel: None }));
    if settings.rooms {
        out.push(Item::Sub { text: "Open", rows: ROOMS.iter().map(|(route, label)| go(&format!("room{route}"), route, (*label).to_string())).collect() });
    }
    if let Some(text) = pet {
        out.push(Item::Row(Row { id: ID_PET.into(), text: text.to_string(), accel: None }));
    }
    out.push(Item::Sep);
    out.push(Item::Quit);
    out
}

/// Every row of a plan, submenus included, in order.
pub fn rows(plan: &[Item]) -> Vec<&Row> {
    plan.iter().flat_map(|i| match i {
        Item::Row(r) => vec![r],
        Item::Sub { rows, .. } => rows.iter().collect(),
        _ => Vec::new(),
    }).collect()
}

/// A plan's layout without its words: two plans of one shape differ only in
/// text, so the menu on screen is rewritten row by row and not rebuilt.
pub fn shape(plan: &[Item]) -> Vec<String> {
    plan.iter().flat_map(|i| match i {
        Item::Row(r) => vec![r.id.clone()],
        Item::Sep => vec!["-".into()],
        Item::Sub { text, rows } => std::iter::once(format!(">{text}")).chain(rows.iter().map(|r| format!(">{}", r.id))).collect(),
        Item::Quit => vec!["quit".into()],
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::command_windows::console_route;

    fn texts(plan: &[Item]) -> Vec<String> {
        plan.iter().map(|i| match i {
            Item::Row(r) => r.text.clone(),
            Item::Sep => "-".into(),
            Item::Sub { text, rows } => format!("{text} > {}", rows.iter().map(|r| r.text.as_str()).collect::<Vec<_>>().join(" ")),
            Item::Quit => "Quit".into(),
        }).collect()
    }

    fn busy() -> Value {
        json!({
            "verdict": "ok", "trouble": "", "alpha_today": 10_792e6, "needs": 2,
            "need_rows": [{ "title": "Raid on 2-8812", "route": "map/2-8812" }, { "title": "3 members dark", "route": "energy/stations/4-17" }],
            "power_used_pct": 84, "headroom_mw": 1_500_000.0, "replicants": 3038, "cluster_in_sync": true, "cluster_to": "1-271",
            "chat": true, "unread": 3, "orders_blocked": 1, "proofs": 14, "hash_rate": "412 MH/s", "raids": ["2-8812"],
            "block": 2_612_440u64, "planet": "2-223", "alpha_held": 7546.0, "alpha_per_hour": 95e6, "ore": 12.0,
        })
    }

    #[test]
    fn a_player_who_never_opened_the_screen_keeps_the_days_alpha_and_the_three_readings() {
        let s = TraySettings::default();
        assert_eq!((s.title.as_str(), s.items.join(" ").as_str()), ("alpha_today", "power_used replicants cluster"));
        assert_eq!(title(&busy(), &s).as_deref(), Some(" +10.79kg today"));
        let quiet = json!({ "verdict": "ok", "trouble": "", "needs": 0, "power_used_pct": 84, "replicants": 3038, "cluster_in_sync": true, "cluster_to": "1-271" });
        assert_eq!(texts(&plan(&quiet, &s, None)), ["Nothing needs you", "-", "Power used 84%", "Replicants 3,038", "Cluster in sync \u{b7} to 1-271", "-",
            "Open Game", "Open Console", "Open Messages", "Open > Command Armada War Energy Assets Guild Work Intel Sim System", "-", "Quit"]);
        // A file from before a field existed reads as the default for it.
        let old: TraySettings = serde_json::from_value(json!({ "items": ["block"] })).unwrap();
        assert_eq!(old, TraySettings { items: vec!["block".into()], ..TraySettings::default() });
    }

    #[test]
    fn a_planet_is_named_in_the_menu_where_its_name_is_known() {
        let mut st = busy();
        st["planet_names"] = json!({ "2-8812": "Oymop Major" });
        let t = texts(&plan(&st, &TraySettings::default(), None));
        assert!(t.contains(&"Raid on Oymop Major".to_string()), "{t:?}");
        assert!(!t.iter().any(|x| x.contains("2-8812")), "{t:?}");
        assert!(t.contains(&"Planet 2-223".to_string()), "an unnamed planet keeps its id: {t:?}");
        st["planet_names"] = json!({ "2-223": "Oymop Major" });
        let t = texts(&plan(&st, &TraySettings::default(), None));
        assert!(t.contains(&"Oymop Major (2-223)".to_string()), "your own planet is its name, then its id: {t:?}");
        let picks: Vec<String> = rows(&plan(&st, &TraySettings::default(), None)).iter().map(|r| r.id.clone()).collect();
        assert!(picks.iter().any(|p| p.ends_with("map/2-8812")), "the route keeps the id: {picks:?}");
    }

    #[test]
    fn the_menu_lists_needs_readings_messages_maps_rooms_in_that_order() {
        let p = plan(&busy(), &TraySettings::default(), Some("Show the companion"));
        assert_eq!(texts(&p), ["Needs you \u{b7} 2", "Raid on 2-8812", "3 members dark", "-",
            "Power used 84%", "Replicants 3,038", "Cluster in sync \u{b7} to 1-271", "Messages \u{b7} 3 unread", "-",
            "Planet 2-223", "Raid on 2-8812", "-",
            "Open Game", "Open Console", "Open Messages", "Open > Command Armada War Energy Assets Guild Work Intel Sim System", "Show the companion", "-", "Quit"]);
        let picks: Vec<Option<Pick>> = rows(&p).iter().map(|r| pick(&r.id)).collect();
        let route = |r: &str| Some(Pick::Route(r.into()));
        // "Messages · 3 unread" is the Console's page (route comms); "Open Messages" is the Messages window.
        assert_eq!(picks[..12], [Some(Pick::Menu), route("map/2-8812"), route("energy/stations/4-17"), route("energy/power"), route("armada/replicate"),
            route("cluster/cluster"), route("comms"), route("map/2-223"), route("map/2-8812"), Some(Pick::Game), Some(Pick::Console), Some(Pick::MessagesWindow)]);
        assert_eq!(picks[12..22], ["command", "armada", "war", "energy", "assets", "guild", "cluster", "lab", "sim", "settings"].map(route));
        assert_eq!(picks[22], Some(Pick::Pet));
        assert_eq!(known("alpha").and_then(|r| r.route), Some("assets"), "what you hold opens Assets");
        assert!(ROOMS.iter().all(|(route, name)| *route != "decks" && *name != "Decks"), "Decks is not a room");
        let ids: Vec<&str> = rows(&p).iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids.iter().collect::<std::collections::HashSet<_>>().len(), ids.len(), "every row has its own id");
        assert_eq!(rows(&p)[0].accel, Some("CmdOrCtrl+K"));
    }

    #[test]
    fn the_switches_take_the_rooms_and_the_maps_away_and_trouble_leads() {
        let s = TraySettings { title: "none".into(), items: vec![], rooms: false, maps: false };
        let mut st = busy();
        st["trouble"] = json!("System degraded \u{b7} relay 2");
        st["verdict"] = json!("degraded");
        st["chat"] = json!(false);
        assert_eq!(texts(&plan(&st, &s, None)), ["System degraded \u{b7} relay 2", "Needs you \u{b7} 2", "Raid on 2-8812", "3 members dark", "-", "Open Game", "Open Console", "Open Messages", "-", "Quit"]);
        assert_eq!(pick(ID_TROUBLE), Some(Pick::Health));
        assert_eq!(title(&st, &s), None, "none is the icon alone, whatever the verdict");
        assert_eq!(title(&st, &TraySettings { title: "power_used".into(), ..s.clone() }).as_deref(), Some(" Degraded \u{b7} Power used 84%"));
    }

    #[test]
    fn needs_are_listed_only_while_something_waits_and_at_most_three() {
        let mut st = busy();
        st["need_rows"] = json!((0..6).map(|i| json!({ "title": format!("Need {i}"), "route": "armada/raids" })).collect::<Vec<_>>());
        st["needs"] = json!(6);
        let t = texts(&plan(&st, &TraySettings::default(), None));
        assert_eq!(t[..5], ["Needs you \u{b7} 6", "Need 0", "Need 1", "Need 2", "-"]);
        st["needs"] = json!(0);
        assert_eq!(texts(&plan(&st, &TraySettings::default(), None))[..2], ["Nothing needs you", "-"]);
        // A row with a route the Console would refuse, or no title, is not a door.
        st["needs"] = json!(2);
        st["need_rows"] = json!([{ "title": "Bad", "route": "armada/../x" }, { "title": " ", "route": "armada" }, { "title": "Good", "route": "guild/command" }]);
        assert_eq!(texts(&plan(&st, &TraySettings::default(), None))[..3], ["Needs you \u{b7} 2", "Good", "-"]);
    }

    #[test]
    fn a_reading_not_yet_read_is_a_dash_and_never_a_zero() {
        let empty = json!({});
        for r in CATALOGUE {
            let w = words(r.id, &empty).unwrap_or_else(|| panic!("{}: no words", r.id));
            assert!(w.contains(DASH) || r.id == "cluster", "{}: {w}", r.id);
            assert!(!w.contains('0'), "{}: {w}", r.id);
        }
        assert_eq!(words("cluster", &empty).as_deref(), Some("Cluster me"));
        assert_eq!(words("no_such", &empty), None);
        // Signed out of chat there is no Messages row; signed in with all read it has no count.
        assert!(!texts(&plan(&empty, &TraySettings::default(), None)).iter().any(|t| t.starts_with("Messages")));
        assert_eq!(messages_words(&json!({ "chat": true, "unread": 0 })).as_deref(), Some("Messages"));
    }

    #[test]
    fn every_reading_says_its_figure() {
        let st = busy();
        let say = |id: &str| words(id, &st).unwrap();
        assert_eq!(say("alpha_today"), "+10.79kg today");
        assert_eq!(say("alpha"), format!("Alpha held {}", crate::mcp::tools::format::format_alpha_whole(7546.0)));
        assert_eq!(say("alpha_hour"), format!("Alpha an hour {}", crate::mcp::tools::format::format_alpha(95e6)));
        assert_eq!(say("needs_you"), "Needs you \u{b7} 2");
        assert_eq!(say("headroom"), format!("Headroom {}", crate::mcp::tools::format::format_power(1_500_000.0)));
        assert_eq!(say("messages"), "Messages \u{b7} 3 unread");
        assert_eq!(say("orders_blocked"), "Orders stuck 1");
        assert_eq!(say("proofs"), "Proofs waiting 14");
        assert_eq!(say("hash_rate"), "Hash rate 412 MH/s");
        assert_eq!(say("raids_on_us"), "Raids on us 1");
        assert_eq!(say("block"), "Block 2,612,440");
        assert_eq!(say("ore"), format!("Ore held {}", crate::mcp::tools::format::format_ore(12.0)));
    }

    #[test]
    fn every_door_in_the_catalogue_and_the_rooms_is_a_console_route() {
        for r in CATALOGUE {
            match r.route {
                Some(route) => assert!(console_route(route).is_ok(), "{}: {route}", r.id),
                None => assert_eq!(r.id, "needs_you"),
            }
            assert!(r.id.len() <= 32 && r.id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'), "{}", r.id);
        }
        let ids: std::collections::HashSet<&str> = CATALOGUE.iter().map(|r| r.id).collect();
        assert_eq!(ids.len(), CATALOGUE.len());
        for (route, _) in ROOMS { assert!(console_route(route).is_ok(), "{route}"); }
        for (_, route) in NEED.iter().chain(NEED_ROOM) { assert!(console_route(route).is_ok(), "{route}"); }
        for route in ["map/2-223", "comms", "energy/stations/4-17"] { assert!(console_route(route).is_ok(), "{route}"); }
        let d = TraySettings::default();
        assert!(known(&d.title).is_some() && d.items.iter().all(|i| known(i).is_some_and(|r| r.menu)));
    }

    /// `needRoute` in console/menu.js and `need_route` here are one table.
    #[test]
    fn a_need_opens_the_screen_the_front_end_opens_for_it() {
        const MENU_JS: &str = include_str!("../../../frontend/console/menu.js");
        let table = |name: &str| -> Vec<(String, String)> {
            let at = MENU_JS.find(&format!("const {name} = {{")).unwrap_or_else(|| panic!("{name} not in menu.js"));
            let body = &MENU_JS[at..at + MENU_JS[at..].find("};").expect("end of table")];
            let body = &body[body.find('{').unwrap() + 1..];
            body.split(',').filter_map(|pair| {
                let (k, v) = pair.split_once(':')?;
                Some((k.trim().to_string(), v.trim().trim_matches('\'').to_string()))
            }).collect()
        };
        let (need, room) = (table("NEED"), table("NEED_ROOM"));
        assert_eq!(need.len(), NEED.len());
        assert_eq!(room.len(), NEED_ROOM.len());
        for (kind, route) in &need { assert_eq!(&need_route(kind, "military", "", &json!({})), route, "{kind}"); }
        for (r, route) in &room { assert_eq!(&need_route("new_kind", r, "", &json!({})), route, "{r}"); }
        assert_eq!(need_route("new_kind", "?", "", &json!({})), "armada");
        // The three rows that name their object open it.
        assert_eq!(need_route("raid_on_us", "military", "map", &json!({ "planet_id": "2-9" })), "map/2-9");
        assert_eq!(need_route("rally", "military", "map", &json!({ "planet": "2-9" })), "map/2-9");
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-17" })), "energy/stations/4-17");
        // A player with no power is opened where that player is (the same rule as needRoute in menu.js).
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-1", "dark": [{ "id": "1-4384", "ours": false }] })), "guild/members/player/1-4384");
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-1", "dark": [{ "id": "1-271", "ours": true }] })), "armada/roster/1-271");
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-1", "dark": [{ "id": "1-4384", "ours": false }, { "id": "1-9", "ours": false }] })), "guild/members/station/4-1");
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-1", "dark": [{ "id": "1-271", "ours": true }, { "id": "1-272", "ours": true }] })), "energy/stations/4-1");
        assert_eq!(need_route("dark", "industry", "feed", &json!({ "substation_id": "4-1", "dark": [{ "id": "1-271", "ours": true }], "sources": [{ "from": "1-194", "kw": 2 }] })), "energy/stations/4-1");
        // The Console opens a guild-mate on their one page (`guild/members/@<id>/guild`); the tray's
        // `guild/members/player/<id>` is the same page: the Console rewrites it on arrival (room-guild.js, C3).
        assert!(MENU_JS.contains("'guild/members/@' + dark[0].id + '/guild'") && MENU_JS.contains("'guild/members/station/' + args.substation_id") && MENU_JS.contains("'armada/roster/' + dark[0].id"));
        // Someone asking to join opens the guild they asked (the same rule as needRoute in menu.js).
        assert_eq!(need_route("join", "galaxy", "approve", &json!({ "guild_id": "0-18" })), "guild/members/0-18");
        assert!(MENU_JS.contains("'guild/members/' + args.guild_id"));
        assert_eq!(need_route("invite", "galaxy", "open", &json!({ "guild_id": "0-9", "player_id": "1-61" })), "comms/dm/1-61");
        assert_eq!(need_route("invite", "galaxy", "open", &json!({ "guild_id": "0-9" })), "guild/members/0-9");
        assert!(MENU_JS.contains("'comms/dm/' + args.player_id"));
        assert_eq!(need_route("raid_on_us", "military", "map", &json!({ "planet_id": "1-9" })), "war/fights", "an id of another kind is not a planet");
        assert_eq!(need_route("raid_on_us", "military", "shoot", &json!({ "planet_id": "2-9" })), "war/fights");
        // Every kind Rust can raise has its screen, by the name it is serialized under.
        use crate::mcp::needs_you::NeedKind::*;
        for kind in [RaidOnUs, Response, Unguarded, RaidAdvise, Agent, Join, Dark, Rally, WarPlan, Invite] {
            assert!(NEED.iter().any(|(k, _)| *k == snake(&kind)), "{kind:?}");
        }
    }

    #[test]
    fn a_change_is_checked_whole_and_refused_in_words() {
        let now = TraySettings::default();
        let next = merge(&now, &json!({ "title": "none", "items": ["block", "hash_rate"], "rooms": false })).unwrap();
        assert_eq!(next, TraySettings { title: "none".into(), items: vec!["block".into(), "hash_rate".into()], rooms: false, maps: true });
        assert_eq!(merge(&now, &json!({})).unwrap(), now);
        assert_eq!(merge(&now, &json!({ "title": "needs_you" })).unwrap().title, "needs_you", "any reading may be the title");
        for (bad, why) in [
            (json!({ "title": "gpu" }), "'gpu' is not a reading the menu bar can show"),
            (json!({ "items": ["block", "gpu"] }), "'gpu' is not a reading the menu bar can show"),
            (json!({ "items": ["block", "block"] }), "'block' is in the menu twice"),
            (json!({ "items": ["messages"] }), "Messages already has its own row in the menu"),
            (json!({ "items": ["alpha", "alpha_hour", "alpha_today", "block", "cluster", "hash_rate", "headroom", "ore", "proofs"] }), "The menu holds 8 readings at most"),
            (json!({ "rooms": "yes" }), "tray: rooms must be on or off"),
            (json!({ "colour": "red" }), "tray: 'colour' is not a setting"),
            (json!([1]), "tray: settings object required"),
        ] {
            assert_eq!(merge(&now, &bad).unwrap_err(), why);
        }
    }

    #[test]
    fn a_stored_file_is_tidied_not_refused() {
        let stored = TraySettings { title: "gpu".into(), items: vec!["block".into(), "gpu".into(), "block".into(), "needs_you".into(), "ore".into()], rooms: false, maps: true };
        assert_eq!(tidy(stored), TraySettings { title: "alpha_today".into(), items: vec!["block".into(), "ore".into()], rooms: false, maps: true });
    }

    #[test]
    fn saving_keeps_the_change_for_the_next_read() {
        let before = get();
        let saved = set(&json!({ "items": ["block"], "maps": false })).unwrap();
        assert_eq!((saved.items.clone(), saved.maps), (vec!["block".to_string()], false));
        assert_eq!(get(), saved);
        let on_disk: TraySettings = crate::mcp::config_store::load_config(FILENAME);
        assert_eq!(on_disk, saved);
        assert_eq!(catalogue_json()["settings"]["items"], json!(["block"]));
        assert_eq!(catalogue_json()["catalogue"].as_array().unwrap().len(), CATALOGUE.len());
        assert!(set(&json!({ "title": "gpu" })).is_err());
        assert_eq!(get(), saved, "a refused change saves nothing");
        set(&serde_json::to_value(&before).unwrap()).unwrap();
    }

    #[test]
    fn stranger_text_is_one_short_line() {
        assert_eq!(line("Raid on\n2-9  by R&D"), "Raid on 2-9 by R&&D");
        let long = line(&"x".repeat(80));
        assert_eq!(long.chars().count(), ROW_CHARS);
        assert!(long.ends_with('\u{2026}'));
    }

    #[test]
    fn words_change_without_a_new_shape_and_rows_change_it() {
        let s = TraySettings::default();
        let (a, mut st) = (plan(&busy(), &s, None), busy());
        st["power_used_pct"] = json!(85);
        let b = plan(&st, &s, None);
        assert!(a != b && shape(&a) == shape(&b));
        st["raids"] = json!([]);
        assert!(shape(&plan(&st, &s, None)) != shape(&a));
        assert!(shape(&plan(&busy(), &TraySettings { rooms: false, ..s }, None)) != shape(&a));
    }

    #[test]
    fn an_id_that_is_not_ours_picks_nothing() {
        for id in ["quit", "tray_go:x", "tray_go:x:armada/../y", "tray_go:x:nowhere", "tray_power"] {
            assert_eq!(pick(id), None, "{id}");
        }
        assert_eq!(pick("tray_go:roomsim:sim"), Some(Pick::Route("sim".into())));
    }
}
