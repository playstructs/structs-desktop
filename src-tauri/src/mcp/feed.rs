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
    /// A planet (`2-…`) or a fleet (`9-…`), by the id's kind.
    pub fn place(id: &str) -> Ref {
        Ref::new(place_kind(id), id, None)
    }
    pub fn player(id: &str) -> Ref {
        Ref::new("player", id, None)
    }
    /// An Order, by its name (`Build`): the Order Dossier's id.
    pub fn order(name: &str) -> Ref {
        Ref::new("order", name, Some(name.to_string()))
    }
    /// A part of the machine (`chain`, `signing`, `hashing`, a setting).
    pub fn system(part: &str, label: &str) -> Ref {
        Ref::new("system", part, Some(label.to_string()))
    }
    /// Any chain id, its kind read from the id (`4-7` → substation).
    /// `None` for anything that is not a whole chain id.
    pub fn of_id(id: &str) -> Option<Ref> {
        use crate::mcp::types::ObjectKind as K;
        let o = crate::mcp::types::ObjectId::parse(id.trim()).ok()?;
        let kind = match o.kind {
            K::Guild => "guild",
            K::Player => "player",
            K::Planet => "planet",
            K::Reactor => "reactor",
            K::Substation => "substation",
            K::Struct => "struct",
            K::Allocation => "allocation",
            K::Infusion => "infusion",
            K::Address => return None,
            K::Fleet => "fleet",
            K::Provider => "provider",
            K::Agreement => "agreement",
            K::FleetDepot => "depot",
        };
        Some(Ref::new(kind, id.trim(), None))
    }
}

/// `fleet` for a `9-…` id, else `planet` (the only two places a line stands on).
fn place_kind(id: &str) -> &'static str {
    match crate::mcp::types::ObjectId::parse(id) {
        Ok(o) if o.kind == crate::mcp::types::ObjectKind::Fleet => "fleet",
        _ => "planet",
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

impl Door {
    /// `Map ›`: the Raid View on a planet or fleet.
    pub fn map(place: &str) -> Door {
        Door { label: "Map".into(), kind: "map".into(), id: place.into() }
    }
    /// `Log ›`: an Order's Activity. Only for an act the Order itself
    /// retries: Since you left keeps such a line in the Stream.
    #[allow(dead_code)]
    pub fn log(order: &str) -> Door {
        Door { label: "Log".into(), kind: "log".into(), id: order.into() }
    }
    /// An object's Dossier (`Order ›`, `Guild ›`, `Substation ›`); a part of
    /// the machine opens its place in Command instead.
    pub fn dossier(r: &Ref) -> Door {
        match r.kind.as_str() {
            "system" => return Door::system(&r.id),
            // No Dossier of their own: they are read on Power.
            "allocation" | "infusion" => return Door::system("power"),
            _ => {}
        }
        Door { label: capital(&r.kind), kind: r.kind.clone(), id: r.id.clone() }
    }
    /// A place in Command (`Power ›`, `Health ›`): `section` or `section/tab`.
    pub fn section(path: &str, label: &str) -> Door {
        Door { label: label.into(), kind: "section".into(), id: path.into() }
    }
    /// Where a part of the machine is read (`Ref::system`): its place in
    /// Command, never a Dossier (the machine has none).
    pub fn system(part: &str) -> Door {
        let (path, label) = match part {
            "chain" | "hashing" | "watchdog" => ("system/health", "Health"),
            // r24 5Y: Signing lives in System (the machine signs).
            "signing" | "tx" | "txq" => ("system/signing", "Signing"),
            "engine" | "hash" => ("system/engine", "Engine"),
            "notifications" | "notify" => ("system/notifications", "Notifications"),
            "access" | "web_board" | "companion" => ("system/access", "Access"),
            "doctrine" => ("system/doctrine", "Doctrine"),
            "behaviours" | "profiles" | "appearance" | "callsign" | "roles" => ("armada/behaviours", "Behaviours"),
            "policies" => ("orders/policies", "Policies"),
            "power" => ("power", "Power"),
            "roster" | "armada" => ("armada/roster", "Armada"),
            _ => ("system/log", "Systems log"),
        };
        Door::section(path, label)
    }
}

/// How loudly a line is told. `Info` = routine chatter (a mine started, a
/// defender assigned). `Notice` = worth a glance. `Important` = the player
/// should know now (combat involving us, power critical). Since you left
/// leads with notice and important (`worthTelling`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Severity {
    Info,
    Notice,
    Important,
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Info => "info",
            Severity::Notice => "notice",
            Severity::Important => "important",
        }
    }
    pub fn parse(s: &str) -> Severity {
        match s {
            "important" => Severity::Important,
            "notice" => Severity::Notice,
            _ => Severity::Info,
        }
    }
}

/// A line's routing row (B14:3), named by the source that knows it rather
/// than read back out of the words. `as_str` is the row's key in
/// `notifications::ROUTES`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Route {
    RaidOnUs,
    RaidOutcome,
    RaidEndOurs,
    OrderBlocked,
    AgentActed,
    OrderActed,
    SeatHold,
    SigningFailed,
    ClusterBounty,
    SystemDegraded,
    JoinRequest,
}

impl Route {
    pub fn as_str(self) -> &'static str {
        match self {
            Route::RaidOnUs => "raid_on_us",
            Route::RaidOutcome => "raid_outcome",
            Route::RaidEndOurs => "raid_end_ours",
            Route::OrderBlocked => "order_blocked",
            Route::AgentActed => "agent_acted",
            Route::OrderActed => "order_acted",
            Route::SeatHold => "seat_hold",
            Route::SigningFailed => "signing_failed",
            Route::ClusterBounty => "cluster_bounty",
            Route::SystemDegraded => "system_degraded",
            Route::JoinRequest => "join_request",
        }
    }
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

/// An Order's signatures folded into one line: how many it signed and how
/// many the chain (or the gate) refused, by kind (`mine`, `refine`, `send`…).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Tally {
    pub signed: u64,
    pub refused: u64,
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub kinds: std::collections::BTreeMap<String, u64>,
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
    /// An Order fold's counts (`order:‹name›:‹hour›`); the words say them too.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tally: Option<Tally>,
    /// Its routing row, when the source named one ([`route_of`] reads the
    /// actor otherwise).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub route: Option<Route>,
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
            tally: None,
            route: None,
        }
    }

    // ── A source's own line (A6): actor, subject, door, severity ──

    /// An Order's report (`ORDER Build · …`): about the Order itself, its
    /// door its Dossier, until [`at`](Self::at) puts it on a place.
    pub fn order(name: &str, words: impl Into<String>) -> FeedLine {
        let mut l = FeedLine::new(Actor::Order, words);
        let r = Ref::order(name);
        l.door = Some(Door::dossier(&r));
        l.subject = Some(r);
        l.order = Some(name.to_string());
        l
    }
    /// An act of whoever is acting now: AGENT inside a tool call, else YOU.
    pub fn acting(words: impl Into<String>) -> FeedLine {
        FeedLine::new(acting_actor(), words)
    }
    pub fn sev(mut self, s: Severity) -> FeedLine {
        self.severity = Some(s.as_str().to_string());
        self
    }
    /// What the line is about. Its Dossier becomes the door, unless a door
    /// of another kind (a Map, a place in Command) was set.
    pub fn about(mut self, r: Ref) -> FeedLine {
        let follows_subject = match (&self.door, &self.subject) {
            (None, _) => true,
            (Some(d), Some(s)) => d.kind == s.kind && d.id == s.id,
            (Some(_), None) => false,
        };
        if follows_subject {
            self.door = Some(Door::dossier(&r));
        }
        self.subject = Some(r);
        self
    }
    /// The line stands on a planet or fleet: that is its subject, `Map ›`
    /// its door. An empty or non-place id changes nothing.
    pub fn at(mut self, place: &str) -> FeedLine {
        let p = place.trim();
        let is_place = crate::mcp::types::ObjectId::parse(p)
            .is_ok_and(|o| matches!(o.kind, crate::mcp::types::ObjectKind::Planet | crate::mcp::types::ObjectKind::Fleet));
        if is_place {
            self.subject = Some(Ref::place(p));
            self.door = Some(Door::map(p));
        }
        self
    }
    pub fn door_to(mut self, d: Door) -> FeedLine {
        self.door = Some(d);
        self
    }
    /// Another object the words name (linked where its id appears).
    pub fn naming(mut self, r: Ref) -> FeedLine {
        if !r.id.is_empty() && !self.refs.iter().any(|x| x.id == r.id) && self.subject.as_ref().map_or(true, |s| s.id != r.id) {
            self.refs.push(r);
        }
        self
    }
    /// Every whole chain id in the words, as refs (`1-195: …` names a player).
    pub fn naming_ids(mut self) -> FeedLine {
        let ids: Vec<Ref> = self
            .words
            .split(|c: char| !(c.is_ascii_digit() || c == '-'))
            .filter(|t| t.len() >= 3 && t.contains('-'))
            .filter_map(Ref::of_id)
            .collect();
        for r in ids {
            self = self.naming(r);
        }
        self
    }
    pub fn routed(mut self, r: Route) -> FeedLine {
        self.route = Some(r);
        self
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
        // A completion's kind is its third segment (`pow_complete:5-1:build`);
        // rows written before it was added have none and stay Harvest.
        "pow_complete" => match context.split(':').nth(2).map(str::trim) {
            Some("build") => "Build",
            Some("raid") => "Raid",
            _ => "Harvest",
        },
        "auto_harvest" | "auto_refine" => "Harvest",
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
        // r24 B1: Keep me powered is Infuse's room rule; its old rows are
        // Infuse's.
        "keep_powered" | "energy_keep" => "Infuse",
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
    let row = crate::mcp::perception::with_snapshot(|s| s.player_row(pid).cloned()).flatten();
    crate::matrix::directory::name_and_pfp(pid, row.as_ref()).0.unwrap_or_else(|| pid.to_string())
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

pub(crate) fn capital(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// `/structs.structs.MsgStructBuildInitiate` → `Struct build initiate`.
pub fn humanize_action(action: &str) -> String {
    capital(&humanize(action))
}

/// A transaction said as what it does, for the record of what was signed: the
/// chain's own message name for the ones nobody meets often.
pub fn act_words(action: &str) -> String {
    let name = action.rsplit('.').next().unwrap_or(action);
    match name.strip_prefix("Msg").unwrap_or(name) {
        "StructOreMinerComplete" => "Mine a step",
        "StructOreRefineryComplete" => "Refine a step",
        "StructBuildInitiate" => "Start a build",
        "StructBuildComplete" => "Finish a build",
        "StructBuildCancel" => "Cancel a build",
        "StructActivate" => "Switch on",
        "StructDeactivate" => "Switch off",
        "StructDeactivateBatch" => "Switch several off",
        "StructDefenseSet" => "Set a defender",
        "StructDefenseClear" => "Stand a defender down",
        "StructMove" => "Move a struct",
        "StructAttack" => "Attack",
        "StructStealthActivate" => "Go stealth",
        "StructStealthDeactivate" => "Leave stealth",
        "StructTrash" => "Trash a struct",
        "StructGeneratorInfuse" => "Infuse a generator",
        "PlanetExplore" => "Explore a planet",
        "PlanetRaidComplete" => "Finish a raid",
        "PlanetUpdateName" => "Rename a planet",
        "FleetMove" => "Move a fleet",
        "PlayerSend" => "Send Alpha",
        "VaultSend" => "Send from a vault",
        "ReactorInfuse" => "Infuse a reactor",
        "ReactorDefuse" => "Take Alpha back",
        "ReactorCancelDefusion" => "Keep Alpha infused",
        "AllocationCreate" => "Allocate power",
        "AllocationDelete" => "End an allocation",
        "AllocationUpdate" => "Resize an allocation",
        "AllocationTransfer" => "Hand over an allocation",
        "SubstationCreate" => "Build a station",
        "SubstationDelete" => "Close a station",
        "SubstationAllocationConnect" => "Connect power",
        "SubstationAllocationDisconnect" => "Disconnect power",
        "SubstationPlayerConnect" => "Connect a player",
        "SubstationPlayerDisconnect" => "Disconnect a player",
        "SubstationPlayerMigrate" => "Move players between stations",
        "AgreementOpen" => "Rent power",
        "AgreementClose" => "End a rental",
        "AgreementCapacityIncrease" => "Rent more power",
        "AgreementCapacityDecrease" => "Rent less power",
        "AgreementDurationIncrease" => "Extend a rental",
        "ProviderCreate" => "Put up a power offer",
        "ProviderDelete" => "Close a power offer",
        "ProviderWithdrawBalance" => "Collect power earnings",
        "GuildCreate" => "Found a guild",
        "GuildBankMint" => "Mint guild tokens",
        "GuildBankRedeem" => "Redeem guild tokens",
        "GuildMembershipJoin" => "Join a guild",
        "GuildMembershipJoinProxy" => "Sign up a player",
        "GuildMembershipKick" => "Remove a member",
        "FleetDepotBuy" => "Buy from a depot",
        "FleetDepotSell" => "Sell to a depot",
        "AddressRegister" => "Add a device",
        "AddressRevoke" => "Remove a device",
        "PlayerUpdatePrimaryAddress" => "Change the main device",
        _ => return humanize_action(action),
    }
    .to_string()
}

/// A chain refusal's first clause, lower-cased, for a line's words.
pub fn short_words(raw: &str) -> String {
    short_reason(raw)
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

/// `player (1-2) cannot afford agreement_open: requires 1000000uguild.0-999`, said
/// as the price in whole coins by name; `None` for any other refusal.
pub(crate) fn short_of(raw: &str) -> Option<String> {
    let (_, bill) = raw.split_once("cannot afford ")?.1.split_once("requires ")?;
    let bill = bill.split_whitespace().next()?.trim_end_matches(['.', ',', ';']);
    let (n, denom) = bill.split_at(bill.find(|c: char| !c.is_ascii_digit())?);
    Some(format!("it costs {}, more than the account holds", crate::mcp::providers::coins_text(n.parse().ok()?, denom)))
}

/// The refusal's words for the line: the translated error's first clause.
fn short_reason(translated: &str) -> String {
    let t = translated.trim();
    if let Some(said) = short_of(t) {
        return said;
    }
    // The chain's own wrapping says nothing to a player.
    let t = match t.to_ascii_lowercase().find("message index: ") {
        Some(at) => t[at + 15..].split_once(": ").map(|(_, rest)| rest.trim()).filter(|r| !r.is_empty()).unwrap_or(t),
        None => t,
    };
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
    /// `raid` keeps the raid lines alone (a raid on us, a raid's end, the
    /// Raid Order's own lines); `acts` leaves out the web board being
    /// switched on and off. Applied before the page is cut, so a busy Order
    /// cannot push them off it.
    #[serde(default)]
    pub kind: Option<String>,
}

/// A raid line: a raid fold, a raid route, the Raid Order's own line, or a
/// line whose subject is a raid.
pub fn is_raid_line(l: &FeedLine) -> bool {
    l.fold_key.as_deref().is_some_and(|k| k.starts_with("raid:"))
        || matches!(l.route, Some(Route::RaidOnUs) | Some(Route::RaidOutcome) | Some(Route::RaidEndOurs))
        || l.order.as_deref().is_some_and(|o| o.eq_ignore_ascii_case("Raid"))
        || l.subject.as_ref().is_some_and(|s| s.kind == "raid")
}

/// The web board (agent access) being switched on or off.
pub fn is_access_line(l: &FeedLine) -> bool {
    l.subject.as_ref().is_some_and(|s| s.kind == "system" && s.id == "access")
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
            .filter(|l| match q.kind.as_deref().map(str::trim) {
                Some("raid") => is_raid_line(l),
                Some("acts") => !is_access_line(l),
                _ => true,
            })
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
            // Only a place opens the map (a door to an Order is not a target).
            let target = line
                .door
                .as_ref()
                .map(|d| d.id.clone())
                .into_iter()
                .chain(line.subject.as_ref().map(|s| s.id.clone()))
                .find_map(|t| crate::notifications::map_target(Some(&t)));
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
    if let Some(r) = l.route {
        // A raid fold's row follows its state: live, then its outcome.
        if r == Route::RaidOnUs && !l.live {
            return Some(Route::RaidOutcome.as_str());
        }
        return Some(r.as_str());
    }
    let w = l.words.as_str();
    let raid_head = l.fold_key.as_deref().is_some_and(|k| k.starts_with("raid:"));
    if raid_head && l.actor == Actor::Them {
        return Some(if l.live { "raid_on_us" } else { "raid_outcome" });
    }
    // Word heads below: the lines of sources outside the A6 set (seat.rs,
    // crew_pay.rs, war.rs) that do not name their row yet.
    let raid_end = w.starts_with("Raid ") && ["· landed", "· voided", "· attacker defeated", "· attacker left", "· left"].iter().any(|e| w.contains(e));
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

// ── An Order's signatures, folded ───────────────────────────────────────────

/// A stretch of an Order's work ends after ten quiet minutes, and never spans
/// two clock hours (so a Sweep that sends every minute is still an hourly line).
pub const ORDER_FOLD_MS: f64 = 10.0 * 60_000.0;

/// Pure: the fold key for `order` at `t_ms`.
pub fn order_fold_key(order: &str, t_ms: f64) -> String {
    format!("order:{order}:{}", (t_ms / 3_600_000.0).floor() as i64)
}

/// Pure: a transaction type as the kind a commander counts (`mine`, `refine`,
/// `build`, `raid`, `send`, `guard`, `attack`, `infuse`), else the type's last
/// word.
pub fn kind_of_action(action: &str) -> String {
    let a = action.to_ascii_lowercase();
    let k = if a.contains("refin") {
        "refine"
    } else if a.contains("mine") || a.contains("miner") {
        "mine"
    } else if a.contains("build") {
        "build"
    } else if a.contains("raid") {
        "raid"
    } else if a.contains("vaultsend") || a.contains("vault_send") || a.contains("send") {
        "send"
    } else if a.contains("defense") || a.contains("guard") {
        "guard"
    } else if a.contains("attack") {
        "attack"
    } else if a.contains("infuse") {
        "infuse"
    } else {
        return a.rsplit(|c| c == '.' || c == '/' || c == '_').next().unwrap_or(&a).trim_start_matches("msg").to_string();
    };
    k.to_string()
}

/// Pure: one folded signature's own words (`mine` / `mine · refused · charge 0 of 5`).
fn action_words(action: &str, why: Option<&str>) -> String {
    let k = kind_of_action(action);
    match why {
        Some(w) => format!("{k} · refused · {w}"),
        None => k,
    }
}

/// Pure: a fold's words from its tally: `120 signed · mine 96 · refine 24 · 2 refused`.
pub fn tally_words(t: &Tally) -> String {
    let mut kinds: Vec<(&String, &u64)> = t.kinds.iter().collect();
    kinds.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    let mut w = format!("{} signed", t.signed);
    for (k, n) in kinds.into_iter().take(3) {
        w.push_str(&format!(" · {k} {n}"));
    }
    if t.refused > 0 {
        w.push_str(&format!(" · {} refused", t.refused));
    }
    w
}

/// Fold one of `order`'s signatures (`refused` = the chain or the gate said
/// no) into its open line. Pure over `store`; returns the head.
pub fn fold_order_tx(store: &mut Store, order: &str, child: FeedLine, refused: bool, kind: &str) -> FeedLine {
    let key = order_fold_key(order, child.t_ms);
    let order_name = order.to_string();
    store.fold(
        &key,
        ORDER_FOLD_MS,
        child,
        |_| {
            let mut h = FeedLine::new(Actor::Order, String::new());
            h.order = Some(order_name);
            h.tally = Some(Tally::default());
            h
        },
        |h| {
            let t = h.tally.get_or_insert_with(Tally::default);
            if refused {
                t.refused += 1;
            } else {
                t.signed += 1;
                *t.kinds.entry(kind.to_string()).or_insert(0) += 1;
            }
            h.severity = (t.refused > 0).then(|| "notice".to_string());
            h.words = tally_words(t);
        },
    )
}

/// Add a finished line: stored, persisted, sent to the windows. An important
/// line opens the Console, only when the player opted in
/// (`board_auto_open`; command_windows.rs).
pub fn push(line: FeedLine) -> FeedLine {
    let line = store().push(line);
    emit(&line);
    if line.severity.as_deref().map(Severity::parse) == Some(Severity::Important) {
        if let Some(app) = APP.get() {
            crate::mcp::command_windows::open_console_for_important_line(app);
        }
    }
    line
}

/// A source's report of its own act (A6): pushed, unless a Ticket act or a
/// hand raid around it writes the one line itself (`as_quiet`). Returns the
/// line as stored, `None` when muted.
pub fn report(line: FeedLine) -> Option<FeedLine> {
    if quiet() {
        return None;
    }
    Some(push(line))
}

/// Sign through `fut` and write ONE line for it: `ok`'s words when it
/// landed, `‹what› not sent · ‹why›` (at `err_sev`) when it did not. The
/// transaction's own generic line (`signed allocation update`) is muted
/// under it. Inside an act that writes its own line, nothing is written here.
pub async fn reported<T, F>(what: &str, err_sev: Severity, fut: F, ok: impl FnOnce(&T) -> FeedLine) -> Result<T, String>
where
    F: std::future::Future<Output = Result<T, String>>,
{
    if quiet() {
        return fut.await;
    }
    let res = as_quiet(fut).await;
    match &res {
        Ok(v) => {
            push(ok(v));
        }
        Err(e) => {
            push(not_sent(what, e).sev(err_sev));
        }
    }
    res
}

/// The home guard held the primary's own move or raid: the act's line, in
/// the voice of whoever asked for it, on the place it would have gone. Pure
/// but for the actor.
pub fn home_guard_line(words: String, place: &str) -> FeedLine {
    FeedLine::acting(words).sev(Severity::Notice).at(place)
}

/// Pure: an act that did not land, in its own voice (`Send not sent · …`);
/// the chain's words under ⋯ (`more`).
pub fn not_sent(what: &str, err: &str) -> FeedLine {
    let raw = err.trim().strip_prefix("refused:").unwrap_or(err).trim();
    let mut l = FeedLine::acting(format!("{what} not sent · {}", short_reason(raw)));
    l.severity = Some(Severity::Notice.as_str().into());
    l.more = Some(json!({ "code": Value::Null, "words": err }));
    l
}

/// Bind the app (events) and start the Needs-you source. Call once at setup.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app.clone());
    // Load off the setup thread.
    std::thread::spawn(ensure_loaded);
    crate::mcp::told::start();
    crate::mcp::needs_you::start(app);
}

// ── Sources ──────────────────────────────────────────────────────────────────

/// A transaction finished (landed or refused) on an interactive path.
/// `err` = `(translated, raw, code)` when it did not land. Loop contexts
/// are left to their Order's own reports (`from_source` below).
pub fn note_tx(context: &str, action: &str, payload: &Value, err: Option<(&str, &str, Option<i64>)>) {
    if cfg!(test) || quiet() {
        return;
    }
    let scope = current_scope();
    let (actor, order) = actor_of(context, scope.as_ref());
    if actor == Actor::Order {
        // The armada's own signatures: one line per Order per stretch of work
        // (`ORDER Harvest · 120 signed · mine 96 · refine 24`), never one per
        // proof, and never dropped (the owner could not see the armada work).
        if let Some(order) = order {
            let mut child = FeedLine::new(Actor::Order, action_words(action, err.map(|(t, _, _)| short_reason(t)).as_deref()));
            child.order = Some(order.clone());
            if err.is_some() {
                child.severity = Some("notice".into());
            }
            let head = fold_order_tx(&mut store(), &order, child, err.is_some(), &kind_of_action(action));
            emit(&head);
        }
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

/// Sources that are a part of the machine speaking: the record's own voice.
const MACHINE_SOURCES: &[&str] = &["chain", "tx", "txq", "hasher", "hashing", "telemetry", "perception", "grass", "signer", "pow", "lcd", "bridge"];
/// Sources that report an act the player (a window) or the agent asked for.
const ACT_SOURCES: &[&str] = &[
    "transfer", "allocation", "energy", "infusion", "config", "war", "appearance", "web_board", "companion",
    "board", "launch", "guild", "founding", "treasury", "provider", "substation", "callsign", "pfp", "policy",
];

/// Pure: who speaks for a source tag. Nothing is dropped: a loop
/// is its ORDER, a threat assessment is THEM, a part of the machine is
/// REGISTRY, `agent` is AGENT, and an act's audit is whoever is acting
/// (YOU from a window, AGENT inside a tool call). An unknown tag is the
/// record's voice.
pub fn actor_of_source(source: &str) -> (Actor, Option<String>) {
    let s = source.trim();
    let head = s.split(':').next().unwrap_or(s);
    if MACHINE_SOURCES.contains(&head) {
        return (Actor::Registry, None);
    }
    if let Some(order) = order_of(s) {
        return (Actor::Order, Some(order));
    }
    match head {
        // The primary's and the team's threat assessments: the enemy's acts on us.
        "combat" | "team" | "threats" => (Actor::Them, None),
        "agent" | "mcp" => (Actor::Agent, None),
        h if ACT_SOURCES.contains(&h) => (acting_actor(), None),
        _ => (Actor::Registry, None),
    }
}

/// Pure: a source's report as a line: its actor (above), its subject (the
/// place when it has one, else the Order or the part of the machine), its
/// door, and the severity it was pushed with.
pub fn source_line(severity: Severity, source: &str, message: &str, target: Option<&str>) -> FeedLine {
    let (actor, order) = actor_of_source(source);
    let words = clean_words(message);
    let head = source.trim().split(':').next().unwrap_or("").to_string();
    let line = match (&order, actor) {
        (Some(o), _) => FeedLine::order(o, words),
        (None, Actor::Them) => FeedLine::new(Actor::Them, words),
        (None, a) => FeedLine::new(a, words).about(Ref::system(&head, &capital(&head.replace('_', " ")))),
    };
    let mut line = line.sev(severity).naming_ids();
    if let Some(t) = target.filter(|t| !t.trim().is_empty()) {
        line = line.at(t);
    }
    line
}

/// A source's report (`telemetry::tlog_feed`) on the attributed feed. Every
/// source becomes a line.
pub fn from_source(severity: Severity, source: &str, message: &str, target: Option<&str>) -> Option<FeedLine> {
    report(source_line(severity, source, message, target))
}

/// A report's words as a line takes them: the first line, its leading
/// shout (`🚨`, `⚠`) dropped.
pub fn clean(message: &str) -> String {
    clean_words(message)
}

/// A report's message as line words: its first line, without shouting.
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
/// defeated`) and whether it ends the raid. The chain's one
/// `attackerRetreated` is worded by whose fleet left: ours (`fleet_ours`)
/// `left`, theirs `attacker left` (CANON r5; V1 note 7). The chain never
/// emits a cancelled raid, so no status reads "called off".
pub fn status_words(status: &str, fleet_ours: bool) -> (String, bool) {
    let end = crate::mcp::raid_view::TERMINAL_STATUSES.contains(&status) || status == "raidVoided";
    let w = match status {
        "attackerDefeated" => "attacker defeated".to_string(),
        "attackerRetreated" if fleet_ours => "left".to_string(),
        "attackerRetreated" => "attacker left".to_string(),
        "raidSuccessful" => "landed".to_string(),
        "demilitarized" | "raidVoided" => "voided".to_string(),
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
                h.door = Some(Door::map(planet));
                h.route = Some(Route::RaidOnUs);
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
    // r24 B10: hours erased and hulls rebuilt, written to the rollup.
    crate::mcp::record_hooks::on_grass(event);
    // r24 6C: a raid beat goes to its planet's room, when that room is on.
    if crate::matrix::rooms::beats_any() {
        if let Some(b) = beat_of(event, &name_of) {
            crate::matrix::rooms::post_beat(&b.planet, b.block, &b.words);
        }
    }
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

// ── r24 6C: a raid's beats, as the planet's room hears them ──────────────────

/// One beat of a raid in public words: REGISTRY's voice, either side named,
/// never a proof, odds or a hash rate (no chain state shows those to a
/// spectator). Any raid, ours or not: the room is the planet's.
#[derive(Clone, Debug, PartialEq)]
pub struct Beat {
    pub planet: String,
    pub block: u64,
    pub words: String,
}

/// A chain number that may arrive as text (`"4"`) or as a number.
fn n_of(v: Option<&Value>) -> Option<u64> {
    match v? {
        Value::Number(n) => n.as_u64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// A struct type's name; a bare type id says `struct` rather than a number.
fn type_word(v: Option<String>) -> String {
    match v {
        Some(t) if !t.chars().all(|c| c.is_ascii_digit()) => t,
        _ => "struct".into(),
    }
}

/// `Halcyon's Command Ship`, or `a Command Ship` when nobody is named.
fn owned(name: &str, what: &str) -> String {
    if name.is_empty() {
        format!("a {what}")
    } else {
        format!("{name}'s {what}")
    }
}

/// A GRASS frame as a raid beat (`None` for a frame that is not one).
/// `names` turns a player id into the name the app knows; a struct's type
/// comes from the snapshot.
pub fn beat_of(event: &crate::mcp::event_buffer::GameEvent, names: &dyn Fn(&str) -> String) -> Option<Beat> {
    beat_with(event, names, &|sid: &str| struct_facts(sid).0)
}

/// Pure: [`beat_of`] with the struct-type reader given.
pub fn beat_with(
    event: &crate::mcp::event_buffer::GameEvent,
    names: &dyn Fn(&str) -> String,
    types: &dyn Fn(&str) -> Option<String>,
) -> Option<Beat> {
    let d = &event.detail;
    let planet = crate::mcp::spectator::planet_of(event)?;
    let block = n_of(d.get("block_height"))
        .filter(|b| *b > 0)
        .or_else(|| crate::game_state::GAME_STATE.read().ok().map(|g| g.current_block_height).filter(|b| *b > 0))?;
    let words = match event.category.as_str() {
        "raid_status" => {
            let status = s_of(d, "status").or_else(|| s_of(d, "raid_status"))?;
            let fleet = s_of(d, "fleet_id").or_else(|| s_of(d, "raiding_fleet"));
            match status.as_str() {
                "initiated" => match fleet {
                    Some(f) => format!("fleet {f} arrived"),
                    None => "raider arrived".into(),
                },
                "raidSuccessful" => match n_of(d.get("seized_ore")) {
                    Some(ore) => format!("landed · {} ore taken", crate::mcp::ticket::fmt_block(ore)),
                    None => "landed".into(),
                },
                "attackerRetreated" => "attacker left".into(),
                "attackerDefeated" => "attacker defeated".into(),
                "demilitarized" | "raidVoided" => "voided".into(),
                _ => return None,
            }
        }
        "struct_attack" => {
            let shots: Vec<&Value> = d.get("eventAttackShotDetail").and_then(|s| s.as_array()).map(|a| a.iter().collect()).unwrap_or_default();
            let destroyed = |s: &Value| matches!(s.get("targetDestroyed"), Some(Value::Bool(true))) || s_of(s, "targetDestroyed").as_deref() == Some("true");
            let shot: &Value = shots.iter().copied().find(|s| destroyed(s)).or_else(|| shots.first().copied())?;
            let atk = names(&s_of(d, "attackerPlayerId").unwrap_or_default());
            let def = names(&s_of(shot, "targetPlayerId").unwrap_or_default());
            let gun = owned(&atk, &type_word(s_of(d, "attackerStructType")));
            let hull = owned(&def, &type_word(s_of(shot, "targetStructType")));
            let mut w = if destroyed(shot) {
                format!("{gun} destroyed {hull}")
            } else {
                match (n_of(shot.get("targetHealthBefore")), n_of(shot.get("targetHealthAfter"))) {
                    (Some(a), Some(b)) => format!("{gun} hit {hull} · {a} → {b}"),
                    _ => format!("{gun} hit {hull}"),
                }
            };
            let countered = matches!((n_of(d.get("attackerHealthBefore")), n_of(d.get("attackerHealthAfter"))), (Some(a), Some(b)) if b < a);
            if countered {
                w.push_str(" · countered");
            }
            if shots.len() > 1 {
                w.push_str(&format!(" · {} shots", shots.len()));
            }
            w
        }
        // A struct going offline (not destroyed): `Halcyon's Refinery offline`.
        "struct_status" => {
            const ONLINE: u64 = 4;
            const DESTROYED: u64 = 32;
            let (now, was) = (n_of(d.get("status"))?, n_of(d.get("status_old"))?);
            if was & ONLINE == 0 || now & ONLINE != 0 || now & DESTROYED != 0 {
                return None;
            }
            let sid = s_of(d, "struct_id")?;
            let owner = event.subject.rsplit('.').next().filter(|o| o.starts_with("1-")).map(|o| names(o)).unwrap_or_default();
            format!("{} offline", owned(&owner, &type_word(types(&sid))))
        }
        _ => return None,
    };
    Some(Beat { planet, block, words })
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
    let fleet_ours = attacker.as_deref().is_some_and(crate::mcp::virtual_players::is_team_player);
    let (words, ended) = status_words(&status, fleet_ours);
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
                h.door = Some(Door::map(&place));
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
    // The raider's record carries what they took (it read 0 for every raid).
    let attacker = RAIDS.lock().unwrap_or_else(|e| e.into_inner()).get(&planet).and_then(|t| t.attacker.clone());
    if let Some(atk) = attacker {
        crate::mcp::combat_lists::record_ore_lost(&atk, amount);
    }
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
    // Our guild, or one a founder of ours holds (Needs you reads their asks).
    let ours = (!my_guild.is_empty() && a.guild == my_guild) || crate::mcp::needs_you::is_held_guild(&a.guild);
    if !ours || a.player.is_empty() || a.player == me {
        return;
    }
    let Some(line) = membership_line(&a, &name_of(&a.player), &name_of(&a.proposer)) else { return };
    let words = line.words.clone();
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
    push(line);
}

/// Pure: a membership change as GUILD's line about the player (`Wren asked
/// to join`), the guild named; an ask is routed as a join request and told
/// in Since you left. `None` for a change nobody needs to read.
pub fn membership_line(a: &crate::mcp::guild_membership::App, who: &str, proposer: &str) -> Option<FeedLine> {
    let words = match (a.kind.as_str(), a.status.as_str()) {
        ("request", "proposed") => format!("{who} asked to join"),
        ("request", "approved") | ("invite", "approved") | ("direct", "approved") | ("proxy", "approved") => format!("{who} joined"),
        ("request", "denied") => format!("{who} was turned down"),
        ("invite", "proposed") => format!("{proposer} invited {who}"),
        _ => return None,
    };
    let mut line = FeedLine::new(Actor::Guild, words).about(Ref::new("player", &a.player, Some(who.to_string())));
    if !a.guild.is_empty() {
        line = line.naming(Ref::new("guild", &a.guild, None));
    }
    if a.kind == "request" && a.status == "proposed" {
        line = line.routed(Route::JoinRequest).sev(Severity::Notice);
    }
    Some(line)
}

/// Planets of ours with a raid line still live (the stream saw it start and
/// not end) — the Response loop's watch covers only while Response is on.
pub fn live_raid_planets() -> Vec<String> {
    // The primary's own planets (a replicant's raid is the Orders' to fight).
    live_raids(|l| l.severity.as_deref() == Some("important"))
}

/// The same for everyone of ours, replicants with us.
pub fn live_raid_planets_all() -> Vec<String> {
    live_raids(|l| l.actor == Actor::Them)
}

fn live_raids(ours: impl Fn(&FeedLine) -> bool) -> Vec<String> {
    let s = store();
    let mut v: Vec<String> = s
        .all()
        .iter()
        .filter(|l| l.live)
        .filter(|l| ours(l))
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

// ── r24 S2 · Scope (Me · Armada · Guild ‹id› · Galaxy) ───────────────────────
// A scope filters which lines are shown, never what a line says or does.

/// Who a line is about: each object it names, as its owner's player id, or
/// the guild id for a guild. A struct, planet or fleet is read through
/// `owner_of` (the snapshot) when its ref does not carry its owner. Pure.
pub fn line_parties(l: &FeedLine, owner_of: &dyn Fn(&str) -> Option<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |who: Option<String>| {
        if let Some(w) = who.filter(|w| !w.is_empty()) {
            if !out.contains(&w) {
                out.push(w);
            }
        }
    };
    let party = |r: &Ref| match r.kind.as_str() {
        "player" | "replicant" | "guild" => Some(r.id.clone()),
        "order" | "agent" | "behaviour" | "section" | "system" => None,
        _ => r.owner.clone().or_else(|| owner_of(&r.id)),
    };
    if let Some(s) = &l.subject {
        add(party(s));
    }
    for r in &l.refs {
        add(party(r));
    }
    for c in &l.lines {
        for p in line_parties(c, owner_of) {
            add(Some(p));
        }
    }
    out
}

/// Whether `l` is shown under `scope`. A line that names nobody (an Order's
/// or the machine's report, your own act) is the armada's, so Me and Armada
/// keep it; an Order's line is always the armada's. Galaxy keeps every
/// line. Pure: `ctx` says who is who, `owner_of` who owns an object.
pub fn line_in_scope(l: &FeedLine, scope: &crate::mcp::viz::Scope, ctx: &crate::mcp::viz::Ctx, owner_of: &dyn Fn(&str) -> Option<String>) -> bool {
    use crate::mcp::viz::Scope;
    if *scope == Scope::Galaxy {
        return true;
    }
    let parties = line_parties(l, owner_of);
    match scope {
        Scope::Guild(_) => parties.iter().any(|p| scope.has(ctx, p, None)),
        _ => {
            if parties.is_empty() {
                return matches!(l.actor, Actor::You | Actor::Agent | Actor::Order | Actor::Registry);
            }
            if *scope == Scope::Armada && l.actor == Actor::Order {
                return true;
            }
            parties.iter().any(|p| scope.has(ctx, p, None))
        }
    }
}

/// The snapshot's owner of a planet, fleet or struct.
fn owner_live(id: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| {
        let field = |v: Option<&Value>| v.and_then(|r| r.get("owner")).and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from);
        match id.split_once('-').map(|(k, _)| k) {
            Some("2") => field(s.planet_row(id)),
            Some("9") => field(s.fleet_row(id)),
            Some("5") => s.struct_row(id).map(|r| r.owner.clone()).filter(|o| !o.is_empty()),
            _ => None,
        }
    })
    .flatten()
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `mcp_feed_lines({since_ms?, until_ms?, subject?:{kind,id}, actor?, limit?, scope?, kind?})`
/// (`kind`: `raid` = raid lines alone, `acts` = without the web board's on/off)
/// → `{lines, left_at_ms?, scope?}`. Lines are pinned first, then newest first.
/// `actor` is `YOU`|`AGENT`|`ORDER`|`GUILD`|`THEM`|`REGISTRY`, or `ORDER
/// ‹name›` for one Order. `scope` (`me`|`armada`|`guild:‹id›`|`galaxy`, r24
/// S2) keeps the lines about that scope; absent, every line.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_feed_lines(
    since_ms: Option<f64>,
    until_ms: Option<f64>,
    subject: Option<SubjectQ>,
    actor: Option<String>,
    limit: Option<usize>,
    scope: Option<String>,
    kind: Option<String>,
) -> Value {
    let scope = match scope.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => None,
        Some(s) => match crate::mcp::viz::Scope::parse(Some(s)) {
            Ok(sc) => Some(sc),
            Err(e) => return json!({ "lines": [], "error": e }),
        },
    };
    let want = limit.unwrap_or(200).clamp(1, 1000);
    let q = Query { since_ms, until_ms, subject, actor, limit: Some(if scope.is_some() { 1000 } else { want }), kind };
    let mut lines = store().query(&q);
    if let Some(sc) = &scope {
        let ctx = crate::mcp::viz::Ctx::live(now_millis());
        lines.retain(|l| line_in_scope(l, sc, &ctx, &owner_live));
        lines.truncate(want);
    }
    let lines = routed_lines(lines);   // P6-S: each line's `quiet` (B14:3 Feed column)
    // Who and whose, for every id the lines show (M1): the words keep the ids.
    let mut ids = Vec::new();
    line_ids(&lines, &mut ids);
    ids.truncate(600);
    let names = names_for(&ids);
    let mut out = json!({ "lines": lines, "names": names });
    if let Some(at) = left_at() {
        out["left_at_ms"] = json!(at);
    }
    if let Some(sc) = &scope {
        out["scope"] = json!(sc.key());
    }
    out
}

// ── Names for the ids a screen shows (REVIEW_2 M1, T14) ──────────────────────

/// Who answers for an id, for [`names_from`]: a player's name, the owner of a
/// planet, fleet or struct, a player's guild, a guild's name. Closures, so a
/// test gives its own.
pub struct NameLookups<'a> {
    pub player_name: &'a dyn Fn(&str) -> Option<String>,
    pub owner_of: &'a dyn Fn(&str) -> Option<String>,
    pub guild_of: &'a dyn Fn(&str) -> Option<String>,
    pub guild_name: &'a dyn Fn(&str) -> Option<String>,
}

/// Every whole chain id in `text` (`1-88`, `2-4410`), in order, once each.
/// A longer id is never read as a shorter one: `1-1950` does not yield `1-195`.
pub fn ids_in(text: &str) -> Vec<String> {
    let b = text.as_bytes();
    let mut out: Vec<String> = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i].is_ascii_digit() && (i == 0 || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'-' || b[i - 1] == b'.')) {
            let mut j = i;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            if j - i <= 2 && j < b.len() && b[j] == b'-' {
                let mut k = j + 1;
                while k < b.len() && b[k].is_ascii_digit() {
                    k += 1;
                }
                let ends = k == b.len() || !(b[k].is_ascii_alphanumeric() || b[k] == b'-');
                if k > j + 1 && k - (j + 1) <= 9 && ends {
                    let id = text[i..k].to_string();
                    if !out.contains(&id) {
                        out.push(id);
                    }
                }
                i = k.max(i + 1);
                continue;
            }
            i = j.max(i + 1);
            continue;
        }
        i += 1;
    }
    out
}

/// Pure: what is known about each id, keyed by id. A player: `name`, `guild`,
/// `guild_name`. A planet, fleet or struct: `owner`, `owner_name`, and the
/// owner's `guild`, `guild_name`. A guild: `name`. A field that is not known is
/// left out, and an id about which nothing is known is left out: the screen
/// then shows the id.
pub fn names_from(ids: &[String], lk: &NameLookups) -> Value {
    let mut out = serde_json::Map::new();
    for id in ids {
        let mut m = serde_json::Map::new();
        let kind = id.split('-').next().unwrap_or("");
        let named = |p: &str| (lk.player_name)(p).filter(|n| !n.trim().is_empty() && n != p);
        let mut guild_of_player = |m: &mut serde_json::Map<String, Value>, p: &str| {
            if let Some(g) = (lk.guild_of)(p) {
                if let Some(n) = (lk.guild_name)(&g) {
                    m.insert("guild_name".into(), json!(n));
                }
                m.insert("guild".into(), json!(g));
            }
        };
        match kind {
            "1" => {
                if let Some(n) = named(id) {
                    m.insert("name".into(), json!(n));
                }
                guild_of_player(&mut m, id);
            }
            "0" => {
                if let Some(n) = (lk.guild_name)(id) {
                    m.insert("name".into(), json!(n));
                }
            }
            "2" | "5" | "9" => {
                if let Some(o) = (lk.owner_of)(id) {
                    if let Some(n) = named(&o) {
                        m.insert("owner_name".into(), json!(n));
                    }
                    guild_of_player(&mut m, &o);
                    m.insert("owner".into(), json!(o));
                }
            }
            _ => {}
        }
        if !m.is_empty() {
            out.insert(id.clone(), Value::Object(m));
        }
    }
    Value::Object(out)
}

/// [`names_from`] over what this install knows now: the primary, the
/// replicants' callsigns, the snapshot, the guild list. Never reads the network.
pub fn names_for(ids: &[String]) -> Value {
    fn player_name(p: &str) -> Option<String> {
        Some(name_of(p))
    }
    fn owner_of(id: &str) -> Option<String> {
        crate::mcp::perception::with_snapshot(|s| match id.split('-').next() {
            Some("2") => s.planet_row(id).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(String::from),
            Some("9") => s.fleet_row(id).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(String::from),
            Some("5") => s.struct_row(id).map(|r| r.owner.clone()),
            _ => None,
        })
        .flatten()
        .filter(|o| !o.is_empty())
    }
    fn guild_of(p: &str) -> Option<String> {
        (crate::mcp::rollup::Lookups::live().guild_of)(p)
    }
    fn guild_name(g: &str) -> Option<String> {
        let listed = crate::mcp::game_stats::snapshot()
            .get("guilds")
            .and_then(|l| l.as_array())
            .and_then(|l| l.iter().find(|x| x.get("guild_id").and_then(|v| v.as_str()) == Some(g)))
            .and_then(|x| x.get("name"))
            .and_then(|n| n.as_str())
            .filter(|n| !n.is_empty())
            .map(String::from);
        listed.or_else(|| crate::guild_directory::guild_name(g))
    }
    let mut out = names_from(ids, &NameLookups { player_name: &player_name, owner_of: &owner_of, guild_of: &guild_of, guild_name: &guild_name });
    // A struct also says what it is (`Starfighter`), where the catalogue knows.
    for id in ids.iter().filter(|i| i.starts_with("5-")) {
        if let (Some(ty), _, _) = struct_facts(id) {
            out[id.as_str()]["type"] = json!(ty);
        }
    }
    // A planet also says its own name ("Oymop Major"), when it has one.
    for id in ids.iter().filter(|i| i.starts_with("2-")) {
        if let Some(n) = crate::mcp::planet_names::name_of(id) {
            out[id.as_str()]["name"] = json!(n);
        }
    }
    out
}

/// The ids a set of lines shows: each line's subject, refs, door and words,
/// and its fold's lines.
fn line_ids(lines: &[FeedLine], out: &mut Vec<String>) {
    for l in lines {
        let mut push = |id: &str| {
            for x in ids_in(id) {
                if !out.contains(&x) {
                    out.push(x);
                }
            }
        };
        if let Some(s) = &l.subject {
            push(&s.id);
        }
        for r in &l.refs {
            push(&r.id);
        }
        push(&l.words);
        line_ids(&l.lines, out);
    }
}

fn request_records(lines: &[FeedLine], player: &str, request: &str, out: &mut Vec<FeedLine>) {
    for line in lines {
        if let Some(more) = &line.more {
            if more["request_id"].as_str() == Some(request) && more["player"].as_str() == Some(player) {
                let mut record = line.clone();
                record.lines.clear();
                out.push(record);
            }
        }
        request_records(&line.lines, player, request, out);
    }
}

#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_assignment_trace(player: String, request_id: String) -> Result<Value, String> {
    if Ref::of_id(&player).is_none_or(|r| r.kind != "player")
        || request_id.is_empty() || request_id.len() > 128 || request_id.chars().any(char::is_control) {
        return Err("Invalid assignment request".into());
    }
    let mut records = Vec::new();
    request_records(store().all(), &player, &request_id, &mut records);
    Ok(json!({ "lines": records }))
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

    /// REVIEW_2 M1/T14: ids are read whole, and each kind says who is behind it.
    #[test]
    fn the_ids_a_line_shows_are_named_whole() {
        assert_eq!(ids_in("Kestrin raided 2-4410 · 5-44 · HP 6 → 4"), vec!["2-4410", "5-44"]);
        assert_eq!(ids_in("raid on 2-8840 landed · 273 ore taken"), vec!["2-8840"]);
        assert_eq!(ids_in("1-1950 and 1-195, then 1-195 again"), vec!["1-1950", "1-195"]);
        assert!(ids_in("v0.3-3 · 12:44–13:07 · 2026-12-11 · 0.5-1KW").is_empty(), "dates, versions and ranges are not ids");
        let lk = NameLookups {
            player_name: &|p| match p { "1-303" => Some("Trendy".into()), "1-9" => Some("1-9".into()), _ => None },
            owner_of: &|id| match id { "2-111085" | "9-303" => Some("1-303".into()), "5-932934" => Some("1-9".into()), _ => None },
            guild_of: &|p| (p == "1-303").then(|| "0-20".to_string()),
            guild_name: &|g| (g == "0-20").then(|| "SN Corp".to_string()),
        };
        let ids: Vec<String> = ["1-303", "2-111085", "9-303", "5-932934", "0-20", "2-1", "4-7"].iter().map(|s| s.to_string()).collect();
        let n = names_from(&ids, &lk);
        assert_eq!(n["1-303"], json!({ "name": "Trendy", "guild": "0-20", "guild_name": "SN Corp" }));
        assert_eq!(n["2-111085"], json!({ "owner": "1-303", "owner_name": "Trendy", "guild": "0-20", "guild_name": "SN Corp" }));
        assert_eq!(n["9-303"]["owner_name"], "Trendy");
        assert_eq!(n["5-932934"], json!({ "owner": "1-9" }), "a name that is only the id is no name");
        assert_eq!(n["0-20"], json!({ "name": "SN Corp" }));
        assert!(n.get("2-1").is_none() && n.get("4-7").is_none(), "nothing known: left out");
    }

    #[test]
    fn assignment_trace_searches_old_and_nested_records_for_the_exact_player() {
        let mut old = FeedLine::new(Actor::You, "old assignment");
        old.more = Some(json!({"player":"1-7","request_id":"attempt"}));
        let mut fold = FeedLine::new(Actor::You, "group");
        fold.lines.push(old.clone());
        let mut other = old.clone();
        other.more = Some(json!({"player":"1-8","request_id":"attempt"}));
        let mut lines = vec![fold, other];
        old.more = Some(json!({"player":"1-7","request_id":"attempt-2"}));
        lines.extend(std::iter::repeat(old).take(200));
        let mut hits = Vec::new();
        request_records(&lines, "1-7", "attempt", &mut hits);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].words, "old assignment");
    }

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
        assert_eq!(actor_of("pow_complete:5-234309", None), (Actor::Order, Some("Harvest".into())), "a row from before the kind segment");
        assert_eq!(actor_of("pow_complete:5-234309:mine", None), (Actor::Order, Some("Harvest".into())));
        assert_eq!(actor_of("pow_complete:5-234309:refine", None), (Actor::Order, Some("Harvest".into())));
        assert_eq!(actor_of("pow_complete:5-234309:build", None), (Actor::Order, Some("Build".into())));
        assert_eq!(actor_of("pow_complete:9-4219:raid", None), (Actor::Order, Some("Raid".into())));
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
        // A price nobody can read (base units, a denom) is said in whole coins.
        assert_eq!(short_reason("failed to execute message; message index: 0: player (1-2) cannot afford agreement_open: requires 1500000ualpha"), "it costs 1.50g, more than the account holds");
        assert!(short_reason("player (1-2) cannot afford x: requires 1000000uguild.0-999").starts_with("it costs 1 uguild.0-999"));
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
        tally.outcome = Some(status_words("attackerRetreated", false).0);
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
        s.push(line_at(Actor::Registry, "North Ring · share 1.5KW", 3_000.0));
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
    fn a_kind_is_kept_before_the_page_is_cut() {
        // 300 Defend lines newer than the one raid line and the one real agent act.
        let mut s = Store::default();
        let mut raid = line_at(Actor::Order, "1-2155 sent to raid 2-111085", 1_000.0);
        raid.order = Some("Raid".into());
        s.push(raid);
        s.push(line_at(Actor::Agent, "switched Order Harvest off", 2_000.0));
        for i in 0..300 {
            let mut d = line_at(Actor::Order, "1-1985: set 5-50753 → 5-50834", 3_000.0 + i as f64);
            d.order = Some("Defend".into());
            s.push(d);
            let mut a = line_at(Actor::Agent, "turned the web dashboard on", 3_000.5 + i as f64);
            a.subject = Some(Ref::new("system", "access", None));
            s.push(a);
        }
        let words = |q: Query| s.query(&q).into_iter().map(|l| l.words).collect::<Vec<_>>();
        assert!(!words(Query::default()).iter().any(|w| w.contains("raid 2-111085")), "the plain page is all Defend and access");
        assert_eq!(words(Query { kind: Some("raid".into()), ..Default::default() }), vec!["1-2155 sent to raid 2-111085"]);
        assert_eq!(words(Query { kind: Some("acts".into()), actor: Some("AGENT".into()), ..Default::default() }), vec!["switched Order Harvest off"]);
        assert_eq!(words(Query { actor: Some("AGENT".into()), ..Default::default() }).len(), 200, "without it the switches fill the page");
    }

    #[test]
    fn an_orders_signatures_fold_into_one_line_per_stretch() {
        let mut s = Store::default();
        let t0 = 7.0 * 3_600_000.0 + 60_000.0; // 07:01
        let sig = |t: f64, w: &str| { let mut l = line_at(Actor::Order, w, t); l.order = Some("Harvest".into()); l };
        fold_order_tx(&mut s, "Harvest", sig(t0, "mine"), false, "mine");
        fold_order_tx(&mut s, "Harvest", sig(t0 + 60_000.0, "mine"), false, "mine");
        fold_order_tx(&mut s, "Harvest", sig(t0 + 120_000.0, "refine"), false, "refine");
        let h = fold_order_tx(&mut s, "Harvest", sig(t0 + 180_000.0, "mine · refused · stale"), true, "mine");
        assert_eq!(s.all().len(), 1, "one line for the stretch");
        assert_eq!(h.words, "3 signed · mine 2 · refine 1 · 1 refused");
        assert_eq!(h.tally.as_ref().map(|t| (t.signed, t.refused)), Some((3, 1)));
        assert_eq!(h.severity.as_deref(), Some("notice"), "a refusal marks the line");
        assert_eq!(h.order.as_deref(), Some("Harvest"));
        assert_eq!(h.lines.len(), 4, "the signatures stay under it");
        // Another Order is its own line; a new clock hour starts a new line.
        fold_order_tx(&mut s, "Sweep", sig(t0 + 200_000.0, "send"), false, "send");
        assert_eq!(s.all().len(), 2);
        fold_order_tx(&mut s, "Harvest", sig(8.0 * 3_600_000.0 + 1.0, "mine"), false, "mine");
        assert_eq!(s.all().len(), 3, "never spans two clock hours");
        // Kinds are what a commander counts.
        assert_eq!(kind_of_action("/structs.structs.MsgStructOreMinerComplete"), "mine");
        assert_eq!(kind_of_action("/structs.structs.MsgStructOreRefineryComplete"), "refine");
        assert_eq!(kind_of_action("/structs.structs.MsgStructBuildComplete"), "build");
        assert_eq!(kind_of_action("/structs.structs.MsgPlanetRaidComplete"), "raid");
        assert_eq!(kind_of_action("/structs.structs.MsgVaultSend"), "send");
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
        assert_eq!(status_words("attackerDefeated", false), ("attacker defeated".into(), true));
        assert_eq!(status_words("initiated", false), ("raider arrived".into(), false));
    }

    #[test]
    fn a_retreat_is_worded_by_whose_fleet_left_and_nothing_is_called_off() {
        assert_eq!(status_words("attackerRetreated", true), ("left".into(), true), "our fleet left");
        assert_eq!(status_words("attackerRetreated", false), ("attacker left".into(), true), "theirs did");
        // The chain never emits a cancelled raid: no status says "called off".
        assert!(!status_words("raidCancelled", true).0.contains("called off"));
        assert!(!status_words("raidCancelled", false).1, "not a chain end");
        // Our own raid that left routes as a raid end of ours.
        assert_eq!(route_of(&FeedLine::new(Actor::Order, "Raid 2-5307 · left · block 2,591,346")), Some("raid_end_ours"));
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
    fn report_words_lose_their_shouting() {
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

    // ── A6: every source is a line with an actor, a subject and a door ──

    fn door_of(l: &FeedLine) -> (String, String, String) {
        let d = l.door.clone().expect("a door");
        (d.label, d.kind, d.id)
    }
    fn subject_of(l: &FeedLine) -> (String, String) {
        let s = l.subject.clone().expect("a subject");
        (s.kind, s.id)
    }

    #[test]
    fn chain_family_speaks_as_the_record_with_its_place_in_system() {
        let stall = crate::mcp::chain_health::chain_line("the node is 40 blocks behind", true);
        assert_eq!(stall.actor, Actor::Registry);
        assert_eq!(subject_of(&stall), ("system".into(), "chain".into()));
        assert_eq!(door_of(&stall), ("Health".into(), "section".into(), "system/health".into()));
        assert_eq!(stall.severity.as_deref(), Some("important"));
        assert_eq!(crate::mcp::chain_health::chain_line("caught up", false).severity.as_deref(), Some("notice"));
        // A game-window transaction that never landed: YOU's, its words under ⋯.
        let settle = crate::mcp::event_buffer::settle_line("/structs.structs.MsgStructBuildInitiate", "out of gas. gasWanted 1", Some(11), None);
        assert_eq!(settle.actor, Actor::You);
        assert_eq!(settle.words, "Start a build did not land · out of gas");
        assert_eq!(door_of(&settle), ("Signing".into(), "section".into(), "system/signing".into()));
        assert_eq!(route_of(&settle), Some("signing_failed"));
        // Signed by an Order: the Order's, and the chain's preamble is left off.
        let raw = "failed to execute message; message index: 0: Struct (5-9021) not found";
        let shot = crate::mcp::event_buffer::settle_line("/structs.structs.MsgStructAttack", raw, Some(1), Some("auto_response:1-195"));
        assert_eq!((shot.actor, shot.order.as_deref()), (Actor::Order, Some("Response")));
        assert!(shot.words.ends_with("did not land · struct not found"), "{}", shot.words);
        assert_eq!(route_of(&shot), Some("signing_failed"));
        // The policy engine: power on the primary's face, a struct by its id.
        let power = crate::game_state::policy_line("power_alert", "power_critical", "load 98%", Severity::Important, "1-195");
        assert_eq!((power.actor, subject_of(&power)), (Actor::Registry, ("player".into(), "1-195".into())));
        assert_eq!(door_of(&power), ("Power".into(), "section".into(), "power".into()));
        let built = crate::game_state::policy_line("info", "struct_built", "Struct 5-9021 has finished building", Severity::Notice, "1-195");
        assert_eq!(subject_of(&built), ("struct".into(), "5-9021".into()));
        assert_eq!(door_of(&built), ("Struct".into(), "struct".into(), "5-9021".into()));
        assert_eq!(built.words, "Struct 5-9021 has finished building");
        let rebuild = crate::game_state::policy_line("auto_rebuild_losses", "rebuild", "5-1", Severity::Notice, "1-195");
        assert_eq!((rebuild.actor, rebuild.order.as_deref()), (Actor::Order, Some("Rebuild losses")));
    }

    #[test]
    fn transfer_family_is_whoever_acts_about_who_gets_it() {
        let sent = crate::mcp::tools::board_pages::transfer_line("sent 5g from Vesk to Corvane".into(), "1-1");
        assert_eq!(sent.actor, Actor::You, "a window's act (no agent scope)");
        assert_eq!(subject_of(&sent), ("player".into(), "1-1".into()));
        assert_eq!(door_of(&sent), ("Player".into(), "player".into(), "1-1".into()));
        assert_eq!(sent.severity.as_deref(), Some("notice"));
        let to_guild = crate::mcp::tools::board_pages::transfer_line("sent 5g to Orbital Hydro".into(), "0-1");
        assert_eq!(door_of(&to_guild), ("Guild".into(), "guild".into(), "0-1".into()));
        // An allocation has no Dossier: its door is Power.
        let alloc = crate::mcp::tools::board_pages::allocation_line("set allocation 6-12 to 2KW".into(), "6-12");
        assert_eq!(subject_of(&alloc), ("allocation".into(), "6-12".into()));
        assert_eq!(door_of(&alloc), ("Power".into(), "section".into(), "power".into()));
        let inf = crate::mcp::tools::infusions::infusion_line("Vesk infused 1.50g into reactor 3-14".into());
        assert_eq!(door_of(&inf), ("Reactor".into(), "reactor".into(), "3-14".into()));
        // An Order's money: ORDER Infuse (Keep me powered is its room rule),
        // door Power, naming the player.
        let keep = crate::mcp::auto_infuse::infuse_line("infused 1.50g into reactor 3-14".into(), "1-195");
        assert_eq!((keep.actor, keep.order.as_deref()), (Actor::Order, Some("Infuse")));
        assert_eq!(actor_of("keep_powered:1-195", None), (Actor::Order, Some("Infuse".into())), "Keep me powered's old rows are Infuse's");
        assert_eq!(door_of(&keep), ("Power".into(), "section".into(), "power".into()));
        assert!(keep.refs.iter().any(|r| r.id == "1-195"));
        // Inside an agent's tool call, the same act is AGENT's.
        let rt = tokio::runtime::Builder::new_current_thread().build().unwrap();
        let agent = rt.block_on(as_agent(async { crate::mcp::tools::board_pages::transfer_line("sent 5g".into(), "1-1") }));
        assert_eq!(agent.actor, Actor::Agent);
        // A refusal is the act's own line, its chain words under ⋯.
        let no = not_sent("Send", "refused: insufficient funds. 4 held");
        assert_eq!(no.words, "Send not sent · insufficient funds");
        assert_eq!(route_of(&no), Some("signing_failed"));
    }

    #[test]
    fn raid_family_stands_on_the_planet_with_map_as_its_door() {
        let armed = crate::mcp::auto_raid::raid_line("1-4251: raid clock armed at 2-8812 — proof started against 1-2207".into(), "2-8812")
            .sev(Severity::Important);
        assert_eq!((armed.actor, armed.order.as_deref()), (Actor::Order, Some("Raid")));
        assert_eq!(subject_of(&armed), ("planet".into(), "2-8812".into()));
        assert_eq!(door_of(&armed), ("Map".into(), "map".into(), "2-8812".into()));
        assert!(armed.refs.iter().any(|r| r.kind == "player" && r.id == "1-4251") && armed.refs.iter().any(|r| r.id == "1-2207"));
        assert_eq!(route_of(&armed), Some("order_acted"));
        // A threat assessment: THEM on the place, important.
        let threat = crate::game_state::threat_line("⚠ Kestrin is under fire\nmore", Some("2-4410"));
        assert_eq!(threat.actor, Actor::Them);
        assert_eq!(threat.words, "Kestrin is under fire");
        assert_eq!(door_of(&threat), ("Map".into(), "map".into(), "2-4410".into()));
        assert_eq!(threat.severity.as_deref(), Some("important"));
        // The home guard holds our own move: the act's line, on its place.
        let held = home_guard_line("Move not sent · home guard · ore pile 4,000".into(), "2-9");
        assert_eq!((held.actor, door_of(&held).1), (Actor::You, "map".into()));
        // A fleet is a fleet, never a planet (ids by kind, not by prefix text).
        assert_eq!(subject_of(&FeedLine::order("Raid", "x").at("9-4219")), ("fleet".into(), "9-4219".into()));
        assert_eq!(subject_of(&FeedLine::order("Raid", "x").at("not-a-place")), ("order".into(), "Raid".into()));
        // A raid fold names its row by its source, live then its outcome.
        let mut head = FeedLine::new(Actor::Them, "Kestrin raided 2-4410").routed(Route::RaidOnUs);
        head.live = true;
        assert_eq!(route_of(&head), Some("raid_on_us"));
        head.live = false;
        assert_eq!(route_of(&head), Some("raid_outcome"));
    }

    #[test]
    fn guild_family_names_the_player_and_routes_the_ask() {
        let a = crate::mcp::guild_membership::App {
            guild: "0-18".into(),
            player: "1-6011".into(),
            kind: "request".into(),
            status: "proposed".into(),
            proposer: String::new(),
            substation: "4-31".into(),
        };
        let l = membership_line(&a, "Wren", "").unwrap();
        assert_eq!((l.actor, l.words.as_str()), (Actor::Guild, "Wren asked to join"));
        assert_eq!(subject_of(&l), ("player".into(), "1-6011".into()));
        assert_eq!(door_of(&l), ("Player".into(), "player".into(), "1-6011".into()));
        assert!(l.refs.iter().any(|r| r.kind == "guild" && r.id == "0-18"));
        assert_eq!((l.route, l.severity.as_deref()), (Some(Route::JoinRequest), Some("notice")), "an ask leads Since you left");
        assert_eq!(route_of(&l), Some("join_request"));
        let joined = membership_line(&crate::mcp::guild_membership::App { status: "approved".into(), ..a.clone() }, "Wren", "").unwrap();
        assert_eq!((joined.words.as_str(), joined.route), ("Wren joined", None));
        assert!(membership_line(&crate::mcp::guild_membership::App { kind: "invite".into(), status: "denied".into(), ..a }, "Wren", "").is_none());
        // A guild act through the shim: whoever acts, about the guild part.
        let founding = source_line(Severity::Notice, "guild", "founded 0-18 · Ashfall", None);
        assert_eq!(founding.actor, Actor::You);
        assert!(founding.refs.iter().any(|r| r.kind == "guild" && r.id == "0-18"));
        assert!(founding.door.is_some());
    }

    #[test]
    fn cluster_and_armada_work_reports_are_their_orders() {
        let rep = crate::mcp::auto_replicate::replicate_line("replicated Night-7 (raider) · 1-9001".into());
        assert_eq!((rep.actor, rep.order.as_deref()), (Actor::Order, Some("Replicate")));
        assert_eq!(subject_of(&rep), ("system".into(), "roster".into()));
        assert_eq!(door_of(&rep), ("Armada".into(), "section".into(), "armada/roster".into()));
        assert!(rep.refs.iter().any(|r| r.id == "1-9001"));
        let mass = crate::mcp::tools::mass_action::armada_line(Actor::Agent, "launched 3 of 3 player(s)".into(), Ref::system("roster", "Armada"));
        assert_eq!((mass.actor, door_of(&mass).2), (Actor::Agent, "armada/roster".into()));
        // A loop's shim tag is its ORDER, its Order's Dossier the door.
        let harvest = source_line(Severity::Info, "auto_harvest", "started 12 mine/refine task(s)", None);
        assert_eq!((harvest.actor, harvest.order.as_deref()), (Actor::Order, Some("Harvest")));
        assert_eq!(door_of(&harvest), ("Order".into(), "order".into(), "Harvest".into()));
        let work = source_line(Severity::Notice, "crew_work", "finished mine on 2-6120 for 1-874", Some("2-6120"));
        assert_eq!((work.order.as_deref(), door_of(&work).1), (Some("Cluster work"), "map".into()));
        // An Order's line with no Log door is still told (worthTelling).
        assert_ne!(door_of(&harvest).1, "log");
    }

    #[test]
    fn from_source_drops_no_source() {
        // Every tag the app has pushed (and an unknown one) is a line with an actor.
        let tags = [
            "auto_raid", "auto_response", "auto_defend", "auto_harvest", "auto_build", "auto_infuse", "auto_sweep", "replicate",
            "delegation", "home_guard", "watchdog", "combat", "team", "chain", "tx", "hasher", "agent", "board", "web_board",
            "companion", "config", "war", "transfer", "allocation", "energy", "infusion", "guild", "launch", "sweep",
            "appearance", "callsign", "txq", "power_alert", "something_new",
        ];
        for t in tags {
            let l = source_line(Severity::Notice, t, "🚨 words for 2-4410\nsecond line", None);
            assert_eq!(l.words, "words for 2-4410", "{t}");
            assert_eq!(l.severity.as_deref(), Some("notice"), "{t} keeps its severity");
            if l.actor != Actor::Them {
                assert!(l.subject.is_some() && l.door.is_some(), "{t} has a subject and a door");
            }
        }
        assert_eq!(actor_of_source("combat").0, Actor::Them);
        assert_eq!(actor_of_source("chain").0, Actor::Registry);
        assert_eq!(actor_of_source("agent").0, Actor::Agent);
        assert_eq!(actor_of_source("transfer").0, Actor::You);
        assert_eq!(actor_of_source("watchdog"), (Actor::Order, Some("Damage control".into())));
        assert_eq!(actor_of_source("something_new").0, Actor::Registry);
        // A target puts the line on its place.
        let t = source_line(Severity::Important, "team", "1 team threat(s)", Some("2-4410"));
        assert_eq!((t.actor, door_of(&t).1), (Actor::Them, "map".into()));
    }

    /// r24 S2: Me keeps lines about the primary's objects, Armada the
    /// team's and every Order's, a Guild its own and its members', Galaxy
    /// every line. A line that names nobody is ours.
    #[test]
    fn scope_keeps_the_lines_about_that_scope() {
        use crate::mcp::viz::{Ctx, Scope};
        let fleet_owner = |_: &str| None;
        let guild_of = |p: &str| match p { "1-195" | "1-4310" => Some("0-1".to_string()), "1-2207" => Some("0-7".to_string()), _ => None };
        let ctx = Ctx {
            now_ms: 0.0,
            primary: Some("1-195".into()),
            team: ["1-195", "1-4310"].iter().map(|s| s.to_string()).collect(),
            groups: Default::default(),
            lk: crate::mcp::rollup::Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of },
        };
        let owner_of = |id: &str| match id { "2-4410" => Some("1-195".to_string()), "2-5307" => Some("1-900".to_string()), _ => None };
        let mut on_us = FeedLine::new(Actor::Them, "Kestrin raided 2-4410");
        on_us.subject = Some(Ref::player("1-2207"));
        on_us.refs = vec![Ref::place("2-4410")];
        let mut loss = FeedLine::new(Actor::Order, "· Oriel-88 at 2-5307 · 2 Starfighters lost");
        loss.order = Some("Raid".into());
        loss.refs = vec![Ref::player("1-4310"), Ref::place("2-5307")];
        let mut ask = FeedLine::new(Actor::Guild, "Wren asked to join Ashfall");
        ask.subject = Some(Ref::player("1-6011"));
        ask.refs = vec![Ref::new("guild", "0-18", Some("Ashfall".into()))];
        let sweep = FeedLine::new(Actor::Order, "· sent 30g to Vesk");
        let mut them = FeedLine::new(Actor::Them, "Kestrin raided 2-9999");
        them.subject = Some(Ref::player("1-2207"));
        let lines = [&on_us, &loss, &ask, &sweep, &them];
        let keep = |sc: &Scope| lines.iter().map(|l| line_in_scope(l, sc, &ctx, &owner_of)).collect::<Vec<_>>();
        assert_eq!(keep(&Scope::Me), [true, false, false, true, false], "Me: our planet, our own reports");
        assert_eq!(keep(&Scope::Armada), [true, true, false, true, false], "Armada: and the replicants' Orders");
        assert_eq!(keep(&Scope::Guild("0-18".into())), [false, false, true, false, false], "Ashfall: its own ask");
        assert_eq!(keep(&Scope::Guild("0-1".into())), [true, true, false, false, false], "Orbital Hydro: its members");
        assert_eq!(keep(&Scope::Galaxy), [true; 5]);
        // A fold's own lines count: the parties of the raid's lines are the raid's.
        let mut fold = FeedLine::new(Actor::Them, "a raid");
        fold.lines = vec![on_us.clone()];
        assert!(line_in_scope(&fold, &Scope::Me, &ctx, &owner_of));
    }
}

#[cfg(test)]
mod beat_tests {
    //! r24 6C: a raid's beats as the planet room hears them (S2 frame 3's words).
    use super::*;
    use crate::mcp::event_buffer::GameEvent;

    fn ev(category: &str, detail: Value) -> GameEvent {
        GameEvent { category: category.into(), subject: "structs.planet.2-8812".into(), detail, timestamp: 0.0 }
    }
    fn names(pid: &str) -> String {
        match pid {
            "1-4219" => "Tollan-3".into(),
            "1-3318" => "Halcyon".into(),
            _ => String::new(),
        }
    }

    #[test]
    fn the_kill_names_both_sides_and_nothing_private() {
        let b = beat_of(
            &ev("struct_attack", json!({
                "planet_id": "2-8812", "block_height": "2591376",
                "attackerPlayerId": "1-4219", "attackerStructType": "Battleship",
                "attackerHealthBefore": "3", "attackerHealthAfter": "3",
                "eventAttackShotDetail": [{ "targetPlayerId": "1-3318", "targetStructType": "Command Ship",
                    "targetHealthBefore": "2", "targetHealthAfter": "0", "targetDestroyed": true }],
            })),
            &names,
        )
        .expect("a beat");
        assert_eq!(b, Beat { planet: "2-8812".into(), block: 2_591_376, words: "Tollan-3's Battleship destroyed Halcyon's Command Ship".into() });
        for w in ["proof", "odds", "of 20", "MH/s", "hash"] {
            assert!(!b.words.contains(w), "{w} in a public beat");
        }
    }

    #[test]
    fn a_hit_says_its_hp_and_a_counter() {
        let b = beat_of(
            &ev("struct_attack", json!({
                "planet_id": "2-8812", "block_height": 2591362,
                "attackerPlayerId": "1-3318", "attackerStructType": "Frigate",
                "attackerHealthBefore": 3, "attackerHealthAfter": 2,
                "eventAttackShotDetail": [{ "targetPlayerId": "1-4219", "targetStructType": "Frigate",
                    "targetHealthBefore": "3", "targetHealthAfter": "1", "targetDestroyed": false }],
            })),
            &names,
        )
        .unwrap();
        assert_eq!(b.words, "Halcyon's Frigate hit Tollan-3's Frigate · 3 → 1 · countered");
    }

    #[test]
    fn raid_status_beats_and_the_frames_that_are_not() {
        let at = |status: &str, extra: Value| {
            let mut d = json!({ "planet_id": "2-8812", "block_height": "2591382", "status": status, "fleet_id": "9-4219" });
            if let (Some(o), Some(e)) = (d.as_object_mut(), extra.as_object()) {
                o.extend(e.clone());
            }
            beat_of(&ev("raid_status", d), &names).map(|b| b.words)
        };
        assert_eq!(at("initiated", json!({})).as_deref(), Some("fleet 9-4219 arrived"));
        assert_eq!(at("raidSuccessful", json!({ "seized_ore": "3900" })).as_deref(), Some("landed · 3,900 ore taken"));
        assert_eq!(at("attackerRetreated", json!({})).as_deref(), Some("attacker left"));
        assert_eq!(at("shieldsVulnerable", json!({})), None, "not a beat");
        assert_eq!(beat_of(&ev("struct_move", json!({ "planet_id": "2-8812", "block_height": "1" })), &names), None);
    }

    #[test]
    fn a_struct_going_offline_is_a_beat_and_coming_online_is_not() {
        let types = |sid: &str| (sid == "5-33142").then(|| "Refinery".to_string());
        let frame = |now: u64, was: u64| GameEvent {
            category: "struct_status".into(),
            subject: "structs.planet.2-8812.1-3318".into(),
            detail: json!({ "status": now, "status_old": was, "struct_id": "5-33142", "block_height": 2591375 }),
            timestamp: 0.0,
        };
        let off = beat_with(&frame(3, 7), &names, &types).expect("offline is a beat");
        assert_eq!((off.planet.as_str(), off.block, off.words.as_str()), ("2-8812", 2_591_375, "Halcyon's Refinery offline"));
        assert_eq!(beat_with(&frame(7, 3), &names, &types), None, "online");
        assert_eq!(beat_with(&frame(32 | 3, 7), &names, &types), None, "a destroy is the attack's beat");
    }
}
