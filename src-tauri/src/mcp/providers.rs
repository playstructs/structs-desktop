//! Selling energy: the providers a player owns, what they hold and who buys
//! from them, and every way to run one after the energy card's "Sell" made
//! it — collect earnings, change the contract limits or who may buy, delete.
//!
//! Price (chain v0.24): `rate` buys `rateCapacity` milliwatts for one block, so
//! a rental costs `(capacity / rateCapacity) × blocks × rate` and its capacity
//! is a whole multiple of `rateCapacity`. Both are fixed for a provider's life.
//!
//! Money (`provider_cache.go`):
//! - A provider has two pools: COLLATERAL (buyers' prepayments, released to
//!   the provider as blocks of service elapse) and EARNINGS (released money
//!   waiting to be collected).
//! - Withdraw checkpoints first (moves everything earned up to now from
//!   collateral to earnings), then sends the whole earnings pool to the
//!   OWNER'S VAULT when no destination is named — so the pool balance shown
//!   here is a floor on what a withdraw collects.
//! - Delete closes open agreements at the provider's cancellation penalty, 32 a
//!   transaction (chain v0.24). While any are left the provider is `closing`:
//!   it takes no new business and cannot be reopened. The last one drains both
//!   pools into the owner's vault; what cannot be paid out in one go is left
//!   under a recovery record, which `recover` collects.
//! - `reserveSetAside`: the chain could not verify this provider's books at an
//!   upgrade. It takes no new business and pays its owner nothing until the last
//!   agreement is gone.
//!
//! Permissions: withdraw needs ProviderWithdraw, limit/policy changes Update,
//! delete Delete — each on the signing key itself (v0.22) and as standing on
//! the provider (the owner has it).

use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::founders::Signer;
use crate::mcp::guild_admin::bits;
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::send_guard::signer_lacks;

/// One provider action, ready to preview or sign.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub type_url: &'static str,
    pub payload: Value,
    pub key_bits: u64,
    pub summary: String,
}

pub const ACTIONS: &[&str] = &["withdraw", "capacity_min", "capacity_max", "duration_min", "duration_max", "access", "delete", "recover"];

/// Agreements one `MsgProviderDelete` settles at most (chain v0.24).
pub const DELETE_BATCH: usize = 32;

/// The milliwatts one payment of a provider's rate covers for a block. 1 where
/// the record gives none: every provider older than chain v0.24.
pub fn rate_capacity(provider: &Value) -> u64 {
    (num(provider.get("rateCapacity")) as u64).max(1)
}

/// What `capacity` mW costs for `blocks` at `rate` per `per` mW, in the rate's
/// base units (`Provider.Quote`). `None` for a capacity the chain would not
/// price (not a whole multiple), or one past what fits. Pure.
pub fn quote(capacity: u64, blocks: u64, rate: u128, per: u64) -> Option<u128> {
    let per = per.max(1);
    (capacity > 0 && capacity % per == 0).then_some(())?;
    ((capacity / per) as u128).checked_mul(blocks as u128)?.checked_mul(rate)
}

/// Whether `payer`'s vault covers `cost` of `denom`, before anything is signed:
/// the chain takes a rental's whole price when it opens. A vault that could not
/// be read refuses nothing; the chain decides.
pub async fn can_pay(client: &CosmosClient, payer: &str, denom: &str, cost: u128) -> Result<(), String> {
    let coins = async { client.bank_balances(&client.vault(payer).await?.0).await }.await;
    coins.map_or(Ok(()), |c| covers(&c, denom, cost))
}

/// Pure: [`can_pay`] on the balances as the bank module lists them (a coin it
/// does not list is none of it).
fn covers(coins: &[Value], denom: &str, cost: u128) -> Result<(), String> {
    let held = coins.iter().find(|c| c["denom"] == denom).map_or(Some(0), |c| c["amount"].as_str()?.parse::<u128>().ok());
    match held {
        Some(h) if h < cost => Err(format!("it costs {} and you hold {} · nothing was paid", coins_text(cost, denom), coins_text(h, denom))),
        _ => Ok(()),
    }
}

/// An amount of base units in words: Alpha in grams, a guild's token in whole coins.
pub(crate) fn coins_text(base: u128, denom: &str) -> String {
    if denom == "ualpha" {
        return crate::mcp::tools::format::format_alpha(base as f64);
    }
    let whole = if denom.starts_with('u') { base as f64 / 1e6 } else { base as f64 };
    let n = format!("{whole:.6}");
    format!("{} {}", n.trim_end_matches('0').trim_end_matches('.'), crate::guild_config::coin_name(denom).unwrap_or_else(|| denom.to_string()))
}

/// Why a rental of `capacity` is not a whole number of a provider's increments.
pub fn uneven(capacity: u64, per: u64) -> Option<String> {
    (per > 1 && capacity % per != 0).then(|| format!("it sells in steps of {}", crate::mcp::tools::format::format_power(per as f64)))
}

/// Why a provider takes no new rentals, extensions or changes of power now,
/// whatever its access policy (`ProviderCache` acceptsBusiness).
pub fn takes_no_business(provider: &Value) -> Option<&'static str> {
    let on = |k: &str| provider.get(k).and_then(|v| v.as_bool()) == Some(true);
    if on("closing") {
        Some("its owner is closing it")
    } else if on("reserveSetAside") {
        Some("the chain has put its reserve on hold")
    } else {
        None
    }
}

/// The limits a provider holds now, for the range checks.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Limits {
    pub capacity_min: u64,
    pub capacity_max: u64,
    pub duration_min: u64,
    pub duration_max: u64,
    /// The mW one step of the price buys (0 and 1 = any amount).
    pub rate_capacity: u64,
}

/// Why no rental could fit between two power limits: none of the offer's whole
/// steps lies between them (`provider_pricing.go` validatePricingRange).
fn no_whole_step(min: u64, max: u64, per: u64) -> Option<String> {
    let per = per.max(1);
    let largest = max - max % per;
    (per > max || largest < min).then(|| {
        let said = |mw: u64| format!("{mw} mW ({})", crate::mcp::tools::format::format_power(mw as f64));
        format!("it sells in steps of {}, and no whole step fits between {} and {}", said(per), said(min), said(max))
    })
}

impl Limits {
    pub fn of(p: &Value) -> Self {
        let n = |k: &str| num(p.get(k)) as u64;
        Self {
            capacity_min: n("capacityMinimum"),
            capacity_max: n("capacityMaximum"),
            duration_min: n("durationMinimum"),
            duration_max: n("durationMaximum"),
            rate_capacity: rate_capacity(p),
        }
    }
}

fn value_arg(args: &Value) -> Result<u64, String> {
    match args.get("value") {
        Some(Value::Number(n)) => n.as_u64().ok_or_else(|| "value must be a whole number".into()),
        Some(Value::String(s)) => s.trim().parse().map_err(|_| format!("value must be a whole number, not '{s}'")),
        _ => Err("value is required".into()),
    }
}

/// Pure: validate and build the message. `limits` are the provider's current
/// ones — the chain refuses a minimum above the maximum (and the reverse),
/// and zero for either.
pub fn plan(provider_id: &str, action: &str, args: &Value, limits: Limits) -> Result<Plan, String> {
    match crate::mcp::types::ObjectId::parse(provider_id) {
        Ok(o) if o.kind == crate::mcp::types::ObjectKind::Provider => {}
        _ => return Err(format!("'{provider_id}' is not a provider id (they look like 10-5)")),
    }
    let id = provider_id;
    let limit = |field: &'static str, type_url: &'static str, key: &str, what: &str, unit: &str| -> Result<Plan, String> {
        let v = value_arg(args)?;
        if v == 0 {
            return Err(format!("the {what} cannot be 0"));
        }
        let check = match field {
            "capacity_min" if v > limits.capacity_max => Some(format!("above the capacity maximum ({})", limits.capacity_max)),
            "capacity_max" if v < limits.capacity_min => Some(format!("below the capacity minimum ({})", limits.capacity_min)),
            "duration_min" if v > limits.duration_max => Some(format!("above the duration maximum ({})", limits.duration_max)),
            "duration_max" if v < limits.duration_min => Some(format!("below the duration minimum ({})", limits.duration_min)),
            _ => None,
        };
        if let Some(why) = check {
            return Err(format!("{v} is {why}"));
        }
        let step = match field {
            "capacity_min" => no_whole_step(v, limits.capacity_max, limits.rate_capacity),
            "capacity_max" => no_whole_step(limits.capacity_min, v, limits.rate_capacity),
            _ => None,
        };
        if let Some(why) = step {
            return Err(format!("nobody could rent it: {why}"));
        }
        Ok(Plan {
            type_url,
            payload: json!({ "providerId": id, key: v.to_string() }),
            key_bits: bits::UPDATE,
            summary: format!("{id}'s {what} becomes {v} {unit}"),
        })
    };
    match action {
        "withdraw" => Ok(Plan {
            type_url: "/structs.structs.MsgProviderWithdrawBalance",
            // Empty destination = the owner's vault (v0.22).
            payload: json!({ "providerId": id, "destinationAddress": "" }),
            key_bits: bits::PROVIDER_WITHDRAW,
            summary: format!("Collect {id}'s earnings into your vault"),
        }),
        "capacity_min" => limit("capacity_min", "/structs.structs.MsgProviderUpdateCapacityMinimum", "newMinimumCapacity", "smallest contract", "mW"),
        "capacity_max" => limit("capacity_max", "/structs.structs.MsgProviderUpdateCapacityMaximum", "newMaximumCapacity", "largest contract", "mW"),
        "duration_min" => limit("duration_min", "/structs.structs.MsgProviderUpdateDurationMinimum", "newMinimumDuration", "shortest contract", "blocks"),
        "duration_max" => limit("duration_max", "/structs.structs.MsgProviderUpdateDurationMaximum", "newMaximumDuration", "longest contract", "blocks"),
        "access" => {
            let policy = args.get("policy").and_then(|v| v.as_str()).unwrap_or("").trim();
            let (wire, said) = match policy {
                "open" | "openMarket" => ("openMarket", "anyone"),
                "guild" | "guildMarket" => ("guildMarket", "your guild"),
                "closed" | "closedMarket" => ("closedMarket", "nobody new"),
                _ => return Err("policy is open, guild or closed".into()),
            };
            Ok(Plan {
                type_url: "/structs.structs.MsgProviderUpdateAccessPolicy",
                payload: json!({ "providerId": id, "accessPolicy": wire }),
                key_bits: bits::UPDATE,
                summary: format!("{id} sells to {said}"),
            })
        }
        "delete" => Ok(Plan {
            type_url: "/structs.structs.MsgProviderDelete",
            payload: json!({ "providerId": id }),
            key_bits: bits::DELETE,
            summary: format!("Delete {id}: open contracts close, both pools go to your vault"),
        }),
        "recover" => Ok(Plan {
            type_url: "/structs.structs.MsgProviderRecoverBalance",
            payload: json!({ "providerId": id }),
            key_bits: bits::TOKEN_TRANSFER,
            summary: format!("Collect what deleting {id} left unpaid"),
        }),
        other => Err(format!("unknown provider action '{other}' (one of: {})", ACTIONS.join(", "))),
    }
}

/// "Guild only" asks every renter for ProviderOpen on the offer
/// (`provider_cache.go` CanOpenAgreement): the policy alone lets nobody in. So
/// the owner's guild is given it at every rank, in the same transaction.
fn with_guild_rule(plan: &Plan, provider: &str, guild: &str, opens_to: u64) -> Vec<(String, Value)> {
    let mut out = vec![(plan.type_url.to_string(), plan.payload.clone())];
    if plan.payload["accessPolicy"] == "guildMarket" && !guild.is_empty() && opens_to != crate::mcp::ticket_acts::ANY_RANK {
        out.push(("/structs.structs.MsgPermissionGuildRankSet".to_string(), crate::mcp::ticket_acts::guild_access_payload(provider, guild)));
    }
    out
}

/// The worst rank of `guild` that may rent a guild-only offer (0 = nobody).
pub async fn opens_to(client: &CosmosClient, provider: &str, guild: &str) -> Result<u64, String> {
    Ok(crate::mcp::access::reach(&crate::mcp::signer::rank_records(client, provider, guild).await?, bits::PROVIDER_OPEN))
}

/// The coins at a provider pool (`kind` = "earnings" | "collateral").
async fn pool(client: &CosmosClient, provider_id: &str, kind: &str) -> Vec<Value> {
    let Ok(v) = client.lcd_get(&format!("/structs/provider_{kind}_address/{provider_id}")).await else {
        return Vec::new();
    };
    let Some(addr) = v.pointer("/internalAddressAssociation/0/address").and_then(|a| a.as_str()) else {
        return Vec::new();
    };
    client.bank_balances(addr).await.unwrap_or_default()
}

/// F11 · Pure: a chain fraction (LegacyDec) in 18-decimal fixed point. The LCD
/// writes it as "0.100000000000000000"; a bare integer above 1 is the raw wire
/// form (already scaled by 10^18). Anything unreadable is 0.
pub fn dec18(v: Option<&Value>) -> u128 {
    const ONE: u128 = 1_000_000_000_000_000_000;
    let text = match v {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => return 0,
    };
    let (int, frac) = text.split_once('.').unwrap_or((text.as_str(), ""));
    let Ok(i) = int.parse::<u128>() else { return 0 };
    if frac.is_empty() {
        return if i > 1 { i } else { i * ONE };
    }
    let digits: String = frac.chars().take(18).collect();
    let Ok(f) = format!("{digits:0<18}").parse::<u128>() else { return 0 };
    i.saturating_mul(ONE).saturating_add(f)
}

/// F11 · Pure: `n × fraction`, truncated, with the fraction in 18-decimal fixed
/// point (`LegacyDec.Mul(...).TruncateInt()` on an integer `n`), split so it
/// never overflows.
pub fn times_dec18(n: u128, f18: u128) -> u128 {
    const ONE: u128 = 1_000_000_000_000_000_000;
    (n / ONE).saturating_mul(f18).saturating_add((n % ONE).saturating_mul(f18) / ONE)
}

/// F11 · Pure: what one rental is paid when its provider ends it early
/// (keeper agreement_cache.go `PayoutProviderCancellationPenaltyAndReturnCollateral`):
/// the renter's unused collateral (what the blocks left cost) and the provider's
/// penalty (what the blocks served cost × the provider penalty, truncated). Both come out of the provider's collateral pool.
/// Returns (unused, penalty) in the rate's base units.
pub fn early_end_payout(agreement: &Value, height: u64, rate: u128, per: u64, provider_penalty18: u128) -> (u128, u128) {
    let n = |k: &str| num(agreement.get(k)) as u64;
    let (cap, start, end) = (n("capacity") as u128, n("startBlock"), n("endBlock"));
    let from = height.max(start);
    let remaining = end.saturating_sub(from) as u128;
    let to = height.min(end);
    let past = to.saturating_sub(start) as u128;
    let cost = |blocks: u128| blocks.saturating_mul(rate).saturating_mul(cap) / per.max(1) as u128;
    let unused = cost(remaining);
    let penalty = times_dec18(cost(past), provider_penalty18);
    (unused, penalty)
}

/// F11 · Pure: the whole END OFFER settlement (keeper provider_cache.go
/// `Delete`), as if all of it ran now: every rental is closed by the provider first — each renter gets
/// their unused collateral back plus the provider's penalty — and only then
/// do both pools drain to the owner (`drainPoolsToOwner`). `pools` is what the
/// collateral and earnings pools hold now in the rate's denom.
pub fn delete_settlement(rows: &[Value], height: u64, rate: u128, per: u64, provider_penalty18: u128, pools: u128, denom: &str) -> Value {
    let mut renters = Vec::new();
    let (mut unused_sum, mut penalty_sum) = (0u128, 0u128);
    for a in rows {
        let (unused, penalty) = early_end_payout(a, height, rate, per, provider_penalty18);
        unused_sum = unused_sum.saturating_add(unused);
        penalty_sum = penalty_sum.saturating_add(penalty);
        renters.push(json!({
            "agreement_id": a.get("id"),
            "owner": a.get("owner"),
            "capacity_mw": num(a.get("capacity")) as u64,
            "unused_back": unused.to_string(),
            "penalty": penalty.to_string(),
            "paid": unused.saturating_add(penalty).to_string(),
        }));
    }
    let owed = unused_sum.saturating_add(penalty_sum);
    json!({
        "denom": denom,
        "height": height,
        "renters": renters,
        "unused_back": unused_sum.to_string(),
        "penalty": penalty_sum.to_string(),
        "pools": pools.to_string(),
        "keeps": pools.saturating_sub(owed).to_string(),
        "short": owed > pools,
    })
}

/// F11 · The base units of `denom` in a coin list.
pub fn coins_of(list: &[Value], denom: &str) -> u128 {
    list.iter()
        .filter(|c| c.get("denom").and_then(|d| d.as_str()) == Some(denom))
        .map(|c| match c.get("amount") {
            Some(Value::String(s)) => s.parse::<u128>().unwrap_or(0),
            Some(Value::Number(n)) => n.as_u64().unwrap_or(0) as u128,
            _ => 0,
        })
        .sum()
}

/// Every provider row (a few dozen galaxy-wide).
async fn all_providers(client: &CosmosClient) -> Result<Vec<Value>, String> {
    client.infra_list("provider", "Provider").await
}

/// Pure: a provider's buyers, and what they pay per block at `rate` per mW.
pub fn summarise_agreements(rows: &[Value], height: u64, rate: f64) -> (Vec<Value>, f64, u64) {
    let mut out = Vec::new();
    let mut per_block = 0.0;
    let mut sold = 0u64;
    for a in rows {
        let cap = num(a.get("capacity")) as u64;
        let end = num(a.get("endBlock")) as u64;
        sold += cap;
        per_block += cap as f64 * rate;
        out.push(json!({
            "id": a.get("id"),
            "owner": a.get("owner"),
            "capacity_mw": cap,
            "start_block": num(a.get("startBlock")) as u64,
            "end_block": end,
            "blocks_left": end.saturating_sub(height),
        }));
    }
    (out, per_block, sold)
}

/// The providers the primary owns (and its guild's, marked), with pools,
/// buyers and terms.
pub async fn list() -> Result<Value, String> {
    list_as(&Signer::primary()?).await
}

pub async fn list_as(signer: &Signer) -> Result<Value, String> {
    let me = signer.player_id.clone();
    let client = CosmosClient::new();
    let player = client.query_entity("player", &me).await?;
    let guild = player.pointer("/Player/guildId").and_then(|g| g.as_str()).unwrap_or("").to_string();
    let height = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    let mut out = Vec::new();
    for p in all_providers(&client).await? {
        let owner = p.get("owner").and_then(|o| o.as_str()).unwrap_or("");
        if owner != me && (guild.is_empty() || owner != guild) {
            continue;
        }
        let id = p.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
        let rate = p.pointer("/rate/amount").map(|v| num(Some(v))).unwrap_or(0.0);
        let agreements = client.lcd_rows(&format!("/structs/agreement_by_provider/{id}"), "Agreement").await;
        let per = rate_capacity(&p);
        let totals = agreements.as_ref().ok().map(|rows| summarise_agreements(rows, height, rate / per as f64));
        let substation = p.get("substationId").and_then(|s| s.as_str()).unwrap_or("").to_string();
        let sub = client.infra_entity("substation", &substation).await.ok();
        // What its station can still give: the chain refuses a rental above it
        // (`provider_cache.go` AgreementVerify, `exceeds_available`).
        let station_left = crate::mcp::substations::station_left(&client, &substation).await;
        // Guild only, and to which rank: 0 is an offer nobody can rent, null one that was not read.
        let reaches = if p.get("accessPolicy").and_then(|a| a.as_str()) == Some("guildMarket") { opens_to(&client, &id, &guild).await.ok() } else { None };
        out.push(json!({
            "id": id,
            "owner": owner,
            "guild_owned": owner != me,
            "substation_id": substation,
            "substation_closing": sub.as_ref().is_some_and(crate::mcp::tools::board_pages::substation_deletion_pending),
            "station_available_mw": station_left,
            "rate": p.get("rate"),
            // The mW one `rate` buys for a block.
            "rate_capacity": per,
            "closing": p.get("closing").and_then(|v| v.as_bool()) == Some(true),
            "on_hold": p.get("reserveSetAside").and_then(|v| v.as_bool()) == Some(true),
            "access": p.get("accessPolicy"),
            "guild_reach": reaches.map(|r| r.min(1_000_000)),
            "capacity_min": num(p.get("capacityMinimum")) as u64,
            "capacity_max": num(p.get("capacityMaximum")) as u64,
            "duration_min": num(p.get("durationMinimum")) as u64,
            "duration_max": num(p.get("durationMaximum")) as u64,
            "provider_penalty": p.get("providerCancellationPenalty"),
            "consumer_penalty": p.get("consumerCancellationPenalty"),
            "earnings": pool(&client, &id, "earnings").await,
            "collateral": pool(&client, &id, "collateral").await,
            "agreements": totals.as_ref().map(|(buyers, _, _)| buyers),
            "sold_mw": totals.as_ref().map(|(_, _, sold)| sold),
            "income_per_block": totals.as_ref().map(|(_, income, _)| income),
            "agreements_error": agreements.as_ref().err(),
        }));
    }
    Ok(json!({ "ok": true, "owner": me, "height": height, "providers": out }))
}

/// Check a provider action without signing.
pub async fn preview(provider_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    preview_as(&Signer::primary()?, provider_id, action, args).await
}

pub async fn preview_as(signer: &Signer, provider_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    let (me, address) = (signer.player_id.clone(), signer.address.clone());
    let client = CosmosClient::new();
    if action == "recover" {
        return preview_recover(&client, signer, provider_id).await;
    }
    let p = client.infra_entity("provider", provider_id).await.map_err(|e| format!("provider {provider_id}: {e}"))?;
    let p = p.get("Provider").cloned().unwrap_or(Value::Null);
    let plan = plan(provider_id, action, args, Limits::of(&p))?;
    let mut problems: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    if let Some(why) = signer_lacks(&address, plan.key_bits, &bits::describe(plan.key_bits)).await {
        problems.push(why);
    }
    let owner = p.get("owner").and_then(|o| o.as_str()).unwrap_or("");
    if owner != me {
        warnings.push(format!("{provider_id} belongs to {owner}; this needs a {} grant on it", bits::describe(plan.key_bits)));
    }
    let earnings = pool(&client, provider_id, "earnings").await;
    let collateral = pool(&client, provider_id, "collateral").await;
    let rows = match client.lcd_rows(&format!("/structs/agreement_by_provider/{provider_id}"), "Agreement").await {
        Ok(rows) => Some(rows),
        Err(e) => {
            warnings.push(format!("Open agreement count unavailable: {e}"));
            None
        }
    };
    let open = rows.as_ref().map(|r| r.len());
    // F11: what END OFFER pays each renter and what is left to the owner.
    let mut settlement = Value::Null;
    if action == "delete" {
        if let Some(count) = open.filter(|count| *count > 0) {
            warnings.push(format!("{count} open contract(s) close now, at your cancellation penalty ({})",
                p.get("providerCancellationPenalty").and_then(|v| v.as_str()).unwrap_or("0")));
            if count > DELETE_BATCH {
                warnings.push(format!("the chain closes {DELETE_BATCH} at a time: delete it {} times. It takes no new contracts from the first one on, and that cannot be undone", count.div_ceil(DELETE_BATCH)));
            }
        }
        if let Some(rows) = rows.as_ref() {
            let denom = p.pointer("/rate/denom").and_then(|d| d.as_str()).unwrap_or("ualpha");
            let rate = p.pointer("/rate/amount").map(|v| num(Some(v)) as u128).unwrap_or(0);
            let height = crate::mcp::roster_cache::chain_height();
            let pools = coins_of(&collateral, denom).saturating_add(coins_of(&earnings, denom));
            if height > 0 {
                settlement = delete_settlement(rows, height, rate, rate_capacity(&p), dec18(p.get("providerCancellationPenalty")), pools, denom);
            }
        }
    }
    if action == "withdraw" && p.get("reserveSetAside").and_then(|v| v.as_bool()) == Some(true) {
        warnings.push(format!("{provider_id}'s reserve is on hold: what it earned is paid out only once its last contract has ended"));
    }
    if let (Some(why), true) = (takes_no_business(&p), action == "access" || action.starts_with("capacity") || action.starts_with("duration")) {
        warnings.push(format!("{provider_id} takes no new contracts: {why}"));
    }
    if action == "access" && plan.payload["accessPolicy"] == "guildMarket" {
        let (guild, _) = crate::mcp::signer::guild_rank_of(&client, &me).await;
        if guild.is_empty() {
            problems.push("you are in no guild: nobody could rent it".into());
        }
    }
    if action == "access" && open.is_some_and(|count| count > 0) {
        warnings.push("open contracts keep running; the policy decides only who may open new ones".into());
    }
    Ok(json!({
        "ok": problems.is_empty(),
        "signed_as": signer.describe(),
        "problems": problems,
        "warnings": warnings,
        "provider_id": provider_id,
        "action": action,
        "summary": plan.summary,
        "message": plan.type_url.trim_start_matches("/structs.structs."),
        "payload": plan.payload,
        "earnings": earnings,
        "collateral": collateral,
        "open_agreements": open,
        "settlement": settlement,
    }))
}

/// A deleted provider's unpaid balance: its record names who is paid and in
/// what, and is gone once all of it is.
async fn preview_recover(client: &CosmosClient, signer: &Signer, provider_id: &str) -> Result<Value, String> {
    let plan = plan(provider_id, "recover", &Value::Null, Limits::default())?;
    let v = client.lcd_get(&format!("/structs/provider-recovery/{provider_id}")).await.map_err(|e| {
        if crate::mcp::cosmos_client::is_absent_object(&e) {
            format!("nothing of {provider_id} is waiting to be collected")
        } else {
            e
        }
    })?;
    let owner = v.pointer("/recovery/ownerId").or_else(|| v.pointer("/ProviderRecovery/ownerId")).and_then(|o| o.as_str()).unwrap_or("").to_string();
    let mut warnings: Vec<String> = Vec::new();
    if !owner.is_empty() && owner != signer.player_id {
        warnings.push(format!("it is paid to {owner}; this needs a {} grant on it", bits::describe(plan.key_bits)));
    }
    let problems: Vec<String> = signer_lacks(&signer.address, plan.key_bits, &bits::describe(plan.key_bits)).await.into_iter().collect();
    Ok(json!({
        "ok": problems.is_empty(),
        "signed_as": signer.describe(),
        "problems": problems,
        "warnings": warnings,
        "provider_id": provider_id,
        "action": "recover",
        "summary": plan.summary,
        "message": plan.type_url.trim_start_matches("/structs.structs."),
        "payload": plan.payload,
        "earnings": pool(client, provider_id, "earnings").await,
        "collateral": pool(client, provider_id, "collateral").await,
    }))
}

/// Sign a provider action, after re-running the preview.
pub async fn execute(app: &tauri::AppHandle, provider_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    execute_as(app, &Signer::primary()?, provider_id, action, args).await
}

pub async fn execute_as(app: &tauri::AppHandle, signer: &Signer, provider_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    let pv = preview_as(signer, provider_id, action, args).await?;
    if pv.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let why: Vec<&str> = pv["problems"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
        return Err(format!("refused: {}", why.join("; ")));
    }
    let client = CosmosClient::new();
    let limits = match action {
        "recover" => Limits::default(),
        _ => Limits::of(client.infra_entity("provider", provider_id).await?.get("Provider").unwrap_or(&Value::Null)),
    };
    let plan = plan(provider_id, action, args, limits)?;
    let summary = plan.summary.clone();
    let msgs = if action == "access" && plan.payload["accessPolicy"] == "guildMarket" {
        let (guild, _) = crate::mcp::signer::guild_rank_of(&client, &signer.player_id).await;
        let reach = opens_to(&client, provider_id, &guild).await?;
        with_guild_rule(&plan, provider_id, &guild, reach)
    } else {
        vec![(plan.type_url.to_string(), plan.payload.clone())]
    };
    let res = crate::mcp::feed::reported(
        "Provider",
        crate::mcp::feed::Severity::Notice,
        async { crate::mcp::tx_retry::sign_once_coded_many(app, signer.index, msgs, format!("provider:{action}")).await.map_err(|(e, _)| e) },
        |_| {
            crate::mcp::feed::FeedLine::acting(summary.clone())
                .about(crate::mcp::feed::Ref::new("provider", provider_id, None))
                .sev(crate::mcp::feed::Severity::Notice)
                .naming_ids()
        },
    )
    .await?;
    Ok(json!({
        "ok": true,
        "summary": plan.summary,
        "preview": pv,
        "tx": res.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("(pending)"),
    }))
}

// ── R3: may this player rent a guild-only offer? ─────────────────────────────

/// R3 · Pure: whether `player` (at `rank` in its guild, if any) holds
/// ProviderOpen on an offer — by name (`names`: player → flags on it) or by
/// its guild's rank bar on it (`rank_rows`: (flags, worst rank)). The chain's
/// `CanOpenAgreement` for guildMarket is exactly that permission check.
pub fn may_rent_of(names: &[(String, u64)], rank_rows: &[(u64, u64)], player: &str, rank: Option<u64>) -> bool {
    let by_name = names.iter().any(|(who, b)| who == player && b & bits::PROVIDER_OPEN != 0);
    let by_rank = rank.is_some_and(|r| r > 0 && crate::mcp::access::reach(rank_rows, bits::PROVIDER_OPEN) >= r);
    by_name || by_rank
}

/// R3: who may open a rental on `provider` now: `Ok(())`, or why not, in words.
pub async fn may_rent(client: &CosmosClient, provider: &Value, provider_id: &str, player: &str) -> Result<(), String> {
    let p = provider.get("Provider").unwrap_or(provider);
    if let Some(why) = takes_no_business(p) {
        return Err(format!("{provider_id} takes no new contracts: {why}"));
    }
    let policy = p.get("accessPolicy").and_then(|v| v.as_str()).unwrap_or("");
    match policy {
        "openMarket" => Ok(()),
        "closedMarket" => Err(format!("{provider_id} is closed: nobody new may rent it")),
        "guildMarket" => {
            if p.get("owner").and_then(|v| v.as_str()) == Some(player) {
                return Ok(());
            }
            let names = crate::mcp::guild_admin::walk(client, &format!("/structs/permission/object/{provider_id}"), "permissionRecords").await?;
            let names = crate::mcp::guild_admin::parse_object_grants(&names, provider_id);
            let (guild, rank) = crate::mcp::signer::guild_rank_of(client, player).await;
            let rows = crate::mcp::signer::rank_records(client, provider_id, &guild).await?;
            if may_rent_of(&names, &rows, player, rank) {
                Ok(())
            } else {
                Err(format!("{provider_id} is for players its owner chose, and {player} is not one of them"))
            }
        }
        other => Err(format!("{provider_id} has an access policy this app does not know ({other})")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits() -> Limits {
        Limits { capacity_min: 1000, capacity_max: 1_000_000, duration_min: 100, duration_max: 10_000, rate_capacity: 1 }
    }

    #[test]
    fn a_rental_you_cannot_pay_is_refused_before_it_is_signed() {
        let coins = vec![json!({"denom":"ualpha","amount":"5000000"}), json!({"denom":"uguild.0-900","amount":"400000"})];
        assert!(covers(&coins, "ualpha", 5_000_000).is_ok());
        let why = covers(&coins, "ualpha", 5_000_001).unwrap_err();
        assert!(why.contains("you hold 5g") && why.contains("nothing was paid"), "{why}");
        // A guild's token counts too, in whole coins; one not listed is none held.
        let why = covers(&coins, "uguild.0-900", 1_000_000).unwrap_err();
        assert!(why.starts_with("it costs 1 uguild.0-900 and you hold 0.4 uguild.0-900"), "{why}");
        assert!(covers(&[], "uguild.0-900", 1).unwrap_err().contains("you hold 0 "));
        // An amount that will not read refuses nothing.
        assert!(covers(&[json!({"denom":"ualpha"})], "ualpha", 9).is_ok());
    }

    #[test]
    fn a_limit_that_leaves_no_whole_step_is_refused() {
        let l = Limits { capacity_min: 1_000_000, capacity_max: 3_000_000, rate_capacity: 1_000_000, ..limits() };
        let set = |a: &str, v: u64| plan("10-5", a, &json!({ "value": v }), l);
        assert!(set("capacity_max", 1_500_000).is_ok(), "1 kW still fits");
        assert!(set("capacity_min", 2_500_000).is_ok(), "3 kW still fits");
        let tight = Limits { capacity_max: 2_900_000, ..l };
        assert!(plan("10-5", "capacity_min", &json!({ "value": 2_100_000 }), tight).unwrap_err().contains("no whole step"));
    }

    #[test]
    fn r3_a_guild_only_offer_lets_in_the_chosen() {
        let names = vec![("1-61".to_string(), bits::PROVIDER_OPEN), ("1-62".to_string(), bits::ADMIN)];
        let rows = vec![(bits::PROVIDER_OPEN, 4u64)];
        assert!(may_rent_of(&names, &[], "1-61", None), "by name");
        assert!(!may_rent_of(&names, &[], "1-62", Some(1)), "another bit is not the right");
        assert!(may_rent_of(&[], &rows, "1-9", Some(4)), "at the bar");
        assert!(!may_rent_of(&[], &rows, "1-9", Some(5)), "under the bar");
        assert!(!may_rent_of(&[], &rows, "1-9", None), "in no guild");
        assert!(may_rent_of(&[], &[(bits::PROVIDER_OPEN, u64::MAX)], "1-9", Some(101)), "every member");
    }

    #[test]
    fn guild_only_opens_the_offer_to_the_guild_as_well() {
        let p = plan("10-5", "access", &json!({ "policy": "guild" }), limits()).unwrap();
        let m = with_guild_rule(&p, "10-5", "0-9", 0);
        assert_eq!(m.len(), 2);
        assert_eq!((m[1].1["objectId"].as_str(), m[1].1["guildId"].as_str(), m[1].1["permission"].as_str()), (Some("10-5"), Some("0-9"), Some("262144")));
        assert_eq!(with_guild_rule(&p, "10-5", "0-9", 101).len(), 2, "a rule some members fall outside of is widened");
        assert_eq!(with_guild_rule(&p, "10-5", "0-9", u64::MAX).len(), 1, "open already");
        assert_eq!(with_guild_rule(&plan("10-5", "access", &json!({ "policy": "open" }), limits()).unwrap(), "10-5", "0-9", 0).len(), 1);
        for (t, p) in m {
            crate::mcp::guild_admin::tests::assert_encodes(&t, &p);
        }
    }

    #[test]
    fn withdraw_goes_to_the_owner_vault() {
        let p = plan("10-5", "withdraw", &json!({}), limits()).unwrap();
        assert_eq!(p.type_url, "/structs.structs.MsgProviderWithdrawBalance");
        assert_eq!(p.payload, json!({ "providerId": "10-5", "destinationAddress": "" }));
        assert_eq!(p.key_bits, bits::PROVIDER_WITHDRAW);
    }

    #[test]
    fn limits_respect_the_other_end_of_the_range() {
        let p = plan("10-5", "capacity_max", &json!({ "value": "5000" }), limits()).unwrap();
        assert_eq!(p.payload, json!({ "providerId": "10-5", "newMaximumCapacity": "5000" }));
        assert!(plan("10-5", "capacity_max", &json!({ "value": 999 }), limits()).is_err(), "below the minimum");
        assert!(plan("10-5", "capacity_min", &json!({ "value": 2_000_000 }), limits()).is_err(), "above the maximum");
        assert!(plan("10-5", "duration_min", &json!({ "value": 0 }), limits()).is_err(), "zero");
        assert!(plan("10-5", "duration_max", &json!({ "value": 50 }), limits()).is_err());
        assert_eq!(plan("10-5", "duration_min", &json!({ "value": 200 }), limits()).unwrap().payload["newMinimumDuration"], "200");
    }

    #[test]
    fn access_names_map_to_the_chain_enum() {
        assert_eq!(plan("10-5", "access", &json!({ "policy": "guild" }), limits()).unwrap().payload["accessPolicy"], "guildMarket");
        assert_eq!(plan("10-5", "access", &json!({ "policy": "closedMarket" }), limits()).unwrap().payload["accessPolicy"], "closedMarket");
        assert!(plan("10-5", "access", &json!({ "policy": "friends" }), limits()).is_err());
    }

    #[test]
    fn every_action_encodes_against_the_v022_schema() {
        for a in ACTIONS {
            let args = json!({ "value": 5000, "policy": "guild" });
            let p = plan("10-5", a, &args, limits()).unwrap_or_else(|e| panic!("{a}: {e}"));
            crate::mcp::guild_admin::tests::assert_encodes(p.type_url, &p.payload);
        }
    }

    #[test]
    fn only_provider_ids_are_accepted() {
        assert!(plan("4-5", "delete", &json!({}), limits()).is_err());
        assert_eq!(plan("10-8", "delete", &json!({}), limits()).unwrap().key_bits, bits::DELETE);
    }

    #[test]
    fn f11_end_offer_pays_each_renter_unused_and_penalty_then_the_owner_keeps_the_rest() {
        // 1000 mW at rate 2 from block 100 to 600; now 300: 200 served, 300 left.
        let rows = [
            json!({ "id": "11-1", "owner": "1-7", "capacity": "1000", "startBlock": "100", "endBlock": "600" }),
            json!({ "id": "11-2", "owner": "1-8", "capacity": "500", "startBlock": "250", "endBlock": "280" }),
        ];
        let p18 = dec18(Some(&json!("0.250000000000000000")));
        assert_eq!(p18, 250_000_000_000_000_000);
        let (unused, penalty) = early_end_payout(&rows[0], 300, 2, 1, p18);
        assert_eq!(unused, 300 * 2 * 1000);
        assert_eq!(penalty, 200 * 2 * 1000 / 4);
        // Ended already: no unused, the penalty stops at its end block.
        let (unused2, penalty2) = early_end_payout(&rows[1], 300, 2, 1, p18);
        assert_eq!((unused2, penalty2), (0, 30 * 2 * 500 / 4));
        let s = delete_settlement(&rows, 300, 2, 1, p18, 1_000_000, "ualpha");
        assert_eq!(s["unused_back"], "600000");
        assert_eq!(s["penalty"], (100_000 + 7_500).to_string());
        assert_eq!(s["keeps"], (1_000_000 - 600_000 - 107_500).to_string());
        assert_eq!(s["renters"][0]["paid"], "700000");
        assert_eq!(s["short"], false);
        assert_eq!(delete_settlement(&rows, 300, 2, 1, p18, 10, "ualpha")["keeps"], "0");
    }

    #[test]
    fn f11_chain_fractions_read_in_either_form_and_truncate() {
        assert_eq!(dec18(Some(&json!("0"))), 0);
        assert_eq!(dec18(Some(&json!("1"))), 1_000_000_000_000_000_000);
        assert_eq!(dec18(Some(&json!("100000000000000000"))), 100_000_000_000_000_000);
        assert_eq!(dec18(Some(&json!("0.1"))), 100_000_000_000_000_000);
        assert_eq!(dec18(None), 0);
        assert_eq!(times_dec18(7, 500_000_000_000_000_000), 3, "truncates");
        assert_eq!(times_dec18(u64::MAX as u128 * 1_000_000, 1_000_000_000_000_000_000), u64::MAX as u128 * 1_000_000, "no overflow");
        assert_eq!(coins_of(&[json!({ "denom": "ualpha", "amount": "12" }), json!({ "denom": "x", "amount": "5" }), json!({ "denom": "ualpha", "amount": 3 })], "ualpha"), 15);
    }

    #[test]
    fn buyers_sum_capacity_and_income() {
        let rows = [
            json!({ "id": "11-1", "owner": "1-7", "capacity": "1000", "startBlock": "10", "endBlock": "500" }),
            json!({ "id": "11-2", "owner": "1-8", "capacity": "3000", "startBlock": "20", "endBlock": "90" }),
        ];
        let (buyers, per_block, sold) = summarise_agreements(&rows, 100, 2.0);
        assert_eq!(sold, 4000);
        assert_eq!(per_block, 8000.0);
        assert_eq!(buyers[0]["blocks_left"], 400);
        assert_eq!(buyers[1]["blocks_left"], 0, "past its end, not negative");
    }

    #[test]
    fn a_price_covers_whole_increments() {
        // The chain's own example: 2,000 W for 50,000 blocks at 1 per 1,000 W.
        assert_eq!(quote(2_000_000, 50_000, 1, 1_000_000), Some(100_000));
        assert_eq!(quote(1_500_000, 50_000, 1, 1_000_000), None, "a whole number of them, or no price");
        assert_eq!(quote(1_500_000, 10, 2, 1), Some(30_000_000), "an older provider: every mW");
        assert_eq!(quote(0, 10, 2, 1), None);
        assert!(uneven(1_500_000, 1_000_000).unwrap().contains("steps of"));
        assert_eq!((uneven(1_500_000, 1), uneven(3_000_000, 1_000_000)), (None, None));
        assert_eq!((rate_capacity(&json!({})), rate_capacity(&json!({"rateCapacity": "0"})), rate_capacity(&json!({"rateCapacity": "1000000"}))), (1, 1, 1_000_000));
        // Ending early pays by the same price.
        let a = json!({ "capacity": "2000000", "startBlock": "100", "endBlock": "200" });
        assert_eq!(early_end_payout(&a, 150, 3, 1_000_000, dec18(Some(&json!("0.1")))), (300, 30));
    }

    #[test]
    fn a_closing_or_held_provider_takes_no_business() {
        assert_eq!(takes_no_business(&json!({ "closing": false, "reserveSetAside": false })), None);
        assert_eq!(takes_no_business(&json!({})), None, "a record from before v0.24");
        assert!(takes_no_business(&json!({ "closing": true })).is_some() && takes_no_business(&json!({ "reserveSetAside": true })).is_some());
    }

    #[test]
    fn what_a_deletion_left_is_collected_by_id() {
        let p = plan("10-5", "recover", &Value::Null, Limits::default()).unwrap();
        crate::mcp::guild_admin::tests::assert_encodes(p.type_url, &p.payload);
        assert_eq!(p.key_bits, bits::TOKEN_TRANSFER);
    }
}
