//! Running a substation: the stations a player may administer, and the
//! per-player connection cap (chain v0.23, `MsgSubstationUpdateConnectionCapacityMaximum`).
//!
//! The share (keeper `grid_context.go` `UpdateSubstationConnectionCapacity`):
//!   share = floor(max(usable − load, 0) / max(connectionCount, 1))
//!   then min(share, maximum) when maximum > 0
//! where usable is [`crate::mcp::guild_power::substation_usable`]. So the cap
//! is a CEILING, never a guarantee: it keeps every connection's share steady
//! while the station has more than it needs (a new connection no longer
//! dilutes everyone), but it cannot raise a share the station cannot fund.
//! 0 removes the cap. The chain re-derives the share in the same transaction.
//!
//! Lowering it can knock connected players offline while the station still
//! has surplus — the preview names who, from the local snapshot.
//!
//! Permissions (keeper `CanUpdateConnectionCapacityMaximumBy`): the station
//! must be accepting connections (not closing), and `PermUpdate` on the
//! signing key AND as standing on the station — see [`standing_of`]. Free:
//! no charge, no proof.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::founders::Signer;
use crate::mcp::guild_admin::bits;
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::send_guard::signer_lacks;

pub const TYPE_URL: &str = "/structs.structs.MsgSubstationUpdateConnectionCapacityMaximum";

/// `op` names the MCP tool and the Terminal accept.
pub const ACTIONS: &[&str] = &["connection_max"];

/// One substation action, ready to preview or sign.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub type_url: &'static str,
    pub payload: Value,
    pub key_bits: u64,
    pub summary: String,
    /// The new cap in mW; 0 = unlimited.
    pub maximum: u64,
}

/// `value` in mW, a whole number, 0 allowed (= unlimited).
fn maximum_arg(args: &Value) -> Result<u64, String> {
    match args.get("value") {
        Some(Value::Number(n)) => n.as_u64().ok_or_else(|| "value must be a whole number of mW (0 = unlimited)".into()),
        Some(Value::String(s)) => s
            .trim()
            .parse()
            .map_err(|_| format!("value must be a whole number of mW (0 = unlimited), not '{s}'")),
        _ => Err("value is required: the per-player maximum in mW, 0 for unlimited".into()),
    }
}

/// "7.42KW" — mW on the game's power ladder, for summaries.
pub fn fmt_mw(mw: u64) -> String {
    crate::mcp::tools::format::format_power(mw as f64)
}

/// Pure: validate and build the message.
pub fn plan(substation_id: &str, action: &str, args: &Value) -> Result<Plan, String> {
    match crate::mcp::types::ObjectId::parse(substation_id) {
        Ok(o) if o.kind == crate::mcp::types::ObjectKind::Substation => {}
        _ => return Err(format!("'{substation_id}' is not a substation id (they look like 4-12)")),
    }
    match action {
        "connection_max" => {
            let maximum = maximum_arg(args)?;
            Ok(Plan {
                type_url: TYPE_URL,
                // uint64 travels as a string, like every other u64 payload.
                payload: json!({ "substationId": substation_id, "connectionCapacityMaximum": maximum.to_string() }),
                key_bits: bits::UPDATE,
                summary: if maximum == 0 {
                    format!("Remove {substation_id}'s per-player cap")
                } else {
                    format!("Cap each player on {substation_id} at {}", fmt_mw(maximum))
                },
                maximum,
            })
        }
        other => Err(format!("unknown substation action '{other}' (one of: {})", ACTIONS.join(", "))),
    }
}

/// The keeper's per-connection share. `usable` is already net of load
/// ([`crate::mcp::guild_power::substation_usable`]).
pub fn share_of(usable: f64, connection_count: u64, maximum: u64) -> u64 {
    share_from_usable(usable.max(0.0) as u128, connection_count, maximum)
}

fn share_from_usable(usable: u128, connection_count: u64, maximum: u64) -> u64 {
    let share = (usable / connection_count.max(1) as u128) as u64;
    if maximum > 0 { share.min(maximum) } else { share }
}

/// Who stands to administer an object, as the keeper decides it
/// (`permissionCheck`, v0.23) — everything after the signing key's own bits,
/// which [`signer_lacks`] checks. The one rights reader is
/// [`crate::mcp::signer::Rights`]; this names its answer. `Some(reason)` =
/// allowed.
pub fn standing_of(r: &crate::mcp::signer::Rights, need: u64) -> Option<&'static str> {
    use crate::mcp::signer::Via;
    r.grants(need).map(|via| match via {
        Via::Owner => "you own it",
        Via::GuildOwner => "you own the guild that owns it",
        Via::Direct => "you hold a direct grant on it",
        Via::Rank { .. } | Via::Member { .. } => "your guild rank grants it",
    })
}

/// One player connected to the station: id, own capacity, draw (mW).
pub type Connected = (String, u64, u64);

/// Pure: who is powered now and would not be at `new_share` — a player is
/// online while draw ≤ own capacity + the station's share.
pub fn knocked_offline(players: &[Connected], current_share: u64, new_share: u64) -> Vec<String> {
    if new_share >= current_share {
        return Vec::new();
    }
    players
        .iter()
        .filter(|(_, own, draw)| {
            let required_share = draw.saturating_sub(*own);
            required_share <= current_share && required_share > new_share
        })
        .map(|(id, _, _)| id.clone())
        .collect()
}

/// Every player the local snapshot has on `substation_id`. `None` when the
/// snapshot is not ready (the caller says it could not check).
fn connected_players(substation_id: &str) -> Option<Vec<Connected>> {
    crate::mcp::perception::with_snapshot(|s| {
        s.players
            .iter()
            .filter(|(_, row)| {
                row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()) == Some(substation_id)
            })
            .filter_map(|(pid, _)| {
                let own = s.grid_attr(pid, "capacity")?;
                let draw = s.grid_attr(pid, "load")?.checked_add(s.grid_attr(pid, "structsLoad")?)?;
                Some((pid.clone(), own, draw))
            })
            .collect()
    })
}

/// What the connected players take THROUGH a station: for each, the part of its
/// draw its own capacity does not cover, never more than the share the station
/// pays it. This is a station's real load: an uncapped station hands every
/// connection the same share whether or not anyone uses it. Pure.
pub fn drawn_through(players: &[Connected], share: u64) -> u64 {
    players.iter().map(|(_, own, draw)| draw.saturating_sub(*own).min(share)).fold(0u64, u64::saturating_add)
}

/// The stations the players we hold keys for are connected to, with how many
/// of them sit on each (local snapshot). Empty while the snapshot is not ready.
fn held_stations() -> Vec<(String, usize)> {
    let held: Vec<String> = crate::mcp::signer::held().into_iter().map(|h| h.player_id).collect();
    crate::mcp::perception::with_snapshot(|s| {
        let mut out: Vec<(String, usize)> = Vec::new();
        for pid in &held {
            let Some(sub) = s.players.get(pid).and_then(|row| row.get("substationId").or_else(|| row.get("substation_id"))).and_then(|v| v.as_str()) else { continue };
            if !sub.starts_with("4-") {
                continue;
            }
            match out.iter_mut().find(|(id, _)| id == sub) {
                Some(hit) => hit.1 += 1,
                None => out.push((sub.to_string(), 1)),
            }
        }
        out
    })
    .unwrap_or_default()
}

/// Apply the existing share preview to the connections present in this snapshot.
fn power_impact(players: &mut [Connected], current_share: u64, new_share: u64) -> Value {
    players.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    let still_short = players.iter()
        .filter(|(_, own, draw)| draw.saturating_sub(*own) > current_share.max(new_share))
        .map(|(id, _, _)| id).collect::<Vec<_>>();
    json!({
        "assessed": players.len(),
        "losing": knocked_offline(players, current_share, new_share),
        "regaining": knocked_offline(players, new_share, current_share),
        "still_short": still_short,
    })
}

/// The station's numbers, from its LCD entity.
struct Station {
    owner: String,
    closing: bool,
    capacity: f64,
    load: f64,
    count: u64,
    share: u64,
    maximum: u64,
}

impl Station {
    fn of(v: &Value) -> Self {
        let g = |k: &str| num(v.pointer(&format!("/gridAttributes/{k}")));
        let whole = |key: &str| v["gridAttributes"][key].as_u64()
            .or_else(|| v["gridAttributes"][key].as_str()?.parse::<u64>().ok()).unwrap_or(0);
        let s = v.get("Substation").unwrap_or(v);
        Self {
            owner: s.get("owner").and_then(|o| o.as_str()).unwrap_or("").to_string(),
            closing: crate::mcp::tools::board_pages::substation_deletion_pending(v),
            capacity: g("capacity"),
            load: g("load"),
            count: whole("connectionCount"),
            share: whole("connectionCapacity"),
            maximum: whole("connectionCapacityMaximum"),
        }
    }
    fn usable(&self) -> f64 {
        crate::mcp::guild_power::substation_usable(self.capacity, self.load)
    }
    /// What each connection would get with no cap at all.
    fn uncapped(&self) -> u64 {
        share_of(self.usable(), self.count, 0)
    }
}

/// A station as one card says it: its own name (none when the chain has none),
/// what it can put out, what goes through it, and what each connection gets.
pub struct Figures {
    pub name: Option<String>,
    pub usable_mw: f64,
    /// Drawn by the players on it plus what it gives on; `None` = not read.
    pub load_mw: Option<f64>,
    pub share_mw: u64,
    pub connections: u64,
}

/// [`Figures`] of the station `id` from its LCD entity, by the same rules as
/// [`table`]. `gridAttributes.load` is only what a station ALLOCATES on (0 for
/// 4-1, which 5,000 players draw 23 MW through) and `connectionCapacity` is one
/// connection's share, so neither is the station's load or its capacity.
pub fn figures(id: &str, v: &Value) -> Figures {
    figures_with(v, on_stations().map(|mut all| all.remove(id).unwrap_or_default()))
}

fn figures_with(v: &Value, here: Option<Vec<On>>) -> Figures {
    let st = Station::of(v);
    // Players the snapshot does not hold yet are unread, never a draw of 0.
    let drawn = here.filter(|on| !on.is_empty() || st.count == 0).map(|on| {
        let on: Vec<Connected> = on.into_iter().map(|p| (p.player, p.own, p.draw)).collect();
        drawn_through(&on, st.share)
    });
    Figures {
        name: v.pointer("/Substation/name").and_then(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty()).map(String::from),
        usable_mw: crate::mcp::guild_power::substation_usable(st.capacity, 0.0),
        load_mw: drawn.map(|d| d as f64 + st.load),
        share_mw: st.share,
        connections: st.count,
    }
}

/// What a station can still give to one more agreement or allocation: the
/// keeper's `GetAvailableCapacity` (`substation_cache.go`): 90% of what comes
/// in, less what it already allocates on, and nothing while it is closing.
/// Pure, in whole milliwatts.
pub fn left_to_give(capacity_mw: f64, load_mw: f64, closing: bool) -> f64 {
    if closing { 0.0 } else { crate::mcp::guild_power::substation_usable(capacity_mw, load_mw) }
}

/// The same, for a station by id (the shared infra cache). `None` when the
/// station cannot be read: a reader then says nothing rather than guessing.
pub async fn station_left(client: &CosmosClient, substation_id: &str) -> Option<f64> {
    if !substation_id.starts_with("4-") {
        return None;
    }
    let v = client.infra_entity("substation", substation_id).await.ok()?;
    let st = Station::of(&v);
    Some(left_to_give(st.capacity, st.load, st.closing))
}

/// The guild most of `guilds` name (each entry is one connected player's
/// guild id, empty for none): who a station serves. Ties go to the lower id,
/// so the answer never flips between reads. Pure.
pub fn serving_guild<'a>(guilds: impl Iterator<Item = &'a str>) -> Option<(String, usize, usize)> {
    let mut count: std::collections::BTreeMap<&str, usize> = std::collections::BTreeMap::new();
    let mut total = 0usize;
    for g in guilds {
        total += 1;
        if !g.is_empty() {
            *count.entry(g).or_insert(0) += 1;
        }
    }
    let (best, n) = count.into_iter().fold(None, |acc: Option<(&str, usize)>, (g, n)| match acc {
        Some((_, m)) if m >= n => acc,
        _ => Some((g, n)),
    })?;
    Some((best.to_string(), n, total))
}

/// Who a station belongs to and who sits on it, for a row that names one
/// ("TO 4-9" says nothing; its owner and the guild it powers do): the owner
/// by name where one is known, and the guild most of its connected players
/// are in (local snapshot). Only what is known is set.
pub async fn station_who(client: &CosmosClient, substation_id: &str) -> Value {
    let mut out = json!({});
    let Ok(v) = client.infra_entity("substation", substation_id).await else { return out };
    let st = Station::of(&v);
    if !st.owner.is_empty() {
        out["owner"] = json!(st.owner);
        let name = if st.owner.starts_with("0-") {
            crate::guild_directory::guild_name(&st.owner)
        } else {
            Some(crate::mcp::feed::name_of(&st.owner)).filter(|n| !n.trim().is_empty() && *n != st.owner)
        };
        if let Some(n) = name {
            out["owner_name"] = json!(n);
        }
    }
    out["closing"] = json!(st.closing);
    let served = crate::mcp::perception::with_snapshot(|s| {
        let on: Vec<String> = s
            .players
            .values()
            .filter(|row| row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()) == Some(substation_id))
            .map(|row| row.get("guildId").or_else(|| row.get("guild_id")).and_then(|g| g.as_str()).unwrap_or("").to_string())
            .collect();
        serving_guild(on.iter().map(String::as_str))
    })
    .flatten();
    if let Some((guild, members, read)) = served {
        if let Some(n) = crate::guild_directory::guild_name(&guild) {
            out["guild_name"] = json!(n);
        }
        out["guild_id"] = json!(guild);
        out["guild_members"] = json!(members);
        out["players_read"] = json!(read);
    }
    out
}

// ── Every station, and the guilds that live on it ────────────────────────────

/// Pure: station → the guilds (`(id, name)`) whose ENTRY it is, from the
/// chain's guild rows: where a member who joins lands
/// (`guild_membership_cache.go` GetSubstationId).
pub fn entries_of(guilds: &[Value]) -> std::collections::HashMap<String, Vec<String>> {
    let mut out: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for g in guilds {
        let at = |k: &str| g.get(k).and_then(|v| v.as_str()).unwrap_or("");
        let (id, sub) = (at("id"), Some(at("entrySubstationId")).filter(|s| !s.is_empty()).unwrap_or(at("entry_substation_id")));
        if id.starts_with("0-") && sub.starts_with("4-") {
            out.entry(sub.to_string()).or_default().push(id.to_string());
        }
    }
    out
}

/// One connected player as a station's page counts it.
#[derive(Clone, Debug, PartialEq)]
pub struct On {
    pub player: String,
    pub guild: String,
    pub own: u64,
    pub draw: u64,
}

impl On {
    /// The share it needs when `share` does not cover it.
    pub fn short(&self, share: u64) -> Option<u64> {
        dark_need(self.draw as f64, self.own as f64, share as f64).map(|n| n as u64)
    }
}

/// Every player the snapshot has on a station, by station: ONE pass over the
/// roster however many stations are asked about. `None` while not loaded.
pub fn on_stations() -> Option<std::collections::HashMap<String, Vec<On>>> {
    crate::mcp::perception::with_snapshot(|s| {
        if s.players.is_empty() {
            return None;
        }
        let at = |row: &Value, a: &str, b: &str| row.get(a).or_else(|| row.get(b)).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let mut out: std::collections::HashMap<String, Vec<On>> = std::collections::HashMap::new();
        for (pid, row) in s.players.iter() {
            let sub = at(row, "substationId", "substation_id");
            if !sub.starts_with("4-") {
                continue;
            }
            let g = |k: &str| s.grid_attr(pid, k).unwrap_or(0);
            out.entry(sub).or_default().push(On {
                player: pid.clone(),
                guild: at(row, "guildId", "guild_id"),
                own: g("capacity"),
                draw: g("load").saturating_add(g("structsLoad")),
            });
        }
        Some(out)
    })
    .flatten()
}

/// Pure: the guilds on a station, the most members first: `(guild id, members,
/// members with no power)`. The guildless are under an empty id.
pub fn guilds_on(on: &[On], share: u64) -> Vec<(String, usize, usize)> {
    let mut by: std::collections::BTreeMap<&str, (usize, usize)> = std::collections::BTreeMap::new();
    for p in on {
        let row = by.entry(p.guild.as_str()).or_insert((0, 0));
        row.0 += 1;
        row.1 += p.short(share).is_some() as usize;
    }
    let mut out: Vec<_> = by.into_iter().map(|(g, (n, d))| (g.to_string(), n, d)).collect();
    out.sort_by(|a, b| a.0.is_empty().cmp(&b.0.is_empty()).then(b.1.cmp(&a.1)).then(a.0.cmp(&b.0)));
    out
}

pub(crate) fn guild_word(id: &str) -> Value {
    json!({ "id": id, "name": crate::guild_directory::guild_name(id) })
}

/// An owner (a player or a guild) by name; `null` when none is known.
pub(crate) fn owner_word(id: &str) -> Value {
    if id.starts_with("0-") {
        return json!(crate::guild_directory::guild_name(id));
    }
    let n = crate::mcp::feed::name_of(id);
    if n.trim().is_empty() || n == id { Value::Null } else { json!(n) }
}

/// Every station on the chain: whose it is, which guilds it is the entry of,
/// which guilds live on it, and what it carries. THE read behind every place a
/// station is named (Energy ▸ Stations, a picker, a guild's dossier).
pub async fn table(client: &CosmosClient) -> Result<Vec<Value>, String> {
    let rows = client.infra_list("substation", "Substation").await?;
    let entries = entries_of(&client.infra_list("guild", "Guild").await.unwrap_or_default());
    // Thousands of players against thousands of ours: a set, never a scan.
    let held: std::collections::HashSet<String> = crate::mcp::signer::held().into_iter().map(|h| h.player_id).collect();
    let guilds: Vec<String> = crate::mcp::signer::held_guilds(client).await.into_iter().map(|g| g.guild_id).collect();
    let on = on_stations();
    let ids: Vec<String> = rows.iter().filter_map(|r| r.get("id").and_then(|v| v.as_str()).map(String::from)).collect();
    let c = client.clone();
    let read: std::collections::HashMap<String, Value> = crate::mcp::loop_util::map_concurrent(ids.clone(), 8, move |id| {
        let c = c.clone();
        async move { (id.clone(), c.infra_entity("substation", &id).await.unwrap_or(Value::Null)) }
    })
    .await
    .into_iter()
    .collect();
    let mut out: Vec<Value> = rows.iter().zip(&ids).map(|(listed, id)| {
        let entity = read.get(id).filter(|v| !v.is_null());
        let v = entity.unwrap_or(listed);
        let st = Station::of(v);
        let name = v.pointer("/Substation/name").or_else(|| listed.get("name")).and_then(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty());
        let entry = entries.get(id).cloned().unwrap_or_default();
        let mut row = json!({
            "id": id, "name": name, "owner": st.owner, "owner_name": owner_word(&st.owner), "closing": st.closing,
            "entry_of": entry.iter().map(|g| guild_word(g)).collect::<Vec<_>>(),
            // Ours to run: one of our accounts owns it, or owns the guild that does.
            "ours": held.contains(&st.owner) || guilds.contains(&st.owner),
        });
        // R3: its picture as set (NAME · PICTURE opens with it); absent when none is set.
        if let Some(pfp) = v.pointer("/Substation/pfp").or_else(|| listed.get("pfp")).and_then(|n| n.as_str()).map(str::trim).filter(|n| !n.is_empty()) {
            row["pfp"] = json!(pfp);
        }
        // A station that could not be read is listed with no figures: unread, never 0.
        if entity.is_some() {
            let more = json!({
                "capacity_mw": st.capacity, "load_mw": st.load, "usable_mw": st.usable(),
                "usable_total_mw": crate::mcp::guild_power::substation_usable(st.capacity, 0.0),
                "share_mw": st.share, "uncapped_share_mw": st.uncapped(), "connections": st.count, "connection_max_mw": st.maximum,
            });
            row.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        }
        if let Some(all) = on.as_ref() {
            let none = Vec::new();
            let here = all.get(id).unwrap_or(&none);
            let gs = guilds_on(here, st.share);
            let connected: Vec<Connected> = here.iter().map(|p| (p.player.clone(), p.own, p.draw)).collect();
            row["players_read"] = json!(here.len());
            row["dark"] = json!(here.iter().filter(|p| p.short(st.share).is_some()).count());
            let need = here.iter().filter_map(|p| p.short(st.share)).max();
            row["dark_need_mw"] = json!(need);
            // What the station itself has to be given before the last of them is lit.
            if let Some(n) = need {
                row["dark_give_mw"] = json!(give_for(&st, n));
            }
            row["drawn_mw"] = json!(drawn_through(&connected, st.share));
            row["hungriest_mw"] = json!(crate::mcp::power_outlook::hungriest(here, st.share));
            row["yours"] = json!(here.iter().filter(|p| held.contains(&p.player)).count());
            row["guild_count"] = json!(gs.iter().filter(|g| !g.0.is_empty()).count());
            row["guilds"] = json!(gs.iter().take(60).map(|(g, n, d)| json!({ "id": g, "name": crate::guild_directory::guild_name(g), "members": n, "dark": d })).collect::<Vec<_>>());
        }
        row
    }).collect();
    out.sort_by_key(|r| r["id"].as_str().and_then(|i| i.strip_prefix("4-")?.parse::<u64>().ok()).unwrap_or(u64::MAX));
    Ok(out)
}

/// What a change to a station does to everyone on it: its share before and
/// after, who loses power and who comes back (named up to 20, always counted).
/// `capacity`/`load`/`connections` are the change, `leaving` those who go.
pub fn shift(v: &Value, id: &str, capacity: f64, load: f64, connections: i64, leaving: &[String], cap: Option<u64>) -> Value {
    let st = Station::of(v);
    let count = st.count.saturating_add_signed(connections);
    let usable = crate::mcp::guild_power::substation_usable((st.capacity + capacity).max(0.0), (st.load + load).max(0.0));
    let after = share_of(usable, count, cap.unwrap_or(st.maximum));
    let mut out = json!({ "id": id, "connections": st.count, "connections_after": count, "share_mw": st.share, "share_after_mw": after,
        "capped": st.maximum > 0 && after >= st.maximum });
    if let Some(mut on) = connected_players(id) {
        on.retain(|(p, _, _)| !leaving.contains(p));
        let impact = power_impact(&mut on, st.share, after);
        for k in ["losing", "regaining", "still_short"] {
            let ids: Vec<String> = impact[k].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            out[k] = json!({ "count": ids.len(), "players": ids.iter().take(20).map(|p| json!({ "id": p, "name": crate::mcp::feed::name_of(p) })).collect::<Vec<_>>() });
        }
        out["checked"] = json!(on.len() as u64 + leaving.len() as u64 >= st.count);
    }
    out
}

/// My guild id and rank, from the player entity.
async fn my_guild(client: &CosmosClient, me: &str) -> (String, Option<u64>) {
    let Ok(p) = client.entity("player", me).await else { return (String::new(), None) };
    let p = p.get("Player").unwrap_or(&p);
    let guild = p.get("guildId").and_then(|g| g.as_str()).unwrap_or("").to_string();
    let rank = p.get("guildRank").map(|r| num(Some(r)) as u64).filter(|_| !guild.is_empty());
    (guild, rank)
}

/// [`standing_of`] with every input read from the chain.
async fn standing(client: &CosmosClient, me: &str, substation_id: &str, owner: &str, guild: &str, my_rank: Option<u64>) -> Option<&'static str> {
    let owner_guild_owner = if owner.starts_with("0-") {
        client
            .infra_entity("guild", owner)
            .await
            .ok()
            .and_then(|g| g.pointer("/Guild/owner").and_then(|o| o.as_str()).map(String::from))
    } else {
        None
    };
    let direct = client.permission_value(substation_id, me).await.unwrap_or(0);
    let rank_records = if guild.is_empty() {
        Vec::new()
    } else {
        crate::mcp::signer::rank_records(client, substation_id, guild).await.unwrap_or_default()
    };
    let rights = crate::mcp::signer::Rights {
        who: me.to_string(),
        owner: owner.to_string(),
        owner_guild_owner,
        direct,
        ranked: crate::mcp::signer::ranked_from_records(&rank_records, my_rank),
        guild: guild.to_string(),
        rank: my_rank,
    };
    standing_of(&rights, bits::UPDATE)
}

/// The substations the primary may run: its own, its guild's, and any it
/// holds a direct grant on — each with its share, cap and whether you can
/// change it.
///
/// The Console's read also lists the stations its held players are CONNECTED
/// to (the guild's entry station is usually owned by another player), marked
/// `joined` with how many of ours sit there: read-only rows, so an officer
/// sees every station that matters with one load figure.
pub async fn list() -> Result<Value, String> {
    list_rows(&Signer::primary()?, true).await
}

/// [`list`] for any signer — a founder sees its guild's substations.
pub async fn list_as(signer: &Signer) -> Result<Value, String> {
    list_rows(signer, false).await
}

async fn list_rows(signer: &Signer, with_joined: bool) -> Result<Value, String> {
    let me = signer.player_id.clone();
    let client = CosmosClient::new();
    let (guild, my_rank) = my_guild(&client, &me).await;
    let granted: Vec<String> = client
        .permissions_by_player(&me, 20)
        .await
        .map(|(rows, _)| rows.into_iter().filter(|(o, v)| o.starts_with("4-") && v & bits::UPDATE != 0).map(|(o, _)| o).collect())
        .unwrap_or_default();
    let mut ids: Vec<String> = client
        .infra_list("substation", "Substation")
        .await?
        .into_iter()
        .filter_map(|s| {
            let owner = s.get("owner").and_then(|o| o.as_str()).unwrap_or("");
            let id = s.get("id").and_then(|i| i.as_str())?.to_string();
            (owner == me || (!guild.is_empty() && owner == guild) || granted.contains(&id)).then_some(id)
        })
        .collect();
    for g in granted {
        if !ids.contains(&g) {
            ids.push(g);
        }
    }
    let administered = ids.len();
    let joined = if with_joined { held_stations() } else { Vec::new() };
    for (id, _) in &joined {
        if !ids.contains(id) {
            ids.push(id.clone());
        }
    }
    let mut out = Vec::new();
    for (at, id) in ids.into_iter().enumerate() {
        let Ok(v) = client.infra_entity("substation", &id).await else { continue };
        let st = Station::of(&v);
        // A station that is only joined is not ours to run: no standing to read.
        let why = if at < administered { standing(&client, &me, &id, &st.owner, &guild, my_rank).await } else { None };
        // Follow-up: the chain name, and who on it is dark (power rule, snapshot).
        let name = v.pointer("/Substation/name").and_then(|n| n.as_str()).map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        let dark = dark_on(&id, st.share as f64);
        out.push(json!({
            "id": id,
            "owner": st.owner,
            "guild_owned": st.owner != me && st.owner.starts_with("0-"),
            "closing": st.closing,
            "connection_count": st.count,
            "capacity_mw": st.capacity,
            "load_mw": st.load,
            "usable_mw": st.usable(),
            "share_mw": st.share,
            "uncapped_share_mw": st.uncapped(),
            "connection_max_mw": st.maximum,
            "connection_max_exact_mw": st.maximum.to_string(),
            "capped": st.maximum > 0 && st.uncapped() > st.maximum,
            "can_update": why.is_some() && !st.closing,
            "standing": why,
        }));
        let row = out.last_mut().expect("just pushed");
        if let Some(n) = name {
            row["name"] = json!(n);
        }
        // What the station can hand out at all (the keeper's 90%), and what its
        // connections take through it: LOAD is drawn ÷ usable_total.
        row["usable_total_mw"] = json!(crate::mcp::guild_power::substation_usable(st.capacity, 0.0));
        if let Some(players) = connected_players(&id).filter(|p| !p.is_empty() || st.count == 0) {
            row["drawn_mw"] = json!(drawn_through(&players, st.share));
            row["members_read"] = json!(players.len());
        }
        if let Some((_, n)) = joined.iter().find(|(j, _)| *j == id) {
            row["joined"] = json!(n);
        }
        if let Some((count, need)) = dark {
            row["dark"] = json!(count);
            if count > 0 {
                row["dark_need_mw"] = json!(need);
            }
        }
    }
    Ok(json!({ "ok": true, "owner": me, "guild_id": guild, "substations": out }))
}

/// Follow-up: is a player dark by the power rule (§8a: online while load ≤
/// own capacity + share)? `(load, own capacity, share)` → `Some(the share it
/// needs)` when dark. Pure.
pub fn dark_need(load_mw: f64, own_mw: f64, share_mw: f64) -> Option<f64> {
    (load_mw > 0.0 && load_mw > own_mw + share_mw).then_some(load_mw - own_mw)
}

/// Follow-up: who on a substation is dark, from the perception snapshot:
/// `(count, the largest share one needs)`. `None` while the snapshot is not
/// loaded (a count nobody read is not a zero).
pub fn dark_on(sub: &str, share_mw: f64) -> Option<(usize, f64)> {
    crate::mcp::perception::with_snapshot(|s| {
        if s.players.is_empty() {
            return None;
        }
        let mut n = 0usize;
        let mut need = 0.0f64;
        for (pid, row) in s.players.iter() {
            let on = row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()) == Some(sub);
            if !on {
                continue;
            }
            let ga = |k: &str| s.grid_attr(pid, k).unwrap_or(0) as f64;
            if let Some(x) = dark_need(ga("load") + ga("structsLoad"), ga("capacity"), share_mw) {
                n += 1;
                need = need.max(x);
            }
        }
        Some((n, need))
    })
    .flatten()
}

/// The most power the station would have to be given for each of its players to
/// get `need`: `None` where its cap would hold the share below that.
fn give_for(st: &Station, need: u64) -> Option<u64> {
    if st.maximum > 0 && need > st.maximum {
        return None;
    }
    let usable = need as u128 * st.count.max(1) as u128 + st.load.max(0.0) as u128;
    // The keeper keeps a tenth: the first capacity whose nine tenths cover it.
    let capacity = (usable * 10).div_ceil(9);
    Some(capacity.saturating_sub(st.capacity.max(0.0) as u128) as u64)
}

fn contribution_estimate(record: &Value, id: &str, change_mw: i64, target: Option<u64>) -> Result<Value, String> {
    let station = record.get("Substation").or_else(|| record.get("substation"));
    if station.and_then(|s| s["id"].as_str()) != Some(id) {
        return Err(format!("No matching station record for {id}."));
    }
    let amount = |key: &str| {
        let value = &record["gridAttributes"][key];
        value.as_u64().or_else(|| value.as_str()?.parse::<u64>().ok())
            .ok_or_else(|| format!("No recorded {key} for {id}."))
    };
    let capacity = amount("capacity")?;
    let load = amount("load")?;
    let count = amount("connectionCount")?;
    let maximum = amount("connectionCapacityMaximum")?;
    let current = amount("connectionCapacity")?;
    let share_at = |supply: u64| share_from_usable(
        crate::mcp::guild_power::usable_station_mw(supply.into(), load.into()), count, maximum,
    );
    let mut additional = None;
    let after = if let Some(goal) = target {
        if change_mw != 0 || count == 0 || share_at(capacity) != current {
            return Err("Refresh the station balance before sizing a contribution.".into());
        }
        if share_at(u64::MAX) < goal {
            return Err("This station cannot supply the requested share at its current cap and connection count.".into());
        }
        // Find the first whole milliwatt that covers the requested share.
        let (mut lo, mut hi) = (capacity, u64::MAX);
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if share_at(mid) < goal { lo = mid + 1; } else { hi = mid; }
        }
        additional = Some((lo - capacity).to_string());
        lo
    } else {
        capacity.checked_add_signed(change_mw)
            .ok_or_else(|| "The contribution does not fit the recorded station supply.".to_string())?
    };
    let projected = share_at(after);
    Ok(json!({
        "additional_mw":additional,
        "station":id, "connections":count.to_string(), "cap_mw":maximum.to_string(),
        "current_mw":current.to_string(), "projected_mw":projected.to_string(),
    }))
}

#[tauri::command]
pub async fn terminal_contribution_estimate(substation_id: String, change_mw: i64, target_share_mw: Option<String>) -> Result<Value, String> {
    let number = substation_id.strip_prefix("4-").unwrap_or("");
    if number.is_empty() || !number.bytes().all(|c| c.is_ascii_digit()) || number.parse::<u64>().is_err() {
        return Err("Use an exact substation ID.".into());
    }
    let (record, height, _) = CosmosClient::new()
        .lcd_get_bulk(&format!("/structs/substation/{substation_id}")).await?;
    let target = target_share_mw.map(|value| value.parse::<u64>())
        .transpose().map_err(|_| "Use a whole milliwatt target share.")?;
    let mut estimate = contribution_estimate(&record, &substation_id, change_mw, target)?;
    if height > 0 { estimate["height"] = json!(height); }
    Ok(estimate)
}

/// Check a substation action without signing: permissions, the share
/// before/after, and who it would knock offline.
pub async fn preview(substation_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    preview_as(&Signer::primary()?, substation_id, action, args).await
}

pub async fn preview_as(signer: &Signer, substation_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    let plan = plan(substation_id, action, args)?;
    let (me, address) = (signer.player_id.clone(), signer.address.clone());
    let client = CosmosClient::new();
    let v = client.infra_entity("substation", substation_id).await.map_err(|e| format!("substation {substation_id}: {e}"))?;
    let st = Station::of(&v);
    let mut problems: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    if st.closing {
        problems.push(format!("{substation_id} is closing and no longer takes changes"));
    }
    if let Some(why) = signer_lacks(&address, plan.key_bits, &bits::describe(plan.key_bits)).await {
        problems.push(why);
    }
    let (guild, my_rank) = my_guild(&client, &me).await;
    let why = standing(&client, &me, substation_id, &st.owner, &guild, my_rank).await;
    if why.is_none() {
        problems.push(format!(
            "you need {} on {substation_id} (owned by {}): ownership, a direct grant, or a guild rank that carries it",
            bits::describe(plan.key_bits),
            if st.owner.is_empty() { "nobody" } else { &st.owner }
        ));
    }
    if plan.maximum == st.maximum {
        warnings.push(if st.maximum == 0 { "already unlimited".into() } else { format!("already capped at {}", fmt_mw(st.maximum)) });
    }
    let uncapped = st.uncapped();
    let after = share_of(st.usable(), st.count, plan.maximum);
    if plan.maximum > 0 && plan.maximum > uncapped {
        warnings.push(format!(
            "a ceiling, not a guarantee: the station funds only {} per player now, so the cap does nothing until it grows",
            fmt_mw(uncapped)
        ));
    }
    let impact = connected_players(substation_id).map(|mut players| power_impact(&mut players, st.share, after));
    let offline = impact.as_ref().and_then(|i| i["losing"].as_array()).cloned().unwrap_or_default();
    let checked = impact.as_ref().is_some_and(|i| i["assessed"].as_u64() == Some(st.count));
    if !offline.is_empty() {
        warnings.push(format!("{} connected player(s) lose power at {} per player", offline.len(), fmt_mw(after)));
    }
    if !checked && after < st.share {
        warnings.push("Power readings are incomplete for this station.".into());
    }
    let mut preview = json!({
        "ok": problems.is_empty(),
        "signed_as": signer.describe(),
        "problems": problems,
        "warnings": warnings,
        "substation_id": substation_id,
        "action": action,
        "summary": plan.summary,
        "message": plan.type_url.trim_start_matches("/structs.structs."),
        "payload": plan.payload,
        "standing": why,
        "connection_count": st.count,
        "connection_max_mw": st.maximum,
        "connection_max_exact_mw": st.maximum.to_string(),
        "new_connection_max_mw": plan.maximum,
        "share_mw": st.share,
        "share_after_mw": after,
        "uncapped_share_mw": uncapped,
        "knocked_offline": offline,
        "offline_checked": checked,
        "power_impact": impact,
    });
    preview["review_key"] = json!(hex::encode(Sha256::digest(preview.to_string().as_bytes())));
    Ok(preview)
}

fn check_review_key(args: &Value, fresh: &Value) -> Result<(), String> {
    if let Some(key) = args.get("review_key") {
        if key.as_str().is_none() || key != &fresh["review_key"] {
            return Err("Substation impact changed. Review again.".into());
        }
    }
    Ok(())
}

/// Sign a substation action, after re-running the preview.
pub async fn execute(app: &tauri::AppHandle, substation_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    execute_as(app, &Signer::primary()?, substation_id, action, args).await
}

pub async fn execute_as(app: &tauri::AppHandle, signer: &Signer, substation_id: &str, action: &str, args: &Value) -> Result<Value, String> {
    let pv = preview_as(signer, substation_id, action, args).await?;
    if pv.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let why: Vec<&str> = pv["problems"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
        return Err(format!("refused: {}", why.join("; ")));
    }
    check_review_key(args, &pv)?;
    let plan = plan(substation_id, action, args)?;
    let summary = plan.summary.clone();
    let res = crate::mcp::feed::reported(
        "Substation",
        crate::mcp::feed::Severity::Notice,
        crate::mcp::tx_retry::sign_once(app, signer.index, plan.type_url, plan.payload, format!("substation:{action}")),
        |_| {
            crate::mcp::feed::FeedLine::acting(summary.clone())
                .about(crate::mcp::feed::Ref::new("substation", substation_id, None))
                .sev(crate::mcp::feed::Severity::Notice)
                .naming_ids()
        },
    )
    .await?;
    Ok(json!({
        "ok": true,
        "summary": plan.summary,
        "preview": pv,
        "tx": res.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("(pending)"),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_station_gives_what_is_left_of_its_ninety_percent() {
        // Live 4-4 (2026-12-14): 960 W in, nothing allocated on: 864 W to rent,
        // while its offer advertised 1 MW.
        assert_eq!(left_to_give(960_000.0, 0.0, false), 864_000.0);
        // 4-15: one watt in gives 0.9 W, so an offer of exactly 1 W can never be rented.
        assert_eq!(left_to_give(1000.0, 0.0, false), 900.0);
        assert_eq!(left_to_give(1000.0, 900.0, false), 0.0);
        assert_eq!(left_to_give(1000.0, 5000.0, false), 0.0);
        // A closing station gives nothing (GetAvailableCapacity: IsDeletionPending).
        assert_eq!(left_to_give(960_000.0, 0.0, true), 0.0);
    }

    #[test]
    fn a_station_serves_the_guild_most_of_its_players_are_in() {
        let on = ["0-5", "0-5", "", "0-1", "0-5"];
        assert_eq!(serving_guild(on.iter().copied()), Some(("0-5".to_string(), 3, 5)));
        // A tie never flips: the lower id.
        assert_eq!(serving_guild(["0-9", "0-2"].iter().copied()), Some(("0-2".to_string(), 1, 2)));
        assert_eq!(serving_guild(["", ""].iter().copied()), None);
        assert_eq!(serving_guild(std::iter::empty()), None);
    }

    #[test]
    fn a_station_names_every_guild_it_is_the_entry_of() {
        let rows = vec![json!({"id":"0-2","entrySubstationId":"4-2"}), json!({"id":"0-9","entrySubstationId":"4-20"}), json!({"id":"0-5","entrySubstationId":"4-2"}),
            json!({"id":"0-7","entrySubstationId":""})];
        let e = entries_of(&rows);
        assert_eq!(e.get("4-2"), Some(&vec!["0-2".to_string(), "0-5".to_string()]));
        assert!(e.get("4-2000").is_none() && e.get("").is_none());
    }

    #[test]
    fn the_guilds_on_a_station_are_counted_with_who_has_no_power() {
        let p = |id: &str, g: &str, draw: u64| On { player: id.into(), guild: g.into(), own: 0, draw };
        let on = [p("1-1", "0-9", 5), p("1-2", "0-1", 9), p("1-3", "0-1", 5), p("1-4", "", 20), p("1-5", "", 0), p("1-6", "", 0)];
        assert_eq!(guilds_on(&on, 5), vec![("0-1".into(), 2, 1), ("0-9".into(), 1, 0), (String::new(), 3, 1)], "no guild is last however many");
    }

    #[test]
    fn a_change_to_a_station_moves_its_share_by_the_keeper_s_rule() {
        let v = json!({"Substation":{"id":"4-1","owner":"1-1"},"gridAttributes":{"capacity":"1000","load":"100","connectionCount":"4","connectionCapacity":"200","connectionCapacityMaximum":"0"}});
        assert_eq!(shift(&v, "4-1", 1000.0, 0.0, 0, &[], None)["share_after_mw"], 425);
        assert_eq!(shift(&v, "4-1", 0.0, 400.0, 0, &[], None)["share_after_mw"], 100);
        assert_eq!(shift(&v, "4-1", 0.0, 0.0, 4, &[], None)["share_after_mw"], 100);
        assert_eq!(shift(&v, "4-1", -5000.0, 0.0, 0, &[], None)["share_after_mw"], 0);
        assert_eq!(shift(&v, "4-1", 0.0, 0.0, 0, &[], Some(50))["share_after_mw"], 50);
    }

    #[test]
    fn a_station_s_load_is_what_its_connections_take_through_it() {
        // (id, own capacity, draw): one covered by its own power, one that takes
        // part of the share, one that would take more than the share pays.
        let players: Vec<Connected> = vec![("1-1".into(), 166_000, 141_000), ("1-2".into(), 1_000, 5_000), ("1-3".into(), 0, 9_000)];
        assert_eq!(drawn_through(&players, 7_000), 0 + 4_000 + 7_000);
        assert_eq!(drawn_through(&players, 0), 0);
        assert_eq!(drawn_through(&[], 7_000), 0);
    }

    #[test]
    fn contribution_quotes_include_loss_load_rounding_and_cap() {
        let id = "4-1";
        let mut record = json!({"Substation":{"id":id},"gridAttributes":{
            "capacity":"1000","load":"100","connectionCount":"4","connectionCapacityMaximum":"0","connectionCapacity":"200"}});
        let after = |rec: &Value, delta: i64| contribution_estimate(rec, id, delta, None).unwrap()["projected_mw"].clone();
        assert_eq!(after(&record, 11), "202");
        assert_eq!(after(&record, -200), "155");
        assert_eq!(after(&record, -999), "0");
        record["gridAttributes"]["connectionCapacityMaximum"] = json!("201");
        assert_eq!(after(&record, 11), "201");
        assert!(contribution_estimate(&record, id, -1001, None).is_err());
        assert!(contribution_estimate(&record, "4-2", 1, None).is_err());
        record["gridAttributes"]["capacity"] = json!(u64::MAX.to_string());
        assert!(contribution_estimate(&record, id, 1, None).is_err());
        record["gridAttributes"]["connectionCapacityMaximum"] = json!("0");
        record["gridAttributes"]["connectionCount"] = json!(1);
        assert_eq!(after(&record, -1), (((u64::MAX as u128 - 1)*9/10)-100).to_string());
        record["gridAttributes"].as_object_mut().unwrap().remove("load");
        assert!(contribution_estimate(&record, id, 1, None).is_err());
    }

    #[test]
    fn contribution_target_returns_the_smallest_sufficient_addition() {
        let id = "4-1";
        let mut record = json!({"Substation":{"id":id},"gridAttributes":{
            "capacity":"1000","load":"100","connectionCount":"4","connectionCapacityMaximum":"202","connectionCapacity":"200"}});
        let quote = contribution_estimate(&record, id, 0, Some(202)).unwrap();
        assert_eq!(quote["additional_mw"], "9");
        assert_eq!(quote["projected_mw"], "202");
        assert_eq!(contribution_estimate(&record, id, 8, None).unwrap()["projected_mw"], "201");
        assert_eq!(contribution_estimate(&record, id, 0, Some(199)).unwrap()["additional_mw"], "0");
        assert!(contribution_estimate(&record, id, 0, Some(203)).is_err());
        record["gridAttributes"]["connectionCapacity"] = json!(199);
        assert!(contribution_estimate(&record, id, 0, Some(202)).is_err());
    }

    #[test]
    fn contribution_quote_matches_the_observed_testnet_station_share() {
        // Public LCD /structs/substation/4-1 at block 4,056,676.
        let id = "4-1";
        let record = json!({"Substation":{"id":id},"gridAttributes":{
            "capacity":"41614860000","load":"0","connectionCount":"5078",
            "connectionCapacityMaximum":"0","connectionCapacity":"7375615"}});
        let unchanged = contribution_estimate(&record, id, 0, None).unwrap();
        assert_eq!(unchanged["projected_mw"], unchanged["current_mw"]);
        let addition = contribution_estimate(&record, id, 1_000_000_000, None).unwrap();
        assert_eq!(addition["projected_mw"], "7552850");
    }

    #[test]
    fn a_card_says_what_the_station_carries_not_one_connections_share() {
        // Live 4-1, 2026-12-22: load 0 and connectionCapacity 7.36 kW read as "0W of 7.36kW".
        let v = json!({"Substation":{"id":"4-1","name":" Orbital Hydro Entry "},"gridAttributes":{
            "capacity":"41614860000","load":"1000","connectionCount":"2","connectionCapacityMaximum":"0","connectionCapacity":"7359574"}});
        let on = |own, draw| On { player: "1-1".into(), guild: String::new(), own, draw };
        let f = figures_with(&v, Some(vec![on(1_000, 5_001_000), on(0, 9_000_000)]));
        assert_eq!((f.name.as_deref(), f.usable_mw, f.share_mw, f.connections), (Some("Orbital Hydro Entry"), 37_453_374_000.0, 7_359_574, 2));
        // One draws 5 kW past their own; the other no more than their share; 1 W is given on.
        assert_eq!(f.load_mw, Some(5_000_000.0 + 7_359_574.0 + 1_000.0));
        // Nobody read on a station with connections: unread, not idle.
        assert_eq!(figures_with(&v, Some(vec![])).load_mw, None);
        assert_eq!(figures_with(&v, None).load_mw, None);
    }

    #[test]
    fn a_reviewed_cap_requires_the_same_native_preview() {
        let fresh = json!({"review_key":"current"});
        assert!(check_review_key(&json!({"review_key":"previous"}), &fresh).is_err());
        assert!(check_review_key(&json!({"review_key":null}), &fresh).is_err());
        assert!(check_review_key(&json!({"review_key":"current"}), &fresh).is_ok());
        assert!(check_review_key(&json!({"value":"7"}), &fresh).is_ok());
        let station = Station::of(&json!({"gridAttributes":{"connectionCapacityMaximum":"18446744073709551615"}}));
        assert_eq!(station.maximum, u64::MAX);
    }

    #[test]
    fn the_cap_review_names_who_recovers_and_who_remains_short() {
        let mut players = [("1-3".into(), 10, 31), ("1-2".into(), 10, 30), ("1-1".into(), 10, 20),
            ("1-4".into(), u64::MAX, u64::MAX)];
        let raised = power_impact(&mut players, 10, 20);
        assert_eq!(raised, json!({"assessed":4, "losing":[], "regaining":["1-2"], "still_short":["1-3"]}));
        assert_eq!(power_impact(&mut players, 20, 10)["losing"], json!(["1-2"]));
    }

    #[test]
    fn dark_is_load_above_own_capacity_plus_share() {
        // Follow-up (§8a): online while load ≤ own capacity + share.
        // Ten on it, 900 to share: 90 each. One needs 100, so all ten must get it.
        let st = |maximum| Station { owner: String::new(), closing: false, capacity: 1000.0, load: 0.0, count: 10, share: 90, maximum };
        assert_eq!(give_for(&st(0), 100), Some(112));
        assert_eq!(share_of(crate::mcp::guild_power::substation_usable(1112.0, 0.0), 10, 0), 100);
        assert_eq!(share_of(crate::mcp::guild_power::substation_usable(1111.0, 0.0), 10, 0), 99);
        assert_eq!(give_for(&st(95), 100), None, "its cap holds them below it");
        assert_eq!(dark_need(3_300_000.0, 1_500_000.0, 1_500_000.0), Some(1_800_000.0));
        assert_eq!(dark_need(3_000_000.0, 1_500_000.0, 1_500_000.0), None, "at the line is online");
        assert_eq!(dark_need(0.0, 0.0, 0.0), None, "nothing drawn is not dark");
    }

    #[test]
    fn the_cap_is_a_u64_string_and_zero_means_unlimited() {
        let p = plan("4-12", "connection_max", &json!({ "value": 5_000_000 })).unwrap();
        assert_eq!(p.type_url, TYPE_URL);
        assert_eq!(p.payload, json!({ "substationId": "4-12", "connectionCapacityMaximum": "5000000" }));
        assert_eq!(p.key_bits, bits::UPDATE);
        assert_eq!(p.summary, "Cap each player on 4-12 at 5KW");
        let off = plan("4-12", "connection_max", &json!({ "value": "0" })).unwrap();
        assert_eq!(off.maximum, 0);
        assert_eq!(off.summary, "Remove 4-12's per-player cap");
    }

    #[test]
    fn bad_input_is_refused_before_anything_is_read() {
        assert!(plan("10-5", "connection_max", &json!({ "value": 1 })).is_err(), "a provider id");
        assert!(plan("4-12", "connection_max", &json!({})).is_err(), "no value");
        assert!(plan("4-12", "connection_max", &json!({ "value": -1 })).is_err(), "negative");
        assert!(plan("4-12", "connection_max", &json!({ "value": "1.5" })).is_err(), "fractional mW");
        assert!(plan("4-12", "rename", &json!({ "value": 1 })).is_err());
    }

    #[test]
    fn every_action_encodes_against_the_v023_schema() {
        for a in ACTIONS {
            let p = plan("4-12", a, &json!({ "value": 7_422_388 })).unwrap();
            crate::mcp::guild_admin::tests::assert_encodes(p.type_url, &p.payload);
        }
    }

    /// The bug class from chain_codec: an unknown key is silently DROPPED, so
    /// a misspelt field would sign "no cap" whatever the player typed. Decode
    /// what we encode and read the number back.
    #[test]
    fn the_maximum_survives_the_encoder() {
        let p = plan("4-12", "connection_max", &json!({ "value": 7_422_388 })).unwrap();
        let bytes = crate::mcp::chain_codec::encode(p.type_url, &p.payload, "structs1signer").unwrap();
        let desc = crate::mcp::chain_codec::descriptor(p.type_url).unwrap();
        let msg = prost_reflect::DynamicMessage::decode(desc, bytes.as_slice()).unwrap();
        assert_eq!(msg.get_field_by_name("connectionCapacityMaximum").unwrap().as_u64(), Some(7_422_388));
        assert_eq!(msg.get_field_by_name("substationId").unwrap().as_str(), Some("4-12"));
        assert_eq!(msg.get_field_by_name("creator").unwrap().as_str(), Some("structs1signer"));
    }

    /// Verified live on 4-1 (guild_power): 41,614,860,000 capacity, 0 load,
    /// 5,046 connections → 7,422,388.
    #[test]
    fn share_matches_the_keeper_and_the_cap_only_lowers_it() {
        let usable = crate::mcp::guild_power::substation_usable(41_614_860_000.0, 0.0);
        assert_eq!(share_of(usable, 5046, 0), 7_422_388);
        assert_eq!(share_of(usable, 5046, 5_000_000), 5_000_000);
        assert_eq!(share_of(usable, 5046, 9_000_000), 7_422_388, "a ceiling, never a guarantee");
        assert_eq!(share_of(usable, 0, 0), usable as u64, "no connections divides by one");
        assert_eq!(share_of(0.0, 10, 5), 0);
    }

    #[test]
    fn a_lower_share_names_exactly_who_goes_dark() {
        let players: Vec<Connected> = vec![
            ("1-1".into(), 0, 3_000),     // needs 3k of the share
            ("1-2".into(), 10_000, 9_000), // own capacity covers it
            ("1-3".into(), 0, 9_000),     // already dark at 5k
            ("1-4".into(), 1_000, 2_500), // needs 1.5k
        ];
        assert_eq!(knocked_offline(&players, 5_000, 2_000), vec!["1-1".to_string()]);
        assert_eq!(knocked_offline(&players, 5_000, 1_000), vec!["1-1".to_string(), "1-4".to_string()]);
        assert!(knocked_offline(&players, 5_000, 6_000).is_empty(), "a raise knocks nobody off");
    }

    fn st(owner: &str, ggo: Option<&str>, direct: u64, ranks: &[(u64, u64)], my_rank: Option<u64>) -> crate::mcp::signer::Rights {
        crate::mcp::signer::Rights {
            who: "1-7".into(),
            owner: owner.into(),
            owner_guild_owner: ggo.map(String::from),
            direct,
            ranked: crate::mcp::signer::ranked_from_records(ranks, my_rank),
            guild: "0-2".into(),
            rank: my_rank,
        }
    }

    /// keeper permissionCheck, after the key's own bits.
    #[test]
    fn standing_follows_the_keeper() {
        let u = bits::UPDATE;
        assert_eq!(standing_of(&st("1-7", None, 0, &[], None), u), Some("you own it"));
        assert_eq!(standing_of(&st("0-2", Some("1-7"), 0, &[], None), u), Some("you own the guild that owns it"));
        assert_eq!(standing_of(&st("1-9", None, u | bits::PLAY, &[], None), u), Some("you hold a direct grant on it"));
        assert_eq!(standing_of(&st("1-9", None, bits::DELETE, &[], None), u), None, "the wrong bit");
        // Rank: slot rank 3 admits ranks 1..=3.
        let ranks = [(u, 3)];
        assert_eq!(standing_of(&st("0-2", Some("1-1"), 0, &ranks, Some(3)), u), Some("your guild rank grants it"));
        assert_eq!(standing_of(&st("0-2", Some("1-1"), 0, &ranks, Some(4)), u), None, "too junior");
        assert_eq!(standing_of(&st("0-2", Some("1-1"), 0, &ranks, None), u), None, "guildless");
        assert_eq!(standing_of(&st("0-2", Some("1-1"), 0, &[(bits::DELETE, 9)], Some(1)), u), None, "no UPDATE slot");
        assert_eq!(standing_of(&st("0-2", Some("1-1"), 0, &[(bits::ADMIN, 9)], Some(1)), bits::ADMIN), None, "Admin is never rank-derived");
    }

    #[test]
    fn mw_reads_as_watts() {
        assert_eq!(fmt_mw(7_422_388), "7.42KW");
        assert_eq!(fmt_mw(5_000_000), "5KW");
        assert_eq!(fmt_mw(500), "0.5W");
        assert_eq!(fmt_mw(2_500_000_000), "2.5MW");
    }
}
