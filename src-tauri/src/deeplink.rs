//! `structs://` links — the desktop half of the structs.app link grammar.
//!
//! The grammar is structs-app's `src/links.js` (human version:
//! `structs-app/docs/links.md`), ported here so a link means the same thing on
//! the web and in the app:
//!
//!   structs://sim/<code>[/<result>]     the simulator, with that battle loaded
//!   structs://map/<planet|fleet>        the map viewer on it
//!   structs://map/<player>              the map viewer on their home planet
//!   structs://guild/<guild>             the scoped Guild workspace
//!   structs://<view>/<id>               that Terminal card in a window of its
//!                                       own — PLAYER, RECORD, TALLY, PROVIDER,
//!                                       REACTOR — never in the main Terminal
//!   structs://<id>                      the id's default view
//!   structs://                          the main window
//!
//! Both orders work (`/1-61/record`), and so do the Terminal's aliases
//! (`awards`, `hulls`, `profile`…). Ids are matched whole: `1-195` is never
//! `1-1950`. A `https://structs.app/…` URL parses too, so a pasted web link
//! means the same thing.
//!
//! Delivery: `tauri-plugin-deep-link` hands every opened URL to `handle`;
//! on Windows/Linux `tauri-plugin-single-instance` forwards a second launch's
//! URL to the running app first.

use tauri::Manager;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Link {
    Home,
    Guild { id: String },
    Sim { code: String },
    View { view: &'static str, id: String, kind: &'static str },
}

/// Object type prefixes — structs-webapp `ObjectTypes`.
fn kind_of(id: &str) -> Option<&'static str> {
    let (prefix, rest) = id.split_once('-')?;
    if prefix.is_empty() || prefix.len() > 2 || rest.is_empty() || rest.len() > 12 { return None; }
    if !prefix.bytes().all(|b| b.is_ascii_digit()) || !rest.bytes().all(|b| b.is_ascii_digit()) { return None; }
    Some(match prefix.parse::<u32>().ok()? {
        0 => "guild", 1 => "player", 2 => "planet", 3 => "reactor", 4 => "substation",
        5 => "struct", 9 => "fleet", 10 => "provider",
        _ => return None,
    })
}

/// view → the kinds it accepts and the Console screen that shows it (a `{}`
/// in the route is the id). The map is the Map Viewer and has no route here.
fn view_spec(view: &str) -> Option<(&'static str, &'static [&'static str], &'static str)> {
    Some(match view {
        "player" => ("player", &["player"], "lab/lookup/object/{}"),
        "map" => ("map", &["planet", "fleet", "player"], ""),
        "record" => ("record", &["player"], "lab/record/{}"),
        "tally" => ("tally", &["player"], "lab/record/hulls/{}"),
        "provider" => ("provider", &["provider"], "energy/market/{}"),
        "reactor" => ("reactor", &["reactor"], "lab/lookup/object/{}"),
        _ => return None,
    })
}

fn view_name(word: &str) -> Option<&'static str> {
    let w = word.to_ascii_lowercase();
    if let Some((v, _, _)) = view_spec(&w) { return Some(v); }
    Some(match w.as_str() {
        "p" | "profile" => "player",
        "awards" | "achievements" => "record",
        "hulls" | "kills" => "tally",
        "planet" | "fleet" => "map",
        _ => return None,
    })
}

fn default_view(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "player" => "player", "planet" | "fleet" => "map", "provider" => "provider", "reactor" => "reactor",
        _ => return None,
    })
}

fn is_code(s: &str) -> bool {
    (4..=2000).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn pct_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// A `structs://` URL (or a structs.app URL, or a bare path) → a link.
pub fn parse(input: &str) -> Option<Link> {
    let mut s = input.trim();
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("structs://") {
        s = &s["structs://".len()..];
    } else if let Some(rest) = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")) {
        let skip = s.len() - rest.len();
        let host_end = rest.find('/').unwrap_or(rest.len());
        let host = &rest[..host_end];
        if host != "structs.app" && host != "www.structs.app" { return None; }
        s = &s[skip + host_end..];
    }
    let s = s.split(['?', '#']).next().unwrap_or("");
    let parts: Vec<String> = s.split('/').filter(|p| !p.is_empty()).map(|p| pct_decode(p).unwrap_or_default()).collect();
    if parts.is_empty() { return Some(Link::Home); }

    if parts[0].eq_ignore_ascii_case("sim") {
        // /sim/<code>, and the proposed /sim/<code>/<result>: a result link
        // opens the battle it was played on.
        // /sim/<code>, and /sim/<code>/<result>: a result link opens the
        // battle it was played on, and a malformed result never loses the
        // battle (structs-app links.js, same rule).
        let ok = (parts.len() == 2 || parts.len() == 3) && is_code(&parts[1]);
        return ok.then(|| Link::Sim { code: parts[1].clone() });
    }
    if parts.len() > 2 { return None; }

    let (id, word) = match parts.len() {
        1 => (parts[0].as_str(), None),
        _ if kind_of(&parts[0]).is_some() => (parts[0].as_str(), Some(parts[1].as_str())),
        _ => (parts[1].as_str(), Some(parts[0].as_str())),
    };
    let kind = kind_of(id)?;
    if kind == "guild" && word.map_or(true, |w| w.eq_ignore_ascii_case("guild")) {
        let number = id.strip_prefix("0-")?;
        return (number.len() <= 9).then(|| Link::Guild { id: id.into() });
    }
    let view = match word { None => default_view(kind)?, Some(w) => view_name(w)? };
    let (view, kinds, _) = view_spec(view)?;
    if !kinds.contains(&kind) { return None; }
    Some(Link::View { view, id: id.to_string(), kind })
}

/// The Console route for a view link on one object.
pub fn route_for(view: &str, id: &str) -> Option<String> {
    view_spec(view).map(|(_, _, route)| route).filter(|r| !r.is_empty()).map(|r| r.replace("{}", id))
}

/// Do what a link says — off the main thread.
///
/// macOS delivers a link as an Apple Event, and the deep-link plugin calls
/// back from INSIDE that event on the main thread. Building a window there
/// waits on the main thread's own event loop, which is busy running this
/// callback: the app froze for good (sampled 2026-10-08 — main thread parked
/// in WebviewWindowBuilder::build under deeplink::handle). So the callback
/// only queues the link; a background task opens the windows, and Tauri
/// marshals each build onto the main thread once it is free again.
pub fn handle(app: &tauri::AppHandle, url: &str) {
    let app = app.clone();
    let url = url.to_string();
    tauri::async_runtime::spawn(async move { dispatch(&app, &url) });
}

fn dispatch(app: &tauri::AppHandle, url: &str) {
    let Some(link) = parse(url) else {
        eprintln!("[deeplink] not a Structs link: {url}");
        return;
    };
    let result = match &link {
        Link::Home => {
            if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); }
            Ok(())
        }
        Link::Guild { id } => crate::mcp::command_windows::open_console_workspace(app.clone(), format!("guild/{id}")),
        Link::Sim { code } => crate::simulator::open_battle(app, code),
        Link::View { view: "map", id, kind } => open_map(app, id, kind),
        Link::View { view, id, .. } => match route_for(view, id) {
            Some(route) => crate::mcp::command_windows::open_console_workspace(app.clone(), route),
            None => Err(format!("no Console screen for {view}")),
        },
    };
    if let Err(e) = result {
        eprintln!("[deeplink] {url}: {e}");
    }
}

/// The map viewer, straight — no Terminal needed for a planet or a fleet. A
/// player's map is their home planet, read from the chain's player record.
fn open_map(app: &tauri::AppHandle, id: &str, kind: &str) -> Result<(), String> {
    use crate::mcp::raid_view::{open_window, parse_target};
    match kind {
        "planet" => open_window(app, &parse_target(Some(id), None)?).map(|_| ()),
        "fleet" => open_window(app, &parse_target(None, Some(id))?).map(|_| ()),
        _ => {
            let app = app.clone();
            let id = id.to_string();
            tauri::async_runtime::spawn(async move {
                let profile = crate::mcp::tools::board_pages::mcp_player_profile(id.clone()).await;
                let planet = profile.as_ref().ok().and_then(home_planet);
                let r = match (planet, profile) {
                    (Some(p), _) => parse_target(Some(&p), None).and_then(|t| open_window(&app, &t).map(|_| ())),
                    (None, Err(e)) => Err(format!("profile read failed: {e}")),
                    (None, Ok(_)) => Err(format!("{id} has no planet")),
                };
                if let Err(e) = r { eprintln!("[deeplink] map/{id}: {e}"); }
            });
            Ok(())
        }
    }
}

/// A player's home planet from `mcp_player_profile`: the chain's player record
/// nests it under `entity.Player.planetId` (empty for a player with none).
fn home_planet(profile: &serde_json::Value) -> Option<String> {
    profile["entity"]["Player"]["planetId"].as_str().filter(|p| kind_of(p) == Some("planet")).map(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canon(p: &str) -> Option<String> {
        parse(p).map(|l| match l {
            Link::Home => "/".into(),
            Link::Guild { id } => format!("/guild/{id}"),
            Link::Sim { code } => format!("/sim/{code}"),
            Link::View { view, id, .. } => format!("/{view}/{id}"),
        })
    }

    // The same cases as structs-app/test/links.test.js.
    #[test]
    fn a_bare_id_opens_its_kinds_default_view() {
        assert_eq!(canon("structs://1-61").as_deref(), Some("/player/1-61"));
        assert_eq!(canon("structs://2-21740").as_deref(), Some("/map/2-21740"));
        assert_eq!(canon("structs://9-61").as_deref(), Some("/map/9-61"));
        assert_eq!(canon("structs://10-1").as_deref(), Some("/provider/10-1"));
        assert_eq!(canon("structs://3-1").as_deref(), Some("/reactor/3-1"));
    }

    #[test]
    fn both_orders_and_aliases_are_the_same_link() {
        assert_eq!(canon("structs://1-61/map"), canon("structs://map/1-61"));
        assert_eq!(canon("structs://1-61/record").as_deref(), Some("/record/1-61"));
        assert_eq!(canon("structs://awards/1-61").as_deref(), Some("/record/1-61"));
        assert_eq!(canon("structs://1-61/achievements").as_deref(), Some("/record/1-61"));
        assert_eq!(canon("structs://hulls/1-61").as_deref(), Some("/tally/1-61"));
        assert_eq!(canon("structs://profile/1-61").as_deref(), Some("/player/1-61"));
        assert_eq!(canon("structs://MAP/1-61").as_deref(), Some("/map/1-61"));
    }

    #[test]
    fn guild_links_target_the_same_scoped_workspace_as_an_in_app_guild_command() {
        for url in ["structs://guild/0-12", "structs://0-12", "structs://0-12/GUILD", "https://structs.app/guild/0-12"] {
            assert_eq!(canon(url).as_deref(), Some("/guild/0-12"));
        }
        for url in ["structs://guild/1-12", "structs://guild/00-12", "structs://guild/0-1234567890", "structs://0-12/map", "structs://sim"] {
            assert_eq!(parse(url), None, "{url}");
        }
    }

    #[test]
    fn a_view_refuses_kinds_it_cannot_show() {
        for bad in ["structs://record/2-5", "structs://map/10-1", "structs://provider/1-61", "structs://5-100",
                    "structs://1-61/map/extra", "structs://nope", "structs://map/1-61x", "structs://map/123-1"] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn ids_are_matched_whole_never_by_prefix() {
        assert_eq!(canon("structs://player/1-1950").as_deref(), Some("/player/1-1950"));
        assert_ne!(canon("structs://player/1-1950"), canon("structs://player/1-195"));
    }

    #[test]
    fn web_links_and_sim_links_parse_too() {
        assert_eq!(canon("https://structs.app/record/1-61?x=1#y").as_deref(), Some("/record/1-61"));
        assert_eq!(parse("https://evil.example/record/1-61"), None);
        assert_eq!(parse("structs://sim/AQQJCQ"), Some(Link::Sim { code: "AQQJCQ".into() }));
        assert_eq!(parse("structs://sim/AQQJCQ/AQABAGEAwgIOEwMCBQQMCwEBBA"), Some(Link::Sim { code: "AQQJCQ".into() }));
        assert_eq!(parse("structs://sim/AQQJCQ/not!a!result"), Some(Link::Sim { code: "AQQJCQ".into() }));
        assert_eq!(parse("structs://sim/AQQJCQ/r/extra"), None);
        assert_eq!(parse("structs://sim/AQ'Q;JCQ"), None);
        assert_eq!(parse("structs://"), Some(Link::Home));
    }

    #[test]
    fn a_players_map_is_the_planet_in_their_chain_record() {
        let v = serde_json::json!({ "player_id": "1-61", "entity": { "Player": { "planetId": "2-21740", "fleetId": "9-61" } } });
        assert_eq!(home_planet(&v).as_deref(), Some("2-21740"));
        assert_eq!(home_planet(&serde_json::json!({ "entity": { "Player": { "planetId": "" } } })), None);
        assert_eq!(home_planet(&serde_json::json!({ "entity": { "planetId": "2-1" } })), None);
    }

    #[test]
    fn views_open_the_console_screen_for_their_object() {
        for (view, id, route) in [("player", "1-61", "lab/lookup/object/1-61"), ("record", "1-61", "lab/record/1-61"), ("tally", "1-61", "lab/record/hulls/1-61"),
            ("provider", "10-1", "energy/market/10-1"), ("reactor", "3-1", "lab/lookup/object/3-1")] {
            assert_eq!(route_for(view, id).as_deref(), Some(route));
            assert_eq!(crate::mcp::command_windows::console_route(route), Ok(route), "the Console accepts it");
        }
        assert_eq!(route_for("map", "2-1"), None, "the map is the Map Viewer");
        assert_eq!(route_for("nope", "1-1"), None);
    }
}
