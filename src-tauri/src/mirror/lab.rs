//! Design lab: the economy played forward under alternative rules.
//!
//! A scenario overrides how many daily steps an ore or an Alpha takes, and
//! every player's planet run is projected under it as it is for the live chain
//! ([`super::project`]). Scenarios are compared on what players would get
//! and when: mines, refines, alpha, and how long until a planet is dry and
//! the player can explore.
//!
//! This measures the MECHANICAL effect of a rule change on the world as it
//! stands — it assumes every player earns every day's steps, and does not
//! model how they would adapt.

use serde::{Deserialize, Serialize};

use super::project::{project_all, Pace, Projection};
use super::world::World;

/// An unknown key is an error: a rule that is silently ignored would come back
/// as "no effect".
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub name: String,
    /// Daily steps an ore takes; the live rule when left out.
    #[serde(default)]
    pub mine_steps: Option<u32>,
    /// Daily steps an Alpha takes; the live rule when left out.
    #[serde(default)]
    pub refine_steps: Option<u32>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Outcome {
    pub scenario: Scenario,
    pub players: usize,
    pub mines: u64,
    pub refines: u64,
    pub ualpha: u64,
    /// Players whose run ends in a drained planet (explore-ready) and the
    /// blocks until then: median and 90th percentile.
    pub drained: usize,
    pub median_drained_blocks: Option<u64>,
    pub p90_drained_blocks: Option<u64>,
    /// Runs the chain would stop part-way (offline owner, …).
    pub stalled: usize,
}

fn percentile(sorted: &[u64], p: f64) -> Option<u64> {
    if sorted.is_empty() {
        return None;
    }
    let i = ((sorted.len() - 1) as f64 * p).round() as usize;
    Some(sorted[i])
}

/// Summarise projections run from tip `tip`. Pure.
pub fn summarise(scenario: &Scenario, runs: &[Projection], tip: u64) -> Outcome {
    let exec = super::rules::earliest_execution(tip);
    let mut drained: Vec<u64> = runs.iter().filter_map(|p| p.drained_at).map(|h| h.saturating_sub(exec)).collect();
    drained.sort_unstable();
    Outcome {
        scenario: scenario.clone(),
        players: runs.len(),
        mines: runs.iter().map(|p| p.mines).sum(),
        refines: runs.iter().map(|p| p.refines).sum(),
        ualpha: runs.iter().map(|p| p.ualpha).sum(),
        drained: drained.len(),
        median_drained_blocks: percentile(&drained, 0.5),
        p90_drained_blocks: percentile(&drained, 0.9),
        stalled: runs.iter().filter(|p| p.stalled.is_some()).count(),
    }
}

/// Every scenario over `players`, against `live` rules. Pure.
pub fn run(world: &World, tip: u64, players: &[String], scenarios: &[Scenario], live: Pace) -> Vec<Outcome> {
    scenarios
        .iter()
        .map(|s| {
            let pace = Pace { mine_steps: s.mine_steps.unwrap_or(live.mine_steps).max(1), refine_steps: s.refine_steps.unwrap_or(live.refine_steps).max(1), ..live };
            summarise(s, &project_all(world, tip, players, pace), tip)
        })
        .collect()
}

/// The scenarios run when none are given: the live rules, then each run
/// halved.
pub fn default_scenarios(live: Pace) -> Vec<Scenario> {
    let half = |n: u32| n.div_ceil(2);
    vec![
        Scenario { name: "live rules".into(), mine_steps: None, refine_steps: None },
        Scenario { name: format!("refine steps {} → {}", live.refine_steps, half(live.refine_steps)), mine_steps: None, refine_steps: Some(half(live.refine_steps)) },
        Scenario { name: format!("mine steps {} → {}", live.mine_steps, half(live.mine_steps)), mine_steps: Some(half(live.mine_steps)), refine_steps: None },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::perception::status;
    use crate::mirror::world::{PlanetState, PlayerState, StructState, TypeRules};

    fn world() -> World {
        let mut w = World::default();
        w.types.insert("14".into(), TypeRules { ore_mining_difficulty: 1_000, ..Default::default() });
        w.types.insert("15".into(), TypeRules { ore_refining_difficulty: 2_000, ..Default::default() });
        for i in 1..=3 {
            let (pid, planet) = (format!("1-{i}"), format!("2-{i}"));
            w.players.insert(pid.clone(), PlayerState { id: pid.clone(), stored_ore: Some(0), load: Some(0), structs_load: Some(0), capacity: Some(10), capacity_secondary: Some(0), ..Default::default() });
            w.planets.insert(
                planet.clone(),
                PlanetState { id: planet.clone(), owner: pid.clone(), mine_start: 100, refine_start: 100, mining_active: 1, refining_active: 1, buried_ore: Some(i), complete: Some(false), location_list_start: Some(String::new()), ..Default::default() },
            );
            for (sid, ty) in [(format!("5-{i}0"), "14"), (format!("5-{i}1"), "15")] {
                w.structs.insert(sid.clone(), StructState { id: sid, owner: pid.clone(), type_id: ty.into(), status: status::MATERIALIZED | status::BUILT | status::ONLINE, planet: Some(planet.clone()), ..Default::default() });
            }
        }
        w
    }

    #[test]
    fn a_rule_the_lab_does_not_know_is_refused() {
        let s = |t: &str| serde_json::from_str::<Vec<Scenario>>(t);
        assert_eq!(s(r#"[{"name":"half","refine_steps":3}]"#).unwrap()[0].refine_steps, Some(3));
        assert!(s(r#"[{"name":"old","refine_range":14000}]"#).unwrap_err().to_string().contains("refine_range"));
    }

    fn players() -> Vec<String> {
        vec!["1-1".into(), "1-2".into(), "1-3".into()]
    }

    const LIVE: Pace = Pace { blocks_per_day: 1_000, mine_steps: 3, refine_steps: 6 };

    #[test]
    fn the_live_scenario_yields_every_ore_as_alpha() {
        let o = &run(&world(), 100, &players(), &default_scenarios(LIVE), LIVE)[0];
        assert_eq!((o.players, o.mines, o.refines, o.ualpha), (3, 6, 6, 6_000_000), "1+2+3 ore");
        assert_eq!(o.drained, 3);
    }

    #[test]
    fn fewer_refine_steps_drain_planets_sooner_for_the_same_alpha() {
        let o = run(&world(), 100, &players(), &default_scenarios(LIVE), LIVE);
        assert_eq!(o[0].ualpha, o[1].ualpha, "same ore, same alpha");
        assert!(o[1].p90_drained_blocks.unwrap() < o[0].p90_drained_blocks.unwrap());
        // Mining is not what a planet waits for.
        assert!(o[0].p90_drained_blocks.unwrap() - o[2].p90_drained_blocks.unwrap() <= 2_000);
    }
}
