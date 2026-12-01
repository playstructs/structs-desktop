//! Putting a decision to the player, and reading the answer back.
//!
//! Every tool call passes [`gate`] before it runs. The gate asks
//! [`authority`](crate::mcp::authority) what the call is and who decides it:
//!
//! * **Decide** — the call runs. Combat, spending, fleet and guild decisions
//!   the agent takes on its own are written to the event feed, so the player
//!   can review afterwards instead of approving beforehand.
//! * **Forbid** — refused with the reason.
//! * **Ask** — the player is asked, through the best channel the client has:
//!   1. a 2026-07-28 client that declares form elicitation gets an
//!      `InputRequiredResult` (MRTR): the client shows the form and retries the
//!      same call with the answer. The question is bound to that exact call by
//!      a sealed `requestState` (HMAC, five-minute expiry, a digest of the
//!      tool name and arguments), so an answer can't be replayed onto another
//!      call or reused later;
//!   2. any other client gets the Team Ops dialogue, which blocks the call
//!      until the player answers or it times out.
//!
//!   No answer is always "no": nothing is done. A question past the hourly
//!   budget is not asked at all; the safe default is taken and said.
//!
//! The level question ("How much should I run?") is put the same way, once,
//! before the first call of a client that can show forms.

use std::sync::LazyLock;
use std::time::Duration;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, InputRequest, InputRequests,
    InputRequiredResult, ProtocolVersion, RequestStateCodec, SealOptions,
};
use rmcp::service::{RequestContext, RoleServer};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mcp::authority::{self, Act, Kind, TargetFacts, Verdict};
use crate::mcp::board_feed::{self, Severity};

/// Input-request keys.
const KEY_DECISION: &str = "decision";
const KEY_LEVEL: &str = "level";
const KEY_SUGGESTION: &str = "suggestion";

/// How long a question's sealed state stays answerable.
const STATE_TTL: Duration = Duration::from_secs(300);
/// How long the Team Ops dialogue waits for the player.
const DIALOGUE_TIMEOUT_SECS: u64 = 120;

/// A fresh key every launch: a question asked before a restart can't be
/// answered after it, which is what a five-minute question wants anyway.
static CODEC: LazyLock<RequestStateCodec> = LazyLock::new(|| {
    let key: [u8; 32] = rand::random();
    RequestStateCodec::try_new(key.to_vec()).expect("a 32-byte random key is long enough")
});

/// What the sealed state remembers about a question.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct Pending {
    /// KEY_DECISION, KEY_LEVEL or KEY_SUGGESTION.
    kind: String,
    /// The authority key a "stop asking" answer retires (decisions only).
    #[serde(default)]
    retire: String,
    /// What was asked about, for the feed.
    #[serde(default)]
    summary: String,
    /// Alpha the call spends, counted when the answer is yes.
    #[serde(default)]
    spend_ualpha: Option<u64>,
    /// The proposed authority, for a suggestion.
    #[serde(default)]
    proposal: Option<Value>,
    /// When the question went out (set by `input_required`).
    #[serde(default)]
    asked_ms: f64,
}

/// Faster than a person can read a form and click: a client that answers
/// this fast answered for the player, who never saw the question.
const HUMAN_MIN_MS: f64 = 2_500.0;

/// Clients (name@version) seen answering forms the player never saw. They
/// declare form elicitation but can't show it — some hosts auto-decline every
/// elicitation — so questions for them go to Team Ops instead.
static FORMLESS: LazyLock<std::sync::Mutex<std::collections::HashSet<String>>> =
    LazyLock::new(|| std::sync::Mutex::new(std::collections::HashSet::new()));

fn client_key(ctx: &RequestContext<RoleServer>) -> String {
    ctx.client_info().map(|i| format!("{}@{}", i.name, i.version)).unwrap_or_default()
}

fn mark_formless(ctx: &RequestContext<RoleServer>, why: &str) {
    let key = client_key(ctx);
    crate::mcp::telemetry::tlog(
        "authority",
        crate::mcp::telemetry::Sev::Notice,
        format!("client {key} can't show question forms ({why}); asking in Team Ops instead"),
    );
    FORMLESS.lock().unwrap_or_else(|e| e.into_inner()).insert(key);
}

/// How a retry answered one form.
#[derive(Debug, PartialEq)]
enum Answer {
    /// The player filled it in.
    Accepted(Value),
    /// The player turned it down.
    Refused,
    /// Nobody saw it: cancelled, missing, or answered faster than a person
    /// could have.
    Unseen(String),
}

fn answer_of(request: &CallToolRequestParams, key: &str, asked_ms: f64, now: f64) -> Answer {
    let Some(r) = request.input_responses.as_ref().and_then(|m| m.get(key)) else {
        return Answer::Unseen("no answer in the retry".into());
    };
    let action = r.get("action").and_then(|a| a.as_str()).unwrap_or("");
    let fast = asked_ms > 0.0 && now - asked_ms < HUMAN_MIN_MS;
    match action {
        "accept" => Answer::Accepted(r.get("content").cloned().unwrap_or(Value::Null)),
        "decline" if !fast => Answer::Refused,
        other => Answer::Unseen(format!("'{other}' after {:.0} ms", now - asked_ms)),
    }
}

/// Bind sealed state to this exact call: the tool and its arguments.
fn digest(tool: &str, args: &Value) -> Vec<u8> {
    let mut h = Sha256::new();
    h.update(tool.as_bytes());
    h.update([0u8]);
    h.update(serde_json::to_vec(args).unwrap_or_default());
    h.finalize().to_vec()
}

fn seal(p: &Pending, tool: &str, args: &Value) -> String {
    let ad = digest(tool, args);
    CODEC
        .seal_json_with(p, &SealOptions::new().associated_data(&ad).ttl(STATE_TTL))
        .unwrap_or_default()
}

fn open(state: &str, tool: &str, args: &Value) -> Option<Pending> {
    let ad = digest(tool, args);
    CODEC.open_json_with(state, &ad).ok()
}

/// Can this request receive an `InputRequiredResult` with a form?
pub fn can_ask_in_client(ctx: &RequestContext<RoleServer>) -> bool {
    let modern = ctx.protocol_version().is_some_and(|v| v >= ProtocolVersion::V_2026_07_28);
    let form = ctx
        .client_capabilities()
        .and_then(|c| c.elicitation)
        // `elicitation: {}` (no modes named) means form, for compatibility.
        .is_some_and(|e| e.form.is_some() || e.url.is_none());
    modern && form && !FORMLESS.lock().unwrap_or_else(|e| e.into_inner()).contains(&client_key(ctx))
}

/// One form question as an MRTR input request.
fn form_request(message: &str, schema: Value) -> InputRequest {
    serde_json::from_value(json!({
        "method": "elicitation/create",
        "params": {"mode": "form", "message": message, "requestedSchema": schema}
    }))
    .expect("a form elicitation request is well formed")
}

fn input_required(key: &str, message: &str, schema: Value, pending: &Pending, tool: &str, args: &Value) -> CallToolResponse {
    let mut requests = InputRequests::new();
    requests.insert(key.to_string(), form_request(message, schema));
    let mut pending = pending.clone();
    pending.asked_ms = authority::now_ms();
    InputRequiredResult::new(Some(requests), Some(seal(&pending, tool, args))).into()
}

/// The player's answer to one form, from a retry's `inputResponses`.
/// `None` = declined, cancelled, or not there.
#[cfg(test)]
fn accepted_content(request: &CallToolRequestParams, key: &str) -> Option<Value> {
    let r = request.input_responses.as_ref()?.get(key)?;
    (r.get("action").and_then(|a| a.as_str()) == Some("accept")).then(|| r.get("content").cloned().unwrap_or(Value::Null))
}

fn text_result(text: impl Into<String>) -> CallToolResponse {
    CallToolResult::success(vec![ContentBlock::text(text)]).into()
}

fn error_result(text: impl Into<String>) -> CallToolResponse {
    CallToolResult::error(vec![ContentBlock::text(text)]).into()
}

/// What the gate says about a call.
pub enum Gate {
    /// Run it.
    Proceed,
    /// Answer the call with this instead of running it.
    Respond(CallToolResponse),
}

/// Who a combat call is aimed at: owner, bot or person, protected or not.
pub async fn target_facts(act: &Act) -> TargetFacts {
    let Some(target) = act.combat_target() else { return TargetFacts::default() };
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let owner: Option<String> = match target.split_once('-').map(|(t, _)| t) {
        Some("1") => Some(target.to_string()),
        Some("2") => client
            .entity("planet", target)
            .await
            .ok()
            .and_then(|v| v.get("Planet")?.get("owner")?.as_str().map(str::to_string)),
        Some("5") => client
            .entity("struct", target)
            .await
            .ok()
            .and_then(|v| v.get("Struct")?.get("owner")?.as_str().map(str::to_string)),
        _ => None,
    };
    let Some(owner) = owner.filter(|o| !o.is_empty()) else { return TargetFacts::default() };
    // Exact match: never a substring of a chain id (1-195 ⊂ 1-1950).
    let protected = crate::mcp::combat_lists::get().protected_players.iter().any(|p| *p == owner);
    let human = match client.lcd_get(&format!("/structs/permission/object/{owner}")).await {
        Ok(v) => v
            .get("permissionRecords")
            .and_then(|r| r.as_array())
            .map(|rows| !crate::mcp::onboarding_players::replicants_from(rows).contains_key(&owner)),
        Err(_) => None,
    };
    TargetFacts { human, protected, owner: Some(owner) }
}

/// Write what the agent decided on its own where the player reviews it.
fn note_decided(app: &tauri::AppHandle, act: &Act, facts: &TargetFacts) {
    if matches!(act.kind, Kind::Upkeep) {
        return;
    }
    let level = authority::get().level_for(act.area);
    let who = match (&facts.owner, facts.human) {
        (Some(o), Some(false)) => format!(" — {o}, a bot"),
        (Some(o), _) => format!(" — {o}"),
        _ => String::new(),
    };
    board_feed::push(app, Severity::Notice, "authority", format!("Agent decided ({}): {}{who}", level.label(), act.summary));
}

/// The gate every tool call passes before it runs.
pub async fn gate(
    app: &tauri::AppHandle,
    tool: &str,
    args: &Value,
    request: &CallToolRequestParams,
    ctx: &RequestContext<RoleServer>,
) -> Gate {
    let now = authority::now_ms();
    let in_client = can_ask_in_client(ctx);

    // ── A retry carrying an answer. ──
    if let Some(state) = request.request_state.as_deref() {
        match open(state, tool, args) {
            Some(p) if p.kind == KEY_LEVEL => {
                let answer = answer_of(request, KEY_LEVEL, p.asked_ms, now);
                if let Answer::Unseen(why) = &answer {
                    mark_formless(ctx, why);
                }
                let content = match answer {
                    Answer::Accepted(c) => Some(c),
                    _ => None,
                };
                match content.map(|c| authority::apply_level_answer(&c)) {
                    Some(Ok(a)) => board_feed::push(
                        app,
                        Severity::Notice,
                        "authority",
                        format!("Player set the agent's authority: {}", a.summary(now, authority::questions_left(now))),
                    ),
                    _ => board_feed::push(
                        app,
                        Severity::Notice,
                        "authority",
                        format!("Player skipped the authority question; running at {}", authority::DEFAULT_LEVEL.label()),
                    ),
                }
                // Fall through: the call itself is judged under the new level.
            }
            Some(p) if p.kind == KEY_DECISION => {
                let answer = match answer_of(request, KEY_DECISION, p.asked_ms, now) {
                    Answer::Accepted(c) => c.get("answer").and_then(|a| a.as_str()).map(str::to_string),
                    Answer::Refused => None,
                    Answer::Unseen(why) => {
                        // The client never showed it: ask where the player is.
                        mark_formless(ctx, &why);
                        let question = format!("{}. Go ahead? No answer means it isn't done.", p.summary);
                        return ask_in_team_ops(app, &p.summary, &p.retire, &question, p.spend_ualpha, now).await;
                    }
                };
                return match answer.as_deref() {
                    Some(authority::ANSWER_YES) | Some(authority::ANSWER_ALWAYS) => {
                        if answer.as_deref() == Some(authority::ANSWER_ALWAYS) {
                            authority::retire(&p.retire, "player");
                        }
                        if let Some(u) = p.spend_ualpha {
                            authority::record_spend(u, now);
                        }
                        board_feed::push(
                            app,
                            Severity::Notice,
                            "authority",
                            format!(
                                "Player approved: {}{}",
                                p.summary,
                                if answer.as_deref() == Some(authority::ANSWER_ALWAYS) { " — and won't be asked again" } else { "" }
                            ),
                        );
                        Gate::Proceed
                    }
                    _ => {
                        board_feed::push(app, Severity::Notice, "authority", format!("Player said no: {}", p.summary));
                        Gate::Respond(text_result(format!(
                            "Not done: the player said no to \"{}\". Don't retry it unless they ask.",
                            p.summary
                        )))
                    }
                };
            }
            // Expired, tampered, or for another call: ask again below.
            _ => {}
        }
    } else if in_client && authority::level_question_due(now) {
        // ── The first question. ──
        authority::note_level_asked(now);
        let pending = Pending { kind: KEY_LEVEL.into(), retire: String::new(), summary: String::new(), spend_ualpha: None, proposal: None, asked_ms: 0.0 };
        return Gate::Respond(input_required(
            KEY_LEVEL,
            "How much should I run? You can change this at any time, and set a different level for each area.",
            authority::level_schema(),
            &pending,
            tool,
            args,
        ));
    }

    // ── Judge the call. ──
    let Some(act) = authority::classify(tool, args) else { return Gate::Proceed };
    let facts = target_facts(&act).await;
    let auth = authority::get();
    let spend = match act.kind {
        Kind::Spend { ualpha } => ualpha,
        _ => None,
    };
    match authority::decide(&auth, &act, &facts, &authority::utc_day(now)) {
        Verdict::Decide => {
            if let Some(u) = spend {
                authority::record_spend(u, now);
            }
            note_decided(app, &act, &facts);
            Gate::Proceed
        }
        Verdict::Forbid(why) => {
            board_feed::push(app, Severity::Notice, "authority", format!("Refused: {} — {why}", act.summary));
            Gate::Respond(error_result(format!("Refused: {why}")))
        }
        Verdict::Ask { key, question } => {
            if !authority::take_question(now, &key) {
                board_feed::push(app, Severity::Notice, "authority", format!("Held (question budget spent): {}", act.summary));
                return Gate::Respond(text_result(format!(
                    "Held, not done: \"{}\" needs the player's OK at {} authority, and this hour's question budget ({}) is spent. \
                     The safe default is taken. Carry on with what you may decide alone, or raise it with the player in chat.",
                    act.summary,
                    auth.level_for(act.area).label(),
                    auth.questions_per_hour
                )));
            }
            board_feed::push(app, Severity::Notice, "authority", format!("Asked the player: {}", act.summary));
            if in_client {
                let pending = Pending { kind: KEY_DECISION.into(), retire: key, summary: act.summary.clone(), spend_ualpha: spend, proposal: None, asked_ms: 0.0 };
                return Gate::Respond(input_required(KEY_DECISION, &question, authority::decision_schema(), &pending, tool, args));
            }
            ask_in_team_ops(app, &act.summary, &key, &question, spend, now).await
        }
    }
}

/// The fallback channel: the Team Ops dialogue, blocking until answered.
async fn ask_in_team_ops(app: &tauri::AppHandle, summary: &str, key: &str, question: &str, spend: Option<u64>, now: f64) -> Gate {
    use crate::mcp::ui_bridge::{show_ui, UiOutcome};
    let component = json!({
        "kind": "dialogue",
        "title": "Your call",
        "message": question,
        "buttons": [
            {"label": "Yes", "value": authority::ANSWER_YES},
            {"label": "No", "value": authority::ANSWER_NO},
            {"label": "Yes, and stop asking", "value": authority::ANSWER_ALWAYS}
        ]
    });
    let outcome = show_ui(app, "prompt", component, Some(DIALOGUE_TIMEOUT_SECS)).await;
    let answer = match &outcome {
        Ok(UiOutcome::Answered(v)) => v.as_str().map(str::to_string),
        _ => None,
    };
    match answer.as_deref() {
        Some(authority::ANSWER_YES) | Some(authority::ANSWER_ALWAYS) => {
            if answer.as_deref() == Some(authority::ANSWER_ALWAYS) {
                authority::retire(key, "player");
            }
            if let Some(u) = spend {
                authority::record_spend(u, now);
            }
            board_feed::push(app, Severity::Notice, "authority", format!("Player approved: {}", summary));
            Gate::Proceed
        }
        Some(_) => {
            board_feed::push(app, Severity::Notice, "authority", format!("Player said no: {}", summary));
            Gate::Respond(text_result(format!("Not done: the player said no to \"{}\".", summary)))
        }
        None => {
            let why = match outcome {
                Ok(UiOutcome::Disabled) => "the agent UI is switched off, so the player couldn't be asked",
                Ok(UiOutcome::RateLimited) => "too many prompts in a row; the player wasn't asked",
                Ok(UiOutcome::TimedOut) => "the player didn't answer in time",
                Ok(UiOutcome::Cancelled) => "the player closed the question",
                _ => "the question couldn't be shown",
            };
            board_feed::push(app, Severity::Notice, "authority", format!("Held ({why}): {}", summary));
            Gate::Respond(text_result(format!("Held, not done: \"{}\" needs the player's OK and {why}.", summary)))
        }
    }
}

// ───────────────────── structs_policy {command:"authority"} ─────────────────────

/// `show` · `set {document}` (lower only) · `suggest {level, area?, reason}` ·
/// `ask` (put the level question now).
pub async fn authority_command(
    app: &tauri::AppHandle,
    tool: &str,
    args: &Value,
    request: &CallToolRequestParams,
    ctx: &RequestContext<RoleServer>,
) -> CallToolResponse {
    use crate::mcp::authority::{Area, Authority, Level, Source};
    let now = authority::now_ms();
    let cfg = args.get("config").cloned().unwrap_or(Value::Null);
    let action = cfg.get("action").and_then(|v| v.as_str()).unwrap_or("show");
    let show = |a: &Authority| {
        json!({
            "summary": a.summary(now, authority::questions_left(now)),
            "authority": a,
            "levels": Level::ALL.iter().map(|l| json!({"id": l.id(), "means": l.title()})).collect::<Vec<_>>(),
        })
        .to_string()
    };

    // A retry answering a question this command put.
    if let Some(p) = request.request_state.as_deref().and_then(|s| open(s, tool, args)) {
        if p.kind == KEY_LEVEL {
            return match answer_of(request, KEY_LEVEL, p.asked_ms, now) {
                Answer::Accepted(c) => match authority::apply_level_answer(&c) {
                    Ok(a) => text_result(show(&a)),
                    Err(e) => error_result(e),
                },
                Answer::Refused => text_result("The player left the authority as it was."),
                Answer::Unseen(why) => {
                    mark_formless(ctx, &why);
                    error_result("This client couldn't show the question. The player sets the level in Team Ops ▸ System ▸ Agent.")
                }
            };
        }
        if p.kind == KEY_SUGGESTION {
            let yes = match answer_of(request, KEY_SUGGESTION, p.asked_ms, now) {
                Answer::Accepted(c) => c.get("answer").and_then(|a| a.as_str()) == Some(authority::ANSWER_YES),
                Answer::Refused => false,
                Answer::Unseen(why) => {
                    mark_formless(ctx, &why);
                    return error_result("This client couldn't show the question. Suggest it in chat; the player changes it in Team Ops ▸ System ▸ Agent.");
                }
            };
            if !yes {
                board_feed::push(app, Severity::Notice, "authority", format!("Player declined: {}", p.summary));
                return text_result("The player said no; the authority is unchanged. Don't suggest it again today.");
            }
            let Some(proposal) = p.proposal.and_then(|v| serde_json::from_value::<Authority>(v).ok()) else {
                return error_result("The suggestion couldn't be read back; nothing changed.");
            };
            return match authority::set(proposal, Source::Player, "player") {
                Ok(a) => {
                    board_feed::push(app, Severity::Notice, "authority", format!("Player accepted: {}", p.summary));
                    text_result(show(&a))
                }
                Err(e) => error_result(e),
            };
        }
    }

    match action {
        "show" => text_result(show(&authority::get())),
        "ask" => {
            if !can_ask_in_client(ctx) {
                return error_result("This client can't show forms; the player sets the level in Team Ops.");
            }
            authority::note_level_asked(now);
            let pending = Pending { kind: KEY_LEVEL.into(), retire: String::new(), summary: String::new(), spend_ualpha: None, proposal: None, asked_ms: 0.0 };
            input_required(KEY_LEVEL, "How much should I run?", authority::level_schema(), &pending, tool, args)
        }
        "set" => {
            let Some(doc) = cfg.get("document") else { return error_result("set needs config.document (the authority to apply)") };
            let to: Authority = match serde_json::from_value(doc.clone()) {
                Ok(a) => a,
                Err(e) => return error_result(format!("document isn't an authority setting: {e}")),
            };
            match authority::set(to, Source::Agent, "agent") {
                Ok(a) => {
                    board_feed::push(app, Severity::Notice, "authority", format!("Agent lowered its own authority: {}", a.summary(now, authority::questions_left(now))));
                    text_result(show(&a))
                }
                Err(e) => error_result(e),
            }
        }
        "suggest" => {
            let Some(level) = cfg.get("level").and_then(|v| v.as_str()).and_then(Level::parse) else {
                return error_result("suggest needs config.level (advisor|copilot|commander|autonomous)");
            };
            let area = cfg.get("area").and_then(|v| v.as_str()).and_then(Area::parse);
            let reason = cfg.get("reason").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let from = authority::get();
            let mut to = from.clone();
            match area {
                Some(a) => {
                    to.overrides.insert(a, level);
                }
                None => {
                    to.level = Some(level);
                    to.overrides.clear();
                }
            }
            let scope = area.map(|a| a.id().to_string()).unwrap_or_else(|| "everything".into());
            if !from.raises(&to) {
                // Lowering is the agent's to do.
                return match authority::set(to, Source::Agent, "agent") {
                    Ok(a) => {
                        board_feed::push(app, Severity::Notice, "authority", format!("Agent stepped down to {} for {scope}: {reason}", level.label()));
                        text_result(show(&a))
                    }
                    Err(e) => error_result(e),
                };
            }
            if !authority::suggestion_allowed(now) {
                return text_result("Not asked: a change of authority can be suggested once a day, and today's was already made.");
            }
            if !can_ask_in_client(ctx) {
                return error_result("This client can't show forms; suggest it in chat, and the player changes it in Team Ops.");
            }
            authority::note_suggestion(now);
            let summary = format!("move {scope} to {}", level.label());
            let message = if reason.is_empty() {
                format!("Should I {summary}?")
            } else {
                format!("{reason} Should I {summary}?")
            };
            let pending = Pending {
                kind: KEY_SUGGESTION.into(),
                retire: String::new(),
                summary: summary.clone(),
                spend_ualpha: None,
                proposal: serde_json::to_value(&to).ok(),
                asked_ms: 0.0,
            };
            board_feed::push(app, Severity::Notice, "authority", format!("Agent suggested: {summary}"));
            input_required(KEY_SUGGESTION, &message, authority::suggestion_schema(), &pending, tool, args)
        }
        other => error_result(format!("Unknown authority action '{other}'. Use show, ask, set or suggest.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending() -> Pending {
        Pending {
            kind: KEY_DECISION.into(),
            retire: "combat.raid".into(),
            summary: "Raid planet 2-7".into(),
            spend_ualpha: None,
            proposal: None,
            asked_ms: 0.0,
        }
    }

    #[test]
    fn sealed_state_opens_only_for_the_same_call() {
        let args = json!({"action": "raid", "args": {"target_id": "2-7"}});
        let sealed = seal(&pending(), "structs_action", &args);
        assert_eq!(open(&sealed, "structs_action", &args), Some(pending()));
        // Same answer, different target: refused.
        let other = json!({"action": "raid", "args": {"target_id": "2-70"}});
        assert_eq!(open(&sealed, "structs_action", &other), None);
        assert_eq!(open(&sealed, "structs_strike", &args), None);
        // Tampered.
        let mut bad = sealed.clone();
        bad.push('x');
        assert_eq!(open(&bad, "structs_action", &args), None);
    }

    #[test]
    fn a_form_request_is_a_valid_elicitation_on_the_wire() {
        let r = form_request("Raid planet 2-7. Go ahead?", authority::decision_schema());
        let v = serde_json::to_value(&r).unwrap();
        assert_eq!(v["method"], "elicitation/create");
        assert_eq!(v["params"]["mode"], "form");
        assert_eq!(v["params"]["requestedSchema"]["required"][0], "answer");
        let ir = InputRequiredResult::new(Some([("decision".to_string(), r)].into()), Some("s".into()));
        let w = serde_json::to_value(&ir).unwrap();
        assert_eq!(w["resultType"], "input_required");
        assert_eq!(w["requestState"], "s");
    }

    #[test]
    fn an_instant_or_cancelled_answer_is_unseen_not_a_no() {
        let with = |action: &str| {
            let mut req = CallToolRequestParams::new("structs_players");
            let mut r = rmcp::model::InputResponses::new();
            r.insert("decision".into(), json!({"action": action}));
            req.input_responses = Some(r);
            req
        };
        // The host declined in 300 ms: the player never saw it.
        assert!(matches!(answer_of(&with("decline"), "decision", 1_000.0, 1_300.0), Answer::Unseen(_)));
        // A decline after reading it is a real no.
        assert_eq!(answer_of(&with("decline"), "decision", 1_000.0, 9_000.0), Answer::Refused);
        // Cancel or nothing at all: unseen.
        assert!(matches!(answer_of(&with("cancel"), "decision", 1_000.0, 9_000.0), Answer::Unseen(_)));
        let empty = CallToolRequestParams::new("structs_players");
        assert!(matches!(answer_of(&empty, "decision", 1_000.0, 9_000.0), Answer::Unseen(_)));
        let mut ok = with("accept");
        ok.input_responses.as_mut().unwrap().insert("decision".into(), json!({"action": "accept", "content": {"answer": "yes"}}));
        assert_eq!(answer_of(&ok, "decision", 1_000.0, 1_100.0), Answer::Accepted(json!({"answer": "yes"})));
    }

    #[test]
    fn the_question_time_rides_in_the_sealed_state() {
        let args = json!({"command": "autoraid"});
        let before = authority::now_ms();
        let r = input_required(KEY_DECISION, "q", authority::decision_schema(), &pending(), "structs_players", &args);
        let CallToolResponse::InputRequired(ir) = r else { panic!("not an input request") };
        let p = open(ir.request_state.as_deref().unwrap(), "structs_players", &args).unwrap();
        assert!(p.asked_ms >= before);
    }

    #[test]
    fn only_an_accept_carries_an_answer() {
        let mut req = CallToolRequestParams::new("structs_action");
        let mut responses = rmcp::model::InputResponses::new();
        responses.insert("decision".into(), json!({"action": "decline"}));
        req.input_responses = Some(responses.clone());
        assert_eq!(accepted_content(&req, "decision"), None);
        responses.insert("decision".into(), json!({"action": "accept", "content": {"answer": "yes"}}));
        req.input_responses = Some(responses);
        assert_eq!(accepted_content(&req, "decision"), Some(json!({"answer": "yes"})));
    }
}
