//! Shared perception — ONE whole-galaxy LCD snapshot, kept fresh by GRASS.
//!
//! Why this exists. Every auto-loop (build / harvest / defend) rebuilt its
//! world view from scratch each scan: `player_structs` (3 reads) plus one
//! entity read per struct — and then read each struct AGAIN in the loop body.
//! At 2,400 players that is ~48k LCD requests per scan, every scan overran its
//! own interval (372 s vs 180 s for auto_build), and the per-request failures
//! fed the AIMD controller 18 concurrency halvings a day.
//!
//! What the chain actually offers (verified live 2026-09-02, see
//! `scripts/perception_probe.mjs`): the LCD serves WHOLE STORES in pages of
//! 60,000 rows under its 25M query-gas ceiling. The entire galaxy — 51k
//! structs, 206k struct-attribute rows, 107k planet-attribute rows, 39k grid
//! rows, every player/planet/fleet — is ~11 requests and ~8 seconds, and the
//! records rebuilt from it matched the per-entity reads field-for-field
//! (3,015 fields, 0 mismatches). GRASS then streams every change with the
//! ABSOLUTE new value (`value_p`, `status`, `health`, …) so the snapshot can be
//! kept current between refreshes without polling.
//!
//! What this module deliberately is NOT: a replacement for the read a loop
//! does right before it SIGNS. Loop reads are action-gating — slot arrays,
//! isOnline/isBuilt, ore anchors decide signed transactions — and the last two
//! times perception drifted from chain truth we got the struct-list fleet
//! freeze and the futile-mining incident. So the contract is:
//!
//!   * SCAN from the snapshot (cheap, fleet-wide, event-fresh);
//!   * RE-VERIFY the specific entity from the LCD before any sign
//!     (one read per ACTION instead of one per struct per scan).
//!
//! What the stream covers (re-measured 2026-11-11 over 48 h): every grid
//! attribute on any object (absolute values), struct status / health / build
//! clock / defense / move, the planet shield, the planet ore clocks
//! (`struct_block_ore_*_start` now fire — one per `mined`, one per pair of
//! `refined` frames; the 2026-09 "never streams" measurement is history), the
//! raid clock, fleet arrive / depart with the fleet's status, and the whole
//! player row (`player_consensus`). Balances stream as ledger deltas and are
//! kept by `mcp/ledger.rs`, not here.
//!
//! Remaining blind spots: a NEW struct's row (type, location, slot) is only
//! announced by `struct_block_build_start`, which carries just the id —
//! `pending_new_structs()` exposes the ids that need an entity read — and the
//! planet's derived quantities (defensive-cannon / jamming / mining-active
//! counts) are never streamed. Both are covered by the periodic full refresh
//! and the pre-sign re-verify.
//!
//! Attribute enums below were derived EMPIRICALLY (each `{n}-{type}-{index}`
//! record compared to the entity JSON key order and live values) — the chain's
//! OpenAPI does not publish them.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use super::cosmos_client::CosmosClient;

/// How many `structs.grid` attribute types the chain has (v0.23 added
/// `connectionCapacityMaximum`, the substation per-connection cap).
pub const GRID_N: usize = 16;

/// `structs.grid` attribute types, indexed by the numeric prefix of
/// `attributeId` (`{attr}-{objectType}-{index}`).
pub const GRID_ATTRS: [&str; GRID_N] = [
    "ore",
    "fuel",
    "capacity",
    "load",
    "structsLoad",
    "power",
    "connectionCapacity",
    "connectionCount",
    "allocationPointerStart",
    "allocationPointerEnd",
    "proxyNonce",
    "lastAction",
    "nonce",
    "ready",
    "checkpointBlock",
    "connectionCapacityMaximum",
];

/// Grid rows as saved by any release: a cache written before v0.23 holds 15
/// values per object, and losing the whole snapshot to one added attribute
/// would cost a cold start's LCD burst. Short rows are padded with 0 (the
/// chain's own "no row" for the new attribute: unlimited); longer ones keep
/// what fits.
fn grid_rows<'de, D: serde::Deserializer<'de>>(d: D) -> Result<HashMap<String, [u64; GRID_N]>, D::Error> {
    use serde::Deserialize;
    let raw: HashMap<String, Vec<u64>> = HashMap::deserialize(d)?;
    Ok(raw
        .into_iter()
        .map(|(k, v)| {
            let mut a = [0u64; GRID_N];
            for (slot, x) in a.iter_mut().zip(v) {
                *slot = x;
            }
            (k, a)
        })
        .collect())
}

/// `structs.struct_attribute` types. `typeCount` rows live on PLAYER ids.
pub const STRUCT_ATTRS: [&str; 7] = [
    "health",
    "status",
    "blockStartBuild",
    "blockStartOreMine",
    "blockStartOreRefine",
    "protectedStructIndex",
    "typeCount",
];

/// `structs.planet_attribute` types.
pub const PLANET_ATTRS: [&str; 16] = [
    "planetaryShield",
    "repairNetworkQuantity",
    "defensiveCannonQuantity",
    "coordinatedGlobalShieldNetworkQuantity",
    "lowOrbitBallisticsInterceptorNetworkQuantity",
    "advancedLowOrbitBallisticsInterceptorNetworkQuantity",
    "lowOrbitBallisticsInterceptorNetworkSuccessRateNumerator",
    "lowOrbitBallisticsInterceptorNetworkSuccessRateDenominator",
    "orbitalJammingStationQuantity",
    "advancedOrbitalJammingStationQuantity",
    "blockStartRaid",
    "blockRaiderArrived",
    "blockStartOreMine",
    "blockStartOreRefine",
    "oreMiningActiveQuantity",
    "oreRefiningActiveQuantity",
];

/// Struct `status` bitfield. 1/2/4/16 verified against live entities
/// (statuses 7, 1, 23, 3 ↔ their `isX` booleans). 32 = destroyed: the
/// recorded GRASS stream shows `struct_status` 7→35 as THE destruction
/// signal (37k times; 33 = destroyed while still building), and every
/// status-35 attribute row belongs to a struct the LCD reports "object not
/// found" for — the chain prunes the object and leaves the row. 8 = locked is
/// the remaining bit by elimination (never observed live).
pub mod status {
    pub const MATERIALIZED: u64 = 1;
    pub const BUILT: u64 = 2;
    pub const ONLINE: u64 = 4;
    pub const LOCKED: u64 = 8;
    pub const HIDDEN: u64 = 16;
    pub const DESTROYED: u64 = 32;
    /// The last status of a ship sold to a Fleet Depot (chain v0.24): the
    /// struct is gone, and none of its other flags are set.
    pub const SHIPPED_OUT: u64 = 256;
}

const S_HEALTH: usize = 0;
const S_STATUS: usize = 1;
const S_BUILD: usize = 2;
const S_MINE: usize = 3;
const S_REFINE: usize = 4;
const S_PROTECTED: usize = 5;
const P_SHIELD: usize = 0;
/// Planet attribute indexes no GRASS frame carries (defence counts, the
/// raider-arrived block, active rig counts — the last two only moved by our
/// own ONLINE-flip model). A full planet-attribute walk is their only source.
const PLANET_UNSTREAMED: &[usize] = &[1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 14, 15];
const P_RAID: usize = 10;
const P_MINE: usize = 12;
const P_REFINE: usize = 13;
const P_MINING_ACTIVE: usize = 14;
const P_REFINING_ACTIVE: usize = 15;

/// Whether a struct type mines and/or refines (`oreMiningDifficulty` /
/// `oreRefiningDifficulty` > 0 in the catalogue) — the two kinds whose
/// online state the chain counts on the planet (`StructCache.GoOnline`).
fn rig_role(type_id: &str) -> (bool, bool) {
    #[cfg(test)]
    if let Some(r) = TEST_RIG_ROLES.read().ok().and_then(|m| m.get(type_id).copied()) {
        return r;
    }
    let Ok(id) = type_id.parse::<u64>() else { return (false, false) };
    crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.struct_types.values().find(|t| t.id == id).map(|t| (t.ore_mining_difficulty > 0, t.ore_refining_difficulty > 0)))
        .unwrap_or((false, false))
}
#[cfg(test)]
static TEST_RIG_ROLES: LazyLock<RwLock<HashMap<String, (bool, bool)>>> = LazyLock::new(|| RwLock::new(HashMap::new()));

/// Bulk page size: v0.22 clamps every Structs-module page to 1000 rows (a
/// larger request is silently served 1000), so ask for exactly that.
pub const PAGE_LIMIT: u32 = crate::mcp::cosmos_client::LCD_MAX_PAGE;

/// One row of the `struct` table — the bare, attribute-free record.
#[derive(Clone, Debug, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct StructRow {
    pub id: String,
    pub type_id: String,
    pub owner: String,
    pub location_type: String,
    pub location_id: String,
    pub operating_ambit: String,
    pub slot: u64,
}

/// The whole-galaxy view at one chain height.
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Snapshot {
    /// Chain height the bulk pages were served at (max across pages).
    pub height: u64,
    /// Lowest page height — pages are fetched concurrently and can straddle
    /// a block; anything between `min_height` and `height` is "either".
    pub min_height: u64,
    pub taken_ms: f64,
    /// Wall-clock seconds on the LCD when the snapshot was served, for the
    /// grid-event freshness guard (grid payloads carry `updated_at`, not a
    /// block height).
    pub taken_unix_s: f64,
    /// When the last FULL walk of every store began. `taken_ms` moves with
    /// each incremental read too; this one only with a full walk, which is
    /// the only thing that can see a deleted row (see `delta_refresh`).
    /// 0 on a snapshot saved before incremental reads existed: treated as
    /// "needs a full walk".
    pub based_ms: f64,
    /// When the planet-attribute store was last walked in full — the fields
    /// GRASS never streams (defence counts, active rigs) are re-read whole on
    /// this cadence, exactly as old as the hourly full walk left them.
    pub planet_attrs_based_ms: f64,
    pub structs: HashMap<String, StructRow>,
    pub struct_attrs: HashMap<String, [u64; 7]>,
    pub planet_attrs: HashMap<String, [u64; 16]>,
    #[serde(deserialize_with = "grid_rows")]
    pub grid: HashMap<String, [u64; GRID_N]>,
    pub players: HashMap<String, Value>,
    pub planets: HashMap<String, Value>,
    pub fleets: HashMap<String, Value>,
    /// Struct ids announced by `struct_block_build_start` that have no row
    /// here yet — they need one entity read (or the next refresh).
    pub pending_new: HashSet<String>,
    pub events_applied: u64,
    pub events_skipped_stale: u64,
    /// Frames of a known category whose number fields were not numbers.
    pub events_malformed: u64,
    /// When a frame last CHANGED something here.
    pub last_event_ms: f64,
    /// When ANY frame last arrived, block heartbeats included. This is the
    /// feed-liveness clock: a galaxy where nothing changes for three minutes
    /// is quiet, not dead, and the heartbeat says so. Judging liveness by
    /// `last_event_ms` alone declared this snapshot stale during exactly
    /// such a lull (13:47–13:49 on 2026-09-05: 33 block frames, 0 changes)
    /// and every scan for those minutes walked the chain per struct —
    /// 6,000 LCD reads in three minutes with a perfectly good snapshot.
    pub last_frame_ms: f64,
    /// Every LCD page of the bulk walk was served at exactly `height` (the
    /// `x-cosmos-block-height` pin): the rows are ONE chain state. False for
    /// guild snapshots (the indexer cannot be pinned) and for an LCD walk
    /// that had to fall back to unpinned pages.
    pub pinned: bool,
    /// `min_height`/`height` are the lowest and highest heights the bulk
    /// PAGES were served at (an LCD walk). False for guild snapshots, whose
    /// range is the indexer's height before and after the walk — a bound,
    /// not evidence that the rows share one block.
    pub page_heights: bool,
    /// Live frames lost while this snapshot was being fetched (the replay
    /// queue was full). Non-zero = the snapshot may be missing changes made
    /// after its pages; the next refresh repairs it.
    pub replay_gap: u64,
    /// Rows the ingest edge refused because an id did not parse (a struct
    /// with no valid id, an owner that is not a player, a location that is
    /// not an object). Counted, never silently absorbed; a refresh with more
    /// than one in a thousand is refused as a broken feed.
    pub rejected_rows: u64,
    /// Last session's copy brought up to date at launch by an incremental read
    /// (see `catch_up`), while the full walk behind it still runs. Good enough
    /// to LOOK for work in; never the answer a signature or a window rests on,
    /// since a value that went to zero while the app was closed left no trace.
    #[serde(skip)]
    pub caught_up: bool,
}

/// Outcome of applying one GRASS frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Applied {
    /// A stored value changed.
    Changed,
    /// Recognised, but the store already held this value (idempotent replay).
    NoChange,
    /// Recognised, but older than the snapshot — applying it would regress.
    Stale,
    /// A category this store has no field for (inventory, block, …).
    Ignored,
}

// ── Pure helpers ────────────────────────────────────────────────────────────

/// Number-or-numeric-string → u64 (the LCD serialises every integer as a
/// string; GRASS payloads use real numbers). Anything else → 0.
pub fn to_u64(v: Option<&Value>) -> u64 {
    crate::mcp::types::numeric_u64(v).unwrap_or(0)
}

/// The shapes the ingest edge accepts, deserialised ONCE with serde and the
/// shared [`crate::mcp::types::numeric`] coercer. Unknown fields are
/// ignored; a known number field that is not a number fails the whole row
/// or frame, which is counted (`rejected_rows` / `events_malformed`) rather
/// than silently read as 0 — the old `to_u64(…)` did the latter, and a
/// frame with a garbage status would have written status 0 into the store.
pub(crate) mod frame {
    use crate::mcp::types::numeric;
    use serde::Deserialize;

    /// A bare struct row as the LCD (and the adapted guild page) shape it.
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct StructIn {
        #[serde(default)]
        pub id: String,
        #[serde(rename = "type", default, deserialize_with = "numeric")]
        pub type_id: Option<u64>,
        #[serde(default)]
        pub owner: String,
        #[serde(default)]
        pub location_type: String,
        #[serde(default)]
        pub location_id: String,
        #[serde(default)]
        pub operating_ambit: String,
        #[serde(default, deserialize_with = "numeric")]
        pub slot: Option<u64>,
    }

    /// One attribute-store row: `{attributeId, value}`.
    #[derive(Deserialize)]
    pub struct AttrIn {
        #[serde(rename = "attributeId", default)]
        pub attribute_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub value: Option<u64>,
    }

    #[derive(Deserialize)]
    pub struct Status {
        #[serde(default)]
        pub struct_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub status: Option<u64>,
    }
    #[derive(Deserialize)]
    pub struct Health {
        #[serde(default)]
        pub struct_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub health: Option<u64>,
    }
    /// `block` is the anchor; `block_height` the frame's own height, which
    /// the webview tap used to substitute. Either names the same block.
    #[derive(Deserialize)]
    pub struct Clock {
        #[serde(default)]
        pub struct_id: String,
        #[serde(default)]
        pub planet_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub block: Option<u64>,
        #[serde(default, deserialize_with = "numeric")]
        pub block_height: Option<u64>,
    }
    /// A raid clock frame carries the clock ITSELF (`block_start_raid`, 0
    /// when the raid ended) next to the frame height; the old reader took
    /// the height and wrote a live raid clock for a raid that had ended.
    #[derive(Deserialize)]
    pub struct RaidStart {
        #[serde(default)]
        pub planet_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub block_start_raid: Option<u64>,
        #[serde(default, deserialize_with = "numeric")]
        pub block: Option<u64>,
        #[serde(default, deserialize_with = "numeric")]
        pub block_height: Option<u64>,
    }
    #[derive(Deserialize)]
    pub struct Defense {
        #[serde(default)]
        pub defender_struct_id: String,
        #[serde(default)]
        pub protected_struct_id: String,
    }
    #[derive(Deserialize)]
    pub struct Move {
        #[serde(default)]
        pub struct_id: String,
        #[serde(default)]
        pub location_type: String,
        #[serde(default)]
        pub location_id: String,
        #[serde(default)]
        pub ambit: String,
        #[serde(default, deserialize_with = "numeric")]
        pub slot: Option<u64>,
    }
    #[derive(Deserialize)]
    pub struct Shield {
        #[serde(default)]
        pub planet_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub planetary_shield: Option<u64>,
        /// The chain sends the previous value alongside the new one, so a
        /// frame carries its own delta — which is the size of the
        /// contribution that was just built, onlined, or destroyed.
        #[serde(default, deserialize_with = "numeric")]
        pub planetary_shield_old: Option<u64>,
    }
    #[derive(Deserialize)]
    pub struct FleetArrive {
        #[serde(default)]
        pub fleet_id: String,
        /// `onStation` / `away` — the fleet row's own `status`.
        #[serde(default)]
        pub fleet_status: Option<String>,
    }
    /// A grid-store delta. `value_p` is the precise base-unit value; `value`
    /// is a floored display figure (structsLoad 2935 vs 2935000). Never mix.
    #[derive(Deserialize)]
    pub struct Grid {
        #[serde(default)]
        pub attribute_type: String,
        #[serde(default)]
        pub object_id: String,
        #[serde(default, deserialize_with = "numeric")]
        pub value_p: Option<u64>,
        #[serde(default, deserialize_with = "numeric")]
        pub value: Option<u64>,
        #[serde(default)]
        pub updated_at: Option<String>,
    }

    pub fn parse<T: serde::de::DeserializeOwned>(detail: &serde_json::Value) -> Option<T> {
        serde_json::from_value(detail.clone()).ok()
    }
}

fn str_of(v: &Value, key: &str) -> String {
    v.get(key).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// `"{attr}-{objectType}-{index}"` → `(attr, "objectType-index")`.
pub fn parse_attribute_id(id: &str) -> Option<(usize, String)> {
    // One grammar, in mcp/types.rs. Rows with a sub index (typeCount) have
    // no slot in the fixed-width stores and are skipped, as before.
    let a = crate::mcp::types::AttributeId::parse(id).ok()?;
    if a.sub.is_some() {
        return None;
    }
    Some((a.attr as usize, a.object.to_string()))
}

/// Set a fleet row's `status` from a frame that carries one. Returns whether
/// it changed.
fn set_fleet_status(fl: &mut Map<String, Value>, status: Option<&str>) -> bool {
    let Some(st) = status.filter(|s| !s.is_empty()) else { return false };
    if fl.get("status").and_then(|v| v.as_str()) == Some(st) {
        return false;
    }
    fl.insert("status".into(), Value::String(st.to_string()));
    true
}

/// Fold a `player_consensus` frame (guild snake_case row) into a snapshot
/// player row (camelCase, as `adapt_row` builds it). Only the row's own
/// fields; frame envelope keys (`seq`, `time`, `subject`, `category`) stay
/// out. `guild_rank` is a string in the list rows and a number in the
/// frame — kept a string so the two sources agree.
pub(crate) fn merge_player_row(row: &mut Value, frame: &Map<String, Value>) -> Applied {
    const FIELDS: [&str; 12] = [
        "id", "index", "creator", "primary_address", "guild_id", "guild_rank", "planet_id",
        "fleet_id", "substation_id", "username", "pfp_client_render_attributes", "updated_at",
    ];
    let Some(out) = row.as_object_mut() else { return Applied::Ignored };
    let mut changed = false;
    for k in FIELDS {
        let Some(v) = frame.get(k) else { continue };
        let v = match (k, v) {
            ("guild_rank", Value::Number(n)) => Value::String(n.to_string()),
            _ => v.clone(),
        };
        let key = snake_to_camel(k);
        if out.get(&key) != Some(&v) {
            out.insert(key, v);
            changed = true;
        }
    }
    if changed { Applied::Changed } else { Applied::NoChange }
}

/// `"2026-09-02T17:34:41.606433+00:00"` → unix seconds. Only the
/// UTC-with-offset shape the indexer emits; anything else → None.
fn iso_to_unix(s: &str) -> Option<f64> {
    // YYYY-MM-DDTHH:MM:SS(.frac)?(+HH:MM|Z)
    let (date, rest) = s.split_once('T')?;
    let mut dp = date.split('-');
    let (y, m, d) = (
        dp.next()?.parse::<i64>().ok()?,
        dp.next()?.parse::<i64>().ok()?,
        dp.next()?.parse::<i64>().ok()?,
    );
    let (time, off) = if let Some(i) = rest.find(['+', 'Z']) {
        (&rest[..i], &rest[i..])
    } else if let Some(i) = rest.rfind('-') {
        (&rest[..i], &rest[i..])
    } else {
        (rest, "Z")
    };
    let mut tp = time.split(':');
    let (hh, mm) = (tp.next()?.parse::<i64>().ok()?, tp.next()?.parse::<i64>().ok()?);
    let ss = tp.next()?.parse::<f64>().ok()?;
    let off_s: i64 = if off == "Z" || off.is_empty() {
        0
    } else {
        let sign = if off.starts_with('-') { -1 } else { 1 };
        let mut op = off[1..].split(':');
        let oh = op.next()?.parse::<i64>().ok()?;
        let om = op.next().unwrap_or("0").parse::<i64>().ok()?;
        sign * (oh * 3600 + om * 60)
    };
    // days from civil (Howard Hinnant), valid for the proleptic Gregorian calendar.
    let (y2, m2) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = if y2 >= 0 { y2 } else { y2 - 399 } / 400;
    let yoe = y2 - era * 400;
    let doy = (153 * m2 + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some((days * 86_400 + hh * 3600 + mm * 60 - off_s) as f64 + ss)
}

fn attrs_json<const N: usize>(names: &[&str; N], vals: Option<&[u64; N]>) -> Value {
    let mut m = Map::with_capacity(N);
    for (i, n) in names.iter().enumerate() {
        m.insert((*n).to_string(), Value::String(vals.map(|v| v[i]).unwrap_or(0).to_string()));
    }
    Value::Object(m)
}

impl Snapshot {
    /// Build from raw LCD pages. Rows may arrive in any order and any mix of
    /// prefixes (a walk that starts at key `0-` returns `1-…` rows on the
    /// same page); everything is keyed by object id here.
    pub fn from_pages(
        struct_rows: &[Value],
        struct_attr_rows: &[Value],
        planet_attr_rows: &[Value],
        grid_rows: &[Value],
        player_rows: &[Value],
        planet_rows: &[Value],
        fleet_rows: &[Value],
    ) -> Snapshot {
        let mut s = Snapshot::default();
        s.add_structs(struct_rows);
        fill_attr_rows(&mut s.struct_attrs, struct_attr_rows, &mut s.rejected_rows);
        fill_attr_rows(&mut s.planet_attrs, planet_attr_rows, &mut s.rejected_rows);
        fill_attr_rows(&mut s.grid, grid_rows, &mut s.rejected_rows);
        add_entities(&mut s.players, player_rows, crate::mcp::types::ObjectKind::Player, &mut s.rejected_rows);
        add_entities(&mut s.planets, planet_rows, crate::mcp::types::ObjectKind::Planet, &mut s.rejected_rows);
        add_entities(&mut s.fleets, fleet_rows, crate::mcp::types::ObjectKind::Fleet, &mut s.rejected_rows);
        s
    }

    /// Struct rows in the LCD's shape. The ingest edge: shapes and ids are
    /// parsed here, once, and nowhere downstream. A row that does not
    /// deserialise (a slot or type that is not a number) is refused and counted.
    fn add_structs(&mut self, rows: &[Value]) {
        use crate::mcp::types::{ObjectId, PlayerId, StructId};
        for r in rows {
            let Some(row) = frame::parse::<frame::StructIn>(r) else {
                self.rejected_rows += 1;
                continue;
            };
            let Ok(sid) = StructId::parse(&row.id) else {
                self.rejected_rows += 1;
                continue;
            };
            if !row.owner.is_empty() && PlayerId::parse(&row.owner).is_err() {
                self.rejected_rows += 1;
                continue;
            }
            if !row.location_id.is_empty() && ObjectId::parse(&row.location_id).is_err() {
                self.rejected_rows += 1;
                continue;
            }
            let id = sid.to_string();
            self.structs.insert(
                id.clone(),
                StructRow {
                    id,
                    type_id: row.type_id.map(|t| t.to_string()).unwrap_or_default(),
                    owner: row.owner,
                    location_type: row.location_type,
                    location_id: row.location_id,
                    operating_ambit: row.operating_ambit,
                    slot: row.slot.unwrap_or(0),
                },
            );
        }
    }

    /// Fold an INCREMENTAL read (rows the indexer changed since the last
    /// read) into this snapshot. `struct_raw` are the guild's struct rows as
    /// served (a destroyed struct keeps its row, flagged, so it can leave
    /// here); the rest are already adapted to the LCD shapes. Attribute rows
    /// set only the index they name. Player, planet and fleet rows are MERGED
    /// field by field: the stream's `player_consensus` adds fields the list
    /// does not carry (username, portrait), and a slot the indexer still
    /// shows empty keeps a live struct this snapshot already placed there.
    /// Returns rows folded.
    pub fn apply_delta(
        &mut self,
        struct_raw: &[Value],
        struct_attr_rows: &[Value],
        planet_attr_rows: &[Value],
        grid_rows: &[Value],
        player_rows: &[Value],
        planet_rows: &[Value],
        fleet_rows: &[Value],
    ) -> usize {
        let mut folded = 0;
        for r in struct_raw.iter().filter(|r| crate::mcp::loop_util::parse_bool(r.get("is_destroyed"))) {
            let id = str_of(r, "id");
            if !id.is_empty() {
                self.structs.remove(&id);
                self.pending_new.remove(&id);
                folded += 1;
            }
        }
        // The same ingest edge as a full walk: parsed and validated once.
        let fresh = Snapshot::from_pages(&adapt_struct_rows(struct_raw), &[], &[], &[], player_rows, planet_rows, fleet_rows);
        self.rejected_rows += fresh.rejected_rows;
        for (id, row) in fresh.structs {
            self.pending_new.remove(&id);
            self.structs.insert(id, row);
            folded += 1;
        }
        fill_attr_rows(&mut self.struct_attrs, struct_attr_rows, &mut self.rejected_rows);
        fill_attr_rows(&mut self.planet_attrs, planet_attr_rows, &mut self.rejected_rows);
        fill_attr_rows(&mut self.grid, grid_rows, &mut self.rejected_rows);
        folded += struct_attr_rows.len() + planet_attr_rows.len() + grid_rows.len();
        for (id, row) in fresh.players {
            merge_row(self.players.entry(id).or_insert_with(|| json!({})), &row);
            folded += 1;
        }
        for (store, rows) in [(&mut self.planets, fresh.planets), (&mut self.fleets, fresh.fleets)] {
            for (id, row) in rows {
                let held = store.entry(id).or_insert_with(|| json!({}));
                let old = held.clone();
                merge_row(held, &row);
                keep_live_slots(held, &old, &self.structs);
                folded += 1;
            }
        }
        folded
    }

    /// Replace the planet fields GRASS never streams with a FULL walk of the
    /// planet-attribute store (`rows` adapted). An absent row is zero — the
    /// indexer deletes rows that reach zero, which is exactly the change an
    /// incremental read cannot see. Streamed fields (shield, raid clock, ore
    /// clocks) are left as the stream set them.
    pub fn replace_unstreamed_planet_attrs(&mut self, rows: &[Value]) {
        let mut walked: HashMap<String, [u64; 16]> = HashMap::new();
        let mut rejected = 0;
        fill_attr_rows(&mut walked, rows, &mut rejected);
        self.rejected_rows += rejected;
        let ids: HashSet<String> = walked.keys().chain(self.planet_attrs.keys()).cloned().collect();
        for id in ids {
            let w = walked.get(&id).copied().unwrap_or([0; 16]);
            let a = self.planet_attrs.entry(id).or_insert([0; 16]);
            for &i in PLANET_UNSTREAMED {
                a[i] = w[i];
            }
        }
    }

    /// A rig on a planet went online (`up`) or offline: move that planet's
    /// `oreMiningActiveQuantity` / `oreRefiningActiveQuantity` by one.
    fn count_rig_online(&mut self, sid: &str, up: bool) {
        let Some(row) = self.structs.get(sid) else { return };
        if row.location_type != "planet" || !self.planets.contains_key(&row.location_id) {
            return;
        }
        let (mines, refines) = rig_role(&row.type_id);
        let planet = row.location_id.clone();
        for (yes, idx) in [(mines, P_MINING_ACTIVE), (refines, P_REFINING_ACTIVE)] {
            if !yes {
                continue;
            }
            let held = self.planet_attrs.get(&planet).map(|a| a[idx]).unwrap_or(0);
            let next = if up { held + 1 } else { held.saturating_sub(1) };
            Self::set(&mut self.planet_attrs, &planet, idx, next);
        }
    }

    /// The ingest edge refused too many rows to trust this snapshot.
    pub fn rejection_rate_too_high(&self) -> bool {
        let n = self.structs.len() + self.players.len() + self.planets.len() + self.fleets.len();
        n >= 100 && self.rejected_rows as usize * 1000 > n
    }

    fn sattr(&self, sid: &str, i: usize) -> u64 {
        self.struct_attrs.get(sid).map(|a| a[i]).unwrap_or(0)
    }

    pub fn struct_status(&self, sid: &str) -> u64 {
        self.sattr(sid, S_STATUS)
    }

    /// Protected struct index → how many live defenders are registered on
    /// it. Kept current by `struct_defense_add/remove` frames; one pass over
    /// the struct table, so build it once per scan, not per question.
    pub fn defender_counts(&self) -> HashMap<u64, usize> {
        let mut out = HashMap::new();
        for (sid, a) in &self.struct_attrs {
            let protected = a[S_PROTECTED];
            if protected == 0 || a[S_STATUS] & status::DESTROYED != 0 || !self.structs.contains_key(sid) {
                continue;
            }
            *out.entry(protected).or_insert(0) += 1;
        }
        out
    }

    /// Live structs registered to defend `struct_index`.
    pub fn defenders_of(&self, struct_index: u64) -> Vec<String> {
        self.struct_attrs
            .iter()
            .filter(|(sid, a)| {
                struct_index != 0
                    && a[S_PROTECTED] == struct_index
                    && a[S_STATUS] & status::DESTROYED == 0
                    && self.structs.contains_key(sid.as_str())
            })
            .map(|(sid, _)| sid.clone())
            .collect()
    }

    /// Snapshot age in ms.
    pub fn age_ms(&self) -> f64 {
        crate::hasher::types::now_millis() - self.taken_ms
    }

    /// A struct attribute by name; `None` when the struct has no row here.
    pub fn struct_attr(&self, sid: &str, name: &str) -> Option<u64> {
        if !self.structs.contains_key(sid) {
            return None;
        }
        let i = STRUCT_ATTRS.iter().position(|n| *n == name)?;
        Some(self.sattr(sid, i))
    }

    /// A planet attribute by name; `None` when the planet has no row here.
    pub fn planet_attr(&self, pid: &str, name: &str) -> Option<u64> {
        if !self.planets.contains_key(pid) {
            return None;
        }
        let i = PLANET_ATTRS.iter().position(|n| *n == name)?;
        Some(self.planet_attrs.get(pid).map(|a| a[i]).unwrap_or(0))
    }

    /// A grid attribute (player or planet) by name; `None` when the object
    /// has no row here at all.
    pub fn grid_attr(&self, oid: &str, name: &str) -> Option<u64> {
        if !self.players.contains_key(oid) && !self.planets.contains_key(oid) && !self.structs.contains_key(oid) {
            return None;
        }
        let i = GRID_ATTRS.iter().position(|n| *n == name)?;
        Some(self.grid.get(oid).map(|a| a[i]).unwrap_or(0))
    }

    /// A grid attribute of ANY object the grid store holds (substations,
    /// allocations…), `None` when the store has no row for it. Unlike
    /// [`Self::grid_attr`] this does not require a player/planet/struct row.
    pub fn grid_value(&self, oid: &str, name: &str) -> Option<u64> {
        let i = GRID_ATTRS.iter().position(|n| *n == name)?;
        self.grid.get(oid).map(|a| a[i])
    }

    /// Every non-zero `name` grid value as guild `grid/attribute-type` rows
    /// (`object_id`, `object_type`, `val`) — optionally only objects of one
    /// kind (`player`, `planet`, …). Zeros are left out, as the indexer
    /// deletes attribute rows that reach zero.
    pub fn grid_rows(&self, name: &str, object_type: Option<&str>) -> Vec<Value> {
        let Some(i) = GRID_ATTRS.iter().position(|n| *n == name) else { return Vec::new() };
        let mut out: Vec<Value> = self
            .grid
            .iter()
            .filter(|(_, a)| a[i] != 0)
            .filter_map(|(oid, a)| {
                let kind = crate::mcp::types::ObjectId::parse(oid).ok()?.kind;
                let kind = format!("{kind:?}").to_lowercase();
                if object_type.is_some_and(|t| t != kind) {
                    return None;
                }
                Some(json!({ "object_id": oid, "object_type": kind, "val": a[i] }))
            })
            .collect();
        out.sort_by(|a, b| a["object_id"].as_str().cmp(&b["object_id"].as_str()));
        out
    }

    pub fn player_row(&self, pid: &str) -> Option<&Value> {
        self.players.get(pid)
    }
    pub fn planet_row(&self, pid: &str) -> Option<&Value> {
        self.planets.get(pid)
    }
    pub fn fleet_row(&self, fid: &str) -> Option<&Value> {
        self.fleets.get(fid)
    }
    pub fn struct_row(&self, sid: &str) -> Option<&StructRow> {
        self.structs.get(sid)
    }

    /// The struct exists on-chain (row present). Attribute rows can outlive
    /// a pruned struct (seen live: `1-5-205054` = 35 with no struct object),
    /// so the ROW is the existence test, never an attribute.
    pub fn struct_exists(&self, sid: &str) -> bool {
        self.structs.contains_key(sid)
    }

    /// The `/structs/struct/{id}` response shape, rebuilt from the snapshot:
    /// `Struct` row, `structAttributes` (numeric strings + the derived `isX`
    /// booleans), `gridAttributes`. Consumers written against the LCD entity
    /// (`parse_bool(sa.get("isBuilt"))`, `read_u64_field(sa, "blockStartBuild")`)
    /// read this unchanged. `None` when the struct has no row (pruned).
    ///
    /// `structDefenders` is not in any bulk store, so it is omitted rather
    /// than emitted as a misleading `[]`.
    pub fn struct_entity(&self, sid: &str) -> Option<Value> {
        let row = self.structs.get(sid)?;
        let a = self.struct_attrs.get(sid).copied().unwrap_or([0; 7]);
        let st = a[S_STATUS];
        let mut sa = match attrs_json(&STRUCT_ATTRS, Some(&a)) {
            Value::Object(m) => m,
            _ => Map::new(),
        };
        sa.insert("isMaterialized".into(), json!(st & status::MATERIALIZED != 0));
        sa.insert("isBuilt".into(), json!(st & status::BUILT != 0));
        sa.insert("isOnline".into(), json!(st & status::ONLINE != 0));
        sa.insert("isHidden".into(), json!(st & status::HIDDEN != 0));
        sa.insert("isDestroyed".into(), json!(st & status::DESTROYED != 0));
        sa.insert("isLocked".into(), json!(st & status::LOCKED != 0));
        Some(json!({
            "Struct": {
                "id": row.id,
                "index": crate::mcp::types::StructId::parse(&row.id).map(|s| s.index().to_string()).unwrap_or_default(),
                "type": row.type_id,
                "owner": row.owner,
                "locationType": row.location_type,
                "locationId": row.location_id,
                "operatingAmbit": row.operating_ambit,
                "slot": row.slot.to_string(),
            },
            "structAttributes": Value::Object(sa),
            "gridAttributes": attrs_json(&GRID_ATTRS, self.grid.get(sid)),
        }))
    }

    /// `/structs/planet/{id}` shape: `Planet` row + `gridAttributes` +
    /// `planetAttributes` — so `loop_util::planet_ore_anchor` reads it as-is.
    pub fn planet_entity(&self, pid: &str) -> Option<Value> {
        let row = self.planets.get(pid)?;
        Some(json!({
            "Planet": row,
            "gridAttributes": attrs_json(&GRID_ATTRS, self.grid.get(pid)),
            "planetAttributes": attrs_json(&PLANET_ATTRS, self.planet_attrs.get(pid)),
        }))
    }

    /// `/structs/player/{id}` shape minus `playerInventory` (the bank is not
    /// a bulk store; read balances through `bank_balances` as today), and
    /// minus the name and portrait, which the bulk list does not carry:
    /// [`trusted_entity`] and [`snapshot_entity`] add those.
    pub fn player_entity(&self, pid: &str) -> Option<Value> {
        let row = self.players.get(pid)?;
        Some(json!({
            "Player": row,
            "gridAttributes": attrs_json(&GRID_ATTRS, self.grid.get(pid)),
        }))
    }

    pub fn fleet_entity(&self, fid: &str) -> Option<Value> {
        self.fleets.get(fid).map(|row| json!({ "Fleet": row }))
    }

    /// Every fleet the cache places AT `planet_id`: the owner's own when on
    /// station, and every visitor — a raider above all. The planet row cannot
    /// answer this (the guild feed has no `locationListStart`/`Last`, and the
    /// stream patches fleet rows, never list pointers), so the fleets are
    /// scanned instead: a few thousand rows, well under a millisecond, in a
    /// stable order so a board built from it never reshuffles.
    pub fn fleets_at(&self, planet_id: &str) -> Vec<String> {
        let mut out: Vec<String> = self
            .fleets
            .iter()
            .filter(|(_, f)| str_of(f, "locationType") == "planet" && str_of(f, "locationId") == planet_id)
            .map(|(id, _)| id.clone())
            .collect();
        out.sort();
        out
    }

    /// Exactly `loop_util::player_struct_ids`, from the snapshot: the union
    /// of the player's planet + fleet slot arrays plus the fleet's
    /// `commandStruct`, de-duplicated in order.
    pub fn player_struct_ids(&self, pid: &str) -> Vec<String> {
        let mut ids = Vec::new();
        let Some(p) = self.players.get(pid) else { return ids };
        let planet_id = str_of(p, "planetId");
        let fleet_id = str_of(p, "fleetId");
        for (obj, is_fleet) in [
            (self.planets.get(&planet_id), false),
            (self.fleets.get(&fleet_id), true),
        ] {
            let Some(o) = obj else { continue };
            for ambit in ["land", "water", "air", "space"] {
                if let Some(arr) = o.get(ambit).and_then(|a| a.as_array()) {
                    ids.extend(arr.iter().filter_map(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from));
                }
            }
            if is_fleet {
                let cs = str_of(o, "commandStruct");
                if !cs.is_empty() {
                    ids.push(cs);
                }
            }
        }
        let mut seen = HashSet::new();
        ids.retain(|id| seen.insert(id.clone()));
        ids
    }

    /// Exactly the flat records `loop_util::player_structs` returns, from the
    /// snapshot. A struct listed in a slot array but with no row (pruned
    /// between the planet page and the struct page, or a stale slot) is
    /// skipped — the same way a failed entity read is skipped today.
    pub fn player_structs(&self, pid: &str) -> Vec<Value> {
        self.player_struct_ids(pid)
            .iter()
            .filter_map(|sid| {
                let row = self.structs.get(sid)?;
                let st = self.struct_status(sid);
                Some(json!({
                    "id": row.id,
                    "type": row.type_id,
                    "type_name": Value::Null,
                    "location_type": row.location_type,
                    "location_id": row.location_id,
                    "operating_ambit": row.operating_ambit,
                    "slot": row.slot,
                    "is_destroyed": st & status::DESTROYED != 0,
                    "is_built": st & status::BUILT != 0,
                }))
            })
            .collect()
    }

    /// Every struct standing AT `location_id` (a planet or a fleet), or OWNED
    /// by `owner`, in the guild `struct/list/*` row shape (snake_case, health
    /// inline) — the shape intel's scout and slot views already read. Sorted
    /// by id so a view built from it never reshuffles. A linear pass over the
    /// struct rows: ~100k, well under a few milliseconds.
    pub fn struct_list_rows(&self, location_id: Option<&str>, owner: Option<&str>) -> Vec<Value> {
        let mut rows: Vec<&StructRow> = self
            .structs
            .values()
            .filter(|r| location_id.is_none_or(|l| r.location_id == l) && owner.is_none_or(|o| r.owner == o))
            .collect();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        rows.into_iter()
            .map(|r| {
                let st = self.struct_status(&r.id);
                json!({
                    "id": r.id,
                    "type": r.type_id,
                    "owner": r.owner,
                    "location_type": r.location_type,
                    "location_id": r.location_id,
                    "operating_ambit": r.operating_ambit,
                    "slot": r.slot,
                    "health": self.struct_attr(&r.id, "health").unwrap_or(0),
                    "status": st,
                    "is_destroyed": st & status::DESTROYED != 0,
                    "is_built": st & status::BUILT != 0,
                    "is_online": st & status::ONLINE != 0,
                    "is_hidden": st & status::HIDDEN != 0,
                })
            })
            .collect()
    }

    /// Ids announced by a build-start event that have no row yet.
    pub fn pending_new_structs(&self) -> Vec<String> {
        let mut v: Vec<String> = self.pending_new.iter().cloned().collect();
        v.sort();
        v
    }

    /// A KNOWN struct is built on chain: set the bit and clear its build clock,
    /// exactly as `apply("struct_status")` does for the 1→7 frame.
    pub fn mark_built(&mut self, sid: &str) -> bool {
        if !self.structs.contains_key(sid) {
            return false;
        }
        let was = self.sattr(sid, S_STATUS);
        if was & status::BUILT != 0 {
            return false;
        }
        Self::set(&mut self.struct_attrs, sid, S_STATUS, was | status::BUILT);
        Self::set(&mut self.struct_attrs, sid, S_BUILD, 0);
        true
    }

    /// Restart a KNOWN planet's mine/refine clock at `block` (a completion
    /// we signed landed). Unknown planets and zero blocks are refused: this
    /// records what the chain did, it never invents a planet.
    pub fn clear_clock(&mut self, planet: &crate::mcp::types::PlanetId, kind: crate::mcp::types::TaskType) -> bool {
        use crate::mcp::types::TaskType;
        let idx = match kind {
            TaskType::Mine => P_MINE,
            TaskType::Refine => P_REFINE,
            _ => return false,
        };
        let planet_id = planet.as_str();
        if !self.planets.contains_key(planet_id) {
            return false;
        }
        Self::set(&mut self.planet_attrs, planet_id, idx, 0) == Applied::Changed
    }

    fn set<const N: usize>(store: &mut HashMap<String, [u64; N]>, oid: &str, i: usize, val: u64) -> Applied {
        let slot = store.entry(oid.to_string()).or_insert([0; N]);
        if slot[i] == val {
            Applied::NoChange
        } else {
            slot[i] = val;
            Applied::Changed
        }
    }

    /// Fold one GRASS frame into the store.
    ///
    /// Values in these payloads are ABSOLUTE (the new value, never a delta),
    /// so re-applying a change the snapshot already reflects is harmless. The
    /// hazard is the other direction — an OLD frame replayed over a NEWER
    /// snapshot would regress a field — so planet-activity frames (which
    /// carry `block_height`) are dropped when older than the snapshot, and
    /// grid frames (which carry only `updated_at`) when stamped before it.
    /// A frame that beats the guard by indexer lag alone is corrected by the
    /// very next frame for that field, and every sign re-verifies anyway.
    pub fn apply(&mut self, category: &str, subject: &str, detail: &Value) -> Applied {
        // Two transports, two shapes. The in-app tap (structs-config.js)
        // flattens top-level extras + `detail` into one object before Rust
        // sees it; a raw NATS planet-activity frame still nests the row fields
        // (`struct_id`, `status`, …) under `detail`. Accept both, nested keys
        // winning, so a direct subscriber and the webview tap agree.
        let merged;
        let detail = match detail.get("detail") {
            Some(Value::Object(inner)) => {
                let mut m = detail.as_object().cloned().unwrap_or_default();
                m.remove("detail");
                for (k, v) in inner {
                    m.insert(k.clone(), v.clone());
                }
                merged = Value::Object(m);
                &merged
            }
            _ => detail,
        };
        let now = crate::hasher::types::now_millis();
        let bh = to_u64(detail.get("block_height"));
        if bh != 0 && bh < self.min_height {
            self.events_skipped_stale += 1;
            return Applied::Stale;
        }
        let subj = crate::mcp::types::Subject::parse(subject);
        // A known category whose frame does not deserialise is counted and
        // ignored — never applied as zeros.
        macro_rules! parsed {
            ($t:ty) => {
                match frame::parse::<$t>(detail) {
                    Some(f) => f,
                    None => {
                        self.events_malformed += 1;
                        return Applied::Ignored;
                    }
                }
            };
        }
        let res = if subj.family == crate::mcp::types::SubjectFamily::Grid {
            let g = parsed!(frame::Grid);
            let Some(idx) = GRID_ATTRS.iter().position(|n| *n == g.attribute_type) else {
                return Applied::Ignored;
            };
            if g.object_id.is_empty() {
                return Applied::Ignored;
            }
            if let Some(ts) = g.updated_at.as_deref().and_then(iso_to_unix) {
                if self.taken_unix_s > 0.0 && ts + 2.0 < self.taken_unix_s {
                    self.events_skipped_stale += 1;
                    return Applied::Stale;
                }
            }
            // `value_p` is the precise base-unit value; `value` is a floored
            // display figure (structsLoad 2935 vs 2935000). Never mix them.
            Self::set(&mut self.grid, &g.object_id, idx, g.value_p.or(g.value).unwrap_or(0))
        } else {
            match category {
                "struct_status" => {
                    let f = parsed!(frame::Status);
                    let sid = f.struct_id;
                    let new = f.status.unwrap_or(0);
                    let was = self.sattr(&sid, S_STATUS);
                    let r = Self::set(&mut self.struct_attrs, &sid, S_STATUS, new);
                    // Build completion is announced only as 1→7; the chain
                    // clears `blockStartBuild` in the same tx and never streams
                    // that. Measured: 11 of 41 build-clock changes in a window
                    // were exactly these silent resets. Mirror the chain.
                    if new & status::BUILT != 0 && was & status::BUILT == 0 {
                        Self::set(&mut self.struct_attrs, &sid, S_BUILD, 0);
                    }
                    // The planet's active-rig counts are never streamed, but
                    // they move exactly when a rig's ONLINE bit does — the
                    // chain's GoOnline/GoOffline (mirrored in
                    // mirror::transition). Destruction clears the bit too.
                    // A replayed frame has was == new and changes nothing.
                    if (was ^ new) & status::ONLINE != 0 {
                        self.count_rig_online(&sid, new & status::ONLINE != 0);
                    }
                    if new & status::SHIPPED_OUT != 0 {
                        // Read as a struct it would be one still being built.
                        self.structs.remove(&sid);
                        self.struct_attrs.remove(&sid);
                    } else if new & status::BUILT != 0 && !self.structs.contains_key(&sid) {
                        // Bought from a depot: built on arrival, never announced
                        // by a build clock.
                        self.pending_new.insert(sid.clone());
                    }
                    r
                }
                "struct_health" => {
                    let f = parsed!(frame::Health);
                    Self::set(&mut self.struct_attrs, &f.struct_id, S_HEALTH, f.health.unwrap_or(0))
                }
                "struct_block_build_start" => {
                    let f = parsed!(frame::Clock);
                    if !f.struct_id.is_empty() && !self.structs.contains_key(&f.struct_id) {
                        self.pending_new.insert(f.struct_id.clone());
                    }
                    let b = f.block.or(f.block_height).unwrap_or(0);
                    Self::set(&mut self.struct_attrs, &f.struct_id, S_BUILD, b)
                }
                "struct_defense_add" => {
                    let f = parsed!(frame::Defense);
                    let idx = crate::mcp::types::StructId::parse(&f.protected_struct_id).map(|p| p.index()).unwrap_or(0);
                    if f.defender_struct_id.is_empty() {
                        return Applied::Ignored;
                    }
                    Self::set(&mut self.struct_attrs, &f.defender_struct_id, S_PROTECTED, idx)
                }
                "struct_defense_remove" => {
                    let f = parsed!(frame::Defense);
                    if f.defender_struct_id.is_empty() {
                        return Applied::Ignored;
                    }
                    Self::set(&mut self.struct_attrs, &f.defender_struct_id, S_PROTECTED, 0)
                }
                "struct_move" => {
                    let f = parsed!(frame::Move);
                    match self.structs.get_mut(&f.struct_id) {
                        Some(row) => {
                            let next = StructRow {
                                location_type: f.location_type,
                                location_id: f.location_id,
                                operating_ambit: f.ambit,
                                slot: f.slot.unwrap_or(0),
                                ..row.clone()
                            };
                            if *row == next {
                                Applied::NoChange
                            } else {
                                *row = next;
                                Applied::Changed
                            }
                        }
                        None => Applied::Ignored,
                    }
                }
                "shield_change" => {
                    let f = parsed!(frame::Shield);
                    Self::set(&mut self.planet_attrs, &f.planet_id, P_SHIELD, f.planetary_shield.unwrap_or(0))
                }
                // The planet ore clocks (`{block, planet_id}`). Absent from the
                // production stream until autumn 2026; they now arrive one per
                // mine and one per refine, and are the freshest source there
                // is. The LCD clock sweep (`maybe_hot_refresh`) runs only while
                // the native stream is not the source of record.
                "struct_block_ore_mine_start" | "struct_block_ore_refine_start" => {
                    let f = parsed!(frame::Clock);
                    if f.planet_id.is_empty() {
                        return Applied::Ignored;
                    }
                    let b = f.block.or(f.block_height).unwrap_or(0);
                    let idx = if category == "struct_block_ore_mine_start" { P_MINE } else { P_REFINE };
                    Self::set(&mut self.planet_attrs, &f.planet_id, idx, b)
                }
                // The raid clock frame carries the clock itself
                // (`block_start_raid`, 0 when the raid ended). Reading the frame
                // height instead — as this did until 2026-09-05 — wrote a LIVE
                // raid clock for every raid that had just ended.
                "block_raid_start" => {
                    let f = parsed!(frame::RaidStart);
                    if f.planet_id.is_empty() {
                        return Applied::Ignored;
                    }
                    let b = f.block_start_raid.or(f.block).or(f.block_height).unwrap_or(0);
                    Self::set(&mut self.planet_attrs, &f.planet_id, P_RAID, b)
                }
                // An explore lands the player's OWN fleet (fleet 9-N belongs to
                // player 1-N) on the new planet; nothing else in the stream says
                // "this player's planet changed", and the player row otherwise
                // waits for the next 10-minute refresh. That gap is what sent
                // auto_harvest exploring the planet it had already left ("cannot
                // be explored while current planet has ore", 59 rejects in a
                // day) and auto_build to a slot on a planet that no longer
                // existed. Move the player now.
                //
                // EVERY fleet that arrives moves in the cache, not only the
                // owner's. A visitor's arrival (a raider's, above all) used to
                // be dropped here, so its fleet row kept saying "home" for the
                // whole raid. The fleet row is the only place a visitor can be
                // found from — the guild feed carries no `locationListStart`
                // on the planet row and the stream never patches list
                // pointers — so the raid view's board drew the attacker half
                // empty for a raid it was showing the log of (2-21740,
                // 2026-09-14). The owner's planet still moves only for the
                // owner's own fleet.
                "fleet_arrive" => {
                    let f = parsed!(frame::FleetArrive);
                    let planet = subj.object.as_ref().and_then(|o| o.as_planet());
                    let (Ok(fleet), Some(planet)) = (crate::mcp::types::FleetId::parse(&f.fleet_id), planet) else {
                        return Applied::Ignored;
                    };
                    let planet_s = planet.to_string();
                    let mut changed = false;
                    if let Some(fl) = self.fleets.get_mut(&fleet.to_string()).and_then(|v| v.as_object_mut()) {
                        if fl.get("locationId").and_then(|v| v.as_str()) != Some(planet_s.as_str()) {
                            fl.insert("locationType".into(), Value::String("planet".into()));
                            fl.insert("locationId".into(), Value::String(planet_s.clone()));
                            changed = true;
                        }
                        changed |= set_fleet_status(fl, f.fleet_status.as_deref());
                    }
                    if let Some(owner) = subj.player.as_ref().filter(|o| o.index() == fleet.index()) {
                        if let Some(obj) = self.players.get_mut(&owner.to_string()).and_then(|v| v.as_object_mut()) {
                            if obj.get("planetId").and_then(|v| v.as_str()) != Some(planet_s.as_str()) {
                                obj.insert("planetId".into(), Value::String(planet_s.clone()));
                                changed = true;
                            }
                        }
                    }
                    if changed { Applied::Changed } else { Applied::Ignored }
                }
                // The mirror: a fleet that left is no longer here. Only a row
                // still pointing at THIS planet is cleared — the arrive at the
                // destination is a separate frame on a separate subject and
                // may land first; the depart that follows must not undo it.
                "fleet_depart" => {
                    let f = parsed!(frame::FleetArrive);
                    let planet = subj.object.as_ref().and_then(|o| o.as_planet());
                    let (Ok(fleet), Some(planet)) = (crate::mcp::types::FleetId::parse(&f.fleet_id), planet) else {
                        return Applied::Ignored;
                    };
                    let planet_s = planet.to_string();
                    match self.fleets.get_mut(&fleet.to_string()).and_then(|v| v.as_object_mut()) {
                        Some(fl) if fl.get("locationId").and_then(|v| v.as_str()) == Some(planet_s.as_str()) => {
                            fl.insert("locationId".into(), Value::String(String::new()));
                            set_fleet_status(fl, f.fleet_status.as_deref());
                            Applied::Changed
                        }
                        _ => Applied::Ignored,
                    }
                }
                // The whole player row, in the guild's own shape (the same
                // shape the snapshot's player list was built from), streamed
                // whenever the chain changes the player: an explore, a guild
                // move, a rename, a portrait — and a brand-new player, which
                // until now stayed unknown to the snapshot (and cost a chain
                // read per scan) until the next full refresh. Merge, never
                // replace: fields the frame does not carry keep their value.
                "player_consensus" => {
                    let Some(obj) = detail.as_object() else { return Applied::Ignored };
                    let Some(pid) = obj.get("id").and_then(|v| v.as_str()).filter(|s| crate::mcp::types::PlayerId::parse(s).is_ok()) else {
                        return Applied::Ignored;
                    };
                    if let Some(ts) = obj.get("updated_at").and_then(|v| v.as_str()).and_then(iso_to_unix) {
                        if self.taken_unix_s > 0.0 && ts + 2.0 < self.taken_unix_s {
                            self.events_skipped_stale += 1;
                            return Applied::Stale;
                        }
                    }
                    merge_player_row(self.players.entry(pid.to_string()).or_insert_with(|| Value::Object(Map::new())), obj)
                }
                _ => Applied::Ignored,
            }
        };
        if res == Applied::Changed {
            self.events_applied += 1;
            self.last_event_ms = now;
        }
        res
    }

    /// Fold a freshly-read struct entity (the pre-sign re-verify, or a
    /// `pending_new` fetch) back into the store so the next scan sees it.
    pub fn absorb_struct_entity(&mut self, entity: &Value) {
        let Some(s) = entity.get("Struct") else { return };
        let id = str_of(s, "id");
        if id.is_empty() {
            return;
        }
        self.structs.insert(
            id.clone(),
            StructRow {
                id: id.clone(),
                type_id: match s.get("type") {
                    Some(Value::Number(n)) => n.to_string(),
                    other => other.and_then(|x| x.as_str()).unwrap_or("").to_string(),
                },
                owner: str_of(s, "owner"),
                location_type: str_of(s, "locationType"),
                location_id: str_of(s, "locationId"),
                operating_ambit: str_of(s, "operatingAmbit"),
                slot: to_u64(s.get("slot")),
            },
        );
        if let Some(sa) = entity.get("structAttributes") {
            let a = self.struct_attrs.entry(id.clone()).or_insert([0; 7]);
            for (i, n) in STRUCT_ATTRS.iter().enumerate() {
                if let Some(v) = sa.get(*n) {
                    a[i] = to_u64(Some(v));
                }
            }
            // The entity carries the booleans; if `status` was absent (older
            // node), rebuild it from them.
            if sa.get("status").is_none() {
                let mut st = 0;
                for (k, bit) in [
                    ("isMaterialized", status::MATERIALIZED),
                    ("isBuilt", status::BUILT),
                    ("isOnline", status::ONLINE),
                    ("isDestroyed", status::DESTROYED),
                    ("isHidden", status::HIDDEN),
                    ("isLocked", status::LOCKED),
                ] {
                    if sa.get(k).and_then(|v| v.as_bool()).unwrap_or(false) {
                        st |= bit;
                    }
                }
                a[S_STATUS] = st;
            }
        }
        self.pending_new.remove(&id);
    }

    pub fn summary(&self) -> Value {
        json!({
            "height": self.height,
            "min_height": self.min_height,
            "age_s": ((crate::hasher::types::now_millis() - self.taken_ms) / 1000.0).max(0.0).round(),
            // The one trust rule (scans, verify and entity() all ask it).
            "trusted": self.trusted_at(crate::hasher::types::now_millis()),
            "full_walk_age_s": if self.based_ms > 0.0 { ((crate::hasher::types::now_millis() - self.based_ms) / 1000.0).max(0.0).round() } else { -1.0 },
            "structs": self.structs.len(),
            "struct_attr_objects": self.struct_attrs.len(),
            "planets": self.planets.len(),
            "fleets": self.fleets.len(),
            "players": self.players.len(),
            "grid_objects": self.grid.len(),
            "events_applied": self.events_applied,
            "events_skipped_stale": self.events_skipped_stale,
            "events_malformed": self.events_malformed,
            "rejected_rows": self.rejected_rows,
            "pinned": self.pinned,
            "replay_gap": self.replay_gap,
            "refresh_every_s": (refresh_interval_ms(self) / 1000.0) as u64,
            "pending_new_structs": self.pending_new.len(),
            "fed_by": fed_by(),
            "hot_age_s": hot_age_ms().map(|a| (a / 1000.0) as u64),
            "last_event_age_s": if self.last_event_ms > 0.0 {
                json!(((crate::hasher::types::now_millis() - self.last_event_ms) / 1000.0).round())
            } else { Value::Null },
            "last_frame_age_s": if self.last_frame_ms > 0.0 {
                json!(((crate::hasher::types::now_millis() - self.last_frame_ms) / 1000.0).round())
            } else { Value::Null },
        })
    }
}

// ── Process-global instance ─────────────────────────────────────────────────

static CURRENT: LazyLock<RwLock<Option<Snapshot>>> = LazyLock::new(|| RwLock::new(None));
/// Frames that arrive while a refresh is in flight are queued and replayed
/// onto the NEW snapshot (guarded by height), so a refresh never loses the
/// changes that landed during its own ~8 s fetch.
static REFRESHING: AtomicBool = AtomicBool::new(false);
/// When the refresh that is running began.
static REFRESH_BEGAN_MS: AtomicU64 = AtomicU64::new(0);
/// Woken when a full refresh finishes (either way), so a request that
/// arrives mid-refresh can join it instead of being refused.
static REFRESH_DONE: tokio::sync::Notify = tokio::sync::Notify::const_new();
static PENDING: LazyLock<Mutex<Vec<(String, String, Value)>>> = LazyLock::new(|| Mutex::new(Vec::new()));
const PENDING_CAP: usize = 60_000;
/// Frames dropped because PENDING was full, since the current refresh began.
static PENDING_DROPPED: AtomicU64 = AtomicU64::new(0);

/// The last [`RECENT_CAP`] height-stamped frames, whether or not a refresh is
/// running. GRASS can run ahead of the LCD node a refresh is pinned to, so a
/// frame for a block past the pin can arrive just BEFORE the refresh starts —
/// too early for PENDING, too new for the pages. Those are replayed from here.
const RECENT_CAP: usize = 4_096;
static RECENT: LazyLock<Mutex<std::collections::VecDeque<(u64, u64, String, String, Value)>>> =
    LazyLock::new(|| Mutex::new(std::collections::VecDeque::with_capacity(RECENT_CAP)));
static FRAME_SEQ: AtomicU64 = AtomicU64::new(0);

fn frame_block_height(detail: &Value) -> u64 {
    let bh = to_u64(detail.get("block_height"));
    if bh != 0 {
        return bh;
    }
    detail.get("detail").map(|d| to_u64(d.get("block_height"))).unwrap_or(0)
}

/// Frames that arrived before `before_seq` and describe a block strictly
/// after `height` — newer than every page of a snapshot taken at `height`.
fn recent_frames_after(before_seq: u64, height: u64) -> Vec<(String, String, Value)> {
    RECENT.lock().map(|q| select_frames_after(q.iter(), before_seq, height)).unwrap_or_default()
}

fn select_frames_after<'a>(
    frames: impl Iterator<Item = &'a (u64, u64, String, String, Value)>,
    before_seq: u64,
    height: u64,
) -> Vec<(String, String, Value)> {
    frames
        .filter(|(seq, bh, ..)| *seq < before_seq && *bh > height)
        .map(|(_, _, c, s, d)| (c.clone(), s.clone(), d.clone()))
        .collect()
}

/// Player, planet or fleet rows, kept whole by id; a row of another kind is
/// refused and counted.
fn add_entities(store: &mut HashMap<String, Value>, rows: &[Value], kind: crate::mcp::types::ObjectKind, rejected: &mut u64) {
    for r in rows {
        match crate::mcp::types::ObjectId::parse(&str_of(r, "id")) {
            Ok(o) if o.kind == kind => {
                store.insert(o.to_string(), r.clone());
            }
            _ => *rejected += 1,
        }
    }
}

/// Attribute rows (`{attributeId, value}`) into an index-per-object store,
/// setting only the index each row names. The one ingest for attribute rows,
/// whether a full walk or an incremental read.
fn fill_attr_rows<const N: usize>(store: &mut HashMap<String, [u64; N]>, rows: &[Value], rejected: &mut u64) {
    for r in rows {
        let Some(row) = frame::parse::<frame::AttrIn>(r) else {
            *rejected += 1;
            continue;
        };
        let Some((attr, oid)) = parse_attribute_id(&row.attribute_id) else { continue };
        if attr >= N {
            continue;
        }
        store.entry(oid).or_insert([0; N])[attr] = row.value.unwrap_or(0);
    }
}

/// Copy every field of `new` onto `held` (both objects), keeping fields only
/// `held` has.
fn merge_row(held: &mut Value, new: &Value) {
    match (held.as_object_mut(), new.as_object()) {
        (Some(h), Some(n)) => {
            for (k, v) in n {
                h.insert(k.clone(), v.clone());
            }
        }
        _ => *held = new.clone(),
    }
}

/// After a merge: a slot the incoming row shows EMPTY keeps the struct the
/// old row had there while that struct still stands (the indexer can trail
/// the stream). A slot the incoming row fills, or whose struct is gone, takes
/// the incoming value.
fn keep_live_slots(held: &mut Value, old: &Value, structs: &HashMap<String, StructRow>) {
    for ambit in ["land", "water", "air", "space"] {
        let (Some(new), Some(prev)) = (held.get(ambit).and_then(|a| a.as_array()).cloned(), old.get(ambit).and_then(|a| a.as_array())) else {
            continue;
        };
        let merged: Vec<Value> = new
            .iter()
            .enumerate()
            .map(|(i, v)| {
                let empty = v.as_str().is_none_or(|s| s.is_empty());
                match prev.get(i).and_then(|p| p.as_str()).filter(|p| !p.is_empty()) {
                    Some(p) if empty && structs.contains_key(p) => Value::String(p.to_string()),
                    _ => v.clone(),
                }
            })
            .collect();
        held[ambit] = Value::Array(merged);
    }
}

/// Read the live snapshot, if one has been taken. Callers hold the read lock
/// only for the closure — clone out what you need, do not await inside.
// ── Survives a restart ──────────────────────────────────────────────────────
// The galaxy is ~11 LCD requests and ~8 seconds to rebuild, and every loop's
// first scan waits on it. Last session's snapshot is restored on the first
// read, off-thread (it is tens of megabytes), and only if nothing live has
// landed first. Its `taken_ms` and `height` are OLD, deliberately: every
// consumer already measures a snapshot's age against its own cadence, and the
// loops verify against the chain before they sign — a restored snapshot is a
// head start, never a source of truth.
const SNAPSHOT_CACHE: &str = "perception_snapshot";
static RESTORE_STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static RESTORE_DONE: AtomicBool = AtomicBool::new(false);

/// The saved copy is 150 MB of JSON: a second or two to read. Bounded.
async fn wait_for_restore() {
    restore_in_background();
    for _ in 0..80 {
        if RESTORE_DONE.load(Ordering::SeqCst) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
}

fn restore_in_background() {
    if RESTORE_STARTED.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::Builder::new()
        .name("perception-restore".into())
        .spawn(|| {
            if let Some(saved) = crate::mcp::cache_store::load::<Snapshot>(SNAPSHOT_CACHE) {
                if let Ok(mut g) = CURRENT.write() {
                    if g.is_none() {
                        *g = Some(saved);
                    }
                }
            }
            RESTORE_DONE.store(true, Ordering::SeqCst);
        })
        .ok();
}

/// Between full walks the live copy is saved this often, so a restart starts
/// from the last hour and not from this morning.
const PERSIST_EVERY_MS: f64 = 60.0 * 60_000.0;
static LAST_PERSIST_MS: AtomicU64 = AtomicU64::new(0);

fn persist_snapshot(snap: &Snapshot) {
    LAST_PERSIST_MS.store(crate::hasher::types::now_millis() as u64, Ordering::Relaxed);
    crate::mcp::cache_store::save_in_background(SNAPSHOT_CACHE, snap.clone());
}

pub fn with_snapshot<R>(f: impl FnOnce(&Snapshot) -> R) -> Option<R> {
    restore_in_background();
    CURRENT.read().ok()?.as_ref().map(f)
}

pub fn is_ready() -> bool {
    CURRENT.read().map(|g| g.is_some()).unwrap_or(false)
}

/// GRASS ingest hook — call from `push_game_event` for EVERY frame (the
/// webapp subscribes `structs.>`, so the whole galaxy's deltas pass through).
/// Cheap: a category match and one hash-map write.
pub fn on_grass(category: &str, subject: &str, detail: &Value) {
    let bh = frame_block_height(detail);
    if bh != 0 {
        let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
        if let Ok(mut q) = RECENT.lock() {
            if q.len() >= RECENT_CAP {
                q.pop_front();
            }
            q.push_back((seq, bh, category.to_string(), subject.to_string(), detail.clone()));
        }
    }
    if REFRESHING.load(Ordering::Relaxed) {
        if let Ok(mut q) = PENDING.lock() {
            if q.len() < PENDING_CAP {
                q.push((category.to_string(), subject.to_string(), detail.clone()));
            } else {
                PENDING_DROPPED.fetch_add(1, Ordering::Relaxed);
            }
        }
        // Fall through: also apply to the OLD snapshot so readers during the
        // refresh stay as fresh as before.
    }
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            s.last_frame_ms = crate::hasher::types::now_millis();
            s.apply(category, subject, detail);
        }
    }
}

/// Fold a just-read entity into the live snapshot (pre-sign re-verify path).
pub fn absorb_struct_entity(entity: &Value) {
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            s.absorb_struct_entity(entity);
        }
    }
}

/// Fill a planet's or fleet's EMPTY slots from a freshly read slot map
/// (`land`/`water`/`air`/`space` arrays of struct ids). Never clears a slot:
/// the indexed source can trail the GRASS-fed snapshot, and a slot it still
/// shows empty may already be taken here.
pub fn fill_slots(kind: crate::mcp::types::LocationKind, loc: &str, map: &Value) {
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            let rows = match kind {
                crate::mcp::types::LocationKind::Planet => &mut s.planets,
                crate::mcp::types::LocationKind::Fleet => &mut s.fleets,
            };
            if let Some(row) = rows.get_mut(loc) {
                fill_slots_in_row(row, map);
            }
        }
    }
}

/// The fill rule itself. Pure.
pub(crate) fn fill_slots_in_row(row: &mut Value, map: &Value) {
    for ambit in ["land", "water", "air", "space"] {
        let Some(fresh) = map.get(ambit).and_then(|a| a.as_array()) else { continue };
        let Some(obj) = row.as_object_mut() else { return };
        let arr = obj.entry(ambit).or_insert_with(|| Value::Array(Vec::new()));
        let Some(arr) = arr.as_array_mut() else { continue };
        for (i, v) in fresh.iter().enumerate() {
            let Some(id) = v.as_str().filter(|x| !x.is_empty()) else { continue };
            while arr.len() <= i {
                arr.push(Value::String(String::new()));
            }
            if arr[i].as_str().map_or(true, |x| x.is_empty()) {
                arr[i] = Value::String(id.to_string());
            }
        }
    }
}

/// Fold a just-read PLANET entity into the live snapshot: its attributes
/// (the ore clocks, in case a frame was missed) and grid. Call after a
/// pre-sign planet read so the next scan stops re-nominating a struct whose
/// planet clock already moved (measured: a dozen false candidates per scan,
/// each costing two chain reads, until the next 10-minute refresh).
pub fn absorb_planet_entity(entity: &Value) {
    let Some(p) = entity.get("Planet") else { return };
    let id = str_of(p, "id");
    if id.is_empty() {
        return;
    }
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            s.planets.insert(id.clone(), p.clone());
            if let Some(pa) = entity.get("planetAttributes") {
                let a = s.planet_attrs.entry(id.clone()).or_insert([0; 16]);
                for (i, n) in PLANET_ATTRS.iter().enumerate() {
                    if let Some(v) = pa.get(*n) {
                        a[i] = to_u64(Some(v));
                    }
                }
            }
            if let Some(ga) = entity.get("gridAttributes") {
                let g2 = s.grid.entry(id).or_insert([0; GRID_N]);
                for (i, n) in GRID_ATTRS.iter().enumerate() {
                    if let Some(v) = ga.get(*n) {
                        g2[i] = to_u64(Some(v));
                    }
                }
            }
        }
    }
}

/// Drop a player's row so scans fall through to the chain for it until the
/// next refresh. For actions that change what the row POINTS AT and are not
/// streamed — an explore moves `planetId` to a planet we have never seen and
/// no GRASS frame carries the new id. Without this the loop kept re-signing
/// explores for six minutes against the old planet ("new planet cannot be
/// explored while current planet has ore available").
pub fn forget_player(pid: &str) {
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            s.players.remove(pid);
        }
    }
}

pub fn summary() -> Value {
    with_snapshot(|s| s.summary()).unwrap_or_else(|| json!({ "ready": false }))
}

/// Refresh cadence for the background snapshot. GRASS carries the deltas in
/// between; this bounds the blind spots (ore clocks, planet defence counts,
/// pruned rows) to one interval.
pub const REFRESH_EVERY_MS: f64 = 10.0 * 60_000.0;

/// The cadence while the native GRASS stream has carried every frame since
/// the snapshot was taken. A full walk re-downloads the whole galaxy
/// (measured 2026-11-10: ~660 MB of JSON per refresh, ~95 GB a day at the
/// base cadence), and with an unbroken feed it only re-learns what the
/// stream does not carry — planet defence counts and pruned rows — so those
/// are the fields that may now be up to this old.
pub const REFRESH_STRETCHED_MS: f64 = 60.0 * 60_000.0;

/// The refresh rule, pure so it is testable. The long interval needs all of:
/// the stream authoritative right now, no break in it since the snapshot's
/// fetch began (a break is lost frames the snapshot cannot know about), and
/// a refresh that replayed every frame it queued. Anything else falls back
/// to the base cadence, which makes a stretched snapshot due at once.
pub(crate) fn refresh_interval_for(feed_authoritative: bool, feed_break_ms: f64, taken_ms: f64, replay_gap: u64) -> f64 {
    if feed_authoritative && feed_break_ms < taken_ms && replay_gap == 0 {
        REFRESH_STRETCHED_MS
    } else {
        REFRESH_EVERY_MS
    }
}

/// How often `s` is due to be replaced, as things stand now. Every age
/// guard (scan freshness, pre-sign trust) scales from this, so a snapshot
/// that is deliberately kept longer is not mistaken for a missed refresh.
pub fn refresh_interval_ms(s: &Snapshot) -> f64 {
    if s.caught_up {
        return REFRESH_EVERY_MS;
    }
    let interval = refresh_interval_for(
        crate::mcp::grass_native::authoritative(),
        crate::mcp::grass_native::last_break_ms() as f64,
        s.taken_ms,
        s.replay_gap,
    );
    // Behind an unbroken stream the refresh is INCREMENTAL (a few rows), so
    // it runs at the base cadence instead of a full walk once an hour.
    if interval == REFRESH_STRETCHED_MS && deltas_possible() {
        REFRESH_EVERY_MS
    } else {
        interval
    }
}

/* ── Incremental refresh ─────────────────────────────────────────────────
 *
 * A full walk of the seven stores is ~50 MB compressed (2026-11-11), most of
 * it the struct-attribute store, and the hourly re-walk behind an unbroken
 * stream was most of the app's traffic. The catalog takes `updated_since`,
 * but the indexer DELETES an attribute row that reaches zero, and a deleted
 * row is invisible to an incremental read. What makes it safe anyway:
 *
 *   * every zeroing of a GRID attribute or a struct's status/health/build
 *     clock/defence link arrives as a GRASS frame (all measured 100% live),
 *     so behind an unbroken stream the snapshot already holds those zeros;
 *   * struct rows are never deleted (a destroyed one keeps its row, flagged);
 *   * the planet fields GRASS never carries (defence counts, active rigs) are
 *     re-read from a FULL planet-attribute walk every `PLANET_ATTR_FULL_MS`
 *     — as old at worst as the hourly full walk used to leave them;
 *   * any break in the stream since the last full walk, a replay gap, a route
 *     that ignores the filter, or `FULL_REBASE_MS` since the last full walk
 *     makes the next refresh a full one, as before.
 */

/// A full walk of every store at least this often, whatever the stream says.
pub const FULL_REBASE_MS: f64 = 6.0 * 3_600_000.0;
/// The planet-attribute store is walked whole this often (unstreamed fields).
pub const PLANET_ATTR_FULL_MS: f64 = 60.0 * 60_000.0;
/// `updated_since` is a strict `>` on the indexer's write clock: overlap.
const DELTA_OVERLAP_S: i64 = 120;
/// An incremental read longer than this is not incremental: walk in full.
const DELTA_MAX_PAGES: u32 = 50;
/// Set when a route answered an incremental read with (nearly) its whole
/// store: it ignores the filter, so deltas would only cost more. Full walks
/// for the rest of the run.
static DELTA_UNSUPPORTED: AtomicBool = AtomicBool::new(false);
static DELTAS_OK: AtomicU64 = AtomicU64::new(0);
/// Failed incremental refreshes in a row; at `DELTA_GIVE_UP` they stop, so a
/// broken route costs one failed try per refresh at most a few times, not a
/// full walk every ten minutes for the rest of the run.
static DELTA_FAILS_IN_A_ROW: AtomicU64 = AtomicU64::new(0);
const DELTA_GIVE_UP: u64 = 3;
static DELTA_FALLBACKS: AtomicU64 = AtomicU64::new(0);
static DELTA_ROWS: AtomicU64 = AtomicU64::new(0);

fn deltas_possible() -> bool {
    !DELTA_UNSUPPORTED.load(Ordering::Relaxed) && snapshot_source() == SnapshotSource::Guild && fed_by() == "guild"
}

/// Pure: may this refresh be incremental?
#[allow(clippy::too_many_arguments)]
pub(crate) fn delta_rule(
    possible: bool,
    feed_authoritative: bool,
    feed_break_ms: f64,
    based_ms: f64,
    replay_gap: u64,
    now_ms: f64,
) -> bool {
    possible
        && feed_authoritative
        && based_ms > 0.0
        && feed_break_ms < based_ms
        && replay_gap == 0
        && now_ms - based_ms < FULL_REBASE_MS
}

fn delta_eligible(s: &Snapshot, now_ms: f64) -> bool {
    delta_rule(
        deltas_possible(),
        crate::mcp::grass_native::authoritative(),
        crate::mcp::grass_native::last_break_ms() as f64,
        s.based_ms,
        s.replay_gap,
        now_ms,
    )
}

/// Pure: an incremental read that came back with this many rows for a store
/// this size means the route ignored `updated_since`.
pub(crate) fn delta_ignored_filter(rows: usize, store: usize) -> bool {
    store >= 2_000 && rows * 2 >= store
}

/// One catalog list, only the rows updated after `since` (unix seconds).
async fn walk_guild_delta(client: &CosmosClient, path: &str, since: i64) -> Result<(Vec<Value>, u64), String> {
    let mut rows = Vec::new();
    let mut height = 0u64;
    let mut first_len: Option<usize> = None;
    for page in 1..=DELTA_MAX_PAGES {
        let (items, h, _) = client
            .guild
            .list_page_with_meta(&format!("{path}/page/{page}?updated_since={since}"), GUILD_PAGE_LIMIT)
            .await
            .map_err(|e| format!("{path} delta page {page}: {e}"))?;
        height = height.max(h.unwrap_or(0));
        let n = items.len();
        rows.extend(items);
        let first = *first_len.get_or_insert(n);
        if !crate::mcp::guild_api::page_walk_continues(first, n) {
            return Ok((rows, height));
        }
    }
    Err(format!("{path}: more than {DELTA_MAX_PAGES} pages changed — not incremental"))
}

/// The current snapshot plus every row the indexer changed since it was
/// taken (and, when due, the unstreamed planet fields walked whole). Errors
/// send the caller to a full walk.
async fn delta_refresh(client: &CosmosClient, t0: f64) -> Result<Snapshot, String> {
    let snap = with_snapshot(|s| s.clone()).ok_or("no snapshot to refresh incrementally")?;
    let planet_full = t0 - snap.planet_attrs_based_ms >= PLANET_ATTR_FULL_MS;
    bring_up_to_date(client, snap, t0, planet_full, true).await
}

/// `snap` plus every row changed since it was taken; `planet_full` walks the
/// planet attributes whole as well.
/// `short_gap` = the copy is minutes old, so an answer the size of the store
/// can only mean the route ignored `updated_since`. After hours away that many
/// rows may really have changed.
async fn bring_up_to_date(client: &CosmosClient, mut snap: Snapshot, t0: f64, planet_full: bool, short_gap: bool) -> Result<Snapshot, String> {
    let since = snap.taken_unix_s as i64 - DELTA_OVERLAP_S;
    let planet_walk = async {
        if planet_full {
            walk_guild_list(client, "/api/planet-attribute/all").await
        } else {
            walk_guild_delta(client, "/api/planet-attribute/all", since).await
        }
    };
    let result = tokio::join!(
        walk_guild_delta(client, "/api/struct/list/all", since),
        walk_guild_delta(client, "/api/struct-attribute/all", since),
        planet_walk,
        walk_guild_delta(client, "/api/grid/all", since),
        walk_guild_delta(client, "/api/player/list/all", since),
        walk_guild_delta(client, "/api/planet/list/all", since),
        walk_guild_delta(client, "/api/fleet/list/all", since),
    );
    let (st, sa, pa, gr, pl, pn, fl) = (result.0?, result.1?, result.2?, result.3?, result.4?, result.5?, result.6?);
    let mut checks = vec![
        ("struct", st.0.len(), snap.structs.len()),
        ("struct-attribute", sa.0.len(), snap.struct_attrs.len()),
        ("grid", gr.0.len(), snap.grid.len()),
        ("player", pl.0.len(), snap.players.len()),
        ("planet", pn.0.len(), snap.planets.len()),
        ("fleet", fl.0.len(), snap.fleets.len()),
    ];
    if !planet_full {
        checks.push(("planet-attribute", pa.0.len(), snap.planet_attrs.len()));
    }
    if let Some((name, rows, store)) = checks.iter().find(|(_, r, s)| short_gap && delta_ignored_filter(*r, *s)) {
        DELTA_UNSUPPORTED.store(true, Ordering::Relaxed);
        return Err(format!("{name} answered {rows} rows of {store} to updated_since — the route ignores it; full walks from now on"));
    }
    let pattr = adapt_attribute_rows(&pa.0, &PLANET_ATTRS);
    let folded = snap.apply_delta(
        &st.0,
        &adapt_attribute_rows(&sa.0, &STRUCT_ATTRS),
        if planet_full { &[] } else { &pattr },
        &adapt_attribute_rows(&gr.0, &GRID_ATTRS),
        &pl.0.iter().map(adapt_row).collect::<Vec<_>>(),
        &pn.0.iter().map(adapt_row).collect::<Vec<_>>(),
        &fl.0.iter().map(adapt_row).collect::<Vec<_>>(),
    );
    if planet_full {
        if pattr.is_empty() {
            return Err("planet-attribute walk gave 0 usable rows".into());
        }
        snap.replace_unstreamed_planet_attrs(&pattr);
        snap.planet_attrs_based_ms = t0;
    }
    if snap.rejection_rate_too_high() {
        return Err(format!("incremental read: {} rows refused at the ingest edge", snap.rejected_rows));
    }
    let h = [st.1, sa.1, pa.1, gr.1, pl.1, pn.1, fl.1].into_iter().max().unwrap_or(0);
    let h = if h == 0 { client.guild.indexer_height().await.unwrap_or(0) } else { h };
    snap.height = snap.height.max(h);
    snap.taken_ms = t0;
    snap.taken_unix_s = t0 / 1000.0;
    DELTA_ROWS.fetch_add(folded as u64, Ordering::Relaxed);
    Ok(snap)
}

/* ── Catching up at launch ───────────────────────────────────────────────
 *
 * A full walk takes minutes (335 s measured 2026-12-26), and until it landed
 * every loop's first scans read the chain player by player. Last session's
 * copy is on disk, so the first refresh of a run first reads what changed
 * since that was saved — seconds — and installs the result for the loops to
 * scan while the full walk runs behind it.
 *
 * What it cannot know: rows the indexer DELETED while the app was closed
 * (a value that reached zero), with no stream to have carried them. So it is
 * scannable but never `trusted`: a loop reads live what it is about to sign
 * on, and so do the windows. `based_ms` is 0, so nothing incremental
 * is ever built on top of it. */

/// The catch-up read gives way to the full walk after this long.
const CATCH_UP_MAX: std::time::Duration = std::time::Duration::from_secs(60);
static CATCH_UP_TRIED: AtomicBool = AtomicBool::new(false);

/// Pure: is the copy from last session worth bringing up to date? It must
/// come from a full walk, have missed no frame it knew of, and be no older
/// than an incremental chain is ever allowed to grow.
pub(crate) fn catch_up_rule(based_ms: f64, taken_ms: f64, replay_gap: u64, now_ms: f64) -> bool {
    based_ms > 0.0 && replay_gap == 0 && taken_ms > 0.0 && now_ms >= taken_ms && now_ms - taken_ms < FULL_REBASE_MS
}

impl Snapshot {
    /// Make a brought-up-to-date copy fit to scan: marked for what it is, and
    /// a struct that finished building while we were away loses its clock
    /// (its status row says built; the clock's deletion left no row).
    fn as_caught_up(mut self) -> Self {
        for a in self.struct_attrs.values_mut() {
            if a[S_STATUS] & status::BUILT != 0 {
                a[S_BUILD] = 0;
            }
        }
        self.based_ms = 0.0;
        self.caught_up = true;
        self
    }
}

/// Once per run, before the first full walk. Failure costs nothing: the walk
/// goes ahead as it always did.
async fn catch_up(client: &CosmosClient) {
    if CATCH_UP_TRIED.swap(true, Ordering::SeqCst)
        || !fed_by().is_empty()
        || snapshot_source() != SnapshotSource::Guild
        || !crate::mcp::grass_native::authoritative()
    {
        return;
    }
    wait_for_restore().await;
    let t0 = crate::hasher::types::now_millis();
    let Some(saved) = with_snapshot(|s| catch_up_rule(s.based_ms, s.taken_ms, s.replay_gap, t0).then(|| s.clone())).flatten() else {
        return;
    };
    let away_min = (t0 - saved.taken_ms) / 60_000.0;
    let read = tokio::time::timeout(CATCH_UP_MAX, bring_up_to_date(client, saved, t0, false, false))
        .await
        .unwrap_or_else(|_| Err(format!("not finished in {} s", CATCH_UP_MAX.as_secs())));
    match read {
        Ok(snap) => {
            let mut snap = snap.as_caught_up();
            if let Ok(mut g) = CURRENT.write() {
                // Under the lock, so no frame falls between the two copies.
                for (c, s, d) in PENDING.lock().map(|q| q.clone()).unwrap_or_default() {
                    snap.apply(&c, &s, &d);
                }
                snap.last_frame_ms = g.as_ref().map_or(0.0, |s| s.last_frame_ms).max(snap.last_frame_ms);
                *g = Some(snap);
            }
            crate::mcp::schedule::mark_dirty();
            crate::mcp::telemetry::tlog(
                "perception",
                crate::mcp::telemetry::Sev::Info,
                format!("caught last session's copy up in {:.1}s ({away_min:.0} min away); reading everything behind it", (crate::hasher::types::now_millis() - t0) / 1000.0),
            );
        }
        Err(e) => crate::mcp::telemetry::tlog(
            "perception",
            crate::mcp::telemetry::Sev::Notice,
            format!("last session's copy not caught up: {e}"),
        ),
    }
    // The walk that follows starts its own queue; what came before it is in
    // the recent frames it replays.
    if let Ok(mut q) = PENDING.lock() {
        q.clear();
    }
}

/* ── Trust: the ONE rule for answering from memory ───────────────────────
 *
 * Every reader that answers from the snapshot instead of the network — a
 * loop scan, a pre-sign verify, `entity()` for combat and windows — asks
 * this, so they cannot disagree about whether the snapshot is current. There
 * used to be three rules (scans: two intervals + a live feed; verify: two and
 * a half intervals, feed ignored; `entity()`: none at all), and the last let a
 * snapshot restored from disk at launch, hours old, answer combat reads until
 * the first refresh landed. */

/// A snapshot older than this many of its OWN refresh intervals is overdue:
/// two missed refreshes means the bulk source is down.
pub const TRUST_INTERVALS: f64 = 2.0;
/// If no GRASS frame has ARRIVED for this long (block heartbeats count; a
/// quiet galaxy is not a dead feed), the feed is presumed dead and the
/// snapshot stops being current from that moment.
pub const MAX_FRAME_GAP_MS: f64 = 120_000.0;

/// The oldest a snapshot on `refresh_interval_ms` may be and still answer.
pub fn max_trusted_age_ms(refresh_interval_ms: f64) -> f64 {
    TRUST_INTERVALS * refresh_interval_ms
}

/// The trust rule, pure so it is testable: younger than `max_age_ms` AND the
/// feed alive — a frame within [`MAX_FRAME_GAP_MS`], or (no frame yet) the
/// snapshot itself younger than that gap. Clock skew never counts as fresh.
pub fn is_fresh(age_ms: f64, last_frame_age_ms: Option<f64>, max_age_ms: f64) -> bool {
    if age_ms < 0.0 || age_ms >= max_age_ms {
        return false;
    }
    match last_frame_age_ms {
        Some(gap) => gap < MAX_FRAME_GAP_MS,
        None => age_ms < MAX_FRAME_GAP_MS,
    }
}

impl Snapshot {
    /// Whether this snapshot may answer for the chain at `now_ms`.
    pub fn trusted_at(&self, now_ms: f64) -> bool {
        !self.caught_up && self.scannable_at(now_ms)
    }

    /// Whether a loop may look for work in it: as fresh as the trust rule
    /// asks, a caught-up copy included.
    pub fn scannable_at(&self, now_ms: f64) -> bool {
        let last = self.last_frame_ms.max(self.last_event_ms);
        let gap = if last > 0.0 { Some(now_ms - last) } else { None };
        is_fresh(now_ms - self.taken_ms, gap, max_trusted_age_ms(refresh_interval_ms(self)))
    }
}

/// Whether the current snapshot may answer for the chain right now. `false`
/// when there is none, when it is overdue (a restored disk copy, a failed
/// refresh) or when the feed has gone silent.
pub fn trusted() -> bool {
    let now = crate::hasher::types::now_millis();
    with_snapshot(|s| s.trusted_at(now)).unwrap_or(false)
}

/// Whether loops may scan the current snapshot ([`Snapshot::scannable_at`]).
pub fn scannable() -> bool {
    let now = crate::hasher::types::now_millis();
    with_snapshot(|s| s.scannable_at(now)).unwrap_or(false)
}

/// [`snapshot_entity`], only while the snapshot is [`trusted`].
pub fn trusted_entity(kind: &str, id: &str) -> Option<Value> {
    let now = crate::hasher::types::now_millis();
    with_snapshot(|s| if s.trusted_at(now) { s.entity_of(kind, id) } else { None }).flatten().map(|v| completed(kind, v))
}

/// A player row has no name and no portrait of its own: the player directory
/// gives it both, so this reads like the chain's record. Outside the
/// snapshot's lock.
fn completed(kind: &str, mut v: Value) -> Value {
    if kind == "player" {
        crate::matrix::directory::complete_player(&mut v);
    }
    v
}

/// Structs at a location, or owned by a player — the trusted snapshot first
/// ([`Snapshot::struct_list_rows`]: every row, GRASS-fresh health and status),
/// the guild's `struct/list/location|owner` first page only when the snapshot
/// cannot answer. Exactly one of `location` / `owner` is expected.
pub async fn struct_list(
    client: &CosmosClient,
    location: Option<&str>,
    owner: Option<&str>,
) -> Result<crate::mcp::guild_api::GuildPage<Value>, String> {
    let now = crate::hasher::types::now_millis();
    if let Some(items) = with_snapshot(|s| s.trusted_at(now).then(|| s.struct_list_rows(location, owner))).flatten() {
        return Ok(crate::mcp::guild_api::GuildPage { items, page: 1, has_more: false });
    }
    match (location, owner) {
        (Some(l), _) => client.guild.struct_list_by_location(l, 1).await,
        (None, Some(o)) => client.guild.struct_list_by_owner(o, 1).await,
        (None, None) => Err("struct_list: give a location or an owner".into()),
    }
}

/// Kick a background refresh if the snapshot is missing or older than
/// [`REFRESH_EVERY_MS`] and none is in flight. Non-blocking: the caller's scan
/// proceeds on whatever is current (or the chain, via the loop_util shims).
/// Call from the top of any loop scan.
/// Start a refresh now if one is not already running (whether or not one is
/// due). Used at launch and by `loop_util::ensure_perception`.
pub fn request_refresh(client: &CosmosClient) {
    if REFRESHING.load(Ordering::Relaxed) {
        return;
    }
    let client = client.clone();
    tokio::spawn(async move {
        let _ = refresh(&client).await;
    });
}

pub fn is_refreshing() -> bool {
    REFRESHING.load(Ordering::Relaxed)
}

/// How long the running refresh has taken so far; `None` when none runs.
pub fn refreshing_for_ms() -> Option<f64> {
    let began = REFRESH_BEGAN_MS.load(Ordering::Relaxed);
    (is_refreshing() && began != 0).then(|| (crate::hasher::types::now_millis() as f64 - began as f64).max(0.0))
}

pub fn maybe_refresh(client: &CosmosClient) {
    maybe_hot_refresh(client);
    if REFRESHING.load(Ordering::Relaxed) {
        return;
    }
    let now = crate::hasher::types::now_millis();
    let due = with_snapshot(|s| s.caught_up || now - s.taken_ms >= refresh_interval_ms(s)).unwrap_or(true);
    if !due {
        return;
    }
    let client = client.clone();
    tokio::spawn(async move {
        // `refresh` logs its own outcome; a concurrent-start race just
        // returns "already in flight".
        let _ = refresh(&client).await;
    });
}

/// Structs announced by `struct_block_build_start` have no row until they
/// are read; give up to `max` of them their one entity read now so the very
/// next scan sees the new hull (type, location, slot) instead of waiting for
/// the 10-minute refresh. Bounded, so a build storm cannot turn this into a
/// fan-out. Returns how many were resolved.
pub async fn resolve_pending(client: &CosmosClient, max: usize) -> usize {
    // Several new structs waiting: ONE incremental read of the guild's struct
    // rows (`updated_since`) resolves them all, where each would otherwise be
    // its own entity read. Struct rows are never deleted (a destroyed struct
    // keeps its row, flagged), so an incremental read cannot miss one.
    let waiting = with_snapshot(|s| s.pending_new.len()).unwrap_or(0);
    if waiting >= PENDING_DELTA_AT && snapshot_source() == SnapshotSource::Guild {
        let _ = struct_row_delta(client).await;
    }
    let ids: Vec<String> = with_snapshot(|s| s.pending_new_structs()).unwrap_or_default();
    let mut done = 0;
    for sid in ids.into_iter().take(max) {
        match entity(client, "struct", &sid).await {
            Ok(_) => {
                // `entity` folded it in already.
                done += 1;
            }
            // Not found = pruned before we looked (or not yet indexed); drop
            // it so it does not queue forever. A real transient read error
            // leaves it for the next call.
            Err(e) if is_not_found(&e) => {
                if let Ok(mut g) = CURRENT.write() {
                    if let Some(s) = g.as_mut() {
                        s.pending_new.remove(&sid);
                    }
                }
            }
            Err(_) => {}
        }
    }
    done
}

/// Pending structs at or above which `resolve_pending` reads a row delta.
const PENDING_DELTA_AT: usize = 3;
/// At most one row delta per this long, shared by every loop.
const ROW_DELTA_EVERY_MS: f64 = 60_000.0;
/// `updated_since` is a strict `>` on the indexer's write time: overlap.
const ROW_DELTA_OVERLAP_S: i64 = 120;
const ROW_DELTA_MAX_PAGES: u32 = 10;
/// Unix seconds the last successful row delta started at (0 = never).
static ROW_DELTA_SINCE_S: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
static ROW_DELTA_AT_MS: Mutex<f64> = Mutex::new(0.0);
static ROW_DELTA_ROWS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Pure: where an incremental read starts — after the last delta, or the
/// snapshot's own fetch if that is later, less the overlap.
pub(crate) fn row_delta_since(last_delta_s: i64, snapshot_taken_ms: f64) -> i64 {
    last_delta_s.max((snapshot_taken_ms / 1000.0) as i64) - ROW_DELTA_OVERLAP_S
}

/// Fold every struct row the guild changed since the last read into the
/// snapshot: new structs get their row (type, ambit, slot — what GRASS never
/// streams), destroyed ones leave. Clocks and the defence link are not in a
/// row and are left as GRASS set them. Returns rows folded.
pub async fn struct_row_delta(client: &CosmosClient) -> Result<usize, String> {
    {
        let mut at = ROW_DELTA_AT_MS.lock().unwrap_or_else(|e| e.into_inner());
        let now = crate::hasher::types::now_millis();
        if now - *at < ROW_DELTA_EVERY_MS {
            return Ok(0);
        }
        *at = now;
    }
    let taken = with_snapshot(|s| s.taken_ms).ok_or("no snapshot to patch")?;
    let start_s = (crate::hasher::types::now_millis() / 1000.0) as i64;
    let since = row_delta_since(ROW_DELTA_SINCE_S.load(Ordering::Relaxed), taken);
    let mut folded = 0usize;
    let mut first_len: Option<usize> = None;
    for page in 1..=ROW_DELTA_MAX_PAGES {
        let (rows, _, _) = client
            .guild
            .list_page_with_meta(&format!("/api/struct/list/all/page/{page}?updated_since={since}"), 1000)
            .await?;
        let n = rows.len();
        if let Ok(mut g) = CURRENT.write() {
            if let Some(s) = g.as_mut() {
                for row in &rows {
                    let id = str_of(row, "id");
                    if id.is_empty() {
                        continue;
                    }
                    match struct_entity_from_guild_row(&id, row) {
                        Ok(e) => s.absorb_struct_entity(&e),
                        // Destroyed: the chain prunes it, and so does the store.
                        Err(_) => {
                            s.structs.remove(&id);
                            s.pending_new.remove(&id);
                        }
                    }
                    folded += 1;
                }
            }
        }
        let first = *first_len.get_or_insert(n);
        if !crate::mcp::guild_api::page_walk_continues(first, n) {
            ROW_DELTA_SINCE_S.store(start_s, Ordering::Relaxed);
            ROW_DELTA_ROWS.fetch_add(folded as u64, Ordering::Relaxed);
            return Ok(folded);
        }
    }
    // Too much changed for a delta: leave the cursor, the next full refresh
    // (and the per-entity reads) carry it.
    ROW_DELTA_ROWS.fetch_add(folded as u64, Ordering::Relaxed);
    Err(format!("struct row delta longer than {ROW_DELTA_MAX_PAGES} pages"))
}

/// Walk one LCD store to the end. Returns (rows, max height, server time).
// ── Guild-API ingest ────────────────────────────────────────────────────────
//
// The same seven stores from the indexer instead of the chain node: the
// catalog lists at 10,000 rows a page (~45 requests for the galaxy against
// the LCD's 11 of 60,000). Rows are snake_case SQL columns; a planet or fleet
// `map` is its slot arrays as a JSON string; attribute rows are
// (object_id, attribute_type, val). Everything is adapted to the LCD shapes
// `from_pages` and every consumer already speak, so the store's schema and
// the GRASS patching are identical whichever source fed it. The LCD walk
// stays as the failover, and `snapshot_source` picks the default.
//
// One thing the indexer changes: an attribute row is DELETED when its value
// reaches zero, so a zero is an absent row (from_pages already defaults
// absent to 0), and destroyed structs keep a base row with `is_destroyed`
// (the chain prunes them) — those are dropped so `structs` means "exists".

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SnapshotSource {
    Guild,
    Lcd,
}

impl SnapshotSource {
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "guild" | "guild_api" | "api" => Some(SnapshotSource::Guild),
            "lcd" | "chain" => Some(SnapshotSource::Lcd),
            _ => None,
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            SnapshotSource::Guild => "guild",
            SnapshotSource::Lcd => "lcd",
        }
    }
}

static SNAPSHOT_SOURCE: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub fn snapshot_source() -> SnapshotSource {
    if SNAPSHOT_SOURCE.load(Ordering::Relaxed) == 1 {
        SnapshotSource::Lcd
    } else {
        SnapshotSource::Guild
    }
}

/// Returns false (and changes nothing) for an unknown source.
pub fn set_snapshot_source(s: &str) -> bool {
    match SnapshotSource::parse(s) {
        Some(v) => {
            SNAPSHOT_SOURCE.store(if v == SnapshotSource::Lcd { 1 } else { 0 }, Ordering::Relaxed);
            true
        }
        None => false,
    }
}

/// Which source fed the CURRENT snapshot ("guild" / "lcd" / "").
static FED_BY: std::sync::Mutex<&'static str> = std::sync::Mutex::new("");

pub fn fed_by() -> &'static str {
    *FED_BY.lock().unwrap_or_else(|e| e.into_inner())
}

pub const GUILD_PAGE_LIMIT: usize = 10_000;
/// Upper bound on pages per catalog walk — a runaway guard, not a size
/// estimate. The struct-attribute store passed 600,000 rows in October 2026
/// (60 pages × 10,000), which turned the old cap of 60 into a hard refusal
/// of every refresh; a galaxy grows, so the bound must stay well clear of it.
const GUILD_MAX_PAGES: u32 = 500;

pub(crate) fn snake_to_camel(key: &str) -> String {
    let mut out = String::with_capacity(key.len());
    let mut upper = false;
    for c in key.chars() {
        if c == '_' {
            upper = true;
        } else if upper {
            out.extend(c.to_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    out
}

/// A planet/fleet `map` (JSON string or object) → the four ambit arrays.
fn map_arrays(v: &Value) -> Option<Map<String, Value>> {
    let parsed: Value = match v {
        Value::String(s) => serde_json::from_str(s).ok()?,
        Value::Object(_) => v.clone(),
        _ => return None,
    };
    let obj = parsed.as_object()?;
    let mut out = Map::new();
    for amb in ["land", "water", "air", "space"] {
        out.insert(amb.to_string(), obj.get(amb).cloned().unwrap_or_else(|| json!([])));
    }
    Some(out)
}

/// Generic guild row → LCD row: snake_case keys become camelCase and a `map`
/// string becomes the ambit arrays the LCD carries inline.
pub(crate) fn adapt_row(row: &Value) -> Value {
    let Some(obj) = row.as_object() else { return row.clone() };
    let mut out = Map::new();
    for (k, v) in obj {
        if k == "map" {
            if let Some(arrays) = map_arrays(v) {
                out.extend(arrays);
                continue;
            }
        }
        out.insert(snake_to_camel(k), v.clone());
    }
    Value::Object(out)
}

/// Struct base rows: destroyed ones are dropped (the LCD prunes them; their
/// status-35 attribute row still says destroyed for anyone who asks).
pub(crate) fn adapt_struct_rows(rows: &[Value]) -> Vec<Value> {
    rows.iter()
        .filter(|r| !crate::mcp::loop_util::parse_bool(r.get("is_destroyed")))
        .map(adapt_row)
        .collect()
}

/// Attribute rows (object_id, attribute_type, val) → the LCD's
/// `{attributeId: "<index>-<object_id>", value}` for `names`. Rows whose
/// type is not in `names` are dropped (the store has no slot for them).
pub(crate) fn adapt_attribute_rows(rows: &[Value], names: &[&str]) -> Vec<Value> {
    rows.iter()
        .filter_map(|r| {
            let oid = r.get("object_id").and_then(|x| x.as_str()).filter(|s| !s.is_empty())?;
            // The row id IS the chain's attribute id
            // (`<attr index>-<object type>-<object index>[-<sub index>]`, e.g.
            // `12-2-23537` = planet 2-23537's mine clock, `6-1-100-1` = a
            // typeCount with a sub index) and is authoritative: pass it through
            // verbatim so `parse_attribute_id` applies exactly the rules it
            // applies to LCD rows (unknown index or sub-indexed rows are
            // skipped the same way). The `attribute_type` name is a courtesy
            // the indexer does not always extend — every planet ore-clock row
            // it has written since 2026-08-24 carries a NULL name because its
            // index→name table stops at 10 — so it is only the fallback for a
            // row with no id.
            let val = r.get("val").or_else(|| r.get("value"))?;
            if let Some(id) = r.get("id").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                return Some(json!({ "attributeId": id, "value": val }));
            }
            let t = ["attribute_type", "type", "attribute"]
                .iter()
                .find_map(|k| r.get(*k).and_then(|x| x.as_str()))?;
            let idx = names.iter().position(|n| *n == t)?;
            let object = crate::mcp::types::ObjectId::parse(oid).ok()?;
            Some(json!({ "attributeId": crate::mcp::types::AttributeId::new(idx as u8, object).to_string(), "value": val }))
        })
        .collect()
}

/// Walk one guild catalog list at GUILD_PAGE_LIMIT rows a page, folding each
/// page into a `T` as it comes: the raw rows of a whole galaxy, held together,
/// took 13 GB. Returns it and the highest indexer height stamped on the pages.
async fn fold_guild_list<T: Default + Send>(guild: &crate::mcp::guild_api::GuildApiClient, path: &str, fold: impl Fn(&mut T, Vec<Value>) + Send + Sync) -> Result<(T, u64), String> {
    let mut into = T::default();
    match guild.walk_list_keyset(path, GUILD_PAGE_LIMIT, GUILD_MAX_PAGES, &mut |rows| fold(&mut into, rows)).await {
        Ok(height) => return Ok((into, height.unwrap_or(0))),
        Err(e) => crate::mcp::telemetry::tlog(
            "perception",
            crate::mcp::telemetry::Sev::Notice,
            format!("reading by page number instead: {e}"),
        ),
    }
    // The other walk starts over, so what this one folded goes.
    let mut into = T::default();
    let (height, complete) = guild.walk_list_each(path, GUILD_PAGE_LIMIT, GUILD_MAX_PAGES, &mut |rows| fold(&mut into, rows)).await?;
    if !complete {
        return Err(format!("{path}: walk capped at {GUILD_MAX_PAGES} pages — refusing a truncated store"));
    }
    Ok((into, height.unwrap_or(0)))
}

/// The rows of one guild catalog list, for a store small enough to hold whole.
async fn walk_guild_list(client: &CosmosClient, path: &str) -> Result<(Vec<Value>, u64), String> {
    fold_guild_list(&client.guild, path, |all: &mut Vec<Value>, rows| all.extend(rows)).await
}

/// One attribute store as it is folded: the rows by object, and how many were
/// refused.
struct AttrStore<const N: usize> {
    rows: HashMap<String, [u64; N]>,
    refused: u64,
}
impl<const N: usize> Default for AttrStore<N> {
    fn default() -> Self {
        Self { rows: HashMap::new(), refused: 0 }
    }
}
impl<const N: usize> AttrStore<N> {
    fn take(&mut self, rows: Vec<Value>, names: &[&str; N]) {
        fill_attr_rows(&mut self.rows, &adapt_attribute_rows(&rows, names), &mut self.refused);
    }
}

/// One store of whole rows (players, planets, fleets) as it is folded.
#[derive(Default)]
struct RowStore {
    rows: HashMap<String, Value>,
    refused: u64,
}
impl RowStore {
    fn take(&mut self, rows: Vec<Value>, kind: crate::mcp::types::ObjectKind) {
        let rows: Vec<Value> = rows.iter().map(adapt_row).collect();
        add_entities(&mut self.rows, &rows, kind, &mut self.refused);
    }
}

/// A new snapshot must be in the same league as the one it replaces. A
/// store that came back at a fraction of its previous size is a truncated
/// or mis-parsed walk, and installing it would make the loops act on a
/// galaxy most of which "does not exist".
pub(crate) fn snapshot_plausible(prev: Option<(usize, usize, usize)>, new: (usize, usize, usize)) -> Result<(), String> {
    let Some((ps, pp, pl)) = prev else { return Ok(()) };
    for (name, p, n) in [("structs", ps, new.0), ("players", pp, new.1), ("planets", pl, new.2)] {
        if p >= 100 && n < p / 2 {
            return Err(format!("guild snapshot has {n} {name} where the previous had {p} — refusing a truncated store"));
        }
    }
    Ok(())
}

/// Build a snapshot from the guild catalog. Errors (so the caller can fall
/// back to the LCD) when a store that can never legitimately be empty is.
async fn guild_pages(client: &CosmosClient, t0: f64) -> Result<Snapshot, String> {
    // The indexer cannot be pinned, so bracket the walk: every row describes
    // some state between the indexer's height before and after it.
    use crate::mcp::types::ObjectKind;
    let start_height = client.guild.indexer_height().await.unwrap_or(0);
    let result = tokio::join!(
        fold_guild_list(&client.guild, "/api/struct/list/all", |s: &mut Snapshot, rows| s.add_structs(&adapt_struct_rows(&rows))),
        fold_guild_list(&client.guild, "/api/struct-attribute/all", |s: &mut AttrStore<7>, rows| s.take(rows, &STRUCT_ATTRS)),
        fold_guild_list(&client.guild, "/api/planet-attribute/all", |s: &mut AttrStore<16>, rows| s.take(rows, &PLANET_ATTRS)),
        fold_guild_list(&client.guild, "/api/grid/all", |s: &mut AttrStore<GRID_N>, rows| s.take(rows, &GRID_ATTRS)),
        fold_guild_list(&client.guild, "/api/player/list/all", |s: &mut RowStore, rows| s.take(rows, ObjectKind::Player)),
        fold_guild_list(&client.guild, "/api/planet/list/all", |s: &mut RowStore, rows| s.take(rows, ObjectKind::Planet)),
        fold_guild_list(&client.guild, "/api/fleet/list/all", |s: &mut RowStore, rows| s.take(rows, ObjectKind::Fleet)),
    );
    let (st, sa, pa, gr, pl, pn, fl) = (result.0?, result.1?, result.2?, result.3?, result.4?, result.5?, result.6?);
    let heights = [st.1, sa.1, pa.1, gr.1, pl.1, pn.1, fl.1];
    let mut snap = st.0;
    snap.rejected_rows += sa.0.refused + pa.0.refused + gr.0.refused + pl.0.refused + pn.0.refused + fl.0.refused;
    snap.struct_attrs = sa.0.rows;
    snap.planet_attrs = pa.0.rows;
    snap.grid = gr.0.rows;
    snap.players = pl.0.rows;
    snap.planets = pn.0.rows;
    snap.fleets = fl.0.rows;
    for (name, n) in [
        ("structs", snap.structs.len()),
        ("struct attributes", snap.struct_attrs.len()),
        ("players", snap.players.len()),
        ("planets", snap.planets.len()),
        ("grid", snap.grid.len()),
    ] {
        if n == 0 {
            return Err(format!("guild catalog gave 0 usable {name} rows — row shape or route mismatch"));
        }
    }
    let prev = with_snapshot(|s| (s.structs.len(), s.players.len(), s.planets.len()));
    snapshot_plausible(prev, (snap.structs.len(), snap.players.len(), snap.planets.len()))?;
    if snap.rejection_rate_too_high() {
        return Err(format!("guild feed: {} rows refused at the ingest edge — not trusting this snapshot", snap.rejected_rows));
    }
    with_snapshot(|old| carry_sectors(&mut snap, old));
    snap.height = heights.iter().copied().max().unwrap_or(0);
    if snap.height == 0 {
        // The catalog lists do not stamp `meta.height`; the indexer's own
        // block endpoint does. Without it every guild snapshot reads "@0".
        snap.height = client.guild.indexer_height().await.unwrap_or(0);
    }
    snap.min_height = heights.iter().copied().filter(|h| *h > 0).min().unwrap_or(snap.height);
    if start_height > 0 && start_height < snap.min_height {
        snap.min_height = start_height;
    }
    snap.taken_ms = t0;
    snap.based_ms = t0;
    snap.planet_attrs_based_ms = t0;
    // Grid GRASS frames carry the indexer's `updated_at`; the indexer and this
    // machine keep wall clocks, so "served now" is the right freshness anchor.
    snap.taken_unix_s = t0 / 1000.0;
    Ok(snap)
}

// ── Sectors ──────────────────────────────────────────────────────────────────
//
// The guild's planet list leaves a planet's `sector` out, so a guild-fed
// snapshot has none: the map drew one field and Sector Blitz had no planets.
// The chain sets a sector once and never changes it, so it is read from there
// once per planet and carried from snapshot to snapshot after that.

/// More planets than this without a sector: walk the chain's planet store
/// instead of reading them one at a time.
const SECTOR_SINGLES: usize = 400;
/// A failed or partial store walk is not tried again sooner than this.
const SECTOR_WALK_EVERY_MS: u64 = 60 * 60_000;
static SECTOR_WALK_MS: AtomicU64 = AtomicU64::new(0);
static SECTORS_RUNNING: AtomicBool = AtomicBool::new(false);

pub(crate) fn carry_sectors(new: &mut Snapshot, old: &Snapshot) {
    for (id, row) in new.planets.iter_mut() {
        let Some(o) = row.as_object_mut().filter(|o| !o.contains_key("sector")) else { continue };
        if let Some(x) = old.planets.get(id).and_then(|p| p.get("sector")) {
            o.insert("sector".into(), x.clone());
        }
    }
}

pub(crate) fn without_sector(s: &Snapshot) -> Vec<String> {
    s.planets.iter().filter(|(_, p)| p.get("sector").is_none()).map(|(id, _)| id.clone()).collect()
}

/// Write sectors into the planets that have none. Returns how many it filled.
pub(crate) fn put_sectors(s: &mut Snapshot, found: &HashMap<String, Value>) -> usize {
    let mut n = 0;
    for (id, x) in found {
        if let Some(o) = s.planets.get_mut(id).and_then(|p| p.as_object_mut()).filter(|o| !o.contains_key("sector")) {
            o.insert("sector".into(), x.clone());
            n += 1;
        }
    }
    n
}

async fn read_sectors(client: &CosmosClient, ids: Vec<String>) -> Result<HashMap<String, Value>, String> {
    use futures_util::StreamExt as _;
    // The chain leaves a zero out of an entity; "0" is a sector read as none.
    let of = |p: &Value| p.get("sector").cloned().unwrap_or_else(|| json!("0"));
    if ids.len() <= SECTOR_SINGLES {
        let rows: Vec<(String, Option<Value>)> = futures_util::stream::iter(ids)
            .map(|id| async move {
                let got = client.query_entity("planet", &id).await.ok().and_then(|v| v.get("Planet").map(of));
                (id, got)
            })
            .buffer_unordered(6)
            .collect()
            .await;
        return Ok(rows.into_iter().filter_map(|(id, x)| Some((id, x?))).collect());
    }
    let now = crate::hasher::types::now_millis() as u64;
    if now.saturating_sub(SECTOR_WALK_MS.swap(now, Ordering::Relaxed)) < SECTOR_WALK_EVERY_MS {
        return Ok(HashMap::new());
    }
    let (rows, ..) = walk_store(client, "/structs/planet", "Planet", None, None, None).await?;
    Ok(rows.iter().filter_map(|p| Some((p.get("id")?.as_str()?.to_string(), of(p)))).collect())
}

fn fill_sectors(client: &CosmosClient) {
    let missing = with_snapshot(without_sector).unwrap_or_default();
    if missing.is_empty() || SECTORS_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let client = client.clone();
    tokio::spawn(async move {
        let asked = missing.len();
        match read_sectors(&client, missing).await {
            Ok(found) => {
                let n = CURRENT.write().ok().and_then(|mut g| g.as_mut().map(|s| put_sectors(s, &found))).unwrap_or(0);
                if asked > SECTOR_SINGLES && n > 0 {
                    crate::mcp::telemetry::tlog(
                        "perception",
                        crate::mcp::telemetry::Sev::Info,
                        format!("sectors read for {n} of {asked} planets"),
                    );
                    with_snapshot(persist_snapshot);
                }
            }
            Err(e) => crate::mcp::telemetry::tlog("perception", crate::mcp::telemetry::Sev::Warn, format!("sectors not read: {e}")),
        }
        SECTORS_RUNNING.store(false, Ordering::SeqCst);
    });
}

/// A full walk that begins before the feed's first message is behind a break
/// the moment it lands, and is walked again at once. At launch the feed is a
/// second or two away: wait for it.
async fn wait_for_feed() {
    if crate::mcp::grass_native::source() != crate::mcp::grass_native::GrassSource::Native {
        return;
    }
    for _ in 0..60 {
        if crate::mcp::grass_native::authoritative() {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    }
}

// ── Hot refresh: the ore and build clocks, from the work view ────────────────
//
// `blockStartOreMine/Refine` did not stream until autumn 2026 (zero frames
// in 111k at the time), and a proof solved against a moved clock is a proof
// the chain rejects. They stream now; this sweep is the backstop for when
// the native stream is down (see `maybe_hot_refresh`). The
// planet-attribute BY-TYPE route cannot serve them either: the indexer has
// written every ore-clock row since 2026-08-24 with a NULL `attribute_type`
// (its index→name table stops at 10), so `type/blockStartOreMine` answers
// `[]` while the table holds thousands of rows. The guild WORK view is the
// right source anyway — one row per rig with the clock it hashes against
// (verified: every MINE row's block_start equals its planet's clock), and
// our whole guild fits in one 10,000-row page. Every HOT_REFRESH_EVERY_MS
// those rows are folded into the snapshot: planet ore clocks, struct build
// clocks, and a clear (0) for any planet of ours with no outstanding work.

pub const HOT_REFRESH_EVERY_MS: f64 = 2.0 * 60_000.0;
static HOT_REFRESHING: AtomicBool = AtomicBool::new(false);
static LAST_HOT_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Age of the last clock hot refresh, or `None` if none has run.
pub fn hot_age_ms() -> Option<f64> {
    let t = LAST_HOT_MS.load(Ordering::Relaxed);
    (t > 0).then(|| crate::hasher::types::now_millis() - t as f64)
}


pub async fn hot_refresh_ore_clocks(client: &CosmosClient) -> Result<usize, String> {
    if HOT_REFRESHING.swap(true, Ordering::SeqCst) {
        return Err("hot refresh already in flight".into());
    }
    // The chain's planet_attribute store, forward-only — only the mine/refine
    // clock range (see `lcd_planet_clock_sweep`). This used to walk
    // the guild's `view.work` — a server-side join over exactly the stores
    // the snapshot holds (planet clocks 12/13, struct build clocks, status)
    // that paged at 100 rows and 500'd on deep pages. Nothing here needs it.
    let result = lcd_planet_clock_sweep(client).await;
    if result.is_ok() {
        LAST_HOT_MS.store(crate::hasher::types::now_millis() as u64, Ordering::Relaxed);
    }
    HOT_REFRESHING.store(false, Ordering::SeqCst);
    result
}

/// Sweep the mine/refine clocks from the chain's own planet_attribute
/// store. Clocks only move forward, so a value below the one held is the
/// store lagging our stream and is refused, exactly as for the work view.
///
/// The store is keyed by `attributeId` (`<attr>-<planet>`), lexicographic,
/// so attributes 12 and 13 are one contiguous range: `12-…` up to `14-`.
/// Measured 2026-11-01: 401k+ rows in the whole store (400+ pages at the
/// v0.22 1000-row cap, every two minutes) against ~91k clock rows.
async fn lcd_planet_clock_sweep(client: &CosmosClient) -> Result<usize, String> {
    let (rows, _, _, _) =
        walk_store(client, "/structs/planet_attribute", "planetAttributeRecords", Some("12-"), Some("14-"), None).await?;
    if rows.is_empty() {
        return Err("planet_attribute store returned no rows".into());
    }
    let mut g = CURRENT.write().map_err(|_| "snapshot lock poisoned".to_string())?;
    let s = g.as_mut().ok_or("no snapshot to patch")?;
    Ok(apply_clock_rows(s, &rows))
}

/// Fold `{attributeId, value}` rows (LCD shape) for attributes 12/13 into
/// the snapshot, forward-only. Returns how many clocks changed.
pub(crate) fn apply_clock_rows(snap: &mut Snapshot, rows: &[Value]) -> usize {
    let mut changed = 0;
    for r in rows {
        let Some(id) = r.get("attributeId").and_then(|x| x.as_str()) else { continue };
        let Some((attr, planet)) = parse_attribute_id(id) else { continue };
        if attr != P_MINE && attr != P_REFINE {
            continue;
        }
        if !snap.planets.contains_key(&planet) {
            continue;
        }
        let block = to_u64(r.get("value"));
        let held = snap.planet_attrs.get(&planet).map(|a| a[attr]).unwrap_or(0);
        if block != 0 && block < held {
            continue;
        }
        if Snapshot::set(&mut snap.planet_attrs, &planet, attr, block) == Applied::Changed {
            changed += 1;
        }
    }
    changed
}

/// The work one of OUR players has open on chain, from the snapshot:
/// `{object_id, player_id, target_id, category, block_start, location_type,
/// location_id, planet_id}` for every BUILD in progress and every rig switched
/// on (chain v0.24: a rig is on only while its step of the day is open, and
/// finishing the step switches it off). None when there is no snapshot or it
/// does not know the player.
pub fn work_for_player(pid: &str) -> Option<Vec<Value>> {
    let types: std::collections::HashMap<String, (bool, bool)> = crate::game_state::GAME_STATE
        .read()
        .ok()?
        .struct_types
        .values()
        .map(|t| (t.id.to_string(), (t.ore_mining_difficulty > 0, t.ore_refining_difficulty > 0)))
        .collect();
    with_snapshot(|s| {
        s.player_row(pid)?;
        let mut rows = Vec::new();
        for row in s.structs.values().filter(|r| r.owner == pid) {
            let st = s.struct_status(&row.id);
            if st & status::DESTROYED != 0 {
                continue;
            }
            let on_planet = row.location_type == "planet";
            let mut push = |category: &str, block_start: Option<u64>| {
                rows.push(json!({
                    "object_id": row.id,
                    "player_id": pid,
                    "target_id": row.id,
                    "category": category,
                    "block_start": block_start,
                    "location_type": row.location_type,
                    "location_id": row.location_id,
                    "planet_id": on_planet.then_some(&row.location_id),
                }));
            };
            if st & status::BUILT == 0 {
                push("BUILD", Some(s.sattr(&row.id, S_BUILD)));
            } else if on_planet && st & status::ONLINE != 0 {
                let (mines, refines) = types.get(&row.type_id).copied().unwrap_or_default();
                if mines {
                    push("MINE", None);
                }
                if refines {
                    push("REFINE", None);
                }
            }
        }
        rows.sort_by(|a, b| a["object_id"].as_str().cmp(&b["object_id"].as_str()));
        Some(rows)
    })
    .flatten()
}

/// Ore held by a player or lying on a planet, from the snapshot.
///
/// `None` means we hold no row for that object at all — unknown, which is
/// not zero. A proof for an extractor on a drained planet is refused by the
/// chain every time and the anchor never moves, so a caller that cannot tell
/// "drained" from "unread" grinds it forever.
pub fn ore_of(oid: &str) -> Option<u64> {
    with_snapshot(|s| s.grid_attr(oid, "ore")).flatten()
}

/// [`Snapshot::defender_counts`] of the current snapshot; `None` before one
/// is installed.
pub fn defender_counts() -> Option<HashMap<u64, usize>> {
    with_snapshot(|s| s.defender_counts())
}

/// [`Snapshot::defenders_of`] a struct id; `None` before a snapshot.
pub fn defenders_of(struct_id: &str) -> Option<Vec<String>> {
    let index = struct_id.rsplit_once('-')?.1.parse().ok()?;
    with_snapshot(|s| s.defenders_of(index))
}

/// A daily step of ours landed: the chain switched that rig off and cleared the
/// planet's clock. Record it NOW rather than waiting for the frame or the next
/// sweep, or the loops see a step still open.
pub fn note_step_landed(planet: &crate::mcp::types::PlanetId, kind: crate::mcp::types::TaskType) -> bool {
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            return s.clear_clock(planet, kind);
        }
    }
    false
}

/// The chain told us (through a live pre-sign read) that a struct is built;
/// the frame that should have said so never arrived. Mirror what
/// `apply("struct_status")` would have done.
pub fn note_struct_built(sid: &str) -> bool {
    if let Ok(mut g) = CURRENT.write() {
        if let Some(s) = g.as_mut() {
            return s.mark_built(sid);
        }
    }
    false
}

/// Force a clock sweep now (a "work failure" means the snapshot's clock was
/// wrong; do not wait out the interval to find out how).
pub fn request_hot_refresh(client: &CosmosClient) {
    if snapshot_source() != SnapshotSource::Guild || !is_ready() || HOT_REFRESHING.load(Ordering::Relaxed) {
        return;
    }
    let client = client.clone();
    tokio::spawn(async move {
        if let Err(e) = hot_refresh_ore_clocks(&client).await {
            crate::mcp::telemetry::tlog(
                "perception",
                crate::mcp::telemetry::Sev::Warn,
                format!("forced clock refresh failed: {e}"),
            );
        }
    });
}

fn maybe_hot_refresh(client: &CosmosClient) {
    if snapshot_source() != SnapshotSource::Guild || !is_ready() || HOT_REFRESHING.load(Ordering::Relaxed) {
        return;
    }
    // With the native GRASS stream live, every clock restart is a frame
    // applied within a second; a periodic sweep adds nothing. The sweep is
    // the backstop for the stream being down.
    if crate::mcp::grass_native::authoritative() {
        return;
    }
    if hot_age_ms().is_some_and(|a| a < HOT_REFRESH_EVERY_MS) {
        return;
    }
    let client = client.clone();
    tokio::spawn(async move {
        if let Err(e) = hot_refresh_ore_clocks(&client).await {
            crate::mcp::telemetry::tlog(
                "perception",
                crate::mcp::telemetry::Sev::Warn,
                format!("ore-clock hot refresh failed: {e}"),
            );
        }
    });
}

// ── Snapshot-first entity reads ─────────────────────────────────────────────
//
// THE way to read a struct / planet / player / fleet: the snapshot answers
// from memory in the LCD's own entity shape; a miss costs one read (the
// guild's per-entity endpoints when the snapshot is guild-fed, else the
// chain) and the result is folded in so the next caller hits. Every other
// entity kind goes straight to the chain as before.

/// [`Snapshot::fleets_at`] against the current snapshot; empty when there
/// is no snapshot yet (the caller then has only the chain's own walk).
pub fn fleets_at(planet_id: &str) -> Vec<String> {
    with_snapshot(|s| s.fleets_at(planet_id)).unwrap_or_default()
}

/// The snapshot's entity view WHATEVER its age. Readers that answer for the
/// chain use [`trusted_entity`] (or [`entity`]); this is for callers that
/// only want a last-known value to draw while a live read is in flight.
pub fn snapshot_entity(kind: &str, id: &str) -> Option<Value> {
    with_snapshot(|s| s.entity_of(kind, id)).flatten().map(|v| completed(kind, v))
}

impl Snapshot {
    /// `struct` / `planet` / `player` / `fleet` in the LCD entity shape.
    pub fn entity_of(&self, kind: &str, id: &str) -> Option<Value> {
        match kind {
            "struct" => self.struct_entity(id),
            "planet" => self.planet_entity(id),
            "player" => self.player_entity(id),
            "fleet" => self.fleet_entity(id),
            _ => None,
        }
    }
}

pub(crate) fn absorb_entity(kind: &str, v: &Value) {
    match kind {
        "struct" => absorb_struct_entity(v),
        "planet" => absorb_planet_entity(v),
        "player" | "fleet" => {
            let (wrapper, store_is_player) = if kind == "player" { ("Player", true) } else { ("Fleet", false) };
            let Some(row) = v.get(wrapper) else { return };
            let id = str_of(row, "id");
            if id.is_empty() {
                return;
            }
            if let Ok(mut g) = CURRENT.write() {
                if let Some(s) = g.as_mut() {
                    if store_is_player {
                        s.players.insert(id, row.clone());
                    } else {
                        s.fleets.insert(id, row.clone());
                    }
                }
            }
        }
        _ => {}
    }
}

/// A guild `struct` row (by-id or list) in the LCD entity shape. Only what
/// the row CARRIES is set: status, health and the derived booleans. The
/// clocks and the defence link are not in the row, so they are left out —
/// never written as "0": folded into the snapshot, a placeholder zero erased
/// the build clock a `struct_block_build_start` frame had just set on a new
/// struct, and with it the anchor its build completion is proved against.
pub(crate) fn struct_entity_from_guild_row(id: &str, row: &Value) -> Result<Value, String> {
    if crate::mcp::loop_util::parse_bool(row.get("is_destroyed")) {
        return Err(format!("struct {id} not found (destroyed)"));
    }
    let st = to_u64(row.get("status"));
    let mut base = match adapt_row(row) {
        Value::Object(m) => m,
        _ => Map::new(),
    };
    base.remove("status");
    base.remove("health");
    base.remove("isDestroyed");
    base.remove("defendingStructIds");
    let sa = json!({
        "health": to_u64(row.get("health")).to_string(),
        "status": st.to_string(),
        "isMaterialized": st & status::MATERIALIZED != 0,
        "isBuilt": st & status::BUILT != 0,
        "isOnline": st & status::ONLINE != 0,
        "isHidden": st & status::HIDDEN != 0,
        "isDestroyed": st & status::DESTROYED != 0,
        "isLocked": st & status::LOCKED != 0,
    });
    Ok(json!({ "Struct": Value::Object(base), "structAttributes": sa, "gridAttributes": {} }))
}

/// One entity from the guild's own endpoints, in LCD shape. Structs use the
/// bespoke route (it carries status/health); players and fleets the batch
/// row. Planets are NOT served here: the row has no shield or ore, and a
/// caller that missed the snapshot is exactly the caller who needs them.
async fn guild_entity(client: &CosmosClient, kind: &str, id: &str) -> Result<Value, String> {
    match kind {
        "struct" => {
            let row = client.guild.struct_by_id(id).await?;
            struct_entity_from_guild_row(id, &row)
        }
        "player" | "fleet" => {
            let (rows, _) = client.guild.objects_by_ids(&[id]).await?;
            let row = rows
                .iter()
                .find(|r| r.get("id").and_then(|x| x.as_str()) == Some(id))
                .and_then(|r| r.get("object"))
                .filter(|o| o.is_object())
                .ok_or_else(|| format!("Guild API objects has no {kind} {id}"))?;
            let wrapper = if kind == "player" { "Player" } else { "Fleet" };
            let mut v = json!({ wrapper: adapt_row(row) });
            if kind == "player" {
                v["gridAttributes"] = with_snapshot(|s| attrs_json(&GRID_ATTRS, s.grid.get(id))).unwrap_or_else(|| json!({}));
            }
            Ok(v)
        }
        _ => Err(format!("no guild entity route for {kind}")),
    }
}

pub async fn entity(client: &CosmosClient, kind: &str, id: &str) -> Result<Value, String> {
    // Kinds the snapshot does not hold have one home too: the infra cache.
    if crate::mcp::infra::serves(kind) {
        return crate::mcp::infra::entity(client, kind, id).await;
    }
    // Only a TRUSTED snapshot answers: an overdue one (a disk copy restored at
    // launch, a refresh that keeps failing, a silent feed) sends the read to
    // the network, where the answer is folded back in.
    if let Some(v) = trusted_entity(kind, id) {
        SNAPSHOT_HITS.fetch_add(1, Ordering::Relaxed);
        return Ok(v);
    }
    if known_miss(kind, id) {
        ENTITY_KNOWN_MISSES.fetch_add(1, Ordering::Relaxed);
        return Err(format!("{kind} {id} not found (asked {}s ago or less)", MISS_TTL_MS / 1000));
    }
    if matches!(kind, "struct" | "player" | "fleet") && snapshot_source() == SnapshotSource::Guild {
        if let Ok(v) = guild_entity(client, kind, id).await {
            ENTITY_GUILD_READS.fetch_add(1, Ordering::Relaxed);
            absorb_entity(kind, &v);
            return Ok(completed(kind, v));
        }
    }
    let v = match client.query_entity(kind, id).await {
        Ok(v) => v,
        Err(e) => {
            if is_not_found(&e) {
                note_miss(kind, id);
            }
            return Err(e);
        }
    };
    ENTITY_LCD_READS.fetch_add(1, Ordering::Relaxed);
    absorb_entity(kind, &v);
    Ok(v)
}

/* ── Last known, for windows ─────────────────────────────────────────────
 *
 * [`entity`] answers from memory only while the snapshot is trusted, because
 * loops and pre-sign checks act on what it says. A window only SHOWS it. In
 * the minutes after a launch — the snapshot restored from disk, hours old,
 * until the first full walk lands — every dossier read went to the network
 * while the last-known row sat in memory. `entity_or_last` answers with that
 * row instead, says so (`true`), and refreshes the row in the background
 * (once a minute per object at most), so the next look is current.
 * Never for a decision: those keep calling [`entity`]. */
const REVALIDATE_EVERY_MS: f64 = 60_000.0;
static REVALIDATED: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Pure: should a last-known answer for `key` refresh it now?
pub(crate) fn due_for_revalidate(seen: &mut HashMap<String, f64>, key: &str, now_ms: f64) -> bool {
    if seen.get(key).is_some_and(|at| now_ms - *at < REVALIDATE_EVERY_MS) {
        return false;
    }
    if seen.len() > 4096 {
        seen.retain(|_, at| now_ms - *at < REVALIDATE_EVERY_MS);
    }
    seen.insert(key.to_string(), now_ms);
    true
}

/// An object for a window: the trusted snapshot, else the last-known row
/// (`true`: it may be behind; a background read brings it up to date), else
/// the network.
pub async fn entity_or_last(client: &CosmosClient, kind: &str, id: &str) -> Result<(Value, bool), String> {
    if crate::mcp::infra::serves(kind) || trusted() {
        return entity(client, kind, id).await.map(|v| (v, false));
    }
    let Some(last) = snapshot_entity(kind, id) else {
        return entity(client, kind, id).await.map(|v| (v, false));
    };
    let key = format!("{kind}|{id}");
    let due = REVALIDATED
        .lock()
        .map(|mut m| due_for_revalidate(&mut m, &key, crate::hasher::types::now_millis()))
        .unwrap_or(false);
    if due {
        let (kind, id) = (kind.to_string(), id.to_string());
        tauri::async_runtime::spawn(async move {
            let _ = entity(&CosmosClient::new(), &kind, &id).await;
        });
    }
    Ok((last, true))
}

/* ── Misses the chain has already answered ───────────────────────────────
 *
 * A destroyed struct is pruned from the snapshot, so every read of one fell
 * through to the guild and then the chain — which answers 500 "object not
 * found", is retried as a server error, and is reported as endpoint pressure.
 * A chat room naming eight dead structs held a lookup for nine seconds and
 * told every loop the chain was struggling.
 *
 * Only a DEFINITE "not found" is remembered, never a timeout or a refusal:
 * an endpoint that could not answer has not said the object is absent. Only
 * the kinds the snapshot holds are remembered, because for those the snapshot
 * is asked first — an object that comes to exist arrives there by GRASS or
 * the next refresh and is found before this is ever consulted. */
const MISS_TTL_MS: u64 = 60_000;
const MISS_MAX: usize = 4_096;
static MISSES: std::sync::LazyLock<std::sync::Mutex<HashMap<String, u64>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(HashMap::new()));
static ENTITY_KNOWN_MISSES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn miss_clock_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn remembers_misses(kind: &str) -> bool {
    matches!(kind, "struct" | "planet" | "player" | "fleet")
}

pub(crate) fn is_not_found(err: &str) -> bool {
    // The chain's own answer, or this cache repeating it. Anything else that
    // says "not found" is a gateway failing to answer.
    crate::mcp::cosmos_client::is_absent_object(err) || err.contains("not found (asked ")
}

fn miss_key(kind: &str, id: &str) -> String {
    format!("{kind}:{id}")
}

fn known_miss_at(kind: &str, id: &str, now: u64) -> bool {
    if !remembers_misses(kind) {
        return false;
    }
    MISSES
        .lock()
        .map(|m| m.get(&miss_key(kind, id)).is_some_and(|at| now.saturating_sub(*at) < MISS_TTL_MS))
        .unwrap_or(false)
}

fn known_miss(kind: &str, id: &str) -> bool {
    known_miss_at(kind, id, miss_clock_ms())
}

fn note_miss_at(kind: &str, id: &str, now: u64) {
    if !remembers_misses(kind) {
        return;
    }
    if let Ok(mut m) = MISSES.lock() {
        if m.len() >= MISS_MAX {
            m.retain(|_, at| now.saturating_sub(*at) < MISS_TTL_MS);
        }
        if m.len() < MISS_MAX {
            m.insert(miss_key(kind, id), now);
        }
    }
}

fn note_miss(kind: &str, id: &str) {
    note_miss_at(kind, id, miss_clock_ms());
}

#[cfg(test)]
mod miss_tests {
    use super::*;

    #[test]
    fn only_a_definite_not_found_is_a_miss() {
        assert!(is_not_found("API returned 500 Internal Server Error: {\"message\":\"object not found\"}"));
        assert!(is_not_found("struct 5-9 not found (asked 60s ago or less)"));
        assert!(!is_not_found("API returned 404 Not Found: 404 page not found"), "a gateway, not the chain");
        assert!(!is_not_found("HTTP error: operation timed out"));
        assert!(!is_not_found("API returned 429 Too Many Requests: slow down"));
    }

    #[test]
    fn a_miss_is_remembered_briefly_and_only_for_snapshot_kinds() {
        // Ids no other test uses: the map is process-wide.
        note_miss_at("struct", "5-990000001", 1_000);
        assert!(known_miss_at("struct", "5-990000001", 1_000 + MISS_TTL_MS - 1));
        assert!(!known_miss_at("struct", "5-990000001", 1_000 + MISS_TTL_MS), "and then asked again");
        assert!(!known_miss_at("struct", "5-99000000", 1_000), "never by prefix");
        assert!(!known_miss_at("fleet", "5-990000001", 1_000), "nor across kinds");
        note_miss_at("provider", "10-990000001", 1_000);
        assert!(!known_miss_at("provider", "10-990000001", 1_000), "a kind the snapshot does not hold is always asked");
    }
}

static SNAPSHOT_HITS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static ENTITY_GUILD_READS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static ENTITY_LCD_READS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn entity_stats() -> Value {
    json!({
        "snapshot_hits": SNAPSHOT_HITS.load(Ordering::Relaxed),
        "guild_reads": ENTITY_GUILD_READS.load(Ordering::Relaxed),
        "lcd_reads": ENTITY_LCD_READS.load(Ordering::Relaxed),
        "known_misses": ENTITY_KNOWN_MISSES.load(Ordering::Relaxed),
        "source": snapshot_source().name(),
        "fed_by": fed_by(),
        "hot_age_s": hot_age_ms().map(|a| (a / 1000.0) as u64),
        // The one trust rule's answer right now, and struct rows folded by
        // incremental reads instead of one entity read per new struct.
        "trusted": trusted(),
        "row_delta_rows": ROW_DELTA_ROWS.load(Ordering::Relaxed),
        // Incremental refreshes: how many landed, fell back to a full walk,
        // rows folded, and whether a route turned out to ignore the filter.
        "deltas_ok": DELTAS_OK.load(Ordering::Relaxed),
        "delta_fallbacks": DELTA_FALLBACKS.load(Ordering::Relaxed),
        "delta_rows": DELTA_ROWS.load(Ordering::Relaxed),
        "deltas_unsupported": DELTA_UNSUPPORTED.load(Ordering::Relaxed),
    })
}

/// Install a snapshot as the current one (refresh, restore, tests).
pub fn install_snapshot(snap: Snapshot, source: &'static str) {
    if let Ok(mut g) = CURRENT.write() {
        *g = Some(snap);
    }
    // A fresh world: what the need-gated loops last forecast may be stale.
    crate::mcp::schedule::mark_dirty();
    *FED_BY.lock().unwrap_or_else(|e| e.into_inner()) = source;
}

/// The node's latest committed height, from `/cosmos/base/tendermint/v1beta1/blocks/latest`.
pub fn latest_block_height(v: &Value) -> Option<u64> {
    crate::mcp::types::numeric_u64(v.get("block")?.get("header")?.get("height"))
}

/// The original source: the chain's own stores, every page pinned to ONE
/// height so the snapshot is a single chain state. If the node will not serve
/// the pin (pruned mid-walk, a proxy dropping the header), the walk is redone
/// unpinned and the snapshot says so.
async fn lcd_pages(client: &CosmosClient, t0: f64) -> Result<Snapshot, String> {
    let pin = match client.lcd_get("/cosmos/base/tendermint/v1beta1/blocks/latest").await {
        Ok(v) => latest_block_height(&v),
        Err(_) => None,
    };
    if let Some(h) = pin {
        match lcd_pages_at(client, t0, Some(h)).await {
            Ok(snap) => return Ok(snap),
            Err(e) => crate::mcp::telemetry::tlog(
                "perception",
                crate::mcp::telemetry::Sev::Warn,
                format!("pinned LCD walk at {h} failed, walking unpinned: {e}"),
            ),
        }
    }
    lcd_pages_at(client, t0, None).await
}

async fn lcd_pages_at(client: &CosmosClient, t0: f64, at: Option<u64>) -> Result<Snapshot, String> {
    let result = tokio::join!(
        walk_store(client, "/structs/struct", "Struct", None, None, at),
        // The struct_attribute store rejects an un-keyed walk (query gas), but
        // walks fine from its first key.
        walk_store(client, "/structs/struct_attribute", "structAttributeRecords", Some("0-"), None, at),
        walk_store(client, "/structs/planet_attribute", "planetAttributeRecords", None, None, at),
        walk_store(client, "/structs/grid", "gridRecords", None, None, at),
        walk_store(client, "/structs/player", "Player", None, None, at),
        walk_store(client, "/structs/planet", "Planet", None, None, at),
        walk_store(client, "/structs/fleet", "Fleet", None, None, at),
    );
    let (st, sa, pa, gr, pl, pn, fl) = (result.0?, result.1?, result.2?, result.3?, result.4?, result.5?, result.6?);
    let heights = [st.1, sa.1, pa.1, gr.1, pl.1, pn.1, fl.1];
    let mut snap = Snapshot::from_pages(&st.0, &sa.0, &pa.0, &gr.0, &pl.0, &pn.0, &fl.0);
    if snap.rejection_rate_too_high() {
        return Err(format!("LCD stores: {} rows refused at the ingest edge — not trusting this snapshot", snap.rejected_rows));
    }
    let lows = [st.3, sa.3, pa.3, gr.3, pl.3, pn.3, fl.3];
    snap.height = heights.iter().copied().max().unwrap_or(0);
    snap.min_height = lows.iter().copied().filter(|h| *h > 0).min().unwrap_or(0);
    // Every page was refused unless served at the pin, so a pinned walk that
    // completes IS one height.
    snap.pinned = at.is_some_and(|h| snap.height == h && snap.min_height == h);
    snap.page_heights = true;
    snap.taken_ms = t0;
    snap.based_ms = t0;
    snap.planet_attrs_based_ms = t0;
    snap.taken_unix_s = [st.2, sa.2, pa.2, gr.2, pl.2, pn.2, fl.2].into_iter().fold(0.0, f64::max);
    Ok(snap)
}

/// Walk an LCD store from `start_key` (raw, unencoded) to the end, or until
/// the next key reaches `end_before`.
async fn walk_store(
    client: &CosmosClient,
    path: &str,
    list_key: &str,
    start_key: Option<&str>,
    end_before: Option<&str>,
    at: Option<u64>,
) -> Result<(Vec<Value>, u64, f64, u64), String> {
    use base64::Engine as _;
    let b64 = &base64::engine::general_purpose::STANDARD;
    let mut rows = Vec::new();
    let mut key: Option<String> = start_key.map(|k| b64.encode(k));
    // Lowest and highest height ANY page was served at. The highest alone
    // cannot show coherence: seven stores that each straddled blocks can
    // still all finish on the same one.
    let mut height = 0;
    let mut low = 0;
    let mut server_time = 0.0;
    loop {
        let q = match &key {
            Some(k) => format!("{path}?pagination.limit={PAGE_LIMIT}&pagination.key={}", super::cosmos_client::encode_pagination_key(k)),
            None => format!("{path}?pagination.limit={PAGE_LIMIT}"),
        };
        let (body, h, st) = client.lcd_get_bulk_at(&q, at).await?;
        height = height.max(h);
        if h > 0 {
            low = if low == 0 { h } else { low.min(h) };
        }
        server_time = f64::max(server_time, st);
        if let Some(arr) = body.get(list_key).and_then(|v| v.as_array()) {
            rows.extend(arr.iter().cloned());
        }
        key = body
            .get("pagination")
            .and_then(|p| p.get("next_key"))
            .and_then(|k| k.as_str())
            .filter(|k| !k.is_empty())
            .map(String::from);
        let Some(next) = &key else { break };
        if let Some(end) = end_before {
            if b64.decode(next).is_ok_and(|raw| raw.as_slice() >= end.as_bytes()) {
                break;
            }
        }
    }
    Ok((rows, height, server_time, low))
}

/// Pull a whole-galaxy snapshot and install it. ~11 requests; the pages run
/// concurrently. Returns the new snapshot's summary.
pub async fn refresh(client: &CosmosClient) -> Result<Value, String> {
    if REFRESHING.swap(true, Ordering::SeqCst) {
        return join_running_refresh().await;
    }
    REFRESH_BEGAN_MS.store(crate::hasher::types::now_millis() as u64, Ordering::Relaxed);
    let incremental = with_snapshot(|s| delta_eligible(s, crate::hasher::types::now_millis())).unwrap_or(false);
    if !incremental {
        wait_for_feed().await;
        catch_up(client).await;
    }
    let t0 = crate::hasher::types::now_millis();
    let start_seq = FRAME_SEQ.load(Ordering::Relaxed);
    PENDING_DROPPED.store(0, Ordering::Relaxed);
    let mut fed = "lcd";
    let delta = if incremental {
        match delta_refresh(client, t0).await {
            Ok(s) => {
                DELTA_FAILS_IN_A_ROW.store(0, Ordering::Relaxed);
                Some(s)
            }
            Err(e) => {
                DELTA_FALLBACKS.fetch_add(1, Ordering::Relaxed);
                if DELTA_FAILS_IN_A_ROW.fetch_add(1, Ordering::Relaxed) + 1 >= DELTA_GIVE_UP {
                    DELTA_UNSUPPORTED.store(true, Ordering::Relaxed);
                }
                crate::mcp::telemetry::tlog(
                    "perception",
                    crate::mcp::telemetry::Sev::Notice,
                    format!("incremental refresh failed, walking every store: {e}"),
                );
                None
            }
        }
    } else {
        None
    };
    let was_delta = delta.is_some();
    let outcome = match (delta, snapshot_source()) {
        (Some(s), _) => {
            fed = "guild";
            Ok(s)
        }
        (None, SnapshotSource::Guild) => match guild_pages(client, t0).await {
            Ok(snap) => {
                fed = "guild";
                Ok(snap)
            }
            Err(e) => {
                crate::mcp::telemetry::tlog(
                    "perception",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("guild snapshot failed, falling back to the LCD walk: {e}"),
                );
                lcd_pages(client, t0).await
            }
        },
        (None, SnapshotSource::Lcd) => lcd_pages(client, t0).await,
    };
    let summary = match outcome {
        Ok(mut snap) => {
            // Replay frames newer than every page that arrived just before
            // the fetch began, then what arrived mid-fetch, then swap in. An
            // incremental refresh started from a copy of the live snapshot,
            // which already holds everything before the fetch.
            let early = if was_delta { Vec::new() } else { recent_frames_after(start_seq, snap.height) };
            for (c, s, d) in &early {
                snap.apply(c, s, d);
            }
            let pending: Vec<_> = PENDING.lock().map(|mut q| std::mem::take(&mut *q)).unwrap_or_default();
            for (c, s, d) in &pending {
                snap.apply(c, s, d);
            }
            snap.replay_gap = PENDING_DROPPED.swap(0, Ordering::Relaxed);
            if snap.replay_gap > 0 {
                crate::mcp::telemetry::tlog(
                    "perception",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("snapshot refresh dropped {} live frames (replay queue full) — it may miss recent changes", snap.replay_gap),
                );
            }
            let s = snap.summary();
            // The next launch starts from what is saved here: every full walk,
            // and the live copy once an hour between them.
            if was_delta {
                DELTAS_OK.fetch_add(1, Ordering::Relaxed);
            }
            if !was_delta || t0 - LAST_PERSIST_MS.load(Ordering::Relaxed) as f64 >= PERSIST_EVERY_MS {
                persist_snapshot(&snap);
            }
            install_snapshot(snap, fed);
            fill_sectors(client);
            crate::mcp::telemetry::tlog_kv(
                "perception",
                crate::mcp::telemetry::Sev::Info,
                format!(
                    "snapshot refreshed{} @{}{} in {:.1}s ({} replayed, {} from before the fetch)",
                    if was_delta { " incrementally" } else { "" },
                    s.get("height").and_then(|h| h.as_u64()).unwrap_or(0),
                    if s.get("pinned").and_then(|p| p.as_bool()).unwrap_or(false) { " (pinned)" } else { "" },
                    (crate::hasher::types::now_millis() - t0) / 1000.0,
                    pending.len(),
                    early.len()
                ),
                s.clone(),
            );
            Ok(s)
        }
        Err(e) => {
            if let Ok(mut q) = PENDING.lock() {
                q.clear();
            }
            crate::mcp::telemetry::tlog("perception", crate::mcp::telemetry::Sev::Warn, format!("snapshot refresh failed: {e}"));
            Err(e)
        }
    };
    REFRESHING.store(false, Ordering::SeqCst);
    REFRESH_DONE.notify_waiters();
    summary
}

/// A refresh is already running: wait for it (bounded) and answer with the
/// snapshot it installed, marked `joined_running_refresh`, so a caller never
/// reads a stale snapshot as "refreshed". Past the bound, say the refresh is
/// still running and how old the current snapshot is.
async fn join_running_refresh() -> Result<Value, String> {
    const MAX_WAIT: std::time::Duration = std::time::Duration::from_secs(90);
    let deadline = tokio::time::Instant::now() + MAX_WAIT;
    while REFRESHING.load(Ordering::SeqCst) {
        let notified = REFRESH_DONE.notified();
        if !REFRESHING.load(Ordering::SeqCst) {
            break;
        }
        if tokio::time::timeout_at(deadline, notified).await.is_err() {
            let age = summary().get("age_s").cloned().unwrap_or(Value::Null);
            return Err(format!(
                "refresh still running after {}s; the current snapshot is {} s old — retry shortly",
                MAX_WAIT.as_secs(), age
            ));
        }
    }
    let mut s = summary();
    if let Some(obj) = s.as_object_mut() {
        obj.insert("joined_running_refresh".into(), Value::Bool(true));
    }
    Ok(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sector_is_read_once_and_carried_from_then_on() {
        let planet = |id: &str, sector: Option<&str>| {
            let mut p = json!({ "id": id, "owner": "1-5" });
            if let Some(x) = sector { p["sector"] = json!(x); }
            (id.to_string(), p)
        };
        let old = Snapshot { planets: [planet("2-1", Some("44")), planet("2-2", Some("0"))].into(), ..Default::default() };
        // The guild's own rows name no sector.
        let mut new = Snapshot { planets: [planet("2-1", None), planet("2-2", None), planet("2-3", None)].into(), ..Default::default() };
        carry_sectors(&mut new, &old);
        assert_eq!(new.planets["2-1"]["sector"], "44");
        assert_eq!(without_sector(&new), ["2-3"], "a sector read as none is still read");
        let found: HashMap<String, Value> = [("2-3".to_string(), json!("127")), ("2-1".into(), json!("999")), ("2-9".into(), json!("44"))].into();
        assert_eq!(put_sectors(&mut new, &found), 1, "never over one held, never a planet we do not hold");
        assert_eq!(new.planets["2-3"]["sector"], "127");
        // An incremental refresh merges rows that name none: the sector stays.
        merge_row(new.planets.get_mut("2-3").unwrap(), &json!({ "id": "2-3", "owner": "1-6" }));
        assert_eq!((new.planets["2-3"]["sector"].as_str(), new.planets["2-3"]["owner"].as_str()), (Some("127"), Some("1-6")));
    }

    #[test]
    fn a_snapshot_saved_before_v0_23_still_loads_its_grid() {
        // 15 values per object: what every cache written by a v0.22 build holds.
        let old = json!({ "height": 7, "grid": { "4-1": [0, 0, 41_614_900_000u64, 4_000, 0, 0, 7_400_000, 5078, 0, 0, 0, 0, 0, 0, 0] } });
        let s: Snapshot = serde_json::from_value(old).expect("an old cache must not be thrown away");
        let g = s.grid["4-1"];
        assert_eq!(g[GRID_ATTRS.iter().position(|n| *n == "connectionCount").unwrap()], 5078);
        assert_eq!(g[GRID_ATTRS.iter().position(|n| *n == "connectionCapacityMaximum").unwrap()], 0, "no row = unlimited");
        // And a new one round-trips all 16.
        let back: Snapshot = serde_json::from_value(serde_json::to_value(&s).unwrap()).unwrap();
        assert_eq!(back.grid["4-1"], g);
    }

    #[test]
    fn a_fresh_slot_map_fills_empty_slots_and_never_clears_one() {
        let mut row = json!({"land": ["5-1", "", ""], "space": ["", "5-9"]});
        let fresh = json!({"land": ["5-1", "5-2", ""], "space": ["5-7", ""], "air": ["", "5-4"]});
        fill_slots_in_row(&mut row, &fresh);
        assert_eq!(row["land"], json!(["5-1", "5-2", ""]));
        assert_eq!(row["space"], json!(["5-7", "5-9"]), "5-9 is newer here than in the indexer: kept");
        assert_eq!(row["air"], json!(["", "5-4"]));
    }

    #[test]
    fn early_frames_are_replayed_only_if_newer_than_every_page() {
        let f = |seq, bh| (seq, bh, "c".to_string(), "s".to_string(), json!({"block_height": bh}));
        let frames = vec![f(1, 99), f(2, 100), f(3, 101), f(9, 105)];
        // Refresh began at seq 5 and is pinned at 100: only the frame for block
        // 101 that arrived before the start is new to the pages. Seq 9 arrived
        // mid-fetch and is PENDING's to replay.
        let got = select_frames_after(frames.iter(), 5, 100);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].2["block_height"], 101);
    }

    #[test]
    fn frame_heights_are_read_flat_or_nested() {
        assert_eq!(frame_block_height(&json!({"block_height": "42"})), 42);
        assert_eq!(frame_block_height(&json!({"detail": {"block_height": 7}})), 7);
        assert_eq!(frame_block_height(&json!({"category": "x"})), 0);
    }

    #[test]
    fn latest_block_height_parses_the_tendermint_shape() {
        assert_eq!(latest_block_height(&json!({"block": {"header": {"height": "3485089"}}})), Some(3_485_089));
        assert_eq!(latest_block_height(&json!({"block": {}})), None);
    }

    /// Walk one real store pinned to the node's tip and check every page was
    /// served there. Read-only, ~15 requests:
    /// `cargo test perception::tests::live_pinned_walk -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_pinned_walk() {
        let client = CosmosClient::new();
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let tip = latest_block_height(&client.lcd_get("/cosmos/base/tendermint/v1beta1/blocks/latest").await.unwrap()).unwrap();
            let pin = tip - 3;
            let (rows, h, _, low) = walk_store(&client, "/structs/fleet", "Fleet", None, None, Some(pin)).await.unwrap();
            println!("tip {tip}, pinned {pin}: {} fleet rows, pages served at {low}..={h}", rows.len());
            assert_eq!((low, h), (pin, pin));
            assert!(rows.len() > 1000);
        });
    }

    #[test]
    fn guild_walk_cap_clears_the_october_2026_store_size() {
        // 600,000 struct-attribute rows is where the old cap of 60 refused every
        // refresh; the bound must sit well above the galaxy, not at it.
        assert!(GUILD_MAX_PAGES as usize * GUILD_PAGE_LIMIT >= 5 * 600_000);
    }

    // Live LCD shapes, captured 2026-09-02 (struct 5-1, player 1-194, planet 2-223).
    fn struct_row_5_1() -> Value {
        json!({"id":"5-1","index":"1","type":"1","creator":"structs1enc","owner":"1-2","locationType":"fleet","locationId":"9-2","operatingAmbit":"space","slot":"0"})
    }
    fn attr_rows_5_1() -> Vec<Value> {
        // health 6, status 7, everything else 0 (absent rows = zero)
        vec![json!({"attributeId":"0-5-1","value":"6"}), json!({"attributeId":"1-5-1","value":"7"})]
    }
    fn live_entity_5_1() -> Value {
        json!({"Struct":{"id":"5-1","index":"1","type":"1","creator":"structs1enc","owner":"1-2","locationType":"fleet","locationId":"9-2","operatingAmbit":"space","slot":"0"},
          "structAttributes":{"health":"6","status":"7","blockStartBuild":"0","blockStartOreMine":"0","blockStartOreRefine":"0","protectedStructIndex":"0","typeCount":"0","isMaterialized":true,"isBuilt":true,"isOnline":true,"isHidden":false,"isDestroyed":false,"isLocked":false},
          "gridAttributes":{"ore":"0","fuel":"0","capacity":"0","load":"0","structsLoad":"0","power":"0","connectionCapacity":"0","connectionCount":"0","allocationPointerStart":"0","allocationPointerEnd":"0","proxyNonce":"0","lastAction":"0","nonce":"0","ready":"0","checkpointBlock":"0","connectionCapacityMaximum":"0"},
          "structDefenders":[]})
    }
    fn galaxy() -> Snapshot {
        let structs = vec![
            struct_row_5_1(),
            json!({"id":"5-2184","type":"14","owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"space","slot":"0"}),
            json!({"id":"5-2297","type":"7","owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"land","slot":"0"}),
            json!({"id":"5-9000","type":"1","owner":"1-194","locationType":"fleet","locationId":"9-194","operatingAmbit":"space","slot":"0"}),
        ];
        let mut sattr = attr_rows_5_1();
        sattr.extend([
            json!({"attributeId":"1-5-2184","value":"7"}),
            json!({"attributeId":"1-5-2297","value":"1"}), // materialized, not built
            json!({"attributeId":"2-5-2297","value":"2435000"}),
            json!({"attributeId":"1-5-9000","value":"7"}),
            json!({"attributeId":"5-5-9000","value":"2184"}),
            json!({"attributeId":"1-5-205054","value":"35"}), // orphan: no struct row
            json!({"attributeId":"6-1-194","value":"3"}),     // typeCount on a PLAYER id
        ]);
        let pattr = vec![
            json!({"attributeId":"0-2-223","value":"225"}),
            json!({"attributeId":"12-2-223","value":"1358696"}),
            json!({"attributeId":"13-2-223","value":"1616486"}),
        ];
        let grid = vec![
            json!({"attributeId":"2-1-194","value":"133641281295"}),
            json!({"attributeId":"3-1-194","value":"128000000000"}),
            json!({"attributeId":"4-1-194","value":"6530000"}),
            json!({"attributeId":"11-1-194","value":"2338643"}),
            json!({"attributeId":"0-2-223","value":"4"}),
        ];
        let players = vec![json!({"id":"1-194","guildId":"0-1","planetId":"2-223","fleetId":"9-194","primaryAddress":"structs12w"})];
        let planets = vec![json!({"id":"2-223","owner":"1-194","space":["5-2184","","",""],"air":["","","",""],"land":["5-2297","","",""],"water":["","","",""],"maxOre":"5"})];
        let fleets = vec![json!({"id":"9-194","owner":"1-194","commandStruct":"5-9000","space":["5-9000","","",""],"air":["","","",""],"land":["","","",""],"water":["","","",""]})];
        let mut s = Snapshot::from_pages(&structs, &sattr, &pattr, &grid, &players, &planets, &fleets);
        s.height = 2_436_000;
        s.min_height = 2_435_998;
        s.taken_unix_s = 1_788_370_000.0; // 2026-09-02T18:06:40Z
        s
    }

    #[test]
    fn attribute_id_parses_to_type_and_object() {
        assert_eq!(parse_attribute_id("3-5-17"), Some((3, "5-17".to_string())));
        assert_eq!(parse_attribute_id("12-2-223"), Some((12, "2-223".to_string())));
        assert_eq!(parse_attribute_id("5-17"), None);
        assert_eq!(parse_attribute_id("x-5-17"), None);
    }

    #[test]
    fn status_bits_match_live_entities() {
        // (status, isBuilt, isOnline, isHidden, isDestroyed) as read live
        // 2026-09-02; 35 and 33 are the recorded destruction transitions.
        for (st, built, online, hidden, destroyed) in [
            (7u64, true, true, false, false),
            (1, false, false, false, false),
            (23, true, true, true, false),
            (3, true, false, false, false),
            (35, true, false, false, true),
            (33, false, false, false, true),
        ] {
            assert_eq!(st & status::BUILT != 0, built, "status {st} built");
            assert_eq!(st & status::ONLINE != 0, online, "status {st} online");
            assert_eq!(st & status::HIDDEN != 0, hidden, "status {st} hidden");
            assert_eq!(st & status::DESTROYED != 0, destroyed, "status {st} destroyed");
            assert_eq!(st & status::LOCKED, 0, "status {st} never locked");
        }
    }

    #[test]
    fn destruction_is_a_status_35_event_and_shows_as_is_destroyed() {
        let mut s = galaxy();
        // The recorded shape, verbatim: 7 → 35 on the planet subject.
        let d = json!({"block_height":2436050,"planet_id":"2-223","player_id":"1-194","seq":9,"status":35,"status_old":7,"struct_id":"5-2184"});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &d), Applied::Changed);
        let e = s.struct_entity("5-2184").unwrap();
        assert_eq!(e["structAttributes"]["isDestroyed"], true);
        assert_eq!(e["structAttributes"]["isOnline"], false);
        // It still reads as built: off and built alone looks like a ship to
        // switch back on (372 refused signatures on 2026-12-24).
        assert_eq!(e["structAttributes"]["isBuilt"], true);
        let mine: Vec<Value> = s.player_structs("1-194").into_iter().filter(|r| r["id"] == "5-2184").collect();
        assert_eq!(mine[0]["is_destroyed"], true, "loops filter on is_destroyed, as they do today");
        assert!(s.struct_exists("5-2184"), "row lingers until the next refresh prunes it, flagged destroyed");
    }

    #[test]
    fn struct_entity_matches_the_lcd_shape_field_for_field() {
        let s = galaxy();
        let ours = s.struct_entity("5-1").unwrap();
        let live = live_entity_5_1();
        assert_eq!(ours["Struct"]["id"], live["Struct"]["id"]);
        assert_eq!(ours["Struct"]["type"], live["Struct"]["type"]);
        assert_eq!(ours["Struct"]["locationType"], live["Struct"]["locationType"]);
        assert_eq!(ours["Struct"]["locationId"], live["Struct"]["locationId"]);
        assert_eq!(ours["Struct"]["operatingAmbit"], live["Struct"]["operatingAmbit"]);
        assert_eq!(ours["Struct"]["slot"], live["Struct"]["slot"]);
        assert_eq!(ours["structAttributes"], live["structAttributes"], "structAttributes incl. derived booleans");
        assert_eq!(ours["gridAttributes"], live["gridAttributes"]);
        // consumers' coercions see identical values
        use crate::mcp::loop_util::{parse_bool, read_u64_field};
        let sa = ours.get("structAttributes");
        assert!(parse_bool(sa.and_then(|x| x.get("isBuilt"))));
        assert!(parse_bool(sa.and_then(|x| x.get("isOnline"))));
        assert_eq!(read_u64_field(sa, "blockStartBuild"), 0);
    }

    #[test]
    fn pruned_struct_with_orphan_attribute_row_does_not_exist() {
        let s = galaxy();
        assert_eq!(s.struct_status("5-205054"), 35, "attribute row is present");
        assert!(!s.struct_exists("5-205054"));
        assert!(s.struct_entity("5-205054").is_none());
    }

    #[test]
    fn player_struct_ids_union_slots_and_command_struct() {
        let s = galaxy();
        assert_eq!(s.player_struct_ids("1-194"), vec!["5-2297", "5-2184", "5-9000"]);
        assert!(s.player_struct_ids("1-999").is_empty());
    }

    #[test]
    fn player_structs_has_the_loop_util_shape() {
        let s = galaxy();
        let v = s.player_structs("1-194");
        assert_eq!(v.len(), 3);
        let r = &v[0];
        assert_eq!(r["id"], "5-2297");
        assert_eq!(r["type"], "7");
        assert_eq!(r["location_type"], "planet");
        assert_eq!(r["location_id"], "2-223");
        assert_eq!(r["operating_ambit"], "land");
        assert_eq!(r["slot"].as_u64(), Some(0));
        assert_eq!(r["is_built"], false);
        assert_eq!(r["is_destroyed"], false);
        assert_eq!(v[1]["is_built"], true);
    }

    #[test]
    fn planet_entity_feeds_planet_ore_anchor_unchanged() {
        let s = galaxy();
        let p = s.planet_entity("2-223").unwrap();
        assert_eq!(crate::mcp::loop_util::planet_ore_anchor(Some(&p), crate::mcp::types::TaskType::Mine), 1_358_696);
        assert_eq!(crate::mcp::loop_util::planet_ore_anchor(Some(&p), crate::mcp::types::TaskType::Refine), 1_616_486);
        assert_eq!(p["planetAttributes"]["planetaryShield"], "225");
        assert_eq!(p["gridAttributes"]["ore"], "4");
        assert_eq!(p["Planet"]["maxOre"], "5");
    }

    #[test]
    fn player_entity_grid_matches_live_values() {
        let s = galaxy();
        let p = s.player_entity("1-194").unwrap();
        let ga = p.get("gridAttributes");
        assert_eq!(crate::mcp::loop_util::parse_f64(ga.and_then(|g| g.get("structsLoad"))), 6_530_000.0);
        assert_eq!(crate::mcp::loop_util::parse_f64(ga.and_then(|g| g.get("capacity"))), 133_641_281_295.0);
        assert_eq!(ga.and_then(|g| g.get("lastAction")), Some(&json!("2338643")));
    }

    #[test]
    fn a_player_read_from_the_snapshot_has_a_name_and_portrait() {
        use crate::matrix::directory::{forget_for_test, remember_for_test, Ident};
        let row = json!({ "Player": { "id": "1-779001", "guildId": "0-1", "planetId": "2-223" }, "gridAttributes": {} });
        assert!(completed("player", row.clone())["Player"].get("name").is_none(), "the bulk list carries neither");
        remember_for_test("1-779001", Ident { username: "Marla".into(), pfp_attrs: Some("{\"head\":49}".into()), ..Default::default() });
        let v = completed("player", row);
        assert_eq!((v["Player"]["name"].as_str(), v["Player"]["pfpClientRenderAttributes"].as_str()), (Some("Marla"), Some("{\"head\":49}")));
        forget_for_test("1-779001");
    }

    // ── GRASS apply, using the recorded payloads verbatim ──

    #[test]
    fn grid_event_updates_player_ore_with_precise_value() {
        let mut s = galaxy();
        let d = json!({"attribute_type":"structsLoad","object_id":"1-194","object_type":"player","player_id":"1-194","updated_at":"2026-09-02T18:10:00.000000+00:00","value":2935,"value_old":2735,"value_old_p":2735000,"value_p":2935000});
        assert_eq!(s.apply("structsLoad", "structs.grid.player.1-194.1-194", &d), Applied::Changed);
        assert_eq!(s.player_entity("1-194").unwrap()["gridAttributes"]["structsLoad"], "2935000");
        assert_eq!(s.apply("structsLoad", "structs.grid.player.1-194.1-194", &d), Applied::NoChange, "replay is idempotent");
        assert_eq!(s.events_applied, 1);
    }

    #[test]
    fn grid_event_older_than_the_snapshot_is_dropped() {
        let mut s = galaxy();
        let d = json!({"attribute_type":"ore","object_id":"2-223","object_type":"planet","updated_at":"2026-09-02T17:00:00.000000+00:00","value":1,"value_p":1});
        assert_eq!(s.apply("ore", "structs.grid.planet.2-223.1-194", &d), Applied::Stale);
        assert_eq!(s.planet_entity("2-223").unwrap()["gridAttributes"]["ore"], "4");
    }

    #[test]
    fn a_ship_sold_to_a_depot_is_gone_not_half_built() {
        let mut s = galaxy();
        assert!(s.structs.contains_key("5-2297"));
        let mut d = json!({"block_height":2435999,"planet_id":"2-223","player_id":"1-194","seq":21,"status":256,"status_old":7,"struct_id":"5-2297"});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &d), Applied::Changed);
        assert!(s.struct_entity("5-2297").is_none() && !s.pending_new.contains("5-2297"));
        // One bought from a depot arrives built: it is fetched.
        d["struct_id"] = json!("5-999999");
        d["status"] = json!(131);
        d["status_old"] = json!(0);
        d["seq"] = json!(22);
        s.apply("struct_status", "structs.planet.2-223.1-194", &d);
        assert!(s.pending_new.contains("5-999999"));
    }

    #[test]
    fn struct_status_event_flips_built_and_online() {
        let mut s = galaxy();
        let d = json!({"block_height":2435999,"planet_id":"2-223","player_id":"1-194","seq":21,"status":7,"status_old":1,"struct_id":"5-2297","time":"2026-09-02T17:34:35.841447+00:00"});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &d), Applied::Changed);
        let e = s.struct_entity("5-2297").unwrap();
        assert_eq!(e["structAttributes"]["isBuilt"], true);
        assert_eq!(e["structAttributes"]["isOnline"], true);
        assert_eq!(e["structAttributes"]["blockStartBuild"], "0", "completion clears the build clock silently; mirrored");
        assert_eq!(s.player_structs("1-194")[0]["is_built"], true);
        // A status change that does NOT cross into built leaves the clock alone.
        let mut s2 = galaxy();
        let offline = json!({"block_height":2436001,"status":3,"status_old":7,"struct_id":"5-2184"});
        assert_eq!(s2.apply("struct_status", "structs.planet.2-223.1-194", &offline), Applied::Changed);
        assert_eq!(s2.struct_entity("5-2184").unwrap()["structAttributes"]["isOnline"], false);
    }

    #[test]
    fn planet_activity_event_older_than_the_snapshot_is_stale() {
        let mut s = galaxy();
        let d = json!({"block_height":2435000,"status":1,"status_old":7,"struct_id":"5-2184"});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &d), Applied::Stale);
        assert_eq!(s.struct_status("5-2184"), 7);
        assert_eq!(s.events_skipped_stale, 1);
    }

    #[test]
    fn health_defense_and_move_events_land_on_the_right_fields() {
        let mut s = galaxy();
        let h = json!({"block_height":2436001,"health":1,"health_old":6,"struct_id":"5-1"});
        assert_eq!(s.apply("struct_health", "structs.planet.2-9.1-2", &h), Applied::Changed);
        assert_eq!(s.struct_entity("5-1").unwrap()["structAttributes"]["health"], "1");

        let add = json!({"block_height":2436001,"defender_struct_id":"5-2184","planet_id":"2-223","protected_struct_id":"5-2297"});
        assert_eq!(s.apply("struct_defense_add", "structs.planet.2-223.1-194", &add), Applied::Changed);
        assert_eq!(s.struct_entity("5-2184").unwrap()["structAttributes"]["protectedStructIndex"], "2297");
        let rm = json!({"block_height":2436002,"defender_struct_id":"5-2184","planet_id":"2-223","protected_struct_id":"5-2297"});
        assert_eq!(s.apply("struct_defense_remove", "structs.planet.2-223.1-194", &rm), Applied::Changed);
        assert_eq!(s.struct_entity("5-2184").unwrap()["structAttributes"]["protectedStructIndex"], "0");

        let mv = json!({"ambit":"air","block_height":2436003,"location_id":"9-194","location_type":"fleet","planet_id":"2-223","slot":2,"struct_id":"5-2184"});
        assert_eq!(s.apply("struct_move", "structs.planet.2-223.1-194", &mv), Applied::Changed);
        let e = s.struct_entity("5-2184").unwrap();
        assert_eq!(e["Struct"]["locationType"], "fleet");
        assert_eq!(e["Struct"]["locationId"], "9-194");
        assert_eq!(e["Struct"]["operatingAmbit"], "air");
        assert_eq!(e["Struct"]["slot"], "2");
        assert_eq!(s.apply("struct_move", "structs.planet.2-223.1-194", &mv), Applied::NoChange);
    }

    #[test]
    fn defender_counts_follow_the_defense_frames() {
        let mut s = galaxy();
        assert_eq!(s.defender_counts().get(&2297), None);
        let add = json!({"block_height":2436001,"defender_struct_id":"5-2184","planet_id":"2-223","protected_struct_id":"5-2297"});
        s.apply("struct_defense_add", "structs.planet.2-223.1-194", &add);
        assert_eq!(s.defender_counts().get(&2297), Some(&1));
        // A destroyed defender no longer counts.
        s.struct_attrs.get_mut("5-2184").unwrap()[S_STATUS] |= status::DESTROYED;
        assert_eq!(s.defender_counts().get(&2297), None);
        s.struct_attrs.get_mut("5-2184").unwrap()[S_STATUS] &= !status::DESTROYED;
        let rm = json!({"block_height":2436002,"defender_struct_id":"5-2184","planet_id":"2-223","protected_struct_id":"5-2297"});
        s.apply("struct_defense_remove", "structs.planet.2-223.1-194", &rm);
        assert_eq!(s.defender_counts().get(&2297), None);
    }

    #[test]
    fn build_start_for_an_unknown_struct_is_queued_for_a_read() {
        let mut s = galaxy();
        let d = json!({"block":2436005,"block_height":2436005,"planet_id":"2-223","player_id":"1-194","struct_id":"5-777777"});
        assert_eq!(s.apply("struct_block_build_start", "structs.planet.2-223.1-194", &d), Applied::Changed);
        assert_eq!(s.pending_new_structs(), vec!["5-777777"]);
        assert!(s.struct_entity("5-777777").is_none(), "no row until read");
        // The follow-up entity read resolves it.
        s.absorb_struct_entity(&json!({"Struct":{"id":"5-777777","type":"14","owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"land","slot":"1"},
            "structAttributes":{"health":"0","status":"1","blockStartBuild":"2436005","isBuilt":false,"isOnline":false}}));
        assert!(s.pending_new_structs().is_empty());
        let e = s.struct_entity("5-777777").unwrap();
        assert_eq!(e["Struct"]["slot"], "1");
        assert_eq!(e["structAttributes"]["blockStartBuild"], "2436005");
        assert_eq!(e["structAttributes"]["isBuilt"], false);
        assert_eq!(s.player_structs("1-194").len(), 3, "not in a slot array until the planet row says so");
    }

    #[test]
    fn shield_and_raid_events_update_planet_attributes() {
        let mut s = galaxy();
        let d = json!({"block_height":2436010,"planet_id":"2-223","planetary_shield":50,"planetary_shield_old":25,"player_id":"1-194"});
        assert_eq!(s.apply("shield_change", "structs.planet.2-223.1-194", &d), Applied::Changed);
        assert_eq!(s.planet_entity("2-223").unwrap()["planetAttributes"]["planetaryShield"], "50");
        let r = json!({"block_height":2436011,"block":2436011,"planet_id":"2-223"});
        assert_eq!(s.apply("block_raid_start", "structs.planet.2-223.1-194", &r), Applied::Changed);
        assert_eq!(s.planet_entity("2-223").unwrap()["planetAttributes"]["blockStartRaid"], "2436011");

        // The frame carries its own delta. A raid's proof difficulty decays
        // over exactly this number, so the size of the move is the size of the
        // contribution that just appeared or died — worth being able to name in
        // a log line (see hasher::retune).
        let f: frame::Shield = serde_json::from_value(d).unwrap();
        assert_eq!(f.planetary_shield, Some(50));
        assert_eq!(f.planetary_shield_old, Some(25));
    }

    #[test]
    fn raw_nats_frame_with_nested_detail_applies_like_the_flattened_one() {
        // Exactly what a direct `structs.>` subscriber receives for a planet
        // event: row fields under `detail`, routing fields at the top.
        let mut s = galaxy();
        let raw = json!({"subject":"structs.planet.2-223.1-194","planet_id":"2-223","player_id":"1-194","seq":21,"category":"struct_status",
            "time":"2026-09-02T17:34:35.841447+00:00",
            "detail":{"block_height":2436001,"status":7,"status_old":1,"struct_id":"5-2297"}});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &raw), Applied::Changed);
        assert_eq!(s.struct_status("5-2297"), 7);
        // …and the stale guard still reads the nested height.
        let old = json!({"category":"struct_status","detail":{"block_height":2435000,"status":1,"struct_id":"5-2297"}});
        assert_eq!(s.apply("struct_status", "structs.planet.2-223.1-194", &old), Applied::Stale);
        assert_eq!(s.struct_status("5-2297"), 7);
    }

    #[test]
    fn inventory_and_block_frames_are_ignored_not_errors() {
        let mut s = galaxy();
        let mined = json!({"action":"mined","amount":1,"block_height":2436020,"player_id":"1-194"});
        assert_eq!(s.apply("mined", "structs.inventory.ore.0-1.1-194.structs12w", &mined), Applied::Ignored);
        assert_eq!(s.apply("block", "structs.global", &json!({"height":2436021})), Applied::Ignored);
        assert_eq!(s.events_applied, 0);
    }

    #[test]
    fn iso_timestamps_parse_to_unix_seconds() {
        assert_eq!(iso_to_unix("2026-09-02T17:34:41.606433+00:00").map(|t| t.floor()), Some(1_788_370_481.0));
        assert_eq!(iso_to_unix("1970-01-01T00:00:00Z"), Some(0.0));
        assert_eq!(iso_to_unix("2026-09-02T19:34:41+02:00").map(|t| t.floor()), Some(1_788_370_481.0));
        assert_eq!(iso_to_unix("garbage"), None);
    }

    #[test]
    fn to_u64_accepts_lcd_strings_and_grass_numbers() {
        assert_eq!(to_u64(Some(&json!("133641281295"))), 133_641_281_295);
        assert_eq!(to_u64(Some(&json!(2935000))), 2_935_000);
        assert_eq!(to_u64(Some(&json!(null))), 0);
        assert_eq!(to_u64(None), 0);
    }
}

#[cfg(test)]
mod refresh_interval_tests {
    use super::*;

    #[test]
    fn the_long_interval_needs_an_unbroken_authoritative_feed_and_a_complete_replay() {
        let taken = 1_000_000.0;
        assert_eq!(refresh_interval_for(true, taken - 1.0, taken, 0), REFRESH_STRETCHED_MS);
        assert_eq!(refresh_interval_for(false, taken - 1.0, taken, 0), REFRESH_EVERY_MS, "feed not authoritative now");
        assert_eq!(refresh_interval_for(true, taken + 5_000.0, taken, 0), REFRESH_EVERY_MS, "feed broke after the fetch began");
        assert_eq!(refresh_interval_for(true, taken, taken, 0), REFRESH_EVERY_MS, "a break AT the fetch start counts");
        assert_eq!(refresh_interval_for(true, taken - 1.0, taken, 3), REFRESH_EVERY_MS, "the refresh dropped frames");
    }

    #[test]
    fn a_snapshot_with_no_live_feed_keeps_the_base_cadence() {
        // No native stream in a unit test: nothing may stretch.
        let snap = Snapshot::from_pages(&[], &[], &[], &[], &[], &[], &[]);
        assert_eq!(refresh_interval_ms(&snap), REFRESH_EVERY_MS);
    }

    #[test]
    fn a_refresh_is_incremental_only_behind_an_unbroken_stream_since_the_last_full_walk() {
        let now = 50_000_000.0;
        let based = now - 3_600_000.0;
        assert!(delta_rule(true, true, based - 1.0, based, 0, now));
        assert!(!delta_rule(true, true, based + 1.0, based, 0, now), "a break since the full walk: deletions may be missed");
        assert!(!delta_rule(true, false, 0.0, based, 0, now), "no live stream");
        assert!(!delta_rule(true, true, 0.0, based, 3, now), "frames were dropped in the last replay");
        assert!(!delta_rule(true, true, 0.0, 0.0, 0, now), "never walked in full (an old cache)");
        assert!(!delta_rule(true, true, 0.0, now - FULL_REBASE_MS, 0, now), "the rebase is due");
        assert!(!delta_rule(false, true, 0.0, based, 0, now), "LCD-fed, or a route ignored the filter");
        assert!(delta_ignored_filter(60_000, 100_000));
        assert!(!delta_ignored_filter(900, 100_000));
        assert!(!delta_ignored_filter(900, 1_000), "a small store proves nothing either way");
    }

    #[test]
    fn a_delta_folds_rows_without_losing_what_the_stream_added() {
        let mut s = Snapshot::from_pages(
            &[json!({"id": "5-1", "type": 1, "owner": "1-9", "locationType": "planet", "locationId": "2-5", "operatingAmbit": "land", "slot": 0}),
              json!({"id": "5-2", "type": 8, "owner": "1-9", "locationType": "planet", "locationId": "2-5", "operatingAmbit": "land", "slot": 1})],
            &[json!({"attributeId": "0-5-1", "value": "40"}), json!({"attributeId": "2-5-2", "value": "4100000"})],
            &[json!({"attributeId": "2-2-5", "value": "3"})],
            &[json!({"attributeId": "0-1-9", "value": "77"})],
            &[json!({"id": "1-9", "planetId": "2-5", "guildId": "0-1"})],
            &[json!({"id": "2-5", "owner": "1-9", "land": ["5-1", "5-2", ""]})],
            &[],
        );
        // The stream added a name the list does not carry.
        s.players.get_mut("1-9").unwrap()["username"] = json!("Vesk");
        let folded = s.apply_delta(
            &[json!({"id": "5-2", "is_destroyed": true}),
              json!({"id": "5-3", "type": 2, "owner": "1-9", "location_type": "planet", "location_id": "2-5", "operating_ambit": "land", "slot": 2, "is_destroyed": false})],
            &[json!({"attributeId": "0-5-1", "value": "35"})],
            &[],
            &[json!({"attributeId": "0-1-9", "value": "80"})],
            &[json!({"id": "1-9", "planetId": "2-5", "guildId": "0-2"})],
            &[json!({"id": "2-5", "owner": "1-9", "land": ["", "", "5-3"]})],
            &[],
        );
        assert!(folded >= 5);
        assert!(!s.struct_exists("5-2"), "a destroyed struct leaves");
        assert_eq!(s.struct_row("5-3").map(|r| r.type_id.as_str()), Some("2"), "a new struct arrives with its type");
        assert_eq!(s.struct_attr("5-1", "health"), Some(35));
        assert_eq!(s.struct_attr("5-1", "status"), Some(0), "an index the delta did not name is untouched");
        assert_eq!(s.grid_attr("1-9", "ore"), Some(80));
        let p = s.player_row("1-9").unwrap();
        assert_eq!((p["guildId"].as_str(), p["username"].as_str()), (Some("0-2"), Some("Vesk")), "merged, not replaced");
        assert_eq!(s.planet_row("2-5").unwrap()["land"], json!(["5-1", "", "5-3"]), "a live struct the indexer trails keeps its slot; a dead one does not");
    }

    #[test]
    fn the_unstreamed_planet_fields_come_whole_from_a_full_walk_and_zero_when_absent() {
        let mut s = Snapshot::from_pages(&[], &[], &[json!({"attributeId": "2-2-5", "value": "3"}), json!({"attributeId": "0-2-5", "value": "900"}), json!({"attributeId": "2-2-6", "value": "1"})], &[], &[], &[], &[]);
        s.replace_unstreamed_planet_attrs(&[json!({"attributeId": "2-2-6", "value": "2"})]);
        assert_eq!(s.planet_attrs["2-5"][2], 0, "row deleted at zero: the cannon count is now 0");
        assert_eq!(s.planet_attrs["2-5"][0], 900, "the shield streams: left as the stream set it");
        assert_eq!(s.planet_attrs["2-6"][2], 2);
    }

    #[test]
    fn a_row_delta_starts_after_the_later_of_the_last_delta_and_the_snapshot() {
        assert_eq!(row_delta_since(0, 1_000_000_000.0), 1_000_000 - ROW_DELTA_OVERLAP_S);
        assert_eq!(row_delta_since(2_000_000, 1_000_000_000.0), 2_000_000 - ROW_DELTA_OVERLAP_S);
    }

    #[test]
    fn a_guild_struct_row_never_writes_placeholder_clocks() {
        let row = json!({"id": "5-77", "type": 8, "owner": "1-9", "location_type": "planet", "location_id": "2-3",
                         "operating_ambit": "land", "slot": 1, "status": 3, "health": 4, "is_destroyed": false});
        let e = struct_entity_from_guild_row("5-77", &row).unwrap();
        let sa = &e["structAttributes"];
        assert!(sa.get("blockStartBuild").is_none() && sa.get("protectedStructIndex").is_none(), "{sa}");
        let mut s = Snapshot::from_pages(&[], &[], &[], &[], &[], &[], &[]);
        s.struct_attrs.insert("5-77".into(), [0, 1, 4_200_000, 0, 0, 0, 0]);
        s.absorb_struct_entity(&e);
        assert_eq!(s.struct_attr("5-77", "blockStartBuild"), Some(4_200_000), "the build clock a frame set survives");
        assert_eq!(s.struct_attr("5-77", "status"), Some(3));
        let mut gone = row.clone();
        gone["is_destroyed"] = json!(true);
        assert!(struct_entity_from_guild_row("5-77", &gone).is_err());
    }

    #[test]
    fn a_window_reading_last_known_refreshes_each_object_once_a_minute() {
        let mut seen = HashMap::new();
        assert!(due_for_revalidate(&mut seen, "player|1-194", 1_000.0), "first look: refresh it");
        assert!(!due_for_revalidate(&mut seen, "player|1-194", 30_000.0), "a second window within the minute does not ask again");
        assert!(due_for_revalidate(&mut seen, "player|1-88", 30_000.0), "another object is its own");
        assert!(due_for_revalidate(&mut seen, "player|1-194", 61_001.0), "a minute on, again");
    }

    #[test]
    fn one_trust_rule_age_and_a_live_feed() {
        let now = 10_000_000_000.0;
        let mut s = Snapshot::from_pages(&[], &[], &[], &[], &[], &[], &[]);
        s.taken_ms = now - 60_000.0;
        s.last_frame_ms = now - 1_000.0;
        assert!(s.trusted_at(now), "a minute old, frames arriving");
        s.last_frame_ms = now - MAX_FRAME_GAP_MS - 1.0;
        assert!(!s.trusted_at(now), "a silent feed ends trust whatever the age");
        // A disk copy restored at launch: hours old, no frame yet.
        s.taken_ms = now - 3.0 * 3_600_000.0;
        s.last_frame_ms = 0.0;
        assert!(!s.trusted_at(now), "a restored snapshot is a head start, never an answer");
        // Frames on top of a restored copy do not make it current either.
        s.last_frame_ms = now - 500.0;
        assert!(!s.trusted_at(now), "an overdue base stays overdue until a refresh lands");
        assert!(!is_fresh(-1.0, Some(0.0), f64::MAX), "clock skew never counts as fresh");
    }

    #[test]
    fn last_sessions_copy_is_caught_up_only_when_recent_and_whole() {
        let now = 10_000_000_000.0;
        let min = 60_000.0;
        assert!(catch_up_rule(now - 50.0 * min, now - 5.0 * min, 0, now), "an app reopened five minutes on");
        assert!(!catch_up_rule(now - 50.0 * min, now - FULL_REBASE_MS, 0, now), "a day-old copy is read whole");
        assert!(!catch_up_rule(0.0, now - 5.0 * min, 0, now), "never on top of a copy that was itself only caught up");
        assert!(!catch_up_rule(now - 50.0 * min, now - 5.0 * min, 3, now), "nor on one that had lost frames");
        assert!(!catch_up_rule(now, now + min, 0, now), "nor on one from the future");
    }

    #[test]
    fn a_caught_up_copy_is_scanned_but_never_trusted() {
        let now = 10_000_000_000.0;
        let mut s = Snapshot::from_pages(&[], &[], &[], &[], &[], &[], &[]);
        s.based_ms = now - 3_600_000.0;
        s.struct_attrs.insert("5-1".into(), [0; 7]);
        s.struct_attrs.insert("5-2".into(), [0; 7]);
        s.struct_attrs.get_mut("5-1").unwrap()[S_STATUS] = status::BUILT;
        for id in ["5-1", "5-2"] {
            s.struct_attrs.get_mut(id).unwrap()[S_BUILD] = 900;
        }
        s.taken_ms = now - 10_000.0;
        s.last_frame_ms = now - 500.0;
        let s = s.as_caught_up();
        assert!(s.scannable_at(now), "the loops look for work in it");
        assert!(!s.trusted_at(now), "a signature never rests on it");
        assert_eq!(s.based_ms, 0.0, "nothing incremental is built on it");
        assert!(!delta_rule(true, true, 0.0, s.based_ms, 0, now), "so the next refresh is a full walk");
        assert_eq!(s.struct_attrs["5-1"][S_BUILD], 0, "built while we were away: its clock is over");
        assert_eq!(s.struct_attrs["5-2"][S_BUILD], 900, "still building: its clock runs");
        // Saved or restored, the mark does not travel: only `catch_up` sets it.
        let back: Snapshot = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert!(!back.caught_up);
    }
}

#[cfg(test)]
mod guild_ingest_tests {
    use super::*;

    #[test]
    fn a_block_heartbeat_stamps_feed_liveness_without_changing_anything() {
        let mut snap = Snapshot::from_pages(&[], &[], &[], &[], &[], &[], &[]);
        snap.min_height = 1;
        snap.taken_ms = crate::hasher::types::now_millis() - 200_000.0;
        // Publish it as CURRENT and feed a consensus heartbeat through the
        // real ingest hook: nothing changes, but the feed is alive.
        *CURRENT.write().unwrap() = Some(snap);
        on_grass("block", "consensus", &json!({"block_height": 2_482_900}));
        let (frame, event, usable) = with_snapshot(|s| (s.last_frame_ms, s.last_event_ms, ())).map(|(f, e, _)| (f, e, crate::mcp::loop_util::perception_usable_now_for_test())).unwrap();
        assert!(frame > 0.0, "heartbeat stamps last_frame_ms");
        assert_eq!(event, 0.0, "a heartbeat changes nothing");
        assert!(usable, "a quiet galaxy with a beating feed is scannable");
        *CURRENT.write().unwrap() = None;
    }

    #[test]
    fn frames_are_read_through_one_numeric_rule_and_garbage_is_counted() {
        let mut snap = Snapshot::from_pages(&[], &[], &[], &[], &[], &[json!({"id": "2-21740"})], &[]);
        snap.min_height = 1;
        // A numeric STRING status (the LCD's habit) applies like a number.
        assert_eq!(snap.apply("struct_status", "structs.planet.2-1.1-1", &json!({"struct_id": "5-9", "status": "7"})), Applied::Changed);
        assert_eq!(snap.struct_status("5-9"), 7);
        // Garbage in a number field is refused and counted, never written as 0.
        assert_eq!(snap.apply("struct_status", "structs.planet.2-1.1-1", &json!({"struct_id": "5-9", "status": "seven"})), Applied::Ignored);
        assert_eq!(snap.struct_status("5-9"), 7, "the store keeps what it had");
        assert_eq!(snap.events_malformed, 1);
        // Unknown extra fields are fine.
        assert_eq!(snap.apply("struct_health", "structs.planet.2-1.1-1", &json!({"struct_id": "5-9", "health": 6, "health_old": 0, "seq": 31})), Applied::Changed);
    }

    /// Live frame 2026-09-05 22:34: `{"block_height":2488757,"block_start_raid":0,
    /// "block_start_raid_old":2488550,"planet_id":"2-21740"}` — the raid ENDED.
    /// The old reader took the height and left a live clock in the store.
    #[test]
    fn a_raid_clock_frame_records_the_clock_not_the_frame_height() {
        let mut snap = Snapshot::from_pages(&[], &[], &[], &[], &[], &[json!({"id": "2-21740"})], &[]);
        snap.min_height = 1;
        let armed = json!({"block_height": 2_488_550, "block_start_raid": 2_488_550, "block_start_raid_old": 0, "planet_id": "2-21740"});
        assert_eq!(snap.apply("block_raid_start", "structs.planet.2-21740.1-61", &armed), Applied::Changed);
        assert_eq!(snap.planet_attr("2-21740", "blockStartRaid"), Some(2_488_550));
        let ended = json!({"block_height": 2_488_757, "block_start_raid": 0, "block_start_raid_old": 2_488_550, "planet_id": "2-21740"});
        assert_eq!(snap.apply("block_raid_start", "structs.planet.2-21740.1-61", &ended), Applied::Changed);
        assert_eq!(snap.planet_attr("2-21740", "blockStartRaid"), Some(0), "the raid is over");
    }

    #[test]
    fn struct_pages_deserialise_once_and_refuse_non_numeric_slots() {
        let rows = vec![
            json!({"id":"5-1","type":"14","owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"land","slot":"3"}),
            json!({"id":"5-2","type":14,"owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"land","slot":0}),
            json!({"id":"5-3","type":"14","owner":"1-194","locationType":"planet","locationId":"2-223","operatingAmbit":"land","slot":"x"}),
        ];
        let snap = Snapshot::from_pages(&rows, &[json!({"attributeId": "1-5-1", "value": "7"}), json!({"attributeId": "1-5-2", "value": "many"})], &[], &[], &[], &[], &[]);
        assert_eq!(snap.structs["5-1"].slot, 3);
        assert_eq!(snap.structs["5-1"].type_id, "14");
        assert_eq!(snap.structs["5-2"].type_id, "14", "a JSON number and a numeric string key the same type");
        assert!(!snap.structs.contains_key("5-3"), "a slot that is not a number refuses the row");
        assert_eq!(snap.struct_status("5-1"), 7);
        assert_eq!(snap.rejected_rows, 2, "one struct row and one attribute row");
    }

    #[test]
    fn a_players_own_fleet_arriving_moves_the_player_to_that_planet() {
        let mut snap = Snapshot::from_pages(
            &[], &[], &[], &[],
            &[json!({"id": "1-375", "planetId": "2-28000", "fleetId": "9-375"})],
            &[json!({"id": "2-28000"}), json!({"id": "2-28817"})],
            &[json!({"id": "9-375", "locationType": "planet", "locationId": "2-28000"})],
        );
        snap.min_height = 1;
        // Explore: the player's fleet lands on the freshly found planet.
        let r = snap.apply("fleet_arrive", "structs.planet.2-28817.1-375", &json!({"fleet_id": "9-375", "fleet_status": "onStation", "block_height": 2_480_000}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.players["1-375"]["planetId"], "2-28817");
        assert_eq!(snap.fleets["9-375"]["locationId"], "2-28817");
        // Someone ELSE's fleet arriving (a raider the store does not know)
        // does not move the owner.
        let r = snap.apply("fleet_arrive", "structs.planet.2-28817.1-375", &json!({"fleet_id": "9-999", "fleet_status": "onStation", "block_height": 2_480_001}));
        assert_eq!(r, Applied::Ignored);
        assert_eq!(snap.players["1-375"]["planetId"], "2-28817");
        // Same planet again is no change.
        let r = snap.apply("fleet_arrive", "structs.planet.2-28817.1-375", &json!({"fleet_id": "9-375", "block_height": 2_480_002}));
        assert_eq!(r, Applied::Ignored);
    }

    /// The raid on 2-21740 (2026-09-14): 9-194 raided 1-61's planet, the
    /// window showed the log and an empty attacker half, because the raider's
    /// arrival never moved its fleet row. A visitor's arrival moves the
    /// FLEET; the planet's owner stays where they are.
    #[test]
    fn a_raiders_arrival_moves_its_fleet_row_but_not_the_owner() {
        let mut snap = Snapshot::from_pages(
            &[],
            &[],
            &[],
            &[],
            &[
                json!({"id": "1-61", "planetId": "2-21740", "fleetId": "9-61"}),
                json!({"id": "1-194", "planetId": "2-223", "fleetId": "9-194"}),
            ],
            &[],
            &[
                json!({"id": "9-61", "locationType": "planet", "locationId": "2-21740"}),
                json!({"id": "9-194", "locationType": "planet", "locationId": "2-223"}),
            ],
        );
        assert_eq!(snap.fleets_at("2-21740"), vec!["9-61".to_string()]);
        // Depart home, arrive at the target: two frames, two subjects.
        let r = snap.apply("fleet_depart", "structs.planet.2-223.1-194", &json!({"fleet_id": "9-194", "fleet_status": "onStation", "block_height": 2_613_416}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.fleets["9-194"]["locationId"], "");
        let r = snap.apply("fleet_arrive", "structs.planet.2-21740.1-61", &json!({"fleet_id": "9-194", "fleet_list": ["9-194"], "fleet_status": "away", "block_height": 2_613_416}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.fleets["9-194"]["locationId"], "2-21740");
        assert_eq!(snap.players["1-194"]["planetId"], "2-223", "a raid is not an explore");
        assert_eq!(snap.players["1-61"]["planetId"], "2-21740", "the defender did not move");
        assert_eq!(snap.fleets_at("2-21740"), vec!["9-194".to_string(), "9-61".to_string()]);
        // The retreat: the same two frames the other way round.
        let r = snap.apply("raid_status", "structs.planet.2-21740.1-61", &json!({"fleet_id": "9-194", "status": "attackerRetreated", "block_height": 2_613_446}));
        let _ = r;
        let r = snap.apply("fleet_depart", "structs.planet.2-21740.1-61", &json!({"fleet_id": "9-194", "fleet_status": "away", "block_height": 2_613_446}));
        assert_eq!(r, Applied::Changed);
        let r = snap.apply("fleet_arrive", "structs.planet.2-223.1-194", &json!({"fleet_id": "9-194", "fleet_status": "onStation", "block_height": 2_613_446}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.fleets["9-194"]["locationId"], "2-223");
        assert_eq!(snap.fleets_at("2-21740"), vec!["9-61".to_string()]);
    }

    /// The arrive can be delivered before the depart (separate subjects,
    /// same block). A depart must only clear a row that still points at the
    /// planet being left, or it would undo the arrival it trails.
    #[test]
    fn a_depart_delivered_after_the_arrive_does_not_undo_it() {
        let mut snap = Snapshot::from_pages(
            &[], &[], &[], &[], &[],
            &[],
            &[json!({"id": "9-194", "locationType": "planet", "locationId": "2-223"})],
        );
        let r = snap.apply("fleet_arrive", "structs.planet.2-21740.1-61", &json!({"fleet_id": "9-194", "block_height": 2_613_416}));
        assert_eq!(r, Applied::Changed);
        let r = snap.apply("fleet_depart", "structs.planet.2-223.1-194", &json!({"fleet_id": "9-194", "block_height": 2_613_416}));
        assert_eq!(r, Applied::Ignored, "the row already points elsewhere");
        assert_eq!(snap.fleets["9-194"]["locationId"], "2-21740");
        // A fleet the store has never seen is nothing to move.
        let r = snap.apply("fleet_arrive", "structs.planet.2-21740.1-61", &json!({"fleet_id": "9-777", "block_height": 2_613_417}));
        assert_eq!(r, Applied::Ignored);
    }

    /// `player_consensus` is the whole guild player row. It moves a player
    /// that explored (even when the fleet frame was missed), carries the name
    /// and portrait the list rows lack, and introduces a brand-new player the
    /// snapshot would otherwise read from the chain on every scan.
    #[test]
    fn a_player_consensus_frame_merges_the_row_and_adds_new_players() {
        let mut snap = Snapshot::from_pages(
            &[], &[], &[], &[],
            &[json!({"id": "1-3253", "planetId": "2-7043", "fleetId": "9-3253", "guildRank": "101", "createdAt": "x"})],
            &[], &[],
        );
        let frame = json!({"id": "1-3253", "index": 3253, "planet_id": "2-81043", "fleet_id": "9-3253",
            "guild_id": "0-1", "guild_rank": 101, "username": "Peggy-Hamilton",
            "pfp_client_render_attributes": "{\"head\":29}", "seq": 7,
            "updated_at": "2026-11-11T14:25:21.333816+00:00"});
        assert_eq!(snap.apply("player_consensus", "structs.player.0-1.1-3253", &frame), Applied::Changed);
        let row = &snap.players["1-3253"];
        assert_eq!(row["planetId"], "2-81043");
        assert_eq!(row["username"], "Peggy-Hamilton");
        assert_eq!(row["guildRank"], "101", "kept a string, like the list rows");
        assert_eq!(row["createdAt"], "x", "fields the frame lacks are kept");
        assert!(row.get("seq").is_none(), "envelope keys stay out");
        assert_eq!(snap.apply("player_consensus", "structs.player.0-1.1-3253", &frame), Applied::NoChange);

        let fresh = json!({"id": "1-99999", "planet_id": "", "fleet_id": "9-99999", "updated_at": "2026-11-11T14:25:21+00:00"});
        assert_eq!(snap.apply("player_consensus", "structs.player.0-1.1-99999", &fresh), Applied::Changed);
        assert_eq!(snap.players["1-99999"]["fleetId"], "9-99999");
        assert!(snap.player_row("1-99999").is_some(), "a new player is known without a chain read");

        // Older than the snapshot's own pages: the pages already say better.
        snap.taken_unix_s = 2_000_000_000.0;
        let old = json!({"id": "1-3253", "planet_id": "2-1", "updated_at": "2026-11-11T14:25:21+00:00"});
        assert_eq!(snap.apply("player_consensus", "structs.player.0-1.1-3253", &old), Applied::Stale);
        assert_eq!(snap.players["1-3253"]["planetId"], "2-81043");
        // Not a player id: refused.
        assert_eq!(snap.apply("player_consensus", "structs.player.0-1.x", &json!({"id": "x"})), Applied::Ignored);
    }

    /// `oreRefiningActiveQuantity` never streams; the mirror flagged every
    /// refinery that came online ("RefiningActive not shown after landing").
    /// The ONLINE bit does stream, and the chain moves the count with it.
    #[test]
    fn a_rig_going_online_or_offline_moves_the_planets_active_count() {
        TEST_RIG_ROLES.write().unwrap().insert("9014".into(), (true, false));
        TEST_RIG_ROLES.write().unwrap().insert("9015".into(), (false, true));
        let mut snap = Snapshot::from_pages(
            &[
                json!({"id": "5-1", "type": 9014, "owner": "1-1", "locationType": "planet", "locationId": "2-1", "operatingAmbit": "land", "slot": 0}),
                json!({"id": "5-2", "type": 9015, "owner": "1-1", "locationType": "planet", "locationId": "2-1", "operatingAmbit": "land", "slot": 1}),
                json!({"id": "5-3", "type": 9001, "owner": "1-1", "locationType": "fleet", "locationId": "9-1", "operatingAmbit": "land", "slot": 0}),
            ],
            &[json!({"attributeId": "1-5-1", "value": "3"}), json!({"attributeId": "1-5-2", "value": "3"})],
            &[], &[], &[json!({"id": "1-1"})], &[json!({"id": "2-1"})], &[],
        );
        let st = |snap: &mut Snapshot, sid: &str, status: u64, h: u64| {
            snap.apply("struct_status", "structs.planet.2-1.1-1", &json!({"struct_id": sid, "status": status, "block_height": h}))
        };
        st(&mut snap, "5-2", 7, 10);
        assert_eq!(snap.planet_attr("2-1", "oreRefiningActiveQuantity"), Some(1));
        assert_eq!(snap.planet_attr("2-1", "oreMiningActiveQuantity"), Some(0));
        st(&mut snap, "5-2", 7, 11);
        assert_eq!(snap.planet_attr("2-1", "oreRefiningActiveQuantity"), Some(1), "a replay counts once");
        st(&mut snap, "5-1", 7, 12);
        assert_eq!(snap.planet_attr("2-1", "oreMiningActiveQuantity"), Some(1));
        st(&mut snap, "5-1", 35, 13);
        assert_eq!(snap.planet_attr("2-1", "oreMiningActiveQuantity"), Some(0), "destroyed = offline");
        st(&mut snap, "5-3", 7, 14);
        assert_eq!(snap.planet_attr("2-1", "oreMiningActiveQuantity"), Some(0), "a fleet struct is not a planet rig");
    }

    #[test]
    fn fleet_frames_carry_the_fleet_status() {
        let mut snap = Snapshot::from_pages(
            &[], &[], &[], &[], &[], &[],
            &[json!({"id": "9-194", "locationType": "planet", "locationId": "2-223", "status": "onStation"})],
        );
        let r = snap.apply("fleet_depart", "structs.planet.2-223.1-194", &json!({"fleet_id": "9-194", "fleet_status": "away", "block_height": 10}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.fleets["9-194"]["status"], "away");
        let r = snap.apply("fleet_arrive", "structs.planet.2-223.1-194", &json!({"fleet_id": "9-194", "fleet_status": "onStation", "block_height": 11}));
        assert_eq!(r, Applied::Changed);
        assert_eq!(snap.fleets["9-194"]["status"], "onStation");
    }

    /// A store folded a page at a time is the store read whole, refusals and all.
    #[test]
    fn a_store_folded_by_page_is_the_store_read_whole() {
        let structs: Vec<Value> = (1..=5).map(|n| json!({"id": format!("5-{n}"), "type": "14", "owner": "1-61", "location_id": "2-9", "slot": n})).chain([json!({"id": "1-7"})]).collect();
        let attrs: Vec<Value> = (1..=5).flat_map(|n| [json!({"id": format!("0-5-{n}"), "object_id": format!("5-{n}"), "val": n}), json!({"id": format!("1-5-{n}"), "object_id": format!("5-{n}"), "val": n * 7})]).collect();
        let players: Vec<Value> = (1..=5).map(|n| json!({"id": format!("1-{n}"), "guild_id": "0-1"})).chain([json!({"id": "2-4"})]).collect();
        let whole = Snapshot::from_pages(&adapt_struct_rows(&structs), &adapt_attribute_rows(&attrs, &STRUCT_ATTRS), &[], &[], &players.iter().map(adapt_row).collect::<Vec<_>>(), &[], &[]);
        let (mut st, mut sa, mut pl) = (Snapshot::default(), AttrStore::default(), RowStore::default());
        structs.chunks(2).for_each(|p| st.add_structs(&adapt_struct_rows(p)));
        attrs.chunks(3).for_each(|p| sa.take(p.to_vec(), &STRUCT_ATTRS));
        players.chunks(4).for_each(|p| pl.take(p.to_vec(), crate::mcp::types::ObjectKind::Player));
        assert_eq!(whole.structs.len(), 5);
        assert_eq!(format!("{:?}", st.structs.get("5-3").map(|r| (&r.owner, r.slot))), format!("{:?}", whole.structs.get("5-3").map(|r| (&r.owner, r.slot))));
        assert_eq!(st.structs.len(), 5);
        assert_eq!(whole.struct_attrs.len(), 5);
        assert_eq!(sa.rows, whole.struct_attrs);
        assert_eq!(pl.rows, whole.players);
        assert_eq!(st.rejected_rows + sa.refused + pl.refused, whole.rejected_rows);
        assert_eq!(whole.rejected_rows, 2);
    }

    /// When the walk by row gives up part way, the walk by page starts over:
    /// what the first one folded must not be counted twice.
    #[tokio::test]
    async fn a_walk_that_starts_over_drops_what_it_had_folded() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut reader = BufReader::new(&mut stream);
                let (mut first, mut line) = (String::new(), String::new());
                reader.read_line(&mut first).await.unwrap();
                while reader.read_line(&mut line).await.unwrap() > 0 && !line.trim().is_empty() {
                    line.clear();
                }
                // By row: one good page, then rows with no id, so it gives up.
                let rows = if first.contains("after_id") { json!([{"val": "1"}]) }
                    else if first.contains("/page/1") { json!([{"id": "a"}, {"id": "b"}]) }
                    else { json!([{"id": "c"}]) };
                let body = json!({"success": true, "errors": {}, "data": rows}).to_string();
                let answer = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                stream.write_all(answer.as_bytes()).await.unwrap();
            }
        });
        let guild = crate::mcp::guild_api::GuildApiClient::new(std::sync::Arc::new(std::sync::RwLock::new(base)));
        let (rows, _) = fold_guild_list(&guild, "/api/struct/list/all", |all: &mut Vec<Value>, rows| all.extend(rows)).await.unwrap();
        server.abort();
        assert_eq!(rows.iter().map(|r| str_of(r, "id")).collect::<Vec<_>>(), ["a", "b", "c"]);
    }

    #[test]
    fn the_ingest_edge_refuses_malformed_ids_and_counts_them() {
        let good = json!({"id": "5-1", "type": 14, "owner": "1-2477", "locationType": "planet", "locationId": "2-27693"});
        let bad_id = json!({"id": "struct-1", "type": 14, "owner": "1-2477"});
        let bad_owner = json!({"id": "5-2", "type": 14, "owner": "5-2477"});
        let bad_loc = json!({"id": "5-3", "type": 14, "owner": "1-2477", "locationId": "planet"});
        let snap = Snapshot::from_pages(&[good, bad_id, bad_owner, bad_loc], &[], &[], &[], &[json!({"id": "1-2477"}), json!({"id": "2-9"})], &[json!({"id": "2-27693"})], &[]);
        assert_eq!(snap.structs.len(), 1);
        assert_eq!(snap.players.len(), 1, "a planet id in the player store is refused");
        assert_eq!(snap.rejected_rows, 4);
        assert!(!snap.rejection_rate_too_high(), "the ratio guard needs a real population");
        let mut big = Snapshot::default();
        for i in 0..1000 {
            big.structs.insert(format!("5-{i}"), StructRow::default());
        }
        big.rejected_rows = 2;
        assert!(big.rejection_rate_too_high(), "2 in 1000 is over one per thousand");
        big.rejected_rows = 1;
        assert!(!big.rejection_rate_too_high());
    }

    #[test]
    fn work_rows_come_from_the_snapshot_in_the_views_shape() {
        let mut snap = Snapshot::default();
        snap.players.insert("1-2477".into(), json!({"id": "1-2477", "planetId": "2-27693"}));
        snap.planets.insert("2-27693".into(), json!({"id": "2-27693"}));
        snap.planet_attrs.insert("2-27693".into(), { let mut a = [0u64; 16]; a[P_MINE] = 2_470_534; a });
        // a struct still building
        snap.structs.insert("5-1".into(), StructRow { id: "5-1".into(), owner: "1-2477".into(), type_id: "14".into(), location_type: "planet".into(), location_id: "2-27693".into(), ..Default::default() });
        snap.struct_attrs.insert("5-1".into(), { let mut a = [0u64; 7]; a[S_STATUS] = 1; a[S_BUILD] = 2_471_000; a });
        // a destroyed one: never listed
        snap.structs.insert("5-2".into(), StructRow { id: "5-2".into(), owner: "1-2477".into(), type_id: "14".into(), location_type: "planet".into(), location_id: "2-27693".into(), ..Default::default() });
        snap.struct_attrs.insert("5-2".into(), { let mut a = [0u64; 7]; a[S_STATUS] = status::DESTROYED; a });
        // someone else's
        snap.structs.insert("5-3".into(), StructRow { id: "5-3".into(), owner: "1-9".into(), ..Default::default() });
        install_snapshot(snap, "test");
        let rows = work_for_player("1-2477").expect("known player");
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0]["category"], "BUILD");
        assert_eq!(rows[0]["object_id"], "5-1");
        assert_eq!(rows[0]["block_start"], 2_471_000);
        assert_eq!(rows[0]["planet_id"], "2-27693");
        assert_eq!(rows[0]["location_type"], "planet");
        assert!(work_for_player("1-404").is_none(), "unknown player → the guild view, not an empty list");
    }

    #[test]
    fn a_live_read_can_mark_a_struct_built_when_its_frame_was_lost() {
        let mut snap = Snapshot::default();
        snap.structs.insert("5-240169".into(), StructRow { id: "5-240169".into(), ..Default::default() });
        snap.struct_attrs.insert("5-240169".into(), { let mut a = [0u64; 7]; a[S_STATUS] = 1; a[S_BUILD] = 2_471_448; a });
        assert!(snap.mark_built("5-240169"));
        assert_ne!(snap.sattr("5-240169", S_STATUS) & status::BUILT, 0);
        assert_eq!(snap.sattr("5-240169", S_BUILD), 0, "build clock clears with the status, as apply() does");
        assert!(!snap.mark_built("5-240169"), "already built is no change");
        assert!(!snap.mark_built("5-999999"), "unknown struct is never invented");
    }

    #[test]
    fn the_lcd_clock_sweep_is_forward_only_too() {
        let mut snap = Snapshot::default();
        snap.planets.insert("2-27693".into(), json!({"id": "2-27693"}));
        snap.planet_attrs.insert("2-27693".into(), { let mut a = [0u64; 16]; a[P_MINE] = 2_470_534; a });
        let rows = vec![
            json!({"attributeId": "12-2-27693", "value": "2463969"}),
            json!({"attributeId": "13-2-27693", "value": "2471464"}),
            json!({"attributeId": "0-2-27693", "value": "212"}),
            json!({"attributeId": "12-2-99999", "value": "5"}),
        ];
        assert_eq!(apply_clock_rows(&mut snap, &rows), 1, "behind is refused, refine lands, shield ignored, unknown planet ignored");
        assert_eq!(snap.planet_attrs["2-27693"][P_MINE], 2_470_534);
        assert_eq!(snap.planet_attrs["2-27693"][P_REFINE], 2_471_464);
        assert!(!snap.planets.contains_key("2-99999"));
        let rows = vec![json!({"attributeId": "12-2-27693", "value": "2472000"})];
        assert_eq!(apply_clock_rows(&mut snap, &rows), 1);
        assert_eq!(snap.planet_attrs["2-27693"][P_MINE], 2_472_000);
    }

    #[test]
    fn a_landed_step_clears_only_a_known_planets_own_clock() {
        use crate::mcp::types::{PlanetId, TaskType};
        let id = |s| PlanetId::parse(s).unwrap();
        let mut snap = Snapshot::default();
        snap.planets.insert("2-223".into(), json!({"id": "2-223"}));
        snap.planet_attrs.insert("2-223".into(), {
            let mut a = [0u64; 16];
            (a[P_MINE], a[P_REFINE]) = (1_358_696, 1_358_700);
            a
        });
        assert!(snap.clear_clock(&id("2-223"), TaskType::Mine));
        assert_eq!((snap.planet_attrs["2-223"][P_MINE], snap.planet_attrs["2-223"][P_REFINE]), (0, 1_358_700));
        assert!(!snap.clear_clock(&id("2-223"), TaskType::Mine), "twice is no change");
        assert!(!snap.clear_clock(&id("2-999"), TaskType::Mine), "never invents a planet");
        assert!(!snap.clear_clock(&id("2-223"), TaskType::Build), "build clocks live on the struct");
    }

    #[test]
    fn guild_rows_adapt_to_the_lcd_shapes_the_snapshot_speaks() {
        // Verbatim from live `/api/objects?ids=` rows (2026-09-04).
        let planet = json!({"id": "2-22432", "max_ore": 5, "owner": "1-195",
            "map": "{\"air\": [\"\", \"\", \"\", \"\"], \"land\": [\"5-236182\", \"5-192030\", \"\", \"\"], \"space\": [\"5-232859\", \"5-205581\", \"\", \"\"], \"water\": [\"\", \"5-237384\", \"\", \"\"]}",
            "space_slots": 4, "status": "active", "name": "Oymop Major"});
        let p = adapt_row(&planet);
        assert_eq!(p["maxOre"], json!(5));
        assert_eq!(p["spaceSlots"], json!(4));
        assert_eq!(p["land"][1], json!("5-192030"));
        assert_eq!(p["air"].as_array().unwrap().len(), 4);
        assert!(p.get("map").is_none(), "map is expanded, not carried");
        let fleet = json!({"id": "9-195", "owner": "1-195", "map": "{\"air\": [\"5-200230\"], \"land\": [], \"space\": [], \"water\": []}",
            "location_type": "planet", "location_id": "2-22432", "status": "onStation", "command_struct": "5-203656"});
        let f = adapt_row(&fleet);
        assert_eq!(f["commandStruct"], json!("5-203656"));
        assert_eq!(f["locationId"], json!("2-22432"));
        assert_eq!(f["status"], json!("onStation"));
        let player = json!({"id": "1-195", "guild_id": "0-1", "planet_id": "2-22432", "fleet_id": "9-195", "primary_address": "structs1f9h"});
        let pl = adapt_row(&player);
        assert_eq!((pl["guildId"].as_str(), pl["planetId"].as_str(), pl["fleetId"].as_str()), (Some("0-1"), Some("2-22432"), Some("9-195")));
    }

    #[test]
    fn struct_rows_drop_destroyed_and_attribute_rows_become_attribute_ids() {
        let structs = vec![
            json!({"id": "5-1", "type": 14, "owner": "1-1", "location_type": "planet", "location_id": "2-1", "operating_ambit": "land", "slot": 1, "is_destroyed": false}),
            json!({"id": "5-2", "type": 1, "owner": "1-1", "location_type": "fleet", "location_id": "9-1", "operating_ambit": "space", "slot": 0, "is_destroyed": true}),
        ];
        let rows = adapt_struct_rows(&structs);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["locationType"], json!("planet"));
        assert_eq!(rows[0]["operatingAmbit"], json!("land"));
        let attrs = vec![
            json!({"object_id": "5-1", "attribute_type": "status", "val": "7"}),
            json!({"object_id": "5-1", "attribute_type": "blockStartBuild", "val": 2455000}),
            json!({"object_id": "5-1", "attribute_type": "somethingNew", "val": 1}),
            json!({"object_id": "", "attribute_type": "status", "val": 1}),
        ];
        let a = adapt_attribute_rows(&attrs, &STRUCT_ATTRS);
        assert_eq!(a.len(), 2);
        assert_eq!(a[0]["attributeId"], json!("1-5-1"));
        assert_eq!(a[1]["attributeId"], json!("2-5-1"));
        // …and the snapshot reads them exactly like LCD attribute rows.
        let snap = Snapshot::from_pages(&rows, &a, &[], &[], &[], &[], &[]);
        assert_eq!(snap.struct_status("5-1"), 7);
        assert_eq!(snap.struct_attr("5-1", "blockStartBuild"), Some(2455000));
        assert!(!snap.struct_exists("5-2"));
    }

    #[test]
    fn attribute_rows_key_on_the_id_prefix_when_the_name_is_missing() {
        // Verbatim shape of the indexer's unnamed ore-clock rows (2026-09-04).
        let rows = vec![
            json!({"id": "12-2-27264", "object_id": "2-27264", "object_type": "planet", "attribute_type": null, "val": 2469533}),
            json!({"id": "13-2-27264", "object_id": "2-27264", "object_type": "planet", "val": 2469000}),
            json!({"id": "0-2-27264", "object_id": "2-27264", "attribute_type": "planetaryShield", "val": "225"}),
            json!({"id": "99-2-27264", "object_id": "2-27264", "val": 1}),
            json!({"object_id": "2-1", "attribute_type": "planetaryShield", "val": 5}),
        ];
        let a = adapt_attribute_rows(&rows, &PLANET_ATTRS);
        let ids: Vec<&str> = a.iter().map(|r| r["attributeId"].as_str().unwrap()).collect();
        assert_eq!(ids, vec!["12-2-27264", "13-2-27264", "0-2-27264", "99-2-27264", "0-2-1"]);
        let snap = Snapshot::from_pages(&[], &[], &a, &[], &[], &[json!({"id": "2-27264"})], &[]);
        assert_eq!(snap.planet_attr("2-27264", "blockStartOreMine"), Some(2469533));
        assert_eq!(snap.planet_attr("2-27264", "blockStartOreRefine"), Some(2469000));
        // An index the store has no slot for is dropped by from_pages (99 ≥ 16),
        // exactly as an LCD row with that id would be.
        assert!(snap.planet_attrs.get("2-27264").unwrap().iter().all(|v| *v < 2_500_000));
        // typeCount rows carry a SUB index (`6-1-100-1` on the LCD, same on the
        // guild): the id passes through untouched and from_pages skips it, so
        // the two sources agree instead of the guild path inventing a
        // per-player typeCount from the name.
        let tc = adapt_attribute_rows(&[json!({"id": "6-1-1386-1", "object_id": "1-1386", "sub_index": 1, "attribute_type": "typeCount", "val": 1})], &STRUCT_ATTRS);
        assert_eq!(tc[0]["attributeId"], json!("6-1-1386-1"));
        let s2 = Snapshot::from_pages(&[], &tc, &[], &[], &[], &[], &[]);
        assert!(s2.struct_attrs.get("1-1386").is_none());
    }

    #[test]
    fn ore_clock_start_frames_set_the_planet_clocks() {
        let mut snap = Snapshot::from_pages(&[], &[], &[], &[], &[], &[json!({"id": "2-28137"})], &[]);
        snap.min_height = 2_469_000;
        // Verbatim planet_activity rows (2026-09-04): detail carries block + planet_id.
        assert_eq!(snap.apply("struct_block_ore_mine_start", "structs.planet.2-28137.1-9", &json!({"block": 2469864, "planet_id": "2-28137", "block_height": 2469864})), Applied::Changed);
        assert_eq!(snap.apply("struct_block_ore_refine_start", "structs.planet.2-28137.1-9", &json!({"block": 2469870, "planet_id": "2-28137", "block_height": 2469870})), Applied::Changed);
        assert_eq!(snap.planet_attr("2-28137", "blockStartOreMine"), Some(2469864));
        assert_eq!(snap.planet_attr("2-28137", "blockStartOreRefine"), Some(2469870));
        assert_eq!(snap.apply("struct_block_ore_mine_start", "s", &json!({"block": 2469864, "planet_id": "2-28137"})), Applied::NoChange);
        assert_eq!(snap.apply("struct_block_ore_mine_start", "s", &json!({"block": 1})), Applied::Ignored);
    }

    #[test]
    fn a_shrunken_snapshot_is_refused() {
        assert!(snapshot_plausible(None, (10, 1, 1)).is_ok(), "first snapshot: nothing to compare");
        assert!(snapshot_plausible(Some((51_000, 2_700, 16_000)), (50_100, 2_690, 16_010)).is_ok());
        let e = snapshot_plausible(Some((51_000, 2_700, 16_000)), (1_000, 2_700, 16_000)).unwrap_err();
        assert!(e.contains("1000 structs"), "{e}");
        assert!(snapshot_plausible(Some((50, 5, 5)), (10, 5, 5)).is_ok(), "tiny previous stores don't gate");
    }

    #[test]
    fn page_walks_end_on_a_short_page_not_the_requested_limit() {
        use crate::mcp::guild_api::page_walk_continues;
        // Server clamped us to 1,000: page 1 has 1,000 → continue; 1,000 again → continue; 412 → stop.
        assert!(page_walk_continues(1000, 1000));
        assert!(!page_walk_continues(1000, 412));
        assert!(!page_walk_continues(0, 0), "an empty first page is the end");
        assert!(!page_walk_continues(1000, 0));
    }
}
