//! Doctrine versions (r24 D1; board T1 frames 4 and 4w).
//!
//! A doctrine version is a named save of the whole doctrine: the behaviour
//! profiles (`profiles.json`), the combat Orders' settings (`auto_defend`,
//! `auto_response`, `auto_raid` with Patrol's hunt list, Rebuild losses), the
//! combat lists (`combat_lists.json`), the rules of engagement, the player's
//! own rules (`doctrine_rules.json`, T1:3's `+ Rule from this moment`) and
//! Protect my own planet and fleet. Each version says who saved it (YOU,
//! AGENT, or GUILD when a member adopts a War plan) and what changed.
//!
//! How versions come to be:
//! * every revision the Orders log records for a combat Order or for Protect
//!   ([`on_revision`], called from `order_revisions::record`): a Protect flip
//!   is always its own version (`Protect on · from Settings`, CANON r10);
//!   setting changes by the same hand inside a minute fold into one;
//! * T1:3's save ([`mcp_doctrine_save`]) and a War plan's Adopt (6E, G10)
//!   through [`save_version`] / [`record_version`];
//! * Restore and Undo ([`restore`], [`undo`]), each a version of its own.
//!
//! Restore and Undo are local writes (Signs: none). They never touch Protect:
//! its one home is Settings (CANON r9); a version only records its state.
//! Nor do they flip an Order's switch (`enabled`): switches live in the Orders
//! band. While Patrol is held its hunt list stays in the hold.
//!
//! Doctrine and its replays are private: everything here stays on this
//! machine.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::order_revisions;

const FILE: &str = "doctrine_versions.json";
const RULES_FILE: &str = "doctrine_rules.json";
const CAP: usize = 200;
/// Setting changes by the same hand this close together are one version.
const FOLD_MS: f64 = 60_000.0;
/// The Orders whose settings are doctrine (the Military room's five).
pub const DOCTRINE_ORDERS: &[&str] = &["defend", "response", "raid", "patrol", "rebuild_losses"];

// ── The player's own rules (T1:3) ────────────────────────────────────────────

/// A condition of a player-written rule, read from the record it was built
/// at (`When · from the record at …`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Cond {
    /// A raid on your planet opens.
    RaidOpens,
    /// Your fleet is away.
    FleetAway,
    /// Your Command Ship stands in this ambit.
    CommandIn { ambit: String },
    /// Your Extractor is within this many minutes of ripe (D3).
    ExtractorNearRipe { minutes: u32 },
    /// The raider is a Rival.
    RaiderRival,
}

/// What a player rule does when it fires.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Then {
    /// Bring your fleet home.
    Recall,
    /// Bring your fleet home, then shoot his Command Ship.
    RecallShoot,
    /// Bring your fleet home, then guard `ward` with `guard`.
    RecallGuard { guard: String, ward: String },
}

/// A rule the player wrote (frame 3's Ticket). Its name is stable and comes
/// from its act (`Guard the Extractor`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlayerRule {
    pub name: String,
    /// The Order that runs it (`response`).
    #[serde(rename = "loop")]
    pub order: String,
    pub when: Vec<Cond>,
    pub then: Then,
    /// `response` (signs as you at its next scan) or `you` (waits for you).
    pub who: String,
    /// Its place in Response's steps (1-based).
    #[serde(default)]
    pub place: Option<u32>,
    /// It runs only with Protect my own planet and fleet on.
    #[serde(default)]
    pub needs_protect: bool,
    /// The fight it was built from (`Nov 18 · 2,399,190`).
    #[serde(default)]
    pub from_record: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PlayerRules {
    pub rules: Vec<PlayerRule>,
    /// Built-in steps a player rule covers (`Bring it home`).
    pub retired: Vec<String>,
}

static RULES: LazyLock<Mutex<PlayerRules>> = LazyLock::new(|| {
    Mutex::new(if cfg!(test) { PlayerRules::default() } else { crate::mcp::config_store::load_config(RULES_FILE) })
});

/// The player's rules in force.
pub fn player_rules() -> PlayerRules {
    RULES.lock().map(|r| r.clone()).unwrap_or_default()
}

fn set_player_rules(r: PlayerRules) {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(RULES_FILE, &r);
    }
    if let Ok(mut g) = RULES.lock() {
        *g = r;
    }
}

// ── D3: ripeness ─────────────────────────────────────────────────────────────

/// Blocks until a work clock anchored at `anchor` is ripe at the proof bar
/// `target` (`mirror::rules::ready_height`), at height `now`. `Some(0)` when
/// ripe already; `None` when no age gets there. Pure.
pub fn blocks_to_ripe(anchor: u64, now: u64, range: u64, target: u64) -> Option<u64> {
    crate::mirror::rules::ready_height(anchor, range, target).map(|r| r.saturating_sub(now))
}

/// Is a clock within `minutes` of ripe (and not ripe yet)? Pure.
pub fn within_of_ripe(anchor: u64, now: u64, range: u64, target: u64, minutes: u32, block_ms: f64) -> Option<bool> {
    let left = blocks_to_ripe(anchor, now, range, target)?;
    if block_ms <= 0.0 {
        return None;
    }
    Some(left > 0 && (left as f64) * block_ms <= minutes as f64 * 60_000.0)
}

/// The planet's mine clock against Harvest's bar, from the snapshot. `None`
/// when a fact is not read (never a guess).
pub fn extractor_near_ripe(planet: &str, minutes: u32) -> Option<bool> {
    let target = crate::mcp::auto_harvest::get().difficulty_threshold;
    let (anchor, height, type_ids) = crate::mcp::perception::with_snapshot(|s| {
        let anchor = s.planet_attr(planet, "blockStartOreMine")?;
        let ids: Vec<String> = s
            .structs
            .values()
            .filter(|r| r.location_type == "planet" && r.location_id == planet)
            .map(|r| r.type_id.clone())
            .collect();
        Some((anchor, s.height, ids))
    })??;
    let range = {
        let gs = crate::game_state::GAME_STATE.read().ok()?;
        type_ids
            .iter()
            .filter_map(|t| t.parse::<u64>().ok())
            .filter_map(|id| gs.struct_types.values().find(|t| t.id == id).map(|t| t.ore_mining_difficulty))
            .find(|r| *r > 0)?
    };
    within_of_ripe(anchor, height, range, target, minutes, crate::mcp::record_hooks::block_ms())
}

// ── The snapshot ─────────────────────────────────────────────────────────────

/// Everything a version keeps. Each part is its module's own document.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Snapshot {
    pub profiles: Value,
    pub lists: Value,
    pub defend: Value,
    pub response: Value,
    pub raid: Value,
    pub rebuild: Value,
    pub roe: Value,
    pub rules: Value,
    pub protect: bool,
}

fn val<T: Serialize>(t: T) -> Value {
    serde_json::to_value(t).unwrap_or(Value::Null)
}

fn policy_doc(name: &str) -> Value {
    let (enabled, config) = crate::mcp::policy::POLICY_ENGINE
        .read()
        .ok()
        .and_then(|e| e.policy_state(name))
        .unwrap_or((false, json!({})));
    json!({ "enabled": enabled, "config": config })
}

/// The doctrine as it stands.
pub fn capture() -> Snapshot {
    use crate::mcp::*;
    Snapshot {
        profiles: val(profile::store()),
        lists: val(combat_lists::get()),
        defend: val(auto_defend::get()),
        response: val(auto_response::get()),
        raid: val(auto_raid::get()),
        rebuild: policy_doc("auto_rebuild_losses"),
        roe: policy_doc("rules_of_engagement"),
        rules: val(player_rules()),
        protect: protect::on(),
    }
}

/// Overlay `doc` on `cur`, keeping the keys a doctrine never writes. Pure.
fn overlay(cur: Value, doc: &Value, keep: &[&str]) -> Value {
    let mut v = cur;
    if let (Some(m), Some(d)) = (v.as_object_mut(), doc.as_object()) {
        for (k, x) in d {
            if !keep.contains(&k.as_str()) {
                m.insert(k.clone(), x.clone());
            }
        }
    }
    v
}

const HUNT_KEYS: &[&str] = &["hunt_guilds", "hunt_bots_only", "hunt_skips_rest", "hunt_only"];

/// Write a snapshot back, every part through its own module, as one change
/// the Orders log does not record (its own version says what happened).
/// Never writes Protect or an Order's switch.
pub fn apply(s: &Snapshot) -> Result<(), String> {
    use crate::mcp::*;
    let parse = |what: &str, v: Value| -> Result<Value, String> {
        if v.is_null() {
            Err(format!("the version has no {what}"))
        } else {
            Ok(v)
        }
    };
    let profiles: profile::ProfileStore = serde_json::from_value(parse("profiles", s.profiles.clone())?).map_err(|e| e.to_string())?;
    let lists: combat_lists::CombatLists = serde_json::from_value(parse("lists", s.lists.clone())?).map_err(|e| e.to_string())?;
    let defend: auto_defend::AutoDefendConfig =
        serde_json::from_value(overlay(val(auto_defend::get()), &s.defend, &["enabled"])).map_err(|e| e.to_string())?;
    let response: auto_response::AutoResponseConfig =
        serde_json::from_value(overlay(val(auto_response::get()), &s.response, &["enabled"])).map_err(|e| e.to_string())?;
    let mut keep_raid = vec!["enabled"];
    if order_book::is_held("patrol") {
        keep_raid.extend_from_slice(HUNT_KEYS);
    }
    let raid: auto_raid::AutoRaidConfig =
        serde_json::from_value(overlay(val(auto_raid::get()), &s.raid, &keep_raid)).map_err(|e| e.to_string())?;
    let rules: PlayerRules = if s.rules.is_null() { PlayerRules::default() } else { serde_json::from_value(s.rules.clone()).map_err(|e| e.to_string())? };
    order_revisions::without_revision(|| {
        // Only what differs is written: a restore that changes the lists
        // leaves the profiles' file alone.
        if val(profile::store()) != val(&profiles) {
            profile::replace_store(profiles);
        }
        if val(combat_lists::get()) != val(&lists) {
            combat_lists::replace(lists);
        }
        auto_defend::set(defend);
        auto_response::set(response);
        auto_raid::set(raid);
        if let Ok(mut e) = policy::POLICY_ENGINE.write() {
            for (name, doc) in [("auto_rebuild_losses", &s.rebuild), ("rules_of_engagement", &s.roe)] {
                if let Some(cfg) = doc.get("config").filter(|c| !c.is_null()) {
                    let live = e.policy_state(name).map(|(on, _)| on).unwrap_or(false);
                    let on = if name == "rules_of_engagement" { doc.get("enabled").and_then(|v| v.as_bool()).unwrap_or(live) } else { live };
                    e.set_policy(name, on, Some(cfg.clone()));
                }
            }
        }
        set_player_rules(rules);
    });
    crate::mcp::schedule::mark_dirty();
    Ok(())
}

/// Field-level lines between two snapshots, in doctrine words where the
/// field is known (`Raid · min_score 40 → 50`). Pure.
pub fn diff_lines(a: &Snapshot, b: &Snapshot) -> Vec<String> {
    let mut out = Vec::new();
    for (part, x, y) in [
        ("Defend", &a.defend, &b.defend),
        ("Response", &a.response, &b.response),
        ("Raid", &a.raid, &b.raid),
        ("Rebuild losses", &a.rebuild, &b.rebuild),
        ("Rules of engagement", &a.roe, &b.roe),
        ("Lists", &a.lists, &b.lists),
        ("Profiles", &a.profiles, &b.profiles),
        ("Rules", &a.rules, &b.rules),
    ] {
        for c in order_revisions::diff(x, y) {
            if c.path == "enabled" || c.path.ends_with("tally_rev") {
                continue;
            }
            let part = if part == "Raid" && HUNT_KEYS.iter().any(|k| c.path == *k) { "Patrol" } else { part };
            let w = |v: &Option<Value>| v.as_ref().map(|v| v.to_string().trim_matches('"').to_string()).unwrap_or_else(|| "none".into());
            out.push(format!("{part} · {} {} → {}", c.path, w(&c.from), w(&c.to)));
        }
    }
    if a.protect != b.protect {
        out.push(crate::mcp::protect::words(b.protect, None));
    }
    out
}

// ── Versions ─────────────────────────────────────────────────────────────────

/// Who saved a version.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Author {
    You,
    Agent,
    Guild,
}

impl Author {
    pub fn as_str(self) -> &'static str {
        match self {
            Author::You => "YOU",
            Author::Agent => "AGENT",
            Author::Guild => "GUILD",
        }
    }
    fn of(actor: &str) -> Author {
        match actor {
            "AGENT" => Author::Agent,
            "GUILD" => Author::Guild,
            _ => Author::You,
        }
    }
}

/// Who saved it and from where: `Source::guild("adopted War plan v3", "from Vesk, rank 3")`.
#[derive(Clone, Debug)]
pub struct Source {
    pub by: Author,
    /// Where it came from, after the words (`from Vesk, rank 3`).
    pub via: Option<String>,
}

impl Source {
    pub fn you() -> Self {
        Source { by: Author::You, via: None }
    }
    pub fn agent() -> Self {
        Source { by: Author::Agent, via: None }
    }
    pub fn guild(via: impl Into<String>) -> Self {
        Source { by: Author::Guild, via: Some(via.into()) }
    }
    /// Whoever is acting now (YOU, or AGENT inside a tool call).
    pub fn acting() -> Self {
        Source { by: Author::of(crate::mcp::feed::acting_actor().as_str()), via: None }
    }
}

/// One setting a save changes: `path` into the snapshot (`raid.rivals_first`,
/// `lists.rival_guilds`), its new value, and the line the version shows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Setting {
    pub words: String,
    pub path: String,
    pub to: Value,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Version {
    pub v: u32,
    pub at_ms: f64,
    /// YOU · AGENT · GUILD; empty for the first version (the doctrine as found).
    pub by: String,
    /// `adopted War plan v3 · 4 settings`, `Protect on · from Settings`.
    pub words: String,
    /// What changed, one line each.
    #[serde(default)]
    pub lines: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub via: Option<String>,
    /// The Orders log revision behind it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order_rev: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restores: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undoes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undone_by: Option<u32>,
    /// A Protect flip (never folded into another version).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub protect_flip: bool,
    pub snapshot: Snapshot,
}

impl Version {
    /// The row the windows read: everything but the snapshot, plus Protect's
    /// state and the Undo it offers.
    pub fn view(&self) -> Value {
        let mut v = json!({
            "v": self.v, "at_ms": self.at_ms, "by": self.by, "words": self.words, "lines": self.lines,
            "protect": self.snapshot.protect,
            // What a replay of this version needs: its own hulls in Response,
            // and the player's rules (T1:2–4).
            "own_hulls": self.snapshot.response.get("include_primary_shooters").cloned().unwrap_or(Value::Null),
            "rules": self.snapshot.rules.get("rules").cloned().unwrap_or(json!([])),
            "retired": self.snapshot.rules.get("retired").cloned().unwrap_or(json!([])),
        });
        for (k, x) in [("via", self.via.as_ref().map(|s| json!(s))), ("restores", self.restores.map(|n| json!(n))), ("undoes", self.undoes.map(|n| json!(n))), ("undone_by", self.undone_by.map(|n| json!(n))), ("order_rev", self.order_rev.map(|n| json!(n)))] {
            if let Some(x) = x {
                v[k] = x;
            }
        }
        if self.undoes.is_none() && self.undone_by.is_none() && self.v > 1 {
            v["undo"] = json!({ "v": self.v });
        }
        v
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Store {
    versions: Vec<Version>,
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| Mutex::new(if cfg!(test) { Store::default() } else { crate::mcp::config_store::load_config(FILE) }));

fn store() -> std::sync::MutexGuard<'static, Store> {
    STORE.lock().unwrap_or_else(|e| e.into_inner())
}

fn persist(s: &Store) {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(FILE, s);
    }
}

fn push(s: &mut Store, mut v: Version) -> Version {
    v.v = s.versions.last().map(|x| x.v).unwrap_or(0) + 1;
    s.versions.push(v.clone());
    if s.versions.len() > CAP {
        let drop = s.versions.len() - CAP;
        // Keep the first version (the baseline every record starts from).
        s.versions.drain(1..1 + drop);
    }
    v
}

/// The first version, once: the doctrine as found, stamped `at_ms` (the
/// moment of the first change it precedes, so it never reads as later).
fn baseline_in(s: &mut Store, snap: Snapshot, at_ms: f64) {
    if s.versions.is_empty() {
        push(s, Version {
            v: 0, at_ms, by: String::new(), words: "as found".into(), lines: Vec::new(), via: None,
            order_rev: None, restores: None, undoes: None, undone_by: None, protect_flip: false, snapshot: snap,
        });
    }
}

/// At launch: the doctrine as found is the first version, once.
pub fn start() {
    let snap = capture();
    let mut s = store();
    if s.versions.is_empty() {
        baseline_in(&mut s, snap, now_millis());
        persist(&s);
    } else if repair_baseline(&mut s) {
        persist(&s);
    }
}

/// A store from before the baseline took its first change's time can hold
/// `as found` stamped after v2 (a span lived backwards). Pull it back. Pure.
fn repair_baseline(s: &mut Store) -> bool {
    match (s.versions.first().map(|v| v.at_ms), s.versions.get(1).map(|v| v.at_ms)) {
        (Some(a), Some(b)) if a > b => {
            s.versions[0].at_ms = b;
            true
        }
        _ => false,
    }
}

/// Every version, oldest first.
pub fn versions() -> Vec<Version> {
    store().versions.clone()
}

/// The version in force (the newest).
pub fn current() -> Option<Version> {
    store().versions.last().cloned()
}

/// The version in force at `at_ms`.
pub fn in_force_at(at_ms: f64) -> Option<Version> {
    let s = store();
    s.versions.iter().rev().find(|v| v.at_ms <= at_ms).or_else(|| s.versions.first()).cloned()
}

fn record(words: String, lines: Vec<String>, src: &Source, snap: Snapshot, extra: impl FnOnce(&mut Version)) -> Version {
    let mut s = store();
    let now = now_millis();
    baseline_in(&mut s, snap.clone(), now);
    let mut v = Version {
        v: 0, at_ms: now, by: src.by.as_str().into(), words, lines, via: src.via.clone(),
        order_rev: None, restores: None, undoes: None, undone_by: None, protect_flip: false, snapshot: snap,
    };
    extra(&mut v);
    let v = push(&mut s, v);
    persist(&s);
    v
}

/// The Orders log recorded a revision: a combat Order's settings or Protect
/// changed. Save it as a version (Protect always its own; settings by the
/// same hand inside a minute fold into the newest). Called with the Orders
/// log locked: reads the live settings, never the log.
pub fn on_revision(r: &order_revisions::Revision) {
    let protect = r.order_id == crate::mcp::protect::DOC_ID;
    if !protect && !DOCTRINE_ORDERS.contains(&r.order_id.as_str()) {
        return;
    }
    let snap = capture();
    let mut s = store();
    baseline_in(&mut s, snap.clone(), r.at_ms);
    let by = Author::of(&r.actor).as_str();
    if !protect {
        if let Some(last) = s.versions.last_mut() {
            let foldable = last.v > 1
                && !last.protect_flip
                && last.by == by
                && last.restores.is_none()
                && last.undoes.is_none()
                && last.order_rev.is_some()
                && r.at_ms - last.at_ms < FOLD_MS;
            if foldable {
                last.lines.push(r.words.clone());
                last.words = last.lines.join(" · ");
                last.order_rev = Some(r.rev);
                last.snapshot = snap;
                persist(&s);
                return;
            }
        }
    }
    let v = Version {
        v: 0, at_ms: r.at_ms, by: by.into(), words: r.words.clone(), lines: vec![r.words.clone()], via: None,
        order_rev: Some(r.rev), restores: None, undoes: None, undone_by: None, protect_flip: protect, snapshot: snap,
    };
    push(&mut s, v);
    persist(&s);
}

/// Apply `settings` (paths into the snapshot) and save the result as one
/// version, by `source`, worded `label`. The API a War plan's Adopt writes
/// through (6E, G10): `save_version(four settings, "adopted War plan v3 · 4
/// settings", Source::guild("from Vesk, rank 3"))`. A local write: nothing
/// is signed.
pub fn save_version(settings: Vec<Setting>, label: &str, source: Source) -> Result<Version, String> {
    let before = capture();
    let mut doc = val(&before);
    for st in &settings {
        if st.path.split('.').next().is_none_or(|p| p == "protect") {
            return Err("Protect my own planet and fleet is set in Settings, not by a doctrine version".into());
        }
        if order_revisions::get_path(&doc, st.path.split('.').next().unwrap_or("")).is_none() {
            return Err(format!("no doctrine setting '{}'", st.path));
        }
        order_revisions::set_path(&mut doc, &st.path, Some(&st.to));
    }
    let after: Snapshot = serde_json::from_value(doc).map_err(|e| e.to_string())?;
    apply(&after)?;
    let lines: Vec<String> = settings.iter().map(|s| s.words.clone()).collect();
    Ok(record(label.to_string(), lines, &source, capture(), |_| {}))
}

/// Save the doctrine as it stands now as a version: for a caller that made
/// its writes through the modules' own setters.
pub fn record_version(lines: Vec<String>, label: &str, source: Source) -> Version {
    record(label.to_string(), lines, &source, capture(), |_| {})
}

/// Restore version `n`: its settings, lists, profiles and rules come back
/// (Protect and the Orders' switches stay as they are). A version of its
/// own, with an Undo.
pub fn restore(n: u32, source: Source) -> Result<Version, String> {
    let target = store().versions.iter().find(|v| v.v == n).cloned().ok_or_else(|| format!("no doctrine v{n}"))?;
    let before = capture();
    apply(&target.snapshot)?;
    let after = capture();
    let lines = diff_lines(&before, &after);
    Ok(record(format!("Restore v{n}"), lines, &source, after, |v| v.restores = Some(n)))
}

/// Undo version `n`: put back the doctrine as it stood before it (the
/// version before it), as a version of its own. Protect stays as it is.
pub fn undo(n: u32, source: Source) -> Result<Version, String> {
    let (orig, prior) = {
        let s = store();
        let i = s.versions.iter().position(|v| v.v == n).ok_or_else(|| format!("no doctrine v{n}"))?;
        let orig = s.versions[i].clone();
        if orig.undoes.is_some() {
            return Err(format!("v{n} is an undo"));
        }
        if let Some(by) = orig.undone_by {
            return Err(format!("v{n} was already undone by v{by}"));
        }
        let prior = i.checked_sub(1).map(|j| s.versions[j].clone()).ok_or("the first version has nothing before it")?;
        (orig, prior)
    };
    let before = capture();
    apply(&prior.snapshot)?;
    let after = capture();
    let lines = diff_lines(&before, &after);
    let v = record(format!("Undo v{n}"), lines, &source, after, |v| v.undoes = Some(n));
    let mut s = store();
    if let Some(o) = s.versions.iter_mut().find(|x| x.v == orig.v) {
        o.undone_by = Some(v.v);
    }
    persist(&s);
    Ok(v)
}

/// Save a player rule (T1:3's Ticket): add it, retire what it covers, and
/// save the doctrine as a version. A local write: Signs none now.
pub fn save_rule(rule: PlayerRule, retire: Option<String>, source: Source) -> Result<Version, String> {
    if rule.name.trim().is_empty() {
        return Err("a rule needs a name".into());
    }
    let mut r = player_rules();
    r.rules.retain(|x| x.name != rule.name);
    let mut lines = vec![format!("{} added", rule.name)];
    if let Some(old) = retire.filter(|s| !s.trim().is_empty()) {
        if !r.retired.contains(&old) {
            r.retired.push(old.clone());
        }
        lines.push(format!("{old} retired"));
    }
    if rule.needs_protect && !crate::mcp::protect::on() {
        lines.push(format!("waits for {}", crate::mcp::protect::words(false, None).replace("Protect", "Protect my own planet and fleet").replace(" off", " (off)")));
    }
    r.rules.push(rule);
    order_revisions::without_revision(|| set_player_rules(r));
    let words = lines.join(" · ");
    Ok(record(words, lines, &source, capture(), |_| {}))
}

// ── The record lived under each version ──────────────────────────────────────

/// What our armada's record holds for `[from_ms, to_ms)`, from the rollup.
/// `heard: false` (and nulls) when no slot of the span was written: no
/// record is never zeros.
pub fn lived(conn: &rusqlite::Connection, owners: &[String], from_ms: f64, to_ms: f64) -> Result<Value, String> {
    use crate::mcp::rollup;
    let first = rollup::slot_start(from_ms);
    let written = rollup::written_slots(conn, first, to_ms as i64 + 1)?;
    let rows = rollup::read_owner_slots(conn, owners, first, to_ms as i64 + 1)?;
    if written.is_empty() && rows.is_empty() {
        return Ok(json!({ "heard": false }));
    }
    let mut sum = std::collections::BTreeMap::<String, f64>::new();
    for (_, m) in rows {
        for (k, v) in m {
            *sum.entry(k).or_default() += v;
        }
    }
    let g = |k: &str| sum.get(k).copied().unwrap_or(0.0);
    let by_sent = ["raids_by_landed", "raids_by_defeated", "raids_by_left", "raids_by_voided"].iter().map(|k| g(k)).sum::<f64>();
    let on_total = ["raids_on_landed", "raids_on_repelled", "raids_on_left", "raids_on_voided"].iter().map(|k| g(k)).sum::<f64>();
    Ok(json!({
        "heard": true,
        "by_sent": by_sent, "by_landed": g("raids_by_landed"),
        "on_total": on_total, "on_repelled": g("raids_on_repelled"), "on_left": g("raids_on_left"), "on_landed": g("raids_on_landed"),
        "ore_lost": g("ore_seized_out"),
        "erased_by_us_blocks": g("erased_blocks_dealt"), "erased_on_us_blocks": g("erased_blocks_by_fire"),
        "hulls_lost": g("hulls_lost"),
    }))
}

fn window_ms(w: Option<&str>) -> f64 {
    match w.unwrap_or("14d") {
        "24h" => 86_400_000.0,
        "7d" => 7.0 * 86_400_000.0,
        "30d" => 30.0 * 86_400_000.0,
        _ => 14.0 * 86_400_000.0,
    }
}

// ── Reads for Military › Doctrine ────────────────────────────────────────────

fn counts_since(from_ms: f64, to_ms: f64) -> Value {
    crate::mcp::telemetry::read_conn()
        .and_then(|c| crate::mcp::telemetry::decision_counts(&c, from_ms, to_ms))
        .unwrap_or_else(|_| json!({}))
}

/// Raid's next picks and the Rivals it stopped, from the last scan's board.
fn picks() -> Value {
    use crate::mcp::auto_raid;
    let cfg = auto_raid::get();
    let board = auto_raid::target_board();
    let rival = |p: &str| crate::mcp::combat_lists::is_rival(p);
    let next: Vec<Value> = auto_raid::ordered_picks(&board, &cfg, &rival)
        .into_iter()
        .take(3)
        .map(|c| json!({ "player": c.player_id.as_str(), "name": c.name, "planet": c.planet_id, "score": c.score }))
        .collect();
    let stopped: Vec<Value> = board
        .iter()
        .filter(|c| rival(c.player_id.as_str()))
        .filter_map(|c| auto_raid::held_by(c, &cfg).map(|(rule, why)| json!({ "player": c.player_id.as_str(), "name": c.name, "rule": rule, "why": why, "score": c.score })))
        .collect();
    json!({ "next": next, "stopped": stopped })
}

fn captains() -> Value {
    let v = crate::mcp::variance::get();
    let t = v.for_role(Some(crate::mcp::virtual_players::VPlayerRole::Raider));
    json!({ "enabled": v.enabled, "preset": val(v.preset), "temperature": t.temperature, "mistake_rate": t.mistake_rate, "hesitate_min_ms": t.hesitate_min_ms, "hesitate_max_ms": t.hesitate_max_ms })
}

/// Military › Doctrine (T1:1): the version in force, its settings, what each
/// rule did over the window, Raid's picks, the captains and Protect.
pub fn doctrine_view(window: Option<&str>) -> Value {
    let now = now_millis();
    let cur = current();
    let from = match window {
        Some("since") => cur.as_ref().map(|v| v.at_ms).unwrap_or(now - window_ms(None)),
        w => now - window_ms(w),
    };
    let snap = capture();
    // Patrol's guilds by name (the game stats' guild list; an unknown one stays its id).
    let mut hunted: Vec<String> = snap.raid.get("hunt_guilds").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default();
    hunted.extend(crate::mcp::order_book::patrol_stash().unwrap_or_default());
    let gs = crate::mcp::game_stats::snapshot();
    let guild_names: serde_json::Map<String, Value> = hunted
        .iter()
        .filter_map(|g| {
            let n = gs.get("guilds")?.as_array()?.iter().find(|x| x.get("guild_id").and_then(|v| v.as_str()) == Some(g.as_str()))?.get("name")?.as_str()?.to_string();
            Some((g.clone(), json!(n)))
        })
        .collect();
    json!({
        "private": true,
        "guild_names": guild_names,
        "version": cur.as_ref().map(|v| v.view()),
        "window": window.unwrap_or("14d"),
        "from_ms": from,
        "counts": counts_since(from, now),
        "settings": { "raid": snap.raid, "defend": snap.defend, "response": snap.response, "roe": snap.roe, "rules": snap.rules },
        "patrol_held": crate::mcp::order_book::is_held("patrol"),
        // While held, the hunt list waits in the hold (Resume restores it).
        "patrol_stash": crate::mcp::order_book::patrol_stash(),
        "protect": crate::mcp::protect::view(),
        "picks": picks(),
        "captains": captains(),
        "lists": crate::mcp::combat_lists::snapshot_json(),
    })
}

/// Military › Doctrine › Versions (T1:4): every version with the record
/// lived under it (newest first).
pub fn versions_view() -> Value {
    let vs = versions();
    let now = now_millis();
    let owners: Vec<String> = crate::mcp::rollup::ours_live().team.into_iter().collect();
    let conn = crate::mcp::telemetry::read_conn().ok();
    let rows: Vec<Value> = vs
        .iter()
        .enumerate()
        .map(|(i, v)| {
            let until = vs.get(i + 1).map(|n| n.at_ms).unwrap_or(now);
            let mut row = v.view();
            row["until_ms"] = json!(until);
            row["current"] = json!(i + 1 == vs.len());
            row["lived"] = conn.as_ref().and_then(|c| lived(c, &owners, v.at_ms, until).ok()).unwrap_or(json!({ "heard": false }));
            row
        })
        .rev()
        .collect();
    json!({ "versions": rows, "protect": crate::mcp::protect::view(), "private": true, "block_secs": crate::mcp::record_hooks::block_ms() / 1000.0 })
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `{window?: 24h|7d|14d|since}` → T1:1's read.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine(window: Option<String>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || doctrine_view(window.as_deref())).await.map_err(|e| e.to_string())
}

/// T1:4's versions, newest first, each with its lived record.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_versions() -> Result<Value, String> {
    tokio::task::spawn_blocking(versions_view).await.map_err(|e| e.to_string())
}

/// The decisions about one object in a span (a fight's rows).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_decisions(from_ms: f64, to_ms: f64, subject: Option<String>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        let c = crate::mcp::telemetry::read_conn()?;
        let rows = crate::mcp::telemetry::decisions_in(&c, from_ms, to_ms, subject.as_deref(), 2000)?;
        Ok::<Value, String>(json!({ "rows": rows, "version": in_force_at(from_ms).map(|v| v.view()) }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// T1:3's save: `{rule, retire?}` → the new version. A local write.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_save(window: tauri::WebviewWindow, rule: Value, retire: Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    save_impl(rule, retire).await
}

pub async fn save_impl(rule: Value, retire: Option<String>) -> Result<Value, String> {
    let rule: PlayerRule = serde_json::from_value(rule).map_err(|e| format!("not a rule: {e}"))?;
    let src = Source::acting();
    tokio::task::spawn_blocking(move || save_rule(rule, retire, src).map(|v| v.view())).await.map_err(|e| e.to_string())?
}

/// Restore version `v`. A local write, with its own Undo.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_restore(window: tauri::WebviewWindow, v: u32) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    restore_impl(v).await
}

pub async fn restore_impl(v: u32) -> Result<Value, String> {
    let src = Source::acting();
    tokio::task::spawn_blocking(move || restore(v, src).map(|x| x.view())).await.map_err(|e| e.to_string())?
}

/// Undo version `v` (a save, a restore or a setting change).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_undo(window: tauri::WebviewWindow, v: u32) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    undo_impl(v).await
}

pub async fn undo_impl(v: u32) -> Result<Value, String> {
    let src = Source::acting();
    tokio::task::spawn_blocking(move || undo(v, src).map(|x| x.view())).await.map_err(|e| e.to_string())?
}

/// The newest arrival at or before `height` in a planet's activity rows. Pure.
pub fn arrival_at(rows: &[Value], height: u64) -> Option<u64> {
    rows.iter()
        .filter(|r| r.get("category").and_then(|c| c.as_str()) == Some("fleet_arrive"))
        .filter_map(|r| crate::mcp::types::numeric_u64(r.get("block_height")))
        .filter(|b| *b <= height)
        .max()
}

/// D4: a recorded fight's inputs for SimRaid at a past height: the planet
/// as the chain held it at `height` (pinned reads), the recorded acts from
/// the planet's activity log, and the doctrine in force then.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_replay(planet: String, height: u64, horizon: Option<u64>) -> Result<Value, String> {
    let planet = crate::mcp::types::PlanetId::parse(&planet).map_err(|_| format!("'{planet}' is not a planet id"))?.to_string();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    // The activity log around the moment: the arrival at or before it starts
    // the fight (a door may pin a later block: a shot, the landing).
    let reach = height.saturating_sub(2_000);
    let mut rows: Vec<Value> = Vec::new();
    for page in 1..=20u32 {
        let Ok(p) = client.guild.planet_activity_by_planet(&planet, page).await else { break };
        let more = p.has_more;
        let mut older = false;
        for item in p.items {
            let b = crate::mcp::types::numeric_u64(item.get("block_height")).unwrap_or(0);
            if b < reach {
                older = true;
                continue;
            }
            rows.push(item);
        }
        if older || !more {
            break;
        }
    }
    let start = arrival_at(&rows, height).unwrap_or(height);
    let to = start.max(height) + horizon.unwrap_or(120).min(2_000);
    let mut snap = crate::mirror::backtest::simraid_at(&client, &planet, start).await?;
    let recorded = crate::mcp::spectator::recorded_acts(&rows, start, to);
    let height = start;
    if let (Some(m), Some(r)) = (snap.as_object_mut(), recorded.get("raider")) {
        if m.get("raider_id").is_none_or(|v| v.is_null()) {
            m.insert("raider_id".into(), r.get("id").cloned().unwrap_or(Value::Null));
            m.insert("raiding_fleet".into(), r.get("fleet").cloned().unwrap_or(Value::Null));
        }
    }
    let at_ms = recorded.get("t_ms").and_then(|v| v.as_f64());
    // Names for the two players (the windows draw names, never bare ids).
    let mut names = serde_json::Map::new();
    for id in [snap.get("owner"), snap.get("raider_id")].into_iter().flatten().filter_map(|v| v.as_str()) {
        names.insert(id.to_string(), json!(crate::mcp::feed::name_of(id)));
    }
    Ok(json!({
        "planet": planet, "height": height, "to": to, "snapshot": snap, "recorded": recorded, "names": names,
        "version": at_ms.and_then(in_force_at).map(|v| v.view()), "private": true,
    }))
}

/// The raids on our planets that ended in `[from_ms, to_ms)`, from the
/// record's `raid_status` frames (seven days of them): `{planet, block,
/// status, outcome, defender, fleet, t_ms}`, newest first. Pure over the
/// connection; `team` is our players.
pub fn fights(conn: &rusqlite::Connection, team: &std::collections::HashSet<String>, from_ms: f64, to_ms: f64) -> Result<Vec<Value>, String> {
    let mut st = conn
        .prepare("SELECT ts_ms, detail FROM grass_events WHERE category = 'raid_status' AND ts_ms >= ?1 AND ts_ms < ?2 ORDER BY ts_ms DESC LIMIT 5000")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, Option<String>>(1)?)))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        let (ts, d) = r.map_err(|e| e.to_string())?;
        let d: Value = d.and_then(|x| serde_json::from_str(&x).ok()).unwrap_or(Value::Null);
        let s = |k: &str| d.get(k).and_then(|v| v.as_str()).map(String::from);
        let (Some(status), Some(defender)) = (s("status"), s("player_id")) else { continue };
        let Some((_, on)) = crate::mcp::rollup::raid_outcome(&status) else { continue };
        if !team.contains(&defender) {
            continue;
        }
        out.push(json!({
            "t_ms": ts, "planet": s("planet_id"), "block": crate::mcp::types::numeric_u64(d.get("block_height")),
            "status": status, "outcome": on.trim_start_matches("raids_on_"), "defender": defender, "fleet": s("fleet_id"),
            "ore": crate::mcp::types::numeric_u64(d.get("seized_ore")),
        }));
    }
    Ok(out)
}

/// `{window?}` → the raids on our planets the record holds (up to 7 days).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_doctrine_fights(window: Option<String>) -> Result<Value, String> {
    tokio::task::spawn_blocking(move || {
        let now = now_millis();
        let span = window_ms(window.as_deref()).min(7.0 * 86_400_000.0);
        let team = crate::mcp::rollup::ours_live().team;
        let c = crate::mcp::telemetry::read_conn()?;
        Ok::<Value, String>(json!({ "fights": fights(&c, &team, now - span, now)?, "from_ms": now - span }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reset() {
        *store() = Store::default();
        set_player_rules(PlayerRules::default());
        crate::mcp::combat_lists::set_for_test(Default::default());
    }

    /// The first change on an empty store: `as found` never reads as later
    /// than the version after it, and a store that already does is repaired.
    #[test]
    fn as_found_never_follows_the_first_change() {
        let _l = crate::mcp::order_book::test_lock();
        reset();
        let r: order_revisions::Revision = serde_json::from_value(json!({
            "rev": 1, "at_ms": 1_000.0, "actor": "YOU", "order_id": crate::mcp::protect::DOC_ID, "order": "Protect",
            "words": "Protect on · default", "changes": []
        }))
        .unwrap();
        on_revision(&r);
        let v = versions();
        assert_eq!(v.len(), 2);
        assert!(v[0].at_ms <= v[1].at_ms, "as found {} then v2 {}", v[0].at_ms, v[1].at_ms);
        // A store written before the fix: as found stamped after v2.
        let mut s = Store::default();
        s.versions = v.clone();
        s.versions[0].at_ms = 5_000.0;
        assert!(repair_baseline(&mut s));
        assert_eq!(s.versions[0].at_ms, 1_000.0);
        assert!(!repair_baseline(&mut s), "once");
    }

    /// r24 D1: a version round-trips profiles, lists, Response/Defend/Raid
    /// settings, the rules of engagement and Protect: capture → apply →
    /// capture reads the same doctrine.
    #[test]
    fn a_version_round_trips_profiles_lists_roe_and_protect() {
        let _l = crate::mcp::order_book::test_lock();
        reset();
        let snap = capture();
        let json = serde_json::to_string(&snap).unwrap();
        let back: Snapshot = serde_json::from_str(&json).unwrap();
        assert_eq!(back, snap, "a snapshot survives the file");
        for part in ["profiles", "lists", "defend", "response", "raid", "rebuild", "roe", "rules", "protect"] {
            assert!(val(&snap).get(part).is_some(), "the version keeps {part}");
        }
        assert_eq!(snap.protect, crate::mcp::protect::on(), "Protect's state is recorded");

        let v1 = record_version(vec![], "as found", Source::you());
        // Change a list, a Raid setting and a rule; then restore v1.
        crate::mcp::combat_lists::set_ally("0-21", Some(crate::mcp::combat_lists::AllyKind::Partner));
        let mut raid = crate::mcp::auto_raid::get();
        raid.min_score += 7.0;
        crate::mcp::auto_raid::set(raid.clone());
        let v2 = save_rule(guard_rule(), Some("Bring it home".into()), Source::you()).unwrap();
        assert!(v2.lines.iter().any(|l| l == "Guard the Extractor added"), "{:?}", v2.lines);
        assert!(v2.lines.iter().any(|l| l == "Bring it home retired"));
        assert_ne!(capture().lists, v1.snapshot.lists);

        restore(v1.v, Source::you()).unwrap();
        let now = capture();
        assert_eq!(now.lists, v1.snapshot.lists, "lists back");
        assert_eq!(now.raid["min_score"], v1.snapshot.raid["min_score"], "Raid's floor back");
        assert_eq!(now.rules, v1.snapshot.rules, "the player's rules back");
        assert_eq!(now.protect, v1.snapshot.protect);
        reset();
    }

    fn guard_rule() -> PlayerRule {
        PlayerRule {
            name: "Guard the Extractor".into(),
            order: "response".into(),
            when: vec![Cond::RaidOpens, Cond::FleetAway],
            then: Then::RecallGuard { guard: "Command Ship".into(), ward: "Ore Extractor".into() },
            who: "response".into(),
            place: Some(4),
            needs_protect: true,
            from_record: Some("Nov 18 · 2,399,190".into()),
        }
    }

    /// Restore is a version with an Undo, and the Undo puts back what the
    /// Restore replaced. Protect is never written by either.
    #[test]
    fn restore_is_undoable_and_never_touches_protect() {
        let _l = crate::mcp::order_book::test_lock();
        reset();
        let protect_before = crate::mcp::protect::on();
        let v_old = record_version(vec![], "as found", Source::you());
        let v_new = save_rule(guard_rule(), None, Source::you()).unwrap();
        let with_rule = capture();
        assert_eq!(player_rules().rules.len(), 1);

        let r = restore(v_old.v, Source::you()).unwrap();
        assert_eq!(r.restores, Some(v_old.v));
        assert_eq!(r.words, format!("Restore v{}", v_old.v));
        assert!(player_rules().rules.is_empty(), "the rule is out");
        assert!(r.view().get("undo").is_some(), "a restore offers Undo");
        assert!(r.lines.iter().any(|l| l.starts_with("Rules")), "{:?}", r.lines);

        let u = undo(r.v, Source::you()).unwrap();
        assert_eq!(u.undoes, Some(r.v));
        assert_eq!(capture().rules, with_rule.rules, "Undo brings the rule back");
        assert_eq!(player_rules().rules[0].name, "Guard the Extractor");
        assert!(undo(r.v, Source::you()).is_err(), "an undone version is undone once");
        assert!(undo(u.v, Source::you()).is_err(), "an undo is not undone (restore instead)");
        assert_eq!(crate::mcp::protect::on(), protect_before, "Protect lives in Settings");
        let _ = v_new;
        reset();
    }

    /// A Protect flip saves its own version (`Protect off · from Settings`),
    /// and setting changes by one hand inside a minute fold into one.
    #[test]
    fn a_protect_flip_saves_a_version_and_settings_fold() {
        let _l = crate::mcp::order_book::test_lock();
        reset();
        crate::mcp::protect::set(crate::mcp::protect::Protect::default()).unwrap();
        record_version(vec![], "as found", Source::you());
        let n0 = versions().len();
        crate::mcp::protect::flip(false, crate::mcp::feed::Actor::You, Some("from Settings")).unwrap();
        let vs = versions();
        assert_eq!(vs.len(), n0 + 1, "the flip is a version");
        let v = vs.last().unwrap();
        assert_eq!(v.words, "Protect off · from Settings");
        assert_eq!(v.by, "YOU");
        assert!(!v.snapshot.protect, "the version records Protect off");
        assert!(v.protect_flip);

        let rev = |id: &str, words: &str, actor: &str| order_revisions::Revision {
            rev: 900, at_ms: now_millis(), actor: actor.into(), order_id: id.into(), order: "Raid".into(), words: words.into(),
            changes: vec![], undoes: None, redoes: None, undone_by: None, redone_by: None,
        };
        on_revision(&rev("raid", "set Raid min_score", "AGENT"));
        on_revision(&rev("patrol", "set Patrol hunt_guilds", "AGENT"));
        let vs = versions();
        assert_eq!(vs.len(), n0 + 2, "two AGENT changes inside a minute are one version");
        assert_eq!(vs.last().unwrap().lines.len(), 2);
        assert_eq!(vs.last().unwrap().by, "AGENT");
        on_revision(&rev("harvest", "set Harvest aim", "YOU"));
        assert_eq!(versions().len(), n0 + 2, "an Industry Order is not doctrine");
        crate::mcp::protect::set(crate::mcp::protect::Protect::default()).unwrap();
        reset();
    }

    /// 6E's Adopt: one version with its settings, by GUILD.
    #[test]
    fn save_version_writes_settings_as_one_guild_version() {
        let _l = crate::mcp::order_book::test_lock();
        reset();
        let before = crate::mcp::auto_raid::get();
        let v = save_version(
            vec![
                Setting { words: "Raid · Rivals first: off → on".into(), path: "raid.rivals_first".into(), to: json!(!before.rivals_first) },
                Setting { words: "Raid · min pile 1,000".into(), path: "raid.min_ore".into(), to: json!(1000.0) },
            ],
            "adopted War plan v3 · 2 settings",
            Source::guild("from Vesk, rank 3"),
        )
        .unwrap();
        assert_eq!(v.by, "GUILD");
        assert_eq!(v.via.as_deref(), Some("from Vesk, rank 3"));
        assert_eq!(v.lines.len(), 2);
        assert_eq!(crate::mcp::auto_raid::get().rivals_first, !before.rivals_first);
        assert_eq!(crate::mcp::auto_raid::get().min_ore, 1000.0);
        assert!(save_version(vec![Setting { words: "x".into(), path: "protect".into(), to: json!(false) }], "x", Source::you()).is_err(), "Protect is Settings'");
        assert!(save_version(vec![Setting { words: "x".into(), path: "nope.x".into(), to: json!(1) }], "x", Source::you()).is_err());
        crate::mcp::auto_raid::set(before);
        reset();
    }

    /// D3: within an hour of ripe, from the work rule's own inverse.
    #[test]
    fn ripeness_reads_the_work_rule() {
        let range = 28_000;
        let target = 7;
        let ripe = crate::mirror::rules::ready_height(1_000, range, target).unwrap();
        assert_eq!(blocks_to_ripe(1_000, ripe - 400, range, target), Some(400));
        assert_eq!(within_of_ripe(1_000, ripe - 400, range, target, 60, 5_900.0), Some(true), "400 blocks × 5.9 s ≈ 39 min");
        assert_eq!(within_of_ripe(1_000, ripe - 700, range, target, 60, 5_900.0), Some(false), "~69 min");
        assert_eq!(within_of_ripe(1_000, ripe + 5, range, target, 60, 5_900.0), Some(false), "ripe already");
    }

    /// The fights list: raid ends on our planets only, whole ids.
    #[test]
    fn fights_are_raid_ends_on_our_planets() {
        let c = rusqlite::Connection::open_in_memory().unwrap();
        c.execute_batch(crate::mcp::telemetry::TEST_SCHEMA).unwrap();
        let put = |ts: f64, d: Value| c.execute("INSERT INTO grass_events (ts_ms, category, subject, detail) VALUES (?1,'raid_status','x',?2)", rusqlite::params![ts, d.to_string()]).unwrap();
        put(10.0, json!({"status": "raidSuccessful", "player_id": "1-195", "planet_id": "2-4410", "fleet_id": "9-2207", "block_height": "2399228", "seized_ore": "410"}));
        put(11.0, json!({"status": "ongoing", "player_id": "1-195", "planet_id": "2-4410"}));
        put(12.0, json!({"status": "attackerDefeated", "player_id": "1-1950", "planet_id": "2-9"}));
        put(13.0, json!({"status": "attackerRetreated", "player_id": "1-195", "planet_id": "2-4410", "block_height": 2591000}));
        let team: std::collections::HashSet<String> = ["1-195".to_string()].into_iter().collect();
        let f = fights(&c, &team, 0.0, 100.0).unwrap();
        assert_eq!(f.len(), 2, "{f:?}");
        assert_eq!(f[0]["outcome"], "left");
        assert_eq!(f[1]["outcome"], "landed");
        assert_eq!((f[1]["block"].as_u64(), f[1]["ore"].as_u64()), (Some(2_399_228), Some(410)));
    }

    /// No record is not zeros.
    #[test]
    fn a_span_with_no_record_is_unheard() {
        let c = rusqlite::Connection::open_in_memory().unwrap();
        crate::mcp::rollup::ensure_schema(&c).unwrap();
        let l = lived(&c, &["1-195".to_string()], 0.0, 86_400_000.0).unwrap();
        assert_eq!(l, json!({ "heard": false }));
        crate::mcp::rollup::hook_add(&c, "1-195", "raids_on_landed", 1.0, 3_600_000.0).unwrap();
        crate::mcp::rollup::hook_add(&c, "1-195", "ore_seized_out", 410.0, 3_600_000.0).unwrap();
        let l = lived(&c, &["1-195".to_string()], 0.0, 86_400_000.0).unwrap();
        assert_eq!((l["on_landed"].as_f64(), l["ore_lost"].as_f64()), (Some(1.0), Some(410.0)));
    }
}
