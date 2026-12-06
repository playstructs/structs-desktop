//! r24 G11 · Replicant work for the guild (board C1 item 10).
//!
//! A member opens their OWN mine and refine to the guild's Cluster with one
//! chain grant (`MsgPermissionGuildRankSet`, hash permission on their player,
//! crew.rs `open_to_guild`). Replicants never were: their raided ore waited
//! on their own machine. Here a member opens chosen replicants the same way,
//! each grant signed by that replicant's own key, and closes them again.
//!
//! Nothing else changes for the helpers: `crew::authority_of` reads the
//! chain per owner, so a replicant that carries the grant is work a helper
//! may take. The pay side (crew_pay.rs) bills a helper's proof on any object
//! the team owns to us, the one paying for the team.
//!
//! The read lists the replicants holding ore (what a refine would turn into
//! α), most first, and whether each is open to the guild now.

use serde_json::{json, Value};

use crate::mcp::roster_cache::RosterRow;

/// How many replicants the read lists (the backlog's head; rank reads are one
/// LCD request each).
const SHOWN: usize = 20;

/// The replicants holding ore, most first, at most `limit`. Pure: rows with an
/// HD index above 0 are replicants (0 is the primary).
pub fn backlog(rows: &[RosterRow], limit: usize) -> Vec<&RosterRow> {
    let mut v: Vec<&RosterRow> = rows.iter().filter(|r| r.index.is_some_and(|i| i > 0) && r.ore > 0.0).collect();
    v.sort_by(|a, b| b.ore.total_cmp(&a.ore).then(a.player_id.cmp(&b.player_id)));
    v.truncate(limit);
    v
}

/// Does a set of `(permissions, rank)` records open hash work to the guild?
/// Pure: any record carrying every hash bit with a rank of 1 or more.
pub fn is_open(records: &[(u64, u64)]) -> bool {
    let all = crate::mcp::crew::PERM_HASH_ALL;
    records.iter().any(|(perm, rank)| perm & all == all && *rank >= 1)
}

fn primary_guild() -> Result<String, String> {
    crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|g| g.guild_id.clone())
        .filter(|g| !g.is_empty())
        .ok_or_else(|| "you are not in a guild, so there is no Cluster to open work to".into())
}

/// Guilds & Galaxy › Guild command › Cluster: your replicants' work. Reads only.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_replicant_work(guild_id: Option<String>) -> Result<Value, String> {
    let guild = guild_id.filter(|g| !g.is_empty()).map(Ok).unwrap_or_else(primary_guild)?;
    let rows = crate::mcp::roster_cache::all_rows();
    let holding: Vec<&RosterRow> = rows.iter().filter(|r| r.index.is_some_and(|i| i > 0) && r.ore > 0.0).collect();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let mut out = Vec::new();
    for r in backlog(&rows, SHOWN) {
        // Unread is not "closed": the row says so and offers nothing it cannot back.
        let open = crate::mcp::crew::rank_records_for(&client, &r.player_id, &guild).await.ok().map(|rec| is_open(&rec));
        out.push(json!({ "player": r.player_id, "name": r.name, "index": r.index, "ore": r.ore, "open": open }));
    }
    Ok(json!({
        "guild": guild,
        "holding": holding.len(),
        "ore": holding.iter().map(|r| r.ore).sum::<f64>(),
        "rows": out,
        "shown": SHOWN,
    }))
}

/// The HD index a replicant signs with, from the roster. `None` for the
/// primary or a player not ours.
fn index_of(player: &str) -> Option<u32> {
    crate::mcp::roster_cache::all_rows().into_iter().find(|r| r.player_id == player).and_then(|r| r.index).filter(|i| *i > 0)
}

/// Open each named replicant's work to the guild (one grant each, signed by
/// that replicant). Returns what each did; one that fails does not stop the
/// rest.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_replicant_work_open(app: tauri::AppHandle, window: tauri::WebviewWindow, players: Vec<String>, rank: Option<u64>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    open_impl(app, players, rank).await
}

/// `mcp_replicant_work_open` past its window gate (the web board's route).
pub(crate) async fn open_impl(app: tauri::AppHandle, players: Vec<String>, rank: Option<u64>) -> Result<Value, String> {
    let guild = primary_guild()?;
    let rank = rank.filter(|r| *r >= 1).unwrap_or(crate::mcp::crew::DEFAULT_GUILD_RANK);
    let mut done = Vec::new();
    for p in players {
        let r = match index_of(&p) {
            None => Err(format!("{p} is not one of your replicants")),
            Some(i) => crate::mcp::crew::open_to_guild(&app, i, &p, &guild, rank).await,
        };
        done.push(json!({ "player": p, "ok": r.is_ok(), "error": r.err() }));
    }
    let opened = done.iter().filter(|d| d["ok"] == json!(true)).count();
    if opened > 0 {
        crate::mcp::feed::report(crate::mcp::feed::FeedLine::new(
            crate::mcp::feed::Actor::You,
            format!("opened {opened} replicant{} work to the guild's Cluster", if opened == 1 { "'s" } else { "s'" }),
        ));
    }
    Ok(json!({ "guild": guild, "opened": opened, "results": done }))
}

/// Close each named replicant's work to the guild again.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_replicant_work_close(app: tauri::AppHandle, window: tauri::WebviewWindow, players: Vec<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    close_impl(app, players).await
}

pub(crate) async fn close_impl(app: tauri::AppHandle, players: Vec<String>) -> Result<Value, String> {
    let guild = primary_guild()?;
    let mut done = Vec::new();
    for p in players {
        let r = match index_of(&p) {
            None => Err(format!("{p} is not one of your replicants")),
            Some(i) => crate::mcp::crew::close_to_guild(&app, i, &p, &guild).await,
        };
        done.push(json!({ "player": p, "ok": r.is_ok(), "error": r.err() }));
    }
    let closed = done.iter().filter(|d| d["ok"] == json!(true)).count();
    Ok(json!({ "guild": guild, "closed": closed, "results": done }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(pid: &str, index: Option<u32>, ore: f64) -> RosterRow {
        RosterRow {
            index,
            player_id: pid.into(),
            name: pid.into(),
            role: "raider".into(),
            planet_id: None,
            fleet_id: None,
            alpha_ualpha: 0.0,
            ore,
            load: 0.0,
            capacity: 0.0,
            structs_load: 0.0,
            charge: 0,
            last_action_block: 0,
            fetched_at_ms: 0.0,
            pfp_attrs: None,
            chain_name: None,
            planet_ore: None,
            mine_eta_s: None,
            refine_eta_s: None,
            err: None,
        }
    }

    #[test]
    fn the_backlog_is_replicants_holding_ore_most_first() {
        let rows = vec![row("1-1", Some(0), 9_000.0), row("1-2", Some(3), 40.0), row("1-3", Some(4), 1_920.0), row("1-4", Some(5), 0.0), row("1-5", None, 500.0)];
        let b = backlog(&rows, 10);
        assert_eq!(b.iter().map(|r| r.player_id.as_str()).collect::<Vec<_>>(), vec!["1-3", "1-2"], "not the primary, not a player without an index, not an empty one");
        assert_eq!(backlog(&rows, 1).len(), 1);
    }

    #[test]
    fn open_means_every_hash_bit_at_a_rank() {
        let all = crate::mcp::crew::PERM_HASH_ALL;
        assert!(is_open(&[(all, u64::MAX)]));
        assert!(is_open(&[(all, 3)]));
        assert!(!is_open(&[(all, 0)]), "rank 0 grants nothing");
        assert!(!is_open(&[(crate::mcp::crew::PERM_HASH_MINE, 3)]), "mine alone is not the Cluster's grant");
        assert!(!is_open(&[]));
    }
}
