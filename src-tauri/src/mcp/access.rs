//! Access: who may do what on a guild and on its substations.
//!
//! The chain's whole rule is `permissions_context.go` permissionCheck: the
//! signing key holds the right, and then the player owns the object, owns the
//! guild that owns it, holds the right by NAME (`{object}@{player}`), or has a
//! RANK at or better than the one set for that right, on that object, for
//! their guild. Four facts shape everything here:
//!
//! * a rank rule is one number per object, guild and right ("down to rank 5"),
//!   so it has no gaps, and setting it again replaces it;
//! * a rule on the guild says nothing about its substations: each has its own;
//! * Admin is never by rank (`allowRank` is false for it). It is what sets
//!   rules, names and ranks, and only for rights its holder has as well;
//! * a right by name outlives membership; one by rank ends with it.
//!
//! Every change is planned against a fresh read, previewed with who gains and
//! who loses it, and signed as one transaction per signer.

use std::collections::{BTreeMap, HashMap};

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::guild_admin::{bits, parse_object_grants, walk};
use crate::mcp::signer::{self, Need, Resolution};
use crate::mcp::substations;
use crate::mcp::types::{ObjectId, ObjectKind};

/// A rule meant for every member, whatever rank they come to have.
pub const ANY_RANK: u64 = u64::MAX;
/// Past this a rank is "everyone" to a page (a JSON number holds no u64::MAX).
const FAR: u64 = 1_000_000;
/// The most messages one change signs.
const MOST: usize = 60;

const RANK_SET: &str = "/structs.structs.MsgPermissionGuildRankSet";
const RANK_REVOKE: &str = "/structs.structs.MsgPermissionGuildRankRevoke";
const GRANT: &str = "/structs.structs.MsgPermissionGrantOnObject";
const REVOKE: &str = "/structs.structs.MsgPermissionRevokeOnObject";
const SET_RANK: &str = "/structs.structs.MsgPlayerUpdateGuildRank";

/// A right as a page speaks of it: its key, the flags a change writes, and
/// the flags that must ALL reach somebody before it lets them do anything.
pub struct Right {
    pub key: &'static str,
    pub bits: u64,
    pub needs: u64,
}
const fn r(key: &'static str, bits: u64) -> Right {
    Right { key, bits, needs: bits }
}

/// What a guild's own handlers check (v0.23.0). Delete and ProviderOpen on a
/// guild are checked by nothing and are not offered.
pub const GUILD: &[Right] = &[
    r("members", bits::GUILD_MEMBERSHIP),
    r("names", bits::GUILD_UGC_UPDATE),
    r("spend", bits::TOKEN_TRANSFER),
    r("stake", bits::TOKEN_INFUSE),
    r("unstake", bits::TOKEN_DEFUSE | bits::TOKEN_MIGRATE),
    // Minting moves treasury Alpha into the bank (`guild_cache.go` BankMint).
    Right { key: "mint", bits: bits::GUILD_TOKEN_MINT, needs: bits::GUILD_TOKEN_MINT | bits::TOKEN_TRANSFER },
    r("seize", bits::GUILD_TOKEN_BURN),
    r("power", bits::SOURCE_ALLOCATION),
    r("build", bits::ALLOCATION_CONNECTION),
    r("join_rules", bits::GUILD_JOIN_CONSTRAINTS_UPDATE),
    r("entry", bits::GUILD_SUBSTATION_UPDATE),
    r("profile", bits::UPDATE),
    r("file", bits::GUILD_ENDPOINT_UPDATE),
];
pub const STATION: &[Right] = &[
    r("connect", bits::SUBSTATION_CONNECTION),
    r("give", bits::SOURCE_ALLOCATION),
    r("cap", bits::UPDATE),
    r("close", bits::DELETE),
    r("cut", bits::ALLOCATION_CONNECTION),
];
/// What a Fleet Depot's handlers check (v0.24.0): its prices and imports, and
/// which station feeds it. Its money is the guild's own TOKEN_TRANSFER.
pub const DEPOT: &[Right] = &[
    r("trade", bits::TOKEN_TRANSFER),
    r("feed", bits::SUBSTATION_CONNECTION),
];

/// Rights whose reach to every member is worth saying out loud.
const GRAVE: &[&str] = &["members", "spend", "unstake", "mint", "seize", "power", "build", "close", "give", "trade"];

fn kind(id: &str) -> Option<ObjectKind> {
    ObjectId::parse(id).ok().map(|o| o.kind)
}
fn table_of(object: &str) -> Result<&'static [Right], String> {
    match kind(object) {
        Some(ObjectKind::Guild) => Ok(GUILD),
        Some(ObjectKind::Substation) => Ok(STATION),
        Some(ObjectKind::FleetDepot) => Ok(DEPOT),
        _ => Err(format!("'{object}' is not a guild, a substation or a depot")),
    }
}
fn bits_of(object: &str, right: &str) -> Result<u64, String> {
    if right == "admin" {
        return Ok(bits::ADMIN);
    }
    table_of(object)?.iter().find(|x| x.key == right).map(|x| x.bits).ok_or_else(|| format!("'{right}' is not a right on {object}"))
}
fn num(v: Option<&Value>) -> u64 {
    v.and_then(|n| n.as_u64().or_else(|| n.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0)
}
fn text(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string()
}

// ── One object as the chain holds it ─────────────────────────────────────────

/// Every rank rule and every name on one object.
#[derive(Clone, Debug, Default)]
pub struct Held {
    /// guild → (flags, worst rank), as stored.
    pub rules: BTreeMap<String, Vec<(u64, u64)>>,
    pub names: Vec<(String, u64)>,
}

/// Pure: the worst rank of `guild` that reaches ALL of `bits` (0 = nobody):
/// the chain takes the tightest of the flags asked for.
pub fn reach(rows: &[(u64, u64)], bits: u64) -> u64 {
    let mut worst = u64::MAX;
    for b in (0..64).map(|i| 1u64 << i).filter(|b| bits & b != 0) {
        match rows.iter().find(|(p, _)| p & b != 0).map(|(_, r)| *r).filter(|r| *r > 0) {
            Some(r) => worst = worst.min(r),
            None => return 0,
        }
    }
    if bits == 0 { 0 } else { worst }
}

async fn read_object(client: &CosmosClient, object: &str) -> Result<Held, String> {
    let (by_rank, by_name) = (format!("/structs/guild_rank_permission/object/{object}"), format!("/structs/permission/object/{object}"));
    let (ranks, names) = tokio::try_join!(walk(client, &by_rank, "guild_rank_permission_records"), walk(client, &by_name, "permissionRecords"))?;
    let mut rules: BTreeMap<String, Vec<(u64, u64)>> = BTreeMap::new();
    for row in &ranks {
        let (g, p, rank) = (text(row, "guildId"), num(row.get("permissions")), num(row.get("rank")));
        if !g.is_empty() && p != 0 && rank != 0 {
            rules.entry(g).or_default().push((p, rank));
        }
    }
    Ok(Held { rules, names: parse_object_grants(&names, object) })
}

fn rights_json(rights: &[Right], rows: &[(u64, u64)]) -> Value {
    json!(rights.iter().map(|x| {
        let (own, all) = (reach(rows, x.bits), reach(rows, x.needs));
        // `set` is the rule itself; `reach` is who it lets act.
        (x.key.to_string(), json!({ "set": own.min(FAR), "reach": all.min(FAR) }))
    }).collect::<serde_json::Map<_, _>>())
}

/// A name's rights on an object, in the page's words. `none` = it holds only
/// flags nothing checks there.
fn name_json(rights: &[Right], who: &str, held: u64, owner: &str, ranks: &HashMap<String, u64>, unread: bool) -> Value {
    json!({
        "player": who, "name": crate::mcp::feed::name_of(who), "owner": who == owner, "admin": held & bits::ADMIN != 0,
        "rights": rights.iter().filter(|x| held & x.bits == x.bits).map(|x| x.key).collect::<Vec<_>>(),
        // null = not in this guild (any more); a roster that is not read says so instead.
        "rank": ranks.get(who), "rank_unread": unread,
    })
}

// ── Members ──────────────────────────────────────────────────────────────────

/// Every member's rank, from the snapshot. `None` while it is loading: never
/// "nobody".
pub(crate) fn members(guild: &str) -> Option<HashMap<String, u64>> {
    crate::mcp::perception::with_snapshot(|s| {
        (!s.players.is_empty()).then(|| {
            s.players.iter().filter(|(_, v)| v.get("guildId").and_then(|g| g.as_str()) == Some(guild)).map(|(id, v)| (id.clone(), num(v.get("guildRank")))).collect()
        })
    })
    .flatten()
}

/// Pure: how many members hold each rank, best first.
pub fn counted(ranks: &HashMap<String, u64>) -> Vec<(u64, usize)> {
    let mut by: BTreeMap<u64, usize> = BTreeMap::new();
    for r in ranks.values().filter(|r| **r > 0) {
        *by.entry(*r).or_default() += 1;
    }
    by.into_iter().collect()
}

/// Pure: the members a rule moved from rank `from` to rank `to` gains, and
/// loses: best rank first, then by id.
pub fn moved(ranks: &HashMap<String, u64>, from: u64, to: u64) -> (Vec<String>, Vec<String>) {
    let pick = |lo: u64, hi: u64| {
        let mut v: Vec<(u64, ObjectId, String)> = ranks.iter().filter(|(_, r)| **r > lo && **r <= hi).filter_map(|(id, r)| Some((*r, ObjectId::parse(id).ok()?, id.clone()))).collect();
        v.sort_by(|a, b| (a.0, a.1.index).cmp(&(b.0, b.1.index)));
        v.into_iter().map(|x| x.2).collect::<Vec<_>>()
    };
    if to > from { (pick(from, to), Vec::new()) } else { (Vec::new(), pick(to, from)) }
}

fn people(ids: &[String]) -> Value {
    json!({ "count": ids.len(), "players": ids.iter().take(8).map(|id| json!({ "id": id, "name": crate::mcp::feed::name_of(id) })).collect::<Vec<_>>() })
}

// ── Who may change it ────────────────────────────────────────────────────────

/// Who of ours may change an object's access, for the flags touched.
async fn setter(client: &CosmosClient, object: &str, touched: u64) -> Result<Resolution, String> {
    signer::signer_for_need(client, &Need { bits: bits::ADMIN | touched, word: "Admin", vault: false }, object).await
}

/// One object's answer: its rules for `guild`, its names, and who may change it.
async fn view(client: &CosmosClient, object: &str, guild: &str, owner: &str, ranks: Option<&HashMap<String, u64>>) -> Result<Value, String> {
    let rights = table_of(object)?;
    let held = read_object(client, object).await?;
    let none = HashMap::new();
    let by = setter(client, object, 0).await?;
    let mut names: Vec<Value> = held.names.iter().map(|(w, b)| name_json(rights, w, *b, owner, ranks.unwrap_or(&none), ranks.is_none())).collect();
    names.sort_by_key(|n| (!n["owner"].as_bool().unwrap_or(false), !n["admin"].as_bool().unwrap_or(false), ObjectId::parse(n["player"].as_str().unwrap_or("")).map(|o| o.index).unwrap_or(0)));
    Ok(json!({
        "rights": rights_json(rights, held.rules.get(guild).map_or(&[][..], |v| v.as_slice())),
        "names": names,
        // Ranks of another guild this object is opened to as well.
        "also": held.rules.keys().filter(|g| *g != guild).map(|g| json!({ "id": g, "name": crate::guild_directory::guild_name(g) })).collect::<Vec<_>>(),
        "setter": by.json(),
    }))
}

fn ranks_json(ranks: Option<&HashMap<String, u64>>) -> Value {
    ranks.map_or(Value::Null, |r| json!(counted(r).iter().map(|(k, n)| json!({ "rank": k, "count": n })).collect::<Vec<_>>()))
}

/// Guild ▸ Access: the guild's own rights, its members by rank, and every
/// substation it owns or sends new members to.
pub async fn guild(id: Option<String>) -> Result<Value, String> {
    let client = CosmosClient::new();
    let me = crate::mcp::founders::Signer::primary()?.player_id;
    let (my_guild, my_rank) = signer::guild_rank_of(&client, &me).await;
    let id = id.filter(|g| !g.is_empty()).unwrap_or_else(|| my_guild.clone());
    if kind(&id) != Some(ObjectKind::Guild) {
        return Err(if id.is_empty() { "you are in no guild".into() } else { format!("'{id}' is not a guild") });
    }
    let g = client.infra_entity("guild", &id).await?.get("Guild").cloned().ok_or("the guild could not be read")?;
    let (owner, entry) = (text(&g, "owner"), text(&g, "entrySubstationId"));
    let ranks = members(&id);
    let mut out = view(&client, &id, &id, &owner, ranks.as_ref()).await?;
    let rows = client.infra_list("substation", "Substation").await?;
    let list: Vec<(String, String, Value)> = rows.iter().filter(|s| text(s, "owner") == id || (!entry.is_empty() && text(s, "id") == entry))
        .map(|s| (text(s, "id"), text(s, "owner"), s.get("name").cloned().unwrap_or(Value::Null))).collect();
    let mut stations = Vec::new();
    for (sid, sowner, name) in list {
        let mut row = match view(&client, &sid, &id, &sowner, ranks.as_ref()).await {
            Ok(v) => v,
            Err(e) => json!({ "error": e }),
        };
        let more = json!({ "id": sid, "name": name, "owner": sowner, "owner_name": substations::owner_word(&sowner), "entry": sid == entry, "guild_owned": sowner == id });
        row.as_object_mut().expect("an object").extend(more.as_object().expect("an object").clone());
        stations.push(row);
    }
    stations.sort_by_key(|s| (s["entry"] != true, s["guild_owned"] != true, ObjectId::parse(s["id"].as_str().unwrap_or("")).map(|o| o.index).unwrap_or(0)));
    // Its Fleet Depot (`12-N` is guild `0-N`'s, always): the guild's owner is the depot's.
    let did = id.replacen("0-", "12-", 1);
    let mut depot = view(&client, &did, &id, &owner, ranks.as_ref()).await.unwrap_or_else(|e| json!({ "error": e }));
    depot["id"] = json!(did);
    let more = json!({
        "depot": depot,
        "ok": true, "guild_id": id, "name": crate::guild_directory::guild_name(&id), "owner": owner, "owner_name": crate::mcp::feed::name_of(&owner),
        "entry_rank": num(g.get("entryRank")), "ranks": ranks_json(ranks.as_ref()), "sold_to": num(g.get("rankPurchaseMinimumRank")), "stations": stations,
        "invites": g.get("joinInfusionMinimumBypassByInvite"), "requests": g.get("joinInfusionMinimumBypassByRequest"),
        "me": { "player": me, "member": my_guild == id, "rank": if my_guild == id { my_rank } else { None }, "owner": owner == me },
    });
    out.as_object_mut().expect("an object").extend(more.as_object().expect("an object").clone());
    Ok(out)
}

/// A substation's own Access, for one guild's ranks (its owner's by default).
pub async fn station(id: &str, guild: Option<String>) -> Result<Value, String> {
    if kind(id) != Some(ObjectKind::Substation) {
        return Err(format!("'{id}' is not a substation"));
    }
    let client = CosmosClient::new();
    let me = crate::mcp::founders::Signer::primary()?.player_id;
    let (my_guild, my_rank) = signer::guild_rank_of(&client, &me).await;
    let s = client.infra_entity("substation", id).await?.get("Substation").cloned().ok_or("the substation could not be read")?;
    let owner = text(&s, "owner");
    let chain = signer::owner_chain(&client, id).await?;
    // Whose ranks: the one asked for, else the guild that owns it, else its owner's, else yours.
    let g = match guild.filter(|g| kind(g) == Some(ObjectKind::Guild)) {
        Some(g) => g,
        None if chain.guild.is_some() => owner.clone(),
        None => Some(signer::guild_rank_of(&client, &owner).await.0).filter(|g| !g.is_empty()).unwrap_or_else(|| my_guild.clone()),
    };
    let ranks = members(&g);
    let mut out = view(&client, id, &g, &owner, ranks.as_ref()).await?;
    let entry = if g.is_empty() { 0 } else { num(client.infra_entity("guild", &g).await?.pointer("/Guild/entryRank")) };
    let player = chain.owner_player().to_string();
    let more = json!({
        "ok": true, "id": id, "name": s.get("name"), "owner": owner, "owner_name": substations::owner_word(&owner), "answers": player, "answers_name": crate::mcp::feed::name_of(&player),
        "guild_id": g, "guild_name": crate::guild_directory::guild_name(&g), "guild_owned": chain.guild.is_some(), "entry_rank": entry, "ranks": ranks_json(ranks.as_ref()),
        "me": { "player": me, "member": my_guild == g && !g.is_empty(), "rank": if my_guild == g { my_rank } else { None }, "owner": player == me },
    });
    out.as_object_mut().expect("an object").extend(more.as_object().expect("an object").clone());
    Ok(out)
}

// ── Changing it ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    /// `rank` 0 = nobody.
    Rule { object: String, guild: String, right: String, rank: u64 },
    Name { object: String, player: String, right: String, on: bool },
    Rank { guild: String, player: String, rank: u64 },
}

/// Pure: the changes a page asks for, refused unless every part is what it
/// should be. `rank: "all"` is every member.
pub fn changes(v: &Value) -> Result<Vec<Change>, String> {
    let rows = v.as_array().filter(|a| !a.is_empty()).ok_or("nothing to change")?;
    if rows.len() > 400 {
        return Err("too much at once".into());
    }
    let is = |id: String, k: ObjectKind| if kind(&id) == Some(k) { Ok(id) } else { Err(format!("'{id}' is not a {}", format!("{k:?}").to_lowercase())) };
    let rank = |c: &Value| match c.get("rank") {
        Some(r) if r == "all" => Ok(ANY_RANK),
        Some(r) => r.as_u64().filter(|n| *n <= FAR).ok_or_else(|| "a rank is a whole number, 1 the best".to_string()),
        None => Err("which rank?".into()),
    };
    rows.iter().map(|c| {
        let (object, right) = (text(c, "object"), text(c, "right"));
        Ok(match c.get("kind").and_then(|k| k.as_str()) {
            Some("rule") => {
                bits_of(&object, &right)?;
                if right == "admin" {
                    return Err("Admin is given by name, never to a rank".into());
                }
                Change::Rule { object, guild: is(text(c, "guild"), ObjectKind::Guild)?, right, rank: rank(c)? }
            }
            Some("name") => {
                bits_of(&object, &right)?;
                Change::Name { object, player: is(text(c, "player"), ObjectKind::Player)?, right, on: c.get("on").and_then(|o| o.as_bool()).ok_or("give it or take it back?")? }
            }
            Some("rank") => {
                let n = rank(c)?;
                if n == 0 || n == ANY_RANK {
                    return Err("a member's rank is 1 or more".into());
                }
                Change::Rank { guild: is(text(c, "guild"), ObjectKind::Guild)?, player: is(text(c, "player"), ObjectKind::Player)?, rank: n }
            }
            _ => return Err("a change is a rule, a name or a rank".into()),
        })
    }).collect()
}

/// Pure: the messages that make `list` true of what `held` says now. Flags
/// bound for the same object, guild and rank go in one message, and what is so
/// already is not signed again.
pub fn messages(list: &[Change], held: &HashMap<String, Held>, ranks: &HashMap<String, u64>) -> Result<Vec<(String, &'static str, Value, u64)>, String> {
    let none = Held::default();
    let mut rules: BTreeMap<(String, String, u64), u64> = BTreeMap::new();
    let mut names: BTreeMap<(String, String, bool), u64> = BTreeMap::new();
    let mut out = Vec::new();
    for c in list {
        match c {
            Change::Rule { object, guild, right, rank } => {
                let b = bits_of(object, right)?;
                let rows = held.get(object).unwrap_or(&none).rules.get(guild).map_or(&[][..], |v| v.as_slice());
                // Each flag on its own: one of a pair may be set already.
                let off = (0..64).map(|i| 1u64 << i).filter(|f| b & f != 0 && reach(rows, *f) != *rank).fold(0, |a, f| a | f);
                if off != 0 {
                    *rules.entry((object.clone(), guild.clone(), *rank)).or_default() |= off;
                }
            }
            Change::Name { object, player, right, on } => {
                let b = bits_of(object, right)?;
                let has = held.get(object).unwrap_or(&none).names.iter().find(|(w, _)| w == player).map_or(0, |(_, v)| *v);
                let off = if *on { b & !has } else { b & has };
                if off != 0 {
                    *names.entry((object.clone(), player.clone(), *on)).or_default() |= off;
                }
            }
            Change::Rank { guild, player, rank } => {
                if ranks.get(player) != Some(rank) {
                    out.push((guild.clone(), SET_RANK, json!({ "playerId": player, "guildRank": rank.to_string(), "guildId": guild }), 0));
                }
            }
        }
    }
    for ((object, guild, rank), b) in rules {
        out.push(if rank == 0 {
            (object.clone(), RANK_REVOKE, json!({ "objectId": object, "guildId": guild, "permission": b.to_string() }), b)
        } else {
            (object.clone(), RANK_SET, json!({ "objectId": object, "guildId": guild, "permission": b.to_string(), "rank": rank.to_string() }), b)
        });
    }
    for ((object, player, on), b) in names {
        out.push((object.clone(), if on { GRANT } else { REVOKE }, json!({ "objectId": object, "playerId": player, "permissions": b.to_string() }), b));
    }
    Ok(out)
}

struct Msg {
    type_url: &'static str,
    payload: Value,
    signer: signer::Signer,
}
struct Plan {
    msgs: Vec<Msg>,
    problems: Vec<String>,
    warnings: Vec<String>,
    effects: Vec<Value>,
}

async fn plan(client: &CosmosClient, list: &[Change]) -> Result<Plan, String> {
    let mut p = Plan { msgs: Vec::new(), problems: Vec::new(), warnings: Vec::new(), effects: Vec::new() };
    let mut held: HashMap<String, Held> = HashMap::new();
    let mut guilds: HashMap<String, (Value, Option<HashMap<String, u64>>)> = HashMap::new();
    for c in list {
        let (object, g) = match c {
            Change::Rule { object, guild, .. } => (Some(object), Some(guild)),
            Change::Name { object, .. } => (Some(object), None),
            Change::Rank { guild, .. } => (None, Some(guild)),
        };
        if let Some(o) = object.filter(|o| !held.contains_key(*o)) {
            held.insert(o.clone(), read_object(client, o).await?);
        }
        if let Some(g) = g.filter(|g| !guilds.contains_key(*g)) {
            let v = client.infra_entity("guild", g).await?.get("Guild").cloned().ok_or_else(|| format!("{g} could not be read"))?;
            guilds.insert(g.clone(), (v, members(g)));
        }
    }
    // A rank is read from the chain, not the snapshot: it is about to change.
    let mut ranks: HashMap<String, u64> = HashMap::new();
    for c in list {
        match c {
            Change::Rank { guild, player, .. } => {
                let (g, rank) = signer::guild_rank_of(client, player).await;
                if g != *guild {
                    p.problems.push(format!("{player} is not in {guild}"));
                }
                if text(&guilds[guild].0, "owner") == *player {
                    p.problems.push(format!("{player} owns {guild}"));
                }
                ranks.insert(player.clone(), rank.unwrap_or(0));
            }
            Change::Name { player, on: true, .. } if client.entity("player", player).await.is_err() => p.problems.push(format!("{player} could not be read")),
            _ => {}
        }
    }
    let said = messages(list, &held, &ranks)?;
    let mut touched: HashMap<String, u64> = HashMap::new();
    for (o, _, _, b) in &said {
        *touched.entry(o.clone()).or_default() |= b;
    }
    let mut by: HashMap<String, signer::Signer> = HashMap::new();
    for (o, b) in touched {
        match setter(client, &o, b).await? {
            Resolution::Held(s) => {
                by.insert(o, s);
            }
            n => p.problems.push(n.needs_words().unwrap_or_else(|| format!("nobody of yours may change {o}"))),
        }
    }
    if said.len() > MOST {
        p.problems.push(format!("{} changes are too many for one signature; do it in parts", said.len()));
    }
    for (o, type_url, payload, _) in said {
        if let Some(s) = by.get(&o) {
            p.msgs.push(Msg { type_url, payload, signer: s.clone() });
        }
    }
    for c in list {
        effect(&mut p, c, list, &held, &guilds, &ranks);
    }
    p.warnings.sort();
    p.warnings.dedup();
    Ok(p)
}

/// What one change does to people, and what is worth knowing first.
fn effect(p: &mut Plan, c: &Change, list: &[Change], held: &HashMap<String, Held>, guilds: &HashMap<String, (Value, Option<HashMap<String, u64>>)>, ranks: &HashMap<String, u64>) {
    match c {
        Change::Rule { object, guild, right, rank } => {
            let rows = held[object].rules.get(guild).cloned().unwrap_or_default();
            let Some(x) = table_of(object).ok().and_then(|t| t.iter().find(|x| x.key == right)) else { return };
            let from = reach(&rows, x.bits);
            if from == *rank {
                return;
            }
            let (g, all) = &guilds[guild];
            let (gains, loses) = all.as_ref().map(|r| moved(r, from, *rank)).unwrap_or_default();
            p.effects.push(json!({ "kind": "rule", "object": object, "guild": guild, "right": right, "from": from.min(FAR), "to": (*rank).min(FAR), "gains": people(&gains), "loses": people(&loses), "read": all.is_some() }));
            let entry = num(g.get("entryRank"));
            if *rank > from && *rank >= entry && GRAVE.contains(&right.as_str()) {
                p.warnings.push("anyone who joins gets this".into());
            }
            let sold = num(g.get("rankPurchaseMinimumRank"));
            if *rank > from && sold > 0 && *rank >= sold && *rank < entry {
                p.warnings.push(format!("rank {sold} is for sale, and has this"));
            }
            let other = x.needs & !x.bits;
            let spend = list.iter().find_map(|o| match o {
                Change::Rule { object: a, guild: b, right, rank } if right == "spend" && a == object && b == guild => Some(*rank),
                _ => None,
            });
            if other != 0 && *rank > 0 && spend.unwrap_or_else(|| reach(&rows, other)) < *rank {
                p.warnings.push("making tokens spends the treasury as well: it needs that right too".into());
            }
            if right == "entry" && *rank > 0 {
                p.warnings.push("changing the entry station also needs CONNECT on that station".into());
            }
        }
        Change::Name { object, player, right, on } => {
            let Ok(b) = bits_of(object, right) else { return };
            let has = held[object].names.iter().find(|(w, _)| w == player).map_or(0, |(_, v)| *v);
            if (has & b == b) == *on && (*on || has & b == 0) {
                return;
            }
            p.effects.push(json!({ "kind": "name", "object": object, "player": player, "name": crate::mcp::feed::name_of(player), "right": right, "on": on }));
            if *on && right == "admin" {
                p.warnings.push(if kind(object) == Some(ObjectKind::Guild) { "an admin can change the owner".into() } else { "an admin can give these rights to others".into() });
            }
        }
        Change::Rank { guild, player, rank } => {
            let from = ranks.get(player).copied().unwrap_or(0);
            if from != *rank {
                p.effects.push(json!({ "kind": "rank", "guild": guild, "player": player, "name": crate::mcp::feed::name_of(player), "from": from, "to": rank }));
            }
        }
    }
}

fn review_key(msgs: &[Msg]) -> String {
    let said: Vec<Value> = msgs.iter().map(|m| json!([m.type_url, m.payload, m.signer.player_id(), m.signer.index()])).collect();
    hex::encode(Sha256::digest(json!(said).to_string().as_bytes()))
}

/// Pure: messages of one signer together, signers in the order first met: one
/// transaction each.
fn by_signer(msgs: &[Msg]) -> Vec<(signer::Signer, Vec<(String, Value)>)> {
    let mut out: Vec<(signer::Signer, Vec<(String, Value)>)> = Vec::new();
    for m in msgs {
        match out.iter_mut().find(|(s, _)| s.index() == m.signer.index()) {
            Some((_, l)) => l.push((m.type_url.to_string(), m.payload.clone())),
            None => out.push((m.signer.clone(), vec![(m.type_url.to_string(), m.payload.clone())])),
        }
    }
    out
}

pub async fn preview(asked: &Value) -> Result<Value, String> {
    let p = plan(&CosmosClient::new(), &changes(asked)?).await?;
    Ok(json!({
        "ok": p.problems.is_empty() && !p.msgs.is_empty(), "problems": p.problems, "warnings": p.warnings, "effects": p.effects, "messages": p.msgs.len(),
        "signers": by_signer(&p.msgs).iter().map(|(s, _)| s.json()).collect::<Vec<_>>(), "review_key": review_key(&p.msgs),
    }))
}

static SIGNING: std::sync::LazyLock<tokio::sync::Mutex<()>> = std::sync::LazyLock::new(|| tokio::sync::Mutex::new(()));

/// Sign what was reviewed: planned again, refused if it would sign anything else.
pub async fn execute(app: &tauri::AppHandle, asked: &Value, reviewed: &str) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let list = changes(asked)?;
    let p = plan(&CosmosClient::new(), &list).await?;
    if !p.problems.is_empty() || p.msgs.is_empty() {
        return Err(if p.msgs.is_empty() && p.problems.is_empty() { "it is so already".into() } else { format!("refused: {}", p.problems.join("; ")) });
    }
    if review_key(&p.msgs) != reviewed {
        return Err("What this would sign has changed. Review it again.".into());
    }
    let about = match &list[0] {
        Change::Rule { object, .. } | Change::Name { object, .. } => object.clone(),
        Change::Rank { guild, .. } => guild.clone(),
    };
    let groups = by_signer(&p.msgs);
    let (n, of) = (p.effects.len(), groups.len());
    let mut done = 0usize;
    let run = async {
        for (s, msgs) in groups {
            let tx = crate::mcp::tx_retry::sign_once_coded_many(app, s.index(), msgs, format!("access:{about}")).await.map_err(|(e, _)| e)?;
            crate::mcp::contribution::executed(&tx).await?;
            done += 1;
        }
        Ok::<(), String>(())
    };
    let res = crate::mcp::feed::reported("Access", crate::mcp::feed::Severity::Notice, run, |_| {
        let l = crate::mcp::feed::FeedLine::acting(format!("{n} access change{} on {about}", if n == 1 { "" } else { "s" })).sev(crate::mcp::feed::Severity::Notice).naming_ids();
        match crate::mcp::feed::Ref::of_id(&about) {
            Some(r) => l.about(r),
            None => l,
        }
    })
    .await;
    crate::mcp::infra::invalidate_all();
    match res {
        Ok(()) => Ok(json!({ "ok": true, "signed": done })),
        Err(e) if done == 0 => Err(e),
        Err(e) => Ok(json!({ "ok": false, "signed": done, "of": of, "error": e })),
    }
}

/// A player as Access needs them: their name, and their rank in `guild`.
pub async fn player(guild: &str, id: &str) -> Result<Value, String> {
    if kind(id) != Some(ObjectKind::Player) {
        return Err(format!("'{id}' is not a player"));
    }
    let client = CosmosClient::new();
    client.entity("player", id).await.map_err(|e| format!("{id} could not be read: {e}"))?;
    let (g, rank) = signer::guild_rank_of(&client, id).await;
    Ok(json!({ "ok": true, "player": id, "name": crate::mcp::feed::name_of(id), "rank": if g == guild { rank } else { None }, "guild": g, "guild_name": crate::guild_directory::guild_name(&g) }))
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn mcp_access(guild: Option<String>) -> Result<Value, String> {
    self::guild(guild).await
}
#[tauri::command]
pub async fn mcp_access_station(station: String, guild: Option<String>) -> Result<Value, String> {
    self::station(&station, guild).await
}
#[tauri::command]
pub async fn mcp_access_player(guild: String, player: String) -> Result<Value, String> {
    self::player(&guild, &player).await
}
#[tauri::command]
pub async fn mcp_access_preview(changes: Value) -> Result<Value, String> {
    preview(&changes).await
}
#[tauri::command]
pub async fn mcp_access_set(app: tauri::AppHandle, window: tauri::WebviewWindow, changes: Value, reviewed: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    execute(&app, &changes, &reviewed).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn held(rules: &[(&str, u64, u64)], names: &[(&str, u64)]) -> Held {
        let mut h = Held { names: names.iter().map(|(w, b)| (w.to_string(), *b)).collect(), ..Default::default() };
        for (g, p, r) in rules {
            h.rules.entry(g.to_string()).or_default().push((*p, *r));
        }
        h
    }

    #[test]
    fn a_pair_of_flags_reaches_as_far_as_the_tighter() {
        let rows = [(bits::GUILD_TOKEN_MINT, 50), (bits::TOKEN_TRANSFER, 5)];
        assert_eq!(reach(&rows, bits::GUILD_TOKEN_MINT), 50);
        assert_eq!(reach(&rows, bits::GUILD_TOKEN_MINT | bits::TOKEN_TRANSFER), 5);
        assert_eq!(reach(&rows[..1], bits::GUILD_TOKEN_MINT | bits::TOKEN_TRANSFER), 0, "half a right is none");
        assert_eq!(reach(&rows, 0), 0);
    }

    #[test]
    fn who_a_rule_gains_and_loses_is_by_rank_best_first() {
        let r: HashMap<String, u64> = [("1-12", 1), ("1-61", 2), ("1-9", 50), ("1-322", 8), ("1-5", 50), ("1-7", 101)].map(|(a, b)| (a.to_string(), b)).into();
        assert_eq!(moved(&r, 5, 50), (vec!["1-322".into(), "1-5".into(), "1-9".into()], vec![]));
        assert_eq!(moved(&r, 50, 0).1.len(), 5);
        assert_eq!(moved(&r, 0, ANY_RANK).0.len(), 6);
        assert_eq!(counted(&r), [(1, 1), (2, 1), (8, 1), (50, 2), (101, 1)]);
    }

    #[test]
    fn rights_at_one_rank_on_one_object_are_one_message_and_nothing_is_signed_twice() {
        let h = HashMap::from([("0-9".to_string(), held(&[("0-9", bits::UPDATE, 5)], &[("1-7", bits::TOKEN_TRANSFER | bits::ADMIN)])), ("4-1".to_string(), Held::default())]);
        let asked = json!([
            { "kind": "rule", "object": "0-9", "guild": "0-9", "right": "members", "rank": 50 },
            { "kind": "rule", "object": "0-9", "guild": "0-9", "right": "power", "rank": 50 },
            { "kind": "rule", "object": "0-9", "guild": "0-9", "right": "profile", "rank": 5 },
            { "kind": "rule", "object": "4-1", "guild": "0-9", "right": "connect", "rank": "all" },
            { "kind": "name", "object": "0-9", "player": "1-7", "right": "spend", "on": true },
            { "kind": "name", "object": "0-9", "player": "1-7", "right": "admin", "on": false },
        ]);
        let m = messages(&changes(&asked).unwrap(), &h, &HashMap::new()).unwrap();
        assert_eq!(m.len(), 3, "{m:?}");
        assert_eq!(m[0].2, json!({ "objectId": "0-9", "guildId": "0-9", "permission": (bits::GUILD_MEMBERSHIP | bits::SOURCE_ALLOCATION).to_string(), "rank": "50" }));
        assert_eq!((m[1].0.as_str(), m[1].2["rank"].as_str()), ("4-1", Some("18446744073709551615")));
        assert_eq!((m[2].1, m[2].2["permissions"].as_str()), (REVOKE, Some("2")));
    }

    #[test]
    fn half_set_pairs_are_made_whole_and_nobody_is_a_revoke() {
        let h = HashMap::from([("0-9".to_string(), held(&[("0-9", bits::TOKEN_DEFUSE, 5)], &[]))]);
        let rule = |rank: u64| vec![Change::Rule { object: "0-9".into(), guild: "0-9".into(), right: "unstake".into(), rank }];
        let m = messages(&rule(5), &h, &HashMap::new()).unwrap();
        assert_eq!(m[0].3, bits::TOKEN_MIGRATE);
        let m = messages(&rule(0), &h, &HashMap::new()).unwrap();
        assert_eq!((m[0].1, m[0].3), (RANK_REVOKE, bits::TOKEN_DEFUSE));
    }

    #[test]
    fn a_page_cannot_ask_for_what_the_chain_would_ignore() {
        for bad in [
            json!([{ "kind": "rule", "object": "0-9", "guild": "0-9", "right": "admin", "rank": 5 }]),
            json!([{ "kind": "rule", "object": "0-9", "guild": "0-9", "right": "connect", "rank": 5 }]),
            json!([{ "kind": "rule", "object": "1-9", "guild": "0-9", "right": "members", "rank": 5 }]),
            json!([{ "kind": "rule", "object": "0-9", "guild": "1-9", "right": "members", "rank": 5 }]),
            json!([{ "kind": "rule", "object": "0-9", "guild": "0-9", "right": "members" }]),
            json!([{ "kind": "name", "object": "4-1", "player": "0-1", "right": "cap", "on": true }]),
            json!([{ "kind": "rank", "guild": "0-9", "player": "1-9", "rank": 0 }]),
            json!([]),
        ] {
            assert!(changes(&bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn every_message_encodes_against_the_chain_schema() {
        let all: Vec<Value> = GUILD.iter().map(|x| ("0-9", x.key)).chain(STATION.iter().map(|x| ("4-1", x.key))).chain(DEPOT.iter().map(|x| ("12-1", x.key))).flat_map(|(o, k)| [
            json!({ "kind": "rule", "object": o, "guild": "0-9", "right": k, "rank": "all" }), json!({ "kind": "name", "object": o, "player": "1-7", "right": k, "on": true })]).collect();
        let mut m = messages(&changes(&json!(all)).unwrap(), &HashMap::new(), &HashMap::new()).unwrap();
        let h = HashMap::from([("4-1".to_string(), held(&[("0-9", bits::UPDATE, 5)], &[("1-7", bits::UPDATE)]))]);
        m.extend(messages(&changes(&json!([{ "kind": "rule", "object": "4-1", "guild": "0-9", "right": "cap", "rank": 0 }, { "kind": "name", "object": "4-1", "player": "1-7", "right": "cap", "on": false },
            { "kind": "rank", "guild": "0-9", "player": "1-7", "rank": 5 }])).unwrap(), &h, &HashMap::new()).unwrap());
        assert_eq!(m.iter().map(|x| x.1).collect::<std::collections::HashSet<_>>().len(), 5);
        for (_, t, p, _) in m {
            crate::mcp::guild_admin::tests::assert_encodes(t, &p);
        }
    }

    /// Reads the live chain and signs nothing: `cargo test -- --ignored the_live_access --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn the_live_access_reads() {
        let c = CosmosClient::new();
        for o in ["0-1", "0-5", "4-12", "4-1"] {
            let h = read_object(&c, o).await.unwrap();
            println!("{o} rules {:?} names {}", h.rules, h.names.len());
            println!("   {}", rights_json(table_of(o).unwrap(), h.rules.values().next().map_or(&[][..], |v| v.as_slice())));
        }
    }
}
