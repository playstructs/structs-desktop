//! The desktop companion.
//!
//! A 200×220 window with no chrome that floats over everything, follows you
//! across Spaces, and says what your colony and your crew are doing. It is the
//! part of this app you leave running when the app itself is closed.
//!
//! Borrowed wholesale from droidsh, which built this first and measured the
//! one thing that decides whether it survives on somebody's desktop:
//! **what it costs to do nothing.** Their pet idled at 13.22% of a core on a
//! display-link animation schedule and 2.37% on a 1 Hz one — an 82% drop for
//! a 1-pixel bob nobody can tell apart. So the rule for `frontend/pet.js` is:
//! a one-second interval, never `requestAnimationFrame`, and any celebration
//! animation ends itself after three seconds. An always-on window that eats
//! battery is an always-on window that gets closed.
//!
//! Two further things that fall out of the platform rather than taste:
//!
//!   * the window is TRANSPARENT and undecorated, which Tauri allows here only
//!     because `macOSPrivateApi` is already on in `tauri.conf.json`;
//!   * its state arrives as ONE pushed event (`AppEvent::Companion`) rather
//!     than by polling. A window that polls is a window that is awake, and the
//!     whole point of this one is that it is not.
//!
//! What it may NOT do is decide anything. Every door on it opens a window that
//! is already allowed to act — the companion is a face, and calls no gated
//! command itself.

use serde_json::{json, Value};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

use crate::hasher::types::now_millis;

/// The window's label. Named here because `events.rs` addresses it.
pub const LABEL: &str = "pet";

const FILENAME: &str = "companion.json";

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct CompanionConfig {
    /// OFF, and not offered anywhere, until this is turned on.
    ///
    /// The companion is unfinished: it cannot be dragged on macOS yet and it
    /// has little to say. A half-working window that floats over everything is
    /// worse than no window, so it is gated rather than shipped quiet — and
    /// the gate removes the way IN (the menu-bar entry), not just the window,
    /// because an entry that opens something unusable is the actual problem.
    ///
    /// Turn it on with `mcp_config_set { domain: "companion", payload: { enabled: true } }`,
    /// or by hand in `companion.json`.
    #[serde(default)]
    pub enabled: bool,
    /// Whether the pet was on screen at last exit, so it comes back.
    #[serde(default)]
    pub shown: bool,
}

fn load() -> CompanionConfig {
    crate::mcp::config_store::load_config(FILENAME)
}

/// Is the companion available at all?
pub fn is_enabled() -> bool {
    load().enabled
}

/// Turn the whole feature on or off. Switching it off also takes the window
/// down, so the setting and the screen never disagree.
pub fn set_enabled(app: &tauri::AppHandle, enabled: bool) {
    let mut cfg = load();
    cfg.enabled = enabled;
    if !enabled {
        cfg.shown = false;
    }
    save(&cfg);
    if !enabled {
        if let Some(w) = app.get_webview_window(LABEL) {
            let _ = w.close();
        }
    }
    // The menu bar is where this is visible, so it has to be rebuilt either
    // way: the entry appears when it is on and is GONE when it is off.
    let _ = install_tray(app);
}

fn save(c: &CompanionConfig) {
    crate::mcp::config_store::save_config(FILENAME, c);
}

/// Build the window, or raise the one already open.
///
/// `orderFrontRegardless` semantics: showing the pet must never pull the whole
/// app in front of what the player is doing. That is the entire difference
/// between a companion and an interruption.
pub fn show(app: &tauri::AppHandle) -> Result<(), String> {
    if !is_enabled() {
        return Err("the companion is switched off".into());
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("pet.html".into()))
        .title("Structs")
        // Sized for the character plus the tallest note it can show, and no
        // more. The window is transparent and bottom-aligned, so the room
        // above the portrait is invisible while it is empty — but it is still
        // the player's screen, and a window reserving space it rarely uses is
        // the thing this was rebuilt to stop doing.
        .inner_size(200.0, 220.0)
        .resizable(false)
        // No chrome and no ground: the visible shape is whatever the page
        // paints, which is how a bubble and a portrait can float without a
        // rectangle around them.
        .decorations(false)
        .transparent(true)
        .shadow(false)
        // Above ordinary windows, on every Space, and out of the app switcher
        // — the three properties that make it a companion rather than a
        // window you have to go and find.
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .accept_first_mouse(true)
        // Its job is to keep talking while it is behind something. The main
        // window already disables this for the same reason.
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = w;
    let mut cfg = load();
    cfg.shown = true;
    save(&cfg);
    Ok(())
}

/// Take it off the screen. Deliberately a close rather than a hide: the state
/// it draws is pushed, so a hidden window is a subscriber that costs something
/// and shows nobody anything.
pub fn hide(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    let mut cfg = load();
    cfg.shown = false;
    save(&cfg);
}

pub fn is_open(app: &tauri::AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// Reopen the pet if it was on screen at last exit.
pub fn reopen_if_persisted(app: &tauri::AppHandle) {
    if should_reopen(&load()) {
        let _ = show(app);
    }
}

/// Should the pet come back at launch?
///
/// Split out because of one specific trap: a `companion.json` written BEFORE
/// the feature was gated says `shown: true` and knows nothing about `enabled`,
/// which then deserializes to its default of false. Anyone who had the pet
/// open when it was ungated must not have it reappear now that it is off.
pub fn should_reopen(cfg: &CompanionConfig) -> bool {
    cfg.enabled && cfg.shown
}

// ── What it says ────────────────────────────────────────────────────────────

/// What is worth interrupting somebody for.
///
/// **Nothing, most of the time.** This window sits on top of whatever the
/// player is actually doing, so the bar for putting words on it is not "is
/// this true" or "is this interesting" — it is *would they want to stop and
/// act on it*. A rate they can read in the menu bar, a crew they turned on
/// themselves, and their own player id all fail that test.
///
/// So the pet is SILENT unless something needs them. A quiet colony is a
/// character on the desktop and no text at all.
pub fn caption(state: &Value) -> Option<Note> {
    let s = |k: &str| state.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let n = |k: &str| state.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);

    // Work has stopped. Degraded stays in the menu bar: its fallback carries
    // the work and there is nothing for a person to do (Y1 1a, the HUD rule).
    let trouble = s("trouble");
    if !trouble.is_empty() && s("verdict") == "stopped" {
        return Some(Note { text: trouble.to_string(), tone: "bad", door: "health" });
    }
    // Somebody did work for us and has not been paid. Actionable, and the one
    // thing nothing else in the app will nag about.
    let owed = n("owed_base");
    if owed > 0.0 {
        return Some(Note {
            text: format!("{} owed", fmt_alpha(owed)),
            tone: "",
            door: "crewpay",
        });
    }
    None
}

/// The game's own ladder, in the one place Rust needs it here.
fn fmt_alpha(ualpha: f64) -> String {
    crate::mcp::tools::format::format_alpha(ualpha)
}

/// A line on the pet, and what clicking it opens.
#[derive(Debug, Clone, PartialEq)]
pub struct Note {
    pub text: String,
    /// `"bad"` paints it as a warning; empty is ordinary.
    pub tone: &'static str,
    pub door: &'static str,
}

/// The day's α net in the menu bar's words (Y1 note 1): `+140 α today`,
/// `−480 α today`; an em dash until the record has been read, never a zero
/// it has not earned. No hourly rate: the day's α came in waves, so ÷ 24 h
/// would describe a flow that never happened. Pure.
pub fn day_net_words(state: &Value) -> String {
    match state.get("alpha_today").and_then(|v| v.as_f64()) {
        Some(u) => {
            let a = u / 1_000_000.0;
            let sign = if a >= 0.05 { "+" } else if a <= -0.05 { "\u{2212}" } else { "" };
            format!("{sign}{} \u{3b1} today", whole_alpha(a.abs()))
        }
        None => "\u{2014} \u{3b1} today".into(),
    }
}

/// `140`, `1,946`, `1.6`: whole α with thousands separators, one decimal
/// under ten.
fn whole_alpha(a: f64) -> String {
    if a < 10.0 {
        let t = format!("{:.1}", a);
        return t.trim_end_matches('0').trim_end_matches('.').to_string();
    }
    let n = a.round() as u64;
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// The armada's α net over the last 24 h (refined + received − infused −
/// sent out, `viz_day` at Scope Armada), in ualpha: read off the caller's
/// thread every five minutes, `None` until the first read answers.
fn day_alpha_net() -> Option<f64> {
    use std::sync::atomic::{AtomicBool, Ordering};
    static CACHE: OnceLock<Mutex<(f64, Option<f64>)>> = OnceLock::new();
    static RUNNING: AtomicBool = AtomicBool::new(false);
    let cache = CACHE.get_or_init(|| Mutex::new((0.0, None)));
    let now = now_millis();
    let (at, v) = cache.lock().map(|c| *c).unwrap_or((0.0, None));
    if (at == 0.0 || now - at > DAY_NET_EVERY_MS) && !RUNNING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || {
            let read = (|| {
                let conn = crate::mcp::telemetry::read_conn().ok()?;
                let ctx = crate::mcp::viz::Ctx::live(now_millis());
                let d = crate::mcp::viz::day(&conn, &ctx, crate::mcp::viz::Window::H24, &crate::mcp::viz::Scope::Armada).ok()?;
                d.pointer("/totals/alpha_net_ualpha").and_then(|x| x.as_f64())
            })();
            if let Ok(mut c) = cache.lock() {
                *c = (now_millis(), read.or(c.1));
            }
            RUNNING.store(false, Ordering::SeqCst);
        });
    }
    v
}
const DAY_NET_EVERY_MS: f64 = 5.0 * 60_000.0;

/// Gather what the pet draws. One read, pushed; the window never polls.
pub fn state(_app: &tauri::AppHandle) -> Value {
    let player_id = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.player_id.clone())
        .unwrap_or_default();
    // The portrait a player wrote about themselves on chain, from the roster
    // cache that already holds it. `None` draws the placeholder rather than
    // nothing, so the pet has a face before any sweep has run.
    let pfp = crate::mcp::roster_cache::all_rows()
        .into_iter()
        .find(|r| r.player_id == player_id)
        .and_then(|r| r.pfp_attrs);
    // The team's refined Alpha per hour, averaged over the last day, from the
    // rates record (the same figure the Replication card and the HUD readout
    // draw). `None` until five minutes have been observed, and `rate_line` draws an em dash for it —
    // a zero would be a claim the sampler has not yet earned.
    let alpha_ph: Option<f64> = crate::mcp::rates::snapshot()
        .get("alpha_ualpha_h")
        .and_then(|v| v.as_f64());

    let crews = crate::mcp::crew::all();
    let work = crate::mcp::crew_work::get();
    let owed: f64 = crate::mcp::crew_pay::credits()
        .iter()
        .map(|c| c.owed())
        .sum();

    let slow = slow_figures();
    // The machine's one verdict (status.rs): the menu bar's mark and first
    // row, and the pet's caption when work has stopped.
    let st = crate::mcp::status::current();
    let mut v = json!({
        "pfp": pfp,
        "crew_working": work.enabled && crews.iter().any(|c| c.role.grinds()),
        "crew_helped": crate::mcp::crew_work::helped_total(),
        "owed_base": owed,
        "alpha_per_hour": alpha_ph,
        "alpha_today": day_alpha_net(),
        "trouble": trouble_of(&st),
        "verdict": st.verdict.as_str(),
        "at_ms": now_millis(),
        // The menu's rows (option A, proposals/tray-menu.md): the HUD strip
        // in words, from figures the app already holds — no chain read here.
        "needs": crate::mcp::needs_you::last_count(),
        "power_used_pct": crate::mcp::energy_card::last_used_pct(POWER_MAX_AGE_MS),
        "replicants": crate::mcp::auto_replicate::view().get("replicants").and_then(|v| v.as_u64()),
        "replicate_blocked_by": slow.replicate_blocked_by,
        "cluster_in_sync": work.enabled,
        "cluster_to": cluster_target(&crews),
    });
    // The pet reads exactly one thing: whether there is anything to say.
    match caption(&v) {
        Some(note) => {
            v["note"] = json!(note.text);
            v["tone"] = json!(note.tone);
            v["door"] = json!(note.door);
        }
        None => {
            v["note"] = Value::Null;
        }
    }
    v
}

/// A power-used figure older than this is not shown (an em dash instead).
const POWER_MAX_AGE_MS: f64 = 10.0 * 60_000.0;
/// The Orders table is re-read at most this often.
const SLOW_EVERY_MS: f64 = 15_000.0;

#[derive(Clone, Default)]
struct SlowFigures {
    at_ms: f64,
    replicate_blocked_by: Option<String>,
}

/// The figure that costs more than a lock to read, throttled.
fn slow_figures() -> SlowFigures {
    static CACHE: OnceLock<Mutex<SlowFigures>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(SlowFigures::default()));
    let now = now_millis();
    if let Ok(c) = cache.lock() {
        if c.at_ms > 0.0 && now - c.at_ms < SLOW_EVERY_MS {
            return c.clone();
        }
    }
    let replicate_blocked_by = crate::mcp::order_book::rows()
        .into_iter()
        .find(|r| r.id == "replicate" && r.state == "blocked")
        .map(|r| r.blocked_by.unwrap_or_else(|| "power".into()));
    let fresh = SlowFigures {
        at_ms: now,
        replicate_blocked_by,
    };
    if let Ok(mut c) = cache.lock() {
        *c = fresh.clone();
    }
    fresh
}

/// What is wrong with the machine, as its one verdict says it
/// (`System degraded · relay 2`, `System stopped · signer link`), or "" while
/// it is OK. Pure.
pub fn trouble_of(s: &crate::mcp::status::Status) -> String {
    if s.verdict == crate::mcp::status::Verdict::Ok {
        return String::new();
    }
    s.line.clone()
}

/// Whom our machine contributes to, when a working crew has a real name.
fn cluster_target(crews: &[crate::mcp::crew::Crew]) -> Option<String> {
    crews
        .iter()
        .filter(|c| c.role.grinds())
        .map(|c| c.name.trim().to_string())
        .find(|n| !n.is_empty() && n != "My guild")
}

/// Push the current state to the pet, if it is on screen.
pub fn push(app: &tauri::AppHandle) {
    // The menu bar is updated whether or not the pet is on screen: it is the
    // readout for people who never open the window.
    refresh_tray(app);
    refresh_tray_labels(app);
    if !is_open(app) {
        return;
    }
    let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::Companion(state(app)));
}

// ── Commands ────────────────────────────────────────────────────────────────

#[tauri::command(async)]
pub fn companion_toggle(app: tauri::AppHandle) -> Result<Value, String> {
    // `show` refuses too; this is here so the ⌘K word says the same thing the
    // menu bar does by saying nothing — one message, not a window that opens
    // and then cannot be used.
    if !is_enabled() {
        return Err("the companion is switched off".into());
    }
    if is_open(&app) {
        hide(&app);
        return Ok(json!({ "open": false }));
    }
    show(&app)?;
    Ok(json!({ "open": true }))
}

/// Put it away. The pet's own close control, and the Escape key.
///
/// A window that floats over everything MUST have a way out that does not
/// require finding another window first. `companion_toggle` needs somewhere to
/// be typed; this needs only the thing you are already looking at.
#[tauri::command(async)]
pub fn companion_dismiss(app: tauri::AppHandle) -> Result<Value, String> {
    hide(&app);
    Ok(json!({ "open": false }))
}

/// Let the player move it.
///
/// `data-tauri-drag-region` cannot do this job here. Tauri's injected handler
/// tests `e.target.getAttribute('data-tauri-drag-region')` — the EXACT target,
/// with no walk up the tree — and the portrait's drag surface is a `<div>` full
/// of `<img>` layers, so the target is always one of the images and the
/// attribute is never found. The region was dead by construction: the window
/// was pinned to wherever it first opened.
///
/// Asking the window to drag itself works whatever the children are.
#[tauri::command(async)]
pub fn companion_drag(window: tauri::WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn companion_state(app: tauri::AppHandle) -> Result<Value, String> {
    Ok(state(&app))
}

/// The pet's doors open windows; it never acts itself.
#[tauri::command(async)]
pub fn companion_open(app: tauri::AppHandle, what: String) -> Result<Value, String> {
    match what.as_str() {
        "board" => {
            crate::mcp::command_windows::open_console_window(app.clone(), None)?;
        }
        "health" => {
            crate::mcp::command_windows::open_console_workspace(app.clone(), "lab/network/history".into())?;
        }
        // The Crew and Bounty cards became the Cluster appliance.
        "crew" | "crewpay" | "cluster" => {
            crate::mcp::command_windows::mcp_appliance_window(app.clone(), "cluster".into())?;
        }
        _ => return Err(format!("{what} is not something the companion opens")),
    }
    Ok(json!({ "ok": true }))
}


// ── The menu bar ────────────────────────────────────────────────────────────
//
// A line of text in the menu bar is the cheapest possible always-on readout:
// no window, no pixels of the player's screen, and it survives having every
// Structs window closed. droidsh's reads `+95 α / h · ↗` while its crew is
// working and `· !` when something needs a person, and that single character
// is the whole notification layer — which is the one place their design is
// thin, and the reason a failure can go unnoticed there.
//
// What is here is the readout. It says what is true and opens the windows that
// can act; like the pet, it decides nothing.

use std::sync::{Mutex, OnceLock};
use tauri::tray::TrayIcon;

static TRAY: OnceLock<Mutex<Option<TrayIcon>>> = OnceLock::new();

fn tray_slot() -> &'static Mutex<Option<TrayIcon>> {
    TRAY.get_or_init(|| Mutex::new(None))
}

/// The menu-bar line for a state. Pure, so the wording is testable (Y1
/// note 1): the verdict word, then the day's α net, `Degraded · +140 α
/// today`; while the verdict is OK the title is the net alone. The menu's
/// first row carries the verdict's parts and Needs you its count, so the
/// title adds no mark.
pub fn tray_title(state: &Value) -> String {
    let net = day_net_words(state);
    match state.get("verdict").and_then(|v| v.as_str()) {
        Some("degraded") => format!(" Degraded \u{b7} {net}"),
        Some("stopped") => format!(" Stopped \u{b7} {net}"),
        _ => format!(" {net}"),
    }
}

/// The words of the menu's live rows (option A: the HUD strip in words). Pure.
/// A figure the app has not read is an em dash, never a zero.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct TrayRows {
    /// `System degraded · ‹parts›` / `System stopped · ‹parts›`, only while
    /// the verdict is not OK.
    pub trouble: Option<String>,
    pub needs: String,
    pub power: String,
    pub replicants: String,
    pub cluster: String,
}

pub fn tray_rows(state: &Value) -> TrayRows {
    let trouble = state.get("trouble").and_then(|v| v.as_str()).unwrap_or("");
    let needs = match state.get("needs").and_then(|v| v.as_u64()) {
        Some(0) => "Nothing needs you".to_string(),
        Some(n) => format!("Needs you · {n}"),
        None => "Needs you · \u{2014}".to_string(),
    };
    let power = match state.get("power_used_pct").and_then(|v| v.as_u64()) {
        Some(p) => format!("Power used {p}%"),
        None => "Power used \u{2014}".to_string(),
    };
    let mut replicants = match state.get("replicants").and_then(|v| v.as_u64()) {
        Some(n) => format!("Replicants {}", group(n)),
        None => "Replicants \u{2014}".to_string(),
    };
    if let Some(by) = state.get("replicate_blocked_by").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        replicants.push_str(&format!(" \u{b7} blocked by {by}"));
    }
    let in_sync = state.get("cluster_in_sync").and_then(|v| v.as_bool()).unwrap_or(false);
    let mut cluster = if in_sync { "Cluster in sync".to_string() } else { "Cluster me".to_string() };
    if in_sync {
        if let Some(to) = state.get("cluster_to").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
            cluster.push_str(&format!(" \u{b7} to {to}"));
        }
    }
    TrayRows {
        trouble: (!trouble.is_empty()).then(|| trouble.to_string()),
        needs,
        power,
        replicants,
        cluster,
    }
}

/// `412` · `1,204`: the HUD's en-US grouping.
fn group(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

/// Put the tray in the menu bar. Called once, at startup.
pub fn install_tray(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::TrayIconBuilder;

    /* Option A (proposals/tray-menu.md): the HUD strip in words. Each live
     * row opens what the HUD chip opens; refresh_tray rewrites their text. */
    let rows = tray_rows(&state(app));
    let item = |id: &str, text: &str, accel: Option<&str>| {
        MenuItem::with_id(app, id, text, true, accel).map_err(|e| e.to_string())
    };
    let trouble = item("tray_trouble", rows.trouble.as_deref().unwrap_or("System degraded"), None)?;
    let needs = item("tray_needs", &rows.needs, Some("CmdOrCtrl+K"))?;
    let power = item("tray_power", &rows.power, None)?;
    let replicants = item("tray_replicate", &rows.replicants, None)?;
    let cluster = item("tray_cluster", &rows.cluster, None)?;
    let open_board = item("tray_board", "Open Console", None)?;   // P6-S: N6
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit = PredefinedMenuItem::quit(app, Some("Quit Structs")).map_err(|e| e.to_string())?;

    /* The pet's entry is BUILT ONLY WHEN THE FEATURE IS ON.
     *
     * Not disabled, not greyed, not renamed — absent. A greyed-out item still
     * tells everyone there is a thing here they cannot have, and a live one
     * that opens a window you then cannot drag or use is exactly what this
     * gate exists to prevent. Off means there is no door.
     */
    let toggle_pet = if is_enabled() {
        Some(
            MenuItem::with_id(app, "tray_pet", TRAY_SHOW, true, None::<&str>)
                .map_err(|e| e.to_string())?,
        )
    } else {
        None
    };
    let mut items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = Vec::new();
    // The trouble row exists only while something is broken (no greyed
    // placeholder): refresh_tray inserts and removes it.
    if rows.trouble.is_some() {
        items.push(&trouble);
    }
    items.extend([
        &needs as &dyn tauri::menu::IsMenuItem<tauri::Wry>,
        &sep1, &power, &replicants, &cluster, &sep2, &open_board,
    ]);
    if let Some(item) = toggle_pet.as_ref() {
        items.push(item);
    }
    items.push(&sep);
    items.push(&quit);
    let menu = Menu::with_items(app, &items).map_err(|e| e.to_string())?;

    let tray = TrayIconBuilder::with_id("structs")
        .icon(app.default_window_icon().cloned().ok_or("no app icon")?)
        // The icon alone would be a decoration. The title is the readout.
        .icon_as_template(true)
        .title(" Structs")
        .menu(&menu)
        // A left click is for the menu here as well: there is no popover of
        // our own, and a click that appears to do nothing is worse than a
        // menu that repeats what the windows offer.
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray_board" => {
                let _ = companion_open(app.clone(), "board".into());
            }
            "tray_trouble" => {
                let _ = companion_open(app.clone(), "health".into());
            }
            "tray_needs" => {
                let _ = crate::mcp::command_windows::mcp_palette_overlay(app.clone(), true);
            }
            "tray_power" | "tray_replicate" | "tray_cluster" => {
                let kind = event.id().as_ref().trim_start_matches("tray_").to_string();
                let _ = crate::mcp::command_windows::mcp_appliance_window(app.clone(), kind);
            }
            "tray_pet" => {
                if is_open(app) {
                    hide(app);
                } else {
                    let _ = show(app);
                }
                // A menu item that still says "Show" after showing it is a
                // menu item nobody trusts to hide anything.
                refresh_tray_labels(app);
            }
            _ => {}
        })
        .build(app)
        .map_err(|e| e.to_string())?;

    if let Ok(mut slot) = tray_slot().lock() {
        // Dropping the previous TrayIcon removes it from the menu bar. Without
        // this, toggling the feature would leave a second icon behind.
        *slot = Some(tray);
    }
    if let Ok(mut slot) = pet_item_slot().lock() {
        *slot = toggle_pet;
    }
    if let Ok(mut slot) = rows_slot().lock() {
        *slot = Some(TrayMenu { menu, trouble, needs, power, replicants, cluster, shown: rows });
    }
    refresh_tray_labels(app);
    Ok(())
}

/// The live rows, kept so their text can change without rebuilding the tray.
struct TrayMenu {
    menu: tauri::menu::Menu<tauri::Wry>,
    trouble: tauri::menu::MenuItem<tauri::Wry>,
    needs: tauri::menu::MenuItem<tauri::Wry>,
    power: tauri::menu::MenuItem<tauri::Wry>,
    replicants: tauri::menu::MenuItem<tauri::Wry>,
    cluster: tauri::menu::MenuItem<tauri::Wry>,
    /// What the rows say now; a row is rewritten only when its words change.
    shown: TrayRows,
}

fn rows_slot() -> &'static Mutex<Option<TrayMenu>> {
    static ROWS: OnceLock<Mutex<Option<TrayMenu>>> = OnceLock::new();
    ROWS.get_or_init(|| Mutex::new(None))
}

/// Rewrite the rows whose words changed (each `set_text` is a main-thread hop).
fn refresh_rows(rows: TrayRows) {
    let Ok(mut slot) = rows_slot().lock() else { return };
    let Some(m) = slot.as_mut() else { return };
    if m.shown == rows {
        return;
    }
    for (item, now, was) in [
        (&m.needs, &rows.needs, &m.shown.needs),
        (&m.power, &rows.power, &m.shown.power),
        (&m.replicants, &rows.replicants, &m.shown.replicants),
        (&m.cluster, &rows.cluster, &m.shown.cluster),
    ] {
        if now != was {
            let _ = item.set_text(now);
        }
    }
    match (&rows.trouble, &m.shown.trouble) {
        (Some(t), None) => {
            let _ = m.trouble.set_text(t);
            let _ = m.menu.insert(&m.trouble, 0);
        }
        (None, Some(_)) => {
            let _ = m.menu.remove(&m.trouble);
        }
        (Some(t), Some(was)) if t != was => {
            let _ = m.trouble.set_text(t);
        }
        _ => {}
    }
    m.shown = rows;
}

const TRAY_SHOW: &str = "Show the companion";
const TRAY_HIDE: &str = "Hide the companion";

static PET_ITEM: OnceLock<Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>> = OnceLock::new();

fn pet_item_slot() -> &'static Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>> {
    PET_ITEM.get_or_init(|| Mutex::new(None))
}

/// Make the menu say what the click will do.
pub fn refresh_tray_labels(app: &tauri::AppHandle) {
    let text = if is_open(app) { TRAY_HIDE } else { TRAY_SHOW };
    if let Ok(slot) = pet_item_slot().lock() {
        if let Some(item) = slot.as_ref() {
            let _ = item.set_text(text);
        }
    }
}

/// Update the menu-bar line. Cheap enough to call on every tick; skipped when
/// the text has not changed, because a tray update is a main-thread hop.
pub fn refresh_tray(app: &tauri::AppHandle) {
    static LAST: OnceLock<Mutex<String>> = OnceLock::new();
    let st = state(app);
    refresh_rows(tray_rows(&st));
    let title = tray_title(&st);
    let last = LAST.get_or_init(|| Mutex::new(String::new()));
    if let Ok(mut l) = last.lock() {
        if *l == title {
            return;
        }
        *l = title.clone();
    }
    if let Ok(slot) = tray_slot().lock() {
        if let Some(t) = slot.as_ref() {
            let _ = t.set_title(Some(title));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The rule the whole window rests on. Everything the first version
    /// showed — a rate, a Goal/Work toggle, the player's own id — was true
    /// and none of it was worth interrupting anyone for.
    #[test]
    fn a_quiet_colony_says_nothing() {
        assert_eq!(caption(&json!({})), None);
        // A crew doing exactly what it was told to do is not news.
        assert_eq!(caption(&json!({ "crew_working": true, "crew_helped": 12 })), None);
        // Nor is a rate: that is the menu bar's job.
        assert_eq!(caption(&json!({ "alpha_per_hour": 95_000_000.0 })), None);
    }

    #[test]
    fn stopped_work_gets_words() {
        let n = caption(&json!({ "trouble": "System stopped \u{b7} signer link", "verdict": "stopped" })).unwrap();
        assert_eq!(n.text, "System stopped \u{b7} signer link");
        assert_eq!(n.tone, "bad");
        assert_eq!(n.door, "health");
        assert!(crate::mcp::command_windows::console_route("lab/network/history").is_ok());
        // Degraded keeps the desktop calm: the fallback carries the work.
        assert_eq!(caption(&json!({ "trouble": "System degraded \u{b7} relay 2", "verdict": "degraded" })), None);
    }

    /// The one thing nothing else in the app nags about.
    #[test]
    fn an_unpaid_helper_gets_words() {
        let n = caption(&json!({ "owed_base": 900.0 })).unwrap();
        assert!(n.text.ends_with(" owed"), "{}", n.text);
        assert_eq!(n.tone, "");
        assert_eq!(n.door, "crewpay");
    }

    #[test]
    fn a_problem_outranks_a_debt() {
        let n = caption(&json!({ "trouble": "System stopped \u{b7} signer link", "verdict": "stopped", "owed_base": 900.0 })).unwrap();
        assert_eq!(n.tone, "bad");
    }

    /// The menu bar keeps the continuous readout, and keeps the honesty rule
    /// with it: a figure this app has not confirmed is an em dash, never a
    /// zero. A zero is a claim.
    #[test]
    fn the_menu_bar_does_not_invent_a_net() {
        assert!(tray_title(&json!({})).contains("\u{2014}"));
        assert!(!tray_title(&json!({})).contains('0'));
    }

    #[test]
    fn a_read_net_is_the_days_alpha_in_the_menu_bar() {
        assert_eq!(tray_title(&json!({ "alpha_today": 140_000_000.0 })).trim(), "+140 \u{3b1} today");
        assert_eq!(tray_title(&json!({ "alpha_today": -480_000_000.0 })).trim(), "\u{2212}480 \u{3b1} today");
        assert_eq!(tray_title(&json!({ "alpha_today": 1_946_400_000.0 })).trim(), "+1,946 \u{3b1} today");
        assert_eq!(tray_title(&json!({ "alpha_today": 1_600_000.0 })).trim(), "+1.6 \u{3b1} today");
        assert_eq!(tray_title(&json!({ "alpha_today": 0.0 })).trim(), "0 \u{3b1} today");
        assert!(!tray_title(&json!({ "alpha_per_hour": 95_000_000.0 })).contains("/ h"), "no hourly rate");
    }

    /// Y1 note 1: the verdict word leads the title only while it is not OK;
    /// the needs count and contributing hash power are not marks (the
    /// menu's rows say them).
    #[test]
    fn the_menu_bar_leads_with_the_verdict_only_when_not_ok() {
        let idle = tray_title(&json!({ "alpha_today": 140_000_000.0 }));
        let working = tray_title(&json!({ "alpha_today": 140_000_000.0, "crew_working": true }));
        let three = tray_title(&json!({ "alpha_today": 140_000_000.0, "needs": 3, "verdict": "ok" }));
        let bad = tray_title(&json!({ "alpha_today": 140_000_000.0, "verdict": "stopped", "trouble": "System stopped \u{b7} signer link", "needs": 3 }));
        assert_eq!(working, idle, "contributing is not a mark");
        assert_eq!(three, idle, "the count is the menu's row, not the title's");
        assert_eq!(bad.trim(), "Stopped \u{b7} +140 \u{3b1} today");
        assert!(!bad.contains('!'));
    }

    /// Option A's rows: the HUD strip in words. A figure not read is an em
    /// dash, never a zero.
    #[test]
    fn the_rows_draw_an_em_dash_for_a_figure_not_read() {
        let r = tray_rows(&json!({}));
        assert_eq!(r.needs, "Needs you \u{b7} \u{2014}");
        assert_eq!(r.power, "Power used \u{2014}");
        assert_eq!(r.replicants, "Replicants \u{2014}");
        assert_eq!(r.cluster, "Cluster me");
        assert_eq!(r.trouble, None);
        assert!(![&r.needs, &r.power, &r.replicants].iter().any(|s| s.contains('0')));
    }

    #[test]
    fn the_rows_say_what_the_hud_says() {
        let r = tray_rows(&json!({
            "needs": 3, "power_used_pct": 92, "replicants": 1204,
            "replicate_blocked_by": "power", "cluster_in_sync": true, "cluster_to": "Orbital Hydro",
        }));
        assert_eq!(r.needs, "Needs you \u{b7} 3");
        assert_eq!(r.power, "Power used 92%");
        assert_eq!(r.replicants, "Replicants 1,204 \u{b7} blocked by power");
        assert_eq!(r.cluster, "Cluster in sync \u{b7} to Orbital Hydro");
        let calm = tray_rows(&json!({ "needs": 0, "replicants": 412, "cluster_in_sync": true }));
        assert_eq!(calm.needs, "Nothing needs you");
        assert_eq!(calm.replicants, "Replicants 412");
        assert_eq!(calm.cluster, "Cluster in sync");
        // "me" names no target, even if one is configured.
        assert_eq!(tray_rows(&json!({ "cluster_to": "Orbital Hydro" })).cluster, "Cluster me");
    }

    #[test]
    fn a_trouble_row_only_while_something_is_broken() {
        assert_eq!(tray_rows(&json!({ "trouble": "" })).trouble, None);
        assert_eq!(
            tray_rows(&json!({ "trouble": "System degraded \u{b7} relay 2" })).trouble.as_deref(),
            Some("System degraded \u{b7} relay 2")
        );
    }

    /// Trouble is the one verdict's sentence, and only while it is not OK
    /// (the Degraded and Stopped cases are `status::tests`').
    #[test]
    fn trouble_is_empty_while_the_verdict_is_ok() {
        let ok = crate::mcp::status::verdict_of(Vec::new(), 0.0);
        assert_eq!(ok.line, "System OK");
        assert_eq!(trouble_of(&ok), "");
    }

    #[test]
    fn counts_group_like_the_hud() {
        assert_eq!(group(0), "0");
        assert_eq!(group(412), "412");
        assert_eq!(group(1204), "1,204");
        assert_eq!(group(1234567), "1,234,567");
    }

    #[test]
    fn the_companion_is_off_until_it_is_opened() {
        assert!(!CompanionConfig::default().shown);
    }

    /// The whole feature is gated, and the gate defaults closed.
    #[test]
    fn the_companion_is_switched_off_by_default() {
        assert!(!CompanionConfig::default().enabled);
    }

    /// A config written before the gate existed says `shown: true` and nothing
    /// about `enabled`, which defaults to false. That pet must stay down.
    #[test]
    fn a_config_from_before_the_gate_does_not_reopen_the_pet() {
        let legacy: CompanionConfig = serde_json::from_str(r#"{"shown":true}"#).unwrap();
        assert!(legacy.shown, "the old field is still read");
        assert!(!should_reopen(&legacy), "but it is not enough on its own");

        let on = CompanionConfig { enabled: true, shown: true };
        assert!(should_reopen(&on));
        let off_screen = CompanionConfig { enabled: true, shown: false };
        assert!(!should_reopen(&off_screen));
    }
}
