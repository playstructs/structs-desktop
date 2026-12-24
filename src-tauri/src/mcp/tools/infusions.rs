//! Tauri commands backing Team Ops → Industry → **Infusions**.
//!
//! An allocation ROUTES capacity you already have. An infusion CREATES it: you
//! stake Alpha into a reactor and the chain credits you `power × (1 −
//! commission)` of personal `capacity` forever after. Everything on this page
//! follows from four facts that the raw messages do not tell you:
//!
//!  1. **A reactor is a validator.** `MsgReactorInfuse` is a delegation,
//!     `MsgReactorDefuse` an undelegation, `MsgReactorBeginMigration` a
//!     redelegation. So the in-flight state of a removal or a move lives in the
//!     staking module, not in the Infusion record — which carries a `defusing`
//!     total but neither the creation height `MsgReactorCancelDefusion` needs
//!     nor the completion time. Both are read here from `/cosmos/staking/...`.
//!
//!  2. **`ratio` is the reactor's health, and it can be 0.** A jailed or
//!     unbonded validator produces ZERO energy from its infusions; the fuel
//!     stays staked and earns nothing until someone unjails it (and
//!     `MsgReactorRestart` resyncs a reactor whose validator came back below
//!     the active-set cutoff). Four of the galaxy's 42 infusions sit at ratio 0
//!     today, so this is the first thing the page has to show.
//!
//!  3. **Defusing removes capacity IMMEDIATELY and returns the Alpha in four
//!     days.** If that capacity was carrying allocations, the chain brownouts
//!     and DESTROYS them in creation order. Every removal is therefore measured
//!     against the holder's live load before it is signed — the same guard
//!     `power_change_refusal` gives allocations, from the other direction.
//!
//!  4. **Generator infusions are one-way.** `destinationType: "struct"` rows
//!     convert at 2–10 kW/g instead of ~1, but there is no defuse message and a
//!     destroyed generator takes the Alpha with it. They are listed, never
//!     acted on here.
//!
//! Signing goes through the vplayer façade at the holder's own HD index (index
//! 0 derives the primary's key), exactly as `auto_infuse` has done in
//! production — none of these messages is on the primary tx bridge. The signer
//! address is re-derived and compared to the holder's signing address before
//! any write: an infusion record is keyed by ADDRESS, so signing with the
//! wrong key silently acts on the wrong stake.
//!
//! v0.22: liquid Alpha lives in each player's protocol VAULT, so new stake is
//! spent from — and held at — the vault address, selected with `ownerId`.
//! Positions created before the upgrade stay at the signing address and keep
//! `delegatorAddress`. A position is therefore ours when it sits at one of our
//! signing addresses OR its owner (`ownerId`, else `playerId`) is one of our
//! players; the row's own `address` says which selector acts on it.

use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::tools::board_pages::require_trusted;
use crate::mcp::tools::format::{format_alpha, format_power};

/// 1 gram of Alpha = 1e6 ualpha, and `ReactorFuelToEnergyConversion = 1`, so a
/// gram of fuel at ratio 1 is 1e6 mW = 1 kW of power before commission.
const UALPHA_PER_GRAM: f64 = 1_000_000.0;

// ── Pure helpers (unit-tested; these are the rules, not the plumbing) ────────

/// What an infusion of `power_mw` at `commission` credits to the INFUSER.
/// The remainder is the reactor's. Verified against live player 1-194:
/// 13,318,001,349 × 0.96 = 12,785,281,295 of its 144,201,281,295 capacity, the
/// rest being a ratio-2 generator infusion at zero commission.
pub fn capacity_gain_mw(power_mw: f64, commission: f64) -> f64 {
    (power_mw * (1.0 - commission)).floor().max(0.0)
}

/// The owner diversity bonus (v0.22) on a portfolio of per-reactor base power
/// (post-commission, eligible reactors only): effective count `n = S²/Q`,
/// bonus `= floor(S × max × min(1, (n − 1) / target))`. Exact for the chain's
/// figures — reproduces 1-194's live `appliedBonus` of 128,726,655 — but a
/// preview only: the chain's applied bonus is what actually lands.
pub fn diversity_bonus(per_reactor: &[f64], max_bps: f64, target_extra: f64) -> f64 {
    let s: f64 = per_reactor.iter().filter(|p| **p > 0.0).sum();
    let q: f64 = per_reactor.iter().filter(|p| **p > 0.0).map(|p| p * p).sum();
    if s <= 0.0 || q <= 0.0 || target_extra <= 0.0 {
        return 0.0;
    }
    let spread = ((s * s / q - 1.0) / target_extra).clamp(0.0, 1.0);
    (s * (max_bps / 10_000.0) * spread).floor()
}

/// Bonus before and after moving `deltas` (reactor id → base power change) on
/// the owner's portfolio. A concentrated deposit can LOWER the bonus by more
/// than the stake adds.
pub fn bonus_shift(
    portfolio: &std::collections::HashMap<String, f64>,
    deltas: &[(&str, f64)],
    max_bps: f64,
    target_extra: f64,
) -> (f64, f64) {
    let before: Vec<f64> = portfolio.values().copied().collect();
    let mut after = portfolio.clone();
    for (id, d) in deltas {
        let e = after.entry((*id).to_string()).or_insert(0.0);
        *e = (*e + d).max(0.0);
    }
    let after: Vec<f64> = after.values().copied().collect();
    (diversity_bonus(&before, max_bps, target_extra), diversity_bonus(&after, max_bps, target_extra))
}

/// Power an infusion of `fuel_ualpha` would produce at this reactor's `ratio`.
pub fn power_of(fuel_ualpha: f64, ratio: f64) -> f64 {
    fuel_ualpha * ratio
}

/// Why a DEFUSE (or the outbound half of a migration to a dead reactor) must
/// not be signed.
///
/// `capacity_mw`/`load_mw` are the holder's live grid figures. Load here is
/// what the player has allocated OUT — the chain compares exactly those two
/// when it decides to brownout an object and tear down its allocations in
/// creation order, so this is the same arithmetic from the losing side.
pub fn defuse_refusal(
    defuse_ualpha: f64,
    row_fuel_ualpha: f64,
    row_defusing_ualpha: f64,
    capacity_lost_mw: f64,
    capacity_mw: f64,
    load_mw: f64,
) -> Option<String> {
    if !defuse_ualpha.is_finite() || defuse_ualpha <= 0.0 {
        return Some("amount must be more than zero".into());
    }
    let removable = (row_fuel_ualpha - row_defusing_ualpha).max(0.0);
    if defuse_ualpha > removable {
        return Some(format!(
            "only {} is still removable here ({} staked, {} already defusing)",
            format_alpha(removable),
            format_alpha(row_fuel_ualpha),
            format_alpha(row_defusing_ualpha)
        ));
    }
    let projected = capacity_mw - capacity_lost_mw;
    if load_mw > projected {
        return Some(format!(
            "that removes {} of capacity, leaving {} against {} of allocated load. \
             The chain brownouts an object whose load exceeds its capacity and DESTROYS its \
             allocations in creation order — lower your allocations first, or defuse less.",
            format_power(capacity_lost_mw),
            format_power(projected),
            format_power(load_mw)
        ));
    }
    None
}

/// Why an INFUSE must not be signed. Infusing only ever RAISES capacity, so
/// there is no brownout case here — the only hard stop is the wallet.
pub fn infuse_refusal(infuse_ualpha: f64, balance_ualpha: f64) -> Option<String> {
    if !infuse_ualpha.is_finite() || infuse_ualpha <= 0.0 {
        return Some("amount must be more than zero".into());
    }
    if infuse_ualpha > balance_ualpha {
        return Some(format!(
            "that is {} but this player holds {} of liquid Alpha",
            format_alpha(infuse_ualpha),
            format_alpha(balance_ualpha)
        ));
    }
    None
}

/// The staking module caps concurrent unbonding/redelegation entries per
/// (delegator, validator) pair at `max_entries`. Past the cap the chain rejects
/// the message outright, and the operator's only option is to wait one out.
pub fn entries_refusal(in_flight: usize, max_entries: u64, what: &str) -> Option<String> {
    if max_entries > 0 && in_flight as u64 >= max_entries {
        return Some(format!(
            "{in_flight} {what} are already in flight against this reactor and the chain allows \
             {max_entries} — wait for one to complete first"
        ));
    }
    None
}

/// Seconds until an RFC3339 completion time, clamped at 0. `None` when the
/// timestamp is missing or unparseable — the row still renders, without an ETA.
pub fn eta_secs(completion_time: Option<&str>, now_ms: f64) -> Option<i64> {
    let t = completion_time?;
    let parsed = chrono::DateTime::parse_from_rfc3339(t).ok()?;
    Some(((parsed.timestamp_millis() as f64 - now_ms) / 1000.0).max(0.0) as i64)
}

// ── Identity: which addresses are ours, and at which HD index ────────────────

#[derive(Debug, Clone)]
struct Holder {
    player_id: String,
    name: String,
    address: String,
    /// HD index off the shared mnemonic. 0 is the primary.
    index: u32,
}

/// Every address this operator can sign for: the primary at HD index 0, plus
/// every registered virtual player. Keyed by address — an infusion record has
/// no owner field beyond `address`/`playerId`, and the ADDRESS is what the
/// staking module keys on.
fn our_holders() -> Vec<Holder> {
    let mut out: Vec<Holder> = Vec::new();
    if let Ok(gs) = crate::game_state::GAME_STATE.read() {
        let pid = gs.player_id.clone().unwrap_or_default();
        let addr = gs.wallet_address.clone().unwrap_or_default();
        if !pid.is_empty() && !addr.is_empty() {
            let name = crate::mcp::roster_cache::get_row(&pid)
                .map(|r| r.name)
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "primary".into());
            out.push(Holder { player_id: pid, name, address: addr, index: 0 });
        }
    }
    if let Ok(reg) = crate::mcp::virtual_players::REGISTRY.read() {
        for p in &reg.players {
            if p.address.is_empty() {
                continue;
            }
            out.push(Holder {
                player_id: p.player_id.clone().unwrap_or_default(),
                name: p.name.clone(),
                address: p.address.clone(),
                index: p.index,
            });
        }
    }
    out
}

fn holder_for(address: &str) -> Option<Holder> {
    our_holders().into_iter().find(|h| h.address == address)
}

fn holder_by_pid(pid: &str) -> Option<Holder> {
    if pid.is_empty() {
        return None;
    }
    our_holders().into_iter().find(|h| h.player_id == pid)
}

/// The owner a position belongs to: `ownerId` (v0.22), else the legacy
/// `playerId`.
fn row_owner(r: &Value) -> String {
    let get = |k: &str| r.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let owner = get("ownerId");
    if owner.is_empty() { get("playerId") } else { owner }
}

/// Vault address → owner id, for every vault this process has looked up. The
/// chain answers owner → vault only; the reverse is needed when the page hands
/// back a vault-held position's address.
static VAULTS: std::sync::LazyLock<std::sync::Mutex<std::collections::HashMap<String, String>>> =
    std::sync::LazyLock::new(|| std::sync::Mutex::new(std::collections::HashMap::new()));

async fn vault_of(client: &CosmosClient, pid: &str) -> Option<String> {
    let cached = VAULTS
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .iter()
        .find(|(_, owner)| owner.as_str() == pid)
        .map(|(addr, _)| addr.clone());
    if cached.is_some() {
        return cached;
    }
    let (addr, _) = client.vault(pid).await.ok()?;
    VAULTS.lock().unwrap_or_else(|p| p.into_inner()).insert(addr.clone(), pid.to_string());
    Some(addr)
}

/// Who acts for the position at `address`, and whether it is vault-held.
/// A signing address is ours by the registry; a vault address is ours only if
/// the chain confirms it is the vault of one of our players.
async fn resolve_acting(client: &CosmosClient, address: &str) -> Result<(Holder, bool), String> {
    if let Some(h) = holder_for(address) {
        return Ok((h, false));
    }
    let mut owner = VAULTS.lock().unwrap_or_else(|p| p.into_inner()).get(address).cloned();
    if owner.is_none() {
        owner = all_infusions(client)
            .await
            .unwrap_or_default()
            .iter()
            .find(|r| r.get("address").and_then(|a| a.as_str()) == Some(address))
            .map(row_owner);
    }
    let holder = owner
        .as_deref()
        .and_then(holder_by_pid)
        .ok_or_else(|| format!("{address} is not one of this operator's addresses or vaults"))?;
    if vault_of(client, &holder.player_id).await.as_deref() != Some(address) {
        return Err(format!("{address} is not {}'s vault", holder.player_id));
    }
    Ok((holder, true))
}

// ── Chain reads ─────────────────────────────────────────────────────────────

/// Every infusion on the chain. One paged scan: there are a few dozen galaxy
/// wide, and there is no by-address LCD endpoint to narrow it with.
async fn all_infusions(client: &CosmosClient) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let mut key: Option<String> = None;
    for _ in 0..20 {
        let page = client.list_entities("infusion", key.as_deref(), Some(500)).await?;
        if let Some(items) = page.get("Infusion").and_then(|v| v.as_array()) {
            out.extend(items.iter().cloned());
        }
        key = page
            .get("pagination")
            .and_then(|p| p.get("next_key"))
            .and_then(|k| k.as_str())
            .filter(|k| !k.is_empty())
            .map(String::from);
        if key.is_none() {
            break;
        }
    }
    Ok(out)
}

/// Reactors indexed both ways — the page needs id → validator (to sign) and
/// validator → id (to name the validator an unbonding entry points at).
struct Reactors {
    rows: Vec<Value>,
}

impl Reactors {
    fn by_id(&self, id: &str) -> Option<&Value> {
        self.rows.iter().find(|r| r.get("id").and_then(|v| v.as_str()) == Some(id))
    }
    fn by_validator(&self, validator: &str) -> Option<&Value> {
        self.rows
            .iter()
            .find(|r| r.get("validator").and_then(|v| v.as_str()) == Some(validator))
    }
}

async fn reactors(client: &CosmosClient) -> Reactors {
    let rows = client
        .list_entities("reactor", None, Some(500))
        .await
        .ok()
        .and_then(|v| v.get("Reactor").and_then(|r| r.as_array()).cloned())
        .unwrap_or_default();
    Reactors { rows }
}

/// Validator health, keyed by operator address. `jailed` (or any non-bonded
/// status) is what drives an infusion's `ratio` to zero.
async fn validators(client: &CosmosClient) -> std::collections::HashMap<String, Value> {
    let mut out = std::collections::HashMap::new();
    let Ok(v) = client
        .lcd_get("/cosmos/staking/v1beta1/validators?pagination.limit=500")
        .await
    else {
        return out;
    };
    for val in v.get("validators").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
        let Some(op) = val.get("operator_address").and_then(|x| x.as_str()) else {
            continue;
        };
        out.insert(
            op.to_string(),
            json!({
                "moniker": val.pointer("/description/moniker").and_then(|x| x.as_str()).unwrap_or(""),
                "jailed": val.get("jailed").and_then(|x| x.as_bool()).unwrap_or(false),
                "status": val.get("status").and_then(|x| x.as_str()).unwrap_or(""),
                "tokens": num(val.get("tokens")),
                "stake_commission": num(val.pointer("/commission/commission_rates/rate")),
            }),
        );
    }
    out
}

/// `unbonding_time` (the defusion cooldown) and `max_entries` (how many
/// removals or moves may be in flight at once against one reactor).
async fn staking_params(client: &CosmosClient) -> (f64, u64) {
    match client.lcd_get("/cosmos/staking/v1beta1/params").await {
        Ok(v) => {
            let secs = v
                .pointer("/params/unbonding_time")
                .and_then(|x| x.as_str())
                .map(|s| s.trim_end_matches('s').parse::<f64>().unwrap_or(0.0))
                .unwrap_or(0.0);
            let entries = v
                .pointer("/params/max_entries")
                .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
                .unwrap_or(7);
            (secs, entries)
        }
        Err(_) => (0.0, 7),
    }
}

/// In-flight defusions for one address, as `(validator, amount, creation_height)`.
async fn unbonding_for(client: &CosmosClient, address: &str) -> Vec<Value> {
    let path =
        format!("/cosmos/staking/v1beta1/delegators/{address}/unbonding_delegations?pagination.limit=200");
    let Ok(v) = client.lcd_get(&path).await else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for resp in v
        .get("unbonding_responses")
        .and_then(|x| x.as_array())
        .cloned()
        .unwrap_or_default()
    {
        let validator = resp
            .get("validator_address")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        for e in resp.get("entries").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
            out.push(json!({
                "address": address,
                "validator": validator,
                "amount_ualpha": num(e.get("balance")),
                // int64 as a string, and MsgReactorCancelDefusion needs it
                // EXACTLY — it identifies which entry to re-stake.
                "creation_height": e.get("creation_height").and_then(|x| x.as_str()).unwrap_or("0").to_string(),
                "completion_time": e.get("completion_time").and_then(|x| x.as_str()).unwrap_or(""),
            }));
        }
    }
    out
}

/// In-flight migrations for one address.
async fn redelegations_for(client: &CosmosClient, address: &str) -> Vec<Value> {
    let path =
        format!("/cosmos/staking/v1beta1/delegators/{address}/redelegations?pagination.limit=200");
    let Ok(v) = client.lcd_get(&path).await else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for resp in v
        .get("redelegation_responses")
        .and_then(|x| x.as_array())
        .cloned()
        .unwrap_or_default()
    {
        let src = resp
            .pointer("/redelegation/validator_src_address")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let dst = resp
            .pointer("/redelegation/validator_dst_address")
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        for e in resp.get("entries").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
            out.push(json!({
                "address": address,
                "src_validator": src,
                "dst_validator": dst,
                "amount_ualpha": num(e.pointer("/redelegation_entry/initial_balance")),
                "completion_time": e.pointer("/redelegation_entry/completion_time")
                    .and_then(|x| x.as_str()).unwrap_or(""),
            }));
        }
    }
    out
}

/// The holder's live grid figures — `capacity` is what a defusion eats into and
/// `load` is what brownouts when it goes under.
async fn holder_grid_strict(client: &CosmosClient, pid: &str) -> Result<(f64, f64, f64, f64), String> {
    let p = client
        .query_entity("player", pid)
        .await
        .map_err(|e| format!("could not read {pid}'s power: {e}"))?;
    let ga = p.get("gridAttributes");
    Ok((
        num(ga.and_then(|g| g.get("capacity"))),
        num(ga.and_then(|g| g.get("load"))),
        num(ga.and_then(|g| g.get("structsLoad"))),
        num(ga.and_then(|g| g.get("connectionCapacity"))),
    ))
}

/// Display variant: a stale row is still worth showing. NEVER use this to price
/// a change — zeros here would read as "no capacity, no load", and the brownout
/// guard would then refuse (or worse, allow) for the wrong reason.
async fn holder_grid(client: &CosmosClient, pid: &str) -> (f64, f64, f64, f64) {
    holder_grid_strict(client, pid).await.unwrap_or((0.0, 0.0, 0.0, 0.0))
}

async fn liquid_alpha(client: &CosmosClient, address: &str) -> f64 {
    client
        .bank_balances(address)
        .await
        .ok()
        .and_then(|b| {
            b.into_iter()
                .find(|c| c.get("denom").and_then(|d| d.as_str()) == Some("ualpha"))
                .map(|c| num(c.get("amount")))
        })
        .unwrap_or(0.0)
}

/// The owner's reactor portfolio: reactor id → post-commission base power,
/// eligible (ratio > 0) reactor rows only. Generators do not count.
fn portfolio_of(rows: &[Value], owner: &str) -> std::collections::HashMap<String, f64> {
    let mut out = std::collections::HashMap::new();
    for r in rows {
        if row_owner(r) != owner
            || r.get("destinationType").and_then(|v| v.as_str()) != Some("reactor")
            || num(r.get("ratio")) <= 0.0
        {
            continue;
        }
        let id = r.get("destinationId").and_then(|v| v.as_str()).unwrap_or("").to_string();
        *out.entry(id).or_insert(0.0) += capacity_gain_mw(num(r.get("power")), num(r.get("commission")));
    }
    out
}

/// `(maxBonusBps, targetExtraReactors, appliedBonus)` from the chain's owner
/// diversity summary; the current defaults when it cannot be read.
async fn diversity_params(client: &CosmosClient, owner: &str) -> (f64, f64, Option<f64>) {
    match client.lcd_get(&format!("/structs/owner/{owner}/reactor-diversity")).await {
        Ok(v) => (
            Some(num(v.get("maxBonusBps"))).filter(|x| *x > 0.0).unwrap_or(5000.0),
            Some(num(v.get("targetExtraReactors"))).filter(|x| *x > 0.0).unwrap_or(9.0),
            v.pointer("/stored/appliedBonus").map(|b| num(Some(b))),
        ),
        Err(_) => (5000.0, 9.0, None),
    }
}

/// The stake cap's room on a reactor: `(cap_active, external deposit headroom,
/// bonded redelegation headroom)`. An empty headroom means "no cap" (inactive
/// or 100%), reported as `None`.
async fn stake_headroom(client: &CosmosClient, reactor_id: &str) -> (bool, Option<f64>, Option<f64>) {
    let Ok(v) = client.lcd_get(&format!("/structs/reactor/{reactor_id}/stake-share")).await else {
        return (false, None, None);
    };
    let room = |k: &str| {
        v.get(k)
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
            .and_then(|s| s.parse::<f64>().ok())
    };
    (
        v.get("capActive").and_then(|x| x.as_bool()).unwrap_or(false),
        room("externalDepositHeadroom"),
        room("bondedRedelegationHeadroom"),
    )
}

/// Refusal when a reactor's stake cap would reject the inflow.
fn cap_refusal(reactor_id: &str, amount_ualpha: f64, cap: (bool, Option<f64>)) -> Option<String> {
    match cap {
        (true, Some(room)) if amount_ualpha > room => Some(format!(
            "reactor {reactor_id} is at its stake cap: it can take {} more, not {}",
            format_alpha(room),
            format_alpha(amount_ualpha)
        )),
        _ => None,
    }
}

// ── AE (app round 8): the spread bonus and the stake cap, as readings ──────

/// The owner's spread bonus on a portfolio of per-reactor base power, as the
/// chain reads it (types/reactor_diversity.go): `base_mw` (S), `bonus_mw`,
/// `pct` (bonus ÷ S, 0 to max_bps/10,000), `reactors` (how many hold power)
/// and `even` (the effective count S²/Q). Pure.
pub fn spread_summary(per_reactor: &[f64], max_bps: f64, target_extra: f64) -> Value {
    let live: Vec<f64> = per_reactor.iter().copied().filter(|p| *p > 0.0).collect();
    let s: f64 = live.iter().sum();
    let q: f64 = live.iter().map(|p| p * p).sum();
    let bonus = diversity_bonus(&live, max_bps, target_extra);
    json!({
        "base_mw": s,
        "bonus_mw": bonus,
        "pct": if s > 0.0 { bonus / s } else { 0.0 },
        "reactors": live.len(),
        "even": if q > 0.0 { s * s / q } else { 0.0 },
    })
}

/// The portfolio after `deltas` (reactor id → base power change), as a list.
fn portfolio_after(portfolio: &std::collections::HashMap<String, f64>, deltas: &[(&str, f64)]) -> Vec<f64> {
    let mut after = portfolio.clone();
    for (id, d) in deltas {
        let e = after.entry((*id).to_string()).or_insert(0.0);
        *e = (*e + d).max(0.0);
    }
    after.values().copied().collect()
}

/// `spread_before` / `spread_after` facts for a preview. Pure.
fn spread_facts(
    portfolio: &std::collections::HashMap<String, f64>,
    deltas: &[(&str, f64)],
    max_bps: f64,
    target_extra: f64,
) -> (Value, Value) {
    let before: Vec<f64> = portfolio.values().copied().collect();
    (
        spread_summary(&before, max_bps, target_extra),
        spread_summary(&portfolio_after(portfolio, deltas), max_bps, target_extra),
    )
}

/// A reactor's stake-share answer as the page reads it
/// (keeper/query_reactor_stake_share.go): the reactor's bonded tokens, the
/// pool they are measured against, the cap, and the room under it for new
/// Alpha (infuse, keep-in: the pool grows) and for Alpha moved in (the pool
/// stays). An empty headroom means no cap (`null`). Pure.
pub fn stake_share_of(v: &Value) -> Value {
    let int = |k: &str| {
        v.get(k)
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
            .and_then(|s| s.parse::<f64>().ok())
    };
    let tokens = int("validatorTokens");
    let pool = int("stakeDenominator");
    let active = v.get("capActive").and_then(|x| x.as_bool()).unwrap_or(false);
    json!({
        "cap_active": active,
        "cap_bps": v.get("capBps").map(|x| num(Some(x))).unwrap_or(0.0),
        "tokens_ualpha": tokens,
        "pool_ualpha": pool,
        "share": match (tokens, pool) { (Some(t), Some(p)) if p > 0.0 => Some(t / p), _ => None },
        "room_new_ualpha": if active { int("externalDepositHeadroom") } else { None },
        "room_moved_ualpha": if active { int("bondedRedelegationHeadroom") } else { None },
    })
}

/// One reactor's stake share, `None` when it cannot be read.
async fn stake_share(client: &CosmosClient, reactor_id: &str) -> Option<Value> {
    client
        .lcd_get(&format!("/structs/reactor/{reactor_id}/stake-share"))
        .await
        .ok()
        .map(|v| stake_share_of(&v))
}

/// Why a defusion cannot be cancelled (MsgReactorCancelDefusion): refused while
/// the reactor's validator is jailed, and when the Alpha going back in would
/// put it over its stake cap. Pure.
pub fn cancel_refusal(reactor_id: &str, amount_ualpha: f64, jailed: bool, cap: (bool, Option<f64>)) -> Option<String> {
    if !amount_ualpha.is_finite() || amount_ualpha <= 0.0 {
        return Some("amount must be more than zero".into());
    }
    if jailed {
        return Some(format!("reactor {reactor_id} is jailed: a defusion cannot be cancelled while it is"));
    }
    match cap {
        (true, Some(room)) if amount_ualpha > room => Some(format!(
            "reactor {reactor_id} is at its stake cap: it can take {} back, not {} (over by {})",
            format_alpha(room),
            format_alpha(amount_ualpha),
            format_alpha(amount_ualpha - room)
        )),
        _ => None,
    }
}

// ── Where to infuse (v0.22 portfolio planning) ──────────────────────────────

/// One reactor an owner could infuse: its id, the commission new stake would
/// pay, and whether its validator is producing (bonded, not jailed).
#[derive(Clone, Debug)]
pub struct TargetCandidate {
    pub reactor_id: String,
    pub validator: String,
    pub commission: f64,
    pub eligible: bool,
}

/// Every eligible candidate ranked by the owner's NET power change from
/// `amount_ualpha` there (base share plus the change in diversity bonus),
/// best first. Pure.
pub fn rank_targets(
    portfolio: &std::collections::HashMap<String, f64>,
    candidates: &[TargetCandidate],
    amount_ualpha: f64,
    max_bps: f64,
    target_extra: f64,
) -> Vec<(TargetCandidate, f64)> {
    let mut out: Vec<(TargetCandidate, f64)> = candidates
        .iter()
        .filter(|c| c.eligible)
        .map(|c| {
            let gained = capacity_gain_mw(power_of(amount_ualpha, 1.0), c.commission);
            let (before, after) = bonus_shift(portfolio, &[(c.reactor_id.as_str(), gained)], max_bps, target_extra);
            (c.clone(), gained + after - before)
        })
        .collect();
    out.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// `(base gain, bonus change)` in mW for `owner` infusing `amount_ualpha`
/// into `reactor_id` at `commission`. Advisory plans add these instead of
/// pricing the base share alone.
pub async fn infuse_effect(client: &CosmosClient, owner: &str, reactor_id: &str, amount_ualpha: f64, commission: f64) -> Result<(f64, f64), String> {
    let rows = all_infusions(client).await?;
    let portfolio = portfolio_of(&rows, owner);
    let (max_bps, target_extra, _) = diversity_params(client, owner).await;
    let gained = capacity_gain_mw(power_of(amount_ualpha, 1.0), commission);
    let (before, after) = bonus_shift(&portfolio, &[(reactor_id, gained)], max_bps, target_extra);
    Ok((gained, after - before))
}

/// The reactor an automatic infuse of `amount_ualpha` for `owner` should use:
/// `prefer` (the guild's reactor) while it still RAISES the owner's power and
/// its stake cap admits the amount; otherwise the eligible reactor with the
/// best net gain that the cap admits. `None` when no reactor raises power.
/// Returns `(reactor_id, validator, net_mw)`.
pub async fn plan_infuse_target(
    client: &CosmosClient,
    owner: &str,
    amount_ualpha: f64,
    prefer: Option<&str>,
) -> Result<Option<(String, String, f64)>, String> {
    let (rows, reactors, vals) = tokio::join!(all_infusions(client), reactors(client), validators(client));
    let portfolio = portfolio_of(&rows?, owner);
    let (max_bps, target_extra, _) = diversity_params(client, owner).await;
    let candidates: Vec<TargetCandidate> = reactors
        .rows
        .iter()
        .filter_map(|r| {
            let id = r.get("id")?.as_str()?.to_string();
            let validator = r.get("validator")?.as_str()?.to_string();
            let v = vals.get(&validator);
            let eligible = v.is_some_and(|v| {
                !v.get("jailed").and_then(|j| j.as_bool()).unwrap_or(true)
                    && v.get("status").and_then(|s| s.as_str()) == Some("BOND_STATUS_BONDED")
            });
            Some(TargetCandidate { reactor_id: id, validator, commission: num(r.get("defaultCommission")), eligible })
        })
        .collect();
    let ranked = rank_targets(&portfolio, &candidates, amount_ualpha, max_bps, target_extra);
    let admits = |id: String| async move {
        let (active, room, _) = stake_headroom(client, &id).await;
        cap_refusal(&id, amount_ualpha, (active, room)).is_none()
    };
    if let Some(p) = prefer {
        if let Some((c, net)) = ranked.iter().find(|(c, _)| c.reactor_id == p) {
            if *net > 0.0 && admits(c.reactor_id.clone()).await {
                return Ok(Some((c.reactor_id.clone(), c.validator.clone(), *net)));
            }
        }
    }
    for (c, net) in ranked.into_iter().filter(|(_, n)| *n > 0.0).take(5) {
        if admits(c.reactor_id.clone()).await {
            return Ok(Some((c.reactor_id, c.validator, net)));
        }
    }
    Ok(None)
}

/// X3: reactor id → the guilds whose `primaryReactorId` it is, in id order. Pure.
pub fn primary_of(guilds: &[Value]) -> std::collections::HashMap<String, Vec<String>> {
    let mut out: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for g in guilds {
        let reactor = g.get("primaryReactorId").and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
        let id = g.get("id").and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
        if reactor.is_empty() || id.is_empty() {
            continue;
        }
        out.entry(reactor.to_string()).or_default().push(id.to_string());
    }
    for v in out.values_mut() {
        v.sort_by_key(|g| g.split_once('-').and_then(|(_, n)| n.parse::<u64>().ok()).unwrap_or(u64::MAX));
        v.dedup();
    }
    out
}

// ── READ: the whole page in one command ─────────────────────────────────────

/// Everything Industry → Infusions renders: our holdings, what is in flight,
/// the reactor directory to infuse into, and who has Alpha to infuse.
#[tauri::command]
pub async fn mcp_infusions() -> Result<Value, String> {
    let client = CosmosClient::new();
    let holders = our_holders();
    if holders.is_empty() {
        return Err("primary identity not synced yet".into());
    }
    let mut by_address: std::collections::HashMap<String, Holder> =
        holders.iter().map(|h| (h.address.clone(), h.clone())).collect();
    let by_pid: std::collections::HashMap<String, Holder> = holders
        .iter()
        .filter(|h| !h.player_id.is_empty())
        .map(|h| (h.player_id.clone(), h.clone()))
        .collect();

    let (rows, reactors, vals, (unbonding_secs, max_entries), guild_records) = tokio::join!(
        all_infusions(&client),
        reactors(&client),
        validators(&client),
        staking_params(&client),
        // X3: which guilds name each reactor their primary (the guild records' primaryReactorId; the infra cache).
        client.infra_list("guild", "Guild"),
    );
    let rows = rows?;
    let primary = primary_of(&guild_records.unwrap_or_default());

    // Ours only: at one of our signing addresses, or owned by one of our
    // players (a vault-held position). Ids and addresses are compared WHOLE —
    // never by prefix: `1-19` is a prefix of `1-194`.
    let signing: std::collections::HashSet<String> = by_address.keys().cloned().collect();
    let is_ours = |r: &Value| -> bool {
        r.get("address").and_then(|a| a.as_str()).is_some_and(|a| signing.contains(a))
            || by_pid.contains_key(&row_owner(r))
    };
    let mine: Vec<&Value> = rows.iter().filter(|r| is_ours(r)).collect();
    // Vault-held rows name their holder by owner; teach the address map so the
    // rest of the page (names, in-flight state) treats them like any other.
    for r in &mine {
        let addr = r.get("address").and_then(|a| a.as_str()).unwrap_or("");
        if !addr.is_empty() && !by_address.contains_key(addr) {
            if let Some(h) = by_pid.get(&row_owner(r)) {
                VAULTS.lock().unwrap_or_else(|p| p.into_inner()).insert(addr.to_string(), h.player_id.clone());
                by_address.insert(addr.to_string(), h.clone());
            }
        }
    }
    // The primary's vault too: a fully-defused vault position has no row left,
    // but its cooldown is still in flight there.
    if let Some(v) = vault_of(&client, &holders[0].player_id).await {
        by_address.entry(v).or_insert_with(|| holders[0].clone());
    }

    // Grid figures for the players that actually hold something — this is the
    // budget every removal is measured against, so it is read live rather than
    // taken from the roster cache.
    let holder_pids: Vec<String> = {
        let mut seen = std::collections::HashSet::new();
        mine.iter()
            .filter_map(|r| r.get("playerId").and_then(|v| v.as_str()).map(String::from))
            .filter(|p| !p.is_empty() && seen.insert(p.clone()))
            .collect()
    };
    let c = client.clone();
    let grids: std::collections::HashMap<String, (f64, f64, f64, f64)> =
        crate::mcp::loop_util::map_concurrent(holder_pids.clone(), 6, move |pid| {
            let c = c.clone();
            async move {
                let g = holder_grid(&c, &pid).await;
                (pid, g)
            }
        })
        .await
        .into_iter()
        .collect();

    // Generator destinations need a name and a "still alive?" — a destroyed
    // generator took its Alpha with it, and that is the only place the loss
    // shows. Only a handful of rows, so one read each.
    let gen_ids: Vec<String> = mine
        .iter()
        .filter(|r| r.get("destinationType").and_then(|v| v.as_str()) == Some("struct"))
        .filter_map(|r| r.get("destinationId").and_then(|v| v.as_str()).map(String::from))
        .collect();
    let c = client.clone();
    let gens: std::collections::HashMap<String, Value> =
        crate::mcp::loop_util::map_concurrent(gen_ids, 6, move |id| {
            let c = c.clone();
            async move {
                let v = match c.entity("struct", &id).await {
                    Ok(s) => {
                        // The snapshot sends the type as a number, the chain as text.
                        let type_id = match s.pointer("/Struct/type") {
                            Some(Value::String(t)) => t.clone(),
                            Some(Value::Number(n)) => n.to_string(),
                            _ => String::new(),
                        };
                        let name = c
                            .infra_entity("struct_type", &type_id)
                            .await
                            .ok()
                            .and_then(|t| {
                                t.pointer("/StructType/type").and_then(|x| x.as_str()).map(String::from)
                            })
                            .unwrap_or_else(|| format!("type {type_id}"));
                        json!({
                            "name": name,
                            "destroyed": s.pointer("/structAttributes/isDestroyed")
                                .and_then(|x| x.as_bool()).unwrap_or(false),
                            "online": s.pointer("/structAttributes/isOnline")
                                .and_then(|x| x.as_bool()).unwrap_or(false),
                            "location_id": s.pointer("/Struct/locationId")
                                .and_then(|x| x.as_str()).unwrap_or(""),
                        })
                    }
                    Err(e) => json!({ "name": "unreadable", "err": e.to_string() }),
                };
                (id, v)
            }
        })
        .await
        .into_iter()
        .collect();

    // In-flight state, per holding ADDRESS (staking keys on the address, and a
    // defusion is invisible in the Infusion record beyond a `defusing` total).
    let flight_addrs: Vec<String> = {
        let mut seen = std::collections::HashSet::new();
        mine.iter()
            .filter_map(|r| r.get("address").and_then(|v| v.as_str()).map(String::from))
            .chain(
                by_address
                    .iter()
                    .filter(|(a, h)| h.index == 0 && **a != h.address)
                    .map(|(a, _)| a.clone()),
            )
            .filter(|a| seen.insert(a.clone()))
            .collect()
    };
    let c = client.clone();
    let flight: Vec<(Vec<Value>, Vec<Value>)> =
        crate::mcp::loop_util::map_concurrent(flight_addrs.clone(), 6, move |addr| {
            let c = c.clone();
            async move {
                let (u, r) = tokio::join!(unbonding_for(&c, &addr), redelegations_for(&c, &addr));
                (u, r)
            }
        })
        .await;

    let now_ms = crate::hasher::types::now_millis();
    let name_of = |addr: &str| -> (String, String, i64) {
        by_address
            .get(addr)
            .map(|h| (h.player_id.clone(), h.name.clone(), h.index as i64))
            .unwrap_or_else(|| (String::new(), addr.to_string(), -1))
    };
    let label_validator = |v: &str| -> (String, String) {
        let rid = reactors
            .by_validator(v)
            .and_then(|r| r.get("id").and_then(|x| x.as_str()))
            .unwrap_or("")
            .to_string();
        let moniker = vals
            .get(v)
            .and_then(|x| x.get("moniker"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        (rid, moniker)
    };

    let mut pending = Vec::new();
    let mut migrations = Vec::new();
    for (u, r) in flight {
        for e in u {
            let addr = e.get("address").and_then(|x| x.as_str()).unwrap_or("");
            let validator = e.get("validator").and_then(|x| x.as_str()).unwrap_or("");
            let (pid, name, idx) = name_of(addr);
            let (rid, moniker) = label_validator(validator);
            pending.push(json!({
                "address": addr, "player_id": pid, "player_name": name, "hd_index": idx,
                "validator": validator, "reactor_id": rid, "moniker": moniker,
                "amount_ualpha": e.get("amount_ualpha").and_then(|x| x.as_f64()).unwrap_or(0.0),
                "creation_height": e.get("creation_height").and_then(|x| x.as_str()).unwrap_or("0"),
                "completion_time": e.get("completion_time").and_then(|x| x.as_str()).unwrap_or(""),
                "eta_secs": eta_secs(e.get("completion_time").and_then(|x| x.as_str()), now_ms),
            }));
        }
        for e in r {
            let addr = e.get("address").and_then(|x| x.as_str()).unwrap_or("");
            let src = e.get("src_validator").and_then(|x| x.as_str()).unwrap_or("");
            let dst = e.get("dst_validator").and_then(|x| x.as_str()).unwrap_or("");
            let (pid, name, idx) = name_of(addr);
            let (src_rid, src_mon) = label_validator(src);
            let (dst_rid, dst_mon) = label_validator(dst);
            migrations.push(json!({
                "address": addr, "player_id": pid, "player_name": name, "hd_index": idx,
                "src_validator": src, "dst_validator": dst,
                "src_reactor_id": src_rid, "dst_reactor_id": dst_rid,
                "src_moniker": src_mon, "dst_moniker": dst_mon,
                "amount_ualpha": e.get("amount_ualpha").and_then(|x| x.as_f64()).unwrap_or(0.0),
                "completion_time": e.get("completion_time").and_then(|x| x.as_str()).unwrap_or(""),
                "eta_secs": eta_secs(e.get("completion_time").and_then(|x| x.as_str()), now_ms),
            }));
        }
    }

    // ── The holdings themselves ──
    let mut infusions = Vec::new();
    let (mut t_fuel, mut t_power, mut t_defusing, mut t_dead, mut t_commission) =
        (0.0, 0.0, 0.0, 0.0, 0.0);
    for r in &mine {
        let dest_type = r.get("destinationType").and_then(|v| v.as_str()).unwrap_or("");
        let dest_id = r.get("destinationId").and_then(|v| v.as_str()).unwrap_or("");
        let address = r.get("address").and_then(|v| v.as_str()).unwrap_or("");
        let fuel = num(r.get("fuel"));
        let power = num(r.get("power"));
        let commission = num(r.get("commission"));
        let ratio = num(r.get("ratio"));
        let defusing = num(r.get("defusing"));
        // v0.22: a disabled generator keeps its fuel and ratio but its row
        // `power` is 0 — it earns nothing, exactly like a ratio-0 reactor row.
        let generator_disabled = r.get("generatorDisabled").and_then(|v| v.as_bool()).unwrap_or(false);
        let dead = ratio == 0.0 || generator_disabled;
        let (pid, name, idx) = name_of(address);
        let vault_held = by_address.get(address).is_some_and(|h| h.address != address);
        let is_reactor = dest_type == "reactor";
        let gain = capacity_gain_mw(power, commission);
        let reactor = if is_reactor { reactors.by_id(dest_id) } else { None };
        let validator = reactor
            .and_then(|x| x.get("validator"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string();
        let vinfo = vals.get(&validator);
        let gen = gens.get(dest_id);
        let (cap, load, structs_load, cap_secondary) =
            grids.get(&pid).copied().unwrap_or((0.0, 0.0, 0.0, 0.0));

        t_fuel += fuel;
        t_power += gain;
        t_defusing += defusing;
        t_commission += power - gain;
        if dead {
            t_dead += fuel;
        }

        infusions.push(json!({
            "key": format!("{dest_id}|{address}"),
            "destination_type": dest_type,
            "destination_id": dest_id,
            "destination_label": if is_reactor {
                let m = vinfo.and_then(|x| x.get("moniker")).and_then(|x| x.as_str()).unwrap_or("");
                if m.is_empty() { dest_id.to_string() } else { format!("{dest_id} · {m}") }
            } else {
                let n = gen.and_then(|g| g.get("name")).and_then(|x| x.as_str()).unwrap_or("generator");
                format!("{dest_id} · {n}")
            },
            "guild_id": reactor.and_then(|x| x.get("guildId")).and_then(|x| x.as_str()).unwrap_or(""),
            "primary_of": if is_reactor { primary.get(dest_id).cloned().unwrap_or_default() } else { Vec::new() },
            "validator": validator,
            "moniker": vinfo.and_then(|x| x.get("moniker")).and_then(|x| x.as_str()).unwrap_or(""),
            "validator_jailed": vinfo.and_then(|x| x.get("jailed")).and_then(|x| x.as_bool()).unwrap_or(false),
            "validator_status": vinfo.and_then(|x| x.get("status")).and_then(|x| x.as_str()).unwrap_or(""),
            "player_id": pid,
            "player_name": name,
            "hd_index": idx,
            "address": address,
            "vault_held": vault_held,
            "fuel_ualpha": fuel,
            "power_mw": power,
            "capacity_mw": gain,
            "commission": commission,
            "commission_mw": power - gain,
            "ratio": ratio,
            "defusing_ualpha": defusing,
            // ratio 0 = the validator is jailed or unbonded: this fuel is
            // staked and producing nothing at all.
            "dead": dead,
            "generator_disabled": generator_disabled,
            // Generator infusions have no defuse message and no migration.
            "reversible": is_reactor,
            "destroyed": gen.and_then(|g| g.get("destroyed")).and_then(|x| x.as_bool()).unwrap_or(false),
            "holder_grid": {
                "capacity_mw": cap, "load_mw": load,
                "structs_load_mw": structs_load, "capacity_secondary_mw": cap_secondary,
                "allocatable_mw": (cap - load).max(0.0),
            },
        }));
    }
    // Biggest stake first, dead ones ahead of everything: a ratio-0 row is
    // Alpha earning literally nothing and it is the action to take today.
    infusions.sort_by(|a, b| {
        let dead = |v: &Value| v.get("dead").and_then(|x| x.as_bool()).unwrap_or(false);
        dead(b)
            .cmp(&dead(a))
            .then(
                num(b.get("fuel_ualpha"))
                    .partial_cmp(&num(a.get("fuel_ualpha")))
                    .unwrap_or(std::cmp::Ordering::Equal),
            )
    });

    // ── The reactor directory (every legal infusion destination) ──
    let mut our_stake: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    let mut infuser_count: std::collections::HashMap<String, u64> =
        std::collections::HashMap::new();
    for r in &rows {
        let Some(d) = r.get("destinationId").and_then(|v| v.as_str()) else { continue };
        *infuser_count.entry(d.to_string()).or_insert(0) += 1;
        if is_ours(r) {
            *our_stake.entry(d.to_string()).or_insert(0.0) += num(r.get("fuel"));
        }
    }
    let guild_id = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.guild_id.clone())
        .unwrap_or_default();
    // What one more gram is worth to the primary at each reactor (v0.22):
    // the base share plus the change in its diversity bonus — negative where
    // more stake would concentrate the portfolio enough to LOWER power.
    let primary_pid = holders[0].player_id.clone();
    let portfolio = portfolio_of(&rows, &primary_pid);
    let (max_bps, target_extra, _) = diversity_params(&client, &primary_pid).await;
    let net_per_gram = |id: &str, commission: f64, producing: bool| -> Option<f64> {
        producing.then(|| {
            let gained = capacity_gain_mw(power_of(UALPHA_PER_GRAM, 1.0), commission);
            let (before, after) = bonus_shift(&portfolio, &[(id, gained)], max_bps, target_extra);
            gained + after - before
        })
    };
    // AE: each reactor's stake share (its bonded tokens against the pool, and
    // the room under the stake cap for new Alpha and for Alpha moved in).
    let c = client.clone();
    let shares: std::collections::HashMap<String, Value> = crate::mcp::loop_util::map_concurrent(
        reactors
            .rows
            .iter()
            .filter_map(|r| r.get("id").and_then(|v| v.as_str()).map(String::from))
            .collect::<Vec<_>>(),
        8,
        move |id| {
            let c = c.clone();
            async move {
                let v = stake_share(&c, &id).await;
                (id, v)
            }
        },
    )
    .await
    .into_iter()
    .filter_map(|(id, v)| v.map(|v| (id, v)))
    .collect();
    let mut reactor_rows: Vec<Value> = reactors
        .rows
        .iter()
        .map(|r| {
            let id = r.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let validator = r.get("validator").and_then(|v| v.as_str()).unwrap_or("");
            let vinfo = vals.get(validator);
            json!({
                "stake": shares.get(id).cloned(),
                "id": id,
                "validator": validator,
                "guild_id": r.get("guildId").and_then(|v| v.as_str()).unwrap_or(""),
                "is_our_guild": r.get("guildId").and_then(|v| v.as_str()) == Some(guild_id.as_str()),
                // X3: the guilds whose primary reactor this is (ids; the page names them).
                "primary_of": primary.get(id).cloned().unwrap_or_default(),
                "commission": num(r.get("defaultCommission")),
                "moniker": vinfo.and_then(|x| x.get("moniker")).and_then(|x| x.as_str()).unwrap_or(""),
                "jailed": vinfo.and_then(|x| x.get("jailed")).and_then(|x| x.as_bool()).unwrap_or(false),
                "status": vinfo.and_then(|x| x.get("status")).and_then(|x| x.as_str()).unwrap_or(""),
                "stake_commission": vinfo.map(|x| num(x.get("stake_commission"))).unwrap_or(0.0),
                "our_fuel_ualpha": our_stake.get(id).copied().unwrap_or(0.0),
                "infusers": infuser_count.get(id).copied().unwrap_or(0),
                "net_mw_per_gram": net_per_gram(
                    id,
                    num(r.get("defaultCommission")),
                    vinfo.is_some_and(|v| {
                        !v.get("jailed").and_then(|j| j.as_bool()).unwrap_or(true)
                            && v.get("status").and_then(|s| s.as_str()) == Some("BOND_STATUS_BONDED")
                    }),
                ),
            })
        })
        .collect();
    // Our guild's reactor first, then the cheapest commission — that ordering
    // IS the advice ("infuse your guild's reactor; pick the lowest commission").
    reactor_rows.sort_by(|a, b| {
        let ours = |v: &Value| v.get("is_our_guild").and_then(|x| x.as_bool()).unwrap_or(false);
        ours(b)
            .cmp(&ours(a))
            .then(
                num(a.get("commission"))
                    .partial_cmp(&num(b.get("commission")))
                    .unwrap_or(std::cmp::Ordering::Equal),
            )
    });

    // ── Who could infuse: roster players holding liquid Alpha ──
    // The roster cache already carries per-player Alpha, so this costs nothing.
    // Joined to the registry for the address + HD index we would sign with.
    let mut candidates: Vec<Value> = Vec::new();
    for h in &holders {
        if h.player_id.is_empty() {
            continue;
        }
        let row = crate::mcp::roster_cache::get_row(&h.player_id);
        let alpha = row.as_ref().map(|r| r.alpha_ualpha).unwrap_or(0.0);
        if alpha <= 0.0 && h.index != 0 {
            continue;
        }
        candidates.push(json!({
            "player_id": h.player_id,
            "name": h.name,
            "address": h.address,
            "hd_index": h.index,
            "alpha_ualpha": alpha,
            "capacity_mw": row.as_ref().map(|r| r.capacity).unwrap_or(0.0),
            "load_mw": row.as_ref().map(|r| r.load).unwrap_or(0.0),
        }));
    }
    candidates.sort_by(|a, b| {
        num(b.get("alpha_ualpha"))
            .partial_cmp(&num(a.get("alpha_ualpha")))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    candidates.truncate(50);

    let cfg = crate::mcp::auto_infuse::get();
    // The owner diversity bonus the chain applies on top of the reactors' base
    // power (v0.22): capacity no single infusion row accounts for, so a list
    // of sources can name it instead of showing an unexplained remainder.
    let (_, _, diversity_bonus) = diversity_params(&client, &holders[0].player_id).await;
    // AE: the primary's spread bonus now, and the portfolio and parameters it
    // is worked from, so a page can price any amount into any reactor.
    let mut spread = spread_summary(&portfolio.values().copied().collect::<Vec<_>>(), max_bps, target_extra);
    if let Some(m) = spread.as_object_mut() {
        m.insert("applied_mw".into(), json!(diversity_bonus));
        m.insert("max_bps".into(), json!(max_bps));
        m.insert("target_extra".into(), json!(target_extra));
        m.insert("portfolio".into(), json!(portfolio));
    }
    Ok(json!({
        "diversity_bonus_mw": diversity_bonus,
        "spread": spread,
        "player_id": holders[0].player_id,
        "address": holders[0].address,
        "guild_id": guild_id,
        "infusions": infusions,
        "pending": pending,
        "migrations": migrations,
        "reactors": reactor_rows,
        "candidates": candidates,
        "totals": {
            "fuel_ualpha": t_fuel,
            "capacity_mw": t_power,
            "commission_mw": t_commission,
            "defusing_ualpha": t_defusing,
            "dead_fuel_ualpha": t_dead,
            "holders": flight_addrs.len(),
        },
        "unbonding_secs": unbonding_secs,
        "max_entries": max_entries,
        // The auto-rule that already infuses the primary's excess, so the page
        // can say why Alpha keeps leaving the wallet on its own.
        "auto_infuse": { "enabled": cfg.enabled, "keep_grams": cfg.keep_grams,
                         "interval_secs": cfg.interval_secs },
        "ualpha_per_gram": UALPHA_PER_GRAM,
    }))
}

// ── PREVIEW: what a change does, and why it would be refused ────────────────

/// Dry-run one infuse / defuse / migrate. ALWAYS called before the writer, and
/// the writer re-runs it, so a stale page cannot slip a bad amount past.
///
/// `op` is "infuse" | "defuse" | "migrate"; `destination_id` is the reactor
/// acted on and `target_id` the migration destination.
#[tauri::command]
pub async fn mcp_infusion_preview(
    op: String,
    address: String,
    destination_id: String,
    target_id: Option<String>,
    amount_ualpha: f64,
) -> Result<Value, String> {
    let client = CosmosClient::new();
    let (holder, _) = resolve_acting(&client, &address).await?;
    // New stake is spent from — and held at — the holder's vault (v0.22), so
    // an infuse is priced against the vault whatever address the page passed.
    let address = if op == "infuse" {
        vault_of(&client, &holder.player_id)
            .await
            .ok_or_else(|| format!("could not resolve {}'s vault", holder.player_id))?
    } else {
        address
    };
    let reactors = reactors(&client).await;
    let vals = validators(&client).await;
    let (unbonding_secs, max_entries) = staking_params(&client).await;

    let reactor = reactors
        .by_id(&destination_id)
        .ok_or_else(|| format!("no reactor {destination_id}"))?
        .clone();
    let validator = reactor.get("validator").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let commission = num(reactor.get("defaultCommission"));

    // The existing holding at this destination, if any — `ratio` is only known
    // from a live infusion, so a first infusion into a reactor is priced at the
    // reactor's own health instead.
    let existing = client
        .query_entity("infusion", &format!("{destination_id}/{address}"))
        .await
        .ok()
        .and_then(|v| v.get("Infusion").cloned());
    let row_fuel = existing.as_ref().map(|r| num(r.get("fuel"))).unwrap_or(0.0);
    let row_defusing = existing.as_ref().map(|r| num(r.get("defusing"))).unwrap_or(0.0);
    let row_commission = existing
        .as_ref()
        .map(|r| num(r.get("commission")))
        .unwrap_or(commission);
    let ratio = existing.as_ref().map(|r| num(r.get("ratio"))).unwrap_or(1.0);

    let vinfo = vals.get(&validator);
    let jailed = vinfo.and_then(|x| x.get("jailed")).and_then(|x| x.as_bool()).unwrap_or(false);
    let status = vinfo
        .and_then(|x| x.get("status"))
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let bonded = status == "BOND_STATUS_BONDED";

    // Strict: every refusal below is arithmetic against these four numbers, so
    // a failed read must stop the preview rather than quietly become zeros.
    let (capacity, load, structs_load, cap_secondary) =
        holder_grid_strict(&client, &holder.player_id).await?;
    let mut warnings: Vec<String> = Vec::new();
    let mut facts = json!({});
    let refusal: Option<String>;

    // The owner's portfolio decides the diversity bonus, which every change
    // below moves — sometimes against the stake (v0.22).
    let portfolio = portfolio_of(&all_infusions(&client).await.unwrap_or_default(), &holder.player_id);
    let (max_bps, target_extra, applied_bonus) = diversity_params(&client, &holder.player_id).await;

    match op.as_str() {
        "infuse" => {
            let balance = liquid_alpha(&client, &address).await;
            let (cap_active, external_room, _) = stake_headroom(&client, &destination_id).await;
            // A first infusion into a reactor whose validator is down produces
            // nothing at all until it is unjailed — that is not a refusal (the
            // Alpha is recoverable) but it IS the whole decision.
            if jailed || !bonded {
                warnings.push(format!(
                    "reactor {destination_id}'s validator is {} — infusions there produce ZERO \
                     energy until it is back in the active set",
                    if jailed { "JAILED".to_string() } else { format!("{status} (not bonded)") }
                ));
            }
            if ratio == 0.0 && existing.is_some() {
                warnings.push(
                    "your existing infusion here is already at ratio 0 (earning nothing)".into(),
                );
            }
            // The honest rate, not the nominal one. An existing holding already
            // knows its ratio (0 if the validator is down); a first infusion is
            // priced at 1 into a healthy reactor and at 0 into a dead one —
            // promising ~96% of a jailed reactor's fuel back as capacity would
            // be the page telling the exact lie it exists to prevent.
            let effective_ratio = match (&existing, jailed || !bonded) {
                (Some(_), _) => ratio,
                (None, false) => 1.0,
                (None, true) => 0.0,
            };
            let power = power_of(amount_ualpha, effective_ratio);
            let gained = capacity_gain_mw(power, commission);
            let (bonus_before, bonus_after) =
                bonus_shift(&portfolio, &[(destination_id.as_str(), gained)], max_bps, target_extra);
            let net = gained + bonus_after - bonus_before;
            refusal = infuse_refusal(amount_ualpha, balance)
                .or_else(|| cap_refusal(&destination_id, amount_ualpha, (cap_active, external_room)))
                .or_else(|| {
                    (net < 0.0).then(|| {
                        format!(
                            "that LOWERS {}'s power by {}: it adds {} here but                              concentrates the portfolio, cutting the diversity bonus by {} —                              infuse a different reactor",
                            holder.name,
                            format_power(-net),
                            format_power(gained),
                            format_power(bonus_before - bonus_after)
                        )
                    })
                });
            facts = json!({
                "balance_ualpha": balance,
                "balance_after_ualpha": (balance - amount_ualpha).max(0.0),
                "gained_mw": gained,
                "bonus_before_mw": bonus_before,
                "bonus_after_mw": bonus_after,
                "bonus_applied_mw": applied_bonus,
                "bonus_change_mw": bonus_after - bonus_before,
                "net_mw": net,
                "ratio": effective_ratio,
                "commission_mw": power - gained,
                "commission": commission,
                "capacity_mw": capacity,
                "capacity_after_mw": capacity + net,
                "load_mw": load,
                "headroom_after_mw": (capacity + net - load).max(0.0),
                "online_after": (load + structs_load) <= (capacity + net + cap_secondary),
                "stake_cap_headroom_ualpha": if cap_active { external_room } else { None },
                // AE: the spread bonus now → after, and the room left under the cap.
                "spread_before": spread_facts(&portfolio, &[], max_bps, target_extra).0,
                "spread_after": spread_facts(&portfolio, &[(destination_id.as_str(), gained)], max_bps, target_extra).1,
                "stake_cap_active": cap_active,
                "stake_cap_room_after_ualpha": if cap_active { external_room.map(|r| r - amount_ualpha) } else { None },
            });
        }
        "defuse" => {
            // The capacity that leaves is the share this fuel was crediting —
            // its OWN locked commission, which may differ from the reactor's
            // current default.
            let base_lost = capacity_gain_mw(power_of(amount_ualpha, ratio), row_commission);
            let (bonus_before, bonus_after) =
                bonus_shift(&portfolio, &[(destination_id.as_str(), -base_lost)], max_bps, target_extra);
            // What actually leaves: the base share, plus or minus the bonus —
            // trimming a concentrated reactor can even RAISE the bonus.
            let lost = base_lost + bonus_before - bonus_after;
            refusal = if existing.is_none() {
                Some(format!("no infusion from {address} into {destination_id}"))
            } else {
                match defuse_refusal(amount_ualpha, row_fuel, row_defusing, lost, capacity, load) {
                    Some(why) => Some(why),
                    None => {
                        let in_flight = unbonding_for(&client, &address)
                            .await
                            .iter()
                            .filter(|e| {
                                e.get("validator").and_then(|x| x.as_str()) == Some(&validator)
                            })
                            .count();
                        entries_refusal(in_flight, max_entries, "defusions")
                    }
                }
            };
            if ratio == 0.0 {
                warnings.push(
                    "this infusion is at ratio 0, so defusing costs you no capacity — it is \
                     already producing nothing"
                        .into(),
                );
            }
            facts = json!({
                "staked_ualpha": row_fuel,
                "already_defusing_ualpha": row_defusing,
                "base_lost_mw": base_lost,
                "bonus_before_mw": bonus_before,
                "bonus_after_mw": bonus_after,
                "bonus_applied_mw": applied_bonus,
                "bonus_change_mw": bonus_after - bonus_before,
                "capacity_lost_mw": lost,
                "spread_before": spread_facts(&portfolio, &[], max_bps, target_extra).0,
                "spread_after": spread_facts(&portfolio, &[(destination_id.as_str(), -base_lost)], max_bps, target_extra).1,
                "capacity_mw": capacity,
                "capacity_after_mw": (capacity - lost).max(0.0),
                "load_mw": load,
                "headroom_after_mw": capacity - lost - load,
                "online_after": (load + structs_load) <= (capacity - lost + cap_secondary),
                "cooldown_secs": unbonding_secs,
            });
        }
        "migrate" => {
            let to_id = target_id.clone().unwrap_or_default();
            let to = reactors
                .by_id(&to_id)
                .ok_or_else(|| format!("no reactor {to_id}"))?
                .clone();
            let to_validator = to.get("validator").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let to_commission = num(to.get("defaultCommission"));
            let to_info = vals.get(&to_validator);
            let to_jailed =
                to_info.and_then(|x| x.get("jailed")).and_then(|x| x.as_bool()).unwrap_or(false);
            let to_status = to_info
                .and_then(|x| x.get("status"))
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
            let to_ratio = if to_jailed || to_status != "BOND_STATUS_BONDED" { 0.0 } else { 1.0 };
            let lost = capacity_gain_mw(power_of(amount_ualpha, ratio), row_commission);
            let gained = capacity_gain_mw(power_of(amount_ualpha, to_ratio), to_commission);
            let (bonus_before, bonus_after) = bonus_shift(
                &portfolio,
                &[(destination_id.as_str(), -lost), (to_id.as_str(), gained)],
                max_bps,
                target_extra,
            );
            let bonus_change = bonus_after - bonus_before;
            let (cap_active, _, redelegation_room) = stake_headroom(&client, &to_id).await;

            refusal = if existing.is_none() {
                Some(format!("no infusion from {address} into {destination_id}"))
            } else if to_id == destination_id {
                Some("source and destination reactor are the same".into())
            } else if amount_ualpha <= 0.0 {
                Some("amount must be more than zero".into())
            } else if amount_ualpha > (row_fuel - row_defusing).max(0.0) {
                Some(format!(
                    "only {} is movable here ({} staked, {} already defusing)",
                    format_alpha((row_fuel - row_defusing).max(0.0)),
                    format_alpha(row_fuel),
                    format_alpha(row_defusing)
                ))
            } else if let Some(why) = cap_refusal(&to_id, amount_ualpha, (cap_active, redelegation_room)) {
                Some(why)
            } else {
                // A migration is a swap, so it only brownouts when the
                // destination is worth LESS than the source (a dead validator,
                // a fatter commission, or a more concentrated portfolio).
                let net = gained - lost + bonus_change;
                if net < 0.0 && load > capacity + net {
                    Some(format!(
                        "that destination pays {} less than the source, leaving {} \
                         against {} of allocated load — the chain would brownout and \
                         DESTROY your allocations in creation order",
                        format_power(-net),
                        format_power(capacity + net),
                        format_power(load)
                    ))
                } else {
                    let in_flight = redelegations_for(&client, &address)
                        .await
                        .iter()
                        .filter(|e| {
                            e.get("dst_validator").and_then(|x| x.as_str()) == Some(&to_validator)
                        })
                        .count();
                    entries_refusal(in_flight, max_entries, "migrations")
                }
            };
            if to_jailed || to_status != "BOND_STATUS_BONDED" {
                warnings.push(format!(
                    "reactor {to_id}'s validator is {} — moving there produces ZERO energy until \
                     it is back in the active set",
                    if to_jailed { "JAILED".to_string() } else { to_status.clone() }
                ));
            }
            if to_commission > row_commission {
                warnings.push(format!(
                    "commission rises from {:.1}% to {:.1}% on the moved fuel",
                    row_commission * 100.0,
                    to_commission * 100.0
                ));
            }
            facts = json!({
                "staked_ualpha": row_fuel,
                "from_reactor": destination_id, "to_reactor": to_id,
                "from_commission": row_commission, "to_commission": to_commission,
                "capacity_lost_mw": lost, "capacity_gained_mw": gained,
                "bonus_before_mw": bonus_before, "bonus_after_mw": bonus_after,
                "bonus_applied_mw": applied_bonus,
                "bonus_change_mw": bonus_change,
                "net_mw": gained - lost + bonus_change,
                "spread_before": spread_facts(&portfolio, &[], max_bps, target_extra).0,
                "spread_after": spread_facts(
                    &portfolio,
                    &[(destination_id.as_str(), -lost), (to_id.as_str(), gained)],
                    max_bps,
                    target_extra,
                ).1,
                "stake_cap_active": cap_active,
                "stake_cap_headroom_ualpha": if cap_active { redelegation_room } else { None },
                "stake_cap_room_after_ualpha": if cap_active { redelegation_room.map(|r| r - amount_ualpha) } else { None },
                "capacity_mw": capacity,
                "capacity_after_mw": (capacity - lost + gained + bonus_change).max(0.0),
                "load_mw": load,
                "headroom_after_mw": capacity - lost + gained + bonus_change - load,
                "cooldown_secs": unbonding_secs,
            });
        }
        // AE: KEEP IT IN (MsgReactorCancelDefusion) — the Alpha goes back into
        // this reactor, so the chain checks the jail and the stake cap as for
        // new Alpha (keeper/reactor_stake_cap.go: "including cancellation").
        "cancel" => {
            let (cap_active, external_room, _) = stake_headroom(&client, &destination_id).await;
            let effective_ratio = if jailed || !bonded { 0.0 } else if existing.is_some() { ratio } else { 1.0 };
            let gained = capacity_gain_mw(power_of(amount_ualpha, effective_ratio), row_commission);
            let (bonus_before, bonus_after) =
                bonus_shift(&portfolio, &[(destination_id.as_str(), gained)], max_bps, target_extra);
            let net = gained + bonus_after - bonus_before;
            refusal = cancel_refusal(&destination_id, amount_ualpha, jailed, (cap_active, external_room));
            if !jailed && !bonded {
                warnings.push(format!(
                    "reactor {destination_id}'s validator is {status} (not bonded) — the Alpha goes back in \
                     but produces ZERO energy until it is back in the active set"
                ));
            }
            let room_after = if cap_active { external_room.map(|r| r - amount_ualpha) } else { None };
            facts = json!({
                "jailed": jailed,
                "gained_mw": gained,
                "bonus_before_mw": bonus_before,
                "bonus_after_mw": bonus_after,
                "bonus_applied_mw": applied_bonus,
                "bonus_change_mw": bonus_after - bonus_before,
                "net_mw": net,
                "ratio": effective_ratio,
                "commission": row_commission,
                "capacity_mw": capacity,
                "capacity_after_mw": capacity + net,
                "load_mw": load,
                "headroom_after_mw": capacity + net - load,
                "spread_before": spread_facts(&portfolio, &[], max_bps, target_extra).0,
                "spread_after": spread_facts(&portfolio, &[(destination_id.as_str(), gained)], max_bps, target_extra).1,
                "stake_cap_active": cap_active,
                "stake_cap_headroom_ualpha": if cap_active { external_room } else { None },
                "stake_cap_room_after_ualpha": room_after,
                "over_cap_ualpha": room_after.filter(|r| *r < 0.0).map(|r| -r),
            });
        }
        other => return Err(format!("unknown op '{other}' (infuse, defuse, migrate or cancel)")),
    }

    // v0.22: the SIGNING KEY must hold the operation's bit itself; a grant on
    // the player object no longer stands in for it. A key without it is a
    // certain rejection, so it refuses (an unreadable record does not).
    let (need, label) = match op.as_str() {
        "infuse" | "cancel" => (crate::mcp::send_guard::perm::TOKEN_INFUSE, "token-infuse"),
        "migrate" => (crate::mcp::send_guard::perm::TOKEN_MIGRATE, "token-migrate"),
        _ => (crate::mcp::send_guard::perm::TOKEN_DEFUSE, "token-defuse"),
    };
    let refusal = match refusal {
        Some(r) => Some(r),
        None => crate::mcp::send_guard::signer_lacks(&holder.address, need, label)
            .await
            .map(|why| format!("{}: {why}", holder.name)),
    };

    Ok(json!({
        "ok": refusal.is_none(),
        "refusal": refusal,
        "warnings": warnings,
        "op": op,
        "player_id": holder.player_id,
        "player_name": holder.name,
        "hd_index": holder.index,
        "address": address,
        "validator": validator,
        "amount_ualpha": amount_ualpha,
        "facts": facts,
    }))
}

// ── WRITES ──────────────────────────────────────────────────────────────────

/// Re-derive the signer for `index` and prove it is the address we mean to act
/// as. An infusion record is keyed by ADDRESS: if HD index 0 does not derive
/// the primary's on-chain address (it does not on a second-device install —
/// see [[sweep_null_counterparty_burn]]), signing anyway would defuse a
/// DIFFERENT stake, or create a second infusion nobody is tracking.
async fn verify_signer(
    app: &tauri::AppHandle,
    index: u32,
    expect_address: &str,
) -> Result<(), String> {
    let derived = crate::mcp::vplayer_bridge::call(app, "derive", json!({ "index": index }), 20)
        .await
        .map_err(|e| format!("could not derive the signing key for HD index {index}: {e}"))?;
    let addr = derived
        .get("address")
        .and_then(|a| a.as_str())
        .unwrap_or_default();
    if addr != expect_address {
        return Err(format!(
            "refusing to sign: HD index {index} derives {addr}, but this infusion belongs to \
             {expect_address}"
        ));
    }
    Ok(())
}

/// Which stake a reactor message acts on: a vault-held position (and every new
/// infuse) by `ownerId`, a pre-v0.22 position at a signing address by
/// `delegatorAddress`. Never both — an explicit delegator must match the
/// selected vault, and the signing address is not it.
fn with_selector(mut payload: Value, holder: &Holder, address: &str, vault: bool) -> Value {
    if let Some(m) = payload.as_object_mut() {
        if vault {
            m.insert("ownerId".into(), json!(holder.player_id));
        } else {
            m.insert("delegatorAddress".into(), json!(address));
        }
    }
    payload
}

/// What stake a signed message acts on.
#[derive(Clone, Copy, PartialEq)]
enum Stake {
    /// The position at the given address (defuse, migrate, cancel).
    AtPosition,
    /// New stake from the holder's vault (infuse).
    FromVault,
    /// None — the message carries no delegator (reactor restart).
    Unused,
}

/// Sign one reactor message as the holder of `address`, after checking that
/// the key we would sign with really is the holder's.
async fn sign_as(
    app: &tauri::AppHandle,
    address: &str,
    type_url: &str,
    payload: Value,
    context: &str,
    stake: Stake,
) -> Result<String, String> {
    let client = CosmosClient::new();
    let (holder, vault_held) = resolve_acting(&client, address).await?;
    verify_signer(app, holder.index, &holder.address).await?;
    let payload = match stake {
        Stake::Unused => payload,
        _ => with_selector(payload, &holder, address, stake == Stake::FromVault || vault_held),
    };
    let res = crate::mcp::tx_retry::sign_with_retry(app, holder.index, type_url, payload, context)
        .await?;
    Ok(res
        .get("transactionHash")
        .and_then(|h| h.as_str())
        .unwrap_or("(pending)")
        .to_string())
}

fn coin(amount_ualpha: f64) -> Value {
    json!({ "denom": "ualpha", "amount": (amount_ualpha.round() as u64).to_string() })
}

/// An infusion act's one line: whoever is acting, naming the reactors and
/// players its words carry, a notice.
pub(crate) fn infusion_line(words: String) -> crate::mcp::feed::FeedLine {
    let l = crate::mcp::feed::FeedLine::acting(words).sev(crate::mcp::feed::Severity::Notice).naming_ids();
    match l.refs.iter().find(|r| r.kind == "reactor").cloned() {
        Some(r) => l.about(r),
        None => l.about(crate::mcp::feed::Ref::system("power", "Power")),
    }
}

/// A reactor restart's one line: whoever is acting, about the reactor.
fn restart_line(reactor_id: &str) -> crate::mcp::feed::FeedLine {
    crate::mcp::feed::FeedLine::acting(format!("restarted reactor {reactor_id} from live staking"))
        .about(crate::mcp::feed::Ref::new("reactor", reactor_id, None))
        .sev(crate::mcp::feed::Severity::Notice)
}

/// Stake Alpha into a reactor. Raises the holder's own capacity by
/// `power × (1 − commission)`; the remainder is the reactor's.
#[tauri::command]
pub async fn mcp_infusion_infuse(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    address: String,
    reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_infusion_infuse_impl(app, address, reactor_id, amount_ualpha).await
}

pub async fn mcp_infusion_infuse_impl(
    app: tauri::AppHandle,
    address: String,
    reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    infuse_as(app, address, reactor_id, amount_ualpha, "board:infuse").await
}

/// Infuse under a context head: `board:infuse` for a window, `auto_infuse`
/// for the Infuse Order's room rule (its infusions are that Order's, not YOU's).
pub async fn infuse_as(
    app: tauri::AppHandle,
    address: String,
    reactor_id: String,
    amount_ualpha: f64,
    context_head: &str,
) -> Result<Value, String> {
    let preview = mcp_infusion_preview(
        "infuse".into(),
        address.clone(),
        reactor_id.clone(),
        None,
        amount_ualpha,
    )
    .await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(format!(
            "refused: {}",
            preview.get("refusal").and_then(|v| v.as_str()).unwrap_or("unsafe change")
        ));
    }
    let validator = preview.get("validator").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if validator.is_empty() {
        return Err(format!("reactor {reactor_id} has no validator address"));
    }
    let tx = crate::mcp::feed::reported(
        "Infuse",
        crate::mcp::feed::Severity::Notice,
        sign_as(
            &app,
            &address,
            "/structs.structs.MsgReactorInfuse",
            json!({
                "validatorAddress": validator,
                "amount": coin(amount_ualpha),
            }),
            &format!("{context_head}:{}", preview["player_id"].as_str().unwrap_or("")),
            Stake::FromVault,
        ),
        |_| infusion_line(
            format!(
                "{} infused {} into reactor {reactor_id}",
                preview["player_name"].as_str().unwrap_or("a player"),
                format_alpha(amount_ualpha)
            ),
        ),
    )
    .await?;
    Ok(json!({ "ok": true, "tx": tx, "preview": preview }))
}

/// Begin removing staked Alpha. The capacity goes NOW; the Alpha comes back
/// after the chain's unbonding cooldown (four days on this chain).
#[tauri::command]
pub async fn mcp_infusion_defuse(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    address: String,
    reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_infusion_defuse_impl(app, address, reactor_id, amount_ualpha).await
}

pub async fn mcp_infusion_defuse_impl(
    app: tauri::AppHandle,
    address: String,
    reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    let preview = mcp_infusion_preview(
        "defuse".into(),
        address.clone(),
        reactor_id.clone(),
        None,
        amount_ualpha,
    )
    .await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(format!(
            "refused: {}",
            preview.get("refusal").and_then(|v| v.as_str()).unwrap_or("unsafe change")
        ));
    }
    let validator = preview.get("validator").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let tx = crate::mcp::feed::reported(
        "Defuse",
        crate::mcp::feed::Severity::Notice,
        sign_as(
            &app,
            &address,
            "/structs.structs.MsgReactorDefuse",
            json!({
                "validatorAddress": validator,
                "amount": coin(amount_ualpha),
            }),
            &format!("board:defuse:{}", preview["player_id"].as_str().unwrap_or("")),
            Stake::AtPosition,
        ),
        |_| infusion_line(
            format!(
                "{} started defusing {} from reactor {reactor_id}",
                preview["player_name"].as_str().unwrap_or("a player"),
                format_alpha(amount_ualpha)
            ),
        ),
    )
    .await?;
    Ok(json!({ "ok": true, "tx": tx, "preview": preview }))
}

/// Move staked Alpha from one reactor to another without an unbonding wait —
/// the capacity follows the stake, repriced at the destination's commission.
#[tauri::command]
pub async fn mcp_infusion_migrate(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    address: String,
    from_reactor_id: String,
    to_reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_infusion_migrate_impl(app, address, from_reactor_id, to_reactor_id, amount_ualpha).await
}

pub async fn mcp_infusion_migrate_impl(
    app: tauri::AppHandle,
    address: String,
    from_reactor_id: String,
    to_reactor_id: String,
    amount_ualpha: f64,
) -> Result<Value, String> {
    let preview = mcp_infusion_preview(
        "migrate".into(),
        address.clone(),
        from_reactor_id.clone(),
        Some(to_reactor_id.clone()),
        amount_ualpha,
    )
    .await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(format!(
            "refused: {}",
            preview.get("refusal").and_then(|v| v.as_str()).unwrap_or("unsafe change")
        ));
    }
    let client = CosmosClient::new();
    let reactors = reactors(&client).await;
    let src = reactors
        .by_id(&from_reactor_id)
        .and_then(|r| r.get("validator"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let dst = reactors
        .by_id(&to_reactor_id)
        .and_then(|r| r.get("validator"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if src.is_empty() || dst.is_empty() {
        return Err("could not resolve both reactors' validator addresses".into());
    }
    let tx = crate::mcp::feed::reported(
        "Migrate",
        crate::mcp::feed::Severity::Notice,
        sign_as(
            &app,
            &address,
            "/structs.structs.MsgReactorBeginMigration",
            json!({
                "validatorSrcAddress": src,
                "validatorDstAddress": dst,
                "amount": coin(amount_ualpha),
            }),
            &format!("board:migrate:{}", preview["player_id"].as_str().unwrap_or("")),
            Stake::AtPosition,
        ),
        |_| infusion_line(
            format!(
                "{} is migrating {} from reactor {from_reactor_id} to {to_reactor_id}",
                preview["player_name"].as_str().unwrap_or("a player"),
                format_alpha(amount_ualpha)
            ),
        ),
    )
    .await?;
    Ok(json!({ "ok": true, "tx": tx, "preview": preview }))
}

/// Re-stake a defusion that is still in its cooldown. `creation_height`
/// identifies WHICH unbonding entry — the staking module keys on it, so it must
/// come from the pending row, never be guessed.
#[tauri::command]
pub async fn mcp_infusion_cancel_defusion(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    address: String,
    validator: String,
    amount_ualpha: f64,
    creation_height: String,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_infusion_cancel_defusion_impl(app, address, validator, amount_ualpha, creation_height).await
}

pub async fn mcp_infusion_cancel_defusion_impl(
    app: tauri::AppHandle,
    address: String,
    validator: String,
    amount_ualpha: f64,
    creation_height: String,
) -> Result<Value, String> {
    if amount_ualpha <= 0.0 {
        return Err("amount must be more than zero".into());
    }
    if creation_height.trim().is_empty() || creation_height.parse::<u64>().is_err() {
        return Err(format!(
            "'{creation_height}' is not a block height — it identifies which defusion to cancel \
             and must come from the pending row"
        ));
    }
    // AE: the same checks the page priced it with — refused while the reactor
    // is jailed or when it would put the reactor over its stake cap.
    let reactor_id = reactors(&CosmosClient::new())
        .await
        .by_validator(&validator)
        .and_then(|r| r.get("id").and_then(|x| x.as_str()).map(String::from))
        .ok_or_else(|| format!("no reactor for validator {validator}"))?;
    let preview = mcp_infusion_preview("cancel".into(), address.clone(), reactor_id, None, amount_ualpha).await?;
    if preview.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        return Err(format!(
            "refused: {}",
            preview.get("refusal").and_then(|v| v.as_str()).unwrap_or("unsafe change")
        ));
    }
    let tx = crate::mcp::feed::reported(
        "Cancel defusion",
        crate::mcp::feed::Severity::Notice,
        sign_as(
            &app,
            &address,
            "/structs.structs.MsgReactorCancelDefusion",
            json!({
                "validatorAddress": validator,
                "amount": coin(amount_ualpha),
                "creationHeight": creation_height,
            }),
            "board:cancel_defusion",
            Stake::AtPosition,
        ),
        |_| infusion_line(
            format!(
                "cancelled a defusion of {} (height {creation_height})",
                format_alpha(amount_ualpha)
            ),
        ),
    )
    .await?;
    Ok(json!({ "ok": true, "tx": tx }))
}

/// Resync a reactor from live staking. Permissionless — it only writes state
/// derived from the staking module — and it is the fix for a reactor whose
/// validator was unjailed but never rebonded, which leaves every infusion in it
/// stuck at ratio 0.
#[tauri::command]
pub async fn mcp_infusion_restart(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    reactor_id: String,
) -> Result<Value, String> {
    require_trusted(&window)?;
    mcp_infusion_restart_impl(app, reactor_id).await
}

pub async fn mcp_infusion_restart_impl(
    app: tauri::AppHandle,
    reactor_id: String,
) -> Result<Value, String> {
    let client = CosmosClient::new();
    let reactors = reactors(&client).await;
    let validator = reactors
        .by_id(&reactor_id)
        .and_then(|r| r.get("validator"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if validator.is_empty() {
        return Err(format!("no reactor {reactor_id}"));
    }
    let address = crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.wallet_address.clone())
        .unwrap_or_default();
    let tx = crate::mcp::feed::reported(
        "Restart",
        crate::mcp::feed::Severity::Notice,
        sign_as(
            &app,
            &address,
            "/structs.structs.MsgReactorRestart",
            json!({ "validatorAddress": validator }),
            "board:reactor_restart",
            Stake::Unused,
        ),
        |_| restart_line(&reactor_id),
    )
    .await?;
    Ok(json!({ "ok": true, "tx": tx }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reactor_names_the_guilds_it_is_primary_of() {
        // X3: guild records as the chain serves them; ids compared whole (3-1 is not 3-12).
        let guilds = vec![
            json!({ "id": "0-12", "primaryReactorId": "3-1" }),
            json!({ "id": "0-2", "primaryReactorId": "3-1" }),
            json!({ "id": "0-1", "primaryReactorId": "3-12" }),
            json!({ "id": "0-7", "primaryReactorId": "" }),
            json!({ "id": "0-8" }),
        ];
        let p = primary_of(&guilds);
        assert_eq!(p.get("3-1"), Some(&vec!["0-2".to_string(), "0-12".to_string()]));
        assert_eq!(p.get("3-12"), Some(&vec!["0-1".to_string()]));
        assert_eq!(p.len(), 2, "a guild with no primary names nothing");
    }

    #[test]
    fn targets_rank_by_net_gain_and_skip_dead_reactors() {
        // A heavy reactor beside many light ones: topping up the heavy one
        // LOSES power, so it must rank below a light one, and a jailed
        // reactor is never offered.
        let mut pf = std::collections::HashMap::new();
        pf.insert("3-0".to_string(), 2e9);
        for i in 1..=25 {
            pf.insert(format!("3-{i}"), 2e8);
        }
        let c = |id: &str, eligible: bool| TargetCandidate {
            reactor_id: id.into(), validator: format!("v{id}"), commission: 0.0, eligible,
        };
        let ranked = rank_targets(&pf, &[c("3-0", true), c("3-1", true), c("3-99", false)], 5e8, 5000.0, 9.0);
        assert_eq!(ranked.len(), 2, "the jailed reactor is not a target");
        assert_eq!(ranked[0].0.reactor_id, "3-1");
        assert!(ranked[0].1 > 0.0 && ranked[1].1 < 0.0, "{ranked:?}");
    }

    #[test]
    fn diversity_bonus_matches_the_chain() {
        // Live 1-194, 2026-11-01: 3-1 and 3-3 at 4% commission.
        let p = [2_319_001_349.0 * 0.96f64, 1_000_000_000.0 * 0.96];
        let p = [p[0].floor(), p[1].floor()];
        assert_eq!(diversity_bonus(&p, 5000.0, 9.0), 128_726_655.0);
        // One reactor: no bonus. Ten equal: the full 50%.
        assert_eq!(diversity_bonus(&[1e9], 5000.0, 9.0), 0.0);
        assert_eq!(diversity_bonus(&[1e9; 10], 5000.0, 9.0), 5e9);
    }

    #[test]
    fn a_concentrated_deposit_can_cost_more_bonus_than_it_adds() {
        // One heavy reactor beside many light ones: topping up the heavy one
        // concentrates the portfolio enough that total power FALLS.
        let mut pf = std::collections::HashMap::new();
        pf.insert("3-0".to_string(), 2e9);
        for i in 1..=25 {
            pf.insert(format!("3-{i}"), 2e8);
        }
        let (before, after) = bonus_shift(&pf, &[("3-0", 5e8)], 5000.0, 9.0);
        assert!(5e8 + after - before < 0.0, "net {} must be negative", 5e8 + after - before);
        // The same stake into a light reactor raises it.
        let (b2, a2) = bonus_shift(&pf, &[("3-1", 5e8)], 5000.0, 9.0);
        assert!(5e8 + a2 - b2 > 0.0);
    }

    #[test]
    fn spread_summary_reads_like_the_chain() {
        // AE: one reactor +0%, two even +5.6% (×1/9 of 50%), ten even the full 50%.
        let one = spread_summary(&[27.3e9], 5000.0, 9.0);
        assert_eq!((one["pct"].as_f64(), one["reactors"].as_u64()), (Some(0.0), Some(1)));
        let two = spread_summary(&[1e9, 1e9, 0.0], 5000.0, 9.0);
        assert_eq!(two["reactors"], 2);
        assert!((two["pct"].as_f64().unwrap() - 0.5 / 9.0).abs() < 1e-9, "{two}");
        assert!((two["even"].as_f64().unwrap() - 2.0).abs() < 1e-9);
        assert_eq!(spread_summary(&[1e9; 10], 5000.0, 9.0)["pct"], 0.5);
        assert_eq!(spread_summary(&[], 5000.0, 9.0)["pct"], 0.0);
        // Half of 27.3 MW moved to a second reactor: +5.6%.
        let mut pf = std::collections::HashMap::new();
        pf.insert("3-12".to_string(), 27.3e9);
        let (b, a) = spread_facts(&pf, &[("3-12", -13.65e9), ("3-2", 13.65e9)], 5000.0, 9.0);
        assert_eq!(b["pct"], 0.0);
        assert!((a["pct"].as_f64().unwrap() - 0.0556).abs() < 1e-3, "{a}");
    }

    #[test]
    fn stake_share_reads_room_only_under_an_active_cap() {
        let v = json!({ "reactorId": "3-12", "validatorTokens": "1070000000000", "stakeDenominator": "3570000000000",
            "capBps": "3000", "capActive": true, "externalDepositHeadroom": "900000000", "bondedRedelegationHeadroom": "630000000" });
        let s = stake_share_of(&v);
        assert_eq!(s["room_new_ualpha"], 900000000.0);
        assert_eq!(s["room_moved_ualpha"], 630000000.0);
        assert_eq!(s["cap_bps"], 3000.0);
        assert!((s["share"].as_f64().unwrap() - 0.29972).abs() < 1e-4);
        let off = stake_share_of(&json!({ "validatorTokens": "5", "stakeDenominator": "10", "capActive": false }));
        assert!(off["room_new_ualpha"].is_null() && off["room_moved_ualpha"].is_null());
        assert_eq!(off["share"], 0.5);
        let full = stake_share_of(&json!({ "capActive": true, "externalDepositHeadroom": "0", "bondedRedelegationHeadroom": "" }));
        assert_eq!(full["room_new_ualpha"], 0.0);
        assert!(full["room_moved_ualpha"].is_null(), "empty = no cap");
        assert!(full["share"].is_null(), "unread tokens are absent, not zero");
    }

    #[test]
    fn keep_it_in_is_refused_while_jailed_or_over_the_cap() {
        assert!(cancel_refusal("3-12", 2e8, true, (false, None)).unwrap().contains("jailed"));
        let over = cancel_refusal("3-12", 2e8, false, (true, Some(0.0))).unwrap();
        assert!(over.contains("stake cap") && over.contains("over by"), "{over}");
        assert!(cancel_refusal("3-12", 2e8, false, (true, Some(9e8))).is_none());
        assert!(cancel_refusal("3-12", 2e8, false, (false, Some(0.0))).is_none(), "inactive cap");
        assert!(cancel_refusal("3-12", 0.0, false, (false, None)).is_some());
    }

    #[test]
    fn stake_cap_refuses_only_above_live_headroom() {
        assert!(cap_refusal("3-1", 5e6, (true, Some(4e6))).is_some());
        assert!(cap_refusal("3-1", 3e6, (true, Some(4e6))).is_none());
        assert!(cap_refusal("3-1", 5e9, (false, Some(1.0))).is_none(), "inactive cap");
        assert!(cap_refusal("3-1", 5e9, (true, None)).is_none(), "empty = no cap");
    }

    #[test]
    fn portfolio_counts_eligible_reactor_rows_of_the_owner_only() {
        let rows = vec![
            json!({ "destinationType": "reactor", "destinationId": "3-1", "playerId": "1-9", "ownerId": "", "power": "100", "commission": "0.04", "ratio": "1" }),
            json!({ "destinationType": "reactor", "destinationId": "3-1", "playerId": "1-9", "ownerId": "1-9", "power": "100", "commission": "0.04", "ratio": "1" }),
            json!({ "destinationType": "reactor", "destinationId": "3-2", "playerId": "1-9", "ownerId": "", "power": "100", "commission": "0", "ratio": "0" }),
            json!({ "destinationType": "struct", "destinationId": "5-1", "playerId": "1-9", "ownerId": "", "power": "100", "commission": "0", "ratio": "2" }),
            json!({ "destinationType": "reactor", "destinationId": "3-1", "playerId": "1-90", "ownerId": "", "power": "100", "commission": "0", "ratio": "1" }),
        ];
        let pf = portfolio_of(&rows, "1-9");
        assert_eq!(pf.len(), 1);
        assert_eq!(pf["3-1"], 192.0);
    }

    #[test]
    fn row_owner_prefers_owner_id_then_player_id() {
        assert_eq!(row_owner(&json!({ "ownerId": "0-5", "playerId": "1-9" })), "0-5");
        assert_eq!(row_owner(&json!({ "ownerId": "", "playerId": "1-9" })), "1-9");
        assert_eq!(row_owner(&json!({})), "");
    }

    #[test]
    fn selector_is_owner_id_for_vault_stake_and_address_for_legacy() {
        let h = Holder { player_id: "1-194".into(), name: "p".into(), address: "structs1sign".into(), index: 0 };
        let vault = with_selector(json!({ "validatorAddress": "v" }), &h, "structs1vault", true);
        assert_eq!(vault["ownerId"], "1-194");
        assert!(vault.get("delegatorAddress").is_none(), "an explicit delegator would have to match the vault");
        let legacy = with_selector(json!({ "validatorAddress": "v" }), &h, "structs1sign", false);
        assert_eq!(legacy["delegatorAddress"], "structs1sign");
        assert!(legacy.get("ownerId").is_none());
    }

    #[test]
    fn capacity_split_matches_live_player() {
        // Live 1-194 (2026-08-26): a 13,318,001,349 ualpha reactor infusion at
        // 4% plus a ratio-2 generator infusion of 65,708,000,000 at 0%, and the
        // player's capacity reads 144,201,281,295.
        let reactor = capacity_gain_mw(power_of(13_318_001_349.0, 1.0), 0.04);
        let generator = capacity_gain_mw(power_of(65_708_000_000.0, 2.0), 0.0);
        assert_eq!(reactor, 12_785_281_295.0);
        assert_eq!(generator, 131_416_000_000.0);
        assert_eq!(reactor + generator, 144_201_281_295.0);
    }

    #[test]
    fn defuse_that_would_brownout_is_refused() {
        // Capacity 144.2 GW carrying 123 GW of allocations. Removing the whole
        // generator stake (131.4 GW) drops capacity under the load.
        let why = defuse_refusal(
            65_708_000_000.0, 65_708_000_000.0, 0.0,
            131_416_000_000.0, 144_201_281_295.0, 123_000_000_000.0,
        );
        assert!(why.expect("must refuse").contains("DESTROYS its allocations"));
        // The reactor half is small enough to leave the load covered.
        assert!(defuse_refusal(
            13_318_001_349.0, 13_318_001_349.0, 0.0,
            12_785_281_295.0, 144_201_281_295.0, 123_000_000_000.0,
        )
        .is_none());
    }

    #[test]
    fn cannot_defuse_more_than_is_left_after_a_pending_defusion() {
        let why = defuse_refusal(5_000_000.0, 6_000_000.0, 2_000_000.0, 0.0, 1e12, 0.0);
        assert!(why.expect("must refuse").contains("still removable"));
        // Exactly the remainder is fine.
        assert!(defuse_refusal(4_000_000.0, 6_000_000.0, 2_000_000.0, 0.0, 1e12, 0.0).is_none());
    }

    #[test]
    fn zero_and_negative_amounts_are_refused_on_both_sides() {
        assert!(infuse_refusal(0.0, 1e9).is_some());
        assert!(infuse_refusal(-1.0, 1e9).is_some());
        assert!(defuse_refusal(0.0, 1e9, 0.0, 0.0, 1e12, 0.0).is_some());
        assert!(infuse_refusal(2e9, 1e9).expect("over balance").contains("liquid Alpha"));
    }

    #[test]
    fn entry_cap_is_reported_before_the_chain_rejects() {
        assert!(entries_refusal(6, 7, "defusions").is_none());
        assert!(entries_refusal(7, 7, "defusions").expect("at cap").contains("7"));
    }

    #[test]
    fn eta_is_clamped_and_survives_a_missing_timestamp() {
        let now = 1_700_000_000_000.0;
        assert_eq!(eta_secs(Some("2023-11-14T22:13:20Z"), now), Some(0)); // exactly now
        assert_eq!(eta_secs(Some("2023-11-14T21:13:20Z"), now), Some(0)); // past → 0
        assert_eq!(eta_secs(Some("2023-11-14T23:13:20Z"), now), Some(3600));
        assert_eq!(eta_secs(None, now), None);
        assert_eq!(eta_secs(Some(""), now), None);
    }
}
