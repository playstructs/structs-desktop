//! Inviting a person to a guild, at a rank, to do something.
//!
//! The chain's invitation (`MsgGuildMembershipInvite`) names a PLAYER and
//! carries nothing: who accepts it is a member at the entry rank. This is the
//! same invitation, grown:
//!
//! * it is made to a PERSON. They choose which of their accounts joins: their
//!   own, by the chain's own invitation; or a new one made IN the guild
//!   (`MsgGuildMembershipJoinProxy`): their app picks an unused key, signs
//!   `GUILD<g>ADDRESS<a>NONCE0` with it, and the guild's side lets the
//!   address in.
//! * it says the RANK they come in at and what they MAY DO. A rank alone lets
//!   nobody do anything (it settles who may remove whom); what an officer does
//!   comes from rights granted on the guild. Both are set by the inviter's
//!   app right after the account joins. Left alone (entry rank, no rights) it
//!   is the plain invitation.
//!
//! Sending an invitation is the inviter's leave for exactly that: to let in
//! the ONE account its receiver answers with, and to give that account the
//! rank and rights the invitation names. Nothing else is signed unasked.
//!
//! WHO a new account belongs to is proved, not read off the account. A grant
//! on it (`PermAll` to Tern) shows that Tern may use it, never that nobody
//! else can: anyone can make an account, grant it to Tern and keep the key. So
//! the receiver also signs the claim with their own registered key
//! ([`Claim::by`]), and the chain's address record says whose key that is. A
//! conversation, a display name or a homeserver proves nothing. Their own
//! account needs no proof: the chain says it joined.
//!
//! Changing a guild's OWNER is a separate act, for somebody already in it
//! ([`deal`]): the chain moves a guild in ONE signature and asks the new
//! owner nothing, so it is checked when shown and again when signed, and
//! anything that moved in between refuses it. Whoever holds Admin may change
//! the owner too, which is why Admin stands apart from the other rights.

use std::sync::{LazyLock, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::founders::Signer;
use crate::mcp::guild_admin::bits;

/// The key a frame rides under beside a message body.
pub const KEY: &str = "structs.invite";
/// How long an invitation stands.
pub const OFFER_MS: f64 = 7.0 * 86_400_000.0;
/// What a code starts with.
const CODE: &str = "invite.";
/// Attempts made on their own before the inviter is asked to press RETRY.
const TRIES: u32 = 3;
/// The worst rank there is to give (the guild's entry rank is at most this by the app's own steppers).
const WORST: u64 = 101;

// ── What an officer may do ──────────────────────────────────────────────────

/// The rights an invitation and a member's page speak of, each the bits it
/// stands for on the guild object. Making tokens moves treasury Alpha into the
/// bank (`guild_cache.go` BankMint: `vault.CanUseBy(player, TokenTransfer)`),
/// so `token` carries that bit as well. `admin` may change the owner.
pub const RIGHTS: &[(&str, u64)] = &[
    ("members", bits::GUILD_MEMBERSHIP),
    ("token", bits::GUILD_TOKEN_MINT | bits::GUILD_TOKEN_BURN | bits::TOKEN_TRANSFER),
    ("treasury", bits::TOKEN_TRANSFER),
    // On the guild: which station new members land on. The rest of it is on each station the guild owns ([`station_msgs`]).
    ("stations", bits::GUILD_SUBSTATION_UPDATE),
    ("join_rules", bits::GUILD_JOIN_CONSTRAINTS_UPDATE),
    ("details", bits::UPDATE | bits::GUILD_ENDPOINT_UPDATE | bits::GUILD_UGC_UPDATE),
    ("admin", bits::ADMIN),
];

/// Pure: known names only, each once, in the table's order.
pub fn rights_of(names: &[String]) -> Result<Vec<String>, String> {
    if let Some(n) = names.iter().find(|n| !RIGHTS.iter().any(|(k, _)| k == n)) {
        return Err(format!("'{n}' is not a right"));
    }
    Ok(RIGHTS.iter().filter(|(k, _)| names.iter().any(|n| n == k)).map(|(k, _)| k.to_string()).collect())
}

pub fn rights_bits(names: &[String]) -> u64 {
    RIGHTS.iter().filter(|(k, _)| names.iter().any(|n| n == k)).fold(0, |a, (_, b)| a | b)
}

/// Pure: the rights `held` covers whole.
pub fn rights_in(held: u64) -> Vec<String> {
    RIGHTS.iter().filter(|(_, b)| held & b == *b).map(|(k, _)| k.to_string()).collect()
}

fn now() -> f64 {
    crate::hasher::types::now_millis()
}

fn is_id(s: &str, kind: &str) -> bool {
    s.split_once('-').is_some_and(|(k, n)| k == kind && !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn is_event(s: &str) -> bool {
    s.starts_with('$') && (2..=255).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_graphic())
}

fn str_at<'a>(v: &'a Value, p: &str) -> &'a str {
    v.pointer(p).and_then(|x| x.as_str()).unwrap_or("")
}

fn num(v: Option<&Value>) -> u64 {
    v.and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0)
}

// ── The claim: which account, and whose ─────────────────────────────────────

/// A public key (33 bytes, hex) and its signature (64 bytes, hex).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Signed {
    pub key: String,
    pub sig: String,
}

/// "`holder` joins `guild` with `account`", signed by the holder.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Claim {
    pub guild: String,
    /// The person: the player whose registered key signed `by`.
    pub holder: String,
    /// The `structs1…` address of the account to be made. (Their own account
    /// needs no claim: it answers the chain's own invitation itself.)
    pub account: String,
    /// What to call a new account. Cosmetic.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
    /// A new account's own consent to join the guild (the chain's proof).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub proof: Option<Signed>,
    pub by: Signed,
}

/// The text the holder's own key signs. Never the shape of a transaction.
pub fn claim_text(guild: &str, account: &str, holder: &str) -> String {
    format!("STRUCTS INVITE 1 GUILD {guild} ACCOUNT {account} TO {holder}")
}

/// Pure: the address of a 33-byte compressed key (hex), when `sig` signs `text` with it.
fn signed_by(text: &str, s: &Signed) -> Result<String, String> {
    use k256::ecdsa::signature::Verifier;
    let pk = hex::decode(s.key.trim()).map_err(|_| "the key is not hex".to_string())?;
    if pk.len() != 33 {
        return Err("the key is not a compressed key".into());
    }
    let vk = k256::ecdsa::VerifyingKey::from_sec1_bytes(&pk).map_err(|_| "the key is not a key".to_string())?;
    let raw = hex::decode(s.sig.trim()).map_err(|_| "the signature is not hex".to_string())?;
    if raw.len() != 64 {
        return Err("the signature is not 64 bytes".into());
    }
    let sig = k256::ecdsa::Signature::from_slice(&raw).map_err(|_| "the signature is malformed".to_string())?;
    vk.verify(text.as_bytes(), &sig).map_err(|_| "the signature is not for this".to_string())?;
    cosmrs::crypto::secp256k1::VerifyingKey::from_sec1_bytes(&pk)
        .map(cosmrs::crypto::PublicKey::from)
        .map_err(|_| "the key is not a key".to_string())?
        .account_id("structs")
        .map(|a| a.to_string())
        .map_err(|e| e.to_string())
}

impl Claim {
    pub fn is_new(&self) -> bool {
        self.account.starts_with("structs1")
    }

    /// Pure: both signatures hold together. Answers the holder's signing
    /// address, which [`prove_holder`] looks up on chain.
    pub fn check(&self) -> Result<String, String> {
        if !is_id(&self.guild, "0") || !is_id(&self.holder, "1") {
            return Err("the claim names no guild and player".into());
        }
        if self.is_new() {
            let p = self.proof.as_ref().ok_or("the new account did not sign")?;
            crate::mcp::guild_admin::verify_join_proof(&self.guild, &self.account, 0, &p.key, &p.sig)?;
        } else {
            return Err("the claim names no new account".into());
        }
        signed_by(&claim_text(&self.guild, &self.account, &self.holder), &self.by)
    }

    pub fn code(&self) -> String {
        use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
        format!("{CODE}{}", URL_SAFE_NO_PAD.encode(serde_json::to_vec(self).unwrap_or_default()))
    }

    /// Pure: a pasted code, whole and sound, or why not.
    pub fn from_code(s: &str) -> Result<Claim, String> {
        use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
        let t: String = s.chars().filter(|c| !c.is_whitespace()).collect();
        let body = t.strip_prefix(CODE).ok_or("that is not an invite code")?;
        if body.len() > 2000 {
            return Err("that code is too long".into());
        }
        let raw = URL_SAFE_NO_PAD.decode(body).map_err(|_| "that code is cut short or changed".to_string())?;
        let c: Claim = serde_json::from_slice(&raw).map_err(|_| "that code is cut short or changed".to_string())?;
        c.check().map_err(|e| format!("that code does not hold: {e}"))?;
        Ok(c)
    }
}

pub fn is_code(s: &str) -> bool {
    s.trim_start().starts_with(CODE)
}

// ── The frames ──────────────────────────────────────────────────────────────

pub fn offer_frame(guild: &str, to: &str, ends_ms: f64, rank: u64, rights: &[String]) -> Value {
    json!({ "v": 1, "kind": "offer", "guild": guild, "to": to, "ends": ends_ms as u64, "rank": rank, "rights": rights })
}

fn answer_frame(kind: &str, offer: &str, claim: Option<&Claim>) -> Value {
    let mut f = json!({ "v": 1, "kind": kind, "offer": offer });
    if let Some(c) = claim {
        f["claim"] = serde_json::to_value(c).unwrap_or(Value::Null);
    }
    f
}

/// The frame a message carries, whole and sound, or `None`. Rebuilt from its
/// own fields: nothing else a stranger wrote travels on. An `accept` with no
/// claim says their own account joined (the chain has the last word).
pub fn parse(content: &Value) -> Option<Value> {
    let f = content.get(KEY)?;
    if f.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let s = |k: &str| f.get(k).and_then(|v| v.as_str()).unwrap_or("");
    match s("kind") {
        "offer" => {
            let ends = f.get("ends")?.as_u64()?;
            let rank = f.get("rank")?.as_u64()?;
            let names: Vec<String> = f.get("rights")?.as_array()?.iter().map(|x| x.as_str().map(String::from)).collect::<Option<Vec<_>>>()?;
            let rights = rights_of(&names).ok()?;
            (is_id(s("guild"), "0") && is_id(s("to"), "1") && (1..=WORST).contains(&rank) && ends < 9_007_199_254_740_991).then(|| offer_frame(s("guild"), s("to"), ends as f64, rank, &rights))
        }
        k @ ("decline" | "withdraw") => is_event(s("offer")).then(|| answer_frame(k, s("offer"), None)),
        "accept" if is_event(s("offer")) => match f.get("claim") {
            None | Some(Value::Null) => Some(answer_frame("accept", s("offer"), None)),
            Some(c) => {
                let c: Claim = serde_json::from_value(c.clone()).ok()?;
                c.check().ok()?;
                Some(answer_frame("accept", s("offer"), Some(&c)))
            }
        },
        _ => None,
    }
}

/// What a reader without this app sees.
pub fn body_for(f: &Value, guild_name: &str) -> String {
    match str_at(f, "/kind") {
        "offer" => format!("Invitation · {guild_name} {} · rank {}", str_at(f, "/guild"), num(f.get("rank"))),
        "accept" => format!("Invitation accepted · {guild_name}"),
        "decline" => format!("Invitation declined · {guild_name}"),
        _ => format!("Invitation withdrawn · {guild_name}"),
    }
}

// ── What this account has open ──────────────────────────────────────────────

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    #[default]
    Offered,
    Declined,
    Withdrawn,
    /// An account is on its way in, or in and not yet at its rank and rights.
    Accepted,
    Done,
}

/// One invitation, on either side of it; or a code's account on the inviter's
/// side (`id` is `code:<address>`, no room).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Offer {
    pub id: String,
    pub key: String,
    pub room: String,
    pub guild: String,
    /// Who invites, and who is invited.
    pub from: String,
    pub from_user: String,
    pub to: String,
    pub rank: u64,
    pub rights: Vec<String>,
    pub at_ms: f64,
    pub ends_ms: f64,
    /// We sent it.
    pub mine: bool,
    /// Sent by THIS install: the one that lets the account in and sets its
    /// rank and rights (two installs of one player would otherwise both sign).
    pub local: bool,
    /// The chain's own invitation to `to` went out with it.
    pub on_chain: bool,
    /// The station they connect to; empty is the guild's entry station.
    pub station: String,
    pub state: State,
    pub claim: Option<Claim>,
    /// The account that joined, once the chain has it.
    pub player: Option<String>,
    pub error: Option<String>,
    pub tries: u32,
    pub done_ms: f64,
}

impl Offer {
    pub fn expired(&self, at: f64) -> bool {
        self.state == State::Offered && at > self.ends_ms
    }
    pub fn open(&self, at: f64) -> bool {
        matches!(self.state, State::Offered | State::Accepted) && !self.expired(at)
    }
}

/// An account of ours made for one guild, waiting to be let in.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Prepared {
    pub guild: String,
    pub index: u32,
    pub address: String,
    pub label: String,
    pub name: String,
    pub player: Option<String>,
    /// The invitation it answers; empty when it was made for a code.
    pub offer: String,
    pub claim: Claim,
    pub at_ms: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub offers: Vec<Offer>,
    pub accounts: Vec<Prepared>,
}

static BOOK: LazyLock<Mutex<(Option<String>, Book)>> = LazyLock::new(|| Mutex::new((None, Book::default())));

fn primary() -> Option<String> {
    crate::mcp::delegation::primary_player_id()
}

fn file_for(pid: &str) -> String {
    format!("guild_invites.{pid}.json")
}

/// Read or change the signed-in player's book; a change is on disk before
/// this answers.
fn book<R>(f: impl FnOnce(&mut Book) -> R) -> Result<R, String> {
    let me = primary().ok_or("no active player")?;
    let mut g = BOOK.lock().unwrap_or_else(|e| e.into_inner());
    if g.0.as_deref() != Some(me.as_str()) {
        *g = (Some(me.clone()), crate::mcp::config_store::load_config(&file_for(&me)));
    }
    let before = g.1.clone();
    let r = f(&mut g.1);
    if g.1 != before {
        if let Err(e) = crate::mcp::config_store::try_save_config(&file_for(&me), &g.1) {
            g.1 = before;
            return Err(format!("the invitation could not be saved: {e}"));
        }
        crate::mcp::needs_you::nudge();
    }
    Ok(r)
}

fn find(id: &str) -> Result<Offer, String> {
    book(|b| b.offers.iter().find(|o| o.id == id).cloned())?.ok_or_else(|| "that invitation is not known here".into())
}

fn change(id: &str, f: impl FnOnce(&mut Offer)) -> Result<(), String> {
    book(|b| {
        if let Some(o) = b.offers.iter_mut().find(|o| o.id == id) {
            f(o)
        }
    })
}

/// Where a frame came from.
pub struct Seen<'a> {
    pub me: &'a str,
    pub key: &'a str,
    pub room: &'a str,
    pub event: &'a str,
    pub sender: &'a str,
    /// The player the sender's id names. A claim, not a proof.
    pub player: &'a str,
    pub is_self: bool,
    pub ts: f64,
}

/// Pure: fold one frame into the book. An invitation is ours only when we
/// sent it or it names us; an answer counts only in its own room, from the
/// right side, while it stands; a new account's claim must be for that guild
/// and that player. The first answer stands. An answer with no claim moves
/// nothing here: the chain says when their own account has joined.
pub fn apply(b: &mut Book, f: &Value, s: &Seen) {
    match str_at(f, "/kind") {
        "offer" => {
            let to = str_at(f, "/to");
            if b.offers.iter().any(|o| o.id == s.event) || s.player.is_empty() || (!s.is_self && to != s.me) || to == s.player {
                return;
            }
            b.offers.push(Offer {
                id: s.event.into(),
                key: s.key.into(),
                room: s.room.into(),
                guild: str_at(f, "/guild").into(),
                from: s.player.into(),
                from_user: s.sender.into(),
                to: to.into(),
                rank: num(f.get("rank")),
                rights: f["rights"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
                at_ms: s.ts,
                // Never longer than an invitation can stand, whatever the message says.
                ends_ms: (num(f.get("ends")) as f64).min(s.ts + OFFER_MS),
                mine: s.is_self,
                ..Default::default()
            });
            if b.offers.len() > 300 {
                let at = now();
                let drop = b.offers.iter().position(|o| !o.open(at)).unwrap_or(0);
                b.offers.remove(drop);
            }
        }
        kind => {
            let Some(o) = b.offers.iter_mut().find(|o| o.id == str_at(f, "/offer") && o.room == s.room) else { return };
            // Taken back any time before they are in; everything else only while it stands open.
            if o.state != State::Offered && !(kind == "withdraw" && o.state == State::Accepted && o.player.is_none()) {
                return;
            }
            let by_sender = s.sender == o.from_user;
            match kind {
                "withdraw" if by_sender => o.state = State::Withdrawn,
                "decline" if !by_sender && s.player == o.to => o.state = State::Declined,
                "accept" if !by_sender && s.player == o.to && s.ts <= o.ends_ms => {
                    let Some(c) = f.get("claim").and_then(|c| serde_json::from_value::<Claim>(c.clone()).ok()) else { return };
                    if c.guild == o.guild && c.holder == o.to {
                        o.claim = Some(c);
                        o.state = State::Accepted;
                    }
                }
                _ => {}
            }
        }
    }
}

/// Messages just synced: fold any frame (the primary's own sign-in only).
pub fn on_messages(app: &tauri::AppHandle, key: &str, room: &str, messages: &[crate::matrix::client::Message]) {
    if key.contains('#') || !messages.iter().any(|m| m.invite.is_some()) {
        return;
    }
    fold_messages(key, room, messages);
    CHECK_NOW.store(true, std::sync::atomic::Ordering::SeqCst);
    let app = app.clone();
    tauri::async_runtime::spawn(async move { tick(&app).await });
}

fn fold_messages(key: &str, room: &str, messages: &[crate::matrix::client::Message]) {
    let Some(me) = primary() else { return };
    let _ = book(|b| {
        for m in messages {
            let Some(f) = &m.invite else { continue };
            apply(b, f, &Seen { me: &me, key, room, event: &m.event_id, sender: &m.sender, player: m.player_id.as_deref().unwrap_or(""), is_self: m.is_self, ts: m.ts as f64 });
        }
    });
}

// ── The chain's own answers (always read now, never from a cache) ───────────

async fn guild_now(client: &CosmosClient, guild: &str) -> Result<Value, String> {
    if !is_id(guild, "0") {
        return Err(format!("'{guild}' is not a guild"));
    }
    let v = client.query_entity("guild", guild).await.map_err(|e| format!("guild {guild}: {e}"))?;
    v.get("Guild").cloned().filter(|g| str_at(g, "/id") == guild).ok_or_else(|| format!("no guild {guild} on chain"))
}

async fn player_now(client: &CosmosClient, id: &str) -> Result<Value, String> {
    let v = client.query_entity("player", id).await.map_err(|e| format!("player {id}: {e}"))?;
    v.get("Player").cloned().filter(|p| str_at(p, "/id") == id).ok_or_else(|| format!("no player {id} on chain"))
}

fn guild_name(guild: &str, g: &Value) -> String {
    crate::guild_directory::guild_name(guild).filter(|n| !n.trim().is_empty()).or_else(|| Some(str_at(g, "/name").to_string()).filter(|n| !n.trim().is_empty())).unwrap_or_else(|| guild.to_string())
}

/// The identity of ours that acts for `guild`: its owner when that is ours,
/// else one of ours that is in it (the primary first, then a founder account).
async fn guild_signer(client: &CosmosClient, guild: &str) -> Result<(Signer, Value), String> {
    let g = guild_now(client, guild).await?;
    if let Ok((s, _)) = owner_signer(client, guild).await {
        return Ok((s, g));
    }
    let me = Signer::primary()?;
    if str_at(&player_now(client, &me.player_id).await?, "/guildId") == guild {
        return Ok((me, g));
    }
    for v in crate::mcp::founders::founders() {
        let Some(pid) = v.player_id.filter(|p| !p.is_empty()) else { continue };
        if player_now(client, &pid).await.is_ok_and(|p| str_at(&p, "/guildId") == guild) {
            return Ok((crate::mcp::founders::resolve(Some(&pid))?, g));
        }
    }
    Err(format!("none of your accounts is in {guild}"))
}

/// The identity of ours that owns `guild`, to sign for it.
async fn owner_signer(client: &CosmosClient, guild: &str) -> Result<(Signer, Value), String> {
    let g = guild_now(client, guild).await?;
    let owner = str_at(&g, "/owner").to_string();
    let signer = if primary().as_deref() == Some(owner.as_str()) { Signer::primary()? } else { crate::mcp::founders::resolve(Some(&owner)).map_err(|_| format!("you do not own {guild}"))? };
    Ok((signer, g))
}

/// The claim's own signature belongs to a registered key of the holder, and
/// that key may act for them (Admin): a restricted key on their account
/// cannot join a guild in their name.
async fn prove_holder(client: &CosmosClient, c: &Claim) -> Result<(), String> {
    let address = c.check()?;
    let (player, perms) = client.address_record(&address).await?;
    if player.as_deref() != Some(c.holder.as_str()) {
        return Err(format!("not signed by {}", c.holder));
    }
    if perms & bits::ADMIN == 0 {
        return Err(format!("signed with a restricted key of {}", c.holder));
    }
    Ok(())
}

/// What an account is, as the chain has it now.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Account {
    pub player: String,
    pub member: bool,
    pub rank: u64,
    /// The person has full control of it (always, for their own account).
    pub held: bool,
    /// Another guild it owns.
    pub owns: Option<String>,
}

impl Account {
    /// Pure: why it cannot become the owner.
    pub fn problems(&self, guild: &str, holder: &str) -> Vec<String> {
        let mut out = Vec::new();
        if !self.held {
            out.push(format!("{holder} does not hold {} yet", self.player));
        }
        if !self.member {
            out.push(format!("{} is not a member of {guild}", self.player));
        }
        if let Some(g) = &self.owns {
            out.push(format!("{} already owns {g}", self.player));
        }
        out
    }
}

/// Pure: the guild (other than `guild`) that `player` owns among `rows`.
pub fn owns_among(rows: &[Value], player: &str, guild: &str) -> Option<String> {
    rows.iter().find(|g| str_at(g, "/owner") == player && str_at(g, "/id") != guild).map(|g| str_at(g, "/id").to_string())
}

async fn account(client: &CosmosClient, guild: &str, player: &str, holder: &str, live: bool) -> Result<Account, String> {
    let p = player_now(client, player).await?;
    let member = str_at(&p, "/guildId") == guild;
    let guilds = if live { client.infra_list_live("guild", "Guild").await } else { client.infra_list("guild", "Guild").await }?;
    let held = player == holder || crate::mcp::delegation::has_full_control(client.permission_value(player, holder).await?);
    Ok(Account { player: player.into(), member, rank: if member { num(p.get("guildRank")) } else { 0 }, held, owns: owns_among(&guilds, player, guild) })
}

/// Who may fully use `player` besides itself. Pure over its grant rows.
pub fn holders(grants: &[(String, u64)], player: &str) -> Vec<String> {
    grants.iter().filter(|(w, b)| w != player && crate::mcp::delegation::has_full_control(*b)).map(|(w, _)| w.clone()).collect()
}

async fn grants_on(client: &CosmosClient, object: &str) -> Result<Vec<(String, u64)>, String> {
    let rows = crate::mcp::guild_admin::walk(client, &format!("/structs/permission/object/{object}"), "permissionRecords").await?;
    Ok(crate::mcp::guild_admin::parse_object_grants(&rows, object))
}

// ── Rank and rights: what an officer is given ───────────────────────────────

/// Pure: the messages that take a member from what they have to what they are
/// to have. A right only partly held, and not asked for, is left as it is.
/// `add_only`: an invitation gives, it never takes.
pub fn standing_msgs(guild: &str, player: &str, has_rank: u64, held: u64, rank: u64, rights: &[String], add_only: bool) -> Vec<(String, Value)> {
    let want = rights_bits(rights);
    let mut out = Vec::new();
    if rank > 0 && rank != has_rank {
        out.push(("/structs.structs.MsgPlayerUpdateGuildRank".to_string(), json!({ "playerId": player, "guildRank": rank.to_string(), "guildId": guild })));
    }
    let give = want & !held;
    if give != 0 {
        out.push(("/structs.structs.MsgPermissionGrantOnObject".to_string(), json!({ "objectId": guild, "playerId": player, "permissions": give.to_string() })));
    }
    if !add_only {
        let take = RIGHTS.iter().filter(|(k, b)| held & b == *b && !rights.iter().any(|r| r == k)).fold(0, |a, (_, b)| a | b) & !want;
        if take != 0 {
            out.push(("/structs.structs.MsgPermissionRevokeOnObject".to_string(), json!({ "objectId": guild, "playerId": player, "permissions": take.to_string() })));
        }
    }
    out
}

/// What STATIONS is on a station itself: who is on it, its power, its cap and
/// name. A right on the guild never reaches its stations, and choosing one as
/// the entry asks for Connect on it too (`msg_server_guild_update_entry_substation_id.go`).
pub const ON_STATIONS: u64 = bits::SUBSTATION_CONNECTION | bits::SOURCE_ALLOCATION | bits::UPDATE;

/// Pure: the messages that give (or take back) STATIONS on each of the
/// guild's own stations. `held`: what the player has on each.
pub fn station_msgs(player: &str, held: &[(String, u64)], give: bool) -> Vec<(String, Value)> {
    held.iter()
        .filter_map(|(id, b)| {
            let off = if give { ON_STATIONS & !b } else { ON_STATIONS & b };
            (off != 0).then(|| {
                let t = if give { "/structs.structs.MsgPermissionGrantOnObject" } else { "/structs.structs.MsgPermissionRevokeOnObject" };
                (t.to_string(), json!({ "objectId": id, "playerId": player, "permissions": off.to_string() }))
            })
        })
        .collect()
}

/// The stations a guild owns, and what `player` holds on each.
async fn on_guild_stations(client: &CosmosClient, guild: &str, player: &str) -> Result<Vec<(String, u64)>, String> {
    let mut out = Vec::new();
    for s in client.infra_list("substation", "Substation").await? {
        if str_at(&s, "/owner") == guild {
            let id = str_at(&s, "/id").to_string();
            let b = client.permission_value(&id, player).await?;
            out.push((id, b));
        }
    }
    Ok(out)
}

/// Whether `signer` may give `rank` and `rights` on the guild: the owner may
/// anything; anyone else needs Admin, and every right they hand on.
async fn may_give(client: &CosmosClient, g: &Value, signer: &Signer, entry: u64, rank: u64, rights: &[String]) -> Result<(), String> {
    if (rank == entry && rights.is_empty()) || str_at(g, "/owner") == signer.player_id {
        return Ok(());
    }
    let held = client.permission_value(str_at(g, "/id"), &signer.player_id).await?;
    if held & bits::ADMIN == 0 {
        return Err("a rank or a right needs Admin".into());
    }
    let missing = rights_bits(rights) & !held;
    if missing != 0 {
        return Err(format!("you cannot give what you do not hold: {}", bits::describe(missing)));
    }
    Ok(())
}

/// A member as they stand, and what would be signed to make them `rank` with
/// `rights`. Read now.
async fn member_plan(client: &CosmosClient, guild: &str, player: &str, rank: u64, rights: &[String], add_only: bool) -> Result<(Signer, Vec<(String, Value)>, Value), String> {
    let rights = rights_of(rights)?;
    if !is_id(player, "1") || !(1..=WORST).contains(&rank) {
        return Err(format!("a rank is 1 to {WORST}"));
    }
    let (signer, g) = guild_signer(client, guild).await?;
    let entry = num(g.get("entryRank"));
    let mut why = Vec::new();
    let p = player_now(client, player).await?;
    if str_at(&p, "/guildId") != guild {
        why.push(format!("{player} is not a member of {guild}"));
    }
    if str_at(&g, "/owner") == player {
        why.push(format!("{player} owns {guild}"));
    }
    let has = num(p.get("guildRank"));
    let held = client.permission_value(guild, player).await?;
    let mut msgs = standing_msgs(guild, player, has, held, rank, &rights, add_only);
    // STATIONS reaches the guild's own stations only for its owner, who may
    // give anything there; an admin of the guild has no say on them.
    let (want, had) = (rights.iter().any(|r| r == "stations"), rights_in(held).iter().any(|r| r == "stations"));
    let stations = if (want || had && !add_only) && str_at(&g, "/owner") == signer.player_id { on_guild_stations(client, guild, player).await? } else { Vec::new() };
    if stations.len() > 40 {
        why.push(format!("{guild} has {} stations: give them from Access", stations.len()));
    }
    msgs.extend(station_msgs(player, &stations, want));
    if !msgs.is_empty() && str_at(&g, "/owner") != signer.player_id {
        // Anything here needs Admin; what is handed on (or taken) needs holding.
        let touched: Vec<String> = RIGHTS.iter().filter(|(k, b)| rights.iter().any(|r| r == k) != (held & b == *b)).map(|(k, _)| k.to_string()).collect();
        let mine = client.permission_value(guild, &signer.player_id).await?;
        if mine & bits::ADMIN == 0 {
            why.push("a rank or a right needs Admin".into());
        } else if rights_bits(&touched) & !mine != 0 {
            why.push(format!("you cannot give or take what you do not hold: {}", bits::describe(rights_bits(&touched) & !mine)));
        }
    }
    let view = json!({
        "ok": why.is_empty(), "problems": why, "guild": guild, "guild_name": guild_name(guild, &g), "player": player, "name": crate::mcp::feed::name_of(player),
        "signer": signer.player_id, "signer_label": if signer.is_primary() { crate::mcp::feed::name_of(&signer.player_id) } else { signer.label.clone() },
        "rank_now": has, "rank": rank, "rights_now": rights_in(held), "rights": rights, "entry_rank": entry, "messages": said(&msgs),
        "stations": stations.iter().map(|(s, _)| s.clone()).collect::<Vec<_>>(),
    });
    Ok((signer, msgs, view))
}

fn said(msgs: &[(String, Value)]) -> Vec<Value> {
    msgs.iter().map(|(t, p)| json!({ "message": t.trim_start_matches("/structs.structs."), "payload": p })).collect()
}

fn problems(v: &Value) -> String {
    v["problems"].as_array().map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("; ")).unwrap_or_default()
}

// ── Changing the owner ──────────────────────────────────────────────────────

/// Pure: the one transaction, in the order the chain must run it. The old
/// owner signs all of it, so the owner changes LAST: after it they may do
/// nothing here. A rank is set only on a member, and only when it changes.
pub fn messages(guild: &str, old: &str, old_rank: Option<u64>, new: &Account, old_after: u64, take_back: &[(String, u64)]) -> Vec<(String, Value)> {
    let rank = |who: &str, r: u64| ("/structs.structs.MsgPlayerUpdateGuildRank".to_string(), json!({ "playerId": who, "guildRank": r.to_string(), "guildId": guild }));
    let mut out: Vec<(String, Value)> = take_back
        .iter()
        .map(|(who, b)| ("/structs.structs.MsgPermissionRevokeOnObject".to_string(), json!({ "objectId": guild, "playerId": who, "permissions": b.to_string() })))
        .collect();
    if new.member && new.rank != 1 {
        out.push(rank(&new.player, 1));
    }
    if old_rank.is_some_and(|r| old_after > 0 && r != old_after) {
        out.push(rank(old, old_after));
    }
    out.push(("/structs.structs.MsgGuildUpdateOwnerId".to_string(), json!({ "guildId": guild, "owner": new.player })));
    out
}

struct Deal {
    signer: Signer,
    msgs: Vec<(String, Value)>,
    view: Value,
    ok: bool,
    why: Vec<String>,
}

/// Everything changing the owner needs, read now. `holder` is the person the
/// account is for; an account that came by an invitation or a code of ours is
/// proved by its claim, any other by the chain's own holder of it.
async fn deal(client: &CosmosClient, guild: &str, player: &str, holder: &str, stay: bool) -> Result<Deal, String> {
    if !is_id(player, "1") || !is_id(holder, "1") {
        return Err("changing the owner names an account and a person".into());
    }
    let take_back = !stay;
    let (signer, g) = owner_signer(client, guild).await?;
    let mut why: Vec<String> = Vec::new();
    if player == signer.player_id {
        why.push(format!("{player} owns {guild} already"));
    }
    let new = account(client, guild, player, holder, true).await?;
    why.extend(new.problems(guild, holder));
    // Whose it is: the claim that brought it here, else the chain's holder.
    let claim = book(|b| b.offers.iter().find(|o| o.mine && o.guild == guild && o.player.as_deref() == Some(player)).and_then(|o| o.claim.clone()))?;
    let proved = match &claim {
        Some(c) => {
            if c.holder != holder {
                why.push(format!("{player} was claimed by {}, not {holder}", c.holder));
            }
            if let Err(e) = prove_holder(client, c).await {
                why.push(e);
            }
            true
        }
        None => false,
    };
    if !proved {
        let who = holders(&grants_on(client, player).await?, player);
        match who.as_slice() {
            [] if player == holder => {}
            [one] if one == holder => {}
            [] => why.push(format!("{player} is nobody's account but its own")),
            [one] => why.push(format!("{player} is {one}'s account")),
            many => why.push(format!("{player} is held by {} players", many.len())),
        }
    }
    let on_guild = grants_on(client, guild).await?;
    let ours: std::collections::HashSet<String> = crate::mcp::signer::held().into_iter().map(|h| h.player_id).collect();
    let mine: Vec<(String, u64)> = on_guild.iter().filter(|(w, _)| ours.contains(w) && *w != signer.player_id && w != player).cloned().collect();
    let keeps: Vec<Value> = on_guild
        .iter()
        .filter(|(w, _)| *w != signer.player_id && w != player && !(take_back && ours.contains(w)))
        .map(|(w, b)| json!({ "player": w, "name": crate::mcp::feed::name_of(w), "yours": ours.contains(w), "bits": bits::labels(*b) }))
        .collect();
    let entry = num(g.get("entryRank"));
    // The chain clears the old owner's own grant when the owner changes
    // (guild_cache.go SetOwner). Staying on, yours are whatever your other
    // accounts hold there; with none, the new owner has to give them.
    let kept: Vec<Value> = if stay { mine.iter().map(|(w, b)| json!({ "player": w, "name": crate::mcp::feed::name_of(w), "rights": rights_in(*b) })).collect() } else { Vec::new() };
    let old = player_now(client, &signer.player_id).await?;
    let old_rank = (str_at(&old, "/guildId") == guild).then(|| num(old.get("guildRank")));
    let taken: &[(String, u64)] = if take_back { &mine } else { &[] };
    if taken.len() > 30 {
        why.push(format!("{} of your accounts hold rights there; take some back first", taken.len()));
    }
    // Staying on is rank 2, under the new owner; stepping down is where everyone starts.
    let after = if stay { 2 } else { entry };
    let msgs = messages(guild, &signer.player_id, old_rank, &new, after, taken);
    let ok = why.is_empty();
    let view = json!({
        "ok": ok,
        "problems": why,
        "guild": guild,
        "guild_name": guild_name(guild, &g),
        "from": signer.player_id,
        "from_label": if signer.is_primary() { crate::mcp::feed::name_of(&signer.player_id) } else { signer.label.clone() },
        "account": new,
        "holder": holder,
        "holder_name": crate::mcp::feed::name_of(holder),
        "proved": proved,
        "old_rank": old_rank,
        "old_after": after,
        "stay": stay,
        "kept": kept,
        "take_back": mine.iter().map(|(w, b)| json!({ "player": w, "name": crate::mcp::feed::name_of(w), "bits": bits::labels(*b) })).collect::<Vec<_>>(),
        "takes_back": take_back && !mine.is_empty(),
        "keeps": keeps,
        // What is signed, whole: the ticket is refused if any of it moved.
        "messages": said(&msgs),
    });
    let problems = view["problems"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
    Ok(Deal { signer, msgs, view, ok, why: problems })
}

/// What goes with the guild: its own treasury, stake, stations and members.
/// Each is null when it could not be read: unknown, never none.
async fn goes_with(client: &CosmosClient, guild: &str) -> Value {
    let vault = client.vault(guild).await.ok().map(|v| v.0);
    let treasury = match &vault {
        Some(a) => client.bank_balances(a).await.ok().map(|coins| coins.iter().find(|c| str_at(c, "/denom") == "ualpha").map(|c| num(c.get("amount"))).unwrap_or(0)),
        None => None,
    };
    let stake = match &vault {
        Some(a) => client.lcd_get(&format!("/cosmos/staking/v1beta1/delegations/{a}")).await.ok().and_then(|v| {
            v.get("delegation_responses").and_then(|d| d.as_array()).map(|d| d.iter().map(|x| num(x.pointer("/balance/amount"))).sum::<u64>())
        }),
        None => None,
    };
    let stations = client.infra_list("substation", "Substation").await.ok().map(|rows| rows.iter().filter(|s| str_at(s, "/owner") == guild).map(|s| str_at(s, "/id").to_string()).collect::<Vec<_>>());
    let members = crate::mcp::perception::with_snapshot(|s| s.players.iter().filter(|(_, v)| str_at(v, "/guildId") == guild).count());
    json!({ "treasury_ualpha": treasury, "stake_ualpha": stake, "stations": stations, "members": members })
}

static SIGNING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

/// Pure: the guild's name as typed before the verb opens.
pub fn name_matches(typed: &str, name: &str) -> bool {
    let k = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    !k(name).is_empty() && k(typed) == k(name)
}

async fn change_owner(app: &tauri::AppHandle, guild: &str, player: &str, holder: &str, stay: bool, typed: &str, reviewed: &Value) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let client = CosmosClient::new();
    let d = deal(&client, guild, player, holder, stay).await?;
    if !d.ok {
        return Err(format!("refused: {}", d.why.join("; ")));
    }
    if d.view["messages"] != *reviewed {
        return Err("something changed since you read it; open it again".into());
    }
    if !name_matches(typed, d.view["guild_name"].as_str().unwrap_or("")) {
        return Err("type the guild's name to change its owner".into());
    }
    let sent = crate::mcp::tx_retry::sign_once_coded_many(app, d.signer.index, d.msgs, format!("guild:owner:{guild}")).await;
    crate::mcp::infra::invalidate_all();
    let tx = match &sent {
        Ok(v) => v.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("").to_string(),
        // The chain answered no: nothing moved. With no answer it may still land.
        Err((e, Some(_))) => return Err(e.clone()),
        Err(_) => String::new(),
    };
    // Said to be done only when the chain names the new owner.
    for _ in 0..20 {
        if guild_now(&client, guild).await.is_ok_and(|g| str_at(&g, "/owner") == player) {
            crate::mcp::infra::invalidate_all();
            crate::mcp::telemetry::tlog("guild", crate::mcp::telemetry::Sev::Info, format!("{guild}'s owner is {player} (for {holder})"));
            return Ok(json!({ "ok": true, "done": true, "tx": tx, "owner": player }));
        }
        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    }
    match sent {
        Ok(_) => Ok(json!({ "ok": true, "done": false, "tx": tx })),
        Err((e, _)) => Err(format!("{e} · it may still land: check the owner before trying again")),
    }
}

// ── Letting them in, and giving them what the invitation named ──────────────

/// Let the ONE address an accepted invitation carries into the guild.
/// Re-checked from the start: the invitation is ours, the claim holds on
/// chain, one of ours still acts for the guild. Answers the new player.
async fn admit(app: &tauri::AppHandle, id: &str) -> Result<String, String> {
    let _one = SIGNING.lock().await;
    let o = find(id)?;
    let claim = o.claim.clone().filter(|c| o.mine && o.state == State::Accepted && c.guild == o.guild && c.holder == o.to).ok_or("that invitation has no account to let in")?;
    let client = CosmosClient::new();
    if let Some(p) = client.address_player(&claim.account).await? {
        return Ok(p);
    }
    prove_holder(&client, &claim).await?;
    let (signer, _) = guild_signer(&client, &o.guild).await?;
    let p = claim.proof.clone().ok_or("the new account did not sign")?;
    let name = Some(claim.name.clone()).filter(|n| crate::mcp::guild_founding::name_refusal(n).is_none()).unwrap_or_default();
    crate::mcp::guild_admin::execute_as(app, &signer, Some(o.guild.clone()), "join_proxy", &json!({ "address": claim.account, "proof_pub_key": p.key, "proof_signature": p.sig, "name": name, "substation": o.station })).await?;
    for _ in 0..20 {
        if let Ok(Some(p)) = client.address_player(&claim.account).await {
            return Ok(p);
        }
        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    }
    Err("let in, but the chain has not named the account yet".into())
}

/// Give the account that joined the rank and rights its invitation named, and
/// take back the chain's own invitation when a new account answered instead.
/// Exactly what was sent, once, and only to a member. Answers whether nothing
/// is left to do.
async fn give(app: &tauri::AppHandle, client: &CosmosClient, o: &Offer, player: &str) -> Result<bool, String> {
    let _one = SIGNING.lock().await;
    let o = find(&o.id)?;
    if !o.mine || o.state != State::Accepted {
        return Ok(false);
    }
    let (signer, msgs, v) = member_plan(client, &o.guild, player, o.rank, &o.rights, true).await?;
    if v["ok"] != true {
        return Err(problems(&v));
    }
    if o.on_chain && player != o.to {
        // Best effort: an invitation left standing would let their own account in as well.
        let _ = crate::mcp::guild_admin::execute_as(app, &signer, Some(o.guild.clone()), "invite_revoke", &json!({ "player": o.to })).await;
        change(&o.id, |x| x.on_chain = false)?;
    }
    if msgs.is_empty() {
        return Ok(true);
    }
    crate::mcp::tx_retry::sign_once_coded_many(app, signer.index, msgs, format!("guild:invite:{}", o.guild)).await.map_err(|(e, _)| e)?;
    crate::mcp::infra::invalidate_all();
    for _ in 0..15 {
        if member_plan(client, &o.guild, player, o.rank, &o.rights, true).await.is_ok_and(|(_, m, _)| m.is_empty()) {
            return Ok(true);
        }
        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    }
    Err("joined, but the rank and rights are not on chain yet".into())
}

static RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// An answer just came in: look now rather than at the next turn.
static CHECK_NOW: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static LAST: Mutex<f64> = Mutex::new(0.0);

/// Move whatever is open one step on. Reads nothing when nothing is.
pub async fn tick(app: &tauri::AppHandle) {
    use std::sync::atomic::Ordering::SeqCst;
    let at = now();
    let Ok((offers, accounts)) = book(|b| (b.offers.iter().filter(|o| o.open(at)).cloned().collect::<Vec<_>>(), b.accounts.clone())) else { return };
    if offers.is_empty() && accounts.is_empty() {
        return;
    }
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if !CHECK_NOW.swap(false, SeqCst) && at - *last < 15_000.0 {
            return;
        }
        *last = at;
    }
    if RUNNING.swap(true, SeqCst) {
        return;
    }
    let client = CosmosClient::new();
    for p in accounts {
        // The invitation it answers was taken back before anyone let it in.
        let gone = !p.offer.is_empty() && p.player.is_none() && book(|b| b.offers.iter().any(|o| o.id == p.offer && o.state == State::Withdrawn)).unwrap_or(false);
        if gone && matches!(client.address_player(&p.address).await, Ok(None)) {
            forget(&p);
            continue;
        }
        settle_account(app, &client, &p).await;
    }
    for o in offers {
        step(app, &client, &o).await;
    }
    RUNNING.store(false, SeqCst);
}

async fn step(app: &tauri::AppHandle, client: &CosmosClient, o: &Offer) {
    let in_guild = |p: &Value| str_at(p, "/guildId") == o.guild;
    // Their own account: the chain says when it has joined, whatever was written.
    let player = match (&o.player, &o.claim) {
        (Some(p), _) => Some(p.clone()),
        (None, Some(c)) => match client.address_player(&c.account).await {
            Ok(p) => p,
            Err(_) => return,
        },
        (None, None) => match player_now(client, &o.to).await {
            Ok(p) if in_guild(&p) => Some(o.to.clone()),
            _ => return,
        },
    };
    let failed = |e: String| {
        let _ = change(&o.id, |x| x.error = Some(e));
    };
    let player = match player {
        Some(p) => p,
        None if o.mine && o.local && o.tries < TRIES => {
            let _ = change(&o.id, |x| x.tries += 1);
            match admit(app, &o.id).await {
                Ok(p) => p,
                Err(e) => return failed(e),
            }
        }
        None => return,
    };
    let _ = change(&o.id, |x| {
        x.state = State::Accepted;
        x.player = Some(player.clone());
    });
    if o.mine && o.local {
        if o.player.is_some() && o.tries >= TRIES {
            return;
        }
        match give(app, client, o, &player).await {
            Ok(true) => done(&o.id),
            Ok(false) => {}
            Err(e) => {
                let _ = change(&o.id, |x| x.tries += 1);
                failed(e)
            }
        }
        return;
    }
    // The other side (and any other install of ours) only watches.
    if let Ok(p) = player_now(client, &player).await {
        let held = client.permission_value(&o.guild, &player).await.unwrap_or(0);
        if str_at(&p, "/guildId") == o.guild && standing_msgs(&o.guild, &player, num(p.get("guildRank")), held, o.rank, &o.rights, true).is_empty() {
            done(&o.id);
        }
    }
}

fn done(id: &str) {
    let _ = change(id, |x| {
        x.state = State::Done;
        x.error = None;
        x.done_ms = now();
    });
}

// ── The receiver's side: an account made in the guild ───────────────────────

/// Once the chain has admitted our address: the roster row learns its player
/// id, and the account gives us control of it.
async fn settle_account(app: &tauri::AppHandle, client: &CosmosClient, p: &Prepared) {
    let pid = match &p.player {
        Some(pid) => pid.clone(),
        None => match client.address_player(&p.address).await {
            Ok(Some(pid)) => pid,
            _ => return,
        },
    };
    {
        let Ok(mut reg) = crate::mcp::virtual_players::REGISTRY.write() else { return };
        let Some(row) = reg.players.iter_mut().find(|r| r.index == p.index && r.address == p.address) else { return };
        if row.player_id.is_none() {
            row.player_id = Some(pid.clone());
            if reg.save().is_err() {
                return;
            }
        }
    }
    if p.player.is_none() {
        let _ = book(|b| {
            if let Some(x) = b.accounts.iter_mut().find(|x| x.address == p.address) {
                x.player = Some(pid.clone());
            }
        });
    }
    let Some(me) = primary() else { return };
    match client.permission_value(&pid, &me).await {
        // In the guild and ours: nothing left to watch.
        Ok(b) if crate::mcp::delegation::has_full_control(b) => {
            let _ = book(|b| b.accounts.retain(|x| x.address != p.address));
        }
        Ok(_) => crate::mcp::delegation::grant_on_create(app, p.index, &pid),
        Err(_) => {}
    }
}

/// A label for a guild's account: its name as a founder label takes it.
pub fn label_from(name: &str, guild: &str) -> String {
    let mut s: String = name.to_lowercase().chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() { c } else { '-' }).collect();
    while s.contains("--") {
        s = s.replace("--", "-");
    }
    let s: String = s.trim_matches(|c: char| !c.is_ascii_lowercase()).chars().take(32).collect();
    let s = s.trim_end_matches('-').to_string();
    if crate::mcp::founders::label_refusal(&s).is_none() { s } else { format!("guild-{guild}") }
}

/// Our signature on the claim, with the key this app is signed in with.
async fn claim_by_me(client: &CosmosClient, guild: &str, account: &str, name: String, proof: Option<Signed>) -> Result<Claim, String> {
    let me = primary().ok_or("no active player")?;
    let (key, sig) = crate::mcp::native_signer::sign_text(0, &claim_text(guild, account, &me))?;
    let c = Claim { guild: guild.into(), holder: me, account: account.into(), name, proof, by: Signed { key, sig } };
    // Say so here, not on the other side, when our own key will not do.
    prove_holder(client, &c).await.map_err(|e| format!("this device cannot join a guild for you: {e}"))?;
    Ok(c)
}

/// Make an account for `guild`: an unused key of ours, reserved in the
/// roster as a founder, and its signed claim. Nothing is on chain until the
/// guild lets it in.
async fn prepare(guild: &str, label: &str, offer: &str) -> Result<Prepared, String> {
    use crate::mcp::virtual_players::{VPlayerRole, VirtualPlayer, REGISTRY};
    let client = CosmosClient::new();
    let g = guild_now(&client, guild).await?;
    if let Some(p) = book(|b| b.accounts.iter().find(|p| p.guild == guild && p.player.is_none()).cloned())? {
        // The same account answers again: never a second one for one guild.
        let offer = offer.to_string();
        let addr = p.address.clone();
        if !offer.is_empty() {
            book(|b| b.accounts.iter_mut().filter(|x| x.address == addr).for_each(|x| x.offer = offer.clone()))?;
        }
        return Ok(Prepared { offer, ..p });
    }
    let me = primary().ok_or("no active player")?;
    let label = match crate::mcp::founders::normalize_label(label) {
        l if l.is_empty() => label_from(&guild_name(guild, &g), guild),
        l => l,
    };
    if let Some(why) = crate::mcp::founders::label_refusal(&label) {
        return Err(why);
    }
    // A key the chain has never seen: the proof is for nonce 0.
    let mut index = crate::mcp::virtual_players::signup_index(&me, None)?;
    let mut address = crate::mcp::native_signer::address(index)?;
    for _ in 0..25 {
        if client.address_player(&address).await?.is_none() {
            break;
        }
        index += 1;
        while crate::mcp::virtual_players::signup_index(&me, Some(index)).is_err() && index < i32::MAX as u32 {
            index += 1;
        }
        address = crate::mcp::native_signer::address(index)?;
    }
    if client.address_player(&address).await?.is_some() {
        return Err("no unused account was found; try again".into());
    }
    let (key, sig) = crate::mcp::native_signer::sign_text(index, &crate::mcp::guild_admin::join_proxy_challenge(guild, &address, 0))?;
    let name = crate::mcp::callsign::name_for(index);
    let claim = claim_by_me(&client, guild, &address, name.clone(), Some(Signed { key, sig })).await?;
    {
        let mut reg = REGISTRY.write().map_err(|e| e.to_string())?;
        if reg.owner.as_deref() != Some(me.as_str()) || reg.players.iter().any(|p| p.index == index || p.address == address) {
            return Err("the roster changed; try again".into());
        }
        if let Some(other) = crate::mcp::founders::label_taken_by(&reg.players, &label, index) {
            return Err(format!("'{label}' already names founder {other}"));
        }
        reg.players.push(VirtualPlayer { index, address: address.clone(), player_id: None, name: name.clone(), created_at: now(), role: VPlayerRole::Founder, profile: None, auto_name: true, label: Some(label.clone()) });
        if let Err(e) = reg.save() {
            reg.players.retain(|p| p.address != address);
            return Err(e);
        }
    }
    let p = Prepared { guild: guild.into(), index, address, label, name, player: None, offer: offer.into(), claim, at_ms: now() };
    if let Err(e) = book(|b| b.accounts.push(p.clone())) {
        forget(&p);
        return Err(e);
    }
    Ok(p)
}

/// Let go of a reserved account nobody admitted. One the chain knows stays
/// in the roster: it is a real account of ours.
fn forget(p: &Prepared) {
    if let Ok(mut reg) = crate::mcp::virtual_players::REGISTRY.write() {
        let n = reg.players.len();
        reg.players.retain(|r| !(r.address == p.address && r.player_id.is_none()));
        if reg.players.len() != n {
            let _ = reg.save();
        }
    }
    let _ = book(|b| b.accounts.retain(|x| x.address != p.address));
}

// ── Views ───────────────────────────────────────────────────────────────────

/// Pure: the one word an invitation is in.
pub fn word(o: &Offer, at: f64) -> &'static str {
    match o.state {
        State::Offered if o.expired(at) => "expired",
        State::Offered => "offered",
        State::Declined => "declined",
        State::Withdrawn => "withdrawn",
        State::Done => "joined",
        State::Accepted if o.mine && o.error.is_some() && o.tries >= TRIES => "stuck",
        State::Accepted => "accepted",
    }
}

/// What joining with your own account would do, as the chain's invitation is
/// now; `ok` false with why when it cannot.
async fn own_account(o: &Offer) -> Value {
    match crate::mcp::guild_admin::preview(Some(o.guild.clone()), "accept_invite", &json!({})).await {
        Ok(pv) => {
            let client = CosmosClient::new();
            let me = primary().unwrap_or_default();
            let p = player_now(&client, &me).await.unwrap_or(Value::Null);
            let leaves = str_at(&p, "/guildId").to_string();
            // The chain's own invitation has to be there for it.
            let waits = crate::mcp::guild_membership::pending(&client).await.iter().any(|a| a.kind == "invite" && a.guild == o.guild && a.player == me);
            let why = if pv["ok"] != true { Some(problems(&pv)) } else if !waits { Some(format!("{} takes no invitations", o.guild)) } else { None };
            json!({ "ok": why.is_none(), "why": why, "leaves": leaves, "leaves_name": if leaves.is_empty() { String::new() } else { guild_name(&leaves, &Value::Null) }, "rank": num(p.get("guildRank")), "impact": pv["impact"] })
        }
        Err(e) => json!({ "ok": false, "why": e }),
    }
}

async fn view(client: &CosmosClient, o: &Offer) -> Value {
    let g = guild_now(client, &o.guild).await.ok();
    let owner = g.as_ref().map(|g| str_at(g, "/owner").to_string()).unwrap_or_default();
    let asks = !o.mine && word(o, now()) == "offered";
    let members = crate::mcp::perception::with_snapshot(|s| s.players.iter().filter(|(_, v)| str_at(v, "/guildId") == o.guild).count());
    let mut v = row(o, g.as_ref());
    v["owner"] = json!(owner);
    v["owner_name"] = json!(crate::mcp::feed::name_of(&owner));
    v["members"] = json!(members);
    v["own"] = if asks { own_account(o).await } else { Value::Null };
    v
}

/// One invitation with nothing read for it but names.
fn row(o: &Offer, g: Option<&Value>) -> Value {
    json!({
        "id": o.id, "guild": o.guild, "guild_name": guild_name(&o.guild, g.unwrap_or(&Value::Null)), "room": o.room, "mine": o.mine, "local": o.local,
        "from": o.from, "from_name": crate::mcp::feed::name_of(&o.from), "to": o.to, "to_name": crate::mcp::feed::name_of(&o.to),
        "rank": o.rank, "rights": o.rights, "state": word(o, now()), "at_ms": o.at_ms, "ends_ms": o.ends_ms, "done_ms": o.done_ms,
        "player": o.player, "error": o.error, "new_account": o.claim.is_some(),
    })
}

/// Pure: what `pid` is to a guild. `ask`: a person who may be invited;
/// `member`: in it already; neither, and why.
pub fn verdict(pid: &str, owner: &str, me: &str, member: bool, holders: &[String]) -> (&'static str, Option<&'static str>) {
    match holders {
        _ if pid == owner => ("", Some("owns it")),
        _ if member => ("member", None),
        _ if pid == me => ("", Some("that is you")),
        [] => ("ask", None),
        // An account somebody runs joins as that person says, not as a person.
        [_] => ("", Some("held")),
        _ => ("", Some("more than one player holds it")),
    }
}

async fn who_is(client: &CosmosClient, guild: &str, owner: &str, pid: &str) -> Result<Value, String> {
    let p = player_now(client, pid).await?;
    let member = str_at(&p, "/guildId") == guild;
    let who = holders(&grants_on(client, pid).await?, pid);
    let guilds = client.infra_list("guild", "Guild").await?;
    let name = |id: &str| crate::mcp::feed::name_of(id);
    let (can, why) = verdict(pid, owner, &primary().unwrap_or_default(), member, &who);
    let holder = who.first().filter(|_| who.len() == 1).cloned().unwrap_or_else(|| pid.to_string());
    let held = if member { client.permission_value(guild, pid).await? } else { 0 };
    Ok(json!({
        "player": pid, "name": name(pid), "member": member, "rank": member.then(|| num(p.get("guildRank"))), "rights": rights_in(held), "guild": str_at(&p, "/guildId"),
        "holder": holder, "holder_name": name(&holder), "account": !who.is_empty(), "shared": who.len() > 1, "owns": owns_among(&guilds, pid, guild), "can": can,
        "why": why.map(|w| match w { "held" => format!("this account is {}'s", name(&holder)), w => w.to_string() }),
    }))
}

/// The Needs you rows: an invitation to answer, and one of ours that could
/// not be carried out.
pub fn needs_rows() -> Vec<crate::mcp::needs_you::NeedRow> {
    let at = now();
    let offers = book(|b| b.offers.clone()).unwrap_or_default();
    offers.iter().filter_map(|o| need_of(o, at, &crate::mcp::feed::name_of(if o.mine { &o.to } else { &o.from }), &guild_name(&o.guild, &Value::Null))).collect()
}

/// Pure.
pub fn need_of(o: &Offer, at: f64, person: &str, guild: &str) -> Option<crate::mcp::needs_you::NeedRow> {
    use crate::mcp::needs_you::{NeedKind, NeedRow, Plan};
    let (title, reason, label) = match (o.mine, word(o, at)) {
        (false, "offered") => (format!("{person} invites you to {guild}"), format!("rank {} · ends in {}", o.rank, span(o.ends_ms - at)), "Review"),
        (true, "stuck") => (format!("{guild} could not let {person} in"), o.error.clone().unwrap_or_default(), "Retry"),
        _ => return None,
    };
    let person_id = if o.mine { &o.to } else { &o.from };
    Some(NeedRow {
        key: format!("invite:{}", o.id),
        kind: NeedKind::Invite,
        room: NeedKind::Invite.room(),
        subject: crate::mcp::feed::Ref::new("guild", &o.guild, Some(guild.to_string())),
        title,
        reason,
        plan: Plan { label: label.into(), act: "open".into(), args: if o.room.is_empty() { json!({ "guild_id": o.guild }) } else { json!({ "guild_id": o.guild, "player_id": person_id }) }, key: "open", charge: None },
        since_ms: Some(o.at_ms),
    })
}

fn span(ms: f64) -> String {
    let h = (ms / 3_600_000.0).max(0.0);
    if h >= 24.0 { format!("{} d", (h / 24.0).floor() as u64) } else if h >= 1.0 { format!("{} h", h.floor() as u64) } else { "under an hour".into() }
}

// ── Commands ────────────────────────────────────────────────────────────────

async fn post(key: &str, room: &str, frame: &Value, name: &str) -> Result<String, String> {
    let session = crate::matrix::session_for(key)?;
    crate::matrix::client::send_keyed(&session, room, &body_for(frame, name), KEY, frame.clone()).await
}

/// A name, an id, an address or a code → who it is and what may be done.
#[tauri::command]
pub async fn mcp_invite_lookup(guild: String, query: String) -> Result<Value, String> {
    let client = CosmosClient::new();
    let g = guild_now(&client, &guild).await?;
    let owner = str_at(&g, "/owner").to_string();
    if is_code(&query) {
        let c = match Claim::from_code(&query) {
            Ok(c) => c,
            Err(e) => return Ok(json!({ "hits": [], "why": e })),
        };
        let mut why = prove_holder(&client, &c).await.err();
        if c.guild != guild {
            why = Some(format!("that code is for guild {}", c.guild));
        }
        let player = client.address_player(&c.account).await?;
        return Ok(json!({ "code": { "id": format!("code:{}", c.account), "holder": c.holder, "holder_name": crate::mcp::feed::name_of(&c.holder), "ok": why.is_none(), "why": why, "player": player } }));
    }
    let found = crate::mcp::recipient::mcp_send_lookup(query).await?;
    let mut hits = Vec::new();
    for h in found["hits"].as_array().cloned().unwrap_or_default().iter().filter(|h| str_at(h, "/kind") == "player").take(5) {
        if let Ok(mut w) = who_is(&client, &guild, &owner, str_at(h, "/id")).await {
            w["pfp"] = h.get("pfp").cloned().unwrap_or(Value::Null);
            w["guild_name"] = h.get("guild_name").cloned().unwrap_or(Value::Null);
            hits.push(w);
        }
    }
    let why = if hits.is_empty() { Some(found["why"].as_str().unwrap_or("nobody found").to_string()) } else { None };
    Ok(json!({ "hits": hits, "why": why }))
}

/// Invitations open now: ours to `guild`, or (no guild) the ones to us.
#[tauri::command]
pub async fn mcp_invites(guild: Option<String>) -> Result<Value, String> {
    let at = now();
    let open = book(|b| b.offers.iter().filter(|o| o.open(at) && match &guild { Some(g) => o.mine && o.guild == *g, None => !o.mine }).cloned().collect::<Vec<_>>())?;
    Ok(json!({ "invites": open.iter().map(|o| row(o, None)).collect::<Vec<_>>() }))
}

/// Invite the person `to` at `rank` with `rights`: the chain's own invitation
/// (where the guild takes them), then the message that says the rest.
#[tauri::command]
pub async fn mcp_invite_send(app: tauri::AppHandle, window: tauri::WebviewWindow, guild: String, to: String, rank: u64, rights: Vec<String>, station: Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    send_impl(app, guild, to, rank, rights, station).await
}

pub async fn send_impl(app: tauri::AppHandle, guild: String, to: String, rank: u64, rights: Vec<String>, station: Option<String>) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let client = CosmosClient::new();
    let rights = rights_of(&rights)?;
    if !(1..=WORST).contains(&rank) {
        return Err(format!("a rank is 1 to {WORST}"));
    }
    let (signer, g) = guild_signer(&client, &guild).await?;
    let entry = num(g.get("entryRank"));
    may_give(&client, &g, &signer, entry, rank, &rights).await?;
    let me = primary().ok_or("no active player")?;
    let w = who_is(&client, &guild, str_at(&g, "/owner"), &to).await?;
    if w["can"] != "ask" {
        return Err(w["why"].as_str().unwrap_or("they are in the guild already").to_string());
    }
    let at = now();
    if book(|b| b.offers.iter().any(|o| o.mine && o.guild == guild && o.to == to && o.open(at)))? {
        return Err("they are invited already; withdraw that first".into());
    }
    let station = station.unwrap_or_default();
    if !station.is_empty() && !is_id(&station, "4") {
        return Err("that is not a station".into());
    }
    // Somewhere to say it, before anything is signed.
    let talk = match crate::matrix::primary_key() {
        None => Err("Messages is not connected".to_string()),
        Some(key) => crate::matrix::matrix_dm(app.clone(), key.clone(), to.clone(), None).await.and_then(|d| d["room_id"].as_str().map(|r| (key, r.to_string())).ok_or_else(|| "no conversation with them".into())),
    };
    // Their own account joins by the chain's invitation, which needs no
    // conversation. A guild that takes none can still let a new account in,
    // but only somebody who was told can answer with one.
    let takes = crate::mcp::guild_membership::Policy::from_guild(&g).invite != "closed";
    if !takes {
        if let Err(e) = &talk {
            return Err(e.clone());
        }
    }
    let waits = crate::mcp::guild_membership::pending(&client).await.iter().any(|a| a.kind == "invite" && a.guild == guild && a.player == to);
    if takes && !waits {
        crate::mcp::guild_admin::execute_as(&app, &signer, Some(guild.clone()), "invite", &json!({ "player": to, "substation": station })).await?;
    }
    let frame = offer_frame(&guild, &to, at + OFFER_MS, rank, &rights);
    let told = match talk {
        Ok((key, room)) => post(&key, &room, &frame, &guild_name(&guild, &g)).await.map(|id| (key, room, id)),
        Err(e) => Err(e),
    };
    let (key, room, id, untold) = match told {
        Ok((key, room, id)) => (key, room, id, None),
        // On chain all the same: the rank and rights follow when they join.
        Err(e) if takes => (String::new(), String::new(), format!("chain:{to}:{}", at as u64), Some(e)),
        Err(e) => return Err(e),
    };
    let user = if key.is_empty() { String::new() } else { crate::matrix::session_for(&key)?.user_id };
    book(|b| {
        // The sync may have folded our own message already.
        match b.offers.iter_mut().find(|o| o.id == id) {
            Some(o) => {
                o.local = true;
                o.on_chain = takes;
                o.station = station;
            }
            None => b.offers.push(Offer { id: id.clone(), key, room: room.clone(), guild, from: me, from_user: user, to, rank, rights, at_ms: at, ends_ms: at + OFFER_MS, mine: true, local: true, on_chain: takes, station, ..Default::default() }),
        }
    })?;
    Ok(json!({ "ok": true, "id": id, "room_id": room, "told": untold.is_none(), "why": untold }))
}

/// One invitation, read now. One this app has not folded (older than its
/// record) is looked for in the rooms' own messages first.
#[tauri::command]
pub async fn mcp_invite_state(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    let o = match find(&id) {
        Ok(o) => o,
        Err(e) => {
            let key = crate::matrix::primary_key().ok_or_else(|| e.clone())?;
            for r in crate::matrix::client::rooms_of(&key) {
                let seen = crate::matrix::client::cached_messages(&key, &r.room_id);
                if seen.iter().any(|m| m.event_id == id) {
                    fold_messages(&key, &r.room_id, &seen);
                    break;
                }
            }
            find(&id)?
        }
    };
    // Moved on behind the answer: letting an account in takes blocks, and the
    // card asks again while it waits.
    if o.open(now()) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { tick(&app).await });
    }
    Ok(view(&CosmosClient::new(), &find(&id)?).await)
}

/// Take back an invitation of yours nobody has joined by.
#[tauri::command]
pub async fn mcp_invite_withdraw(app: tauri::AppHandle, window: tauri::WebviewWindow, id: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    withdraw_impl(app, id).await
}

pub async fn withdraw_impl(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let o = find(&id)?;
    if !o.mine || !o.open(now()) {
        return Err("that invitation is not open".into());
    }
    if o.player.is_some() {
        return Err("they are in: change or remove them on their member page".into());
    }
    // Ours first: nobody is let in and nothing is given for it from here on,
    // even if the rest of this fails.
    change(&id, |x| x.state = State::Withdrawn)?;
    if o.on_chain {
        let client = CosmosClient::new();
        let (signer, _) = guild_signer(&client, &o.guild).await?;
        let waits = crate::mcp::guild_membership::pending(&client).await.iter().any(|a| a.kind == "invite" && a.guild == o.guild && a.player == o.to);
        if waits {
            crate::mcp::guild_admin::execute_as(&app, &signer, Some(o.guild.clone()), "invite_revoke", &json!({ "player": o.to })).await.map_err(|e| format!("withdrawn here, but the chain still holds it: {e}"))?;
        }
    }
    if !o.room.is_empty() {
        post(&o.key, &o.room, &answer_frame("withdraw", &id, None), &guild_name(&o.guild, &Value::Null)).await.map_err(|e| format!("withdrawn, but they were not told: {e}"))?;
    }
    Ok(json!({ "ok": true }))
}

#[tauri::command]
pub async fn mcp_invite_decline(app: tauri::AppHandle, window: tauri::WebviewWindow, id: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    decline_impl(app, id).await
}

pub async fn decline_impl(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    let o = find(&id)?;
    if o.mine || word(&o, now()) != "offered" {
        return Err("that invitation is not open".into());
    }
    let client = CosmosClient::new();
    let me = primary().ok_or("no active player")?;
    if crate::mcp::guild_membership::pending(&client).await.iter().any(|a| a.kind == "invite" && a.guild == o.guild && a.player == me) {
        crate::mcp::guild_admin::execute(&app, Some(o.guild.clone()), "decline_invite", &json!({})).await?;
    }
    change(&id, |x| x.state = State::Declined)?;
    post(&o.key, &o.room, &answer_frame("decline", &id, None), &guild_name(&o.guild, &Value::Null)).await.map_err(|e| format!("declined, but they were not told: {e}"))?;
    Ok(json!({ "ok": true }))
}

/// Join: with your own account (`own`: the chain's invitation, accepted now)
/// or a new founder account under `label`.
#[tauri::command]
pub async fn mcp_invite_accept(app: tauri::AppHandle, window: tauri::WebviewWindow, id: String, own: bool, label: Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    accept_impl(app, id, own, label).await
}

pub async fn accept_impl(app: tauri::AppHandle, id: String, own: bool, label: Option<String>) -> Result<Value, String> {
    let o = find(&id)?;
    if o.mine || word(&o, now()) != "offered" {
        return Err("that invitation is not open".into());
    }
    let name = guild_name(&o.guild, &Value::Null);
    if own {
        let a = own_account(&o).await;
        if a["ok"] != true {
            return Err(a["why"].as_str().unwrap_or("your own account cannot join").to_string());
        }
        crate::mcp::guild_admin::execute(&app, Some(o.guild.clone()), "accept_invite", &json!({})).await?;
        let me = primary().ok_or("no active player")?;
        change(&id, |x| {
            x.state = State::Accepted;
            x.player = Some(me);
        })?;
        // They see it on chain either way; this only says it sooner.
        let _ = post(&o.key, &o.room, &answer_frame("accept", &id, None), &name).await;
        return Ok(json!({ "ok": true }));
    }
    let p = prepare(&o.guild, label.as_deref().unwrap_or(""), &id).await?;
    if let Err(e) = post(&o.key, &o.room, &answer_frame("accept", &id, Some(&p.claim)), &name).await {
        // Not told, so nothing can come of it. (Sent but unanswered is the
        // same account again next time, so this cannot strand one.)
        if p.player.is_none() {
            forget(&p);
        }
        return Err(e);
    }
    change(&id, |x| {
        if x.state == State::Offered {
            x.state = State::Accepted;
            x.claim = Some(p.claim.clone());
        }
    })?;
    Ok(json!({ "ok": true, "label": p.label }))
}

/// Without Messages: a new account for `guild` and the code its side pastes.
#[tauri::command]
pub async fn mcp_invite_prepare(window: tauri::WebviewWindow, guild: String, label: Option<String>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    prepare_impl(guild, label).await
}

pub async fn prepare_impl(guild: String, label: Option<String>) -> Result<Value, String> {
    let p = prepare(&guild, label.as_deref().unwrap_or(""), "").await?;
    Ok(json!({ "ok": true, "address": p.address }))
}

/// Every account of ours made for a guild and not settled in it yet.
#[tauri::command]
pub async fn mcp_invite_accounts(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn(async move { tick(&app).await });
    let client = CosmosClient::new();
    let mut out = Vec::new();
    for p in book(|b| b.accounts.clone())? {
        let g = guild_now(&client, &p.guild).await.unwrap_or(Value::Null);
        let owner = str_at(&g, "/owner").to_string();
        let person = match grants_on(&client, &owner).await {
            Ok(gr) => holders(&gr, &owner).into_iter().next().unwrap_or_else(|| owner.clone()),
            Err(_) => owner.clone(),
        };
        out.push(json!({
            "guild": p.guild, "guild_name": guild_name(&p.guild, &g), "owner": owner, "owner_person": person, "owner_name": crate::mcp::feed::name_of(&person),
            "label": p.label, "name": p.name, "address": p.address, "player": p.player, "offer": p.offer, "code": p.claim.code(), "at_ms": p.at_ms,
        }));
    }
    Ok(json!({ "accounts": out }))
}

/// Drop an account nobody has let in.
#[tauri::command]
pub async fn mcp_invite_discard(window: tauri::WebviewWindow, address: String) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    discard_impl(address).await
}

pub async fn discard_impl(address: String) -> Result<Value, String> {
    let p = book(|b| b.accounts.iter().find(|p| p.address == address).cloned())?.ok_or("no such account")?;
    if p.player.is_some() || CosmosClient::new().address_player(&address).await?.is_some() {
        return Err("it has been let in: it is an account of yours now".into());
    }
    forget(&p);
    Ok(json!({ "ok": true }))
}

/// Let in the account a code names, at `rank` with `rights`; or (`id`) try a
/// stuck invitation again, exactly as it was sent. The inviter's own press.
#[tauri::command]
pub async fn mcp_invite_admit(app: tauri::AppHandle, window: tauri::WebviewWindow, guild: String, code: Option<String>, id: Option<String>, rank: Option<u64>, rights: Option<Vec<String>>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    admit_impl(app, guild, code, id, rank, rights).await
}

pub async fn admit_impl(app: tauri::AppHandle, guild: String, code: Option<String>, id: Option<String>, rank: Option<u64>, rights: Option<Vec<String>>) -> Result<Value, String> {
    let client = CosmosClient::new();
    let id = match (code, id) {
        (Some(code), _) => {
            let c = Claim::from_code(&code)?;
            if c.guild != guild {
                return Err(format!("that code is for guild {}", c.guild));
            }
            let rights = rights_of(&rights.unwrap_or_default())?;
            let (signer, g) = guild_signer(&client, &guild).await?;
            let entry = num(g.get("entryRank"));
            let rank = rank.unwrap_or(entry);
            if !(1..=WORST).contains(&rank) {
                return Err(format!("a rank is 1 to {WORST}"));
            }
            may_give(&client, &g, &signer, entry, rank, &rights).await?;
            prove_holder(&client, &c).await?;
            let id = format!("code:{}", c.account);
            let me = primary().ok_or("no active player")?;
            book(|b| {
                b.offers.retain(|o| o.id != id);
                b.offers.push(Offer { id: id.clone(), guild: guild.clone(), from: me, to: c.holder.clone(), rank, rights, at_ms: now(), ends_ms: now() + OFFER_MS, mine: true, local: true, state: State::Accepted, claim: Some(c), tries: TRIES, ..Default::default() });
            })?;
            id
        }
        (None, Some(id)) => id,
        _ => return Err("a code or an invitation is needed".into()),
    };
    let o = find(&id)?;
    let run = async {
        let p = match o.player.clone() {
            Some(p) => p,
            None => admit(&app, &id).await?,
        };
        change(&id, |x| x.player = Some(p.clone()))?;
        if give(&app, &client, &o, &p).await? {
            done(&id);
        }
        Ok::<String, String>(p)
    };
    match run.await {
        Ok(p) => Ok(json!({ "ok": true, "id": id, "player": p })),
        Err(e) => {
            let _ = change(&id, |x| x.error = Some(e.clone()));
            Err(e)
        }
    }
}

/// A member's rank and rights as they would be changed now.
#[tauri::command]
pub async fn mcp_member_preview(guild: String, player: String, rank: u64, rights: Vec<String>) -> Result<Value, String> {
    Ok(member_plan(&CosmosClient::new(), &guild, &player, rank, &rights, false).await?.2)
}

/// Change them: one transaction, refused when anything differs from
/// `reviewed` (the preview's `messages`).
#[tauri::command]
pub async fn mcp_member_set(app: tauri::AppHandle, window: tauri::WebviewWindow, guild: String, player: String, rank: u64, rights: Vec<String>, reviewed: Value) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    member_impl(app, guild, player, rank, rights, reviewed).await
}

pub async fn member_impl(app: tauri::AppHandle, guild: String, player: String, rank: u64, rights: Vec<String>, reviewed: Value) -> Result<Value, String> {
    let _one = SIGNING.lock().await;
    let (signer, msgs, v) = member_plan(&CosmosClient::new(), &guild, &player, rank, &rights, false).await?;
    if v["ok"] != true {
        return Err(format!("refused: {}", problems(&v)));
    }
    if v["messages"] != reviewed {
        return Err("something changed since you read it; open it again".into());
    }
    if msgs.is_empty() {
        return Err("nothing to change".into());
    }
    let r = crate::mcp::tx_retry::sign_once_coded_many(&app, signer.index, msgs, format!("guild:member:{guild}")).await.map_err(|(e, _)| e)?;
    crate::mcp::infra::invalidate_all();
    Ok(json!({ "ok": true, "tx": r.get("transactionHash").and_then(|h| h.as_str()).unwrap_or("") }))
}

/// The owner as it would be changed now, and what goes with the guild.
#[tauri::command]
pub async fn mcp_owner_preview(guild: String, player: String, holder: String, stay: bool) -> Result<Value, String> {
    let client = CosmosClient::new();
    let mut v = deal(&client, &guild, &player, &holder, stay).await?.view;
    v["goes"] = goes_with(&client, &guild).await;
    Ok(v)
}

/// What goes with the guild.
#[tauri::command]
pub async fn mcp_owner_goes(guild: String) -> Result<Value, String> {
    if !is_id(&guild, "0") {
        return Err("that is not a guild".into());
    }
    Ok(goes_with(&CosmosClient::new(), &guild).await)
}

/// Sign it: one transaction, refused when anything differs from `reviewed`
/// (the preview's `messages`) or the guild's name was not typed.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn mcp_owner_sign(app: tauri::AppHandle, window: tauri::WebviewWindow, guild: String, player: String, holder: String, stay: bool, typed: String, reviewed: Value) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    change_owner(&app, &guild, &player, &holder, stay, &typed, &reviewed).await
}

#[allow(clippy::too_many_arguments)]
pub async fn sign_impl(app: tauri::AppHandle, guild: String, player: String, holder: String, stay: bool, typed: String, reviewed: Value) -> Result<Value, String> {
    change_owner(&app, &guild, &player, &holder, stay, &typed, &reviewed).await
}

#[cfg(test)]
mod tests {
    use super::*;

    struct K(k256::ecdsa::SigningKey);
    impl K {
        fn new(n: u8) -> K {
            K(k256::ecdsa::SigningKey::from_slice(&[n; 32]).unwrap())
        }
        fn sign(&self, text: &str) -> Signed {
            use k256::ecdsa::signature::Signer as _;
            let sig: k256::ecdsa::Signature = self.0.sign(text.as_bytes());
            Signed { key: hex::encode(self.0.verifying_key().to_encoded_point(true).as_bytes()), sig: hex::encode(sig.to_bytes()) }
        }
        fn address(&self) -> String {
            signed_by("x", &self.sign("x")).unwrap()
        }
    }

    fn new_claim(guild: &str, holder: &str) -> Claim {
        let (me, acct) = (K::new(7), K::new(9));
        let a = acct.address();
        Claim { guild: guild.into(), holder: holder.into(), account: a.clone(), name: "Slipkeeper".into(), proof: Some(acct.sign(&crate::mcp::guild_admin::join_proxy_challenge(guild, &a, 0))), by: me.sign(&claim_text(guild, &a, holder)) }
    }

    #[test]
    fn a_claim_holds_only_whole() {
        let c = new_claim("0-9", "1-61");
        assert_eq!(c.check().unwrap(), K::new(7).address(), "the holder's own key, for the chain to name");
        // Any part changed, and it is nobody's word.
        for bad in [
            Claim { guild: "0-8".into(), ..c.clone() },
            Claim { holder: "1-88".into(), ..c.clone() },
            Claim { account: K::new(5).address(), ..c.clone() },
            Claim { account: "1-61".into(), ..c.clone() },
            Claim { proof: None, ..c.clone() },
            Claim { by: K::new(9).sign("something else"), ..c.clone() },
        ] {
            assert!(bad.check().is_err(), "{bad:?}");
        }
        // Somebody else's signature: it proves THEIR key, which the chain then does not name as the holder's.
        let stolen = Claim { by: K::new(3).sign(&claim_text("0-9", &c.account, "1-61")), ..c.clone() };
        assert_ne!(stolen.check().unwrap(), K::new(7).address());
    }

    #[test]
    fn a_code_is_the_claim_and_survives_a_paste() {
        let c = new_claim("0-9", "1-61");
        let code = c.code();
        assert!(is_code(&code) && !is_code("tern") && !is_code("1-61"));
        assert_eq!(Claim::from_code(&code).unwrap(), c);
        let broken = format!("  {}\n{} ", &code[..60], &code[60..]);
        assert_eq!(Claim::from_code(&broken).unwrap(), c, "wrapped by whatever carried it");
        assert!(Claim::from_code(&code[..code.len() - 8]).is_err());
        assert!(Claim::from_code("invite.AAAA").is_err());
        assert!(Claim::from_code(&format!("invite.{}", "A".repeat(3000))).is_err());
    }

    const NONE: &[String] = &[];
    fn offer(b: &mut Book, me: &str, is_self: bool) {
        apply(b, &offer_frame("0-9", "1-61", 1e12 + OFFER_MS, 5, &["members".to_string()]), &Seen { me, key: "0-1", room: "!dm", event: "$o", sender: "@1-194:a", player: "1-194", is_self, ts: 1e12 });
    }
    fn answer(b: &mut Book, f: Value, sender: &str, player: &str, room: &str, ts: f64) {
        apply(b, &f, &Seen { me: "1-194", key: "0-1", room, event: "$a", sender, player, is_self: false, ts });
    }

    #[test]
    fn only_the_one_invited_can_answer_and_only_while_it_stands() {
        let acc = |c: &Claim| answer_frame("accept", "$o", Some(c));
        let good = new_claim("0-9", "1-61");
        let run = |f: Value, sender: &str, player: &str, room: &str, ts: f64| {
            let mut b = Book::default();
            offer(&mut b, "1-194", true);
            answer(&mut b, f, sender, player, room, ts);
            b.offers[0].state
        };
        assert_eq!(run(acc(&good), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Accepted);
        assert_eq!(run(acc(&good), "@1-88:b", "1-88", "!dm", 1e12 + 5.0), State::Offered, "somebody else");
        assert_eq!(run(acc(&good), "@1-61:b", "1-61", "!other", 1e12 + 5.0), State::Offered, "another room");
        assert_eq!(run(acc(&good), "@1-61:b", "1-61", "!dm", 1e12 + OFFER_MS + 1.0), State::Offered, "too late");
        assert_eq!(run(acc(&new_claim("0-8", "1-61")), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Offered, "a claim on another guild");
        assert_eq!(run(acc(&new_claim("0-9", "1-88")), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Offered, "a claim for another player");
        assert_eq!(run(answer_frame("accept", "$o", None), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Offered, "\"I joined\" is the chain's to say");
        assert_eq!(run(answer_frame("decline", "$o", None), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Declined);
        assert_eq!(run(answer_frame("withdraw", "$o", None), "@1-61:b", "1-61", "!dm", 1e12 + 5.0), State::Offered, "only the sender withdraws");
        assert_eq!(run(answer_frame("withdraw", "$o", None), "@1-194:a", "1-194", "!dm", 1e12 + 5.0), State::Withdrawn);
    }

    #[test]
    fn the_first_answer_stands() {
        let mut b = Book::default();
        offer(&mut b, "1-194", true);
        let a = new_claim("0-9", "1-61");
        answer(&mut b, answer_frame("accept", "$o", Some(&a)), "@1-61:b", "1-61", "!dm", 1e12 + 5.0);
        let (me, other) = (K::new(7), K::new(11));
        let addr = other.address();
        let c = Claim { account: addr.clone(), proof: Some(other.sign(&crate::mcp::guild_admin::join_proxy_challenge("0-9", &addr, 0))), by: me.sign(&claim_text("0-9", &addr, "1-61")), ..a.clone() };
        assert!(c.check().is_ok());
        answer(&mut b, answer_frame("accept", "$o", Some(&c)), "@1-61:b", "1-61", "!dm", 1e12 + 6.0);
        assert_eq!(b.offers[0].claim.as_ref().unwrap().account, a.account, "a second account is never let in on one invitation");
        answer(&mut b, answer_frame("withdraw", "$o", None), "@1-194:a", "1-194", "!dm", 1e12 + 7.0);
        assert_eq!(b.offers[0].state, State::Withdrawn, "it can be taken back until they are in");
        b.offers[0] = Offer { state: State::Accepted, player: Some("1-5410".into()), ..b.offers[0].clone() };
        answer(&mut b, answer_frame("withdraw", "$o", None), "@1-194:a", "1-194", "!dm", 1e12 + 8.0);
        assert_eq!(b.offers[0].state, State::Accepted, "and not after");
    }

    #[test]
    fn an_invitation_to_somebody_else_is_not_ours() {
        let mut b = Book::default();
        offer(&mut b, "1-7", false);
        assert!(b.offers.is_empty());
        offer(&mut b, "1-61", false);
        let o = &b.offers[0];
        assert_eq!((b.offers.len(), o.mine, o.local, o.rank, o.rights.clone()), (1, false, false, 5, vec!["members".to_string()]));
        offer(&mut b, "1-61", false);
        assert_eq!(b.offers.len(), 1, "the same message twice is one invitation");
        // A message cannot buy itself more than a week.
        let mut b = Book::default();
        apply(&mut b, &offer_frame("0-9", "1-61", 9e15 / 2.0, 5, NONE), &Seen { me: "1-61", key: "0-1", room: "!dm", event: "$o", sender: "@1-194:a", player: "1-194", is_self: false, ts: 1e12 });
        assert_eq!(b.offers[0].ends_ms, 1e12 + OFFER_MS);
    }

    #[test]
    fn a_frame_is_rebuilt_or_refused() {
        let wrap = |f: Value| json!({ "msgtype": "m.text", "body": "x", KEY: f });
        let r = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let mut f = offer_frame("0-9", "1-61", 1e12, 5, &r(&["token", "members"]));
        f["extra"] = json!("<b>");
        assert_eq!(parse(&wrap(f)).unwrap(), offer_frame("0-9", "1-61", 1e12, 5, &r(&["members", "token"])));
        assert!(parse(&wrap(offer_frame("2-9", "1-61", 1e12, 5, NONE))).is_none());
        assert!(parse(&wrap(offer_frame("0-9", "1-61", 1e12, 0, NONE))).is_none(), "rank 0 is no rank");
        assert!(parse(&wrap(offer_frame("0-9", "1-61", 1e12, 999, NONE))).is_none());
        assert!(parse(&wrap(offer_frame("0-9", "1-61", 1e12, 5, &r(&["everything"])))).is_none(), "a right nobody knows");
        assert!(parse(&wrap(json!({ "v": 1, "kind": "offer", "guild": "0-9", "to": "1-61", "ends": 1 }))).is_none(), "no rank said");
        assert!(parse(&wrap(answer_frame("decline", "not an event", None))).is_none());
        let c = new_claim("0-9", "1-61");
        assert!(parse(&wrap(answer_frame("accept", "$o", Some(&c)))).is_some());
        assert!(parse(&wrap(answer_frame("accept", "$o", None))).is_some());
        assert!(parse(&wrap(answer_frame("accept", "$o", Some(&Claim { guild: "0-8".into(), ..c })))).is_none(), "a claim that does not hold never reaches the book");
        assert!(parse(&json!({ "body": "x" })).is_none());
    }

    #[test]
    fn stations_is_given_on_the_stations_themselves() {
        let has = [("4-1".to_string(), 0), ("4-2".to_string(), ON_STATIONS), ("4-3".to_string(), bits::UPDATE | bits::DELETE)];
        let give = station_msgs("1-7", &has, true);
        assert_eq!(give.iter().map(|m| m.1["objectId"].as_str().unwrap()).collect::<Vec<_>>(), ["4-1", "4-3"]);
        assert_eq!(give[1].1["permissions"], (ON_STATIONS & !bits::UPDATE).to_string());
        let take = station_msgs("1-7", &has, false);
        assert_eq!(take[1].1["permissions"], bits::UPDATE.to_string(), "only what STATIONS gives is taken");
    }

    #[test]
    fn rights_are_named_and_admin_is_never_implied() {
        let r = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(rights_of(&r(&["nonsense"])).is_err());
        assert_eq!(rights_of(&r(&["details", "members", "members"])).unwrap(), r(&["members", "details"]));
        let all_but: Vec<String> = RIGHTS.iter().filter(|(k, _)| *k != "admin").map(|(k, _)| k.to_string()).collect();
        assert_eq!(rights_bits(&all_but) & bits::ADMIN, 0, "only `admin` gives Admin, which may change the owner");
        assert_eq!(rights_in(rights_bits(&r(&["token"]))), r(&["token", "treasury"]), "making tokens moves the treasury's Alpha");
        assert!(rights_in(0).is_empty());
        // Every bit here is one a guild has to give (types/permissions.go PermGuildAll).
        assert_eq!(rights_bits(&r(&["members", "token", "treasury", "stations", "join_rules", "details", "admin"])) & !crate::mcp::delegation::PERM_ALL, 0);
    }

    #[test]
    fn an_officer_is_given_what_the_invitation_said_and_no_more() {
        let r = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let names = |m: &[(String, Value)]| m.iter().map(|(t, _)| t.trim_start_matches("/structs.structs.").to_string()).collect::<Vec<_>>();
        let m = standing_msgs("0-9", "1-5410", 101, 0, 5, &r(&["members", "join_rules"]), true);
        assert_eq!(names(&m), ["MsgPlayerUpdateGuildRank", "MsgPermissionGrantOnObject"]);
        assert_eq!(m[1].1["permissions"], (bits::GUILD_MEMBERSHIP | bits::GUILD_JOIN_CONSTRAINTS_UPDATE).to_string());
        for (t, p) in &m {
            crate::mcp::guild_admin::tests::assert_encodes(t, p);
        }
        // The plain invitation: the entry rank they already have, no rights, nothing to sign.
        assert!(standing_msgs("0-9", "1-5410", 101, 0, 101, NONE, true).is_empty());
        // Done once, there is nothing left: it can be asked again safely.
        assert!(standing_msgs("0-9", "1-5410", 5, rights_bits(&r(&["members"])), 5, &r(&["members"]), true).is_empty());
        // An invitation never takes anything away.
        assert!(standing_msgs("0-9", "1-5410", 5, bits::ADMIN, 5, NONE, true).is_empty());
    }

    #[test]
    fn a_member_is_changed_by_the_difference() {
        let r = |x: &[&str]| x.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let held = rights_bits(&r(&["members", "token"]));
        let m = standing_msgs("0-9", "1-5410", 5, held, 5, &r(&["members"]), false);
        assert_eq!((m.len(), m[0].1["permissions"].clone()), (1, json!((bits::GUILD_TOKEN_MINT | bits::GUILD_TOKEN_BURN | bits::TOKEN_TRANSFER).to_string())));
        // Token goes, the treasury stays: the bit they share is kept.
        let m = standing_msgs("0-9", "1-5410", 5, held, 5, &r(&["members", "treasury"]), false);
        assert_eq!(m[0].1["permissions"], (bits::GUILD_TOKEN_MINT | bits::GUILD_TOKEN_BURN).to_string());
        // Part of a right (a grant made elsewhere) is not this page's to take.
        assert!(standing_msgs("0-9", "1-5410", 5, bits::GUILD_TOKEN_MINT | bits::DELETE, 5, NONE, false).is_empty());
        // Standing down: the entry rank and nothing else.
        assert_eq!(standing_msgs("0-9", "1-5410", 5, held, 101, NONE, false).len(), 2);
    }

    #[test]
    fn the_owner_changes_last() {
        let new = Account { player: "1-5410".into(), member: true, rank: 5, held: true, owns: None };
        let m = messages("0-9", "1-5201", Some(1), &new, 101, &[("1-194".into(), bits::ADMIN)]);
        let names: Vec<&str> = m.iter().map(|(t, _)| t.trim_start_matches("/structs.structs.")).collect();
        assert_eq!(names, ["MsgPermissionRevokeOnObject", "MsgPlayerUpdateGuildRank", "MsgPlayerUpdateGuildRank", "MsgGuildUpdateOwnerId"]);
        assert_eq!(m[1].1, json!({ "playerId": "1-5410", "guildRank": "1", "guildId": "0-9" }));
        assert_eq!(m[2].1, json!({ "playerId": "1-5201", "guildRank": "101", "guildId": "0-9" }));
        assert_eq!(m[3].1, json!({ "guildId": "0-9", "owner": "1-5410" }));
        for (t, p) in &m {
            crate::mcp::guild_admin::tests::assert_encodes(t, p);
        }
        // Staying on: rank 2, and nothing taken back.
        let m = messages("0-9", "1-5201", Some(1), &new, 2, &[]);
        assert_eq!((m.len(), m[1].1["guildRank"].clone()), (3, json!("2")));
        // Nothing to change is not signed: an owner outside the guild has no rank there.
        assert_eq!(messages("0-9", "1-5201", None, &Account { rank: 1, ..new }, 101, &[]).len(), 1);
    }

    #[test]
    fn what_stops_it_is_said() {
        let ok = Account { player: "1-5410".into(), member: true, rank: 101, held: true, owns: None };
        assert!(ok.problems("0-9", "1-61").is_empty());
        let bad = Account { member: false, held: false, owns: Some("0-3".into()), ..ok };
        assert_eq!(bad.problems("0-9", "1-61").len(), 3);
        let rows = [json!({ "id": "0-9", "owner": "1-5410" }), json!({ "id": "0-90", "owner": "1-54100" })];
        assert_eq!(owns_among(&rows, "1-5410", "0-9"), None, "the guild itself, and an id that only starts the same");
        assert_eq!(owns_among(&rows, "1-5410", "0-1").as_deref(), Some("0-9"));
    }

    #[test]
    fn who_may_be_invited() {
        let h = |x: &str| vec![x.to_string()];
        let v = |pid: &str, member: bool, hs: &[String]| verdict(pid, "1-5201", "1-194", member, hs);
        assert_eq!(v("1-61", false, &[]), ("ask", None));
        assert_eq!(v("1-61", true, &[]), ("member", None));
        assert_eq!(v("1-5410", true, &h("1-61")), ("member", None), "an account somebody runs, in the guild already");
        assert_eq!(v("1-5401", false, &h("1-88")), ("", Some("held")), "somebody's replicant is not a person to invite");
        assert_eq!(v("1-5410", false, &[h("1-61"), h("1-88")].concat()).0, "");
        assert_eq!(v("1-5201", true, &[]).1, Some("owns it"));
        assert_eq!(v("1-194", false, &[]).1, Some("that is you"));
        assert_eq!(v("1-194", true, &[]).0, "member");
        let all = crate::mcp::delegation::PERM_ALL;
        assert_eq!(holders(&[("1-61".into(), all), ("1-7".into(), 2), ("1-5410".into(), all)], "1-5410"), ["1-61"]);
    }

    #[test]
    fn the_name_is_typed_before_it_is_signed() {
        assert!(name_matches(" dockside  union ", "Dockside Union"));
        assert!(!name_matches("dockside", "Dockside Union"));
        assert!(!name_matches("", ""), "a guild with no name is never confirmed by typing nothing");
    }

    #[test]
    fn labels_come_from_the_guild() {
        assert_eq!(label_from("Slipway", "0-15"), "slipway");
        assert_eq!(label_from("The 2nd  Dock!", "0-15"), "the-2nd-dock");
        assert_eq!(label_from("우주상사", "0-22"), "guild-0-22");
        assert_eq!(label_from("99", "0-22"), "guild-0-22");
        assert!(crate::mcp::founders::label_refusal(&label_from(&"long name ".repeat(9), "0-1")).is_none());
    }

    #[test]
    fn needs_you_asks_only_what_waits_on_somebody() {
        let o = Offer { id: "$o".into(), room: "!dm".into(), guild: "0-15".into(), from: "1-61".into(), to: "1-194".into(), rank: 5, at_ms: 0.0, ends_ms: OFFER_MS, ..Default::default() };
        let r = need_of(&o, 3_600_000.0, "Tern", "Slipway").unwrap();
        assert_eq!((r.title.as_str(), r.reason.as_str()), ("Tern invites you to Slipway", "rank 5 · ends in 6 d"));
        assert_eq!(r.plan.args, json!({ "guild_id": "0-15", "player_id": "1-61" }));
        assert!(need_of(&o, OFFER_MS + 1.0, "Tern", "Slipway").is_none(), "one that ran out asks nothing");
        let mine = Offer { mine: true, state: State::Accepted, error: Some("full".into()), ..o };
        assert!(need_of(&mine, 1.0, "Tern", "Slipway").is_none(), "still being tried");
        assert_eq!(need_of(&Offer { tries: TRIES, ..mine.clone() }, 1.0, "Tern", "Slipway").unwrap().reason, "full");
        let code = Offer { id: "code:x".into(), room: String::new(), tries: TRIES, ..mine };
        assert_eq!(need_of(&code, 1.0, "Tern", "Slipway").unwrap().plan.args, json!({ "guild_id": "0-15" }), "no conversation: the guild's own members page");
    }
}
