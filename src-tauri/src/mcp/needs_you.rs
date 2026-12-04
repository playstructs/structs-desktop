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
//! * **Join requests** — pending requests to our guild that the signer may
//!   answer (an LCD read, refreshed every two minutes).
//! * **Substation with dark members** — a substation one of our players is
//!   on whose share leaves members dark (the snapshot's grid).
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

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeedRow {
    pub key: String,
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

fn kw(mw: f64) -> String {
    let k = mw / 1_000_000.0;
    if (k - k.round()).abs() < 0.05 {
        format!("{}", k.round() as i64)
    } else {
        format!("{k:.1}")
    }
}

fn alpha(g: f64) -> String {
    if (g - g.round()).abs() < 1e-9 {
        format!("{}", g.round() as i64)
    } else {
        format!("{}", (g * 100.0).round() / 100.0)
    }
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
            subject: Ref { kind: "struct".into(), id: s.id.clone(), label: Some(title.clone()), type_name: Some("Command Ship".into()), slot: None, owner: Some(s.owner.clone()) },
            title,
            reason: reason.join(" · "),
            plan,
            since_ms: s.since_ms,
        });
    }
    out
}

/// The primary's power, from the synced game state (milliwatts).
pub struct Power {
    pub player: String,
    pub name: String,
    pub draw_mw: f64,
    pub supply_mw: f64,
    pub commission: f64,
    pub address: Option<String>,
    pub reactor: Option<String>,
}

/// `Power used 92% · 1.5 kW free` → `Infuse 1.5 α → +1.4 kW`, sized to 85%.
pub fn power_row(p: &Power) -> Option<NeedRow> {
    if p.supply_mw <= 0.0 || p.player.is_empty() {
        return None;
    }
    let used = p.draw_mw / p.supply_mw;
    if used < 0.90 {
        return None;
    }
    let free = (p.supply_mw - p.draw_mw).max(0.0);
    let need_mw = (p.draw_mw / 0.85 - p.supply_mw).max(0.0);
    let grams = crate::mcp::energy_card::grams_for(need_mw.max(1.0), p.commission);
    let gain_mw = grams * 1_000_000.0 * (1.0 - p.commission);
    let title = format!("Power · {} · {}", p.name, p.player);
    Some(NeedRow {
        key: format!("power:{}", p.player),
        subject: Ref::new("player", &p.player, Some(p.name.clone())),
        title,
        reason: format!("Power used {}% · {} kW free", (used * 100.0).floor() as i64, kw(free)),
        plan: Plan {
            label: format!("Infuse {} α → +{} kW", alpha(grams), kw(gain_mw)),
            act: "infuse".into(),
            args: json!({
                "address": p.address,
                "reactor_id": p.reactor,
                "amount_ualpha": (grams * 1_000_000.0).round(),
            }),
            key: "cmd-enter",
            charge: None,
        },
        since_ms: None,
    })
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
        subject,
        title,
        reason: if n == 1 { "asks to join".into() } else { "ask to join".into() },
        plan: Plan {
            label: if n == 1 { format!("Approve{at}") } else { format!("Approve {n}{at}") },
            act: "approve".into(),
            args: json!({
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
            let mut args = json!({ "substation_id": s.id, "need_share_mw": s.need_mw, "add_mw": gap });
            let (label, key) = match &s.sized {
                Some((plan, sized, _)) => {
                    for k in ["sources", "births"] {
                        if let Some(v) = sized.get(k) {
                            args[k] = v.clone();
                        }
                    }
                    (plan.clone(), "cmd-enter")
                }
                None => (if gap > 0.0 { format!("Feed {} +{} kW", s.id, kw(gap)) } else { format!("Feed {}", s.id) }, "open"),
            };
            NeedRow {
                key: format!("dark:{}", s.id),
                subject: Ref::new("substation", &s.id, Some(title.clone())),
                title,
                reason: format!("share {} kW · {people} dark", kw(s.share_mw)),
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
    let slow = SLOW.lock().ok().map(|s| (s.commission, s.reactor.clone())).unwrap_or((0.04, None));
    Some(Power {
        name: name_of(&pid),
        player: pid,
        draw_mw: gs.total_load(),
        supply_mw: gs.total_capacity(),
        commission: slow.0,
        address: gs.wallet_address.clone(),
        reactor: slow.1,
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
                if ours && crate::mcp::virtual_players::role_of(&pid).is_some() {
                    d.dark_replicants += 1;
                } else {
                    d.dark_named.push(name_of(&pid));
                }
            }
            d.dark_named.sort();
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
    commission: f64,
    reactor: Option<String>,
    guild: String,
    entry_substation: String,
    asks: Vec<(String, String, Option<f64>)>,
}

static SLOW: LazyLock<Mutex<Slow>> = LazyLock::new(|| Mutex::new(Slow { commission: 0.04, ..Default::default() }));
const SLOW_TTL_MS: f64 = 120_000.0;
static SLOW_RUNNING: AtomicBool = AtomicBool::new(false);

async fn refresh_slow() {
    if SLOW_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let (me, guild) = crate::game_state::GAME_STATE
        .read()
        .map(|g| (g.player_id.clone().unwrap_or_default(), g.guild_id.clone().unwrap_or_default()))
        .unwrap_or_default();
    let mut slow = Slow { at: now_millis(), commission: 0.04, guild: guild.clone(), ..Default::default() };
    if !guild.is_empty() {
        if let Ok(gp) = crate::mcp::guild_power::resolve_guild_power(&client, &guild).await {
            slow.commission = gp.reactor_commission;
            slow.reactor = Some(gp.reactor_id.clone()).filter(|r| !r.is_empty());
            slow.entry_substation = gp.substation_id.clone();
        }
        let requests: Vec<crate::mcp::guild_membership::App> = crate::mcp::guild_membership::pending(&client)
            .await
            .into_iter()
            .filter(|a| a.guild == guild && a.kind == "request" && a.player != me)
            .collect();
        if !requests.is_empty() {
            let may_answer = match crate::mcp::guild_membership::standing(&client, &guild).await {
                Ok((st, g)) => st.can_answer(&crate::mcp::guild_membership::Policy::from_guild(&g)),
                Err(_) => false,
            };
            if may_answer {
                slow.asks = requests.iter().map(|a| (a.player.clone(), name_of(&a.player), None)).collect();
                if let Some(sub) = requests.iter().map(|a| a.substation.clone()).find(|s| !s.is_empty()) {
                    slow.entry_substation = sub;
                }
            }
        }
    }
    if let Ok(mut s) = SLOW.lock() {
        // Keep when each ask was first seen.
        for a in slow.asks.iter_mut() {
            a.2 = s.asks.iter().find(|b| b.0 == a.0).and_then(|b| b.2).or(Some(now_millis()));
        }
        *s = slow;
    }
    refresh_sized().await;   // Follow-up
    SLOW_RUNNING.store(false, Ordering::SeqCst);
    nudge();
}

// ── Assembly ─────────────────────────────────────────────────────────────────

/// Every row, in the order Sitrep draws them: threats first, then the
/// player's own power, then the guild's asks.
pub fn compute() -> Vec<NeedRow> {
    let now = now_millis();
    let shots = live_shots(now);
    let raids = raids_on_us();
    let covered: Vec<String> = raids.iter().map(|r| r.planet.clone()).collect();
    let mut rows = Vec::new();
    rows.extend(raid_on_us_rows(&raids, &shots));
    rows.extend(response_rows(&shots, &covered));
    rows.extend(unguarded_rows(&cmd_ships()));
    rows.extend(raid_advise_rows(&live_raids(now)));
    if let Some(p) = power() {
        rows.extend(power_row(&p));
    }
    if let Ok(s) = SLOW.lock() {
        rows.extend(join_row(&s.guild, &s.asks, &s.entry_substation));
    }
    rows.extend(dark_rows(&dark_subs()));
    // One row per key, first wins.
    let mut seen = std::collections::HashSet::new();
    rows.retain(|r| seen.insert(r.key.clone()));
    rows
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
static DIRTY: AtomicBool = AtomicBool::new(true);
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

/// Something a row may depend on changed: recompute soon (≤ 3 s).
pub fn nudge() {
    DIRTY.store(true, Ordering::Relaxed);
}

// ── P6-S · the routing table's Needs you column (B14:3) ──────────────────────

/// Pure: the routing row a Needs-you key belongs to (`None`: always shown).
pub fn route_of_key(key: &str) -> Option<&'static str> {
    let head = key.split(':').next().unwrap_or("");
    Some(match head {
        "raid-on-us" | "response" => "raid_on_us",
        "unguarded" => "struct_unguarded",
        "power" => "power_used",
        "join" => "join_request",
        "dark" => "member_offline",
        _ => return None,
    })
}

/// Pure: drop the rows whose routing row has Needs you off.
pub fn routed_rows(rows: Vec<NeedRow>, needs_on: impl Fn(&str) -> bool) -> Vec<NeedRow> {
    rows.into_iter().filter(|r| route_of_key(&r.key).map_or(true, |row| needs_on(row))).collect()
}

static PRESENT: LazyLock<Mutex<std::collections::HashSet<String>>> = LazyLock::new(|| Mutex::new(std::collections::HashSet::new()));

/// Fire each row that has just appeared (its Alert / HUD / Sound, and the
/// OS banner for rows whose source has no channel of its own).
fn fire_new(rows: &[NeedRow]) {
    let now: std::collections::HashSet<String> = rows.iter().map(|r| r.key.clone()).collect();
    let fresh: Vec<&NeedRow> = {
        let mut p = PRESENT.lock().unwrap_or_else(|e| e.into_inner());
        let f = rows.iter().filter(|r| !p.contains(&r.key)).collect();
        *p = now;
        f
    };
    for r in fresh {
        let Some(row) = route_of_key(&r.key) else { continue };
        let os_here = matches!(row, "struct_unguarded" | "member_offline");
        let words = format!("{} · {}", r.title, r.reason);
        let cause = format!("{}@{}", r.key, now_millis() as u64);
        crate::notifications::fire(row, &cause, &words, Some(&r.subject.id), os_here);
    }
}

/// Recompute; tell the windows when the rows changed. Returns the rows.
pub fn refresh() -> Vec<NeedRow> {
    let all = compute();
    fire_new(&all);   // P6-S
    let rows = routed_rows(all, |row| crate::notifications::routed(row, "needs"));   // P6-S
    COUNT.store(rows.len(), Ordering::Relaxed);
    let keys: Vec<String> = rows.iter().map(|r| format!("{}|{}|{}", r.key, r.reason, r.plan.label)).collect();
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

/// `mcp_needs_you()` → `{rows, count}`.
#[tauri::command(async)]
pub fn mcp_needs_you() -> Value {
    let rows = refresh();
    json!({ "count": rows.len(), "rows": rows })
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

    #[test]
    fn power_at_ninety_percent_infuses_back_to_eighty_five() {
        let p = Power {
            player: "1-195".into(),
            name: "Vesk".into(),
            draw_mw: 18_400_000.0,
            supply_mw: 19_900_000.0,
            commission: 0.04,
            address: Some("structs1x".into()),
            reactor: Some("3-1".into()),
        };
        let r = power_row(&p).unwrap();
        assert_eq!(r.title, "Power · Vesk · 1-195");
        assert_eq!(r.reason, "Power used 92% · 1.5 kW free");
        // 18.4 / 0.85 − 19.9 = 1.747 kW needed → 1.82 α at 4% → +1.7 kW.
        assert_eq!(r.plan.label, "Infuse 1.82 α → +1.7 kW");
        assert_eq!(r.plan.key, "cmd-enter", "no Undo returns an infuse");
        assert_eq!(r.plan.args["reactor_id"], "3-1");
        let calm = Power { draw_mw: 16_900_000.0, ..p };
        assert!(power_row(&calm).is_none(), "85% needs nothing");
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
            sized: None,
        };
        let r = &dark_rows(&[s.clone()])[0];
        assert_eq!(r.title, "Substation · 4-7");
        assert_eq!(r.reason, "share 1.5 kW · Fenwick, Orrin + 4 replicants dark");
        assert_eq!((r.plan.label.as_str(), r.plan.key), ("Feed 4-7 +7.2 kW", "open"));
        // Follow-up (DESIGN §3a): sized, the row prints what ⌘↵ signs, under the name.
        let sized = DarkSub {
            sized: Some((
                "Feed North Ring +90.6 kW · 8 kW Dockside · 86 α from you".into(),
                json!({ "sources": [{ "from": "4-9", "kw": 8.0 }], "births": { "player": "1-195", "alpha": 86.0 } }),
                "North Ring".into(),
            )),
            ..s.clone()
        };
        let z = &dark_rows(&[sized])[0];
        assert_eq!(z.title, "North Ring · 4-7");
        assert_eq!((z.plan.label.as_str(), z.plan.key), ("Feed North Ring +90.6 kW · 8 kW Dockside · 86 α from you", "cmd-enter"));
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

    // P6-S: the B14:3 Needs you column drops a row's needs, nothing else.
    #[test]
    fn needs_you_follows_the_routing_table() {
        assert_eq!(route_of_key("raid-on-us:2-4410"), Some("raid_on_us"));
        assert_eq!(route_of_key("response:2-4410"), Some("raid_on_us"));
        assert_eq!(route_of_key("join:0-12"), Some("join_request"));
        assert_eq!(route_of_key("dark:4-9"), Some("member_offline"));
        assert_eq!(route_of_key("raid:2-8812"), None);
        let rows = vec![
            join_row("0-12", &[("1-1".into(), "Saltglass".into(), None)], "4-9").unwrap(),
            power_row(&Power { player: "1-195".into(), name: "Vesk".into(), draw_mw: 92e6, supply_mw: 100e6, commission: 0.04, address: None, reactor: None }).unwrap(),
        ];
        let kept = routed_rows(rows.clone(), |row| row != "join_request");
        assert_eq!(kept.len(), 1);
        assert!(kept[0].key.starts_with("power:"));
        assert_eq!(routed_rows(rows, |_| true).len(), 2);
    }
}
