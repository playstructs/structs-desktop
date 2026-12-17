//! Guild command (r24 Phase 6E; board C1 frames 1–5; build items G2–G10).
//!
//! One guild, many players, many armadas. What a guild coordinates lives in
//! the guild's own private room (members only, on its homeserver), never in a
//! planet's public room:
//!
//! * **The ladder (G9)** — who may post a rally, direct the Cluster and
//!   publish the War plan. A post is not a chain right, so the owner publishes
//!   the thresholds as a `structs.ladder` frame, and a ladder counts only when
//!   its sender is the guild's on-chain owner. Every member's app checks a
//!   poster's on-chain rank against it. Rank gates POSTING, never receiving.
//! * **Rallies (G2–G6)** — `matrix/ping.rs` posts one (G1). Every member,
//!   rank 101 included, gets it as a Needs-you row offering only what that
//!   member can do. Raid ▸ is a claim on the target's one visitor slot: the
//!   first `:raiding:` answer holds it, and every other member reads `taken by
//!   ‹name›` (G3). Answers are four game-art reactions (G4): Defending and
//!   Raiding are posted by their acts (a fleet home while a rally names your
//!   planet; the claim), Contributing and Can't are buttons. The tally counts
//!   guild members only and names only those who acted; Can't is a count (G5,
//!   `tally::tally`). When its raid ends the rally closes with its payoff: a
//!   GUILD feed line carrying its acts (H1:4r), kept in the guild's Log (G6).
//! * **Cluster priority (G8)** — a `structs.cluster.priority` frame: members'
//!   own mine and refine, in order. `crew_work::order_tasks_paid` reads it
//!   ahead of pay; Direct ▸ puts a task first from the next rendezvous.
//! * **The War plan (G10)** — `structs.warplan` frames, versioned. Adopt
//!   writes the member's own settings (standings, Patrol's hunt list, Rivals
//!   first, Raid's ore floor, the Cluster cap) as ONE doctrine version; each
//!   member sees only the lines that change something of theirs.
//!
//! No auto-answer rule (owner questions 3 and 12): a hash ask is answered by
//! being Synchronized in the Cluster; the raid claim stays a person's act.
//!
//! Frames are other players' JSON: parsed strictly, ids compared whole (never
//! a substring: `1-195` is not `1-1950`), names carried as data.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::feed::{Actor, Door, FeedLine, Ref};
use crate::mcp::needs_you::{NeedKind, NeedRow, Plan};
use crate::mcp::types::TaskType;

#[cfg_attr(test, allow(dead_code))]
const FILENAME: &str = "guild_command.json";

/// The three frame types this module keeps (timeline events of their own
/// type: any member may send one; whether it counts is decided on read).
pub const LADDER: &str = "structs.ladder";
pub const PRIORITY: &str = "structs.cluster.priority";
pub const WARPLAN: &str = "structs.warplan";

/// The four answers, as reaction keys (`chat-reactions.js` draws them in the
/// game's art: icon-defending, the journal's fleet and extractor,
/// icon-energy-deactivated).
pub const DEFENDING: &str = ":defending:";
pub const RAIDING: &str = ":raiding:";
pub const CONTRIBUTING: &str = ":contributing:";
pub const CANT: &str = ":cant:";
/// The answers that name who acted (Can't is a count).
pub const ACTS: [&str; 3] = [DEFENDING, RAIDING, CONTRIBUTING];
/// A War plan's two answers.
pub const ADOPTED: &str = ":adopted:";
pub const DECLINED: &str = ":declined:";

pub fn is_frame_type(t: &str) -> bool {
    matches!(t, LADDER | PRIORITY | WARPLAN)
}

fn str_of(v: Option<&Value>) -> Option<String> {
    v.and_then(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

fn is_kind(id: &str, code: u8) -> bool {
    matches!(crate::matrix::refs::parse_id(id), Some((t, _)) if t == code)
}

fn commas(n: f64) -> String {
    let r = n.round() as i64;
    let s = r.abs().to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    if r < 0 {
        format!("-{out}")
    } else {
        out
    }
}

fn hhmm(at_ms: f64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(at_ms as i64).single().map(|t| t.format("%H:%M").to_string()).unwrap_or_default()
}

fn day(at_ms: f64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(at_ms as i64).single().map(|t| t.format("%b %-d").to_string()).unwrap_or_default()
}

// ── G9 · The ladder ─────────────────────────────────────────────────────────

/// What the ladder gates. All four are posts; no chain right governs them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Right {
    SetLadder,
    Rally,
    Direct,
    Publish,
}

impl Right {
    /// `posting a rally` — the words a Ticket's Signs as row prints.
    pub fn words(self) -> &'static str {
        match self {
            Right::SetLadder => "setting the ladder",
            Right::Rally => "posting a rally",
            Right::Direct => "directing the Cluster",
            Right::Publish => "publishing",
        }
    }
}

/// The worst rank (the highest number) that may do each thing. Rank 1 leads;
/// 101 is the chain's entry rank.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Ladder {
    pub set_ladder: u64,
    pub rally: u64,
    pub direct: u64,
    pub publish: u64,
    /// The owner who set it and when; absent on the default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at_ms: Option<f64>,
}

impl Default for Ladder {
    /// Until the owner publishes one: a rally from rank 5, directing and
    /// publishing from rank 3, the ladder itself the owner's (C1:5).
    fn default() -> Self {
        Ladder { set_ladder: 1, rally: 5, direct: 3, publish: 3, by: None, at_ms: None }
    }
}

impl Ladder {
    pub fn limit(&self, r: Right) -> u64 {
        match r {
            Right::SetLadder => self.set_ladder,
            Right::Rally => self.rally,
            Right::Direct => self.direct,
            Right::Publish => self.publish,
        }
    }
    /// `posting a rally: rank 5 and better`.
    pub fn words(&self, r: Right) -> String {
        format!("{}: rank {} and better", r.words(), self.limit(r))
    }
    /// Strict: this is another player's JSON. Four ranks, each 1..=101.
    pub fn parse(c: &Value) -> Option<Ladder> {
        if c.get("v").and_then(|v| v.as_u64()) != Some(1) {
            return None;
        }
        let r = |k: &str| c.get(k).and_then(|v| v.as_u64()).filter(|n| (1..=101).contains(n));
        Some(Ladder { set_ladder: r("set_ladder")?, rally: r("rally")?, direct: r("direct")?, publish: r("publish")?, by: None, at_ms: None })
    }
    pub fn to_frame(&self) -> Value {
        json!({ "v": 1, "set_ladder": self.set_ladder, "rally": self.rally, "direct": self.direct, "publish": self.publish })
    }
}

/// May a member of `rank` do `r`? Rank 1 leads: a rank passes at or below the
/// limit (`permissions_context.go`'s rank grant order). Refused with words.
pub fn may(ladder: &Ladder, r: Right, rank: Option<u64>) -> Result<(), String> {
    match rank {
        None => Err(format!("{} · your rank is not read", ladder.words(r))),
        Some(k) if k >= 1 && k <= ladder.limit(r) => Ok(()),
        Some(k) => Err(format!("{} · you are rank {k}", ladder.words(r))),
    }
}

/// The ladder a frame sets, only when its sender is the guild's on-chain
/// owner (whole ids). Pure.
pub fn verified_ladder(content: &Value, sender_player: Option<&str>, owner: Option<&str>, at_ms: f64) -> Option<Ladder> {
    let (s, o) = (sender_player?, owner?);
    if s.is_empty() || s != o {
        return None;
    }
    let mut l = Ladder::parse(content)?;
    l.by = Some(s.to_string());
    l.at_ms = Some(at_ms);
    Some(l)
}

// ── The book: frames seen, rallies closed, the guild's Log ──────────────────

/// One frame as the sync loop saw it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Seen {
    pub room_id: String,
    pub sender: String,
    pub event_id: String,
    pub at_ms: f64,
    pub content: Value,
}

/// One line of the guild's Log (C1:2p): the guild's acts, newest first.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LogRow {
    pub at_ms: f64,
    pub words: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payoff: Option<Value>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Book {
    #[serde(default)]
    pub ladders: Vec<Seen>,
    #[serde(default)]
    pub priorities: Vec<Seen>,
    #[serde(default)]
    pub plans: Vec<Seen>,
    /// Rally event ids closed, with their payoff.
    #[serde(default)]
    pub closed: BTreeMap<String, Value>,
    /// Rallies this app has answered Defending on (posted once).
    #[serde(default)]
    pub defended: BTreeSet<String>,
    /// Legacy versions without an attributable local player or event.
    #[serde(default)]
    pub answered: BTreeMap<u32, String>,
    /// Player ID → published event ID → last local decision.
    #[serde(default)]
    pub member_answers: BTreeMap<String, BTreeMap<String, String>>,
    #[serde(default)]
    pub log: Vec<LogRow>,
}

#[derive(Default, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    guilds: BTreeMap<String, Book>,
}

static STORE: LazyLock<Mutex<Store>> = LazyLock::new(|| {
    #[cfg(test)]
    {
        Mutex::new(Store::default())
    }
    #[cfg(not(test))]
    {
        Mutex::new(crate::mcp::config_store::load_config::<Store>(FILENAME))
    }
});

fn with_book<R>(guild: &str, f: impl FnOnce(&mut Book) -> R) -> R {
    let mut s = STORE.lock().unwrap_or_else(|e| e.into_inner());
    let r = f(s.guilds.entry(guild.to_string()).or_default());
    #[cfg(not(test))]
    crate::mcp::config_store::save_config(FILENAME, &*s);
    r
}

fn book(guild: &str) -> Book {
    STORE.lock().map(|s| s.guilds.get(guild).cloned().unwrap_or_default()).unwrap_or_default()
}

const KEEP: usize = 64;

/// The sync loop's hook (client.rs): a ladder, priority or War plan frame,
/// kept by sender and room. Never touches the Matrix state (the sync holds
/// it). `guild_key` is the session key (`0-1`, `0-1#1-4127`).
pub fn note_event(guild_key: &str, room_id: &str, etype: &str, sender: &str, event_id: &str, at_ms: f64, content: &Value) {
    if !sender.starts_with('@') || event_id.is_empty() {
        return;
    }
    let guild = crate::matrix::store::guild_of(guild_key).to_string();
    let seen = Seen { room_id: room_id.into(), sender: sender.into(), event_id: event_id.into(), at_ms, content: content.clone() };
    with_book(&guild, |b| {
        let list = match etype {
            LADDER => &mut b.ladders,
            PRIORITY => &mut b.priorities,
            WARPLAN => &mut b.plans,
            _ => return,
        };
        if list.iter().any(|s| s.event_id == seen.event_id) {
            return;
        }
        list.push(seen);
        list.sort_by(|a, b| a.at_ms.total_cmp(&b.at_ms));
        if list.len() > KEEP {
            let cut = list.len() - KEEP;
            list.drain(..cut);
        }
    });
}

fn log_push(guild: &str, row: LogRow) {
    with_book(guild, |b| {
        if b.log.iter().any(|r| r.at_ms == row.at_ms && r.words == row.words) {
            return;
        }
        b.log.push(row);
        b.log.sort_by(|a, b| b.at_ms.total_cmp(&a.at_ms));
        b.log.truncate(200);
    });
}

// ── Chain reads (the snapshot) ──────────────────────────────────────────────

/// A player's guild and on-chain rank, from the snapshot.
pub fn member_of(player: &str) -> Option<(String, Option<u64>)> {
    crate::mcp::perception::with_snapshot(|s| {
        let row = s.player_row(player)?;
        let g = str_of(row.get("guildId"))?;
        let rank = row.get("guildRank").and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|t| t.trim().parse().ok()))).filter(|r| *r > 0);
        Some((g, rank))
    })
    .flatten()
}

fn primary() -> Option<String> {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).filter(|p| !p.is_empty())
}

static OWNERS: LazyLock<Mutex<BTreeMap<String, String>>> = LazyLock::new(|| Mutex::new(BTreeMap::new()));

/// The guild's on-chain owner, as the last read found it.
pub fn owner_of(guild: &str) -> Option<String> {
    OWNERS.lock().ok().and_then(|m| m.get(guild).cloned())
}

/// The guild's ladder: the newest frame its owner sent from the guild room,
/// else the default.
pub fn ladder_of(guild: &str) -> Ladder {
    ladder_in(guild, &crate::matrix::store::key_for(guild, None))
}

/// Z: the ladder as the Comms session `key` (a founder account's, in a guild it
/// owns or serves in) reads the guild room.
fn ladder_in(guild: &str, key: &str) -> Ladder {
    let b = book(guild);
    let room = crate::matrix::client::guild_room(key).map(|r| r.room_id);
    let owner = owner_of(guild);
    b.ladders
        .iter()
        .rev()
        .filter(|s| room.as_deref().map_or(true, |r| r == s.room_id))
        .find_map(|s| verified_ladder(&s.content, crate::matrix::directory::player_id_of(&s.sender).as_deref(), owner.as_deref(), s.at_ms))
        .unwrap_or_default()
}

fn guild_room_id(guild: &str) -> Option<String> {
    crate::matrix::client::guild_room(&crate::matrix::store::key_for(guild, None)).map(|r| r.room_id)
}

/// May the primary do `r` in `guild` now (its on-chain rank, the ladder)?
pub fn may_now(guild: &str, r: Right) -> Result<(), String> {
    may_now_as(guild, None, r)
}

/// Z: may `player` (an account of this install speaking through its own Comms
/// session; `None` = the primary) do `r` in `guild` now, by its on-chain rank
/// against the ladder that session reads?
pub fn may_now_as(guild: &str, player: Option<&str>, r: Right) -> Result<(), String> {
    let me = match player {
        Some(p) => p.to_string(),
        None => primary().ok_or("no player signed in")?,
    };
    let key = crate::matrix::store::key_for(guild, player);
    let rank = match member_of(&me) {
        Some((g, rank)) if g == guild => rank,
        Some(_) => return Err("you are not a member of that guild".into()),
        None => None,
    };
    if r == Right::SetLadder {
        return match owner_of(guild) {
            Some(o) if o == me => Ok(()),
            Some(_) => Err("setting the ladder: the guild's owner only".into()),
            None => Err("setting the ladder: the guild's owner is not read".into()),
        };
    }
    may(&ladder_in(guild, &key), r, rank)
}

// ── G2–G5 · Rallies ─────────────────────────────────────────────────────────

/// A rally as one member's app reads it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RallyView {
    pub event_id: String,
    pub room_id: String,
    pub poster: String,
    pub poster_name: String,
    pub poster_rank: Option<u64>,
    pub at_ms: f64,
    /// The frame (`ping.rs rally_frame`).
    pub frame: Value,
    /// Who holds the target's slot (the first member's `:raiding:`).
    pub claim: Option<(String, String)>,
    pub closed: bool,
    /// Every answer this member has recorded on the rally.
    pub my_answers: Vec<String>,
}

/// The member a rally reaches: what they can do.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MemberView {
    pub player: String,
    pub guild: String,
    pub rank: Option<u64>,
    /// Their own fleet at home and able to leave (the claim's lead).
    pub fleet_home: bool,
    pub fleet: Option<String>,
    pub planet: Option<String>,
    /// Synchronized in the Cluster: a hash ask is answered by itself.
    pub in_sync: bool,
}

/// First claim wins: the first member among `raiding` (arrival order) holds
/// the slot. `members` maps a Matrix id to (player, name). Pure.
pub fn claim_winner(raiding: &[String], members: &BTreeMap<String, (String, String)>) -> Option<(String, String)> {
    raiding.iter().find_map(|u| members.get(u).cloned())
}

/// `taken by Pike` — what every member but the claimer reads. Pure.
pub fn taken_words(claim: Option<&(String, String)>, me: &str) -> Option<String> {
    match claim {
        Some((p, _)) if p == me => Some("yours · you hold the slot".into()),
        Some((_, name)) => Some(format!("taken by {name}")),
        None => None,
    }
}

fn frame_s(f: &Value, ptr: &str) -> Option<String> {
    f.pointer(ptr).and_then(|v| v.as_str()).map(String::from).filter(|s| !s.is_empty())
}

fn asks(f: &Value) -> Vec<String> {
    f.get("asks").and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// The Needs-you rows a member's app draws for the guild's open rallies (C1:2m,
/// 2h). Pure. Every member gets a row whatever their own rank; a rally whose
/// poster is below the ladder is no row at all (refused); the poster's own
/// app and the raided member's (their raid row carries it) draw none.
pub fn rally_rows(rallies: &[RallyView], me: &MemberView, ladder: &Ladder, names: &dyn Fn(&str) -> String) -> Vec<NeedRow> {
    let mut out = Vec::new();
    for r in rallies {
        if r.closed || r.poster == me.player || may(ladder, Right::Rally, r.poster_rank).is_err() {
            continue;
        }
        let f = &r.frame;
        let Some(planet) = frame_s(f, "/raid/planet") else { continue };
        if frame_s(f, "/raid/member").as_deref() == Some(me.player.as_str()) || me.planet.as_deref() == Some(planet.as_str()) {
            continue;
        }
        let member_name = frame_s(f, "/raid/member").map(|m| names(&m));
        let attacker = frame_s(f, "/raid/attacker");
        let attacker_name = attacker.as_deref().map(names);
        let home = frame_s(f, "/home");
        let asks = asks(f);
        let place = match &member_name {
            Some(n) => format!("{n}'s {planet}"),
            None => planet.clone(),
        };
        let title = format!("Rally \u{b7} {place}");
        let mut reason: Vec<String> = Vec::new();
        if let Some(a) = &attacker_name {
            reason.push(format!("{a} raiding"));
        }
        let taken = taken_words(r.claim.as_ref(), &me.player);
        if let Some(t) = &taken {
            reason.push(format!("raid {t}"));
        }
        let who = match r.poster_rank {
            Some(k) => format!("from {} \u{b7} rank {k} \u{b7} {}", r.poster_name, hhmm(r.at_ms)),
            None => format!("from {} \u{b7} {}", r.poster_name, hhmm(r.at_ms)),
        };
        reason.push(who);
        if let Some(n) = frame_s(f, "/note") {
            reason.push(format!("\u{201c}{n}\u{201d}"));
        }
        if me.in_sync && asks.iter().any(|a| a == "contribute") {
            reason.push("your Cluster, in sync, takes the hash ask by itself".into());
        }
        let base = json!({ "guild": me.guild, "room": r.room_id, "event_id": r.event_id, "planet": planet, "home": home, "attacker": attacker });
        let claimable = asks.iter().any(|a| a == "raid") && r.claim.is_none() && me.fleet_home && home.is_some();
        let target = home.clone().unwrap_or_default();
        let target_words = match &attacker_name {
            Some(a) => format!("{a} \u{b7} {target}"),
            None => target.clone(),
        };
        let claimer = r.claim.as_ref().map(|c| c.1.clone());
        let mut doors: Vec<Value> = Vec::new();
        let plan = if claimable {
            Plan {
                label: format!("Raid {target_words} \u{b7} claims the slot \u{b7} your home opens"),
                act: "rally_claim".into(),
                args: base.clone(),
                key: "open",
                charge: None,
            }
        } else if asks.iter().any(|a| a == "contribute") && r.claim.is_some() && r.claim.as_ref().map(|c| c.0.as_str()) != Some(me.player.as_str()) {
            Plan {
                label: format!("Contribute \u{b7} hashes {}'s raid proof on {target}", claimer.clone().unwrap_or_default()),
                act: "rally_answer".into(),
                args: { let mut a = base.clone(); a["answer"] = json!(CONTRIBUTING); a },
                key: "open",
                charge: None,
            }
        } else {
            Plan { label: format!("Watch {planet}"), act: "map".into(), args: { let mut a = base; a["planet_id"] = json!(planet); a }, key: "open", charge: None }
        };
        if plan.act == "rally_claim" && asks.iter().any(|a| a == "contribute") {
            doors.push(json!({ "label": "Contribute", "act": "rally_answer", "answer": CONTRIBUTING, "dim": "once a raid is claimed" }));
        }
        if plan.act != "map" && asks.iter().any(|a| a == "watch") {
            doors.push(json!({ "label": "Watch", "act": "map", "planet": planet }));
        }
        doors.push(json!({ "label": "Can't", "act": "rally_answer", "answer": CANT, "pressed": r.my_answers.iter().any(|key| key == CANT) }));
        let mut plan = plan;
        plan.args["doors"] = json!(doors);
        if let Some(m) = r.my_answers.first() {
            plan.args["mine"] = json!(m);
        }
        out.push(NeedRow {
            key: format!("rally:{}", r.event_id),
            kind: NeedKind::Rally,
            room: NeedKind::Rally.room(),
            subject: Ref::new("planet", &planet, Some(place)),
            title,
            reason: reason.join(" \u{b7} "),
            plan,
            since_ms: Some(r.at_ms),
        });
    }
    out
}

/// The member's own raid row (C1:2h, Mirelle): the rally named her planet,
/// so its row carries the poster's words; nothing else changes. Pure.
pub fn rally_on_my_raid(row: &mut NeedRow, rallies: &[RallyView], me: &str, guild: &str) {
    if row.kind != NeedKind::RaidOnUs {
        return;
    }
    let Some(r) = rallies.iter().find(|r| !r.closed && frame_s(&r.frame, "/raid/planet").as_deref() == Some(row.subject.id.as_str()) && frame_s(&r.frame, "/raid/member").as_deref().map_or(true, |m| m == me)) else {
        return;
    };
    let direct = r.frame.get("direct").and_then(|d| d.as_bool()).unwrap_or(false);
    let mut w = format!("{}{}, {}", r.poster_name, if direct { ", direct" } else { "" }, hhmm(r.at_ms));
    if let Some(n) = frame_s(&r.frame, "/note") {
        w = format!("{w}: \u{201c}{n}\u{201d}");
    }
    row.reason = format!("{} \u{b7} {w}", row.reason);
    row.plan.args["rally"] = json!({ "guild": guild, "room": r.room_id, "event_id": r.event_id, "answers": "Defending" });
}

/// The tally a rally card and the payoff draw: members only, names only for
/// the acts, Can't a count (G5 over `tally::tally`). `reactors` are Matrix
/// ids per key; `members` maps a Matrix id to (player, name).
pub fn rally_tally(reactors: &[(String, Vec<String>)], members: &BTreeMap<String, (String, String)>) -> crate::mcp::tally::Tally {
    let ids: Vec<(String, Vec<String>)> = reactors
        .iter()
        .filter(|(k, _)| k == DEFENDING || k == RAIDING || k == CONTRIBUTING || k == CANT)
        .map(|(k, who)| (k.clone(), who.iter().filter_map(|u| members.get(u).map(|m| m.0.clone())).collect()))
        .collect();
    let names: BTreeMap<_, _> = members.values().cloned().collect();
    let mut result = crate::mcp::tally::tally(&ids, &names.keys().cloned().collect(), &ACTS);
    for key in &mut result.keys {
        let mut labels = BTreeMap::new();
        for id in &key.names {
            *labels.entry(names[id].as_str()).or_insert(0) += 1;
        }
        for id in &mut key.names {
            let name = &names[id.as_str()];
            if !name.is_empty() && name != id {
                *id = if labels[name.as_str()] > 1 { format!("{name} · {id}") } else { name.clone() };
            }
        }
        key.names.sort();
    }
    result
}

/// The rallies in a guild room's cached timeline, newest first, with their
/// claims, answers and whether they closed.
fn rallies_live(guild: &str, room: Option<&str>) -> Vec<RallyView> {
    rallies_live_in(guild, &crate::matrix::store::key_for(guild, None), room)
}

/// Z: the rallies as the Comms session `key` reads the guild room.
fn rallies_live_in(guild: &str, key: &str, room: Option<&str>) -> Vec<RallyView> {
    let key = key.to_string();
    let Some(room) = room else { return Vec::new() };
    let my_user = crate::matrix::session_for(&key).ok().map(|s| s.user_id).unwrap_or_default();
    let (_, msgs) = crate::matrix::client::timeline_of(&key, room, &my_user);
    let closed = book(guild).closed;
    let horizon = now_millis() - 6.0 * 3_600_000.0;
    let mut out: Vec<RallyView> = msgs
        .into_iter()
        .filter(|m| (m.ts as f64) >= horizon)
        .filter_map(|m| {
            let f = m.ping.clone().filter(|p| p.get("kind").and_then(|k| k.as_str()) == Some("rally"))?;
            let poster = m.player_id.clone()?;
            let reactors = crate::matrix::client::reactors_of(&key, room, &m.event_id);
            let members = members_by_user(guild, reactors.iter().flat_map(|(_, w)| w.iter()));
            let raiding: Vec<String> = reactors.iter().find(|(k, _)| k == RAIDING).map(|(_, w)| w.clone()).unwrap_or_default();
            let my_answers = reactors.iter().filter(|(k, users)| [DEFENDING, RAIDING, CONTRIBUTING, CANT].contains(&k.as_str()) && users.contains(&my_user)).map(|(k, _)| k.clone()).collect();
            Some(RallyView {
                closed: closed.contains_key(&m.event_id),
                event_id: m.event_id,
                room_id: room.to_owned(),
                poster_rank: member_of(&poster).filter(|(g, _)| g == guild).and_then(|(_, r)| r),
                poster_name: if m.sender_name.is_empty() { poster.clone() } else { m.sender_name.clone() },
                poster,
                at_ms: m.ts as f64,
                frame: f,
                claim: claim_winner(&raiding, &members),
                my_answers,
            })
        })
        .collect();
    out.sort_by(|a, b| b.at_ms.total_cmp(&a.at_ms));
    out
}

/// Matrix ids → (player, name) for those who are members of `guild` on chain.
fn members_by_user<'a>(guild: &str, users: impl Iterator<Item = &'a String>) -> BTreeMap<String, (String, String)> {
    let mut out = BTreeMap::new();
    for u in users {
        let Some(pid) = crate::matrix::directory::player_id_of(u) else { continue };
        if member_of(&pid).map(|(g, _)| g == guild).unwrap_or(false) {
            out.insert(u.clone(), (pid.clone(), crate::mcp::feed::name_of(&pid)));
        }
    }
    out
}

fn me_view(guild: &str) -> Option<MemberView> {
    let me = primary()?;
    let (g, rank) = member_of(&me)?;
    if g != guild {
        return None;
    }
    let (fleet, planet) = crate::mcp::perception::with_snapshot(|s| {
        let row = s.player_row(&me);
        (str_of(row.and_then(|r| r.get("fleetId"))), str_of(row.and_then(|r| r.get("planetId"))))
    })
    .unwrap_or((None, None));
    let home = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.planet_id.clone()).or(planet.clone());
    let fleet_at = fleet.as_deref().and_then(|f| crate::mcp::perception::with_snapshot(|s| str_of(s.fleet_row(f).and_then(|r| r.get("locationId")))).flatten());
    let cw = crate::mcp::crew_work::get();
    Some(MemberView {
        player: me,
        guild: g,
        rank,
        fleet_home: fleet_at.is_some() && fleet_at == home,
        fleet,
        planet: home,
        in_sync: cw.enabled,
    })
}

/// G2: the chat source of Needs you (needs_you.rs `compute`).
pub fn needs_rows() -> Vec<NeedRow> {
    let Some(me) = primary() else { return Vec::new() };
    let Some((guild, _)) = member_of(&me) else { return Vec::new() };
    let Some(mv) = me_view(&guild) else { return Vec::new() };
    let rallies = rallies_live(&guild, guild_room_id(&guild).as_deref());
    let ladder = ladder_of(&guild);
    let mut rows = rally_rows(&rallies, &mv, &ladder, &crate::mcp::feed::name_of);
    rows.extend(war_plan_rows(&guild, &mv, &ladder));
    rows
}

/// G2: the raided member's own raid rows carry the rally (needs_you.rs).
pub fn mark_my_raids(rows: &mut [NeedRow]) {
    let Some(me) = primary() else { return };
    let Some((guild, _)) = member_of(&me) else { return };
    let rallies = rallies_live(&guild, guild_room_id(&guild).as_deref());
    if rallies.is_empty() {
        return;
    }
    for r in rows.iter_mut() {
        rally_on_my_raid(r, &rallies, &me, &guild);
    }
}

/// Note a rally this app just posted (ping.rs): the guild's Log.
pub fn note_rally_posted(guild: &str, posted: &Value, f: &Value) {
    let planet = frame_s(f, "/raid/planet").unwrap_or_default();
    let member = frame_s(f, "/raid/member").map(|m| crate::mcp::feed::name_of(&m));
    let place = member.map(|n| format!("{n}'s {planet}")).unwrap_or(planet);
    let me = primary().map(|p| crate::mcp::feed::name_of(&p)).unwrap_or_default();
    log_push(guild, LogRow { at_ms: now_millis(), words: format!("{me} rallied \u{b7} {place}"), kind: Some("rally".into()), payoff: None });
    let _ = posted;
    crate::mcp::needs_you::nudge();
}

// ── G7 · The roster, enriched ───────────────────────────────────────────────

/// The raider and fleet in an active cached observation. Either identity may be absent.
fn live_raider((status, fleet): (Option<String>, Option<String>)) -> Option<(Option<String>, Option<String>)> {
    let s = status?;
    if crate::mcp::raid_view::TERMINAL_STATUSES.contains(&s.as_str()) || matches!(s.as_str(), "raidVoided" | "raidCancelled") {
        return None;
    }
    let owner = fleet.as_deref().and_then(|f| crate::mcp::perception::with_snapshot(|sn| str_of(sn.fleet_row(f).and_then(|r| r.get("owner")))).flatten());
    Some((owner, fleet))
}

/// Pure: a roster row's additions (C1:1) from what was read. Absent stays
/// absent: a member whose raid state was never read has no `under_attack`.
pub fn member_extra(under_attack: Option<Option<(String, String)>>, own: Option<(u64, u64, bool, u64)>) -> Value {
    let mut v = json!({});
    if let Some(ua) = under_attack {
        v["under_attack"] = match ua {
            Some((id, name)) => json!({ "by": id, "by_name": name }),
            None => json!({}),
        };
    }
    // Only our own armada is read (roster_cache covers our replicants).
    if let Some((armada, raiders, in_sync, guild_proofs)) = own {
        v["armada"] = json!(armada);
        v["raiders"] = json!(raiders);
        v["in_sync"] = json!(in_sync);
        v["cluster"] = if in_sync { json!({ "guild": guild_proofs }) } else { json!("own work") };
    }
    v
}

/// G7 (terminal.rs `terminal_guild_members`): under attack for any member
/// whose planet's raid is read live, and our own armada, raiders and Cluster.
pub fn roster_extra(pid: &str, planet: Option<&str>) -> Value {
    let reading = planet.and_then(crate::mcp::spectator::cached_raid_observation);
    let observed_ms = reading.as_ref().map(|r| r.at_ms);
    let observed = reading.is_some();
    let live = reading.and_then(|r| live_raider((r.status, r.fleet)));
    let ua = live.as_ref().map(|(by, _)| by.clone().map(|id| { let n = crate::mcp::feed::name_of(&id); (id, n) }));
    let own = (primary().as_deref() == Some(pid)).then(|| {
        let rows = crate::mcp::roster_cache::all_rows();
        let raiders = rows.iter().filter(|r| r.role.eq_ignore_ascii_case("raider")).count() as u64;
        (rows.len() as u64, raiders, crate::mcp::crew_work::get().enabled, crate::mcp::crew_work::helped_total())
    });
    let mut v = member_extra(ua, own);
    // Explicit null marks a read with no active raid. Missing means no usable reading.
    if observed && live.is_none() {
        v["under_attack"] = Value::Null;
    }
    // The Rally Ticket's refs: his fleet (on her planet) and his own home.
    if let (Some((by, fleet)), Some(ua)) = (live, v.get_mut("under_attack")) {
        if let Some(f) = fleet {
            ua["fleet"] = json!(f);
        }
        let home = by.as_deref().and_then(|b| crate::mcp::perception::with_snapshot(|s| str_of(s.player_row(b).and_then(|r| r.get("planetId")))).flatten());
        if let Some(h) = home {
            ua["home"] = json!(h);
        }
        ua["planet"] = json!(planet);
        ua["observed_ms"] = json!(observed_ms);
    }
    v
}

// ── G6 · The payoff ─────────────────────────────────────────────────────────

/// What a rally came to, as far as it was read. Absent parts are not drawn.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Outcome {
    /// `repelled` · `attacker left` · `landed` · `voided`.
    pub word: String,
    pub kept_ore: Option<f64>,
    pub taken_ore: Option<f64>,
    /// Who took the target's ore (the claimer), and the target.
    pub taker: Option<String>,
    pub hulls_lost: Option<u64>,
    pub hours_erased: Option<f64>,
    /// Contextual: only while a contest runs.
    pub contest: Option<String>,
    pub at_ms: f64,
}

/// The payoff line (G6, H1:4r): one GUILD line in P1's grammar that carries
/// the rally's acts as its fold and a `room` door to the guild room. Pure.
pub fn payoff_line(r: &RallyView, o: &Outcome, tally: &crate::mcp::tally::Tally, names: &dyn Fn(&str) -> String, acts: Vec<FeedLine>) -> FeedLine {
    let f = &r.frame;
    let planet = frame_s(f, "/raid/planet").unwrap_or_default();
    let member = frame_s(f, "/raid/member");
    let attacker = frame_s(f, "/raid/attacker");
    let home = frame_s(f, "/home");
    let mname = member.as_deref().map(names);
    let aname = attacker.as_deref().map(names);
    let place = mname.as_ref().map(|n| format!("{n}'s {planet}")).unwrap_or_else(|| planet.clone());
    let mut w: Vec<String> = vec![match &aname {
        Some(a) => format!("Rally \u{b7} {a} on {place}"),
        None => format!("Rally \u{b7} {place}"),
    }];
    if !o.word.is_empty() {
        w.push(o.word.clone());
    }
    if let Some(k) = o.kept_ore {
        w.push(format!("kept {} ore", commas(k)));
    }
    if let (Some(t), Some(by)) = (o.taken_ore, &o.taker) {
        let from = match (&aname, &home) {
            (Some(a), Some(h)) => format!(" from {a}'s {h}"),
            (None, Some(h)) => format!(" from {h}"),
            _ => String::new(),
        };
        w.push(format!("{by} took {}{from}", commas(t)));
    }
    if let Some(h) = o.hulls_lost {
        w.push(format!("{h} hulls lost"));
    }
    let answered: u64 = tally.total;
    let cant = tally.keys.iter().find(|k| k.key == CANT).map(|k| k.count).unwrap_or(0);
    let mut line = FeedLine::new(Actor::Guild, w.join(" \u{b7} "));
    line.t_ms = r.at_ms;
    line.span = Some(crate::mcp::feed::Span { from_ms: r.at_ms, to_ms: o.at_ms.max(r.at_ms) });
    for (id, n) in [(&attacker, &aname), (&member, &mname)] {
        if let (Some(id), Some(n)) = (id, n) {
            line = line.naming(Ref::new("player", id, Some(n.clone())));
        }
    }
    line.door = Some(Door { label: "Comms".into(), kind: "room".into(), id: r.room_id.clone() });
    line.lines = acts;
    line.more = Some(json!({ "answered": answered, "cant": cant, "rally": r.event_id }));
    line
}

/// The payoff as the rally's pane draws it (C1:2p): kept/taken, the answers
/// with counts, and the definition list. Pure.
pub fn payoff_json(r: &RallyView, o: &Outcome, tally: &crate::mcp::tally::Tally) -> Value {
    let count = |k: &str| tally.keys.iter().find(|x| x.key == k).map(|x| x.count).unwrap_or(0);
    json!({
        "event_id": r.event_id,
        "room_id": r.room_id,
        "member": frame_s(&r.frame, "/raid/member"),
        "attacker": frame_s(&r.frame, "/raid/attacker"),
        "planet": frame_s(&r.frame, "/raid/planet"),
        "fleet": frame_s(&r.frame, "/raid/fleet"),
        "from_ms": r.at_ms,
        "to_ms": o.at_ms,
        "outcome": o,
        "answers": {
            "defending": count(DEFENDING), "raiding": count(RAIDING),
            "contributing": count(CONTRIBUTING), "cant": count(CANT),
        },
        "answered": tally.total,
        "named": tally.keys.iter().filter(|k| !k.names.is_empty()).map(|k| json!({ "key": k.key, "names": k.names })).collect::<Vec<_>>(),
    })
}

/// Close a rally whose raid has ended: keep its payoff, push its GUILD line,
/// and (the poster's app only) post it to the guild room.
async fn close_rally(guild: &str, r: &RallyView, o: Outcome) {
    let key = crate::matrix::store::key_for(guild, None);
    let reactors = crate::matrix::client::reactors_of(&key, &r.room_id, &r.event_id);
    let members = members_by_user(guild, reactors.iter().flat_map(|(_, w)| w.iter()));
    let t = rally_tally(&reactors, &members);
    let mut acts = vec![FeedLine::new(Actor::Guild, format!("{} rallied the guild room", r.poster_name))];
    acts[0].t_ms = r.at_ms;
    let line = payoff_line(r, &o, &t, &crate::mcp::feed::name_of, acts);
    let pj = payoff_json(r, &o, &t);
    with_book(guild, |b| {
        b.closed.insert(r.event_id.clone(), pj.clone());
    });
    log_push(guild, LogRow { at_ms: o.at_ms, words: line.words.clone(), kind: Some("payoff".into()), payoff: Some(pj) });
    let posted = crate::mcp::feed::push(line.clone());
    if primary().as_deref() == Some(r.poster.as_str()) {
        if let Ok(session) = crate::matrix::session_for(&key) {
            let body = format!("{} \u{b7} {} answered", line.words, t.total);
            let _ = crate::matrix::client::send_keyed(&session, &r.room_id, &body, "structs.rally_payoff", json!({ "v": 1, "rally": r.event_id, "line": posted.id })).await;
        }
    }
    crate::mcp::needs_you::nudge();
}

/// The raid's state now: `Some(word)` when it has ended.
fn raid_ended(planet: &str) -> Option<String> {
    let (status, _) = crate::mcp::spectator::raid_state_cached(planet)?;
    match status.as_deref() {
        None => Some(String::new()),
        Some(s) if crate::mcp::raid_view::TERMINAL_STATUSES.contains(&s) || matches!(s, "raidVoided" | "raidCancelled") => Some(
            match s {
                "attackerDefeated" => "repelled",
                "attackerRetreated" => "attacker left",
                "raidSuccessful" => "landed",
                "raidVoided" | "raidCancelled" => "voided",
                _ => "",
            }
            .to_string(),
        ),
        Some(_) => None,
    }
}

/// G4: Defending is posted by its act. When a rally names our planet and our
/// fleet is home again, answer Defending once.
async fn answer_defending(guild: &str, rallies: &[RallyView], me: &MemberView) {
    let key = crate::matrix::store::key_for(guild, None);
    for r in rallies.iter().filter(|r| !r.closed && r.my_answers.is_empty()) {
        let names_me = frame_s(&r.frame, "/raid/member").as_deref() == Some(me.player.as_str())
            || me.planet.as_deref().is_some_and(|p| frame_s(&r.frame, "/raid/planet").as_deref() == Some(p));
        if !names_me || !me.fleet_home || book(guild).defended.contains(&r.event_id) {
            continue;
        }
        if let Ok(session) = crate::matrix::session_for(&key) {
            if crate::matrix::client::react(&session, &r.room_id, &r.event_id, DEFENDING, true).await.is_ok() {
                with_book(guild, |b| {
                    b.defended.insert(r.event_id.clone());
                });
                let who = crate::mcp::feed::name_of(&me.player);
                log_push(guild, LogRow { at_ms: now_millis(), words: format!("{who} moved fleet {} home \u{b7} window shut", me.fleet.clone().unwrap_or_default()), kind: Some("defending".into()), payoff: None });
            }
        }
    }
}

/// The slow pass (needs_you.rs `refresh_slow`): the guild's owner, Defending
/// by its act, and the payoff of every rally whose raid ended.
pub async fn refresh() {
    let Some(me) = primary() else { return };
    let Some((guild, _)) = member_of(&me) else { return };
    // Every slow pass, through the infra cache (a read every five minutes
    // at most): read once and kept forever, an owner hand-over never showed.
    {
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        if let Ok(g) = client.infra_entity("guild", &guild).await {
            if let Some(o) = str_of(g.get("owner")).or_else(|| str_of(g.pointer("/Guild/owner"))) {
                if let Ok(mut m) = OWNERS.lock() {
                    m.insert(guild.clone(), o);
                }
            }
        }
    }
    let rallies = rallies_live(&guild, guild_room_id(&guild).as_deref());
    if let Some(mv) = me_view(&guild) {
        answer_defending(&guild, &rallies, &mv).await;
    }
    for r in rallies.iter().filter(|r| !r.closed) {
        let Some(planet) = frame_s(&r.frame, "/raid/planet") else { continue };
        let ended = raid_ended(&planet).or_else(|| (now_millis() - r.at_ms > 3.0 * 3_600_000.0).then(String::new));
        let Some(word) = ended else { continue };
        let kept = crate::mcp::perception::with_snapshot(|s| s.planet_attr(&planet, "ore")).flatten().map(|x| x as f64);
        let o = Outcome {
            word,
            kept_ore: kept,
            taker: r.claim.as_ref().map(|c| c.1.clone()),
            at_ms: now_millis(),
            ..Default::default()
        };
        close_rally(&guild, r, o).await;
    }
}

// ── G8 · Cluster priority ───────────────────────────────────────────────────

/// One task the guild's Cluster takes first: a member's own mine or refine.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PriorityItem {
    /// `mine` | `refine` — the only work the crew opens (CANON r12).
    pub task: String,
    pub player: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub object: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ore: Option<f64>,
    #[serde(default)]
    pub set_by: String,
    #[serde(default)]
    pub at_ms: f64,
    /// The rendezvous epoch it takes effect from (the next one when posted).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_epoch: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until_ms: Option<f64>,
}

impl PriorityItem {
    fn task_type(&self) -> Option<TaskType> {
        match self.task.as_str() {
            "mine" => Some(TaskType::Mine),
            "refine" => Some(TaskType::Refine),
            _ => None,
        }
    }
    fn valid(&self) -> bool {
        self.task_type().is_some() && is_kind(&self.player, 1) && self.object.as_deref().map_or(true, |o| is_kind(o, 5))
    }
}

/// Strict: `{v:1, items:[…], asked:[…]}`.
pub fn parse_priority(c: &Value) -> Option<(Vec<PriorityItem>, Vec<PriorityItem>)> {
    if c.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let list = |k: &str| -> Option<Vec<PriorityItem>> {
        match c.get(k) {
            None | Some(Value::Null) => Some(Vec::new()),
            Some(v) => serde_json::from_value::<Vec<PriorityItem>>(v.clone()).ok().filter(|l| l.iter().all(PriorityItem::valid)),
        }
    };
    Some((list("items")?, list("asked")?))
}

/// The keys `crew_work` orders by, for one epoch: `(player, task, object?)`
/// of each item in force, in order. Pure.
pub fn priority_keys(items: &[PriorityItem], epoch: u64, now_ms: f64) -> Vec<(String, TaskType, Option<String>)> {
    items
        .iter()
        .filter(|i| i.from_epoch.map_or(true, |e| epoch >= e))
        .filter(|i| i.until_ms.map_or(true, |u| now_ms < u))
        .filter_map(|i| Some((i.player.clone(), i.task_type()?, i.object.clone())))
        .collect()
}

/// The guild's priority now: the newest frame from the guild room whose
/// sender may direct the Cluster (on-chain rank, the ladder).
pub fn priority_of(guild: &str) -> Option<(Seen, Vec<PriorityItem>, Vec<PriorityItem>)> {
    let b = book(guild);
    let room = guild_room_id(guild);
    let ladder = ladder_of(guild);
    b.priorities.iter().rev().filter(|s| room.as_deref().map_or(true, |r| r == s.room_id)).find_map(|s| {
        let sender = crate::matrix::directory::player_id_of(&s.sender)?;
        let rank = member_of(&sender).filter(|(g, _)| g == guild).and_then(|(_, r)| r);
        may(&ladder, Right::Direct, rank).ok()?;
        let (items, asked) = parse_priority(&s.content)?;
        Some((s.clone(), items, asked))
    })
}

/// What `crew_work::order_tasks_paid` reads ahead of pay (every machine in
/// sync reads the same frame, so the rendezvous stays one ordering).
pub fn priority_now(epoch: u64) -> Vec<(String, TaskType, Option<String>)> {
    #[cfg(test)]
    {
        let _ = epoch;
        Vec::new()
    }
    #[cfg(not(test))]
    {
        let Some(me) = primary() else { return Vec::new() };
        let Some((guild, _)) = member_of(&me) else { return Vec::new() };
        priority_of(&guild).map(|(_, items, _)| priority_keys(&items, epoch, now_millis())).unwrap_or_default()
    }
}

/// Direct ▸: put `item` first, from the next rendezvous. Pure: the new list.
pub fn put_first(items: &[PriorityItem], item: PriorityItem) -> Vec<PriorityItem> {
    let same = |a: &PriorityItem| a.player == item.player && a.task == item.task && a.object == item.object;
    let mut out = vec![item.clone()];
    out.extend(items.iter().filter(|a| !same(a)).cloned());
    out
}

// ── G10 · The War plan ──────────────────────────────────────────────────────

/// One War plan line: each sets a different knob (CANON r12: a guild Rival
/// and "Patrol hunts them first" are one line).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PlanLine {
    /// A guild's standing: `rival` (Patrol hunts them first) · `partner` ·
    /// `ally` (never picked).
    GuildStanding { guild: String, name: String, standing: String },
    /// A player Rival, with an expiry (a grudge), and Raid's Rivals first.
    PlayerRival { player: String, name: String, #[serde(default)] guild: Option<String>, #[serde(default)] until_ms: Option<f64> },
    /// Raid's ore floor.
    RaidFloor { min_ore: f64 },
    /// Cluster work, a share of spare.
    ClusterCap { cap_pct: u8 },
}

impl PlanLine {
    fn valid(&self) -> bool {
        match self {
            PlanLine::GuildStanding { guild, standing, .. } => is_kind(guild, 0) && matches!(standing.as_str(), "rival" | "partner" | "ally"),
            PlanLine::PlayerRival { player, guild, .. } => is_kind(player, 1) && guild.as_deref().map_or(true, |g| is_kind(g, 0)),
            PlanLine::RaidFloor { min_ore } => min_ore.is_finite() && *min_ore >= 0.0,
            PlanLine::ClusterCap { cap_pct } => *cap_pct <= 100,
        }
    }
    /// The loop a line sets (`Patrol`, `Raid · Patrol`, `Raid`, `Cluster work`).
    pub fn loop_word(&self) -> &'static str {
        match self {
            PlanLine::GuildStanding { standing, .. } if standing == "rival" => "Patrol",
            PlanLine::GuildStanding { .. } => "Raid \u{b7} Patrol",
            PlanLine::PlayerRival { .. } | PlanLine::RaidFloor { .. } => "Raid",
            PlanLine::ClusterCap { .. } => "Cluster work",
        }
    }
    /// The line in the plan's words (C1:4).
    pub fn words(&self) -> String {
        match self {
            PlanLine::GuildStanding { guild, name, standing } => match standing.as_str() {
                "rival" => format!("{name} {guild} \u{b7} Rival \u{b7} Patrol hunts them first \u{b7} their replicants"),
                "partner" => format!("{name} {guild} \u{b7} Partner \u{b7} never picked"),
                _ => format!("{name} {guild} \u{b7} Ally \u{b7} never picked"),
            },
            PlanLine::PlayerRival { player, name, until_ms, .. } => match until_ms {
                Some(u) => format!("{name} {player} \u{b7} Rival until {} \u{b7} Raid takes Rivals first", day(*u)),
                None => format!("{name} {player} \u{b7} Rival \u{b7} Raid takes Rivals first"),
            },
            PlanLine::RaidFloor { min_ore } => format!("leave players under {} ore", commas(*min_ore)),
            PlanLine::ClusterCap { cap_pct } => format!("up to {cap_pct}% spare \u{b7} the guild's priority first"),
        }
    }
}

/// A published War plan.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WarPlan {
    #[serde(default)]
    pub room_id: String,
    pub version: u32,
    pub lines: Vec<PlanLine>,
    #[serde(default)]
    pub by: String,
    #[serde(default)]
    pub at_ms: f64,
    #[serde(default)]
    pub event_id: String,
}

/// Strict: `{v:1, version, lines:[…]}`.
pub fn parse_plan(c: &Value) -> Option<(u32, Vec<PlanLine>)> {
    if c.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let version = c.get("version").and_then(|v| v.as_u64()).filter(|v| *v >= 1 && *v < 10_000)? as u32;
    let lines: Vec<PlanLine> = serde_json::from_value(c.get("lines")?.clone()).ok()?;
    if lines.is_empty() || lines.len() > 16 || !lines.iter().all(PlanLine::valid) {
        return None;
    }
    Some((version, lines))
}

/// A member's own settings, as Adopt compares a plan against them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct MemberDoctrine {
    /// Runs Raid / Patrol (has raiders): a Raid or Patrol line applies.
    pub runs_raid: bool,
    pub runs_patrol: bool,
    /// guild → `rival` | `partner` | `ally`.
    pub standing: BTreeMap<String, String>,
    /// Players with an active grudge (their expiry, if any).
    pub rivals: BTreeMap<String, Option<f64>>,
    pub rivals_first: bool,
    pub min_ore: f64,
    pub cap_pct: u8,
    /// Hashes for the guild (in the Cluster): the cap applies.
    pub hashes: bool,
}

/// What one line does for one member.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Applies {
    /// It changes something of theirs; `words` say what.
    Change { words: String },
    /// They already have it (`already yours: 1,000`): dimmed, not counted.
    Already { words: String },
    /// Nothing of theirs runs it.
    NotYours,
}

/// The per-member applicability test (C1:4a, 2h). Pure.
pub fn applies(line: &PlanLine, m: &MemberDoctrine) -> Applies {
    match line {
        PlanLine::GuildStanding { guild, name, standing } => {
            let runs = if standing == "rival" { m.runs_patrol } else { m.runs_raid || m.runs_patrol };
            if !runs {
                return Applies::NotYours;
            }
            if m.standing.get(guild).map(String::as_str) == Some(standing.as_str()) {
                return Applies::Already { words: format!("already yours: {}", if standing == "rival" { "Rival" } else if standing == "partner" { "Partner" } else { "Ally" }) };
            }
            Applies::Change {
                words: if standing == "rival" {
                    format!("Patrol's hunt list: + {name} first \u{b7} their replicants")
                } else {
                    format!("never picked: + {name}")
                },
            }
        }
        PlanLine::PlayerRival { player, name, until_ms, .. } => {
            if !m.runs_raid {
                return Applies::NotYours;
            }
            let has = m.rivals.get(player).is_some_and(|e| *e == *until_ms);
            if has && m.rivals_first {
                return Applies::Already { words: format!("already yours: {name} is a Rival") };
            }
            let mut w = match until_ms {
                Some(u) => format!("{name} is a Rival until {}", day(*u)),
                None => format!("{name} is a Rival"),
            };
            if !m.rivals_first {
                w.push_str(" \u{b7} Rivals first: off \u{2192} on");
            }
            Applies::Change { words: w }
        }
        PlanLine::RaidFloor { min_ore } => {
            if !m.runs_raid {
                return Applies::NotYours;
            }
            if (m.min_ore - min_ore).abs() < 0.5 {
                return Applies::Already { words: format!("already yours: {}", commas(*min_ore)) };
            }
            Applies::Change { words: format!("Raid floor: {} \u{2192} {} ore", commas(m.min_ore), commas(*min_ore)) }
        }
        PlanLine::ClusterCap { cap_pct } => {
            if !m.hashes {
                return Applies::NotYours;
            }
            if m.cap_pct == *cap_pct {
                return Applies::Already { words: format!("already yours: {cap_pct}% spare") };
            }
            Applies::Change { words: format!("Cluster work: {}% \u{2192} {cap_pct}% spare", m.cap_pct) }
        }
    }
}

/// Adopt's preview: each line with what it does, and how many change.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AdoptPlan {
    pub version: u32,
    pub lines: Vec<Value>,
    /// Lines that change a setting of theirs (`Adopt 4 settings`).
    pub changes: usize,
    /// Lines that touch them at all (`1 of 5 settings applies to you`).
    pub applies: usize,
    pub total: usize,
    pub label: String,
}

/// `Adopt 4 settings` / `Adopt 1 setting`.
pub fn adopt_label(n: usize) -> String {
    format!("Adopt {n} setting{}", if n == 1 { "" } else { "s" })
}

/// Adopt, computed for one member. Pure.
pub fn adopt_plan(plan: &WarPlan, m: &MemberDoctrine) -> AdoptPlan {
    let mut changes = 0;
    let mut touching = 0;
    let lines: Vec<Value> = plan
        .lines
        .iter()
        .enumerate()
        .map(|(i, l)| {
            let a = applies(l, m);
            match a {
                Applies::Change { .. } => {
                    changes += 1;
                    touching += 1;
                }
                Applies::Already { .. } => touching += 1,
                Applies::NotYours => {}
            }
            json!({ "index": i, "loop": l.loop_word(), "words": l.words(), "applies": a, "line": l })
        })
        .collect();
    AdoptPlan { version: plan.version, lines, changes, applies: touching, total: plan.lines.len(), label: adopt_label(changes) }
}

/// The member's settings now (combat lists, Raid, Patrol, the crew).
pub fn member_doctrine_now() -> MemberDoctrine {
    let lists = crate::mcp::combat_lists::get();
    let raid = crate::mcp::auto_raid::get();
    let crew = crate::mcp::crew_work::get();
    let now = now_millis();
    let mut standing = BTreeMap::new();
    for r in &lists.rival_guilds {
        standing.insert(r.guild_id.clone(), "rival".to_string());
    }
    for a in &lists.allies {
        standing.insert(a.guild_id.clone(), a.kind.word().to_ascii_lowercase());
    }
    let rivals = lists
        .grudges
        .iter()
        .filter(|g| g.expires_ms.map_or(true, |e| e > now))
        .map(|g| (g.player_id.clone(), g.expires_ms))
        .collect();
    let has_raiders = crate::mcp::roster_cache::all_rows().iter().any(|r| r.role.eq_ignore_ascii_case("raider")) || raid.enabled;
    MemberDoctrine {
        runs_raid: has_raiders,
        runs_patrol: has_raiders,
        standing,
        rivals,
        rivals_first: raid.rivals_first,
        min_ore: raid.min_ore,
        cap_pct: crew.cap_pct,
        hashes: true,
    }
}

/// The doctrine version Adopt's writes become: ONE version, by GUILD, saved
/// after the writes went through each module's own setter (r24 6D's
/// `record_version`). An Adopt that changed nothing saves no version.
fn doctrine_version(words: &str, lines: &[String], via: &str) -> Option<Value> {
    if lines.is_empty() {
        return None;
    }
    let v = crate::mcp::doctrine_versions::record_version(lines.to_vec(), words, crate::mcp::doctrine_versions::Source::guild(via));
    serde_json::to_value(v).ok()
}

/// Adopt: write the chosen lines that change something of the member's as
/// ONE doctrine version (`adopted War plan v3 · 4 settings`). Every write is
/// the member's own local setting; nothing is signed.
pub fn apply_adopt(plan: &WarPlan, chosen: Option<&[usize]>) -> Result<Value, String> {
    let m = member_doctrine_now();
    let ap = adopt_plan(plan, &m);
    let picked = |i: usize| chosen.map_or(true, |c| c.contains(&i));
    // The writes run with the Orders log locked and its baseline moved past
    // them, so they become ONE doctrine version (by GUILD, below), never a
    // second YOU/AGENT revision the observer would record later.
    let done = crate::mcp::order_revisions::without_revision(|| -> Result<Vec<String>, String> {
    let mut raid = crate::mcp::auto_raid::get();
    let mut crew = crate::mcp::crew_work::get();
    let (mut raid_dirty, mut crew_dirty) = (false, false);
    let mut done: Vec<String> = Vec::new();
    for (i, l) in plan.lines.iter().enumerate() {
        if !picked(i) || !matches!(applies(l, &m), Applies::Change { .. }) {
            continue;
        }
        match l {
            PlanLine::GuildStanding { guild, name, standing } => {
                let st = crate::mcp::combat_lists::GuildStanding::parse(standing).ok_or("not a standing")?;
                let _ = crate::mcp::combat_lists::set_guild_standing(guild, Some(name.clone()), st);
            }
            PlanLine::PlayerRival { player, name, guild, until_ms } => {
                crate::mcp::combat_lists::upsert_grudge(player, Some(name.clone()), guild.clone(), None, Some(format!("War plan v{}", plan.version)), Some(*until_ms));
                if !raid.rivals_first {
                    raid.rivals_first = true;
                    raid_dirty = true;
                }
            }
            PlanLine::RaidFloor { min_ore } => {
                raid.min_ore = *min_ore;
                raid_dirty = true;
            }
            PlanLine::ClusterCap { cap_pct } => {
                crew.cap_pct = *cap_pct;
                crew_dirty = true;
            }
        }
        done.push(l.words());
    }
    if raid_dirty {
        crate::mcp::auto_raid::set(raid);
    }
    if crew_dirty {
        crate::mcp::crew_work::set(crew);
    }
    Ok(done)
    })?;
    let n = done.len();
    let words = format!("adopted War plan v{} \u{b7} {n} setting{}", plan.version, if n == 1 { "" } else { "s" });
    let version = doctrine_version(&words, &done, &format!("War plan v{}", plan.version));
    Ok(json!({ "ok": true, "changed": n, "of": ap.total, "words": words, "lines": done, "doctrine_version": version }))
}

/// The guild's War plans: frames from the guild room whose sender may
/// publish (on-chain rank, the ladder), one per version (the first wins).
pub fn plans_of(guild: &str) -> Vec<WarPlan> {
    let b = book(guild);
    let room = guild_room_id(guild);
    let ladder = ladder_of(guild);
    let mut out: Vec<WarPlan> = Vec::new();
    for s in b.plans.iter().filter(|s| room.as_deref().map_or(true, |r| r == s.room_id)) {
        let Some(sender) = crate::matrix::directory::player_id_of(&s.sender) else { continue };
        let rank = member_of(&sender).filter(|(g, _)| g == guild).and_then(|(_, r)| r);
        if may(&ladder, Right::Publish, rank).is_err() {
            continue;
        }
        let Some((version, lines)) = parse_plan(&s.content) else { continue };
        if out.iter().any(|p| p.version == version) {
            continue;
        }
        out.push(WarPlan { room_id: s.room_id.clone(), version, lines, by: sender, at_ms: s.at_ms, event_id: s.event_id.clone() });
    }
    out.sort_by_key(|p| p.version);
    out
}

// Old files record one answer for the entire guild. Only attribute it to a
// player when their own Matrix reaction corroborates that answer on this event.
fn member_plan_answer(book: &Book, guild: &str, player: &str, plan: &WarPlan) -> Option<String> {
    if let Some(answer) = book.member_answers.get(player).and_then(|answers| answers.get(&plan.event_id)) {
        return Some(answer.clone());
    }
    let old = book.answered.get(&plan.version)?;
    let key = match old.as_str() { "adopted" => ADOPTED, "declined" => DECLINED, _ => return None };
    let network = crate::matrix::store::key_for(guild, None);
    let identity = crate::matrix::session_for(&network).ok()?.user_id;
    if crate::matrix::directory::player_id_of(&identity).as_deref() != Some(player) { return None; }
    let recorded = crate::matrix::client::reactors_of(&network, &plan.room_id, &plan.event_id);
    recorded.iter().any(|(reaction, senders)| reaction == key && senders.contains(&identity)).then(|| old.clone())
}

fn war_plan_rows(guild: &str, me: &MemberView, _ladder: &Ladder) -> Vec<NeedRow> {
    let Some(plan) = plans_of(guild).into_iter().last() else { return Vec::new() };
    if plan.by == me.player || member_plan_answer(&book(guild), guild, &me.player, &plan).is_some() {
        return Vec::new();
    }
    let ap = adopt_plan(&plan, &member_doctrine_now());
    war_plan_row(guild, &plan, &ap, &crate::mcp::feed::name_of, member_of(&plan.by).and_then(|(_, r)| r)).into_iter().collect()
}

/// The War plan as a member's Needs-you row (C1:2h): `1 of 5 settings applies
/// to you · Adopt 1 setting ▸ · Decline`. None when nothing applies. Pure.
pub fn war_plan_row(guild: &str, plan: &WarPlan, ap: &AdoptPlan, names: &dyn Fn(&str) -> String, by_rank: Option<u64>) -> Option<NeedRow> {
    if ap.changes == 0 {
        return None;
    }
    let gname = names(guild);
    let by = names(&plan.by);
    let from = match by_rank {
        Some(k) => format!("from {by} \u{b7} rank {k} \u{b7} {}", hhmm(plan.at_ms)),
        None => format!("from {by} \u{b7} {}", hhmm(plan.at_ms)),
    };
    let title = format!("War plan v{} \u{b7} {gname}", plan.version);
    Some(NeedRow {
        key: format!("war-plan:{guild}:{}", plan.version),
        kind: NeedKind::WarPlan,
        room: NeedKind::WarPlan.room(),
        subject: Ref::new("guild", guild, Some(gname)),
        title,
        reason: format!("{from} \u{b7} {} of {} settings applies to you", ap.applies, ap.total),
        plan: Plan {
            label: ap.label.clone(),
            act: "war_plan_adopt".into(),
            args: json!({ "guild": guild, "version": plan.version, "event_id": plan.event_id,
                          "doors": [{ "label": "Decline", "act": "war_plan_decline" }] }),
            key: "open",
            charge: None,
        },
        since_ms: Some(plan.at_ms),
    })
}

/// A War plan's reach, from the answers posted to it (never from members'
/// doctrines, which stay private): `17 adopted · 3 declined · 6 no answer`.
pub fn reach(reactors: &[(String, Vec<String>)], members: &BTreeMap<String, (String, String)>, of: Option<u64>) -> Value {
    let count = |k: &str| reactors.iter().find(|(x, _)| x == k).map(|(_, w)| w.iter().filter(|u| members.contains_key(*u)).count() as u64).unwrap_or(0);
    let (a, d) = (count(ADOPTED), count(DECLINED));
    json!({ "adopted": a, "declined": d, "no_answer": of.map(|n| n.saturating_sub(a + d)), "of": of })
}

/// The next War plan's draft (C1:4): the officer's own settings as lines —
/// guild standings, hand-set Rivals with an expiry, Raid's ore floor and the
/// Cluster cap — so a plan is made where standings are already set
/// (Diplomacy, Rivals & allies). Each line is `new in vN` when the last
/// version did not carry it. Pure.
pub fn draft_lines(lists: &crate::mcp::combat_lists::CombatLists, min_ore: f64, cap_pct: u8, own_guild: &str, names: &dyn Fn(&str) -> String, now: f64) -> Vec<PlanLine> {
    let mut out = Vec::new();
    for r in &lists.rival_guilds {
        out.push(PlanLine::GuildStanding { guild: r.guild_id.clone(), name: r.label.clone().unwrap_or_else(|| names(&r.guild_id)), standing: "rival".into() });
    }
    for a in lists.allies.iter().filter(|a| a.guild_id != own_guild) {
        out.push(PlanLine::GuildStanding { guild: a.guild_id.clone(), name: names(&a.guild_id), standing: a.kind.word().to_ascii_lowercase() });
    }
    for g in lists.grudges.iter().filter(|g| g.source == crate::mcp::combat_lists::GrudgeSource::Manual && !g.muted && g.expires_ms.is_some_and(|e| e > now)) {
        out.push(PlanLine::PlayerRival { player: g.player_id.clone(), name: g.label.clone().unwrap_or_else(|| names(&g.player_id)), guild: g.guild_id.clone(), until_ms: g.expires_ms });
    }
    out.push(PlanLine::RaidFloor { min_ore });
    out.push(PlanLine::ClusterCap { cap_pct });
    out
}

/// `Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1`
/// (CANON r12: Rivals is always qualified). Pure.
pub fn standings_words(lists: &crate::mcp::combat_lists::CombatLists, names: &dyn Fn(&str) -> String, now: f64) -> String {
    let guilds: Vec<String> = lists.rival_guilds.iter().map(|r| r.label.clone().unwrap_or_else(|| names(&r.guild_id))).collect();
    let players: Vec<String> = lists.grudges.iter().filter(|g| !g.muted && !g.is_expired(now)).map(|g| g.label.clone().unwrap_or_else(|| names(&g.player_id))).collect();
    let part = |n: usize, one: &str, many: &str, who: &[String]| {
        let w = format!("{n} {}", if n == 1 { one } else { many });
        if who.is_empty() { w } else { format!("{w} ({})", who.join(", ")) }
    };
    let partners = lists.allies.iter().filter(|a| a.kind == crate::mcp::combat_lists::AllyKind::Partner).count();
    format!("Rivals {} \u{b7} {} \u{b7} {} \u{b7} Partners {partners}", guilds.len() + players.len(), part(guilds.len(), "guild", "guilds", &guilds), part(players.len(), "player", "players", &players))
}

// ── Commands ────────────────────────────────────────────────────────────────

/// Pure: who a guild post reaches (C1:2 Effect): the members with the app —
/// the guild room's joined players who are members on chain (a member's
/// Matrix account is made by the app's own sign-in) — and the rest, who read
/// the room. `None` when the room's members were not read.
pub fn audience_of(room_players: Option<usize>, members: Option<usize>) -> Value {
    match (room_players, members) {
        (Some(app), Some(all)) => json!({ "needs_you": app, "room_only": all.saturating_sub(app), "members": all }),
        (Some(app), None) => json!({ "needs_you": app, "room_only": null, "members": null }),
        _ => json!({ "needs_you": null, "room_only": null, "members": members }),
    }
}

async fn audience_in(guild: &str, key: &str) -> Value {
    let members = crate::mcp::perception::with_snapshot(|s| s.players.values().filter(|r| str_of(r.get("guildId")).as_deref() == Some(guild)).count()).filter(|n| *n > 0);
    let key = key.to_string();
    let app = match (crate::matrix::session_for(&key), crate::matrix::client::guild_room(&key).map(|r| r.room_id)) {
        (Ok(s), Some(room)) => crate::matrix::client::members(&s, &room).await.ok().map(|rows| {
            rows.iter()
                .filter_map(|r| r.get("player_id").and_then(|p| p.as_str()))
                .filter(|p| member_of(p).is_some_and(|(g, _)| g == guild))
                .count()
        }),
        _ => None,
    };
    audience_of(app, members)
}

fn primary_guild() -> Result<(String, String), String> {
    let me = primary().ok_or("no player signed in")?;
    let (g, _) = member_of(&me).ok_or("your guild is not read yet")?;
    Ok((me, g))
}

fn session() -> Result<(String, crate::matrix::store::Session, String), String> {
    let (_, guild) = primary_guild()?;
    let key = crate::matrix::store::key_for(&guild, None);
    let s = crate::matrix::session_for(&key)?;
    let room = guild_room_id(&guild).ok_or("no guild room joined yet")?;
    Ok((guild, s, room))
}

/// Z: the founder account of this install that answers for `guild`: one that
/// owns it, else one that serves in it (`signer::mcp_held_guilds`' rule).
async fn founder_in(guild: &str) -> Option<crate::mcp::signer::Held> {
    use crate::mcp::signer::{held, held_guilds_of, served_guilds, Kind};
    let all = held();
    let rows = crate::mcp::cosmos_client::CosmosClient::new().infra_list("guild", "Guild").await.unwrap_or_default();
    let owned = held_guilds_of(&rows, &all);
    pick_founder(guild, &owned.iter().map(|g| (g.guild_id.clone(), g.signer.held.clone())).collect::<Vec<_>>(), &served_guilds(&all, |pid| member_of(pid).map(|(g, _)| g), &owned.iter().map(|g| g.guild_id.clone()).collect::<Vec<_>>()))
        .filter(|h| h.kind == Kind::Founder)
}

/// Z: pure — an owning founder first, else a serving one.
pub fn pick_founder(guild: &str, owned: &[(String, crate::mcp::signer::Held)], serves: &[(String, crate::mcp::signer::Held)]) -> Option<crate::mcp::signer::Held> {
    use crate::mcp::signer::Kind;
    owned.iter().find(|(g, h)| g == guild && h.kind == Kind::Founder).or_else(|| serves.iter().find(|(g, _)| g == guild)).map(|(_, h)| h.clone())
}

/// Guild command's read (C1 1–5): the ladder (who may do what), your rights,
/// the rallies with their tallies, the Cluster priority, the War plans with
/// what each does for you, and the guild's Log.
#[tauri::command]
pub async fn mcp_guild_command(guild: Option<String>, rally_event: Option<String>) -> Result<Value, String> {
    let mine = primary_guild().ok();
    let guild = guild.map(|g| g.trim().to_string()).filter(|g| !g.is_empty()).or_else(|| mine.as_ref().map(|(_, g)| g.clone())).ok_or("no player signed in")?;
    // Z: the guild you serve in, as you; else a guild a founder account of yours
    // owns or serves in (mcp_held_guilds' rule), as that account.
    let (me, founder) = match &mine {
        Some((me, g)) if *g == guild => (me.clone(), None),
        _ => {
            let f = founder_in(&guild).await.ok_or("Guild command reads the guild you serve in, or one a founder account of yours owns or serves in")?;
            (f.player_id.clone(), Some(f))
        }
    };
    let key = crate::matrix::store::key_for(&guild, founder.as_ref().map(|f| f.player_id.as_str()));
    if founder.is_some() {
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        if let Ok(g) = client.infra_entity("guild", &guild).await {
            if let Some(o) = str_of(g.get("owner")).or_else(|| str_of(g.pointer("/Guild/owner"))) {
                if let Ok(mut m) = OWNERS.lock() {
                    m.insert(guild.clone(), o);
                }
            }
        }
    }
    let ladder = ladder_in(&guild, &key);
    let my_rank = member_of(&me).and_then(|(_, r)| r);
    // Z: in a founder's guild only the rally is posted as that account (its own
    // session); directing the Cluster, a War plan and the ladder are the primary's
    // acts in its own guild, so they are not offered there.
    let own = founder.is_none();
    let rights: Value = json!({
        "rally": may(&ladder, Right::Rally, my_rank).is_ok(),
        "direct": own && may(&ladder, Right::Direct, my_rank).is_ok(),
        "publish": own && may(&ladder, Right::Publish, my_rank).is_ok(),
        "set_ladder": own && owner_of(&guild).as_deref() == Some(me.as_str()),
    });
    let room = crate::matrix::client::guild_room(&key).map(|r| r.room_id);
    let rallies: Vec<Value> = rallies_live_in(&guild, &key, room.as_deref())
        .iter()
        .map(|r| {
            let reactors = crate::matrix::client::reactors_of(&key, &r.room_id, &r.event_id);
            let members = members_by_user(&guild, reactors.iter().flat_map(|(_, w)| w.iter()));
            json!({ "event_id": r.event_id, "room_id": r.room_id, "poster": r.poster, "poster_name": r.poster_name, "poster_rank": r.poster_rank,
                    "at_ms": r.at_ms, "rally": r.frame, "claim": r.claim.as_ref().map(|c| json!({ "player": c.0, "name": c.1 })),
                    "closed": r.closed, "mine": r.my_answers.first(), "my_answers": r.my_answers, "tally": rally_tally(&reactors, &members) })
        })
        .collect();
    let pr = priority_of(&guild).map(|(s, items, asked)| json!({ "items": items, "asked": asked, "by": crate::matrix::directory::player_id_of(&s.sender), "at_ms": s.at_ms }));
    let md = member_doctrine_now();
    let published = plans_of(&guild);
    let b = book(&guild);
    let answers: BTreeMap<u32, String> = published.iter().filter_map(|plan|
        member_plan_answer(&b, &guild, &me, plan).map(|answer| (plan.version, answer))
    ).collect();
    let plans: Vec<Value> = published.iter()
        .map(|p| {
            let reactors = crate::matrix::client::reactors_of(&key, room.as_deref().unwrap_or(""), &p.event_id);
            let members = members_by_user(&guild, reactors.iter().flat_map(|(_, w)| w.iter()));
            json!({ "version": p.version, "by": p.by, "by_name": crate::mcp::feed::name_of(&p.by), "at_ms": p.at_ms, "event_id": p.event_id, "room_id": p.room_id,
                    "lines": p.lines.iter().map(|l| json!({ "loop": l.loop_word(), "words": l.words(), "line": l })).collect::<Vec<_>>(),
                    "adopt": adopt_plan(p, &md), "my_response": answers.get(&p.version), "reach": reach(&reactors, &members, None) })
        })
        .collect();
    let lists = crate::mcp::combat_lists::get();
    let now = now_millis();
    let raid = crate::mcp::auto_raid::get();
    // Z: the draft and the standings are your own lists: none for a founder's guild.
    let draft = if founder.is_some() { Vec::new() } else { draft_lines(&lists, raid.min_ore, crate::mcp::crew_work::get().cap_pct, &guild, &crate::mcp::feed::name_of, now) };
    let last = plans_of(&guild).into_iter().last();
    let draft: Vec<Value> = draft
        .iter()
        .map(|l| json!({ "loop": l.loop_word(), "words": l.words(), "line": l, "new": last.as_ref().map_or(true, |p| !p.lines.contains(l)) }))
        .collect();
    Ok(json!({
        "guild": guild,
        "tip": crate::mcp::perception::with_snapshot(|s| s.height).filter(|h| *h > 0),
        "draft": draft,
        "standings": if founder.is_some() { json!([]) } else { json!(standings_words(&lists, &crate::mcp::feed::name_of, now)) },
        "audience": audience_in(&guild, &key).await,
        "signs_as": founder.as_ref().map(|f| json!({ "label": if f.label.is_empty() { f.name.clone() } else { f.label.clone() }, "id": f.player_id, "index": f.index, "kind": "founder" })),
        "session_key": key,
        "me": { "player": me, "rank": my_rank, "rights": rights },
        "ladder": ladder,
        "ladder_words": { "rally": ladder.words(Right::Rally), "direct": ladder.words(Right::Direct), "publish": ladder.words(Right::Publish) },
        "owner": owner_of(&guild),
        "rallies": rallies,
        "rally_outcome": rally_event.as_ref().and_then(|event| b.closed.get(event)),
        "rally_room_id": room,
        "rally_user_id": crate::matrix::session_for(&key).ok().map(|session| session.user_id),
        "priority": pr,
        "plans": plans,
        "answered": answers,
        "log": b.log,
    }))
}

/// Answer a rally with Contributing or Can't (the two buttons). Defending and
/// Raiding are posted by their acts only.
#[tauri::command(async)]
pub async fn mcp_rally_answer(event_id: String, answer: String, on: Option<bool>) -> Result<Value, String> {
    rally_answer_in(None, event_id, answer, on).await
}

/// Raid ▸ on a rally: a claim on the target's one visitor slot. First claim
/// wins: refused when another member holds it (`taken by Pike`). The claim
/// posts Raiding; the claimer's own Raid Ticket opens next, on their machine.
#[tauri::command(async)]
pub async fn mcp_rally_claim(event_id: String, release: Option<bool>) -> Result<Value, String> {
    rally_claim_in(None, event_id, release).await
}

// ── Z2 (app round 5): answering and claiming a rally as a founder account ────
//
// `matrix_rally_post` posts as the account a Comms session key names
// (`<guild>#<player>`, mcp_guild_command's `session_key`); answering and the
// raid claim now take the same key and speak as that account, never the primary.

/// Z2: a rally act's seat: the chain guild, the session key, the account it
/// speaks as, its Comms session and the guild room.
struct RallySeat {
    guild: String,
    key: String,
    me: String,
    session: crate::matrix::store::Session,
    room: String,
}

/// Z2, pure: a session key as `(guild, player)`. `0-16` is the primary's own
/// session in that guild; `0-16#1-5124` a founder account's.
pub fn parse_seat_key(key: &str) -> Result<(String, Option<String>), String> {
    let key = key.trim();
    let guild = crate::matrix::store::guild_of(key);
    let ok = |id: &str, kind: &str| id.split_once('-').is_some_and(|(k, n)| k == kind && !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()));
    if !ok(guild, "0") {
        return Err("that is not a guild's Comms account".into());
    }
    match crate::matrix::store::player_of(key) {
        None => Ok((guild.to_string(), None)),
        Some(p) if ok(p, "1") => Ok((guild.to_string(), Some(p.to_string()))),
        Some(_) => Err("that is not a player".into()),
    }
}

/// Z2, pure: why `player` may not answer or claim a rally in `guild`, or
/// `None`. The account must be a founder account of this install (the key's
/// speaker) and a member of the guild on chain. Answering and claiming need
/// no rung of the ladder (it rules posting, directing and publishing).
pub fn rally_seat_refusal(guild: &str, player: &str, founder: bool, member: Option<(String, Option<u64>)>) -> Option<String> {
    if !founder {
        return Some(format!("{player} is not a founder account of this install"));
    }
    match member {
        None => Some(format!("{player}'s guild is not read yet")),
        Some((g, _)) if g != guild => Some("that account is not a member of that guild".into()),
        Some(_) => None,
    }
}

/// Z2: the seat a rally act speaks from: `None` = the primary in the guild it
/// serves in (as before); `Some(key)` = the account that session key names.
fn rally_seat(session_key: Option<&str>) -> Result<RallySeat, String> {
    let key = session_key.map(str::trim).filter(|k| !k.is_empty());
    let parsed = key.map(parse_seat_key).transpose()?;
    match parsed {
        None | Some((_, None)) => {
            let (me, guild) = primary_guild()?;
            if let Some((g, None)) = &parsed {
                if *g != guild {
                    return Err("you are not a member of that guild".into());
                }
            }
            let (guild, session, room) = session()?;
            Ok(RallySeat { key: crate::matrix::store::key_for(&guild, None), guild, me, session, room })
        }
        Some((guild, Some(player))) => {
            let founder = crate::mcp::signer::held().iter().any(|h| h.player_id == player && h.kind == crate::mcp::signer::Kind::Founder);
            if let Some(why) = rally_seat_refusal(&guild, &player, founder, member_of(&player)) {
                return Err(why);
            }
            let key = crate::matrix::store::key_for(&guild, Some(&player));
            let session = crate::matrix::session_for(&key)?;
            let room = crate::matrix::client::guild_room(&key).map(|r| r.room_id).ok_or("no guild room joined yet")?;
            Ok(RallySeat { guild, key, me: player, session, room })
        }
    }
}

async fn rally_answer_in(session_key: Option<&str>, event_id: String, answer: String, on: Option<bool>) -> Result<Value, String> {
    if answer != CONTRIBUTING && answer != CANT {
        return Err("Contributing and Can't are answered here; Defending and Raiding by their acts".into());
    }
    let seat = rally_seat(session_key)?;
    crate::matrix::client::react(&seat.session, &seat.room, &event_id, &answer, on.unwrap_or(true)).await?;
    crate::mcp::needs_you::nudge();
    Ok(json!({ "ok": true, "guild": seat.guild, "event_id": event_id, "answer": answer, "as": seat.me, "session_key": seat.key }))
}

async fn rally_claim_in(session_key: Option<&str>, event_id: String, release: Option<bool>) -> Result<Value, String> {
    let RallySeat { guild, key, me, session: s, room } = rally_seat(session_key)?;
    if release.unwrap_or(false) {
        crate::matrix::client::react(&s, &room, &event_id, RAIDING, false).await?;
        return Ok(json!({ "ok": true, "released": true, "as": me, "session_key": key }));
    }
    let reactors = crate::matrix::client::reactors_of(&key, &room, &event_id);
    let members = members_by_user(&guild, reactors.iter().flat_map(|(_, w)| w.iter()));
    let raiding: Vec<String> = reactors.iter().find(|(k, _)| k == RAIDING).map(|(_, w)| w.clone()).unwrap_or_default();
    if let Some(c) = claim_winner(&raiding, &members) {
        if c.0 != me {
            return Err(format!("taken by {}", c.1));
        }
        return Ok(json!({ "ok": true, "claim": { "player": c.0, "name": c.1 }, "as": me, "session_key": key }));
    }
    crate::matrix::client::react(&s, &room, &event_id, RAIDING, true).await?;
    crate::mcp::needs_you::nudge();
    Ok(json!({ "ok": true, "claim": { "player": me, "name": crate::mcp::feed::name_of(&me) }, "as": me, "session_key": key }))
}

/// Z2: answer a rally (Contributing or Can't) as the account `guild_id` (a
/// Comms session key, `<guild>#<player>`) speaks as.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_rally_answer_as(guild_id: String, event_id: String, answer: String, on: Option<bool>) -> Result<Value, String> {
    rally_answer_in(Some(&guild_id), event_id, answer, on).await
}

/// Z2: claim (or release) a rally's target as the account `guild_id` speaks as.
#[tauri::command(async, rename_all = "snake_case")]
pub async fn mcp_rally_claim_as(guild_id: String, event_id: String, release: Option<bool>) -> Result<Value, String> {
    rally_claim_in(Some(&guild_id), event_id, release).await
}

/// A rally's answers, counted (members only; names only those who acted).
#[tauri::command]
pub async fn mcp_rally_tally(event_id: String, guild_id: Option<String>, room_id: Option<String>, user_id: Option<String>) -> Result<Value, String> {
    let (key, room, reactors) = match (guild_id, room_id, user_id) {
        (None, None, None) => {
            let (_, guild) = primary_guild()?;
            let room = guild_room_id(&guild).ok_or("no guild room joined yet")?;
            let reactors = crate::matrix::client::reactors_of(&guild, &room, &event_id);
            (guild, room, reactors)
        }
        (Some(key), Some(room), Some(user)) => {
            let session = crate::matrix::session_for(&key)?;
            if session.user_id != user {
                return Err("Comms account changed".into());
            }
            if !crate::matrix::client::guild_room(&key).is_some_and(|r| r.joined && r.room_id == room) {
                return Err("Open the original rally in the guild room to read its responses.".into());
            }
            let reactors = match crate::matrix::client::cached_rally_reactors(&key, &room, &event_id) {
                Some(reactors) => reactors,
                None => {
                    let result = crate::matrix::client::historical_rally_reactors(&session, &room, &event_id).await?;
                    if crate::matrix::session_for(&key)?.user_id != user { return Err("Comms account changed".into()); }
                    result
                }
            };
            (key, room, reactors)
        }
        _ => return Err("The Comms account, room and sender are required together.".into()),
    };
    let guild = crate::matrix::store::guild_of(&key);
    let members = members_by_user(guild, reactors.iter().flat_map(|(_, w)| w.iter()));
    let t = rally_tally(&reactors, &members);
    let raiding: Vec<String> = reactors.iter().find(|(k, _)| k == RAIDING).map(|(_, w)| w.clone()).unwrap_or_default();
    Ok(json!({ "event_id": event_id, "guild_id": key, "room_id": room, "tally": t, "claim": claim_winner(&raiding, &members).map(|c| json!({ "player": c.0, "name": c.1 })), "payoff": book(guild).closed.get(&event_id) }))
}

fn verify_priority_review(request: &Value, items: &[PriorityItem], guild: &str, operator: &str) -> Result<(), String> {
    if request["guild"].as_str() != Some(guild) || request["operator"].as_str() != Some(operator) {
        return Err("Account or guild changed.".into());
    }
    let expected: Vec<PriorityItem> = serde_json::from_value(request["expected"].clone()).map_err(|_| "Missing reviewed priorities.")?;
    if expected != items {
        return Err("Guild priorities changed. Review the current order.".into());
    }
    Ok(())
}

fn reordered_priorities(positions: &Value, items: &[PriorityItem]) -> Result<Vec<PriorityItem>, String> {
    let positions: Vec<usize> = serde_json::from_value(positions.clone()).map_err(|_| "Invalid priority positions.")?;
    let mut sorted = positions.clone();
    sorted.sort_unstable();
    if sorted.iter().copied().ne(0..items.len()) || positions == sorted {
        return Err("Choose a new order for the current priorities.".into());
    }
    Ok(positions.into_iter().map(|i| items[i].clone()).collect())
}

/// Direct ▸ (C1:3t): put a member's own mine or refine first from the next
/// rendezvous, until a time. Rank-gated (directing the Cluster).
#[tauri::command(async)]
pub async fn mcp_guild_priority_set(item: Value, until_ms: Option<f64>, undo: Option<bool>) -> Result<Value, String> {
    // A second local window must compare its review after the first publication is recorded.
    static PUBLISH: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _publish = PUBLISH.lock().await;
    let (guild, s, room) = session()?;
    may_now(&guild, Right::Direct)?;
    let me = primary().unwrap_or_default();
    let (items, asked) = priority_of(&guild).map(|(_, i, a)| (i, a)).unwrap_or_default();
    let reorder = item.get("positions").is_some();
    if reorder || item.get("review").is_some() {
        if let Err(error) = verify_priority_review(&item["review"], &items, &guild, &me) {
            return Ok(json!({ "ok": false, "before_submission": true, "error": error }));
        }
    }
    let next = if reorder {
        match reordered_priorities(&item["positions"], &items) {
            Ok(next) => next,
            Err(error) => return Ok(json!({ "ok": false, "before_submission": true, "error": error })),
        }
    } else if undo.unwrap_or(false) {
        // Undo restores the order before: the given list, as it was.
        serde_json::from_value::<Vec<PriorityItem>>(item.get("items").cloned().unwrap_or(Value::Null)).map_err(|_| "not a priority list")?
    } else {
        let mut it: PriorityItem = serde_json::from_value(item).map_err(|_| "not a task the Cluster takes")?;
        if !it.valid() {
            return Err("the Cluster directs members' own mine and refine only".into());
        }
        let tip = crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0);
        it.set_by = me.clone();
        it.at_ms = now_millis();
        it.from_epoch = Some(crate::mcp::crew_work::epoch_of(tip) + 1);
        it.until_ms = until_ms;
        put_first(&items, it)
    };
    let asked: Vec<PriorityItem> = if reorder { asked } else { asked.into_iter().filter(|a| !next.iter().any(|n| n.player == a.player && n.task == a.task && n.object == a.object)).collect() };
    let content = json!({ "v": 1, "items": next, "asked": asked });
    let ev = crate::matrix::client::send_event(&s, &room, PRIORITY, content.clone()).await?;
    note_event(&crate::matrix::store::key_for(&guild, None), &room, PRIORITY, &s.user_id, &ev, now_millis(), &content);
    log_push(&guild, LogRow { at_ms: now_millis(), words: format!("{} directed the Cluster", crate::mcp::feed::name_of(&me)), kind: Some("priority".into()), payoff: None });
    Ok(json!({ "ok": true, "event_id": ev, "items": next, "before": items }))
}

#[derive(Deserialize, PartialEq)]
pub struct PublicationReview {
    guild: String,
    player: String,
    room_id: String,
    user_id: String,
    previous_event: Option<String>,
    previous_version: u32,
}

/// Publish War plan vN (C1:4). Rank-gated (publishing).
#[tauri::command(async)]
pub async fn mcp_war_plan_publish(lines: Value, expected: Option<PublicationReview>) -> Result<Value, String> {
    static PUBLISH: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _publish = PUBLISH.lock().await;
    let (guild, s, room) = session()?;
    may_now(&guild, Right::Publish)?;
    let me = primary().ok_or("no player signed in")?;
    let previous = plans_of(&guild).pop();
    let observed = PublicationReview {
        guild: guild.clone(), player: me.clone(), room_id: room.clone(), user_id: s.user_id.clone(),
        previous_event: previous.as_ref().map(|p| p.event_id.clone()),
        previous_version: previous.as_ref().map_or(0, |p| p.version),
    };
    if expected.is_some_and(|review| review != observed) {
        return Ok(json!({"ok":false, "before_submission":true, "error":"The publisher, guild conversation or latest plan changed. Review publication again."}));
    }
    let version = observed.previous_version + 1;
    let content = json!({ "v": 1, "version": version, "lines": lines });
    parse_plan(&content).ok_or("a War plan line is not one this app can adopt")?;
    let ev = crate::matrix::client::send_event(&s, &room, WARPLAN, content.clone()).await?;
    note_event(&crate::matrix::store::key_for(&guild, None), &room, WARPLAN, &s.user_id, &ev, now_millis(), &content);
    log_push(&guild, LogRow { at_ms: now_millis(), words: format!("{} published War plan v{version}", crate::mcp::feed::name_of(&me)), kind: Some("war_plan".into()), payoff: None });
    let _ = crate::mcp::feed::report(FeedLine::new(Actor::Guild, format!("{} published War plan v{version}", crate::mcp::feed::name_of(&me))).about(Ref::new("guild", &guild, None)));
    Ok(json!({ "ok": true, "version": version, "event_id": ev, "room_id": room, "guild": guild, "user_id": s.user_id }))
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PlanReview {
    player: String,
    guild: String,
    event_id: String,
    room_id: String,
    user_id: Option<String>,
    answer: Option<String>,
}

impl PlanReview {
    fn verify(&self, expected: Option<&Self>) -> Result<(), String> {
        if expected.is_some_and(|review| review != self) {
            return Err("The player, guild plan, Comms identity or previous response changed. Review the plan again.".into());
        }
        Ok(())
    }
}

fn plan_context(version: Option<u32>) -> Result<(WarPlan, PlanReview, Option<crate::matrix::store::Session>), String> {
    let (player, guild) = primary_guild()?;
    let plans = plans_of(&guild);
    let plan = match version {
        Some(v) => plans.into_iter().find(|p| p.version == v),
        None => plans.into_iter().last(),
    }.ok_or("no matching War plan published")?;
    let key = crate::matrix::store::key_for(&guild, None);
    let session = crate::matrix::session_for(&key).ok()
        .filter(|s| guild_room_id(&guild).as_ref() == Some(&plan.room_id)
            && crate::matrix::directory::player_id_of(&s.user_id).as_ref() == Some(&player));
    let answer = member_plan_answer(&book(&guild), &guild, &player, &plan);
    let review = PlanReview { player, guild, event_id: plan.event_id.clone(), room_id: plan.room_id.clone(),
        user_id: session.as_ref().map(|s| s.user_id.clone()), answer };
    Ok((plan, review, session))
}

/// What a War plan version does for you (C1:4a).
#[tauri::command(async)]
pub fn mcp_war_plan_preview(version: Option<u32>) -> Result<Value, String> {
    let (plan, review, _) = plan_context(version)?;
    Ok(json!({ "plan": plan, "review": review, "adopt": adopt_plan(&plan, &member_doctrine_now()), "by_name": crate::mcp::feed::name_of(&plan.by) }))
}

/// Adopt the chosen settings and record this member’s response.
#[tauri::command(async)]
pub async fn mcp_war_plan_adopt(version: u32, lines: Option<Vec<usize>>, expected: Option<PlanReview>) -> Result<Value, String> {
    let (plan, review, session) = plan_context(Some(version))?;
    review.verify(expected.as_ref())?;
    let mut out = apply_adopt(&plan, lines.as_deref())?;
    out["response_confirmed"] = json!(answer_plan(&review, session, ADOPTED).await);
    Ok(out)
}

/// Declining records a response without changing Order settings.
#[tauri::command(async)]
pub async fn mcp_war_plan_decline(version: u32, expected: Option<PlanReview>) -> Result<Value, String> {
    let (_, review, session) = plan_context(Some(version))?;
    review.verify(expected.as_ref())?;
    let confirmed = answer_plan(&review, session, DECLINED).await;
    Ok(json!({ "ok": true, "version": version, "event_id": review.event_id, "declined": true, "response_confirmed": confirmed }))
}

async fn answer_plan(review: &PlanReview, session: Option<crate::matrix::store::Session>, key: &str) -> bool {
    with_book(&review.guild, |b| {
        b.member_answers.entry(review.player.clone()).or_default().insert(review.event_id.clone(),
            if key == ADOPTED { "adopted".into() } else { "declined".into() });
    });
    let confirmed = match session {
        Some(s) => crate::matrix::client::react(&s, &review.room_id, &review.event_id, key, true).await.is_ok(),
        None => false,
    };
    crate::mcp::needs_you::nudge();
    confirmed
}

/// Set the ladder (C1:5): the owner only; verified on read by every member.
#[tauri::command(async)]
pub async fn mcp_guild_ladder_set(rally: u64, direct: u64, publish: u64) -> Result<Value, String> {
    let (guild, s, room) = session()?;
    may_now(&guild, Right::SetLadder)?;
    let l = Ladder { set_ladder: 1, rally, direct, publish, by: None, at_ms: None };
    let frame = l.to_frame();
    Ladder::parse(&frame).ok_or("each rank is 1 to 101")?;
    let ev = crate::matrix::client::send_event(&s, &room, LADDER, frame.clone()).await?;
    note_event(&crate::matrix::store::key_for(&guild, None), &room, LADDER, &s.user_id, &ev, now_millis(), &frame);
    Ok(json!({ "ok": true, "event_id": ev, "ladder": l }))
}

// ── Tests ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn names(id: &str) -> String {
        match id {
            "1-195" => "Vesk", "1-640" => "Pike", "1-3371" => "Mirelle", "1-2788" => "Grell", "1-3368" => "Hollis",
            "1-874" => "Ilse", "1-529" => "Quell", "0-1" => "Orbital Hydro", "1-1" => "Corvane",
            _ => id,
        }
        .to_string()
    }

    fn rally(poster: &str, rank: Option<u64>) -> RallyView {
        RallyView {
            event_id: "$r1".into(),
            room_id: "!oh:h".into(),
            poster: poster.into(),
            poster_name: names(poster),
            poster_rank: rank,
            at_ms: 1_000.0,
            frame: crate::matrix::ping::rally_frame("2-6377", Some("1-3371"), Some("1-2788"), Some("9-2788"), Some("2-5851"),
                &["raid".into(), "contribute".into(), "watch".into()], true, "Grell on Mirelle. His home is open.").unwrap(),
            ..Default::default()
        }
    }

    fn member(p: &str, rank: u64, fleet_home: bool) -> MemberView {
        MemberView { player: p.into(), guild: "0-1".into(), rank: Some(rank), fleet_home, fleet: Some(format!("9-{}", &p[2..])), planet: Some(format!("2-{}", &p[2..])), in_sync: true }
    }

    #[test]
    fn watch_rally_notice_keeps_the_original_message_and_planet() {
        let rows = rally_rows(&[rally("1-195", Some(3))], &member("1-640", 3, false), &Ladder::default(), &names);
        let plan = &rows[0].plan;
        assert_eq!(plan.act, "map");
        for (key, value) in [("planet_id", "2-6377"), ("planet", "2-6377"), ("guild", "0-1"), ("room", "!oh:h"), ("event_id", "$r1")] {
            assert_eq!(plan.args[key], value);
        }
    }

    #[test]
    fn a_rank_101_member_gets_the_needs_you_row() {
        let ladder = Ladder::default();
        // Hollis: rank 101, joined last week, no fleet ready. Rank gates
        // posting, never receiving.
        let hollis = member("1-3368", 101, false);
        let rows = rally_rows(&[rally("1-195", Some(3))], &hollis, &ladder, &names);
        assert_eq!(rows.len(), 1, "every member, rank 101 included, gets the rally");
        let r = &rows[0];
        assert_eq!(r.kind, NeedKind::Rally);
        assert_eq!(r.room, crate::mcp::needs_you::Room::Military);
        assert_eq!(r.title, "Rally \u{b7} Mirelle's 2-6377");
        assert!(r.reason.starts_with("Grell raiding \u{b7} from Vesk \u{b7} rank 3"), "{}", r.reason);
        assert!(r.reason.contains("\u{201c}Grell on Mirelle. His home is open.\u{201d}"));
        assert_ne!(r.plan.act, "rally_claim", "no fleet ready: no Raid offered");
        // Pike, whose fleet is home: Raid ▸ is the claim.
        let pike = member("1-640", 3, true);
        let rows = rally_rows(&[rally("1-195", Some(3))], &pike, &ladder, &names);
        assert_eq!(rows[0].plan.act, "rally_claim");
        assert_eq!(rows[0].plan.label, "Raid Grell \u{b7} 2-5851 \u{b7} claims the slot \u{b7} your home opens");
        let doors = rows[0].plan.args["doors"].as_array().unwrap();
        assert_eq!(doors.iter().map(|d| d["label"].as_str().unwrap()).collect::<Vec<_>>(), ["Contribute", "Watch", "Can't"]);
        assert_eq!(doors[0]["dim"], "once a raid is claimed");
    }

    #[test]
    fn a_poster_below_the_ladder_is_refused() {
        let ladder = Ladder::default();
        // Posting: a rank-101 poster is refused with the ladder's words.
        let e = may(&ladder, Right::Rally, Some(101)).unwrap_err();
        assert_eq!(e, "posting a rally: rank 5 and better \u{b7} you are rank 101");
        assert!(may(&ladder, Right::Rally, Some(5)).is_ok() && may(&ladder, Right::Rally, Some(1)).is_ok());
        assert!(may(&ladder, Right::Direct, Some(5)).is_err() && may(&ladder, Right::Publish, Some(3)).is_ok());
        assert!(may(&ladder, Right::Rally, None).unwrap_err().contains("not read"));
        // Receiving: a rally from below the ladder is no row in anyone's app.
        let hollis = member("1-3368", 101, false);
        assert!(rally_rows(&[rally("1-311", Some(101))], &hollis, &ladder, &names).is_empty());
        assert!(rally_rows(&[rally("1-311", None)], &hollis, &ladder, &names).is_empty(), "an unread rank is not a pass");
        // The ladder counts only when the guild's owner set it (whole ids).
        let f = json!({ "v": 1, "set_ladder": 1, "rally": 101, "direct": 3, "publish": 3 });
        assert!(verified_ladder(&f, Some("1-1"), Some("1-1"), 0.0).is_some());
        assert!(verified_ladder(&f, Some("1-195"), Some("1-1"), 0.0).is_none(), "an officer cannot set it");
        assert!(verified_ladder(&f, Some("1-11"), Some("1-1"), 0.0).is_none(), "1-11 is not 1-1");
        assert!(verified_ladder(&f, Some("1-1"), None, 0.0).is_none(), "an unread owner verifies nothing");
        assert!(verified_ladder(&json!({ "v": 1, "rally": 0 }), Some("1-1"), Some("1-1"), 0.0).is_none());
    }

    #[test]
    fn the_poster_and_the_raided_member_draw_no_rally_row() {
        let ladder = Ladder::default();
        assert!(rally_rows(&[rally("1-195", Some(3))], &member("1-195", 3, true), &ladder, &names).is_empty());
        assert!(rally_rows(&[rally("1-195", Some(3))], &member("1-3371", 101, false), &ladder, &names).is_empty());
        let mut closed = rally("1-195", Some(3));
        closed.closed = true;
        assert!(rally_rows(&[closed], &member("1-640", 3, true), &ladder, &names).is_empty());
        // Mirelle's own raid row carries the rally instead.
        let mut row = NeedRow {
            key: "raid-on-us:2-6377".into(), kind: NeedKind::RaidOnUs, room: crate::mcp::needs_you::Room::Military,
            subject: Ref::new("raid", "2-6377", None), title: "Raid on us · 2-6377".into(), reason: "Grell at 2-6377".into(),
            plan: Plan { label: "Map 2-6377".into(), act: "map".into(), args: json!({}), key: "open", charge: None }, since_ms: None,
        };
        rally_on_my_raid(&mut row, &[rally("1-195", Some(3))], "1-3371", "0-1");
        assert!(row.reason.contains("Vesk, direct, ") && row.reason.ends_with("\u{201c}Grell on Mirelle. His home is open.\u{201d}"), "{}", row.reason);
        assert_eq!(row.plan.args["rally"], json!({"answers":"Defending","guild":"0-1","room":"!oh:h","event_id":"$r1"}));
    }

    #[test]
    fn first_claim_wins_and_others_read_taken_by_pike() {
        let mut members = BTreeMap::new();
        members.insert("@1-640:h".to_string(), ("1-640".to_string(), "Pike".to_string()));
        members.insert("@1-529:h".to_string(), ("1-529".to_string(), "Quell".to_string()));
        // A stranger's reaction never holds the slot; the first member's does.
        let raiding = vec!["@1-2788:h".to_string(), "@1-640:h".into(), "@1-529:h".into()];
        let c = claim_winner(&raiding, &members).unwrap();
        assert_eq!(c, ("1-640".to_string(), "Pike".to_string()));
        assert_eq!(taken_words(Some(&c), "1-529").as_deref(), Some("taken by Pike"));
        assert_eq!(taken_words(Some(&c), "1-640").as_deref(), Some("yours \u{b7} you hold the slot"));
        assert_eq!(claim_winner(&[], &members), None);
        // Quell's row after Pike's claim: no Raid; Contribute hashes Pike's proof.
        let mut r = rally("1-195", Some(3));
        r.claim = Some(c);
        let rows = rally_rows(&[r], &member("1-529", 3, true), &Ladder::default(), &names);
        assert!(rows[0].reason.contains("raid taken by Pike"), "{}", rows[0].reason);
        assert_eq!(rows[0].plan.act, "rally_answer");
        assert_eq!(rows[0].plan.label, "Contribute \u{b7} hashes Pike's raid proof on 2-5851");
    }

    #[test]
    fn the_tally_counts_members_only_and_never_names_cant() {
        let mut members = BTreeMap::new();
        for (u, p, n) in [("@1-3371:h", "1-3371", "Mirelle"), ("@1-640:h", "1-640", "Pike"), ("@1-874:h", "1-874", "Ilse"), ("@1-529:h", "1-529", "Quell"),
                          ("@1-3368:h", "1-3368", "Hollis"), ("@1-195:h", "1-195", "Vesk"), ("@1-311:h", "1-311", "Orrin"), ("@1-208:h", "1-208", "Fenwick")] {
            members.insert(u.to_string(), (p.to_string(), n.to_string()));
        }
        let r = |k: &str, w: &[&str]| (k.to_string(), w.iter().map(|x| x.to_string()).collect::<Vec<_>>());
        let reactors = vec![
            r(DEFENDING, &["@1-3371:h"]),
            r(RAIDING, &["@1-640:h"]),
            r(CONTRIBUTING, &["@1-874:h", "@1-529:h", "@1-3368:h", "@1-195:h", "@1-2788:h"]),
            r(CANT, &["@1-311:h", "@1-208:h"]),
            r(":okay:", &["@1-195:h"]),
        ];
        let t = rally_tally(&reactors, &members);
        assert_eq!(t.total, 8, "8 answered = 1 + 1 + 4 + 2; Grell's reaction and a chat key are not answers");
        let k = |key: &str| t.keys.iter().find(|x| x.key == key).cloned().unwrap();
        assert_eq!(k(CONTRIBUTING).count, 4);
        assert_eq!(k(CONTRIBUTING).names, ["Hollis", "Ilse", "Quell", "Vesk"]);
        assert_eq!(k(CANT).count, 2);
        assert!(k(CANT).names.is_empty(), "Can't is a count, never names");
        assert_eq!(k(DEFENDING).names, ["Mirelle"]);
    }

    #[test]
    fn rally_answers_count_players_across_aliases_and_shared_display_names() {
        let members = BTreeMap::from([
            ("@a:h".into(), ("1-1".into(), "Echo".into())),
            ("@a:other".into(), ("1-1".into(), "Echo".into())),
            ("@b:h".into(), ("1-2".into(), "Echo".into())),
        ]);
        let ids = vec!["@a:h".into(), "@a:other".into(), "@b:h".into()];
        let tally = rally_tally(&[(DEFENDING.into(), ids.clone()), (CANT.into(), ids)], &members);
        assert_eq!(tally.total, 4);
        let defenders = tally.keys.iter().find(|k| k.key == DEFENDING).unwrap();
        assert_eq!(defenders.count, 2);
        assert_eq!(defenders.names, ["Echo · 1-1", "Echo · 1-2"]);
        assert!(tally.keys.iter().find(|k| k.key == CANT).unwrap().names.is_empty());
    }

    #[test]
    fn priority_reorder_checks_the_reviewed_items_and_actor() {
        let (items, _) = parse_priority(&json!({"v":1,"items":[
            {"player":"1-2","task":"mine","object":"5-7","from_epoch":10,"until_ms":80.0},
            {"player":"1-2","task":"mine","object":"5-9","from_epoch":14},
            {"player":"1-3","task":"refine","set_by":"1-4","ore":22.0}
        ]})).unwrap();
        let request = json!({"expected":items,"guild":"0-5","operator":"1-1"});
        verify_priority_review(&request, &items, "0-5", "1-1").unwrap();
        let order = reordered_priorities(&json!([1,2,0]), &items).unwrap();
        assert_eq!(order, vec![items[1].clone(),items[2].clone(),items[0].clone()]);
        assert!(verify_priority_review(&request, &order, "0-5", "1-1").is_err());
        assert!(verify_priority_review(&request, &items, "0-6", "1-1").is_err());
        assert!(verify_priority_review(&request, &items, "0-5", "1-4").is_err());
        for invalid in [json!([0,1,2]),json!([0,0,2]),json!([1,2,3]),json!([0,1]),json!([-1,1,2])] {
            assert!(reordered_priorities(&invalid, &items).is_err());
        }
    }

    #[test]
    fn priority_orders_ahead_of_pay() {
        use crate::mcp::crew_work::{order_tasks_ranked, CrewTask};
        let task = |obj: &str, owner: &str, t: TaskType| CrewTask { object_id: obj.into(), owner_player: owner.into(), task: t, block_start: 100, difficulty_target: 28_000, planet_id: None };
        let mut tasks = vec![task("5-1", "1-195", TaskType::Refine), task("5-2", "1-3368", TaskType::Refine), task("5-3", "1-640", TaskType::Refine), task("5-4", "1-3390", TaskType::Mine)];
        // Vesk pays 1 α per difficulty, nobody else does.
        let mut rates = std::collections::HashMap::new();
        rates.insert("1-195".to_string(), 1.0);
        let items = vec![
            PriorityItem { task: "refine".into(), player: "1-640".into(), object: None, ore: Some(880.0), set_by: "1-195".into(), at_ms: 0.0, from_epoch: Some(43_190), until_ms: None },
            PriorityItem { task: "refine".into(), player: "1-3368".into(), object: None, ore: Some(180.0), set_by: "1-874".into(), at_ms: 0.0, from_epoch: None, until_ms: None },
            PriorityItem { task: "mine".into(), player: "1-3390".into(), object: None, ore: None, set_by: "1-195".into(), at_ms: 0.0, from_epoch: None, until_ms: None },
        ];
        // Before the next rendezvous, Pike's item is not in force yet.
        order_tasks_ranked(&mut tasks, 43_189, &rates, &priority_keys(&items, 43_189, 0.0));
        assert_eq!(tasks.iter().map(|t| t.object_id.as_str()).collect::<Vec<_>>(), ["5-2", "5-4", "5-1", "5-3"]);
        // From it: Pike's refine leads, then Hollis, Tobin, and only then pay.
        order_tasks_ranked(&mut tasks, 43_190, &rates, &priority_keys(&items, 43_190, 0.0));
        assert_eq!(tasks.iter().map(|t| t.object_id.as_str()).collect::<Vec<_>>(), ["5-3", "5-2", "5-4", "5-1"]);
        // No priority: pay leads as before.
        order_tasks_ranked(&mut tasks, 43_190, &rates, &[]);
        assert_eq!(tasks[0].object_id, "5-1");
        // An expired item is not in force; Direct ▸ puts a task first once.
        assert!(priority_keys(&[PriorityItem { until_ms: Some(5.0), ..items[1].clone() }], 1, 10.0).is_empty());
        let moved = put_first(&items[1..], items[0].clone());
        assert_eq!(moved.iter().map(|i| i.player.as_str()).collect::<Vec<_>>(), ["1-640", "1-3368", "1-3390"]);
        assert_eq!(put_first(&moved, items[1].clone()).len(), 3, "a task is in the list once");
        // Strict frames: replicant work, a raid proof or a bad id are not priorities.
        assert!(parse_priority(&json!({ "v": 1, "items": [{ "task": "raid", "player": "1-640" }] })).is_none());
        assert!(parse_priority(&json!({ "v": 1, "items": [{ "task": "refine", "player": "2-640" }] })).is_none());
        assert!(parse_priority(&json!({ "v": 1, "items": [{ "task": "refine", "player": "1-640" }] })).is_some());
    }

    #[test]
    fn member_plan_responses_are_scoped_to_player_and_published_event() {
        let plan = plan_v3();
        let mut book = Book::default();
        book.member_answers.entry("1-401".into()).or_default().insert(plan.event_id.clone(), "declined".into());
        let restored: Book = serde_json::from_value(serde_json::to_value(book).unwrap()).unwrap();
        assert_eq!(member_plan_answer(&restored, "0-1", "1-401", &plan).as_deref(), Some("declined"));
        assert_eq!(member_plan_answer(&restored, "0-1", "1-402", &plan), None);
        let replaced = WarPlan { event_id: "$replacement".into(), ..plan.clone() };
        assert_eq!(member_plan_answer(&restored, "0-1", "1-401", &replaced), None);
        let old: Book = serde_json::from_value(json!({"answered":{"3":"adopted"}})).unwrap();
        assert_eq!(member_plan_answer(&old, "0-1", "1-402", &plan), None);
    }

    #[tokio::test]
    async fn member_plan_offline_decisions_are_saved_independently() {
        let plan = plan_v3();
        let first = PlanReview { guild: "0-900000000".into(), player: "1-500".into(),
            event_id: plan.event_id.clone(), room_id: plan.room_id.clone(), user_id: None, answer: None };
        let second = PlanReview { player: "1-501".into(), ..first.clone() };
        assert!(!answer_plan(&first, None, ADOPTED).await);
        assert!(!answer_plan(&second, None, DECLINED).await);
        let saved = book(&first.guild);
        assert_eq!(member_plan_answer(&saved, &first.guild, &first.player, &plan).as_deref(), Some("adopted"));
        assert_eq!(member_plan_answer(&saved, &second.guild, &second.player, &plan).as_deref(), Some("declined"));
    }

    #[test]
    fn member_plan_review_detects_changed_actor_room_event_and_response() {
        let snapshot = PlanReview { player: "1-401".into(), guild: "0-1".into(), event_id: "$plan".into(),
            room_id: "!guild:h".into(), user_id: Some("@1-401:h".into()), answer: None };
        assert!(snapshot.verify(Some(&snapshot)).is_ok());
        for changed in [
            PlanReview { player: "1-402".into(), ..snapshot.clone() },
            PlanReview { guild: "0-2".into(), ..snapshot.clone() },
            PlanReview { event_id: "$other".into(), ..snapshot.clone() },
            PlanReview { room_id: "!other:h".into(), ..snapshot.clone() },
            PlanReview { user_id: None, ..snapshot.clone() },
            PlanReview { answer: Some("declined".into()), ..snapshot.clone() },
        ] { assert!(changed.verify(Some(&snapshot)).is_err()); }
    }

    fn plan_v3() -> WarPlan {
        WarPlan {
            room_id: "!guild:h".into(),
            version: 3,
            by: "1-195".into(),
            at_ms: 0.0,
            event_id: "$w3".into(),
            lines: vec![
                PlanLine::GuildStanding { guild: "0-12".into(), name: "Rekt Gang".into(), standing: "rival".into() },
                PlanLine::GuildStanding { guild: "0-21".into(), name: "Lumen Accord".into(), standing: "partner".into() },
                PlanLine::PlayerRival { player: "1-2788".into(), name: "Grell".into(), guild: None, until_ms: Some(1_765_180_800_000.0) },
                PlanLine::RaidFloor { min_ore: 1000.0 },
                PlanLine::ClusterCap { cap_pct: 30 },
            ],
        }
    }

    #[test]
    fn adopt_computes_4_settings() {
        // Pike: runs Raid and Patrol, already floors Raid at 1,000 ore, gives
        // the Cluster 100% of spare; Rivals first off.
        let pike = MemberDoctrine { runs_raid: true, runs_patrol: true, min_ore: 1000.0, cap_pct: 100, hashes: true, ..Default::default() };
        let ap = adopt_plan(&plan_v3(), &pike);
        assert_eq!((ap.changes, ap.applies, ap.total), (4, 5, 5));
        assert_eq!(ap.label, "Adopt 4 settings");
        let words: Vec<String> = ap.lines.iter().map(|l| l["applies"]["words"].as_str().unwrap_or("").to_string()).collect();
        assert_eq!(words[0], "Patrol's hunt list: + Rekt Gang first \u{b7} their replicants");
        assert_eq!(words[1], "never picked: + Lumen Accord");
        assert!(words[2].starts_with("Grell is a Rival until ") && words[2].ends_with("Rivals first: off \u{2192} on"), "{}", words[2]);
        assert_eq!(ap.lines[3]["applies"]["state"], "already");
        assert_eq!(words[3], "already yours: 1,000");
        assert_eq!(words[4], "Cluster work: 100% \u{2192} 30% spare");
        // Rival on Rekt Gang and "Patrol hunts them first" are one line.
        assert_eq!(plan_v3().lines[0].words(), "Rekt Gang 0-12 \u{b7} Rival \u{b7} Patrol hunts them first \u{b7} their replicants");
        // Hollis: no armada, in the Cluster: 1 of 5 applies.
        let hollis = MemberDoctrine { cap_pct: 100, hashes: true, ..Default::default() };
        let ap = adopt_plan(&plan_v3(), &hollis);
        assert_eq!((ap.changes, ap.applies, ap.label.as_str()), (1, 1, "Adopt 1 setting"));
        let row = war_plan_row("0-1", &plan_v3(), &ap, &names, Some(3)).unwrap();
        assert!(row.reason.ends_with("1 of 5 settings applies to you"), "{}", row.reason);
        assert_eq!(row.title, "War plan v3 \u{b7} Orbital Hydro");
        assert_eq!(row.plan.label, "Adopt 1 setting");
        // Nothing to change: no row.
        let none = MemberDoctrine { cap_pct: 30, hashes: true, ..Default::default() };
        assert!(war_plan_row("0-1", &plan_v3(), &adopt_plan(&plan_v3(), &none), &names, Some(3)).is_none());
    }

    #[test]
    fn roster_separates_unread_quiet_and_attacked_planets() {
        let planet = "2-980137245";
        let read = || roster_extra("1-980137245", Some(planet));
        assert!(read().get("under_attack").is_none());
        crate::mcp::spectator::note_raid_frame(planet, "raid_status", &json!({"status":"ongoing","fleet_id":"9-980137245"}));
        let observed = crate::mcp::spectator::cached_raid_observation(planet).unwrap();
        let row = read();
        assert_eq!(row["under_attack"]["fleet"], "9-980137245");
        assert_eq!(row["under_attack"]["observed_ms"], observed.at_ms);
        crate::mcp::spectator::note_raid_frame(planet, "block_raid_start", &json!({"block_start_raid":0}));
        assert_eq!(read().get("under_attack"), Some(&Value::Null));
    }

    #[test]
    fn the_roster_row_adds_only_what_was_read() {
        assert_eq!(member_extra(None, None), json!({}), "nothing read: nothing added, never a 0");
        let v = member_extra(Some(Some(("1-2788".into(), "Grell".into()))), None);
        assert_eq!(v["under_attack"]["by_name"], "Grell");
        assert!(v.get("armada").is_none());
        let v = member_extra(None, Some((412, 142, true, 7)));
        assert_eq!((v["armada"].as_u64(), v["raiders"].as_u64(), v["cluster"]["guild"].as_u64()), (Some(412), Some(142), Some(7)));
        assert_eq!(member_extra(None, Some((0, 0, false, 0)))["cluster"], "own work");
    }

    #[test]
    fn the_draft_is_the_officers_own_settings_and_rivals_are_qualified() {
        use crate::mcp::combat_lists::{Ally, AllyKind, CombatLists, Grudge, GrudgeSource, RivalGuild};
        let now = 1_000.0;
        let mut l = CombatLists::default();
        l.rival_guilds.push(RivalGuild { guild_id: "0-12".into(), label: Some("Rekt Gang".into()), since_ms: None });
        l.allies.push(Ally { guild_id: "0-21".into(), kind: AllyKind::Partner, since_ms: None });
        l.allies.push(Ally { guild_id: "0-1".into(), kind: AllyKind::Ally, since_ms: None });
        let grell: Grudge = serde_json::from_value(json!({ "player_id": "1-2788", "label": "Grell", "source": "manual", "expires_ms": now + 7.0 * 86_400_000.0 })).unwrap();
        let kestrin: Grudge = serde_json::from_value(json!({ "player_id": "1-5001", "label": "Kestrin", "source": "auto", "last_seen_ms": now })).unwrap();
        assert_eq!((grell.source, kestrin.source), (GrudgeSource::Manual, GrudgeSource::Auto));
        l.grudges = vec![grell, kestrin];
        let names = |id: &str| if id == "0-21" { "Lumen Accord".to_string() } else { id.to_string() };
        let d = draft_lines(&l, 1000.0, 30, "0-1", &names, now);
        let kinds: Vec<String> = d.iter().map(|x| x.words()).collect();
        assert_eq!(d.len(), 5, "{kinds:?}");
        assert_eq!(kinds[1], "Lumen Accord 0-21 \u{b7} Partner \u{b7} never picked");
        assert!(kinds[2].starts_with("Grell 1-2788 \u{b7} Rival until "), "only a hand-set Rival with an expiry");
        assert_eq!(standings_words(&l, &names, now), "Rivals 3 \u{b7} 1 guild (Rekt Gang) \u{b7} 2 players (Grell, Kestrin) \u{b7} Partners 1");
        assert_eq!(audience_of(Some(26), Some(40)), json!({ "needs_you": 26, "room_only": 14, "members": 40 }));
        assert_eq!(audience_of(None, Some(40))["needs_you"], Value::Null, "an unread room is no number");
    }

    #[test]
    fn war_plan_frames_are_read_strictly() {
        let p = plan_v3();
        let frame = json!({ "v": 1, "version": 3, "lines": p.lines });
        assert_eq!(parse_plan(&frame), Some((3, p.lines.clone())));
        assert!(parse_plan(&json!({ "v": 1, "version": 3, "lines": [] })).is_none());
        assert!(parse_plan(&json!({ "v": 1, "version": 3, "lines": [{ "kind": "guild_standing", "guild": "1-12", "name": "x", "standing": "rival" }] })).is_none());
        assert!(parse_plan(&json!({ "v": 1, "version": 3, "lines": [{ "kind": "cluster_cap", "cap_pct": 130 }] })).is_none());
        assert!(parse_plan(&json!({ "v": 2, "version": 3, "lines": p.lines })).is_none());
    }

    #[test]
    fn the_payoff_is_one_guild_line_with_its_acts_and_a_room_door() {
        let mut r = rally("1-195", Some(3));
        r.claim = Some(("1-640".into(), "Pike".into()));
        let o = Outcome { word: "repelled".into(), kept_ore: Some(640.0), taken_ore: Some(880.0), taker: Some("Pike".into()), hulls_lost: Some(0), at_ms: 2_000.0, ..Default::default() };
        let t = crate::mcp::tally::Tally { total: 8, keys: vec![crate::mcp::tally::KeyCount { key: CANT.into(), count: 2, names: vec![] }] };
        let acts = vec![FeedLine::new(Actor::Guild, "Vesk rallied the guild room")];
        let record = payoff_json(&r, &o, &t);
        assert_eq!(record["fleet"], r.frame["raid"]["fleet"]);
        let l = payoff_line(&r, &o, &t, &names, acts);
        assert_eq!(l.actor, Actor::Guild);
        assert_eq!(l.words, "Rally \u{b7} Grell on Mirelle's 2-6377 \u{b7} repelled \u{b7} kept 640 ore \u{b7} Pike took 880 from Grell's 2-5851 \u{b7} 0 hulls lost");
        assert_eq!(l.door.as_ref().map(|d| (d.kind.as_str(), d.id.as_str())), Some(("room", "!oh:h")));
        assert_eq!(l.lines.len(), 1);
        assert_eq!(l.more.as_ref().unwrap()["answered"], 8);
        assert!(l.refs.iter().any(|x| x.id == "1-2788") && l.refs.iter().any(|x| x.id == "1-3371"));
        // Nothing read, nothing printed: no ore, no hulls, no invented 0.
        let bare = payoff_line(&r, &Outcome { word: "attacker left".into(), at_ms: 2_000.0, ..Default::default() }, &t, &names, vec![]);
        assert_eq!(bare.words, "Rally \u{b7} Grell on Mirelle's 2-6377 \u{b7} attacker left");
    }

    // Z: guild command for a founder account's guild.
    #[test]
    fn a_founder_guild_is_read_as_the_founder_that_owns_it_else_one_serving_in_it() {
        use crate::mcp::signer::{Held, Kind};
        let h = |pid: &str, kind: Kind| Held { index: 7, player_id: pid.into(), address: String::new(), name: pid.into(), label: "ashfall".into(), kind };
        let owned = vec![("0-16".to_string(), h("1-5124", Kind::Founder)), ("0-30".to_string(), h("1-271", Kind::Replicant))];
        let serves = vec![("0-22".to_string(), h("1-5125", Kind::Founder))];
        assert_eq!(pick_founder("0-16", &owned, &serves).map(|x| x.player_id), Some("1-5124".into()));
        assert_eq!(pick_founder("0-22", &owned, &serves).map(|x| x.player_id), Some("1-5125".into()), "serving in it");
        assert_eq!(pick_founder("0-30", &owned, &serves), None, "a replicant's guild is no founder's");
        assert_eq!(pick_founder("0-9", &owned, &serves), None);
    }

    #[test]
    fn a_founder_reads_the_ladder_through_its_own_session_key() {
        assert_eq!(crate::matrix::store::key_for("0-16", Some("1-5124")), "0-16#1-5124");
        // No room joined on that session: the default ladder, never another guild's.
        assert_eq!(ladder_in("0-16", "0-16#1-5124"), Ladder::default());
    }

    /// Z2: a rally answer or claim speaks from the seat its session key names.
    #[test]
    fn z2_rally_seat_key_parses_the_guild_and_the_founder() {
        assert_eq!(parse_seat_key("0-16#1-5124"), Ok(("0-16".into(), Some("1-5124".into()))));
        assert_eq!(parse_seat_key(" 0-16 "), Ok(("0-16".into(), None)), "the primary's own session");
        assert!(parse_seat_key("1-5124").is_err(), "a player is no guild");
        assert!(parse_seat_key("0-16#2-77").is_err(), "a planet speaks as no one");
        assert!(parse_seat_key("0-16#1-").is_err());
        assert!(parse_seat_key("0-1234567890#1-5").is_err(), "whole ids only");
        assert!(parse_seat_key("").is_err());
    }

    /// Z2: the account it speaks as must be a founder of this install and stand in the guild.
    #[test]
    fn z2_rally_seat_refuses_a_stranger_another_guild_and_an_unread_one() {
        let m = |g: &str, r: Option<u64>| Some((g.to_string(), r));
        assert_eq!(rally_seat_refusal("0-16", "1-5124", true, m("0-16", Some(3))), None);
        assert_eq!(rally_seat_refusal("0-16", "1-5124", true, m("0-16", None)), None, "no rung is needed to answer");
        assert_eq!(rally_seat_refusal("0-16", "1-5124", true, m("0-22", Some(1))).as_deref(), Some("that account is not a member of that guild"));
        assert_eq!(rally_seat_refusal("0-16", "1-5124", true, None).as_deref(), Some("1-5124's guild is not read yet"));
        assert_eq!(rally_seat_refusal("0-16", "1-5124", false, m("0-16", Some(1))).as_deref(), Some("1-5124 is not a founder account of this install"), "a replicant's session never answers");
    }
}
