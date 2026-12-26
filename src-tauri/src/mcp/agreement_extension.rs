//! Extend a rented agreement using the terms the player reviewed in Energy.
use std::collections::HashMap;
use std::sync::LazyLock;
use tokio::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{cosmos_client::CosmosClient, signer, tx_retry};
use crate::matrix::refs::parse_id;

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub struct Terms {
    agreement: String,
    owner: String,
    provider: String,
    capacity: String,
    end_block: String,
    rate: String,
    denom: String,
    /// The mW one `rate` buys for a block.
    #[serde(default = "one")]
    rate_capacity: String,
    /// Why the provider takes no longer or larger rental now.
    #[serde(default)]
    shut: Option<String>,
    /// The whole coin's name, for a price in a guild's token.
    #[serde(default)]
    denom_display: Option<String>,
}

fn one() -> String {
    "1".into()
}

fn decimal(v: &Value) -> Result<String, String> {
    let value = v
        .as_str()
        .map(str::to_owned)
        .or_else(|| v.as_u64().map(|n| n.to_string()))
        .ok_or("Agreement terms are missing")?;
    if value.is_empty() || !value.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Agreement terms are invalid".into());
    }
    Ok(value)
}

fn terms_from(agreement_id: &str, a: &Value, p: &Value) -> Result<Terms, String> {
    let owner = a["owner"].as_str().unwrap_or_default();
    let provider = a["providerId"].as_str().unwrap_or_default();
    if a["id"] != agreement_id
        || !matches!(parse_id(owner), Some((1, _)))
        || p["id"] != provider
        || !matches!(parse_id(provider), Some((10, _)))
    {
        return Err("Agreement or provider record changed".into());
    }
    let denom = p["rate"]["denom"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("Provider rate denomination unavailable")?;
    Ok(Terms {
        agreement: agreement_id.into(),
        owner: owner.into(),
        provider: provider.into(),
        capacity: decimal(&a["capacity"])?,
        end_block: decimal(&a["endBlock"])?,
        rate: decimal(&p["rate"]["amount"])?,
        denom: denom.into(),
        rate_capacity: super::providers::rate_capacity(p).to_string(),
        shut: super::providers::takes_no_business(p).map(str::to_string),
        denom_display: crate::guild_config::coin_name(denom),
    })
}

#[tauri::command]
pub async fn terminal_agreement_terms(agreement_id: String) -> Result<Terms, String> {
    if !matches!(parse_id(&agreement_id), Some((11, _))) {
        return Err("Agreement ID required".into());
    }
    let client = CosmosClient::new();
    let record = client
        .lcd_get(&format!("/structs/agreement/{agreement_id}"))
        .await?;
    let a = &record["Agreement"];
    let provider = a["providerId"]
        .as_str()
        .filter(|id| matches!(parse_id(id), Some((10, _))))
        .ok_or("Provider unavailable for this agreement")?;
    let p = client
        .lcd_get(&format!("/structs/provider/{provider}"))
        .await?;
    terms_from(&agreement_id, a, &p["Provider"])
}

fn extension(reviewed: &Terms, current: &Terms, end_block: &str) -> Result<Value, String> {
    if reviewed != current {
        return Err("Agreement or price changed. Review the current terms.".into());
    }
    if let Some(why) = &current.shut {
        return Err(format!("It cannot be extended: {why}"));
    }
    let previous = current
        .end_block
        .parse::<u64>()
        .map_err(|_| "Current end block unavailable")?;
    let increase = end_block
        .parse::<u64>()
        .ok()
        .and_then(|end| end.checked_sub(previous))
        .filter(|blocks| *blocks > 0)
        .ok_or("Choose a later end block")?;
    Ok(json!({ "agreementId":current.agreement, "durationIncrease":increase.to_string() }))
}

struct Submitted {
    terms: Terms,
    target: String,
    receipt: Value,
}

impl Submitted {
    fn previous_result(&self, reviewed: &Terms, target: &str) -> Option<Value> {
        if self.terms.end_block != reviewed.end_block {
            return None;
        }
        if self.terms == *reviewed && self.target == target {
            return Some(self.receipt.clone());
        }
        Some(
            json!({"state":"refused","reason":"An extension was already submitted for the reviewed end block. Check the recorded agreement."}),
        )
    }
}

pub async fn extend(
    app: &tauri::AppHandle,
    reviewed: Terms,
    end_block: String,
) -> Result<Value, String> {
    static SUBMITTED: LazyLock<Mutex<HashMap<String, Submitted>>> =
        LazyLock::new(|| Mutex::new(HashMap::new()));
    let mut submitted = match SUBMITTED.try_lock() {
        Ok(guard) => guard,
        Err(_) => {
            return Ok(
                json!({"state":"refused","reason":"Another extension is in progress. Read current terms again."}),
            )
        }
    };
    if let Some(result) = submitted
        .get(&reviewed.agreement)
        .and_then(|last| last.previous_result(&reviewed, &end_block))
    {
        return Ok(result);
    }
    let prepare = async {
        let current = terminal_agreement_terms(reviewed.agreement.clone()).await?;
        let payload = extension(&reviewed, &current, &end_block)?;
        let owner = signer::held()
            .into_iter()
            .find(|h| h.player_id == current.owner)
            .ok_or("The agreement owner is unavailable on this device")?;
        Ok::<_, String>((payload, owner.index))
    }
    .await;
    let (payload, index) = match prepare {
        Ok(plan) => plan,
        Err(reason) => return Ok(json!({"state":"refused","reason":reason})),
    };
    Ok(
        match tx_retry::sign_once_coded(
            app,
            index,
            "/structs.structs.MsgAgreementDurationIncrease",
            payload,
            "energy:extend",
        )
        .await
        {
            Ok(result) => {
                let receipt = json!({"state":"submitted","tx":result.get("transactionHash").or_else(||result.get("txhash"))});
                submitted.insert(
                    reviewed.agreement.clone(),
                    Submitted {
                        terms: reviewed,
                        target: end_block,
                        receipt: receipt.clone(),
                    },
                );
                receipt
            }
            Err((reason, Some(_))) => json!({"state":"refused","reason":reason}),
            Err((reason, None)) => json!({"state":"unconfirmed","reason":reason}),
        },
    )
}

/// Close a rented agreement early, or change how much power it carries. Pure:
/// the message and payload for the terms the player reviewed.
///
/// The chain (agreement_cache.go): a capacity change re-bases the term on this
/// block at `remaining × capacity ÷ new capacity`, whole blocks; what no longer
/// fits is cancelled. A cancelled part, or a close, settles at the consumer
/// penalty, rounded up, and the rest comes back.
fn change_plan(reviewed: &Terms, current: &Terms, action: &str, value: Option<&str>) -> Result<(&'static str, Value), String> {
    if reviewed != current {
        return Err("Agreement or price changed. Review the current terms.".into());
    }
    let capacity = current.capacity.parse::<u64>().map_err(|_| "Current capacity unavailable")?;
    let target = || value.and_then(|v| v.trim().parse::<u64>().ok()).filter(|v| *v > 0).ok_or("Enter the new power in whole milliwatts");
    match action {
        "close" => Ok(("/structs.structs.MsgAgreementClose", json!({ "agreementId": current.agreement }))),
        "capacity" => {
            let to = target()?;
            if let Some(why) = &current.shut {
                return Err(format!("Its power cannot be changed: {why}"));
            }
            if let Some(why) = super::providers::uneven(to, current.rate_capacity.parse().unwrap_or(1)) {
                return Err(format!("Not that much power: {why}"));
            }
            if to > capacity {
                Ok(("/structs.structs.MsgAgreementCapacityIncrease", json!({ "agreementId": current.agreement, "capacityIncrease": (to - capacity).to_string() })))
            } else if to < capacity {
                Ok(("/structs.structs.MsgAgreementCapacityDecrease", json!({ "agreementId": current.agreement, "capacityDecrease": (capacity - to).to_string() })))
            } else {
                Err("That is the power it already carries".into())
            }
        }
        other => Err(format!("unknown agreement change '{other}' (close or capacity)")),
    }
}

/// Close, shrink or grow an agreement the player rents, on the reviewed terms.
/// `value` is the new capacity in mW for `capacity`. Answers like
/// [`extend`]: `{state: submitted|refused|unconfirmed, …}`.
pub async fn change(app: &tauri::AppHandle, reviewed: Terms, action: String, value: Option<String>) -> Result<Value, String> {
    let prepare = async {
        let current = terminal_agreement_terms(reviewed.agreement.clone()).await?;
        let (type_url, payload) = change_plan(&reviewed, &current, &action, value.as_deref())?;
        let owner = signer::held()
            .into_iter()
            .find(|h| h.player_id == current.owner)
            .ok_or("The agreement owner is unavailable on this device")?;
        Ok::<_, String>((type_url, payload, owner.index))
    }
    .await;
    let (type_url, payload, index) = match prepare {
        Ok(plan) => plan,
        Err(reason) => return Ok(json!({"state":"refused","reason":reason})),
    };
    let context = if action == "close" { "energy:agreement:close" } else { "energy:agreement:capacity" };
    Ok(match tx_retry::sign_once_coded(app, index, type_url, payload, context).await {
        Ok(result) => {
            super::energy_card::invalidate();
            json!({"state":"submitted","action":action,"tx":result.get("transactionHash").or_else(||result.get("txhash"))})
        }
        Err((reason, Some(_))) => json!({"state":"refused","reason":reason}),
        Err((reason, None)) => json!({"state":"unconfirmed","reason":reason}),
    })
}

/// What a longer rental costs, on terms read now. Pure.
fn extend_preview(t: &Terms, more: u64) -> Result<(String, Value), String> {
    let end = t.end_block.parse::<u64>().ok().and_then(|e| e.checked_add(more)).ok_or("Current end block unavailable")?.to_string();
    extension(t, t, &end)?;
    let n = |s: &str| s.parse::<u64>().ok();
    let cost = n(&t.capacity).zip(n(&t.rate)).and_then(|(c, r)| super::providers::quote(c, more, r as u128, n(&t.rate_capacity).unwrap_or(1)));
    Ok((end.clone(), json!({ "agreement_id": t.agreement, "renter": t.owner, "adds_blocks": more, "ends_at_block": end, "cost": cost.map(|c| c.to_string()), "denom": t.denom })))
}

/// Read a rental's terms and price making it `more` blocks longer.
pub async fn preview_extend(id: &str, more: u64) -> Result<(Terms, String, Value), String> {
    let t = terminal_agreement_terms(id.to_string()).await?;
    let (end, seen) = extend_preview(&t, more)?;
    Ok((t, end, seen))
}

/// Read a rental's terms and check closing it, or changing its power.
pub async fn preview_change(id: &str, action: &str, value: Option<&str>) -> Result<(Terms, Value), String> {
    let t = terminal_agreement_terms(id.to_string()).await?;
    let (_, payload) = change_plan(&t, &t, action, value)?;
    let effect = if action == "close" {
        "Ends the rental now: the power stops, and what it has not used comes back less the offer's early-leaving fee."
    } else {
        "Already paid for: more power ends the rental sooner and less makes it last longer. What no longer fits a whole block is cancelled at the offer's early-leaving fee."
    };
    let seen = json!({ "agreement_id": t.agreement, "renter": t.owner, "power_mw_now": t.capacity, "ends_at_block": t.end_block, "signs": payload, "effect": effect });
    Ok((t, seen))
}

#[tauri::command]
pub async fn terminal_change_agreement(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    reviewed: Terms,
    action: String,
    value: Option<String>,
) -> Result<Value, String> {
    super::tools::board_pages::require_trusted(&window)?;
    change(&app, reviewed, action, value).await
}

#[tauri::command]
pub async fn terminal_extend_agreement(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    reviewed: Terms,
    end_block: String,
) -> Result<Value, String> {
    super::tools::board_pages::require_trusted(&window)?;
    extend(&app, reviewed, end_block).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn an_agreement_closes_shrinks_or_grows_on_the_reviewed_terms() {
        let a = json!({"id":"11-8","providerId":"10-2","owner":"1-9","capacity":"4000","endBlock":"900"});
        let mut p = json!({"id":"10-2","rate":{"amount":"30","denom":"ualpha"}});
        let q = terms_from("11-8", &a, &p).unwrap();
        let (url, args) = change_plan(&q, &q, "close", None).unwrap();
        assert_eq!((url, &args), ("/structs.structs.MsgAgreementClose", &json!({"agreementId":"11-8"})));
        let (url, grow) = change_plan(&q, &q, "capacity", Some("6500")).unwrap();
        assert_eq!((url, &grow), ("/structs.structs.MsgAgreementCapacityIncrease", &json!({"agreementId":"11-8","capacityIncrease":"2500"})));
        let (shrink_url, shrink) = change_plan(&q, &q, "capacity", Some("1000")).unwrap();
        assert_eq!((shrink_url, &shrink), ("/structs.structs.MsgAgreementCapacityDecrease", &json!({"agreementId":"11-8","capacityDecrease":"3000"})));
        for (u, v) in [(url, &grow), (shrink_url, &shrink), ("/structs.structs.MsgAgreementClose", &args)] {
            assert!(super::super::chain_codec::encode(u, v, "structs1review").is_ok(), "{u}");
        }
        for bad in [Some("4000"), Some("0"), Some("1.5"), None] {
            assert!(change_plan(&q, &q, "capacity", bad).is_err());
        }
        assert!(change_plan(&q, &q, "transfer", None).is_err());
        p["rate"]["amount"] = json!("31");
        assert!(change_plan(&q, &terms_from("11-8", &a, &p).unwrap(), "close", None).is_err());
    }
    #[test]
    fn extension_uses_the_reviewed_owner_rate_and_exact_end_block() {
        let a = json!({"id":"11-8","providerId":"10-2","owner":"1-9","capacity":"4000","endBlock":"9007199254740993"});
        let mut p = json!({"id":"10-2","rate":{"amount":"30","denom":"ualpha"}});
        let q = terms_from("11-8", &a, &p).unwrap();
        let args = extension(&q, &q, "9007199254740998").unwrap();
        assert_eq!(args, json!({"agreementId":"11-8","durationIncrease":"5"}));
        assert!(super::super::chain_codec::encode(
            "/structs.structs.MsgAgreementDurationIncrease",
            &args,
            "structs1review"
        )
        .is_ok());
        assert!(extension(&q, &q, &q.end_block).is_err());
        p["rate"]["amount"] = json!("31");
        assert!(extension(&q, &terms_from("11-8", &a, &p).unwrap(), "9007199254740998").is_err());
        let prior = Submitted {
            terms: terms_from("11-8", &a, &p).unwrap(),
            target: "9007199254740998".into(),
            receipt: json!({"tx":"fixture"}),
        };
        assert_eq!(
            prior.previous_result(&prior.terms, &prior.target),
            Some(prior.receipt.clone())
        );
        assert_eq!(
            prior
                .previous_result(&prior.terms, "9007199254741000")
                .unwrap()["state"],
            "refused"
        );
        p["id"] = json!("10-3");
        assert!(terms_from("11-8", &a, &p).is_err());
    }

    #[test]
    fn a_longer_rental_is_priced_by_the_offers_step() {
        let a = json!({"id":"11-1","owner":"1-1","providerId":"10-2","capacity":"2000000","endBlock":"500"});
        let p = json!({"id":"10-2","rate":{"amount":"3","denom":"ualpha"},"rateCapacity":"1000000"});
        let (end, seen) = extend_preview(&terms_from("11-1", &a, &p).unwrap(), 100).unwrap();
        assert_eq!((end.as_str(), seen["cost"].as_str()), ("600", Some("600")), "2 steps x 100 blocks x 3");
    }

    #[test]
    fn a_change_keeps_to_the_offers_steps_and_its_state() {
        let a = json!({"id":"11-1","owner":"1-1","providerId":"10-2","capacity":"2000000","endBlock":"500"});
        let mut p = json!({"id":"10-2","rate":{"amount":"3","denom":"ualpha"},"rateCapacity":"1000000"});
        let t = terms_from("11-1", &a, &p).unwrap();
        assert_eq!(t.rate_capacity, "1000000");
        assert!(change_plan(&t, &t, "capacity", Some("3000000")).is_ok());
        assert!(change_plan(&t, &t, "capacity", Some("2500000")).unwrap_err().contains("steps of"));
        p["closing"] = json!(true);
        let shut = terms_from("11-1", &a, &p).unwrap();
        assert!(change_plan(&t, &shut, "close", None).is_err(), "it began closing after the review");
        assert!(change_plan(&shut, &shut, "capacity", Some("3000000")).is_err() && extension(&shut, &shut, "600").is_err());
        assert!(change_plan(&shut, &shut, "close", None).is_ok(), "a renter may always leave");
        // What a window from before v0.24 sends back still reads.
        let old: Terms = serde_json::from_value(json!({"agreement":"11-1","owner":"1-1","provider":"10-2","capacity":"1","end_block":"5","rate":"3","denom":"ualpha"})).unwrap();
        assert_eq!((old.rate_capacity.as_str(), old.shut), ("1", None));
    }
}
