//! The Console's windows and the menu over the game.
//!
//! **The Console** (`console`, `console-<room>`): `console/index.html` at a
//! route. Every door in the app that used to open a window of its own (Team
//! Ops, Structs Command, the appliances, a Dossier, Game Stats, the
//! stream, a Terminal card) opens the Console at the route that took its place.
//!
//! **The menu over the game** (`palette`): one borderless, transparent window
//! that loads `console/menu.html` — the same menu the Console opens on ⌘K,
//! alone. Built on the first open and then shown and hidden, so every press
//! after the first is instant. It hides when it loses focus (a pick that
//! opened the Console, a click on the game) and on Escape. It is NOT a
//! trusted label (`board_pages::is_untrusted_label`): it draws names other
//! players chose, and a pick only opens a Console screen, so it reads and
//! opens windows and can never sign.

use serde_json::{json, Value};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub const CONSOLE_LABEL: &str = "console";
pub const CONSOLE_WORKSPACES: &[&str] = &["command","armada","war","energy","assets","you","guild","comms","lab","cluster","spectator","metrics","settings"];
/// Rooms the Console no longer has. A route into one, a window of one
/// remembered from an older version, or a saved layout that placed one opens
/// the Console at its default room instead.
pub const RETIRED_ROOMS: &[&str] = &["decks"];
/// The room the Console opens when a remembered one is gone (`parse` in console/shell.js).
pub const DEFAULT_ROOM: &str = "command";
pub fn retired_route(route: &str) -> bool {
    RETIRED_ROOMS.contains(&route.split('/').next().unwrap_or(route))
}
pub fn retired_label(label: &str) -> bool {
    label.strip_prefix("console-").is_some_and(|room| RETIRED_ROOMS.contains(&room))
}
pub fn is_console_label(label: &str) -> bool {
    label==CONSOLE_LABEL || label.strip_prefix("console-").is_some_and(|part|CONSOLE_WORKSPACES.contains(&part))
}
static CONSOLE_QUITTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn note_console_quitting() {
    CONSOLE_QUITTING.store(true, std::sync::atomic::Ordering::SeqCst);
}

fn console_session_path(label: &str) -> Option<std::path::PathBuf> {
    crate::console_review::root().map(|p|p.join(format!("{label}_window.json"))).or_else(||dirs::config_dir().map(|p| p.join("structs-app").join(format!("{label}_window.json"))))
}

fn remember_console_open(label: &str, open: bool) {
    if let Some(path) = console_session_path(label) {
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            if let Some(parent) = path.parent() { std::fs::create_dir_all(parent)?; }
            std::fs::write(path, serde_json::to_vec(&json!({"open":open}))?)?;
            Ok(())
        })();
        if let Err(error) = result { eprintln!("[Console] Could not remember window state: {error}"); }
    }
}

pub fn reopen_console_if_persisted(app: &tauri::AppHandle) {
    for label in std::iter::once(CONSOLE_LABEL.to_string()).chain(CONSOLE_WORKSPACES.iter().map(|w|format!("console-{w}"))) {
        let open = console_session_path(&label).and_then(|p| std::fs::read(p).ok())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|v| v["open"].as_bool()).unwrap_or(false);
        if open && app.get_webview_window(&label).is_none() {
            if let Err(error) = open_console_at(app.clone(), &label, None) {
                eprintln!("[Console] Could not restore {label}: {error}");
            }
        }
    }
}


/// The replacement command workspace. Legacy entry points remain available
/// until all workspace capabilities have passed native acceptance.
#[tauri::command(async)]
pub fn open_console_window(app: tauri::AppHandle, route: Option<String>) -> Result<(), String> {
    let route = route.filter(|route| !retired_route(route));
    // A map is a window of its own (`console/map-window.html`): a `map/...`
    // route opens that window and leaves the Console on the screen it shows.
    if let Some(route) = route.as_deref() {
        match map_door(console_route(route)?) {
            MapDoor::Place { planet_id, fleet_id, struct_id } => {
                return crate::mcp::raid_view::mcp_raid_view_open(app, planet_id, fleet_id, struct_id, None).map(|_| ());
            }
            MapDoor::Simulator => return crate::simulator::simulator_open(app),
            MapDoor::Console => {}
        }
    }
    open_console_at(app,CONSOLE_LABEL,route)
}

/// Where a Console route that names a map really leads. The Console draws no
/// map: a planet or a fleet is shown in its own map window, `map/sim` is the
/// Simulator, and anything else is a Console screen.
#[derive(Debug, PartialEq)]
pub(crate) enum MapDoor {
    Place { planet_id: Option<String>, fleet_id: Option<String>, struct_id: Option<String> },
    Simulator,
    Console,
}

pub(crate) fn map_door(route: &str) -> MapDoor {
    let place = |target: &str, hull: Option<&str>| {
        let planet = target.starts_with("2-");
        MapDoor::Place {
            planet_id: planet.then(|| target.to_string()),
            fleet_id: (!planet).then(|| target.to_string()),
            struct_id: hull.map(str::to_string),
        }
    };
    match route.split('/').collect::<Vec<_>>().as_slice() {
        ["map", "sim"] => MapDoor::Simulator,
        ["map", target] | ["map", target, "log"] => place(target, None),
        ["map", target, "struct", hull] => place(target, Some(hull)),
        _ => MapDoor::Console,
    }
}

#[cfg(test)]
mod map_door_tests {
    use super::{console_route, map_door, MapDoor};

    /// Every `map/...` route the gate accepts opens the map window (or the
    /// Simulator), never a Console screen; every other route stays a Console one.
    #[test]
    fn a_map_route_opens_the_map_window() {
        let place = |planet: Option<&str>, fleet: Option<&str>, hull: Option<&str>| MapDoor::Place {
            planet_id: planet.map(str::to_string), fleet_id: fleet.map(str::to_string), struct_id: hull.map(str::to_string),
        };
        assert_eq!(map_door(console_route("map/2-8812").unwrap()), place(Some("2-8812"), None, None));
        assert_eq!(map_door(console_route("map/9-17").unwrap()), place(None, Some("9-17"), None));
        assert_eq!(map_door(console_route("map/2-8812/log").unwrap()), place(Some("2-8812"), None, None));
        assert_eq!(map_door(console_route("map/9-17/struct/5-9021").unwrap()), place(None, Some("9-17"), Some("5-9021")));
        assert_eq!(map_door(console_route("map/sim").unwrap()), MapDoor::Simulator);
        for route in ["map", "armada", "armada/raids", "comms", "energy/grid"] {
            assert_eq!(map_door(console_route(route).unwrap()), MapDoor::Console, "{route}");
        }
        // What the gate refuses never reaches a window.
        for route in ["map/1-61", "map/5-9021", "map/2-8812/struct/2-1", "map/sim/extra"] {
            assert!(console_route(route).is_err(), "{route}");
        }
    }
}

#[tauri::command(async)]
pub fn open_console_workspace(app: tauri::AppHandle, route: String) -> Result<(), String> {
    if retired_route(&route) { return open_console_at(app, CONSOLE_LABEL, None); }
    console_route(&route)?;
    let root=console_root(&route);
    if !CONSOLE_WORKSPACES.contains(&root) {return Err("Unknown workspace".into());}
    open_console_at(app,&format!("console-{root}"),Some(route))
}

pub(crate) fn open_console_at(app: tauri::AppHandle, label: &str, route: Option<String>) -> Result<(), String> {
    if !is_console_label(label) {return Err("Unknown Console window".into());}
    let route = route.as_deref().map(console_route).transpose()?;
    if let Some(window) = app.get_webview_window(label) {
        if let Some(route) = route {
            let hash = serde_json::to_string(&format!("#{route}")).map_err(|e| e.to_string())?;
            // An explicit open request must also reopen a dismissed route control
            // (Replication, settings, transfers) in a dedicated workspace window.
            let script=format!("if(location.hash === {hash}) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = {hash};");
            window.eval(&script).map_err(|e| e.to_string())?;
        }
        window.unminimize().map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        recover_console_placement(&window);
        return window.set_focus().map_err(|e| e.to_string());
    }
    let base=label.strip_prefix("console-").map(|workspace|format!("console/index.html?workspace={workspace}"))
        .unwrap_or_else(||"console/index.html".into());
    let url=route.map(|route|format!("{base}#{route}")).unwrap_or(base);
    // The work area of the display the window opens on, in logical points.
    let work_area=app.primary_monitor().ok().flatten().map(|m|{let size=m.work_area().size.to_logical::<f64>(m.scale_factor());(size.width,size.height)});
    let (width,height)=console_default_size(work_area);
    let builder = WebviewWindowBuilder::new(&app, label, WebviewUrl::App(url.into()))
        .title("Structs — Console")
        .inner_size(width, height)
        .min_inner_size(CONSOLE_MIN_SIZE.0, CONSOLE_MIN_SIZE.1)
        .on_page_load(|window,payload| {
            if payload.event()==tauri::webview::PageLoadEvent::Finished {recover_console_placement(&window);}
        });
    #[cfg(target_os="macos")]
    let builder=if let Some(id)=crate::console_review::store_id(){builder.data_store_identifier(id)}else{builder};
    let window=builder.build()
        .map_err(|e| e.to_string())?;
    let saved_label=label.to_string();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::CloseRequested { .. })
            && !CONSOLE_QUITTING.load(std::sync::atomic::Ordering::SeqCst) {
            remember_console_open(&saved_label,false);
        }
    });
    remember_console_open(label,true);
    if crate::console_review::root().is_none(){
    crate::mcp::roster_cache::trigger_sweep(app.clone(), 60_000.0);
    crate::mcp::roster_cache::ensure_background_refresh(app);
    }
    Ok(())
}

/// The design is drawn for 1680×1050 (an 840×525 layout doubled).
pub const CONSOLE_DEFAULT_SIZE: (f64, f64) = (1680.0, 1050.0);
pub const CONSOLE_MIN_SIZE: (f64, f64) = (1280.0, 720.0);
/// Room kept for the title bar when the content is fitted to a work area.
const CONSOLE_TITLE_BAR: f64 = 32.0;

/// The Console's opening content size: the design size, no larger than the
/// work area it opens on (less its title bar) and never under the minimum.
/// An unknown or empty work area leaves the design size; placement recovery
/// runs once the page has loaded and fits the window then.
pub fn console_default_size(work_area: Option<(f64, f64)>) -> (f64, f64) {
    let (width, height) = CONSOLE_DEFAULT_SIZE;
    match work_area {
        Some((w, h)) if w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0 => (
            width.min(w.floor()).max(CONSOLE_MIN_SIZE.0),
            height.min((h - CONSOLE_TITLE_BAR).floor()).max(CONSOLE_MIN_SIZE.1),
        ),
        _ => (width, height),
    }
}

fn recover_console_placement(window: &tauri::WebviewWindow) {
    use crate::mcp::window_placement::{Rect,recover};
    let result=(|| -> Result<bool,tauri::Error> {
        if window.is_fullscreen()? || window.is_maximized()? {return Ok(false);}
        let position=window.outer_position()?;let size=window.outer_size()?;
        let mut monitors=window.available_monitors()?;
        if let Some(primary)=window.primary_monitor()? {
            if let Some(index)=monitors.iter().position(|m|m.position()==primary.position()){monitors.swap(0,index);}
        }
        let areas:Vec<Rect>=monitors.iter().map(|m|{let a=m.work_area();Rect{x:a.position.x,y:a.position.y,width:a.size.width,height:a.size.height}}).collect();
        let rect=Rect{x:position.x,y:position.y,width:size.width,height:size.height};
        let title_height=(32.0*window.scale_factor()?).ceil() as u32;
        let Some(target)=recover(rect,&areas,title_height) else {return Ok(false);};
        if target.width!=size.width || target.height!=size.height {
            let inner=window.inner_size()?;
            window.set_size(tauri::PhysicalSize::new(target.width.saturating_sub(size.width.saturating_sub(inner.width)).max(1),target.height.saturating_sub(size.height.saturating_sub(inner.height)).max(1)))?;
        }
        window.set_position(tauri::PhysicalPosition::new(target.x,target.y))?;
        Ok(true)
    })();
    match result {
        Ok(true)=>{let _=window.eval("window.ConsoleWindowRecovery?.('adjusted')");},
        Err(error)=>{eprintln!("[Console] Could not recover placement: {error}");let _=window.eval("window.ConsoleWindowRecovery?.('failed')");},
        _=>{}
    }
}

// Decode the canonical segments produced by JavaScript's encodeURIComponent.
fn decoded_console_segment(segment: &str, max_len: usize) -> Option<Vec<u8>> {
    let literal = |b: u8| b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b);
    let mut bytes = segment.as_bytes();
    let mut decoded = Vec::new();
    while let Some((&first, rest)) = bytes.split_first() {
        if decoded.len() == max_len { return None; }
        if first == b'%' && rest.len() >= 2 {
            let mut value = [0u8];
            if rest[..2].iter().any(u8::is_ascii_lowercase) || hex::decode_to_slice(&rest[..2], &mut value).is_err()
                || literal(value[0]) { return None; }
            decoded.push(value[0]);
            bytes = &rest[2..];
        } else if literal(first) {
            decoded.push(first);
            bytes = rest;
        } else { return None; }
    }
    (!decoded.is_empty()).then_some(decoded)
}

fn encoded_matrix_segment(segment: &str, max_len: usize) -> bool {
    decoded_console_segment(segment, max_len).is_some_and(|bytes| bytes.iter().all(u8::is_ascii_graphic))
}

pub(super) fn raid_warning_route(route: &str) -> bool {
    let parts: Vec<_> = route.split('/').collect();
    let ["comms", account, room, "event", event, "warning" | "thread-warning", actor] = parts.as_slice() else { return false; };
    encoded_matrix_segment(account, 1024) && room.starts_with('!') && encoded_matrix_segment(room, 1024)
        && event.strip_prefix("%24").is_some_and(|id| encoded_matrix_segment(id, 254))
        && encoded_matrix_segment(actor, 255)
        && actor.strip_prefix("%40").and_then(|id| id.split_once("%3A")).is_some_and(|(name, server)| !name.is_empty() && !server.is_empty())
}

/// Rail names the front end resolves to a room (`ALIAS` in console/shell.js).
/// `spectator` is not here: it keeps its own routes and its own window.
pub const CONSOLE_ALIASES: &[(&str, &str)] = &[("work", "cluster"), ("intel", "lab"), ("system", "settings"), ("messages", "comms")];

/// The room a route belongs to, with a rail alias resolved.
pub fn console_root(route: &str) -> &str {
    let root = route.split('/').next().unwrap_or(route);
    CONSOLE_ALIASES.iter().find(|(alias, _)| *alias == root).map_or(root, |(_, room)| room)
}

/// Whose signatures System ▸ Signed can show: an Order's, or one of its own rows.
fn signed_lane(lane: &str) -> bool {
    matches!(lane, "waiting" | "you" | "failed" | "agent" | "other") || super::order_book::def(lane).is_some()
}

fn sound_cue(cue: &str) -> bool {
    decoded_console_segment(cue, 96).is_some_and(|bytes| bytes.iter().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._:-".contains(b)))
}

/// The routes of the rebuilt Console (console/shell.js and room-*.js). Fixed
/// words, object ids by kind, and encodeURIComponent segments only.
fn desktop_route(route: &str) -> bool {
    let parts: Vec<&str> = route.split('/').collect();
    let number = |n: &str| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit());
    let id = |s: &str, kind: &str| s.split_once('-').is_some_and(|(k, n)| k == kind && number(n));
    let add_power_query = |q: &str| q.split('&').all(|pair| match pair.split_once('=') {
        Some(("need" | "give", watts)) => number(watts),
        Some(("for", player)) => id(player, "1"),
        _ => false,
    });
    let object = |s: &str| ["0", "1", "2", "3", "4", "5", "6", "9", "10", "11"].iter().any(|kind| id(s, kind));
    let event = |s: &str| s.strip_prefix("%24").is_some_and(|e| encoded_matrix_segment(e, 254));
    let name = |s: &str| !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    // A chat account: `0-N`, or `0-N#1-N` for a held player (the `#` arrives encoded).
    let account = |s: &str| {
        let (guild, player) = s.split_once("%23").map_or((s, None), |(g, p)| (g, Some(p)));
        id(guild, "0") && player.is_none_or(|p| id(p, "1"))
    };
    let room = |s: &str| encoded_matrix_segment(s, 1024);
    // Typed text (a player name, a saved chart): printable once decoded.
    let providers = |list: &str| {
        let ids: Vec<&str> = list.split("%2C").collect();
        ids.len() <= 8 && ids.iter().all(|provider| id(provider, "10"))
    };
    let text = |s: &str, max: usize| s.len() <= max * 3 && decoded_console_segment(s, max).and_then(|bytes| String::from_utf8(bytes).ok())
        .is_some_and(|t| !t.trim().is_empty() && !t.chars().any(char::is_control));
    match parts.as_slice() {
        // Command (console/rooms/command.js): what needs you now.
        ["command"] | ["command", "now" | "away"] => true,
        // War (console/rooms/war.js): who to raid and with whom, and the fights we are in.
        ["war"] | ["war", "targets" | "fights"] => true,
        ["war", "targets", planet] => id(planet, "2"),
        ["war", "fights", at] => id(at, "2") || id(at, "9"),
        ["war", "targets", planet, raider] => id(planet, "2") && id(raider, "1"),
        ["armada", rest @ ..] => match rest {
            // Armada's own tabs (console/rooms/armada.js); what follows them are the addresses of the room before it.
            ["field" | "orders" | "settings"] | ["orders", "guards"] => true,
            ["field", "by", how] => matches!(*how, "sector" | "role" | "doing" | "ore"),
            ["settings", order] => super::order_book::def(order).is_some(),
            ["roster"] | ["roster", "retune"] | ["replicate"] | ["replicate", "ceiling"] | ["behaviours"] | ["raids"]
            | ["orders", "revisions" | "standdown" | "targets" | "doctrine"] | ["orders", "doctrine", "versions"] => true,
            // F (app round 5): Targets is Armada's own sub-tab.
            ["targets"] => true,
            ["orders", "revisions", order] => super::order_book::def(order).is_some(),
            ["roster", player] | ["roster", "retune", player] => id(player, "1"),
            ["behaviours", behaviour] | ["behaviours", behaviour, "copy"] => name(behaviour),
            ["raids", "planet", planet] | ["raid", planet] => id(planet, "2"),
            ["raids", "fleet", fleet] => id(fleet, "9"),
            ["raid", planet, raider] => id(planet, "2") && id(raider, "1"),
            _ => false,
        },
        ["energy", rest @ ..] => match rest {
            ["power"] | ["power", "margins" | "infuse"] | ["grid"] | ["grid", "allocate" | "guild"] | ["offers"] | ["offers", "new"] | ["vault"] => true,
            ["power", "infuse", alpha] => !alpha.is_empty() && alpha.len() <= 15 && alpha.bytes().all(|b| b.is_ascii_digit()),
            ["vault", "to", player] => id(player, "1"),
            ["power", "defuse" | "move", reactor] => id(reactor, "3"),
            ["power", "defuse" | "move", reactor, player] => id(reactor, "3") && id(player, "1"),
            ["grid", station] | ["grid", station, "cap"] => id(station, "4"),
            // Add power may carry what is needed and who for: `4-1?need=<watts>&for=<player>`.
            ["grid", "allocate", station] => {
                let (station, query) = station.split_once('?').map_or((*station, None), |(s, q)| (s, Some(q)));
                id(station, "4") && query.is_none_or(add_power_query)
            }
            ["grid", "guild", guild] => id(guild, "0"),
            // Today's screens (console/rooms/energy.js, capacity.js, stations.js, market.js).
            ["network", "players"] | ["network", "players", "dark" | "thin" | "unread"] => true,
            ["network"] | ["capacity"] | ["capacity", "rent" | "infuse" | "ask" | "give" | "sell"] | ["stations", "build"] | ["market", "rented" | "yours" | "new"] => true,
            ["network", "if", loss] => ["0", "3", "4", "5", "6"].iter().any(|k| id(loss, k)),
            ["capacity", "infuse", alpha] => !alpha.is_empty() && alpha.len() <= 15 && alpha.bytes().all(|b| b.is_ascii_digit()),
            ["capacity", "rent", offer] => id(offer, "10"),
            ["capacity", "give", station] => {
                let (station, query) = station.split_once('?').map_or((*station, None), |(s, q)| (s, Some(q)));
                id(station, "4") && query.is_none_or(add_power_query)
            }
            ["capacity", "day", subject] => id(subject, "0") || id(subject, "1") || id(subject, "4"),
            ["stations", "build", on] => id(on, "0") || id(on, "1") || id(on, "4") || id(on, "6"),
            ["market", "new", station] => id(station, "4"),
            // The addresses before them, which the page rewrites (rooms/energy.js `moved`).
            ["allocations"] | ["allocations", "new"] | ["stations"] | ["stations", "new" | "guild"] => true,
            ["allocations", "new", "from", source] | ["stations", "new", "from", source] => id(source, "0") || id(source, "1") || id(source, "4"),
            ["allocations", "new", station] => {
                let (station, query) = station.split_once('?').map_or((*station, None), |(s, q)| (s, Some(q)));
                id(station, "4") && query.is_none_or(add_power_query)
            }
            ["allocations", allocation] | ["stations", "new", "on", allocation] => id(allocation, "6"),
            ["stations", "guild", guild] => id(guild, "0"),
            ["stations", station] | ["stations", station, "cap" | "players" | "close" | "fit" | "access"] => id(station, "4"),
            ["power", "spare"] | ["outlook"] | ["outlook", "lose"] | ["market", "sell"] => true,
            ["power", "route", route] => id(route, "6"),
            ["outlook", subject] | ["outlook", "lose", subject] => id(subject, "0") || id(subject, "1") || id(subject, "4"),
            ["outlook", "lose", subject, loss] => (id(subject, "0") || id(subject, "1") || id(subject, "4")) && ["0", "3", "4", "5", "6"].iter().any(|k| id(loss, k)),
            ["market", provider] => id(provider, "10"),
            ["offers", offer] => id(offer, "10") || id(offer, "11"),
            _ => false,
        },
        // You (console/rooms/you.js): balances[/sweep] · send[/to/<id>][/from/<id>][/asset/<denom>] · history[/1-N][/p/<page>].
        // Assets is what it was called before; the Console forwards those addresses.
        ["you"] => true,
        ["you", "balances" | "send" | "history", rest @ ..] => rest.len() <= 7 && rest.iter().all(|part| !part.is_empty() && part.len() <= 64
            && part.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')) && part.bytes().any(|b| b != b'.')),
        // Assets, before You: holdings · ore · send[/to/<id>][/from/<id>][/asset/<denom>]
        // · sweep · history[/1-N][/p/<page>]. Words, ids and coin denoms only
        // (letters, digits, `-`, `_`, `.`; never a segment of dots alone).
        ["assets", rest @ ..] => rest.len() <= 8 && rest.iter().all(|part| !part.is_empty() && part.len() <= 64
            && part.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')) && part.bytes().any(|b| b != b'.')),
        // Guild's rooms (console/rooms/guild.js): rivalry · members · rights · bank · depot · run · join, each about your guild
        // or the one named after it.
        ["guild", sub @ ("rivalry" | "rights" | "bank" | "depot" | "run" | "join"), rest @ ..] => {
            let rest = match rest { [guild, rest @ ..] if id(guild, "0") => rest, rest => rest };
            match (*sub, rest) {
                (_, []) => true,
                ("rights", ["stations" | "names"]) => true,
                ("rights", [on]) => id(on, "4") || id(on, "12"),
                ("bank", ["mint" | "send" | "fund" | "seize" | "fees" | "buy" | "redeem" | "convert"]) => true,
                ("bank", ["seize", player]) => id(player, "1"),
                ("depot", ["import" | "money" | "station"]) => true,
                ("depot", ["type", n]) => matches!(n.parse::<u8>(), Ok(2..=13)),
                ("run", ["found"] | ["identity" | "joining" | "money" | "owner"] | ["mine", "identity" | "joining" | "money" | "owner"]) => true,
                ("join", ["code"]) => true,
                _ => false,
            }
        }
        ["guild", sub @ ("command" | "members" | "access" | "token" | "diplomacy" | "inbox"), rest @ ..] => {
            let (scoped, rest) = match rest { [guild, rest @ ..] if id(guild, "0") => (true, rest), rest => (false, rest) };
            match (*sub, rest) {
                (_, []) => true,
                ("command", ["rally" | "plan" | "priority" | "found" | "founders" | "settings" | "hangar"] | ["plan", "publish"]
                    | ["settings", "identity" | "joining" | "money" | "grants" | "owner"]) => true,
                // `guild/command/settings/0-N[/<panel>]` names the guild after the screen.
                ("command", ["settings", guild]) | ("command", ["settings", guild, "identity" | "joining" | "money" | "grants" | "owner"]) if !scoped => id(guild, "0"),
                ("command", ["founders", player]) => id(player, "1"),
                ("command", ["rally", "for", player]) => id(player, "1"),
                ("command", ["rally" | "plan", post]) => event(post),
                ("command", ["plan", post, "reader", player]) => event(post) && id(player, "1"),
                ("members", ["raid-unread" | "admit" | "invite" | "ranks" | "rank"]) => true,
                ("members", ["station", station]) => id(station, "4"),
                ("members", ["player" | "admit" | "invite", player]) => id(player, "1"),
                // Who may do what (console/rooms/rights.js): the guild's bars, its stations, who holds one by name.
                ("access", ["stations" | "names" | "give"]) => true,
                ("access", ["right", right]) => super::access::GUILD.iter().any(|x| x.key == *right),
                ("access", ["player", player]) | ("access", ["give", player]) => id(player, "1"),
                ("token", ["send" | "bank" | "buy"]) => true,
                ("diplomacy", ["targets"]) => scoped,
                ("inbox", ["code"]) => !scoped,
                _ => false,
            }
        }
        ["comms", "inbox" | "people" | "search" | "identity"] | ["comms", "inbox", "new" | "rooms"] | ["comms", "identity", "connection"] => true,
        ["comms", "object", subject] | ["comms", "about", subject] => object(subject),
        ["comms", "about", subject, owner] => object(subject) && id(owner, "1"),
        ["comms", "dm", player] | ["comms", "people", player] => id(player, "1"),
        ["comms", "search", query] => text(query, 128),
        ["comms", rest @ ..] => {
            let rest = match rest { ["inbox", rest @ ..] => rest, rest => rest };
            match rest {
                [key] => account(key),
                [key, chat] | [key, chat, "manage"] => account(key) && room(chat),
                [key, chat, "event", post] | [key, chat, "event", post, "thread"] | [key, chat, "thread", post] => account(key) && room(chat) && event(post),
                _ => false,
            }
        }
        // Metrics (console/rooms/metrics*.js). Telemetry under `lab` is what it was called before; the Console forwards those.
        ["metrics"] | ["metrics", "funnel" | "fix" | "first" | "playing" | "staying" | "quiet" | "trends" | "data"] => true,
        ["metrics", "first", part] => matches!(*part, "signup" | "training" | "after"),
        ["metrics", "quiet", player] => id(player, "1"),
        ["metrics", "fix" | "trends", what] => !what.is_empty() && what.len() <= 24 && what.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'),
        ["lab", rest @ ..] => match rest {
            ["stats" | "telemetry" | "grass" | "history" | "record" | "dossier"]
            | ["stats", "galaxy" | "economy" | "engine" | "best" | "charts" | "contest"]
            | ["telemetry", "join" | "learn" | "stay" | "leaving" | "data"] | ["telemetry", "data", "history"]
            | ["grass", "watches"] | ["history", "me" | "armada" | "guild" | "acts" | "raid" | "hour"] | ["record", "hulls" | "versus"] => true,
            ["stats", "charts", "saved", chart] => text(chart, 480),
            ["stats", "charts", "providers", list] => providers(list),
            ["history", "raid", planet] => id(planet, "2"),
            // The dossier: one page per object (console/dossier.js); a player's has three more views.
            ["dossier", subject] => object(subject),
            ["dossier", player, "awards" | "hulls" | "versus"] => id(player, "1"),
            // A planet's page with the move ticket open (the map window's move button lands here).
            ["dossier", planet, "move"] => id(planet, "2"),
            ["dossier", player, "versus", other] => id(player, "1") && id(other, "1"),
            ["dossier", "find", words] => text(words, 120),
            // The addresses the dossier replaced: each still opens, and redirects into it.
            ["record", player] | ["record", "hulls" | "versus", player] => id(player, "1"),
            ["record", "versus", left, right] => id(left, "1") && id(right, "1"),
            ["lookup", subject] => object(subject),
            _ => false,
        },
        ["cluster", rest @ ..] => match rest {
            ["proofs" | "gpu" | "running" | "cluster"] | ["cluster", "grants" | "links" | "bounty" | "share"] => true,
            // The rooms before these: each still opens, on the screen that took its place.
            ["queue" | "engine"] | ["queue", "finished"] => true,
            ["running", "proof", task] | ["queue", "task", task] => encoded_matrix_segment(task, 255),
            ["cluster", "links" | "bounty", crew] => room(crew),
            _ => false,
        },
        ["settings", rest @ ..] => match rest {
            ["health" | "signed" | "devices" | "settings" | "signals"] | ["devices", "add"]
            | ["settings", "alerts" | "sound" | "screen" | "game" | "menubar" | "windows" | "prices" | "switches" | "agents" | "app"]
            | ["signals", "raid" | "ore" | "build" | "fleet" | "power" | "moved" | "charts"] => true,
            ["signed", lane] => signed_lane(lane),
            ["signed", lane, record] => signed_lane(lane) && record.len() <= 20 && !record.is_empty() && record.bytes().all(|b| b.is_ascii_digit()),
            ["signals", "charts", rest @ ..] => match rest { ["saved", chart] => text(chart, 480), ["providers", list] => providers(list), _ => false },
            ["settings", "sound", "cue", cue] => sound_cue(cue),
            // The rooms before these: each still opens, on the screen that took its place.
            ["status" | "sound" | "accounts"] | ["status", "signing" | "agents"]
            | ["settings", "routes" | "engine" | "prices" | "windows" | "automation" | "strip" | "menubar" | "text"]
            | ["settings", "text", "small" | "medium" | "large" | "xlarge"] => true,
            ["sound", "cue", cue] => sound_cue(cue),
            _ => false,
        },
        ["sim"] | ["sim", "challenges" | "record"] | ["sim", "challenges", "finished" | "stale" | "new"] => true,
        ["sim", "challenges", "new", player] => text(player, 128),
        ["sim", "challenges", "battle", key, chat, post] => account(key) && room(chat) && event(post),
        ["map"] | ["map", "sim"] => true,
        ["map", target] | ["map", target, "log"] => id(target, "2") || id(target, "9"),
        ["map", target, "struct", hull] => (id(target, "2") || id(target, "9")) && id(hull, "5"),
        _ => false,
    }
}

/// Accepts every route the Console can be on: the rebuilt rooms' own routes,
/// the same under a rail alias (`work`, `intel`, `system`, `messages`), and
/// the older routes the rest of the app still opens.
pub(crate) fn console_route(route: &str) -> Result<&str, String> {
    if let Some((over, page)) = route.split_once("/@") { return object_page(over, page).then_some(route).ok_or_else(|| "Invalid object page".into()); }
    let root = route.split('/').next().unwrap_or(route);
    if let Some((_, room)) = CONSOLE_ALIASES.iter().find(|(alias, _)| *alias == root) {
        known_console_route(&format!("{room}{}", &route[root.len()..]))?;
        return Ok(route);
    }
    known_console_route(route)
}

/// An object's page as the Console itself writes it: `<a screen>/@<id>`, then at most a tab and what that tab is about
/// (`energy/market/@11-84`, `guild/members/@1-61/guild`, `armada/field/@1-61/versus/1-194`). Messages and the map are
/// windows of their own and hold no such page.
fn object_page(over: &str, page: &str) -> bool {
    let id = |s: &str| s.split_once('-').is_some_and(|(kind, n)| {
        matches!(kind, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "9" | "10" | "11") && !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())
    });
    let word = |s: &str| !s.is_empty() && s.len() <= 24 && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'-');
    let parts: Vec<&str> = page.split('/').collect();
    !matches!(console_root(over), "comms" | "map") && !over.contains('?') && console_route(over).is_ok()
        && match parts.as_slice() {
            [o] => id(o),
            [o, tab] => id(o) && word(tab),
            [o, tab, about] => id(o) && word(tab) && (id(about) || word(about)),
            _ => false,
        }
}

fn known_console_route(route: &str) -> Result<&str, String> {
    if raid_warning_route(route) || desktop_route(route) { return Ok(route); }
    if let Some(path) = route.strip_prefix("comms/") {
        let parts: Vec<_> = path.split('/').collect();
        let valid = match parts.as_slice() {
            [guild] => encoded_matrix_segment(guild, 1024),
            [guild, room] => encoded_matrix_segment(guild, 1024) && encoded_matrix_segment(room, 1024),
            [guild, room, "event", event, "power", station, actor] => encoded_matrix_segment(guild, 1024)
                && encoded_matrix_segment(room, 1024)
                && event.strip_prefix("%24").is_some_and(|id| encoded_matrix_segment(id, 254))
                && station.strip_prefix("4-").is_some_and(|n| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()))
                && encoded_matrix_segment(actor, 255)
                && actor.strip_prefix("%40").and_then(|id| id.split_once("%3A"))
                    .is_some_and(|(local, server)| !local.is_empty() && !server.is_empty()),
            [guild, room, "event", event] => encoded_matrix_segment(guild, 1024) && encoded_matrix_segment(room, 1024)
                && event.strip_prefix("%24").is_some_and(|id| encoded_matrix_segment(id, 254)),
            _ => false,
        };
        if valid { return Ok(route); }
    }
    if let Some(path) = route.strip_prefix("lab/growth/view/") {
        let parts: Vec<_> = path.split('/').collect();
        if let [guild, compare @ ("combined" | "interface" | "guild" | "replicant" | "tutorial"), population @ ("players" | "everyone"),
            "1" | "7" | "30" | "all", week, "source" | "gap" | "rate" | "incomplete", segment, history @ ..] = parts.as_slice() {
            let guild_ok = *guild == "all" || guild.strip_prefix("0-").is_some_and(|id|
                !id.is_empty() && id.len() <= 9 && id.bytes().all(|b| b.is_ascii_digit()));
            let global = *guild == "all" && *compare == "combined" && *population == "players";
            let join_week = |day: &str| {
                use chrono::{Datelike, NaiveDate, Weekday};
                day.len() == 10 && NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok_and(|d|
                    d.weekday() == Weekday::Mon && d.to_string() == day)
            };
            let history = match history {
                [rest @ .., "cohort", day] if *week != "1" && join_week(day) => rest,
                other => other,
            };
            let history = match history {
                [history @ .., "retention", day, period] => {
                    if *compare == "combined" || !join_week(day) || !matches!(period.as_bytes(), [b'1'..=b'8']) {
                        return Err("Invalid retention comparison".into());
                    }
                    history
                }
                other => other,
            };
            let history_ok = match history {
                [] | ["history", "7" | "30" | "60", "shared" | "separate", "none"] => true,
                ["history", "7" | "30" | "60", "shared" | "separate", keys] => {
                    let mut seen = std::collections::HashSet::new();
                    keys.split(',').all(|key| seen.insert(key) && (matches!(key, "new" | "activations")
                        || global && matches!(key, "signup_starts_daily" | "signup_completions_daily" | "dau" | "wau" | "humans" | "replicants"))) && seen.len() <= 6
                }
                _ => false,
            };
            if history_ok && guild_ok && matches!(week.as_bytes(), [b'0'..=b'8']) && segment.len() <= 384
                && decoded_console_segment(segment, 384).and_then(|bytes| String::from_utf8(bytes).ok())
                    .is_some_and(|name| !name.trim().is_empty() && !name.bytes().any(|b| b.is_ascii_control())) {
                return Ok(route);
            }
        }
    }
    if let Some(path) = route.strip_prefix("armada/roster/") {
        let parts: Vec<_> = path.split('/').collect();
        if let [operator, "all" | "productive" | "raider" | "bait", "alpha" | "ore" | "charge" | "stale"] = parts.as_slice() {
            if operator.strip_prefix("1-").is_some_and(|id| !id.is_empty() && id.len() <= 9 && id.bytes().all(|b| b.is_ascii_digit())) {
                return Ok(route);
            }
        }
        return Err("Invalid Armada roster view".into());
    }
    if let Some((station, guild)) = route.strip_prefix("energy/distribution/4-").or_else(|| route.strip_prefix("energy/station/4-")).and_then(|rest| rest.split_once("/guild/0-")) {
        if [station, guild].iter().all(|n| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())) {
            return Ok(route);
        }
    }
    let object_number = route.strip_prefix("armada/station/4-").and_then(|rest| rest.strip_suffix("/affected"))
        .or_else(|| route.strip_prefix("energy/guild/0-"))
        .or_else(|| route.strip_prefix("energy/station/4-"))
        .or_else(|| route.strip_prefix("energy/distribution/4-"))
        .or_else(|| route.strip_prefix("energy/substations/4-"))
        .or_else(|| route.strip_prefix("energy/providers/4-"))
        .or_else(|| route.strip_prefix("energy/market/extend/11-"))
        .or_else(|| route.strip_prefix("lab/operations/player/1-"))
        .or_else(|| route.strip_prefix("armada/trace/1-"));
    if let Some(number) = object_number {
        if !number.is_empty() && number.len() <= 9 && number.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(route);
        }
    }
    if let Some(id) = route.strip_prefix("armada/behaviour/") {
        if !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
            return Ok(route);
        }
    }
    if let Some(id) = route.strip_prefix("armada/orders/") {
        if super::order_book::def(id).is_some() { return Ok(route); }
    }
    let trace_subject = |id: &str| id.split_once('-').is_some_and(|(kind, number)| {
        matches!(kind, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "9" | "10" | "11")
            && !number.is_empty() && number.len() <= 9 && number.bytes().all(|b| b.is_ascii_digit())
    });
    if route.strip_prefix("lab/operations/subject/").is_some_and(trace_subject) { return Ok(route); }
    if let Some(path) = route.strip_prefix("lab/operations/order/") {
        let scope = path.strip_suffix("/issues").unwrap_or(path);
        let (order, subject) = scope.split_once("/subject/").map_or((scope, None), |(id, obj)| (id, Some(obj)));
        if super::order_book::def(order).is_some() && subject.is_none_or(trace_subject) { return Ok(route); }
    }
    if let Some(rest) = route.strip_prefix("armada/raid/") {
        let parts: Vec<&str> = rest.split('/').collect();
        let object = |id: &str, prefix: &str| id.strip_prefix(prefix).is_some_and(|n| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()));
        if parts.len() == 3 && object(parts[0], "2-") && object(parts[1], "1-") && ["0", "10", "20", "40"].contains(&parts[2]) { return Ok(route); }
    }

    if let Some(rest) = route.strip_prefix("guild/0-") {
        let (number, view) = rest.split_once('/').unwrap_or((rest, "members"));
        if !number.is_empty() && number.len() <= 9 && number.bytes().all(|b| b.is_ascii_digit()) {
            if ["members", "members/raid-unread", "defence", "treasury", "services", "administrators", "permissions", "settings", "diplomacy", "targets", "conversations"].contains(&view) { return Ok(route); }
            if let Some(station) = view.strip_prefix("members/station/4-") {
                if !station.is_empty() && station.len() <= 9 && station.bytes().all(|b| b.is_ascii_digit()) { return Ok(route); }
            }
            if let Some((event, reader)) = view.strip_prefix("defence/plan/%24").and_then(|rest| rest.split_once("/reader/1-")) {
                if encoded_matrix_segment(event, 254) && !reader.is_empty() && reader.len() <= 9 && reader.bytes().all(|b| b.is_ascii_digit()) { return Ok(route); }
            }
            if let Some(id) = view.strip_prefix("defence/rally/%24").or_else(|| view.strip_prefix("defence/plan/%24")) {
                if encoded_matrix_segment(id, 254) { return Ok(route); }
            }
        }
    }
    for (prefix, kind) in [("spectator/planet/", "2"), ("spectator/fleet/", "9")] {
        if let Some(id) = route.strip_prefix(prefix) {
            let id = if kind == "2" { id.strip_suffix("/guards").unwrap_or(id) } else { id };
            if let Some((actual, number)) = id.split_once('-') {
                if actual == kind && !number.is_empty() && number.len() <= 9 && number.bytes().all(|b| b.is_ascii_digit()) { return Ok(route); }
            }
        }
    }
    if let Some(rest) = route.strip_prefix("lab/lookup/request/1-") {
        if let Some((player, request)) = rest.split_once('/') {
            if !player.is_empty() && player.len() <= 9 && player.bytes().all(|b| b.is_ascii_digit())
                && encoded_matrix_segment(request, 128) {
                return Ok(route);
            }
        }
    }
    if let Some(id) = route.strip_prefix("lab/lookup/object/") {
        if let Some((kind, number)) = id.split_once('-') {
            if id.len() <= 64 && ["0", "1", "2", "3", "4", "5", "6", "9", "10", "11"].contains(&kind)
                && !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()) {
                return Ok(route);
            }
        }
    }
    if let Some(query) = route.strip_prefix("lab/lookup/find/").or_else(|| route.strip_prefix("lab/charts/saved/")) {
        // encodeURIComponent output only; decoded solely into the lookup input.
        if !query.is_empty() && query.len() <= 1440
            && query.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.!~*'()%".contains(&b)) {
            return Ok(route);
        }
    }
    match route {
        "armada" | "armada/sweep" | "armada/appearance" | "armada/orders" | "armada/replication" | "armada/replication/create" | "armada/replication/queue" | "energy" | "energy/production" | "energy/production/extraction" | "energy/production/refining"
        | "energy/margins" | "energy/guild" | "energy/substations" | "energy/transfers" | "energy/market" | "energy/market/compare" | "energy/market/shortfall" | "energy/market/agreements" | "energy/market/sell" | "energy/market/providers" | "energy/infusions" | "guild" | "guild/inbox" | "guild/administrators" | "guild/permissions" | "guild/settings" | "guild/diplomacy" | "guild/targets" | "guild/conversations" | "guild/members" | "guild/services" | "guild/treasury" | "guild/defence" | "comms" | "lab" | "lab/operations" | "lab/operations/agents" | "lab/operations/proofs"
        | "lab/growth/acquisition" | "lab/growth/activation" | "lab/growth/retention"
        | "lab/charts" | "lab/lookup" | "lab/network" | "lab/network/history" | "lab/sound" | "lab/trace" | "cluster"
        | "spectator" | "spectator/raids/incoming" | "spectator/raids/outgoing" | "settings" | "settings/interface" | "settings/layouts" | "settings/engine" | "settings/prices" | "settings/desktop-alerts" | "settings/automation" | "settings/access" => Ok(route),
        _ => Err("Unknown Console destination".into()),
    }
}

pub const PALETTE_LABEL: &str = "palette";

// ── Doors that used to be windows of their own ───────────────────────────────

/// The 13 kinds a Dossier could be opened on.
pub const KINDS: [&str; 13] = [
    "player", "replicant", "guild", "planet", "fleet", "struct", "substation", "reactor", "provider", "agreement", "raid",
    "order", "behaviour",
];

/// The Console screen for one object, by kind. A chain object opens its
/// dossier (`lab/dossier/<id>`); a guild its own room; an Order and a
/// Behaviour the Armada screen that edits them; a raid (named by its planet)
/// the raid on that planet. The id must be of the kind named.
pub fn dossier_route(kind: &str, id: &str) -> Result<String, String> {
    let id = id.trim();
    if !KINDS.contains(&kind) {
        return Err(format!("'{kind}' is not a Dossier kind"));
    }
    let route = match kind {
        "behaviour" => format!("armada/behaviour/{}", id.strip_prefix("bh-").unwrap_or(id)),
        "order" => {
            let key = id.to_ascii_lowercase();
            let key = key.strip_prefix("auto_").unwrap_or(&key);
            let key = match key { "crew_work" => "cluster_work", "crew_submit" => "cluster_sign", other => other };
            let order = super::order_book::by_name(key).ok_or("Unknown Order")?;
            format!("armada/orders/{}", order.id)
        }
        "guild" => {
            // Require a guild identity, not an unscoped Guild control destination.
            let number = id.strip_prefix("0-").ok_or("Guild ID required")?;
            if number.is_empty() || number.len() > 9 || !number.bytes().all(|b| b.is_ascii_digit()) { return Err("Invalid guild ID".into()); }
            format!("guild/{id}")
        }
        "raid" if !id.starts_with("2-") => return Err(format!("'{id}' is not a planet")),
        "raid" => format!("war/fights/{id}"),
        _ => {
            let prefix = match kind {
                "player" | "replicant" => "1-", "planet" => "2-", "reactor" => "3-", "substation" => "4-", "struct" => "5-",
                "fleet" => "9-", "provider" => "10-", _ => "11-",
            };
            if !id.starts_with(prefix) { return Err(format!("'{id}' is not a {kind}")); }
            format!("lab/dossier/{id}")
        }
    };
    console_route(&route)?;
    Ok(route)
}

/// `mcp_dossier_window({kind, id})` → `{label, opened, route}`: the Console at
/// that object. The Map Viewer, Comms and the war card open an object this way.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_dossier_window(app: tauri::AppHandle, kind: String, id: String) -> Result<Value, String> {
    let route = dossier_route(&kind.trim().to_ascii_lowercase(), &id)?;
    let label = format!("console-{}", console_root(&route));
    let opened = app.get_webview_window(&label).is_none();
    open_console_workspace(app, route.clone())?;
    Ok(json!({ "label": label, "opened": opened, "route": route }))
}

/// The three readings the menu bar and the companion open: where each lives
/// in the Console.
pub fn appliance_console_route(kind: &str) -> Result<&'static str, String> {
    match kind.trim().to_ascii_lowercase().as_str() {
        "power" => Ok("energy/network"),
        "replicate" => Ok("armada/replicate"),
        "cluster" => Ok("cluster/cluster"),
        _ => Err(format!("'{kind}' is not an appliance")),
    }
}

/// Open the Console at one of those three. Rust-side doors only (the menu
/// bar, the companion); pages open a route themselves.
pub fn open_appliance(app: tauri::AppHandle, kind: &str) -> Result<(), String> {
    open_console_workspace(app, appliance_console_route(kind)?.to_string())
}

/// The Console is on screen in some window.
pub fn console_is_open(app: &tauri::AppHandle) -> bool {
    app.webview_windows().keys().any(|label| is_console_label(label))
}

/// Bring the Console forward for something the player sanctioned: a question
/// an agent or a policy is waiting on (it is a Needs-you row there), or
/// `structs_board {open:true}`. Returns whether a Console window exists.
pub fn summon_console(app: &tauri::AppHandle, why: &str) -> bool {
    if console_is_open(app) {
        return true;
    }
    match open_console_at(app.clone(), CONSOLE_LABEL, None) {
        Ok(()) => {
            eprintln!("[Console] opened ({why})");
            true
        }
        Err(e) => {
            eprintln!("[Console] couldn't open ({why}): {e}");
            false
        }
    }
}

/// Don't open (and take focus) for an important line more than once per this
/// long; lines still land in the feed and are read when the window opens.
const AUTO_OPEN_DEBOUNCE_MS: f64 = 600_000.0;
static LAST_AUTO_OPEN: std::sync::Mutex<f64> = std::sync::Mutex::new(0.0);

/// Is an automatic open due? Pure: closed, opted in, and not within the
/// debounce of the last one.
pub fn auto_open_due(open: bool, opted_in: bool, now_ms: f64, last_ms: f64) -> bool {
    !open && opted_in && now_ms - last_ms >= AUTO_OPEN_DEBOUNCE_MS
}

/// Open the Console for an important feed line, ONLY when the player opted
/// in (`structs_policy set board_auto_open true`). Without that it stays
/// closed however important the line; the line is in the feed either way.
pub fn open_console_for_important_line(app: &tauri::AppHandle) {
    let opted_in = crate::mcp::policy::POLICY_ENGINE.read().map(|e| e.is_enabled("board_auto_open")).unwrap_or(false);
    let now = crate::hasher::types::now_millis();
    {
        let mut last = LAST_AUTO_OPEN.lock().unwrap_or_else(|e| e.into_inner());
        if !auto_open_due(console_is_open(app), opted_in, now, *last) {
            return;
        }
        *last = now;
    }
    summon_console(app, "important event");
}

/// One launch after the older windows were retired: if Team Ops / Command,
/// the Terminal or a window of a retired room (Decks) was open at the last
/// quit, the Console opens in their place at its default room, and the old
/// notes are cleared so it happens once.
pub fn carry_over_retired_windows(app: &tauri::AppHandle) {
    let mut was_open = false;
    for room in RETIRED_ROOMS {
        let Some(path) = console_session_path(&format!("console-{room}")) else { continue };
        let Some(note) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        if retired_note_was_open(&note, "open") {
            was_open = true;
            let _ = std::fs::write(&path, json!({"open": false}).to_string());
        }
    }
    for (file, key) in [("board_window.json", "open"), ("terminal-windows.json", "open")] {
        let Some(path) = crate::mcp::config_store::config_path(file) else { continue };
        let Some(mut v) = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        if retired_note_was_open(&v, key) {
            was_open = true;
            v[key] = json!(false);
            for list in ["workspaces", "decks", "cards"] {
                if v.get(list).is_some() { v[list] = json!([]); }
            }
            let _ = std::fs::write(&path, v.to_string());
        }
    }
    if was_open && !console_is_open(app) {
        summon_console(app, "a retired window was open at last exit");
    }
}

/// Did a retired window's note say something of it was open? Pure.
pub fn retired_note_was_open(note: &Value, key: &str) -> bool {
    note[key].as_bool().unwrap_or(false)
        || ["workspaces", "decks", "cards"].iter().any(|list| note[*list].as_array().is_some_and(|a| !a.is_empty()))
}

/// The overlay window's own way out, present before its page has loaded:
/// Escape on keyup (WKWebView drops the keydown in a focused input) closes
/// the window, so an overlay whose page failed never keeps the keyboard.
/// The page (console/menu-overlay.js) closes on Escape, blur and a pick.
const OVERLAY_SCRIPT: &str = r#"
(function () {
  if (window.__structsOverlay) return;
  window.__structsOverlay = true;
  window.addEventListener('keyup', function (e) {
    if (e.key !== 'Escape') return;
    try { window.__TAURI__.core.invoke('mcp_palette_overlay', { open: false }); } catch (err) {}
  }, true);
})();
"#;

/// Shown again: an empty field and fresh readings (`MenuOverlay.show` in
/// console/menu-overlay.js; sx-menu.test.mjs runs this string against the page).
const SHOW_SCRIPT: &str = "try { if (window.MenuOverlay) window.MenuOverlay.show(); } catch (e) {}";

/// The page the overlay window loads: the menu alone.
pub const OVERLAY_PAGE: &str = "console/menu.html";

/// The menu is drawn at 380×420 layout px and doubles itself once its
/// window is 600 wide. Its size is decided by the DISPLAY the game is on (a
/// desktop-sized one, 1152 wide or 1024 tall, gets the doubled menu), never
/// by how big the game's window happens to be at that moment: the menu is
/// one size on one display, every time it opens.
pub fn overlay_size(display: (f64, f64)) -> (f64, f64) {
    let (w, h): (f64, f64) = if display.0 >= 1152.0 || display.1 >= 1024.0 { (760.0, 840.0) } else { (380.0, 420.0) };
    (w.min(display.0 - 32.0).max(320.0), h.min(display.1 - 64.0).max(240.0))
}

/// Where a menu of `size` sits: centred on the game window, near its top,
/// and kept whole inside the display's work area (`area`: x, y, w, h).
pub fn overlay_place(size: (f64, f64), game: (f64, f64, f64, f64), area: (f64, f64, f64, f64)) -> (f64, f64) {
    let (w, h) = size;
    let x = game.0 + (game.2 - w) / 2.0;
    let y = game.1 + (game.3 * 0.08).min((game.3 - h).max(0.0));
    (x.min(area.0 + area.2 - w).max(area.0), y.min(area.1 + area.3 - h).max(area.1))
}

/// The overlay's size and place, in logical points: by the display the game
/// window is on; a display that cannot be read falls back to the game window.
fn overlay_frame(app: &tauri::AppHandle) -> (f64, f64, Option<(f64, f64)>) {
    let Some(main) = app.get_webview_window("main") else { return (760.0, 840.0, None) };
    let (Ok(scale), Ok(pos), Ok(size)) = (main.scale_factor(), main.outer_position(), main.outer_size()) else {
        return (760.0, 840.0, None);
    };
    let p = pos.to_logical::<f64>(scale);
    let s = size.to_logical::<f64>(scale);
    let game = (p.x, p.y, s.width, s.height);
    let area = main.current_monitor().ok().flatten().map(|m| {
        let a = m.work_area();
        let at = a.position.to_logical::<f64>(m.scale_factor());
        let sz = a.size.to_logical::<f64>(m.scale_factor());
        (at.x, at.y, sz.width, sz.height)
    }).filter(|a| a.2 > 0.0 && a.3 > 0.0).unwrap_or(game);
    let (w, h) = overlay_size((area.2, area.3));
    let (x, y) = overlay_place((w, h), game, area);
    (w, h, Some((x, y)))
}

/// Does closing the overlay hand the keyboard back to the game? Only when
/// the overlay still held it (Escape, or a pick that opened nothing). A pick
/// that opened a window has already moved focus there, and the menu's
/// close arrives after it: raising the game then put the new window BEHIND
/// the game, so it looked as if it never opened (owner, 2026-12-03).
pub fn give_focus_back(overlay_held_focus: bool) -> bool {
    overlay_held_focus
}

/// `mcp_palette_overlay({open})` → `{open}`. Callable from `main` (the game's
/// ⌘K) and from the overlay itself (Escape). Opening builds the window the
/// first time and shows and focuses it after; closing hides it.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_palette_overlay(app: tauri::AppHandle, open: bool) -> Result<Value, String> {
    let existing = app.get_webview_window(PALETTE_LABEL);
    if !open {
        let held_focus = existing.as_ref().and_then(|w| w.is_focused().ok()).unwrap_or(false);
        if let Some(w) = existing {
            let _ = w.hide();
        }
        if give_focus_back(held_focus) {
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_focus();
            }
        }
        return Ok(json!({ "open": false }));
    }
    let (w, h, at) = overlay_frame(&app);
    if let Some(win) = existing {
        if let Some((x, y)) = at {
            let _ = win.set_position(tauri::LogicalPosition::new(x, y));
        }
        let _ = win.set_size(tauri::LogicalSize::new(w, h));
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.eval(SHOW_SCRIPT);
        return Ok(json!({ "open": true }));
    }
    let mut b = WebviewWindowBuilder::new(&app, PALETTE_LABEL, WebviewUrl::App(OVERLAY_PAGE.into()))
        .title("Menu")
        .inner_size(w, h)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .accept_first_mouse(true)
        .initialization_script(OVERLAY_SCRIPT);
    if let Some((x, y)) = at {
        b = b.position(x, y);
    }
    if let Some(main) = app.get_webview_window("main") {
        b = b.parent(&main).map_err(|e| e.to_string())?;
    }
    let win = b.build().map_err(|e| e.to_string())?;
    // Losing focus ends it: a pick opened a window, or the player went back
    // to the game.
    let handle = win.clone();
    win.on_window_event(move |e| {
        if let tauri::WindowEvent::Focused(false) = e {
            let _ = handle.hide();
        }
    });
    let _ = win.set_focus();
    Ok(json!({ "open": true }))
}

/// The identity most recently synchronized by the game; no roster sweep or network read.
#[tauri::command(async)]
pub fn desktop_account_context(window: tauri::WebviewWindow) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    account_context()
}

/// Resolve a guild's published mark through the game's image cache.
#[tauri::command]
pub async fn desktop_guild_mark(window: tauri::WebviewWindow, guild_id: Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    guild_mark(guild_id).await
}

pub(crate) async fn guild_mark(guild_id: Option<String>) -> Result<Value, String> {
    let id = match guild_id {
        Some(id) => id,
        None => {
            let account = account_context()?;
            let Some(id) = account["guild_id"].as_str().filter(|_| account["player_id"].is_string()) else {
                return Ok(Value::Null);
            };
            id.to_owned()
        }
    };
    if !id.strip_prefix("0-").is_some_and(|n| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())) {
        return Err("Invalid guild ID".into());
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    crate::mcp::game_stats::ensure_guilds(&client).await;
    let Some(guild) = crate::mcp::game_stats::guild_summary(&id) else { return Ok(Value::Null); };
    let image = match guild["logo"].as_str().map(str::trim).filter(|url| !url.is_empty()) {
        Some(url) => crate::remote_image::remote_image(url.to_owned()).await?["data_url"].clone(),
        None => Value::Null,
    };
    Ok(json!({"guild_id": id, "name": guild["name"], "image": image}))
}

/// Shared read for the authenticated browser and trusted native window.
pub(crate) fn account_context() -> Result<Value, String> {
    let state = crate::game_state::GAME_STATE.read().map_err(|_| "Account context unavailable")?;
    Ok(json!({
        "player_id": state.player_id,
        "name": state.player_name,
        "guild_id": state.guild_id,
        "wallet_address": state.wallet_address,
    }))
}

/// Bring the existing game account flow forward without copying its identity controls.
#[tauri::command(async)]
pub fn desktop_account_open(app: tauri::AppHandle, window: tauri::WebviewWindow, section:Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let main = app.get_webview_window("main").ok_or("Game window is unavailable")?;
    main.unminimize().map_err(|e| e.to_string())?;
    main.show().map_err(|e| e.to_string())?;
    main.set_focus().map_err(|e| e.to_string())?;
    let section=section.as_deref().unwrap_or("account");if !["account","devices"].contains(&section){return Err("Unknown account section".into());}
    main.eval(&format!("try {{ window.StructsAccountNavigation.open({}); }} catch (_) {{ window.alert('Account controls are not ready. Wait for the game to load, then open Settings.'); }}",serde_json::to_string(section).map_err(|e|e.to_string())?)).map_err(|e| e.to_string())?;
    Ok(json!({ "requested": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accepts(routes: &[&str]) { for route in routes { assert_eq!(console_route(route), Ok(*route), "{route}"); } }
    fn refuses(routes: &[&str]) { for route in routes { assert!(console_route(route).is_err(), "{route}"); } }

    #[test]
    fn armada_room_routes_name_exact_orders_players_and_raids() {
        accepts(&["armada/orders/revisions", "armada/orders/revisions/raid", "armada/orders/standdown", "armada/orders/targets",
            "armada/orders/doctrine", "armada/orders/doctrine/versions", "armada/raid/2-4", "armada/raid/2-4/1-271",
            "armada/roster", "armada/roster/1-271", "armada/roster/retune", "armada/roster/1-27/raider/stale",
            "armada/replicate", "armada/replicate/ceiling", "armada/behaviours", "armada/behaviours/Night-Guard_2",
            "armada/raids", "armada/raids/planet/2-17", "armada/raids/fleet/9-17",
            "armada/field", "armada/field/by/doing", "armada/orders", "armada/settings", "armada/settings/raid", "armada/orders/guards", "armada/behaviours/more"]);
        refuses(&["armada/field/by/name", "armada/settings/missing", "armada/field/1-27"]);
        refuses(&["war/raids", "war/targets/1-4", "war/targets/2-4/2-5", "war/targets/2-4/1-5/0", "war/fights/1-4", "war/fights/2-4/1-5", "command/later",
            "armada/orders/revisions/missing", "armada/orders/revisions/raid/extra", "armada/orders/doctrine/other",
            "armada/raid/1-4", "armada/raid/2-4/2-271", "armada/roster/2-271", "armada/roster/1-", "armada/roster/1-271/extra",
            "armada/roster/retune/extra", "armada/replicate/other", "armada/behaviours/a%2Fb", "armada/behaviours/a/b",
            "armada/raids/planet/9-17", "armada/raids/fleet/2-17", "armada/raids/planet/2-17/extra", "armada/raids/other"]);
    }

    #[test]
    fn energy_room_routes_take_ids_of_the_right_kind() {
        accepts(&["energy/network", "energy/network/if/6-17", "energy/network/if/3-2", "energy/capacity", "energy/capacity/rent", "energy/capacity/rent/10-8", "energy/capacity/infuse", "energy/capacity/infuse/250",
            "energy/capacity/ask", "energy/capacity/give", "energy/capacity/give/4-1", "energy/capacity/give/4-1?need=10300&for=1-4384", "energy/capacity/sell", "energy/capacity/day/4-17", "energy/stations/build", "energy/stations/build/6-17",
            "energy/market/rented", "energy/market/yours", "energy/market/new", "energy/market/new/4-17"]);
        accepts(&["energy/market/@11-84", "energy/market/@10-8", "energy/network/@3-2/move", "energy/stations/@4-17/players", "guild/members/@1-61/guild",
            "armada/field/@1-61/versus/1-194", "work/proofs/@2-17"]);
        refuses(&["energy/market/@", "energy/market/@7-1", "energy/market/@11-", "energy/market/@11-84/a/b/c", "energy/market/@11-84/%00", "energy/nowhere/@11-84",
            "energy/market/@11-84/@10-8", "comms/inbox/@1-61", "messages/inbox/@1-61", "map/2-223/@1-61", "/@1-61", "energy/capacity/give/4-1?for=1-2/@1-61"]);
        refuses(&["energy/network/if/1-4", "energy/network/6-17", "energy/capacity/rent/11-8", "energy/capacity/infuse/2.5", "energy/capacity/give/6-1", "energy/capacity/give/4-1?go=1", "energy/capacity/day/6-1",
            "energy/stations/build/5-1", "energy/market/new/10-1", "energy/market/new/4-1/x"]);
        accepts(&["energy/power", "energy/power/margins", "energy/power/infuse", "energy/power/infuse/250", "energy/power/defuse/3-2",
            "energy/power/defuse/3-2/1-61", "energy/power/move/3-2", "energy/power/move/3-2/1-61", "energy/grid", "energy/grid/4-17",
            "energy/grid/4-17/cap", "energy/grid/allocate", "energy/grid/allocate/4-17", "energy/grid/allocate/4-1?need=10300&for=1-4384", "energy/grid/allocate/4-1?for=1-4384", "energy/grid/guild", "energy/grid/guild/0-12", "energy/vault/to/1-61",
            "energy/allocations", "energy/allocations/6-17", "energy/allocations/new", "energy/allocations/new/4-1", "energy/allocations/new/4-1?need=10300&for=1-4384", "energy/allocations/new/from/0-9",
            "energy/stations", "energy/stations/4-17", "energy/stations/4-17/cap", "energy/stations/4-17/players", "energy/stations/4-17/close", "energy/stations/new", "energy/stations/new/from/1-61",
            "energy/stations/new/on/6-17", "energy/stations/guild", "energy/stations/guild/0-12", "energy/stations/4-17/fit", "energy/stations/4-17/access", "guild/access", "guild/access/0-9", "guild/access/0-9/stations", "guild/access/names", "guild/access/right/spend", "guild/access/0-9/right/mint", "guild/access/player/1-7", "guild/access/give", "guild/access/0-9/give/1-7",
            "energy/allocations/new/4-1?give=33000",
            "energy/power/route/6-17", "energy/power/spare", "energy/outlook", "energy/outlook/4-17", "energy/outlook/0-9", "energy/outlook/lose", "energy/outlook/lose/1-194", "energy/outlook/lose/1-194/5-9", "energy/market/sell",
            "energy/market", "energy/market/10-8", "energy/market/shortfall", "energy/offers", "energy/offers/new", "energy/offers/10-8",
            "energy/offers/11-84", "energy/vault"]);
        // Holdings and Send live in Assets; the older Vault addresses still open (the page moves them).
        accepts(&["comms/about/4-1", "comms/about/10-3/1-61", "messages/about/5-812"]);
        refuses(&["comms/about/4-1/0-5", "comms/about/4-1/1-61/extra"]);
        accepts(&["you", "you/balances", "you/balances/sweep", "you/send", "you/send/to/1-61", "you/send/from/0-5/asset/uguild.0-5", "you/history", "you/history/1-271/p/3"]);
        refuses(&["you/other", "you/send/..", "you/send/to/1-61?x=1", "you/send/%41"]);
        accepts(&["guild/rivalry", "guild/rivalry/0-12", "guild/rights", "guild/rights/0-12", "guild/rights/0-12/4-37", "guild/rights/12-1", "guild/bank", "guild/bank/0-12/redeem", "guild/bank/seize/1-61",
            "guild/depot", "guild/depot/0-12", "guild/depot/0-12/type/9", "guild/depot/import", "guild/run", "guild/run/0-12", "guild/run/mine/money", "guild/run/0-12/owner", "guild/run/found", "guild/join", "guild/join/0-7", "guild/join/code",
            "guild/rivalry/@0-7", "guild/rivalry/@0-7/between-us"]);
        refuses(&["guild/rights/1-61", "guild/bank/steal", "guild/bank/seize/0-1", "guild/depot/type/1", "guild/depot/type/14", "guild/depot/4-1", "guild/run/other", "guild/join/1-7", "guild/rivalry/0-12/x"]);
        accepts(&["assets", "assets/holdings", "assets/ore", "assets/send", "assets/send/to/1-61", "assets/send/from/1-271", "assets/send/asset/ualpha",
            "assets/send/to/1-61/from/0-5/asset/uguild.0-5", "assets/sweep", "assets/history", "assets/history/1-271", "assets/history/1-271/p/3"]);
        refuses(&["assets/", "assets/send/to/1-61/from/0-5/asset/x/y/z/w", "assets/send/%41", "assets/a b", "assets/send/to/1-61?x=1", "assetsx",
            "assets/..", "assets/send/../x", "assets/send/asset/."]);
        assert_eq!(console_root("assets/send/to/1-61"), "assets");
        assert!(is_console_label("console-assets"));
        refuses(&["energy/allocations/4-1", "energy/allocations/new/6-1", "energy/allocations/new/4-1?go=1", "energy/allocations/new/from/5-1", "energy/stations/6-1", "energy/stations/4-1/delete",
            "energy/stations/new/on/4-1", "energy/stations/guild/4-1", "energy/power/route/4-1", "energy/outlook/6-1", "energy/outlook/lose/1-194/9-1", "energy/outlook/lose/1-194/5-9/x", "guild/access/right/admin", "guild/access/right", "guild/access/player/4-1", "guild/access/x"]);
        refuses(&["energy/power/infuse/2.5", "energy/power/infuse/-1", "energy/power/infuse/1234567890123456", "energy/power/defuse",
            "energy/power/defuse/4-2", "energy/power/move/3-2/0-61", "energy/power/move/3-2/1-61/extra", "energy/grid/3-17",
            "energy/grid/4-17/other", "energy/grid/allocate/0-17", "energy/grid/allocate/4-1?need=x&for=1-4384", "energy/grid/allocate/4-1?for=2-4384", "energy/grid/allocate/4-1?go=1", "energy/grid/guild/4-12", "energy/market/11-8", "energy/offers/4-8",
            "energy/offers/10-8/extra", "energy/vault/send"]);
    }

    #[test]
    fn guild_room_routes_scope_a_tab_to_one_guild() {
        for tab in ["command", "members", "token", "diplomacy", "inbox"] {
            accepts(&[&format!("guild/{tab}"), &format!("guild/{tab}/0-12")]);
            refuses(&[&format!("guild/{tab}/1-12"), &format!("guild/{tab}/0-12/unknown")]);
        }
        accepts(&["guild/command/rally", "guild/command/0-12/rally", "guild/command/rally/for/1-89", "guild/command/0-12/rally/%24raid%2Fa%3Ab",
            "guild/command/plan", "guild/command/plan/publish", "guild/command/0-12/plan/%24post", "guild/command/plan/%24post/reader/1-89",
            "guild/command/priority", "guild/command/found", "guild/members/station/4-37", "guild/members/0-12/station/4-37",
            "guild/members/raid-unread", "guild/members/0-12/player/1-89", "guild/members/admit", "guild/members/admit/1-89",
            "guild/members/ranks", "guild/members/0-12/rank", "guild/token/send", "guild/token/0-12/bank", "guild/diplomacy/0-12/targets"]);
        refuses(&["guild/command/rally/for/0-89", "guild/command/rally/raid", "guild/command/rally/%24", "guild/command/rally/%24bad%00",
            "guild/command/plan/%24post/reader/0-12", "guild/command/plan/%24post/extra", "guild/command/found/extra",
            "guild/members/station/1-37", "guild/members/player", "guild/members/player/4-89", "guild/members/rank/1-89",
            "guild/token/mint", "guild/diplomacy/targets", "guild/inbox/0-12/extra", "guild/command/0-12/0-13", "guild/inbox/0-12/code", "guild/inbox/code/0-12", "guild/members/invite/0-12"]);
        accepts(&["guild/inbox/code", "guild/members/invite", "guild/members/0-12/invite/1-89", "guild/command/settings/0-12/owner"]);
        // C (app round 5): the guild's hangar, drawn shut until the chain has one.
        accepts(&["guild/command/hangar", "guild/command/0-12/hangar"]);
        refuses(&["guild/command/hangar/1-89", "guild/members/hangar"]);
    }

    #[test]
    fn message_routes_name_an_account_a_room_and_a_message() {
        let room = "comms/0-1%231-8/!ops%3As";
        accepts(&["comms/inbox", "comms/inbox/new", "comms/inbox/rooms", "comms/people", "comms/search", "comms/identity",
            "comms/identity/connection", "comms/object/2-8812", "comms/dm/1-61", "comms/inbox/0-1", "comms/inbox/0-1/!ops%3As", room]);
        for tail in ["/manage", "/event/%24raid%2Fa", "/event/%24raid%2Fa/thread", "/thread/%24raid%2Fa"] {
            accepts(&[&format!("{room}{tail}"), &format!("comms/inbox/0-1%231-8/!ops%3As{tail}")]);
        }
        refuses(&["comms/object/7-1/extra", "comms/dm/1-61/extra", "comms/inbox/1-1/!ops%3As/manage", "comms/0-1%232-8/!ops%3As/manage",
            "comms/0-1/!ops%3As/manage/extra", "comms/0-1/!ops%3As/event/%24a/reply", "comms/0-1/!ops%3As/thread/raid",
            "comms/0-1/!ops%3As/thread/%24", "comms/0-1/!ops%3As/thread/%24a/extra", "comms/0-1/!ops%00/manage"]);
    }

    #[test]
    fn metrics_routes_are_fixed_views_and_one_player() {
        accepts(&["metrics", "metrics/funnel", "metrics/fix", "metrics/fix/ev-raided", "metrics/first", "metrics/first/training", "metrics/playing", "metrics/staying",
            "metrics/quiet", "metrics/quiet/1-61", "metrics/trends/week", "metrics/data"]);
        refuses(&["metrics/other", "metrics/first/other", "metrics/quiet/2-61", "metrics/funnel/x", "metrics/fix/A%20b", "metrics/trends/week/x"]);
    }

    #[test]
    fn intel_room_routes_are_fixed_views_and_exact_subjects() {
        accepts(&["lab/stats", "lab/stats/galaxy", "lab/stats/economy", "lab/stats/engine", "lab/stats/best", "lab/stats/charts",
            "lab/stats/charts/saved/Ore%20by%20day", "lab/stats/charts/providers/10-4", "lab/stats/charts/providers/10-4%2C10-9",
            "lab/stats/contest", "lab/telemetry", "lab/telemetry/join", "lab/telemetry/learn", "lab/telemetry/stay", "lab/telemetry/leaving",
            "lab/telemetry/data", "lab/telemetry/data/history", "lab/grass", "lab/grass/watches", "lab/history", "lab/history/me",
            "lab/history/armada", "lab/history/guild", "lab/history/acts", "lab/history/raid", "lab/history/raid/2-17", "lab/record",
            "lab/record/1-194", "lab/record/hulls", "lab/record/hulls/1-194", "lab/record/versus", "lab/record/versus/1-194",
            "lab/record/versus/1-194/1-88", "lab/lookup/2-17", "lab/lookup/object/2-17",
            "lab/dossier", "lab/dossier/1-194", "lab/dossier/0-1", "lab/dossier/2-17", "lab/dossier/4-7", "lab/dossier/5-812", "lab/dossier/9-88",
            "lab/dossier/3-2", "lab/dossier/6-4", "lab/dossier/10-3", "lab/dossier/11-9", "lab/dossier/1-194/awards", "lab/dossier/1-194/hulls",
            "lab/dossier/1-194/versus", "lab/dossier/1-88/versus/1-194", "lab/dossier/find/kestrel", "lab/dossier/find/outer%20harbour",
            "lab/dossier/2-17/move"]);
        refuses(&["lab/stats/other", "lab/stats/charts/saved", "lab/stats/charts/saved/%00", "lab/stats/charts/saved/a/b",
            "lab/stats/charts/providers/11-4", "lab/stats/charts/providers/10-4,10-9", "lab/stats/charts/providers/10-4%2C",
            "lab/stats/charts/providers/10-1%2C10-2%2C10-3%2C10-4%2C10-5%2C10-6%2C10-7%2C10-8%2C10-9", "lab/telemetry/other",
            "lab/telemetry/join/history", "lab/grass/other", "lab/history/raid/9-17", "lab/history/other", "lab/record/2-194",
            "lab/record/hulls/0-1", "lab/record/1-194/extra", "lab/dossier/7-1", "lab/dossier/1-194/other", "lab/dossier/2-17/awards",
            "lab/dossier/1-194/move", "lab/dossier/9-88/move", "lab/dossier/2-17/move/1-194", "lab/dossier/move",
            "lab/dossier/1-194/versus/2-17", "lab/dossier/1-194/awards/extra", "lab/dossier/find", "lab/dossier/find/%00", "lab/dossier/find/a/b",
            "lab/record/versus/1-194/0-1", "lab/lookup/7-1"]);
    }

    #[test]
    fn work_and_system_routes_are_fixed_words_and_safe_names() {
        accepts(&["cluster/queue", "cluster/queue/finished",
            "cluster/queue/task/5-17%3Abuild", "cluster/cluster", "cluster/cluster/grants", "cluster/cluster/links",
            "cluster/cluster/links/!crew%3As", "cluster/cluster/bounty", "cluster/cluster/bounty/!crew%3As", "cluster/cluster/share",
            "cluster/engine", "settings/status", "settings/status/signing", "settings/status/agents",
            "settings/settings", "settings/settings/routes", "settings/settings/engine", "settings/settings/prices",
            "settings/settings/windows", "settings/settings/automation", "settings/settings/strip", "settings/sound",
            "settings/sound/cue/raid.incoming", "settings/sound/cue/ui%3Aclick-2", "settings/accounts",
            "settings/health", "settings/signed", "settings/signed/failed", "settings/signed/harvest/4120", "settings/devices", "settings/devices/add",
            "settings/settings/alerts", "settings/settings/sound/cue/raid.incoming", "settings/settings/screen", "settings/settings/app",
            "settings/signals", "settings/signals/raid", "settings/signals/charts", "settings/signals/charts/saved/Ore%20by%20day",
            "settings/signals/charts/providers/10-4%2C10-9"]);
        refuses(&["settings/signed/nobody", "settings/signed/harvest/a1", "settings/signed/harvest/4120/x", "settings/devices/other",
            "settings/settings/sound/cue/Raid", "settings/signals/other", "settings/signals/charts/providers/11-4", "settings/signals/charts/saved"]);
        refuses(&["cluster/queue/task",
            "cluster/queue/task/%0A", "cluster/queue/task/a/b", "cluster/queue/other", "cluster/cluster/grants/extra",
            "cluster/cluster/links/%00", "cluster/engine/extra", "settings/status/other", "settings/status/updates", "settings/settings/other",
            "settings/sound/cue", "settings/sound/cue/Raid", "settings/sound/cue/a%2Fb", "settings/sound/cue/a/b", "settings/accounts/keys"]);
        assert!(console_route(&format!("settings/sound/cue/{}", "a".repeat(97))).is_err());
    }

    /// The menu-bar menu is built beside the strip, and every door the menu
    /// itself can hold is a route (mcp/tray.rs holds its own tables to this).
    #[test]
    fn the_menu_bar_builder_and_the_menu_bars_doors_are_console_routes() {
        accepts(&["settings/settings/menubar", "system/settings/menubar"]);
        refuses(&["settings/settings/menubar/extra", "settings/menubar", "settings/settings/menu-bar"]);
        accepts(&["command", "command/now", "armada", "war", "war/fights", "energy", "assets", "guild", "cluster", "lab", "sim", "settings", "comms", "map/2-223",
            "energy/power", "energy/vault", "armada/replicate", "cluster/cluster", "cluster/queue", "cluster/engine", "armada/orders",
            "armada/raids", "lab/history/armada", "settings/status"]);
    }

    #[test]
    fn sim_and_map_routes_open_exact_battles_and_places() {
        accepts(&["sim", "sim/challenges", "sim/record", "sim/challenges/finished", "sim/challenges/stale", "sim/challenges/new", "sim/challenges/new/1-61",
            "sim/challenges/new/Night%20Guard", "sim/challenges/battle/0-1%231-8/!ops%3As/%24battle%2Fa", "map", "map/sim",
            "map/2-8812", "map/9-17", "map/2-8812/log", "map/9-17/struct/5-9021"]);
        refuses(&["sim/records", "sim/record/1-61", "sim/challenges/new/%00", "sim/challenges/new/a/b", "sim/challenges/battle/0-1/!ops%3As",
            "sim/challenges/battle/1-1/!ops%3As/%24a", "sim/challenges/battle/0-1/!ops%3As/a", "sim/challenges/battle/0-1/!ops%3As/%24a/extra",
            "map/1-61", "map/5-9021", "map/2-", "map/2-8812/guards", "map/2-8812/struct/2-1", "map/2-8812/struct/5-1/extra", "map/sim/extra"]);
    }

    #[test]
    fn rail_aliases_open_the_room_they_name() {
        for (alias, room, tail) in [("work", "cluster", "/queue/finished"), ("intel", "lab", "/record/1-194"),
            ("system", "settings", "/status/signing"), ("messages", "comms", "/dm/1-61")] {
            accepts(&[alias, &format!("{alias}{tail}")]);
            assert_eq!(console_root(&format!("{alias}{tail}")), room);
            assert_eq!(console_root(&format!("{room}{tail}")), room);
            refuses(&[&format!("{alias}/no-such-screen/x/y/z"), &format!("{alias}x")]);
        }
        // Older routes still open under an alias; a root that is not a room stays refused.
        accepts(&["intel/lookup/object/2-17", "system/layouts", "spectator/planet/2-17"]);
        refuses(&["work/", "raids", "work/../armada"]);
        assert_eq!(console_root("spectator/planet/2-17"), "spectator");
        assert!(CONSOLE_ALIASES.iter().all(|(alias, room)| !CONSOLE_WORKSPACES.contains(alias) && CONSOLE_WORKSPACES.contains(room)));
    }

    #[test]
    fn the_console_opens_at_the_design_size_or_what_the_display_allows() {
        assert_eq!(console_default_size(None), (1680.0, 1050.0));
        assert_eq!(console_default_size(Some((2560.0, 1415.0))), (1680.0, 1050.0));
        // A 1440×900 laptop (menu bar and Dock taken): fitted, title bar kept on screen.
        assert_eq!(console_default_size(Some((1440.0, 815.5))), (1440.0, 783.0));
        assert_eq!(console_default_size(Some((1680.0, 1050.0))), (1680.0, 1018.0));
        assert_eq!(console_default_size(Some((640.0, 480.0))), CONSOLE_MIN_SIZE);
        for bad in [(0.0, 900.0), (f64::NAN, 900.0), (1440.0, f64::INFINITY), (-1.0, -1.0)] {
            assert_eq!(console_default_size(Some(bad)), CONSOLE_DEFAULT_SIZE);
        }
    }

    #[test]
    fn agreement_extension_requires_one_agreement_id() {
        assert!(console_route("energy/market/extend/11-84").is_ok());
        for route in ["energy/market/extend/10-84", "energy/market/extend/11-", "energy/market/extend/11-84/sign"] {
            assert!(console_route(route).is_err());
        }
    }
    #[test]
    fn guild_distribution_accepts_only_guild_ids() {
        for route in ["energy/guild", "energy/guild/0-12", "energy/distribution/4-7/guild/0-12"] { assert!(console_route(route).is_ok()); }
        for route in ["energy/guild/4-12", "energy/guild/0-", "energy/guild/0-12/extra", "energy/distribution/4-7/guild/1-12", "energy/distribution/4-7/guild/0-12/extra"] { assert!(console_route(route).is_err()); }
    }
    #[test]
    fn station_power_requires_one_substation_id() {
        assert_eq!(console_route("energy/station/4-17"), Ok("energy/station/4-17"));
        for route in ["energy/station/1-17", "energy/station/4-", "energy/station/4-17/extra"] {
            assert!(console_route(route).is_err());
        }
    }
    #[test]
    fn saved_armada_roster_requires_an_operator_role_and_metric() {
        assert!(console_route("armada/roster/1-27/raider/stale").is_ok());
        for route in ["armada/roster/2-27/raider/charge","armada/roster/1-27/primary/alpha","armada/roster/1-27/raider/unknown"] {
            assert!(console_route(route).is_err());
        }
    }
    #[test]
    fn planet_guard_routes_require_an_exact_planet() {
        assert!(console_route("spectator/planet/2-17/guards").is_ok());
        for bad in ["spectator/fleet/9-17/guards", "spectator/planet/5-17/guards", "spectator/planet/2-17/guards/x"] {
            assert!(console_route(bad).is_err());
        }
    }

    /// Decks is gone: no route into it is a Console route, no window is a
    /// Console window, and each is recognised so it can open the default room.
    #[test]
    fn decks_routes_and_windows_are_retired_and_recognised() {
        refuses(&["decks", "decks/library", "decks/night-watch", "decks/night-watch/share", "decks/saved/night-watch",
            "decks/saved/night-watch/section/power_3", "decks/saved/night-watch/tab/shift"]);
        for route in ["decks", "decks/library", "decks/saved/night-watch/tab/shift"] { assert!(retired_route(route), "{route}"); }
        for route in ["armada", "lab/stats", "decksx", "settings/decks"] { assert!(!retired_route(route), "{route}"); }
        assert!(retired_label("console-decks") && !is_console_label("console-decks"));
        assert!(!retired_label("console") && !retired_label("console-lab") && !retired_label("decks"));
        assert!(!CONSOLE_WORKSPACES.contains(&"decks") && console_route(DEFAULT_ROOM).is_ok());
        assert!(retired_note_was_open(&json!({"open": true}), "open"), "a remembered Decks window is carried over");
    }

    #[test]
    fn growth_view_routes_restore_only_valid_readings() {
        assert!(console_route("lab/growth/view/all/tutorial/players/30/0/incomplete/skipped").is_ok());
        let matched = "lab/growth/view/all/tutorial/players/30/0/rate/finished/history/30/shared/new/retention/";
        assert!(console_route(&format!("{matched}2026-11-16/2")).is_ok());
        assert!(console_route(&format!("{matched}2026-11-16/2/cohort/2026-11-09")).is_ok());
        assert!(console_route("lab/growth/view/all/combined/players/7/0/source/all/cohort/2026-11-16").is_ok());
        for route in ["lab/growth/view/all/combined/players/7/2/source/all/cohort/2026-11-10",
                      "lab/growth/view/all/combined/players/7/1/source/all/cohort/2026-11-09"] {
            assert!(console_route(route).is_err());
        }
        for suffix in ["2026-11-17/2", "2026-02-30/2", "2026-11-16/9", "2026-11-16/0"] {
            assert!(console_route(&format!("{matched}{suffix}")).is_err());
        }
        assert!(console_route("lab/growth/view/all/combined/players/7/0/source/all/history/60/shared/new,dau").is_ok());
        assert!(console_route("lab/growth/view/0-1/combined/players/7/0/source/all/history/60/shared/new,dau").is_err());
        assert!(console_route("lab/growth/view/all/combined/players/7/0/source/all/history/60/shared/new,new").is_err());
        assert!(console_route("lab/growth/view/0-17/tutorial/players/30/2/gap/skipped").is_ok());
        assert!(console_route("lab/growth/view/all/tutorial/players/7/0/source/none/history/60/shared/dau").is_err());
        let prefix = "lab/growth/view/0-17/interface/everyone/30/8/gap/";
        for name in ["desktop", "Guild%20A", "%C3%89quipe"] {
            assert!(console_route(&format!("{prefix}{name}")).is_ok());
        }
        for name in ["", "%00", "%FF", "%", "../wrong", "%20", "%61"] {
            assert!(console_route(&format!("{prefix}{name}")).is_err());
        }
        assert!(console_route("lab/growth/view/all/combined/players/4/2/source/all").is_err());
    }

    #[test]
    fn request_trace_routes_require_a_player_and_one_request() {
        for route in ["lab/lookup/request/1-42/abc-123", "lab/lookup/request/1-42/tx%2Fjob%3A42"] {
            assert_eq!(console_route(route), Ok(route));
        }
        for route in ["lab/lookup/request/4-42/job", "lab/lookup/request/1-42/", "lab/lookup/request/1-42/tx/job", "lab/lookup/request/1-42/%0A"] {
            assert!(console_route(route).is_err());
        }
    }

    #[test]
    fn closing_the_palette_never_raises_the_game_over_a_window_a_pick_opened() {
        // Escape: the palette held the keyboard, so the game gets it back.
        assert!(give_focus_back(true));
        // A pick opened a window, which took focus first: leave it in front.
        assert!(!give_focus_back(false));
    }

    #[test]
    fn the_menu_window_is_one_size_on_one_display_and_stays_inside_it() {
        assert_eq!(overlay_size((1680.0, 1050.0)), (760.0, 840.0));
        assert_eq!(overlay_size((1000.0, 700.0)), (380.0, 420.0));
        // A tall narrow display: doubled, and no wider than it.
        assert_eq!(overlay_size((700.0, 1100.0)), (668.0, 840.0));
        // A 1440×900 laptop (menu bar and Dock taken): the same size whatever the game window is.
        assert_eq!(overlay_size((1440.0, 815.0)), (760.0, 751.0));
        let area = (0.0, 25.0, 1440.0, 815.0);
        // Centred on the game, near its top…
        assert_eq!(overlay_place((760.0, 751.0), (0.0, 25.0, 1440.0, 815.0), area), (340.0, 89.0));
        // …and a small game window in a corner does not push it off the display.
        assert_eq!(overlay_place((760.0, 751.0), (1000.0, 500.0, 400.0, 300.0), area), (680.0, 89.0));
        assert_eq!(overlay_place((760.0, 751.0), (-200.0, 25.0, 400.0, 300.0), area), (0.0, 25.0));
        assert_eq!(overlay_size((300.0, 200.0)), (320.0, 240.0));
        assert_eq!(OVERLAY_PAGE, "console/menu.html");
    }

    /// Every route the menu can pick (console/menu.js: rooms and their tabs,
    /// Messages, maps, the verbs of each object kind, where a need is fixed).
    #[test]
    fn every_menu_pick_is_a_console_route() {
        accepts(&["command", "command/now", "command/away", "war", "war/targets", "war/fights", "war/targets/2-223", "war/targets/2-223/1-61", "war/fights/2-223", "war/fights/9-88",
            "armada", "armada/field", "armada/orders", "armada/orders/guards", "armada/settings", "armada/roster", "armada/targets", "armada/replicate", "armada/behaviours", "armada/behaviours/more", "armada/raids",
            "energy", "energy/network", "energy/capacity", "energy/stations", "energy/market", "energy/market/rented", "energy/market/yours", "energy/market/new",
            "energy/stations/build", "energy/capacity/infuse", "energy/capacity/give", "energy/capacity/give/4-1?for=1-61", "energy/capacity/give/4-1?need=10300&for=1-61", "energy/market/@10-3", "energy/market/@11-9", "energy/network/@3-2/move", "guild/members/@1-61/guild",
            "energy/power", "energy/outlook", "energy/allocations", "energy/grid", "energy/offers", "energy/vault",
            "guild", "guild/command", "guild/members", "guild/access", "guild/token", "guild/token/send", "guild/diplomacy", "guild/inbox",
            "cluster", "cluster/proofs", "cluster/gpu", "cluster/running", "cluster/running/proof/5-31", "cluster/cluster", "cluster/queue", "cluster/engine",
            "metrics", "metrics/funnel", "metrics/fix", "metrics/first", "metrics/playing", "metrics/staying", "metrics/quiet", "metrics/trends", "metrics/data",
            "lab", "lab/stats", "lab/telemetry", "lab/grass", "lab/history", "lab/dossier", "lab/record", "lab/record/hulls", "lab/record/versus",
            "sim", "sim/challenges", "sim/record",
            "settings", "settings/health", "settings/signed", "settings/devices", "settings/settings", "settings/signals",
            "settings/signals/charts", "settings/settings/sound", "settings/settings/alerts", "settings/settings/screen", "settings/settings/agents",
            "comms", "comms/inbox", "comms/people", "comms/search", "comms/identity", "comms/inbox/new",
            "map/2-223", "map/9-88",
            "lab/dossier/0-12", "lab/dossier/1-61", "lab/dossier/2-223", "lab/dossier/3-2", "lab/dossier/4-17",
            "lab/dossier/5-812", "lab/dossier/6-4", "lab/dossier/9-88", "lab/dossier/10-3", "lab/dossier/11-9",
            "lab/dossier/1-61/awards", "lab/dossier/1-61/hulls", "lab/dossier/1-61/versus", "lab/dossier/1-61/versus/1-194", "armada/raid/2-223", "lab/dossier/2-223/move",
            "lab/lookup/object/0-12", "lab/lookup/object/1-61", "lab/lookup/object/2-223", "lab/lookup/object/3-2", "lab/lookup/object/4-17",
            "lab/lookup/object/5-812", "lab/lookup/object/6-4", "lab/lookup/object/9-88", "lab/lookup/object/10-3", "lab/lookup/object/11-9",
            "guild/members/0-12", "guild/diplomacy/0-12", "comms/dm/1-61", "lab/record/1-61", "lab/record/hulls/1-61", "lab/record/versus/1-61",
            "comms/object/2-223", "comms/object/9-88",
            "lab/history/raid/2-223", "energy/grid/4-17", "energy/stations/4-17", "energy/market/10-3", "energy/offers/11-9",
            "armada/orders/defend", "settings/status/agents", "armada/orders/standdown", "armada/orders/targets", "armada/orders/harvest",
            "assets", "assets/holdings", "assets/ore", "assets/send", "assets/sweep", "assets/history", "assets/send/to/1-61", "lab/history/hour", "settings/settings/text",
            "you", "you/balances", "you/balances/sweep", "you/send", "you/send/to/1-3021", "you/history",
            "guild/rivalry", "guild/rights", "guild/bank", "guild/bank/buy", "guild/bank/send", "guild/depot", "guild/depot/0-12", "guild/run", "guild/join", "guild/join/0-12"]);
        accepts(&["settings/settings/text/xlarge", "settings/settings/text/small"]);
        refuses(&["settings/settings/text/huge", "settings/settings/text/large/x"]);
    }

    /// The screens the fix round added (console/room-*.js), by the shape each room links to.
    #[test]
    fn the_added_console_screens_are_routes() {
        accepts(&["armada/roster/retune", "armada/roster/retune/1-9002", "armada/behaviours/lean_factory", "armada/behaviours/lean_factory/copy",
            "armada/raids/planet/2-223", "armada/raids/fleet/9-88",
            "assets/send/to/0-12", "assets/send/from/1-9002", "assets/send/from/0-12/asset/uguild.0-12", "assets/send/asset/ualpha",
            "assets/history/1-9002", "assets/history/p/3", "assets/history/1-9002/p/2",
            "guild/command/settings", "guild/command/settings/joining", "guild/command/0-12/settings", "guild/command/0-12/settings/money",
            "guild/command/settings/0-12", "guild/command/settings/0-12/grants", "guild/command/founders", "guild/command/founders/1-4002",
            "guild/command/0-12/founders/1-4002", "guild/token/buy", "guild/token/0-12/buy", "guild/token/bank", "guild/token/send", "guild/command/hangar",
            "sim/record", "sim/challenges/stale", "sim/challenges/finished",
            "comms/about/4-1", "comms/about/10-88/1-61", "comms/people/1-61", "comms/search/dockside", "comms/search/north%20ring",
            "lab/history/hour", "lab/history/acts", "lab/history/me", "lab/telemetry/leaving", "lab/telemetry/data/history",
            "settings/settings/text/medium", "settings/settings/text/large",
            "energy/offers/10-3", "energy/offers/11-9", "energy/offers/new", "energy/grid/4-1/cap", "energy/grid/allocate/4-1", "energy/grid/guild/0-12",
            "map/2-223/log", "map/9-88/struct/5-812", "map/sim"]);
        refuses(&["armada/roster/retune/2-9002", "armada/behaviours/lean_factory/edit", "armada/behaviours/a%20b/copy",
            "guild/command/settings/everything", "guild/command/settings/0-12/everything", "guild/command/0-12/settings/0-13",
            "guild/command/founders/0-12", "guild/token/sell", "comms/people/1-61/x", "comms/search/%00",
            "assets/send/to/..", "sim/record/1-61", "sim/challenges/old"]);
    }

    #[test]
    fn simulator_lineups_open_exact_raid_reviews() {
        for wait in ["0", "10", "20", "40"] { assert!(console_route(&format!("armada/raid/2-4/1-271/{wait}")).is_ok()); }
        for route in ["armada/raid/1-4/1-271/0", "armada/raid/2-4/0-1/0", "armada/raid/2-4/1-271/5", "armada/raid/2-4/1-271/0/extra"] { assert!(console_route(route).is_err()); }
    }

    #[test]
    fn the_three_readings_open_their_console_screens() {
        for (kind, expected) in [("power", "energy/network"), (" Replicate ", "armada/replicate"), ("cluster", "cluster/cluster")] {
            assert_eq!(appliance_console_route(kind).unwrap(), expected);
            assert!(console_route(expected).is_ok());
        }
        assert!(appliance_console_route("unknown").is_err());
        // Older doors still land.
        for route in ["armada/replication", "armada/replication/create", "armada/sweep", "armada/replication/queue", "energy", "cluster"] {
            assert!(console_route(route).is_ok(), "{route}");
        }
        assert!(console_route("armada/replication/queue/10").is_err());
    }

    #[test]
    fn an_important_line_opens_the_console_only_with_consent_and_not_too_often() {
        assert!(auto_open_due(false, true, 1_000_000.0, 0.0));
        assert!(!auto_open_due(false, false, 1_000_000.0, 0.0), "never without board_auto_open");
        assert!(!auto_open_due(true, true, 1_000_000.0, 0.0), "already open");
        assert!(!auto_open_due(false, true, 1_000_000.0, 500_000.0), "within ten minutes of the last");
        assert!(auto_open_due(false, true, 1_200_000.0, 500_000.0));
    }

    #[test]
    fn a_retired_window_open_at_last_quit_is_carried_over_once() {
        assert!(retired_note_was_open(&json!({"open": true}), "open"));
        assert!(retired_note_was_open(&json!({"open": false, "cards": ["main/fuel-1"]}), "open"));
        assert!(retired_note_was_open(&json!({"open": false, "decks": ["ops"]}), "open"));
        assert!(!retired_note_was_open(&json!({"open": false, "workspaces": [], "cards": []}), "open"));
        assert!(!retired_note_was_open(&json!({}), "open"));
    }

    #[test]
    fn comms_popout_preserves_room_and_message() {
        let warning = "comms/0-1%231-8/!ops%3As/event/%24raid%2Fa/warning/%401-8%3As";
        assert!(raid_warning_route(warning));
        assert!(raid_warning_route(&warning.replace("/warning/", "/thread-warning/")));
        assert_eq!(console_route(warning).unwrap(), warning);
        for bad in [warning.replace("!ops", "ops"), warning.replace("%24raid", "raid"),
            warning.replace("%401-8", "1-8"), warning.replace("%3As", "%00"), warning.replace("/warning/", "/power/")] {
            assert!(!raid_warning_route(&bad));
        }
        for path in ["comms/0-1", "comms/0-1/!ops%3As", "comms/0-1%231-8/!ops%3As/event/%24raid%2Fa%3Ab", "comms/0-1%231-8/!ops%3As/event/%24r/power/4-7/%401-8%3As"] {
            assert_eq!(console_route(path), Ok(path));
        }
        for path in ["comms//!ops", "comms/0-1/", "comms/0-1/!ops/event/%24", "comms/0-1/!ops/event/%24bad%00", "comms/0-1/!ops/event/%24a/b", "comms/0-1/!ops/event/%24r/power/1-7/%40a%3As", "comms/0-1/!ops/event/%24r/power/4-7/", "comms/0-1/!ops/event/%24r/power/4-7/%40relay", "comms/0-1/!ops/event/%24r/power/4-7/%40%3As"] {
            assert!(console_route(path).is_err());
        }
    }

    #[test]
    fn member_plan_windows_reopen_the_exact_guild_event() {
        assert!(console_route("guild/0-12/defence/plan/%24post%2Fa/reader/1-89").is_ok());
        assert!(console_route("guild/0-12/defence/plan/%24post/reader/0-12").is_err());
        assert!(console_route("guild/0-12/defence/plan/%24plan%2Fa%3Ab%2B9").is_ok());
        for route in ["guild/0-12/defence/plan/%24", "guild/0-12/defence/plan/%24bad%00", "guild/0-12/defence/plan/%24plan/extra"] {
            assert!(console_route(route).is_err());
        }
    }

    #[test]
    fn guild_dossiers_launch_the_exact_replacement_workspace() {
        assert_eq!(dossier_route("guild", " 0-12 ").unwrap(), "guild/0-12");
        assert!(dossier_route("guild", "1-12").is_err());
        assert!(dossier_route("guild", "settings").is_err());
        assert!(dossier_route("guild", "0-12/defence").is_err());
        assert!(console_route("guild/0-12/defence/rally/%24raid%2Fa%3Ab%2B9").is_ok());
        assert!(console_route("guild/0-12/members/station/4-37").is_ok());
        assert!(console_route("guild/0-12/members/raid-unread").is_ok());
        assert!(console_route("guild/0-12/members/raid-unread/extra").is_err());
        for route in ["guild/0-12/members/station/1-37", "guild/0-12/members/station/4-", "guild/0-12/members/station/4-37/extra"] {
            assert!(console_route(route).is_err());
        }
        for route in ["guild/0-12/defence/rally/%24", "guild/0-12/defence/rally/%24bad%00", "guild/0-12/defence/rally/%24raid/extra"] {
            assert!(console_route(route).is_err());
        }
        for view in ["diplomacy", "targets", "conversations"] { assert!(console_route(&format!("guild/0-12/{view}")).is_ok()); assert!(console_route(&format!("guild/{view}")).is_ok()); }
    }

    /// Every kind a Dossier window could be opened on has a Console screen.
    #[test]
    fn every_dossier_kind_opens_a_console_screen() {
        for (kind, id, route) in [
            ("player", "1-61", "lab/dossier/1-61"), ("replicant", "1-271", "lab/dossier/1-271"), ("planet", " 2-4410 ", "lab/dossier/2-4410"),
            ("fleet", "9-61", "lab/dossier/9-61"), ("struct", "5-9021", "lab/dossier/5-9021"), ("substation", "4-17", "lab/dossier/4-17"),
            ("reactor", "3-2", "lab/dossier/3-2"), ("provider", "10-3", "lab/dossier/10-3"), ("agreement", "11-9", "lab/dossier/11-9"),
            ("raid", "2-4410", "war/fights/2-4410"), ("guild", "0-12", "guild/0-12"), ("order", "raid", "armada/orders/raid"),
            ("behaviour", "bh-night_raider", "armada/behaviour/night_raider"),
        ] {
            assert_eq!(dossier_route(kind, id).as_deref(), Ok(route), "{kind}");
        }
        assert_eq!(KINDS.len(), 13);
        // The id must be of the kind named, and nothing but an id.
        for (kind, id) in [("planet", "1-61"), ("player", "2-4410"), ("struct", "5-9021/../x"), ("planet", ""), ("raid", "raid:2-4410"), ("raid", "9-61"), ("wallet", "1-1")] {
            assert!(dossier_route(kind, id).is_err(), "{kind} {id}");
        }
    }

    #[test]
    fn behaviour_popouts_preserve_profile_identity() {
        for id in ["Night-Guard_2", "bh-Night-Guard_2"] {
            assert_eq!(dossier_route("behaviour", id).as_deref(), Ok("armada/behaviour/Night-Guard_2"));
        }
        assert!(dossier_route("behaviour", "bh-").is_err());
        assert!(dossier_route("behaviour", "bh-worker/missing").is_err());
        assert!(console_route(&format!("armada/behaviour/{}", "a".repeat(65))).is_err());
    }

    #[test]
    fn order_dossiers_launch_exact_replacement_controls() {
        for order in super::super::order_book::ORDERS {
            let route = format!("armada/orders/{}", order.id);
            assert_eq!(console_route(&route).unwrap(), route);
            for suffix in ["", "/issues", "/subject/5-17", "/subject/1-27/issues"] {
                let trace = format!("lab/operations/order/{}{suffix}", order.id);
                assert_eq!(console_route(&trace).unwrap(), trace);
            }
            assert_eq!(dossier_route("order", order.id), Ok(route));
        }
        for (alias, id) in [("auto_raid", "raid"), ("crew_work", "cluster_work"), ("crew_submit", "cluster_sign"), ("keep_powered", "infuse")] {
            assert_eq!(dossier_route("order", alias), Ok(format!("armada/orders/{id}")));
        }
        assert!(dossier_route("order", "missing").is_err());
        assert!(console_route("armada/orders/raid/extra").is_err());
        assert!(console_route("armada/orders/missing").is_err());
        assert!(console_route("lab/operations/order/missing").is_err());
        for id in ["7-1", "1-", "1-1234567890", "1-1/extra", "1-1/issues/issues"] {
            assert!(console_route(&format!("lab/operations/order/raid/subject/{id}")).is_err());
        }
        assert!(console_route("lab/operations/order/raid/issues/extra").is_err());
        assert!(console_route("lab/operations/subject/5-922709").is_ok());
        assert!(console_route("lab/operations/subject/5-9/extra").is_err());
        assert!(console_route("lab/operations/player/1-23").is_ok());
        assert!(console_route("lab/operations/player/1-23/extra").is_err());
    }
}
