use super::*;
use crate::mcp::virtual_players::{self, Signup};

#[derive(Deserialize)]
pub struct SignupRequest {
    mode: String,
    owner: String,
    guild_id: String,
    role: String,
    index: Option<u32>,
    name: Option<String>,
    reviewed_name: Option<String>,
}

pub(super) async fn prepare(
    client: &CosmosClient,
    owner: String,
    guild_id: String,
    role: VPlayerRole,
    index: Option<u32>,
    name: Option<&str>,
) -> Result<Signup, String> {
    if role == VPlayerRole::Founder {
        return Err("Use guild founding to create a founder.".into());
    }
    let index = virtual_players::signup_index(&owner, index)?;
    let gp = crate::mcp::guild_power::resolve_guild_power(client, &guild_id)
        .await
        .map_err(|e| format!("Guild power could not be read: {e}"))?;
    if gp.sub_capacity > 0.0 && gp.share_if_one_more < crate::mcp::guild_power::MIN_PLAYER_DRAW_MW {
        use crate::mcp::tools::format::format_power;
        return Err(format!(
            "Substation {} would supply {} per connection. Another Replicant needs {}.",
            gp.substation_id,
            format_power(gp.share_if_one_more),
            format_power(crate::mcp::guild_power::MIN_PLAYER_DRAW_MW)
        ));
    }
    let name = name.map(str::trim).filter(|s| !s.is_empty());
    Ok(Signup {
        owner,
        guild_id,
        index,
        role,
        auto_name: name.is_none(),
        name: name
            .map(str::to_owned)
            .unwrap_or_else(|| crate::mcp::callsign::name_for(index)),
        profile: None,
    })
}

#[tauri::command]
pub async fn console_replicant_signup(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    request: SignupRequest,
) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    signup_impl(&app, request).await
}

pub(crate) async fn signup_impl(
    app: &tauri::AppHandle,
    request: SignupRequest,
) -> Result<Value, String> {
    let account = crate::mcp::command_windows::account_context()?;
    if account["player_id"].as_str() != Some(&request.owner) {
        return Err("Account changed. Reopen Armada.".into());
    }
    if request.mode == "lookup" {
        let index = request.index.ok_or("HD index required.")?;
        let row = lookup_signup(app, &request.owner, index).await?;
        return Ok(json!({"owner":request.owner, "index":index, "player":row}));
    }
    if !matches!(request.mode.as_str(), "preview" | "create") {
        return Err("Unknown signup operation.".into());
    }
    if account["guild_id"].as_str() != Some(&request.guild_id) || request.guild_id.is_empty() {
        return Err("Active guild changed. Reopen Armada.".into());
    }
    let role = VPlayerRole::parse(&request.role).ok_or("Choose a Replicant role.")?;
    let commit = request.mode == "create";
    if commit && (request.index.is_none() || request.reviewed_name.is_none()) {
        return Err("Review the signup first.".into());
    }
    let signup = prepare(
        &CosmosClient::new(),
        request.owner,
        request.guild_id,
        role,
        request.index,
        request.name.as_deref(),
    )
    .await?;
    if !commit {
        return Ok(json!(signup));
    }
    if Some(&signup.name) != request.reviewed_name.as_ref()
        || crate::mcp::command_windows::account_context()?["guild_id"].as_str()
            != Some(&signup.guild_id)
    {
        return Err("Signup details changed. Review again.".into());
    }
    let owner = signup.owner.clone();
    let made = signup.register(app, false).await?;
    crate::mcp::roster_cache::trigger_sweep(app.clone(), 0.0);
    Ok(json!({"owner":owner, "index":made.index, "player":made}))
}

async fn lookup_signup(
    app: &tauri::AppHandle,
    owner: &str,
    index: u32,
) -> Result<Option<virtual_players::VirtualPlayer>, String> {
    let previous = {
        let reg = REGISTRY.read().map_err(|_| "Roster unavailable.")?;
        if reg.owner.as_deref() != Some(owner) {
            return Err("Active roster changed.".into());
        }
        reg.players.iter().find(|p| p.index == index).cloned()
    };
    let Some(mut row) = previous else {
        return Ok(None);
    };
    if row.player_id.as_deref().is_some_and(|id| !id.is_empty()) {
        return Ok(Some(row));
    }
    let resolved = CosmosClient::new().address_player(&row.address).await?;
    let Some(id) = resolved.filter(|id| !matches!(id.as_str(), "1-0" | "0-0")) else {
        return Ok(Some(row));
    };
    let id = crate::mcp::types::PlayerId::parse(&id).map_err(|e| e.to_string())?;
    if id.as_str() == owner {
        return Err("The recorded address resolved to the primary player.".into());
    }
    {
        let mut reg = REGISTRY.write().map_err(|_| "Roster unavailable.")?;
        if reg.owner.as_deref() != Some(owner)
            || reg
                .players
                .iter()
                .any(|p| p.index != index && p.player_id.as_deref() == Some(id.as_str()))
        {
            return Err("Active roster or player identity changed.".into());
        }
        let pos = reg
            .players
            .iter()
            .position(|p| p.index == index && p.address == row.address)
            .ok_or("Wallet index changed.")?;
        let before = reg.players[pos].player_id.clone();
        if before
            .as_deref()
            .is_some_and(|p| !p.is_empty() && p != id.as_str())
        {
            return Err("Recorded player ID changed.".into());
        }
        reg.players[pos].player_id = Some(id.to_string());
        if let Err(e) = reg.save() {
            reg.players[pos].player_id = before;
            return Err(e);
        }
        row = reg.players[pos].clone();
    }
    crate::mcp::roster_cache::trigger_sweep(app.clone(), 0.0);
    Ok(Some(row))
}
