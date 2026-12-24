//! Both sides of raids not yet sent, for the odds on the Targets list.
//!
//! The rules live once, in `frontend/simraid.js`, pinned against the chain.
//! This hands it the fleets: every planet asked for, and our raiders that
//! could leave now, read from the local snapshot in the shape the recorded
//! raids are replayed in (`mirror::backtest`). Reads only; signs nothing.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use crate::mcp::perception::Snapshot;
use crate::mirror::backtest::{raider_side, simraid_from_entities, simraid_struct};

/// Planets answered in one call: a page of targets and then some.
const MAX_PLANETS: usize = 60;
/// Raiders named per fleet shape, the ones with least at home first.
const NAMED: usize = 12;

fn str_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

/// What a player may draw and what they draw: `(capacity, load)` in mW, their
/// station's share included, as `PlayerCache.IsOnline` adds it up. `None` when
/// a part is unread.
pub(crate) fn power_of(s: &Snapshot, pid: &str) -> Option<(u64, u64)> {
    let sub = str_of(s.player_row(pid)?, "substationId");
    let share = if sub.is_empty() { 0 } else { s.grid_value(sub, "connectionCapacity")? };
    let g = |k: &str| s.grid_attr(pid, k);
    Some((g("capacity")?.saturating_add(share), g("load")?.saturating_add(g("structsLoad")?)))
}

/// The planet as SimRaid takes it. `None` when it, or its owner, is not in the
/// snapshot. Pure.
pub fn target_side(s: &Snapshot, planet_id: &str, height: u64, block_secs: f64) -> Option<Value> {
    let planet = s.planet_entity(planet_id)?;
    let owner = str_of(&planet["Planet"], "owner").to_string();
    let player = s.player_entity(&owner)?;
    let fleet = s.fleet_entity(str_of(&player["Player"], "fleetId"));
    let of = |pid: &str| s.player_struct_ids(pid).iter().filter_map(|id| s.struct_entity(id)).collect::<Vec<_>>();
    let structs = of(&owner);
    // A fleet already there: the head of the visitors' list.
    let there = crate::mcp::r4_reads::visitor_heads(s, planet_id).0.into_iter().next().and_then(|fid| {
        let f = s.fleet_entity(&fid)?;
        let who = str_of(&f["Fleet"], "owner").to_string();
        let hulls: Vec<Value> = of(&who).into_iter().filter(|e| str_of(&e["Struct"], "locationId") == fid).collect();
        Some((s.player_entity(&who)?, f, hulls))
    });
    let mut out = simraid_from_entities(height, &player, &planet, fleet.as_ref(), &structs, there.as_ref().map(|(p, f, h)| (p, f, h.as_slice())), block_secs);
    if let Some((cap, load)) = power_of(s, &owner) {
        out["sim"]["owner_capacity_mw"] = json!(cap);
        out["sim"]["owner_load_mw"] = json!(load);
        out["owner_overloaded"] = json!(load > cap);
    }
    Some(out)
}

/// Why this player cannot raid right now, or `None` when they can: the
/// chain's own conditions for a fleet to leave. Pure.
pub fn held_home(s: &Snapshot, pid: &str) -> Option<&'static str> {
    use crate::mcp::perception::status;
    let Some(p) = s.player_row(pid) else { return Some("unread") };
    let fid = str_of(p, "fleetId");
    let Some(f) = s.fleet_row(fid) else { return Some("no fleet") };
    if !crate::mcp::r4_reads::on_station(s, fid) {
        return Some("away");
    }
    let cmd = str_of(f, "commandStruct");
    let st = if cmd.is_empty() { 0 } else { s.struct_status(cmd) };
    if st & status::DESTROYED != 0 || st & status::ONLINE == 0 {
        return Some("no Command Ship online");
    }
    if crate::mcp::r4_reads::player_online(s, pid) == Some(false) {
        return Some("in the dark");
    }
    None
}

/// One raider as SimRaid's `opts.raider`, its fleet's own living hulls. Pure.
pub fn raider_of(s: &Snapshot, pid: &str) -> Option<Value> {
    let p = s.player_entity(pid)?;
    let fid = str_of(&p["Player"], "fleetId").to_string();
    let hulls: Vec<Value> = s
        .player_struct_ids(pid)
        .iter()
        .filter_map(|id| s.struct_entity(id))
        .filter_map(|e| simraid_struct(&e, "attacker"))
        .filter(|r| r["category"] == "fleet" && r["destroyed"] != true && r["built"] != false)
        .collect();
    if fid.is_empty() || hulls.is_empty() {
        return None;
    }
    let mut side = raider_side(pid, &fid, &p, hulls);
    if let Some((cap, load)) = power_of(s, pid) {
        side["capacity_mw"] = json!(cap);
        side["load_mw"] = json!(load);
    }
    Some(side)
}

/// Two fleets with the same key fight alike: the same hulls, standing in the
/// same ambits, as healthy, guarding the same kind of ward. Pure.
pub fn shape_key(side: &Value) -> String {
    let rows = side["structs"].as_array().cloned().unwrap_or_default();
    let kind = |r: &Value| format!("{}{}", r["type_id"], str_of(r, "ambit"));
    let of: BTreeMap<&str, String> = rows.iter().map(|r| (str_of(r, "id"), kind(r))).collect();
    let mut keys: Vec<String> = rows
        .iter()
        .map(|r| format!("{}:{}:{}:{}", kind(r), r["health"], r["online"], of.get(str_of(r, "protects")).map(String::as_str).unwrap_or("")))
        .collect();
    keys.sort();
    keys.join("|")
}

/// Our raiders gathered by fleet shape, the commonest first: one side to run
/// per shape, and who could fly it, least ore at home first (a fleet that
/// leaves opens its own planet). Pure.
pub fn shapes(s: &Snapshot, raiders: &[String]) -> (Vec<Value>, BTreeMap<&'static str, usize>) {
    let mut held: BTreeMap<&'static str, usize> = BTreeMap::new();
    let mut by: BTreeMap<String, (Value, Vec<(u64, String)>)> = BTreeMap::new();
    for pid in raiders {
        if let Some(why) = held_home(s, pid) {
            *held.entry(why).or_default() += 1;
            continue;
        }
        let Some(side) = raider_of(s, pid) else {
            *held.entry("unread").or_default() += 1;
            continue;
        };
        let ore = s.grid_attr(pid, "ore").unwrap_or(0);
        by.entry(shape_key(&side)).or_insert_with(|| (side, Vec::new())).1.push((ore, pid.clone()));
    }
    let mut out: Vec<(usize, Value)> = by
        .into_iter()
        .map(|(key, (side, mut who))| {
            who.sort();
            let n = who.len();
            let who: Vec<Value> = who.into_iter().take(NAMED).map(|(ore, id)| json!({ "id": id, "ore": ore })).collect();
            (n, json!({ "key": key, "n": n, "who": who, "side": side }))
        })
        .collect();
    out.sort_by(|a, b| b.0.cmp(&a.0).then(a.1["who"][0]["id"].as_str().cmp(&b.1["who"][0]["id"].as_str())));
    (out.into_iter().map(|x| x.1).collect(), held)
}

/// Everyone of ours who raids: replicants whose behaviour has it, and you.
fn raiders() -> Vec<String> {
    let mut out: Vec<String> = crate::mcp::virtual_players::REGISTRY
        .read()
        .map(|reg| {
            reg.players
                .iter()
                .filter(|p| crate::mcp::profile::for_player(p.profile.as_deref(), Some(p.role)).capabilities.raids)
                .filter_map(|p| p.player_id.clone())
                .filter(|p| !crate::mcp::order_players::off("raid", p))
                .collect()
        })
        .unwrap_or_default();
    if let Some(me) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()) {
        if !me.is_empty() && !out.contains(&me) {
            out.push(me);
        }
    }
    out
}

/// `mcp_raid_sides({planets, raiders?})` → `{height, block_secs, hash_rate,
/// targets: {planet: side}, shapes: [{key, n, who: [{id, ore}], side}], of, held:
/// {why: n}, unread: [planet]}`. `raiders` names ours to use instead of all.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_raid_sides(planets: Vec<String>, raiders: Option<Vec<String>>) -> Result<Value, String> {
    let mut asked = Vec::new();
    for p in planets.iter().take(MAX_PLANETS) {
        asked.push(crate::mcp::types::PlanetId::parse(p.trim()).map_err(|_| format!("'{p}' is not a planet id"))?.to_string());
    }
    let ours = match raiders {
        Some(list) => {
            for r in &list {
                if !crate::mcp::virtual_players::is_team_player(r) {
                    return Err(format!("{r} is not one of yours"));
                }
            }
            list
        }
        None => self::raiders(),
    };
    let height = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    let spb = crate::chain_clock::block_secs();
    crate::mcp::perception::with_snapshot(|s| {
        let height = height.max(s.height);
        let mut targets = serde_json::Map::new();
        let mut unread = Vec::new();
        for p in &asked {
            match target_side(s, p, height, spb) {
                Some(v) => {
                    targets.insert(p.clone(), v);
                }
                None => unread.push(p.clone()),
            }
        }
        let (shapes, held) = shapes(s, &ours);
        json!({
            "height": height, "block_secs": spb, "hash_rate": crate::hasher::tuner::measured_rate(),
            "targets": targets, "unread": unread, "shapes": shapes, "of": ours.len(), "held": held,
            "age_ms": s.age_ms(),
        })
    })
    .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())
}

/// Look for targets once, sending nobody: for the War room while the Raid
/// Order is off. Answers how many were read.
#[tauri::command(async)]
pub async fn mcp_war_look() -> Result<Value, String> {
    crate::mcp::auto_raid::look_now().await.map(|n| json!({ "read": n }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::perception::{status, StructRow, GRID_ATTRS, STRUCT_ATTRS};

    const UP: u64 = status::BUILT | status::ONLINE | status::MATERIALIZED;

    fn hull(s: &mut Snapshot, id: &str, ty: &str, owner: &str, fleet: &str, ambit: &str, hp: u64, guards: u64) {
        s.structs.insert(id.into(), StructRow { id: id.into(), type_id: ty.into(), owner: owner.into(), location_type: "fleet".into(), location_id: fleet.into(), operating_ambit: ambit.into(), slot: 0 });
        let mut a = [hp, UP, 0, 0, 0, 0, 0];
        a[STRUCT_ATTRS.iter().position(|n| *n == "protectedStructIndex").unwrap()] = guards;
        s.struct_attrs.insert(id.into(), a);
    }
    fn grid(s: &mut Snapshot, id: &str, k: &str, v: u64) {
        let i = GRID_ATTRS.iter().position(|n| *n == k).unwrap();
        s.grid.entry(id.into()).or_insert([0; crate::mcp::perception::GRID_N])[i] = v;
    }
    fn player(s: &mut Snapshot, n: u32, land: &[&str], cmd: &str) {
        let (pid, plid, fid) = (format!("1-{n}"), format!("2-{n}"), format!("9-{n}"));
        s.players.insert(pid.clone(), json!({ "id": pid, "planetId": plid, "fleetId": fid, "substationId": "4-1" }));
        s.planets.insert(plid.clone(), json!({ "id": plid, "owner": pid }));
        s.fleets.insert(fid.clone(), json!({ "id": fid, "owner": pid, "locationType": "planet", "locationId": plid, "status": "onStation", "commandStruct": cmd, "land": land }));
        for k in ["capacity", "load", "structsLoad", "ore"] {
            grid(s, &pid, k, 0);
        }
    }
    /// 1-5 at home with a Tank guarding its Command Ship; three raiders of
    /// ours: 1-7 and 1-8 alike, 1-9 a hull short.
    fn galaxy() -> Snapshot {
        let mut s = Snapshot::default();
        grid(&mut s, "4-1", "connectionCapacity", 100);
        player(&mut s, 5, &["5-51"], "5-50");
        hull(&mut s, "5-50", "1", "1-5", "9-5", "land", 6, 0);
        hull(&mut s, "5-51", "9", "1-5", "9-5", "land", 3, 50);
        for n in [7u32, 8, 9] {
            let (c, t) = (format!("5-{n}0"), format!("5-{n}1"));
            let land: Vec<&str> = if n == 9 { vec![] } else { vec![&t] };
            player(&mut s, n, &land, &c);
            hull(&mut s, &c, "1", &format!("1-{n}"), &format!("9-{n}"), "space", 6, 0);
            hull(&mut s, &t, "9", &format!("1-{n}"), &format!("9-{n}"), "land", 3, n as u64 * 10);
        }
        s
    }

    #[test]
    fn a_target_carries_its_guards_and_whether_its_owner_has_power() {
        let mut s = galaxy();
        grid(&mut s, "1-5", "ore", 640);
        grid(&mut s, "1-5", "structsLoad", 60);
        let t = target_side(&s, "2-5", 1_000, 1.5).unwrap();
        assert_eq!((t["owner"].as_str(), t["stored_ore"].as_u64()), (Some("1-5"), Some(640)));
        let tank = t["structs"].as_array().unwrap().iter().find(|r| r["id"] == "5-51").unwrap();
        assert_eq!(tank["protects"], "5-50", "without its ward a guard neither blocks nor shoots back");
        assert_eq!((t["sim"]["owner_capacity_mw"].as_u64(), t["sim"]["owner_load_mw"].as_u64()), (Some(100), Some(60)), "the station's share counts");
        assert_eq!(t["owner_overloaded"], false);
        grid(&mut s, "1-5", "structsLoad", 160);
        assert_eq!(target_side(&s, "2-5", 1_000, 1.5).unwrap()["owner_overloaded"], true);
        assert!(target_side(&s, "2-404", 1_000, 1.5).is_none());
    }

    #[test]
    fn raiders_alike_are_run_once_and_the_one_with_least_to_lose_flies() {
        let mut s = galaxy();
        grid(&mut s, "1-7", "ore", 90);
        let all = ["1-7", "1-8", "1-9"].map(String::from);
        let (sh, held) = shapes(&s, &all);
        assert!(held.is_empty(), "{held:?}");
        assert_eq!(sh.iter().map(|x| x["n"].as_u64().unwrap()).collect::<Vec<_>>(), vec![2, 1]);
        assert_eq!(sh[0]["who"], json!([{ "id": "1-8", "ore": 0 }, { "id": "1-7", "ore": 90 }]));
        assert_eq!(sh[0]["side"]["structs"].as_array().unwrap().len(), 2);
        // The key says how a fleet fights, not which it is: 1-7 gone, the shape is still the same one.
        assert_eq!(shapes(&s, &["1-8".to_string()]).0[0]["key"], sh[0]["key"]);
        assert_ne!(sh[0]["key"], sh[1]["key"]);
    }

    #[test]
    fn a_raider_that_cannot_leave_says_why() {
        let mut s = galaxy();
        s.fleets.get_mut("9-7").unwrap()["status"] = json!("away");
        s.struct_attrs.get_mut("5-80").unwrap()[1] = status::BUILT;
        grid(&mut s, "1-9", "structsLoad", 101);
        assert_eq!(held_home(&s, "1-7"), Some("away"));
        assert_eq!(held_home(&s, "1-8"), Some("no Command Ship online"));
        assert_eq!(held_home(&s, "1-9"), Some("in the dark"));
        assert_eq!(held_home(&s, "1-404"), Some("unread"));
        assert_eq!(shapes(&s, &["1-7".into(), "1-8".into(), "1-9".into()]).1.values().sum::<usize>(), 3);
    }

    #[test]
    fn a_fleet_already_there_is_in_the_picture() {
        let mut s = galaxy();
        let f = s.fleets.get_mut("9-7").unwrap();
        f["status"] = json!("away");
        f["locationId"] = json!("2-5");
        let t = target_side(&s, "2-5", 1_000, 1.5).unwrap();
        assert_eq!((t["raider_id"].as_str(), t["raiding_fleet"].as_str()), (Some("1-7"), Some("9-7")));
        assert_eq!(t["structs"].as_array().unwrap().iter().filter(|r| r["side"] == "attacker").count(), 2);
    }
}
