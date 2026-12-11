//! Command's own windows: the ⌘K overlay over the game (`palette`) and the
//! popped-out Dossier (`dossier-<kind>-<id>`).
//!
//! Both are TRUSTED labels (`board_pages::is_untrusted_label` names neither):
//! ⌘K over the game must sign (CODEMAP R1), and a Dossier popped from Comms
//! must too (R2). Each escapes every player-supplied string it draws — the
//! palette is board-terminal.js's grammar, the Dossier is dossier.js, and
//! both already escape. Both are in the board family
//! (`web_board::is_board_window`), so they hear `feed-line` and
//! `needs-you-changed` and may call `mcp_struct_act`.
//!
//! **The overlay.** One window, built on the first open and then shown and
//! hidden, so every press after the first is instant (the iframe it replaces
//! was warmed for the same reason). It floats over the main window, has no
//! chrome and a transparent ground: the page draws the palette and nothing
//! else. It hides when it loses focus (a pick that opens a window, a click on
//! the game) and on Escape. A small init script carries the window's half of
//! that: Escape, and the palette hiding itself, call
//! `mcp_palette_overlay({open:false})`; showing it re-opens the palette.

use serde_json::{json, Value};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub const CONSOLE_LABEL: &str = "console";
pub const CONSOLE_WORKSPACES: &[&str] = &["armada","energy","guild","comms","lab","decks","cluster","spectator","settings"];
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
    open_console_at(app,CONSOLE_LABEL,route)
}

#[tauri::command(async)]
pub fn open_console_workspace(app: tauri::AppHandle, route: String) -> Result<(), String> {
    console_route(&route)?;
    let root=route.split('/').next().ok_or("Workspace required")?;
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
    let builder = WebviewWindowBuilder::new(&app, label, WebviewUrl::App(url.into()))
        .title("Structs — Console")
        .inner_size(1440.0, 1000.0)
        .min_inner_size(720.0, 600.0)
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

pub(crate) fn console_route(route: &str) -> Result<&str, String> {
    if raid_warning_route(route) { return Ok(route); }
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
    if let Some(key) = route.strip_prefix("decks/saved/") {
        use crate::mcp::terminal::sane_card_id;
        let mut parts = key.split('/');
        if parts.next().and_then(sane_card_id).is_some() {
            match (parts.next(), parts.next(), parts.next()) {
                (None, None, None) => return Ok(route),
                (Some("section" | "tab"), Some(id), None) if sane_card_id(id).is_some() => return Ok(route),
                _ => {}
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
        | "lab/charts" | "lab/lookup" | "lab/network" | "lab/network/history" | "lab/sound" | "lab/trace" | "decks" | "cluster"
        | "spectator" | "spectator/raids/incoming" | "spectator/raids/outgoing" | "settings" | "settings/interface" | "settings/layouts" | "settings/engine" | "settings/prices" | "settings/desktop-alerts" | "settings/automation" | "settings/access" => Ok(route),
        _ => Err("Unknown Console destination".into()),
    }
}

pub const PALETTE_LABEL: &str = "palette";
pub const DOSSIER_PREFIX: &str = "dossier-";

/// The 13 Dossier kinds (DESIGN §5a), as `Command.KINDS` lists them.
pub const KINDS: [&str; 13] = [
    "player", "replicant", "guild", "planet", "fleet", "struct", "substation", "reactor", "provider", "agreement", "raid",
    "order", "behaviour",
];

pub fn is_dossier_label(label: &str) -> bool {
    label.starts_with(DOSSIER_PREFIX)
}

/// `dossier-<kind>-<id>`. Tauri labels take `[A-Za-z0-9-/:_]`; an id outside
/// `[A-Za-z0-9_-]` (or an unknown kind) is refused rather than mangled, so a
/// label always names exactly one object.
pub fn dossier_label(kind: &str, id: &str) -> Result<String, String> {
    if !KINDS.contains(&kind) {
        return Err(format!("'{kind}' is not a Dossier kind"));
    }
    let id = id.trim();
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(format!("'{id}' is not an object id"));
    }
    Ok(format!("{DOSSIER_PREFIX}{kind}-{id}"))
}

/// The window bar = its accessible name: `Dossier · Planet 2-4410`.
pub fn dossier_title(kind: &str, name: &str) -> String {
    let mut c = kind.chars();
    let k = c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default();
    format!("Dossier · {k} {name}")
}

/// What a Dossier names its object by: a player's name, else the id.
fn dossier_name(kind: &str, id: &str, given: Option<String>) -> String {
    if let Some(n) = given.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()) {
        // A window title is native text, but keep it one short line.
        return n.chars().filter(|c| !c.is_control()).take(48).collect();
    }
    match kind {
        "player" | "replicant" => {
            let n = crate::mcp::feed::name_of(id);
            if n == id { id.to_string() } else { format!("{n} · {id}") }
        }
        _ => id.to_string(),
    }
}

/// Route supported dossier launches to their replacement workspace.
fn console_dossier_route(kind: &str, id: &str) -> Result<Option<String>, String> {
    if kind == "behaviour" {
        let identity = id.trim();
        let profile = identity.strip_prefix("bh-").unwrap_or(identity);
        let route = format!("armada/behaviour/{profile}");
        console_route(&route)?;
        return Ok(Some(route));
    }
    if kind == "order" {
        let key = id.trim().to_ascii_lowercase();
        let key = key.strip_prefix("auto_").unwrap_or(&key);
        let key = match key { "crew_work" => "cluster_work", "crew_submit" => "cluster_sign", other => other };
        let order = super::order_book::by_name(key).ok_or("Unknown Order")?;
        return Ok(Some(format!("armada/orders/{}", order.id)));
    }
    if kind != "guild" { return Ok(None); }
    let route = format!("guild/{}", id.trim());
    // Require a guild identity, not an unscoped Guild control destination.
    let number = id.trim().strip_prefix("0-").ok_or("Guild ID required")?;
    if number.is_empty() || number.len() > 9 || !number.bytes().all(|b| b.is_ascii_digit()) { return Err("Invalid guild ID".into()); }
    console_route(&route)?;
    Ok(Some(route))
}

/// `mcp_dossier_window({kind, id, name?})` → `{label, opened}`: open the
/// Dossier window for one object, or raise the one already open.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_dossier_window(app: tauri::AppHandle, kind: String, id: String, name: Option<String>) -> Result<Value, String> {
    let kind = kind.trim().to_ascii_lowercase();
    let label = dossier_label(&kind, &id)?;
    if let Some(route) = console_dossier_route(&kind, &id)? {
        let label = if kind == "guild" { "console-guild" } else { "console-armada" };
        let opened = app.get_webview_window(label).is_none();
        open_console_workspace(app, route)?;
        return Ok(json!({"label":label,"opened":opened}));
    }
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(json!({ "label": label, "opened": false }));
    }
    let title = dossier_title(&kind, &dossier_name(&kind, id.trim(), name));
    let url = format!("command.html?view=dossier&kind={kind}&id={}", id.trim());
    let w = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(url.into()))
        .title(&title)
        .inner_size(460.0, 720.0)
        .min_inner_size(360.0, 420.0)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = w.set_focus();
    Ok(json!({ "label": label, "opened": true }))
}

// ── P4-P · appliance windows (DESIGN §6: 460 px, from the HUD chips) ─────────

pub const APPLIANCE_PREFIX: &str = "appliance-";
/// The three appliances (Power, Replicate, Cluster).
pub const APPLIANCES: [&str; 3] = ["power", "replicate", "cluster"];

pub fn is_appliance_label(label: &str) -> bool {
    label.strip_prefix(APPLIANCE_PREFIX).is_some_and(|k| APPLIANCES.contains(&k))
}

/// `appliance-<kind>`; an unknown kind is refused.
pub fn appliance_label(kind: &str) -> Result<String, String> {
    let kind = kind.trim().to_ascii_lowercase();
    if !APPLIANCES.contains(&kind.as_str()) {
        return Err(format!("'{kind}' is not an appliance"));
    }
    Ok(format!("{APPLIANCE_PREFIX}{kind}"))
}

/// Compatibility entry point for HUD and companion shortcuts. New launches
/// use the unified Console; existing legacy windows are left alone.
pub fn appliance_console_route(kind: &str) -> Result<&'static str, String> {
    match kind.trim().to_ascii_lowercase().as_str() {
        "power" => Ok("energy"),
        "replicate" => Ok("armada/replication"),
        "cluster" => Ok("cluster"),
        _ => Err(format!("'{kind}' is not an appliance")),
    }
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_appliance_window(app: tauri::AppHandle, kind: String) -> Result<Value, String> {
    let route = appliance_console_route(&kind)?;
    let root = route.split('/').next().ok_or("Workspace required")?;
    let label = format!("console-{root}");
    let opened = app.get_webview_window(&label).is_none();
    open_console_workspace(app, route.to_string())?;
    Ok(json!({ "label": label, "opened": opened }))
}

/// The overlay window's half of open/close: Escape (keyup — WKWebView drops
/// the keydown in a focused input) and the palette hiding itself both close
/// the window, so an invisible overlay never keeps the pointer.
const OVERLAY_SCRIPT: &str = r#"
(function () {
  if (window.__structsOverlay) return;
  window.__structsOverlay = true;
  function close() {
    try { window.__TAURI__.core.invoke('mcp_palette_overlay', { open: false }); } catch (e) {}
  }
  window.addEventListener('keyup', function (e) {
    if (e.key !== 'Escape') return;
    // An Esc an open Ticket took (ticket.js) closes the Ticket, not the window.
    var T = window.Ticket;
    if (T && T.escAt && Date.now() - T.escAt < 1000) return;
    close();
  }, true);
  function watch() {
    var p = document.getElementById('tm-palette');
    if (!p) return false;
    new MutationObserver(function () { if (p.hidden) close(); })
      .observe(p, { attributes: true, attributeFilter: ['hidden'] });
    return true;
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (watch()) return;
    var tries = 0;
    var t = setInterval(function () { if (watch() || ++tries > 50) clearInterval(t); }, 100);
  });
})();
"#;

/// Re-open the palette in an overlay that is being shown again. The page
/// publishes it as `Board.Terminal`; there is no `window.Terminal`, and a
/// check for one made every ⌘K after the palette closed show an empty window
/// (palette.test.mjs runs this string against the real page).
const SHOW_SCRIPT: &str = "try { var T = window.Board && window.Board.Terminal; if (T && T.openPalette) T.openPalette(); } catch (e) {}";

/// Where the overlay sits: centred on the main window, a fifth of the way
/// down — the place ⌘K's frame used to draw.
fn overlay_frame(app: &tauri::AppHandle) -> (f64, f64, Option<(f64, f64)>) {
    const W: f64 = 680.0;
    const H: f64 = 520.0;
    let Some(main) = app.get_webview_window("main") else { return (W, H, None) };
    let (Ok(scale), Ok(pos), Ok(size)) = (main.scale_factor(), main.outer_position(), main.outer_size()) else {
        return (W, H, None);
    };
    let p = pos.to_logical::<f64>(scale);
    let s = size.to_logical::<f64>(scale);
    let w = W.min(s.width - 32.0).max(360.0);
    let h = H.min(s.height - 64.0).max(240.0);
    (w, h, Some((p.x + (s.width - w) / 2.0, p.y + (s.height * 0.18).min(s.height - h))))
}

/// Does closing the overlay hand the keyboard back to the game? Only when
/// the overlay still held it (Escape, or a pick that opened nothing). A pick
/// that opened a window has already moved focus there, and the palette's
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
    let mut b = WebviewWindowBuilder::new(&app, PALETTE_LABEL, WebviewUrl::App("board.html?view=palette".into()))
        .title("Command palette")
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
#[tauri::command]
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
#[tauri::command]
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

    #[test]
    fn saved_deck_focus_routes_require_one_deck_and_one_known_selector() {
        for route in ["decks/saved/night-watch", "decks/saved/night-watch/section/power_3", "decks/saved/night-watch/tab/shift"] {
            assert_eq!(console_route(route), Ok(route));
        }
        for route in ["decks/saved/night-watch/section/", "decks/saved/night-watch/section/%2F", "decks/saved/night-watch/id/a", "decks/saved/night-watch/section/a/b"] {
            assert!(console_route(route).is_err());
        }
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
    fn simulator_lineups_open_exact_raid_reviews() {
        for wait in ["0", "10", "20", "40"] { assert!(console_route(&format!("armada/raid/2-4/1-271/{wait}")).is_ok()); }
        for route in ["armada/raid/1-4/1-271/0", "armada/raid/2-4/0-1/0", "armada/raid/2-4/1-271/5", "armada/raid/2-4/1-271/0/extra"] { assert!(console_route(route).is_err()); }
    }

    #[test]
    fn appliance_shortcuts_target_unified_workspaces() {
        for (kind, expected) in [("power", "energy"), (" Replicate ", "armada/replication"), ("cluster", "cluster")] {
            assert_eq!(appliance_console_route(kind).unwrap(), expected);
            assert!(console_route(expected).is_ok());
        }
        assert!(console_route("armada/replication/create").is_ok());
        assert!(console_route("armada/sweep").is_ok());
        assert!(console_route("armada/replication/queue").is_ok());
        assert!(console_route("armada/replication/queue/10").is_err());
        assert!(appliance_console_route("unknown").is_err());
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
        assert_eq!(console_dossier_route("guild", " 0-12 ").unwrap(), Some("guild/0-12".into()));
        assert!(console_dossier_route("guild", "1-12").is_err());
        assert!(console_dossier_route("guild", "settings").is_err());
        assert!(console_dossier_route("guild", "0-12/defence").is_err());
        assert_eq!(console_dossier_route("planet", "2-12").unwrap(), None);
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

    #[test]
    fn behaviour_popouts_preserve_profile_identity() {
        for id in ["Night-Guard_2", "bh-Night-Guard_2"] {
            assert_eq!(console_dossier_route("behaviour", id).unwrap().as_deref(), Some("armada/behaviour/Night-Guard_2"));
        }
        assert!(console_dossier_route("behaviour", "bh-").is_err());
        assert!(console_dossier_route("behaviour", "bh-worker/missing").is_err());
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
            assert_eq!(console_dossier_route("order", order.id).unwrap(), Some(route));
        }
        for (alias, id) in [("auto_raid", "raid"), ("crew_work", "cluster_work"), ("crew_submit", "cluster_sign"), ("keep_powered", "infuse")] {
            assert_eq!(console_dossier_route("order", alias).unwrap(), Some(format!("armada/orders/{id}")));
        }
        assert!(console_dossier_route("order", "missing").is_err());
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

    #[test]
    fn dossier_labels_name_one_object_and_refuse_anything_else() {
        assert_eq!(dossier_label("planet", "2-4410").unwrap(), "dossier-planet-2-4410");
        assert_eq!(dossier_label("struct", " 5-9021 ").unwrap(), "dossier-struct-5-9021");
        assert_eq!(dossier_label("behaviour", "bh-night_raider").unwrap(), "dossier-behaviour-bh-night_raider");
        assert!(dossier_label("planet", "2-4410/../x").is_err());
        assert!(dossier_label("planet", "").is_err());
        assert!(dossier_label("wallet", "1-1").is_err(), "13 kinds only");
        assert!(dossier_label("raid", "raid:2-4410").is_err(), "a raid's id is its planet");
        for k in KINDS {
            assert!(is_dossier_label(&dossier_label(k, "1-2").unwrap()));
        }
    }

    #[test]
    fn a_dossier_window_bar_is_its_accessible_name() {
        assert_eq!(dossier_title("planet", "2-4410"), "Dossier · Planet 2-4410");
        assert_eq!(dossier_title("player", "Vesk · 1-195"), "Dossier · Player Vesk · 1-195");
        assert_eq!(dossier_name("planet", "2-4410", Some("North\nRing".into())), "NorthRing");
    }
}

#[cfg(test)]
mod appliance_tests {
    use super::*;

    #[test]
    fn appliance_labels_name_one_of_three() {
        assert_eq!(appliance_label("power").unwrap(), "appliance-power");
        assert_eq!(appliance_label(" Replicate ").unwrap(), "appliance-replicate");
        assert!(appliance_label("energy").is_err());
        assert!(is_appliance_label("appliance-cluster"));
        assert!(!is_appliance_label("appliance-x"));
        assert!(!crate::mcp::tools::board_pages::is_untrusted_label("appliance-power"), "an appliance may sign");
        assert!(crate::mcp::web_board::is_board_window("appliance-power"), "it hears the board events");
    }
}
