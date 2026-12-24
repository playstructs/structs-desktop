//! `structs_board` — the operations board, as text. One at-a-glance view of the
//! whole force for the agent: primary status, the team-wide PoW queue, active
//! threats, and recommended next moves. The player's own view of the same
//! things is the Console; `open:true` brings it forward.

use rmcp::model::ContentBlock as Content;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;

use crate::game_state::GAME_STATE;
use crate::hasher::types::TaskRegistry;

/// Tauri command: the registered virtual players, for the board's map dropdown.
#[tauri::command(async)]
pub fn mcp_vplayer_list() -> Vec<serde_json::Value> {
    let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap();
    reg.players
        .iter()
        .map(|p| serde_json::json!({ "index": p.index, "name": p.name, "player_id": p.player_id }))
        .collect()
}

#[derive(Debug, Default, Deserialize)]
pub struct BoardParams {
    /// Bring the Console forward (the player's own view of the board).
    #[serde(default)]
    pub open: bool,
    /// Also render the older in-app overlay via structs_ui (off by default).
    #[serde(default)]
    pub push: bool,
    /// Component directive (absorbed from the retired structs_ui tool). When
    /// present, the call shows this surface to the human instead of rendering
    /// the ops board: "notify" shows-and-returns, "prompt" blocks for their answer.
    #[serde(default)]
    pub component: Option<serde_json::Value>,
    /// notify (default) or prompt — only used with `component`.
    #[serde(default)]
    pub mode: Option<String>,
    /// prompt only: seconds to wait for the human (clamped 10–600).
    #[serde(default)]
    pub timeout_secs: Option<u64>,
    /// Web dashboard control: "status" (or `true`) reports state + the
    /// shareable URL; "on"/"off" toggles serving. Opt-in, default off.
    #[serde(default)]
    pub web: Option<serde_json::Value>,
}

pub async fn execute(
    app: &tauri::AppHandle,
    registry: &Arc<TaskRegistry>,
    params: BoardParams,
) -> Vec<Content> {
    // Web-dashboard control path (opt-in, default off).
    if let Some(web) = &params.web {
        let op = match web {
            serde_json::Value::Bool(true) => "status",
            serde_json::Value::String(s) => s.as_str(),
            _ => "status",
        };
        let enabled = match op {
            "on" => {
                let e = crate::mcp::web_board::set_enabled(true);
                crate::mcp::feed::report(access_line("turned the web dashboard on"));
                e
            }
            "off" => {
                let e = crate::mcp::web_board::set_enabled(false);
                crate::mcp::feed::report(access_line("turned the web dashboard off"));
                e
            }
            _ => crate::mcp::web_board::is_enabled(),
        };
        let text = if enabled {
            format!(
                "Web dashboard: ENABLED\n  {}\nOpening the link sets a session cookie and drops the token from the address bar.\n\
                 The server binds 127.0.0.1 only — a REMOTE human reaches it through their own tunnel, e.g.\n  \
                 ssh -L 8420:127.0.0.1:8420 <user>@<this-host>\nthen opens the URL locally. \
                 Disable any time with structs_board {{web:\"off\"}}.",
                crate::mcp::web_board::board_url()
            )
        } else {
            "Web dashboard: disabled (default). Enable with structs_board {web:\"on\"} or in System › Settings › Access — \
             then share the returned URL; the bearer token in it grants FULL operator control to whoever holds it."
                .to_string()
        };
        return vec![Content::text(text)];
    }
    // Component directive path (the former structs_ui tool).
    if let Some(component) = &params.component {
        let mode = params.mode.clone().unwrap_or_else(|| "notify".to_string());
        return show_component(app, &mode, component.clone(), params.timeout_secs).await;
    }
    let render = render_board(registry).await;
    let mut out = render.text;

    if params.open {
        let was_open = crate::mcp::command_windows::console_is_open(app);
        if crate::mcp::command_windows::summon_console(app, "structs_board open") {
            if !was_open {
                out.push_str("\nOpened the Console — it refreshes on its own; no need to loop structs_board.\n");
            }
        } else {
            out.push_str("\n(couldn't open the Console)\n");
        }
    }

    // ── Optional summary push into the feed ──
    // `push` pipes a one-line summary into the one feed (Needs you ▸ All events).
    if params.push {
        // The agent's own summary: an AGENT line about nothing in particular.
        let mut l = crate::mcp::feed::FeedLine::new(crate::mcp::feed::Actor::Agent, crate::mcp::feed::clean(&render.push_line))
            .sev(crate::mcp::feed::Severity::Notice)
            .naming_ids();
        l.subject = Some(crate::mcp::feed::Ref::new("agent", "board", Some("Agent".into())));
        crate::mcp::feed::report(l);
    }

    vec![Content::text(out)]
}

/// The board, computed once: the agent-facing text and the one-line feed summary.
struct BoardRender {
    text: String,
    push_line: String,
}

/// The room a Needs-you row answers in, as the rail names it.
fn room_name(r: crate::mcp::needs_you::Room) -> &'static str {
    use crate::mcp::needs_you::Room;
    match r {
        Room::Now => "Now",
        Room::Industry => "Industry",
        Room::Military => "Military",
        Room::Galaxy => "Guilds & Galaxy",
        Room::System => "System",
    }
}

/// The verdict, Needs you and Orders, as the Command window's shell reads
/// them (one status, one list of rows, one Orders strip): the agent's text.
fn command_lines() -> String {
    let st = crate::mcp::status::current();
    let rows = crate::mcp::needs_you::refresh();
    let lines = crate::mcp::needs_you::status();
    let strip = crate::mcp::order_book::strip_words(&crate::mcp::order_book::rows());
    command_text(&st, &rows, &lines, &strip)
}

/// How many Needs-you rows the text lists before `n more in Now`.
const ROWS_SHOWN: usize = 12;

/// The shell's reads as text. Pure.
fn command_text(
    st: &crate::mcp::status::Status,
    rows: &[crate::mcp::needs_you::NeedRow],
    lines: &[crate::mcp::needs_you::StatusLine],
    strip: &str,
) -> String {
    use crate::mcp::needs_you::Room;
    let mut out = format!(
        "Status: {}{} ({})\n",
        st.word,
        if st.words.is_empty() { String::new() } else { format!(" · {}", st.words) },
        st.ok_of
    );
    let rooms = [Room::Now, Room::Industry, Room::Military, Room::Galaxy, Room::System];
    let badges: Vec<String> = rooms
        .iter()
        .map(|r| (r, rows.iter().filter(|x| x.room == *r).count()))
        .filter(|(_, n)| *n > 0)
        .map(|(r, n)| format!("{} {}", room_name(*r), n))
        .collect();
    out.push_str(&format!(
        "Needs you {}{}\n",
        rows.len(),
        if badges.is_empty() { String::new() } else { format!(" — {}", badges.join(" · ")) }
    ));
    for r in rows.iter().take(ROWS_SHOWN) {
        out.push_str(&format!("   [{}] {} · {} · {}\n", room_name(r.room), r.title, r.reason, r.plan.label));
    }
    if rows.len() > ROWS_SHOWN {
        out.push_str(&format!("   {} more in Now\n", rows.len() - ROWS_SHOWN));
    }
    // Uncounted lines under the list (Power's trouble): never a row.
    for l in lines {
        out.push_str(&format!("   ({}, not counted) {} · {}\n", room_name(l.room), l.title, l.words));
    }
    out.push_str(&format!("Orders: {strip}\n"));
    out
}

async fn render_board(registry: &Arc<TaskRegistry>) -> BoardRender {
    // ── Primary player status ──
    let (charge, load, cap, ore, alpha, nstructs, nonline, pid, name) = {
        let gs = GAME_STATE.read().unwrap();
        let online = gs
            .structs
            .values()
            .filter(|s| s.status & 4 != 0 && s.status & 32 == 0)
            .count();
        (
            gs.get_charge(),
            gs.total_load(),
            gs.total_capacity(),
            gs.ore.unwrap_or(0.0),
            gs.alpha.unwrap_or(0.0),
            gs.structs.len(),
            online,
            gs.player_id.clone().unwrap_or_else(|| "?".into()),
            gs.player_name.clone().unwrap_or_default(),
        )
    };
    // Enough to build, switch a rig on or move the Command Ship.
    let charge_ready = charge >= 3;

    // ── Team PoW queue ──
    let mut running = 0usize;
    let mut waiting = 0usize;
    let mut completed = 0usize;
    let mut by_type: HashMap<String, usize> = HashMap::new();
    for entry in registry.tasks.iter() {
        let s = entry.value().snapshot();
        match s.status.as_str() {
            "running" => running += 1,
            "waiting" | "starting" => waiting += 1,
            "completed" => completed += 1,
            _ => {}
        }
        if let Some(t) = &s.task_type {
            *by_type.entry(t.clone()).or_insert(0) += 1;
        }
    }
    let mut type_summary: Vec<String> = by_type.iter().map(|(t, n)| format!("{}×{}", n, t)).collect();
    type_summary.sort();

    // ── Threats across the team (last ~2 min) ──
    let now = crate::hasher::types::now_millis();
    let (_, threats) = crate::mcp::tools::events::poll_team_threats(now - 120_000.0).await;

    let nvp = {
        let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap();
        reg.players.len()
    };

    // ── Guild power infrastructure (reactor + entry substation) ──
    let guild_id_opt = { GAME_STATE.read().unwrap().guild_id.clone() };
    let gpower = if let Some(gid) = guild_id_opt.as_deref().filter(|s| !s.is_empty()) {
        crate::mcp::guild_power::resolve_guild_power(
            &crate::mcp::cosmos_client::CosmosClient::new(),
            gid,
        )
        .await
        .ok()
    } else {
        None
    };

    let margin = if cap > 0.0 { (1.0 - load / cap) * 100.0 } else { 0.0 };

    // ── Recommendations ──
    let mut recs: Vec<String> = Vec::new();
    if !threats.is_empty() {
        recs.push("Under attack — battle_log to ID the attacker, then structs_strike to counter (or structs_action defend).".into());
    }
    if cap > 0.0 && margin < 15.0 {
        recs.push("Power margin low — avoid new online structs or free power.".into());
    }
    if waiting > running && waiting > 5 {
        recs.push(format!("{} proofs waiting: builds and raids get easier with age, and daily steps go in turn.", waiting));
    }
    if charge_ready && threats.is_empty() {
        recs.push("Quiet, with charge to spend — switch a rig on for today's step, build, or advance a kill-chain (structs_strike).".into());
    }
    if recs.is_empty() {
        recs.push("Hold — nothing urgent; the Decoys are watching and grinding.".into());
    }

    // ── The Command shell's three reads: the verdict, Needs you, Orders ──
    let command = tokio::task::spawn_blocking(command_lines).await.unwrap_or_default();

    // ── Text board (agent) ──
    let mut out = String::new();
    out.push_str("══ COMMAND BOARD ══\n");
    out.push_str(&command);
    out.push_str(&format!(
        "Primary {} {} — charge {} ({}) · power {}/{} ({:.0}% free) · {}/{} structs online · ore {} alpha {}\n",
        pid, name, charge, if charge_ready { "READY" } else { "charging" },
        crate::mcp::tools::format::format_power(load),
        crate::mcp::tools::format::format_power(cap),
        margin, nonline, nstructs,
        crate::mcp::tools::format::format_ore(ore),
        crate::mcp::tools::format::format_alpha(alpha * 1e6)
    ));
    out.push_str(&format!("Virtual players: {}\n", nvp));
    if let Some(gp) = &gpower {
        out.push_str(&format!(
            "Guild power: reactor fuel {} ({}% comm) · substation {} cap / {} conns / {} each · headroom ~{} more\n",
            crate::mcp::tools::format::format_power(gp.reactor_fuel),
            (gp.reactor_commission * 100.0) as i64,
            crate::mcp::tools::format::format_power(gp.sub_capacity),
            gp.sub_connection_count,
            crate::mcp::tools::format::format_power(gp.sub_connection_capacity),
            gp.supportable_more
        ));
    }
    out.push_str(&format!(
        "PoW queue: {} running · {} waiting · {} done{}\n",
        running, waiting, completed,
        if type_summary.is_empty() { String::new() } else { format!("  [{}]", type_summary.join(", ")) }
    ));
    if threats.is_empty() {
        out.push_str("Threats: ✓ none (last 2m)\n");
    } else {
        out.push_str(&format!("Threats: ⚠ {} active —\n", threats.len()));
        for t in threats.iter().take(8) {
            out.push_str(&format!("   {}\n", t));
        }
    }
    out.push_str("Recommended:\n");
    for r in &recs {
        out.push_str(&format!("   • {}\n", r));
    }

    // `load`/`cap` are MILLIWATTS. Printing them with a bare "W" suffix was the
    // exact off-by-1000 the status card had fixed and this line still carried,
    // so the feed summary read "15407370.0/15467472.0W".
    let push_line = format!(
        "charge {} · {}/{} · {}/{} online · {} vp · PoW {}r/{}w · {}",
        charge,
        crate::mcp::tools::format::format_power(load),
        crate::mcp::tools::format::format_power(cap),
        nonline, nstructs, nvp, running, waiting,
        if threats.is_empty() { "no threats".to_string() } else { format!("⚠ {} threats", threats.len()) }
    );

    BoardRender { text: out, push_line }
}

// ══════════════════════════════════════════════════════════════════════════
// Human-facing component directives — absorbed from the retired `structs_ui`
// tool. `structs_board {component:{kind:...}, mode:"notify"|"prompt"}` sends a
// declarative spec to the webview renderer via `ui_bridge`; `notify`
// shows-and-returns, `prompt` blocks until the human answers.
// ══════════════════════════════════════════════════════════════════════════

/// Component kinds the frontend renderer understands.
const KNOWN_KINDS: &[&str] = &[
    "open_menu", "panel", "menu", "dialogue", "info", "map_preview", "hud_badge", "toast",
    "raw_html", "dismiss",
];

/// Validate a directive spec. Returns the resolved `kind` on success, or a
/// human-readable error. Pure (no I/O) so it is unit-testable.
fn validate_component(mode: &str, component: &serde_json::Value) -> Result<String, String> {
    let kind = component
        .get("kind")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| {
            format!(
                "component must be an object with a string `kind` (one of: {}).",
                KNOWN_KINDS.join(", ")
            )
        })?;
    if !KNOWN_KINDS.contains(&kind.as_str()) {
        return Err(format!(
            "unknown component kind '{}'. Known kinds: {}.",
            kind,
            KNOWN_KINDS.join(", ")
        ));
    }
    if mode.eq_ignore_ascii_case("prompt")
        && matches!(kind.as_str(), "toast" | "hud_badge" | "map_preview" | "dismiss")
    {
        return Err(format!(
            "kind '{}' is display-only and cannot be used in prompt mode. Use mode 'notify', or a prompt-capable kind (menu, dialogue, panel).",
            kind
        ));
    }
    Ok(kind)
}

async fn show_component(
    app_handle: &tauri::AppHandle,
    mode: &str,
    component: serde_json::Value,
    timeout_secs: Option<u64>,
) -> Vec<Content> {
    use crate::mcp::ui_bridge::{self, UiOutcome};
    let kind = match validate_component(mode, &component) {
        Ok(k) => k,
        Err(e) => return vec![Content::text(format!("Error: {}", e))],
    };

    match ui_bridge::show_ui(app_handle, mode, component, timeout_secs).await {
        Ok(UiOutcome::Shown) => vec![Content::text(format!(
            "Shown to the human ({} surface). Display-only — returns no input.",
            kind
        ))],
        Ok(UiOutcome::Answered(value)) => vec![Content::text(format!(
            "Human responded: {}",
            serde_json::to_string(&value).unwrap_or_else(|_| "<unserializable>".to_string())
        ))],
        Ok(UiOutcome::Cancelled) => {
            vec![Content::text("Human dismissed the prompt without choosing (cancelled).".to_string())]
        }
        Ok(UiOutcome::TimedOut) => vec![Content::text(
            "Prompt timed out — the human did not respond in time. Proceed without their input or try again.".to_string(),
        )],
        Ok(UiOutcome::Disabled) => vec![Content::text(
            "Agent UI is disabled by the human (agent_ui policy is off). Directive dropped. Re-enable with structs_policy set agent_ui true.".to_string(),
        )],
        Ok(UiOutcome::RateLimited) => vec![Content::text(
            "Rate limit exceeded — too many UI directives in a short window. Slow down and retry.".to_string(),
        )],
        Err(e) => vec![Content::text(format!("Error showing UI: {}", e))],
    }
}

#[cfg(test)]
mod component_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn valid_kinds_pass() {
        assert_eq!(validate_component("notify", &json!({"kind":"toast"})).unwrap(), "toast");
        assert_eq!(validate_component("prompt", &json!({"kind":"menu"})).unwrap(), "menu");
        assert_eq!(validate_component("prompt", &json!({"kind":"dialogue"})).unwrap(), "dialogue");
    }

    /// r24 Phase 7: the agent's board text carries the shell's three reads
    /// in the rooms' words.
    #[test]
    fn the_board_text_reads_the_verdict_needs_you_by_room_and_orders() {
        use crate::mcp::needs_you::{self as ny, Room};
        assert_eq!(
            [Room::Now, Room::Industry, Room::Military, Room::Galaxy, Room::System].map(room_name),
            ["Now", "Industry", "Military", "Guilds & Galaxy", "System"]
        );
        let st = crate::mcp::status::verdict_of(Vec::new(), 0.0);
        let mut rows = ny::raid_advise_rows(&[ny::RaidPlan { planet: "2-7".into(), owner_name: "Kestrin".into(), ore: 66.0, why: String::new(), at_ms: 1.0 }]);
        rows.extend(ny::join_row("0-5", &[("1-9".into(), "Wren".into(), None)], ""));
        let t = command_text(&st, &rows, &[], "Industry 6 running · 1 blocked by power · Military 4 running · 1 holding");
        assert!(t.starts_with("Status: OK"), "{t}");
        assert!(t.contains("Needs you 2 — Military 1 · Guilds & Galaxy 1\n"), "{t}");
        assert!(t.contains("   [Military] Raid · 2-7 · Kestrin"), "{t}");
        assert!(t.contains("   [Guilds & Galaxy] Wren · 1-9"), "{t}");
        assert!(t.contains("Orders: Industry 6 running · 1 blocked by power · Military 4 running · 1 holding\n"), "{t}");
        let none = command_text(&st, &[], &[], "Industry 0 running · Military 0 running");
        assert!(none.contains("Needs you 0\n"), "{none}");
    }

    #[test]
    fn missing_kind_errors() {
        assert!(validate_component("notify", &json!({"title":"x"})).is_err());
    }

    #[test]
    fn unknown_kind_errors() {
        let e = validate_component("notify", &json!({"kind":"hologram"})).unwrap_err();
        assert!(e.contains("unknown component kind"));
    }

    #[test]
    fn display_only_kinds_rejected_in_prompt_mode() {
        for k in ["toast", "hud_badge", "map_preview", "dismiss"] {
            let e = validate_component("prompt", &json!({"kind": k})).unwrap_err();
            assert!(e.contains("display-only"), "{} should be display-only", k);
        }
        // …but allowed in notify mode
        assert!(validate_component("notify", &json!({"kind":"hud_badge"})).is_ok());
    }
}

/// A web-dashboard switch flipped by the agent: about System › Access.
fn access_line(words: &str) -> crate::mcp::feed::FeedLine {
    crate::mcp::feed::FeedLine::acting(words)
        .about(crate::mcp::feed::Ref::system("access", "Access"))
        .sev(crate::mcp::feed::Severity::Notice)
}
