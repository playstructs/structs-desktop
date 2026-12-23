//! R4 (app round 5): reads the rebuilt Armada room and the map window could
//! not draw because no command served them.
//!
//! * `mcp_raid_race(planetId, raiderId?)` — the raid proof race on a planet:
//!   the raider, the proof's difficulty now, when it lands at their rate (when
//!   knowable) and at ours, and the window the defenders have to answer.
//! * `mcp_guard_web()` — who guards whom across the whole roster (primary and
//!   replicants), from the snapshot's defense links, with totals.
//! * `mcp_hits_us(lead, planets)` — per target, what of the owner's weapons
//!   reach the ambits our lead's fleet stands in (the reach tables), not who
//!   defends their Command Ship.
//! * `mcp_in_reach(planetId, structId, weapon?)` — the targets one weapon can
//!   hit on a planet (R10G: only where the shooter stands lets it reach —
//!   `isReachable`: from a planet or a fleet on station the FIRST visiting
//!   fleet alone; from the head of the visitor list the whole planet; further
//!   back the fleets next to it — and the owner-online rules of guards,
//!   counters, interceptors and cannons), each shot resolved in the chain's order (v0.23.0
//!   attack_context.go): the chance it connects (unit evasion, the Jamming
//!   Satellite), the guards' counters, the first same-ambit guard taking the
//!   WHOLE volley, shots × success less armour on what it lands on, the
//!   target's counter, recoil and the planet's cannons — and shots to kill
//!   through the guards (`siege_plan::ladder`).
//! * `mcp_build_preview(player, structType, ambit, slot?)` — what a build
//!   costs and whether the chain takes it (msg_server_struct_build_initiate
//!   and the planet/fleet BuildInitiateReadiness), refusals in its words.
//! * `mcp_behaviour_from_layout(units, base?, id, label)` — a Behaviour
//!   document whose fleet loadout is a simulator fleet, validated by the
//!   profile gate. It does not save: the Console saves it through the ticket.
//!
//! An absent reading is absent (`null`), never a zero.

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::mcp::combat::{DefenseProfile, InterceptorNet, WeaponStats};
use crate::mcp::perception::{status, Snapshot, StructRow};
use crate::mcp::tools::format::ambit_bit;

const AMBITS: [&str; 4] = ["space", "air", "land", "water"];

fn secs_per_block() -> f64 {
    crate::chain_clock::block_secs()
}

/// The chain head the app knows: the game clock or the snapshot, whichever is newer.
fn tip() -> u64 {
    let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
}

fn s_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

fn u_of(v: Option<&Value>) -> Option<u64> {
    v.and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())))
}

fn struct_index(id: &str) -> Option<u64> {
    id.strip_prefix("5-").and_then(|n| n.parse().ok())
}

fn team_ids() -> Vec<String> {
    let mut out = Vec::new();
    if let Some(p) = crate::mcp::delegation::primary_player_id() {
        out.push(p);
    }
    if let Ok(reg) = crate::mcp::virtual_players::REGISTRY.read() {
        for p in reg.players.iter() {
            if let Some(id) = p.player_id.as_ref().filter(|x| !x.is_empty()) {
                if !out.contains(id) {
                    out.push(id.clone());
                }
            }
        }
    }
    out
}

// ── The raid race ───────────────────────────────────────────────────────────

/// The heights at which the raid proof's lottery is `qs` through (each a
/// fraction in 0..1, ascending), counted block by block from `from` with the
/// clock started at `clock_start`. The same lottery as `war::done_range`
/// (SimRaid's `doneRange`): each block the proof lands with probability
/// `1 − e^(−rate × block / 16^d)`, `d` the chain's integer difficulty at that
/// age. `None` for a quantile not reached within the search. Pure.
pub fn proof_quantiles(shield: u64, clock_start: u64, from: u64, rate: f64, spb: f64, qs: &[f64]) -> Vec<Option<u64>> {
    let mut out = vec![None; qs.len()];
    if shield == 0 || clock_start == 0 || rate <= 0.0 || !rate.is_finite() {
        return out;
    }
    let per = rate * spb;
    let from = from.max(clock_start + 1);
    let end = from + (4 * shield + 64).min(50_000);
    let mut miss = 1.0f64;
    let mut next = 0usize;
    for h in from..=end {
        let d = crate::mirror::rules::difficulty(h - clock_start, shield) as f64;
        miss *= (-per * 16f64.powf(-d)).exp();
        while next < qs.len() && 1.0 - miss >= qs[next] {
            out[next] = Some(h);
            next += 1;
        }
        if next == qs.len() {
            break;
        }
    }
    out
}

/// `[p5, p50, p95]` seconds from `now` until the proof lands, or `None`.
fn race_secs(shield: u64, clock_start: u64, from: u64, now: u64, rate: Option<f64>, spb: f64) -> Option<(f64, f64, f64)> {
    let rate = rate?;
    let q = proof_quantiles(shield, clock_start, from, rate, spb, &[0.05, 0.5, 0.95]);
    let at = |h: Option<u64>| h.map(|h| (h.saturating_sub(now)) as f64 * spb);
    Some((at(q[0])?, at(q[1])?, at(q[2])?))
}

/// The raid race as a JSON reading. Pure, so the tests pin it.
#[allow(clippy::too_many_arguments)]
pub fn race_reading(
    planet_id: &str,
    owner: Option<&str>,
    shield: Option<u64>,
    block_start_raid: u64,
    height: u64,
    raider: Option<(String, Option<String>, bool)>,
    our_rate: Option<f64>,
    spb: f64,
) -> Value {
    let armed = block_start_raid > 0 && height >= block_start_raid;
    let (clock_start, from) = if armed {
        (block_start_raid, height + 1)
    } else {
        let arrive = crate::mirror::rules::earliest_execution(height);
        (arrive, arrive + 1)
    };
    let ours = raider.as_ref().map(|r| r.2).unwrap_or(false);
    let their_rate = if ours { our_rate } else { None };
    let sh = shield.unwrap_or(0);
    let at_ours = race_secs(sh, clock_start, from, height, our_rate, spb);
    let at_theirs = race_secs(sh, clock_start, from, height, their_rate, spb);
    let (window, basis) = match (at_theirs, at_ours) {
        (Some(t), _) => (Some(t.0), Some("their_rate")),
        (None, Some(o)) => (Some(o.0), Some("our_rate")),
        _ => (None, None),
    };
    let difficulty = armed.then(|| crate::mirror::rules::difficulty(height - block_start_raid, sh.max(1)));
    let round = |x: f64| x.round() as u64;
    json!({
        "planet_id": planet_id,
        "status": if armed { "armed" } else { "arriving" },
        "raider": raider.as_ref().map(|(p, f, o)| json!({ "player_id": p, "fleet_id": f, "ours": o })),
        "owner": owner,
        "shield": shield,
        "block_start_raid": block_start_raid,
        "height": height,
        "age_blocks": armed.then(|| height - block_start_raid),
        "difficulty_now": difficulty,
        "proof_bits": difficulty.map(|d| d * 4),
        "our_rate_hps": our_rate,
        "their_rate_hps": their_rate,
        "est_seconds_at_their_rate": at_theirs.map(|t| round(t.1)),
        "est_range_at_their_rate": at_theirs.map(|t| [round(t.0), round(t.2)]),
        "est_seconds_at_our_rate": at_ours.map(|t| round(t.1)),
        "est_range_at_our_rate": at_ours.map(|t| [round(t.0), round(t.2)]),
        "answer_window_seconds": window.map(round),
        "answer_basis": basis,
        "blocks_left": window.map(|w| (w / spb).ceil() as u64),
        "secs_per_block": spb,
        "read_at_ms": crate::hasher::types::now_millis(),
    })
}

/// The raid proof race on one planet. `raider_id` is our planned lead when no
/// raid runs there yet (the estimate then starts at arrival).
#[tauri::command]
pub async fn mcp_raid_race(planet_id: String, raider_id: Option<String>) -> Result<Value, String> {
    let planet_id = crate::mcp::types::PlanetId::parse(planet_id.trim())
        .map_err(|_| format!("'{planet_id}' is not a planet id"))?
        .to_string();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let planet = client
        .entity("planet", &planet_id)
        .await
        .map_err(|e| format!("Planet {planet_id} unreadable: {e}"))?;
    let attrs = planet.get("planetAttributes");
    let owner = planet.get("Planet").map(|p| s_of(p, "owner").to_string()).filter(|o| !o.is_empty());
    let shield = u_of(attrs.and_then(|a| a.get("planetaryShield")));
    let block_start_raid = u_of(attrs.and_then(|a| a.get("blockStartRaid"))).unwrap_or(0);
    // The raider: a fleet at the planet that is not the owner's (one at most
    // since v0.21); else the lead we were asked about.
    let present = crate::mcp::perception::with_snapshot(|s| {
        s.fleets_at(&planet_id).into_iter().find_map(|fid| {
            let f = s.fleet_row(&fid)?;
            let who = s_of(f, "owner");
            (!who.is_empty() && Some(who) != owner.as_deref()).then(|| (who.to_string(), Some(fid.clone())))
        })
    })
    .flatten();
    let raider = present
        .or_else(|| {
            raider_id.filter(|r| crate::mcp::types::PlayerId::parse(r).is_ok()).map(|r| {
                let fleet = crate::mcp::perception::with_snapshot(|s| s.player_row(&r).map(|p| s_of(p, "fleetId").to_string()))
                    .flatten()
                    .filter(|f| !f.is_empty());
                (r, fleet)
            })
        })
        .map(|(p, f)| {
            let ours = crate::mcp::virtual_players::is_team_player(&p);
            (p, f, ours)
        });
    Ok(race_reading(
        &planet_id,
        owner.as_deref(),
        shield,
        block_start_raid,
        tip(),
        raider,
        crate::hasher::tuner::measured_rate(),
        secs_per_block(),
    ))
}

// ── Struct readings from the snapshot ───────────────────────────────────────

fn live(s: &Snapshot, sid: &str) -> bool {
    let st = s.struct_status(sid);
    st & status::DESTROYED == 0 && st & status::BUILT != 0
}

fn online(s: &Snapshot, sid: &str) -> bool {
    s.struct_status(sid) & status::ONLINE != 0
}

// ── R10G: reach, as the chain decides it (v0.23.0) ──────────────────────────

/// `PlayerCache.IsOnline`: online while `load + structsLoad ≤ capacity + the
/// station's connection share`. `None` when the reading lacks a field (the
/// caller then keeps the old assumption that the player is online).
pub(crate) fn player_online(s: &Snapshot, pid: &str) -> Option<bool> {
    let row = s.player_row(pid)?;
    let sub = s_of(row, "substationId");
    let share = if sub.is_empty() { Some(0) } else { s.grid_value(sub, "connectionCapacity") };
    let (cap, load, sload) = (s.grid_attr(pid, "capacity")?, s.grid_attr(pid, "load")?, s.grid_attr(pid, "structsLoad")?);
    Some(load as u128 + sload as u128 <= cap as u128 + share? as u128)
}

/// `StructCache.ReadinessCheck`: the struct online and its owner online.
/// An unread owner counts as online.
fn ready(s: &Snapshot, r: &StructRow) -> bool {
    online(s, &r.id) && player_online(s, &r.owner) != Some(false)
}

/// `StructCache.GetPlanetId`: its own planet for a planetary struct, the
/// planet its owner's fleet stands at for a hull. `""` when unread.
fn planet_of(s: &Snapshot, r: &StructRow) -> String {
    match r.location_type.as_str() {
        "planet" => r.location_id.clone(),
        "fleet" => s.fleet_row(&r.location_id).filter(|f| s_of(f, "locationType") == "planet").map(|f| s_of(f, "locationId").to_string()).unwrap_or_default(),
        _ => String::new(),
    }
}

/// A fleet on station: the row says `onStation`, or (no status) it stands at
/// its owner's home planet.
pub(crate) fn on_station(s: &Snapshot, fid: &str) -> bool {
    let Some(f) = s.fleet_row(fid) else { return false };
    match s_of(f, "status") {
        "onStation" => true,
        "away" => false,
        _ => {
            let home = s.player_row(s_of(f, "owner")).map(|p| s_of(p, "planetId").to_string()).unwrap_or_default();
            !home.is_empty() && home == s_of(f, "locationId")
        }
    }
}

/// The head of `planet_id`'s visitor list (`Planet.locationListStart`): the
/// planet row's pointer when it carries one and that fleet agrees it is there;
/// else, of the fleets standing there away from their owner's home (the list
/// rule, fleet_cache.go `SetLocationToPlanet`), the one whose
/// `locationListForward` is "" (the chain's naming: START has no forward).
/// With one place a planet (capacity 1 + locationListExtra) that is the only
/// visitor. `(heads, known)`: more than one candidate with no pointers to tell
/// them apart are all returned, `known = false`.
pub(crate) fn visitor_heads(s: &Snapshot, planet_id: &str) -> (Vec<String>, bool) {
    let visitors: Vec<String> = s.fleets_at(planet_id).into_iter().filter(|f| !on_station(s, f)).collect();
    let start = s.planet_row(planet_id).map(|p| s_of(p, "locationListStart").to_string()).unwrap_or_default();
    if !start.is_empty() && visitors.contains(&start) {
        return (vec![start], true);
    }
    let forward = |f: &String| s.fleet_row(f).and_then(|r| r.get("locationListForward")).and_then(|v| v.as_str()).map(str::to_string);
    let named: Vec<String> = visitors.iter().filter(|f| forward(f).as_deref() == Some("")).cloned().collect();
    if named.len() == 1 {
        return (named, true);
    }
    let open: Vec<String> = visitors.iter().filter(|f| forward(f).map(|x| x.is_empty()).unwrap_or(true)).cloned().collect();
    let known = open.len() <= 1;
    (open, known)
}

/// `StructCache.isReachable` (struct_cache.go, v0.23.0): whether `from` can
/// put a shot on (or counter) a struct standing at `target_loc` on
/// `target_planet`:
///   * a planetary struct, or a hull in a fleet on station, reaches only the
///     FIRST visiting fleet of its planet;
///   * a visiting fleet at the head of the list reaches everything on the
///     planet it stands at;
///   * a visiting fleet further back reaches only the fleets next to it.
fn reachable(s: &Snapshot, from: &StructRow, target_loc: &str, target_planet: &str) -> bool {
    let here = planet_of(s, from);
    if here.is_empty() {
        return false;
    }
    let (heads, _) = visitor_heads(s, &here);
    match from.location_type.as_str() {
        "planet" => heads.iter().any(|h| h == target_loc),
        "fleet" if on_station(s, &from.location_id) => heads.iter().any(|h| h == target_loc),
        "fleet" => {
            if heads.contains(&from.location_id) && here == target_planet {
                return true;
            }
            let f = s.fleet_row(&from.location_id);
            let fw = f.map(|f| s_of(f, "locationListForward")).unwrap_or("");
            let bw = f.map(|f| s_of(f, "locationListBackward")).unwrap_or("");
            (!fw.is_empty() && fw == target_loc) || (!bw.is_empty() && bw == target_loc)
        }
        _ => false,
    }
}

fn type_name(types: &HashMap<String, crate::game_state::StructTypeInfo>, row: &StructRow) -> String {
    types.get(&row.type_id).map(|t| t.name.clone()).unwrap_or_else(|| format!("type {}", row.type_id))
}

// ── The guard web ───────────────────────────────────────────────────────────

/// Who guards whom across the roster. Block when guard and ward stand in one
/// ambit, else counter (the guard fires back only). A struct is unguarded when
/// it guards nothing and nobody guards it: Defend's guard table's own rule.
#[tauri::command]
pub async fn mcp_guard_web() -> Result<Value, String> {
    let team = team_ids();
    let primary = crate::mcp::delegation::primary_player_id();
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    crate::mcp::perception::with_snapshot(|s| guard_web(s, &team, primary.as_deref(), &types))
        .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())
}

pub fn guard_web(s: &Snapshot, team: &[String], primary: Option<&str>, types: &HashMap<String, crate::game_state::StructTypeInfo>) -> Value {
    let set: HashSet<&str> = team.iter().map(String::as_str).collect();
    let counts = s.defender_counts();
    let by_index: HashMap<u64, &StructRow> = s.structs.values().filter_map(|r| struct_index(&r.id).map(|i| (i, r))).collect();
    let mut rows: Vec<&StructRow> = s.structs.values().filter(|r| set.contains(r.owner.as_str()) && live(s, &r.id)).collect();
    rows.sort_by(|a, b| (Some(a.owner.as_str()) != primary).cmp(&(Some(b.owner.as_str()) != primary)).then(a.owner.cmp(&b.owner)).then(a.id.cmp(&b.id)));
    let mut edges = Vec::new();
    let mut unguarded = Vec::new();
    let (mut block, mut counter, mut gaps) = (0usize, 0usize, 0usize);
    let mut by_ambit: BTreeMap<&str, usize> = AMBITS.iter().map(|a| (*a, 0)).collect();
    let mut owners: HashSet<&str> = HashSet::new();
    for r in &rows {
        owners.insert(r.owner.as_str());
        let protected = s.struct_attr(&r.id, "protectedStructIndex").unwrap_or(0);
        if protected != 0 {
            let ward = by_index.get(&protected).copied();
            let same = ward.is_some_and(|w| w.operating_ambit == r.operating_ambit);
            if same { block += 1 } else { counter += 1 }
            edges.push(json!({
                "guard": r.id, "guard_owner": r.owner, "guard_type": type_name(types, r), "guard_ambit": r.operating_ambit,
                "guard_online": online(s, &r.id),
                "ward": ward.map(|w| w.id.clone()).unwrap_or_else(|| format!("5-{protected}")),
                "ward_owner": ward.map(|w| w.owner.clone()), "ward_type": ward.map(|w| type_name(types, w)), "ward_ambit": ward.map(|w| w.operating_ambit.clone()),
                "role": if same { "block" } else { "counter" },
            }));
        } else if struct_index(&r.id).is_none_or(|i| counts.get(&i).copied().unwrap_or(0) == 0) {
            gaps += 1;
            if let Some(n) = by_ambit.get_mut(r.operating_ambit.as_str()) {
                *n += 1;
            }
            if unguarded.len() < 500 {
                unguarded.push(json!({ "struct": r.id, "owner": r.owner, "type": type_name(types, r), "ambit": r.operating_ambit, "location_type": r.location_type }));
            }
        }
    }
    let total_edges = edges.len();
    edges.truncate(3000);
    json!({
        "players": owners.len(),
        "team": team.len(),
        "edges": edges,
        "edges_total": total_edges,
        "unguarded": unguarded,
        "totals": { "guards": block + counter, "block": block, "counter": counter, "unguarded": gaps, "unguarded_by_ambit": by_ambit },
        "height": s.height,
        "age_ms": s.age_ms(),
    })
}

// ── What hits us ────────────────────────────────────────────────────────────

/// Per target planet, what of the owner's online weapons reach an ambit our
/// lead's fleet stands in: their planet structs, and their fleet's while it
/// is home (a fleet away cannot fire at us there).
#[tauri::command]
pub async fn mcp_hits_us(lead: String, planets: Vec<String>) -> Result<Value, String> {
    let lead = crate::mcp::types::PlayerId::parse(lead.trim()).map_err(|_| format!("'{lead}' is not a player id"))?.to_string();
    let planets: Vec<String> = planets.iter().filter(|p| crate::mcp::types::PlanetId::parse(p).is_ok()).take(80).cloned().collect();
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    crate::mcp::perception::with_snapshot(|s| hits_us(s, &lead, &planets, &types))
        .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())
}

pub fn hits_us(s: &Snapshot, lead: &str, planets: &[String], types: &HashMap<String, crate::game_state::StructTypeInfo>) -> Value {
    let lead_fleet = s.player_row(lead).map(|p| s_of(p, "fleetId").to_string()).filter(|f| !f.is_empty());
    let mut our_mask = 0u64;
    let mut our_ambits: Vec<&str> = Vec::new();
    for r in s.structs.values() {
        if r.owner == lead && r.location_type == "fleet" && Some(&r.location_id) == lead_fleet.as_ref() && live(s, &r.id) {
            let b = ambit_bit(&r.operating_ambit);
            if b != 0 && our_mask & b == 0 {
                our_mask |= b;
            }
        }
    }
    for a in AMBITS {
        if our_mask & ambit_bit(a) != 0 {
            our_ambits.push(a);
        }
    }
    // Where each planet's owner's structs stand: the planet, and the fleet when home.
    let mut want: HashMap<String, (String, String)> = HashMap::new(); // location id → (planet, owner)
    let mut meta: Vec<(String, Option<String>, bool)> = Vec::new();
    for p in planets {
        let owner = s.planet_row(p).map(|r| s_of(r, "owner").to_string()).filter(|o| !o.is_empty());
        let mut home = false;
        if let Some(o) = &owner {
            want.insert(p.clone(), (p.clone(), o.clone()));
            if let Some(fid) = s.player_row(o).map(|r| s_of(r, "fleetId").to_string()).filter(|f| !f.is_empty()) {
                home = s.fleet_row(&fid).is_some_and(|f| s_of(f, "locationId") == p);
                if home {
                    want.insert(fid, (p.clone(), o.clone()));
                }
            }
        }
        meta.push((p.clone(), owner, home));
    }
    #[derive(Default)]
    struct Hit {
        n: usize,
        by: BTreeMap<String, usize>,
        types: BTreeMap<String, usize>,
    }
    let mut hits: HashMap<String, Hit> = HashMap::new();
    if our_mask != 0 {
        for r in s.structs.values() {
            let Some((planet, owner)) = want.get(&r.location_id) else { continue };
            if &r.owner != owner || !live(s, &r.id) || !online(s, &r.id) {
                continue;
            }
            let Some(t) = types.get(&r.type_id) else { continue };
            let Some(h) = crate::mcp::readiness::Hull::from_type(r.id.clone(), ambit_bit(&r.operating_ambit), t) else { continue };
            if h.reach & our_mask == 0 {
                continue;
            }
            let e = hits.entry(planet.clone()).or_default();
            e.n += 1;
            *e.types.entry(t.name.clone()).or_insert(0) += 1;
            for a in &our_ambits {
                if h.reach & ambit_bit(a) != 0 {
                    *e.by.entry(a.to_string()).or_insert(0) += 1;
                }
            }
        }
    }
    let rows: Vec<Value> = meta
        .into_iter()
        .map(|(p, owner, home)| {
            let h = hits.remove(&p).unwrap_or_default();
            let mut types: Vec<(String, usize)> = h.types.into_iter().collect();
            types.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
            json!({
                "planet": p,
                "owner": owner,
                "read": owner.is_some(),
                "fleet_home": home,
                "hits": if owner.is_some() && our_mask != 0 { Some(h.n) } else { None },
                "by_ambit": h.by,
                "by_type": types.into_iter().map(|(t, n)| json!({ "type": t, "n": n })).collect::<Vec<_>>(),
                "cannons": s.planet_attr(&p, "defensiveCannonQuantity"),
            })
        })
        .collect();
    json!({ "lead": lead, "lead_fleet": lead_fleet, "lead_ambits": our_ambits, "rows": rows, "height": s.height, "age_ms": s.age_ms() })
}

// ── In reach ────────────────────────────────────────────────────────────────

/// The targets one weapon of `struct_id` can hit at `planet_id`, each with the
/// combat rules' odds. A hidden target is reached only from its own ambit.
#[tauri::command]
pub async fn mcp_in_reach(planet_id: String, struct_id: String, weapon: Option<String>) -> Result<Value, String> {
    let planet_id = crate::mcp::types::PlanetId::parse(planet_id.trim()).map_err(|_| format!("'{planet_id}' is not a planet id"))?.to_string();
    if struct_index(struct_id.trim()).is_none() {
        return Err(format!("'{struct_id}' is not a struct id"));
    }
    let secondary = weapon.as_deref().map(str::trim) == Some("secondary");
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    crate::mcp::perception::with_snapshot(|s| in_reach(s, &planet_id, struct_id.trim(), secondary, &types))
        .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())?
}

/// `IsProtecting` (keeper struct_cache.go, v0.23.0): a registered guard still
/// shields `target` only while it shares its location, or stands in a fleet
/// docked at the target's planet, or on the planet the target's fleet is
/// docked at.
fn protecting(s: &Snapshot, g: &StructRow, target: &StructRow) -> bool {
    if g.location_id == target.location_id {
        return true;
    }
    let at = |fleet: &str| s.fleet_row(fleet).map(|f| s_of(f, "locationId").to_string()).unwrap_or_default();
    match (g.location_type.as_str(), target.location_type.as_str()) {
        ("fleet", "planet") => at(&g.location_id) == target.location_id,
        ("planet", "fleet") => at(&target.location_id) == g.location_id,
        _ => false,
    }
}

/// The guards of `target` the chain lets defend it right now, in the order it
/// walks them (KV byte order of the id): built, not destroyed, online, still
/// protecting it, a type that may defend, neither the target nor the attacker
/// (`ResolveDefenders`). R10G: `ReadinessCheck` is the struct online AND its
/// owner online (an owner whose power is unread counts as online).
fn ready_guards<'a>(s: &'a Snapshot, types: &HashMap<String, crate::game_state::StructTypeInfo>, target: &StructRow, attacker: &str) -> Vec<&'a StructRow> {
    let Some(idx) = struct_index(&target.id) else { return Vec::new() };
    let mut out: Vec<&StructRow> = s
        .defenders_of(idx)
        .iter()
        .filter_map(|g| s.struct_row(g))
        .filter(|g| g.id != target.id && g.id != attacker && live(s, &g.id) && ready(s, g) && protecting(s, g, target))
        .filter(|g| types.get(&g.type_id).is_some_and(|t| t.can_defend != Some(false)))
        .collect();
    out.sort_by(|a, b| a.id.as_bytes().cmp(b.id.as_bytes()));
    out
}

/// `C(n, k)` for the handful of shots a weapon fires.
fn choose(n: u64, k: u64) -> f64 {
    (0..k).fold(1.0, |acc, i| acc * (n - i) as f64 / (i + 1) as f64)
}

/// The volley's net damage for `hits` landed shots (`resolveVolleyDamageOn`):
/// rolled = hits × damage; armour (when not pierced) takes off its reduction,
/// leaving at least 1 when anything landed.
fn net_damage(hits: u64, damage: u64, reduction: u64) -> u64 {
    let rolled = hits * damage;
    if rolled == 0 || reduction == 0 {
        rolled
    } else if reduction >= rolled {
        1
    } else {
        rolled - reduction
    }
}

/// The volley's net damage as a distribution, given it connects: the
/// guaranteed shots always land, each other shot at the weapon's success rate.
/// `(net damage, chance)`, every possible count of landed shots. Pure.
pub fn volley_spread(w: &WeaponStats, reduction: u64) -> Vec<(u64, f64)> {
    let n = w.shots;
    let g = w.guaranteed.min(n);
    let p = if w.success_den == 0 { 0.0 } else { (w.success_num as f64 / w.success_den as f64).clamp(0.0, 1.0) };
    let red = if w.armour_piercing { 0 } else { reduction };
    (g..=n).map(|k| (net_damage(k, w.damage, red), choose(n - g, k - g) * p.powi((k - g) as i32) * (1.0 - p).powi((n - k) as i32))).filter(|(_, c)| *c > 0.0).collect()
}

/// One shot of `w` (fired by `a` from its ambit) at `r`, resolved in the
/// chain's order (`MsgStructAttack`, attack_context.go, v0.23.0):
///   1. evasion — the TARGET's unit defence against this weapon's control,
///      then the Jamming Satellite's interceptor network against guided
///      ordnance at a planetary struct on its owner's own planet; an evaded
///      volley hits nothing, blocker included, but defenders still counter;
///   2. every ready guard counters first (weapon reach only, a local weapon
///      reaching its own ambit; CounterAttackSameAmbit or CounterAttack);
///      counters that kill the attacker void the volley;
///   3. the FIRST ready guard standing in the target's ambit blocks — it takes
///      the WHOLE volley and the target takes nothing;
///   4. the volley: shots × success, the struck struct's armour (not for an
///      armour-piercing weapon), at least 1 when anything lands;
///   5. the target counters once it has survived; then recoil; then each
///      Planetary Defense Cannon of a struck planet fires on the attacker.
/// Shots to kill walk the target's guards one volley at a time
/// (`siege_plan::ladder`) over the chance the volley connects. Pure.
#[allow(clippy::too_many_arguments)]
fn shot_at(
    s: &Snapshot,
    types: &HashMap<String, crate::game_state::StructTypeInfo>,
    a: &StructRow,
    abit: u64,
    a_hp: u64,
    w: &WeaponStats,
    r: &StructRow,
    t: &crate::game_state::StructTypeInfo,
    net: &InterceptorNet,
    planet_owner: Option<&str>,
    cannons: Option<u64>,
) -> Value {
    use crate::mcp::siege_plan::{ladder, Piece};
    let hp = s.struct_attr(&r.id, "health").unwrap_or(0);
    let def = DefenseProfile::from_type(t);
    // 1. Evasion: the target's unit defence, then the planet's interceptors.
    let unit = def.evade_chance(w.control);
    // R10G: the network "cannot intercept without live owner backing" (attack_context.go).
    let on_own_planet = r.location_type == "planet" && planet_owner == Some(r.owner.as_str()) && player_online(s, &r.owner) != Some(false);
    let jam = 1.0 - net.hit_factor(w.control, on_own_planet);
    let hit_chance = (1.0 - unit) * (1.0 - jam);
    // 2–3. Guards: counters first, then the first one in the target's ambit blocks.
    let guards = ready_guards(s, types, r, &a.id);
    let pieces: Vec<Piece> = guards.iter().filter_map(|g| types.get(&g.type_id).map(|gt| Piece::of(s, g, gt))).collect();
    let target_piece = Piece::of(s, r, t);
    let mut counters: Vec<Value> = Vec::new();
    let mut before = 0u64;
    // R10G: a counter is `CanCounterAttack`: ready, and the attacker within the counterer's own reach (isReachable).
    let a_planet = planet_of(s, a);
    if w.counterable {
        for (g, p) in guards.iter().zip(pieces.iter()) {
            if !reachable(s, g, &a.location_id, &a_planet) {
                continue;
            }
            let d = p.counter_on(abit);
            if d > 0 {
                before += d;
                counters.push(json!({ "struct_id": g.id, "type_name": type_name(types, g), "damage": d, "when": "before" }));
            }
        }
    }
    let blockers: Vec<&StructRow> = if w.blockable { guards.iter().copied().filter(|g| g.operating_ambit == r.operating_ambit).collect() } else { Vec::new() };
    let blocker = blockers.first().copied();
    let dies_first = a_hp > 0 && before >= a_hp;
    // 4. The volley lands on the blocker, else on the target.
    let (hit_row, hit_type) = match blocker.and_then(|b| types.get(&b.type_id).map(|bt| (b, bt))) {
        Some((b, bt)) => (b, bt),
        None => (r, t),
    };
    let hit_hp = s.struct_attr(&hit_row.id, "health").unwrap_or(0);
    let reduction = hit_type.attack_reduction.unwrap_or(0);
    let pierced = w.armour_piercing && reduction > 0;
    let spread = volley_spread(w, reduction);
    let likely = spread.iter().copied().fold(None::<(u64, f64)>, |best, x| match best {
        Some(b) if b.1 >= x.1 => Some(b),
        _ => Some(x),
    });
    let likely_dmg = likely.map(|x| x.0).unwrap_or(0);
    let min_dmg = spread.iter().map(|x| x.0).min().unwrap_or(0);
    let max_dmg = spread.iter().map(|x| x.0).max().unwrap_or(0);
    let mean: f64 = spread.iter().map(|(d, c)| (*d).min(hit_hp) as f64 * c).sum();
    let kill_if_hit: f64 = spread.iter().filter(|(d, _)| hit_hp > 0 && *d >= hit_hp).map(|(_, c)| c).sum();
    let connects = !dies_first && w.shots > 0 && w.damage > 0;
    let likely_after = if connects { hit_hp.saturating_sub(likely_dmg) } else { hit_hp };
    let pd = hit_type.post_destruction_damage.unwrap_or(0);
    let post_destruction = (connects && likely_after == 0 && pd > 0).then_some(pd);
    // 5. The target counters once it survives (it is untouched when blocked).
    let target_lives = blocker.is_some() || likely_after > 0 || !connects;
    let after_counter = if w.counterable && target_lives && ready(s, r) && reachable(s, r, &a.location_id, &a_planet) { target_piece.counter_on(abit) } else { 0 };
    if after_counter > 0 {
        counters.push(json!({ "struct_id": r.id, "type_name": t.name, "damage": after_counter, "when": "after" }));
    }
    let planetary = t.category.as_deref().map(|c| c == "planet").unwrap_or(r.location_type == "planet");
    let cannon = if w.counterable && planetary { cannons.filter(|n| *n > 0) } else { None };
    let taken = if dies_first { before } else { before + post_destruction.unwrap_or(0) + after_counter + w.recoil + cannon.unwrap_or(0) };
    let attacker_after = a_hp.saturating_sub(taken);
    // Shots to kill, through the guards one volley at a time.
    let plan = ladder(w, abit, a_hp, &target_piece, &pieces);
    let shots_to_kill = (plan.kills && hit_chance > 0.0).then(|| (plan.shots.len() as f64 / hit_chance).ceil() as u64);
    let effect = if t.trigger_raid_defeat_by_destruction == Some(true) || t.name.eq_ignore_ascii_case("Command Ship") {
        Some("cmd")
    } else if t.name.to_ascii_lowercase().contains("defense cannon") {
        Some("cannon")
    } else if t.planetary_shield_contribution.unwrap_or(0) > 0 {
        Some("shield")
    } else {
        None
    };
    let piece = |row: &StructRow, ty: &crate::game_state::StructTypeInfo| json!({ "struct_id": row.id, "type_name": ty.name, "ambit": row.operating_ambit, "health": s.struct_attr(&row.id, "health"), "max_health": ty.max_health });
    let round2 = |x: f64| (x * 100.0).round() / 100.0;
    json!({
        "struct_id": r.id, "owner": r.owner, "type_name": t.name, "ambit": r.operating_ambit,
        "health": s.struct_attr(&r.id, "health"), "max_health": t.max_health,
        "hidden": s.struct_status(&r.id) & status::HIDDEN != 0,
        "evade": round2(1.0 - hit_chance),
        "hit_chance": round2(hit_chance),
        "evade_unit": round2(unit),
        "evade_jammed": round2(jam),
        "blocker": blocker.and_then(|b| types.get(&b.type_id).map(|bt| piece(b, bt))),
        "lands_on": piece(hit_row, hit_type),
        "armour": if pierced { 0 } else { reduction },
        "pierced": pierced,
        "damage": { "min": min_dmg, "likely": likely_dmg, "max": max_dmg },
        "likely_chance": round2(likely.map(|x| x.1).unwrap_or(0.0)),
        "health_after": likely_after,
        "kill_chance": round2(if connects { kill_if_hit * hit_chance } else { 0.0 }),
        "expected_damage": round2(if blocker.is_some() || !connects { 0.0 } else { mean * hit_chance }),
        "min_damage": min_dmg, "max_damage": max_dmg,
        "shots_to_kill": shots_to_kill,
        "kills_now": connects && blocker.is_none() && hit_chance >= 1.0 && min_dmg >= hp && hp > 0,
        "blocked_by": blockers.iter().map(|g| json!({ "struct_id": g.id, "type_name": type_name(types, g) })).collect::<Vec<_>>(),
        "guards": guards.iter().map(|g| json!({ "struct_id": g.id, "type_name": type_name(types, g), "ambit": g.operating_ambit })).collect::<Vec<_>>(),
        "counters": counters,
        "fires_back": before + after_counter,
        "recoil": w.recoil,
        "cannon": cannon,
        "post_destruction": post_destruction,
        "attacker_after": attacker_after,
        "attacker_dies": a_hp > 0 && attacker_after == 0,
        "dies_before_firing": dies_first,
        "effect": effect,
        "shield_drop": t.planetary_shield_contribution.filter(|n| *n > 0),
    })
}

pub fn in_reach(s: &Snapshot, planet_id: &str, struct_id: &str, secondary: bool, types: &HashMap<String, crate::game_state::StructTypeInfo>) -> Result<Value, String> {
    let a = s.struct_row(struct_id).ok_or_else(|| format!("Struct {struct_id} is not in the reading."))?;
    let at = types.get(&a.type_id).ok_or_else(|| format!("Struct type {} is not known yet.", a.type_id))?;
    let abit = ambit_bit(&a.operating_ambit);
    let w: WeaponStats = WeaponStats::from_type(at, secondary).standing_in(abit);
    let weapon_name = if secondary { at.secondary_weapon.clone() } else { at.primary_weapon.clone() };
    let weapon_label = if secondary { at.secondary_weapon_label.clone() } else { at.primary_weapon_label.clone() };
    let owner = s.planet_row(planet_id).map(|r| s_of(r, "owner").to_string()).filter(|o| !o.is_empty());
    let a_hp = s.struct_attr(&a.id, "health").unwrap_or(0);
    // Every place on the planet: the planet, and each fleet there.
    let mut places: HashSet<String> = s.fleets_at(planet_id).into_iter().collect();
    places.insert(planet_id.to_string());
    let net = InterceptorNet {
        quantity: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkQuantity").unwrap_or(0) as u32,
        success_num: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator").unwrap_or(0),
        success_den: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator").unwrap_or(0),
    };
    let cannons = s.planet_attr(planet_id, "defensiveCannonQuantity");
    // R10G: the cannons keep their count but do not fire on power the owner no longer has (attack_context.go).
    let owner_online = owner.as_deref().and_then(|o| player_online(s, o));
    let cannons_fire = cannons.filter(|_| owner_online != Some(false));
    // R10G: where the shooter stands decides what it may hit at all (isReachable): from a planet or a fleet on
    // station, the first visiting fleet only; from the head of the visitor list, the whole planet; further back,
    // the fleets next to it.
    let a_planet = planet_of(s, a);
    let (heads, heads_known) = visitor_heads(s, if a_planet.is_empty() { planet_id } else { &a_planet });
    let rule = match a.location_type.as_str() {
        "planet" => "first_visitor",
        "fleet" if on_station(s, &a.location_id) => "first_visitor",
        "fleet" if heads.contains(&a.location_id) => "head",
        "fleet" => "neighbours",
        _ => "none",
    };
    // The shooter's own readiness (`ReadinessCheck`): struct online, owner online. In the chain's words.
    let a_owner_online = player_online(s, &a.owner);
    let refusal = if !live(s, &a.id) {
        Some(format!("struct ({}) is destroyed but must be active for readiness_check", a.id))
    } else if !online(s, &a.id) {
        Some(format!("struct ({}) is offline but must be online for readiness_check", a.id))
    } else if a_owner_online == Some(false) {
        Some(format!("player ({}) is offline due to power", a.owner))
    } else {
        None
    };
    let mut targets = Vec::new();
    let mut out_of_reach = 0usize;
    let mut beyond_line = 0usize;
    let mut cands: Vec<&StructRow> = s.structs.values().filter(|r| places.contains(&r.location_id) && r.owner != a.owner && live(s, &r.id)).collect();
    cands.sort_by(|x, y| x.id.cmp(&y.id));
    for r in cands {
        let Some(t) = types.get(&r.type_id) else { continue };
        let tbit = ambit_bit(&r.operating_ambit);
        let hidden = s.struct_status(&r.id) & status::HIDDEN != 0;
        // `CanAttack`: the weapon reaches its ambit; a hidden struct only from its own; and it stands where the
        // shooter may reach.
        if w.ambits & tbit == 0 || (hidden && tbit != abit) {
            out_of_reach += 1;
            continue;
        }
        if !reachable(s, a, &r.location_id, &planet_of(s, r)) {
            out_of_reach += 1;
            beyond_line += 1;
            continue;
        }
        targets.push(shot_at(s, types, a, abit, a_hp, &w, r, t, &net, owner.as_deref(), cannons_fire));
    }
    targets.sort_by(|x, y| {
        let k = |v: &Value| v["shots_to_kill"].as_u64().unwrap_or(u64::MAX);
        k(x).cmp(&k(y)).then(x["struct_id"].as_str().cmp(&y["struct_id"].as_str()))
    });
    let p = if w.success_den == 0 { None } else { Some(json!([w.success_num, w.success_den])) };
    Ok(json!({
        "planet_id": planet_id, "owner": owner, "struct_id": struct_id, "struct_type": at.name, "struct_ambit": a.operating_ambit,
        "attacker": { "health": s.struct_attr(&a.id, "health"), "max_health": at.max_health, "ambit": a.operating_ambit },
        "weapon": if secondary { "secondary" } else { "primary" }, "weapon_name": weapon_name, "weapon_label": weapon_label,
        "damage": w.damage, "shots": w.shots, "guaranteed": w.guaranteed.min(w.shots), "success": p, "charge": w.charge, "control": w.control.as_str(),
        "armour_piercing": w.armour_piercing, "blockable": w.blockable, "counterable": w.counterable, "recoil": w.recoil,
        "reaches": AMBITS.iter().filter(|x| w.ambits & ambit_bit(x) != 0).collect::<Vec<_>>(),
        "cannons": cannons,
        // Each cannon fires 1 on whoever strikes a PLANETARY struct with a counterable weapon.
        "cannon_fires_back": cannons_fire.filter(|n| *n > 0 && w.counterable && owner.as_deref() != Some(a.owner.as_str())),
        "owner_online": owner_online,
        "targets": targets, "out_of_reach": out_of_reach,
        "reach_rule": rule, "first_visitor": heads, "first_visitor_known": heads_known, "beyond_line": beyond_line,
        "ready": refusal.is_none(), "refusal": refusal, "shooter_owner_online": a_owner_online,
        "height": s.height, "age_ms": s.age_ms(),
    }))
}

// ── Build preview ───────────────────────────────────────────────────────────

/// What a build of `type_name` in `ambit` (slot `slot`) by `player` costs and
/// whether the chain takes it, checked in `MsgStructBuildInitiate`'s order
/// (msg_server_struct_build_initiate.go, v0.23.0): the type's build limit,
/// the charge, the owner online, the build draw against available power; then
/// the planet's or fleet's `BuildInitiateReadiness` — the fleet home, its
/// Command Ship there and online, the type's category and possible ambit, the
/// slot free. Each refusal is the chain's own error text. Power is milliwatts.
/// The proof's range is the type's build difficulty; its time is the lottery
/// at our measured rate (`our_rate`), `null` when none is measured. Pure.
#[allow(clippy::too_many_arguments)]
pub fn build_preview(s: &Snapshot, types: &HashMap<String, crate::game_state::StructTypeInfo>, player: &str, type_name: &str, ambit: &str, slot: Option<u64>, tip: u64, rate: Option<f64>, spb: f64) -> Result<Value, String> {
    use crate::mcp::perception::GRID_ATTRS;
    let t = types.values().find(|t| t.name.eq_ignore_ascii_case(type_name.trim())).ok_or_else(|| format!("Struct type '{type_name}' is not known yet."))?;
    let row = s.player_row(player).ok_or_else(|| format!("Player {player} is not in the reading."))?;
    let ambit = ambit.trim().to_ascii_lowercase();
    let fleet_type = t.category.as_deref() == Some("fleet");
    let fleet_id = s_of(row, "fleetId").to_string();
    let planet_id = s_of(row, "planetId").to_string();
    let place = if fleet_type { fleet_id.clone() } else { planet_id.clone() };
    let mut refusals: Vec<Value> = Vec::new();
    let mut refuse = |code: &str, words: String| refusals.push(json!({ "code": code, "words": words }));

    // Build limit (a type count the player holds, destroyed ones freed).
    let limit: Option<u64> = crate::game_state::GameStateSync::is_limited_type(&t.name).then_some(1);
    let built = s.structs.values().filter(|r| r.owner == player && r.type_id == t.id.to_string() && s.struct_status(&r.id) & status::DESTROYED == 0).count() as u64;
    if let Some(l) = limit.filter(|l| built >= *l) {
        refuse("capacity_exceeded", format!("player ({player}) cannot handle new load requirements (required: {l}, available: {built})"));
    }
    // Charge at the height it can execute.
    let exec = crate::mirror::rules::earliest_execution(tip);
    let need = t.build_charge.unwrap_or(0);
    let last = s.grid_attr(player, "lastAction").filter(|l| *l > 0 && tip > 0);
    let has = last.map(|l| crate::mirror::rules::charge(exec, l));
    if let Some(h) = has.filter(|h| *h < need) {
        refuse("insufficient_charge", format!("struct type ({}) required charge of {need} for build, but player ({player}) only had {h}", t.id));
    }
    // Power: capacity + the station's connection share, less load + structs' load.
    let sub = s_of(row, "substationId").to_string();
    let secondary = if sub.is_empty() { Some(0) } else { GRID_ATTRS.iter().position(|n| *n == "connectionCapacity").and_then(|i| s.grid.get(&sub).map(|a| a[i])) };
    let (cap, load, sload) = (s.grid_attr(player, "capacity"), s.grid_attr(player, "load"), s.grid_attr(player, "structsLoad"));
    let spare: Option<i128> = match (cap, load, sload, secondary) {
        (Some(c), Some(l), Some(sl), Some(sec)) => Some(c as i128 + sec as i128 - l as i128 - sl as i128),
        _ => None,
    };
    // Both draws are milliwatts by now (`GameStateSync::into_milliwatts`).
    let draw_mw = t.build_draw.or(t.passive_draw.map(|d| d.max(0.0) as u64));
    let passive_mw = t.passive_draw.map(|d| d.max(0.0) as u64);
    if let Some(sp) = spare {
        if sp < 0 {
            refuse("offline", format!("player ({player}) is offline due to power"));
        } else if let Some(d) = draw_mw.filter(|d| (*d as i128) > sp) {
            refuse("capacity_exceeded", format!("player ({player}) cannot handle new load requirements (required: {d}, available: {sp})"));
        }
    }
    // The fleet home, its Command Ship there and online (planet and fleet builds alike).
    let frow = s.fleet_row(&fleet_id);
    let away = frow.map(|f| s_of(f, "status") == "away" || (!planet_id.is_empty() && !s_of(f, "locationId").is_empty() && s_of(f, "locationId") != planet_id));
    let cmd = frow.map(|f| s_of(f, "commandStruct").to_string()).filter(|c| !c.is_empty());
    let cmd_online = cmd.as_deref().map(|c| online(s, c) && live(s, c));
    let is_cmd = t.name.eq_ignore_ascii_case("Command Ship");
    if !fleet_type && is_cmd {
        refuse("command_struct_fleet_only", "command structs can only be built directly in the fleet".into());
    }
    if away == Some(true) {
        refuse("away", format!("fleet ({fleet_id}) cannot build while away"));
    }
    if !is_cmd || !fleet_type {
        match (frow.is_some(), cmd_online) {
            (true, None) => refuse("no_command_struct", format!("fleet ({fleet_id}) needs a command struct before deploy")),
            (_, Some(false)) => refuse("command_offline", format!("fleet ({fleet_id}) needs an online command struct before deploy")),
            _ => {}
        }
    } else if cmd.is_some() {
        refuse("command_exists", format!("the fleet ({fleet_id}) already has a command struct"));
    }
    let bit = ambit_bit(&ambit);
    if bit == 0 || t.possible_ambit.is_some_and(|m| m & bit == 0) {
        refuse("invalid_ambit", format!("struct cannot exist in ambit ({ambit}) based on struct type ({})", t.id));
    }
    // The slot: the place's slot count in that ambit, and who holds it.
    let place_row = if fleet_type { frow } else { s.planet_row(&planet_id) };
    let slots = place_row.map(crate::mirror::world::Slots::from_row);
    let count = slots.as_ref().and_then(|x| x.counts.get(&ambit).copied());
    let taken: Vec<u64> = s.structs.values().filter(|r| r.location_id == place && r.operating_ambit == ambit && s.struct_status(&r.id) & status::DESTROYED == 0).map(|r| r.slot).collect();
    let free: Option<Vec<u64>> = count.map(|n| (0..n).filter(|i| !taken.contains(i)).collect());
    let slot = slot.or_else(|| free.as_ref().and_then(|f| f.first().copied()));
    if !(is_cmd && fleet_type) {
        let kind = if fleet_type { "fleet" } else { "planet" };
        match (slot, count) {
            (None, _) => refuse("slot_unavailable", format!("the {kind} ({place}) doesn't have that slot available to build on")),
            (Some(n), Some(c)) if n >= c => refuse("slot_unavailable", format!("the {kind} ({place}) doesn't have that slot available to build on")),
            (Some(n), _) if taken.contains(&n) => refuse("slot_occupied", format!("the {kind} ({place}) already has a struct on that slot")),
            _ => {}
        }
    }
    // The proof: a build range at our rate.
    let range = t.build_difficulty;
    let proof = if range > 0 {
        rate.and_then(|r| {
            const START: u64 = 1_000_000;
            let q = proof_quantiles(range, START, START + 1, r, spb, &[0.05, 0.5, 0.95]);
            Some(json!({ "range": range, "seconds_range": [((q[0]? - START) as f64 * spb).round() as u64, ((q[2]? - START) as f64 * spb).round() as u64], "seconds_p50": ((q[1]? - START) as f64 * spb).round() as u64, "basis": "our_rate" }))
        })
    } else {
        None
    };
    Ok(json!({
        "player": player, "type_id": t.id, "type_name": t.name, "category": t.category, "place": place, "ambit": ambit, "slot": slot,
        "free_slots": free, "slots": count,
        "draw_mw": draw_mw, "passive_draw_mw": passive_mw,
        "spare_mw": spare.map(|x| x.clamp(i64::MIN as i128, i64::MAX as i128) as i64),
        "online": spare.map(|x| x >= 0),
        "build_limit": limit, "built": built,
        "charge": { "need": need, "has": has, "ready_at_block": last.map(|l| crate::mirror::rules::charge_height(l, need)) },
        "fleet_home": away.map(|a| !a), "command_online": cmd_online,
        "build_range": (range > 0).then_some(range),
        "proof": proof,
        "shield": t.planetary_shield_contribution.filter(|n| *n > 0),
        "max_health": t.max_health,
        "refusals": refusals,
        "ok": refusals.is_empty(),
        "height": s.height,
    }))
}

/// `mcp_build_preview(player, structType, ambit, slot?)` — [`build_preview`] on the live reading.
#[tauri::command]
pub async fn mcp_build_preview(player: String, struct_type: String, ambit: String, slot: Option<u64>) -> Result<Value, String> {
    let player = crate::mcp::types::PlayerId::parse(player.trim()).map_err(|_| format!("'{player}' is not a player id"))?.to_string();
    let types = crate::game_state::GAME_STATE.read().map(|g| g.struct_types.clone()).unwrap_or_default();
    if types.is_empty() {
        return Err("Struct types are not known yet. Try again in a moment.".into());
    }
    let rate = crate::hasher::tuner::measured_rate();
    crate::mcp::perception::with_snapshot(|s| build_preview(s, &types, &player, &struct_type, &ambit, slot, tip(), rate, secs_per_block()))
        .ok_or_else(|| "The galaxy is not read yet. Try again in a moment.".to_string())?
}

// ── A Behaviour from a simulator fleet ──────────────────────────────────────

#[derive(Debug, Clone, Deserialize)]
pub struct LayoutUnit {
    #[serde(rename = "type")]
    pub type_id: u64,
    pub ambit: String,
}

/// The base Behaviour with its fleet rows replaced by the simulator's fleet
/// (the Command Ship first, then the most numerous), its planet rows kept.
/// Validated; never saved here. Pure but for the type names it is given.
pub fn behaviour_from_layout(base: &crate::mcp::profile::Profile, units: &[LayoutUnit], names: &HashMap<u64, String>, id: &str, label: &str) -> Result<crate::mcp::profile::Profile, String> {
    let mut counts: BTreeMap<(String, String), usize> = BTreeMap::new();
    for u in units {
        let ambit = u.ambit.trim().to_ascii_lowercase();
        if !AMBITS.contains(&ambit.as_str()) {
            return Err(format!("'{}' is not an ambit", u.ambit));
        }
        let name = names.get(&u.type_id).ok_or_else(|| format!("Struct type {} is not known yet.", u.type_id))?;
        *counts.entry((ambit, name.clone())).or_insert(0) += 1;
    }
    if counts.is_empty() {
        return Err("That fleet has no ships.".into());
    }
    let mut fleet: Vec<crate::mcp::profile::LoadoutEntry> = counts
        .into_iter()
        .map(|((ambit, type_name), want)| crate::mcp::profile::LoadoutEntry { target: "fleet".into(), ambit, type_name, want })
        .collect();
    fleet.sort_by(|a, b| (!a.type_name.eq_ignore_ascii_case("Command Ship")).cmp(&!b.type_name.eq_ignore_ascii_case("Command Ship")).then(b.want.cmp(&a.want)).then(a.type_name.cmp(&b.type_name)));
    let mut p = base.clone();
    p.id = id.trim().to_string();
    p.label = label.trim().to_string();
    p.loadout = fleet.into_iter().chain(base.loadout.iter().filter(|e| e.target != "fleet").cloned()).collect();
    crate::mcp::profile::validate(&p)?;
    Ok(p)
}

/// One side's fleet out of a simulator battle code (simcode.js `decode`): each
/// unit's type id and ambit. `None` for a code the simulator would refuse.
pub fn battle_fleet(code: &str, side: u16) -> Option<Vec<LayoutUnit>> {
    use base64::Engine;
    crate::matrix::sim::decode_battle(code)?;
    let b = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(code.as_bytes()).ok()?;
    let seed = *b.get(4)? as usize;
    let mut i = 5 + seed;
    let count = *b.get(i)? as usize;
    i += 1;
    let mut out = Vec::new();
    for _ in 0..count {
        let v = ((*b.get(i)? as u16) << 8) | *b.get(i + 1)? as u16;
        i += 2;
        if v >> 15 == side {
            out.push(LayoutUnit { type_id: ((v >> 10) & 31) as u64, ambit: AMBITS[((v >> 8) & 3) as usize].to_string() });
        }
    }
    Some(out)
}

#[tauri::command]
pub async fn mcp_behaviour_from_layout(units: Option<Vec<LayoutUnit>>, battle: Option<String>, base: Option<String>, id: String, label: String) -> Result<Value, String> {
    let units = match (units, battle.as_deref().map(str::trim).filter(|b| !b.is_empty())) {
        (Some(u), _) => u,
        (None, Some(code)) => battle_fleet(code, 0).ok_or_else(|| "That battle code cannot be read.".to_string())?,
        (None, None) => return Err("Give a fleet or a battle code.".into()),
    };
    let base_id = base.filter(|b| !b.trim().is_empty()).unwrap_or_else(|| "raider".into());
    let list = crate::mcp::profile::list();
    let base = list.iter().find(|p| p.id == base_id).cloned().ok_or_else(|| format!("No Behaviour '{base_id}'."))?;
    if list.iter().any(|p| p.id == id.trim()) {
        return Err(format!("A Behaviour '{}' already exists. Choose another name.", id.trim()));
    }
    let names: HashMap<u64, String> = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.struct_types.values().map(|t| (t.id, t.name.clone())).collect())
        .unwrap_or_default();
    let p = behaviour_from_layout(&base, &units, &names, &id, &label)?;
    let pv = crate::mcp::profile::preview(&p, 8);
    Ok(json!({ "base": base.id, "profile": p, "preview": { "verdict": pv.verdict, "blind": pv.blind, "builds": pv.builds, "unknown_types": pv.unknown_types } }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quantiles_rise_and_match_the_war_done_range() {
        let q = proof_quantiles(400, 1000, 1001, 1.2e9, 5.28, &[0.05, 0.5, 0.95]);
        let (lo, hi) = crate::mcp::war::done_range(400, 1000, 1001, 1.2e9, 5.28).unwrap();
        assert_eq!(q[0], Some(lo));
        assert_eq!(q[2], Some(hi));
        assert!(q[0] <= q[1] && q[1] <= q[2]);
    }

    #[test]
    fn no_rate_no_estimate() {
        assert_eq!(proof_quantiles(400, 1000, 1001, 0.0, 5.28, &[0.5]), vec![None]);
        assert_eq!(proof_quantiles(0, 1000, 1001, 1e9, 5.28, &[0.5]), vec![None]);
    }

    #[test]
    fn an_armed_raid_by_an_enemy_measures_the_window_at_our_rate() {
        let v = race_reading("2-8840", Some("1-1"), Some(400), 1000, 1040, Some(("1-9".into(), Some("9-9".into()), false)), Some(1.2e9), 5.28);
        assert_eq!(v["status"], "armed");
        assert_eq!(v["age_blocks"], 40);
        assert_eq!(v["difficulty_now"], crate::mirror::rules::difficulty(40, 400));
        assert_eq!(v["proof_bits"], crate::mirror::rules::difficulty(40, 400) * 4);
        assert!(v["est_seconds_at_their_rate"].is_null());
        assert!(v["est_seconds_at_our_rate"].as_u64().is_some());
        assert_eq!(v["answer_basis"], "our_rate");
        let w = v["answer_window_seconds"].as_u64().unwrap();
        assert_eq!(v["blocks_left"].as_u64().unwrap(), (w as f64 / 5.28).ceil() as u64);
        assert!(w <= v["est_seconds_at_our_rate"].as_u64().unwrap());
    }

    #[test]
    fn our_own_raider_hashes_at_our_rate_and_starts_at_arrival() {
        let v = race_reading("2-8840", Some("1-1"), Some(80), 0, 2000, Some(("1-2".into(), None, true)), Some(1e8), 5.28);
        assert_eq!(v["status"], "arriving");
        assert!(v["age_blocks"].is_null() && v["difficulty_now"].is_null());
        assert_eq!(v["their_rate_hps"], 1e8);
        assert_eq!(v["est_seconds_at_their_rate"], v["est_seconds_at_our_rate"]);
        assert_eq!(v["answer_basis"], "their_rate");
    }

    #[test]
    fn nothing_measured_reads_null_not_zero() {
        let v = race_reading("2-8840", None, None, 0, 2000, None, None, 5.28);
        for k in ["est_seconds_at_our_rate", "answer_window_seconds", "blocks_left", "answer_basis", "raider"] {
            assert!(v[k].is_null(), "{k} should be null");
        }
    }

    // A small galaxy: our lead 1-2 (fleet 9-2, a land Tank and a space Starfighter) and their planet 2-50 of 1-5,
    // whose fleet 9-5 is home: a space Battleship (reaches land+water), a land Tank guarding their Command Ship,
    // an offline space Starfighter and a destroyed one.
    fn galaxy() -> (Snapshot, HashMap<String, crate::game_state::StructTypeInfo>) {
        use crate::game_state::StructTypeInfo as T;
        let ty = |id: u64, name: &str, prim: u64, dmg: u64| T {
            id, name: name.into(), category: Some("fleet".into()), primary_weapon_ambits: Some(prim), primary_weapon_damage: Some(dmg),
            primary_weapon_shots: Some(1), primary_weapon_guaranteed_shots: Some(1), primary_weapon_blockable: Some(true), primary_weapon_counterable: Some(true),
            counter_attack: Some(1), counter_attack_same_ambit: Some(1), max_health: Some(3.0), ..Default::default()
        };
        let mut types = HashMap::new();
        types.insert("1".into(), T { trigger_raid_defeat_by_destruction: Some(true), counter_attack_same_ambit: Some(2), ..ty(1, "Command Ship", 32, 2) });
        types.insert("5".into(), ty(5, "Starfighter", 16, 2));
        types.insert("11".into(), ty(11, "Tank", 4, 2));
        types.insert("3".into(), ty(3, "Battleship", 6, 2));
        let mut s = Snapshot { height: 100, ..Default::default() };
        let mut add = |id: &str, ty: &str, owner: &str, lt: &str, lid: &str, amb: &str, st: u64, protects: u64, hp: u64| {
            s.structs.insert(id.into(), StructRow { id: id.into(), type_id: ty.into(), owner: owner.into(), location_type: lt.into(), location_id: lid.into(), operating_ambit: amb.into(), slot: 0 });
            s.struct_attrs.insert(id.into(), [hp, st, 0, 0, 0, protects, 0]);
        };
        let on = status::BUILT | status::ONLINE | status::MATERIALIZED;
        add("5-1", "11", "1-2", "fleet", "9-2", "land", on, 0, 3);
        add("5-2", "5", "1-2", "fleet", "9-2", "space", on, 1, 3);
        add("5-10", "1", "1-5", "fleet", "9-5", "land", on, 0, 6);
        add("5-11", "11", "1-5", "fleet", "9-5", "land", on, 10, 3);
        add("5-12", "3", "1-5", "fleet", "9-5", "space", on, 0, 3);
        add("5-13", "5", "1-5", "fleet", "9-5", "space", status::BUILT, 0, 3);
        add("5-14", "5", "1-5", "fleet", "9-5", "space", on | status::DESTROYED, 0, 0);
        s.players.insert("1-2".into(), json!({ "fleetId": "9-2", "planetId": "2-20" }));
        s.players.insert("1-5".into(), json!({ "fleetId": "9-5", "planetId": "2-50" }));
        s.planets.insert("2-50".into(), json!({ "owner": "1-5" }));
        s.planets.insert("2-20".into(), json!({ "owner": "1-2" }));
        s.fleets.insert("9-5".into(), json!({ "owner": "1-5", "locationType": "planet", "locationId": "2-50" }));
        s.fleets.insert("9-2".into(), json!({ "owner": "1-2", "locationType": "planet", "locationId": "2-50" }));
        (s, types)
    }

    #[test]
    fn hits_us_counts_their_online_weapons_that_reach_our_ambits() {
        let (s, types) = galaxy();
        let v = hits_us(&s, "1-2", &["2-50".into(), "2-99".into()], &types);
        assert_eq!(v["lead_ambits"], json!(["space", "land"]));
        let row = &v["rows"][0];
        // The Battleship reaches our land Tank, their Tank reaches land; the offline and the destroyed Starfighters
        // do not fire; the Command Ship's local gun reaches its own land ambit.
        assert_eq!(row["hits"], 3);
        assert_eq!(row["by_ambit"]["land"], 3);
        assert!(row["by_ambit"].get("space").is_none());
        assert_eq!(row["fleet_home"], true);
        assert!(v["rows"][1]["hits"].is_null(), "an unread planet is absent, not 0");
    }

    #[test]
    fn the_guard_web_counts_block_counter_and_gaps() {
        let (s, types) = galaxy();
        let v = guard_web(&s, &["1-2".into()], Some("1-2"), &types);
        assert_eq!(v["totals"]["guards"], 1);
        assert_eq!(v["totals"]["counter"], 1);
        assert_eq!(v["edges"][0]["ward"], "5-1");
        assert_eq!(v["totals"]["unguarded"], 0, "5-1 is guarded and 5-2 guards");
        let v = guard_web(&s, &["1-5".into()], None, &types);
        assert_eq!(v["totals"]["block"], 1);
        assert_eq!(v["totals"]["unguarded"], 2, "the Battleship and the offline Starfighter");
    }

    #[test]
    fn in_reach_lists_what_the_weapon_hits_with_its_blockers_and_counters() {
        let (s, types) = galaxy();
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        let ids: Vec<&str> = v["targets"].as_array().unwrap().iter().map(|t| t["struct_id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["5-11", "5-10"], "land only, nearest kill first; the space ones are out of reach");
        assert_eq!(v["out_of_reach"], 2);
        let cmd = &v["targets"][1];
        assert_eq!(cmd["effect"], "cmd");
        assert_eq!(cmd["blocked_by"][0]["struct_id"], "5-11");
        // Through the Tank first (2 volleys), then the Command Ship (3).
        assert_eq!(cmd["shots_to_kill"], 5);
        // The guard counters first (Tank, land: 1); the untouched Command Ship's local gun counters land after (2).
        assert_eq!(cmd["fires_back"], 3);
        assert!(in_reach(&s, "2-50", "5-404", false, &types).is_err());
    }

    /// A1: a ready guard in the target's ambit takes the WHOLE volley; the
    /// target takes nothing and counters after (ResolveDefenders → resolveBlock).
    #[test]
    fn a_same_ambit_guard_takes_the_whole_volley() {
        let (s, types) = galaxy();
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        let cmd = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-10").unwrap();
        assert_eq!(cmd["blocker"]["struct_id"], "5-11");
        assert_eq!(cmd["lands_on"]["struct_id"], "5-11");
        assert_eq!(cmd["health_after"], 1, "the Tank 3 → 1; the Command Ship untouched");
        assert_eq!(cmd["expected_damage"], 0.0, "nothing lands on the target");
        assert_eq!(cmd["kill_chance"], 0.0);
        let whens: Vec<(&str, u64, &str)> = cmd["counters"].as_array().unwrap().iter().map(|c| (c["struct_id"].as_str().unwrap(), c["damage"].as_u64().unwrap(), c["when"].as_str().unwrap())).collect();
        assert_eq!(whens, vec![("5-11", 1, "before"), ("5-10", 2, "after")]);
        assert_eq!(cmd["attacker_after"], 0, "3 HP less 1 and 2: the Tank dies on this shot");
        assert_eq!(cmd["attacker_dies"], true);
        // An offline guard neither blocks nor counters.
        let mut s2 = s.clone();
        s2.struct_attrs.get_mut("5-11").unwrap()[1] = status::BUILT;
        let v = in_reach(&s2, "2-50", "5-1", false, &types).unwrap();
        let cmd = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-10").unwrap();
        assert!(cmd["blocker"].is_null());
        assert_eq!(cmd["lands_on"]["struct_id"], "5-10");
        assert_eq!(cmd["health_after"], 4);
    }

    /// A2: armour off the whole volley (at least 1), evasion by control, the
    /// Jamming Satellite on planetary structs, reach-only counters, cannons.
    #[test]
    fn the_odds_follow_the_chain_rules() {
        use crate::game_state::StructTypeInfo as T;
        let (mut s, mut types) = galaxy();
        // Their Tank is armoured (genesis AttackReduction 1); their Battleship jams guided 2/3.
        types.get_mut("11").unwrap().attack_reduction = Some(1);
        types.get_mut("3").unwrap().guided_defensive_success_rate_numerator = Some(2);
        types.get_mut("3").unwrap().guided_defensive_success_rate_denominator = Some(3);
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        let tank = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-11").unwrap();
        assert_eq!((tank["armour"].as_u64(), tank["damage"]["likely"].as_u64(), tank["health_after"].as_u64()), (Some(1), Some(1), Some(2)), "Tank 3 → 2");
        assert_eq!(tank["hit_chance"], 1.0);
        // A guided Starfighter shot at the jamming Battleship connects 1 in 3.
        types.get_mut("5").unwrap().primary_weapon_control = Some("guided".into());
        let v = in_reach(&s, "2-50", "5-2", false, &types).unwrap();
        let bs = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-12").unwrap();
        assert!((bs["hit_chance"].as_f64().unwrap() - 0.33).abs() < 0.01);
        assert_eq!(bs["evade_unit"], 0.67);
        // The Starfighter's attack run: 3 shots, 1 sure, 1/3 each, 1 damage.
        let mut sf = types["5"].clone();
        sf.secondary_weapon_shots = Some(3);
        sf.secondary_weapon_guaranteed_shots = Some(1);
        sf.secondary_weapon_shot_success_numerator = Some(1);
        sf.secondary_weapon_shot_success_denominator = Some(3);
        sf.secondary_weapon_damage = Some(1);
        sf.secondary_weapon_ambits = Some(16);
        sf.secondary_weapon_control = Some("unguided".into());
        let spread = volley_spread(&WeaponStats::from_type(&sf, true), 0);
        assert_eq!(spread.iter().map(|x| x.0).collect::<Vec<_>>(), vec![1, 2, 3]);
        assert!((spread[0].1 - 4.0 / 9.0).abs() < 1e-9 && (spread[2].1 - 1.0 / 9.0).abs() < 1e-9);
        assert_eq!(volley_spread(&WeaponStats::from_type(&sf, true), 1).iter().map(|x| x.0).collect::<Vec<_>>(), vec![1, 1, 2], "armour off the whole volley, at least 1");
        // A planetary struct of theirs on their own planet: the interceptors stop guided 1 in 3, and each cannon fires 1 back.
        types.insert("17".into(), T { id: 17, name: "Ore Bunker".into(), category: Some("planet".into()), max_health: Some(6.0), ..Default::default() });
        s.structs.insert("5-20".into(), StructRow { id: "5-20".into(), type_id: "17".into(), owner: "1-5".into(), location_type: "planet".into(), location_id: "2-50".into(), operating_ambit: "space".into(), slot: 0 });
        s.struct_attrs.insert("5-20".into(), [6, status::BUILT | status::ONLINE, 0, 0, 0, 0, 0]);
        let mut pa = [0u64; 16];
        let set = |pa: &mut [u64; 16], k: &str, v: u64| { let i = crate::mcp::perception::PLANET_ATTRS.iter().position(|n| *n == k).unwrap(); pa[i] = v; };
        set(&mut pa, "lowOrbitBallisticsInterceptorNetworkQuantity", 1);
        set(&mut pa, "lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator", 1);
        set(&mut pa, "lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator", 3);
        set(&mut pa, "defensiveCannonQuantity", 1);
        s.planet_attrs.insert("2-50".into(), pa);
        let v = in_reach(&s, "2-50", "5-2", false, &types).unwrap();
        let bunker = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-20").unwrap();
        assert!((bunker["hit_chance"].as_f64().unwrap() - 0.67).abs() < 0.01);
        assert_eq!(bunker["evade_jammed"], 0.33);
        assert_eq!(bunker["cannon"], 1);
        let bs = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-12").unwrap();
        assert!(bs["cannon"].is_null(), "a fleet target draws no cannon");
        assert_eq!(bs["evade_jammed"], 0.0, "the network guards planetary structs only");
    }

    /// Counters by reach only: a land SAM Launcher (reach air|space) guarding a
    /// land Command Ship does not counter a land attacker (CanCounterTargetAmbit).
    #[test]
    fn a_guard_counters_only_where_its_weapons_reach() {
        let (mut s, mut types) = galaxy();
        let mut sam = types["11"].clone();
        sam.id = 10;
        sam.name = "SAM Launcher".into();
        sam.primary_weapon_ambits = Some(8 | 16);
        types.insert("10".into(), sam);
        s.structs.get_mut("5-11").unwrap().type_id = "10".into();
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        let cmd = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-10").unwrap();
        assert!(cmd["counters"].as_array().unwrap().iter().all(|c| c["struct_id"] != "5-11"), "{}", cmd["counters"]);
        assert_eq!(cmd["blocker"]["struct_id"], "5-11", "it still blocks: blocking is the ambit, not the reach");
    }

    /// R10G: `isReachable`. A second visitor 9-7 queues behind our 9-2 (the head:
    /// no forward). From the back of the line only the fleet next to it is in
    /// reach; the planet's own side (fleet 9-5 on station) reaches the head only.
    #[test]
    fn r10g_reach_is_the_first_visitor_and_the_head_reaches_the_planet() {
        let (mut s, types) = galaxy();
        s.players.insert("1-7".into(), json!({ "fleetId": "9-7", "planetId": "2-70" }));
        s.fleets.insert("9-7".into(), json!({ "owner": "1-7", "locationType": "planet", "locationId": "2-50", "status": "away", "locationListForward": "9-2", "locationListBackward": "" }));
        s.fleets.get_mut("9-2").unwrap()["locationListForward"] = json!("");
        s.fleets.get_mut("9-2").unwrap()["locationListBackward"] = json!("9-7");
        s.structs.insert("5-30".into(), StructRow { id: "5-30".into(), type_id: "11".into(), owner: "1-7".into(), location_type: "fleet".into(), location_id: "9-7".into(), operating_ambit: "land".into(), slot: 0 });
        s.struct_attrs.insert("5-30".into(), [3, status::BUILT | status::ONLINE | status::MATERIALIZED, 0, 0, 0, 0, 0]);
        // Our head Tank still reaches their land structs on 2-50.
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        assert_eq!(v["reach_rule"], "head");
        assert_eq!(v["first_visitor"], json!(["9-2"]));
        let ids: Vec<&str> = v["targets"].as_array().unwrap().iter().map(|t| t["struct_id"].as_str().unwrap()).collect();
        assert!(ids.contains(&"5-10") && ids.contains(&"5-11") && ids.contains(&"5-30"), "{ids:?}");
        // 1-7's Tank at the back reaches only our fleet next to it: not the planet's side.
        let v = in_reach(&s, "2-50", "5-30", false, &types).unwrap();
        assert_eq!(v["reach_rule"], "neighbours");
        let ids: Vec<&str> = v["targets"].as_array().unwrap().iter().map(|t| t["struct_id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["5-1"]);
        assert_eq!(v["beyond_line"], 2, "their Command Ship and Tank are beyond the line");
        // Their Battleship, home on station, reaches the first visitor only: our Tank, never 1-7's.
        let v = in_reach(&s, "2-50", "5-12", false, &types).unwrap();
        assert_eq!(v["reach_rule"], "first_visitor");
        let ids: Vec<&str> = v["targets"].as_array().unwrap().iter().map(|t| t["struct_id"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["5-1"]);
        // The planet row's own pointer wins when the fleet there agrees.
        s.planets.get_mut("2-50").unwrap()["locationListStart"] = json!("9-7");
        assert_eq!(visitor_heads(&s, "2-50"), (vec!["9-7".to_string()], true));
    }

    /// R10G: owner-online rules. An offline owner's guards neither block nor
    /// counter, its interceptors and cannons stand down; an offline shooter's
    /// owner is refused in the chain's words.
    #[test]
    fn r10g_an_offline_owner_neither_guards_nor_fires_and_an_offline_shooter_is_refused() {
        let (mut s, types) = galaxy();
        let grid = |s: &mut Snapshot, id: &str, cap: u64, load: u64| {
            let mut g = [0u64; crate::mcp::perception::GRID_N];
            for (k, v) in [("capacity", cap), ("load", load), ("structsLoad", 0)] {
                g[crate::mcp::perception::GRID_ATTRS.iter().position(|n| *n == k).unwrap()] = v;
            }
            s.grid.insert(id.into(), g);
        };
        grid(&mut s, "1-5", 100, 500);
        grid(&mut s, "1-2", 1000, 10);
        let mut pa = [0u64; 16];
        let i = crate::mcp::perception::PLANET_ATTRS.iter().position(|n| *n == "defensiveCannonQuantity").unwrap();
        pa[i] = 2;
        s.planet_attrs.insert("2-50".into(), pa);
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        assert_eq!(v["owner_online"], false);
        assert!(v["cannon_fires_back"].is_null(), "the cannons do not fire on power the owner lacks");
        assert_eq!(v["ready"], true);
        let cmd = v["targets"].as_array().unwrap().iter().find(|t| t["struct_id"] == "5-10").unwrap();
        assert!(cmd["blocker"].is_null(), "an offline owner's Tank does not block");
        assert!(cmd["counters"].as_array().unwrap().is_empty(), "nor counter, nor the Command Ship after: {}", cmd["counters"]);
        grid(&mut s, "1-2", 10, 1000);
        let v = in_reach(&s, "2-50", "5-1", false, &types).unwrap();
        assert_eq!(v["ready"], false);
        assert_eq!(v["refusal"], "player (1-2) is offline due to power");
    }

    #[test]
    fn a_build_preview_names_what_the_chain_checks() {
        use crate::game_state::StructTypeInfo as T;
        let (mut s, mut types) = galaxy();
        types.insert("14".into(), T { id: 14, name: "Ore Extractor".into(), category: Some("planet".into()), possible_ambit: Some(6), build_charge: Some(2), build_draw: Some(500_000), passive_draw: Some(500_000.0), build_difficulty: 10, ..Default::default() });
        types.insert("16".into(), T { id: 16, name: "Orbital Shield Generator".into(), category: Some("planet".into()), possible_ambit: Some(16), build_charge: Some(1), build_draw: Some(200_000), passive_draw: Some(200_000.0), build_difficulty: 720, planetary_shield_contribution: Some(25), ..Default::default() });
        s.planets.insert("2-20".into(), json!({ "owner": "1-2", "spaceSlots": "4", "landSlots": "4" }));
        s.fleets.insert("9-2".into(), json!({ "owner": "1-2", "locationType": "planet", "locationId": "2-20", "status": "onStation", "commandStruct": "5-1", "landSlots": "4", "spaceSlots": "4" }));
        let grid = |s: &mut Snapshot, id: &str, vals: &[(&str, u64)]| {
            let mut g = [0u64; crate::mcp::perception::GRID_N];
            for (k, v) in vals { g[crate::mcp::perception::GRID_ATTRS.iter().position(|n| n == k).unwrap()] = *v; }
            s.grid.insert(id.into(), g);
        };
        grid(&mut s, "1-2", &[("capacity", 1_000_000), ("load", 0), ("structsLoad", 300_000), ("lastAction", 95)]);
        let v = build_preview(&s, &types, "1-2", "orbital shield generator", "space", None, 100, Some(1e9), 5.0).unwrap();
        assert_eq!(v["ok"], true, "{}", v["refusals"]);
        assert_eq!((v["draw_mw"].as_u64(), v["spare_mw"].as_i64()), (Some(200_000), Some(700_000)));
        assert_eq!(v["slot"], 0);
        assert!(v["build_limit"].is_null());
        assert_eq!(v["shield"], 25);
        assert!(v["proof"]["seconds_range"].is_array());
        // Over power, a second extractor, an occupied slot, and a short battery — in the chain's words.
        grid(&mut s, "1-2", &[("capacity", 1_000_000), ("load", 0), ("structsLoad", 900_000), ("lastAction", 100)]);
        s.structs.insert("5-30".into(), StructRow { id: "5-30".into(), type_id: "14".into(), owner: "1-2".into(), location_type: "planet".into(), location_id: "2-20".into(), operating_ambit: "land".into(), slot: 0 });
        s.struct_attrs.insert("5-30".into(), [6, status::BUILT | status::ONLINE, 0, 0, 0, 0, 0]);
        let v = build_preview(&s, &types, "1-2", "Ore Extractor", "land", Some(0), 100, None, 5.0).unwrap();
        let codes: Vec<&str> = v["refusals"].as_array().unwrap().iter().map(|r| r["code"].as_str().unwrap()).collect();
        assert_eq!(codes, vec!["capacity_exceeded", "insufficient_charge", "capacity_exceeded", "slot_occupied"]);
        assert_eq!(v["refusals"][0]["words"], "player (1-2) cannot handle new load requirements (required: 1, available: 1)");
        assert!(v["proof"].is_null(), "no rate, no time");
        // The Command Ship offline: no planet build.
        s.struct_attrs.get_mut("5-1").unwrap()[1] = status::BUILT;
        let v = build_preview(&s, &types, "1-2", "Orbital Shield Generator", "space", None, 100, None, 5.0).unwrap();
        assert!(v["refusals"].as_array().unwrap().iter().any(|r| r["words"] == "fleet (9-2) needs an online command struct before deploy"));
        assert!(build_preview(&s, &types, "1-2", "Nope", "space", None, 100, None, 5.0).is_err());
    }

    #[test]
    fn a_battle_code_yields_the_players_fleet() {
        use base64::Engine;
        // version 1, hard/6 s, charges 3/3, seed "s", 3 units: player CMD (type 1) land, player Starfighter (5) space,
        // computer Tank (11) land.
        let unit = |side: u16, t: u16, ambit: u16, slot: u16| { let v = (side << 15) | (t << 10) | (ambit << 8) | (slot << 6); [(v >> 8) as u8, (v & 0xff) as u8] };
        let mut b = vec![1u8, 2 | (1 << 2), 3, 3, 1, b's', 3];
        for u in [unit(0, 1, 2, 0), unit(0, 5, 0, 1), unit(1, 11, 2, 0)] { b.extend(u); }
        let code = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&b);
        let f = battle_fleet(&code, 0).unwrap();
        assert_eq!(f.iter().map(|u| (u.type_id, u.ambit.as_str())).collect::<Vec<_>>(), vec![(1, "land"), (5, "space")]);
        assert_eq!(battle_fleet(&code, 1).unwrap().len(), 1);
        assert!(battle_fleet("not-a-code!", 0).is_none());
    }

    fn raider() -> crate::mcp::profile::Profile {
        crate::mcp::profile::BUILTIN.iter().find(|p| p.id == "raider").cloned().unwrap()
    }

    #[test]
    fn a_sim_fleet_becomes_a_fleet_loadout_with_the_planet_rows_kept() {
        let names: HashMap<u64, String> = [(1, "Command Ship".to_string()), (5, "Starfighter".to_string()), (11, "Tank".to_string())].into_iter().collect();
        let units = vec![
            LayoutUnit { type_id: 5, ambit: "space".into() },
            LayoutUnit { type_id: 11, ambit: "land".into() },
            LayoutUnit { type_id: 5, ambit: "space".into() },
            LayoutUnit { type_id: 1, ambit: "land".into() },
        ];
        let p = behaviour_from_layout(&raider(), &units, &names, "sim-1", "From the sim").unwrap();
        assert_eq!(p.id, "sim-1");
        assert_eq!(p.loadout[0].type_name, "Command Ship");
        assert_eq!((p.loadout[1].type_name.as_str(), p.loadout[1].want), ("Starfighter", 2));
        assert!(p.loadout.iter().any(|e| e.target == "planet"));
        assert!(p.loadout.iter().filter(|e| e.target == "fleet").all(|e| e.type_name != "Mobile Artillery"));
    }

    #[test]
    fn a_sim_fleet_past_the_chain_slots_is_refused() {
        let names: HashMap<u64, String> = [(11, "Tank".to_string())].into_iter().collect();
        let units: Vec<LayoutUnit> = (0..9).map(|_| LayoutUnit { type_id: 11, ambit: "land".into() }).collect();
        assert!(behaviour_from_layout(&raider(), &units, &names, "sim-2", "Too many").is_err());
        assert!(behaviour_from_layout(&raider(), &[LayoutUnit { type_id: 99, ambit: "land".into() }], &names, "sim-3", "x").is_err());
    }
}
