//! AS (app round 8): the SIEGE plan for a shut planet — `mcp_siege_plan(planetId, lead?)`.
//!
//! A planet is shut while its owner's Command Ship is home, online and on
//! station: the raid clock arms only once it is absent, offline or destroyed,
//! or the owner's fleet is off station (keeper planet_cache.go
//! IsDefenderCommandStructVulnerable / SetLocationListStart). So a siege kills
//! the Command Ship first. This read answers, from the trusted snapshot and the
//! genesis struct types the app synced:
//!
//! * their Command Ship (ambit, health, online, home) and its guards in the
//!   order they soak a shot — the FIRST ready guard standing in the target's
//!   ambit takes the whole volley (resolveBlock), defenders iterate in the KV
//!   byte order of their id, blocking is one level;
//! * who counters: a guard (and the target, once it survives the volley)
//!   whose weapon reaches the attacker's ambit (CanCounterTargetAmbit: only
//!   the primary and secondary reach count; a local weapon adds its own
//!   ambit), for CounterAttackSameAmbit or CounterAttack;
//! * whether our lead reaches it, with which hull, shot by shot until the
//!   Command Ship dies, at the charge each shot costs (every attack discharges
//!   the player, so a siege is a charge race);
//! * their answer (their best hull at home against our Command Ship), their
//!   rebuild (the Command Ship's build charge and a build proof over its build
//!   range), our raid proof once the window opens, and what home is exposed
//!   while our fleet is away.
//!
//! Proof times are the raid race's lottery (`r4_reads::proof_quantiles`) at our
//! measured grind rate; theirs cannot be known, so they are labelled `our_rate`.
//! An absent reading is `null`, never a zero.

use serde_json::{json, Value};
use std::collections::HashMap;

use crate::game_state::StructTypeInfo;
use crate::mcp::combat::{after_reduction, DefenseProfile, WeaponStats, LOCAL_AMBIT};
use crate::mcp::perception::{status, Snapshot, StructRow};
use crate::mcp::tools::format::ambit_bit;

const AMBITS: [&str; 4] = ["space", "air", "land", "water"];
/// How many shots the ladder walks before it gives up (a target no weapon dents).
const MAX_SHOTS: usize = 60;

fn s_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

fn ambit_names(mask: u64) -> Vec<&'static str> {
    AMBITS.iter().copied().filter(|a| mask & ambit_bit(a) != 0).collect()
}

fn live(s: &Snapshot, sid: &str) -> bool {
    let st = s.struct_status(sid);
    st & status::DESTROYED == 0 && st & status::BUILT != 0
}

fn is_command(t: &StructTypeInfo) -> bool {
    t.trigger_raid_defeat_by_destruction == Some(true) || t.name.eq_ignore_ascii_case("Command Ship")
}

/// `StructType.CanCounterTargetAmbit(counterAmbit, targetAmbit)`: the primary
/// and secondary reach, a local weapon adding the counter-er's own ambit.
pub fn counter_reach(t: &StructTypeInfo, own_bit: u64) -> u64 {
    let mut m = t.primary_weapon_ambits.unwrap_or(0) | t.secondary_weapon_ambits.unwrap_or(0);
    if m & LOCAL_AMBIT != 0 {
        m |= own_bit;
    }
    m & !LOCAL_AMBIT
}

/// One struct in the fight, as the ladder needs it.
#[derive(Clone, Debug)]
pub struct Piece {
    pub id: String,
    pub type_name: String,
    pub ambit_bit: u64,
    pub hp: u64,
    pub max_hp: Option<u64>,
    pub online: bool,
    pub hidden: bool,
    pub defense: DefenseProfile,
    /// Ambits its counter reaches (`counter_reach`).
    pub counter_mask: u64,
}

impl Piece {
    pub fn of(s: &Snapshot, r: &StructRow, t: &StructTypeInfo) -> Self {
        let bit = ambit_bit(&r.operating_ambit);
        let st = s.struct_status(&r.id);
        Piece {
            id: r.id.clone(),
            type_name: t.name.clone(),
            ambit_bit: bit,
            hp: s.struct_attr(&r.id, "health").unwrap_or(0),
            max_hp: t.max_health.map(|h| h.round() as u64),
            online: st & status::ONLINE != 0,
            hidden: st & status::HIDDEN != 0,
            defense: DefenseProfile::from_type(t),
            counter_mask: counter_reach(t, bit),
        }
    }

    /// What it counters an attacker standing in `attacker_bit` for (0 when it cannot).
    pub fn counter_on(&self, attacker_bit: u64) -> u64 {
        if !self.online || self.counter_mask & attacker_bit == 0 {
            return 0;
        }
        if self.ambit_bit == attacker_bit { self.defense.counter_same } else { self.defense.counter_cross }
    }
}

/// One shot of a planned siege.
#[derive(Clone, Debug, PartialEq)]
pub struct PlannedShot {
    /// Who the volley lands on: the first blocker standing, else the target.
    pub hit: String,
    pub hp_before: u64,
    pub hp_after: u64,
    /// Counter damage the attacker draws on this shot (guards before, the target after).
    pub back: u64,
}

/// A weapon walked into one target through its guards, shot by shot.
#[derive(Clone, Debug, Default)]
pub struct Ladder {
    pub shots: Vec<PlannedShot>,
    /// The volley connects with this chance (the TARGET's evasion: an evaded
    /// shot hits nothing, blocker included).
    pub hit_chance: f64,
    /// Every shot lands for its full damage: no evasion and no rolled shots.
    pub certain: bool,
    /// The target dies on the last shot of `shots`.
    pub kills: bool,
    /// The shot (1-based) on which the counters and recoil kill the attacker.
    pub attacker_dies_at: Option<usize>,
    /// Blocking guards in the order they soak (byte order of id, same ambit, online).
    pub blockers: Vec<String>,
}

impl Ladder {
    /// Shots expected once evasion is counted (`shots / hit_chance`), when it kills.
    pub fn expected_shots(&self) -> Option<u64> {
        (self.kills && self.hit_chance > 0.0).then(|| (self.shots.len() as f64 / self.hit_chance).ceil() as u64)
    }
}

/// Walk `w` (fired from `attacker_bit`, the attacker holding `attacker_hp`)
/// into `target` through `guards`: each shot lands on the first ready guard in
/// the target's ambit (byte order of id) while one stands, then on the target.
/// Guards counter before the volley, the target after it, while it lives.
/// Damage per volley is the guaranteed shots plus the expected rolled ones,
/// less the struck piece's armour (none for armour-piercing), at least 1. Pure.
pub fn ladder(w: &WeaponStats, attacker_bit: u64, attacker_hp: u64, target: &Piece, guards: &[Piece]) -> Ladder {
    let mut out = Ladder::default();
    let shots = w.shots;
    let guaranteed = w.guaranteed.min(shots);
    let p = if w.success_den == 0 { 0.0 } else { (w.success_num as f64 / w.success_den as f64).clamp(0.0, 1.0) };
    let hits = guaranteed as f64 + shots.saturating_sub(guaranteed) as f64 * p;
    let evade = target.defense.evade_chance(w.control);
    out.hit_chance = 1.0 - evade;
    out.certain = evade == 0.0 && guaranteed >= shots && shots > 0;
    let dmg_on = |x: &Piece| -> u64 {
        let red = if w.armour_piercing { 0 } else { x.defense.reduction };
        let d = after_reduction(hits.round(), w.damage, red);
        if d <= 0.0 { 0 } else { d.round() as u64 }
    };
    // The guards that may block, in the order they would.
    let mut order: Vec<usize> = (0..guards.len()).filter(|&i| w.blockable && guards[i].online && guards[i].ambit_bit == target.ambit_bit && guards[i].hp > 0).collect();
    order.sort_by(|&a, &b| guards[a].id.as_bytes().cmp(guards[b].id.as_bytes()));
    out.blockers = order.iter().map(|&i| guards[i].id.clone()).collect();
    let mut hp: Vec<u64> = guards.iter().map(|g| g.hp).collect();
    let mut t_hp = target.hp;
    let mut taken = 0u64;
    let reachable = w.shots > 0 && w.damage > 0 && (w.ambits & target.ambit_bit != 0) && (!target.hidden || target.ambit_bit == attacker_bit);
    if !reachable || t_hp == 0 {
        return out;
    }
    while out.shots.len() < MAX_SHOTS {
        let mut back = 0u64;
        if w.counterable {
            back += guards.iter().zip(hp.iter()).filter(|(_, h)| **h > 0).map(|(g, _)| g.counter_on(attacker_bit)).sum::<u64>();
        }
        let blocker = order.iter().copied().find(|&i| hp[i] > 0);
        let (hit, before, after) = match blocker {
            Some(i) => {
                let d = dmg_on(&guards[i]);
                let b = hp[i];
                hp[i] = b.saturating_sub(d);
                (guards[i].id.clone(), b, hp[i])
            }
            None => {
                let d = dmg_on(target);
                let b = t_hp;
                t_hp = b.saturating_sub(d);
                (target.id.clone(), b, t_hp)
            }
        };
        if w.counterable && t_hp > 0 {
            back += target.counter_on(attacker_bit);
        }
        taken += back + w.recoil;
        let dead_target = t_hp == 0;
        out.shots.push(PlannedShot { hit, hp_before: before, hp_after: after, back });
        if out.attacker_dies_at.is_none() && attacker_hp > 0 && taken >= attacker_hp {
            out.attacker_dies_at = Some(out.shots.len());
        }
        if dead_target {
            out.kills = true;
            break;
        }
        if before == after {
            break; // nothing dents it
        }
    }
    out
}

/// The heights (as block offsets from the send at `tip`) each shot fires at:
/// the first once the fleet has arrived (`tip + 2`, the move executing at
/// `tip + 1`) and the player holds `charge` (`charge(h) = h − last_action`),
/// each next `charge` blocks after the one before (an attack discharges). Pure.
pub fn shot_offsets(n: usize, charge: u64, tip: u64, last_action: Option<u64>) -> Vec<u64> {
    let first = match last_action {
        Some(last) => (tip + 2).max(last.saturating_add(charge)),
        None => tip + 2 + charge,
    };
    (0..n as u64).map(|i| first + i * charge.max(1) - tip).collect()
}

/// `[p5, p50, p95]` blocks after `start` at which a proof over `range` lands at `rate`. Pure.
fn proof_blocks(range: u64, rate: Option<f64>, spb: f64) -> Option<[u64; 3]> {
    const START: u64 = 1_000_000;
    let q = crate::mcp::r4_reads::proof_quantiles(range, START, START + 1, rate?, spb, &[0.05, 0.5, 0.95]);
    Some([q[0]? - START, q[1]? - START, q[2]? - START])
}

/// One siege option: a hull of the lead's and one of its weapons.
struct SiegeOption {
    hull: StructRow,
    type_name: String,
    secondary: bool,
    weapon_name: Option<String>,
    w: WeaponStats,
    hp: u64,
    plan: Ladder,
}

impl SiegeOption {
    /// The charge-race cost: blocks of charge the kill takes; a hull the counters kill first ranks last.
    fn rank(&self) -> (bool, bool, u64, u64, String) {
        let survives = self.plan.attacker_dies_at.is_none();
        let back: u64 = self.plan.shots.iter().map(|s| s.back).sum();
        (!self.plan.kills, !survives, self.plan.shots.len() as u64 * self.w.charge.max(1), back, self.hull.id.clone())
    }
}

/// Every hull of `fleet` (owned by `owner`, live and online) and weapon that
/// reaches `target`, each walked through `guards`, best first.
fn options(s: &Snapshot, types: &HashMap<String, StructTypeInfo>, owner: &str, fleet: &str, target: &Piece, guards: &[Piece]) -> Vec<SiegeOption> {
    let mut out = Vec::new();
    let mut hulls: Vec<&StructRow> = s.structs.values().filter(|r| r.owner == owner && r.location_id == fleet && live(s, &r.id) && s.struct_status(&r.id) & status::ONLINE != 0).collect();
    hulls.sort_by(|a, b| a.id.cmp(&b.id));
    for r in hulls {
        let Some(t) = types.get(&r.type_id) else { continue };
        let bit = ambit_bit(&r.operating_ambit);
        for secondary in [false, true] {
            let w = WeaponStats::from_type(t, secondary).standing_in(bit);
            if w.damage == 0 || w.shots == 0 || w.ambits & target.ambit_bit == 0 {
                continue;
            }
            let hp = s.struct_attr(&r.id, "health").unwrap_or(0);
            let plan = ladder(&w, bit, hp, target, guards);
            if plan.shots.is_empty() {
                continue;
            }
            let weapon_name = if secondary { t.secondary_weapon.clone() } else { t.primary_weapon.clone() };
            out.push(SiegeOption { hull: r.clone(), type_name: t.name.clone(), secondary, weapon_name, w, hp, plan });
        }
    }
    out.sort_by_key(|a| a.rank());
    out
}

/// The owner's Command Ship and where it stands: `(cmd row, fleet id, why the
/// window is open)`; `why` is `None` while the planet is shut.
fn command_of<'a>(s: &'a Snapshot, owner: &str, planet: &str, types: &HashMap<String, StructTypeInfo>) -> (Option<&'a StructRow>, Option<String>, Option<&'static str>, bool) {
    let fleet = s.player_row(owner).map(|p| s_of(p, "fleetId").to_string()).filter(|f| !f.is_empty());
    let frow = fleet.as_deref().and_then(|f| s.fleet_row(f));
    let home = frow.is_some_and(|f| s_of(f, "locationId") == planet && (s_of(f, "status").is_empty() || s_of(f, "status") == "onStation"));
    let mut cmd = frow.map(|f| s_of(f, "commandStruct").to_string()).filter(|c| !c.is_empty()).and_then(|c| s.struct_row(&c));
    if cmd.is_none() {
        // A fleet row without its pointer: the owner's Command Ship in that fleet.
        cmd = s.structs.values().filter(|r| r.owner == owner && Some(&r.location_id) == fleet.as_ref() && types.get(&r.type_id).is_some_and(is_command) && live(s, &r.id)).min_by(|a, b| a.id.cmp(&b.id));
    }
    let why = match cmd {
        None => Some("absent"),
        Some(c) if !live(s, &c.id) => Some("destroyed"),
        Some(c) if s.struct_status(&c.id) & status::ONLINE == 0 => Some("cmd_offline"),
        Some(_) if !home => Some("fleet_away"),
        Some(_) => None,
    };
    (cmd, fleet, why, home)
}

/// The guards registered on `cmd` that still protect it (same location), as pieces.
fn guards_of(s: &Snapshot, types: &HashMap<String, StructTypeInfo>, cmd: &StructRow) -> Vec<(Piece, StructRow, bool)> {
    let Some(idx) = cmd.id.strip_prefix("5-").and_then(|n| n.parse::<u64>().ok()) else { return Vec::new() };
    let mut out: Vec<(Piece, StructRow, bool)> = s
        .defenders_of(idx)
        .iter()
        .filter_map(|g| s.struct_row(g))
        .filter(|g| g.id != cmd.id && live(s, &g.id))
        .filter_map(|g| {
            let t = types.get(&g.type_id)?;
            let in_range = g.location_id == cmd.location_id;
            let can = t.can_defend != Some(false);
            Some((Piece::of(s, g, t), g.clone(), in_range && can))
        })
        .collect();
    out.sort_by(|a, b| a.0.id.as_bytes().cmp(b.0.id.as_bytes()));
    out
}

fn piece_json(p: &Piece, row: &StructRow) -> Value {
    json!({ "struct_id": p.id, "type_name": p.type_name, "ambit": row.operating_ambit, "health": p.hp, "max_health": p.max_hp, "online": p.online })
}

fn secs(blocks: u64, spb: f64) -> u64 {
    (blocks as f64 * spb).round() as u64
}

/// The siege plan as a JSON reading. Pure over the snapshot, the types and the rate.
pub fn siege_plan(s: &Snapshot, planet_id: &str, lead: Option<&str>, types: &HashMap<String, StructTypeInfo>, tip: u64, our_rate: Option<f64>, spb: f64) -> Result<Value, String> {
    let prow = s.planet_row(planet_id).ok_or_else(|| format!("Planet {planet_id} is not in the reading."))?;
    let owner = s_of(prow, "owner").to_string();
    if owner.is_empty() {
        return Err(format!("Planet {planet_id} has no owner."));
    }
    let tip = tip.max(s.height);
    let shield = s.planet_attr(planet_id, "planetaryShield");
    let block_start_raid = s.planet_attr(planet_id, "blockStartRaid");
    let ore = s.grid_attr(&owner, "ore");
    let (cmd, their_fleet, why_open, home) = command_of(s, &owner, planet_id, types);
    let their_last = s.grid_attr(&owner, "lastAction").filter(|l| *l > 0);

    // ── Their Command Ship and its guards ──
    let cmd_piece = cmd.and_then(|c| types.get(&c.type_id).map(|t| (Piece::of(s, c, t), c.clone(), t.clone())));
    let guards = cmd.map(|c| guards_of(s, types, c)).unwrap_or_default();
    let ready: Vec<Piece> = guards.iter().filter(|g| g.2).map(|g| g.0.clone()).collect();

    // ── Our lead ──
    let lead_id = lead.map(str::to_string).or_else(crate::mcp::delegation::primary_player_id);
    let lead_row = lead_id.as_deref().and_then(|l| s.player_row(l).map(|r| (l.to_string(), r)));
    let lead_fleet = lead_row.as_ref().map(|(_, r)| s_of(r, "fleetId").to_string()).filter(|f| !f.is_empty());
    let lead_home = lead_row.as_ref().map(|(_, r)| s_of(r, "planetId").to_string()).filter(|p| !p.is_empty());
    let lead_last = lead_id.as_deref().and_then(|l| s.grid_attr(l, "lastAction")).filter(|l| *l > 0);
    let lead_charge = lead_last.map(|l| crate::mirror::rules::charge(tip, l));
    let lead_at_home = match (lead_fleet.as_deref().and_then(|f| s.fleet_row(f)), lead_home.as_deref()) {
        (Some(f), Some(h)) => Some(s_of(f, "locationId") == h && (s_of(f, "status").is_empty() || s_of(f, "status") == "onStation")),
        _ => None,
    };
    let (our_cmd, _, _, _) = match (lead_id.as_deref(), lead_home.as_deref()) {
        (Some(l), Some(h)) => command_of(s, l, h, types),
        _ => (None, None, None, false),
    };
    let our_cmd_piece = our_cmd.and_then(|c| types.get(&c.type_id).map(|t| (Piece::of(s, c, t), c.clone())));

    // ── The siege: our best hull walked through their ladder ──
    let opts = match (&cmd_piece, lead_id.as_deref(), lead_fleet.as_deref()) {
        (Some((target, _, _)), Some(l), Some(f)) if live(s, &target.id) => options(s, types, l, f, target, &ready),
        _ => Vec::new(),
    };
    let best = opts.first();
    let offsets = best.map(|o| shot_offsets(o.plan.shots.len(), o.w.charge, tip, lead_last)).unwrap_or_default();
    let kill_blocks = best.filter(|o| o.plan.kills).and_then(|_| offsets.last().copied());
    let shots_json: Vec<Value> = best
        .map(|o| {
            o.plan
                .shots
                .iter()
                .zip(offsets.iter())
                .enumerate()
                .map(|(i, (sh, at))| {
                    let ty = guards.iter().find(|g| g.0.id == sh.hit).map(|g| g.0.type_name.clone()).or_else(|| cmd_piece.as_ref().map(|c| c.0.type_name.clone()));
                    json!({ "n": i + 1, "at_blocks": at, "at_seconds": secs(*at, spb), "hit": sh.hit, "type_name": ty,
                        "soaked": cmd_piece.as_ref().is_some_and(|c| c.0.id != sh.hit),
                        "health_before": sh.hp_before, "health_after": sh.hp_after, "destroyed": sh.hp_after == 0, "back": sh.back })
                })
                .collect()
        })
        .unwrap_or_default();
    let shooter = best.map(|o| {
        json!({ "struct_id": o.hull.id, "type_name": o.type_name, "ambit": o.hull.operating_ambit, "health": o.hp,
            "weapon": if o.secondary { "secondary" } else { "primary" }, "weapon_name": o.weapon_name,
            "damage": o.w.damage, "shots": o.w.shots, "charge": o.w.charge, "control": o.w.control.as_str(),
            "armour_piercing": o.w.armour_piercing, "blockable": o.w.blockable, "counterable": o.w.counterable,
            "reaches": ambit_names(o.w.ambits), "hit_chance": (o.plan.hit_chance * 1000.0).round() / 1000.0, "certain": o.plan.certain })
    });
    let others: Vec<Value> = opts
        .iter()
        .skip(1)
        .filter(|o| best.is_none_or(|b| b.hull.id != o.hull.id))
        .take(6)
        .map(|o| {
            let back = o.plan.shots.first().map(|x| x.back);
            json!({ "struct_id": o.hull.id, "type_name": o.type_name, "ambit": o.hull.operating_ambit, "weapon": if o.secondary { "secondary" } else { "primary" },
                "shots": o.plan.shots.len(), "charge": o.w.charge, "kills": o.plan.kills, "back_per_shot": back,
                "dies_at_shot": o.plan.attacker_dies_at })
        })
        .collect();

    // ── Their answer: their best hull at home against our Command Ship ──
    let answer = match (&our_cmd_piece, their_fleet.as_deref(), lead_id.as_deref()) {
        (Some((ours, our_row)), Some(tf), Some(_)) if home && live(s, &ours.id) => {
            let our_guards: Vec<Piece> = guards_of(s, types, our_row).into_iter().filter(|g| g.2).map(|g| g.0).collect();
            options(s, types, &owner, tf, ours, &our_guards).into_iter().next().map(|o| {
                let off = shot_offsets(o.plan.shots.len(), o.w.charge, tip, their_last);
                let kb = o.plan.kills.then(|| off.last().copied()).flatten();
                json!({ "struct_id": o.hull.id, "type_name": o.type_name, "ambit": o.hull.operating_ambit, "health": o.hp,
                    "shots": o.plan.shots.len(), "charge": o.w.charge, "kills": o.plan.kills,
                    "kill_blocks": kb, "kill_seconds": kb.map(|b| secs(b, spb)),
                    "back_per_shot": o.plan.shots.first().map(|x| x.back), "dies_at_shot": o.plan.attacker_dies_at,
                    "target": ours.id })
            })
        }
        _ => None,
    };

    // ── The race: their rebuild, our proof, home exposed ──
    let cmd_type = cmd_piece.as_ref().map(|c| c.2.clone());
    let rebuild = cmd_type.as_ref().filter(|t| t.build_difficulty > 0).and_then(|t| {
        let charge = t.build_charge.unwrap_or(0);
        proof_blocks(t.build_difficulty, our_rate, spb).map(|q| {
            let b = [charge + q[0], charge + q[2]];
            json!({ "range": t.build_difficulty, "build_charge": charge, "blocks_range": b, "seconds_range": [secs(b[0], spb), secs(b[1], spb)], "basis": "our_rate" })
        })
    });
    let proof = shield.filter(|sh| *sh > 0).and_then(|sh| {
        proof_blocks(sh, our_rate, spb).map(|q| json!({ "range": sh, "blocks_range": [q[0], q[2]], "seconds_range": [secs(q[0], spb), secs(q[2], spb)], "seconds_p50": secs(q[1], spb), "basis": "our_rate" }))
    });
    let range_of = |v: &Option<Value>| v.as_ref().and_then(|x| x["blocks_range"].as_array().map(|a| (a[0].as_u64().unwrap_or(0), a[1].as_u64().unwrap_or(0))));
    let seized = kill_blocks.zip(range_of(&proof)).map(|(k, (lo, hi))| [k + lo, k + hi]);
    let rebuilt = kill_blocks.zip(range_of(&rebuild)).map(|(k, (lo, hi))| [k + lo, k + hi]);
    let exposed = lead_home.as_ref().map(|h| {
        // Away from the send until the proof lands and the fleet is home again (one move).
        let span = seized.map(|[lo, hi]| [secs(lo + 1, spb), secs(hi + 1, spb)]);
        json!({ "planet": h, "ore": lead_id.as_deref().and_then(|l| s.grid_attr(l, "ore")), "seconds_range": span, "at_home": lead_at_home })
    });

    let guards_json: Vec<Value> = {
        let attacker_bit = best.map(|o| ambit_bit(&o.hull.operating_ambit)).unwrap_or(0);
        let order: Vec<&String> = best.map(|o| o.plan.blockers.iter().collect()).unwrap_or_else(|| {
            let mut v: Vec<&Piece> = ready.iter().filter(|g| g.online && cmd_piece.as_ref().is_some_and(|c| c.0.ambit_bit == g.ambit_bit)).collect();
            v.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
            v.into_iter().map(|g| &g.id).collect()
        });
        guards
            .iter()
            .map(|(p, row, in_range)| {
                let pos = order.iter().position(|id| **id == p.id);
                let same = cmd_piece.as_ref().is_some_and(|c| c.0.ambit_bit == p.ambit_bit);
                let why_not = if pos.is_some() { None } else if !in_range { Some("away") } else if !p.online { Some("offline") } else if !same { Some("ambit") } else if best.is_some_and(|o| !o.w.blockable) { Some("unblockable") } else { None };
                let mut v = piece_json(p, row);
                v["blocks"] = json!(pos.is_some());
                v["order"] = json!(pos.map(|i| i + 1));
                v["why_not"] = json!(why_not);
                v["counters"] = json!(*in_range && (attacker_bit != 0 && p.counter_on(attacker_bit) > 0));
                v["counter"] = json!(if attacker_bit != 0 && *in_range { Some(p.counter_on(attacker_bit)) } else { None });
                v["counter_reaches"] = json!(ambit_names(p.counter_mask));
                v
            })
            .collect()
    };

    let back_total: Option<u64> = best.map(|o| o.plan.shots.iter().map(|x| x.back).sum());
    Ok(json!({
        "planet_id": planet_id,
        "owner": owner,
        "shield": shield,
        "ore": ore,
        "block_start_raid": block_start_raid,
        "height": s.height,
        "tip": tip,
        "open": why_open.is_some(),
        "why_open": why_open,
        "their_cmd": cmd_piece.as_ref().map(|(p, row, _)| { let mut v = piece_json(p, row); v["home"] = json!(home); v["fleet_id"] = json!(their_fleet); v["counter_reaches"] = json!(ambit_names(p.counter_mask)); v }),
        "their_charge": their_last.map(|l| crate::mirror::rules::charge(tip, l)),
        "guards": guards_json,
        "lead": lead_id.as_ref().map(|l| json!({
            "player_id": l, "fleet_id": lead_fleet, "home": lead_home, "at_home": lead_at_home, "charge": lead_charge,
            "cmd": our_cmd_piece.as_ref().map(|(p, row)| piece_json(p, row)),
        })),
        "reaches": best.is_some(),
        "shooter": shooter,
        "shots": shots_json,
        "shots_total": best.map(|o| o.plan.shots.len()),
        "expected_shots": best.and_then(|o| o.plan.expected_shots()),
        "kills": best.map(|o| o.plan.kills),
        "charge_total": best.map(|o| o.plan.shots.len() as u64 * o.w.charge),
        "kill_blocks": kill_blocks,
        "kill_seconds": kill_blocks.map(|b| secs(b, spb)),
        "counters_first_shot": best.and_then(|o| o.plan.shots.first().map(|x| x.back)),
        "counters_total": back_total,
        "attacker_dies_at_shot": best.and_then(|o| o.plan.attacker_dies_at),
        "others": others,
        "their_answer": answer,
        "rebuild": rebuild,
        "proof": proof,
        "seized_seconds_range": seized.map(|[a, b]| [secs(a, spb), secs(b, spb)]),
        "rebuilt_seconds_range": rebuilt.map(|[a, b]| [secs(a, spb), secs(b, spb)]),
        "exposed": exposed,
        "signs": "FleetMove",
        "our_rate_hps": our_rate,
        "secs_per_block": spb,
        "age_ms": s.age_ms(),
        "read_at_ms": crate::hasher::types::now_millis(),
    }))
}

/// The siege plan for one shut planet, for our lead (the primary when none is named).
#[tauri::command]
pub async fn mcp_siege_plan(planet_id: String, lead: Option<String>) -> Result<Value, String> {
    let planet_id = crate::mcp::types::PlanetId::parse(planet_id.trim()).map_err(|_| format!("'{planet_id}' is not a planet id"))?.to_string();
    let lead = match lead.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
        Some(l) => Some(crate::mcp::types::PlayerId::parse(l).map_err(|_| format!("'{l}' is not a player id"))?.to_string()),
        None => None,
    };
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    if types.is_empty() {
        return Err("Struct types are not known yet. Try again in a moment.".into());
    }
    let tip = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    let spb = crate::hasher::difficulty::ESTIMATED_BLOCK_TIME_MS / 1000.0;
    let rate = crate::hasher::tuner::measured_rate();
    crate::mcp::perception::with_snapshot(|s| siege_plan(s, &planet_id, lead.as_deref(), &types, tip, rate, spb))
        .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game_state::StructTypeInfo as T;

    /// Genesis-shaped types: the Command Ship (local gun, 6 HP, counters 2/2, build 200 at 1 charge), the Tank
    /// (land, armour 1, reaches land), the Pursuit Fighter (air, reaches air), the Battleship (primary land+water,
    /// unguided, armour piercing, 5 charge).
    fn types() -> HashMap<String, T> {
        let base = |id: u64, name: &str| T { id, name: name.into(), category: Some("fleet".into()), primary_weapon_shots: Some(1), primary_weapon_guaranteed_shots: Some(1),
            primary_weapon_blockable: Some(true), primary_weapon_counterable: Some(true), primary_weapon_control: Some("guided".into()), ..Default::default() };
        let mut m = HashMap::new();
        m.insert("1".into(), T { trigger_raid_defeat_by_destruction: Some(true), primary_weapon_ambits: Some(32), primary_weapon_damage: Some(2), primary_weapon_charge: Some(3),
            counter_attack: Some(2), counter_attack_same_ambit: Some(2), max_health: Some(6.0), build_difficulty: 200, build_charge: Some(1), ..base(1, "Command Ship") });
        m.insert("11".into(), T { primary_weapon_ambits: Some(4), primary_weapon_damage: Some(2), primary_weapon_charge: Some(3), attack_reduction: Some(1),
            counter_attack: Some(1), counter_attack_same_ambit: Some(1), max_health: Some(3.0), ..base(11, "Tank") });
        m.insert("6".into(), T { primary_weapon_ambits: Some(8), primary_weapon_damage: Some(2), primary_weapon_charge: Some(3),
            counter_attack: Some(1), counter_attack_same_ambit: Some(1), max_health: Some(3.0), ..base(6, "Pursuit Fighter") });
        m.insert("3".into(), T { primary_weapon_ambits: Some(6), primary_weapon_damage: Some(2), primary_weapon_charge: Some(5), primary_weapon_control: Some("unguided".into()),
            primary_weapon_armour_piercing: Some(true), counter_attack: Some(1), counter_attack_same_ambit: Some(1), max_health: Some(3.0), ..base(3, "Battleship") });
        m
    }

    /// THRESH 2-8851 of 1-50 (fleet 9-50 home on station): Command Ship 5-2207 in land, Tank 5-2219 (1 HP) and Tank
    /// 5-2231 (3 HP) guarding it in land, Pursuit Fighter 5-2240 guarding it in air. Our lead 1-2 (fleet 9-2, home
    /// 2-20 with 912 ore): Battleship 5-300 in space, Command Ship 5-301 in air.
    fn thresh() -> Snapshot {
        let mut s = Snapshot { height: 1000, ..Default::default() };
        let on = status::BUILT | status::ONLINE | status::MATERIALIZED;
        let mut add = |id: &str, ty: &str, owner: &str, lid: &str, amb: &str, hp: u64, protects: u64| {
            s.structs.insert(id.into(), StructRow { id: id.into(), type_id: ty.into(), owner: owner.into(), location_type: "fleet".into(), location_id: lid.into(), operating_ambit: amb.into(), slot: 0 });
            s.struct_attrs.insert(id.into(), [hp, on, 0, 0, 0, protects, 0]);
        };
        add("5-2207", "1", "1-50", "9-50", "land", 6, 0);
        add("5-2219", "11", "1-50", "9-50", "land", 1, 2207);
        add("5-2231", "11", "1-50", "9-50", "land", 3, 2207);
        add("5-2240", "6", "1-50", "9-50", "air", 3, 2207);
        add("5-300", "3", "1-2", "9-2", "space", 3, 0);
        add("5-301", "1", "1-2", "9-2", "air", 6, 0);
        s.players.insert("1-50".into(), json!({ "fleetId": "9-50", "planetId": "2-8851" }));
        s.players.insert("1-2".into(), json!({ "fleetId": "9-2", "planetId": "2-20" }));
        s.planets.insert("2-8851".into(), json!({ "owner": "1-50" }));
        s.planets.insert("2-20".into(), json!({ "owner": "1-2" }));
        s.fleets.insert("9-50".into(), json!({ "owner": "1-50", "locationType": "planet", "locationId": "2-8851", "status": "onStation", "commandStruct": "5-2207" }));
        s.fleets.insert("9-2".into(), json!({ "owner": "1-2", "locationType": "planet", "locationId": "2-20", "status": "onStation", "commandStruct": "5-301" }));
        let mut pa = [0u64; 16];
        pa[0] = 88;
        s.planet_attrs.insert("2-8851".into(), pa);
        let ore = crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "ore").unwrap();
        let last = crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == "lastAction").unwrap();
        let mut g = [0u64; crate::mcp::perception::GRID_N];
        g[ore] = 610;
        g[last] = 990;
        s.grid.insert("1-50".into(), g);
        let mut g = [0u64; crate::mcp::perception::GRID_N];
        g[ore] = 912;
        g[last] = 995;
        s.grid.insert("1-2".into(), g);
        s
    }

    #[test]
    fn the_battleship_peels_the_tanks_in_byte_order_then_kills_the_command_ship() {
        let v = siege_plan(&thresh(), "2-8851", Some("1-2"), &types(), 1000, Some(5e7), 6.0).unwrap();
        assert_eq!(v["open"], false);
        assert!(v["why_open"].is_null());
        assert_eq!(v["their_cmd"]["struct_id"], "5-2207");
        assert_eq!(v["their_cmd"]["home"], true);
        assert_eq!(v["shooter"]["struct_id"], "5-300");
        let hits: Vec<&str> = v["shots"].as_array().unwrap().iter().map(|s| s["hit"].as_str().unwrap()).collect();
        assert_eq!(hits, vec!["5-2219", "5-2231", "5-2231", "5-2207", "5-2207", "5-2207"]);
        assert_eq!(v["shots_total"], 6);
        assert_eq!(v["charge_total"], 30);
        // Nothing of theirs reaches space: no counters on a single shot.
        assert_eq!(v["counters_total"], 0);
        let g = v["guards"].as_array().unwrap();
        assert_eq!((g[0]["struct_id"].as_str(), g[0]["order"].as_u64()), (Some("5-2219"), Some(1)));
        assert_eq!((g[1]["struct_id"].as_str(), g[1]["order"].as_u64()), (Some("5-2231"), Some(2)));
        assert_eq!(g[2]["blocks"], false);
        assert_eq!(g[2]["why_not"], "ambit");
        assert_eq!(g[2]["counter_reaches"], json!(["air"]));
        // Charge 5 at the send (1000 − 995): the first shot fires on arrival, then one every 5 blocks.
        let at: Vec<u64> = v["shots"].as_array().unwrap().iter().map(|s| s["at_blocks"].as_u64().unwrap()).collect();
        assert_eq!(at, vec![2, 7, 12, 17, 22, 27]);
        assert_eq!(v["kill_blocks"], 27);
        assert_eq!(v["kill_seconds"], 162);
        assert_eq!(v["exposed"]["ore"], 912);
        assert_eq!(v["ore"], 610);
        assert_eq!(v["shield"], 88);
        assert_eq!(v["rebuild"]["build_charge"], 1);
        assert_eq!(v["rebuild"]["basis"], "our_rate");
        assert!(v["seized_seconds_range"][0].as_u64().unwrap() > 162);
    }

    #[test]
    fn their_fighter_answers_our_command_ship_and_dies_to_its_counter() {
        let v = siege_plan(&thresh(), "2-8851", Some("1-2"), &types(), 1000, Some(5e7), 6.0).unwrap();
        let a = &v["their_answer"];
        assert_eq!(a["struct_id"], "5-2240");
        assert_eq!(a["target"], "5-301");
        assert_eq!(a["shots"], 3);
        assert_eq!(a["charge"], 3);
        // Our Command Ship stands in air: its local gun reaches the Fighter for 2 a shot, the Fighter has 3.
        assert_eq!(a["back_per_shot"], 2);
        assert_eq!(a["dies_at_shot"], 2);
    }

    #[test]
    fn blockers_go_in_byte_order_of_their_id_not_number() {
        let ty = types();
        let mut s = thresh();
        // Re-key the second tank as 5-10000: byte order puts it before 5-2219.
        let row = s.structs.remove("5-2231").unwrap();
        let attrs = s.struct_attrs.remove("5-2231").unwrap();
        s.structs.insert("5-10000".into(), StructRow { id: "5-10000".into(), ..row });
        s.struct_attrs.insert("5-10000".into(), attrs);
        let v = siege_plan(&s, "2-8851", Some("1-2"), &ty, 1000, None, 6.0).unwrap();
        assert_eq!(v["shots"][0]["hit"], "5-10000");
        assert_eq!(v["guards"][0]["struct_id"], "5-10000");
        // No rate measured: no proof, no rebuild, no race; never a zero.
        assert!(v["proof"].is_null() && v["rebuild"].is_null() && v["seized_seconds_range"].is_null());
    }

    #[test]
    fn an_offline_guard_neither_blocks_nor_counters_and_a_same_ambit_attacker_draws_counters() {
        let ty = types();
        let mut s = thresh();
        s.struct_attrs.get_mut("5-2219").unwrap()[1] = status::BUILT | status::MATERIALIZED;
        // Our lead attacks from land now: a Tank of ours guards nothing, reaches land.
        s.structs.insert("5-302".into(), StructRow { id: "5-302".into(), type_id: "11".into(), owner: "1-2".into(), location_type: "fleet".into(), location_id: "9-2".into(), operating_ambit: "land".into(), slot: 0 });
        s.struct_attrs.insert("5-302".into(), [3, status::BUILT | status::ONLINE, 0, 0, 0, 0, 0]);
        s.structs.remove("5-300");
        let v = siege_plan(&s, "2-8851", Some("1-2"), &ty, 1000, None, 6.0).unwrap();
        assert_eq!(v["shooter"]["struct_id"], "5-302");
        assert_eq!(v["guards"][0]["why_not"], "offline");
        // First shot: the land Tank 5-2231 blocks and counters 1 before, the Command Ship (local gun, land) 2 after.
        assert_eq!(v["shots"][0]["hit"], "5-2231");
        assert_eq!(v["counters_first_shot"], 3);
        assert!(v["attacker_dies_at_shot"].as_u64().is_some(), "3 HP under 3 a shot");
    }

    #[test]
    fn an_open_planet_says_why_and_a_missing_one_is_refused() {
        let ty = types();
        let mut s = thresh();
        s.struct_attrs.get_mut("5-2207").unwrap()[1] = status::BUILT;
        let v = siege_plan(&s, "2-8851", Some("1-2"), &ty, 1000, None, 6.0).unwrap();
        assert_eq!(v["open"], true);
        assert_eq!(v["why_open"], "cmd_offline");
        let mut s = thresh();
        s.fleets.get_mut("9-50").unwrap()["status"] = json!("away");
        assert_eq!(siege_plan(&s, "2-8851", Some("1-2"), &ty, 1000, None, 6.0).unwrap()["why_open"], "fleet_away");
        assert!(siege_plan(&thresh(), "2-9999", Some("1-2"), &ty, 1000, None, 6.0).is_err());
    }

    #[test]
    fn shots_wait_for_charge_and_each_discharges() {
        assert_eq!(shot_offsets(3, 5, 100, Some(99)), vec![4, 9, 14]);
        assert_eq!(shot_offsets(2, 3, 100, Some(50)), vec![2, 5]);
        assert_eq!(shot_offsets(1, 3, 100, None), vec![5]);
    }

    #[test]
    fn counter_reach_adds_a_local_weapons_own_ambit_only() {
        let ty = types();
        assert_eq!(counter_reach(&ty["1"], 4), 4);
        assert_eq!(counter_reach(&ty["6"], 8), 8);
        assert_eq!(counter_reach(&ty["3"], 16), 6);
    }
}
