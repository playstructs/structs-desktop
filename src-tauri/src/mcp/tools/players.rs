//! `structs_players` — create and manage agent-controlled virtual players
//! (extra players off the same mnemonic). Signing/derivation happen in JS via
//! the vplayer bridge; this tool orchestrates and keeps the public registry.

use rmcp::model::ContentBlock as Content;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;

use crate::hasher;
use crate::hasher::types::{TaskParams, TaskRegistry};
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::vplayer_bridge;
use crate::mcp::virtual_players::{VPlayerRole, VirtualPlayer, MAX_VIRTUAL_PLAYERS, REGISTRY};

#[derive(Debug, Deserialize)]
pub struct PlayerParams {
    /// "list" | "create" | "state"
    pub command: String,
    /// state/act: which virtual player (index, address, or player id).
    #[serde(default)]
    pub player: Option<String>,
    /// act: the game action to perform as the virtual player.
    #[serde(default)]
    pub action: Option<String>,
    /// act: action-specific args (same shapes as structs_action).
    #[serde(default)]
    pub args: Value,
    /// create: display name (3–20 chars, validated chain-side).
    #[serde(default)]
    pub name: Option<String>,
    /// create: HD index to use; defaults to the next free index (>= 1).
    #[serde(default)]
    pub index: Option<u32>,
    /// role: "bait" | "productive" — sets a virtual player's purpose.
    /// roster: list only virtual players with this role.
    #[serde(default)]
    pub role: Option<String>,
    /// create: guild the new player must join. Signup always goes through the
    /// ACTIVE guild's API, so a mismatch errors rather than redirecting —
    /// switch the active guild first (apply_guild_switch) for cross-guild signup.
    #[serde(default)]
    pub guild_id: Option<String>,
    /// roster: how many players to list (default 50, max 500).
    #[serde(default)]
    pub limit: Option<usize>,
    /// roster: how many players to skip before listing (paging).
    #[serde(default)]
    pub offset: Option<usize>,
}

fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

/// The roster's own verbs, for a board window.
///
/// Creating a virtual player existed only as an agent tool: the Armada page
/// names and styles the roster it already has, and nothing in the app could
/// add to it. This is the same `execute` the agent calls — the HD-index pick,
/// the count cap, the guild signup and the naming all included — gated to our
/// own board windows.
#[tauri::command]
pub async fn mcp_players(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    registry: tauri::State<'_, Arc<TaskRegistry>>,
    command: String,
    player: Option<String>,
    name: Option<String>,
    index: Option<u32>,
    role: Option<String>,
    guild_id: Option<String>,
) -> Result<String, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    // Reads and creation only. Acting AS a virtual player goes through
    // commands that each carry their own allowlist — `mcp_struct_act` (struct
    // verbs the map offers) and `terminal_player_explore` (exactly one verb).
    // Widening THIS one would hand a window every verb for every player on the
    // roster as a side effect, which is the thing those two avoid.
    if command != "list" && command != "create" && command != "state" {
        return Err(format!("{command}: this window can list, inspect and create, nothing else"));
    }
    let client = CosmosClient::new();
    let out = execute(
        &app,
        &client,
        &registry,
        PlayerParams {
            command,
            player,
            action: None,
            args: Value::Null,
            name,
            index,
            role,
            guild_id,
            limit: None,
            offset: None,
        },
    )
    .await;
    let text = out
        .iter()
        .filter_map(|c| c.as_text().map(|t| t.text.clone()))
        .collect::<Vec<_>>()
        .join("\n");
    if text.starts_with("Error:") || text.starts_with("BLOCKED:") {
        return Err(text);
    }
    Ok(text)
}

/// One struct action signed AS the player who owns the struct — the map's
/// action bar (activate, deactivate, attack, defend, defense_clear, deploy,
/// stealth_activate, stealth_deactivate, build, build_cancel) from any
/// board-family or raid window. `player` is a player id, a vplayer index or
/// "primary"; the act path refuses anyone this install does not hold a key
/// for. Its own command, on purpose: `mcp_action` is the primary acting
/// through the game window, and `mcp_players` is closed to list/create/state
/// so a window never gets every verb for every player as a side effect. This
/// door carries exactly the verbs the map offers. Who this install controls
/// is the roster (`mcp_roster`); the build picker's catalogue rides on the
/// raid state pull — neither needed a command of its own.
#[tauri::command]
pub async fn mcp_struct_act(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    registry: tauri::State<'_, Arc<TaskRegistry>>,
    player: String,
    action: String,
    args: Option<Value>,
    exact_player: Option<bool>,
) -> Result<String, String> {
    let label = window.label();
    if !crate::mcp::web_board::is_board_window(label) && !label.starts_with("raid-") {
        return Err(format!("command restricted to board and raid windows (called from '{label}')"));
    }
    // Signed from a window: YOU on the feed (mcp/feed.rs).
    let exact = label.starts_with("raid-") || exact_player.unwrap_or(false);
    let label = label.to_string();
    crate::mcp::feed::as_window(&label, struct_act_impl(&app, &registry, player, action, args.unwrap_or(Value::Null), exact)).await
}

pub async fn struct_act_impl(
    app: &tauri::AppHandle,
    registry: &Arc<TaskRegistry>,
    player: String,
    action: String,
    args: Value,
    exact_player: bool,
) -> Result<String, String> {
    const ALLOWED: &[&str] = &[
        "activate", "deactivate", "attack", "defend", "defense_clear", "deploy",
        "stealth_activate", "stealth_deactivate", "build", "build_cancel",
        // The action bar's Consume Alpha button (ConsumeAlphaOffcanvas →
        // MsgStructGeneratorInfuse).
        "generator_infuse",
    ];
    if !ALLOWED.contains(&action.as_str()) {
        return Err(format!("'{action}' is not a struct action the map offers"));
    }
    // The object picks the signer (`signer_for`, r24 A2): the acting
    // struct's owner, or for a build the player whose planet it is. The
    // map commits to its displayed player. When ownership is unreadable the explicit player stays the signer.
    // "primary" and the primary's own id both mean HD index 0.
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone());
    let object = acting_object(&action, &args).unwrap_or_else(|| player_id_of(&player, primary.as_deref()));
    let resolved = match crate::mcp::signer::signer_for(&action, &object).await {
        Ok(ref used @ crate::mcp::signer::Resolution::Held(ref signer)) => {
            if exact_player {
                let expected = serde_json::json!({ "id": player });
                crate::mcp::signer::check_signs_as(Some(&expected), used)?;
            }
            signer.player_id().to_string()
        }
        Ok(none) => return Err(format!("Error: {action} not sent · {}", none.needs_words().unwrap_or_default())),
        Err(_) => player,
    };
    let key = if primary.as_deref() == Some(resolved.as_str()) { "primary".to_string() } else { resolved };
    let client = CosmosClient::new();
    let out = execute(
        app,
        &client,
        registry,
        PlayerParams {
            command: "act".into(),
            player: Some(key),
            action: Some(action),
            args,
            name: None,
            index: None,
            role: None,
            guild_id: None,
            limit: None,
            offset: None,
        },
    )
    .await;
    let text = out
        .iter()
        .filter_map(|c| c.as_text().map(|t| t.text.clone()))
        .collect::<Vec<_>>()
        .join("\n");
    if act_text_is_failure(&text) {
        return Err(text);
    }
    Ok(text)
}

/// Pure: the struct a map action acts with (whose owner signs it); `None`
/// for a build, which acts on the player's own planet.
pub fn acting_object(action: &str, args: &Value) -> Option<String> {
    let key = match action {
        "attack" => "attacker_id",
        "defend" | "defense_clear" => "defender_id",
        "build" => return None,
        _ => "struct_id",
    };
    args.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

/// The player id a window's `player` names: "primary"/"0" → the primary, a
/// registry key (index, address, id) → its player, else as written.
fn player_id_of(player: &str, primary: Option<&str>) -> String {
    if matches!(player, "primary" | "0") {
        return primary.unwrap_or("").to_string();
    }
    REGISTRY.read().ok().and_then(|r| r.find(player).and_then(|p| p.player_id.clone())).unwrap_or_else(|| player.to_string())
}

/// The façade answers in prose. Everything it says when a message did NOT go
/// out has to come back as an error, or the map's action bar holds its lock
/// for a tx that never existed ("Executing" until the timeout) — which is
/// what a refused build did. "submitted — tx …" is the only success shape.
pub fn act_text_is_failure(text: &str) -> bool {
    let t = text.trim_start();
    let lower = t.to_ascii_lowercase();
    t.starts_with("Error:")
        || lower.starts_with("blocked:")
        || t.starts_with("No virtual player")
        || t.starts_with("Virtual player has no on-chain id")
        || t.starts_with("Unknown ")
        || lower.contains(" failed")
        || lower.contains("refused")
        || lower.contains("rejected")
}

pub async fn execute(
    app_handle: &tauri::AppHandle,
    client: &CosmosClient,
    registry: &Arc<TaskRegistry>,
    params: PlayerParams,
) -> Vec<Content> {
    match params.command.as_str() {
        "list" => {
            let players: Vec<Value> = {
                let reg = REGISTRY.read().unwrap();
                reg.players
                    .iter()
                    .map(|p| {
                        json!({
                            "index": p.index,
                            "address": p.address,
                            "player_id": p.player_id,
                            "name": p.name,
                            "role": p.role.as_str(),
                            "status": if p.player_id.is_some() { "active" } else { "pending" },
                        })
                    })
                    .collect()
            };
            vec![Content::text(
                serde_json::to_string_pretty(&json!({
                    "count": players.len(),
                    "max": if MAX_VIRTUAL_PLAYERS == 0 { json!("unlimited") } else { json!(MAX_VIRTUAL_PLAYERS) },
                    "virtual_players": players,
                }))
                .unwrap(),
            )]
        }

        // Team overview: the primary player + every virtual player in one view,
        // so an agent commanding a team sees everyone's planet/fleet/structs/
        // resources at a glance (otherwise it's dashboard + N separate states).
        // Served from local caches only — see `roster`.
        "roster" => roster(app_handle, &params),

        // Read-only power-budget view: how much the guild substation can still
        // power, salvaged from the bash bot's capacity/(connections+1) heuristic.
        "capacity" => {
            let guild_id_opt = { crate::game_state::GAME_STATE.read().unwrap().guild_id.clone() };
            let Some(gid) = guild_id_opt.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text(
                    "No guild yet — virtual players need one.\n\
                     FOR THE HUMAN: open the Structs window, sign in, and pick a guild (it \
                     covers your join fee). FOR THE AGENT: retry once the app has synced; \
                     structs_intel {query:\"whoami\"} shows sync status."
                        .to_string(),
                )];
            };
            match crate::mcp::guild_power::resolve_guild_power(client, gid).await {
                Ok(gp) => {
                    let (nvp, ours) = {
                        let reg = REGISTRY.read().unwrap();
                        let ours: std::collections::HashSet<String> =
                            reg.players.iter().filter_map(|p| p.player_id.clone()).collect();
                        (reg.players.len(), ours)
                    };
                    let primary_pid = { crate::game_state::GAME_STATE.read().unwrap().player_id.clone().unwrap_or_default() };
                    let mine = |owner: &str| -> &'static str {
                        if owner.is_empty() { "" }
                        else if owner == primary_pid { " (you)" }
                        else if ours.contains(owner) { " (your vplayer)" }
                        else { " (external)" }
                    };
                    use crate::mcp::tools::format::{format_alpha, format_power};
                    let mut out = format!(
                        "Guild power — guild {} · substation {} (owner {}{}) · reactor {} (owner {}{})\n\
                         Substation: capacity {} · {} connections · {} per connection · load {}\n\
                         Reactor: fuel {} · capacity {} · {}% commission\n\
                         One more connection → {} each.\n\
                         Headroom at ~{}/player: ~{} more players (guild-wide).\n\
                         Local virtual players: {} (hard cap: {}).\n",
                        gp.guild_id,
                        gp.substation_id, if gp.substation_owner.is_empty() { "?" } else { &gp.substation_owner }, mine(&gp.substation_owner),
                        gp.reactor_id, if gp.reactor_owner.is_empty() { "?" } else { &gp.reactor_owner }, mine(&gp.reactor_owner),
                        format_power(gp.sub_capacity), gp.sub_connection_count, format_power(gp.sub_connection_capacity), format_power(gp.sub_load),
                        format_power(gp.reactor_fuel), format_power(gp.reactor_capacity), (gp.reactor_commission * 100.0) as i64,
                        format_power(gp.share_if_one_more),
                        format_power(crate::mcp::guild_power::MIN_PLAYER_DRAW_MW), gp.supportable_more,
                        nvp,
                        if MAX_VIRTUAL_PLAYERS == 0 { "unlimited".to_string() } else { MAX_VIRTUAL_PLAYERS.to_string() },
                    );

                    // ── Self-host break-even (1 ualpha → 1 W, minus commission) ──
                    // Should the operator build their OWN substation for the vplayers
                    // instead of using the guild's free connection? Only if they can
                    // infuse enough to beat the free per-connection power.
                    let my_ualpha = match client.query_entity("player", &primary_pid).await {
                        Ok(v) => v
                            .get("playerInventory").and_then(|i| i.get("rocks")).and_then(|r| r.get("amount"))
                            .and_then(|a| a.as_str()).and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0),
                        Err(_) => 0.0,
                    };
                    let infusable_w = my_ualpha * (1.0 - gp.reactor_commission); // mW to personal capacity (1 ualpha = 1 mW)
                    let free = gp.sub_connection_capacity.max(1.0);
                    let conns = (nvp.max(1)) as f64; // self-host the vplayers
                    let self_each = infusable_w / conns;
                    // ualpha needed to MATCH free power for `conns` connections.
                    let breakeven = free * conns / (1.0 - gp.reactor_commission);
                    out.push_str(&format!(
                        "\nSelf-host break-even (build your own substation for the {} vplayers):\n\
                         Your infusable alpha: {} → ~{} personal capacity.\n\
                         Split across {} vplayers = {} each vs {} FREE from the guild → self-host {}.\n\
                         To MATCH the free power you'd need ~{} (you have {}).\n\
                         {}",
                        nvp,
                        format_alpha(my_ualpha), format_power(infusable_w),
                        nvp, format_power(self_each), format_power(free),
                        if self_each >= free { "WINS" } else { "LOSES (guild free power is better)" },
                        format_alpha(breakeven), format_alpha(my_ualpha),
                        if self_each >= free {
                            "→ Worth considering for independence/scale; sequence: infuse → MsgAllocationCreate(source=you) → MsgSubstationCreate → MsgSubstationPlayerMigrate the vplayers.\n"
                        } else {
                            "→ Keep the vplayers on the free guild substation. Better use of alpha: infuse to grow the PRIMARY's own capacity (it's near its free-connection cap) or sell surplus on the energy market.\n"
                        }
                    ));
                    vec![Content::text(out)]
                }
                Err(e) => vec![Content::text(format!("Couldn't resolve guild power: {}", e))],
            }
        }

        // Set a virtual player's purpose: bait (mine-only, ore piles up) vs
        // productive (runs the flywheel via `economy`).
        "role" => {
            let Some(key) = params.player.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text(
                    "Error: player required (index, address, or player id).".to_string(),
                )];
            };
            let roles = || {
                VPlayerRole::ALL
                    .iter()
                    .map(|r| format!("\"{}\"", r.as_str()))
                    .collect::<Vec<_>>()
                    .join(" | ")
            };
            let Some(role_str) = params.role.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text(format!("Error: role required — {}.", roles()))];
            };
            let Some(role) = VPlayerRole::parse(role_str) else {
                return vec![Content::text(format!(
                    "Error: unknown role '{}'. Use {}.",
                    role_str,
                    roles()
                ))];
            };
            let mut reg = REGISTRY.write().unwrap();
            let Some(p) = reg.players.iter_mut().find(|p| {
                p.address == key || p.player_id.as_deref() == Some(key) || p.index.to_string() == key
            }) else {
                return vec![Content::text(format!(
                    "No virtual player matches '{}'. Use structs_players list.",
                    key
                ))];
            };
            // A founder holds a community's guild: as a bot it would be
            // explored, built on and swept. Only the founding plan makes one.
            if p.role == VPlayerRole::Founder || role == VPlayerRole::Founder {
                return vec![Content::text(format!(
                    "Error: {} — founders are made only by found_guild and never change role (structs_action founder {{op:\"list\"}}).",
                    if p.role == VPlayerRole::Founder { format!("{} is a founder", p.name) } else { "no bot can become a founder".to_string() }
                ))];
            }
            p.role = role;
            let (name, idx) = (p.name.clone(), p.index);
            let _ = reg.save();
            let note = match role {
                VPlayerRole::Bait => "Decoy: mines only; ore accumulates on its planet as a lure for raiders (no refinery, no transfers).",
                VPlayerRole::Productive => "runs the flywheel: mine → refine → send alpha to the primary (drive it with structs_players economy).",
                VPlayerRole::Raider => "expendable offensive arm for auto_raid: no extractor, keeps a refinery to refine seized ore into Alpha. Losing its Command Ship is affordable — the primary never leaves home.",
                VPlayerRole::Founder => "holds a guild for the primary: no planet, never swept; made only by the founding plan.",
            };
            vec![Content::text(format!(
                "Virtual player {} (idx {}) → role {} — {}",
                name, idx, role.as_str(), note
            ))]
        }

        // Flywheel planner: for each PRODUCTIVE virtual player, name the next
        // step (mine → refine → send alpha to primary). Advises — execution stays
        // on the audited `act` path so nothing signs implicitly. Drive it in a loop.
        "economy" => {
            let (primary_alpha, primary_pid, guild_id) = {
                let gs = crate::game_state::GAME_STATE.read().unwrap();
                (
                    gs.alpha.unwrap_or(0.0),
                    gs.player_id.clone().unwrap_or_default(),
                    gs.guild_id.clone().unwrap_or_default(),
                )
            };
            let productive: Vec<(u32, String, Option<String>)> = {
                let reg = REGISTRY.read().unwrap();
                reg.players
                    .iter()
                    .filter(|p| p.role == VPlayerRole::Productive)
                    .map(|p| (p.index, p.name.clone(), p.player_id.clone()))
                    .collect()
            };
            let mut out = String::new();
            out.push_str("⚙ Flywheel plan — productive players → primary → reactor\n");
            if productive.is_empty() {
                out.push_str(
                    "No productive players. Set one: structs_players role {player:<idx>, role:\"productive\"}.\n\
                     (Decoys, role bait, just mine; their ore stays on-planet as a lure for raiders.)\n",
                );
                return vec![Content::text(out)];
            }
            const MIN_SEND_UALPHA: f64 = 1_000_000.0; // ~1 alpha
            for (index, name, player_id) in productive {
                let Some(pid) = player_id else {
                    out.push_str(&format!("  [idx {}] {} — signup pending\n", index, name));
                    continue;
                };
                let (ore, alpha_raw) = match client.query_entity("player", &pid).await {
                    Ok(v) => {
                        let numf = |val: Option<&Value>| -> f64 {
                            match val {
                                Some(Value::String(s)) => s.parse().unwrap_or(0.0),
                                Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
                                _ => 0.0,
                            }
                        };
                        (
                            numf(v.get("gridAttributes").and_then(|g| g.get("ore"))),
                            numf(v.get("playerInventory").and_then(|i| i.get("rocks")).and_then(|r| r.get("amount"))),
                        )
                    }
                    Err(_) => (0.0, 0.0),
                };
                let step = if alpha_raw >= MIN_SEND_UALPHA && !primary_pid.is_empty() {
                    format!(
                        "send {} → primary: structs_players act {{player:{}, action:\"player_send\", args:{{to:\"{}\", amount:\"{:.0}\"}}}}",
                        crate::mcp::tools::format::format_alpha(alpha_raw), index, primary_pid, alpha_raw
                    )
                } else if ore > 0.0 {
                    format!(
                        "refine ore→alpha: structs_players act {{player:{}, action:\"refine\", args:{{struct_id:<refinery>}}}} (build a refinery first if it has none)",
                        index
                    )
                } else {
                    format!(
                        "mine: structs_players act {{player:{}, action:\"mine\", args:{{struct_id:<extractor>}}}}",
                        index
                    )
                };
                out.push_str(&format!(
                    "  [idx {}] {} {} — ore {:.0} · alpha {} → {}\n",
                    index, pid, name, ore, crate::mcp::tools::format::format_alpha(alpha_raw), step
                ));
            }
            // Ownership-aware infuse guidance. Infusing a reactor grows the
            // INFUSER's personal capacity (96%) + the reactor's capacity (4%
            // commission) — it does NOT grow any substation. Whether that helps
            // the vplayers depends on who owns the entry substation they draw
            // from (resolved live — no hardcoded assumption; works for any guild).
            let gp = if guild_id.is_empty() {
                None
            } else {
                crate::mcp::guild_power::resolve_guild_power(client, &guild_id).await.ok()
            };
            const PRIMARY_INFUSE_MIN_UALPHA: f64 = 10_000_000.0;
            let infuse_lead = if primary_alpha >= PRIMARY_INFUSE_MIN_UALPHA {
                format!("\nPrimary alpha {} → ready to infuse the guild reactor", crate::mcp::tools::format::format_alpha(primary_alpha))
            } else {
                format!("\nPrimary alpha {} (infuse the reactor once it builds up)", crate::mcp::tools::format::format_alpha(primary_alpha))
            };
            out.push_str(&infuse_lead);
            match &gp {
                Some(gp) => {
                    // "Ours" = the primary + every registered vplayer player id.
                    let mut ours: std::collections::HashSet<String> = {
                        let reg = REGISTRY.read().unwrap();
                        reg.players.iter().filter_map(|p| p.player_id.clone()).collect()
                    };
                    if !primary_pid.is_empty() {
                        ours.insert(primary_pid.clone());
                    }
                    let we_own_sub = !gp.substation_owner.is_empty() && ours.contains(&gp.substation_owner);
                    out.push_str(&format!(
                        " — infusing grows the infuser's PERSONAL capacity (96%; 4% commission to the reactor). It does NOT auto-grow substation {} (owner {}), which is what powers the vplayers.\n",
                        gp.substation_id,
                        if gp.substation_owner.is_empty() { "?" } else { &gp.substation_owner }
                    ));
                    if we_own_sub {
                        out.push_str(&format!(
                            "✓ You own substation {} — to close the loop, after infusing, connect/grow an Allocation INTO it (MsgSubstationAllocationConnect / MsgAllocationUpdate). That raises connectionCapacity ({} now) for ALL {} connected players.\n",
                            gp.substation_id, crate::mcp::tools::format::format_power(gp.sub_connection_capacity), gp.sub_connection_count
                        ));
                    } else {
                        out.push_str(
                            "↳ You do NOT own that substation, so this flywheel makes the PRIMARY stronger (more personal capacity to build/power its own structs) — it can't grow the vplayers' shared pool. The vplayers already have ample headroom anyway.\n",
                        );
                    }
                }
                None => {
                    out.push_str(" (couldn't resolve guild power to assess substation ownership).\n");
                }
            }
            vec![Content::text(out)]
        }

        // Guided "owned hub" infrastructure planner — emits the exact, authorized
        // tx sequence to infuse → route capacity to a substation → feed the guild
        // pool (and the springboard to sell energy later). ADVISORY: it spends
        // real alpha and creates standing/outward infrastructure, so it only
        // PLANS — you execute the steps deliberately. See [[structs_power_model]].
        "infra" => {
            let mode = params
                .args
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("hub")
                .to_lowercase();
            let infuse_arg = params.args.get("infuse_ualpha").and_then(|v| v.as_f64());
            let keep_arg = params.args.get("keep_w").and_then(|v| v.as_f64());
            // Who owns the hub / runs the steps: default the primary; a vplayer
            // host means every step is runnable now via `act {tx}` (raw signing).
            let host = params.player.clone();

            let (primary_pid, guild_id) = {
                let gs = crate::game_state::GAME_STATE.read().unwrap();
                (
                    gs.player_id.clone().unwrap_or_default(),
                    gs.guild_id.clone().unwrap_or_default(),
                )
            };
            if guild_id.is_empty() {
                return vec![Content::text("No guild id synced yet — open the app and log in.".to_string())];
            }
            let gp = match crate::mcp::guild_power::resolve_guild_power(client, &guild_id).await {
                Ok(g) => g,
                Err(e) => return vec![Content::text(format!("Couldn't resolve guild power: {}", e))],
            };

            // Resolve the HOST player's alpha + struct draw (defaults to primary).
            let (host_pid, host_label) = match host.as_deref() {
                Some(key) => {
                    let reg = REGISTRY.read().unwrap();
                    match reg.find(key) {
                        Some(p) => (
                            p.player_id.clone().unwrap_or_default(),
                            format!("vplayer {} ({})", p.name, p.player_id.clone().unwrap_or_default()),
                        ),
                        None => return vec![Content::text(format!("No virtual player matches '{}'.", key))],
                    }
                }
                None => (primary_pid.clone(), format!("primary {}", primary_pid)),
            };
            if host_pid.is_empty() {
                return vec![Content::text("Host player has no on-chain id yet.".to_string())];
            }

            let (alpha_ualpha, structs_load) = match client.query_entity("player", &host_pid).await {
                Ok(v) => {
                    let numf = |val: Option<&Value>| -> f64 {
                        match val {
                            Some(Value::String(s)) => s.parse().unwrap_or(0.0),
                            Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
                            _ => 0.0,
                        }
                    };
                    (
                        numf(v.get("playerInventory").and_then(|i| i.get("rocks")).and_then(|r| r.get("amount"))),
                        numf(v.get("gridAttributes").and_then(|g| g.get("structsLoad"))),
                    )
                }
                Err(e) => return vec![Content::text(format!("Couldn't read host {} state: {}", host_pid, e))],
            };

            let plan = crate::mcp::guild_power::plan_infra(
                alpha_ualpha,
                structs_load,
                gp.reactor_commission,
                gp.sub_connection_count,
                infuse_arg,
                keep_arg,
            );

            let is_vplayer_host = host.is_some();
            let m = |w: f64| crate::mcp::tools::format::format_power(w);
            // v0.22: the diversity bonus moves with every infuse — sometimes
            // against it. Say so, and name a better reactor when it does.
            let bonus_line = match crate::mcp::tools::infusions::infuse_effect(client, &host_pid, &gp.reactor_id, plan.infuse_ualpha, gp.reactor_commission).await {
                Ok((gained, bonus)) if gained + bonus < 0.0 => {
                    let better = crate::mcp::tools::infusions::plan_infuse_target(client, &host_pid, plan.infuse_ualpha, None)
                        .await
                        .ok()
                        .flatten()
                        .map(|(id, _, net)| format!(" Better: reactor {id} (net +{}).", m(net)))
                        .unwrap_or_default();
                    format!(
                        "⚠ Diversity bonus: {} — this infuse LOWERS the host's power by {} net (portfolio too concentrated in {}).{}\n\n",
                        m(bonus), m(-(gained + bonus)), gp.reactor_id, better
                    )
                }
                Ok((gained, bonus)) => format!("Diversity bonus: {}{} → net +{} personal capacity.\n\n", if bonus >= 0.0 { "+" } else { "" }, m(bonus), m(gained + bonus)),
                Err(_) => String::new(),
            };
            let mut out = String::new();
            out.push_str(&format!(
                "⚙ INFRASTRUCTURE PLAN ({} mode) — host {}\n\
                 Host alpha {} · struct draw {} · guild sub {} ({} conns, {} free/conn) · reactor {} (validator {}, {}% commission)\n\n\
                 Amounts: infuse {} → +{} personal capacity ({} lost to commission).\n\
                 Keep {} for your own expansion · donate {} into the shared pool.\n\
                 ⚠ Dilution: donating into a {}-connection substation returns only {} to YOUR connection (you subsidize the others). Self-expansion comes free from the kept capacity; donating is guild-support/positioning.\n\n",
                mode, host_label,
                crate::mcp::tools::format::format_alpha(alpha_ualpha), m(structs_load), gp.substation_id, gp.sub_connection_count, m(gp.sub_connection_capacity),
                gp.reactor_id, if gp.reactor_validator.is_empty() { "?" } else { &gp.reactor_validator }, (gp.reactor_commission * 100.0) as i64,
                crate::mcp::tools::format::format_alpha(plan.infuse_ualpha), m(plan.gained_capacity_mw), m(plan.commission_mw),
                m(plan.keep_mw), m(plan.donate_mw),
                gp.sub_connection_count, m(plan.own_share_gain_mw),
            ));
            out.push_str(&bonus_line);

            // Build the ordered tx sequence. For a vplayer host, emit ready-to-run
            // `act {tx}` calls (raw signing handles every msg today). For the
            // primary, emit the msgs + the honest execution route.
            let donate_s = format!("{:.0}", plan.donate_mw);
            let infuse_s = format!("{:.0}", plan.infuse_ualpha);
            let wrap = |type_url: &str, msg: String, route: &str| -> String {
                if is_vplayer_host {
                    format!(
                        "   structs_players act {{player:\"{}\", action:\"tx\", args:{{type_url:\"{}\", msg:{}}}}}\n",
                        host.as_deref().unwrap_or(""), type_url, msg
                    )
                } else {
                    format!("   {} {}   [{}]\n", type_url, msg, route)
                }
            };
            out.push_str("Sequence:\n");
            // 1) Infuse (delegate to the reactor's validator).
            out.push_str("1. Infuse alpha → personal capacity:\n");
            out.push_str(&wrap(
                "/structs.structs.MsgReactorInfuse",
                format!("{{\"ownerId\":\"{}\",\"validatorAddress\":\"{}\",\"amount\":{{\"denom\":\"ualpha\",\"amount\":\"{}\"}}}}", host_pid, gp.reactor_validator, infuse_s),
                "primary: do in-app (reactor infuse/staking isn't on the primary tx bridge)",
            ));
            if mode == "direct" {
                // SINGLE-ALLOCATION POLICY: if the host already feeds the guild
                // substation with a dynamic allocation, GROW that one allocation
                // (MsgAllocationUpdate) rather than mint a new one each cycle —
                // simpler for us and lighter on-chain. The update capacity
                // double-count bug that once forced create-new is fixed, so
                // raising an existing allocation into freed/infused capacity works.
                // Only bootstrap a new allocation when none exists yet.
                let existing = match crate::mcp::guild_power::find_dynamic_allocation(client, &host_pid, &gp.substation_id).await {
                    Ok(e) => e,
                    Err(e) => return vec![Content::text(format!("Error: could not check for an existing allocation, so none was made: {e}"))],
                };
                match existing {
                    Some((aid, cur_power)) => {
                        let new_power = cur_power.saturating_add(plan.donate_mw as u64);
                        out.push_str(&format!(
                            "2. GROW your existing allocation {} into the guild pool (single-allocation policy — {} → {}):\n",
                            aid, crate::mcp::tools::format::power_pair(cur_power as f64, new_power as f64).0, crate::mcp::tools::format::power_pair(cur_power as f64, new_power as f64).1,
                        ));
                        out.push_str(&wrap(
                            "/structs.structs.MsgAllocationUpdate",
                            format!("{{\"allocationId\":\"{}\",\"power\":\"{}\"}}", aid, new_power),
                            "primary: sign via act {player:0, tx} (bypasses the tx bridge)",
                        ));
                    }
                    None => {
                        out.push_str("2. Allocate your capacity toward the guild pool (dynamic — FIRST/bootstrap allocation, keep just this one):\n");
                        out.push_str(&wrap(
                            "/structs.structs.MsgAllocationCreate",
                            format!("{{\"controller\":\"{}\",\"sourceObjectId\":\"{}\",\"allocationType\":\"dynamic\",\"power\":\"{}\"}}", host_pid, host_pid, donate_s),
                            "primary: sign via act {player:0, tx}",
                        ));
                        out.push_str("3. Connect that allocation to the guild substation (NO guild-owner permission needed):\n");
                        out.push_str(&wrap(
                            "/structs.structs.MsgSubstationAllocationConnect",
                            format!("{{\"allocationId\":\"<id from step 2>\",\"destinationId\":\"{}\"}}", gp.substation_id),
                            "primary: sign via act {player:0, tx}",
                        ));
                    }
                }
            } else {
                // HUB: build an owned substation S, then feed the guild from it.
                out.push_str("2. Allocate capacity from yourself (dynamic — NOT automated, which would route 100%):\n");
                out.push_str(&wrap(
                    "/structs.structs.MsgAllocationCreate",
                    format!("{{\"controller\":\"{}\",\"sourceObjectId\":\"{}\",\"allocationType\":\"dynamic\",\"power\":\"{}\",\"destinationId\":\"\"}}", host_pid, host_pid, donate_s),
                    "primary: allocation_create on bridge (needs tool arm) / in-app",
                ));
                out.push_str("3. Create YOUR substation S from that allocation (this is the hub you own → can host a Provider to SELL later):\n");
                out.push_str(&wrap(
                    "/structs.structs.MsgSubstationCreate",
                    "{\"allocationId\":\"<id from step 2>\"}".to_string(),
                    "primary: NOT on the tx bridge — do in-app",
                ));
                out.push_str("4. Allocate from S toward the guild pool (dynamic, adjustable / re-pointable):\n");
                out.push_str(&wrap(
                    "/structs.structs.MsgAllocationCreate",
                    format!("{{\"controller\":\"{}\",\"sourceObjectId\":\"<S id from step 3>\",\"allocationType\":\"dynamic\",\"power\":\"{}\",\"destinationId\":\"\"}}", host_pid, donate_s),
                    "primary: bridge / in-app",
                ));
                out.push_str("5. Connect S's allocation to the guild substation (NO guild-owner permission needed):\n");
                out.push_str(&wrap(
                    "/structs.structs.MsgSubstationAllocationConnect",
                    format!("{{\"allocationId\":\"<id from step 4>\",\"destinationId\":\"{}\"}}", gp.substation_id),
                    "primary: NOT on the tx bridge — do in-app",
                ));
                out.push_str("(later) Sell surplus: MsgProviderCreate {substationId:S, rate, accessPolicy, capacity/duration min/max} — a Provider attaches to a substation you own.\n");
            }
            out.push_str(&format!(
                "\nExecutable now? {}\nNothing here auto-signs — run the steps yourself. Verify after each: structs_players capacity (watch substation {} connectionCapacity rise).\n",
                if is_vplayer_host {
                    "YES — host is a vplayer, so each step runs via the raw `act {tx}` calls above (fund it first via structs_action transfer if it has no alpha)."
                } else {
                    "PARTIALLY — the primary tx bridge wires allocation_create + substation_player_connect, but reactor infuse / substation_create / substation_allocation_connect are not, so do those in-app. To test fully via MCP, re-run with player:<vplayer idx> as the host."
                },
                gp.substation_id,
            ));
            vec![Content::text(out)]
        }

        // Configure / inspect the native auto-harvest loop (mine + refine when a
        // struct's PoW difficulty decays to ≤ the threshold). Args: enabled,
        // difficulty, interval_secs, refine, include_primary, now (force a scan).
        "harvest" => {
            let mut cfg = crate::mcp::auto_harvest::get();
            let a = &params.args;
            let mut changed = false;
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("difficulty").and_then(|v| v.as_u64()) {
                cfg.difficulty_threshold = v.clamp(1, 64);
                changed = true;
            }
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(60);
                changed = true;
            }
            if let Some(v) = a.get("refine").and_then(|v| v.as_bool()) {
                cfg.refine = v;
                changed = true;
            }
            if let Some(v) = a.get("auto_explore").and_then(|v| v.as_bool()) {
                cfg.auto_explore = v;
                changed = true;
            }
            if let Some(v) = a.get("include_primary").and_then(|v| v.as_bool()) {
                cfg.include_primary = v;
                changed = true;
            }
            if changed {
                crate::mcp::auto_harvest::set(cfg.clone());
            }
            let force_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            if force_now && cfg.enabled {
                let app = app_handle.clone();
                tokio::spawn(async move {
                    crate::mcp::auto_harvest::tick(&app, true).await;
                });
            }
            vec![Content::text(format!(
                "Auto-harvest {} — mine/refine each owned struct once its difficulty decays to ≤ {} · scans every {}s · refine {} · auto_explore {} · include_primary {}.{}\n{}",
                if cfg.enabled { "ON" } else { "OFF" },
                cfg.difficulty_threshold,
                cfg.interval_secs,
                cfg.refine,
                cfg.auto_explore,
                cfg.include_primary,
                if changed { " (updated)" } else { "" },
                if force_now && cfg.enabled {
                    "Triggered an immediate scan — ripe extractors/refineries will start hashing now.".to_string()
                } else {
                    "Higher difficulty = more aggressive (harvest sooner, pricier proof); ~10 ≈ every ~6h, ~1 ≈ near-instant ~23h. Set {enabled:true} to run it, {now:true} to scan immediately.".to_string()
                }
            ))]
        }

        // Configure / inspect the native auto-FILL loop (auto-initiate builds in
        // free slots + auto-complete them as PoW ripens). Args: enabled,
        // complete_difficulty, interval_secs, include_primary, now (force a scan).
        "autobuild" => {
            let mut cfg = crate::mcp::auto_build::get();
            let a = &params.args;
            let mut changed = false;
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("complete_difficulty").and_then(|v| v.as_u64()) {
                cfg.complete_difficulty = v.clamp(1, 64);
                changed = true;
            }
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(60);
                changed = true;
            }
            if let Some(v) = a.get("include_primary").and_then(|v| v.as_bool()) {
                cfg.include_primary = v;
                changed = true;
            }
            if changed {
                crate::mcp::auto_build::set(cfg.clone());
            }
            let force_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            if force_now && cfg.enabled {
                let app = app_handle.clone();
                tokio::spawn(async move {
                    crate::mcp::auto_build::tick(&app, true).await;
                });
            }
            vec![Content::text(format!(
                "Auto-fill (build-out) {} — fills each vplayer's free slots one build/scan (charge + power gated: OSG/shields → fleet defenders → Ore Bunkers), and auto-completes builds at difficulty ≤ {} · scans every {}s · include_primary {}.{}\n{}",
                if cfg.enabled { "ON" } else { "OFF" },
                cfg.complete_difficulty,
                cfg.interval_secs,
                cfg.include_primary,
                if changed { " (updated)" } else { "" },
                if force_now && cfg.enabled {
                    "Triggered an immediate scan.".to_string()
                } else {
                    "Set {enabled:true} to run it, {now:true} to scan immediately. It idles once every slot is full.".to_string()
                }
            ))]
        }

        // Native auto-defense: assign each productive vplayer's idle combat structs
        // to defend its refinery (MsgStructDefenseSet), continuously as new structs
        // come online. One assignment per player per scan (1 charge). Off by default.
        "autodefend" => {
            let mut cfg = crate::mcp::auto_defend::get();
            let a = &params.args;
            let mut changed = false;
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(60);
                changed = true;
            }
            if let Some(v) = a.get("include_bait").and_then(|v| v.as_bool()) {
                cfg.include_bait = v;
                changed = true;
            }
            if changed {
                crate::mcp::auto_defend::set(cfg.clone());
            }
            let force_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            if force_now && cfg.enabled {
                let app = app_handle.clone();
                tokio::spawn(async move {
                    crate::mcp::auto_defend::tick(&app, true).await;
                });
            }
            vec![Content::text(format!(
                "Auto-defense {} — assigns each productive vplayer's idle combat structs to defend its refinery (one defender/scan, charge-paced) · scans every {}s · include_bait {}.{}\n{}",
                if cfg.enabled { "ON" } else { "OFF" },
                cfg.interval_secs,
                cfg.include_bait,
                if changed { " (updated)" } else { "" },
                if force_now && cfg.enabled {
                    "Triggered an immediate scan.".to_string()
                } else {
                    "Set {enabled:true} to run it, {now:true} to scan immediately. It idles once all defenders are assigned.".to_string()
                }
            ))]
        }

        // ── Raid-response loop (defensive combat automation) ──
        // The whole raid window is ~4 minutes, so this loop reacts on the raid
        // alarm rather than on damage, and prefers the raider's Command Ship
        // (16/16 of all recorded `attackerDefeated` outcomes came from killing it).
        "autoresponse" | "response" => {
            use crate::mcp::auto_response as ar;
            let mut cfg = ar::get();
            let a = &params.args;
            let mut changed = false;
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("autonomy").and_then(|v| v.as_str()) {
                cfg.autonomy = match v.to_ascii_lowercase().as_str() {
                    "auto" => ar::Autonomy::Auto,
                    _ => ar::Autonomy::Advise,
                };
                changed = true;
            }
            // Keep the floor at 5 s: the loop is deliberately fast, but a
            // 0-second interval would spin the event drain on every sync tick.
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(5);
                changed = true;
            }
            if let Some(v) = a.get("max_shots_per_hour").and_then(|v| v.as_u64()) {
                cfg.max_shots_per_hour = v as usize;
                changed = true;
            }
            if let Some(v) = a.get("include_primary_shooters").and_then(|v| v.as_bool()) {
                cfg.include_primary_shooters = v;
                changed = true;
            }
            if changed {
                ar::set(cfg.clone());
            }
            let force_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            if force_now && cfg.enabled {
                let app = app_handle.clone();
                tokio::spawn(async move { ar::tick(&app, true).await });
            }
            let (used, cap) = ar::shot_budget();
            vec![Content::text(format!(
                "Raid response {} ({:?}) — scans every {}s · budget {}/{} shots this hour · primary shoots {}{}\n{}",
                if cfg.enabled { "ON" } else { "OFF" },
                cfg.autonomy,
                cfg.interval_secs,
                used,
                cap,
                cfg.include_primary_shooters,
                if changed { " (updated)" } else { "" },
                if cfg.enabled {
                    "In `advise` it posts its shot plan as a Needs-you row (Military) and fires nothing; set autonomy:\"auto\" to have it fire."
                } else {
                    "Set {enabled:true} to arm it. It starts in `advise`, so it will show you the shot plan before it ever signs."
                }
            ))]
        }

        // ── Raid target-selection loop (offensive combat automation) ──
        "profile" | "profiles" => {
            fn yn(b: bool) -> &'static str { if b { "yes" } else { "no" } }
            use crate::mcp::profile as pr;
            let a = &params.args;
            let action = a.get("action").and_then(|v| v.as_str()).unwrap_or("list");
            let id = a.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();

            let render = |p: &pr::Profile| -> String {
                let pv = pr::preview(p, 8);
                let caps = &p.capabilities;
                let mut out = format!(
                    "{} — {}\n  capabilities: raids {} · refines {} · sweeps {} · defends {} · explore-when-drained {}\n                       temperament: temp {:.2} (max {:.2}) · mistakes {:.0}% (max {:.0}%)\n",
                    p.id, p.label,
                    yn(caps.raids), yn(caps.refines), yn(caps.sweeps_alpha),
                    yn(caps.auto_defends), yn(caps.explore_when_drained_only),
                    p.temperament.temperature, p.limits.temperature_max,
                    p.temperament.mistake_rate * 100.0, p.limits.mistake_rate_max * 100.0,
                );
                out.push_str(&format!(
                    "  defends (priority order, {} guard(s) on primary, {} on its blocker):\n",
                    p.capabilities.auto_defends.then_some(p.defence.guards_on_primary).unwrap_or(0),
                    p.defence.guards_on_blocker,
                ));
                for (i, e) in p.defence.protect.iter().enumerate() {
                    let by = match e {
                        pr::ProtectEntry::Detailed { by, .. } if !by.is_empty() =>
                            format!("  (only: {})", by.join(", ")),
                        _ => String::new(),
                    };
                    out.push_str(&format!(
                        "    {:>2}. {:<26} weight {:.1}{}\n",
                        i + 1, e.type_name(), e.weight(), by
                    ));
                }
                out.push_str(&format!("  loadout ({} rows):\n", p.loadout.len()));
                for (i, e) in p.loadout.iter().enumerate() {
                    out.push_str(&format!(
                        "    {:>2}. {:<7} {:<6} {:<26} x{}\n",
                        i + 1, e.target, e.ambit, e.type_name, e.want
                    ));
                }
                out.push_str(&format!(
                    "  PREVIEW after 8 builds: {}{}{}\n",
                    pv.verdict,
                    if pv.blind.is_empty() { String::new() } else { format!(" — no viable shot into [{}]", pv.blind.join(", ")) },
                    match pv.covered_after {
                        Some(n) => format!(" · all four ambits answered after {n} build(s)"),
                        None => " · never answers all four".to_string(),
                    }
                ));
                if !pv.unknown_types.is_empty() {
                    out.push_str(&format!(
                        "  WARNING: unknown struct type(s): {}\n", pv.unknown_types.join(", ")
                    ));
                }
                out
            };

            match action {
                "list" => {
                    let all = pr::list();
                    let builtin: Vec<&pr::Profile> =
                        all.iter().filter(|p| pr::BUILTIN.iter().any(|b| b.id == p.id)).collect();
                    let custom: Vec<&pr::Profile> =
                        all.iter().filter(|p| !pr::BUILTIN.iter().any(|b| b.id == p.id)).collect();
                    let line = |p: &pr::Profile| {
                        let pv = pr::preview(p, 8);
                        format!("  {:<18} {:<10} {} row(s) — {}\n", p.id, p.temperament_label(), p.loadout.len(), pv.verdict)
                    };
                    let mut out = String::from("Behaviour profiles\n\nBuilt-in (fork these):\n");
                    for p in builtin { out.push_str(&line(p)); }
                    out.push_str(if custom.is_empty() { "\nCustom: none yet\n" } else { "\nCustom:\n" });
                    for p in custom { out.push_str(&line(p)); }
                    out.push_str(
                        "\nprofile {action:'show'|'fork'|'rename'|'set'|'delete'|'assign', id, ...}\n\
                         Assign with {action:'assign', player:'1-2136', id:'vulture'}.\n",
                    );
                    return vec![Content::text(out)];
                }
                "show" | "preview" => {
                    if id.is_empty() {
                        return vec![Content::text("profile show: which id? (use action:'list')".to_string())];
                    }
                    return vec![Content::text(render(&pr::find(&id)))];
                }
                "fork" => {
                    let from = a.get("from").and_then(|v| v.as_str()).unwrap_or("bait");
                    if id.is_empty() {
                        return vec![Content::text("profile fork: give the new profile an id".to_string())];
                    }
                    let mut p = pr::find(from);
                    p.id = id.clone();
                    p.label = a.get("label").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
                    return match pr::set(p) {
                        Ok(p) => vec![Content::text(format!("forked '{from}' →\n{}", render(&p)))],
                        Err(e) => vec![Content::text(format!("profile rejected: {e}"))],
                    };
                }
                "set" => {
                    // Whole-document write; the board uses row-scoped edits.
                    let Some(doc) = a.get("profile") else {
                        return vec![Content::text(
                            "profile set: pass the whole document as {profile:{...}}".to_string(),
                        )];
                    };
                    let p: pr::Profile = match serde_json::from_value(doc.clone()) {
                        Ok(p) => p,
                        Err(e) => return vec![Content::text(format!("profile is not readable: {e}"))],
                    };
                    return match pr::set(p) {
                        Ok(p) => vec![Content::text(format!("saved\n{}", render(&p)))],
                        Err(e) => vec![Content::text(format!("profile rejected: {e}"))],
                    };
                }
                "rename" => {
                    let to = a.get("new_id").and_then(|v| v.as_str()).unwrap_or("");
                    let label = a.get("label").and_then(|v| v.as_str());
                    return match pr::rename(&id, to, label) {
                        Ok(p) => vec![Content::text(format!("renamed\n{}", render(&p)))],
                        Err(e) => vec![Content::text(format!("rename rejected: {e}"))],
                    };
                }
                "delete" => {
                    return match pr::remove(&id) {
                        Ok(()) => vec![Content::text(format!("deleted profile '{id}'"))],
                        Err(e) => vec![Content::text(e)],
                    };
                }
                "assign" => {
                    let Some(who) = a.get("player").and_then(|v| v.as_str()) else {
                        return vec![Content::text("profile assign: which player?".to_string())];
                    };
                    // An empty id clears the assignment, falling back to the
                    // built-in named by the player's role.
                    let next = if id.is_empty() { None } else { Some(id.clone()) };
                    if let Some(want) = &next {
                        if !pr::list().iter().any(|p| &p.id == want) {
                            return vec![Content::text(format!("no profile '{want}' (action:'list')"))];
                        }
                    }
                    return match crate::mcp::virtual_players::set_profile(who, next.clone()) {
                        Ok(name) => vec![Content::text(match next {
                            Some(p) => format!("{name} → profile '{p}'"),
                            None => format!("{name} → cleared; falls back to its role's built-in"),
                        })],
                        Err(e) => vec![Content::text(e)],
                    }
                }
                other => {
                    return vec![Content::text(format!(
                        "profile: unknown action '{other}' (list|show|fork|set|delete|assign)"
                    ))]
                }
            }
        }
        "variance" | "personality" => {
            use crate::mcp::variance as vr;
            let mut cfg = vr::get();
            let a = &params.args;
            // Preset first: it rewrites every temperament, so explicit edits in
            // the same call must be applied after it and win. Same ordering
            // rule as `posture` on the raid loop.
            if let Some(v) = a.get("preset").and_then(|v| v.as_str()) {
                let p = match v.to_ascii_lowercase().as_str() {
                    "off" | "none" => vr::VariancePreset::Off,
                    "measured" => vr::VariancePreset::Measured,
                    "human" => vr::VariancePreset::Human,
                    "wild" => vr::VariancePreset::Wild,
                    other => {
                        return vec![Content::text(format!(
                            "variance: unknown preset '{other}' (off|measured|human|wild)"
                        ))]
                    }
                };
                cfg.apply_preset(p);
            }
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
            }
            // Per-role overrides, e.g. {"raider": {"temperature": 0.6}}.
            // Clamped: a temperature above ~2 is indistinguishable from uniform
            // noise, and a hesitation longer than the raid window is a forfeit.
            fn apply_overrides(t: &mut vr::Temperament, o: &serde_json::Value) {
                if let Some(v) = o.get("temperature").and_then(|v| v.as_f64()) {
                    t.temperature = v.clamp(0.0, 5.0);
                }
                if let Some(v) = o.get("mistake_rate").and_then(|v| v.as_f64()) {
                    t.mistake_rate = v.clamp(0.0, 1.0);
                }
                if let Some(v) = o.get("hesitate_min_ms").and_then(|v| v.as_u64()) {
                    t.hesitate_min_ms = v.min(30_000);
                }
                if let Some(v) = o.get("hesitate_max_ms").and_then(|v| v.as_u64()) {
                    t.hesitate_max_ms = v.min(30_000);
                }
            }
            for (key, slot) in [
                ("raider", &mut cfg.raider),
                ("bait", &mut cfg.bait),
                ("productive", &mut cfg.productive),
                ("primary", &mut cfg.primary),
            ] {
                if let Some(o) = a.get(key) {
                    apply_overrides(slot, o);
                }
            }
            vr::set(cfg.clone());
            let line = |name: &str, t: &vr::Temperament| {
                format!(
                    "  {name:<11} temperature {:.2} · mistakes {:.0}% · hesitates {}-{}ms",
                    t.temperature,
                    t.mistake_rate * 100.0,
                    t.hesitate_min_ms,
                    t.hesitate_max_ms
                )
            };
            return vec![Content::text(format!(
                "variance {} — preset {}\n{}\n{}\n{}\n{}\n\nHard gates are never sampled: vetoed players, \
                 closed raid windows, unreachable targets and useless defence pairings stay impossible \
                 at every temperature.",
                if cfg.enabled { "ON" } else { "off" },
                serde_json::to_string(&cfg.preset).unwrap_or_default().trim_matches('"'),
                line("raider", &cfg.raider),
                line("bait", &cfg.bait),
                line("productive", &cfg.productive),
                line("primary", &cfg.primary),
            ))];
        }
        "autoraid" | "raid_loop" => {
            use crate::mcp::auto_raid as arl;
            let mut cfg = arl::get();
            let a = &params.args;
            let mut changed = false;
            // Posture first: it rewrites the gates, so explicit gate args in the
            // same call must be applied after it and win.
            if let Some(v) = a.get("posture").and_then(|v| v.as_str()) {
                let p = match v.to_ascii_lowercase().as_str() {
                    "cautious" => arl::RaidPosture::Cautious,
                    "opportunist" => arl::RaidPosture::Opportunist,
                    "aggressive" => arl::RaidPosture::Aggressive,
                    other => {
                        return vec![Content::text(format!(
                            "posture '{other}' unknown — use cautious | opportunist | aggressive."
                        ))]
                    }
                };
                cfg.apply_posture(p);
                changed = true;
            }
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("autonomy").and_then(|v| v.as_str()) {
                cfg.autonomy = match v.to_ascii_lowercase().as_str() {
                    "auto" => crate::mcp::auto_response::Autonomy::Auto,
                    _ => crate::mcp::auto_response::Autonomy::Advise,
                };
                changed = true;
            }
            for (key, slot) in [
                ("min_ore", &mut cfg.min_ore),
                ("min_score", &mut cfg.min_score),
                ("w_ore", &mut cfg.w_ore),
                ("w_opening", &mut cfg.w_opening),
                ("w_weakness", &mut cfg.w_weakness),
                ("w_grudge", &mut cfg.w_grudge),
            ] {
                if let Some(v) = a.get(key).and_then(|v| v.as_f64()) {
                    *slot = v;
                    changed = true;
                }
            }
            for (key, slot) in [
                ("give_up_after_mins", &mut cfg.give_up_after_mins),
                ("target_cooldown_mins", &mut cfg.target_cooldown_mins),
            ] {
                if let Some(v) = a.get(key).and_then(|v| v.as_u64()) {
                    *slot = v as u32;
                    changed = true;
                }
            }
            if let Some(v) = a.get("max_concurrent_raids").and_then(|v| v.as_u64()) {
                cfg.max_concurrent_raids = v as usize;
                changed = true;
            }
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(60);
                changed = true;
            }
            if let Some(v) = a.get("hunt_guilds").and_then(|v| v.as_array()) {
                cfg.hunt_guilds =
                    v.iter().filter_map(|g| g.as_str()).map(|g| g.trim().to_string()).filter(|g| !g.is_empty()).collect();
                changed = true;
            }
            if let Some(v) = a.get("hunt_bots_only").and_then(|v| v.as_bool()) {
                cfg.hunt_bots_only = v;
                changed = true;
            }
            if let Some(v) = a.get("hunt_skips_rest").and_then(|v| v.as_bool()) {
                cfg.hunt_skips_rest = v;
                changed = true;
            }
            if let Some(v) = a.get("hunt_only").and_then(|v| v.as_bool()) {
                cfg.hunt_only = v;
                changed = true;
            }
            if changed {
                arl::set(cfg.clone());
            }
            let force_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            if force_now && cfg.enabled {
                let app = app_handle.clone();
                tokio::spawn(async move { arl::tick(&app, true).await });
            }
            let board = arl::target_board();
            let mut out = format!(
                "Raid targeting {} ({:?}, posture {:?}) — min_ore {:.0} · min_score {:.0} · siege {} · give up after {} min · cooldown {} min (doubles per failure) · ≤{} concurrent{}{}\n",
                if cfg.enabled { "ON" } else { "OFF" },
                cfg.autonomy,
                cfg.posture,
                cfg.min_ore,
                cfg.min_score,
                if cfg.sieges() { "yes" } else { "no (cautious: open windows only)" },
                cfg.give_up_after_mins,
                cfg.target_cooldown_mins,
                cfg.max_concurrent_raids,
                if cfg.hunt_guilds.is_empty() {
                    String::new()
                } else {
                    format!(
                        " · Patrol {}{}{}",
                        cfg.hunt_guilds.join(", "),
                        if cfg.hunt_bots_only { " (bots only)" } else { "" },
                        if cfg.hunt_skips_rest { " (no rest)" } else { "" },
                    ) + if cfg.hunt_only { " (no other raids)" } else { "" }
                },
                if changed { " (updated)" } else { "" }
            );
            if board.is_empty() {
                out.push_str("No target board yet — run with {now:true} once enabled to score candidates.\n");
            } else {
                out.push_str("Top targets:\n");
                for c in board.iter().take(8) {
                    // Three states, not two: a target can clear every gate and
                    // still sit under min_score — printing that as GO sent
                    // operators hunting for a gate that was not the problem.
                    out.push_str(&format!(
                        "  {}{} {} ({}) — {:.0} ore · shield {} (~{:.0} min) · {} defenders · score {:.0} — {}\n",
                        match (c.blocked_by.is_none(), c.score >= cfg.min_score) {
                            (true, true) => "GO   ",
                            (true, false) => "low  ",
                            _ => "no-go",
                        },
                        match (c.hunted, c.replicant) {
                            (true, true) => " [Patrol replicant]",
                            (true, false) => " [Patrol]",
                            _ => "",
                        },
                        c.name,
                        c.planet_id,
                        c.stored_ore,
                        c.planetary_shield,
                        c.raid_minutes,
                        c.defenders_on_cmd,
                        c.score,
                        c.blocked_by.clone().unwrap_or_else(|| c.vulnerability_reason.clone())
                    ));
                }
            }
            let active = arl::active_expeditions();
            if !active.is_empty() {
                out.push_str(&format!("{} expedition(s) in flight.\n", active.len()));
                for e in active.iter().filter(|e| e.hunt || e.kills > 0) {
                    out.push_str(&format!("  {} at {} ({}) — {}\n", e.raider_player, e.target_planet, e.target_player, e.note));
                }
            }
            out.push_str("Raids are flown by players whose profile grants `raids` — the primary never leaves home. `low` = passed every gate but under min_score.\n");
            vec![Content::text(out)]
        }

        // Configurable "keep N grams, infuse the rest" rule for the PRIMARY.
        // Grows the primary's own capacity via MsgReactorInfuse signed at HD
        // index 0 (the primary's key). Args: keep_grams, target_builds (the room
        // rule, was Keep me powered), enabled (auto-run), now.
        "raid" => {
            let target = params.args.get("target").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if target.is_empty() {
                return crate::mcp::handler::fail(
                    "Error: raid needs args.target (a player id like 1-61, or a planet id like 2-7).".to_string(),
                );
            }
            match crate::mcp::auto_raid::raid_now(app_handle, &target).await {
                Ok((fleet, msg)) => vec![Content::text(format!(
                    "{msg}\nRaiding fleet: {fleet}\nThe siege, the proof and the trip home run on their own (structs_players autoraid shows the expedition)."
                ))],
                Err(e) => crate::mcp::handler::fail(format!("Error: raid on {target} not sent: {e}")),
            }
        }
        "infuse" => {
            let mut cfg = crate::mcp::auto_infuse::get();
            let a = &params.args;
            let mut changed = false;
            if let Some(v) = a.get("keep_grams").and_then(|v| v.as_u64()) {
                cfg.keep_grams = v;
                changed = true;
            }
            if let Some(v) = a.get("enabled").and_then(|v| v.as_bool()) {
                cfg.enabled = v;
                changed = true;
            }
            if let Some(v) = a.get("interval_secs").and_then(|v| v.as_u64()) {
                cfg.interval_secs = v.max(60);
                changed = true;
            }
            // The room rule (was Keep me powered): hold this many builds of
            // room, infusing only what that needs; 0 = everything above the
            // reserve.
            if let Some(v) = a.get("target_builds").and_then(|v| v.as_u64()) {
                cfg.target_builds = v.min(u32::MAX as u64) as u32;
                changed = true;
            }
            if changed {
                crate::mcp::auto_infuse::set(cfg.clone());
            }
            let run_now = a.get("now").and_then(|v| v.as_bool()).unwrap_or(false);
            let rule = if cfg.target_builds > 0 {
                format!(
                    "infuse only what holds {} build{} of room (the room rule, was Keep me powered)",
                    cfg.target_builds,
                    if cfg.target_builds == 1 { "" } else { "s" }
                )
            } else {
                "infuse the rest".to_string()
            };
            let mut out = format!(
                "Infuse {} — keep {} in reserve, {} · auto every {}s.{}\n",
                if cfg.enabled { "ON (auto)" } else { "OFF (manual)" },
                crate::mcp::tools::format::format_alpha_whole(cfg.keep_grams as f64),
                rule,
                cfg.interval_secs,
                if changed { " (updated)" } else { "" }
            );
            if run_now && cfg.target_builds > 0 {
                // The room rule decides how much; only the Order's own scan
                // runs it (a plain infuse would put in everything above the
                // reserve).
                if cfg.enabled {
                    crate::mcp::auto_infuse::tick(app_handle, true).await;
                    out.push_str("Ran one Infuse scan under the room rule; what it signed is on the feed (structs_system feed).");
                } else {
                    out.push_str("The room rule runs only in the Order's own scan: pass {enabled:true, now:true}, or set target_builds:0 to infuse everything above the reserve now.");
                }
            } else if run_now {
                match crate::mcp::auto_infuse::infuse_primary_excess(app_handle, cfg.keep_grams).await {
                    Ok(r) => out.push_str(&format!(
                        "Infused {} into reactor {}, kept {}. tx {}\nVerify: structs_players capacity (primary capacity should rise; the reactor was chosen because it raises power after the diversity bonus).",
                        crate::mcp::tools::format::format_alpha(r.infused_ualpha as f64),
                        r.reactor_id,
                        crate::mcp::tools::format::format_alpha_whole(cfg.keep_grams as f64),
                        r.tx
                    )),
                    Err(e) => out.push_str(&format!("Did not infuse: {}", e)),
                }
            } else {
                out.push_str("Pass {now:true} to infuse the excess immediately, or {enabled:true} to auto-run.");
            }
            vec![Content::text(out)]
        }

        "create" => {
            if params.role.as_deref().and_then(VPlayerRole::parse) == Some(VPlayerRole::Founder) {
                return vec![Content::text(
                    "Error: founders are made by structs_action found_guild {founder:\"new\", label, ...}, which funds and labels them; create makes fleet players only.".to_string(),
                )];
            }
            // An explicit name is the operator's, and the rename heal must never
            // touch it; without one we mint a name from the HD index below.
            let explicit_name = params.name.as_deref().map(str::trim).filter(|n| !n.is_empty());

            // Pick the index + enforce the hard count cap (0 = unlimited), under a
            // short read lock. The guild-power soft gate below is the real limit.
            let index = {
                let reg = REGISTRY.read().unwrap();
                if !crate::mcp::virtual_players::under_cap(reg.players.len()) {
                    return vec![Content::text(format!(
                        "BLOCKED: virtual-player cap reached ({}). Remove one before creating more.",
                        MAX_VIRTUAL_PLAYERS
                    ))];
                }
                match params.index {
                    Some(i) if i == 0 => {
                        return vec![Content::text(
                            "Error: index 0 is the primary player; virtual players use index >= 1.".to_string(),
                        )]
                    }
                    Some(i) if reg.players.iter().any(|p| p.index == i) => {
                        return vec![Content::text(format!("Error: HD index {} already in use.", i))]
                    }
                    Some(i) => i,
                    None => reg.next_free_index(),
                }
            };

            // Name resolution has to follow index selection, since a generated
            // name IS a function of the index.
            let auto_name = explicit_name.is_none();
            let name_owned = match explicit_name {
                Some(n) => n.to_string(),
                None => crate::mcp::callsign::name_for(index),
            };
            let name = name_owned.as_str();

            // Soft power gate: the entry substation pool is shared, and every new
            // connection dilutes each player's share (connectionCapacity ==
            // capacity / connectionCount). Block if we can't sustain another at
            // the minimum draw — separate from the hard MAX cap above.
            let gid = match crate::mcp::virtual_players::signup_guild(params.guild_id.clone()) {
                Ok(g) => g,
                Err(e) => return vec![Content::text(format!("BLOCKED: {e}."))],
            };
            if let Some(why) = REGISTRY.read().unwrap_or_else(|e| e.into_inner()).write_refused() {
                return vec![Content::text(format!("BLOCKED: the player registry cannot be saved ({why})."))];
            }
            {
                let gp = match crate::mcp::guild_power::resolve_guild_power(client, &gid).await {
                    Ok(gp) => gp,
                    Err(e) => return vec![Content::text(format!("BLOCKED: guild power could not be read, so this was not created: {e}."))],
                };
                if gp.sub_capacity > 0.0
                    && gp.share_if_one_more < crate::mcp::guild_power::MIN_PLAYER_DRAW_MW
                {
                    return vec![Content::text(format!(
                        "BLOCKED: guild substation {} can't power another player. \
                         capacity {} / {} connections → {} each if one more joins, \
                         below the ~{} minimum draw. Free capacity or grow the reactor first.",
                        gp.substation_id,
                        crate::mcp::tools::format::format_power(gp.sub_capacity),
                        gp.sub_connection_count,
                        crate::mcp::tools::format::format_power(gp.share_if_one_more),
                        crate::mcp::tools::format::format_power(crate::mcp::guild_power::MIN_PLAYER_DRAW_MW),
                    ))];
                }
            }

            // Façade does the whole flow: derive index N → sign guild-join →
            // POST /auth/signup → poll the address for its player id. ~180s budget.
            let result = vplayer_bridge::call(
                app_handle,
                "signup",
                json!({ "index": index, "name": name, "guild_id": gid }),
                180,
            )
            .await;

            match result {
                Ok(data) => {
                    let address = data.get("address").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let player_id = data
                        .get("player_id")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());
                    if address.is_empty() {
                        return vec![Content::text(format!(
                            "Signup returned no address. Raw: {}",
                            data
                        ))];
                    }
                    {
                        let mut reg = REGISTRY.write().unwrap();
                        reg.players.push(VirtualPlayer {
                            // New players inherit their role's built-in profile.
                            profile: None,
                            index,
                            address: address.clone(),
                            player_id: player_id.clone(),
                            name: name.to_string(),
                            created_at: now_ms(),
                            role: params
                                .role
                                .as_deref()
                                .and_then(VPlayerRole::parse)
                                .unwrap_or_default(),
                            auto_name,
                            label: None,
                        });
                        let _ = reg.save();
                    }
                    // Hand the primary full permissions on the new player, so it
                    // is operable from the primary key alone and not only by
                    // this app re-deriving its HD index. Best-effort — the
                    // delegation backfill loop catches anything that misses,
                    // including a signup whose player id is still pending.
                    if let Some(pid) = player_id.as_deref() {
                        crate::mcp::delegation::grant_on_create(app_handle, index, pid);
                    }
                    // Give the new player its role-themed portrait so it lands
                    // in the roster already looking like its squad. Best-effort:
                    // needs the on-chain id (skip if signup is still pending —
                    // the backfill sweeps it up later), and a failure here must
                    // not fail the create.
                    if let Some(pid) = player_id.as_deref() {
                        let role = params
                            .role
                            .as_deref()
                            .and_then(VPlayerRole::parse)
                            .unwrap_or_default();
                        let attrs = crate::mcp::pfp::role_pfp_attrs(role.as_str(), index);
                        // Ledgered so the attempt reaches the Tx page and the
                        // failure ledger; still best-effort for the create.
                        let _ = crate::mcp::tx_retry::sign_with_retry(
                            app_handle,
                            index,
                            "/structs.structs.MsgPlayerUpdatePfpClientRenderAttributes",
                            json!({ "playerId": pid, "pfpClientRenderAttributes": attrs }),
                            &format!("pfp:{pid}"),
                        )
                        .await;
                    }
                    vec![Content::text(format!(
                        "Virtual player '{}' created at HD index {}.\nAddress: {}\nPlayer id: {}\n{}",
                        name,
                        index,
                        address,
                        player_id.as_deref().unwrap_or("(pending — chain hasn't assigned an id yet; re-run list shortly)"),
                        "It plays from its own address off the same mnemonic — keys never leave the app."
                    ))]
                }
                Err(e) => vec![Content::text(format!("Virtual player create failed: {}", e))],
            }
        }

        "state" | "dashboard" => {
            let Some(key) = params.player.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text(
                    "Error: player required (index, address, or player id).".to_string(),
                )];
            };
            // Resolve from the registry → its on-chain player id.
            let (name, address, player_id) = {
                let reg = REGISTRY.read().unwrap();
                match reg.find(key) {
                    Some(p) => (p.name.clone(), p.address.clone(), p.player_id.clone()),
                    None => {
                        return vec![Content::text(format!(
                            "No virtual player matches '{}'. Use structs_players list.",
                            key
                        ))]
                    }
                }
            };
            let Some(player_id) = player_id else {
                return vec![Content::text(format!(
                    "Virtual player '{}' ({}) has no on-chain id yet (signup still pending). Retry shortly.",
                    name, address
                ))];
            };

            let mut out = String::new();
            out.push_str(&format!("Virtual player: {} [{}] — {}\n", name, player_id, address));

            // Player-level data from the LCD (unauthenticated — avoids the shared
            // session cookie jar). Best-effort; degrade to a note on failure.
            match client.query_entity("player", &player_id).await {
                Ok(v) => {
                    // The LCD player entity nests data: identity under `Player`,
                    // resources under `gridAttributes`, alpha under
                    // `playerInventory.rocks.amount`. Values are JSON strings.
                    let player = v.get("Player").or_else(|| v.get("player"));
                    let grid = v.get("gridAttributes");
                    let inv = v.get("playerInventory");
                    // string-or-number → bare string (no JSON quotes); default "0".
                    let s = |val: Option<&Value>| -> String {
                        match val {
                            Some(Value::String(x)) => x.clone(),
                            Some(Value::Number(n)) => n.to_string(),
                            _ => "0".to_string(),
                        }
                    };
                    let id_str = |val: Option<&Value>| -> String {
                        val.and_then(|x| x.as_str())
                            .filter(|s| !s.is_empty())
                            .unwrap_or("none")
                            .to_string()
                    };
                    out.push_str(&format!(
                        "  Guild: {} | Alpha: {} | Ore: {} | Load/Cap: {}/{}\n",
                        id_str(player.and_then(|p| p.get("guildId"))),
                        s(inv.and_then(|i| i.get("rocks")).and_then(|r| r.get("amount"))),
                        s(grid.and_then(|g| g.get("ore"))),
                        s(grid.and_then(|g| g.get("load"))),
                        s(grid.and_then(|g| g.get("capacity"))),
                    ));
                    out.push_str(&format!(
                        "  Planet: {} | Fleet: {}\n",
                        id_str(player.and_then(|p| p.get("planetId"))),
                        id_str(player.and_then(|p| p.get("fleetId"))),
                    ));
                    // Charge ≈ blocks since lastAction (shared chain height).
                    let last = grid
                        .and_then(|g| g.get("lastAction"))
                        .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
                        .unwrap_or(0);
                    if last > 0 {
                        let h = crate::game_state::GAME_STATE.read().unwrap().current_block_height;
                        out.push_str(&format!("  Charge: ~{} (blocks since last action)\n", h.saturating_sub(last)));
                    }
                }
                Err(e) => out.push_str(&format!("  Player data unavailable (LCD): {}\n", e)),
            }

            // Can the PRIMARY key operate this player directly, or only this app
            // via its HD index? One cheap by-id read, and the answer is the
            // difference between a recoverable player and a stranded one.
            if let Some(primary) = crate::mcp::delegation::primary_player_id() {
                match client.permission_value(&player_id, &primary).await {
                    Ok(mask) if crate::mcp::delegation::has_full_control(mask) => {
                        out.push_str(&format!("  Primary control: ✓ {} holds full permissions\n", primary));
                    }
                    Ok(mask) => out.push_str(&format!(
                        "  Primary control: ✗ {} holds {} — the delegation loop will grant it\n",
                        primary,
                        crate::mcp::tools::format::decode_permissions(mask),
                    )),
                    Err(e) => out.push_str(&format!("  Primary control: unknown ({})\n", e)),
                }
            }

            // Their structs via the Guild API (guild-wide read; uses the primary
            // session, which can read any owner — same path scout uses).
            match client.guild.struct_list_by_owner(&player_id, 1).await {
                Ok(page) => {
                    out.push_str(&format!("  Structs ({}):\n", page.items.len()));
                    let gs = crate::game_state::GAME_STATE.read().unwrap();
                    for s in page.items.iter().take(30) {
                        let id = s.get("id").and_then(|x| x.as_str()).unwrap_or("?");
                        let type_id = s.get("type").or_else(|| s.get("struct_type")).map(|x| match x {
                            Value::Number(n) => n.to_string(),
                            Value::String(t) => t.clone(),
                            _ => String::new(),
                        });
                        let type_name = type_id
                            .as_deref()
                            .and_then(|t| gs.struct_types.get(t))
                            .map(|t| t.name.as_str())
                            .unwrap_or("?");
                        let hp = s.get("health").and_then(|x| x.as_f64()).map(|h| format!(" HP {:.0}", h)).unwrap_or_default();
                        let ambit = s.get("operating_ambit").and_then(|x| x.as_str()).unwrap_or("?");
                        out.push_str(&format!("    {} {} [{}]{}\n", id, type_name, ambit, hp));
                    }
                }
                Err(e) => out.push_str(&format!("  Structs unavailable: {}\n", e)),
            }

            // Recent grass activity for this player.
            let evs = crate::mcp::event_buffer::get_recent(60, None, None);
            let mine: Vec<_> = evs
                .iter()
                // Whole-segment match: `contains` put 1-750's activity in 1-75's
                // listing. The address is full-length bech32, so it cannot collide.
                .filter(|e| {
                    crate::mcp::tools::events::subject_names(&e.subject, &player_id)
                        || e.detail.to_string().contains(&address)
                })
                .rev()
                .take(6)
                .collect();
            if !mine.is_empty() {
                out.push_str("  Recent activity:\n");
                for e in mine.iter().rev() {
                    out.push_str(&format!("    [{}] {} — {}\n", e.timestamp, e.category, e.subject));
                }
            }
            out.push_str("\nAct as this player: structs_players act {player, action, args} for one action, or structs_sequence {as, steps} for a guarded chain.\n");
            vec![Content::text(out)]
        }

        "act" => {
            let Some(key) = params.player.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text("Error: player required (index/address/player id).".to_string())];
            };
            let Some(action) = params.action.as_deref().filter(|s| !s.is_empty()) else {
                return vec![Content::text("Error: action required (explore|build|attack|defend|activate|deactivate|deploy).".to_string())];
            };
            // `player:"primary"` (or "0") targets the PRIMARY player at HD index 0 —
            // signed via the same façade path auto_infuse uses. This is the opt-in
            // hook for MCP-managed infrastructure: primary-only txs like
            // MsgAllocationCreate / MsgSubstationAllocationConnect (allocate the
            // primary's infused capacity into the guild substation). Manual only —
            // nothing auto-signs primary txs, so it's off unless deliberately invoked.
            let (index, player_id) = if matches!(key, "primary" | "0") {
                let pid = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone());
                (0u32, pid)
            } else {
                let reg = REGISTRY.read().unwrap();
                match reg.find(key) {
                    Some(p) => (p.index, p.player_id.clone()),
                    None => return vec![Content::text(format!("No virtual player matches '{}'.", key))],
                }
            };
            let Some(player_id) = player_id else {
                return vec![Content::text("Virtual player has no on-chain id yet (signup pending).".to_string())];
            };

            // Build PoW completion: a struct initiated via `build` sits in a
            // building state. Compute its build proof and auto-sign
            // MsgStructBuildComplete. We read blockStartBuild + the type's build
            // difficulty from the chain so the proof prefix
            // ({structId}BUILD{blockStartBuild}NONCE) matches what the chain verifies.
            if action == "complete_build" {
                let Some(sid) = params.args.get("struct_id").and_then(|v| v.as_str()).map(|s| s.to_string()) else {
                    return vec![Content::text("complete_build: struct_id (the building struct from `build`) required.".to_string())];
                };
                let entity = match client.query_entity("struct", &sid).await {
                    Ok(v) => v,
                    Err(e) => return vec![Content::text(format!("complete_build: struct {} lookup failed: {}", sid, e))],
                };
                let sa = entity.get("structAttributes");
                let truthy = |b: Option<&Value>| match b {
                    Some(Value::Bool(v)) => *v,
                    Some(Value::String(s)) => s.eq_ignore_ascii_case("true"),
                    _ => false,
                };
                if truthy(sa.and_then(|x| x.get("isBuilt"))) {
                    return vec![Content::text(format!("[vplayer {}] {} is already built — nothing to complete.", index, sid))];
                }
                let block_start = sa
                    .and_then(|x| x.get("blockStartBuild"))
                    .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
                    .unwrap_or(0);
                if block_start == 0 {
                    return vec![Content::text(format!("complete_build: {} has no blockStartBuild — is it actually building?", sid))];
                }
                let type_id = entity.get("Struct").and_then(|s| s.get("type")).and_then(|x| match x {
                    Value::String(s) => Some(s.clone()),
                    Value::Number(n) => Some(n.to_string()),
                    _ => None,
                });
                let difficulty = {
                    let gs = crate::game_state::GAME_STATE.read().unwrap();
                    type_id.as_ref().and_then(|t| gs.struct_types.get(t)).map(|t| t.build_difficulty).unwrap_or(0)
                };
                if difficulty == 0 {
                    return vec![Content::text(format!("complete_build: couldn't resolve build difficulty for {}.", sid))];
                }
                let task_params = TaskParams::for_ore(&sid, "BUILD", block_start, difficulty);
                match hasher::start_hash_task_core(task_params, app_handle.clone(), registry) {
                    Ok(()) => {
                        hasher::register_vplayer_hash(sid.clone(), index, crate::mcp::types::TaskType::Build);
                        return vec![Content::text(format!(
                            "[vplayer {}] build PoW started on {} (blockStartBuild {}, difficulty {}). MsgStructBuildComplete auto-signs when the proof lands. Track with structs_hash list.",
                            index, sid, block_start, difficulty
                        ))];
                    }
                    Err(e) => return vec![Content::text(format!("[vplayer {}] complete_build failed to start: {}", index, e))],
                }
            }

            // PoW actions (mine/refine/raid): start a Rust hash for this virtual
            // player's struct/fleet and register it — `maybe_complete_virtual`
            // signs the completion tx as this player when the proof lands.
            if matches!(action, "mine" | "refine" | "raid") {
                let s = |k: &str| params.args.get(k).and_then(|v| v.as_str()).map(|x| x.to_string());
                let dt = |k: &str, d: u64| params.args.get(k).and_then(|v| v.as_u64()).unwrap_or(d);
                // mine/refine proofs anchor on the PLANET's shared ore clock — NOT
                // the current block, and since chain v0.21.0 no longer the struct's
                // own blockStartOre*, which now permanently reads 0 (docs
                // hashing.md: input {structId}MINE{blockStart}NONCE). Read it from
                // the chain like complete_build reads blockStartBuild; anything else
                // yields a proof the chain rejects (→ 0 ore).
                let read_anchor_in = |entity: &Value, container: &str, field: &str| -> u64 {
                    entity
                        .get(container)
                        .and_then(|x| x.get(field))
                        .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
                        .unwrap_or(0)
                };
                let read_anchor_planet = |entity: &Value, field: &str| read_anchor_in(entity, "planetAttributes", field);
                // A planetary rig's locationId IS its planet id, and the planet is
                // where both ore clocks now live.
                let planet_of = |entity: &Value| -> Option<String> {
                    entity
                        .get("Struct")
                        .and_then(|s| s.get("locationId"))
                        .and_then(|l| l.as_str())
                        .map(str::to_string)
                };
                let (object_id, task_type, task_params) = match action {
                    "mine" => {
                        let Some(sid) = s("struct_id") else {
                            return vec![Content::text("mine: struct_id (the player's Ore Extractor) required.".to_string())];
                        };
                        let entity = match client.query_entity("struct", &sid).await {
                            Ok(v) => v,
                            Err(e) => return vec![Content::text(format!("mine: struct {} lookup failed: {}", sid, e))],
                        };
                        let Some(planet_id) = planet_of(&entity) else {
                            return vec![Content::text(format!("mine: {} has no planet location — only a planetary extractor can mine.", sid))];
                        };
                        let block = match client.query_entity("planet", &planet_id).await {
                            Ok(p) => crate::mcp::loop_util::planet_ore_anchor(Some(&p), crate::mcp::types::TaskType::Mine),
                            Err(e) => return vec![Content::text(format!("mine: planet {} lookup failed: {}", planet_id, e))],
                        };
                        if block == 0 {
                            return vec![Content::text(format!("mine: planet {} has no mine clock running (blockStartOreMine=0) — bring an extractor online there to start one.", planet_id))];
                        }
                        (sid.clone(), "MINE", TaskParams::for_ore(&sid, "MINE", block, dt("difficulty_target", 14000)))
                    }
                    "refine" => {
                        let Some(sid) = s("struct_id") else {
                            return vec![Content::text("refine: struct_id (the player's Ore Refinery) required.".to_string())];
                        };
                        let entity = match client.query_entity("struct", &sid).await {
                            Ok(v) => v,
                            Err(e) => return vec![Content::text(format!("refine: struct {} lookup failed: {}", sid, e))],
                        };
                        let Some(planet_id) = planet_of(&entity) else {
                            return vec![Content::text(format!("refine: {} has no planet location — only a planetary refinery can refine.", sid))];
                        };
                        let block = match client.query_entity("planet", &planet_id).await {
                            Ok(p) => crate::mcp::loop_util::planet_ore_anchor(Some(&p), crate::mcp::types::TaskType::Refine),
                            Err(e) => return vec![Content::text(format!("refine: planet {} lookup failed: {}", planet_id, e))],
                        };
                        if block == 0 {
                            return vec![Content::text(format!("refine: planet {} has no refine clock running (blockStartOreRefine=0) — needs an online refinery and stored ore.", planet_id))];
                        }
                        (sid.clone(), "REFINE", TaskParams::for_ore(&sid, "REFINE", block, dt("difficulty_target", 28000)))
                    }
                    "raid" => {
                        let Some(target) = s("target_id") else {
                            return crate::mcp::handler::fail("raid: target_id (the planet to raid) required; fleet_id is optional and defaults to this player's own fleet.".to_string());
                        };
                        // fleet_id defaults to the acting player's own fleet, read
                        // from its on-chain player record.
                        let fleet = match s("fleet_id") {
                            Some(f) => f,
                            None => match client.query_entity("player", &player_id).await {
                                Ok(v) => match v.get("Player").and_then(|p| p.get("fleetId")).and_then(|f| f.as_str()) {
                                    Some(f) if !f.is_empty() => f.to_string(),
                                    _ => return crate::mcp::handler::fail(format!("raid: player {} has no fleet on record; pass fleet_id explicitly.", player_id)),
                                },
                                Err(e) => return crate::mcp::handler::fail(format!("raid: could not read player {} to find its fleet: {}", player_id, e)),
                            },
                        };
                        // Raid proof anchors on the TARGET planet's blockStartRaid (the
                        // defender's vulnerability clock), not the current block.
                        let entity = match client.query_entity("planet", &target).await {
                            Ok(v) => v,
                            Err(e) => return vec![Content::text(format!("raid: planet {} lookup failed: {}", target, e))],
                        };
                        let block = read_anchor_planet(&entity, "blockStartRaid");
                        if block == 0 {
                            return vec![Content::text(format!("raid: planet {} isn't raidable (blockStartRaid=0) — the defender's CMD ship must be down/absent first.", target))];
                        }
                        // The decay RANGE of a raid proof is the target's live
                        // `planetaryShield` — which the read above already
                        // carries. The old default of 700 was the Ore
                        // Extractor/Refinery BUILD range: against a bigger
                        // shield it makes the client think the requirement has
                        // decayed further than the chain does, and every proof
                        // comes back `work failure for input (…)`.
                        let shield = crate::mcp::types::EntityView::new(&entity)
                            .planet_attr_u64("planetaryShield")
                            .max(2);
                        (fleet.clone(), "RAID", TaskParams::for_raid(&fleet, &target, block, dt("difficulty_target", shield)))
                    }
                    _ => unreachable!(),
                };
                match hasher::start_hash_task_core(task_params, app_handle.clone(), registry) {
                    Ok(()) => {
                        if let Some(kind) = crate::mcp::types::TaskType::parse(task_type) {
                            hasher::register_vplayer_hash(object_id.clone(), index, kind);
                        }
                        return vec![Content::text(format!(
                            "[vplayer {}] {} hashing started on {} (mine/refine anchor on the planet's shared ore clock; build on the struct). The completion tx will be auto-signed as this player when the proof is found. Track with structs_hash list.",
                            index, action, object_id
                        ))];
                    }
                    Err(e) => return vec![Content::text(format!("[vplayer {}] {} failed to start: {}", index, action, e))],
                }
            }

            // Raw passthrough: sign ANY chain message directly. The agent supplies
            // {type_url, msg}; the façade injects `creator` and encodes via the
            // proto's fromJSON (enum names, string-numbers, defaults all handled).
            // This gives full coverage of every direct (non-PoW) message type.
            let (type_url, payload) = if action == "tx" || action == "raw" {
                let Some(tu) = params.args.get("type_url").and_then(|v| v.as_str()) else {
                    return vec![Content::text(
                        "tx: type_url required (e.g. \"/structs.structs.MsgFleetMove\"), plus msg{...}.".to_string(),
                    )];
                };
                (tu.to_string(), params.args.get("msg").cloned().unwrap_or_else(|| json!({})))
            } else {
                // v0.22 sends are vault→vault by owner id: a recipient given as
                // an address is resolved (and confirmed) before the build.
                let mut args = params.args.clone();
                if action == "player_send" {
                    if let Some(to) = args.get("to").and_then(|v| v.as_str()).map(String::from) {
                        match crate::mcp::send_guard::resolve_recipient_owner(&to).await {
                            Ok(owner) => args["to"] = json!(owner),
                            Err(e) => return vec![Content::text(format!("Error: player_send refused: {e}"))],
                        }
                    }
                }
                match build_virtual_msg(action, &args, &player_id) {
                    Ok(v) => v,
                    Err(e) => return vec![Content::text(format!("Error: {}", e))],
                }
            };

            // Sign+broadcast as the virtual player via the façade (its key, never
            // Rust's) — single ledgered attempt, NO auto-retry: this is the
            // interactive path, so the agent re-assesses and decides whether a
            // fresh transaction even makes sense (a blind resubmit could
            // double-execute if the first landed slowly).
            match crate::mcp::tx_retry::sign_once(
                app_handle,
                index,
                &type_url,
                payload,
                &format!("players_act:{player_id}"),
            )
            .await
            {
                Ok(res) => {
                    let hash = res.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("");
                    vec![Content::text(format!(
                        "[vplayer {}] {} submitted — tx {}\nRead the outcome via structs_intel battle_log / structs_events.",
                        index, action, if hash.is_empty() { "(pending)" } else { hash }
                    ))]
                }
                Err(e) => vec![Content::text(format!("[vplayer {}] {} failed: {}", index, action, e))],
            }
        }

        other => vec![Content::text(format!(
            "Unknown structs_players command '{}'. Use: list, create, state, act.",
            other
        ))],
    }
}

/// Map an ambit name to its chain `ambit` enum int (proto keys.ts):
/// none=0, water=1, land=2, air=3, space=4, local=5. Build/Move messages take
/// this enum, NOT the combat reach BITMASK (Water=2/Land=4/…) and NOT a string.
/// `objectType` enum for the two locations a struct can occupy — the game's
/// `LOCATION_TYPE_INDEX` (constants/LocationTypes.js). Anything else falls
/// back to planet, the value every caller sent before the field existed.
pub(crate) fn location_type_to_enum(name: &str) -> i64 {
    match name.trim().to_ascii_lowercase().as_str() {
        "fleet" => 9,
        _ => 2,
    }
}

pub(crate) fn ambit_to_enum(name: &str) -> i64 {
    match name.trim().to_ascii_lowercase().as_str() {
        "water" => 1,
        "land" => 2,
        "air" => 3,
        "space" => 4,
        "local" => 5,
        _ => 0,
    }
}

/// Build the proto (typeUrl, payload) for a virtual-player action. `creator` is
/// injected by the façade from the signer address, so it's omitted here. Player-
/// level fields use the virtual player's id; entity ids come from the agent's args.
pub(crate) fn build_virtual_msg(action: &str, args: &Value, player_id: &str) -> Result<(String, Value), String> {
    let s = |k: &str| args.get(k).and_then(|v| v.as_str()).map(|x| x.to_string());
    let u = |k: &str| args.get(k).and_then(|v| v.as_u64());
    match action {
        "explore" => Ok((
            "/structs.structs.MsgPlanetExplore".into(),
            json!({ "playerId": player_id }),
        )),
        "build" => {
            let struct_type = s("struct_type").ok_or("build: struct_type required")?;
            // Resolve the type name → id from the shared struct-type catalog.
            let type_id = {
                let gs = crate::game_state::GAME_STATE.read().unwrap();
                gs.struct_types
                    .values()
                    .find(|t| t.name.eq_ignore_ascii_case(&struct_type))
                    .map(|t| t.id)
                    .ok_or_else(|| format!("build: unknown struct type '{}'", struct_type))?
            };
            Ok((
                "/structs.structs.MsgStructBuildInitiate".into(),
                json!({
                    "playerId": player_id,
                    "structTypeId": type_id,
                    // operatingAmbit is the `ambit` ENUM (none0 water1 land2 air3
                    // space4 local5), not a string — sending a string encodes as
                    // "invalid int32: NaN".
                    "operatingAmbit": ambit_to_enum(s("ambit").as_deref().unwrap_or("space")),
                    "slot": u("slot").unwrap_or(0),
                }),
            ))
        }
        "activate" => Ok((
            "/structs.structs.MsgStructActivate".into(),
            json!({ "structId": s("struct_id").ok_or("activate: struct_id required")? }),
        )),
        "deactivate" => Ok((
            "/structs.structs.MsgStructDeactivate".into(),
            json!({ "structId": s("struct_id").ok_or("deactivate: struct_id required")? }),
        )),
        "deploy" => Ok((
            "/structs.structs.MsgStructMove".into(),
            json!({
                "structId": s("struct_id").ok_or("deploy: struct_id required")?,
                // locationType is the `objectType` enum; ambit is the `ambit`
                // enum — both int32, not strings. The game sends the struct's
                // OWN location type (LOCATION_TYPE_INDEX: planet 2, fleet 9):
                // a Command Ship changing ambit moves within its FLEET, and a
                // hard-coded planet made every fleet-side move fail.
                "locationType": location_type_to_enum(s("location_type").as_deref().unwrap_or("planet")),
                "ambit": ambit_to_enum(s("ambit").as_deref().unwrap_or("space")),
                "slot": u("slot").unwrap_or(0),
            }),
        )),
        "defend" => Ok((
            "/structs.structs.MsgStructDefenseSet".into(),
            json!({
                "defenderStructId": s("defender_id").ok_or("defend: defender_id required")?,
                "protectedStructId": s("protected_id").ok_or("defend: protected_id required")?,
            }),
        )),
        "attack" => {
            let weapon = match s("weapon").unwrap_or_else(|| "primary".into()).as_str() {
                "secondary" | "secondaryWeapon" => "secondaryWeapon",
                _ => "primaryWeapon",
            };
            Ok((
                "/structs.structs.MsgStructAttack".into(),
                json!({
                    "operatingStructId": s("attacker_id").ok_or("attack: attacker_id required")?,
                    "targetStructId": [s("target_id").ok_or("attack: target_id required")?],
                    "weaponSystem": weapon,
                }),
            ))
        }
        // ── Fleet / planet ──
        "fleet_move" => Ok((
            "/structs.structs.MsgFleetMove".into(),
            json!({
                "fleetId": s("fleet_id").ok_or("fleet_move: fleet_id required")?,
                "destinationLocationId": s("destination_id").or_else(|| s("destination"))
                    .ok_or("fleet_move: destination_id (a planet id) required")?,
            }),
        )),
        "planet_update_name" => Ok((
            "/structs.structs.MsgPlanetUpdateName".into(),
            json!({
                "planetId": s("planet_id").ok_or("planet_update_name: planet_id required")?,
                "name": s("name").unwrap_or_default(),
            }),
        )),
        // ── Struct lifecycle extras ──
        "build_cancel" => Ok((
            "/structs.structs.MsgStructBuildCancel".into(),
            json!({ "structId": s("struct_id").ok_or("build_cancel: struct_id required")? }),
        )),
        "defense_clear" => Ok((
            "/structs.structs.MsgStructDefenseClear".into(),
            json!({ "defenderStructId": s("defender_id").ok_or("defense_clear: defender_id required")? }),
        )),
        "stealth_activate" => Ok((
            "/structs.structs.MsgStructStealthActivate".into(),
            json!({ "structId": s("struct_id").ok_or("stealth_activate: struct_id required")? }),
        )),
        "stealth_deactivate" => Ok((
            "/structs.structs.MsgStructStealthDeactivate".into(),
            json!({ "structId": s("struct_id").ok_or("stealth_deactivate: struct_id required")? }),
        )),
        "storage_stash" => Ok((
            "/structs.structs.MsgStructStorageStash".into(),
            json!({
                "structId": s("struct_id").ok_or("storage_stash: struct_id required")?,
                "locationId": s("location_id").ok_or("storage_stash: location_id required")?,
                "ambit": ambit_to_enum(s("ambit").as_deref().unwrap_or("space")),
                "slot": u("slot").unwrap_or(0),
            }),
        )),
        "storage_recall" => Ok((
            "/structs.structs.MsgStructStorageRecall".into(),
            json!({
                "structId": s("struct_id").ok_or("storage_recall: struct_id required")?,
                "locationId": s("location_id").ok_or("storage_recall: location_id required")?,
                "ambit": ambit_to_enum(s("ambit").as_deref().unwrap_or("space")),
                "slot": u("slot").unwrap_or(0),
                "activate": args.get("activate").and_then(|v| v.as_bool()).unwrap_or(true),
            }),
        )),
        "generator_infuse" => Ok((
            "/structs.structs.MsgStructGeneratorInfuse".into(),
            json!({
                "structId": s("struct_id").ok_or("generator_infuse: struct_id required")?,
                "infuseAmount": s("amount").ok_or("generator_infuse: amount required")?,
            }),
        )),
        // Send alpha to another player (the flywheel's funnel-to-primary step).
        // v0.22: vault→vault — this player's vault to the recipient owner's
        // (`to` is a player/guild id; the async caller resolves addresses).
        // amount is base units (e.g. "1000000"); denom defaults to ualpha.
        "player_send" => {
            let to = s("to").ok_or("player_send: 'to' (recipient player id) required")?;
            let amount = s("amount").ok_or("player_send: 'amount' in ualpha (e.g. \"1000000\") required")?;
            let denom = s("denom").unwrap_or_else(|| "ualpha".into());
            let payload = crate::mcp::send_guard::vault_send_payload(player_id, &to, &denom, &amount)
                .map_err(|e| format!("player_send refused: {e}"))?;
            Ok(("/structs.structs.MsgVaultSend".into(), payload))
        }
        // ── Player self-management ──
        "player_resume" => Ok((
            "/structs.structs.MsgPlayerResume".into(),
            json!({ "playerId": player_id }),
        )),
        "player_update_name" => Ok((
            "/structs.structs.MsgPlayerUpdateName".into(),
            json!({ "playerId": player_id, "name": s("name").unwrap_or_default() }),
        )),
        other => Err(format!(
            "action '{}' not supported as a named action. Direct: explore, build, activate, deactivate, deploy, defend, attack, fleet_move, planet_update_name, build_cancel, defense_clear, stealth_activate, stealth_deactivate, storage_stash, storage_recall, generator_infuse, player_send, player_resume, player_update_name. PoW: mine, refine, raid, complete_build. For ANY other message use action \"tx\" {{type_url, msg}}.",
            other
        )),
    }
}

// ── roster ──────────────────────────────────────────────────────────────────

/// Default and ceiling for the roster's per-player list.
const ROSTER_DEFAULT_LIMIT: usize = 50;
const ROSTER_MAX_LIMIT: usize = 500;
/// The roster cache (alpha) is re-swept in the background past this age.
const ROSTER_CACHE_MAX_AGE_MS: f64 = 5.0 * 60_000.0;
/// Charge a mine/refine needs — the "ready" bar the totals count against.
const ROSTER_READY_CHARGE: u64 = 20;

/// One virtual player's roster line, gathered from local caches only.
#[derive(Debug, Clone, Default, PartialEq)]
struct RosterLine {
    index: u32,
    name: String,
    role: &'static str,
    player_id: Option<String>,
    planet: Option<String>,
    fleet: Option<String>,
    structs: Option<usize>,
    alpha_ualpha: Option<f64>,
    ore: Option<f64>,
    charge: Option<u64>,
}

/// Where the roster's numbers came from, for its freshness line.
#[derive(Debug, Clone, Default)]
struct RosterSources {
    /// Perception snapshot (height, age ms); None before the first refresh.
    snapshot: Option<(u64, f64)>,
    /// Roster-cache age in ms; None before its first sweep.
    cache_age_ms: Option<f64>,
    sweep_running: bool,
}

/// The team overview. At ~3,000 virtual players the old walk read the LCD
/// player entity and the guild struct list once per player, serially, and
/// never finished inside a client's 300 s timeout. Every number here comes
/// from a local cache instead: the perception snapshot (planet, fleet,
/// structs, ore, charge — GRASS-fed, so fresher than any sweep) and the Fleet
/// page's roster cache (alpha: a bank balance no bulk store carries, swept in
/// bulk from the Guild API). A stale roster cache starts a background sweep;
/// this call never waits on it, so there is nothing slow to report progress on.
fn roster(app: &tauri::AppHandle, params: &PlayerParams) -> Vec<Content> {
    use crate::mcp::{perception, roster_cache};

    let role_filter = match params.role.as_deref().filter(|s| !s.is_empty()) {
        None => None,
        Some(r) => match VPlayerRole::parse(r) {
            Some(role) => Some(role),
            None => {
                return crate::mcp::handler::fail(format!(
                    "roster: unknown role '{}'. Use {}.",
                    r,
                    VPlayerRole::ALL.iter().map(|r| r.as_str()).chain(["founder"]).collect::<Vec<_>>().join(" | ")
                ))
            }
        },
    };
    let limit = params.limit.unwrap_or(ROSTER_DEFAULT_LIMIT).clamp(1, ROSTER_MAX_LIMIT);
    let offset = params.offset.unwrap_or(0);

    let primary = {
        let gs = crate::game_state::GAME_STATE.read().unwrap();
        format!(
            "  ★ {} {} (you) — planet {} · fleet {} · {} structs · charge {} · alpha {} ore {}\n",
            gs.player_id.clone().unwrap_or_else(|| "?".to_string()),
            gs.player_name.clone().unwrap_or_default(),
            gs.planet_id.clone().unwrap_or_else(|| "none".to_string()),
            gs.fleet_id.clone().unwrap_or_else(|| "none".to_string()),
            gs.structs.len(),
            gs.get_charge(),
            gs.alpha
                .map(crate::mcp::tools::format::format_alpha_whole)
                .unwrap_or_else(|| "?".to_string()),
            gs.ore
                .map(crate::mcp::tools::format::format_ore)
                .unwrap_or_else(|| "?".to_string()),
        )
    };
    let vplayers: Vec<(u32, String, Option<String>, VPlayerRole)> = {
        let reg = REGISTRY.read().unwrap();
        reg.players
            .iter()
            .map(|p| (p.index, p.name.clone(), p.player_id.clone(), p.role))
            .collect()
    };

    roster_cache::trigger_sweep(app.clone(), ROSTER_CACHE_MAX_AGE_MS);
    let cache: std::collections::HashMap<String, roster_cache::RosterRow> = roster_cache::all_rows()
        .into_iter()
        .map(|r| (r.player_id.clone(), r))
        .collect();
    let refreshed = roster_cache::refreshed_at_ms();
    let height = roster_cache::chain_height();

    let gather = |snap: Option<&perception::Snapshot>| -> Vec<RosterLine> {
        let mut lines: Vec<RosterLine> = vplayers
            .iter()
            .map(|(index, name, pid, role)| {
                roster_line(*index, name, pid.as_deref(), *role, snap, pid.as_deref().and_then(|p| cache.get(p)), height)
            })
            .collect();
        lines.sort_by_key(|l| l.index);
        lines
    };
    let (lines, snapshot) = perception::with_snapshot(|s| (gather(Some(s)), Some((s.height, s.age_ms()))))
        .unwrap_or_else(|| (gather(None), None));

    let sources = RosterSources {
        snapshot,
        cache_age_ms: (refreshed > 0.0).then(|| now_ms() - refreshed),
        sweep_running: roster_cache::is_sweeping(),
    };
    vec![Content::text(render_roster(&primary, &lines, role_filter, limit, offset, &sources))]
}

/// One player's line from the snapshot first (GRASS-fed), the roster cache
/// for what the snapshot does not hold (alpha) or when it has no row yet.
fn roster_line(
    index: u32,
    name: &str,
    pid: Option<&str>,
    role: VPlayerRole,
    snap: Option<&crate::mcp::perception::Snapshot>,
    cached: Option<&crate::mcp::roster_cache::RosterRow>,
    height: u64,
) -> RosterLine {
    let mut line = RosterLine { index, name: name.to_string(), role: role.as_str(), ..Default::default() };
    let Some(pid) = pid else { return line };
    line.player_id = Some(pid.to_string());
    let snap = snap.filter(|s| s.player_row(pid).is_some());
    match snap {
        Some(s) => {
            let row = s.player_row(pid);
            let id_of = |k: &str| {
                row.and_then(|r| r.get(k))
                    .and_then(|v| v.as_str())
                    .filter(|v| !v.is_empty())
                    .map(String::from)
            };
            line.planet = id_of("planetId");
            line.fleet = id_of("fleetId");
            line.structs = Some(
                s.player_struct_ids(pid)
                    .iter()
                    .filter(|id| {
                        s.struct_exists(id)
                            && s.struct_status(id) & crate::mcp::perception::status::DESTROYED == 0
                    })
                    .count(),
            );
            line.ore = s.grid_attr(pid, "ore").map(|v| v as f64);
        }
        None => {
            line.planet = cached.and_then(|c| c.planet_id.clone());
            line.fleet = cached.and_then(|c| c.fleet_id.clone());
            line.ore = cached.map(|c| c.ore);
        }
    }
    // A player row with no grid row reads lastAction 0, which would show a
    // full battery; that is "unknown", so the cache answers instead.
    let last_action = snap
        .and_then(|s| s.grid_attr(pid, "lastAction"))
        .filter(|la| *la > 0)
        .or_else(|| cached.map(|c| c.last_action_block));
    line.charge = last_action.filter(|_| height > 0).map(|la| height.saturating_sub(la));
    line.alpha_ualpha = cached.map(|c| c.alpha_ualpha);
    line
}

/// "12s" / "4m" / "3h" — how old a cache is.
fn fmt_age(ms: f64) -> String {
    let s = (ms.max(0.0) / 1000.0) as u64;
    match s {
        0..=89 => format!("{s}s"),
        90..=5399 => format!("{}m", (s + 30) / 60),
        _ => format!("{}h", (s + 1800) / 3600),
    }
}

/// The roster text: team-wide counts, aggregates over the (optionally
/// role-filtered) set, then one page of per-player lines. Pure.
fn render_roster(
    primary: &str,
    lines: &[RosterLine],
    role_filter: Option<VPlayerRole>,
    limit: usize,
    offset: usize,
    sources: &RosterSources,
) -> String {
    use crate::mcp::tools::format::{format_alpha, format_ore};
    let q = |o: Option<String>| o.unwrap_or_else(|| "?".to_string());
    let mut out = String::new();

    let pending = lines.iter().filter(|l| l.player_id.is_none()).count();
    out.push_str(&format!(
        "Team roster — you + {} virtual players ({} on-chain, {} signup pending)\n",
        lines.len(),
        lines.len() - pending,
        pending
    ));
    let roles = VPlayerRole::ALL
        .iter()
        .map(|r| format!("{} {}", lines.iter().filter(|l| l.role == r.as_str()).count(), r.as_str()))
        .collect::<Vec<_>>()
        .join(" · ");
    out.push_str(&format!("  roles: {}\n", roles));
    out.push_str(primary);

    if lines.is_empty() {
        out.push_str("  (no virtual players — create with structs_players create {name})\n");
        return out;
    }

    let scope: Vec<&RosterLine> = lines
        .iter()
        // Founders hold other communities' guilds, not fleet work: listed
        // only when asked for by role.
        .filter(|l| match role_filter {
            Some(r) => l.role == r.as_str(),
            None => l.role != VPlayerRole::Founder.as_str(),
        })
        .collect();
    let live: Vec<&&RosterLine> = scope.iter().filter(|l| l.player_id.is_some()).collect();
    let alpha_known: Vec<f64> = live.iter().filter_map(|l| l.alpha_ualpha).collect();
    let ore: f64 = live.iter().filter_map(|l| l.ore).sum();
    let structs: usize = live.iter().filter_map(|l| l.structs).sum();
    let mut charges: Vec<u64> = live.iter().filter_map(|l| l.charge).collect();
    charges.sort_unstable();

    let founders_hidden = if role_filter.is_none() { lines.iter().filter(|l| l.role == VPlayerRole::Founder.as_str()).count() } else { 0 };
    if founders_hidden > 0 {
        out.push_str(&format!("\n({founders_hidden} founder account(s) not shown — structs_action founder {{op:\"list\"}}, or role:\"founder\")\n"));
    }
    out.push_str(&format!(
        "\n{}: {} players\n",
        match role_filter {
            Some(r) => format!("Role {}", r.as_str()),
            None => "Virtual players".to_string(),
        },
        scope.len()
    ));
    let unread_alpha = live.len() - alpha_known.len();
    out.push_str(&format!(
        "  totals: alpha {}{} · ore {} · {} structs\n",
        format_alpha(alpha_known.iter().sum()),
        if unread_alpha > 0 { format!(" ({} not yet read)", unread_alpha) } else { String::new() },
        format_ore(ore),
        structs
    ));
    let no_planet = live.iter().filter(|l| l.planet.is_none()).count();
    let no_fleet = live.iter().filter(|l| l.fleet.is_none()).count();
    if no_planet > 0 || no_fleet > 0 {
        out.push_str(&format!("  gaps: {} without a planet · {} without a fleet\n", no_planet, no_fleet));
    }
    if !charges.is_empty() {
        out.push_str(&format!(
            "  charge: {} at ≥{} (mine/refine-ready) · median {}\n",
            charges.iter().filter(|c| **c >= ROSTER_READY_CHARGE).count(),
            ROSTER_READY_CHARGE,
            charges[charges.len() / 2]
        ));
    }
    let snap = match sources.snapshot {
        Some((h, age)) => format!("perception snapshot @ block {} ({} old)", h, fmt_age(age)),
        None => "no perception snapshot yet (planet/fleet/ore from the roster cache)".to_string(),
    };
    let cache = match sources.cache_age_ms {
        Some(age) => format!("alpha from roster cache ({} old)", fmt_age(age)),
        None => "alpha not read yet".to_string(),
    };
    out.push_str(&format!(
        "  sources: {} · {}{}\n",
        snap,
        cache,
        if sources.sweep_running { ", refreshing in background" } else { "" }
    ));

    if offset >= scope.len() {
        out.push_str(&format!("\nNo players at offset {} ({} in scope).\n", offset, scope.len()));
        return out;
    }
    let end = (offset + limit).min(scope.len());
    out.push_str(&format!("\nPlayers {}–{} of {} (by HD index):\n", offset + 1, end, scope.len()));
    for l in &scope[offset..end] {
        let Some(pid) = &l.player_id else {
            out.push_str(&format!("    [idx {}] {} ({}) — signup pending\n", l.index, l.name, l.role));
            continue;
        };
        out.push_str(&format!(
            "    [idx {}] {} {} ({}) — planet {} · fleet {} · {} structs · charge {} · alpha {} ore {}\n",
            l.index,
            pid,
            l.name,
            l.role,
            l.planet.clone().unwrap_or_else(|| "none".to_string()),
            l.fleet.clone().unwrap_or_else(|| "none".to_string()),
            q(l.structs.map(|n| n.to_string())),
            q(l.charge.map(|c| c.to_string())),
            q(l.alpha_ualpha.map(format_alpha)),
            q(l.ore.map(format_ore)),
        ));
    }
    if end < scope.len() {
        out.push_str(&format!(
            "More: structs_players {{command:\"roster\", offset:{}, limit:{}{}}}.\n",
            end,
            limit,
            role_filter.map(|r| format!(", role:\"{}\"", r.as_str())).unwrap_or_default()
        ));
    }
    out.push_str("Act as any player: structs_players act {player, …} or structs_sequence {as, steps}.\n");
    out
}

#[cfg(test)]
mod roster_tests {
    use super::*;

    fn line(index: u32, role: VPlayerRole, live: bool) -> RosterLine {
        RosterLine {
            index,
            name: format!("p{index}"),
            role: role.as_str(),
            player_id: live.then(|| format!("1-{}", 1000 + index)),
            planet: live.then(|| format!("2-{}", 1000 + index)),
            fleet: live.then(|| format!("9-{}", 1000 + index)),
            structs: live.then_some(3),
            alpha_ualpha: live.then_some(2_000_000.0),
            ore: live.then_some(5.0),
            charge: live.then_some(index as u64),
        }
    }

    fn fleet(n: u32) -> Vec<RosterLine> {
        (1..=n)
            .map(|i| line(i, if i % 3 == 0 { VPlayerRole::Raider } else { VPlayerRole::Bait }, i % 100 != 0))
            .collect()
    }

    #[test]
    fn roster_at_fleet_scale_is_bounded() {
        let lines = fleet(2970);
        let out = render_roster("  ★ primary\n", &lines, None, ROSTER_DEFAULT_LIMIT, 0, &RosterSources::default());
        let player_rows = out.lines().filter(|l| l.trim_start().starts_with("[idx")).count();
        assert_eq!(player_rows, ROSTER_DEFAULT_LIMIT);
        assert!(out.contains("you + 2970 virtual players (2941 on-chain, 29 signup pending)"), "{out}");
        assert!(out.contains("Players 1–50 of 2970"), "{out}");
        assert!(out.contains("offset:50, limit:50"), "{out}");
        assert!(out.len() < 10_000, "roster page is {} bytes", out.len());
    }

    #[test]
    fn roster_pages_and_filters_by_role() {
        let lines = fleet(30);
        let out = render_roster("", &lines, Some(VPlayerRole::Raider), 4, 8, &RosterSources::default());
        assert!(out.contains("Role raider: 10 players"), "{out}");
        assert!(out.contains("Players 9–10 of 10"), "{out}");
        assert!(out.contains("[idx 27]") && out.contains("[idx 30]"), "{out}");
        assert!(!out.contains("More:"), "{out}");
        let past = render_roster("", &lines, None, 10, 99, &RosterSources::default());
        assert!(past.contains("No players at offset 99 (30 in scope)"), "{past}");
    }

    #[test]
    fn roster_totals_count_unread_alpha() {
        let mut lines = fleet(4);
        lines[1].alpha_ualpha = None;
        let out = render_roster("", &lines, None, 10, 0, &RosterSources::default());
        assert!(out.contains("(1 not yet read)"), "{out}");
        assert!(out.contains("12 structs"), "{out}");
        // charges 1..=4: none ready at 20, median of [1,2,3,4] is the upper middle.
        assert!(out.contains("charge: 0 at ≥20 (mine/refine-ready) · median 3"), "{out}");
    }

    #[test]
    fn roster_line_reads_the_snapshot_and_alpha_from_the_cache() {
        let mut snap = crate::mcp::perception::Snapshot::default();
        snap.players.insert("1-7".into(), json!({"id":"1-7","planetId":"2-7","fleetId":"9-7"}));
        snap.planets.insert("2-7".into(), json!({"id":"2-7","land":["5-1","5-2"]}));
        for sid in ["5-1", "5-2"] {
            snap.structs.insert(sid.into(), crate::mcp::perception::StructRow { id: sid.into(), owner: "1-7".into(), ..Default::default() });
        }
        let cached = crate::mcp::roster_cache::RosterRow {
            index: Some(7),
            player_id: "1-7".into(),
            name: "x".into(),
            role: "bait".into(),
            planet_id: Some("2-STALE".into()),
            fleet_id: None,
            alpha_ualpha: 3_000_000.0,
            ore: 0.0,
            load: 0.0,
            capacity: 0.0,
            structs_load: 0.0,
            charge: 0,
            last_action_block: 90,
            fetched_at_ms: 0.0,
            pfp_attrs: None,
            chain_name: None,
            planet_ore: None,
            mine_eta_s: None,
            refine_eta_s: None,
            err: None,
        };
        let l = roster_line(7, "x", Some("1-7"), VPlayerRole::Bait, Some(&snap), Some(&cached), 100);
        assert_eq!(l.planet.as_deref(), Some("2-7"));
        assert_eq!(l.fleet.as_deref(), Some("9-7"));
        assert_eq!(l.structs, Some(2));
        assert_eq!(l.alpha_ualpha, Some(3_000_000.0));
        // Snapshot holds the player but no grid row: the cache's lastAction.
        assert_eq!(l.charge, Some(10));
        snap.grid.insert("1-7".into(), {
            let mut g = [0u64; crate::mcp::perception::GRID_N];
            g[crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "lastAction").unwrap()] = 95;
            g
        });
        let fresh = roster_line(7, "x", Some("1-7"), VPlayerRole::Bait, Some(&snap), Some(&cached), 100);
        assert_eq!(fresh.charge, Some(5));

        let none = roster_line(7, "x", Some("1-7"), VPlayerRole::Bait, None, Some(&cached), 100);
        assert_eq!(none.planet.as_deref(), Some("2-STALE"));
        assert_eq!(none.structs, None);
        assert_eq!(none.charge, Some(10));
    }
}

#[cfg(test)]
mod struct_act_tests {
    use super::*;

    #[test]
    fn the_acting_struct_picks_the_signer() {
        assert_eq!(acting_object("attack", &json!({ "attacker_id": "5-1", "target_id": "5-2" })).as_deref(), Some("5-1"));
        assert_eq!(acting_object("defend", &json!({ "defender_id": "5-3", "protected_id": "5-4" })).as_deref(), Some("5-3"));
        assert_eq!(acting_object("defense_clear", &json!({ "defender_id": "5-3" })).as_deref(), Some("5-3"));
        assert_eq!(acting_object("activate", &json!({ "struct_id": "5-5" })).as_deref(), Some("5-5"));
        assert_eq!(acting_object("generator_infuse", &json!({ "struct_id": "5-6" })).as_deref(), Some("5-6"));
        assert_eq!(acting_object("build", &json!({ "struct_type": "Starfighter" })), None, "a build acts on the player's planet");
        assert_eq!(acting_object("activate", &json!({ "struct_id": " " })), None);
    }

    #[test]
    fn deploy_sends_the_structs_own_location_type() {
        // A Command Ship changing ambit moves within its FLEET (objectType 9).
        let (url, msg) = build_virtual_msg(
            "deploy",
            &json!({ "struct_id": "5-1", "ambit": "water", "slot": 0, "location_type": "fleet" }),
            "1-9",
        )
        .unwrap();
        assert_eq!(url, "/structs.structs.MsgStructMove");
        assert_eq!(msg["locationType"], 9);
        assert_eq!(msg["ambit"], 1);
        // Planetary structs (and every caller that predates the field) stay on
        // the planet.
        let (_, msg) = build_virtual_msg("deploy", &json!({ "struct_id": "5-2", "ambit": "land", "slot": 3 }), "1-9").unwrap();
        assert_eq!(msg["locationType"], 2);
        assert_eq!(msg["slot"], 3);
        assert_eq!(location_type_to_enum("Fleet"), 9);
        assert_eq!(location_type_to_enum("garbage"), 2);
    }

    #[test]
    fn facade_prose_that_means_no_tx_is_an_error() {
        assert!(act_text_is_failure("[vplayer 1] build failed: struct limit"));
        assert!(act_text_is_failure("[vplayer 1] mine failed to start: no clock"));
        assert!(act_text_is_failure("Error: build: unknown struct type 'X'"));
        assert!(act_text_is_failure("BLOCKED: guild substation 3-1 can't power another player."));
        assert!(act_text_is_failure("No virtual player matches 'x'."));
        assert!(act_text_is_failure("player_send refused: bad address"));
        assert!(!act_text_is_failure("[vplayer 1] build submitted — tx ABC123\nRead the outcome via structs_intel battle_log / structs_events."));
        assert!(!act_text_is_failure("[vplayer 2] activate submitted — tx (pending)"));
    }

    #[test]
    fn map_actions_all_have_a_named_message() {
        // Every action the map's action bar can send must build a message,
        // or the bar offers a button the façade refuses.
        for (action, args) in [
            ("activate", json!({ "struct_id": "5-1" })),
            ("deactivate", json!({ "struct_id": "5-1" })),
            ("attack", json!({ "attacker_id": "5-1", "target_id": "5-2", "weapon": "primary" })),
            ("defend", json!({ "defender_id": "5-1", "protected_id": "5-2" })),
            ("defense_clear", json!({ "defender_id": "5-1" })),
            ("deploy", json!({ "struct_id": "5-1", "ambit": "air", "slot": 0, "location_type": "fleet" })),
            ("stealth_activate", json!({ "struct_id": "5-1" })),
            ("stealth_deactivate", json!({ "struct_id": "5-1" })),
            ("build_cancel", json!({ "struct_id": "5-1" })),
            ("generator_infuse", json!({ "struct_id": "5-1", "amount": "1000000ualpha" })),
        ] {
            assert!(build_virtual_msg(action, &args, "1-9").is_ok(), "{action} must build");
        }
    }
}
