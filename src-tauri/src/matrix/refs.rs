//! Object references in chat.
//!
//! Every noun in Structs has an id of the form `<type>-<index>`, and players
//! already talk in them — "raid 2-15361", "5-2184 is stuck", "ask 1-61". A
//! client that renders those as plain text makes everyone go look them up by
//! hand. Rendering them as a small summary is the single biggest thing chat
//! can do for a game whose whole vocabulary is ids.
//!
//! Summaries are deliberately the SAME shape Team Ops and the dashboard use:
//! a title, a subtitle, and a short row of label/value pairs formatted with
//! the game's own unit ladders. Nothing here invents a presentation.
//!
//! Object type codes are the canonical ones (structs-ai/schemas/formats.md):
//! 0 guild · 1 player · 2 planet · 3 reactor · 4 substation · 5 struct
//! 6 allocation · 7 infusion · 8 address · 9 fleet · 10 provider · 11 agreement

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::RwLock;

use crate::mcp::tools::format::{format_alpha, format_ore, format_power};
use crate::mcp::types::TaskType;

/// Resolved summaries, for the kinds that cost a network read each time: a
/// player's balance, a guild's figures, a substation, a provider.
///
/// NOT planets, structs or fleets. Those are answered by the perception
/// snapshot (`CosmosClient::entity`), which is already the app's one cache and
/// is kept current by GRASS — holding a second copy here only made a card
/// show a shield or a build state up to two minutes after the app knew better.
const TTL_SECS: u64 = 120;

fn held_here(kind: u8) -> bool {
    !matches!(kind, 2 | 5 | 9)
}
static CACHE: std::sync::LazyLock<RwLock<HashMap<String, (u64, Value)>>> =
    std::sync::LazyLock::new(|| RwLock::new(HashMap::new()));

/// The types worth rendering a card for. Allocations, infusions and addresses
/// are plumbing — a player saying "6-1" means nothing to a reader, and a card
/// that says nothing is worse than plain text.
pub fn is_referenceable(kind: u8) -> bool {
    matches!(kind, 0 | 1 | 2 | 4 | 5 | 9 | 10)
}

/// One thing a card lets you DO. A summary that only reads is a lookup; the
/// point of putting an object in the conversation is to act on it there —
/// watch the planet someone just named, message its owner, rent the capacity
/// a provider just advertised.
fn action(key: &str, label: &str, icon: &str) -> Value {
    json!({ "key": key, "label": label, "icon": icon })
}

/// Split `5-2184` into its type code and index, rejecting anything that is not
/// exactly one id. Never substring-matched: `1-194` and `1-1945` are different
/// objects and a loose match attributes one to the other.
pub fn parse_id(id: &str) -> Option<(u8, u64)> {
    let (t, i) = id.split_once('-')?;
    if t.is_empty() || i.is_empty() || t.len() > 2 || i.len() > 9 {
        return None;
    }
    if !t.bytes().all(|c| c.is_ascii_digit()) || !i.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some((t.parse().ok()?, i.parse().ok()?))
}

fn text(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::String(s)) => s.parse().unwrap_or(0.0),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn row(label: &str, value: impl Into<String>) -> Value {
    json!({ "label": label, "value": value.into() })
}

/// A station's per-connection share from the perception snapshot; `None`
/// while the snapshot has not read that station.
fn station_share(station: &str) -> Option<f64> {
    crate::mcp::perception::with_snapshot(|s| {
        let i = crate::mcp::perception::GRID_ATTRS.iter().position(|k| *k == "connectionCapacity")?;
        s.grid.get(station).map(|g| g[i] as f64)
    })
    .flatten()
}

/// Pure: a player card's Energy row, `draw/limit`, where the limit is the
/// player's own capacity plus the station's share. A draw over that limit is
/// the chain's offline condition and carries `state` ("short of power"); with
/// the share unread the limit is not known, so it is not printed and nothing
/// is called short.
fn energy_row(load_mw: f64, own_mw: f64, share_mw: Option<f64>) -> Value {
    match share_mw {
        Some(share) => {
            let limit = own_mw + share;
            let mut r = row("Energy", format!("{}/{}", format_power(load_mw), format_power(limit)));
            if load_mw > limit {
                r["state"] = json!("short of power");
            }
            r
        }
        None => row("Energy", format!("{}/—", format_power(load_mw))),
    }
}

/// A player's name from the galaxy directory, falling back to the id — never
/// a bare address, which tells a reader nothing.
fn player_label(player_id: &str) -> String {
    if player_id.is_empty() {
        return "—".into();
    }
    match super::directory::get(player_id) {
        Some(i) if !i.username.is_empty() => {
            if i.tag.is_empty() {
                i.username
            } else {
                format!("[{}] {}", i.tag, i.username)
            }
        }
        _ => player_id.to_string(),
    }
}

/// A player as a card draws them inline: id, name, tag and portrait from the
/// galaxy directory. `null` for an empty id.
fn owner_ref(player_id: &str) -> Value {
    if player_id.is_empty() {
        return Value::Null;
    }
    match super::directory::get(player_id) {
        Some(i) => json!({
            "id": player_id,
            "name": if i.username.is_empty() { Value::Null } else { json!(i.username) },
            "tag": if i.tag.is_empty() { Value::Null } else { json!(i.tag) },
            "pfp_attrs": i.pfp_attrs,
        }),
        None => json!({ "id": player_id, "name": Value::Null, "tag": Value::Null, "pfp_attrs": Value::Null }),
    }
}

/// Blocks → a human duration.

fn since_blocks(start: f64, now: f64) -> String {
    if start <= 0.0 || now <= start {
        return String::new();
    }
    let secs = crate::chain_clock::ms_since(start as u64, now as u64) / 1000.0;
    if secs < 90.0 {
        format!("{}s", secs.round() as i64)
    } else if secs < 5400.0 {
        format!("{}m", (secs / 60.0).round() as i64)
    } else if secs < 172_800.0 {
        format!("{}h", (secs / 3600.0).round() as i64)
    } else {
        format!("{}d", (secs / 86_400.0).round() as i64)
    }
}

/// A span of blocks as time: "100" blocks → "9m". For the provider card's
/// agreement lengths, which run from minutes to months and read as nothing
/// when printed as raw block counts.
fn blocks_span(blocks: f64) -> String {
    let secs = blocks.max(0.0) * crate::chain_clock::block_secs();
    if secs < 90.0 {
        format!("{}s", secs.round() as i64)
    } else if secs < 5400.0 {
        format!("{}m", (secs / 60.0).round() as i64)
    } else if secs < 172_800.0 {
        format!("{}h", (secs / 3600.0).round() as i64)
    } else {
        format!("{}d", (secs / 86_400.0).round() as i64)
    }
}

fn current_block() -> f64 {
    crate::game_state::GAME_STATE
        .read()
        .map(|gs| gs.current_block_height as f64)
        .unwrap_or(0.0)
}

// ── Per-type summaries ──────────────────────────────────────────────────────

fn player_card(id: &str, v: &Value) -> Value {
    let p = v.get("Player").unwrap_or(&Value::Null);
    let grid = v.get("gridAttributes").unwrap_or(&Value::Null);
    // Missing inventory is unknown, not an empty wallet. Snapshot player
    // entities intentionally omit bank balances.
    let alpha = v.pointer("/playerInventory/rocks/amount")
        .and_then(|amount| match amount {
            Value::String(s) => s.parse::<f64>().ok(),
            Value::Number(n) => n.as_f64(),
            _ => None,
        })
        .filter(|amount| amount.is_finite() && *amount >= 0.0);

    let name = text(p.get("name"));
    let ident = super::directory::get(id);
    let tag = ident.as_ref().map(|i| i.tag.clone()).unwrap_or_default();
    let load = num(grid.get("load")) + num(grid.get("structsLoad"));
    // What the player can power is their own capacity PLUS their station's
    // per-connection share (`player_cache.go`: online while load + structsLoad
    // <= capacity + capacitySecondary). The share lives on the STATION's
    // grid, not the player's, so a card built from the player alone printed a
    // draw over its limit for players who were in fact online ("7.5KW/5.76KW").
    let own = num(grid.get("capacity"));
    let station = text(p.get("substationId"));
    let share = if station.is_empty() {
        Some(0.0)
    } else if num(grid.get("connectionCapacity")) > 0.0 {
        // An entity that already carries a share (some reads fold it in) keeps it;
        // a 0 there is the player's own grid having none, not a station giving none.
        Some(num(grid.get("connectionCapacity")))
    } else {
        station_share(&station)
    };
    // The player card draws the game's battery from RAW charge — blocks
    // since the last charged action, the same figure the roster carries.
    let current_block = crate::game_state::GAME_STATE
        .read()
        .ok()
        .map(|gs| gs.current_block_height)
        .unwrap_or(0);
    let charge = crate::mcp::types::Block::new(current_block)
        .since(crate::mcp::types::EntityView::new(v).last_action());

    // Somebody named in chat is somebody you may want to look at or talk to.
    let mut actions = Vec::new();
    if !text(p.get("planetId")).is_empty() {
        actions.push(action("watch_planet", "Planet", "icon-planet"));
    }
    if !text(p.get("fleetId")).is_empty() {
        actions.push(action("watch_fleet", "Fleet", "icon-fleet-tile"));
    }
    actions.push(action("message", "Message", "icon-phone"));
    // Paying someone you are talking to is the most ordinary social act the
    // game has, and it was the one thing chat could name a player for but not
    // act on. The button does NOT send: Comms has no authority to spend, so it
    // hands Team Ops a pre-filled form (see `matrix_open_transfer`).
    actions.push(action("send_alpha", "Send", "icon-send-alpha")); // P6-C: Pay → Send (§5b)

    json!({
        "id": id, "kind": "player", "icon": "icon-member",
        "title": if name.is_empty() { id.to_string() } else { name },
        "subtitle": if tag.is_empty() { format!("PID #{}", id) } else { format!("[{}] PID #{}", tag, id) },
        // The portrait the roster and Team Ops render, so a player looks the
        // same everywhere in the app.
        "pfp_attrs": text(p.get("pfpClientRenderAttributes")),
        // Two facts, not four. Planet and Fleet were listed AND given buttons
        // — the card said the same thing twice and read as a dump rather than
        // a summary. What is left is what you cannot get from an action:
        // how rich they are, and whether they are holding their power.
        "rows": [
            row("Alpha", alpha.map(format_alpha).unwrap_or_else(|| "—".into())),
            energy_row(load, own, share),
        ],
        "actions": actions,
        "charge": if current_block > 0 { json!(charge) } else { Value::Null },
        "planet_id": text(p.get("planetId")),
        "fleet_id": text(p.get("fleetId")),
        // Whose side they are on, for a chat card: the guild they serve in.
        "guild_id": text(p.get("guildId")),
    })
}

fn planet_card(id: &str, v: &Value) -> Value {
    let p = v.get("Planet").unwrap_or(&Value::Null);
    let attrs = v.get("planetAttributes").unwrap_or(&Value::Null);
    let grid = v.get("gridAttributes").unwrap_or(&Value::Null);

    // Slot occupancy is the readable version of four parallel arrays.
    let mut filled = 0usize;
    let mut total = 0usize;
    for ambit in ["space", "air", "land", "water"] {
        if let Some(arr) = p.get(ambit).and_then(|a| a.as_array()) {
            total += arr.len();
            filled += arr.iter().filter(|s| !text(Some(s)).is_empty()).count();
        }
    }

    let owner = text(p.get("owner"));
    let shield = num(attrs.get("planetaryShield"));
    let name = text(p.get("name"));
    // The planet's own name, said apart from the title so a screen can tell a name from "Planet <id>".
    let planet_name = crate::mcp::planet_names::name_in(p);
    let title = if name.is_empty() { format!("Planet {}", id) } else { name };
    let status = text(p.get("status"));
    json!({
        "id": id, "kind": "planet", "icon": "icon-planet",
        "title": title,
        "subtitle": format!("Owned by {}", player_label(&owner)),
        "rows": [
            row("Shield", format!("{}", shield as i64)),
            row("Ore", format_ore(num(grid.get("ore")))),
            row("Structs", format!("{}/{}", filled, total)),
            row("Status", if status.is_empty() { "—".to_string() } else { status.clone() }),
        ],
        "actions": [action("watch_planet", "Watch", "icon-planet")],
        // The card's own readings, printed: the shared planet card draws these.
        "owner": owner_ref(&owner),
        "shield": shield as i64,
        "ore_text": format_ore(num(grid.get("ore"))),
        "structs_text": format!("{} / {}", filled, total),
        "raided": status == "raided" || status == "underRaid",
        "planet_id": id,
        "planet_name": planet_name,
    })
}

fn struct_card(id: &str, v: &Value) -> Value {
    let st = v.get("Struct").unwrap_or(&Value::Null);
    let a = v.get("structAttributes").unwrap_or(&Value::Null);

    let type_id = text(st.get("type"));
    let known = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.struct_types.get(&type_id).map(|t| (t.name.clone(), t.max_health, t.category.clone())));
    let type_name = known
        .as_ref()
        .map(|k| k.0.clone())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| format!("Type {}", type_id));
    // A chat card draws the struct's health as the map's pips: N of the type's
    // maximum. Absent when the type is not synced yet (never a guessed 3).
    let max_health = known.as_ref().and_then(|k| k.1).filter(|m| *m > 0.0).map(|m| m as i64);
    let category = known.as_ref().and_then(|k| k.2.clone()).unwrap_or_default();

    let destroyed = a.get("isDestroyed").and_then(|b| b.as_bool()).unwrap_or(false);
    let built = a.get("isBuilt").and_then(|b| b.as_bool()).unwrap_or(false);
    let online = a.get("isOnline").and_then(|b| b.as_bool()).unwrap_or(false);

    // ── Work in progress ──
    // A struct's job is not a field; it is which of three block-start stamps
    // is non-zero. That is exactly the detail someone pasting a struct id into
    // chat is usually asking about.
    let now = current_block();
    let build_at = num(a.get("blockStartBuild"));
    let mine_at = num(a.get("blockStartOreMine"));
    let refine_at = num(a.get("blockStartOreRefine"));
    // Since v0.24 a rig is on only while its daily step is open.
    let rig = rig_kind(&type_id);
    let on = built && online && !destroyed;
    let work = if destroyed {
        "Destroyed".to_string()
    } else if !built && build_at > 0.0 {
        format!("Building{}", opt_since(build_at, now))
    } else if mine_at > 0.0 {
        format!("Mining{}", opt_since(mine_at, now))
    } else if refine_at > 0.0 {
        format!("Refining{}", opt_since(refine_at, now))
    } else if let Some(kind) = rig.filter(|_| built) {
        let owner = text(st.get("owner"));
        let page = crate::mcp::production::page(&owner);
        rig_work(kind, id, online, page.as_ref(), crate::mcp::production::today()).to_string()
    } else if !built {
        "Not built".to_string()
    } else if online {
        "Idle".to_string()
    } else {
        "Offline".to_string()
    };

    let health = num(a.get("health"));
    // Destroyed wreckage has its own glyph in the shipped set.
    let icon = if destroyed { "icon-wreckage" } else { "icon-cmd-post" };
    let ambit = text(st.get("operatingAmbit"));
    json!({
        "id": id, "kind": "struct",
        "icon": icon,
        "title": type_name,
        "subtitle": format!("{} · {}", id, player_label(&text(st.get("owner")))),
        // Asking a room for help is only meaningful while a cycle is actually
        // running — an offer against no cycle is a puzzle with no answer.
        "work_task": if !built && build_at > 0.0 {
            Some("BUILD")
        } else if mine_at > 0.0 || (on && rig == Some(TaskType::Mine)) {
            Some("MINE")
        } else if refine_at > 0.0 || (on && rig == Some(TaskType::Refine)) {
            Some("REFINE")
        } else {
            None
        },
        "rows": [
            row("Work", work.clone()),
            row("Health", format!("{}", health as i64)),
            row("Ambit", if ambit.is_empty() { "—".to_string() } else { ambit.clone() }),
            row("Location", text(st.get("locationId"))),
        ],
        // A struct is somewhere; watching that somewhere is the useful verb.
        "actions": [action("watch_planet", "Watch", "icon-planet")],
        "owner": text(st.get("owner")),
        "owner_ref": owner_ref(&text(st.get("owner"))),
        "planet_id": text(st.get("locationId")),
        "type_name": type_name,
        "ambit": ambit,
        "health": health as i64,
        "max_health": max_health,
        "category": if category.is_empty() { Value::Null } else { json!(category) },
        "built": built, "online": online, "destroyed": destroyed,
        "work_text": work,
    })
}

/// The daily work a struct type does: the Ore Extractor's or the Ore Refinery's.
fn rig_kind(type_id: &str) -> Option<TaskType> {
    match type_id {
        "14" => Some(TaskType::Mine),
        "15" => Some(TaskType::Refine),
        _ => None,
    }
}

/// What a built rig is doing. The chain takes one step a day and the rig is
/// switched off once it is in, so off is a rest and not a fault. Whether today's
/// is in is known only for players this app keeps a page of. Pure.
fn rig_work(kind: TaskType, id: &str, online: bool, page: Option<&crate::mcp::production::Page>, today: u64) -> &'static str {
    if online {
        return if kind == TaskType::Refine { "Refining" } else { "Mining" };
    }
    match page.map(|p| p.of(kind)) {
        Some(s) if s.rig == id && s.done_on(today) => "Done today",
        _ => "Rig off",
    }
}

fn opt_since(start: f64, now: f64) -> String {
    let d = since_blocks(start, now);
    if d.is_empty() {
        String::new()
    } else {
        format!(" · {}", d)
    }
}

fn fleet_card(id: &str, v: &Value) -> Value {
    let f = v.get("Fleet").unwrap_or(&Value::Null);
    let mut filled = 0usize;
    let mut total = 0usize;
    for ambit in ["space", "air", "land", "water"] {
        if let Some(arr) = f.get(ambit).and_then(|a| a.as_array()) {
            total += arr.len();
            filled += arr.iter().filter(|s| !text(Some(s)).is_empty()).count();
        }
    }
    let status = text(f.get("status"));
    json!({
        "id": id, "kind": "fleet", "icon": "icon-fleet-tile",
        "title": format!("Fleet {}", id),
        "subtitle": format!("Of {}", player_label(&text(f.get("owner")))),
        "rows": [
            row("Status", if status.is_empty() { "—".to_string() } else { status.clone() }),
            row("Location", text(f.get("locationId"))),
            row("Structs", format!("{}/{}", filled, total)),
        ],
        "actions": [action("watch_fleet", "Watch", "icon-fleet-tile")],
        "owner": owner_ref(&text(f.get("owner"))),
        "away": status == "away",
        "location": text(f.get("locationId")),
        "structs_text": format!("{} / {}", filled, total),
        "fleet_id": id,
    })
}

fn substation_card(id: &str, v: &Value) -> Value {
    let f = crate::mcp::substations::figures(id, v);
    let mut rows = vec![row("Capacity", format_power(f.usable_mw))];
    if let Some(load) = f.load_mw {
        rows.push(row("Load", format_power(load)));
    }
    rows.push(row("Each gets", format_power(f.share_mw as f64)));
    rows.push(row("Connections", with_commas(f.connections as f64)));
    json!({
        "id": id, "kind": "substation", "icon": "icon-beacon",
        "title": f.name.unwrap_or_else(|| format!("Substation {}", id)),
        "subtitle": "Power distribution",
        "rows": rows,
        "capacity_mw": f.usable_mw,
        "load_mw": f.load_mw,
        "capacity_text": format_power(f.usable_mw),
        "load_text": f.load_mw.map(format_power),
        // No meter for a station with nothing to put out, or one not read.
        "load_pct": f.load_mw.filter(|_| f.usable_mw > 0.0).map(|l| ((l / f.usable_mw * 100.0).round() as u64).to_string()),
        "connections": f.connections,
    })
}

fn guild_card(id: &str, v: &Value) -> Value {
    let g = v.get("Guild").unwrap_or(&Value::Null);
    // The chain's guild name is routinely empty; the directory's config name
    // is the one players actually use.
    let cfg = crate::guild_config::get_guild_configs()
        .into_iter()
        .find(|c| c.guild_id == id);
    // What the leaderboard already knows about this guild: its published
    // logo and the figures Best Guilds shows. The card draws the same face
    // and the same numbers, so a guild looks the same everywhere.
    let stats = crate::mcp::game_stats::guild_summary(id);
    let name = cfg
        .as_ref()
        .map(|c| c.name.clone())
        .filter(|n| !n.is_empty())
        .or_else(|| stats.as_ref().map(|s| text(s.get("name"))).filter(|n| !n.is_empty()))
        .unwrap_or_else(|| {
            let n = text(g.get("name"));
            if n.is_empty() { format!("Guild {}", id) } else { n }
        });
    let tag = cfg.as_ref().map(|c| c.guild_tag.clone()).unwrap_or_default();
    let subtitle = if tag.is_empty() { id.to_string() } else { format!("[{}] {}", tag, id) };
    let has_comms = cfg.as_ref().and_then(|c| c.matrix_url.clone()).is_some();
    let comms = if has_comms { "Yes" } else { "None" };
    // The guild's site is its API origin: `https://beta.playstructs.com/api`
    // → `https://beta.playstructs.com`, the page the game's own profile links.
    let site = cfg.as_ref().and_then(|c| {
        let api = c.guild_api.trim_end_matches('/');
        let rest = api.strip_prefix("https://").or_else(|| api.strip_prefix("http://"))?;
        let host = rest.split('/').next().filter(|h| !h.is_empty())?;
        Some(format!("{}://{}", if api.starts_with("https") { "https" } else { "http" }, host))
    });
    let mut actions = Vec::new();
    if site.is_some() {
        actions.push(action("site", "Guild site", "icon-link-out"));
    }
    let printed = stats.as_ref().map(|s| {
        json!({
            "members_text": with_commas(num(s.get("members"))),
            "alpha_text": format_alpha(num(s.get("alpha"))),
            "capacity_text": s.get("capacity").and_then(|c| c.as_f64()).map(format_power),
            "planets_text": with_commas(num(s.get("planets_complete"))),
        })
    });
    json!({
        "id": id, "kind": "guild", "icon": "icon-guild",
        "title": name,
        "subtitle": subtitle,
        "tag": if tag.is_empty() { Value::Null } else { json!(tag) },
        "logo": stats.as_ref().and_then(|s| s.get("logo").cloned()).unwrap_or(Value::Null),
        "stats": printed.unwrap_or(Value::Null),
        "owner": owner_ref(&text(g.get("owner"))),
        "comms": has_comms,
        "site": site,
        "rows": [
            row("Owner", player_label(&text(g.get("owner")))),
            row("Comms", comms),
        ],
        "actions": actions,
    })
}

/// "2489" → "2,489": a count a card prints beside a glyph.
fn with_commas(n: f64) -> String {
    let whole = n.max(0.0).round() as u64;
    let digits = whole.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

/// A provider is an OFFER: someone renting energy capacity at a price. It is
/// the one object in the game whose card should let you close the deal where
/// you read about it — which is why chat is a good place for it.
pub(crate) fn provider_card(id: &str, v: &Value) -> Value {
    let p = v.get("Provider").unwrap_or(&Value::Null);
    let rate = p.get("rate").cloned().unwrap_or(Value::Null);
    let rate_amount = rate.get("amount").and_then(|amount| match amount {
        Value::String(s) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => s.parse::<u64>().ok(),
        _ => amount.as_u64(),
    });
    let rate_denom = text(rate.get("denom"));
    let policy = text(p.get("accessPolicy"));

    // `openMarket` is the only policy any player can act on: `guildMarket`
    // needs a permission from that guild and `closedMarket` refuses everyone.
    // Offering a button that will certainly be rejected is worse than none.
    let shut = crate::mcp::providers::takes_no_business(p);
    let open = policy == "openMarket" && shut.is_none();
    let per = crate::mcp::providers::rate_capacity(p);
    let actions = if open && rate_amount.is_some() && !rate_denom.is_empty() {
        vec![action("agreement", "Rent capacity", "icon-transfers")]
    } else {
        Vec::new()
    };

    json!({
        "id": id, "kind": "provider", "icon": "icon-transfers",
        "title": format!("Provider {}", id),
        "subtitle": format!("From {}", player_label(&text(p.get("owner")))),
        "rows": [
            // Capacity is in MILLIWATTS on chain, and one rate covers
            // `rateCapacity` of them: say which.
            row("Rate", rate_amount.filter(|_| !rate_denom.is_empty()).map(|r| format!("{r} {} / {} / block", denom_label(&rate_denom), if per > 1 { format_power(per as f64) } else { "mW".into() })).unwrap_or_else(|| "Unavailable".into())),
            row("Capacity", format!("{} – {}",
                format_power(num(p.get("capacityMinimum"))),
                format_power(num(p.get("capacityMaximum"))))),
            row("Duration", format!("{} – {} blocks",
                compact(num(p.get("durationMinimum"))),
                compact(num(p.get("durationMaximum"))))),
            row("Market", if policy.is_empty() { "—".to_string() } else { policy.clone() }),
        ],
        "actions": actions,
        // Who is offering, as the provider card draws them: a small player
        // line with the same portrait the roster shows.
        "owner": owner_ref(&text(p.get("owner"))),
        "policy": policy,
        // Everything the rent form needs, so it can price a deal without a
        // second round trip — and the readings as the card prints them.
        "provider": {
            "rate_amount": rate_amount,
            // The mW one rate buys for a block; a rental is a whole number of them.
            "rate_capacity": per,
            "shut": shut,
            "rate_denom": rate_denom,
            "denom_label": denom_label(&text(rate.get("denom"))),
            // The whole coin's own name (a million base units of a `u` denom).
            "denom_display": crate::guild_config::coin_name(&text(rate.get("denom"))),
            // The station it sells from: a rental can land anywhere else.
            "substation_id": text(p.get("substationId")),
            "capacity_min": num(p.get("capacityMinimum")),
            "capacity_max": num(p.get("capacityMaximum")),
            "capacity_min_text": format_power(num(p.get("capacityMinimum"))),
            "capacity_max_text": format_power(num(p.get("capacityMaximum"))),
            "duration_min": num(p.get("durationMinimum")),
            "duration_max": num(p.get("durationMaximum")),
            "duration_min_text": blocks_span(num(p.get("durationMinimum"))),
            "duration_max_text": blocks_span(num(p.get("durationMaximum"))),
            "open": open,
        },
    })
}

/// A plain count, short enough for a card: `1000000` → `1M`. Block counts run
/// to seven digits and a card is 320px wide.
fn compact(n: f64) -> String {
    let n = n.max(0.0);
    if n >= 1e9 {
        format!("{}B", (n / 1e9).round() as i64)
    } else if n >= 1e6 {
        format!("{}M", (n / 1e6).round() as i64)
    } else if n >= 10_000.0 {
        format!("{}K", (n / 1e3).round() as i64)
    } else {
        format!("{}", n.round() as i64)
    }
}

/// A guild token's cosmetic name — `uguild.0-1` is displayed as whatever that
/// guild calls it. Never invent one: an unknown denom keeps its chain name.
fn denom_label(chain_denom: &str) -> String {
    if chain_denom.is_empty() {
        return "—".into();
    }
    crate::guild_config::denom_registry()
        .get(chain_denom)
        .map(|d| d.base_name.clone())
        .unwrap_or_else(|| chain_denom.to_string())
}

// ── Resolution ──────────────────────────────────────────────────────────────

/// Look one id up and render its card. `None` when the id is not a type worth
/// a card, or the chain does not have it — a reference to something that does
/// not exist stays plain text rather than becoming an error card.
pub async fn resolve(id: &str) -> Option<Value> {
    let (kind, _) = parse_id(id)?;
    if !is_referenceable(kind) {
        return None;
    }
    if held_here(kind) {
        let cache = CACHE.read().ok()?;
        if let Some((at, v)) = cache.get(id) {
            if super::auth::now_secs().saturating_sub(*at) < TTL_SECS {
                return Some(v.clone());
            }
        }
    }

    let entity = match kind {
        0 => "guild",
        1 => "player",
        2 => "planet",
        4 => "substation",
        5 => "struct",
        9 => "fleet",
        10 => "provider",
        _ => return None,
    };
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    // A guild's mark and figures live in the Game Stats cache, which only
    // fills while that window is open; a guild card wants them regardless.
    if kind == 0 {
        crate::mcp::game_stats::ensure_guilds(&client).await;
    }
    // A destroyed struct or a bad id answers 500 "object not found"; that is a
    // normal outcome here, not something to report.
    // Identity and grid from the trusted snapshot like every other card;
    // the snapshot has no playerInventory, so the player card's Alpha comes
    // through the ledger's measured gate and is set where the card reads it.
    let mut v = client.entity(entity, id).await.ok()?;
    if kind == 1 {
        super::directory::identify(&mut v).await;
        if let Ok(alpha) = crate::mcp::ledger::alpha_for_display(&client, id).await {
            v["playerInventory"] = serde_json::json!({ "rocks": { "amount": alpha.to_string() } });
        }
    }

    let card = match kind {
        0 => guild_card(id, &v),
        1 => player_card(id, &v),
        2 => planet_card(id, &v),
        4 => substation_card(id, &v),
        5 => struct_card(id, &v),
        9 => fleet_card(id, &v),
        10 => provider_card(id, &v),
        _ => return None,
    };
    if !held_here(kind) {
        return Some(card);
    }
    if let Ok(mut cache) = CACHE.write() {
        cache.insert(id.to_string(), (super::auth::now_secs(), card.clone()));
        // Bounded: a busy room could otherwise name thousands of objects.
        if cache.len() > 500 {
            let cutoff = super::auth::now_secs().saturating_sub(TTL_SECS);
            cache.retain(|_, (at, _)| *at >= cutoff);
        }
    }
    Some(card)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_parse_into_type_and_index() {
        assert_eq!(parse_id("5-2184"), Some((5, 2184)));
        assert_eq!(parse_id("0-1"), Some((0, 1)));
        assert_eq!(parse_id("11-1"), Some((11, 1)));
    }

    #[test]
    fn nonsense_is_not_an_id() {
        for bad in ["", "-", "5-", "-5", "a-1", "5-x", "5", "5-1-2", "123-1", "5-1234567890"] {
            assert!(parse_id(bad).is_none(), "{} parsed as an id", bad);
        }
    }

    #[test]
    fn only_types_a_reader_cares_about_get_a_card() {
        // Guild, player, planet, substation, struct, fleet.
        // …and a provider, which is an offer you can act on.
        for k in [0u8, 1, 2, 4, 5, 9, 10] {
            assert!(is_referenceable(k), "type {} should be referenceable", k);
        }
        // Plumbing: an allocation or infusion id tells a reader nothing, and a
        // card that says nothing is worse than plain text.
        for k in [3u8, 6, 7, 8, 11] {
            assert!(!is_referenceable(k), "type {} should not be", k);
        }
    }

    #[test]
    fn snapshot_kinds_are_not_cached_a_second_time() {
        for k in [2u8, 5, 9] {
            assert!(!held_here(k), "type {} is the snapshot's to answer", k);
        }
        for k in [0u8, 1, 4, 10] {
            assert!(held_here(k), "type {} is a network read and is held", k);
        }
    }

    #[test]
    fn a_struct_reports_the_work_it_is_doing() {
        // Shapes transcribed from the live LCD (5-2184, 2026-08-28).
        let mining = json!({
            "Struct": { "type": "16", "owner": "1-194", "locationId": "2-223",
                        "operatingAmbit": "space" },
            "structAttributes": { "health": "6", "isBuilt": true, "isOnline": true,
                "isDestroyed": false, "blockStartBuild": "1209774",
                "blockStartOreMine": "1209800", "blockStartOreRefine": "0" }
        });
        let card = struct_card("5-2184", &mining);
        let work = card["rows"][0]["value"].as_str().unwrap();
        assert!(work.starts_with("Mining"), "{}", work);

        // A built, idle struct says so rather than claiming to build forever:
        // blockStartBuild stays set after the build completes.
        let idle = json!({
            "Struct": { "type": "16" },
            "structAttributes": { "isBuilt": true, "isOnline": true, "isDestroyed": false,
                "blockStartBuild": "1209774", "blockStartOreMine": "0",
                "blockStartOreRefine": "0" }
        });
        assert_eq!(struct_card("5-1", &idle)["rows"][0]["value"], "Idle");

        let building = json!({
            "Struct": { "type": "16" },
            "structAttributes": { "isBuilt": false, "isOnline": false, "isDestroyed": false,
                "blockStartBuild": "1209774", "blockStartOreMine": "0",
                "blockStartOreRefine": "0" }
        });
        assert!(struct_card("5-2", &building)["rows"][0]["value"]
            .as_str().unwrap().starts_with("Building"));

        let dead = json!({
            "Struct": {}, "structAttributes": { "isDestroyed": true }
        });
        let d = struct_card("5-3", &dead);
        assert_eq!(d["rows"][0]["value"], "Destroyed");
        assert_eq!(d["icon"], "icon-wreckage");
    }

    /// v0.24: a rig is switched off once its daily step is in.
    #[test]
    fn a_rig_between_its_daily_steps_is_not_offline() {
        use crate::mcp::production::{Page, Standing};
        let done = Standing { rig: "5-14".into(), solved_day: Some(100), required: 3, ..Default::default() };
        let page = Page { day: 100, mine: done, refine: Standing::default() };
        let work = |kind, id, online, page, day| rig_work(kind, id, online, page, day);
        assert_eq!(work(TaskType::Mine, "5-14", true, None, 100), "Mining");
        assert_eq!(work(TaskType::Refine, "5-15", true, None, 100), "Refining");
        assert_eq!(work(TaskType::Mine, "5-14", false, Some(&page), 100), "Done today");
        assert_eq!(work(TaskType::Mine, "5-14", false, Some(&page), 101), "Rig off", "yesterday's step");
        assert_eq!(work(TaskType::Mine, "5-99", false, Some(&page), 100), "Rig off", "another rig's step");
        assert_eq!(work(TaskType::Mine, "5-14", false, None, 100), "Rig off", "nobody's page");

        let rig = |online: bool| struct_card("5-14", &json!({
            "Struct": { "type": "14", "owner": "1-90014" },
            "structAttributes": { "isBuilt": true, "isOnline": online, "isDestroyed": false, "blockStartBuild": "9" }
        }));
        assert_eq!((rig(false)["work_text"].as_str(), rig(false)["work_task"].as_str()), (Some("Rig off"), None));
        assert_eq!((rig(true)["work_text"].as_str(), rig(true)["work_task"].as_str()), (Some("Mining"), Some("MINE")));
    }

    /// v0.24: one rate buys `rateCapacity` mW, and the card says which station sells it.
    #[test]
    fn an_offer_carries_its_step_and_its_station() {
        let c = provider_card("10-2", &json!({"Provider": {
            "owner": "1-170", "substationId": "4-4", "accessPolicy": "openMarket", "rateCapacity": "1000000",
            "rate": { "denom": "ualpha", "amount": "1" }, "capacityMinimum": "1000000", "capacityMaximum": "3000000000",
            "durationMinimum": "100", "durationMaximum": "1000000" }}));
        assert_eq!((c["provider"]["rate_capacity"].as_u64(), c["provider"]["substation_id"].as_str()), (Some(1_000_000), Some("4-4")));
        assert_eq!(c["provider"]["denom_display"], "Alpha");
        assert!(c["rows"][0]["value"].as_str().unwrap().contains("1KW"), "{}", c["rows"][0]);
    }

    #[test]
    fn only_an_open_market_offers_to_rent() {
        // Shape transcribed from the live provider 10-1 (2026-08-29).
        let base = |policy: &str| json!({
            "Provider": {
                "owner": "1-170", "substationId": "4-4",
                "rate": { "denom": "uguild.0-1", "amount": "1" },
                "accessPolicy": policy,
                "capacityMinimum": "1000", "capacityMaximum": "1000000000",
                "durationMinimum": "100", "durationMaximum": "1000000"
            }
        });
        let open = provider_card("10-1", &base("openMarket"));
        assert_eq!(open["actions"].as_array().unwrap().len(), 1);
        assert_eq!(open["actions"][0]["key"], "agreement");
        assert_eq!(open["provider"]["open"], true);

        // A guild or closed market would reject the transaction, so the card
        // must not offer a button that is certain to fail.
        for policy in ["guildMarket", "closedMarket", ""] {
            let c = provider_card("10-1", &base(policy));
            assert!(c["actions"].as_array().unwrap().is_empty(), "{}", policy);
            assert_eq!(c["provider"]["open"], false, "{}", policy);
        }
    }

    #[test]
    fn provider_rate_distinguishes_free_from_unread() {
        for input in [Value::Null, json!(""), json!("1.2"), json!(-1), json!(false), json!("0"), json!(0)] {
            let card = provider_card("10-2", &json!({"Provider":{"accessPolicy":"openMarket","rate":{"denom":"ualpha","amount":input}}}));
            let free = input == "0" || input == 0;
            assert_eq!(card["provider"]["rate_amount"].as_u64(), free.then_some(0));
            assert_eq!(card["rows"][0]["value"] == "Unavailable", !free);
            assert_eq!(card["actions"].as_array().unwrap().len(), usize::from(free));
        }
    }

    #[test]
    fn counts_get_thousands_separators() {
        assert_eq!(with_commas(0.0), "0");
        assert_eq!(with_commas(999.0), "999");
        assert_eq!(with_commas(2489.0), "2,489");
        assert_eq!(with_commas(1_234_567.0), "1,234,567");
    }

    #[test]
    fn big_counts_stay_short_enough_for_a_card() {
        assert_eq!(compact(100.0), "100");
        assert_eq!(compact(9999.0), "9999");
        assert_eq!(compact(1_000_000.0), "1M");
        assert_eq!(compact(1_000_000_000.0), "1B");
        // A raw 1000000 pushed "blocks" onto its own line in a 320px card.
        assert!(compact(1_000_000.0).len() <= 3);
    }

    #[test]
    fn player_alpha_uses_inventory_micrograms() {
        let v = json!({
            "Player": { "name": "JPEG" },
            "playerInventory": { "rocks": { "amount": "106000000", "denom": "ualpha" } }
        });
        assert_eq!(player_card("1-61", &v)["rows"][0]["value"], "106g");
    }

    #[test]
    fn absent_player_inventory_is_not_a_zero_balance() {
        // This is the perception snapshot shape that caused the chat/sheet
        // discrepancy: power exists while the bank inventory is absent.
        let v = json!({ "Player": { "name": "JPEG" }, "gridAttributes": {} });
        assert_eq!(player_card("1-61", &v)["rows"][0]["value"], "—");
        for amount in [Value::Null, json!("bad"), json!("NaN"), json!("-1")] {
            let v = json!({ "playerInventory": { "rocks": { "amount": amount } } });
            assert_eq!(player_card("1-61", &v)["rows"][0]["value"], "—");
        }
        let v = json!({ "playerInventory": { "rocks": { "amount": "0" } } });
        assert_eq!(player_card("1-61", &v)["rows"][0]["value"], format_alpha(0.0));
    }

    #[test]
    fn a_player_cards_energy_is_draw_over_own_capacity_plus_the_stations_share() {
        // Review 2, L5: 7.5 kW drawn against 5.76 kW own capacity read as over the limit; with the
        // station's 6.88 kW share the player is online, and the row says so by carrying no state.
        let r = energy_row(7_500_000.0, 5_760_000.0, Some(6_877_090.0));
        assert_eq!(r["value"], format!("{}/{}", format_power(7_500_000.0), format_power(12_637_090.0)));
        assert!(r.get("state").is_none());
        // Over own + share: the chain's offline condition.
        let r = energy_row(7_500_000.0, 5_760_000.0, Some(1_000_000.0));
        assert_eq!(r["state"], "short of power");
        // On no station the limit is the player's own.
        assert_eq!(energy_row(1.0, 0.0, Some(0.0))["state"], "short of power");
        // A share nobody read: no limit is printed and nothing is called short.
        let r = energy_row(7_500_000.0, 5_760_000.0, None);
        assert_eq!(r["value"], format!("{}/—", format_power(7_500_000.0)));
        assert!(r.get("state").is_none());
    }

    #[test]
    fn a_player_card_offers_what_the_player_has() {
        let with_both = json!({
            "Player": { "name": "JPEG", "planetId": "2-21740", "fleetId": "9-61" },
            "gridAttributes": {}, "playerInventory": {}
        });
        let keys: Vec<String> = player_card("1-61", &with_both)["actions"]
            .as_array().unwrap().iter()
            .map(|a| a["key"].as_str().unwrap().to_string()).collect();
        assert_eq!(keys, vec!["watch_planet", "watch_fleet", "message", "send_alpha"]);

        // A player with no planet must not offer to watch one.
        let homeless = json!({ "Player": { "name": "X", "fleetId": "9-1" },
                               "gridAttributes": {}, "playerInventory": {} });
        let keys: Vec<String> = player_card("1-2", &homeless)["actions"]
            .as_array().unwrap().iter()
            .map(|a| a["key"].as_str().unwrap().to_string()).collect();
        assert_eq!(keys, vec!["watch_fleet", "message", "send_alpha"]);
    }

    #[test]
    fn a_struct_card_says_its_maximum_health_only_when_the_type_is_known() {
        let v = json!({ "Struct": { "type": "999999", "owner": "1-2", "operatingAmbit": "land" },
                        "structAttributes": { "health": "1", "isBuilt": true, "isOnline": true } });
        let card = struct_card("5-9", &v);
        assert_eq!(card["health"], 1);
        assert!(card["max_health"].is_null(), "an unsynced type has no maximum, not a guessed one");
        assert!(card["category"].is_null());
        assert_eq!(card["ambit"], "land");
    }

    #[test]
    fn a_player_card_names_the_guild_they_serve_in() {
        let v = json!({ "Player": { "name": "Tern", "guildId": "0-1", "planetId": "2-61" } });
        assert_eq!(player_card("1-61", &v)["guild_id"], "0-1");
        let lone = json!({ "Player": { "name": "Wren" } });
        assert_eq!(player_card("1-405", &lone)["guild_id"], "");
    }

    #[test]
    fn a_planet_counts_its_occupied_slots() {
        let v = json!({
            "Planet": { "owner": "1-1031", "status": "complete",
                "space": ["5-1", "", "", ""], "air": ["", "", "", ""],
                "land": ["5-2", "5-3", "", ""], "water": ["", "", "", ""] },
            "planetAttributes": { "planetaryShield": "25" },
            "gridAttributes": { "ore": "0" }
        });
        let card = planet_card("2-15361", &v);
        assert_eq!(card["rows"][2]["value"], "3/16");
        assert_eq!(card["rows"][0]["value"], "25");
    }

    #[test]
    fn durations_round_into_readable_units() {
        // At the chain's measured pace.
        assert_eq!(since_blocks(0.0, 100.0), "", "no start = no duration");
        assert_eq!(since_blocks(100.0, 90.0), "", "a future start is not elapsed");
        assert_eq!(since_blocks(0.0, 0.0), "");
        assert!(since_blocks(1000.0, 1010.0).ends_with('s'));
        assert!(since_blocks(1000.0, 1100.0).ends_with('m'));
        assert!(since_blocks(1000.0, 3000.0).ends_with('h'));
    }
}
