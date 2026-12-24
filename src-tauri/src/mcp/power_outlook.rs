//! Energy ▸ Power and Outlook: what your power will do next, and what one
//! loss would take with it.
//!
//! Three readings over one picture of the grid ([`Net`]):
//!
//! * HEADROOM of each thing you run: for a player, supply less use; for a
//!   guild, what it has less what it gives; for a station, each player's share
//!   less what the hungriest powered player on it takes from the share. Under
//!   nothing is when somebody goes dark.
//! * The DAY AHEAD ([`ahead`]): only what is already scheduled. A rental ends
//!   at its own block (its allocation is destroyed with it), and a build that
//!   completes trades its build draw for its passive draw. Nothing is guessed:
//!   raids, new members and prices are no part of it.
//! * A LOSS ([`Net::lose`]): the keeper's own cascade (`grid_context.go`
//!   GridCascade). A source whose load passes its effective capacity (90% for
//!   a station) loses WHOLE allocations in the order of their ids as text until
//!   it fits; each one that falls is a loss to the station it fed, and so on.
//!   An automated allocation shrinks with its source and never falls for it.
//!
//! What fell is remembered ([`watch`]): the chain keeps no record of an
//! allocation it destroyed, so the last set seen is compared with the next.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::chain_clock::block_secs;
use crate::mcp::power_grid::{self, Alloc};
use crate::mcp::signer::{self, Kind};
use crate::mcp::substations::{self, On};

const DAY_SECS: f64 = 86_400.0;

// ── The grid, as the cascade sees it ─────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub struct Edge {
    pub id: String,
    pub source: String,
    pub dest: String,
    pub kind: String,
    pub power: f64,
}

/// A station's equal split: how many connections, and the cap (0 = none).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Split {
    pub count: u64,
    pub max: u64,
    /// What it carries that the edges here do not name (none, normally).
    pub other_load: f64,
}

#[derive(Clone, Debug, Default)]
pub struct Net {
    /// Raw capacity by object (what comes in).
    pub cap: BTreeMap<String, f64>,
    pub edges: Vec<Edge>,
    pub stations: BTreeMap<String, Split>,
}

/// One allocation that fell, in the order it fell.
#[derive(Clone, Debug, PartialEq)]
pub struct Fell {
    pub edge: Edge,
    /// How far over its source still is once it is gone (0 = it fits).
    pub still_over: f64,
}

impl Net {
    fn effective(&self, id: &str) -> f64 {
        let cap = self.cap.get(id).copied().unwrap_or(0.0).max(0.0);
        if id.starts_with("4-") { crate::mcp::guild_power::substation_usable(cap, 0.0) } else { cap }
    }

    pub fn load(&self, id: &str) -> f64 {
        self.edges.iter().filter(|e| e.source == id).fold(0.0, |n, e| n + e.power) + self.stations.get(id).map_or(0.0, |s| s.other_load)
    }

    /// Each connection's share of a station (`UpdateSubstationConnectionCapacity`).
    pub fn share(&self, id: &str) -> u64 {
        let s = self.stations.get(id).cloned().unwrap_or_default();
        substations::share_of((self.effective(id) - self.load(id)).max(0.0), s.count, s.max)
    }

    /// The same grid with one allocation carrying another power.
    pub fn set_power(&mut self, id: &str, power: f64) {
        let Some(e) = self.edges.iter_mut().find(|e| e.id == id) else { return };
        let change = power - e.power;
        e.power = power;
        if !e.dest.is_empty() {
            let dest = e.dest.clone();
            *self.cap.entry(dest).or_insert(0.0) += change;
        }
    }

    /// Take `power` away from `object` and let the chain's cascade run.
    pub fn lose(&mut self, object: &str, power: f64) -> Vec<Fell> {
        *self.cap.entry(object.to_string()).or_insert(0.0) -= power;
        let mut fell = Vec::new();
        let mut queue = std::collections::VecDeque::from([object.to_string()]);
        // Each pass removes an edge or lowers one, so this ends; the bound is
        // for a loop of automated allocations, which the chain also budgets.
        let mut budget = self.edges.len() * 4 + 16;
        while let Some(id) = queue.pop_front() {
            if budget == 0 {
                break;
            }
            budget -= 1;
            // An automated allocation is all its source has, at once.
            let eff = self.effective(&id);
            let mut moved: Vec<(String, f64)> = Vec::new();
            for e in self.edges.iter_mut().filter(|e| e.source == id && e.kind == "automated") {
                if e.power > eff {
                    moved.push((e.dest.clone(), e.power - eff));
                    e.power = eff;
                }
            }
            for (dest, less) in moved {
                if !dest.is_empty() {
                    *self.cap.entry(dest.clone()).or_insert(0.0) -= less;
                    queue.push_back(dest);
                }
            }
            let mut ids: Vec<String> = self.edges.iter().filter(|e| e.source == id).map(|e| e.id.clone()).collect();
            power_grid::fall_order(&mut ids);
            for a in ids {
                if self.load(&id) <= self.effective(&id) {
                    break;
                }
                let Some(at) = self.edges.iter().position(|e| e.id == a) else { continue };
                let edge = self.edges.remove(at);
                if !edge.dest.is_empty() {
                    *self.cap.entry(edge.dest.clone()).or_insert(0.0) -= edge.power;
                    queue.push_back(edge.dest.clone());
                }
                let still_over = (self.load(&id) - self.effective(&id)).max(0.0);
                fell.push(Fell { edge, still_over });
            }
        }
        fell
    }
}

/// Pure: everyone who is powered now and would not be after `lost`, by
/// station. `own` overrides a player's own capacity and draw when the loss is
/// theirs: `(player, capacity, draw)`.
pub fn newly_dark(before: &Net, after: &Net, on: &HashMap<String, Vec<On>>, own: Option<(&str, f64, f64)>) -> BTreeMap<String, Vec<String>> {
    let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (station, people) in on {
        if !before.stations.contains_key(station) {
            continue;
        }
        let (was, is) = (before.share(station), after.share(station));
        for p in people {
            if p.short(was).is_some() {
                continue;
            }
            let now = match own {
                Some((id, cap, draw)) if id == p.player => substations::dark_need(draw, cap, is as f64).is_some(),
                _ => is < was && p.short(is).is_some(),
            };
            if now {
                out.entry(station.clone()).or_default().push(p.player.clone());
            }
        }
    }
    out
}

/// Pure: the most any POWERED player takes through the share: what it must
/// not fall under. A player who is dark already does not set the bar.
pub fn hungriest(on: &[On], share: u64) -> u64 {
    on.iter().filter(|p| p.short(share).is_none()).map(|p| p.draw.saturating_sub(p.own)).max().unwrap_or(0)
}

// ── The day ahead ────────────────────────────────────────────────────────────

/// Something the chain will do at a known block.
#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub in_secs: f64,
    /// `rental_in` (power you rent stops), `rental_out` (power you sold comes
    /// back), `build` (a build finishes).
    pub what: &'static str,
    pub object: String,
    pub who: String,
    pub count: usize,
    /// What it does to the figure, in mW.
    pub change: f64,
    /// The figure once it has happened.
    pub after: f64,
}

/// Pure: events in order, each with the headroom it leaves. Builds that finish
/// within ten minutes of each other are one line.
pub fn ahead(now: f64, mut events: Vec<Event>) -> Vec<Event> {
    events.retain(|e| e.in_secs >= 0.0 && e.in_secs <= DAY_SECS && e.change != 0.0);
    events.sort_by(|a, b| a.in_secs.total_cmp(&b.in_secs).then(a.object.cmp(&b.object)));
    let mut out: Vec<Event> = Vec::new();
    let mut left = now;
    for e in events {
        left += e.change;
        match out.last_mut() {
            Some(l) if l.what == "build" && e.what == "build" && e.in_secs - l.in_secs <= 600.0 => {
                l.count += e.count;
                l.change += e.change;
                l.after = left;
            }
            _ => out.push(Event { after: left, ..e }),
        }
    }
    out
}

/// Pure: seconds until the figure first goes under nothing (0 = it is there).
pub fn short_in(now: f64, events: &[Event]) -> Option<f64> {
    if now < 0.0 {
        return Some(0.0);
    }
    events.iter().find(|e| e.after < 0.0).map(|e| e.in_secs)
}

// ── What fell ────────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Gone {
    pub id: String,
    pub source: String,
    pub dest: String,
    pub kind: String,
    pub power_mw: f64,
    pub at_ms: f64,
}

#[derive(Default, Serialize, Deserialize)]
struct Watch {
    #[serde(default)]
    player: String,
    #[serde(default)]
    known: BTreeMap<String, Gone>,
    #[serde(default)]
    gone: Vec<Gone>,
}

const WATCH_FILE: &str = "power-allocations.json";
static WATCH: LazyLock<Mutex<Watch>> = LazyLock::new(|| Mutex::new(crate::mcp::config_store::load_config(WATCH_FILE)));

/// Pure: allocations that were here and are not, less the rented ones (they
/// end on their own) and the ones something feeds again in their place.
fn missing(known: &BTreeMap<String, Gone>, now: &[Gone], at_ms: f64) -> Vec<Gone> {
    let here: HashSet<&str> = now.iter().map(|g| g.id.as_str()).collect();
    known.values().filter(|g| !here.contains(g.id.as_str()) && g.kind != "providerAgreement" && !g.dest.is_empty()).map(|g| Gone { at_ms, ..g.clone() }).collect()
}

/// Compare what you run with what you ran: an allocation that vanished with no
/// stop of yours was destroyed by the chain. Kept seven days, or until the
/// same source feeds the same station again.
pub fn watch(player: &str, now: Vec<Gone>) -> Vec<Gone> {
    let at = crate::hasher::types::now_millis();
    let mut w = WATCH.lock().unwrap_or_else(|e| e.into_inner());
    if w.player != player {
        *w = Watch { player: player.into(), ..Default::default() };
    } else {
        let lost = missing(&w.known, &now, at);
        w.gone.extend(lost);
    }
    w.gone.retain(|g| at - g.at_ms < 7.0 * DAY_SECS * 1000.0 && !now.iter().any(|n| n.source == g.source && n.dest == g.dest));
    w.known = now.into_iter().map(|g| (g.id.clone(), g)).collect();
    crate::mcp::config_store::save_config(WATCH_FILE, &*w);
    w.gone.clone()
}

/// You stopped it (or closed what it fed): it did not fall.
pub fn forget(allocation: &str) {
    let mut w = WATCH.lock().unwrap_or_else(|e| e.into_inner());
    w.known.remove(allocation);
    w.gone.retain(|g| g.id != allocation);
    crate::mcp::config_store::save_config(WATCH_FILE, &*w);
}

// ── One reading of everything ────────────────────────────────────────────────

#[derive(Clone)]
struct Lossable {
    id: String,
    /// `generator`, `reactor`, `share`, `allocation`, `rental`, `stake`
    kind: &'static str,
    name: Value,
    power: f64,
    place: String,
}

/// What you make your own power with, the biggest first. A generator or a reactor is lost whole: what several of your
/// addresses put into one is one loss, never one each.
fn made_by(infusions: &Value, me: &str) -> Vec<Lossable> {
    let mut out: Vec<Lossable> = Vec::new();
    for h in infusions["infusions"].as_array().into_iter().flatten().filter(|h| t(h, "player_id") == me && f(h, "capacity_mw") > 0.0 && h["dead"] != true && h["destroyed"] != true) {
        let (id, power) = (t(h, "destination_id"), f(h, "capacity_mw"));
        if let Some(x) = out.iter_mut().find(|x| x.id == id) {
            x.power += power;
            continue;
        }
        out.push(Lossable {
            id,
            kind: if t(h, "destination_type") == "reactor" { "reactor" } else { "generator" },
            name: json!(t(h, "destination_label").split_once(" · ").map(|(_, n)| n.to_string()).unwrap_or_default()),
            power,
            place: String::new(),
        });
    }
    out.sort_by(|a, b| b.power.total_cmp(&a.power));
    out
}

#[derive(Clone)]
struct Subject {
    id: String,
    kind: &'static str,
    name: Value,
    /// Headroom now (per player on a station).
    headroom: f64,
    /// What is taken as "nothing": a station's hungriest player, else 0.
    need: f64,
    supply: f64,
    players: usize,
    dark: usize,
    events: Vec<Event>,
    losses: Vec<Lossable>,
}

#[derive(Clone)]
struct Picture {
    /// Why your own sources could not be read: then no loss of them is known, and none is called harmless.
    sources_unread: Option<String>,
    me: String,
    net: Net,
    on: HashMap<String, Vec<On>>,
    stations: Vec<Value>,
    sources: Vec<Value>,
    subjects: Vec<Subject>,
    /// The primary's own structs' draw, its share, and the station it is on.
    draw: f64,
    share: f64,
    home: String,
    gone: Vec<Gone>,
    grid: Value,
}

fn f(v: &Value, k: &str) -> f64 {
    crate::mcp::loop_util::parse_f64(v.get(k))
}
fn t(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

/// One reading serves every page and every keystroke for a short while; an act
/// of yours drops it.
type Kept = Option<(std::time::Instant, std::sync::Arc<Picture>)>;
static KEPT: LazyLock<Mutex<Kept>> = LazyLock::new(|| Mutex::new(None));
static READING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));
const KEEP: std::time::Duration = std::time::Duration::from_secs(20);

async fn picture() -> Result<std::sync::Arc<Picture>, String> {
    let _one = READING.lock().await;
    let me = signer::held().into_iter().find(|h| h.kind == Kind::Primary).map(|h| h.player_id);
    let kept = KEPT.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some((_, p)) = kept.filter(|(at, p)| at.elapsed() < KEEP && me.as_deref() == Some(p.me.as_str())) {
        return Ok(p);
    }
    let p = std::sync::Arc::new(read_picture().await?);
    *KEPT.lock().unwrap_or_else(|e| e.into_inner()) = Some((std::time::Instant::now(), p.clone()));
    Ok(p)
}

/// An act of yours changed the grid: the next page reads it again.
pub fn changed() {
    *KEPT.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

async fn read_picture() -> Result<Picture, String> {
    let client = CosmosClient::new();
    let grid = power_grid::read().await?;
    let me = t(&grid, "player_id");
    let rows = |k: &str| grid[k].as_array().cloned().unwrap_or_default();
    let (stations, sources) = (rows("stations"), rows("sources"));
    let all: Vec<Alloc> = client.infra_list("allocation", "Allocation").await?.iter().map(Alloc::of).collect();
    let power = power_grid::powers(&client, all.iter().map(|a| a.id.clone()).collect()).await;
    let edges: Vec<Edge> = all.iter().map(|a| Edge { id: a.id.clone(), source: a.source.clone(), dest: a.destination.clone(), kind: a.kind.clone(), power: power.get(&a.id).copied().unwrap_or(0.0) }).collect();
    let mut net = Net { edges, ..Default::default() };
    for s in stations.iter().filter(|s| s.get("capacity_mw").is_some()) {
        let id = t(s, "id");
        net.cap.insert(id.clone(), f(s, "capacity_mw"));
        net.stations.insert(id.clone(), Split { count: f(s, "connections") as u64, max: f(s, "connection_max_mw") as u64, other_load: 0.0 });
        let named = net.load(&id);
        net.stations.get_mut(&id).expect("just put").other_load = (f(s, "load_mw") - named).max(0.0);
    }
    for s in sources.iter().filter(|s| t(s, "kind") != "substation") {
        net.cap.insert(t(s, "id"), f(s, "capacity_mw"));
    }
    let on = substations::on_stations().ok_or("who is on each station is still loading")?;
    let p = client.entity("player", &me).await?;
    let ga = |k: &str| crate::mcp::loop_util::parse_f64(p.pointer(&format!("/gridAttributes/{k}")));
    let home = crate::mcp::energy_card::substation_of(&p);
    let draw = ga("structsLoad");
    let share = if home.is_empty() { 0.0 } else { net.share(&home) as f64 };

    // What ends on its own block.
    let height = crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0).max(crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0));
    let agreements = client.infra_list("agreement", "Agreement").await?;
    let number = |v: &Value, k: &str| crate::mcp::types::numeric_u64(v.get(k));
    let ends: Vec<(String, f64, String)> = agreements.iter().filter_map(|a| {
        let end = number(a, "endBlock").or_else(|| number(a, "end_block")).filter(|e| *e > height && height > 0)?;
        let alloc = Some(t(a, "allocationId")).filter(|x| !x.is_empty()).unwrap_or_else(|| t(a, "allocation_id"));
        Some((alloc, (end - height) as f64 * block_secs(), t(a, "owner")))
    }).collect();

    let (infusions, sources_unread) = match crate::mcp::tools::infusions::mcp_infusions().await {
        Ok(v) => (v, None),
        Err(e) => (Value::Null, Some(e)),
    };
    let builds = builds_of(&me, height).await;

    let mut subjects = Vec::new();
    for s in &sources {
        let (id, kind) = (t(s, "id"), t(s, "kind"));
        if kind == "substation" || (kind == "player" && id != me) || f(s, "capacity_mw") <= 0.0 && id != me {
            continue;
        }
        let (cap, load) = (f(s, "capacity_mw"), f(s, "load_mw"));
        if id == me {
            let now = cap + share - load - draw;
            let mut events: Vec<Event> = builds.clone();
            // A rental that ends at your station moves your share of it.
            for e in station_events(&net, &home, &ends, &stations) {
                events.push(e);
            }
            let mut losses = made_by(&infusions, &me);
            if share > 0.0 {
                losses.push(Lossable { id: home.clone(), kind: "share", name: Value::Null, power: share, place: home.clone() });
            }
            subjects.push(Subject { id, kind: "player", name: s["name"].clone(), headroom: now, need: 0.0, supply: cap + share, players: 1, dark: (now < 0.0) as usize, events: ahead(now, events), losses });
        } else {
            let now = cap - load;
            subjects.push(Subject { id: id.clone(), kind: "guild", name: s["name"].clone(), headroom: now, need: 0.0, supply: cap, players: 0, dark: 0, events: Vec::new(),
                losses: vec![Lossable { id, kind: "stake", name: Value::Null, power: cap, place: String::new() }] });
        }
    }
    // The stations that matter to you: yours, the one you are on, the ones you feed.
    let fed: HashSet<String> = sources.iter().flat_map(|s| { let id = t(s, "id"); net.edges.iter().filter(move |e| e.source == id).map(|e| e.dest.clone()).collect::<Vec<_>>() }).collect();
    for s in stations.iter().filter(|s| s.get("capacity_mw").is_some() && (s["ours"] == true || t(s, "id") == home || fed.contains(&t(s, "id"))) && f(s, "connections") > 0.0) {
        let id = t(s, "id");
        let none = Vec::new();
        let people = on.get(&id).unwrap_or(&none);
        let share = net.share(&id);
        let need = hungriest(people, share) as f64;
        let now = share as f64 - need;
        let mut losses: Vec<Lossable> = net.edges.iter().filter(|e| e.dest == id).map(|e| Lossable { id: e.id.clone(), kind: if e.kind == "providerAgreement" { "rental" } else { "allocation" }, name: substations::owner_word(&e.source), power: e.power, place: e.source.clone() }).collect();
        losses.sort_by(|a, b| b.power.total_cmp(&a.power));
        losses.truncate(8);
        subjects.push(Subject { id: id.clone(), kind: "substation", name: s["name"].clone(), headroom: now, need, supply: f(s, "usable_total_mw"), players: people.len(), dark: f(s, "dark") as usize, events: ahead(now, station_events(&net, &id, &ends, &stations)), losses });
    }
    // What is short soonest leads, then what is thinnest for its size.
    subjects.sort_by(|a, b| {
        let key = |s: &Subject| (short_in(s.headroom, &s.events).unwrap_or(f64::INFINITY), if s.supply > 0.0 { s.headroom / s.supply } else { 1.0 });
        key(a).0.total_cmp(&key(b).0).then(key(a).1.total_cmp(&key(b).1))
    });

    let mine: HashSet<String> = sources.iter().map(|s| t(s, "id")).collect();
    let gone = watch(&me, net.edges.iter().filter(|e| mine.contains(&e.source)).map(|e| Gone { id: e.id.clone(), source: e.source.clone(), dest: e.dest.clone(), kind: e.kind.clone(), power_mw: e.power, at_ms: 0.0 }).collect());
    Ok(Picture { sources_unread, me, net, on, stations, sources, subjects, draw, share, home, gone, grid })
}

/// Pure: what each scheduled end does to one station's SHARE: a rental into it
/// takes its power away, one it sells gives the power back.
fn station_events(net: &Net, station: &str, ends: &[(String, f64, String)], rows: &[Value]) -> Vec<Event> {
    if station.is_empty() {
        return Vec::new();
    }
    let mut mine: Vec<(&Edge, f64, &String)> = ends.iter().filter_map(|(a, secs, owner)| net.edges.iter().find(|e| e.id == *a && (e.dest == station || e.source == station)).map(|e| (e, *secs, owner))).collect();
    mine.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut n = net.clone();
    mine.into_iter().map(|(e, secs, owner)| {
        let was = n.share(station) as f64;
        let into = e.dest == station;
        n.edges.retain(|x| x.id != e.id);
        if into {
            *n.cap.entry(station.to_string()).or_insert(0.0) -= e.power;
        }
        // Who it is with: the station it is rented from, or who rents it.
        let seller = rows.iter().find(|r| t(r, "id") == e.source).map(|r| t(r, "owner")).unwrap_or_default();
        Event { in_secs: secs, what: if into { "rental_in" } else { "rental_out" }, object: e.id.clone(), who: if into { seller } else { owner.clone() }, count: 1, change: n.share(station) as f64 - was, after: 0.0 }
    }).collect()
}

/// Each type's (build draw, passive draw) by name, both in milliwatts: the
/// synced catalogue holds both in mW (`GameStateSync::into_milliwatts`), as
/// does every load and capacity they are weighed against here.
fn build_trades(types: &HashMap<String, crate::game_state::StructTypeInfo>) -> HashMap<String, (f64, f64)> {
    types
        .values()
        // An extractor or refinery is built switched off (chain v0.24.0).
        .filter_map(|ty| Some((ty.name.clone(), (ty.build_draw? as f64, if ty.ore_mining_difficulty + ty.ore_refining_difficulty > 0 { 0.0 } else { ty.passive_draw? }))))
        .collect()
}

/// Your builds that will finish today: each trades its build draw for its
/// passive draw (`mirror/transition.rs`, the chain's own rule).
async fn builds_of(me: &str, height: u64) -> Vec<Event> {
    let types: HashMap<String, (f64, f64)> = match crate::game_state::GAME_STATE.read() {
        Ok(gs) => build_trades(&gs.struct_types),
        Err(_) => return Vec::new(),
    };
    let owner = [me.to_string()];
    let now = crate::mirror::forecast_now(None, Some(&owner), &crate::mirror::forecast::Options::default()).await;
    now.into_iter().flat_map(|n| n.forecasts).filter(|x| x.kind == crate::mirror::forecast::Kind::Build && x.owner == me)
        .filter_map(|x| {
            let at = x.ready_height?;
            let (build, passive) = types.get(&x.label)?;
            Some(Event { in_secs: at.saturating_sub(height) as f64 * block_secs(), what: "build", object: x.subject.clone(), who: x.label.clone(), count: 1, change: build - passive, after: 0.0 })
        })
        .collect()
}

// ── A loss, played out ───────────────────────────────────────────────────────

struct Played {
    left: f64,
    fell: Vec<Fell>,
    dark: BTreeMap<String, Vec<String>>,
}

fn play(p: &Picture, net: &Net, s: &Subject, l: &Lossable) -> Played {
    let mut after = net.clone();
    let own_cap = |n: &Net| n.cap.get(&p.me).copied().unwrap_or(0.0);
    match s.kind {
        "player" => {
            let share_gone = l.kind == "share";
            let fell = if share_gone { Vec::new() } else { after.lose(&p.me, l.power) };
            let left = own_cap(net) + p.share - net.load(&p.me) - p.draw - l.power;
            let cap = own_cap(&after);
            let mut dark = newly_dark(net, &after, &p.on, Some((&p.me, cap, after.load(&p.me) + p.draw)));
            if share_gone && left < 0.0 {
                dark.entry(p.home.clone()).or_default().push(p.me.clone());
            }
            Played { left, fell, dark }
        }
        "guild" => {
            let left = own_cap_of(net, &s.id) - net.load(&s.id) - l.power;
            let fell = after.lose(&s.id, l.power);
            Played { left, dark: newly_dark(net, &after, &p.on, None), fell }
        }
        _ => {
            // An allocation into the station: it is gone, and the station has less.
            after.edges.retain(|e| e.id != l.id);
            let fell = after.lose(&s.id, l.power);
            Played { left: after.share(&s.id) as f64 - s.need, dark: newly_dark(net, &after, &p.on, None), fell }
        }
    }
}

fn own_cap_of(net: &Net, id: &str) -> f64 {
    net.cap.get(id).copied().unwrap_or(0.0)
}

fn count(dark: &BTreeMap<String, Vec<String>>) -> usize {
    dark.values().map(Vec::len).sum()
}

/// What would make a loss harmless, or smaller, at no cost: lower the route
/// that falls until the source still fits without what was lost, or split it so
/// only a part falls. Each is played out; only ones that help are kept.
fn remedies(p: &Picture, s: &Subject, l: &Lossable, base: &Played) -> Vec<Value> {
    if base.fell.is_empty() || s.kind == "substation" {
        return Vec::new();
    }
    let was = count(&base.dark);
    let mut out = Vec::new();
    // The biggest route of the source itself that fell, which you may change.
    let Some(big) = base.fell.iter().filter(|x| x.edge.source == s.id && x.edge.kind == "dynamic").max_by(|a, b| a.edge.power.total_cmp(&b.edge.power)).map(|x| x.edge.clone()) else { return out };
    let cap_after = own_cap_of(&p.net, &s.id) - l.power;
    let need = if s.kind == "player" { (p.draw - p.share).max(0.0) } else { 0.0 };
    let over = p.net.load(&s.id) + need - cap_after;
    let keep = ((big.power - over) / 1000.0).floor() * 1000.0;
    if over > 0.0 && keep >= 1000.0 {
        let mut net = p.net.clone();
        net.set_power(&big.id, keep);
        // It must not darken anyone by itself.
        let now = count(&newly_dark(&p.net, &net, &p.on, None));
        let after = count(&play(p, &net, s, l).dark);
        if after < was {
            out.push(json!({ "act": "set_power", "allocation": big.id, "destination": big.dest, "power_mw": keep, "less_mw": big.power - keep,
                "each_before_mw": p.net.share(&big.dest), "each_after_mw": net.share(&big.dest), "dark_now": now, "dark_after": after }));
        }
    }
    let parts = 4usize;
    if big.power >= 4000.0 {
        let mut net = p.net.clone();
        net.edges.retain(|e| e.id != big.id);
        let each = (big.power / parts as f64).floor();
        for i in 0..parts {
            // New ids sort after every id the source has only by chance; the
            // worst case is that the parts fall first, so they are played so.
            net.edges.push(Edge { id: if i == 0 { big.id.clone() } else { format!("{}+{i}", big.id) }, power: if i == 0 { big.power - each * (parts - 1) as f64 } else { each }, ..big.clone() });
        }
        let after = count(&play(p, &net, s, l).dark);
        if after < was {
            out.push(json!({ "act": "split", "allocation": big.id, "destination": big.dest, "parts": parts, "signatures": 2 * parts - 1, "dark_now": 0, "dark_after": after }));
        }
    }
    out
}

fn loss_row(p: &Picture, s: &Subject, l: &Lossable) -> (Played, Value) {
    let d = play(p, &p.net, s, l);
    let routes = p.net.edges.iter().filter(|e| e.source == s.id).count();
    let row = json!({
        "id": l.id, "kind": l.kind, "name": l.name, "from": l.place, "power_mw": l.power, "left_mw": d.left,
        "falls": d.fell.iter().filter(|x| x.edge.source == s.id).count(), "routes": routes, "dark": count(&d.dark),
        "steps": d.fell.iter().map(|x| json!({ "id": x.edge.id, "source": x.edge.source, "destination": x.edge.dest, "power_mw": x.edge.power, "still_over_mw": x.still_over, "dark": d.dark.get(&x.edge.dest).map_or(0, Vec::len) })).collect::<Vec<_>>(),
    });
    (d, row)
}

// ── What the pages read ──────────────────────────────────────────────────────

fn event_json(e: &Event) -> Value {
    let name = if e.what == "build" { json!(e.who) } else { substations::owner_word(&e.who) };
    json!({ "in_secs": e.in_secs, "what": e.what, "object": e.object, "who": if e.what == "build" { Value::Null } else { json!(e.who) }, "name": name, "count": e.count, "change_mw": e.change, "after_mw": e.after })
}

/// Pure: the raw power a station needs added so its share never falls under
/// what its hungriest player takes: `need × players` is what must be usable,
/// and a station hands out 90% of what comes in. Whole watts, rounded up.
pub fn to_hold(net: &Net, station: &str, need: f64, worst_share: f64) -> f64 {
    let Some(s) = net.stations.get(station) else { return 0.0 };
    let gap = (need - worst_share).max(0.0) * s.count.max(1) as f64;
    (gap / 0.9 / 1000.0).ceil() * 1000.0
}

fn subject_json(p: &Picture, s: &Subject) -> Value {
    let worst = s.events.iter().map(|e| e.after).fold(s.headroom, f64::min);
    let fix = if worst >= 0.0 { 0.0 } else if s.kind == "substation" { to_hold(&p.net, &s.id, s.need, s.need + worst) } else { (-worst / 1000.0).ceil() * 1000.0 };
    json!({
        "id": s.id, "kind": s.kind, "name": s.name, "headroom_mw": s.headroom, "need_mw": s.need, "supply_mw": s.supply, "players": s.players, "dark": s.dark,
        "short_in_secs": short_in(s.headroom, &s.events), "worst_mw": worst, "fix_mw": fix, "events": s.events.iter().map(event_json).collect::<Vec<_>>(),
    })
}

/// Pure: one line from several step series sampled when they change: the sum
/// of each series' last value, from the first moment all of them are known.
pub fn summed(series: &[(Vec<(f64, f64)>, f64)]) -> Vec<(f64, f64)> {
    let mut times: Vec<f64> = series.iter().flat_map(|(s, _)| s.iter().map(|x| x.0)).collect();
    times.sort_by(f64::total_cmp);
    times.dedup();
    let mut out: Vec<(f64, f64)> = Vec::new();
    for at in times {
        let mut sum = 0.0;
        let mut whole = true;
        for (s, sign) in series {
            match s.iter().rev().find(|x| x.0 <= at) {
                Some(x) => sum += x.1 * sign,
                None => whole = false,
            }
        }
        if whole && out.last().is_none_or(|l| l.1 != sum) {
            out.push((at, sum));
        }
    }
    out
}

/// The last day of a subject's headroom as the guild's store recorded it. A
/// figure that did not move in the window was what it is now; one that did is
/// unknown before its first sample. `Err` = unread, never a flat line.
async fn past(p: &Picture, s: &Subject) -> Result<Vec<(f64, f64)>, String> {
    let client = CosmosClient::new();
    let end = crate::hasher::types::now_millis();
    let start = end - DAY_SECS * 1000.0;
    let src = p.sources.iter().find(|x| t(x, "id") == s.id);
    let own = |k: &str| src.map_or(0.0, |x| f(x, k));
    // (metric, object, sign, value now)
    let ask: Vec<(&str, String, f64, f64)> = match s.kind {
        "player" => {
            let mut v = vec![("capacity", p.me.clone(), 1.0, own("capacity_mw")), ("load", p.me.clone(), -1.0, own("load_mw")), ("structs_load", p.me.clone(), -1.0, p.draw)];
            if !p.home.is_empty() {
                v.push(("connection_capacity", p.home.clone(), 1.0, p.share));
            }
            v
        }
        "guild" => vec![("capacity", s.id.clone(), 1.0, own("capacity_mw")), ("load", s.id.clone(), -1.0, own("load_mw"))],
        _ => vec![("connection_capacity", s.id.clone(), 1.0, p.net.share(&s.id) as f64)],
    };
    let mut series = Vec::new();
    for (metric, object, sign, now) in ask {
        let rows = client.guild.stat_range(metric, &object, (start / 1000.0) as u64, (end / 1000.0) as u64, None, 1000).await?;
        let mut v: Vec<(f64, f64)> = rows.iter().filter_map(|r| Some((r.get("time").and_then(|x| x.as_str()).and_then(crate::mcp::raid_view::parse_guild_time)?, crate::mcp::loop_util::parse_f64(r.get("value"))))).collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        if v.is_empty() {
            v.push((start, now));
        }
        series.push((v, sign));
    }
    Ok(summed(&series).into_iter().map(|(at, v)| (at.max(start), v - s.need)).collect())
}

/// Energy ▸ Outlook, next day: everything you run by when it runs short, and
/// the one asked for (the first by default) with its last day.
pub async fn outlook(subject: Option<&str>) -> Result<Value, String> {
    let p = picture().await?;
    let pick = subject.and_then(|id| p.subjects.iter().find(|s| s.id == id)).or_else(|| p.subjects.first());
    let mut out = json!({ "ok": true, "player_id": p.me, "subjects": p.subjects.iter().map(|s| subject_json(&p, s)).collect::<Vec<_>>(), "stations": p.stations, "sources": p.sources, "now_ms": crate::hasher::types::now_millis() });
    if let Some(s) = pick {
        out["subject"] = subject_json(&p, s);
        match past(&p, s).await {
            Ok(points) => out["past"] = json!(points),
            Err(e) => out["past_error"] = json!(e),
        }
    }
    Ok(out)
}

/// Energy ▸ Outlook, if you lose: each thing one subject stands on, taken away.
/// `try_`: played out as if one allocation already carried another power, so a
/// route being changed says what it does to the risk before it is signed.
pub async fn losses(subject: Option<&str>, pick: Option<&str>, try_: Option<(&str, f64)>) -> Result<Value, String> {
    let mut p = picture().await?;
    if let Some((id, power)) = try_ {
        std::sync::Arc::make_mut(&mut p).net.set_power(id, power);
    }
    let s = subject.and_then(|id| p.subjects.iter().find(|s| s.id == id)).or_else(|| p.subjects.iter().find(|s| s.id == p.me)).ok_or("nothing to lose")?;
    let mut rows: Vec<(Played, Value, usize)> = s.losses.iter().enumerate().map(|(i, l)| { let (d, v) = loss_row(&p, s, l); (d, v, i) }).collect();
    rows.sort_by(|a, b| count(&b.0.dark).cmp(&count(&a.0.dark)).then(a.0.left.total_cmp(&b.0.left)));
    // The one picked, else the smallest loss that still takes somebody down.
    let chosen = pick.and_then(|id| rows.iter().position(|r| r.1["id"] == id))
        .or_else(|| rows.iter().enumerate().filter(|(_, r)| !r.0.dark.is_empty()).min_by(|a, b| s.losses[a.1 .2].power.total_cmp(&s.losses[b.1 .2].power)).map(|(i, _)| i))
        .unwrap_or(0);
    let fixes = rows.get(chosen).map(|r| remedies(&p, s, &s.losses[r.2], &r.0)).unwrap_or_default();
    Ok(json!({
        "ok": true, "player_id": p.me, "subjects": p.subjects.iter().map(|x| json!({ "id": x.id, "kind": x.kind, "name": x.name })).collect::<Vec<_>>(),
        "subject": { "id": s.id, "kind": s.kind, "name": s.name, "headroom_mw": s.headroom, "need_mw": s.need, "supply_mw": s.supply },
        "losses": rows.iter().map(|r| r.1.clone()).collect::<Vec<_>>(), "chosen": rows.get(chosen).map(|r| r.1["id"].clone()), "remedies": fixes, "sources_unread": p.sources_unread, "stations": p.stations, "sources": p.sources,
    }))
}

/// Energy ▸ Power: the grid, and the four answers over it.
pub async fn overview() -> Result<Value, String> {
    let p = picture().await?;
    let soon = p.subjects.iter().filter_map(|s| short_in(s.headroom, &s.events).map(|t| (t, s))).min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, s)| subject_json(&p, s));
    // The worst one loss of yours could do, and the cheapest way out of it.
    let mut worst: Option<(usize, Value, Vec<Value>)> = None;
    for s in p.subjects.iter().filter(|s| s.kind != "substation") {
        for l in &s.losses {
            let (d, mut row) = loss_row(&p, s, l);
            let n = count(&d.dark);
            if n > 0 && worst.as_ref().is_none_or(|w| n > w.0) {
                row["subject"] = json!({ "id": s.id, "name": s.name });
                worst = Some((n, row, remedies(&p, s, l, &d)));
            }
        }
    }
    // Of the losses as bad as the worst, one that something free would fix.
    let mut fix = None;
    for s in p.subjects.iter().filter(|s| s.kind != "substation") {
        for l in &s.losses {
            let (d, row) = loss_row(&p, s, l);
            if let Some(r) = (count(&d.dark) > 0).then(|| remedies(&p, s, l, &d)).into_iter().flatten().find(|r| r["act"] == "set_power" && r["dark_now"] == 0) {
                if fix.as_ref().is_none_or(|(n, _)| count(&d.dark) > *n) {
                    fix = Some((count(&d.dark), json!({ "subject": { "id": s.id, "name": s.name }, "loss": row, "remedy": r })));
                }
            }
        }
    }
    Ok(json!({
        "ok": true, "player_id": p.me, "grid": p.grid, "share_mw": p.share, "structs_mw": p.draw, "home": p.home,
        "soonest": soon, "worst": worst.map(|w| w.1), "sources_unread": p.sources_unread, "fix": fix.map(|f| f.1),
        "gone": p.gone.iter().map(|g| json!({ "id": g.id, "source": g.source, "destination": g.dest, "kind": g.kind, "power_mw": g.power_mw, "at_ms": g.at_ms })).collect::<Vec<_>>(),
    }))
}

// ── What the market rented ───────────────────────────────────────────────────

/// Pure: power on rent at the end of each of the last `days` days, from every
/// agreement the guild's index holds, ended ones too.
pub fn rented_by_day(rows: &[(u64, u64, f64)], height: u64, days: usize) -> Vec<f64> {
    let per = DAY_SECS / block_secs();
    (0..days).map(|d| {
        let at = height as f64 - (days - 1 - d) as f64 * per;
        rows.iter().filter(|(start, end, _)| (*start as f64) <= at && (*end as f64) > at).fold(0.0, |n, r| n + r.2)
    }).collect()
}

/// Thirty days of what the energy market really rented out.
pub async fn market_rented() -> Result<Value, String> {
    let client = CosmosClient::new();
    let mut rows = Vec::new();
    for page in 1..=20u32 {
        let got = client.guild.agreement_all(page).await?;
        let more = got.has_more;
        for a in got.items {
            let n = |k: &str| crate::mcp::types::numeric_u64(a.get(k));
            if let (Some(s), Some(e), Some(c)) = (n("start_block"), n("end_block"), n("capacity")) {
                rows.push((s, e, c as f64));
            }
        }
        if !more {
            break;
        }
    }
    let height = crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0);
    if height == 0 {
        return Err("the chain's height is not known yet".into());
    }
    Ok(json!({ "ok": true, "days": rented_by_day(&rows, height, 30), "agreements": rows.len() }))
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn mcp_power_overview() -> Result<Value, String> {
    overview().await
}

#[tauri::command]
pub async fn mcp_power_outlook(subject: Option<String>) -> Result<Value, String> {
    outlook(subject.as_deref()).await
}

#[tauri::command]
pub async fn mcp_power_losses(subject: Option<String>, loss: Option<String>, allocation: Option<String>, power_mw: Option<f64>) -> Result<Value, String> {
    losses(subject.as_deref(), loss.as_deref(), allocation.as_deref().zip(power_mw)).await
}

#[tauri::command]
pub async fn mcp_power_rented() -> Result<Value, String> {
    market_rented().await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The webapp syncs watts (Command Ship 50 W, Ore Extractor 500 W); the
    /// outlook trades them against milliwatt shares, so both draws arrive in mW.
    /// A build that finishes trades its build draw for its passive draw: net 0.
    #[test]
    fn build_trades_are_milliwatts() {
        use crate::game_state::{GameStateSync, StructTypeInfo};
        let mut types = HashMap::new();
        types.insert("1".to_string(), StructTypeInfo { id: 1, name: "Command Ship".into(), build_draw: Some(50), passive_draw: Some(50.0), ..Default::default() });
        types.insert("14".to_string(), StructTypeInfo { id: 14, name: "Ore Extractor".into(), build_draw: Some(500), passive_draw: Some(500.0), ..Default::default() });
        let gs = GameStateSync { struct_types: types, ..Default::default() }.into_milliwatts();
        let t = build_trades(&gs.struct_types);
        assert_eq!(t["Command Ship"], (50_000.0, 50_000.0));
        assert_eq!(t["Ore Extractor"], (500_000.0, 500_000.0));
        let (b, p) = t["Ore Extractor"];
        assert_eq!(b - p, 0.0, "never 500 − 500,000");
    }

    fn e(id: &str, source: &str, dest: &str, kind: &str, power: f64) -> Edge {
        Edge { id: id.into(), source: source.into(), dest: dest.into(), kind: kind.into(), power }
    }
    fn on(player: &str, own: u64, draw: u64) -> On {
        On { player: player.into(), guild: String::new(), own, draw }
    }
    /// 1-194 has 166 and gives 139.9 to 4-40, 3 to 4-12 and 1 to 4-19 (the canvas's own example, in mW).
    fn net() -> Net {
        let mut n = Net { edges: vec![e("6-201", "1-194", "4-12", "dynamic", 3_000.0), e("6-202", "1-194", "4-40", "dynamic", 139_900.0), e("6-203", "1-194", "4-19", "static", 600.0)], ..Default::default() };
        n.cap = BTreeMap::from([("1-194".into(), 166_000.0), ("4-12".into(), 3_000.0), ("4-40".into(), 139_900.0), ("4-19".into(), 600.0)]);
        n.stations = BTreeMap::from([("4-12".into(), Split { count: 2, ..Default::default() }), ("4-40".into(), Split { count: 2, ..Default::default() }), ("4-19".into(), Split { count: 1, ..Default::default() })]);
        n
    }

    /// Reads the live chain and signs nothing: `cargo test -- --ignored the_live_outlook --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn the_live_outlook_reads() {
        let cut = |v: Value| v.to_string().chars().take(1800).collect::<String>();
        match picture().await {
            Ok(p) => for s in &p.subjects {
                println!("{} {} headroom {} need {} events {} losses {} ", s.kind, s.id, s.headroom, s.need, s.events.len(), s.losses.len());
                for l in &s.losses {
                    println!("   {}", cut(loss_row(&p, s, l).1));
                }
            },
            Err(e) => println!("picture: {e}"),
        }
        println!("rented {:?}", market_rented().await.map(cut));
        let t0 = std::time::Instant::now();
        println!("overview {:?}", overview().await.map(|mut v| { v["grid"] = Value::Null; cut(v) }));
        println!("overview took {:?}", t0.elapsed());
    }

    #[test]
    fn a_generator_two_addresses_fed_is_lost_once_and_whole() {
        let h = |id: &str, kind: &str, mw: f64, who: &str| json!({ "player_id": who, "destination_id": id, "destination_type": kind, "destination_label": format!("{id} · Field Generator"), "capacity_mw": mw });
        let mut dead = h("5-7", "struct", 9e9, "1-1");
        dead["destroyed"] = json!(true);
        let got = made_by(&json!({ "infusions": [h("3-1", "reactor", 30e6, "1-1"), h("5-2", "struct", 20e6, "1-1"), h("5-2", "struct", 160e6, "1-1"), h("5-2", "struct", 5e6, "1-9"), dead] }), "1-1");
        assert_eq!(got.iter().map(|l| (l.id.as_str(), l.kind, l.power)).collect::<Vec<_>>(), [("5-2", "generator", 180e6), ("3-1", "reactor", 30e6)]);
        assert_eq!(got[0].name, json!("Field Generator"));
    }
    #[test]
    fn a_small_loss_takes_whole_allocations_by_id_until_it_fits() {
        let mut n = net();
        let fell = n.lose("1-194", 27_300.0);
        // 143,500 given against 138,700: 6-201 goes first though it is far too
        // small to help, then 6-202 whole, and 6-203 is left standing.
        assert_eq!(fell.iter().map(|f| f.edge.id.as_str()).collect::<Vec<_>>(), ["6-201", "6-202"]);
        assert_eq!(fell[0].still_over, 1_800.0);
        assert_eq!(fell[1].still_over, 0.0);
        assert_eq!((n.share("4-40"), n.share("4-12"), n.share("4-19")), (0, 0, 540));
        assert!(net().lose("1-194", 20_000.0).is_empty(), "what still fits drops nothing");
        let mut lowered = net();
        lowered.set_power("6-202", 135_000.0);
        assert_eq!(lowered.cap["4-40"], 135_000.0);
        assert!(lowered.lose("1-194", 27_300.0).is_empty(), "lowered first, the same loss drops nothing");
    }

    #[test]
    fn a_fall_runs_on_through_the_stations_it_fed() {
        let mut n = net();
        // 4-40 gives 100,000 on to 4-41: without its own feed it cannot.
        n.edges.push(e("6-300", "4-40", "4-41", "dynamic", 100_000.0));
        n.cap.insert("4-41".into(), 100_000.0);
        n.stations.insert("4-41".into(), Split { count: 1, ..Default::default() });
        let fell = n.lose("1-194", 27_300.0);
        assert_eq!(fell.iter().map(|f| f.edge.id.as_str()).collect::<Vec<_>>(), ["6-201", "6-202", "6-300"]);
        assert_eq!(n.share("4-41"), 0);
    }

    #[test]
    fn an_automated_allocation_shrinks_and_never_falls() {
        let mut n = Net { edges: vec![e("6-1", "0-9", "4-1", "automated", 100.0)], ..Default::default() };
        n.cap = BTreeMap::from([("0-9".into(), 100.0), ("4-1".into(), 100.0)]);
        n.stations = BTreeMap::from([("4-1".into(), Split { count: 1, ..Default::default() })]);
        assert!(n.lose("0-9", 40.0).is_empty());
        assert_eq!((n.edges[0].power, n.share("4-1")), (60.0, 54), "90% of the sixty left");
    }

    #[test]
    fn who_goes_dark_is_who_was_lit_and_no_longer_is() {
        let before = net();
        let mut after = net();
        after.lose("1-194", 27_300.0);
        let people = HashMap::from([
            ("4-40".to_string(), vec![on("1-1", 0, 50_000), on("1-2", 60_000, 50_000)]),
            ("4-12".to_string(), vec![on("1-3", 0, 9_000), on("1-4", 0, 1_000)]),
        ]);
        let d = newly_dark(&before, &after, &people, None);
        assert_eq!(d.get("4-40"), Some(&vec!["1-1".to_string()]), "1-2 lives on its own power");
        assert_eq!(d.get("4-12"), Some(&vec!["1-4".to_string()]), "1-3 was dark already");
    }

    #[test]
    fn the_hungriest_powered_player_sets_the_bar() {
        let people = [on("1-1", 0, 1_800), on("1-2", 500, 2_000), on("1-3", 0, 9_000)];
        assert_eq!(hungriest(&people, 2_250), 1_800, "1-3 is dark at this share and sets nothing");
        assert_eq!(hungriest(&[], 5), 0);
    }

    #[test]
    fn the_day_ahead_adds_up_and_says_when_it_runs_short() {
        let ev = |secs: f64, what: &'static str, change: f64| Event { in_secs: secs, what, object: format!("{secs}"), who: String::new(), count: 1, change, after: 0.0 };
        let day = ahead(22.0, vec![ev(22_200.0, "rental_in", -43.0), ev(7_800.0, "build", -2.0), ev(8_000.0, "build", -3.0), ev(200_000.0, "build", -90.0)]);
        assert_eq!(day.iter().map(|e| (e.count, e.after)).collect::<Vec<_>>(), [(2, 17.0), (1, -26.0)], "builds together are one line, and tomorrow is not today");
        assert_eq!(short_in(22.0, &day), Some(22_200.0));
        assert_eq!(short_in(22.0, &day[..1]), None);
        assert_eq!(short_in(-1.0, &[]), Some(0.0));
    }

    #[test]
    fn holding_a_station_up_counts_every_player_and_the_tenth_it_keeps() {
        let mut n = Net::default();
        n.stations.insert("4-66".into(), Split { count: 48, ..Default::default() });
        // 48 players each 600,000 mW short: 28.8 KW usable, 32 KW raw.
        assert_eq!(to_hold(&n, "4-66", 2_100_000.0, 1_500_000.0), 32_000_000.0);
        assert_eq!(to_hold(&n, "4-66", 1.0, 5.0), 0.0);
    }

    #[test]
    fn a_rental_s_end_moves_the_share_of_the_station_it_feeds() {
        let mut n = Net { edges: vec![e("6-9", "4-5", "4-1", "providerAgreement", 1_000.0)], ..Default::default() };
        n.cap = BTreeMap::from([("4-1".into(), 3_000.0), ("4-5".into(), 9_000.0)]);
        n.stations = BTreeMap::from([("4-1".into(), Split { count: 1, ..Default::default() }), ("4-5".into(), Split { count: 1, ..Default::default() })]);
        let ends = [("6-9".to_string(), 60.0, "1-7".to_string())];
        let into = station_events(&n, "4-1", &ends, &[json!({ "id": "4-5", "owner": "1-88" })]);
        assert_eq!((into[0].what, into[0].change, into[0].who.as_str()), ("rental_in", -900.0, "1-88"));
        let out = station_events(&n, "4-5", &ends, &[]);
        assert_eq!((out[0].what, out[0].change, out[0].who.as_str()), ("rental_out", 1_000.0, "1-7"), "the seller gets it back whole");
    }

    #[test]
    fn step_series_are_summed_only_where_all_are_known() {
        let cap = vec![(0.0, 10.0), (50.0, 12.0)];
        let load = vec![(20.0, 4.0), (60.0, 9.0)];
        assert_eq!(summed(&[(cap, 1.0), (load, -1.0)]), [(20.0, 6.0), (50.0, 8.0), (60.0, 3.0)]);
    }

    #[test]
    fn what_vanished_is_told_from_what_ended_or_was_stopped() {
        let g = |id: &str, kind: &str| Gone { id: id.into(), source: "1-1".into(), dest: "4-1".into(), kind: kind.into(), power_mw: 1.0, at_ms: 0.0 };
        let known = BTreeMap::from([("6-1".to_string(), g("6-1", "dynamic")), ("6-10".to_string(), g("6-10", "static")), ("6-2".to_string(), g("6-2", "providerAgreement"))]);
        let lost = missing(&known, &[g("6-10", "static")], 5.0);
        assert_eq!(lost.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["6-1"], "a rental ends on its own");
    }

    #[test]
    fn the_market_s_days_count_what_was_on_rent_at_each() {
        let per = (DAY_SECS / block_secs()) as u64;
        let h = per * 100;
        let rows = [(h - per * 3, h - per / 2, 5.0), (h - 10, h + 10, 7.0)];
        assert_eq!(rented_by_day(&rows, h, 3), [5.0, 5.0, 7.0]);
    }
}
