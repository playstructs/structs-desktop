//! Fleet registration is the source for the Command Ship. A registered ship
//! can be mid-build, and a fleet with no registration has no hull row to list.
use super::{observed_state, owners, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE};
use crate::mcp::{
    perception,
    types::{FleetId, PlayerId, StructId},
};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

const STATES: [&str; 6] = [
    "missing",
    "destroyed",
    "building",
    "offline",
    "unknown",
    "online",
];

#[derive(Serialize)]
struct Reading<'a> {
    owner: &'a str,
    fleet: String,
    ship: Option<&'a str>,
    state: &'static str,
}

fn reading<'a>(snapshot: &'a perception::Snapshot, player: &'a PlayerId) -> Reading<'a> {
    let owner = player.as_str();
    let fleet = FleetId::from_index(player.index()).to_string();
    let mut result = Reading {
        owner,
        fleet,
        ship: None,
        state: "unknown",
    };
    let Some(record) = snapshot.fleet_row(&result.fleet) else {
        return result;
    };
    if record["id"].as_str() != Some(&result.fleet) || record["owner"].as_str() != Some(owner) {
        return result;
    }
    let registered = record.get("commandStruct");
    if registered.is_none()
        || registered == Some(&Value::Null)
        || registered.and_then(Value::as_str) == Some("")
    {
        result.state = "missing";
        return result;
    }
    let Some(ship) = registered
        .and_then(Value::as_str)
        .filter(|s| StructId::parse(s).is_ok())
    else {
        return result;
    };
    let Some(hull) = snapshot.struct_row(ship) else {
        // A fleet can still name a lost ship whose object row has been pruned.
        if snapshot.struct_status(ship) & perception::status::DESTROYED != 0 {
            result.state = "destroyed";
        }
        return result;
    };
    if hull.owner == owner && hull.location_type == "fleet" && hull.location_id == result.fleet {
        result.ship = Some(ship);
        result.state = observed_state(snapshot, ship);
    }
    result
}

fn page(
    snapshot: &perception::Snapshot,
    players: &[PlayerId],
    filter: &str,
    requested: usize,
    size: usize,
) -> Result<Value, String> {
    if snapshot.height == 0 {
        return Err("No observed fleet block is available.".into());
    }
    if !STATES.contains(&filter) && !matches!(filter, "all" | "attention") {
        return Err("Unknown Command Ship condition.".into());
    }
    let mut counts: BTreeMap<_, usize> = STATES.into_iter().map(|s| (s, 0)).collect();
    let mut rows = Vec::new();
    for player in players {
        let row = reading(snapshot, player);
        *counts.entry(row.state).or_default() += 1;
        if filter == "all"
            || row.state == filter
            || (filter == "attention" && row.state != "online")
        {
            rows.push((player.index(), row));
        }
    }
    rows.sort_unstable_by_key(|(id, r)| (STATES.iter().position(|s| *s == r.state), *id));
    let total = rows.len();
    let pages = total.div_ceil(size).max(1);
    let page = requested.min(pages - 1);
    let rows: Vec<_> = rows
        .into_iter()
        .skip(page * size)
        .take(size)
        .map(|(_, r)| r)
        .collect();
    Ok(
        json!({"rows":rows,"conditions":counts,"page":page,"pages":pages,"total":total,"at_block":snapshot.height}),
    )
}

pub(super) fn read(
    scope: &HashSet<&str>,
    filter: &str,
    requested: Option<usize>,
    size: Option<usize>,
) -> Result<Value, String> {
    let players: Vec<_> = owners()
        .into_iter()
        .filter(|(id, _)| scope.contains(id.as_str()))
        .map(|(id, _)| PlayerId::parse(&id))
        .collect::<Result<_, _>>()
        .map_err(|_| "Invalid roster owner.")?;
    if players.len() != scope.len() {
        return Err("The roster changed. Reopen hull readiness.".into());
    }
    let size = size.unwrap_or(DEFAULT_PAGE_SIZE).clamp(1, MAX_PAGE_SIZE);
    perception::with_snapshot(|s| page(s, &players, filter, requested.unwrap_or(0), size))
        .ok_or("Fleet observations unavailable.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_registration_and_incomplete_readings_stay_distinct() {
        let mut snapshot = perception::Snapshot::default();
        snapshot.height = 12;
        let players: Vec<_> = (1..=6).map(PlayerId::from_index).collect();
        for (i, cmd) in [(1, ""), (2, "5-22"), (3, "5-23"), (4, "5-24"), (5, "5-25")] {
            let fleet = format!("9-{i}");
            let owner = format!("1-{i}");
            snapshot.fleets.insert(
                fleet.clone(),
                json!({"id":fleet,"owner":owner,"commandStruct":cmd}),
            );
            if i < 3 {
                continue;
            }
            snapshot.structs.insert(
                cmd.into(),
                perception::StructRow {
                    id: cmd.into(),
                    owner,
                    location_type: "fleet".into(),
                    location_id: fleet,
                    type_id: "1".into(),
                    operating_ambit: "land".into(),
                    slot: 0,
                },
            );
            let mut attrs = [0; 7];
            attrs[1] = match i {
                3 => 1,
                4 => perception::status::DESTROYED,
                _ => perception::status::BUILT | perception::status::ONLINE,
            };
            snapshot.struct_attrs.insert(cmd.into(), attrs);
        }
        let r = page(&snapshot, &players, "attention", 0, 2).unwrap();
        assert_eq!(
            r["conditions"],
            json!({"missing":1,"building":1,"destroyed":1,"unknown":2,"online":1,"offline":0})
        );
        assert_eq!(r["total"], 5);
        assert_eq!(r["pages"], 3);
        assert_eq!(r["rows"][0]["owner"], "1-1");
        assert_eq!(r["rows"][1]["ship"], "5-24");
        let mut pruned = [0; 7];
        pruned[1] = perception::status::DESTROYED;
        snapshot.struct_attrs.insert("5-22".into(), pruned);
        let lost = page(&snapshot, &players[1..2], "destroyed", 0, 2).unwrap();
        assert_eq!(lost["total"], 1);
        assert!(lost["rows"][0]["ship"].is_null());
        let one = page(&snapshot, &players[4..5], "all", 99, 2).unwrap();
        assert_eq!(one["total"], 1);
        assert_eq!(one["rows"][0]["ship"], "5-25");
    }
}
