//! Who set each Order, and the Undo / Redo of every config change.
//!
//! `orders.rs` versions the economy document as a whole; combat settings
//! (Defend, Response, Raid, Patrol: `structs_doctrine`, the Config page) had
//! no history, so a row's `set by` and an Activity line's Undo had nothing to
//! stand on (CODEMAP D3). This log covers EVERY Order, economy and combat.
//!
//! How it sees a change without touching each setter: each Order's settings
//! read as one JSON document (`read_doc`); the log keeps the last documents
//! it saw (the baseline) and, when asked to [`observe`], diffs the live ones
//! against it, records one revision per changed Order — field-level
//! `{path, from, to}` — and moves the baseline. It is asked:
//! * at the end of every MCP tool call, as AGENT (`agent_scope`);
//! * at the end of every config write from a window or the web board
//!   (`mcp_config_set_impl`), as YOU;
//! * every few seconds as YOU, for the windows' other switches (a card's
//!   toggle); skipped while a tool call is running, so the agent's change is
//!   never credited to you.
//!
//! A hold is not a revision: `Hold ▾` moves the baseline itself ([`rebase`]).
//!
//! Revert puts back the `from` of each changed field that still reads its
//! `to` (a field changed again since is left alone), as a new revision that
//! says what it undid and offers Redo; Redo re-applies the original change
//! the same way. Each writes a feed line carrying its own inverse.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::feed::{self, Actor, FeedLine, Inverse, Ref};
use crate::mcp::order_book::{self, ORDERS};

const FILE: &str = "order_revisions.json";
const CAP: usize = 500;

/// One field's change. `None` = absent (a map entry added or removed).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Change {
    pub path: String,
    #[serde(default)]
    pub from: Option<Value>,
    #[serde(default)]
    pub to: Option<Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Revision {
    pub rev: u64,
    pub at_ms: f64,
    /// YOU or AGENT.
    pub actor: String,
    pub order_id: String,
    /// The Order's name (`Response`).
    pub order: String,
    pub words: String,
    pub changes: Vec<Change>,
    /// This revision undid `undoes`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undoes: Option<u64>,
    /// This revision redid what the undo `redoes` reverted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub redoes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undone_by: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub redone_by: Option<u64>,
}

impl Revision {
    /// The contract row: `{rev, at_ms, actor, order, words, undo?:{rev},
    /// redo?:{rev}}` (+ `order_id`, `changes`). `undo` = pass this `rev` to
    /// `mcp_orders_revert`; `redo` = pass it to `mcp_orders_redo`.
    pub fn view(&self) -> Value {
        let mut v = json!({
            "rev": self.rev,
            "at_ms": self.at_ms,
            "actor": self.actor,
            "order": self.order,
            "order_id": self.order_id,
            "words": self.words,
            "changes": self.changes,
        });
        if self.undoes.is_none() && self.undone_by.is_none() {
            v["undo"] = json!({ "rev": self.rev });
        }
        if self.undoes.is_some() && self.redone_by.is_none() {
            v["redo"] = json!({ "rev": self.rev });
        }
        v
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Log {
    next: u64,
    revisions: Vec<Revision>,
    /// The documents last seen (not persisted: rebuilt at start).
    #[serde(skip)]
    baseline: BTreeMap<String, Value>,
    #[serde(skip)]
    primed: bool,
}

static LOG: LazyLock<Mutex<Log>> = LazyLock::new(|| {
    Mutex::new(if cfg!(test) { Log::default() } else { crate::mcp::config_store::load_config(FILE) })
});

fn log() -> std::sync::MutexGuard<'static, Log> {
    LOG.lock().unwrap_or_else(|e| e.into_inner())
}

fn save(l: &Log) {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(FILE, l);
    }
}

// ── Each Order's settings as one document ────────────────────────────────────

const HUNT_KEYS: [&str; 3] = ["hunt_guilds", "hunt_bots_only", "hunt_skips_rest"];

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

fn policy_name(id: &str) -> Option<&'static str> {
    match id {
        "damage_control" => Some("watchdog_remediate"),
        "rebuild_losses" => Some("auto_rebuild_losses"),
        _ => None,
    }
}

/// An Order's settings as one JSON object (its loop config, plus its
/// mandate when it has one).
pub fn read_doc(id: &str, mandates: &BTreeMap<String, crate::mcp::mandate::Mandate>) -> Value {
    use crate::mcp::*;
    let mut v = match id {
        // Not an Order: a setting Defend and Response read (r24 B4).
        "protect" => protect::doc(),
        "harvest" => val(auto_harvest::get()),
        "build" => val(auto_build::get()),
        "defend" => val(auto_defend::get()),
        "response" => val(auto_response::get()),
        "raid" => {
            let mut v = val(auto_raid::get());
            if let Some(m) = v.as_object_mut() {
                for k in HUNT_KEYS {
                    m.remove(k);
                }
            }
            v
        }
        "patrol" => {
            let all = val(auto_raid::get());
            Value::Object(HUNT_KEYS.iter().filter_map(|k| Some((k.to_string(), all.get(*k)?.clone()))).collect())
        }
        "infuse" => val(auto_infuse::get()),
        "sweep" => val(auto_sweep::get()),
        "replicate" => val(auto_replicate::get()),
        "cluster_work" => val(crew_work::get()),
        "cluster_sign" => val(crew_submit::get()),
        "delegation" => val(delegation::get()),
        other => policy_name(other).map(policy_doc).unwrap_or(json!({})),
    };
    if let (Some(key), Some(m)) = (order_book::def(id).and_then(|d| d.mandate_key), v.as_object_mut()) {
        m.insert("mandate".into(), val(mandates.get(key).cloned().unwrap_or_default()));
    }
    v
}

fn read_all() -> BTreeMap<String, Value> {
    let mandates = crate::mcp::orders::mandates();
    ORDERS.iter().map(|d| (d.id.to_string(), read_doc(d.id, &mandates))).collect()
}

/// Overlay `doc`'s top-level keys on the live config and parse it back.
fn put<T: Serialize + serde::de::DeserializeOwned>(cur: T, doc: &Value) -> Result<T, String> {
    let mut v = val(cur);
    if let (Some(m), Some(d)) = (v.as_object_mut(), doc.as_object()) {
        for (k, x) in d {
            if k != "mandate" {
                m.insert(k.clone(), x.clone());
            }
        }
    }
    serde_json::from_value(v).map_err(|e| e.to_string())
}

/// Write an Order's document back through its own module.
pub fn write_doc(id: &str, doc: &Value) -> Result<(), String> {
    use crate::mcp::*;
    match id {
        "protect" => protect::write_doc(doc)?,
        "harvest" => auto_harvest::set(put(auto_harvest::get(), doc)?),
        "build" => auto_build::set(put(auto_build::get(), doc)?),
        "defend" => auto_defend::set(put(auto_defend::get(), doc)?),
        "response" => auto_response::set(put(auto_response::get(), doc)?),
        "raid" | "patrol" => auto_raid::set(put(auto_raid::get(), doc)?),
        "infuse" => auto_infuse::set(put(auto_infuse::get(), doc)?),
        "sweep" => auto_sweep::set(put(auto_sweep::get(), doc)?),
        "replicate" => auto_replicate::set(put(auto_replicate::get(), doc)?),
        "cluster_work" => crew_work::set(put(crew_work::get(), doc)?),
        "cluster_sign" => crew_submit::set(put(crew_submit::get(), doc)?),
        "delegation" => delegation::set(put(delegation::get(), doc)?),
        other => {
            let name = policy_name(other).ok_or_else(|| format!("no Order '{other}'"))?;
            let enabled = doc.get("enabled").and_then(|e| e.as_bool()).unwrap_or(false);
            if let Ok(mut e) = crate::mcp::policy::POLICY_ENGINE.write() {
                e.set_policy(name, enabled, doc.get("config").cloned());
            }
        }
    }
    if let (Some(key), Some(m)) = (order_book::def(id).and_then(|d| d.mandate_key), doc.get("mandate")) {
        let m: Option<crate::mcp::mandate::Mandate> = serde_json::from_value(m.clone()).ok();
        if m.clone().unwrap_or_default() != crate::mcp::orders::mandates().get(key).cloned().unwrap_or_default() {
            crate::mcp::orders::set_mandate(key, m);
        }
    }
    crate::mcp::schedule::mark_dirty();
    Ok(())
}

// ── Pure pieces ──────────────────────────────────────────────────────────────

fn flatten(prefix: &str, v: &Value, out: &mut BTreeMap<String, Value>) {
    match v {
        Value::Object(m) if !m.is_empty() => {
            for (k, x) in m {
                flatten(&if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") }, x, out);
            }
        }
        _ => {
            out.insert(prefix.to_string(), v.clone());
        }
    }
}

/// Field-level changes from `a` to `b`. Pure.
pub fn diff(a: &Value, b: &Value) -> Vec<Change> {
    let (mut x, mut y) = (BTreeMap::new(), BTreeMap::new());
    flatten("", a, &mut x);
    flatten("", b, &mut y);
    let keys: std::collections::BTreeSet<&String> = x.keys().chain(y.keys()).collect();
    keys.into_iter()
        .filter_map(|k| {
            let (f, t) = (x.get(k), y.get(k));
            (f != t).then(|| Change { path: k.clone(), from: f.cloned(), to: t.cloned() })
        })
        .collect()
}

/// Read a dotted path. Pure.
pub fn get_path<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    path.split('.').try_fold(v, |cur, k| cur.get(k))
}

/// Set (or with `None`, remove) a dotted path, creating objects on the way.
/// Pure.
pub fn set_path(v: &mut Value, path: &str, to: Option<&Value>) {
    let parts: Vec<&str> = path.split('.').collect();
    let mut cur = v;
    for (i, k) in parts.iter().enumerate() {
        if !cur.is_object() {
            *cur = Value::Object(Map::new());
        }
        let m = cur.as_object_mut().expect("object");
        if i + 1 == parts.len() {
            match to {
                Some(x) => {
                    m.insert(k.to_string(), x.clone());
                }
                None => {
                    m.remove(*k);
                }
            }
            return;
        }
        cur = m.entry(k.to_string()).or_insert_with(|| Value::Object(Map::new()));
    }
}

/// Apply `changes` to `doc`, moving each field to its `to` — only where it
/// still reads its `from`. Returns the paths applied. Pure.
pub fn apply_changes(doc: &mut Value, changes: &[Change]) -> Vec<String> {
    let mut done = Vec::new();
    for c in changes {
        if get_path(doc, &c.path) == c.from.as_ref() {
            set_path(doc, &c.path, c.to.as_ref());
            done.push(c.path.clone());
        }
    }
    done
}

/// The inverse of `changes`. Pure.
pub fn inverted(changes: &[Change]) -> Vec<Change> {
    changes.iter().map(|c| Change { path: c.path.clone(), from: c.to.clone(), to: c.from.clone() }).collect()
}

fn show(v: &Option<Value>) -> String {
    match v {
        None | Some(Value::Null) => "none".into(),
        Some(Value::Bool(b)) => if *b { "on" } else { "off" }.into(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(a)) if a.is_empty() => "none".into(),
        Some(Value::Array(a)) => a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect::<Vec<_>>().join(", "),
        Some(Value::Number(n)) => {
            let f = n.as_f64().unwrap_or(0.0);
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{}", f as i64)
            } else {
                format!("{f}")
            }
        }
        Some(v) => v.to_string(),
    }
}

/// A budget field: its unit (`shots/h`).
fn budget_unit(order_id: &str, path: &str) -> Option<&'static str> {
    match path {
        "max_shots_per_hour" | "max_per_hour" | "mandate.max_tx_per_hour" => order_book::def(order_id).map(|d| d.unit),
        _ => None,
    }
}

/// One field change in words, after `Order ‹name›`. Pure.
fn field_words(order_id: &str, c: &Change) -> String {
    if c.path == "enabled" {
        return match c.to {
            Some(Value::Bool(true)) => "on".into(),
            _ => "off".into(),
        };
    }
    if c.path == "autonomy" {
        return show(&c.to);
    }
    if let Some(unit) = budget_unit(order_id, &c.path) {
        return format!("budget {} → {} {unit}", show(&c.from), show(&c.to));
    }
    format!("{} {} → {}", c.path.replace(['_', '.'], " "), show(&c.from), show(&c.to))
}

/// `Order Response budget 8 → 12 shots/h` (no verb). Pure.
pub fn describe(order_id: &str, order: &str, changes: &[Change]) -> String {
    let parts: Vec<String> = changes.iter().map(|c| field_words(order_id, c)).collect();
    if order_book::def(order_id).is_none() {
        // A setting outside the Orders (Protect): `Protect off`.
        return format!("{order} {}", parts.join(" · "));
    }
    format!("Order {order} {}", parts.join(" · "))
}

/// The line for a new change: `raised Order Response budget 8 → 12
/// shots/h`, `switched Order Harvest off`, `set Order Raid · min score 40 →
/// 25`. Pure.
pub fn change_words(order_id: &str, order: &str, changes: &[Change]) -> String {
    if let [c] = changes {
        if c.path == "enabled" {
            return format!("switched {}", describe(order_id, order, changes));
        }
        if budget_unit(order_id, &c.path).is_some() {
            let n = |v: &Option<Value>| v.as_ref().and_then(|x| x.as_f64());
            let verb = match (n(&c.from), n(&c.to)) {
                (Some(a), Some(b)) if b > a => "raised",
                (Some(a), Some(b)) if b < a => "lowered",
                _ => "set",
            };
            return format!("{verb} {}", describe(order_id, order, changes));
        }
    }
    format!("set {}", describe(order_id, order, changes))
}

fn hhmm(at_ms: f64) -> String {
    use chrono::TimeZone;
    chrono::Local
        .timestamp_millis_opt(at_ms as i64)
        .single()
        .map(|t| t.format("%H:%M").to_string())
        .unwrap_or_default()
}

// ── The log ──────────────────────────────────────────────────────────────────

fn record(l: &mut Log, actor: &str, order_id: &str, words: String, changes: Vec<Change>, undoes: Option<u64>, redoes: Option<u64>) -> Revision {
    l.next = l.next.max(l.revisions.last().map(|r| r.rev).unwrap_or(0)) + 1;
    let r = Revision {
        rev: l.next,
        at_ms: now_millis(),
        actor: actor.to_string(),
        order_id: order_id.to_string(),
        order: order_book::def(order_id).map(|d| d.name).unwrap_or(order_id).to_string(),
        words,
        changes,
        undoes,
        redoes,
        undone_by: None,
        redone_by: None,
    };
    l.revisions.push(r.clone());
    // r24 D1: a combat Order's change or a Protect flip is a doctrine version.
    crate::mcp::doctrine_versions::on_revision(&r);
    if l.revisions.len() > CAP {
        let drop = l.revisions.len() - CAP;
        l.revisions.drain(..drop);
    }
    r
}

fn line_for(r: &Revision) -> FeedLine {
    let actor = if r.actor == "AGENT" { Actor::Agent } else { Actor::You };
    let mut line = FeedLine::new(actor, r.words.clone());
    line.t_ms = r.at_ms;
    line.subject = Some(Ref::new("order", &r.order_id, Some(r.order.clone())));
    line.inverse = Some(if r.undoes.is_some() {
        Inverse { label: "Redo".into(), act: "orders_redo".into(), args: json!({ "rev": r.rev }), charge: None, until_block: None }
    } else {
        Inverse { label: "Undo".into(), act: "orders_revert".into(), args: json!({ "rev": r.rev }), charge: None, until_block: None }
    });
    line.more = Some(json!({ "rev": r.rev }));
    line
}

fn publish(revs: &[Revision]) {
    if revs.is_empty() || cfg!(test) {
        return;
    }
    for r in revs {
        feed::push(line_for(r));
    }
    if let Some(app) = APP.get() {
        let _ = crate::mcp::events::emit(app, crate::mcp::events::AppEvent::OrdersChanged { reason: "config" });
    }
}

static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();
static AGENT_CALLS: AtomicUsize = AtomicUsize::new(0);

/// Diff the live settings against the baseline, record a revision per
/// changed Order as `actor`, move the baseline. Returns the new revisions.
pub fn observe(actor: Actor) -> Vec<Revision> {
    let revs = {
        // Read under the lock: a hold or a revert writes under it too, so a
        // read can never fall between its write and its new baseline.
        let mut l = log();
        let now = read_all();
        let mut out = Vec::new();
        if l.primed {
            for d in ORDERS {
                let (Some(before), Some(after)) = (l.baseline.get(d.id).cloned(), now.get(d.id)) else { continue };
                let changes = diff(&before, after);
                if changes.is_empty() {
                    continue;
                }
                let words = change_words(d.id, d.name, &changes);
                out.push(record(&mut l, actor.as_str(), d.id, words, changes, None, None));
            }
        }
        l.baseline = now;
        l.primed = true;
        if !out.is_empty() {
            save(&l);
        }
        out
    };
    publish(&revs);
    revs
}

/// Move the baseline without recording.
pub fn rebase() {
    let mut l = log();
    l.baseline = read_all();
    l.primed = true;
}

/// Run writes that are not a revision (a hold flipping switches) with the
/// log locked, then move the baseline past them. `f` must not touch this
/// log.
pub fn without_revision<R>(f: impl FnOnce() -> R) -> R {
    let mut l = log();
    let r = f();
    l.baseline = read_all();
    l.primed = true;
    r
}

/// Run an MCP tool call; whatever it changed is AGENT's.
pub async fn agent_scope<F: std::future::Future>(f: F) -> F::Output {
    AGENT_CALLS.fetch_add(1, Ordering::SeqCst);
    let out = f.await;
    AGENT_CALLS.fetch_sub(1, Ordering::SeqCst);
    let _ = tokio::task::spawn_blocking(|| observe(Actor::Agent)).await;
    out
}

/// Prime the baseline and watch for the windows' own switches. Call once at
/// setup, after the loops have loaded their settings.
pub fn start(app: tauri::AppHandle) {
    let _ = APP.set(app);
    rebase();
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_secs(5));
        if AGENT_CALLS.load(Ordering::SeqCst) == 0 {
            observe(Actor::You);
        }
    });
}

/// Order id → (actor, at_ms) of its newest revision: the row's `set by`.
pub fn last_set_by() -> BTreeMap<String, (String, f64)> {
    let l = log();
    let mut out = BTreeMap::new();
    for r in &l.revisions {
        out.insert(r.order_id.clone(), (r.actor.clone(), r.at_ms));
    }
    out
}

/// Revisions, newest first, for one Order (id or name) or all.
pub fn history(order: Option<&str>, limit: usize) -> Vec<Value> {
    let want = order.and_then(order_book::by_name).map(|d| d.id);
    if order.is_some() && want.is_none() {
        return Vec::new();
    }
    let l = log();
    l.revisions
        .iter()
        .rev()
        .filter(|r| want.map_or(true, |w| r.order_id == w))
        .take(limit.clamp(1, CAP))
        .map(|r| with_marks(r.view(), r, &l.revisions))
        .collect()
}

/// Phase 4: a row undone (or an undo redone) carries who and when, so its
/// line keeps `· undone 07:13 by YOU` across reloads. Pure.
pub fn with_marks(mut v: Value, r: &Revision, all: &[Revision]) -> Value {
    let by = |rev: u64| all.iter().find(|x| x.rev == rev).map(|x| json!({ "at_ms": x.at_ms, "actor": x.actor, "rev": x.rev }));
    if let Some(m) = r.undone_by.and_then(by) {
        v["undone"] = m;
    }
    if let Some(m) = r.redone_by.and_then(by) {
        v["redone"] = m;
    }
    v
}

/// Undo revision `rev`: put back each field it changed that still reads
/// what it set. The new revision offers Redo.
pub fn revert(rev: u64, actor: Actor) -> Result<Revision, String> {
    let new = {
        let mut l = log();
        let orig = l.revisions.iter().find(|r| r.rev == rev).cloned().ok_or_else(|| format!("no revision {rev}"))?;
        if orig.undoes.is_some() {
            return Err(format!("revision {rev} is an undo: redo it instead"));
        }
        if let Some(by) = orig.undone_by {
            return Err(format!("revision {rev} was already undone by {by}"));
        }
        let mut doc = read_doc(&orig.order_id, &crate::mcp::orders::mandates());
        let back = inverted(&orig.changes);
        let applied = apply_changes(&mut doc, &back);
        if applied.is_empty() {
            return Err(format!("nothing to undo: every field revision {rev} set has changed since"));
        }
        write_doc(&orig.order_id, &doc)?;
        let changes: Vec<Change> = back.into_iter().filter(|c| applied.contains(&c.path)).collect();
        let words = format!("{} · {} {} undone", describe(&orig.order_id, &orig.order, &changes), orig.actor, hhmm(orig.at_ms));
        let new = record(&mut l, actor.as_str(), &orig.order_id, words, changes, Some(rev), None);
        if let Some(o) = l.revisions.iter_mut().find(|r| r.rev == rev) {
            o.undone_by = Some(new.rev);
        }
        l.baseline = read_all();
        l.primed = true;
        save(&l);
        new
    };
    publish(std::slice::from_ref(&new));
    Ok(new)
}

/// Redo what the undo `rev` reverted. The new revision offers Undo again.
pub fn redo(rev: u64, actor: Actor) -> Result<Revision, String> {
    let new = {
        let mut l = log();
        let undo = l.revisions.iter().find(|r| r.rev == rev).cloned().ok_or_else(|| format!("no revision {rev}"))?;
        let Some(of) = undo.undoes else {
            return Err(format!("revision {rev} is not an undo: there is nothing to redo"));
        };
        if let Some(by) = undo.redone_by {
            return Err(format!("revision {rev} was already redone by {by}"));
        }
        let orig = l.revisions.iter().find(|r| r.rev == of).cloned();
        let mut doc = read_doc(&undo.order_id, &crate::mcp::orders::mandates());
        let again = inverted(&undo.changes);
        let applied = apply_changes(&mut doc, &again);
        if applied.is_empty() {
            return Err(format!("nothing to redo: every field revision {rev} put back has changed since"));
        }
        write_doc(&undo.order_id, &doc)?;
        let changes: Vec<Change> = again.into_iter().filter(|c| applied.contains(&c.path)).collect();
        let (who, when) = orig.as_ref().map(|o| (o.actor.clone(), o.at_ms)).unwrap_or((undo.actor.clone(), undo.at_ms));
        let words = format!("{} · {who} {} redone", describe(&undo.order_id, &undo.order, &changes), hhmm(when));
        let new = record(&mut l, actor.as_str(), &undo.order_id, words, changes, None, Some(rev));
        if let Some(u) = l.revisions.iter_mut().find(|r| r.rev == rev) {
            u.redone_by = Some(new.rev);
        }
        l.baseline = read_all();
        l.primed = true;
        save(&l);
        new
    };
    publish(std::slice::from_ref(&new));
    Ok(new)
}

// ── Settings outside an Order (r24 B4) ───────────────────────────────────────

/// Record a change to a setting that is not an Order's document (Protect my
/// own planet and fleet) in this same log, so it has a `set by`, an Undo and
/// a place in each doctrine version. `doc_id` must be one `read_doc` and
/// `write_doc` know; `name` is what its rows say. `quiet`: a version row
/// only, no feed line (the app's own default, which nobody did).
pub fn record_setting(actor: &str, doc_id: &str, name: &str, words: String, changes: Vec<Change>, quiet: bool) -> Revision {
    let r = {
        let mut l = log();
        let mut r = record(&mut l, actor, doc_id, words, changes, None, None);
        r.order = name.to_string();
        if let Some(last) = l.revisions.iter_mut().rev().find(|x| x.rev == r.rev) {
            last.order = r.order.clone();
        }
        save(&l);
        r
    };
    if !quiet {
        publish(std::slice::from_ref(&r));
    }
    r
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// `{order?, limit?}` → `{revisions:[…]}`, newest first (default 50).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_history(order: Option<String>, limit: Option<usize>) -> Result<Value, String> {
    let lim = limit.unwrap_or(50);
    let revs = tokio::task::spawn_blocking(move || history(order.as_deref(), lim)).await.map_err(|e| e.to_string())?;
    Ok(json!({ "revisions": revs }))
}

/// Undo revision `rev` → the new revision (its `redo` names itself).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_revert(window: tauri::WebviewWindow, rev: u64) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let by = feed::acting_actor();
    let r = tokio::task::spawn_blocking(move || revert(rev, by)).await.map_err(|e| e.to_string())??;
    Ok(r.view())
}

/// Redo the undo `rev` → the new revision (its `undo` names itself).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_orders_redo(window: tauri::WebviewWindow, rev: u64) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let by = feed::acting_actor();
    let r = tokio::task::spawn_blocking(move || redo(rev, by)).await.map_err(|e| e.to_string())??;
    Ok(r.view())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_diff_names_each_field_and_applies_back_only_where_unchanged() {
        let a = json!({"enabled": true, "max_shots_per_hour": 8, "mandate": {"max_tx_per_hour": null}, "weights": {"x": 1.0}});
        let b = json!({"enabled": true, "max_shots_per_hour": 12, "mandate": {"max_tx_per_hour": 20}, "weights": {"x": 1.0, "y": 2.0}});
        let d = diff(&a, &b);
        assert_eq!(d.len(), 3, "{d:?}");
        let mut doc = b.clone();
        assert_eq!(apply_changes(&mut doc, &inverted(&d)).len(), 3);
        assert_eq!(doc, a, "the inverse puts every field back, map entries included");
        // A field changed since is left alone.
        let mut doc = b.clone();
        doc["max_shots_per_hour"] = json!(20);
        let done = apply_changes(&mut doc, &inverted(&d));
        assert!(!done.contains(&"max_shots_per_hour".to_string()));
        assert_eq!(doc["max_shots_per_hour"], 20);
    }

    #[test]
    fn words_read_like_the_activity_lines() {
        let c = vec![Change { path: "max_shots_per_hour".into(), from: Some(json!(8)), to: Some(json!(12)) }];
        assert_eq!(change_words("response", "Response", &c), "raised Order Response budget 8 → 12 shots/h");
        assert_eq!(describe("response", "Response", &inverted(&c)), "Order Response budget 12 → 8 shots/h");
        let on = vec![Change { path: "enabled".into(), from: Some(json!(true)), to: Some(json!(false)) }];
        assert_eq!(change_words("harvest", "Harvest", &on), "switched Order Harvest off");
        let m = vec![Change { path: "min_score".into(), from: Some(json!(40.0)), to: Some(json!(25.0)) }];
        assert_eq!(change_words("raid", "Raid", &m), "set Order Raid min score 40 → 25");
    }

    /// A real round trip through Response's own settings: an AGENT change is
    /// observed, undone (YOU) and redone, each a revision with the right
    /// inverse, and the live value follows.
    #[test]
    fn revert_and_redo_round_trip_a_combat_order() {
        let _l = order_book::test_lock();
        rebase();
        let before = crate::mcp::auto_response::get();
        let mut c = before.clone();
        c.max_shots_per_hour = before.max_shots_per_hour + 4;
        crate::mcp::auto_response::set(c);
        let revs = observe(Actor::Agent);
        let r = revs.iter().find(|r| r.order_id == "response").expect("observed").clone();
        assert_eq!(r.actor, "AGENT");
        assert!(r.words.starts_with("raised Order Response budget"), "{}", r.words);
        assert_eq!(r.view()["undo"]["rev"], r.rev);
        assert!(r.view().get("redo").is_none());
        assert_eq!(last_set_by().get("response").map(|(a, _)| a.as_str()), Some("AGENT"));

        let u = revert(r.rev, Actor::You).unwrap();
        assert_eq!(crate::mcp::auto_response::get().max_shots_per_hour, before.max_shots_per_hour);
        assert_eq!(u.undoes, Some(r.rev));
        assert!(u.words.contains("AGENT") && u.words.ends_with("undone"), "{}", u.words);
        assert_eq!(u.view()["redo"]["rev"], u.rev);
        assert!(u.view().get("undo").is_none());
        assert!(revert(r.rev, Actor::You).is_err(), "one undo per revision");
        let rows = history(Some("response"), 10);
        let orig = rows.iter().find(|x| x["rev"] == r.rev).unwrap();
        assert_eq!(orig["undone"]["actor"], "YOU", "the undone row says by whom");
        assert_eq!(orig["undone"]["rev"], u.rev);
        assert!(orig["undone"]["at_ms"].as_f64().unwrap() >= r.at_ms);
        assert!(observe(Actor::You).iter().all(|x| x.order_id != "response"), "the undo is not seen twice");

        let d = redo(u.rev, Actor::You).unwrap();
        assert_eq!(crate::mcp::auto_response::get().max_shots_per_hour, before.max_shots_per_hour + 4);
        assert_eq!(d.redoes, Some(u.rev));
        assert_eq!(d.view()["undo"]["rev"], d.rev, "a redo can be undone again");
        assert!(redo(u.rev, Actor::You).is_err());
        let h = history(Some("Response"), 10);
        assert_eq!(h[0]["rev"], d.rev, "newest first");
        let undo_row = h.iter().find(|x| x["rev"] == u.rev).unwrap();
        assert_eq!(undo_row["redone"]["rev"], d.rev, "the undo row says it was redone");
        assert!(h.iter().all(|x| x["order"] == "Response"));

        crate::mcp::auto_response::set(before);
        rebase();
    }
}
