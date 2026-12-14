//! The chain stores the perception snapshot does NOT hold — guilds,
//! substations, allocations, providers, agreements, reactors, struct types —
//! read through ONE cache instead of each module walking the chain for itself.
//!
//! Why this exists. Measured 2026-12-14: about 25 whole-store LCD walks
//! (`list_all_entities`, 1,000 rows a page) across a dozen modules, almost all
//! uncached — opening a player profile walked the entire allocation store — and
//! guild records read live from ~15 places (30 `structs/guild/{id}` requests in
//! one minute while nothing was happening). None of these stores stream over
//! GRASS as rows (only their grid attributes do, which the snapshot keeps), so
//! the freshness rule is:
//!
//!   * a short TTL ([`LIST_TTL_MS`] for whole stores, [`ENTITY_TTL_MS`] per
//!     record, longer for guilds and types, which change rarely);
//!   * everything dropped the moment one of OUR transactions that could change
//!     these stores lands ([`note_tx_landed`], hooked into the tx telemetry);
//!   * concurrent readers of the same store share one walk (single-flight).
//!
//! Display and planning reads use [`list`] / [`entity`]. A read that decides
//! whether to SIGN something that creates or changes one of these objects (a
//! "create the allocation if there is none") uses [`list_live`] /
//! [`entity_live`]: always the network, and the answer refreshes the cache.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};

use crate::mcp::cosmos_client::CosmosClient;

/// Whole stores (allocations, substations…) answer from memory this long.
pub const LIST_TTL_MS: f64 = 60_000.0;
/// One record answers from memory this long.
pub const ENTITY_TTL_MS: f64 = 60_000.0;
/// Guild records and struct types change rarely (an owner hand-over, an entry
/// substation, a chain upgrade): longer.
pub const SLOW_TTL_MS: f64 = 300_000.0;
/// Bound on cached records, so a scan of many ids cannot grow this forever.
const ENTITY_MAX: usize = 8_192;

/// Kinds this cache serves. The snapshot's own kinds (struct, planet, player,
/// fleet) are refused: they have one home, `perception::entity`.
pub fn serves(kind: &str) -> bool {
    matches!(kind, "guild" | "substation" | "allocation" | "provider" | "agreement" | "reactor" | "struct_type")
}

fn ttl_of(kind: &str) -> f64 {
    match kind {
        "guild" | "struct_type" => SLOW_TTL_MS,
        _ => ENTITY_TTL_MS,
    }
}

#[derive(Clone)]
struct Stamped<T> {
    at_ms: f64,
    value: T,
}

static LISTS: LazyLock<Mutex<HashMap<String, Stamped<Vec<Value>>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static ENTITIES: LazyLock<Mutex<HashMap<String, Stamped<Value>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// One walk per store at a time; later callers wait for it and read its result.
static WALKS: LazyLock<Mutex<HashMap<String, std::sync::Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// Bumped by every invalidation, so a walk that started before one does not
/// store its (possibly pre-change) answer afterwards.
static EPOCH: AtomicU64 = AtomicU64::new(0);

static HITS: AtomicU64 = AtomicU64::new(0);
static WALKS_DONE: AtomicU64 = AtomicU64::new(0);
static ENTITY_READS: AtomicU64 = AtomicU64::new(0);
static INVALIDATIONS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> f64 {
    crate::hasher::types::now_millis()
}

/// Pure: is a value stamped at `at_ms` still good at `now` for `ttl`?
pub fn fresh(at_ms: f64, now: f64, ttl: f64) -> bool {
    at_ms > 0.0 && now >= at_ms && now - at_ms < ttl
}

fn walk_lock(key: &str) -> std::sync::Arc<tokio::sync::Mutex<()>> {
    WALKS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(key.to_string())
        .or_insert_with(|| std::sync::Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

fn cached_list(key: &str) -> Option<Vec<Value>> {
    let g = LISTS.lock().ok()?;
    let s = g.get(key)?;
    fresh(s.at_ms, now_ms(), LIST_TTL_MS).then(|| s.value.clone())
}

fn store_list(key: &str, rows: &[Value], epoch: u64) {
    if EPOCH.load(Ordering::SeqCst) != epoch {
        return; // invalidated while we walked: our answer may predate the change
    }
    if let Ok(mut g) = LISTS.lock() {
        g.insert(key.to_string(), Stamped { at_ms: now_ms(), value: rows.to_vec() });
    }
}

/// Every row of a store (`kind` as `CosmosClient::list_all_entities` names
/// it, `list_key` the response's array key), from memory while fresh.
pub async fn list(client: &CosmosClient, kind: &str, list_key: &str) -> Result<Vec<Value>, String> {
    let key = format!("{kind}/{list_key}");
    if let Some(rows) = cached_list(&key) {
        HITS.fetch_add(1, Ordering::Relaxed);
        return Ok(rows);
    }
    let lock = walk_lock(&key);
    let _held = lock.lock().await;
    // Someone else may have walked it while we waited.
    if let Some(rows) = cached_list(&key) {
        HITS.fetch_add(1, Ordering::Relaxed);
        return Ok(rows);
    }
    walk(client, kind, list_key, &key).await
}

/// [`list`] that always walks the network (a read that decides a signature),
/// refreshing the cache with what it found.
pub async fn list_live(client: &CosmosClient, kind: &str, list_key: &str) -> Result<Vec<Value>, String> {
    let key = format!("{kind}/{list_key}");
    let lock = walk_lock(&key);
    let _held = lock.lock().await;
    walk(client, kind, list_key, &key).await
}

async fn walk(client: &CosmosClient, kind: &str, list_key: &str, key: &str) -> Result<Vec<Value>, String> {
    let epoch = EPOCH.load(Ordering::SeqCst);
    let rows = client.list_all_entities(kind, list_key).await?;
    WALKS_DONE.fetch_add(1, Ordering::Relaxed);
    store_list(key, &rows, epoch);
    Ok(rows)
}

fn entity_key(kind: &str, id: &str) -> String {
    format!("{kind}:{id}")
}

/// One record (`/structs/{kind}/{id}` shape), from memory while fresh. A
/// record found in a fresh cached LIST is not used: list rows and entity
/// responses have different shapes (an entity carries `gridAttributes`).
pub async fn entity(client: &CosmosClient, kind: &str, id: &str) -> Result<Value, String> {
    if !serves(kind) {
        // Snapshot kinds belong to `perception::entity` (which sends THESE
        // kinds here); never loop back into it.
        return Err(format!("{kind} is not an infra kind — read it with CosmosClient::entity"));
    }
    let key = entity_key(kind, id);
    let hit = ENTITIES
        .lock()
        .ok()
        .and_then(|g| g.get(&key).filter(|s| fresh(s.at_ms, now_ms(), ttl_of(kind))).map(|s| s.value.clone()));
    if let Some(v) = hit {
        HITS.fetch_add(1, Ordering::Relaxed);
        return Ok(v);
    }
    entity_live(client, kind, id).await
}

/// [`entity`] that always reads the network, refreshing the cache.
pub async fn entity_live(client: &CosmosClient, kind: &str, id: &str) -> Result<Value, String> {
    let epoch = EPOCH.load(Ordering::SeqCst);
    let v = client.query_entity(kind, id).await?;
    ENTITY_READS.fetch_add(1, Ordering::Relaxed);
    if serves(kind) && EPOCH.load(Ordering::SeqCst) == epoch {
        if let Ok(mut g) = ENTITIES.lock() {
            if g.len() >= ENTITY_MAX {
                let now = now_ms();
                g.retain(|k, s| fresh(s.at_ms, now, ttl_of(k.split(':').next().unwrap_or(""))));
                if g.len() >= ENTITY_MAX {
                    g.clear();
                }
            }
            g.insert(entity_key(kind, id), Stamped { at_ms: now_ms(), value: v.clone() });
        }
    }
    Ok(v)
}

/// A guild record (the most-read of these). See [`entity`].
pub async fn guild(client: &CosmosClient, guild_id: &str) -> Result<Value, String> {
    entity(client, "guild", guild_id).await
}

/// Forget everything (the next read of each store walks again).
pub fn invalidate_all() {
    EPOCH.fetch_add(1, Ordering::SeqCst);
    INVALIDATIONS.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut g) = LISTS.lock() {
        g.clear();
    }
    if let Ok(mut g) = ENTITIES.lock() {
        g.clear();
    }
}

/// Pure: could a transaction of this type (`/structs.structs.MsgX` or a bare
/// verb) change a store this cache holds?
pub fn action_touches_infra(action: &str) -> bool {
    const WORDS: [&str; 8] = ["Allocation", "Substation", "Provider", "Agreement", "Guild", "Reactor", "Infus", "Permission"];
    let a = action.to_ascii_lowercase();
    WORDS.iter().any(|w| a.contains(&w.to_ascii_lowercase()))
}

/// One of OUR transactions landed. Called from the tx telemetry for every
/// success; drops the cache when that transaction could have changed it, so a
/// window drawn right after our own act shows the act.
pub fn note_tx_landed(action: &str) {
    if action_touches_infra(action) {
        invalidate_all();
    }
}

/// `structs_system status` → `infra`.
pub fn status_json() -> Value {
    serde_json::json!({
        "hits": HITS.load(Ordering::Relaxed),
        "store_walks": WALKS_DONE.load(Ordering::Relaxed),
        "entity_reads": ENTITY_READS.load(Ordering::Relaxed),
        "invalidations": INVALIDATIONS.load(Ordering::Relaxed),
        "stores_cached": LISTS.lock().map(|g| g.len()).unwrap_or(0),
        "records_cached": ENTITIES.lock().map(|g| g.len()).unwrap_or(0),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn freshness_is_bounded_both_ways() {
        assert!(fresh(1_000.0, 1_500.0, 1_000.0));
        assert!(!fresh(1_000.0, 2_000.0, 1_000.0), "at the TTL it is stale");
        assert!(!fresh(0.0, 10.0, 1_000.0), "never stamped is never fresh");
        assert!(!fresh(2_000.0, 1_000.0, 1_000.0), "a stamp in the future (clock moved back) is not trusted");
    }

    #[test]
    fn our_infra_transactions_drop_the_cache() {
        assert!(action_touches_infra("/structs.structs.MsgAllocationCreate"));
        assert!(action_touches_infra("/structs.structs.MsgSubstationPlayerConnect"));
        assert!(action_touches_infra("/structs.structs.MsgGuildMembershipJoin"));
        assert!(action_touches_infra("/structs.structs.MsgReactorInfuse"));
        assert!(action_touches_infra("/structs.structs.MsgPermissionGrantOnObject"));
        assert!(!action_touches_infra("/structs.structs.MsgStructAttack"));
        assert!(!action_touches_infra("/structs.structs.MsgStructOreMinerComplete"));
    }

    #[test]
    fn invalidation_bumps_the_epoch_so_an_inflight_walk_is_not_stored() {
        let before = EPOCH.load(Ordering::SeqCst);
        store_list("test/epoch", &[serde_json::json!({"id": "1"})], before);
        assert!(cached_list("test/epoch").is_some());
        invalidate_all();
        assert!(cached_list("test/epoch").is_none());
        store_list("test/epoch", &[serde_json::json!({"id": "2"})], before);
        assert!(cached_list("test/epoch").is_none(), "a walk begun before the change must not repopulate");
    }

    #[test]
    fn snapshot_kinds_are_not_served_here() {
        for k in ["struct", "planet", "player", "fleet"] {
            assert!(!serves(k));
        }
        assert!(serves("guild") && serves("allocation") && serves("struct_type"));
    }
}
