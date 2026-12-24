//! Renting power, and putting it up for rent, for an agent: `structs_action
//! agreement {op, …}` and `provider {op: "create", …}`. Every op previews unless
//! `confirm: true`, and each one signs through the path the game's own windows
//! use, with the same checks.

use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::types::{numeric_f64, numeric_u64};

fn text(args: &Value, k: &str) -> String {
    args.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string()
}

fn need(args: &Value, k: &str, eg: &str) -> Result<String, String> {
    Some(text(args, k)).filter(|s| !s.is_empty()).ok_or_else(|| format!("{k} required (e.g. {eg})"))
}

fn whole(args: &Value, k: &str) -> Result<u64, String> {
    numeric_u64(args.get(k)).filter(|n| *n > 0).ok_or_else(|| format!("{k} required: a whole number above 0"))
}

/// A length in blocks: `blocks` as given, or `days` at the chain's measured
/// pace. Pure.
fn blocks_of(args: &Value, blocks_per_day: f64) -> Result<u64, String> {
    if args.get("blocks").is_some() {
        return whole(args, "blocks");
    }
    numeric_f64(args.get("days"))
        .map(|d| (d * blocks_per_day).round())
        .filter(|b| *b >= 1.0)
        .map(|b| b as u64)
        .ok_or_else(|| "blocks (or days) required".to_string())
}

/// One rental as its renter reads it. Pure.
fn row(a: &Value, tip: u64, block_secs: f64) -> Value {
    let end = numeric_u64(a.get("endBlock")).unwrap_or(0);
    json!({
        "agreement_id": a["id"], "provider_id": a["providerId"], "allocation_id": a["allocationId"],
        "power_mw": numeric_u64(a.get("capacity")),
        "power": crate::mcp::tools::format::format_power(numeric_f64(a.get("capacity")).unwrap_or(0.0)),
        "end_block": end,
        "hours_left": if tip == 0 { Value::Null } else { json!((end.saturating_sub(tip) as f64 * block_secs / 360.0).round() / 10.0) },
    })
}

async fn list() -> Result<Value, String> {
    let (me, tip) = crate::game_state::GAME_STATE.read().map(|g| (g.player_id.clone().unwrap_or_default(), g.current_block_height)).unwrap_or_default();
    if me.is_empty() {
        return Err("not signed in yet".into());
    }
    let rows = CosmosClient::new().infra_list_live("agreement", "Agreement").await?;
    let mine: Vec<Value> = rows.iter().filter(|a| a["owner"].as_str() == Some(me.as_str())).map(|a| row(a, tip, crate::chain_clock::block_secs())).collect();
    Ok(json!({ "renter": me, "rentals": mine }))
}

/// `structs_action agreement`.
pub async fn agreement(app: &tauri::AppHandle, args: &Value) -> Result<Value, String> {
    let op = Some(text(args, "op")).filter(|o| !o.is_empty()).unwrap_or_else(|| "list".into());
    let confirmed = args.get("confirm").and_then(|v| v.as_bool()).unwrap_or(false);
    match op.as_str() {
        "list" => list().await,
        "open" => {
            let provider = need(args, "provider_id", "10-5")?;
            let (mw, blocks) = (whole(args, "power_mw")?, blocks_of(args, crate::chain_clock::blocks_per_day())?);
            let landing = Some(text(args, "substation_id")).filter(|s| !s.is_empty());
            let mut ask = json!({ "provider_id": provider, "capacity": mw, "duration_blocks": blocks });
            if let Some(l) = &landing {
                ask["substation_id"] = json!(l);
            }
            // The same preview the Rent ticket shows; a refusal there is final here.
            let seen = crate::mcp::ticket_acts::preview("rent", &ask).await?;
            if !confirmed {
                return Ok(note(seen));
            }
            if let Some(why) = seen.pointer("/refusal/words").and_then(|w| w.as_str()) {
                return Err(why.to_string());
            }
            crate::mcp::energy_card::mcp_energy_rent_for(app.clone(), provider, mw, blocks, landing, None).await
        }
        "extend" => {
            let id = need(args, "agreement_id", "11-8")?;
            let more = blocks_of(args, crate::chain_clock::blocks_per_day())?;
            let (terms, end, seen) = crate::mcp::agreement_extension::preview_extend(&id, more).await?;
            if confirmed { landed(crate::mcp::agreement_extension::extend(app, terms, end).await?) } else { Ok(note(seen)) }
        }
        "capacity" | "close" => {
            let id = need(args, "agreement_id", "11-8")?;
            let value = if op == "capacity" { Some(whole(args, "power_mw")?.to_string()) } else { None };
            let (terms, seen) = crate::mcp::agreement_extension::preview_change(&id, &op, value.as_deref()).await?;
            if confirmed { landed(crate::mcp::agreement_extension::change(app, terms, op, value).await?) } else { Ok(note(seen)) }
        }
        other => Err(format!("unknown op '{other}' (list, open, extend, capacity, close)")),
    }
}

fn note(mut v: Value) -> Value {
    v["note"] = json!("preview only — send confirm:true to sign it");
    v
}

/// A refusal is an error to the caller, not a receipt.
fn landed(v: Value) -> Result<Value, String> {
    match v["state"].as_str() {
        Some("refused") => Err(v["reason"].as_str().unwrap_or("refused").to_string()),
        _ => Ok(v),
    }
}

/// `provider create`'s args as the power grid's own "offer" act takes them. Pure.
fn offer_args(args: &Value) -> Result<Value, String> {
    let most = whole(args, "power_mw")?;
    // A price is a whole number of base units for each step, so a step of 1 mW
    // is far too dear to sell: 1 kW unless less is offered.
    let per = numeric_u64(args.get("rate_capacity")).filter(|n| *n > 0).unwrap_or(1_000_000.min(most));
    let least = numeric_u64(args.get("min_mw")).filter(|n| *n > 0).unwrap_or(per);
    let access = match text(args, "access").as_str() {
        "" | "open" | "openMarket" => "openMarket",
        "guild" | "guildMarket" => "guildMarket",
        "closed" | "closedMarket" => "closedMarket",
        other => return Err(format!("access is open, guild or closed, not '{other}'")),
    };
    let mut out = json!({
        "station": need(args, "substation_id", "4-12")?, "power_mw": most, "min_mw": least,
        "rate": whole(args, "rate")?, "rate_capacity": per,
        "denom": Some(text(args, "denom")).filter(|d| !d.is_empty()).unwrap_or_else(|| "ualpha".into()),
        "min_blocks": whole(args, "min_blocks")?, "max_blocks": whole(args, "max_blocks")?, "access": access,
    });
    for k in ["provider_penalty", "consumer_penalty", "rank", "players"] {
        if let Some(v) = args.get(k) {
            out[k] = v.clone();
        }
    }
    Ok(out)
}

/// `structs_action provider {op: "create"}`: put a station's power up for rent.
pub async fn create_offer(app: &tauri::AppHandle, args: &Value) -> Result<Value, String> {
    let ask = offer_args(args)?;
    let mut seen = crate::mcp::power_grid::preview("offer", &ask).await?;
    if args.get("confirm").and_then(|v| v.as_bool()) != Some(true) {
        let per_day = ask["rate"].as_u64().unwrap_or(0) as f64 / ask["rate_capacity"].as_u64().unwrap_or(1) as f64 * 1e6 * crate::chain_clock::blocks_per_day();
        seen["price_per_kw_a_day"] = json!(if ask["denom"] == "ualpha" { crate::mcp::tools::format::format_alpha(per_day) } else { format!("{per_day:.0} {}", ask["denom"].as_str().unwrap_or("")) });
        return Ok(note(seen));
    }
    let key = seen["review_key"].as_str().unwrap_or("").to_string();
    crate::mcp::power_grid::execute(app, "offer", &ask, &key).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_length_is_blocks_or_days_at_the_measured_pace() {
        assert_eq!(blocks_of(&json!({ "blocks": 500, "days": 9 }), 57_600.0), Ok(500));
        assert_eq!(blocks_of(&json!({ "days": 1.5 }), 57_600.0), Ok(86_400));
        assert!(blocks_of(&json!({}), 57_600.0).is_err());
        assert!(blocks_of(&json!({ "blocks": 0 }), 57_600.0).is_err());
    }

    #[test]
    fn an_offer_is_priced_by_the_kilowatt_unless_told() {
        let a = json!({ "substation_id": "4-12", "power_mw": 5_000_000, "rate": 12, "min_blocks": 100, "max_blocks": 200 });
        let o = offer_args(&a).unwrap();
        assert_eq!((o["rate_capacity"].as_u64(), o["min_mw"].as_u64(), o["denom"].as_str(), o["access"].as_str()), (Some(1_000_000), Some(1_000_000), Some("ualpha"), Some("openMarket")));
        assert_eq!(offer_args(&json!({ "substation_id": "4-12", "power_mw": 4_000, "rate": 1, "min_blocks": 1, "max_blocks": 2 })).unwrap()["rate_capacity"], 4_000);
        assert!(offer_args(&json!({ "power_mw": 1, "rate": 1, "min_blocks": 1, "max_blocks": 2 })).unwrap_err().contains("substation_id"));
        let mut bad = a.clone();
        bad["access"] = json!("friends");
        assert!(offer_args(&bad).is_err());
    }

    #[test]
    fn a_rental_says_how_long_it_has() {
        let r = row(&json!({ "id": "11-8", "providerId": "10-2", "capacity": "4000", "endBlock": "3400" }), 1_000, 1.5);
        assert_eq!((r["hours_left"].as_f64(), r["power_mw"].as_u64()), (Some(1.0), Some(4_000)));
        assert!(row(&json!({ "endBlock": "9" }), 0, 1.5)["hours_left"].is_null(), "no height read is not 0 hours");
    }
}
