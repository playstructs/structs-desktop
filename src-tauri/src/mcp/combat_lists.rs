//! Persistent target lists shared by both combat loops — the "who do we care
//! about" layer that outlives any single fight.
//!
//! Three ideas, one file (`combat_lists.json`):
//!
//! * **Grudges** — players we hold something against. `auto_response` appends
//!   one automatically on every confirmed attack and keeps a running tally
//!   (attacks, damage taken, structs lost, ore lost); the operator can also add
//!   a player who has never touched us, because "I want that one raided" is a
//!   perfectly good reason. `auto_raid` uses the accumulated weight to bias
//!   target selection, so retaliation happens on OUR schedule rather than
//!   inside the attacker's window.
//! * **Priority guilds** — a whole guild can be marked as fair game with a
//!   weight, without naming each member.
//! * **Allies / protected players** — a HARD veto in both loops. Our own guild
//!   is seeded here on first load and cannot be scored past: the chain does not
//!   stop you attacking guild-mates, so the restraint has to live here.
//!
//! Why the data lives here rather than in the policy store: policies are flat
//! `{enabled, config}` blobs edited as whole JSON, whereas these are lists the
//! Team Ops WAR page mutates one row at a time.

use serde::{Deserialize, Serialize};
use std::sync::{LazyLock, RwLock};

use crate::hasher::types::now_millis;

const FILENAME: &str = "combat_lists.json";

/// Auto-recorded grudges lapse after 30 days of quiet. Manual ones never do
/// unless the operator sets an expiry — an explicit choice shouldn't evaporate.
pub const AUTO_GRUDGE_TTL_MS: f64 = 30.0 * 24.0 * 60.0 * 60.0 * 1000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GrudgeSource {
    /// Written by `auto_response` when it confirmed an attack on us.
    #[default]
    Auto,
    /// Added by the operator through the WAR page or `structs_doctrine lists`.
    Manual,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Grudge {
    pub player_id: String,
    /// Resolved display name, cached so the UI doesn't re-lookup every render.
    #[serde(default)]
    pub label: Option<String>,
    /// Their guild, cached for the ally veto and guild weighting.
    #[serde(default)]
    pub guild_id: Option<String>,
    #[serde(default)]
    pub source: GrudgeSource,
    /// Operator-tunable priority multiplier. 1.0 is neutral.
    #[serde(default = "one")]
    pub weight: f64,
    /// Free-text reason, shown in the UI (e.g. "killed CMD 5-1958 twice").
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub attacks: u32,
    #[serde(default)]
    pub damage_taken: u64,
    #[serde(default)]
    pub structs_lost: u32,
    #[serde(default)]
    pub ore_lost: f64,
    #[serde(default)]
    pub first_seen_ms: f64,
    #[serde(default)]
    pub last_seen_ms: f64,
    /// `None` = never expires.
    #[serde(default)]
    pub expires_ms: Option<f64>,
    /// Keep the record and its history, but stop acting on it.
    #[serde(default)]
    pub muted: bool,
}

fn one() -> f64 {
    1.0
}

impl Grudge {
    fn new(player_id: &str, source: GrudgeSource, now: f64) -> Self {
        Self {
            player_id: player_id.to_string(),
            label: None,
            guild_id: None,
            source,
            weight: 1.0,
            note: None,
            attacks: 0,
            damage_taken: 0,
            structs_lost: 0,
            ore_lost: 0.0,
            first_seen_ms: now,
            last_seen_ms: now,
            expires_ms: match source {
                GrudgeSource::Auto => Some(now + AUTO_GRUDGE_TTL_MS),
                GrudgeSource::Manual => None,
            },
            muted: false,
        }
    }

    pub fn is_expired(&self, now: f64) -> bool {
        self.expires_ms.map(|e| now >= e).unwrap_or(false)
    }

    /// How much this grudge should push a target up the raid ranking. Grows with
    /// demonstrated hostility but saturates — an attacker with 50 incidents
    /// shouldn't outrank a fat undefended pile by two orders of magnitude.
    pub fn heat(&self) -> f64 {
        if self.muted {
            return 0.0;
        }
        let incidents = (self.attacks as f64).min(20.0) / 20.0;
        let harm = ((self.structs_lost as f64) * 2.0 + self.ore_lost).min(50.0) / 50.0;
        self.weight * (0.35 + 0.4 * incidents + 0.25 * harm)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GuildWeight {
    pub guild_id: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default = "one")]
    pub weight: f64,
}

/// How an allied guild stands with us. Both are the same veto (Raid and
/// Patrol never pick their members); a Partner is the label the app keeps on
/// top of it (CANON r10/r11: Partner = allied-guild veto + an app label).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AllyKind {
    #[default]
    Ally,
    Partner,
}

impl AllyKind {
    pub fn word(self) -> &'static str {
        match self {
            AllyKind::Ally => "Ally",
            AllyKind::Partner => "Partner",
        }
    }

    /// `ally` / `partner` (any case).
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "ally" | "allies" | "allied" => Some(AllyKind::Ally),
            "partner" | "partners" => Some(AllyKind::Partner),
            _ => None,
        }
    }
}

/// One guild on the allied list: never picked by Raid or Patrol.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(from = "AllyOnFile")]
pub struct Ally {
    pub guild_id: String,
    pub kind: AllyKind,
    /// When it took this standing. Absent for an entry written before the
    /// app kept the date (never invented).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since_ms: Option<f64>,
}

/// An allied entry as files hold it: the bare guild id older builds wrote
/// (an Ally), or the full entry.
#[derive(Deserialize)]
#[serde(untagged)]
enum AllyOnFile {
    Id(String),
    Entry {
        guild_id: String,
        #[serde(default)]
        kind: AllyKind,
        #[serde(default)]
        since_ms: Option<f64>,
    },
}

impl From<AllyOnFile> for Ally {
    fn from(f: AllyOnFile) -> Self {
        match f {
            AllyOnFile::Id(guild_id) => Ally { guild_id, kind: AllyKind::Ally, since_ms: None },
            AllyOnFile::Entry { guild_id, kind, since_ms } => Ally { guild_id, kind, since_ms },
        }
    }
}

/// A guild set to Rival (r24 B7): Patrol hunts it first. Kept here for the
/// standing's display; the effect lives in Raid's `hunt_guilds`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RivalGuild {
    pub guild_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub since_ms: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CombatLists {
    #[serde(default)]
    pub grudges: Vec<Grudge>,
    #[serde(default)]
    pub priority_guilds: Vec<GuildWeight>,
    /// Guilds we will never attack: Allies and Partners. Seeded with our own
    /// guild. A file from before r24 holds bare ids; each reads as an Ally.
    #[serde(default)]
    pub allies: Vec<Ally>,
    /// Guilds set to Rival (Patrol hunts them first).
    #[serde(default)]
    pub rival_guilds: Vec<RivalGuild>,
    /// Individual players we will never attack, regardless of guild.
    #[serde(default)]
    pub protected_players: Vec<String>,
    /// Set once our own guild has been seeded into `allies`, so an operator who
    /// deliberately removes it doesn't get it re-added on every launch.
    #[serde(default)]
    pub own_guild_seeded: bool,
    /// Which counting rules the harm tallies were accumulated under. See
    /// [`TALLY_REV`].
    #[serde(default)]
    pub tally_rev: u32,
}

/// The reads raid scoring makes, on any set of lists (the live ones, or a
/// doctrine version's for a re-pick; r24 D5). `now` decides lapsed grudges.
impl CombatLists {
    /// Never a target: our own team, a Protected player, an Ally or Partner guild.
    pub fn vetoes(&self, player_id: &str, guild_id: Option<&str>) -> bool {
        if crate::mcp::virtual_players::is_team_player(player_id) {
            return true;
        }
        if self.protected_players.iter().any(|p| p == player_id) {
            return true;
        }
        match guild_id {
            // Ally or Partner alike: a Partner is the same veto.
            Some(g) if !g.is_empty() => self.allies.iter().any(|a| a.guild_id == g),
            _ => false,
        }
    }
    /// This player's grudge heat at `now` (0 when unknown, muted or lapsed).
    pub fn heat_at(&self, player_id: &str, now: f64) -> f64 {
        self.grudges.iter().find(|g| g.player_id == player_id && !g.is_expired(now)).map(|g| g.heat()).unwrap_or(0.0)
    }
    /// A Rival at `now`: an active grudge, not muted and not lapsed.
    pub fn rival_at(&self, player_id: &str, now: f64) -> bool {
        self.grudges.iter().any(|g| g.player_id == player_id && !g.muted && !g.is_expired(now))
    }
    /// A guild's standing priority weight (0 when none).
    pub fn weight_of(&self, guild_id: Option<&str>) -> f64 {
        guild_id.and_then(|gid| self.priority_guilds.iter().find(|p| p.guild_id == gid).map(|p| p.weight)).unwrap_or(0.0)
    }
}

/// Bumped when the harm tallies on file cannot be trusted. Rev 1: before it,
/// `auto_response` recorded the same attack again on EVERY scan — one volley
/// from seven weeks earlier had become 5,000 attacks and 4,200 lost structs,
/// saturating that player's heat and renewing the grudge forever.
const TALLY_REV: u32 = 1;

/// Reset tallies written under older counting rules. Who we hold something
/// against survives, as do the operator's weights, notes and mutes; only the
/// numbers nobody can vouch for go. A recorded attacker keeps the one attack
/// that put them on the list.
fn repair_tallies(l: &mut CombatLists) -> bool {
    if l.tally_rev >= TALLY_REV {
        return false;
    }
    for g in &mut l.grudges {
        g.attacks = g.attacks.min(1);
        g.damage_taken = 0;
        g.structs_lost = 0;
    }
    l.tally_rev = TALLY_REV;
    true
}

static LISTS: LazyLock<RwLock<CombatLists>> = LazyLock::new(|| {
    let mut lists = crate::mcp::config_store::load_config::<CombatLists>(FILENAME);
    // Not persisted here: the next mutation writes it, and a file that failed
    // to parse (loaded as defaults) must not be overwritten by merely reading.
    repair_tallies(&mut lists);
    RwLock::new(lists)
});

// Tests run in parallel threads and each wants its own lists: `set_for_test`
// installs a per-thread copy that `get` and `with_mut` use instead of the
// shared store (one test's reset can no longer race another's veto).
#[cfg(test)]
thread_local! {
    static TEST_LISTS: std::cell::RefCell<Option<CombatLists>> = const { std::cell::RefCell::new(None) };
}

pub fn get() -> CombatLists {
    #[cfg(test)]
    if let Some(l) = TEST_LISTS.with(|t| t.borrow().clone()) {
        return l;
    }
    LISTS.read().map(|l| l.clone()).unwrap_or_default()
}

fn persist(lists: &CombatLists) {
    crate::mcp::config_store::save_config(FILENAME, lists);
}

/// Mutate the lists under the write lock and persist the result.
fn with_mut<R>(f: impl FnOnce(&mut CombatLists) -> R) -> R {
    #[cfg(test)]
    {
        let local = TEST_LISTS.with(|t| t.borrow_mut().take());
        if let Some(mut l) = local {
            let out = f(&mut l);
            TEST_LISTS.with(|t| *t.borrow_mut() = Some(l));
            return out;
        }
    }
    let mut guard = LISTS.write().unwrap_or_else(|e| e.into_inner());
    let out = f(&mut guard);
    persist(&guard);
    out
}

/// Seed our own guild into `allies` the first time we know it. Idempotent, and
/// respects a later manual removal via the `own_guild_seeded` latch.
pub fn seed_own_guild(guild_id: &str) {
    if guild_id.is_empty() {
        return;
    }
    with_mut(|l| {
        if l.own_guild_seeded {
            return;
        }
        l.own_guild_seeded = true;
        if !l.allies.iter().any(|a| a.guild_id == guild_id) {
            l.allies.push(Ally { guild_id: guild_id.to_string(), kind: AllyKind::Ally, since_ms: Some(now_millis()) });
        }
    });
}

/// Replace the in-memory lists WITHOUT persisting. Tests only: the real lists
/// load from the operator's data directory, so any test touching a veto path is
/// otherwise asserting against live machine state — which is exactly how the
/// auto_raid gate tests began failing the day `0-1` was added as an ally.
// ── Combat hold ──────────────────────────────────────────────────────────────
//
// CHARGE IS THE CONTESTED RESOURCE, NOT THE SIGNING QUEUE. A player may act
// once per block and its charge regenerates ~1 per block, while a weapon costs
// `primary_weapon_charge` (3 for most hulls) plus `min_charge_margin`. So a
// single economy action — a build initiate, a mine, an alpha sweep — leaves the
// defender unable to fire for roughly five blocks (~26 s).
//
// A raid resolves in about four minutes. Measured live 2026-08-18 while 1-61
// raided `2-14676`: `auto_response` logged *"1 co-located shooter(s) at
// 2-14676, none with charge ready (need weapon cost + 2 margin)"* — the
// defender HAD a shooter and could not use it, because the economy loops had
// spent its charge. `tx_gate` cannot help: it prioritises SIGNING, and this
// resource is spent on-chain before any signing decision is reached.
//
// So the economy stands down for a player that is under attack. Purely a
// deferral — the mine, build or sweep happens on the next scan.

/// player id → epoch ms after which the economy may resume for that player.
static COMBAT_HOLD: LazyLock<RwLock<std::collections::HashMap<String, f64>>> =
    LazyLock::new(|| RwLock::new(std::collections::HashMap::new()));

/// How long a single alarm reserves a player's charge for combat. A raid's
/// seize window is 22 blocks (33 s at 1.5 s a block, two minutes at the old
/// 5.2 s) and re-alarms extend the hold, so this only needs to outlast one
/// response cycle.
pub const COMBAT_HOLD_MS: f64 = 180_000.0;

/// Reserve `player_id`'s charge for combat. Called by `auto_response` the
/// moment an alarm resolves to one of our players; safe to call repeatedly.
pub fn hold_for_combat(player_id: &str) {
    if player_id.is_empty() {
        return;
    }
    if let Ok(mut m) = COMBAT_HOLD.write() {
        m.insert(player_id.to_string(), now_millis() + COMBAT_HOLD_MS);
    }
}

/// Is this player's charge reserved for combat right now?
///
/// Economy loops call this per player and skip when true. Expired entries are
/// treated as absent and swept opportunistically, so a quiet roster costs
/// nothing.
pub fn is_held_for_combat(player_id: &str) -> bool {
    let now = now_millis();
    match COMBAT_HOLD.read() {
        Ok(m) => m.get(player_id).is_some_and(|until| *until > now),
        Err(_) => false,
    }
}

/// Players currently holding charge for combat — surfaced by `structs_system`
/// so a stalled economy is explainable rather than mysterious.
pub fn combat_holds() -> Vec<String> {
    let now = now_millis();
    COMBAT_HOLD
        .read()
        .map(|m| {
            let mut v: Vec<String> = m
                .iter()
                .filter(|(_, until)| **until > now)
                .map(|(p, _)| p.clone())
                .collect();
            v.sort();
            v
        })
        .unwrap_or_default()
}

#[cfg(test)]
pub fn clear_combat_holds() {
    if let Ok(mut m) = COMBAT_HOLD.write() {
        m.clear();
    }
}

/// Replace the whole lists (a doctrine version's Restore, r24 D1).
pub fn replace(lists: CombatLists) {
    with_mut(|l| *l = lists);
}

#[cfg(test)]
pub fn set_for_test(lists: CombatLists) {
    TEST_LISTS.with(|t| *t.borrow_mut() = Some(lists));
}

/// True when this target must never be attacked: our own team, an allied guild,
/// or an explicitly protected player. Checked BEFORE scoring in both loops so no
/// score can ever outvote it.
/// Should we refrain from STARTING a fight with this player?
///
/// Offence only. `auto_raid` consults this before scoring a target; the
/// defensive loop deliberately does not, because a veto is a decision about who
/// we pick fights with, not about whether we defend ourselves. A guild-mate who
/// raids us gets the full response.
pub fn is_vetoed(player_id: &str, guild_id: Option<&str>) -> bool {
    // Our own team first: no lists read for it.
    crate::mcp::virtual_players::is_team_player(player_id) || get().vetoes(player_id, guild_id)
}

/// This player's own grudge heat (0 when unknown, muted or lapsed).
pub fn grudge_heat(player_id: &str) -> f64 {
    get().heat_at(player_id, now_millis())
}

/// P5-R: a **Rival** (the player-facing word for a grudge): an active grudge,
/// not muted and not lapsed. Rivals first ranks these ahead of other picks.
pub fn is_rival(player_id: &str) -> bool {
    get().rival_at(player_id, now_millis())
}

/// P5-R: **Protected** (was "never attack"): never a target, never listed.
pub fn is_protected(player_id: &str) -> bool {
    get().protected_players.iter().any(|p| p == player_id)
}

/// Weight the operator put on this guild as a whole (0 when unlisted).
pub fn guild_weight(guild_id: Option<&str>) -> f64 {
    get().weight_of(guild_id)
}

/// Record one confirmed attack against us. Creates the grudge if new, refreshes
/// its expiry, and accumulates the harm tally. Returns the updated row so the
/// caller can log/notify with the running count.
/// Ore a raider took from one of ours (a raid's seized-ore frame): add it to
/// that attacker's record without counting another attack.
pub fn record_ore_lost(attacker_player_id: &str, ore: f64) {
    if ore <= 0.0 {
        return;
    }
    let now = now_millis();
    with_mut(|l| {
        let idx = match l.grudges.iter().position(|g| g.player_id == attacker_player_id) {
            Some(i) => i,
            None => {
                l.grudges.push(Grudge::new(attacker_player_id, GrudgeSource::Auto, now));
                l.grudges.len() - 1
            }
        };
        let g = &mut l.grudges[idx];
        g.ore_lost += ore;
        g.last_seen_ms = now;
    });
}

pub fn record_attack(
    attacker_player_id: &str,
    guild_id: Option<&str>,
    damage: u64,
    structs_lost: u32,
    ore_lost: f64,
) -> Grudge {
    let now = now_millis();
    with_mut(|l| {
        let idx = match l.grudges.iter().position(|g| g.player_id == attacker_player_id) {
            Some(i) => i,
            None => {
                l.grudges.push(Grudge::new(attacker_player_id, GrudgeSource::Auto, now));
                l.grudges.len() - 1
            }
        };
        let g = &mut l.grudges[idx];
        g.attacks = g.attacks.saturating_add(1);
        g.damage_taken = g.damage_taken.saturating_add(damage);
        g.structs_lost = g.structs_lost.saturating_add(structs_lost);
        g.ore_lost += ore_lost;
        g.last_seen_ms = now;
        if g.guild_id.is_none() {
            g.guild_id = guild_id.map(String::from);
        }
        // Renew the clock on every fresh incident — a repeat offender should
        // never age out while it is still offending.
        if g.source == GrudgeSource::Auto {
            g.expires_ms = Some(now + AUTO_GRUDGE_TTL_MS);
        }
        g.clone()
    })
}

/// Add (or update) a grudge by hand. `weight`/`note`/`expires_ms` are applied
/// when present; an existing auto grudge is promoted to Manual so it stops
/// aging out.
pub fn upsert_grudge(
    player_id: &str,
    label: Option<String>,
    guild_id: Option<String>,
    weight: Option<f64>,
    note: Option<String>,
    expires_ms: Option<Option<f64>>,
) -> Grudge {
    let now = now_millis();
    with_mut(|l| {
        let idx = match l.grudges.iter().position(|g| g.player_id == player_id) {
            Some(i) => i,
            None => {
                l.grudges.push(Grudge::new(player_id, GrudgeSource::Manual, now));
                l.grudges.len() - 1
            }
        };
        let g = &mut l.grudges[idx];
        g.source = GrudgeSource::Manual;
        if label.is_some() {
            g.label = label;
        }
        if guild_id.is_some() {
            g.guild_id = guild_id;
        }
        if let Some(w) = weight {
            g.weight = w.clamp(0.0, 10.0);
        }
        if note.is_some() {
            g.note = note;
        }
        match expires_ms {
            Some(e) => g.expires_ms = e,
            // A hand-added grudge defaults to permanent.
            None => g.expires_ms = None,
        }
        g.clone()
    })
}

pub fn set_muted(player_id: &str, muted: bool) -> bool {
    with_mut(|l| match l.grudges.iter_mut().find(|g| g.player_id == player_id) {
        Some(g) => {
            g.muted = muted;
            true
        }
        None => false,
    })
}

pub fn remove_grudge(player_id: &str) -> bool {
    with_mut(|l| {
        let before = l.grudges.len();
        l.grudges.retain(|g| g.player_id != player_id);
        l.grudges.len() != before
    })
}

pub fn upsert_priority_guild(guild_id: &str, label: Option<String>, weight: Option<f64>) -> GuildWeight {
    with_mut(|l| put_guild_weight(l, guild_id, label, weight))
}

fn put_guild_weight(l: &mut CombatLists, guild_id: &str, label: Option<String>, weight: Option<f64>) -> GuildWeight {
    let idx = match l.priority_guilds.iter().position(|g| g.guild_id == guild_id) {
        Some(i) => i,
        None => {
            l.priority_guilds.push(GuildWeight {
                guild_id: guild_id.to_string(),
                label: None,
                weight: 1.0,
            });
            l.priority_guilds.len() - 1
        }
    };
    let g = &mut l.priority_guilds[idx];
    if label.is_some() {
        g.label = label;
    }
    if let Some(w) = weight {
        g.weight = w.clamp(0.0, 10.0);
    }
    g.clone()
}

/// Apply an operator's reviewed change against the value still held by the Raid Order.
pub fn change_priority_weight(id: &str, expected: Option<f64>, next: Option<f64>) -> Result<(), String> {
    with_mut(|l| {
        if l.priority_guilds.iter().find(|g| g.guild_id == id).map(|g| g.weight) != expected {
            return Err("Guild priority changed. Refresh target lists.".into());
        }
        if let Some(weight) = next {
            if !(0.0..=10.0).contains(&weight) { return Err("Use a priority weight from 0 to 10.".into()); }
            put_guild_weight(l, id, None, Some(weight));
        } else {
            l.priority_guilds.retain(|g| g.guild_id != id);
        }
        Ok(())
    })
}

pub fn remove_priority_guild(guild_id: &str) -> bool {
    with_mut(|l| {
        let before = l.priority_guilds.len();
        l.priority_guilds.retain(|g| g.guild_id != guild_id);
        l.priority_guilds.len() != before
    })
}

/// Put `guild_id` on the allied list as `kind` (`None` takes it off). A
/// guild keeps its `since` while its kind is unchanged; a new kind starts
/// it again. A guild that is allied is no Rival.
pub fn set_ally(guild_id: &str, kind: Option<AllyKind>) {
    let now = now_millis();
    with_mut(|l| set_ally_in(l, guild_id, kind, now));
}

/// [`set_ally`] on a value. Pure.
pub fn set_ally_in(l: &mut CombatLists, guild_id: &str, kind: Option<AllyKind>, now: f64) {
    let was = l.allies.iter().find(|a| a.guild_id == guild_id).cloned();
    l.allies.retain(|a| a.guild_id != guild_id);
    if let Some(kind) = kind {
        let since_ms = match was {
            Some(w) if w.kind == kind => w.since_ms,
            _ => Some(now),
        };
        l.allies.push(Ally { guild_id: guild_id.to_string(), kind, since_ms });
        l.rival_guilds.retain(|r| r.guild_id != guild_id);
    }
    // An explicit removal must survive the next launch.
    l.own_guild_seeded = true;
}

/// This guild's allied kind, if it is on the list.
pub fn ally_kind(guild_id: &str) -> Option<AllyKind> {
    get().allies.iter().find(|a| a.guild_id == guild_id).map(|a| a.kind)
}

// ── Guild standing (r24 B5–B7) ───────────────────────────────────────────────

/// A guild's standing as Set standing ▾ offers it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GuildStanding {
    None,
    Rival,
    Ally,
    Partner,
}

impl GuildStanding {
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "" | "none" | "no standing" | "clear" => Some(GuildStanding::None),
            "rival" | "rival_guild" => Some(GuildStanding::Rival),
            other => AllyKind::parse(other).map(|k| match k {
                AllyKind::Ally => GuildStanding::Ally,
                AllyKind::Partner => GuildStanding::Partner,
            }),
        }
    }
}

/// [`set_guild_standing`] on a value: one standing per guild. Pure.
pub fn set_guild_standing_in(l: &mut CombatLists, guild_id: &str, label: Option<String>, standing: GuildStanding, now: f64) {
    match standing {
        GuildStanding::Ally => set_ally_in(l, guild_id, Some(AllyKind::Ally), now),
        GuildStanding::Partner => set_ally_in(l, guild_id, Some(AllyKind::Partner), now),
        GuildStanding::Rival => {
            if l.allies.iter().any(|a| a.guild_id == guild_id) {
                set_ally_in(l, guild_id, None, now);
            }
            match l.rival_guilds.iter_mut().find(|r| r.guild_id == guild_id) {
                Some(r) => {
                    if label.is_some() {
                        r.label = label;
                    }
                }
                None => l.rival_guilds.push(RivalGuild { guild_id: guild_id.to_string(), label, since_ms: Some(now) }),
            }
        }
        GuildStanding::None => {
            if l.allies.iter().any(|a| a.guild_id == guild_id) {
                set_ally_in(l, guild_id, None, now);
            }
            l.rival_guilds.retain(|r| r.guild_id != guild_id);
        }
    }
}

/// Set a guild's standing. Rival also puts it first on Patrol's hunt list
/// (`hunt_guilds`) and any other standing takes it off (CANON r11: a guild
/// Rival is Patrol's hunt list, "first", and nothing else). Returns what the
/// hunt list write did.
pub fn set_guild_standing(guild_id: &str, label: Option<String>, standing: GuildStanding) -> crate::mcp::auto_raid::HuntWrite {
    let was_rival = is_rival_guild(guild_id);
    let now = now_millis();
    with_mut(|l| set_guild_standing_in(l, guild_id, label, standing, now));
    match standing {
        GuildStanding::Rival => crate::mcp::auto_raid::hunt_first(guild_id),
        _ if was_rival => crate::mcp::auto_raid::stop_hunting(guild_id),
        _ => crate::mcp::auto_raid::HuntWrite::Unchanged,
    }
}

/// Is this guild set to Rival? Whole ids only.
pub fn is_rival_guild(guild_id: &str) -> bool {
    !guild_id.is_empty() && get().rival_guilds.iter().any(|r| r.guild_id == guild_id)
}

/// `Yours n · Allies n · Partners n` and `Rivals n · n guild · n players`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct StandingCounts {
    /// Guilds that are ours: our own guild (seeded onto the list) and any
    /// other the caller names as ours.
    pub yours: usize,
    pub allies: usize,
    pub partners: usize,
    pub rival_guilds: usize,
    /// Active player Rivals (grudges not muted, not lapsed).
    pub rival_players: usize,
}

impl StandingCounts {
    pub fn rivals(&self) -> usize {
        self.rival_guilds + self.rival_players
    }

    /// `Yours 1 · Allies 0 · Partners 1`.
    pub fn allied_words(&self) -> String {
        format!("Yours {} · Allies {} · Partners {}", self.yours, self.allies, self.partners)
    }

    /// `Rivals 3 · 1 guild · 2 players` (never a bare `Rivals n`).
    pub fn rival_words(&self) -> String {
        let n = |k: usize, one: &str, many: &str| format!("{k} {}", if k == 1 { one } else { many });
        format!("Rivals {} · {} · {}", self.rivals(), n(self.rival_guilds, "guild", "guilds"), n(self.rival_players, "player", "players"))
    }
}

/// Counts for the lists. `yours`: the guilds that are ours (an allied entry
/// for one of them counts as Yours, not as an Ally). Pure.
pub fn standing_counts(l: &CombatLists, yours: &[String], now: f64) -> StandingCounts {
    let mut ours: Vec<&str> = yours.iter().map(String::as_str).filter(|g| !g.is_empty()).collect();
    ours.sort_unstable();
    ours.dedup();
    let mine = |g: &str| ours.contains(&g);
    StandingCounts {
        yours: ours.len(),
        allies: l.allies.iter().filter(|a| a.kind == AllyKind::Ally && !mine(&a.guild_id)).count(),
        partners: l.allies.iter().filter(|a| a.kind == AllyKind::Partner && !mine(&a.guild_id)).count(),
        rival_guilds: l.rival_guilds.len(),
        rival_players: l.grudges.iter().filter(|g| !g.muted && !g.is_expired(now)).count(),
    }
}

/// The guilds that are ours, as far as this process knows without a chain
/// read: the primary's own guild.
fn own_guilds() -> Vec<String> {
    crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.guild_id.clone())
        .filter(|g| !g.is_empty())
        .into_iter()
        .collect()
}

pub fn set_protected(player_id: &str, protected: bool) {
    let _ = change_protection(player_id, None, protected);
}

pub fn change_protection(player_id: &str, expected: Option<bool>, protected: bool) -> Result<(), String> {
    with_mut(|l| {
        if expected.is_some_and(|v| v != l.protected_players.iter().any(|p| p == player_id)) {
            return Err("Player protection changed. Refresh target lists.".into());
        }
        l.protected_players.retain(|p| p != player_id);
        if protected { l.protected_players.push(player_id.to_string()); }
        Ok(())
    })
}

/// Drop lapsed auto grudges. Cheap; call from either loop's scan.
pub fn prune_expired() -> usize {
    let now = now_millis();
    with_mut(|l| {
        let before = l.grudges.len();
        l.grudges.retain(|g| !g.is_expired(now));
        before - l.grudges.len()
    })
}

/// Everything the WAR page needs, already sorted the way it renders: hottest
/// grudge first.
pub fn snapshot_json() -> serde_json::Value {
    snapshot_with(&own_guilds())
}

/// [`snapshot_json`] counting `yours` as our guilds.
pub fn snapshot_with(yours: &[String]) -> serde_json::Value {
    let now = now_millis();
    let l = get();
    let counts = standing_counts(&l, yours, now);
    let mut grudges: Vec<&Grudge> = l.grudges.iter().collect();
    grudges.sort_by(|a, b| b.heat().partial_cmp(&a.heat()).unwrap_or(std::cmp::Ordering::Equal));
    serde_json::json!({
        "grudges": grudges.iter().map(|g| serde_json::json!({
            "player_id": g.player_id,
            "label": g.label,
            "guild_id": g.guild_id,
            "source": g.source,
            "weight": g.weight,
            "note": g.note,
            "attacks": g.attacks,
            "damage_taken": g.damage_taken,
            "structs_lost": g.structs_lost,
            "ore_lost": g.ore_lost,
            "first_seen_ms": g.first_seen_ms,
            "last_seen_ms": g.last_seen_ms,
            "expires_ms": g.expires_ms,
            "muted": g.muted,
            "expired": g.is_expired(now),
            "heat": g.heat(),
        })).collect::<Vec<_>>(),
        "priority_guilds": l.priority_guilds,
        // Every guild never picked (Allies and Partners): the shape older
        // pages read as a list of ids.
        "allies": l.allies.iter().map(|a| a.guild_id.clone()).collect::<Vec<_>>(),
        // r24 B5: each allied guild with its kind and since.
        "allied": l.allies,
        "partners": l.allies.iter().filter(|a| a.kind == AllyKind::Partner).map(|a| a.guild_id.clone()).collect::<Vec<_>>(),
        "rival_guilds": l.rival_guilds,
        "yours": yours,
        "counts": {
            "yours": counts.yours,
            "allies": counts.allies,
            "partners": counts.partners,
            "rivals": counts.rivals(),
            "rival_guilds": counts.rival_guilds,
            "rival_players": counts.rival_players,
            "allied_words": counts.allied_words(),
            "rival_words": counts.rival_words(),
        },
        "protected_players": l.protected_players,
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn reviewed_target_changes_preserve_newer_rules() {
        set_for_test(CombatLists::default());
        upsert_priority_guild("0-3", Some("Foundry".into()), Some(4.0));
        assert!(change_priority_weight("0-3", None, Some(1.0)).is_err());
        assert!(change_priority_weight("0-3", Some(3.0), None).is_err());
        change_priority_weight("0-3", Some(4.0), Some(0.0)).unwrap();
        assert_eq!(get().priority_guilds[0].label.as_deref(), Some("Foundry"));
        assert!(change_priority_weight("0-3", None, None).is_err());
        change_priority_weight("0-3", Some(0.0), None).unwrap();
        assert!(get().priority_guilds.is_empty());
        change_protection("1-8", Some(false), true).unwrap();
        assert!(change_protection("1-8", Some(false), false).is_err());
        assert_eq!(get().protected_players, ["1-8"]);
    }

    #[test]
    fn ore_a_raider_takes_lands_on_their_record_without_another_attack() {
        set_for_test(CombatLists::default());
        record_attack("1-2207", Some("0-12"), 2, 0, 0.0);
        record_ore_lost("1-2207", 310.0);
        record_ore_lost("1-2207", 0.0);
        let g = get().grudges.into_iter().find(|g| g.player_id == "1-2207").expect("grudge");
        assert_eq!(g.attacks, 1, "ore taken is not a second attack");
        assert_eq!(g.ore_lost, 310.0);
        record_ore_lost("1-3127", 40.0);
        assert!(get().grudges.iter().any(|g| g.player_id == "1-3127" && g.ore_lost == 40.0), "a raider with no record gets one");
    }

    use super::*;

    /// Defence must never be restrained by the ally/protected veto.
    ///
    /// Those lists say who we do not START fights with. Applying them to the
    /// DEFENSIVE loop would mean standing still while an ally empties our ore.
    /// The distinction is easy to lose — the two loops sit side by side and the
    /// veto looks like something both should honour "for consistency" — so pin
    /// it at the source level, which is the only place the absence of a call
    /// can be asserted.
    #[test]
    fn the_defensive_loop_never_consults_the_veto() {
        let src = include_str!("auto_response.rs");
        let calls: Vec<&str> = src
            .lines()
            .filter(|l| l.contains("is_vetoed"))
            .filter(|l| !l.trim_start().starts_with("//"))
            .collect();
        assert!(
            calls.is_empty(),
            "auto_response must not gate defence on the ally veto — a guild-mate who \
             raids us gets fought like anyone else. Offending line(s): {calls:?}"
        );
    }

    /// r24 B5: a file from before kinds (`"allies": ["0-7"]`) loads each id
    /// as an Ally, keeps the veto, and writes back as entries.
    #[test]
    fn old_string_allies_load_as_ally_and_keep_the_veto() {
        let old: CombatLists = serde_json::from_str(r#"{"allies": ["0-7"], "own_guild_seeded": true}"#).unwrap();
        assert_eq!(old.allies, vec![Ally { guild_id: "0-7".into(), kind: AllyKind::Ally, since_ms: None }]);
        set_for_test(old.clone());
        assert!(is_vetoed("1-900", Some("0-7")), "the migrated ally still vetoes");
        assert!(!is_vetoed("1-900", Some("0-70")), "whole ids only");
        let back = serde_json::to_value(&old).unwrap();
        assert_eq!(back["allies"][0], serde_json::json!({ "guild_id": "0-7", "kind": "ally" }), "no invented since");
        let again: CombatLists = serde_json::from_value(back).unwrap();
        assert_eq!(again.allies, old.allies, "the new shape reads back");
        let mixed: CombatLists = serde_json::from_str(r#"{"allies": ["0-7", {"guild_id": "0-12", "kind": "partner", "since_ms": 5.0}]}"#).unwrap();
        assert_eq!(mixed.allies[1].kind, AllyKind::Partner);
        assert_eq!(mixed.allies[1].since_ms, Some(5.0));
    }

    /// r24 B5/B6: a Partner vetoes exactly like an Ally (no `never_raid`
    /// list); the snapshot's `allies` still lists every vetoed guild id.
    #[test]
    fn a_partner_vetoes_like_an_ally() {
        set_for_test(CombatLists::default());
        set_ally("0-12", Some(AllyKind::Partner));
        set_ally("0-7", Some(AllyKind::Ally));
        assert!(is_vetoed("1-1", Some("0-12")) && is_vetoed("1-2", Some("0-7")));
        assert_eq!(ally_kind("0-12"), Some(AllyKind::Partner));
        let snap = snapshot_with(&[]);
        assert_eq!(snap["allies"], serde_json::json!(["0-12", "0-7"]));
        assert_eq!(snap["partners"], serde_json::json!(["0-12"]));
        assert_eq!(snap["allied"][0]["kind"], "partner");
        set_ally("0-12", None);
        assert!(!is_vetoed("1-1", Some("0-12")), "No standing lifts the veto");
    }

    #[test]
    fn a_kind_keeps_its_since_until_it_changes() {
        let mut l = CombatLists::default();
        set_ally_in(&mut l, "0-12", Some(AllyKind::Ally), 100.0);
        set_ally_in(&mut l, "0-12", Some(AllyKind::Ally), 200.0);
        assert_eq!(l.allies[0].since_ms, Some(100.0));
        set_ally_in(&mut l, "0-12", Some(AllyKind::Partner), 300.0);
        assert_eq!((l.allies.len(), l.allies[0].kind, l.allies[0].since_ms), (1, AllyKind::Partner, Some(300.0)));
    }

    /// `Yours 4 · Allies 0 · Partners 1` and `Rivals 3 · 1 guild · 2
    /// players` on CANON's fixture: our guild seeded on the list counts as
    /// Yours, not Allies.
    #[test]
    fn counts_read_yours_allies_partners_and_a_qualified_rivals() {
        let mut l = CombatLists::default();
        set_ally_in(&mut l, "0-1", Some(AllyKind::Ally), 1.0); // Orbital Hydro, seeded
        set_ally_in(&mut l, "0-12", Some(AllyKind::Partner), 1.0); // Lumen Accord
        set_guild_standing_in(&mut l, "0-8", Some("Rekt Gang".into()), GuildStanding::Rival, 1.0);
        l.grudges.push(g(GrudgeSource::Auto, 3, 1, 0.0)); // Kestrin
        let mut vell = Grudge::new("1-77", GrudgeSource::Manual, 1.0);
        vell.attacks = 1;
        l.grudges.push(vell);
        let mut muted = Grudge::new("1-78", GrudgeSource::Manual, 1.0);
        muted.muted = true;
        l.grudges.push(muted);
        let yours: Vec<String> = ["0-1", "0-18", "0-19", "0-20", "0-1"].iter().map(|s| s.to_string()).collect();
        let c = standing_counts(&l, &yours, 2.0);
        assert_eq!(c.allied_words(), "Yours 4 · Allies 0 · Partners 1");
        assert_eq!(c.rival_words(), "Rivals 3 · 1 guild · 2 players");
        assert_eq!(standing_counts(&l, &[], 2.0).allied_words(), "Yours 0 · Allies 1 · Partners 1", "unknown ours reads as an ally");
    }

    /// One standing per guild: Rival and Ally/Partner exclude each other;
    /// No standing clears both.
    #[test]
    fn one_standing_per_guild() {
        let mut l = CombatLists::default();
        set_guild_standing_in(&mut l, "0-8", None, GuildStanding::Partner, 1.0);
        set_guild_standing_in(&mut l, "0-8", Some("Rekt Gang".into()), GuildStanding::Rival, 2.0);
        assert!(l.allies.is_empty() && l.rival_guilds.len() == 1);
        set_guild_standing_in(&mut l, "0-8", None, GuildStanding::Ally, 3.0);
        assert!(l.rival_guilds.is_empty() && l.allies[0].kind == AllyKind::Ally);
        set_guild_standing_in(&mut l, "0-8", None, GuildStanding::None, 4.0);
        assert!(l.allies.is_empty() && l.rival_guilds.is_empty());
        assert_eq!(GuildStanding::parse("Partner"), Some(GuildStanding::Partner));
        assert_eq!(GuildStanding::parse("rival"), Some(GuildStanding::Rival));
        assert_eq!(GuildStanding::parse("none"), Some(GuildStanding::None));
        assert_eq!(GuildStanding::parse("never_raid"), None, "no such list (B6)");
    }

    // These tests exercise the pure logic on hand-built values rather than the
    // global (which would touch the real config file and race across tests).
    fn g(source: GrudgeSource, attacks: u32, structs_lost: u32, ore: f64) -> Grudge {
        let mut x = Grudge::new("1-61", source, 1000.0);
        x.attacks = attacks;
        x.structs_lost = structs_lost;
        x.ore_lost = ore;
        x
    }

    #[test]
    fn auto_grudges_expire_manual_ones_do_not() {
        let auto = g(GrudgeSource::Auto, 1, 0, 0.0);
        let manual = g(GrudgeSource::Manual, 1, 0, 0.0);
        assert_eq!(auto.expires_ms, Some(1000.0 + AUTO_GRUDGE_TTL_MS));
        assert!(manual.expires_ms.is_none());
        assert!(!auto.is_expired(1000.0 + AUTO_GRUDGE_TTL_MS - 1.0));
        assert!(auto.is_expired(1000.0 + AUTO_GRUDGE_TTL_MS));
        assert!(!manual.is_expired(f64::MAX));
    }

    #[test]
    fn heat_grows_with_harm_but_saturates() {
        let light = g(GrudgeSource::Auto, 1, 0, 0.0);
        let heavy = g(GrudgeSource::Auto, 20, 25, 50.0);
        let absurd = g(GrudgeSource::Auto, 500, 500, 5000.0);
        assert!(heavy.heat() > light.heat());
        // Saturation: an attacker 25x worse than "heavy" must not score 25x.
        assert!((absurd.heat() - heavy.heat()).abs() < 1e-9);
        assert!(heavy.heat() <= 1.01);
    }

    /// Tallies inflated by per-scan recording are dropped once; the grudge and
    /// what the operator set on it stay.
    #[test]
    fn untrusted_tallies_are_reset_once() {
        let mut l = CombatLists::default();
        let mut inflated = g(GrudgeSource::Auto, 5028, 4261, 0.0);
        inflated.damage_taken = 9738;
        inflated.weight = 2.0;
        inflated.note = Some("killed 5-1958".into());
        l.grudges.push(inflated);
        l.grudges.push(g(GrudgeSource::Manual, 0, 0, 0.0));

        assert!(repair_tallies(&mut l));
        let a = &l.grudges[0];
        assert_eq!((a.attacks, a.damage_taken, a.structs_lost), (1, 0, 0));
        assert_eq!((a.weight, a.note.as_deref()), (2.0, Some("killed 5-1958")));
        assert_eq!(l.grudges[1].attacks, 0, "a hand-added grudge gains no attack");

        // Counted under the current rules: never touched again.
        l.grudges[0].attacks = 7;
        assert!(!repair_tallies(&mut l));
        assert_eq!(l.grudges[0].attacks, 7);
    }

    #[test]
    fn muted_grudges_contribute_nothing() {
        let mut x = g(GrudgeSource::Auto, 20, 25, 50.0);
        assert!(x.heat() > 0.0);
        x.muted = true;
        assert_eq!(x.heat(), 0.0);
    }

    #[test]
    fn weight_scales_heat() {
        let mut x = g(GrudgeSource::Manual, 5, 1, 2.0);
        let base = x.heat();
        x.weight = 2.0;
        assert!((x.heat() - base * 2.0).abs() < 1e-9);
    }

    /// A brand-new manual grudge (no recorded harm) must still carry weight —
    /// "raid this player" is an instruction, not an observation.
    #[test]
    fn a_manual_grudge_with_no_history_still_has_heat() {
        let x = g(GrudgeSource::Manual, 0, 0, 0.0);
        assert!(x.heat() > 0.0);
    }

    /// COMBAT_HOLD is ONE process-global map, so the two tests that assert on
    /// its whole contents cannot run at the same time — `cargo test` is parallel
    /// by default and each would see the other's writes. Poisoning is ignored:
    /// a panic in one test should fail that test, not cascade.
    static HOLD_GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    fn exclusive() -> std::sync::MutexGuard<'static, ()> {
        HOLD_GATE.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The live failure this exists for: an economy action spends the charge a
    /// defender needs, and `auto_response` then finds a shooter it cannot fire.
    #[test]
    fn a_player_under_attack_holds_its_charge() {
        let _gate = exclusive();
        clear_combat_holds();
        assert!(!is_held_for_combat("1-271"), "quiet player is free");
        hold_for_combat("1-271");
        assert!(is_held_for_combat("1-271"), "economy must stand down");
        assert!(!is_held_for_combat("1-999"), "hold is per player, not global");
        assert_eq!(combat_holds(), vec!["1-271".to_string()]);
        clear_combat_holds();
    }

    #[test]
    fn an_empty_player_id_is_never_held() {
        let _gate = exclusive();
        clear_combat_holds();
        hold_for_combat("");
        assert!(!is_held_for_combat(""), "empty id must not block the whole roster");
        assert!(combat_holds().is_empty());
    }
}
