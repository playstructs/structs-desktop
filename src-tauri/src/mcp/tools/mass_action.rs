//! Fleet mass actions — the Team Ops dashboard's "act on many players at
//! once" pipeline: Sweep Alpha, Launch Players, Set Role, Force Scans.
//!
//! Safety model (user chose one-click, no confirm modal):
//! * `require_trusted` — never from a window that shows other players' content.
//! * **Ambient dry-run** — the UI continuously shows the computed plan ON the
//!   button ("Sweep 14 selected · ~340α"); executing echoes that exact plan
//!   back and each entry is re-validated against the fresh roster before
//!   signing (stale rows are skipped, not re-planned).
//! * One job at a time (`JOB_RUNNING`), every tx through `tx_retry` (ledgered,
//!   sequence-mismatch-only retry), every outcome in the event feed, progress
//!   streamed to the window, roster re-swept afterward.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::telemetry::{tlog, Sev};
use crate::mcp::tools::board_pages::require_trusted;
use crate::mcp::virtual_players::{self, VPlayerRole, REGISTRY};
use crate::mcp::{feed, loop_util, roster_cache, tx_retry};

/// Sweep sign fan-out: stay well under the vplayer bridge SIGN_GATE (8) so a
/// sweep never starves the auto-loops of signing slots.
const SWEEP_CONCURRENCY: usize = 4;
/// Launch is signup-bound (~up to 180s per player); two in flight is plenty.
const LAUNCH_CONCURRENCY: usize = 2;

#[derive(Debug, Deserialize)]
pub struct MassActionRequest {
    /// "sweep_alpha" | "launch_players" | "set_role" | "force_scan"
    pub action: String,
    /// "dry_run" | "execute"
    pub mode: String,
    /// Explicit player_id targets (Fleet selection); None = filter-derived.
    #[serde(default)]
    pub players: Option<Vec<String>>,
    #[serde(default)]
    pub args: Value,
    /// sweep_alpha execute: the echoed dry-run plan (what the button showed).
    #[serde(default)]
    pub plan: Option<Vec<PlanEntry>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanEntry {
    pub player_id: String,
    pub index: u32,
    pub name: String,
    /// Stringified integer ualpha — MsgVaultSend amount format.
    pub amount_ualpha: String,
    pub alpha_before: f64,
}

/// One mass job at a time, fleet-wide.
static JOB_RUNNING: AtomicBool = AtomicBool::new(false);

/// The most recent manual sweep in this desktop session. Its worker owns the
/// report, so closing a console window cannot interrupt collection.
#[derive(Serialize)]
pub(crate) struct SweepRun {
    job_id: String,
    to_owner_id: String,
    started_ms: f64,
    scope: &'static str,
    total: usize,
    ok: usize,
    failed_players: Vec<Value>,
    skipped_players: Vec<String>,
    swept_alpha: f64,
    finished: bool,
}

static LATEST_SWEEP: Mutex<Option<Arc<Mutex<SweepRun>>>> = Mutex::new(None);

pub(crate) fn latest_sweep(operator: &str) -> Result<Value, String> {
    let state = crate::game_state::GAME_STATE.read().map_err(|_| "Account unavailable")?;
    if state.player_id.as_deref() != Some(operator) {
        return Err("Active account changed. Reopen Armada.".into());
    }
    let latest = LATEST_SWEEP.lock().unwrap_or_else(|e| e.into_inner());
    let Some(run) = latest.as_ref() else { return Ok(Value::Null) };
    let run = run.lock().unwrap_or_else(|e| e.into_inner());
    Ok(if run.to_owner_id == operator { json!(&*run) } else { Value::Null })
}

#[tauri::command]
pub async fn mcp_latest_sweep(window: tauri::WebviewWindow, operator: String) -> Result<Value, String> {
    require_trusted(&window)?;
    latest_sweep(&operator)
}

#[tauri::command]
pub async fn mcp_mass_action(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    request: MassActionRequest,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_mass_action_impl(app, request).await
}

/// Body of `mcp_mass_action` — native path enters via the require_trusted
/// wrapper; the token-authenticated web dashboard calls this directly. The
/// JOB_RUNNING single-job gate and all audit/ledger lines live in the per-
/// action fns, shared by both paths.
pub async fn mcp_mass_action_impl(
    app: tauri::AppHandle,
    request: MassActionRequest,
) -> Result<Value, String> {
    match request.action.as_str() {
        "sweep_alpha" => sweep_alpha(app, request).await,
        "launch_players" => launch_players(app, request).await,
        "set_role" => set_role(app, request),
        "force_scan" => force_scan(app, request),
        other => Err(format!(
            "unknown mass action '{other}'. Available: sweep_alpha, launch_players, set_role, force_scan"
        )),
    }
}

// ── Sweep Alpha ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Copy)]
pub struct SweepArgs {
    pub keep_reserve_alpha: f64,
    pub min_send_alpha: f64,
    pub min_charge: u64,
    pub include_bait: bool,
    pub respect_behaviour: bool,
}

fn sweep_args(v: &Value) -> SweepArgs {
    SweepArgs {
        keep_reserve_alpha: v.get("keep_reserve").and_then(|x| x.as_f64()).unwrap_or(0.0),
        min_send_alpha: v.get("min_send").and_then(|x| x.as_f64()).unwrap_or(1.0),
        min_charge: v.get("min_charge").and_then(|x| x.as_u64()).unwrap_or(8),
        respect_behaviour: v.get("respect_behaviour") == Some(&Value::Bool(true)),
        include_bait: v.get("include_bait").and_then(|x| x.as_bool()).unwrap_or(false),
    }
}

/// Pure plan builder over roster rows — unit-tested. Returns (entries, skipped).
/// Shared with `auto_sweep`: the loop and the manual button must agree exactly
/// on who is eligible and how much leaves each player.
pub(crate) fn build_sweep_plan(
    rows: &[roster_cache::RosterRow],
    selection: Option<&Vec<String>>,
    a: SweepArgs,
) -> (Vec<PlanEntry>, Vec<Value>) {
    let mut entries = Vec::new();
    let mut skipped = Vec::new();
    let selected: Option<std::collections::HashSet<&str>> = selection.map(|ids| ids.iter().map(String::as_str).collect());
    for r in rows {
        let Some(index) = r.index else { continue };
        if selected.as_ref().is_some_and(|ids| !ids.contains(r.player_id.as_str())) {
            continue;
        }
        if (selected.is_none() || a.respect_behaviour)
            && !crate::mcp::profile::capabilities_for(&r.player_id, &r.role).sweeps_alpha
            && !(a.include_bait && r.role == "bait")
        {
            if selected.is_some() {
                skipped.push(json!({ "player_id":r.player_id, "name":r.name, "reason":"Sweep disabled by Behaviour" }));
            }
            continue;
        }
        let mut skip = |reason: &str| {
            skipped.push(json!({ "player_id": r.player_id, "name": r.name, "reason": reason }));
        };
        if r.err.is_some() {
            skip("stale row (last read failed)");
            continue;
        }
        let have = crate::mcp::types::Ualpha::from_f64(r.alpha_ualpha);
        let send_alpha = have.to_alpha().get() - a.keep_reserve_alpha;
        if send_alpha < a.min_send_alpha {
            skip("below reserve/min-send");
            continue;
        }
        if r.charge < a.min_charge {
            skip("low charge");
            continue;
        }
        // Floored base units: the send is never more than the plan showed.
        let amount = crate::mcp::types::Alpha::new(send_alpha).floor_to_ualpha();
        if amount.get() == 0 {
            skip("no Alpha available");
            continue;
        }
        entries.push(PlanEntry {
            player_id: r.player_id.clone(),
            index,
            name: r.name.clone(),
            amount_ualpha: amount.to_amount_string(),
            alpha_before: have.to_alpha().get(),
        });
    }
    (entries, skipped)
}

// NOTE: the old `primary_send_target()` (destination = locally synced
// wallet_address) was removed deliberately: that address is the SIGNING key,
// which on a second-device install is not where the player's balance lives.
// Since v0.22 the destination is the primary's vault, named by owner id
// (`send_guard::verified_primary_owner()`).

/// A mass act's line: by whoever asked for it (read before its job was
/// spawned), about `subject`, a notice.
pub(crate) fn armada_line(by: feed::Actor, words: String, subject: feed::Ref) -> feed::FeedLine {
    let mut l = feed::FeedLine::new(by, words).about(subject).sev(feed::Severity::Notice);
    l.actor = by;
    l
}

async fn sweep_alpha(app: tauri::AppHandle, request: MassActionRequest) -> Result<Value, String> {
    // Read before the job leaves this call's scope (a spawned task is YOU's).
    let by = feed::acting_actor();
    let a = sweep_args(&request.args);
    // v0.22: vault→vault by owner id; the primary verified to exist on chain.
    let to_owner = crate::mcp::send_guard::verified_primary_owner().await?;
    if let Some(expected) = request.args.get("to_owner_id") {
        if expected.as_str() != Some(&to_owner) {
            return Err("Sweep destination changed. Review again.".into());
        }
    }
    let rows = roster_cache::all_rows();
    let (entries, skipped) = build_sweep_plan(&rows, request.players.as_ref(), a);
    if request.mode == "dry_run" {
        return Ok(json!({
            "mode": "dry_run",
            "entries": entries,
            "respect_behaviour": a.respect_behaviour,
            "total_alpha": sweep_total(&entries),
            "skipped": skipped,
            "to_owner_id": to_owner,
            "roster_age_ms": now_millis() - roster_cache::refreshed_at_ms(),
            "note": "sending resets each sender's charge",
        }));
    }

    // execute — the plan echo is required: we sign EXACTLY what the UI showed,
    // minus entries the fresh roster no longer supports.
    let plan = request.plan.ok_or(
        "execute requires the dry-run plan (the UI echoes what its button displayed)",
    )?;
    if plan.is_empty() {
        return Err("empty plan — nothing to sweep".into());
    }
    if JOB_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("another mass job is already running".into());
    }
    let (accepted, skipped_players) = reviewed_entries(plan, entries);
    let stale = skipped_players.len();
    if accepted.is_empty() {
        JOB_RUNNING.store(false, Ordering::SeqCst);
        return Err(format!("plan is fully stale ({stale} entries) — refresh the roster and retry"));
    }

    let job_id = format!("sweep-{}", now_millis() as u64);
    let total = accepted.len();
    let total_alpha = sweep_total(&accepted);
    feed::report(armada_line(by, format!("started a sweep of ~{} from {} player(s) to you", crate::mcp::tools::format::format_alpha_whole(total_alpha), total), feed::Ref::player(&to_owner)));

    let run = Arc::new(Mutex::new(SweepRun {
        job_id: job_id.clone(), to_owner_id: to_owner.clone(), started_ms: now_millis(),
        scope: if request.players.is_none() { "armada" } else if a.respect_behaviour { "filtered" } else { "selected" },
        total, ok: 0, failed_players: Vec::new(), skipped_players: skipped_players.clone(),
        swept_alpha: 0.0, finished: false,
    }));
    *LATEST_SWEEP.lock().unwrap_or_else(|e| e.into_inner()) = Some(run.clone());
    tauri::async_runtime::spawn(async move {
        let workers = run.clone();
        let app_c = app.clone();
        let destination = to_owner.clone();
        loop_util::for_each_player_concurrent(accepted, SWEEP_CONCURRENCY, move |e| {
            let app = app_c.clone();
            let to = destination.clone();
            let run = workers.clone();
            async move {
                let payload = if owns_sweep_source(&to, &e) {
                    crate::mcp::send_guard::vault_send_payload(&e.player_id, &to, "ualpha", &e.amount_ualpha)
                } else {
                    Err(format!("{} is no longer held by this account", e.player_id))
                };
                let outcome = match payload {
                    Err(err) => Err(("preflight", err)),
                    Ok(payload) => tx_retry::sign_with_retry(
                        &app, e.index, "/structs.structs.MsgVaultSend", payload, &format!("sweep:{}", e.player_id),
                    ).await.map(|_| ()).map_err(|err| ("submit", err)),
                };
                let progress = {
                    let mut report = run.lock().unwrap_or_else(|e| e.into_inner());
                    match outcome {
                        Ok(()) => {
                            report.ok += 1;
                            report.swept_alpha += crate::mcp::types::Ualpha::new(e.amount_ualpha.parse().unwrap_or(0)).to_alpha().get();
                        }
                        Err((stage, err)) => {
                            tlog("sweep", Sev::Warn, format!("{} {stage}: {err}", e.player_id));
                            report.failed_players.push(json!({"player_id":e.player_id, "name":e.name, "stage":stage, "reason":err}));
                        }
                    }
                    let failed = report.failed_players.len();
                    let done = report.ok + failed;
                    (done % 5 == 0 || done == total).then(|| json!({
                        "job_id":report.job_id, "action":"sweep_alpha", "total":total,
                        "done":done, "ok":report.ok, "failed":failed,
                    }))
                };
                if let Some(event) = progress {
                    crate::mcp::web_board::emit_board(&app, "board-mass-progress", event);
                }
            }
        }).await;
        let (ok, failed, swept, event) = {
            let mut report = run.lock().unwrap_or_else(|e| e.into_inner());
            report.finished = true;
            let failed = report.failed_players.len();
            (report.ok, failed, report.swept_alpha, json!({
                "job_id":report.job_id, "action":"sweep_alpha", "ok":report.ok,
                "failed":failed, "total":total, "swept_alpha":report.swept_alpha, "failed_players":report.failed_players,
            }))
        };
        feed::report(armada_line(by, format!("swept {} to you · {} of {} sent{}",
            crate::mcp::tools::format::format_alpha_whole(swept), ok, total,
            if failed > 0 { format!(" · {failed} failed") } else { String::new() }
        ), feed::Ref::player(&to_owner)));
        crate::mcp::web_board::emit_board(&app, "board-mass-done", event);
        JOB_RUNNING.store(false, Ordering::SeqCst);
        roster_cache::trigger_sweep(app, 0.0);
    });

    Ok(json!({ "mode": "execute", "job_id": job_id, "accepted": total, "skipped_stale": stale, "skipped_players": skipped_players }))
}

fn owns_sweep_source(owner: &str, entry: &PlanEntry) -> bool {
    let active = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone());
    if active.as_deref() != Some(owner) || entry.player_id == owner || entry.index == 0 {
        return false;
    }
    let reg = REGISTRY.read().unwrap_or_else(|e| e.into_inner());
    reg.owner.as_deref() == Some(owner) && reg.players.iter().any(|p|
        p.index == entry.index && p.player_id.as_ref() == Some(&entry.player_id) && !p.address.is_empty())
}

fn sweep_total(entries: &[PlanEntry]) -> f64 {
    entries.iter().map(|e| crate::mcp::types::Ualpha::new(e.amount_ualpha.parse().unwrap_or(0)).to_alpha().get()).sum()
}

// Keep the reviewed amount when a balance grows. A depleted reserve, lost charge,
// duplicate sender or changed signing identity makes that entry ineligible.
fn reviewed_entries(plan: Vec<PlanEntry>, current: Vec<PlanEntry>) -> (Vec<PlanEntry>, Vec<String>) {
    let mut eligible: std::collections::HashMap<_, _> = current.into_iter()
        .map(|e| (e.player_id.clone(), e)).collect();
    let mut accepted = Vec::new();
    let mut skipped = Vec::new();
    for e in plan {
        let amount = e.amount_ualpha.parse::<u128>().ok().filter(|&a| a > 0);
        let available = eligible.remove(&e.player_id)
            .filter(|fresh| e.index > 0 && fresh.index == e.index)
            .and_then(|fresh| fresh.amount_ualpha.parse::<u128>().ok());
        if amount.zip(available).is_some_and(|(send, max)| send <= max) {
            accepted.push(e);
        } else {
            skipped.push(e.player_id);
        }
    }
    (accepted, skipped)
}

// ── Launch Players ───────────────────────────────────────────────────────────

async fn launch_players(app: tauri::AppHandle, request: MassActionRequest) -> Result<Value, String> {
    let by = feed::acting_actor();
    let count = request.args.get("count").and_then(|v| v.as_u64()).unwrap_or(1).clamp(1, 50) as usize;
    let role = request
        .args
        .get("role")
        .and_then(|v| v.as_str())
        .and_then(VPlayerRole::parse)
        .unwrap_or_default();
    // No `name_prefix` means generated names (`Dave-Thompson`, `ONYX-7734`);
    // an explicit one is the operator's own scheme and opts the batch out of
    // the rename heal entirely.
    let prefix = request
        .args
        .get("name_prefix")
        .and_then(|v| v.as_str())
        .map(str::to_string);

    // Substation-dilution estimate — the "what does launching N do to everyone's
    // power share" preview the button shows live as the count changes.
    let guild_id = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.guild_id.clone())
        .unwrap_or(None)
        .filter(|s| !s.is_empty())
        .ok_or("no guild synced yet")?;
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let gp = crate::mcp::guild_power::resolve_guild_power(&client, &guild_id).await?;
    let available = gp.available();
    let n_now = gp.sub_connection_count.max(1) as f64;
    let per_conn_now = available / n_now;
    let per_conn_after = available / (n_now + count as f64);
    let min_draw = crate::mcp::guild_power::MIN_PLAYER_DRAW_MW;
    let power_ok = gp.sub_capacity <= 0.0 || per_conn_after >= min_draw;

    if request.mode == "dry_run" {
        return Ok(json!({
            "mode": "dry_run",
            "count": count,
            "role": format!("{:?}", role).to_lowercase(),
            "per_connection_now_mw": per_conn_now,
            "per_connection_after_mw": per_conn_after,
            "supportable_more": gp.supportable_more,
            "min_draw_mw": min_draw,
            "power_ok": power_ok,
            "note": "each signup takes up to ~3 min; new players auto-explore once created",
        }));
    }

    if !power_ok {
        return Err(format!(
            "BLOCKED: launching {} would dilute the substation to {}/connection, below the ~{} minimum draw",
            count, crate::mcp::tools::format::format_power(per_conn_after), crate::mcp::tools::format::format_power(min_draw)
        ));
    }
    if JOB_RUNNING.swap(true, Ordering::SeqCst) {
        return Err("another mass job is already running".into());
    }

    // EXPLICIT index pre-allocation: batch creates racing next_free_index was a
    // real incident (duplicate index collisions across concurrent signups).
    let indices = REGISTRY.read().unwrap_or_else(|e| e.into_inner()).launch_indices(count as usize);

    let job_id = format!("launch-{}", now_millis() as u64);
    let total = indices.len();
    feed::report(armada_line(by, format!("launching {} {:?} player(s)", total, role).to_lowercase(), feed::Ref::system("roster", "Armada")));

    let job = job_id.clone();
    tauri::async_runtime::spawn(async move {
        let ok = Arc::new(AtomicUsize::new(0));
        let failed = Arc::new(AtomicUsize::new(0));
        let done = Arc::new(AtomicUsize::new(0));
        let app_c = app.clone();
        let prefix_c = prefix.clone();
        let (ok_c, failed_c, done_c, job_c) = (ok.clone(), failed.clone(), done.clone(), job.clone());
        loop_util::for_each_player_concurrent(indices, LAUNCH_CONCURRENCY, move |index| {
            let app = app_c.clone();
            let prefix = prefix_c.clone();
            let (ok, failed, done, job) = (ok_c.clone(), failed_c.clone(), done_c.clone(), job_c.clone());
            async move {
                let auto_name = prefix.is_none();
                let name = match &prefix {
                    Some(p) => format!("{p}{index}"),
                    None => crate::mcp::callsign::name_for(index),
                };
                // THE signup path, shared with auto_replicate: signup →
                // registry → grant the primary → bootstrap explore →
                // portrait. One body, so the steps cannot drift apart.
                match virtual_players::spawn_one(&app, index, name.clone(), auto_name, role, None, None).await {
                    Ok(sp) if sp.explored => {
                        ok.fetch_add(1, Ordering::Relaxed);
                        let pid = sp.player_id.clone().unwrap_or_default();
                        let l = armada_line(by, format!("launched {name} · explored"), feed::Ref::new("player", &pid, Some(name.clone())));
                        feed::report(l.sev(feed::Severity::Info));
                    }
                    Ok(sp) => {
                        // Created but not bootstrapped — the auto loops can't
                        // manage it until an explore lands.
                        failed.fetch_add(1, Ordering::Relaxed);
                        if sp.player_id.is_some() {
                            tlog("launch", Sev::Warn, format!("{name} created but explore failed — see the tx ledger"));
                        } else {
                            tlog("launch", Sev::Warn, format!("{name} created; player id pending — explore it manually shortly"));
                        }
                    }
                    Err(e) => {
                        failed.fetch_add(1, Ordering::Relaxed);
                        tlog("launch", Sev::Warn, format!("idx {index}: signup failed: {e}"));
                    }
                }
                let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                crate::mcp::web_board::emit_board(
                    &app,
                    "board-mass-progress",
                    json!({
                        "job_id": job, "action": "launch_players",
                        "done": n, "ok": ok.load(Ordering::Relaxed),
                        "failed": failed.load(Ordering::Relaxed), "total": total,
                    }),
                );
            }
        })
        .await;
        feed::report(armada_line(
            by,
            format!(
                "launched {} of {} player(s){}",
                ok.load(Ordering::Relaxed),
                total,
                if failed.load(Ordering::Relaxed) > 0 { format!(" · {} incomplete", failed.load(Ordering::Relaxed)) } else { String::new() }
            ),
            feed::Ref::system("roster", "Armada"),
        ));
        crate::mcp::web_board::emit_board(
            &app,
            "board-mass-done",
            json!({
                "job_id": job, "action": "launch_players",
                "ok": ok.load(Ordering::Relaxed),
                "failed": failed.load(Ordering::Relaxed), "total": total,
            }),
        );
        JOB_RUNNING.store(false, Ordering::SeqCst);
        roster_cache::trigger_sweep(app, 0.0);
    });

    Ok(json!({ "mode": "execute", "job_id": job_id, "accepted": total }))
}

// ── Set Role ─────────────────────────────────────────────────────────────────

fn set_role(app: tauri::AppHandle, request: MassActionRequest) -> Result<Value, String> {
    let role = request
        .args
        .get("role")
        .and_then(|v| v.as_str())
        .and_then(VPlayerRole::parse)
        .ok_or("set_role: role must be one of bait|productive|raider (bait is the Decoy)")?;
    let targets = request.players.ok_or("set_role: player selection required")?;
    if request.mode == "dry_run" {
        return Ok(json!({ "mode": "dry_run", "count": targets.len(), "role": format!("{:?}", role).to_lowercase() }));
    }
    let mut changed = 0usize;
    {
        let mut reg = REGISTRY.write().unwrap_or_else(|e| e.into_inner());
        for p in reg.players.iter_mut() {
            if p.player_id.as_deref().map(|id| targets.iter().any(|t| t == id)).unwrap_or(false) {
                p.role = role;
                changed += 1;
            }
        }
        let _ = reg.save();
    }
    feed::report(armada_line(feed::acting_actor(), format!("set role {:?} for {} player(s)", role, changed).to_lowercase(), feed::Ref::system("roles", "Behaviours")));
    // Roles live in the registry, not on chain — reflect immediately.
    roster_cache::trigger_sweep(app, 0.0);
    Ok(json!({ "ok": true, "changed": changed }))
}

// ── Force Scan ───────────────────────────────────────────────────────────────

fn force_scan(app: tauri::AppHandle, request: MassActionRequest) -> Result<Value, String> {
    let which = request
        .args
        .get("loop")
        .and_then(|v| v.as_str())
        .ok_or("force_scan: which loop? harvest|build|defend|infuse")?
        .to_string();
    if request.mode == "dry_run" {
        return Ok(json!({ "mode": "dry_run", "loop": which }));
    }
    let app_c = app.clone();
    match which.as_str() {
        "harvest" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_harvest::tick(&app_c, true).await });
        }
        "build" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_build::tick(&app_c, true).await });
        }
        "defend" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_defend::tick(&app_c, true).await });
        }
        "infuse" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_infuse::tick(&app_c, true).await });
        }
        "response" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_response::tick(&app_c, true).await });
        }
        "raid" => {
            tauri::async_runtime::spawn(async move { crate::mcp::auto_raid::tick(&app_c, true).await });
        }
        other => return Err(format!("unknown loop '{other}'")),
    }
    let order = feed::order_of(&format!("auto_{which}")).unwrap_or_else(|| which.clone());
    feed::report(armada_line(feed::acting_actor(), format!("forced a {order} scan"), feed::Ref::order(&order)).sev(feed::Severity::Info));
    Ok(json!({ "ok": true, "loop": which }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(pid: &str, index: Option<u32>, role: &str, alpha_ualpha: f64, charge: u64, err: Option<&str>) -> roster_cache::RosterRow {
        roster_cache::RosterRow {
            index,
            player_id: pid.into(),
            name: format!("p{pid}"),
            role: role.into(),
            planet_id: None,
            fleet_id: None,
            alpha_ualpha,
            ore: 0.0,
            load: 0.0,
            capacity: 0.0,
            structs_load: 0.0,
            charge,
            last_action_block: 0,
            fetched_at_ms: 1.0,
            pfp_attrs: None,
            chain_name: None,
            planet_ore: None,
            mine_eta_s: None,
            refine_eta_s: None,
            err: err.map(String::from),
        }
    }

    fn args(keep: f64, min_send: f64, min_charge: u64, bait: bool) -> SweepArgs {
        SweepArgs { keep_reserve_alpha: keep, min_send_alpha: min_send, min_charge, include_bait: bait, respect_behaviour:false }
    }

    #[test]
    fn sweep_plan_filters_and_amounts() {
        let rows = vec![
            row("1-194", None, "primary", 99e6, 8, None),          // primary: never a source
            row("1-300", Some(30), "productive", 5_500_000.0, 9, None), // sends 4.5α after 1α reserve
            row("1-301", Some(31), "productive", 1_200_000.0, 9, None), // below min_send after reserve
            row("1-302", Some(32), "productive", 9e6, 2, None),         // low charge
            row("1-303", Some(33), "bait", 9e6, 9, None),               // bait excluded by default
            row("1-304", Some(34), "productive", 9e6, 9, Some("boom")), // stale row
        ];
        let (entries, skipped) = build_sweep_plan(&rows, None, args(1.0, 1.0, 8, false));
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].player_id, "1-300");
        assert_eq!(entries[0].amount_ualpha, "4500000");
        assert_eq!(skipped.len(), 3); // min_send, charge, stale (bait+primary not "skipped", just not sources)
    }

    #[test]
    fn sweep_executes_only_reviewed_senders_at_the_reviewed_amount() {
        let rows = vec![
            row("1-31", Some(1), "productive", 2e6, 8, None),
            row("1-32", Some(2), "productive", 3e6, 8, None),
            row("1-33", Some(3), "productive", 4e6, 8, None),
            row("1-34", Some(4), "productive", 5e6, 8, None),
        ];
        let rules = args(1.0, 1.0, 8, false);
        let (mut plan, _) = build_sweep_plan(&rows, None, rules);
        plan.push(plan[0].clone());
        let mut changed = rows;
        changed[0].alpha_ualpha *= 2.0;
        changed[1].charge = 0;
        changed[2].index = Some(12);
        changed[3].alpha_ualpha -= 1.0;
        let (current, _) = build_sweep_plan(&changed, None, rules);
        let (accepted, stale) = reviewed_entries(plan, current);
        assert_eq!(stale, ["1-32", "1-33", "1-34", "1-31"]);
        assert_eq!(accepted.len(), 1);
        assert_eq!(accepted[0].amount_ualpha, "1000000");
        assert_eq!(sweep_total(&accepted), 1.0);
        let zero = row("1-31", Some(1), "productive", 0.0, 8, None);
        assert!(build_sweep_plan(&[zero], None, args(0.0, 0.0, 0, false)).0.is_empty());
    }

    #[test]
    fn sweep_plan_selection_overrides_role_filter() {
        let rows = vec![
            row("1-303", Some(33), "bait", 9e6, 9, None),
            row("1-305", Some(35), "productive", 9e6, 9, None),
        ];
        let sel = vec!["1-303".to_string()];
        let (entries, _) = build_sweep_plan(&rows, Some(&sel), args(0.0, 1.0, 8, false));
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].player_id, "1-303"); // explicit selection wins, even bait
    }

    #[test]
    fn filtered_sweep_respects_behaviour_inside_the_matching_roster() {
        let rows = vec![
            row("1-303", Some(33), "bait", 9e6, 9, None),
            row("1-305", Some(35), "productive", 9e6, 9, None),
            row("1-307", Some(37), "productive", 9e6, 9, None),
        ];
        let ids = vec!["1-303".into(), "1-305".into()];
        let settings = sweep_args(&json!({"respect_behaviour":true}));
        let (entries, skipped) = build_sweep_plan(&rows, Some(&ids), settings);
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].player_id, "1-305");
        assert_eq!(skipped.len(), 1);
        assert_eq!(skipped[0]["player_id"], "1-303");
        assert_eq!(skipped[0]["reason"], "Sweep disabled by Behaviour");
        let (entries, _) = build_sweep_plan(&rows, Some(&ids), SweepArgs { include_bait:true, ..settings });
        assert_eq!(entries.len(), 2);
        assert!(build_sweep_plan(&rows, Some(&vec![]), settings).0.is_empty());
    }

    #[test]
    fn sweep_plan_include_bait_flag() {
        let rows = vec![row("1-303", Some(33), "bait", 9e6, 9, None)];
        let (none, _) = build_sweep_plan(&rows, None, args(0.0, 1.0, 8, false));
        assert!(none.is_empty());
        let (some, _) = build_sweep_plan(&rows, None, args(0.0, 1.0, 8, true));
        assert_eq!(some.len(), 1);
    }
}
