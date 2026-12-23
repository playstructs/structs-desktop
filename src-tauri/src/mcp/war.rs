//! Phase 5 War (DESIGN §2 Standings, §5c Raid Ticket, §8b–§8d; CODEMAP §1.9,
//! N1, N9, D4): the Board prices table, Targets, and the `raid`,
//! `raid_bulk`, `posture` and `raid_call_off` Ticket acts.
//!
//! * **Prices** (`mcp_board_prices`): ore → α is the chain's (one refine burns
//!   one ore and mints 1 α); a struct type has no chain α price (building
//!   costs charge, power and a proof), so its row is the operator's price or
//!   a named gap. Charge has no α price.
//! * **Targets** (`mcp_war_targets`): Raid's last scored board, Protected and
//!   vetoed players removed (counted, never named), each row with its window
//!   by kind, the Picked gate in DESIGN's words, standing and reach. Odds,
//!   Expected ore, Loss and Net come from SimRaid runs in the window: the
//!   caller passes them back as `sims` and the rows carry them; otherwise the
//!   fields are absent and `gaps` names why.
//! * **Raid Ticket**: one raider to one planet (`raid`) or one fleet per planet
//!   (`raid_bulk`). The Ticket signs the move; the expedition (auto_raid's own
//!   supervise) signs the siege shots and the proof, so a manual raid counts
//!   against Raid's cap (N9) and is held with Raid.
//! * **Posture**: Effect rows from auto_raid's own gates and scoring, re-run
//!   under the new settings over the last scan's board.
//!
//! Numbers the app cannot compute are named in `gaps`, never invented.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::{LazyLock, RwLock};

use crate::hasher::types::now_millis;
use crate::mcp::auto_raid::{self, AutoRaidConfig, Candidate, RaidPosture};
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::feed::{self, FeedLine, Ref};
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::ticket::fmt_block;
use crate::mcp::ticket_acts::group;

/// The acts this module previews and signs.
pub const ACTS: &[&str] = &["raid", "raid_bulk", "posture", "raid_call_off"];

pub fn handles(act: &str) -> bool {
    ACTS.contains(&act)
}

const MINUS: char = '\u{2212}';

fn block_secs() -> f64 {
    crate::chain_clock::block_secs()
}

fn tip() -> u64 {
    let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
}

fn s(args: &Value, keys: &[&str]) -> String {
    keys.iter()
        .find_map(|k| args.get(*k).and_then(|v| v.as_str()).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()))
        .unwrap_or_default()
}

fn list(args: &Value, keys: &[&str]) -> Vec<String> {
    keys.iter()
        .find_map(|k| args.get(*k).and_then(|v| v.as_array()))
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|t| t.trim().to_string())).filter(|t| !t.is_empty()).collect())
        .unwrap_or_default()
}

fn eff(label: &str, value: impl Into<String>) -> Value {
    json!({ "label": label, "value": value.into() })
}

fn eff_warn(label: &str, value: impl Into<String>) -> Value {
    json!({ "label": label, "value": value.into(), "warn": true })
}

fn gap(key: &str, why: impl Into<String>) -> Value {
    json!({ "key": key, "why": why.into() })
}

/// `2340.4` → `2,340`; `-120` → `−120` (a real minus).
pub fn whole(x: f64) -> String {
    let r = x.round();
    if r < 0.0 {
        format!("{MINUS}{}", group((-r) as u64))
    } else {
        group(r as u64)
    }
}

/// Whole Alpha (grams) as a gram reading with a real minus: `2220` →
/// `2.22kg`, `-120` → `−120g`. Pure.
pub fn alpha_words(x: f64) -> String {
    let a = crate::mcp::tools::format::format_alpha_whole(x.abs());
    if x < 0.0 && a != "0g" { format!("{MINUS}{a}") } else { a }
}

/// A wait in time per §8c: under 60 s whole seconds, from 60 s minutes to
/// the half; a range `~A–B s` while B < 120 s, else `~A–B min`. Pure.
pub fn span_words(a_blocks: u64, b_blocks: u64, secs_per_block: f64) -> String {
    let a = a_blocks as f64 * secs_per_block;
    let b = b_blocks as f64 * secs_per_block;
    let mins = |t: f64| {
        let h = (t / 30.0).round() / 2.0;
        if h.fract() == 0.0 { format!("{}", h as u64) } else { format!("{h:.1}") }
    };
    if a_blocks == b_blocks {
        return if a < 60.0 { format!("~{} s", a.round() as u64) } else { format!("~{} min", mins(a)) };
    }
    if b < 120.0 {
        format!("~{}–{} s", a.round() as u64, b.round() as u64)
    } else if mins(a) == mins(b) {
        format!("~{} min", mins(a))
    } else {
        format!("~{}–{} min", mins(a), mins(b))
    }
}

/// `6.2 MH/s`. Pure.
pub fn rate_words(hps: f64) -> String {
    if hps >= 1e9 {
        format!("{:.1} GH/s", hps / 1e9)
    } else if hps >= 1e6 {
        format!("{:.1} MH/s", hps / 1e6)
    } else if hps >= 1e3 {
        format!("{:.1} kH/s", hps / 1e3)
    } else {
        format!("{hps:.0} H/s")
    }
}

/// The raid proof's done range: the first heights where the lottery is 5 %
/// and 95 % through, the clock started at `clock_start`, counted from
/// `from`. SimRaid's `doneRange`, on the chain's integer difficulty
/// (`mirror::rules::difficulty`). Pure.
pub fn done_range(shield: u64, clock_start: u64, from: u64, hash_rate: f64, secs_per_block: f64) -> Option<(u64, u64)> {
    if shield == 0 || clock_start == 0 || hash_rate <= 0.0 {
        return None;
    }
    let per = hash_rate * secs_per_block;
    let from = from.max(clock_start + 1);
    let mut miss = 1.0f64;
    let mut lo = None;
    for h in from..=from + 4 * shield + 64 {
        let d = crate::mirror::rules::difficulty(h - clock_start, shield) as f64;
        miss *= 1.0 - (1.0 - (-per * 16f64.powf(-d)).exp());
        if lo.is_none() && 1.0 - miss >= 0.05 {
            lo = Some(h);
        }
        if 1.0 - miss >= 0.95 {
            return lo.map(|l| (l, h));
        }
    }
    None
}

// ── Prices (D4) ──────────────────────────────────────────────────────────────

const PRICES_FILE: &str = "board_prices.json";

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SetPrice {
    pub alpha: f64,
    pub at_ms: f64,
    pub actor: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct PricesFile {
    /// `struct:<type id>` → the operator's price.
    pub set: BTreeMap<String, SetPrice>,
}

static PRICES: LazyLock<RwLock<PricesFile>> =
    LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config::<PricesFile>(PRICES_FILE)));

/// The chain's ore → α: `StructCache.OreRefine` decrements stored ore by 1 and
/// `DepositRefinedAlpha` mints 1,000,000 ualpha (= 1 α).
pub const ORE_ALPHA: f64 = 1.0;
const ORE_SOURCE: &str = "chain · one refine turns 1 ore into 1g of Alpha";
const STRUCT_GAP: &str = "no chain price: a build costs charge, power and a proof, no Alpha";
const CHARGE_GAP: &str = "no Alpha price: charge refills one a block";

/// The table's rows. Pure: `types` = `(type id, name)`.
pub fn price_rows(types: &[(u64, String)], set: &PricesFile, now: f64) -> Vec<Value> {
    let mut rows = vec![json!({ "item": "ore", "name": "Ore", "alpha": ORE_ALPHA, "source": ORE_SOURCE, "at_ms": now })];
    let mut types = types.to_vec();
    types.sort_by_key(|(id, _)| *id);
    for (id, name) in types {
        let item = format!("struct:{id}");
        match set.set.get(&item) {
            Some(p) => rows.push(json!({ "item": item, "type_id": id, "name": name, "alpha": p.alpha, "source": format!("set by {}", p.actor), "at_ms": p.at_ms })),
            None => rows.push(json!({ "item": item, "type_id": id, "name": name, "alpha": Value::Null, "source": Value::Null, "at_ms": Value::Null, "gap": STRUCT_GAP })),
        }
    }
    rows.push(json!({ "item": "charge", "name": "Charge", "alpha": Value::Null, "source": Value::Null, "at_ms": Value::Null, "gap": CHARGE_GAP }));
    rows
}

fn catalogue() -> Vec<(u64, String)> {
    let gs = crate::game_state::GAME_STATE.read().unwrap_or_else(|e| e.into_inner());
    gs.struct_types.values().map(|t| (t.id, t.name.clone())).collect()
}

pub fn prices_now() -> Vec<Value> {
    let set = PRICES.read().map(|p| p.clone()).unwrap_or_default();
    price_rows(&catalogue(), &set, now_millis())
}

/// Normalise `Starfighter` / `struct:3` / `3` to `struct:<id>`.
fn price_item(item: &str, types: &[(u64, String)]) -> Option<String> {
    let t = item.trim();
    let digits = t.trim_start_matches("struct:").trim_start_matches("type:").trim();
    if let Ok(id) = digits.parse::<u64>() {
        return types.iter().any(|(i, _)| *i == id).then(|| format!("struct:{id}"));
    }
    types.iter().find(|(_, n)| n.eq_ignore_ascii_case(t)).map(|(id, _)| format!("struct:{id}"))
}

/// `mcp_board_prices()` → `{rows:[{item, name, alpha, source, at_ms, type_id?, gap?}]}`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_board_prices() -> Result<Value, String> {
    Ok(json!({ "rows": prices_now() }))
}

/// `mcp_board_prices_set({item, alpha})`: the operator's price for a struct
/// type (`alpha: null` clears it). Ore and charge are not settable.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_board_prices_set(
    window: tauri::WebviewWindow,
    item: String,
    alpha: Option<f64>,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    board_prices_set_impl(item, alpha)
}

/// `mcp_board_prices_set` past its window gate: the web board's route, where the
/// bearer token is the operator.
pub(crate) fn board_prices_set_impl(
    item: String,
    alpha: Option<f64>,
) -> Result<Value, String> {
    let types = catalogue();
    let key = price_item(&item, &types).ok_or_else(|| format!("'{item}' is not a struct type (ore and charge have no settable price)"))?;
    if let Some(a) = alpha {
        if !a.is_finite() || a < 0.0 {
            return Err("a price is 0g or more".into());
        }
    }
    let actor = feed::acting_actor().as_str().to_string();
    {
        let mut p = PRICES.write().unwrap_or_else(|e| e.into_inner());
        match alpha {
            Some(a) => {
                p.set.insert(key.clone(), SetPrice { alpha: a, at_ms: now_millis(), actor });
            }
            None => {
                p.set.remove(&key);
            }
        }
        crate::mcp::config_store::save_config(PRICES_FILE, &*p);
    }
    Ok(json!({ "rows": prices_now() }))
}

// ── Windows and gates (pure) ─────────────────────────────────────────────────

/// A target's window, by kind (§8c Targets, §8d 2, 17, 30).
#[derive(Clone, Debug, PartialEq)]
pub struct Window {
    /// `destroyed` · `cmd_offline` · `fleet_away` · `absent` · `siege`.
    pub kind: &'static str,
    pub open: bool,
    /// Targets' words: `open · Command Ship offline`, `open · fleet away · one
    /// move shuts it`, `destroyed · until rebuilt`, `shut · siege`.
    pub words: String,
    /// What it costs the owner to shut it: higher sorts first at equal Net.
    pub cost_rank: u8,
}

/// From auto_raid's vulnerability reasons (`evaluate`). Pure.
pub fn window_of(vulnerable: bool, reason: &str) -> Window {
    let w = |kind, open, words: &str, cost_rank| Window { kind, open, words: words.into(), cost_rank };
    if !vulnerable {
        return w("siege", false, "shut · siege", 0);
    }
    if reason.contains("Command Ship destroyed") {
        w("destroyed", true, "destroyed · until rebuilt", 4)
    } else if reason.contains("Command Ship offline") {
        w("cmd_offline", true, "open · Command Ship offline", 3)
    } else if reason.contains("fleet off-station") {
        w("fleet_away", true, "open · fleet away · one move shuts it", 2)
    } else {
        w("absent", true, "open · no Command Ship", 1)
    }
}

/// A window kind's cost to its owner to shut (higher sorts first). Pure.
pub fn kind_rank(kind: &str) -> u8 {
    match kind {
        "destroyed" => 4,
        "cmd_offline" => 3,
        "fleet_away" => 2,
        "absent" => 1,
        _ => 0,
    }
}

/// auto_raid's gate sentence in DESIGN's words (`ore 310 · min 1,000`). Pure.
pub fn gate_words(reason: &str) -> String {
    let r = reason.trim();
    let nums: Vec<f64> = r
        .split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .filter_map(|t| t.parse::<f64>().ok())
        .collect();
    if r.starts_with("vetoed") {
        "Protected".into()
    } else if r.starts_with("ore ") && nums.len() >= 2 {
        format!("ore {} · min {}", whole(nums[0]), whole(nums[1]))
    } else if r.starts_with("resting") {
        format!("resting · {} h left", nums.get(1).map(|h| whole(*h)).unwrap_or_default())
    } else if r.starts_with("fleet ") && r.contains("already raiding") {
        format!("visited · {}", r.split_whitespace().nth(1).unwrap_or(""))
    } else if r.starts_with("shields up") {
        "shut · Cautious never sieges".into()
    } else if r.starts_with("target cooldown") {
        format!("cooldown · {} min left", nums.first().map(|m| whole(*m)).unwrap_or_default())
    } else if r.starts_with("our own raid") {
        "our raid under way".into()
    } else if r.starts_with("raid history unavailable") {
        "raid history unread".into()
    } else if r.starts_with("no planet") {
        "no planet".into()
    } else {
        r.to_string()
    }
}

/// `score 38 · min 40`. Pure.
pub fn score_words(score: f64, min: f64) -> String {
    format!("score {} · min {}", whole(score), whole(min))
}

// ── Targets ──────────────────────────────────────────────────────────────────

/// SimRaid's result for one planet, as the window passes it back.
fn sim_fields(sim: Option<&Value>) -> (Option<f64>, Option<f64>, Option<f64>, Option<Value>) {
    let Some(v) = sim else { return (None, None, None, None) };
    let n = |k: &str| v.get(k).and_then(|x| x.as_f64());
    let loss = n("loss_alpha").or_else(|| {
        let ls = v.get("losses")?.as_array()?;
        let att: Vec<&Value> = ls.iter().filter(|l| l["side"].as_str().unwrap_or("attacker") == "attacker").collect();
        if att.is_empty() {
            return Some(0.0);
        }
        att.iter().map(|l| l.get("alpha").and_then(|a| a.as_f64())).sum::<Option<f64>>().map(|a| -a.abs())
    });
    let odds = match (v.get("lands_first").and_then(|x| x.as_u64()), v.get("of").and_then(|x| x.as_u64())) {
        (Some(n), Some(of)) => Some(json!({ "lands_first": n, "of": of })),
        _ => None,
    };
    (n("net_alpha"), n("expected_ore"), loss, odds)
}

/// Facts per row beyond the candidate (read by the caller, pure here).
pub struct RowCtx<'a> {
    pub cfg: &'a AutoRaidConfig,
    pub rival: &'a dyn Fn(&str) -> bool,
    pub priority: &'a dyn Fn(&str) -> bool,
    pub protected: &'a dyn Fn(&str) -> bool,
    /// Our raiders that reach this ambit (`None` = unread).
    pub reach: &'a dyn Fn(&str) -> Option<usize>,
    pub raiders: usize,
    pub open_block: &'a dyn Fn(&str) -> Option<u64>,
    pub height: u64,
    pub now_ms: f64,
    pub sims: Option<&'a Value>,
}

/// One Targets row, or `None` when the candidate is never a target
/// (Protected, own team, an ally: vetoed). Pure.
pub fn target_row(c: &Candidate, x: &RowCtx) -> Option<Value> {
    if c.blocked_by.as_deref().is_some_and(|b| b.starts_with("vetoed")) || (x.protected)(c.player_id.as_str()) {
        return None;
    }
    let rival = (x.rival)(c.player_id.as_str());
    let standing = if rival {
        Some("rival")
    } else if (x.priority)(&c.guild_id) {
        Some("priority")
    } else {
        None
    };
    let w = window_of(c.vulnerable, &c.vulnerability_reason);
    let mut window = json!({ "kind": w.kind, "open": w.open, "words": w.words });
    if w.open {
        if let Some(b) = (x.open_block)(&c.planet_id).filter(|b| *b > 0 && *b <= x.height) {
            let blocks = x.height - b;
            window["since_block"] = json!(b);
            window["blocks"] = json!(blocks);
            window["open_ms"] = json!(x.now_ms - crate::chain_clock::ms_since(b, x.height));
        }
    }
    let (picked, blocked_by) = match &c.blocked_by {
        Some(b) => (false, Some(gate_words(b))),
        None if c.score < x.cfg.min_score => (false, Some(score_words(c.score, x.cfg.min_score))),
        None => (true, None),
    };
    let reach = if c.command_ambit.is_empty() {
        json!({ "ambit": Value::Null, "raiders": Value::Null, "of": x.raiders })
    } else {
        json!({ "ambit": c.command_ambit, "raiders": (x.reach)(&c.command_ambit), "of": x.raiders })
    };
    let mut row = json!({
        "player": c.player_id.as_str(),
        "name": c.name,
        "planet": c.planet_id,
        "guild": c.guild_id,
        "standing": standing,
        "stored_ore": c.stored_ore,
        "shield": c.planetary_shield,
        "defenders": c.defenders_on_cmd,
        "score": (c.score * 10.0).round() / 10.0,
        "window": window,
        "gate": { "picked": picked, "blocked_by": blocked_by },
        "reach": reach,
        "sim_seed": crate::mcp::spectator::sim_seed(&c.planet_id, (x.open_block)(&c.planet_id).unwrap_or(0)),
    });
    if c.hunted {
        row["patrol"] = json!(true);
    }
    if c.replicant {
        row["replicant"] = json!(true);
    }
    let (net, expected, loss, odds) = sim_fields(x.sims.and_then(|m| m.get(&c.planet_id)));
    if let Some(v) = net {
        row["net_alpha"] = json!(v.round());
    }
    if let Some(v) = expected {
        row["expected_ore"] = json!(v.round());
    }
    if let Some(v) = loss {
        row["loss_alpha"] = json!(v.round());
    }
    if let Some(o) = odds {
        row["odds"] = o;
    }
    Some(row)
}

fn f(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}

/// Sort rows. `net` (default): Net, else Expected ore, else stored ore; ties
/// by the window that costs its owner most to shut. Pure.
pub fn sort_rows(rows: &mut [Value], sort: &str) {
    let (key, desc) = match sort.strip_prefix('-') {
        Some(k) => (k, false),
        None => (sort, true),
    };
    let cost = |r: &Value| kind_rank(r["window"]["kind"].as_str().unwrap_or(""));
    let value = |r: &Value| -> f64 {
        match key {
            "ore" => f(r, "stored_ore").unwrap_or(0.0),
            "score" => f(r, "score").unwrap_or(0.0),
            "expected" => f(r, "expected_ore").unwrap_or(f64::MIN),
            "loss" => f(r, "loss_alpha").unwrap_or(f64::MIN),
            "shield" => f(r, "shield").unwrap_or(0.0),
            _ => f(r, "net_alpha").or_else(|| f(r, "expected_ore")).unwrap_or_else(|| f(r, "stored_ore").unwrap_or(0.0)),
        }
    };
    rows.sort_by(|a, b| {
        let (x, y) = if desc { (value(b), value(a)) } else { (value(a), value(b)) };
        x.partial_cmp(&y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(cost(b).cmp(&cost(a)))
            .then(a["planet"].as_str().cmp(&b["planet"].as_str()))
    });
}

/// Keep a row? `filter` is a word (`rivals`, `open`, `picked`, `patrol`,
/// `all`), free text, or `{guild?, standing?, window?, picked?, q?}`. Pure.
pub fn keep_row(r: &Value, filter: &Value) -> bool {
    let text = |q: &str| {
        let q = q.to_lowercase();
        ["name", "player", "planet", "guild"].iter().any(|k| r[*k].as_str().unwrap_or("").to_lowercase().contains(&q))
    };
    match filter {
        Value::Null => true,
        Value::String(w) => match w.trim().to_lowercase().as_str() {
            "" | "all" | "raidable" => true,
            "rivals" | "rival" => r["standing"] == "rival",
            "priority" => r["standing"] == "priority",
            "open" | "window open" => r["window"]["open"] == true,
            "picked" => r["gate"]["picked"] == true,
            "patrol" => r["patrol"] == true,
            q => text(q),
        },
        Value::Object(m) => {
            m.get("guild").is_none_or(|g| g.as_str().is_some_and(|id| r["guild"] == id))
                && m.get("standing").and_then(|v| v.as_str()).is_none_or(|s| r["standing"] == s)
                && m.get("window").and_then(|v| v.as_str()).is_none_or(|k| r["window"]["kind"] == k || (k == "open" && r["window"]["open"] == true))
                && m.get("picked").and_then(|v| v.as_bool()).is_none_or(|p| r["gate"]["picked"] == p)
                && m.get("q").and_then(|v| v.as_str()).is_none_or(text)
        }
        _ => true,
    }
}

/// Our raiders' hulls (fleet structs online, with a weapon), from the
/// perception snapshot. `None` before the snapshot is ready.
fn raider_hulls_all() -> Option<Vec<(String, Vec<crate::mcp::readiness::Hull>)>> {
    use crate::mcp::perception::status;
    let raiders: Vec<String> = {
        let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
        reg.players
            .iter()
            .filter(|p| crate::mcp::profile::for_player(p.profile.as_deref(), Some(p.role)).capabilities.raids)
            .filter_map(|p| p.player_id.clone())
            .filter(|p| !crate::mcp::order_players::off("raid", p))
            .collect()
    };
    let gs = crate::game_state::GAME_STATE.read().unwrap_or_else(|e| e.into_inner());
    crate::mcp::perception::with_snapshot(|snap| {
        let mut by: BTreeMap<String, Vec<crate::mcp::readiness::Hull>> = raiders.iter().map(|r| (r.clone(), Vec::new())).collect();
        for (sid, row) in &snap.structs {
            let Some(list) = by.get_mut(&row.owner) else { continue };
            if row.location_type != "fleet" {
                continue;
            }
            let st = snap.struct_status(sid);
            if st & status::ONLINE == 0 || st & status::DESTROYED != 0 {
                continue;
            }
            let Some(t) = gs.struct_types.get(&row.type_id) else { continue };
            let stands = crate::mcp::tools::format::ambit_bit(&row.operating_ambit);
            if let Some(h) = crate::mcp::readiness::Hull::from_type(sid.clone(), stands, t) {
                list.push(h);
            }
        }
        by.into_iter().collect()
    })
}

/// Raiders with a viable shot (counter-immune or cross-ambit) into `ambit`:
/// the same test `auto_raid::dispatch` applies. Pure.
pub fn reaching(hulls: &[(String, Vec<crate::mcp::readiness::Hull>)], ambit: &str) -> usize {
    let bit = crate::mcp::tools::format::ambit_bit(ambit);
    if bit == 0 {
        return 0;
    }
    hulls.iter().filter(|(_, hs)| hs.iter().any(|h| h.posture_against(bit).is_viable())).count()
}

/// `mcp_war_targets({sort?, filter?, page?, page_size?, sims?})` →
/// `{rows, total, page, page_size, pages, counts, protected_not_listed,
/// rivals_first, at_block, scanned_at_ms?, gaps}`.
#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_war_targets(sort: Option<String>, filter: Option<Value>, page: Option<usize>, page_size: Option<usize>, sims: Option<Value>) -> Result<Value, String> {
    let cfg = auto_raid::get();
    let board = auto_raid::target_board();
    let lists = crate::mcp::combat_lists::get();
    let now = now_millis();
    let rival = |p: &str| crate::mcp::combat_lists::is_rival(p);
    let priority = |g: &str| !g.is_empty() && lists.priority_guilds.iter().any(|x| x.guild_id == g);
    let protected = |p: &str| lists.protected_players.iter().any(|x| x == p);
    let hulls = raider_hulls_all();
    let raiders = hulls.as_ref().map(|h| h.len()).unwrap_or(0);
    let reach = |a: &str| hulls.as_ref().map(|h| reaching(h, a));
    let open_block = |pl: &str| crate::mcp::perception::with_snapshot(|s| s.planet_attr(pl, "blockStartRaid")).flatten();
    let height = tip();
    let x = RowCtx {
        cfg: &cfg,
        rival: &rival,
        priority: &priority,
        protected: &protected,
        reach: &reach,
        raiders,
        open_block: &open_block,
        height,
        now_ms: now,
        sims: sims.as_ref(),
    };
    let protected_n = board
        .iter()
        .filter(|c| protected(c.player_id.as_str()))
        .map(|c| c.player_id.as_str().to_string())
        .collect::<std::collections::BTreeSet<_>>()
        .len();
    let all: Vec<Value> = board.iter().filter_map(|c| target_row(c, &x)).collect();
    let counts = json!({
        "raidable": all.len(),
        "picked": all.iter().filter(|r| r["gate"]["picked"] == true).count(),
        "window_open": all.iter().filter(|r| r["window"]["open"] == true).count(),
        "rivals": all.iter().filter(|r| r["standing"] == "rival").count(),
    });
    let filter = filter.unwrap_or(Value::Null);
    let mut rows: Vec<Value> = all.into_iter().filter(|r| keep_row(r, &filter)).collect();
    sort_rows(&mut rows, sort.as_deref().unwrap_or("net"));
    let total = rows.len();
    let size = page_size.unwrap_or(50).clamp(1, 500);
    let pages = total.div_ceil(size).max(1);
    let page = page.unwrap_or(0).min(pages - 1);
    let rows: Vec<Value> = rows.into_iter().skip(page * size).take(size).collect();

    let mut gaps = Vec::new();
    if board.is_empty() {
        gaps.push(gap("targets", if cfg.enabled { "Raid has not scored a scan yet" } else { "Targets are Raid's scan: Raid is off" }));
    }
    if sims.is_none() {
        gaps.push(gap("odds", "lands first n of 20, Expected ore, Loss and Net come from SimRaid runs (pass them back as sims)"));
    }
    if hulls.is_none() {
        gaps.push(gap("reach", "the galaxy snapshot is not loaded yet"));
    }
    let funnel = auto_raid::last_funnel();
    let mut out = json!({
        "rows": rows,
        "total": total,
        "page": page,
        "page_size": size,
        "pages": pages,
        "sort": sort.unwrap_or_else(|| "net".into()),
        "counts": counts,
        "protected_not_listed": protected_n,
        "rivals_first": cfg.rivals_first,
        "min_score": cfg.min_score,
        "min_ore": cfg.min_ore,
        "at_block": height,
        "scanned_at_ms": funnel.get("at_ms").cloned().unwrap_or(Value::Null),
        "sim_seed_rule": "‹planet›@‹block_start_raid›",
        "gaps": gaps,
    });
    crate::mcp::planet_names::annotate(&mut out); // `planet_name` beside each target's `planet_id`
    Ok(out)
}

// ── The Raid Ticket (pure plan) ──────────────────────────────────────────────

/// The target, as the Ticket reads it.
#[derive(Clone, Debug, Default)]
pub struct TargetFacts {
    pub planet: String,
    pub owner: String,
    pub owner_name: String,
    /// `Protected`, `our own`, `ally`: never a target.
    pub veto: Option<String>,
    pub stored_ore: f64,
    pub shield: u64,
    pub block_start_raid: u64,
    pub vulnerable: bool,
    pub reason: String,
    pub cmd: Option<String>,
    pub cmd_ambit: String,
    pub cmd_hp: Option<u64>,
    /// The attack reduction a shot at the Command Ship loses.
    pub cmd_reduction: u64,
    pub owner_charge: Option<u64>,
    /// Charge the owner's Activate takes (the Command Ship's type).
    pub activate_need: u64,
    pub occupied_by: Option<String>,
    pub our_raid_here: bool,
    pub hunted: bool,
}

/// The shot the raider would open a siege with.
#[derive(Clone, Debug, PartialEq)]
pub struct Shot {
    pub struct_id: String,
    pub type_name: String,
    /// Damage that always lands (guaranteed shots × damage), when certain.
    pub per_hit: Option<u64>,
    pub charge: u64,
    pub armour_piercing: bool,
}

/// The raider, as the Ticket reads it.
#[derive(Clone, Debug, Default)]
pub struct RaiderFacts {
    pub id: String,
    pub name: String,
    pub is_raider: bool,
    /// On a raid now (its target planet).
    pub busy_at: Option<String>,
    pub fleet: String,
    pub home: String,
    /// Fleet home and on station (`None` = unread).
    pub at_home: Option<bool>,
    /// F11: the planet the fleet is at now (empty = unread).
    pub at: String,
    /// F11: the fleet heads the raid queue at `at` (moving off ends that raid
    /// as retreated, msg_server_fleet_move.go).
    pub heads_raid_at: Option<String>,
    /// Power short by this many mW (`> 0` = dark).
    pub short_mw: Option<f64>,
    pub charge: Option<u64>,
    pub home_ore: Option<f64>,
    /// `None` = hulls unread; `Some(None)` = read, nothing reaches.
    pub shot: Option<Option<Shot>>,
}

/// Context the plan reads.
#[derive(Clone, Debug, Default)]
pub struct PlanCtx {
    pub tip: u64,
    pub in_flight: usize,
    pub max_raids: usize,
    /// Raids the same Ticket sends before this one (bulk).
    pub sent_before: usize,
    pub sieges: bool,
    pub hash_rate: Option<f64>,
    pub secs_per_block: f64,
    /// Raid held by `Hold ▾` (its writes are refused, a manual raid's too).
    pub held: bool,
    pub signer_paused: bool,
}

#[derive(Clone, Debug, Default)]
pub struct RaidPlan {
    pub plan: String,
    pub effect: Vec<Value>,
    /// `(msg, count)`; `count` `None` when it can't be counted (siege hits).
    pub signs: Vec<(&'static str, Option<u64>)>,
    pub refusal: Option<(String, String)>,
    pub gaps: Vec<Value>,
    pub charge: Option<Value>,
    pub window: Option<Window>,
    pub sim_seed: String,
}

/// Signs words: `move 1 · attack 3 · raid proof 1 · 5 signatures`. Pure.
pub fn signs_words(signs: &[(&'static str, Option<u64>)]) -> String {
    let mut rows: Vec<(&'static str, Option<u64>)> = Vec::new();
    for (m, n) in signs {
        match rows.iter_mut().find(|(x, _)| x == m) {
            Some(r) => r.1 = match (r.1, n) { (Some(a), Some(b)) => Some(a + b), _ => None },
            None => rows.push((*m, *n)),
        }
    }
    if rows.is_empty() {
        return "none".into();
    }
    // The order they sign in: the move, the siege's shots, the proof.
    let order = |m: &str| match m {
        "move" => 0,
        "attack" => 1,
        "raid proof" => 2,
        _ => 3,
    };
    rows.sort_by_key(|(m, _)| order(m));
    let mut parts: Vec<String> = rows.iter().map(|(m, n)| match n { Some(n) => format!("{m} {n}"), None => (*m).to_string() }).collect();
    if rows.iter().all(|(_, n)| n.is_some()) {
        let t: u64 = rows.iter().filter_map(|(_, n)| *n).sum();
        parts.push(format!("{t} signature{}", if t == 1 { "" } else { "s" }));
    }
    parts.join(" · ")
}

/// Hits to kill `hp` at `per_hit` minus the target's armour. Pure.
pub fn hits_to_kill(hp: u64, per_hit: u64, reduction: u64, armour_piercing: bool) -> Option<u64> {
    let eff = if armour_piercing { per_hit } else { per_hit.saturating_sub(reduction) };
    (eff > 0 && hp > 0).then(|| hp.div_ceil(eff))
}

/// The Net row and the odds row from one SimRaid result. Pure.
pub fn net_rows(sim: &Value, prize: f64) -> (Vec<Value>, Vec<Value>) {
    let mut rows = Vec::new();
    let mut gaps = Vec::new();
    let (net, expected, _loss, odds) = sim_fields(Some(sim));
    if let Some(o) = &odds {
        rows.push(eff("Odds", format!("lands first in {} of {}", o["lands_first"], o["of"])));
    }
    let of = sim.get("of").and_then(|x| x.as_u64()).unwrap_or(20);
    let lost: Vec<String> = sim
        .get("losses")
        .and_then(|l| l.as_array())
        .map(|ls| {
            ls.iter()
                .filter(|l| l["side"].as_str().unwrap_or("attacker") == "attacker")
                .map(|l| {
                    let n = l["count"].as_u64().unwrap_or(1);
                    let per_run = (n as f64 / l["in"].as_u64().unwrap_or(1).max(1) as f64).round().max(1.0) as u64;
                    let price = l.get("alpha").and_then(|a| a.as_f64()).map(|a| format!(" ({MINUS}{})", crate::mcp::tools::format::format_alpha_whole(a.abs()))).unwrap_or_default();
                    format!("loses {per_run} {} in {} of {of}{price}", l["type"].as_str().unwrap_or("hull"), l["in"].as_u64().unwrap_or(0))
                })
                .collect()
        })
        .unwrap_or_default();
    let mut parts = Vec::new();
    if let Some(e) = expected {
        parts.push(format!("~{} ore expected", whole(e)));
    }
    if prize > 0.0 {
        parts.push(format!("{} if it lands", whole(prize)));
    }
    parts.extend(lost);
    match net {
        Some(n) => {
            let mut v = vec![format!("~{}", alpha_words(n))];
            v.extend(parts);
            let mut row = eff("Net", v.join(" · "));
            // The number itself, so a bulk plan adds Nets without reading words.
            row["alpha"] = json!(n);
            rows.push(row);
        }
        None => {
            if !parts.is_empty() {
                rows.push(eff("Expected ore", parts.join(" · ")));
            }
            let why = sim
                .get("gaps")
                .and_then(|g| g.as_array())
                .and_then(|g| g.iter().find(|x| x["key"] == "net_alpha"))
                .and_then(|x| x["why"].as_str())
                .unwrap_or("a lost hull type has no board price");
            gaps.push(gap("net", why));
        }
    }
    (rows, gaps)
}

/// The Raid Ticket for one raider and one planet. Pure.
pub fn plan_raid(t: &TargetFacts, r: &RaiderFacts, x: &PlanCtx, sim: Option<&Value>) -> RaidPlan {
    let mut p = RaidPlan { sim_seed: crate::mcp::spectator::sim_seed(&t.planet, t.block_start_raid), ..Default::default() };
    let raid = format!("Raid {}", t.planet);
    let refuse = |p: &mut RaidPlan, why: String, code: &str| {
        if p.refusal.is_none() {
            p.refusal = Some((format!("{raid} not sent · {why}"), code.into()));
        }
    };
    let w = window_of(t.vulnerable, &t.reason);
    p.plan = format!("{raid} · {}", r.name);

    // ── Gates (the act's voice) ──
    if let Some(v) = &t.veto {
        refuse(&mut p, v.clone(), "protected");
    }
    if x.held {
        refuse(&mut p, "Order Raid holding".into(), "held");
    }
    if x.signer_paused {
        refuse(&mut p, "signer paused".into(), "paused");
    }
    if !r.is_raider {
        refuse(&mut p, format!("{} is not a raider", r.name), "not_raider");
    }
    if let Some(at) = &r.busy_at {
        refuse(&mut p, format!("{} is raiding {at}", r.name), "busy");
    }
    if let Some(short) = r.short_mw.filter(|s| *s > 0.0) {
        refuse(&mut p, format!("{} dark · needs {}", r.name, crate::mcp::ticket_acts::kw(short)), "dark");
    }
    if let Some(fid) = &t.occupied_by {
        refuse(&mut p, format!("one visitor · fleet {fid} is there"), "occupied");
    }
    if t.our_raid_here {
        refuse(&mut p, "our raid under way".into(), "under_way");
    }
    if !w.open && !x.sieges {
        refuse(&mut p, "shut · Cautious never sieges".into(), "cautious");
    }
    if !t.hunted && !t.cmd_ambit.is_empty() && matches!(r.shot, Some(None)) {
        refuse(&mut p, format!("{} can't reach {}", r.name, t.cmd_ambit), "no_reach");
    }

    // ── Lead ──
    let charge_now = r.charge.map(|c| c.min(5));
    let lead = match (r.short_mw.filter(|s| *s > 0.0), charge_now) {
        (Some(s), _) => format!("{} · dark · needs {}", r.name, crate::mcp::ticket_acts::kw(s)),
        (None, Some(c)) => format!("{} · online · charge {c} of 5", r.name),
        (None, None) => r.name.clone(),
    };
    p.effect.push(eff("Lead", lead));
    p.gaps.push(gap("next", "the app keeps no follow-up raider for a slot"));
    // F11: FleetMove goes from wherever the fleet is (the chain needs only the
    // owner online and a Command Ship present and online), not only from home.
    if r.at_home == Some(false) {
        let from = if r.at.is_empty() { "away".to_string() } else { format!("from {}", r.at) };
        p.effect.push(eff("Leaves", format!("{} moves {from}, not from home", r.fleet)));
        if let Some(at) = &r.heads_raid_at {
            p.effect.push(eff_warn("Ends", format!("its raid on {at} · leaving ends it as retreated")));
        }
    }

    // ── Window ──
    let owner = if t.owner_name.is_empty() { t.owner.clone() } else { t.owner_name.clone() };
    let window_words = match (w.kind, &t.cmd) {
        ("cmd_offline", Some(cmd)) => {
            let mut v = format!("open · {cmd} offline");
            if let Some(c) = t.owner_charge {
                let need = t.activate_need.max(1);
                if c >= need {
                    v.push_str(&format!(" · {owner} can reactivate · charge {} of 5", c.min(5)));
                } else {
                    v.push_str(&format!(" · {owner} can reactivate at block {} · charge {} of 5", fmt_block(x.tip + (need - c)), c.min(5)));
                }
            }
            v
        }
        ("destroyed", Some(cmd)) => format!("open · {cmd} destroyed · until rebuilt"),
        _ => w.words.clone(),
    };
    p.effect.push(eff("Window", window_words));

    // ── First shot (a siege: the Command Ship must die to open it) ──
    let mut hits: Option<u64> = None;
    if !w.open {
        match (&r.shot, &t.cmd) {
            (Some(Some(sh)), Some(cmd)) => {
                hits = match (t.cmd_hp, sh.per_hit) {
                    (Some(hp), Some(ph)) => hits_to_kill(hp, ph, t.cmd_reduction, sh.armour_piercing),
                    _ => None,
                };
                let mut v = format!("Command Ship {cmd}");
                if let Some(h) = hits {
                    v.push_str(&format!(" · {h} hit{}", if h == 1 { "" } else { "s" }));
                }
                v.push_str(&format!(" · charge {} a shot · one every {} blocks · {} {}", sh.charge, sh.charge.max(1), sh.type_name, sh.struct_id));
                p.effect.push(eff("First shot", v));
                if hits.is_none() {
                    p.gaps.push(gap("hits", "the Command Ship's HP or a certain hit is unread"));
                }
                if let Some(c) = charge_now {
                    p.charge = Some(json!({ "owner": r.name, "from": c, "to": c.saturating_sub(sh.charge), "need": sh.charge, "full_at_block": x.tip + 5 }));
                }
                p.plan.push_str(" · first shot");
            }
            _ => p.gaps.push(gap("first_shot", "no hull of the raider's read that reaches the Command Ship")),
        }
    }

    // ── Proof ──
    let mut proof = Vec::new();
    if let Some(rate) = x.hash_rate {
        proof.push(rate_words(rate));
    } else {
        p.gaps.push(gap("hash_rate", "no proof rate measured yet"));
    }
    if w.open {
        let arrive = crate::mirror::rules::earliest_execution(x.tip);
        if let Some((a, b)) = x.hash_rate.and_then(|rate| done_range(t.shield, arrive, arrive + 1, rate, x.secs_per_block)) {
            let (da, db) = (a.saturating_sub(x.tip), b.saturating_sub(x.tip));
            proof.push(format!("done ~{da}–{db} blocks after the send · {}", span_words(da, db, x.secs_per_block)));
        }
    } else {
        proof.push("from the block the window opens".into());
    }
    proof.push(format!("shield {}", t.shield));
    p.effect.push(eff("Proof", proof.join(" · ")));

    // ── Home ──
    if !r.home.is_empty() {
        let ore = r.home_ore.map(|o| format!(" · {} ore at risk", whole(o))).unwrap_or_default();
        p.effect.push(eff("Home", format!("{} open while {} is away{ore}", r.home, r.fleet)));
    }

    // ── Net (SimRaid) ──
    match sim {
        Some(v) => {
            let (rows, gaps) = net_rows(v, t.stored_ore);
            p.effect.extend(rows);
            p.gaps.extend(gaps);
        }
        None => {
            p.effect.push(eff("Prize", format!("{} ore if it lands", whole(t.stored_ore))));
            p.gaps.push(gap("odds", "odds, Expected ore and Net come from SimRaid runs (pass the result as sim)"));
        }
    }

    // ── Raid order (N9: this raid counts against the cap) ──
    let after = x.in_flight + x.sent_before + 1;
    if after >= x.max_raids {
        let words = format!("blocked by raids · {} · until one ends", auto_raid::cap_words(after, x.max_raids));
        if x.in_flight + x.sent_before < x.max_raids {
            p.effect.push(eff_warn("Raid order", words));
        } else {
            p.effect.push(eff("Raid order", words));
        }
    }

    // ── Signs: the move now; the expedition signs the shots and the proof ──
    p.signs.push(("move", Some(1)));
    if !w.open {
        p.signs.push(("attack", hits));
    }
    p.signs.push(("raid proof", Some(1)));
    p.window = Some(w);
    p
}

fn steps_json(signs: &[(&'static str, Option<u64>)], moved: bool) -> Vec<Value> {
    let mut out = Vec::new();
    for (m, n) in signs {
        let k = n.unwrap_or(1);
        for _ in 0..k {
            if *m == "move" {
                out.push(json!({ "msg": m, "done": moved }));
            } else {
                // Signed by the expedition (Raid's supervise), not this Ticket.
                out.push(json!({ "msg": m, "done": false, "later": true }));
            }
        }
    }
    out
}

fn plan_json(act: &str, label: &str, key: &str, effect: Vec<Value>, signs: &[(&'static str, Option<u64>)], refusal: Option<(String, String)>, extra: Map<String, Value>) -> Value {
    let words = signs_words(signs);
    let total: Option<u64> = signs.iter().map(|(_, n)| *n).sum();
    let mut out = json!({
        "act": act,
        "plan": { "label": label, "key": key },
        "effect": effect,
        "signs": signs.iter().map(|(m, n)| json!({ "msg": m, "count": n })).collect::<Vec<_>>(),
        "signs_words": words,
        "signatures": total,
        "steps": steps_json(signs, false),
        "built_at_block": tip(),
    });
    if let Some((w, c)) = refusal {
        out["refusal"] = json!({ "words": w, "code": c });
    }
    for (k, v) in extra {
        out[k.as_str()] = v;
    }
    out
}

// ── Reading the facts ────────────────────────────────────────────────────────

async fn owner_of(client: &CosmosClient, target: &str) -> Result<(String, String), String> {
    let id = crate::mcp::types::ObjectId::parse(target).map_err(|e| format!("{target} isn't a planet or player id: {}", e.0))?;
    if id.as_player().is_some() {
        let pl = client.entity("player", target).await.map_err(|e| format!("couldn't read {target}: {e}"))?;
        let planet = pl.get("Player").and_then(|p| p.get("planetId")).and_then(|x| x.as_str()).unwrap_or("").to_string();
        return Ok((target.to_string(), planet));
    }
    let owner = client
        .entity("planet", target)
        .await
        .ok()
        .and_then(|v| v.get("Planet")?.get("owner")?.as_str().map(str::to_string))
        .ok_or_else(|| format!("couldn't read who owns {target}"))?;
    Ok((owner, target.to_string()))
}

fn veto_words(player: &str, guild: &str) -> Option<String> {
    if crate::mcp::combat_lists::is_protected(player) {
        return Some("Protected".into());
    }
    if crate::mcp::virtual_players::is_team_player(player) {
        return Some("one of ours".into());
    }
    if crate::mcp::combat_lists::is_vetoed(player, Some(guild)) {
        return Some(format!("ally · {guild}"));
    }
    None
}

async fn target_facts(client: &CosmosClient, planet_or_player: &str) -> Result<TargetFacts, String> {
    let (owner, planet) = owner_of(client, planet_or_player).await?;
    let guild = client
        .entity("player", &owner)
        .await
        .ok()
        .and_then(|v| v.get("Player")?.get("guildId")?.as_str().map(str::to_string))
        .unwrap_or_default();
    let mut t = TargetFacts { planet: planet.clone(), owner: owner.clone(), owner_name: feed::name_of(&owner), ..Default::default() };
    if let Some(v) = veto_words(&owner, &guild) {
        // Never read further: a Protected player is never a target.
        t.veto = Some(v);
        t.activate_need = 2;
        return Ok(t);
    }
    let c = auto_raid::target_candidate(client, &owner).await?;
    t.planet = c.planet_id.clone();
    t.owner_name = c.name.clone();
    t.stored_ore = c.stored_ore;
    t.shield = c.planetary_shield;
    t.vulnerable = c.vulnerable;
    t.reason = c.vulnerability_reason.clone();
    t.cmd = c.command_struct.clone();
    t.cmd_ambit = c.command_ambit.clone();
    t.owner_charge = Some(c.blocks_since_action);
    t.occupied_by = c.occupied_by.clone();
    t.our_raid_here = auto_raid::active_expeditions().iter().any(|e| e.target_planet == c.planet_id && e.returning.is_none());
    t.hunted = auto_raid::get().hunts(&c.guild_id);
    t.activate_need = 2;
    t.block_start_raid = client
        .entity("planet", &c.planet_id)
        .await
        .ok()
        .and_then(|v| v.get("planetAttributes")?.get("blockStartRaid").map(|x| num(Some(x)) as u64))
        .unwrap_or(0);
    if let Some(cmd) = &c.command_struct {
        if let Ok(e) = client.entity("struct", cmd).await {
            let hp = e.get("structAttributes").and_then(|a| a.get("health")).map(|x| num(Some(x)) as u64);
            t.cmd_hp = hp;
            let type_id = crate::mcp::loop_util::extract_type_id(e.get("Struct").unwrap_or(&e));
            let gs = crate::game_state::GAME_STATE.read().unwrap_or_else(|e| e.into_inner());
            if let Some(ty) = gs.struct_types.get(&type_id) {
                t.activate_need = ty.activate_charge.unwrap_or(2);
                t.cmd_reduction = crate::mcp::combat::DefenseProfile::from_type(ty).reduction;
            }
        }
    }
    Ok(t)
}

/// The raider's best siege shot into `ambit`: a viable posture first, then
/// the cheaper charge. Pure over the hull rows.
pub fn best_shot(hulls: &[crate::mcp::readiness::Hull], types: &dyn Fn(&str) -> Option<crate::game_state::StructTypeInfo>, ambit: &str) -> Option<Shot> {
    let bit = crate::mcp::tools::format::ambit_bit(ambit);
    if bit == 0 {
        return None;
    }
    let mut best: Option<(crate::mcp::readiness::Posture, u64, Shot)> = None;
    for h in hulls {
        let posture = h.posture_against(bit);
        if !posture.is_viable() {
            continue;
        }
        let Some(t) = types(&h.struct_id) else { continue };
        for secondary in [false, true] {
            let w = crate::mcp::combat::WeaponStats::from_type(&t, secondary).standing_in(h.operating_ambit);
            if w.ambits & bit == 0 {
                continue;
            }
            let shot = Shot {
                struct_id: h.struct_id.clone(),
                type_name: h.type_name.clone(),
                per_hit: (w.guaranteed > 0 && w.damage > 0).then(|| w.damage * w.guaranteed.min(w.shots.max(1))),
                charge: w.charge,
                armour_piercing: w.armour_piercing,
            };
            let better = match &best {
                None => true,
                Some((p, c, _)) => (posture, w.charge) < (*p, *c),
            };
            if better {
                best = Some((posture, w.charge, shot));
            }
        }
    }
    best.map(|(_, _, s)| s)
}

async fn raider_facts(client: &CosmosClient, raider: &str, cmd_ambit: &str) -> Result<RaiderFacts, String> {
    let mut r = RaiderFacts { id: raider.to_string(), name: feed::name_of(raider), ..Default::default() };
    {
        let reg = crate::mcp::virtual_players::REGISTRY.read().unwrap_or_else(|e| e.into_inner());
        r.is_raider = reg
            .players
            .iter()
            .any(|p| p.player_id.as_deref() == Some(raider) && crate::mcp::profile::for_player(p.profile.as_deref(), Some(p.role)).capabilities.raids);
    }
    r.busy_at = auto_raid::active_expeditions().into_iter().find(|e| e.raider_player == raider).map(|e| e.target_planet);
    let pl = client.query_entity("player", raider).await.map_err(|e| format!("couldn't read {raider}: {e}"))?;
    let p = pl.get("Player").unwrap_or(&pl);
    r.fleet = p.get("fleetId").and_then(|x| x.as_str()).unwrap_or("").to_string();
    r.home = p.get("planetId").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let ga = pl.get("gridAttributes");
    let g = |k: &str| ga.and_then(|g| g.get(k)).map(|x| num(Some(x)));
    if let Some(last) = g("lastAction") {
        r.charge = Some(crate::mirror::rules::charge(tip(), last as u64));
    }
    r.home_ore = g("ore");
    if let Ok(rd) = crate::mcp::ticket_acts::reading(client, raider).await {
        r.short_mw = Some(rd.structs_load - rd.of());
    }
    if !r.fleet.is_empty() {
        if let Ok(fl) = client.query_entity("fleet", &r.fleet).await {
            let f = fl.get("Fleet").unwrap_or(&fl);
            let here = f.get("locationId").and_then(|x| x.as_str()).unwrap_or("");
            let st = f.get("status").and_then(|x| x.as_str()).unwrap_or("");
            r.at_home = Some(here == r.home && st == "onStation");
            r.at = here.to_string();
            // F11: is it the raider at the head of that planet's queue?
            if !here.is_empty() && here != r.home {
                if let Ok(pl) = client.entity("planet", here).await {
                    let start = pl.pointer("/Planet/locationListStart").and_then(|x| x.as_str()).unwrap_or("");
                    if start == r.fleet {
                        r.heads_raid_at = Some(here.to_string());
                    }
                }
            }
        }
    }
    if let Some(all) = raider_hulls_all() {
        let hulls = all.into_iter().find(|(pid, _)| pid == raider).map(|(_, h)| h).unwrap_or_default();
        let types = |sid: &str| {
            let tid = crate::mcp::perception::with_snapshot(|s| s.structs.get(sid).map(|row| row.type_id.clone())).flatten()?;
            crate::game_state::GAME_STATE.read().ok()?.struct_types.get(&tid).cloned()
        };
        if !cmd_ambit.is_empty() {
            r.shot = Some(best_shot(&hulls, &types, cmd_ambit));
        }
    }
    Ok(r)
}

fn ctx_now(sent_before: usize) -> PlanCtx {
    let cfg = auto_raid::get();
    PlanCtx {
        tip: tip(),
        in_flight: auto_raid::in_flight(),
        max_raids: cfg.max_concurrent_raids,
        sent_before,
        sieges: cfg.sieges(),
        hash_rate: crate::hasher::tuner::measured_rate(),
        secs_per_block: block_secs(),
        held: crate::mcp::order_book::is_held("raid"),
        signer_paused: crate::mcp::order_book::signer_paused(),
    }
}

async fn preview_raid(args: &Value) -> Result<Value, String> {
    let planet = s(args, &["planet", "planet_id", "target"]);
    let raider = s(args, &["raider", "lead", "raider_id"]);
    if planet.is_empty() || raider.is_empty() {
        return Err("raid needs {raider, planet}".into());
    }
    let client = CosmosClient::new();
    let t = target_facts(&client, &planet).await?;
    let r = raider_facts(&client, &raider, &t.cmd_ambit).await?;
    let p = plan_raid(&t, &r, &ctx_now(0), args.get("sim").filter(|v| v.is_object()));
    let mut extra = Map::new();
    extra.insert("gaps".into(), json!(p.gaps));
    extra.insert("sim_seed".into(), json!(p.sim_seed));
    extra.insert("planet".into(), json!(t.planet));
    extra.insert("raider".into(), json!(r.id));
    extra.insert("fleet".into(), json!(r.fleet));
    // F11: where the fleet moves from (not only home), and the raid it ends by leaving.
    extra.insert("from".into(), json!(if r.at.is_empty() { None } else { Some(&r.at) }));
    extra.insert("home".into(), json!(r.home));
    extra.insert("at_home".into(), json!(r.at_home));
    extra.insert("leaves_raid_at".into(), json!(r.heads_raid_at));
    if let Some(c) = p.charge {
        extra.insert("charge".into(), c);
    }
    if let Some(w) = &p.window {
        extra.insert("window".into(), json!({ "kind": w.kind, "open": w.open, "words": w.words }));
    }
    Ok(plan_json("raid", &p.plan, "cmd-enter", p.effect, &p.signs, p.refusal, extra))
}

/// The number a value starts with, in grams of Alpha (`~2,220g …` → 2220,
/// `~2.22kg` → 2220, `~−290g` → −290, a bare `~2,220 …` → 2220). Pure.
pub fn lead_number(v: &str) -> Option<f64> {
    let t = v.trim().trim_start_matches('~');
    let (neg, t) = match t.strip_prefix(MINUS).or_else(|| t.strip_prefix('-')) {
        Some(r) => (true, r),
        None => (false, t),
    };
    let word = t.split(' ').next()?;
    let cut = word.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')).unwrap_or(word.len());
    let (digits, unit) = word.split_at(cut);
    let scale = match unit {
        "" | "g" => 1.0,
        "\u{b5}g" => 1e-6,
        "mg" => 1e-3,
        "kg" => 1e3,
        "Mg" => 1e6,
        "Gg" => 1e9,
        "Tg" => 1e12,
        "Pg" => 1e15,
        _ => return None,
    };
    let n: f64 = digits.replace(',', "").parse().ok()?;
    Some(if neg { -n * scale } else { n * scale })
}

/// The bulk plan from per-pair plans. Pure.
pub fn plan_bulk(pairs: &[(TargetFacts, RaiderFacts, RaidPlan)], x: &PlanCtx) -> (String, Vec<Value>, Vec<(&'static str, Option<u64>)>, Option<(String, String)>, Vec<Value>) {
    let n = pairs.len();
    let label = format!("Raid {n} planet{} · {} raider{}", if n == 1 { "" } else { "s" }, n, if n == 1 { "" } else { "s" });
    let mut effect = Vec::new();
    let mut signs = Vec::new();
    let mut gaps = Vec::new();
    let mut refusal = None;
    for (t, r, p) in pairs {
        let w = p.window.as_ref().map(|w| w.words.clone()).unwrap_or_default();
        effect.push(eff(&t.planet, format!("{} · {w} · {} ore", r.name, whole(t.stored_ore))));
        signs.extend(p.signs.iter().cloned());
        if refusal.is_none() {
            if let Some((words, code)) = &p.refusal {
                let why = words.split_once(" not sent · ").map(|(_, w)| w.to_string()).unwrap_or_else(|| words.clone());
                refusal = Some((format!("Raid not sent · {} · {why}", t.planet), code.clone()));
            }
        }
        for g in &p.gaps {
            if !gaps.iter().any(|x: &Value| x["key"] == g["key"]) {
                gaps.push(g.clone());
            }
        }
    }
    // Net: the rows' Nets added, only when every row has one.
    let nets: Option<Vec<f64>> = pairs
        .iter()
        .map(|(_, _, p)| p.effect.iter().find(|e| e["label"] == "Net").and_then(|e| e["alpha"].as_f64().or_else(|| e["value"].as_str().and_then(lead_number))))
        .collect();
    if let Some(ns) = nets.filter(|v| !v.is_empty()) {
        effect.push(eff("Net", format!("~{}", alpha_words(ns.iter().sum()))));
    }
    let homes: Vec<String> = pairs.iter().filter(|(_, r, _)| !r.home.is_empty()).map(|(_, r, _)| r.home.clone()).collect();
    if !homes.is_empty() {
        let ore: Option<f64> = pairs.iter().map(|(_, r, _)| r.home_ore).sum();
        let at_risk = ore.map(|o| format!(" · {} ore at risk", whole(o))).unwrap_or_default();
        effect.push(eff("Home", format!("{} window{} open while away · {}{at_risk}", homes.len(), if homes.len() == 1 { "" } else { "s" }, homes.join(" · "))));
    }
    let after = x.in_flight + n;
    if after >= x.max_raids {
        let words = format!("blocked by raids · {} · until one ends", auto_raid::cap_words(after, x.max_raids));
        effect.push(if x.in_flight < x.max_raids { eff_warn("Raid order", words) } else { eff("Raid order", words) });
    }
    (label, effect, signs, refusal, gaps)
}

async fn preview_bulk(args: &Value) -> Result<Value, String> {
    let raiders = list(args, &["raiders", "leads"]);
    let planets = list(args, &["planets", "targets"]);
    if planets.is_empty() {
        return Err("raid_bulk needs {raiders:[…], planets:[…]}".into());
    }
    let mut seen = std::collections::HashSet::new();
    if let Some(dup) = planets.iter().find(|p| !seen.insert(p.as_str())) {
        return Ok(json!({ "act": "raid_bulk", "plan": { "label": "Raid", "key": "cmd-enter" }, "effect": [], "signs": [], "signs_words": "none", "signatures": 0, "steps": [],
            "refusal": { "words": format!("Raid not sent · {dup} twice · one fleet a planet"), "code": "duplicate" }, "built_at_block": tip() }));
    }
    if raiders.len() < planets.len() {
        return Ok(json!({ "act": "raid_bulk", "plan": { "label": "Raid", "key": "cmd-enter" }, "effect": [], "signs": [], "signs_words": "none", "signatures": 0, "steps": [],
            "refusal": { "words": format!("Raid not sent · {} planets, {} raider{} · one fleet a planet", planets.len(), raiders.len(), if raiders.len() == 1 { "" } else { "s" }), "code": "raiders" }, "built_at_block": tip() }));
    }
    let client = CosmosClient::new();
    let sims = args.get("sims");
    let mut pairs = Vec::new();
    for (i, planet) in planets.iter().enumerate() {
        let t = target_facts(&client, planet).await?;
        let r = raider_facts(&client, &raiders[i], &t.cmd_ambit).await?;
        let p = plan_raid(&t, &r, &ctx_now(i), sims.and_then(|m| m.get(&t.planet)).filter(|v| v.is_object()));
        pairs.push((t, r, p));
    }
    let x = ctx_now(0);
    let (label, effect, signs, refusal, gaps) = plan_bulk(&pairs, &x);
    let mut extra = Map::new();
    extra.insert("gaps".into(), json!(gaps));
    extra.insert(
        "pairs".into(),
        json!(pairs
            .iter()
            .map(|(t, r, p)| json!({
                "planet": t.planet, "raider": r.id, "fleet": r.fleet, "sim_seed": p.sim_seed,
                "plan": p.plan, "effect": p.effect, "signs_words": signs_words(&p.signs),
                "refusal": p.refusal.as_ref().map(|(w, c)| json!({ "words": w, "code": c })),
            }))
            .collect::<Vec<_>>()),
    );
    Ok(plan_json("raid_bulk", &label, "cmd-enter", effect, &signs, refusal, extra))
}

// ── Posture (pure Effect) ────────────────────────────────────────────────────

fn posture_name(p: RaidPosture) -> &'static str {
    match p {
        RaidPosture::Cautious => "Cautious",
        RaidPosture::Opportunist => "Opportunist",
        RaidPosture::Aggressive => "Aggressive",
    }
}

/// The new settings a posture Ticket writes. Pure.
pub fn posture_config(cur: &AutoRaidConfig, args: &Value) -> Result<AutoRaidConfig, String> {
    let mut c = cur.clone();
    if let Some(p) = args.get("posture").and_then(|v| v.as_str()).filter(|p| !p.is_empty()) {
        let p: RaidPosture = serde_json::from_value(json!(p.to_lowercase())).map_err(|_| format!("'{p}' is not a posture (cautious, opportunist, aggressive)"))?;
        c.apply_posture(p);
    }
    if let Some(b) = args.get("rivals_first").and_then(|v| v.as_bool()) {
        c.rivals_first = b;
    }
    if let Some(v) = args.get("min_score").and_then(|v| v.as_f64()) {
        c.min_score = v.clamp(0.0, 100.0);
    }
    if let Some(v) = args.get("min_ore").and_then(|v| v.as_f64()) {
        c.min_ore = v.max(0.0);
    }
    if let Some(v) = args.get("give_up_after_mins").and_then(|v| v.as_u64()) {
        c.give_up_after_mins = v as u32;
    }
    Ok(c)
}

fn names(cs: &[&Candidate], rival: &dyn Fn(&str) -> bool) -> String {
    cs.iter().map(|c| if rival(c.player_id.as_str()) { format!("{} RIVAL", c.name) } else { c.name.clone() }).collect::<Vec<_>>().join(", ")
}

/// The posture's Effect rows over `board` (each candidate re-gated and
/// re-scored under both settings with `gate`). Pure given `gate`.
pub fn posture_rows(
    board: &[Candidate],
    before: &AutoRaidConfig,
    after: &AutoRaidConfig,
    rival: &dyn Fn(&str) -> bool,
    gate: &dyn Fn(&Candidate, &AutoRaidConfig) -> Option<String>,
) -> (Vec<Value>, Vec<Value>) {
    let rescore = |cfg: &AutoRaidConfig| -> Vec<Candidate> {
        board
            .iter()
            .map(|c| {
                let mut c = c.clone();
                c.score = auto_raid::score(&c, cfg);
                c.blocked_by = gate(&c, cfg);
                c
            })
            .collect()
    };
    let b0 = rescore(before);
    let b1 = rescore(after);
    let p0 = auto_raid::ordered_picks(&b0, before, rival);
    let p1 = auto_raid::ordered_picks(&b1, after, rival);
    let mut rows = vec![eff("Order picks", format!("{} → {}", p0.len(), p1.len()))];
    let num_row = |label: &str, a: f64, b: f64, unit: &str| (a != b).then(|| eff(label, format!("{} → {}{unit}", whole(a), whole(b))));
    rows.extend(num_row("Min ore", before.min_ore, after.min_ore, ""));
    rows.extend(num_row("Min score", before.min_score, after.min_score, ""));
    rows.extend(num_row("Give up after", before.give_up_after_mins as f64, after.give_up_after_mins as f64, " min"));
    if before.rivals_first != after.rivals_first {
        rows.push(eff("Rivals first", if after.rivals_first { "off → on" } else { "on → off" }));
    }
    let top0: Vec<&Candidate> = p0.iter().take(2).copied().collect();
    let top1: Vec<&Candidate> = p1.iter().take(2).copied().collect();
    let ids = |v: &[&Candidate]| v.iter().map(|c| c.planet_id.clone()).collect::<Vec<_>>();
    if ids(&top0) != ids(&top1) && !top1.is_empty() {
        rows.push(eff("First picks", format!("{} → {}", if top0.is_empty() { "none".into() } else { names(&top0, rival) }, names(&top1, rival))));
    }
    let was: std::collections::HashSet<&str> = p0.iter().map(|c| c.planet_id.as_str()).collect();
    let now: std::collections::HashSet<&str> = p1.iter().map(|c| c.planet_id.as_str()).collect();
    let newly: Vec<&Candidate> = p1.iter().filter(|c| !was.contains(c.planet_id.as_str())).copied().collect();
    let dropped: Vec<&Candidate> = p0.iter().filter(|c| !now.contains(c.planet_id.as_str())).copied().collect();
    let some = |v: &[&Candidate]| {
        let head: Vec<String> = v.iter().take(2).map(|c| c.name.clone()).collect();
        let more = v.len().saturating_sub(2);
        format!("{}{}", head.join(" · "), if more > 0 { format!(" + {more} more") } else { String::new() })
    };
    if !newly.is_empty() {
        rows.push(eff("Newly picked", some(&newly)));
    }
    if !dropped.is_empty() {
        rows.push(eff("No longer picked", some(&dropped)));
    }
    let gaps = vec![
        gap("charged_acts", "charged acts per 6 h need Raid's history under the new gates"),
        gap("expected_ore", "Expected ore comes from SimRaid runs per pick"),
        gap("losses", "priced losses come from SimRaid runs and the board prices"),
        gap("net", "Net needs Expected ore and priced losses"),
        gap("defence", "the Defend edges given up are not modelled"),
    ];
    (rows, gaps)
}

fn posture_label(c: &AutoRaidConfig) -> String {
    let mut v = format!("Save {}", posture_name(c.posture));
    if c.rivals_first {
        v.push_str(" · Rivals first");
    }
    v
}

fn preview_posture(args: &Value) -> Result<Value, String> {
    let cur = auto_raid::get();
    let next = posture_config(&cur, args)?;
    let board = auto_raid::target_board();
    let rival = |p: &str| crate::mcp::combat_lists::is_rival(p);
    let (mut effect, mut gaps) = posture_rows(&board, &cur, &next, &rival, &|c, cfg| auto_raid::gate_now(c, cfg));
    if board.is_empty() {
        effect.retain(|e| e["label"] != "Order picks");
        gaps.insert(0, gap("picks", if cur.enabled { "Raid has not scored a scan yet" } else { "picks come from Raid's scan: Raid is off" }));
    }
    let mut extra = Map::new();
    extra.insert("gaps".into(), json!(gaps));
    extra.insert("config".into(), serde_json::to_value(&next).unwrap_or_default());
    let label = if serde_json::to_value(&cur).ok() == serde_json::to_value(&next).ok() { "No change".to_string() } else { posture_label(&next) };
    Ok(plan_json("posture", &label, "enter", effect, &[], None, extra))
}

fn preview_call_off(args: &Value) -> Result<Value, String> {
    let at = s(args, &["fleet", "fleet_id", "planet", "planet_id"]);
    let ex = auto_raid::active_expeditions().into_iter().find(|e| e.returning.is_none() && (e.fleet_id == at || e.target_planet == at));
    let mut extra = Map::new();
    match ex {
        Some(e) => {
            extra.insert("fleet".into(), json!(e.fleet_id));
            extra.insert("planet".into(), json!(e.target_planet));
            let effect = vec![eff("Fleet", format!("{} home to {}", e.fleet_id, e.home_planet))];
            Ok(plan_json("raid_call_off", &format!("Call off Raid {}", e.target_planet), "hold", effect, &[("move", Some(1))], None, extra))
        }
        None => Ok(plan_json("raid_call_off", "Call off", "hold", vec![], &[], Some((format!("Call off not sent · no raid of ours in flight at {at}"), "none".into())), extra)),
    }
}

/// `mcp_ticket_preview` for the acts here.
pub async fn preview(act: &str, args: &Value) -> Result<Value, String> {
    match act {
        "raid" => preview_raid(args).await,
        "raid_bulk" => preview_bulk(args).await,
        "posture" => preview_posture(args),
        "raid_call_off" => preview_call_off(args),
        other => Err(format!("'{other}' is not a War act")),
    }
}

// ── Signing ──────────────────────────────────────────────────────────────────

fn progress(app: &tauri::AppHandle, key: &str, act: &str, signed: usize, total: usize, msg: &str) {
    let block = tip();
    let _ = crate::mcp::events::emit(
        app,
        crate::mcp::events::AppEvent::TicketProgress(json!({
            "key": key, "act": act, "signed": signed, "total": total, "msg": msg, "block": block,
            "words": format!("Raid · {signed} of {total} sent · block {}", group(block)), "done": signed >= total,
        })),
    );
}

fn sent_line(words: &str, planets: &[String], raiders: &[String], fleets: &[String], block: u64) -> FeedLine {
    let mut line = FeedLine::new(feed::acting_actor(), words.to_string());
    line.block = Some(block);
    if planets.len() == 1 {
        line.subject = Some(Ref::new("planet", &planets[0], None));
    } else {
        line.refs.extend(planets.iter().map(|p| Ref::new("planet", p, None)));
    }
    line.refs.extend(raiders.iter().map(|r| Ref::new("player", r, Some(feed::name_of(r)))));
    // ▲ Call off waits under the line's ⋯: no Undo returns a raid.
    line.more = Some(json!({
        "hold_inverses": fleets.iter().zip(planets).map(|(f, p)| json!({ "label": format!("Call off Raid {p}"), "act": "raid_call_off", "args": { "fleet": f } })).collect::<Vec<_>>(),
    }));
    line
}

/// Sign `act`: re-preview (a refusal signs nothing), then send through
/// auto_raid's own dispatch so the expedition is supervised, held and capped
/// with Raid.
pub async fn sign(app: &tauri::AppHandle, act: &str, args: &Value) -> Result<Value, String> {
    let key = format!("{act}-{}", now_millis() as u64);
    let pv = preview(act, args).await?;
    if let Some(r) = pv.get("refusal") {
        return Ok(json!({ "ok": false, "key": key, "refusal": r, "steps": pv["steps"], "built_at_block": tip() }));
    }
    match act {
        "posture" => {
            let next = posture_config(&auto_raid::get(), args)?;
            let label = posture_label(&next);
            auto_raid::set(next);
            // The Order's revision (with its Undo) is the line.
            let by = feed::acting_actor();
            let revs = tokio::task::spawn_blocking(move || crate::mcp::order_revisions::observe(by)).await.unwrap_or_default();
            let words = label.replacen("Save ", "Saved ", 1);
            Ok(json!({ "ok": true, "key": key, "result": { "words": words, "block": tip() }, "steps": [],
                "revisions": revs.iter().map(|r| json!({ "rev": r.rev, "words": r.words, "undo": { "rev": r.rev } })).collect::<Vec<_>>() }))
        }
        "raid_call_off" => {
            let at = s(args, &["fleet", "fleet_id", "planet", "planet_id"]);
            match auto_raid::call_off(app, &at).await {
                Ok(ex) => {
                    let block = tip();
                    // The chain's word for a raid whose fleet goes home is
                    // "left" (CANON r5): never "called off".
                    let words = format!("left Raid {} · fleet {} home", ex.target_planet, ex.fleet_id);
                    let mut line = FeedLine::new(feed::acting_actor(), words.clone());
                    line.block = Some(block);
                    line.subject = Some(Ref::new("planet", &ex.target_planet, None));
                    let line = if cfg!(test) { line } else { feed::push(line) };
                    Ok(json!({ "ok": true, "key": key, "result": { "words": format!("Left Raid {} · fleet {} home", ex.target_planet, ex.fleet_id), "block": block }, "line": line, "steps": [{ "msg": "move", "done": true }] }))
                }
                Err(e) => Ok(json!({ "ok": false, "key": key, "refusal": { "words": format!("Call off not sent · {e}"), "code": "stopped" } })),
            }
        }
        "raid" | "raid_bulk" => {
            let (planets, raiders): (Vec<String>, Vec<String>) = if act == "raid" {
                (vec![pv["planet"].as_str().unwrap_or("").to_string()], vec![pv["raider"].as_str().unwrap_or("").to_string()])
            } else {
                let pairs = pv["pairs"].as_array().cloned().unwrap_or_default();
                (
                    pairs.iter().map(|p| p["planet"].as_str().unwrap_or("").to_string()).collect(),
                    pairs.iter().map(|p| p["raider"].as_str().unwrap_or("").to_string()).collect(),
                )
            };
            let total = planets.len();
            let mut fleets = Vec::new();
            let mut stop: Option<String> = None;
            for (i, (planet, raider)) in planets.iter().zip(&raiders).enumerate() {
                match feed::as_quiet(auto_raid::raid_now_by(app, planet, Some(raider))).await {
                    Ok((fleet, _msg)) => {
                        fleets.push(fleet);
                        progress(app, &key, act, i + 1, total, "move");
                    }
                    Err(e) => {
                        let why = e.lines().next().unwrap_or(&e).trim().to_string();
                        stop = Some(if i == 0 {
                            format!("Raid {planet} not sent · {why}")
                        } else {
                            format!("Raid stopped at {planet} · {i} of {total} sent · {why}")
                        });
                        break;
                    }
                }
            }
            let block = tip();
            let sent_planets: Vec<String> = planets.iter().take(fleets.len()).cloned().collect();
            let sent_raiders: Vec<String> = raiders.iter().take(fleets.len()).cloned().collect();
            let names: Vec<String> = sent_raiders.iter().map(|r| feed::name_of(r)).collect();
            let what = if sent_planets.len() == 1 {
                format!("Raid {} · {}", sent_planets[0], names.join(", "))
            } else {
                format!("Raid {} planets · {}", sent_planets.len(), sent_planets.join(", "))
            };
            crate::mcp::needs_you::nudge();
            if let Some(words) = stop {
                let mut line = if fleets.is_empty() {
                    FeedLine::new(feed::acting_actor(), words.clone())
                } else {
                    sent_line(&format!("sent {what} · {words}"), &sent_planets, &sent_raiders, &fleets, block)
                };
                line.block = Some(block);
                line.severity = Some("notice".into());
                let line = if cfg!(test) { line } else { feed::push(line) };
                return Ok(json!({ "ok": false, "key": key, "line": line, "fleets": fleets,
                    "refusal": { "words": words, "code": "stopped", "stopped_at": planets.get(fleets.len()), "resumable": false } }));
            }
            let line = sent_line(&format!("sent {what}"), &sent_planets, &sent_raiders, &fleets, block);
            let line = if cfg!(test) { line } else { feed::push(line) };
            let mut steps = pv["steps"].clone();
            if let Some(a) = steps.as_array_mut() {
                for st in a.iter_mut().filter(|s| s["msg"] == "move") {
                    st["done"] = json!(true);
                }
            }
            Ok(json!({ "ok": true, "key": key, "result": { "words": format!("Sent {what}"), "block": block }, "fleets": fleets, "steps": steps, "line": line,
                "raid_order": auto_raid::cap_block().map(|d| format!("blocked by raids · {d}")) }))
        }
        other => Err(format!("'{other}' is not a War act")),
    }
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    #[test]
    fn guild_target_filter_is_exact_and_composes_with_other_filters() {
        let row = serde_json::json!({"guild":"0-12","name":"Pilot","window":{"open":true}});
        assert!(super::keep_row(&row, &serde_json::json!({"guild":"0-12","window":"open"})));
        assert!(!super::keep_row(&row, &serde_json::json!({"guild":"0-1"})));
        assert!(!super::keep_row(&row, &serde_json::json!({"guild":12})));
        assert!(!super::keep_row(&row, &serde_json::json!({"guild":"0-12","q":"absent"})));
    }

    use super::*;
    use crate::mcp::types::PlayerId;

    fn cand(pid: &str, name: &str, planet: &str, ore: f64, vulnerable: bool, reason: &str) -> Candidate {
        Candidate {
            player_id: PlayerId::parse(pid).unwrap(),
            name: name.into(),
            guild_id: "0-12".into(),
            planet_id: planet.into(),
            fleet_id: String::new(),
            stored_ore: ore,
            planet_ore_remaining: 10_000.0,
            occupied_by: None,
            planetary_shield: 37,
            raid_minutes: 5.0,
            vulnerable,
            vulnerability_reason: if vulnerable { format!("VULNERABLE — {reason}") } else { "shields up (Command Ship online, fleet on station)".into() },
            command_struct: Some("5-1".into()),
            command_ambit: "space".into(),
            defenders_on_cmd: 0,
            enemy_fleet_structs: 2,
            last_action_block: 0,
            blocks_since_action: 5,
            raided_hours_ago: None,
            hunted: false,
            replicant: false,
            structs_by_ambit: [0; 4],
            score: 0.0,
            blocked_by: None,
        }
    }

    /// The gates only (no veto read, no cooldown), so the tests need no lists.
    fn gate_only(c: &Candidate, cfg: &AutoRaidConfig, protected: &[&str]) -> Option<String> {
        if protected.contains(&c.player_id.as_str()) {
            return Some("vetoed (own team, allied guild, or protected)".into());
        }
        auto_raid::gate(c, cfg, 0.0).filter(|g| !g.starts_with("vetoed"))
    }

    #[test]
    fn rivals_first_ranks_rivals_then_score_with_gates_and_protected_intact() {
        let rivals = ["1-2207", "1-3127", "1-248"];
        let rival = |p: &str| rivals.contains(&p);
        let protected = ["1-248"];
        let mut cfg = AutoRaidConfig::default();
        cfg.apply_posture(RaidPosture::Aggressive);
        cfg.w_grudge = 0.0; // independent of the grudge weight
        let mut board = vec![
            cand("1-3318", "Halcyon", "2-8812", 3_900.0, true, "Command Ship offline"),
            cand("1-1902", "Ashby", "2-3381", 1_180.0, false, ""),
            cand("1-2207", "Kestrin", "2-5307", 310.0, true, "fleet off-station"),
            cand("1-3127", "Quillon", "2-6604", 1_450.0, false, ""),
            // A Rival under min ore: the gate still drops it.
            cand("1-9999", "Thin", "2-9999", 0.0, true, "Command Ship offline"),
            // Protected and a Rival: never a target.
            cand("1-248", "Phoniffer", "2-248", 50_000.0, true, "Command Ship offline"),
        ];
        for c in board.iter_mut() {
            c.score = auto_raid::score(c, &cfg);
            c.blocked_by = gate_only(c, &cfg, &protected);
        }
        let thin_rival = |p: &str| rival(p) || p == "1-9999";
        let off = auto_raid::ordered_picks(&board, &cfg, &thin_rival);
        let first_off: Vec<&str> = off.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(first_off[0], "Halcyon", "Net/score order without the switch: {first_off:?}");

        cfg.rivals_first = true;
        let on = auto_raid::ordered_picks(&board, &cfg, &thin_rival);
        let names: Vec<&str> = on.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(&names[..2], &["Kestrin", "Quillon"], "Rivals first, then score: {names:?}");
        assert!(!names.contains(&"Thin"), "a gate still drops a Rival");
        assert!(!names.contains(&"Phoniffer"), "Protected always wins");
        assert_eq!(&names[2..], &["Halcyon", "Ashby"], "then score");

        // Min ore back at 1,000 (an operator edit): Kestrin drops out again.
        cfg.min_ore = 1_000.0;
        for c in board.iter_mut() {
            c.blocked_by = gate_only(c, &cfg, &protected);
        }
        let names: Vec<String> = auto_raid::ordered_picks(&board, &cfg, &thin_rival).iter().map(|c| c.name.clone()).collect();
        assert_eq!(names[0], "Quillon");
        assert!(!names.contains(&"Kestrin".to_string()));
        assert_eq!(gate_words(board[2].blocked_by.as_deref().unwrap()), "ore 310 · min 1,000");
    }

    #[test]
    fn rank_key_puts_a_hunt_before_a_rival() {
        let mut cfg = AutoRaidConfig::default();
        cfg.rivals_first = true;
        let mut h = cand("1-5", "Hunted", "2-5", 10.0, true, "Command Ship offline");
        h.hunted = true;
        let r = cand("1-6", "Rival", "2-6", 10.0, true, "Command Ship offline");
        assert!(auto_raid::rank_key(&h, &cfg, false) > auto_raid::rank_key(&r, &cfg, true));
        cfg.rivals_first = false;
        assert_eq!(auto_raid::rank_key(&r, &cfg, true), (0, 0), "off: a Rival ranks like anyone");
    }

    fn ctx(cfg: &AutoRaidConfig) -> (Box<dyn Fn(&str) -> bool>, Box<dyn Fn(&str) -> bool>, Box<dyn Fn(&str) -> bool>) {
        let _ = cfg;
        (Box::new(|p: &str| p == "1-2207"), Box::new(|g: &str| g == "0-9"), Box::new(|p: &str| p == "1-248"))
    }

    #[test]
    fn protected_is_never_a_target_and_is_counted_not_named() {
        let cfg = AutoRaidConfig::default();
        let (rival, priority, protected) = ctx(&cfg);
        let reach = |_: &str| Some(1usize);
        let open = |_: &str| Some(2_591_340u64);
        let x = RowCtx {
            cfg: &cfg,
            rival: &*rival,
            priority: &*priority,
            protected: &*protected,
            reach: &reach,
            raiders: 3,
            open_block: &open,
            height: 2_591_370,
            now_ms: 1_000_000.0,
            sims: None,
        };
        let mut p = cand("1-248", "Phoniffer", "2-248", 50_000.0, true, "Command Ship offline");
        p.score = 99.0;
        assert!(target_row(&p, &x).is_none(), "a Protected player is never a row, whatever the gate said");
        let mut v = cand("1-77", "Ours", "2-77", 50_000.0, true, "Command Ship offline");
        v.blocked_by = Some("vetoed (own team, allied guild, or protected)".into());
        assert!(target_row(&v, &x).is_none());

        let mut k = cand("1-2207", "Kestrin", "2-5307", 310.0, true, "fleet off-station");
        k.blocked_by = Some("ore 310 < min_ore 1000".into());
        let row = target_row(&k, &x).unwrap();
        assert_eq!(row["standing"], "rival");
        assert_eq!(row["window"]["kind"], "fleet_away");
        assert_eq!(row["window"]["words"], "open · fleet away · one move shuts it");
        assert_eq!(row["window"]["blocks"], 30);
        assert_eq!(row["gate"], json!({ "picked": false, "blocked_by": "ore 310 · min 1,000" }));
        assert_eq!(row["reach"], json!({ "ambit": "space", "raiders": 1, "of": 3 }));
        assert_eq!(row["sim_seed"], "2-5307@2591340");
        assert!(row.get("net_alpha").is_none(), "no Net without runs");

        let mut vell = cand("1-2604", "Vell", "2-9105", 1_210.0, false, "");
        vell.score = 38.0;
        let row = target_row(&vell, &x).unwrap();
        assert_eq!(row["gate"]["blocked_by"], "score 38 · min 40");
        assert_eq!(row["window"]["words"], "shut · siege");
    }

    #[test]
    fn targets_sort_by_net_then_the_costlier_window() {
        let cfg = AutoRaidConfig::default();
        let (rival, priority, protected) = ctx(&cfg);
        let reach = |_: &str| None;
        let open = |_: &str| None;
        let sims = json!({
            "2-8812": { "lands_first": 12, "of": 20, "expected_ore": 2340.0, "net_alpha": 2220.0, "losses": [{ "side": "attacker", "type": "Starfighter", "in": 8, "count": 8, "alpha": 120.0 }] },
            "2-5307": { "lands_first": 12, "of": 20, "expected_ore": 186.0, "net_alpha": -290.0 },
            "2-9105": { "lands_first": 2, "of": 20, "expected_ore": 160.0, "net_alpha": -20.0 },
            "2-1": { "net_alpha": 500.0 }, "2-2": { "net_alpha": 500.0 },
        });
        let x = RowCtx { cfg: &cfg, rival: &*rival, priority: &*priority, protected: &*protected, reach: &reach, raiders: 0, open_block: &open, height: 1, now_ms: 0.0, sims: Some(&sims) };
        let mut rows: Vec<Value> = [
            cand("1-2207", "Kestrin", "2-5307", 310.0, true, "fleet off-station"),
            cand("1-3318", "Halcyon", "2-8812", 3_900.0, true, "Command Ship offline"),
            cand("1-2604", "Vell", "2-9105", 1_210.0, false, ""),
            cand("1-11", "Away", "2-1", 10.0, true, "fleet off-station"),
            cand("1-12", "Dead", "2-2", 10.0, true, "Command Ship destroyed"),
        ]
        .iter()
        .filter_map(|c| target_row(c, &x))
        .collect();
        sort_rows(&mut rows, "net");
        let order: Vec<&str> = rows.iter().map(|r| r["name"].as_str().unwrap()).collect();
        assert_eq!(order, vec!["Halcyon", "Dead", "Away", "Vell", "Kestrin"]);
        assert_eq!(rows[0]["loss_alpha"], -120.0);
        assert_eq!(rows[0]["odds"], json!({ "lands_first": 12, "of": 20 }));
        assert!(keep_row(&rows[4], &json!("rivals")) && !keep_row(&rows[0], &json!("rivals")));
        assert!(keep_row(&rows[0], &json!({ "window": "open" })));
    }

    fn halcyon() -> TargetFacts {
        TargetFacts {
            planet: "2-8812".into(),
            owner: "1-3318".into(),
            owner_name: "Halcyon".into(),
            stored_ore: 3_900.0,
            shield: 37,
            block_start_raid: 2_591_354,
            vulnerable: true,
            reason: "VULNERABLE — Command Ship offline".into(),
            cmd: Some("5-33138".into()),
            cmd_ambit: "space".into(),
            cmd_hp: Some(6),
            owner_charge: Some(2),
            activate_need: 2,
            ..Default::default()
        }
    }

    fn tollan() -> RaiderFacts {
        RaiderFacts {
            id: "1-4219".into(),
            name: "Tollan-3".into(),
            is_raider: true,
            fleet: "9-4219".into(),
            home: "2-5520".into(),
            at_home: Some(true),
            short_mw: Some(-500_000.0),
            charge: Some(9),
            home_ore: Some(0.0),
            shot: Some(Some(Shot { struct_id: "5-40213".into(), type_name: "Starfighter".into(), per_hit: Some(2), charge: 3, armour_piercing: false })),
            ..Default::default()
        }
    }

    fn pctx() -> PlanCtx {
        PlanCtx { tip: 2_591_353, in_flight: 0, max_raids: 2, sent_before: 0, sieges: true, hash_rate: Some(6.2e6), secs_per_block: 5.28, held: false, signer_paused: false }
    }

    #[test]
    fn a_raid_ticket_reads_lead_window_proof_home_and_signs_the_move() {
        let p = plan_raid(&halcyon(), &tollan(), &pctx(), None);
        assert!(p.refusal.is_none(), "{:?}", p.refusal);
        assert_eq!(p.plan, "Raid 2-8812 · Tollan-3");
        let get = |l: &str| p.effect.iter().find(|e| e["label"] == l).and_then(|e| e["value"].as_str()).map(String::from);
        assert_eq!(get("Lead").unwrap(), "Tollan-3 · online · charge 5 of 5");
        assert_eq!(get("Window").unwrap(), "open · 5-33138 offline · Halcyon can reactivate · charge 2 of 5");
        let proof = get("Proof").unwrap();
        assert!(proof.starts_with("6.2 MH/s · done ~") && proof.ends_with("· shield 37"), "{proof}");
        assert_eq!(get("Home").unwrap(), "2-5520 open while 9-4219 is away · 0 ore at risk");
        assert_eq!(get("Prize").unwrap(), "3,900 ore if it lands");
        assert!(p.gaps.iter().any(|g| g["key"] == "odds"));
        assert_eq!(signs_words(&p.signs), "move 1 · raid proof 1 · 2 signatures");
        assert_eq!(p.sim_seed, "2-8812@2591354");
    }

    /// r24 B15 (C1 item 3): the Orders' 24 h rest gate binds the Orders, not
    /// a hand claim. A target the Raid Order leaves alone as resting still
    /// gets a Raid Ticket that plans, and nothing on the hand path (preview,
    /// target read, send) consults the gate or the rest.
    #[test]
    fn a_hand_raid_on_a_resting_target_plans() {
        let mut c = cand("1-3366", "Calder", "2-8812", 3_900.0, true, "Command Ship offline");
        c.raided_hours_ago = Some(3.0);
        let cfg = AutoRaidConfig::default();
        assert!(gate_only(&c, &cfg, &[]).is_some_and(|g| g.starts_with("resting")), "the Order leaves Calder alone");
        let p = plan_raid(&halcyon(), &tollan(), &pctx(), None);
        assert!(p.refusal.is_none(), "a hand raid on a resting target is refused: {:?}", p.refusal);

        let war = include_str!("war.rs");
        let war = &war[..war.find("#[cfg(test)]").unwrap()];
        let body = |src: &'static str, sig: &str| -> String {
            let at = src.find(sig).unwrap_or_else(|| panic!("{sig}"));
            let rest = &src[at..];
            rest[..rest.find("\n}\n").map(|e| e + 3).unwrap_or(rest.len())].to_string()
        };
        let raid = include_str!("auto_raid.rs");
        for (src, sig) in [
            (war, "pub fn plan_raid("),
            (war, "async fn preview_raid("),
            (war, "async fn target_facts("),
            (raid, "pub async fn raid_now_by("),
            (raid, "async fn dispatch_with("),
            (raid, "pub async fn target_candidate("),
        ] {
            let b = body(src, sig);
            for bad in ["gate(", "gate_now(", "RAID_REST_HOURS", "raided_hours_ago", "skips_rest("] {
                assert!(!b.contains(bad), "{sig} reads `{bad}`: a hand raid would meet the Orders' rest gate");
            }
        }
    }

    #[test]
    fn a_siege_plans_its_first_shot_and_counts_the_hits() {
        let mut t = halcyon();
        t.vulnerable = false;
        t.reason = "shields up (Command Ship online, fleet on station)".into();
        let p = plan_raid(&t, &tollan(), &pctx(), None);
        let first = p.effect.iter().find(|e| e["label"] == "First shot").unwrap()["value"].as_str().unwrap().to_string();
        assert_eq!(first, "Command Ship 5-33138 · 3 hits · charge 3 a shot · one every 3 blocks · Starfighter 5-40213");
        assert_eq!(signs_words(&p.signs), "move 1 · attack 3 · raid proof 1 · 5 signatures");
        assert_eq!(p.plan, "Raid 2-8812 · Tollan-3 · first shot");
        assert_eq!(p.charge.as_ref().unwrap()["to"], 2);
        let mut x = pctx();
        x.sieges = false;
        assert_eq!(plan_raid(&t, &tollan(), &x, None).refusal.unwrap().0, "Raid 2-8812 not sent · shut · Cautious never sieges");
    }

    #[test]
    fn refusals_speak_in_the_acts_voice() {
        let mut t = halcyon();
        t.veto = Some("Protected".into());
        let p = plan_raid(&t, &tollan(), &pctx(), None);
        assert_eq!(p.refusal.unwrap(), ("Raid 2-8812 not sent · Protected".into(), "protected".into()));
        let mut r = tollan();
        r.short_mw = Some(400_000.0);
        assert_eq!(plan_raid(&halcyon(), &r, &pctx(), None).refusal.unwrap().0, "Raid 2-8812 not sent · Tollan-3 dark · needs 0.4KW");
        let mut r = tollan();
        r.shot = Some(None);
        assert_eq!(plan_raid(&halcyon(), &r, &pctx(), None).refusal.unwrap().0, "Raid 2-8812 not sent · Tollan-3 can't reach space");
        let mut x = pctx();
        x.held = true;
        assert_eq!(plan_raid(&halcyon(), &tollan(), &x, None).refusal.unwrap(), ("Raid 2-8812 not sent · Order Raid holding".into(), "held".into()));
        let mut t = halcyon();
        t.occupied_by = Some("9-77".into());
        assert_eq!(plan_raid(&t, &tollan(), &pctx(), None).refusal.unwrap().0, "Raid 2-8812 not sent · one visitor · fleet 9-77 is there");
    }

    #[test]
    fn f11_a_raid_goes_from_wherever_the_fleet_is_and_says_what_it_leaves() {
        // Chain v0.23.0 FleetMove: any planet, owner online, Command Ship present and online.
        let mut r = tollan();
        r.at_home = Some(false);
        r.at = "2-7001".into();
        let p = plan_raid(&halcyon(), &r, &pctx(), None);
        assert!(p.refusal.is_none(), "{:?}", p.refusal);
        let leaves = p.effect.iter().find(|e| e["label"] == "Leaves").unwrap();
        assert_eq!(leaves["value"], "9-4219 moves from 2-7001, not from home");
        assert!(p.effect.iter().all(|e| e["label"] != "Ends"));
        r.heads_raid_at = Some("2-7001".into());
        let p = plan_raid(&halcyon(), &r, &pctx(), None);
        assert_eq!(p.effect.iter().find(|e| e["label"] == "Ends").unwrap()["value"], "its raid on 2-7001 · leaving ends it as retreated");
        // A visitor already there still refuses: one fleet a planet (capacity 1 + locationListExtra, 0 live).
        let mut t = halcyon();
        t.occupied_by = Some("9-77".into());
        assert_eq!(plan_raid(&t, &r, &pctx(), None).refusal.unwrap().1, "occupied");
        // Home: no Leaves row.
        assert!(plan_raid(&halcyon(), &tollan(), &pctx(), None).effect.iter().all(|e| e["label"] != "Leaves"));
    }

    #[test]
    fn a_manual_raid_counts_against_raids_cap() {
        // The Ticket's Effect: a third raid with two in flight and max 2.
        let mut x = pctx();
        x.in_flight = 2;
        let p = plan_raid(&halcyon(), &tollan(), &x, None);
        let row = p.effect.iter().find(|e| e["label"] == "Raid order").unwrap();
        assert_eq!(row["value"], "blocked by raids · 3 in flight, max 2 · until one ends");
        // Live: expeditions registered the one way every raid is (dispatch,
        // raid_now, the Ticket) are what the Order counts.
        let before = auto_raid::in_flight();
        for (i, planet) in ["2-8812", "2-3381", "2-6604"].iter().enumerate() {
            auto_raid::record_expedition(auto_raid::Expedition {
                raider_player: format!("1-99{i}0"),
                fleet_id: format!("9-99{i}0"),
                target_planet: planet.to_string(),
                note: "manual".into(),
                ..Default::default()
            });
        }
        assert_eq!(auto_raid::in_flight(), before + 3);
        let max = before + 2;
        assert_eq!(auto_raid::cap_words(auto_raid::in_flight(), max), format!("{} in flight, max {max}", before + 3));
        for i in 0..3 {
            auto_raid::forget_expedition(&format!("1-99{i}0"));
        }
        let d = crate::mcp::order_book::def("raid").unwrap();
        let row = crate::mcp::order_book::row_of(d, &crate::mcp::order_book::RowInputs { on: true, blocked: Some(auto_raid::cap_words(3, 2)), ..Default::default() });
        assert_eq!((row.state, row.blocked_by.as_deref(), row.blocked_detail.as_deref()), ("blocked", Some("raids"), Some("3 in flight, max 2")));
    }

    #[test]
    fn a_bulk_raid_signs_one_move_and_one_proof_a_planet() {
        let ash = TargetFacts { planet: "2-3381".into(), owner: "1-1902".into(), owner_name: "Ashby".into(), stored_ore: 1_180.0, shield: 30, cmd: Some("5-2".into()), cmd_ambit: "space".into(), cmd_hp: Some(6), activate_need: 2, ..Default::default() };
        let quil = TargetFacts { planet: "2-6604".into(), owner: "1-3127".into(), owner_name: "Quillon".into(), stored_ore: 1_450.0, shield: 30, cmd: Some("5-3".into()), cmd_ambit: "space".into(), cmd_hp: Some(6), activate_need: 2, ..Default::default() };
        let mut oriel = tollan();
        oriel.name = "Oriel-88".into();
        oriel.home = "2-5602".into();
        let mut kade = tollan();
        kade.name = "Kade-17".into();
        kade.home = "2-5611".into();
        let sim = |n: f64| json!({ "lands_first": 12, "of": 20, "expected_ore": n, "net_alpha": n });
        let targets = [(halcyon(), tollan(), sim(2220.0)), (ash, oriel, sim(650.0)), (quil, kade, sim(240.0))];
        let mut pairs = Vec::new();
        for (i, (t, r, s)) in targets.into_iter().enumerate() {
            let mut x = pctx();
            x.sent_before = i;
            let p = plan_raid(&t, &r, &x, Some(&s));
            pairs.push((t, r, p));
        }
        let (label, effect, signs, refusal, _) = plan_bulk(&pairs, &pctx());
        assert!(refusal.is_none());
        assert_eq!(label, "Raid 3 planets · 3 raiders");
        assert_eq!(signs_words(&signs), "move 3 · attack 6 · raid proof 3 · 12 signatures");
        let get = |l: &str| effect.iter().find(|e| e["label"] == l).and_then(|e| e["value"].as_str()).unwrap().to_string();
        assert_eq!(get("Net"), "~3.11kg");
        assert_eq!(get("Home"), "3 windows open while away · 2-5520 · 2-5602 · 2-5611 · 0 ore at risk");
        assert_eq!(get("Raid order"), "blocked by raids · 3 in flight, max 2 · until one ends");
        // A refused pair refuses the Ticket, naming its planet.
        pairs[1].0.veto = Some("Protected".into());
        pairs[1].2 = plan_raid(&pairs[1].0, &pairs[1].1, &pctx(), None);
        let (_, _, _, refusal, _) = plan_bulk(&pairs, &pctx());
        assert_eq!(refusal.unwrap().0, "Raid not sent · 2-3381 · Protected");
    }

    #[test]
    fn net_rows_read_the_simulators_result() {
        let sim = json!({ "lands_first": 12, "of": 20, "expected_ore": 2340.0, "net_alpha": 2220.0,
            "losses": [{ "side": "attacker", "type": "Starfighter", "in": 8, "count": 8, "alpha": 120.0 }, { "side": "defender", "type": "Frigate", "in": 1, "count": 1 }] });
        let (rows, gaps) = net_rows(&sim, 3_900.0);
        assert_eq!(rows[0]["value"], "lands first in 12 of 20");
        assert_eq!(rows[1]["value"], "~2.22kg · ~2,340 ore expected · 3,900 if it lands · loses 1 Starfighter in 8 of 20 (\u{2212}120g)");
        assert!(gaps.is_empty());
        let (rows, gaps) = net_rows(&json!({ "lands_first": 3, "of": 20, "expected_ore": 585.0, "gaps": [{ "key": "net_alpha", "why": "no price for Starfighter" }] }), 3_900.0);
        assert_eq!(rows[1]["label"], "Expected ore");
        assert_eq!(gaps[0]["why"], "no price for Starfighter");
    }

    #[test]
    fn prices_name_ore_from_the_chain_and_leave_unpriced_hulls_a_gap() {
        let types = vec![(3u64, "Starfighter".to_string()), (1, "Command Ship".to_string())];
        let mut set = PricesFile::default();
        set.set.insert("struct:3".into(), SetPrice { alpha: 300.0, at_ms: 5.0, actor: "YOU".into() });
        let rows = price_rows(&types, &set, 9.0);
        assert_eq!(rows[0], json!({ "item": "ore", "name": "Ore", "alpha": 1.0, "source": ORE_SOURCE, "at_ms": 9.0 }));
        assert_eq!(rows[1]["item"], "struct:1");
        assert!(rows[1]["alpha"].is_null() && rows[1]["gap"] == STRUCT_GAP);
        assert_eq!(rows[2], json!({ "item": "struct:3", "type_id": 3, "name": "Starfighter", "alpha": 300.0, "source": "set by YOU", "at_ms": 5.0 }));
        assert_eq!(rows.last().unwrap()["item"], "charge");
        assert_eq!(price_item("Starfighter", &types).as_deref(), Some("struct:3"));
        assert_eq!(price_item("struct:1", &types).as_deref(), Some("struct:1"));
        assert_eq!(price_item("ore", &types), None);
    }

    #[test]
    fn posture_preview_re_gates_the_board_and_names_new_first_picks() {
        let mut cur = AutoRaidConfig::default();
        cur.min_ore = 1_000.0;
        let rival = |p: &str| p == "1-2207" || p == "1-3127";
        let mut board = vec![
            cand("1-3318", "Halcyon", "2-8812", 3_900.0, true, "Command Ship offline"),
            cand("1-1902", "Ashby", "2-3381", 1_180.0, true, "Command Ship offline"),
            cand("1-2207", "Kestrin", "2-5307", 310.0, true, "fleet off-station"),
            cand("1-3127", "Quillon", "2-6604", 1_450.0, false, ""),
        ];
        for c in board.iter_mut() {
            c.score = auto_raid::score(c, &cur);
        }
        let next = posture_config(&cur, &json!({ "posture": "aggressive", "rivals_first": true })).unwrap();
        assert_eq!((next.min_ore, next.min_score, next.give_up_after_mins, next.rivals_first), (1.0, 25.0, 90, true));
        let gate = |c: &Candidate, cfg: &AutoRaidConfig| auto_raid::gate(c, cfg, 0.0).filter(|g| !g.starts_with("vetoed"));
        let (rows, gaps) = posture_rows(&board, &cur, &next, &rival, &gate);
        let get = |l: &str| rows.iter().find(|e| e["label"] == l).and_then(|e| e["value"].as_str()).map(String::from);
        assert_eq!(get("Min ore").unwrap(), "1,000 → 1");
        assert_eq!(get("Min score").unwrap(), "40 → 25");
        assert_eq!(get("Give up after").unwrap(), "60 → 90 min");
        assert_eq!(get("Rivals first").unwrap(), "off → on");
        let first = get("First picks").unwrap();
        assert!(first.ends_with("→ Quillon RIVAL, Kestrin RIVAL") || first.ends_with("→ Kestrin RIVAL, Quillon RIVAL"), "{first}");
        assert!(get("Newly picked").unwrap().contains("Kestrin"));
        assert!(gaps.iter().any(|g| g["key"] == "net"));
        assert!(posture_config(&cur, &json!({ "posture": "reckless" })).is_err());
    }

    #[test]
    fn the_snapshots_simraid_block_carries_power_fleet_and_the_maps_seed() {
        let v = crate::mcp::spectator::simraid_inputs("2-8812", 2_591_354, Some((1_000_000.0, 1_050_000.0)), Some(false));
        assert_eq!(v["owner_capacity_mw"], 1_000_000.0);
        assert_eq!(v["owner_load_mw"], 1_050_000.0);
        assert_eq!(v["defender_fleet_away"], false);
        assert_eq!(v["seed"], "2-8812@2591354");
        assert_eq!(v["block_secs"], crate::chain_clock::block_secs());
        let bare = crate::mcp::spectator::simraid_inputs("2-1", 0, None, None);
        assert!(bare.get("owner_capacity_mw").is_none() && bare.get("defender_fleet_away").is_none(), "unread facts are absent, never 0");
    }

    #[test]
    fn words_and_ranges_follow_the_fixtures() {
        assert_eq!(span_words(11, 13, 5.9), "~65–77 s");
        assert_eq!(span_words(27, 29, 5.28), "~2.5 min");
        assert_eq!(span_words(27, 40, 5.28), "~2.5–3.5 min");
        assert_eq!(lead_number("~\u{2212}290g · x"), Some(-290.0));
        assert_eq!(lead_number("~2,220g"), Some(2220.0));
        assert_eq!(lead_number("~2.22kg · ~2,340 ore expected"), Some(2220.0));
        assert_eq!(lead_number("~2,220 ore"), Some(2220.0));
        assert_eq!(lead_number("~3 hulls"), Some(3.0));
        assert_eq!(lead_number("~2.22Kα"), None, "the old mark is no gram unit");
        assert_eq!(span_words(6, 6, 5.9), "~35 s");
        assert_eq!(rate_words(6.2e6), "6.2 MH/s");
        assert_eq!(whole(-290.4), "\u{2212}290");
        assert_eq!(gate_words("resting — in a raid 10 h ago, off-limits for 14 h more"), "resting · 14 h left");
        assert_eq!(gate_words("target cooldown, 40 min left"), "cooldown · 40 min left");
        assert_eq!(window_of(true, "VULNERABLE — Command Ship destroyed, fleet off-station").kind, "destroyed");
        // The done range is a block range after the clock starts, later
        // for a bigger shield, and none without a rate.
        let a = done_range(37, 100, 101, 6.2e6, 5.28).unwrap();
        let b = done_range(200, 100, 101, 6.2e6, 5.28).unwrap();
        assert!(a.0 <= a.1 && a.0 > 100 && b.0 > a.0, "{a:?} {b:?}");
        assert!(done_range(37, 100, 101, 0.0, 5.28).is_none());
    }
}
