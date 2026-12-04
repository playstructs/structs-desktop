//! Orders: every loop of the app as one list with one stop control.
//!
//! DESIGN §1 rule 7 / §2: "Standing Orders are the loops". Each automation
//! (harvest, build, defend, response, raid, patrol, infuse, sweep, keep me
//! powered, replicate, cluster work, cluster sign, delegation, damage control,
//! rebuild losses) is an Order with one row: switch · name · scope · state ·
//! budget per hour · last act · who set it. Config keys and loop ids keep
//! their names; only the player-facing words are new.
//!
//! This module adds no loop. It READS the loops' own settings (each module's
//! `get()`), the telemetry (blocked reasons, signed attempts), the feed (last
//! act) and the revision log (`order_revisions`, who set it), and it owns the
//! two things no loop had:
//!
//! * **Holds.** `Hold ▾` holds Orders: **Stand down** = the six that spend
//!   charge (Defend, Response, Raid, Patrol, Build, Rebuild losses), **Hold
//!   all** = every Order. A hold switches the Order off through its own
//!   setter (remembering whether it was on), DROPS its writes waiting in the
//!   signing gate (`tx_gate::drop_queued`, by context), and is a backstop at
//!   signing: any write whose context belongs to a held Order is refused in
//!   the act's voice. Holds persist across restarts until resumed.
//! * **The signer pause.** `Pause signer` stops every write this app signs,
//!   in both signers: the webview signer (`tx_queue::submit_tx`, the
//!   vplayer bridge's `sign`/`signup`) and `native_signer::sign`. Each
//!   refuses with the act's own words (`Guard 5-9021 not sent · signer
//!   paused`). It persists too.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::feed::{self, Actor, FeedLine, Inverse};

// ── The catalogue ────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Group {
    Combat,
    Economy,
    Armada,
    Cluster,
    Upkeep,
}

impl Group {
    pub fn as_str(self) -> &'static str {
        match self {
            Group::Combat => "Combat",
            Group::Economy => "Economy",
            Group::Armada => "Armada",
            Group::Cluster => "Cluster",
            Group::Upkeep => "Upkeep",
        }
    }
}

/// One Order: its id (stable, snake_case), its DESIGN §2 name, its group,
/// whether it spends charge (the Stand down set), the telemetry loop its
/// blocked reasons are filed under, the mandate key (context head) that caps
/// it, and the unit its budget counts.
#[derive(Clone, Copy, Debug)]
pub struct OrderDef {
    pub id: &'static str,
    pub name: &'static str,
    pub group: Group,
    pub spends_charge: bool,
    pub loop_name: Option<&'static str>,
    pub mandate_key: Option<&'static str>,
    pub unit: &'static str,
}

const fn o(
    id: &'static str,
    name: &'static str,
    group: Group,
    spends_charge: bool,
    loop_name: Option<&'static str>,
    mandate_key: Option<&'static str>,
    unit: &'static str,
) -> OrderDef {
    OrderDef { id, name, group, spends_charge, loop_name, mandate_key, unit }
}

/// Every Order, in list order (groups Combat · Economy · Armada · Cluster ·
/// Upkeep). 15: DESIGN §8c counts 14 (Upkeep 2); the app has a fifteenth
/// switch, Rebuild losses (policy `auto_rebuild_losses` + auto_build's
/// `cmd_rebuild` writes), which §1 rule 7 puts in Stand down, so it is drawn
/// here, in Upkeep.
pub const ORDERS: &[OrderDef] = &[
    o("defend", "Defend", Group::Combat, true, Some("auto_defend"), Some("auto_defend"), "guards/h"),
    o("response", "Response", Group::Combat, true, Some("auto_response"), Some("auto_response"), "shots/h"),
    o("raid", "Raid", Group::Combat, true, Some("auto_raid"), Some("auto_raid"), "raids/h"),
    o("patrol", "Patrol", Group::Combat, true, Some("auto_raid"), None, "raids/h"),
    o("harvest", "Harvest", Group::Economy, false, Some("auto_harvest"), Some("auto_harvest"), "acts/h"),
    o("build", "Build", Group::Economy, true, Some("auto_build"), Some("auto_build"), "acts/h"),
    o("infuse", "Infuse", Group::Economy, false, Some("auto_infuse"), Some("auto_infuse"), "acts/h"),
    o("sweep", "Sweep", Group::Economy, false, Some("auto_sweep"), Some("auto_sweep"), "sends/h"),
    o("keep_powered", "Keep me powered", Group::Economy, false, None, Some("keep_powered"), "rents/h"),
    o("replicate", "Replicate", Group::Armada, false, Some("auto_replicate"), Some("auto_replicate"), "births/h"),
    o("cluster_work", "Cluster work", Group::Cluster, false, None, Some("crew_work"), "proofs/h"),
    o("cluster_sign", "Cluster sign", Group::Cluster, false, None, Some("crew_submit"), "signs/h"),
    o("delegation", "Delegation", Group::Upkeep, false, Some("delegation"), Some("delegation"), "grants/h"),
    o("damage_control", "Damage control", Group::Upkeep, false, None, None, "fixes/h"),
    o("rebuild_losses", "Rebuild losses", Group::Upkeep, true, None, Some("cmd_rebuild"), "rebuilds/h"),
];

pub fn def(id: &str) -> Option<&'static OrderDef> {
    ORDERS.iter().find(|o| o.id == id)
}

pub fn by_name(name: &str) -> Option<&'static OrderDef> {
    ORDERS.iter().find(|o| o.name.eq_ignore_ascii_case(name.trim()) || o.id.eq_ignore_ascii_case(name.trim()))
}

/// The Stand down set: the Orders that spend charge. Exactly six.
pub fn stand_down_ids() -> Vec<&'static str> {
    ORDERS.iter().filter(|o| o.spends_charge).map(|o| o.id).collect()
}

/// The Order a transaction context belongs to (by `feed::order_of`, the
/// attribution table). A raid ABORT is the retreat that brings a fleet home:
/// no hold stops it.
pub fn order_of_context(context: &str) -> Option<&'static OrderDef> {
    let head = crate::mcp::mandate::loop_of(context).trim();
    if head == "auto_raid_abort" {
        return None;
    }
    feed::order_of(context).and_then(|n| by_name(&n))
}

// ── Holds and the signer pause (persisted) ───────────────────────────────────

const HOLDS_FILE: &str = "order_holds.json";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Hold {
    pub at_ms: f64,
    /// YOU or AGENT.
    pub by: String,
    /// `stand_down`, `all` or `ids`.
    pub scope: String,
    /// The switch before the hold; resume puts it back.
    pub was_on: bool,
    /// What switching off cleared (Patrol's hunted guilds).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stash: Option<Value>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct HoldFile {
    pub held: BTreeMap<String, Hold>,
    pub signer_paused: bool,
    pub signer_paused_at_ms: f64,
    pub signer_paused_by: String,
}

static HOLDS: LazyLock<Mutex<HoldFile>> = LazyLock::new(|| {
    Mutex::new(if cfg!(test) { HoldFile::default() } else { crate::mcp::config_store::load_config(HOLDS_FILE) })
});

fn holds() -> std::sync::MutexGuard<'static, HoldFile> {
    HOLDS.lock().unwrap_or_else(|e| e.into_inner())
}

fn save(h: &HoldFile) {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(HOLDS_FILE, h);
    }
}

pub fn is_held(id: &str) -> bool {
    holds().held.contains_key(id)
}

pub fn held_ids() -> Vec<String> {
    holds().held.keys().cloned().collect()
}

pub fn signer_paused() -> bool {
    holds().signer_paused
}

/// The marks a hold or pause refusal carries, so `tx_retry::was_skipped`
/// treats it as our own deferral (no back-off, nothing spent).
const PAUSED_WORDS: &str = "signer paused";
const HOLDING_SUFFIX: &str = " holding";

/// Is `err` a refusal from a hold or the pause (nothing was sent)?
pub fn is_hold_refusal(err: &str) -> bool {
    err.ends_with(&format!(" not sent · {PAUSED_WORDS}"))
        || err.ends_with(" not sent · dropped by a hold")
        || (err.contains(" not sent · Order ") && err.ends_with(HOLDING_SUFFIX))
}

/// The act's own refusal words: `Guard 5-9021 not sent · signer paused`.
pub fn refusal_words(action: &str, payload: &Value, why: &str) -> String {
    feed::tx_words(action, payload, "", None, Some(why), &|id| feed::Ref::new("struct", id, None)).words
}

/// `Some(words)` while the signer is paused: refuse this write.
pub fn paused_refusal(action: &str, payload: &Value) -> Option<String> {
    signer_paused().then(|| refusal_words(action, payload, PAUSED_WORDS))
}

/// Why a write under `context` belongs to a held Order (`Order Raid
/// holding`), if it does.
fn held_why(context: &str) -> Option<String> {
    let o = order_of_context(context)?;
    is_held(o.id).then(|| format!("Order {}{HOLDING_SUFFIX}", o.name))
}

/// `Some(words)` when `context` belongs to a held Order: refuse this write.
#[cfg_attr(not(test), allow(dead_code))]
pub fn held_refusal(context: &str, action: &str, payload: &Value) -> Option<String> {
    held_why(context).map(|why| refusal_words(action, payload, &why))
}

/// Why a write under `context` may not be signed now (the pause first: it
/// covers everything): `signer paused` or `Order ‹name› holding`.
pub fn refusal_why(context: &str) -> Option<String> {
    if signer_paused() {
        return Some(PAUSED_WORDS.into());
    }
    held_why(context)
}

/// Either refusal, in the act's voice.
pub fn write_refusal(context: &str, action: &str, payload: &Value) -> Option<String> {
    refusal_why(context).map(|why| refusal_words(action, payload, &why))
}

// ── Switches: each Order's on/off through its own module ─────────────────────

fn policy_on(name: &str) -> bool {
    crate::mcp::policy::POLICY_ENGINE.read().map(|e| e.is_enabled(name)).unwrap_or(false)
}

fn set_policy_on(name: &str, on: bool) {
    if let Ok(mut e) = crate::mcp::policy::POLICY_ENGINE.write() {
        e.set_policy(name, on, None);
    }
}

/// Is the Order switched on?
pub fn switch_on(id: &str) -> bool {
    use crate::mcp::*;
    match id {
        "harvest" => auto_harvest::get().enabled,
        "build" => auto_build::get().enabled,
        "defend" => auto_defend::get().enabled,
        "response" => auto_response::get().enabled,
        "raid" => auto_raid::get().enabled,
        "patrol" => !auto_raid::get().hunt_guilds.is_empty(),
        "infuse" => auto_infuse::get().enabled,
        "sweep" => auto_sweep::get().enabled,
        "keep_powered" => energy_card::config().enabled,
        "replicate" => auto_replicate::get().enabled,
        "cluster_work" => crew_work::get().enabled,
        "cluster_sign" => crew_submit::get().enabled,
        "delegation" => delegation::get().enabled,
        "damage_control" => policy_on("watchdog_remediate"),
        "rebuild_losses" => policy_on("auto_rebuild_losses"),
        _ => false,
    }
}

/// Switch the Order on or off. Patrol's switch is its hunted guilds: off
/// clears them and returns them (the stash); on restores `stash`.
fn set_switch(id: &str, on: bool, stash: Option<&Value>) -> Option<Value> {
    use crate::mcp::*;
    macro_rules! flip {
        ($get:expr, $set:expr) => {{
            let mut c = $get;
            if c.enabled != on {
                c.enabled = on;
                $set(c);
            }
            None
        }};
    }
    match id {
        "harvest" => flip!(auto_harvest::get(), auto_harvest::set),
        "build" => flip!(auto_build::get(), auto_build::set),
        "defend" => flip!(auto_defend::get(), auto_defend::set),
        "response" => flip!(auto_response::get(), auto_response::set),
        "raid" => flip!(auto_raid::get(), auto_raid::set),
        "infuse" => flip!(auto_infuse::get(), auto_infuse::set),
        "sweep" => flip!(auto_sweep::get(), auto_sweep::set),
        "keep_powered" => {
            let mut c = energy_card::config();
            if c.enabled != on {
                c.enabled = on;
                energy_card::set_keep(c);
            }
            None
        }
        "replicate" => flip!(auto_replicate::get(), auto_replicate::set),
        "cluster_work" => flip!(crew_work::get(), crew_work::set),
        "cluster_sign" => flip!(crew_submit::get(), crew_submit::set),
        "delegation" => flip!(delegation::get(), delegation::set),
        "damage_control" => {
            set_policy_on("watchdog_remediate", on);
            None
        }
        "rebuild_losses" => {
            set_policy_on("auto_rebuild_losses", on);
            None
        }
        "patrol" => {
            let mut c = auto_raid::get();
            if on {
                let back: Vec<String> = stash.and_then(|s| serde_json::from_value(s.clone()).ok()).unwrap_or_default();
                if c.hunt_guilds.is_empty() && !back.is_empty() {
                    c.hunt_guilds = back;
                    auto_raid::set(c);
                }
                None
            } else {
                let was = std::mem::take(&mut c.hunt_guilds);
                if was.is_empty() {
                    return None;
                }
                auto_raid::set(c);
                Some(json!(was))
            }
        }
        _ => None,
    }
}

// ── Hold / resume ────────────────────────────────────────────────────────────

/// What a hold asks for.
#[derive(Clone, Debug, PartialEq)]
pub enum HoldScope {
    StandDown,
    All,
    Ids(Vec<String>),
}

impl HoldScope {
    /// `"stand_down"`, `"all"` or `{ids:[…]}` (a bare array of ids works too).
    pub fn parse(v: &Value) -> Result<HoldScope, String> {
        match v {
            Value::String(s) if s == "stand_down" => Ok(HoldScope::StandDown),
            Value::String(s) if s == "all" => Ok(HoldScope::All),
            Value::Object(m) if m.get("ids").is_some() => Self::parse(&m["ids"]),
            Value::Array(a) => {
                let ids: Vec<String> = a.iter().filter_map(|x| x.as_str()).map(|s| s.to_string()).collect();
                let mut out = Vec::new();
                for id in &ids {
                    let d = by_name(id).ok_or_else(|| format!("no Order '{id}'"))?;
                    if !out.contains(&d.id.to_string()) {
                        out.push(d.id.to_string());
                    }
                }
                if out.is_empty() {
                    return Err("hold: no Orders named".into());
                }
                Ok(HoldScope::Ids(out))
            }
            other => Err(format!("hold: scope is 'stand_down', 'all' or {{ids:[…]}}, not {other}")),
        }
    }

    /// The Order ids this scope names, in list order. Pure.
    pub fn ids(&self) -> Vec<String> {
        match self {
            HoldScope::StandDown => stand_down_ids().into_iter().map(String::from).collect(),
            HoldScope::All => ORDERS.iter().map(|o| o.id.to_string()).collect(),
            HoldScope::Ids(v) => ORDERS.iter().filter(|o| v.iter().any(|x| x == o.id)).map(|o| o.id.to_string()).collect(),
        }
    }

    fn key(&self) -> &'static str {
        match self {
            HoldScope::StandDown => "stand_down",
            HoldScope::All => "all",
            HoldScope::Ids(_) => "ids",
        }
    }
}

/// The words of a hold or resume line. Pure.
pub fn hold_words(scope: &HoldScope, n: usize) -> String {
    let orders = if n == 1 { "Order".to_string() } else { "Orders".to_string() };
    match scope {
        HoldScope::StandDown => format!("stood down {n} {orders}"),
        HoldScope::Ids(ids) if ids.len() == 1 => {
            format!("held Order {}", def(&ids[0]).map(|d| d.name).unwrap_or(ids[0].as_str()))
        }
        _ => format!("held {n} {orders}"),
    }
}

pub fn resume_words(ids: &[String]) -> String {
    if ids.len() == 1 {
        return format!("resumed Order {}", def(&ids[0]).map(|d| d.name).unwrap_or(ids[0].as_str()));
    }
    format!("resumed {} Orders", ids.len())
}

/// Does a write under `context` belong to one of `held`? The predicate the
/// signing gate's drop uses. Pure but for the attribution table.
pub fn context_in(held: &[String], context: &str) -> bool {
    order_of_context(context).is_some_and(|o| held.iter().any(|h| h == o.id))
}

fn notify(reason: &'static str) {
    if let Some(app) = APP.get() {
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::OrdersChanged { reason });
    }
}

static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// Bind the app for `orders-changed` and start the revision log. Call once
/// at setup, after the loops have loaded their settings.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app.clone());
    crate::mcp::order_revisions::start(app);
}

/// Hold the Orders `scope` names: record each hold (persisted), switch each
/// off through its own setter, and drop its writes still queued at the
/// signing gate. Returns `{held, dropped_writes, resume_n}`; `resume_n`
/// counts every Order still held. Writes a feed line whose inverse is
/// `Resume n`.
pub fn hold(scope: &HoldScope, by: Actor) -> Value {
    hold_voiced(scope, by, None)
}

// ── P6-D: a hold or resume in another player's voice (a seat, mcp/seat.rs) ──
/// Who acted when the actor is not this app's player: `GUILD Orrin stood down
/// 6 Orders · Vesk's seat`. `who` is the holder's name (also the hold's `by`),
/// `who_id` their player id (the line's subject), `tail` what follows.
#[derive(Clone, Debug, PartialEq)]
pub struct Voice {
    pub who: String,
    pub who_id: String,
    pub tail: String,
}

impl Voice {
    /// The line's words: `Orrin stood down 6 Orders · Vesk's seat`. Pure.
    pub fn words(&self, base: &str) -> String {
        if self.tail.is_empty() {
            format!("{} {base}", self.who)
        } else {
            format!("{} {base} \u{b7} {}", self.who, self.tail)
        }
    }
    fn mark(&self, line: &mut FeedLine) {
        line.subject = Some(crate::mcp::feed::Ref::new("player", &self.who_id, Some(self.who.clone())));
    }
}
// ── end P6-D ──

/// [`hold`], optionally in another player's voice (P6-D). The result also
/// carries `newly`: the ids THIS call held (an Order already held is skipped),
/// and, with a voice, the line it wrote (`line: {actor, words}`).
pub fn hold_voiced(scope: &HoldScope, by: Actor, voice: Option<&Voice>) -> Value {
    let ids = scope.ids();
    let now = now_millis();
    let by_word: String = voice.map(|v| v.who.clone()).unwrap_or_else(|| by.as_str().into());
    let mut newly: Vec<String> = Vec::new();
    // A hold is not a config revision: the switches it flips are the hold's,
    // and Resume puts them back.
    crate::mcp::order_revisions::without_revision(|| {
        let mut h = holds();
        for id in &ids {
            if h.held.contains_key(id) {
                continue;
            }
            let was_on = switch_on(id);
            let stash = set_switch(id, false, None);
            h.held.insert(id.clone(), Hold { at_ms: now, by: by_word.clone(), scope: scope.key().into(), was_on, stash });
            newly.push(id.clone());
        }
        save(&h);
    });
    crate::mcp::schedule::mark_dirty();
    let named = crate::mcp::tx_gate::drop_queued_named(|c| context_in(&ids, c));
    let dropped = named.len();
    let dropped_list = dropped_rows(&named);
    let resume_n = holds().held.len();
    let base = hold_words(scope, ids.len());
    let mut line = FeedLine::new(by, voice.map(|v| v.words(&base)).unwrap_or(base));
    if let Some(v) = voice {
        v.mark(&mut line);
    }
    line.inverse = Some(Inverse {
        label: format!("Resume {resume_n}"),
        act: "orders_resume".into(),
        args: json!({ "ids": ids }),
        charge: None,
        until_block: None,
    });
    if dropped > 0 {
        line.more = Some(json!({ "dropped_writes": dropped, "dropped": dropped_list }));
    }
    let said = json!({ "actor": line.actor.as_str(), "words": line.words.clone() });
    if !cfg!(test) {
        feed::push(line);
    }
    crate::mcp::telemetry::tlog(
        "orders",
        crate::mcp::telemetry::Sev::Notice,
        format!("{} held {} Order(s) ({}); {dropped} queued write(s) dropped", by.as_str(), ids.len(), scope.key()),
    );
    notify("hold");
    let mut out = json!({ "held": ids, "dropped_writes": dropped, "dropped": dropped_list, "resume_n": resume_n, "newly": newly });
    if voice.is_some() {
        out["line"] = said;
    }
    out
}

/// Phase 4: what a hold dropped, `[{order, order_id, words}]` — the Order's
/// name and the act in its own voice (`Attack 5-9021`). Pure but for the
/// attribution table.
pub fn dropped_rows(named: &[(String, Option<(String, Value)>)]) -> Vec<Value> {
    named
        .iter()
        .map(|(ctx, act)| {
            let o = order_of_context(ctx);
            let words = match act {
                Some((action, payload)) => act_phrase(action, payload),
                None => "a queued write".to_string(),
            };
            json!({ "order": o.map(|d| d.name), "order_id": o.map(|d| d.id), "words": words })
        })
        .collect()
}

/// The act and its subject, as a refusal opens (`Attack 5-9021`).
pub fn act_phrase(action: &str, payload: &Value) -> String {
    let w = refusal_words(action, payload, "");
    w.split(" not sent").next().unwrap_or(&w).trim().to_string()
}

/// Resume `ids` (every held Order when `None`): each switch goes back to what
/// it was before its hold. Returns `{resumed}` (and `resume_n`, what is
/// still held).
pub fn resume(ids: Option<Vec<String>>, by: Actor) -> Value {
    resume_voiced(ids, by, None)
}

/// [`resume`], optionally in another player's voice (P6-D, a seat).
pub fn resume_voiced(ids: Option<Vec<String>>, by: Actor, voice: Option<&Voice>) -> Value {
    let mut resumed = Vec::new();
    let mut said = Value::Null;
    crate::mcp::order_revisions::without_revision(|| {
        let mut h = holds();
        let want: Vec<String> = match ids {
            Some(v) => v.iter().filter_map(|x| by_name(x)).map(|d| d.id.to_string()).collect(),
            None => h.held.keys().cloned().collect(),
        };
        for id in ORDERS.iter().map(|o| o.id) {
            if !want.iter().any(|w| w == id) {
                continue;
            }
            if let Some(hold) = h.held.remove(id) {
                if hold.was_on {
                    set_switch(id, true, hold.stash.as_ref());
                }
                resumed.push(id.to_string());
            }
        }
        save(&h);
    });
    crate::mcp::schedule::mark_dirty();
    let resume_n = holds().held.len();
    if !resumed.is_empty() {
        let base = resume_words(&resumed);
        let mut line = FeedLine::new(by, voice.map(|v| v.words(&base)).unwrap_or(base));
        if let Some(v) = voice {
            v.mark(&mut line);
        }
        line.inverse = Some(Inverse {
            label: "Hold".into(),
            act: "orders_hold".into(),
            args: json!({ "scope": { "ids": resumed } }),
            charge: None,
            until_block: None,
        });
        said = json!({ "actor": line.actor.as_str(), "words": line.words.clone() });
        if !cfg!(test) {
            feed::push(line);
        }
        notify("resume");
    }
    let mut out = json!({ "resumed": resumed, "resume_n": resume_n });
    if voice.is_some() && !said.is_null() {
        out["line"] = said;
    }
    out
}

/// Pause or resume both signers. Returns `{paused}`.
pub fn pause_signer(paused: bool, by: Actor) -> Value {
    let changed = {
        let mut h = holds();
        let changed = h.signer_paused != paused;
        h.signer_paused = paused;
        h.signer_paused_at_ms = if paused { now_millis() } else { 0.0 };
        h.signer_paused_by = if paused { by.as_str().into() } else { String::new() };
        save(&h);
        changed
    };
    if changed {
        let mut line = FeedLine::new(by, if paused { "paused the signer" } else { "resumed the signer" });
        line.inverse = Some(Inverse {
            label: if paused { "Resume signer".into() } else { "Pause signer".into() },
            act: "signer_pause".into(),
            args: json!({ "paused": !paused }),
            charge: None,
            until_block: None,
        });
        if !cfg!(test) {
            feed::push(line);
        }
        crate::mcp::telemetry::tlog(
            "orders",
            crate::mcp::telemetry::Sev::Notice,
            format!("{} {} the signer", by.as_str(), if paused { "paused" } else { "resumed" }),
        );
        notify("signer");
    }
    json!({ "paused": paused })
}

// ── Status ───────────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Budget {
    pub used: u64,
    /// `None` = no cap set (no mandate, no knob).
    pub limit: Option<u64>,
    pub unit: &'static str,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct LastAct {
    pub t_ms: f64,
    pub words: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct SetBy {
    pub actor: String,
    /// 0 = before the revision log began.
    pub at_ms: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct HoldView {
    pub at_ms: f64,
    pub by: String,
    pub scope: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct OrderRow {
    pub id: &'static str,
    pub name: &'static str,
    pub group: &'static str,
    pub scope: String,
    /// `running` · `holding` · `blocked` (lower case, always).
    pub state: &'static str,
    /// One lower-case word after `blocked by` (`power`, `raids`, `Raid`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked_by: Option<String>,
    /// The loop's own sentence for why it is blocked (for the Dossier).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked_detail: Option<String>,
    pub budget: Budget,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_act: Option<LastAct>,
    pub set_by: SetBy,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autonomy: Option<String>,
    pub spends_charge: bool,
    /// The row's switch.
    pub on: bool,
    /// Present while held by `Hold ▾`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hold: Option<HoldView>,
}

/// Everything a row is computed from (gathered by [`gather`]).
#[derive(Clone, Debug, Default)]
pub struct RowInputs {
    pub on: bool,
    pub hold: Option<Hold>,
    pub blocked: Option<String>,
    pub used: u64,
    pub limit: Option<u64>,
    pub last_act: Option<(f64, String)>,
    pub set_by: Option<(String, f64)>,
    pub autonomy: Option<String>,
    pub scope: String,
}

/// A blocked reason (the loop's sentence) as the one word after `blocked
/// by`. Pure.
pub fn blocked_word(reason: &str) -> String {
    let l = reason.to_lowercase();
    let has = |ws: &[&str]| ws.iter().any(|w| l.contains(w));
    if has(&["raids in flight", "in flight", "concurrent", "raid slot"]) {
        "raids".into()
    } else if has(&["power", "energy", "capacity", "headroom", "dark", "offline"]) {
        "power".into()
    } else if has(&["charge"]) {
        "charge".into()
    } else if has(&["ceiling"]) {
        "ceiling".into()
    } else if has(&["hash", "gpu", "proof"]) {
        "hashing".into()
    } else if has(&["rent"]) {
        "rent".into()
    } else if has(&["weight", "quota"]) {
        "quota".into()
    } else if has(&["bridge", "signer", "signing"]) {
        "signer".into()
    } else {
        l.split_whitespace().take(3).collect::<Vec<_>>().join(" ")
    }
}

/// One row from its inputs. Pure.
pub fn row_of(d: &'static OrderDef, i: &RowInputs) -> OrderRow {
    let (state, blocked_by) = if i.hold.is_some() || !i.on {
        ("holding", None)
    } else if let Some(r) = &i.blocked {
        ("blocked", Some(blocked_word(r)))
    } else {
        ("running", None)
    };
    OrderRow {
        id: d.id,
        name: d.name,
        group: d.group.as_str(),
        scope: i.scope.clone(),
        state,
        blocked_detail: blocked_by.as_ref().and(i.blocked.clone()),
        blocked_by,
        budget: Budget { used: i.used, limit: i.limit, unit: d.unit },
        last_act: i.last_act.clone().map(|(t_ms, words)| LastAct { t_ms, words }),
        set_by: i.set_by.clone().map(|(actor, at_ms)| SetBy { actor, at_ms }).unwrap_or(SetBy { actor: "YOU".into(), at_ms: 0.0 }),
        autonomy: i.autonomy.clone(),
        spends_charge: d.spends_charge,
        on: i.on,
        hold: i.hold.as_ref().map(|h| HoldView { at_ms: h.at_ms, by: h.by.clone(), scope: h.scope.clone() }),
    }
}

/// `{running, holding, blocked}`. Pure.
pub fn counts(rows: &[OrderRow]) -> Value {
    let n = |s: &str| rows.iter().filter(|r| r.state == s).count();
    json!({ "running": n("running"), "holding": n("holding"), "blocked": n("blocked") })
}

/// A blocked reason older than this is an old grievance, not the state.
const BLOCKED_FRESH_MS: f64 = 30.0 * 60_000.0;

fn roster() -> Vec<(String, crate::mcp::profile::Capabilities)> {
    let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
    reg.players
        .iter()
        .filter_map(|v| {
            let pid = v.player_id.clone()?;
            Some((pid, crate::mcp::profile::for_player(v.profile.as_deref(), Some(v.role)).capabilities))
        })
        .collect()
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The scope words of each Order (who or what it covers).
fn scopes() -> HashMap<&'static str, String> {
    use crate::mcp::*;
    let r = roster();
    let all = r.len();
    let raiders = r.iter().filter(|(_, c)| c.raids).count();
    let defenders = r.iter().filter(|(_, c)| c.auto_defends).count();
    let sweepers = r.iter().filter(|(_, c)| c.sweeps_alpha).count();
    let reps = plural(all, "replicant", "replicants");
    let with_you = |inc: bool| if inc { format!("{reps} + you") } else { reps.clone() };
    let raid = auto_raid::get();
    let resp = auto_response::get();
    let mode = |a: &Value| a.as_str().unwrap_or("advise").to_string();
    let raid_v = serde_json::to_value(&raid).unwrap_or_default();
    let resp_v = serde_json::to_value(&resp).unwrap_or_default();
    // Guild ids: the window names them (Guild Dossier refs).
    let hunted: Vec<String> = raid.hunt_guilds.clone();
    let rep = auto_replicate::get();
    let keep = energy_card::config();
    HashMap::from([
        ("harvest", with_you(auto_harvest::get().include_primary)),
        ("build", with_you(auto_build::get().include_primary)),
        ("defend", plural(defenders, "replicant", "replicants")),
        ("response", format!("{} · {}", with_you(true), mode(&resp_v["autonomy"]))),
        ("raid", format!("{} · {}", plural(raiders, "raider", "raiders"), mode(&raid_v["autonomy"]))),
        ("patrol", if hunted.is_empty() { "no guilds".into() } else { hunted.join(", ") }),
        ("infuse", with_you(true)),
        ("sweep", format!("{} → you", plural(sweepers, "replicant", "replicants"))),
        ("keep_powered", format!("you · {}", plural(keep.target_builds as usize, "build", "builds"))),
        ("replicate", format!("{all} of {} ceiling", rep.ceiling)),
        ("cluster_work", format!("difficulty ≤ {}", crew_work::get().difficulty_threshold)),
        ("cluster_sign", "cluster proofs".into()),
        ("delegation", reps.clone()),
        ("damage_control", "loops · signer · feeds".into()),
        ("rebuild_losses", "Command Ships".into()),
    ])
}


/// Signed attempts (refused included) in the last hour, per Order.
fn used_per_order() -> HashMap<&'static str, u64> {
    let mut out: HashMap<&'static str, u64> = HashMap::new();
    let Ok(sum) = crate::mcp::telemetry::tx_summary(3_600_000.0) else { return out };
    for row in sum["by_context"].as_array().cloned().unwrap_or_default() {
        let ctx = row["context"].as_str().unwrap_or("");
        let signed = row["attempts"].as_u64().unwrap_or(0).saturating_sub(row["skipped"].as_u64().unwrap_or(0));
        if let Some(o) = order_of_context(ctx).or_else(|| (ctx == "auto_raid_abort").then(|| def("raid")).flatten()) {
            *out.entry(o.id).or_insert(0) += signed;
        }
    }
    out
}

/// A loop's own cap when it has one (Response's shots/h, Cluster sign's
/// per-hour), else its mandate.
fn limit_of(d: &OrderDef, mandates: &BTreeMap<String, crate::mcp::mandate::Mandate>) -> Option<u64> {
    let own = match d.id {
        "response" => Some(crate::mcp::auto_response::get().max_shots_per_hour as u64),
        "cluster_sign" => Some(crate::mcp::crew_submit::get().max_per_hour as u64),
        _ => None,
    };
    own.or_else(|| d.mandate_key.and_then(|k| mandates.get(k)).and_then(|m| m.max_tx_per_hour).map(|n| n as u64))
}

/// Every row's inputs, read from the live modules.
pub fn gather() -> Vec<(&'static OrderDef, RowInputs)> {
    let now = now_millis();
    let blocked = crate::mcp::telemetry::blocked_reasons();
    let used = used_per_order();
    let mandates = crate::mcp::orders::mandates();
    let scopes = scopes();
    let held = holds().held.clone();
    let set_by = crate::mcp::order_revisions::last_set_by();
    let raid_on = switch_on("raid") && !held.contains_key("raid");
    let autonomy = |m: Value| m["autonomy"].as_str().map(String::from);
    ORDERS
        .iter()
        .map(|d| {
            let on = switch_on(d.id);
            let mut b = d
                .loop_name
                .and_then(|l| blocked.get(l))
                .filter(|(_, t)| now - *t <= BLOCKED_FRESH_MS)
                .map(|(r, _)| r.clone());
            if d.id == "patrol" && on && !raid_on {
                b = Some("Raid".into());
            }
            // P5-R (N9): every raid in flight counts against Raid's cap, a
            // manual one included; at the cap the row reads `blocked by
            // raids · 3 in flight, max 2` whatever the last scan said.
            if d.id == "raid" && on {
                if let Some(cap) = crate::mcp::auto_raid::cap_block() {
                    b = Some(cap);
                }
            }
            let inputs = RowInputs {
                on,
                hold: held.get(d.id).cloned(),
                blocked: b,
                used: used.get(d.id).copied().unwrap_or(0),
                limit: limit_of(d, &mandates),
                last_act: feed::last_order_line(d.name),
                set_by: set_by.get(d.id).cloned(),
                autonomy: match d.id {
                    "response" => autonomy(serde_json::to_value(crate::mcp::auto_response::get()).unwrap_or_default()),
                    "raid" => autonomy(serde_json::to_value(crate::mcp::auto_raid::get()).unwrap_or_default()),
                    _ => None,
                },
                scope: scopes.get(d.id).cloned().unwrap_or_default(),
            };
            (d, inputs)
        })
        .collect()
}

/// `blocked by Raid` keeps its capital: it names an Order.
fn fix_blocked_case(mut r: OrderRow) -> OrderRow {
    if r.blocked_detail.as_deref() == Some("Raid") {
        r.blocked_by = Some("Raid".into());
    }
    r
}

pub fn rows() -> Vec<OrderRow> {
    gather().into_iter().map(|(d, i)| fix_blocked_case(row_of(d, &i))).collect()
}

/// The signing half of the status strip: writes waiting at our gate, plus
/// the game window's own queue when it answers within a second.
async fn signing(app: Option<&tauri::AppHandle>) -> Value {
    let gate = crate::mcp::tx_gate::queued_total();
    let webview = match app {
        Some(app) => crate::mcp::txq_bridge::queued_len(app).await,
        None => None,
    };
    let h = holds();
    let mut v = json!({
        "queued": gate + webview.unwrap_or(0),
        "paused": h.signer_paused,
        "gate_queued": gate,
    });
    if let Some(w) = webview {
        v["webview_queued"] = json!(w);
    }
    if h.signer_paused {
        v["paused_at_ms"] = json!(h.signer_paused_at_ms);
        v["paused_by"] = json!(h.signer_paused_by);
    }
    v
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `{orders:[OrderRow], counts:{running, holding, blocked}, signing:{queued,
/// paused}}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_status(app: tauri::AppHandle) -> Result<Value, String> {
    let orders = tokio::task::spawn_blocking(rows).await.map_err(|e| e.to_string())?;
    let counts = counts(&orders);
    Ok(json!({
        "orders": orders,
        "counts": counts,
        "signing": signing(Some(&app)).await,
        "held": held_ids(),
    }))
}

/// `scope`: `"stand_down"` · `"all"` · `{ids:[…]}` → `{held, dropped_writes,
/// resume_n}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_hold(window: tauri::WebviewWindow, scope: Value) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let s = HoldScope::parse(&scope)?;
    let by = feed::acting_actor();
    tokio::task::spawn_blocking(move || hold(&s, by)).await.map_err(|e| e.to_string())
}

/// `ids` (Order ids or names; every held Order when absent) → `{resumed}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_resume(window: tauri::WebviewWindow, ids: Option<Vec<String>>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let by = feed::acting_actor();
    tokio::task::spawn_blocking(move || resume(ids, by)).await.map_err(|e| e.to_string())
}

/// Pause (`true`) or resume both signers → `{paused}`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_signer_pause(window: tauri::WebviewWindow, paused: bool) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    Ok(pause_signer(paused, feed::acting_actor()))
}

#[cfg(test)]
pub(crate) fn test_lock() -> std::sync::MutexGuard<'static, ()> {
    static L: Mutex<()> = Mutex::new(());
    L.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stand_down_set_is_exactly_the_six_that_spend_charge() {
        let six = stand_down_ids();
        assert_eq!(six.len(), 6);
        for id in ["defend", "response", "raid", "patrol", "build", "rebuild_losses"] {
            assert!(six.contains(&id), "{id}");
        }
        assert_eq!(HoldScope::StandDown.ids().len(), 6);
        assert_eq!(HoldScope::All.ids().len(), ORDERS.len());
        assert_eq!(hold_words(&HoldScope::StandDown, 6), "stood down 6 Orders");
        assert_eq!(resume_words(&six.iter().map(|s| s.to_string()).collect::<Vec<_>>()), "resumed 6 Orders");
    }

    #[test]
    fn the_catalogue_has_one_row_per_switch_in_five_groups() {
        assert_eq!(ORDERS.len(), 15);
        let in_group = |g: Group| ORDERS.iter().filter(|o| o.group == g).count();
        assert_eq!(
            [in_group(Group::Combat), in_group(Group::Economy), in_group(Group::Armada), in_group(Group::Cluster), in_group(Group::Upkeep)],
            [4, 5, 1, 2, 3]
        );
        let mut ids: Vec<&str> = ORDERS.iter().map(|o| o.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), ORDERS.len());
    }

    #[test]
    fn scopes_parse_and_name_orders_by_id_or_name() {
        assert_eq!(HoldScope::parse(&json!("stand_down")).unwrap(), HoldScope::StandDown);
        assert_eq!(HoldScope::parse(&json!("all")).unwrap(), HoldScope::All);
        assert_eq!(
            HoldScope::parse(&json!({"ids": ["Keep me powered", "raid", "raid"]})).unwrap().ids(),
            vec!["raid".to_string(), "keep_powered".to_string()]
        );
        assert!(HoldScope::parse(&json!({"ids": ["nope"]})).is_err());
        assert!(HoldScope::parse(&json!(3)).is_err());
    }

    #[test]
    fn contexts_map_to_their_order_and_a_retreat_is_never_held() {
        let held = vec!["raid".to_string(), "build".to_string()];
        assert!(context_in(&held, "auto_raid_siege:1-9"));
        assert!(context_in(&held, "auto_build:1-9"));
        assert!(!context_in(&held, "cmd_rebuild:1-9"), "Rebuild losses is its own Order");
        assert!(!context_in(&held, "auto_raid_abort:1-9"), "the retreat brings the fleet home");
        assert!(!context_in(&held, "auto_harvest:1-9"));
        assert!(!context_in(&held, "mcp"));
        assert_eq!(order_of_context("crew_submit:1-2").map(|o| o.id), Some("cluster_sign"));
        assert_eq!(order_of_context("cmd_rebuild:1-2").map(|o| o.id), Some("rebuild_losses"));
    }

    #[test]
    fn state_words_follow_hold_switch_and_block() {
        let d = def("replicate").unwrap();
        let mut i = RowInputs { on: true, ..Default::default() };
        assert_eq!(row_of(d, &i).state, "running");
        i.blocked = Some("energy room is 0 (share 1.5 of 1.8 kW)".into());
        let r = row_of(d, &i);
        assert_eq!((r.state, r.blocked_by.as_deref()), ("blocked", Some("power")));
        i.hold = Some(Hold::default());
        let r = row_of(d, &i);
        assert_eq!((r.state, r.blocked_by.as_deref()), ("holding", None));
        assert!(r.hold.is_some());
        let off = RowInputs { on: false, ..Default::default() };
        assert_eq!(row_of(d, &off).state, "holding", "a switched-off Order counts as holding");
        assert_eq!(blocked_word("at the cap: 3 raids in flight, max 2"), "raids");
        let rows = vec![row_of(d, &RowInputs { on: true, ..Default::default() }), row_of(d, &off)];
        assert_eq!(counts(&rows), json!({"running": 1, "holding": 1, "blocked": 0}));
    }

    #[test]
    fn the_row_carries_the_contract_fields() {
        let d = def("response").unwrap();
        let i = RowInputs {
            on: true,
            used: 3,
            limit: Some(12),
            autonomy: Some("advise".into()),
            last_act: Some((5.0, "shot 5-1 with Starfighter 5-2".into())),
            set_by: Some(("AGENT".into(), 9.0)),
            scope: "3 replicants + you · advise".into(),
            ..Default::default()
        };
        let v = serde_json::to_value(row_of(d, &i)).unwrap();
        for k in ["id", "name", "group", "scope", "state", "budget", "last_act", "set_by", "autonomy", "spends_charge"] {
            assert!(v.get(k).is_some(), "{k} missing: {v}");
        }
        assert_eq!(v["budget"], json!({"used": 3, "limit": 12, "unit": "shots/h"}));
        assert_eq!(v["set_by"], json!({"actor": "AGENT", "at_ms": 9.0}));
        assert_eq!(v["group"], "Combat");
        assert!(v.get("blocked_by").is_none());
    }

    #[test]
    fn pause_refuses_in_the_acts_voice_on_both_signers() {
        let _l = test_lock();
        pause_signer(true, Actor::You);
        let guard = json!({"defenderStructId": "5-9040", "protectedStructId": "5-9021"});
        let w = paused_refusal("/structs.structs.MsgStructDefenseSet", &guard).expect("paused");
        assert_eq!(w, "Guard 5-9021 not sent · signer paused");
        assert!(is_hold_refusal(&w));
        assert!(crate::mcp::tx_retry::was_skipped(&w), "a pause is our own deferral: no back-off");
        // The webview signer and the native signer share the one check.
        assert!(crate::mcp::tx_queue::pause_refusal("struct_defense_set", &guard).is_some());
        assert!(crate::mcp::native_signer::pause_refusal("/structs.structs.MsgStructDefenseSet", &guard).is_some());
        pause_signer(false, Actor::You);
        assert!(paused_refusal("/structs.structs.MsgStructDefenseSet", &guard).is_none());
        assert!(crate::mcp::tx_queue::pause_refusal("struct_defense_set", &guard).is_none());
        assert!(crate::mcp::native_signer::pause_refusal("/structs.structs.MsgStructDefenseSet", &guard).is_none());
    }

    #[tokio::test]
    async fn stand_down_holds_the_six_and_drops_only_their_queued_writes() {
        let _l = test_lock();
        let _g = crate::mcp::tx_gate::test_exclusive();
        use crate::mcp::tx_gate::{acquire, cap};
        let mut fill = Vec::new();
        for _ in 0..cap() {
            fill.push(acquire("mcp").await);
        }
        let raid = tokio::spawn(async {
            let shot = ("/structs.structs.MsgStructAttack".to_string(), json!({ "operatingStructId": "5-1", "targetStructId": "5-9021" }));
            crate::mcp::tx_gate::acquire_for("auto_raid_siege:1-9", Some(shot)).await
        });
        let response = tokio::spawn(async { acquire("auto_response:1-9").await });
        let harvest = tokio::spawn(async { acquire("auto_harvest:1-9").await });
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;

        let r = hold(&HoldScope::StandDown, Actor::You);
        assert_eq!(r["held"].as_array().unwrap().len(), 6, "{r}");
        assert_eq!(r["dropped_writes"], 2, "Raid's and Response's queued writes, not Harvest's");
        let dropped = r["dropped"].as_array().unwrap();
        assert!(dropped.iter().any(|d| d["order"] == "Raid" && d["words"] == "Attack 5-9021"), "{r}");
        assert!(dropped.iter().any(|d| d["order"] == "Response" && d["words"] == "a queued write"), "{r}");
        assert_eq!(r["resume_n"], 6);
        let w = |h: tokio::task::JoinHandle<crate::mcp::tx_gate::Permit>| async move {
            tokio::time::timeout(std::time::Duration::from_secs(2), h).await.unwrap().unwrap()
        };
        assert!(w(raid).await.dropped());
        assert!(w(response).await.dropped());
        assert!(is_held("build") && is_held("rebuild_losses") && !is_held("harvest"));
        fill.clear();
        assert!(!w(harvest).await.dropped(), "Harvest still signs");

        // Resume counts what is still held (`Resume 6` → `Resume 5`).
        let r = resume(Some(vec!["Raid".into()]), Actor::You);
        assert_eq!(r["resumed"], json!(["raid"]));
        assert_eq!(r["resume_n"], 5);
        let r = resume(None, Actor::You);
        assert_eq!(r["resumed"].as_array().unwrap().len(), 5);
        assert_eq!(r["resume_n"], 0);
    }

    #[test]
    fn a_hold_refuses_only_its_own_orders_writes() {
        let _l = test_lock();
        {
            let mut h = holds();
            h.held.insert("raid".into(), Hold::default());
        }
        let shot = json!({"operatingStructId": "5-1", "targetStructId": "5-2"});
        let w = held_refusal("auto_raid_siege:1-9", "/structs.structs.MsgStructAttack", &shot).expect("held");
        assert_eq!(w, "Attack 5-2 not sent · Order Raid holding");
        assert!(crate::mcp::tx_retry::was_skipped(&w));
        assert!(held_refusal("auto_response:1-9", "/structs.structs.MsgStructAttack", &shot).is_none());
        assert!(held_refusal("auto_raid_abort:1-9", "/structs.structs.MsgFleetMove", &json!({})).is_none());
        holds().held.remove("raid");
        assert!(held_refusal("auto_raid_siege:1-9", "/structs.structs.MsgStructAttack", &shot).is_none());
    }
}
