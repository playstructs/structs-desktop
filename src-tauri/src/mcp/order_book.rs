//! Orders: every loop of the app as one list with one stop control.
//!
//! DESIGN §1 rule 7 / §2: "Standing Orders are the loops". Each automation
//! (harvest, build, infuse, sweep, replicate, cluster work, cluster sign,
//! defend, response, raid, patrol, rebuild losses, delegation, damage
//! control) is an Order with one row: switch · name · scope · state · budget
//! per hour · last act · who set it. Config keys and loop ids keep their
//! names; only the player-facing words are new. Each Order lives in one room
//! (CANON "Orders by room (14)"): Industry 7 · Military 5 · System 2. Keep me
//! powered is Infuse's room rule now (r24 B1), not an Order of its own.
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

/// The room an Order lives in (CANON "Orders by room"). The status strip
/// counts Industry and Military; System's two are counted in Health.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Room {
    Industry,
    Military,
    System,
}

impl Room {
    pub const ALL: [Room; 3] = [Room::Industry, Room::Military, Room::System];

    /// The wire id (`industry`), lower case.
    pub fn as_str(self) -> &'static str {
        match self {
            Room::Industry => "industry",
            Room::Military => "military",
            Room::System => "system",
        }
    }

    /// The word the strip prints (`Industry`).
    pub fn name(self) -> &'static str {
        match self {
            Room::Industry => "Industry",
            Room::Military => "Military",
            Room::System => "System",
        }
    }

    pub fn parse(s: &str) -> Option<Room> {
        Room::ALL.into_iter().find(|r| r.as_str().eq_ignore_ascii_case(s.trim()) || r.name().eq_ignore_ascii_case(s.trim()))
    }

    /// Does the status strip count this room? System's Orders are counted
    /// in Health, never on the strip.
    pub fn on_strip(self) -> bool {
        self != Room::System
    }
}

/// One Order: its id (stable, snake_case), its DESIGN §2 name, its group,
/// its room, whether it spends charge (the Stand down set), the telemetry
/// loop its blocked reasons are filed under, the mandate key (context head)
/// that caps it, and the unit its budget counts, as the room's band prints
/// it (M1/I1: `proofs/h`, `acts/h` for Raid, `builds/h` for Rebuild losses).
#[derive(Clone, Copy, Debug)]
pub struct OrderDef {
    pub id: &'static str,
    pub name: &'static str,
    pub group: Group,
    pub room: Room,
    pub spends_charge: bool,
    pub loop_name: Option<&'static str>,
    pub mandate_key: Option<&'static str>,
    pub unit: &'static str,
}

#[allow(clippy::too_many_arguments)]
const fn o(
    id: &'static str,
    name: &'static str,
    group: Group,
    room: Room,
    spends_charge: bool,
    loop_name: Option<&'static str>,
    mandate_key: Option<&'static str>,
    unit: &'static str,
) -> OrderDef {
    OrderDef { id, name, group, room, spends_charge, loop_name, mandate_key, unit }
}

/// Every Order, in band order: Industry (Harvest · Build · Infuse · Sweep ·
/// Replicate · Cluster work · Cluster sign), Military (Defend · Response ·
/// Raid · Patrol · Rebuild losses), System (Delegation · Damage control).
/// 14 (CANON "Orders by room"): Keep me powered is Infuse's room rule (B1).
/// Rebuild losses (policy `auto_rebuild_losses` + the `cmd_rebuild` writes)
/// is a Military Order; it spends charge, so Stand down holds it.
pub const ORDERS: &[OrderDef] = &[
    o("harvest", "Harvest", Group::Economy, Room::Industry, false, Some("auto_harvest"), Some("auto_harvest"), "proofs/h"),
    o("build", "Build", Group::Economy, Room::Industry, true, Some("auto_build"), Some("auto_build"), "signed/h"),
    o("infuse", "Infuse", Group::Economy, Room::Industry, false, Some("auto_infuse"), Some("auto_infuse"), "infuses/h"),
    o("sweep", "Sweep", Group::Economy, Room::Industry, false, Some("auto_sweep"), Some("auto_sweep"), "sends/h"),
    o("replicate", "Replicate", Group::Armada, Room::Industry, false, Some("auto_replicate"), Some("auto_replicate"), "births/h"),
    o("cluster_work", "Cluster work", Group::Cluster, Room::Industry, false, None, Some("crew_work"), "proofs/h"),
    o("cluster_sign", "Cluster sign", Group::Cluster, Room::Industry, false, None, Some("crew_submit"), "signs/h"),
    o("defend", "Defend", Group::Combat, Room::Military, true, Some("auto_defend"), Some("auto_defend"), "guards/h"),
    o("response", "Response", Group::Combat, Room::Military, true, Some("auto_response"), Some("auto_response"), "shots/h"),
    o("raid", "Raid", Group::Combat, Room::Military, true, Some("auto_raid"), Some("auto_raid"), "acts/h"),
    o("patrol", "Patrol", Group::Combat, Room::Military, true, Some("auto_raid"), None, "raids/h"),
    o("rebuild_losses", "Rebuild losses", Group::Combat, Room::Military, true, None, Some("cmd_rebuild"), "builds/h"),
    o("delegation", "Delegation", Group::Upkeep, Room::System, false, Some("delegation"), Some("delegation"), "grants/h"),
    o("damage_control", "Damage control", Group::Upkeep, Room::System, false, None, None, "fixes/h"),
];

/// The Orders of one room, in band order.
pub fn in_room(room: Room) -> impl Iterator<Item = &'static OrderDef> {
    ORDERS.iter().filter(move |o| o.room == room)
}

pub fn def(id: &str) -> Option<&'static OrderDef> {
    ORDERS.iter().find(|o| o.id == id)
}

pub fn by_name(name: &str) -> Option<&'static OrderDef> {
    let n = name.trim();
    // B1: Keep me powered is Infuse's room rule now; an old hold, inverse or
    // agent call that names it means Infuse.
    let n = if n.eq_ignore_ascii_case("keep_powered") || n.eq_ignore_ascii_case("Keep me powered") { "infuse" } else { n };
    ORDERS.iter().find(|o| o.name.eq_ignore_ascii_case(n) || o.id.eq_ignore_ascii_case(n))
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
    /// The code of the seat that placed this hold, in a file from when a
    /// player could be given one. Kept as read; the owner resumes it like any other.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seat_code: Option<String>,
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
    /// r24 B3 ran once: Rebuild losses got its switch (see [`start`]).
    pub rebuild_losses_switched: bool,
}

/// A hold file from before B1: a held Keep me powered is a held Infuse
/// (unless Infuse is held already, which then covers it). Pure.
pub fn migrate_holds(mut h: HoldFile) -> HoldFile {
    if let Some(old) = h.held.remove("keep_powered") {
        h.held.entry("infuse".into()).or_insert(Hold { stash: None, ..old });
    }
    h
}

static HOLDS: LazyLock<Mutex<HoldFile>> = LazyLock::new(|| {
    Mutex::new(if cfg!(test) { HoldFile::default() } else { migrate_holds(crate::mcp::config_store::load_config(HOLDS_FILE)) })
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
        || (err.contains(" not sent · Order ") && (err.ends_with(HOLDING_SUFFIX) || err.contains(crate::mcp::order_players::OFF_MARK)))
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
/// holding`) or to one its player sits out (`Order Raid off for 1-9`).
fn held_why(context: &str) -> Option<String> {
    let o = order_of_context(context)?;
    if is_held(o.id) {
        return Some(format!("Order {}{HOLDING_SUFFIX}", o.name));
    }
    crate::mcp::order_players::off_why(context)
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
                // Resume puts the stash back. A guild set while it was held
                // is in the stash too (the stash API below); anything written
                // to the hunt list meanwhile stays, so the two are joined.
                let back: Vec<String> = stash.and_then(|s| serde_json::from_value(s.clone()).ok()).unwrap_or_default();
                let joined = join_guilds(&c.hunt_guilds, &back);
                if joined != c.hunt_guilds {
                    c.hunt_guilds = joined;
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

/// `a` then every id of `b` not already in it (exact ids: `0-1` never
/// matches `0-11`). Pure.
pub fn join_guilds(a: &[String], b: &[String]) -> Vec<String> {
    let mut out = a.to_vec();
    for g in b {
        if !out.iter().any(|x| x == g) {
            out.push(g.clone());
        }
    }
    out
}

// ── Patrol's stash (the API for r24 B7, Set standing) ────────────────────────
//
// Patrol's switch IS its hunt list: holding Patrol empties `hunt_guilds`
// into the hold's stash, and Resume puts it back. While Patrol is held, a
// guild marked Rival must not be written into the live list (that would
// wake Patrol behind the hold); it goes into the stash, and Resume restores
// it with the rest.

/// While Patrol is held, add (`hunt: true`) or remove (`hunt: false`)
/// `guild_id` in the stash its Resume restores, and persist it. Returns
/// `true` when Patrol is held and the stash took the write; `false` when
/// Patrol is not held (write `auto_raid`'s `hunt_guilds` directly then).
/// Ids match exactly, never by substring.
pub fn stash_patrol_guild(guild_id: &str, hunt: bool) -> bool {
    let g = guild_id.trim();
    let mut h = holds();
    let Some(hold) = h.held.get_mut("patrol") else { return false };
    let mut list: Vec<String> = hold.stash.as_ref().and_then(|s| serde_json::from_value(s.clone()).ok()).unwrap_or_default();
    if hunt {
        // A Rival is hunted first (CANON r11): it leads the restored list.
        list = join_guilds(&[g.to_string()], &list);
    } else {
        list.retain(|x| x != g);
    }
    // Patrol is on exactly when it has guilds: Resume turns it on again only
    // if the stash holds any.
    hold.was_on = !list.is_empty();
    hold.stash = (!list.is_empty()).then(|| json!(list));
    save(&h);
    drop(h);
    notify("stash");
    true
}

/// The guilds Patrol's Resume will restore, or `None` while Patrol is not
/// held. (An empty list = held with nothing to hunt.)
pub fn patrol_stash() -> Option<Vec<String>> {
    let h = holds();
    let hold = h.held.get("patrol")?;
    Some(hold.stash.as_ref().and_then(|s| serde_json::from_value(s.clone()).ok()).unwrap_or_default())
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

pub(crate) fn notify(reason: &'static str) {
    if let Some(app) = APP.get() {
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::OrdersChanged { reason });
    }
}

static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// Bind the app for `orders-changed` and start the revision log. Call once
/// at setup, after the loops have loaded their settings.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app.clone());
    switch_rebuild_losses_once();
    crate::mcp::order_revisions::start(app);
}

/// r24 B3, once per install: Rebuild losses' switch now gates the Command
/// Ship rebuild, which Build's roster walk and Response's triage signed
/// with no switch of their own. Its switch (policy `auto_rebuild_losses`)
/// was an advisory nobody needed on, so on the first run it starts as those
/// two were: on if either was, and the player keeps rebuilding what they
/// did before. Pure.
pub fn rebuild_losses_first_switch(policy_on: bool, build_on: bool, response_on: bool) -> bool {
    policy_on || build_on || response_on
}

fn switch_rebuild_losses_once() {
    if holds().rebuild_losses_switched {
        return;
    }
    let want = rebuild_losses_first_switch(
        policy_on("auto_rebuild_losses"),
        crate::mcp::auto_build::get().enabled,
        crate::mcp::auto_response::get().enabled,
    );
    // A held Rebuild losses stays as its hold left it (off; Resume decides).
    if want && !policy_on("auto_rebuild_losses") && !is_held("rebuild_losses") {
        set_policy_on("auto_rebuild_losses", true);
    }
    let mut h = holds();
    h.rebuild_losses_switched = true;
    save(&h);
}

/// Is Rebuild losses switched on (and not held)? The Command Ship rebuild
/// (`auto_build`'s roster walk, `ensure_command_ship`) asks before it signs.
pub fn rebuild_losses_on() -> bool {
    switch_on("rebuild_losses") && !is_held("rebuild_losses")
}

/// Hold the Orders `scope` names: record each hold (persisted), switch each
/// off through its own setter, and drop its writes still queued at the
/// signing gate. Returns `{held, dropped_writes, resume_n}`; `resume_n`
/// counts every Order still held. Writes a feed line whose inverse is
/// `Resume n`. The result also carries `newly`: the ids THIS call held (an
/// Order already held is skipped).
pub fn hold(scope: &HoldScope, by: Actor) -> Value {
    let ids = scope.ids();
    let now = now_millis();
    let by_word: String = by.as_str().into();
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
            h.held.insert(id.clone(), Hold { seat_code: None, at_ms: now, by: by_word.clone(), scope: scope.key().into(), was_on, stash });
            newly.push(id.clone());
        }
        save(&h);
    });
    crate::mcp::schedule::mark_dirty();
    let named = crate::mcp::tx_gate::drop_queued_named(|c| context_in(&ids, c));
    let dropped = named.len();
    let dropped_list = dropped_rows(&named);
    let resume_n = holds().held.len();
    let mut line = FeedLine::new(by, hold_words(scope, ids.len()));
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
    if !cfg!(test) {
        feed::push(line);
    }
    crate::mcp::telemetry::tlog(
        "orders",
        crate::mcp::telemetry::Sev::Notice,
        format!("{} held {} Order(s) ({}); {dropped} queued write(s) dropped", by.as_str(), ids.len(), scope.key()),
    );
    notify("hold");
    json!({ "held": ids, "dropped_writes": dropped, "dropped": dropped_list, "resume_n": resume_n, "newly": newly })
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
    let mut resumed = Vec::new();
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
        let mut line = FeedLine::new(by, resume_words(&resumed));
        line.inverse = Some(Inverse {
            label: "Hold".into(),
            act: "orders_hold".into(),
            args: json!({ "scope": { "ids": resumed } }),
            charge: None,
            until_block: None,
        });
        if !cfg!(test) {
            feed::push(line);
        }
        notify("resume");
    }
    json!({ "resumed": resumed, "resume_n": resume_n })
}

/// Switch these Orders on for a group (`order_players`): a held one resumes,
/// one that is off goes on. Patrol without a guild stays as it is.
pub(crate) fn wake(ids: &[&'static str], by: Actor) {
    if cfg!(test) || ids.is_empty() {
        return;
    }
    let held: Vec<String> = ids.iter().filter(|id| is_held(id)).map(|id| id.to_string()).collect();
    if !held.is_empty() {
        resume(Some(held), by);
    }
    for id in ids.iter().filter(|id| !switch_on(id)) {
        set_switch(id, true, None);
    }
}

/// Undo of [`wake`]: off again.
pub(crate) fn sleep(ids: &[&'static str], by: Actor) {
    if cfg!(test) || ids.is_empty() {
        return;
    }
    let _ = hold(&HoldScope::Ids(ids.iter().map(|s| s.to_string()).collect()), by);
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
    #[serde(skip)]
    pub seat_code: Option<String>,
    pub at_ms: f64,
    pub by: String,
    pub scope: String,
    /// The switch before the hold: a held Order that was on reads `on,
    /// held until you resume` (its switch knob is hollow, not off).
    pub was_on: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct OrderRow {
    pub id: &'static str,
    pub name: &'static str,
    pub group: &'static str,
    /// `industry` · `military` · `system`.
    pub room: &'static str,
    pub scope: String,
    /// `running` · `holding` · `blocked` (lower case, always).
    pub state: &'static str,
    /// [`state_word`]: `running` · `held` · `off` · `blocked`.
    pub word: &'static str,
    /// One lower-case word after `blocked by` (`power`, `raids`, `Raid`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked_by: Option<String>,
    /// The loop's own sentence for why it is blocked (for the Dossier).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked_detail: Option<String>,
    /// r24 I1: on, with nothing to do (`idle · waits: 42g under reserve`):
    /// counted as running, never as blocked.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waits: Option<String>,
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
    } else if has(&[" targets \u{b7} ", "no targets in range"]) {
        // Raid's scan found nothing to send at (`auto_raid::funnel_words`).
        "targets".into()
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

/// r24 I1: a loop's "nothing to do" sentence in the band's wait grammar
/// (`42g under reserve`, `no replicant holds 5g`); `None` = a real block.
/// Pure.
pub fn waits_of(id: &str, reason: &str) -> Option<String> {
    // The leading figure; a sweep's minimum arrives in grams (`5g`).
    let first = |x: &str| x.split_whitespace().next().and_then(|n| n.strip_suffix('g').unwrap_or(n).parse::<f64>().ok());
    let a = crate::mcp::tools::format::format_alpha_whole;
    match id {
        // auto_infuse: `nothing to infuse: balance {b} ualpha ≤ {g} g reserve ({k} ualpha)`
        "infuse" => {
            let r = reason.strip_prefix("nothing to infuse: balance ")?;
            let (b, k) = (first(r)?, first(r.rsplit_once('(')?.1)?);
            let under = (k - b).max(0.0) / 1_000_000.0;
            Some(if under > 0.0 { format!("{} under reserve", a(under)) } else { "at reserve".into() })
        }
        // auto_sweep: `no player is holding {min}g or more with {c}+ charge`
        // auto_sweep at launch: `roster balances are from before launch — waiting for the first live roster sweep`
        // clears itself on the next roster read: a wait, never a block.
        "sweep" if reason.starts_with("roster balances are from before launch") => Some("the first live roster sweep".into()),
        "sweep" => Some(format!("no replicant holds {}", a(first(reason.strip_prefix("no player is holding ")?)?))),
        // delegation: `every virtual player already grants {primary} full control` is done, not blocked.
        "delegation" => reason.starts_with("every virtual player already grants").then(|| "every replicant grants control".to_string()),
        _ => None,
    }
}

/// One row from its inputs. Pure.
pub fn row_of(d: &'static OrderDef, i: &RowInputs) -> OrderRow {
    let waits = if i.hold.is_none() && i.on { i.blocked.as_deref().and_then(|r| waits_of(d.id, r)) } else { None };
    let (state, blocked_by) = if i.hold.is_some() || !i.on {
        ("holding", None)
    } else if waits.is_some() {
        ("running", None)
    } else if let Some(r) = &i.blocked {
        ("blocked", Some(blocked_word(r)))
    } else {
        ("running", None)
    };
    OrderRow {
        id: d.id,
        name: d.name,
        group: d.group.as_str(),
        room: d.room.as_str(),
        scope: i.scope.clone(),
        state,
        word: match state {
            "holding" if i.hold.is_some() => "held",
            "holding" => "off",
            other => other,
        },
        blocked_detail: blocked_by.as_ref().and(i.blocked.clone()),
        blocked_by,
        waits,
        budget: Budget { used: i.used, limit: i.limit, unit: d.unit },
        last_act: i.last_act.clone().map(|(t_ms, words)| LastAct { t_ms, words }),
        set_by: i.set_by.clone().map(|(actor, at_ms)| SetBy { actor, at_ms }).unwrap_or(SetBy { actor: "YOU".into(), at_ms: 0.0 }),
        autonomy: i.autonomy.clone(),
        spends_charge: d.spends_charge,
        on: i.on,
        hold: i.hold.as_ref().map(|h| HoldView { seat_code: h.seat_code.clone(), at_ms: h.at_ms, by: h.by.clone(), scope: h.scope.clone(), was_on: h.was_on }),
    }
}

/// The one state word a row is shown under: `running` · `held` · `off` ·
/// `blocked`. `holding` (the row's `state`) is two things to a player: an
/// Order with a hold on it (`held`: it resumes) and one whose switch is off
/// (`off`). Every surface that names or counts a state uses this word, so
/// the Orders screen and Needs you never disagree. Pure.
pub fn state_word(r: &OrderRow) -> &'static str {
    r.word
}

/// `{running, holding, blocked, held, off}`: `holding` is `held + off`
/// ([`state_word`]). Pure.
pub fn counts(rows: &[OrderRow]) -> Value {
    let n = |s: &str| rows.iter().filter(|r| r.state == s).count();
    let w = |s: &str| rows.iter().filter(|r| state_word(r) == s).count();
    json!({ "running": n("running"), "holding": n("holding"), "blocked": n("blocked"), "held": w("held"), "off": w("off") })
}

/// One room's counts, `{running, holding, blocked, held, off}`, plus `blocked_by` when
/// every blocked Order there names the same cause (the strip's `1 blocked
/// by power`). Pure.
pub fn counts_of(rows: &[OrderRow], room: Room) -> Value {
    let mine: Vec<&OrderRow> = rows.iter().filter(|r| r.room == room.as_str()).collect();
    let n = |s: &str| mine.iter().filter(|r| r.state == s).count();
    let w = |s: &str| mine.iter().filter(|r| state_word(r) == s).count();
    let mut v = json!({ "running": n("running"), "holding": n("holding"), "blocked": n("blocked"), "held": w("held"), "off": w("off") });
    let causes: std::collections::BTreeSet<&str> = mine.iter().filter(|r| r.state == "blocked").filter_map(|r| r.blocked_by.as_deref()).collect();
    let causes: Vec<&str> = causes.into_iter().collect();
    if n("blocked") > 0 && causes.len() == 1 && mine.iter().filter(|r| r.state == "blocked").all(|r| r.blocked_by.is_some()) {
        v["blocked_by"] = json!(causes[0]);
    }
    v
}

/// Every room's counts, keyed by room id. Pure.
pub fn room_counts(rows: &[OrderRow]) -> Value {
    Value::Object(Room::ALL.iter().map(|r| (r.as_str().to_string(), counts_of(rows, *r))).collect())
}

/// The strip's words for one room: `Industry 6 running · 1 blocked by
/// power`, `Military 4 running · 1 holding` (running · holding · blocked).
/// Pure.
pub fn room_words(rows: &[OrderRow], room: Room) -> String {
    let c = counts_of(rows, room);
    let n = |k: &str| c[k].as_u64().unwrap_or(0);
    let mut w = format!("{} {} running", room.name(), n("running"));
    if n("holding") > 0 {
        w.push_str(&format!(" \u{b7} {} holding", n("holding")));
    }
    if n("blocked") > 0 {
        w.push_str(&format!(" \u{b7} {} blocked", n("blocked")));
        if let Some(by) = c["blocked_by"].as_str() {
            w.push_str(&format!(" by {by}"));
        }
    }
    w
}

/// The status strip's Orders words: every room it counts (System is counted
/// in Health). Pure.
pub fn strip_words(rows: &[OrderRow]) -> String {
    Room::ALL.iter().filter(|r| r.on_strip()).map(|r| room_words(rows, *r)).collect::<Vec<_>>().join(" \u{b7} ")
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
    let infuse = auto_infuse::get();
    HashMap::from([
        ("harvest", with_you(auto_harvest::get().include_primary)),
        ("build", with_you(auto_build::get().include_primary)),
        ("defend", plural(defenders, "replicant", "replicants")),
        ("response", format!("{} · {}", with_you(true), mode(&resp_v["autonomy"]))),
        ("raid", format!("{} · {}", plural(raiders, "raider", "raiders"), mode(&raid_v["autonomy"]))),
        ("patrol", if hunted.is_empty() { "no guilds".into() } else { hunted.join(", ") }),
        // Infuse signs for the primary only; with a target it holds that
        // many builds of room (the rule Keep me powered was), else it
        // infuses everything above the reserve.
        ("infuse", if infuse.target_builds > 0 { format!("you \u{b7} {}", plural(infuse.target_builds as usize, "build", "builds")) } else { "you".into() }),
        ("sweep", format!("{} → you", plural(sweepers, "replicant", "replicants"))),
        // A ceiling of 0 is no ceiling (auto_replicate::room_for), never "of 0".
        ("replicate", if rep.ceiling == 0 { format!("{all} \u{b7} no ceiling") } else { format!("{all} of {} ceiling", rep.ceiling) }),
        ("cluster_work", format!("difficulty ≤ {}", crew_work::get().difficulty_threshold)),
        ("cluster_sign", "cluster proofs".into()),
        ("delegation", reps.clone()),
        ("damage_control", "loops · signer · feeds".into()),
        ("rebuild_losses", "Command Ships".into()),
    ])
}


/// The SQL behind [`order_rollup`]: `tx_attempts` since `?1`, rolled up by
/// context head, except that a proof completion keeps its kind
/// (`pow_complete:5-1:build` → `pow_complete::build`), so a build or raid
/// proof counts under Build or Raid, never Harvest (MODEL §1 accounting).
/// The failure outcomes are `telemetry::tx_summary`'s.
const ORDER_ROLLUP_SQL: &str = "SELECT CASE
           WHEN substr(context, 1, 13) = 'pow_complete:' AND instr(substr(context, 14), ':') > 0
             THEN 'pow_complete::' || substr(substr(context, 14), instr(substr(context, 14), ':') + 1)
           WHEN instr(context, ':') > 0 THEN substr(context, 1, instr(context, ':') - 1)
           ELSE context END AS ctx,
         COUNT(*) AS attempts,
         SUM(CASE WHEN outcome='success' THEN 1 ELSE 0 END) AS successes,
         SUM(CASE WHEN outcome IN ('chain_error','timeout','bridge_error','rate_limited','work_failure','block_quota') THEN 1 ELSE 0 END) AS failures,
         SUM(CASE WHEN outcome='skipped' THEN 1 ELSE 0 END) AS skipped
       FROM tx_attempts WHERE ts_ms >= ?1 GROUP BY ctx";

/// [`ORDER_ROLLUP_SQL`] on `conn`: rows shaped like `tx_summary`'s
/// `by_context` (`{context, attempts, successes, failures, skipped}`).
pub fn order_rollup_on(conn: &rusqlite::Connection, since_ms: f64) -> Result<Vec<Value>, String> {
    let mut stmt = conn.prepare(ORDER_ROLLUP_SQL).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since_ms], |r| {
            Ok(json!({
                "context": r.get::<_, String>(0)?,
                "attempts": r.get::<_, i64>(1)?,
                "successes": r.get::<_, i64>(2)?,
                "failures": r.get::<_, i64>(3)?,
                "skipped": r.get::<_, i64>(4)?,
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.map(|r| r.map_err(|e| e.to_string())).collect()
}

/// The last `window_ms` of signing, by Order-attributable context head.
fn order_rollup(window_ms: f64) -> Option<Vec<Value>> {
    let conn = crate::mcp::telemetry::read_conn().ok()?;
    order_rollup_on(&conn, now_millis() - window_ms).ok()
}

/// Signed attempts (refused included) in the last hour, per Order.
pub(crate) fn used_per_order() -> HashMap<&'static str, u64> {
    let mut out: HashMap<&'static str, u64> = HashMap::new();
    let Some(rows) = order_rollup(3_600_000.0) else { return out };
    for row in rows {
        let ctx = row["context"].as_str().unwrap_or("");
        let signed = row["attempts"].as_u64().unwrap_or(0).saturating_sub(row["skipped"].as_u64().unwrap_or(0));
        if let Some(o) = order_of_context(ctx).or_else(|| (ctx == "auto_raid_abort").then(|| def("raid")).flatten()) {
            *out.entry(o.id).or_insert(0) += signed;
        }
    }
    out
}

/// The Orders yield table's hour (K0 part 21, A9): per Order that signed,
/// what it signed, what the chain refused and its cost in transactions,
/// from the `tx_attempts` rollup by context head ([`order_rollup_on`]: a
/// build or raid proof completion counts as Build or Raid). Won α and yield are not
/// recorded per Order yet, so they are absent (the table draws them
/// empty), never 0. `None` when the ledger cannot be read. Pure over the
/// rollup's rows.
pub fn last_hour_of(by_context: &[Value], from_ms: f64, to_ms: f64) -> Value {
    let mut per: BTreeMap<&'static str, (u64, u64, u64)> = BTreeMap::new();
    for row in by_context {
        let ctx = row["context"].as_str().unwrap_or("");
        let Some(o) = order_of_context(ctx).or_else(|| (ctx == "auto_raid_abort").then(|| def("raid")).flatten()) else { continue };
        let n = |k: &str| row[k].as_u64().unwrap_or(0);
        let e = per.entry(o.id).or_insert((0, 0, 0));
        e.0 += n("successes");
        e.1 += n("failures");
        e.2 += n("attempts").saturating_sub(n("skipped"));
    }
    let rows: Vec<Value> = ORDERS
        .iter()
        .filter_map(|d| {
            let (signed, refused, tx) = *per.get(d.id)?;
            (tx > 0).then(|| json!({ "id": d.id, "name": d.name, "signed": signed, "refused": refused, "cost": { "tx": tx } }))
        })
        .collect();
    let sum = |i: usize| per.values().map(|t| [t.0, t.1, t.2][i]).sum::<u64>();
    json!({
        "from_ms": from_ms,
        "to_ms": to_ms,
        "rows": rows,
        "total": { "signed": sum(0), "refused": sum(1), "tx": sum(2) },
    })
}

/// [`last_hour_of`] over the live ledger.
fn last_hour() -> Option<Value> {
    let rows = order_rollup(3_600_000.0)?;
    let now = now_millis();
    Some(last_hour_of(&rows, now - 3_600_000.0, now))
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

/// Each Order that has an hourly limit: `(id, limit, used this hour)`.
pub fn limits() -> Vec<(&'static str, u64, u64)> {
    let (mandates, used) = (crate::mcp::orders::mandates(), used_per_order());
    ORDERS.iter().filter_map(|d| Some((d.id, limit_of(d, &mandates)?, used.get(d.id).copied().unwrap_or(0) as u64))).collect()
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

/// `{orders:[OrderRow], counts:{running, holding, blocked}, rooms:{industry |
/// military | system: {running, holding, blocked, blocked_by?}},
/// signing:{queued, paused}}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_status(app: tauri::AppHandle) -> Result<Value, String> {
    let (orders, hour) = tokio::task::spawn_blocking(|| (rows(), last_hour())).await.map_err(|e| e.to_string())?;
    let counts = counts(&orders);
    let rooms = room_counts(&orders);
    let mut out = json!({
        "orders": orders,
        "counts": counts,
        "rooms": rooms,
        "signing": signing(Some(&app)).await,
        "held": held_ids(),
    });
    // A9: the yield table's hour (absent when the ledger cannot be read).
    if let Some(h) = hour {
        out["last_hour"] = h;
    }
    Ok(out)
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
    fn fourteen_orders_in_three_rooms_in_band_order() {
        assert_eq!(ORDERS.len(), 14, "Keep me powered is Infuse's room rule (B1)");
        let band = |r: Room| in_room(r).map(|o| o.name).collect::<Vec<_>>();
        assert_eq!(band(Room::Industry), ["Harvest", "Build", "Infuse", "Sweep", "Replicate", "Cluster work", "Cluster sign"]);
        assert_eq!(band(Room::Military), ["Defend", "Response", "Raid", "Patrol", "Rebuild losses"]);
        assert_eq!(band(Room::System), ["Delegation", "Damage control"]);
        assert!(Room::Industry.on_strip() && Room::Military.on_strip() && !Room::System.on_strip(), "System is counted in Health");
        let mut ids: Vec<&str> = ORDERS.iter().map(|o| o.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), ORDERS.len());
        // Units as the band prints them (M1, I1).
        let unit = |id: &str| def(id).unwrap().unit;
        assert_eq!(
            ["harvest", "build", "infuse", "sweep", "raid", "patrol", "rebuild_losses", "defend", "response"].map(unit),
            ["proofs/h", "signed/h", "infuses/h", "sends/h", "acts/h", "raids/h", "builds/h", "guards/h", "shots/h"]
        );
        assert_eq!(Room::parse("Military"), Some(Room::Military));
        assert_eq!(Room::parse("system"), Some(Room::System));
        assert_eq!(Room::parse("galaxy"), None);
    }

    #[test]
    fn keep_me_powered_names_infuse_and_an_old_hold_moves_onto_it() {
        assert_eq!(by_name("Keep me powered").map(|d| d.id), Some("infuse"));
        assert_eq!(by_name("keep_powered").map(|d| d.id), Some("infuse"));
        assert!(def("keep_powered").is_none());
        let mut f = HoldFile::default();
        f.held.insert("keep_powered".into(), Hold { seat_code: None, at_ms: 5.0, by: "YOU".into(), scope: "ids".into(), was_on: true, stash: None });
        let m = migrate_holds(f);
        assert_eq!(m.held.keys().collect::<Vec<_>>(), ["infuse"]);
        assert!(m.held["infuse"].was_on && m.held["infuse"].at_ms == 5.0);
        // Infuse already held: its own hold stands.
        let mut f = HoldFile::default();
        f.held.insert("keep_powered".into(), Hold { at_ms: 5.0, ..Default::default() });
        f.held.insert("infuse".into(), Hold { at_ms: 9.0, ..Default::default() });
        assert_eq!(migrate_holds(f).held["infuse"].at_ms, 9.0);
    }

    /// CANON "Orders by room" at 07:13: Replicate blocked by power, Patrol
    /// held by YOU at 06:31, the rest running.
    fn canon_rows() -> Vec<OrderRow> {
        ORDERS
            .iter()
            .map(|d| {
                let mut i = RowInputs { on: true, ..Default::default() };
                if d.id == "replicate" {
                    i.blocked = Some("energy room is 0 (share 1.5 of 1.8KW)".into());
                }
                if d.id == "patrol" {
                    i.on = false;
                    i.hold = Some(Hold { seat_code: None, at_ms: 1.0, by: "YOU".into(), scope: "ids".into(), was_on: true, stash: Some(json!(["0-9"])) });
                }
                row_of(d, &i)
            })
            .collect()
    }

    /// r24 I1: Infuse under its reserve and Sweep with no replicant at its
    /// minimum are idle, not blocked: they wait and count as running.
    #[test]
    fn infuse_under_its_reserve_and_an_empty_sweep_wait_and_count_as_running() {
        assert_eq!(waits_of("infuse", "nothing to infuse: balance 4820000000 ualpha \u{2264} 4862 g reserve (4862000000 ualpha)").as_deref(), Some("42g under reserve"));
        assert_eq!(waits_of("infuse", "nothing to infuse: balance 5 ualpha \u{2264} 5 g reserve (5 ualpha)").as_deref(), Some("at reserve"));
        assert_eq!(waits_of("sweep", "no player is holding 5g or more with 8+ charge").as_deref(), Some("no replicant holds 5g"));
        assert_eq!(waits_of("sweep", "roster balances are from before launch \u{2014} waiting for the first live roster sweep").as_deref(), Some("the first live roster sweep"), "a state that clears itself waits");
        assert_eq!(waits_of("sweep", "bank send refused"), None);
        assert_eq!(waits_of("infuse", "no reactor would raise power"), None, "a real block stays a block");
        assert_eq!(waits_of("replicate", "nothing to infuse: balance 1 ualpha"), None, "only Infuse, Sweep and Delegation wait");
        assert_eq!(waits_of("delegation", "every virtual player already grants 1-194 full control").as_deref(), Some("every replicant grants control"), "done is not blocked");
        assert_eq!(waits_of("delegation", "no signer for 1-300"), None);
        let mut rows = canon_rows();
        for r in rows.iter_mut() {
            let d = ORDERS.iter().find(|d| d.id == r.id).unwrap();
            let reason = match r.id {
                "infuse" => "nothing to infuse: balance 4820000000 ualpha \u{2264} 4862 g reserve (4862000000 ualpha)",
                "sweep" => "no player is holding 5g or more with 8+ charge",
                _ => continue,
            };
            *r = row_of(d, &RowInputs { on: true, blocked: Some(reason.into()), ..Default::default() });
        }
        let inf = rows.iter().find(|r| r.id == "infuse").unwrap();
        assert_eq!((inf.state, inf.blocked_by.as_deref(), inf.waits.as_deref()), ("running", None, Some("42g under reserve")));
        let sw = rows.iter().find(|r| r.id == "sweep").unwrap();
        assert_eq!((sw.state, sw.waits.as_deref()), ("running", Some("no replicant holds 5g")));
        assert_eq!(serde_json::to_value(sw).unwrap()["waits"], json!("no replicant holds 5g"));
        assert!(serde_json::to_value(rows.iter().find(|r| r.id == "build").unwrap()).unwrap().get("waits").is_none());
        assert_eq!(strip_words(&rows), "Industry 6 running \u{b7} 1 blocked by power \u{b7} Military 4 running \u{b7} 1 holding");
        // A held Infuse holds; it does not wait.
        let held = row_of(ORDERS.iter().find(|d| d.id == "infuse").unwrap(), &RowInputs { on: false, blocked: Some("nothing to infuse: balance 1 ualpha \u{2264} 5 g reserve (5000000 ualpha)".into()), ..Default::default() });
        assert_eq!((held.state, held.waits), ("holding", None));
    }

    #[test]
    fn counts_per_room_and_the_strip_words_on_the_canon_fixture() {
        let rows = canon_rows();
        assert_eq!(counts_of(&rows, Room::Industry), json!({"running": 6, "holding": 0, "blocked": 1, "held": 0, "off": 0, "blocked_by": "power"}));
        assert_eq!(counts_of(&rows, Room::Military), json!({"running": 4, "holding": 1, "blocked": 0, "held": 1, "off": 0}));
        assert_eq!(counts_of(&rows, Room::System), json!({"running": 2, "holding": 0, "blocked": 0, "held": 0, "off": 0}));
        assert_eq!(strip_words(&rows), "Industry 6 running \u{b7} 1 blocked by power \u{b7} Military 4 running \u{b7} 1 holding");
        let rc = room_counts(&rows);
        assert_eq!(rc.as_object().unwrap().keys().collect::<Vec<_>>(), ["industry", "military", "system"]);
        // Every row names its room; the held Patrol keeps `was_on`.
        let patrol = rows.iter().find(|r| r.id == "patrol").unwrap();
        assert_eq!((patrol.room, patrol.state), ("military", "holding"));
        assert!(patrol.hold.as_ref().unwrap().was_on);
        let v = serde_json::to_value(patrol).unwrap();
        assert_eq!(v["room"], "military");
        assert_eq!(v["hold"]["was_on"], true);
        // Two different causes name none.
        let mut two = rows.clone();
        let h = two.iter_mut().find(|r| r.id == "harvest").unwrap();
        h.state = "blocked";
        h.blocked_by = Some("charge".into());
        assert_eq!(room_words(&two, Room::Industry), "Industry 5 running \u{b7} 2 blocked");
    }

    #[test]
    fn patrol_stash_takes_a_guild_only_while_patrol_is_held_and_resume_restores_it() {
        let _l = test_lock();
        holds().held.remove("patrol");
        assert!(!stash_patrol_guild("0-1", true), "not held: the caller writes the hunt list");
        assert_eq!(patrol_stash(), None);
        // Held with an empty hunt list: nothing to restore yet.
        holds().held.insert("patrol".into(), Hold { seat_code: None, at_ms: 1.0, by: "YOU".into(), scope: "ids".into(), was_on: false, stash: None });
        assert_eq!(patrol_stash(), Some(vec![]));
        assert!(stash_patrol_guild("0-1", true));
        assert!(stash_patrol_guild("0-11", true));
        assert!(stash_patrol_guild("0-1", true), "twice is once");
        assert_eq!(patrol_stash(), Some(vec!["0-1".to_string(), "0-11".to_string()]));
        assert!(holds().held["patrol"].was_on, "a stash with guilds turns Patrol on at Resume");
        assert!(stash_patrol_guild("0-1", false));
        assert_eq!(patrol_stash(), Some(vec!["0-11".to_string()]), "exact ids: removing 0-1 keeps 0-11");
        assert!(stash_patrol_guild("0-11", false));
        assert!(!holds().held["patrol"].was_on);
        assert_eq!(holds().held["patrol"].stash, None);
        holds().held.remove("patrol");
        // Resume joins the stash with whatever the live list holds.
        assert_eq!(join_guilds(&["0-7".into()], &["0-1".into(), "0-7".into()]), vec!["0-7".to_string(), "0-1".to_string()]);
    }

    #[test]
    fn a_rival_set_while_patrol_is_held_goes_into_the_stash_first() {
        // r24 B7: Set standing → Rival while Patrol is held writes the hold's
        // stash (first), never the live hunt list; leaving Rival takes it out.
        use crate::mcp::auto_raid::{hunt_first, stop_hunting, HuntWrite};
        let _l = test_lock();
        holds().held.insert("patrol".into(), Hold { seat_code: None, at_ms: 1.0, by: "YOU".into(), scope: "ids".into(), was_on: true, stash: Some(json!(["0-9"])) });
        assert_eq!(hunt_first("0-8"), HuntWrite::Held);
        assert_eq!(patrol_stash(), Some(vec!["0-8".to_string(), "0-9".to_string()]), "a Rival leads the restored list");
        assert_eq!(stop_hunting("0-8"), HuntWrite::Held);
        assert_eq!(patrol_stash(), Some(vec!["0-9".to_string()]));
        holds().held.remove("patrol");
    }

    #[test]
    fn rebuild_losses_starts_as_build_or_response_was() {
        assert!(rebuild_losses_first_switch(false, true, false), "Build's walk rebuilt Command Ships");
        assert!(rebuild_losses_first_switch(false, false, true), "Response's triage did too");
        assert!(rebuild_losses_first_switch(true, false, false));
        assert!(!rebuild_losses_first_switch(false, false, false));
    }

    #[test]
    fn holding_build_never_holds_the_rebuild_and_holding_rebuild_losses_does() {
        let _l = test_lock();
        let pid = crate::mcp::types::PlayerId::parse("1-4302").unwrap();
        let ctx = crate::mcp::auto_build::rebuild_context(&pid);
        assert_eq!(order_of_context(ctx.as_str()).map(|o| o.id), Some("rebuild_losses"));
        let build = json!({"playerId": "1-4302", "structTypeId": 1, "operatingAmbit": 2, "slot": 0});
        holds().held.insert("build".into(), Hold::default());
        assert!(held_refusal(ctx.as_str(), "/structs.structs.MsgStructBuildInitiate", &build).is_none(), "Build held: the rebuild still signs");
        holds().held.remove("build");
        holds().held.insert("rebuild_losses".into(), Hold::default());
        let w = held_refusal(ctx.as_str(), "/structs.structs.MsgStructBuildInitiate", &build).expect("held");
        assert!(w.ends_with("not sent \u{b7} Order Rebuild losses holding"), "{w}");
        assert!(!rebuild_losses_on(), "a held Order does not rebuild");
        holds().held.remove("rebuild_losses");
        // The walk's line is Rebuild losses', on the player.
        let l = crate::mcp::auto_build::rebuild_line("1-4302", "land", 0);
        assert_eq!(l.order.as_deref(), Some("Rebuild losses"));
        assert_eq!(l.words, "rebuild started \u{b7} 1-4302's Command Ship \u{b7} fleet land slot 0");
    }

    #[test]
    fn the_rollup_files_build_and_raid_proofs_under_their_own_orders() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::mcp::telemetry::TEST_SCHEMA).unwrap();
        let put = |ctx: &str, outcome: &str| {
            conn.execute(
                "INSERT INTO tx_attempts (ts_ms, context, action, outcome) VALUES (?1, ?2, 'x', ?3)",
                rusqlite::params![100.0, ctx, outcome],
            )
            .unwrap();
        };
        put("pow_complete:5-1:mine", "success");
        put("pow_complete:5-2:refine", "success");
        put("pow_complete:5-3:build", "success");
        put("pow_complete:5-4:build", "chain_error");
        put("pow_complete:9-4219:raid", "success");
        put("pow_complete:5-5", "success");
        put("auto_build:1-9", "success");
        put("cmd_rebuild:1-9", "success");
        let rows = order_rollup_on(&conn, 0.0).unwrap();
        let h = last_hour_of(&rows, 0.0, 1.0);
        let by: BTreeMap<&str, (u64, u64)> = h["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| (r["id"].as_str().unwrap(), (r["signed"].as_u64().unwrap(), r["refused"].as_u64().unwrap())))
            .collect();
        assert_eq!(by["harvest"], (3, 0), "mine, refine and a row from before the kind");
        assert_eq!(by["build"], (2, 1), "two build proofs and the walk's build");
        assert_eq!(by["raid"], (1, 0));
        assert_eq!(by["rebuild_losses"], (1, 0));
    }

    #[test]
    fn scopes_parse_and_name_orders_by_id_or_name() {
        assert_eq!(HoldScope::parse(&json!("stand_down")).unwrap(), HoldScope::StandDown);
        assert_eq!(HoldScope::parse(&json!("all")).unwrap(), HoldScope::All);
        assert_eq!(
            HoldScope::parse(&json!({"ids": ["raid", "Keep me powered", "raid"]})).unwrap().ids(),
            vec!["infuse".to_string(), "raid".to_string()],
            "list order; Keep me powered is Infuse"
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
        i.blocked = Some("energy room is 0 (share 1.5 of 1.8KW)".into());
        let r = row_of(d, &i);
        assert_eq!((r.state, r.blocked_by.as_deref()), ("blocked", Some("power")));
        i.hold = Some(Hold::default());
        let r = row_of(d, &i);
        assert_eq!((r.state, r.blocked_by.as_deref()), ("holding", None));
        assert!(r.hold.is_some());
        assert_eq!(r.word, "held", "a hold is HELD: it resumes");
        let off = RowInputs { on: false, ..Default::default() };
        assert_eq!(row_of(d, &off).state, "holding", "a switched-off Order counts as holding");
        assert_eq!(row_of(d, &off).word, "off", "a switch that is off is OFF, never HELD (W2)");
        assert_eq!(serde_json::to_value(row_of(d, &off)).unwrap()["word"], "off");
        assert_eq!(row_of(d, &RowInputs { on: true, ..Default::default() }).word, "running");
        // The scan's own line (auto_raid::funnel_words) is filed under one word.
        assert_eq!(blocked_word("400 targets \u{b7} 354 too little ore \u{b7} 46 under score 35"), "targets");
        assert_eq!(blocked_word("no targets in range this scan"), "targets");
        assert_eq!(blocked_word("at the cap: 3 raids in flight, max 2"), "raids");
        let rows = vec![row_of(d, &RowInputs { on: true, ..Default::default() }), row_of(d, &off)];
        assert_eq!(counts(&rows), json!({"running": 1, "holding": 1, "blocked": 0, "held": 0, "off": 1}));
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
        assert_eq!(v["room"], "military");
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

    // A9: the Orders yield table reads `last_hour` from the ledger's rollup.
    #[test]
    fn the_last_hour_counts_each_order_that_signed_and_invents_no_yield() {
        let by = vec![
            json!({ "context": "auto_harvest", "attempts": 40, "successes": 38, "failures": 1, "skipped": 1 }),
            json!({ "context": "auto_build", "attempts": 9, "successes": 8, "failures": 1, "skipped": 0 }),
            json!({ "context": "auto_raid_abort", "attempts": 1, "successes": 1, "failures": 0, "skipped": 0 }),
            json!({ "context": "auto_raid_siege", "attempts": 3, "successes": 3, "failures": 0, "skipped": 0 }),
            json!({ "context": "board", "attempts": 5, "successes": 5, "failures": 0, "skipped": 0 }),
            json!({ "context": "auto_sweep", "attempts": 2, "successes": 0, "failures": 0, "skipped": 2 }),
        ];
        let h = last_hour_of(&by, 1.0, 2.0);
        let rows = h["rows"].as_array().unwrap();
        let ids: Vec<&str> = rows.iter().map(|r| r["id"].as_str().unwrap()).collect();
        assert_eq!(ids, ["harvest", "build", "raid"], "list order; a window's acts and an all-skipped Order have no row");
        assert_eq!(rows[2]["signed"], 4, "the abort counts as Raid's");
        assert_eq!((rows[0]["signed"].as_u64(), rows[0]["refused"].as_u64(), rows[0]["cost"]["tx"].as_u64()), (Some(38), Some(1), Some(39)));
        assert!(rows.iter().all(|r| r.get("yield").is_none() && r.get("won").is_none()), "no α per Order is recorded: absent, never 0");
        assert_eq!(h["total"], json!({ "signed": 50, "refused": 2, "tx": 52 }));
        assert_eq!((h["from_ms"].as_f64(), h["to_ms"].as_f64()), (Some(1.0), Some(2.0)));
    }
}
