//! Multi-cycle projection: a player's planet run, played forward through the
//! chain's own transitions.
//!
//! A run is counted in days: each day a player can earn one mine step and one
//! refine step, three of the first take an ore from the planet, six of the
//! second turn a stored ore into Alpha. It ends when the planet is dry and the
//! pile refined — the moment the player can explore.
//!
//! Assumptions, stated in every result: every day's steps are proven that day
//! (real runs are later by any day missed, never earlier); no other player
//! acts on the planet and no raid stands across a midnight.

use serde::Serialize;

use super::rules;
use super::forecast::{self, CheckState};
use super::transition::{Refused, UALPHA_PER_REFINE};
use super::world::{PlanetState, World};
use crate::mcp::perception::status;

/// Days a run is followed for. A pile of ore takes six days each.
const MAX_DAYS: u64 = 3_650;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Projection {
    pub player: String,
    pub planet: String,
    /// Buried ore and stored ore at the start.
    pub buried_ore: u64,
    pub stored_ore: u64,
    pub mines: u64,
    pub refines: u64,
    pub ualpha: u64,
    /// Height of the mine that takes the planet's last ore.
    pub depleted_at: Option<u64>,
    /// Planet dry AND pile refined (or nothing to refine with): the player
    /// can explore without stranding ore.
    pub drained_at: Option<u64>,
    /// The chain would refuse the next step for this reason.
    pub stalled: Option<Refused>,
    /// Days the run takes, today included.
    pub days: u64,
    /// Heights of the projected mines, in order.
    pub mine_heights: Vec<u64>,
}

fn has_rig(world: &World, planet: &str, mining: bool) -> bool {
    world.structs.values().any(|s| {
        s.planet.as_deref() == Some(planet)
            && s.has(status::BUILT)
            && !s.has(status::DESTROYED)
            && world.types.get(&s.type_id).is_some_and(|t| if mining { t.ore_mining_difficulty > 0 } else { t.ore_refining_difficulty > 0 })
    })
}

/// How the days are laid out: blocks in one, and steps in a run.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pace {
    pub blocks_per_day: u64,
    pub mine_steps: u32,
    pub refine_steps: u32,
}

impl Pace {
    /// The live rules at the chain's measured pace.
    pub fn live() -> Self {
        Pace {
            blocks_per_day: crate::chain_clock::blocks_per_day() as u64,
            mine_steps: crate::hasher::work::DEFAULT_MINE_STEPS,
            refine_steps: crate::hasher::work::DEFAULT_REFINE_STEPS,
        }
    }
}

/// Project every player in `players` (each on its own home planet), in one
/// pass over the world: structs are grouped by owner once and each run works
/// on a small world of its own — the player, the planet, its rigs — so the
/// cost is linear in the team, not quadratic.
pub fn project_all(world: &World, tip: u64, players: &[String], pace: Pace) -> Vec<Projection> {
    let mut by_owner: std::collections::HashMap<&str, Vec<&super::world::StructState>> = std::collections::HashMap::new();
    for s in world.structs.values() {
        by_owner.entry(s.owner.as_str()).or_default().push(s);
    }
    let mut out: Vec<Projection> = players
        .iter()
        .filter_map(|pid| {
            let mine = by_owner.get(pid.as_str())?;
            let planet = mine
                .iter()
                .find_map(|s| s.planet.as_ref().filter(|p| world.planets.get(*p).is_some_and(|pl: &PlanetState| pl.owner == *pid)))?;
            let mut small = World { types: world.types.clone(), day_start: world.day_start, ..World::default() };
            small.planets.insert(planet.clone(), world.planets.get(planet)?.clone());
            small.players.insert(pid.clone(), world.players.get(pid)?.clone());
            for s in mine.iter().filter(|s| s.planet.as_deref() == Some(planet.as_str())) {
                small.structs.insert(s.id.clone(), (*s).clone());
            }
            project(&small, tip, pid, pace)
        })
        .collect();
    out.sort_by_key(|p| (p.drained_at.unwrap_or(u64::MAX), p.player.clone()));
    out
}

/// Project `player`'s planet run from `world` as of committed tip `tip`. Pure.
pub fn project(world: &World, tip: u64, player: &str, pace: Pace) -> Option<Projection> {
    let planet_id = world
        .structs
        .values()
        .filter(|s| s.owner == player)
        .find_map(|s| s.planet.clone().filter(|p| world.planets.get(p).is_some_and(|pl: &PlanetState| pl.owner == player)))?;
    let planet = world.planets.get(&planet_id)?;
    let owner = world.players.get(player)?;
    let exec = rules::earliest_execution(tip);
    let (mut buried, mut stored) = (planet.buried_ore.unwrap_or(0), owner.stored_ore.unwrap_or(0));
    let mut out = Projection {
        player: player.to_string(),
        planet: planet_id.clone(),
        buried_ore: buried,
        stored_ore: stored,
        mines: 0,
        refines: 0,
        ualpha: 0,
        depleted_at: (planet.buried_ore == Some(0)).then_some(exec),
        drained_at: None,
        stalled: None,
        days: 0,
        mine_heights: Vec::new(),
    };
    let power = forecast::owner_power(Some(owner));
    if power.state == CheckState::Blocked && power.exact {
        out.stalled = Some(Refused { rule: power.rule, detail: power.detail });
        return Some(out);
    }
    let (miner, refinery) = (has_rig(world, &planet_id, true), has_rig(world, &planet_id, false));
    // Steps already behind each run, and whether today's is taken.
    let begun = |s: Option<super::world::DailyStep>| s.map_or((0, false), |d| (d.step - 1, d.done_today));
    let ((mut mined, mine_done), (mut refined, refine_done)) = (begun(owner.mine_step), begun(owner.refine_step));
    let tomorrow = world.day_start.unwrap_or(exec) + pace.blocks_per_day;
    let at = |day: u64| if day == 0 { exec } else { tomorrow.max(exec) + (day - 1) * pace.blocks_per_day };
    for day in 0..MAX_DAYS {
        if buried == 0 && (stored == 0 || !refinery) {
            // Dry since the last day anything was done.
            out.drained_at = Some(at(day.saturating_sub(1)));
            break;
        }
        if !(miner && buried > 0) && !(refinery && stored > 0) {
            break;
        }
        let height = at(day);
        out.days = day + 1;
        // Refining first: it works on ore already in hand.
        if refinery && stored > 0 && !(day == 0 && refine_done) {
            refined += 1;
            if refined >= pace.refine_steps {
                (refined, stored) = (0, stored - 1);
                out.refines += 1;
                out.ualpha += UALPHA_PER_REFINE;
            }
        }
        if miner && buried > 0 && !(day == 0 && mine_done) {
            mined += 1;
            if mined >= pace.mine_steps {
                (mined, buried, stored) = (0, buried - 1, stored + 1);
                out.mines += 1;
                out.mine_heights.push(height);
                if buried == 0 {
                    out.depleted_at = Some(height);
                }
            }
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mirror::world::{PlayerState, StructState, TypeRules};

    const BUILT_ONLINE: u64 = status::MATERIALIZED | status::BUILT | status::ONLINE;

    fn world(buried: u64, with_refinery: bool) -> World {
        let mut w = World::default();
        w.types.insert("14".into(), TypeRules { ore_mining_difficulty: 125, ..Default::default() });
        w.types.insert("15".into(), TypeRules { ore_refining_difficulty: 125, ..Default::default() });
        w.players.insert(
            "1-1".into(),
            PlayerState { id: "1-1".into(), stored_ore: Some(0), load: Some(0), structs_load: Some(0), capacity: Some(10), capacity_secondary: Some(0), ..Default::default() },
        );
        w.planets.insert(
            "2-1".into(),
            PlanetState {
                id: "2-1".into(),
                owner: "1-1".into(),
                mine_start: 1_000,
                refine_start: 1_000,
                mining_active: 1,
                refining_active: u64::from(with_refinery),
                buried_ore: Some(buried),
                complete: Some(false),
                location_list_start: Some(String::new()),
                ..Default::default()
            },
        );
        w.structs.insert("5-1".into(), StructState { id: "5-1".into(), owner: "1-1".into(), type_id: "14".into(), status: BUILT_ONLINE, planet: Some("2-1".into()), ..Default::default() });
        if with_refinery {
            w.structs.insert("5-2".into(), StructState { id: "5-2".into(), owner: "1-1".into(), type_id: "15".into(), status: BUILT_ONLINE, planet: Some("2-1".into()), ..Default::default() });
        }
        w
    }

    const PACE: Pace = Pace { blocks_per_day: 1_000, mine_steps: 3, refine_steps: 6 };

    #[test]
    fn a_miner_alone_takes_three_days_an_ore() {
        let p = project(&world(3, false), 1_000, "1-1", PACE).unwrap();
        assert_eq!((p.mines, p.refines, p.days), (3, 0, 9));
        assert_eq!(p.mine_heights, vec![1_001 + 2_000, 1_001 + 5_000, 1_001 + 8_000]);
        assert_eq!((p.depleted_at, p.drained_at), (Some(9_001), Some(9_001)), "no refinery: dry is drained");
    }

    #[test]
    fn refining_is_what_a_planet_waits_for() {
        let p = project(&world(3, true), 1_000, "1-1", PACE).unwrap();
        assert_eq!((p.mines, p.refines, p.ualpha), (3, 3, 3_000_000));
        // The first ore comes on day 3; three ore are 18 refine days after it.
        assert_eq!((p.depleted_at, p.days), (Some(9_001), 21));
        assert_eq!(p.drained_at, Some(1_001 + 20_000));
    }

    #[test]
    fn a_run_in_progress_counts_and_todays_step_is_not_done_twice() {
        use crate::mirror::world::DailyStep;
        let mut w = world(1, false);
        w.players.get_mut("1-1").unwrap().mine_step = Some(DailyStep { step: 3, required: 3, done_today: false });
        assert_eq!(project(&w, 1_000, "1-1", PACE).unwrap().mine_heights, vec![1_001], "one step from paying out");
        w.players.get_mut("1-1").unwrap().mine_step = Some(DailyStep { step: 3, required: 3, done_today: true });
        w.day_start = Some(400);
        assert_eq!(project(&w, 1_000, "1-1", PACE).unwrap().mine_heights, vec![1_400], "tomorrow, when the day turns");
    }

    #[test]
    fn an_empty_planet_with_an_empty_pile_is_drained_now() {
        let p = project(&world(0, true), 1_000, "1-1", PACE).unwrap();
        assert_eq!((p.mines, p.refines, p.days), (0, 0, 0));
        assert_eq!(p.drained_at, Some(1_001));
    }

    #[test]
    fn an_offline_owner_stalls_the_run() {
        let mut w = world(3, false);
        w.players.get_mut("1-1").unwrap().load = Some(50);
        let p = project(&w, 1_000, "1-1", PACE).unwrap();
        assert_eq!(p.stalled.map(|r| r.rule), Some("player_offline"));
        assert_eq!(p.mines, 0);
    }
}
