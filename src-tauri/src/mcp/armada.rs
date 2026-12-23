//! Armada: the armada-wide struct table and the Set behaviour preview.
//!
//! The roster, behaviours, callsigns and per-struct acts already have their
//! commands (`virtual_players`, `profile`, `callsign`, `mcp_struct_act`).
//! Two reads were missing:
//!
//! * `mcp_armada_structs` — every struct of the primary and its replicants
//!   (~1,248 at the DESIGN fixture) as paged, sorted, filtered rows from the
//!   perception snapshot (no LCD read), HP share first.
//! * `mcp_behaviour_preview` — the Effect rows of a Set behaviour Ticket
//!   (DESIGN §8c Behaviours), computed from what the app knows: the roster's
//!   capabilities, the last day of signed attempts, Replicate's quota pick.
//!   What it cannot price (ore, losses, Net, Power, a behaviour's hours) is
//!   named in `gaps`, never guessed.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::mcp::perception::status;

#[path = "armada_command_ships.rs"]
mod command_ships;

// ── The struct table ─────────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct StructRowView {
    pub id: String,
    /// The type's name (`Starfighter`).
    #[serde(rename = "type")]
    pub type_name: String,
    pub type_id: String,
    /// The chain's slot (ordinal = slot + 1, StructsRef).
    pub slot: u64,
    /// Owner player id.
    pub owner: String,
    pub owner_name: String,
    pub planet: String,
    /// `planet` or `fleet`.
    pub location: String,
    pub ambit: String,
    pub hp: u64,
    pub hp_observed: bool,
    pub hp_max: u64,
    /// `online` · `offline` · `building` · `destroyed`.
    pub state: &'static str,
    /// The owner's battery (blocks since its last charged act).
    pub charge: u64,
    /// Charge cost of the primary weapon's shot, when recorded for an armed type.
    pub per_shot: Option<u64>,
}

impl StructRowView {
    fn hp_share(&self) -> f64 {
        if self.hp_max == 0 {
            1.0
        } else {
            self.hp as f64 / self.hp_max as f64
        }
    }
}

/// The state word from the chain's status bits. Pure.
pub fn state_of(st: u64) -> &'static str {
    if st & status::DESTROYED != 0 {
        "destroyed"
    } else if st & status::BUILT == 0 {
        "building"
    } else if st & status::ONLINE != 0 {
        "online"
    } else {
        "offline"
    }
}

fn observed_state(snapshot: &crate::mcp::perception::Snapshot, ship: &str) -> &'static str {
    let status = snapshot.struct_status(ship);
    if status == 0 { "unknown" } else { state_of(status) }
}

fn lc(s: &str) -> String {
    s.to_lowercase()
}

/// Keep the rows `filter` asks for: a string matches any column (case
/// insensitive substring); an object `{owner?, type?, ambit?, state?,
/// planet?, location?, q?}` matches each named column exactly (case
/// insensitive) and `q` anywhere. Pure.
pub fn filter_rows(rows: Vec<StructRowView>, filter: Option<&Value>) -> Vec<StructRowView> {
    let any = |r: &StructRowView, q: &str| {
        let q = lc(q);
        [&r.id, &r.type_name, &r.owner, &r.owner_name, &r.planet, &r.ambit, &r.location]
            .iter()
            .any(|f| lc(f).contains(&q))
            || r.state.contains(q.as_str())
    };
    match filter {
        None | Some(Value::Null) => rows,
        Some(Value::String(q)) if q.trim().is_empty() => rows,
        Some(Value::String(q)) => rows.into_iter().filter(|r| any(r, q.trim())).collect(),
        Some(Value::Object(m)) => rows
            .into_iter()
            .filter(|r| {
                m.iter().all(|(k, v)| {
                    let Some(want) = v.as_str().filter(|s| !s.is_empty()) else { return true };
                    let want = lc(want);
                    match k.as_str() {
                        "owner" => lc(&r.owner) == want || lc(&r.owner_name) == want,
                        "type" => lc(&r.type_name) == want || r.type_id == want,
                        "ambit" => lc(&r.ambit) == want,
                        "state" => r.state == want,
                        "planet" => lc(&r.planet) == want,
                        "location" => r.location == want,
                        "q" => any(r, &want),
                        _ => true,
                    }
                })
            })
            .collect(),
        Some(_) => rows,
    }
}

/// Sort by `key` (`-key` descends): `hp_share` (default: most damaged
/// first), `hp`, `id`, `type`, `owner`, `planet`, `ambit`, `state`,
/// `charge`, `slot`. Ties fall back to the id. Pure.
pub fn sort_rows(rows: &mut [StructRowView], key: &str) -> Result<String, String> {
    let (desc, k) = match key.strip_prefix('-') {
        Some(k) => (true, k),
        None => (false, key),
    };
    let k = if k.is_empty() { "hp_share" } else { k };
    use std::cmp::Ordering;
    let cmp: Box<dyn Fn(&StructRowView, &StructRowView) -> Ordering> = match k {
        "hp_share" => Box::new(|a, b| a.hp_share().total_cmp(&b.hp_share())),
        "hp" => Box::new(|a, b| a.hp.cmp(&b.hp)),
        "id" => Box::new(|_, _| Ordering::Equal),
        "type" => Box::new(|a, b| a.type_name.cmp(&b.type_name)),
        "owner" => Box::new(|a, b| a.owner_name.cmp(&b.owner_name).then(a.owner.cmp(&b.owner))),
        "planet" => Box::new(|a, b| a.planet.cmp(&b.planet)),
        "ambit" => Box::new(|a, b| a.ambit.cmp(&b.ambit)),
        "state" => Box::new(|a, b| a.state.cmp(b.state)),
        "charge" => Box::new(|a, b| a.charge.cmp(&b.charge)),
        "per_shot" => Box::new(|a, b| a.per_shot.cmp(&b.per_shot)),
        "slot" => Box::new(|a, b| a.slot.cmp(&b.slot)),
        other => return Err(format!("sort: no column '{other}'")),
    };
    // Ids compare by their numbers (`5-9` before `5-10`).
    let id_key = |s: &str| s.split('-').map(|p| p.parse::<u64>().unwrap_or(u64::MAX)).collect::<Vec<_>>();
    rows.sort_by(|a, b| {
        let o = cmp(a, b).then_with(|| id_key(&a.id).cmp(&id_key(&b.id)));
        if desc {
            o.reverse()
        } else {
            o
        }
    });
    Ok(format!("{}{k}", if desc { "-" } else { "" }))
}

pub const DEFAULT_PAGE_SIZE: usize = 100;
pub const MAX_PAGE_SIZE: usize = 500;

/// One page (0-based) of the sorted, filtered rows. Pure.
pub fn page_of(rows: Vec<StructRowView>, sort: Option<&str>, filter: Option<&Value>, page: Option<usize>, page_size: Option<usize>) -> Result<Value, String> {
    let mut rows = filter_rows(rows, filter);
    let sort = sort_rows(&mut rows, sort.unwrap_or("hp_share"))?;
    let size = page_size.unwrap_or(DEFAULT_PAGE_SIZE).clamp(1, MAX_PAGE_SIZE);
    let total = rows.len();
    let pages = total.div_ceil(size).max(1);
    let page = page.unwrap_or(0).min(pages - 1);
    let slice: Vec<StructRowView> = rows.into_iter().skip(page * size).take(size).collect();
    Ok(json!({ "rows": slice, "total": total, "page": page, "page_size": size, "pages": pages, "sort": sort }))
}

/// Read the condition counts and selected page from one scoped observation.
fn hull_page(rows: Vec<StructRowView>, owners: &HashSet<&str>, condition: &str, columns: Option<&Value>, sort: Option<&str>, page: Option<usize>, size: Option<usize>) -> Result<Value, String> {
    let mut counts = BTreeMap::from([("damaged", 0usize), ("full", 0), ("destroyed", 0), ("building", 0), ("unknown", 0)]);
    if condition != "all" && counts.get(condition).is_none() {
        return Err("Unknown hull condition.".into());
    }
    let mut matched = Vec::new();
    for row in filter_rows(rows, columns).into_iter().filter(|r| owners.contains(r.owner.as_str())) {
        let bucket = match row.state {
            "destroyed" => "destroyed",
            "building" => "building",
            _ if !row.hp_observed || row.hp_max == 0 || row.hp > row.hp_max => "unknown",
            _ if row.hp < row.hp_max => "damaged",
            _ => "full",
        };
        *counts.entry(bucket).or_default() += 1;
        if condition == "all" || condition == bucket {
            matched.push(row);
        }
    }
    let mut result = page_of(matched, sort, None, page, size)?;
    result["columns"] = json!(columns);
    result["conditions"] = json!(counts);
    Ok(result)
}

/// The roster's struct columns: `{kinds, owners}`, one row per owner that has
/// structs, `{owner, structs, damaged, destroyed, building, hp, hp_max,
/// types}`. `hp` and `hp_max` sum the standing structs whose health was read,
/// so an owner with none read has `hp_max` 0 (absent, not zero health).
/// `types` is `[[index into kinds, how many], …]` of what is not destroyed: a
/// name said once instead of once an owner keeps thousands of rows small. Pure.
pub fn owner_totals(rows: &[StructRowView]) -> Value {
    #[derive(Default)]
    struct Sum {
        structs: u64,
        damaged: u64,
        destroyed: u64,
        building: u64,
        hp: u64,
        hp_max: u64,
        types: BTreeMap<usize, u64>,
    }
    let kinds: Vec<&str> = rows.iter().map(|r| r.type_name.as_str()).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    let mut by: BTreeMap<&str, Sum> = BTreeMap::new();
    for r in rows {
        let t = by.entry(r.owner.as_str()).or_default();
        t.structs += 1;
        if r.state == "destroyed" {
            t.destroyed += 1;
            continue;
        }
        if let Ok(kind) = kinds.binary_search(&r.type_name.as_str()) {
            *t.types.entry(kind).or_default() += 1;
        }
        if r.state == "building" {
            t.building += 1;
        } else if r.hp_observed && r.hp_max > 0 && r.hp <= r.hp_max {
            if r.hp < r.hp_max {
                t.damaged += 1;
            }
            t.hp += r.hp;
            t.hp_max += r.hp_max;
        }
    }
    let owners: Vec<Value> = by
        .into_iter()
        .map(|(owner, t)| {
            json!({ "owner": owner, "structs": t.structs, "damaged": t.damaged, "destroyed": t.destroyed, "building": t.building,
                "hp": t.hp, "hp_max": t.hp_max, "types": t.types.into_iter().collect::<Vec<_>>() })
        })
        .collect();
    json!({ "kinds": kinds, "owners": owners })
}

/// The charge one shot of the type's primary weapon costs (DESIGN §2: "a
/// struct's cost is per shot", `3 per shot`); `None` when the type has no
/// weapon. Pure.
pub fn per_shot_of(t: &crate::game_state::StructTypeInfo) -> Option<u64> {
    t.primary_weapon_damage.filter(|d| *d > 0)?;
    t.primary_weapon_charge.filter(|c| *c > 0)
}

/// The armada's owners: the primary, then every replicant with an id.
fn owners() -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    if let Ok(g) = crate::game_state::GAME_STATE.read() {
        if let Some(pid) = g.player_id.clone().filter(|p| !p.is_empty()) {
            seen.insert(pid.clone());
            out.push((pid.clone(), g.player_name.clone().filter(|n| !n.trim().is_empty()).unwrap_or(pid)));
        }
    }
    if let Ok(reg) = crate::mcp::virtual_players::REGISTRY.read() {
        for v in &reg.players {
            if let Some(pid) = v.player_id.clone() {
                if seen.insert(pid.clone()) {
                    out.push((pid, v.name.clone()));
                }
            }
        }
    }
    out
}

/// Every armada struct, from the snapshot.
fn armada_rows(scope: Option<&HashSet<&str>>) -> (Vec<StructRowView>, u64) {
    let mut owners = owners();
    if let Some(scope) = scope { owners.retain(|(id, _)| scope.contains(id.as_str())); }
    let (types, clock) = crate::game_state::GAME_STATE
        .read()
        .map(|g| {
            (
                g.struct_types.iter().map(|(k, t)| (k.clone(), (t.name.clone(), t.max_health.unwrap_or(0.0) as u64, per_shot_of(t)))).collect::<HashMap<_, _>>(),
                g.current_block_height,
            )
        })
        .unwrap_or_default();
    crate::mcp::perception::with_snapshot(|s| {
        let tip = clock.max(s.height);
        let mut rows = Vec::new();
        for (pid, name) in &owners {
            let last = s.grid_attr(pid, "lastAction").unwrap_or(0);
            let charge = if last == 0 || tip == 0 { 0 } else { crate::mirror::rules::charge(tip, last) };
            let home = s.player_row(pid).and_then(|p| p.get("planetId")).and_then(|v| v.as_str()).unwrap_or("").to_string();
            for sid in s.player_struct_ids(pid) {
                let Some(row) = s.struct_row(&sid) else { continue };
                let (tname, hp_max, per_shot) = types.get(&row.type_id).cloned().unwrap_or_else(|| (format!("type {}", row.type_id), 0, None));
                let planet = if row.location_type == "planet" {
                    row.location_id.clone()
                } else {
                    s.fleet_row(&row.location_id)
                        .filter(|f| f.get("locationType").and_then(|v| v.as_str()) == Some("planet"))
                        .and_then(|f| f.get("locationId").and_then(|v| v.as_str()).map(String::from))
                        .unwrap_or_else(|| home.clone())
                };
                let health = if s.struct_attrs.contains_key(&sid) { s.struct_attr(&sid, "health") } else { None };
                rows.push(StructRowView {
                    id: row.id.clone(),
                    type_name: tname,
                    type_id: row.type_id.clone(),
                    slot: row.slot,
                    owner: pid.clone(),
                    owner_name: name.clone(),
                    planet,
                    location: if row.location_type == "fleet" { "fleet".into() } else { "planet".into() },
                    ambit: row.operating_ambit.to_lowercase(),
                    hp: health.unwrap_or(0),
                    hp_observed: health.is_some(),
                    hp_max,
                    state: observed_state(s, &sid),
                    charge,
                    per_shot,
                });
            }
        }
        (rows, s.height)
    })
    .unwrap_or_default()
}

/// `{sort?, filter?, page?, page_size?}` → `{rows, total, page, page_size,
/// pages, sort, at_block}`. Pages are 0-based; `page_size` defaults to 100
/// (max 500).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_armada_structs(sort: Option<String>, filter: Option<Value>, page: Option<usize>, page_size: Option<usize>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        if !crate::mcp::perception::is_ready() {
            return Err("the galaxy snapshot is not loaded yet".to_string());
        }
        let group = filter.as_ref().and_then(|f| f.get("hull_group"));
        let scope = group.map(|g| {
            g["owners"].as_array().ok_or("Choose a roster group.")?.iter()
                .map(|id| id.as_str().ok_or("Invalid roster owner.")).collect::<Result<HashSet<_>, _>>()
        }).transpose()?;
        if let (Some(group), Some(scope)) = (group, scope.as_ref()) {
            if group["view"].as_str() == Some("command_ships") {
                return command_ships::read(scope, group["condition"].as_str().unwrap_or("attention"), page, page_size);
            }
        }
        let (rows, at) = armada_rows(scope.as_ref());
        // `view: "owners"`: the roster's per-owner totals instead of a page of structs.
        if group.is_some_and(|g| g["view"].as_str() == Some("owners")) {
            if at == 0 { return Err("No observed Armada block is available.".into()); }
            let mut v = owner_totals(&rows);
            v["at_block"] = json!(at);
            return Ok(v);
        }
        let mut v = if let (Some(group), Some(scope)) = (group, scope) {
            if at == 0 { return Err("No observed Armada block is available.".into()); }
            hull_page(rows, &scope, group["condition"].as_str().unwrap_or("damaged"), group.get("columns"), sort.as_deref(), page, page_size)?
        } else {
            page_of(rows, sort.as_deref(), filter.as_ref(), page, page_size)?
        };
        v["at_block"] = json!(at);
        Ok(v)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Set behaviour preview ────────────────────────────────────────────────────

/// One replicant as the preview sees it.
#[derive(Clone, Debug)]
pub struct Member {
    pub pid: String,
    /// Profile id (or role) it runs today.
    pub behaviour: String,
    pub caps: crate::mcp::profile::Capabilities,
}

/// The day's signed work per player: (raid completions, Raid-Order acts,
/// Defend-Order acts).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Work {
    pub raids: u64,
    pub raid_acts: u64,
    pub defend_acts: u64,
}

/// A behaviour's short name: its label up to the dash (`Bait — mines …` →
/// `Bait`). Pure.
pub fn short_label(label: &str, id: &str) -> String {
    let head = label.split(" — ").next().unwrap_or(label).trim();
    if head.is_empty() {
        id.to_string()
    } else {
        head.to_string()
    }
}

fn approx(x: f64) -> String {
    if x <= 0.0 {
        "0".into()
    } else {
        format!("~{}", x.round() as u64)
    }
}

/// The Effect rows the app can compute for moving `moving` (player ids) to
/// `to` (profile id, its capabilities `to_caps`, its short name `to_name`).
/// `names` = profile id → short name; `work` = the last `hours` of each
/// player's signed work; `weights` = Replicate's snapshot weights. Pure.
#[allow(clippy::too_many_arguments)]
pub fn preview_rows(
    roster: &[Member],
    moving: &[String],
    to: &str,
    to_caps: crate::mcp::profile::Capabilities,
    to_name: &str,
    names: &HashMap<String, String>,
    work: &HashMap<String, Work>,
    hours: f64,
    weights: &[(String, f64)],
) -> Vec<Value> {
    let name = |id: &str| names.get(id).cloned().unwrap_or_else(|| id.to_string());
    let movers: Vec<&Member> = roster.iter().filter(|m| moving.contains(&m.pid)).collect();
    let after = |m: &Member| -> (String, crate::mcp::profile::Capabilities) {
        if moving.contains(&m.pid) {
            (to.to_string(), to_caps)
        } else {
            (m.behaviour.clone(), m.caps)
        }
    };
    let mut rows = Vec::new();

    // Behaviours: the counts that move.
    let mut before_n: BTreeMap<String, usize> = BTreeMap::new();
    let mut after_n: BTreeMap<String, usize> = BTreeMap::new();
    for m in roster {
        *before_n.entry(m.behaviour.clone()).or_default() += 1;
        *after_n.entry(after(m).0).or_default() += 1;
    }
    let keys: std::collections::BTreeSet<&String> = before_n.keys().chain(after_n.keys()).collect();
    let moved: Vec<String> = keys
        .into_iter()
        .filter_map(|k| {
            let (a, b) = (before_n.get(k).copied().unwrap_or(0), after_n.get(k).copied().unwrap_or(0));
            (a != b).then(|| format!("{} {a} → {b}", name(k)))
        })
        .collect();
    rows.push(json!({ "label": "Behaviours", "value": if moved.is_empty() { "unchanged".to_string() } else { moved.join(" · ") } }));

    // Raids: raiders, and the hour's raids at the day's rate per raider.
    let raiders_before = roster.iter().filter(|m| m.caps.raids).count();
    let raiders_after = roster.iter().filter(|m| after(m).1.raids).count();
    let raids_day: u64 = roster.iter().filter(|m| m.caps.raids).map(|m| work.get(&m.pid).map_or(0, |w| w.raids)).sum();
    let raid_value = if raiders_before > 0 && raids_day > 0 && hours > 0.0 {
        let per = raids_day as f64 / hours / raiders_before as f64;
        format!(
            "{} → {} a hour · raiders {raiders_before} → {raiders_after}",
            approx(per * raiders_before as f64),
            approx(per * raiders_after as f64)
        )
    } else {
        format!("raiders {raiders_before} → {raiders_after}")
    };
    rows.push(json!({ "label": "Raids", "value": raid_value }));

    // Charged acts freed (or taken): the movers' own Raid and Defend acts
    // over the window, for what the new behaviour switches off.
    let raid_freed: u64 = movers.iter().filter(|m| m.caps.raids && !to_caps.raids).map(|m| work.get(&m.pid).map_or(0, |w| w.raid_acts)).sum();
    let defend_freed: u64 = movers.iter().filter(|m| m.caps.auto_defends && !to_caps.auto_defends).map(|m| work.get(&m.pid).map_or(0, |w| w.defend_acts)).sum();
    let span = format!("{} h", hours.round() as u64);
    let freed = if raid_freed + defend_freed == 0 {
        "none".to_string()
    } else {
        let mut parts = vec![format!("{} in {span}", approx((raid_freed + defend_freed) as f64))];
        if raid_freed > 0 {
            parts.push(format!("Raid {}", approx(raid_freed as f64)));
        }
        if defend_freed > 0 {
            parts.push(format!("Defend {}", approx(defend_freed as f64)));
        }
        parts.join(" · ")
    };
    rows.push(json!({ "label": "Charged acts freed", "value": freed }));

    let cap_row = |label: &str, f: &dyn Fn(&crate::mcp::profile::Capabilities) -> bool| {
        let a = roster.iter().filter(|m| f(&m.caps)).count();
        let b = roster.iter().filter(|m| f(&after(m).1)).count();
        (a != b).then(|| json!({ "label": label, "value": format!("{a} → {b} replicants") }))
    };
    rows.extend(cap_row("Defend", &|c| c.auto_defends));
    rows.extend(cap_row("Refine", &|c| c.refines));
    rows.extend(cap_row("Sweep", &|c| c.sweeps_alpha));

    // Replicate: the next birth's behaviour before and after.
    let count = |f: &dyn Fn(&Member) -> String| {
        let mut c: HashMap<String, usize> = HashMap::new();
        for m in roster {
            *c.entry(f(m)).or_default() += 1;
        }
        c
    };
    let next_before = crate::mcp::auto_replicate::quota_pick(weights, &count(&|m| m.behaviour.clone()));
    let next_after = crate::mcp::auto_replicate::quota_pick(weights, &count(&|m| after(m).0));
    let rep = match (next_before, next_after) {
        (Some(a), Some(b)) if a == b => format!("next +1 · {} · unchanged", name(&a)),
        (Some(a), Some(b)) => format!("next +1 · {} → {}", name(&a), name(&b)),
        _ => "no behaviour is weighted".to_string(),
    };
    rows.push(json!({ "label": "Replicate", "value": rep }));
    let _ = to_name;
    rows
}

/// What the preview cannot compute, by Effect row.
pub const GAPS: &[&str] = &[
    "Expected ore (no per-raid ore record: the landed share × stored ore model is the Simulator's, Phase 5)",
    "Expected losses (no priced loss history per behaviour)",
    "Net by 06:00 (needs the Board prices table, CODEMAP D4)",
    "Power knock-on (Feed sizing per substation is the Feed Ticket's)",
    "Hours (a behaviour has no schedule: `22:00–06:00` windows do not exist in profiles)",
    "Births waiting (Replicate's queue does not depend on quotas today)",
];

/// The day of signed work per player, from telemetry.
fn work_of(hours: f64) -> HashMap<String, Work> {
    let since = crate::hasher::types::now_millis() - hours * 3_600_000.0;
    let mut out: HashMap<String, Work> = HashMap::new();
    for (pid, head, action, n) in crate::mcp::telemetry::tx_signed_by_player(since).unwrap_or_default() {
        let w = out.entry(pid).or_default();
        let order = crate::mcp::order_book::order_of_context(&head).map(|o| o.id);
        if head.starts_with("auto_raid") {
            if action.ends_with("MsgPlanetRaidComplete") {
                w.raids += n;
            }
            w.raid_acts += n;
        } else if order == Some("defend") {
            w.defend_acts += n;
        }
    }
    out
}

/// `{ids?|group?, behaviour}` → `{effect:[{label, value}], players, to,
/// gaps}`. `ids` are player ids or callsigns; `group` is a behaviour id (its
/// current members), since ⌘ groups live in the window.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_behaviour_preview(ids: Option<Vec<String>>, group: Option<String>, behaviour: String) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        let profiles = crate::mcp::profile::list();
        let target = profiles.iter().find(|p| p.id == behaviour).ok_or_else(|| format!("no behaviour '{behaviour}'"))?;
        let names: HashMap<String, String> = profiles.iter().map(|p| (p.id.clone(), short_label(&p.label, &p.id))).collect();
        let roster: Vec<Member> = {
            let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
            reg.players
                .iter()
                .filter_map(|v| {
                    let pid = v.player_id.clone()?;
                    let behaviour = v.profile.clone().filter(|p| !p.is_empty()).unwrap_or_else(|| v.role.as_str().to_string());
                    Some(Member { pid, behaviour, caps: crate::mcp::profile::for_player(v.profile.as_deref(), Some(v.role)).capabilities })
                })
                .collect()
        };
        let moving: Vec<String> = match (&ids, &group) {
            (Some(ids), _) => {
                let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
                ids.iter()
                    .filter_map(|k| reg.players.iter().find(|v| v.player_id.as_deref() == Some(k.as_str()) || v.name == *k).and_then(|v| v.player_id.clone()))
                    .collect()
            }
            (None, Some(g)) => roster.iter().filter(|m| &m.behaviour == g).map(|m| m.pid.clone()).collect(),
            (None, None) => return Err("name the players: ids or group".to_string()),
        };
        if moving.is_empty() {
            return Err("no replicants match".to_string());
        }
        let hours = 24.0;
        let effect = preview_rows(
            &roster,
            &moving,
            &target.id,
            target.capabilities,
            &names[&target.id],
            &names,
            &work_of(hours),
            hours,
            &crate::mcp::auto_replicate::snapshot_weights(),
        );
        Ok(json!({
            "effect": effect,
            "players": moving.len(),
            "to": { "id": target.id, "name": names[&target.id] },
            "window_h": hours,
            "gaps": GAPS,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::profile::Capabilities;

    fn row(id: &str, hp: u64, hp_max: u64, owner: &str, state: &'static str) -> StructRowView {
        StructRowView {
            id: id.into(),
            type_name: "Starfighter".into(),
            type_id: "5".into(),
            slot: 0,
            owner: owner.into(),
            owner_name: owner.into(),
            planet: "2-1".into(),
            location: "fleet".into(),
            ambit: "space".into(),
            hp,
            hp_observed: true,
            hp_max,
            state,
            charge: 3,
            per_shot: Some(2),
        }
    }

    #[test]
    fn owner_totals_count_structs_damage_and_losses_and_sum_only_read_health() {
        let mut unread = row("5-2", 0, 4, "1-2", "online");
        unread.hp_observed = false;
        let rows = vec![row("5-1", 1, 4, "1-2", "offline"), unread, row("5-3", 0, 4, "1-2", "destroyed"),
            row("5-4", 0, 4, "1-2", "building"), row("5-5", 4, 4, "1-1", "online"), row("5-6", 4, 4, "1-2", "online")];
        let mut rows = rows;
        rows[4].type_name = "Command Ship".into();
        assert_eq!(owner_totals(&rows), json!({ "kinds": ["Command Ship", "Starfighter"], "owners": [
            {"owner":"1-1","structs":1,"damaged":0,"destroyed":0,"building":0,"hp":4,"hp_max":4,"types":[[0,1]]},
            {"owner":"1-2","structs":5,"damaged":1,"destroyed":1,"building":1,"hp":5,"hp_max":8,"types":[[1,4]]},
        ]}));
        assert_eq!(owner_totals(&[]), json!({ "kinds": [], "owners": [] }));
    }

    #[test]
    fn hull_group_keeps_exact_owners_and_distinguishes_losses_and_unread_health() {
        let mut unread = row("5-2", 0, 4, "1-2", "online");
        unread.hp_observed = false;
        let rows = vec![row("5-1", 1, 4, "1-2", "offline"), unread, row("5-3", 0, 4, "1-2", "destroyed"),
            row("5-4", 0, 4, "1-2", "building"), row("5-5", 0, 4, "1-1", "online"), row("5-6", 0, 4, "1-2", "online")];
        let result = hull_page(rows, &HashSet::from(["1-2"]), "damaged", None, None, Some(0), Some(1)).unwrap();
        assert_eq!(result["rows"][0]["id"], "5-6");
        assert_eq!(result["total"], 2);
        assert_eq!(result["conditions"], json!({"damaged":2,"full":0,"destroyed":1,"building":1,"unknown":1}));
    }

    #[test]
    fn hull_group_filters_counts_and_sort_before_paging() {
        let mut rows = vec![
            row("5-40", 3, 4, "1-2", "offline"), row("5-11", 1, 4, "1-2", "offline"),
            row("5-12", 4, 4, "1-2", "offline"), row("5-31", 2, 4, "1-2", "offline"),
            row("5-21", 1, 4, "1-2", "online"), row("5-22", 1, 4, "1-3", "offline"),
            row("5-23", 1, 4, "1-2", "offline"),
        ];
        for row in &mut rows { row.ambit = "water".into(); }
        rows[3].type_name = "Extractor".into();
        rows[6].ambit = "air".into();
        let columns = json!({"ambit":"water","state":"offline","q":"starFighter"});
        let page = hull_page(rows, &HashSet::from(["1-2"]), "damaged", Some(&columns), Some("-id"), Some(1), Some(1)).unwrap();
        assert_eq!(page["columns"], columns);
        assert_eq!(page["conditions"], json!({"damaged":2,"full":1,"destroyed":0,"building":0,"unknown":0}));
        assert_eq!(page["total"], 2);
        assert_eq!(page["pages"], 2);
        assert_eq!(page["rows"][0]["id"], "5-11");
    }

    #[test]
    fn per_shot_is_the_weapon_charge_and_none_without_a_weapon() {
        let t = crate::game_state::StructTypeInfo { primary_weapon_damage: Some(2), primary_weapon_shots: Some(1), primary_weapon_charge: Some(3), ..Default::default() };
        assert_eq!(per_shot_of(&t), Some(3), "a Starfighter: 3 per shot");
        let t = crate::game_state::StructTypeInfo { primary_weapon_damage: Some(1), primary_weapon_shots: Some(3), primary_weapon_charge: Some(5), ..Default::default() };
        assert_eq!(per_shot_of(&t), Some(5), "charge, not damage x shots");
        assert_eq!(per_shot_of(&crate::game_state::StructTypeInfo { primary_weapon_charge: Some(3), ..Default::default() }), None, "no weapon, no shot");
        assert_eq!(per_shot_of(&crate::game_state::StructTypeInfo::default()), None, "an Extractor has no weapon");
        let v = serde_json::to_value(row("5-1", 3, 3, "1-1", "online")).unwrap();
        assert_eq!(v["per_shot"], 2);
    }

    #[test]
    fn the_table_sorts_by_hp_share_and_pages() {
        let mut rows: Vec<StructRowView> = (0..250).map(|i| row(&format!("5-{i}"), (i % 4) as u64, 3, "1-1", "online")).collect();
        rows.push(row("5-999", 6, 6, "1-2", "online"));
        rows.push(row("5-1000", 1, 6, "1-2", "offline"));
        let p = page_of(rows.clone(), None, None, None, Some(100)).unwrap();
        assert_eq!(p["total"], 252);
        assert_eq!(p["pages"], 3);
        assert_eq!(p["sort"], "hp_share");
        let first = &p["rows"][0];
        assert_eq!(first["hp"], 0, "most damaged first");
        assert_eq!(p["rows"].as_array().unwrap().len(), 100);
        // HP share, not HP: 1 of 6 sorts before 1 of 3.
        let mut two = vec![row("5-a", 1, 3, "x", "online"), row("5-b", 1, 6, "x", "online")];
        sort_rows(&mut two, "hp_share").unwrap();
        assert_eq!(two[0].id, "5-b");
        sort_rows(&mut two, "-hp_share").unwrap();
        assert_eq!(two[0].id, "5-a");
        let last = page_of(rows.clone(), Some("-hp_share"), None, Some(9), Some(100)).unwrap();
        assert_eq!(last["page"], 2, "a page past the end is the last page");
        assert_eq!(last["rows"].as_array().unwrap().len(), 52);
        assert!(sort_rows(&mut two, "nope").is_err());
        // Ties fall back to the id, numerically.
        let mut ids = vec![row("5-10", 3, 3, "x", "online"), row("5-9", 3, 3, "x", "online")];
        sort_rows(&mut ids, "hp_share").unwrap();
        assert_eq!(ids[0].id, "5-9");
    }

    #[test]
    fn the_filter_takes_words_or_columns() {
        let rows = vec![row("5-1", 3, 3, "1-1", "online"), row("5-2", 1, 3, "1-2", "offline")];
        assert_eq!(filter_rows(rows.clone(), Some(&json!("offline"))).len(), 1);
        assert_eq!(filter_rows(rows.clone(), Some(&json!({"owner": "1-1"})))[0].id, "5-1");
        assert_eq!(filter_rows(rows.clone(), Some(&json!({"state": "online", "ambit": "SPACE"}))).len(), 1);
        assert_eq!(filter_rows(rows.clone(), Some(&json!(""))).len(), 2);
        let v = serde_json::to_value(&rows[0]).unwrap();
        for k in ["id", "type", "slot", "owner", "planet", "ambit", "hp", "hp_max", "state", "charge"] {
            assert!(v.get(k).is_some(), "{k}");
        }
    }

    #[test]
    fn status_bits_name_the_state() {
        assert_eq!(state_of(status::BUILT | status::ONLINE), "online");
        assert_eq!(state_of(status::BUILT), "offline");
        assert_eq!(state_of(status::MATERIALIZED), "building");
        assert_eq!(state_of(status::BUILT | status::DESTROYED), "destroyed");
    }

    #[test]
    fn the_preview_counts_what_moves() {
        let raider = Capabilities { raids: true, ..Capabilities::default() };
        let decoy = Capabilities { raids: false, refines: false, sweeps_alpha: false, ..Capabilities::default() };
        let roster: Vec<Member> = (0..4)
            .map(|i| Member { pid: format!("1-{i}"), behaviour: if i < 2 { "raider".into() } else { "bait".into() }, caps: if i < 2 { raider } else { decoy } })
            .collect();
        let work: HashMap<String, Work> = HashMap::from([
            ("1-0".to_string(), Work { raids: 12, raid_acts: 40, defend_acts: 5 }),
            ("1-1".to_string(), Work { raids: 12, raid_acts: 20, defend_acts: 0 }),
        ]);
        let names = HashMap::from([("raider".to_string(), "Raider".to_string()), ("bait".to_string(), "Decoy".to_string())]);
        let weights = vec![("raider".to_string(), 1.0), ("bait".to_string(), 3.0)];
        let rows = preview_rows(&roster, &["1-0".into(), "1-1".into()], "bait", decoy, "Decoy", &names, &work, 24.0, &weights);
        let get = |l: &str| rows.iter().find(|r| r["label"] == l).map(|r| r["value"].as_str().unwrap().to_string());
        assert_eq!(get("Behaviours").unwrap(), "Decoy 2 → 4 · Raider 2 → 0");
        assert_eq!(get("Raids").unwrap(), "~1 → 0 a hour · raiders 2 → 0");
        assert_eq!(get("Charged acts freed").unwrap(), "~60 in 24 h · Raid ~60");
        assert_eq!(get("Replicate").unwrap(), "next +1 · Decoy → Raider");
        assert_eq!(short_label("Bait — mines and holds ore as a lure", "bait"), "Bait");
    }
}
