//! Tauri commands backing the Team Ops Command Center pages (FLEET / ENERGY /
//! WORK / CONFIG). All read commands return JSON the page renders client-side;
//! the write command (`mcp_config_set`) and every mass action are refused to
//! windows showing other players' content (`require_trusted`) and audit into
//! the event feed.
//!
//! The agent-facing `structs_board` MCP tool and `render_board` (OPS page) are
//! deliberately untouched — human and agent read the same underlying state
//! through different doors, and WRITE through the same underlying setters.

use serde_json::{json, Value};
use std::sync::Arc;
use tauri::Manager;

use crate::hasher::types::TaskRegistry;
use crate::mcp::telemetry;
use crate::mcp::{auto_build, auto_defend, auto_harvest, auto_infuse, feed, roster_cache};

fn lookup_record_path(id: &str) -> Result<String, String> {
    let (prefix, number) = id.split_once('-').ok_or("Use an exact object ID")?;
    if number.is_empty() || !number.bytes().all(|c| c.is_ascii_digit()) { return Err("Use an exact object ID".into()); }
    let kind = match prefix { "0"=>"guild", "1"=>"player", "2"=>"planet", "3"=>"reactor", "6"=>"allocation", "11"=>"agreement", "4"=>"substation", "5"=>"struct", "9"=>"fleet", "10"=>"provider", _=>return Err("Unsupported object type".into()) };
    Ok(format!("/structs/{kind}/{id}"))
}

/// Bounded, read-only raw records for Lab. No summary cache or inferred fields.
#[tauri::command]
pub async fn mcp_object_records(ids: Vec<String>) -> Result<Value, String> {
    if ids.is_empty() || ids.len() > 8 { return Err("Read one to eight exact object IDs".into()); }
    let mut requests = Vec::new();
    for id in ids {
        let path = lookup_record_path(&id)?;
        if !requests.iter().any(|(seen, _)| seen == &id) { requests.push((id, path)); }
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let records = futures_util::future::join_all(requests.into_iter().map(|(id, path)| {
        let client = &client;
        async move {
            match client.lcd_get_bulk(&path).await {
                Ok((value, height, server_time)) => json!({"id":id,"path":path,"record":value,"height":if height>0 {Some(height)} else {None},"server_time":if server_time>0.0 {Some(server_time)} else {None}}),
                Err(error) => {
                    let absent = crate::mcp::cosmos_client::is_absent_object(&error);
                    json!({"id":id,"path":path,"error":error,"absent":absent})
                }
            }
        }
    })).await;
    Ok(json!({"source":"Configured chain LCD","records":records}))
}

#[cfg(test)]
mod lookup_record_tests {
    #[test]
    fn exact_record_paths_reject_unbounded_routes() {
        assert_eq!(super::lookup_record_path("5-123").unwrap(), "/structs/struct/5-123");
        assert_eq!(super::lookup_record_path("10-2").unwrap(), "/structs/provider/10-2");
        for (id, kind) in [("3-1", "reactor"), ("6-9", "allocation"), ("11-7", "agreement")] {
            assert_eq!(super::lookup_record_path(id).unwrap(), format!("/structs/{kind}/{id}"));
        }
        for id in ["", "1-", "1-1/../../bank", "1-1?pagination.limit=1000", "12-1", "1--1", "1-１２"] {
            assert!(super::lookup_record_path(id).is_err(), "{id}");
        }
    }
}

/// Guard for every command that signs, spends or rewrites config.
///
/// Tauri commands are callable from EVERY webview, so the app decides which
/// windows may act. This used to be a per-command ALLOWLIST of labels, and
/// every window built for the player — the Terminal, each popped-out card, Pay
/// — was refused by its own app until someone remembered to name it there
/// ("command restricted to 'board' (called from 'terminal-…-fuel-1')").
///
/// The fence that matters is narrower: a window whose document renders
/// content written by OTHER players. Those are refused; every other window the
/// app builds is trusted. See `is_untrusted_label` for the list.
///
/// A page embedded in an iframe shares its HOST window's label: the Map room
/// frames the Map Viewer and forwards only what room-map.js names.
pub(crate) fn require_trusted(window: &tauri::WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if is_untrusted_label(label) {
        return Err(format!(
            "'{label}' shows other players' content and may not sign or change settings"
        ));
    }
    Ok(())
}

/// Windows that render what other players wrote:
///   * `main` — the game: the webapp plus everything the guild servers feed it
///   * `chat` / `chat-<player>` — Comms: text from federated strangers
///   * `raid-<location>` — the raid viewer: the enemy commander's own attrs
///   * `simulator` — the Battle Simulator: layout codes other people paste
///   * `palette` — the menu over the game: names other players chose, and
///     nothing it does needs more than opening a Console screen
pub(crate) fn is_untrusted_label(label: &str) -> bool {
    label == "main"
        || label == crate::mcp::command_windows::PALETTE_LABEL
        || label == "chat"
        || label.starts_with("chat-")
        || label.starts_with(crate::mcp::raid_view::LABEL_PREFIX)
        || label == crate::simulator::LABEL
}

#[cfg(test)]
mod gate_tests {
    use super::is_untrusted_label;

    #[test]
    fn player_windows_are_trusted() {
        for l in ["console", "console-armada", "console-energy", "console-lab", "console-settings", "pet"] {
            assert!(!is_untrusted_label(l), "{l} should be allowed to act");
        }
    }

    /// The menu over the game reads and opens Console screens; it never signs
    /// and hears none of the board family's events.
    #[test]
    fn the_menu_over_the_game_cannot_sign() {
        let menu = crate::mcp::command_windows::PALETTE_LABEL;
        assert!(is_untrusted_label(menu));
        assert!(!crate::mcp::web_board::is_board_window(menu));
        assert!(is_untrusted_label("main"));
        assert!(!crate::mcp::web_board::is_board_window("main"));
        // The Console it opens is the window that signs.
        assert!(!is_untrusted_label(crate::mcp::command_windows::CONSOLE_LABEL));
        assert!(crate::mcp::web_board::is_board_window(crate::mcp::command_windows::CONSOLE_LABEL));
    }

    /// The Messages window is built from the Console's code and signs in place
    /// (owner's decision, 2026-12-17); the old Comms window does not.
    #[test]
    fn the_messages_window_signs_the_old_comms_window_does_not() {
        for l in ["messages", "messages-1-61"] {
            assert!(!is_untrusted_label(l), "{l} should be allowed to act");
            assert!(crate::mcp::web_board::is_board_window(l), "{l} hears the Console's events");
        }
        for l in ["chat", "chat-1-61", "messages-x", "messages-1-", "messages-1-6a"] {
            assert!(!crate::mcp::web_board::is_messages_label(l), "{l} is not the Messages window");
        }
        assert!(is_untrusted_label("chat") && is_untrusted_label("chat-1-61"));
    }

    #[test]
    fn windows_showing_other_players_are_not() {
        for l in ["main", "chat", "chat-1-248", "raid-2-15361", "simulator"] {
            assert!(is_untrusted_label(l), "{l} must be refused");
        }
    }
}

// ── FLEET ────────────────────────────────────────────────────────────────────

/// Roster snapshot — returns the cache immediately (never blocks on a sweep).
/// Pass `refresh_if_older_ms` to opportunistically kick a background sweep.
#[tauri::command]
pub async fn mcp_roster(app: tauri::AppHandle, refresh_if_older_ms: Option<f64>) -> Value {
    if let Some(max_age) = refresh_if_older_ms {
        roster_cache::trigger_sweep(app, max_age);
    }
    let mut out = roster_cache::snapshot_json();
    crate::mcp::planet_names::annotate(&mut out); // `planet_name` beside each row's `planet_id`
    crate::mcp::perception::with_snapshot(|s| place_rows(&mut out, s));
    day_of_rows(&mut out);
    out
}

/// Each row's `day` (its mining and refining runs, `auto_harvest::day_rows`),
/// and the account's own under `day`: `{day, ends_ms, today, count, rate_hps,
/// hashing, before}`. `today` is what the app itself earned since midnight,
/// `count` where Harvest's players stand (`auto_harvest::Today`), `before` the
/// days kept.
fn day_of_rows(out: &mut Value) {
    use crate::mcp::production;
    let cfg = auto_harvest::get();
    let who = auto_harvest::everyone(&cfg);
    if let (Some(men), Some(rows)) = (auto_harvest::standings(&who), out.get_mut("rows").and_then(|r| r.as_array_mut())) {
        let mut days = auto_harvest::day_rows(&men, cfg.ore_buffer);
        for o in rows.iter_mut().filter_map(|r| r.as_object_mut()) {
            if let Some(d) = o.get("player_id").and_then(|v| v.as_str()).and_then(|id| days.remove(id)) {
                o.insert("day".into(), d);
            }
        }
    }
    let (today, before) = production::days();
    out["day"] = json!({
        "day": production::today(),
        "ends_ms": crate::hasher::types::now_millis() + production::secs_left() * 1000.0,
        "today": today,
        "count": auto_harvest::today_now(),
        "rate_hps": crate::hasher::tuner::engine_rate(),
        "hashing": crate::hasher::hash_enabled() && !crate::hasher::pause::paused(),
        "off": !crate::hasher::hash_enabled(),
        "before": before,
    });
}

/// What the Console's map and groups need beside each roster row, from the
/// snapshot: `sector` (the planet's own, 0 = none) and `dark` (the power rule:
/// load over own capacity and the station's share). A row the snapshot does
/// not hold gets neither: not known is not "lit".
fn place_rows(out: &mut Value, s: &crate::mcp::perception::Snapshot) {
    let Some(rows) = out.get_mut("rows").and_then(|r| r.as_array_mut()) else { return };
    for row in rows {
        let Some(o) = row.as_object_mut() else { continue };
        let sector = o.get("planet_id").and_then(|v| v.as_str()).and_then(|id| s.planet_row(id)).map(crate::mcp::influence::planet_sector);
        let dark = o.get("player_id").and_then(|v| v.as_str()).and_then(|id| is_dark(s, id));
        if let Some(x) = sector {
            o.insert("sector".into(), json!(x));
        }
        if let Some(x) = dark {
            o.insert("dark".into(), json!(x));
        }
    }
}

/// Is this player's load over what it has: its own capacity and its station's
/// share? `None` when the snapshot cannot say.
pub(crate) fn is_dark(s: &crate::mcp::perception::Snapshot, id: &str) -> Option<bool> {
    let player = s.player_row(id)?;
    let g = |k: &str| s.grid_attr(id, k).unwrap_or(0) as f64;
    let sub = player.get("substationId").or_else(|| player.get("substation_id")).and_then(|v| v.as_str()).filter(|x| !x.is_empty());
    // On a station whose share the snapshot does not hold, nobody can say.
    let share = match sub {
        Some(x) => s.grid_value(x, "connectionCapacity")? as f64,
        None => 0.0,
    };
    Some(crate::mcp::substations::dark_need(g("load") + g("structsLoad"), g("capacity"), share).is_some())
}

/// Manual roster refresh (Fleet page button). Returns whether a sweep started.
#[tauri::command(async)]
pub fn mcp_roster_refresh(app: tauri::AppHandle) -> bool {
    roster_cache::trigger_sweep(app, 0.0)
}

/// Per-player drill-down: fresh player entity + accurate owned-struct ids
/// (the 3-read gather that's too expensive for the 183-row sweep).
#[tauri::command]
pub async fn mcp_player_detail(player: String) -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    // Resolve loosely: index, address, or player id (same as structs_players).
    let (pid, index, name, role) = {
        let reg = crate::mcp::virtual_players::REGISTRY
            .read()
            .unwrap_or_else(|e| e.into_inner());
        match reg.find(&player) {
            Some(p) => (
                p.player_id.clone().ok_or("player has no on-chain id yet")?,
                Some(p.index),
                p.name.clone(),
                format!("{:?}", p.role).to_lowercase(),
            ),
            None => (player.clone(), None, "primary".to_string(), "primary".to_string()),
        }
    };
    let (mut entity, last_known) = crate::mcp::perception::entity_or_last(&client, "player", &pid).await?;
    crate::matrix::directory::identify(&mut entity).await;
    // Outside the registry the role word is not a name: use the chain's.
    let name = if index.is_none() {
        entity
            .get("Player")
            .unwrap_or(&entity)
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(String::from)
            .unwrap_or(name)
    } else {
        name
    };
    // The snapshot answers when it knows the player — last known while it
    // is not trusted, as the entity above was; the chain only for a player
    // it has never heard of.
    let snapped = crate::mcp::perception::with_snapshot(|s| s.player_row(&pid).is_some().then(|| s.player_struct_ids(&pid))).flatten();
    let (struct_ids, structs_error) = match snapped {
        Some(ids) => (ids, None),
        None => match crate::mcp::loop_util::try_player_struct_ids(&client, &pid).await {
            Ok(ids) => (ids, None),
            Err(error) => (Vec::new(), Some(error)),
        },
    };
    Ok(json!({
        "player_id": pid,
        "index": index,
        "name": name,
        "role": role,
        "entity": entity,
        "last_known": last_known,
        "struct_ids": struct_ids,
        "struct_count": structs_error.is_none().then_some(struct_ids.len()),
        "structs_available": structs_error.is_none(),
        "structs_error": structs_error,
    }))
}

/* ── EXPLORE → PLAYER ────────────────────────────────────────────────────────
 *
 * A profile for somebody ELSE. The webapp's Account → Profile answers the same
 * questions about yourself, and this reports the same figures from the same
 * endpoints so the two cannot disagree — plus the two things a lookup wants
 * that your own profile has no reason to show: what capacity this player is
 * routing OUT (allocations they control) and what they have staked (their
 * infusions).
 *
 * Every read is independent, so they go out together. Serially this was eight
 * round trips to a guild API whose roster call alone measured 436ms.
 *
 * Nothing here fails the whole profile: a guild that does not publish one of
 * these endpoints, or a player with no fleet, should leave a blank field, not
 * an error page. Each part is `null` when it could not be read, and the window
 * decides what to draw.
 */
#[tauri::command]
pub async fn mcp_player_profile(player: String) -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let pid = player.trim().to_string();
    if pid.is_empty() {
        return Err("no player given".into());
    }

    // The snapshot's row (last known while it is not trusted — a window, not
    // a decision); its `gridAttributes` are what the dossier's power reads.
    let (mut entity, last_known) = crate::mcp::perception::entity_or_last(&client, "player", &pid).await?;
    crate::matrix::directory::identify(&mut entity).await;

    let g = &client.guild;
    let (ore, planets, raids, activity, infusions, allocations, alpha) = tokio::join!(
        g.player_ore_stats(&pid),
        g.player_planets_completed(&pid),
        g.player_raids_launched(&pid),
        // The last 30 days beside the lifetime figures (indexer per-player
        // daily aggregate); `None` on a guild that does not serve it.
        g.planet_activity_player_stats(&pid, None, None),
        g.infusion_by_player(&pid, 1),
        // `controller`, not `source`: this is the same reader our OWN
        // allocations page uses, so "outgoing" means the same thing on both
        // screens rather than two defensible readings of one word.
        g.allocation_by_controller(&pid, 1),
        // The snapshot has no bank: their Alpha comes beside it.
        crate::mcp::ledger::alpha_for_window(&client, &pid),
    );
    put_alpha(&mut entity, alpha);

    /* The guild's NAME and TAG. Sequential on purpose: the guild id is inside
     * the entity we just read, so this cannot be fired with the others. One
     * extra round trip buys "Orbital Hydro" and "[OH]" instead of "0-1", which
     * is what the game's own profile shows. */
    let guild = match entity
        .get("Player")
        .and_then(|p| p.get("guildId"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        Some(gid) => g.get_shared(&format!("/api/guild/{gid}"), crate::mcp::guild_api::SHARED_NAMES_TTL_MS).await.ok(),
        None => None,
    };

    // Only the ones that still exist (see `keep_live`).
    let allocations = match allocations {
        Ok(p) => {
            let rows = p.items;
            match client.infra_list("allocation", "Allocation").await {
                Ok(live) => {
                    let ids = rows.iter().filter_map(|r| r.get("id").and_then(|v| v.as_str()).map(String::from)).collect();
                    let keep = keep_live(ids, &live);
                    Some(
                        rows.into_iter()
                            .filter(|r| r.get("id").and_then(|v| v.as_str()).is_some_and(|id| keep.iter().any(|k| k == id)))
                            .collect::<Vec<_>>(),
                    )
                }
                Err(_) => Some(rows),
            }
        }
        Err(_) => None,
    };

    Ok(json!({
        "player_id": pid,
        "entity": entity,
        "last_known": last_known,
        "guild": guild,
        "ore_stats": ore.ok(),
        "planets_completed": planets.ok(),
        "raids_launched": raids.ok(),
        "activity": activity.ok().map(|(rows, _)| crate::mcp::terminal::fold_activity_month(&rows)),
        "infusions": infusions.ok().map(|p| p.items),
        "allocations": allocations,
    }))
}

/// The chain record's `playerInventory.rocks`, on an entity read from the
/// snapshot. Alpha nobody could read stays absent (the window draws a dash),
/// never 0; one the chain's own record already carries is kept.
fn put_alpha(entity: &mut Value, ualpha: Option<i128>) {
    if entity.pointer("/playerInventory/rocks/amount").is_some() {
        return;
    }
    if let Some(a) = ualpha {
        entity["playerInventory"] = json!({ "rocks": { "denom": "ualpha", "amount": a.to_string() } });
    }
}

/// One search result, whatever found it.
fn hit(
    id: &str,
    name: Option<&str>,
    guild: Option<&str>,
    pfp: Option<&str>,
    planet: Option<&str>,
    fleet: Option<&str>,
) -> Value {
    let mut v = json!({
        "player_id": id,
        "username": name,
        "guild_id": guild,
        "pfp": pfp,
        "planet_id": planet,
        "fleet_id": fleet,
    });
    // The names a row is read by, where this install knows them (the
    // snapshot, the guild directory): never a chain read, never made up.
    if let Some(n) = planet.and_then(crate::mcp::planet_names::name_of) {
        v["planet_name"] = json!(n);
    }
    if let Some(n) = guild.and_then(crate::guild_directory::guild_name).filter(|n| !n.trim().is_empty()) {
        v["guild_name"] = json!(n);
    }
    v
}

/// Find a player by id, name or address.
#[tauri::command]
pub async fn mcp_player_search(query: String) -> Result<Value, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(json!({ "results": [] }));
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    /* An exact id is not a search.
     *
     * `1-194` is an address, not a term, and the search endpoint is scoped to
     * a guild — so looking up a player in another guild by their id would
     * come back empty while the chain knows exactly who they are. Try the
     * chain first for anything shaped like an id, and fall back to the text
     * search for everything else. */
    if crate::matrix::refs::parse_id(q).is_some_and(|(kind, _)| kind == 1) {
        if let Ok(entity) = client.query_entity("player", q).await {
            // Identity lives under a nested `Player` object, not at the top.
            let p = entity.get("Player").unwrap_or(&Value::Null);
            let f = |k: &str| p.get(k).and_then(|v| v.as_str()).filter(|s| !s.is_empty());
            return Ok(json!({ "results": [ hit(q, f("name"), f("guildId"),
                f("pfpClientRenderAttributes"), f("planetId"), f("fleetId")) ] }));
        }
    }
    /* Local first — and almost always last.
     *
     * The whole galaxy's names are in the Comms directory (every guild's
     * roster, restored from disk at launch, refreshed every fifteen
     * minutes), and the perception snapshot knows each player's planet and
     * fleet. So `record jpeg` is a scan of a few thousand strings, not the
     * guild API's search plus six chain reads that made it feel broken. The
     * network path below is only for a directory that is still empty. */
    let local = crate::matrix::directory::search(q, 12);
    if !local.is_empty() {
        let rows: Vec<Value> = local
            .into_iter()
            .map(|(id, ident)| {
                let (planet, fleet) = crate::mcp::perception::with_snapshot(|s| {
                    s.players.get(&id).map(|p| {
                        let t = |k: &str| p.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
                        (t("planetId"), t("fleetId"))
                    })
                })
                .flatten()
                .unwrap_or_default();
                fn some(s: &str) -> Option<&str> {
                    if s.is_empty() { None } else { Some(s) }
                }
                hit(
                    &id,
                    some(&ident.username),
                    some(&ident.guild_id),
                    ident.pfp_attrs.as_deref(),
                    some(&planet),
                    some(&fleet),
                )
            })
            .collect();
        // Keep the directory fresh without making this search wait for it.
        tokio::spawn(crate::matrix::directory::ensure_fresh());
        return Ok(json!({ "results": rows }));
    }
    /* ONE shape out of both branches.
     *
     * The guild API's search DTO keys the player as `id`, while the chain
     * branch above knows it as `player_id` — so the window was reading
     * `r.player_id || r.id` and papering over two different records. Anything
     * only ONE branch carries (the guild id, the planet and fleet a lookup
     * needs to offer its map buttons) then existed on some rows and not
     * others, depending on how you had searched. Normalised here so the
     * window has one record to read.
     */
    let found = client.guild.player_search(q, None).await?;
    let mut rows: Vec<Value> = found
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .filter_map(|r| {
            let g = |k: &str| r.get(k).and_then(|v| v.as_str()).filter(|s| !s.is_empty());
            let id = g("id").or_else(|| g("player_id"))?;
            Some(hit(
                id,
                g("username"),
                g("guild_id"),
                g("pfp_client_render_attributes"),
                g("planet_id"),
                g("fleet_id"),
            ))
        })
        .collect();
    /* The name search is the PAY-RECIPIENT picker (`/player/transfer/search`)
     * and carries an id, a name and a portrait — it has no reason to know a
     * planet or a fleet, and it does not. So `planet jpeg` in the palette
     * found JPEG and then had nothing to resolve the planet TO, silently.
     *
     * The id branch above already asks the chain, which knows all three. Do
     * the same for a name's hits, only where the DTO left a hole, and only for
     * as many as the palette will show — six reads, not a page of them. */
    const ENRICH: usize = 6;
    for row in rows.iter_mut().take(ENRICH) {
        if !needs_objects(row) {
            continue;
        }
        let id = row.get("player_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if id.is_empty() {
            continue;
        }
        if let Ok(entity) = client.query_entity("player", &id).await {
            fill_objects_from_entity(row, &entity);
        }
    }
    Ok(json!({ "results": rows }))
}

/// Does this hit still lack the objects a lookup needs to offer its doors?
fn needs_objects(row: &Value) -> bool {
    ["planet_id", "fleet_id", "guild_id"]
        .iter()
        .any(|k| row.get(k).and_then(|v| v.as_str()).map_or(true, |s| s.is_empty()))
}

/// Fill a search hit's planet / fleet / guild from the chain's player entity.
///
/// The entity keys are camelCase under a nested `Player` (`planetId`), the
/// hit's are snake_case at the top (`planet_id`) — the exact kind of rename
/// that reads as "worked, then didn't". Only holes are filled: a value the
/// DTO did supply is never overwritten by the chain's.
fn fill_objects_from_entity(row: &mut Value, entity: &Value) {
    let p = entity.get("Player").unwrap_or(entity);
    for (theirs, ours) in [("planetId", "planet_id"), ("fleetId", "fleet_id"), ("guildId", "guild_id")] {
        let have = row.get(ours).and_then(|v| v.as_str()).map_or(false, |s| !s.is_empty());
        if have {
            continue;
        }
        if let Some(v) = p.get(theirs).and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            row[ours] = json!(v);
        }
    }
}

#[cfg(test)]
mod player_search_tests {
    use super::*;

    #[test]
    fn a_profile_carries_alpha_or_says_nothing() {
        let bare = || json!({ "Player": { "id": "1-1" }, "gridAttributes": {} });
        let mut v = bare();
        put_alpha(&mut v, Some(242_291_039_988));
        assert_eq!(v["playerInventory"]["rocks"], json!({ "denom": "ualpha", "amount": "242291039988" }));
        let mut v = bare();
        put_alpha(&mut v, None);
        assert!(v.get("playerInventory").is_none(), "unread is not zero");
        let mut v = json!({ "playerInventory": { "rocks": { "denom": "ualpha", "amount": "7" } } });
        put_alpha(&mut v, Some(9));
        assert_eq!(v["playerInventory"]["rocks"]["amount"], "7", "the chain's own record stands");
    }


    /// `planet jpeg` found JPEG and then had nothing to resolve the planet
    /// to. The pay-recipient DTO has no planet; the chain entity does, under
    /// a different key and a nested object.
    #[test]
    fn a_name_hit_learns_its_objects_from_the_chain() {
        let mut row = json!({ "player_id": "1-61", "username": "JPEG", "planet_id": null, "fleet_id": null, "guild_id": null });
        assert!(needs_objects(&row));
        let entity = json!({ "Player": { "id": "1-61", "planetId": "2-9462", "fleetId": "9-61", "guildId": "0-1", "name": "JPEG" } });
        fill_objects_from_entity(&mut row, &entity);
        assert_eq!(row["planet_id"], "2-9462");
        assert_eq!(row["fleet_id"], "9-61");
        assert_eq!(row["guild_id"], "0-1");
        assert!(!needs_objects(&row));
    }

    /// A value the DTO DID supply is the DTO's; the chain only fills holes.
    #[test]
    fn what_the_search_already_knew_is_kept() {
        let mut row = json!({ "player_id": "1-61", "planet_id": "2-1", "fleet_id": null, "guild_id": null });
        fill_objects_from_entity(&mut row, &json!({ "Player": { "planetId": "2-9462", "fleetId": "9-61" } }));
        assert_eq!(row["planet_id"], "2-1");
        assert_eq!(row["fleet_id"], "9-61");
    }

    /// An entity that answers with empty strings fills nothing — an empty
    /// planet id is a hole, not a planet.
    #[test]
    fn an_empty_answer_is_not_an_answer() {
        let mut row = json!({ "player_id": "1-61", "planet_id": null, "fleet_id": null, "guild_id": null });
        fill_objects_from_entity(&mut row, &json!({ "Player": { "planetId": "", "fleetId": "" } }));
        assert!(row["planet_id"].is_null());
        assert!(needs_objects(&row));
    }
}

// ── ENERGY ───────────────────────────────────────────────────────────────────

/// Guild power (3 live LCD reads) + per-player supply/demand margins computed
/// from the roster cache (free). Margin: supply = personal capacity + the
/// substation per-connection share; demand = load + structsLoad.
#[tauri::command]
pub async fn mcp_energy() -> Result<Value, String> {
    let guild_id = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.guild_id.clone())
        .unwrap_or(None)
        .filter(|s| !s.is_empty())
        .ok_or("no guild synced yet")?;
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let gp = crate::mcp::guild_power::resolve_guild_power(&client, &guild_id).await?;

    let conn_cap = gp.sub_connection_capacity;
    let mut players: Vec<Value> = roster_cache::all_rows()
        .into_iter()
        .map(|r| {
            let supply = r.capacity + conn_cap;
            let demand = r.load + r.structs_load;
            let margin_pct = if supply > 0.0 { (1.0 - demand / supply) * 100.0 } else { 0.0 };
            json!({
                "player_id": r.player_id,
                "name": r.name,
                "role": r.role,
                "load_mw": demand,
                "capacity_mw": supply,
                "margin_pct": margin_pct,
                "ok": supply > 0.0 && margin_pct >= 15.0,
                "err": r.err,
            })
        })
        .collect();
    // Worst margins first — the page is a triage list.
    players.sort_by(|a, b| {
        let ma = a.get("margin_pct").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let mb = b.get("margin_pct").and_then(|v| v.as_f64()).unwrap_or(0.0);
        ma.total_cmp(&mb)
    });

    Ok(json!({
        "guild": {
            "guild_id": gp.guild_id,
            "reactor_id": gp.reactor_id,
            "reactor_owner": gp.reactor_owner,
            "reactor_fuel_mw": gp.reactor_fuel,
            "reactor_capacity_mw": gp.reactor_capacity,
            "reactor_commission": gp.reactor_commission,
            "substation_id": gp.substation_id,
            "substation_owner": gp.substation_owner,
            "sub_capacity_mw": gp.sub_capacity,
            "sub_load_mw": gp.sub_load,
            "sub_usable_mw": gp.available(),
            "sub_connection_capacity_mw": gp.sub_connection_capacity,
            "sub_connection_count": gp.sub_connection_count,
            "sub_connection_max_mw": gp.sub_connection_max,
            "share_if_one_more_mw": gp.share_if_one_more,
            "supportable_more": gp.supportable_more,
        },
        "players": players,
        "min_draw_mw": crate::mcp::guild_power::MIN_PLAYER_DRAW_MW,
        "roster_refreshed_at_ms": roster_cache::refreshed_at_ms(),
    }))
}

// ── WORK ─────────────────────────────────────────────────────────────────────

/// PoW queue detail + loop health + tx ledger summary + hash config — the
/// "what is the machine doing" page. Registry reads are in-memory; telemetry
/// reads run on the blocking pool (SQLite).
#[tauri::command]
pub async fn mcp_work(registry: tauri::State<'_, Arc<TaskRegistry>>, proof_tasks_only: Option<bool>) -> Result<Value, String> {
    if proof_tasks_only == Some(true) { return Ok(proof_queue(registry.inner())); }
    mcp_work_impl(registry.inner()).await
}

/// What a proof still asks for. `work`: hashes it costs on average now.
/// `by_secs`: seconds from now by which it lands half the time and nine times
/// in ten, for one being ground (`null` before its speed is known). `opens` and
/// `eases` are heights: where the chain first takes it, and where a build's or
/// raid's price next halves, as `[height, hashes]`, ahead of now only. A daily
/// step has `step` and the second its day ends (`deadline`). Pure but for the
/// kept curve.
fn ahead_of(s: &crate::hasher::types::TaskStateSnapshot, block_ms: f64) -> Value {
    use crate::hasher::{job::Pricing, work};
    const QS: [f64; 2] = [0.5, 0.9];
    let Some(pricing) = s.pricing else { return json!({}) };
    let height = s.block_start + s.age();
    let work = pricing.expected_hashes(s.block_start, height);
    let per_ms = if s.status == "running" { s.estimated_hashrate } else { 0.0 };
    let by = |secs: Vec<Option<f64>>| (per_ms > 0.0 && !s.result_exists).then_some(secs);
    let (by_secs, eases) = match pricing {
        Pricing::Daily { .. } | Pricing::Sale { .. } => (by(QS.iter().map(|q| Some(-(1.0 - q).ln() * work / per_ms / 1000.0).filter(|v| v.is_finite())).collect()), None),
        Pricing::Timed { range } => {
            let at = work::landing_heights(range, s.block_start, height, per_ms * block_ms, &QS);
            let secs = at.into_iter().map(|h| h.map(|h| h.saturating_sub(height) as f64 * block_ms / 1000.0)).collect();
            let eases: Vec<(u64, u64)> = work::bit_ages(range).iter().map(|(b, a)| (s.block_start + a, 1u64 << b)).filter(|(h, _)| *h > height).collect();
            (by(secs), Some(eases))
        }
    };
    json!({
        "work": Some(work).filter(|w| w.is_finite()), "by_secs": by_secs, "eases": eases, "height": height,
        "opens": s.first_legal_height.as_deref().and_then(|h| h.parse::<u64>().ok()), "step": s.step,
        "deadline": s.deadline.as_deref().and_then(|d| d.parse::<u64>().ok()),
        "expires": s.expires_height.as_deref().and_then(|d| d.parse::<u64>().ok()), "blocker": s.submission_blocker,
    })
}

#[cfg(test)]
mod ahead_tests {
    use super::*;
    use crate::hasher::types::{fixtures, TaskHandle};
    use crate::hasher::work;
    use crate::mcp::types::TaskType;

    /// A proof as it stands `age` blocks in, ground at `per_ms` hashes a ms.
    fn at(params: crate::hasher::types::TaskParams, age: u64, per_ms: f64) -> Value {
        let mut s = TaskHandle::new(params).unwrap().snapshot();
        s.block_current_estimated = s.block_start + age;
        s.estimated_hashrate = per_ms;
        s.status = if per_ms > 0.0 { "running" } else { "waiting" }.into();
        ahead_of(&s, 1_500.0)
    }

    #[test]
    fn a_step_costs_the_same_all_day() {
        let (a, b) = (at(fixtures::daily("5-1", 1_000), 3, 100_000.0), at(fixtures::daily("5-1", 1_000), 9_000, 100_000.0));
        assert_eq!(a["work"], b["work"]);
        assert!((a["work"].as_f64().unwrap() / work::PRODUCTION_WORK as f64 - 1.0).abs() < 1e-3);
        // 600M at 100M a second: half land by 4.2 s, nine in ten by 13.8 s.
        assert!((a["by_secs"][0].as_f64().unwrap() - 4.16).abs() < 0.05, "{a}");
        assert!((a["by_secs"][1].as_f64().unwrap() - 13.8).abs() < 0.1, "{a}");
        assert_eq!((a["step"].as_u64(), a["eases"].is_null()), (Some(1), true));
    }

    #[test]
    fn a_build_says_when_it_opens_and_gets_cheaper() {
        let v = at(fixtures::timed(TaskType::Build, "5-2", 1_000, 720), 10, 0.0);
        assert!(v["by_secs"].is_null(), "no speed, no guess");
        let e = v["eases"].as_array().unwrap();
        assert_eq!(e[0][0], v["opens"], "the first price is the one it opens at");
        assert!(e.windows(2).all(|w| w[0][0].as_u64() < w[1][0].as_u64() && w[0][1].as_u64() > w[1][1].as_u64()));
        let late = at(fixtures::timed(TaskType::Build, "5-2", 1_000, 720), 900, 1.0);
        assert!(late["eases"].as_array().unwrap().is_empty(), "as easy as it gets");
        assert!(late["by_secs"][0].as_f64().is_some());
    }
}

pub(crate) fn proof_queue(registry: &TaskRegistry) -> Value {
    let mut tasks: Vec<Value> = Vec::new();
    let mut running = 0usize;
    let mut waiting = 0usize;
    let mut completed = 0usize;
    for entry in registry.tasks.iter() {
        let snap = entry.value().snapshot();
        match snap.status.as_str() {
            "running" => running += 1,
            "waiting" | "starting" => waiting += 1,
            "completed" => completed += 1,
            _ => {}
        }
        let mut task = crate::mcp::tools::hasher::task_summary(&snap);
        task["run_id"] = json!(entry.value().run_id.to_string());
        task["target_id"] = json!(snap.target_id);
        task["state_since_ms"] = json!(snap.last_status_change_time);
        if let (Some(t), Some(ahead)) = (task.as_object_mut(), ahead_of(&snap, crate::chain_clock::block_ms()).as_object()) {
            t.extend(ahead.clone());
        }
        tasks.push(task);
    }
    // Running first, then waiting, then done; each group by ETA-ish order.
    let rank = |t: &Value| match t.get("status").and_then(|s| s.as_str()).unwrap_or("") {
        "running" => 0,
        "starting" | "waiting" => 1,
        "completed" => 2,
        _ => 3,
    };
    tasks.sort_by_key(rank);
    json!({ "tasks": tasks, "counts": { "running": running, "waiting": waiting, "completed": completed } })
}

pub async fn mcp_work_impl(registry: &Arc<TaskRegistry>) -> Result<Value, String> {
    let mut queue = proof_queue(registry);

    const HOUR_MS: f64 = 3_600_000.0;
    let (loop_health, tx_summary, pow_stats, pow_recent) = tokio::task::spawn_blocking(|| {
        (
            telemetry::loop_health(HOUR_MS),
            telemetry::tx_summary(HOUR_MS),
            telemetry::pow_stats(24.0 * HOUR_MS),
            telemetry::pow_recent(50),
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    let health_error = loop_health.as_ref().err().cloned();
    let mut health = loop_health.unwrap_or_default();
    for row in &mut health {
        let name = row["loop"].as_str();
        let orders: Vec<_> = crate::mcp::order_book::ORDERS.iter()
            .filter(|order| name.is_some() && order.loop_name == name)
            .map(|order| json!({ "id": order.id, "name": order.name }))
            .collect();
        row["orders"] = json!(orders);
    }

    Ok(json!({
        "tasks": queue["tasks"].take(),
        "counts": queue["counts"].take(),
        "loop_health": health,
        "loop_health_error": health_error,
        "tx_summary": tx_summary.unwrap_or_else(|e| json!({ "error": e })),
        "pow_stats": pow_stats.unwrap_or_else(|e| json!({ "error": e })),
        // The solve record itself, newest first (Work ▸ Finished, one solved proof). Absent when unread.
        "pow_recent": pow_recent.unwrap_or(Value::Null),
        "hash_config": crate::mcp::tools::hasher::hash_config_json(),
        "loops": loops_json(),
    }))
}

fn loops_json() -> Value {
    json!({
        "harvest": auto_harvest::get(),
        "build": auto_build::get(),
        "defend": auto_defend::get(),
        "infuse": auto_infuse::get(),
        "sweep": crate::mcp::auto_sweep::get(),
        "replicate": crate::mcp::auto_replicate::get(),
        "response": crate::mcp::auto_response::get(),
        "raid": crate::mcp::auto_raid::get(),
        "delegation": crate::mcp::delegation::get(),
        "crew_work": crate::mcp::crew_work::get(),
        "crew_submit": crate::mcp::crew_submit::get(),
    })
}

// ── INVENTORY ────────────────────────────────────────────────────────────────
// Balances, the ledger, and (for ualpha only) transfers.
//
// TWO HARD RULES, both of which the chain enforces and this code must not
// invite a player to discover the expensive way:
//
//   1. ORE IS NOT A BANK ASSET. It lives in `gridAttributes.ore`, never in
//      `playerInventory.rocks`, and every send (`MsgVaultSend`, `MsgPlayerSend`)
//      is a bank move — it structurally cannot carry ore. Ore moves by being REFINED into ualpha,
//      or by being seized/forfeited in battle. So ore is read-only here and
//      gets no transfer control at all: not a disabled one, absent.
//   2. Anything whose transferability we have not verified is read-only too.
//      `SENDABLE_DENOMS` is an allow-list, never a free-text denom field.

/// Denoms a player can send (`MsgVaultSend`, or `MsgPlayerSend` from the
/// vault to an outside address).
///
/// `uguild.*` used to be excluded as "observed only in provider/guild flows,
/// so read-only until proven otherwise". It has now been proven, against the
/// production ledger rather than by reasoning about the message type:
///
///   * `uguild.0-5`: 1252 `sent` / 1252 `received`. Matched counts, so the
///     bank is moving them and nothing is being burned.
///   * 11 of those sends ORIGINATED from real player addresses, so the keeper
///     accepts a player as the sender of a guild coin.
///   * 1251 were RECEIVED by real player addresses, so a player account holds
///     them fine.
///
/// The one combination with no precedent is player→player: every
/// player-originated send so far went to a module or guild address. There is
/// no mechanism by which it would differ — `MsgPlayerSend` is a bank send and
/// bank sends do not inspect the pair — but it is worth knowing that this
/// specific path is new.
///
/// Still an ALLOW-LIST, never a free-text denom field: `ualpha.infused` and
/// `ualpha.defusing` appear in the ledger too and are staking states, not
/// spendable balances.
pub const SENDABLE_DENOMS: &[&str] = &["ualpha"];

/// `uguild.<guild id>` — a guild's own token, checked by shape because the set
/// is open: any guild may have one and new guilds appear without a release.
fn is_guild_denom(denom: &str) -> bool {
    denom
        .strip_prefix("uguild.")
        .is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_digit() || c == '-'))
}

/// The chain's rule for where a guild token may land (structsd v0.23.0
/// `GuildBankDenomSendRestriction`, keeper/guild_bank_restriction.go, wired in
/// app.go as a bank send restriction): only a registered player address, a
/// vault, the module account or a provider pool. Anything else is refused on
/// chain as `recipient_not_eligible`, so the preview refuses it first, in
/// those words. `pays_owner` = the destination resolved to a player or guild
/// (paid into its vault); `known_vault` = the address is the vault of an owner
/// this app knows. Alpha is not restricted. Pure.
pub fn guild_token_refusal(denom: &str, to: &str, pays_owner: bool, known_vault: bool) -> Option<String> {
    if !is_guild_denom(denom) || pays_owner || known_vault {
        return None;
    }
    let name = crate::guild_config::denom_registry().get(denom).map(|d| d.display_name.clone()).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| denom.to_string());
    Some(format!(
        "{name} is a guild token: the chain pays it only to a player, a guild or a vault, and {to} is none of those (recipient_not_eligible)"
    ))
}

/// Every address the ledger can name: each held player's signing address (the
/// `addresses_map` labels, `Name (1-N)`), and its VAULT. Since v0.22 balances
/// live in vaults, so a sweep arrives FROM a replicant's vault: without these
/// the ledger's counterparties are 3,000 strangers. Pure.
pub fn with_vault_names(mut names: std::collections::HashMap<String, String>) -> std::collections::HashMap<String, String> {
    let vaults: Vec<(String, String)> = names
        .values()
        .filter_map(|label| {
            let id = label.rsplit_once(" (")?.1.strip_suffix(')')?;
            crate::mcp::send_guard::validate_owner_id("player", id).ok()?;
            Some((crate::mcp::recipient::vault_address(id)?, label.clone()))
        })
        .collect();
    for (vault, label) in vaults {
        names.entry(vault).or_insert(label);
    }
    names
}

pub fn is_sendable(denom: &str) -> bool {
    SENDABLE_DENOMS.contains(&denom) || is_guild_denom(denom)
}

/// Every denom of `known` that [`is_sendable`] allows, Alpha first, each once.
pub fn sendable_list<'a>(known: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut out: Vec<String> = SENDABLE_DENOMS.iter().map(|d| d.to_string()).collect();
    let mut rest: Vec<String> = known.into_iter().filter(|d| is_sendable(d) && !SENDABLE_DENOMS.contains(d)).map(String::from).collect();
    rest.sort();
    rest.dedup();
    out.extend(rest);
    out
}

fn matches_primary_reference(requested: &str, id: &str, address: &str) -> bool {
    matches!(requested, "" | "primary" | "0") || requested == id || requested == address
}

/// Resolve a player reference (index, address, player id, or "primary") to
/// `(player_id, index, name, address)`.
fn resolve_player(player: &str) -> Result<(String, Option<u32>, String, String), String> {
    let reg = crate::mcp::virtual_players::REGISTRY
        .read()
        .unwrap_or_else(|e| e.into_inner());
    if !player.is_empty() && player != "primary" {
        if let Some(p) = reg.find(player) {
            return Ok((
                p.player_id.clone().unwrap_or_default(),
                Some(p.index),
                p.name.clone(),
                p.address.clone(),
            ));
        }
    }
    let (pid, addr, pname) = crate::game_state::GAME_STATE
        .read()
        .map(|g| {
            (
                g.player_id.clone().unwrap_or_default(),
                g.wallet_address.clone().unwrap_or_default(),
                g.player_name.clone().unwrap_or_default(),
            )
        })
        .unwrap_or_default();
    if addr.is_empty() {
        return Err("no wallet address known yet — is the game window signed in?".into());
    }
    if !matches_primary_reference(player, &pid, &addr) {
        return Err(format!("Player {player} is not held by the active account."));
    }
    // "primary" is a ROLE, not a callsign. Returned as the name it reached the
    // UI as one, and the Pay card drew the payer as a person called "primary"
    // — the account has a name, and every other card shows it.
    let name = if pname.trim().is_empty() {
        // The roster row carries the chain's name for the primary.
        crate::mcp::roster_cache::get_row(&pid)
            .map(|r| r.name)
            .filter(|n| !n.trim().is_empty() && n != "primary")
            .unwrap_or_else(|| "primary".to_string())
    } else {
        pname
    };
    Ok((pid, None, name, addr))
}

/// Balances for one player (default: the primary), plus the denom registry the
/// UI needs to name them, plus the team-wide totals the roster cache already
/// holds for free.
#[tauri::command]
pub async fn mcp_inventory(player: Option<String>) -> Result<Value, String> {
    let who = player.unwrap_or_else(|| "primary".into());
    let (player_id, index, name, address) = resolve_player(&who)?;

    let client = crate::mcp::cosmos_client::CosmosClient::new();
    // Bank coins: ualpha AND every uguild.<id>. Since v0.22 they live in the
    // player's VAULT; a signing address keeps only "retained" coins, which are
    // listed separately and are not spendable from here.
    let vault_address = if player_id.is_empty() {
        None
    } else {
        client.vault(&player_id).await.ok().map(|(a, _)| a)
    };
    let (balances, bank_err) = match &vault_address {
        Some(v) => match client.bank_balances(v).await {
            Ok(b) => (b, None),
            Err(e) => (vec![], Some(e)),
        },
        None => (vec![], Some(format!("no vault known for {}", if player_id.is_empty() { "this player" } else { &player_id }))),
    };
    let retained = client.bank_balances(&address).await.unwrap_or_default();

    // Ore is NOT in the bank — it is a planet grid attribute — so it is fetched
    // separately and marked read-only.
    let ore = if player_id.is_empty() {
        None
    } else {
        // A grid attribute: the trusted snapshot answers it (frames are
        // absolute), the chain only when it cannot.
        client
            .entity("player", &player_id)
            .await
            .ok()
            .and_then(|p| {
                p.get("gridAttributes")
                    .and_then(|g| g.get("ore"))
                    .and_then(|o| match o {
                        Value::String(s) => s.parse::<f64>().ok(),
                        other => other.as_f64(),
                    })
            })
    };

    let registry = crate::guild_config::denom_registry();
    let mut assets: Vec<Value> = balances
        .iter()
        .map(|c| {
            let denom = c.get("denom").and_then(|d| d.as_str()).unwrap_or("").to_string();
            let amount = c
                .get("amount")
                .and_then(|a| a.as_str())
                .and_then(|a| a.parse::<f64>().ok())
                .unwrap_or(0.0);
            let info = registry.get(&denom);
            json!({
                "denom": denom,
                "amount": amount,
                "amount_exact": c.get("amount").and_then(Value::as_str),
                "sendable": is_sendable(&denom),
                "base_name": info.map(|i| i.base_name.clone()),
                "display_name": info.map(|i| i.display_name.clone()),
                "exponent": info.map(|i| i.exponent).unwrap_or(0),
                "guild_id": info.map(|i| i.guild_id.clone()),
                "guild_tag": info.map(|i| i.guild_tag.clone()),
            })
        })
        .collect();
    for c in &retained {
        let denom = c.get("denom").and_then(|d| d.as_str()).unwrap_or("").to_string();
        let amount = c.get("amount").and_then(|a| a.as_str()).and_then(|a| a.parse::<f64>().ok()).unwrap_or(0.0);
        if amount <= 0.0 {
            continue;
        }
        let info = registry.get(&denom);
        assets.push(json!({
            "denom": denom,
            "amount": amount,
                "amount_exact": c.get("amount").and_then(Value::as_str),
            "sendable": false,
            "retained": true,
            "base_name": info.map(|i| i.base_name.clone()),
            "display_name": info.map(|i| i.display_name.clone()),
            "exponent": info.map(|i| i.exponent).unwrap_or(0),
            "guild_id": info.map(|i| i.guild_id.clone()),
            "guild_tag": info.map(|i| i.guild_tag.clone()),
        }));
    }
    if let Some(o) = ore {
        assets.push(json!({
            "denom": "ore",
            "amount": o,
            "sendable": false,
            "display_name": "Ore",
            "base_name": "g",
            "exponent": 0,
            // Said in the payload, not just in a tooltip, so every surface
            // that renders this row gets the same explanation.
            "note": "not transferable — ore only moves by refining it into Alpha, or by being seized in battle",
        }));
    }

    // Team totals: free, already swept, and the reason to have a per-player
    // filter at all.
    let rows = roster_cache::all_rows();
    let team_alpha: f64 = rows.iter().map(|r| r.alpha_ualpha).sum();
    let team_ore: f64 = rows.iter().map(|r| r.ore).sum();

    // The portrait, so a window can show WHO is paying rather than a word.
    // Read from the roster cache, which already holds every player's
    // on-chain `pfpClientRenderAttributes`; absent is fine and renders as the
    // game's placeholder.
    let pfp_attrs = roster_cache::all_rows()
        .into_iter()
        .find(|r| r.player_id == player_id)
        .and_then(|r| r.pfp_attrs);
    Ok(json!({
        "player": {
            "player_id": player_id, "index": index, "name": name,
            "address": address, "vault_address": vault_address, "pfp_attrs": pfp_attrs,
        },
        "assets": assets,
        "bank_error": bank_err,
        "team": { "players": rows.len(), "alpha_ualpha": team_alpha, "ore": team_ore },
        // One rule ([`is_sendable`]) for the list and for every asset row: Alpha
        // and any guild token. The list names the ones this holder could send.
        "sendable_denoms": sendable_list(registry.keys().map(String::as_str).chain(balances.iter().filter_map(|c| c.get("denom").and_then(|d| d.as_str())))),
        "denoms": registry,
        "roster_refreshed_at_ms": roster_cache::refreshed_at_ms(),
    }))
}

/// Coins still sitting at a player's SIGNING key since v0.22 moved liquid
/// balances into vaults ("retained"): spendable amounts only — locked vesting
/// coins cannot move — and only denoms this app may send.
async fn retained_coins(client: &crate::mcp::cosmos_client::CosmosClient, address: &str) -> Result<Vec<(String, u128)>, String> {
    let v = client.lcd_get(&format!("/cosmos/bank/v1beta1/spendable_balances/{address}?pagination.limit=200")).await?;
    Ok(v.get("balances")
        .and_then(|b| b.as_array())
        .map(|coins| {
            coins
                .iter()
                .filter_map(|c| {
                    let denom = c.get("denom")?.as_str()?.to_string();
                    let amount: u128 = c.get("amount")?.as_str()?.parse().ok()?;
                    (amount > 0 && is_sendable(&denom)).then_some((denom, amount))
                })
                .collect()
        })
        .unwrap_or_default())
}

/// What collecting a player's retained coins would move: from the signing
/// key to that player's own vault.
#[tauri::command]
pub async fn mcp_collect_retained_preview(player: Option<String>) -> Result<Value, String> {
    let who = player.unwrap_or_else(|| "primary".into());
    let (player_id, index, name, address) = resolve_player(&who)?;
    if player_id.is_empty() {
        return Err("this player has no on-chain id yet".into());
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let coins = retained_coins(&client, &address).await?;
    let (vault, _) = client.vault(&player_id).await?;
    let mut problems = Vec::new();
    if coins.is_empty() {
        problems.push("nothing retained at this key".to_string());
    }
    if let Some(why) = crate::mcp::send_guard::signer_lacks(&address, crate::mcp::send_guard::perm::TOKEN_TRANSFER, "token-transfer").await {
        problems.push(why);
    }
    Ok(json!({
        "ok": problems.is_empty(),
        "problems": problems,
        "player": { "player_id": player_id, "index": index, "name": name, "address": address },
        "vault_address": vault,
        "coins": coins.iter().map(|(d, a)| json!({ "denom": d, "amount": a.to_string() })).collect::<Vec<_>>(),
    }))
}

/// Move every retained coin at the signing key into the player's vault, in
/// one `MsgPlayerSend` (the same transfer the v0.22 webapp prepends to a
/// spend). Board-gated; re-reads before it signs.
#[tauri::command]
pub async fn mcp_collect_retained(app: tauri::AppHandle, window: tauri::WebviewWindow, player: Option<String>) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_collect_retained_impl(app, player).await
}

pub async fn mcp_collect_retained_impl(app: tauri::AppHandle, player: Option<String>) -> Result<Value, String> {
    let preview = mcp_collect_retained_preview(player).await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let why: Vec<&str> = preview["problems"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
        return Err(format!("refused: {}", why.join("; ")));
    }
    let from = preview["player"]["address"].as_str().unwrap_or("").to_string();
    let vault = preview["vault_address"].as_str().unwrap_or("").to_string();
    let coins = preview["coins"].clone();
    let total: u128 = coins.as_array().map(|c| c.iter().filter_map(|x| x["amount"].as_str()?.parse::<u128>().ok()).sum()).unwrap_or(0);
    crate::mcp::send_guard::validate_send(&from, &vault, &total.to_string()).map_err(|e| format!("refused: {e}"))?;
    let payload = json!({ "fromAddress": from, "toAddress": vault, "amount": coins });
    let index = preview["player"]["index"].as_u64().map(|i| i as u32).unwrap_or(0);
    let who = preview["player"]["name"].as_str().unwrap_or("a player").to_string();
    let who_id = preview["player"]["player_id"].as_str().unwrap_or("").to_string();
    let res = feed::reported(
        "Collect",
        feed::Severity::Notice,
        crate::mcp::tx_retry::sign_once(&app, index, "/structs.structs.MsgPlayerSend", payload, "board:collect_retained"),
        |_| transfer_line(format!("moved retained balances of {who} into the vault"), &who_id),
    )
    .await?;
    Ok(json!({ "ok": true, "moved": preview["coins"], "tx": res.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("(pending)") }))
}

/// A page of the durable Guild-API ledger for one player. This reaches back
/// further than the app has been running — the GRASS inventory stream is the
/// live tail on top of it, not the system of record.
#[tauri::command]
pub async fn mcp_inventory_history(player: Option<String>, page: Option<u32>) -> Result<Value, String> {
    let who = player.unwrap_or_else(|| "primary".into());
    let (player_id, _index, name, address) = resolve_player(&who)?;
    let page = page.unwrap_or(1).max(1);
    let client = crate::mcp::cosmos_client::CosmosClient::new();

    // Prefer the player-keyed endpoint; fall back to the address one for a
    // player that has no on-chain id yet.
    let res = if player_id.is_empty() {
        client.guild.ledger_by_address(&address, page).await
    } else {
        client.guild.ledger_by_player(&player_id, page).await
    };
    let page_data = res.map_err(|e| format!("ledger unavailable: {e}"))?;

    let registry = crate::guild_config::denom_registry();
    // Normalise every row to ONE convention: base units, the same thing bank
    // balances and `alpha_ualpha` are in.
    //
    // The sources disagree. GRASS inventory events carry BOTH `amount_p` (the
    // precise base-unit value) and `amount` (that value FLOORED to display
    // units — 98 800 000 uguild.0-5 is published as `amount: 98`, losing the
    // .8). The Guild-API ledger ships only the lossy `amount`. Handing those
    // two straight to the UI is how a 2-Alpha sweep credit rendered as "0":
    // the display number was divided by 10^6 a second time.
    //
    // So: prefer `amount_p`; otherwise scale `amount` back up and mark the row
    // `precise: false` so the UI can say the value is approximate rather than
    // quietly claiming a precision the ledger never gave us.
    let rows: Vec<Value> = page_data
        .items
        .into_iter()
        .map(|mut r| {
            let denom = r.get("denom").and_then(|d| d.as_str()).unwrap_or("");
            let exp = registry.get(denom).map(|i| i.exponent).unwrap_or(0);
            let num = |v: Option<&Value>| -> Option<f64> {
                match v? {
                    Value::String(s) => s.parse::<f64>().ok(),
                    other => other.as_f64(),
                }
            };
            let (base, precise) = match num(r.get("amount_p")) {
                Some(p) => (p, true),
                None => (
                    num(r.get("amount")).unwrap_or(0.0) * 10f64.powi(exp as i32),
                    exp == 0,
                ),
            };
            if let Some(obj) = r.as_object_mut() {
                obj.insert("amount_base".into(), json!(base));
                obj.insert("precise".into(), json!(precise));
            }
            r
        })
        .collect();

    Ok(json!({
        "player": { "player_id": player_id, "name": name, "address": address },
        "rows": rows,
        "page": page_data.page,
        "has_more": page_data.has_more,
        "addresses": with_vault_names(crate::mcp::enrich::addresses_map()),
        "denoms": registry,
    }))
}

/// Dry-run a transfer. ALWAYS called before a send: it names the sender,
/// resolves the destination against the roster, and says plainly when the
/// destination is an address we do not know.
#[tauri::command]
pub async fn mcp_transfer_preview(
    from: Option<String>,
    to: String,
    denom: String,
    amount: f64,
) -> Result<Value, String> {
    let who = from.unwrap_or_else(|| "primary".into());
    let (player_id, index, name, address) = resolve_player(&who)?;

    let mut problems: Vec<String> = Vec::new();
    if !is_sendable(&denom) {
        problems.push(format!(
            "{denom} cannot be sent from here — only {} may be transferred",
            SENDABLE_DENOMS.join(", ")
        ));
    }
    let to = to.trim().to_string();
    if !(amount > 0.0) {
        problems.push("amount must be greater than zero".into());
    }
    if player_id.is_empty() {
        problems.push("the sender has no on-chain player id yet".into());
    }

    // Where is it going? A player or guild (by id, or by a player's registered
    // address) is paid vault→vault; an outside address, or a registered one
    // asked for by itself (`exact:`), from the sender's vault with a bank send.
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let dest = match resolve_destination(&client, &to).await {
        Ok(d) => Some(d),
        Err(e) => {
            problems.push(e);
            None
        }
    };
    if let Some(Destination::Owner(owner)) = &dest {
        if *owner == player_id {
            problems.push("destination is the sender's own vault".into());
        }
    }
    // A guild token only lands where the chain lets it (`guild_token_refusal`).
    if let Some(Destination::Address { addr, holder }) = &dest {
        if is_guild_denom(&denom) {
            let mut owners: Vec<String> = crate::matrix::directory::all().into_iter().map(|(id, _)| id).collect();
            owners.extend(crate::mcp::roster_cache::all_rows().into_iter().map(|r| r.player_id));
            if let Ok(gs) = crate::guild_directory::guild_listings().await {
                owners.extend(gs.into_iter().map(|g| g.id));
            }
            let known_vault = crate::mcp::recipient::vault_owner(addr, owners.iter().map(String::as_str)).is_some();
            if let Some(why) = guild_token_refusal(&denom, addr, holder.is_some(), known_vault) {
                problems.push(why);
            }
        }
    }

    // Who is on the other end? Named by owner id for a player — a bech32
    // string is not a person.
    let to_owner_id = match &dest {
        Some(Destination::Owner(owner)) => Some(owner.clone()),
        _ => None,
    };
    let recipient_id = match &dest {
        Some(Destination::Address { holder, .. }) => holder.clone(),
        _ => to_owner_id.clone(),
    };
    // The bare address from here on: `exact:` is how it was asked for.
    let to = match &dest {
        Some(Destination::Address { addr, .. }) => addr.clone(),
        _ => to,
    };
    let recipient_row = recipient_id.as_ref().and_then(|pid| roster_cache::get_row(pid));
    let recipient = match (&dest, &recipient_row) {
        (_, Some(r)) => Some(r.chain_name.clone().unwrap_or_else(|| r.name.clone())),
        (Some(Destination::Owner(owner)), None) => Some(
            crate::mcp::enrich::addresses_map()
                .get(&to)
                .cloned()
                .unwrap_or_else(|| owner.clone()),
        ),
        _ => None,
    };
    let recipient_pfp = recipient_row.and_then(|r| r.pfp_attrs);

    // Can they afford it? Liquid balances live in the sender's VAULT (v0.22).
    let mut vault_address = None;
    let mut balance = 0.0;
    if !player_id.is_empty() {
        match client.vault(&player_id).await {
            Ok((vault, provisioned)) => {
                if matches!(dest, Some(Destination::Address { .. })) && !provisioned {
                    problems.push("the sender's vault is not provisioned — pay a player instead".into());
                }
                balance = coin_amount(&client.bank_balances(&vault).await.unwrap_or_default(), &denom);
                vault_address = Some(vault);
            }
            Err(e) => problems.push(format!("could not read the sender's vault: {e}")),
        }
    }
    if amount > balance {
        problems.push(format!("balance is {balance} {denom}, short by {}", amount - balance));
    }
    // v0.22: the key that signs must itself hold token-transfer.
    if let Some(why) = crate::mcp::send_guard::signer_lacks(
        &address,
        crate::mcp::send_guard::perm::TOKEN_TRANSFER,
        "token-transfer",
    )
    .await
    {
        problems.push(why);
    }

    let registry = crate::guild_config::denom_registry();
    let info = registry.get(&denom);
    Ok(json!({
        "ok": problems.is_empty(),
        "problems": problems,
        "from": {
            "player_id": player_id, "index": index, "name": name,
            "address": address, "vault_address": vault_address,
        },
        "to": to,
        // Set only when the owner's VAULT is paid (`send_msg_of` reads it).
        "to_owner_id": to_owner_id,
        // null here is the point: an unrecognised destination must be shown as
        // an external address, not silently rendered as if it were a teammate.
        "recipient": recipient,
        "recipient_pfp": recipient_pfp,
        "recipient_id": recipient_id,
        "denom": denom,
        "amount": amount,
        "balance": balance,
        "denom_info": info,
        "route": if index.is_some() { "vplayer key" } else { "device key" },
    }))
}

/// Where a payment lands.
enum Destination {
    /// A player or guild — paid vault→vault with `MsgVaultSend`.
    Owner(String),
    /// An address paid itself, from the sender's vault with `MsgPlayerSend`,
    /// exactly as the v0.22 webapp does: one no player has registered, or a
    /// player's own (`holder`) when it was asked for as `exact:`.
    Address { addr: String, holder: Option<String> },
}

async fn resolve_destination(
    client: &crate::mcp::cosmos_client::CosmosClient,
    to: &str,
) -> Result<Destination, String> {
    if crate::mcp::send_guard::validate_owner_id("recipient", to).is_ok() {
        return crate::mcp::send_guard::resolve_recipient_owner(to).await.map(Destination::Owner);
    }
    let exact = crate::mcp::send_guard::exact_address(to);
    let to = exact.unwrap_or(to);
    crate::mcp::send_guard::validate_addr("destination", to)?;
    match client.address_player(to).await {
        Ok(Some(owner)) if exact.is_none() => Ok(Destination::Owner(owner)),
        Ok(holder) => Ok(Destination::Address { addr: to.to_string(), holder }),
        Err(e) => Err(format!("could not look up {to} on chain: {e}")),
    }
}

/// The amount of `denom` in a bank `balances` array, or 0.
fn coin_amount(balances: &[Value], denom: &str) -> f64 {
    balances
        .iter()
        .find(|c| c.get("denom").and_then(|d| d.as_str()) == Some(denom))
        .and_then(|c| c.get("amount").and_then(|a| a.as_str()))
        .and_then(|a| a.parse::<f64>().ok())
        .unwrap_or(0.0)
}

/// Execute a transfer. Board-only, and it re-runs the preview server-side so a
/// stale or hand-crafted client payload cannot skip the gates.
#[tauri::command]
pub async fn mcp_transfer_execute(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    from: Option<String>,
    to: String,
    denom: String,
    amount: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_transfer_execute_impl(app, from, to, denom, amount).await
}

/// Body of `mcp_transfer_execute`, callable without a window (web dashboard;
/// the bearer token there IS the operator authority).
pub async fn mcp_transfer_execute_impl(
    app: tauri::AppHandle,
    from: Option<String>,
    to: String,
    denom: String,
    amount: f64,
) -> Result<Value, String> {
    let preview = mcp_transfer_preview(from.clone(), to.clone(), denom.clone(), amount).await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let why = preview
            .get("problems")
            .and_then(|p| p.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str())
                    .collect::<Vec<_>>()
                    .join("; ")
            })
            .unwrap_or_default();
        return Err(format!("refused: {why}"));
    }

    let who = from.unwrap_or_else(|| "primary".into());
    let (player_id, index, name, _address) = resolve_player(&who)?;
    let amount_str = format!("{}", amount.round() as i128);

    // Hard gate on the exact strings about to be signed. A player/guild is
    // paid vault→vault; an outside address from the sender's vault.
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let (type_url, payload) = match resolve_destination(&client, &to).await.map_err(|e| format!("refused: {e}"))? {
        Destination::Owner(owner) => (
            "/structs.structs.MsgVaultSend",
            crate::mcp::send_guard::vault_send_payload(&player_id, &owner, &denom, &amount_str)
                .map_err(|e| format!("refused: {e}"))?,
        ),
        Destination::Address { addr, .. } => {
            let (vault, _) = client.vault(&player_id).await.map_err(|e| format!("refused: {e}"))?;
            crate::mcp::send_guard::validate_send(&vault, &addr, &amount_str)
                .map_err(|e| format!("refused: {e}"))?;
            (
                "/structs.structs.MsgPlayerSend",
                json!({
                    "fromAddress": vault,
                    "toAddress": addr,
                    "amount": [{ "denom": denom, "amount": amount_str }],
                }),
            )
        }
    };

    let holder = preview["recipient_id"].as_str();
    let sent_words = format!("sent {} from {name} to {}", crate::mcp::ticket_acts::amount_words(&denom, amount_str.parse::<f64>().unwrap_or(0.0)), crate::mcp::send_guard::recipient_words(&to, holder));
    let result = feed::reported("Send", feed::Severity::Important, async { match index {
        // A vplayer signs through the same bridge every loop uses.
        Some(i) => crate::mcp::tx_retry::sign_with_retry(&app, i, type_url, payload, "board:transfer").await,
        // The primary signs with the device key (HD index 0 — a registered key
        // of the primary). One attempt: the pinned webapp's queue cannot encode
        // MsgVaultSend, and a payment is never blindly re-sent.
        // A refusal the CHAIN gave is prefixed so a caller that must know can
        // tell it from an outcome nobody heard.
        None => crate::mcp::tx_retry::sign_once_coded(&app, 0, type_url, payload, "board:transfer")
            .await
            .map_err(|(e, code)| if code.is_some() { format!("refused: {e}") } else { e }),
    } }, |_| transfer_line(sent_words.clone(), holder.unwrap_or(&to)).naming(feed::Ref::player(&player_id)))
    .await;

    match result {
        Ok(sent) => {
            let tx = sent
                .get("transactionHash")
                .or_else(|| sent.get("txhash"))
                .and_then(|h| h.as_str())
                .unwrap_or_default()
                .to_string();
            Ok(json!({ "ok": true, "sent": amount_str, "denom": denom, "to": to, "tx": tx }))
        }
        Err(e) => {
            Err(e)
        }
    }
}

// ── ALLOCATIONS ──────────────────────────────────────────────────────────────
// An allocation routes capacity from a SOURCE object (usually you) to a
// DESTINATION (usually a substation). Two facts drive this whole surface:
//
//   * `SetPower` adds the allocation's power to the destination's CAPACITY and
//     to the source's LOAD. Raising an allocation therefore raises YOUR load —
//     it is not free.
//   * If an object's load ever exceeds its capacity the chain runs a brownout
//     (`GridCascade`) and DESTROYS that object's outgoing allocations in
//     creation order, cascading downstream. Over-committing does not merely
//     fail; it tears down the thing you were trying to grow.
//
// So every number here is presented against the headroom it consumes, and a
// change that would exceed capacity is refused rather than signed.

/// Milliwatts per kilowatt — the chain stores power in mW.
const MW_PER_KW: f64 = 1_000_000.0;

fn grid_num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::String(s)) => s.parse::<f64>().unwrap_or(0.0),
        Some(other) => other.as_f64().unwrap_or(0.0),
        None => 0.0,
    }
}

/// One allocation plus everything the UI needs to reason about a change.
async fn allocation_row(client: &crate::mcp::cosmos_client::CosmosClient, id: &str) -> Option<Value> {
    let e = client.infra_entity("allocation", id).await.ok()?;
    let a = e.get("Allocation")?;
    let ga = e.get("gridAttributes");
    Some(json!({
        "id": a.get("id").and_then(|v| v.as_str()).unwrap_or(id),
        "type": a.get("type").and_then(|v| v.as_str()).unwrap_or("static"),
        "source_object_id": a.get("sourceObjectId").and_then(|v| v.as_str()).unwrap_or(""),
        "destination_id": a.get("destinationId").and_then(|v| v.as_str()).unwrap_or(""),
        "controller": a.get("controller").and_then(|v| v.as_str()).unwrap_or(""),
        "creator": a.get("creator").and_then(|v| v.as_str()).unwrap_or(""),
        "locked": a.get("locked").and_then(|v| v.as_bool()).unwrap_or(false),
        "power_mw": grid_num(ga.and_then(|g| g.get("power"))),
    }))
}

/// Keep only the ids present in the chain's own rows, in their given order.
/// Whole-id comparison: `6-5` must not survive on the strength of `6-53`.
fn keep_live(ids: Vec<String>, chain_rows: &[Value]) -> Vec<String> {
    let live: std::collections::HashSet<&str> =
        chain_rows.iter().filter_map(|a| a.get("id").and_then(|v| v.as_str())).collect();
    ids.into_iter().filter(|id| live.contains(id.as_str())).collect()
}

/// The primary's allocations, plus the power budget any change is measured
/// against and the substations a connection could point at.
#[tauri::command]
pub async fn mcp_allocations() -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let (pid, addr, guild_id) = {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        (
            gs.player_id.clone().unwrap_or_default(),
            gs.wallet_address.clone().unwrap_or_default(),
            gs.guild_id.clone().unwrap_or_default(),
        )
    };
    if pid.is_empty() {
        return Err("primary player not synced yet".into());
    }

    // Prefer the indexed Guild API; fall back to the LCD list, which is small
    // today but is a full scan and would not stay cheap.
    let mut ids: Vec<String> = Vec::new();
    if let Ok(page) = client.guild.allocation_by_controller(&pid, 1).await {
        for a in page.items {
            if let Some(id) = a.get("id").and_then(|v| v.as_str()) {
                ids.push(id.to_string());
            }
        }
    }
    // The Guild API keeps rows for allocations the chain has DESTROYED (a
    // brownout, an unpowered source). Left in, each is one doomed read per
    // refresh, forever. The chain's own list says which still exist; if it
    // cannot be read, keep the ids and let the per-id reads decide.
    if !ids.is_empty() {
        if let Ok(live) = client.infra_list("allocation", "Allocation").await {
            ids = keep_live(ids, &live);
        }
    }
    if ids.is_empty() {
        if let Ok(list) = client.list_entities("allocation", None, Some(500)).await {
            let arr = list
                .get("Allocation")
                .or_else(|| list.get("allocation"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            for a in arr {
                let mine = a.get("controller").and_then(|v| v.as_str()) == Some(pid.as_str())
                    || a.get("creator").and_then(|v| v.as_str()) == Some(addr.as_str());
                if mine {
                    if let Some(id) = a.get("id").and_then(|v| v.as_str()) {
                        ids.push(id.to_string());
                    }
                }
            }
        }
    }

    // One read per allocation, run concurrently (capped) for the same reason
    // as the substations below: serial round trips are what made this page
    // slow, not any single endpoint.
    let c = client.clone();
    let mut by_index: Vec<(usize, Value)> = crate::mcp::loop_util::map_concurrent(
        ids.iter().cloned().enumerate().collect::<Vec<_>>(),
        8,
        move |(i, id)| {
            let c = c.clone();
            async move { (i, allocation_row(&c, &id).await) }
        },
    )
    .await
    .into_iter()
    .filter_map(|(i, row)| row.map(|r| (i, r)))
    .collect();
    // Stable order: results arrive as they finish, and the list must not
    // reshuffle between refreshes.
    by_index.sort_by_key(|(i, _)| *i);
    let allocations: Vec<Value> = by_index.into_iter().map(|(_, r)| r).collect();

    // The budget. `load` already INCLUDES the power of these allocations, so a
    // change of +X moves load by +X and headroom by −X.
    let (capacity, load, structs_load, capacity_secondary) =
        match client.query_entity("player", &pid).await {
            Ok(p) => {
                let ga = p.get("gridAttributes");
                (
                    grid_num(ga.and_then(|g| g.get("capacity"))),
                    grid_num(ga.and_then(|g| g.get("load"))),
                    grid_num(ga.and_then(|g| g.get("structsLoad"))),
                    // The share received from the substation we're connected to.
                    grid_num(ga.and_then(|g| g.get("connectionCapacity"))),
                )
            }
            Err(e) => return Err(format!("could not read the primary's power: {e}")),
        };

    // Candidate destinations: EVERY substation on the chain.
    //
    // Connecting an allocation needs no permission from the destination, so
    // any substation is a legal target — including another guild's, which is
    // how power is lent across guilds. Listing only "the guild's plus ones we
    // already feed" left exactly one choice in the Move dropdown and made a
    // legal move look impossible. The galaxy holds a couple of dozen
    // substations, so enumerating them is one cheap paged read.
    let mut subs: Vec<Value> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut add_sub = |id: &str, subs: &mut Vec<Value>, seen: &mut std::collections::HashSet<String>| {
        if id.is_empty() || !seen.insert(id.to_string()) {
            return;
        }
        subs.push(json!({ "id": id }));
    };
    // Ours first so the familiar entries stay at the top of the dropdown.
    for a in &allocations {
        if let Some(d) = a.get("destination_id").and_then(|v| v.as_str()) {
            add_sub(d, &mut subs, &mut seen);
        }
    }
    if !guild_id.is_empty() {
        if let Ok(gp) = crate::mcp::guild_power::resolve_guild_power(&client, &guild_id).await {
            add_sub(&gp.substation_id, &mut subs, &mut seen);
        }
    }
    // Then everything else. A failure here must not break the page — the
    // familiar destinations above are still perfectly usable on their own.
    // Names come from this listing (the per-entity read below doesn't carry
    // one), and "4-10" tells an operator nothing while "Orbital Hydro" does.
    let mut names: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut page_key: Option<String> = None;
    loop {
        let listed = client
            .list_entities("substation", page_key.as_deref(), Some(200))
            .await;
        let Ok(v) = listed else { break };
        if let Some(items) = v.get("Substation").and_then(|x| x.as_array()) {
            for item in items {
                let Some(id) = item.get("id").and_then(|x| x.as_str()) else {
                    continue;
                };
                if let Some(n) = item.get("name").and_then(|x| x.as_str()) {
                    if !n.is_empty() {
                        names.insert(id.to_string(), n.to_string());
                    }
                }
                add_sub(id, &mut subs, &mut seen);
            }
        }
        page_key = v
            .get("pagination")
            .and_then(|p| p.get("next_key"))
            .and_then(|k| k.as_str())
            .filter(|k| !k.is_empty())
            .map(String::from);
        if page_key.is_none() {
            break;
        }
    }
    // Enrich each candidate with what a connection there would actually be
    // worth. CONCURRENTLY: the list read gives names but not grid attributes,
    // so this is one request per substation, and doing them in series made the
    // Power tab take 8–10 s. Individually each read is ~20 ms, but under live
    // loop load the shared connection pool is busy and a queued request waits
    // ~450 ms — so latency here is dominated by the NUMBER of sequential round
    // trips, not by any one endpoint. Fired together, the whole set costs about
    // as much as the slowest single read.
    let ids: Vec<String> = subs
        .iter()
        .map(|s| s.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string())
        .filter(|id| !id.is_empty())
        .collect();
    // `map_concurrent` rather than a raw JoinSet: it CAPS how many reads are
    // in flight. Firing all of them at once would contradict the AIMD limiter
    // the loops obey and could push the very endpoint pressure it exists to
    // avoid — and the substation count is chain-driven, so it can grow.
    let c = client.clone();
    let enriched: std::collections::HashMap<String, (f64, f64, f64, f64, f64)> =
        crate::mcp::loop_util::map_concurrent(ids.clone(), 8, move |id| {
            let c = c.clone();
            async move {
                let nums = match c.infra_entity("substation", &id).await {
                    Ok(v) => {
                        let ga = v.get("gridAttributes");
                        (
                            grid_num(ga.and_then(|g| g.get("capacity"))),
                            grid_num(ga.and_then(|g| g.get("load"))),
                            grid_num(ga.and_then(|g| g.get("connectionCount"))),
                            grid_num(ga.and_then(|g| g.get("connectionCapacity"))),
                            grid_num(ga.and_then(|g| g.get("connectionCapacityMaximum"))),
                        )
                    }
                    // A substation that fails to read still belongs in the
                    // list — it is a legal destination, we just cannot price it.
                    Err(_) => (0.0, 0.0, 0.0, 0.0, 0.0),
                };
                (id, nums)
            }
        })
        .await
        .into_iter()
        .collect();
    // Rebuild in the ORIGINAL order — ours first, then the rest — because that
    // ordering is what the Move dropdown shows.
    let mut substations = Vec::new();
    for id in ids {
        let (cap, ld, conns, conn_cap, conn_max) =
            enriched.get(&id).copied().unwrap_or((0.0, 0.0, 0.0, 0.0, 0.0));
        substations.push(json!({
            "id": id,
            "name": names.get(&id).cloned().unwrap_or_default(),
            "capacity_mw": cap, "load_mw": ld,
            "connection_count": conns, "connection_capacity_mw": conn_cap,
            // v0.23 per-player cap, mW; 0 = unlimited.
            "connection_max_mw": conn_max,
        }));
    }

    // Who each station belongs to and who sits on it (names where known), so a
    // row that feeds one can say whose it is instead of a bare id.
    for row in substations.iter_mut() {
        let id = row.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let who = crate::mcp::substations::station_who(&client, &id).await;
        if let (Some(row), Some(who)) = (row.as_object_mut(), who.as_object()) {
            for (k, v) in who {
                row.insert(k.clone(), v.clone());
            }
        }
    }

    Ok(json!({
        "player_id": pid,
        "allocations": allocations,
        // TWO different numbers, and conflating them is the easy mistake:
        //
        //   allocatable = capacity - load
        //       what you can still route OUT into an allocation.
        //   available   = (capacity + capacitySecondary) - (load + structsLoad)
        //       whether your own structs stay ONLINE.
        //
        // Your structs draw against the second, and the incoming substation
        // share only counts there — it cannot be re-allocated onward.
        // (Verified against structs-ai/knowledge/mechanics/energy.md:44.)
        "budget": {
            "capacity_mw": capacity,
            "load_mw": load,
            "structs_load_mw": structs_load,
            "capacity_secondary_mw": capacity_secondary,
            "allocatable_mw": (capacity - load).max(0.0),
            "available_mw": (capacity + capacity_secondary) - (load + structs_load),
            "online": (load + structs_load) <= (capacity + capacity_secondary),
        },
        "substations": substations,
        "mw_per_kw": MW_PER_KW,
    }))
}

/// Shared guard for anything that raises an allocation's power.
///
/// Returns the reason a change must NOT be signed, or None. Kept pure so the
/// brownout rule is unit-testable — this is the check that stands between a
/// typo and the chain tearing down your allocations.
pub fn power_change_refusal(
    new_power_mw: f64,
    current_power_mw: f64,
    capacity_mw: f64,
    load_mw: f64,
) -> Option<String> {
    if !new_power_mw.is_finite() || new_power_mw < 0.0 {
        return Some("power must be zero or more".into());
    }
    // load already includes current_power, so the delta is what moves it.
    let projected_load = load_mw - current_power_mw + new_power_mw;
    if projected_load > capacity_mw {
        return Some(format!(
            "that would put your load at {} against {} of capacity. \
             The chain brownouts an object whose load exceeds its capacity and \
             DESTROYS its allocations in creation order — reduce the amount or \
             raise capacity first.",
            crate::mcp::tools::format::format_power(projected_load),
            crate::mcp::tools::format::format_power(capacity_mw)
        ));
    }
    None
}


/// Read the budget an allocation change is measured against.
async fn allocation_budget(
    client: &crate::mcp::cosmos_client::CosmosClient,
    pid: &str,
) -> Result<(f64, f64), String> {
    let p = client
        .query_entity("player", pid)
        .await
        .map_err(|e| format!("could not read the primary's power: {e}"))?;
    let ga = p.get("gridAttributes");
    Ok((
        grid_num(ga.and_then(|g| g.get("capacity"))),
        grid_num(ga.and_then(|g| g.get("load"))),
    ))
}

/// Preview a power change without signing: what it costs, what it leaves, and
/// the reason it would be refused. ALWAYS call this before the setter — the
/// setter re-runs the same guard, so a stale UI cannot slip a bad value past.
#[tauri::command]
pub async fn mcp_allocation_preview(allocation_id: String, power_mw: f64) -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let pid = {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        gs.player_id.clone().unwrap_or_default()
    };
    let row = allocation_row(&client, &allocation_id)
        .await
        .ok_or_else(|| format!("allocation {allocation_id} not found"))?;
    let current = row.get("power_mw").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let (capacity, load) = allocation_budget(&client, &pid).await?;
    let refusal = power_change_refusal(power_mw, current, capacity, load);
    let projected_load = load - current + power_mw;
    Ok(json!({
        "ok": refusal.is_none(),
        "refusal": refusal,
        "allocation": row,
        "current_power_mw": current,
        "new_power_mw": power_mw,
        "delta_mw": power_mw - current,
        "capacity_mw": capacity,
        "load_mw": load,
        "projected_load_mw": projected_load,
        "projected_headroom_mw": (capacity - projected_load).max(0.0),
        "projected_headroom_pct": if capacity > 0.0 {
            (capacity - projected_load) / capacity * 100.0
        } else { 0.0 },
    }))
}

/// Set an allocation's power. Board-only; re-runs the brownout guard.
#[tauri::command]
pub async fn mcp_allocation_set_power(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    allocation_id: String,
    power_mw: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_allocation_set_power_impl(app, allocation_id, power_mw).await
}

pub async fn mcp_allocation_set_power_impl(
    app: tauri::AppHandle,
    allocation_id: String,
    power_mw: f64,
) -> Result<Value, String> {
    let preview = mcp_allocation_preview(allocation_id.clone(), power_mw).await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(format!(
            "refused: {}",
            preview.get("refusal").and_then(|v| v.as_str()).unwrap_or("unsafe change")
        ));
    }
    // `dynamic` is the only type whose power is meant to be edited: `static` is
    // fixed, `automated` re-sizes itself to the source's full capacity, and
    // provider-agreement allocations are system-managed.
    let atype = preview
        .pointer("/allocation/type")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if atype != "dynamic" {
        return Err(format!(
            "allocation {allocation_id} is '{atype}' — only 'dynamic' allocations have an editable power"
        ));
    }
    let payload = json!({ "allocationId": allocation_id, "power": power_mw.round() as i64 });
    let words = format!("set allocation {allocation_id} to {}", crate::mcp::tools::format::format_power(power_mw));
    let signed = feed::reported(
        "Allocation",
        feed::Severity::Notice,
        crate::mcp::tx_retry::sign_as_primary(&app, "/structs.structs.MsgAllocationUpdate", payload, "board:allocation_update"),
        |_| allocation_line(words.clone(), &allocation_id),
    );
    match signed.await {
        Ok(_) => {
            Ok(json!({ "ok": true, "power_mw": power_mw }))
        }
        Err(e) => Err(e),
    }
}

/// Point an allocation at a different substation. Connecting needs no
/// permission from the destination — the chain checks only your own allocation.
#[tauri::command]
pub async fn mcp_allocation_connect(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    allocation_id: String,
    destination_id: String,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_allocation_connect_impl(app, allocation_id, destination_id).await
}

/// `Substation.deletion_pending` (v0.22; the LCD spells it snake_case).
pub fn substation_deletion_pending(sub: &Value) -> bool {
    let s = sub.get("Substation").unwrap_or(sub);
    s.get("deletion_pending")
        .or_else(|| s.get("deletionPending"))
        .is_some_and(|v| v.as_bool() == Some(true) || v.as_str() == Some("true"))
}

pub async fn mcp_allocation_connect_impl(
    app: tauri::AppHandle,
    allocation_id: String,
    destination_id: String,
) -> Result<Value, String> {
    // The one place a substation id is taken from the board: validate the
    // whole id, not its prefix (a "4-" prefix let "4-abc" through).
    if !crate::mcp::types::ObjectId::parse(&destination_id)
        .is_ok_and(|o| o.kind == crate::mcp::types::ObjectKind::Substation)
    {
        return Err(format!(
            "'{destination_id}' is not a substation id (they look like 4-1)"
        ));
    }
    // v0.22: a substation being deleted is migrating its connections away;
    // new power into it goes with it.
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    if let Ok(sub) = client.infra_entity("substation", &destination_id).await {
        if substation_deletion_pending(&sub) {
            return Err(format!("refused: substation {destination_id} is pending deletion"));
        }
    }
    let payload = json!({ "allocationId": allocation_id, "destinationId": destination_id });
    let words = format!("allocation {allocation_id} now feeds {destination_id}");
    let signed = feed::reported(
        "Connect",
        feed::Severity::Notice,
        crate::mcp::tx_retry::sign_as_primary(&app, "/structs.structs.MsgSubstationAllocationConnect", payload, "board:allocation_connect"),
        |_| allocation_line(words.clone(), &allocation_id).about(feed::Ref::new("substation", &destination_id, None)),
    );
    match signed.await {
        Ok(_) => {
            Ok(json!({ "ok": true }))
        }
        Err(e) => Err(e),
    }
}

/// Create a new allocation from a source you control.
#[tauri::command]
pub async fn mcp_allocation_create(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    source_object_id: String,
    allocation_type: String,
    power_mw: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_allocation_create_impl(app, source_object_id, allocation_type, power_mw).await
}

pub async fn mcp_allocation_create_impl(
    app: tauri::AppHandle,
    source_object_id: String,
    allocation_type: String,
    power_mw: f64,
) -> Result<Value, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let pid = {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        gs.player_id.clone().unwrap_or_default()
    };
    if !matches!(allocation_type.as_str(), "static" | "dynamic" | "automated") {
        return Err(format!(
            "'{allocation_type}' is not a creatable type (static, dynamic or automated; \
             provider-agreement allocations are system-managed)"
        ));
    }
    // A new allocation adds its power to our load from nothing, so the guard
    // runs with current = 0.
    if source_object_id == pid {
        let (capacity, load) = allocation_budget(&client, &pid).await?;
        if let Some(why) = power_change_refusal(power_mw, 0.0, capacity, load) {
            return Err(format!("refused: {why}"));
        }
    }
    // `allocationType` is the chain's enum, by name (static | dynamic | automated).
    let payload = json!({
        "controller": pid,
        "sourceObjectId": source_object_id,
        "allocationType": allocation_type,
        "power": power_mw.round() as i64,
    });
    let words = format!("created a {allocation_type} allocation of {} from {source_object_id}", crate::mcp::tools::format::format_power(power_mw));
    let signed = feed::reported(
        "Allocation",
        feed::Severity::Notice,
        crate::mcp::tx_retry::sign_as_primary(&app, "/structs.structs.MsgAllocationCreate", payload, "board:allocation_create"),
        |_| {
            let l = feed::FeedLine::acting(words.clone()).sev(feed::Severity::Notice).naming_ids();
            match feed::Ref::of_id(&source_object_id) {
                Some(r) => l.about(r),
                None => l.about(feed::Ref::system("power", "Power")),
            }
        },
    );
    match signed.await {
        Ok(_) => {
            Ok(json!({ "ok": true }))
        }
        Err(e) => Err(e),
    }
}

/// A setting changed from a window or by the agent: whoever is acting,
/// about the part of the machine it sets (its place in Command the door).
pub(crate) fn config_line(words: String, part: &str) -> feed::FeedLine {
    let label = feed::Door::system(part).label;
    feed::FeedLine::acting(words).about(feed::Ref::system(part, &label)).sev(feed::Severity::Notice)
}

/// Correlation metadata from a desktop Behaviour request, never a chain revision.
fn profile_request_line(payload: &Value, words: String) -> feed::FeedLine {
    let mut line = config_line(words, "behaviours").naming_ids();
    if let Some(id) = payload.get("request_id").and_then(Value::as_str)
        .filter(|id| !id.is_empty() && id.len() <= 128 && !id.chars().any(char::is_control)) {
        if let Some(player) = payload.get("player").and_then(Value::as_str)
            .and_then(feed::Ref::of_id).filter(|r| r.kind == "player") {
            line = line.naming(player);
        }
        line.more = Some(json!({ "request_id": id, "action": payload.get("action"),
            "player": payload.get("player"), "profile": payload.get("id"), "weight": payload.get("weight") }));
    }
    line
}

/// A Send or a collect as its one line: whoever is acting, about the
/// recipient (a player, a guild), a notice.
pub(crate) fn transfer_line(words: String, to: &str) -> feed::FeedLine {
    let l = feed::FeedLine::acting(words).sev(feed::Severity::Notice);
    match feed::Ref::of_id(to) {
        Some(r) => l.about(r),
        None => l.about(feed::Ref::system("signing", "Signing")),
    }
}

/// An allocation change as its one line: about the allocation, a notice.
pub(crate) fn allocation_line(words: String, allocation_id: &str) -> feed::FeedLine {
    let l = feed::FeedLine::acting(words).sev(feed::Severity::Notice);
    match feed::Ref::of_id(allocation_id) {
        Some(r) => l.about(r),
        None => l.about(feed::Ref::system("power", "Power")),
    }
}

// ── HEALTH ───────────────────────────────────────────────────────────────────

/// System health for the board's status strip. Everything here was already
/// computed for the watchdog and the `structs_system` agent tool, and none of
/// it had a UI: whether sync is alive, which loops are overdue or wedged, how
/// far the AIMD controller has backed off, and whether telemetry is dropping.
#[tauri::command]
pub async fn mcp_health() -> Result<Value, String> {
    // The one verdict (status.rs) on top of the watchdog's detail.
    let mut h = crate::mcp::status::health_json();
    if let Some(obj) = h.as_object_mut() {
        obj.insert(
            "concurrency".into(),
            json!({
                "effective": crate::mcp::capacity::reads_fanout(),
                "max": crate::mcp::loop_util::MAX_CONCURRENT_PLAYERS,
            }),
        );
        // Loops that are running fine but cannot act — see telemetry::blocked.
        let blocked: Vec<Value> = crate::mcp::telemetry::blocked_reasons()
            .into_iter()
            .map(|(name, (reason, at))| json!({ "loop": name, "reason": reason, "at_ms": at }))
            .collect();
        obj.insert("loops_blocked".into(), json!(blocked));
        // The installed version, known whether or not the release check answers.
        obj.insert("app_version".into(), json!(env!("CARGO_PKG_VERSION")));
        // P6-S: System / Uplink · Agent (the last MCP tool call, this run).
        let last = AGENT_LAST_CALL_MS.load(std::sync::atomic::Ordering::Relaxed);
        obj.insert("agent".into(), json!({ "last_call_ms": if last == 0 { Value::Null } else { json!(last) } }));
    }
    Ok(h)
}

// P6-S: when an agent last called a tool (System / Uplink · Agent).
static AGENT_LAST_CALL_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub fn note_agent_call() {
    AGENT_LAST_CALL_MS.store(crate::hasher::types::now_millis() as u64, std::sync::atomic::Ordering::Relaxed);
}
/// 1A: when an agent last called a tool this run (status.rs · Agent).
pub fn agent_last_call_ms() -> Option<u64> {
    let last = AGENT_LAST_CALL_MS.load(std::sync::atomic::Ordering::Relaxed);
    (last > 0).then_some(last)
}

// ── WAR ──────────────────────────────────────────────────────────────────────

/// Everything the WAR page renders, in one call: the grudge/guild lists, the
/// scored target board from `auto_raid`, expeditions in flight, recent
/// `auto_response` incidents, and both combat loops' configs.
#[tauri::command]
pub async fn mcp_war_bundle() -> Result<Value, String> {
    let (shots_used, shots_cap) = crate::mcp::auto_response::shot_budget();
    Ok(json!({
        "lists": crate::mcp::combat_lists::snapshot_json(),
        "targets": crate::mcp::auto_raid::target_board(),
        "expeditions": crate::mcp::auto_raid::active_expeditions(),
        "incidents": crate::mcp::auto_response::recent_incidents(),
        "shot_budget": { "used": shots_used, "cap": shots_cap },
        "response": crate::mcp::auto_response::get(),
        "raid": crate::mcp::auto_raid::get(),
        "postures": ["cautious", "opportunist", "aggressive"],
    }))
}

// ── CONFIG ───────────────────────────────────────────────────────────────────

/// Everything the Config page shows, in one call.
#[tauri::command]
pub async fn mcp_config_bundle() -> Result<Value, String> {
    let policies = crate::mcp::policy::list_policies().await?;
    let (posture, pinned, autonomy) = crate::mcp::tools::doctrine::read_doctrine();
    Ok(json!({
        "policies": policies,
        "loops": loops_json(),
        "raid_postures": crate::mcp::auto_raid::posture_options(),
        "order_limits": order_limits(),
        "hash": crate::mcp::tools::hasher::hash_config_json(),
        "doctrine": { "posture": posture, "pinned_target": pinned, "autonomy": autonomy },
        // Which events are allowed to raise a desktop notification, plus
        // whether the OS ever granted us permission to raise one at all.
        "notifications": crate::notifications::config_json(),
        "presets": crate::mcp::tools::doctrine::PRESETS,
        // The menu-bar menu as the player set it (the catalogue it is
        // chosen from is `mcp_tray_catalogue`).
        "tray": crate::mcp::tray::get(),
        // `bind` and `port` are readings the Access card shows as tiles — the
        // console used to explain the loopback binding in a sentence instead of
        // simply displaying the address it is bound to.
        "web_board": {
            "enabled": crate::mcp::web_board::is_enabled(),
            "bind": "127.0.0.1",
            "port": crate::mcp::config::McpConfig::load().port,
            "url": if crate::mcp::web_board::is_enabled() {
                json!(crate::mcp::web_board::board_url())
            } else { json!(null) },
        },
    }))
}

/// `used` is what the limit counts: the mandate gate's own landed transactions.
/// `signed` is everything the Order signed this hour, the proofs it finished
/// included, as Signed and Health count it.
fn order_limits() -> Value {
    let mandates = crate::mcp::orders::mandates();
    let usage = crate::mcp::mandate::usage(crate::hasher::types::now_millis());
    let signed = crate::mcp::order_book::used_per_order();
    Value::Array(crate::mcp::order_book::ORDERS.iter().filter_map(|order| {
        let key = order.mandate_key?;
        Some(json!({"id": order.id, "limit": mandates.get(key).and_then(|m| m.max_tx_per_hour), "used": usage.get(key).copied().unwrap_or(0), "signed": signed.get(order.id).copied().unwrap_or(0)}))
    }).collect())
}

fn limit_value(value: Option<&Value>) -> Result<Option<u32>, String> {
    match value {
        Some(Value::Null) => Ok(None),
        Some(v) => v.as_u64().and_then(|n| u32::try_from(n).ok()).map(Some).ok_or_else(|| "limit must be null or a nonnegative 32-bit integer".into()),
        None => Err("limit required (null means unlimited)".into()),
    }
}

/// One multiplexed, board-guarded write path for every dashboard config
/// mutation. Domains: "policy" | "loop" | "hash" | "doctrine" | "notify" | "tray" … Each write is
/// audited to the event feed so human changes appear in the same stream the
/// agent's do.
#[tauri::command]
pub async fn mcp_config_set(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    domain: String,
    payload: Value,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_config_set_impl(app, domain, payload).await
}


/// Body of `mcp_config_set` — the native path enters via the require_trusted
/// wrapper above; the token-authenticated web dashboard calls this directly
/// (the bearer token IS the operator authority there). Audit feed pushes live
/// in here so both paths are logged identically.
pub async fn mcp_config_set_impl(
    app: tauri::AppHandle,
    domain: String,
    payload: Value,
) -> Result<Value, String> {
    let tracked_profile = domain == "profile" && payload.get("request_id").is_some();
    let request = if tracked_profile { Some(payload.clone()) } else { None };
    let out = config_set_domain(app, domain, payload).await;
    if let (Some(request), Err(error)) = (request, &out) {
        let _ = feed::report(profile_request_line(&request, format!("Behaviour change not confirmed: {error}")));
    }
    // Whatever this changed in an Order is a revision by whoever is acting
    // (a window or the web board: YOU), with its own Undo.
    let by = crate::mcp::feed::acting_actor();
    let _ = tokio::task::spawn_blocking(move || crate::mcp::order_revisions::observe(by)).await;
    out
}

async fn config_set_domain(
    app: tauri::AppHandle,
    domain: String,
    payload: Value,
) -> Result<Value, String> {
    match domain.as_str() {
        "replication_limits" => {
            use crate::mcp::auto_replicate::{set_limits, ReplicationLimits};
            let operator = payload["operator"].as_str().filter(|s| !s.is_empty()).ok_or("Acting player required")?;
            let expected: ReplicationLimits = serde_json::from_value(payload["expected"].clone()).map_err(|e| e.to_string())?;
            let limits: ReplicationLimits = serde_json::from_value(payload["limits"].clone()).map_err(|e| e.to_string())?;
            {
                let account = crate::game_state::GAME_STATE.read().map_err(|_| "Account unavailable")?;
                if account.player_id.as_deref() != Some(operator) { return Err("Account changed. Reopen replication.".into()); }
                set_limits(&expected, &limits)?;
            }
            feed::report(config_line("updated Replicate Order limits".into(), "orders"));
            Ok(json!({"ok":true, "limits":limits}))
        }
        "order_limit" => {
            let id = payload.get("order").and_then(Value::as_str).ok_or("Order required")?;
            let key = crate::mcp::order_book::def(id).and_then(|d| d.mandate_key).ok_or("Order has no transaction limit")?;
            let expected = limit_value(payload.get("expected"))?;
            let limit = limit_value(payload.get("limit"))?;
            let current = crate::mcp::orders::mandates().get(key).and_then(|m| m.max_tx_per_hour);
            if current != expected { return Err("Transaction limit changed. Refresh Orders.".into()); }
            crate::mcp::orders::set_mandate(key, Some(crate::mcp::mandate::Mandate { max_tx_per_hour: limit }));
            feed::report(config_line(format!("set {id} transaction limit · {}", limit.map(|n| n.to_string()).unwrap_or_else(|| "unlimited".into())), "orders"));
            Ok(json!({"ok": true, "order": id, "limit": limit}))
        }
        "policy" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("policy: name required")?
                .to_string();
            let enabled = payload.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
            let config = payload.get("config").cloned();
            {
                let mut engine = crate::mcp::policy::POLICY_ENGINE
                    .write()
                    .map_err(|_| "policy engine unavailable")?;
                engine.set_policy(&name, enabled, config);
            }
            // An Order's own switch is a revision (order_revisions writes its
            // line, with Undo); any other policy is a setting.
            if !matches!(name.as_str(), "watchdog_remediate" | "auto_rebuild_losses") {
                let _ = app;
                feed::report(config_line(format!("set policy {} {}", name, if enabled { "on" } else { "off" }), "policies"));
            }
            Ok(json!({ "ok": true }))
        }
        // Row-scoped, like `combat_lists` — the loadout is an ordered table and
        // two operators editing different rows must not clobber each other, so
        // this takes ONE action at a time rather than a whole document.
        "profile" => {
            use crate::mcp::profile as pr;
            let action = payload
                .get("action")
                .and_then(|v| v.as_str())
                .ok_or("profile: action required")?;
            let id = payload.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();

            let summary = match action {
                "fork" => {
                    let from = payload.get("from").and_then(|v| v.as_str()).unwrap_or("bait");
                    let mut p = pr::find(from);
                    p.id = id.clone();
                    p.label = payload
                        .get("label")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&id)
                        .to_string();
                    pr::set(p)?;
                    format!("profile '{id}' forked from '{from}'")
                }
                "rename" => {
                    let to = payload.get("new_id").and_then(|v| v.as_str()).unwrap_or("");
                    let label = payload.get("label").and_then(|v| v.as_str());
                    let p = pr::rename(&id, to, label)?;
                    format!("profile '{id}' renamed to '{}'", p.id)
                }
                "delete" => {
                    pr::remove(&id)?;
                    format!("profile '{id}' deleted")
                }
                // Whole-profile replace, used by import and by the row editor
                // after it has applied one change locally.
                "save" => {
                    let doc = payload.get("profile").cloned().ok_or("profile: document required")?;
                    let p: pr::Profile =
                        serde_json::from_value(doc).map_err(|e| format!("not readable: {e}"))?;
                    let saved = pr::set(p)?;
                    format!("profile '{}' saved ({} rows)", saved.id, saved.loadout.len())
                }
                // The one field of a BUILT-IN that may change: its replication
                // weight, kept as an override on the loop because the built-in
                // document itself is read-only.
                "weight" => {
                    let w = payload
                        .get("weight")
                        .and_then(|v| v.as_f64())
                        .ok_or("profile weight: weight required")?;
                    crate::mcp::auto_replicate::set_weight(&id, w)?
                }
                "assign" => {
                    let who = payload
                        .get("player")
                        .and_then(|v| v.as_str())
                        .ok_or("profile assign: which player?")?;
                    let next = if id.is_empty() { None } else { Some(id.clone()) };
                    // set_profile updates REGISTRY and persists; save() alone
                    // would leave every loop reading the old value.
                    let name = crate::mcp::virtual_players::set_profile(who, next.clone())?;
                    match next {
                        Some(p) => format!("{name} → profile '{p}'"),
                        None => format!("{name} → cleared (falls back to its role)"),
                    }
                }
                other => return Err(format!("profile: unknown action '{other}'")),
            };
            let activity = feed::report(profile_request_line(&payload, summary.clone()));
            return Ok(serde_json::json!({ "ok": true, "summary": summary, "activity": activity }));
        }
        "loop" => {
            let which = payload
                .get("loop")
                .and_then(|v| v.as_str())
                .ok_or("loop: which loop?")?;
            let cfg = payload.get("config").cloned().ok_or("loop: config required")?;
            let summary = match which {
                "harvest" => {
                    let c: auto_harvest::AutoHarvestConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!("auto_harvest → {}", if c.enabled { "ON" } else { "off" });
                    auto_harvest::set(c);
                    s
                }
                "build" => {
                    let c: auto_build::AutoBuildConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!("auto_build → {}", if c.enabled { "ON" } else { "off" });
                    auto_build::set(c);
                    s
                }
                "defend" => {
                    let c: auto_defend::AutoDefendConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!("auto_defend → {}", if c.enabled { "ON" } else { "off" });
                    auto_defend::set(c);
                    s
                }
                // Not a loop of its own — the behavioural profile every loop
                // reads when it has a choice. Lives here so the generic config
                // editor renders it with no bespoke UI.
                "variance" => {
                    let mut c: crate::mcp::variance::VarianceConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    // Same ordering rule as `posture`: a preset rewrites every
                    // temperament, so apply it FIRST and let explicit edits in
                    // the same payload win.
                    if payload.get("apply_preset").and_then(|v| v.as_bool()).unwrap_or(false) {
                        let p = c.preset;
                        c.apply_preset(p);
                    }
                    let s = format!(
                        "variance → {} ({})",
                        if c.enabled { "ON" } else { "off" },
                        serde_json::to_string(&c.preset).unwrap_or_default().trim_matches('"')
                    );
                    crate::mcp::variance::set(c);
                    s
                }
                "infuse" => {
                    let c: auto_infuse::AutoInfuseConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    if c.enabled != auto_infuse::get().enabled && crate::mcp::order_book::is_held("infuse") {
                        return Err("Resume the held Infuse Order before changing its enabled setting.".into());
                    }
                    let s = format!("auto_infuse → {}", if c.enabled { "ON" } else { "off" });
                    auto_infuse::set(c);
                    s
                }
                "replicate" => {
                    let c: crate::mcp::auto_replicate::AutoReplicateConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "auto_replicate → {} (up to {} per round, every {} s)",
                        if c.enabled { "ON" } else { "off" },
                        c.max_per_round,
                        c.interval_secs
                    );
                    crate::mcp::auto_replicate::set(c);
                    s
                }
                "sweep" => {
                    let c: crate::mcp::auto_sweep::AutoSweepConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "auto_sweep → {} (at {}, {} per scan)",
                        if c.enabled { "ON" } else { "off" },
                        crate::mcp::tools::format::format_alpha_whole(c.min_send_alpha),
                        c.max_sends_per_scan
                    );
                    crate::mcp::auto_sweep::set(c);
                    s
                }
                "crew_work" => {
                    let c: crate::mcp::crew_work::CrewWorkConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "crew_work → {} (difficulty ≤ {}, {} slot(s), bus {})",
                        if c.enabled { "ON" } else { "off" },
                        c.difficulty_threshold,
                        c.max_slots,
                        if c.bus.is_empty() { "off" } else { c.bus.as_str() }
                    );
                    crate::mcp::crew_work::set(c);
                    s
                }
                "crew_submit" => {
                    let c: crate::mcp::crew_submit::CrewSubmitConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "crew_submit → {} ({} per hour)",
                        if c.enabled { "ON" } else { "off" },
                        c.max_per_hour
                    );
                    crate::mcp::crew_submit::set(c);
                    s
                }
                "delegation" => {
                    let c: crate::mcp::delegation::DelegationConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "delegation → {} ({} per scan)",
                        if c.enabled { "ON" } else { "off" },
                        c.max_grants_per_scan
                    );
                    crate::mcp::delegation::set(c);
                    s
                }
                "response" => {
                    let c: crate::mcp::auto_response::AutoResponseConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    let s = format!(
                        "auto_response → {} ({:?}, {} shots/h)",
                        if c.enabled { "ON" } else { "off" },
                        c.autonomy,
                        c.max_shots_per_hour
                    );
                    crate::mcp::auto_response::set(c);
                    s
                }
                "raid" => {
                    let mut c: crate::mcp::auto_raid::AutoRaidConfig =
                        serde_json::from_value(cfg).map_err(|e| e.to_string())?;
                    // A posture change rewrites the gates; an explicit posture in
                    // the same payload therefore wins over stale gate values the
                    // UI round-tripped from before the change.
                    if payload.get("apply_posture").and_then(|v| v.as_bool()) == Some(true) {
                        c.apply_posture(c.posture);
                    }
                    let s = format!(
                        "auto_raid → {} ({:?}, posture {:?})",
                        if c.enabled { "ON" } else { "off" },
                        c.autonomy,
                        c.posture
                    );
                    crate::mcp::auto_raid::set(c);
                    s
                }
                other => return Err(format!("unknown loop '{other}'")),
            };
            // The change is the Order's revision: `mcp_config_set_impl`
            // observes it after this returns and writes its line (with Undo).
            let _ = summary;
            Ok(json!({ "ok": true, "loops": loops_json() }))
        }
        "hash" => {
            let mut changes: Vec<String> = Vec::new();
            if let Some(enabled) = payload.get("enabled").and_then(|v| v.as_bool()) {
                crate::hasher::set_hash_enabled(enabled);
                // Mirror the structs_hash config behavior: disabling cancels tasks.
                if !enabled {
                    if let Some(reg) = app.try_state::<Arc<TaskRegistry>>() {
                        for entry in reg.tasks.iter() {
                            entry.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
                        }
                        reg.tasks.clear();
                    }
                }
                let _ = crate::mcp::events::emit(&app, crate::mcp::events::AppEvent::HashEnabled { enabled });
                changes.push(format!("hashing → {}", if enabled { "on" } else { "OFF" }));
            }
            if let Some(p) = payload.get("paused").and_then(|v| v.as_bool()) {
                let reg = app.try_state::<Arc<TaskRegistry>>();
                if crate::hasher::pause::set(p, reg.as_ref().map(|r| r.inner().as_ref())) {
                    changes.push(if p { "proofs → paused".into() } else { "proofs → running".to_string() });
                }
            }
            if let Some(first) = payload.get("first").and_then(|v| serde_json::from_value::<Vec<String>>(v.clone()).ok()) {
                crate::hasher::pause::set_first(&first);
                let now = crate::hasher::pause::first();
                changes.push(format!("first → {}", if now.is_empty() { "easiest".into() } else { now.join(", ").to_lowercase() }));
            }
            if let Some(engine) = payload.get("engine").and_then(|v| v.as_str()) {
                let p = match engine {
                    "cpu" => 1,
                    "gpu" => 2,
                    _ => 0,
                };
                crate::hasher::set_engine_pref(p);
                changes.push(format!("engine → {engine}"));
            }
            if let Some(ds) = payload.get("difficulty_start").and_then(|v| v.as_u64()) {
                if (1..=64).contains(&ds) {
                    crate::mcp::capacity::set_gpu_difficulty(ds, "set on the board's CONFIG page");
                    changes.push(format!("difficulty_start → {ds}"));
                }
            }
            if let Some(mc) = payload.get("max_concurrent").and_then(|v| v.as_u64()) {
                if (1..=64).contains(&mc) {
                    crate::mcp::capacity::set_gpu_concurrency(mc, "set on the board's CONFIG page");
                    crate::hasher::tuner::note_user_max(mc);
                    let _ = crate::mcp::events::emit(&app, crate::mcp::events::AppEvent::TaskOverrides { max_concurrent: mc });
                    changes.push(format!("max_concurrent → {mc}"));
                }
            }
            if let Some(at) = payload.get("auto_tune").and_then(|v| v.as_bool()) {
                crate::hasher::set_auto_tune(at);
                changes.push(format!("auto_tune → {}", if at { "on" } else { "off" }));
            }
            if !changes.is_empty() {
                crate::hasher::persist_config();
                feed::report(config_line(format!("set hashing · {}", changes.join(" · ")), "engine"));
            }
            Ok(json!({ "ok": true, "hash": crate::mcp::tools::hasher::hash_config_json() }))
        }
        // Desktop-notification switches. One payload may carry the master
        // switch, one channel, or one whole group — the section sends whichever
        // control the operator touched.
        "notify" => {
            let mut changes: Vec<String> = Vec::new();
            let on = |k: &str| payload.get(k).and_then(|v| v.as_bool());
            if let Some(enabled) = on("enabled") {
                crate::notifications::set_enabled(enabled);
                changes.push(format!(
                    "notifications → {}",
                    if enabled { "ON" } else { "off" }
                ));
            }
            if let Some(group) = payload.get("group").and_then(|v| v.as_str()) {
                let want = on("on").unwrap_or(true);
                let n = crate::notifications::set_group(group, want);
                if n == 0 {
                    return Err(format!("unknown notification group '{group}'"));
                }
                changes.push(format!(
                    "{group} ({n} channels) → {}",
                    if want { "on" } else { "OFF" }
                ));
            }
            if let Some(channel) = payload.get("channel").and_then(|v| v.as_str()) {
                let want = on("on").unwrap_or(true);
                crate::notifications::set_channel(channel, want)?;
                changes.push(format!("{channel} → {}", if want { "on" } else { "OFF" }));
            }
            if changes.is_empty() {
                return Err("notify: nothing to set (enabled, group or channel)".into());
            }
            feed::report(config_line(format!("set notifications · {}", changes.join(" · ")), "notifications"));
            Ok(json!({
                "ok": true,
                "notifications": crate::notifications::config_json(),
            }))
        }
        "doctrine" => {
            // Reuse the doctrine tool's set path wholesale (presets included).
            let params = crate::mcp::tools::doctrine::DoctrineParams {
                command: "set".into(),
                posture: payload.get("posture").and_then(|v| v.as_str()).map(String::from),
                pinned_target: payload.get("pinned_target").and_then(|v| v.as_str()).map(String::from),
                auto_counter: payload.get("auto_counter").and_then(|v| v.as_bool()),
                retreat_cmd_below: payload.get("retreat_cmd_below").and_then(|v| v.as_u64()),
                autonomy: payload.get("autonomy").and_then(|v| v.as_str()).map(String::from),
                preset: payload.get("preset").and_then(|v| v.as_str()).map(String::from),
                list_action: None,
                kind: None,
                id: None,
                weight: None,
                note: None,
                protect_own: None,
                v: None,
                plan_action: None,
                lines: None,
                window: None,
            };
            let out = crate::mcp::tools::doctrine::execute(params).await;
            let text = out
                .first()
                .and_then(|c| c.as_text().map(|t| t.text.clone()))
                .unwrap_or_default();
            // Defend, Response, Raid and Patrol are Orders: the doctrine change
            // is their revision (`mcp_config_set_impl` writes it, with Undo).
            let _ = &app;
            Ok(json!({ "ok": true, "detail": text }))
        }
        // ── Grudge / guild lists, edited one row at a time from the WAR page. ──
        // Shape: {action, kind, id, ...}. Kept row-scoped rather than
        // whole-document so two operators editing different rows can't clobber
        // each other's list.
        "combat_lists" => {
            use crate::mcp::combat_lists as cl;
            let action = payload.get("action").and_then(|v| v.as_str()).unwrap_or("add");
            let kind = payload.get("kind").and_then(|v| v.as_str()).unwrap_or("grudge");
            let id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .ok_or("combat_lists: id required (player id or guild id)")?
                .to_string();
            let f = |k: &str| payload.get(k).and_then(|v| v.as_f64());
            let s = |k: &str| payload.get(k).and_then(|v| v.as_str()).map(String::from);

            let summary = match (kind, action) {
                ("grudge", "remove") => {
                    cl::remove_grudge(&id);
                    format!("Rival {id} removed")
                }
                ("grudge", "mute") | ("grudge", "unmute") => {
                    let muted = action == "mute";
                    cl::set_muted(&id, muted);
                    format!("Rival {id} {}", if muted { "muted" } else { "unmuted" })
                }
                ("grudge", _) => {
                    let g = cl::upsert_grudge(
                        &id,
                        s("label"),
                        s("guild_id"),
                        f("weight"),
                        s("note"),
                        // `expires_ms: null` in the payload means "never expire".
                        payload.get("expires_ms").map(|v| v.as_f64()),
                    );
                    format!("{id} set to Rival · weight {:.1}", g.weight)
                }
                ("priority_guild", "add" | "remove") if payload.get("expected").is_some() => {
                    let value = &payload["expected"];
                    let expected = if value.is_null() { None } else { Some(value.as_f64().ok_or("Invalid expected priority weight")?) };
                    let next = if action == "remove" { None } else { Some(f("weight").ok_or("Priority weight required")?) };
                    cl::change_priority_weight(&id, expected, next)?;
                    format!("updated guild priority for {id}")
                }
                ("priority_guild", "remove") => {
                    cl::remove_priority_guild(&id);
                    format!("priority guild {id} removed")
                }
                ("priority_guild", _) => {
                    let g = cl::upsert_priority_guild(&id, s("label"), f("weight"));
                    format!("priority guild {id} → weight {:.1}", g.weight)
                }
                ("ally", "remove") | ("partner", "remove") => {
                    cl::set_ally(&id, None);
                    format!("guild {id} no longer allied")
                }
                // r24 B5: an allied guild is an Ally or a Partner (the same
                // veto); `ally_kind` picks, default Ally.
                ("ally", _) | ("partner", _) => {
                    let k = if kind == "partner" { Some(cl::AllyKind::Partner) } else { s("ally_kind").as_deref().and_then(cl::AllyKind::parse) };
                    let k = k.unwrap_or(cl::AllyKind::Ally);
                    cl::set_ally(&id, Some(k));
                    format!("guild {id} set to {}", k.word())
                }
                // r24 B5–B7: Set standing ▾ on a guild (none · rival · ally
                // · partner). Rival also puts it first on Patrol's hunt list.
                ("guild", _) => {
                    let want = s("standing").unwrap_or_default();
                    let st = cl::GuildStanding::parse(&want).ok_or_else(|| format!("combat_lists: unknown standing '{want}'"))?;
                    cl::set_guild_standing(&id, s("label"), st);
                    match st {
                        cl::GuildStanding::None => format!("guild {id} no standing"),
                        cl::GuildStanding::Rival => format!("guild {id} set to Rival · Patrol hunts them first"),
                        cl::GuildStanding::Ally => format!("guild {id} set to Ally"),
                        cl::GuildStanding::Partner => format!("guild {id} set to Partner"),
                    }
                }
                ("protected", a) => {
                    let prot = a != "remove";
                    let expected = payload.get("expected").map(|v| v.as_bool().ok_or("Invalid expected player protection")).transpose()?;
                    cl::change_protection(&id, expected, prot)?;
                    format!("{id} {}", if prot { "set to Protected" } else { "no longer Protected" })
                }
                (other, _) => return Err(format!("combat_lists: unknown kind '{other}'")),
            };
            let l = config_line(format!("set {summary}"), "doctrine");
            feed::report(match feed::Ref::of_id(&id) {
                Some(r) => l.about(r),
                None => l,
            });
            Ok(json!({ "ok": true, "lists": cl::snapshot_json() }))
        }
        "web_board" => {
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("web_board: enabled (bool) required")?;
            crate::mcp::web_board::set_enabled(enabled);
            feed::report(config_line(format!("turned the web dashboard {}", if enabled { "on" } else { "off" }), "access"));
            Ok(json!({
                "ok": true,
                "web_board": {
                    "enabled": enabled,
                    "url": if enabled { json!(crate::mcp::web_board::board_url()) } else { json!(null) },
                },
            }))
        }
        // The desktop companion, off by default and gated whole: see
        // `mcp::companion::CompanionConfig::enabled`. Turning it off also
        // closes the window and rebuilds the menu bar without its entry.
        "companion" => {
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("companion: enabled (bool) required")?;
            crate::mcp::companion::set_enabled(&app, enabled);
            feed::report(config_line(format!("turned the companion {}", if enabled { "on" } else { "off" }), "access"));
            Ok(json!({ "ok": true, "companion": { "enabled": enabled } }))
        }
        // The menu-bar menu (mcp::tray): the title reading, the readings in
        // the menu, the rooms submenu, the maps. A display choice, so it
        // writes no feed line; the menu bar is redrawn before the answer.
        "tray" => {
            let saved = crate::mcp::tray::set(&payload)?;
            crate::mcp::companion::refresh_tray(&app);
            Ok(json!({ "ok": true, "tray": saved }))
        }
        other => Err(format!("unknown config domain '{other}'")),
    }
}

// ── CALLSIGNS (generated player names) ─────────────────────────────────────

/// The naming config, the styles to choose from, and a live preview against
/// the operator's OWN fleet — the preview uses real HD indices so what they see
/// is exactly what will be signed, not an abstract sample.
#[tauri::command]
pub async fn mcp_callsign_get() -> Value {
    let cfg = crate::mcp::callsign::config();

    // Real indices from the registry, so the preview names actual players.
    let (indices, fleet): (Vec<u32>, usize) = {
        let reg = crate::mcp::virtual_players::REGISTRY
            .read()
            .unwrap_or_else(|e| e.into_inner());
        let mut idx: Vec<u32> = reg.players.iter().map(|p| p.index).collect();
        idx.sort_unstable();
        let n = idx.len();
        idx.truncate(8);
        (idx, n)
    };
    let indices = if indices.is_empty() { vec![1, 2, 3, 4, 5, 6, 7, 8] } else { indices };

    let styles: Vec<Value> = crate::mcp::callsign::BUILTIN
        .iter()
        .map(|s| {
            json!({
                "id": s.id,
                "label": s.label,
                "capacity": crate::mcp::callsign::capacity(s),
                "example": crate::mcp::callsign::preview_with(s, &cfg.prefix, &[1])
                    .first().map(|(_, n)| n.clone()).unwrap_or_default(),
            })
        })
        .collect();

    // Rollout progress. A budgeted rename takes many sweeps, and without a
    // count on this card the only evidence it is working at all is the log —
    // which is not where anyone looks after flipping a switch.
    let (renamed, pending, operator_named) = {
        let rows = crate::mcp::roster_cache::all_rows();
        let reg = crate::mcp::virtual_players::REGISTRY
            .read()
            .unwrap_or_else(|e| e.into_inner());
        let (mut done, mut todo, mut theirs) = (0usize, 0usize, 0usize);
        for p in &reg.players {
            let Some(pid) = p.player_id.as_deref() else { continue };
            let want = crate::mcp::callsign::name_for(p.index);
            let chain = rows
                .iter()
                .find(|r| r.player_id == pid)
                .and_then(|r| r.chain_name.clone())
                .unwrap_or_default();
            if chain == want {
                done += 1;
            } else if p.auto_name && crate::mcp::callsign::is_managed_name(&chain) {
                todo += 1;
            } else {
                theirs += 1;
            }
        }
        (done, todo, theirs)
    };

    let active = crate::mcp::callsign::find_style(&cfg, &cfg.style);
    let capacity = crate::mcp::callsign::capacity(&active);
    json!({
        "renamed": renamed,
        "pending": pending,
        // Names the operator chose; reported so the count reconciles with the
        // fleet size rather than looking like players went missing.
        "operator_named": operator_named,
        "per_sweep": crate::mcp::roster_cache::RENAME_BUDGET_PER_SWEEP,
        "config": crate::mcp::callsign::config_json(),
        "styles": styles,
        "capacity": capacity,
        "fleet": fleet,
        // The operator's own legibility check: fewer slots than players means
        // some colleagues would share a name.
        "capacity_ok": capacity as usize >= fleet,
        "preview": crate::mcp::callsign::preview(&indices)
            .into_iter()
            .map(|(i, n)| json!({ "index": i, "name": n }))
            .collect::<Vec<_>>(),
    })
}

/// Persist naming settings. Renaming itself is NOT done here — the roster sweep
/// converges the fleet on its own, budgeted, exactly as portraits do. This just
/// decides what the target names are and whether the sweep may write them.
#[tauri::command]
pub async fn mcp_callsign_set(
    window: tauri::WebviewWindow,
    config: Value,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_callsign_set_impl(config).await
}

/// Body of `mcp_callsign_set` (see mcp_config_set_impl for the split rationale).
pub async fn mcp_callsign_set_impl(config: Value) -> Result<Value, String> {
    let next: crate::mcp::callsign::CallsignConfig =
        serde_json::from_value(config).map_err(|e| format!("bad callsign config: {e}"))?;
    crate::mcp::callsign::set_config(next)?;
    Ok(mcp_callsign_get().await)
}

// ── BEHAVIOUR PROFILES ─────────────────────────────────────────────────────

/// Everything the profile card needs: each profile plus a PREVIEW of what it
/// would actually build, so the editor can show consequences before commit.
#[tauri::command]
pub async fn mcp_profiles_get() -> Value {
    use crate::mcp::profile as pr;
    let rows: Vec<Value> = pr::list()
        .iter()
        .map(|p| {
            let pv = pr::preview(p, 8);
            serde_json::json!({
                "document": p,
                "id": p.id,
                "label": p.label,
                "builtin": pr::BUILTIN.iter().any(|b| b.id == p.id),
                "capabilities": p.capabilities,
                "loadout": p.loadout,
                "defence": p.defence,
                "temperament": p.temperament,
                "limits": p.limits,
                "temperament_label": p.temperament_label(),
                "replication_weight": crate::mcp::auto_replicate::weight_of(p),
                "preview": {
                    "verdict": pv.verdict,
                    "blind": pv.blind,
                    "covered_after": pv.covered_after,
                    "steps": pv.steps,
                    "builds": pv.builds,
                    "unknown_types": pv.unknown_types,
                },
            })
        })
        .collect();
    // Assignment counts, so the card can warn before a profile is edited.
    let reg = crate::mcp::virtual_players::REGISTRY
        .read()
        .unwrap_or_else(|e| e.into_inner());
    let mut assigned: std::collections::HashMap<String, usize> = Default::default();
    for v in reg.players.iter() {
        if let Some(id) = &v.profile {
            *assigned.entry(id.clone()).or_insert(0) += 1;
        }
    }
    let assignments: Vec<Value> = reg.players.iter().filter_map(|player| {
        player.player_id.as_ref().map(|id| json!({
            "player_id": id, "profile": player.profile, "role": player.role.as_str()
        }))
    }).collect();
    serde_json::json!({
        "profiles": rows,
        "assigned": assigned,
        "assignments": assignments,
        "targets": crate::mcp::profile::TARGET_NAMES,
        "ambits": crate::mcp::profile::AMBIT_NAMES,
        // The build picker is generated from this rather than free text: the
        // chain already knows which (target, ambit) pairs each type may take.
        // Empty means "catalog not synced yet", NOT "nothing is buildable".
        "catalog": pr::catalog(),
        "slots_per_ambit": crate::mcp::auto_build::SLOTS_PER_AMBIT,
        "schema": pr::SCHEMA,
    })
}

// ── ROLE APPEARANCE ────────────────────────────────────────────────────────

const PFP_TYPE_URL: &str = "/structs.structs.MsgPlayerUpdatePfpClientRenderAttributes";

/// Read the per-role appearance config + the picker's layer inventory + how
/// many players each managed role currently has (for the "Apply to all N" label).
#[tauri::command]
pub async fn mcp_role_pfp_get() -> Value {
    let (mut productive, mut bait) = (0u32, 0u32);
    {
        let reg = crate::mcp::virtual_players::REGISTRY
            .read()
            .unwrap_or_else(|e| e.into_inner());
        for p in &reg.players {
            match p.role.as_str() {
                "productive" => productive += 1,
                "bait" => bait += 1,
                _ => {}
            }
        }
    }
    json!({
        "config": crate::mcp::pfp::config_json(),
        "part_counts": crate::mcp::pfp::part_counts_json(),
        "counts": { "productive": productive, "bait": bait },
    })
}

/// Persist a managed role's appearance, then re-style every player currently in
/// that role to the new look. Board-guarded; the batch signs in the background
/// (self-throttled by the vplayer bridge) and reports start/finish to the feed.
#[tauri::command]
pub async fn mcp_role_pfp_set(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    role: String,
    config: Value,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_role_pfp_set_impl(app, role, config).await
}

/// Body of `mcp_role_pfp_set` (see mcp_config_set_impl for the split rationale).
pub async fn mcp_role_pfp_set_impl(
    app: tauri::AppHandle,
    role: String,
    config: Value,
) -> Result<Value, String> {
    let role_cfg: crate::mcp::pfp::RolePfp =
        serde_json::from_value(config).map_err(|e| format!("bad appearance config: {e}"))?;
    let stored = crate::mcp::pfp::set_role(&role, role_cfg)?;

    // Every player currently in this role gets the new look (explicit restyle —
    // unlike the passive empty-only self-heal, this intentionally overwrites).
    let targets: Vec<(u32, String)> = {
        let reg = crate::mcp::virtual_players::REGISTRY
            .read()
            .unwrap_or_else(|e| e.into_inner());
        reg.players
            .iter()
            .filter(|p| p.role.as_str() == role)
            .filter_map(|p| p.player_id.clone().map(|pid| (p.index, pid)))
            .collect()
    };
    let n = targets.len();
    let by = feed::acting_actor();
    feed::report(config_line(format!("set the {role} look · restyling {n} player(s)"), "appearance"));

    let app2 = app.clone();
    let role2 = role.clone();
    tauri::async_runtime::spawn(async move {
        // Clones for the per-player closure; app2/role2 survive for the summary.
        let (fa, fr) = (app2.clone(), role2.clone());
        crate::mcp::loop_util::for_each_player_concurrent(
            targets,
            crate::mcp::capacity::reads_fanout(),
            move |(index, pid)| {
                let app = fa.clone();
                let role = fr.clone();
                async move {
                    let attrs = crate::mcp::pfp::role_pfp_attrs(&role, index);
                    // Ledgered: a batch restyle is the LARGEST burst of writes
                    // this app makes, so it is the last one that should be
                    // invisible to the Tx page and the failure ledger.
                    if let Err(e) = crate::mcp::tx_retry::sign_with_retry(
                        &app,
                        index,
                        PFP_TYPE_URL,
                        json!({ "playerId": pid, "pfpClientRenderAttributes": attrs }),
                        &format!("pfp:{pid}"),
                    )
                    .await
                    {
                        crate::mcp::telemetry::tlog(
                            "pfp",
                            crate::mcp::telemetry::Sev::Warn,
                            format!("{pid} (idx {index}) restyle failed: {e}"),
                        );
                    }
                }
            },
        )
        .await;
        // The spawned task left the caller's scope: the actor was read before.
        let mut done = config_line(format!("restyled {n} {role2} player(s)"), "appearance");
        done.actor = by;
        feed::report(done);
        roster_cache::trigger_sweep(app2.clone(), 0.0);
    });

    Ok(json!({
        "ok": true,
        "restyling": n,
        "config": serde_json::to_value(&stored).unwrap_or_else(|_| json!({})),
    }))
}

// ── TX (signing-queue lifecycle + team tx history) ──────────────────────────

/// Says each waiting act in the words a signed one is listed under (`what`),
/// so an act keeps its name when it moves from the queue to the record. Pure.
fn queue_words(queue: &mut Value) {
    for list in queue.as_object_mut().into_iter().flat_map(|o| o.values_mut()).filter_map(Value::as_array_mut) {
        for act in list.iter_mut().filter_map(Value::as_object_mut) {
            if let Some(kind) = act.get("type_short").and_then(Value::as_str).map(str::to_string) {
                act.insert("what".into(), json!(crate::mcp::feed::act_words(&kind)));
            }
        }
    }
}

#[cfg(test)]
#[test]
fn a_waiting_act_is_named_as_a_signed_one() {
    let mut q = json!({"action_queue": [{"id": "t1", "type_short": "StructOreMinerComplete"}, {"id": "t2"}], "size": 2});
    queue_words(&mut q);
    assert_eq!(q["action_queue"][0]["what"], json!("Mine a step"));
    assert!(q["action_queue"][1].get("what").is_none());
}

/// Read the primary's live signing queue (via the txq bridge to the main
/// webview) plus the whole team's recent tx attempts (telemetry). Read-only —
/// unguarded, like the other board reads. Each half degrades independently:
/// a signed-out webview still leaves history working, and vice versa.
#[tauri::command]
pub async fn mcp_tx_snapshot(app: tauri::AppHandle, history_only: Option<bool>, limit: Option<usize>, player_id: Option<String>, order_id: Option<String>, issues_only: Option<bool>) -> Value {
    let (queue, queue_error) = if history_only == Some(true) {
        (Value::Null, Value::Null)
    } else {
        match crate::mcp::txq_bridge::call(&app, "snapshot", json!({}), 10).await {
            Ok(mut v) => {
                queue_words(&mut v);
                (v, Value::Null)
            }
            Err(e) => (Value::Null, json!(e)),
        }
    };
    let order_scope = order_id.as_deref().and_then(crate::mcp::order_book::def);
    let issues = issues_only.unwrap_or(false);
    let (history, history_error) = match tokio::task::spawn_blocking(move || {
        crate::mcp::telemetry::tx_attempts_recent(limit.unwrap_or(50).clamp(1, 200), player_id.as_deref(), order_id.as_deref(), issues)
    })
    .await
    {
        Ok(Ok(rows)) => (json!(rows), Value::Null),
        Ok(Err(e)) => (json!([]), json!(e)),
        Err(e) => (json!([]), json!(format!("history query panicked: {e}"))),
    };
    // Whose act each row is (T14): a Cluster act is filed under the struct it
    // signs for, so the row's id may be a struct, a fleet or a planet.
    let mut ids: Vec<String> = Vec::new();
    for id in history.as_array().into_iter().flatten().filter_map(|h| h.get("player_id").and_then(|v| v.as_str())) {
        if crate::mcp::types::ObjectId::parse(id).is_ok() && !ids.iter().any(|x| x == id) {
            ids.push(id.to_string());
        }
    }
    let names = crate::mcp::feed::names_for(&ids);
    json!({
        "names": names,
        "queue": queue,
        "queue_error": queue_error,
        "history": history,
        "history_error": history_error,
        "order_scope": order_scope.map(|o| json!({"id": o.id, "name": o.name, "issues_only": issues})),
    })
}

/// Mutate the primary's signing queue: cancel / move_up / move_down / reorder.
/// Board-guarded — this is the write path. Delegates to the queue's own
/// mutation API (which refuses in-flight items by returning ok:false).
#[tauri::command]
pub async fn mcp_tx_mutate(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    op: String,
    id: String,
    new_index: Option<i64>,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_tx_mutate_impl(app, op, id, new_index).await
}

/// Body of `mcp_tx_mutate` (see mcp_config_set_impl for the split rationale).
pub async fn mcp_tx_mutate_impl(
    app: tauri::AppHandle,
    op: String,
    id: String,
    new_index: Option<i64>,
) -> Result<Value, String> {
    match op.as_str() {
        "cancel" | "move_up" | "move_down" => {}
        "reorder" => {
            if new_index.is_none() {
                return Err("reorder requires new_index".into());
            }
        }
        other => return Err(format!("unknown tx op '{other}'")),
    }
    let result = crate::mcp::txq_bridge::call(
        &app,
        "mutate",
        json!({ "op": op, "id": id, "new_index": new_index }),
        10,
    )
    .await?;
    if op == "cancel" && result.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        let short: String = id.chars().take(8).collect();
        feed::report(config_line(format!("cancelled queued transaction {short}…"), "signing").sev(feed::Severity::Info));
    }
    Ok(result)
}

#[cfg(test)]
mod inventory_tests {
    use super::*;

    #[test]
    fn profile_audit_links_exact_request_without_copying_arbitrary_payload() {
        let line = profile_request_line(&json!({"request_id":"armada-test-1", "action":"assign",
            "player":"1-42", "id":"raider", "private":"omit"}), "assigned".into());
        assert!(line.refs.iter().any(|r| r.kind == "player" && r.id == "1-42"));
        let more = line.more.unwrap();
        assert_eq!(more["request_id"], "armada-test-1");
        assert_eq!(more["player"], "1-42");
        assert_eq!(more["profile"], "raider");
        assert!(more.get("private").is_none());
        assert!(profile_request_line(&json!({}), "assigned".into()).more.is_none());
        assert!(profile_request_line(&json!({"request_id":"bad\nvalue"}), "assigned".into()).more.is_none());
    }


    /// The whole point of the allow-list. A failed ore send is exactly the
    /// mistake an Inventory page could invite, so this is asserted rather than
    /// left to the UI to remember.
    #[test]
    fn ore_is_never_sendable() {
        assert!(!is_sendable("ore"));
        assert!(!SENDABLE_DENOMS.contains(&"ore"));
    }

    #[test]
    fn an_unresolved_wallet_reference_cannot_select_the_primary() {
        for reference in ["", "primary", "0", "1-7", "structs1owner"] {
            assert!(super::matches_primary_reference(reference, "1-7", "structs1owner"));
        }
        for reference in ["11", "1-8", "structs1secondary"] {
            assert!(!super::matches_primary_reference(reference, "1-7", "structs1owner"));
        }
    }

    /// Guild tokens WERE read-only, pending proof they transfer at all. The
    /// proof arrived from the production ledger (see `SENDABLE_DENOMS`):
    /// `uguild.0-5` shows 1252 sends matched by 1252 receipts, 11 of those
    /// sends originating from real player addresses. This test used to assert
    /// the opposite and is deliberately inverted rather than deleted — the
    /// policy changed on evidence, and that is worth being able to read.
    #[test]
    fn the_sendable_list_and_the_asset_rows_follow_one_rule() {
        let list = super::sendable_list(["uguild.0-1", "ore", "ualpha", "uguild.0-1", "ualpha.infused", "uguild.0-10"]);
        assert_eq!(list, ["ualpha", "uguild.0-1", "uguild.0-10"]);
        assert!(list.iter().all(|d| super::is_sendable(d)));
    }

    #[test]
    fn guild_tokens_are_sendable_now() {
        assert!(is_sendable("uguild.0-5"));
        assert!(is_sendable("uguild.0-1"));
    }

    /// The allow-list is still an allow-list. What changed is that one SHAPE
    /// joined it, not that the field became free text — the denoms below are
    /// all real and all still refused.
    #[test]
    fn only_alpha_and_guild_tokens_are_sendable() {
        assert_eq!(SENDABLE_DENOMS, &["ualpha"]);
        assert!(is_sendable("ualpha"));
        assert!(!is_sendable("ualpha.infused"));
        assert!(!is_sendable("ualpha.defusing"));
        assert!(!is_sendable("ore"));
        assert!(!is_sendable("uatom"));
    }
}

#[cfg(test)]
mod ledger_amount_tests {
    use serde_json::{json, Value};

    /// Mirrors the normalisation in `mcp_inventory_history` so the convention
    /// is pinned by a test rather than by a comment.
    fn base_units(row: &Value, exp: u32) -> (f64, bool) {
        let num = |v: Option<&Value>| -> Option<f64> {
            match v? {
                Value::String(s) => s.parse::<f64>().ok(),
                other => other.as_f64(),
            }
        };
        match num(row.get("amount_p")) {
            Some(p) => (p, true),
            None => (
                num(row.get("amount")).unwrap_or(0.0) * 10f64.powi(exp as i32),
                exp == 0,
            ),
        }
    }

    /// GRASS publishes both, and `amount` is the FLOORED display value —
    /// 98 800 000 base units surface as `amount: 98`. Taking `amount` would
    /// silently discard 800 000.
    #[test]
    fn precise_field_wins_over_the_floored_one() {
        let row = json!({ "denom": "uguild.0-5", "amount": 98, "amount_p": 98_800_000i64 });
        assert_eq!(base_units(&row, 6), (98_800_000.0, true));
    }

    /// The Guild-API ledger ships only the lossy value, so it is scaled back
    /// up and flagged — never presented as exact.
    #[test]
    fn display_only_rows_scale_up_and_are_marked_imprecise() {
        let row = json!({ "denom": "ualpha", "amount": "2" });
        assert_eq!(base_units(&row, 6), (2_000_000.0, false));
    }

    /// This is the bug that shipped: treating the ledger's display `amount`
    /// as base units divided it by 10^6 a second time, so a 2-Alpha credit
    /// rendered as "0".
    #[test]
    fn a_two_alpha_credit_is_never_zero() {
        let row = json!({ "denom": "ualpha", "amount": "2" });
        let (base, _) = base_units(&row, 6);
        assert!(base / 1e6 >= 1.0, "2 Alpha must not round away, got {}", base / 1e6);
    }

    /// Ore has no sub-unit, so a display-only row is already exact.
    #[test]
    fn zero_exponent_denoms_need_no_scaling() {
        let row = json!({ "denom": "ore", "amount": "340" });
        assert_eq!(base_units(&row, 0), (340.0, true));
    }
}

#[cfg(test)]
mod allocation_tests {
    use super::{keep_live, power_change_refusal};
    use serde_json::json;

    /// The Guild API's list keeps destroyed allocations; the chain's does not.
    #[test]
    fn destroyed_allocations_are_dropped_by_whole_id() {
        let ids = ["6-79", "6-62", "6-53", "6-5"].map(String::from).to_vec();
        let chain = vec![json!({ "id": "6-53" }), json!({ "id": "6-79" }), json!({ "id": "6-80" })];
        assert_eq!(keep_live(ids, &chain), vec!["6-79", "6-53"], "order kept, 6-5 is not 6-53");
    }

    const KW: f64 = 1_000_000.0;

    /// The live shape: 5.67 kW allocated out of 6.46 kW capacity, load == the
    /// allocation. Raising it into the spare headroom is fine.
    #[test]
    fn raising_within_headroom_is_allowed() {
        assert!(power_change_refusal(6.4 * KW, 5.67 * KW, 6.46 * KW, 5.67 * KW).is_none());
    }

    /// The whole point of the guard: exceeding capacity does not merely fail,
    /// the chain brownouts and DESTROYS the allocations in creation order.
    #[test]
    fn exceeding_capacity_is_refused_with_the_reason() {
        let why = power_change_refusal(7.0 * KW, 5.67 * KW, 6.46 * KW, 5.67 * KW)
            .expect("must refuse");
        assert!(why.contains("DESTROYS"), "the reason must state the stake: {why}");
    }

    /// Exactly at capacity is the boundary and is permitted — the chain
    /// brownouts on load > capacity, not >=.
    #[test]
    fn exactly_at_capacity_is_the_boundary() {
        assert!(power_change_refusal(6.46 * KW, 5.67 * KW, 6.46 * KW, 5.67 * KW).is_none());
        assert!(power_change_refusal(6.47 * KW, 5.67 * KW, 6.46 * KW, 5.67 * KW).is_some());
    }

    /// Load already INCLUDES the allocation, so the delta is what moves it.
    /// Treating `new` as additive would refuse every legal raise.
    #[test]
    fn the_delta_moves_load_not_the_absolute_value() {
        // Lowering always frees headroom, even from a fully committed grid.
        assert!(power_change_refusal(1.0 * KW, 6.46 * KW, 6.46 * KW, 6.46 * KW).is_none());
    }

    /// A second allocation from the same source competes for the same budget.
    #[test]
    fn a_new_allocation_is_measured_from_zero() {
        // 0.79 kW of headroom: 0.5 fits, 1.0 does not.
        assert!(power_change_refusal(0.5 * KW, 0.0, 6.46 * KW, 5.67 * KW).is_none());
        assert!(power_change_refusal(1.0 * KW, 0.0, 6.46 * KW, 5.67 * KW).is_some());
    }

    #[test]
    fn negative_and_nonfinite_are_refused() {
        assert!(power_change_refusal(-1.0, 0.0, 6.46 * KW, 0.0).is_some());
        assert!(power_change_refusal(f64::NAN, 0.0, 6.46 * KW, 0.0).is_some());
    }
}

#[cfg(test)]
mod sendable_tests {
    use super::*;

    #[test]
    fn alpha_and_guild_tokens_may_be_sent() {
        assert!(is_sendable("ualpha"));
        // Proven against the production ledger — see SENDABLE_DENOMS.
        assert!(is_sendable("uguild.0-1"));
        assert!(is_sendable("uguild.0-5"));
        assert!(is_sendable("uguild.12-345"));
    }

    #[test]
    fn staking_states_are_not_balances() {
        // These are real denoms in the ledger and they are NOT spendable: a
        // free-text denom field would have offered them as if they were.
        assert!(!is_sendable("ualpha.infused"));
        assert!(!is_sendable("ualpha.defusing"));
        // Ore is not a bank asset at all.
        assert!(!is_sendable("ore"));
    }

    #[test]
    fn a_guild_token_is_refused_to_an_outside_address_as_the_chain_refuses_it() {
        // structsd v0.23.0 keeper/guild_bank_restriction.go: player address, vault, module, provider pool; else recipient_not_eligible.
        let outside = "structs1outsideoutsideoutsideoutsideoutside00";
        let why = guild_token_refusal("uguild.0-1", outside, false, false).expect("refused");
        assert!(why.contains("recipient_not_eligible") && why.contains(outside) && why.contains("guild token"), "{why}");
        assert!(guild_token_refusal("uguild.0-1", "1-88", true, false).is_none(), "a player or guild is paid into its vault");
        assert!(guild_token_refusal("uguild.0-1", outside, false, true).is_none(), "a known vault is a vault");
        assert!(guild_token_refusal("ualpha", outside, false, false).is_none(), "Alpha goes anywhere");
        assert!(guild_token_refusal("uguild.0-1.infused", outside, false, false).is_none(), "not a guild token at all (refused as unsendable elsewhere)");
    }

    #[test]
    fn the_ledger_names_a_replicant_by_its_vault_too() {
        // Pinned against the live ledger (2026-12-12): a sweep's counterparty is the replicant's vault.
        let mut names = std::collections::HashMap::new();
        names.insert("structs1signingkeyof682".to_string(), "Lorraine-Kendrick (1-682)".to_string());
        names.insert("structs1primary".to_string(), "primary".to_string());
        names.insert("structs1noid".to_string(), "Unsynced".to_string());
        let out = with_vault_names(names);
        assert_eq!(out.get("structs1tqm9l057me9pzcxfdw67raxfx8pfpn4fd4cut6").map(String::as_str), Some("Lorraine-Kendrick (1-682)"));
        assert_eq!(out.get("structs1signingkeyof682").map(String::as_str), Some("Lorraine-Kendrick (1-682)"));
        assert_eq!(out.len(), 4, "a label with no player id adds no vault");
    }

    #[test]
    fn the_guild_shape_is_not_a_prefix_match() {
        // The whole point of checking a shape rather than `starts_with`: an
        // id is digits and dashes, so nothing else rides in behind the prefix.
        assert!(!is_sendable("uguild."));
        assert!(!is_sendable("uguildX0-1"));
        assert!(!is_sendable("uguild.0-1.infused"));
        assert!(!is_sendable("uguild.../../x"));
        assert!(!is_sendable("uguild.abc"));
        assert!(!is_sendable(""));
    }
}

#[cfg(test)]
mod substation_tests {
    use super::*;

    #[test]
    fn substation_deletion_flag_reads_both_spellings() {
        assert!(substation_deletion_pending(&json!({ "Substation": { "id": "4-1", "deletion_pending": true } })));
        assert!(substation_deletion_pending(&json!({ "deletionPending": "true" })));
        assert!(!substation_deletion_pending(&json!({ "Substation": { "id": "4-1", "deletion_pending": false } })));
        assert!(!substation_deletion_pending(&json!({ "Substation": { "id": "4-1" } })));
    }
}

#[cfg(test)]
mod roster_place_tests {
    use super::*;

    #[test]
    fn a_roster_row_says_its_sector_and_whether_it_is_dark_and_nothing_it_does_not_know() {
        use crate::mcp::perception::{Snapshot, GRID_ATTRS};
        let put = |s: &mut Snapshot, id: &str, name: &str, v: u64| {
            let i = GRID_ATTRS.iter().position(|n| *n == name).unwrap();
            s.grid.entry(id.into()).or_insert([0; GRID_ATTRS.len()])[i] = v;
        };
        let mut s = Snapshot::default();
        s.players.insert("1-10".into(), json!({ "id": "1-10", "substationId": "4-1" }));
        s.players.insert("1-11".into(), json!({ "id": "1-11", "substationId": "4-1" }));
        s.players.insert("1-12".into(), json!({ "id": "1-12", "substationId": "4-9" }));
        s.planets.insert("2-10".into(), json!({ "id": "2-10", "sector": "44" }));
        s.planets.insert("2-11".into(), json!({ "id": "2-11" }));
        put(&mut s, "1-10", "load", 900);
        put(&mut s, "1-11", "load", 1100);
        put(&mut s, "1-12", "load", 1);
        put(&mut s, "4-1", "connectionCapacity", 1000);
        let mut out = json!({ "rows": [
            { "player_id": "1-10", "planet_id": "2-10" },
            { "player_id": "1-11", "planet_id": "2-11" },
            { "player_id": "1-12", "planet_id": null },
            { "player_id": "1-99", "planet_id": "2-99" },
        ] });
        place_rows(&mut out, &s);
        let r = &out["rows"];
        assert_eq!((r[0]["sector"].as_u64(), r[0]["dark"].as_bool()), (Some(44), Some(false)));
        assert_eq!((r[1]["sector"].as_u64(), r[1]["dark"].as_bool()), (Some(0), Some(true)), "over the station's share");
        assert!(r[2].get("dark").is_none(), "a station the snapshot does not hold: nobody can say");
        assert!(r[3].get("sector").is_none() && r[3].get("dark").is_none(), "a row the snapshot does not know");
    }
}
