//! Energy ▸ Allocations and Stations: where every watt you run comes from and
//! goes to, and the acts that move it.
//!
//! What the chain allows (structsd v0.23, `x/structs/keeper`):
//!
//! * A source is a player, a guild or a station you hold Source allocation on.
//!   A station gives at most 90% of what comes in.
//! * An allocation is made with no destination. Pointing it at a station is a
//!   second message, needs nothing from the station, and may be any station on
//!   the chain that is not closing. Until then it still takes its source's power.
//! * `dynamic` is changed and deleted at will. `static` has its power once and
//!   is deleted by nobody, unless its source is a guild's, then by its owner.
//!   `automated` is all its source has and follows it: one for a source, and
//!   only while the source gives nothing else. `providerAgreement` is made by
//!   renting and ends with its agreement.
//! * A source whose load passes its capacity loses its allocations in the order
//!   of the source index, which is the id AS TEXT (6-10 before 6-9), not the
//!   order they were made ([`fall_order`]).
//! * Deleting a station sends its players to a named station or to none, ends
//!   what feeds it and what it gives, and only disconnects a rented agreement.
//!
//! Every act is [`plan`]ned from fresh reads, shown, and planned again when it
//! is signed: the two must ask for the same messages from the same signers.

use std::collections::HashMap;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mcp::contribution::{executed, made_id};
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::guild_admin::bits;
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::send_guard::signer_lacks;
use crate::mcp::signer::{self, Held, Kind, OwnerChain, Resolution, Via};
use crate::mcp::substations::{self, guild_word, owner_word};
use crate::mcp::types::{ObjectId, ObjectKind};

const ALLOC: &str = "$allocation";
const STATION: &str = "$station";
/// R3: the offer an earlier step made (its receipt is empty: the id rides in its EventProvider).
const PROVIDER: &str = "$provider";
/// R3: a `makes` "response type" that reads the made id from the transaction's typed event instead.
const EVENT_PROVIDER: &str = "event:EventProvider";
/// R3: the most players one offer names as renters at creation (one transaction).
const RENTERS_MAX: usize = 20;
/// The most players one transaction moves (one message), and one act (three of them).
const MOVE_ONE_TX: usize = 100;
const MOVE_MAX: usize = 3 * MOVE_ONE_TX;
/// The most routes one saved split changes.
const SHARE_MAX: usize = 12;
const SAFE_INTEGER: u64 = (1 << 53) - 1;
static SIGNING: std::sync::LazyLock<tokio::sync::Mutex<()>> = std::sync::LazyLock::new(|| tokio::sync::Mutex::new(()));

fn is_id(v: &str, kind: ObjectKind) -> bool {
    ObjectId::parse(v).is_ok_and(|o| o.kind == kind)
}

fn text(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string()
}

// ── Allocations ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Alloc {
    pub id: String,
    pub kind: String,
    pub source: String,
    pub destination: String,
    pub controller: String,
}

impl Alloc {
    pub fn of(v: &Value) -> Alloc {
        let a = v.get("Allocation").unwrap_or(v);
        let kind = text(a, "type");
        Alloc {
            id: text(a, "id"),
            kind: if kind.is_empty() { "static".into() } else { kind },
            source: text(a, "sourceObjectId"),
            destination: text(a, "destinationId"),
            controller: text(a, "controller"),
        }
    }
}

/// Pure: the order a short source sheds its allocations in. The keeper walks
/// the source index, whose key is the allocation id's own text.
pub fn fall_order(ids: &mut [String]) {
    ids.sort();
}

/// An allocation's power: the grid the snapshot keeps from the live stream,
/// else its own record.
async fn power_of(client: &CosmosClient, id: &str) -> Option<f64> {
    let kept = crate::mcp::perception::with_snapshot(|s| s.grid_value(id, "power")).flatten();
    if let Some(p) = kept.filter(|p| *p > 0) {
        return Some(p as f64);
    }
    let v = client.infra_entity("allocation", id).await.ok()?;
    Some(num(v.pointer("/gridAttributes/power")))
}

pub(crate) async fn powers(client: &CosmosClient, ids: Vec<String>) -> HashMap<String, f64> {
    let c = client.clone();
    crate::mcp::loop_util::map_concurrent(ids, 8, move |id| {
        let c = c.clone();
        async move { (id.clone(), power_of(&c, &id).await) }
    })
    .await
    .into_iter()
    .filter_map(|(id, p)| p.map(|p| (id, p)))
    .collect()
}

// ── Sources ──────────────────────────────────────────────────────────────────

fn kind_word(id: &str) -> &'static str {
    match ObjectId::parse(id).map(|o| o.kind) {
        Ok(ObjectKind::Player) => "player",
        Ok(ObjectKind::Guild) => "guild",
        Ok(ObjectKind::Substation) => "substation",
        Ok(ObjectKind::Reactor) => "reactor",
        _ => "other",
    }
}

/// What a source has and what it already gives (mW), read for `fresh` acts
/// from the chain and for a list from the live snapshot.
async fn reading(client: &CosmosClient, id: &str, fresh: bool) -> Result<(f64, f64), String> {
    let usable = |cap: f64| if kind_word(id) == "substation" { crate::mcp::guild_power::substation_usable(cap, 0.0) } else { cap };
    if !fresh {
        let kept = crate::mcp::perception::with_snapshot(|s| Some((s.grid_value(id, "capacity")?, s.grid_value(id, "load")?))).flatten();
        if let Some((c, l)) = kept {
            return Ok((usable(c as f64), l as f64));
        }
    }
    if kind_word(id) == "guild" {
        // A guild's record carries no grid figures: its two grid rows do.
        let at = |k: &'static str| async move { client.lcd_get(&format!("/structs/grid/{k}-{id}")).await.map(|v| num(v.pointer("/gridRecord/value"))) };
        return Ok((at("2").await?, at("3").await?));
    }
    let v = client.query_entity(kind_word(id), id).await.map_err(|e| format!("could not read {id}: {e}"))?;
    let g = |k: &str| num(v.pointer(&format!("/gridAttributes/{k}")));
    Ok((usable(g("capacity")), g("load")))
}

/// Pure: what a source can still give.
pub fn spare(capacity: f64, load: f64) -> f64 {
    (capacity - load).max(0.0)
}

/// Pure: the held identity that answers for a source it or its guild owns.
fn owner_signer(held: &[Held], object: &str, owner: &str, guild: Option<&str>, guild_owner: Option<&str>) -> Option<signer::Signer> {
    let chain = OwnerChain { object: object.into(), owner: owner.into(), guild: guild.map(String::from), guild_owner: guild_owner.map(String::from) };
    signer::pick_owner(&signer::need_of("allocate"), &chain, held)?.signer().cloned()
}

struct Source {
    id: String,
    name: Value,
    guild: Option<String>,
    signer: signer::Signer,
}

/// Everything you can give from: your account, the guilds you own, the
/// stations you or they own, what your own guild lets your rank give from, and
/// every replicant with power of its own.
async fn sources(client: &CosmosClient, held: &[Held], stations: &[Value]) -> Vec<Source> {
    let mut out: Vec<Source> = Vec::new();
    let guilds = signer::held_guilds(client).await;
    for h in held.iter().filter(|h| h.kind == Kind::Primary) {
        if let Some(s) = owner_signer(held, &h.player_id, &h.player_id, None, None) {
            out.push(Source { id: h.player_id.clone(), name: json!(h.name), guild: None, signer: s });
        }
    }
    for g in &guilds {
        out.push(Source { id: g.guild_id.clone(), name: json!(g.name), guild: Some(g.guild_id.clone()), signer: g.signer.clone() });
    }
    for st in stations.iter().filter(|s| s["ours"] == true && s["closing"] != true) {
        let (id, owner) = (text(st, "id"), text(st, "owner"));
        let by = guilds.iter().find(|g| g.guild_id == owner);
        if let Some(s) = owner_signer(held, &id, &owner, by.map(|g| g.guild_id.as_str()), by.map(|g| g.signer.player_id())) {
            out.push(Source { id, name: st["name"].clone(), guild: by.map(|g| g.guild_id.clone()), signer: s });
        }
    }
    // What a rank in your own guild opens: its treasury and its stations.
    if let Some(me) = held.iter().find(|h| h.kind == Kind::Primary) {
        let (mine, _) = signer::guild_rank_of(client, &me.player_id).await;
        if !mine.is_empty() && !guilds.iter().any(|g| g.guild_id == mine) {
            let mut ask = vec![(mine.clone(), json!(crate::guild_directory::guild_name(&mine)))];
            ask.extend(stations.iter().filter(|s| text(s, "owner") == mine && s["closing"] != true).map(|s| (text(s, "id"), s["name"].clone())));
            for (id, name) in ask {
                if let Ok(Resolution::Held(s)) = signer::signer_for_with(client, "allocate", &id).await {
                    out.push(Source { id, name, guild: Some(mine.clone()), signer: s });
                }
            }
        }
    }
    // A player with no power of its own has nothing to give.
    let powered: Vec<String> = crate::mcp::perception::with_snapshot(|s| held.iter().filter(|h| s.grid_attr(&h.player_id, "capacity").unwrap_or(0) > 0).map(|h| h.player_id.clone()).collect()).unwrap_or_default();
    for h in held.iter().filter(|h| h.kind != Kind::Primary && powered.contains(&h.player_id)) {
        if let Some(s) = owner_signer(held, &h.player_id, &h.player_id, None, None) {
            out.push(Source { id: h.player_id.clone(), name: json!(h.name), guild: None, signer: s });
        }
    }
    out
}

/// Pure: what the chain lets you do with an allocation, given who you are to
/// its source and to its controller.
pub fn may(a: &Alloc, source: bool, source_admin: bool, guild_source: bool, controls: bool) -> (bool, bool, bool) {
    let power = source && a.kind == "dynamic";
    let stop = match a.kind.as_str() {
        "dynamic" => source,
        "static" | "automated" => guild_source && source_admin,
        _ => false,
    };
    (power, stop, controls)
}

/// Energy ▸ Allocations: your sources, what each gives in the order it would
/// fall, what feeds you from elsewhere, and every station by name.
pub async fn read() -> Result<Value, String> {
    let client = CosmosClient::new();
    let held = signer::held();
    let me = held.iter().find(|h| h.kind == Kind::Primary).map(|h| h.player_id.clone()).ok_or("primary player not synced yet")?;
    let (stations, rows) = tokio::try_join!(substations::table(&client), client.infra_list("allocation", "Allocation"))?;
    let guilds: Vec<String> = signer::held_guilds(&client).await.into_iter().map(|g| g.guild_id).collect();
    let mine = |id: &str| held.iter().any(|h| h.player_id == id) || guilds.iter().any(|g| g == id);
    let srcs = sources(&client, &held, &stations).await;
    let allocs: Vec<Alloc> = rows.iter().map(Alloc::of).collect();
    let shown: Vec<&Alloc> = allocs.iter().filter(|a| srcs.iter().any(|s| s.id == a.source) || mine(&a.controller)).collect();
    let power = powers(&client, shown.iter().map(|a| a.id.clone()).collect()).await;

    let mut order: HashMap<&str, Vec<String>> = HashMap::new();
    for a in &allocs {
        order.entry(a.source.as_str()).or_default().push(a.id.clone());
    }
    order.values_mut().for_each(|v| fall_order(v));

    let mut out_sources = Vec::new();
    for s in &srcs {
        let figures = reading(&client, &s.id, s.id == me).await.ok();
        let given: Vec<&&Alloc> = shown.iter().filter(|a| a.source == s.id).collect();
        out_sources.push(json!({
            "id": s.id, "kind": kind_word(&s.id), "name": s.name, "guild": s.guild.as_deref().map(guild_word), "primary": s.id == me,
            "capacity_mw": figures.map(|f| f.0), "load_mw": figures.map(|f| f.1), "spare_mw": figures.map(|f| spare(f.0, f.1)),
            "allocations": given.len(), "automated": given.iter().any(|a| a.kind == "automated"),
            "signs_as": s.signer.json(),
        }));
    }
    let out_allocs: Vec<Value> = shown.iter().map(|a| {
        let src = srcs.iter().find(|s| s.id == a.source);
        let admin = src.is_some_and(|s| matches!(s.signer.via, Via::Owner | Via::GuildOwner));
        let (can_power, can_stop, can_move) = may(a, src.is_some(), admin, src.is_some_and(|s| s.guild.is_some()), mine(&a.controller));
        let line = order.get(a.source.as_str());
        json!({
            "id": a.id, "kind": a.kind, "source": a.source, "source_name": src.map(|s| s.name.clone()).unwrap_or_else(|| owner_word(&a.source)),
            "destination": a.destination, "controller": a.controller, "controller_name": owner_word(&a.controller),
            "power_mw": power.get(&a.id), "falls": line.and_then(|l| l.iter().position(|i| *i == a.id)).map(|n| n + 1), "of": line.map(Vec::len),
            "yours": src.is_some(), "can_power": can_power, "can_stop": can_stop, "can_move": can_move,
        })
    }).collect();
    Ok(json!({ "ok": true, "player_id": me, "sources": out_sources, "allocations": out_allocs, "stations": stations }))
}

/// Every station on the chain with its guilds: what a guild's dossier reads.
pub async fn stations() -> Result<Value, String> {
    Ok(json!({ "ok": true, "stations": substations::table(&CosmosClient::new()).await? }))
}

// ── One station ──────────────────────────────────────────────────────────────

/// Which of a station's players a page asks for.
fn wanted(p: &substations::On, view: &str, guild: &str, share: u64, ours: &std::collections::HashSet<String>) -> bool {
    (guild.is_empty() || p.guild == guild) && match view {
        "dark" => p.short(share).is_some(),
        "yours" => ours.contains(&p.player),
        _ => true,
    }
}

/// One station, opened: its row, everything that feeds it and everything it
/// gives on (anybody's), and a page of the players on it (no power first).
pub async fn station(id: &str, view: &str, find: &str, page: usize) -> Result<Value, String> {
    if !is_id(id, ObjectKind::Substation) {
        return Err(format!("'{id}' is not a substation id (they look like 4-12)"));
    }
    let client = CosmosClient::new();
    let held = signer::held();
    let (rows, allocs) = tokio::try_join!(substations::table(&client), client.infra_list("allocation", "Allocation"))?;
    let row = rows.into_iter().find(|r| r["id"] == id).ok_or_else(|| format!("no substation {id} on chain"))?;
    let edges: Vec<Alloc> = allocs.iter().map(Alloc::of).filter(|a| a.destination == id || a.source == id).collect();
    let power = powers(&client, edges.iter().map(|a| a.id.clone()).collect()).await;
    let edge = |a: &Alloc, other: &str| json!({
        "id": a.id, "kind": a.kind, "power_mw": power.get(&a.id), "object": other,
        "name": if other.starts_with("4-") { Value::Null } else { owner_word(other) },
        "guild": if other.starts_with("1-") { crate::mcp::perception::with_snapshot(|s| s.player_row(other).and_then(|r| r.get("guildId").and_then(|g| g.as_str()).map(String::from))).flatten().filter(|g| !g.is_empty()).map(|g| guild_word(&g)) } else { None },
        "yours": held.iter().any(|h| h.player_id == a.source),
    });
    let by_power = |v: &mut Vec<Value>| v.sort_by(|a, b| num(b.get("power_mw")).total_cmp(&num(a.get("power_mw"))));
    let mut fed: Vec<Value> = edges.iter().filter(|a| a.destination == id).map(|a| edge(a, &a.source)).collect();
    let mut gives: Vec<Value> = edges.iter().filter(|a| a.source == id).map(|a| edge(a, &a.destination)).collect();
    by_power(&mut fed);
    by_power(&mut gives);

    let share = row["share_mw"].as_u64().unwrap_or(0);
    let ours: std::collections::HashSet<String> = held.iter().map(|h| h.player_id.clone()).collect();
    let all = substations::on_stations().map(|mut m| m.remove(id).unwrap_or_default());
    let (view, guild) = view.strip_prefix("guild:").map(|g| ("all", g)).unwrap_or((view, ""));
    let needle = find.trim().to_lowercase();
    let players = all.map(|on| {
        let mut on: Vec<substations::On> = on.into_iter().filter(|p| wanted(p, view, guild, share, &ours))
            .filter(|p| needle.is_empty() || p.player == needle || crate::mcp::feed::name_of(&p.player).to_lowercase().contains(&needle)).collect();
        // Who has no power leads, the worst off first; then who takes the most.
        on.sort_by_key(|p| (std::cmp::Reverse(p.short(share)), std::cmp::Reverse(p.draw.saturating_sub(p.own).min(share)), p.player.clone()));
        let total = on.len();
        const PER: usize = 10;
        let page = page.min(total.saturating_sub(1) / PER);
        json!({ "total": total, "page": page, "per": PER, "rows": on.iter().skip(page * PER).take(PER).map(|p| json!({
            "id": p.player, "name": owner_word(&p.player), "guild": if p.guild.is_empty() { Value::Null } else { guild_word(&p.guild) },
            "own_mw": p.own, "draw_mw": p.draw, "takes_mw": p.draw.saturating_sub(p.own).min(share), "needs_mw": p.short(share),
            "yours": ours.contains(&p.player),
        })).collect::<Vec<_>>() })
    });
    // What you may do to it, each with who would sign.
    let mut may = serde_json::Map::new();
    for (act, verb) in [("cap", "update"), ("players", "connect"), ("close", "revoke"), ("give", "allocate")] {
        if let Ok(Resolution::Held(s)) = signer::signer_for_with(&client, verb, id).await {
            may.insert(act.into(), s.json());
        }
    }
    // R3: a closing station's progress, as the chain works it off (`substation_cache.go` ProcessDeletion).
    let closing = if row["closing"] == true {
        let to = client.query_entity("substation", id).await.ok()
            .and_then(|v| v.pointer("/Substation/deletionMigrationSubstationId").or_else(|| v.pointer("/Substation/deletion_migration_substation_id")).and_then(|x| x.as_str()).map(String::from))
            .unwrap_or_default();
        let on = players.as_ref().map(|p| p["total"].as_u64().unwrap_or(0)).or_else(|| row["connections"].as_u64()).unwrap_or(0);
        Some(closing_progress(on, gives.len() as u64, fed.len() as u64, &to))
    } else {
        None
    };
    Ok(json!({ "ok": true, "station": row, "fed_by": fed, "gives": gives, "players": players, "may": may, "closing": closing }))
}

/// R3: the rows the chain may work off in one block, across every station
/// closing and every cascade queued (`types.GridCascadeBlockBudget`).
pub const CLOSE_ROWS_A_BLOCK: u64 = 256;

/// R3 · Pure: what is left of a closing station, in the chain's order — its
/// players moved first, then what it gives on ends, then what feeds it ends
/// (a rental is only detached) — and how many blocks that takes at the least.
pub fn closing_progress(players: u64, gives: u64, fed: u64, to: &str) -> Value {
    let steps = [("players", players), ("gives", gives), ("fed", fed)];
    let now = steps.iter().find(|(_, n)| *n > 0).map(|(k, _)| *k).unwrap_or("finishing");
    let mut seen_now = false;
    let rows: Vec<Value> = steps.iter().map(|(k, n)| {
        let state = if *n == 0 && !seen_now { "done" } else if !seen_now { seen_now = true; "now" } else { "waiting" };
        json!({ "step": k, "left": n, "state": state })
    }).collect();
    let left = players + gives + fed;
    json!({
        "to": if to.is_empty() { Value::Null } else { json!(to) },
        "to_name": if to.is_empty() { Value::Null } else { json!(owner_word(to)) },
        "now": now, "steps": rows, "left": left, "per_block": CLOSE_ROWS_A_BLOCK,
        // At the least: the budget is shared by every cascade queued.
        "blocks_at_least": left.div_ceil(CLOSE_ROWS_A_BLOCK).max(1),
    })
}

// ── Acts ─────────────────────────────────────────────────────────────────────

#[derive(Clone, Debug)]
struct Step {
    words: String,
    type_url: &'static str,
    payload: Value,
    signer: signer::Signer,
    bits: u64,
    /// What its receipt makes: (the token later steps name it by, response type, field, kind).
    makes: Option<(&'static str, &'static str, &'static str, ObjectKind)>,
    /// R3: more messages signed in the SAME transaction by the same signer, after this one.
    more: Vec<(&'static str, Value)>,
}

#[derive(Default)]
struct Plan {
    title: String,
    steps: Vec<Step>,
    problems: Vec<String>,
    warnings: Vec<String>,
    effect: serde_json::Map<String, Value>,
    about: String,
}

/// Who signs `verb` on `object`, or the problem that nobody here can.
async fn who_signs(client: &CosmosClient, plan: &mut Plan, verb: &str, object: &str) -> Option<signer::Signer> {
    match signer::signer_for_with(client, verb, object).await {
        Ok(Resolution::Held(s)) => Some(s),
        Ok(r) => {
            plan.problems.push(r.needs_words().unwrap_or_else(|| "nobody you hold can sign this".into()));
            None
        }
        Err(e) => {
            plan.problems.push(e);
            None
        }
    }
}

fn step(words: impl Into<String>, type_url: &'static str, payload: Value, signer: &signer::Signer, bits: u64) -> Step {
    Step { words: words.into(), type_url, payload, signer: signer.clone(), bits, makes: None, more: Vec::new() }
}

/// The station record a destination must have: on chain and taking connections.
async fn open_station(client: &CosmosClient, plan: &mut Plan, id: &str) -> Option<Value> {
    if !is_id(id, ObjectKind::Substation) {
        plan.problems.push(format!("'{id}' is not a substation id (they look like 4-12)"));
        return None;
    }
    match client.query_entity("substation", id).await {
        Ok(v) if v.pointer("/Substation/id").and_then(|x| x.as_str()) == Some(id) => {
            if crate::mcp::tools::board_pages::substation_deletion_pending(&v) {
                plan.problems.push(format!("{id} is closing and takes no more power or players"));
            }
            Some(v)
        }
        Ok(_) => { plan.problems.push(format!("no substation {id} on chain")); None }
        Err(e) => { plan.problems.push(format!("could not read {id}: {e}")); None }
    }
}

async fn allocation(client: &CosmosClient, id: &str) -> Result<(Alloc, f64), String> {
    if !is_id(id, ObjectKind::Allocation) {
        return Err(format!("'{id}' is not an allocation id (they look like 6-1)"));
    }
    let v = client.query_entity("allocation", id).await.map_err(|e| format!("could not read {id}: {e}"))?;
    let a = Alloc::of(&v);
    if a.id != id {
        return Err(format!("{id} is gone"));
    }
    Ok((a, num(v.pointer("/gridAttributes/power"))))
}

fn mw_arg(args: &Value, key: &str) -> Result<u64, String> {
    let v = &args[key];
    v.as_u64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|n| *n <= SAFE_INTEGER).ok_or_else(|| format!("{key} is a whole number of milliwatts"))
}

fn watts(mw: f64) -> String {
    crate::mcp::tools::format::format_power(mw)
}

const CREATE: &str = "/structs.structs.MsgAllocationCreate";
const UPDATE: &str = "/structs.structs.MsgAllocationUpdate";
const CONNECT: &str = "/structs.structs.MsgSubstationAllocationConnect";

/// Pure: why a source cannot give `want` more, as the keeper checks it
/// (`validateInitialPower`, `validateSource`).
pub fn give_refusal(kind: &str, want: f64, capacity: f64, load: f64) -> Option<String> {
    match kind {
        "automated" if load > 0.0 => Some(format!("an automated allocation needs a source that gives nothing else; this one gives {}", watts(load))),
        "automated" if capacity <= 0.0 => Some("the source has no power".into()),
        "automated" => None,
        _ if want <= 0.0 => Some("set how much power".into()),
        _ if want > spare(capacity, load) => Some(format!("the source can spare {}", watts(spare(capacity, load)))),
        _ => None,
    }
}

/// The allocation legs of an act: make one (or grow the one that already does
/// the same), and say what that leaves its source. Returns the station's gain.
async fn give(client: &CosmosClient, plan: &mut Plan, args: &Value, to: &str) -> Result<(f64, bool), String> {
    let source = text(args, "source");
    if !matches!(kind_word(&source), "player" | "guild" | "substation") {
        return Err(format!("'{source}' is not a player, guild or substation"));
    }
    let kind = Some(text(args, "kind")).filter(|k| !k.is_empty()).unwrap_or_else(|| "dynamic".into());
    if !matches!(kind.as_str(), "dynamic" | "static" | "automated") {
        return Err(format!("'{kind}' is not a kind you can make (dynamic, static or automated)"));
    }
    let (capacity, load) = reading(client, &source, true).await?;
    let want = if kind == "automated" { capacity } else { mw_arg(args, "power_mw")? as f64 };
    if let Some(why) = give_refusal(&kind, want, capacity, load) {
        plan.problems.push(why);
    }
    if !to.is_empty() && to == source {
        plan.problems.push(format!("{source} cannot feed itself"));
    }
    plan.effect.insert("source".into(), json!({ "id": source, "spare_mw": spare(capacity, load), "spare_after_mw": spare(capacity, load + want) }));
    let Some(s) = who_signs(client, plan, "allocate", &source).await else { return Ok((want, false)) };

    // The same source already feeds the same station: its power grows, in one
    // signature, and no second allocation is left to fall on its own.
    if kind == "dynamic" && !to.is_empty() && to != STATION {
        let rows = client.infra_list_live("allocation", "Allocation").await?;
        let same = rows.iter().map(Alloc::of).find(|a| a.source == source && a.destination == to && a.kind == "dynamic");
        if let Some(a) = same {
            let (_, now) = allocation(client, &a.id).await?;
            plan.effect.insert("grows".into(), json!({ "id": a.id, "power_mw": now, "power_after_mw": now + want }));
            plan.steps.push(step(format!("{} carries {}", a.id, watts(now + want)), UPDATE, json!({ "allocationId": a.id, "power": ((now + want) as u64).to_string() }), &s, bits::SOURCE_ALLOCATION));
            return Ok((want, true));
        }
    }
    // Left unnamed, the controller is the signer, or the guild when the source
    // is a guild's (`msg_server_allocation_create.go`).
    let mut make = step(format!("make a {kind} allocation of {} from {source}", watts(want)), CREATE,
        json!({ "sourceObjectId": source, "allocationType": kind, "power": if kind == "automated" { "0".to_string() } else { (want as u64).to_string() } }), &s, bits::SOURCE_ALLOCATION);
    make.makes = Some((ALLOC, "/structs.structs.MsgAllocationCreateResponse", "allocationId", ObjectKind::Allocation));
    plan.steps.push(make);
    let guild_side = signer::owner_chain(client, &source).await.is_ok_and(|c| c.guild.is_some());
    if !to.is_empty() && !controls_what_it_makes(guild_side, &s.via) {
        // A rank may make it, but the guild controls it: pointing it somewhere
        // is a right on the allocation itself, which a rank does not carry.
        plan.problems.push(format!("your rank can set power aside from {source}, but only its guild's owner can connect it. Choose no destination"));
    }
    Ok((want, false))
}

/// Pure: a route in `parts`: what the one there is keeps, and each new one.
pub fn split_of(power: u64, parts: u64) -> (u64, u64) {
    let each = power / parts.max(1);
    (power - each * (parts.max(1) - 1), each)
}

/// Pure: why an offer would be refused, or could never be rented.
pub fn offer_refusal(most: u64, least: u64, rate: u64, per: u64, shortest: u64, longest: u64, denom: &str) -> Vec<String> {
    let mut out = Vec::new();
    if most == 0 || least == 0 || least > most {
        out.push("set how much power, the least of it no more than the most".into());
    }
    if per > 1 && least <= most && most / per * per < least.max(1) {
        // `Provider.ValidateTerms`: some rental must be possible.
        out.push(format!("the price is for each {}: let a rental be that much", watts(per as f64)));
    }
    if rate == 0 {
        out.push("the price is a whole number of the coin, 1 or more".into());
    }
    if shortest == 0 || longest < shortest {
        out.push("set how long it can be rented for".into());
    }
    if denom != "ualpha" && !denom.strip_prefix("uguild.").is_some_and(|g| is_id(g, ObjectKind::Guild)) {
        out.push("price it in Alpha or a guild's token".into());
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn offer_payload(station: &str, rate: u64, per: u64, denom: &str, access: &str, least: u64, most: u64, shortest: u64, longest: u64, penalties: (&str, &str)) -> Value {
    json!({
        "substationId": station, "rate": { "denom": denom, "amount": rate.to_string() }, "rateCapacity": per.max(1).to_string(), "accessPolicy": access,
        // LegacyDec on the wire: the fraction × 10^18 as an integer string (`guild_admin::legacy_dec_wire`).
        "providerCancellationPenalty": penalties.0, "consumerCancellationPenalty": penalties.1,
        "capacityMinimum": least.to_string(), "capacityMaximum": most.to_string(), "durationMinimum": shortest.to_string(), "durationMaximum": longest.to_string(),
    })
}

// ── R3: an offer's penalties and who may rent it, chosen at creation ─────────

/// R3 · Pure: a cancellation penalty as asked (a fraction from 0 to 1, as a
/// number or text; absent = none) in its LegacyDec wire form.
pub fn penalty_arg(v: &Value, who: &str) -> Result<String, String> {
    let text = match v {
        Value::Null => return Ok("0".into()),
        Value::Number(n) => match n.as_f64() {
            Some(f) if f.is_finite() && f >= 0.0 => format!("{f:.6}"),
            _ => return Err(format!("{who} penalty is a fraction from 0 to 1 (0.1 = 10%)")),
        },
        Value::String(s) if s.trim().is_empty() => return Ok("0".into()),
        Value::String(s) => s.trim().to_string(),
        _ => return Err(format!("{who} penalty is a fraction from 0 to 1 (0.1 = 10%)")),
    };
    crate::mcp::guild_admin::legacy_dec_wire(&text).map_err(|_| format!("{who} penalty is a fraction from 0 to 1 (0.1 = 10%)"))
}

/// R3 · Pure: a wire penalty back as a fraction, for the page.
fn penalty_fraction(wire: &str) -> f64 {
    wire.parse::<f64>().map(|w| w / 1e18).unwrap_or(0.0)
}

/// R3: who may rent a guild-only offer: a rank bar for the signer's guild
/// (`u64::MAX` = every member, today's and later) and players by name.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Renters {
    pub rank: Option<u64>,
    pub players: Vec<String>,
}

/// R3 · Pure: the renters asked for (`rank`: a whole number from 1, or "all";
/// `players`: player ids). The owner is left out: it may rent its own offer.
pub fn renters_arg(args: &Value, me: &str) -> Result<Renters, String> {
    let rank = match &args["rank"] {
        Value::Null => None,
        Value::String(s) if s.trim() == "all" => Some(crate::mcp::ticket_acts::ANY_RANK),
        v => match v.as_u64().or_else(|| v.as_str()?.trim().parse().ok()) {
            Some(r) if r >= 1 => Some(r),
            _ => return Err("a rank is a whole number from 1, or every member".into()),
        },
    };
    let mut players: Vec<String> = Vec::new();
    for v in args["players"].as_array().into_iter().flatten() {
        let id = v.as_str().unwrap_or("").trim().to_string();
        if !is_id(&id, ObjectKind::Player) {
            return Err(format!("'{id}' is not a player id (they look like 1-12)"));
        }
        if id != me && !players.contains(&id) {
            players.push(id);
        }
    }
    if players.len() > RENTERS_MAX {
        return Err(format!("name at most {RENTERS_MAX} players; a rank reaches the rest"));
    }
    Ok(Renters { rank, players })
}

/// R3 · Pure: the messages that let `renters` rent `provider` — a rank bar on
/// the offer for `guild` (PermissionGuildRankSet) and ProviderOpen by name for
/// each player (PermissionGrantOnObject, which ADDS the bit and keeps the rest).
pub fn renter_msgs(provider: &str, guild: &str, r: &Renters) -> Vec<(&'static str, Value)> {
    let bit = bits::PROVIDER_OPEN.to_string();
    let mut out = Vec::new();
    if let (Some(rank), false) = (r.rank, guild.is_empty()) {
        out.push(("/structs.structs.MsgPermissionGuildRankSet", json!({ "objectId": provider, "guildId": guild, "permission": bit, "rank": rank.to_string() })));
    }
    for p in &r.players {
        out.push(("/structs.structs.MsgPermissionGrantOnObject", json!({ "objectId": provider, "playerId": p, "permissions": bit })));
    }
    out
}

/// R3 · Pure: the id a creation names in its own typed event
/// (`structs.structs.<event>`), for a message whose response is empty
/// (MsgProviderCreate answers MsgProviderResponse {}). Exactly one id of the
/// kind, or none is trusted.
fn made_by_event(record: &Value, hash: &str, event: &str, kind: ObjectKind) -> Result<String, String> {
    let r = &record["tx_response"];
    if r["txhash"].as_str() != Some(hash) || r["code"].as_u64() != Some(0) {
        return Err("Unconfirmed transaction.".into());
    }
    let mut ids: Vec<String> = Vec::new();
    for ev in r["events"].as_array().into_iter().flatten() {
        if ev["type"].as_str().and_then(|t| t.rsplit('.').next()) != Some(event) {
            continue;
        }
        for a in ev["attributes"].as_array().into_iter().flatten() {
            let raw = a.get("value").cloned().unwrap_or(Value::Null);
            let v = match &raw {
                Value::String(s) => serde_json::from_str::<Value>(s).unwrap_or(raw.clone()),
                other => other.clone(),
            };
            let id = v.get("id").and_then(|x| x.as_str()).map(String::from)
                .or_else(|| v.as_object().and_then(|o| o.values().find_map(|x| x.get("id").and_then(|i| i.as_str()).map(String::from))));
            if let Some(id) = id.filter(|i| is_id(i, kind)) {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
    }
    match ids.as_slice() {
        [one] => Ok(one.clone()),
        [] => Err("Missing created ID.".into()),
        _ => Err("Unexpected receipt.".into()),
    }
}

/// R3 · Pure: a step's words with what is not made yet as "it".
fn said(words: &str) -> String {
    words.replace(ALLOC, "it").replace(STATION, "it").replace(PROVIDER, "it")
}

/// Pure: which players leave a station when only how many was said: the ones
/// in the dark first, then those who take the most, so the fewest of them make
/// the most room.
fn who_leaves(mut on: Vec<substations::On>, share: u64, count: usize) -> Vec<String> {
    on.sort_by_key(|p| (std::cmp::Reverse(p.short(share)), std::cmp::Reverse(p.draw.saturating_sub(p.own)), p.player.clone()));
    on.into_iter().take(count).map(|p| p.player).collect()
}

/// One route of a saved split: what it carries now and what it is to carry.
/// `id` is empty for a route that is not there yet.
#[derive(Clone, Debug, PartialEq)]
struct Route {
    id: String,
    source: String,
    to: String,
    now: f64,
    want: f64,
}

/// Pure: the order a split is signed in. What gives back goes first, so what
/// asks for more finds it there; new routes last.
fn share_order(routes: &mut [Route]) {
    routes.sort_by(|a, b| (a.want > a.now, a.id.is_empty()).cmp(&(b.want > b.now, b.id.is_empty())).then_with(|| a.id.cmp(&b.id)).then_with(|| a.to.cmp(&b.to)));
}

/// Several routes set at once: Energy's split, saved. `changes` sets an
/// allocation's power (0 stops it), `adds` makes a route that is not there.
async fn share(client: &CosmosClient, p: &mut Plan, args: &Value) -> Result<(), String> {
    p.title = "Save the split".into();
    let mut routes: Vec<Route> = Vec::new();
    for c in args["changes"].as_array().into_iter().flatten() {
        let id = text(c, "allocation");
        let (a, now) = allocation(client, &id).await?;
        if a.kind != "dynamic" {
            p.problems.push(format!("{id} is {}: its power cannot be changed", a.kind));
        }
        if routes.iter().any(|r| r.id == id) {
            return Err(format!("{id} is named twice"));
        }
        routes.push(Route { id, source: a.source, to: a.destination, now, want: mw_arg(c, "power_mw")? as f64 });
    }
    for c in args["adds"].as_array().into_iter().flatten() {
        let (source, to, want) = (text(c, "source"), text(c, "to"), mw_arg(c, "power_mw")? as f64);
        if !matches!(kind_word(&source), "player" | "guild" | "substation") {
            return Err(format!("'{source}' is not a player, guild or substation"));
        }
        if source == to {
            p.problems.push(format!("{source} cannot feed itself"));
        }
        if want > 0.0 {
            routes.push(Route { id: String::new(), source, to, now: 0.0, want });
        }
    }
    routes.retain(|r| r.want != r.now);
    if routes.is_empty() {
        p.problems.push("nothing has changed".into());
        return Ok(());
    }
    if routes.len() > SHARE_MAX {
        p.problems.push(format!("{} routes, {SHARE_MAX} at most at a time", routes.len()));
        return Ok(());
    }
    share_order(&mut routes);

    let mut gives: std::collections::BTreeMap<String, f64> = Default::default();
    let mut gets: std::collections::BTreeMap<String, f64> = Default::default();
    for r in &routes {
        *gives.entry(r.source.clone()).or_default() += r.want - r.now;
        if !r.to.is_empty() {
            *gets.entry(r.to.clone()).or_default() += r.want - r.now;
        }
    }
    let mut sources = Vec::new();
    for (id, more) in &gives {
        let (cap, load) = reading(client, id, true).await?;
        if *more > spare(cap, load) {
            p.problems.push(format!("{id} can give {} more, not {}", watts(spare(cap, load)), watts(*more)));
        }
        sources.push(json!({ "id": id, "spare_mw": spare(cap, load), "spare_after_mw": spare(cap, load + more) }));
    }
    p.effect.insert("sources".into(), json!(sources));
    let mut stations = Vec::new();
    for (id, more) in &gets {
        // A station that is closing may still be given less.
        let v = if *more > 0.0 { open_station(client, p, id).await } else { client.query_entity("substation", id).await.ok() };
        if let Some(v) = v {
            stations.push(substations::shift(&v, id, *more, 0.0, 0, &[], None));
        }
    }
    p.effect.insert("stations".into(), json!(stations));

    for r in &routes {
        let Some(s) = who_signs(client, p, "allocate", &r.source).await else { continue };
        if r.id.is_empty() {
            if signer::owner_chain(client, &r.source).await?.guild.is_some() && !matches!(s.via, Via::Owner | Via::GuildOwner) {
                p.problems.push(format!("only the owner of {}'s guild can connect what this makes", r.source));
            }
            p.steps.push(make_step(&r.source, "dynamic", r.want as u64, &s));
            p.steps.push(connect_step(ALLOC, &r.to, &s));
        } else if r.want <= 0.0 {
            p.steps.push(step(format!("stop {}", r.id), "/structs.structs.MsgAllocationDelete", json!({ "allocationId": r.id }), &s, bits::SOURCE_ALLOCATION));
        } else {
            p.steps.push(step(format!("{} carries {}", r.id, watts(r.want)), UPDATE, json!({ "allocationId": r.id, "power": (r.want as u64).to_string() }), &s, bits::SOURCE_ALLOCATION));
        }
        p.about = if r.to.is_empty() { r.source.clone() } else { r.to.clone() };
    }
    Ok(())
}

/// The message that makes an allocation, its id taken from its own receipt.
fn make_step(source: &str, kind: &str, power: u64, s: &signer::Signer) -> Step {
    let mut make = step(format!("make a {kind} allocation of {} from {source}", watts(power as f64)), CREATE,
        json!({ "sourceObjectId": source, "allocationType": kind, "power": power.to_string() }), s, bits::SOURCE_ALLOCATION);
    make.makes = Some((ALLOC, "/structs.structs.MsgAllocationCreateResponse", "allocationId", ObjectKind::Allocation));
    make
}

/// Pure: whether who makes an allocation may also point it at a station. From
/// a player's or a player's station's power the maker controls it, however they
/// hold the source (`msg_server_allocation_create.go`: no controller named = the
/// signer); from a guild's, the guild does.
pub fn controls_what_it_makes(guild_side: bool, via: &Via) -> bool {
    !guild_side || matches!(via, Via::Owner | Via::GuildOwner)
}

fn connect_step(allocation: &str, to: &str, s: &signer::Signer) -> Step {
    step(format!("connect it to {to}"), CONNECT, json!({ "allocationId": allocation, "destinationId": to }), s, bits::ALLOCATION_CONNECTION)
}

async fn plan(client: &CosmosClient, act: &str, args: &Value) -> Result<Plan, String> {
    let mut p = Plan::default();
    match act {
        "allocate" => {
            let to = text(args, "to");
            let (power, grew) = give(client, &mut p, args, &to).await?;
            p.title = "New allocation".into();
            p.about = text(args, "source");
            if !to.is_empty() {
                if let Some(v) = open_station(client, &mut p, &to).await {
                    p.effect.insert("station".into(), substations::shift(&v, &to, power, 0.0, 0, &[], None));
                }
                if !grew {
                    if let Some(s) = p.steps.last().map(|s| s.signer.clone()) {
                        p.steps.push(connect_step(ALLOC, &to, &s));
                    }
                }
                p.about = to;
            }
        }
        "set_power" | "connect" | "disconnect" | "stop" | "transfer" => {
            let id = text(args, "allocation");
            let (a, now) = allocation(client, &id).await?;
            p.about = id.clone();
            if a.kind == "providerAgreement" && matches!(act, "set_power" | "stop") {
                p.problems.push(format!("{id} is a rented agreement: it changes and ends with its agreement"));
                return Ok(p);
            }
            let station = match a.destination.as_str() {
                "" => None,
                d => client.query_entity("substation", d).await.ok().map(|v| (d.to_string(), v)),
            };
            match act {
                "set_power" => {
                    p.title = format!("Change {id}");
                    let want = mw_arg(args, "power_mw")? as f64;
                    if a.kind != "dynamic" {
                        p.problems.push(format!("{id} is {}: its power cannot be changed", a.kind));
                    }
                    let (capacity, load) = reading(client, &a.source, true).await?;
                    let free = spare(capacity, load - now);
                    if want <= 0.0 {
                        p.problems.push("the least is one milliwatt; stop it to give nothing".into());
                    } else if want > now && want > free {
                        p.problems.push(format!("{} can give it up to {}", a.source, watts(free)));
                    }
                    p.effect.insert("source".into(), json!({ "id": a.source, "spare_mw": spare(capacity, load), "spare_after_mw": spare(capacity, load - now + want) }));
                    p.effect.insert("power".into(), json!({ "power_mw": now, "power_after_mw": want, "up_to_mw": free }));
                    if let Some((d, v)) = &station {
                        p.effect.insert("station".into(), substations::shift(v, d, want - now, 0.0, 0, &[], None));
                    }
                    if let Some(s) = who_signs(client, &mut p, "allocate", &a.source).await {
                        p.steps.push(step(format!("{id} carries {}", watts(want)), UPDATE, json!({ "allocationId": id, "power": (want as u64).to_string() }), &s, bits::SOURCE_ALLOCATION));
                    }
                }
                "stop" => {
                    p.title = format!("Stop {id}");
                    let (capacity, load) = reading(client, &a.source, true).await?;
                    p.effect.insert("source".into(), json!({ "id": a.source, "spare_mw": spare(capacity, load), "spare_after_mw": spare(capacity, load - now) }));
                    if let Some((d, v)) = &station {
                        p.effect.insert("station".into(), substations::shift(v, d, -now, 0.0, 0, &[], None));
                    }
                    if let Some(s) = who_signs(client, &mut p, "allocate", &a.source).await {
                        let chain = signer::owner_chain(client, &a.source).await?;
                        if a.kind != "dynamic" && !(chain.guild.is_some() && matches!(s.via, Via::Owner | Via::GuildOwner)) {
                            p.problems.push(format!("{id} is {}: {}", a.kind, if chain.guild.is_some() { "only its guild's owner can stop it" } else { "nobody can stop it. It can be moved or disconnected" }));
                        }
                        // An address must hold Admin as well where an admin's act is what the chain asks for.
                        let need = bits::SOURCE_ALLOCATION | if a.kind == "dynamic" { 0 } else { bits::ADMIN };
                        p.steps.push(step(format!("stop {id}"), "/structs.structs.MsgAllocationDelete", json!({ "allocationId": id }), &s, need));
                    }
                }
                "connect" => {
                    let to = text(args, "to");
                    p.title = format!("Connect {id}");
                    if to == a.destination {
                        p.problems.push(format!("{id} already feeds {to}"));
                    }
                    if to == a.source {
                        p.problems.push(format!("{to} cannot feed itself"));
                    }
                    if let Some(v) = open_station(client, &mut p, &to).await {
                        p.effect.insert("station".into(), substations::shift(&v, &to, now, 0.0, 0, &[], None));
                    }
                    if let Some((d, v)) = &station {
                        p.effect.insert("left".into(), substations::shift(v, d, -now, 0.0, 0, &[], None));
                    }
                    if let Some(s) = who_signs(client, &mut p, "allocation_connect", &id).await {
                        p.steps.push(step(format!("connect {id} to {to}"), CONNECT, json!({ "allocationId": id, "destinationId": to }), &s, bits::ALLOCATION_CONNECTION));
                    }
                }
                "disconnect" => {
                    p.title = format!("Disconnect {id}");
                    if a.destination.is_empty() {
                        p.problems.push(format!("{id} feeds nobody already"));
                    }
                    if let Some((d, v)) = &station {
                        p.effect.insert("left".into(), substations::shift(v, d, -now, 0.0, 0, &[], None));
                    }
                    if let Some(s) = who_signs(client, &mut p, "allocation_connect", &id).await {
                        p.steps.push(step(format!("disconnect {id}"), "/structs.structs.MsgSubstationAllocationDisconnect", json!({ "allocationId": id }), &s, bits::ALLOCATION_CONNECTION));
                    }
                }
                _ => {
                    let to = text(args, "to");
                    p.title = format!("Hand over {id}");
                    if !is_id(&to, ObjectKind::Player) && !is_id(&to, ObjectKind::Guild) {
                        p.problems.push("name a player or a guild (1-42 or 0-1)".into());
                    } else if to == a.controller {
                        p.problems.push(format!("{to} controls {id} already"));
                    } else if client.entity(kind_word(&to), &to).await.is_err() {
                        p.problems.push(format!("{to} is not on chain"));
                    }
                    p.effect.insert("to".into(), json!({ "id": to, "name": owner_word(&to) }));
                    p.warnings.push("they will decide where this power goes; it still comes from its source".into());
                    if let Some(s) = who_signs(client, &mut p, "set_rank", &id).await {
                        p.steps.push(step(format!("{to} controls {id}"), "/structs.structs.MsgAllocationTransfer", json!({ "allocationId": id, "controller": to }), &s, bits::ADMIN));
                    }
                }
            }
        }
        "share" => share(client, &mut p, args).await?,
        "split" => {
            // One route into several, so a short source sheds a part and not
            // the whole: the one there is lowered first, then the rest are made
            // and pointed at the same station.
            let id = text(args, "allocation");
            let parts = args["parts"].as_u64().unwrap_or(0);
            let (a, now) = allocation(client, &id).await?;
            p.title = format!("Split {id}");
            p.about = id.clone();
            if !(2..=8).contains(&parts) {
                p.problems.push("split it in 2 to 8".into());
                return Ok(p);
            }
            if a.kind != "dynamic" || a.destination.is_empty() {
                p.problems.push(format!("only a dynamic allocation that feeds a station can be split; {id} is {}", if a.destination.is_empty() { "not connected" } else { a.kind.as_str() }));
                return Ok(p);
            }
            let (first, each) = split_of(now as u64, parts);
            if each == 0 {
                p.problems.push("it is too small to split".into());
                return Ok(p);
            }
            let Some(s) = who_signs(client, &mut p, "allocate", &a.source).await else { return Ok(p) };
            if signer::owner_chain(client, &a.source).await?.guild.is_some() && !matches!(s.via, Via::Owner | Via::GuildOwner) {
                p.problems.push(format!("only the owner of {}'s guild can connect what this makes", a.source));
            }
            open_station(client, &mut p, &a.destination).await;
            p.effect.insert("parts".into(), json!({ "count": parts, "each_mw": each, "first_mw": first, "destination": a.destination }));
            p.steps.push(step(format!("{id} carries {}", watts(first as f64)), UPDATE, json!({ "allocationId": id, "power": first.to_string() }), &s, bits::SOURCE_ALLOCATION));
            for _ in 1..parts {
                p.steps.push(make_step(&a.source, "dynamic", each, &s));
                p.steps.push(connect_step(ALLOC, &a.destination, &s));
            }
        }
        "restore" => {
            // Put back what a loss took down, at what its source can give now.
            p.title = "Put it back".into();
            let items: Vec<(String, String, u64)> = args["items"].as_array().into_iter().flatten()
                .map(|i| Ok((text(i, "source"), text(i, "to"), mw_arg(i, "power_mw")?))).collect::<Result<_, String>>()?;
            if items.is_empty() || items.len() > 8 {
                return Err("name one to eight routes to put back".into());
            }
            let mut left: HashMap<String, f64> = HashMap::new();
            let mut put = Vec::new();
            for (source, to, want) in items {
                if !matches!(kind_word(&source), "player" | "guild" | "substation") || want == 0 {
                    return Err(format!("'{source}' cannot be a source"));
                }
                if !left.contains_key(&source) {
                    let (cap, load) = reading(client, &source, true).await?;
                    left.insert(source.clone(), spare(cap, load));
                }
                let room = left.get_mut(&source).expect("just put");
                if want as f64 > *room {
                    p.problems.push(format!("{source} can spare {} more, not {}", watts(*room), watts(want as f64)));
                }
                *room -= want as f64;
                let Some(v) = open_station(client, &mut p, &to).await else { continue };
                let Some(s) = who_signs(client, &mut p, "allocate", &source).await else { continue };
                if signer::owner_chain(client, &source).await?.guild.is_some() && !matches!(s.via, Via::Owner | Via::GuildOwner) {
                    p.problems.push(format!("only the owner of {source}'s guild can connect what this makes"));
                }
                let mut row = substations::shift(&v, &to, want as f64, 0.0, 0, &[], None);
                row["source"] = json!(source);
                row["power_mw"] = json!(want);
                put.push(row);
                p.steps.push(make_step(&source, "dynamic", want, &s));
                p.steps.push(connect_step(ALLOC, &to, &s));
                p.about = to;
            }
            p.effect.insert("restored".into(), json!(put));
        }
        "offer" => {
            // Power for sale from a station you may give from, priced in Alpha
            // or a guild's token (`msg_server_provider_create.go`).
            let id = text(args, "station");
            p.title = "Sell power".into();
            p.about = id.clone();
            let (most, least) = (mw_arg(args, "power_mw")?, mw_arg(args, "min_mw")?);
            let (rate, longest, shortest) = (args["rate"].as_u64().unwrap_or(0), args["max_blocks"].as_u64().unwrap_or(0), args["min_blocks"].as_u64().unwrap_or(0));
            // What one payment of the price covers, in mW (chain v0.24).
            let per = args["rate_capacity"].as_u64().unwrap_or(1).max(1);
            let denom = text(args, "denom");
            let access = text(args, "access");
            p.problems.extend(offer_refusal(most, least, rate, per, shortest, longest, &denom));
            if !matches!(access.as_str(), "openMarket" | "closedMarket" | "guildMarket") {
                p.problems.push("anyone can rent it, players you choose, or nobody yet".into());
            }
            // R3: both penalties as asked, 0–1 (`provider.go` SetProviderCancellationPenalty).
            let (owner_pen, renter_pen) = match (penalty_arg(&args["provider_penalty"], "your"), penalty_arg(&args["consumer_penalty"], "a renter's")) {
                (Ok(a), Ok(b)) => (a, b),
                (a, b) => {
                    p.problems.extend(a.err().into_iter().chain(b.err()));
                    ("0".into(), "0".into())
                }
            };
            p.effect.insert("penalties".into(), json!({ "owner": penalty_fraction(&owner_pen), "renter": penalty_fraction(&renter_pen) }));
            if let Some(v) = open_station(client, &mut p, &id).await {
                let (cap, load) = reading(client, &id, true).await?;
                p.effect.insert("left".into(), json!({ "left_mw": spare(cap, load) }));
                if most as f64 > spare(cap, load) {
                    p.problems.push(format!("{id} has {} left to give", watts(spare(cap, load))));
                }
                // What its players would keep if all of it is rented.
                p.effect.insert("station".into(), substations::shift(&v, &id, 0.0, most as f64, 0, &[], None));
            }
            if let Some(s) = who_signs(client, &mut p, "allocate", &id).await {
                let mut create = step(format!("offer up to {} from {id}", watts(most as f64)), "/structs.structs.MsgProviderCreate",
                    offer_payload(&id, rate, per, &denom, &access, least, most, shortest, longest, (&owner_pen, &renter_pen)), &s, bits::SOURCE_ALLOCATION);
                // R3 CHOSEN: guild-only lets nobody in by itself (`provider_cache.go` CanOpenAgreement asks
                // ProviderOpen of each renter), so the same signer lets the chosen in right after it exists.
                let mut let_in = None;
                if access == "guildMarket" {
                    match renters_arg(args, s.player_id()) {
                        Err(e) => p.problems.push(e),
                        Ok(r) => {
                            let (guild, _) = signer::guild_rank_of(client, s.player_id()).await;
                            if r.rank.is_some() && guild.is_empty() {
                                p.problems.push(format!("{} is in no guild: choose renters by name", s.held.name));
                            }
                            if r.rank.is_none() && r.players.is_empty() {
                                p.problems.push("choose who may rent: ranks of your guild, or players by name".into());
                            }
                            for id in &r.players {
                                match client.query_entity("player", id).await {
                                    Ok(v) if v.pointer("/Player/id").and_then(|x| x.as_str()) == Some(id.as_str()) => {}
                                    Ok(_) => p.problems.push(format!("no player {id} on chain")),
                                    Err(e) => p.problems.push(format!("could not read {id}: {e}")),
                                }
                            }
                            let reached = r.rank.filter(|_| !guild.is_empty()).and_then(|rank| crate::mcp::access::members(&guild).map(|m| m.values().filter(|x| **x > 0 && **x <= rank).count()));
                            p.effect.insert("renters".into(), json!({
                                "guild": if guild.is_empty() { Value::Null } else { json!(guild) },
                                "guild_name": if guild.is_empty() { Value::Null } else { json!(crate::guild_directory::guild_name(&guild)) },
                                "rank": r.rank.map(|x| x.min(1_000_000)), "reached": reached,
                                "players": r.players.iter().map(|id| json!({ "id": id, "name": crate::mcp::feed::name_of(id) })).collect::<Vec<_>>(),
                            }));
                            let mut msgs = renter_msgs(PROVIDER, &guild, &r).into_iter();
                            if let Some((t, first)) = msgs.next() {
                                let who: Vec<String> = r.rank.filter(|_| !guild.is_empty()).map(|k| if k == crate::mcp::ticket_acts::ANY_RANK { "every member".to_string() } else { format!("rank 1–{k}") }).into_iter()
                                    .chain(r.players.iter().map(|id| crate::mcp::feed::name_of(id))).collect();
                                let mut st = step(format!("let {} rent it", who.join(", ")), t, first, &s, bits::ADMIN | bits::PROVIDER_OPEN);
                                st.more = msgs.collect();
                                let_in = Some(st);
                            }
                        }
                    }
                }
                if let_in.is_some() {
                    create.makes = Some((PROVIDER, EVENT_PROVIDER, "id", ObjectKind::Provider));
                }
                p.steps.push(create);
                p.steps.extend(let_in);
            }
        }
        "build_station" => {
            p.title = "New substation".into();
            let (owner, name) = (text(args, "owner"), text(args, "name"));
            if let Some(why) = Some(&name).filter(|n| !n.is_empty()).and_then(|n| crate::mcp::guild_founding::name_refusal(n)) {
                p.problems.push(why);
            }
            let existing = text(args, "allocation");
            let (power, from) = if existing.is_empty() {
                (give(client, &mut p, args, STATION).await?.0, ALLOC.to_string())
            } else {
                let (a, now) = allocation(client, &existing).await?;
                if let Some(v) = (!a.destination.is_empty()).then(|| a.destination.clone()) {
                    if let Ok(rec) = client.query_entity("substation", &v).await {
                        p.effect.insert("left".into(), substations::shift(&rec, &v, -now, 0.0, 0, &[], None));
                    }
                }
                (now, existing.clone())
            };
            let s = if existing.is_empty() { p.steps.last().map(|s| s.signer.clone()) } else { who_signs(client, &mut p, "allocation_connect", &existing).await };
            if let Some(s) = s {
                let guild_owner = is_id(&owner, ObjectKind::Guild);
                if !guild_owner && !is_id(&owner, ObjectKind::Player) {
                    p.problems.push("choose who owns it".into());
                } else if guild_owner {
                    // The guild must let this same signer build for it.
                    match signer::signer_for_with(client, "allocation_connect", &owner).await {
                        Ok(Resolution::Held(g)) if g.player_id() == s.player_id() => {}
                        Ok(Resolution::Held(g)) => p.problems.push(format!("{} gives the power but {} signs for {owner}", s.held.name, g.held.name)),
                        Ok(r) => p.problems.extend(r.needs_words()),
                        Err(e) => p.problems.push(e),
                    }
                }
                let mut build = step("build the substation on it", "/structs.structs.MsgSubstationCreate", json!({ "owner": owner, "allocationId": from }), &s, bits::ALLOCATION_CONNECTION);
                build.makes = Some((STATION, "/structs.structs.MsgSubstationCreateResponse", "substationId", ObjectKind::Substation));
                p.steps.push(build);
                if !name.is_empty() {
                    if !guild_owner && owner != s.player_id() {
                        p.problems.push("a station you build for someone else is theirs to name".into());
                    }
                    p.steps.push(step(format!("name it {name}"), "/structs.structs.MsgSubstationUpdateName", json!({ "substationId": STATION, "name": name }), &s, bits::UPDATE));
                }
            }
            p.effect.insert("built".into(), json!({ "capacity_mw": power, "usable_mw": crate::mcp::guild_power::substation_usable(power, 0.0) }));
            p.about = owner;
        }
        "name_station" => {
            let (id, name) = (text(args, "station"), text(args, "name"));
            p.title = format!("Name {id}");
            p.about = id.clone();
            if let Some(why) = crate::mcp::guild_founding::name_refusal(&name) {
                p.problems.push(why);
            }
            if open_station(client, &mut p, &id).await.is_some() {
                if let Some(s) = who_signs(client, &mut p, "update", &id).await {
                    p.steps.push(step(format!("name {id} {name}"), "/structs.structs.MsgSubstationUpdateName", json!({ "substationId": id, "name": name }), &s, bits::UPDATE));
                }
            }
        }
        "move_players" => {
            let id = text(args, "station");
            p.title = format!("Connect players to {id}");
            p.about = id.clone();
            let mut ids: Vec<String> = args["players"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            // Or how many of yours leave a station: who is picked comes back in
            // `picked`, and the act is signed for exactly those.
            let (from, count) = (text(args, "from"), args["count"].as_u64().unwrap_or(0) as usize);
            if ids.is_empty() && !from.is_empty() && count > 0 {
                let on = substations::on_stations().and_then(|mut m| m.remove(&from)).unwrap_or_default();
                let share = client.infra_entity("substation", &from).await.map(|v| num(v.pointer("/gridAttributes/connectionCapacity")) as u64).unwrap_or(0);
                let ours: std::collections::HashSet<String> = signer::held().into_iter().filter(|h| h.kind == Kind::Replicant).map(|h| h.player_id).collect();
                ids = who_leaves(on.into_iter().filter(|x| ours.contains(&x.player)).collect(), share, count);
                p.effect.insert("picked".into(), json!(ids));
            }
            ids.sort();
            ids.dedup();
            if ids.is_empty() {
                p.problems.push("pick who moves".into());
            }
            if ids.len() > MOVE_MAX {
                p.problems.push(format!("{} players, {MOVE_MAX} at most at a time", ids.len()));
            }
            if let Some(bad) = ids.iter().find(|i| !is_id(i, ObjectKind::Player)) {
                return Err(format!("'{bad}' is not a player id"));
            }
            let Some(v) = open_station(client, &mut p, &id).await else { return Ok(p) };
            let on = substations::on_stations();
            let here: HashMap<String, (String, u64, u64)> = on.iter().flatten().flat_map(|(st, ps)| ps.iter().map(move |x| (x.player.clone(), (st.clone(), x.own, x.draw)))).collect();
            let moving: Vec<String> = ids.iter().filter(|i| here.get(*i).map(|h| h.0.as_str()) != Some(id.as_str())).cloned().collect();
            if !ids.is_empty() && moving.is_empty() {
                p.problems.push("they are all on it already".into());
            }
            let there = substations::shift(&v, &id, 0.0, 0.0, moving.len() as i64, &[], None);
            let after = there["share_after_mw"].as_u64().unwrap_or(0);
            // The ones who move are judged at their new share, from what they draw.
            let lit = |share: u64, i: &String| crate::mcp::perception::with_snapshot(|s| (s.grid_attr(i, "load").unwrap_or(0) + s.grid_attr(i, "structsLoad").unwrap_or(0)).saturating_sub(s.grid_attr(i, "capacity").unwrap_or(0)) <= share).unwrap_or(true);
            let name = |i: &String| json!({ "id": i, "name": crate::mcp::feed::name_of(i) });
            p.effect.insert("station".into(), there);
            p.effect.insert("movers_short".into(), json!(moving.iter().filter(|i| !lit(after, i)).map(name).collect::<Vec<_>>()));
            let mut froms: std::collections::BTreeMap<String, Vec<String>> = Default::default();
            for i in &moving {
                froms.entry(here.get(i).map(|h| h.0.clone()).unwrap_or_default()).or_default().push(i.clone());
            }
            let mut left = Vec::new();
            for (st, who) in froms.iter().filter(|(st, _)| !st.is_empty()) {
                if let Ok(rec) = client.infra_entity("substation", st).await {
                    let mut row = substations::shift(&rec, st, 0.0, 0.0, -(who.len() as i64), who, None);
                    row["leaving"] = json!(who.len());
                    left.push(row);
                }
            }
            p.effect.insert("from".into(), json!(left));
            p.effect.insert("unplaced".into(), json!(froms.get("").map(Vec::len).unwrap_or(0)));
            if let Some(s) = who_signs(client, &mut p, "connect", &id).await {
                // Each player must let the signer move it: your own accounts give you
                // full control when they are made, another player has to have granted it.
                let (c, me) = (client.clone(), s.player_id().to_string());
                let refused: Vec<String> = crate::mcp::loop_util::map_concurrent(moving.iter().filter(|i| **i != me).take(MOVE_MAX).cloned().collect(), 8, move |i| {
                    let (c, me) = (c.clone(), me.clone());
                    async move { (c.permission_value(&i, &me).await.is_ok_and(|b| b & bits::SUBSTATION_CONNECTION == 0)).then_some(i) }
                }).await.into_iter().flatten().collect();
                if !refused.is_empty() {
                    p.problems.push(format!("{} has not let {} move them{}", crate::mcp::feed::name_of(&refused[0]), s.held.name, if refused.len() > 1 { format!(" (and {} more)", refused.len() - 1) } else { String::new() }));
                    p.effect.insert("refused".into(), json!(refused.iter().map(name).collect::<Vec<_>>()));
                }
                for some in moving.chunks(MOVE_ONE_TX) {
                    p.steps.push(step(format!("connect {} players to {id}", some.len()), "/structs.structs.MsgSubstationPlayerMigrate", json!({ "substationId": id, "playerId": some }), &s, bits::SUBSTATION_CONNECTION));
                }
            }
        }
        "close_station" => {
            let (id, to) = (text(args, "station"), text(args, "to"));
            p.title = format!("Close {id}");
            p.about = id.clone();
            let Some(v) = open_station(client, &mut p, &id).await else { return Ok(p) };
            let count = v.pointer("/gridAttributes/connectionCount").map(|c| num(Some(c))).unwrap_or(0.0) as u64;
            p.effect.insert("players".into(), json!(count));
            let entry = substations::entries_of(&client.infra_list("guild", "Guild").await.unwrap_or_default()).remove(&id).unwrap_or_default();
            if !entry.is_empty() {
                p.warnings.push(format!("it is the entry of {}: new members will have nowhere to land", entry.iter().map(|g| crate::guild_directory::guild_name(g).unwrap_or_else(|| g.clone())).collect::<Vec<_>>().join(", ")));
            }
            let edges: Vec<Alloc> = client.infra_list_live("allocation", "Allocation").await?.iter().map(Alloc::of).filter(|a| a.destination == id || a.source == id).collect();
            let power = powers(client, edges.iter().map(|a| a.id.clone()).collect()).await;
            let mut ends = Vec::new();
            for a in &edges {
                let rented = a.kind == "providerAgreement" && a.destination == id;
                ends.push(json!({ "id": a.id, "power_mw": power.get(&a.id), "source": a.source, "source_name": owner_word(&a.source), "gives": a.source == id, "only_disconnects": rented }));
            }
            p.effect.insert("ends".into(), json!(ends));
            // F11: every rental this station sold ends with it, and each renter is
            // paid the offer's early-end penalty plus their unused collateral, out of
            // the offer's pool (keeper v0.23.0 substation_cache.go ProcessDeletion →
            // AllocationCache.Destroy → agreement_cache.go PrematureCloseByAllocation).
            let sold = sold_rentals(client, &edges, &id, crate::mcp::roster_cache::chain_height()).await;
            p.effect.insert("sold_totals".into(), sold_totals(&sold));
            p.effect.insert("sold_rentals".into(), json!(sold));
            if to == id {
                p.problems.push("its players cannot go to the station that is closing".into());
            } else if !to.is_empty() {
                if let Some(t) = open_station(client, &mut p, &to).await {
                    // What this station gave the other goes with it.
                    let gone: f64 = edges.iter().filter(|a| a.source == id && a.destination == to).filter_map(|a| power.get(&a.id)).sum();
                    let there = substations::shift(&t, &to, -gone, 0.0, count as i64, &[], None);
                    let after = there["share_after_mw"].as_u64().unwrap_or(0);
                    let short = substations::on_stations().and_then(|mut m| m.remove(&id)).map(|on| on.iter().filter(|x| x.short(after).is_some()).count());
                    p.effect.insert("movers_short_count".into(), json!(short));
                    p.effect.insert("station".into(), there);
                }
                // The chain asks the SAME signer for both stations.
                if let (Ok(Resolution::Held(a)), Ok(b)) = (signer::signer_for_with(client, "revoke", &id).await, signer::signer_for_with(client, "connect", &to).await) {
                    match b {
                        Resolution::Held(b) if b.player_id() == a.player_id() => {}
                        Resolution::Held(b) => p.problems.push(format!("{} closes {id} but {} runs {to}: one account must hold both", a.held.name, b.held.name)),
                        r => p.problems.extend(r.needs_words()),
                    }
                }
            } else if count > 0 {
                p.warnings.push(format!("{count} players will be on no station"));
            }
            if let Some(s) = who_signs(client, &mut p, "revoke", &id).await {
                p.steps.push(step(format!("close {id}"), "/structs.structs.MsgSubstationDelete", json!({ "substationId": id, "migrationSubstationId": to }), &s, bits::DELETE | if to.is_empty() { 0 } else { bits::SUBSTATION_CONNECTION }));
            }
        }
        other => return Err(format!("unknown act '{other}'")),
    }
    // The signing key's own ceiling, once for each key.
    let mut keys: HashMap<String, u64> = HashMap::new();
    for s in &p.steps {
        *keys.entry(s.signer.held.address.clone()).or_default() |= s.bits;
    }
    for (address, need) in keys {
        p.problems.extend(signer_lacks(&address, need, &bits::describe(need)).await);
    }
    Ok(p)
}

/// F11 · The rentals a closing station sold (its outgoing providerAgreement
/// allocations; the agreement shares the allocation's index) and what each
/// renter is paid when it ends early: their unused collateral and the offer's
/// penalty, in the offer's denom. An unreadable one says so.
async fn sold_rentals(client: &CosmosClient, edges: &[Alloc], station: &str, height: u64) -> Vec<Value> {
    let mut offers: HashMap<String, Option<Value>> = HashMap::new();
    let mut out = Vec::new();
    for a in edges.iter().filter(|a| a.kind == "providerAgreement" && a.source == station) {
        let Some((_, index)) = a.id.split_once('-') else { continue };
        let agreement_id = format!("11-{index}");
        let ag = client.infra_entity("agreement", &agreement_id).await.ok().map(|v| v.get("Agreement").cloned().unwrap_or(v));
        let Some(ag) = ag.filter(|g| !text(g, "providerId").is_empty()) else {
            out.push(json!({ "agreement_id": agreement_id, "allocation_id": a.id, "unread": true }));
            continue;
        };
        let provider_id = text(&ag, "providerId");
        if !offers.contains_key(&provider_id) {
            let pv = client.infra_entity("provider", &provider_id).await.ok().map(|v| v.get("Provider").cloned().unwrap_or(v));
            offers.insert(provider_id.clone(), pv);
        }
        let Some(pv) = offers.get(&provider_id).cloned().flatten() else {
            out.push(json!({ "agreement_id": agreement_id, "allocation_id": a.id, "provider_id": provider_id, "owner": text(&ag, "owner"), "unread": true }));
            continue;
        };
        let rate = pv.pointer("/rate/amount").map(|v| num(Some(v)) as u128).unwrap_or(0);
        let denom = pv.pointer("/rate/denom").and_then(|d| d.as_str()).unwrap_or("ualpha").to_string();
        let (unused, penalty) = crate::mcp::providers::early_end_payout(&ag, height, rate, crate::mcp::providers::rate_capacity(&pv), crate::mcp::providers::dec18(pv.get("providerCancellationPenalty")));
        out.push(json!({
            "agreement_id": agreement_id, "allocation_id": a.id, "provider_id": provider_id, "owner": text(&ag, "owner"),
            "owner_name": owner_word(&text(&ag, "owner")), "capacity_mw": num(ag.get("capacity")) as u64,
            "denom": denom, "unused_back": unused.to_string(), "penalty": penalty.to_string(),
        }));
    }
    out
}

/// F11 · Pure: the sold rentals' payouts added up per denom.
fn sold_totals(sold: &[Value]) -> Value {
    let mut by: Vec<(String, u128, u128)> = Vec::new();
    for r in sold.iter().filter(|r| r.get("unread").is_none()) {
        let d = text(r, "denom");
        let n = |k: &str| text(r, k).parse::<u128>().unwrap_or(0);
        match by.iter_mut().find(|x| x.0 == d) {
            Some(x) => { x.1 += n("penalty"); x.2 += n("unused_back"); }
            None => by.push((d, n("penalty"), n("unused_back"))),
        }
    }
    json!(by.into_iter().map(|(d, p, u)| json!({ "denom": d, "penalty": p.to_string(), "unused_back": u.to_string() })).collect::<Vec<_>>())
}

/// Pure: what a signature commits to: the messages, in order, and who signs
/// each. Power readings move with every block and are no part of it.
fn review_key(act: &str, steps: &[Step]) -> String {
    let said: Vec<Value> = steps.iter().map(|s| json!([s.type_url, s.payload, s.more, s.signer.player_id(), s.signer.index()])).collect();
    hex::encode(Sha256::digest(json!([act, said]).to_string().as_bytes()))
}

fn answer(act: &str, p: &Plan) -> Value {
    json!({
        "ok": p.problems.is_empty() && !p.steps.is_empty(),
        "act": act, "title": p.title, "problems": p.problems, "warnings": p.warnings, "effect": p.effect,
        "steps": p.steps.iter().map(|s| json!({ "words": said(&s.words), "signs_as": s.signer.json() })).collect::<Vec<_>>(),
        "review_key": review_key(act, &p.steps),
    })
}

/// Check an act without signing: who signs, each message, what it changes.
pub async fn preview(act: &str, args: &Value) -> Result<Value, String> {
    let client = CosmosClient::new();
    let mut p = plan(&client, act, args).await?;
    giver_stays_on(&client, &mut p).await;
    Ok(answer(act, &p))
}

/// A player may give away power its own structs are using: the chain lets it
/// (`load` is all it checks) and the structs then go dark (`IsOnline`: load +
/// structs' load ≤ capacity + share). Say so before it is signed.
async fn giver_stays_on(client: &CosmosClient, p: &mut Plan) {
    let mut gives: HashMap<String, f64> = HashMap::new();
    if let Some(s) = p.effect.get("source") {
        gives.insert(text(s, "id"), num(s.get("spare_mw")) - num(s.get("spare_after_mw")));
    }
    for s in p.effect.get("sources").and_then(|r| r.as_array()).into_iter().flatten() {
        *gives.entry(text(s, "id")).or_default() += num(s.get("spare_mw")) - num(s.get("spare_after_mw"));
    }
    for r in p.effect.get("restored").and_then(|r| r.as_array()).into_iter().flatten() {
        *gives.entry(text(r, "source")).or_default() += num(r.get("power_mw"));
    }
    for (id, more) in gives.into_iter().filter(|(id, more)| kind_word(id) == "player" && *more > 0.0) {
        let Ok(v) = client.query_entity("player", &id).await else { continue };
        let g = |v: &Value, k: &str| num(v.pointer(&format!("/gridAttributes/{k}")));
        let home = crate::mcp::energy_card::substation_of(&v);
        let share = if home.is_empty() { 0.0 } else { client.query_entity("substation", &home).await.map(|s| g(&s, "connectionCapacity")).unwrap_or(0.0) };
        // Power given to the station it sits on comes back as a bigger share.
        let after = p.effect.get("station").into_iter().chain(p.effect.get("stations").and_then(|r| r.as_array()).into_iter().flatten())
            .find(|s| !home.is_empty() && text(s, "id") == home).map_or(share, |s| num(s.get("share_after_mw")));
        let left = g(&v, "capacity") - g(&v, "load") - g(&v, "structsLoad");
        if let Some(short) = goes_short(left + share, left + after - more) {
            p.warnings.push(format!("{id} goes offline: its own structs need {} of this", watts(short)));
        }
    }
}

/// Pure: by how much somebody who is on now would not be.
fn goes_short(before: f64, after: f64) -> Option<f64> {
    (before >= 0.0 && after < 0.0).then_some(-after)
}

/// Pure: a step's payload with what earlier steps made in its place.
fn filled(payload: &Value, made: &HashMap<&'static str, String>) -> Result<Value, String> {
    let mut out = payload.clone();
    for v in out.as_object_mut().into_iter().flat_map(|o| o.values_mut()) {
        for token in [ALLOC, STATION, PROVIDER] {
            if v.as_str() == Some(token) {
                *v = json!(made.get(token).ok_or("an earlier step did not say what it made")?);
            }
        }
    }
    Ok(out)
}

/// Sign a reviewed act: plan again, refuse if what would be signed differs,
/// then each message in order, waiting for the chain to run one before the
/// next. A stop in the middle says what is already done.
pub async fn execute(app: &tauri::AppHandle, act: &str, args: &Value, reviewed: &str) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let client = CosmosClient::new();
    let p = plan(&client, act, args).await?;
    if !p.problems.is_empty() || p.steps.is_empty() {
        return Err(format!("refused: {}", p.problems.join("; ")));
    }
    if review_key(act, &p.steps) != reviewed {
        return Err("What this would sign has changed. Review it again.".into());
    }
    let words = p.steps.iter().map(|s| said(&s.words)).collect::<Vec<_>>().join(", ");
    let about = crate::mcp::feed::Ref::of_id(&p.about);
    let mut made: HashMap<&'static str, String> = HashMap::new();
    let mut done = 0usize;
    let run = async {
        for s in &p.steps {
            let payload = filled(&s.payload, &made)?;
            let tx = if s.more.is_empty() {
                crate::mcp::tx_retry::sign_once(app, s.signer.index(), s.type_url, payload, format!("energy:{act}")).await?
            } else {
                // R3: one transaction, the same signer, every message filled in.
                let mut msgs = vec![(s.type_url.to_string(), payload)];
                for (t, v) in &s.more {
                    msgs.push((t.to_string(), filled(v, &made)?));
                }
                crate::mcp::tx_retry::sign_once_coded_many(app, s.signer.index(), msgs, format!("energy:{act}")).await.map_err(|(e, _)| e)?
            };
            // The last message needs no receipt; one that others stand on does.
            if s.makes.is_some() || done + 1 < p.steps.len() {
                let hash = executed(&tx).await?;
                if let Some((token, response, field, kind)) = s.makes {
                    let record = client.lcd_get(&format!("/cosmos/tx/v1beta1/txs/{hash}")).await.map_err(|e| format!("Check transaction {hash}: {e}"))?;
                    let id = if response == EVENT_PROVIDER { made_by_event(&record, &hash, "EventProvider", kind) } else { made_id(&record, &hash, response, field, kind) };
                    made.insert(token, id.map_err(|e| format!("Check transaction {hash}: {e}"))?);
                }
            }
            done += 1;
        }
        Ok::<(), String>(())
    };
    let res = crate::mcp::feed::reported(&p.title, crate::mcp::feed::Severity::Notice, run, |_| {
        let l = crate::mcp::feed::FeedLine::acting(words.clone()).sev(crate::mcp::feed::Severity::Notice).naming_ids();
        match about {
            Some(r) => l.about(r),
            None => l.about(crate::mcp::feed::Ref::system("power", "Power")),
        }
    })
    .await;
    crate::mcp::energy_card::invalidate();
    if res.is_ok() {
        // What you stop is not something that fell.
        match act {
            "stop" => crate::mcp::power_outlook::forget(&text(args, "allocation")),
            "share" => p.steps.iter().filter(|s| s.type_url.ends_with("MsgAllocationDelete")).for_each(|s| crate::mcp::power_outlook::forget(&text(&s.payload, "allocationId"))),
            "close_station" => p.effect.get("ends").and_then(|e| e.as_array()).into_iter().flatten().for_each(|e| crate::mcp::power_outlook::forget(&text(e, "id"))),
            _ => {}
        }
    }
    let ids = json!({ "allocation": made.get(ALLOC), "station": made.get(STATION), "provider": made.get(PROVIDER) });
    match res {
        Ok(()) => Ok(json!({ "ok": true, "made": ids, "steps": done })),
        // Nothing landed: the act failed. Something did: say how far it got.
        Err(e) if done == 0 => Err(e),
        Err(e) => Ok(json!({ "ok": false, "made": ids, "steps": done, "of": p.steps.len(), "error": e })),
    }
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn mcp_grid() -> Result<Value, String> {
    read().await
}

#[tauri::command]
pub async fn mcp_grid_stations() -> Result<Value, String> {
    stations().await
}

#[tauri::command]
pub async fn mcp_grid_station(station: String, view: Option<String>, find: Option<String>, page: Option<usize>) -> Result<Value, String> {
    self::station(&station, view.as_deref().unwrap_or("all"), find.as_deref().unwrap_or(""), page.unwrap_or(0)).await
}

#[tauri::command]
pub async fn mcp_grid_preview(act: String, args: Value) -> Result<Value, String> {
    preview(&act, &args).await
}

#[tauri::command]
pub async fn mcp_grid_act(app: tauri::AppHandle, window: tauri::WebviewWindow, act: String, args: Value, reviewed: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    execute(&app, &act, &args, &reviewed).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn f11_a_closing_station_prices_the_penalty_it_pays_each_renter() {
        // An agreement 1000 mW at rate 2, blocks 100..600, offer penalty 10%; closed at 300.
        let ag = json!({ "capacity": "1000", "startBlock": "100", "endBlock": "600" });
        let (unused, penalty) = crate::mcp::providers::early_end_payout(&ag, 300, 2, 1, crate::mcp::providers::dec18(Some(&json!("0.100000000000000000"))));
        assert_eq!((unused, penalty), (600_000, 40_000));
        let sold = vec![
            json!({ "denom": "ualpha", "penalty": "40000", "unused_back": "600000" }),
            json!({ "denom": "ualpha", "penalty": "5", "unused_back": "1" }),
            json!({ "denom": "uguild.0-1", "penalty": "7", "unused_back": "0" }),
            json!({ "agreement_id": "11-9", "unread": true }),
        ];
        let t = sold_totals(&sold);
        assert_eq!(t[0], json!({ "denom": "ualpha", "penalty": "40005", "unused_back": "600001" }));
        assert_eq!(t[1]["denom"], "uguild.0-1");
        assert_eq!(t.as_array().unwrap().len(), 2, "an unread rental adds nothing");
    }

    fn held(index: u32, id: &str, kind: Kind) -> Held {
        Held { index, player_id: id.into(), address: format!("structs1{index}"), name: id.into(), label: String::new(), kind }
    }

    fn signed(id: &str, via: Via) -> signer::Signer {
        signer::Signer { held: held(0, id, Kind::Primary), via, right: None, vault: false }
    }

    #[test]
    fn a_short_source_sheds_by_the_id_as_text_not_by_age() {
        let mut ids: Vec<String> = ["6-9", "6-10", "6-101", "6-2"].iter().map(|s| s.to_string()).collect();
        fall_order(&mut ids);
        assert_eq!(ids, ["6-10", "6-101", "6-2", "6-9"]);
    }

    #[test]
    fn each_kind_allows_what_the_keeper_allows() {
        let a = |kind: &str| Alloc { id: "6-1".into(), kind: kind.into(), ..Default::default() };
        // (power, stop, move)
        assert_eq!(may(&a("dynamic"), true, true, false, true), (true, true, true));
        assert_eq!(may(&a("static"), true, true, false, true), (false, false, true), "a player's static is stopped by nobody");
        assert_eq!(may(&a("static"), true, true, true, true), (false, true, true), "a guild's static is stopped by its owner");
        assert_eq!(may(&a("automated"), true, false, true, false), (false, false, false), "a rank cannot");
        assert_eq!(may(&a("providerAgreement"), false, false, false, true), (false, false, true), "rented power is moved, never stopped here");
        assert_eq!(may(&a("dynamic"), false, false, false, true), (false, false, true), "control is not the source's right");
    }

    #[test]
    fn a_saved_split_gives_back_before_it_asks_for_more() {
        let r = |id: &str, to: &str, now: f64, want: f64| Route { id: id.into(), source: "1-1".into(), to: to.into(), now, want };
        let mut v = vec![r("", "4-9", 0.0, 5.0), r("6-2", "4-1", 1.0, 9.0), r("6-7", "4-2", 9.0, 0.0), r("6-3", "4-3", 9.0, 2.0)];
        share_order(&mut v);
        assert_eq!(v.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), ["6-3", "6-7", "6-2", ""]);
    }

    #[test]
    fn the_dark_leave_first_then_who_takes_the_most() {
        let on = |p: &str, own: u64, draw: u64| substations::On { player: p.into(), guild: String::new(), own, draw };
        let all = vec![on("1-1", 0, 2), on("1-2", 0, 9), on("1-3", 0, 5), on("1-4", 9, 9)];
        assert_eq!(who_leaves(all.clone(), 6, 2), ["1-2", "1-3"], "one is in the dark at a share of 6");
        assert_eq!(who_leaves(all, 6, 9).len(), 4, "never more than are there");
    }

    #[test]
    fn a_split_keeps_every_milliwatt() {
        for (power, parts) in [(139_900_000_000u64, 4), (7, 3), (2, 8)] {
            let (first, each) = split_of(power, parts);
            assert_eq!(first + each * (parts - 1), power);
            assert!(first >= each);
        }
        assert_eq!((goes_short(5.0, 1.0), goes_short(5.0, -2.0), goes_short(-1.0, -3.0)), (None, Some(2.0), None));
        assert_eq!(split_of(2, 8).1, 0, "too small: the caller refuses it");
    }

    #[test]
    fn an_offer_is_whole_and_in_a_coin_the_chain_knows() {
        assert!(offer_refusal(40, 1, 1, 1, 100, 1000, "uguild.0-12").is_empty());
        assert!(offer_refusal(40, 1, 1, 1, 100, 1000, "ualpha").is_empty());
        assert!(offer_refusal(40, 25, 1, 20, 100, 1000, "ualpha").is_empty(), "40 is two of 20");
        assert_eq!(offer_refusal(39, 25, 1, 20, 100, 1000, "ualpha").len(), 1, "no multiple of 20 in 25 to 39");
        for (m, l, r, a, b, d) in [(0, 0, 1, 1, 1, "ualpha"), (5, 9, 1, 1, 1, "ualpha"), (5, 1, 0, 1, 1, "ualpha"), (5, 1, 1, 9, 1, "ualpha"), (5, 1, 1, 1, 1, "uguild.0-1x"), (5, 1, 1, 1, 1, "")] {
            assert_eq!(offer_refusal(m, l, r, 1, a, b, d).len(), 1, "{m} {l} {r} {a} {b} {d}");
        }
        crate::mcp::guild_admin::tests::assert_encodes("/structs.structs.MsgProviderCreate", &offer_payload("4-1", 1, 1, "uguild.0-1", "openMarket", 1000, 40_000_000, 682, 5455, ("0", "0")));
        crate::mcp::guild_admin::tests::assert_encodes("/structs.structs.MsgProviderCreate", &offer_payload("4-1", 1, 1, "ualpha", "guildMarket", 1000, 40_000_000, 682, 5455, (&penalty_arg(&json!(0.2), "your").unwrap(), &penalty_arg(&json!("0.1"), "a renter's").unwrap())));
    }

    #[test]
    fn who_makes_it_connects_it_unless_a_guild_controls_it() {
        let rank = Via::Rank { guild: "0-1".into(), rank: 3 };
        assert!(controls_what_it_makes(false, &Via::Direct), "your replicant's power, by its grant to you");
        assert!(controls_what_it_makes(true, &Via::GuildOwner));
        assert!(!controls_what_it_makes(true, &rank));
        assert!(!controls_what_it_makes(true, &Via::Direct));
    }

    #[test]
    fn a_source_gives_only_what_it_can_spare() {
        assert_eq!(give_refusal("dynamic", 25.0, 100.0, 75.0), None);
        assert!(give_refusal("dynamic", 26.0, 100.0, 75.0).unwrap().contains("can spare"));
        assert!(give_refusal("static", 0.0, 100.0, 0.0).is_some());
        assert!(give_refusal("automated", 0.0, 100.0, 1.0).is_some(), "automated shares its source with nothing");
        assert_eq!(give_refusal("automated", 0.0, 100.0, 0.0), None);
        assert!(give_refusal("automated", 0.0, 0.0, 0.0).is_some());
        assert_eq!(spare(10.0, 25.0), 0.0, "an overloaded source spares nothing");
    }

    #[test]
    fn later_steps_name_what_earlier_ones_made() {
        let s = signed("1-1", Via::Owner);
        let c = connect_step(ALLOC, "4-2", &s);
        let mut made = HashMap::new();
        assert!(filled(&c.payload, &made).is_err(), "never sign a placeholder");
        made.insert(ALLOC, "6-77".to_string());
        assert_eq!(filled(&c.payload, &made).unwrap(), json!({ "allocationId": "6-77", "destinationId": "4-2" }));
    }

    #[test]
    fn a_review_holds_to_its_messages_and_signers() {
        let s = connect_step("6-1", "4-2", &signed("1-1", Via::Owner));
        let key = review_key("connect", &[s.clone()]);
        assert_eq!(key, review_key("connect", &[s.clone()]));
        assert_ne!(key, review_key("connect", &[connect_step("6-1", "4-20", &signed("1-1", Via::Owner))]));
        assert_ne!(key, review_key("connect", &[connect_step("6-1", "4-2", &signed("1-2", Via::Owner))]));
        assert_ne!(key, review_key("stop", &[s]));
    }

    #[test]
    fn every_message_encodes_against_the_chain_schema() {
        for (t, p) in [
            (CREATE, json!({ "sourceObjectId": "0-9", "allocationType": "automated", "power": "0" })),
            (UPDATE, json!({ "allocationId": "6-1", "power": "2500000000" })),
            (CONNECT, json!({ "allocationId": "6-1", "destinationId": "4-2" })),
            ("/structs.structs.MsgSubstationAllocationDisconnect", json!({ "allocationId": "6-1" })),
            ("/structs.structs.MsgAllocationDelete", json!({ "allocationId": "6-1" })),
            ("/structs.structs.MsgAllocationTransfer", json!({ "allocationId": "6-1", "controller": "1-2" })),
            ("/structs.structs.MsgSubstationCreate", json!({ "owner": "0-9", "allocationId": "6-1" })),
            ("/structs.structs.MsgSubstationUpdateName", json!({ "substationId": "4-2", "name": "North Ring" })),
            ("/structs.structs.MsgSubstationPlayerMigrate", json!({ "substationId": "4-2", "playerId": ["1-1", "1-2"] })),
            ("/structs.structs.MsgSubstationDelete", json!({ "substationId": "4-2", "migrationSubstationId": "4-3" })),
        ] {
            crate::mcp::guild_admin::tests::assert_encodes(t, &p);
        }
    }

    /// Reads the live chain and signs nothing: `cargo test -- --ignored the_live_grid --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn the_live_grid_reads_and_previews() {
        let client = CosmosClient::new();
        let rows = substations::table(&client).await.unwrap();
        for r in &rows {
            println!("{} owner {} entry_of {} share {} on {}", r["id"], r["owner"], r["entry_of"], r["share_mw"], r["connections"]);
        }
        assert!(rows.iter().any(|r| r["entry_of"].as_array().is_some_and(|e| !e.is_empty())), "the guild rows name their entry station");
        let allocs: Vec<Alloc> = client.infra_list("allocation", "Allocation").await.unwrap().iter().map(Alloc::of).collect();
        let a = allocs.iter().find(|a| a.kind == "dynamic" && !a.destination.is_empty()).expect("a dynamic allocation");
        println!("{a:?} carries {:?}", power_of(&client, &a.id).await);
        for (act, args) in [
            ("set_power", json!({ "allocation": a.id, "power_mw": 1000 })),
            ("stop", json!({ "allocation": a.id })),
            ("allocate", json!({ "source": a.source, "kind": "static", "power_mw": 1000, "to": a.destination })),
            ("close_station", json!({ "station": a.destination, "to": "" })),
        ] {
            println!("{act}: {}", preview(act, &args).await.unwrap());
        }
        println!("{}", station(&a.destination, "all", "", 0).await.unwrap()["fed_by"]);
    }

    // ── R3 ──
    #[test]
    fn r3_penalties_go_on_the_wire_as_legacy_dec() {
        assert_eq!(penalty_arg(&Value::Null, "your").unwrap(), "0");
        assert_eq!(penalty_arg(&json!(""), "your").unwrap(), "0");
        assert_eq!(penalty_arg(&json!(0.1), "your").unwrap(), "100000000000000000");
        assert_eq!(penalty_arg(&json!("0.25"), "your").unwrap(), "250000000000000000");
        assert_eq!(penalty_arg(&json!(1), "your").unwrap(), "1000000000000000000");
        for bad in [json!(1.5), json!(-0.1), json!("x"), json!("2"), json!(true)] {
            assert!(penalty_arg(&bad, "your").is_err(), "{bad}");
        }
        assert!((penalty_fraction("100000000000000000") - 0.1).abs() < 1e-12);
    }

    #[test]
    fn r3_chosen_renters_by_rank_and_by_name() {
        let r = renters_arg(&json!({ "rank": 4, "players": ["1-61", "1-61", "1-9"] }), "1-9").unwrap();
        assert_eq!(r, Renters { rank: Some(4), players: vec!["1-61".into()] }, "deduped, the owner left out");
        assert_eq!(renters_arg(&json!({ "rank": "all" }), "1-9").unwrap().rank, Some(u64::MAX));
        assert!(renters_arg(&json!({ "rank": 0 }), "1-9").is_err());
        assert!(renters_arg(&json!({ "players": ["4-1"] }), "1-9").is_err(), "a station is no player");
        let many: Vec<String> = (1..=21).map(|i| format!("1-{i}00")).collect();
        assert!(renters_arg(&json!({ "players": many }), "1-9").is_err());
        let m = renter_msgs(PROVIDER, "0-3", &r);
        assert_eq!(m.len(), 2);
        assert_eq!(m[0].0, "/structs.structs.MsgPermissionGuildRankSet");
        assert_eq!((m[0].1["rank"].as_str(), m[0].1["permission"].as_str()), (Some("4"), Some("262144")));
        assert_eq!((m[1].0, m[1].1["playerId"].as_str()), ("/structs.structs.MsgPermissionGrantOnObject", Some("1-61")));
        assert_eq!(renter_msgs(PROVIDER, "", &r).len(), 1, "no guild, no rank bar");
        let mut made = HashMap::new();
        made.insert(PROVIDER, "10-7".to_string());
        for (t, v) in &m {
            let v = filled(v, &made).unwrap();
            assert_eq!(v["objectId"], "10-7");
            crate::mcp::guild_admin::tests::assert_encodes(t, &v);
        }
    }

    #[test]
    fn r3_the_new_offer_is_read_from_its_event() {
        let ev = |id: &str| json!({ "type": "structs.structs.EventProvider", "attributes": [
            { "key": "provider", "value": format!("{{\"id\":\"{id}\",\"index\":\"7\",\"substationId\":\"4-2\"}}") }, { "key": "msg_index", "value": "0" } ] });
        let rec = |events: Vec<Value>| json!({ "tx_response": { "txhash": "AB", "code": 0, "events": events } });
        assert_eq!(made_by_event(&rec(vec![json!({ "type": "message", "attributes": [] }), ev("10-7")]), "AB", "EventProvider", ObjectKind::Provider).unwrap(), "10-7");
        assert!(made_by_event(&rec(vec![]), "AB", "EventProvider", ObjectKind::Provider).is_err());
        assert!(made_by_event(&rec(vec![ev("10-7"), ev("10-8")]), "AB", "EventProvider", ObjectKind::Provider).is_err(), "two offers: trust neither");
        assert!(made_by_event(&rec(vec![ev("10-7")]), "CD", "EventProvider", ObjectKind::Provider).is_err());
        assert_eq!(said("let it rent $provider"), "let it rent it");
    }

    #[test]
    fn r3_a_review_holds_to_the_messages_signed_with_it() {
        let s = signed("1-1", Via::Owner);
        let mut a = step("let them rent it", "/structs.structs.MsgPermissionGrantOnObject", json!({ "objectId": PROVIDER, "playerId": "1-2", "permissions": "262144" }), &s, 0);
        let k = review_key("offer", &[a.clone()]);
        a.more.push(("/structs.structs.MsgPermissionGrantOnObject", json!({ "objectId": PROVIDER, "playerId": "1-3", "permissions": "262144" })));
        assert_ne!(k, review_key("offer", &[a]));
    }

    #[test]
    fn r3_a_closing_station_works_off_players_then_what_it_gives_then_what_feeds_it() {
        let c = closing_progress(300, 2, 1, "4-2");
        assert_eq!(c["now"], "players");
        assert_eq!((c["steps"][0]["state"].as_str(), c["steps"][1]["state"].as_str()), (Some("now"), Some("waiting")));
        assert_eq!((c["left"].as_u64(), c["blocks_at_least"].as_u64()), (Some(303), Some(2)));
        let c = closing_progress(0, 0, 3, "");
        assert_eq!((c["now"].as_str(), c["steps"][0]["state"].as_str(), c["steps"][2]["state"].as_str()), (Some("fed"), Some("done"), Some("now")));
        assert!(c["to"].is_null());
        assert_eq!(closing_progress(0, 0, 0, "")["now"], "finishing");
    }

    #[test]
    fn an_allocation_reads_from_either_shape() {
        let flat = json!({"id":"6-1","type":"dynamic","sourceObjectId":"1-1","destinationId":"","controller":"1-1"});
        assert_eq!(Alloc::of(&json!({"Allocation": flat})), Alloc::of(&flat));
        assert_eq!(Alloc::of(&json!({"id":"6-1"})).kind, "static", "the chain's zero value");
    }
}
