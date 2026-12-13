//! Registry of agent-controlled "virtual players" — extra Structs players derived
//! from the SAME mnemonic at different HD indices. We persist ONLY public
//! identifiers (HD index, bech32 address, on-chain player id, display name).
//! NEVER keys or the mnemonic — those stay in JS and re-derive on demand.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::RwLock;

const FILENAME: &str = "virtual_players.json";
/// Hard count cap on virtual players. **0 = unlimited** — the real limit is the
/// guild-power soft gate in `create` (won't spin up a player the substation can't
/// power). Set to 0 for now; raise to a positive number to re-impose a hard cap.
pub const MAX_VIRTUAL_PLAYERS: usize = 0;

/// True when another virtual player is allowed by the hard count cap (0 = unlimited).
pub fn under_cap(current: usize) -> bool {
    MAX_VIRTUAL_PLAYERS == 0 || current < MAX_VIRTUAL_PLAYERS
}

/// What a virtual player is FOR. `Bait` (default) just mines so ore — which is
/// non-transferable — piles up on its planet as a raid lure. `Productive` runs
/// the self-funding flywheel: mine → refine → send alpha to the primary, which
/// infuses the guild reactor. `Raider` is the expendable offensive arm: it
/// carries no extractor and no stored value, so losing its Command Ship costs
/// nothing but a rebuild — the primary never has to leave home to raid (every
/// one of our Command Ship deaths happened with the fleet in the field).
///
/// A raider DOES keep a refinery: a raid seizes the victim's stored ore into the
/// raider's own `storedOre`, where it is itself stealable until refined into
/// Alpha, which is unstealable and sendable to the primary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VPlayerRole {
    #[default]
    Bait,
    Productive,
    Raider,
    /// Holds a guild for the primary so the primary can stay where it is.
    /// Never explored, so it has no planet for any loop to work, and its
    /// profile switches off sweeping, refining, raiding and defence: the
    /// Alpha it is funded with stays put until founding spends it. Not in
    /// [`Self::ALL`] — only the founding plan creates one.
    Founder,
}

impl VPlayerRole {
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_lowercase().as_str() {
            "bait" => Some(Self::Bait),
            "productive" | "miner" | "worker" => Some(Self::Productive),
            "raider" | "raid" | "vulture" => Some(Self::Raider),
            "founder" => Some(Self::Founder),
            _ => None,
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Bait => "bait",
            Self::Productive => "productive",
            Self::Raider => "raider",
            Self::Founder => "founder",
        }
    }
    /// Every LAUNCHABLE role, canonical spellings only — used by the tool
    /// schemas and the board's role pickers so a new role shows up everywhere
    /// without another hardcoded list. `Founder` is parsed but not listed:
    /// a mass launch must never make one.
    pub const ALL: &'static [Self] = &[Self::Bait, Self::Productive, Self::Raider];
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VirtualPlayer {
    /// HD index off the shared mnemonic (`m/44'/118'/0'/0/index`). 0 is the
    /// primary player, so virtual players use index >= 1.
    pub index: u32,
    pub address: String,
    /// On-chain player id once guild signup lands; None while pending.
    #[serde(default)]
    pub player_id: Option<String>,
    pub name: String,
    /// Epoch ms, stamped by the caller (Rust can't call Date::now in some paths).
    #[serde(default)]
    pub created_at: f64,
    /// bait (default) vs productive — drives the flywheel. Existing registry
    /// JSON without this field loads as `Bait`.
    #[serde(default)]
    pub role: VPlayerRole,
    /// Behaviour profile id. `None` means "use the built-in named by `role`",
    /// which is what every pre-profile registry entry loads as — so adding
    /// profiles migrated nothing.
    #[serde(default)]
    pub profile: Option<String>,
    /// True when this tooling picked the name, which is what licenses the
    /// roster sweep to rewrite it. False only when the operator passed one
    /// explicitly. Defaults TRUE so the pre-existing `worker<N>` fleet — every
    /// one of them auto-named — is adopted rather than frozen.
    #[serde(default = "default_auto_name")]
    pub auto_name: bool,
    /// A founder's context label (`founders.rs`): the name a project uses
    /// to come back to the founder and the guild it holds. Only founders
    /// carry one; unique among them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

fn default_auto_name() -> bool {
    true
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct VirtualPlayerStore {
    /// The primary player these virtual players were created under. They are
    /// HD-derived from THAT account's mnemonic, so they mean nothing to any
    /// other account signed into the same install — the registry is scoped
    /// per account (`virtual_players.<player id>.json`), and the legacy
    /// unscoped file is adopted once, by the account it belongs to.
    #[serde(default)]
    pub owner: Option<String>,
    pub players: Vec<VirtualPlayer>,
}

/// Which account the app is signed into right now, if any.
fn current_owner() -> Option<String> {
    crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.player_id.clone())
        .filter(|p| !p.trim().is_empty())
}

/// The registry file for an account; the legacy unscoped name when none.
fn filename_for(owner: Option<&str>) -> String {
    match owner {
        Some(o) => format!("virtual_players.{o}.json"),
        None => FILENAME.to_string(),
    }
}

/// What to do with the legacy unscoped `virtual_players.json` when an
/// account loads for the first time. `key_matches` is whether every entry's
/// address re-derives from the signed-in mnemonic (`None` = no key loaded, so
/// it cannot be checked).
#[derive(Debug, PartialEq, Eq)]
enum Legacy {
    Adopt,
    Ignore,
}

fn legacy_disposition(legacy_owner: Option<&str>, current: Option<&str>, key_matches: Option<bool>) -> Legacy {
    match (legacy_owner, current) {
        // Already claimed by another account: never adopt.
        (Some(l), Some(c)) if l != c => Legacy::Ignore,
        // Claimed by this account, or unclaimed: adopt unless the mnemonic
        // proves the entries were derived from a different key.
        _ => match key_matches {
            Some(false) => Legacy::Ignore,
            _ => Legacy::Adopt,
        },
    }
}

/// Does every registry entry's address re-derive from the key the native
/// signer holds? `None` when no key is loaded (or nothing to check).
fn entries_match_loaded_key(players: &[VirtualPlayer]) -> Option<bool> {
    if !crate::mcp::native_signer::is_ready() || players.is_empty() {
        return None;
    }
    Some(players.iter().all(|p| {
        crate::mcp::native_signer::address(p.index).map(|a| a == p.address).unwrap_or(false)
    }))
}

/// Re-read the registry for the account that is signed in NOW. Called when
/// the game window's sign-in changes, so switching accounts never leaves the
/// previous account's virtual players on the roster.
pub fn rescope_to_current() {
    let mut reg = REGISTRY.write().unwrap_or_else(|e| e.into_inner());
    let fresh = VirtualPlayerStore::load();
    if reg.owner != fresh.owner || reg.players.len() != fresh.players.len() {
        eprintln!(
            "[Structs VPlayers] registry scoped to {} ({} virtual players)",
            fresh.owner.as_deref().unwrap_or("no account"),
            fresh.players.len()
        );
    }
    *reg = fresh;
}

pub static REGISTRY: std::sync::LazyLock<RwLock<VirtualPlayerStore>> =
    std::sync::LazyLock::new(|| RwLock::new(VirtualPlayerStore::load()));

impl VirtualPlayerStore {
    fn path_for(owner: Option<&str>) -> Option<PathBuf> {
        crate::mcp::config_store::config_path(&filename_for(owner))
    }
    /// The registry at `path`. `Ok(None)` is no file; `Err` is a file whose
    /// contents we could not get, which must never be treated as empty: an
    /// empty registry is re-populated and SAVED, over the whole fleet.
    fn read_file(path: &PathBuf) -> Result<Option<Self>, String> {
        use crate::mcp::config_store::{read_state, FileRead};
        // A read can lose a race for file descriptors; ask again before
        // declaring the fleet unreadable for the session.
        for attempt in 0..3 {
            match read_state(path) {
                FileRead::Read(v) => return Ok(Some(v)),
                FileRead::Missing => return Ok(None),
                FileRead::Corrupt(e) => return Err(format!("does not parse: {e}")),
                FileRead::Unreadable(e) if attempt == 2 => return Err(format!("could not be read: {e}")),
                FileRead::Unreadable(_) => std::thread::sleep(std::time::Duration::from_millis(100)),
            }
        }
        unreachable!("the last attempt returns")
    }

    /// Refuse to write a registry file we could not read, and say so loudly.
    fn guard(path: &PathBuf, why: &str) {
        crate::mcp::config_store::protect(path, why);
        crate::mcp::telemetry::tlog(
            "vplayer",
            crate::mcp::telemetry::Sev::Error,
            format!("{} {why} — virtual players are not loaded, and the file will not be written until it reads again", path.display()),
        );
    }

    /// Why this registry's file must not be written, if it must not. A player
    /// created now could not be recorded, and its HD index would be handed out
    /// again.
    pub fn write_refused(&self) -> Option<String> {
        let owner = self.owner.clone().or_else(current_owner);
        Self::path_for(owner.as_deref()).and_then(|p| crate::mcp::config_store::write_refused(&p))
    }
    /// The registry of the signed-in account. Before any sign-in this is the
    /// legacy unscoped file (read-only in practice: nothing creates players
    /// without an account).
    pub fn load() -> Self {
        let owner = current_owner();
        Self::load_for(owner.as_deref())
    }
    fn load_for(owner: Option<&str>) -> Self {
        let Some(o) = owner else {
            let Some(p) = Self::path_for(None) else { return Self::default() };
            return match Self::read_file(&p) {
                Ok(found) => found.unwrap_or_default(),
                Err(e) => {
                    Self::guard(&p, &e);
                    Self::default()
                }
            };
        };
        let mut store = Self { owner: Some(o.to_string()), players: Vec::new() };
        let Some(scoped) = Self::path_for(Some(o)) else { return store };
        match Self::read_file(&scoped) {
            Ok(Some(mut found)) => {
                found.owner = Some(o.to_string());
                return found;
            }
            Ok(None) => {}
            // This account HAS a registry; the legacy file is not its stand-in.
            Err(e) => {
                Self::guard(&scoped, &e);
                return store;
            }
        }
        // First load for this account: decide what the legacy file is to it.
        let legacy_path = Self::path_for(None);
        let legacy = match legacy_path.as_ref().map(Self::read_file) {
            Some(Ok(l)) => l,
            Some(Err(e)) => {
                if let Some(lp) = &legacy_path {
                    Self::guard(lp, &e);
                }
                // Unknown whether these players are ours: create nothing.
                crate::mcp::config_store::protect(&scoped, "the registry it would be adopted from could not be read");
                return store;
            }
            None => None,
        };
        if let Some(mut legacy) = legacy {
            if legacy_disposition(legacy.owner.as_deref(), Some(o), entries_match_loaded_key(&legacy.players)) == Legacy::Adopt {
                store.players = std::mem::take(&mut legacy.players);
                // Claim the legacy file for this account so the next account to
                // sign in on this install does not adopt it too.
                legacy.owner = Some(o.to_string());
                legacy.players = store.players.clone();
                if let Some(lp) = &legacy_path {
                    if let Ok(j) = serde_json::to_string_pretty(&legacy) {
                        let _ = crate::mcp::config_store::write_state(lp, j.as_bytes());
                    }
                }
                let _ = store.save();
            }
        }
        store
    }
    pub fn save(&self) -> Result<(), String> {
        let owner = self.owner.clone().or_else(current_owner);
        let path = Self::path_for(owner.as_deref()).ok_or("no config dir")?;
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        crate::mcp::config_store::write_state(&path, json.as_bytes())
    }

    /// Lowest unused HD index >= 1 (0 is the primary player).
    pub fn next_free_index(&self) -> u32 {
        let occupied = self.players.iter().map(|p| p.index).collect();
        available_index(&occupied, None).expect("registry fits in wallet index space")
    }

    /// Prefer appending a round after the highest slot. A manually chosen
    /// high slot can leave too little tail space even with most slots free.
    pub fn launch_indices(&self, count: usize) -> Vec<u32> {
        let last = self.players.iter().map(|p| p.index).max().unwrap_or(0);
        let max = i32::MAX as u32;
        if count <= max.saturating_sub(last) as usize {
            return (1..=count as u32).map(|i| last + i).collect();
        }
        let used: std::collections::HashSet<_> = self.players.iter().map(|p| p.index).collect();
        (1..=max).filter(|i| !used.contains(i)).take(count).collect()
    }

    pub fn find(&self, key: &str) -> Option<&VirtualPlayer> {
        self.players.iter().find(|p| {
            p.address == key
                || p.player_id.as_deref() == Some(key)
                || p.index.to_string() == key
        })
    }
}

/// Registered vplayers that have an on-chain player id, as
/// `(player_id, HD index, role)`. When `include_primary`, the primary player is
/// appended as `(pid, None, None)`. Shared target list for the auto-loops.
pub fn collect_targets(include_primary: bool) -> Vec<(crate::mcp::types::PlayerId, Option<u32>, Option<VPlayerRole>)> {
    use crate::mcp::types::PlayerId;
    // Parsed ONCE here: the loops hold a PlayerId from this point on and
    // never re-read the string. A registry row whose id does not parse (a
    // signup still pending writes None; a corrupt file could write worse)
    // is not a target, exactly as an absent id never was.
    let mut targets: Vec<(PlayerId, Option<u32>, Option<VPlayerRole>)> = {
        let reg = REGISTRY.read().unwrap();
        reg.players
            .iter()
            .filter_map(|p| p.player_id.as_deref().and_then(|s| PlayerId::parse(s).ok()).map(|pid| (pid, Some(p.index), Some(p.role))))
            .collect()
    };
    if include_primary {
        if let Some(pid) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()) {
            if let Ok(pid) = PlayerId::parse(&pid) {
                targets.push((pid, None, None));
            }
        }
    }
    targets
}

/// Is this player id one of ours — the primary, or any registered vplayer?
/// The combat loops veto on this before anything else: friendly fire between
/// our own accounts is never a legitimate target, however it scores.
/// The role of one of our players, or `None` for the primary / an unknown id.
///
/// `collect_targets` already yields roles for a whole sweep; this is the
/// single-player lookup for code that starts from an id (an incoming raid
/// alarm, say) rather than from the roster.
pub fn role_of(player_id: &str) -> Option<VPlayerRole> {
    if player_id.is_empty() {
        return None;
    }
    // REGISTRY, not `load()`: this is called ONCE PER PLAYER PER SCAN by
    // auto_build / auto_harvest / auto_defend, and `load()` reads and reparses
    // the whole registry file every call. At 2,241 players across four loops
    // that is tens of thousands of full-file JSON parses a minute.
    REGISTRY
        .read()
        .ok()
        .and_then(|r| r.find(player_id).map(|v| v.role))
}

/// The profile id assigned to one of our players, if any. `None` falls back to
/// the built-in named by its role — see `profile::for_player`.
pub fn profile_of(player_id: &str) -> Option<String> {
    if player_id.is_empty() {
        return None;
    }
    // In-memory for the same reason as `role_of` above.
    REGISTRY
        .read()
        .ok()
        .and_then(|r| r.find(player_id).and_then(|v| v.profile.clone()))
        .filter(|p| !p.is_empty())
}

/// Every player with an explicit profile assignment: player id → profile id.
pub fn profile_assignments() -> std::collections::BTreeMap<String, String> {
    REGISTRY
        .read()
        .map(|r| {
            r.players
                .iter()
                .filter_map(|v| Some((v.player_id.clone()?, v.profile.clone().filter(|p| !p.is_empty())?)))
                .collect()
        })
        .unwrap_or_default()
}

/// Whether `player_id` is one of the account's virtual players.
pub fn is_virtual(player_id: &str) -> bool {
    REGISTRY.read().map(|r| r.players.iter().any(|v| v.player_id.as_deref() == Some(player_id))).unwrap_or(false)
}

/// Point a player at a profile (or clear it with `None`), updating the
/// in-memory registry AND persisting.
///
/// `VirtualPlayerStore::save()` only writes the file — it does not refresh
/// `REGISTRY`, which is what every loop actually reads. Mutating a loaded copy
/// and saving it therefore looks successful and changes nothing until restart.
pub fn set_profile(player_key: &str, profile: Option<String>) -> Result<String, String> {
    if let Some(id) = profile.as_deref() {
        if !super::profile::exists(id) {
            return Err(format!("Behaviour '{id}' is unavailable. Choose another Behaviour."));
        }
    }
    let mut reg = REGISTRY.write().unwrap_or_else(|e| e.into_inner());
    let index = reg.players.iter()
        .position(|v| v.player_id.as_deref() == Some(player_key) || v.name == player_key)
        .ok_or_else(|| format!("no virtual player '{player_key}'"))?;
    let previous = std::mem::replace(&mut reg.players[index].profile, profile);
    if let Err(error) = reg.save() {
        reg.players[index].profile = previous;
        return Err(error);
    }
    Ok(reg.players[index].name.clone())
}

/// Re-point every player assigned to `old_id` at `new_id`. Returns how many
/// moved.
///
/// A profile id is a KEY: `VirtualPlayer.profile` stores it by name, so
/// renaming without this silently orphans every assigned player — they would
/// fall back to their role's built-in and nobody would be told.
pub fn repoint_profile(old_id: &str, new_id: &str) -> Result<usize, String> {
    if old_id == new_id {
        return Ok(0);
    }
    let mut reg = REGISTRY.write().unwrap_or_else(|e| e.into_inner());
    let mut moved = 0usize;
    for v in reg.players.iter_mut() {
        if v.profile.as_deref() == Some(old_id) {
            v.profile = Some(new_id.to_string());
            moved += 1;
        }
    }
    if moved > 0 {
        reg.save()?;
    }
    Ok(moved)
}

pub fn is_team_player(player_id: &str) -> bool {
    if player_id.is_empty() {
        return false;
    }
    if crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.player_id.clone())
        .as_deref()
        == Some(player_id)
    {
        return true;
    }
    REGISTRY
        .read()
        .map(|r| r.players.iter().any(|p| p.player_id.as_deref() == Some(player_id)))
        .unwrap_or(false)
}

/// The team's owned on-chain entities (for threat detection across all virtual
/// players, not just the primary). Planet-subject matching covers each vplayer's
/// structs too (their struct events are keyed to the planet subject), so we only
/// need each vplayer's planet + fleet — resolved once from the chain and cached.
#[derive(Debug, Clone, Default)]
pub struct TeamOwned {
    pub players: std::collections::HashSet<String>,
    pub planets: std::collections::HashSet<String>,
    pub fleets: std::collections::HashSet<String>,
    /// planet id -> vplayer display name, for tagging which player was hit.
    pub label_by_planet: std::collections::HashMap<String, String>,
    /// planet id -> owning player id. The response loop needs the id, not the
    /// label: only the attacked player's OWN fleet is co-located with the
    /// raider, so that's who can actually shoot back.
    pub player_by_planet: std::collections::HashMap<String, String>,
    /// player id -> its fleet id, for locating that player's shooters.
    pub fleet_by_player: std::collections::HashMap<String, String>,
}

/// player_id -> (planet_id, fleet_id), resolved lazily; planet/fleet never change
/// for a player, so a permanent cache is safe and avoids per-poll LCD storms.
static OWNED_CACHE: std::sync::LazyLock<RwLock<std::collections::HashMap<String, (String, String)>>> =
    std::sync::LazyLock::new(|| RwLock::new(std::collections::HashMap::new()));

/// Drop a player's cached (planet, fleet) — call after it EXPLORES, since its
/// planet id changes (the cache otherwise assumes planet/fleet are permanent).
pub fn invalidate_owned(player_id: &str) {
    if let Ok(mut c) = OWNED_CACHE.write() {
        c.remove(player_id);
    }
    // Exploring destroys every planetary struct and migrates the fleet, so the
    // cached composition is wrong too.
    crate::mcp::loop_util::invalidate_player_structs(player_id);
}

/// How many virtual players are registered. Used by the log bundle manifest
/// (and anything else that wants fleet size without loading the roster).
pub fn count() -> usize {
    REGISTRY
        .read()
        .map(|r| r.players.len())
        .unwrap_or(0)
}

/// Resolve the planet/fleet ids of every registered virtual player (cached),
/// for team-wide threat detection.
pub async fn team_owned(client: &crate::mcp::cosmos_client::CosmosClient) -> TeamOwned {
    let entries: Vec<(String, String)> = {
        let reg = REGISTRY.read().unwrap();
        reg.players
            .iter()
            .filter_map(|vp| vp.player_id.clone().map(|p| (p, vp.name.clone())))
            .collect()
    };
    let mut out = TeamOwned::default();
    for (pid, name) in entries {
        out.players.insert(pid.clone());
        // The snapshot knows every player's planet and fleet; this used to
        // read each vplayer from the LCD on a cache miss and never cached a
        // player WITHOUT a planet, so the board's threat poll re-read every
        // planet-less vplayer on every render — the last unexplained LCD
        // reader (5,162 reads in the first minute after launch, 30/min after,
        // named by the backtrace sampler on 2026-09-05).
        let from_snapshot = crate::mcp::perception::with_snapshot(|s| {
            s.player_row(&pid).map(|p| {
                let g = |k: &str| p.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                (g("planetId"), g("fleetId"))
            })
        })
        .flatten();
        let cached = from_snapshot.or_else(|| OWNED_CACHE.read().unwrap().get(&pid).cloned());
        let (planet, fleet) = match cached {
            Some(pf) => pf,
            None => {
                let read = client.query_entity("player", &pid).await;
                let answered = read.is_ok();
                let pf = match read {
                    Ok(v) => {
                        let g = |k: &str| {
                            v.get("Player")
                                .and_then(|x| x.get(k))
                                .and_then(|x| x.as_str())
                                .unwrap_or("")
                                .to_string()
                        };
                        (g("planetId"), g("fleetId"))
                    }
                    Err(_) => (String::new(), String::new()),
                };
                // An answer, of either kind: a planet-less vplayer is a
                // real, stable answer until it explores, and the snapshot
                // (consulted first) picks that change up on its own.
                // A read that failed is not an answer.
                if answered {
                    OWNED_CACHE.write().unwrap().insert(pid.clone(), pf.clone());
                }
                pf
            }
        };
        if !planet.is_empty() {
            out.planets.insert(planet.clone());
            out.label_by_planet.insert(planet.clone(), name.clone());
            out.player_by_planet.insert(planet, pid.clone());
        }
        if !fleet.is_empty() {
            out.fleet_by_player.insert(pid.clone(), fleet.clone());
            out.fleets.insert(fleet);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assignment_rejects_unknown_behaviour_before_touching_roster() {
        let id = "missing-assignment-regression-test";
        assert_eq!(set_profile("test-replicant", Some(id.into())),
            Err(format!("Behaviour '{id}' is unavailable. Choose another Behaviour.")));
    }

    #[test]
    fn next_free_index_skips_used() {
        let mut s = VirtualPlayerStore::default();
        assert_eq!(s.next_free_index(), 1);
        s.players.push(VirtualPlayer { profile: None, index: 1, address: "a".into(), player_id: None, name: "x".into(), created_at: 0.0, role: VPlayerRole::Bait, auto_name: true, label: None });
        s.players.push(VirtualPlayer { profile: None, index: 3, address: "c".into(), player_id: None, name: "z".into(), created_at: 0.0, role: VPlayerRole::Bait, auto_name: true, label: None });
        assert_eq!(s.next_free_index(), 2);
        assert_eq!(s.launch_indices(2), [4, 5]);
        s.players[1].index = i32::MAX as u32;
        assert_eq!(s.launch_indices(2), [2, 3]);
    }

    #[test]
    fn find_by_index_address_or_player_id() {
        let mut s = VirtualPlayerStore::default();
        s.players.push(VirtualPlayer { profile: None, index: 2, address: "structs1abc".into(), player_id: Some("1-5".into()), name: "scout".into(), created_at: 0.0, role: VPlayerRole::Bait, auto_name: true, label: None });
        assert!(s.find("2").is_some());
        assert!(s.find("structs1abc").is_some());
        assert!(s.find("1-5").is_some());
        assert!(s.find("nope").is_none());
    }

    #[test]
    fn role_parse_roundtrip_and_default() {
        assert_eq!(VPlayerRole::default(), VPlayerRole::Bait);
        assert_eq!(VPlayerRole::parse("bait"), Some(VPlayerRole::Bait));
        assert_eq!(VPlayerRole::parse("PRODUCTIVE"), Some(VPlayerRole::Productive));
        assert_eq!(VPlayerRole::parse("miner"), Some(VPlayerRole::Productive));
        assert_eq!(VPlayerRole::parse("nonsense"), None);
        assert_eq!(VPlayerRole::Productive.as_str(), "productive");
    }

    #[test]
    fn role_missing_in_json_defaults_to_bait() {
        // Back-compat: an existing registry entry written before `role` existed.
        let json = r#"{"players":[{"index":1,"address":"a","player_id":"1-9","name":"old","created_at":0.0}]}"#;
        let store: VirtualPlayerStore = serde_json::from_str(json).unwrap();
        assert_eq!(store.players[0].role, VPlayerRole::Bait);
    }

    #[test]
    fn signup_guild_prefers_the_requested_guild() {
        assert_eq!(signup_guild(Some("0-4".into())), Ok("0-4".to_string()));
    }
}

// ── THE signup path ──────────────────────────────────────────────────────────

/// What one birth produced, for callers that count.
#[derive(Debug, Clone, Serialize)]
pub struct Spawned {
    pub index: u32,
    pub name: String,
    pub address: String,
    /// None while the chain has not assigned an id yet (the delegation
    /// backfill and the roster sweep adopt it later).
    pub player_id: Option<String>,
    /// Whether the bootstrap explore landed. Without it a player is an empty
    /// guild membership — no planet, no fleet, no Command Ship — until
    /// `auto_harvest` explores it.
    pub explored: bool,
}

/// The guild a signup must join: the caller's `requested` id, else the
/// primary's synced guild. Never "none": the façade only refuses a signup
/// whose guild differs from the one the active guild API serves, so an
/// unchecked signup lands in whatever guild that API happens to be.
pub fn signup_guild(requested: Option<String>) -> Result<String, String> {
    requested
        .filter(|s| !s.is_empty())
        .or_else(|| {
            crate::game_state::GAME_STATE
                .read()
                .ok()
                .and_then(|g| g.guild_id.clone())
                .filter(|s| !s.is_empty())
        })
        .ok_or_else(|| "primary's guild not synced yet; signup refused until it is".to_string())
}

// Multiple windows and the automatic replication worker can choose the same
// free slot before either signup returns. Hold the slot through registration.
static SIGNUPS: std::sync::LazyLock<std::sync::Mutex<std::collections::BTreeSet<(String, u32)>>> =
    std::sync::LazyLock::new(Default::default);

struct SignupSlot(String, u32);

impl Drop for SignupSlot {
    fn drop(&mut self) {
        SIGNUPS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&(self.0.clone(), self.1));
    }
}

fn available_index(
    used: &std::collections::BTreeSet<u32>,
    requested: Option<u32>,
) -> Result<u32, String> {
    match requested {
        Some(i) if i == 0 || i > i32::MAX as u32 => {
            Err("Choose an HD index from 1 to 2147483647.".into())
        }
        Some(i) if used.contains(&i) => Err(format!("HD index {i} is already in use.")),
        Some(i) => Ok(i),
        None => (1..=i32::MAX as u32)
            .find(|i| !used.contains(i))
            .ok_or_else(|| "No available HD index.".into()),
    }
}

pub(crate) fn signup_index(owner: &str, requested: Option<u32>) -> Result<u32, String> {
    let pending = SIGNUPS.lock().unwrap_or_else(|e| e.into_inner());
    let reg = REGISTRY.read().map_err(|_| "Roster unavailable.")?;
    if reg.owner.as_deref() != Some(owner) {
        return Err("Active roster changed.".into());
    }
    if let Some(why) = reg.write_refused() {
        return Err(format!("Player registry cannot be saved: {why}"));
    }
    if !under_cap(reg.players.len() + pending.iter().filter(|(id, _)| id == owner).count()) {
        return Err("Virtual-player cap reached.".into());
    }
    let occupied = reg
        .players
        .iter()
        .map(|p| p.index)
        .chain(
            pending
                .iter()
                .filter_map(|(id, i)| (id == owner).then_some(*i)),
        )
        .collect();
    available_index(&occupied, requested)
}

pub async fn spawn_one(
    app: &tauri::AppHandle,
    index: u32,
    name: String,
    auto_name: bool,
    role: VPlayerRole,
    profile: Option<String>,
    guild_id: Option<String>,
) -> Result<Spawned, String> {
    let owner = current_owner().ok_or("No active player.")?;
    let guild_id = signup_guild(guild_id)?;
    let signup = Signup {
        owner,
        guild_id,
        index,
        name,
        auto_name,
        role,
        profile,
    };
    signup.register(app, role != VPlayerRole::Founder).await
}

#[derive(Clone, Serialize)]
pub(crate) struct Signup {
    pub owner: String,
    pub guild_id: String,
    pub index: u32,
    pub name: String,
    pub auto_name: bool,
    pub role: VPlayerRole,
    pub profile: Option<String>,
}

impl Signup {
    pub(crate) async fn register(
        self,
        app: &tauri::AppHandle,
        explore: bool,
    ) -> Result<Spawned, String> {
        use crate::mcp::telemetry::{tlog, Sev};
        use serde_json::json;

        let Self {
            owner,
            guild_id,
            index,
            name,
            auto_name,
            role,
            profile,
        } = self;
        if current_owner().as_deref() != Some(&owner) {
            return Err("Active account changed.".into());
        }
        let _slot = {
            let mut pending = SIGNUPS.lock().unwrap_or_else(|e| e.into_inner());
            let reg = REGISTRY.read().map_err(|_| "Roster unavailable.")?;
            if reg.owner.as_ref() != Some(&owner) {
                return Err("Active roster changed.".into());
            }
            if let Some(why) = reg.write_refused() {
                return Err(format!("Player registry cannot be saved: {why}"));
            }
            if !under_cap(reg.players.len() + pending.iter().filter(|(id, _)| id == &owner).count()) {
                return Err("Virtual-player cap reached.".into());
            }
            if index == 0
                || index > i32::MAX as u32
                || reg.players.iter().any(|p| p.index == index)
                || !pending.insert((owner.clone(), index))
            {
                return Err(format!(
                    "HD index {index} is unavailable. Review the signup again."
                ));
            }
            SignupSlot(owner.clone(), index)
        };
        let data = crate::mcp::vplayer_bridge::call(
            app,
            "signup",
            json!({ "index": index, "name": name, "guild_id": guild_id, "owner": owner }),
            180,
        )
        .await?;
        let address = data
            .get("address")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let player_id = data
            .get("player_id")
            .and_then(|v| v.as_str())
            .filter(|v| !v.is_empty())
            .map(String::from);
        if address.is_empty() {
            return Err(format!("signup returned no address: {data}"));
        }
        {
            let mut active = REGISTRY.write().unwrap_or_else(|e| e.into_inner());
            // Signup can finish after a game-account switch. Record it in the
            // originating account’s registry even when it is no longer mounted.
            let mut original;
            let reg = if active.owner.as_ref() == Some(&owner) {
                &mut *active
            } else {
                original = VirtualPlayerStore::load_for(Some(&owner));
                &mut original
            };
            if player_id.as_ref() == Some(&owner)
                || reg
                    .players
                    .iter()
                    .any(|p| p.index == index || p.address == address)
            {
                return Err(format!(
                    "The identity returned for HD index {index} already exists. Check the roster."
                ));
            }
            reg.players.push(VirtualPlayer {
                index,
                address: address.clone(),
                player_id: player_id.clone(),
                name: name.clone(),
                created_at: crate::hasher::types::now_millis(),
                role,
                profile,
                auto_name,
                label: None,
            });
            reg.save().map_err(|e| {
                format!("Signup returned address {address}, but the roster could not be saved: {e}")
            })?;
        }
        let mut explored = false;
        if let Some(pid) = player_id
            .as_deref()
            .filter(|_| current_owner().as_ref() == Some(&owner))
        {
            // Started before the explore rather than after: an explore that fails
            // must not leave the player unreachable from the primary key.
            crate::mcp::delegation::grant_on_create(app, index, pid);
            // A founder holds a guild, not a planet: unexplored, no loop has
            // anything of it to mine, build, defend or sweep.
            if explore {
                match crate::mcp::tx_retry::sign_with_retry(
                    app,
                    index,
                    "/structs.structs.MsgPlanetExplore",
                    json!({ "playerId": pid, "name": crate::mcp::planet_namer::generate() }),
                    &format!("launch:{pid}"),
                )
                .await
                {
                    Ok(_) => {
                        invalidate_owned(pid);
                        explored = true;
                    }
                    Err(e) => tlog(
                        "launch",
                        Sev::Warn,
                        format!("{name} created but explore failed: {e}"),
                    ),
                }
            }
            // Its role-themed portrait, so it lands in the roster already looking
            // like its squad. Ledgered so the attempt reaches the Tx page.
            let attrs = crate::mcp::pfp::role_pfp_attrs(role.as_str(), index);
            if current_owner().as_ref() == Some(&owner) {
                let _ = crate::mcp::tx_retry::sign_with_retry(
                    app,
                    index,
                    "/structs.structs.MsgPlayerUpdatePfpClientRenderAttributes",
                    json!({ "playerId": pid, "pfpClientRenderAttributes": attrs }),
                    &format!("pfp:{pid}"),
                )
                .await;
            }
        } else if player_id.is_none() {
            tlog(
                "launch",
                Sev::Warn,
                format!("{name} created; player id pending — the backfill adopts it"),
            );
        }
        Ok(Spawned {
            index,
            name,
            address,
            player_id,
            explored,
        })
    }
}

#[cfg(test)]
mod scope_tests {
    use super::*;

    #[test]
    fn signup_index_accepts_only_free_normal_children() {
        let occupied = [1, 2, 5].into_iter().collect();
        assert_eq!(available_index(&occupied, None), Ok(3));
        assert_eq!(available_index(&occupied, Some(9)), Ok(9));
        for n in [0, 2, 5, 1 << 31, u32::MAX] {
            assert!(available_index(&occupied, Some(n)).is_err());
        }
    }

    #[test]
    fn registry_file_is_named_per_account() {
        assert_eq!(filename_for(Some("1-408")), "virtual_players.1-408.json");
        assert_eq!(filename_for(None), "virtual_players.json");
    }

    #[test]
    fn legacy_file_is_adopted_once_and_never_by_another_account() {
        // Unclaimed legacy file, no key to check: the first account adopts it.
        assert_eq!(legacy_disposition(None, Some("1-408"), None), Legacy::Adopt);
        // Claimed by the same account: still its own.
        assert_eq!(legacy_disposition(Some("1-408"), Some("1-408"), None), Legacy::Adopt);
        // Claimed by another account: a new account on the same install must not inherit it.
        assert_eq!(legacy_disposition(Some("1-408"), Some("1-2708"), None), Legacy::Ignore);
        // Unclaimed, but the signed-in mnemonic does not derive those addresses.
        assert_eq!(legacy_disposition(None, Some("1-2708"), Some(false)), Legacy::Ignore);
        assert_eq!(legacy_disposition(None, Some("1-2708"), Some(true)), Legacy::Adopt);
    }
}
