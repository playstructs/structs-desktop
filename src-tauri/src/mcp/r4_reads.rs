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
//!   hit on a planet, each with its odds from the combat rules
//!   (`combat::simulate`: shots, evasion, armour, the interceptor net),
//!   shots to kill, what blocks it and what fires back.
//! * `mcp_behaviour_from_layout(units, base?, id, label)` — a Behaviour
//!   document whose fleet loadout is a simulator fleet, validated by the
//!   profile gate. It does not save: the Console saves it through the ticket.
//!
//! An absent reading is absent (`null`), never a zero.

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

use crate::mcp::combat::{self, DefenderThreat, DefenseProfile, InterceptorNet, WeaponStats};
use crate::mcp::perception::{status, Snapshot, StructRow};
use crate::mcp::tools::format::ambit_bit;

const AMBITS: [&str; 4] = ["space", "air", "land", "water"];

fn secs_per_block() -> f64 {
    crate::hasher::difficulty::ESTIMATED_BLOCK_TIME_MS / 1000.0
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

pub fn in_reach(s: &Snapshot, planet_id: &str, struct_id: &str, secondary: bool, types: &HashMap<String, crate::game_state::StructTypeInfo>) -> Result<Value, String> {
    let a = s.struct_row(struct_id).ok_or_else(|| format!("Struct {struct_id} is not in the reading."))?;
    let at = types.get(&a.type_id).ok_or_else(|| format!("Struct type {} is not known yet.", a.type_id))?;
    let abit = ambit_bit(&a.operating_ambit);
    let w: WeaponStats = WeaponStats::from_type(at, secondary).standing_in(abit);
    let weapon_name = if secondary { at.secondary_weapon.clone() } else { at.primary_weapon.clone() };
    let owner = s.planet_row(planet_id).map(|r| s_of(r, "owner").to_string()).filter(|o| !o.is_empty());
    // Every place on the planet: the planet, and each fleet there.
    let mut places: HashSet<String> = s.fleets_at(planet_id).into_iter().collect();
    places.insert(planet_id.to_string());
    let net = InterceptorNet {
        quantity: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkQuantity").unwrap_or(0) as u32,
        success_num: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator").unwrap_or(0),
        success_den: s.planet_attr(planet_id, "lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator").unwrap_or(0),
    };
    let p = if w.success_den == 0 { 0.0 } else { (w.success_num as f64 / w.success_den as f64).clamp(0.0, 1.0) };
    let guaranteed = w.guaranteed.min(w.shots);
    let expected_hits = guaranteed as f64 + w.shots.saturating_sub(guaranteed) as f64 * p;
    let threat = |r: &StructRow| -> Option<DefenderThreat> {
        let t = types.get(&r.type_id)?;
        let b = ambit_bit(&r.operating_ambit);
        let mask = WeaponStats::from_type(t, false).standing_in(b).ambits | WeaponStats::from_type(t, true).standing_in(b).ambits;
        Some(DefenderThreat { mask, ambit_bit: b, counter: t.counter_attack.unwrap_or(0), counter_same: t.counter_attack_same_ambit.unwrap_or(0) })
    };
    let mut targets = Vec::new();
    let mut out_of_reach = 0usize;
    let mut cands: Vec<&StructRow> = s.structs.values().filter(|r| places.contains(&r.location_id) && r.owner != a.owner && live(s, &r.id)).collect();
    cands.sort_by(|x, y| x.id.cmp(&y.id));
    for r in cands {
        let Some(t) = types.get(&r.type_id) else { continue };
        let tbit = ambit_bit(&r.operating_ambit);
        let hidden = s.struct_status(&r.id) & status::HIDDEN != 0;
        if w.ambits & tbit == 0 || (hidden && tbit != abit) {
            out_of_reach += 1;
            continue;
        }
        let hp = s.struct_attr(&r.id, "health").unwrap_or(0) as f64;
        let def = DefenseProfile::from_type(t);
        let sim = combat::simulate(&w, tbit, hp, &def, tbit == abit);
        let planetary = r.location_type == "planet";
        let factor = net.hit_factor(w.control, planetary);
        let reduction = if w.armour_piercing { 0 } else { def.reduction };
        let per = combat::after_reduction(expected_hits, w.damage, reduction) * (1.0 - sim.evade_chance) * factor;
        let idx = struct_index(&r.id).unwrap_or(0);
        let guards: Vec<&StructRow> = s.defenders_of(idx).iter().filter_map(|g| s.struct_row(g)).collect();
        let blockers: Vec<Value> = if w.blockable {
            guards.iter().filter(|g| g.operating_ambit == r.operating_ambit).map(|g| json!({ "struct_id": g.id, "type_name": type_name(types, g) })).collect()
        } else {
            Vec::new()
        };
        let back = if w.counterable {
            let mut th: Vec<DefenderThreat> = guards.iter().filter_map(|g| threat(g)).collect();
            th.extend(threat(r));
            combat::counter_risk(&th, abit)
        } else {
            0
        };
        let effect = if t.trigger_raid_defeat_by_destruction == Some(true) || t.name.eq_ignore_ascii_case("Command Ship") {
            Some("cmd")
        } else if t.name.to_ascii_lowercase().contains("defense cannon") {
            Some("cannon")
        } else if t.planetary_shield_contribution.unwrap_or(0) > 0 {
            Some("shield")
        } else {
            None
        };
        targets.push(json!({
            "struct_id": r.id, "owner": r.owner, "type_name": t.name, "ambit": r.operating_ambit,
            "health": s.struct_attr(&r.id, "health"), "max_health": t.max_health,
            "hidden": hidden,
            "evade": 1.0 - (1.0 - sim.evade_chance) * factor,
            "expected_damage": (per.min(hp) * 100.0).round() / 100.0,
            "min_damage": sim.min_damage, "max_damage": sim.max_damage,
            "shots_to_kill": (per > 0.0 && hp > 0.0).then(|| (hp / per).ceil() as u64),
            "kills_now": sim.kills_min,
            "blocked_by": blockers,
            "guards": guards.iter().map(|g| json!({ "struct_id": g.id, "type_name": type_name(types, g), "ambit": g.operating_ambit })).collect::<Vec<_>>(),
            "fires_back": back,
            "effect": effect,
            "shield_drop": t.planetary_shield_contribution.filter(|n| *n > 0),
        }));
    }
    targets.sort_by(|x, y| {
        let k = |v: &Value| v["shots_to_kill"].as_u64().unwrap_or(u64::MAX);
        k(x).cmp(&k(y)).then(x["struct_id"].as_str().cmp(&y["struct_id"].as_str()))
    });
    let cannons = s.planet_attr(planet_id, "defensiveCannonQuantity");
    Ok(json!({
        "planet_id": planet_id, "owner": owner, "struct_id": struct_id, "struct_type": at.name, "struct_ambit": a.operating_ambit,
        "weapon": if secondary { "secondary" } else { "primary" }, "weapon_name": weapon_name,
        "damage": w.damage, "shots": w.shots, "charge": w.charge, "control": w.control.as_str(),
        "reaches": AMBITS.iter().filter(|x| w.ambits & ambit_bit(x) != 0).collect::<Vec<_>>(),
        "cannons": cannons,
        "cannon_fires_back": cannons.filter(|n| *n > 0 && owner.as_deref() != Some(a.owner.as_str())),
        "targets": targets, "out_of_reach": out_of_reach,
        "height": s.height, "age_ms": s.age_ms(),
    }))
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
        assert_eq!(cmd["shots_to_kill"], 3);
        assert!(cmd["fires_back"].as_u64().unwrap() >= 2);
        assert!(in_reach(&s, "2-50", "5-404", false, &types).is_err());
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
