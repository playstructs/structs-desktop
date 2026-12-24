//! R2 (app round 5): reads for facts the rebuilt Console rooms could not show
//! because no command served them.
//!
//! * `mcp_token_holders(guildId)` — who holds a guild's token (the bank's
//!   `denom_owners` of `uguild.<id>`), each holder named by its registered
//!   signing address or its vault (derived, as Send's lookup does), with the
//!   holder's guild and our stance on it.
//! * [`device_meta`] — `mcp_devices`' last-used time and a plain label from
//!   the guild's own record of each address (`/api/player-address/player/{id}`).
//!   The label is a kind of device (PHONE, TABLET, COMPUTER, BROWSER), never a
//!   product name. The guild keeps only the last moment, so there is no
//!   activity series.
//! * `mcp_alpha_days(player?, days?)` — Alpha in and out a day from the
//!   rollup (365 days) and, for the slots it has not written yet, the record.
//! * `mcp_proof_worth(extra?)` — what each queued proof pays (a mine 1 ore, a
//!   refine 1 Alpha, a raid the victim's stored ore) and whether the owner is
//!   dark (draws more than it has, so the chain refuses its acts).
//! * `mcp_guild_raiders(guild)` — their raiders on us by name: raids, landed,
//!   ore taken, from the record.
//!
//! An absent reading is absent (`null`), never a zero.

use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};

use crate::hasher::types::{now_millis, TaskRegistry};
use crate::mcp::rollup::{self, Fact, SLOT_MS};

/// Who a name is: `None` when only the id is known.
fn known_name(id: &str) -> Option<String> {
    let n = crate::mcp::feed::name_of(id);
    (!n.is_empty() && n != id).then_some(n)
}

fn guild_named(id: &str) -> Option<String> {
    crate::guild_directory::guild_name(id).filter(|n| !n.trim().is_empty())
}

fn own_guild() -> Option<String> {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()).filter(|g| !g.is_empty())
}

/// Our stance on a guild, in the Console's words (`S.guildStanding`):
/// `yours` · `rival` · `partner` · `ally` · `none`.
pub fn stance_in(lists: &crate::mcp::combat_lists::CombatLists, own: Option<&str>, guild: &str) -> &'static str {
    use crate::mcp::combat_lists::AllyKind;
    if own == Some(guild) {
        return "yours";
    }
    if lists.rival_guilds.iter().any(|r| r.guild_id == guild) {
        return "rival";
    }
    match lists.allies.iter().find(|a| a.guild_id == guild) {
        Some(a) if a.kind == AllyKind::Partner => "partner",
        Some(_) => "ally",
        None => "none",
    }
}

fn guild_of_player(pid: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| {
        s.player_row(pid).and_then(|r| r.get("guildId").or_else(|| r.get("guild_id"))).and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from)
    })
    .flatten()
}

// ── 1. Token holders ─────────────────────────────────────────────────────────

/// Every owner id this app knows (the galaxy directory, the roster, the guilds).
async fn known_owners() -> Vec<String> {
    let mut out: Vec<String> = crate::matrix::directory::all().into_iter().map(|(id, _)| id).collect();
    out.extend(crate::mcp::roster_cache::all_rows().into_iter().map(|r| r.player_id));
    if let Ok(gs) = crate::guild_directory::guild_listings().await {
        out.extend(gs.into_iter().map(|g| g.id));
    }
    out.sort();
    out.dedup();
    out
}

/// How one holding address resolved.
#[derive(Clone, Debug, PartialEq)]
pub enum Holder {
    /// A player or guild, through its vault or a registered signing key.
    Owner { id: String, via: &'static str },
    /// Nobody this app knows.
    Address,
}

/// One holder row, ready to answer. Pure.
pub fn holder_rows(held: &[(String, u128)], resolved: &HashMap<String, Holder>, guild: &str) -> (Vec<Value>, u128) {
    // A player holding through both a vault and a key is one holder.
    let mut by_owner: BTreeMap<String, (u128, BTreeSet<&'static str>, usize)> = BTreeMap::new();
    let mut loose: Vec<(String, u128)> = Vec::new();
    let mut total: u128 = 0;
    for (addr, amt) in held {
        total += amt;
        match resolved.get(addr) {
            Some(Holder::Owner { id, via }) => {
                let e = by_owner.entry(id.clone()).or_insert((0, BTreeSet::new(), 0));
                e.0 += amt;
                e.1.insert(via);
                e.2 += 1;
            }
            _ => loose.push((addr.clone(), *amt)),
        }
    }
    let mut rows: Vec<Value> = by_owner
        .into_iter()
        .map(|(id, (amt, via, _))| {
            let kind = if id.starts_with("0-") { "guild" } else { "player" };
            json!({
                "kind": kind,
                "id": id,
                "treasury": id == guild,
                "amount": amt.to_string(),
                "via": via.into_iter().collect::<Vec<_>>(),
            })
        })
        .collect();
    // `known`: false when the address could not be asked about (it may still be a player's).
    rows.extend(loose.into_iter().map(|(addr, amt)| {
        let known = resolved.contains_key(&addr);
        json!({ "kind": "address", "address": addr, "amount": amt.to_string(), "known": known })
    }));
    rows.sort_by(|a, b| {
        let n = |v: &Value| v["amount"].as_str().and_then(|s| s.parse::<u128>().ok()).unwrap_or(0);
        n(b).cmp(&n(a))
    });
    (rows, total)
}

static HOLDERS: LazyLock<Mutex<HashMap<String, (f64, Value)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
const HOLDERS_TTL_MS: f64 = 60_000.0;
/// The most unknown addresses asked of the chain one by one (largest first).
const KEY_LOOKUPS: usize = 40;

/// `mcp_token_holders({guildId})` → `{guild_id, denom, holders:[{kind, id?,
/// address?, name, treasury, amount (base units, string), share, guild_id,
/// guild_name, stance, member}], total, truncated, unresolved}`.
#[tauri::command]
pub async fn mcp_token_holders(guild_id: String) -> Result<Value, String> {
    let guild = guild_id.trim().to_string();
    crate::mcp::types::GuildId::parse(&guild).map_err(|_| format!("'{guild}' is not a guild id"))?;
    let now = now_millis();
    if let Some((at, v)) = HOLDERS.lock().ok().and_then(|c| c.get(&guild).cloned()) {
        if now - at < HOLDERS_TTL_MS {
            return Ok(v);
        }
    }
    let denom = format!("uguild.{guild}");
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let (owners, truncated) = client.denom_owners(&denom, 5).await.map_err(|e| format!("could not read who holds {denom}: {e}"))?;
    // The bank's amounts are whole base units; f64 holds them exactly below 2^53.
    let held: Vec<(String, u128)> = owners.into_iter().filter(|(_, a)| *a > 0.0).map(|(a, n)| (a, n.round() as u128)).collect();
    // Vaults first: derived from every owner we know, compared, no chain call.
    let vaults: HashMap<String, String> = known_owners().await.into_iter().filter_map(|o| crate::mcp::recipient::vault_address(&o).map(|a| (a, o))).collect();
    let mut resolved: HashMap<String, Holder> = HashMap::new();
    let mut unknown: Vec<&(String, u128)> = Vec::new();
    for h in &held {
        match vaults.get(&h.0) {
            Some(o) => {
                resolved.insert(h.0.clone(), Holder::Owner { id: o.clone(), via: "vault" });
            }
            None => unknown.push(h),
        }
    }
    unknown.sort_by(|a, b| b.1.cmp(&a.1));
    let asks = unknown.iter().take(KEY_LOOKUPS).map(|(addr, _)| {
        let client = &client;
        async move { (addr.clone(), client.address_player(addr).await) }
    });
    let mut unresolved = unknown.len().saturating_sub(KEY_LOOKUPS);
    for (addr, r) in futures_util::future::join_all(asks).await {
        match r {
            Ok(Some(pid)) => {
                resolved.insert(addr, Holder::Owner { id: pid, via: "key" });
            }
            Ok(None) => {
                resolved.insert(addr, Holder::Address);
            }
            // The chain's definite "no such address": nobody registered it (an answer, not a failure).
            Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => {
                resolved.insert(addr, Holder::Address);
            }
            Err(_) => unresolved += 1,
        }
    }
    let (mut rows, total) = holder_rows(&held, &resolved, &guild);
    let lists = crate::mcp::combat_lists::get();
    let own = own_guild();
    for r in rows.iter_mut() {
        let amt: u128 = r["amount"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0);
        r["share"] = if total > 0 { json!((amt as f64) / (total as f64)) } else { Value::Null };
        let id = r["id"].as_str().map(String::from);
        let (name, their_guild) = match (r["kind"].as_str(), id.as_deref()) {
            (Some("player"), Some(p)) => (known_name(p), guild_of_player(p)),
            (Some("guild"), Some(g)) => (guild_named(g), Some(g.to_string())),
            _ => (None, None),
        };
        r["name"] = json!(name);
        r["guild_id"] = json!(their_guild);
        r["guild_name"] = json!(their_guild.as_deref().and_then(guild_named));
        r["stance"] = json!(their_guild.as_deref().map(|g| stance_in(&lists, own.as_deref(), g)));
        // Absent when the player's guild is not read (never "left").
        r["member"] = match (r["kind"].as_str(), their_guild.as_deref()) {
            (Some("player"), Some(g)) => json!(g == guild),
            _ => Value::Null,
        };
    }
    let v = json!({
        "ok": true,
        "guild_id": guild,
        "denom": denom,
        "holders": rows,
        "total": total.to_string(),
        "truncated": truncated,
        "unresolved": unresolved,
        "read_ms": now,
    });
    if let Ok(mut c) = HOLDERS.lock() {
        c.insert(guild, (now, v.clone()));
    }
    Ok(v)
}

// ── 2. Devices: last used and a plain label ──────────────────────────────────

/// A kind of device from a browser's own description, in plain words: PHONE,
/// TABLET, COMPUTER, else BROWSER for any browser at all. Never a product name.
pub fn device_label(ua: &str) -> Option<&'static str> {
    let u = ua.trim();
    if u.is_empty() {
        return None;
    }
    let has = |s: &str| u.contains(s);
    if has("iPad") || has("Tablet") || (has("Android") && !has("Mobile")) {
        return Some("TABLET");
    }
    if has("iPhone") || has("iPod") || has("Mobile") || has("Android") {
        return Some("PHONE");
    }
    if has("Macintosh") || has("Mac OS X") || has("Windows") || has("X11") || has("Linux") || has("CrOS") {
        return Some("COMPUTER");
    }
    if has("Mozilla/") || has("AppleWebKit") {
        return Some("BROWSER");
    }
    None
}

/// address → (label, last used ms), from the guild's own record of the
/// player's addresses. Only the signed-in player's own list can be read.
pub async fn device_meta(player: &str) -> Result<HashMap<String, (Option<&'static str>, Option<f64>)>, String> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let path = format!("/api/player-address/player/{}", player.trim());
    let env = tokio::time::timeout(std::time::Duration::from_secs(8), client.guild.send_authed(reqwest::Method::GET, &path, None))
        .await
        .map_err(|_| "the guild took too long to answer".to_string())??;
    Ok(device_meta_of(env.get("data").unwrap_or(&Value::Null)))
}

/// Pure: the guild's rows as `address → (label, last used ms)`. The rows'
/// `ip` is never read.
pub fn device_meta_of(data: &Value) -> HashMap<String, (Option<&'static str>, Option<f64>)> {
    let mut out = HashMap::new();
    for r in data.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        let Some(addr) = r.get("address").and_then(Value::as_str).filter(|a| !a.is_empty()) else { continue };
        let label = r.get("user_agent").and_then(Value::as_str).and_then(device_label);
        let last = r.get("block_time").and_then(Value::as_str).and_then(crate::mcp::raid_view::parse_guild_time);
        out.insert(addr.to_string(), (label, last));
    }
    out
}

// ── 3. Alpha in and out a day ────────────────────────────────────────────────

const DAY_MS: i64 = rollup::DAY_MS;

/// Pure: per UTC day from `first_day` for `n` days, Alpha in (refined +
/// received from others) and out (infused + sent to others), summed over the
/// slots that hold a value. A day with no such slot is `null`; one with some
/// is `partial`.
pub fn alpha_day_rows(rows: &BTreeMap<i64, BTreeMap<String, f64>>, present: &BTreeSet<i64>, first_day: i64, n: i64, now_ms: f64) -> Vec<Value> {
    let g = |m: Option<&BTreeMap<String, f64>>, k: &str| m.and_then(|m| m.get(k)).copied().unwrap_or(0.0);
    (0..n)
        .map(|i| {
            let day = first_day + i * DAY_MS;
            let slots: Vec<i64> = (0..4).map(|k| day + k * SLOT_MS).filter(|s| (*s as f64) <= now_ms).collect();
            let have: Vec<i64> = slots.iter().copied().filter(|s| present.contains(s)).collect();
            let (mut inn, mut out) = (0.0, 0.0);
            for s in &have {
                let m = rows.get(s);
                inn += g(m, "alpha_refined") + g(m, "alpha_in");
                out += g(m, "alpha_infused") + g(m, "alpha_out");
            }
            let known = !have.is_empty();
            json!({
                "day": rollup::day_of(day),
                "start_ms": day,
                "in_ualpha": if known { json!(inn.round()) } else { Value::Null },
                "out_ualpha": if known { json!(out.round()) } else { Value::Null },
                "partial": known && have.len() < slots.len(),
            })
        })
        .collect()
}

/// `mcp_alpha_days({player?, days?})` → `{player, days, unit: "ualpha",
/// first_record_ms, rows: [{day, start_ms, in_ualpha|null, out_ualpha|null,
/// partial}]}`. Kept for the players of this install (the primary, its
/// replicants and founders) only.
#[tauri::command]
pub async fn mcp_alpha_days(player: Option<String>, days: Option<u32>) -> Result<Value, String> {
    let n = days.unwrap_or(14).clamp(1, 30) as i64;
    let now = now_millis();
    // The context holds non-Send lookups: only its plain answers cross the await.
    let (primary, team) = {
        let ctx = crate::mcp::viz::Ctx::live(now);
        (ctx.primary.clone(), ctx.team.clone())
    };
    let pid = match player.as_deref().map(str::trim).filter(|p| !p.is_empty() && *p != "primary") {
        Some(p) => p.to_string(),
        None => primary.ok_or("no player signed in")?,
    };
    crate::mcp::types::PlayerId::parse(&pid).map_err(|_| format!("'{pid}' is not a player id"))?;
    if !team.contains(&pid) {
        return Err(format!("days are kept for your own players; {pid} is not one"));
    }
    tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let conn = crate::mcp::telemetry::read_conn()?;
        let today = (now as i64).div_euclid(DAY_MS) * DAY_MS;
        let first_day = today - (n - 1) * DAY_MS;
        let end = today + DAY_MS;
        let written = rollup::written_slots(&conn, first_day, end)?;
        let mut rows = rollup::read_owner_slots(&conn, std::slice::from_ref(&pid), first_day, end)?;
        let mut present: BTreeSet<i64> = written.keys().copied().collect();
        // Slots the rollup has not written that the record still covers.
        let lk = rollup::Lookups::live();
        let ours = rollup::Ours { team };
        let mut s = first_day;
        while (s as f64) <= now {
            if !written.contains_key(&s) {
                let to = ((s + SLOT_MS) as f64).min(now + 1.0);
                if !rollup::covered_minutes(&conn, s as f64, to)?.is_empty() {
                    present.insert(s);
                    let frames = rollup::read_frames(&conn, s as f64, to, Some(std::slice::from_ref(&pid)))?;
                    let facts: Vec<Fact> = frames.iter().flat_map(|f| rollup::facts_of(f, &lk)).collect();
                    let slot = rollup::rows_of(&facts, &[], &ours, &lk);
                    let m = rows.entry(s).or_default();
                    for (k, v) in slot.owners.get(&pid).cloned().unwrap_or_default() {
                        *m.entry(k.to_string()).or_insert(0.0) += v;
                    }
                }
            }
            s += SLOT_MS;
        }
        Ok(json!({
            "ok": true,
            "player": pid,
            "days": n,
            "unit": "ualpha",
            "first_record_ms": rollup::first_slot(&conn)?,
            "rows": alpha_day_rows(&rows, &present, first_day, n, now),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── 4. What a proof pays, and whether its owner is dark ──────────────────────

/// Pure: the power rule. Dark when the draw (load + structs) is more than the
/// owner's capacity and its station share. `None` when a reading is missing.
pub fn dark_by(capacity: Option<u64>, share: Option<u64>, load: Option<u64>, structs_load: Option<u64>) -> Option<bool> {
    let have = i128::from(capacity?) + i128::from(share?);
    let draw = i128::from(load?) + i128::from(structs_load?);
    Some(draw > have)
}

/// Whether `pid` is dark by the snapshot, `None` when it cannot be read.
fn owner_dark(pid: &str) -> Option<bool> {
    crate::mcp::perception::with_snapshot(|s| {
        let station = s.player_row(pid).and_then(|r| r.get("substationId").or_else(|| r.get("substation_id"))).and_then(Value::as_str).filter(|v| !v.is_empty()).map(String::from);
        let share = match station {
            Some(st) => s.grid_value(&st, "connectionCapacity"),
            None => Some(0),
        };
        dark_by(s.grid_attr(pid, "capacity"), share, s.grid_attr(pid, "load"), s.grid_attr(pid, "structsLoad"))
    })
    .flatten()
}

/// A proof as the worth read needs it.
#[derive(Clone, Debug, Default, serde::Deserialize)]
pub struct ProofKey {
    #[serde(alias = "task_id")]
    pub id: String,
    #[serde(default)]
    pub task_type: Option<String>,
    #[serde(default, alias = "planet_id")]
    pub target_id: Option<String>,
}

/// Pure: a proof's payoff from what is known about it.
/// * MINE — one daily step of the `of` that make 1 ore;
/// * REFINE — one of the `of` that turn 1 ore into 1 Alpha; nothing while the owner
///   stores none (`hasStoredOre` is checked at completion);
/// * RAID — the victim's stored ore;
/// * BUILD — the struct.
pub fn payoff(task_type: &str, owner_ore: Option<u64>, victim_ore: Option<u64>, struct_type: Option<&str>) -> Value {
    use crate::hasher::work;
    match task_type.to_ascii_uppercase().as_str() {
        "MINE" => json!({ "of": work::DEFAULT_MINE_STEPS, "gives": "ore", "worth_ualpha": 1_000_000 / work::DEFAULT_MINE_STEPS }),
        "REFINE" => match owner_ore {
            Some(0) => json!({ "worth_ualpha": 0, "no_ore": true }),
            _ => json!({ "of": work::DEFAULT_REFINE_STEPS, "gives": "alpha", "worth_ualpha": 1_000_000 / work::DEFAULT_REFINE_STEPS }),
        },
        "RAID" => match victim_ore {
            Some(o) => json!({ "prize_ore": o, "worth_ualpha": (o as u128) * 1_000_000 }),
            None => json!({ "prize_ore": Value::Null, "worth_ualpha": Value::Null }),
        },
        "BUILD" => json!({ "struct_type": struct_type }),
        _ => json!({}),
    }
}

fn worth_of(k: &ProofKey, tasks: &HashMap<String, (String, Option<String>)>) -> Value {
    let id = k.id.split(':').next().unwrap_or("").to_string();
    let (ty, target) = match (k.task_type.clone(), tasks.get(&k.id)) {
        (Some(t), _) => (t, k.target_id.clone()),
        (None, Some((t, tg))) => (t.clone(), tg.clone().or_else(|| k.target_id.clone())),
        (None, None) => (String::new(), k.target_id.clone()),
    };
    let up = ty.to_ascii_uppercase();
    let (struct_type, owner) = if up == "RAID" {
        let owner = crate::mcp::perception::with_snapshot(|s| s.fleet_row(&id).and_then(|r| r.get("owner")).and_then(Value::as_str).filter(|o| !o.is_empty()).map(String::from)).flatten();
        (None, owner)
    } else {
        let (t, _, o) = crate::mcp::feed::struct_facts(&id);
        (t, o.filter(|o| !o.is_empty()))
    };
    let planet = target.filter(|t| t.starts_with("2-"));
    let victim = if up == "RAID" {
        planet.as_deref().and_then(|p| crate::mcp::perception::with_snapshot(|s| s.planet_row(p).and_then(|r| r.get("owner")).and_then(Value::as_str).filter(|o| !o.is_empty()).map(String::from)).flatten())
    } else {
        None
    };
    let ore = |p: &str| crate::mcp::perception::with_snapshot(|s| s.grid_attr(p, "ore")).flatten();
    let owner_ore = owner.as_deref().and_then(ore);
    let victim_ore = victim.as_deref().and_then(ore);
    let mut pay = payoff(&up, owner_ore, victim_ore, struct_type.as_deref());
    let step = match up.as_str() { "MINE" => Some(crate::mcp::types::TaskType::Mine), "REFINE" => Some(crate::mcp::types::TaskType::Refine), _ => None };
    if let Some(s) = step.and_then(|k| crate::mcp::production::step_of(owner.as_deref()?, k)).filter(|_| pay.get("of").is_some()) {
        pay["step"] = json!(s.step);
    }
    json!({
        "task_type": if up.is_empty() { Value::Null } else { json!(up) },
        "owner": owner,
        "owner_name": owner.as_deref().and_then(known_name),
        "owner_dark": owner.as_deref().and_then(owner_dark),
        "victim": victim,
        "victim_name": victim.as_deref().and_then(known_name),
        "planet": planet,
        "payoff": pay,
    })
}

/// `mcp_proof_worth({extra?})` → `{proofs: {<task id>: {task_type, owner,
/// owner_name, owner_dark|null, victim?, payoff}}}` for every proof in the
/// engine's queue, plus any `extra` proofs named `{id, task_type, target_id}`
/// (a solved proof from the record).
#[tauri::command]
pub async fn mcp_proof_worth(registry: tauri::State<'_, Arc<TaskRegistry>>, extra: Option<Vec<ProofKey>>) -> Result<Value, String> {
    let mut keys: Vec<ProofKey> = Vec::new();
    let mut tasks: HashMap<String, (String, Option<String>)> = HashMap::new();
    for e in registry.tasks.iter() {
        let s = e.value().snapshot();
        let ty = s.task_type.clone().unwrap_or_default();
        let tg = s.target_id.clone().filter(|t| !t.is_empty());
        tasks.insert(s.object_id.clone(), (ty, tg));
        keys.push(ProofKey { id: s.object_id.clone(), task_type: None, target_id: None });
    }
    keys.extend(extra.unwrap_or_default().into_iter().filter(|k| !k.id.trim().is_empty()).take(50));
    let out: serde_json::Map<String, Value> = keys.iter().map(|k| (k.id.clone(), worth_of(k, &tasks))).collect();
    Ok(json!({ "ok": true, "proofs": out, "unit": "ualpha" }))
}

// ── 5. Their raiders on us ───────────────────────────────────────────────

/// One raider of theirs on us.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Raider {
    pub player_id: String,
    pub raids: u32,
    pub landed: u32,
    pub ore: f64,
    pub last_ms: f64,
}

/// Pure: per player of `their` guild, the raids on our players (by
/// outcome) and the ore they took, from the record's facts.
pub fn raiders_of(facts: &[Fact], team: &HashSet<String>, guild_of: &dyn Fn(&str) -> Option<String>, their: &str) -> Vec<Raider> {
    let mut by: BTreeMap<String, Raider> = BTreeMap::new();
    for f in facts {
        if !team.contains(&f.owner) {
            continue;
        }
        let Some(other) = f.other.as_deref().filter(|o| o.starts_with("1-")) else { continue };
        let g = f.other_guild.clone().or_else(|| guild_of(other));
        if g.as_deref() != Some(their) {
            continue;
        }
        let raid = f.metric.starts_with("raids_on_");
        let ore = f.metric == "ore_seized_out";
        if !raid && !ore {
            continue;
        }
        let r = by.entry(other.to_string()).or_insert_with(|| Raider { player_id: other.to_string(), ..Default::default() });
        if raid {
            r.raids += 1;
            if f.metric == "raids_on_landed" {
                r.landed += 1;
            }
        } else {
            r.ore += f.amount;
        }
        r.last_ms = r.last_ms.max(f.ts_ms);
    }
    let mut out: Vec<Raider> = by.into_values().collect();
    out.sort_by(|a, b| b.raids.cmp(&a.raids).then(b.ore.total_cmp(&a.ore)).then(a.player_id.cmp(&b.player_id)));
    out
}

/// `mcp_guild_raiders({guild})` → `{guild_id, from_ms, now_ms, raiders:
/// [{player_id, name, raids, landed, ore, last_ms}]}` over the last 14 days
/// the record still holds (it keeps seven; `from_ms` says where it starts).
#[tauri::command]
pub async fn mcp_guild_raiders(guild: String) -> Result<Value, String> {
    let guild = guild.trim().to_string();
    crate::mcp::types::GuildId::parse(&guild).map_err(|_| format!("'{guild}' is not a guild id"))?;
    let now = now_millis();
    let team: HashSet<String> = crate::mcp::viz::Ctx::live(now).team;
    tokio::task::spawn_blocking(move || -> Result<Value, String> {
        let conn = crate::mcp::telemetry::read_conn()?;
        let record_from: Option<f64> = conn.query_row("SELECT MIN(ts_ms) FROM grass_events", [], |r| r.get(0)).map_err(|e| e.to_string())?;
        let from = (now - 14.0 * DAY_MS as f64).max(record_from.unwrap_or(now));
        let owners: Vec<String> = team.iter().cloned().collect();
        let frames = rollup::read_frames(&conn, from, now + 1.0, Some(&owners))?;
        let lk = rollup::Lookups::live();
        let facts: Vec<Fact> = frames.iter().flat_map(|f| rollup::facts_of(f, &lk)).collect();
        let list = raiders_of(&facts, &team, lk.guild_of, &guild);
        Ok(json!({
            "ok": true,
            "guild_id": guild,
            "from_ms": if record_from.is_some() { json!(from) } else { Value::Null },
            "now_ms": now,
            "raiders": list.iter().map(|r| json!({
                "player_id": r.player_id,
                "name": known_name(&r.player_id),
                "raids": r.raids,
                "landed": r.landed,
                "ore": r.ore,
                "last_ms": r.last_ms,
            })).collect::<Vec<_>>(),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn holders_merge_an_owners_vault_and_key_and_keep_strangers_apart() {
        let held = vec![("v1".to_string(), 500u128), ("k1".to_string(), 100), ("t".to_string(), 9000), ("x".to_string(), 40)];
        let mut r = HashMap::new();
        r.insert("v1".to_string(), Holder::Owner { id: "1-7".into(), via: "vault" });
        r.insert("k1".to_string(), Holder::Owner { id: "1-7".into(), via: "key" });
        r.insert("t".to_string(), Holder::Owner { id: "0-1".into(), via: "vault" });
        r.insert("x".to_string(), Holder::Address);
        let (rows, total) = holder_rows(&held, &r, "0-1");
        assert_eq!(total, 9640);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0]["id"], "0-1");
        assert_eq!(rows[0]["treasury"], true);
        assert_eq!(rows[1]["id"], "1-7");
        assert_eq!(rows[1]["amount"], "600");
        assert_eq!(rows[1]["via"], json!(["key", "vault"]));
        assert_eq!(rows[2]["kind"], "address");
        assert_eq!(rows[2]["amount"], "40");
        assert_eq!(rows[2]["known"], true);
        let (rows, _) = holder_rows(&[("y".to_string(), 5u128)], &HashMap::new(), "0-1");
        assert_eq!(rows[0]["known"], false, "an address not asked about is not called outside the game");
    }

    #[test]
    fn stance_reads_the_lists_as_the_console_does() {
        use crate::mcp::combat_lists::{Ally, AllyKind, CombatLists, RivalGuild};
        let mut l = CombatLists::default();
        l.rival_guilds.push(RivalGuild { guild_id: "0-2".into(), label: None, since_ms: None });
        l.allies.push(Ally { guild_id: "0-3".into(), kind: AllyKind::Partner, since_ms: None });
        l.allies.push(Ally { guild_id: "0-4".into(), kind: AllyKind::Ally, since_ms: None });
        assert_eq!(stance_in(&l, Some("0-1"), "0-1"), "yours");
        assert_eq!(stance_in(&l, Some("0-1"), "0-2"), "rival");
        assert_eq!(stance_in(&l, Some("0-1"), "0-3"), "partner");
        assert_eq!(stance_in(&l, Some("0-1"), "0-4"), "ally");
        assert_eq!(stance_in(&l, Some("0-1"), "0-20"), "none");
    }

    #[test]
    fn a_device_is_a_kind_never_a_product() {
        assert_eq!(device_label("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"), Some("PHONE"));
        assert_eq!(device_label("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"), Some("PHONE"));
        assert_eq!(device_label("Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 Chrome/120 Safari/537.36"), Some("TABLET"));
        assert_eq!(device_label("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), Some("TABLET"));
        assert_eq!(device_label("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"), Some("COMPUTER"));
        assert_eq!(device_label("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"), Some("COMPUTER"));
        assert_eq!(device_label("Mozilla/5.0 (compatible)"), Some("BROWSER"));
        assert_eq!(device_label("curl/8"), None);
        assert_eq!(device_label(""), None);
    }

    #[test]
    fn device_rows_give_label_and_last_use_and_drop_the_ip() {
        let data = json!([
            { "address": "structs1a", "user_agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", "block_time": "2026-12-17 04:41:00+00", "ip": "10.0.0.1", "permissions": "1" },
            { "address": "structs1b", "user_agent": null, "block_time": null },
            { "address": "" }
        ]);
        let m = device_meta_of(&data);
        assert_eq!(m.len(), 2);
        let a = m["structs1a"];
        assert_eq!(a.0, Some("PHONE"));
        assert_eq!(a.1, Some(1_797_482_460_000.0));
        assert_eq!(m["structs1b"], (None, None));
    }

    #[test]
    fn alpha_days_are_null_where_nothing_was_heard_and_partial_where_some_was() {
        let day0 = 20_000 * DAY_MS;
        let mut rows: BTreeMap<i64, BTreeMap<String, f64>> = BTreeMap::new();
        let slot = |d: i64, k: i64| day0 + d * DAY_MS + k * SLOT_MS;
        rows.entry(slot(0, 0)).or_default().insert("alpha_refined".into(), 2e6);
        rows.entry(slot(0, 1)).or_default().insert("alpha_in".into(), 1e6);
        rows.entry(slot(0, 1)).or_default().insert("alpha_out".into(), 5e5);
        rows.entry(slot(0, 2)).or_default().insert("alpha_infused".into(), 25e4);
        let mut present: BTreeSet<i64> = (0..4).map(|k| slot(0, k)).collect();
        present.insert(slot(2, 0));
        let now = (slot(2, 3) + 1000) as f64;
        let d = alpha_day_rows(&rows, &present, day0, 3, now);
        assert_eq!(d[0]["in_ualpha"], 3e6);
        assert_eq!(d[0]["out_ualpha"], 75e4);
        assert_eq!(d[0]["partial"], false);
        assert!(d[1]["in_ualpha"].is_null(), "a day the app never heard is no reading, not zero");
        assert_eq!(d[2]["in_ualpha"], 0.0, "a written slot with nothing in it is a true zero");
        assert_eq!(d[2]["partial"], true);
    }

    #[test]
    fn payoff_follows_the_chain_rules() {
        assert_eq!(payoff("MINE", None, None, None)["of"], 3, "a day's step is a third of an ore");
        assert_eq!(payoff("refine", Some(4), None, None)["worth_ualpha"], 166_666);
        assert_eq!(payoff("REFINE", Some(0), None, None)["no_ore"], true);
        assert_eq!(payoff("RAID", None, Some(212), None)["prize_ore"], 212);
        assert!(payoff("RAID", None, None, None)["prize_ore"].is_null(), "an unread victim is no prize, not zero");
        assert_eq!(payoff("BUILD", None, None, Some("Starfighter"))["struct_type"], "Starfighter");
    }

    #[test]
    fn dark_is_the_power_rule_and_unknown_when_unread() {
        assert_eq!(dark_by(Some(100), Some(50), Some(100), Some(60)), Some(true));
        assert_eq!(dark_by(Some(100), Some(50), Some(100), Some(50)), Some(false));
        assert_eq!(dark_by(None, Some(50), Some(1), Some(1)), None);
    }

    fn fact(owner: &str, metric: &'static str, other: &str, amount: f64, ts: f64) -> Fact {
        Fact { ts_ms: ts, owner: owner.into(), guild: None, metric, amount, other: Some(other.into()), other_guild: None, planet: None, block: None }
    }

    #[test]
    fn raiders_are_counted_per_player_of_their_guild_on_our_players() {
        let team: HashSet<String> = ["1-194", "1-4219"].iter().map(|s| s.to_string()).collect();
        let g = |p: &str| -> Option<String> { Some(if p == "1-2207" || p == "1-3366" { "0-12".into() } else { "0-9".into() }) };
        let facts = vec![
            fact("1-194", "raids_on_landed", "1-2207", 1.0, 10.0),
            fact("1-194", "ore_seized_out", "1-2207", 120.0, 11.0),
            fact("1-4219", "raids_on_repelled", "1-2207", 1.0, 20.0),
            fact("1-4219", "raids_on_landed", "1-3366", 1.0, 30.0),
            fact("1-4219", "raids_on_landed", "1-1093", 1.0, 40.0), // another guild
            fact("1-999", "raids_on_landed", "1-2207", 1.0, 50.0),  // not ours
            fact("1-194", "raids_by_landed", "1-2207", 1.0, 60.0),  // ours on them
        ];
        let r = raiders_of(&facts, &team, &g, "0-12");
        assert_eq!(r.len(), 2);
        assert_eq!(r[0], Raider { player_id: "1-2207".into(), raids: 2, landed: 1, ore: 120.0, last_ms: 20.0 });
        assert_eq!(r[1].player_id, "1-3366");
        assert!(raiders_of(&facts, &team, &g, "0-120").is_empty(), "a guild id is matched whole");
    }
}
