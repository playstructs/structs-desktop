//! Manual Energy contributions from an explicitly selected local player.
use super::{
    cosmos_client::CosmosClient,
    signer::{self, Held, Kind},
    types::{ObjectId, ObjectKind},
};
use prost::Message;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::LazyLock;

const SAFE_INTEGER: u64 = (1 << 53) - 1;
static SUBMISSION: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

fn is_id(value: &str, kind: ObjectKind) -> bool {
    ObjectId::parse(value).is_ok_and(|id| id.kind == kind)
}

fn resolve(held: &[Held], operator: &str, source: &str) -> Result<Held, String> {
    if !held
        .iter()
        .any(|h| h.kind == Kind::Primary && h.player_id == operator && h.index == 0)
    {
        return Err("Account changed. Reopen Energy.".into());
    }
    let mut matching = held.iter().filter(|h| h.player_id == source);
    let row = matching
        .next()
        .ok_or("That player is no longer held on this device.")?;
    if matching.next().is_some()
        || (row.index == 0) != (row.kind == Kind::Primary)
        || row.address.is_empty()
        || held.iter().filter(|h| h.index == row.index).count() != 1
    {
        return Err("The source player has an ambiguous wallet identity.".into());
    }
    Ok(row.clone())
}

#[tauri::command(async)]
pub fn terminal_contribution_sources(operator: String) -> Result<Value, String> {
    let held = signer::held();
    resolve(&held, &operator, &operator)?;
    Ok(
        json!({"operator":operator,"players":held.iter().map(|h| json!({"id":h.player_id,"name":h.name})).collect::<Vec<_>>()}),
    )
}

fn reading(record: &Value, key: &str) -> Result<u64, String> {
    let n = &record["gridAttributes"][key];
    n.as_u64()
        .or_else(|| n.as_str()?.parse().ok())
        .filter(|&v| v <= SAFE_INTEGER)
        .ok_or_else(|| format!("Missing or unsupported {key} reading."))
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Allocation {
    allocation_id: String,
    power_mw: u64,
}

fn own_dynamic(row: &Value, source: &str, station: &str) -> bool {
    row["type"] == "dynamic"
        && row["controller"] == source
        && row["sourceObjectId"] == source
        && row["destinationId"] == station
}

async fn allocation(
    client: &CosmosClient,
    rows: &[Value],
    source: &str,
    station: &str,
) -> Result<Option<Allocation>, String> {
    let Some(row) = rows.iter().find(|r| own_dynamic(r, source, station)) else {
        return Ok(None);
    };
    let id = row["id"]
        .as_str()
        .filter(|v| is_id(v, ObjectKind::Allocation))
        .ok_or("Missing allocation ID.")?;
    let record = client.query_entity("allocation", id).await?;
    if record["Allocation"]["id"] != id || !own_dynamic(&record["Allocation"], source, station) {
        return Err("The allocation changed while reading. Reopen the contribution.".into());
    }
    Ok(Some(Allocation {
        allocation_id: id.into(),
        power_mw: reading(&record, "power")?,
    }))
}

async fn station_data(client: &CosmosClient, id: &str) -> Result<Value, String> {
    if !is_id(id, ObjectKind::Substation) {
        return Err("Choose an exact station ID.".into());
    }
    let record = client.query_entity("substation", id).await?;
    if record["Substation"]["id"] != id {
        return Err(format!("Station {id} could not be verified."));
    }
    Ok(record)
}

#[tauri::command]
pub async fn terminal_contribution_source(
    operator: String,
    player: String,
    destination: Option<String>,
) -> Result<Value, String> {
    let who = resolve(&signer::held(), &operator, &player)?;
    let client = CosmosClient::new();
    let (p, rows) = tokio::try_join!(
        client.query_entity("player", &player),
        client.infra_list("allocation", "Allocation")
    )?;
    if p["Player"]["id"] != player {
        return Err("Player power reading unavailable.".into());
    }
    let connected = super::energy_card::substation_of(&p);
    let mut destinations = Vec::new();
    let mut incoming = 0;
    for station in [destination.as_deref().unwrap_or(""), &connected] {
        if station.is_empty() || destinations.iter().any(|v: &Value| v["id"] == station) {
            continue;
        }
        let record = station_data(&client, station).await?;
        if station == connected {
            incoming = reading(&record, "connectionCapacity")?;
        }
        destinations.push(json!({"key":if station == connected {"mine"} else {"requested"},"id":station,
            "connections":reading(&record,"connectionCount")?, "sharing":allocation(&client,&rows,&player,station).await?}));
    }
    let capacity = reading(&p, "capacity")?;
    let load = reading(&p, "load")?;
    let balance = i128::from(capacity) + i128::from(incoming)
        - i128::from(load)
        - i128::from(reading(&p, "structsLoad")?);
    if balance.unsigned_abs() > SAFE_INTEGER.into() {
        return Err("Player balance exceeds the supported range.".into());
    }
    if resolve(&signer::held(), &operator, &player)? != who {
        return Err("Source player changed. Reopen Energy.".into());
    }
    Ok(
        json!({"player_id":player,"name":who.name,"own_mw":capacity,"load_mw":load,"headroom_mw":balance as i64,
        "incoming_mw":incoming,"substation":{"id":connected},"destinations":destinations}),
    )
}

#[derive(Clone, Deserialize)]
pub struct Plan {
    operator: String,
    player: String,
    destination: String,
    additional: u64,
    sharing: Option<Allocation>,
}

async fn submit(
    app: &tauri::AppHandle,
    plan: &Plan,
    who: &Held,
    action: &str,
    args: Value,
) -> Result<String, String> {
    if who.kind != Kind::Primary {
        let address = if super::vplayer_bridge::current_sign_mode().is_native()
            && super::native_signer::is_ready()
        {
            super::native_signer::address(who.index)?
        } else {
            let derived =
                super::vplayer_bridge::call(app, "derive", json!({"index":who.index}), 20).await?;
            derived["address"]
                .as_str()
                .ok_or("Could not read the source wallet address.")?
                .to_string()
        };
        if address != who.address {
            return Err("The wallet key no longer matches the selected player.".into());
        }
    }
    if resolve(&signer::held(), &plan.operator, &plan.player)? != *who {
        return Err("Source wallet changed. Review the contribution again.".into());
    }
    let tx = super::tx_retry::sign_once(app, who.index, action, args, "energy:contribute").await?;
    executed(&tx).await
}

/// The hash of a transaction the chain has RUN. The async signing mode returns
/// after CheckTx, so anything that signs a second step on the first one's
/// result waits here. An error names the hash: it may still have landed.
pub(super) async fn executed(tx: &Value) -> Result<String, String> {
    let hash = tx["transactionHash"]
        .as_str()
        .or_else(|| tx["txhash"].as_str())
        .filter(|h| h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or("Transaction submitted. Check the player's allocations before retrying.")?;
    // The async signing mode returns after CheckTx. A second signature and the
    // contribution receipt both require the transaction's execution result.
    if tx["height"]
        .as_u64()
        .or_else(|| tx["height"].as_str()?.parse().ok())
        .unwrap_or(0)
        == 0
    {
        let (code, _, log) = super::native_signer::wait_for_inclusion(
            &super::cosmos_client::reactor_api_base(),
            hash,
        )
        .await
        .map_err(|e| format!("Check transaction {hash}: {e}"))?;
        if code != 0 {
            return Err(format!("Transaction {hash} failed ({code}): {log}"));
        }
    }
    Ok(hash.into())
}

// Cosmos SDK TxMsgData contains the typed response for each committed message.
fn created_id(record: &Value, hash: &str) -> Result<String, String> {
    made_id(record, hash, "/structs.structs.MsgAllocationCreateResponse", "allocationId", ObjectKind::Allocation)
}

/// The id a creation's own receipt names, never the newest one in a list.
pub(super) fn made_id(record: &Value, hash: &str, response_type: &str, field: &str, kind: ObjectKind) -> Result<String, String> {
    use cosmrs::proto::cosmos::base::abci::v1beta1::TxMsgData;
    use prost013::Message as LegacyMessage;
    let response = &record["tx_response"];
    let raw = response["data"]
        .as_str()
        .and_then(|v| hex::decode(v).ok())
        .ok_or("Missing receipt data.")?;
    if response["txhash"].as_str() != Some(hash) || response["code"].as_u64() != Some(0) {
        return Err("Unconfirmed transaction.".into());
    }
    let data = TxMsgData::decode(raw.as_slice()).map_err(|e| e.to_string())?;
    let [msg] = data.msg_responses.as_slice() else {
        return Err("Unexpected receipt.".into());
    };
    if msg.type_url != response_type {
        return Err("Unexpected response type.".into());
    }
    let descriptor = super::chain_codec::descriptor(&msg.type_url)?;
    let decoded = prost_reflect::DynamicMessage::decode(descriptor, msg.value.as_slice())
        .map_err(|e| e.to_string())?;
    let value = decoded
        .get_field_by_name(field)
        .ok_or("Missing created ID.")?;
    value
        .as_str()
        .filter(|id| is_id(id, kind))
        .map(String::from)
        .ok_or("Invalid created ID.".into())
}

#[tauri::command]
pub async fn terminal_contribute_power(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    plan: Plan,
) -> Result<Value, String> {
    super::tools::board_pages::require_trusted(&window)?;
    contribute(&app, plan).await
}

pub async fn contribute(app: &tauri::AppHandle, plan: Plan) -> Result<Value, String> {
    // Serialize manual reviews through the fresh read and acknowledged write.
    let _guard = SUBMISSION.lock().await;
    let who = resolve(&signer::held(), &plan.operator, &plan.player)?;
    let client = CosmosClient::new();
    let station = station_data(&client, &plan.destination).await?;
    let rows = client.infra_list_live("allocation", "Allocation").await?;
    let prior = allocation(&client, &rows, &plan.player, &plan.destination).await?;
    if prior != plan.sharing {
        return Err("The contribution changed. Reopen it to review the new balance.".into());
    }
    let result = if plan.additional == 0 {
        if let Some(old) = prior {
            submit(
                app,
                &plan,
                &who,
                "/structs.structs.MsgAllocationDelete",
                json!({"allocationId":old.allocation_id}),
            )
            .await?;
            super::power_outlook::forget(&old.allocation_id);
            json!({"ok":true,"stopped":old.allocation_id})
        } else {
            json!({"ok":true})
        }
    } else {
        if super::tools::board_pages::substation_deletion_pending(&station) {
            return Err("This station is pending deletion.".into());
        }
        let p = client.query_entity("player", &plan.player).await?;
        if p["Player"]["id"] != plan.player {
            return Err("Could not verify the contributing player.".into());
        }
        let old = prior.as_ref().map(|a| a.power_mw).unwrap_or(0);
        let next = old
            .checked_add(plan.additional)
            .filter(|n| *n <= SAFE_INTEGER)
            .ok_or("Unsupported contribution amount.")?;
        if let Some(reason) = super::tools::board_pages::power_change_refusal(
            next as f64,
            old as f64,
            reading(&p, "capacity")? as f64,
            reading(&p, "load")? as f64,
        ) {
            return Err(reason);
        }
        let id = if let Some(old) = prior {
            submit(
                app,
                &plan,
                &who,
                "/structs.structs.MsgAllocationUpdate",
                json!({"allocationId":old.allocation_id,"power":next}),
            )
            .await?;
            old.allocation_id
        } else {
            let hash = submit(app,&plan,&who,"/structs.structs.MsgAllocationCreate",json!({"controller":plan.player,"sourceObjectId":plan.player,"allocationType":"dynamic","power":next})).await?;
            let record = client
                .lcd_get(&format!("/cosmos/tx/v1beta1/txs/{hash}"))
                .await
                .map_err(|e| format!("Check creation transaction {hash}: {e}"))?;
            let id = created_id(&record, &hash)
                .map_err(|e| format!("Check creation transaction {hash}: {e}"))?;
            if let Err(e) = submit(
                app,
                &plan,
                &who,
                "/structs.structs.MsgSubstationAllocationConnect",
                json!({"allocationId":id,"destinationId":plan.destination}),
            )
            .await
            {
                super::energy_card::invalidate();
                return Ok(
                    json!({"ok":false,"created":id,"error":format!("Created {id}. Check its connection to {} before retrying: {e}",plan.destination)}),
                );
            }
            id
        };
        json!({"ok":true,"allocation_id":id,"power_mw":next,"substation_id":plan.destination})
    };
    super::energy_card::invalidate();
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn contribution_reads_only_the_allocation_in_its_creation_receipt() {
        let raw = "12360A2C2F737472756374732E737472756374732E4D7367416C6C6F636174696F6E437265617465526573706F6E736512060A04362D3833";
        let mut record = json!({"tx_response":{"code":0,"txhash":"H","data":raw}});
        assert_eq!(created_id(&record, "H").unwrap(), "6-83");
        assert!(created_id(&record, "another").is_err());
        record["tx_response"]["code"] = json!(17);
        assert!(created_id(&record, "H").is_err());
    }
    #[test]
    fn contribution_cannot_fall_back_to_the_primary_or_another_controller() {
        let primary = Held {
            index: 0,
            player_id: "1-1".into(),
            address: "device".into(),
            name: "Pilot".into(),
            label: String::new(),
            kind: Kind::Primary,
        };
        let rep = Held {
            index: 7,
            player_id: "1-7".into(),
            address: "seven".into(),
            kind: Kind::Replicant,
            ..primary.clone()
        };
        let mut held = vec![primary.clone(), rep.clone()];
        assert_eq!(resolve(&held, "1-1", "1-7").unwrap(), rep);
        assert!(resolve(&held, "1-8", "1-7").is_err());
        assert!(resolve(&held, "1-1", "1-8").is_err());
        held.push(Held {
            player_id: "1-8".into(),
            ..rep
        });
        assert!(resolve(&held, "1-1", "1-7").is_err());
        assert!(!own_dynamic(
            &json!({"type":"dynamic","controller":"1-7","sourceObjectId":"0-1","destinationId":"4-1"}),
            "1-7",
            "4-1"
        ));
    }
}
