//! r24 Phase 5I · the Industry room's two reads that had no command.
//!
//! - `mcp_harvest_waves {window?}`: Harvest's wave log (2C's
//!   `auto_harvest::wave_log`, telemetry `harvest_wave`) as the heartbeat's
//!   wave row: `{waves:[{ts_ms, kind, block, rigs, landed, short, causes,
//!   words}]}`, oldest first. A wave carries the chain's own facts (rigs that
//!   ripened, rigs whose planet clock moved past the anchor); nothing here
//!   guesses a cohort or a cause.
//! - `mcp_alpha_stores`: the guild purses one of your identities can spend
//!   (I1 frame 3, the Send From picker, C1): every guild a held identity owns
//!   plus the primary's own guild, each with its vault α (absent when the read
//!   failed, never 0), your standing (`owner` · `member` + rank) and who would
//!   sign a send from it (`signer_for("guild_send", guild)`): `signs_as`, or
//!   `none_held` with who can.
//!
//! Both are reads; neither signs anything.

use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::signer::{self, Resolution};

/// The window word as milliseconds (`1h · 8h · 24h · 7d · 30d`; default 24 h).
pub fn window_ms(window: Option<&str>) -> f64 {
    const H: f64 = 3_600_000.0;
    match window.map(str::trim).unwrap_or("24h") {
        "1h" => H,
        "8h" => 8.0 * H,
        "7d" => 7.0 * 24.0 * H,
        "30d" => 30.0 * 24.0 * H,
        _ => 24.0 * H,
    }
}

/// One telemetry `harvest_wave` row → the heartbeat's wave. Pure. `None` for
/// a row without a block or a kind (never drawn with a made-up figure).
pub fn wave_of(row: &Value) -> Option<Value> {
    let kv = row.get("kv")?;
    let kind = kv.get("kind").and_then(|k| k.as_str()).filter(|k| !k.is_empty())?;
    let block = kv.get("block").and_then(|b| b.as_u64())?;
    let n = |k: &str| kv.get(k).and_then(|v| v.as_u64());
    Some(json!({
        "ts_ms": row.get("ts_ms").cloned().unwrap_or(Value::Null),
        "kind": kind,
        "block": block,
        "rigs": n("rigs"),
        "landed": n("landed"),
        "short": n("short"),
        "causes": kv.get("causes").cloned().unwrap_or(Value::Null),
        "words": row.get("message").cloned().unwrap_or(Value::Null),
    }))
}

/// Waves oldest first. Pure.
pub fn waves_of(rows: &[Value]) -> Vec<Value> {
    let mut out: Vec<Value> = rows.iter().filter_map(wave_of).collect();
    out.sort_by(|a, b| a["ts_ms"].as_f64().unwrap_or(0.0).total_cmp(&b["ts_ms"].as_f64().unwrap_or(0.0)));
    out
}

#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_harvest_waves(window: Option<String>) -> Result<Value, String> {
    let ms = window_ms(window.as_deref());
    let rows = tokio::task::spawn_blocking(move || crate::mcp::auto_harvest::wave_log(ms)).await.map_err(|e| e.to_string())??;
    Ok(json!({ "window_ms": ms, "waves": waves_of(&rows) }))
}

/// One guild purse. Pure: `role` is `owner` when a held identity owns it.
pub fn store_row(guild: &str, name: &str, owner: &str, owner_name: &str, role: &str, rank: Option<u64>, vault: Option<u128>, who: &Resolution) -> Value {
    let mut v = json!({
        "guild_id": guild,
        "name": name,
        "owner": owner,
        "owner_name": owner_name,
        "role": role,
        "vault_ualpha": vault.map(|x| json!(x as f64)).unwrap_or(Value::Null),
    });
    if let Some(r) = rank {
        v["rank"] = json!(r);
    }
    match who {
        Resolution::Held(_) => v["signs_as"] = who.json(),
        Resolution::NoneHeld { .. } => v["none_held"] = who.json(),
    }
    v
}

// Preserve the bank's exact amount strings and the guild's published display units.
fn treasury_assets(coins: &[Value], registry: &std::collections::BTreeMap<String, crate::guild_config::DenomInfo>) -> Vec<Value> {
    coins.iter().filter_map(|coin| {
        let denom = coin.get("denom")?.as_str()?;
        if !crate::mcp::tools::board_pages::is_sendable(denom) { return None; }
        let amount = coin.get("amount")?.as_str()?;
        if amount.parse::<u128>().is_err() { return None; }
        let info = registry.get(denom);
        Some(json!({"denom":denom,"amount":amount,"sendable":true,
            "display_name":info.map(|i| &i.display_name),
            "exponent":info.map(|i| i.exponent).unwrap_or(0)}))
    }).collect()
}

#[tauri::command]
pub async fn mcp_alpha_stores() -> Result<Value, String> {
    let client = CosmosClient::new();
    let owned = signer::held_guilds(&client).await;
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    let (mine, rank) = if primary.is_empty() { (String::new(), None) } else { signer::guild_rank_of(&client, &primary).await };
    let mut ids: Vec<(String, bool)> = owned.iter().map(|g| (g.guild_id.clone(), true)).collect();
    if !mine.is_empty() && !ids.iter().any(|(g, _)| *g == mine) {
        ids.push((mine.clone(), false));
    }
    let mut guilds = Vec::with_capacity(ids.len());
    for (gid, is_owned) in ids {
        let entity = client.query_entity("guild", &gid).await.ok();
        let g = entity.as_ref().map(|e| e.get("Guild").unwrap_or(e).clone()).unwrap_or(Value::Null);
        let owner = g.get("owner").and_then(|o| o.as_str()).unwrap_or("").to_string();
        let name = crate::guild_directory::guild_name(&gid)
            .or_else(|| owned.iter().find(|h| h.guild_id == gid).map(|h| h.name.clone()).filter(|n| !n.is_empty()))
            .unwrap_or_else(|| gid.clone());
        let owner_name = if owner.is_empty() { String::new() } else { crate::mcp::feed::name_of(&owner) };
        let token_denom = format!("uguild.{gid}");
        let balances = async {
            let (address, _) = client.vault(&gid).await?;
            client.bank_balances(&address).await
        }.await;
        let balance = |denom: &str| balances.as_ref().ok().and_then(|coins| {
            match coins.iter().find(|c| c["denom"].as_str() == Some(denom)) {
                Some(coin) => coin["amount"].as_str()?.parse::<u128>().ok(),
                None => Some(0),
            }
        });
        let vault = balance("ualpha");
        let tokens = balance(&token_denom);
        let who = match signer::signer_for_with(&client, "guild_send", &gid).await {
            Ok(r) => r,
            Err(_) => Resolution::NoneHeld { object: gid.clone(), who_can: owner.clone(), right: signer::need_of("guild_send").word },
        };
        let role = if is_owned { "owner" } else { "member" };
        let mut row = store_row(&gid, &name, &owner, &owner_name, role, if is_owned { None } else { rank }, vault, &who);
        row["vault_tokens"] = tokens.map(|n| json!(n.to_string())).unwrap_or(Value::Null);
        row["token_denom"] = json!(token_denom);
        row["assets"] = balances.as_ref().ok()
            .map(|coins| json!(treasury_assets(coins, &crate::guild_config::denom_registry())))
            .unwrap_or(Value::Null);
        guilds.push(row);
    }
    Ok(json!({ "guilds": guilds }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wave_row_carries_the_chains_facts_and_nothing_else() {
        let row = json!({ "ts_ms": 2.0, "message": "Mine wave at block 2,593,984 · 54 rigs · 54 landed",
            "kv": { "kind": "mine", "block": 2593984u64, "rigs": 54, "landed": 54, "short": 0, "causes": {} } });
        let w = wave_of(&row).unwrap();
        assert_eq!((w["kind"].as_str(), w["block"].as_u64(), w["landed"].as_u64()), (Some("mine"), Some(2_593_984), Some(54)));
        assert!(w.get("cohort").is_none(), "no cohort is guessed");
        assert!(wave_of(&json!({ "ts_ms": 1.0, "kv": { "kind": "mine" } })).is_none(), "no block, no wave");
        let ws = waves_of(&[json!({ "ts_ms": 9.0, "kv": { "kind": "mine", "block": 2 } }), row]);
        assert_eq!(ws[0]["ts_ms"], 2.0, "oldest first");
        assert_eq!(window_ms(Some("7d")), 7.0 * 24.0 * 3_600_000.0);
        assert_eq!(window_ms(None), 24.0 * 3_600_000.0);
    }

    #[test]
    fn treasury_assets_keep_exact_amounts_and_published_units() {
        let info = crate::guild_config::DenomInfo { chain:"uguild.0-1".into(),base_name:"tick".into(),display_name:"Marks".into(),exponent:3,guild_id:"0-1".into(),guild_name:"Guild".into(),guild_tag:"G".into() };
        let registry = std::collections::BTreeMap::from([("uguild.0-1".to_string(),info)]);
        let assets = treasury_assets(&[
            json!({"denom":"uguild.0-1","amount":"9007199254740993123"}),
            json!({"denom":"uguild.0-2","amount":"23"}),
            json!({"denom":"ore","amount":"2"}),
            json!({"denom":"ualpha","amount":"broken"})
        ], &registry);
        assert_eq!(assets.len(),2);
        assert_eq!(assets[0]["amount"],"9007199254740993123");
        assert_eq!(assets[0]["exponent"],3);
        assert_eq!(assets[0]["display_name"],"Marks");
        assert_eq!(assets[1]["exponent"],0);
        assert!(assets[1]["display_name"].is_null());
    }

    #[test]
    fn a_purse_names_who_signs_or_who_can() {
        let none = Resolution::NoneHeld { object: "0-1".into(), who_can: "1-1".into(), right: "Treasury" };
        let r = store_row("0-1", "Orbital Hydro", "1-1", "Corvane", "member", Some(3), Some(2_400_000_000), &none);
        assert_eq!(r["vault_ualpha"], json!(2_400_000_000.0));
        assert_eq!(r["rank"], 3);
        assert_eq!(r["none_held"]["right"], "Treasury");
        assert!(r.get("signs_as").is_none());
        let unread = store_row("0-16", "Tidewright", "1-5122", "Tidewright Ops", "owner", None, None, &none);
        assert!(unread["vault_ualpha"].is_null(), "an unread vault is absent, never 0");
        assert!(unread.get("rank").is_none());
    }
}
