//! `signer_for(verb, object)`: the app picks who signs (MODEL §4, r24 A2).
//!
//! object → its owner (a player, or a guild and that guild's owner) → the
//! identity this install holds that has the key or the right: the primary
//! (HD 0), a replicant (a registry row) or a founder (a registry row with
//! role Founder that owns a guild). The answer is a [`Resolution`]:
//!
//! * `Held(Signer)`: sign with this identity. `right` names the right it uses
//!   when that is not plain ownership of the object (`Admit` for a founder
//!   approving into its guild; `Treasury` for a rank-3 member's send).
//! * `NoneHeld`: nobody this install holds can sign it. `who_can` is the
//!   object's owner (the guild's owner for a guild-owned object), so the
//!   Ticket can say `needs Corvane (Source allocation on 4-9) · Ping ▸`.
//!
//! The rights reader ([`Rights`]) is the keeper's `permissionCheck` after
//! the signing key's own bits (`permissions_context.go:349-413`, v0.23):
//! owner, then the owner of the guild that owns the object, then a direct
//! grant holding every bit, then a rank grant (never for Admin). Substation,
//! guild-membership and guild-admin standing all read it.
//!
//! Who is scanned for rights when the owner is not held: the primary, and
//! the founders that are members of the object's guild. Replicants sign only
//! what they own (scanning hundreds of bots' ranks per Ticket would cost an
//! LCD read each, and no plan signs a guild act as a bot).

use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::guild_admin::bits;
use crate::mcp::types::{ObjectId, ObjectKind};
use crate::mcp::virtual_players::{VPlayerRole, VirtualPlayer, REGISTRY};

const SEP: &str = " · ";

// ── Identities ───────────────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Primary,
    Replicant,
    Founder,
}

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Primary => "primary",
            Kind::Replicant => "replicant",
            Kind::Founder => "founder",
        }
    }
}

/// An identity this install holds the key for.
#[derive(Clone, Debug, PartialEq)]
pub struct Held {
    pub index: u32,
    pub player_id: String,
    pub address: String,
    /// The name a Ticket shows (`Vesk`, `Ashfall Ops`, `Tollan-3`).
    pub name: String,
    /// A founder's context label (`ashfall`), empty otherwise.
    pub label: String,
    pub kind: Kind,
}

impl Held {
    pub fn of_row(v: &VirtualPlayer) -> Option<Held> {
        let player_id = v.player_id.clone().filter(|p| !p.is_empty())?;
        let label = v.label.clone().unwrap_or_default();
        let name = if v.name.trim().is_empty() { label.clone() } else { v.name.clone() };
        Some(Held {
            index: v.index,
            player_id,
            address: v.address.clone(),
            name,
            label,
            kind: if v.role == VPlayerRole::Founder { Kind::Founder } else { Kind::Replicant },
        })
    }
}

/// Every identity held: the primary first, then the registry rows that have
/// a player id.
pub fn held() -> Vec<Held> {
    let mut out = Vec::new();
    if let Ok(gs) = crate::game_state::GAME_STATE.read() {
        let pid = gs.player_id.clone().unwrap_or_default();
        if !pid.is_empty() {
            let name = gs.player_name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| pid.clone());
            out.push(Held { index: 0, player_id: pid, address: gs.wallet_address.clone().unwrap_or_default(), name, label: String::new(), kind: Kind::Primary });
        }
    }
    if let Ok(reg) = REGISTRY.read() {
        out.extend(reg.players.iter().filter_map(Held::of_row));
    }
    out
}

// ── Rights ───────────────────────────────────────────────────────────────────

/// What a verb needs on its object, and the word a Ticket names it by.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Need {
    pub bits: u64,
    pub word: &'static str,
    /// Money leaves the signer's own vault (`Vesk · 1-195 · your vault`).
    pub vault: bool,
}

/// The right each verb uses. Unknown verbs need Play (the struct acts).
pub fn need_of(verb: &str) -> Need {
    let n = |bits: u64, word: &'static str| Need { bits, word, vault: false };
    match verb {
        "approve" | "deny" | "invite" | "invite_revoke" | "kick" | "guild_kick" | "admit" => n(bits::GUILD_MEMBERSHIP, "Admit"),
        "set_rank" | "rank" => n(bits::ADMIN, "Admin"),
        "treasury" | "guild_send" => n(bits::TOKEN_TRANSFER, "Treasury"),
        "stake" => n(bits::TOKEN_INFUSE, "Treasury"),
        "mint" => n(bits::GUILD_TOKEN_MINT | bits::TOKEN_TRANSFER, "Mint, Treasury"),
        "allocate" => n(bits::SOURCE_ALLOCATION, "Source allocation"),
        "connect" => n(bits::SUBSTATION_CONNECTION, "Connect"),
        "revoke" => n(bits::DELETE, "Delete"),
        // An allocation: pointing it at a station (or away) is its controller's
        // right, apart from the source's (`allocation_cache.go` CanBeConnectedBy).
        "allocation_connect" => n(bits::ALLOCATION_CONNECTION, "Connect allocations"),
        "update" => n(bits::UPDATE, "Update"),
        "send" | "infuse" | "rent" | "redeem" => Need { bits: bits::TOKEN_TRANSFER, word: "Treasury", vault: true },
        _ => n(bits::PLAY, "Play"),
    }
}

/// How an identity holds a right, in the keeper's order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Via {
    /// Owns the object.
    Owner,
    /// Owns the guild that owns the object (or, for a guild, the guild).
    GuildOwner,
    /// A direct grant on the object carries every bit.
    Direct,
    /// A rank grant reaches this rank in this guild.
    Rank { guild: String, rank: u64 },
    /// A member of the guild, for a membership act the guild's own policy
    /// may open to members (`guild_cache.go:271-353`); the guild-admin
    /// preview judges the policy before anything signs.
    Member { guild: String },
}

impl Via {
    pub fn as_str(&self) -> &'static str {
        match self {
            Via::Owner => "owner",
            Via::GuildOwner => "guild_owner",
            Via::Direct => "grant",
            Via::Rank { .. } => "rank",
            Via::Member { .. } => "member",
        }
    }
}

/// One identity's standing on one object, as the keeper reads it after the
/// signing key's own bits. `ranked` is already filtered to the identity's
/// rank (`guild_membership::rank_bits`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rights {
    pub who: String,
    /// The object's owner as stored: a player, or a guild (`0-…`). For a
    /// guild object, the guild's owner player.
    pub owner: String,
    /// When `owner` is a guild: that guild's owner.
    pub owner_guild_owner: Option<String>,
    /// The `{object}@{who}` record (0 = none).
    pub direct: u64,
    /// Bits a rank grant gives `who` on this object (0 when guildless).
    pub ranked: u64,
    /// `who`'s guild and rank, when in one.
    pub guild: String,
    pub rank: Option<u64>,
}

impl Rights {
    /// Pure: how `who` holds every bit of `need`, if it does.
    pub fn grants(&self, need: u64) -> Option<Via> {
        if !self.who.is_empty() && self.owner == self.who {
            return Some(Via::Owner);
        }
        if !self.who.is_empty() && self.owner_guild_owner.as_deref() == Some(self.who.as_str()) {
            return Some(Via::GuildOwner);
        }
        if need != 0 && self.direct & need == need {
            return Some(Via::Direct);
        }
        // Rank leg: never for Admin (v0.22), every bit must be reached.
        if need != 0 && need & bits::ADMIN == 0 && self.ranked & need == need {
            if let Some(rank) = self.rank {
                return Some(Via::Rank { guild: self.guild.clone(), rank });
            }
        }
        None
    }
}

/// Ranked bits from `(permissions, rank)` rows (the LCD register's order):
/// every bit whose slot rank reaches `my_rank` (lower numbers are better).
pub fn ranked_from_records(records: &[(u64, u64)], my_rank: Option<u64>) -> u64 {
    let Some(r) = my_rank.filter(|r| *r > 0) else { return 0 };
    records.iter().filter(|(_, slot)| *slot > 0 && *slot >= r).fold(0, |acc, (p, _)| acc | p)
}

// ── The owner chain ──────────────────────────────────────────────────────────

/// The object, its owner, and (for a guild-owned object or a guild) the
/// player who owns that guild.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OwnerChain {
    pub object: String,
    pub owner: String,
    pub guild: Option<String>,
    pub guild_owner: Option<String>,
}

impl OwnerChain {
    /// The player who answers for the object.
    pub fn owner_player(&self) -> &str {
        if is_guild(&self.owner) {
            self.guild_owner.as_deref().unwrap_or("")
        } else {
            &self.owner
        }
    }
}

fn is_guild(id: &str) -> bool {
    ObjectId::parse(id).is_ok_and(|o| o.kind == ObjectKind::Guild)
}

fn kind_of(id: &str) -> Option<ObjectKind> {
    ObjectId::parse(id).ok().map(|o| o.kind)
}

fn entity_word(kind: ObjectKind) -> Option<(&'static str, &'static str)> {
    Some(match kind {
        ObjectKind::Guild => ("guild", "Guild"),
        ObjectKind::Player => ("player", "Player"),
        ObjectKind::Planet => ("planet", "Planet"),
        ObjectKind::Reactor => ("reactor", "Reactor"),
        ObjectKind::Substation => ("substation", "Substation"),
        ObjectKind::Struct => ("struct", "Struct"),
        ObjectKind::Allocation => ("allocation", "Allocation"),
        ObjectKind::Fleet => ("fleet", "Fleet"),
        ObjectKind::Provider => ("provider", "Provider"),
        ObjectKind::Agreement => ("agreement", "Agreement"),
        _ => return None,
    })
}

/// Pure: the owner an entity row names (`owner`, else an allocation's
/// `controller`), in the LCD shape (`{Substation:{owner}}`) or flat.
pub fn owner_in(v: &Value, key: &str) -> String {
    let row = v.get(key).unwrap_or(v);
    ["owner", "controller"]
        .iter()
        .find_map(|k| row.get(*k).and_then(|o| o.as_str()).filter(|o| !o.is_empty()))
        .unwrap_or("")
        .to_string()
}

async fn guild_owner(client: &CosmosClient, guild: &str) -> Option<String> {
    let v = client.infra_entity("guild", guild).await.ok()?;
    Some(owner_in(&v, "Guild")).filter(|o| !o.is_empty())
}

/// Read the owner chain of `object`: the snapshot for structs, planets,
/// fleets and players; the chain for the rest.
pub async fn owner_chain(client: &CosmosClient, object: &str) -> Result<OwnerChain, String> {
    let object = object.trim();
    let kind = kind_of(object).ok_or_else(|| format!("'{object}' is not an object id"))?;
    let owner = match kind {
        ObjectKind::Player => object.to_string(),
        ObjectKind::Guild => String::new(),
        // A depot stores no owner: its number is its guild's (`DepotGuild`).
        ObjectKind::FleetDepot => object.replacen("12-", "0-", 1),
        ObjectKind::Struct => {
            let snap = crate::mcp::perception::with_snapshot(|s| s.struct_row(object).map(|r| r.owner.clone())).flatten();
            match snap.filter(|o| !o.is_empty()) {
                Some(o) => o,
                None => owner_in(&client.entity("struct", object).await?, "Struct"),
            }
        }
        _ => {
            let (path, key) = entity_word(kind).ok_or_else(|| format!("{object} has no owner to sign for it"))?;
            owner_in(&client.entity(path, object).await?, key)
        }
    };
    if kind == ObjectKind::Guild {
        let go = guild_owner(client, object).await.ok_or_else(|| format!("could not read {object}'s owner"))?;
        return Ok(OwnerChain { object: object.into(), owner: go.clone(), guild: Some(object.into()), guild_owner: Some(go) });
    }
    if owner.is_empty() {
        return Err(format!("could not read {object}'s owner"));
    }
    if is_guild(&owner) {
        let go = guild_owner(client, &owner).await;
        return Ok(OwnerChain { object: object.into(), guild: Some(owner.clone()), owner, guild_owner: go });
    }
    Ok(OwnerChain { object: object.into(), owner, guild: None, guild_owner: None })
}

/// The rank grants on `object` for members of `guild`, as `(permissions,
/// rank)` rows — THE read and parse of `guild_rank_permission`, which six
/// modules used to do by hand with two different parsers (one only knew the
/// snake_case key, so a camelCase answer read as "no grants").
pub async fn rank_records(client: &CosmosClient, object: &str, guild: &str) -> Result<Vec<(u64, u64)>, String> {
    if guild.is_empty() {
        return Ok(Vec::new());
    }
    let v = client.lcd_get(&format!("/structs/guild_rank_permission/object/{object}/guild/{guild}")).await?;
    Ok(rank_records_of(&v, guild))
}

/// Pure: `(permissions, rank)` rows of a `guild_rank_permission` answer,
/// either key casing, rows naming another guild dropped, empty grants dropped.
pub fn rank_records_of(v: &Value, guild: &str) -> Vec<(u64, u64)> {
    let num = |x: Option<&Value>| -> u64 { x.and_then(|n| n.as_u64().or_else(|| n.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0) };
    v.get("guildRankPermissionRecords")
        .or_else(|| v.get("guild_rank_permission_records"))
        .and_then(|r| r.as_array())
        .map(|rows| {
            rows.iter()
                .filter(|r| r.get("guildId").and_then(|g| g.as_str()).is_none_or(|g| g == guild))
                .map(|r| (num(r.get("permissions")), num(r.get("rank"))))
                .filter(|(p, _)| *p != 0)
                .collect()
        })
        .unwrap_or_default()
}

/// The bits a member of `guild` at `rank` holds on `object` through rank
/// grants (0 when unread, not a member, or no grant reaches the rank).
pub async fn ranked_bits(client: &CosmosClient, object: &str, guild: &str, rank: Option<u64>) -> u64 {
    match rank_records(client, object, guild).await {
        Ok(rows) => ranked_from_records(&rows, rank),
        Err(_) => 0,
    }
}

/// Read one identity's [`Rights`] on the chain's object.
pub async fn rights_of(client: &CosmosClient, who: &str, chain: &OwnerChain) -> Rights {
    let (guild, rank) = guild_rank_of(client, who).await;
    let direct = client.permission_value(&chain.object, who).await.unwrap_or(0);
    let ranked = ranked_bits(client, &chain.object, &guild, rank).await;
    let (owner, owner_guild_owner) = if chain.guild.as_deref() == Some(chain.object.as_str()) {
        (chain.owner.clone(), None)
    } else {
        (chain.owner.clone(), chain.guild_owner.clone())
    };
    Rights { who: who.into(), owner, owner_guild_owner, direct, ranked, guild, rank }
}

/// A player's guild and rank: the snapshot first, then the chain.
pub async fn guild_rank_of(client: &CosmosClient, who: &str) -> (String, Option<u64>) {
    let read = |p: &Value| {
        let p = p.get("Player").unwrap_or(p);
        let g = p.get("guildId").and_then(|g| g.as_str()).unwrap_or("").to_string();
        let r = p.get("guildRank").map(|r| crate::mcp::loop_util::parse_f64(Some(r)) as u64).filter(|r| *r > 0 && !g.is_empty());
        (g, r)
    };
    match client.entity("player", who).await {
        Ok(v) => read(&v),
        Err(_) => (String::new(), None),
    }
}

/// A held identity's guild from the snapshot (no read).
fn snapshot_guild(pid: &str) -> Option<String> {
    crate::mcp::perception::with_snapshot(|s| s.player_row(pid).and_then(|r| r.get("guildId")).and_then(|g| g.as_str()).map(String::from)).flatten()
}

// ── The answer ───────────────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub struct Signer {
    pub held: Held,
    pub via: Via,
    /// The right word when it is not plain ownership of a player object.
    pub right: Option<&'static str>,
    pub vault: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Resolution {
    Held(Signer),
    NoneHeld { object: String, who_can: String, right: &'static str },
}

impl Signer {
    pub fn index(&self) -> u32 {
        self.held.index
    }
    pub fn player_id(&self) -> &str {
        &self.held.player_id
    }
    pub fn is_primary(&self) -> bool {
        self.held.kind == Kind::Primary
    }

    /// The Ticket's Signs as words: `Ashfall Ops · 1-5124 · your founder
    /// account · Admit` · `Vesk · 1-195 · your vault` · `Tollan-3 · 1-4219 ·
    /// replicant` · `Vesk · 1-195 · Treasury · Orbital Hydro rank 3`.
    pub fn words(&self) -> String {
        let h = &self.held;
        let mut parts: Vec<String> = vec![h.name.clone(), h.player_id.clone()];
        match h.kind {
            Kind::Founder => parts.push("your founder account".into()),
            Kind::Replicant => parts.push("replicant".into()),
            Kind::Primary => {}
        }
        if self.vault && self.right.is_none() {
            parts.push("your vault".into());
        }
        if let Some(r) = self.right {
            parts.push(r.into());
        }
        match &self.via {
            Via::Rank { guild, rank } => {
                let g = crate::guild_directory::guild_name(guild).unwrap_or_else(|| guild.clone());
                parts.push(format!("{g} rank {rank}"));
            }
            Via::Member { guild } => {
                let g = crate::guild_directory::guild_name(guild).unwrap_or_else(|| guild.clone());
                parts.push(format!("{g} member"));
            }
            _ => {}
        }
        parts.join(SEP)
    }

    /// The previews' `signs_as`.
    pub fn json(&self) -> Value {
        json!({
            "label": self.held.name,
            "id": self.held.player_id,
            "index": self.held.index,
            "kind": self.held.kind.as_str(),
            "right": self.right,
            "via": self.via.as_str(),
            "words": self.words(),
        })
    }

    /// The founders-module signer the guild, treasury and substation paths
    /// take (index 0 = the primary).
    pub fn as_admin(&self) -> crate::mcp::founders::Signer {
        crate::mcp::founders::Signer {
            index: self.held.index,
            player_id: self.held.player_id.clone(),
            address: self.held.address.clone(),
            label: if self.is_primary() { String::new() } else if self.held.label.is_empty() { self.held.name.clone() } else { self.held.label.clone() },
        }
    }
}

impl Resolution {
    pub fn signer(&self) -> Option<&Signer> {
        match self {
            Resolution::Held(s) => Some(s),
            Resolution::NoneHeld { .. } => None,
        }
    }

    /// `needs Corvane (Source allocation on 4-9)`.
    pub fn needs_words(&self) -> Option<String> {
        match self {
            Resolution::Held(_) => None,
            Resolution::NoneHeld { object, who_can, right } => {
                let who = if who_can.is_empty() { "its owner".to_string() } else { crate::mcp::feed::name_of(who_can) };
                Some(format!("needs {who} ({right} on {object})"))
            }
        }
    }

    /// `{held:true, …signs_as}` or `{none_held:true, who_can, who_name, right, object, words}`.
    pub fn json(&self) -> Value {
        match self {
            Resolution::Held(s) => {
                let mut v = s.json();
                v["held"] = json!(true);
                v
            }
            Resolution::NoneHeld { object, who_can, right } => json!({
                "none_held": true,
                "object": object,
                "who_can": who_can,
                "who_name": if who_can.is_empty() { String::new() } else { crate::mcp::feed::name_of(who_can) },
                "right": right,
                "words": self.needs_words(),
            }),
        }
    }
}

/// Pure: the held identity that owns the object, or owns the guild that
/// owns it.
pub fn pick_owner(need: &Need, chain: &OwnerChain, held: &[Held]) -> Option<Resolution> {
    let guild_side = chain.guild.is_some();
    let right = |guild_side: bool| if guild_side { Some(need.word) } else { None };
    if let Some(h) = held.iter().find(|h| !is_guild(&chain.owner) && h.player_id == chain.owner) {
        let via = if chain.guild.as_deref() == Some(chain.object.as_str()) { Via::GuildOwner } else { Via::Owner };
        return Some(Resolution::Held(Signer { held: h.clone(), via, right: right(guild_side), vault: need.vault && !guild_side }));
    }
    let go = chain.guild_owner.as_deref().filter(|g| !g.is_empty())?;
    let h = held.iter().find(|h| h.player_id == go)?;
    Some(Resolution::Held(Signer { held: h.clone(), via: Via::GuildOwner, right: Some(need.word), vault: false }))
}

/// Pure: the whole rule. The owner first; then, in `rights` order (the
/// primary first), the first identity whose rights carry the need; else
/// nobody held, naming who can.
pub fn pick(need: &Need, chain: &OwnerChain, held: &[Held], rights: &[Rights]) -> Resolution {
    if let Some(r) = pick_owner(need, chain, held) {
        return r;
    }
    for r in rights {
        let Some(h) = held.iter().find(|h| h.player_id == r.who) else { continue };
        if let Some(via) = r.grants(need.bits) {
            return Resolution::Held(Signer { held: h.clone(), via, right: Some(need.word), vault: false });
        }
    }
    // A membership act on your own guild: the guild may let any member answer.
    if need.bits == bits::GUILD_MEMBERSHIP {
        if let Some(g) = chain.guild.as_deref() {
            for r in rights.iter().filter(|r| r.guild == g) {
                if let Some(h) = held.iter().find(|h| h.player_id == r.who) {
                    return Resolution::Held(Signer { held: h.clone(), via: Via::Member { guild: g.to_string() }, right: Some(need.word), vault: false });
                }
            }
        }
    }
    Resolution::NoneHeld { object: chain.object.clone(), who_can: chain.owner_player().to_string(), right: need.word }
}

/// Pure: who is scanned for rights when the owner is not held: the primary,
/// then founders in the object's guild.
pub fn candidates<'a>(chain: &OwnerChain, held: &'a [Held], guild_of: impl Fn(&str) -> Option<String>) -> Vec<&'a Held> {
    let mut out: Vec<&Held> = held.iter().filter(|h| h.kind == Kind::Primary).collect();
    if let Some(g) = chain.guild.as_deref() {
        out.extend(held.iter().filter(|h| h.kind == Kind::Founder && guild_of(&h.player_id).as_deref() == Some(g)));
    }
    out
}

/// `signer_for(verb, object)` against the chain.
pub async fn signer_for(verb: &str, object: &str) -> Result<Resolution, String> {
    signer_for_with(&CosmosClient::new(), verb, object).await
}

pub async fn signer_for_with(client: &CosmosClient, verb: &str, object: &str) -> Result<Resolution, String> {
    signer_for_need(client, &need_of(verb), object).await
}

/// The same answer for flags no verb names (Access: Admin and what is touched).
pub async fn signer_for_need(client: &CosmosClient, need: &Need, object: &str) -> Result<Resolution, String> {
    let chain = owner_chain(client, object).await?;
    let held = held();
    if let Some(r) = pick_owner(need, &chain, &held) {
        return Ok(r);
    }
    let mut rights = Vec::new();
    for h in candidates(&chain, &held, snapshot_guild) {
        rights.push(rights_of(client, &h.player_id, &chain).await);
    }
    Ok(pick(need, &chain, &held, &rights))
}

/// The preview's signer and the one about to sign must be the same identity
/// (r24 risk 3). `expected` is the preview's `signs_as` (or `none_held`).
pub fn check_signs_as(expected: Option<&Value>, used: &Resolution) -> Result<(), String> {
    let Some(want) = expected.filter(|v| !v.is_null()) else { return Ok(()) };
    let want_id = want.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let want_index = want.get("index").and_then(|v| v.as_u64());
    match used {
        Resolution::NoneHeld { .. } => Err(used.needs_words().unwrap_or_else(|| "nobody you hold can sign this".into())),
        Resolution::Held(s) => {
            if want.get("none_held").and_then(|v| v.as_bool()) == Some(true) {
                return Err(format!("the preview had nobody to sign; now {} would. Look again", s.held.name));
            }
            if want_id != s.held.player_id || want_index.is_some_and(|i| i != s.held.index as u64) {
                return Err(format!("signer changed since the preview: {} would sign, not {}", s.words(), want.get("words").and_then(|w| w.as_str()).unwrap_or(want_id)));
            }
            Ok(())
        }
    }
}

// ── Held guilds (A7's reading half) ──────────────────────────────────────────

/// A guild one of your identities owns, with the signer that answers for it.
#[derive(Clone, Debug, PartialEq)]
pub struct HeldGuild {
    pub guild_id: String,
    pub name: String,
    pub signer: Signer,
}

/// Pure: which guild rows (`{id, name, owner}`) a held identity owns.
pub fn held_guilds_of(rows: &[Value], held: &[Held]) -> Vec<HeldGuild> {
    let s = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let mut out = Vec::new();
    for g in rows {
        let owner = s(g, "owner");
        if owner.is_empty() {
            continue;
        }
        if let Some(h) = held.iter().find(|h| h.player_id == owner) {
            out.push(HeldGuild {
                guild_id: s(g, "id"),
                name: s(g, "name"),
                signer: Signer { held: h.clone(), via: Via::GuildOwner, right: Some(need_of("approve").word), vault: false },
            });
        }
    }
    out
}

/// Every guild one of your identities owns.
pub async fn held_guilds(client: &CosmosClient) -> Vec<HeldGuild> {
    let rows = client.infra_list("guild", "Guild").await.unwrap_or_default();
    held_guilds_of(&rows, &held())
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// Who would sign `verb` on `object`: `{held, label, id, kind, right, via,
/// words}` or `{none_held, who_can, who_name, right, object, words}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_signer_for(verb: String, object: String) -> Result<Value, String> {
    Ok(signer_for(verb.trim(), object.trim()).await?.json())
}

/// Pure: how many of `members_of` (each player's guild id) are in each guild.
fn members_by_guild<'a>(members_of: impl Iterator<Item = &'a str>) -> std::collections::HashMap<String, usize> {
    let mut out = std::collections::HashMap::new();
    for g in members_of.filter(|g| !g.is_empty()) {
        *out.entry(g.to_string()).or_insert(0) += 1;
    }
    out
}

/// Pure: the guilds a founder account of yours is in without one of yours
/// owning them (it came by an invitation), each with that account. Once each.
pub fn served_guilds(held: &[Held], guild_of: impl Fn(&str) -> Option<String>, owned: &[String]) -> Vec<(String, Held)> {
    let home = held.iter().find(|h| h.kind == Kind::Primary).and_then(|h| guild_of(&h.player_id));
    let mut out: Vec<(String, Held)> = Vec::new();
    for h in held.iter().filter(|h| h.kind == Kind::Founder) {
        let Some(g) = guild_of(&h.player_id).filter(|g| g.starts_with("0-") && Some(g) != home.as_ref() && !owned.contains(g)) else { continue };
        if !out.iter().any(|(x, _)| *x == g) {
            out.push((g, h.clone()));
        }
    }
    out
}

/// The guilds your identities own: `{guilds:[{guild_id, name, signs_as,
/// members}], serves:[…]}`; `serves` are the ones a founder account of yours
/// is only a member of. `members` is null until the snapshot has loaded: unknown,
/// never 0.
#[tauri::command]
pub async fn mcp_held_guilds() -> Result<Value, String> {
    let rows = held_guilds(&CosmosClient::new()).await;
    let counts = crate::mcp::perception::with_snapshot(|s| members_by_guild(s.players.iter().filter_map(|(_, v)| v.get("guildId").and_then(|x| x.as_str()))));
    Ok(json!({
        "guilds": rows.iter().map(|g| json!({
            "guild_id": g.guild_id, "name": g.name, "signs_as": g.signer.json(),
            "members": counts.as_ref().map(|c| c.get(&g.guild_id).copied().unwrap_or(0)),
        })).collect::<Vec<_>>(),
        "serves": served_guilds(&held(), |pid| crate::mcp::perception::with_snapshot(|s| s.player_row(pid).and_then(|v| v.get("guildId")).and_then(|x| x.as_str()).map(String::from)).flatten(), &rows.iter().map(|g| g.guild_id.clone()).collect::<Vec<_>>())
            .into_iter()
            .map(|(gid, h)| json!({
                "guild_id": gid, "name": crate::guild_directory::guild_name(&gid),
                "signs_as": { "label": if h.label.is_empty() { h.name.clone() } else { h.label.clone() }, "id": h.player_id, "index": h.index, "kind": "founder" },
                "members": counts.as_ref().map(|c| c.get(&gid).copied().unwrap_or(0)),
            })).collect::<Vec<_>>(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guild_an_account_of_yours_only_serves_in_is_listed_apart() {
        let mut held = roster();
        held.push(h(3016, "1-5125", "Slipkeeper", Kind::Founder));
        let of = |p: &str| Some(match p { "1-195" => "0-1", "1-5124" => "0-18", "1-5125" => "0-15", _ => "0-7" }.to_string());
        let ids = |owned: &[&str]| served_guilds(&held, of, &owned.iter().map(|s| s.to_string()).collect::<Vec<_>>()).into_iter().map(|(g, h)| (g, h.player_id)).collect::<Vec<_>>();
        assert_eq!(ids(&["0-18"]), [("0-15".to_string(), "1-5125".to_string())], "not the owned one, nor a replicant's");
        // A founder of yours in the guild you serve in yourself adds nothing.
        assert!(served_guilds(&held, |_| Some("0-1".into()), &[]).is_empty());
    }

    #[test]
    fn members_are_counted_per_guild_and_the_guildless_are_not_one() {
        let c = members_by_guild(["0-1", "0-18", "", "0-1", "0-10"].into_iter());
        assert_eq!((c.get("0-1"), c.get("0-18"), c.get("0-10"), c.get("")), (Some(&2), Some(&1), Some(&1), None));
    }

    #[test]
    fn one_rank_parser_reads_either_casing_and_only_this_guild() {
        let snake = serde_json::json!({"guild_rank_permission_records": [
            {"guildId": "0-1", "permissions": "512", "rank": "20"},
            {"guildId": "0-9", "permissions": "16777216", "rank": "1"},
            {"guildId": "0-1", "permissions": "0", "rank": "5"}
        ]});
        assert_eq!(rank_records_of(&snake, "0-1"), vec![(512, 20)], "other guild and empty grants dropped");
        let camel = serde_json::json!({"guildRankPermissionRecords": [{"permissions": 512, "rank": 20}]});
        assert_eq!(rank_records_of(&camel, "0-1"), vec![(512, 20)], "camelCase answers are grants too");
        assert_eq!(ranked_from_records(&rank_records_of(&snake, "0-1"), Some(3)), 512);
        assert_eq!(ranked_from_records(&rank_records_of(&snake, "0-1"), Some(21)), 0, "rank 21 is below the grant's 20");
        assert!(rank_records_of(&serde_json::json!({}), "0-1").is_empty());
    }

    fn h(index: u32, pid: &str, name: &str, kind: Kind) -> Held {
        Held { index, player_id: pid.into(), address: format!("structs1{index}"), name: name.into(), label: String::new(), kind }
    }

    /// Vesk (primary 1-195, Orbital Hydro 0-1 rank 3), Tollan-3 (a
    /// replicant), Ashfall Ops (the founder that owns Ashfall 0-18).
    fn roster() -> Vec<Held> {
        vec![
            h(0, "1-195", "Vesk", Kind::Primary),
            h(4219, "1-4219", "Tollan-3", Kind::Replicant),
            h(3015, "1-5124", "Ashfall Ops", Kind::Founder),
        ]
    }

    fn chain(object: &str, owner: &str, guild: Option<&str>, guild_owner: Option<&str>) -> OwnerChain {
        OwnerChain { object: object.into(), owner: owner.into(), guild: guild.map(String::from), guild_owner: guild_owner.map(String::from) }
    }

    fn signer(r: &Resolution) -> &Signer {
        r.signer().expect("a held signer")
    }

    #[test]
    fn the_primarys_own_object_signs_as_the_primary() {
        let held = roster();
        let r = pick(&need_of("activate"), &chain("5-9021", "1-195", None, None), &held, &[]);
        let s = signer(&r);
        assert_eq!((s.index(), s.player_id(), s.held.kind), (0, "1-195", Kind::Primary));
        assert_eq!(s.via, Via::Owner);
        assert_eq!(s.words(), "Vesk · 1-195");
        let send = pick(&need_of("send"), &chain("1-195", "1-195", None, None), &held, &[]);
        assert_eq!(signer(&send).words(), "Vesk · 1-195 · your vault");
    }

    #[test]
    fn a_replicants_planet_signs_as_that_replicant() {
        let r = pick(&need_of("build"), &chain("2-8801", "1-4219", None, None), &roster(), &[]);
        let s = signer(&r);
        assert_eq!((s.index(), s.held.kind), (4219, Kind::Replicant));
        assert_eq!(s.words(), "Tollan-3 · 1-4219 · replicant");
        // A prefix is never a match: 1-42 owns nothing held.
        let none = pick(&need_of("build"), &chain("2-1", "1-42", None, None), &roster(), &[]);
        assert!(matches!(none, Resolution::NoneHeld { .. }));
    }

    #[test]
    fn approve_on_a_founders_guild_signs_as_the_founder_with_admit() {
        let r = pick(&need_of("approve"), &chain("0-18", "1-5124", Some("0-18"), Some("1-5124")), &roster(), &[]);
        let s = signer(&r);
        assert_eq!((s.index(), s.player_id(), s.held.kind), (3015, "1-5124", Kind::Founder));
        assert_eq!(s.right, Some("Admit"));
        assert_eq!(s.words(), "Ashfall Ops · 1-5124 · your founder account · Admit");
        let j = s.json();
        assert_eq!((j["label"].as_str(), j["id"].as_str(), j["kind"].as_str(), j["right"].as_str()), (Some("Ashfall Ops"), Some("1-5124"), Some("founder"), Some("Admit")));
    }

    #[test]
    fn a_treasury_send_by_rank_3_signs_as_vesk_with_treasury() {
        let c = chain("0-1", "1-1", Some("0-1"), Some("1-1"));
        // Rank 3 holds TokenTransfer through a rank grant at slot 3.
        let vesk = Rights {
            who: "1-195".into(),
            owner: "1-1".into(),
            ranked: ranked_from_records(&[(bits::TOKEN_TRANSFER | bits::GUILD_MEMBERSHIP, 3)], Some(3)),
            guild: "0-1".into(),
            rank: Some(3),
            ..Default::default()
        };
        let r = pick(&need_of("treasury"), &c, &roster(), &[vesk.clone()]);
        let s = signer(&r);
        assert_eq!((s.index(), s.player_id()), (0, "1-195"));
        assert_eq!(s.right, Some("Treasury"));
        assert_eq!(s.via, Via::Rank { guild: "0-1".into(), rank: 3 });
        assert!(s.words().starts_with("Vesk · 1-195 · Treasury · "), "{}", s.words());
        // Rank 4 is too junior for a slot-3 grant.
        let junior = Rights { ranked: ranked_from_records(&[(bits::TOKEN_TRANSFER, 3)], Some(4)), rank: Some(4), ..vesk };
        assert!(matches!(pick(&need_of("treasury"), &c, &roster(), &[junior]), Resolution::NoneHeld { .. }));
    }

    #[test]
    fn source_allocation_nobody_holds_names_the_owner() {
        // Dockside 4-9 is Orbital Hydro's; Vesk's rank 3 carries Treasury and
        // Admit, not Source allocation.
        let c = chain("4-9", "0-1", Some("0-1"), Some("1-1"));
        let vesk = Rights {
            who: "1-195".into(),
            owner: "0-1".into(),
            owner_guild_owner: Some("1-1".into()),
            ranked: bits::TOKEN_TRANSFER | bits::GUILD_MEMBERSHIP,
            guild: "0-1".into(),
            rank: Some(3),
            ..Default::default()
        };
        let r = pick(&need_of("allocate"), &c, &roster(), &[vesk]);
        assert_eq!(r, Resolution::NoneHeld { object: "4-9".into(), who_can: "1-1".into(), right: "Source allocation" });
        let j = r.json();
        assert_eq!(j["none_held"], true);
        assert_eq!(j["who_can"], "1-1");
    }

    #[test]
    fn a_member_may_answer_requests_where_the_guild_lets_members() {
        let c = chain("0-1", "1-1", Some("0-1"), Some("1-1"));
        let vesk = Rights { who: "1-195".into(), owner: "1-1".into(), guild: "0-1".into(), rank: Some(5), ..Default::default() };
        let r = pick(&need_of("approve"), &c, &roster(), &[vesk.clone()]);
        assert_eq!(signer(&r).via, Via::Member { guild: "0-1".into() });
        // Never for another guild's requests, and never for a rank change.
        let other = chain("0-16", "1-9", Some("0-16"), Some("1-9"));
        assert!(matches!(pick(&need_of("approve"), &other, &roster(), &[vesk.clone()]), Resolution::NoneHeld { .. }));
        assert!(matches!(pick(&need_of("set_rank"), &c, &roster(), &[vesk]), Resolution::NoneHeld { .. }));
    }

    #[test]
    fn rights_follow_the_keeper() {
        let base = Rights { who: "1-7".into(), owner: "1-9".into(), ..Default::default() };
        let u = bits::UPDATE;
        assert_eq!(Rights { owner: "1-7".into(), ..base.clone() }.grants(u), Some(Via::Owner));
        assert_eq!(Rights { owner: "0-2".into(), owner_guild_owner: Some("1-7".into()), ..base.clone() }.grants(u), Some(Via::GuildOwner));
        assert_eq!(Rights { direct: u | bits::PLAY, ..base.clone() }.grants(u), Some(Via::Direct));
        assert_eq!(Rights { direct: bits::DELETE, ..base.clone() }.grants(u), None, "the wrong bit");
        // Direct and rank are separate legs: half from each is not enough.
        assert_eq!(Rights { direct: u, ranked: bits::DELETE, rank: Some(1), ..base.clone() }.grants(u | bits::DELETE), None);
        assert_eq!(Rights { ranked: bits::ADMIN, rank: Some(1), ..base.clone() }.grants(bits::ADMIN), None, "Admin is never rank-derived");
        assert_eq!(Rights { ranked: u, rank: None, ..base.clone() }.grants(u), None, "guildless");
        assert_eq!(ranked_from_records(&[(u, 3)], Some(3)), u);
        assert_eq!(ranked_from_records(&[(u, 3)], Some(4)), 0);
        assert_eq!(ranked_from_records(&[(u, 3)], None), 0);
        assert_eq!(ranked_from_records(&[(u, 0)], Some(1)), 0, "slot 0 reaches nobody");
    }

    #[test]
    fn only_the_primary_and_the_guilds_founders_are_scanned() {
        let mut held = roster();
        held.push(h(3016, "1-5125", "Tidewright Ops", Kind::Founder));
        let c = chain("4-9", "0-1", Some("0-1"), Some("1-1"));
        let guild_of = |p: &str| match p {
            "1-5124" => Some("0-1".to_string()),
            "1-4219" => Some("0-1".to_string()),
            _ => Some("0-16".to_string()),
        };
        let ids: Vec<&str> = candidates(&c, &held, guild_of).iter().map(|h| h.player_id.as_str()).collect();
        assert_eq!(ids, vec!["1-195", "1-5124"], "never a replicant, never another guild's founder");
    }

    #[test]
    fn the_preview_signer_must_be_the_signer_used() {
        let held = roster();
        let founder = pick(&need_of("approve"), &chain("0-18", "1-5124", Some("0-18"), Some("1-5124")), &held, &[]);
        let primary = pick(&need_of("activate"), &chain("5-1", "1-195", None, None), &held, &[]);
        let map_player = json!({"id":"1-5124"});
        assert!(check_signs_as(Some(&map_player), &founder).is_ok());
        assert!(check_signs_as(Some(&map_player), &primary).is_err());
        let pv = founder.signer().unwrap().json();
        assert!(check_signs_as(Some(&pv), &founder).is_ok());
        let e = check_signs_as(Some(&pv), &primary).unwrap_err();
        assert!(e.contains("signer changed"), "{e}");
        assert!(check_signs_as(None, &primary).is_ok(), "no preview signer, nothing to hold it to");
        let none = Resolution::NoneHeld { object: "4-9".into(), who_can: "1-1".into(), right: "Source allocation" };
        assert!(check_signs_as(Some(&pv), &none).is_err());
        assert!(check_signs_as(Some(&none.json()), &primary).is_err(), "nobody at preview, someone now: look again");
    }

    #[test]
    fn owned_guilds_come_from_any_held_identity() {
        let rows = vec![
            json!({ "id": "0-1", "name": "Orbital Hydro", "owner": "1-1" }),
            json!({ "id": "0-18", "name": "Ashfall", "owner": "1-5124" }),
            json!({ "id": "0-180", "name": "Other", "owner": "1-51240" }),
        ];
        let g = held_guilds_of(&rows, &roster());
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].guild_id.as_str(), g[0].signer.held.name.as_str()), ("0-18", "Ashfall Ops"));
    }

    #[test]
    fn mint_on_a_founders_guild_carries_the_guild_and_the_founders_index() {
        let r = pick(&need_of("mint"), &chain("0-18", "1-5124", Some("0-18"), Some("1-5124")), &roster(), &[]);
        assert_eq!(signer(&r).words(), "Ashfall Ops · 1-5124 · your founder account · Mint, Treasury");
        let (index, payload) = crate::mcp::terminal::mint_plan(&r, "0-18", 100_000_000, 5_000).unwrap();
        assert_eq!(index, 3015);
        assert_eq!(payload["guildId"], "0-18");
        assert_eq!(payload["creator"], "structs13015");
        assert_eq!((payload["amountAlpha"].as_str(), payload["amountToken"].as_str()), (Some("100000000"), Some("5000")));
        // The primary holds no mint on Orbital Hydro: refused, never signed as index 0.
        let none = pick(&need_of("mint"), &chain("0-1", "1-1", Some("0-1"), Some("1-1")), &roster(), &[]);
        let e = crate::mcp::terminal::mint_plan(&none, "0-1", 1, 1).unwrap_err();
        assert!(e.starts_with("Mint not sent · needs "), "{e}");
        // Redeem signs as the holder of the tokens.
        let rd = pick(&need_of("redeem"), &chain("1-4219", "1-4219", None, None), &roster(), &[]);
        let (i, p) = crate::mcp::terminal::redeem_plan(&rd, "uguild.0-18", 10, 1).unwrap();
        assert_eq!((i, p["creator"].as_str()), (4219, Some("structs14219")));
    }

    #[test]
    fn owners_read_from_either_shape() {
        assert_eq!(owner_in(&json!({ "Substation": { "owner": "0-1" } }), "Substation"), "0-1");
        assert_eq!(owner_in(&json!({ "Allocation": { "controller": "1-195" } }), "Allocation"), "1-195");
        assert_eq!(owner_in(&json!({ "owner": "1-2" }), "Planet"), "1-2");
        assert_eq!(owner_in(&json!({}), "Planet"), "");
    }

    #[test]
    fn the_founder_signs_admin_paths_by_its_label() {
        let mut held = roster();
        held[2].label = "ashfall".into();
        let r = pick(&need_of("approve"), &chain("0-18", "1-5124", Some("0-18"), Some("1-5124")), &held, &[]);
        let a = r.signer().unwrap().as_admin();
        assert_eq!((a.index, a.player_id.as_str(), a.label.as_str()), (3015, "1-5124", "ashfall"));
        let p = pick(&need_of("approve"), &chain("0-2", "1-195", Some("0-2"), Some("1-195")), &held, &[]).signer().unwrap().as_admin();
        assert!(p.is_primary());
    }
}
