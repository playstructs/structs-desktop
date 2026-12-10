//! Shared scaffolding for the native auto-loops (`auto_harvest`, `auto_build`).
//! The loops each fan out a per-player body across the vplayer roster; this
//! module holds the one piece they share today — a bounded-concurrency runner —
//! so a long scan touches every player in the same wave instead of serially
//! (which starved the tail cohort).

use serde_json::Value;
use std::collections::HashMap;
use std::future::Future;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};
use tokio::task::JoinSet;

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::types::PlayerId;

// ── Shared JSON coercion helpers ──
// The chain/guild APIs return numerics as either JSON numbers or strings and
// booleans as either bools or "true"/"false" strings; these normalize both.

/// Coerce an optional JSON value to f64 (number or numeric string), else 0.0.
pub fn parse_f64(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::String(s)) => s.parse().unwrap_or(0.0),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        _ => 0.0,
    }
}

/// Coerce an optional JSON value to bool (`true` or "true"), else false.
pub fn parse_bool(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => s.eq_ignore_ascii_case("true"),
        _ => false,
    }
}

/// Read a u64 sub-field (number or numeric string) from an optional JSON object,
/// else 0 — used for the block-anchor / lastAction fields.
pub fn read_u64_field(v: Option<&Value>, field: &str) -> u64 {
    crate::mcp::types::numeric_u64(v.and_then(|x| x.get(field))).unwrap_or(0)
}

/// Read a PLANET entity's shared ore clock — the block a MINE or REFINE proof
/// anchors on. Zero means the clock is clear and there is nothing to hash.
///
/// Chain v0.21.0 moved these clocks off the struct and onto the planet: one
/// clock per planet, shared by every eligible rig standing on it. The struct's
/// own `blockStartOre*` fields survive for wire compatibility and permanently
/// read 0, so a reader still pointed at the struct anchors on 0 and silently
/// does no work — which is exactly how the harvest leg went dark for 38 hours
/// after the upgrade. Route every ore anchor read through here so there is one
/// place to change if the clock ever moves again.
pub fn planet_ore_anchor(planet: Option<&Value>, kind: crate::mcp::types::TaskType) -> u64 {
    let Some(field) = kind.planet_clock_attr() else { return 0 };
    planet.map(|p| crate::mcp::types::EntityView::new(p).planet_block(field).get()).unwrap_or(0)
}

/// Struct type id as a string, from `"type"` or the `"struct_type"` fallback,
/// accepting either a JSON number or string. Empty when neither is present.
pub fn extract_type_id(s: &Value) -> String {
    s.get("type")
        .or_else(|| s.get("struct_type"))
        .map(|x| match x {
            Value::Number(n) => n.to_string(),
            Value::String(t) => t.clone(),
            _ => String::new(),
        })
        .unwrap_or_default()
}

/// Resolve a player's OWN struct ids from its planet + fleet entity slot arrays.
///
/// The guild `struct/list/owner` AND `struct/list/location` endpoints are broken:
/// both IGNORE their filter path segment and return a global page-1 of ALL
/// structs (verified live — querying any owner/location returns the same first
/// 100 struct ids, `total` ≈ every struct in the game). So they cannot enumerate
/// a specific vplayer's structs, which silently broke auto_harvest/auto_defend
/// (they scanned other players' structs) and made auto_build over-build.
///
/// Planets and fleets, however, list their occupant struct ids directly in the
/// `land`/`water`/`air`/`space` slot arrays of their ENTITY (LCD data, which we
/// read correctly). Union those and you have exactly the player's structs.
/// Returns `[]` on any resolve error (caller treats it as "nothing to act on").
/// ANY: half a player is not a smaller player. A fleet that failed to read used
/// to leave the planet's structs standing alone, which reads as "no Command
/// Ship" and as empty slots, and both get built into.
pub async fn player_struct_ids(client: &CosmosClient, pid: &str) -> Vec<String> {
    try_player_struct_ids(client, pid).await.unwrap_or_default()
}

pub(crate) async fn try_player_struct_ids(client: &CosmosClient, pid: &str) -> Result<Vec<String>, String> {
    let mut ids = Vec::new();
    let player = client.query_entity("player", pid).await?;
    let p = Some(player.get("Player").filter(|p| p.is_object()).ok_or("Player entity missing from inventory response")?);
    let planet_id = p
        .and_then(|x| x.get("planetId"))
        .and_then(|x| x.as_str())
        .unwrap_or("");
    let fleet_id = p
        .and_then(|x| x.get("fleetId"))
        .and_then(|x| x.as_str())
        .unwrap_or("");
    for (kind, wrapper, loc) in [
        ("planet", "Planet", planet_id),
        ("fleet", "Fleet", fleet_id),
    ] {
        if loc.is_empty() {
            continue;
        }
        {
            let e = client.query_entity(kind, loc).await?;
            let obj = Some(e.get(wrapper).filter(|o| o.is_object()).ok_or_else(|| format!("{wrapper} entity missing from inventory response"))?);
            for ambit in ["land", "water", "air", "space"] {
                if let Some(arr) = obj.and_then(|o| o.get(ambit)).and_then(|a| a.as_array()) {
                    for v in arr {
                        if let Some(s) = v.as_str() {
                            if !s.is_empty() {
                                ids.push(s.to_string());
                            }
                        }
                    }
                }
            }
            // The fleet's Command Ship lives in the `commandStruct` field, NOT in
            // the land/water/air/space slot arrays. Without this the resolver never
            // sees it, so callers thought the player had no Command Ship — auto_build
            // kept trying to build a second one (a 1-per-player struct → endless
            // "cannot handle new load (required:1, available:1)" count-cap rejects)
            // and auto_defend couldn't protect it. Include it explicitly.
            if kind == "fleet" {
                if let Some(cs) = obj.and_then(|o| o.get("commandStruct")).and_then(|c| c.as_str()) {
                    if !cs.is_empty() {
                        ids.push(cs.to_string());
                    }
                }
            }
        }
    }
    // De-dup (order-preserving) in case a struct is ever listed in both a slot
    // array and commandStruct — avoids double-querying it in player_structs.
    let mut seen = std::collections::HashSet::new();
    ids.retain(|id| seen.insert(id.clone()));
    Ok(ids)
}

/// Like [`player_struct_ids`], but returns each struct as a FLAT, list-shaped
/// item — the snake_case shape the auto-loops used to get from the (broken)
/// guild struct-list: `id`, `type`, `type_name`, `location_type`,
/// `operating_ambit`, `slot`, `is_destroyed`. Built by reading each struct's
/// ENTITY (one LCD read per struct) and remapping its camelCase fields. Use this
/// where a loop needs per-struct location/ambit/slot/type_name (auto_build slot
/// detection, auto_defend combat-struct classification); use `player_struct_ids`
/// where the loop re-queries the entity itself anyway (auto_harvest).
///
/// Like it, `[]` when any of it could not be read. A struct the chain has
/// pruned is not a failure; it is simply not there.
pub async fn player_structs(client: &CosmosClient, pid: &str) -> Vec<Value> {
    try_player_structs(client, pid).await.unwrap_or_default()
}

async fn try_player_structs(client: &CosmosClient, pid: &str) -> Result<Vec<Value>, String> {
    let ids = try_player_struct_ids(client, pid).await?;
    let mut out = Vec::with_capacity(ids.len());
    for sid in ids {
        let e = match client.query_entity("struct", &sid).await {
            Ok(e) => e,
            Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => continue,
            Err(e) => return Err(e),
        };
        let s = e.get("Struct");
        let sa = e.get("structAttributes");
        let get = |k: &str| s.and_then(|x| x.get(k)).cloned().unwrap_or(Value::Null);
        out.push(serde_json::json!({
            "id": get("id"),
            "type": get("type"),
            "type_name": get("type_name"),
            "location_type": get("locationType"),
            // Combat is co-located: a struct can only be attacked by something at
            // the same planet (the raider's fleet parks there), so shooter
            // selection needs the location id, not just its kind.
            "location_id": get("locationId"),
            "operating_ambit": get("operatingAmbit"),
            // LCD numerics are STRINGS ("slot": "1"); coerce to a real number
            // here so consumers' as_u64() works. A raw copy made every struct
            // read as slot 0 → auto_build picked "free" slot 1 on planets whose
            // slot 1 was occupied → a permanent chain-reject loop (3.6k dead
            // txs/hour across the fleet before structs_system surfaced it).
            "slot": read_u64_field(s, "slot"),
            "is_destroyed": Value::Bool(parse_bool(sa.and_then(|x| x.get("isDestroyed")))),
            // Built vs still-under-construction — auto_build's command-first
            // gate needs to know a replacement Command Ship isn't online yet.
            "is_built": Value::Bool(parse_bool(sa.and_then(|x| x.get("isBuilt")))),
        }));
    }
    Ok(out)
}

/// Per-key back-off with doubling, for work the chain refuses for a reason that
/// does not change by asking again. Keyed on the smallest thing that is being
/// refused (an edge, a build, a target), so one bad item steps aside instead of
/// holding up everything behind it.
pub struct Backoff {
    base_ms: f64,
    max_ms: f64,
    keys: Mutex<HashMap<String, (f64, u32)>>,
}

impl Backoff {
    pub fn new(base_ms: f64, max_ms: f64) -> Self {
        Self { base_ms, max_ms, keys: Mutex::new(HashMap::new()) }
    }

    /// May `key` be tried now?
    pub fn ready(&self, key: &str) -> bool {
        self.ready_at(key, crate::hasher::types::now_millis())
    }

    fn ready_at(&self, key: &str, now: f64) -> bool {
        self.keys.lock().unwrap_or_else(|e| e.into_inner()).get(key).is_none_or(|(until, _)| now >= *until)
    }

    /// It was refused: wait, twice as long each time in a row.
    pub fn fail(&self, key: &str) {
        self.fail_at(key, crate::hasher::types::now_millis())
    }

    fn fail_at(&self, key: &str, now: f64) {
        let mut m = self.keys.lock().unwrap_or_else(|e| e.into_inner());
        // Long past its wait: an old grievance, not a streak.
        let max = self.max_ms;
        m.retain(|_, (until, _)| now - *until < max * 2.0);
        let e = m.entry(key.to_string()).or_insert((0.0, 0));
        let wait = (self.base_ms * 2f64.powi(e.1.min(16) as i32)).min(self.max_ms);
        *e = (now + wait, e.1.saturating_add(1));
    }

    /// It worked.
    pub fn clear(&self, key: &str) {
        self.keys.lock().unwrap_or_else(|e| e.into_inner()).remove(key);
    }
}

/// Proof completions the chain refused, by object. The anchor does not move on
/// a refusal, so the same proof would be ground and submitted again at once.
pub static COMPLETION_BACKOFF: LazyLock<Backoff> = LazyLock::new(|| Backoff::new(5.0 * 60_000.0, 2.0 * 3_600_000.0));

/// TTL'd cache behind [`player_structs`]. `player_structs` costs 3 + N LCD reads
/// per player, which is fine for a per-player loop body but ruinous for anything
/// that sweeps the WHOLE roster (180 vplayers ≈ 1,000+ requests per pass) —
/// exactly what team-wide strike planning and the combat loops need to do.
///
/// The cached data is composition (type / ambit / slot / built / destroyed),
/// which only changes when a struct is built or dies — both of which invalidate
/// explicitly. Anything needing live HP or `protectedStructIndex` must still
/// read the entity itself.
/// (fetched_at_ms, the player's structs).
type CachedStructs = (f64, Vec<Value>);
static STRUCTS_CACHE: LazyLock<Mutex<HashMap<String, CachedStructs>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Default freshness for the struct-composition cache (10 min).
pub const STRUCTS_CACHE_TTL_MS: f64 = 600_000.0;

/// [`player_structs`], memoised for `ttl_ms`. Use from roster-wide sweeps.
pub async fn player_structs_cached(client: &CosmosClient, pid: &str, ttl_ms: f64) -> Vec<Value> {
    let now = crate::hasher::types::now_millis();
    if let Ok(c) = STRUCTS_CACHE.lock() {
        if let Some((at, v)) = c.get(pid) {
            if now - *at < ttl_ms {
                return v.clone();
            }
        }
    }
    let fresh = player_structs(client, pid).await;
    // Don't cache an empty result: it's indistinguishable from a failed resolve,
    // and caching it would blind every sweep for the whole TTL.
    if !fresh.is_empty() {
        if let Ok(mut c) = STRUCTS_CACHE.lock() {
            c.insert(pid.to_string(), (now, fresh.clone()));
        }
    }
    fresh
}

/// Drop a player's cached composition — call after a build completes or a
/// struct is destroyed, so the next sweep sees the new fleet.
pub fn invalidate_player_structs(pid: &str) {
    if let Ok(mut c) = STRUCTS_CACHE.lock() {
        c.remove(pid);
    }
}

/// Is this struct still standing? The VERIFY read before an attack signs.
///
/// Shooters come from the composition cache above (10 minutes), and a hull
/// destroyed inside that window is still listed. The chain then refuses the
/// shot as "calling player (1-x) has no play permission": it checks play
/// permission against the missing struct's empty owner before it checks the
/// struct exists. 836 of those landed between 2026-12-01 and 12-05, all
/// sieges and responses firing dead hulls. Absent or destroyed answers false
/// and drops the owner's cached composition; a read that fails answers true
/// (unknown is not dead, and the chain still has the last word).
pub async fn struct_standing(client: &CosmosClient, sid: &str, owner: Option<&str>) -> bool {
    let standing = match client.query_entity("struct", sid).await {
        Ok(e) => standing_of(&e),
        Err(e) => !crate::mcp::cosmos_client::is_absent_object(&e),
    };
    if !standing {
        if let Some(o) = owner.filter(|o| !o.is_empty()) {
            invalidate_player_structs(o);
        }
    }
    standing
}

/// A struct entity read says the struct still stands. Pure.
pub fn standing_of(e: &Value) -> bool {
    !parse_bool(e.get("structAttributes").and_then(|a| a.get("isDestroyed")))
}

/// Drop every player's cached composition.
pub fn invalidate_all_player_structs() {
    if let Ok(mut c) = STRUCTS_CACHE.lock() {
        c.clear();
    }
}

// ── Scan reads: perception snapshot first, chain otherwise ──────────────────
//
// The auto-loops split their reads in two. SCAN reads decide which players
// and structs are candidates (fleet-wide, thousands per pass); VERIFY reads
// happen once per action, right before a sign, and always go to the chain.
// These helpers serve the SCAN half from `mcp::perception`'s whole-galaxy
// snapshot when it is fresh, and transparently fall back to the LCD when it
// is not (no snapshot yet, refresh failed, GRASS went quiet). A loop written
// against them behaves exactly as before until a snapshot exists, and never
// scans from a stale one.

/// A snapshot older than this is not scanned from, whatever GRASS says:
/// "two missed refreshes" at the base cadence. A snapshot on the stretched
/// cadence gets two of ITS intervals — see [`perception_max_age_ms`].
pub const PERCEPTION_MAX_AGE_MS: f64 = 2.0 * crate::mcp::perception::REFRESH_EVERY_MS;

/// Two missed refreshes, at whatever cadence the snapshot is on.
pub fn perception_max_age_ms(refresh_interval_ms: f64) -> f64 {
    2.0 * refresh_interval_ms
}
/// If no GRASS frame has ARRIVED for this long (block heartbeats count; a
/// quiet galaxy is not a dead feed), the feed is presumed dead (the
/// signing-bridge-death tell is exactly a decaying grass stream) and the
/// snapshot is treated as stale from that moment.
pub const PERCEPTION_MAX_EVENT_GAP_MS: f64 = 120_000.0;

/// Where a scan read was served from — surfaced in loop summaries so a
/// silent fallback to the chain is visible, not inferred from timings.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReadSource {
    Snapshot,
    Chain,
}

/// The freshness rule, pure so it is testable: a snapshot is scannable when
/// it is younger than `max_age_ms` AND the GRASS feed is alive —
/// either a frame landed within [`PERCEPTION_MAX_EVENT_GAP_MS`] or the
/// snapshot itself is younger than that gap (a quiet galaxy right after a
/// refresh is fine; a quiet feed an hour later is not).
pub fn perception_is_fresh(age_ms: f64, last_event_age_ms: Option<f64>, max_age_ms: f64) -> bool {
    if age_ms < 0.0 || age_ms >= max_age_ms {
        return false;
    }
    match last_event_age_ms {
        Some(gap) => gap < PERCEPTION_MAX_EVENT_GAP_MS,
        None => age_ms < PERCEPTION_MAX_EVENT_GAP_MS,
    }
}

/// Wait (bounded) for a scannable snapshot before a scan fans out.
///
/// Without this, a scan that starts before the launch refresh has landed
/// reads every player's structs from the chain: measured 2026-09-04, ~59,000
/// LCD requests in the first three minutes of a 0.1.330 launch — the single
/// worst thing this app does to the shared node, and it happened at EVERY
/// launch and guild switch. A refresh takes ~4 s from the guild and ~8 s from
/// the LCD; waiting for it costs one scan a few seconds. Returns whether the
/// snapshot is usable; a `false` means the caller's chain fallback will run,
/// and says so loudly.
pub async fn ensure_perception(client: &CosmosClient, loop_name: &'static str, max_wait_ms: f64) -> bool {
    if perception_usable_now() {
        return true;
    }
    let t0 = crate::hasher::types::now_millis();
    crate::mcp::perception::request_refresh(client);
    loop {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        if perception_usable_now() {
            let waited = crate::hasher::types::now_millis() - t0;
            if waited > 2_000.0 {
                crate::mcp::telemetry::tlog(
                    loop_name,
                    crate::mcp::telemetry::Sev::Info,
                    format!("waited {:.1}s for the perception snapshot before scanning", waited / 1000.0),
                );
            }
            return true;
        }
        if crate::hasher::types::now_millis() - t0 > max_wait_ms {
            crate::mcp::telemetry::tlog(
                loop_name,
                crate::mcp::telemetry::Sev::Warn,
                format!(
                    "perception snapshot still not scannable after {:.0}s — this scan reads the CHAIN per player (refreshing: {})",
                    max_wait_ms / 1000.0,
                    crate::mcp::perception::is_refreshing()
                ),
            );
            return false;
        }
        if !crate::mcp::perception::is_refreshing() && !perception_usable_now() {
            // The refresh finished without producing a usable snapshot (failed,
            // or the feed is quiet); kick another rather than idle out.
            crate::mcp::perception::request_refresh(client);
        }
    }
}

#[cfg(test)]
pub(crate) fn perception_usable_now_for_test() -> bool {
    perception_usable_now()
}

pub(crate) fn perception_usable_now() -> bool {
    let now = crate::hasher::types::now_millis();
    crate::mcp::perception::with_snapshot(|s| {
        // Liveness is "a frame arrived", heartbeats included — not "something
        // changed". See Snapshot::last_frame_ms for the lull that taught us.
        let last = s.last_frame_ms.max(s.last_event_ms);
        let gap = if last > 0.0 { Some(now - last) } else { None };
        perception_is_fresh(now - s.taken_ms, gap, perception_max_age_ms(crate::mcp::perception::refresh_interval_ms(s)))
    })
    .unwrap_or(false)
}

/// Scan-time entity read: `query_entity` shape, snapshot-first. `kind` is
/// one of `struct` / `planet` / `player` / `fleet`. An object the snapshot
/// does not know (created since the refresh, or pruned) falls through to the
/// chain, so a fresh id is never mistaken for a missing one.
pub async fn scan_entity(client: &CosmosClient, kind: &str, id: &str) -> Result<(Value, ReadSource), String> {
    if perception_usable_now() {
        let hit = crate::mcp::perception::with_snapshot(|s| match kind {
            "struct" => s.struct_entity(id),
            "planet" => s.planet_entity(id),
            "player" => s.player_entity(id),
            "fleet" => s.fleet_entity(id),
            _ => None,
        })
        .flatten();
        if let Some(v) = hit {
            return Ok((v, ReadSource::Snapshot));
        }
    }
    client.query_entity(kind, id).await.map(|v| (v, ReadSource::Chain))
}

/// Scan-time [`player_struct_ids`], snapshot-first.
pub async fn scan_player_struct_ids(client: &CosmosClient, pid: &str) -> (Vec<String>, ReadSource) {
    if perception_usable_now() {
        // An EMPTY answer from a snapshot that KNOWS the player is the answer
        // (a fresh vplayer with no planet yet has no structs). Falling to the
        // chain on "empty" turned every planet-less roster entry into a chain
        // read per scan — measured 2026-09-04 as the last ~32 LCD requests a
        // minute after everything else had moved off the node. Only a player
        // the snapshot has never heard of justifies a chain read.
        if let Some((known, ids)) =
            crate::mcp::perception::with_snapshot(|s| (s.player_row(pid).is_some(), s.player_struct_ids(pid)))
        {
            if known || !ids.is_empty() {
                return (ids, ReadSource::Snapshot);
            }
        }
    }
    (player_struct_ids(client, pid).await, ReadSource::Chain)
}

/// Scan-time [`player_structs`], snapshot-first.
pub async fn scan_player_structs(client: &CosmosClient, pid: &str) -> (Vec<Value>, ReadSource) {
    if perception_usable_now() {
        if let Some((known, v)) =
            crate::mcp::perception::with_snapshot(|s| (s.player_row(pid).is_some(), s.player_structs(pid)))
        {
            if known || !v.is_empty() {
                return (v, ReadSource::Snapshot);
            }
        }
    }
    (player_structs(client, pid).await, ReadSource::Chain)
}

/// VERIFY read: always the chain, and the result is folded back into the
/// snapshot so the next scan already reflects it. Use this for the one read
/// a loop does right before signing.
pub async fn verify_struct_entity(client: &CosmosClient, sid: &str) -> Result<Value, String> {
    let v = client.query_entity("struct", sid).await?;
    crate::mcp::perception::absorb_struct_entity(&v);
    Ok(v)
}

/// Max player bodies in flight per scan. Each body does a handful of LCD reads
/// and possibly one webview sign, so this also caps simultaneous LCD requests
/// and sign events. 8–12 is the working band. This is the CEILING; the live
/// value is `effective_max_concurrent()`, which AIMD-adjusts itself downward
/// when the node shows pressure (429s/timeouts) and recovers one step per
/// clean scan — no more manual constant-editing when the endpoint struggles.
pub const MAX_CONCURRENT_PLAYERS: usize = 10;

/// AIMD floor — never drop below this or long scans starve entirely.
pub const MIN_CONCURRENT_PLAYERS: usize = 2;
/// Halve when this many pressure failures land inside the window…
const FAILURE_WINDOW_MS: f64 = 60_000.0;
const FAILURES_TO_HALVE: usize = 3;
/// …but at most once per window (debounce), so one burst = one halving.
static EFFECTIVE_MAX: AtomicUsize = AtomicUsize::new(MAX_CONCURRENT_PLAYERS);
static RECENT_FAILURES: std::sync::LazyLock<std::sync::Mutex<std::collections::VecDeque<f64>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::VecDeque::new()));
static LAST_HALVE_MS: std::sync::LazyLock<std::sync::Mutex<f64>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(0.0));

/// The live fan-out cap. Loops pass this (not `MAX_CONCURRENT_PLAYERS`) to
/// `for_each_player_concurrent`.
pub fn effective_max_concurrent() -> usize {
    EFFECTIVE_MAX.load(Ordering::Relaxed)
}

/// Endpoint-pressure signal (429 / timeout / bridge failure), fed by
/// `tx_retry` and `CosmosClient`. Multiplicative decrease: halve (floor
/// MIN_CONCURRENT_PLAYERS) when failures cluster.
pub fn report_failure() {
    let now = crate::hasher::types::now_millis();
    let mut window = RECENT_FAILURES.lock().unwrap();
    window.push_back(now);
    while window.front().is_some_and(|t| now - *t > FAILURE_WINDOW_MS) {
        window.pop_front();
    }
    if window.len() >= FAILURES_TO_HALVE {
        let mut last = LAST_HALVE_MS.lock().unwrap();
        if now - *last >= FAILURE_WINDOW_MS {
            *last = now;
            let cur = EFFECTIVE_MAX.load(Ordering::Relaxed);
            let next = (cur / 2).max(MIN_CONCURRENT_PLAYERS);
            if next < cur {
                EFFECTIVE_MAX.store(next, Ordering::Relaxed);
                crate::mcp::capacity::adjust(
                    crate::mcp::capacity::Resource::Reads,
                    "max_concurrent",
                    cur as u64,
                    next as u64,
                    format!("endpoint pressure: {} failures in a minute", window.len()),
                );
            }
        }
    }
}

/// Additive increase: a scan finished with zero errors → +1 toward the ceiling.
pub fn report_clean_scan() {
    let cur = EFFECTIVE_MAX.load(Ordering::Relaxed);
    if cur < MAX_CONCURRENT_PLAYERS {
        EFFECTIVE_MAX.store(cur + 1, Ordering::Relaxed);
        crate::mcp::capacity::adjust(crate::mcp::capacity::Resource::Reads, "max_concurrent", cur as u64, cur as u64 + 1, "clean scan");
    }
}

/// Pressure failures (429 / timeout / bridge) seen in the last minute.
pub fn recent_pressure_failures() -> usize {
    let now = crate::hasher::types::now_millis();
    RECENT_FAILURES.lock().map(|w| w.iter().filter(|t| now - **t <= FAILURE_WINDOW_MS).count()).unwrap_or(0)
}

/// Run `body` for every target with at most `max` in flight. Each task gets an
/// owned target; bodies are independent (no shared borrows). A panicking body is
/// logged, not propagated, so one bad player can't abort the wave.
pub async fn for_each_player_concurrent<T, F, Fut>(targets: Vec<T>, max: usize, body: F)
where
    T: Send + 'static,
    F: Fn(T) -> Fut + Send + Sync + Clone + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    let max = max.max(1);
    let mut it = targets.into_iter();
    let mut set: JoinSet<()> = JoinSet::new();
    for _ in 0..max {
        // prime up to `max`
        match it.next() {
            Some(t) => {
                let b = body.clone();
                set.spawn(async move { b(t).await });
            }
            None => break,
        }
    }
    while let Some(res) = set.join_next().await {
        // steady state: drain one, admit one
        if let Err(e) = res {
            eprintln!("[loop_util] player task failed: {e}");
        }
        if let Some(t) = it.next() {
            let b = body.clone();
            set.spawn(async move { b(t).await });
        }
    }
}

/// Like [`for_each_player_concurrent`], but collects each body's return value.
/// Ordering is NOT preserved (results arrive as tasks finish); a panicking body
/// is logged and simply contributes no result.
pub async fn map_concurrent<T, R, F, Fut>(targets: Vec<T>, max: usize, body: F) -> Vec<R>
where
    T: Send + 'static,
    R: Send + 'static,
    F: Fn(T) -> Fut + Send + Sync + Clone + 'static,
    Fut: Future<Output = R> + Send + 'static,
{
    let max = max.max(1);
    let mut it = targets.into_iter();
    let mut set: JoinSet<R> = JoinSet::new();
    let mut out = Vec::new();
    for _ in 0..max {
        match it.next() {
            Some(t) => {
                let b = body.clone();
                set.spawn(async move { b(t).await });
            }
            None => break,
        }
    }
    while let Some(res) = set.join_next().await {
        match res {
            Ok(r) => out.push(r),
            Err(e) => eprintln!("[loop_util] mapped task failed: {e}"),
        }
        if let Some(t) = it.next() {
            let b = body.clone();
            set.spawn(async move { b(t).await });
        }
    }
    out
}


// ── Per-block charge ledger ──────────────────────────────────────────────────
//
// A player may take ONE charged action per block. Our loops do not know about
// each other, and `auto_build`/`auto_defend`/`auto_harvest` all start within
// milliseconds and sweep the same roster concurrently for minutes — so two of
// them routinely reach the same player inside one block. The loser gets
// chain code **2022 "player has zero charge this block (already discharged)"**.
//
// Measured 2026-08-18: 24 such rejects in one hour from `auto_defend` alone,
// always the same handful of players (1-635, 1-566, 1-571, 1-324, 1-1038) —
// a guaranteed-loss race repeated every scan, each costing a signing slot and
// a transaction attempt for nothing.
//
// So charged actions are recorded centrally as they succeed, and a loop can ask
// whether a player has already spent this block before trying.

/// A block is ~5.28 s; round up so a marginally slow read still suppresses the
/// duplicate rather than letting it through to a certain reject.
pub const BLOCK_WINDOW_MS: f64 = 6_000.0;

/// Message types that consume a player's once-per-block charge — the
/// chain's own list (`mirror::rules::DISCHARGING`, read from the keeper's
/// handlers). `MsgFleetMove` is not one: the chain neither checks nor spends
/// charge for it, so reserving charge for a fleet move only delayed it.
pub fn is_charged_type(type_url: &str) -> bool {
    crate::mirror::rules::discharges(type_url)
}

static CHARGE_LEDGER: LazyLock<Mutex<HashMap<String, f64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Record that `player_id` has spent its charge for this block.
pub fn note_charged_action(player_id: &PlayerId) {
    let player_id = player_id.as_str();
    if let Ok(mut m) = CHARGE_LEDGER.lock() {
        let now = crate::hasher::types::now_millis();
        // Opportunistic sweep so a long-running process does not accumulate an
        // entry per player forever.
        if m.len() > 4096 {
            m.retain(|_, at| now - *at < BLOCK_WINDOW_MS);
        }
        m.insert(player_id.to_string(), now);
    }
}

/// Charged signs that are QUEUED or IN FLIGHT, per player. A sign waits in
/// the admission gate (measured ~26 s at 17 deep) and then a full block for
/// inclusion, and the ledger above is stamped only when it lands — so for
/// half a minute a second loop verifying the same player saw a clean ledger,
/// passed its own pre-sign check, and queued a tx the chain was certain to
/// reject ("required charge of 8 but player only had 6": 12 in 45 min, each a
/// wasted 6 s sign slot AND a 30-minute initiate backoff). This set closes
/// that window: reserve at enqueue, release when the attempt is over.
static PENDING_CHARGE: LazyLock<Mutex<HashMap<String, usize>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// RAII reservation of a player's charge for one queued sign. Dropping it
/// (success, failure, cancel) releases the reservation; `acted_this_block`
/// is true for the player while any reservation is alive.
pub struct ChargeReservation(String);

impl Drop for ChargeReservation {
    fn drop(&mut self) {
        if let Ok(mut m) = PENDING_CHARGE.lock() {
            match m.get_mut(&self.0) {
                Some(n) if *n > 1 => *n -= 1,
                _ => {
                    m.remove(&self.0);
                }
            }
        }
    }
}

/// Reserve `player_id`'s charge for a sign that is about to be queued.
pub fn reserve_charge(player_id: &PlayerId) -> Option<ChargeReservation> {
    let player_id = player_id.as_str();
    if let Ok(mut m) = PENDING_CHARGE.lock() {
        *m.entry(player_id.to_string()).or_insert(0) += 1;
    }
    Some(ChargeReservation(player_id.to_string()))
}

/// Live charge reservations for a player (ours included).
pub fn charge_reservations(player_id: &PlayerId) -> usize {
    PENDING_CHARGE.lock().map(|m| m.get(player_id.as_str()).copied().unwrap_or(0)).unwrap_or(0)
}

// ── Accepted but not yet in a block (async signing) ─────────────────────────
//
// In `native_async` a success means the node ACCEPTED the tx, not that it
// landed. The ledger above was stamped at acceptance, its 6 s window ran out
// before the tx's block, and the next loop's charged action for the same
// player went out into a certain code 2022 "zero charge this block": 124 in
// the first hour of async on 2026-11-08, every one paired with a sibling
// accepted ~6 s earlier. So an async charged tx holds its player until the
// settler reports it in a block (or gives up on it), and the block window
// then starts from THAT moment.

/// Longest an accepted tx can hold its player — the settler's own give-up.
pub const AWAITING_BLOCK_MAX_MS: f64 = 90_000.0;

/// Upper-case tx hash → (player id, accepted at ms).
static AWAITING_BLOCK: LazyLock<Mutex<HashMap<String, (String, f64)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// A charged tx for `player_id` was accepted but has not landed yet.
pub fn note_charged_unlanded(player_id: &PlayerId, tx_hash: &str) {
    if let Ok(mut m) = AWAITING_BLOCK.lock() {
        let now = crate::hasher::types::now_millis();
        m.retain(|_, (_, at)| now - *at < AWAITING_BLOCK_MAX_MS);
        m.insert(tx_hash.to_ascii_uppercase(), (player_id.as_str().to_string(), now));
    }
}

/// The settler has seen `tx_hash` in a block (or given up on it). If it was a
/// charged tx, its player's block window starts now.
pub fn charged_tx_settled(tx_hash: &str) {
    let player = AWAITING_BLOCK.lock().ok().and_then(|mut m| m.remove(&tx_hash.to_ascii_uppercase())).map(|(p, _)| p);
    if let Some(p) = player {
        if let Ok(mut m) = CHARGE_LEDGER.lock() {
            m.insert(p, crate::hasher::types::now_millis());
        }
    }
}

fn awaiting_block(player_id: &str) -> bool {
    let now = crate::hasher::types::now_millis();
    AWAITING_BLOCK
        .lock()
        .map(|m| m.values().any(|(p, at)| p == player_id && now - *at < AWAITING_BLOCK_MAX_MS))
        .unwrap_or(false)
}

/// A charged action of this player's LANDED within the last block window, or
/// was accepted and has not landed yet.
pub fn charged_this_block(player_id: &PlayerId) -> bool {
    let player_id = player_id.as_str();
    if awaiting_block(player_id) {
        return true;
    }
    CHARGE_LEDGER
        .lock()
        .map(|m| {
            m.get(player_id)
                .is_some_and(|at| crate::hasher::types::now_millis() - *at < BLOCK_WINDOW_MS)
        })
        .unwrap_or(false)
}

/// Has this player already taken — or queued — its one charged action this
/// block?
pub fn acted_this_block(player_id: &PlayerId) -> bool {
    if PENDING_CHARGE.lock().map(|m| m.contains_key(player_id.as_str())).unwrap_or(false) {
        return true;
    }
    charged_this_block(player_id)
}

/// Wait (up to `max_ms`) for a player's charged-action window to be free —
/// no reservation alive and no charged action landed this block — then
/// reserve it. Returns None only when the wait ran out.
pub async fn reserve_charge_when_free(player_id: &PlayerId, max_ms: u64) -> Option<ChargeReservation> {
    let t0 = crate::hasher::types::now_millis();
    loop {
        if !acted_this_block(player_id) {
            return reserve_charge(player_id);
        }
        if crate::hasher::types::now_millis() - t0 > max_ms as f64 {
            return None;
        }
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
}

/// Test helper: a PlayerId from a literal.
#[cfg(test)]
pub(crate) fn test_pid(s: &str) -> PlayerId {
    PlayerId::parse(s).unwrap()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_struct_read_stands_until_it_says_destroyed() {
        use serde_json::json;
        assert!(super::standing_of(&json!({ "Struct": { "id": "5-1" }, "structAttributes": { "isDestroyed": false } })));
        assert!(super::standing_of(&json!({ "Struct": { "id": "5-1" } })), "no attribute read is not a kill");
        assert!(!super::standing_of(&json!({ "Struct": { "id": "5-1" }, "structAttributes": { "isDestroyed": true } })));
        assert!(!super::standing_of(&json!({ "structAttributes": { "isDestroyed": "true" } })), "the LCD's string bools too");
    }

    #[test]
    fn a_refused_key_waits_longer_each_time_and_alone() {
        let b = Backoff::new(1_000.0, 8_000.0);
        assert!(b.ready_at("a", 0.0));
        for (n, wait) in [(0, 1_000.0), (1, 2_000.0), (2, 4_000.0), (3, 8_000.0), (4, 8_000.0)] {
            let t = n as f64 * 8_000.0;
            b.fail_at("a", t);
            assert!(!b.ready_at("a", t + wait - 1.0), "refusal {n}");
            assert!(b.ready_at("a", t + wait), "refusal {n}");
        }
        assert!(b.ready_at("b", 0.0), "one key's refusals are its own");
        b.clear("a");
        assert!(b.ready_at("a", 0.0));
    }

    #[test]
    fn charged_types_and_reservation_counts() {
        use super::*;
        assert!(is_charged_type("/structs.structs.MsgStructBuildInitiate"));
        assert!(is_charged_type("/structs.structs.MsgStructActivate"));
        assert!(!is_charged_type("/structs.structs.MsgFleetMove"));
        let pid = crate::mcp::loop_util::test_pid("1-778103");
        assert_eq!(charge_reservations(&pid), 0);
        let a = reserve_charge(&pid).unwrap();
        let b = reserve_charge(&pid).unwrap();
        assert_eq!(charge_reservations(&pid), 2, "two loops queued for one player are visible to each other");
        drop(a);
        assert_eq!(charge_reservations(&pid), 1);
        drop(b);
        assert_eq!(charge_reservations(&pid), 0);
        assert!(!charged_this_block(&pid));
        note_charged_action(&pid);
        assert!(charged_this_block(&pid));
    }

    /// An async charged tx holds its player from acceptance until the
    /// settler sees it, however long that takes; then the block window runs.
    #[test]
    fn an_accepted_tx_holds_its_player_until_it_lands() {
        use super::*;
        let pid = crate::mcp::loop_util::test_pid("1-778101");
        let other = crate::mcp::loop_util::test_pid("1-778102");
        assert!(!acted_this_block(&pid));
        note_charged_unlanded(&pid, "abcd01");
        assert!(acted_this_block(&pid), "accepted, not landed: still busy");
        assert!(charged_this_block(&pid), "the gate-exit recheck sees it too");
        assert!(!acted_this_block(&other), "per player");
        charged_tx_settled("ABCD01");
        assert!(charged_this_block(&pid), "landed just now: the block window starts from the landing");
        // A block later the player is free.
        CHARGE_LEDGER.lock().unwrap().insert(pid.as_str().to_string(), crate::hasher::types::now_millis() - BLOCK_WINDOW_MS - 1.0);
        assert!(!acted_this_block(&pid), "settled and a block has passed");
        charged_tx_settled("ffff99"); // unknown hash: no-op
    }

    #[test]
    fn a_context_names_a_player_or_reserves_nothing() {
        use crate::mcp::types::Context;
        assert_eq!(Context::parse("auto_defend:1-635").player(), Some(&crate::mcp::loop_util::test_pid("1-635")));
        assert_eq!(Context::parse("auto_build:1-2477").player(), Some(&crate::mcp::loop_util::test_pid("1-2477")));
        assert_eq!(Context::parse("pow_complete:5-234309").player(), None, "a struct id is not a player");
        assert_eq!(Context::parse("pow_complete:").player(), None);
        assert_eq!(Context::parse("nocolon").player(), None);
        // Built the typed way, a struct cannot even be offered as the player.
        assert_eq!(Context::completion(&crate::mcp::types::StructId::parse("5-234309").unwrap(), crate::mcp::types::TaskType::Mine).player(), None);
    }

    /// Chain v0.21.0 moved the ore clocks from the struct to the planet. The
    /// struct's fields survive and read 0 forever, so a reader left pointed at
    /// them anchors on 0 — and every caller treats 0 as "no cycle, skip". That
    /// is silent: no error, no rejected tx, just a harvest loop scanning 28,812
    /// players an hour and starting nothing, for 38 hours before anyone noticed.
    /// These assertions pin the container so the regression can't come back
    /// wearing the same disguise.
    #[test]
    fn ore_anchor_comes_from_the_planet_not_the_struct() {
        use super::planet_ore_anchor;
        let planet = serde_json::json!({
            "planetAttributes": {
                "blockStartOreMine": "2273508",
                "blockStartOreRefine": "2275440",
            }
        });
        // Numeric strings are what the LCD actually returns for these.
        assert_eq!(planet_ore_anchor(Some(&planet), crate::mcp::types::TaskType::Mine), 2_273_508);
        assert_eq!(planet_ore_anchor(Some(&planet), crate::mcp::types::TaskType::Refine), 2_275_440);

        // A STRUCT entity must never satisfy an ore anchor read, even though it
        // still carries the retired fields — this is the exact shape the chain
        // returns for a live, online, actively-refining rig.
        let struct_entity = serde_json::json!({
            "structAttributes": {
                "blockStartOreMine": "0",
                "blockStartOreRefine": "0",
                "isOnline": true,
            }
        });
        assert_eq!(planet_ore_anchor(Some(&struct_entity), crate::mcp::types::TaskType::Mine), 0);
        assert_eq!(planet_ore_anchor(Some(&struct_entity), crate::mcp::types::TaskType::Refine), 0);

        // Non-ore task types have their anchors elsewhere and must not be
        // silently answered with an ore clock.
        assert_eq!(planet_ore_anchor(Some(&planet), crate::mcp::types::TaskType::Build), 0);
        assert_eq!(planet_ore_anchor(Some(&planet), crate::mcp::types::TaskType::Raid), 0);
        assert_eq!(planet_ore_anchor(None, crate::mcp::types::TaskType::Mine), 0);
    }

    /// The live failure: auto_build and auto_defend sweep the same roster
    /// concurrently, both reach one player inside a block, and the loser gets
    /// chain code 2022 "already discharged". 24 rejects in an hour, always the
    /// same players.
    #[test]
    fn a_player_that_spent_its_charge_is_skipped_until_the_next_block() {
        assert!(!acted_this_block(&crate::mcp::loop_util::test_pid("1-571")));
        note_charged_action(&crate::mcp::loop_util::test_pid("1-571"));
        assert!(acted_this_block(&crate::mcp::loop_util::test_pid("1-571")), "second loop must defer, not race");
        assert!(!acted_this_block(&crate::mcp::loop_util::test_pid("1-999")), "per player, not global");
    }

    #[test]
    fn only_charged_message_types_consume_the_block() {
        assert!(is_charged_type("/structs.structs.MsgStructDefenseSet"));
        assert!(is_charged_type("/structs.structs.MsgStructBuildInitiate"));
        // The chain neither checks nor spends charge for a fleet move
        // (msg_server_fleet_move.go); reserving for one only delayed it.
        assert!(!is_charged_type("/structs.structs.MsgFleetMove"));
        assert!(is_charged_type("/structs.structs.MsgStructStealthActivate"));
        assert!(is_charged_type("/structs.structs.MsgStructTrash"));
        // Free traffic must never suppress a later charged action.
        assert!(!is_charged_type("/structs.structs.MsgPermissionGrantOnObject"));
        assert!(!is_charged_type("/cosmos.bank.v1beta1.MsgSend"));
    }

    #[test]
    fn player_id_is_read_from_the_telemetry_context() {
        use crate::mcp::types::Context;
        assert_eq!(Context::parse("auto_defend:1-635").player(), Some(&crate::mcp::loop_util::test_pid("1-635")));
        assert_eq!(Context::parse("auto_raid_abort:1-2308").player(), Some(&crate::mcp::loop_util::test_pid("1-2308")));
        assert_eq!(Context::parse("auto_harvest").player(), None);
        assert_eq!(Context::parse("launch:").player(), None);
    }

    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    /// Peak in-flight bodies must never exceed the cap, and every target runs.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn respects_concurrency_cap() {
        let cap = 3usize;
        let n = 50usize;
        let cur = Arc::new(AtomicUsize::new(0));
        let peak = Arc::new(AtomicUsize::new(0));
        let done = Arc::new(AtomicUsize::new(0));

        let targets: Vec<usize> = (0..n).collect();
        let (cur_b, peak_b, done_b) = (cur.clone(), peak.clone(), done.clone());
        for_each_player_concurrent(targets, cap, move |_t| {
            let (cur, peak, done) = (cur_b.clone(), peak_b.clone(), done_b.clone());
            async move {
                let now = cur.fetch_add(1, Ordering::SeqCst) + 1;
                // Raise the watermark to the highest simultaneous count observed.
                peak.fetch_max(now, Ordering::SeqCst);
                tokio::task::yield_now().await;
                tokio::time::sleep(std::time::Duration::from_millis(2)).await;
                cur.fetch_sub(1, Ordering::SeqCst);
                done.fetch_add(1, Ordering::SeqCst);
            }
        })
        .await;

        assert_eq!(done.load(Ordering::SeqCst), n, "every target ran");
        assert!(peak.load(Ordering::SeqCst) <= cap, "peak concurrency exceeded cap");
        assert_eq!(cur.load(Ordering::SeqCst), 0, "all bodies drained");
    }

    /// A body that panics is logged, not propagated — the wave still completes.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn panicking_body_does_not_abort_wave() {
        let done = Arc::new(AtomicUsize::new(0));
        let targets: Vec<usize> = (0..10).collect();
        let done_b = done.clone();
        for_each_player_concurrent(targets, 4, move |t| {
            let done = done_b.clone();
            async move {
                if t == 3 {
                    panic!("boom");
                }
                done.fetch_add(1, Ordering::SeqCst);
            }
        })
        .await;
        assert_eq!(done.load(Ordering::SeqCst), 9, "one panic, nine completions");
    }
}

#[cfg(test)]
mod perception_shim_tests {
    use super::*;

    #[test]
    fn a_young_snapshot_with_a_live_feed_is_fresh() {
        assert!(perception_is_fresh(60_000.0, Some(5_000.0), PERCEPTION_MAX_AGE_MS));
    }

    #[test]
    fn a_young_snapshot_with_no_frames_yet_is_fresh_until_the_gap_elapses() {
        assert!(perception_is_fresh(30_000.0, None, PERCEPTION_MAX_AGE_MS));
        assert!(!perception_is_fresh(PERCEPTION_MAX_EVENT_GAP_MS + 1.0, None, PERCEPTION_MAX_AGE_MS), "quiet feed, snapshot past the gap");
    }

    #[test]
    fn a_dead_feed_makes_any_snapshot_stale() {
        assert!(!perception_is_fresh(60_000.0, Some(PERCEPTION_MAX_EVENT_GAP_MS), PERCEPTION_MAX_AGE_MS));
        assert!(!perception_is_fresh(60_000.0, Some(3_600_000.0), PERCEPTION_MAX_AGE_MS));
    }

    #[test]
    fn an_old_snapshot_is_stale_even_with_a_live_feed() {
        assert!(!perception_is_fresh(PERCEPTION_MAX_AGE_MS, Some(1_000.0), PERCEPTION_MAX_AGE_MS));
        assert!(!perception_is_fresh(-1.0, Some(1_000.0), PERCEPTION_MAX_AGE_MS), "clock skew never counts as fresh");
    }

    #[test]
    fn a_stretched_snapshot_is_scannable_past_the_base_limit_but_still_needs_a_live_feed() {
        let stretched = perception_max_age_ms(crate::mcp::perception::REFRESH_STRETCHED_MS);
        let age = 45.0 * 60_000.0;
        assert!(!perception_is_fresh(age, Some(1_000.0), PERCEPTION_MAX_AGE_MS), "base cadence: 45 min is two missed refreshes");
        assert!(perception_is_fresh(age, Some(1_000.0), stretched), "stretched cadence: 45 min is on schedule");
        assert!(!perception_is_fresh(age, Some(PERCEPTION_MAX_EVENT_GAP_MS), stretched), "a dead feed still stales it");
        assert!(!perception_is_fresh(stretched, Some(1_000.0), stretched));
    }
}

#[cfg(test)]
mod charge_reservation_tests {
    use super::*;

    #[test]
    fn a_reservation_marks_the_player_acted_until_dropped() {
        let pid = crate::mcp::loop_util::test_pid("1-777001"); // unique: the ledger is process-global
        assert!(!acted_this_block(&pid));
        let r = reserve_charge(&pid).expect("reservation");
        assert!(acted_this_block(&pid), "queued sign counts as acted");
        drop(r);
        assert!(!acted_this_block(&pid), "released on drop");
    }

    #[test]
    fn overlapping_reservations_release_independently() {
        let pid = crate::mcp::loop_util::test_pid("1-777002");
        let a = reserve_charge(&pid).unwrap();
        let b = reserve_charge(&pid).unwrap();
        drop(a);
        assert!(acted_this_block(&pid), "one reservation still alive");
        drop(b);
        assert!(!acted_this_block(&pid));
    }

    #[test]
    fn empty_player_id_reserves_nothing() {
        assert!(crate::mcp::types::PlayerId::parse("").is_err(), "an empty id cannot even be constructed");
    }
}
