//! Backtest: the mirror's projection against what actually happened.
//!
//! A player's planet is read as the chain held it at a past height H (every
//! read pinned with `x-cosmos-block-height`), the mirror's world is rebuilt
//! from those reads, and the planet run is projected forward from H. Then the
//! same planet is read at the present and the mines that really happened are
//! counted — the buried ore that left the ground.
//!
//! Two things are measured:
//!
//! * **The clock rule.** Every mine restarts the planet's mine clock at its
//!   inclusion height (`OreMinePlanet`). So if ore left the ground the clock
//!   must now read a height after `from` and no later than `to`; if none did
//!   (and no raid paused it) the clock must not have moved. A violation means
//!   the mirror's model of the clock is wrong.
//! * **Calibration.** Mines projected at the configured aim versus mines that
//!   happened. The rules put no ceiling on speed — a higher aim ripens sooner
//!   — so this is not a bound: the gap is hashing, queueing and inclusion
//!   time, plus any pause.

use serde::Serialize;
use serde_json::{json, Value};

use super::project::project;
use super::world::World;
use crate::mcp::perception::{Snapshot, GRID_ATTRS, PLANET_ATTRS, STRUCT_ATTRS};

/// Attribute rows (`{attributeId: "<index>-<object>", value}`) from an
/// entity's attribute map, in the store's own numbering.
fn attr_rows(names: &[&str], object: &str, map: Option<&Value>) -> Vec<Value> {
    let Some(m) = map.and_then(|m| m.as_object()) else { return Vec::new() };
    names
        .iter()
        .enumerate()
        .filter_map(|(i, n)| m.get(*n).map(|v| json!({ "attributeId": format!("{i}-{object}"), "value": v })))
        .collect()
}

/// A snapshot holding exactly the given entity reads (LCD `/structs/<kind>/<id>`
/// answers), pinned at `height`. Pure.
pub fn snapshot_from_entities(height: u64, player: &Value, planet: Option<&Value>, fleet: Option<&Value>, structs: &[Value]) -> Snapshot {
    let pid = player.get("Player").and_then(|p| p.get("id")).and_then(|i| i.as_str()).unwrap_or("");
    let mut grid = attr_rows(&GRID_ATTRS, pid, player.get("gridAttributes"));
    let mut planet_attrs = Vec::new();
    let mut planets = Vec::new();
    if let Some(p) = planet {
        let id = p.get("Planet").and_then(|x| x.get("id")).and_then(|i| i.as_str()).unwrap_or("");
        grid.extend(attr_rows(&GRID_ATTRS, id, p.get("gridAttributes")));
        planet_attrs = attr_rows(&PLANET_ATTRS, id, p.get("planetAttributes"));
        planets.push(p.get("Planet").cloned().unwrap_or(Value::Null));
    }
    let fleets: Vec<Value> = fleet.and_then(|f| f.get("Fleet").cloned()).into_iter().collect();
    let mut struct_rows = Vec::new();
    let mut struct_attrs = Vec::new();
    for e in structs {
        let Some(row) = e.get("Struct") else { continue };
        let id = row.get("id").and_then(|i| i.as_str()).unwrap_or("");
        struct_attrs.extend(attr_rows(&STRUCT_ATTRS, id, e.get("structAttributes")));
        struct_rows.push(row.clone());
    }
    let players = vec![player.get("Player").cloned().unwrap_or(Value::Null)];
    let mut s = Snapshot::from_pages(&struct_rows, &struct_attrs, &planet_attrs, &grid, &players, &planets, &fleets);
    s.height = height;
    s.min_height = height;
    s.pinned = true;
    s.page_heights = true;
    s
}

/// Struct ids in a planet's or fleet's slot arrays, plus a fleet's Command
/// Ship. Pure.
pub fn struct_ids(row: Option<&Value>) -> Vec<String> {
    let Some(r) = row else { return Vec::new() };
    let mut out: Vec<String> = ["land", "water", "air", "space"]
        .iter()
        .filter_map(|a| r.get(*a).and_then(|v| v.as_array()))
        .flatten()
        .filter_map(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect();
    if let Some(c) = r.get("commandStruct").and_then(|c| c.as_str()).filter(|c| !c.is_empty()) {
        out.push(c.to_string());
    }
    out
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Backtest {
    pub player: String,
    pub planet: String,
    pub from: u64,
    pub to: u64,
    pub buried_then: u64,
    pub buried_now: u64,
    /// Ore that left the ground between the two heights.
    pub actual_mines: u64,
    /// Mines by `to` projected at the configured aim.
    pub at_aim: u64,
    pub aim: u64,
    pub clock_then: u64,
    pub clock_now: u64,
    /// The mine clock agrees with the mines (see the module doc). `None` = a
    /// raid touched the planet in between, which shifts the clock.
    pub clock_rule_held: Option<bool>,
}

/// The planet as it stands now: buried ore, mine clock, raid clocks.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Now {
    pub buried: u64,
    pub mine_clock: u64,
    pub raid_seen: bool,
}

/// Compare a projection-from-the-past with the present. Pure.
pub fn compare(world_then: &World, player: &str, planet: &str, from: u64, to: u64, now: Now, aim: u64) -> Option<Backtest> {
    let set = project(world_then, from, player, aim)?;
    let p = world_then.planets.get(planet)?;
    let buried_then = p.buried_ore.unwrap_or(0);
    let actual = buried_then.saturating_sub(now.buried);
    let raided = now.raid_seen || p.raid_start != 0 || p.raider_arrived != 0;
    let clock_rule_held = (!raided).then(|| {
        if actual > 0 {
            now.mine_clock > from && now.mine_clock <= to
        } else {
            now.mine_clock == p.mine_start
        }
    });
    Some(Backtest {
        player: player.to_string(),
        planet: planet.to_string(),
        from,
        to,
        buried_then,
        buried_now: now.buried,
        actual_mines: actual,
        at_aim: set.mine_heights.iter().filter(|h| **h <= to).count() as u64,
        aim,
        clock_then: p.mine_start,
        clock_now: now.mine_clock,
        clock_rule_held,
    })
}

async fn entity_at(client: &crate::mcp::cosmos_client::CosmosClient, kind: &str, id: &str, height: u64) -> Result<Value, String> {
    client.lcd_get_bulk_at(&format!("/structs/{kind}/{id}"), Some(height)).await.map(|(v, _, _)| v)
}

/// Backtest `player` from `blocks_back` blocks ago to now. Read-only.
pub async fn run(
    client: &crate::mcp::cosmos_client::CosmosClient,
    player: &str,
    blocks_back: u64,
    aim: u64,
    types: std::collections::HashMap<String, super::world::TypeRules>,
) -> Result<Backtest, String> {
    let latest = crate::mcp::perception::latest_block_height(&client.lcd_get("/cosmos/base/tendermint/v1beta1/blocks/latest").await?)
        .ok_or("no latest height")?;
    let to = latest.saturating_sub(1);
    let from = to.saturating_sub(blocks_back);
    let p = entity_at(client, "player", player, from).await?;
    let planet_id = p.get("Player").and_then(|x| x.get("planetId")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    if planet_id.is_empty() {
        return Err(format!("{player} had no planet at {from}"));
    }
    let fleet_id = p.get("Player").and_then(|x| x.get("fleetId")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let planet = entity_at(client, "planet", &planet_id, from).await?;
    let fleet = if fleet_id.is_empty() { None } else { entity_at(client, "fleet", &fleet_id, from).await.ok() };
    let mut ids = struct_ids(planet.get("Planet"));
    ids.extend(struct_ids(fleet.as_ref().and_then(|f| f.get("Fleet"))));
    let mut structs = Vec::new();
    for id in ids {
        if let Ok(e) = entity_at(client, "struct", &id, from).await {
            structs.push(e);
        }
    }
    let snap = snapshot_from_entities(from, &p, Some(&planet), fleet.as_ref(), &structs);
    let world = World::from_snapshot(&snap, types, "pinned history", Some(&[player.to_string()]));
    let now = entity_at(client, "planet", &planet_id, to).await?;
    let n = |v: Option<&Value>| crate::mcp::types::numeric_u64(v).unwrap_or(0);
    let pa = now.get("planetAttributes");
    let state = Now {
        buried: n(now.get("gridAttributes").and_then(|g| g.get("ore"))),
        mine_clock: n(pa.and_then(|a| a.get("blockStartOreMine"))),
        raid_seen: n(pa.and_then(|a| a.get("blockStartRaid"))) != 0 || n(pa.and_then(|a| a.get("blockRaiderArrived"))) != 0,
    };
    compare(&world, player, &planet_id, from, to, state, aim).ok_or_else(|| format!("{player}'s planet {planet_id} could not be projected (no rigs at {from}?)"))
}

// ── r24 D4: a recorded fight's planet, at its height, for SimRaid ────────────

fn n_of(v: Option<&Value>) -> Option<u64> {
    crate::mcp::types::numeric_u64(v)
}

fn s_of(v: Option<&Value>) -> Option<String> {
    v.and_then(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

fn yes(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        Value::String(s) => Some(s.eq_ignore_ascii_case("true")),
        _ => None,
    }
}

/// One struct entity (`{Struct, structAttributes}`) as a SimRaid row. `side`
/// is whose it is at this planet. A fact the read lacks is left out (SimRaid
/// lists what it assumed), never filled in. Pure.
pub fn simraid_struct(e: &Value, side: &str) -> Option<Value> {
    let r = e.get("Struct")?;
    let a = e.get("structAttributes");
    let mut m = serde_json::Map::new();
    m.insert("id".into(), json!(s_of(r.get("id"))?));
    m.insert("type_id".into(), json!(n_of(r.get("type"))?));
    m.insert("owner".into(), json!(s_of(r.get("owner"))));
    m.insert("side".into(), json!(side));
    let category = if s_of(r.get("locationType")).as_deref() == Some("planet") { "planet" } else { "fleet" };
    m.insert("category".into(), json!(category));
    m.insert("ambit".into(), json!(s_of(r.get("operatingAmbit")).unwrap_or_default().to_lowercase()));
    m.insert("slot".into(), json!(n_of(r.get("slot")).unwrap_or(0)));
    if let Some(h) = n_of(a.and_then(|a| a.get("health"))) {
        m.insert("health".into(), json!(h));
    }
    let status = n_of(a.and_then(|a| a.get("status")));
    let bit = |b: u64, named: &str| yes(a.and_then(|a| a.get(named))).or(status.map(|s| s & b != 0));
    use crate::mcp::perception::status;
    for (k, b, named) in [("online", status::ONLINE, "isOnline"), ("built", status::BUILT, "isBuilt"), ("destroyed", status::DESTROYED, "isDestroyed"), ("hidden", status::HIDDEN, "isHidden")] {
        if let Some(v) = bit(b, named) {
            m.insert(k.into(), json!(v));
        }
    }
    // Whom it guards. The chain keeps the bare index, 0 for nobody.
    if let Some(i) = n_of(a.and_then(|a| a.get("protectedStructIndex"))).filter(|i| *i > 0) {
        m.insert("protects".into(), json!(format!("5-{i}")));
    }
    Some(Value::Object(m))
}

/// The SimRaid snapshot of a planet from pinned entity reads (`player`,
/// `planet`, the owner's `fleet` and `structs`, and the raider's when one
/// stood there). Pure.
#[allow(clippy::too_many_arguments)]
pub fn simraid_from_entities(
    height: u64,
    player: &Value,
    planet: &Value,
    fleet: Option<&Value>,
    structs: &[Value],
    raider: Option<(&Value, &Value, &[Value])>,
    block_secs: f64,
) -> Value {
    let p = planet.get("Planet");
    let pa = planet.get("planetAttributes");
    let owner = s_of(p.and_then(|x| x.get("owner"))).unwrap_or_default();
    let home = s_of(p.and_then(|x| x.get("id"))).unwrap_or_default();
    let mut rows: Vec<Value> = structs.iter().filter_map(|e| simraid_struct(e, "defender")).collect();
    let f = fleet.and_then(|f| f.get("Fleet"));
    let away = f.map(|f| s_of(f.get("locationId")).as_deref() != Some(home.as_str()) || s_of(f.get("status")).as_deref() != Some("onStation"));
    let mut sim = serde_json::Map::new();
    if let Some(a) = away {
        sim.insert("defender_fleet_away".into(), json!(a));
    }
    if let Some(id) = f.and_then(|f| s_of(f.get("id"))) {
        sim.insert("defender_fleet".into(), json!(id));
    }
    if let Some(at) = f.and_then(|f| s_of(f.get("locationId"))).filter(|at| *at != home) {
        sim.insert("defender_fleet_at".into(), json!(at));
    }
    for (k, name) in [("mine_clock_start", "blockStartOreMine"), ("refine_clock_start", "blockStartOreRefine"), ("raider_arrived", "blockRaiderArrived")] {
        if let Some(v) = n_of(pa.and_then(|a| a.get(name))).filter(|v| *v > 0) {
            sim.insert(k.into(), json!(v));
        }
    }
    sim.insert("block_secs".into(), json!(block_secs));
    let g = player.get("gridAttributes");
    let mut out = json!({
        "planet_id": home, "owner": owner, "height": height,
        "planetary_shield": n_of(pa.and_then(|a| a.get("planetaryShield"))),
        "block_start_raid": n_of(pa.and_then(|a| a.get("blockStartRaid"))).unwrap_or(0),
        "stored_ore": n_of(g.and_then(|g| g.get("ore"))),
        "owner_last_action": n_of(g.and_then(|g| g.get("lastAction"))),
        "raiding_fleet": Value::Null, "raider_id": Value::Null,
    });
    if let Some((rp, rf, rs)) = raider {
        let rid = s_of(rp.get("Player").and_then(|x| x.get("id")));
        out["raider_id"] = json!(rid);
        out["raiding_fleet"] = json!(s_of(rf.get("Fleet").and_then(|x| x.get("id"))));
        out["raider_last_action"] = json!(n_of(rp.get("gridAttributes").and_then(|g| g.get("lastAction"))));
        rows.extend(rs.iter().filter_map(|e| simraid_struct(e, "attacker")));
    }
    out["structs"] = Value::Array(rows);
    out["sim"] = Value::Object(sim);
    out
}

/// Read `planet` as the chain held it at `height` (every read pinned) and
/// shape it for SimRaid. The raider is the first fleet in the planet's queue
/// that is not the owner's. Read-only.
pub async fn simraid_at(client: &crate::mcp::cosmos_client::CosmosClient, planet: &str, height: u64) -> Result<Value, String> {
    let pl = entity_at(client, "planet", planet, height).await?;
    let owner = pl.get("Planet").and_then(|x| x.get("owner")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    if owner.is_empty() {
        return Err(format!("{planet} had no owner at {height}"));
    }
    let p = entity_at(client, "player", &owner, height).await?;
    let fleet_id = p.get("Player").and_then(|x| x.get("fleetId")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let fleet = if fleet_id.is_empty() { None } else { entity_at(client, "fleet", &fleet_id, height).await.ok() };
    let mut ids = struct_ids(pl.get("Planet"));
    ids.extend(struct_ids(fleet.as_ref().and_then(|f| f.get("Fleet"))));
    let mut structs = Vec::new();
    for id in ids {
        if let Ok(e) = entity_at(client, "struct", &id, height).await {
            structs.push(e);
        }
    }
    let first = pl.get("Planet").and_then(|x| x.get("locationListStart")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let mut raider = None;
    if !first.is_empty() && first != fleet_id {
        if let Ok(rf) = entity_at(client, "fleet", &first, height).await {
            let rid = rf.get("Fleet").and_then(|x| x.get("owner")).and_then(|x| x.as_str()).unwrap_or("").to_string();
            if let Ok(rp) = entity_at(client, "player", &rid, height).await {
                let mut rs = Vec::new();
                for id in struct_ids(rf.get("Fleet")) {
                    if let Ok(e) = entity_at(client, "struct", &id, height).await {
                        rs.push(e);
                    }
                }
                raider = Some((rp, rf, rs));
            }
        }
    }
    let block_secs = crate::chain_clock::block_secs_at(height);
    Ok(simraid_from_entities(height, &p, &pl, fleet.as_ref(), &structs, raider.as_ref().map(|(a, b, c)| (a, b, c.as_slice())), block_secs))
}

/// A raider as SimRaid's `opts.raider` takes it (a raid not yet sent), read as
/// the chain held it at `height`: its fleet's own hulls, not destroyed. Read
/// only (r24 D5, a re-picked send).
pub async fn raider_at(client: &crate::mcp::cosmos_client::CosmosClient, player: &str, height: u64) -> Result<Value, String> {
    let p = entity_at(client, "player", player, height).await?;
    let fleet_id = p.get("Player").and_then(|x| x.get("fleetId")).and_then(|x| x.as_str()).unwrap_or("").to_string();
    if fleet_id.is_empty() {
        return Err(format!("{player} had no fleet at {height}"));
    }
    let f = entity_at(client, "fleet", &fleet_id, height).await?;
    let mut hulls = Vec::new();
    for id in struct_ids(f.get("Fleet")) {
        if let Ok(e) = entity_at(client, "struct", &id, height).await {
            if let Some(row) = simraid_struct(&e, "attacker").filter(|r| r.get("destroyed").and_then(|v| v.as_bool()) != Some(true) && r.get("category").and_then(|v| v.as_str()) == Some("fleet")) {
                hulls.push(row);
            }
        }
    }
    Ok(raider_side(player, &fleet_id, &p, hulls))
}

/// The raider shape from a player read and its hulls. Pure.
pub fn raider_side(player: &str, fleet_id: &str, p: &Value, hulls: Vec<Value>) -> Value {
    let g = p.get("gridAttributes");
    let mut r = json!({ "id": player, "fleet_id": fleet_id, "structs": hulls });
    if let Some(la) = n_of(g.and_then(|g| g.get("lastAction"))) {
        r["last_action"] = json!(la);
    }
    for (k, name) in [("capacity_mw", "capacity"), ("load_mw", "load")] {
        if let Some(v) = n_of(g.and_then(|g| g.get(name))) {
            r[k] = json!(v);
        }
    }
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_raider_side_carries_its_hulls_and_its_clock() {
        let p = json!({"Player": {"id": "1-9", "fleetId": "9-9"}, "gridAttributes": {"lastAction": "120", "capacity": "8000", "load": "500"}});
        let r = raider_side("1-9", "9-9", &p, vec![json!({"id": "5-1", "type_id": 3, "side": "attacker"})]);
        assert_eq!((r["id"].as_str(), r["fleet_id"].as_str(), r["last_action"].as_u64(), r["capacity_mw"].as_u64()), (Some("1-9"), Some("9-9"), Some(120), Some(8000)));
        assert_eq!(r["structs"].as_array().map(|a| a.len()), Some(1));
    }

    fn entities() -> (Value, Value, Vec<Value>) {
        let player = json!({"Player": {"id": "1-1", "planetId": "2-1", "fleetId": "", "substationId": ""},
            "gridAttributes": {"ore": "0", "load": "0", "structsLoad": "0", "capacity": "10", "lastAction": "0"}});
        let planet = json!({"Planet": {"id": "2-1", "owner": "1-1", "status": "active", "locationListStart": "", "land": ["5-1", "", "", ""], "landSlots": 4},
            "gridAttributes": {"ore": "3"},
            "planetAttributes": {"blockStartOreMine": "1000", "oreMiningActiveQuantity": "1", "planetaryShield": "0"}});
        let rig = json!({"Struct": {"id": "5-1", "type": "14", "owner": "1-1", "locationType": "planet", "locationId": "2-1", "operatingAmbit": "land", "slot": "0"},
            "structAttributes": {"health": "3", "status": "7"}});
        (player, planet, vec![rig])
    }

    fn world_then() -> World {
        let (p, pl, st) = entities();
        let snap = snapshot_from_entities(1_000, &p, Some(&pl), None, &st);
        let mut types = std::collections::HashMap::new();
        types.insert("14".to_string(), crate::mirror::world::TypeRules { ore_mining_difficulty: 100, ..Default::default() });
        World::from_snapshot(&snap, types, "test", Some(&["1-1".to_string()]))
    }

    #[test]
    fn entity_reads_rebuild_the_world_the_mirror_projects_from() {
        let w = world_then();
        let p = &w.planets["2-1"];
        assert_eq!((p.buried_ore, p.mine_start, p.mining_active), (Some(3), 1_000, 1));
        assert!(w.structs["5-1"].has(crate::mcp::perception::status::ONLINE));
        assert_eq!(w.provenance.as_ref().map(|p| p.pinned), Some(true));
    }

    #[test]
    fn a_mine_moves_the_clock_into_the_window() {
        let b = compare(&world_then(), "1-1", "2-1", 1_000, 1_250, Now { buried: 2, mine_clock: 1_120, raid_seen: false }, 1).unwrap();
        assert_eq!((b.actual_mines, b.at_aim), (1, 2), "aim 1 at range 100: one every 100 blocks");
        assert_eq!(b.clock_rule_held, Some(true));
    }

    #[test]
    fn ore_gone_with_the_clock_unmoved_breaks_the_rule() {
        let b = compare(&world_then(), "1-1", "2-1", 1_000, 1_250, Now { buried: 2, mine_clock: 1_000, raid_seen: false }, 1).unwrap();
        assert_eq!(b.clock_rule_held, Some(false));
    }

    #[test]
    fn no_mine_means_no_clock_movement() {
        let ok = compare(&world_then(), "1-1", "2-1", 1_000, 1_250, Now { buried: 3, mine_clock: 1_000, raid_seen: false }, 1).unwrap();
        assert_eq!(ok.clock_rule_held, Some(true));
        let moved = compare(&world_then(), "1-1", "2-1", 1_000, 1_250, Now { buried: 3, mine_clock: 1_200, raid_seen: false }, 1).unwrap();
        assert_eq!(moved.clock_rule_held, Some(false));
        let raided = compare(&world_then(), "1-1", "2-1", 1_000, 1_250, Now { buried: 3, mine_clock: 1_200, raid_seen: true }, 1).unwrap();
        assert_eq!(raided.clock_rule_held, None, "a raid shifts the clock: not judged");
    }

    /// r24 D4: Vesk's planet at 2,399,190 as SimRaid reads it: his fleet
    /// away, the mine clock from 2,391,998, Kestrin's Battleship at the planet.
    #[test]
    fn a_pinned_planet_becomes_a_simraid_snapshot() {
        let player = json!({"Player": {"id": "1-195", "planetId": "2-4410", "fleetId": "9-195"}, "gridAttributes": {"ore": "410", "lastAction": "2399100"}});
        let planet = json!({"Planet": {"id": "2-4410", "owner": "1-195", "land": ["5-9033"], "locationListStart": "9-2207"},
            "planetAttributes": {"planetaryShield": "38", "blockStartRaid": "2399190", "blockStartOreMine": "2391998"}});
        let fleet = json!({"Fleet": {"id": "9-195", "owner": "1-195", "locationId": "2-6031", "status": "away", "space": ["5-9021"], "commandStruct": "5-9021"}});
        let ex = json!({"Struct": {"id": "5-9033", "type": "14", "owner": "1-195", "locationType": "planet", "locationId": "2-4410", "operatingAmbit": "land", "slot": "0"}, "structAttributes": {"health": "6", "status": "7"}});
        let cmd = json!({"Struct": {"id": "5-9021", "type": "1", "owner": "1-195", "locationType": "fleet", "locationId": "9-195", "operatingAmbit": "space"}, "structAttributes": {"health": "6", "isOnline": true, "isBuilt": true}});
        let rp = json!({"Player": {"id": "1-2207"}, "gridAttributes": {"lastAction": "2399180"}});
        let rf = json!({"Fleet": {"id": "9-2207", "owner": "1-2207", "space": ["5-3187"], "commandStruct": "5-3185"}});
        let bs = json!({"Struct": {"id": "5-3187", "type": "2", "owner": "1-2207", "locationType": "fleet", "operatingAmbit": "SPACE"}, "structAttributes": {"health": "3", "status": "7"}});
        let s = simraid_from_entities(2_399_190, &player, &planet, Some(&fleet), &[ex, cmd], Some((&rp, &rf, &[bs])), 5.9);
        assert_eq!(s["owner"], "1-195");
        assert_eq!(s["planetary_shield"], 38);
        assert_eq!(s["stored_ore"], 410);
        assert_eq!(s["sim"]["defender_fleet_away"], true);
        assert_eq!(s["sim"]["mine_clock_start"], 2_391_998);
        assert_eq!(s["raider_id"], "1-2207");
        assert_eq!(s["raiding_fleet"], "9-2207");
        let structs = s["structs"].as_array().unwrap();
        assert_eq!(structs.len(), 3);
        let ex = structs.iter().find(|x| x["id"] == "5-9033").unwrap();
        assert_eq!((ex["category"].as_str(), ex["ambit"].as_str(), ex["online"].as_bool(), ex["health"].as_u64()), (Some("planet"), Some("land"), Some(true), Some(6)));
        let bs = structs.iter().find(|x| x["id"] == "5-3187").unwrap();
        assert_eq!((bs["side"].as_str(), bs["ambit"].as_str()), (Some("attacker"), Some("space")));
        assert!(structs.iter().find(|x| x["id"] == "5-9021").unwrap().get("hidden").is_none(), "an unread fact is left out");
    }

    #[test]
    fn slot_arrays_and_the_command_ship_name_the_structs_to_read() {
        assert_eq!(struct_ids(Some(&json!({"land": ["5-1", ""], "space": ["5-2"], "commandStruct": "5-9"}))), vec!["5-1", "5-2", "5-9"]);
        assert!(struct_ids(None).is_empty());
    }

    /// Against the live testnet, read-only:
    /// `MIRROR_TYPES=types.json MIRROR_PLAYERS=1-1401,... cargo test mirror::backtest::tests::live -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live() {
        let page: Value = serde_json::from_slice(&std::fs::read(std::env::var("MIRROR_TYPES").unwrap()).unwrap()).unwrap();
        let types = crate::mirror::world::types_from_lcd(&page);
        let players: Vec<String> = std::env::var("MIRROR_PLAYERS").unwrap().split(',').map(String::from).collect();
        let back: u64 = std::env::var("MIRROR_BACK").ok().and_then(|v| v.parse().ok()).unwrap_or(20_000);
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            for p in players {
                match run(&client, &p, back, 8, types.clone()).await {
                    Ok(b) => println!("{p}: {} buried → {} now: {} mined (aim 8 projected {}); clock {} → {}: {:?}", b.buried_then, b.buried_now, b.actual_mines, b.at_aim, b.clock_then, b.clock_now, b.clock_rule_held),
                    Err(e) => println!("{p}: {e}"),
                }
            }
        });
    }
}
