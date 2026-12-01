//! Authority: how much of the game the player has handed to the agent.
//!
//! One question sets it — "How much should I run?" — answered with a level
//! (Advisor, Copilot, Commander, Autonomous) and, optionally, a different
//! level per area (economy, combat, fleet, guild). The level decides, for each
//! thing the agent tries to do through MCP, whether the agent just does it,
//! asks the player first, or is refused:
//!
//! | Level      | Decides alone                                   | Asks about                                   |
//! |------------|-------------------------------------------------|----------------------------------------------|
//! | Advisor    | nothing                                         | every change                                 |
//! | Copilot    | upkeep; spends within the daily allowance        | raids, attacks, combat loops, fleet, guild   |
//! | Commander  | the above + combat against bots, fleet changes   | combat against humans, guild, over-allowance |
//! | Autonomous | everything the safety gates allow               | nothing                                      |
//!
//! Rules the rest of the module keeps:
//! * **The agent decides by default.** Reads are never gated, and a level that
//!   was never answered counts as Autonomous: a player who never chose
//!   isn't held back, and anyone who wants a tighter leash picks one.
//! * **Only the player raises it.** A level, an override or a retired question
//!   goes up only from the player's own answer to a question or from a trusted
//!   window. The agent may lower its own level any time.
//! * **Questions retire.** Every question offers "Yes, and stop asking me
//!   about this", which records the question's key in `retired`.
//! * **Questions have a budget** (`questions_per_hour`, Advisor exempt). Past
//!   it, the safe default — not doing it — is taken and said.
//! * **Nobody decides a forbidden thing.** A target the combat lists protect
//!   is refused, not asked about.
//!
//! The native loops (auto_raid, auto_response, …) are not gated here: they
//! run under their own settings and mandates. This gate is for what the agent
//! does on its own initiative through tool calls.

use std::collections::{BTreeMap, VecDeque};
use std::sync::{LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const FILE: &str = "authority.json";
const HOUR_MS: f64 = 3_600_000.0;
const DAY_MS: f64 = 24.0 * HOUR_MS;
const UALPHA_PER_GRAM: u64 = 1_000_000;

/// How much the agent runs on its own. Ordered: a later level allows more.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Level {
    Advisor,
    Copilot,
    Commander,
    Autonomous,
}

impl Level {
    pub const ALL: [Level; 4] = [Level::Advisor, Level::Copilot, Level::Commander, Level::Autonomous];

    pub fn id(self) -> &'static str {
        match self {
            Level::Advisor => "advisor",
            Level::Copilot => "copilot",
            Level::Commander => "commander",
            Level::Autonomous => "autonomous",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Level::Advisor => "Advisor",
            Level::Copilot => "Copilot",
            Level::Commander => "Commander",
            Level::Autonomous => "Autonomous",
        }
    }

    /// The option title the level question shows.
    pub fn title(self) -> &'static str {
        match self {
            Level::Advisor => "Advisor: I recommend, you act",
            Level::Copilot => "Copilot: I run the economy, I ask before fighting",
            Level::Commander => "Commander: I also fight bots, I ask before fighting people",
            Level::Autonomous => "Autonomous: I run everything the safety rules allow",
        }
    }

    pub fn parse(s: &str) -> Option<Level> {
        Level::ALL.into_iter().find(|l| l.id().eq_ignore_ascii_case(s.trim()))
    }
}

/// Where a decision falls.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Area {
    Economy,
    Combat,
    Fleet,
    Guild,
    Comms,
}

impl Area {
    pub const ALL: [Area; 5] = [Area::Economy, Area::Combat, Area::Fleet, Area::Guild, Area::Comms];

    pub fn id(self) -> &'static str {
        match self {
            Area::Economy => "economy",
            Area::Combat => "combat",
            Area::Fleet => "fleet",
            Area::Guild => "guild",
            Area::Comms => "comms",
        }
    }

    pub fn parse(s: &str) -> Option<Area> {
        Area::ALL.into_iter().find(|a| a.id().eq_ignore_ascii_case(s.trim()))
    }
}

/// A question the player retired with "stop asking me about this".
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Retired {
    pub since_ms: f64,
    pub by: String,
}

/// The stored setting.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Authority {
    /// `None` until the player answers the level question; counts as
    /// [`DEFAULT_LEVEL`].
    #[serde(default)]
    pub level: Option<Level>,
    #[serde(default)]
    pub overrides: BTreeMap<Area, Level>,
    /// Alpha the agent may spend per day without asking, in grams.
    #[serde(default = "default_allowance_grams")]
    pub daily_alpha_grams: u64,
    /// Questions the agent may put to the player per rolling hour.
    #[serde(default = "default_questions_per_hour")]
    pub questions_per_hour: u32,
    /// Question keys the player answered "stop asking" to.
    #[serde(default)]
    pub retired: BTreeMap<String, Retired>,
    /// When the level question was last put, answered or not.
    #[serde(default)]
    pub asked_level_ms: Option<f64>,
    /// When the agent last suggested a change of level.
    #[serde(default)]
    pub last_suggestion_ms: Option<f64>,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub updated_ms: f64,
    /// Alpha spent today under the allowance: (UTC day, ualpha).
    #[serde(default)]
    pub spent_day: String,
    #[serde(default)]
    pub spent_ualpha: u64,
}

fn default_allowance_grams() -> u64 {
    50
}
fn default_questions_per_hour() -> u32 {
    3
}

impl Default for Authority {
    fn default() -> Self {
        Self {
            level: None,
            overrides: BTreeMap::new(),
            daily_alpha_grams: default_allowance_grams(),
            questions_per_hour: default_questions_per_hour(),
            retired: BTreeMap::new(),
            asked_level_ms: None,
            last_suggestion_ms: None,
            author: String::new(),
            updated_ms: 0.0,
            spent_day: String::new(),
            spent_ualpha: 0,
        }
    }
}

/// The level a player who never answered runs at.
pub const DEFAULT_LEVEL: Level = Level::Autonomous;

impl Authority {
    pub fn overall(&self) -> Level {
        self.level.unwrap_or(DEFAULT_LEVEL)
    }

    pub fn level_for(&self, area: Area) -> Level {
        self.overrides.get(&area).copied().unwrap_or_else(|| self.overall())
    }

    /// Alpha already spent today, as of `day`.
    pub fn spent_on(&self, day: &str) -> u64 {
        if self.spent_day == day {
            self.spent_ualpha
        } else {
            0
        }
    }

    /// Would `to` give the agent more than `self` does anywhere? Any raise
    /// needs the player.
    pub fn raises(&self, to: &Authority) -> bool {
        Area::ALL.iter().any(|a| to.level_for(*a) > self.level_for(*a))
            || to.daily_alpha_grams > self.daily_alpha_grams
            || to.questions_per_hour > self.questions_per_hour
            || to.retired.keys().any(|k| !self.retired.contains_key(k))
    }

    /// One line for the dashboard and the policy tool.
    pub fn summary(&self, now_ms: f64, questions_left: u32) -> String {
        let mut s = format!("Authority: {}", self.overall().label());
        if self.level.is_none() {
            s.push_str(" (default, never set)");
        }
        let overrides: Vec<String> = self
            .overrides
            .iter()
            .filter(|(_, l)| **l != self.overall())
            .map(|(a, l)| format!("{} {}", a.id(), l.label()))
            .collect();
        if !overrides.is_empty() {
            s.push_str(&format!(" · {}", overrides.join(" · ")));
        }
        let spent = self.spent_on(&utc_day(now_ms)) as f64 / UALPHA_PER_GRAM as f64;
        s.push_str(&format!(
            " · {questions_left}/{} questions left this hour · {spent:.1}/{} g Alpha spent today",
            self.questions_per_hour, self.daily_alpha_grams
        ));
        if !self.retired.is_empty() {
            s.push_str(&format!(" · stopped asking about: {}", self.retired.keys().cloned().collect::<Vec<_>>().join(", ")));
        }
        s
    }
}

// ───────────────────────────── what a call does ─────────────────────────────

/// What a tool call would do, as far as authority is concerned.
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// Running the economy: mining, refining, building, moving, the economy loops.
    Upkeep,
    /// Alpha leaving the player; `None` when the amount isn't known up front.
    Spend { ualpha: Option<u64> },
    /// Firing at a struct.
    Attack { target: String },
    /// Raiding a planet, or sending a raider at a player.
    Raid { target: String },
    /// Switching combat automation or rules of engagement.
    CombatConfig,
    /// Creating or reshaping virtual players.
    Fleet,
    /// Guild founding, treasury, membership, providers, substations, rank.
    Guild,
    /// Raising a loop's hourly transaction cap.
    RaiseCap { loop_name: String },
    /// Posting in chat as the player: messages, replies, reactions, edits.
    Message,
    /// Moderating a room: kick, ban, invite, topic, name, power levels,
    /// deleting someone else's message.
    Moderate,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Act {
    pub area: Area,
    pub kind: Kind,
    /// What the agent is about to do, in the player's words.
    pub summary: String,
}

impl Act {
    fn new(area: Area, kind: Kind, summary: impl Into<String>) -> Self {
        Self { area, kind, summary: summary.into() }
    }

    /// The player or planet the call fights, if it fights.
    pub fn combat_target(&self) -> Option<&str> {
        match &self.kind {
            Kind::Attack { target } | Kind::Raid { target } => Some(target.as_str()),
            _ => None,
        }
    }
}

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

fn has_values(args: &Value) -> bool {
    match args {
        Value::Object(m) => !m.is_empty(),
        Value::Null => false,
        _ => true,
    }
}

/// `"1000000"`, `"1000000ualpha"` → ualpha; any other denom → `None`.
fn ualpha_amount(raw: &str) -> Option<u64> {
    let t = raw.trim();
    let digits: String = t.chars().take_while(|c| c.is_ascii_digit()).collect();
    let denom = &t[digits.len()..];
    if digits.is_empty() || !(denom.is_empty() || denom == "ualpha") {
        return None;
    }
    digits.parse().ok()
}

/// One of our own players (the primary or a virtual player). Tests see none.
fn is_team(id: &str) -> bool {
    #[cfg(test)]
    {
        id == "1-team"
    }
    #[cfg(not(test))]
    {
        !id.is_empty() && crate::mcp::virtual_players::is_team_player(id)
    }
}

/// Map one game action verb (structs_action, or structs_players act).
fn classify_action(action: &str, args: &Value, actor: &str) -> Option<Act> {
    let who = if actor.is_empty() { String::new() } else { format!(" as {actor}") };
    match action {
        "explore" | "mine" | "refine" | "build" | "complete_build" | "activate" | "deactivate" | "defend"
        | "move_fleet" | "fleet_move" | "deploy" | "resync" | "build_cancel" | "defense_clear"
        | "stealth_activate" | "stealth_deactivate" | "storage_stash" | "storage_recall" | "generator_infuse"
        | "planet_update_name" | "player_resume" | "player_update_name" => Some(Act::new(
            Area::Economy,
            Kind::Upkeep,
            format!("{action}{who}"),
        )),
        "attack" => {
            let target = s(args, "target_id").to_string();
            Some(Act::new(Area::Combat, Kind::Attack { target: target.clone() }, format!("Attack {target}{who}")))
        }
        "raid" => {
            let target = {
                let t = s(args, "target_id");
                if t.is_empty() { s(args, "planet_id") } else { t }
            }
            .to_string();
            Some(Act::new(Area::Combat, Kind::Raid { target: target.clone() }, format!("Raid planet {target}{who}")))
        }
        "transfer" | "player_send" => {
            let amount = s(args, "amount");
            let to = s(args, "to");
            // Moving Alpha inside the team (the flywheel's funnel to the
            // primary) isn't spending it.
            if is_team(to) {
                return Some(Act::new(Area::Economy, Kind::Upkeep, format!("Move Alpha to team player {to}{who}")));
            }
            let amount_with_denom = match args.get("denom").and_then(|v| v.as_str()) {
                Some(d) if !amount.chars().any(|c| c.is_ascii_alphabetic()) => format!("{amount}{d}"),
                _ => amount.to_string(),
            };
            match ualpha_amount(&amount_with_denom) {
                Some(u) => Some(Act::new(
                    Area::Economy,
                    Kind::Spend { ualpha: Some(u) },
                    format!("Send {} g Alpha to {}{who}", u as f64 / UALPHA_PER_GRAM as f64, s(args, "to")),
                )),
                None => Some(Act::new(Area::Guild, Kind::Guild, format!("Send {amount} to {}{who}", s(args, "to")))),
            }
        }
        "guild" => {
            let op = args.get("op").and_then(|v| v.as_str()).unwrap_or("overview");
            let confirmed = args.get("confirm").and_then(|v| v.as_bool()).unwrap_or(false);
            if matches!(op, "overview" | "members" | "inbox" | "status" | "door") || !confirmed {
                None
            } else {
                Some(Act::new(Area::Guild, Kind::Guild, format!("Guild {op}{who}")))
            }
        }
        "rank_quote" => None,
        "rank_purchase" | "found_guild" | "provider" | "substation" | "treasury" | "founder"
        | "update_primary_reactor" => Some(Act::new(Area::Guild, Kind::Guild, format!("{action}{who}"))),
        // A raw message could be anything: the player's fleet decision.
        "tx" => Some(Act::new(Area::Fleet, Kind::Fleet, format!("Sign a raw {} message{who}", s(args, "type_url")))),
        _ => None,
    }
}

const COMBAT_POLICIES: &[&str] = &[
    "auto_counterattack",
    "auto_retreat_if_cmd_below",
    "rules_of_engagement",
    "primary_home_guard",
    "combat_alert",
];

/// What this call would do, or `None` for a read (never gated).
pub fn classify(tool: &str, args: &Value) -> Option<Act> {
    match tool {
        "structs_action" => classify_action(s(args, "action"), args.get("args").unwrap_or(&Value::Null), ""),
        "structs_hash" => match s(args, "command") {
            "start" | "stop" => Some(Act::new(Area::Economy, Kind::Upkeep, format!("hash {}", s(args, "command")))),
            "config" => {
                let writes = ["enabled", "engine", "difficulty_start", "max_concurrent"]
                    .iter()
                    .any(|k| args.get(*k).is_some_and(|v| !v.is_null()));
                writes.then(|| Act::new(Area::Economy, Kind::Upkeep, "Change the hashing engine"))
            }
            _ => None,
        },
        "structs_players" => {
            let cmd = s(args, "command");
            let a = args.get("args").unwrap_or(&Value::Null);
            match cmd {
                "create" => Some(Act::new(Area::Fleet, Kind::Fleet, format!("Create virtual player {}", s(args, "name")))),
                "act" => classify_action(s(args, "action"), a, s(args, "player")),
                "raid" => {
                    let target = s(a, "target").to_string();
                    Some(Act::new(Area::Combat, Kind::Raid { target: target.clone() }, format!("Send a raider at {target}")))
                }
                "role" => Some(Act::new(Area::Fleet, Kind::Fleet, format!("Set {}'s role", s(args, "player")))),
                "profile" => match s(a, "action") {
                    "" | "list" | "show" => None,
                    other => Some(Act::new(Area::Fleet, Kind::Fleet, format!("Profile {other}"))),
                },
                "variance" => has_values(a).then(|| Act::new(Area::Fleet, Kind::Fleet, "Change how the bots vary")),
                "harvest" | "autobuild" | "infuse" | "sweep" | "replicate" => has_values(a)
                    .then(|| Act::new(Area::Economy, Kind::Upkeep, format!("Change the {cmd} loop"))),
                "autoresponse" | "autoraid" | "autodefend" => has_values(a)
                    .then(|| Act::new(Area::Combat, Kind::CombatConfig, format!("Change the {cmd} loop"))),
                _ => None,
            }
        }
        "structs_sequence" => {
            let steps = args.get("steps").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let actor = s(args, "as");
            // The most consequential step speaks for the sequence.
            let acts: Vec<Act> = steps
                .iter()
                .filter_map(|st| classify_action(s(st, "action"), st.get("args").unwrap_or(&Value::Null), actor))
                .collect();
            let pick = acts
                .iter()
                .find(|a| matches!(a.kind, Kind::Raid { .. }))
                .or_else(|| acts.iter().find(|a| matches!(a.kind, Kind::Attack { .. })))
                .or_else(|| acts.iter().find(|a| a.area == Area::Guild))
                .or_else(|| acts.iter().find(|a| matches!(a.kind, Kind::Spend { .. })))
                .or_else(|| acts.first())
                .cloned();
            pick.map(|mut a| {
                a.summary = format!("Run a {}-step sequence ({})", steps.len(), a.summary);
                a
            })
        }
        "structs_comms" => {
            let cmd = s(args, "command");
            let where_ = match (s(args, "room"), s(args, "player")) {
                ("", "") => String::new(),
                ("", p) => format!(" to {p}"),
                (r, _) => format!(" in {r}"),
            };
            match cmd {
                "send" | "reply" => {
                    let body: String = s(args, "body").chars().take(80).collect();
                    Some(Act::new(Area::Comms, Kind::Message, format!("Post{where_}: \"{body}\"")))
                }
                "react" | "edit" | "pin" | "join" | "leave" => {
                    Some(Act::new(Area::Comms, Kind::Message, format!("Comms {cmd}{where_}")))
                }
                // Deleting may be someone else's message: a moderator's act.
                "delete" | "kick" | "ban" | "unban" | "invite" | "topic" | "name" | "power" => {
                    let who = s(args, "player");
                    let who = if who.is_empty() { String::new() } else { format!(" {who}") };
                    Some(Act::new(Area::Comms, Kind::Moderate, format!("Moderate: {cmd}{who}{where_}")))
                }
                // status, rooms, browse, people, read, search, members, mark_read
                _ => None,
            }
        }
        "structs_strike" => {
            if args.get("dry_run").and_then(|v| v.as_bool()).unwrap_or(false) {
                None
            } else {
                let target = s(args, "target").to_string();
                Some(Act::new(Area::Combat, Kind::Attack { target: target.clone() }, format!("Team strike on {target}")))
            }
        }
        "structs_doctrine" => match s(args, "command") {
            "set" | "tick" => Some(Act::new(Area::Combat, Kind::CombatConfig, "Change the combat doctrine")),
            _ => None,
        },
        "structs_policy" => match s(args, "command") {
            "set" | "remove" => {
                let name = s(args, "policy");
                if COMBAT_POLICIES.contains(&name) {
                    Some(Act::new(Area::Combat, Kind::CombatConfig, format!("Change policy {name}")))
                } else {
                    Some(Act::new(Area::Economy, Kind::Upkeep, format!("Change policy {name}")))
                }
            }
            "orders" => {
                let cfg = args.get("config").unwrap_or(&Value::Null);
                match s(cfg, "action") {
                    "apply" => Some(match raised_cap(cfg.get("document").unwrap_or(&Value::Null)) {
                        Some(loop_name) => Act::new(
                            Area::Economy,
                            Kind::RaiseCap { loop_name: loop_name.clone() },
                            format!("Raise the {loop_name} loop's hourly cap"),
                        ),
                        None => Act::new(Area::Economy, Kind::Upkeep, "Apply new standing orders"),
                    }),
                    "resume" => Some(Act::new(Area::Economy, Kind::Upkeep, "Resume the standing orders")),
                    // halt only lowers: always the agent's.
                    _ => None,
                }
            }
            _ => None,
        },
        _ => None,
    }
}

/// The first loop whose hourly cap `document` raises (or lifts) over what is
/// live now.
fn raised_cap(document: &Value) -> Option<String> {
    let proposed = document.get("mandates")?.as_object()?;
    let live = crate::mcp::orders::current().mandates;
    for (name, m) in proposed {
        let new_cap = m.get("max_tx_per_hour").and_then(|v| v.as_u64());
        let old_cap = live.get(name).and_then(|m| m.max_tx_per_hour);
        let raises = match (old_cap, new_cap) {
            (Some(_), None) => true,
            (Some(o), Some(n)) => n > o as u64,
            _ => false,
        };
        if raises {
            return Some(name.clone());
        }
    }
    None
}

// ───────────────────────────── the decision ─────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    /// The agent's call: go ahead.
    Decide,
    /// Put it to the player first. `key` names the question for retiring it.
    Ask { key: String, question: String },
    /// Nobody decides this: refused.
    Forbid(String),
}

/// Who a combat call is aimed at, as far as authority cares.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TargetFacts {
    /// `Some(false)` = a bot (a replicant); `Some(true)` = a person;
    /// `None` = couldn't tell, which counts as a person.
    pub human: Option<bool>,
    /// On the combat lists' protected list.
    pub protected: bool,
    /// The owning player, when known.
    pub owner: Option<String>,
}

/// Pure: what `auth` says about `act`, on `day` (UTC, for the allowance).
pub fn decide(auth: &Authority, act: &Act, target: &TargetFacts, day: &str) -> Verdict {
    if target.protected {
        return Verdict::Forbid(format!(
            "{} is on the protected list. Nobody decides that: it is refused.",
            target.owner.as_deref().unwrap_or("That target")
        ));
    }
    let level = auth.level_for(act.area);
    if level == Level::Autonomous {
        return Verdict::Decide;
    }
    let ask = |key: String| {
        if auth.retired.contains_key(&key) {
            Verdict::Decide
        } else {
            Verdict::Ask { key, question: question_text(act, target) }
        }
    };
    if level == Level::Advisor {
        return ask(format!("advisor.{}", act.area.id()));
    }
    let commander = level == Level::Commander;
    let people = |base: &str| -> Verdict {
        if !commander {
            return ask(format!("combat.{base}"));
        }
        if target.human == Some(false) {
            Verdict::Decide
        } else {
            ask(format!("combat.{base}.human"))
        }
    };
    match &act.kind {
        Kind::Upkeep => Verdict::Decide,
        Kind::Spend { ualpha } => {
            let allowance = auth.daily_alpha_grams.saturating_mul(UALPHA_PER_GRAM);
            match ualpha {
                Some(u) if auth.spent_on(day).saturating_add(*u) <= allowance => Verdict::Decide,
                _ => ask("economy.over_allowance".into()),
            }
        }
        Kind::Attack { .. } => people("attack"),
        Kind::Raid { .. } => people("raid"),
        Kind::CombatConfig => {
            if commander {
                Verdict::Decide
            } else {
                ask("combat.config".into())
            }
        }
        Kind::Fleet => {
            if commander {
                Verdict::Decide
            } else {
                ask("fleet".into())
            }
        }
        Kind::Guild => ask("guild".into()),
        // Copilot asks before speaking for the player; Commander speaks.
        Kind::Message => {
            if commander {
                Verdict::Decide
            } else {
                ask("comms.message".into())
            }
        }
        Kind::Moderate => ask("comms.moderate".into()),
        Kind::RaiseCap { loop_name } => ask(format!("orders.raise_cap.{loop_name}")),
    }
}

fn question_text(act: &Act, target: &TargetFacts) -> String {
    let who = match (&target.owner, target.human) {
        (Some(o), Some(false)) => format!(" ({o}, a bot)"),
        (Some(o), _) if act.combat_target().is_some() => format!(" ({o})"),
        _ => String::new(),
    };
    format!("{}{who}. Go ahead? No answer means it isn't done.", act.summary)
}

// ───────────────────────────── the store ────────────────────────────────────

static STORE: LazyLock<RwLock<Authority>> = LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config(FILE)));
/// When each question this hour was asked.
static ASKED: LazyLock<Mutex<VecDeque<f64>>> = LazyLock::new(|| Mutex::new(VecDeque::new()));

pub fn get() -> Authority {
    STORE.read().map(|a| a.clone()).unwrap_or_default()
}

fn put(a: Authority) {
    crate::mcp::config_store::save_config(FILE, &a);
    if let Ok(mut w) = STORE.write() {
        *w = a;
    }
}

pub fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

pub fn utc_day(ms: f64) -> String {
    chrono::DateTime::from_timestamp_millis(ms as i64)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_default()
}

/// Questions still allowed in the rolling hour ending `now`.
pub fn questions_left(now: f64) -> u32 {
    let per_hour = get().questions_per_hour;
    let mut q = ASKED.lock().unwrap_or_else(|e| e.into_inner());
    while q.front().is_some_and(|t| now - *t >= HOUR_MS) {
        q.pop_front();
    }
    per_hour.saturating_sub(q.len() as u32)
}

/// Spend one question from the hour's budget; false when none is left.
/// Advisor questions are free: the player chose to be asked.
pub fn take_question(now: f64, key: &str) -> bool {
    if key.starts_with("advisor.") {
        return true;
    }
    if questions_left(now) == 0 {
        return false;
    }
    ASKED.lock().unwrap_or_else(|e| e.into_inner()).push_back(now);
    true
}

/// Count an allowed Alpha spend against today's allowance.
pub fn record_spend(ualpha: u64, now: f64) {
    let mut a = get();
    let day = utc_day(now);
    if a.spent_day != day {
        a.spent_day = day;
        a.spent_ualpha = 0;
    }
    a.spent_ualpha = a.spent_ualpha.saturating_add(ualpha);
    put(a);
}

/// The player said "stop asking me about this".
pub fn retire(key: &str, by: &str) {
    let mut a = get();
    a.retired.insert(key.to_string(), Retired { since_ms: now_ms(), by: by.to_string() });
    a.author = by.to_string();
    a.updated_ms = now_ms();
    put(a);
}

/// Who is changing the setting.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    /// The player: their answer to a question, or a trusted window.
    Player,
    /// The agent through a tool call: may only lower.
    Agent,
}

/// Replace the setting. The agent may only lower it.
pub fn set(to: Authority, source: Source, author: &str) -> Result<Authority, String> {
    let from = get();
    if source == Source::Agent && from.raises(&to) {
        return Err(
            "Only the player can raise the agent's authority. Lowering is always allowed; \
             to raise it, use structs_policy {command:\"authority\", config:{action:\"suggest\", ...}} \
             (the player is asked) or the player changes it in Team Ops."
                .into(),
        );
    }
    let mut to = to;
    // Bookkeeping fields are the store's, never the caller's.
    to.spent_day = from.spent_day.clone();
    to.spent_ualpha = from.spent_ualpha;
    to.asked_level_ms = to.asked_level_ms.or(from.asked_level_ms);
    to.last_suggestion_ms = from.last_suggestion_ms;
    to.author = author.to_string();
    to.updated_ms = now_ms();
    put(to.clone());
    Ok(to)
}

/// Record that the level question was put.
pub fn note_level_asked(now: f64) {
    let mut a = get();
    a.asked_level_ms = Some(now);
    put(a);
}

/// Should the level question be put now? Only while it was never answered,
/// and at most once a day.
pub fn level_question_due(now: f64) -> bool {
    let a = get();
    a.level.is_none() && a.asked_level_ms.is_none_or(|t| now - t >= DAY_MS)
}

/// May the agent suggest a change of level now? Once a day.
pub fn suggestion_allowed(now: f64) -> bool {
    get().last_suggestion_ms.is_none_or(|t| now - t >= DAY_MS)
}

pub fn note_suggestion(now: f64) {
    let mut a = get();
    a.last_suggestion_ms = Some(now);
    put(a);
}

/// Apply the level question's answer. `answer` is the form's content.
pub fn apply_level_answer(answer: &Value) -> Result<Authority, String> {
    let level = answer
        .get("level")
        .and_then(|v| v.as_str())
        .and_then(Level::parse)
        .ok_or("no level chosen")?;
    let mut to = get();
    to.level = Some(level);
    to.overrides.clear();
    for area in Area::ALL {
        if let Some(l) = answer.get(area.id()).and_then(|v| v.as_str()).and_then(Level::parse) {
            if l != level {
                to.overrides.insert(area, l);
            }
        }
    }
    set(to, Source::Player, "player")
}

// ───────────────────────────── the forms ────────────────────────────────────

pub const ANSWER_YES: &str = "yes";
pub const ANSWER_NO: &str = "no";
pub const ANSWER_ALWAYS: &str = "always";

/// The yes / no / stop-asking form for one decision.
pub fn decision_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "answer": {
                "type": "string",
                "title": "Your call",
                "oneOf": [
                    {"const": ANSWER_YES, "title": "Yes"},
                    {"const": ANSWER_NO, "title": "No"},
                    {"const": ANSWER_ALWAYS, "title": "Yes, and stop asking me about this"}
                ]
            }
        },
        "required": ["answer"]
    })
}

/// The "how much should I run?" form.
pub fn level_schema() -> Value {
    let levels: Vec<Value> = Level::ALL.iter().map(|l| json!({"const": l.id(), "title": l.title()})).collect();
    let mut per_area: Vec<Value> = vec![json!({"const": "same", "title": "Same as above"})];
    per_area.extend(Level::ALL.iter().map(|l| json!({"const": l.id(), "title": l.label()})));
    let mut props = serde_json::Map::new();
    props.insert(
        "level".into(),
        json!({"type": "string", "title": "How much should I run?", "oneOf": levels, "default": DEFAULT_LEVEL.id()}),
    );
    for area in Area::ALL {
        let title = match area {
            Area::Economy => "Economy (mining, refining, building, Alpha)",
            Area::Combat => "Combat (raids, attacks, defence loops)",
            Area::Fleet => "Fleet (virtual players and their profiles)",
            Area::Guild => "Guild (founding, treasury, membership)",
            Area::Comms => "Comms (chat messages, reactions, channel moderation)",
        };
        props.insert(
            area.id().into(),
            json!({"type": "string", "title": title, "oneOf": per_area.clone(), "default": "same"}),
        );
    }
    json!({"type": "object", "properties": props, "required": ["level"]})
}

/// The question a suggestion puts to the player.
pub fn suggestion_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "answer": {
                "type": "string",
                "title": "Change it?",
                "oneOf": [
                    {"const": ANSWER_YES, "title": "Yes"},
                    {"const": ANSWER_NO, "title": "No"}
                ]
            }
        },
        "required": ["answer"]
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn auth(level: Level) -> Authority {
        Authority { level: Some(level), ..Default::default() }
    }
    fn bot() -> TargetFacts {
        TargetFacts { human: Some(false), protected: false, owner: Some("1-900".into()) }
    }
    fn person() -> TargetFacts {
        TargetFacts { human: Some(true), protected: false, owner: Some("1-61".into()) }
    }
    fn raid() -> Act {
        classify("structs_players", &json!({"command": "raid", "args": {"target": "1-900"}})).unwrap()
    }
    const DAY: &str = "2026-11-30";

    #[test]
    fn reads_are_never_gated() {
        for (tool, args) in [
            ("structs_dashboard", json!({})),
            ("structs_intel", json!({"query": "market"})),
            ("structs_hash", json!({"command": "list"})),
            ("structs_hash", json!({"command": "config"})),
            ("structs_players", json!({"command": "roster"})),
            ("structs_players", json!({"command": "autoraid"})),
            ("structs_players", json!({"command": "profile", "args": {"action": "show"}})),
            ("structs_strike", json!({"target": "4-1", "dry_run": true})),
            ("structs_action", json!({"action": "guild", "args": {"op": "kick", "confirm": false}})),
            ("structs_policy", json!({"command": "orders", "config": {"action": "halt"}})),
        ] {
            assert_eq!(classify(tool, &args), None, "{tool} {args}");
        }
    }

    #[test]
    fn an_unset_level_never_holds_the_agent_back() {
        // Players who never chose a level keep playing the way they already
        // do: everything the safety gates allow, no questions.
        let a = Authority::default();
        assert_eq!(a.overall(), Level::Autonomous);
        let hunt = classify("structs_players", &json!({"command": "autoraid", "args": {"hunt_guilds": ["0-8"]}})).unwrap();
        assert_eq!(decide(&a, &hunt, &TargetFacts::default(), DAY), Verdict::Decide);
        assert_eq!(decide(&a, &raid(), &person(), DAY), Verdict::Decide);
        // …but the safety gates still hold.
        let p = TargetFacts { protected: true, ..Default::default() };
        assert!(matches!(decide(&a, &raid(), &p, DAY), Verdict::Forbid(_)));
    }

    #[test]
    fn copilot_runs_the_economy_and_asks_before_fighting() {
        let a = auth(Level::Copilot);
        for args in [
            json!({"action": "build", "args": {"struct_type": "Ore Extractor"}}),
            json!({"action": "refine", "args": {"struct_id": "5-2"}}),
            json!({"action": "explore"}),
        ] {
            let act = classify("structs_action", &args).unwrap();
            assert_eq!(decide(&a, &act, &TargetFacts::default(), DAY), Verdict::Decide, "{args}");
        }
        let attack = classify("structs_action", &json!({"action": "attack", "args": {"attacker_id": "5-1", "target_id": "5-9"}})).unwrap();
        assert!(matches!(decide(&a, &attack, &bot(), DAY), Verdict::Ask { ref key, .. } if key == "combat.attack"));
        let create = classify("structs_players", &json!({"command": "create", "name": "x"})).unwrap();
        assert!(matches!(decide(&a, &create, &TargetFacts::default(), DAY), Verdict::Ask { ref key, .. } if key == "fleet"));
    }

    #[test]
    fn commander_fights_bots_alone_and_asks_about_people() {
        let a = auth(Level::Commander);
        assert_eq!(decide(&a, &raid(), &bot(), DAY), Verdict::Decide);
        assert!(matches!(decide(&a, &raid(), &person(), DAY), Verdict::Ask { ref key, .. } if key == "combat.raid.human"));
        // A target we couldn't read counts as a person.
        assert!(matches!(decide(&a, &raid(), &TargetFacts::default(), DAY), Verdict::Ask { .. }));
        let guild = classify("structs_action", &json!({"action": "treasury", "args": {}})).unwrap();
        assert!(matches!(decide(&a, &guild, &TargetFacts::default(), DAY), Verdict::Ask { ref key, .. } if key == "guild"));
    }

    #[test]
    fn autonomous_never_asks_and_advisor_always_does() {
        assert_eq!(decide(&auth(Level::Autonomous), &raid(), &person(), DAY), Verdict::Decide);
        let mine = classify("structs_action", &json!({"action": "mine"})).unwrap();
        assert!(matches!(
            decide(&auth(Level::Advisor), &mine, &TargetFacts::default(), DAY),
            Verdict::Ask { ref key, .. } if key == "advisor.economy"
        ));
    }

    #[test]
    fn per_area_overrides_win_over_the_overall_level() {
        let mut a = auth(Level::Copilot);
        a.overrides.insert(Area::Combat, Level::Autonomous);
        assert_eq!(decide(&a, &raid(), &person(), DAY), Verdict::Decide);
        a.overrides.insert(Area::Economy, Level::Advisor);
        let mine = classify("structs_action", &json!({"action": "mine"})).unwrap();
        assert!(matches!(decide(&a, &mine, &TargetFacts::default(), DAY), Verdict::Ask { .. }));
    }

    #[test]
    fn protected_targets_are_refused_at_every_level() {
        let p = TargetFacts { protected: true, owner: Some("1-248".into()), ..Default::default() };
        for l in Level::ALL {
            assert!(matches!(decide(&auth(l), &raid(), &p, DAY), Verdict::Forbid(_)), "{l:?}");
        }
    }

    #[test]
    fn a_retired_question_is_never_asked_again() {
        let mut a = auth(Level::Commander);
        a.retired.insert("combat.raid.human".into(), Retired { since_ms: 0.0, by: "player".into() });
        assert_eq!(decide(&a, &raid(), &person(), DAY), Verdict::Decide);
        // Retiring raids doesn't retire attacks.
        let attack = classify("structs_strike", &json!({"target": "4-1"})).unwrap();
        assert!(matches!(decide(&a, &attack, &person(), DAY), Verdict::Ask { .. }));
    }

    #[test]
    fn spends_inside_the_daily_allowance_are_the_agents() {
        let mut a = auth(Level::Copilot);
        let send = |grams: u64| {
            classify(
                "structs_action",
                &json!({"action": "transfer", "args": {"to": "1-5", "amount": format!("{}ualpha", grams * UALPHA_PER_GRAM)}}),
            )
            .unwrap()
        };
        assert_eq!(decide(&a, &send(40), &TargetFacts::default(), DAY), Verdict::Decide);
        a.spent_day = DAY.into();
        a.spent_ualpha = 30 * UALPHA_PER_GRAM;
        assert!(matches!(
            decide(&a, &send(40), &TargetFacts::default(), DAY),
            Verdict::Ask { ref key, .. } if key == "economy.over_allowance"
        ));
        // Yesterday's spending doesn't count today.
        assert_eq!(decide(&a, &send(40), &TargetFacts::default(), "2026-12-01"), Verdict::Decide);
        // Another token isn't Alpha: it is a guild matter.
        let token = classify("structs_action", &json!({"action": "transfer", "args": {"to": "1-5", "amount": "5uguild.0-5"}})).unwrap();
        assert_eq!(token.area, Area::Guild);
    }

    #[test]
    fn a_sequence_is_judged_by_its_most_consequential_step() {
        let seq = classify(
            "structs_sequence",
            &json!({"steps": [{"action": "activate", "args": {}}, {"action": "attack", "args": {"target_id": "5-9"}}]}),
        )
        .unwrap();
        assert!(matches!(seq.kind, Kind::Attack { .. }));
        assert!(seq.summary.starts_with("Run a 2-step sequence"));
    }

    #[test]
    fn the_agent_can_lower_but_never_raise() {
        let from = auth(Level::Commander);
        assert!(!from.raises(&auth(Level::Copilot)));
        assert!(from.raises(&auth(Level::Autonomous)));
        let mut wider = from.clone();
        wider.daily_alpha_grams += 1;
        assert!(from.raises(&wider));
        let mut retired = from.clone();
        retired.retired.insert("guild".into(), Retired { since_ms: 0.0, by: "agent".into() });
        assert!(from.raises(&retired), "retiring a question widens authority");
        let mut override_up = from.clone();
        override_up.overrides.insert(Area::Guild, Level::Autonomous);
        assert!(from.raises(&override_up));
    }

    #[test]
    fn the_level_answer_keeps_only_real_overrides() {
        // Pure part of apply_level_answer: parsing.
        assert_eq!(Level::parse("Commander"), Some(Level::Commander));
        assert_eq!(Level::parse("same"), None);
        assert_eq!(Area::parse("COMBAT"), Some(Area::Combat));
    }

    #[test]
    fn the_forms_are_flat_and_name_every_choice() {
        let d = decision_schema();
        assert_eq!(d["properties"]["answer"]["oneOf"].as_array().unwrap().len(), 3);
        let l = level_schema();
        assert_eq!(l["properties"]["level"]["oneOf"].as_array().unwrap().len(), 4);
        for area in Area::ALL {
            assert_eq!(l["properties"][area.id()]["oneOf"].as_array().unwrap().len(), 5);
        }
        assert_eq!(Area::ALL.len(), 5);
        // The forms must parse as the SDK's elicitation schema.
        for schema in [d, l, suggestion_schema()] {
            serde_json::from_value::<rmcp::model::ElicitationSchema>(schema).expect("valid elicitation schema");
        }
    }

    #[test]
    fn combat_policies_are_combat_and_the_rest_are_upkeep() {
        let roe = classify("structs_policy", &json!({"command": "set", "policy": "rules_of_engagement", "enabled": true})).unwrap();
        assert_eq!(roe.kind, Kind::CombatConfig);
        let alert = classify("structs_policy", &json!({"command": "set", "policy": "power_alert"})).unwrap();
        assert_eq!(alert.kind, Kind::Upkeep);
    }

    #[test]
    fn comms_reads_are_free_speaking_and_moderating_are_not() {
        for cmd in ["status", "rooms", "read", "search", "members", "browse", "people", "mark_read"] {
            assert_eq!(classify("structs_comms", &json!({"command": cmd, "room": "!r"})), None, "{cmd}");
        }
        let send = classify("structs_comms", &json!({"command": "send", "player": "1-61", "body": "gg"})).unwrap();
        assert_eq!((send.area, &send.kind), (Area::Comms, &Kind::Message));
        assert!(send.summary.contains("to 1-61"));
        assert!(matches!(decide(&auth(Level::Copilot), &send, &TargetFacts::default(), DAY), Verdict::Ask { ref key, .. } if key == "comms.message"));
        assert_eq!(decide(&auth(Level::Commander), &send, &TargetFacts::default(), DAY), Verdict::Decide);
        let ban = classify("structs_comms", &json!({"command": "ban", "room": "!r", "player": "1-9"})).unwrap();
        assert_eq!(ban.kind, Kind::Moderate);
        assert!(matches!(decide(&auth(Level::Commander), &ban, &TargetFacts::default(), DAY), Verdict::Ask { ref key, .. } if key == "comms.moderate"));
        assert_eq!(decide(&auth(Level::Autonomous), &ban, &TargetFacts::default(), DAY), Verdict::Decide);
    }

    #[test]
    fn raw_ids_are_never_substring_matched() {
        // ualpha parsing is exact about the denom.
        assert_eq!(ualpha_amount("1000000"), Some(1_000_000));
        assert_eq!(ualpha_amount("1000000ualpha"), Some(1_000_000));
        assert_eq!(ualpha_amount("1000000ualphax"), None);
        assert_eq!(ualpha_amount("5uguild.0-5"), None);
    }
}
