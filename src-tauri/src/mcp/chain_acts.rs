//! R signers (app round 5): the v0.23.0 player acts the Console could not
//! sign yet, each planned from fresh reads, previewed, planned again when it
//! is signed, and signed as ONE transaction by the identity that holds the
//! right (`signer::signer_for_need`), through `tx_retry` so the holds, the
//! mirror pre-sign gate and the mandate all apply.
//!
//! What the chain checks (structsd v0.23.0, `x/structs/keeper`):
//!
//! * `StructTrash`: Play on the struct; built or not, not destroyed; the
//!   owner pays the type's BUILD charge. `StructDeactivateBatch`: 1–65
//!   distinct structs, each built, online and playable by the signer.
//! * `PlayerUpdatePfp` / `SubstationUpdatePfp` / `PlayerUpdateName` /
//!   `PlanetUpdateName`: the UGC check — Update on the object (or the owning
//!   guild's UGC right). A pfp is ≤ 256 chars: an opaque id
//!   `[A-Za-z0-9._/-]` or an https/http/ipfs/ipns/ar URL, no whitespace or
//!   `<>"\``; empty clears it.
//! * `PermissionSetOnObject`: Admin on the object, and the signer must hold
//!   BOTH the new bits and the target's current bits (it overwrites).
//! * `Permission{Grant,Set,Revoke}OnAddress`: the bits on the address's
//!   player (`CanRegisterAddressBy`); Set needs new|current; the primary
//!   address must keep every right (`primary_full_access_required`).
//! * `AddressRevoke`: Delete on the player; never the primary address; the
//!   address's balance and infusions move to the player's vault.
//! * `PlayerUpdatePrimaryAddress`: every right (PermAll) on the player; the
//!   new primary is already one of the player's addresses.
//! * `AddressRegister`: the new key's consent — `secp256k1(sha256(
//!   "CHAIN{chain}|REGISTERADDRESS PLAYER{id}ADDRESS{addr}NONCE{n}"))`, the
//!   nonce read from state — and the signer holds every bit it hands over.
//!   The pairing (activation code → pending device → approve) is the
//!   webapp's flow (`AuthManager.activateDevice`), over the same guild routes.
//! * `GuildBankConfiscateAndBurn`: Burn on the guild; the guild's token
//!   (`uguild.<guild>`) taken from an address and burned.
//! * `SubstationPlayerConnect`: Connect on BOTH the station and the player.
//!   `SubstationPlayerDisconnect`: Connect on the player, or on its station.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::guild_admin::bits;
use crate::mcp::signer::{self, Need, Resolution};
use crate::mcp::types::{ObjectId, ObjectKind};

/// The acts this module plans and signs.
pub const ACTS: &[&str] = &[
    "struct_trash",
    "struct_power_off",
    "player_pfp",
    "player_rename",
    "planet_rename",
    "object_set_rights",
    // R3: ADD rights by name, keeping the rest (LET <NAME> RENT on an offer).
    "object_grant_rights",
    "address_grant",
    "address_revoke_rights",
    "address_set_rights",
    "address_revoke",
    "primary_address",
    "address_register",
    "guild_confiscate",
    "station_connect",
    "station_disconnect",
    "station_pfp",
    // A2: a player's portrait LAYERS (PlayerUpdatePfpClientRenderAttributes).
    "player_pfp_layers",
    // A2: rights on an object given and taken in ONE act (PermissionSetOnObject of what is held, changed).
    "object_rights_change",
    // Z: a member removed and the rights they hold by name on the guild and its
    // stations taken back, in the same signature.
    "member_remove",
];

pub const TRASH: &str = "/structs.structs.MsgStructTrash";
pub const POWER_OFF: &str = "/structs.structs.MsgStructDeactivateBatch";
pub const PLAYER_PFP: &str = "/structs.structs.MsgPlayerUpdatePfp";
pub const PLAYER_NAME: &str = "/structs.structs.MsgPlayerUpdateName";
pub const PLANET_NAME: &str = "/structs.structs.MsgPlanetUpdateName";
pub const OBJECT_SET: &str = "/structs.structs.MsgPermissionSetOnObject";
/// R3.
pub const OBJECT_GRANT: &str = "/structs.structs.MsgPermissionGrantOnObject";
pub const ADDRESS_GRANT: &str = "/structs.structs.MsgPermissionGrantOnAddress";
pub const ADDRESS_REVOKE_RIGHTS: &str = "/structs.structs.MsgPermissionRevokeOnAddress";
pub const ADDRESS_SET: &str = "/structs.structs.MsgPermissionSetOnAddress";
pub const ADDRESS_REVOKE: &str = "/structs.structs.MsgAddressRevoke";
pub const PRIMARY: &str = "/structs.structs.MsgPlayerUpdatePrimaryAddress";
pub const REGISTER: &str = "/structs.structs.MsgAddressRegister";
pub const CONFISCATE: &str = "/structs.structs.MsgGuildBankConfiscateAndBurn";
pub const STATION_CONNECT: &str = "/structs.structs.MsgSubstationPlayerConnect";
pub const STATION_DISCONNECT: &str = "/structs.structs.MsgSubstationPlayerDisconnect";
pub const STATION_PFP: &str = "/structs.structs.MsgSubstationUpdatePfp";
/// Z.
pub const KICK: &str = "/structs.structs.MsgGuildMembershipKick";
/// Z.
pub const OBJECT_REVOKE: &str = "/structs.structs.MsgPermissionRevokeOnObject";
/// Z: the most of a guild's stations a removal takes rights back on in one signature.
pub const MAX_REMOVE_OBJECTS: usize = 40;
/// A2.
pub const PLAYER_PFP_ATTRS: &str = "/structs.structs.MsgPlayerUpdatePfpClientRenderAttributes";
/// A2: `types.MaxPfpClientRenderAttributesBytes` (bytes, not characters).
pub const MAX_PFP_ATTRS: usize = 512;
/// A2: the portrait's layers, back to front as the webapp paints them, and how
/// many pieces of art ship for each (pfp.rs / frontend/pfp.js).
pub const PFP_LAYERS: [(&str, u64); 5] = [("background", 6), ("arms", 34), ("body", 57), ("neck", 10), ("head", 87)];

/// `types.MaxStructDeactivateBatchSize` (keys.go).
pub const MAX_BATCH: usize = 65;
/// `types.PermAll`: 2^25 - 1.
pub const PERM_ALL: u64 = (1 << 25) - 1;
/// `types.MaxPfpLength`.
pub const MAX_PFP: usize = 256;
/// Struct status bits (`structAttributes.status`).
const BUILT: u64 = 2;
const ONLINE: u64 = 4;
const DESTROYED: u64 = 32;
/// The webapp's device groups (DeviceChangeIntent.js).
pub const MANAGE_DEVICES: u64 = bits::ADMIN | bits::UPDATE | bits::DELETE;
pub const ASSETS_ALL: u64 = bits::TOKEN_TRANSFER | bits::TOKEN_INFUSE | bits::TOKEN_MIGRATE | bits::TOKEN_DEFUSE;
const HASH_ALL: u64 = bits::HASH_BUILD | bits::HASH_MINE | bits::HASH_REFINE | bits::HASH_RAID;

static SIGNING: std::sync::LazyLock<tokio::sync::Mutex<()>> = std::sync::LazyLock::new(|| tokio::sync::Mutex::new(()));

// ── Reading the args (pure) ──────────────────────────────────────────────────

fn text(args: &Value, keys: &[&str]) -> String {
    for k in keys {
        match args.get(*k) {
            Some(Value::String(v)) if !v.trim().is_empty() => return v.trim().to_string(),
            Some(Value::Number(n)) => return n.to_string(),
            _ => {}
        }
    }
    String::new()
}

/// A whole number as JSON number or decimal string.
fn whole(args: &Value, key: &str) -> Option<u64> {
    match args.get(key) {
        Some(Value::Number(n)) => n.as_u64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

fn is_kind(id: &str, kind: ObjectKind) -> bool {
    ObjectId::parse(id).is_ok_and(|o| o.kind == kind)
}

fn primary_id() -> String {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default()
}

/// `player` as given, "primary"/empty → the primary.
fn player_arg(args: &Value) -> String {
    match text(args, &["player", "player_id"]).as_str() {
        "" | "primary" | "0" => primary_id(),
        p => p.to_string(),
    }
}

/// Pure: the permission bits a change names (a u64, ≤ PermAll).
pub fn permissions_arg(args: &Value) -> Result<u64, String> {
    let p = whole(args, "permissions").ok_or("permissions is a whole number of permission bits")?;
    if p > PERM_ALL {
        return Err(format!("{p} names bits the chain does not have (the most is {PERM_ALL})"));
    }
    Ok(p)
}

/// Pure: the rights a bitmask holds, as words (`play · admin · update`).
pub fn rights_words(v: u64) -> String {
    if v == 0 {
        return "none".into();
    }
    if v & PERM_ALL == PERM_ALL {
        return "all".into();
    }
    bits::LABELS.iter().filter(|(b, _)| v & b == *b).map(|(_, w)| *w).collect::<Vec<_>>().join(" · ")
}

/// Pure: a bech32 `structs1…` account address.
pub fn valid_address(a: &str) -> Result<(), String> {
    match a.parse::<cosmrs::AccountId>() {
        Ok(id) if id.prefix() == "structs" => Ok(()),
        Ok(id) => Err(format!("'{a}' is a {} address, not a structs one", id.prefix())),
        Err(_) => Err(format!("'{a}' is not an address (they look like structs1…)")),
    }
}

/// Pure: `types.ValidatePfp`, so a refusal is said before signing.
pub fn valid_pfp(pfp: &str) -> Result<(), String> {
    if pfp.is_empty() {
        return Ok(());
    }
    if pfp.chars().count() > MAX_PFP {
        return Err(format!("a portrait is at most {MAX_PFP} characters"));
    }
    if pfp.chars().any(|c| (c as u32) < 0x20 || c as u32 == 0x7F || c.is_whitespace() || "<>`\"\\".contains(c) || invisible(c)) {
        return Err("a portrait has no spaces, control or invisible characters, nor < > ` \" \\".into());
    }
    let Some(colon) = pfp.find(':') else {
        return if pfp.chars().all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c)) {
            Ok(())
        } else {
            Err("a portrait id is letters, digits, dot, slash, hyphen or underscore".into())
        };
    };
    let scheme = pfp[..colon].to_ascii_lowercase();
    let rest = &pfp[colon + 1..];
    match scheme.as_str() {
        "https" | "http" => {
            let host = rest.strip_prefix("//").map(|r| r.split(['/', '?', '#']).next().unwrap_or("")).unwrap_or("");
            if host.is_empty() {
                Err(format!("a {scheme} portrait needs a host"))
            } else {
                Ok(())
            }
        }
        "ipfs" | "ipns" | "ar" => {
            if rest.trim_start_matches('/').is_empty() {
                Err(format!("an {scheme} portrait needs a content id"))
            } else {
                Ok(())
            }
        }
        "" => Err("a portrait URL needs a scheme".into()),
        other => Err(format!("'{other}' portraits are not allowed (https, http, ipfs, ipns, ar)")),
    }
}

fn invisible(c: char) -> bool {
    matches!(c as u32, 0x202A..=0x202E | 0x2066..=0x2069 | 0x200B..=0x200D | 0x2060 | 0x00AD | 0xFEFF)
}

/// Pure: `types.ValidatePlayerName` (3–20 of letters, digits, - _).
pub fn valid_player_name(name: &str) -> Result<(), String> {
    name_rule(name, 20, "-_", false).map_err(|_| "a player name is 3-20 letters, digits, hyphens or underscores".into())
}

/// Pure: `types.ValidatePlanetName` (3–25, letters digits - _ ' space).
pub fn valid_planet_name(name: &str) -> Result<(), String> {
    name_rule(name, 25, "-_' ", true).map_err(|_| "a planet name is 3-25 letters, digits, spaces, hyphens, underscores or apostrophes".into())
}

fn name_rule(name: &str, most: usize, extra: &str, relaxed: bool) -> Result<(), ()> {
    let n = name.chars().count();
    let id_like = {
        let mut parts = name.splitn(2, '-');
        let (a, b) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
        !a.is_empty() && !b.is_empty() && a.bytes().all(|c| c.is_ascii_digit()) && b.bytes().all(|c| c.is_ascii_digit())
    };
    if !(3..=most).contains(&n) || id_like || name.chars().any(invisible) {
        return Err(());
    }
    if relaxed && (name.starts_with(' ') || name.ends_with(' ') || name.contains("  ")) {
        return Err(());
    }
    if name.chars().all(|c| c.is_alphabetic() || c.is_ascii_digit() || extra.contains(c)) {
        Ok(())
    } else {
        Err(())
    }
}

/// Pure: the 1–65 distinct struct ids of a batch power-off.
pub fn batch_ids(args: &Value) -> Result<Vec<String>, String> {
    let list: Vec<String> = match args.get("struct_ids").or_else(|| args.get("structIds")) {
        Some(Value::Array(a)) => a.iter().filter_map(|v| v.as_str()).map(|s| s.trim().to_string()).collect(),
        _ => return Err("struct_ids is a list of struct ids".into()),
    };
    if list.is_empty() {
        return Err("name at least one struct".into());
    }
    if list.len() > MAX_BATCH {
        return Err(format!("at most {MAX_BATCH} structs at once ({} named)", list.len()));
    }
    let mut seen = std::collections::HashSet::new();
    for id in &list {
        if !is_kind(id, ObjectKind::Struct) {
            return Err(format!("'{id}' is not a struct id (they look like 5-12)"));
        }
        if !seen.insert(id.as_str()) {
            return Err(format!("{id} is named twice"));
        }
    }
    Ok(list)
}

/// Pure: the permissions a new device gets — the webapp's defaults with only
/// the two groups the approver chooses (`selectedDevicePermissions`).
pub fn device_permissions(manage: bool, assets: bool) -> u64 {
    let defaults = bits::PLAY
        | ASSETS_ALL
        | bits::SOURCE_ALLOCATION
        | bits::GUILD_MEMBERSHIP
        | bits::SUBSTATION_CONNECTION
        | bits::ALLOCATION_CONNECTION
        | bits::GUILD_TOKEN_BURN
        | bits::GUILD_TOKEN_MINT
        | bits::GUILD_ENDPOINT_UPDATE
        | bits::GUILD_JOIN_CONSTRAINTS_UPDATE
        | bits::GUILD_SUBSTATION_UPDATE
        | bits::PROVIDER_WITHDRAW
        | bits::PROVIDER_OPEN
        | bits::REACTOR_GUILD_CREATE
        | HASH_ALL
        | bits::GUILD_UGC_UPDATE;
    (defaults & !(MANAGE_DEVICES | ASSETS_ALL)) | if manage { MANAGE_DEVICES } else { 0 } | if assets { ASSETS_ALL } else { 0 }
}

/// Pure: `types.AddressRegisterProofInput` (address_proof.go).
pub fn register_proof_input(chain_id: &str, player: &str, address: &str, nonce: u64) -> String {
    format!("CHAIN{chain_id}|REGISTERADDRESSPLAYER{player}ADDRESS{address}NONCE{nonce}")
}

/// Pure: check a new key's consent the way `AddressRegister` will: the
/// public key IS the address, and its signature over sha256(proof input)
/// verifies (first 64 bytes, low-S as cosmos requires).
pub fn verify_register_proof(chain_id: &str, player: &str, address: &str, nonce: u64, pubkey_hex: &str, sig_hex: &str) -> Result<(), String> {
    use k256::ecdsa::signature::hazmat::PrehashVerifier;
    let pk = hex::decode(pubkey_hex.trim()).map_err(|_| "the device's public key is not hex".to_string())?;
    if pk.len() != 33 || !matches!(pk[0], 2 | 3) {
        return Err("the device's public key is not a compressed secp256k1 key".into());
    }
    let vk = k256::ecdsa::VerifyingKey::from_sec1_bytes(&pk).map_err(|_| "the device's public key is not on the curve".to_string())?;
    let derived = cosmrs::crypto::PublicKey::from(&vk)
        .account_id("structs")
        .map_err(|e| format!("the device's public key gives no address: {e}"))?
        .to_string();
    if derived != address {
        return Err(format!("the device's key is {derived}, not {address}"));
    }
    let sig = hex::decode(sig_hex.trim()).map_err(|_| "the device's signature is not hex".to_string())?;
    if sig.len() < 64 {
        return Err("the device's signature is too short".into());
    }
    let s = k256::ecdsa::Signature::from_slice(&sig[..64]).map_err(|_| "the device's signature is malformed".to_string())?;
    if s.normalize_s().is_some() {
        return Err("the device's signature is not in the form the chain takes (high S)".into());
    }
    let digest = Sha256::digest(register_proof_input(chain_id, player, address, nonce).as_bytes());
    vk.verify_prehash(&digest, &s).map_err(|_| "the device's consent does not verify: it was signed for another player, chain or nonce".to_string())
}

// ── Messages (pure) ──────────────────────────────────────────────────────────

pub fn trash_msg(struct_id: &str) -> (&'static str, Value) {
    (TRASH, json!({ "structId": struct_id }))
}
pub fn power_off_msg(ids: &[String]) -> (&'static str, Value) {
    (POWER_OFF, json!({ "structId": ids }))
}
pub fn player_pfp_msg(player: &str, pfp: &str) -> (&'static str, Value) {
    (PLAYER_PFP, json!({ "playerId": player, "pfp": pfp }))
}
pub fn player_name_msg(player: &str, name: &str) -> (&'static str, Value) {
    (PLAYER_NAME, json!({ "playerId": player, "name": name }))
}
pub fn planet_name_msg(planet: &str, name: &str) -> (&'static str, Value) {
    (PLANET_NAME, json!({ "planetId": planet, "name": name }))
}
/// R3: rights ADDED by name on an object; what the player held stays.
pub fn object_grant_msg(object: &str, player: &str, permissions: u64) -> (&'static str, Value) {
    (OBJECT_GRANT, json!({ "objectId": object, "playerId": player, "permissions": permissions.to_string() }))
}

pub fn object_set_msg(object: &str, player: &str, permissions: u64) -> (&'static str, Value) {
    (OBJECT_SET, json!({ "objectId": object, "playerId": player, "permissions": permissions.to_string() }))
}
pub fn address_rights_msg(act: &str, address: &str, permissions: u64) -> (&'static str, Value) {
    let t = match act {
        "address_grant" => ADDRESS_GRANT,
        "address_revoke_rights" => ADDRESS_REVOKE_RIGHTS,
        _ => ADDRESS_SET,
    };
    (t, json!({ "address": address, "permissions": permissions.to_string() }))
}
pub fn address_revoke_msg(address: &str) -> (&'static str, Value) {
    (ADDRESS_REVOKE, json!({ "address": address }))
}
pub fn primary_msg(address: &str) -> (&'static str, Value) {
    (PRIMARY, json!({ "primaryAddress": address }))
}
pub fn register_msg(player: &str, address: &str, pubkey: &str, signature: &str, permissions: u64) -> (&'static str, Value) {
    (REGISTER, json!({ "playerId": player, "address": address, "proofPubKey": pubkey, "proofSignature": signature, "permissions": permissions.to_string() }))
}
pub fn confiscate_msg(guild: &str, address: &str, amount: u64) -> (&'static str, Value) {
    (CONFISCATE, json!({ "guildId": guild, "address": address, "amountToken": amount.to_string() }))
}
pub fn station_connect_msg(station: &str, player: &str) -> (&'static str, Value) {
    (STATION_CONNECT, json!({ "substationId": station, "playerId": player }))
}
pub fn station_disconnect_msg(player: &str) -> (&'static str, Value) {
    (STATION_DISCONNECT, json!({ "playerId": player }))
}
pub fn station_pfp_msg(station: &str, pfp: &str) -> (&'static str, Value) {
    (STATION_PFP, json!({ "substationId": station, "pfp": pfp }))
}

// ── A2: portrait layers (pure) ───────────────────────────────────────────────

/// A2: the layers argument as text: a JSON string as given, or an object
/// written out (`{"head":12,…}`).
pub fn pfp_attrs_arg(args: &Value) -> String {
    match args.get("attrs").or_else(|| args.get("layers")).or_else(|| args.get("pfp_attributes")) {
        Some(Value::String(s)) => s.clone(),
        Some(v @ Value::Object(_)) => v.to_string(),
        _ => String::new(),
    }
}

/// A2: JSON with the whitespace between tokens taken out and nothing else
/// changed (Go's `json.Compact`: key order and string bytes kept).
pub fn compact_json(raw: &str) -> String {
    let (mut out, mut in_str, mut esc) = (String::with_capacity(raw.len()), false, false);
    for c in raw.chars() {
        if in_str {
            out.push(c);
            if esc {
                esc = false;
            } else if c == '\\' {
                esc = true;
            } else if c == '"' {
                in_str = false;
            }
        } else if c == '"' {
            in_str = true;
            out.push(c);
        } else if !matches!(c, ' ' | '\t' | '\n' | '\r') {
            out.push(c);
        }
    }
    out
}

/// A2: `types.ValidatePfpClientRenderAttributes`: empty clears it; otherwise
/// at most 512 BYTES as given, and a JSON object (no schema). Answers the
/// compacted text the chain would store.
pub fn valid_pfp_attrs(raw: &str) -> Result<String, String> {
    if raw.is_empty() {
        return Ok(String::new());
    }
    if raw.len() > MAX_PFP_ATTRS {
        return Err(format!("portrait layers are at most {MAX_PFP_ATTRS} bytes"));
    }
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Object(_)) => Ok(compact_json(raw)),
        _ => Err("portrait layers must be a JSON object".into()),
    }
}

/// A2: what moved between two layer sets, in the ticket's words:
/// `HEAD 4 → 12 · BODY 20 → 21` (`—` for a layer one side lacks).
pub fn layer_changes(before: &str, after: &str) -> String {
    let read = |s: &str| serde_json::from_str::<Value>(s).ok().filter(Value::is_object).unwrap_or(Value::Null);
    let (b, a) = (read(before), read(after));
    let word = |v: &Value, k: &str| match v.get(k) {
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::String(s)) if !s.is_empty() => s.clone(),
        _ => "—".to_string(),
    };
    let moved: Vec<String> = PFP_LAYERS
        .iter()
        .rev()
        .filter(|(k, _)| word(&b, k) != word(&a, k))
        .map(|(k, _)| format!("{} {} → {}", k.to_uppercase(), word(&b, k), word(&a, k)))
        .collect();
    if moved.is_empty() { "unchanged".into() } else { moved.join(" · ") }
}

/// A2: rights after giving `give` and taking `take` from `current`; `None`
/// when one right is named both ways.
pub fn rights_changed(current: u64, give: u64, take: u64) -> Option<u64> {
    if give & take != 0 {
        return None;
    }
    Some((current | give) & !take)
}

fn bits_arg(args: &Value, key: &str) -> Result<u64, String> {
    let p = whole(args, key).unwrap_or(0);
    if p > PERM_ALL {
        return Err(format!("{p} names bits the chain does not have (the most is {PERM_ALL})"));
    }
    Ok(p)
}

pub fn pfp_attrs_msg(player: &str, attrs: &str) -> (&'static str, Value) {
    (PLAYER_PFP_ATTRS, json!({ "playerId": player, "pfpClientRenderAttributes": attrs }))
}

/// Pure: whether a set or revoke would leave the PRIMARY address short of
/// every right (`requirePrimaryAddressKeepsFullAccess`).
pub fn strips_primary(address: &str, primary: &str, resulting: u64) -> bool {
    address == primary && resulting & PERM_ALL != PERM_ALL
}

/// Pure: what an address holds after a rights change.
pub fn rights_after(act: &str, current: u64, permissions: u64) -> u64 {
    match act {
        "address_grant" => current | permissions,
        "address_revoke_rights" => current & !permissions,
        _ => permissions,
    }
}

// ── Z: a member removed, their rights taken back (pure) ──────────────────────

pub fn kick_msg(guild: &str, player: &str) -> (&'static str, Value) {
    (KICK, json!({ "guildId": guild, "playerId": player }))
}

pub fn object_revoke_msg(object: &str, player: &str, permissions: u64) -> (&'static str, Value) {
    (OBJECT_REVOKE, json!({ "objectId": object, "playerId": player, "permissions": permissions.to_string() }))
}

/// Z: why the keeper would refuse the kick (`GetGuildMembershipKickCache`):
/// the target is a member, never the owner, never the signer; the signer's
/// right is checked by the resolution; a signer who is a member of the guild
/// must hold a strictly better (lower) rank than the target.
pub fn kick_refusal(guild: &str, player: &str, target_guild: &str, owner: &str, signer: &str, signer_guild: &str, signer_rank: Option<u64>, target_rank: Option<u64>) -> Option<String> {
    if target_guild != guild {
        return Some(format!("{player} is not a member of {guild}"));
    }
    if owner == player {
        return Some(format!("{player} owns {guild}: the owner is never removed"));
    }
    if signer == player {
        return Some("you cannot remove yourself".into());
    }
    if signer_guild == guild {
        if let (Some(mine), Some(theirs)) = (signer_rank, target_rank) {
            if mine >= theirs {
                return Some(format!("removing needs a better rank than theirs: you are rank {mine}, they are rank {theirs}"));
            }
        }
    }
    None
}

/// Z: the bits of `target` (what the member holds by name on an object) the
/// signer may take back in the same signature (`PermissionRevokeOnObject`):
/// Admin on the object by owning it (or its guild) or by name — never by rank
/// — and every bit taken held by the signer and by its signing key.
pub fn takeable(target: u64, signer_owns: bool, signer_direct: u64, key_bits: u64) -> u64 {
    if key_bits & bits::ADMIN == 0 || !(signer_owns || signer_direct & bits::ADMIN != 0) {
        return 0;
    }
    let held = if signer_owns { PERM_ALL } else { signer_direct };
    target & held & key_bits
}

/// Z: the objects a removal looks at, from the member's grants by name: the
/// guild first, then its stations in id order; nothing else, nothing empty.
pub fn remove_objects(grants: &[(String, u64)], guild: &str, stations: &[String]) -> Vec<(String, u64)> {
    let mut out: Vec<(String, u64)> = grants.iter().filter(|(o, b)| *b != 0 && o == guild).cloned().collect();
    let mut st: Vec<(String, u64)> = grants.iter().filter(|(o, b)| *b != 0 && stations.iter().any(|s| s == o)).cloned().collect();
    st.sort_by_key(|(o, _)| ObjectId::parse(o).map(|i| i.index).unwrap_or(u64::MAX));
    st.dedup_by(|a, b| a.0 == b.0);
    out.truncate(1);
    out.extend(st);
    out
}

// ── The plan ─────────────────────────────────────────────────────────────────

#[derive(Default)]
struct Plan {
    title: String,
    verb: String,
    tone: &'static str,
    rows: Vec<Value>,
    msgs: Vec<(&'static str, Value)>,
    signer: Option<signer::Signer>,
    problems: Vec<String>,
    warnings: Vec<String>,
    about: String,
    /// address_register: the pairing it answers (code, activation id).
    pairing: Option<(String, String)>,
    /// Z: fields an act adds to its preview (member_remove: what is taken and kept).
    extra: serde_json::Map<String, Value>,
}

impl Plan {
    fn row(&mut self, k: &str, v: impl Into<String>) {
        self.rows.push(json!([k, v.into(), ""]));
    }
    fn row_t(&mut self, k: &str, v: impl Into<String>, tone: &str) {
        self.rows.push(json!([k, v.into(), tone]));
    }
    fn no(&mut self, why: impl Into<String>) {
        self.problems.push(why.into());
    }
}

fn named(id: &str) -> String {
    let n = crate::mcp::feed::name_of(id);
    if n.is_empty() || n == id {
        id.to_string()
    } else {
        format!("{n} · {id}")
    }
}

fn guild_named(id: &str) -> String {
    match crate::guild_directory::guild_name(id) {
        Some(n) if !n.is_empty() => format!("{n} · {id}"),
        _ => id.to_string(),
    }
}

/// The identity that holds `need` on `object`, or the problem that nobody
/// here does. The signing KEY must hold the bits as well (`key_bits`).
async fn who(client: &CosmosClient, p: &mut Plan, need: Need, object: &str, key_bits: u64) -> Option<signer::Signer> {
    match signer::signer_for_need(client, &need, object).await {
        Ok(Resolution::Held(s)) => {
            if key_bits != 0 && !s.held.address.is_empty() {
                if let Some(why) = crate::mcp::send_guard::signer_lacks(&s.held.address, key_bits, need.word).await {
                    p.no(why);
                }
            }
            Some(s)
        }
        Ok(r) => {
            p.no(r.needs_words().unwrap_or_else(|| "nobody you hold can sign this".into()));
            None
        }
        Err(e) => {
            p.no(e);
            None
        }
    }
}

fn need(bits: u64, word: &'static str) -> Need {
    Need { bits, word, vault: false }
}

/// A2: who may change a player's name or portrait: the chain's UGC check
/// (`UGCPermissionCheck`) — Update on the player (its owner, a holder of the
/// right by name or by rank), else the Guild UGC right on the player's guild
/// (an officer resetting a member's name). The first refusal is said.
async fn ugc_who(client: &CosmosClient, p: &mut Plan, player: &str) -> Option<signer::Signer> {
    let first = match signer::signer_for_need(client, &need(bits::UPDATE, "Update"), player).await {
        Ok(Resolution::Held(s)) => return Some(s),
        Ok(r) => r.needs_words().unwrap_or_else(|| "nobody you hold can sign this".into()),
        Err(e) => e,
    };
    let (guild, _) = signer::guild_rank_of(client, player).await;
    if is_kind(&guild, ObjectKind::Guild) {
        if let Ok(Resolution::Held(s)) = signer::signer_for_need(client, &need(bits::GUILD_UGC_UPDATE, "Guild UGC"), &guild).await {
            p.row("BY", format!("the guild's UGC right · {}", guild_named(&guild)));
            return Some(s);
        }
    }
    p.no(first);
    None
}

async fn lcd(client: &CosmosClient, path: &str) -> Result<Value, String> {
    client.lcd_get(path).await
}

async fn player_record(client: &CosmosClient, id: &str) -> Result<Value, String> {
    let v = lcd(client, &format!("/structs/player/{id}")).await.map_err(|e| format!("could not read {id}: {e}"))?;
    if v.pointer("/Player/id").and_then(Value::as_str) != Some(id) {
        return Err(format!("no player {id} on chain"));
    }
    Ok(v)
}

fn field(v: &Value, ptr: &str) -> String {
    v.pointer(ptr).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

fn num(v: &Value, ptr: &str) -> u64 {
    v.pointer(ptr).and_then(|x| x.as_u64().or_else(|| x.as_str()?.trim().parse().ok())).unwrap_or(0)
}

/// `(player, permissions, proofNonce)` of an address, as the chain has it.
async fn address_row(client: &CosmosClient, address: &str) -> Result<(String, u64, u64), String> {
    let v = lcd(client, &format!("/structs/address/{address}")).await.map_err(|e| format!("could not read {address}: {e}"))?;
    let player = field(&v, "/playerId");
    // A legacy unregistered answer names the placeholder player 1-0.
    let player = if player == "1-0" { String::new() } else { player };
    Ok((player, num(&v, "/permissions"), num(&v, "/proofNonce")))
}

fn type_name(type_id: &str) -> String {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.struct_types.get(type_id).map(|t| t.name.clone())).unwrap_or_default()
}

fn build_charge(type_id: &str) -> Option<u64> {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.struct_types.get(type_id).and_then(|t| t.build_charge))
}

async fn struct_record(client: &CosmosClient, id: &str) -> Result<Value, String> {
    if !is_kind(id, ObjectKind::Struct) {
        return Err(format!("'{id}' is not a struct id (they look like 5-12)"));
    }
    let v = client.query_entity("struct", id).await.map_err(|e| format!("could not read {id}: {e}"))?;
    if v.pointer("/Struct/id").and_then(Value::as_str) != Some(id) {
        return Err(format!("no struct {id} on chain"));
    }
    Ok(v)
}

fn struct_words(v: &Value, id: &str) -> String {
    let t = type_name(&field(v, "/Struct/type"));
    if t.is_empty() {
        id.to_string()
    } else {
        format!("{t} · {id}")
    }
}

async fn open_station(client: &CosmosClient, p: &mut Plan, id: &str) -> Option<Value> {
    if !is_kind(id, ObjectKind::Substation) {
        p.no(format!("'{id}' is not a substation id (they look like 4-12)"));
        return None;
    }
    match client.query_entity("substation", id).await {
        Ok(v) if v.pointer("/Substation/id").and_then(Value::as_str) == Some(id) => Some(v),
        Ok(_) => {
            p.no(format!("no substation {id} on chain"));
            None
        }
        Err(e) => {
            p.no(format!("could not read {id}: {e}"));
            None
        }
    }
}

async fn chain_id(client: &CosmosClient) -> Result<String, String> {
    let v = lcd(client, "/cosmos/base/tendermint/v1beta1/node_info").await?;
    Some(field(&v, "/default_node_info/network")).filter(|s| !s.is_empty()).ok_or_else(|| "the node did not say which chain it is".into())
}

async fn plan(client: &CosmosClient, act: &str, args: &Value) -> Result<Plan, String> {
    let mut p = Plan { tone: "primary", ..Plan::default() };
    match act {
        "struct_trash" => {
            let id = text(args, &["struct_id", "struct"]);
            let v = struct_record(client, &id).await?;
            let status = num(&v, "/structAttributes/status");
            p.title = "Scrap a struct".into();
            p.verb = "SCRAP".into();
            p.tone = "destructive";
            p.about = id.clone();
            if status & DESTROYED != 0 {
                p.no(format!("{id} is already destroyed"));
            }
            let owner = field(&v, "/Struct/owner");
            p.row("STRUCT", struct_words(&v, &id));
            p.row("OWNER", named(&owner));
            if let Some(c) = build_charge(&field(&v, "/Struct/type")) {
                p.row("CHARGE", c.to_string());
            }
            p.row_t("THE STRUCT", "DESTROYED", "destructive");
            p.signer = who(client, &mut p, need(bits::PLAY, "Play"), &id, bits::PLAY).await;
            p.msgs.push(trash_msg(&id));
        }
        "struct_power_off" => {
            let ids = batch_ids(args)?;
            p.title = "Power off structs".into();
            p.verb = "POWER OFF".into();
            p.about = ids[0].clone();
            let reads = futures_util::future::join_all(ids.iter().map(|id| struct_record(client, id))).await;
            let mut owners: Vec<String> = Vec::new();
            for (id, r) in ids.iter().zip(reads) {
                match r {
                    Ok(v) => {
                        let status = num(&v, "/structAttributes/status");
                        if status & DESTROYED != 0 {
                            p.no(format!("{id} is destroyed"));
                        } else if status & BUILT == 0 {
                            p.no(format!("{id} is still being built"));
                        } else if status & ONLINE == 0 {
                            p.no(format!("{id} is already offline"));
                        }
                        let o = field(&v, "/Struct/owner");
                        if !owners.contains(&o) {
                            owners.push(o);
                        }
                    }
                    Err(e) => p.no(e),
                }
            }
            if owners.len() > 1 {
                p.no("these structs have different owners: power them off one owner at a time");
            }
            p.row("STRUCTS", ids.len().to_string());
            if let Some(o) = owners.first() {
                p.row("OWNER", named(o));
            }
            p.row_t("POWER", "OFF", "warning");
            p.signer = who(client, &mut p, need(bits::PLAY, "Play"), &ids[0], bits::PLAY).await;
            p.msgs.push(power_off_msg(&ids));
        }
        "player_pfp" | "station_pfp" => {
            let pfp = text(args, &["pfp"]);
            let (object, label) = if act == "player_pfp" { (player_arg(args), "PLAYER") } else { (text(args, &["station", "substation_id"]), "STATION") };
            p.title = if act == "player_pfp" { "Portrait".into() } else { "Station portrait".into() };
            p.verb = "SET".into();
            p.about = object.clone();
            if let Err(e) = valid_pfp(&pfp) {
                p.no(e);
            }
            if act == "player_pfp" {
                if !is_kind(&object, ObjectKind::Player) {
                    return Err(format!("'{object}' is not a player id"));
                }
                let v = player_record(client, &object).await?;
                if field(&v, "/Player/pfp") == pfp {
                    p.no("it is so already");
                }
            } else if let Some(v) = open_station(client, &mut p, &object).await {
                if field(&v, "/Substation/pfp") == pfp {
                    p.no("it is so already");
                }
            }
            p.row(label, if act == "player_pfp" { named(&object) } else { object.clone() });
            p.row("PORTRAIT", if pfp.is_empty() { "CLEARED".to_string() } else { pfp.clone() });
            p.signer = who(client, &mut p, need(bits::UPDATE, "Update"), &object, 0).await;
            p.msgs.push(if act == "player_pfp" { player_pfp_msg(&object, &pfp) } else { station_pfp_msg(&object, &pfp) });
        }
        "player_rename" => {
            let player = player_arg(args);
            let name = text(args, &["name"]);
            let v = player_record(client, &player).await?;
            p.title = "Rename".into();
            p.verb = "RENAME".into();
            p.about = player.clone();
            if let Err(e) = valid_player_name(&name) {
                p.no(e);
            }
            let was = field(&v, "/Player/name");
            if was == name {
                p.no("it is so already");
            }
            p.row("PLAYER", player.clone());
            p.row("NAME", if was.is_empty() { name.clone() } else { format!("{was} → {name}") });
            // A2: an officer's reset signs by the guild's UGC right.
            p.signer = ugc_who(client, &mut p, &player).await;
            p.msgs.push(player_name_msg(&player, &name));
        }
        "player_pfp_layers" => {
            // A2: PlayerUpdatePfpClientRenderAttributes — the portrait's five layers.
            let player = player_arg(args);
            if !is_kind(&player, ObjectKind::Player) {
                return Err(format!("'{player}' is not a player id"));
            }
            let raw = pfp_attrs_arg(args);
            let v = player_record(client, &player).await?;
            p.title = "Portrait".into();
            p.verb = "SAVE".into();
            p.about = player.clone();
            let attrs = match valid_pfp_attrs(&raw) {
                Ok(a) => a,
                Err(e) => {
                    p.no(e);
                    raw.clone()
                }
            };
            let was = field(&v, "/Player/pfpClientRenderAttributes");
            if compact_json(&was) == attrs {
                p.no("it is so already");
            }
            p.row("PLAYER", named(&player));
            p.row("PORTRAIT", if attrs.is_empty() { "CLEARED".to_string() } else { layer_changes(&was, &attrs) });
            p.row("SEEN BY", "everyone");
            p.signer = ugc_who(client, &mut p, &player).await;
            p.msgs.push(pfp_attrs_msg(&player, &attrs));
        }
        "planet_rename" => {
            let planet = text(args, &["planet", "planet_id"]);
            let name = text(args, &["name"]);
            if !is_kind(&planet, ObjectKind::Planet) {
                return Err(format!("'{planet}' is not a planet id"));
            }
            let v = client.query_entity("planet", &planet).await.map_err(|e| format!("could not read {planet}: {e}"))?;
            p.title = "Rename planet".into();
            p.verb = "RENAME".into();
            p.about = planet.clone();
            if let Err(e) = valid_planet_name(&name) {
                p.no(e);
            }
            let was = field(&v, "/Planet/name");
            if was == name {
                p.no("it is so already");
            }
            p.row("PLANET", planet.clone());
            p.row("NAME", if was.is_empty() { name.clone() } else { format!("{was} → {name}") });
            p.signer = who(client, &mut p, need(bits::UPDATE, "Update"), &planet, 0).await;
            p.msgs.push(planet_name_msg(&planet, &name));
        }
        "object_set_rights" => {
            let object = text(args, &["object", "object_id"]);
            let player = text(args, &["player", "player_id"]);
            let perms = permissions_arg(args)?;
            if ObjectId::parse(&object).is_err() {
                return Err(format!("'{object}' is not an object id"));
            }
            if !is_kind(&player, ObjectKind::Player) {
                return Err(format!("'{player}' is not a player id"));
            }
            player_record(client, &player).await?;
            let current = client.permission_value(&object, &player).await.map_err(|e| format!("could not read {player}'s rights on {object}: {e}"))?;
            p.title = "Set rights".into();
            p.verb = "SET".into();
            p.about = object.clone();
            if current == perms {
                p.no("it is so already");
            }
            p.row("ON", object.clone());
            p.row("PLAYER", named(&player));
            p.row("NOW", rights_words(current));
            p.row_t("AFTER", rights_words(perms), if perms & !current != 0 { "warning" } else { "" });
            if perms & bits::ADMIN != 0 && current & bits::ADMIN == 0 {
                p.warnings.push("an admin can give these rights to others".into());
            }
            p.signer = who(client, &mut p, need(bits::ADMIN | perms | current, "Admin"), &object, bits::ADMIN).await;
            p.msgs.push(object_set_msg(&object, &player, perms));
        }
        "object_grant_rights" => {
            // R3: PermissionGrantOnObject ORs the bits in; SetOnObject would replace them.
            let object = text(args, &["object", "object_id"]);
            let player = text(args, &["player", "player_id"]);
            let perms = permissions_arg(args)?;
            if ObjectId::parse(&object).is_err() {
                return Err(format!("'{object}' is not an object id"));
            }
            if !is_kind(&player, ObjectKind::Player) {
                return Err(format!("'{player}' is not a player id"));
            }
            player_record(client, &player).await?;
            let current = client.permission_value(&object, &player).await.map_err(|e| format!("could not read {player}'s rights on {object}: {e}"))?;
            p.title = "Grant rights".into();
            p.verb = "GRANT".into();
            p.about = object.clone();
            if perms == 0 {
                p.no("name at least one right to grant");
            } else if current & perms == perms {
                p.no("it is so already");
            }
            p.row("ON", object.clone());
            p.row("PLAYER", named(&player));
            p.row("NOW", rights_words(current));
            p.row_t("AFTER", rights_words(current | perms), "warning");
            if perms & bits::ADMIN != 0 && current & bits::ADMIN == 0 {
                p.warnings.push("an admin can give these rights to others".into());
            }
            p.signer = who(client, &mut p, need(bits::ADMIN | perms, "Admin"), &object, bits::ADMIN).await;
            p.msgs.push(object_grant_msg(&object, &player, perms));
        }
        "object_rights_change" => {
            // A2: one act that gives some rights and takes others, keeping every
            // other bit held: PermissionSetOnObject of (current | give) & !take,
            // read fresh. The signer holds Admin and BOTH the new and the old bits.
            let object = text(args, &["object", "object_id"]);
            let player = text(args, &["player", "player_id"]);
            let (give, take) = (bits_arg(args, "give")?, bits_arg(args, "take")?);
            if ObjectId::parse(&object).is_err() {
                return Err(format!("'{object}' is not an object id"));
            }
            if !is_kind(&player, ObjectKind::Player) {
                return Err(format!("'{player}' is not a player id"));
            }
            player_record(client, &player).await?;
            let current = client.permission_value(&object, &player).await.map_err(|e| format!("could not read {player}'s rights on {object}: {e}"))?;
            p.title = "Save rights".into();
            p.verb = "SAVE".into();
            p.about = object.clone();
            let after = match rights_changed(current, give, take) {
                Some(a) => a,
                None => {
                    p.no("a right cannot be given and taken at once");
                    current
                }
            };
            if give == 0 && take == 0 {
                p.no("name a right to give or take");
            } else if after == current {
                p.no("it is so already");
            }
            p.row("ON", object.clone());
            p.row("PLAYER", named(&player));
            if give != 0 {
                p.row("GIVES", rights_words(give));
            }
            if take != 0 {
                p.row_t("TAKES", rights_words(take), "warning");
            }
            p.row("NOW", rights_words(current));
            p.row("AFTER", rights_words(after));
            if give & bits::ADMIN != 0 && current & bits::ADMIN == 0 {
                p.warnings.push("an admin can give these rights to others".into());
            }
            p.signer = who(client, &mut p, need(bits::ADMIN | after | current, "Admin"), &object, bits::ADMIN).await;
            p.msgs.push(object_set_msg(&object, &player, after));
        }
        "address_grant" | "address_revoke_rights" | "address_set_rights" => {
            let address = text(args, &["address"]);
            valid_address(&address)?;
            let perms = permissions_arg(args)?;
            let (player, current, _) = address_row(client, &address).await?;
            if player.is_empty() {
                return Err(format!("{address} belongs to no player"));
            }
            let v = player_record(client, &player).await?;
            let primary = field(&v, "/Player/primaryAddress");
            let after = rights_after(act, current, perms);
            p.title = "Address rights".into();
            p.verb = match act {
                "address_grant" => "GRANT",
                "address_revoke_rights" => "REVOKE",
                _ => "SET",
            }
            .into();
            p.about = player.clone();
            if act == "address_grant" && perms == 0 {
                p.no("name at least one right to grant");
            }
            if after == current {
                p.no("it is so already");
            }
            if act != "address_grant" && strips_primary(&address, &primary, after) {
                p.no("the primary address keeps every right");
            }
            p.row("ADDRESS", address.clone());
            p.row("PLAYER", named(&player));
            p.row("NOW", rights_words(current));
            p.row_t("AFTER", rights_words(after), if after & !current != 0 { "warning" } else { "" });
            let bits_needed = if act == "address_set_rights" { perms | current } else { perms };
            p.signer = who(client, &mut p, need(bits_needed.max(1), "Admin"), &player, bits_needed).await;
            p.msgs.push(address_rights_msg(act, &address, perms));
        }
        "address_revoke" => {
            let address = text(args, &["address"]);
            valid_address(&address)?;
            let (player, current, _) = address_row(client, &address).await?;
            if player.is_empty() {
                return Err(format!("{address} belongs to no player"));
            }
            let v = player_record(client, &player).await?;
            p.title = "Remove an address".into();
            p.verb = "REMOVE".into();
            p.tone = "destructive";
            p.about = player.clone();
            if field(&v, "/Player/primaryAddress") == address {
                p.no("the primary address cannot be removed: make another address primary first");
            }
            p.row("ADDRESS", address.clone());
            p.row("PLAYER", named(&player));
            p.row("RIGHTS", rights_words(current));
            if let Ok(coins) = client.bank_balances(&address).await {
                let ualpha: f64 = coins.iter().filter(|c| c["denom"] == "ualpha").filter_map(|c| c["amount"].as_str()?.parse::<f64>().ok()).sum();
                if ualpha > 0.0 {
                    p.row("ALPHA TO THE VAULT", crate::mcp::tools::format::format_alpha(ualpha));
                }
            }
            p.row_t("THE ADDRESS", "REMOVED", "destructive");
            p.signer = who(client, &mut p, need(bits::DELETE, "Delete"), &player, bits::DELETE).await;
            if p.signer.as_ref().is_some_and(|s| s.held.address == address) {
                p.no("this install signs with that address: remove it from another device");
            }
            p.msgs.push(address_revoke_msg(&address));
        }
        "primary_address" => {
            let address = text(args, &["address"]);
            valid_address(&address)?;
            let (player, current, _) = address_row(client, &address).await?;
            if player.is_empty() {
                return Err(format!("{address} belongs to no player: register it first"));
            }
            let v = player_record(client, &player).await?;
            let was = field(&v, "/Player/primaryAddress");
            p.title = "Primary address".into();
            p.verb = "MAKE PRIMARY".into();
            p.tone = "warning";
            p.about = player.clone();
            if was == address {
                p.no("it is so already");
            }
            p.row("PLAYER", named(&player));
            p.row("FROM", was);
            p.row("TO", address.clone());
            p.row_t("ITS RIGHTS", format!("{} → all", rights_words(current)), "warning");
            p.signer = who(client, &mut p, need(PERM_ALL, "every right"), &player, PERM_ALL).await;
            p.msgs.push(primary_msg(&address));
        }
        "address_register" => {
            let code = text(args, &["code"]);
            let activation = text(args, &["activation_id", "activationId"]);
            if code.is_empty() || activation.is_empty() {
                return Err("the device's code and activation id are required".into());
            }
            let manage = args.get("manage").and_then(Value::as_bool).unwrap_or(false);
            let assets = args.get("assets").and_then(Value::as_bool).unwrap_or(false);
            let perms = device_permissions(manage, assets);
            let row = pending_row(client, &code, &activation).await?.ok_or("no device is waiting on that code")?;
            let player = field(&row, "/player_id");
            let address = field(&row, "/address");
            let pubkey = field(&row, "/pubkey");
            let signature = field(&row, "/signature");
            p.title = "Add a device".into();
            p.verb = "APPROVE".into();
            p.tone = "warning";
            p.about = player.clone();
            p.pairing = Some((code.clone(), activation.clone()));
            if player != primary_id() {
                p.no(format!("the device asks to join {}, not your player", named(&player)));
            }
            valid_address(&address)?;
            let (owner, _, nonce) = address_row(client, &address).await?;
            if !owner.is_empty() {
                p.no(format!("{address} already belongs to {}", named(&owner)));
            }
            let want_nonce = whole(&row, "proof_nonce");
            if want_nonce != Some(nonce) {
                p.no("the device's consent is for an older nonce: ask it for a new code");
            }
            let chain = chain_id(client).await?;
            let row_chain = field(&row, "/proof_chain_id");
            if !row_chain.is_empty() && row_chain != chain {
                p.no(format!("the device signed for chain {row_chain}, not {chain}"));
            }
            if let Err(e) = verify_register_proof(&chain, &player, &address, nonce, &pubkey, &signature) {
                p.no(e);
            }
            p.row("DEVICE", address.clone());
            p.row("PLAYER", named(&player));
            p.row_t("MANAGE DEVICES", if manage { "YES" } else { "NO" }, if manage { "warning" } else { "" });
            p.row_t("SEND ASSETS", if assets { "YES" } else { "NO" }, if assets { "warning" } else { "" });
            p.signer = who(client, &mut p, need(perms, "the rights it hands over"), &player, perms).await;
            if let Some(s) = &p.signer {
                if s.index() != 0 {
                    p.no("a device is approved by this install's own key");
                }
            }
            p.msgs.push(register_msg(&player, &address, &pubkey, &signature, perms));
        }
        "guild_confiscate" => {
            let guild = text(args, &["guild", "guild_id"]);
            if !is_kind(&guild, ObjectKind::Guild) {
                return Err(format!("'{guild}' is not a guild id"));
            }
            let from = text(args, &["from", "address"]);
            let amount = whole(args, "amount").filter(|a| *a > 0).ok_or("amount is a whole number of the token's base units, above 0")?;
            let address = if ObjectId::parse(&from).is_ok_and(|o| matches!(o.kind, ObjectKind::Player | ObjectKind::Guild)) {
                client.vault(&from).await.map_err(|e| format!("could not read {from}'s vault: {e}"))?.0
            } else {
                valid_address(&from)?;
                from.clone()
            };
            let denom = format!("uguild.{guild}");
            let held: u64 = client
                .bank_balances(&address)
                .await
                .map_err(|e| format!("could not read {address}'s balance: {e}"))?
                .iter()
                .filter(|c| c["denom"].as_str() == Some(denom.as_str()))
                .filter_map(|c| c["amount"].as_str()?.parse::<u64>().ok())
                .sum();
            p.title = "Seize tokens".into();
            p.verb = "SEIZE".into();
            p.tone = "destructive";
            p.about = guild.clone();
            if amount > held {
                p.no(format!("{from} holds {held} of {denom}, less than {amount}"));
            }
            p.row("GUILD", guild_named(&guild));
            p.row("FROM", if from == address { address.clone() } else { format!("{} · {address}", named(&from)) });
            p.row("HOLDS", format!("{held} {denom}"));
            p.row_t("BURNED", format!("{amount} {denom}"), "destructive");
            p.signer = who(client, &mut p, need(bits::GUILD_TOKEN_BURN, "Burn"), &guild, bits::GUILD_TOKEN_BURN).await;
            p.msgs.push(confiscate_msg(&guild, &address, amount));
        }
        "station_connect" => {
            let station = text(args, &["station", "substation_id"]);
            let player = player_arg(args);
            let v = player_record(client, &player).await?;
            p.title = "Connect to a station".into();
            p.verb = "CONNECT".into();
            p.about = station.clone();
            if let Some(s) = open_station(client, &mut p, &station).await {
                if crate::mcp::tools::board_pages::substation_deletion_pending(&s) {
                    p.no(format!("{station} is closing and takes no more players"));
                }
            }
            let was = field(&v, "/Player/substationId");
            if was == station {
                p.no("it is so already");
            }
            p.row("PLAYER", named(&player));
            p.row("FROM", if was.is_empty() { "NONE".to_string() } else { was });
            p.row("TO", station.clone());
            let on_player = who(client, &mut p, need(bits::SUBSTATION_CONNECTION, "Connect"), &player, bits::SUBSTATION_CONNECTION).await;
            let on_station = who(client, &mut p, need(bits::SUBSTATION_CONNECTION, "Connect"), &station, 0).await;
            if let (Some(a), Some(b)) = (&on_player, &on_station) {
                if a.index() != b.index() {
                    p.no(format!("connecting needs Connect on both: {} holds it on the player, {} on the station", a.held.name, b.held.name));
                }
            }
            p.signer = on_player;
            p.msgs.push(station_connect_msg(&station, &player));
        }
        "station_disconnect" => {
            let player = player_arg(args);
            let v = player_record(client, &player).await?;
            let station = field(&v, "/Player/substationId");
            p.title = "Disconnect from a station".into();
            p.verb = "DISCONNECT".into();
            p.tone = "warning";
            p.about = player.clone();
            if station.is_empty() {
                p.no(format!("{player} is on no station"));
            }
            p.row("PLAYER", named(&player));
            p.row("FROM", if station.is_empty() { "NONE".to_string() } else { station.clone() });
            p.row_t("POWER", "ITS STATION SHARE ENDS", "warning");
            // The player's own Connect right, else the station's.
            let mut probe = Plan::default();
            let found = who(client, &mut probe, need(bits::SUBSTATION_CONNECTION, "Connect"), &player, bits::SUBSTATION_CONNECTION).await;
            let mine = found.filter(|_| probe.problems.is_empty());
            p.signer = match mine {
                Some(s) => Some(s),
                None if !station.is_empty() => who(client, &mut p, need(bits::SUBSTATION_CONNECTION, "Connect"), &station, bits::SUBSTATION_CONNECTION).await,
                None => None,
            };
            if p.signer.is_none() && p.problems.is_empty() {
                p.problems.extend(probe.problems);
            }
            p.msgs.push(station_disconnect_msg(&player));
        }
        "member_remove" => {
            // Z: MsgGuildMembershipKick, then in the same transaction a
            // PermissionRevokeOnObject for each object of the guild's (the guild,
            // its stations) on which the member holds rights by name that the
            // remover may take. What it may not take stays theirs and is said.
            let guild = text(args, &["guild", "guild_id"]);
            let player = text(args, &["player", "player_id"]);
            if !is_kind(&guild, ObjectKind::Guild) {
                return Err(format!("'{guild}' is not a guild id (they look like 0-12)"));
            }
            if !is_kind(&player, ObjectKind::Player) {
                return Err(format!("'{player}' is not a player id"));
            }
            let g = client.query_entity("guild", &guild).await.map_err(|e| format!("could not read {guild}: {e}"))?;
            if g.pointer("/Guild/id").and_then(Value::as_str) != Some(guild.as_str()) {
                return Err(format!("no guild {guild} on chain"));
            }
            let owner = field(&g, "/Guild/owner");
            let target = player_record(client, &player).await?;
            let target_guild = field(&target, "/Player/guildId");
            let target_rank = Some(num(&target, "/Player/guildRank")).filter(|r| *r > 0);
            p.title = "Remove from the guild".into();
            p.verb = "REMOVE".into();
            p.tone = "destructive";
            p.about = player.clone();
            p.row("WHO", match target_rank { Some(r) => format!("{} · rank {r}", named(&player)), None => named(&player) });
            p.row("FROM", guild_named(&guild));
            p.signer = who(client, &mut p, need(bits::GUILD_MEMBERSHIP, "Admit and remove"), &guild, bits::GUILD_MEMBERSHIP).await;
            // A member's fallback (a join policy) never kicks: the keeper asks for the right itself.
            if p.signer.as_ref().is_some_and(|s| matches!(s.via, signer::Via::Member { .. })) {
                p.signer = None;
                p.no(format!("removing needs Admit and remove on {guild}"));
            }
            let (signer_id, signer_address, signer_owns_guild) = match &p.signer {
                Some(s) => (s.player_id().to_string(), s.held.address.clone(), s.player_id() == owner),
                None => (String::new(), String::new(), false),
            };
            if let Some(words) = p.signer.as_ref().map(|s| s.words()) {
                let (sg, sr) = signer::guild_rank_of(client, &signer_id).await;
                if let Some(why) = kick_refusal(&guild, &player, &target_guild, &owner, &signer_id, &sg, sr, target_rank) {
                    p.no(why);
                }
                if sg == guild {
                    p.row("YOUR RANK", match (sr, target_rank) {
                        (Some(m), Some(t)) if m < t => format!("rank {m} · above theirs"),
                        (Some(m), _) => format!("rank {m}"),
                        _ => "—".into(),
                    });
                }
                p.row("BY YOUR RIGHT", words);
            } else if let Some(why) = kick_refusal(&guild, &player, &target_guild, &owner, "", "", None, target_rank) {
                p.no(why);
            }
            p.msgs.push(kick_msg(&guild, &player));
            // What they hold by name: their grants, the guild and its stations only.
            let (grants, cut) = client.permissions_by_player(&player, 20).await.map_err(|e| format!("could not read {player}'s rights: {e}"))?;
            let mut stations: Vec<String> = Vec::new();
            for (o, b) in &grants {
                if *b != 0 && is_kind(o, ObjectKind::Substation) && !stations.contains(o) {
                    if let Ok(v) = client.query_entity("substation", o).await {
                        if field(&v, "/Substation/owner") == guild {
                            stations.push(o.clone());
                        }
                    }
                }
            }
            let mut objects = remove_objects(&grants, &guild, &stations);
            if cut {
                p.warnings.push(format!("{player} holds rights on more objects than were read: some may stay theirs"));
            }
            if objects.len() > MAX_REMOVE_OBJECTS + 1 {
                p.warnings.push(format!("rights on {} of the guild's stations: the rest are taken back from Access", MAX_REMOVE_OBJECTS));
                objects.truncate(MAX_REMOVE_OBJECTS + 1);
            }
            let key_bits = if signer_address.is_empty() || objects.is_empty() {
                0
            } else {
                match client.address_record(&signer_address).await {
                    Ok((_, b)) => b,
                    Err(e) => {
                        p.no(format!("could not read the signing key's rights: {e}"));
                        0
                    }
                }
            };
            let (mut taken, mut kept) = (Vec::new(), Vec::new());
            let mut count = 0u32;
            for (object, held) in &objects {
                let direct = if signer_id.is_empty() || signer_owns_guild {
                    0
                } else {
                    client.permission_value(object, &signer_id).await.unwrap_or(0)
                };
                let take = if signer_id.is_empty() { 0 } else { takeable(*held, signer_owns_guild, direct, key_bits) };
                let keep = held & !take;
                let on = if object == &guild { guild_named(&guild) } else { named(object) };
                if take != 0 {
                    count += take.count_ones();
                    p.row_t("TAKES BACK", format!("{on}: {}", rights_words(take)), "warning");
                    p.msgs.push(object_revoke_msg(object, &player, take));
                    taken.push(json!({ "object": object, "name": on, "bits": take.to_string(), "words": rights_words(take) }));
                }
                if keep != 0 {
                    p.row_t("KEEPS", format!("{on}: {}", rights_words(keep)), "warning");
                    kept.push(json!({ "object": object, "name": on, "bits": keep.to_string(), "words": rights_words(keep) }));
                }
            }
            p.row("CHARGE", "none");
            p.extra.insert("guild".into(), json!(guild));
            p.extra.insert("player".into(), json!(player));
            p.extra.insert("taken".into(), json!(taken));
            p.extra.insert("kept".into(), json!(kept));
            p.extra.insert("rights_taken".into(), json!(count));
        }
        other => return Err(format!("'{other}' is not an act here (one of: {})", ACTS.join(", "))),
    }
    if p.signer.is_none() && p.problems.is_empty() {
        p.no("nobody you hold can sign this");
    }
    Ok(p)
}

/// Pure: what a signature commits to: the messages in order and who signs.
fn review_key(act: &str, p: &Plan) -> String {
    let who = p.signer.as_ref().map(|s| json!([s.player_id(), s.index()])).unwrap_or(Value::Null);
    let said: Vec<Value> = p.msgs.iter().map(|(t, v)| json!([t, v])).collect();
    hex::encode(Sha256::digest(json!([act, said, who]).to_string().as_bytes()))
}

fn answer(act: &str, p: &Plan) -> Value {
    let mut v = json!({
        "ok": p.problems.is_empty() && !p.msgs.is_empty() && p.signer.is_some(),
        "act": act,
        "title": p.title,
        "verb": p.verb,
        "tone": p.tone,
        "rows": p.rows,
        "problems": p.problems,
        "warnings": p.warnings,
        "signs_as": p.signer.as_ref().map(|s| s.json()),
        "messages": p.msgs.iter().map(|(t, v)| json!({ "type_url": t, "payload": v })).collect::<Vec<_>>(),
        "review_key": review_key(act, p),
    });
    // Z: an act's own fields, never over the common ones.
    if let Some(o) = v.as_object_mut() {
        for (k, x) in &p.extra {
            o.entry(k.clone()).or_insert_with(|| x.clone());
        }
    }
    v
}

/// Check an act without signing: who signs, the rows a ticket shows, why not.
pub async fn preview(act: &str, args: &Value) -> Result<Value, String> {
    let client = CosmosClient::new();
    let p = plan(&client, act.trim(), args).await?;
    Ok(answer(act.trim(), &p))
}

/// Sign a reviewed act: plan again, refuse if what would be signed differs,
/// then one transaction (all its messages or none).
pub async fn execute(app: &tauri::AppHandle, act: &str, args: &Value, reviewed: &str) -> Result<Value, String> {
    let act = act.trim();
    let _one = SIGNING.lock().await;
    let client = CosmosClient::new();
    let p = plan(&client, act, args).await?;
    if !p.problems.is_empty() || p.msgs.is_empty() {
        return Err(format!("refused: {}", p.problems.join("; ")));
    }
    if review_key(act, &p) != reviewed {
        return Err("What this would sign has changed. Review it again.".into());
    }
    let s = p.signer.clone().ok_or("nobody you hold can sign this")?;
    // The webapp's order: the guild records the chosen rights against the
    // pending device, then the registration is signed (activateDevice).
    if let (Some((code, activation)), Some((_, payload))) = (&p.pairing, p.msgs.first()) {
        let body = json!({ "code": code, "activation_id": activation, "address": payload["address"], "permissions": payload["permissions"] });
        client.guild.send_authed(reqwest::Method::PUT, "/api/player-address/pending/permissions", Some(&body)).await?;
    }
    let msgs: Vec<(String, Value)> = p.msgs.iter().map(|(t, v)| (t.to_string(), v.clone())).collect();
    let words = format!("{} {}", p.verb.to_lowercase(), p.about);
    let about = crate::mcp::feed::Ref::of_id(&p.about);
    let run = async { crate::mcp::tx_retry::sign_once_coded_many(app, s.index(), msgs, format!("act:{act}")).await.map_err(|(e, _)| e) };
    let tx = crate::mcp::feed::reported(&p.title, crate::mcp::feed::Severity::Notice, run, |_| {
        let l = crate::mcp::feed::FeedLine::acting(words.clone()).sev(crate::mcp::feed::Severity::Notice).naming_ids();
        match about {
            Some(r) => l.about(r),
            None => l,
        }
    })
    .await?;
    crate::mcp::infra::invalidate_all();
    if act.starts_with("station_") {
        crate::mcp::energy_card::invalidate();
    }
    let hash = tx.get("transactionHash").or_else(|| tx.get("txhash")).and_then(Value::as_str).unwrap_or("").to_string();
    // Pairing: once the registration has run, the code is spent; ending it
    // tells the waiting device (the webapp's cleanup, idempotent).
    if let Some((code, activation)) = &p.pairing {
        if crate::mcp::contribution::executed(&tx).await.is_ok() {
            let _ = delete_code(&client, code, activation).await;
        }
    }
    Ok(json!({ "ok": true, "act": act, "tx": hash, "signed_as": s.json() }))
}

// ── Devices: the pairing reads and the address list ─────────────────────────

fn esc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// The device waiting on `code`, as the guild holds it (or none yet).
async fn pending_row(client: &CosmosClient, code: &str, activation: &str) -> Result<Option<Value>, String> {
    let env = client
        .guild
        .send_authed(reqwest::Method::GET, &format!("/api/player-address/code/{}?activation_id={}", esc(code), esc(activation)), None)
        .await?;
    Ok(env.get("data").cloned().filter(|d| d.is_object()).filter(|d| d.get("activation_id").and_then(Value::as_str).map_or(true, |a| a == activation)))
}

async fn delete_code(client: &CosmosClient, code: &str, activation: &str) -> Result<Value, String> {
    client
        .guild
        .send_authed(reqwest::Method::DELETE, &format!("/api/player-address/activation-code/{}?activation_id={}", esc(code), esc(activation)), None)
        .await
}

/// A code a new device types to join this player (the logged-in side of
/// `AccountNewDeviceCode`).
pub async fn code_create() -> Result<Value, String> {
    let guild = crate::guild_config::get_active_guild_config().map(|c| c.guild_id).filter(|g| !g.is_empty()).ok_or("no active guild")?;
    let (_, address) = crate::mcp::native_signer::device_key()?;
    let client = CosmosClient::new();
    let env = client
        .guild
        .send_authed(reqwest::Method::POST, "/api/player-address/activation-code", Some(&json!({ "logged_in_address": address, "guild_id": guild })))
        .await?;
    let data = env.get("data").cloned().unwrap_or(Value::Null);
    if data.get("code").is_none() {
        return Err("the guild made no code".into());
    }
    Ok(json!({ "ok": true, "code": data["code"], "activation_id": data["activation_id"], "data": data }))
}

/// The device waiting on a code: who it says it is, and whether its consent
/// would pass (`address_register` plans the same checks again to sign).
pub async fn pending(code: &str, activation: &str) -> Result<Value, String> {
    let client = CosmosClient::new();
    match pending_row(&client, code, activation).await? {
        None => Ok(json!({ "ok": true, "waiting": true })),
        Some(row) => {
            let mine = field(&row, "/player_id") == primary_id();
            Ok(json!({ "ok": true, "waiting": false, "mine": mine, "address": row["address"], "player_id": row["player_id"], "device": row }))
        }
    }
}

/// Deny (or withdraw) a code: the waiting device sees its request end.
pub async fn code_deny(code: &str, activation: &str) -> Result<Value, String> {
    let client = CosmosClient::new();
    delete_code(&client, code, activation).await?;
    Ok(json!({ "ok": true }))
}

/// A player's addresses: each one's rights, which is primary, which this
/// install signs with.
pub async fn devices(player: Option<String>) -> Result<Value, String> {
    let player = match player.as_deref().map(str::trim) {
        None | Some("") | Some("primary") => primary_id(),
        Some(p) => p.to_string(),
    };
    if !is_kind(&player, ObjectKind::Player) {
        return Err(format!("'{player}' is not a player id"));
    }
    let client = CosmosClient::new();
    let v = player_record(&client, &player).await?;
    let primary = field(&v, "/Player/primaryAddress");
    let rows = client.lcd_rows(&format!("/structs/address_by_player/{player}"), "address").await?;
    let mine: Vec<String> = signer::held().into_iter().map(|h| h.address).filter(|a| !a.is_empty()).collect();
    // R2: the guild's own record of each address (label, last used); absent when it cannot be read.
    let meta = crate::mcp::r2_reads::device_meta(&player).await;
    // G2: each reading is recorded; every address gets its 14-day activity strip.
    let addrs: Vec<String> = rows.iter().filter_map(|r| r.get("address").and_then(Value::as_str).map(String::from)).collect();
    let activity = crate::mcp::device_activity::record_and_strips(&player, meta.as_ref().unwrap_or(&Default::default()), &addrs);
    let list: Vec<Value> = rows
        .iter()
        .map(|r| {
            let a = r.get("address").and_then(Value::as_str).unwrap_or("").to_string();
            let perms = num(r, "/permissions");
            let (label, last) = meta.as_ref().ok().and_then(|m| m.get(&a).copied()).unwrap_or((None, None));
            json!({ "address": a, "permissions": perms.to_string(), "rights": rights_words(perms), "primary": a == primary, "this_install": mine.contains(&a), "label": label, "last_used_ms": last, "activity": activity.get(&a) })
        })
        .collect();
    Ok(json!({ "ok": true, "player": player, "primary": primary, "addresses": list, "meta_error": meta.err() }))
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn mcp_chain_act_preview(act: String, args: Option<Value>) -> Result<Value, String> {
    preview(&act, &args.unwrap_or(Value::Null)).await
}

#[tauri::command]
pub async fn mcp_chain_act_sign(app: tauri::AppHandle, window: tauri::WebviewWindow, act: String, args: Option<Value>, reviewed: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let label = window.label().to_string();
    let args = args.unwrap_or(Value::Null);
    crate::mcp::feed::as_window(&label, execute(&app, &act, &args, &reviewed)).await
}

#[tauri::command]
pub async fn mcp_devices(player: Option<String>) -> Result<Value, String> {
    devices(player).await
}

#[tauri::command]
pub async fn mcp_device_code_create(window: tauri::WebviewWindow) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    code_create().await
}

#[tauri::command]
pub async fn mcp_device_pending(window: tauri::WebviewWindow, code: String, activation_id: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    pending(code.trim(), activation_id.trim()).await
}

#[tauri::command]
pub async fn mcp_device_code_deny(window: tauri::WebviewWindow, code: String, activation_id: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    code_deny(code.trim(), activation_id.trim()).await
}

// ── The map window's fleet acts (players.rs `struct_act_impl`) ──────────────

/// `(owner, where it is, home planet)` of a fleet, read from the chain: home
/// is the owner's own planet (`Player.planetId`, which a fleet move never
/// changes on chain; `FleetCache.SetLocationToPlanet`).
pub async fn fleet_home(client: &CosmosClient, fleet_id: &str) -> Result<(String, String, String), String> {
    if !is_kind(fleet_id, ObjectKind::Fleet) {
        return Err(format!("'{fleet_id}' is not a fleet id (they look like 9-12)"));
    }
    let f = lcd(client, &format!("/structs/fleet/{fleet_id}")).await.map_err(|e| format!("could not read {fleet_id}: {e}"))?;
    let owner = field(&f, "/Fleet/owner");
    let at = field(&f, "/Fleet/locationId");
    if owner.is_empty() {
        return Err(format!("no fleet {fleet_id} on chain"));
    }
    let p = player_record(client, &owner).await?;
    let home = field(&p, "/Player/planetId");
    Ok((owner, at, home))
}

/// Pure: the destination of a fleet sent home, or why not.
pub fn home_destination(at: &str, home: &str) -> Result<String, String> {
    if home.is_empty() {
        return Err("this fleet's owner has no planet to come home to".into());
    }
    if at == home {
        return Err("the fleet is home already".into());
    }
    Ok(home.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::chain_codec;
    use prost_reflect::{DynamicMessage, Value as PV};

    fn decode(type_url: &str, bytes: &[u8]) -> DynamicMessage {
        DynamicMessage::decode(chain_codec::descriptor(type_url).unwrap(), bytes).unwrap()
    }

    fn s(m: &DynamicMessage, f: &str) -> String {
        m.get_field_by_name(f).unwrap().as_str().unwrap().to_string()
    }

    fn u(m: &DynamicMessage, f: &str) -> u64 {
        m.get_field_by_name(f).unwrap().as_u64().unwrap()
    }

    const ME: &str = "structs1qpzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf";

    #[test]
    fn every_new_message_encodes_from_the_chain_descriptor() {
        let cases = vec![
            trash_msg("5-12"),
            power_off_msg(&["5-1".into(), "5-2".into()]),
            player_pfp_msg("1-194", "https://x.test/a.png"),
            player_name_msg("1-194", "Vesk"),
            planet_name_msg("2-223", "Oymop Major"),
            object_set_msg("4-12", "1-61", 1025),
            object_grant_msg("10-7", "1-61", bits::PROVIDER_OPEN),
            address_rights_msg("address_grant", ME, 16),
            address_rights_msg("address_revoke_rights", ME, 16),
            address_rights_msg("address_set_rights", ME, 16),
            address_revoke_msg(ME),
            primary_msg(ME),
            register_msg("1-194", ME, "02ab", "cd", 7),
            confiscate_msg("0-1", ME, 500),
            station_connect_msg("4-12", "1-194"),
            station_disconnect_msg("1-194"),
            station_pfp_msg("4-12", "ipfs://bafy"),
        ];
        for (t, v) in cases {
            let bytes = chain_codec::encode(t, &v, ME).unwrap_or_else(|e| panic!("{t}: {e}"));
            let m = decode(t, &bytes);
            assert_eq!(s(&m, "creator"), ME, "{t}");
        }
    }

    #[test]
    fn fields_land_where_the_chain_reads_them() {
        let (t, v) = power_off_msg(&["5-1".into(), "5-2".into()]);
        let m = decode(t, &chain_codec::encode(t, &v, ME).unwrap());
        let field = m.get_field_by_name("structId").unwrap();
        let ids: Vec<String> = match &*field {
            PV::List(l) => l.iter().map(|x| x.as_str().unwrap().to_string()).collect(),
            other => panic!("{other:?}"),
        };
        assert_eq!(ids, vec!["5-1", "5-2"]);

        let (t, v) = register_msg("1-194", ME, "02ab", "cd", device_permissions(true, false));
        let m = decode(t, &chain_codec::encode(t, &v, ME).unwrap());
        assert_eq!(s(&m, "playerId"), "1-194");
        assert_eq!(s(&m, "proofPubKey"), "02ab");
        assert_eq!(u(&m, "permissions"), device_permissions(true, false));

        let (t, v) = confiscate_msg("0-7", ME, 500);
        let m = decode(t, &chain_codec::encode(t, &v, ME).unwrap());
        assert_eq!((s(&m, "guildId"), s(&m, "address"), u(&m, "amountToken")), ("0-7".into(), ME.into(), 500));

        let (t, v) = object_set_msg("4-12", "1-61", 1025);
        let m = decode(t, &chain_codec::encode(t, &v, ME).unwrap());
        assert_eq!((s(&m, "objectId"), s(&m, "playerId"), u(&m, "permissions")), ("4-12".into(), "1-61".into(), 1025));

        let (t, v) = primary_msg(ME);
        assert_eq!(s(&decode(t, &chain_codec::encode(t, &v, ME).unwrap()), "primaryAddress"), ME);
    }

    #[test]
    fn a_batch_is_one_to_sixty_five_distinct_structs() {
        assert!(batch_ids(&json!({ "struct_ids": [] })).is_err());
        assert!(batch_ids(&json!({ "struct_ids": ["5-1", "5-1"] })).unwrap_err().contains("twice"));
        assert!(batch_ids(&json!({ "struct_ids": ["9-1"] })).unwrap_err().contains("not a struct"));
        let many: Vec<String> = (1..=66).map(|i| format!("5-{i}")).collect();
        assert!(batch_ids(&json!({ "struct_ids": many })).unwrap_err().contains("65"));
        assert_eq!(batch_ids(&json!({ "struct_ids": ["5-1", "5-10"] })).unwrap(), vec!["5-1", "5-10"]);
    }

    #[test]
    fn portraits_follow_validate_pfp() {
        for ok in ["", "avatars/7.png", "https://cdn.test/a.png", "ipfs://bafy123", "ar:abc", "HTTP://h.test"] {
            assert!(valid_pfp(ok).is_ok(), "{ok}");
        }
        for bad in ["javascript:alert(1)", "https://", "a b", "x\"y", "ipfs:", "a\u{200B}b", "<img>", &"a".repeat(257)] {
            assert!(valid_pfp(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn names_follow_the_chain_rules() {
        assert!(valid_player_name("Vesk_2").is_ok());
        assert!(valid_player_name("ab").is_err());
        assert!(valid_player_name("has space").is_err());
        assert!(valid_player_name("1-195").is_err(), "an id-like name");
        assert!(valid_planet_name("Oymop Major").is_ok());
        assert!(valid_planet_name("Kell's Rest").is_ok());
        assert!(valid_planet_name(" lead").is_err());
        assert!(valid_planet_name("two  spaces").is_err());
        assert!(valid_planet_name(&"a".repeat(26)).is_err());
    }

    #[test]
    fn device_rights_are_the_webapps_defaults_with_two_choices() {
        let none = device_permissions(false, false);
        assert_eq!(none & (MANAGE_DEVICES | ASSETS_ALL), 0);
        assert_ne!(none & bits::PLAY, 0);
        assert_eq!(device_permissions(true, true) & (MANAGE_DEVICES | ASSETS_ALL), MANAGE_DEVICES | ASSETS_ALL);
        assert_eq!(device_permissions(false, true) & MANAGE_DEVICES, 0);
        assert!(device_permissions(true, true) <= PERM_ALL);
    }

    #[test]
    fn the_primary_keeps_every_right() {
        assert!(strips_primary(ME, ME, PERM_ALL & !bits::DELETE));
        assert!(!strips_primary(ME, ME, PERM_ALL));
        assert!(!strips_primary(ME, "structs1other", 0));
        assert_eq!(rights_after("address_grant", 1, 16), 17);
        assert_eq!(rights_after("address_revoke_rights", 17, 16), 1);
        assert_eq!(rights_after("address_set_rights", 17, 2), 2);
    }

    #[test]
    fn rights_read_as_words() {
        assert_eq!(rights_words(0), "none");
        assert_eq!(rights_words(PERM_ALL), "all");
        assert_eq!(rights_words(bits::PLAY | bits::UPDATE), "play · update");
        assert!(permissions_arg(&json!({ "permissions": "17" })).is_ok());
        assert!(permissions_arg(&json!({ "permissions": PERM_ALL + 1 })).is_err());
    }

    #[test]
    fn addresses_are_structs_bech32() {
        let key = cosmrs::crypto::secp256k1::SigningKey::from_slice(&[5u8; 32]).unwrap();
        assert!(valid_address(&key.public_key().account_id("structs").unwrap().to_string()).is_ok());
        assert!(valid_address(&key.public_key().account_id("cosmos").unwrap().to_string()).unwrap_err().contains("cosmos"));
        assert!(valid_address(ME).is_err(), "a bad checksum");
        assert!(valid_address("1-194").is_err());
    }

    #[test]
    fn a_device_consent_verifies_only_for_its_player_chain_and_nonce() {
        use cosmrs::crypto::secp256k1::SigningKey;
        let key = SigningKey::from_slice(&[9u8; 32]).unwrap();
        let address = key.public_key().account_id("structs").unwrap().to_string();
        let pubkey = hex::encode(key.public_key().to_bytes());
        let input = register_proof_input("structstestnet-111", "1-194", &address, 3);
        assert_eq!(input, format!("CHAINstructstestnet-111|REGISTERADDRESSPLAYER1-194ADDRESS{address}NONCE3"));
        let sig = hex::encode(key.sign(input.as_bytes()).unwrap().to_bytes());
        assert!(verify_register_proof("structstestnet-111", "1-194", &address, 3, &pubkey, &sig).is_ok());
        // A trailing recovery byte is tolerated, as the chain takes the first 64.
        assert!(verify_register_proof("structstestnet-111", "1-194", &address, 3, &pubkey, &format!("{sig}01")).is_ok());
        assert!(verify_register_proof("structstestnet-111", "1-194", &address, 4, &pubkey, &sig).is_err(), "a spent nonce");
        assert!(verify_register_proof("structstestnet-112", "1-194", &address, 3, &pubkey, &sig).is_err(), "another chain");
        assert!(verify_register_proof("structstestnet-111", "1-195", &address, 3, &pubkey, &sig).is_err(), "another player");
        assert!(verify_register_proof("structstestnet-111", "1-194", ME, 3, &pubkey, &sig).unwrap_err().contains("not"), "another address");
    }

    #[test]
    fn a_fleet_goes_home_only_when_away() {
        assert_eq!(home_destination("2-9", "2-1").unwrap(), "2-1");
        assert!(home_destination("2-1", "2-1").is_err());
        assert!(home_destination("2-9", "").is_err());
    }

    #[test]
    fn the_review_key_moves_with_the_messages_and_the_signer() {
        let mut p = Plan::default();
        p.msgs.push(trash_msg("5-1"));
        let a = review_key("struct_trash", &p);
        p.msgs[0] = trash_msg("5-2");
        assert_ne!(a, review_key("struct_trash", &p));
        assert_eq!(review_key("struct_trash", &p).len(), 64);
    }
}

#[cfg(test)]
mod a2_tests {
    use super::*;
    use crate::mcp::chain_codec;
    use prost_reflect::DynamicMessage;

    const ME: &str = "structs1qpzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf";

    #[test]
    fn portrait_layers_follow_the_keepers_rule() {
        // The keeper's own cases (types/ugc_test.go TestValidatePfpClientRenderAttributes).
        assert_eq!(valid_pfp_attrs("").unwrap(), "");
        assert_eq!(valid_pfp_attrs(r#"{"head":1234,"background":1234}"#).unwrap(), r#"{"head":1234,"background":1234}"#);
        assert_eq!(valid_pfp_attrs("{}").unwrap(), "{}");
        assert_eq!(valid_pfp_attrs("{\n  \"head\": 1234\n}").unwrap(), r#"{"head":1234}"#);
        assert_eq!(valid_pfp_attrs(r#"{"n":"a b"}"#).unwrap(), r#"{"n":"a b"}"#, "spaces inside a string are kept");
        for bad in ["[1,2,3]", "1234", r#""head""#, r#"{"head":}"#, r#"{"head":1}x"#] {
            assert!(valid_pfp_attrs(bad).is_err(), "{bad}");
        }
        let over = format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_PFP_ATTRS));
        assert!(valid_pfp_attrs(&over).unwrap_err().contains("512"));
        // The cap counts bytes as given, before compaction.
        let padded = format!("{{\"head\":1{}}}", " ".repeat(MAX_PFP_ATTRS));
        assert!(valid_pfp_attrs(&padded).is_err());
    }

    #[test]
    fn the_layers_argument_is_a_string_or_an_object() {
        assert_eq!(pfp_attrs_arg(&json!({ "attrs": r#"{"head":3}"# })), r#"{"head":3}"#);
        assert_eq!(pfp_attrs_arg(&json!({ "attrs": { "head": 3 } })), r#"{"head":3}"#);
        assert_eq!(pfp_attrs_arg(&json!({})), "");
    }

    #[test]
    fn a_ticket_says_which_layers_moved() {
        let before = r#"{"head":4,"neck":3,"body":20,"arms":7,"background":2}"#;
        let after = r#"{"head":12,"neck":3,"body":21,"arms":7,"background":2}"#;
        assert_eq!(layer_changes(before, after), "HEAD 4 → 12 · BODY 20 → 21");
        assert_eq!(layer_changes(before, before), "unchanged");
        assert_eq!(layer_changes("", r#"{"head":9}"#), "HEAD — → 9");
    }

    #[test]
    fn the_layers_message_encodes_from_the_chain_descriptor() {
        let (t, v) = pfp_attrs_msg("1-194", r#"{"head":12}"#);
        let bytes = chain_codec::encode(t, &v, ME).unwrap();
        let m = DynamicMessage::decode(chain_codec::descriptor(t).unwrap(), bytes.as_slice()).unwrap();
        assert_eq!(m.get_field_by_name("playerId").unwrap().as_str(), Some("1-194"));
        assert_eq!(m.get_field_by_name("pfpClientRenderAttributes").unwrap().as_str(), Some(r#"{"head":12}"#));
        assert_eq!(m.get_field_by_name("creator").unwrap().as_str(), Some(ME));
        assert!(ACTS.contains(&"player_pfp_layers"));
    }

    #[test]
    fn rights_are_given_and_taken_keeping_the_rest() {
        let play = bits::PLAY;
        let held = play | bits::GUILD_TOKEN_MINT | bits::GUILD_MEMBERSHIP;
        assert_eq!(rights_changed(held, bits::SOURCE_ALLOCATION, bits::GUILD_TOKEN_MINT), Some(play | bits::GUILD_MEMBERSHIP | bits::SOURCE_ALLOCATION));
        assert_eq!(rights_changed(held, 0, 0), Some(held));
        assert_eq!(rights_changed(held, bits::ADMIN, bits::ADMIN), None, "one right both ways");
        assert!(bits_arg(&json!({ "give": (PERM_ALL + 1).to_string() }), "give").is_err());
        assert_eq!(bits_arg(&json!({}), "take").unwrap(), 0);
        assert!(ACTS.contains(&"object_rights_change"));
    }

}

#[cfg(test)]
mod z_tests {
    use super::*;
    use crate::mcp::chain_codec;
    use prost_reflect::DynamicMessage;

    const ME: &str = "structs1qpzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf";

    fn decode(type_url: &str, bytes: &[u8]) -> DynamicMessage {
        DynamicMessage::decode(chain_codec::descriptor(type_url).unwrap(), bytes).unwrap()
    }
    fn s(m: &DynamicMessage, f: &str) -> String {
        m.get_field_by_name(f).unwrap().as_str().unwrap().to_string()
    }
    fn u(m: &DynamicMessage, f: &str) -> u64 {
        m.get_field_by_name(f).unwrap().as_u64().unwrap()
    }

    // ── Z: member_remove ─────────────────────────────────────────────────────

    #[test]
    fn a_removal_and_its_take_backs_encode_as_one_transaction() {
        for (t, v) in [kick_msg("0-1", "1-4410"), object_revoke_msg("0-1", "1-4410", bits::GUILD_MEMBERSHIP | bits::TOKEN_TRANSFER), object_revoke_msg("4-3", "1-4410", bits::SUBSTATION_CONNECTION)] {
            let bytes = chain_codec::encode(t, &v, ME).unwrap();
            let m = decode(t, &bytes);
            assert_eq!(s(&m, "playerId"), "1-4410", "{t}");
            assert_eq!(s(&m, "creator"), ME);
        }
        let (t, v) = object_revoke_msg("0-1", "1-4410", 528);
        let m = decode(t, &chain_codec::encode(t, &v, ME).unwrap());
        assert_eq!((s(&m, "objectId"), u(&m, "permissions")), ("0-1".to_string(), 528));
        let (t, v) = kick_msg("0-1", "1-4410");
        assert_eq!(s(&decode(t, &chain_codec::encode(t, &v, ME).unwrap()), "guildId"), "0-1");
        assert!(ACTS.contains(&"member_remove"));
    }

    #[test]
    fn the_kick_is_refused_in_the_keepers_words() {
        let r = |tg: &str, owner: &str, signer: &str, sg: &str, sr: Option<u64>, tr: Option<u64>| kick_refusal("0-1", "1-9", tg, owner, signer, sg, sr, tr);
        assert_eq!(r("0-1", "1-2", "1-5", "0-1", Some(4), Some(8)), None, "rank 4 removes rank 8");
        assert!(r("0-7", "1-2", "1-5", "0-1", Some(4), Some(8)).unwrap().contains("not a member of 0-1"));
        assert!(r("0-1", "1-9", "1-5", "0-1", Some(1), Some(2)).unwrap().contains("never removed"), "the owner, never");
        assert!(r("0-1", "1-2", "1-9", "0-1", Some(4), Some(4)).unwrap().contains("yourself"));
        assert!(r("0-1", "1-2", "1-5", "0-1", Some(8), Some(8)).unwrap().contains("you are rank 8, they are rank 8"), "strictly better");
        assert!(r("0-1", "1-2", "1-5", "0-1", Some(9), Some(8)).is_some());
        // A remover who is not in the guild (its owner, a granted outsider) has its right only.
        assert_eq!(r("0-1", "1-2", "1-2", "0-18", Some(1), Some(8)), None);
    }

    #[test]
    fn only_what_the_remover_holds_and_administers_is_taken() {
        let target = bits::GUILD_MEMBERSHIP | bits::TOKEN_TRANSFER | bits::ADMIN;
        assert_eq!(takeable(target, true, 0, PERM_ALL), target, "the owner takes all");
        assert_eq!(takeable(target, true, 0, PERM_ALL & !bits::TOKEN_TRANSFER), bits::GUILD_MEMBERSHIP | bits::ADMIN, "the key's own ceiling");
        assert_eq!(takeable(target, true, 0, bits::PLAY), 0, "a key without Admin takes nothing");
        assert_eq!(takeable(target, false, bits::ADMIN | bits::GUILD_MEMBERSHIP, PERM_ALL), bits::GUILD_MEMBERSHIP | bits::ADMIN, "by name: what is held");
        assert_eq!(takeable(target, false, bits::GUILD_MEMBERSHIP | bits::TOKEN_TRANSFER, PERM_ALL), 0, "no Admin by name: nothing");
    }

    #[test]
    fn a_removal_looks_at_the_guild_then_its_stations_only() {
        let grants = vec![("4-12".to_string(), 1024), ("0-1".to_string(), 528), ("4-3".to_string(), 1024), ("0-9".to_string(), 2), ("4-7".to_string(), 0), ("1-194".to_string(), 1)];
        let st = vec!["4-3".to_string(), "4-12".to_string(), "4-7".to_string()];
        assert_eq!(remove_objects(&grants, "0-1", &st), vec![("0-1".to_string(), 528), ("4-3".to_string(), 1024), ("4-12".to_string(), 1024)]);
        assert!(remove_objects(&grants, "0-5", &[]).is_empty(), "another guild's grants are not this one's");
    }
}
