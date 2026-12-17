//! The ENERGY card (⌘K `ENERGY` / `POWER`): the whole power system boiled down
//! to one number, one bar and one button.
//!
//! The player sees HEADROOM — `(capacity + capacitySecondary) − (load +
//! structsLoad)`, the keeper's online rule — as "room for N structs" (or N
//! replicants, once the player runs any), and a
//! supply bar split three ways:
//!
//!   * OWN     — reactor infusions (the 96% the player keeps). The only power
//!               that can be passed on (`capacity − load`).
//!   * SHARED  — the connected substation's `connectionCapacity`.
//!   * RENTED  — open agreements. Their allocation is connected to the
//!               substation the player is on, so the player's slice arrives
//!               inside `connectionCapacity` and is split out of SHARED here.
//!
//! One button follows the state: More power (infuse, or rent the cheapest
//! alpha-priced offer and connect it), Share spare (a dynamic allocation into
//! the guild's, the player's or the crew's substation — or Sell: allocation →
//! own substation → provider), Back online (pause the least-needed structs,
//! Command Ship last, plus an infuse).
//!
//! "Keep me powered" is no longer a loop of its own (r24 B1): it is the
//! Infuse Order's room rule (`auto_infuse`, `target_builds`). [`config`] and
//! [`set_keep`] remain as a view of that rule for the card's switch and the
//! web board.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::loop_util::parse_f64 as num;

const MW_PER_KW: f64 = 1_000_000.0;
const UALPHA_PER_GRAM: f64 = 1_000_000.0;
/// One Ore Extractor's passive draw — the fallback "one build".
const FALLBACK_BUILD_MW: f64 = 500_000.0;
/// Seconds per block, for turning days into an agreement's block duration.
/// ONE block time for the whole app: the market's per-day prices
/// (`terminal::BLOCKS_PER_DAY`) are worked from the same constant, so an
/// offer's "per KW · day" is the same figure on every screen.
pub const BLOCK_SECS: f64 = crate::hasher::difficulty::ESTIMATED_BLOCK_TIME_MS / 1000.0;
const SLOW_TTL_MS: f64 = 60_000.0;

// ── Keep me powered = Infuse's room rule (r24 B1) ───────────────────────────

/// Infuse's room rule, seen the way the card's Keep-me-powered switch saw it:
/// the switch is Infuse's, the reserve is Infuse's, the target is the room
/// rule's (0 = Infuse puts in everything above the reserve).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct KeepPoweredConfig {
    pub enabled: bool,
    /// Hold at least this many builds of room (0 = no target).
    pub target_builds: u32,
    /// Never infuse the wallet below this many grams.
    pub reserve_grams: f64,
    pub interval_secs: u64,
}

impl Default for KeepPoweredConfig {
    fn default() -> Self {
        keep_view(&crate::mcp::auto_infuse::AutoInfuseConfig::default())
    }
}

/// The view of an Infuse config. Pure.
pub fn keep_view(c: &crate::mcp::auto_infuse::AutoInfuseConfig) -> KeepPoweredConfig {
    KeepPoweredConfig { enabled: c.enabled, target_builds: c.target_builds, reserve_grams: c.keep_grams as f64, interval_secs: c.interval_secs }
}

/// Infuse's room rule as the card sees it.
pub fn config() -> KeepPoweredConfig {
    keep_view(&crate::mcp::auto_infuse::get())
}

/// Write the card's view back into Infuse (its switch, target, reserve and
/// interval); returns the view as stored.
pub fn set_keep(cfg: KeepPoweredConfig) -> KeepPoweredConfig {
    let mut c = crate::mcp::auto_infuse::get();
    c.enabled = cfg.enabled;
    c.target_builds = cfg.target_builds;
    c.keep_grams = cfg.reserve_grams.max(0.0).ceil() as u64;
    c.interval_secs = cfg.interval_secs.max(60);
    crate::mcp::auto_infuse::set(c);
    config()
}

// ── Pure pieces (tested) ────────────────────────────────────────────────────

/// The four states the card's one button follows.
pub fn state_of(headroom_mw: f64, room: i64, spare_mw: f64) -> &'static str {
    if headroom_mw < 0.0 {
        "dark"
    } else if room < 2 {
        "thin"
    } else if spare_mw >= MW_PER_KW {
        "spare"
    } else {
        "healthy"
    }
}

/// Own power that can be passed on without thinning the player: what is
/// allocatable, never more than the headroom, less a margin of
/// `keep_builds` builds.
pub fn spare_of(capacity_mw: f64, load_mw: f64, headroom_mw: f64, build_mw: f64, keep_builds: f64) -> f64 {
    let allocatable = (capacity_mw - load_mw).max(0.0);
    (allocatable.min(headroom_mw) - keep_builds * build_mw).max(0.0)
}

/// Grams to infuse so the player keeps `need_mw` after the reactor's cut.
pub fn grams_for(need_mw: f64, commission: f64) -> f64 {
    let keep = (1.0 - commission).clamp(0.01, 1.0);
    ((need_mw / keep) / UALPHA_PER_GRAM * 100.0).ceil() / 100.0
}

/// "One build": the median passive draw of the struct types that draw.
fn build_mw() -> f64 {
    let mut d: Vec<f64> = crate::game_state::GAME_STATE
        .read()
        .map(|gs| gs.struct_types.values().filter_map(|t| t.passive_draw).filter(|d| *d > 0.0).collect())
        .unwrap_or_default();
    if d.is_empty() {
        return FALLBACK_BUILD_MW;
    }
    d.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    d[d.len() / 2]
}

/// What to switch off to get back online, least-needed first: fleet hulls,
/// then planetary structs, then production; the Command Ship never. Stops as
/// soon as the deficit is covered.
pub fn pause_plan(mut online: Vec<(String, String, f64, u8)>, deficit_mw: f64) -> Vec<Value> {
    online.retain(|(_, name, _, _)| !name.eq_ignore_ascii_case("command ship"));
    online.sort_by(|a, b| a.3.cmp(&b.3).then(b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal)));
    let mut freed = 0.0;
    let mut out = Vec::new();
    for (id, name, draw, _) in online {
        if freed >= deficit_mw {
            break;
        }
        freed += draw;
        out.push(json!({ "id": id, "name": name, "draw_mw": draw }));
    }
    out
}

fn pause_class(name: &str, location_type: &str) -> u8 {
    let n = name.to_ascii_lowercase();
    if n.contains("extractor") || n.contains("refinery") || n.contains("generator") || n.contains("plant") || n.contains("engine") {
        2
    } else if location_type.eq_ignore_ascii_case("fleet") {
        0
    } else {
        1
    }
}

// ── Slow reads, cached ──────────────────────────────────────────────────────

#[derive(Clone, Default)]
struct Slow {
    at: f64,
    guild: Option<crate::mcp::guild_power::GuildPower>,
    rented_mw: f64,
    rentals: Vec<Value>,
    selling: Vec<Value>,
    income_per_block: f64,
    /// Where Share spare can send power: guild · the player's own substation ·
    /// the crew's (where the replicants are), de-duplicated, each with what we
    /// already route there.
    destinations: Vec<Value>,
    /// The substation the primary is connected to, and how many share it —
    /// rented power lands THERE, so the player sees `rented ÷ connections`.
    /// (id, connections, the per-player share it pays = its connectionCapacity)
    my_sub: Option<(String, u64, f64)>,
    /// Our own provider, if we already sell: (provider id, its substation id,
    /// what we route into that substation = what is on offer).
    provider: Option<(String, String, f64)>,
    offers: Vec<Value>,
    /// A9: the primary's stake in the guild's reactor (ualpha); `None` when
    /// it could not be read (an absent infusion is a real 0).
    infused_ualpha: Option<f64>,
}
#[derive(Default)]
struct EnergyCache {
    context: [String; 4],
    reading: Slow,
    revision: u64,
}

impl EnergyCache {
    fn begin(&mut self, context: &[String; 4], fresh: bool, now: f64) -> Result<Slow, u64> {
        let age = now - self.reading.at;
        if !fresh && self.context == *context && self.reading.at > 0.0 && (0.0..SLOW_TTL_MS).contains(&age) {
            return Ok(self.reading.clone());
        }
        self.invalidate();
        self.context.clone_from(context);
        Err(self.revision)
    }

    fn invalidate(&mut self) {
        self.revision = self.revision.wrapping_add(1);
        self.reading.at = 0.0;
    }

    fn store(&mut self, revision: u64, reading: &Slow) {
        if self.revision == revision {
            self.reading = reading.clone();
        }
    }
}

static SLOW: LazyLock<Mutex<EnergyCache>> = LazyLock::new(|| Mutex::new(EnergyCache::default()));

pub(super) fn invalidate() {
    crate::mcp::power_outlook::changed();
    if let Ok(mut s) = SLOW.lock() {
        s.invalidate();
    }
}

/// A substation's connection count, its unrouted capacity (capacity − load)
/// and the share each connected player gets (its `connectionCapacity` — the
/// PLAYER's own gridAttributes.connectionCapacity reads 0; the share lives here).
async fn sub_stats(client: &CosmosClient, sub: &str) -> (u64, f64, f64) {
    client
        .infra_entity("substation", sub)
        .await
        .ok()
        .map(|v| {
            let g = |k: &str| num(v.pointer(&format!("/gridAttributes/{k}")));
            (
                g("connectionCount") as u64,
                crate::mcp::guild_power::substation_usable(g("capacity"), g("load")),
                g("connectionCapacity"),
            )
        })
        .unwrap_or((0, 0.0, 0.0))
}

/// The substation a player is connected to. The LCD nests the player's own
/// fields under `Player` (gridAttributes and playerInventory sit beside it).
pub fn substation_of(player: &Value) -> String {
    player
        .pointer("/Player/substationId")
        .or_else(|| player.get("substationId"))
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string()
}

/// Rounding leaves `-0.0` behind (0 × −1, 0 ÷ n): never show a negative zero.
fn nz(v: f64) -> f64 {
    if v == 0.0 { 0.0 } else { v }
}

/// Replicants we run (registry rows that have a chain player).
fn replicant_count() -> u64 {
    crate::mcp::virtual_players::REGISTRY
        .read()
        .map(|r| r.players.iter().filter(|p| p.player_id.is_some()).count() as u64)
        .unwrap_or(0)
}

/// The average draw of our replicants (player passive + their online
/// structs), from the roster sweep — the size of "one replicant". N
/// replicants really do draw about N × this, which is what the card promises.
fn avg_replicant_draw() -> Option<f64> {
    let draws: Vec<f64> = crate::mcp::roster_cache::all_rows()
        .iter()
        .filter(|r| r.index.is_some() && r.err.is_none() && r.structs_load > 0.0)
        .map(|r| r.structs_load)
        .collect();
    average(&draws)
}

pub fn average(v: &[f64]) -> Option<f64> {
    if v.is_empty() { None } else { Some(v.iter().sum::<f64>() / v.len() as f64) }
}

/// The card counts in whatever the player grows: STRUCTS until they run
/// replicants, then REPLICANTS — one replicant sized at the AVERAGE draw we
/// measure across ours (never below the replication gate's floor).
pub fn unit_for(replicants: u64, struct_mw: f64, replicant_mw: Option<f64>) -> (&'static str, f64) {
    if replicants > 0 {
        let floor = crate::mcp::guild_power::MIN_PLAYER_DRAW_MW;
        ("replicant", replicant_mw.unwrap_or(floor).max(floor))
    } else {
        ("struct", struct_mw)
    }
}

/// The substation most of our replicants are on (a sample of the registry is
/// enough: they all join through the same door).
async fn crew_substation(client: &CosmosClient) -> Option<String> {
    let ids: Vec<String> = crate::mcp::virtual_players::REGISTRY
        .read()
        .ok()?
        .players
        .iter()
        .filter_map(|p| p.player_id.clone())
        .take(6)
        .collect();
    let mut count: std::collections::HashMap<String, u32> = std::collections::HashMap::new();
    for id in ids {
        if let Ok(v) = client.query_entity("player", &id).await {
            let s = substation_of(&v);
            if !s.is_empty() {
                *count.entry(s).or_default() += 1;
            }
        }
    }
    count.into_iter().max_by_key(|(_, n)| *n).map(|(s, _)| s)
}

async fn slow(client: &CosmosClient, pid: &str, guild_id: &str, my_sub_id: &str, address: &str, fresh: bool) -> Slow {
    let now = now_millis();
    let context = [pid, guild_id, my_sub_id, address].map(str::to_owned);
    let revision = match SLOW.lock() {
        Ok(mut cache) => match cache.begin(&context, fresh, now) {
            Ok(reading) => return reading,
            Err(revision) => Some(revision),
        },
        Err(_) => None,
    };
    let guild = if guild_id.is_empty() {
        None
    } else {
        crate::mcp::guild_power::resolve_guild_power(client, guild_id).await.ok()
    };
    let agreements = crate::mcp::terminal::terminal_agreements(pid.to_string(), None).await.unwrap_or(Value::Null);
    let active = |k: &str| -> Vec<Value> {
        agreements
            .get(k)
            .and_then(|b| b.as_array())
            .map(|a| a.iter().filter(|r| r["active"] == true).cloned().collect())
            .unwrap_or_default()
    };
    let rentals = active("bought");
    let selling = active("sold");
    let income_per_block = num(agreements.get("income_per_block"));
    let rented_mw = rentals.iter().map(|r| num(r.get("capacity"))).sum();

    let my_sub = if my_sub_id.is_empty() {
        None
    } else {
        let (n, _, share) = sub_stats(client, my_sub_id).await;
        Some((my_sub_id.to_string(), n, share))
    };
    let crew = crew_substation(client).await;
    let mut destinations: Vec<Value> = Vec::new();
    let mut add = |key: &str, id: &str, connections: u64| {
        if id.is_empty() || destinations.iter().any(|d| d["id"] == id) {
            return;
        }
        destinations.push(json!({ "key": key, "id": id, "connections": connections }));
    };
    if let Some(g) = guild.as_ref() {
        add("guild", &g.substation_id, g.sub_connection_count);
    }
    if let Some((id, n, _)) = my_sub.as_ref() {
        add("mine", id, *n);
    }
    let mut crew_room: Option<(u64, i64)> = None;
    if let Some(c) = crew.as_deref() {
        let (n, available, _) = sub_stats(client, c).await;
        let per = avg_replicant_draw().unwrap_or(0.0).max(crate::mcp::guild_power::MIN_PLAYER_DRAW_MW);
        let (_, more) = crate::mcp::guild_power::derive_headroom(available, n, per);
        crew_room = Some((n, more));
        add("crew", c, n);
    }
    for d in destinations.iter_mut() {
        let id = d["id"].as_str().unwrap_or("").to_string();
        if d["key"] == "crew" {
            if let Some((_, more)) = crew_room {
                d["supportable_more"] = json!(more);
            }
        }
        if let Ok(Some((aid, mw))) = crate::mcp::guild_power::find_dynamic_allocation(client, pid, &id).await {
            d["sharing"] = json!({ "allocation_id": aid, "power_mw": mw });
        }
    }
    // Rent candidates: open to anyone and priced in alpha — an offer in a
    // guild token is refused at broadcast unless the player holds that token.
    let market = crate::mcp::terminal::terminal_market().await.unwrap_or(Value::Null);
    let ours = market
        .get("providers")
        .and_then(|p| p.as_array())
        .and_then(|a| a.iter().find(|r| r.pointer("/owner/id").and_then(|v| v.as_str()) == Some(pid)))
        .and_then(|r| r.get("id").and_then(|v| v.as_str()).map(String::from));
    let provider = match ours {
        Some(id) => {
            let sub = client
                .entity("provider", &id)
                .await
                .ok()
                .and_then(|v| v.pointer("/Provider/substationId").and_then(|s| s.as_str()).map(String::from))
                .unwrap_or_default();
            let offered = if sub.is_empty() {
                0.0
            } else {
                crate::mcp::guild_power::find_dynamic_allocation(client, pid, &sub).await.ok().flatten().map(|(_, mw)| mw as f64).unwrap_or(0.0)
            };
            Some((id, sub, offered))
        }
        None => None,
    };
    let offers: Vec<Value> = market
        .get("providers")
        .and_then(|p| p.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|row| {
                    if row.pointer("/owner/id").and_then(|v| v.as_str()) == Some(pid) {
                        return None;
                    }
                    let p = row.get("provider")?;
                    if p.get("open").and_then(|v| v.as_bool()) != Some(true) {
                        return None;
                    }
                    if p.get("fx_source").and_then(|v| v.as_str()) != Some("alpha") {
                        return None;
                    }
                    let rate = p.get("rate_ualpha_per_mw_block").and_then(|v| v.as_f64())?;
                    Some(json!({
                        "id": row.get("id").cloned().unwrap_or(Value::Null),
                        "owner": row.pointer("/owner/name").cloned().unwrap_or(Value::Null),
                        "rate_ualpha_per_mw_block": rate,
                        "capacity_min": p.get("capacity_min").cloned().unwrap_or(json!(0)),
                        "capacity_max": p.get("capacity_max").cloned().unwrap_or(json!(0)),
                        "duration_min": p.get("duration_min").cloned().unwrap_or(json!(0)),
                        "duration_max": p.get("duration_max").cloned().unwrap_or(json!(0)),
                    }))
                })
                .take(40)
                .collect()
        })
        .unwrap_or_default();
    let infused_ualpha = match (guild.as_ref().map(|g| g.reactor_id.clone()).filter(|r| !r.is_empty()), (!address.is_empty()).then_some(address)) {
        (Some(rid), Some(address)) => match client.lcd_get(&format!("/structs/infusion/{rid}/{address}")).await {
            Ok(v) => Some(num(v.pointer("/Infusion/fuel"))),
            Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => Some(0.0),
            Err(_) => None,
        },
        _ => None,
    };
    let s = Slow { at: now, guild, rented_mw, rentals, selling, income_per_block, destinations, my_sub, provider, offers, infused_ualpha };
    if let (Some(revision), Ok(mut cache)) = (revision, SLOW.lock()) {
        cache.store(revision, &s);
    }
    s
}

/// Power used (draw ÷ supply, whole percent) as the last read found it, and
/// when. The menu bar shows it without a chain read of its own; the HUD strip
/// and the Power appliance keep it fresh while either is open.
static LAST_USED: Mutex<Option<(u32, f64)>> = Mutex::new(None);

/// Headroom (supply − draw, mW) from the same read, and when.
static LAST_HEADROOM: Mutex<Option<(f64, f64)>> = Mutex::new(None);

/// The last headroom figure in milliwatts, if one was read within `max_age_ms`.
pub fn last_headroom_mw(max_age_ms: f64) -> Option<f64> {
    let l = LAST_HEADROOM.lock().ok()?;
    let (mw, at) = (*l)?;
    (crate::hasher::types::now_millis() - at <= max_age_ms).then_some(mw)
}

/// The last power-used figure, if one was read within `max_age_ms`.
pub fn last_used_pct(max_age_ms: f64) -> Option<u32> {
    let l = LAST_USED.lock().ok()?;
    let (pct, at) = (*l)?;
    (crate::hasher::types::now_millis() - at <= max_age_ms).then_some(pct)
}

// ── The read ────────────────────────────────────────────────────────────────

/// Everything the card draws, in one read.
#[tauri::command]
pub async fn terminal_energy(fresh: Option<bool>) -> Result<Value, String> {
    let (pid, address, guild_id, mine) = {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        let pid = gs.player_id.clone().unwrap_or_default();
        let mine: Vec<(String, String, f64, u8)> = gs
            .structs
            .values()
            .filter(|s| s.owner == pid && s.status & 4 != 0 && s.status & 32 == 0)
            .map(|s| {
                let t = gs.struct_types.get(&s.struct_type_id.to_string());
                let name = s
                    .struct_type_name
                    .clone()
                    .or_else(|| t.map(|t| t.name.clone()))
                    .unwrap_or_else(|| format!("struct {}", s.struct_type_id));
                let draw = t.and_then(|t| t.passive_draw).unwrap_or(0.0);
                let class = pause_class(&name, s.location_type.as_deref().unwrap_or(""));
                (s.id.clone(), name, draw, class)
            })
            .collect();
        (pid, gs.wallet_address.clone().unwrap_or_default(), gs.guild_id.clone().unwrap_or_default(), mine)
    };
    if pid.is_empty() {
        return Err("the game has not signed in yet".into());
    }
    let client = CosmosClient::new();
    // Grid figures stream (every grid frame is absolute), so the trusted
    // snapshot answers them; Alpha through the ledger's measured gate. The
    // strip asks every 15 s — this used to be an LCD read each time.
    let p = client.entity("player", &pid).await.map_err(|e| format!("could not read your power: {e}"))?;
    let ga = p.get("gridAttributes");
    let g = |k: &str| num(ga.and_then(|g| g.get(k)));
    let capacity = g("capacity");
    let load = g("load");
    let structs_load = g("structsLoad");

    let wallet_g = crate::mcp::ledger::alpha_for_display(&client, &pid).await.map(|u| u as f64).unwrap_or(0.0) / UALPHA_PER_GRAM;
    let substation_id = substation_of(&p);

    let s = slow(&client, &pid, &guild_id, &substation_id, &address, fresh.unwrap_or(false)).await;
    {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        if gs.player_id.as_deref() != Some(pid.as_str())
            || gs.guild_id.as_deref().unwrap_or_default() != guild_id
            || gs.wallet_address.as_deref().unwrap_or_default() != address
        {
            return Err("account changed while reading energy; refresh to read the current account".into());
        }
    }
    // Rented power is connected to the substation the player is on, so it
    // arrives inside `connectionCapacity`, split across everyone there. Show
    // the player's slice of it as Rented and the rest of the share as Shared.
    let my_connections = s.my_sub.as_ref().map(|(_, n, _)| (*n).max(1)).unwrap_or(1) as f64;
    // What the substation pays each connection (0 when not connected).
    let shared = s.my_sub.as_ref().map(|(_, _, share)| *share).unwrap_or(0.0);
    let rented = nz((s.rented_mw / my_connections).min(shared));
    let shared = shared - rented;
    let own = capacity;
    let supply = capacity + shared + rented;
    let draw = load + structs_load;
    let headroom = supply - draw;
    if supply > 0.0 {
        if let Ok(mut l) = LAST_USED.lock() {
            *l = Some(((draw / supply * 100.0).round().max(0.0) as u32, crate::hasher::types::now_millis()));
        }
        if let Ok(mut l) = LAST_HEADROOM.lock() {
            *l = Some((headroom, crate::hasher::types::now_millis()));
        }
    }
    let build = build_mw();
    let replicants = replicant_count();
    let (unit, unit_mw) = unit_for(replicants, build, avg_replicant_draw());
    let room = (headroom / unit_mw).floor() as i64;
    let spare = spare_of(capacity, load, headroom, build, 3.0);
    let state = state_of(headroom, room, spare);
    let commission = s.guild.as_ref().map(|g| g.reactor_commission).unwrap_or(0.04);
    let cfg = config();

    // Back online: infuse what the wallet allows above the reserve, pause
    // structs for the rest. Half a build of margin so one tick of drift does
    // not put the player straight back out.
    let deficit = if headroom < 0.0 { -headroom + build * 0.5 } else { 0.0 };
    let spendable_g = (wallet_g - cfg.reserve_grams).max(0.0);
    let infuse_g = if deficit > 0.0 { grams_for(deficit, commission).min(spendable_g) } else { 0.0 };
    let infuse_mw = infuse_g * UALPHA_PER_GRAM * (1.0 - commission);
    let pause = if deficit > infuse_mw { pause_plan(mine, deficit - infuse_mw) } else { Vec::new() };

    Ok(json!({
        "state": state,
        "own_mw": own, "shared_mw": shared, "rented_mw": rented,
        "supply_mw": supply, "draw_mw": draw, "headroom_mw": headroom,
        // Power this player allocates OUT (the chain's `load`; `draw_mw`
        // already counts it beside the structs' draw).
        "load_mw": load,
        "build_mw": build, "unit": unit, "unit_mw": unit_mw, "replicants": replicants,
        "room": room, "spare_mw": spare,
        "wallet_g": wallet_g, "address": address, "player_id": pid,
        "reactor": s.guild.as_ref().map(|g| {
            let mut r = json!({
                "id": g.reactor_id, "commission": g.reactor_commission, "ready": !g.reactor_validator.is_empty(),
            });
            // A9: what the guild's reactor holds staked (Shared's α), only
            // when the reactor was read (an unread one leaves its fuel at 0).
            if !g.reactor_validator.is_empty() || g.reactor_fuel > 0.0 {
                r["fuel_ualpha"] = json!(g.reactor_fuel);
            }
            // A9: the primary's own stake in it (Own's α), when read.
            if let Some(u) = s.infused_ualpha {
                r["infused_ualpha"] = json!(u);
            }
            r
        }),
        "substation": { "id": substation_id, "connections": my_connections as u64 },
        "destinations": s.destinations,
        "rented_total_mw": s.rented_mw,
        "rentals": s.rentals,
        "selling": s.provider.as_ref().map(|(id, sub, offered)| json!({
            "provider_id": id, "substation_id": sub, "offered_mw": offered,
            "sold_mw": nz(s.selling.iter().map(|r| num(r.get("capacity"))).sum::<f64>()),
            "agreements": s.selling.len(),
            "income_g_day": nz(s.income_per_block * (86400.0 / BLOCK_SECS) / UALPHA_PER_GRAM),
        })),
        "offers": s.offers,
        "block_secs": BLOCK_SECS,
        "online_plan": { "infuse_g": infuse_g, "pause": pause },
        "keep": cfg,
        // The Infuse Order's whole config (its room rule included): what the
        // Power appliance's AUTO row writes back through `mcp_config_set`.
        "infuse": crate::mcp::auto_infuse::get(),
    }))
}

// ── The one new write ───────────────────────────────────────────────────────

/// Share `power_mw` of OWN power into a substation — the guild's, the one the
/// player is on, the crew's — or stop sharing there with `power_mw = 0`.
/// Grows the one dynamic allocation we keep per destination, or creates and
/// connects it the first time. The brownout guard in the allocation commands
/// still runs. No destination = the guild's substation.
#[tauri::command]
pub async fn mcp_energy_share(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    power_mw: f64,
    destination_id: Option<String>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    mcp_energy_share_impl(app, power_mw, destination_id).await
}

fn primary() -> Result<(String, String, String), String> {
    let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
    let pid = gs.player_id.clone().unwrap_or_default();
    if pid.is_empty() {
        return Err("the game has not signed in yet".into());
    }
    Ok((pid, gs.guild_id.clone().unwrap_or_default(), gs.wallet_address.clone().unwrap_or_default()))
}

fn is_substation(id: &str) -> bool {
    crate::mcp::types::ObjectId::parse(id).is_ok_and(|o| o.kind == crate::mcp::types::ObjectKind::Substation)
}

pub async fn mcp_energy_share_impl(app: tauri::AppHandle, power_mw: f64, destination_id: Option<String>) -> Result<Value, String> {
    if !power_mw.is_finite() || power_mw < 0.0 {
        return Err("power must be zero or more".into());
    }
    let (pid, guild_id, _) = primary()?;
    let client = CosmosClient::new();
    let dest = match destination_id.filter(|d| !d.trim().is_empty()) {
        Some(d) => d.trim().to_string(),
        None => {
            if guild_id.is_empty() {
                return Err("the game has not signed in yet".into());
            }
            crate::mcp::guild_power::resolve_guild_power(&client, &guild_id).await?.substation_id
        }
    };
    if !is_substation(&dest) {
        return Err(format!("'{dest}' is not a substation"));
    }
    share_into(&app, &client, &pid, &dest, power_mw).await
}

/// Grow (or create + connect, or with 0 delete) our one dynamic allocation
/// into `dest`. Shared by Share spare and Sell, which feeds our own
/// provider's substation the same way.
async fn share_into(app: &tauri::AppHandle, client: &CosmosClient, pid: &str, dest: &str, power_mw: f64) -> Result<Value, String> {
    let app = app.clone();
    let pid = pid.to_string();
    let existing = crate::mcp::guild_power::find_dynamic_allocation(client, &pid, dest).await?;
    let out = match existing {
        Some((id, _)) if power_mw == 0.0 => {
            crate::mcp::tx_retry::sign_as_primary(
                &app,
                "/structs.structs.MsgAllocationDelete",
                json!({ "allocationId": id }),
                "energy:stop_sharing",
            )
            .await?;
            json!({ "ok": true, "stopped": id })
        }
        Some((id, current)) => {
            let next = current as f64 + power_mw;
            crate::mcp::tools::board_pages::mcp_allocation_set_power_impl(app.clone(), id.clone(), next).await?;
            json!({ "ok": true, "allocation_id": id, "power_mw": next })
        }
        None if power_mw == 0.0 => json!({ "ok": true }),
        None => {
            crate::mcp::tools::board_pages::mcp_allocation_create_impl(app.clone(), pid.clone(), "dynamic".into(), power_mw).await?;
            // The create answers no id: find the unconnected dynamic allocation
            // we just made (the highest index of ours with no destination).
            let id = newest_unconnected(&client, &pid).await?.ok_or(
                "created the allocation but could not find it to connect — it will show on the ALLOC card",
            )?;
            crate::mcp::tools::board_pages::mcp_allocation_connect_impl(app.clone(), id.clone(), dest.to_string()).await?;
            json!({ "ok": true, "allocation_id": id, "power_mw": power_mw, "substation_id": dest })
        }
    };
    invalidate();
    Ok(out)
}

fn index_of(id: &str) -> u64 {
    id.rsplit('-').next().and_then(|n| n.parse::<u64>().ok()).unwrap_or(0)
}

/// The highest-index entity of `kind` matching `keep` — how we find what a
/// create just made, since the create answers no id.
///
/// `Err` when the list could not be read. "There is none" and "could not look"
/// must stay apart: a caller that takes the second for the first signs a second
/// allocation, or adopts an older object as the one it just made.
pub(crate) async fn newest(client: &CosmosClient, kind: &str, list_key: &str, keep: impl Fn(&Value) -> bool) -> Result<Option<Value>, String> {
    let arr = client.infra_list(kind, list_key).await.map_err(|e| format!("could not list {kind}s: {e}"))?;
    Ok(arr
        .iter()
        .filter(|a| keep(a))
        .max_by_key(|a| a.get("id").and_then(|i| i.as_str()).map(index_of).unwrap_or(0))
        .cloned())
}

pub(crate) fn id_of(v: &Value) -> Option<String> {
    v.get("id").and_then(|i| i.as_str()).map(String::from)
}

pub(crate) async fn newest_unconnected(client: &CosmosClient, pid: &str) -> Result<Option<String>, String> {
    let s = |a: &Value, k: &str| a.get(k).and_then(|c| c.as_str()).unwrap_or("").to_string();
    newest(client, "allocation", "Allocation", |a| {
        s(a, "controller") == pid && s(a, "sourceObjectId") == pid && s(a, "type") == "dynamic" && s(a, "destinationId").is_empty()
    })
    .await
    .map(|a| a.as_ref().and_then(id_of))
}

/// Poll for something a just-signed tx created (inclusion is a block or two).
pub(crate) async fn wait_for<F, Fut>(mut probe: F) -> Option<Value>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Option<Value>>,
{
    for _ in 0..8 {
        if let Some(v) = probe().await {
            return Some(v);
        }
        tokio::time::sleep(std::time::Duration::from_secs(3)).await;
    }
    None
}

// ── Rent: open the agreement, then connect its allocation ───────────────────

/// Rent `capacity` mW from a provider for `duration` blocks. An agreement
/// creates a provider-agreement allocation that goes nowhere until it is
/// connected, so this connects it to the substation the player is on — the
/// power then arrives in the player's share of that substation.
#[tauri::command]
pub async fn mcp_energy_rent(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    provider_id: String,
    capacity: u64,
    duration: u64,
    substation_id: Option<String>,
    owner_id: Option<String>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    mcp_energy_rent_for(app, provider_id, capacity, duration, substation_id, owner_id).await
}

/// Where rented power lands: the station asked for, else the one the player
/// is on. `Err` names a landing that is not a substation. Pure.
pub fn landing_of(asked: Option<&str>, joined: Option<String>) -> Result<String, String> {
    match asked.map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) if is_substation(s) => Ok(s.to_string()),
        Some(s) => Err(format!("'{s}' is not a substation id (they look like 4-12)")),
        None => joined.ok_or_else(|| "you are not connected to a substation, so rented power would have nowhere to land".to_string()),
    }
}

/// R10E · Pure: the landing, checked against the offer's own station. The
/// chain makes a rental's allocation FROM the seller's substation
/// (`msg_server_agreement_open.go` NewAllocation(.., provider.GetSubstationId(), ..))
/// and refuses connecting it back to that source
/// (`msg_server_substation_allocation_connect.go`, `source_destination_match`),
/// after the rent is already paid. So a landing on `seller` is refused here,
/// before AgreementOpen is signed, in the chain's words and with the fix.
pub fn rent_landing(asked: Option<&str>, joined: Option<String>, seller: &str) -> Result<String, String> {
    let picked = asked.map(str::trim).is_some_and(|s| !s.is_empty());
    let land = landing_of(asked, joined)?;
    if !seller.is_empty() && land == seller {
        return Err(seller_station_words(seller, picked));
    }
    Ok(land)
}

/// The refusal for a landing on the seller's own station. Pure.
pub fn seller_station_words(seller: &str, picked: bool) -> String {
    let chain = format!("allocation error on source ({seller}): source_destination_match");
    if picked {
        format!("rent not sent · {seller} sells this power, and a rental cannot land on the station it comes from ({chain}) · pick another station to land it on · nothing was paid")
    } else {
        format!("rent not sent · you are on {seller}, the station that sells this power, and a rental cannot land on the station it comes from ({chain}) · pick another station to land it on, or connect to another station first · nothing was paid")
    }
}

/// The substation an offer sells from (`Provider.substationId`). Pure.
pub fn offer_station(offer: &Value) -> String {
    offer.get("Provider").unwrap_or(offer).get("substationId").and_then(|v| v.as_str()).unwrap_or("").to_string()
}

/// `substation_id` = where the rented power lands; absent, the substation the
/// player is on. Connecting an allocation needs no permission from the
/// destination, so any live substation is a legal landing.
pub async fn mcp_energy_rent_impl(app: tauri::AppHandle, provider_id: String, capacity: u64, duration: u64, substation_id: Option<String>) -> Result<Value, String> {
    mcp_energy_rent_for(app, provider_id, capacity, duration, substation_id, None).await
}

/// R3 · Pure: whose vault pays a rental: the asked owner (a player or a guild),
/// else the signer. `Err` names an owner that is neither.
pub fn rent_owner(asked: Option<&str>, me: &str) -> Result<String, String> {
    match asked.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(me.to_string()),
        Some(o) => match crate::mcp::types::ObjectId::parse(o).map(|x| x.kind) {
            Ok(crate::mcp::types::ObjectKind::Player | crate::mcp::types::ObjectKind::Guild) => Ok(o.to_string()),
            _ => Err(format!("'{o}' is not a player or a guild: a rental is paid for by one")),
        },
    }
}

/// R3: rent for `owner_id` (a player or guild whose vault pays and who holds
/// the rental; absent = you). The chain asks the signer for Token transfer on
/// that owner (`msg_server_agreement_open.go`), and a guild-only offer asks it
/// for ProviderOpen on the offer (`providers::may_rent`): both are checked
/// before anything is signed.
pub async fn mcp_energy_rent_for(app: tauri::AppHandle, provider_id: String, capacity: u64, duration: u64, substation_id: Option<String>, owner_id: Option<String>) -> Result<Value, String> {
    let (me, _, _) = primary()?;
    let pid = rent_owner(owner_id.as_deref(), &me)?;
    let client = CosmosClient::new();
    let offer = client.entity("provider", provider_id.trim()).await.map_err(|e| format!("provider {provider_id}: {e}"))?;
    crate::mcp::providers::may_rent(&client, &offer, provider_id.trim(), &me).await?;
    if pid != me {
        match crate::mcp::signer::signer_for_with(&client, "treasury", &pid).await {
            Ok(crate::mcp::signer::Resolution::Held(s)) if s.player_id() == me => {}
            Ok(crate::mcp::signer::Resolution::Held(s)) => return Err(format!("only {} may spend for {pid}; you rent as yourself", s.held.name)),
            Ok(r) => return Err(r.needs_words().unwrap_or_else(|| format!("you may not spend for {pid} (Token transfer on it)"))),
            Err(e) => return Err(e),
        }
    }
    let joined = match substation_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(_) => None,
        None => client.query_entity("player", &me).await.ok().map(|p| substation_of(&p)).filter(|s| is_substation(s)),
    };
    // R10E: never pay for power that cannot land: the seller's station is no landing.
    let my_sub = rent_landing(substation_id.as_deref(), joined, &offer_station(&offer))?;
    if substation_id.is_some() {
        client.infra_entity("substation", &my_sub).await.map_err(|e| format!("substation {my_sub}: {e}"))?;
    }
    let agreement_of = |a: &Value| {
        a.get("owner").and_then(|v| v.as_str()) == Some(pid.as_str())
            && a.get("providerId").and_then(|v| v.as_str()) == Some(provider_id.as_str())
    };
    let before = newest(&client, "agreement", "Agreement", agreement_of).await?.as_ref().and_then(id_of);

    let opened = crate::matrix::agreement_open_for(app.clone(), provider_id.clone(), capacity, duration, (pid != me).then(|| pid.clone())).await?;

    let found = wait_for(|| {
        let client = &client;
        let before = before.clone();
        async move {
            newest(client, "agreement", "Agreement", agreement_of)
                .await
                .ok()
                .flatten()
                .filter(|a| id_of(a) != before && a.get("allocationId").and_then(|v| v.as_str()).is_some_and(|s| !s.is_empty()))
        }
    })
    .await;
    invalidate();
    let Some(agreement) = found else {
        return Ok(json!({ "ok": true, "opened": opened, "connected": false,
            "note": "Agreement opened. Its allocation has not appeared yet." }));
    };
    let allocation = agreement.get("allocationId").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let connection = crate::mcp::tools::board_pages::mcp_allocation_connect_impl(app, allocation.clone(), my_sub.clone()).await;
    invalidate();
    let mut receipt = json!({ "ok": true, "agreement_id": id_of(&agreement), "allocation_id": allocation, "substation_id": my_sub, "connected": true });
    if let Err(error) = connection {
        receipt["connected"] = Value::Null;
        receipt["note"] = json!(format!("Agreement opened. Could not confirm the allocation connection: {error}"));
    }
    Ok(receipt)
}

// ── Sell: allocation → own substation → provider ────────────────────────────

/// Sell `power_mw` of OWN power on the open market at `rate` ualpha per mW per
/// block, for agreements of one day up to `max_days`. The first time this
/// builds the whole pipeline — a dynamic allocation from the player, a
/// substation made from it, a provider on that substation. After that it only
/// grows the allocation feeding the provider's substation.
#[tauri::command]
pub async fn mcp_energy_sell(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    power_mw: f64,
    rate: u64,
    max_days: f64,
    access: Option<String>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    mcp_energy_sell_impl(app, power_mw, rate, max_days, access).await
}

/// Who a NEW offer sells to: anyone (the default) or the seller's guild only.
/// Pure.
pub fn access_policy(access: Option<&str>) -> Result<&'static str, String> {
    match access.map(str::trim).filter(|s| !s.is_empty()) {
        None | Some("open") | Some("openMarket") => Ok("openMarket"),
        Some("guild") | Some("guildMarket") => Ok("guildMarket"),
        Some(other) => Err(format!("'{other}' is not a market a new offer can open on (open or guild)")),
    }
}

/// The largest contract is what the new station can GIVE, not what goes into
/// it: a substation hands out 90% of its incoming power (keeper
/// `substation_cache.go` GetUsableCapacity), and the chain refuses an agreement
/// above what is left (`provider_cache.go` AgreementVerify, `exceeds_available`).
/// Advertising the whole input offered power nobody could ever rent.
pub fn provider_terms(power_mw: f64, max_days: f64) -> (u64, u64, u64, u64) {
    let per_day = (86400.0 / BLOCK_SECS).round() as u64;
    let cap_max = (crate::mcp::guild_power::substation_usable(power_mw.round().max(0.0), 0.0) as u64).max(1);
    let cap_min = cap_max.min(MW_PER_KW as u64);
    let dur_max = ((max_days.max(1.0)) * 86400.0 / BLOCK_SECS).round() as u64;
    (cap_min, cap_max, per_day.min(dur_max), dur_max)
}

pub async fn mcp_energy_sell_impl(app: tauri::AppHandle, power_mw: f64, rate: u64, max_days: f64, access: Option<String>) -> Result<Value, String> {
    if !power_mw.is_finite() || power_mw < MW_PER_KW {
        return Err("sell at least 1KW".into());
    }
    let policy = access_policy(access.as_deref())?;
    if policy == "guildMarket" && primary()?.1.is_empty() {
        return Err("you are in no guild: nobody could rent it".into());
    }
    if rate == 0 {
        return Err("the price must be at least 1 ualpha per mW per block".into());
    }
    let (pid, guild_id, address) = primary()?;
    let client = CosmosClient::new();
    let existing = slow(&client, &pid, &guild_id, "", &address, true).await.provider;
    if let Some((provider_id, sub, _)) = existing.filter(|(_, s, _)| is_substation(s)) {
        let out = share_into(&app, &client, &pid, &sub, power_mw).await?;
        return Ok(json!({ "ok": true, "provider_id": provider_id, "substation_id": sub, "grew": out }));
    }

    // The card's view answers "none" when the market could not be read. Before
    // building a second pipeline, the chain says whether there is a first.
    if let Some(p) = newest(&client, "provider", "Provider", |p| p.get("owner").and_then(|v| v.as_str()) == Some(pid.as_str())).await? {
        return Err(format!("you already sell through {}; refresh the card and try again", id_of(&p).unwrap_or_default()));
    }

    // 1. A dynamic allocation from the player (the brownout guard runs here).
    crate::mcp::tools::board_pages::mcp_allocation_create_impl(app.clone(), pid.clone(), "dynamic".into(), power_mw).await?;
    let allocation = wait_for(|| async { newest_unconnected(&client, &pid).await.ok().flatten().map(Value::String) })
        .await
        .and_then(|v| v.as_str().map(String::from))
        .ok_or("created the allocation but could not find it to build the substation on")?;

    // 2. A substation made from it — ours, so a provider may attach to it.
    let subs_before = newest(&client, "substation", "Substation", |s| s.get("owner").and_then(|v| v.as_str()) == Some(pid.as_str()))
        .await?
        .as_ref()
        .and_then(id_of);
    crate::mcp::tx_retry::sign_with_retry(
        &app,
        0,
        "/structs.structs.MsgSubstationCreate",
        json!({ "owner": pid, "allocationId": allocation }),
        "energy:sell:substation",
    )
    .await?;
    let substation = wait_for(|| {
        let before = subs_before.clone();
        let client = &client;
        let pid = pid.clone();
        async move {
            newest(client, "substation", "Substation", |s| s.get("owner").and_then(|v| v.as_str()) == Some(pid.as_str()))
                .await
                .ok()
                .flatten()
                .filter(|s| id_of(s) != before)
        }
    })
    .await
    .as_ref()
    .and_then(id_of)
    .ok_or("the substation was signed but has not appeared yet — try Sell again in a minute")?;

    // 3. The provider: the market asked for, no penalties, a day up to `max_days`.
    let (cap_min, cap_max, dur_min, dur_max) = provider_terms(power_mw, max_days);
    crate::mcp::tx_retry::sign_with_retry(
        &app,
        0,
        "/structs.structs.MsgProviderCreate",
        json!({
            "substationId": substation,
            "rate": { "denom": "ualpha", "amount": rate.to_string() },
            "accessPolicy": policy,
            "providerCancellationPenalty": "0",
            "consumerCancellationPenalty": "0",
            "capacityMinimum": cap_min.to_string(),
            "capacityMaximum": cap_max.to_string(),
            "durationMinimum": dur_min.to_string(),
            "durationMaximum": dur_max.to_string(),
        }),
        "energy:sell:provider",
    )
    .await?;
    // Guild only: the policy asks each renter for a right on the offer, so the
    // guild is given it (`providers.rs` with_guild_rule). The receipt names no
    // id: the new offer is the one of ours on the new station.
    let mut opened = Ok(());
    if policy == "guildMarket" {
        let made = wait_for(|| {
            let (client, pid, station) = (client.clone(), pid.clone(), substation.clone());
            async move {
                newest(&client, "provider", "Provider", |p| p.get("owner").and_then(|v| v.as_str()) == Some(pid.as_str()) && p.get("substationId").and_then(|v| v.as_str()) == Some(station.as_str())).await.ok().flatten()
            }
        })
        .await
        .as_ref()
        .and_then(id_of);
        opened = match made {
            Some(id) => crate::mcp::tx_retry::sign_with_retry(&app, 0, "/structs.structs.MsgPermissionGuildRankSet", crate::mcp::ticket_acts::guild_access_payload(&id, &guild_id), "energy:sell:guild-access").await.map(|_| ()),
            None => Err("the new offer has not appeared yet".into()),
        };
    }
    crate::mcp::feed::report(
        crate::mcp::feed::FeedLine::acting(format!("selling {} on {substation} at {rate} ualpha per mW·block", crate::mcp::tools::format::format_power(power_mw)))
            .about(crate::mcp::feed::Ref::new("substation", &substation, None))
            .sev(crate::mcp::feed::Severity::Notice),
    );
    invalidate();
    Ok(json!({ "ok": true, "allocation_id": allocation, "substation_id": substation, "access": policy,
        // The offer is open but its guild is not let in yet: said, and put right from the offer itself.
        "guild_access_error": opened.err() }))
}

/// The card's switch: Infuse's (Keep me powered is its room rule).
#[tauri::command(async)]
pub fn mcp_energy_keep(window: tauri::WebviewWindow, enabled: bool) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let mut cfg = config();
    cfg.enabled = enabled;
    Ok(json!(set_keep(cfg)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn r3_a_rental_is_paid_for_by_a_player_or_a_guild() {
        assert_eq!(rent_owner(None, "1-9").unwrap(), "1-9");
        assert_eq!(rent_owner(Some(" "), "1-9").unwrap(), "1-9");
        assert_eq!(rent_owner(Some("0-3"), "1-9").unwrap(), "0-3");
        assert_eq!(rent_owner(Some("1-61"), "1-9").unwrap(), "1-61");
        assert!(rent_owner(Some("4-1"), "1-9").is_err());
        assert!(rent_owner(Some("0-x"), "1-9").is_err());
    }

    #[test]
    fn rented_power_lands_where_asked_else_where_the_player_is() {
        assert_eq!(landing_of(Some("4-19"), None).unwrap(), "4-19");
        assert_eq!(landing_of(Some(" 4-19 "), Some("4-1".into())).unwrap(), "4-19");
        assert_eq!(landing_of(None, Some("4-1".into())).unwrap(), "4-1");
        assert_eq!(landing_of(Some(""), Some("4-1".into())).unwrap(), "4-1");
        assert!(landing_of(Some("1-19"), Some("4-1".into())).is_err());
        assert!(landing_of(None, None).unwrap_err().contains("nowhere to land"));
    }

    #[test]
    fn r10e_a_rental_never_lands_on_the_sellers_station() {
        // On the selling station with no landing asked: refused before paying, with the fix.
        let e = rent_landing(None, Some("4-2".into()), "4-2").unwrap_err();
        assert!(e.contains("source_destination_match") && e.contains("allocation error on source (4-2)"), "{e}");
        assert!(e.contains("connect to another station") && e.contains("nothing was paid"), "{e}");
        // The seller's station asked for by name: refused, pick another.
        let e = rent_landing(Some(" 4-2 "), Some("4-9".into()), "4-2").unwrap_err();
        assert!(e.contains("pick another station") && !e.contains("you are on"), "{e}");
        // Redirected: on the selling station, landing elsewhere, is fine.
        assert_eq!(rent_landing(Some("4-9"), Some("4-2".into()), "4-2").unwrap(), "4-9");
        // Another station's offer lands where the player is.
        assert_eq!(rent_landing(None, Some("4-1".into()), "4-2").unwrap(), "4-1");
        // An unread offer station checks nothing more than before.
        assert_eq!(rent_landing(None, Some("4-2".into()), "").unwrap(), "4-2");
        assert!(rent_landing(None, None, "4-2").unwrap_err().contains("nowhere to land"));
        assert_eq!(offer_station(&serde_json::json!({ "Provider": { "substationId": "4-2" } })), "4-2");
        assert_eq!(offer_station(&serde_json::json!({ "substationId": "4-7" })), "4-7");
    }

    #[test]
    fn a_new_offer_opens_to_anyone_or_to_the_guild_only() {
        assert_eq!(access_policy(None).unwrap(), "openMarket");
        assert_eq!(access_policy(Some("open")).unwrap(), "openMarket");
        assert_eq!(access_policy(Some("guild")).unwrap(), "guildMarket");
        assert_eq!(access_policy(Some("guildMarket")).unwrap(), "guildMarket");
        assert!(access_policy(Some("closed")).is_err());
    }

    #[test]
    fn slow_energy_reads_follow_the_account_and_ignore_superseded_results() {
        let a = ["1-10", "0-1", "4-4", "wallet-a"].map(str::to_owned);
        let mut cache = EnergyCache::default();
        let reading = Slow { at: 100.0, ..Default::default() };
        let first = cache.begin(&a, false, 100.0).err().unwrap();
        cache.store(first, &reading);
        assert!(cache.begin(&a, false, 101.0).is_ok());
        for i in 0..4 {
            let mut other = a.clone();
            other[i].push('2');
            let revision = cache.begin(&other, false, 101.0).err().unwrap();
            cache.store(first, &reading);
            assert_eq!(cache.reading.at, 0.0);
            cache.invalidate();
            cache.store(revision, &reading);
            assert_eq!(cache.reading.at, 0.0);
            let reset = cache.begin(&a, false, 102.0).err().unwrap();
            cache.store(reset, &reading);
        }
    }

    #[test]
    fn states_follow_headroom_room_and_spare() {
        assert_eq!(state_of(-1.0, -1, 0.0), "dark");
        assert_eq!(state_of(0.0, 0, 0.0), "thin");
        assert_eq!(state_of(700_000.0, 1, 0.0), "thin");
        assert_eq!(state_of(4_700_000.0, 9, 0.0), "healthy");
        assert_eq!(state_of(22_700_000.0, 45, 10_000_000.0), "spare");
    }

    #[test]
    fn spare_is_allocatable_capped_by_headroom_less_a_margin() {
        // 30 kW own, nothing routed, 22.7 kW headroom, 0.5 kW builds, keep 3.
        assert_eq!(spare_of(30e6, 0.0, 22.7e6, 0.5e6, 3.0), 21.2e6);
        // Shared power can't be passed on: no own capacity, nothing spare.
        assert_eq!(spare_of(0.0, 0.0, 6.0e6, 0.5e6, 3.0), 0.0);
        // Thin: the margin eats it.
        assert_eq!(spare_of(12e6, 11e6, 0.7e6, 0.5e6, 3.0), 0.0);
    }

    #[test]
    fn grams_cover_the_commission() {
        // 1.8 kW after a 4% cut → 1.875 g, rounded up to the centigram.
        assert_eq!(grams_for(1.8e6, 0.04), 1.88);
        assert_eq!(grams_for(1e6, 0.0), 1.0);
    }

    #[test]
    fn pause_plan_keeps_the_command_ship_and_takes_fleet_first() {
        let online = vec![
            ("5-1".into(), "Command Ship".into(), 50_000.0, 0),
            ("5-2".into(), "Ore Extractor".into(), 500_000.0, 2),
            ("5-3".into(), "Starfighter".into(), 450_000.0, 0),
            ("5-4".into(), "Planetary Defense Cannon".into(), 600_000.0, 1),
        ];
        let plan = pause_plan(online, 400_000.0);
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0]["id"], "5-3");
        let all = pause_plan(
            vec![("5-1".into(), "Command Ship".into(), 50_000.0, 0), ("5-2".into(), "Ore Extractor".into(), 500_000.0, 2)],
            10e9,
        );
        assert!(all.iter().all(|p| p["name"] != "Command Ship"));
    }

    #[test]
    fn provider_terms_are_a_day_up_to_the_max_and_at_least_a_kilowatt() {
        let (cmin, cmax, dmin, dmax) = provider_terms(10e6, 7.0);
        // The station keeps 10%: 10 KW in is 9 KW to rent, never the 10 KW that went in.
        assert_eq!((cmin, cmax), (1_000_000, 9_000_000));
        // One watt in can give 0.9 W: the terms never ask for more than that.
        let (cmin, cmax, _, _) = provider_terms(1000.0, 1.0);
        assert_eq!((cmin, cmax), (900, 900));
        assert_eq!(dmin, (86400.0 / BLOCK_SECS).round() as u64);
        assert_eq!(dmax, (7.0 * 86400.0 / BLOCK_SECS).round() as u64);
        // Selling under a day's minimum: the minimum never exceeds the maximum.
        let (_, _, dmin, dmax) = provider_terms(2e6, 0.5);
        assert!(dmin <= dmax);
    }

    #[test]
    fn the_unit_grows_with_the_player() {
        let floor = crate::mcp::guild_power::MIN_PLAYER_DRAW_MW;
        assert_eq!(unit_for(0, 500_000.0, Some(9e6)), ("struct", 500_000.0));
        assert_eq!(average(&[4e6, 6e6, 11e6]), Some(7e6));
        assert_eq!(average(&[]), None);
        // With replicants: their average draw…
        assert_eq!(unit_for(3, 500_000.0, Some(9e6)), ("replicant", 9e6));
        // …never below the replication floor, and the floor when unmeasured.
        assert_eq!(unit_for(3, 500_000.0, Some(1e6)), ("replicant", floor));
        assert_eq!(unit_for(3, 500_000.0, None), ("replicant", floor));
    }

    #[test]
    fn the_substation_id_is_read_from_under_player() {
        // The LCD's real shape: the player's own fields nest under `Player`.
        let lcd = json!({ "Player": { "id": "1-194", "substationId": "4-1" }, "gridAttributes": { "connectionCapacity": "0" } });
        assert_eq!(substation_of(&lcd), "4-1");
        assert_eq!(substation_of(&json!({ "substationId": "4-9" })), "4-9");
        assert_eq!(substation_of(&json!({ "Player": {} })), "");
        assert!(nz(-0.0).is_sign_positive());
    }

    #[test]
    fn index_orders_ids_numerically() {
        assert!(index_of("6-100") > index_of("6-99"));
    }

    #[test]
    fn pause_classes() {
        assert_eq!(pause_class("Starfighter", "fleet"), 0);
        assert_eq!(pause_class("Planetary Defense Cannon", "planet"), 1);
        assert_eq!(pause_class("Ore Refinery", "planet"), 2);
    }
}
