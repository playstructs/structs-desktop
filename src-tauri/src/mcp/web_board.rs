//! The Console over the web — the SAME console/index.html the native window
//! runs, served as an authenticated web page from the MCP axum server,
//! so a human can drive the full dashboard from a browser (e.g. through an SSH
//! tunnel to a server-hosted app). A tiny frontend shim (board-shim.js) maps
//! `window.__TAURI__.core.invoke` onto `POST /board/invoke/<cmd>` and
//! `event.listen` onto one SSE stream at `/board/events`.
//!
//! OPT-IN: everything here 404s until the player enables it
//! (`structs_board web:"on"` or System ▸ Status ▸ Agents). Auth: the existing
//! MCP bearer token, delivered once as `?token=` and converted to an HttpOnly
//! cookie scoped to /board. The bearer token IS the operator authority — the
//! web path deliberately bypasses `require_trusted` (which gates the *native*
//! window write commands) by calling the shared `*_impl` bodies, which carry
//! the audit-feed pushes so web writes are logged identically.
//!
//! The server binds 127.0.0.1 only; remote humans reach it through the
//! operator's own tunnel (SSH/Tailscale/…). No TLS/CORS surface is added.

use std::convert::Infallible;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};

use axum08::extract::{Path, State};
use axum08::http::{header, StatusCode, Uri};
use axum08::response::sse::{Event as SseEvent, KeepAlive, Sse};
use axum08::response::{IntoResponse, Response};
use axum08::routing::{get, post};
use axum08::Json;
use serde_json::{json, Value};
use tokio::sync::broadcast;

use crate::hasher::types::TaskRegistry;

pub const BOARD_COOKIE: &str = "structs_board";

// ── Opt-in flag ─────────────────────────────────────────────────────────────

static WEB_BOARD_ENABLED: AtomicBool = AtomicBool::new(false);

/// How many web-board event streams are open right now. A browser tab on the
/// web board is a reader the stats engine has to sweep for, exactly as a
/// native Terminal window is (`game_stats::watched`): with the web page as
/// the only viewer the engine never swept at all — `heavy_updated_ms` stayed
/// 0 for an hour and every live player was an id without a name.
static VIEWERS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
pub fn viewers() -> usize {
    VIEWERS.load(Ordering::Relaxed)
}
/// One open event stream; the count falls when the stream is dropped, which
/// is when the browser tab closes or reconnects.
struct Viewer;
impl Viewer {
    fn open() -> Self {
        VIEWERS.fetch_add(1, Ordering::Relaxed);
        Viewer
    }
}
impl Drop for Viewer {
    fn drop(&mut self) {
        VIEWERS.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Load the persisted flag into the runtime atomic. Called at server start.
pub fn init_from_config() {
    let cfg = crate::mcp::config::McpConfig::load();
    WEB_BOARD_ENABLED.store(cfg.web_board_enabled, Ordering::Relaxed);
}

pub fn is_enabled() -> bool {
    WEB_BOARD_ENABLED.load(Ordering::Relaxed)
}

/// Flip the flag (runtime + persisted). Returns the new state.
pub fn set_enabled(enabled: bool) -> bool {
    WEB_BOARD_ENABLED.store(enabled, Ordering::Relaxed);
    let mut cfg = crate::mcp::config::McpConfig::load();
    cfg.web_board_enabled = enabled;
    if enabled {
        cfg.ensure_token();
    }
    let _ = cfg.save();
    enabled
}

/// The shareable URL (valid once enabled).
pub fn board_url() -> String {
    let mut cfg = crate::mcp::config::McpConfig::load();
    cfg.ensure_token();
    format!(
        "http://127.0.0.1:{}/board?token={}",
        cfg.port,
        cfg.bearer_token.as_deref().unwrap_or("")
    )
}

// ── Event bus ───────────────────────────────────────────────────────────────

/// Fan-out for every board-directed event: native window AND web SSE viewers.
pub static BOARD_BUS: LazyLock<broadcast::Sender<(String, Value)>> =
    LazyLock::new(|| broadcast::channel(256).0);

/// The windows that hear the board family's events (`feed-line`,
/// `needs-you-changed`, `orders-changed`, …) and may sign struct acts: the
/// Console, in any of its windows.
pub fn is_board_window(label: &str) -> bool {
    crate::mcp::command_windows::is_console_label(label) || is_messages_label(label)
}

/// The Messages window (console/messages.html): `messages` speaks as the
/// primary, `messages-1-N` as another identity. It is built from the Console's
/// own code, so it hears the Console's events and signs in place like the
/// Console does (owner's decision, 2026-12-17). The old Comms window keeps its
/// `chat` / `chat-*` labels and stays untrusted (board_pages.rs).
pub fn is_messages_label(label: &str) -> bool {
    label == "messages"
        || label.strip_prefix("messages-1-").is_some_and(|id| !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit()))
}

/// Single choke point replacing every `emit_to("board", …)`. The broadcast
/// always fires (web viewers may exist with no native window); the native emit
/// keeps its window-existence guard.
///
/// ONE emission, never `emit_to` per label: the board's JS uses plain
/// `listen()`, which registers with `EventTarget::Any`, and Tauri matches
/// Any-target listeners against EVERY targeted emit in EVERY webview
/// (`match_any_or_filter`, tauri src/event/listener.rs). A per-label loop
/// therefore delivered one copy per open board window to each listener — the
/// moment the Stream pop-out existed, the whole board (grass stream included)
/// received everything twice. A single `emit_filter` delivers exactly once per
/// listener; the label filter only constrains target-scoped listeners, and
/// windows without a listener for the event name receive nothing at all.
pub fn emit_board<S: serde::Serialize>(app: &tauri::AppHandle, event: &str, payload: S) {
    let value = serde_json::to_value(&payload).unwrap_or(Value::Null);
    crate::mcp::events::record(event);
    let _ = BOARD_BUS.send((event.to_string(), value.clone()));
    use tauri::{Emitter, EventTarget, Manager};
    if app.webview_windows().keys().any(|l| is_board_window(l)) {
        let _ = app.emit_filter(event, value, |t| {
            matches!(t,
                EventTarget::Window { label }
                | EventTarget::Webview { label }
                | EventTarget::WebviewWindow { label }
                | EventTarget::AnyLabel { label }
                    if is_board_window(label.as_str()))
        });
    }
}

/// Hand an event that Tauri is ALSO delivering itself (an `Audience::All`
/// `app.emit`) to the web page's stream only. `emit_board` would re-emit it
/// to the native board windows, which already have it; this is the half
/// that `app.emit` cannot do — a browser is not a Tauri window.
///
/// Without it every `matrix::*` event stopped at the native windows, and the
/// Comms cards over the web were a snapshot: a reaction, an edit, a reply
/// landed on the server and the card never redrew.
pub fn relay<S: serde::Serialize>(event: &str, payload: S) {
    let value = serde_json::to_value(&payload).unwrap_or(Value::Null);
    let _ = BOARD_BUS.send((event.to_string(), value));
}

// ── Router ──────────────────────────────────────────────────────────────────

#[derive(Clone)]
pub struct WebState {
    pub app: tauri::AppHandle,
    pub registry: Arc<TaskRegistry>,
}

pub fn router(state: WebState) -> axum08::Router {
    axum08::Router::new()
        .route("/board", get(board_redirect))
        .route("/board/", get(board_index))
        .route("/board/events", get(board_events))
        .route("/board/invoke/{command}", post(board_invoke))
        .route("/board/proof/{store}/{attribute}/{object}", get(board_proof))
        .route("/board/{*path}", get(board_asset))
        .with_state(state)
}

fn disabled() -> Response {
    (StatusCode::NOT_FOUND, "not found").into_response()
}

/// /board → /board/ (preserving the query) so the page's relative asset
/// paths (css/…, board.js) resolve under /board/ with no base-href tricks.
async fn board_redirect(uri: Uri) -> Response {
    if !is_enabled() {
        return disabled();
    }
    let location = match uri.query() {
        Some(q) => format!("/board/?{q}"),
        None => "/board/".to_string(),
    };
    (StatusCode::FOUND, [(header::LOCATION, location)]).into_response()
}

/// /board/ — token-in-query gets swapped for an HttpOnly cookie (and the token
/// scrubbed from the address bar via redirect); otherwise on to the Console.
async fn board_index(State(st): State<WebState>, uri: Uri) -> Response {
    if !is_enabled() {
        return disabled();
    }
    let has_token = uri
        .query()
        .unwrap_or("")
        .split('&')
        .any(|p| p.split_once('=').map(|(k, _)| k == "token").unwrap_or(false));
    if has_token {
        // Middleware already validated it — mint the session cookie.
        let token = uri
            .query()
            .unwrap_or("")
            .split('&')
            .find_map(|p| p.strip_prefix("token="))
            .unwrap_or("");
        return (
            StatusCode::FOUND,
            [
                (header::LOCATION, board_location(uri.query().unwrap_or(""))),
                (
                    header::SET_COOKIE,
                    format!("{BOARD_COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/board"),
                ),
            ],
        )
            .into_response();
    }
    let _ = &st;
    (StatusCode::FOUND, [(header::LOCATION, board_location(uri.query().unwrap_or("")))]).into_response()
}

/// The page the web board serves: the Console.
pub const WEB_PAGE: &str = "/board/console/index.html";

/// Where `/board/` lands: the Console, with every query parameter except the
/// token, in order. `console=1` (the older switch for it) is dropped too.
fn board_location(query: &str) -> String {
    let target = WEB_PAGE;
    let rest: Vec<&str> = query
        .split('&')
        .filter(|p| !p.is_empty() && p.split('=').next() != Some("token") && *p != "console=1")
        .collect();
    if rest.is_empty() {
        target.to_string()
    } else {
        format!("{target}?{}", rest.join("&"))
    }
}

/// Embedded frontend assets via the Tauri asset resolver (same bytes the
/// native webview gets; falls back to disk reads in dev).
async fn board_asset(State(st): State<WebState>, Path(path): Path<String>) -> Response {
    if !is_enabled() {
        return disabled();
    }
    serve_asset(&st, &path)
}

fn serve_asset(st: &WebState, path: &str) -> Response {
    match st.app.asset_resolver().get(path.to_string()) {
        Some(asset) => {
            // The stylesheets are written for the game, where the frontend is
            // the web root, so they reference sprites and the icon font
            // absolutely (`url("/img/…")`, `url('/fonts/…')`). Here everything
            // lives under /board — and the session cookie is scoped to /board
            // too — so those requests 404'd and the browser copy rendered with
            // NO icons and NO checkbox/radio art at all. Re-base them on the
            // way out rather than widening the auth surface to serve /img and
            // /fonts at the root.
            let bytes = if is_css(&asset.mime_type, path) {
                rebase_css_urls(&asset.bytes)
            } else {
                asset.bytes
            };
            ([(header::CONTENT_TYPE, asset.mime_type)], bytes).into_response()
        }
        None => (StatusCode::NOT_FOUND, "not found").into_response(),
    }
}

fn is_css(mime: &str, path: &str) -> bool {
    mime.starts_with("text/css") || path.ends_with(".css")
}

/// Prefix root-absolute `url(...)` targets with `/board`. Leaves relative URLs,
/// `data:` URIs and absolute URLs with a scheme untouched.
fn rebase_css_urls(bytes: &[u8]) -> Vec<u8> {
    let Ok(css) = std::str::from_utf8(bytes) else {
        return bytes.to_vec();
    };
    let mut out = String::with_capacity(css.len() + 512);
    let mut rest = css;
    while let Some(i) = rest.find("url(") {
        out.push_str(&rest[..i + 4]);
        rest = &rest[i + 4..];
        // Preserve whichever quote style the source used.
        let quote = rest.chars().next().filter(|c| *c == '"' || *c == '\'');
        let after_quote = if quote.is_some() { &rest[1..] } else { rest };
        if let Some(q) = quote {
            out.push(q);
        }
        if after_quote.starts_with('/') {
            out.push_str("/board");
        }
        rest = after_quote;
    }
    out.push_str(rest);
    out.into_bytes()
}

/// SSE tail of the board event bus. Keep-alive comments (~15s) keep SSH
/// tunnels from idling out. Lagged receivers skip (the board self-heals via
/// its own polling cadences).
async fn board_events() -> Response {
    if !is_enabled() {
        return disabled();
    }
    use tokio_stream::StreamExt;
    // Everything rides ONE SSE event name with the real name in the envelope.
    // Named SSE events would each need `addEventListener(name)` on the client,
    // which meant the shim carried a hand-maintained list of event names — and
    // any listener registered for a name not on that list silently never fired
    // until the next reconnect. With an envelope the client needs one listener
    // and a new event type works with no client change at all.
    // The viewer lives inside the stream's closure, so it is counted for
    // exactly as long as the stream is.
    let viewer = Viewer::open();
    let stream = tokio_stream::wrappers::BroadcastStream::new(BOARD_BUS.subscribe()).filter_map(
        move |msg| -> Option<Result<SseEvent, Infallible>> {
            let _open = &viewer;
            match msg {
                Ok((name, payload)) => Some(Ok(SseEvent::default()
                    .event("board")
                    .data(json!({ "event": name, "payload": payload }).to_string()))),
                Err(_lagged) => None,
            }
        },
    );
    Sse::new(stream).keep_alive(KeepAlive::default()).into_response()
}


/// A JSON array of strings from a web call's body (empty when absent). Pure.
fn str_list(v: Option<&Value>) -> Vec<String> {
    v.and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

#[cfg(test)]
mod asset_tests {
    use super::*;

    #[test]
    fn an_open_event_stream_counts_as_a_viewer_until_it_is_dropped() {
        let before = viewers();
        let a = Viewer::open();
        let b = Viewer::open();
        assert_eq!(viewers(), before + 2);
        drop(a);
        assert_eq!(viewers(), before + 1);
        drop(b);
        assert_eq!(viewers(), before);
    }

    fn rebase(s: &str) -> String {
        String::from_utf8(rebase_css_urls(s.as_bytes())).unwrap()
    }

    /// The three shapes that actually appear in sui.css / main.css /
    /// structicons.css — double-quoted, single-quoted, and bare.
    #[test]
    fn root_absolute_urls_get_the_board_prefix() {
        assert_eq!(
            rebase(r#"a{background:url("/img/sui/form/checkbox_true.png")}"#),
            r#"a{background:url("/board/img/sui/form/checkbox_true.png")}"#
        );
        assert_eq!(
            rebase("@font-face{src:url('/fonts/Structicons.woff?471nh8')}"),
            "@font-face{src:url('/board/fonts/Structicons.woff?471nh8')}"
        );
        assert_eq!(rebase("a{background:url(/img/x.png)}"), "a{background:url(/board/img/x.png)}");
    }

    /// Anything not root-absolute must be left exactly as it was.
    #[test]
    fn relative_data_and_scheme_urls_are_untouched() {
        for css in [
            "@font-face{src:url(../../fonts/sui/ExtremeHazard.ttf)}",
            r#"a{background:url("img/pfp/head.png")}"#,
            "a{background:url(data:image/png;base64,AAAA)}",
            r#"a{background:url("https://example.com/x.png")}"#,
        ] {
            assert_eq!(rebase(css), css, "rewrote a URL it should not have: {css}");
        }
    }

    #[test]
    fn multiple_urls_in_one_declaration_all_rebase() {
        let src = "@font-face{src:url('/fonts/a.eot') format('eot'),url('/fonts/a.woff') format('woff')}";
        let got = rebase(src);
        assert_eq!(got.matches("/board/fonts/").count(), 2);
        // `format('eot')` is not a url() and must survive untouched.
        assert!(got.contains("format('eot')"), "got: {got}");
    }

    #[test]
    fn css_with_no_urls_is_unchanged() {
        let css = ".x{color:red}";
        assert_eq!(rebase(css), css);
    }
}

// ── Invoke dispatcher ───────────────────────────────────────────────────────

fn ok_json<S: serde::Serialize>(v: S) -> Response {
    Json(serde_json::to_value(v).unwrap_or(Value::Null)).into_response()
}

fn err_json(e: String) -> Response {
    (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": e }))).into_response()
}

fn from_result<S: serde::Serialize>(r: Result<S, String>) -> Response {
    match r {
        Ok(v) => ok_json(v),
        Err(e) => err_json(e),
    }
}

/// The window label a web caller's signing runs under (`feed::as_window`):
/// its transactions are YOU's, exactly as from a trusted app window.
const WEB_LABEL: &str = "web-board";

/// Commands the web path refuses by design. Each one acts on the HOST, not
/// on the browser: a window would open on the machine running Structs, a
/// file would be written and revealed there, or open windows there would be
/// rearranged. Answering with a reason (not "unknown command") lets the page
/// fail cleanly.
const WEB_REFUSED: &[(&str, &str)] = &[
    ("desktop_account_export", "Export account keys in the Structs desktop app."),
    ("desktop_account_export_finish", "Account exports are confirmed only by the game window."),
    ("console_layout_preview", "Review display placements in the Structs desktop app."),
    ("console_layout_startup", "Choose startup layouts in the Structs desktop app."),
    ("console_layouts_read", "Desktop layouts are available in the Structs desktop app."),
    ("console_layout_save", "Save desktop layouts in the Structs desktop app."),
    ("console_layout_restore", "Restore desktop layouts in the Structs desktop app."),
    ("matrix_open_as", "Open a Replicant’s Comms window in the desktop app."),
    ("open_chat_window", "Open Comms in this browser."),
    ("open_console_window", "Open the Console destination in this browser."),
    ("open_console_workspace", "Open a separate browser window using the Console window control."),
    ("apply_guild_switch", "Switch the game connection in the Structs desktop app."),
    ("matrix_open_url", "Open links in this browser, not on the machine running Structs."),
    ("sound_pick_file", "Choose audio files in the Structs desktop app."),
    ("sound_import", "Import sound packs in the Structs desktop app."),
    ("sound_export", "Export sound packs in the Structs desktop app."),
    ("sound_reveal_config", "Reveal the sound configuration in the Structs desktop app."),
    ("desktop_account_open", "Manage the game account in the Structs desktop app."),
    ("sim_address_open", "Player challenges open in the Structs desktop app."),
    ("sim_challenge_open", "Challenges open in the Structs desktop app."),
    ("sim_live_join_open", "Live matches open in the Structs desktop app."),
    ("mcp_dossier_window", "Open the object in this browser from the Console."),
    ("simulator_open", "The Battle Simulator window opens on the machine running Structs, not in this browser."),
    ("export_log_bundle", "The log bundle is written to the disk of the machine running Structs. Export it there."),
    ("get_mcp_config", "Agent access is shown in the Structs desktop app: its settings hold the agent token."),
    ("set_mcp_enabled", "Switch agent access in the Structs desktop app."),
    ("download_and_install_update", "Updates install on the machine running Structs. Install it there."),
    ("relaunch_app", "Restart Structs on the machine it runs on."),
    ("open_url", "Open links in this browser, not on the machine running Structs."),
    ("sound_mount_delete", "Remove a sound and its files in the Structs desktop app."),
    ("matrix_status_sharing", "Switch status sharing in the Structs desktop app."),
    ("matrix_agreement_open", "Renting from a message signs with the game account. Open the agreement in the Structs desktop app."),
];

/// The refusal for `command` over the web, if it has one.
fn web_refusal(command: &str) -> Option<String> {
    if let Some((_, why)) = WEB_REFUSED.iter().find(|(c, _)| *c == command) {
        return Some((*why).to_string());
    }
    None
}

/// `ticket_acts::mcp_ticket_sign` past its window gate: War's acts sign in
/// `war`, the rest in `ticket_acts`. The caller wraps it in `as_window`.
async fn ticket_sign(app: &tauri::AppHandle, act: &str, args: &Value) -> Result<Value, String> {
    if crate::mcp::war::handles(act) {
        return crate::mcp::war::sign(app, act, args).await;
    }
    if !crate::mcp::ticket_acts::handles(act) {
        return Err(format!("'{act}' signs through its own command (one of: {})", crate::mcp::ticket_acts::ACTS.join(", ")));
    }
    crate::mcp::ticket_acts::sign(app, act, args).await
}


/// A proven Structs attribute for a teammate (mirror::verify::Bundle). The
/// receiver verifies it with its own light client; this machine is a relay,
/// not an authority. Behind the board token like every board route.
async fn board_proof(Path((store, attribute, object)): Path<(String, String, String)>) -> Response {
    if !is_enabled() {
        return disabled();
    }
    use crate::mirror::verify::Store;
    let store = match store.as_str() {
        "grid" => Store::Grid,
        "planet" => Store::Planet,
        "struct" => Store::Struct,
        other => return err_json(format!("unknown store '{other}' (grid, planet, struct)")),
    };
    match crate::mirror::verify::relay_bundle(store, &attribute, &object).await {
        Ok(b) => ok_json(serde_json::to_value(b).unwrap_or(Value::Null)),
        Err(e) => err_json(e),
    }
}

/// POST /board/invoke/{command} — the web twin of Tauri `invoke`. Body keys are
/// the SAME camelCase the board frontend already sends (we bypass Tauri's
/// key-conversion layer). Commands taking WebviewWindow natively route through
/// their `*_impl` bodies here (token = authority; audits live in the impls).
async fn board_invoke(
    State(st): State<WebState>,
    Path(command): Path<String>,
    Json(body): Json<Value>,
) -> Response {
    if !is_enabled() {
        return disabled();
    }
    if let Some(e) = web_refusal(&command) {
        return err_json(e);
    }
    use crate::mcp::tools::{board, board_pages, map, mass_action};
    use crate::mcp::{feed, order_book, order_revisions};
    let s = |k: &str| body.get(k).and_then(|v| v.as_str()).map(String::from);
    let num = |k: &str| body.get(k).and_then(|v| v.as_f64());
    let count = |k: &str| body.get(k).and_then(|v| v.as_u64()).map(|n| n as usize);
    let flag = |k: &str| body.get(k).and_then(|v| v.as_bool());
    let opt = |k: &str| body.get(k).cloned().filter(|v| !v.is_null());
    let strings = |k: &str| body.get(k).cloned().and_then(|v| serde_json::from_value::<Vec<String>>(v).ok());
    match command.as_str() {
        "get_guild_configs" => ok_json(json!(crate::guild_config::get_guild_configs())),
        "set_guild_config" => match serde_json::from_value::<crate::guild_config::GuildConfig>(body.get("config").cloned().unwrap_or(Value::Null)) {
            Ok(config) => from_result(crate::guild_config::set_guild_config(config)),
            Err(e) => err_json(e.to_string()),
        },
        "console_guild_connection" => {
            let before = serde_json::from_value::<Option<crate::guild_config::GuildConfig>>(body.get("before").cloned().unwrap_or(Value::Null));
            let after = serde_json::from_value::<Option<crate::guild_config::GuildConfig>>(body.get("after").cloned().unwrap_or(Value::Null));
            match (before, after) { (Ok(before), Ok(after)) => from_result(crate::guild_config::change_connection(before, after)), _ => err_json("Invalid connection document".into()) }
        },
        "refresh_guild_directory" => from_result(crate::guild_directory::refresh_guild_directory().await),
        "mcp_raid_view_watch" | "mcp_raid_view_unwatch" => match s("label") {
            Some(label) => from_result(crate::mcp::web_spectator::watch(&st.app, s("planetId"), s("fleetId"), label, command == "mcp_raid_view_watch")),
            None => err_json("label required".into()),
        },
        "desktop_guild_mark" => from_result(crate::mcp::command_windows::guild_mark(s("guildId")).await),
        "remote_image" => match s("url") { Some(url) => from_result(crate::remote_image::remote_image(url).await), None => err_json("url required".into()) },
        "desktop_account_context" => from_result(crate::mcp::command_windows::account_context()),
        "mcp_ui_response" => {
            match serde_json::from_value::<crate::mcp::ui_bridge::UiResponse>(
                body.get("response").cloned().unwrap_or(Value::Null),
            ) {
                Ok(r) => from_result(crate::mcp::ui_bridge::mcp_ui_response(r).await),
                Err(e) => err_json(format!("bad response payload: {e}")),
            }
        }
        "mcp_roster" => ok_json(
            board_pages::mcp_roster(
                st.app.clone(),
                body.get("refreshIfOlderMs").and_then(|v| v.as_f64()),
            )
            .await,
        ),
        "mcp_roster_refresh" => ok_json(board_pages::mcp_roster_refresh(st.app.clone())),
        "mcp_player_detail" => match s("player") {
            Some(p) => from_result(board_pages::mcp_player_detail(p).await),
            None => err_json("player required".into()),
        },
        "mcp_energy" => from_result(board_pages::mcp_energy().await),
        "mcp_work" => if body.get("proofTasksOnly").and_then(Value::as_bool) == Some(true) {
            ok_json(board_pages::proof_queue(&st.registry))
        } else { from_result(board_pages::mcp_work_impl(&st.registry).await) },
        "stop_hash_task" => match s("pid") {
            Some(pid) => from_result(crate::hasher::stop_proof(&st.registry, &pid, s("expectedRun").as_deref())),
            None => err_json("A proof task ID is required.".into()),
        },
        "terminal_interval_attempts" => match (body["start_ms"].as_f64(),body["end_ms"].as_f64(),flag("include_end"),flag("issues_only")) {
            (Some(start),Some(end),Some(inclusive),Some(issues)) => from_result(crate::mcp::telemetry::terminal_interval_attempts(start,end,inclusive,issues,s("before_id")).await),
            _ => err_json("Health interval required.".into()),
        },
        "system_signed_day" => from_result(crate::mcp::signed::system_signed_day().await),
        "system_signed_rows" => match s("lane") {
            Some(lane) => from_result(crate::mcp::signed::system_signed_rows(lane, body["from_ms"].as_f64(), body["to_ms"].as_f64(), s("before_id"), s("at_id"), s("like_id")).await),
            None => err_json("Name whose signatures to read.".into()),
        },
        "system_told" => from_result(crate::mcp::told::system_told(body["hours"].as_f64()).await),
        "terminal_attempt_followups" => from_result(crate::mcp::telemetry::terminal_attempt_followups(
            s("record_id").unwrap_or_default(), body["recorded_ms"].as_f64().unwrap_or_default(), s("after_id"),
        ).await),
        "terminal_tx_receipt" => match s("tx_hash") {
            Some(hash) => from_result(crate::mcp::terminal::terminal_tx_receipt(hash).await),
            None => err_json("Transaction hash required".into()),
        },
        "mcp_health" => from_result(board_pages::mcp_health().await),
        "mcp_status" => from_result(crate::mcp::status::mcp_status(st.app.clone()).await),
        "mcp_allocations" => from_result(board_pages::mcp_allocations().await),
        /* Explore → Player. Both are READS about somebody else, so they carry
         * no write authority and belong on the same side of the impl split as
         * every other read here. A page registered in the manifest but whose
         * commands are not routed renders an empty shell on the web copy —
         * which is exactly what "most of the data seems missing" was. */
        "mcp_player_profile" => from_result(
            board_pages::mcp_player_profile(s("player").unwrap_or_default()).await,
        ),
        "mcp_object_records" => match body.get("ids").cloned().and_then(|ids| serde_json::from_value::<Vec<String>>(ids).ok()) {
            Some(ids) => from_result(board_pages::mcp_object_records(ids).await),
            None => err_json("Exact object IDs required".into()),
        },
        "mcp_player_search" => from_result(
            board_pages::mcp_player_search(s("query").unwrap_or_default()).await,
        ),
        "mcp_send_lookup" => from_result(
            crate::mcp::recipient::mcp_send_lookup(s("query").unwrap_or_default()).await,
        ),
        "mcp_allocation_preview" => from_result(
            board_pages::mcp_allocation_preview(
                s("allocationId").unwrap_or_default(),
                body.get("powerMw").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_allocation_set_power" => from_result(
            board_pages::mcp_allocation_set_power_impl(
                st.app.clone(),
                s("allocationId").unwrap_or_default(),
                body.get("powerMw").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_allocation_connect" => from_result(
            board_pages::mcp_allocation_connect_impl(
                st.app.clone(),
                s("allocationId").unwrap_or_default(),
                s("destinationId").unwrap_or_default(),
            ).await,
        ),
        "mcp_allocation_create" => from_result(
            board_pages::mcp_allocation_create_impl(
                st.app.clone(),
                s("sourceObjectId").unwrap_or_default(),
                s("allocationType").unwrap_or_default(),
                body.get("powerMw").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        // ── Infusions (Industry → Production) ──
        "mcp_infusions" => from_result(crate::mcp::tools::infusions::mcp_infusions().await),
        "mcp_infusion_preview" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_preview(
                s("op").unwrap_or_default(),
                s("address").unwrap_or_default(),
                s("destinationId").unwrap_or_default(),
                s("targetId"),
                body.get("amountUalpha").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_infusion_infuse" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_infuse_impl(
                st.app.clone(),
                s("address").unwrap_or_default(),
                s("reactorId").unwrap_or_default(),
                body.get("amountUalpha").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_infusion_defuse" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_defuse_impl(
                st.app.clone(),
                s("address").unwrap_or_default(),
                s("reactorId").unwrap_or_default(),
                body.get("amountUalpha").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_infusion_migrate" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_migrate_impl(
                st.app.clone(),
                s("address").unwrap_or_default(),
                s("fromReactorId").unwrap_or_default(),
                s("toReactorId").unwrap_or_default(),
                body.get("amountUalpha").and_then(|v| v.as_f64()).unwrap_or(0.0),
            ).await,
        ),
        "mcp_infusion_cancel_defusion" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_cancel_defusion_impl(
                st.app.clone(),
                s("address").unwrap_or_default(),
                s("validator").unwrap_or_default(),
                body.get("amountUalpha").and_then(|v| v.as_f64()).unwrap_or(0.0),
                s("creationHeight").unwrap_or_default(),
            ).await,
        ),
        "mcp_infusion_restart" => from_result(
            crate::mcp::tools::infusions::mcp_infusion_restart_impl(
                st.app.clone(),
                s("reactorId").unwrap_or_default(),
            ).await,
        ),
        "mcp_inventory" => from_result(
            board_pages::mcp_inventory(s("player")).await,
        ),
        "mcp_inventory_history" => from_result(
            board_pages::mcp_inventory_history(
                s("player"),
                body.get("page").and_then(|v| v.as_u64()).map(|v| v as u32),
            )
            .await,
        ),
        "mcp_transfer_preview" => from_result(
            board_pages::mcp_transfer_preview(
                s("from"),
                s("to").unwrap_or_default(),
                s("denom").unwrap_or_default(),
                body.get("amount").and_then(|v| v.as_f64()).unwrap_or(0.0),
            )
            .await,
        ),
        // Deliberately routed to the *_impl body: the bearer token IS the
        // operator here, and the impl re-runs the preview gates server-side.
        "mcp_transfer_execute" => from_result(
            board_pages::mcp_transfer_execute_impl(
                st.app.clone(),
                s("from"),
                s("to").unwrap_or_default(),
                s("denom").unwrap_or_default(),
                body.get("amount").and_then(|v| v.as_f64()).unwrap_or(0.0),
            )
            .await,
        ),
        "mcp_war_bundle" => from_result(board_pages::mcp_war_bundle().await),
        // Raid View. `mcp_raids` guards itself and returns the same error an
        // unknown command returns, so an operator who has not opted in cannot
        // tell this arm exists.
        "mcp_raids" => from_result(crate::mcp::raid_view::mcp_raids().await),
        // Opening a native window is meaningless over the web path: the window
        // would appear on the HOST's screen, not the remote viewer's. Say so
        // rather than appear to work — but only once past the same gate, so a
        // disabled instance still reveals nothing.
        "mcp_raid_state" => from_result(
            crate::mcp::raid_view::mcp_raid_state(s("planetId"), s("fleetId")).await,
        ),
        // The combat log is a READ behind the same gate as the snapshot above.
        // Leaving it out meant the web copy could show a planet's board but not
        // what had happened on it — and the omission looked like an unknown
        // command rather than a decision.
        "mcp_rally_activity" => match (s("planetId"), num("fromMs"), num("toMs"), serde_json::from_value(body["page"].clone())) {
            (Some(planet), Some(from), Some(to), Ok(page)) => from_result(
                crate::mcp::raid_view::rally_activity::mcp_rally_activity(planet, from, to, page).await),
            _ => err_json("Planet, rally period and valid history page required.".into()),
        },
        // X3: one raid played back (a read, like the log above).
        "mcp_raid_replay" => match (s("planetId"), body.get("endBlock").and_then(|v| v.as_u64()), num("endMs")) {
            (Some(p), b, t) if b.is_some() || t.is_some() => from_result(crate::mcp::raid_view::replay::mcp_raid_replay(p, b, t).await),
            _ => err_json("planetId and endBlock or endMs required".into()),
        },
        "mcp_raid_log" => match s("planetId") {
            Some(p) => from_result(
                crate::mcp::raid_view::mcp_raid_log(
                    p,
                    body.get("limit").and_then(|v| v.as_u64()).map(|n| n as usize),
                )
                .await,
            ),
            None => err_json("planetId required".into()),
        },
        // R4: reads (app round 5) — mcp/r4_reads.rs. Reads only, as the raid state above.
        "mcp_raid_race" => match s("planetId") {
            Some(p) => from_result(crate::mcp::r4_reads::mcp_raid_race(p, s("raiderId")).await),
            None => err_json("planetId required".into()),
        },
        "mcp_guard_web" => from_result(crate::mcp::r4_reads::mcp_guard_web().await),
        "mcp_hits_us" => match (s("lead"), serde_json::from_value::<Vec<String>>(body["planets"].clone())) {
            (Some(lead), Ok(planets)) => from_result(crate::mcp::r4_reads::mcp_hits_us(lead, planets).await),
            _ => err_json("lead and planets required".into()),
        },
        // F9: build preview (a read).
        "mcp_build_preview" => match (s("player"), s("structType"), s("ambit")) {
            (Some(p), Some(t), Some(a)) => from_result(crate::mcp::r4_reads::mcp_build_preview(p, t, a, body.get("slot").and_then(|v| v.as_u64())).await),
            _ => err_json("player, structType and ambit required".into()),
        },
        "mcp_in_reach" => match (s("planetId"), s("structId")) {
            (Some(p), Some(sid)) => from_result(crate::mcp::r4_reads::mcp_in_reach(p, sid, s("weapon")).await),
            _ => err_json("planetId and structId required".into()),
        },
        "mcp_behaviour_from_layout" => from_result(
            crate::mcp::r4_reads::mcp_behaviour_from_layout(
                serde_json::from_value(body["units"].clone()).ok(),
                s("battle"),
                s("base"),
                s("id").unwrap_or_default(),
                s("label").unwrap_or_default(),
            )
            .await,
        ),
        // AS (app round 8): the siege plan for a shut planet — mcp/siege_plan.rs. A read, as the raid state above.
        "mcp_siege_plan" => match s("planetId") {
            Some(p) => from_result(crate::mcp::siege_plan::mcp_siege_plan(p, s("lead")).await),
            None => err_json("planetId required".into()),
        },
        // Console v2, War: both fleets of raids not yet sent, and a look for targets that sends nobody. Reads.
        "mcp_raid_sides" => match serde_json::from_value::<Vec<String>>(body["planets"].clone()) {
            Ok(planets) => from_result(crate::mcp::raid_sides::mcp_raid_sides(planets, serde_json::from_value(body["raiders"].clone()).ok())),
            _ => err_json("planets required".into()),
        },
        "mcp_war_look" => from_result(crate::mcp::raid_sides::mcp_war_look().await),
        // G1 + G2 (app round 5): the guild power ask (posts into the guild room as the primary, as rallies do)
        // and the entry-station join record (a read).
        "mcp_power_ask_preview" => from_result(crate::matrix::power_ask::mcp_power_ask_preview().await),
        "mcp_power_ask_send" => match body.get("needMw").and_then(|v| v.as_f64()) {
            Some(n) => from_result(crate::matrix::power_ask::mcp_power_ask_send(n).await),
            None => err_json("needMw required".into()),
        },
        "mcp_power_ask_state" => from_result(crate::matrix::power_ask::mcp_power_ask_state().await),
        "mcp_power_ask_done" => match s("eventId") {
            Some(e) => from_result(crate::matrix::power_ask::mcp_power_ask_done(e).await),
            None => err_json("eventId required".into()),
        },
        "mcp_entry_stayed" => from_result(crate::mcp::join_record::mcp_entry_stayed(s("guildId")).await),
        // R2: reads (app round 5) — mcp/r2_reads.rs. Reads only.
        "mcp_token_holders" => match s("guildId") {
            Some(g) => from_result(crate::mcp::r2_reads::mcp_token_holders(g).await),
            None => err_json("guildId required".into()),
        },
        "mcp_alpha_days" => from_result(
            crate::mcp::r2_reads::mcp_alpha_days(s("player"), body.get("days").and_then(|v| v.as_u64()).map(|n| n as u32)).await,
        ),
        "mcp_proof_worth" => {
            use tauri::Manager;
            from_result(crate::mcp::r2_reads::mcp_proof_worth(st.app.state::<Arc<TaskRegistry>>(), serde_json::from_value(body["extra"].clone()).ok()).await)
        }
        "mcp_guild_raiders" => match s("guild") {
            Some(g) => from_result(crate::mcp::r2_reads::mcp_guild_raiders(g).await),
            None => err_json("guild required".into()),
        },
        // Opening a native window is meaningless over the web path: the window
        // would appear on the HOST's screen, not the remote viewer's.
        // X3: the web copy opens the map page in a tab itself (objects.js replayRaid, `?raid=`); a native window is not its to open.
        "mcp_raid_view_open_raid" => err_json(
            "Spectator windows are native — they open on the machine running Structs, \
             not in this browser. Open the raid there to watch it."
                .into(),
        ),
        "mcp_raid_view_open" => err_json(
            "Spectator windows are native — they open on the machine running Structs, \
             not in this browser. Open the raid there to watch it."
                .into(),
        ),
        // Game stats over the web: the pull works, but the sweeps that fill
        // the cache run while a reader is counted (`game_stats::watched`:
        // a web viewer counts).
        "mcp_game_stats_snapshot" => ok_json(crate::mcp::game_stats::snapshot()),
        "mcp_config_bundle" => from_result(board_pages::mcp_config_bundle().await),
        "mcp_tray_catalogue" => from_result(crate::mcp::tray::mcp_tray_catalogue()),
        "mcp_config_set" => match (s("domain"), body.get("payload").cloned()) {
            (Some(d), Some(p)) => {
                from_result(board_pages::mcp_config_set_impl(st.app.clone(), d, p).await)
            }
            _ => err_json("domain + payload required".into()),
        },
        "mcp_callsign_get" => ok_json(board_pages::mcp_callsign_get().await),
        "mcp_profiles_get" => ok_json(board_pages::mcp_profiles_get().await),
        "mcp_callsign_set" => match body.get("config").cloned() {
            Some(c) => from_result(board_pages::mcp_callsign_set_impl(c).await),
            None => err_json("config required".into()),
        },
        "mcp_role_pfp_get" => ok_json(board_pages::mcp_role_pfp_get().await),
        "mcp_role_pfp_set" => match (s("role"), body.get("config").cloned()) {
            (Some(r), Some(c)) => {
                from_result(board_pages::mcp_role_pfp_set_impl(st.app.clone(), r, c).await)
            }
            _ => err_json("role + config required".into()),
        },
        "mcp_tx_snapshot" => ok_json(board_pages::mcp_tx_snapshot(st.app.clone(), flag("historyOnly"), count("limit"), s("playerId"), s("orderId"), flag("issuesOnly")).await),
        "mcp_tx_mutate" => match (s("op"), s("id")) {
            (Some(op), Some(id)) => from_result(
                board_pages::mcp_tx_mutate_impl(
                    st.app.clone(),
                    op,
                    id,
                    body.get("newIndex").and_then(|v| v.as_i64()),
                )
                .await,
            ),
            _ => err_json("op + id required".into()),
        },
        /* ── Comms ────────────────────────────────────────────────────────
         *
         * The web board had NO matrix arm at all, so every Comms card over
         * the browser answered `unknown command 'matrix_status'` and the whole
         * surface was dead there. It was survivable while Comms was an iframe
         * that the web board never framed; it is not now that Comms IS the
         * Terminal's cards.
         *
         * READS and the ordinary conversational writes. Deliberately absent:
         * `matrix_connect` / `matrix_disconnect` (signing in is an interactive
         * OIDC hop that belongs in the app), `matrix_open_transfer`,
         * `matrix_share` and `matrix_open_as` (they open native windows nobody
         * is looking at), and every `matrix_work_*` (an offer is a commitment). */
        "matrix_status" => from_result(crate::matrix::matrix_status(st.app.clone(), s("asPlayer").or_else(|| s("as_player"))).await),
        "matrix_state" => from_result(crate::matrix::matrix_state()),
        "matrix_rooms" => match s("guildId").or_else(|| s("guild_id")) {
            Some(g) => from_result(crate::matrix::matrix_rooms(g).await),
            None => err_json("guildId required".into()),
        },
        "matrix_connect" | "matrix_disconnect" => match s("guildId") {
            Some(guild) => from_result(if command == "matrix_connect" {
                crate::matrix::matrix_connect(st.app.clone(), guild).await
            } else {
                crate::matrix::matrix_disconnect(st.app.clone(), guild).await
            }),
            None => err_json("guildId required".into()),
        },
        "matrix_servers" => from_result(crate::matrix::matrix_servers().await),
        "matrix_browse" => match s("guildId").or_else(|| s("guild_id")) {
            Some(g) => from_result(
                crate::matrix::matrix_browse(g, s("query"), s("server"), s("since")).await,
            ),
            None => err_json("guildId required".into()),
        },
        "matrix_people" => match s("guildId").or_else(|| s("guild_id")) {
            Some(g) => from_result(crate::matrix::matrix_people(g, s("query")).await),
            None => err_json("guildId required".into()),
        },
        "matrix_banned_members" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_banned_members(g, r).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_members" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_members(g, r).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_room_roles" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_room_roles(g, r).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_room_role_set" => match (s("guildId"), s("roomId"), s("userId"), s("expectedActor"), body.get("expectedLevels")) {
            (Some(g), Some(r), Some(u), Some(a), Some(levels)) if body.get("level").is_some_and(|v| v.is_null() || v.as_i64().is_some()) => from_result(crate::matrix::matrix_room_role_set(g, r, u, body.get("level").and_then(Value::as_i64), levels.clone(), a).await),
            _ => err_json("Room role review is required".into()),
        },
        "matrix_membership" => match (s("guildId"), s("roomId"), s("userId"), s("action")) {
            (Some(g), Some(r), Some(u), Some(a)) => from_result(crate::matrix::matrix_membership(g, r, u, a, s("reason"), s("expectedActor"), body.get("manualTarget").and_then(Value::as_bool)).await),
            _ => err_json("guildId + roomId + userId + action required".into()),
        },
        "matrix_timeline" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_timeline(
                    g,
                    r,
                    body.get("limit").and_then(|v| v.as_u64()).map(|v| v as u32),
                )
                .await,
            ),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_backfill" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_backfill(
                    g,
                    r,
                    body.get("limit").and_then(|v| v.as_u64()).map(|v| v as u32),
                    s("expectedActor"), s("beforeEvent"), s("cursor"),
                )
                .await,
            ),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_search" => match (s("guildId"), s("query")) {
            (Some(g), Some(q)) => from_result(crate::matrix::matrix_search(g, q, s("roomId"), s("nextBatch"), s("expectedActor")).await),
            _ => err_json("guildId + query required".into()),
        },
        "matrix_room_threads" => match (s("guildId"), s("roomId"), s("expectedActor")) {
            (Some(g), Some(r), Some(actor)) => from_result(crate::matrix::matrix_room_threads(g, r, body.get("participated").and_then(Value::as_bool).unwrap_or(false), s("from"), actor).await),
            _ => err_json("guildId, roomId and expectedActor required".into()),
        },
        "matrix_thread_page" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(g), Some(r), Some(e)) => from_result(crate::matrix::matrix_thread_page(g, r, e, s("from"), s("expectedActor")).await),
            _ => err_json("guildId + roomId + eventId required".into()),
        },
        "matrix_message_context" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(g), Some(r), Some(e)) => from_result(crate::matrix::matrix_message_context(g, r, e, s("direction"), s("cursor"), s("expectedActor")).await),
            _ => err_json("guildId + roomId + eventId required".into()),
        },
        "matrix_unread" => from_result(crate::matrix::matrix_unread()),
        "matrix_refs" => from_result(
            crate::matrix::matrix_refs(
                body.get("ids")
                    .and_then(|v| v.as_array())
                    .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                    .unwrap_or_default(),
            )
            .await,
        ),
        // The token IS the operator, the same way it is for a transfer.
        /* `reply_to` is a STRUCT and `mentions` is what makes being named
         * exact — both are deserialised from the body rather than guessed at,
         * which is the mistake that broke every reply in the cards. */
        "matrix_sim_thread" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(guild), Some(room), Some(event)) => from_result(crate::matrix::matrix_sim_thread(guild, room, event).await),
            _ => err_json("guildId, roomId and eventId required".into()),
        },
        "matrix_thread_reply" => match (s("guildId"), s("roomId"), s("eventId"), s("body"),
            body.get("replyTo").and_then(|v| serde_json::from_value(v.clone()).ok())) {
            (Some(guild), Some(room), Some(root), Some(text), Some(reply)) => from_result(
                crate::matrix::matrix_thread_reply(guild, room, root, text,
                    body.get("mentions").and_then(|v| v.as_array()).cloned(), reply, s("msgtype"), s("expectedActor"), body.get("roomMentionsOnly").and_then(Value::as_bool)).await),
            _ => err_json("guildId, roomId, thread eventId, body and replyTo required".into()),
        },
        "matrix_sim_reply" => match (s("guildId"), s("roomId"), s("eventId"), s("body")) {
            (Some(guild), Some(room), Some(event), Some(text)) => from_result(crate::matrix::matrix_sim_reply(guild, room, event, text, body.get("mentions").and_then(|v| v.as_array()).cloned(), s("expectedActor"), body.get("roomMentionsOnly").and_then(Value::as_bool)).await),
            _ => err_json("guildId, roomId, eventId and body required".into()),
        },
        "matrix_work_status" => match (s("objectId"), s("task"), body.get("blockStart").and_then(Value::as_u64)) {
            (Some(object), Some(task), Some(block)) => from_result(crate::matrix::matrix_work_status(object, task, block).await),
            _ => err_json("objectId, task and blockStart required".into()),
        },
        "matrix_work_accept" => match (s("guildId"), s("roomId"), s("offerEvent"), s("objectId"), s("task"), body.get("blockStart").and_then(Value::as_u64)) {
            (Some(guild), Some(room), Some(event), Some(object), Some(task), Some(block)) => from_result(
                feed::as_window(WEB_LABEL, crate::matrix::matrix_work_accept(st.app.clone(), guild, room, event, object, task, block, s("targetId"))).await,
            ),
            _ => err_json("guildId, roomId, offerEvent, objectId, task and blockStart required".into()),
        },
        "matrix_send" => match (s("guildId"), s("roomId"), s("body")) {
            (Some(g), Some(r), Some(b)) => from_result(
                crate::matrix::matrix_send(
                    g,
                    r,
                    b,
                    s("msgtype"),
                    body.get("mentions").and_then(|v| v.as_array()).cloned(),
                    body.get("replyTo")
                        .cloned()
                        .and_then(|v| serde_json::from_value(v).ok()),
                    s("expectedActor"),
                    body.get("roomMentionsOnly").and_then(Value::as_bool),
                )
                .await,
            ),
            _ => err_json("guildId + roomId + body required".into()),
        },
        "matrix_dm" => match (s("guildId"), s("playerId")) {
            (Some(g), Some(p)) => from_result(crate::matrix::matrix_dm(st.app.clone(), g, p, s("expectedActor")).await),
            _ => err_json("guildId + playerId required".into()),
        },
        "matrix_join" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_join(st.app.clone(), g, r, s("via"), s("expectedActor")).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_leave" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_leave(st.app.clone(), g, r, s("expectedActor")).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_mark_read" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(g), Some(r), Some(e)) => from_result(crate::matrix::matrix_mark_read(g, r, e, s("expectedActor")).await),
            _ => err_json("guildId + roomId + eventId required".into()),
        },
        "matrix_typing" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_typing(
                    g, r, body.get("typing").and_then(|v| v.as_bool()).unwrap_or(false), s("expectedActor"),
                )
                .await,
            ),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_room_pin_move" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_room_pin_move(
                    st.app.clone(), g, r,
                    body.get("up").and_then(|v| v.as_bool()).unwrap_or(true),
                )
                .await,
            ),
            _ => err_json("guildId and roomId required".into()),
        },
        "matrix_room_pin" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_room_pin(
                    st.app.clone(), g, r,
                    body.get("pinned").and_then(|v| v.as_bool()).unwrap_or(true),
                )
                .await,
            ),
            _ => err_json("guildId and roomId required".into()),
        },
        "matrix_mute" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(
                crate::matrix::matrix_mute(
                    st.app.clone(), g, r,
                    body.get("muted").and_then(|v| v.as_bool()).unwrap_or(false),
                )
                .await,
            ),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_react" => match (s("guildId"), s("roomId"), s("eventId"), s("key")) {
            (Some(g), Some(r), Some(e), Some(k)) => from_result(
                crate::matrix::matrix_react(
                    g, r, e, k, body.get("on").and_then(|v| v.as_bool()).unwrap_or(true), s("expectedActor"),
                )
                .await,
            ),
            _ => err_json("guildId + roomId + eventId + key required".into()),
        },
        "matrix_redact" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(g), Some(r), Some(e)) => from_result(crate::matrix::matrix_redact(g, r, e, s("reason"), s("expectedActor")).await),
            _ => err_json("guildId + roomId + eventId required".into()),
        },
        "matrix_object_room" => from_result(
            crate::matrix::matrix_object_room(s("guildId"), s("objectId").unwrap_or_default(), s("expectedActor")).await,
        ),
        /* The Terminal cards grew edit / pin / media / object-room reads after
         * the arm above was written; a card that works in the app and answers
         * `unknown command` over the web is the same dead surface as before. */
        "matrix_edit" => match (s("guildId"), s("roomId"), s("eventId"), s("body")) {
            (Some(g), Some(r), Some(e), Some(b)) => from_result(
                crate::matrix::matrix_edit(g, r, e, b, s("msgtype"), s("expectedActor")).await,
            ),
            _ => err_json("guildId + roomId + eventId + body required".into()),
        },
        "matrix_pinned" => match (s("guildId"), s("roomId")) {
            (Some(g), Some(r)) => from_result(crate::matrix::matrix_pinned(g, r).await),
            _ => err_json("guildId + roomId required".into()),
        },
        "matrix_pin" => match (s("guildId"), s("roomId"), s("eventId")) {
            (Some(g), Some(r), Some(e)) => from_result(
                crate::matrix::matrix_pin(
                    g, r, e, body.get("pin").and_then(|v| v.as_bool()).unwrap_or(true), s("expectedActor"),
                )
                .await,
            ),
            _ => err_json("guildId + roomId + eventId required".into()),
        },
        "matrix_media" => match (s("guildId"), s("mxc")) {
            (Some(g), Some(m)) => from_result(
                crate::matrix::matrix_media(
                    g, m, body.get("size").and_then(|v| v.as_u64()).map(|v| v as u32),
                )
                .await,
            ),
            _ => err_json("guildId + mxc required".into()),
        },
        "matrix_object_chatter" => match s("objectId") {
            Some(o) => from_result(
                crate::matrix::matrix_object_chatter(
                    s("guildId"), o, body.get("limit").and_then(|v| v.as_u64()).map(|v| v as u32),
                )
                .await,
            ),
            None => err_json("objectId required".into()),
        },
        /* The Terminal's ⌘K words point at the Comms WINDOW now. Over the
         * web there is no window to raise, but the pending room and draft are
         * still set, so a Comms tab open beside the board shows the room. */
        "matrix_open" => from_result(
            crate::matrix::matrix_open(st.app.clone(), s("subject"), s("draft"), s("route")).await,
        ),
        "matrix_group" => match s("guildId") {
            Some(g) => from_result(
                crate::matrix::matrix_group(
                    st.app.clone(),
                    g,
                    body.get("playerIds")
                        .and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                        .unwrap_or_default(),
                    s("name"),
                )
                .await,
            ),
            None => err_json("guildId required".into()),
        },
        // Who a player id pays out to (the chain's payable address, a lookup).
        // Who is online, for the presence dots on every player row.
        "matrix_presence" => from_result(crate::matrix::matrix_presence(s("guildId").or_else(|| s("guild_id")))),
        "matrix_resolve_payable" => match s("playerId").or_else(|| s("player_id")) {
            Some(p) => from_result(crate::matrix::matrix_resolve_payable(p).await),
            None => err_json("playerId required".into()),
        },
        "matrix_object_room_create" => match s("objectId") {
            Some(o) => match serde_json::from_value(body.get("review").cloned().unwrap_or(Value::Null)) {
                Ok(review) => from_result(crate::matrix::matrix_object_room_create(st.app.clone(), s("guildId"), o, review).await),
                Err(_) => err_json("Invalid object conversation review".into()),
            },
            None => err_json("objectId required".into()),
        },

        "mcp_grass_recent" => ok_json(crate::mcp::event_buffer::mcp_grass_recent(
            body.get("limit").and_then(|v| v.as_u64()).map(|v| v as usize),
            s("category"),
        )),
        "mcp_grass_pulse" => from_result(
            crate::mcp::event_buffer::mcp_grass_pulse(
                body.get("hours").and_then(|v| v.as_u64()).map(|v| v as usize),
            )
            .await,
        ),
        "mcp_grass_history" => from_result(
            crate::mcp::event_buffer::mcp_grass_history(
                body.get("since_ms").and_then(|v| v.as_f64()).unwrap_or(0.0),
                body.get("until_ms").and_then(|v| v.as_f64()),
                body.get("categories").and_then(|v| {
                    v.as_array().map(|a| {
                        a.iter().filter_map(|x| x.as_str().map(String::from)).collect()
                    })
                }),
                body.get("limit").and_then(|v| v.as_u64()).map(|v| v as usize),
            )
            .await,
        ),
        "mcp_latest_sweep" => from_result(mass_action::latest_sweep(s("operator").as_deref().unwrap_or_default())),
        "mcp_mass_action" => {
            match serde_json::from_value::<mass_action::MassActionRequest>(
                body.get("request").cloned().unwrap_or(Value::Null),
            ) {
                Ok(req) => from_result(mass_action::mcp_mass_action_impl(st.app.clone(), req).await),
                Err(e) => err_json(format!("bad mass-action request: {e}")),
            }
        }
        "mcp_vplayer_list" => ok_json(board::mcp_vplayer_list()),
        // The map's action bars over the web: the token is the operator, and
        // the act path signs only for players this install holds keys for.
        "mcp_struct_act" => match (s("player"), s("action")) {
            (Some(p), Some(a)) => from_result(
                crate::mcp::tools::players::struct_act_impl(&st.app, &st.registry, p, a, body.get("args").cloned().unwrap_or(Value::Null), body.get("exactPlayer").and_then(Value::as_bool).unwrap_or(false)).await,
            ),
            _ => err_json("player + action required".into()),
        },
        // Charts: the catalogue, many series on one grid, and the saved charts.
        "terminal_chart_catalog" => ok_json(crate::mcp::charts::terminal_chart_catalog()),
        "terminal_chart_series" => match serde_json::from_value::<Vec<crate::mcp::charts::SeriesReq>>(body.get("series").cloned().unwrap_or(Value::Null)) {
            Ok(list) => from_result(
                crate::mcp::charts::terminal_chart_series(
                    list,
                    body.get("windowS").or_else(|| body.get("window_s")).and_then(|v| v.as_u64()).unwrap_or(86400),
                    body.get("points").and_then(|v| v.as_u64()).map(|v| v as u32),
                )
                .await,
            ),
            Err(e) => err_json(format!("bad series list: {e}")),
        },
        "terminal_charts" => ok_json(crate::mcp::charts::terminal_charts()),
        "terminal_chart_save" => match s("name") {
            Some(n) => from_result(crate::mcp::charts::terminal_chart_save(n, body.get("params").cloned().unwrap_or(Value::Null), s("word"))),
            None => err_json("name required".into()),
        },
        "terminal_chart_delete" => match s("name") {
            Some(n) => from_result(crate::mcp::charts::terminal_chart_delete(n)),
            None => err_json("name required".into()),
        },
        "terminal_market" => from_result(crate::mcp::terminal::terminal_market().await),
        // The Replication card: a read, and the press (the bearer token is
        // the operator authority here, as it is for mcp_config_set).
        "terminal_replication" => from_result(crate::mcp::auto_replicate::terminal_replication(st.app.clone(), s("requestId")).await),
        "mcp_queue_replication" => match serde_json::from_value(body["request"].clone()) {
            Ok(request) => from_result(crate::mcp::auto_replicate::queue_replication(&st.app, request)),
            Err(_) => err_json("A reviewed birth request is required".into()),
        },
        "mcp_replicate" => from_result(
            crate::mcp::auto_replicate::mcp_replicate(
                st.app.clone(),
                body.get("n").and_then(|v| v.as_u64()).map(|n| n as u32),
            )
            .await,
        ),
        // The Onboarding card: one read over every guild's telemetry.
        "terminal_onboarding" => from_result(
            crate::mcp::onboarding::terminal_onboarding(
                s("version"),
                body.get("idleHours").and_then(|v| v.as_u64()).map(|n| n as u32),
                body.get("activeDays").and_then(|v| v.as_u64()).map(|n| n as u32),
                body.get("filters").cloned().and_then(|v| serde_json::from_value(v).ok()),
                body.get("fresh").and_then(|v| v.as_bool()),
            )
            .await,
        ),
        // The Metrics room: everyone, and one person's last events.
        "metrics_people" => from_result(
            crate::mcp::onboarding::metrics::metrics_people(body.get("tests").and_then(|v| v.as_bool()), body.get("fresh").and_then(|v| v.as_bool())).await,
        ),
        "metrics_person" => from_result(crate::mcp::onboarding::metrics::metrics_person(s("id").unwrap_or_default()).await),
        // The Energy card: a read, the share write, the keep-powered switch.
        "terminal_energy" => from_result(
            crate::mcp::energy_card::terminal_energy(body.get("fresh").and_then(|v| v.as_bool())).await,
        ),
        "terminal_contribution_sources" => from_result(
            crate::mcp::contribution::terminal_contribution_sources(s("operator").unwrap_or_default())
        ),
        "terminal_contribution_source" => from_result(
            crate::mcp::contribution::terminal_contribution_source(
                s("operator").unwrap_or_default(), s("player").unwrap_or_default(), s("destination"),
            ).await
        ),
        // Energy ▸ Allocations and Stations (mcp/power_grid.rs).
        "mcp_grid" => from_result(crate::mcp::power_grid::read().await),
        "mcp_power_overview" => from_result(crate::mcp::power_outlook::overview().await),
        "mcp_power_outlook" => from_result(crate::mcp::power_outlook::outlook(s("subject").as_deref()).await),
        "mcp_power_losses" => from_result(crate::mcp::power_outlook::losses(s("subject").as_deref(), s("loss").as_deref(), s("allocation").as_deref().zip(body.get("powerMw").and_then(Value::as_f64))).await),
        "mcp_power_rented" => from_result(crate::mcp::power_outlook::market_rented().await),
        "mcp_grid_stations" => from_result(crate::mcp::power_grid::stations().await),
        "mcp_grid_station" => match s("station") {
            Some(id) => from_result(crate::mcp::power_grid::mcp_grid_station(id, s("view"), s("find"), body.get("page").and_then(Value::as_u64).map(|p| p as usize)).await),
            None => err_json("station required".into()),
        },
        "mcp_grid_preview" => match s("act") {
            Some(act) => from_result(crate::mcp::power_grid::preview(&act, body.get("args").unwrap_or(&Value::Null)).await),
            None => err_json("act required".into()),
        },
        "mcp_depots" => from_result(crate::mcp::depots::list().await),
        "mcp_depot" => match s("depot") {
            Some(id) => from_result(crate::mcp::depots::one(&id, s("player")).await),
            None => err_json("depot required".into()),
        },
        "mcp_depot_preview" => match s("op") {
            Some(op) => from_result(crate::mcp::depots::preview(&op, body.get("args").unwrap_or(&Value::Null)).await),
            None => err_json("op required".into()),
        },
        "mcp_depot_act" => match (s("op"), s("reviewed")) {
            (Some(op), Some(key)) => from_result(crate::mcp::depots::execute(&st.app, &op, body.get("args").unwrap_or(&Value::Null), &key).await),
            _ => err_json("a reviewed act is required".into()),
        },
        "mcp_access" => from_result(crate::mcp::access::guild(s("guild")).await),
        "mcp_access_station" => match s("station") {
            Some(id) => from_result(crate::mcp::access::station(&id, s("guild")).await),
            None => err_json("which substation?".into()),
        },
        "mcp_access_player" => match (s("guild"), s("player")) {
            (Some(g), Some(p)) => from_result(crate::mcp::access::player(&g, &p).await),
            _ => err_json("a guild and a player are required".into()),
        },
        "mcp_access_preview" => from_result(crate::mcp::access::preview(body.get("changes").unwrap_or(&Value::Null)).await),
        "mcp_access_set" => match s("reviewed") {
            Some(key) => from_result(crate::mcp::access::execute(&st.app, body.get("changes").unwrap_or(&Value::Null), &key).await),
            None => err_json("a reviewed change is required".into()),
        },
        "mcp_grid_act" => match (s("act"), s("reviewed")) {
            (Some(act), Some(key)) => from_result(crate::mcp::power_grid::execute(&st.app, &act, body.get("args").unwrap_or(&Value::Null), &key).await),
            _ => err_json("a reviewed act is required".into()),
        },
        // R: signers (app round 5): the token is the operator, as for the grid acts.
        "mcp_chain_act_preview" => match s("act") {
            Some(act) => from_result(crate::mcp::chain_acts::preview(&act, body.get("args").unwrap_or(&Value::Null)).await),
            None => err_json("act required".into()),
        },
        "mcp_chain_act_sign" => match (s("act"), s("reviewed")) {
            (Some(act), Some(key)) => from_result(crate::mcp::chain_acts::execute(&st.app, &act, body.get("args").unwrap_or(&Value::Null), &key).await),
            _ => err_json("a reviewed act is required".into()),
        },
        "mcp_devices" => from_result(crate::mcp::chain_acts::devices(s("player")).await),
        "mcp_device_code_create" => from_result(crate::mcp::chain_acts::code_create().await),
        "mcp_device_pending" => match (s("code"), s("activationId")) {
            (Some(c), Some(a)) => from_result(crate::mcp::chain_acts::pending(&c, &a).await),
            _ => err_json("code + activationId required".into()),
        },
        "mcp_device_code_deny" => match (s("code"), s("activationId")) {
            (Some(c), Some(a)) => from_result(crate::mcp::chain_acts::code_deny(&c, &a).await),
            _ => err_json("code + activationId required".into()),
        },
        "terminal_contribute_power" => match serde_json::from_value(body["plan"].clone()) {
            Ok(plan) => from_result(crate::mcp::contribution::contribute(&st.app, plan).await),
            Err(e) => from_result::<Value>(Err(e.to_string())),
        },
        "mcp_energy_share" => from_result(
            crate::mcp::energy_card::mcp_energy_share_impl(
                st.app.clone(),
                body.get("powerMw").and_then(|v| v.as_f64()).unwrap_or(-1.0),
                s("destinationId"),
            )
            .await,
        ),
        "mcp_energy_rent" => from_result(
            crate::mcp::energy_card::mcp_energy_rent_for(
                st.app.clone(),
                s("providerId").unwrap_or_default(),
                body.get("capacity").and_then(|v| v.as_u64()).unwrap_or(0),
                body.get("duration").and_then(|v| v.as_u64()).unwrap_or(0),
                s("substationId"),
                s("ownerId"),
            )
            .await,
        ),
        "mcp_energy_keep" => {
            let mut cfg = crate::mcp::energy_card::config();
            cfg.enabled = body.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
            ok_json(crate::mcp::energy_card::set_keep(cfg))
        }
        "terminal_ore_radar" => ok_json(crate::mcp::terminal::terminal_ore_radar(
            body.get("limit").and_then(|v| v.as_u64()).map(|n| n as usize),
        )),
        "terminal_rental_history" => match s("player") {
            Some(p) => from_result(crate::mcp::terminal::terminal_rental_history(p).await),
            None => err_json("player required".into()),
        },
        "terminal_agreements" => match s("player") {
            Some(p) => from_result(crate::mcp::terminal::terminal_agreements(p, body["refresh"].as_bool()).await),
            None => err_json("player required".into()),
        },
        "terminal_guild_banks" => from_result(crate::mcp::terminal::terminal_guild_banks().await),
        "terminal_guild_bank_history" => match s("guildId") {
            Some(g) => from_result(crate::mcp::terminal::terminal_guild_bank_history(g).await),
            None => err_json("guildId required".into()),
        },
        // Sector Blitz: reads only (mcp/influence.rs).
        "terminal_influence" => match s("path") {
            Some(p) => from_result(crate::mcp::influence::terminal_influence(p, body.get("query").cloned()).await),
            None => err_json("path required".into()),
        },
        "terminal_influence_hunt" => match body.get("contest").and_then(|v| v.as_u64()) {
            Some(c) => from_result(crate::mcp::influence::terminal_influence_hunt(
                c,
                body.get("sector").and_then(|v| v.as_u64()).map(|n| n as u16),
                body.get("rival").and_then(|v| v.as_bool()),
                body.get("undefeated").and_then(|v| v.as_bool()),
                body.get("page").and_then(|v| v.as_u64()).map(|n| n as u32),
            ).await),
            None => err_json("contest required".into()),
        },
        "terminal_influence_territory" => match (body.get("contest").and_then(|v| v.as_u64()), body.get("sector").and_then(|v| v.as_u64())) {
            (Some(c), Some(sec)) => from_result(crate::mcp::influence::terminal_influence_territory(c, sec as u16).await),
            _ => err_json("contest + sector required".into()),
        },
        "terminal_influence_tape" => match body.get("contest").and_then(|v| v.as_u64()) {
            Some(c) => ok_json(crate::mcp::influence_stream::terminal_influence_tape(
                c,
                body.get("since").and_then(|v| v.as_u64()),
                body.get("limit").and_then(|v| v.as_u64()).map(|n| n as u32),
            )),
            None => err_json("contest required".into()),
        },
        "terminal_influence_me" => match body.get("contest").and_then(|v| v.as_u64()) {
            Some(c) => from_result(crate::mcp::influence::terminal_influence_me(c).await),
            None => err_json("contest required".into()),
        },
        "terminal_influence_planet" => match (body.get("contest").and_then(|v| v.as_u64()), s("planet")) {
            (Some(c), Some(p)) => from_result(crate::mcp::influence::terminal_influence_planet(c, p).await),
            _ => err_json("contest + planet required".into()),
        },
        "terminal_tearsheet" => match s("id") {
            Some(i) => from_result(crate::mcp::terminal::terminal_tearsheet(i).await),
            None => err_json("id required".into()),
        },
        // Money moves: the token is the operator, and the impl signs as
        // `signer_for` names exactly as the native door does.
        "terminal_guild_bank_mint" => match (
            body.get("amountAlpha").and_then(|v| v.as_u64()),
            body.get("amountToken").and_then(|v| v.as_u64()),
        ) {
            (Some(a), Some(t)) => from_result(crate::mcp::terminal::terminal_guild_bank_mint(st.app.clone(), a, t, s("guildId")).await),
            _ => err_json("amountAlpha + amountToken required".into()),
        },
        "terminal_guild_bank_redeem" => match (
            s("denom"),
            body.get("amount").and_then(|v| v.as_u64()),
            body.get("minAmountAlpha").and_then(|v| v.as_u64()),
        ) {
            (Some(d), Some(a), Some(m)) => from_result(crate::mcp::terminal::terminal_guild_bank_redeem(st.app.clone(), d, a, m, s("player")).await),
            _ => err_json("denom + amount + minAmountAlpha required".into()),
        },
        "terminal_achievements" => match s("player") {
            Some(player) => from_result(crate::mcp::achievements::terminal_achievements(player).await),
            None => err_json("player required".into()),
        },
        "terminal_fleet_where" => match s("player") {
            Some(player) => from_result(crate::mcp::terminal::terminal_fleet_where_impl(player)),
            None => err_json("player required".into()),
        },
        "console_replicant_signup" => match serde_json::from_value(body["request"].clone()) {
            Ok(request) => from_result(crate::mcp::tools::players::signup::signup_impl(&st.app, request).await),
            Err(e) => err_json(format!("Invalid signup request: {e}")),
        },
        "terminal_player_explore" => match s("player") {
            Some(player) => from_result(crate::mcp::terminal::terminal_player_explore_impl(&st.app, player).await),
            None => err_json("player required".into()),
        },
        "terminal_fleet_move" => match (s("player"), s("destination")) {
            (Some(player), Some(destination)) => from_result(crate::mcp::terminal::terminal_fleet_move_impl(&st.app, &st.registry, player, destination).await),
            _ => err_json("player + destination required".into()),
        },
        "terminal_rank_quote" => match body.get("targetRank").and_then(|v| v.as_u64()) {
            Some(t) => from_result(crate::mcp::terminal::terminal_rank_quote(s("guildId"), t).await),
            None => err_json("targetRank required".into()),
        },
        "terminal_rank_purchase" => match (body.get("targetRank").and_then(|v| v.as_u64()), s("maxPrice")) {
            (Some(t), Some(m)) => from_result(crate::mcp::terminal::terminal_rank_purchase_impl(st.app.clone(), s("guildId"), t, m).await),
            _ => err_json("targetRank + maxPrice required".into()),
        },
        "terminal_found_guild_preview" => match (s("reactorId"), s("endpoint"), s("entrySubstationId")) {
            (Some(r), Some(e), Some(sub)) => from_result(crate::mcp::terminal::terminal_found_guild_preview(r, e, sub).await),
            _ => err_json("reactorId + endpoint + entrySubstationId required".into()),
        },
        "terminal_found_guild" => match (s("reactorId"), s("endpoint"), s("entrySubstationId")) {
            (Some(r), Some(e), Some(sub)) => from_result(crate::mcp::guild_economy::found_guild(&st.app, &r, &e, &sub).await),
            _ => err_json("reactorId + endpoint + entrySubstationId required".into()),
        },
        "terminal_guild_admin_overview" => match crate::mcp::founders::resolve(s("signer").as_deref()) {
            Ok(signer) => from_result(crate::mcp::guild_admin::overview_as(&signer, s("guildId")).await),
            Err(e) => err_json(e),
        },
        "terminal_guild_bank_quote" => match (s("guildId"), s("act"), body.get("amount").and_then(|v| v.as_u64())) {
            (Some(g), Some(act), Some(amount)) => from_result(crate::mcp::guild_admin::bank::quote(g.trim(), &act, amount, s("fromGuildId").as_deref()).await),
            _ => err_json("guildId + act + amount required".into()),
        },
        "terminal_guild_bank_convert" => match (
            s("guildId"),
            body.get("amount").and_then(|v| v.as_u64()),
            body.get("minAmountToken").and_then(|v| v.as_u64()),
        ) {
            (Some(g), Some(a), Some(m)) => from_result(crate::mcp::terminal::terminal_guild_bank_convert(st.app.clone(), g, a, m, s("fromDenom"), s("player")).await),
            _ => err_json("guildId + amount + minAmountToken required".into()),
        },
        "mcp_founders" => from_result(crate::mcp::founders::list().await),
        "mcp_founder_label" => match (s("founder"), s("label")) {
            (Some(founder), Some(label)) => from_result(crate::mcp::founders::op(&json!({ "op": "label", "founder": founder, "label": label })).await),
            _ => err_json("founder + label required".into()),
        },
        "terminal_guild_membership" => from_result(crate::mcp::guild_membership::board(s("guildId")).await),
        "terminal_found_plan_preview" => from_result(crate::mcp::guild_founding::preview(serde_json::from_value(body.get("choices").cloned().unwrap_or(Value::Null)).unwrap_or_default()).await),
        "terminal_found_plan_get" => from_result(crate::mcp::guild_founding::get()),
        "terminal_found_plan_start" => from_result(crate::mcp::guild_founding::start(st.app.clone(), body.get("choices").cloned().and_then(|c| serde_json::from_value(c).ok())).await),
        "terminal_found_plan_abandon" => from_result(crate::mcp::guild_founding::abandon()),
        "terminal_found_guildjson" => from_result(crate::mcp::guild_founding::guild_json(s("guildId"), body.get("choices").cloned().and_then(|c| serde_json::from_value(c).ok()), body.get("services").cloned().unwrap_or(Value::Null))),
        "terminal_found_check_endpoint" => match (s("guildId"), s("endpoint")) {
            (Some(g), Some(e)) => from_result(crate::mcp::guild_founding::check_endpoint(g, e).await),
            _ => err_json("guildId + endpoint required".into()),
        },
        "terminal_guild_door" => match s("guildId") {
            Some(g) => from_result(crate::mcp::guild_membership::door_for(g).await),
            None => err_json("guildId required".into()),
        },
        "terminal_guild_inbox" => from_result(crate::mcp::guild_membership::inbox().await),
        "terminal_guild_admin_preview" => match s("action") {
            Some(a) => match crate::mcp::founders::resolve(s("signer").as_deref()) {
                Ok(signer) => from_result(crate::mcp::guild_admin::preview_as(&signer, s("guildId"), &a, body.get("args").unwrap_or(&Value::Null)).await),
                Err(e) => err_json(e),
            },
            None => err_json("action required".into()),
        },
        "terminal_guild_admin" => match s("action") {
            Some(a) => match crate::mcp::founders::resolve(s("signer").as_deref()) {
                Ok(signer) => from_result(crate::mcp::guild_admin::execute_as(&st.app, &signer, s("guildId"), &a, body.get("args").unwrap_or(&Value::Null)).await),
                Err(e) => err_json(e),
            },
            None => err_json("action required".into()),
        },
        "terminal_providers" => from_result(crate::mcp::providers::list().await),
        "terminal_agreement_terms" => match s("agreementId") {
            Some(id) => from_result(crate::mcp::agreement_extension::terminal_agreement_terms(id).await),
            None => err_json("Agreement ID required".into()),
        },
        "terminal_extend_agreement" => match (serde_json::from_value(body["reviewed"].clone()), s("endBlock")) {
            (Ok(reviewed), Some(end)) => from_result(crate::mcp::agreement_extension::extend(&st.app, reviewed, end).await),
            _ => err_json("Reviewed agreement and end block required".into()),
        },
        "terminal_change_agreement" => match (serde_json::from_value(body["reviewed"].clone()), s("action")) {
            (Ok(reviewed), Some(action)) => from_result(crate::mcp::agreement_extension::change(&st.app, reviewed, action, s("value")).await),
            _ => err_json("Reviewed agreement and action required".into()),
        },
        "terminal_provider_preview" => match (s("providerId"), s("action")) {
            (Some(p), Some(a)) => from_result(crate::mcp::providers::preview(&p, &a, body.get("args").unwrap_or(&Value::Null)).await),
            _ => err_json("providerId + action required".into()),
        },
        "terminal_provider_action" => match (s("providerId"), s("action")) {
            (Some(p), Some(a)) => from_result(crate::mcp::providers::execute(&st.app, &p, &a, body.get("args").unwrap_or(&Value::Null)).await),
            _ => err_json("providerId + action required".into()),
        },
        "terminal_substations" => from_result(crate::mcp::substations::list().await),
        "terminal_contribution_estimate" => match (s("substationId"), body.get("changeMw").and_then(Value::as_i64)) {
            (Some(id), Some(change)) => from_result(crate::mcp::substations::terminal_contribution_estimate(id, change, s("targetShareMw")).await),
            _ => err_json("substationId and whole changeMw required".into()),
        },
        "terminal_substation_preview" => match (s("substationId"), s("action")) {
            (Some(p), Some(a)) => from_result(crate::mcp::substations::preview(&p, &a, body.get("args").unwrap_or(&Value::Null)).await),
            _ => err_json("substationId + action required".into()),
        },
        "terminal_substation_action" => match (s("substationId"), s("action")) {
            (Some(p), Some(a)) => from_result(crate::mcp::substations::execute(&st.app, &p, &a, body.get("args").unwrap_or(&Value::Null)).await),
            _ => err_json("substationId + action required".into()),
        },
        "mcp_collect_retained_preview" => from_result(board_pages::mcp_collect_retained_preview(s("player")).await),
        "mcp_collect_retained" => from_result(board_pages::mcp_collect_retained_impl(st.app.clone(), s("player")).await),
        "mcp_render_map" => match s("player") {
            Some(p) => from_result(map::mcp_render_map(st.app.clone(), p).await),
            None => err_json("player required".into()),
        },

        // ── Structs Command (command.html and the board's Command layer) ──
        // These commands take snake_case keys (`rename_all = "snake_case"`),
        // so the body is read in snake_case here too. Window-gated writes
        // call the same public bodies the native wrappers call after
        // `require_trusted`: the bearer token is the operator.
        // Feed and Needs you.
        "mcp_agent_tasks" => ok_json(crate::mcp::agent_tasks::mcp_agent_tasks()),
        "mcp_sequence_report" => match s("taskId") {
            Some(id) => from_result(crate::mcp::agent_tasks::read_sequence_report(&id)),
            None => err_json("Task ID required.".into()),
        },
        "mcp_feed_lines" => ok_json(feed::mcp_feed_lines(
            num("since_ms"),
            num("until_ms"),
            opt("subject").and_then(|v| serde_json::from_value(v).ok()),
            s("actor"),
            count("limit"),
            s("scope"),
            s("kind"),
        )),
        "mcp_assignment_trace" => match (s("player"), s("request_id")) {
            (Some(player), Some(request)) => from_result(feed::mcp_assignment_trace(player, request)),
            _ => err_json("Player and request ID required".into()),
        },
        "mcp_feed_mark_seen" => ok_json(feed::mcp_feed_mark_seen(num("at_ms"))),
        "mcp_feed_open" => match s("id") {
            Some(id) => from_result(feed::mcp_feed_open(id)),
            None => err_json("id required".into()),
        },
        "mcp_needs_you" => ok_json(crate::mcp::needs_you::mcp_needs_you(s("scope"))),
        // Orders: the book, holds, the signer switch, and revisions.
        "mcp_orders_status" => from_result(order_book::mcp_orders_status(st.app.clone()).await),
        "mcp_orders_hold" => match order_book::HoldScope::parse(&body.get("scope").cloned().unwrap_or(Value::Null)) {
            Ok(scope) => {
                let by = feed::acting_actor();
                from_result(
                    tokio::task::spawn_blocking(move || order_book::hold(&scope, by)).await.map_err(|e| e.to_string()),
                )
            }
            Err(e) => err_json(e),
        },
        "mcp_orders_resume" => {
            let ids = strings("ids");
            let by = feed::acting_actor();
            from_result(tokio::task::spawn_blocking(move || order_book::resume(ids, by)).await.map_err(|e| e.to_string()))
        }
        "mcp_order_hours" => from_result(crate::mcp::order_outlook::mcp_order_hours().await),
        "mcp_order_outlook" => match s("order") {
            Some(o) => from_result(crate::mcp::order_outlook::mcp_order_outlook(o).await),
            None => err_json("order required".into()),
        },
        "mcp_order_pace" => from_result(crate::mcp::order_outlook::mcp_order_pace().await),
        "mcp_proof_outlook" => from_result(crate::mcp::order_outlook::mcp_proof_outlook().await),
        "mcp_proofs_kept" => ok_json(crate::hasher::kept::list()),
        "mcp_proof_send" => match s("object") {
            Some(o) => from_result(crate::hasher::kept::send(&st.app, &o)),
            None => err_json("object required".into()),
        },
        "mcp_proof_drop" => match s("object") {
            Some(o) => from_result(crate::hasher::kept::drop_one(&o)),
            None => err_json("object required".into()),
        },
        "mcp_order_players" => ok_json(crate::mcp::order_players::status()),
        "mcp_order_players_set" => {
            from_result(crate::mcp::order_players::set_from(strings("players").unwrap_or_default(), body.get("change").cloned().unwrap_or(Value::Null)).await)
        }
        "mcp_order_players_undo" => match body.get("id").and_then(|v| v.as_u64()) {
            Some(id) => from_result(crate::mcp::order_players::undo_from(id).await),
            None => err_json("id required".into()),
        },
        "mcp_signer_pause" => match flag("paused") {
            Some(p) => ok_json(order_book::pause_signer(p, feed::acting_actor())),
            None => err_json("paused required".into()),
        },
        "mcp_orders_history" => from_result(order_revisions::mcp_orders_history(s("order"), count("limit")).await),
        "mcp_orders_revert" | "mcp_orders_redo" => match body.get("rev").and_then(|v| v.as_u64()) {
            Some(rev) => {
                let by = feed::acting_actor();
                let redo = command == "mcp_orders_redo";
                let r = tokio::task::spawn_blocking(move || {
                    if redo { order_revisions::redo(rev, by) } else { order_revisions::revert(rev, by) }
                })
                .await
                .map_err(|e| e.to_string())
                .and_then(|r| r);
                from_result(r.map(|rev| rev.view()))
            }
            None => err_json("rev required".into()),
        },
        // Armada.
        "mcp_armada_structs" => from_result(
            crate::mcp::armada::mcp_armada_structs(s("sort"), opt("filter"), count("page"), count("page_size")).await,
        ),
        "mcp_behaviour_preview" => match s("behaviour") {
            Some(b) => from_result(crate::mcp::armada::mcp_behaviour_preview(strings("ids"), s("group"), b).await),
            None => err_json("behaviour required".into()),
        },
        // Tickets: the preview, and the one signing path. The dispatch is
        // `ticket_acts::mcp_ticket_sign`'s, run as a window (actor YOU).
        "mcp_ticket_preview" => match s("act") {
            Some(act) => from_result(crate::mcp::ticket::mcp_ticket_preview(act, opt("args")).await),
            None => err_json("act required".into()),
        },
        "mcp_ticket_sign" => match s("act") {
            Some(act) => from_result(
                feed::as_window(WEB_LABEL, ticket_sign(&st.app, act.trim(), &opt("args").unwrap_or(Value::Null))).await,
            ),
            None => err_json("act required".into()),
        },
        // War and prices.
        "mcp_board_prices" => from_result(crate::mcp::war::mcp_board_prices()),
        "mcp_board_prices_set" => match s("item") {
            Some(item) => from_result(crate::mcp::war::board_prices_set_impl(item, num("alpha"))),
            None => err_json("item required".into()),
        },
        // Planet names for the ids a screen shows, and planets found by name (the snapshot; no chain read).
        "mcp_planet_names" => from_result(crate::mcp::planet_names::mcp_planet_names(strings("ids"), s("query")).await),
        "mcp_war_targets" => from_result(crate::mcp::war::mcp_war_targets(
            s("sort"),
            opt("filter"),
            count("page"),
            count("page_size"),
            opt("sims"),
        )),
        "list_hash_tasks" => {
            use tauri::Manager;
            from_result(crate::hasher::list_hash_tasks(st.app.state::<Arc<TaskRegistry>>()).await)
        }
        // Replicate.
        "mcp_replicate_status" => from_result(crate::mcp::auto_replicate::mcp_replicate_status().await),
        // Pings.
        "matrix_ping_rooms" => from_result(
            crate::matrix::ping::matrix_ping_rooms(s("guild_id"), opt("subject"), s("here")).await,
        ),
        "matrix_thread_ping_post" => match (s("guild_id"), s("room"), s("thread_root"), s("expected_actor"), s("kind")) {
            (Some(guild), Some(room), Some(root), Some(actor), Some(kind)) => from_result(
                crate::matrix::ping::matrix_thread_ping_post(guild, room, root, actor, kind, opt("subject"),
                    opt("refs").and_then(|v| serde_json::from_value::<Vec<Value>>(v).ok()), s("words")).await
            ),
            _ => err_json("guild, room, thread root, actor and message kind required".into()),
        },
        "matrix_ping_post" => match (s("room"), s("kind")) {
            (Some(room), Some(kind)) => from_result(
                crate::matrix::ping::matrix_ping_post(
                    s("guild_id"),
                    room,
                    kind,
                    opt("subject"),
                    opt("refs").and_then(|v| serde_json::from_value::<Vec<Value>>(v).ok()),
                    s("words"),
                    strings("rooms"),
                    opt("comparison"),
                    s("expected_actor"),
                )
                .await,
            ),
            _ => err_json("room and kind required".into()),
        },
        "matrix_ping_redact" => match (s("room"), s("event_id")) {
            (Some(room), Some(ev)) => from_result(crate::matrix::ping::matrix_ping_redact(s("guild_id"), room, ev).await),
            _ => err_json("room and event_id required".into()),
        },
        "matrix_acting_as" => match (s("from"), s("player_id")) {
            (Some(from), Some(pid)) => from_result(crate::matrix::ping::matrix_acting_as(st.app.clone(), from, pid, s("name"))),
            _ => err_json("from and player_id required".into()),
        },
        // System: the notification routes table and the release check.
        "sound_config_get" => ok_json(crate::mcp::sound::sound_config_get()),
        "sound_config_set" => match opt("patch") {
            Some(patch) => from_result(crate::mcp::sound::sound_config_set_impl(st.app.clone(), patch)),
            None => err_json("patch required".into()),
        },
        "sound_mount_set" => match (s("id"), opt("patch")) {
            (Some(id), Some(patch)) => from_result(crate::mcp::sound::sound_mount_set_impl(st.app.clone(), id, patch)),
            _ => err_json("id and patch required".into()),
        },
        "sound_trace_set" => match flag("enabled") {
            Some(enabled) => from_result(crate::mcp::sound::sound_trace_set_impl(st.app.clone(), enabled)),
            None => err_json("enabled required".into()),
        },
        "sound_trace" => match opt("cues").map(serde_json::from_value::<Vec<Value>>) {
            Some(Ok(cues)) => { crate::mcp::sound::sound_trace_impl(WEB_LABEL, st.app.clone(), cues); ok_json(Value::Null) },
            _ => err_json("cues array required".into()),
        },
        "sound_bytes" => match (s("id"), count("index")) {
            (Some(id), Some(index)) => match crate::mcp::sound::sound_bytes_impl(id, index).await {
                Ok(bytes) => ([(header::CONTENT_TYPE, "application/octet-stream"), (header::CACHE_CONTROL, "no-store")], bytes).into_response(),
                Err(error) => err_json(error),
            },
            _ => err_json("id and index required".into()),
        },
        "mcp_notify_routes" => ok_json(crate::notifications::mcp_notify_routes()),
        "mcp_notify_route_edit" => match (s("row"), opt("edits").and_then(|v| serde_json::from_value(v).ok())) {
            (Some(row), Some(edits)) => from_result(crate::notifications::notify_route_edit_impl(st.app.clone(), row, edits)),
            _ => err_json("Event and reviewed edits required.".into()),
        },
        "mcp_notify_route_set" => match (s("row"), s("dest")) {
            (Some(row), Some(dest)) => from_result(crate::notifications::notify_route_set_impl(
                st.app.clone(),
                row,
                dest,
                flag("on"),
                opt("cue"),
                num("minutes"),
            )),
            _ => err_json("row and dest required".into()),
        },
        "check_for_update" => from_result(crate::updater::check_for_update().await),
        // Whether the HOST can install an update in place; installing is refused here.
        "updater_supported" => ok_json(crate::updater::updater_supported()),
        // Cluster: reads, the work switch (its body past the gate is
        // `crew_work::set`) and the grants, which sign as the web window.
        "crew_list" => from_result(crate::mcp::crew::crew_list()),
        "crew_reward_edit" => match opt("edit").map(serde_json::from_value::<crate::mcp::crew::RewardEdit>) {
            Some(Ok(edit)) => from_result(crate::mcp::crew::edit_rewards(edit)),
            _ => err_json("Expected current and proposed reward terms.".into()),
        },
        "crew_stop" => match s("crewId") {
            Some(id) => from_result(feed::as_window(WEB_LABEL, crate::mcp::crew::crew_stop_impl(st.app.clone(), id)).await),
            None => err_json("crewId required".into()),
        },
        "crew_settle" => match s("roomId") {
            Some(room) => from_result(feed::as_window(WEB_LABEL, crate::mcp::crew_pay::settle(&st.app, &room)).await),
            None => err_json("roomId required".into()),
        },
        "crew_links" => {
            use tauri::Manager;
            from_result(crate::mcp::crew::crew_links(st.app.state::<Arc<TaskRegistry>>()).await)
        }
        "crew_ledger" => from_result(crate::mcp::crew_pay::crew_ledger(s("roomId").or_else(|| s("room_id")), s("paymentId").or_else(|| s("payment_id")))),
        "crew_submit_config" => from_result(crate::mcp::crew_submit::crew_submit_config()),
        "crew_submit_set" => match opt("config").map(serde_json::from_value::<crate::mcp::crew_submit::CrewSubmitConfig>) {
            Some(Ok(config)) => from_result(crate::mcp::crew_submit::submit_set_impl(config)),
            Some(Err(e)) => err_json(format!("bad config: {e}")),
            None => err_json("config required".into()),
        },
        "crew_work_preview" => match s("roomId") {
            Some(room) => from_result(crate::mcp::crew_work::crew_work_preview(room).await),
            None => err_json("roomId required".into()),
        },
        "crew_work_config" => from_result(crate::mcp::crew_work::crew_work_config()),
        "crew_work_set" => match opt("config").map(serde_json::from_value::<crate::mcp::crew_work::CrewWorkConfig>) {
            Some(Ok(cfg)) => {
                crate::mcp::crew_work::set(cfg);
                ok_json(json!({ "ok": true, "config": crate::mcp::crew_work::get() }))
            }
            Some(Err(e)) => err_json(format!("bad config: {e}")),
            None => err_json("config required".into()),
        },
        "crew_grant" | "crew_revoke" => match s("helperPlayerId").or_else(|| s("helper_player_id")) {
            Some(helper) => {
                let room = s("roomId").or_else(|| s("room_id"));
                from_result(if command == "crew_grant" {
                    feed::as_window(WEB_LABEL, crate::mcp::crew::crew_grant_impl(st.app.clone(), helper, room)).await
                } else {
                    feed::as_window(WEB_LABEL, crate::mcp::crew::crew_revoke_impl(st.app.clone(), helper, room)).await
                })
            }
            None => err_json("helperPlayerId required".into()),
        },
        "crew_open_guild" => from_result(
            feed::as_window(
                WEB_LABEL,
                crate::mcp::crew::crew_open_guild_impl(
                    st.app.clone(),
                    s("guildId").or_else(|| s("guild_id")),
                    body.get("rank").and_then(|v| v.as_u64()),
                    s("roomId").or_else(|| s("room_id")),
                ),
            )
            .await,
        ),
        "crew_close_guild" => from_result(
            feed::as_window(
                WEB_LABEL,
                crate::mcp::crew::crew_close_guild_impl(
                    st.app.clone(),
                    s("guildId").or_else(|| s("guild_id")),
                    s("roomId").or_else(|| s("room_id")),
                ),
            )
            .await,
        ),
        "crew_help_guild" => from_result(
            feed::as_window(
                WEB_LABEL,
                crate::mcp::crew::crew_help_guild_impl(
                    st.app.clone(),
                    s("guildId").or_else(|| s("guild_id")),
                    body.get("rank").and_then(|v| v.as_u64()),
                    flag("openMyWork").or_else(|| flag("open_my_work")),
                ),
            )
            .await,
        ),
        "crew_help_player" => match s("playerId").or_else(|| s("player_id")) {
            Some(pid) => from_result(
                feed::as_window(
                    WEB_LABEL,
                    crate::mcp::crew::crew_help_player_impl(st.app.clone(), pid, flag("openMyWork").or_else(|| flag("open_my_work"))),
                )
                .await,
            ),
            None => err_json("playerId required".into()),
        },
        // Dossier reads.
        "terminal_guild_members" => match s("guildId").or_else(|| s("guild_id")) {
            Some(g) => from_result(crate::mcp::terminal::terminal_guild_members(g).await),
            None => err_json("guildId required".into()),
        },
        "terminal_scout" => match s("target") {
            Some(t) => from_result(crate::mcp::terminal::terminal_scout(t).await),
            None => err_json("target required".into()),
        },
        // The chart kit's queries (r24 1C): reads, routed as they are.
        "viz_day" => from_result(crate::mcp::viz::viz_day(s("window"), s("scope")).await),
        "viz_flow" => from_result(crate::mcp::viz::viz_flow(s("window"), s("scope")).await),
        "viz_pulse" => from_result(crate::mcp::viz::viz_pulse(s("window"), s("scope")).await),
        "viz_wall" => from_result(
            crate::mcp::viz::viz_wall(s("window"), s("scope"), s("groupBy").or_else(|| s("group_by")), s("station"), body.get("power_only").and_then(Value::as_bool)).await,
        ),
        "viz_timeline" => from_result(crate::mcp::viz::viz_timeline(s("window"), s("scope"), s("planet")).await),
        "viz_record" => from_result(crate::mcp::viz::viz_record(s("window"), s("scope")).await),
        "viz_health" => from_result(crate::mcp::viz::viz_health(s("window"), s("scope")).await),
        // A browser has no Tauri window to register listeners for: answered
        // with the command's own no-op shape.
        "events_listening" => ok_json(Value::Null),
        // r24 1B: who signs (signer_for), the guilds your identities own,
        // and Show accounts.
        "mcp_signer_for" => match (s("verb"), s("object")) {
            (Some(v), Some(o)) => from_result(crate::mcp::signer::mcp_signer_for(v, o).await),
            _ => err_json("verb and object required".into()),
        },
        "mcp_held_guilds" => from_result(crate::mcp::signer::mcp_held_guilds().await),
        // Invitations with a rank and rights, and changing a guild's owner (mcp/guild_invite.rs).
        "mcp_invite_lookup" => match (s("guild"), s("query")) {
            (Some(g), Some(q)) => from_result(crate::mcp::guild_invite::mcp_invite_lookup(g, q).await),
            _ => err_json("guild and query required".into()),
        },
        "mcp_invites" => from_result(crate::mcp::guild_invite::mcp_invites(s("guild")).await),
        "mcp_invite_send" => match (s("guild"), s("to"), count("rank"), strings("rights")) {
            (Some(g), Some(to), Some(n), Some(r)) => from_result(crate::mcp::guild_invite::send_impl(st.app.clone(), g, to, n as u64, r, s("station")).await),
            _ => err_json("guild, player, rank and rights required".into()),
        },
        "mcp_invite_state" => match s("id") {
            Some(id) => from_result(crate::mcp::guild_invite::mcp_invite_state(st.app.clone(), id).await),
            None => err_json("invitation required".into()),
        },
        "mcp_invite_withdraw" => match s("id") {
            Some(id) => from_result(crate::mcp::guild_invite::withdraw_impl(st.app.clone(), id).await),
            None => err_json("invitation required".into()),
        },
        "mcp_invite_decline" => match s("id") {
            Some(id) => from_result(crate::mcp::guild_invite::decline_impl(st.app.clone(), id).await),
            None => err_json("invitation required".into()),
        },
        "mcp_invite_accept" => match (s("id"), flag("own")) {
            (Some(id), Some(own)) => from_result(crate::mcp::guild_invite::accept_impl(st.app.clone(), id, own, s("label")).await),
            _ => err_json("invitation and account required".into()),
        },
        "mcp_invite_prepare" => match s("guild") {
            Some(g) => from_result(crate::mcp::guild_invite::prepare_impl(g, s("label")).await),
            None => err_json("guild required".into()),
        },
        "mcp_invite_accounts" => from_result(crate::mcp::guild_invite::mcp_invite_accounts(st.app.clone()).await),
        "mcp_invite_discard" => match s("address") {
            Some(a) => from_result(crate::mcp::guild_invite::discard_impl(a).await),
            None => err_json("account required".into()),
        },
        "mcp_invite_admit" => match s("guild") {
            Some(g) => from_result(crate::mcp::guild_invite::admit_impl(st.app.clone(), g, s("code"), s("id"), count("rank").map(|n| n as u64), strings("rights")).await),
            None => err_json("guild required".into()),
        },
        "mcp_member_preview" => match (s("guild"), s("player"), count("rank"), strings("rights")) {
            (Some(g), Some(p), Some(n), Some(r)) => from_result(crate::mcp::guild_invite::mcp_member_preview(g, p, n as u64, r).await),
            _ => err_json("guild, member, rank and rights required".into()),
        },
        "mcp_member_set" => match (s("guild"), s("player"), count("rank"), strings("rights"), opt("reviewed")) {
            (Some(g), Some(p), Some(n), Some(r), Some(v)) => from_result(crate::mcp::guild_invite::member_impl(st.app.clone(), g, p, n as u64, r, v).await),
            _ => err_json("a reviewed change is required".into()),
        },
        "mcp_owner_preview" => match (s("guild"), s("player"), s("holder"), flag("stay")) {
            (Some(g), Some(p), Some(h), Some(t)) => from_result(crate::mcp::guild_invite::mcp_owner_preview(g, p, h, t).await),
            _ => err_json("guild, account, person and what you do after required".into()),
        },
        "mcp_owner_goes" => match s("guild") {
            Some(g) => from_result(crate::mcp::guild_invite::mcp_owner_goes(g).await),
            None => err_json("guild required".into()),
        },
        "mcp_owner_sign" => match (s("guild"), s("player"), s("holder"), flag("stay"), s("typed"), opt("reviewed")) {
            (Some(g), Some(p), Some(h), Some(t), Some(n), Some(r)) => from_result(crate::mcp::guild_invite::sign_impl(st.app.clone(), g, p, h, t, n, r).await),
            _ => err_json("a reviewed change of owner is required".into()),
        },
        "mcp_chain_pace" => ok_json(crate::chain_clock::mcp_chain_pace()),
        "mcp_ui_prefs" => from_result(crate::mcp::ui_prefs::mcp_ui_prefs().await),
        "mcp_ui_prefs_set" => from_result(crate::mcp::ui_prefs::mcp_ui_prefs_set(flag("showAccounts").or_else(|| flag("show_accounts"))).await),
        // r24 2B: Protect my own planet and fleet.
        "mcp_protect" => from_result(crate::mcp::protect::mcp_protect().await),
        "mcp_protect_set" => match flag("protectOwn").or_else(|| flag("protect_own")) {
            Some(on) => from_result(crate::mcp::protect::set_impl(on).await),
            None => err_json("protect_own (on or off) required".into()),
        },
        // r24 B11: is a contest running (the contest parts' switch).
        "mcp_contest" => ok_json(crate::mcp::contest::mcp_contest()),
        // r24 5I: Harvest's waves and the guild purses you can spend.
        "mcp_alpha_stores" => from_result(crate::mcp::industry::mcp_alpha_stores().await),
        // r24 6B: Diplomacy (a read; Set standing writes through mcp_config_set).
        "mcp_diplomacy" => from_result(crate::mcp::diplomacy::mcp_diplomacy(s("window"), s("guild"), strings("yours")).await),
        // r24 6C: the planet room as a raid's crowd, and its beats (opt-in).
        "mcp_raid_room" => match s("planetId") {
            Some(p) => from_result(crate::mcp::tally::mcp_raid_room(p).await),
            None => err_json("planetId required".into()),
        },
        "mcp_raid_room_beats_set" => match (s("planetId"), flag("on")) {
            (Some(p), Some(on)) => from_result(crate::matrix::rooms::mcp_raid_room_beats_set(st.app.clone(), p, on).await),
            _ => err_json("planetId and on required".into()),
        },
        // r24 6A: the war's record for P1 and H1.
        "mcp_harm" => from_result(crate::mcp::war_record::mcp_harm(s("window")).await),
        "mcp_erasures" => from_result(crate::mcp::war_record::mcp_erasures(s("window"), s("planet"), s("player")).await),
        "mcp_service_record" => match s("player") {
            Some(p) => from_result(crate::mcp::war_record::mcp_service_record(p).await),
            None => err_json("player required".into()),
        },
        "mcp_rival" => match s("player") {
            Some(p) => from_result(crate::mcp::war_record::mcp_rival(p).await),
            None => err_json("player required".into()),
        },
        // r24 6D: Doctrine (T1). Save, Restore and Undo are local writes.
        "mcp_doctrine" => from_result(crate::mcp::doctrine_versions::mcp_doctrine(s("window")).await),
        "mcp_doctrine_versions" => from_result(crate::mcp::doctrine_versions::mcp_doctrine_versions().await),
        "mcp_doctrine_fights" => from_result(crate::mcp::doctrine_versions::mcp_doctrine_fights(s("window")).await),
        // r24 D5: By us · replayed (raid_scans.rs). Reads only.
        "mcp_doctrine_by_us" => from_result(crate::mcp::raid_scans::mcp_doctrine_by_us(s("window")).await),
        // r24 G11: replicant work for the guild. Open and Close sign (the bearer is the operator).
        "mcp_replicant_work" => from_result(crate::mcp::replicant_work::mcp_replicant_work(s("guild_id").or_else(|| s("guildId"))).await),
        "mcp_replicant_work_open" => from_result(crate::mcp::replicant_work::open_impl(st.app.clone(), str_list(body.get("players")), num("rank").map(|r| r as u64)).await),
        "mcp_replicant_work_close" => from_result(crate::mcp::replicant_work::close_impl(st.app.clone(), str_list(body.get("players"))).await),
        "mcp_doctrine_pick_replay" => match (s("planet"), s("raider"), num("height")) {
            (Some(p), Some(r), Some(h)) => from_result(crate::mcp::raid_scans::mcp_doctrine_pick_replay(p, r, h as u64).await),
            _ => err_json("planet, raider and height required".into()),
        },
        "mcp_doctrine_decisions" => match (num("fromMs").or_else(|| num("from_ms")), num("toMs").or_else(|| num("to_ms"))) {
            (Some(a), Some(b)) => from_result(crate::mcp::doctrine_versions::mcp_doctrine_decisions(a, b, s("subject")).await),
            _ => err_json("from_ms and to_ms required".into()),
        },
        "mcp_doctrine_save" => match opt("rule") {
            Some(r) => from_result(crate::mcp::doctrine_versions::save_impl(r, s("retire")).await),
            None => err_json("rule required".into()),
        },
        "mcp_doctrine_restore" => match num("v") {
            Some(v) => from_result(crate::mcp::doctrine_versions::restore_impl(v as u32).await),
            None => err_json("v required".into()),
        },
        "mcp_doctrine_undo" => match num("v") {
            Some(v) => from_result(crate::mcp::doctrine_versions::undo_impl(v as u32).await),
            None => err_json("v required".into()),
        },
        "mcp_doctrine_replay" => match (s("planet"), num("height")) {
            (Some(p), Some(h)) => from_result(crate::mcp::doctrine_versions::mcp_doctrine_replay(p, h as u64, num("horizon").map(|x| x as u64)).await),
            _ => err_json("planet and height required".into()),
        },
        "mcp_chronicle" => match s("guild") {
            Some(g) => from_result(crate::mcp::war_record::mcp_chronicle(g, s("window")).await),
            None => err_json("guild required".into()),
        },
        // r24 6E: Guild command (C1): rallies, the Cluster priority, the War plan, the ladder.
        "matrix_rally_post" => match s("planet") {
            Some(p) => from_result(
                crate::matrix::ping::matrix_rally_post(s("guild_id"), p, s("member"), s("attacker"), s("fleet"), s("home"), strings("asks"), flag("direct"), s("words")).await,
            ),
            None => err_json("planet required".into()),
        },
        "mcp_guild_command" => from_result(crate::mcp::guild_command::mcp_guild_command(s("guild"), s("rallyEvent")).await),
        "mcp_rally_answer" => match (s("eventId"), s("answer")) {
            (Some(e), Some(a)) => from_result(crate::mcp::guild_command::mcp_rally_answer(e, a, flag("on")).await),
            _ => err_json("eventId and answer required".into()),
        },
        "mcp_rally_claim" => match s("eventId") {
            Some(e) => from_result(crate::mcp::guild_command::mcp_rally_claim(e, flag("release")).await),
            None => err_json("eventId required".into()),
        },
        "mcp_rally_tally" => match s("eventId") {
            Some(e) => from_result(crate::mcp::guild_command::mcp_rally_tally(e, s("guildId"), s("roomId"), s("userId")).await),
            None => err_json("eventId required".into()),
        },
        // Z2 (app round 5): answering and claiming a rally as the founder account a session key names.
        "mcp_rally_answer_as" => match (s("guild_id"), s("event_id"), s("answer")) {
            (Some(g), Some(e), Some(a)) => from_result(crate::mcp::guild_command::mcp_rally_answer_as(g, e, a, flag("on")).await),
            _ => err_json("guild_id, event_id and answer required".into()),
        },
        "mcp_rally_claim_as" => match (s("guild_id"), s("event_id")) {
            (Some(g), Some(e)) => from_result(crate::mcp::guild_command::mcp_rally_claim_as(g, e, flag("release")).await),
            _ => err_json("guild_id and event_id required".into()),
        },
        "mcp_guild_priority_set" => match opt("item") {
            Some(i) => from_result(crate::mcp::guild_command::mcp_guild_priority_set(i, num("untilMs"), flag("undo")).await),
            None => err_json("item required".into()),
        },
        "mcp_war_plan_publish" => match opt("lines") {
            Some(l) => match opt("expected").map(serde_json::from_value).transpose() {
                Ok(review) => from_result(crate::mcp::guild_command::mcp_war_plan_publish(l, review).await),
                Err(_) => err_json("invalid publication review".into()),
            },
            None => err_json("lines required".into()),
        },
        "mcp_war_plan_preview" => from_result(crate::mcp::guild_command::mcp_war_plan_preview(count("version").map(|v| v as u32))),
        "mcp_war_plan_adopt" | "mcp_war_plan_decline" => {
            let Some(v) = count("version").and_then(|n| u32::try_from(n).ok()) else { return err_json("valid version required".into()) };
            let expected = match opt("expected").map(serde_json::from_value).transpose() {
                Ok(review) => review,
                Err(_) => return err_json("invalid plan review".into()),
            };
            if command == "mcp_war_plan_decline" {
                from_result(crate::mcp::guild_command::mcp_war_plan_decline(v, expected).await)
            } else {
                match opt("lines").map(serde_json::from_value).transpose() {
                    Ok(lines) => from_result(crate::mcp::guild_command::mcp_war_plan_adopt(v, lines, expected).await),
                    Err(_) => err_json("invalid plan line selection".into()),
                }
            }
        }
        "mcp_guild_ladder_set" => match (count("rally"), count("direct"), count("publish")) {
            (Some(r), Some(d), Some(p)) => from_result(crate::mcp::guild_command::mcp_guild_ladder_set(r as u64, d as u64, p as u64).await),
            _ => err_json("rally, direct and publish required".into()),
        },
        other => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": format!("unknown command '{other}'") })),
        )
            .into_response(),
    }
}

#[cfg(test)]
mod route_tests {
    //! What the web board answers, by command name. `board_invoke` needs a
    //! live AppHandle, so these read the dispatcher's own arms from this
    //! file's source, the registered commands from `main.rs`, and the names
    //! the Console calls from the scripts `console/index.html` loads.
    use super::*;
    use std::collections::BTreeSet;

    const SRC: &str = include_str!("web_board.rs");
    const MAIN: &str = include_str!("../main.rs");

    /// The Structs Command commands this file routes, plus the older reads
    /// and writes the Command panels lean on.
    const COMMAND_ROUTED: &[&str] = &[
        "terminal_achievements", "terminal_tx_receipt", "terminal_attempt_followups", "terminal_interval_attempts",
        "system_signed_day", "system_signed_rows", "system_told", "metrics_people", "metrics_person",
        "terminal_fleet_move", "terminal_fleet_where", "terminal_player_explore", "console_replicant_signup",
        "matrix_connect", "matrix_disconnect",
        "crew_list", "crew_stop", "crew_settle", "crew_reward_edit",
        "mcp_raid_view_watch", "mcp_raid_view_unwatch",
        "sound_config_get", "sound_config_set", "sound_mount_set", "sound_trace_set", "sound_trace", "sound_bytes",
        "mcp_agent_tasks", "mcp_sequence_report", "mcp_feed_lines", "mcp_assignment_trace", "mcp_feed_mark_seen", "mcp_feed_open", "mcp_needs_you",
        "mcp_orders_status", "mcp_orders_hold", "mcp_orders_resume", "mcp_signer_pause",
        "mcp_order_hours", "mcp_order_outlook", "mcp_order_pace",
        "mcp_proof_outlook", "mcp_proofs_kept", "mcp_proof_send", "mcp_proof_drop",
        "mcp_order_players", "mcp_order_players_set", "mcp_order_players_undo",
        "mcp_orders_history", "mcp_orders_revert", "mcp_orders_redo",
        "mcp_armada_structs", "mcp_behaviour_preview",
        "mcp_ticket_preview", "mcp_ticket_sign",
        "mcp_board_prices", "mcp_war_targets", "list_hash_tasks", "stop_hash_task",
        "mcp_planet_names",
        "mcp_replicate_status",
        "matrix_ping_rooms", "matrix_ping_post", "matrix_thread_ping_post", "matrix_ping_redact", "matrix_acting_as",
        "mcp_notify_routes", "check_for_update", "updater_supported", "events_listening",
        "crew_links", "crew_ledger", "crew_work_config", "crew_work_set",
        "crew_submit_config", "crew_submit_set", "crew_work_preview",
        "matrix_sim_thread", "matrix_sim_reply", "matrix_thread_reply", "matrix_work_status", "matrix_work_accept",
        "terminal_guild_members", "terminal_scout",
        "mcp_board_prices_set", "mcp_notify_route_edit", "mcp_notify_route_set",
        "crew_grant", "crew_revoke", "crew_open_guild", "crew_close_guild",
        "crew_help_guild", "crew_help_player",
        "mcp_status", "mcp_tray_catalogue", "remote_image",
        "mcp_signer_for", "mcp_held_guilds", "mcp_chain_pace", "mcp_ui_prefs", "mcp_ui_prefs_set",
        "mcp_grid", "mcp_grid_stations", "mcp_grid_station", "mcp_grid_preview", "mcp_grid_act",
        "mcp_depots", "mcp_depot", "mcp_depot_preview", "mcp_depot_act",
        "mcp_chain_act_preview", "mcp_chain_act_sign", "mcp_devices", "mcp_device_code_create", "mcp_device_pending", "mcp_device_code_deny",
        "mcp_power_overview", "mcp_power_outlook", "mcp_power_losses", "mcp_power_rented",
        "mcp_access", "mcp_access_station", "mcp_access_player", "mcp_access_preview", "mcp_access_set",
        "terminal_guild_bank_quote", "terminal_guild_bank_convert", "mcp_founders", "mcp_founder_label",
        "mcp_invite_lookup", "mcp_invites", "mcp_invite_send", "mcp_invite_state", "mcp_invite_withdraw", "mcp_invite_decline", "mcp_invite_accept",
        "mcp_invite_prepare", "mcp_invite_accounts", "mcp_invite_discard", "mcp_invite_admit", "mcp_member_preview", "mcp_member_set",
        "mcp_owner_preview", "mcp_owner_goes", "mcp_owner_sign",
        "viz_day", "viz_flow", "viz_pulse", "viz_wall", "viz_timeline", "viz_record", "viz_health",
        "mcp_protect", "mcp_protect_set",
        "mcp_contest",
        "mcp_alpha_stores",
        "mcp_diplomacy",
        "mcp_raid_room", "mcp_raid_room_beats_set",
        "mcp_harm", "mcp_erasures", "mcp_service_record", "mcp_rival", "mcp_chronicle",
        "matrix_rally_post", "mcp_guild_command", "mcp_rally_answer", "mcp_rally_claim", "mcp_rally_tally",
        "mcp_guild_priority_set", "mcp_war_plan_publish", "mcp_war_plan_preview", "mcp_war_plan_adopt",
        "mcp_war_plan_decline", "mcp_guild_ladder_set",
        "mcp_rally_answer_as", "mcp_rally_claim_as", // Z2
        "mcp_doctrine", "mcp_doctrine_versions", "mcp_doctrine_decisions", "mcp_doctrine_save", "mcp_doctrine_restore", "mcp_doctrine_undo", "mcp_doctrine_replay", "mcp_doctrine_fights",
        "mcp_doctrine_by_us", "mcp_doctrine_pick_replay",
        "mcp_replicant_work", "mcp_replicant_work_open", "mcp_replicant_work_close",
    ];

    /// Called by the Console, registered, and still unrouted over the web.
    /// A name leaves this list when it is routed or refused. Browser spectator subscriptions
    /// now use renewable leases rather than native window ownership.
    const LEGACY_UNROUTED: &[&str] = &[];

    /// Every command name with an arm in `board_invoke`'s match (top-level
    /// arms only: eight spaces in, a string literal, `=>` or `|`).
    fn arms() -> BTreeSet<String> {
        let start = SRC.find("async fn board_invoke(").expect("board_invoke");
        let body = &SRC[start..];
        let end = body.find("\n        other => (").expect("fallback arm");
        let mut out = BTreeSet::new();
        for line in body[..end].lines() {
            let Some(rest) = line.strip_prefix("        \"") else { continue };
            let Some(head) = rest.split("=>").next() else { continue };
            if !rest.contains("=>") {
                continue;
            }
            for name in format!("\"{head}").split('|') {
                let n = name.trim().trim_matches('"');
                if !n.is_empty() && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
                    out.insert(n.to_string());
                }
            }
        }
        out
    }

    /// The command names `main.rs` registers in `generate_handler!`.
    fn registered() -> BTreeSet<String> {
        let start = MAIN.find("generate_handler![").expect("generate_handler!") + "generate_handler![".len();
        let end = start + MAIN[start..].find("])").expect("end of generate_handler!");
        MAIN[start..end]
            .lines()
            .map(|l| l.split("//").next().unwrap_or(""))
            .flat_map(|l| l.split(','))
            .filter_map(|p| p.trim().rsplit("::").next().map(str::to_string))
            .filter(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'))
            .collect()
    }

    /// Every quoted lowercase identifier in the scripts the Console loads
    /// (and in the page itself).
    fn page_strings() -> BTreeSet<String> {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../frontend/console");
        let mut texts = Vec::new();
        for page in ["index.html"] {
            let html = std::fs::read_to_string(dir.join(page)).unwrap_or_else(|e| panic!("{page}: {e}"));
            let mut rest = html.as_str();
            while let Some(i) = rest.find("<script") {
                rest = &rest[i + 7..];
                let tag = &rest[..rest.find('>').unwrap_or(rest.len())];
                if let Some(j) = tag.find("src=\"") {
                    let src = &tag[j + 5..];
                    let src = &src[..src.find('"').unwrap_or(src.len())];
                    if !src.contains("://") {
                        if let Ok(js) = std::fs::read_to_string(dir.join(src)) {
                            texts.push(js);
                        }
                    }
                }
            }
            texts.push(html);
        }
        let mut out = BTreeSet::new();
        for t in &texts {
            let b = t.as_bytes();
            let mut i = 0;
            while i < b.len() {
                let q = b[i];
                if q == b'\'' || q == b'"' || q == b'`' {
                    let mut j = i + 1;
                    while j < b.len() && (b[j].is_ascii_lowercase() || b[j].is_ascii_digit() || b[j] == b'_') {
                        j += 1;
                    }
                    if j < b.len() && b[j] == q && j > i + 1 && b[i + 1].is_ascii_lowercase() {
                        out.insert(t[i + 1..j].to_string());
                        i = j + 1;
                        continue;
                    }
                }
                i += 1;
            }
        }
        out
    }

    #[test]
    fn every_command_layer_name_has_an_arm() {
        let arms = arms();
        let reg = registered();
        for c in COMMAND_ROUTED {
            assert!(arms.contains(*c), "{c}: no arm in board_invoke (would answer 'unknown command')");
            assert!(web_refusal(c).is_none(), "{c}: routed AND refused");
            assert!(reg.contains(*c), "{c}: not registered in main.rs");
        }
    }

    #[test]
    fn host_only_and_window_gated_names_are_refused() {
        let arms = arms();
        let reg = registered();
        for (c, why) in WEB_REFUSED {
            assert_eq!(web_refusal(c).as_deref(), Some(*why), "{c}");
            assert!(!arms.contains(*c), "{c}: refused before the match, so an arm for it is dead");
            assert!(reg.contains(*c), "{c}: not registered in main.rs");
        }
        assert!(web_refusal("mcp_roster").is_none());
        assert!(web_refusal("no_such_command").is_none());
    }

    /// `/board/` is the Console. The token swap scrubs the token (and the
    /// older `console=1` switch) and nothing else.
    #[test]
    fn the_web_board_is_the_console_and_the_token_swap_keeps_every_other_parameter() {
        assert_eq!(WEB_PAGE, "/board/console/index.html");
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../frontend");
        assert!(dir.join("console/index.html").exists(), "the page the web board serves");
        assert!(std::fs::read_to_string(dir.join("console/index.html")).unwrap().contains("../board-shim.js"), "it loads the browser transport");
        assert_eq!(board_location(""), "/board/console/index.html");
        assert_eq!(board_location("token=abc"), "/board/console/index.html");
        assert_eq!(board_location("token=abc&console=1"), "/board/console/index.html");
        assert_eq!(board_location("console=1&token=abc&view=fleet"), "/board/console/index.html?view=fleet");
        assert_eq!(board_location("token=abc&workspace=energy"), "/board/console/index.html?workspace=energy");
        assert_eq!(board_location("tokens=x&token=abc"), "/board/console/index.html?tokens=x");
    }

    #[test]
    fn the_page_load_call_answers_benignly() {
        assert!(web_refusal("events_listening").is_none());
        assert!(arms().contains("events_listening"));
    }

    #[test]
    fn the_parsers_see_what_they_should() {
        let arms = arms();
        // A plain arm, an alternation arm, and an existing refusal arm.
        for c in ["mcp_roster", "mcp_raid_view_watch", "mcp_raid_view_open", "mcp_orders_redo"] {
            assert!(arms.contains(c), "{c} missing from parsed arms");
        }
        assert!(!arms.contains("grid"), "board_proof's store arms are not commands");
        assert!(registered().len() > 200, "generate_handler! parsed too few names");
        let pages = page_strings();
        for c in ["mcp_roster", "mcp_ticket_sign", "mcp_orders_status"] {
            assert!(pages.contains(c), "{c} not found in the Console's scripts");
        }
    }

    /// Every registered command a board or Command page calls is routed,
    /// refused, or named in LEGACY_UNROUTED. A new command the pages call
    /// fails here until the web path decides what to do with it.
    #[test]
    fn every_command_the_pages_call_is_decided() {
        let arms = arms();
        let reg = registered();
        let pages = page_strings();
        let legacy: BTreeSet<&str> = LEGACY_UNROUTED.iter().copied().collect();
        let undecided: Vec<&String> = reg
            .iter()
            .filter(|c| pages.contains(*c))
            .filter(|c| !arms.contains(*c) && web_refusal(c).is_none() && !legacy.contains(c.as_str()))
            .collect();
        assert!(undecided.is_empty(), "called by a board page but neither routed nor refused over the web: {undecided:?}");
        // And the legacy list holds only names that are still undecided.
        for c in LEGACY_UNROUTED {
            assert!(reg.contains(*c), "{c}: no longer registered; drop it from LEGACY_UNROUTED");
            assert!(pages.contains(*c), "{c}: no page calls it; drop it from LEGACY_UNROUTED");
            assert!(!arms.contains(*c) && web_refusal(c).is_none(), "{c}: now decided; drop it from LEGACY_UNROUTED");
        }
    }
}
