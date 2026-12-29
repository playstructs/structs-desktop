//! Send's To: one lookup for anything a player might type as a recipient.
//!
//! `mcp_send_lookup(query)` → `{query, hits: [Hit], why?}`. A query may be:
//!
//! * a player id (`1-194`) or guild id (`0-1`), confirmed on chain;
//! * a name (a player's username, a guild's name or tag), from the galaxy
//!   directory and the guild listings (local first, as ⌘K's player search);
//! * a `structs1…` address, which is one of:
//!   - a player's REGISTERED signing address (the chain's address record),
//!   - a player's or guild's VAULT (v0.22): the chain has no reverse lookup,
//!     but the address is derived (`x/structs/types/vault.go`: the module
//!     address of `structs/vault/<owner id>`), so every owner this app knows
//!     is hashed and compared,
//!   - any other address: paid from the sender's vault with a bank send.
//!
//! Each hit carries `to`, the value Send puts in its args: the OWNER id for a
//! player or guild however it was found (a vault send to the owner lands in
//! the very vault whose address was typed), the address itself otherwise. A
//! player found by a registered address also carries `to_exact`, which pays
//! that address instead of the vault. The
//! transfer preview re-resolves `to` on chain before anything is signed; this
//! is a lookup, not an authority.

use serde_json::{json, Value};

/// The vault address of an owner id (`1-N` / `0-N`), derived exactly as the
/// chain does: `authtypes.NewModuleAddress("structs/vault/" + id)`, i.e. the
/// first 20 bytes of its SHA-256, bech32 `structs`. Pinned against the live
/// `/structs/vault/{id}` answer in the tests.
pub fn vault_address(owner_id: &str) -> Option<String> {
    use sha2::{Digest, Sha256};
    let h = Sha256::digest(format!("structs/vault/{}", owner_id.trim()).as_bytes());
    cosmrs::AccountId::new("structs", &h[..20]).ok().map(|a| a.to_string())
}

/// What a query looks like before anything is read.
#[derive(Debug, PartialEq)]
pub enum Shape {
    Empty,
    Owner(String),
    Address(String),
    Name(String),
}

pub fn shape(q: &str) -> Shape {
    let t = q.trim();
    if t.is_empty() {
        return Shape::Empty;
    }
    if crate::mcp::send_guard::validate_owner_id("recipient", t).is_ok() {
        return Shape::Owner(t.to_string());
    }
    if t.to_ascii_lowercase().starts_with("structs1") {
        return Shape::Address(t.to_ascii_lowercase());
    }
    Shape::Name(t.to_string())
}

/// The owner whose vault is `address`, among `owners`. Pure.
pub fn vault_owner<'a>(address: &str, owners: impl IntoIterator<Item = &'a str>) -> Option<String> {
    owners
        .into_iter()
        .find(|o| vault_address(o).as_deref() == Some(address))
        .map(String::from)
}

fn str_of(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

/// One player hit from a `mcp_player_search` row.
fn player_hit(r: &Value, via: &str, address: Option<&str>) -> Option<Value> {
    let id = str_of(r, "player_id")?;
    let guild = str_of(r, "guild_id");
    let guild_name = guild.as_deref().and_then(crate::guild_directory::guild_name);
    let pfp = r.get("pfp").cloned().filter(|p| !p.is_null());
    Some(json!({
        "kind": "player",
        "id": id,
        "name": str_of(r, "username"),
        "guild_id": guild,
        "guild_name": guild_name,
        "pfp": pfp,
        "vault": vault_address(&id),
        "address": address,
        "via": via,
        "to": id,
        "to_exact": address.filter(|_| via == "address").map(|a| format!("{}{a}", crate::mcp::send_guard::EXACT)),
    }))
}

fn guild_hit(id: &str, name: Option<String>, tag: Option<String>, via: &str, address: Option<&str>) -> Value {
    json!({
        "kind": "guild",
        "id": id,
        "name": name,
        "tag": tag,
        "vault": vault_address(id),
        "address": address,
        "via": via,
        "to": id,
    })
}

/// A player by id, through the same chain-first search ⌘K uses.
async fn player_by_id(id: &str, via: &str, address: Option<&str>) -> Option<Value> {
    let res = crate::mcp::tools::board_pages::mcp_player_search(id.to_string()).await.ok()?;
    let row = res.get("results")?.as_array()?.iter().find(|r| str_of(r, "player_id").as_deref() == Some(id))?.clone();
    player_hit(&row, via, address)
}

async fn guild_by_id(id: &str, via: &str, address: Option<&str>) -> Option<Value> {
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    client.infra_entity("guild", id).await.ok()?;
    let listing = crate::guild_directory::guild_listings().await.ok().and_then(|all| all.into_iter().find(|l| l.id == id));
    let name = listing.as_ref().map(|l| l.name.clone()).filter(|n| !n.is_empty()).or_else(|| crate::guild_directory::guild_name(id));
    let tag = listing.map(|l| l.tag).filter(|t| !t.is_empty());
    Some(guild_hit(id, name, tag, via, address))
}

/// Every owner id this app knows: the galaxy directory, the roster, every
/// player the chain listed at the last full read, the guilds.
async fn known_owners() -> Vec<String> {
    let mut out: Vec<String> = crate::matrix::directory::all().into_iter().map(|(id, _)| id).collect();
    out.extend(crate::mcp::roster_cache::all_rows().into_iter().map(|r| r.player_id));
    out.extend(crate::mcp::perception::with_snapshot(|s| s.players.keys().cloned().collect::<Vec<_>>()).unwrap_or_default());
    if let Ok(gs) = crate::guild_directory::guild_listings().await {
        out.extend(gs.into_iter().map(|g| g.id));
    }
    out.sort();
    out.dedup();
    out
}

/// `mcp_send_lookup({query})`: see the module docs.
#[tauri::command]
pub async fn mcp_send_lookup(query: String) -> Result<Value, String> {
    let q = query.trim().to_string();
    let none = |why: String| json!({ "query": q, "hits": [], "why": why });
    match shape(&q) {
        Shape::Empty => Ok(json!({ "query": q, "hits": [] })),
        Shape::Owner(id) => {
            let hit = if id.starts_with("0-") { guild_by_id(&id, "id", None).await } else { player_by_id(&id, "id", None).await };
            Ok(match hit {
                Some(h) => json!({ "query": q, "hits": [h] }),
                None => none(format!("no {} {id} on chain", if id.starts_with("0-") { "guild" } else { "player" })),
            })
        }
        Shape::Address(addr) => {
            if let Err(e) = crate::mcp::send_guard::validate_addr("recipient", &addr) {
                return Ok(none(e));
            }
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            // A registered signing address names its player.
            if let Ok(Some(pid)) = client.address_player(&addr).await {
                if let Some(h) = player_by_id(&pid, "address", Some(&addr)).await {
                    return Ok(json!({ "query": q, "hits": [h] }));
                }
            }
            // A vault names its owner, by derivation.
            let owners = known_owners().await;
            if let Some(owner) = vault_owner(&addr, owners.iter().map(String::as_str)) {
                let hit = if owner.starts_with("0-") { guild_by_id(&owner, "vault", Some(&addr)).await } else { player_by_id(&owner, "vault", Some(&addr)).await };
                if let Some(h) = hit {
                    return Ok(json!({ "query": q, "hits": [h] }));
                }
            }
            Ok(json!({ "query": q, "hits": [{ "kind": "address", "address": addr, "via": "external", "to": addr }] }))
        }
        Shape::Name(name) => {
            let mut hits: Vec<Value> = Vec::new();
            let lower = name.to_lowercase();
            if let Ok(gs) = crate::guild_directory::guild_listings().await {
                for g in gs.into_iter().filter(|g| g.name.to_lowercase().contains(&lower) || (!g.tag.is_empty() && g.tag.to_lowercase() == lower)).take(3) {
                    let tag = if g.tag.is_empty() { None } else { Some(g.tag.clone()) };
                    hits.push(guild_hit(&g.id, Some(g.name.clone()).filter(|n| !n.is_empty()), tag, "name", None));
                }
            }
            if let Ok(res) = crate::mcp::tools::board_pages::mcp_player_search(name.clone()).await {
                for r in res.get("results").and_then(|v| v.as_array()).cloned().unwrap_or_default().iter().take(6) {
                    if let Some(h) = player_hit(r, "name", None) {
                        hits.push(h);
                    }
                }
            }
            Ok(if hits.is_empty() { none(format!("nobody named {name}")) } else { json!({ "query": q, "hits": hits }) })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Pinned against the live chain's `/structs/vault/{id}` (2026-12-03).
    #[test]
    fn a_vault_address_is_derived_as_the_chain_derives_it() {
        assert_eq!(vault_address("1-194").as_deref(), Some("structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss"));
        assert_eq!(vault_address("0-1").as_deref(), Some("structs1tzsn9wawvgvgeag08j070lw5ke9gh4rm52l5aa"));
    }

    #[test]
    fn a_vault_names_its_owner_among_the_known() {
        let owners = ["1-7", "0-1", "1-194"];
        assert_eq!(vault_owner("structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss", owners).as_deref(), Some("1-194"));
        assert_eq!(vault_owner("structs1tzsn9wawvgvgeag08j070lw5ke9gh4rm52l5aa", owners).as_deref(), Some("0-1"));
        assert_eq!(vault_owner("structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss", ["1-7"]), None);
    }

    /// Only a REGISTERED address can be paid itself: a vault's address and a
    /// name are the owner's vault either way.
    #[test]
    fn a_registered_address_offers_itself_as_well_as_the_vault() {
        let row = json!({ "player_id": "1-7", "username": "Tern" });
        let h = player_hit(&row, "address", Some("structs1abc")).unwrap();
        assert_eq!((h["to"].as_str(), h["to_exact"].as_str()), (Some("1-7"), Some("exact:structs1abc")));
        assert!(player_hit(&row, "vault", Some("structs1abc")).unwrap()["to_exact"].is_null());
        assert!(player_hit(&row, "id", None).unwrap()["to_exact"].is_null());
    }

    #[test]
    fn the_query_shape_decides_the_lookup() {
        assert_eq!(shape("  "), Shape::Empty);
        assert_eq!(shape("1-194"), Shape::Owner("1-194".into()));
        assert_eq!(shape("0-1"), Shape::Owner("0-1".into()));
        assert_eq!(shape("Structs1ABC"), Shape::Address("structs1abc".into()));
        assert_eq!(shape("Marklifer"), Shape::Name("Marklifer".into()));
        // A struct or planet id is not a recipient: searched as a name, found as nobody.
        assert_eq!(shape("5-12"), Shape::Name("5-12".into()));
    }
}
