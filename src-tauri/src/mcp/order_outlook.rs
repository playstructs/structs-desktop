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

/// Harvest: a player with a step done or still to do today is in; the rest are
/// out for the reason the plan gives. Pure.
pub fn harvest_out(men: &[Man], standings: &HashMap<String, crate::mcp::auto_harvest::Man>, ore_buffer: u64) -> Vec<(String, Why)> {
    use crate::mcp::production::{next, Next};
    men.iter()
        .filter_map(|m| {
            let at = standings.get(&m.id);
            let why = if order_players::off("harvest", &m.id) {
                Why::Off
            } else if m.dark == Some(true) {
                Why::Dark
            } else {
                match at.map(|a| (&a.rigs, a.page.as_ref())) {
                    None => Why::Unread,
                    Some((r, _)) if r.miner.is_none() && (r.refinery.is_none() || !r.refines) => Why::NoRig,
                    Some((_, None)) => Why::Unread,
                    Some((r, Some(p))) => match next(p, r, ore_buffer) {
                        Next::Prove { .. } | Next::SwitchOn { .. } => return None,
                        Next::Rest { mine, refine } => match (mine, refine) {
                            ("done", _) | (_, "done") => return None,
                            ("under_raid", _) | (_, "under_raid") => Why::UnderRaid,
                            ("blocked", _) | (_, "blocked") => Why::RigOff,
                            ("no_ore", _) => Why::MinedOut,
                            ("ore_unknown", _) => Why::Unread,
                            _ => Why::NoRig,
                        },
                    },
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

/// Where each of ours stands today, as Harvest would work them.
fn harvest_standings(men: &[Man], refine: bool) -> Option<Vec<crate::mcp::auto_harvest::Man>> {
    crate::mcp::auto_harvest::standings(&men.iter().map(|m| (m.id.clone(), refine && m.caps.refines)).collect::<Vec<_>>())
}

/// Harvest's next steps, in the order it takes them: `now` are open already,
/// `in_hour` what an hour gets through, by hashing or by Harvest's signature
/// limit, whichever is less.
fn steps_next(at: &[crate::mcp::auto_harvest::Man], ore_buffer: u64) -> Value {
    let mine: Vec<_> = at.iter().filter(|m| !order_players::off("harvest", &m.player)).cloned().collect();
    let p = crate::mcp::auto_harvest::plan(&mine, ore_buffer, |_| true);
    let rows: Vec<Value> = p.prove.iter().chain(&p.switch_on).take(NEXT_ROWS).map(|x| json!({ "what": x.kind.as_str().to_ascii_lowercase(), "who": x.player, "struct": x.rig })).collect();
    let an_hour = crate::hasher::tuner::engine_rate().map(|r| (r * 3600.0 / crate::hasher::work::PRODUCTION_WORK as f64) as usize);
    // Every step past the ones already open needs a signature of Harvest's own.
    let limit = crate::mcp::orders::mandates().get("auto_harvest").and_then(|m| m.max_tx_per_hour);
    let most = limit.map_or(usize::MAX, |l| p.prove.len().saturating_add(l as usize)).min(p.steps_left);
    json!({ "rows": rows, "n": p.steps_left, "now": p.prove.len(), "in_hour": an_hour.map(|n| n.min(most)) })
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

/// Every one of ours at Build's own level.
async fn forecasts() -> Option<(Vec<Forecast>, u64)> {
    let target = crate::mcp::auto_build::get().complete_difficulty;
    let owners: Vec<String> = crate::mcp::virtual_players::collect_targets(false).into_iter().map(|(p, _, _)| p.as_str().to_string()).collect();
    let now = crate::mirror::forecast_now(None, Some(&owners), &Options { target, ..Default::default() }).await?;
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
            let at = harvest_standings(&men, cfg.refine).ok_or("The galaxy is not read yet. Try again in a moment.")?;
            next = steps_next(&at, cfg.ore_buffer);
            let at: HashMap<String, _> = at.into_iter().map(|m| (m.player.clone(), m)).collect();
            Some(harvest_out(&men, &at, cfg.ore_buffer))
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
/// every day's steps earned.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pace {
    /// Ore an hour, and refines an hour if it refined (one ore each, 1 g).
    pub mines: f64,
    pub refines: f64,
}

/// Every owner's pace: one ore every three days with an extractor standing, one
/// refine every six with a refinery. A mined-out planet still counts, because
/// its next one is an explore away. Pure.
pub fn paces(standings: &[crate::mcp::auto_harvest::Man], dark: impl Fn(&str) -> bool) -> HashMap<String, Pace> {
    use crate::hasher::work::{DEFAULT_MINE_STEPS, DEFAULT_REFINE_STEPS};
    let an_hour = |steps: u32| 1.0 / (24.0 * steps as f64);
    standings
        .iter()
        .filter(|m| !dark(&m.player))
        .map(|m| {
            let has = |r: &Option<String>, steps| if r.is_some() { an_hour(steps) } else { 0.0 };
            (m.player.clone(), Pace { mines: has(&m.rigs.miner, DEFAULT_MINE_STEPS), refines: has(&m.rigs.refinery, DEFAULT_REFINE_STEPS) })
        })
        .filter(|(_, p)| p.mines + p.refines > 0.0)
        .collect()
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
    let secs = crate::chain_clock::block_secs();
    tokio::task::spawn_blocking(move || {
        let men = men();
        let dark: HashSet<&str> = men.iter().filter(|m| m.dark == Some(true)).map(|m| m.id.as_str()).collect();
        let at = harvest_standings(&men, true).ok_or("The galaxy is not read yet. Try again in a moment.")?;
        let pace = paces(&at, |p| dark.contains(p));
        let day = crate::mcp::telemetry::read_conn().and_then(|c| day_on(&c, now_millis() - HOURS as f64 * HOUR_MS)).ok();
        let r2 = |x: f64| (x * 100_000.0).round() / 100_000.0;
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
            // Each proof is one step: a mine or a refine is a whole run of them.
            "landed": day.as_ref().map(|d| {
                use crate::hasher::work::{DEFAULT_MINE_STEPS, DEFAULT_REFINE_STEPS};
                json!({ "mines": d.mines as f64 / f64::from(DEFAULT_MINE_STEPS), "refines": d.refines as f64 / f64::from(DEFAULT_REFINE_STEPS) })
            }),
            "players": players,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── What the proofs come to ──────────────────────────────────────────────────

/// Builds that can be proven in each of the next 24 hours. Pure.
pub fn builds_ahead(forecasts: &[Forecast], tip: u64, hour_blocks: f64) -> [u64; HOURS] {
    let mut out = [0; HOURS];
    for f in forecasts.iter().filter(|f| f.kind == Kind::Build && matches!(f.status, Status::Ready | Status::Waiting)) {
        let Some(ready) = f.ready_height else { continue };
        if let Some(slot) = out.get_mut(((ready.max(tip) - tip) as f64 / hour_blocks) as usize) {
            *slot += 1;
        }
    }
    out
}

/// `rate_hps` is the whole engine, `proof_hps` one proof's share of it.
/// `{rate_hps, proof_hps, workers, aims: {build, start}, first, paused, block_secs, day:
/// {mine, refine: [done, open, to do], unread, needs_secs, hash_secs,
/// sign_secs, secs_left},
/// step_hashes, builds: [24], last_hour: {kind: {n, secs}}}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_proof_outlook() -> Result<Value, String> {
    let (f, tip) = forecasts().await.ok_or("The galaxy is not read yet. Try again in a moment.")?;
    let last_hour = tokio::task::spawn_blocking(|| last_hour(&crate::mcp::telemetry::read_conn()?, now_millis() - HOUR_MS)).await.map_err(|e| e.to_string())?;
    Ok(json!({
        "rate_hps": crate::hasher::tuner::engine_rate(),
        "proof_hps": crate::hasher::tuner::measured_rate(),
        "workers": crate::hasher::max_concurrent(),
        "aims": { "build": crate::mcp::auto_build::get().complete_difficulty, "start": crate::hasher::difficulty_start() },
        "first": crate::hasher::pause::first(),
        "paused": crate::hasher::pause::paused(),
        "block_secs": crate::chain_clock::block_secs(),
        "day": crate::mcp::auto_harvest::today_now(),
        "step_hashes": crate::hasher::work::PRODUCTION_WORK,
        "builds": builds_ahead(&f, tip, crate::chain_clock::blocks_in(3600.0).max(1.0)),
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
    fn harvest_leaves_out_only_who_has_nothing_to_earn() {
        use crate::mcp::production::{today, Page, Rigs, Standing};
        let _l = order_book::test_lock();
        order_players::test_off("1-7206", &["harvest"]);
        let mut men: Vec<Man> = (7201..=7208).map(|n| man(&format!("1-{n}"))).collect();
        men[3].dark = Some(true);
        let rigs = || Rigs { miner: Some("5-1".into()), refinery: Some("5-2".into()), buried: Some(3), stored: Some(0), raided: false, refines: true, ..Default::default() };
        let fresh = || Some(Page { day: today(), ..Default::default() });
        let done = Some(Page { day: today(), mine: Standing { solved_day: Some(today()), ..Default::default() }, ..Default::default() });
        let at: HashMap<String, crate::mcp::auto_harvest::Man> = [
            ("1-7201", rigs(), fresh()),
            // Today's step is in, and there is nothing to refine: not a fault.
            ("1-7202", rigs(), done),
            ("1-7203", Rigs { raided: true, ..rigs() }, fresh()),
            ("1-7204", rigs(), fresh()),
            ("1-7205", Rigs { buried: Some(0), ..rigs() }, fresh()),
            ("1-7206", rigs(), fresh()),
            ("1-7207", Rigs { refines: true, ..Default::default() }, None),
            ("1-7208", rigs(), None),
        ]
        .into_iter()
        .map(|(p, rigs, page)| (p.to_string(), crate::mcp::auto_harvest::Man { player: p.into(), rigs, page }))
        .collect();
        let out = harvest_out(&men, &at, 2);
        let got: Vec<(&str, Why)> = out.iter().map(|(p, w)| (p.as_str(), *w)).collect();
        assert_eq!(
            got,
            [("1-7203", Why::UnderRaid), ("1-7204", Why::Dark), ("1-7205", Why::MinedOut), ("1-7206", Why::Off), ("1-7207", Why::NoRig), ("1-7208", Why::Unread)]
        );
        let all: Vec<_> = at.values().cloned().collect();
        let paces = paces(&all, |p| p == "1-7204");
        assert!((paces["1-7205"].mines - 1.0 / 72.0).abs() < 1e-12, "the next planet is an explore away");
        assert_eq!(paces["1-7201"].refines * 2.0, paces["1-7201"].mines);
        assert!(!paces.contains_key("1-7204") && !paces.contains_key("1-7207"));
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
    fn a_build_falls_in_the_hour_it_opens() {
        let fs = vec![f(Kind::Build, "1-1", Status::Ready, 10, &[]), f(Kind::Build, "1-1", Status::Waiting, 2_500, &[]), f(Kind::Mine, "1-2", Status::Ready, 10, &[])];
        let a = builds_ahead(&fs, 1_000, 1_000.0);
        assert_eq!((a[0], a[1], a.iter().sum::<u64>()), (1, 1, 2));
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
