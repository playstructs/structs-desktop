//! MCP Tasks (`io.modelcontextprotocol/tasks`) for the game's long work.
//!
//! A tasks-capable client gets a task handle instead of a blocking reply for
//! calls that keep going after the tool returns: a proof (mine, refine,
//! build, raid), a guarded sequence, a raid expedition. The handle's
//! `statusMessage` says what is happening right now ("Mining 5-1386: 41% ·
//! difficulty 7 · ETA 2h 10m on GPU"), `tasks/cancel` stops the work, and the
//! final result is the tool's own reply plus how the work ended.
//!
//! * The live state is rmcp's [`TaskManager`]; one manager serves every
//!   session, because 2026-07-28 has no sessions and a reconnecting client
//!   must find its tasks.
//! * Every task is also kept in an archive on disk (`mcp_tasks.json`), so a
//!   finished task can still be read after the app restarts. A task that was
//!   running when the app stopped is answered as `failed`, saying so — never
//!   left `working` for ever.
//! * The work never stops to ask anything mid-flight: the agent plays it
//!   through, and the client can always cancel.
//!
//! A tool body running inside a task can say what it's doing with
//! [`report`] and check [`cancel_requested`]; outside a task both are no-ops.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use rmcp::model::{CallToolResult, ContentBlock, DetailedTask, Task, TaskPayload, TaskStatus};
use rmcp::task_manager::{TaskContext, TaskExit, TaskFuture, TaskManager, TaskOptions};
use rmcp::ErrorData as McpError;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::hasher::types::{TaskHandle, TaskRegistry};

const ARCHIVE_FILE: &str = "mcp_tasks.json";
/// Tasks kept on disk.
const ARCHIVE_CAP: usize = 200;
/// A long proof can run most of a day; two days is the task's life.
const TASK_TTL_MS: u64 = 48 * 3_600_000;
/// One block is ~5 s; a proof changes slower than that.
const POLL_PROOF_MS: u64 = 15_000;
const POLL_FAST_MS: u64 = 5_000;
/// How often a follower looks at the work it follows.
const FOLLOW_EVERY: Duration = Duration::from_secs(10);

static MANAGER: LazyLock<TaskManager> = LazyLock::new(TaskManager::new);

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Archived {
    task: DetailedTask,
    tool: String,
    summary: String,
}

static ARCHIVE: LazyLock<Mutex<BTreeMap<String, Archived>>> = LazyLock::new(|| {
    let list: Vec<Archived> = crate::mcp::config_store::load_config(ARCHIVE_FILE);
    let mut map = BTreeMap::new();
    for mut a in list {
        if !is_terminal(a.task.task.status) {
            let mut t = a.task.task.clone();
            t.status_message = Some(
                "The app restarted while this was running. Any proof it started may still be hashing: check structs_hash list.".into(),
            );
            a.task = DetailedTask::new(t, TaskPayload::Failed { error: restart_error() });
        }
        map.insert(a.task.task.task_id.clone(), a);
    }
    Mutex::new(map)
});

fn restart_error() -> serde_json::Map<String, Value> {
    serde_json::json!({"code": -32603, "message": "interrupted: the app restarted while this task was running"})
        .as_object()
        .cloned()
        .unwrap_or_default()
}

fn is_terminal(s: TaskStatus) -> bool {
    matches!(s, TaskStatus::Completed | TaskStatus::Failed | TaskStatus::Cancelled)
}

fn save_archive(map: &BTreeMap<String, Archived>) {
    let mut list: Vec<&Archived> = map.values().collect();
    list.sort_by(|a, b| b.task.task.created_at.cmp(&a.task.task.created_at));
    list.truncate(ARCHIVE_CAP);
    crate::mcp::config_store::save_config(ARCHIVE_FILE, &list);
}

/// Copy the live state of every unfinished archived task to disk.
fn sync_archive() {
    let mut map = ARCHIVE.lock().unwrap_or_else(|e| e.into_inner());
    let mut changed = false;
    for (id, a) in map.iter_mut() {
        if is_terminal(a.task.task.status) {
            continue;
        }
        if let Ok(live) = MANAGER.get_task(id) {
            if live != a.task {
                a.task = live;
                changed = true;
            }
        }
    }
    if changed {
        save_archive(&map);
    }
}

static SYNCER: std::sync::Once = std::sync::Once::new();

fn ensure_syncer() {
    SYNCER.call_once(|| {
        LazyLock::force(&ARCHIVE);
        tokio::spawn(async {
            loop {
                tokio::time::sleep(Duration::from_secs(5)).await;
                sync_archive();
            }
        });
    });
}

// ───────────────────────────── the protocol side ────────────────────────────

pub fn get_task(task_id: &str) -> Result<DetailedTask, McpError> {
    match MANAGER.get_task(task_id) {
        Ok(t) => Ok(t),
        Err(e) => ARCHIVE
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .get(task_id)
            .map(|a| a.task.clone())
            .ok_or(e),
    }
}

pub fn update_task(task_id: &str, responses: impl IntoIterator<Item = (String, Value)>) -> Result<(), McpError> {
    MANAGER.update_task(task_id, responses)
}

pub fn cancel_task(task_id: &str) -> Result<(), McpError> {
    match MANAGER.cancel_task(task_id) {
        Ok(()) => Ok(()),
        // A task only the archive knows is already over: nothing to cancel.
        Err(e) => {
            if ARCHIVE.lock().unwrap_or_else(|p| p.into_inner()).contains_key(task_id) {
                Ok(())
            } else {
                Err(e)
            }
        }
    }
}

/// The sequence executor records its steps in the first text block. A proof
/// follower can append another block after it. Older archives use this same format.
fn sequence_report<'a>(tool: &str, detail: &'a DetailedTask) -> Option<&'a str> {
    if tool != "structs_sequence" { return None; }
    let TaskPayload::Completed { result } = &detail.payload else { return None; };
    let first = result.get("content")?.as_array()?.first()?;
    let text = first.get("text")?.as_str()?;
    (text.starts_with("Sequence: ") || text.starts_with("Sequence (as virtual player ")).then_some(text)
}

fn sequence_outcome(report: &str) -> Option<(&'static str, &str)> {
    let last = report.trim_end().lines().next_back()?;
    if let Some(reason) = last.strip_prefix("⏸ PAUSED ") {
        Some(("paused", reason))
    } else if let Some(reason) = last.strip_prefix("⛔ ABORTED ") {
        Some(("aborted", reason))
    } else if let Some(reason) = last.strip_prefix("⛔ STOPPED ") {
        Some(("stopped", reason))
    } else { None }
}

pub(super) fn read_sequence_report(task_id: &str) -> Result<Value, String> {
    let tool = ARCHIVE.lock().unwrap_or_else(|p| p.into_inner()).get(task_id)
        .map(|entry| entry.tool.clone()).ok_or("Task unavailable.")?;
    let detail = get_task(task_id).map_err(|_| "Task unavailable.")?;
    let report = sequence_report(&tool, &detail).ok_or("No sequence report recorded for this task.")?;
    Ok(serde_json::json!({"task_id": task_id, "report": report}))
}

#[tauri::command(async)]
pub fn mcp_sequence_report(window: tauri::WebviewWindow, task_id: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    read_sequence_report(&task_id)
}

/// A task's operating record for Lab. Tool replies can be large; only a
/// failure's short explanation belongs in this listing.
fn lab_record(entry: &Archived, detail: &DetailedTask) -> Value {
    let t = &detail.task;
    let mut tool_error = false;
    let reason = match &detail.payload {
        TaskPayload::Completed { result } if result.get("isError").and_then(Value::as_bool) == Some(true) => {
            tool_error = true;
            result.get("content").and_then(Value::as_array).and_then(|blocks| blocks.iter()
                .find_map(|block| block.get("text").and_then(Value::as_str)))
        }
        TaskPayload::Failed { error } => error.get("message").and_then(Value::as_str),
        _ => None,
    };
    let mut objects: Vec<_> = ids_in(&entry.summary).into_iter().collect();
    objects.sort();
    let report = sequence_report(&entry.tool, detail);
    let outcome = report.and_then(sequence_outcome);
    serde_json::json!({
        "id": t.task_id, "summary": entry.summary, "tool": entry.tool, "status": t.status,
        "tool_error": tool_error, "reason": reason.map(|r| r.chars().take(360).collect::<String>()),
        "progress": t.status_message, "created_at": t.created_at, "updated_at": t.last_updated_at,
        "objects": objects, "has_sequence_report": report.is_some(),
        "sequence_outcome": outcome.map(|(state, _)| state),
        "sequence_reason": outcome.map(|(_, reason)| reason.chars().take(360).collect::<String>())
    })
}

#[tauri::command(async)]
pub fn mcp_agent_tasks() -> Value {
    let archive = ARCHIVE.lock().unwrap_or_else(|p| p.into_inner());
    let mut entries: Vec<_> = archive.values().collect();
    // Inspect active work first even if many later tasks have already ended.
    entries.sort_by(|a,b| is_terminal(a.task.status()).cmp(&is_terminal(b.task.status()))
        .then_with(|| b.task.task.last_updated_at.cmp(&a.task.task.last_updated_at)));
    let tasks: Vec<_> = entries.iter().take(ARCHIVE_CAP).map(|entry| {
        let live = if is_terminal(entry.task.status()) { None } else { MANAGER.get_task(&entry.task.task.task_id).ok() };
        lab_record(entry, live.as_ref().unwrap_or(&entry.task))
    }).collect();
    serde_json::json!({"tasks": tasks, "total": entries.len()})
}

/// Unfinished tasks, for the dashboard.
pub fn running() -> Vec<(String, String, String)> {
    let ids: Vec<(String, String)> = ARCHIVE
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .iter()
        .filter(|(_, a)| !is_terminal(a.task.task.status))
        .map(|(id, a)| (id.clone(), a.summary.clone()))
        .collect();
    ids.into_iter()
        .filter_map(|(id, summary)| {
            let t = MANAGER.get_task(&id).ok()?;
            (!is_terminal(t.task.status)).then(|| (id, summary, t.task.status_message.unwrap_or_default()))
        })
        .collect()
}

// ───────────────────────────── inside a task ────────────────────────────────

tokio::task_local! {
    static CURRENT: TaskContext;
}

/// Say what the task is doing now. No-op outside a task.
pub fn report(message: impl Into<String>) {
    let m = message.into();
    let _ = CURRENT.try_with(|c| c.set_status_message(m));
}

/// Has the client asked this task to stop? Always false outside a task.
pub fn cancel_requested() -> bool {
    CURRENT.try_with(|c| c.is_cancel_requested()).unwrap_or(false)
}

/// A task's name in the player's words: the tool's command and its target.
pub fn summary(tool: &str, args: &Value) -> String {
    let s = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let inner = args.get("args").cloned().unwrap_or(Value::Null);
    let verb = [s(args, "action"), s(args, "command")].into_iter().find(|v| !v.is_empty()).unwrap_or_default();
    let target = ["struct_id", "task_id", "target_id", "planet_id", "target"]
        .iter()
        .map(|k| { let v = s(args, k); if v.is_empty() { s(&inner, k) } else { v } })
        .find(|v| !v.is_empty());
    let who = s(args, "player");
    match tool {
        "structs_sequence" => format!("{}-step sequence", args.get("steps").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0)),
        _ => {
            let mut out = if verb.is_empty() { tool.to_string() } else { verb };
            if let Some(t) = target {
                out.push(' ');
                out.push_str(&t);
            }
            if !who.is_empty() {
                out.push_str(&format!(" as {who}"));
            }
            out
        }
    }
}

/// Is this call one that keeps working after the tool returns?
pub fn eligible(tool: &str, args: &Value) -> bool {
    let s = |k: &str| args.get(k).and_then(|v| v.as_str()).unwrap_or("");
    match tool {
        "structs_hash" => s("command") == "start",
        "structs_action" => matches!(s("action"), "mine" | "refine" | "raid" | "build"),
        "structs_players" => match s("command") {
            "act" => matches!(s("action"), "mine" | "refine" | "raid" | "build" | "complete_build"),
            "raid" => true,
            _ => false,
        },
        "structs_sequence" => true,
        _ => false,
    }
}

/// What the body of a task does: run the tool, return its content and
/// whether it failed.
pub type Body = std::pin::Pin<Box<dyn std::future::Future<Output = Result<(Vec<ContentBlock>, bool), McpError>> + Send>>;

/// Start `body` as a task and follow what it started.
pub fn spawn(
    tool: &str,
    args: &Value,
    summary: String,
    registry: Arc<TaskRegistry>,
    app: tauri::AppHandle,
    body: Body,
) -> Task {
    ensure_syncer();
    let poll = if tool == "structs_sequence" { POLL_FAST_MS } else { POLL_PROOF_MS };
    let options = TaskOptions::new()
        .with_ttl_ms(TASK_TTL_MS)
        .with_poll_interval_ms(poll)
        .with_status_message(format!("Starting: {summary}"));
    let ids = ids_in(&args.to_string());
    let is_raid_order = tool == "structs_players" && args.get("command").and_then(|v| v.as_str()) == Some("raid");
    let before = handles(&registry);
    let task = MANAGER.spawn(options, move |ctx| -> TaskFuture {
        Box::pin(CURRENT.scope(ctx.clone(), async move {
            let (content, errored) = body.await.map_err(TaskExit::Error)?;
            let text = text_of(&content);
            if errored {
                return Ok(CallToolResult::error(content));
            }
            if ctx.is_cancel_requested() {
                return Err(TaskExit::Cancelled);
            }
            // A raid order: follow the expedition it launched.
            if is_raid_order {
                if let Some(fleet) = text.lines().find_map(|l| l.strip_prefix("Raiding fleet: ")).map(str::trim) {
                    let tail = follow_expedition(&ctx, &app, fleet).await?;
                    return Ok(CallToolResult::success(with_tail(content, tail)));
                }
                return Ok(CallToolResult::success(content));
            }
            // Anything else: follow the proofs this call started.
            let mut mentioned = ids.clone();
            mentioned.extend(ids_in(&text));
            let started = started_proofs(&registry, &before, &mentioned);
            if started.is_empty() {
                return Ok(CallToolResult::success(content));
            }
            let tail = follow_proofs(&ctx, &registry, started).await?;
            Ok(CallToolResult::success(with_tail(content, tail)))
        }))
    });
    ARCHIVE.lock().unwrap_or_else(|p| p.into_inner()).insert(
        task.task_id.clone(),
        Archived {
            task: DetailedTask::new(task.clone(), TaskPayload::Working),
            tool: tool.to_string(),
            summary,
        },
    );
    task
}

fn text_of(content: &[ContentBlock]) -> String {
    content.iter().filter_map(|c| c.as_text().map(|t| t.text.clone())).collect::<Vec<_>>().join("\n")
}

fn with_tail(mut content: Vec<ContentBlock>, tail: String) -> Vec<ContentBlock> {
    content.push(ContentBlock::text(tail));
    content
}

/// Every chain id (`<digit>-<digits>`) in `text`, whole: never a prefix of a
/// longer one (1-195 is not 1-1950).
pub fn ids_in(text: &str) -> HashSet<String> {
    let b = text.as_bytes();
    let mut out = HashSet::new();
    let mut i = 0;
    while i < b.len() {
        let starts_word = i == 0 || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'-');
        if starts_word && b[i].is_ascii_digit() {
            let mut j = i;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            if j + 1 < b.len() && b[j] == b'-' && b[j + 1].is_ascii_digit() {
                let mut k = j + 1;
                while k < b.len() && b[k].is_ascii_digit() {
                    k += 1;
                }
                let ends_word = k == b.len() || !(b[k].is_ascii_alphanumeric() || b[k] == b'-');
                if ends_word {
                    out.insert(text[i..k].to_string());
                }
                i = k;
                continue;
            }
            i = j;
        }
        i += 1;
    }
    out
}

fn handles(registry: &TaskRegistry) -> HashMap<String, Arc<TaskHandle>> {
    registry.tasks.iter().map(|e| (e.key().clone(), e.value().clone())).collect()
}

/// Proof tasks that are new since `before` (or replaced) and belong to this
/// call: their id is one the call named or its reply mentions. Other loops
/// start proofs too; this keeps them out.
fn started_proofs(
    registry: &TaskRegistry,
    before: &HashMap<String, Arc<TaskHandle>>,
    mentioned: &HashSet<String>,
) -> Vec<(String, Arc<TaskHandle>)> {
    handles(registry)
        .into_iter()
        .filter(|(pid, h)| mentioned.contains(pid) && before.get(pid).is_none_or(|old| !Arc::ptr_eq(old, h)))
        .collect()
}

/// Follow proofs until each is solved, stopped or replaced.
async fn follow_proofs(
    ctx: &TaskContext,
    registry: &Arc<TaskRegistry>,
    proofs: Vec<(String, Arc<TaskHandle>)>,
) -> Result<String, TaskExit> {
    let mut open: Vec<(String, Arc<TaskHandle>)> = proofs;
    let mut lines: Vec<String> = Vec::new();
    loop {
        if ctx.is_cancel_requested() {
            for (pid, h) in &open {
                if registry.tasks.get(pid).is_some_and(|e| Arc::ptr_eq(e.value(), h)) {
                    registry.tasks.remove(pid);
                }
                h.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            return Err(TaskExit::Cancelled);
        }
        let mut still = Vec::new();
        let mut status = Vec::new();
        for (pid, h) in open {
            let snap = h.snapshot();
            let ours = registry.tasks.get(&pid).is_some_and(|e| Arc::ptr_eq(e.value(), &h));
            let kind = snap.task_type.clone().unwrap_or_else(|| "proof".into());
            if snap.status == "completed" || snap.result_exists {
                lines.push(format!(
                    "{kind} proof for {pid} found{}. The completion transaction goes through the signing queue.",
                    snap.result_hash.as_deref().map(|h| format!(" (hash {}…)", &h[..h.len().min(12)])).unwrap_or_default()
                ));
            } else if !ours {
                let replaced = registry.tasks.contains_key(&pid);
                lines.push(if replaced {
                    format!("{kind} proof for {pid} was replaced by a newer one; that one isn't followed here.")
                } else {
                    format!("{kind} proof for {pid} stopped before it was found.")
                });
            } else {
                let s = crate::mcp::tools::hasher::task_summary(&snap);
                status.push(format!(
                    "{kind} {pid}: {} · difficulty {} · ETA {} · {}",
                    s["percent_complete"].as_str().unwrap_or("?"),
                    s["current_difficulty"],
                    s["eta"].as_str().unwrap_or("?"),
                    s["hashrate"].as_str().unwrap_or("")
                ));
                still.push((pid, h));
            }
        }
        if still.is_empty() {
            return Ok(lines.join("\n"));
        }
        ctx.set_status_message(status.join(" | "));
        open = still;
        tokio::select! {
            _ = tokio::time::sleep(FOLLOW_EVERY) => {}
            _ = ctx.cancelled() => {}
        }
    }
}

/// Follow a raid expedition until it is over, narrating it.
async fn follow_expedition(ctx: &TaskContext, app: &tauri::AppHandle, fleet: &str) -> Result<String, TaskExit> {
    let mut last: Option<crate::mcp::auto_raid::Expedition> = None;
    loop {
        if ctx.is_cancel_requested() {
            return Err(TaskExit::Cancelled);
        }
        // The loop's scan drives expeditions; when it is off, drive ours.
        crate::mcp::auto_raid::supervise_while_off(app).await;
        match crate::mcp::auto_raid::expedition_of(fleet) {
            Some(ex) => {
                ctx.set_status_message(narrate(&ex));
                last = Some(ex);
            }
            None => {
                let Some(ex) = last else {
                    return Ok(format!("Fleet {fleet} isn't on an expedition any more."));
                };
                let won = crate::mcp::auto_raid::expedition_outcome(&ex).await;
                let why = ex.returning.clone().unwrap_or_default();
                return Ok(if won {
                    format!("Raid won: {} seized by fleet {fleet}. {} kills, {} shots. Fleet is home.", ex.target_planet, ex.kills, ex.siege_shots)
                } else {
                    format!(
                        "Raid on {} ended without a seizure{}. {} kills, {} shots. Fleet is home.",
                        ex.target_planet,
                        if why.is_empty() { String::new() } else { format!(": {why}") },
                        ex.kills,
                        ex.siege_shots
                    )
                });
            }
        }
        tokio::select! {
            _ = tokio::time::sleep(FOLLOW_EVERY) => {}
            _ = ctx.cancelled() => {}
        }
    }
}

/// One status line for an expedition.
pub fn narrate(ex: &crate::mcp::auto_raid::Expedition) -> String {
    if let Some(why) = &ex.returning {
        return format!("Coming home from {}: {why}", ex.target_planet);
    }
    if !ex.left_home {
        return format!("Flying fleet {} to {} ({})", ex.fleet_id, ex.target_planet, ex.target_player);
    }
    if ex.hashing {
        return format!("Raid window open on {}: proof running · {} kills, {} shots so far", ex.target_planet, ex.kills, ex.siege_shots);
    }
    let note = if ex.note.is_empty() { String::new() } else { format!(" · {}", ex.note) };
    format!("Sieging {}: {} shots, {} kills{note}", ex.target_planet, ex.siege_shots, ex.kills)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn lab_reads_the_sequence_report_separately_from_the_task_lifecycle() {
        let task = Task::new("trace", TaskStatus::Working, "2026-01-01T00:00:00Z", "2026-01-01T00:05:00Z");
        let entry = Archived { task: DetailedTask::new(task.clone(), TaskPayload::Working),
            tool: "structs_sequence".into(), summary: "3-step sequence".into() };
        for (last, expected) in [
            ("⏸ PAUSED at step 2 — charge wait budget (0s) exhausted.", Some("paused")),
            ("⛔ ABORTED before step 3 — Command Ship HP 2 < 4", Some("aborted")),
            ("⛔ STOPPED before step 1 — the task was cancelled", Some("stopped")),
            ("✓ Sequence complete.", None),
        ] {
            let report = format!("Sequence (as virtual player 1-39): 3 step(s)\nStep 1: defend → assigned\n{last}\n");
            let detail = DetailedTask::new(task.clone(), TaskPayload::Completed { result: json!({"content":[
                {"type":"text","text": report}, {"type":"text","text":"A later proof result"}
            ]}).as_object().unwrap().clone() });
            let row = lab_record(&entry, &detail);
            assert_eq!(row["status"], "completed");
            assert_eq!(row["sequence_outcome"].as_str(), expected);
            assert_eq!(row["has_sequence_report"], true);
            assert!(!row.to_string().contains("defend → assigned"));
            assert_eq!(sequence_report("structs_sequence", &detail), Some(report.as_str()));
            assert_eq!(sequence_report("structs_action", &detail), None);
        }
        assert_eq!(sequence_report("structs_sequence", &entry.task), None);
    }

    #[test]
    fn lab_distinguishes_a_tool_refusal_from_a_successful_completed_task() {
        let task = Task::new("test", TaskStatus::Working, "2026-01-01T00:00:00Z", "2026-01-01T00:05:00Z")
            .with_status_message("Mining 5-17");
        let entry = Archived {
            task: DetailedTask::new(task.clone(), TaskPayload::Working),
            tool: "structs_action".into(),
            summary: "mine 5-17 as 1-39".into(),
        };
        assert_eq!(lab_record(&entry, &entry.task)["objects"], json!(["1-39","5-17"]));
        let completed = DetailedTask::new(task, TaskPayload::Completed { result: json!({
            "isError": true, "content": [{"type":"text","text":"No charge"}], "unused":"full payload"
        }).as_object().unwrap().clone() });
        let row = lab_record(&entry, &completed);
        assert_eq!(row["tool_error"], true);
        assert_eq!(row["reason"], "No charge");
        assert_eq!(row["status"], "completed");
        assert!(!row.to_string().contains("full payload"));
    }

    #[test]
    fn ids_are_taken_whole() {
        let ids = ids_in("Mining started on 5-1386 (Ore Extractor); fleet 9-12 → planet 2-7. Not 1-1950x or a-5-3.");
        assert!(ids.contains("5-1386"));
        assert!(ids.contains("9-12"));
        assert!(ids.contains("2-7"));
        assert!(!ids.contains("1-1950"), "glued to a letter: not an id");
        assert!(!ids.contains("5-3"), "inside a longer token: not an id");
        let one = ids_in("1-1950");
        assert!(one.contains("1-1950") && !one.contains("1-195"));
    }

    #[test]
    fn only_long_work_becomes_a_task() {
        assert!(eligible("structs_hash", &json!({"command": "start"})));
        assert!(!eligible("structs_hash", &json!({"command": "list"})));
        assert!(eligible("structs_action", &json!({"action": "mine"})));
        assert!(!eligible("structs_action", &json!({"action": "attack"})));
        assert!(eligible("structs_players", &json!({"command": "raid"})));
        assert!(eligible("structs_players", &json!({"command": "act", "action": "complete_build"})));
        assert!(!eligible("structs_players", &json!({"command": "roster"})));
        assert!(eligible("structs_sequence", &json!({"steps": []})));
        assert!(!eligible("structs_dashboard", &json!({})));
    }

    #[tokio::test]
    async fn a_task_reports_and_finishes_with_the_tools_reply() {
        let task = MANAGER.spawn(TaskOptions::new(), |ctx| -> TaskFuture {
            Box::pin(CURRENT.scope(ctx, async move {
                report("halfway");
                Ok(CallToolResult::success(vec![ContentBlock::text("done")]))
            }))
        });
        for _ in 0..50 {
            if let Ok(t) = get_task(&task.task_id) {
                if t.task.status == TaskStatus::Completed {
                    let v = serde_json::to_value(&t).unwrap();
                    assert_eq!(v["result"]["content"][0]["text"], "done");
                    assert_eq!(v["statusMessage"], "halfway");
                    return;
                }
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("task never completed");
    }

    #[tokio::test]
    async fn cancel_is_cooperative_and_reported() {
        let task = MANAGER.spawn(TaskOptions::new(), |ctx| -> TaskFuture {
            Box::pin(CURRENT.scope(ctx.clone(), async move {
                ctx.cancelled().await;
                assert!(cancel_requested());
                Err(TaskExit::Cancelled)
            }))
        });
        cancel_task(&task.task_id).unwrap();
        for _ in 0..50 {
            if get_task(&task.task_id).unwrap().task.status == TaskStatus::Cancelled {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("task never settled as cancelled");
    }

    #[test]
    fn a_task_is_named_by_its_verb_and_target() {
        assert_eq!(summary("structs_action", &json!({"action": "mine", "args": {"struct_id": "5-1386"}})), "mine 5-1386");
        assert_eq!(summary("structs_players", &json!({"command": "raid", "args": {"target": "1-61"}})), "raid 1-61");
        assert_eq!(summary("structs_players", &json!({"command": "act", "player": "1-900", "action": "refine", "args": {"struct_id": "5-9"}})), "refine 5-9 as 1-900");
        assert_eq!(summary("structs_sequence", &json!({"steps": [{}, {}]})), "2-step sequence");
    }

    #[test]
    fn outside_a_task_report_and_cancel_are_harmless() {
        report("nobody listens");
        assert!(!cancel_requested());
    }
}
