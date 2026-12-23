//! Record hooks (r24 B10): facts the GRASS record cannot rebuild later.
//!
//! **Hours erased.** A planet's ore clock (`blockStartOreMine` /
//! `blockStartOreRefine`) runs while at least one rig of its kind is online.
//! When the LAST online rig goes offline or is destroyed, the chain leaves the
//! clock where it was and the next rig to come online re-anchors it at its own
//! height (`mirror::transition::go_offline` / `go_online`): the age the clock
//! had built is gone. That age, read from the snapshot at the moment the
//! frame arrives, is the hours erased. A second rig still online erases
//! nothing; work that could not have landed (a mined-out planet, a refinery
//! with no ore) erases nothing either, and a raid's pause stops the count at
//! the raider's arrival (`shift_ore_clock_for_raid`).
//!
//! Each erasure carries its cause: someone's fire (the attack frame that
//! destroyed the rig names the attacker; the two frames may come in either
//! order) or the owner's own act (a rig taken offline, or destroyed with no
//! shot behind it, as an explore does). It is written through the rollup's
//! hooks (`rollup::note_hook` / `note_pair_hook`) in BLOCKS, and as one
//! `hours_erased` telemetry row with its words when it touches us.
//!
//! **Hulls rebuilt.** A struct destroyed by fire is owed to its owner; the
//! next struct of the same type that owner completes is one hull rebuilt
//! (`hulls_rebuilt`, which `viz_record` reads).
//!
//! Hours are shown at the app's measured block time, wearing `~` (§4 risk 7):
//! the boards' 5.9 s and the chain's real pace differ.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::perception::status;

/// How long an attack frame's kill waits for its status frame.
pub const KILL_KEEP_MS: f64 = 300_000.0;
/// How long a destruction waits for the attack frame that caused it before
/// it is the owner's own act.
pub const PARK_MS: f64 = 30_000.0;
/// The telemetry component each erasure that touches us is written under.
pub const COMPONENT: &str = "hours_erased";

/// Rollup metrics (values in blocks). On the owner of the rig:
pub const BY_FIRE: &str = "erased_blocks_by_fire";
pub const OWN_ACT: &str = "erased_blocks_own_act";
/// On the attacker whose fire erased them:
pub const DEALT: &str = "erased_blocks_dealt";
/// On our raider, and pair-keyed to the defender's guild: hours a defender
/// erased by his own act while our raid was on his planet.
pub const THEIR_OWN_ACT: &str = "erased_blocks_their_own_act";
/// A hull destroyed by fire, built again by its owner.
pub const HULLS_REBUILT: &str = "hulls_rebuilt";

/// The ore work a rig does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Work {
    Mine,
    Refine,
}

impl Work {
    pub fn word(self) -> &'static str {
        match self {
            Work::Mine => "mining",
            Work::Refine => "refining",
        }
    }
    fn clock(self) -> &'static str {
        match self {
            Work::Mine => "blockStartOreMine",
            Work::Refine => "blockStartOreRefine",
        }
    }
}

/// Why a rig's work stopped.
#[derive(Clone, Debug, PartialEq)]
pub enum Cause {
    Fire { attacker: String },
    OwnAct,
}

/// One rig's work stopping: the chain's facts at that frame.
#[derive(Clone, Debug, PartialEq)]
pub struct Stop {
    pub struct_id: String,
    pub type_name: String,
    pub owner: String,
    pub planet: String,
    pub work: Work,
    /// The height of the frame that stopped it.
    pub at: u64,
    /// The planet's clock for this work.
    pub anchor: u64,
    /// `blockRaiderArrived` (0 = no raid).
    pub raider_arrived: u64,
    /// Other rigs of this work still online on the planet.
    pub others_online: u64,
    /// Whether the work could have landed at all (buried ore to mine, stored
    /// ore to refine). Unknown counts as yes.
    pub could_land: bool,
    pub destroyed: bool,
    /// The height the clock would have been ripe at Harvest's bar, if known.
    pub ripe_at: Option<u64>,
}

/// Blocks of work a stop erased. Pure: only the last online rig erases, and
/// a raid's pause stops the count at the raider's arrival.
pub fn erased_blocks(anchor: u64, at: u64, raider_arrived: u64, others_online: u64, could_land: bool) -> u64 {
    if others_online > 0 || !could_land || anchor == 0 {
        return 0;
    }
    let end = if raider_arrived > 0 { at.min(raider_arrived.max(anchor)) } else { at };
    end.saturating_sub(anchor)
}

impl Stop {
    pub fn erased(&self) -> u64 {
        erased_blocks(self.anchor, self.at, self.raider_arrived, self.others_online, self.could_land)
    }
    /// Blocks the clock still needed to be ripe (`None` = unknown or ripe).
    pub fn short_of_ripe(&self) -> Option<u64> {
        let end = self.anchor + self.erased();
        self.ripe_at.filter(|r| *r > end).map(|r| r - end)
    }
}

/// The app's measured block time (ms).
pub fn block_ms() -> f64 {
    crate::chain_clock::block_ms()
}

/// `~11 h 49 m` for `blocks` at `block_ms`. Always wears `~`: it is the
/// block count at a measured pace, not a clock reading.
pub fn duration_words(blocks: u64, block_ms: f64) -> String {
    let mins = (blocks as f64 * block_ms / 60_000.0).round() as u64;
    let (h, m) = (mins / 60, mins % 60);
    if h == 0 {
        format!("~{m} m")
    } else {
        format!("~{h} h {m} m")
    }
}

/// What the hooks remember between frames. Pure methods; one instance
/// behind a lock.
#[derive(Default)]
pub struct Book {
    /// A rig destroyed by a shot: struct → (attacker, when).
    kills: HashMap<String, (String, f64)>,
    /// A rig destroyed with no attack frame heard yet: struct → (stop, when).
    parked: HashMap<String, (Stop, f64)>,
    /// (owner, struct type id) → hulls lost to fire, not yet built again.
    owed: HashMap<(String, String), u32>,
}

/// Cap on each map: a burst of galaxy-wide combat never grows it unbounded.
const CAP: usize = 20_000;

impl Book {
    /// A shot destroyed `struct_id`. Resolves a parked destruction, or waits
    /// for its status frame. A hull lost to another player's fire is owed.
    pub fn on_kill(&mut self, struct_id: &str, attacker: &str, owner: &str, type_id: Option<&str>, rig: bool, t_ms: f64) -> Option<(Stop, Cause)> {
        let fire = !attacker.is_empty() && attacker != owner;
        if let (true, Some(ty)) = (fire, type_id) {
            if self.owed.len() < CAP || self.owed.contains_key(&(owner.to_string(), ty.to_string())) {
                *self.owed.entry((owner.to_string(), ty.to_string())).or_insert(0) += 1;
            }
        }
        if let Some((stop, _)) = self.parked.remove(struct_id) {
            PARKED.store(self.parked.len(), Ordering::Relaxed);
            let cause = if fire { Cause::Fire { attacker: attacker.to_string() } } else { Cause::OwnAct };
            return Some((stop, cause));
        }
        if rig && self.kills.len() < CAP {
            self.kills.insert(struct_id.to_string(), (attacker.to_string(), t_ms));
        }
        None
    }

    /// A rig went offline or was destroyed. An offline rig is its owner's
    /// act now; a destroyed one takes the shot that killed it, or waits for
    /// it.
    pub fn on_stop(&mut self, stop: Stop, t_ms: f64) -> Option<(Stop, Cause)> {
        if !stop.destroyed {
            return Some((stop, Cause::OwnAct));
        }
        if let Some((attacker, _)) = self.kills.remove(&stop.struct_id) {
            let cause = if attacker.is_empty() || attacker == stop.owner { Cause::OwnAct } else { Cause::Fire { attacker } };
            return Some((stop, cause));
        }
        if self.parked.len() < CAP {
            self.parked.insert(stop.struct_id.clone(), (stop, t_ms));
            PARKED.store(self.parked.len(), Ordering::Relaxed);
            None
        } else {
            Some((stop, Cause::OwnAct))
        }
    }

    /// `owner` completed a struct of `type_id`: a hull rebuilt when one was
    /// owed.
    pub fn on_built(&mut self, owner: &str, type_id: &str) -> bool {
        let key = (owner.to_string(), type_id.to_string());
        match self.owed.get_mut(&key) {
            Some(n) if *n > 0 => {
                *n -= 1;
                if *n == 0 {
                    self.owed.remove(&key);
                }
                true
            }
            _ => false,
        }
    }

    /// Destructions no shot claimed within [`PARK_MS`] are their owner's own
    /// act; kills no status frame claimed are let go.
    pub fn flush(&mut self, now_ms: f64) -> Vec<(Stop, Cause)> {
        self.kills.retain(|_, (_, t)| now_ms - *t <= KILL_KEEP_MS);
        let due: Vec<String> = self.parked.iter().filter(|(_, (_, t))| now_ms - *t > PARK_MS).map(|(k, _)| k.clone()).collect();
        let out = due.into_iter().filter_map(|k| self.parked.remove(&k)).map(|(s, _)| (s, Cause::OwnAct)).collect();
        PARKED.store(self.parked.len(), Ordering::Relaxed);
        out
    }
}

static BOOK: LazyLock<Mutex<Book>> = LazyLock::new(|| Mutex::new(Book::default()));
/// How many destructions are parked: the per-frame flush is skipped at 0.
static PARKED: AtomicUsize = AtomicUsize::new(0);

fn sv(d: &Value, k: &str) -> Option<String> {
    d.get(k).and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from)
}

fn u(d: &Value, k: &str) -> Option<u64> {
    crate::mcp::types::numeric_u64(d.get(k))
}

/// A struct type's name and the ore work it does.
struct TypeInfo {
    name: String,
    mine: u64,
    refine: u64,
}

fn type_info(type_id: &str) -> Option<TypeInfo> {
    let id: u64 = type_id.parse().ok()?;
    let gs = crate::game_state::GAME_STATE.read().ok()?;
    gs.struct_types.values().find(|t| t.id == id).map(|t| TypeInfo { name: t.name.clone(), mine: t.ore_mining_difficulty, refine: t.ore_refining_difficulty })
}

fn type_of(sid: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| s.struct_row(sid).map(|r| r.type_id.clone())).flatten()
}

fn is_rig(type_id: &str) -> bool {
    type_info(type_id).is_some_and(|t| t.mine > 0 || t.refine > 0)
}

/// One GRASS frame. Cheap unless it is a destruction, a rig going offline,
/// or a build completing.
pub fn on_grass(event: &crate::mcp::event_buffer::GameEvent) {
    match event.category.as_str() {
        "struct_attack" => on_attack(&event.detail),
        "struct_status" => on_status(&event.detail),
        _ => {}
    }
    if PARKED.load(Ordering::Relaxed) > 0 {
        let due = BOOK.lock().unwrap_or_else(|p| p.into_inner()).flush(now_millis());
        for (stop, cause) in due {
            record(&stop, &cause, now_millis());
        }
    }
}

fn on_attack(d: &Value) {
    let attacker = sv(d, "attackerPlayerId").unwrap_or_default();
    for shot in d.get("eventAttackShotDetail").and_then(|s| s.as_array()).into_iter().flatten() {
        let destroyed = match shot.get("targetDestroyed") {
            Some(Value::Bool(b)) => *b,
            Some(Value::String(s)) => s == "true",
            _ => false,
        };
        let Some(target) = sv(shot, "targetStructId").filter(|_| destroyed) else { continue };
        let owner = sv(shot, "targetPlayerId").unwrap_or_default();
        let type_id = type_of(&target);
        let rig = type_id.as_deref().is_some_and(is_rig);
        let resolved = BOOK.lock().unwrap_or_else(|p| p.into_inner()).on_kill(&target, &attacker, &owner, type_id.as_deref(), rig, now_millis());
        if let Some((stop, cause)) = resolved {
            record(&stop, &cause, now_millis());
        }
    }
}

fn on_status(d: &Value) {
    let (Some(sid), Some(new), Some(old)) = (sv(d, "struct_id"), u(d, "status"), u(d, "status_old")) else { return };
    let went_offline = old & status::ONLINE != 0 && new & status::ONLINE == 0;
    let built = old & status::BUILT == 0 && new & status::BUILT != 0 && new & status::DESTROYED == 0;
    if !went_offline && !built {
        return;
    }
    let Some(type_id) = type_of(&sid) else { return };
    let owner = sv(d, "player_id")
        .or_else(|| crate::mcp::perception::with_snapshot(|s| s.struct_row(&sid).map(|r| r.owner.clone())).flatten())
        .unwrap_or_default();
    if built {
        if !owner.is_empty() && BOOK.lock().unwrap_or_else(|p| p.into_inner()).on_built(&owner, &type_id) {
            note_rebuilt(&owner);
        }
        return;
    }
    let Some(info) = type_info(&type_id) else { return };
    for (work, range) in [(Work::Mine, info.mine), (Work::Refine, info.refine)] {
        if range == 0 {
            continue;
        }
        let Some(stop) = stop_of(d, &sid, &type_id, &info.name, &owner, work, range, new & status::DESTROYED != 0) else { continue };
        let resolved = BOOK.lock().unwrap_or_else(|p| p.into_inner()).on_stop(stop, now_millis());
        if let Some((stop, cause)) = resolved {
            record(&stop, &cause, now_millis());
        }
    }
}

/// The chain's facts for a rig stopping, from the snapshot (which has
/// already folded this frame: the planet's clock is untouched by an
/// offline, and the rig itself no longer counts as online).
#[allow(clippy::too_many_arguments)]
fn stop_of(d: &Value, sid: &str, type_id: &str, type_name: &str, owner: &str, work: Work, range: u64, destroyed: bool) -> Option<Stop> {
    let aims = crate::mcp::auto_harvest::get().aims();
    let target = if work == Work::Mine { aims.0 } else { aims.1 };
    crate::mcp::perception::with_snapshot(|s| {
        let planet = sv(d, "planet_id").or_else(|| s.struct_row(sid).filter(|r| r.location_type == "planet").map(|r| r.location_id.clone()))?;
        let anchor = s.planet_attr(&planet, work.clock())?;
        let at = u(d, "block_height").filter(|h| *h > 0).unwrap_or(s.height);
        let does_work = |ty: &str| ty == type_id || type_info(ty).is_some_and(|t| if work == Work::Mine { t.mine > 0 } else { t.refine > 0 });
        let others_online = s
            .player_struct_ids(owner)
            .iter()
            .filter(|o| o.as_str() != sid)
            .filter(|o| s.struct_row(o).is_some_and(|r| r.location_id == planet && does_work(&r.type_id)))
            .filter(|o| {
                let st = s.struct_status(o);
                st & status::ONLINE != 0 && st & status::DESTROYED == 0
            })
            .count() as u64;
        let raider_arrived = s.planet_attr(&planet, "blockRaiderArrived").unwrap_or(0);
        let could_land = match work {
            Work::Mine => s.grid_attr(&planet, "ore").is_none_or(|o| o > 0),
            Work::Refine => s.grid_attr(owner, "ore").is_none_or(|o| o > 0),
        };
        Some(Stop {
            struct_id: sid.to_string(),
            type_name: type_name.to_string(),
            owner: owner.to_string(),
            planet,
            work,
            at,
            anchor,
            raider_arrived,
            others_online,
            could_land,
            destroyed,
            ripe_at: crate::mirror::rules::ready_height(anchor, range, target),
        })
    })
    .flatten()
}

fn guild_of(p: &str) -> Option<String> {
    let lk = crate::mcp::rollup::Lookups::live();
    (lk.guild_of)(p)
}

fn team(p: &str) -> bool {
    crate::mcp::virtual_players::is_team_player(p)
}

/// Our player raiding `planet` right now (a fleet of ours there while the
/// raid clock runs), if any.
fn our_raider_at(planet: &str, defender: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| {
        if s.planet_attr(planet, "blockRaiderArrived").unwrap_or(0) == 0 {
            return None;
        }
        s.fleets_at(planet).iter().find_map(|f| {
            let o = s.fleet_row(f).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).unwrap_or_default();
            (!o.is_empty() && o != defender && team(o)).then(|| o.to_string())
        })
    })
    .flatten()
}

/// The words of one erasure: `Ore Extractor 5-9033 at 2-4410 · ~10 h 34 m
/// of mining erased · Kestrin's fire`.
pub fn words(stop: &Stop, cause: &Cause, block_ms: f64, name: impl Fn(&str) -> String) -> String {
    let why = match cause {
        Cause::Fire { attacker } => format!("{}'s fire", name(attacker)),
        Cause::OwnAct => "own act".to_string(),
    };
    format!(
        "{} {} at {} · {} of {} erased · {why}",
        stop.type_name,
        stop.struct_id,
        stop.planet,
        duration_words(stop.erased(), block_ms),
        stop.work.word()
    )
}

/// Write one erasure: the rollup's hook rows (blocks) and, when it touches
/// us, its telemetry row.
fn record(stop: &Stop, cause: &Cause, t_ms: f64) {
    let blocks = stop.erased();
    if blocks == 0 {
        return;
    }
    let amount = blocks as f64;
    let g_owner = guild_of(&stop.owner);
    let ours_owner = team(&stop.owner);
    let note = |owner: &str, metric: &str| crate::mcp::rollup::note_hook(owner, metric, amount, t_ms);
    let pair = |ours: &str, theirs: Option<&String>, metric: &str| {
        crate::mcp::rollup::note_pair_hook(ours, theirs.map(String::as_str).unwrap_or("noGuild"), metric, amount, t_ms)
    };
    let victim_metric = match cause {
        Cause::Fire { .. } => BY_FIRE,
        Cause::OwnAct => OWN_ACT,
    };
    if ours_owner {
        note(&stop.owner, victim_metric);
    }
    if let Some(g) = &g_owner {
        note(&crate::mcp::rollup::guild_key(g), victim_metric);
    }
    note(crate::mcp::rollup::GALAXY, victim_metric);
    let mut raider = None;
    let mut touches_us = ours_owner;
    match cause {
        Cause::Fire { attacker } => {
            let g_att = guild_of(attacker);
            if team(attacker) {
                touches_us = true;
                note(attacker, DEALT);
                if let Some(g) = &g_att {
                    pair(g, g_owner.as_ref(), DEALT);
                }
            }
            if let Some(g) = &g_att {
                note(&crate::mcp::rollup::guild_key(g), DEALT);
            }
            if let (true, Some(g)) = (ours_owner, &g_owner) {
                pair(g, g_att.as_ref(), BY_FIRE);
            }
        }
        Cause::OwnAct if !ours_owner => {
            if let Some(r) = our_raider_at(&stop.planet, &stop.owner) {
                touches_us = true;
                note(&r, THEIR_OWN_ACT);
                if let Some(g) = guild_of(&r) {
                    pair(&g, g_owner.as_ref(), THEIR_OWN_ACT);
                }
                raider = Some(r);
            }
        }
        Cause::OwnAct => {}
    }
    if !touches_us {
        return;
    }
    let bms = block_ms();
    let w = words(stop, cause, bms, crate::mcp::feed::name_of);
    crate::mcp::telemetry::tlog_kv(
        COMPONENT,
        crate::mcp::telemetry::Sev::Info,
        &w,
        json!({
            "struct_id": stop.struct_id, "type": stop.type_name, "owner": stop.owner, "planet": stop.planet,
            "work": stop.work.word(), "anchor": stop.anchor, "at": stop.at, "blocks": blocks,
            "block_ms": bms, "hours": duration_words(blocks, bms), "short_of_ripe_blocks": stop.short_of_ripe(),
            "destroyed": stop.destroyed,
            "cause": match cause { Cause::Fire { .. } => "fire", Cause::OwnAct => "own_act" },
            "attacker": match cause { Cause::Fire { attacker } => Some(attacker.as_str()), Cause::OwnAct => None },
            "raider": raider, "owner_guild": g_owner,
        }),
    );
}

fn note_rebuilt(owner: &str) {
    let t = now_millis();
    if team(owner) {
        crate::mcp::rollup::note_hook(owner, HULLS_REBUILT, 1.0, t);
    }
    if let Some(g) = guild_of(owner) {
        crate::mcp::rollup::note_hook(&crate::mcp::rollup::guild_key(&g), HULLS_REBUILT, 1.0, t);
    }
    crate::mcp::rollup::note_hook(crate::mcp::rollup::GALAXY, HULLS_REBUILT, 1.0, t);
}

/// The erasures that touched us in the last `window_ms`, newest first
/// (`{ts_ms, message, kv}`): the stories behind the rollup's sums.
/// Blocking (SQLite).
#[allow(dead_code)] // read by Phase 5/6 (Industry's heartbeat, the Record and History)
pub fn erasures(window_ms: f64) -> Result<Vec<Value>, String> {
    let mut rows = crate::mcp::telemetry::query_events(&crate::mcp::telemetry::EventFilter {
        component: Some(COMPONENT.into()),
        severity_min: None,
        since_ms: Some(now_millis() - window_ms),
        limit: 1000,
    })?;
    rows.iter_mut().for_each(at_its_own_pace);
    Ok(rows)
}

/// A row's hours, by when its own blocks ran: until 2026-12-23 every row was
/// written at 5.28 s a block, whatever the chain was doing. Pure but for the clock.
fn at_its_own_pace(row: &mut Value) {
    let Some(kv) = row.get_mut("kv").and_then(|k| k.as_object_mut()) else { return };
    let n = |k: &str| kv.get(k).and_then(|v| v.as_u64()).filter(|v| *v > 0);
    let (Some(at), Some(blocks)) = (n("at"), n("blocks")) else { return };
    let ms = crate::chain_clock::ms_since(at.saturating_sub(blocks), at) / blocks as f64;
    kv.insert("block_ms".into(), json!(ms));
    kv.insert("hours".into(), json!(duration_words(blocks, ms)));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Vesk's Extractor 5-9033 on 2-4410, its clock anchored at 2,391,998,
    /// destroyed by Kestrin's Battleship at 2,399,208 (CANON r6, Nov 18).
    fn extractor(others_online: u64) -> Stop {
        Stop {
            struct_id: "5-9033".into(),
            type_name: "Ore Extractor".into(),
            owner: "1-195".into(),
            planet: "2-4410".into(),
            work: Work::Mine,
            at: 2_399_208,
            anchor: 2_391_998,
            raider_arrived: 0,
            others_online,
            could_land: true,
            destroyed: true,
            ripe_at: None,
        }
    }

    #[test]
    fn a_recorded_loss_reads_by_when_its_blocks_ran() {
        let read = |at: u64| {
            let mut r = json!({ "kv": { "at": at, "blocks": 7_210, "block_ms": 5_280.0, "hours": "~10 h 34 m" } });
            at_its_own_pace(&mut r);
            r["kv"]["hours"].as_str().unwrap().to_string()
        };
        assert!(read(4_700_000).starts_with("~3 h"), "{}", read(4_700_000));
        assert!(read(3_970_000).starts_with("~10 h"), "{}", read(3_970_000));
        let mut bare = json!({ "kv": { "blocks": 5 } });
        at_its_own_pace(&mut bare);
        assert_eq!(bare, json!({ "kv": { "blocks": 5 } }), "a row that does not say when is left alone");
    }

    #[test]
    fn the_last_online_rig_destroyed_erases_its_clocks_age() {
        let s = extractor(0);
        assert_eq!(s.erased(), 7_210);
        assert_eq!(duration_words(7_210, 5_900.0), "~11 h 49 m", "the boards' 5.9 s");
        assert_eq!(duration_words(7_210, 5_280.0), "~10 h 34 m", "the pace of that day");
        assert!(duration_words(7_210, block_ms()).starts_with('~'));
        assert_eq!(
            words(&s, &Cause::Fire { attacker: "1-9".into() }, 5_900.0, |_| "Kestrin".into()),
            "Ore Extractor 5-9033 at 2-4410 · ~11 h 49 m of mining erased · Kestrin's fire"
        );
    }

    #[test]
    fn a_second_online_rig_means_nothing_is_erased() {
        assert_eq!(extractor(1).erased(), 0);
        assert_eq!(erased_blocks(2_391_998, 2_399_208, 0, 2, true), 0);
    }

    #[test]
    fn work_that_could_not_land_and_a_raids_pause_are_not_erased_hours() {
        let mut s = extractor(0);
        s.could_land = false;
        assert_eq!(s.erased(), 0, "a mined-out planet's clock bought nothing");
        // Halcyon's Refinery 5-33142, taken offline at 375 during Tollan-3's
        // raid (raider arrived 361): the clock was paused from the arrival.
        assert_eq!(erased_blocks(1_000, 1_375, 1_361, 0, true), 361);
        assert_eq!(erased_blocks(1_000, 1_375, 900, 0, true), 0, "a raider there before the clock started froze it at 0");
        assert_eq!(erased_blocks(0, 1_375, 0, 0, true), 0, "no clock, nothing to erase");
    }

    #[test]
    fn short_of_ripe_is_what_the_clock_still_needed() {
        let mut s = extractor(0);
        s.ripe_at = Some(2_399_208 + 427);
        assert_eq!(s.short_of_ripe(), Some(427));
        s.ripe_at = Some(2_399_000);
        assert_eq!(s.short_of_ripe(), None, "already ripe");
    }

    #[test]
    fn a_kill_names_the_fire_in_either_order() {
        let mut b = Book::default();
        // The status frame first: parked until the shot arrives.
        assert_eq!(b.on_stop(extractor(0), 0.0), None);
        let (s, c) = b.on_kill("5-9033", "1-9", "1-195", Some("14"), true, 1_000.0).expect("the shot resolves it");
        assert_eq!((s.erased(), c), (7_210, Cause::Fire { attacker: "1-9".into() }));
        // The shot first: remembered until the status frame.
        let mut b = Book::default();
        assert_eq!(b.on_kill("5-9033", "1-9", "1-195", Some("14"), true, 0.0), None);
        assert_eq!(b.on_stop(extractor(0), 500.0).map(|x| x.1), Some(Cause::Fire { attacker: "1-9".into() }));
    }

    #[test]
    fn offline_or_an_unclaimed_destruction_is_the_owners_own_act() {
        let mut b = Book::default();
        let mut off = extractor(0);
        off.destroyed = false;
        assert_eq!(b.on_stop(off, 0.0).map(|x| x.1), Some(Cause::OwnAct), "taken offline: his own hand");
        assert_eq!(b.on_stop(extractor(0), 0.0), None);
        assert!(b.flush(PARK_MS - 1.0).is_empty(), "still waiting for a shot");
        let due = b.flush(PARK_MS + 1.0);
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].1, Cause::OwnAct, "no shot claimed it (an explore)");
        // A kill no status frame claims is let go.
        b.on_kill("5-1", "1-9", "1-195", Some("14"), true, 0.0);
        b.flush(KILL_KEEP_MS + 1.0);
        assert!(b.kills.is_empty());
    }

    #[test]
    fn a_hull_lost_to_fire_and_built_again_is_one_rebuilt() {
        let mut b = Book::default();
        // Vant-21's Command Ship (type 1) destroyed by Brask's fire.
        b.on_kill("5-700", "1-88", "1-271", Some("1"), false, 0.0);
        assert!(!b.on_built("1-271", "14"), "a different type is not that hull");
        assert!(!b.on_built("1-300", "1"), "nor another player's build");
        assert!(b.on_built("1-271", "1"), "the next Command Ship he completes");
        assert!(!b.on_built("1-271", "1"), "one loss, one rebuild");
        // His own act is not a loss to rebuild.
        b.on_kill("5-701", "1-271", "1-271", Some("1"), false, 0.0);
        assert!(!b.on_built("1-271", "1"));
    }
}
