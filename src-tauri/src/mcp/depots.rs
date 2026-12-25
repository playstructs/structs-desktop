//! Fleet Depots (chain v0.24): every guild's yard, where ships are bought and
//! sold for that guild's own token.
//!
//! Depot `12-N` belongs to guild `0-N`. It draws four times the power of the
//! ships it stocks from one substation connection. While the draw is over that
//! supply nothing trades, and any player may destroy the stock that is over it
//! (`keeper/fleet_depot_market.go` plan). The chain's rules here are read from
//! structs v0.24.0: `keeper/fleet_depot*.go`, `keeper/msg_server_fleet_depot_*`
//! and `types/fleet_depot.go`.
//!
//! Shaped like `power_grid`: a preview returns the `key` of exactly what would be
//! signed, and the act must bring it back. Every amount is in base units.

use dashmap::DashMap;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use crate::hasher::types::{TaskParams, TaskRegistry, TaskStateSnapshot};
use crate::hasher::{job, work};
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::feed::{self, FeedLine, Severity};
use crate::mcp::guild_admin::bits;
use crate::mcp::perception::{self, status, Snapshot};
use crate::mcp::send_guard::signer_lacks;
use crate::mcp::signer::{self, Held, Resolution, Signer, Via};
use crate::mcp::substations;
use crate::mcp::tools::format::format_power;
use crate::mcp::types::{numeric_u64, ObjectId, ObjectKind, TaskType};

const LIST: &str = "/structs.structs.MsgFleetDepotUpdateListing";
const CONNECT: &str = "/structs.structs.MsgSubstationFleetDepotConnect";
const DISCONNECT: &str = "/structs.structs.MsgSubstationFleetDepotDisconnect";
const BUY: &str = "/structs.structs.MsgFleetDepotBuy";
const SELL: &str = "/structs.structs.MsgFleetDepotSell";
const SABOTAGE: &str = "/structs.structs.MsgFleetDepotSabotage";
const VAULT_SEND: &str = "/structs.structs.MsgVaultSend";

/// `DepotProofVersion`: the first bytes of every sale's challenge.
pub const PROOF_VERSION: &str = "structs/fleet-depot-sell/v1";
/// A sale lands within this many blocks of its reference height.
#[cfg(test)]
const SALE_WINDOW: u64 = 3_600;
/// Set on a ship that came out of a depot; it changes nothing about the ship.
const SHIPPED_IN: u64 = 128;
/// More registered defenders than this and the chain will not take a ship.
const MOST_DEFENDERS: usize = 64;
const READ_MS: f64 = 20_000.0;

/// The ships a depot trades, `(type id, name, sale work)` (`DepotWork`).
const SHIPS: [(u64, &str, u64); 12] = [
    (2, "Battleship", 2_400_000_000),
    (3, "Starfighter", 600_000_000),
    (4, "Frigate", 1_200_000_000),
    (5, "Pursuit Fighter", 600_000_000),
    (6, "Stealth Bomber", 1_200_000_000),
    (7, "High Altitude Interceptor", 1_200_000_000),
    (8, "Mobile Artillery", 1_200_000_000),
    (9, "Tank", 600_000_000),
    (10, "SAM Launcher", 1_200_000_000),
    (11, "Cruiser", 2_400_000_000),
    (12, "Destroyer", 2_400_000_000),
    (13, "Submersible", 1_200_000_000),
];

static SIGNING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

fn is_id(v: &str, kind: ObjectKind) -> bool {
    ObjectId::parse(v).is_ok_and(|o| o.kind == kind)
}

fn text(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn u(v: &Value, k: &str) -> u64 {
    numeric_u64(v.get(k)).unwrap_or(0)
}

/// A whole number out of the args; an absent or broken one is an error, never 0.
fn whole(args: &Value, k: &str, what: &str) -> Result<u64, String> {
    text(args, k).parse().map_err(|_| format!("{what} must be a whole number."))
}

fn work_of(type_id: u64) -> u64 {
    SHIPS.iter().find(|s| s.0 == type_id).map_or(0, |s| s.2)
}

fn guild_of(depot: &str) -> String {
    depot.replacen("12-", "0-", 1)
}

fn some_guild(id: &str) -> String {
    crate::guild_directory::guild_name(id).unwrap_or_else(|| id.to_string())
}

// ── Plain words ──────────────────────────────────────────────────────────────

/// A depot refusal in plain words, from any text that carries one
/// (`types.NewFleetDepotError` writes `fleet depot: <word>`).
pub fn said_by_chain(raw: &str) -> Option<&'static str> {
    let word: String = raw.split_once("fleet depot: ")?.1.chars().take_while(|c| c.is_ascii_lowercase() || *c == '_').collect();
    Some(match word.as_str() {
        "invalid_currency_or_limit" => "That is not this depot's token, or the most you would pay is zero.",
        "price_limit" => "The price went above the most you agreed to pay.",
        "price_or_currency" => "The depot now pays less than you agreed to, or in another token.",
        "invalid_retail" => "Ships are bought one at a time for a fleet.",
        "invalid_import" => "A depot cannot bring in ships from itself.",
        "unknown_delivery_mode" => "A ship goes to a fleet or to a depot.",
        "unchanged_listing" => "Those are already the prices and the limit.",
        "reference_window" => "The proof took too long: a sale must land within 3,600 blocks. Start it again.",
        "missing_reference" => "This ship is newer than the block the proof starts from. Start the sale again.",
        "bad_proof" => "The chain did not accept the proof. Start the sale again.",
        "no_exposure" => "Nothing is exposed: the depot has the power for all it holds, or none of this ship.",
        "invalid_quantity_or_power" => "The depot is not trading: it has no station, or too little power for what it holds.",
        "insufficient_stock" => "The depot does not hold that many.",
        "intake_limit" => "The depot will not take that many: it is at its limit, or short of power for more.",
        "closed_or_overflow" => "The depot has no price for this ship.",
        "not_home_online" => "The fleet must be at its own planet and the player must have power.",
        "planet_unavailable" => "The planet is finished, or another fleet is at it.",
        "command_required" => "The fleet needs its Command Ship, built and switched on.",
        "ship_capacity" => "The player does not have the power to run this ship.",
        "not_ship_owner" => "This ship belongs to somebody else.",
        "ineligible_hull" => "The ship must be built, switched on and in its place in the fleet.",
        "damaged_or_unaccounted_ship" => "The ship is damaged. A depot takes ships at full health only.",
        "defense_limit" => "Too many structs are defending this ship. Stand some down first.",
        "unsupported_type" | "unknown_ship" | "wrong_type" => "Depots do not trade this type.",
        "invalid_ship" | "invalid_next_struct" => "The chain has no such ship.",
        "unchanged_station" => "The depot is already on that station.",
        "invalid_destination" => "The depot cannot connect to that station.",
        "station_changed" | "broken_station_link" => "The depot is not on that station any more.",
        "guild_tokens_only" => "A depot holds guild tokens only.",
        "insufficient_funds" => "There is not enough of the token to pay for this.",
        "wrong_parent" => "A depot's money moves only to and from its own guild.",
        "invalid_amount" => "That amount cannot be sent.",
        "invalid_recipient" => "That vault cannot receive this.",
        "invalid_quantity" => "Choose how many.",
        "missing_guild" | "missing_depot" | "invalid_depot" => "This guild has no depot.",
        "invalid_station" => "The chain has no such station.",
        "missing_vault" | "restricted_vault" | "vault_conflict" | "incompatible_account" | "vault_staked" | "vault_unbonding" | "vault_redelegating" => "The depot's vault cannot be used.",
        _ => "The depot refused this.",
    })
}

/// Any refusal as the player should read it.
fn plain(raw: &str) -> String {
    said_by_chain(raw).map(String::from).unwrap_or_else(|| crate::mcp::error_translator::translate_error(raw))
}

/// Exact units over the token's exponent: `1,250.5`. Pure.
fn units(amount: u128, exponent: u32) -> String {
    let one = 10u128.pow(exponent.min(30));
    let whole = (amount / one).to_string();
    let grouped: Vec<&str> = whole.as_bytes().rchunks(3).rev().map(|c| std::str::from_utf8(c).unwrap_or("")).collect();
    let rest = if one > 1 { format!("{:0width$}", amount % one, width = exponent as usize) } else { String::new() };
    let rest = rest.trim_end_matches('0');
    if rest.is_empty() { grouped.join(",") } else { format!("{}.{rest}", grouped.join(",")) }
}

fn coin(amount: u128, denom: &str) -> String {
    match crate::guild_config::denom_registry().get(denom) {
        Some(d) => format!("{} {}", units(amount, d.exponent), d.display_name),
        None => format!("{} {denom}", units(amount, 0)),
    }
}

// ── What is there ────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
struct Listing {
    type_id: u64,
    bid: u64,
    ask: u64,
    maximum: u64,
    stock: u64,
    /// How many the depot would buy, and sell, right now (`fills`).
    takes: u64,
    sells: u64,
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Depot {
    id: String,
    guild: String,
    denom: String,
    station: String,
    vault: String,
    closing: bool,
    supply: u64,
    draw: u64,
    balance: u128,
    height: u64,
    listings: Vec<Listing>,
}

impl Depot {
    /// A `FleetDepotView`. Its numbers are strings; a row without its id, its
    /// supply or its draw is refused rather than read as an empty depot.
    fn of(v: &Value) -> Result<Depot, String> {
        let d = &v["depot"];
        let id = text(d, "id");
        if !is_id(&id, ObjectKind::FleetDepot) {
            return Err("a depot came back without its id".into());
        }
        let must = |k: &str| numeric_u64(v.get(k)).ok_or_else(|| format!("{id} came back without its {k}"));
        let fills: HashMap<u64, (u64, u64)> = v["fills"].as_array().into_iter().flatten().map(|f| (u(f, "typeId"), (u(f, "bidQuantity"), u(f, "askQuantity")))).collect();
        let listings = d["listings"].as_array().ok_or_else(|| format!("{id} came back without its listings"))?;
        Ok(Depot {
            guild: Some(text(v, "guildId")).filter(|g| !g.is_empty()).unwrap_or_else(|| guild_of(&id)),
            denom: text(v, "denom"),
            station: text(d, "substationId"),
            vault: text(v, "vaultAddress"),
            closing: v["closing"].as_bool().unwrap_or(false),
            supply: must("supply")?,
            draw: must("draw")?,
            balance: text(v, "balance").parse().map_err(|_| format!("{id} came back without its balance"))?,
            height: u(v, "height"),
            listings: listings
                .iter()
                .map(|l| {
                    let (takes, sells) = fills.get(&u(l, "typeId")).copied().unwrap_or_default();
                    Listing { type_id: u(l, "typeId"), bid: u(l, "bid"), ask: u(l, "ask"), maximum: u(l, "maximum"), stock: u(l, "stock"), takes, sells }
                })
                .collect(),
            id,
        })
    }

    fn short(&self) -> u64 {
        self.draw.saturating_sub(self.supply)
    }

    fn listing(&self, type_id: u64) -> Result<&Listing, String> {
        self.listings.iter().find(|l| l.type_id == type_id).ok_or_else(|| "Depots do not trade this type.".to_string())
    }

    fn holds(&self) -> u64 {
        self.listings.iter().map(|l| l.stock).sum()
    }
}

/// How many of a type one strike removes: enough to clear the shortage, and at
/// least one while there is any (`plan`, "sabotage"). `unit` = 0 is unknown.
fn exposed(stock: u64, draw: u64, supply: u64, unit: u64) -> u64 {
    if stock == 0 || unit == 0 || draw <= supply {
        return 0;
    }
    stock.min(1 + (draw - supply - 1) / unit)
}

/// A ship type as a depot needs it. Pure over the synced catalogue.
#[derive(Clone, Debug, Default)]
struct Ship {
    name: String,
    /// What the ship itself draws; `None` until the catalogue is read.
    passive: Option<u64>,
    ambit: Option<&'static str>,
    ambit_bits: u64,
    health: Option<f64>,
}

impl Ship {
    /// What one in stock draws: four times the ship's own.
    fn unit(&self) -> Option<u64> {
        self.passive.map(|p| p.saturating_mul(4))
    }
}

const AMBITS: [(&str, u64); 4] = [("water", 2), ("land", 4), ("air", 8), ("space", 16)];

type Ships = HashMap<u64, Ship>;

fn ships_from(types: &HashMap<String, crate::game_state::StructTypeInfo>) -> Ships {
    SHIPS
        .iter()
        .map(|(id, name, _)| {
            let t = types.get(&id.to_string());
            let mask = t.and_then(|t| t.possible_ambit).unwrap_or(0);
            let ship = Ship {
                name: t.map(|t| t.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| name.to_string()),
                passive: t.and_then(|t| t.passive_draw).map(|d| d.max(0.0) as u64),
                ambit: AMBITS.iter().find(|(_, b)| mask & b != 0).map(|(n, _)| *n),
                ambit_bits: mask,
                health: t.and_then(|t| t.max_health),
            };
            (*id, ship)
        })
        .collect()
}

fn ships() -> Ships {
    crate::game_state::GAME_STATE.read().map(|g| ships_from(&g.struct_types)).unwrap_or_default()
}

// ── Reading ──────────────────────────────────────────────────────────────────

struct Read {
    at_ms: f64,
    height: u64,
    depots: Vec<Depot>,
    /// Each guild's own vault, in its own token. Absent = could not be read.
    treasuries: HashMap<String, u128>,
}

static READ: LazyLock<Mutex<Option<Arc<Read>>>> = LazyLock::new(|| Mutex::new(None));
static READING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn invalidate() {
    *lock(&READ) = None;
}

fn kept() -> Option<Arc<Read>> {
    lock(&READ).clone().filter(|r| crate::chain_clock::now_ms() - r.at_ms < READ_MS)
}

async fn all(client: &CosmosClient) -> Result<Arc<Read>, String> {
    if let Some(r) = kept() {
        return Ok(r);
    }
    let _one = READING.lock().await;
    if let Some(r) = kept() {
        return Ok(r);
    }
    let rows = client.lcd_rows("/structs/fleet-depot", "depots").await?;
    let depots = rows.iter().map(Depot::of).collect::<Result<Vec<_>, _>>()?;
    let c = client.clone();
    let treasuries = crate::mcp::loop_util::map_concurrent(depots.iter().map(|d| (d.guild.clone(), d.denom.clone())).collect(), 6, move |(guild, denom)| {
        let c = c.clone();
        async move {
            let held = crate::mcp::guild_economy::vault_balance(&c, &guild, &denom).await.ok()?;
            Some((guild, held))
        }
    })
    .await
    .into_iter()
    .flatten()
    .collect();
    let read = Arc::new(Read { at_ms: crate::chain_clock::now_ms(), height: depots.iter().map(|d| d.height).max().unwrap_or(0), depots, treasuries });
    *lock(&READ) = Some(read.clone());
    Ok(read)
}

/// One depot as the chain has it now. Acts are planned on this, never on the
/// kept list.
async fn fresh(client: &CosmosClient, id: &str) -> Result<Depot, String> {
    if !is_id(id, ObjectKind::FleetDepot) {
        return Err(format!("{id} is not a depot."));
    }
    let v = client.lcd_get(&format!("/structs/fleet-depot/{id}")).await.map_err(|e| plain(&e))?;
    Depot::of(v.get("view").unwrap_or(&v))
}

/// The chain's own quote. `ask` is its query string.
async fn quote(client: &CosmosClient, depot: &str, ask: &str) -> Result<Quote, String> {
    let v = client.lcd_get(&format!("/structs/fleet-depot/{depot}/quote?{ask}")).await.map_err(|e| plain(&e))?;
    Ok(Quote { total: numeric_u64(v.get("total")).ok_or("the quote came back without a total")?, blocked: Some(text(&v, "blockedReason")).filter(|b| !b.is_empty()) })
}

#[derive(Debug)]
struct Quote {
    total: u64,
    blocked: Option<String>,
}

async fn holds(client: &CosmosClient, owner: &str, denom: &str) -> Option<u128> {
    crate::mcp::guild_economy::vault_balance(client, owner, denom).await.ok()
}

// ── Who may ──────────────────────────────────────────────────────────────────

fn may_json(r: &Result<Resolution, String>) -> Value {
    match r {
        Ok(Resolution::Held(s)) => json!({ "ok": true, "as": s.player_id(), "label": s.words(), "why": null }),
        Ok(none) => json!({ "ok": false, "as": null, "label": null, "why": none.needs_words() }),
        Err(e) => json!({ "ok": false, "as": null, "label": null, "why": format!("Not read: {e}") }),
    }
}

/// The three rights on a guild's depot. Funding is a right on the GUILD; prices
/// and the station are rights on the depot itself.
async fn may(client: &CosmosClient, d: &Depot) -> Value {
    let (treasury, connect) = (signer::need_of("treasury"), signer::need_of("connect"));
    let (fund, list, conn) = tokio::join!(
        signer::signer_for_need(client, &treasury, &d.guild),
        signer::signer_for_need(client, &treasury, &d.id),
        signer::signer_for_need(client, &connect, &d.id)
    );
    json!({ "fund": may_json(&fund), "list": may_json(&list), "connect": may_json(&conn) })
}

/// For the list of every depot: a guild none of ours owns or belongs to is
/// answered without asking the chain for a right given by name.
fn ours_in(guild: &str) -> bool {
    let of = |pid: &str| perception::with_snapshot(|s| s.player_row(pid).map(|r| text(r, "guildId"))).flatten();
    let owner = perception::with_snapshot(|s| s.entity_of("guild", guild)).flatten().map(|g| signer::owner_in(&g, "Guild"));
    signer::held().iter().any(|h| owner.as_deref() == Some(h.player_id.as_str()) || (h.kind != signer::Kind::Replicant && of(&h.player_id).as_deref() == Some(guild)))
}

/// Our guilds' depots that draw more than they are fed: `(id, short by in mW,
/// ships anybody may destroy)`.
pub async fn ours_short() -> Result<Vec<(String, u64, u64)>, String> {
    let client = CosmosClient::new();
    let read = all(&client).await?;
    let ships = ships();
    Ok(read
        .depots
        .iter()
        .filter(|d| d.short() > 0 && ours_in(&d.guild))
        .map(|d| {
            let lose = d.listings.iter().filter_map(|l| Some(exposed(l.stock, d.draw, d.supply, ships.get(&l.type_id)?.unit()?))).sum();
            (d.id.clone(), d.short(), lose)
        })
        .collect())
}

// ── The reads the screens make ───────────────────────────────────────────────

/// Pure: a depot as the contract has it.
fn depot_json(d: &Depot, ships: &Ships, station_name: Option<String>, treasury: Option<u128>, may: Value) -> Value {
    let info = crate::guild_config::denom_registry().get(&d.denom).cloned();
    let listings: Vec<Value> = d
        .listings
        .iter()
        .map(|l| {
            let ship = ships.get(&l.type_id).cloned().unwrap_or_default();
            let unit = ship.unit();
            json!({
                "type_id": l.type_id, "name": ship.name,
                "bid": l.bid, "bid_exact": l.bid.to_string(), "ask": l.ask, "ask_exact": l.ask.to_string(),
                "maximum": l.maximum, "stock": l.stock, "unit_mw": unit,
                "can_buy": l.sells, "can_sell": l.takes,
                "exposed": unit.map(|x| exposed(l.stock, d.draw, d.supply, x)),
                "work": work_of(l.type_id),
            })
        })
        .collect();
    json!({
        "id": d.id, "guild_id": d.guild, "guild_name": some_guild(&d.guild),
        "token": info.as_ref().map(|i| i.display_name.clone()), "exponent": info.as_ref().map(|i| i.exponent), "denom": d.denom,
        "station": Some(&d.station).filter(|s| !s.is_empty()), "station_name": station_name,
        "closing": d.closing, "supply_mw": d.supply, "draw_mw": d.draw, "short_mw": d.short(), "room_mw": d.supply.saturating_sub(d.draw),
        "balance": d.balance as f64, "balance_exact": d.balance.to_string(), "treasury_exact": treasury.map(|t| t.to_string()),
        "listings": listings, "may": may,
    })
}

async fn station_name(client: &CosmosClient, id: &str) -> Option<String> {
    if id.is_empty() {
        return None;
    }
    let v = client.infra_entity("substation", id).await.ok()?;
    Some(text(v.get("Substation").unwrap_or(&v), "name")).filter(|n| !n.is_empty())
}

pub async fn list() -> Result<Value, String> {
    let client = CosmosClient::new();
    let read = all(&client).await?;
    let ships = Arc::new(ships());
    let (c, r) = (client.clone(), read.clone());
    let mut rows = crate::mcp::loop_util::map_concurrent((0..read.depots.len()).collect(), 6, move |i: usize| {
        let (c, r, ships) = (c.clone(), r.clone(), ships.clone());
        async move {
            let d = &r.depots[i];
            let rights = if ours_in(&d.guild) {
                may(&c, d).await
            } else {
                let no = json!({ "ok": false, "as": null, "label": null, "why": format!("{} decides this.", some_guild(&d.guild)) });
                json!({ "fund": no, "list": no, "connect": no })
            };
            (i, depot_json(d, &ships, station_name(&c, &d.station).await, r.treasuries.get(&d.guild).copied(), rights))
        }
    })
    .await;
    rows.sort_by_key(|(i, _)| *i);
    Ok(json!({ "height": read.height, "at_ms": read.at_ms, "depots": rows.into_iter().map(|(_, v)| v).collect::<Vec<_>>() }))
}

pub async fn one(depot: &str, player: Option<String>) -> Result<Value, String> {
    let client = CosmosClient::new();
    let d = fresh(&client, depot).await?;
    let who = whose(player.as_deref())?;
    let ships = ships();
    let (read, rights, name, treasury, token) = tokio::join!(all(&client), may(&client, &d), station_name(&client, &d.station), holds(&client, &d.guild, &d.denom), holds(&client, &who.player_id, &d.denom));
    let (blocked, fits, mine) = perception::with_snapshot(|s| (trade_block(s, &who.player_id), fits(s, &who.player_id, &d, &ships, token), hulls(s, &who.player_id, &d, &ships)))
        .unwrap_or_else(|| (Some("Your fleet has not been read yet.".into()), vec![], vec![]));
    let read = read?;
    // What this depot's vault holds of each other guild's token, to pay them with.
    let purse: HashMap<String, u128> = client
        .bank_balances(&d.vault)
        .await
        .map(|c| c.iter().filter_map(|c| Some((text(c, "denom"), text(c, "amount").parse().ok()?))).collect())
        .unwrap_or_default();
    Ok(json!({
        "depot": depot_json(&d, &ships, name, treasury, rights),
        "me": { "player": who.player_id, "name": who.name, "token_exact": token.map(|t| t.to_string()), "home": blocked.is_none(), "why_not": blocked },
        "fits": fits, "ships": mine, "imports": imports(&d, &read.depots, &purse),
    }))
}

/// What other depots would sell this one. Pure.
fn imports(d: &Depot, all: &[Depot], purse: &HashMap<String, u128>) -> Vec<Value> {
    all.iter()
        .filter(|o| o.id != d.id)
        .flat_map(|o| o.listings.iter().filter(|l| l.sells > 0).map(move |l| (o, l)))
        .map(|(o, l)| {
            json!({ "depot": o.id, "guild_id": o.guild, "type_id": l.type_id, "ask": l.ask, "ask_exact": l.ask.to_string(), "stock": l.stock,
                "denom": o.denom, "held_exact": purse.get(&o.denom).copied().unwrap_or(0).to_string() })
        })
        .collect()
}

/// One of ours by player id; `None` is the signed-in player.
fn whose(player: Option<&str>) -> Result<Held, String> {
    let held = signer::held();
    match player.map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => held.into_iter().find(|h| h.player_id == p).ok_or_else(|| format!("{p} is not one of your players.")),
        None => held.into_iter().find(|h| h.kind == signer::Kind::Primary).ok_or_else(|| "Not signed in yet.".to_string()),
    }
}

// ── A fleet at the yard ──────────────────────────────────────────────────────

/// Why this player's fleet cannot trade ships now (`tradeFleet`). Pure.
fn trade_block(s: &Snapshot, pid: &str) -> Option<String> {
    let Some(p) = s.player_row(pid) else { return Some("This player has not been read yet.".into()) };
    let (fleet, planet) = (text(p, "fleetId"), text(p, "planetId"));
    if planet.is_empty() {
        return Some("This player has no planet.".into());
    }
    let Some(f) = s.fleet_row(&fleet) else { return Some("This player has no fleet.".into()) };
    if text(f, "status") == "away" || text(f, "locationId") != planet {
        return Some("The fleet is away. It trades only at its own planet.".into());
    }
    match headroom(s, pid) {
        None => return Some("This player's power has not been read yet.".into()),
        Some(h) if h < 0 => return Some("This player is dark. Trading needs power.".into()),
        _ => {}
    }
    if s.planet_row(&planet).is_some_and(|p| matches!(text(p, "status").as_str(), "complete" | "1")) {
        return Some("This planet is finished. Move to a new one first.".into());
    }
    if s.fleets_at(&planet).iter().any(|f| *f != fleet) {
        return Some("Another fleet is at the planet. Nothing trades until it leaves.".into());
    }
    None
}

/// Capacity and station share, less what the player gives and runs; below 0 the
/// player is dark.
fn headroom(s: &Snapshot, pid: &str) -> Option<i128> {
    crate::mcp::raid_sides::power_of(s, pid).map(|(cap, load)| cap as i128 - load as i128)
}

fn gone(st: u64) -> bool {
    st & (status::DESTROYED | status::SHIPPED_OUT) != 0
}

/// Built and online, in this fleet.
fn command_on(s: &Snapshot, fleet: &str) -> bool {
    let cmd = s.fleet_row(fleet).map(|f| text(f, "commandStruct")).unwrap_or_default();
    let st = s.struct_status(&cmd);
    !cmd.is_empty() && !gone(st) && st & status::BUILT != 0 && st & status::ONLINE != 0
}

/// Each ship the depot lists, and whether this player could take one home.
fn fits(s: &Snapshot, pid: &str, d: &Depot, ships: &Ships, token: Option<u128>) -> Vec<Value> {
    let fleet = s.player_row(pid).map(|p| text(p, "fleetId")).unwrap_or_default();
    let row = s.fleet_row(&fleet);
    let (block, room, command) = (trade_block(s, pid), headroom(s, pid), command_on(s, &fleet));
    let mine: Vec<_> = s.structs.values().filter(|r| r.owner == pid && !gone(s.struct_status(&r.id))).collect();
    d.listings
        .iter()
        .map(|l| {
            let ship = ships.get(&l.type_id).cloned().unwrap_or_default();
            let count = ship.ambit.zip(row).and_then(|(a, f)| crate::mirror::world::Slots::from_row(f).counts.get(a).copied());
            let free: Vec<u64> = count
                .map(|n| (0..n).filter(|i| !mine.iter().any(|r| r.location_id == fleet && Some(r.operating_ambit.as_str()) == ship.ambit && r.slot == *i && r.type_id != "1")).collect())
                .unwrap_or_default();
            let built = mine.iter().filter(|r| r.type_id == l.type_id.to_string() && s.struct_status(&r.id) & status::BUILT != 0).count();
            let why = block.clone().or_else(|| {
                let no = |w: &str| Some(w.to_string());
                if !command {
                    no("The fleet needs its Command Ship, built and switched on.")
                } else if l.sells == 0 {
                    Some(not_selling(d, l))
                } else if free.is_empty() {
                    Some(format!("No free {} place in the fleet.", ship.ambit.unwrap_or("matching")))
                } else if ship.passive.is_none() {
                    no("This ship's power has not been read yet.")
                } else if room.is_some_and(|r| r < ship.passive.unwrap_or(0) as i128) {
                    Some(format!("It runs on {}; this player has {} spare.", format_power(ship.passive.unwrap_or(0) as f64), format_power(room.unwrap_or(0).max(0) as f64)))
                } else if token.is_some_and(|t| t < l.ask as u128) {
                    Some(format!("It costs {}.", coin(l.ask as u128, &d.denom)))
                } else {
                    None
                }
            });
            // No depot ship has a build limit in v0.24.0 (every `buildLimit` is 0).
            json!({ "type_id": l.type_id, "name": ship.name, "ambit": ship.ambit, "slots": free, "built": built, "limit": null, "power_mw": ship.passive, "can": why.is_none(), "why": why })
        })
        .collect()
}

fn not_selling(d: &Depot, l: &Listing) -> String {
    if l.stock == 0 {
        "None in stock.".into()
    } else if l.ask == 0 {
        "Not for sale.".into()
    } else if d.station.is_empty() || d.short() > 0 || d.supply == 0 {
        "The depot is short of power, so nothing trades.".into()
    } else {
        "The depot is not selling this now.".into()
    }
}

fn not_taking(d: &Depot, l: &Listing, unit: Option<u64>) -> String {
    if l.bid == 0 {
        "The depot is not buying this.".into()
    } else if d.station.is_empty() || d.short() > 0 || d.supply == 0 {
        "The depot is short of power, so nothing trades.".into()
    } else if l.stock >= l.maximum {
        "The depot has all it wants of these.".into()
    } else if unit.is_some_and(|x| d.supply - d.draw < x) {
        "The depot has no power for one more.".into()
    } else if d.balance < l.bid as u128 {
        "The depot cannot pay for one.".into()
    } else {
        "The depot is not buying this now.".into()
    }
}

/// Why a depot would not take this ship as it stands (`saleReady`), apart from
/// where its fleet is. Pure.
fn hull_block(s: &Snapshot, id: &str, ship: &Ship) -> Option<&'static str> {
    let st = s.struct_status(id);
    let ready = status::MATERIALIZED | status::BUILT | status::ONLINE;
    if gone(st) || st & status::BUILT == 0 {
        return Some("The ship is not built.");
    }
    if st & !(status::HIDDEN | SHIPPED_IN) != ready {
        return Some("The ship must be switched on.");
    }
    match (s.struct_attr(id, "health"), ship.health) {
        (Some(h), Some(full)) if (h as f64) < full => return Some("The ship is damaged. A depot takes ships at full health only."),
        (None, _) | (_, None) => return Some("The ship's health has not been read yet."),
        _ => {}
    }
    let index = id.split_once('-').and_then(|(_, n)| n.parse().ok()).unwrap_or(0);
    (s.defenders_of(index).len() > MOST_DEFENDERS).then_some("Too many structs are defending this ship.")
}

/// This player's ships a depot trades, and whether this one would take each.
fn hulls(s: &Snapshot, pid: &str, d: &Depot, ships: &Ships) -> Vec<Value> {
    let fleet = s.player_row(pid).map(|p| text(p, "fleetId")).unwrap_or_default();
    let block = trade_block(s, pid);
    let mut mine: Vec<_> = s.structs.values().filter(|r| r.owner == pid && !fleet.is_empty() && r.location_id == fleet && !gone(s.struct_status(&r.id))).collect();
    mine.sort_by_key(|r| (r.type_id.parse::<u64>().unwrap_or(0), r.id.split_once('-').and_then(|(_, n)| n.parse::<u64>().ok())));
    mine.iter()
        .filter_map(|r| {
            let t: u64 = r.type_id.parse().ok()?;
            let (ship, l) = (ships.get(&t)?, d.listing(t).ok()?);
            let why = block.clone().or_else(|| hull_block(s, &r.id, ship).map(String::from)).or_else(|| (l.takes == 0).then(|| not_taking(d, l, ship.unit())));
            Some(json!({ "id": r.id, "type_id": t, "name": ship.name, "ambit": r.operating_ambit, "slot": r.slot, "can": why.is_none(), "why": why, "bid": l.bid, "bid_exact": l.bid.to_string() }))
        })
        .collect()
}

// ── Planning an act ──────────────────────────────────────────────────────────

#[derive(Default)]
struct Plan {
    who: Option<Signer>,
    type_url: &'static str,
    payload: Value,
    /// What the signing key itself must hold.
    bits: u64,
    /// The act by name, and as it reads once done.
    title: String,
    said: String,
    about: String,
    lines: Vec<(&'static str, String)>,
    total: Option<u128>,
    denom: String,
    after: Value,
    warnings: Vec<String>,
    problems: Vec<String>,
    sale: Option<Sale>,
}

impl Plan {
    fn line(&mut self, k: &'static str, v: impl Into<String>) {
        self.lines.push((k, v.into()));
    }
    fn refuse(&mut self, why: impl Into<String>) {
        self.problems.push(why.into());
    }
    fn signer(&mut self, r: Resolution) {
        match r {
            Resolution::Held(s) => self.who = Some(s),
            none => self.refuse(none.needs_words().unwrap_or_else(|| "None of your players may do this.".into())),
        }
    }
}

/// A player's own act: signed by that player's own key.
fn own(h: Held) -> Signer {
    Signer { held: h, via: Via::Owner, right: None, vault: true }
}

/// What a depot looks like after a change. Pure.
fn after(d: &Depot, stock: Option<u64>, draw: u64, supply: u64, balance: Option<u128>) -> Value {
    json!({ "stock": stock.unwrap_or_else(|| d.holds()), "draw_mw": draw, "supply_mw": supply, "balance_exact": balance.map(|b| b.to_string()) })
}

/// Pure: the ships anybody could destroy once the depot is `draw` against
/// `supply`, the worst strike of each type added up.
fn at_risk(d: &Depot, ships: &Ships, draw: u64, supply: u64) -> u64 {
    // Strikes repeat until the draw fits, so what is lost is what must go. The
    // smallest ships make the largest number.
    let mut over = draw.saturating_sub(supply);
    let mut units: Vec<(u64, u64)> = d.listings.iter().filter_map(|l| Some((ships.get(&l.type_id)?.unit()?, l.stock))).filter(|(x, n)| *x > 0 && *n > 0).collect();
    units.sort_unstable();
    let mut lost = 0;
    for (unit, stock) in units {
        if over == 0 {
            break;
        }
        let n = exposed(stock, over, 0, unit);
        lost += n;
        over = over.saturating_sub(n * unit);
    }
    lost
}

fn ship_name(ships: &Ships, t: u64) -> String {
    ships.get(&t).map(|s| s.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("type {t}"))
}

async fn plan(client: &CosmosClient, op: &str, args: &Value) -> Result<Plan, String> {
    let d = fresh(client, &text(args, "depot")).await?;
    let ships = ships();
    let mut p = Plan { denom: d.denom.clone(), about: d.id.clone(), ..Plan::default() };
    match op {
        "fund" | "withdraw" => plan_money(client, &mut p, &d, op, args).await?,
        "list" => plan_list(client, &mut p, &d, &ships, args).await?,
        "connect" => plan_connect(client, &mut p, &d, &ships, args).await?,
        "disconnect" => plan_disconnect(client, &mut p, &d, &ships).await?,
        "buy" => plan_buy(client, &mut p, &d, &ships, args).await?,
        "import" => plan_import(client, &mut p, &d, &ships, args).await?,
        "sell" => plan_sell(client, &mut p, &d, &ships, args).await?,
        "sabotage" => plan_sabotage(&mut p, &d, &ships, args)?,
        other => return Err(format!("'{other}' is not something a depot does.")),
    }
    if let Some(s) = p.who.as_ref() {
        if let Some(why) = signer_lacks(&s.held.address, p.bits, &bits::describe(p.bits)).await {
            p.refuse(why);
        }
    }
    Ok(p)
}

/// The guild's vault and the depot's (`treasury`). A withdrawal takes any token;
/// a deposit only guild tokens.
async fn plan_money(client: &CosmosClient, p: &mut Plan, d: &Depot, op: &str, args: &Value) -> Result<(), String> {
    let denom = Some(text(args, "denom")).filter(|x| !x.is_empty()).unwrap_or_else(|| d.denom.clone());
    let amount: u128 = text(args, "amount").parse().map_err(|_| "Enter an amount.".to_string())?;
    let funding = op == "fund";
    let (from, to) = if funding { (&d.guild, &d.id) } else { (&d.id, &d.guild) };
    if amount == 0 {
        p.refuse("Enter an amount.");
    }
    if funding && !denom.strip_prefix("uguild.").is_some_and(|g| is_id(g, ObjectKind::Guild)) {
        p.refuse("A depot holds guild tokens only.");
    }
    p.signer(signer::signer_for_need(client, &signer::need_of("treasury"), &d.guild).await?);
    let (has, there) = tokio::join!(holds(client, from, &denom), holds(client, to, &denom));
    let has = has.ok_or("The vault could not be read. Try again.")?;
    if amount > has {
        p.refuse(format!("That vault holds {}.", coin(has, &denom)));
    }
    p.type_url = VAULT_SEND;
    p.payload = json!({ "ownerId": from, "recipientOwnerId": to, "amount": [{ "denom": denom, "amount": amount.to_string() }] });
    p.bits = bits::TOKEN_TRANSFER;
    let sum = coin(amount, &denom);
    (p.title, p.said) = if funding { ("Fund the depot".into(), format!("put {sum} in {}'s depot", some_guild(&d.guild))) } else { ("Withdraw from the depot".into(), format!("took {sum} back from {}'s depot", some_guild(&d.guild))) };
    let left = has.saturating_sub(amount);
    let grown = there.map(|t| t.saturating_add(amount));
    p.line(if funding { "Guild treasury after" } else { "Depot after" }, coin(left, &denom));
    if let Some(g) = grown {
        p.line(if funding { "Depot after" } else { "Guild treasury after" }, coin(g, &denom));
    }
    let own_after = if denom != d.denom { Some(d.balance) } else if funding { grown } else { Some(left) };
    if !funding && denom == d.denom && d.listings.iter().any(|l| l.takes > 0 && (l.bid as u128) > left) {
        p.warnings.push("The depot could no longer pay for ships it offers to buy.".into());
    }
    p.after = after(d, None, d.draw, d.supply, own_after);
    p.total = Some(amount);
    p.denom = denom;
    Ok(())
}

async fn plan_list(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let t = whole(args, "type_id", "The ship type")?;
    let l = d.listing(t)?;
    let (bid, ask, most) = (whole(args, "bid", "The buying price")?, whole(args, "ask", "The selling price")?, whole(args, "maximum", "The limit")?);
    p.signer(signer::signer_for_need(client, &signer::need_of("treasury"), &d.id).await?);
    if (bid, ask, most) == (l.bid, l.ask, l.maximum) {
        p.refuse("Those are already the prices and the limit.");
    }
    let name = ship_name(ships, t);
    p.type_url = LIST;
    p.payload = json!({ "depotId": d.id, "typeId": t.to_string(), "bid": bid.to_string(), "ask": ask.to_string(), "maximum": most.to_string() });
    p.bits = bits::TOKEN_TRANSFER;
    p.title = format!("{name} prices");
    p.said = format!("set {}'s prices for {name}", some_guild(&d.guild));
    let price = |n: u64, none: &str| if n == 0 { none.to_string() } else { coin(n as u128, &d.denom) };
    p.line("Buys at", price(bid, "Not buying"));
    p.line("Sells at", price(ask, "Not selling"));
    p.line("Holds up to", most.to_string());
    let unit = ships.get(&t).and_then(Ship::unit);
    if bid > 0 && most > l.stock {
        if let Some(x) = unit {
            p.line("Power if full", format_power((d.draw + (most - l.stock).saturating_mul(x)) as f64));
        }
        if d.station.is_empty() {
            p.warnings.push("The depot has no station, so nothing trades yet.".into());
        } else if d.balance < bid as u128 {
            p.warnings.push(format!("The depot holds {}: it cannot pay for one.", coin(d.balance, &d.denom)));
        }
        if unit.is_some_and(|x| d.supply.saturating_sub(d.draw) < x) && !d.station.is_empty() {
            p.warnings.push("The depot has no power for one more.".into());
        }
    } else if bid > 0 {
        p.warnings.push(format!("It holds {} already, so it buys none.", l.stock));
    }
    if ask > 0 && bid > ask {
        p.warnings.push("It pays more than it sells for: anybody can buy a ship here and sell it straight back.".into());
    }
    p.after = after(d, Some(l.stock), d.draw, d.supply, Some(d.balance));
    Ok(())
}

async fn plan_connect(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let station = text(args, "station");
    if !is_id(&station, ObjectKind::Substation) {
        return Err("Choose a station.".into());
    }
    let need = signer::need_of("connect");
    let v = client.query_entity("substation", &station).await?;
    p.signer(signer::signer_for_need(client, &need, &d.id).await?);
    // The same signer needs the right on the station too (`CanManageConnectionsBy`).
    let chain = signer::owner_chain(client, &station).await?;
    if let Some(s) = p.who.clone() {
        if signer::rights_of(client, s.player_id(), &chain).await.grants(need.bits).is_none() {
            p.refuse(format!("{} may not connect anything to {station}.", s.held.name));
        }
    }
    if d.station == station {
        p.refuse("The depot is already on that station.");
    }
    if crate::mcp::tools::board_pages::substation_deletion_pending(&v) {
        p.refuse("That station is closing.");
    }
    let shift = substations::shift(&v, &station, 0.0, 0.0, 1, &[], None);
    let supply = numeric_u64(shift.get("share_after_mw")).ok_or("The station's power could not be read.")?;
    let name = Some(text(v.get("Substation").unwrap_or(&v), "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| station.clone());
    p.type_url = CONNECT;
    p.payload = json!({ "depotId": d.id, "substationId": station });
    p.bits = bits::SUBSTATION_CONNECTION;
    p.title = "Connect the depot".into();
    p.said = format!("connected {}'s depot to {name}", some_guild(&d.guild));
    p.line("Station", name);
    p.line("Power it gets", format_power(supply as f64));
    p.line("Power it needs", format_power(d.draw as f64));
    let losing = shift.pointer("/losing/count").and_then(Value::as_u64).unwrap_or(0);
    if losing > 0 {
        p.warnings.push(format!("{losing} {} on that station would go dark: one more connection shrinks every share.", if losing == 1 { "player" } else { "players" }));
    }
    risk(p, d, ships, d.draw, supply);
    let guild_owner = signer::owner_chain(client, &d.id).await?.guild_owner.unwrap_or_default();
    let runs = chain.owner_player();
    if chain.owner != d.guild && runs != guild_owner && runs != p.who.as_ref().map_or("", |s| s.player_id()) {
        p.warnings.push(format!("{} runs that station and can disconnect the depot at any time. Its ships would then be open to anybody.", feed::name_of(runs)));
    }
    p.after = after(d, None, d.draw, supply, Some(d.balance));
    Ok(())
}

fn risk(p: &mut Plan, d: &Depot, ships: &Ships, draw: u64, supply: u64) {
    let lost = at_risk(d, ships, draw, supply);
    if lost > 0 {
        p.warnings.push(format!("Too little power for what it holds: any player could destroy up to {lost} {}.", if lost == 1 { "ship" } else { "ships" }));
    }
}

async fn plan_disconnect(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships) -> Result<(), String> {
    if d.station.is_empty() {
        p.refuse("The depot is not on a station.");
    } else {
        let by_depot = signer::signer_for_need(client, &signer::need_of("connect"), &d.id).await?;
        // Whoever administers the station may put the depot off it.
        let r = match by_depot {
            Resolution::Held(_) => by_depot,
            none => match signer::signer_for_need(client, &signer::need_of("set_rank"), &d.station).await? {
                Resolution::Held(s) => Resolution::Held(s),
                _ => none,
            },
        };
        p.signer(r);
    }
    p.type_url = DISCONNECT;
    p.payload = json!({ "depotId": d.id, "substationId": d.station });
    p.bits = bits::SUBSTATION_CONNECTION;
    p.title = "Disconnect the depot".into();
    p.said = format!("took {}'s depot off {}", some_guild(&d.guild), d.station);
    p.line("Station", d.station.clone());
    p.line("Ships it holds", d.holds().to_string());
    p.warnings.push("Nothing trades until it is connected again.".into());
    risk(p, d, ships, d.draw, 0);
    p.after = after(d, None, d.draw, 0, Some(d.balance));
    Ok(())
}

async fn plan_buy(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let t = whole(args, "type_id", "The ship type")?;
    let l = d.listing(t)?;
    let who = whose(Some(text(args, "player").as_str()))?;
    let ship = ships.get(&t).cloned().unwrap_or_default();
    let ambit = Some(text(args, "ambit").to_ascii_lowercase()).filter(|a| !a.is_empty()).or_else(|| ship.ambit.map(String::from)).unwrap_or_default();
    let slot = whole(args, "slot", "The place in the fleet")?;
    let Some((_, bit)) = AMBITS.iter().find(|(a, _)| *a == ambit) else { return Err("Choose space, air, land or water.".into()) };
    let price = l.ask as u128;
    let most = Some(text(args, "max_total")).filter(|m| !m.is_empty()).map_or(Ok(l.ask), |_| whole(args, "max_total", "The most you would pay"))?;
    let token = holds(client, &who.player_id, &d.denom).await;
    let fit = perception::with_snapshot(|s| fits(s, &who.player_id, d, ships, token)).unwrap_or_default().into_iter().find(|f| f["type_id"] == json!(t));
    match &fit {
        None => p.refuse("Your fleet has not been read yet."),
        Some(f) => {
            if let Some(w) = f["why"].as_str() {
                p.refuse(w);
            } else if ship.ambit_bits & bit == 0 {
                p.refuse(format!("A {} does not go in {ambit}.", ship.name));
            } else if !f["slots"].as_array().is_some_and(|a| a.contains(&json!(slot))) {
                p.refuse("That place in the fleet is taken.");
            }
        }
    }
    if l.ask > most {
        p.refuse(format!("The price is now {}, above the most you agreed to.", coin(price, &d.denom)));
    }
    if p.problems.is_empty() {
        let q = quote(client, &d.id, &format!("typeId={t}&playerId={}&operatingAmbit={ambit}&slot={slot}", who.player_id)).await?;
        p.problems.extend(q.blocked.as_deref().map(plain));
    }
    let name = ship_name(ships, t);
    p.type_url = BUY;
    p.payload = json!({ "depotId": d.id, "typeId": t.to_string(), "denom": d.denom, "maximumTotal": most.to_string(), "deliveryMode": "fleet",
        "operatingAmbit": ambit, "slot": slot.to_string(), "recipientDepotId": "", "quantity": "1" });
    p.bits = bits::PLAY | bits::TOKEN_TRANSFER;
    p.title = format!("Buy a {name}");
    p.said = format!("bought a {name} from {}'s depot", some_guild(&d.guild));
    p.about = who.player_id.clone();
    p.line("Ship", name);
    p.line("Goes to", format!("{}, {ambit} place {}", who.name, slot + 1));
    p.line("Price", coin(price, &d.denom));
    if let Some(h) = token {
        p.line("You keep", coin(h.saturating_sub(price), &d.denom));
    }
    if let Some(w) = ship.passive {
        p.line("Runs on", format_power(w as f64));
    }
    p.total = Some(price);
    p.after = after(d, Some(l.stock.saturating_sub(1)), d.draw.saturating_sub(ship.unit().unwrap_or(0)), d.supply, Some(d.balance.saturating_add(price)));
    p.who = Some(own(who));
    Ok(())
}

/// Ships bought by one depot from another, paid from the RECEIVING depot's
/// vault in the source's token.
async fn plan_import(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let from = fresh(client, &text(args, "from")).await?;
    let (t, n) = (whole(args, "type_id", "The ship type")?, whole(args, "quantity", "How many")?);
    let (theirs, ours) = (from.listing(t)?, d.listing(t)?);
    p.signer(signer::signer_for_need(client, &signer::need_of("treasury"), &d.id).await?);
    let total = theirs.ask.checked_mul(n).ok_or("That is too many.")?;
    let most = Some(text(args, "max_total")).filter(|m| !m.is_empty()).map_or(Ok(total), |_| whole(args, "max_total", "The most you would pay"))?;
    let unit = ships.get(&t).and_then(Ship::unit).unwrap_or(0);
    let purse = holds(client, &d.id, &from.denom).await;
    if n == 0 {
        p.refuse("Choose how many.");
    } else if from.id == d.id {
        p.refuse("A depot cannot bring in ships from itself.");
    } else if theirs.sells < n {
        p.refuse(if theirs.sells == 0 { not_selling(&from, theirs) } else { format!("Only {} for sale there.", theirs.sells) });
    } else if ours.stock.saturating_add(n) > ours.maximum {
        p.refuse(format!("This depot holds {} and is limited to {}. Raise its limit first.", ours.stock, ours.maximum));
    } else if d.supply < d.draw.saturating_add(n.saturating_mul(unit)) {
        p.refuse("This depot does not have the power for that many.");
    } else if total > most {
        p.refuse(format!("The price is now {}, above the most you agreed to.", coin(total as u128, &from.denom)));
    } else if purse.is_some_and(|h| h < total as u128) {
        p.refuse(format!("This depot holds {}. Fund it with their token first.", coin(purse.unwrap_or(0), &from.denom)));
    } else {
        let q = quote(client, &from.id, &format!("typeId={t}&recipientDepotId={}&quantity={n}&operatingAmbit=none", d.id)).await?;
        p.problems.extend(q.blocked.as_deref().map(plain));
    }
    let name = ship_name(ships, t);
    p.type_url = BUY;
    p.payload = json!({ "depotId": from.id, "typeId": t.to_string(), "denom": from.denom, "maximumTotal": most.to_string(), "deliveryMode": "depot",
        "operatingAmbit": "none", "slot": "0", "recipientDepotId": d.id, "quantity": n.to_string() });
    p.bits = bits::TOKEN_TRANSFER;
    p.title = format!("Bring in {name}");
    p.said = format!("brought {n} {name} from {}'s depot to {}'s", some_guild(&from.guild), some_guild(&d.guild));
    p.line("From", some_guild(&from.guild));
    p.line("Ships", format!("{n} {name}"));
    p.line("Price", coin(total as u128, &from.denom));
    if let Some(h) = purse {
        p.line("Depot keeps", coin(h.saturating_sub(total as u128), &from.denom));
    }
    p.total = Some(total as u128);
    p.after = after(d, Some(ours.stock + n), d.draw.saturating_add(n.saturating_mul(unit)), d.supply, Some(d.balance));
    p.denom = from.denom;
    Ok(())
}

async fn plan_sell(client: &CosmosClient, p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let id = text(args, "struct");
    if !is_id(&id, ObjectKind::Struct) {
        return Err("Choose a ship.".into());
    }
    let who = whose(Some(text(args, "player").as_str()))?;
    let row = perception::with_snapshot(|s| hulls(s, &who.player_id, d, ships).into_iter().find(|r| r["id"] == json!(id))).flatten();
    let Some(row) = row else { return Err(format!("{id} is not a ship in {}'s fleet.", who.name)) };
    let t = row["type_id"].as_u64().unwrap_or(0);
    let l = d.listing(t)?;
    let least = Some(text(args, "min_total")).filter(|m| !m.is_empty()).map_or(Ok(l.bid), |_| whole(args, "min_total", "The least you would take"))?;
    if let Some(w) = row["why"].as_str() {
        p.refuse(w);
    } else if l.bid < least {
        p.refuse(format!("The depot now pays {}, below the least you agreed to.", coin(l.bid as u128, &d.denom)));
    } else if least == 0 {
        p.refuse("The least you would take must be above zero.");
    } else {
        let q = quote(client, &d.id, &format!("structId={id}&playerId={}", who.player_id)).await?;
        p.problems.extend(q.blocked.as_deref().map(plain));
    }
    if !crate::hasher::hash_enabled() {
        p.refuse("Hashing is switched off, and a sale needs a proof.");
    } else if crate::hasher::pause::paused() {
        p.warnings.push("Hashing is paused. The proof starts when you resume it.".into());
    }
    let (name, unit) = (ship_name(ships, t), ships.get(&t).and_then(Ship::unit).unwrap_or(0));
    p.type_url = SELL;
    p.payload = json!({ "depotId": d.id, "structId": id, "denom": d.denom, "minimumTotal": least.to_string() });
    p.bits = bits::PLAY | bits::TOKEN_TRANSFER;
    p.title = format!("Sell a {name}");
    p.said = format!("sold a {name} to {}'s depot", some_guild(&d.guild));
    p.about = id.clone();
    p.line("Ship", format!("{name} {id}"));
    p.line("You get", coin(l.bid as u128, &d.denom));
    if least != l.bid {
        p.line("No less than", coin(least as u128, &d.denom));
    }
    p.line("Proof", format!("{:.1} billion hashes on average", work_of(t) as f64 / 1e9));
    p.warnings.push("The ship leaves your fleet for good. The sale is signed when its proof is found.".into());
    p.total = Some(l.bid as u128);
    p.after = after(d, Some(l.stock + 1), d.draw.saturating_add(unit), d.supply, Some(d.balance.saturating_sub(l.bid as u128)));
    p.sale = Some(Sale { index: who.index, player: who.player_id.clone(), depot: d.id.clone(), denom: d.denom.clone(), least, type_id: t, reference: 0, name });
    p.who = Some(own(who));
    Ok(())
}

fn plan_sabotage(p: &mut Plan, d: &Depot, ships: &Ships, args: &Value) -> Result<(), String> {
    let t = whole(args, "type_id", "The ship type")?;
    let l = d.listing(t)?;
    let who = whose(Some(text(args, "player").as_str()))?;
    let name = ship_name(ships, t);
    let unit = ships.get(&t).and_then(Ship::unit).ok_or("This ship's power has not been read yet.")?;
    let n = exposed(l.stock, d.draw, d.supply, unit);
    if n == 0 {
        p.refuse(if l.stock == 0 { "The depot holds none of these." } else { "Nothing is exposed: the depot has the power for all it holds." });
    }
    let guild = some_guild(&d.guild);
    p.type_url = SABOTAGE;
    p.payload = json!({ "depotId": d.id, "typeId": t.to_string() });
    p.bits = bits::PLAY;
    p.title = format!("Strike {guild}'s depot");
    p.said = format!("struck {guild}'s depot for {n} {name}");
    p.line("Destroys", format!("{n} of {} {name}", l.stock));
    p.line("Depot is short", format_power(d.short() as f64));
    let mine = perception::with_snapshot(|s| s.player_row(&who.player_id).map(|r| text(r, "guildId"))).flatten();
    if mine.as_deref() == Some(d.guild.as_str()) {
        p.warnings.push("This is your own guild's depot.".into());
    }
    p.after = after(d, Some(l.stock - n), d.draw.saturating_sub(n.saturating_mul(unit)), d.supply, Some(d.balance));
    p.who = Some(own(who));
    Ok(())
}

// ── Preview and act ──────────────────────────────────────────────────────────

/// Exactly what would be signed, and by whom.
fn review_key(op: &str, p: &Plan) -> String {
    let who = p.who.as_ref().map(|s| json!([s.player_id(), s.index()]));
    hex::encode(Sha256::digest(json!([op, p.type_url, p.payload, who]).to_string().as_bytes()))
}

fn answer(op: &str, p: &Plan) -> Value {
    let ok = p.problems.is_empty() && p.who.is_some();
    json!({
        "op": op, "ok": ok, "why": p.problems.first(),
        "signer": p.who.as_ref().map(|s| json!({ "id": s.player_id(), "label": s.words() })),
        "title": p.title,
        "lines": p.lines.iter().map(|(k, v)| json!({ "k": k, "v": v })).collect::<Vec<_>>(),
        "total": p.total.map(|t| t as f64), "total_exact": p.total.map(|t| t.to_string()), "denom": p.denom,
        "after": p.after, "warnings": p.warnings, "key": ok.then(|| review_key(op, p)),
    })
}

pub async fn preview(op: &str, args: &Value) -> Result<Value, String> {
    Ok(answer(op, &plan(&CosmosClient::new(), op, args).await?))
}

fn done_line(words: String, about: &str) -> FeedLine {
    let l = FeedLine::acting(words).sev(Severity::Notice);
    match feed::Ref::of_id(about) {
        Some(r) => l.about(r),
        None => l,
    }
}

pub async fn execute(app: &tauri::AppHandle, op: &str, args: &Value, reviewed: &str) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let client = CosmosClient::new();
    let p = plan(&client, op, args).await?;
    if let Some(why) = p.problems.first() {
        return Err(why.clone());
    }
    let Some(who) = p.who.as_ref() else { return Err("None of your players may do this.".into()) };
    if review_key(op, &p) != reviewed {
        return Err("What this would sign has changed. Review it again.".into());
    }
    if let Some(sale) = p.sale.clone() {
        return start_sale(app, &client, &text(&p.payload, "structId"), sale).await;
    }
    let run = async {
        let tx = crate::mcp::tx_retry::sign_once(app, who.index(), p.type_url, p.payload.clone(), format!("depot:{op}")).await.map_err(|e| plain(&e))?;
        crate::mcp::contribution::executed(&tx).await.map_err(|e| plain(&e))
    };
    let res = feed::reported(&p.title, Severity::Notice, run, |_| done_line(p.said.clone(), &p.about)).await;
    invalidate();
    let tx = res?;
    Ok(json!({ "ok": true, "tx": tx, "said": sentence(&p.said) }))
}

fn sentence(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| format!("{}{}.", f.to_uppercase(), c.as_str())).unwrap_or_default()
}

// ── A sale: its proof, then its signature ────────────────────────────────────

/// What a ship's owner agreed to, kept while its proof is found.
#[derive(Clone, Debug, PartialEq)]
struct Sale {
    index: u32,
    player: String,
    depot: String,
    denom: String,
    /// The least they agreed to take.
    least: u64,
    type_id: u64,
    reference: u64,
    name: String,
}

/// Ship id → its sale. In memory only, as the proof is: neither outlives the app.
static SALES: LazyLock<DashMap<String, Sale>> = LazyLock::new(DashMap::new);

/// `DepotChallenge`: what a sale's proof is made against. Pure.
fn challenge(chain: &str, seller: &str, ship: &str, type_id: u64, reference: u64, work: u64, header: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(PROOF_VERSION.as_bytes());
    for s in [chain, seller, ship] {
        h.update((s.len() as u16).to_be_bytes());
        h.update(s.as_bytes());
    }
    for n in [type_id, reference, work] {
        h.update(n.to_be_bytes());
    }
    h.update(header);
    h.finalize().into()
}

/// The chain's sale work, checked against what this app would have asked for
/// itself: a proof made against anything else would be wasted. Pure.
fn sale_job(v: &Value, chain: &str, ship: &str, sale: &Sale) -> Result<job::Job, String> {
    if let Some(b) = Some(text(v, "blockedReason")).filter(|b| !b.is_empty()) {
        return Err(plain(&b));
    }
    let j = job::from_sell_work(v).map_err(|e| e.to_string())?;
    let header = hex::decode(text(v, "header")).map_err(|_| "The sale's block could not be read.".to_string())?;
    let ours = challenge(chain, &sale.player, ship, sale.type_id, j.start, u(v, "work"), &header);
    if j.object_id != ship || u(v, "work") != work_of(sale.type_id) || header.len() != 32 || ours != j.challenge {
        return Err("The chain asks for a different proof than this app makes. Update the app before selling ships.".into());
    }
    Ok(j)
}

async fn start_sale(app: &tauri::AppHandle, client: &CosmosClient, ship: &str, mut sale: Sale) -> Result<Value, String> {
    use tauri::Manager;
    let registry = app.try_state::<Arc<TaskRegistry>>().ok_or("The hashing engine is not running.")?;
    if registry.tasks.contains_key(ship) {
        return Err("This ship is being sold already, or another proof is running for it.".into());
    }
    let chain = crate::mcp::native_signer::chain_id(&crate::mcp::cosmos_client::reactor_api_base()).await?;
    let v = client.lcd_get(&format!("/structs/fleet-depot/sell-work/{ship}")).await.map_err(|e| plain(&e))?;
    let j = sale_job(&v, &chain, ship, &sale)?;
    sale.reference = j.start;
    let name = sale.name.clone();
    SALES.insert(ship.to_string(), sale);
    if let Err(e) = crate::hasher::start_hash_task_core(TaskParams::from_job(&j), app.clone(), registry.inner()) {
        SALES.remove(ship);
        return Err(e);
    }
    Ok(json!({ "ok": true, "task": ship, "said": format!("Selling the {name}. It is signed when its proof is found.") }))
}

/// The message a found proof is sent in. Pure.
fn sell_payload(sale: &Sale, ship: &str, proof: &str, nonce: &str) -> Value {
    json!({ "depotId": sale.depot, "structId": ship, "denom": sale.denom, "minimumTotal": sale.least.to_string(),
        "referenceHeight": sale.reference.to_string(), "proof": proof, "nonce": nonce })
}

/// Why a found proof should not be sent after all. Pure.
fn still_good(sale: &Sale, q: &Quote) -> Result<(), String> {
    match &q.blocked {
        Some(b) => Err(plain(b)),
        None if q.total < sale.least => Err(format!("The depot now pays {}, below the {} you agreed to.", coin(q.total as u128, &sale.denom), coin(sale.least as u128, &sale.denom))),
        None => Ok(()),
    }
}

/// The hasher found a proof: if it is a sale's, look once more and sign it.
pub fn finish_sale(app: &tauri::AppHandle, snap: &TaskStateSnapshot) {
    if !snap.result_exists || snap.task_type.as_deref().and_then(TaskType::parse) != Some(TaskType::Sell) {
        return;
    }
    let Some((ship, sale)) = SALES.remove(&snap.object_id) else { return };
    let (Some(proof), Some(nonce)) = (snap.result_hash.clone(), snap.result_nonce.clone().filter(|n| work::canonical_nonce(n))) else {
        feed::push(feed::not_sent(&format!("Sale of a {}", sale.name), "its proof came back unusable"));
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let run = async {
            let _one = SIGNING.lock().await;
            let q = quote(&CosmosClient::new(), &sale.depot, &format!("structId={ship}&playerId={}", sale.player)).await?;
            still_good(&sale, &q)?;
            let tx = crate::mcp::tx_retry::sign_once(&app, sale.index, SELL, sell_payload(&sale, &ship, &proof, &nonce), "depot:sell").await.map_err(|e| plain(&e))?;
            crate::mcp::contribution::executed(&tx).await.map_err(|e| plain(&e))?;
            Ok::<u64, String>(q.total)
        };
        let _ = feed::reported(&format!("Sale of a {}", sale.name), Severity::Notice, run, |got| {
            done_line(format!("sold a {} to {}'s depot for {}", sale.name, some_guild(&guild_of(&sale.depot)), coin(*got as u128, &sale.denom)), &sale.player)
        })
        .await;
        invalidate();
    });
}

/// The blocks a sale may land in are over with no proof found.
pub fn sale_ran_out(ship: &str) {
    if let Some((_, sale)) = SALES.remove(ship) {
        feed::push(feed::not_sent(&format!("Sale of a {}", sale.name), "no proof was found in time. Start it again"));
    }
}

/// The player stopped the proof: the ship stays.
pub fn forget_sale(ship: &str) {
    SALES.remove(ship);
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn mcp_depots() -> Result<Value, String> {
    list().await
}

#[tauri::command]
pub async fn mcp_depot(depot: String, player: Option<String>) -> Result<Value, String> {
    one(&depot, player).await
}

#[tauri::command]
pub async fn mcp_depot_preview(op: String, args: Value) -> Result<Value, String> {
    preview(&op, &args).await
}

#[tauri::command]
pub async fn mcp_depot_act(app: tauri::AppHandle, window: tauri::WebviewWindow, op: String, args: Value, reviewed: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    execute(&app, &op, &args, &reviewed).await
}

/// `structs_action depot {op, …}` for an agent: the same reads and acts, a
/// preview unless `confirm: true`.
pub async fn for_agent(app: &tauri::AppHandle, args: &Value) -> Result<Value, String> {
    let op = Some(text(args, "op")).filter(|o| !o.is_empty()).unwrap_or_else(|| "market".into());
    let mut ask = args.clone();
    // The rest of the tool names things by their id's own word.
    for (to, from) in [("depot", "depot_id"), ("station", "substation_id"), ("struct", "struct_id"), ("player", "player_id")] {
        if text(&ask, to).is_empty() && !text(&ask, from).is_empty() {
            ask[to] = json!(text(&ask, from));
        }
    }
    if op == "market" {
        return list().await;
    }
    if op == "show" {
        return one(&text(&ask, "depot"), Some(text(&ask, "player")).filter(|p| !p.is_empty())).await;
    }
    if matches!(op.as_str(), "buy" | "sell" | "sabotage") && text(&ask, "player").is_empty() {
        ask["player"] = json!(whose(None)?.player_id);
    }
    let mut seen = preview(&op, &ask).await?;
    if args.get("confirm").and_then(Value::as_bool) != Some(true) {
        seen["note"] = json!("preview only — send confirm:true to sign it");
        return Ok(seen);
    }
    if let Some(why) = seen["why"].as_str() {
        return Err(why.to_string());
    }
    execute(app, &op, &ask, seen["key"].as_str().unwrap_or("")).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::guild_admin::tests::assert_encodes;
    use crate::mcp::perception::{StructRow, GRID_ATTRS, GRID_N, STRUCT_ATTRS};

    const UP: u64 = status::MATERIALIZED | status::BUILT | status::ONLINE;

    /// Live type data, 2026-12-24: name, ambit bit, passive draw in mW, health.
    fn catalogue() -> Ships {
        let row = |id: u64, name: &str, mask: u64, draw: f64| {
            let t = crate::game_state::StructTypeInfo { id, name: name.into(), possible_ambit: Some(mask), passive_draw: Some(draw), max_health: Some(3.0), ..Default::default() };
            (id.to_string(), t)
        };
        ships_from(&HashMap::from([row(3, "Starfighter", 16, 100_000.0), row(9, "Tank", 4, 75_000.0), row(12, "Destroyer", 2, 100_000.0)]))
    }

    /// Guild 0-90007: no app has a token name for it, so amounts read raw.
    fn view(supply: u64, tank: (u64, u64, u64, u64)) -> Value {
        let (bid, ask, max, stock) = tank;
        let n = |x: u64| x.to_string();
        json!({
            "depot": { "id": "12-90007", "substationId": "4-3", "listings": [
                { "typeId": "3", "bid": "0", "ask": "0", "maximum": "0", "stock": "0" },
                { "typeId": "9", "bid": n(bid), "ask": n(ask), "maximum": n(max), "stock": n(stock) } ] },
            "guildId": "0-90007", "denom": "uguild.0-90007", "vaultAddress": "structs1depot", "supply": n(supply), "draw": n(stock * 300_000),
            "shortage": "0", "balance": "18446744073709551616", "height": "4828881", "closing": false,
            "fills": [ { "typeId": "3", "bidQuantity": "0", "askQuantity": "0" }, { "typeId": "9", "bidQuantity": "2", "askQuantity": n(stock) } ]
        })
    }

    fn depot() -> Depot {
        Depot::of(&view(3_000_000, (500, 900, 10, 4))).unwrap()
    }

    fn grid(s: &mut Snapshot, id: &str, k: &str, v: u64) {
        s.grid.entry(id.into()).or_insert([0; GRID_N])[GRID_ATTRS.iter().position(|n| *n == k).unwrap()] = v;
    }

    fn hull(s: &mut Snapshot, id: &str, ty: &str, ambit: &str, slot: u64, health: u64, st: u64) {
        s.structs.insert(id.into(), StructRow { id: id.into(), type_id: ty.into(), owner: "1-42".into(), location_type: "fleet".into(), location_id: "9-42".into(), operating_ambit: ambit.into(), slot });
        let mut a = [0; STRUCT_ATTRS.len()];
        a[STRUCT_ATTRS.iter().position(|n| *n == "health").unwrap()] = health;
        a[STRUCT_ATTRS.iter().position(|n| *n == "status").unwrap()] = st;
        s.struct_attrs.insert(id.into(), a);
    }

    /// 1-42 at home with its Command Ship and one Tank, 200 W spare.
    fn home() -> Snapshot {
        let mut s = Snapshot::default();
        s.players.insert("1-42".into(), json!({ "id": "1-42", "planetId": "2-42", "fleetId": "9-42", "substationId": "", "guildId": "0-1" }));
        s.planets.insert("2-42".into(), json!({ "id": "2-42", "owner": "1-42", "status": "active" }));
        s.fleets.insert("9-42".into(), json!({ "id": "9-42", "owner": "1-42", "locationType": "planet", "locationId": "2-42", "status": "onStation", "commandStruct": "5-1",
            "land": ["", "5-9"], "landSlots": "2", "space": ["", ""], "spaceSlots": "2" }));
        grid(&mut s, "1-42", "capacity", 325_000);
        grid(&mut s, "1-42", "structsLoad", 125_000);
        hull(&mut s, "5-1", "1", "space", 0, 6, UP);
        hull(&mut s, "5-9", "9", "land", 1, 3, UP);
        s
    }

    // ── The proof ────────────────────────────────────────────────────────────

    fn sale() -> Sale {
        Sale { index: 0, player: "1-42".into(), depot: "12-90007".into(), denom: "uguild.0-90007".into(), least: 500, type_id: 9, reference: 100, name: "Tank".into() }
    }

    fn header() -> Vec<u8> {
        (0u8..32).collect()
    }

    /// The chain's own vector (`keeper/fleet_depot_test.go`).
    const NONCE: &str = "155425483";
    const PROOF: &str = "00000001838c8025d2418c320b638e1acf500cc76034b6052277bf02d635823b";
    const CHALLENGE: &str = "5421adf1af355b55cd13e8ebb675cf4ba450383f6cd3d616788055036b77ca37";

    fn sell_work() -> Value {
        json!({ "structId": "5-123", "playerId": "1-42", "typeId": "9", "referenceHeight": "100", "expiresAt": "3700", "work": "600000000",
            "limit": "30744573456", "header": hex::encode(header()), "challenge": CHALLENGE, "height": "100", "blockedReason": "", "version": PROOF_VERSION })
    }

    #[test]
    fn the_challenge_is_the_chains_byte_for_byte() {
        let c = challenge("depot-test-1", "1-42", "5-123", 9, 100, 600_000_000, &header());
        assert_eq!(hex::encode(c), CHALLENGE);
        assert_eq!(hex::encode(work::work_digest(&c, NONCE.parse().unwrap())), PROOF);
        assert!(work::proof_score(&work::work_digest(&c, NONCE.parse().unwrap())) <= work::score_limit(600_000_000));
        // Anything else in it is another challenge.
        assert_ne!(hex::encode(challenge("depot-test-1", "1-4", "25-123", 9, 100, 600_000_000, &header())), CHALLENGE);
    }

    #[test]
    fn a_sale_becomes_a_job_only_when_the_chain_asks_for_what_we_make() {
        let j = sale_job(&sell_work(), "depot-test-1", "5-123", &sale()).unwrap();
        assert_eq!((j.kind, j.start, j.first_legal), (TaskType::Sell, 100, 101));
        assert_eq!(j.pricing, job::Pricing::Sale { limit: work::score_limit(600_000_000), expires: 100 + SALE_WINDOW });
        let but = |k: &str, v: &str| {
            let mut w = sell_work();
            w[k] = json!(v);
            sale_job(&w, "depot-test-1", "5-123", &sale()).unwrap_err()
        };
        for (k, v) in [("work", "1200000000"), ("structId", "5-124"), ("header", "00"), ("challenge", PROOF), ("referenceHeight", "99")] {
            assert!(but(k, v).contains("different proof"), "{k}: {}", but(k, v));
        }
        assert!(but("version", "structs/fleet-depot-sell/v2").contains("version"));
        assert!(but("blockedReason", "fleet depot: ineligible_hull").starts_with("The ship must be built"));
        assert!(sale_job(&sell_work(), "another-chain", "5-123", &sale()).is_err());
    }

    #[test]
    fn a_sale_costs_the_same_until_its_last_block() {
        let p = job::Pricing::Sale { limit: 77, expires: 3_700 };
        assert_eq!([100, 101, 3_700, 3_701].map(|h| p.limit_at(100, 101, h)), [0, 77, 77, 0]);
        // It survives the task's own fields, which is what a restart keeps.
        let params = TaskParams::from_job(&sale_job(&sell_work(), "depot-test-1", "5-123", &sale()).unwrap());
        assert_eq!(params.pricing().unwrap(), job::Pricing::Sale { limit: work::score_limit(600_000_000), expires: 3_700 });
        assert_eq!(params.kind(), Some(TaskType::Sell));
        let task = crate::hasher::types::TaskHandle::new(params).unwrap();
        assert_eq!(task.snapshot().expires_height.as_deref(), Some("3700"));
    }

    #[test]
    fn a_sale_is_signed_only_at_the_price_agreed() {
        let q = |total, blocked: Option<&str>| Quote { total, blocked: blocked.map(String::from) };
        assert_eq!(still_good(&sale(), &q(500, None)), Ok(()));
        assert!(still_good(&sale(), &q(499, None)).unwrap_err().contains("below the 500"));
        assert!(still_good(&sale(), &q(500, Some("fleet depot: planet_unavailable"))).unwrap_err().contains("another fleet"));
        let p = sell_payload(&sale(), "5-123", PROOF, NONCE);
        assert_encodes(SELL, &p);
        assert_eq!((p["minimumTotal"].as_str(), p["referenceHeight"].as_str()), (Some("500"), Some("100")));
    }

    // ── The maths ────────────────────────────────────────────────────────────

    #[test]
    fn a_strike_takes_what_the_shortage_exposes() {
        // Enough power, or none of the ship: nothing.
        assert_eq!(exposed(4, 1_200, 1_200, 300), 0);
        assert_eq!(exposed(0, 9_000, 0, 300), 0);
        // One mW short exposes one; exactly one ship's worth still one; a mW more, two.
        assert_eq!([1_201, 1_500, 1_501].map(|draw| exposed(4, draw, 1_200, 300)), [1, 1, 2]);
        // Never more than is there, and nothing said while the unit is unread.
        assert_eq!(exposed(4, 1_200, 0, 300), 4);
        assert_eq!(exposed(4, 90_000, 0, 300), 4);
        assert_eq!(exposed(4, 1_200, 0, 0), 0);
        assert_eq!(exposed(5, u64::MAX, 0, 1), 5);
    }

    #[test]
    fn what_a_move_puts_at_risk_stops_when_the_power_fits() {
        let d = depot();
        assert_eq!(at_risk(&d, &catalogue(), d.draw, 1_200_000), 0);
        assert_eq!(at_risk(&d, &catalogue(), d.draw, 900_000), 1);
        assert_eq!(at_risk(&d, &catalogue(), d.draw, 0), 4);
    }

    #[test]
    fn amounts_keep_every_unit() {
        assert_eq!(units(1_250_500_000, 6), "1,250.5");
        assert_eq!(units(1, 6), "0.000001");
        assert_eq!(units(18_446_744_073_709_551_616, 0), "18,446,744,073,709,551,616");
        assert_eq!(units(0, 6), "0");
    }

    // ── The shapes the screens read ──────────────────────────────────────────

    #[test]
    fn a_depot_reads_as_the_screens_expect() {
        let no = json!({ "fund": {}, "list": {}, "connect": {} });
        let v = depot_json(&depot(), &catalogue(), Some("Yard".into()), None, no);
        for k in ["id", "guild_id", "guild_name", "token", "denom", "station", "station_name", "closing", "supply_mw", "draw_mw", "short_mw", "room_mw", "balance", "balance_exact", "treasury_exact", "listings", "may"] {
            assert!(v.get(k).is_some(), "{k}");
        }
        assert_eq!(v["balance_exact"], "18446744073709551616", "a balance past u64 keeps every unit");
        assert_eq!(v["treasury_exact"], Value::Null, "an unread vault is not an empty one");
        assert_eq!((v["room_mw"].as_u64(), v["short_mw"].as_u64()), (Some(1_800_000), Some(0)));
        let tank = &v["listings"][1];
        assert_eq!(tank["unit_mw"], 300_000, "four times what the ship draws");
        assert_eq!((tank["can_buy"].as_u64(), tank["can_sell"].as_u64(), tank["exposed"].as_u64()), (Some(4), Some(2), Some(0)));
        assert_eq!((tank["bid_exact"].as_str(), tank["work"].as_u64()), (Some("500"), Some(600_000_000)));
        // A type the catalogue has not loaded has no figure, not a zero.
        let blank = depot_json(&depot(), &ships_from(&HashMap::new()), None, None, json!({}));
        assert_eq!((&blank["listings"][1]["unit_mw"], &blank["listings"][1]["exposed"]), (&Value::Null, &Value::Null));
        assert_eq!(blank["listings"][1]["name"], "Tank");
    }

    #[test]
    fn a_broken_row_is_an_error_not_an_empty_depot() {
        for k in ["supply", "draw", "balance"] {
            let mut v = view(1, (0, 0, 0, 0));
            v.as_object_mut().unwrap().remove(k);
            assert!(Depot::of(&v).unwrap_err().contains(k), "{k}");
        }
        assert!(Depot::of(&json!({ "depot": { "id": "4-7" } })).is_err());
    }

    fn fit(s: &Snapshot, d: &Depot, token: u128, t: u64) -> Value {
        fits(s, "1-42", d, &catalogue(), Some(token)).into_iter().find(|f| f["type_id"] == json!(t)).unwrap()
    }

    #[test]
    fn a_fleet_at_home_can_take_a_ship_it_can_place_run_and_pay_for() {
        let (s, d) = (home(), depot());
        let f = fit(&s, &d, 900, 9);
        assert_eq!((f["can"].as_bool(), f["ambit"].as_str(), &f["slots"], f["built"].as_u64()), (Some(true), Some("land"), &json!([0]), Some(1)), "{f}");
        assert!(fit(&s, &d, 899, 9)["why"].as_str().unwrap().starts_with("It costs 900"));
        assert_eq!(fit(&s, &d, 900, 3)["why"], "None in stock.");
        let short = Depot::of(&view(1_000_000, (500, 900, 10, 4))).unwrap();
        // The chain's fill would be 0 there; the words say why.
        let mut l = short.listings[1].clone();
        l.sells = 0;
        assert!(not_selling(&short, &l).contains("short of power"));
    }

    #[test]
    fn each_thing_that_stops_a_trade_is_named() {
        let d = depot();
        let why = |change: fn(&mut Snapshot)| {
            let mut s = home();
            change(&mut s);
            fit(&s, &d, 900, 9)["why"].as_str().unwrap_or("").to_string()
        };
        assert!(why(|s| s.fleets.get_mut("9-42").unwrap()["status"] = json!("away")).contains("away"));
        assert!(why(|s| grid(s, "1-42", "structsLoad", 400_000)).contains("dark"));
        assert!(why(|s| grid(s, "1-42", "structsLoad", 300_000)).contains("spare"));
        assert!(why(|s| { s.fleets.insert("9-8".into(), json!({ "id": "9-8", "locationType": "planet", "locationId": "2-42", "status": "away" })); }).contains("Another fleet"));
        assert!(why(|s| s.planets.get_mut("2-42").unwrap()["status"] = json!("complete")).contains("finished"));
        assert!(why(|s| hull(s, "5-1", "1", "space", 0, 6, status::MATERIALIZED | status::BUILT)).contains("Command Ship"));
        assert!(why(|s| hull(s, "5-10", "9", "land", 0, 3, UP)).contains("No free land"));
        // A ship sold or destroyed leaves its place.
        assert_eq!(why(|s| hull(s, "5-10", "9", "land", 0, 0, status::SHIPPED_OUT)), "");
        assert!(trade_block(&home(), "1-4").is_some(), "1-4 is not 1-42");
    }

    #[test]
    fn a_ship_sells_whole_switched_on_and_wanted() {
        let sells = |health: u64, st: u64, d: &Depot| {
            let mut s = home();
            hull(&mut s, "5-9", "9", "land", 1, health, st);
            let r = hulls(&s, "1-42", d, &catalogue());
            assert_eq!(r.len(), 1, "the Command Ship is not for sale");
            r[0]["why"].as_str().unwrap_or("").to_string()
        };
        assert_eq!(sells(3, UP, &depot()), "");
        assert_eq!(sells(3, UP | status::HIDDEN | SHIPPED_IN, &depot()), "", "hidden, or bought here once");
        assert!(sells(2, UP, &depot()).contains("damaged"));
        assert!(sells(3, status::MATERIALIZED | status::BUILT, &depot()).contains("switched on"));
        assert!(sells(3, UP | status::LOCKED, &depot()).contains("switched on"));
        let mut none = depot();
        none.listings[1].takes = 0;
        none.listings[1].bid = 0;
        assert!(sells(3, UP, &none).contains("not buying"));
    }

    #[test]
    fn imports_are_what_others_sell_and_what_we_hold_to_pay() {
        let (d, mut other) = (depot(), depot());
        other.id = "12-70".into();
        other.guild = "0-70".into();
        other.denom = "uguild.0-70".into();
        let rows = imports(&d, &[d.clone(), other], &HashMap::from([("uguild.0-70".to_string(), 5_000u128)]));
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0]["depot"].as_str(), rows[0]["type_id"].as_u64(), rows[0]["held_exact"].as_str()), (Some("12-70"), Some(9), Some("5000")));
    }

    // ── What is signed ───────────────────────────────────────────────────────

    #[test]
    fn every_depot_message_encodes() {
        assert_encodes(LIST, &json!({ "depotId": "12-90007", "typeId": "9", "bid": "500", "ask": "900", "maximum": "10" }));
        assert_encodes(CONNECT, &json!({ "depotId": "12-90007", "substationId": "4-3" }));
        assert_encodes(DISCONNECT, &json!({ "depotId": "12-90007", "substationId": "4-3" }));
        for (mode, ambit, to, n) in [("fleet", "land", "", "1"), ("depot", "none", "12-8", "3")] {
            assert_encodes(BUY, &json!({ "depotId": "12-90007", "typeId": "9", "denom": "uguild.0-90007", "maximumTotal": "900", "deliveryMode": mode, "operatingAmbit": ambit, "slot": "0", "recipientDepotId": to, "quantity": n }));
        }
        assert_encodes(SABOTAGE, &json!({ "depotId": "12-90007", "typeId": "9" }));
        assert_encodes(VAULT_SEND, &json!({ "ownerId": "0-90007", "recipientOwnerId": "12-90007", "amount": [{ "denom": "uguild.0-90007", "amount": "5" }] }));
    }

    fn planned() -> Plan {
        let h = Held { index: 4, player_id: "1-42".into(), address: "structs1x".into(), name: "Tallow".into(), label: String::new(), kind: signer::Kind::Replicant };
        Plan { who: Some(own(h)), type_url: SABOTAGE, payload: json!({ "depotId": "12-90007", "typeId": "9" }), total: Some(18_446_744_073_709_551_616), denom: "uguild.0-90007".into(), after: after(&depot(), Some(3), 900_000, 1, None), ..Plan::default() }
    }

    #[test]
    fn a_preview_carries_a_key_only_when_it_can_be_signed() {
        let v = answer("sabotage", &planned());
        assert_eq!((v["ok"].as_bool(), &v["why"], v["signer"]["id"].as_str()), (Some(true), &Value::Null, Some("1-42")));
        assert_eq!(v["total_exact"], "18446744073709551616");
        let key = v["key"].as_str().unwrap().to_string();
        let mut other = planned();
        other.payload["typeId"] = json!("3");
        assert_ne!(answer("sabotage", &other)["key"], key.as_str(), "another ship is another review");
        let mut no = planned();
        no.refuse("Nothing is exposed.");
        let v = answer("sabotage", &no);
        assert_eq!((v["ok"].as_bool(), v["why"].as_str(), &v["key"]), (Some(false), Some("Nothing is exposed."), &Value::Null));
    }

    #[test]
    fn a_strike_names_what_it_destroys_or_why_not() {
        let mut p = Plan::default();
        let short = Depot::of(&view(900_000, (500, 900, 10, 4))).unwrap();
        assert!(plan_sabotage(&mut p, &short, &catalogue(), &json!({ "type_id": 9, "player": "1-404" })).unwrap_err().contains("not one of your players"));
        assert!(plan_sabotage(&mut p, &short, &catalogue(), &json!({ "player": "1-42" })).unwrap_err().contains("ship type"));
        assert!(plan_sabotage(&mut p, &short, &catalogue(), &json!({ "type_id": 14, "player": "1-42" })).unwrap_err().contains("do not trade"));
    }

    #[test]
    fn every_word_the_chain_refuses_with_is_translated() {
        // `types.NewFleetDepotError` and `depotError` call sites, v0.24.0.
        for w in "invalid_currency_or_limit price_limit invalid_retail invalid_import unknown_delivery_mode price_or_currency unchanged_listing reference_window missing_reference bad_proof no_exposure invalid_quantity_or_power insufficient_stock intake_limit closed_or_overflow not_home_online planet_unavailable unknown_ship command_required ship_capacity invalid_next_struct invalid_ship not_ship_owner ineligible_hull damaged_or_unaccounted_ship defense_limit unsupported_type broken_station_link unchanged_station invalid_destination station_changed invalid_amount guild_tokens_only invalid_recipient insufficient_funds wrong_parent missing_vault missing_guild missing_depot invalid_station wrong_type invalid_quantity".split(' ') {
            let said = said_by_chain(&format!("rpc error: code = Unknown desc = fleet depot: {w}: refused")).unwrap();
            assert_ne!(said, "The depot refused this.", "{w}");
            assert!(!said.contains('_'), "{w}");
        }
        assert_eq!(said_by_chain("fleet depot: something_new"), Some("The depot refused this."));
        assert_eq!(said_by_chain("insufficient funds"), None);
        assert!(crate::mcp::error_translator::translate_error("fleet depot: no_exposure").starts_with("Nothing is exposed"));
    }

    #[test]
    fn a_depot_belongs_to_its_own_guild() {
        assert_eq!(guild_of("12-12"), "0-12");
        assert_eq!(ObjectId::parse("12-90007").unwrap().kind, ObjectKind::FleetDepot);
        assert!(!is_id("1-27", ObjectKind::FleetDepot));
    }
    /// Reads the public chain: `cargo test live_depots -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn live_depots_read_and_plan_without_signing() {
        let all = list().await.unwrap();
        let first = &all["depots"][0];
        println!("LIST {} {}", all["height"], first);
        let id = first["id"].as_str().unwrap();
        for (op, args) in [
            ("fund", json!({ "depot": id, "amount": "5" })),
            ("list", json!({ "depot": id, "type_id": 9, "bid": "500", "ask": "900", "maximum": "10" })),
            ("connect", json!({ "depot": id, "station": "4-1" })),
            ("disconnect", json!({ "depot": id })),
            ("import", json!({ "depot": id, "from": all["depots"][1]["id"], "type_id": 9, "quantity": 2 })),
        ] {
            let v = preview(op, &args).await.unwrap();
            println!("{op} {v}");
            assert_eq!(v["ok"], false, "a test holds nobody who could sign");
            assert!(v["why"].as_str().is_some_and(|w| !w.is_empty() && !w.contains('_')), "{v}");
        }
        let (s, d) = (home(), depot());
        println!("FITS {}", json!(fits(&s, "1-42", &d, &catalogue(), Some(5_000))));
        println!("SHIPS {}", json!(hulls(&s, "1-42", &d, &catalogue())));
    }
}
