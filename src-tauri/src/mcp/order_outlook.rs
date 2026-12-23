//! What the Orders will do next, who each one leaves out and why, how the last
//! day went by the hour, and what every player's work comes to.
//!
//! Reads only. The times are `mirror::forecast`'s (the rules the loops
//! themselves decide by) and the reasons are the loops' own gates, so what a
//! window says about an Order is what the Order is about to do.

use crate::hasher::types::now_millis;
use crate::mcp::{order_book, order_players};
use crate::mirror::forecast::{CheckState, Forecast, Kind, Options, Status};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

const HOUR_MS: f64 = 3_600_000.0;
pub const HOURS: usize = 24;
/// The next acts listed one by one.
const NEXT_ROWS: usize = 12;

// ── The last day, by the hour ────────────────────────────────────────────────

const HOURS_SQL: &str = "SELECT CAST((ts_ms - ?1) / 3600000.0 AS INTEGER) AS h,
       CASE
         WHEN substr(context, 1, 13) = 'pow_complete:' AND instr(substr(context, 14), ':') > 0
           THEN 'pow_complete::' || substr(substr(context, 14), instr(substr(context, 14), ':') + 1)
         WHEN instr(context, ':') > 0 THEN substr(context, 1, instr(context, ':') - 1)
         ELSE context END AS ctx,
       SUM(CASE WHEN outcome = 'success' THEN 1 ELSE 0 END),
       SUM(CASE WHEN outcome = 'skipped' THEN 0 ELSE 1 END)
     FROM tx_attempts WHERE ts_ms >= ?1 GROUP BY h, ctx";

/// `{from_ms, hours, orders: {id: {signed: [24], tried: [24]}}}`, oldest hour
/// first; the last is the hour running now, measured back from `to_ms`.
pub fn hours_on(conn: &rusqlite::Connection, to_ms: f64) -> Result<Value, String> {
    let from = to_ms - HOURS as f64 * HOUR_MS;
    let mut per: BTreeMap<&'static str, ([u64; HOURS], [u64; HOURS])> = BTreeMap::new();
    let mut stmt = conn.prepare(HOURS_SQL).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([from], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?)))
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (h, ctx, signed, tried) = row.map_err(|e| e.to_string())?;
        // A raid called off still counts as Raid's.
        let o = order_book::order_of_context(&ctx).or_else(|| (ctx == "auto_raid_abort").then(|| order_book::def("raid")).flatten());
        let Some(o) = o else { continue };
        let h = (h.max(0) as usize).min(HOURS - 1);
        let e = per.entry(o.id).or_default();
        e.0[h] += signed.max(0) as u64;
        e.1[h] += tried.max(0) as u64;
    }
    let orders: BTreeMap<&str, Value> = per.into_iter().map(|(id, (s, t))| (id, json!({ "signed": s, "tried": t }))).collect();
    Ok(json!({ "from_ms": from, "hours": HOURS, "orders": orders }))
}

/// The day's record is a scan of a day of attempts: once a minute is enough.
static HOURS_CACHE: LazyLock<Mutex<Option<(f64, Value)>>> = LazyLock::new(|| Mutex::new(None));

fn hours() -> Result<Value, String> {
    let now = now_millis();
    if let Some((at, v)) = HOURS_CACHE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        if now - at < 60_000.0 {
            return Ok(v.clone());
        }
    }
    let v = hours_on(&crate::mcp::telemetry::read_conn()?, now)?;
    *HOURS_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((now, v.clone()));
    Ok(v)
}

#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_order_hours() -> Result<Value, String> {
    tokio::task::spawn_blocking(hours).await.map_err(|e| e.to_string())?
}

// ── Our players, as the gates see them ───────────────────────────────────────

/// One of ours, with what the loops ask before they act for it. `None` = the
/// snapshot does not say.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Man {
    pub id: String,
    pub caps: Caps,
    pub dark: Option<bool>,
    /// A Command Ship built and not destroyed.
    pub command: Option<bool>,
    /// On a raid now, or on the way home from one.
    pub away: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Caps {
    pub raids: bool,
    pub refines: bool,
    pub sweeps: bool,
    pub guards: bool,
}

/// The replicants, and whether you are among them.
fn men() -> Vec<Man> {
    let roster: Vec<(String, Caps)> = {
        let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
        reg.players
            .iter()
            .filter_map(|v| {
                let c = crate::mcp::profile::for_player(v.profile.as_deref(), Some(v.role)).capabilities;
                Some((v.player_id.clone()?, Caps { raids: c.raids, refines: c.refines, sweeps: c.sweeps_alpha, guards: c.auto_defends }))
            })
            .collect()
    };
    let away: HashSet<String> = crate::mcp::auto_raid::active_expeditions().into_iter().map(|e| e.raider_player).collect();
    let command_type: Option<String> = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.struct_types.iter().find(|(_, t)| t.name.eq_ignore_ascii_case("Command Ship")).map(|(id, _)| id.clone()));
    use crate::mcp::perception::status;
    crate::mcp::perception::with_snapshot(|s| {
        let commanded: Option<HashSet<&str>> = command_type.as_deref().map(|t| {
            s.structs
                .iter()
                .filter(|(id, r)| r.type_id == t && s.struct_status(id) & status::BUILT != 0 && s.struct_status(id) & status::DESTROYED == 0)
                .map(|(_, r)| r.owner.as_str())
                .collect()
        });
        roster
            .iter()
            .map(|(id, caps)| Man {
                id: id.clone(),
                caps: *caps,
                dark: crate::mcp::tools::board_pages::is_dark(s, id),
                command: s.player_row(id).and(commanded.as_ref()).map(|c| c.contains(id.as_str())),
                away: away.contains(id),
            })
            .collect()
    })
    .unwrap_or_else(|| roster.iter().map(|(id, caps)| Man { id: id.clone(), caps: *caps, away: away.contains(id), ..Default::default() }).collect())
}

// ── Who is left out ──────────────────────────────────────────────────────────

/// Why an Order passes a player over, worst news first where two hold.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Why {
    /// Switched off for this player.
    Off,
    /// Its behaviour does not do this.
    Behaviour,
    Dark,
    NoCommand,
    UnderRaid,
    Away,
    /// No Extractor or Refinery standing, or it is switched off.
    NoRig,
    RigOff,
    MinedOut,
    NoPower,
    LowCharge,
    /// Holds less than it takes to send.
    Little,
    Unread,
}

impl Why {
    pub fn key(self) -> &'static str {
        match self {
            Why::Off => "off",
            Why::Behaviour => "behaviour",
            Why::Dark => "dark",
            Why::NoCommand => "no_command",
            Why::UnderRaid => "under_raid",
            Why::Away => "away",
            Why::NoRig => "no_rig",
            Why::RigOff => "rig_off",
            Why::MinedOut => "mined_out",
            Why::NoPower => "no_power",
            Why::LowCharge => "low_charge",
            Why::Little => "little",
            Why::Unread => "unread",
        }
    }
}

/// The reason a blocked mine or refine gives, by the chain's own rule names.
fn why_blocked(f: &Forecast) -> Option<Why> {
    let blocked: Vec<&str> = f.checks.iter().filter(|c| c.state == CheckState::Blocked).map(|c| c.rule).collect();
    let is = |r: &str| blocked.contains(&r);
    if is("player_offline") {
        Some(Why::Dark)
    } else if is("under_raid") {
        Some(Why::UnderRaid)
    } else if is("destroyed") {
        Some(Why::NoRig)
    } else if is("empty") || is("complete") {
        Some(Why::MinedOut)
    } else if is("offline") || is("not_mining") || is("not_refining") {
        Some(Why::RigOff)
    } else if is("capacity_exceeded") {
        Some(Why::NoPower)
    } else {
        None
    }
}

/// Harvest: a player with any mine or refine ripe or ripening is in; the rest
/// are out for their mine's reason. Waiting for ore to refine is not a reason:
/// the next mine brings it. Pure.
pub fn harvest_out(men: &[Man], forecasts: &[Forecast]) -> Vec<(String, Why)> {
    let mut mine: HashMap<&str, &Forecast> = HashMap::new();
    let mut busy: HashSet<&str> = HashSet::new();
    let refines: HashMap<&str, bool> = men.iter().map(|m| (m.id.as_str(), m.caps.refines)).collect();
    for f in forecasts {
        let counts = f.kind == Kind::Mine || (f.kind == Kind::Refine && refines.get(f.owner.as_str()) == Some(&true));
        if !counts {
            continue;
        }
        if f.kind == Kind::Mine {
            mine.insert(&f.owner, f);
        }
        if matches!(f.status, Status::Ready | Status::Waiting) {
            busy.insert(&f.owner);
        }
    }
    men.iter()
        .filter_map(|m| {
            let why = if order_players::off("harvest", &m.id) {
                Why::Off
            } else if busy.contains(m.id.as_str()) {
                return None;
            } else if m.dark == Some(true) {
                Why::Dark
            } else {
                match mine.get(m.id.as_str()) {
                    Some(f) => why_blocked(f).unwrap_or(Why::Unread),
                    None => Why::NoRig,
                }
            };
            Some((m.id.clone(), why))
        })
        .collect()
}

/// The Orders decided by the player alone. Pure.
pub fn out_by_state(order: &str, men: &[Man]) -> Vec<(String, Why)> {
    let one = |m: &Man| -> Option<Why> {
        if order_players::off(order, &m.id) {
            return Some(Why::Off);
        }
        let dark = m.dark == Some(true);
        let bare = m.command == Some(false);
        match order {
            "build" if dark => Some(Why::Dark),
            // Without a Command Ship nothing else can be built.
            "build" if bare => Some(Why::NoCommand),
            "rebuild_losses" | "response" if dark => Some(Why::Dark),
            "defend" if !m.caps.guards => Some(Why::Behaviour),
            "defend" if dark => Some(Why::Dark),
            "raid" | "patrol" if !m.caps.raids => Some(Why::Behaviour),
            "raid" | "patrol" if dark => Some(Why::Dark),
            "raid" | "patrol" if bare => Some(Why::NoCommand),
            "raid" | "patrol" if m.away => Some(Why::Away),
            _ => None,
        }
    };
    men.iter().filter_map(|m| one(m).map(|w| (m.id.clone(), w))).collect()
}

/// `[{key, n, who}]`, most players first. `Behaviour` goes last: those were
/// never meant to. Pure.
pub fn group_out(out: &[(String, Why)]) -> Vec<Value> {
    let mut by: BTreeMap<Why, Vec<&String>> = BTreeMap::new();
    for (p, w) in out {
        by.entry(*w).or_default().push(p);
    }
    let mut rows: Vec<(Why, Vec<&String>)> = by.into_iter().collect();
    rows.sort_by_key(|(w, v)| (*w == Why::Behaviour, std::cmp::Reverse(v.len()), *w));
    rows.into_iter().map(|(w, v)| json!({ "key": w.key(), "n": v.len(), "who": v })).collect()
}

// ── What comes next ──────────────────────────────────────────────────────────

/// Proofs of these kinds in the order they ripen: `{rows, now, in_hour, n}`.
/// `now` are ripe already and wait only for the hasher. Pure.
pub fn next_proofs(forecasts: &[Forecast], keep: impl Fn(&Forecast) -> bool, tip: u64, hour_blocks: u64) -> Value {
    let mut live: Vec<&Forecast> = forecasts.iter().filter(|f| matches!(f.status, Status::Ready | Status::Waiting) && f.ready_height.is_some() && keep(f)).collect();
    live.sort_by_key(|f| f.ready_height);
    let rows: Vec<Value> = live
        .iter()
        .take(NEXT_ROWS)
        .map(|f| json!({ "what": f.kind, "who": f.owner, "struct": f.subject, "label": f.label, "planet": f.planet, "height": f.ready_height }))
        .collect();
    let now = live.iter().filter(|f| f.status == Status::Ready).count();
    let in_hour = live.iter().filter(|f| f.ready_height.is_some_and(|h| h <= tip + hour_blocks)).count();
    json!({ "rows": rows, "now": now, "in_hour": in_hour, "n": live.len() })
}

fn raid_next(hunted: bool) -> Value {
    let mut board: Vec<_> = crate::mcp::auto_raid::target_board().into_iter().filter(|c| c.hunted == hunted && c.blocked_by.is_none()).collect();
    board.sort_by(|a, b| b.score.total_cmp(&a.score));
    let rows: Vec<Value> = board
        .iter()
        .take(NEXT_ROWS)
        .map(|c| json!({ "what": "raid", "planet": c.planet_id, "target": c.player_id, "name": c.name, "ore": c.stored_ore }))
        .collect();
    json!({ "rows": rows, "n": board.len() })
}

/// Last look and next, from the loop's own record.
fn looks(order: &order_book::OrderDef) -> (Option<f64>, Option<f64>) {
    let Some(name) = order.loop_name else { return (None, None) };
    let last = crate::mcp::telemetry::loop_health(6.0 * HOUR_MS)
        .unwrap_or_default()
        .iter()
        .find(|r| r["loop_name"] == name)
        .and_then(|r| r["last_started"].as_f64());
    let every = crate::mcp::watchdog::loop_configs().into_iter().find(|(n, _, _)| *n == name).map(|(_, _, ms)| ms);
    (last, last.zip(every).map(|(l, e)| l + e))
}

/// Every one of ours at the levels the loops use: Build's own, and Harvest's
/// two for mining and refining.
async fn forecasts() -> Option<(Vec<Forecast>, u64)> {
    let target = crate::mcp::auto_build::get().complete_difficulty;
    let ore = Some(crate::mcp::auto_harvest::get().aims());
    let owners: Vec<String> = crate::mcp::virtual_players::collect_targets(false).into_iter().map(|(p, _, _)| p.as_str().to_string()).collect();
    let now = crate::mirror::forecast_now(None, Some(&owners), &Options { target, ore, ..Default::default() }).await?;
    Some((now.forecasts, now.tip))
}

/// `{order, on, height, last_look_ms, next_look_ms, next: {rows, n, now?,
/// in_hour?}, out: [{key, n, who}], players, in}`. `next` is null for an
/// Order that only answers what happens to you (Defend, Response).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_order_outlook(order: String) -> Result<Value, String> {
    let d = order_book::by_name(&order).ok_or_else(|| format!("no Order '{order}'"))?;
    let men = tokio::task::spawn_blocking(men).await.map_err(|e| e.to_string())?;
    let hour = crate::chain_clock::blocks_in(3600.0).round() as u64;
    let mut height = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    let mut next = Value::Null;
    let out: Option<Vec<(String, Why)>> = match d.id {
        "harvest" => {
            let cfg = crate::mcp::auto_harvest::get();
            let (f, tip) = forecasts().await.ok_or("The galaxy is not read yet. Try again in a moment.")?;
            height = tip;
            let refines: HashSet<&str> = men.iter().filter(|m| cfg.refine && m.caps.refines).map(|m| m.id.as_str()).collect();
            next = next_proofs(
                &f,
                |f| !order_players::off("harvest", &f.owner) && (f.kind == Kind::Mine || (f.kind == Kind::Refine && refines.contains(f.owner.as_str()))),
                tip,
                hour,
            );
            Some(harvest_out(&men, &f))
        }
        "build" => {
            let (f, tip) = forecasts().await.ok_or("The galaxy is not read yet. Try again in a moment.")?;
            height = tip;
            next = next_proofs(&f, |f| f.kind == Kind::Build && !order_players::off("build", &f.owner), tip, hour);
            Some(out_by_state("build", &men))
        }
        "sweep" => {
            let rows = crate::mcp::roster_cache::all_rows();
            let (mut plan, skipped) = crate::mcp::tools::mass_action::build_sweep_plan(&rows, None, crate::mcp::auto_sweep::get().sweep_args());
            plan.retain(|e| !order_players::off("sweep", &e.player_id));
            plan.sort_by(|a, b| b.alpha_before.total_cmp(&a.alpha_before));
            let first: Vec<Value> = plan.iter().take(NEXT_ROWS).map(|e| json!({ "what": "sweep", "who": e.player_id, "ualpha": e.amount_ualpha })).collect();
            next = json!({ "rows": first, "n": plan.len() });
            let why: HashMap<&str, Why> = skipped
                .iter()
                .filter_map(|s| {
                    let w = match s["reason"].as_str()? {
                        "low charge" => Why::LowCharge,
                        r if r.starts_with("stale") => Why::Unread,
                        _ => Why::Little,
                    };
                    Some((s["player_id"].as_str()?, w))
                })
                .collect();
            Some(
                men.iter()
                    .filter_map(|m| {
                        let w = if order_players::off("sweep", &m.id) {
                            Why::Off
                        } else if !m.caps.sweeps {
                            Why::Behaviour
                        } else {
                            *why.get(m.id.as_str())?
                        };
                        Some((m.id.clone(), w))
                    })
                    .collect(),
            )
        }
        "raid" | "patrol" => {
            next = raid_next(d.id == "patrol");
            Some(out_by_state(d.id, &men))
        }
        "rebuild_losses" => {
            let lost: Vec<&Man> = men.iter().filter(|m| m.command == Some(false) && m.dark != Some(true) && !order_players::off("rebuild_losses", &m.id)).collect();
            let rows: Vec<Value> = lost.iter().take(NEXT_ROWS).map(|m| json!({ "what": "rebuild", "who": m.id })).collect();
            next = json!({ "rows": rows, "n": lost.len() });
            Some(out_by_state("rebuild_losses", &men))
        }
        "defend" | "response" => Some(out_by_state(d.id, &men)),
        // One act for the whole account: nobody is left out of it.
        _ => None,
    };
    let (last_look, next_look) = tokio::task::spawn_blocking(move || looks(d)).await.map_err(|e| e.to_string())?;
    Ok(json!({
        "order": d.id,
        "on": order_book::switch_on(d.id) && !order_book::is_held(d.id),
        "height": height,
        "last_look_ms": last_look,
        "next_look_ms": next_look,
        "next": next,
        "players": out.as_ref().map(|_| men.len()),
        "in": out.as_ref().map(|o| men.len() - o.len()),
        "out": out.as_ref().map(|o| group_out(o)),
    }))
}

// ── What each player's work comes to ─────────────────────────────────────────

/// What one player's rigs can make, whatever its Orders say: the rules' pace,
/// one proof after another as each ripens.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pace {
    /// Ore an hour, and refines an hour if it refined (one ore each, 1 g).
    pub mines: f64,
    pub refines: f64,
}

/// Every owner's pace at `block_secs`, `refine` = Harvest refines at all.
/// A rig that is off, dark or gone makes nothing; a mined-out planet still
/// counts, because its next one is an explore away. Pure.
pub fn paces(forecasts: &[Forecast], block_secs: f64) -> HashMap<String, Pace> {
    let mut out: HashMap<String, Pace> = HashMap::new();
    let mut ages: HashMap<(u64, u64), f64> = HashMap::new();
    for f in forecasts.iter().filter(|f| matches!(f.kind, Kind::Mine | Kind::Refine)) {
        if matches!(why_blocked(f), Some(Why::Dark | Why::NoRig | Why::RigOff)) {
            continue;
        }
        let secs = *ages.entry((f.range, f.target)).or_insert_with(|| crate::mirror::rules::ready_age(f.range, f.target).map(|a| a as f64 * block_secs).unwrap_or(f64::INFINITY));
        let e = out.entry(f.owner.clone()).or_default();
        let per_hour = 3600.0 / secs.max(1.0);
        // One rig of each kind works at a time: they share the planet's clock.
        match f.kind {
            Kind::Mine => e.mines = e.mines.max(per_hour),
            _ => e.refines = e.refines.max(per_hour),
        }
    }
    out
}

/// Per player over the last day: raids landed, builds begun, Command Ships
/// rebuilt; and the account's mines and refines landed.
const DAY_SQL: &str = "SELECT context, action, COUNT(*) FROM tx_attempts
     WHERE ts_ms >= ?1 AND outcome = 'success'
       AND (action LIKE '%MsgPlanetRaidComplete' OR action LIKE '%MsgStructBuildInitiate'
            OR action LIKE '%MsgStructOreMinerComplete' OR action LIKE '%MsgStructOreRefineryComplete')
     GROUP BY context, action";

#[derive(Default)]
struct Day {
    raids: HashMap<String, u64>,
    builds: HashMap<String, u64>,
    rebuilds: HashMap<String, u64>,
    mines: u64,
    refines: u64,
}

fn day_on(conn: &rusqlite::Connection, since: f64) -> Result<Day, String> {
    let mut d = Day::default();
    let mut stmt = conn.prepare(DAY_SQL).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?))).map_err(|e| e.to_string())?;
    for row in rows {
        let (ctx, action, n) = row.map_err(|e| e.to_string())?;
        let n = n.max(0) as u64;
        let subject = ctx.split(':').nth(1).unwrap_or("");
        // A raid's proof names the fleet: 9-N is player 1-N's.
        let who = subject.strip_prefix("9-").map(|x| format!("1-{x}")).unwrap_or_else(|| subject.to_string());
        if action.ends_with("RaidComplete") {
            *d.raids.entry(who).or_default() += n;
        } else if action.ends_with("BuildInitiate") {
            *if ctx.starts_with("cmd_rebuild") { &mut d.rebuilds } else { &mut d.builds }.entry(who).or_default() += n;
        } else if action.ends_with("MinerComplete") {
            d.mines += n;
        } else {
            d.refines += n;
        }
    }
    Ok(d)
}

/// `{hours, block_secs, landed: {mines, refines}, players: {id: [mines/h,
/// refines/h, raids, builds, rebuilds]}}`: what the rules let each player's
/// rigs make an hour, and what each did in the last 24 hours. Orders and
/// behaviours are not applied: a window that asks "what if" applies them.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_order_pace() -> Result<Value, String> {
    let (f, _) = forecasts().await.ok_or("The galaxy is not read yet. Try again in a moment.")?;
    let secs = crate::chain_clock::block_secs();
    tokio::task::spawn_blocking(move || {
        let pace = paces(&f, secs);
        let day = crate::mcp::telemetry::read_conn().and_then(|c| day_on(&c, now_millis() - HOURS as f64 * HOUR_MS)).ok();
        let r2 = |x: f64| (x * 1000.0).round() / 1000.0;
        let mut players = serde_json::Map::new();
        for (id, _, _) in crate::mcp::virtual_players::collect_targets(false) {
            let id = id.as_str();
            let p = pace.get(id).copied().unwrap_or_default();
            let n = |m: fn(&Day) -> &HashMap<String, u64>| day.as_ref().map(|d| m(d).get(id).copied().unwrap_or(0));
            players.insert(id.into(), json!([r2(p.mines), r2(p.refines), n(|d| &d.raids), n(|d| &d.builds), n(|d| &d.rebuilds)]));
        }
        Ok(json!({
            "hours": HOURS,
            "block_secs": secs,
            "landed": day.as_ref().map(|d| json!({ "mines": d.mines, "refines": d.refines })),
            "players": players,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── What a level comes to ────────────────────────────────────────────────────

/// The levels a window may offer.
const LEVELS: std::ops::RangeInclusive<u64> = 1..=8;

/// Proofs falling ripe in each of the next 24 hours, by kind: every live rig's
/// next, and its later ones as each cycle starts over. Pure.
pub fn ahead(forecasts: &[Forecast], tip: u64, hour_blocks: f64) -> BTreeMap<&'static str, [u64; HOURS]> {
    let mut out: BTreeMap<&'static str, [u64; HOURS]> = BTreeMap::new();
    for f in forecasts.iter().filter(|f| matches!(f.status, Status::Ready | Status::Waiting)) {
        let name = match f.kind {
            Kind::Mine => "mine",
            Kind::Refine => "refine",
            Kind::Build => "build",
            _ => continue,
        };
        let Some(ready) = f.ready_height else { continue };
        let row = out.entry(name).or_insert([0; HOURS]);
        let mut at = ready.max(tip) - tip;
        let again = (f.kind != Kind::Build).then(|| crate::mirror::rules::ready_age(f.range, f.target)).flatten().filter(|a| *a > 0);
        while let Some(slot) = row.get_mut((at as f64 / hour_blocks) as usize) {
            *slot += 1;
            match again {
                Some(a) => at += a,
                None => break,
            }
        }
    }
    out
}

/// `{rate_hps, workers, aims: {mine, refine, build, start}, first, paused,
/// rigs: [{kind, range, n, ages: [blocks to each level]}], levels, block_secs,
/// ahead: {mine|refine|build: [24]}, last_hour: {kind: {n, secs}}}`. A level's
/// proof takes 16^level tries; what a choice earns is `n / (age × block)`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_proof_outlook() -> Result<Value, String> {
    let (f, tip) = forecasts().await.ok_or("The galaxy is not read yet. Try again in a moment.")?;
    let (mine, refine) = crate::mcp::auto_harvest::get().aims();
    let mut rigs: BTreeMap<(&'static str, u64), usize> = BTreeMap::new();
    for x in &f {
        let kind = match x.kind {
            Kind::Mine => "mine",
            Kind::Refine => "refine",
            _ => continue,
        };
        if !matches!(why_blocked(x), Some(Why::Dark | Why::NoRig | Why::RigOff)) {
            *rigs.entry((kind, x.range)).or_default() += 1;
        }
    }
    let rigs: Vec<Value> = rigs
        .into_iter()
        .map(|((kind, range), n)| json!({ "kind": kind, "range": range, "n": n, "ages": LEVELS.map(|l| crate::mirror::rules::ready_age(range, l)).collect::<Vec<_>>() }))
        .collect();
    let last_hour = tokio::task::spawn_blocking(|| last_hour(&crate::mcp::telemetry::read_conn()?, now_millis() - HOUR_MS)).await.map_err(|e| e.to_string())?;
    Ok(json!({
        "rate_hps": crate::hasher::tuner::measured_rate(),
        "workers": crate::hasher::max_concurrent(),
        "aims": { "mine": mine, "refine": refine, "build": crate::mcp::auto_build::get().complete_difficulty, "start": crate::hasher::difficulty_start() },
        "first": crate::hasher::pause::first(),
        "paused": crate::hasher::pause::paused(),
        "levels": LEVELS.collect::<Vec<_>>(),
        "rigs": rigs,
        "block_secs": crate::chain_clock::block_secs(),
        "ahead": ahead(&f, tip, crate::chain_clock::blocks_in(3600.0).max(1.0)),
        "last_hour": last_hour.ok(),
    }))
}

fn last_hour(conn: &rusqlite::Connection, since: f64) -> Result<Value, String> {
    let mut stmt = conn
        .prepare("SELECT LOWER(COALESCE(task_type, '')), COUNT(*), SUM(duration_ms) / 1000.0 FROM pow_solves WHERE ts_ms >= ?1 GROUP BY 1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([since], |r| Ok((r.get::<_, String>(0)?, json!({ "n": r.get::<_, i64>(1)?, "secs": r.get::<_, Option<f64>>(2)? }))))
        .map_err(|e| e.to_string())?;
    let m: serde_json::Map<String, Value> = rows.filter_map(|r| r.ok()).collect();
    Ok(Value::Object(m))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mirror::forecast::Check;

    fn man(id: &str) -> Man {
        Man { id: id.into(), caps: Caps { raids: true, refines: true, sweeps: true, guards: true }, dark: Some(false), command: Some(true), away: false }
    }
    fn f(kind: Kind, owner: &str, status: Status, height: u64, blocked: &[&'static str]) -> Forecast {
        Forecast {
            kind,
            subject: format!("5-{height}"),
            owner: owner.into(),
            label: String::new(),
            planet: Some("2-1".into()),
            anchor: 1,
            range: 14_000,
            target: 5,
            ready_height: Some(height),
            blocks_away: None,
            difficulty_now: None,
            status,
            exact: true,
            checks: blocked.iter().map(|r| Check { rule: r, state: CheckState::Blocked, exact: true, detail: String::new() }).collect(),
        }
    }

    #[test]
    fn harvest_leaves_out_only_who_has_nothing_ripening() {
        let _l = order_book::test_lock();
        order_players::test_off("1-7206", &["harvest"]);
        let men: Vec<Man> = (7201..=7207).map(|n| man(&format!("1-{n}"))).collect();
        let fs = vec![
            f(Kind::Mine, "1-7201", Status::Waiting, 50, &[]),
            // Mined out, but its pile is still refining.
            f(Kind::Mine, "1-7202", Status::Blocked, 9, &["empty"]),
            f(Kind::Refine, "1-7202", Status::Waiting, 60, &[]),
            // Nothing to refine is not why: the raid is.
            f(Kind::Mine, "1-7203", Status::Blocked, 9, &["under_raid"]),
            f(Kind::Refine, "1-7203", Status::Blocked, 9, &["ore", "under_raid"]),
            f(Kind::Mine, "1-7204", Status::Blocked, 9, &["offline", "player_offline"]),
            f(Kind::Mine, "1-7205", Status::Blocked, 9, &["empty"]),
            f(Kind::Mine, "1-7206", Status::Waiting, 9, &[]),
        ];
        let out = harvest_out(&men, &fs);
        let got: Vec<(&str, Why)> = out.iter().map(|(p, w)| (p.as_str(), *w)).collect();
        assert_eq!(
            got,
            [("1-7203", Why::UnderRaid), ("1-7204", Why::Dark), ("1-7205", Why::MinedOut), ("1-7206", Why::Off), ("1-7207", Why::NoRig)]
        );
        order_players::test_off("1-7206", &[]);
    }

    #[test]
    fn a_raider_is_left_out_for_the_first_thing_that_stops_it() {
        let _l = order_book::test_lock();
        let mut m: Vec<Man> = (7301..=7305).map(|n| man(&format!("1-{n}"))).collect();
        m[1].caps.raids = false;
        m[1].dark = Some(true);
        m[2].dark = Some(true);
        m[2].command = Some(false);
        m[3].command = Some(false);
        m[4].away = true;
        let w: Vec<Why> = out_by_state("raid", &m).into_iter().map(|x| x.1).collect();
        assert_eq!(w, [Why::Behaviour, Why::Dark, Why::NoCommand, Why::Away]);
        // What nobody read is never called a fault.
        let blank = Man { id: "1-7309".into(), caps: m[0].caps, ..Default::default() };
        assert!(out_by_state("raid", &[blank.clone()]).is_empty());
        assert!(out_by_state("rebuild_losses", &[blank]).is_empty());
        let g = group_out(&[("a".into(), Why::Behaviour), ("b".into(), Why::Behaviour), ("c".into(), Why::Dark)]);
        assert_eq!((g[0]["key"].as_str(), g[1]["n"].as_u64()), (Some("dark"), Some(2)), "never meant to goes last");
    }

    #[test]
    fn next_lists_the_soonest_and_counts_the_hour() {
        let mut fs: Vec<Forecast> = (0..30).map(|i| f(Kind::Mine, "1-1", Status::Waiting, 1_000 + 100 * (30 - i), &[])).collect();
        fs.push(f(Kind::Mine, "1-1", Status::Ready, 900, &[]));
        fs.push(f(Kind::Mine, "1-1", Status::Blocked, 950, &["empty"]));
        let n = next_proofs(&fs, |_| true, 1_000, 1_000);
        assert_eq!(n["rows"].as_array().unwrap().len(), NEXT_ROWS);
        assert_eq!((n["rows"][0]["height"].as_u64(), n["rows"][1]["height"].as_u64()), (Some(900), Some(1_100)));
        assert_eq!((n["now"].as_u64(), n["in_hour"].as_u64(), n["n"].as_u64()), (Some(1), Some(11), Some(31)));
    }

    #[test]
    fn pace_is_the_rules_and_a_dead_rig_makes_nothing() {
        let fs = vec![
            f(Kind::Mine, "1-1", Status::Waiting, 5, &[]),
            f(Kind::Refine, "1-1", Status::Blocked, 5, &["ore"]),
            f(Kind::Mine, "1-2", Status::Blocked, 5, &["player_offline"]),
            f(Kind::Mine, "1-3", Status::Blocked, 5, &["empty"]),
        ];
        let p = paces(&fs, 2.0);
        let age = crate::mirror::rules::ready_age(14_000, 5).unwrap() as f64;
        assert!((p["1-1"].mines - 3600.0 / (age * 2.0)).abs() < 1e-9);
        assert_eq!(p["1-1"].mines, p["1-1"].refines, "waiting for ore does not stop a refinery's pace");
        assert!(!p.contains_key("1-2"));
        assert!(p["1-3"].mines > 0.0, "the next planet is an explore away");
    }

    #[test]
    fn the_day_ahead_repeats_what_starts_over() {
        let mut m = f(Kind::Mine, "1-1", Status::Waiting, 1_500, &[]);
        m.target = 5;
        let age = crate::mirror::rules::ready_age(m.range, 5).unwrap();
        let fs = vec![m, f(Kind::Build, "1-1", Status::Ready, 10, &[]), f(Kind::Mine, "1-2", Status::Blocked, 1_100, &["empty"])];
        let a = ahead(&fs, 1_000, 1_000.0);
        assert_eq!(a["build"].iter().sum::<u64>(), 1, "a build lands once");
        assert_eq!(a["build"][0], 1);
        assert_eq!(a["mine"].iter().sum::<u64>(), (24_000 - 500 - 1) / age + 1);
    }

    #[test]
    fn the_day_goes_by_hour_and_order() {
        let c = rusqlite::Connection::open_in_memory().unwrap();
        c.execute("CREATE TABLE tx_attempts (ts_ms REAL, context TEXT, action TEXT, outcome TEXT)", []).unwrap();
        let to = 1_000.0 * HOUR_MS;
        for (ago_h, ctx, act, out) in [
            (0.5, "auto_build:1-2", "/structs.structs.MsgStructBuildInitiate", "success"),
            (0.6, "auto_build:1-2", "/structs.structs.MsgStructBuildInitiate", "chain_error"),
            (0.6, "auto_build:1-2", "/structs.structs.MsgStructBuildInitiate", "skipped"),
            (1.5, "pow_complete:5-9:mine", "/structs.structs.MsgStructOreMinerComplete", "success"),
            (23.5, "pow_complete:9-7:raid", "/structs.structs.MsgPlanetRaidComplete", "success"),
            (2.5, "cmd_rebuild:1-2", "/structs.structs.MsgStructBuildInitiate", "success"),
            (30.0, "auto_build:1-2", "/structs.structs.MsgStructBuildInitiate", "success"),
            (0.5, "board:1-2", "/structs.structs.MsgStructActivate", "success"),
        ] {
            c.execute("INSERT INTO tx_attempts VALUES (?1, ?2, ?3, ?4)", rusqlite::params![to - ago_h * HOUR_MS, ctx, act, out]).unwrap();
        }
        let v = hours_on(&c, to).unwrap();
        let o = &v["orders"];
        assert_eq!((o["build"]["signed"][23].as_u64(), o["build"]["tried"][23].as_u64()), (Some(1), Some(2)));
        assert_eq!(o["harvest"]["signed"][22], 1);
        assert_eq!(o["raid"]["signed"][0], 1);
        assert_eq!(o["build"]["signed"].as_array().unwrap().iter().filter_map(|x| x.as_u64()).sum::<u64>(), 1, "yesterday is not today");
        assert_eq!(o.as_object().unwrap().len(), 4, "your own acts belong to no Order");
        let d = day_on(&c, to - 24.0 * HOUR_MS).unwrap();
        assert_eq!((d.raids["1-7"], d.builds["1-2"], d.rebuilds["1-2"], d.mines, d.refines), (1, 1, 1, 1, 0));
    }
}
