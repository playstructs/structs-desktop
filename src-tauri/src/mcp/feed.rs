//! The attributed feed: one `FeedLine` per thing that happened, said once and
//! drawn the same in Sitrep, ⌘K, a Dossier's Activity and a result line
//! (DESIGN §1 rule 6).
//!
//! * **Attribution.** Every line names its actor: YOU (a window of this app),
//!   AGENT (a call through the MCP server), ORDER ‹name› (a loop), GUILD
//!   (a guild member's act that concerns us), THEM (a hostile act on us) or
//!   REGISTRY (the record's own voice about an object). A transaction's actor
//!   comes from its ledger context (`mandate::loop_of`) and from the scope it
//!   was signed in: [`as_agent`] wraps every MCP tool call, [`as_window`]
//!   wraps the window commands that sign. A loop context is always its ORDER,
//!   whatever scope it ran under.
//! * **Folds.** A raid on one of our planets is ONE line with a span
//!   (`03:10–03:14 THEM Kestrin raided 2-4410 · …`); its frames are that
//!   line's `lines`, newest first. A raid on the primary's planet is `pinned`
//!   until opened ([`mcp_feed_open`]). Hits outside a raid fold per planet
//!   for ten minutes, so a volley is one line, not twenty.
//! * **Durable.** Lines live in memory (newest 5000) and in the telemetry
//!   database (`state.db`, table `feed_lines`, 30 days), written off-thread.
//!   `left_at_ms` (Since you left) is a small JSON file beside the configs.
//!
//! Lines reach windows as `AppEvent::FeedLine`; a line whose `id` a window
//! already holds REPLACES it (a fold grew, a pin was opened).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};

use crate::hasher::types::now_millis;

// ── The line ─────────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Actor {
    You,
    Agent,
    Order,
    Guild,
    Them,
    Registry,
}

impl Actor {
    pub fn as_str(self) -> &'static str {
        match self {
            Actor::You => "YOU",
            Actor::Agent => "AGENT",
            Actor::Order => "ORDER",
            Actor::Guild => "GUILD",
            Actor::Them => "THEM",
            Actor::Registry => "REGISTRY",
        }
    }
}

/// A link to an object's Dossier. `kind`/`id`/`label` for any subject; a
/// struct also carries `type`, `slot` and `owner` so the UI can name it with
/// `StructsRef` (§2e) instead of printing its id.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Ref {
    pub kind: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(rename = "type", default, skip_serializing_if = "Option::is_none")]
    pub type_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
}

impl Ref {
    pub fn new(kind: &str, id: &str, label: Option<String>) -> Ref {
        Ref { kind: kind.into(), id: id.into(), label, ..Default::default() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Span {
    pub from_ms: f64,
    pub to_ms: f64,
}

/// Goes somewhere (`Map ›`, `Log ›`, `Room ›`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Door {
    pub label: String,
    pub kind: String,
    pub id: String,
}

/// The line's one inverse (§5c). `act` + `args` are an `mcp_struct_act`
/// action and its args (`args.player` is the signer); `charge` is what it
/// costs; `until_block` is the block it becomes payable — before it the UI
/// draws it dim (`.lb.na`, `at block N`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Inverse {
    pub label: String,
    pub act: String,
    pub args: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub charge: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until_block: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FeedLine {
    pub id: String,
    /// When it happened (for a fold: when it started).
    pub t_ms: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub span: Option<Span>,
    pub actor: Actor,
    /// The Order's name when `actor` is ORDER (`Patrol`, `Response`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<Ref>,
    /// Other objects the words name (a defender, an attacker).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub refs: Vec<Ref>,
    /// Everything after the actor (and the Order's name): the full sentence,
    /// ids included verbatim so the UI can link each ref where it appears.
    pub words: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub door: Option<Door>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inverse: Option<Inverse>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub severity: Option<String>,
    /// A fold's own lines, newest first (`Show N lines`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<FeedLine>,
    /// A fold still taking lines (a raid in progress).
    #[serde(default, skip_serializing_if = "is_false")]
    pub live: bool,
    /// A refusal's chain words and code — for the line's ⋯ only, never the
    /// line itself (§5c Refusal).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub more: Option<Value>,
    /// Which fold this line heads (`raid:2-4410`). Internal; harmless to JS.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fold_key: Option<String>,
    /// P6-S: its routing row has Feed off (B14:3). Computed when sent, never
    /// stored: the record keeps it (Activity, Ledger); the stream skips it.
    #[serde(default, skip_serializing_if = "is_false")]
    pub quiet: bool,
}

fn is_false(b: &bool) -> bool {
    !*b
}

impl FeedLine {
    pub fn new(actor: Actor, words: impl Into<String>) -> FeedLine {
        FeedLine {
            id: String::new(),
            t_ms: now_millis(),
            block: None,
            span: None,
            actor,
            order: None,
            subject: None,
            refs: Vec::new(),
            words: words.into(),
            door: None,
            inverse: None,
            pinned: false,
            severity: None,
            lines: Vec::new(),
            live: false,
            more: None,
            fold_key: None,
            quiet: false,
        }
    }
    /// The time a log sorts it by: a fold's last line, else its own time.
    pub fn last_ms(&self) -> f64 {
        self.span.as_ref().map(|s| s.to_ms.max(self.t_ms)).unwrap_or(self.t_ms)
    }
    /// Does this line (or one folded under it) concern `id`?
    fn names(&self, id: &str) -> bool {
        self.subject.as_ref().is_some_and(|s| s.id == id)
            || self.refs.iter().any(|r| r.id == id)
            || self.door.as_ref().is_some_and(|d| d.id == id)
            || self.lines.iter().any(|l| l.names(id))
    }
}

static SEQ: AtomicU64 = AtomicU64::new(0);

fn next_id(t_ms: f64) -> String {
    format!("fl-{}-{}", t_ms as u64, SEQ.fetch_add(1, Ordering::Relaxed))
}

// ── Attribution ──────────────────────────────────────────────────────────────

/// Who is signing, as the code path that signs knows it.
#[derive(Clone, Debug, PartialEq)]
pub enum Scope {
    /// A call through the MCP server.
    Agent,
    /// A window of this app (its label).
    Window(String),
}

tokio::task_local! {
    static SCOPE: Scope;
}

/// Run `f` as the agent: every transaction it signs is AGENT's (unless its
/// context names a loop). Wraps each MCP tool call.
pub async fn as_agent<F: std::future::Future>(f: F) -> F::Output {
    SCOPE.scope(Scope::Agent, f).await
}

/// Run `f` as the player at window `label`: its transactions are YOU.
pub async fn as_window<F: std::future::Future>(label: &str, f: F) -> F::Output {
    SCOPE.scope(Scope::Window(label.to_string()), f).await
}

fn current_scope() -> Option<Scope> {
    SCOPE.try_with(|s| s.clone()).ok()
}

// ── Phase 4 (ticket_acts): one line per multi-message act ──
tokio::task_local! {
    static QUIET: ();
}

/// Run `f` with its per-transaction lines muted: a Ticket act that signs
/// several messages (a Sell, a Feed) writes ONE line itself, its result.
pub async fn as_quiet<F: std::future::Future>(f: F) -> F::Output {
    QUIET.scope((), f).await
}

fn quiet() -> bool {
    QUIET.try_with(|_| ()).is_ok()
}
// ── end Phase 4 ──

/// Who is acting right now, for a write that signs nothing (a config change,
/// a hold): AGENT inside an MCP tool call, otherwise YOU (only a window
/// calls a Tauri command).
pub fn acting_actor() -> Actor {
    match current_scope() {
        Some(Scope::Agent) => Actor::Agent,
        _ => Actor::You,
    }
}

/// The Order a loop context belongs to, by its DESIGN §2 name. `None` = not
/// a loop.
pub fn order_of(context: &str) -> Option<String> {
    let head = crate::mcp::mandate::loop_of(context).trim();
    let name = match head {
        "auto_harvest" | "pow_complete" | "auto_refine" => "Harvest",
        "auto_build" => "Build",
        "auto_defend" | "home_guard" => "Defend",
        "auto_response" | "auto_counterattack" | "auto_retreat_if_cmd_below" => "Response",
        "hunt" | "auto_raid_hunt" => "Patrol",
        "auto_infuse" => "Infuse",
        "auto_sweep" | "sweep" | "sweep_alpha" => "Sweep",
        "auto_replicate" | "replicate" | "replication" => "Replicate",
        "crew_submit" | "crew_accept" => "Cluster sign",
        "delegation" => "Delegation",
        "watchdog" => "Damage control",
        "cmd_rebuild" | "auto_rebuild_losses" => "Rebuild losses",
        "keep_powered" | "energy_keep" => "Keep me powered",
        h if h.starts_with("auto_raid") => "Raid",
        h if h.starts_with("crew_") => "Cluster work",
        h if h.starts_with("auto_") => {
            let rest = &h[5..];
            let mut c = rest.chars();
            return c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str());
        }
        _ => return None,
    };
    Some(name.to_string())
}

/// Heads that only the agent's tools use. Anything else that signs outside
/// a scope came from a Tauri command, which only a window of this app calls.
const AGENT_HEADS: &[&str] = &["mcp", "players_act", "launch", "strike", "sequence", "mass_action", "agent"];

/// The actor (and Order name) of a transaction signed under `context` in
/// `scope`. Pure: the attribution table.
pub fn actor_of(context: &str, scope: Option<&Scope>) -> (Actor, Option<String>) {
    if let Some(order) = order_of(context) {
        return (Actor::Order, Some(order));
    }
    match scope {
        Some(Scope::Window(_)) => (Actor::You, None),
        Some(Scope::Agent) => (Actor::Agent, None),
        None => {
            let head = crate::mcp::mandate::loop_of(context).trim();
            if AGENT_HEADS.contains(&head) {
                (Actor::Agent, None)
            } else {
                (Actor::You, None)
            }
        }
    }
}

// ── Names ────────────────────────────────────────────────────────────────────

/// A player's name for people: the primary's own, a replicant's callsign,
/// the snapshot's username, else the id.
pub fn name_of(pid: &str) -> String {
    if pid.is_empty() {
        return String::new();
    }
    if let Ok(gs) = crate::game_state::GAME_STATE.read() {
        if gs.player_id.as_deref() == Some(pid) {
            if let Some(n) = gs.player_name.clone().filter(|n| !n.trim().is_empty()) {
                return n;
            }
        }
    }
    if let Ok(reg) = crate::mcp::virtual_players::REGISTRY.read() {
        if let Some(p) = reg.players.iter().find(|p| p.player_id.as_deref() == Some(pid)) {
            if !p.name.trim().is_empty() {
                return p.name.clone();
            }
        }
    }
    crate::mcp::perception::with_snapshot(|s| {
        s.player_row(pid)
            .and_then(|r| r.get("username").or_else(|| r.get("name")))
            .and_then(|v| v.as_str())
            .filter(|n| !n.trim().is_empty())
            .map(String::from)
    })
    .flatten()
    .unwrap_or_else(|| pid.to_string())
}

/// A struct's chain type name (`Command Ship`, `Starfighter`) and slot,
/// from the snapshot and the synced catalogue.
pub fn struct_facts(sid: &str) -> (Option<String>, Option<u64>, Option<String>) {
    let row = crate::mcp::perception::with_snapshot(|s| s.struct_row(sid).cloned()).flatten();
    let Some(row) = row else { return (None, None, None) };
    let ty = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.struct_types.get(&row.type_id).map(|t| t.name.clone()));
    (ty, Some(row.slot), Some(row.owner))
}

fn struct_ref(sid: &str) -> Ref {
    let (ty, slot, owner) = struct_facts(sid);
    Ref { kind: "struct".into(), id: sid.into(), label: None, type_name: ty, slot, owner }
}

/// `Starfighter 5-9040`, or the bare id when the type is not known.
fn typed(r: &Ref) -> String {
    match &r.type_name {
        Some(t) => format!("{t} {}", r.id),
        None => r.id.clone(),
    }
}

// ── Words for a transaction ──────────────────────────────────────────────────

fn field(p: &Value, keys: &[&str]) -> String {
    for k in keys {
        match p.get(*k) {
            Some(Value::String(s)) if !s.is_empty() => return s.clone(),
            Some(Value::Array(a)) => {
                if let Some(s) = a.first().and_then(|v| v.as_str()) {
                    return s.to_string();
                }
            }
            Some(Value::Number(n)) => return n.to_string(),
            _ => {}
        }
    }
    String::new()
}

/// `MsgAllocationCreate` / `allocation_create` → `allocation create`.
fn humanize(action: &str) -> String {
    let name = action.rsplit('.').next().unwrap_or(action);
    let name = name.strip_prefix("Msg").unwrap_or(name);
    let mut out = String::new();
    for (i, c) in name.chars().enumerate() {
        if c == '_' {
            out.push(' ');
        } else if c.is_uppercase() {
            if i > 0 && !out.ends_with(' ') {
                out.push(' ');
            }
            out.extend(c.to_lowercase());
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

fn capital(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// What a transaction says on its line. `refs_of` names a struct id
/// (tests pass a table; the app reads the snapshot).
pub struct TxWords {
    pub words: String,
    pub subject: Option<Ref>,
    pub refs: Vec<Ref>,
    pub inverse: Option<Inverse>,
}

/// Pure: the line for `action` (a type URL or a webview action) with
/// `payload`, signed as `player` at `block`. `err` = the refusal's short
/// words when it did not land.
pub fn tx_words(
    action: &str,
    payload: &Value,
    player: &str,
    block: Option<u64>,
    err: Option<&str>,
    refs_of: &dyn Fn(&str) -> Ref,
) -> TxWords {
    let name = action.rsplit('.').next().unwrap_or(action);
    let refused = |verb: &str, subj: &str, why: &str| format!("{verb} {subj} not sent · {why}");
    let why = err.unwrap_or("");
    let inv = |label: &str, act: &str, args: Value, charge: Option<u64>| {
        Some(Inverse {
            label: label.into(),
            act: act.into(),
            args,
            charge,
            // A charged inverse is payable once the battery holds its cost:
            // the act just emptied it at `block`.
            until_block: match (charge, block) {
                (Some(c), Some(b)) if c > 0 => Some(b + c),
                _ => None,
            },
        })
    };
    match name {
        "MsgStructDefenseSet" | "struct_defense_set" => {
            let d = refs_of(&field(payload, &["defenderStructId", "defender_struct_id", "defender_id"]));
            let p = refs_of(&field(payload, &["protectedStructId", "protected_struct_id", "protected_id"]));
            if err.is_some() {
                return TxWords { words: refused("Guard", &p.id, why), subject: Some(p), refs: vec![d], inverse: None };
            }
            TxWords {
                words: format!("guarded {} with {}", p.id, typed(&d)),
                inverse: inv("Undo (Clear guard)", "defense_clear", json!({ "player": player, "defender_id": d.id }), Some(1)),
                subject: Some(p),
                refs: vec![d],
            }
        }
        "MsgStructDefenseClear" | "struct_defense_clear" => {
            let d = refs_of(&field(payload, &["defenderStructId", "defender_struct_id", "defender_id"]));
            if err.is_some() {
                return TxWords { words: refused("Clear guard", &d.id, why), subject: Some(d), refs: vec![], inverse: None };
            }
            TxWords { words: format!("cleared guard · {}", typed(&d)), subject: Some(d), refs: vec![], inverse: None }
        }
        "MsgStructActivate" | "struct_activate" => {
            let s = refs_of(&field(payload, &["structId", "struct_id"]));
            if err.is_some() {
                return TxWords { words: refused("Activate", &s.id, why), subject: Some(s), refs: vec![], inverse: None };
            }
            TxWords {
                words: format!("activated {}", typed(&s)),
                inverse: inv("Undo (Deactivate)", "deactivate", json!({ "player": player, "struct_id": s.id }), None),
                subject: Some(s),
                refs: vec![],
            }
        }
        "MsgStructDeactivate" | "struct_deactivate" => {
            let s = refs_of(&field(payload, &["structId", "struct_id"]));
            if err.is_some() {
                return TxWords { words: refused("Deactivate", &s.id, why), subject: Some(s), refs: vec![], inverse: None };
            }
            TxWords {
                words: format!("deactivated {}", typed(&s)),
                inverse: inv("Undo (Activate)", "activate", json!({ "player": player, "struct_id": s.id }), Some(2)),
                subject: Some(s),
                refs: vec![],
            }
        }
        "MsgStructAttack" | "struct_attack" => {
            let a = refs_of(&field(payload, &["operatingStructId", "operating_struct_id", "attacker_id"]));
            let t = refs_of(&field(payload, &["targetStructId", "target_struct_id", "target_id"]));
            if err.is_some() {
                return TxWords { words: refused("Attack", &t.id, why), subject: Some(t), refs: vec![a], inverse: None };
            }
            TxWords { words: format!("attacked {} with {}", typed(&t), typed(&a)), subject: Some(t), refs: vec![a], inverse: None }
        }
        "MsgStructMove" | "struct_move" => {
            let s = refs_of(&field(payload, &["structId", "struct_id"]));
            if err.is_some() {
                return TxWords { words: refused("Move", &s.id, why), subject: Some(s), refs: vec![], inverse: None };
            }
            TxWords { words: format!("moved {}", typed(&s)), subject: Some(s), refs: vec![], inverse: None }
        }
        "MsgFleetMove" | "fleet_move" => {
            let f = field(payload, &["fleetId", "fleet_id"]);
            let to = field(payload, &["destinationLocationId", "destination_id", "destination"]);
            let subject = Some(Ref::new("fleet", &f, None));
            let refs = if to.is_empty() { vec![] } else { vec![Ref::new("planet", &to, None)] };
            if err.is_some() {
                return TxWords { words: refused("Move", &f, why), subject, refs, inverse: None };
            }
            TxWords { words: format!("sent fleet {f} to {to}"), subject, refs, inverse: None }
        }
        _ => {
            let what = humanize(action);
            if err.is_some() {
                return TxWords { words: format!("{} not sent · {why}", capital(&what)), subject: None, refs: vec![], inverse: None };
            }
            TxWords { words: format!("signed {what}"), subject: None, refs: vec![], inverse: None }
        }
    }
}

/// The refusal's words for the line: the translated error's first clause.
fn short_reason(translated: &str) -> String {
    let t = translated.trim();
    let cut = t.find(|c| c == '.' || c == '\n').unwrap_or(t.len());
    let s = t[..cut].trim();
    let s = if s.is_empty() { t } else { s };
    let mut c = s.chars();
    c.next().map(|f| f.to_lowercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

// ── The store ────────────────────────────────────────────────────────────────

const CAP: usize = 5000;
const CHILD_CAP: usize = 60;
const RETENTION_MS: f64 = 30.0 * 86_400_000.0;
/// Hits outside a raid join one line while they keep coming.
const HIT_FOLD_MS: f64 = 10.0 * 60_000.0;

/// What a query asks for.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Query {
    #[serde(default)]
    pub since_ms: Option<f64>,
    #[serde(default)]
    pub until_ms: Option<f64>,
    #[serde(default)]
    pub subject: Option<SubjectQ>,
    #[serde(default)]
    pub actor: Option<String>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct SubjectQ {
    /// Accepted for the contract's shape; ids already carry their kind.
    #[serde(default)]
    #[allow(dead_code)]
    pub kind: Option<String>,
    pub id: String,
}

#[derive(Default)]
pub struct Store {
    /// Oldest first.
    lines: Vec<FeedLine>,
}

impl Store {
    /// Add a line (assigning its id). Returns the stored copy.
    pub fn push(&mut self, mut line: FeedLine) -> FeedLine {
        if line.id.is_empty() {
            line.id = next_id(line.t_ms);
        }
        if self.lines.len() >= CAP {
            self.lines.remove(0);
        }
        self.lines.push(line.clone());
        line
    }

    fn find_mut(&mut self, id: &str) -> Option<&mut FeedLine> {
        self.lines.iter_mut().rev().find(|l| l.id == id)
    }

    /// The fold `key` that may still take a line at `now`: a live one, or
    /// one whose last line is within `window_ms`.
    pub fn open_fold(&self, key: &str, now: f64, window_ms: f64) -> Option<&FeedLine> {
        self.lines
            .iter()
            .rev()
            .find(|l| l.fold_key.as_deref() == Some(key) && (l.live || now - l.last_ms() <= window_ms))
    }

    /// Fold `child` under the open fold `key`, or start one from `parent`.
    /// `recompose` rewrites the head's words after the child lands. Returns
    /// the head.
    pub fn fold(
        &mut self,
        key: &str,
        window_ms: f64,
        mut child: FeedLine,
        parent: impl FnOnce(&FeedLine) -> FeedLine,
        recompose: impl FnOnce(&mut FeedLine),
    ) -> FeedLine {
        if child.id.is_empty() {
            child.id = next_id(child.t_ms);
        }
        let open = self.open_fold(key, child.t_ms, window_ms).map(|l| l.id.clone());
        let id = match open {
            Some(id) => id,
            None => {
                let mut head = parent(&child);
                head.fold_key = Some(key.to_string());
                head.t_ms = child.t_ms;
                head.span = Some(Span { from_ms: child.t_ms, to_ms: child.t_ms });
                self.push(head).id
            }
        };
        let Some(head) = self.find_mut(&id) else { return child };
        let t = child.t_ms;
        head.lines.insert(0, child);
        head.lines.truncate(CHILD_CAP);
        if let Some(span) = head.span.as_mut() {
            span.to_ms = span.to_ms.max(t);
        }
        recompose(head);
        head.clone()
    }

    /// Close a live fold (a raid ended). Returns the head if one was open.
    pub fn close(&mut self, key: &str) -> Option<FeedLine> {
        let head = self.lines.iter_mut().rev().find(|l| l.fold_key.as_deref() == Some(key) && l.live)?;
        head.live = false;
        Some(head.clone())
    }

    /// Unpin a line: its THEM act has been seen.
    pub fn open(&mut self, id: &str) -> Option<FeedLine> {
        let l = self.find_mut(id)?;
        l.pinned = false;
        Some(l.clone())
    }

    /// Lines matching `q`, pinned first, then newest first by last line.
    pub fn query(&self, q: &Query) -> Vec<FeedLine> {
        let limit = q.limit.unwrap_or(200).clamp(1, 1000);
        let actor = q.actor.as_deref().map(|a| a.trim()).filter(|a| !a.is_empty());
        let mut out: Vec<&FeedLine> = self
            .lines
            .iter()
            .filter(|l| q.since_ms.map_or(true, |s| l.last_ms() >= s))
            .filter(|l| q.until_ms.map_or(true, |u| l.t_ms <= u))
            .filter(|l| q.subject.as_ref().map_or(true, |s| l.names(&s.id)))
            .filter(|l| match actor {
                None => true,
                Some(a) => {
                    let (word, order) = a.split_once(' ').map(|(w, o)| (w, Some(o.trim()))).unwrap_or((a, None));
                    l.actor.as_str().eq_ignore_ascii_case(word)
                        && order.map_or(true, |o| l.order.as_deref().is_some_and(|n| n.eq_ignore_ascii_case(o)))
                }
            })
            .collect();
        out.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.last_ms().total_cmp(&a.last_ms())));
        out.into_iter().take(limit).cloned().collect()
    }

    pub fn all(&self) -> &[FeedLine] {
        &self.lines
    }
}

/// An Order's newest line: `(t_ms, words)` (the Orders row's last act).
pub fn last_order_line(order: &str) -> Option<(f64, String)> {
    store()
        .all()
        .iter()
        .rev()
        .find(|l| l.actor == Actor::Order && l.order.as_deref().is_some_and(|o| o.eq_ignore_ascii_case(order)))
        .map(|l| (l.last_ms(), l.words.clone()))
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| Mutex::new(Store::default()));
static LOADED: OnceLock<()> = OnceLock::new();
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

fn store() -> std::sync::MutexGuard<'static, Store> {
    ensure_loaded();
    STORE.lock().unwrap_or_else(|e| e.into_inner())
}

// ── Persistence (state.db, table feed_lines) ─────────────────────────────────

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS feed_lines (
  id      TEXT PRIMARY KEY,
  t_ms    REAL NOT NULL,
  last_ms REAL NOT NULL,
  body    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feed_lines_last ON feed_lines(last_ms);
";

fn open_db() -> Option<rusqlite::Connection> {
    let path = crate::mcp::telemetry::db_path()?;
    if let Some(p) = path.parent() {
        let _ = std::fs::create_dir_all(p);
    }
    let conn = rusqlite::Connection::open(path).ok()?;
    let _ = conn.pragma_update(None, "journal_mode", "WAL");
    let _ = conn.pragma_update(None, "busy_timeout", 2000);
    conn.execute_batch(SCHEMA).ok()?;
    Some(conn)
}

static WRITER: LazyLock<Option<std::sync::mpsc::SyncSender<FeedLine>>> = LazyLock::new(|| {
    let (tx, rx) = std::sync::mpsc::sync_channel::<FeedLine>(1024);
    std::thread::Builder::new()
        .name("feed-writer".into())
        .spawn(move || {
            let Some(conn) = open_db() else {
                for _ in rx {}
                return;
            };
            let _ = conn.execute("DELETE FROM feed_lines WHERE last_ms < ?1", [now_millis() - RETENTION_MS]);
            let mut n: u64 = 0;
            for line in rx {
                let body = serde_json::to_string(&line).unwrap_or_default();
                let _ = conn.execute(
                    "INSERT OR REPLACE INTO feed_lines (id, t_ms, last_ms, body) VALUES (?1,?2,?3,?4)",
                    rusqlite::params![line.id, line.t_ms, line.last_ms(), body],
                );
                n += 1;
                if n % 500 == 0 {
                    let _ = conn.execute("DELETE FROM feed_lines WHERE last_ms < ?1", [now_millis() - RETENTION_MS]);
                }
            }
        })
        .ok()?;
    Some(tx)
});

fn persist(line: &FeedLine) {
    if cfg!(test) {
        return;
    }
    if let Some(tx) = WRITER.as_ref() {
        let _ = tx.try_send(line.clone());
    }
}

fn ensure_loaded() {
    LOADED.get_or_init(|| {
        if cfg!(test) {
            return;
        }
        let Some(conn) = open_db() else { return };
        let since = now_millis() - RETENTION_MS;
        let rows: Vec<FeedLine> = conn
            .prepare("SELECT body FROM feed_lines WHERE last_ms >= ?1 ORDER BY last_ms DESC LIMIT ?2")
            .and_then(|mut st| {
                let it = st.query_map(rusqlite::params![since, CAP as i64], |r| r.get::<_, String>(0))?;
                Ok(it.filter_map(|r| r.ok()).filter_map(|b| serde_json::from_str::<FeedLine>(&b).ok()).collect())
            })
            .unwrap_or_default();
        if let Ok(mut s) = STORE.lock() {
            let mut restored: Vec<FeedLine> = rows.into_iter().rev().collect();
            // A fold that was live when the app quit is not live now: the
            // raid's end may have been missed. Its words stand.
            for l in restored.iter_mut() {
                l.live = false;
            }
            restored.extend(std::mem::take(&mut s.lines));
            s.lines = restored;
        }
    });
}

// ── Since you left ───────────────────────────────────────────────────────────

const MARK_FILE: &str = "feed_mark.json";

#[derive(Default, Serialize, Deserialize)]
struct Mark {
    #[serde(default)]
    left_at_ms: Option<f64>,
}

static MARK: LazyLock<Mutex<Option<f64>>> = LazyLock::new(|| {
    let m: Mark = if cfg!(test) { Mark::default() } else { crate::mcp::config_store::load_config(MARK_FILE) };
    Mutex::new(m.left_at_ms)
});

pub fn left_at() -> Option<f64> {
    MARK.lock().ok().and_then(|m| *m)
}

fn set_left_at(at_ms: f64) -> f64 {
    if let Ok(mut m) = MARK.lock() {
        *m = Some(at_ms);
    }
    if !cfg!(test) {
        crate::mcp::config_store::save_config(MARK_FILE, &Mark { left_at_ms: Some(at_ms) });
    }
    at_ms
}

// ── Emitting ─────────────────────────────────────────────────────────────────

fn emit(line: &FeedLine) {
    persist(line);
    // P6-S: the line's routing row (B14:3) — fire its Alert / HUD / Sound /
    // OS, and mark it quiet when the row's Feed is off.
    let row = route_of(line);
    if let Some(row) = row {
        if FIRES_FROM_FEED.contains(&row) && !line.live {
            let target = line.door.as_ref().map(|d| d.id.clone()).or_else(|| line.subject.as_ref().map(|s| s.id.clone()));
            let os_here = !matches!(row, "raid_outcome" | "system_degraded");
            crate::notifications::fire(row, &line.id, &line.words, target.as_deref(), os_here);
        }
    }
    if let Some(app) = APP.get() {
        let mut out = line.clone();
        out.quiet = row.is_some_and(|r| !crate::notifications::routed(r, "feed"));
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::FeedLine(out));
    }
}

// ── P6-S · a line's routing row (B14:3) ──────────────────────────────────────

/// Rows a feed line fires itself (the others fire from Needs you or their
/// own source and only take the Feed column here).
const FIRES_FROM_FEED: &[&str] = &[
    "raid_outcome", "raid_end_ours", "order_blocked", "agent_acted", "order_acted",
    "seat_hold", "signing_failed", "cluster_bounty", "system_degraded",
];

/// Pure: which routing row a line belongs to. `None` = no row (it always
/// shows).
pub fn route_of(l: &FeedLine) -> Option<&'static str> {
    let w = l.words.as_str();
    let raid_head = l.fold_key.as_deref().is_some_and(|k| k.starts_with("raid:"));
    if raid_head && l.actor == Actor::Them {
        return Some(if l.live { "raid_on_us" } else { "raid_outcome" });
    }
    let raid_end = w.starts_with("Raid ") && ["· landed", "· voided", "· attacker defeated", "· attacker left", "· called off"].iter().any(|e| w.contains(e));
    if raid_end && l.actor != Actor::Them && l.actor != Actor::Registry {
        return Some("raid_end_ours");
    }
    if w.contains("bounty") && w.contains("owed") {
        return Some("cluster_bounty");
    }
    match l.actor {
        Actor::Agent => Some("agent_acted"),
        Actor::Order if l.order.as_deref() == Some("Damage control") => Some("system_degraded"),
        Actor::Order if w.contains("blocked by") => Some("order_blocked"),
        Actor::Order => Some("order_acted"),
        Actor::You if l.more.is_some() => Some("signing_failed"),
        Actor::Guild if w.contains("\u{2019}s seat") || w.contains("'s seat") => Some("seat_hold"),
        Actor::Guild if w.contains("asked to join") => Some("join_request"),
        _ => None,
    }
}

/// Lines as a read returns them: `quiet` set from the routes now.
fn routed_lines(mut lines: Vec<FeedLine>) -> Vec<FeedLine> {
    for l in lines.iter_mut() {
        l.quiet = route_of(l).is_some_and(|r| !crate::notifications::routed(r, "feed"));
    }
    lines
}

/// Follow-up: the newest lines of these Orders (by name: `Cluster work`),
/// newest first, as a read returns them (an appliance's last lines).
pub fn order_lines(orders: &[&str], limit: usize) -> Vec<FeedLine> {
    let picked: Vec<FeedLine> = store()
        .all()
        .iter()
        .rev()
        .filter(|l| l.actor == Actor::Order && l.order.as_deref().is_some_and(|o| orders.iter().any(|n| o.eq_ignore_ascii_case(n))))
        .take(limit)
        .cloned()
        .collect();
    routed_lines(picked)
}

/// Add a finished line: stored, persisted, sent to the windows.
pub fn push(line: FeedLine) -> FeedLine {
    let line = store().push(line);
    emit(&line);
    line
}

/// Bind the app (events) and start the Needs-you source. Call once at setup.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app.clone());
    // Load off the setup thread.
    std::thread::spawn(ensure_loaded);
    crate::mcp::needs_you::start(app);
}

// ── Sources ──────────────────────────────────────────────────────────────────

/// A transaction finished (landed or refused) on an interactive path.
/// `err` = `(translated, raw, code)` when it did not land. Loop contexts
/// are left to their Order's own reports (the board feed bridge below).
pub fn note_tx(context: &str, action: &str, payload: &Value, err: Option<(&str, &str, Option<i64>)>) {
    if cfg!(test) || quiet() {
        return;
    }
    let scope = current_scope();
    let (actor, order) = actor_of(context, scope.as_ref());
    if actor == Actor::Order {
        return;
    }
    let (primary, block) = crate::game_state::GAME_STATE
        .read()
        .map(|g| (g.player_id.clone().unwrap_or_default(), g.current_block_height))
        .unwrap_or_default();
    let player = crate::mcp::types::Context::parse(context)
        .player()
        .map(|p| p.to_string())
        .unwrap_or(primary);
    let block = (block > 0).then_some(block + 1);
    let why = err.map(|(t, _, _)| short_reason(t));
    let w = tx_words(action, payload, &player, block, why.as_deref(), &struct_ref);
    let mut line = FeedLine::new(actor, w.words);
    line.order = order;
    line.block = block;
    line.subject = w.subject;
    line.refs = w.refs;
    line.inverse = w.inverse;
    if let Some((_, raw, code)) = err {
        line.severity = Some("notice".into());
        line.more = Some(json!({ "code": code, "words": raw }));
    }
    push(line);
    crate::mcp::needs_you::nudge();
}

/// The mirror refused a send before signing: the chain was certain to
/// refuse it. The line speaks in the act's voice (`Guard 5-9021 not sent ·
/// charge 0 of 5 · back at block 2,591,345`); the rule lives under ⋯.
pub fn note_gate_refusal(context: &str, action: &str, payload: &Value, d: &crate::mirror::gate::Decision) {
    let why = gate_words(d.rule, &d.detail, d.ready_at);
    note_tx(context, action, payload, Some((&why, &d.detail, None)));
}

/// Pure: a gate decision as refusal words. `insufficient_charge` details
/// read `… has {have} charge at {exec}, needs {need} (ready at {h})`.
pub fn gate_words(rule: &str, detail: &str, ready_at: Option<u64>) -> String {
    if rule == "insufficient_charge" {
        let have = detail
            .split_once(" has ")
            .and_then(|(_, r)| r.split_whitespace().next())
            .and_then(|n| n.parse::<u64>().ok())
            .unwrap_or(0);
        return match ready_at {
            Some(b) => format!("charge {} of 5 · back at block {}", have.min(5), crate::mcp::ticket::fmt_block(b)),
            None => format!("charge {} of 5", have.min(5)),
        };
    }
    rule.replace('_', " ")
}

/// An Order's own report (`board_feed::push` from a loop) as an ORDER line.
/// Only loop sources are bridged: window audits are YOU's transactions,
/// already on the feed from `note_tx`.
pub fn from_board_feed(severity: &str, source: &str, message: &str, target: Option<&str>) {
    let Some(order) = order_of(source) else { return };
    let mut line = FeedLine::new(Actor::Order, clean_words(message));
    line.order = Some(order);
    line.severity = Some(severity.to_string());
    if let Some(t) = target.filter(|t| !t.is_empty()) {
        let kind = if t.starts_with("9-") { "fleet" } else { "planet" };
        line.subject = Some(Ref::new(kind, t, None));
        line.door = Some(Door { label: "Map".into(), kind: kind.into(), id: t.into() });
    }
    push(line);
}

/// A board-feed message as line words: its first line, without shouting.
fn clean_words(message: &str) -> String {
    let first = message.lines().next().unwrap_or("").trim();
    first.trim_start_matches(|c: char| !c.is_alphanumeric()).to_string()
}

// ── World events: THEM, REGISTRY, GUILD ──────────────────────────────────────

/// What a raid fold says, rebuilt after every frame.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RaidTally {
    pub planet: String,
    pub attacker: Option<String>,
    pub attacker_name: Option<String>,
    pub hits: u32,
    /// Type names of our structs destroyed, in order.
    pub destroyed: Vec<String>,
    pub ore_taken: f64,
    /// The record's outcome words once it ended (`attacker left`).
    pub outcome: Option<String>,
}

/// Pure: the raid line's words (§1.6):
/// `Kestrin raided 2-4410 · Starfighter destroyed · attacker left · 0 ore taken`.
pub fn raid_words(t: &RaidTally) -> String {
    let who = t.attacker_name.clone().or_else(|| t.attacker.clone()).unwrap_or_else(|| "A raider".into());
    let mut parts = vec![format!("{who} raided {}", t.planet)];
    if !t.destroyed.is_empty() {
        let mut counts: Vec<(String, usize)> = Vec::new();
        for d in &t.destroyed {
            match counts.iter_mut().find(|(n, _)| n == d) {
                Some((_, c)) => *c += 1,
                None => counts.push((d.clone(), 1)),
            }
        }
        for (n, c) in counts {
            parts.push(if c > 1 { format!("{c} {n} destroyed") } else { format!("{n} destroyed") });
        }
    } else if t.hits > 0 {
        parts.push(if t.hits == 1 { "1 hit".into() } else { format!("{} hits", t.hits) });
    }
    if let Some(o) = &t.outcome {
        parts.push(o.clone());
    }
    if t.outcome.is_some() || t.ore_taken > 0.0 {
        parts.push(format!("{} ore taken", fmt_amount(t.ore_taken)));
    }
    parts.join(" · ")
}

fn fmt_amount(v: f64) -> String {
    if v.fract().abs() < 1e-9 {
        format!("{}", v as i64)
    } else {
        format!("{v:.1}")
    }
}

/// The record's words for a raid status (`attackerDefeated` → `attacker
/// defeated`). `None` for a status that is not an end.
pub fn status_words(status: &str) -> (String, bool) {
    let end = crate::mcp::raid_view::TERMINAL_STATUSES.contains(&status) || matches!(status, "raidVoided" | "raidCancelled");
    let w = match status {
        "attackerDefeated" => "attacker defeated".to_string(),
        "attackerRetreated" => "attacker left".to_string(),
        "raidSuccessful" => "landed".to_string(),
        "demilitarized" | "raidVoided" => "voided".to_string(),
        "raidCancelled" => "called off".to_string(),
        "initiated" => "raider arrived".to_string(),
        other => humanize(other),
    };
    (w, end)
}

static RAIDS: LazyLock<Mutex<std::collections::HashMap<String, RaidTally>>> =
    LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

fn primary_id() -> String {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default()
}

/// The owner of a planet, from the snapshot (the primary's own planet from
/// the synced state when the snapshot lacks it).
fn planet_owner(planet: &str) -> Option<String> {
    let snap = crate::mcp::perception::with_snapshot(|s| {
        s.planet_row(planet).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(String::from)
    })
    .flatten();
    snap.or_else(|| {
        let gs = crate::game_state::GAME_STATE.read().ok()?;
        (gs.planet_id.as_deref() == Some(planet)).then(|| gs.player_id.clone()).flatten()
    })
}

fn fleet_owner(fleet: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| {
        s.fleet_row(fleet).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(String::from)
    })
    .flatten()
}

fn raid_key(planet: &str) -> String {
    format!("raid:{planet}")
}

/// Fold one frame into planet `planet`'s raid line.
fn raid_frame(planet: &str, child: FeedLine, update: impl FnOnce(&mut RaidTally), ended: bool) {
    let owner = planet_owner(planet).unwrap_or_default();
    let ours_primary = !owner.is_empty() && owner == primary_id();
    let key = raid_key(planet);
    let tally = {
        let mut raids = RAIDS.lock().unwrap_or_else(|e| e.into_inner());
        let live = store().open_fold(&key, child.t_ms, 0.0).is_some();
        let t = raids.entry(planet.to_string()).or_default();
        if !live {
            *t = RaidTally { planet: planet.to_string(), ..Default::default() };
        }
        update(t);
        let t = t.clone();
        if ended {
            raids.remove(planet);
        }
        t
    };
    let words = raid_words(&tally);
    let head = {
        let mut s = store();
        let head = s.fold(
            &key,
            0.0,
            child,
            |_| {
                let mut h = FeedLine::new(Actor::Them, words.clone());
                h.live = true;
                h.pinned = ours_primary;
                h.severity = Some(if ours_primary { "important" } else { "notice" }.into());
                h.subject = Some(Ref::new("planet", planet, None));
                h.door = Some(Door { label: "Map".into(), kind: "planet".into(), id: planet.into() });
                h
            },
            |h| {
                h.words = words.clone();
                if let Some(a) = &tally.attacker {
                    if !h.refs.iter().any(|r| &r.id == a) {
                        h.refs.push(Ref::new("player", a, tally.attacker_name.clone()));
                    }
                }
            },
        );
        if ended {
            s.close(&key).unwrap_or(head)
        } else {
            head
        }
    };
    emit(&head);
}

/// One GRASS frame. Cheap unless it concerns one of our players.
pub fn on_grass(event: &crate::mcp::event_buffer::GameEvent) {
    match event.category.as_str() {
        "raid_status" => on_raid_status(event),
        "struct_attack" => on_attack(event),
        "forfeited" | "seized" => on_ore_taken(event),
        c if c == crate::mcp::guild_membership::CATEGORY => on_membership(event),
        _ => return,
    }
    crate::mcp::needs_you::nudge();
}

fn s_of(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(String::from)
}

fn on_raid_status(event: &crate::mcp::event_buffer::GameEvent) {
    let Some(planet) = crate::mcp::spectator::planet_of(event) else { return };
    let Some(owner) = planet_owner(&planet) else { return };
    if !crate::mcp::virtual_players::is_team_player(&owner) {
        return;
    }
    let d = &event.detail;
    let Some(status) = s_of(d, "status").or_else(|| s_of(d, "raid_status")) else { return };
    let fleet = s_of(d, "fleet_id").or_else(|| s_of(d, "raiding_fleet"));
    let attacker = fleet.as_deref().and_then(fleet_owner);
    // Our own fleet raiding our own planet is a test, not a threat.
    if attacker.as_deref().is_some_and(crate::mcp::virtual_players::is_team_player) {
        return;
    }
    let (words, ended) = status_words(&status);
    let mut child = FeedLine::new(Actor::Registry, format!("Raid {planet} · {words}"));
    child.subject = Some(Ref::new("raid", &planet, None));
    let name = attacker.as_deref().map(name_of);
    raid_frame(
        &planet,
        child,
        |t| {
            if t.attacker.is_none() {
                t.attacker = attacker.clone();
                t.attacker_name = name.clone();
            }
            if ended {
                t.outcome = Some(words.clone());
            }
        },
        ended,
    );
}

fn on_attack(event: &crate::mcp::event_buffer::GameEvent) {
    let d = &event.detail;
    let attacker = s_of(d, "attackerPlayerId").unwrap_or_default();
    if attacker.is_empty() || crate::mcp::virtual_players::is_team_player(&attacker) {
        return;
    }
    let shots: Vec<&Value> = d
        .get("eventAttackShotDetail")
        .and_then(|s| s.as_array())
        .map(|a| a.iter().filter(|s| s_of(s, "targetPlayerId").is_some_and(|t| crate::mcp::virtual_players::is_team_player(&t))).collect())
        .unwrap_or_default();
    if shots.is_empty() {
        return;
    }
    let destroyed: Vec<String> = shots
        .iter()
        .filter(|s| matches!(s.get("targetDestroyed"), Some(Value::Bool(true))) || s_of(s, "targetDestroyed").as_deref() == Some("true"))
        .map(|s| s_of(s, "targetStructType").unwrap_or_else(|| "struct".into()))
        .collect();
    let target_type = shots.first().and_then(|s| s_of(s, "targetStructType")).unwrap_or_else(|| "struct".into());
    let name = name_of(&attacker);
    let what = if destroyed.is_empty() { format!("hit your {target_type}") } else { format!("destroyed your {}", destroyed.join(", ")) };
    let mut child = FeedLine::new(Actor::Them, format!("{name} {what}"));
    child.refs = vec![Ref::new("player", &attacker, Some(name.clone()))];
    let planet = crate::mcp::spectator::planet_of(event);
    let in_raid = planet.as_deref().is_some_and(|p| store().open_fold(&raid_key(p), child.t_ms, 0.0).is_some());
    if let (true, Some(p)) = (in_raid, planet.as_deref()) {
        let n = shots.len() as u32;
        raid_frame(
            p,
            child,
            |t| {
                t.hits += n;
                t.destroyed.extend(destroyed.iter().cloned());
            },
            false,
        );
        return;
    }
    // Outside a raid: one line per attacker and place while the shots keep
    // coming, pinned when the primary is the one hit.
    let primary = primary_id();
    let hits_primary = shots.iter().any(|s| s_of(s, "targetPlayerId").as_deref() == Some(primary.as_str()));
    let place = planet.clone().unwrap_or_default();
    let key = format!("hit:{attacker}:{place}");
    let head = store().fold(
        &key,
        HIT_FOLD_MS,
        child,
        |c| {
            let mut h = FeedLine::new(Actor::Them, c.words.clone());
            h.pinned = hits_primary;
            h.severity = Some(if hits_primary { "important" } else { "notice" }.into());
            h.refs = c.refs.clone();
            if !place.is_empty() {
                h.subject = Some(Ref::new("planet", &place, None));
                h.door = Some(Door { label: "Map".into(), kind: "planet".into(), id: place.clone() });
            }
            h
        },
        |h| {
            let n = h.lines.len();
            if n > 1 {
                let lost = h.lines.iter().filter(|l| l.words.contains(" destroyed your ")).count();
                let at = if place.is_empty() { String::new() } else { format!(" at {place}") };
                let lost = if lost == 0 { String::new() } else { format!(" · {lost} destroyed") };
                h.words = format!("{name} attacked{at} · {n} hits{lost}");
            }
        },
    );
    emit(&head);
}

fn on_ore_taken(event: &crate::mcp::event_buffer::GameEvent) {
    let d = &event.detail;
    if s_of(d, "denom").as_deref() != Some("ore") || s_of(d, "direction").as_deref() != Some("debit") {
        return;
    }
    let Some(pid) = s_of(d, "player_id") else { return };
    if !crate::mcp::virtual_players::is_team_player(&pid) {
        return;
    }
    let amount = crate::mcp::types::numeric_f64(d.get("amount_p")).or_else(|| crate::mcp::types::numeric_f64(d.get("amount"))).unwrap_or(0.0);
    if amount <= 0.0 {
        return;
    }
    // Ore leaves a player, not a planet: the live raid on any planet they own.
    let planet = {
        let raids = RAIDS.lock().unwrap_or_else(|e| e.into_inner());
        raids.keys().find(|p| planet_owner(p).as_deref() == Some(pid.as_str())).cloned()
    };
    let Some(planet) = planet else { return };
    let mut child = FeedLine::new(Actor::Registry, format!("Raid {planet} · {} ore taken", fmt_amount(amount)));
    child.subject = Some(Ref::new("raid", &planet, None));
    raid_frame(&planet, child, |t| t.ore_taken += amount, false);
}

fn on_membership(event: &crate::mcp::event_buffer::GameEvent) {
    let a = crate::mcp::guild_membership::App::from_row(&event.detail);
    let (me, my_guild) = match crate::game_state::GAME_STATE.read() {
        Ok(gs) => (gs.player_id.clone().unwrap_or_default(), gs.guild_id.clone().unwrap_or_default()),
        Err(_) => return,
    };
    if my_guild.is_empty() || a.guild != my_guild || a.player.is_empty() || a.player == me {
        return;
    }
    let who = name_of(&a.player);
    let words = match (a.kind.as_str(), a.status.as_str()) {
        ("request", "proposed") => format!("{who} asked to join"),
        ("request", "approved") | ("invite", "approved") | ("direct", "approved") | ("proxy", "approved") => format!("{who} joined"),
        ("request", "denied") => format!("{who} was turned down"),
        ("invite", "proposed") => format!("{} invited {who}", name_of(&a.proposer)),
        _ => return,
    };
    // One line per change: GRASS repeats frames.
    let dup = store()
        .all()
        .iter()
        .rev()
        .take(50)
        .any(|l| l.actor == Actor::Guild && l.words == words && now_millis() - l.t_ms < 60_000.0);
    if dup {
        return;
    }
    let mut line = FeedLine::new(Actor::Guild, words);
    line.subject = Some(Ref::new("player", &a.player, Some(who)));
    push(line);
}

/// Planets of ours with a raid line still live (the stream saw it start and
/// not end) — the Response loop's watch covers only while Response is on.
pub fn live_raid_planets() -> Vec<String> {
    let s = store();
    let mut v: Vec<String> = s
        .all()
        .iter()
        .filter(|l| l.live)
        // The primary's own planets (a replicant's raid is the Orders' to fight).
        .filter(|l| l.severity.as_deref() == Some("important"))
        .filter_map(|l| l.fold_key.as_deref().and_then(|k| k.strip_prefix("raid:")).map(String::from))
        .collect();
    v.sort();
    v.dedup();
    v
}

/// The newest THEM raid fold on `planet` since `since_ms`: its attacker.
pub fn recent_raid_on(planet: &str, since_ms: f64) -> Option<(Option<String>, Option<String>)> {
    let key = raid_key(planet);
    let s = store();
    let l = s.all().iter().rev().find(|l| l.fold_key.as_deref() == Some(key.as_str()) && l.last_ms() >= since_ms)?;
    let a = l.refs.iter().find(|r| r.kind == "player");
    Some((a.map(|r| r.id.clone()), a.and_then(|r| r.label.clone())))
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `mcp_feed_lines({since_ms?, until_ms?, subject?:{kind,id}, actor?, limit?})`
/// → `{lines, left_at_ms?}`. Lines are pinned first, then newest first.
/// `actor` is `YOU`|`AGENT`|`ORDER`|`GUILD`|`THEM`|`REGISTRY`, or `ORDER
/// ‹name›` for one Order.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_feed_lines(
    since_ms: Option<f64>,
    until_ms: Option<f64>,
    subject: Option<SubjectQ>,
    actor: Option<String>,
    limit: Option<usize>,
) -> Value {
    let q = Query { since_ms, until_ms, subject, actor, limit };
    let lines = routed_lines(store().query(&q));   // P6-S: each line's `quiet` (B14:3 Feed column)
    let mut out = json!({ "lines": lines });
    if let Some(at) = left_at() {
        out["left_at_ms"] = json!(at);
    }
    out
}

/// `mcp_feed_mark_seen({at_ms})` → `{left_at_ms}`: the mark Since you left
/// counts from.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_feed_mark_seen(at_ms: Option<f64>) -> Value {
    let at = at_ms.filter(|t| t.is_finite() && *t > 0.0).unwrap_or_else(now_millis);
    json!({ "left_at_ms": set_left_at(at) })
}

/// `mcp_feed_open({id})` → the line, unpinned (a THEM act you have now
/// opened sorts by its last line again). Re-sent as `feed-line`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_feed_open(id: String) -> Result<FeedLine, String> {
    let line = store().open(&id).ok_or_else(|| format!("no feed line {id}"))?;
    emit(&line);
    Ok(line)
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attribution_follows_the_context_and_the_scope() {
        let win = Scope::Window("board".into());
        // A loop is its Order, whoever's scope it ran under.
        assert_eq!(actor_of("auto_defend:1-635", None), (Actor::Order, Some("Defend".into())));
        assert_eq!(actor_of("auto_response:1-9", Some(&Scope::Agent)), (Actor::Order, Some("Response".into())));
        assert_eq!(actor_of("auto_raid_siege:1-9", Some(&win)), (Actor::Order, Some("Raid".into())));
        assert_eq!(actor_of("crew_work:5-1", None), (Actor::Order, Some("Cluster work".into())));
        assert_eq!(actor_of("crew_submit:5-1", None), (Actor::Order, Some("Cluster sign".into())));
        assert_eq!(actor_of("cmd_rebuild:1-9", None), (Actor::Order, Some("Rebuild losses".into())));
        assert_eq!(actor_of("pow_complete:5-234309", None), (Actor::Order, Some("Harvest".into())));
        assert_eq!(actor_of("auto_sweep", None), (Actor::Order, Some("Sweep".into())));
        assert_eq!(actor_of("auto_novel_loop", None), (Actor::Order, Some("Novel_loop".into())));
        // The agent: its tools' contexts, and anything signed inside a tool call.
        assert_eq!(actor_of("mcp", None), (Actor::Agent, None));
        assert_eq!(actor_of("mcp:struct_attack", None), (Actor::Agent, None));
        assert_eq!(actor_of("players_act:1-9", None), (Actor::Agent, None));
        assert_eq!(actor_of("guild:approve", Some(&Scope::Agent)), (Actor::Agent, None));
        // A window: YOU, even on a context the agent's tools share.
        assert_eq!(actor_of("players_act:1-9", Some(&win)), (Actor::You, None));
        assert_eq!(actor_of("substation:connect", Some(&Scope::Window("dossier-planet-2-4410".into()))), (Actor::You, None));
        // Unscoped and not a loop or a tool: a Tauri command, so a window.
        assert_eq!(actor_of("board:transfer", None), (Actor::You, None));
        assert_eq!(actor_of("treasury:feed", None), (Actor::You, None));
    }

    #[test]
    fn actors_serialise_as_the_contract_words() {
        let words: Vec<String> = [Actor::You, Actor::Agent, Actor::Order, Actor::Guild, Actor::Them, Actor::Registry]
            .iter()
            .map(|a| serde_json::to_value(a).unwrap().as_str().unwrap().to_string())
            .collect();
        assert_eq!(words, ["YOU", "AGENT", "ORDER", "GUILD", "THEM", "REGISTRY"]);
        for a in [Actor::You, Actor::Them] {
            assert_eq!(serde_json::to_value(a).unwrap(), json!(a.as_str()));
        }
    }

    #[tokio::test]
    async fn scopes_reach_the_attribution_through_awaits() {
        let seen = as_window("palette", async {
            tokio::task::yield_now().await;
            current_scope()
        })
        .await;
        assert_eq!(seen, Some(Scope::Window("palette".into())));
        assert_eq!(as_agent(async { current_scope() }).await, Some(Scope::Agent));
        assert_eq!(current_scope(), None);
    }

    fn refs(id: &str) -> Ref {
        let ty = match id {
            "5-9040" => Some("Starfighter".to_string()),
            "5-9021" => Some("Command Ship".to_string()),
            _ => None,
        };
        Ref { kind: "struct".into(), id: id.into(), type_name: ty, ..Default::default() }
    }

    #[test]
    fn a_guard_reads_as_design_and_carries_its_charged_undo() {
        let p = json!({ "defenderStructId": "5-9040", "protectedStructId": "5-9021" });
        let w = tx_words("/structs.structs.MsgStructDefenseSet", &p, "1-195", Some(2_591_344), None, &refs);
        assert_eq!(w.words, "guarded 5-9021 with Starfighter 5-9040");
        assert_eq!(w.subject.as_ref().unwrap().id, "5-9021");
        assert_eq!(w.subject.as_ref().unwrap().type_name.as_deref(), Some("Command Ship"));
        assert_eq!(w.refs[0].id, "5-9040");
        let inv = w.inverse.unwrap();
        assert_eq!(inv.label, "Undo (Clear guard)");
        assert_eq!(inv.act, "defense_clear");
        assert_eq!(inv.args, json!({ "player": "1-195", "defender_id": "5-9040" }));
        assert_eq!(inv.charge, Some(1));
        assert_eq!(inv.until_block, Some(2_591_345), "dim until the battery holds 1");
    }

    #[test]
    fn a_refusal_speaks_in_the_acts_voice_without_an_inverse() {
        let p = json!({ "defender_struct_id": "5-9040", "protected_struct_id": "5-9021" });
        let w = tx_words("struct_defense_set", &p, "1-195", None, Some("charge 0 of 5"), &refs);
        assert_eq!(w.words, "Guard 5-9021 not sent · charge 0 of 5");
        assert!(w.inverse.is_none());
        assert_eq!(short_reason("Insufficient charge. Wait for charge to accumulate"), "insufficient charge");
    }

    #[test]
    fn activate_and_deactivate_undo_each_other() {
        let a = tx_words("MsgStructActivate", &json!({ "structId": "5-9040" }), "1-195", Some(10), None, &refs);
        assert_eq!(a.words, "activated Starfighter 5-9040");
        let inv = a.inverse.unwrap();
        assert_eq!((inv.label.as_str(), inv.act.as_str(), inv.charge, inv.until_block), ("Undo (Deactivate)", "deactivate", None, None));
        let d = tx_words("struct_deactivate", &json!({ "struct_id": "5-9040" }), "1-195", Some(10), None, &refs);
        assert_eq!(d.words, "deactivated Starfighter 5-9040");
        let inv = d.inverse.unwrap();
        assert_eq!((inv.label.as_str(), inv.act.as_str(), inv.charge, inv.until_block), ("Undo (Activate)", "activate", Some(2), Some(12)));
        let other = tx_words("/structs.structs.MsgAllocationCreate", &json!({}), "1-195", None, None, &refs);
        assert_eq!(other.words, "signed allocation create");
        assert!(other.inverse.is_none());
    }

    fn line_at(actor: Actor, words: &str, t: f64) -> FeedLine {
        let mut l = FeedLine::new(actor, words);
        l.t_ms = t;
        l
    }

    #[test]
    fn a_raid_folds_to_one_pinned_line_with_its_span_and_closes_at_its_end() {
        let mut s = Store::default();
        let key = "raid:2-4410";
        let mut tally = RaidTally { planet: "2-4410".into(), attacker_name: Some("Kestrin".into()), ..Default::default() };
        let make = |_: &FeedLine| {
            let mut h = FeedLine::new(Actor::Them, "");
            h.live = true;
            h.pinned = true;
            h
        };
        let mut head = s.fold(key, 0.0, line_at(Actor::Registry, "Raid 2-4410 · raider arrived", 1_000.0), make, |h| h.words = raid_words(&tally));
        assert_eq!(head.words, "Kestrin raided 2-4410");
        tally.hits += 2;
        tally.destroyed.push("Starfighter".into());
        head = s.fold(key, 0.0, line_at(Actor::Them, "Kestrin destroyed your Starfighter", 2_000.0), make, |h| h.words = raid_words(&tally));
        tally.outcome = Some(status_words("attackerRetreated").0);
        head = s.fold(key, 0.0, line_at(Actor::Registry, "Raid 2-4410 · attacker left", 4_000.0), make, |h| h.words = raid_words(&tally));
        head = s.close(key).unwrap_or(head);
        assert_eq!(s.all().len(), 1, "every frame folded into one line");
        assert_eq!(head.words, "Kestrin raided 2-4410 · Starfighter destroyed · attacker left · 0 ore taken");
        assert_eq!(head.span, Some(Span { from_ms: 1_000.0, to_ms: 4_000.0 }));
        assert_eq!(head.lines.len(), 3);
        assert_eq!(head.lines[0].words, "Raid 2-4410 · attacker left", "folded lines run newest first");
        assert!(head.pinned && !head.live);
        // The next raid on the same planet is a new line.
        s.fold(key, 0.0, line_at(Actor::Registry, "Raid 2-4410 · raider arrived", 9_000.0), make, |_| {});
        assert_eq!(s.all().len(), 2);
    }

    #[test]
    fn a_pin_holds_above_newer_lines_until_opened() {
        let mut s = Store::default();
        let mut raid = line_at(Actor::Them, "Kestrin raided 2-4410", 1_000.0);
        raid.pinned = true;
        let raid = s.push(raid);
        s.push(line_at(Actor::Guild, "Saltglass asked to join", 5_000.0));
        s.push(line_at(Actor::Registry, "North Ring · share 1.5 kW", 3_000.0));
        let q = s.query(&Query::default());
        assert_eq!(q[0].id, raid.id, "pinned first");
        assert_eq!(q[1].words, "Saltglass asked to join", "then newest first");
        s.open(&raid.id);
        let q = s.query(&Query::default());
        assert_eq!(q.last().unwrap().id, raid.id, "opened, it sorts by its time");
    }

    #[test]
    fn queries_filter_by_actor_order_subject_and_range() {
        let mut s = Store::default();
        let mut a = line_at(Actor::Order, "set 4 defenders", 1_000.0);
        a.order = Some("Defend".into());
        s.push(a);
        let mut b = line_at(Actor::Order, "sent Raid 2-8812", 2_000.0);
        b.order = Some("Patrol".into());
        b.subject = Some(Ref::new("planet", "2-8812", None));
        s.push(b);
        let mut c = line_at(Actor::You, "guarded 5-9021 with Starfighter 5-9040", 3_000.0);
        c.refs = vec![Ref::new("struct", "5-9040", None)];
        s.push(c);
        let q = |q: Query| s.query(&q).into_iter().map(|l| l.words).collect::<Vec<_>>();
        assert_eq!(q(Query { actor: Some("ORDER".into()), ..Default::default() }).len(), 2);
        assert_eq!(q(Query { actor: Some("ORDER Patrol".into()), ..Default::default() }), vec!["sent Raid 2-8812"]);
        assert_eq!(q(Query { actor: Some("you".into()), ..Default::default() }).len(), 1);
        assert_eq!(q(Query { subject: Some(SubjectQ { kind: None, id: "5-9040".into() }), ..Default::default() }).len(), 1);
        assert_eq!(q(Query { subject: Some(SubjectQ { kind: None, id: "5-904".into() }), ..Default::default() }).len(), 0, "ids match whole");
        assert_eq!(q(Query { since_ms: Some(1_500.0), until_ms: Some(2_500.0), ..Default::default() }), vec!["sent Raid 2-8812"]);
        assert_eq!(q(Query { limit: Some(1), ..Default::default() }).len(), 1);
    }

    #[test]
    fn hits_outside_a_raid_fold_while_they_keep_coming() {
        let mut s = Store::default();
        let make = |c: &FeedLine| FeedLine::new(Actor::Them, c.words.clone());
        s.fold("hit:1-9:2-1", HIT_FOLD_MS, line_at(Actor::Them, "Kestrin hit your Tank", 0.0), make, |_| {});
        s.fold("hit:1-9:2-1", HIT_FOLD_MS, line_at(Actor::Them, "Kestrin hit your Tank", 60_000.0), make, |_| {});
        assert_eq!(s.all().len(), 1);
        s.fold("hit:1-9:2-1", HIT_FOLD_MS, line_at(Actor::Them, "Kestrin hit your Tank", 60_000.0 + HIT_FOLD_MS + 1.0), make, |_| {});
        assert_eq!(s.all().len(), 2, "a quiet ten minutes starts a new line");
    }

    #[test]
    fn raid_words_name_the_outcome_and_the_take() {
        let t = RaidTally { planet: "2-4410".into(), attacker: Some("1-9".into()), ..Default::default() };
        assert_eq!(raid_words(&t), "1-9 raided 2-4410");
        let t = RaidTally { planet: "2-4410".into(), attacker_name: Some("Kestrin".into()), hits: 3, outcome: Some("landed".into()), ore_taken: 3900.0, ..Default::default() };
        assert_eq!(raid_words(&t), "Kestrin raided 2-4410 · 3 hits · landed · 3900 ore taken");
        assert_eq!(status_words("attackerDefeated"), ("attacker defeated".into(), true));
        assert_eq!(status_words("initiated"), ("raider arrived".into(), false));
    }

    #[test]
    fn a_line_serialises_to_the_contract_shape() {
        let mut l = FeedLine::new(Actor::Order, "set Patrol · Rekt Gang");
        l.id = "fl-1".into();
        l.t_ms = 1.0;
        l.order = Some("Patrol".into());
        let v = serde_json::to_value(&l).unwrap();
        assert_eq!(v, json!({ "id": "fl-1", "t_ms": 1.0, "actor": "ORDER", "order": "Patrol", "words": "set Patrol · Rekt Gang" }));
        let back: FeedLine = serde_json::from_value(v).unwrap();
        assert_eq!(back, l);
    }

    #[test]
    fn a_gate_refusal_reads_as_the_battery() {
        let d = "MsgStructDefenseSet: 1-195 has 0 charge at 2591344, needs 1 (ready at 2591345)";
        assert_eq!(gate_words("insufficient_charge", d, Some(2_591_345)), "charge 0 of 5 · back at block 2,591,345");
        // short_reason must keep the words whole (they carry a block number).
        assert_eq!(short_reason(&gate_words("insufficient_charge", d, Some(2_591_345))), "charge 0 of 5 · back at block 2,591,345");
        assert_eq!(gate_words("not_ripe", "x", None), "not ripe");
    }

    #[test]
    fn board_feed_words_lose_their_shouting() {
        assert_eq!(clean_words("🚨 RAID ARMED on 2-1\nmore"), "RAID ARMED on 2-1");
        assert_eq!(clean_words("plain"), "plain");
    }
    // P6-S: each line finds its B14:3 row.
    #[test]
    fn a_line_finds_its_routing_row() {
        let mut raid = FeedLine::new(Actor::Them, "Kestrin raided 2-4410 · attacker left · 0 ore taken");
        raid.fold_key = Some("raid:2-4410".into());
        raid.live = true;
        assert_eq!(route_of(&raid), Some("raid_on_us"));
        raid.live = false;
        assert_eq!(route_of(&raid), Some("raid_outcome"));
        assert_eq!(route_of(&FeedLine::new(Actor::Agent, "set Patrol · Rekt Gang")), Some("agent_acted"));
        let mut o = FeedLine::new(Actor::Order, "Replicate · blocked by power · North Ring");
        o.order = Some("Replicate".into());
        assert_eq!(route_of(&o), Some("order_blocked"));
        o.words = "refined ore on 2-5517".into();
        assert_eq!(route_of(&o), Some("order_acted"));
        o.order = Some("Damage control".into());
        o.words = "relay 2 stalled · reads moved to relay 1".into();
        assert_eq!(route_of(&o), Some("system_degraded"));
        let mut y = FeedLine::new(Actor::You, "Guard 5-9021 not sent · charge 0 of 5");
        assert_eq!(route_of(&y), None);
        y.more = Some(json!({ "code": 2021 }));
        assert_eq!(route_of(&y), Some("signing_failed"));
        assert_eq!(route_of(&FeedLine::new(Actor::Guild, "Orrin stood down 6 Orders · Vesk\u{2019}s seat")), Some("seat_hold"));
        assert_eq!(route_of(&FeedLine::new(Actor::Order, "Raid 2-8812 · landed · block 2,591,382")), Some("raid_end_ours"));
        assert_eq!(route_of(&FeedLine::new(Actor::Registry, "Quell · 1-529 finished your refine")), None);
        // A quiet line keeps its record shape; `quiet` only appears when set.
        let v = serde_json::to_value(FeedLine::new(Actor::You, "x")).unwrap();
        assert!(v.get("quiet").is_none());
    }
}
