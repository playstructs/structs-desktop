//! Needs you: the one source of rows that wait on the player (DESIGN §3a).
//! One row = one act; Sitrep's card, ⌘K's empty state, the rail badge and
//! the HUD keycap all count these rows, so they all read this.
//!
//! Sources (each a pure function over plain inputs, gathered here):
//! * **Raid on us** — a planet of ours under a watched raid
//!   (`auto_response::watched_raids`); when Response is on `advise`, its
//!   first shot is the row's plan.
//! * **Advise plans** — Response (`advise`) outside a watched raid, and
//!   Raid (`advise`): each loop's recommendation lands as a row instead of a
//!   signature (N7).
//! * **Command Ship unguarded after a raid** — the primary's Command Ship
//!   with no defender, raided in the last day, and a hull of its own there
//!   that can guard it (Defend signs for replicants only, N8).
//! * **Power ≥ 90%** — from the synced game state; the plan infuses to 85%.
//! * **Join requests** — pending requests to every guild where one of our
//!   identities holds Admit (`guild_membership::pending_by_held_guild`, the
//!   rights reader; refreshed every two minutes). Each row's plan carries
//!   `guild`, so the Approve Ticket signs as that identity.
//! * **Substation with dark members** — a substation one of our players is
//!   on whose share leaves members dark (the snapshot's grid).
//! * **The agent asks** — a question the agent or an ask-mode policy waits
//!   on (`ui_bridge` prompts); answered in its Ticket, gone when it times out.
//!
//! Recomputed on a 15 s cadence and whenever a source nudges (a GRASS raid
//! or membership frame, an advise plan, a landed transaction); a change in
//! the rows sends `AppEvent::NeedsYouChanged { count }`.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, OnceLock};

use crate::hasher::types::now_millis;
use crate::mcp::feed::{name_of, Ref};

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Charge {
    pub owner: String,
    pub from: u64,
    pub to: u64,
}

/// The row's one act. `key`: `enter` signs an act an Undo returns, `cmd-enter`
/// one no Undo returns, `open` opens its Ticket (a choice is left).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Plan {
    pub label: String,
    pub act: String,
    pub args: Value,
    pub key: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub charge: Option<Charge>,
}

/// The room that answers a row (its rail badge): Now · Industry · Military
/// · Guilds & Galaxy · System (MODEL option B; CANON: badges 0/1/1/2/0).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Room {
    Now,
    Industry,
    Military,
    Galaxy,
    System,
}

/// What a row is, named by its source (never read back out of its key).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NeedKind {
    /// A watched raid on a planet of ours.
    RaidOnUs,
    /// Response's advise plan outside a watched raid.
    Response,
    /// The primary's Command Ship, raided and unguarded.
    Unguarded,
    /// Raid's advise recommendation.
    RaidAdvise,
    /// A question the agent or an ask-mode policy waits on.
    Agent,
    /// Join requests to a guild we hold.
    Join,
    /// A substation of ours with dark members.
    Dark,
    /// r24 G2: a guild rally (guild_command.rs): every member gets it.
    Rally,
    /// r24 G10: a War plan published to the guild, with settings to adopt.
    WarPlan,
    /// An invitation to a guild to answer, or one of ours that could not be carried out.
    Invite,
    // E (app round 5): the needs a loss or a deadline raises.
    /// A rental of ours ends within the hour: its allocation, and the power it feeds, go with it.
    RentEnding,
    /// The primary draws more than it has.
    OverPower,
    /// Structs of the primary's that went off while its power was full.
    WentOff,
    /// The primary's Command Ship is offline (its planet is open) or none is left.
    CmdShipDown,
    /// Structs of the primary's destroyed while Rebuild losses is off.
    StructsLost,
    /// The primary's planet has no ore left to mine.
    Drained,
    /// A reactor the primary infused is jailed: its infusion makes no power.
    ReactorJailed,
    /// An invitation to the primary made outside this app (on the chain by anyone).
    ChainInvite,
    /// A guild-mate asked for power.
    PowerAsk,
}

impl NeedKind {
    /// The room that answers it.
    pub fn room(self) -> Room {
        match self {
            NeedKind::RaidOnUs | NeedKind::Response | NeedKind::Unguarded | NeedKind::RaidAdvise => Room::Military,
            // C1:2m / 4a: the rally and the War plan are counted in Military.
            NeedKind::Rally | NeedKind::WarPlan => Room::Military,
            NeedKind::Dark => Room::Industry,
            NeedKind::Join | NeedKind::Invite => Room::Galaxy,
            NeedKind::Agent => Room::Now,
            // E (app round 5)
            NeedKind::RentEnding | NeedKind::OverPower | NeedKind::WentOff | NeedKind::Drained | NeedKind::ReactorJailed | NeedKind::PowerAsk => Room::Industry,
            NeedKind::CmdShipDown | NeedKind::StructsLost => Room::Military,
            NeedKind::ChainInvite => Room::Galaxy,
        }
    }
    /// Its routing row (B14:3). `None`: always shown, no row can hide it.
    pub fn route(self) -> Option<&'static str> {
        match self {
            NeedKind::RaidOnUs | NeedKind::Response => Some("raid_on_us"),
            NeedKind::Unguarded => Some("struct_unguarded"),
            NeedKind::Join => Some("join_request"),
            NeedKind::Dark => Some("member_offline"),
            // Its infusion makes nothing from that block, and the routes it fed fall.
            NeedKind::ReactorJailed => Some("reactor_jailed"),
            NeedKind::RaidAdvise | NeedKind::Agent | NeedKind::Rally | NeedKind::WarPlan | NeedKind::Invite => None,
            // E (app round 5): always shown.
            NeedKind::RentEnding | NeedKind::OverPower | NeedKind::WentOff | NeedKind::CmdShipDown | NeedKind::StructsLost
            | NeedKind::Drained | NeedKind::ChainInvite | NeedKind::PowerAsk => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeedRow {
    pub key: String,
    pub kind: NeedKind,
    /// The room that answers it (`kind.room()`), for the rail badge.
    pub room: Room,
    pub subject: Ref,
    pub title: String,
    pub reason: String,
    pub plan: Plan,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub since_ms: Option<f64>,
}

/// The battery a plan prints: `charge Vesk 5 → 0` (§2c).
fn battery(owner: &str, have: u64) -> Charge {
    Charge { owner: owner.to_string(), from: have.min(5), to: 0 }
}

fn charge_words(c: &Charge) -> String {
    format!("charge {} {} → {}", c.owner, c.from, c.to)
}

/// mW → the game's power ladder (`14.7MW`, `1.5KW`).
fn kw(mw: f64) -> String {
    crate::mcp::tools::format::format_power(mw)
}

/// WHOLE Alpha (grams) → a gram reading (`42g`, `17.01kg`); the unit carries the Alpha.
fn alpha(g: f64) -> String {
    crate::mcp::tools::format::format_alpha_whole(g)
}

// ── Advise plans (N7) ────────────────────────────────────────────────────────

/// Response's first shot while it advises.
#[derive(Clone, Debug, PartialEq)]
pub struct ShotPlan {
    pub planet: String,
    pub target: String,
    pub target_label: String,
    pub target_hp: f64,
    pub shooter: String,
    pub shooter_type: Option<String>,
    /// Player id of the shooter's owner (`None` = the primary).
    pub player: Option<String>,
    pub owner_name: String,
    pub weapon: String,
    pub damage: f64,
    pub have: u64,
    pub at_ms: f64,
}

/// Raid's recommended target while it advises.
#[derive(Clone, Debug, PartialEq)]
pub struct RaidPlan {
    pub planet: String,
    pub owner_name: String,
    pub ore: f64,
    pub why: String,
    pub at_ms: f64,
}

const SHOT_TTL_MS: f64 = 4.0 * 60_000.0;
const RAID_TTL_MS: f64 = 15.0 * 60_000.0;

static SHOTS: LazyLock<Mutex<HashMap<String, ShotPlan>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static RAIDS: LazyLock<Mutex<HashMap<String, RaidPlan>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Response computed a plan and, on `advise`, signed nothing.
pub fn note_response_advise(plan: ShotPlan) {
    if let Ok(mut m) = SHOTS.lock() {
        m.insert(plan.planet.clone(), plan);
    }
    nudge();
}

/// Raid picked a target and, on `advise`, sent nothing.
pub fn note_raid_advise(plan: RaidPlan) {
    if let Ok(mut m) = RAIDS.lock() {
        m.clear(); // one recommendation at a time: the newest
        m.insert(plan.planet.clone(), plan);
    }
    nudge();
}

fn live_shots(now: f64) -> HashMap<String, ShotPlan> {
    SHOTS
        .lock()
        .map(|mut m| {
            m.retain(|_, p| now - p.at_ms < SHOT_TTL_MS);
            m.clone()
        })
        .unwrap_or_default()
}

fn live_raids(now: f64) -> Vec<RaidPlan> {
    RAIDS
        .lock()
        .map(|mut m| {
            m.retain(|_, p| now - p.at_ms < RAID_TTL_MS);
            m.values().cloned().collect()
        })
        .unwrap_or_default()
}

fn shot_plan(p: &ShotPlan) -> Plan {
    let c = battery(&p.owner_name, p.have);
    let after = (p.target_hp - p.damage).max(0.0);
    let shooter = match &p.shooter_type {
        Some(t) => format!("{t} {}", p.shooter),
        None => p.shooter.clone(),
    };
    Plan {
        label: format!(
            "Attack {} · {shooter} · HP {} → {} · {}",
            p.target_label,
            p.target_hp.round() as i64,
            after.round() as i64,
            charge_words(&c)
        ),
        act: "attack".into(),
        args: json!({
            "player": p.player.clone().unwrap_or_else(|| "primary".into()),
            "attacker_id": p.shooter,
            "target_id": p.target,
            "weapon": p.weapon,
        }),
        key: "cmd-enter",
        charge: Some(c),
    }
}

// ── Pure row builders ────────────────────────────────────────────────────────

/// A watched raid on one of our planets.
pub struct RaidOnUs {
    pub planet: String,
    pub raider_name: Option<String>,
    pub shield: Option<u64>,
    pub since_ms: Option<f64>,
}

pub fn raid_on_us_rows(raids: &[RaidOnUs], shots: &HashMap<String, ShotPlan>) -> Vec<NeedRow> {
    raids
        .iter()
        .map(|r| {
            let mut reason = Vec::new();
            if let Some(n) = &r.raider_name {
                reason.push(format!("{n} at {}", r.planet));
            }
            if let Some(s) = r.shield {
                reason.push(format!("shield {s}"));
            }
            let plan = match shots.get(&r.planet) {
                Some(p) => {
                    reason.push("Response on advise".into());
                    shot_plan(p)
                }
                None => Plan {
                    label: format!("Map {}", r.planet),
                    act: "map".into(),
                    args: json!({ "planet_id": r.planet }),
                    key: "open",
                    charge: None,
                },
            };
            let title = format!("Raid on us · {}", r.planet);
            NeedRow {
                key: format!("raid-on-us:{}", r.planet),
                kind: NeedKind::RaidOnUs,
                room: NeedKind::RaidOnUs.room(),
                subject: Ref::new("raid", &r.planet, Some(title.clone())),
                title,
                reason: if reason.is_empty() { "raid live".into() } else { reason.join(" · ") },
                plan,
                since_ms: r.since_ms,
            }
        })
        .collect()
}

/// Response advise plans for planets no raid row already covers.
pub fn response_rows(shots: &HashMap<String, ShotPlan>, covered: &[String]) -> Vec<NeedRow> {
    let mut v: Vec<&ShotPlan> = shots.values().filter(|p| !covered.contains(&p.planet)).collect();
    v.sort_by(|a, b| b.at_ms.total_cmp(&a.at_ms));
    v.into_iter()
        .map(|p| {
            let title = format!("{} · {}", p.target_label, p.planet);
            NeedRow {
                key: format!("response:{}", p.planet),
                kind: NeedKind::Response,
                room: NeedKind::Response.room(),
                subject: Ref::new("planet", &p.planet, None),
                title,
                reason: format!("under attack at {} · Response on advise", p.planet),
                plan: shot_plan(p),
                since_ms: Some(p.at_ms),
            }
        })
        .collect()
}

pub fn raid_advise_rows(plans: &[RaidPlan]) -> Vec<NeedRow> {
    plans
        .iter()
        .map(|p| {
            let title = format!("Raid · {}", p.planet);
            let mut reason = vec![p.owner_name.clone(), format!("{} ore", p.ore.round() as i64)];
            if !p.why.trim().is_empty() {
                reason.push(p.why.trim().to_string());
            }
            NeedRow {
                key: format!("raid:{}", p.planet),
                kind: NeedKind::RaidAdvise,
                room: NeedKind::RaidAdvise.room(),
                subject: Ref::new("raid", &p.planet, Some(title.clone())),
                title,
                reason: reason.into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · "),
                plan: Plan {
                    label: format!("Raid {}", p.planet),
                    act: "raid".into(),
                    args: json!({ "planet_id": p.planet }),
                    key: "open",
                    charge: None,
                },
                since_ms: Some(p.at_ms),
            }
        })
        .collect()
}

/// A Command Ship of the primary's and what could guard it.
#[derive(Clone, Debug, Default)]
pub struct CmdShip {
    pub id: String,
    pub owner: String,
    pub owner_name: String,
    pub hp: Option<u64>,
    pub max_hp: Option<u64>,
    pub defenders: usize,
    pub planet: Option<String>,
    /// Raided in the last day: the raider's name when known.
    pub raided_by: Option<Option<String>>,
    /// Hulls of the owner's at the same place that may guard: (id, type, online).
    pub guards: Vec<(String, Option<String>, bool)>,
    pub have: u64,
    pub since_ms: Option<f64>,
}

pub fn unguarded_rows(ships: &[CmdShip]) -> Vec<NeedRow> {
    let mut out = Vec::new();
    for s in ships {
        if s.defenders > 0 || s.raided_by.is_none() {
            continue;
        }
        let Some(guard) = s.guards.iter().find(|g| g.2).or_else(|| s.guards.first()) else { continue };
        let gname = match &guard.1 {
            Some(t) => format!("{t} {}", guard.0),
            None => guard.0.clone(),
        };
        let mut reason = vec!["unguarded".to_string()];
        if let (Some(hp), Some(max)) = (s.hp, s.max_hp) {
            reason.push(format!("HP {hp} of {max}"));
        }
        if let (Some(Some(who)), Some(p)) = (&s.raided_by, &s.planet) {
            reason.push(format!("{who} can hit {p}"));
        }
        reason.push(if guard.2 { format!("{gname} ready") } else { format!("{gname} offline") });
        let c = battery(&s.owner_name, s.have);
        let plan = if guard.2 {
            Plan {
                label: format!("Guard {} with {} · {}", s.id, guard.0, charge_words(&c)),
                act: "defend".into(),
                args: json!({ "player": s.owner, "defender_id": guard.0, "protected_id": s.id }),
                key: "enter",
                charge: Some(c),
            }
        } else {
            // Two acts (activate, then guard): a choice is left, so a Ticket.
            Plan {
                label: format!("Activate {}, then Guard", guard.0),
                act: "defend".into(),
                args: json!({ "player": s.owner, "defender_id": guard.0, "protected_id": s.id, "activate": true }),
                key: "open",
                charge: Some(c),
            }
        };
        let title = format!("Command Ship · {}", s.id);
        out.push(NeedRow {
            key: format!("unguarded:{}", s.id),
            kind: NeedKind::Unguarded,
            room: NeedKind::Unguarded.room(),
            subject: Ref { kind: "struct".into(), id: s.id.clone(), label: Some(title.clone()), type_name: Some("Command Ship".into()), slot: None, owner: Some(s.owner.clone()) },
            title,
            reason: reason.join(" · "),
            plan,
            since_ms: s.since_ms,
        });
    }
    out
}

/// The primary's power: draw and supply from the synced game state
/// (milliwatts), the wallet as the slow read last found it and the reserve
/// Infuse keeps (grams of α).
pub struct Power {
    pub player: String,
    pub name: String,
    pub draw_mw: f64,
    pub supply_mw: f64,
    pub wallet_g: Option<f64>,
    pub reserve_g: f64,
}

/// A line under the lists that waits on nobody: never a row, never counted
/// in Needs you, a badge or the HUD (CANON sign-off polish: the Power
/// trouble). It names its object's owner and opens its room.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StatusLine {
    pub key: String,
    pub room: Room,
    pub subject: Ref,
    pub title: String,
    pub words: String,
    pub door: crate::mcp::feed::Door,
}

/// Power at 90% used or more: `92% used · 42g under reserve` (or
/// `· 1.5 kW free` when the wallet is above the reserve or unread), the
/// owner's face, `Power ›`, no plan: nothing is infused from the reserve,
/// and a rent is offered only where it would clear the shortfall (B13).
pub fn power_status(p: &Power) -> Option<StatusLine> {
    if p.supply_mw <= 0.0 || p.player.is_empty() {
        return None;
    }
    let used = p.draw_mw / p.supply_mw;
    if used < 0.90 {
        return None;
    }
    let pct = (used * 100.0).round() as i64;
    let under = p.wallet_g.map(|w| p.reserve_g - w).filter(|u| *u > 0.0);
    let words = match under {
        Some(u) => format!("{pct}% used · {} under reserve", alpha(u.ceil())),
        None => format!("{pct}% used · {} free", kw((p.supply_mw - p.draw_mw).max(0.0))),
    };
    Some(StatusLine {
        key: format!("power:{}", p.player),
        room: Room::Industry,
        subject: Ref::new("player", &p.player, Some(p.name.clone())),
        title: format!("Power · {} · {}", p.name, p.player),
        words,
        door: crate::mcp::feed::Door::section("power", "Power"),
    })
}

/// Pending join requests to one guild we hold, and who may answer them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct GuildAsks {
    pub guild: String,
    pub guild_name: String,
    /// The identity the rights reader found holding Admit there (the
    /// primary, or a founder): the Approve Ticket's signer.
    pub held_by: String,
    pub substation: String,
    /// (player id, name, first seen ms).
    pub asks: Vec<(String, String, Option<f64>)>,
}

/// One row per guild with asks (each its own Approve), in the order the
/// guilds are held: the primary's own guild first, then the founders'.
pub fn join_rows(guilds: &[GuildAsks]) -> Vec<NeedRow> {
    let rows: Vec<NeedRow> = guilds
        .iter()
        .filter_map(|g| {
            let mut r = join_row(&g.guild, &g.asks, &g.substation)?;
            if !g.guild_name.is_empty() {
                r.reason = format!("{} {}", r.reason, g.guild_name);
            }
            if !g.held_by.is_empty() {
                r.plan.args["held_by"] = json!(g.held_by);
            }
            Some(r)
        })
        .collect();
    rows
}

/// Pure: the Approve rows' inputs from the guilds we answer for
/// (`guild_membership::pending_by_held_guild`, the one read): each guild with
/// requests, its signer's player as `held_by`, its substation the first
/// request's own, else the guild's entry substation.
pub fn guild_asks(held: &[crate::mcp::guild_membership::HeldRequests], name: impl Fn(&str) -> String) -> Vec<GuildAsks> {
    held.iter()
        .filter(|h| !h.requests.is_empty())
        .map(|h| GuildAsks {
            guild: h.guild.guild_id.clone(),
            guild_name: h.guild.name.clone(),
            held_by: h.guild.signer.player_id().to_string(),
            substation: h.requests.iter().map(|a| a.substation.clone()).find(|s| !s.is_empty()).unwrap_or_else(|| h.policy.entry_substation.clone()),
            asks: h.requests.iter().map(|a| (a.player.clone(), name(&a.player), None)).collect(),
        })
        .collect()
}

/// Pending join requests to our guild (one row however many: one Approve).
pub fn join_row(guild: &str, asks: &[(String, String, Option<f64>)], substation: &str) -> Option<NeedRow> {
    if asks.is_empty() {
        return None;
    }
    let names: Vec<&str> = asks.iter().map(|a| a.1.as_str()).collect();
    let n = asks.len();
    let (title, subject) = if n == 1 {
        (format!("{} · {}", asks[0].1, asks[0].0), Ref::new("player", &asks[0].0, Some(asks[0].1.clone())))
    } else {
        (format!("{} · {n} ask to join", names.join(", ")), Ref::new("guild", guild, None))
    };
    let at = if substation.is_empty() { String::new() } else { format!(" · {substation}") };
    Some(NeedRow {
        key: format!("join:{guild}"),
        kind: NeedKind::Join,
        room: NeedKind::Join.room(),
        subject,
        title,
        reason: if n == 1 { "asks to join".into() } else { "ask to join".into() },
        plan: Plan {
            label: if n == 1 { format!("Approve{at}") } else { format!("Approve {n}{at}") },
            act: "approve".into(),
            // C4: `guild` names whose Approve this is; the Ticket resolves
            // the signer for that guild (its founder, when a founder answers).
            args: json!({
                "guild": guild,
                "guild_id": guild,
                "player_ids": asks.iter().map(|a| a.0.clone()).collect::<Vec<_>>(),
                "substation_id": substation,
            }),
            key: "open",
            charge: None,
        },
        since_ms: asks.iter().filter_map(|a| a.2).reduce(f64::min),
    })
}

/// A substation one of ours is on, and who on it is dark.
#[derive(Clone, Debug, Default)]
pub struct DarkSub {
    pub id: String,
    pub share_mw: f64,
    pub dark_named: Vec<String>,
    pub dark_replicants: usize,
    /// The share every dark member needs (the largest gap's).
    pub need_mw: f64,
    pub connections: u64,
    /// How many of the dark are OURS: the primary or a registered virtual
    /// player (the replicants are counted here too, the primary only here).
    pub dark_ours: usize,
    /// Every dark player on it: (id, the name the app knows or empty, ours).
    /// The row carries them so a window can name each by the name ITS
    /// lookups know (the snapshot holds no usernames for players outside the
    /// roster, which is why the row once read "1-4384 has no power").
    pub dark: Vec<(String, String, bool)>,
    /// Follow-up: the sized Feed (DESIGN §3a), when one was read for this
    /// substation as it is now AND `feed_signs_in_place` allows it:
    /// (plan words, args, substation name).
    pub sized: Option<(String, Value, String)>,
}

/// Milliwatts per kilowatt (the sized Feed's sources carry `kw`).
const MW_PER_KW: f64 = 1_000_000.0;

/// The dark row's sign-in-place rule (owner-approved).
///
/// A dark substation always gets its row. It carries the SIZED Feed — the
/// plan ⌘↵ signs in place — only when both hold:
///
/// (a) at least one dark player on it is ours (the primary or a registered
///     virtual player): we do not spend our own power, one keystroke from
///     the Needs-you list, to bring back somebody else;
/// (b) what the sized Feed takes from the primary is at most HALF of the
///     primary's free power (capacity − load − structsLoad, milliwatts).
///
/// Otherwise the row carries no sized plan and opening it opens the Feed
/// Ticket unsized, where the sources are chosen by hand. Live, before this
/// rule: `Feed 4-1 +16319.4 kW · from you` — ~58% of the primary's free
/// power into a 5,077-connection guild substation for one player not on our
/// roster. Pure.
pub fn feed_signs_in_place(dark_ours: usize, from_primary_mw: f64, primary_free_mw: f64) -> bool {
    dark_ours > 0 && from_primary_mw <= primary_free_mw.max(0.0) / 2.0
}

/// What a sized Feed's `sources` take from `player`, in milliwatts. Pure.
pub fn sized_from_mw(args: &Value, player: &str) -> f64 {
    args.get("sources")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter(|s| s.get("from").and_then(|f| f.as_str()) == Some(player))
                .map(|s| {
                    s.get("kw").and_then(|k| k.as_f64()).map(|k| k * MW_PER_KW)
                        .or_else(|| s.get("mw").and_then(|m| m.as_f64()))
                        .unwrap_or(0.0)
                })
                .sum()
        })
        .unwrap_or(0.0)
}

pub fn dark_rows(subs: &[DarkSub]) -> Vec<NeedRow> {
    subs.iter()
        .filter(|s| !s.dark_named.is_empty() || s.dark_replicants > 0)
        .map(|s| {
            let mut who: Vec<String> = s.dark_named.iter().take(2).cloned().collect();
            let more_named = s.dark_named.len().saturating_sub(2);
            let mut tail = Vec::new();
            if more_named > 0 {
                tail.push(format!("{more_named} more"));
            }
            if s.dark_replicants > 0 {
                tail.push(format!("{} replicant{}", s.dark_replicants, if s.dark_replicants == 1 { "" } else { "s" }));
            }
            let named = who.join(", ");
            who.clear();
            let people = match (named.is_empty(), tail.is_empty()) {
                (false, false) => format!("{named} + {}", tail.join(" + ")),
                (false, true) => named,
                (true, _) => tail.join(" + "),
            };
            let gap = ((s.need_mw - s.share_mw).max(0.0) * s.connections.max(1) as f64).max(0.0);
            // Follow-up (DESIGN §3a): with a sized Feed the row prints what ⌘↵
            // signs, under the substation's name; without one, today's row.
            let named = s.sized.as_ref().map(|z| z.2.as_str()).filter(|n| !n.is_empty() && *n != s.id);
            let title = match named {
                Some(n) => format!("{n} · {}", s.id),
                None => format!("Substation · {}", s.id),
            };
            let mut args = json!({ "substation_id": s.id, "need_share_mw": s.need_mw, "add_mw": gap, "share_mw": s.share_mw });
            if !s.dark.is_empty() {
                args["dark"] = Value::Array(
                    s.dark
                        .iter()
                        .map(|(id, name, ours)| {
                            let mut d = json!({ "id": id, "ours": ours });
                            if !name.is_empty() && name != id {
                                d["name"] = json!(name);
                            }
                            d
                        })
                        .collect(),
                );
            }
            let (label, key) = match &s.sized {
                Some((plan, sized, _)) => {
                    for k in ["sources", "births"] {
                        if let Some(v) = sized.get(k) {
                            args[k] = v.clone();
                        }
                    }
                    (plan.clone(), "cmd-enter")
                }
                // Unsized, the row only opens the Ticket that sizes the Feed. It
                // used to print the share gap here ("Feed 4-1 +14697.7 kW") while
                // the Ticket it opened said +24,436 kW (what goes IN, a tenth
                // kept by the station, plus births): two figures, one label. The
                // number is the Ticket's to say.
                None => (format!("Feed {}", s.id), "open"),
            };
            NeedRow {
                key: format!("dark:{}", s.id),
                kind: NeedKind::Dark,
                room: NeedKind::Dark.room(),
                subject: Ref::new("substation", &s.id, Some(title.clone())),
                title,
                // Plain words: who has no power, at which station, on what share
                // (the front end showed "share 7.38KW · 1-4384 dark", which
                // named neither whose share nor what 1-4384 was).
                reason: {
                    let many = s.dark_named.len() + s.dark_replicants as usize > 1;
                    format!("{people} {} no power · station {} · share {}", if many { "have" } else { "has" }, s.id, kw(s.share_mw))
                },
                plan: Plan {
                    label,
                    act: "feed".into(),
                    args,
                    key,
                    charge: None,
                },
                since_ms: None,
            }
        })
        .collect()
}

// ── Gathering the inputs ─────────────────────────────────────────────────────

fn tip() -> u64 {
    let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
}

/// A player's charge now (blocks since its last charged act).
fn charge_of(pid: &str) -> u64 {
    let last = crate::mcp::perception::with_snapshot(|s| s.grid_attr(pid, "lastAction")).flatten().unwrap_or(0);
    let t = tip();
    if last == 0 || t == 0 {
        return 5; // unknown: the plan shows a full battery; the Ticket re-checks
    }
    crate::mirror::rules::charge(t, last)
}

/// Every planet of ours a raider stands at now, replicants' with the primary's.
/// Not all of them need you, so they are no rows; the windows still show them.
pub fn raided_planets() -> Vec<String> {
    let mut v = crate::mcp::auto_response::watched_raids();
    v.extend(crate::mcp::feed::live_raid_planets_all());
    v.sort();
    v.dedup();
    v
}

fn raids_on_us() -> Vec<RaidOnUs> {
    // The primary's planets only: a replicant's raid is the Orders' to fight,
    // and while Response advises, its plan for one is a row of its own.
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    let home = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.planet_id.clone());
    let mut planets = crate::mcp::auto_response::watched_raids();
    planets.retain(|p| {
        home.as_deref() == Some(p.as_str())
            || crate::mcp::perception::with_snapshot(|s| {
                s.planet_row(p).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(|o| o == primary)
            })
            .flatten()
            .unwrap_or(false)
    });
    planets.extend(crate::mcp::feed::live_raid_planets());
    planets.sort();
    planets.dedup();
    planets
        .into_iter()
        .map(|planet| {
            let raider = crate::mcp::spectator::raid_state_cached(&planet)
                .and_then(|(_, fleet)| fleet)
                .and_then(|f| {
                    crate::mcp::perception::with_snapshot(|s| {
                        s.fleet_row(&f).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).map(String::from)
                    })
                    .flatten()
                })
                .map(|o| name_of(&o));
            let shield = crate::mcp::perception::with_snapshot(|s| s.planet_attr(&planet, "planetaryShield")).flatten();
            RaidOnUs { planet, raider_name: raider, shield, since_ms: None }
        })
        .collect()
}

fn cmd_ships() -> Vec<CmdShip> {
    let (pid, types) = match crate::game_state::GAME_STATE.read() {
        Ok(g) => (g.player_id.clone().unwrap_or_default(), g.struct_types.clone()),
        Err(_) => return Vec::new(),
    };
    if pid.is_empty() {
        return Vec::new();
    }
    let owner_name = name_of(&pid);
    let have = charge_of(&pid);
    let day_ago = now_millis() - 86_400_000.0;
    let type_name = |tid: &str| types.get(tid).map(|t| t.name.clone());
    let is_cmd = |tid: &str| type_name(tid).is_some_and(|n| n.eq_ignore_ascii_case("command ship"));
    let can_defend = |tid: &str| types.get(tid).map(|t| t.can_defend != Some(false)).unwrap_or(true);
    let rows = crate::mcp::perception::with_snapshot(|s| {
        use crate::mcp::perception::status;
        let mine: Vec<crate::mcp::perception::StructRow> = s
            .structs
            .values()
            .filter(|r| r.owner == pid && s.struct_status(&r.id) & status::DESTROYED == 0)
            .cloned()
            .collect();
        let mut out = Vec::new();
        for cmd in mine.iter().filter(|r| is_cmd(&r.type_id)) {
            let index: u64 = cmd.id.rsplit_once('-').and_then(|(_, n)| n.parse().ok()).unwrap_or(0);
            let defenders = s.defenders_of(index).len();
            let planet = if cmd.location_type == "fleet" {
                s.fleet_row(&cmd.location_id).and_then(|f| f.get("locationId")).and_then(|l| l.as_str()).map(String::from)
            } else {
                Some(cmd.location_id.clone())
            };
            let guards: Vec<(String, Option<String>, bool)> = mine
                .iter()
                .filter(|r| r.id != cmd.id && r.location_id == cmd.location_id && can_defend(&r.type_id) && !is_cmd(&r.type_id))
                .filter(|r| s.struct_attr(&r.id, "protectedStructIndex").unwrap_or(0) == 0)
                .filter(|r| s.struct_status(&r.id) & status::BUILT != 0)
                .map(|r| (r.id.clone(), type_name(&r.type_id), s.struct_status(&r.id) & status::ONLINE != 0))
                .collect();
            let hp = s.struct_attr(&cmd.id, "health");
            let max_hp = types.get(&cmd.type_id).and_then(|t| t.max_health).map(|h| h as u64);
            out.push((cmd.id.clone(), planet, defenders, guards, hp, max_hp));
        }
        out
    })
    .unwrap_or_default();
    let home = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.planet_id.clone());
    rows.into_iter()
        .map(|(id, planet, defenders, mut guards, hp, max_hp)| {
            guards.sort_by(|a, b| b.2.cmp(&a.2).then(a.0.cmp(&b.0)));
            let place = planet.clone().or_else(|| home.clone());
            let raided_by = place.as_deref().and_then(|p| {
                crate::mcp::feed::recent_raid_on(p, day_ago).map(|(_, name)| name).or_else(|| {
                    crate::mcp::auto_response::recent_incidents()
                        .into_iter()
                        .find(|i| i.planet_id == p && i.at_ms >= day_ago)
                        .map(|i| i.attacker_player.as_deref().map(name_of))
                })
            });
            CmdShip { id, owner: pid.clone(), owner_name: owner_name.clone(), hp, max_hp, defenders, planet: place, raided_by, guards, have, since_ms: None }
        })
        .collect()
}

fn power() -> Option<Power> {
    let gs = crate::game_state::GAME_STATE.read().ok()?;
    let pid = gs.player_id.clone()?;
    let wallet_g = SLOW.lock().ok().and_then(|s| s.wallet_g);
    Some(Power {
        name: name_of(&pid),
        player: pid,
        draw_mw: gs.total_load(),
        supply_mw: gs.total_capacity(),
        wallet_g,
        reserve_g: crate::mcp::auto_infuse::reserve_grams(),
    })
}

fn dark_subs() -> Vec<DarkSub> {
    let team: Vec<String> = {
        let mut v: Vec<String> = crate::mcp::virtual_players::REGISTRY
            .read()
            .map(|r| r.players.iter().filter_map(|p| p.player_id.clone()).collect())
            .unwrap_or_default();
        if let Some(p) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()) {
            v.push(p);
        }
        v
    };
    if team.is_empty() {
        return Vec::new();
    }
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    let i_cap = crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "connectionCapacity");
    let i_cnt = crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "connectionCount");
    // Names and roles are read OUTSIDE the snapshot's lock: `name_of` takes
    // that lock itself, and a nested read can deadlock behind a waiting writer.
    let (raw, primary_free_mw): (Vec<(String, f64, u64, Vec<(String, f64)>)>, f64) = crate::mcp::perception::with_snapshot(|s| {
        let sub_of = |pid: &str| -> Option<String> {
            s.player_row(pid)
                .and_then(|r| r.get("substationId").or_else(|| r.get("substation_id")))
                .and_then(|v| v.as_str())
                .filter(|v| !v.is_empty())
                .map(String::from)
        };
        let mut subs: Vec<String> = team.iter().filter_map(|p| sub_of(p)).collect();
        subs.sort();
        subs.dedup();
        let mut out = Vec::new();
        for sub in subs {
            let Some(g) = s.grid.get(&sub) else { continue };
            let share = i_cap.map(|i| g[i]).unwrap_or(0) as f64;
            let count = i_cnt.map(|i| g[i]).unwrap_or(0);
            let mut dark = Vec::new();
            for (pid, _) in s.players.iter().filter(|(p, _)| sub_of(p).as_deref() == Some(sub.as_str())) {
                let ga = |k: &str| s.grid_attr(pid, k).unwrap_or(0) as f64;
                let own = ga("capacity");
                let draw = ga("load") + ga("structsLoad");
                if draw > 0.0 && draw > own + share {
                    dark.push((pid.clone(), draw - own));
                }
            }
            out.push((sub, share, count, dark));
        }
        // The primary's free power, from the same read (milliwatts). Unread
        // is none free: only a Feed that takes nothing from it may sign.
        let ga = |k: &str| s.grid_attr(&primary, k).map(|v| v as f64);
        let free = match (ga("capacity"), ga("load"), ga("structsLoad")) {
            (Some(c), l, sl) if !primary.is_empty() => c - l.unwrap_or(0.0) - sl.unwrap_or(0.0),
            _ => 0.0,
        };
        (out, free)
    })
    .unwrap_or_default();
    raw.into_iter()
        .map(|(id, share_mw, connections, dark)| {
            let mut d = DarkSub { id, share_mw, connections, ..Default::default() };
            for (pid, need) in dark {
                d.need_mw = d.need_mw.max(need);
                let ours = team.iter().any(|t| *t == pid);
                if ours {
                    d.dark_ours += 1;
                }
                let name = name_of(&pid);
                d.dark.push((pid.clone(), if name == pid { String::new() } else { name.clone() }, ours));
                if ours && crate::mcp::virtual_players::role_of(&pid).is_some() {
                    d.dark_replicants += 1;
                } else {
                    d.dark_named.push(name);
                }
            }
            d.dark_named.sort();
            d.dark.sort();
            d.sized = sized_for(&d)   // Follow-up
                .filter(|z| feed_signs_in_place(d.dark_ours, sized_from_mw(&z.1, &primary), primary_free_mw));
            d
        })
        .collect()
}

// ── Follow-up · the dark row's sized Feed (DESIGN §3a) ───────────────────────
// Sized off the refresh path (two Feed previews read the chain), at most a few
// substations a slow pass, again only when the substation changed or the size
// is 10 min old. A size is shown only while its substation reads as it did
// when sized, so a stale size never prints.

/// substation → (fingerprint, read at, sized).
static SIZED: LazyLock<Mutex<std::collections::HashMap<String, (String, f64, Option<(String, Value, String)>)>>> =
    LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));
const SIZED_TTL_MS: f64 = 600_000.0;
const SIZED_PER_PASS: usize = 3;

/// What a size depends on, as the snapshot reads it. Pure.
pub fn sized_print(d: &DarkSub) -> String {
    format!("{}|{}|{}|{}", d.share_mw as u64, d.need_mw as u64, d.connections, d.dark_named.len() + d.dark_replicants)
}

fn sized_for(d: &DarkSub) -> Option<(String, Value, String)> {
    let p = sized_print(d);
    SIZED.lock().ok()?.get(&d.id).filter(|e| e.0 == p).and_then(|e| e.2.clone())
}

async fn refresh_sized() {
    // Only where one of ours is dark: no other row may carry a size
    // (`feed_signs_in_place`), so sizing it would spend two chain reads.
    let subs: Vec<DarkSub> = dark_subs().into_iter().filter(|s| s.dark_ours > 0).collect();
    let now = now_millis();
    let due: Vec<DarkSub> = {
        let Ok(mut m) = SIZED.lock() else { return };
        m.retain(|id, _| subs.iter().any(|s| &s.id == id));
        subs.into_iter()
            .filter(|s| m.get(&s.id).map_or(true, |e| e.0 != sized_print(s) || now - e.1 > SIZED_TTL_MS))
            .take(SIZED_PER_PASS)
            .collect()
    };
    for d in due {
        let sized = crate::mcp::ticket_acts::sized_feed(&d.id, d.need_mw).await;
        if let Ok(mut m) = SIZED.lock() {
            m.insert(d.id.clone(), (sized_print(&d), now_millis(), sized));
        }
    }
}

// ── Slow inputs (LCD reads) ──────────────────────────────────────────────────

#[derive(Default)]
struct Slow {
    at: f64,
    /// The primary's wallet (grams of α), when read.
    wallet_g: Option<f64>,
    /// Every guild we hold with pending asks we may answer.
    joins: Vec<GuildAsks>,
    /// Every guild whose asks we may answer (asks or not).
    held: Vec<String>,
    /// E: the primary's rentals as the last read found them.
    rentals: Vec<Rental>,
    /// E: invitations to the primary on the chain.
    invites: Vec<ChainInvite>,
    /// E: reactors the primary infused that are jailed, and when they were read.
    jailed: Vec<Jailed>,
    jailed_at: f64,
}

static SLOW: LazyLock<Mutex<Slow>> = LazyLock::new(|| Mutex::new(Slow::default()));
const SLOW_TTL_MS: f64 = 120_000.0;
static SLOW_RUNNING: AtomicBool = AtomicBool::new(false);

/// A guild one of ours may answer asks for (an identity of ours holds
/// Admit there, by the rights reader), as the last slow read found it.
pub fn is_held_guild(guild: &str) -> bool {
    !guild.is_empty() && SLOW.lock().map(|s| s.held.iter().any(|g| g == guild)).unwrap_or(false)
}

async fn refresh_slow() {
    if SLOW_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let me = crate::game_state::GAME_STATE.read().map(|g| g.player_id.clone().unwrap_or_default()).unwrap_or_default();
    let mut slow = Slow { at: now_millis(), ..Default::default() };
    if !me.is_empty() {
        slow.wallet_g = crate::mcp::ledger::alpha_for_display(&client, &me)
            .await
            .ok()
            .map(|u| u as f64 / 1_000_000.0);
    }
    // Every guild one of ours may answer for (A7 reads, C4): the one rights
    // reader names the identity holding Admit there, per guild.
    let held = crate::mcp::guild_membership::pending_by_held_guild(&client).await;
    slow.held = held.iter().map(|h| h.guild.guild_id.clone()).collect();
    slow.joins = guild_asks(&held, name_of);
    e_slow(&client, &me, &mut slow).await;   // E (app round 5)
    if let Ok(mut s) = SLOW.lock() {
        // Keep when each ask was first seen.
        for g in slow.joins.iter_mut() {
            let before = s.joins.iter().find(|b| b.guild == g.guild);
            for a in g.asks.iter_mut() {
                a.2 = before.and_then(|b| b.asks.iter().find(|x| x.0 == a.0)).and_then(|x| x.2).or(Some(now_millis()));
            }
        }
        *s = slow;
    }
    refresh_sized().await;   // Follow-up
    crate::mcp::guild_command::refresh().await;   // r24 G2–G6
    SLOW_RUNNING.store(false, Ordering::SeqCst);
    nudge();
}

// ── The agent's questions ────────────────────────────────────────────────────

/// Pure: a question the agent or a policy waits on (`ui_bridge` prompts),
/// one row each. Its plan opens the Answer Ticket (the whole message and
/// every choice); the reason is the message's first line.
pub fn agent_rows(asks: &[crate::mcp::ui_bridge::AgentAsk]) -> Vec<NeedRow> {
    asks.iter()
        .map(|a| {
            let first = a.message.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
            let reason = if first.chars().count() > 140 {
                format!("{}…", first.chars().take(139).collect::<String>().trim_end())
            } else if first.is_empty() {
                "asks you".to_string()
            } else {
                first.to_string()
            };
            let label = if a.choices.len() == 1 { a.choices[0].0.clone() } else { "Answer".to_string() };
            NeedRow {
                key: format!("agent:{}", a.id),
                kind: NeedKind::Agent,
                room: NeedKind::Agent.room(),
                subject: Ref::new("agent", &a.id, Some("Agent".into())),
                title: a.title.clone(),
                reason,
                plan: Plan {
                    label,
                    act: "answer".into(),
                    args: json!({
                        "directive_id": a.id,
                        "title": a.title,
                        "message": a.message,
                        "choices": a.choices.iter().map(|(l, v)| json!({ "label": l, "value": v })).collect::<Vec<_>>(),
                    }),
                    key: "open",
                    charge: None,
                },
                since_ms: Some(a.at_ms),
            }
        })
        .collect()
}

// ── Assembly ─────────────────────────────────────────────────────────────────

/// Every row, in the order Sitrep draws them: threats first, then dark
/// substations, then each held guild's asks (CANON N1: Guard · Feed ·
/// Saltglass · Wren). Power is not a row: it is a [`status`] line.
pub fn compute() -> Vec<NeedRow> {
    let now = now_millis();
    let shots = live_shots(now);
    let raids = raids_on_us();
    let covered: Vec<String> = raids.iter().map(|r| r.planet.clone()).collect();
    let mut rows = Vec::new();
    rows.extend(raid_on_us_rows(&raids, &shots));
    // r24 G2: a rally that names our planet rides on its raid row; every
    // other open rally, and a War plan to adopt, is a row of its own.
    crate::mcp::guild_command::mark_my_raids(&mut rows);
    rows.extend(crate::mcp::guild_command::needs_rows());
    rows.extend(response_rows(&shots, &covered));
    rows.extend(unguarded_rows(&cmd_ships()));
    rows.extend(raid_advise_rows(&live_raids(now)));
    rows.extend(agent_rows(&crate::mcp::ui_bridge::open_asks()));
    rows.extend(crate::mcp::guild_invite::needs_rows());
    let mut dark = dark_rows(&dark_subs());
    stamp_since(&mut dark, now);
    rows.extend(dark);
    if let Ok(s) = SLOW.lock() {
        rows.extend(join_rows(&s.joins));
    }
    rows.extend(e_rows(&rows, now));   // E (app round 5)
    // One row per key, first wins.
    let mut seen = std::collections::HashSet::new();
    rows.retain(|r| seen.insert(r.key.clone()));
    rows
}

/// When each dark row was first seen by this run of the app (the chain keeps
/// no "went dark at"): a row keeps its first sighting while it stays, and a
/// key that is gone is forgotten. Rows that carry their own age keep it.
static DARK_SINCE: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn stamp_since(rows: &mut [NeedRow], now: f64) {
    if let Ok(mut seen) = DARK_SINCE.lock() {
        since_from(&mut seen, rows, now);
    }
}

/// [`stamp_since`] over a given memory. Pure.
pub fn since_from(seen: &mut HashMap<String, f64>, rows: &mut [NeedRow], now: f64) {
    seen.retain(|k, _| rows.iter().any(|r| &r.key == k));
    for r in rows.iter_mut().filter(|r| r.since_ms.is_none()) {
        r.since_ms = Some(*seen.entry(r.key.clone()).or_insert(now));
    }
}

/// The team's unrefined ore and whether Harvest is refining it. Ore on a
/// planet is what a raid seizes (Alpha cannot be taken), so ore that sits
/// while Harvest does not run is the stake of a stopped economy.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Economy {
    /// `off` (its switch), `held` (a hold on it), or empty while it runs.
    pub harvest: &'static str,
    pub replicate_off: bool,
    pub ore: f64,
    pub holders: usize,
    pub player: String,
    pub name: String,
}

/// `Harvest off · 66,152 ore unrefined · 2,472 players` while Harvest is
/// off or held and ore is held; nothing otherwise. A status line, never a
/// counted row: the switch may be off on purpose. Pure.
pub fn economy_status(e: &Economy) -> Option<StatusLine> {
    if e.harvest.is_empty() || e.ore < 1.0 || e.player.is_empty() {
        return None;
    }
    let mut words = format!("{} ore unrefined · {} player{}", crate::mcp::war::whole(e.ore), crate::mcp::war::whole(e.holders as f64), if e.holders == 1 { "" } else { "s" });
    if e.replicate_off {
        words.push_str(" · Replicate off");
    }
    Some(StatusLine {
        key: "economy:harvest".into(),
        room: Room::Industry,
        subject: Ref::new("player", &e.player, Some(e.name.clone())),
        title: format!("Harvest {}", e.harvest),
        words,
        door: crate::mcp::feed::Door::section("armada/orders/harvest", "Harvest"),
    })
}

fn economy() -> Option<Economy> {
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone())?;
    let harvest = if crate::mcp::order_book::is_held("harvest") {
        "held"
    } else if !crate::mcp::auto_harvest::get().enabled {
        "off"
    } else {
        return None;
    };
    let mut team: Vec<String> = crate::mcp::virtual_players::REGISTRY
        .read()
        .map(|r| r.players.iter().filter_map(|p| p.player_id.clone()).collect())
        .unwrap_or_default();
    team.push(primary.clone());
    team.sort();
    team.dedup();
    let (ore, holders) = crate::mcp::perception::with_snapshot(|s| {
        team.iter().filter_map(|p| s.grid_attr(p, "ore")).filter(|o| *o > 0).fold((0.0, 0usize), |(sum, n), o| (sum + o as f64, n + 1))
    })?;
    Some(Economy { harvest, replicate_off: !crate::mcp::auto_replicate::get().enabled, ore, holders, name: name_of(&primary), player: primary })
}

/// The uncounted status lines under the lists: Power's trouble, and ore
/// held while Harvest is off.
pub fn status() -> Vec<StatusLine> {
    power().as_ref().and_then(power_status).into_iter().chain(economy().as_ref().and_then(economy_status)).collect()
}

static LAST: LazyLock<Mutex<Vec<String>>> = LazyLock::new(|| Mutex::new(Vec::new()));
/// The count as the last refresh found it; `usize::MAX` until one has run.
/// The menu bar reads this, never `refresh()` (which fires notifications).
static COUNT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(usize::MAX);

/// The Needs-you count from the last refresh, `None` before the first.
pub fn last_count() -> Option<usize> {
    match COUNT.load(Ordering::Relaxed) {
        usize::MAX => None,
        n => Some(n),
    }
}
/// The rows as the last refresh found them, for readers that must not run
/// one (the menu bar lists the first few and where each is fixed).
static LAST_ROWS: LazyLock<Mutex<Vec<NeedRow>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// The Needs-you rows from the last refresh; empty before the first.
pub fn last_rows() -> Vec<NeedRow> {
    LAST_ROWS.lock().map(|r| r.clone()).unwrap_or_default()
}
static DIRTY: AtomicBool = AtomicBool::new(true);
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

/// Something a row may depend on changed: recompute soon (≤ 3 s).
pub fn nudge() {
    DIRTY.store(true, Ordering::Relaxed);
}

// ── P6-S · the routing table's Needs you column (B14:3) ──────────────────────

/// Pure: drop the rows whose routing row has Needs you off (by the row's
/// kind; a kind with no row always shows).
pub fn routed_rows(rows: Vec<NeedRow>, needs_on: impl Fn(&str) -> bool) -> Vec<NeedRow> {
    rows.into_iter().filter(|r| r.kind.route().map_or(true, |row| needs_on(row))).collect()
}

static PRESENT: LazyLock<Mutex<std::collections::HashSet<String>>> = LazyLock::new(|| Mutex::new(std::collections::HashSet::new()));

/// Fire each row that has just appeared (its Alert / HUD / Sound, and the
/// OS banner for rows whose source has no channel of its own).
fn fire_new(rows: &[NeedRow], lines: &[StatusLine]) {
    let now: std::collections::HashSet<String> = rows.iter().map(|r| r.key.clone()).chain(lines.iter().map(|l| l.key.clone())).collect();
    let (fresh, fresh_lines): (Vec<&NeedRow>, Vec<&StatusLine>) = {
        let mut p = PRESENT.lock().unwrap_or_else(|e| e.into_inner());
        let f = rows.iter().filter(|r| !p.contains(&r.key)).collect();
        let fl = lines.iter().filter(|l| !p.contains(&l.key)).collect();
        *p = now;
        (f, fl)
    };
    for r in fresh {
        let Some(row) = r.kind.route() else { continue };
        let os_here = matches!(row, "struct_unguarded" | "member_offline" | "reactor_jailed");
        let words = format!("{} · {}", r.title, r.reason);
        let cause = format!("{}@{}", r.key, now_millis() as u64);
        crate::notifications::fire(row, &cause, &words, Some(&r.subject.id), os_here);
    }
    // Power's trouble keeps its alert (its routing row), though no row waits.
    for l in fresh_lines {
        let words = format!("{} · {}", l.title, l.words);
        let cause = format!("{}@{}", l.key, now_millis() as u64);
        crate::notifications::fire("power_used", &cause, &words, Some(&l.subject.id), false);
    }
}

/// Recompute; tell the windows when the rows changed. Returns the rows.
pub fn refresh() -> Vec<NeedRow> {
    let all = compute();
    let lines = status();
    fire_new(&all, &lines);   // P6-S
    let rows = routed_rows(all, |row| crate::notifications::routed(row, "needs"));   // P6-S
    COUNT.store(rows.len(), Ordering::Relaxed);
    if let Ok(mut last) = LAST_ROWS.lock() {
        *last = rows.clone();
    }
    let keys: Vec<String> = rows
        .iter()
        .map(|r| format!("{}|{}|{}", r.key, r.reason, r.plan.label))
        .chain(lines.iter().map(|l| format!("{}|{}", l.key, l.words)))
        .chain(raided_planets().into_iter().map(|p| format!("raided|{p}")))
        .collect();
    let changed = LAST.lock().map(|mut l| {
        let c = *l != keys;
        *l = keys;
        c
    });
    if changed.unwrap_or(false) {
        if let Some(app) = APP.get() {
            let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::NeedsYouChanged { count: rows.len() });
        }
    }
    rows
}

/// Start the cadence. Called once from `feed::start`.
pub fn start(app: tauri::AppHandle) {
    if APP.set(app).is_err() {
        return;
    }
    tauri::async_runtime::spawn(async {
        let mut last_full = 0.0;
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            let now = now_millis();
            let stale = SLOW.lock().map(|s| now - s.at > SLOW_TTL_MS).unwrap_or(true);
            if stale {
                tauri::async_runtime::spawn(refresh_slow());
            }
            if DIRTY.swap(false, Ordering::Relaxed) || now - last_full > 15_000.0 {
                last_full = now;
                let _ = std::panic::catch_unwind(refresh);
            }
        }
    });
}

// ── E (app round 5) · the needs a loss or a deadline raises ─────────────────
// Each a pure builder over plain inputs; the gathering below reads the
// snapshot (struct status transitions, the home planet's ore) on the 15 s
// cadence and the chain (rentals, invitations, jailed reactors) on the slow
// pass. Every row's plan opens its Ticket (`key: "open"`): the act is chosen
// and signed there, in place.

/// Seconds a block takes, for "ends in".
fn e_block_secs() -> f64 {
    crate::chain_clock::block_secs()
}

/// `41 min` · `2 h` · `3 d`.
fn e_span(secs: f64) -> String {
    let m = (secs / 60.0).max(0.0);
    if m < 60.0 {
        format!("{} min", m.round().max(1.0) as u64)
    } else if m < 48.0 * 60.0 {
        format!("{} h", (m / 60.0).floor() as u64)
    } else {
        format!("{} d", (m / 1440.0).floor() as u64)
    }
}

/// A rental the primary pays for (it is the agreement's owner).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rental {
    pub id: String,
    pub provider: String,
    pub seller: String,
    pub seller_name: String,
    pub capacity_mw: f64,
    pub blocks_left: u64,
    pub allocation: String,
}

/// A rental is due a row this long before it ends (expiry destroys its allocation).
pub const RENT_WARN_SECS: f64 = 3600.0;

/// `Sable's rental ends · 500 W · ends in 41 min` for each rental ending within the hour. Pure.
pub fn rent_ending_rows(rentals: &[Rental], block_secs: f64) -> Vec<NeedRow> {
    rentals
        .iter()
        .filter(|r| r.blocks_left > 0 && (r.blocks_left as f64) * block_secs <= RENT_WARN_SECS)
        .map(|r| {
            let who = if r.seller_name.is_empty() { r.seller.clone() } else { r.seller_name.clone() };
            let title = if who.is_empty() { format!("Rental {} ends", r.id) } else { format!("{who}'s rental ends") };
            NeedRow {
                key: format!("rent-ending:{}", r.id),
                kind: NeedKind::RentEnding,
                room: NeedKind::RentEnding.room(),
                subject: Ref::new("agreement", &r.id, Some(title.clone())),
                title,
                reason: format!("{} · ends in {} · {}", kw(r.capacity_mw), e_span(r.blocks_left as f64 * block_secs), r.id),
                plan: Plan {
                    label: "Renew".into(),
                    act: "renew".into(),
                    args: json!({ "agreement_id": r.id, "provider_id": r.provider, "capacity_mw": r.capacity_mw, "blocks_left": r.blocks_left, "allocation_id": r.allocation }),
                    key: "open",
                    charge: None,
                },
                since_ms: None,
            }
        })
        .collect()
}

/// The primary over its power: draw above what it has (the chain turns structs off). Pure.
pub fn over_power_row(p: &Power) -> Option<NeedRow> {
    if p.player.is_empty() || p.supply_mw <= 0.0 || p.draw_mw <= p.supply_mw {
        return None;
    }
    let title = "Over your power limit".to_string();
    Some(NeedRow {
        key: format!("over-power:{}", p.player),
        kind: NeedKind::OverPower,
        room: NeedKind::OverPower.room(),
        subject: Ref::new("player", &p.player, Some(p.name.clone())),
        title,
        reason: format!("{} of {} · short {}", kw(p.draw_mw), kw(p.supply_mw), kw(p.draw_mw - p.supply_mw)),
        plan: Plan {
            label: "Infuse".into(),
            act: "infuse".into(),
            args: json!({ "player": p.player, "short_mw": p.draw_mw - p.supply_mw }),
            key: "open",
            charge: None,
        },
        since_ms: None,
    })
}

/// Structs that went off on one planet: (id, type name).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct WentOff {
    pub player: String,
    pub planet: String,
    pub structs: Vec<(String, String)>,
    pub since_ms: Option<f64>,
}

/// `3 went off · Dockside` → the after-loss picker (Power on). Pure.
pub fn went_off_rows(sets: &[WentOff]) -> Vec<NeedRow> {
    sets.iter()
        .filter(|w| !w.structs.is_empty())
        .map(|w| {
            let n = w.structs.len();
            let names: Vec<String> = w.structs.iter().take(3).map(|(id, t)| if t.is_empty() { id.clone() } else { format!("{t} {id}") }).collect();
            let title = format!("{n} went off · {}", w.planet);
            NeedRow {
                key: format!("went-off:{}", w.planet),
                kind: NeedKind::WentOff,
                room: NeedKind::WentOff.room(),
                subject: Ref::new("planet", &w.planet, None),
                title,
                reason: format!("{}{}", names.join(" · "), if n > 3 { format!(" + {} more", n - 3) } else { String::new() }),
                plan: Plan {
                    label: "Power on".into(),
                    act: "power_on".into(),
                    args: json!({ "player": w.player, "planet_id": w.planet, "struct_ids": w.structs.iter().map(|s| s.0.clone()).collect::<Vec<_>>() }),
                    key: "open",
                    charge: None,
                },
                since_ms: w.since_ms,
            }
        })
        .collect()
}

/// The primary's Command Ships as the snapshot reads them: (id, planet, online, built).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CmdState {
    pub player: String,
    pub home: String,
    pub ships: Vec<(String, String, bool, bool)>,
}

/// No Command Ship online (its planet is open: ACTIVATE), or none left at all (BUILD). Pure.
pub fn cmd_down_rows(c: &CmdState) -> Vec<NeedRow> {
    if c.player.is_empty() {
        return Vec::new();
    }
    if c.ships.iter().any(|s| s.2) {
        return Vec::new();
    }
    if let Some(s) = c.ships.iter().find(|s| s.3) {
        let place = if s.1.is_empty() { c.home.clone() } else { s.1.clone() };
        let title = format!("{place} is open");
        return vec![NeedRow {
            key: format!("cmd-down:{}", s.0),
            kind: NeedKind::CmdShipDown,
            room: NeedKind::CmdShipDown.room(),
            subject: Ref { kind: "struct".into(), id: s.0.clone(), label: Some(format!("Command Ship {}", s.0)), type_name: Some("Command Ship".into()), slot: None, owner: Some(c.player.clone()) },
            title,
            reason: format!("Command Ship {} offline", s.0),
            plan: Plan { label: "Activate".into(), act: "activate".into(), args: json!({ "player": c.player, "struct_id": s.0, "planet_id": place }), key: "open", charge: None },
            since_ms: None,
        }];
    }
    // Still being built: nothing to do but wait.
    if !c.ships.is_empty() || c.home.is_empty() {
        return Vec::new();
    }
    vec![NeedRow {
        key: format!("cmd-none:{}", c.player),
        kind: NeedKind::CmdShipDown,
        room: NeedKind::CmdShipDown.room(),
        subject: Ref::new("planet", &c.home, None),
        title: format!("{} is open", c.home),
        reason: "no Command Ship left".into(),
        plan: Plan { label: "Build".into(), act: "build".into(), args: json!({ "player": c.player, "planet_id": c.home }), key: "open", charge: None },
        since_ms: None,
    }]
}

/// Structs destroyed on one planet while Rebuild losses is off: (id, type name).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Lost {
    pub player: String,
    pub planet: String,
    pub structs: Vec<(String, String)>,
    pub since_ms: Option<f64>,
}

/// `4 structs lost · Dockside · Rebuild losses off` → REBUILD. None while Rebuild losses runs. Pure.
pub fn lost_rows(sets: &[Lost], rebuild_on: bool) -> Vec<NeedRow> {
    if rebuild_on {
        return Vec::new();
    }
    sets.iter()
        .filter(|l| !l.structs.is_empty())
        .map(|l| {
            let n = l.structs.len();
            NeedRow {
                key: format!("lost:{}", l.planet),
                kind: NeedKind::StructsLost,
                room: NeedKind::StructsLost.room(),
                subject: Ref::new("planet", &l.planet, None),
                title: format!("{n} struct{} lost", if n == 1 { "" } else { "s" }),
                reason: format!("{} · Rebuild losses off", l.planet),
                plan: Plan {
                    label: "Rebuild".into(),
                    act: "build".into(),
                    args: json!({ "player": l.player, "planet_id": l.planet, "lost": l.structs.iter().map(|(id, t)| json!({ "id": id, "type": t })).collect::<Vec<_>>() }),
                    key: "open",
                    charge: None,
                },
                since_ms: l.since_ms,
            }
        })
        .collect()
}

/// The primary's home planet with no ore left to mine. Pure.
pub fn drained_row(player: &str, planet: &str, left: Option<u64>, max_ore: Option<u64>, stored: Option<u64>) -> Option<NeedRow> {
    if player.is_empty() || planet.is_empty() || left != Some(0) || max_ore.unwrap_or(0) == 0 {
        return None;
    }
    Some(NeedRow {
        key: format!("drained:{planet}"),
        kind: NeedKind::Drained,
        room: NeedKind::Drained.room(),
        subject: Ref::new("planet", planet, None),
        title: format!("{planet} mined out"),
        reason: match stored {
            // Exploring leaves the refinery behind, and its run with it.
            Some(o) if o > 0 => format!("0 left to mine · {o} stored: refine it first"),
            Some(_) => "0 left to mine · none stored".into(),
            None => "0 left to mine".into(),
        },
        plan: Plan { label: "Explore".into(), act: "explore".into(), args: json!({ "player": player, "planet_id": planet }), key: "open", charge: None },
        since_ms: None,
    })
}

/// An infusion of the primary's into a jailed reactor.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Jailed {
    pub player: String,
    pub reactor: String,
    pub label: String,
    pub fuel_ualpha: f64,
}

/// `Reactor 3-12 jailed · 28.43kg infused · makes no power` → MOVE the infusion. Pure.
pub fn jailed_rows(list: &[Jailed]) -> Vec<NeedRow> {
    list.iter()
        .filter(|j| !j.reactor.is_empty() && j.fuel_ualpha > 0.0)
        .map(|j| {
            let name = if j.label.is_empty() { j.reactor.clone() } else { j.label.clone() };
            NeedRow {
                key: format!("jailed:{}:{}", j.reactor, j.player),
                kind: NeedKind::ReactorJailed,
                room: NeedKind::ReactorJailed.room(),
                subject: Ref::new("reactor", &j.reactor, Some(name.clone())),
                title: format!("Reactor {name} jailed"),
                reason: format!("{} infused · makes no power", alpha((j.fuel_ualpha / 1_000_000.0).floor())),
                plan: Plan { label: "Move".into(), act: "migrate".into(), args: json!({ "reactor_id": j.reactor, "player": j.player }), key: "open", charge: None },
                since_ms: None,
            }
        })
        .collect()
}

/// An invitation to the primary on the chain: (guild, guild name, proposer, proposer name, substation).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ChainInvite {
    pub guild: String,
    pub guild_name: String,
    pub proposer: String,
    pub proposer_name: String,
    pub substation: String,
}

/// One row per invitation not already a row of the app's own offers (`covered` guilds). Pure.
pub fn chain_invite_rows(list: &[ChainInvite], covered: &[String]) -> Vec<NeedRow> {
    list.iter()
        .filter(|i| !i.guild.is_empty() && !covered.contains(&i.guild))
        .map(|i| {
            let g = if i.guild_name.is_empty() { i.guild.clone() } else { i.guild_name.clone() };
            NeedRow {
                key: format!("chain-invite:{}", i.guild),
                kind: NeedKind::ChainInvite,
                room: NeedKind::ChainInvite.room(),
                subject: Ref::new("guild", &i.guild, Some(g.clone())),
                title: format!("{g} invites you"),
                reason: if i.proposer.is_empty() { "an invitation".into() } else { format!("from {}", if i.proposer_name.is_empty() { &i.proposer } else { &i.proposer_name }) },
                plan: Plan { label: "Accept".into(), act: "accept".into(), args: json!({ "guild_id": i.guild, "proposer": i.proposer, "substation_id": i.substation }), key: "open", charge: None },
                since_ms: None,
            }
        })
        .collect()
}

/// A guild-mate's ask for power (Energy ▸ Ask the guild): who, what they need, where they are.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PowerAsk {
    pub player: String,
    pub name: String,
    pub need_mw: f64,
    pub substation: String,
    pub at_ms: f64,
    /// G1: the ask's own message (what the answer names), how short the asker
    /// was when they asked (0 = online), and how many share their station.
    pub event: String,
    pub short_mw: f64,
    pub connections: u64,
}

/// An ask lives this long (G1: a day, as the asker is told).
pub const POWER_ASK_TTL_MS: f64 = 24.0 * 3_600_000.0;
static POWER_ASKS: LazyLock<Mutex<Vec<PowerAsk>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// A guild-mate asked for power: it waits in Needs you (one per player, the newest).
/// Fed by the Comms sync (matrix/power_ask.rs) on installs that may add power.
pub fn note_power_ask(ask: PowerAsk) {
    if let Ok(mut v) = POWER_ASKS.lock() {
        if v.iter().any(|a| *a == ask) {
            return;
        }
        v.retain(|a| a.player != ask.player);
        v.push(ask);
    }
    nudge();
}

/// G1: the ask was answered (or is no longer this install's to answer). An
/// empty `event` clears whatever that player asked.
pub fn clear_power_ask(player: &str, event: &str) {
    let mut hit = false;
    if let Ok(mut v) = POWER_ASKS.lock() {
        let n = v.len();
        v.retain(|a| !(a.player == player && (event.is_empty() || a.event.is_empty() || a.event == event)));
        hit = v.len() != n;
    }
    if hit {
        nudge();
    }
}

/// G1: the asks standing in Needs you now.
pub fn power_asks() -> Vec<PowerAsk> {
    POWER_ASKS.lock().map(|v| v.clone()).unwrap_or_default()
}

/// `Wren asks for power · needs 9 W · station 4-3` → ADD POWER. Pure.
pub fn power_ask_rows(asks: &[PowerAsk], now: f64) -> Vec<NeedRow> {
    asks.iter()
        .filter(|a| !a.player.is_empty() && now - a.at_ms < POWER_ASK_TTL_MS)
        .map(|a| {
            let who = if a.name.is_empty() { a.player.clone() } else { a.name.clone() };
            NeedRow {
                key: format!("power-ask:{}", a.player),
                kind: NeedKind::PowerAsk,
                room: NeedKind::PowerAsk.room(),
                subject: Ref::new("player", &a.player, Some(who.clone())),
                title: format!("{who} asks for power"),
                reason: if a.substation.is_empty() { format!("needs {}", kw(a.need_mw)) } else { format!("needs {} · station {}", kw(a.need_mw), a.substation) },
                plan: Plan {
                    label: "Add power".into(),
                    act: "feed_player".into(),
                    args: {
                        let mut v = json!({ "player_id": a.player, "substation_id": a.substation, "need_mw": a.need_mw });
                        // G1: the answer names the ask; the station-wide power that lifts them by what they asked.
                        if !a.event.is_empty() {
                            v["ask_event"] = json!(a.event);
                        }
                        if a.need_mw > 0.0 && a.connections > 0 {
                            v["add_mw"] = json!(crate::matrix::power_ask::add_for(a.need_mw, a.connections));
                        }
                        if a.short_mw > 0.0 {
                            v["short_mw"] = json!(a.short_mw);
                        }
                        v
                    },
                    key: "open",
                    charge: None,
                },
                since_ms: Some(a.at_ms),
            }
        })
        .collect()
}

/// What the snapshot said of the primary's structs last pass: id → (online, destroyed).
static E_SEEN: LazyLock<Mutex<HashMap<String, (bool, bool)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// Structs that went off (id → (planet, type, at)) and were destroyed (same), until they are back or a day passes.
static E_OFF: LazyLock<Mutex<HashMap<String, (String, String, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static E_LOST: LazyLock<Mutex<HashMap<String, (String, String, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
const E_KEEP_MS: f64 = 86_400_000.0;

/// Pure: one pass of the transitions. `now_rows` = (id, planet, type, online, destroyed, built); `full` = the
/// primary's power was (nearly) all used when read, so a struct going off was the chain's doing. An extractor or
/// refinery goes off every day, when its step is done (chain v0.24): that is never news.
pub fn e_transitions(
    seen: &mut HashMap<String, (bool, bool)>,
    off: &mut HashMap<String, (String, String, f64)>,
    lost: &mut HashMap<String, (String, String, f64)>,
    now_rows: &[(String, String, String, bool, bool, bool)],
    full: bool,
    now: f64,
) {
    let first = seen.is_empty();
    for (id, planet, ty, online, destroyed, built) in now_rows {
        let rig = ty.contains("Extractor") || ty.contains("Refinery");
        let before = seen.get(id).copied();
        if !first {
            match before {
                Some((true, false)) if !*online && !*destroyed && *built && full && !rig => {
                    off.entry(id.clone()).or_insert((planet.clone(), ty.clone(), now));
                }
                Some((_, false)) if *destroyed => {
                    lost.entry(id.clone()).or_insert((planet.clone(), ty.clone(), now));
                }
                _ => {}
            }
        }
        if *online || *destroyed {
            off.remove(id);
        }
        seen.insert(id.clone(), (*online, *destroyed));
    }
    off.retain(|_, v| now - v.2 < E_KEEP_MS);
    lost.retain(|_, v| now - v.2 < E_KEEP_MS);
}

/// Group (planet, type, at) entries by planet: (planet, [(id, type)], first at).
fn e_group(m: &HashMap<String, (String, String, f64)>) -> Vec<(String, Vec<(String, String)>, f64)> {
    let mut by: std::collections::BTreeMap<String, (Vec<(String, String)>, f64)> = std::collections::BTreeMap::new();
    for (id, (planet, ty, at)) in m {
        let e = by.entry(planet.clone()).or_insert((Vec::new(), *at));
        e.0.push((id.clone(), ty.clone()));
        e.1 = e.1.min(*at);
    }
    by.into_iter().map(|(p, (mut v, at))| { v.sort(); (p, v, at) }).collect()
}

/// The snapshot readings E's rows need, read once a pass outside every other lock.
fn e_snapshot(pid: &str) -> (Vec<(String, String, String, bool, bool, bool)>, CmdState, Option<(String, Option<u64>, Option<u64>, Option<u64>)>) {
    use crate::mcp::perception::status;
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    let home = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.planet_id.clone()).unwrap_or_default();
    let type_name = |tid: &str| types.get(tid).map(|t| t.name.clone()).unwrap_or_default();
    crate::mcp::perception::with_snapshot(|s| {
        let place = |r: &crate::mcp::perception::StructRow| -> String {
            if r.location_type == "fleet" {
                s.fleet_row(&r.location_id).and_then(|f| f.get("locationId")).and_then(|l| l.as_str()).map(String::from).unwrap_or_default()
            } else {
                r.location_id.clone()
            }
        };
        let mut rows = Vec::new();
        let mut cmd = CmdState { player: pid.to_string(), home: home.clone(), ships: Vec::new() };
        for r in s.structs.values().filter(|r| r.owner == pid) {
            let st = s.struct_status(&r.id);
            let ty = type_name(&r.type_id);
            let (online, destroyed, built) = (st & status::ONLINE != 0, st & status::DESTROYED != 0, st & status::BUILT != 0);
            if ty.eq_ignore_ascii_case("command ship") && !destroyed {
                cmd.ships.push((r.id.clone(), place(r), online, built));
            }
            rows.push((r.id.clone(), place(r), ty, online, destroyed, built));
        }
        let i_ore = crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "ore");
        let planet = (!home.is_empty()).then(|| {
            let left = i_ore.and_then(|i| s.grid.get(&home).map(|a| a[i]));
            let max = s.planet_row(&home).and_then(|r| r.get("maxOre")).and_then(|v| v.as_str().and_then(|x| x.parse().ok()).or_else(|| v.as_u64()));
            (home.clone(), left, max, s.grid_attr(pid, "ore"))
        });
        (rows, cmd, planet)
    })
    .unwrap_or_else(|| (Vec::new(), CmdState::default(), None))
}

/// E's rows for this pass. `before` = the rows already gathered (an app-made invitation covers its guild).
fn e_rows(before: &[NeedRow], now: f64) -> Vec<NeedRow> {
    let pid = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    if pid.is_empty() {
        return Vec::new();
    }
    let p = power();
    let full = p.as_ref().map(|p| p.supply_mw > 0.0 && p.draw_mw >= p.supply_mw * 0.95).unwrap_or(false);
    let (structs, cmd, planet) = e_snapshot(&pid);
    let (off, lost) = {
        let (Ok(mut seen), Ok(mut off), Ok(mut lost)) = (E_SEEN.lock(), E_OFF.lock(), E_LOST.lock()) else { return Vec::new() };
        if !structs.is_empty() {
            e_transitions(&mut seen, &mut off, &mut lost, &structs, full, now);
        }
        (e_group(&off), e_group(&lost))
    };
    let mut out = Vec::new();
    out.extend(cmd_down_rows(&cmd));
    out.extend(p.as_ref().and_then(over_power_row));
    out.extend(went_off_rows(&off.into_iter().map(|(planet, structs, at)| WentOff { player: pid.clone(), planet, structs, since_ms: Some(at) }).collect::<Vec<_>>()));
    let rebuild_on = crate::mcp::policy::POLICY_ENGINE.read().map(|e| e.is_enabled("auto_rebuild_losses")).unwrap_or(true);
    out.extend(lost_rows(&lost.into_iter().map(|(planet, structs, at)| Lost { player: pid.clone(), planet, structs, since_ms: Some(at) }).collect::<Vec<_>>(), rebuild_on));
    if let Some((home, left, max, stored)) = planet {
        out.extend(drained_row(&pid, &home, left, max, stored));
    }
    let covered: Vec<String> = before
        .iter()
        .filter(|r| r.kind == NeedKind::Invite)
        .filter_map(|r| r.plan.args.get("guild_id").and_then(|g| g.as_str()).map(String::from))
        .collect();
    if let Ok(s) = SLOW.lock() {
        out.extend(rent_ending_rows(&s.rentals, e_block_secs()));
        out.extend(chain_invite_rows(&s.invites, &covered));
        out.extend(jailed_rows(&s.jailed));
    }
    // G1: an ask made while short clears once the asker's power is back. The
    // snapshot is read with the asks' lock released.
    let asked: Vec<PowerAsk> = POWER_ASKS.lock().map(|v| v.clone()).unwrap_or_default();
    let back: Vec<String> = asked
        .iter()
        .filter(|a| a.short_mw > 0.0 && matches!(crate::matrix::power_ask::short_of(&a.player), Some(s) if s <= 0.0))
        .map(|a| a.player.clone())
        .collect();
    if let Ok(mut asks) = POWER_ASKS.lock() {
        asks.retain(|a| now - a.at_ms < POWER_ASK_TTL_MS && !back.contains(&a.player));
        out.extend(power_ask_rows(&asks, now));
    }
    out
}

/// A reactor is read for jail this often (the infusion read walks the armada).
const JAILED_TTL_MS: f64 = 600_000.0;

/// The slow pass's E reads: the primary's rentals, invitations to it, its jailed reactors (each soft).
async fn e_slow(client: &crate::mcp::cosmos_client::CosmosClient, me: &str, slow: &mut Slow) {
    if me.is_empty() {
        return;
    }
    if let Ok(v) = crate::mcp::terminal::terminal_agreements(me.to_string(), None).await {
        slow.rentals = v["bought"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .filter(|a| a["active"] == true && a["owner"].as_str() == Some(me))
            .map(|a| {
                let seller = a["counterparty"].as_str().unwrap_or("").to_string();
                Rental {
                    id: a["id"].as_str().unwrap_or("").to_string(),
                    provider: a["provider_id"].as_str().unwrap_or("").to_string(),
                    seller_name: if seller.is_empty() { String::new() } else { name_of(&seller) },
                    seller,
                    capacity_mw: a["capacity"].as_f64().unwrap_or(0.0),
                    blocks_left: a["blocks_remaining"].as_u64().unwrap_or(0),
                    allocation: a["allocation_id"].as_str().unwrap_or("").to_string(),
                }
            })
            .filter(|r| !r.id.is_empty())
            .collect();
    }
    slow.invites = crate::mcp::guild_membership::pending(client)
        .await
        .into_iter()
        .filter(|a| a.player == me && a.kind == "invite")
        .map(|a| ChainInvite {
            guild_name: { let n = name_of(&a.guild); if n == a.guild { String::new() } else { n } },
            proposer_name: if a.proposer.is_empty() { String::new() } else { name_of(&a.proposer) },
            guild: a.guild,
            proposer: a.proposer,
            substation: a.substation,
        })
        .collect();
    let (prev, at) = SLOW.lock().map(|s| (s.jailed.clone(), s.jailed_at)).unwrap_or_default();
    if now_millis() - at < JAILED_TTL_MS {
        slow.jailed = prev;
        slow.jailed_at = at;
    } else {
        slow.jailed_at = now_millis();
        slow.jailed = match crate::mcp::tools::infusions::mcp_infusions().await {
            Ok(v) => v["infusions"]
                .as_array()
                .cloned()
                .unwrap_or_default()
                .iter()
                .filter(|i| i["player_id"].as_str() == Some(me) && i["validator_jailed"] == true)
                .map(|i| Jailed {
                    player: me.to_string(),
                    reactor: i["destination_id"].as_str().unwrap_or("").to_string(),
                    label: i["destination_label"].as_str().unwrap_or("").to_string(),
                    fuel_ualpha: i["fuel_ualpha"].as_f64().or_else(|| i["fuel_ualpha"].as_str().and_then(|x| x.parse().ok())).unwrap_or(0.0),
                })
                .collect(),
            Err(_) => prev,
        };
    }
}

#[cfg(test)]
mod e_tests {
    use super::*;

    #[test]
    fn a_rental_inside_the_hour_is_a_renew_row() {
        let r = Rental { id: "11-412".into(), provider: "10-88".into(), seller: "1-1204".into(), seller_name: "Sable".into(), capacity_mw: 500_000.0, blocks_left: 466, allocation: "6-412".into() };
        let rows = rent_ending_rows(&[r.clone(), Rental { blocks_left: 5_000, id: "11-9".into(), ..r.clone() }], 5.28);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, NeedKind::RentEnding);
        assert_eq!(rows[0].title, "Sable's rental ends");
        assert_eq!(rows[0].plan.act, "renew");
        assert_eq!(rows[0].plan.args["agreement_id"], "11-412");
        assert_eq!(rows[0].room, Room::Industry);
    }

    #[test]
    fn over_power_only_when_draw_exceeds_supply() {
        let mut p = Power { player: "1-194".into(), name: "Meridian".into(), draw_mw: 168e9, supply_mw: 166e9, wallet_g: None, reserve_g: 0.0 };
        assert_eq!(over_power_row(&p).unwrap().plan.act, "infuse");
        p.draw_mw = 160e9;
        assert!(over_power_row(&p).is_none());
    }

    #[test]
    fn a_struct_that_goes_off_with_power_full_is_kept_until_back_on() {
        let (mut seen, mut off, mut lost) = (HashMap::new(), HashMap::new(), HashMap::new());
        let rig = |online: bool| vec![("5-30".to_string(), "2-223".to_string(), "Ore Extractor".to_string(), online, false, true)];
        e_transitions(&mut seen, &mut off, &mut lost, &rig(true), true, 0.0);
        e_transitions(&mut seen, &mut off, &mut lost, &rig(false), true, 1.0);
        assert!(off.is_empty(), "a rig that finished its day's step is not news");
        seen.clear();
        let row = |online: bool, destroyed: bool| vec![("5-31".to_string(), "2-223".to_string(), "Tank".to_string(), online, destroyed, true)];
        e_transitions(&mut seen, &mut off, &mut lost, &row(true, false), true, 0.0);
        e_transitions(&mut seen, &mut off, &mut lost, &row(false, false), true, 1.0);
        assert!(off.contains_key("5-31"));
        let rows = went_off_rows(&e_group(&off).into_iter().map(|(planet, structs, at)| WentOff { player: "1-194".into(), planet, structs, since_ms: Some(at) }).collect::<Vec<_>>());
        assert_eq!(rows[0].title, "1 went off · 2-223");
        assert_eq!(rows[0].plan.args["struct_ids"][0], "5-31");
        e_transitions(&mut seen, &mut off, &mut lost, &row(true, false), true, 2.0);
        assert!(off.is_empty());
    }

    #[test]
    fn turning_a_struct_off_with_power_to_spare_raises_nothing() {
        let (mut seen, mut off, mut lost) = (HashMap::new(), HashMap::new(), HashMap::new());
        let row = |online: bool| vec![("5-31".to_string(), "2-223".to_string(), String::new(), online, false, true)];
        e_transitions(&mut seen, &mut off, &mut lost, &row(true), false, 0.0);
        e_transitions(&mut seen, &mut off, &mut lost, &row(false), false, 1.0);
        assert!(off.is_empty());
    }

    #[test]
    fn a_destroyed_struct_is_lost_only_while_rebuild_is_off() {
        let (mut seen, mut off, mut lost) = (HashMap::new(), HashMap::new(), HashMap::new());
        let row = |destroyed: bool| vec![("5-40".to_string(), "2-223".to_string(), "Tank".to_string(), !destroyed, destroyed, true)];
        e_transitions(&mut seen, &mut off, &mut lost, &row(false), false, 0.0);
        e_transitions(&mut seen, &mut off, &mut lost, &row(true), false, 1.0);
        let sets: Vec<Lost> = e_group(&lost).into_iter().map(|(planet, structs, at)| Lost { player: "1-194".into(), planet, structs, since_ms: Some(at) }).collect();
        assert_eq!(lost_rows(&sets, false)[0].title, "1 struct lost");
        assert!(lost_rows(&sets, true).is_empty());
    }

    #[test]
    fn the_command_ship_rows() {
        let mut c = CmdState { player: "1-194".into(), home: "2-223".into(), ships: vec![("5-1".into(), "2-223".into(), false, true)] };
        let r = cmd_down_rows(&c);
        assert_eq!((r[0].plan.act.as_str(), r[0].title.as_str()), ("activate", "2-223 is open"));
        c.ships[0].2 = true;
        assert!(cmd_down_rows(&c).is_empty());
        c.ships.clear();
        assert_eq!(cmd_down_rows(&c)[0].plan.act, "build");
        c.ships.push(("5-2".into(), "2-223".into(), false, false));
        assert!(cmd_down_rows(&c).is_empty(), "a Command Ship still being built is waited for");
    }

    #[test]
    fn drained_needs_a_real_reading() {
        assert!(drained_row("1-194", "2-223", Some(0), Some(5), Some(412)).is_some_and(|r| r.reason.contains("refine it first")));
        assert!(drained_row("1-194", "2-223", Some(0), Some(5), Some(0)).is_some_and(|r| r.reason.contains("none stored")));
        assert!(drained_row("1-194", "2-223", None, Some(5), None).is_none());
        assert!(drained_row("1-194", "2-223", Some(0), None, None).is_none());
        assert!(drained_row("1-194", "2-223", Some(3), Some(5), None).is_none());
    }

    #[test]
    fn a_chain_invitation_the_app_already_shows_is_not_doubled() {
        let i = ChainInvite { guild: "0-2".into(), guild_name: "Tidewright".into(), proposer: "1-77".into(), proposer_name: "Grimsby".into(), substation: "4-9".into() };
        assert_eq!(chain_invite_rows(&[i.clone()], &[])[0].title, "Tidewright invites you");
        assert!(chain_invite_rows(&[i], &["0-2".to_string()]).is_empty());
    }

    #[test]
    fn jailed_and_asks() {
        let j = Jailed { player: "1-194".into(), reactor: "3-12".into(), label: String::new(), fuel_ualpha: 28_438e6 };
        assert_eq!(jailed_rows(&[j])[0].plan.act, "migrate");
        let a = PowerAsk { player: "1-1560".into(), name: "Wren".into(), need_mw: 9_000.0, substation: "4-3".into(), at_ms: 0.0, ..Default::default() };
        assert_eq!(power_ask_rows(&[a.clone()], 1.0)[0].title, "Wren asks for power");
        assert!(power_ask_rows(&[a], POWER_ASK_TTL_MS + 1.0).is_empty());
    }

    /// G1: the row an ask raises carries the ask it answers and the
    /// station-wide power that lifts the asker by what they asked; it stands a
    /// day; an answer clears it here.
    #[test]
    fn g1_power_ask_row_and_clear() {
        let a = PowerAsk { player: "1-77001".into(), name: "Larch".into(), need_mw: 4_000.0, substation: "4-3".into(), at_ms: 0.0, event: "$ask1".into(), short_mw: 20_000.0, connections: 4_852 };
        let r = &power_ask_rows(&[a.clone()], 1.0)[0];
        assert_eq!((r.key.as_str(), r.title.as_str(), r.room), ("power-ask:1-77001", "Larch asks for power", Room::Industry));
        assert_eq!(r.plan.args["ask_event"], json!("$ask1"));
        assert_eq!(r.plan.args["add_mw"], json!(21_564_445.0));
        assert_eq!(r.plan.args["short_mw"], json!(20_000.0));
        assert_eq!(r.since_ms, Some(0.0));
        assert!(!power_ask_rows(&[a.clone()], 23.0 * 3_600_000.0).is_empty(), "still there at 23 h");
        let bare = PowerAsk { connections: 0, event: String::new(), short_mw: 0.0, ..a.clone() };
        let b = &power_ask_rows(&[bare], 1.0)[0];
        assert!(b.plan.args.get("add_mw").is_none() && b.plan.args.get("ask_event").is_none(), "nothing invented");

        note_power_ask(a.clone());
        assert!(power_asks().iter().any(|x| x.player == "1-77001"));
        clear_power_ask("1-77001", "$other");
        assert!(power_asks().iter().any(|x| x.player == "1-77001"), "an answer to another ask clears nothing");
        clear_power_ask("1-77001", "$ask1");
        assert!(!power_asks().iter().any(|x| x.player == "1-77001"));
    }
}

// ── r24 S2 · Scope ───────────────────────────────────────────────────────────
// SCOPE ▾ (Me · Armada · Guild ‹each› · Galaxy) sorts rows into "in" and
// "outside"; it never removes a row from the count, and never touches a
// row's plan or who signs it (CANON "Scope never changes a plan").

/// The scopes a row sits in; Galaxy holds every row.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct RowScope {
    pub me: bool,
    pub armada: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub guilds: Vec<String>,
}

/// Which scopes `row` sits in. Its owner is the player its plan signs as or
/// its subject's owner (a raid or Command Ship row with neither is the
/// primary's); a dark substation is the armada's when one of ours is on it
/// and belongs to the guilds `sub_guilds` names; a join request belongs to
/// its guild only. Pure.
pub fn row_scope(row: &NeedRow, primary: Option<&str>, team: &std::collections::HashSet<String>, sub_guilds: &dyn Fn(&str) -> Vec<String>) -> RowScope {
    let arg = |k: &str| row.plan.args.get(k).and_then(|v| v.as_str()).map(str::to_string).filter(|s| !s.is_empty());
    let mut rs = RowScope::default();
    match row.kind {
        NeedKind::Join => {
            if let Some(g) = arg("guild").or_else(|| arg("guild_id")) {
                rs.guilds.push(g);
            }
        }
        NeedKind::Dark => {
            rs.armada = true;
            rs.guilds = sub_guilds(&row.subject.id);
        }
        NeedKind::RaidAdvise => {}
        // A guild's rally or War plan belongs to its guild (and to me: it waits on me).
        NeedKind::Rally | NeedKind::WarPlan | NeedKind::Invite => {
            rs.me = true;
            rs.armada = true;
            if let Some(g) = arg("guild").or_else(|| arg("guild_id")) {
                rs.guilds.push(g);
            }
        }
        NeedKind::RaidOnUs | NeedKind::Response | NeedKind::Unguarded | NeedKind::Agent => {
            let owner = arg("player").filter(|p| p != "primary").or_else(|| row.subject.owner.clone()).or_else(|| primary.map(String::from));
            if let Some(o) = owner {
                rs.me = primary == Some(o.as_str());
                rs.armada = rs.me || team.contains(&o);
            }
        }
        // E (app round 5): the primary's own losses and deadlines are mine; an invitation also its guild's;
        // a guild-mate's ask for power is the guild's and the armada's.
        NeedKind::RentEnding | NeedKind::OverPower | NeedKind::WentOff | NeedKind::CmdShipDown | NeedKind::StructsLost
        | NeedKind::Drained | NeedKind::ReactorJailed => {
            rs.me = true;
            rs.armada = true;
        }
        NeedKind::ChainInvite => {
            rs.me = true;
            rs.armada = true;
            if let Some(g) = arg("guild_id") {
                rs.guilds.push(g);
            }
        }
        NeedKind::PowerAsk => {
            rs.armada = true;
        }
    }
    rs
}

/// Whether a row tagged `rs` is in `scope`.
pub fn row_in(rs: &RowScope, scope: &crate::mcp::viz::Scope) -> bool {
    use crate::mcp::viz::Scope;
    match scope {
        Scope::Me => rs.me,
        Scope::Armada => rs.armada,
        Scope::Guild(g) => rs.guilds.iter().any(|x| x == g),
        Scope::Galaxy => true,
    }
}

/// The reply: every row as it is (each tagged with its `scope`), the count
/// of every row, the keys in `scope`, and how many rows each scope holds
/// (the SCOPE ▾ menu's badges). Pure.
pub fn scoped_reply(rows: &[NeedRow], tags: &[RowScope], scope: &crate::mcp::viz::Scope, status: &[StatusLine]) -> Value {
    let mut guilds: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for t in tags {
        for g in &t.guilds {
            *guilds.entry(g.clone()).or_insert(0) += 1;
        }
    }
    let out: Vec<Value> = rows
        .iter()
        .zip(tags)
        .map(|(r, t)| {
            let mut v = serde_json::to_value(r).unwrap_or(Value::Null);
            v["scope"] = serde_json::to_value(t).unwrap_or(Value::Null);
            v
        })
        .collect();
    json!({
        "count": rows.len(),
        "rows": out,
        "status": status,
        "scope": scope.key(),
        "in_scope": rows.iter().zip(tags).filter(|(_, t)| row_in(t, scope)).map(|(r, _)| r.key.clone()).collect::<Vec<_>>(),
        "scopes": {
            "me": tags.iter().filter(|t| t.me).count(),
            "armada": tags.iter().filter(|t| t.armada).count(),
            "galaxy": rows.len(),
            "guilds": guilds,
        },
    })
}

/// The guilds of our players on a substation (the snapshot).
fn sub_guilds_live(team: &std::collections::HashSet<String>) -> impl Fn(&str) -> Vec<String> + '_ {
    move |sub: &str| {
        crate::mcp::perception::with_snapshot(|s| {
            let str_of = |v: Option<&Value>, a: &str, b: &str| {
                v.and_then(|r| r.get(a).or_else(|| r.get(b))).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from)
            };
            let mut out: Vec<String> = team
                .iter()
                .filter(|p| str_of(s.player_row(p), "substationId", "substation_id").as_deref() == Some(sub))
                .filter_map(|p| str_of(s.player_row(p), "guildId", "guild_id"))
                .collect();
            out.sort();
            out.dedup();
            out
        })
        .unwrap_or_default()
    }
}

/// `mcp_needs_you({scope?})` → `{rows, count, status, scope, in_scope,
/// scopes}`. `count` is every row (a scope never hides one from the count);
/// `status` holds the uncounted lines under them (Power's trouble); each
/// row carries its `scope` tags, `in_scope` the keys in the asked scope
/// (default Armada).
#[tauri::command(async)]
pub fn mcp_needs_you(scope: Option<String>) -> Value {
    let sc = match crate::mcp::viz::Scope::parse(scope.as_deref()) {
        Ok(s) => s,
        Err(_) => crate::mcp::viz::Scope::Galaxy,
    };
    let rows = refresh();
    let ctx = crate::mcp::viz::Ctx::live(now_millis());
    let subs = sub_guilds_live(&ctx.team);
    let tags: Vec<RowScope> = rows.iter().map(|r| row_scope(r, ctx.primary.as_deref(), &ctx.team, &subs)).collect();
    let mut out = scoped_reply(&rows, &tags, &sc, &status());
    out["raided"] = json!(raided_planets());
    crate::mcp::planet_names::annotate(&mut out); // `planet_name` beside each `planet_id` a plan carries
    out
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn shot(planet: &str) -> ShotPlan {
        ShotPlan {
            planet: planet.into(),
            target: "5-3185".into(),
            target_label: "Command Ship 5-3185".into(),
            target_hp: 4.0,
            shooter: "5-9040".into(),
            shooter_type: Some("Starfighter".into()),
            player: None,
            owner_name: "Vesk".into(),
            weapon: "primary".into(),
            damage: 2.0,
            have: 3,
            at_ms: 1.0,
        }
    }

    #[test]
    fn a_raid_on_us_takes_responses_shot_as_its_one_act() {
        let raids = vec![RaidOnUs { planet: "2-4410".into(), raider_name: Some("Kestrin".into()), shield: Some(12), since_ms: None }];
        let mut shots = HashMap::new();
        shots.insert("2-4410".to_string(), shot("2-4410"));
        let rows = raid_on_us_rows(&raids, &shots);
        assert_eq!(rows.len(), 1);
        let r = &rows[0];
        assert_eq!(r.title, "Raid on us · 2-4410");
        assert_eq!(r.subject.kind, "raid");
        assert_eq!(r.reason, "Kestrin at 2-4410 · shield 12 · Response on advise");
        assert_eq!(r.plan.label, "Attack Command Ship 5-3185 · Starfighter 5-9040 · HP 4 → 2 · charge Vesk 3 → 0");
        assert_eq!(r.plan.key, "cmd-enter", "no Undo returns a shot");
        assert_eq!(r.plan.args["player"], "primary");
        // Covered, so Response adds no second row for the same planet.
        assert!(response_rows(&shots, &["2-4410".to_string()]).is_empty());
        // Without a plan the row opens the Map.
        let rows = raid_on_us_rows(&raids, &HashMap::new());
        assert_eq!((rows[0].plan.act.as_str(), rows[0].plan.key), ("map", "open"));
    }

    #[test]
    fn a_response_plan_outside_a_watched_raid_is_its_own_row() {
        let mut shots = HashMap::new();
        shots.insert("2-77".to_string(), shot("2-77"));
        let rows = response_rows(&shots, &[]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].key, "response:2-77");
        assert_eq!(rows[0].plan.act, "attack");
    }

    #[test]
    fn raids_advise_one_row_that_opens_its_ticket() {
        let rows = raid_advise_rows(&[RaidPlan { planet: "2-8812".into(), owner_name: "Halcyon".into(), ore: 2340.4, why: "shield 0".into(), at_ms: 5.0 }]);
        assert_eq!(rows[0].title, "Raid · 2-8812");
        assert_eq!(rows[0].reason, "Halcyon · 2340 ore · shield 0");
        assert_eq!((rows[0].plan.label.as_str(), rows[0].plan.key), ("Raid 2-8812", "open"));
    }

    fn cmd() -> CmdShip {
        CmdShip {
            id: "5-9021".into(),
            owner: "1-195".into(),
            owner_name: "Vesk".into(),
            hp: Some(4),
            max_hp: Some(6),
            defenders: 0,
            planet: Some("2-4410".into()),
            raided_by: Some(Some("Kestrin".into())),
            guards: vec![("5-9040".into(), Some("Starfighter".into()), true)],
            have: 9,
            since_ms: None,
        }
    }

    #[test]
    fn an_unguarded_command_ship_after_a_raid_is_the_b1_guard_row() {
        let rows = unguarded_rows(&[cmd()]);
        assert_eq!(rows.len(), 1);
        let r = &rows[0];
        assert_eq!(r.title, "Command Ship · 5-9021");
        assert_eq!(r.reason, "unguarded · HP 4 of 6 · Kestrin can hit 2-4410 · Starfighter 5-9040 ready");
        assert_eq!(r.plan.label, "Guard 5-9021 with 5-9040 · charge Vesk 5 → 0", "a battery prints 5 at most");
        assert_eq!(r.plan.key, "enter", "Clear guard undoes it");
        assert_eq!(r.plan.act, "defend");
        assert_eq!(r.plan.args, json!({ "player": "1-195", "defender_id": "5-9040", "protected_id": "5-9021" }));
        assert_eq!(r.plan.charge, Some(Charge { owner: "Vesk".into(), from: 5, to: 0 }));
    }

    #[test]
    fn a_guarded_or_never_raided_or_guardless_command_ship_needs_nothing() {
        let mut c = cmd();
        c.defenders = 1;
        assert!(unguarded_rows(&[c]).is_empty());
        let mut c = cmd();
        c.raided_by = None;
        assert!(unguarded_rows(&[c]).is_empty());
        let mut c = cmd();
        c.guards.clear();
        assert!(unguarded_rows(&[c]).is_empty());
        let mut c = cmd();
        c.guards = vec![("5-9040".into(), Some("Starfighter".into()), false)];
        let r = &unguarded_rows(&[c])[0];
        assert_eq!((r.plan.label.as_str(), r.plan.key), ("Activate 5-9040, then Guard", "open"));
    }

    // B13 (CANON sign-off polish): under reserve, Power is an uncounted
    // status line with its room's door and no plan, never a counted row.
    #[test]
    fn under_reserve_power_is_a_status_line_not_a_counted_row() {
        let p = Power {
            player: "1-195".into(),
            name: "Vesk".into(),
            draw_mw: 16_900_000.0,
            supply_mw: 18_400_000.0,
            wallet_g: Some(458.0),
            reserve_g: 500.0,
        };
        let l = power_status(&p).unwrap();
        assert_eq!(l.words, "92% used · 42g under reserve");
        assert_eq!(l.title, "Power · Vesk · 1-195");
        assert_eq!((l.subject.kind.as_str(), l.subject.id.as_str(), l.subject.label.as_deref()), ("player", "1-195", Some("Vesk")), "the owner's face");
        assert_eq!((l.door.label.as_str(), l.door.kind.as_str(), l.door.id.as_str()), ("Power", "section", "power"));
        assert_eq!(l.room, Room::Industry);
        let v = serde_json::to_value(&l).unwrap();
        assert!(v.get("plan").is_none(), "no plan: nothing is infused from the reserve");
        // Above the reserve (or unread) it says what is free; calm says nothing.
        let above = Power { wallet_g: Some(900.0), ..Power { player: "1-195".into(), name: "Vesk".into(), draw_mw: 18_400_000.0, supply_mw: 19_900_000.0, wallet_g: None, reserve_g: 500.0 } };
        assert_eq!(power_status(&above).unwrap().words, "92% used · 1.5KW free");
        let calm = Power { draw_mw: 16_900_000.0, ..above };
        assert!(power_status(&calm).is_none(), "85% is no trouble");
    }

    /// CANON's four rows at 2,591,340: Guard (Military), Feed North Ring
    /// (Industry), Saltglass → Orbital Hydro and Wren → Ashfall (Guilds &
    /// Galaxy). Rooms 0/1/1/2/0, Needs you 4; Power is not among them.
    #[test]
    fn canon_rows_count_four_by_room() {
        let mut rows = unguarded_rows(&[cmd()]);
        rows.extend(dark_rows(&[DarkSub { id: "4-7".into(), share_mw: 1_500_000.0, dark_named: vec!["Fenwick".into(), "Orrin".into()], dark_replicants: 4, need_mw: 2_000_000.0, connections: 24, dark_ours: 4, dark: Vec::new(), sized: None }]));
        rows.extend(join_rows(&[
            GuildAsks { guild: "0-1".into(), guild_name: "Orbital Hydro".into(), held_by: "1-195".into(), substation: "4-9".into(), asks: vec![("1-3402".into(), "Saltglass".into(), Some(6.0))] },
            GuildAsks { guild: "0-18".into(), guild_name: "Ashfall".into(), held_by: "1-5124".into(), substation: "4-31".into(), asks: vec![("1-6011".into(), "Wren".into(), Some(5.0))] },
        ]));
        assert_eq!(rows.len(), 4);
        let count = |room: Room| rows.iter().filter(|r| r.room == room).count();
        assert_eq!([count(Room::Now), count(Room::Industry), count(Room::Military), count(Room::Galaxy), count(Room::System)], [0, 1, 1, 2, 0]);
        let v = serde_json::to_value(&rows[0]).unwrap();
        assert_eq!((v["room"].as_str(), v["kind"].as_str()), (Some("military"), Some("unguarded")));
    }

    fn canon_rows() -> Vec<NeedRow> {
        let mut rows = unguarded_rows(&[cmd()]);
        rows.extend(dark_rows(&[DarkSub { id: "4-7".into(), share_mw: 1_500_000.0, dark_named: vec!["Fenwick".into(), "Orrin".into()], dark_replicants: 4, need_mw: 2_000_000.0, connections: 24, dark_ours: 4, dark: Vec::new(), sized: None }]));
        rows.extend(join_rows(&[
            GuildAsks { guild: "0-1".into(), guild_name: "Orbital Hydro".into(), held_by: "1-195".into(), substation: "4-9".into(), asks: vec![("1-3402".into(), "Saltglass".into(), Some(6.0))] },
            GuildAsks { guild: "0-18".into(), guild_name: "Ashfall".into(), held_by: "1-5124".into(), substation: "4-31".into(), asks: vec![("1-6011".into(), "Wren".into(), Some(5.0))] },
        ]));
        rows
    }

    fn canon_tags(rows: &[NeedRow]) -> Vec<RowScope> {
        let team: std::collections::HashSet<String> = ["1-195", "1-4219", "1-5124"].iter().map(|s| s.to_string()).collect();
        let subs = |s: &str| if s == "4-7" { vec!["0-1".to_string()] } else { Vec::new() };
        rows.iter().map(|r| row_scope(r, Some("1-195"), &team, &subs)).collect()
    }

    /// CANON sign-off polish: Scope badges Me 1 · Armada 2 · Galaxy 4; the
    /// menu's guilds Orbital Hydro 2 (Saltglass, North Ring) · Ashfall 1
    /// (Wren); Scope Armada splits `2 in Armada · 2 outside Armada`.
    #[test]
    fn canon_scopes_count_me_1_armada_2_galaxy_4() {
        use crate::mcp::viz::Scope;
        let rows = canon_rows();
        let tags = canon_tags(&rows);
        let v = scoped_reply(&rows, &tags, &Scope::Armada, &[]);
        assert_eq!(v["count"], 4, "a scope never takes a row out of the count");
        assert_eq!((v["scopes"]["me"].as_u64(), v["scopes"]["armada"].as_u64(), v["scopes"]["galaxy"].as_u64()), (Some(1), Some(2), Some(4)));
        assert_eq!(v["scopes"]["guilds"]["0-1"], 2);
        assert_eq!(v["scopes"]["guilds"]["0-18"], 1);
        assert_eq!(v["in_scope"], json!(["unguarded:5-9021", "dark:4-7"]));
        let ash = scoped_reply(&rows, &tags, &Scope::Guild("0-18".into()), &[]);
        assert_eq!(ash["in_scope"], json!(["join:0-18"]));
        let me = scoped_reply(&rows, &tags, &Scope::Me, &[]);
        assert_eq!(me["in_scope"], json!(["unguarded:5-9021"]));
        let all = scoped_reply(&rows, &tags, &Scope::Galaxy, &[]);
        assert_eq!(all["in_scope"].as_array().map(|a| a.len()), Some(4));
        assert_eq!(v["rows"][0]["scope"], json!({ "me": true, "armada": true }));
        assert_eq!(v["rows"][1]["scope"], json!({ "me": false, "armada": true, "guilds": ["0-1"] }));
    }

    /// A row's plan and signer are the same under every scope: the rows
    /// array is byte for byte the same; only `in_scope` moves.
    #[test]
    fn scope_never_changes_a_rows_plan_or_signer() {
        use crate::mcp::viz::Scope;
        let rows = canon_rows();
        let tags = canon_tags(&rows);
        let scopes = [Scope::Me, Scope::Armada, Scope::Guild("0-1".into()), Scope::Guild("0-18".into()), Scope::Galaxy];
        let replies: Vec<Value> = scopes.iter().map(|s| scoped_reply(&rows, &tags, s, &[])).collect();
        for r in &replies[1..] {
            assert_eq!(r["rows"], replies[0]["rows"]);
            assert_eq!(r["count"], replies[0]["count"]);
        }
        for (i, row) in rows.iter().enumerate() {
            let v = &replies[0]["rows"][i];
            assert_eq!(v["plan"], serde_json::to_value(&row.plan).unwrap(), "the plan is the row's own");
        }
        assert_eq!(replies[0]["rows"][3]["plan"]["args"]["held_by"], "1-5124", "Wren's Approve still signs as Ashfall's founder under Scope Me");
        assert_eq!(replies[0]["rows"][0]["plan"]["args"]["player"], "1-195");
    }

    use crate::mcp::guild_membership::{held_requests_of, App};
    use crate::mcp::signer::{pick, need_of, Held, Kind, OwnerChain, Rights};

    fn held_ids() -> Vec<Held> {
        let h = |index: u32, pid: &str, name: &str, kind: Kind| Held { index, player_id: pid.into(), address: format!("structs1{index}"), name: name.into(), label: String::new(), kind };
        vec![h(0, "1-195", "Vesk", Kind::Primary), h(3015, "1-5124", "Ashfall Ops", Kind::Founder), h(3016, "1-5130", "Cinder Ops", Kind::Founder)]
    }
    fn request(guild: &str, player: &str, sub: &str) -> App {
        App { guild: guild.into(), player: player.into(), kind: "request".into(), status: "proposed".into(), proposer: player.into(), substation: sub.into() }
    }
    fn guild_obj(name: &str, request: &str) -> Value {
        json!({ "Guild": { "name": name, "joinInfusionMinimumBypassByRequest": request, "entrySubstationId": "4-31" } })
    }
    /// The rights reader's answer for `approve` on `guild`, owned by `owner`,
    /// with `rights` read for the identities scanned.
    fn resolve(guild: &str, owner: &str, rights: &[Rights]) -> crate::mcp::signer::Resolution {
        let chain = OwnerChain { object: guild.into(), owner: owner.into(), guild: Some(guild.into()), guild_owner: Some(owner.into()) };
        pick(&need_of("approve"), &chain, &held_ids(), rights)
    }

    /// A7 + C4: Wren asks to join Ashfall 0-18; the rights reader finds
    /// Ashfall Ops (the founder that owns it) holding Admit, so the row's own
    /// Approve carries `guild: 0-18` and signs as Ashfall Ops.
    #[test]
    fn wren_asks_to_join_a_founder_guild_and_gets_its_own_row() {
        let apps = vec![request("0-18", "1-6011", "4-31"), request("0-99", "1-777", ""), request("0-18", "1-195", ""), request("0-180", "1-8", "")];
        let res = resolve("0-18", "1-5124", &[]);
        let held = held_requests_of(&[("0-18".into(), guild_obj("Ashfall", "permissioned"), res)], &apps, "1-195");
        assert_eq!(held.len(), 1);
        let s = &held[0].guild.signer;
        assert_eq!((s.held.name.as_str(), s.right), ("Ashfall Ops", Some("Admit")), "the founder holds Admit");
        assert_eq!(s.words(), "Ashfall Ops · 1-5124 · your founder account · Admit");
        assert_eq!(held[0].requests.iter().map(|a| a.player.as_str()).collect::<Vec<_>>(), vec!["1-6011"], "a stranger's guild, a prefix guild (0-180) and our own ask are not rows");
        let rows = join_rows(&guild_asks(&held, |p| if p == "1-6011" { "Wren".into() } else { p.into() }));
        let r = &rows[0];
        assert_eq!((r.title.as_str(), r.reason.as_str()), ("Wren · 1-6011", "asks to join Ashfall"));
        assert_eq!((r.kind, r.room), (NeedKind::Join, Room::Galaxy));
        assert_eq!(r.plan.args["guild"], "0-18", "the Ticket signs as 0-18's answerer");
        assert_eq!(r.plan.args["guild_id"], "0-18");
        assert_eq!(r.plan.args["held_by"], "1-5124");
        assert_eq!(r.plan.label, "Approve · 4-31");
    }

    /// A founder in a guild it does not own, with no direct or rank grant of
    /// Admit, answers nothing: no row, and the guild is not held. Only a
    /// `member` request level opens answering to a plain member.
    #[test]
    fn a_founder_without_admit_gets_no_row() {
        let apps = vec![request("0-40", "1-6020", "")];
        let cinder = Rights { who: "1-5130".into(), owner: "1-9".into(), guild: "0-40".into(), rank: Some(5), ..Default::default() };
        let res = resolve("0-40", "1-9", &[cinder.clone()]);
        assert!(matches!(res.signer().map(|s| &s.via), Some(crate::mcp::signer::Via::Member { .. })), "a member, not a holder of Admit");
        let held = held_requests_of(&[("0-40".into(), guild_obj("Cinder", "permissioned"), res.clone())], &apps, "1-195");
        assert!(held.is_empty());
        assert!(join_rows(&guild_asks(&held, |p: &str| p.to_string())).is_empty());
        // A rank grant of Admit reaching rank 5 makes it a holder: one row.
        let ranked = Rights { ranked: crate::mcp::guild_admin::bits::GUILD_MEMBERSHIP, ..cinder.clone() };
        let held = held_requests_of(&[("0-40".into(), guild_obj("Cinder", "permissioned"), resolve("0-40", "1-9", &[ranked]))], &apps, "1-195");
        assert_eq!(held.len(), 1);
        assert_eq!(join_rows(&guild_asks(&held, |p: &str| p.to_string()))[0].plan.args["held_by"], "1-5130");
        // The guild's own policy may open answering to any member.
        let held = held_requests_of(&[("0-40".into(), guild_obj("Cinder", "member"), res)], &apps, "1-195");
        assert_eq!(held.len(), 1, "request level `member`");
        // A closed request level: nobody answers, not even the owner.
        let held = held_requests_of(&[("0-18".into(), guild_obj("Ashfall", "closed"), resolve("0-18", "1-5124", &[]))], &[request("0-18", "1-6011", "")], "1-195");
        assert!(held.is_empty());
    }

    #[test]
    fn join_requests_are_one_row_one_approve() {
        assert!(join_row("0-1", &[], "4-9").is_none());
        let one = join_row("0-1", &[("1-3402".into(), "Saltglass".into(), Some(7.0))], "4-9").unwrap();
        assert_eq!(one.title, "Saltglass · 1-3402");
        assert_eq!(one.reason, "asks to join");
        assert_eq!((one.plan.label.as_str(), one.plan.key), ("Approve · 4-9", "open"));
        let two = join_row(
            "0-1",
            &[("1-3402".into(), "Saltglass".into(), Some(7.0)), ("1-3410".into(), "Lumen".into(), Some(3.0))],
            "4-9",
        )
        .unwrap();
        assert_eq!(two.title, "Saltglass, Lumen · 2 ask to join");
        assert_eq!(two.plan.label, "Approve 2 · 4-9");
        assert_eq!(two.plan.args["player_ids"], json!(["1-3402", "1-3410"]));
        assert_eq!(two.since_ms, Some(3.0), "the oldest ask");
    }

    #[test]
    fn a_substation_with_dark_members_names_them_and_opens_feed() {
        let s = DarkSub {
            id: "4-7".into(),
            share_mw: 1_500_000.0,
            dark_named: vec!["Fenwick".into(), "Orrin".into()],
            dark_replicants: 4,
            need_mw: 1_800_000.0,
            connections: 24,
            dark_ours: 4,
            dark: Vec::new(),
            sized: None,
        };
        let r = &dark_rows(&[s.clone()])[0];
        assert_eq!(r.title, "Substation · 4-7");
        assert_eq!(r.reason, "Fenwick, Orrin + 4 replicants have no power · station 4-7 · share 1.5KW");
        // Unsized: no figure of its own (the Ticket it opens sizes the Feed, and
        // the live row's "+14697.7 kW" contradicted that Ticket's "+24,436 kW").
        assert_eq!((r.plan.label.as_str(), r.plan.key), ("Feed 4-7", "open"));
        assert_eq!(r.plan.args["add_mw"], json!(7_200_000.0), "the gap still travels to the Ticket as an argument");
        // Follow-up (DESIGN §3a): sized, the row prints what ⌘↵ signs, under the name.
        let sized = DarkSub {
            sized: Some((
                "Feed North Ring +90.56KW · 8KW Dockside · 86g from you".into(),
                json!({ "sources": [{ "from": "4-9", "kw": 8.0 }], "births": { "player": "1-195", "alpha": 86.0 } }),
                "North Ring".into(),
            )),
            ..s.clone()
        };
        let z = &dark_rows(&[sized])[0];
        assert_eq!(z.title, "North Ring · 4-7");
        assert_eq!((z.plan.label.as_str(), z.plan.key), ("Feed North Ring +90.56KW · 8KW Dockside · 86g from you", "cmd-enter"));
        assert_eq!(z.plan.args["substation_id"], "4-7");
        assert_eq!(z.plan.args["sources"][0]["from"], "4-9");
        assert_eq!(z.plan.args["births"]["alpha"], 86.0);
        // A size is shown only while the substation reads as it did when sized.
        let moved = DarkSub { share_mw: 1_600_000.0, ..s.clone() };
        assert_ne!(sized_print(&s), sized_print(&moved));
        let lit = DarkSub { dark_named: vec![], dark_replicants: 0, ..s };
        assert!(dark_rows(&[lit]).is_empty());
    }

    /// (a) one of the dark must be ours. Live: 1-4384, not on our roster,
    /// was the only dark player on 4-1.
    #[test]
    fn a_sized_feed_needs_one_of_ours_dark() {
        assert!(!feed_signs_in_place(0, 0.0, 27_900_000_000.0));
        assert!(feed_signs_in_place(1, 0.0, 27_900_000_000.0));
    }

    /// (b) the Feed may take at most half the primary's free power. Live:
    /// 16,319.4 kW of ~27.9 MW free (58%) — refused; half is the limit.
    #[test]
    fn a_sized_feed_takes_at_most_half_the_primarys_free_power() {
        let free = 27_900_000_000.0;
        let live = json!({ "sources": [{ "from": "1-194", "kw": 16_319.4 }] });
        let from = sized_from_mw(&live, "1-194");
        assert!((from - 16_319_400_000.0).abs() < 1.0);
        assert!(!feed_signs_in_place(1, from, free));
        assert!(feed_signs_in_place(1, free / 2.0, free));
        assert!(!feed_signs_in_place(1, free / 2.0 + 1.0, free));
        // Another source's power is not the primary's.
        let other = json!({ "sources": [{ "from": "4-9", "kw": 16_319.4 }, { "from": "1-194", "kw": 1.0 }] });
        assert_eq!(sized_from_mw(&other, "1-194"), 1_000_000.0);
        // Unknown free power: only a Feed that takes nothing from the primary.
        assert!(feed_signs_in_place(1, 0.0, 0.0));
        assert!(!feed_signs_in_place(1, 1.0, 0.0));
        assert!(!feed_signs_in_place(1, 1.0, -5.0));
    }

    #[test]
    fn an_agent_question_is_one_row_that_opens_its_answer() {
        use crate::mcp::ui_bridge::AgentAsk;
        let long = "x".repeat(200);
        let asks = vec![
            AgentAsk { id: "d1".into(), title: "Approve this plan?".into(), message: "Plan of 2 steps\n1. guard".into(),
                choices: vec![("Approve".into(), json!("approve")), ("Reject".into(), json!("reject"))], at_ms: 7.0 },
            AgentAsk { id: "d2".into(), title: "Agent asks".into(), message: long, choices: vec![("OK".into(), json!("ok"))], at_ms: 8.0 },
        ];
        let rows = agent_rows(&asks);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].key, "agent:d1");
        assert_eq!(rows[0].reason, "Plan of 2 steps");
        assert_eq!(rows[0].plan.label, "Answer");
        assert_eq!(rows[0].plan.act, "answer");
        assert_eq!(rows[0].plan.key, "open");
        assert_eq!(rows[0].plan.args["choices"][1], json!({"label": "Reject", "value": "reject"}));
        assert_eq!(rows[0].since_ms, Some(7.0));
        // One choice is the plan's own words; a long first line is cut.
        assert_eq!(rows[1].plan.label, "OK");
        assert_eq!(rows[1].reason.chars().count(), 140);
        assert!(rows[1].reason.ends_with('…'));
        // Always shown: no routing row can hide a question.
        assert_eq!(rows[0].kind.route(), None);
        assert_eq!(rows[0].room, Room::Now);
    }

    #[test]
    fn rows_serialise_to_the_contract_shape() {
        let r = &unguarded_rows(&[cmd()])[0];
        let v = serde_json::to_value(r).unwrap();
        for k in ["key", "subject", "title", "reason", "plan"] {
            assert!(v.get(k).is_some(), "{k}");
        }
        assert_eq!(v["subject"]["kind"], "struct");
        assert_eq!(v["plan"]["key"], "enter");
        assert_eq!(v["plan"]["charge"], json!({ "owner": "Vesk", "from": 5, "to": 0 }));
        assert!(v.get("since_ms").is_none());
    }

    // P6-S: the B14:3 Needs you column drops a row's needs, nothing else;
    // a row's routing row is its kind's, never its key's head.
    #[test]
    fn needs_you_follows_the_routing_table() {
        assert_eq!(NeedKind::RaidOnUs.route(), Some("raid_on_us"));
        assert_eq!(NeedKind::Response.route(), Some("raid_on_us"));
        assert_eq!(NeedKind::Join.route(), Some("join_request"));
        assert_eq!(NeedKind::Dark.route(), Some("member_offline"));
        assert_eq!(NeedKind::ReactorJailed.route(), Some("reactor_jailed"));
        assert_eq!(NeedKind::Unguarded.route(), Some("struct_unguarded"));
        assert_eq!(NeedKind::RaidAdvise.route(), None);
        let mut rows = join_rows(&[GuildAsks { guild: "0-12".into(), asks: vec![("1-1".into(), "Saltglass".into(), None)], ..Default::default() }]);
        rows.extend(unguarded_rows(&[cmd()]));
        // A row whose key looks like another kind is still routed by its kind.
        rows[1].key = "join:5-9021".into();
        let kept = routed_rows(rows.clone(), |row| row != "join_request");
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].kind, NeedKind::Unguarded);
        assert_eq!(routed_rows(rows, |_| true).len(), 2);
    }
    #[test]
    fn a_dark_row_carries_who_is_dark_and_keeps_its_first_sighting() {
        let sub = DarkSub { id: "4-1".into(), share_mw: 7_380_000.0, need_mw: 7_900_000.0, connections: 5077, dark_named: vec!["1-4384".into()],
            dark: vec![("1-4384".into(), String::new(), false), ("1-271".into(), "Dusk Heron".into(), true)], ..Default::default() };
        let mut rows = dark_rows(&[sub]);
        let args = &rows[0].plan.args;
        assert_eq!(args["dark"], json!([{ "id": "1-4384", "ours": false }, { "id": "1-271", "ours": true, "name": "Dusk Heron" }]), "an id that has no name carries none");
        assert_eq!(args["share_mw"], json!(7_380_000.0));
        let mut seen = HashMap::new();
        since_from(&mut seen, &mut rows, 100.0);
        assert_eq!(rows[0].since_ms, Some(100.0));
        let mut again = dark_rows(&[DarkSub { id: "4-1".into(), dark_named: vec!["1-4384".into()], ..Default::default() }]);
        since_from(&mut seen, &mut again, 900.0);
        assert_eq!(again[0].since_ms, Some(100.0), "the first sighting stands while the row stays");
        since_from(&mut seen, &mut [], 950.0);
        assert!(seen.is_empty(), "a row that is gone is forgotten");
    }

    #[test]
    fn ore_held_while_harvest_is_off_is_a_status_line_never_a_row() {
        let e = Economy { harvest: "off", replicate_off: true, ore: 66_152.0, holders: 2_472, player: "1-194".into(), name: "Marklifer".into() };
        let line = economy_status(&e).unwrap();
        assert_eq!(line.title, "Harvest off");
        assert_eq!(line.words, "66,152 ore unrefined · 2,472 players · Replicate off");
        assert_eq!((line.door.kind.as_str(), line.door.id.as_str()), ("section", "armada/orders/harvest"));
        assert_eq!(economy_status(&Economy { harvest: "", ..e.clone() }), None, "Harvest running: nothing to say");
        assert_eq!(economy_status(&Economy { ore: 0.0, ..e.clone() }), None, "no ore held: nothing at stake");
        assert_eq!(economy_status(&Economy { harvest: "held", replicate_off: false, holders: 1, ore: 5.0, ..e }).unwrap().words, "5 ore unrefined · 1 player");
    }

}
