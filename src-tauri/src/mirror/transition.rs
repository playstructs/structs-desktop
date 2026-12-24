//! State transitions: what the chain does to the world when an action lands.
//!
//! Each function applies one message's effects to a [`World`] at the height
//! it executes, after checking the preconditions the chain checks. A refusal
//! carries the chain's rule name. Effects are the keeper's own, cited:
//!
//! * a mine or refine step (`StructCache.completeProduction`): the rig goes
//!   off — its draw released, the planet's clock and quantity cleared — and
//!   the step is credited. Only the last step of a run moves anything: one ore
//!   from the planet to the owner, or one stored ore for 1,000,000 ualpha
//!   minted to the owner's vault (`DepositRefinedAlpha`);
//! * build complete (msg_server_struct_build_complete.go + `GoOnline`):
//!   structsLoad −buildDraw +passiveDraw, status +built +online. An extractor
//!   or refinery is only built: it comes on by being switched on;
//! * switching a rig on (`StructCache.startProduction`): online, its draw
//!   booked, the planet's clock at this block and quantity 1;
//! * any discharging message (`PlayerCache.Discharge`): lastAction := height.
//!
//! Not modelled, and named in [`Applied::unmodelled`] where they apply: a
//! build's planetary shield and defense contributions.

use serde::Serialize;

use super::forecast::{self, CheckState};
use super::world::World;
use crate::mcp::perception::status;

/// Alpha minted per refine, in ualpha (player_cache.go `DepositRefinedAlpha`).
pub const UALPHA_PER_REFINE: u64 = 1_000_000;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(tag = "effect", rename_all = "snake_case")]
pub enum Effect {
    StoredOre { player: String, delta: i64, after: u64 },
    BuriedOre { planet: String, delta: i64, after: u64 },
    AlphaMinted { player: String, ualpha: u64 },
    MineClock { planet: String, height: u64 },
    RefineClock { planet: String, height: u64 },
    StructsLoad { player: String, after: u64 },
    Status { structure: String, after: u64 },
    MiningActive { planet: String, after: u64 },
    RefiningActive { planet: String, after: u64 },
    LastAction { player: String, height: u64 },
    FleetLocation { fleet: String, planet: String, on_station: bool },
    /// The planet's visitor list now starts with this fleet ("" = empty).
    ListStart { planet: String, fleet: String },
    /// The planet's raid clock (`blockStartRaid`); 0 = cleared.
    RaidClock { planet: String, height: u64 },
    RaiderArrived { planet: String, height: u64 },
    Shield { planet: String, after: u64 },
    StructPlace { structure: String, location: String, ambit: String, slot: u64 },
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct Applied {
    pub effects: Vec<Effect>,
    /// Chain effects of this message the world does not track.
    pub unmodelled: Vec<&'static str>,
}

/// The chain refused the transition: its rule name and why.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Refused {
    pub rule: &'static str,
    pub detail: String,
}

fn refused(rule: &'static str, detail: impl Into<String>) -> Refused {
    Refused { rule, detail: detail.into() }
}

/// The first precondition the chain would refuse on, among `checks`. Only
/// exact blocks count: an estimate never refuses a transition.
fn first_block(checks: &[forecast::Check]) -> Option<Refused> {
    checks
        .iter()
        .find(|c| c.state == CheckState::Blocked && c.exact)
        .map(|c| refused(c.rule, c.detail.clone()))
}

/// `MsgStructOreMinerComplete` for `struct_id` at `height`, assuming a valid
/// proof.
pub fn mine(world: &mut World, height: u64, struct_id: &str) -> Result<Applied, Refused> {
    daily_step(world, height, struct_id, true)
}

/// `MsgStructOreRefineryComplete` for `struct_id` at `height`, assuming a
/// valid proof.
pub fn refine(world: &mut World, height: u64, struct_id: &str) -> Result<Applied, Refused> {
    daily_step(world, height, struct_id, false)
}

fn daily_step(world: &mut World, height: u64, struct_id: &str, mining: bool) -> Result<Applied, Refused> {
    let s = world.structs.get(struct_id).ok_or_else(|| refused("not_found", format!("{struct_id} not in the world")))?.clone();
    let pid = s.planet.clone().ok_or_else(|| refused("not_found", format!("{struct_id} is not on a planet")))?;
    let p = world.planets.get(&pid).ok_or_else(|| refused("not_found", format!("planet {pid} not in the world")))?;
    let owner = world.players.get(&s.owner);
    let mut checks = forecast::readiness(&s, owner);
    checks.push(if mining { forecast::mining_active(p) } else { forecast::refining_active(p) });
    checks.push(forecast::not_under_raid(p));
    if mining {
        checks.push(forecast::Check::known_pub("complete", p.complete.map(|c| !c), "planet status"));
        checks.push(forecast::Check::known_pub("empty", p.buried_ore.map(|o| o > 0), format!("buried ore {:?}", p.buried_ore)));
    } else {
        checks.push(forecast::stored_ore(owner));
    }
    if let Some(r) = first_block(&checks) {
        return Err(r);
    }
    let step = owner.and_then(|o| if mining { o.mine_step } else { o.refine_step });
    let mut out = Applied::default();
    match step {
        Some(d) if d.step >= d.required => {
            let owner = world.players.get_mut(&s.owner).ok_or_else(|| refused("not_found", format!("owner {} not in the world", s.owner)))?;
            let stored = owner.stored_ore.unwrap_or(0);
            let after = if mining { stored + 1 } else { stored.saturating_sub(1) };
            owner.stored_ore = Some(after);
            out.effects.push(Effect::StoredOre { player: s.owner.clone(), delta: if mining { 1 } else { -1 }, after });
            if mining {
                let planet = world.planets.get_mut(&pid).expect("checked above");
                let buried = planet.buried_ore.unwrap_or(0).saturating_sub(1);
                planet.buried_ore = Some(buried);
                out.effects.push(Effect::BuriedOre { planet: pid.clone(), delta: -1, after: buried });
            } else {
                out.effects.push(Effect::AlphaMinted { player: s.owner.clone(), ualpha: UALPHA_PER_REFINE });
            }
        }
        Some(_) => {}
        None => out.unmodelled.push("whether this step finishes a run: the player's slots have not been read"),
    }
    if let Some(d) = step {
        let next = super::world::DailyStep { step: d.step % d.required + 1, done_today: true, ..d };
        let owner = world.players.get_mut(&s.owner).expect("read above");
        *(if mining { &mut owner.mine_step } else { &mut owner.refine_step }) = Some(next);
    }
    go_offline(world, height, struct_id, &mut out);
    Ok(out)
}

/// `MsgStructBuildComplete` for `struct_id` at `height`, assuming a valid
/// proof.
pub fn build_complete(world: &mut World, height: u64, struct_id: &str) -> Result<Applied, Refused> {
    let s = world.structs.get(struct_id).ok_or_else(|| refused("not_found", format!("{struct_id} not in the world")))?.clone();
    if s.has(status::DESTROYED) {
        return Err(refused("destroyed", format!("{struct_id} is destroyed")));
    }
    if s.has(status::BUILT) {
        return Err(refused("already_built", format!("{struct_id} is already built")));
    }
    let t = world.types.get(&s.type_id).ok_or_else(|| refused("not_found", format!("type {} not in the catalogue", s.type_id)))?.clone();
    // An extractor or refinery is not switched on by being built, so only the
    // others need room for their draw.
    let producer = t.is_producer();
    if let Some(r) = first_block(&[forecast::build_headroom(world.players.get(&s.owner), t.build_draw, if producer { Some(0) } else { t.passive_draw })]) {
        return Err(r);
    }
    let mut out = Applied::default();
    // Remove the build draw; `GoOnline` below adds the passive draw.
    if let Some(owner) = world.players.get_mut(&s.owner) {
        if let (Some(load), Some(bd)) = (owner.structs_load, t.build_draw) {
            owner.structs_load = Some(load.saturating_sub(bd));
        }
    }
    let new_status = s.status | status::BUILT;
    world.structs.get_mut(struct_id).expect("present").status = new_status;
    if producer {
        out.effects.push(Effect::Status { structure: struct_id.to_string(), after: new_status });
        if let Some(load) = world.players.get(&s.owner).and_then(|o| o.structs_load) {
            out.effects.push(Effect::StructsLoad { player: s.owner.clone(), after: load });
        }
    } else {
        go_online(world, height, struct_id, &mut out, false);
    }
    Ok(out)
}

/// `SetLocationListStart` on `planet` at `height`.
fn set_list_start(p: &mut super::world::PlanetState, height: u64, fleet: &str, out: &mut Applied) {
    let previous = p.location_list_start.clone().unwrap_or_default();
    p.location_list_start = Some(fleet.to_string());
    out.effects.push(Effect::ListStart { planet: p.id.clone(), fleet: fleet.to_string() });
    if fleet.is_empty() {
        // A raid only keeps proofs out; it moves no ore clock.
        p.raider_arrived = 0;
        p.raid_start = 0;
        out.effects.push(Effect::RaiderArrived { planet: p.id.clone(), height: 0 });
        out.effects.push(Effect::RaidClock { planet: p.id.clone(), height: 0 });
        return;
    }
    if previous.is_empty() {
        p.raider_arrived = height;
        out.effects.push(Effect::RaiderArrived { planet: p.id.clone(), height });
    }
    if p.complete == Some(true) {
        p.raid_start = 0;
        out.effects.push(Effect::RaidClock { planet: p.id.clone(), height: 0 });
        return;
    }
    match p.defender.vulnerable {
        Some(true) => {
            if previous.is_empty() || p.raid_start == 0 {
                p.raid_start = height;
                out.effects.push(Effect::RaidClock { planet: p.id.clone(), height });
            }
        }
        Some(false) => {
            p.raid_start = 0;
            out.effects.push(Effect::RaidClock { planet: p.id.clone(), height: 0 });
        }
        None => out.unmodelled.push("raid clock: the defender's vulnerability is not known"),
    }
}

/// `MsgFleetMove` of `fleet_id` to `dest` at `height` (msg_server_fleet_move.go
/// + `FleetCache.SetLocationToPlanet`). The fleet, the planet it leaves and
/// the destination must be in the world; visiting fleets of other players are
/// handled through the list pointers the planets and fleets carry.
pub fn fleet_move(world: &mut World, height: u64, fleet_id: &str, dest: &str) -> Result<Applied, Refused> {
    let f = world.fleets.get(fleet_id).ok_or_else(|| refused("not_found", format!("fleet {fleet_id} not in the world")))?.clone();
    let d = world.planets.get(dest).ok_or_else(|| refused("not_found", format!("planet {dest} not in the world")))?;
    if d.complete == Some(true) {
        return Err(refused("not_active", format!("planet {dest} is complete")));
    }
    let mut out = Applied::default();
    if f.planet.as_deref() == Some(dest) {
        return Ok(out);
    }
    // `PlanetMoveReadinessCheck`: owner online, a Command Ship, and it online.
    if let Some(r) = first_block(&[forecast::owner_power(world.players.get(&f.owner))]) {
        return Err(r);
    }
    if f.command_struct.is_empty() {
        return Err(refused("no_command_struct", format!("fleet {fleet_id} has no Command Ship")));
    }
    match world.structs.get(&f.command_struct) {
        Some(c) if !c.has(status::ONLINE) => return Err(refused("command_offline", format!("Command Ship {} is offline", c.id))),
        Some(_) => {}
        None => out.unmodelled.push("Command Ship state not in the world"),
    }
    let home = world.players.get(&f.owner).map(|p| p.home_planet.clone()).unwrap_or_default();
    // A visit queues behind the planet's visitor capacity (1 + extra).
    if dest != home {
        match (d.location_list_count, d.location_list_extra) {
            (Some(count), Some(extra)) if count >= 1 + extra => {
                return Err(refused("queue_full", format!("planet {dest} holds {count} visitors, capacity {}", 1 + extra)));
            }
            (Some(_), Some(_)) => {}
            _ => out.unmodelled.push("visitor queue capacity not known"),
        }
    }

    // ── Leave the previous planet's visitor list (it was not home). ──
    if let Some(prev_id) = f.planet.clone().filter(|p| *p != home) {
        let (fwd, back) = (f.forward.clone(), f.backward.clone());
        if let Some(prev) = world.planets.get_mut(&prev_id) {
            prev.visitors.retain(|v| v != fleet_id);
            prev.location_list_count = prev.location_list_count.map(|c| c.saturating_sub(1));
            if fwd.is_empty() {
                if back.is_empty() {
                    prev.location_list_end = Some(String::new());
                }
                set_list_start(prev, height, &back, &mut out);
            } else if back.is_empty() {
                prev.location_list_end = Some(fwd.clone());
            }
        } else {
            out.unmodelled.push("the planet the fleet leaves is not in the world");
        }
        match (fwd.is_empty(), back.is_empty()) {
            (true, false) => {
                if let Some(b) = world.fleets.get_mut(&back) {
                    b.forward.clear();
                }
            }
            (false, true) => {
                if let Some(x) = world.fleets.get_mut(&fwd) {
                    x.backward.clear();
                }
            }
            (false, false) => {
                if let Some(x) = world.fleets.get_mut(&fwd) {
                    x.backward = back.clone();
                }
                if let Some(b) = world.fleets.get_mut(&back) {
                    b.forward = fwd.clone();
                }
            }
            (true, true) => {}
        }
    }

    // ── Arrive. ──
    let on_station = dest == home;
    {
        let fl = world.fleets.get_mut(fleet_id).expect("present");
        fl.forward.clear();
        fl.backward.clear();
        fl.planet = Some(dest.to_string());
        fl.on_station = Some(on_station);
    }
    if !on_station {
        let d = world.planets.get_mut(dest).expect("checked above");
        let start = d.location_list_start.clone().unwrap_or_default();
        if start.is_empty() {
            set_list_start(d, height, fleet_id, &mut out);
        } else {
            let last = d.location_list_end.clone().unwrap_or_default();
            if let Some(fl) = world.fleets.get_mut(fleet_id) {
                fl.forward = last.clone();
            }
            if let Some(l) = world.fleets.get_mut(&last) {
                l.backward = fleet_id.to_string();
            }
        }
        let d = world.planets.get_mut(dest).expect("checked above");
        d.location_list_end = Some(fleet_id.to_string());
        d.location_list_count = d.location_list_count.map(|c| c + 1);
        d.visitors.push(fleet_id.to_string());
        d.visitors.sort();
    }
    out.effects.push(Effect::FleetLocation { fleet: fleet_id.to_string(), planet: dest.to_string(), on_station });

    // ── The Command Ship travels with the fleet: refresh the home planet's
    //    defense and any raid there (`RefreshRaidVulnerability`). ──
    let cmd_online = world.structs.get(&f.command_struct).map(|c| c.has(status::ONLINE) && !c.has(status::DESTROYED));
    if let Some(h) = world.planets.get_mut(&home) {
        h.defender = match (on_station, cmd_online) {
            (false, _) => super::world::Defender { vulnerable: Some(true), reason: format!("fleet {fleet_id} is away") },
            (true, Some(true)) => super::world::Defender { vulnerable: Some(false), reason: format!("Command Ship {} online on station", f.command_struct) },
            (true, Some(false)) => super::world::Defender { vulnerable: Some(true), reason: format!("Command Ship {} offline", f.command_struct) },
            (true, None) => super::world::Defender { vulnerable: None, reason: "Command Ship state not in the world".into() },
        };
        if h.location_list_start.as_deref().is_some_and(|s| !s.is_empty()) {
            match h.defender.vulnerable {
                Some(true) if h.raid_start == 0 => {
                    h.raid_start = height;
                    out.effects.push(Effect::RaidClock { planet: h.id.clone(), height });
                }
                Some(false) if h.raid_start != 0 => {
                    h.raid_start = 0;
                    out.effects.push(Effect::RaidClock { planet: h.id.clone(), height: 0 });
                }
                _ => {}
            }
        }
    }
    Ok(out)
}

/// The home planet of `owner` re-checks its defender after the owner's Command
/// Ship changed state or place, and starts or clears a running raid's clock
/// to match (`RefreshRaidVulnerability`, planet_cache.go).
fn refresh_home_raid(world: &mut World, owner: &str, height: u64, out: &mut Applied) {
    let home = world.players.get(owner).map(|p| p.home_planet.clone()).unwrap_or_default();
    let fleet = world.fleets.values().find(|f| f.owner == owner).cloned();
    let defender = match &fleet {
        None => super::world::Defender { vulnerable: None, reason: "owner's fleet not in the world".into() },
        Some(f) if f.command_struct.is_empty() => super::world::Defender { vulnerable: Some(true), reason: "fleet has no Command Ship".into() },
        Some(f) if f.on_station == Some(false) => super::world::Defender { vulnerable: Some(true), reason: format!("fleet {} is away", f.id) },
        Some(f) => match world.structs.get(&f.command_struct) {
            Some(c) if c.has(status::DESTROYED) => super::world::Defender { vulnerable: Some(true), reason: format!("Command Ship {} destroyed", c.id) },
            Some(c) if !c.has(status::ONLINE) => super::world::Defender { vulnerable: Some(true), reason: format!("Command Ship {} offline", c.id) },
            Some(c) => super::world::Defender { vulnerable: Some(false), reason: format!("Command Ship {} online on station", c.id) },
            None => super::world::Defender { vulnerable: None, reason: "Command Ship state not in the world".into() },
        },
    };
    let Some(h) = world.planets.get_mut(&home) else { return };
    h.defender = defender;
    if h.location_list_start.as_deref().is_some_and(|s| !s.is_empty()) {
        match h.defender.vulnerable {
            Some(true) if h.raid_start == 0 => {
                h.raid_start = height;
                out.effects.push(Effect::RaidClock { planet: h.id.clone(), height });
            }
            Some(false) if h.raid_start != 0 => {
                h.raid_start = 0;
                out.effects.push(Effect::RaidClock { planet: h.id.clone(), height: 0 });
            }
            _ => {}
        }
    }
}

/// `StructCache.GoOnline`, and `startProduction` for a rig: passive draw onto
/// the owner, the planet's production clock set, the planetary shield raised,
/// status online, and the Command Ship raid hook.
fn go_online(world: &mut World, height: u64, struct_id: &str, out: &mut Applied, _activate: bool) {
    let Some(s) = world.structs.get(struct_id).cloned() else { return };
    let Some(t) = world.types.get(&s.type_id).cloned() else {
        out.unmodelled.push("struct type not in the catalogue");
        return;
    };
    if let Some(owner) = world.players.get_mut(&s.owner) {
        match (owner.structs_load, t.passive_draw) {
            (Some(load), Some(pd)) => {
                owner.structs_load = Some(load + pd);
                out.effects.push(Effect::StructsLoad { player: s.owner.clone(), after: load + pd });
            }
            _ => out.unmodelled.push("passive draw or structs load not known"),
        }
    }
    if let Some(p) = s.planet.as_ref().and_then(|p| world.planets.get_mut(p)) {
        // The planet mirrors the one job its owner's slot holds.
        if t.ore_mining_difficulty > 0 {
            (p.mine_start, p.mining_active) = (height, 1);
            out.effects.push(Effect::MineClock { planet: p.id.clone(), height });
            out.effects.push(Effect::MiningActive { planet: p.id.clone(), after: 1 });
        }
        if t.ore_refining_difficulty > 0 {
            (p.refine_start, p.refining_active) = (height, 1);
            out.effects.push(Effect::RefineClock { planet: p.id.clone(), height });
            out.effects.push(Effect::RefiningActive { planet: p.id.clone(), after: 1 });
        }
        if let Some(c) = t.planetary_shield_contribution.filter(|c| *c > 0) {
            p.shield += c;
            out.effects.push(Effect::Shield { planet: p.id.clone(), after: p.shield });
        }
    }
    let st = world.structs.get_mut(struct_id).expect("present");
    st.status |= status::ONLINE;
    out.effects.push(Effect::Status { structure: struct_id.to_string(), after: st.status });
    out.unmodelled.push("planetary defense quantities");
    if t.is_command {
        refresh_home_raid(world, &s.owner, height, out);
    }
}

/// `StructCache.GoOffline`: the reverse of [`go_online`]; nothing happens to
/// a struct already offline.
fn go_offline(world: &mut World, height: u64, struct_id: &str, out: &mut Applied) {
    let Some(s) = world.structs.get(struct_id).cloned() else { return };
    if !s.has(status::ONLINE) {
        return;
    }
    let Some(t) = world.types.get(&s.type_id).cloned() else {
        out.unmodelled.push("struct type not in the catalogue");
        return;
    };
    if let Some(owner) = world.players.get_mut(&s.owner) {
        match (owner.structs_load, t.passive_draw) {
            (Some(load), Some(pd)) => {
                owner.structs_load = Some(load.saturating_sub(pd));
                out.effects.push(Effect::StructsLoad { player: s.owner.clone(), after: load.saturating_sub(pd) });
            }
            _ => out.unmodelled.push("passive draw or structs load not known"),
        }
    }
    if let Some(p) = s.planet.as_ref().and_then(|p| world.planets.get_mut(p)) {
        if t.ore_mining_difficulty > 0 {
            (p.mine_start, p.mining_active) = (0, 0);
            out.effects.push(Effect::MineClock { planet: p.id.clone(), height: 0 });
            out.effects.push(Effect::MiningActive { planet: p.id.clone(), after: 0 });
        }
        if t.ore_refining_difficulty > 0 {
            (p.refine_start, p.refining_active) = (0, 0);
            out.effects.push(Effect::RefineClock { planet: p.id.clone(), height: 0 });
            out.effects.push(Effect::RefiningActive { planet: p.id.clone(), after: 0 });
        }
        if let Some(c) = t.planetary_shield_contribution.filter(|c| *c > 0) {
            p.shield = p.shield.saturating_sub(c);
            out.effects.push(Effect::Shield { planet: p.id.clone(), after: p.shield });
        }
    }
    let st = world.structs.get_mut(struct_id).expect("present");
    st.status &= !status::ONLINE;
    out.effects.push(Effect::Status { structure: struct_id.to_string(), after: st.status });
    out.unmodelled.push("planetary defense quantities");
    if t.is_command {
        refresh_home_raid(world, &s.owner, height, out);
    }
}

fn charge_ok(world: &World, owner: &str, height: u64, need: Option<u64>, action: &str) -> Result<(), Refused> {
    let Some(need) = need else { return Ok(()) };
    let Some(last) = world.players.get(owner).and_then(|p| p.last_action) else { return Ok(()) };
    let have = super::rules::charge(height, last);
    if have < need {
        return Err(refused("insufficient_charge", format!("{action}: {owner} has {have}, needs {need}")));
    }
    Ok(())
}

/// `MsgStructActivate` (msg_server_struct_activate.go +
/// `ActivationReadinessCheck`): built, offline, not destroyed, owner online,
/// room for the passive draw, activate charge — then discharge and go online.
pub fn activate(world: &mut World, height: u64, struct_id: &str) -> Result<Applied, Refused> {
    let s = world.structs.get(struct_id).ok_or_else(|| refused("not_found", format!("{struct_id} not in the world")))?.clone();
    if s.has(status::DESTROYED) {
        return Err(refused("destroyed", format!("{struct_id} is destroyed")));
    }
    if !s.has(status::BUILT) {
        return Err(refused("building", format!("{struct_id} is not built")));
    }
    if s.has(status::ONLINE) {
        return Err(refused("online", format!("{struct_id} is already online")));
    }
    let t = world.types.get(&s.type_id).cloned();
    let owner = world.players.get(&s.owner);
    let headroom = forecast::build_headroom(owner, Some(0), t.as_ref().and_then(|t| t.passive_draw));
    let mut checks = vec![forecast::owner_power(owner), headroom];
    // `validateProducer` and `startProduction`: a rig needs ore to work on, and
    // one step a day is all there is. A raider does not stop it coming on.
    if let Some(t) = t.as_ref().filter(|t| t.is_producer()) {
        let mining = t.ore_mining_difficulty > 0;
        if owner.and_then(|o| if mining { o.mine_step } else { o.refine_step }).is_some_and(|d| d.done_today) {
            return Err(refused("solved_today", format!("{struct_id}'s step for today is done")));
        }
        checks.push(if mining {
            let ore = s.planet.as_ref().and_then(|p| world.planets.get(p)).and_then(|p| p.buried_ore);
            forecast::Check::known_pub("empty", ore.map(|o| o > 0), format!("buried ore {ore:?}"))
        } else {
            forecast::stored_ore(owner)
        });
    }
    if let Some(r) = first_block(&checks) {
        return Err(r);
    }
    charge_ok(world, &s.owner, height, t.and_then(|t| t.charge.activate), "activate")?;
    let mut out = discharge(world, height, &s.owner);
    go_online(world, height, struct_id, &mut out, true);
    Ok(out)
}

/// `MsgStructDeactivate`: built and online — then go offline. No charge.
pub fn deactivate(world: &mut World, height: u64, struct_id: &str) -> Result<Applied, Refused> {
    let s = world.structs.get(struct_id).ok_or_else(|| refused("not_found", format!("{struct_id} not in the world")))?.clone();
    if !s.has(status::BUILT) {
        return Err(refused("building", format!("{struct_id} is not built")));
    }
    if !s.has(status::ONLINE) {
        return Err(refused("offline", format!("{struct_id} is already offline")));
    }
    let mut out = Applied::default();
    go_offline(world, height, struct_id, &mut out);
    Ok(out)
}

/// `MsgStructMove` (msg_server_struct_move.go + `AttemptMove` and the
/// planet/fleet `MoveReadiness`): to a slot on the owner's own planet or
/// fleet. A Command Ship stays in its fleet and only changes ambit.
pub fn struct_move(world: &mut World, height: u64, struct_id: &str, to_fleet: bool, ambit: &str, slot: u64) -> Result<Applied, Refused> {
    let s = world.structs.get(struct_id).ok_or_else(|| refused("not_found", format!("{struct_id} not in the world")))?.clone();
    if s.has(status::DESTROYED) {
        return Err(refused("destroyed", format!("{struct_id} is destroyed")));
    }
    let t = world.types.get(&s.type_id).cloned().ok_or_else(|| refused("not_found", format!("type {} not in the catalogue", s.type_id)))?;
    charge_ok(world, &s.owner, height, t.charge.r#move, "move")?;
    if !s.has(status::ONLINE) {
        return Err(refused("offline", format!("{struct_id} is offline")));
    }
    if let Some(r) = first_block(&[forecast::owner_power(world.players.get(&s.owner))]) {
        return Err(r);
    }
    match t.movable {
        Some(false) => return Err(refused("immovable", format!("{} cannot move", t.name))),
        None => return Err(refused("not_found", "the type's movability is not in the catalogue")),
        Some(true) => {}
    }
    if !to_fleet && t.is_command {
        return Err(refused("command_struct_fleet_only", "a Command Ship stays in its fleet"));
    }
    let want_category = if to_fleet { "fleet" } else { "planet" };
    if !t.category.eq_ignore_ascii_case(want_category) {
        return Err(refused("outside_planet", format!("{} stands on a {}, not a {want_category}", t.name, t.category)));
    }
    let flag = match ambit {
        "water" => 2,
        "land" => 4,
        "air" => 8,
        "space" => 16,
        _ => return Err(refused("invalid_ambit", format!("'{ambit}' is not an ambit"))),
    };
    match t.possible_ambit {
        Some(m) if m & flag == 0 => return Err(refused("invalid_ambit", format!("{} cannot stand in {ambit}", t.name))),
        None => return Err(refused("not_found", "the type's possible ambits are not in the catalogue")),
        _ => {}
    }
    let owner = world.players.get(&s.owner).cloned().unwrap_or_default();
    let dest_id = if to_fleet {
        world.fleets.values().find(|f| f.owner == s.owner).map(|f| f.id.clone()).unwrap_or_default()
    } else {
        owner.home_planet.clone()
    };
    if dest_id.is_empty() {
        return Err(refused("not_found", "the owner has no such destination"));
    }
    let command_in_fleet = to_fleet && t.is_command;
    if !command_in_fleet {
        let slots = if to_fleet { world.fleets.get(&dest_id).map(|f| f.slots.clone()) } else { world.planets.get(&dest_id).map(|p| p.slots.clone()) }
            .ok_or_else(|| refused("not_found", format!("{dest_id} not in the world")))?;
        let occupants = slots.occupants.get(ambit).cloned().unwrap_or_default();
        let count = slots.counts.get(ambit).copied().unwrap_or(0);
        if slot >= count || slot as usize >= occupants.len() {
            return Err(refused("slot_unavailable", format!("{dest_id} has no {ambit} slot {slot}")));
        }
        if !occupants[slot as usize].is_empty() {
            return Err(refused("slot_occupied", format!("{dest_id} {ambit} slot {slot} holds {}", occupants[slot as usize])));
        }
    }
    let mut out = Applied::default();
    // Clear the old slot (a Command Ship holds no fleet slot).
    let clear = |sl: &mut super::world::Slots| {
        if let Some(v) = sl.occupants.get_mut(&s.ambit) {
            if let Some(x) = v.get_mut(s.slot as usize) {
                if x == struct_id {
                    x.clear();
                }
            }
        }
    };
    match s.location_type.as_str() {
        "planet" => {
            if let Some(p) = world.planets.get_mut(&s.location_id) {
                clear(&mut p.slots);
            }
        }
        "fleet" if !t.is_command => {
            if let Some(f) = world.fleets.get_mut(&s.location_id) {
                clear(&mut f.slots);
            }
        }
        _ => {}
    }
    {
        let st = world.structs.get_mut(struct_id).expect("present");
        st.ambit = ambit.to_string();
        if !command_in_fleet {
            st.location_type = want_category.to_string();
            st.location_id = dest_id.clone();
            st.slot = slot;
        }
    }
    if !command_in_fleet {
        let take = |sl: &mut super::world::Slots| {
            if let Some(v) = sl.occupants.get_mut(ambit) {
                v[slot as usize] = struct_id.to_string();
            }
        };
        if to_fleet {
            if let Some(f) = world.fleets.get_mut(&dest_id) {
                take(&mut f.slots);
            }
        } else if let Some(p) = world.planets.get_mut(&dest_id) {
            take(&mut p.slots);
        }
    }
    out.effects.push(Effect::StructPlace { structure: struct_id.to_string(), location: dest_id, ambit: ambit.to_string(), slot });
    out.effects.extend(discharge(world, height, &s.owner).effects);
    Ok(out)
}

/// A discharging message landed for `player` at `height`.
pub fn discharge(world: &mut World, height: u64, player: &str) -> Applied {
    if let Some(p) = world.players.get_mut(player) {
        p.last_action = Some(height);
    }
    Applied { effects: vec![Effect::LastAction { player: player.to_string(), height }], unmodelled: vec![] }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mirror::world::{DailyStep, PlanetState, PlayerState, StructState, TypeRules};

    const BUILT_ONLINE: u64 = status::MATERIALIZED | status::BUILT | status::ONLINE;

    fn world() -> World {
        let mut w = World::default();
        w.types.insert("14".into(), TypeRules { name: "Ore Extractor".into(), ore_mining_difficulty: 14_000, build_draw: Some(10), passive_draw: Some(20), ..Default::default() });
        w.types.insert("15".into(), TypeRules { name: "Ore Refinery".into(), ore_refining_difficulty: 28_000, build_draw: Some(10), passive_draw: Some(30), ..Default::default() });
        w.players.insert(
            "1-1".into(),
            PlayerState { id: "1-1".into(), stored_ore: Some(0), load: Some(0), structs_load: Some(10), capacity: Some(100), capacity_secondary: Some(0), ..Default::default() },
        );
        w.planets.insert(
            "2-1".into(),
            PlanetState { id: "2-1".into(), owner: "1-1".into(), mine_start: 500, refine_start: 600, mining_active: 1, refining_active: 1, buried_ore: Some(2), complete: Some(false), location_list_start: Some(String::new()), ..Default::default() },
        );
        w.structs.insert("5-1".into(), StructState { id: "5-1".into(), owner: "1-1".into(), type_id: "14".into(), status: BUILT_ONLINE, planet: Some("2-1".into()), ..Default::default() });
        w.structs.insert("5-2".into(), StructState { id: "5-2".into(), owner: "1-1".into(), type_id: "15".into(), status: BUILT_ONLINE, planet: Some("2-1".into()), ..Default::default() });
        w
    }

    fn on_step(w: &mut World, mine: u32, refine: u32) {
        let p = w.players.get_mut("1-1").unwrap();
        p.mine_step = Some(DailyStep { step: mine, required: 3, done_today: false });
        p.refine_step = Some(DailyStep { step: refine, required: 6, done_today: false });
    }

    #[test]
    fn a_step_short_of_the_last_moves_nothing_and_switches_the_rig_off() {
        let mut w = world();
        on_step(&mut w, 2, 1);
        w.players.get_mut("1-1").unwrap().structs_load = Some(50);
        let a = mine(&mut w, 20_000, "5-1").unwrap();
        assert_eq!((w.planets["2-1"].buried_ore, w.players["1-1"].stored_ore), (Some(2), Some(0)), "no ore yet");
        assert_eq!((w.planets["2-1"].mine_start, w.planets["2-1"].mining_active), (0, 0));
        assert_eq!(w.players["1-1"].structs_load, Some(30), "its draw is given back");
        assert!(!w.structs["5-1"].has(status::ONLINE));
        assert_eq!(w.players["1-1"].mine_step, Some(DailyStep { step: 3, required: 3, done_today: true }));
        assert!(a.unmodelled.iter().all(|u| !u.contains("finishes a run")));
        assert_eq!(mine(&mut w, 20_001, "5-1").unwrap_err().rule, "offline", "one step a day");
        assert_eq!(activate(&mut w, 20_001, "5-1").unwrap_err().rule, "solved_today");
    }

    #[test]
    fn the_third_mine_step_takes_one_ore_from_the_planet() {
        let mut w = world();
        on_step(&mut w, 3, 1);
        let a = mine(&mut w, 20_000, "5-1").unwrap();
        assert_eq!((w.planets["2-1"].buried_ore, w.players["1-1"].stored_ore), (Some(1), Some(1)));
        assert!(a.effects.contains(&Effect::BuriedOre { planet: "2-1".into(), delta: -1, after: 1 }));
        assert_eq!(w.players["1-1"].mine_step.unwrap().step, 1, "a new run");
    }

    #[test]
    fn the_sixth_refine_step_turns_one_ore_into_one_alpha() {
        let mut w = world();
        on_step(&mut w, 1, 6);
        assert_eq!(refine(&mut w, 30_000, "5-2").unwrap_err().rule, "ore", "ore is needed for every step");
        w.players.get_mut("1-1").unwrap().stored_ore = Some(1);
        let a = refine(&mut w, 30_000, "5-2").unwrap();
        assert_eq!(w.players["1-1"].stored_ore, Some(0));
        assert!(a.effects.contains(&Effect::AlphaMinted { player: "1-1".into(), ualpha: 1_000_000 }));
    }

    #[test]
    fn an_unread_run_promises_no_payout() {
        let mut w = world();
        let a = mine(&mut w, 20_000, "5-1").unwrap();
        assert_eq!(w.planets["2-1"].buried_ore, Some(2));
        assert!(a.unmodelled.iter().any(|u| u.contains("have not been read")));
    }

    #[test]
    fn an_empty_planet_refuses_mining() {
        let mut w = world();
        w.planets.get_mut("2-1").unwrap().buried_ore = Some(0);
        assert_eq!(mine(&mut w, 60_000, "5-1").unwrap_err().rule, "empty");
    }

    #[test]
    fn a_built_rig_stays_off_until_it_is_switched_on() {
        let mut w = world();
        let p = w.planets.get_mut("2-1").unwrap();
        (p.mining_active, p.mine_start) = (0, 0);
        w.structs.get_mut("5-1").unwrap().status = status::MATERIALIZED;
        // Its own draw does not count against completing it.
        w.types.get_mut("14").unwrap().passive_draw = Some(100);
        build_complete(&mut w, 7_000, "5-1").unwrap();
        assert_eq!(w.structs["5-1"].status, status::MATERIALIZED | status::BUILT);
        assert_eq!((w.planets["2-1"].mine_start, w.players["1-1"].structs_load), (0, Some(0)));
        activate(&mut w, 7_100, "5-1").unwrap();
        assert_eq!((w.planets["2-1"].mine_start, w.planets["2-1"].mining_active), (7_100, 1));
        assert_eq!((w.structs["5-1"].status, w.players["1-1"].structs_load), (BUILT_ONLINE, Some(100)));
    }

    #[test]
    fn a_completion_the_power_cannot_carry_is_refused() {
        let mut w = world();
        w.types.insert("16".into(), TypeRules { name: "Orbital Shield Generator".into(), build_draw: Some(10), passive_draw: Some(200), ..Default::default() });
        let s = w.structs.get_mut("5-1").unwrap();
        (s.status, s.type_id) = (status::MATERIALIZED, "16".into());
        assert_eq!(build_complete(&mut w, 7_000, "5-1").unwrap_err().rule, "capacity_exceeded");
    }

    #[test]
    fn a_discharge_resets_charge_to_zero() {
        let mut w = world();
        discharge(&mut w, 9_000, "1-1");
        assert_eq!(crate::mirror::rules::charge(9_000, w.players["1-1"].last_action.unwrap()), 0);
    }

    fn fleets_world() -> World {
        use crate::mirror::world::{Defender, FleetState};
        let mut w = world();
        // 1-1 at home on 2-1 with Command Ship 5-9; 2-2 belongs to 1-2, whose
        // Command Ship is down; 1-3 lives on 2-3.
        w.players.get_mut("1-1").unwrap().home_planet = "2-1".into();
        for (pid, home) in [("1-2", "2-2"), ("1-3", "2-3")] {
            w.players.insert(pid.into(), PlayerState { id: pid.into(), home_planet: home.into(), load: Some(0), structs_load: Some(0), capacity: Some(10), capacity_secondary: Some(0), ..Default::default() });
        }
        w.structs.insert("5-9".into(), StructState { id: "5-9".into(), owner: "1-1".into(), type_id: "14".into(), status: BUILT_ONLINE, ..Default::default() });
        w.structs.insert("5-8".into(), StructState { id: "5-8".into(), owner: "1-3".into(), type_id: "14".into(), status: BUILT_ONLINE, ..Default::default() });
        w.planets.get_mut("2-1").unwrap().defender = Defender { vulnerable: Some(false), reason: "on station".into() };
        w.planets.insert(
            "2-2".into(),
            PlanetState {
                id: "2-2".into(),
                owner: "1-2".into(),
                mine_start: 100,
                mining_active: 1,
                complete: Some(false),
                location_list_start: Some(String::new()),
                location_list_end: Some(String::new()),
                location_list_count: Some(0),
                location_list_extra: Some(1),
                defender: Defender { vulnerable: Some(true), reason: "Command Ship offline".into() },
                ..Default::default()
            },
        );
        w.planets.insert("2-3".into(), PlanetState { id: "2-3".into(), owner: "1-3".into(), complete: Some(false), location_list_start: Some(String::new()), ..Default::default() });
        w.fleets.insert("9-1".into(), FleetState { id: "9-1".into(), owner: "1-1".into(), planet: Some("2-1".into()), on_station: Some(true), command_struct: "5-9".into(), ..Default::default() });
        w.fleets.insert("9-3".into(), FleetState { id: "9-3".into(), owner: "1-3".into(), planet: Some("2-3".into()), on_station: Some(true), command_struct: "5-8".into(), ..Default::default() });
        w
    }

    #[test]
    fn arriving_first_starts_the_raid_and_leaves_home_open() {
        let mut w = fleets_world();
        fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap();
        let p = &w.planets["2-2"];
        assert_eq!((p.location_list_start.as_deref(), p.raider_arrived, p.raid_start), (Some("9-1"), 1_000, 1_000));
        assert_eq!(w.fleets["9-1"].on_station, Some(false));
        assert_eq!(w.planets["2-1"].defender.vulnerable, Some(true), "the Command Ship left home");
    }

    #[test]
    fn a_second_visitor_queues_behind_the_first_and_is_promoted_when_it_leaves() {
        let mut w = fleets_world();
        fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap();
        fleet_move(&mut w, 1_010, "9-3", "2-2").unwrap();
        assert_eq!(w.planets["2-2"].location_list_end.as_deref(), Some("9-3"));
        assert_eq!((w.fleets["9-3"].forward.as_str(), w.fleets["9-1"].backward.as_str()), ("9-1", "9-3"));
        assert_eq!(w.planets["2-2"].location_list_count, Some(2));
        // 9-1 goes home: 9-3 heads the list; the raid's arrival stands.
        fleet_move(&mut w, 1_050, "9-1", "2-1").unwrap();
        let p = &w.planets["2-2"];
        assert_eq!((p.location_list_start.as_deref(), p.raider_arrived, p.raid_start), (Some("9-3"), 1_000, 1_000));
        assert_eq!(w.fleets["9-3"].forward, "");
        assert_eq!(w.fleets["9-1"].on_station, Some(true));
        assert_eq!(w.planets["2-1"].defender.vulnerable, Some(false), "home again, Command Ship online");
    }

    #[test]
    fn the_last_visitor_leaving_ends_the_raid_and_moves_no_ore_clock() {
        let mut w = fleets_world();
        fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap();
        let a = fleet_move(&mut w, 1_300, "9-1", "2-1").unwrap();
        let p = &w.planets["2-2"];
        assert_eq!((p.location_list_start.as_deref(), p.raider_arrived, p.raid_start), (Some(""), 0, 0));
        assert_eq!(p.mine_start, 100, "the puzzle and its deadline are as they were");
        assert!(!a.effects.iter().any(|e| matches!(e, Effect::MineClock { .. })));
    }

    #[test]
    fn moves_the_chain_refuses_are_refused() {
        let mut w = fleets_world();
        w.planets.get_mut("2-2").unwrap().complete = Some(true);
        assert_eq!(fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap_err().rule, "not_active");
        let mut w = fleets_world();
        w.structs.get_mut("5-9").unwrap().status = status::MATERIALIZED | status::BUILT;
        assert_eq!(fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap_err().rule, "command_offline");
        let mut w = fleets_world();
        let p = w.planets.get_mut("2-2").unwrap();
        p.location_list_count = Some(2);
        p.location_list_extra = Some(1);
        assert_eq!(fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap_err().rule, "queue_full");
    }

    #[test]
    fn an_unknown_queue_is_named_not_guessed() {
        let mut w = fleets_world();
        w.planets.get_mut("2-2").unwrap().location_list_count = None;
        let a = fleet_move(&mut w, 1_000, "9-1", "2-2").unwrap();
        assert!(a.unmodelled.contains(&"visitor queue capacity not known"));
    }

    #[test]
    fn switching_a_rig_off_ends_its_job() {
        let mut w = world();
        w.players.get_mut("1-1").unwrap().structs_load = Some(50);
        deactivate(&mut w, 2_000, "5-1").unwrap();
        let p = &w.planets["2-1"];
        assert_eq!((p.mining_active, p.mine_start), (0, 0));
        assert_eq!(w.players["1-1"].structs_load, Some(30), "passive draw 20 released");
        assert!(!w.structs["5-1"].has(status::ONLINE));
        assert_eq!(deactivate(&mut w, 2_001, "5-1").unwrap_err().rule, "offline");
    }

    #[test]
    fn switching_a_rig_on_spends_charge_and_opens_a_fresh_job() {
        let mut w = world();
        w.types.get_mut("14").unwrap().charge.activate = Some(3);
        w.players.get_mut("1-1").unwrap().last_action = Some(1_999);
        deactivate(&mut w, 2_000, "5-1").unwrap();
        assert_eq!(activate(&mut w, 2_001, "5-1").unwrap_err().rule, "insufficient_charge", "2 < 3");
        activate(&mut w, 2_002, "5-1").unwrap();
        let p = &w.planets["2-1"];
        assert_eq!((p.mining_active, p.mine_start), (1, 2_002));
        assert_eq!(w.players["1-1"].last_action, Some(2_002));
        assert_eq!(activate(&mut w, 2_100, "5-1").unwrap_err().rule, "online");
    }

    #[test]
    fn a_shield_struct_raises_and_lowers_the_planets_shield() {
        let mut w = world();
        w.types.insert("20".into(), TypeRules { name: "Shield".into(), planetary_shield_contribution: Some(25), passive_draw: Some(1), build_draw: Some(1), ..Default::default() });
        w.structs.insert("5-7".into(), StructState { id: "5-7".into(), owner: "1-1".into(), type_id: "20".into(), status: status::MATERIALIZED, planet: Some("2-1".into()), ..Default::default() });
        let before = w.planets["2-1"].shield;
        build_complete(&mut w, 3_000, "5-7").unwrap();
        assert_eq!(w.planets["2-1"].shield, before + 25);
        deactivate(&mut w, 3_100, "5-7").unwrap();
        assert_eq!(w.planets["2-1"].shield, before);
    }

    #[test]
    fn a_command_ship_going_offline_opens_a_running_raid_at_home() {
        let mut w = fleets_world();
        w.types.insert("1".into(), TypeRules { name: "Command Ship".into(), is_command: true, passive_draw: Some(1), ..Default::default() });
        w.structs.get_mut("5-9").unwrap().type_id = "1".into();
        let home = w.planets.get_mut("2-1").unwrap();
        home.location_list_start = Some("9-7".into());
        home.raid_start = 0;
        deactivate(&mut w, 4_000, "5-9").unwrap();
        assert_eq!(w.planets["2-1"].defender.vulnerable, Some(true));
        assert_eq!(w.planets["2-1"].raid_start, 4_000, "the raid clock starts once shields are down");
    }

    fn movers() -> World {
        use crate::mirror::world::{ChargeCosts, FleetState, Slots};
        let mut w = fleets_world();
        w.types.insert(
            "3".into(),
            TypeRules { name: "Frigate".into(), category: "fleet".into(), possible_ambit: Some(8 | 16), movable: Some(true), charge: ChargeCosts { r#move: Some(2), ..Default::default() }, ..Default::default() },
        );
        let slots = |a: &str, occ: Vec<&str>| {
            let mut sl = Slots::default();
            for amb in ["land", "water", "air", "space"] {
                let v: Vec<String> = if amb == a { occ.iter().map(|x| x.to_string()).collect() } else { vec![String::new(); 4] };
                sl.occupants.insert(amb.into(), v);
                sl.counts.insert(amb.into(), 4);
            }
            sl
        };
        w.fleets.insert("9-1".into(), FleetState { slots: slots("air", vec!["5-30", "", "", ""]), ..w.fleets["9-1"].clone() });
        w.structs.insert(
            "5-30".into(),
            StructState { id: "5-30".into(), owner: "1-1".into(), type_id: "3".into(), status: BUILT_ONLINE, location_type: "fleet".into(), location_id: "9-1".into(), ambit: "air".into(), slot: 0, ..Default::default() },
        );
        w.players.get_mut("1-1").unwrap().last_action = Some(0);
        w
    }

    #[test]
    fn a_struct_move_frees_the_old_slot_and_takes_the_new() {
        let mut w = movers();
        struct_move(&mut w, 100, "5-30", true, "space", 2).unwrap();
        let f = &w.fleets["9-1"];
        assert_eq!(f.slots.occupants["air"][0], "");
        assert_eq!(f.slots.occupants["space"][2], "5-30");
        assert_eq!((w.structs["5-30"].ambit.as_str(), w.structs["5-30"].slot), ("space", 2));
        assert_eq!(w.players["1-1"].last_action, Some(100), "a move discharges");
    }

    #[test]
    fn moves_the_chain_refuses_are_refused_with_its_reasons() {
        let mut w = movers();
        assert_eq!(struct_move(&mut w, 100, "5-30", true, "land", 0).unwrap_err().rule, "invalid_ambit");
        assert_eq!(struct_move(&mut w, 100, "5-30", true, "air", 0).unwrap_err().rule, "slot_occupied");
        assert_eq!(struct_move(&mut w, 100, "5-30", true, "air", 9).unwrap_err().rule, "slot_unavailable");
        assert_eq!(struct_move(&mut w, 100, "5-30", false, "air", 0).unwrap_err().rule, "outside_planet");
        assert_eq!(struct_move(&mut w, 1, "5-30", true, "space", 0).unwrap_err().rule, "insufficient_charge");
        w.types.get_mut("3").unwrap().movable = Some(false);
        assert_eq!(struct_move(&mut w, 100, "5-30", true, "space", 0).unwrap_err().rule, "immovable");
    }
}
