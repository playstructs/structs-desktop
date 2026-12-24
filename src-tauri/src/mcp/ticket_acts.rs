//! Phase 4 Ticket acts (DESIGN §5c, §6, §8a–§8d): Sell (open or guild) and
//! Withdraw, Rent, Infuse, Feed, multi-Approve and Send-many, previewed by
//! `mcp_ticket_preview` and signed by `mcp_ticket_sign`.
//!
//! Every act is planned by a PURE function from facts read off the chain, so
//! the Signs row a Ticket prints is the list of messages the sign path walks.
//! A plan is a list of `Step`s; a step already on chain is `done`. Signing
//! re-reads the facts and re-plans, so a half-built Sell pipeline (allocation
//! signed, substation not yet seen) resumes from its missing step.
//!
//! * **Sell** builds allocation → substation → provider (→ guild access), each
//!   signed only once the object before it has appeared (§8d 42). A guild
//!   sale creates the provider `guildMarket` and grants provider-open to the
//!   seller's guild at rank u64::MAX (§8d 31, 44: every member at any rank).
//!   A later sale grows the allocation; a changed `access` adds `access 1`.
//! * **Withdraw** deletes the allocation that feeds our provider's substation,
//!   only while no agreement is open (§8d 27, N13); it waits for a Sell still
//!   signing.
//! * **Feed** is `allocate` then `connect` per source, with Your births'
//!   `infuse` first (§8d 21, N11).
//! * **Approve** is one message per member and carries the substation (N12).
//! * **Send** to one is one vault send; to several it is ONE transaction
//!   carrying a vault send per To row: one signature, all or none (see
//!   `send_steps`).
//!
//! Lines: the per-message feed lines are muted while an act signs
//! (`feed::as_quiet`); the act writes ONE line, word for word its result.

use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::LazyLock;

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;
use crate::mcp::feed::{self, FeedLine, Inverse, Ref};
use crate::mcp::loop_util::parse_f64 as num;
use crate::mcp::signer::{self, Resolution};
use crate::mcp::types::{ObjectId, ObjectKind};

const MW_PER_KW: f64 = 1_000_000.0;
const UALPHA: f64 = 1_000_000.0;
/// Rank a guild grant is stored at: the highest the chain takes, so the grant
/// reaches every member at any rank, today's and later ones (§8d 44).
pub const ANY_RANK: u64 = u64::MAX;
/// The acts this module plans and signs.
pub const ACTS: &[&str] = &["sell", "withdraw_offer", "rent", "infuse", "feed", "approve", "send", "revoke_allocation", "guild_kick", "guild_send", "mint", "fund"];

pub fn handles(act: &str) -> bool {
    ACTS.contains(&act)
}

// ── Words (pure) ─────────────────────────────────────────────────────────────

/// `1_500_000` mW → `1.5KW`: power on the game's ladder (mW/W/KW/MW/TW).
pub fn kw(mw: f64) -> String {
    crate::mcp::tools::format::format_power(mw)
}

/// Two shares side by side on ONE unit, written once on the right
/// (a rental's slice: `1.5 → 1.54KW`).
pub fn kw_pair(before: f64, after: f64) -> (String, String) {
    crate::mcp::tools::format::power_pair(before, after)
}

/// `before → after` power on one shared unit: `16.33 → 40.77MW`.
fn kw_arrow(before: f64, after: f64) -> String {
    let (b, a) = kw_pair(before, after);
    format!("{b} → {a}")
}

/// Thousands separators: `14644` → `14,644`.
pub fn group(n: u64) -> String {
    crate::mcp::ticket::fmt_block(n)
}

/// ualpha → `4,778.5g`: a ticket spells Alpha EXACTLY, in grams (1 ualpha =
/// 1 µg; `250mg` below a gram). The unit carries the Alpha, so text never
/// appends another.
pub fn alpha(ualpha: f64) -> String {
    use crate::mcp::tools::format as f;
    f::grams_exact(f::ualpha_of(ualpha.max(0.0)))
}

/// `before → after` Alpha, exact, the unit written once: `4,820 → 4,720g`.
fn alpha_arrow(before: f64, after: f64) -> String {
    use crate::mcp::tools::format as f;
    let (b, a) = f::alpha_pair_exact(f::ualpha_of(before.max(0.0)), f::ualpha_of(after.max(0.0)));
    format!("{b} → {a}")
}

pub fn pct(used: f64) -> String {
    format!("{}%", (used * 100.0).round() as i64)
}

fn s(args: &Value, keys: &[&str]) -> String {
    for k in keys {
        match args.get(*k) {
            Some(Value::String(v)) if !v.trim().is_empty() => return v.trim().to_string(),
            Some(Value::Number(n)) => return n.to_string(),
            _ => {}
        }
    }
    String::new()
}

fn f(args: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter().find_map(|k| match args.get(*k) {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(v)) => v.trim().parse().ok(),
        _ => None,
    })
}

fn is_kind(id: &str, kind: ObjectKind) -> bool {
    ObjectId::parse(id).is_ok_and(|o| o.kind == kind)
}

// ── Steps (pure) ─────────────────────────────────────────────────────────────

/// Provider access at create (`accessPolicy`, §8d 31).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    Open,
    Guild,
}

impl Access {
    pub fn parse(s: &str) -> Option<Access> {
        match s.trim() {
            "" | "open" | "openMarket" | "anyone" | "0" => Some(Access::Open),
            "guild" | "guildMarket" | "1" => Some(Access::Guild),
            _ => None,
        }
    }
    pub fn wire(self) -> &'static str {
        match self {
            Access::Open => "openMarket",
            Access::Guild => "guildMarket",
        }
    }
    /// The chain's policy as the LCD returns it (name or number).
    pub fn of_wire(v: &str) -> Option<Access> {
        match v {
            "openMarket" | "0" => Some(Access::Open),
            "guildMarket" | "1" => Some(Access::Guild),
            _ => None,
        }
    }
}

/// One message a plan signs, and what it needs.
#[derive(Clone, Debug, PartialEq)]
pub enum Op {
    /// A dynamic allocation from `source` (controller: the signer).
    AllocCreate { source: String, mw: u64 },
    /// An existing allocation set to `mw` (absolute).
    AllocUpdate { source: String, id: String, mw: u64 },
    /// The allocation made from `source` in this run (or found) → `dest`
    /// (`None` = the substation this run made).
    AllocConnect { source: String, dest: Option<String> },
    /// A substation made from the signer's allocation (Sell).
    SubstationCreate,
    ProviderCreate { access: Access, rate: u64, cap_min: u64, cap_max: u64, dur_min: u64, dur_max: u64 },
    /// Provider-open to `guild` at rank u64::MAX on our provider.
    GuildAccess { guild: String },
    AccessUpdate { access: Access },
    AllocDelete { id: String },
    Infuse { address: String, reactor: String, ualpha: u64 },
    GeneratorInfuse { struct_id: String, ualpha: u64 },
    /// Guild treasury stake (`MsgReactorInfuse` with the guild as owner).
    Stake { guild: String, ualpha: u64 },
    /// R10E: `landing` = the station asked for (None = the one you are on);
    /// never the seller's own (energy_card::rent_landing refuses it before paying).
    Rent { provider: String, mw: u64, blocks: u64, landing: Option<String> },
    /// The connect the Rent opens: signed by the Rent call once the
    /// agreement's allocation appears.
    RentConnect,
    Approve { player: String, substation: String },
    /// Follow-up: approve's optional rank (`MsgPlayerUpdateGuildRank`), signed
    /// once the member exists (the chain's approve carries no rank).
    SetRank { player: String, rank: u64 },
    /// `amount` is in BASE units of `denom` (µα for `ualpha`, a guild
    /// token's base unit otherwise). The Asset the player picked is the denom
    /// signed: a hard-coded `ualpha` here once signed Alpha for a token Send.
    Send { from: Option<String>, to: String, amount: u64, denom: String },
    /// Send to several: one transaction carrying a send per row, in order,
    /// one signature; the chain runs them all or none.
    SendMany { from: Option<String>, to: Vec<(String, u64)>, denom: String },
    Kick { player: String },
    /// r24 C1: a send from a guild's vault (`MsgVaultSend{ownerId: guild}`),
    /// signed by a holder of the guild's Treasury right (structsd v0.23.0
    /// `VaultSend` → `VaultCache.CanUseBy` → `PermissionCheck(guild, …,
    /// PermTokenTransfer)`: the owner, a direct grant or a rank grant).
    GuildSend { guild: String, to: String, amount: u64, denom: String },
    /// r24 C2: mint `tokens` (base units of `uguild.<guild>`) against
    /// `ualpha` from the guild's own vault (`MsgGuildBankMint{guildId}`),
    /// signed by who holds Mint and Treasury there (`signer_for`).
    Mint { guild: String, ualpha: u64, tokens: u64 },
    /// r24 C3: fund `guild`'s vault from a player's vault `from`:
    /// `MsgVaultSend{ownerId: from}` (`guild_treasury::plan`). A Fund from a
    /// guild treasury is a `GuildSend` step (`fund_steps`): one op signs every
    /// guild-vault `MsgVaultSend`.
    Fund { from: String, guild: String, ualpha: u64 },
}

impl Op {
    /// The §5b act word on the Signs row.
    pub fn msg(&self) -> &'static str {
        match self {
            Op::AllocCreate { .. } | Op::AllocUpdate { .. } => "allocate",
            Op::AllocConnect { .. } | Op::RentConnect => "connect",
            Op::SubstationCreate => "substation",
            Op::ProviderCreate { .. } => "provider",
            Op::GuildAccess { .. } => "guild access",
            Op::AccessUpdate { .. } => "access",
            Op::AllocDelete { .. } => "allocation delete",
            Op::Infuse { .. } | Op::GeneratorInfuse { .. } | Op::Stake { .. } => "infuse",
            Op::Rent { .. } => "rent",
            Op::Approve { .. } => "approve",
            Op::SetRank { .. } => "rank",
            Op::Send { .. } | Op::SendMany { .. } => "send",
            Op::Kick { .. } => "remove",
            Op::GuildSend { .. } => "send",
            Op::Mint { .. } => "mint",
            Op::Fund { .. } => "send",
        }
    }

    /// The verb and object whose owner signs this message, for
    /// `signer_for` (r24 A2). `me` is the primary, `guild` the act's guild.
    /// `None` = nothing to sign here (Rent's connect is signed by Rent), or
    /// an infusion address no held identity has (its own path refuses it).
    pub fn signs_for(&self, me: &str, guild: &str) -> Option<(&'static str, String)> {
        Some(match self {
            Op::AllocCreate { source, .. } | Op::AllocUpdate { source, .. } | Op::AllocConnect { source, .. } => ("allocate", source.clone()),
            Op::SubstationCreate | Op::ProviderCreate { .. } | Op::GuildAccess { .. } | Op::AccessUpdate { .. } => ("sell", me.to_string()),
            Op::AllocDelete { id } => ("revoke", id.clone()),
            Op::Infuse { address, .. } => ("infuse", player_of_address(address)?),
            Op::GeneratorInfuse { struct_id, .. } => ("infuse", struct_id.clone()),
            Op::Stake { guild, .. } => ("stake", guild.clone()),
            Op::Rent { .. } => ("rent", me.to_string()),
            Op::RentConnect => return None,
            Op::Approve { .. } => ("approve", guild.to_string()),
            Op::SetRank { .. } => ("set_rank", guild.to_string()),
            Op::Kick { .. } => ("kick", guild.to_string()),
            Op::Send { from, .. } | Op::SendMany { from, .. } => ("send", from_player(from.as_deref(), me)),
            Op::GuildSend { guild, .. } => ("guild_send", guild.clone()),
            Op::Mint { guild, .. } => ("mint", guild.clone()),
            Op::Fund { from, .. } => fund_signs_for(from, me),
        })
    }
}

/// The key a step's signer is filed under: `approve@0-18`.
pub fn signer_key(verb: &str, object: &str) -> String {
    format!("{verb}@{object}")
}

/// The held player whose signing address is `address` (the primary or a
/// registry row). Whole-string compare.
fn player_of_address(address: &str) -> Option<String> {
    if address.is_empty() {
        return None;
    }
    if let Ok(g) = crate::game_state::GAME_STATE.read() {
        if g.wallet_address.as_deref() == Some(address) {
            return g.player_id.clone().filter(|p| !p.is_empty());
        }
    }
    crate::mcp::virtual_players::REGISTRY.read().ok()?.players.iter().find(|p| p.address == address).and_then(|p| p.player_id.clone())
}

/// The player a Send's `from` names: none or `primary` → the primary; a
/// registry key (id, index, address) → its player; else as written.
fn from_player(from: Option<&str>, me: &str) -> String {
    match from.map(str::trim).filter(|f| !f.is_empty() && *f != "primary") {
        None => me.to_string(),
        Some(f) if f == me => me.to_string(),
        Some(f) => crate::mcp::virtual_players::REGISTRY
            .read()
            .ok()
            .and_then(|r| r.find(f).and_then(|p| p.player_id.clone()))
            .unwrap_or_else(|| f.to_string()),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Step {
    pub op: Op,
    /// Already on chain (a resumed pipeline): not signed again.
    pub done: bool,
}

fn todo(op: Op) -> Step {
    Step { op, done: false }
}

fn done(op: Op) -> Step {
    Step { op, done: true }
}

/// The Signs row: pending messages counted by act word, in first-signed order.
pub fn signs(steps: &[Step]) -> Vec<(&'static str, usize)> {
    let mut out: Vec<(&'static str, usize)> = Vec::new();
    for st in steps.iter().filter(|s| !s.done) {
        match out.iter_mut().find(|(m, _)| *m == st.op.msg()) {
            Some(e) => e.1 += 1,
            None => out.push((st.op.msg(), 1)),
        }
    }
    out
}

/// `infuse 1 · allocate 2 · connect 2 · 5 signatures` · `send to 3 · 1 signature` · `none`.
pub fn signs_words(steps: &[Step]) -> String {
    let rows = signs(steps);
    if rows.is_empty() {
        return "none".into();
    }
    // Send to several is one signature carrying every recipient (DESIGN §5c).
    let pending: Vec<&Step> = steps.iter().filter(|s| !s.done).collect();
    if let [Step { op: Op::SendMany { to, .. }, .. }] = pending.as_slice() {
        return format!("send to {} · 1 signature", to.len());
    }
    let total: usize = rows.iter().map(|(_, n)| n).sum();
    let mut parts: Vec<String> = rows.iter().map(|(m, n)| format!("{m} {n}")).collect();
    parts.push(format!("{total} signature{}", if total == 1 { "" } else { "s" }));
    parts.join(" · ")
}

// ── Sell (pure) ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
pub struct ProviderFact {
    pub id: String,
    pub substation: String,
    pub access: Option<Access>,
    /// Provider-open is granted to our guild at rank u64::MAX.
    pub rank_granted: bool,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SellFacts {
    pub pid: String,
    pub guild: String,
    pub provider: Option<ProviderFact>,
    /// Our dynamic allocation into the provider's substation (id, mW).
    pub feeding: Option<(String, u64)>,
    /// Our substation with no provider on it (a half-built pipeline).
    pub orphan_sub: Option<String>,
    /// Our unconnected dynamic allocation (a half-built pipeline) (id, mW).
    pub orphan_alloc: Option<(String, u64)>,
    /// Open agreements on our provider: (agreement id, end block).
    pub agreements: Vec<(String, u64)>,
    pub agreements_error: Option<String>,
}

/// What a Sell signs, from what is already on chain. `mw` is what this sale
/// adds; `days_blocks` the longest agreement. Pure.
pub fn sell_steps(f: &SellFacts, mw: u64, access: Access, rate: u64, dur_max_blocks: u64) -> Vec<Step> {
    let mut v = Vec::new();
    let pid = f.pid.clone();
    if let Some(p) = &f.provider {
        // A later sale grows the allocation (or, after a Withdraw, makes and
        // connects a new one); the provider and its substation stay.
        if mw > 0 {
            match &f.feeding {
                Some((id, cur)) => v.push(todo(Op::AllocUpdate { source: pid.clone(), id: id.clone(), mw: cur + mw })),
                None => {
                    v.push(todo(Op::AllocCreate { source: pid.clone(), mw }));
                    v.push(todo(Op::AllocConnect { source: pid.clone(), dest: Some(p.substation.clone()) }));
                }
            }
        }
        if p.access != Some(access) {
            v.push(todo(Op::AccessUpdate { access }));
        }
        if access == Access::Guild && !p.rank_granted {
            v.push(todo(Op::GuildAccess { guild: f.guild.clone() }));
        }
        return v;
    }
    let (cap_min, cap_max, dur_min, dur_max) = terms(mw, dur_max_blocks);
    let provider = Op::ProviderCreate { access, rate, cap_min, cap_max, dur_min, dur_max };
    match (&f.orphan_sub, &f.orphan_alloc) {
        (Some(_), _) => {
            v.push(done(Op::AllocCreate { source: pid.clone(), mw }));
            v.push(done(Op::SubstationCreate));
        }
        (None, Some((id, have))) if *have == mw => {
            let _ = id;
            v.push(done(Op::AllocCreate { source: pid.clone(), mw }));
            v.push(todo(Op::SubstationCreate));
        }
        (None, Some((id, _))) => {
            // Adopt the allocation a stopped Sell left, at this sale's power.
            v.push(todo(Op::AllocUpdate { source: pid.clone(), id: id.clone(), mw }));
            v.push(todo(Op::SubstationCreate));
        }
        (None, None) => {
            v.push(todo(Op::AllocCreate { source: pid.clone(), mw }));
            v.push(todo(Op::SubstationCreate));
        }
    }
    v.push(todo(provider));
    if access == Access::Guild {
        v.push(todo(Op::GuildAccess { guild: f.guild.clone() }));
    }
    v
}

/// The provider's terms: at least 1 kW per agreement (or the whole offer
/// when smaller), a day at least, up to `dur_max_blocks`.
pub fn terms(mw: u64, dur_max_blocks: u64) -> (u64, u64, u64, u64) {
    let per_day = (86400.0 / crate::chain_clock::block_secs()).round() as u64;
    let cap_max = mw.max(1);
    let cap_min = cap_max.min(MW_PER_KW as u64);
    let dur_max = dur_max_blocks.max(per_day);
    (cap_min, cap_max, per_day.min(dur_max), dur_max)
}

/// The guild grant a guild sale signs (§8d 31): provider-open (bit 18) to
/// `guild` on `provider`, at rank u64::MAX. Strings: the codec takes uint64
/// as strings, and u64::MAX does not survive a JS number.
pub fn guild_access_payload(provider: &str, guild: &str) -> Value {
    json!({
        "objectId": provider,
        "guildId": guild,
        "permission": crate::mcp::guild_admin::bits::PROVIDER_OPEN.to_string(),
        "rank": ANY_RANK.to_string(),
    })
}

/// Is provider-open granted to our guild at the highest rank? Pure, over
/// `crew::parse_rank_records` pairs `(permissions, rank)`.
pub fn rank_granted(records: &[(u64, u64)]) -> bool {
    let bit = crate::mcp::guild_admin::bits::PROVIDER_OPEN;
    records.iter().any(|(p, r)| p & bit == bit && *r == ANY_RANK)
}

/// What Withdraw signs: the allocation feeding our provider's substation,
/// deleted while nobody rents (§8d 27). `Err` = the refusal's state words.
pub fn withdraw_steps(f: &SellFacts, height: u64) -> Result<Vec<Step>, String> {
    if f.provider.is_none() {
        return Err("nothing on offer".into());
    }
    if let Some(error) = &f.agreements_error { return Err(error.clone()); }
    let live: Vec<&(String, u64)> = f.agreements.iter().filter(|(_, end)| *end > height).collect();
    if let Some(last) = live.iter().map(|(_, e)| *e).max() {
        return Err(format!(
            "rented by {} buyer{} · until block {}",
            live.len(),
            if live.len() == 1 { "" } else { "s" },
            group(last)
        ));
    }
    match &f.feeding {
        Some((id, _)) => Ok(vec![todo(Op::AllocDelete { id: id.clone() })]),
        None => Err("nothing on offer".into()),
    }
}

// ── Power reading (pure) ─────────────────────────────────────────────────────

/// One player's power as the appliances draw it: `draw` (structs) of `of`
/// (own capacity less what it allocates out, plus its substation share).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reading {
    pub capacity: f64,
    pub load: f64,
    pub structs_load: f64,
    pub share: f64,
    pub substation: String,
    pub connections: u64,
}

impl Reading {
    pub fn of(&self) -> f64 {
        (self.capacity - self.load + self.share).max(0.0)
    }
    pub fn used(&self) -> f64 {
        let of = self.of();
        if of <= 0.0 { if self.structs_load > 0.0 { 1.0 } else { 0.0 } } else { self.structs_load / of }
    }
    pub fn free(&self) -> f64 {
        self.of() - self.structs_load
    }
    /// The same reading with `d_of` more (or less) supply.
    pub fn shifted(&self, d_of: f64) -> Reading {
        Reading { capacity: self.capacity + d_of, ..self.clone() }
    }
}

fn eff(label: &str, value: String) -> Value {
    json!({ "label": label, "value": value })
}

/// `Your power used · 85% → 90%`; `warn` when it newly reaches 90% (§5c: a
/// plan whose Effect adds an amber row draws plain).
pub fn used_row(label: &str, before: &Reading, after: &Reading) -> Value {
    let (b, a) = (before.used(), after.used());
    let mut v = eff(label, format!("{} → {}", pct(b), pct(a)));
    if (a * 100.0).round() >= 90.0 && (b * 100.0).round() < 90.0 {
        v["warn"] = json!(true);
    }
    v
}

// ── Substation arithmetic (pure, §8a) ────────────────────────────────────────

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SubFacts {
    pub id: String,
    pub name: String,
    /// Incoming (mW).
    pub capacity: f64,
    /// Outgoing allocations (mW).
    pub load: f64,
    pub connections: u64,
    /// Per-connection cap (mW); 0 = none.
    pub cap: f64,
    /// Members' need above their own capacity (pid, mW), for who goes dark.
    pub needs: Vec<(String, f64)>,
}

impl SubFacts {
    /// `min((90% in − out) ÷ connections, cap)`.
    pub fn share(&self) -> f64 {
        self.share_with(0.0, 0.0, 0)
    }
    pub fn share_with(&self, add_in: f64, add_out: f64, add_conn: u64) -> f64 {
        let usable = crate::mcp::guild_power::substation_usable(self.capacity + add_in, self.load + add_out);
        let n = (self.connections + add_conn).max(1) as f64;
        crate::mcp::guild_power::cap_share(usable / n, self.cap)
    }
    pub fn label(&self) -> String {
        if self.name.trim().is_empty() || self.name == self.id {
            self.id.clone()
        } else {
            format!("{} · {}", self.name, self.id)
        }
    }
    fn short(&self) -> String {
        if self.name.trim().is_empty() { self.id.clone() } else { self.name.clone() }
    }
    /// Dark members: need above the share.
    pub fn dark(&self) -> Vec<&(String, f64)> {
        let sh = self.share();
        self.needs.iter().filter(|(_, n)| *n > sh).collect()
    }
    /// The share every dark member needs (the largest need).
    pub fn need_share(&self) -> f64 {
        self.dark().iter().map(|(_, n)| *n).fold(0.0, f64::max)
    }
}

/// mW in that lifts `sub`'s share to `need` (§8a: 0.3 × 24 ÷ 0.9 = 8 kW).
pub fn dark_mw(sub: &SubFacts, need: f64) -> f64 {
    let want = need * sub.connections as f64 + sub.load;
    (want / 0.9 - sub.capacity).max(0.0).ceil()
}

/// mW in for `births` more connections at `min_share`, on top of `in_after`
/// (the substation after the dark line) — §8a: 1.8 × 65 ÷ 0.9 − 48 = 82 kW.
pub fn births_mw(sub: &SubFacts, in_after: f64, births: u64, min_share: f64) -> f64 {
    let want = min_share * (sub.connections + births) as f64 + sub.load;
    (want / 0.9 - in_after).max(0.0).ceil()
}

/// α (ualpha, whole α) that buys `mw` after the reactor's cut: ⌈kW ÷ 0.96⌉.
pub fn alpha_for(mw: f64, commission: f64) -> u64 {
    let keep = (1.0 - commission).clamp(0.01, 1.0);
    ((mw / MW_PER_KW / keep - 1e-9).ceil().max(0.0) as u64) * UALPHA as u64
}

/// Replicate's energy room on `sub` after `add_in`: ⌊usable ÷ min share⌋ − connections.
pub fn room_after(sub: &SubFacts, add_in: f64, min_share: f64) -> i64 {
    if min_share <= 0.0 {
        return 0;
    }
    let usable = crate::mcp::guild_power::substation_usable(sub.capacity + add_in, sub.load);
    (usable / min_share).floor() as i64 - sub.connections as i64
}

// ── Feed (pure) ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, PartialEq)]
pub enum SourceKind {
    Player,
    Substation,
    Guild,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FeedSource {
    pub from: String,
    pub kind: SourceKind,
    pub mw: u64,
    /// Our dynamic allocation from this source into the target (id, mW).
    pub existing: Option<(String, u64)>,
    /// Treasury: ualpha staked first.
    pub stake_ualpha: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FeedBirths {
    pub player: String,
    pub address: String,
    pub reactor: String,
    pub ualpha: u64,
    /// mW the infuse buys (allocated in full).
    pub mw: u64,
    pub existing: Option<(String, u64)>,
}

/// Feed: Your births' infuse first, then per source `allocate` then `connect`
/// (an existing allocation grows instead), then the births' own pair. Pure.
pub fn feed_steps(target: &str, sources: &[FeedSource], births: Option<&FeedBirths>) -> Vec<Step> {
    let mut v = Vec::new();
    if let Some(b) = births {
        v.push(todo(Op::Infuse { address: b.address.clone(), reactor: b.reactor.clone(), ualpha: b.ualpha }));
    }
    let pair = |v: &mut Vec<Step>, from: &str, mw: u64, existing: &Option<(String, u64)>| match existing {
        Some((id, cur)) => v.push(todo(Op::AllocUpdate { source: from.to_string(), id: id.clone(), mw: cur + mw })),
        None => {
            v.push(todo(Op::AllocCreate { source: from.to_string(), mw }));
            v.push(todo(Op::AllocConnect { source: from.to_string(), dest: Some(target.to_string()) }));
        }
    };
    for s in sources.iter().filter(|s| s.mw > 0) {
        if s.kind == SourceKind::Guild && s.stake_ualpha > 0 {
            v.push(todo(Op::Stake { guild: s.from.clone(), ualpha: s.stake_ualpha }));
        }
        pair(&mut v, &s.from, s.mw, &s.existing);
    }
    if let Some(b) = births.filter(|b| b.mw > 0) {
        pair(&mut v, &b.player, b.mw, &b.existing);
    }
    v
}

// ── Send / Approve (pure) ────────────────────────────────────────────────────

/// The most recipients one Send signs: the chain's message cap per
/// transaction (structsd v0.23.0 app/ante/msg_count.go).
pub const SEND_MAX_TO: usize = crate::mcp::native_signer::MAX_MSGS_PER_TX;

/// One To row is one vault send, as it always was. Several are ONE step: one
/// transaction carrying a send per row, one signature (`send to 3 · 1
/// signature`). The chain runs a transaction's messages all or none, so the
/// preview refuses any row that would sink the rest.
pub fn send_steps(from: Option<&str>, to: &[(String, u64)], denom: &str) -> Vec<Step> {
    let rows: Vec<(String, u64)> = to.iter().filter(|(_, a)| *a > 0).cloned().collect();
    match rows.len() {
        0 => Vec::new(),
        1 => {
            let (p, a) = rows.into_iter().next().unwrap();
            vec![todo(Op::Send { from: from.map(String::from), to: p, amount: a, denom: denom.to_string() })]
        }
        _ => vec![todo(Op::SendMany { from: from.map(String::from), to: rows, denom: denom.to_string() })],
    }
}

/// A Send's denom (`ualpha` when absent) and its rows in that denom's BASE
/// units. For Alpha a row may say `alpha` (display) or `ualpha`/`amount`
/// (base); for any other denom only `amount` (base) counts, because an
/// `alpha` figure there is the token's display amount, not Alpha.
pub fn send_rows(args: &Value) -> (String, Vec<(String, u64)>) {
    let denom = {
        let d = s(args, &["denom"]);
        if d.is_empty() { "ualpha".to_string() } else { d }
    };
    let rows = args
        .get("to")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .map(|r| {
                    let p = s(r, &["player", "to"]);
                    let base = if denom == "ualpha" {
                        f(r, &["alpha"]).map(|x| x * UALPHA).or_else(|| f(r, &["ualpha", "amount"]))
                    } else {
                        f(r, &["amount"])
                    };
                    (p, base.unwrap_or(0.0).round().max(0.0) as u64)
                })
                .collect()
        })
        .unwrap_or_default();
    (denom, rows)
}

/// An amount of `denom` in words: Alpha on its ladder, a guild token in its
/// display unit (`12.5 Bleep`).
pub fn amount_words(denom: &str, base: f64) -> String {
    if denom == "ualpha" {
        return alpha(base);
    }
    let reg = crate::guild_config::denom_registry();
    match reg.get(denom) {
        Some(d) => {
            let v = base / 10f64.powi(d.exponent as i32);
            let n = format!("{:.6}", v).trim_end_matches('0').trim_end_matches('.').to_string();
            format!("{n} {}", d.display_name)
        }
        None => format!("{} {denom}", base.round() as u64),
    }
}

pub fn approve_steps(players: &[String], substation: &str, rank: Option<u64>) -> Vec<Step> {
    let mut seen: Vec<&String> = Vec::new();
    let members: Vec<&String> = players
        .iter()
        .filter(|p| {
            if seen.contains(p) {
                false
            } else {
                seen.push(p);
                true
            }
        })
        .collect();
    let mut steps: Vec<Step> = members.iter().map(|p| todo(Op::Approve { player: (*p).clone(), substation: substation.to_string() })).collect();
    // Follow-up: a rank, when asked, after every approve (one rank message a member).
    if let Some(rank) = rank {
        steps.extend(members.iter().map(|p| todo(Op::SetRank { player: (*p).clone(), rank })));
    }
    steps
}

/// Follow-up: approve's optional `rank` arg (1 is the best; 0 is no rank).
fn rank_arg(args: &Value) -> Result<Option<u64>, String> {
    match f(args, &["rank"]) {
        None => Ok(None),
        Some(r) if r >= 1.0 && r.fract() == 0.0 => Ok(Some(r as u64)),
        Some(r) => Err(format!("rank {r} is not a rank (1 is the best)")),
    }
}

/// `Saltglass, Lumen` · `A, B + 3`.
pub fn names_words(names: &[String]) -> String {
    match names.len() {
        0 => String::new(),
        1..=3 => names.join(", "),
        n => format!("{}, {} + {}", names[0], names[1], n - 2),
    }
}

// ── The preview ──────────────────────────────────────────────────────────────

#[derive(Clone, Debug, Default)]
pub struct Preview {
    pub plan: String,
    /// `enter` (an Undo returns it: Sell, Withdraw) or `cmd-enter` (none does).
    pub key: &'static str,
    pub effect: Vec<Value>,
    pub steps: Vec<Step>,
    /// `(words, code)` in the act's voice.
    pub refusal: Option<(String, String)>,
    /// Each step waits for the object before it (Sell): `blocks` = signs.
    pub sequential: bool,
    pub extra: Map<String, Value>,
    /// Per step (aligned with `steps`): its `signer_key` and who signs it
    /// (`signer_for`); `None` = nothing signed there.
    pub signers: Vec<Option<(String, Resolution)>>,
}

impl Preview {
    /// `signs_as` (the first pending step's signer), `signs_as_list` (each
    /// distinct signer, in signing order: a plan with two names both),
    /// `none_held` (the first step nobody you hold can sign) and `signers`
    /// (key → who, for the sign path's check).
    fn signs_as_into(&self, out: &mut Value) {
        let mut list: Vec<Value> = Vec::new();
        let mut none: Option<Value> = None;
        let mut keyed = Map::new();
        for (i, st) in self.steps.iter().enumerate() {
            let Some(Some((key, r))) = self.signers.get(i) else { continue };
            keyed.insert(key.clone(), r.json());
            if st.done {
                continue;
            }
            match r {
                Resolution::Held(sg) => {
                    if !list.iter().any(|v| v["id"].as_str() == Some(sg.player_id())) {
                        list.push(sg.json());
                    }
                }
                Resolution::NoneHeld { .. } => {
                    if none.is_none() {
                        none = Some(r.json());
                    }
                }
            }
        }
        if let Some(first) = list.first() {
            out["signs_as"] = first.clone();
        }
        if !list.is_empty() {
            out["signs_as_list"] = json!(list);
        }
        if let Some(n) = none {
            out["none_held"] = n;
        }
        if !keyed.is_empty() {
            out["signers"] = Value::Object(keyed);
        }
    }

    pub fn refuse(mut self, words: String, code: &str) -> Self {
        if self.refusal.is_none() {
            self.refusal = Some((words, code.into()));
        }
        self
    }

    pub fn to_json(&self, act: &str, built_at: u64) -> Value {
        let pending = self.steps.iter().filter(|s| !s.done).count();
        let mut out = json!({
            "act": act,
            "plan": { "label": self.plan, "key": self.key },
            "effect": self.effect,
            "signs": signs(&self.steps).iter().map(|(m, n)| json!({ "msg": m, "count": n })).collect::<Vec<_>>(),
            "signs_words": signs_words(&self.steps),
            "signatures": pending,
            "steps": self.steps.iter().enumerate().map(|(i, s)| {
                let mut v = json!({ "msg": s.op.msg(), "done": s.done });
                if let Some(Some((_, r))) = self.signers.get(i) {
                    v["signs_as"] = r.json();
                }
                v
            }).collect::<Vec<_>>(),
            "built_at_block": built_at,
        });
        self.signs_as_into(&mut out);
        if self.sequential && pending > 0 {
            out["blocks"] = json!(pending);
            out["signs_words"] = json!(format!("{} · {pending} block{}", signs_words(&self.steps), if pending == 1 { "" } else { "s" }));
        }
        if let Some((w, c)) = &self.refusal {
            out["refusal"] = json!({ "words": w, "code": c });
        }
        for (k, v) in &self.extra {
            out[k.as_str()] = v.clone();
        }
        out
    }
}

fn tip() -> u64 {
    let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
    clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
}

fn primary_id() -> String {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default()
}

fn guild_id() -> String {
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()).unwrap_or_default()
}

/// `args.player` when it names someone other than the primary.
fn other_player(args: &Value) -> Option<String> {
    let p = s(args, &["player"]);
    let me = primary_id();
    (!p.is_empty() && p != "primary" && p != me).then_some(p)
}

// ── Chain reads ──────────────────────────────────────────────────────────────

fn str_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

pub async fn reading(client: &CosmosClient, pid: &str) -> Result<Reading, String> {
    let p = client.query_entity("player", pid).await.map_err(|e| format!("could not read {pid}'s power: {e}"))?;
    let ga = p.get("gridAttributes");
    let g = |k: &str| num(ga.and_then(|g| g.get(k)));
    let sub = crate::mcp::energy_card::substation_of(&p);
    let mut r = Reading { capacity: g("capacity"), load: g("load"), structs_load: g("structsLoad"), substation: sub.clone(), ..Default::default() };
    if is_kind(&sub, ObjectKind::Substation) {
        if let Ok(v) = client.infra_entity("substation", &sub).await {
            let sg = v.get("gridAttributes");
            r.share = num(sg.and_then(|g| g.get("connectionCapacity")));
            r.connections = num(sg.and_then(|g| g.get("connectionCount"))) as u64;
        }
    }
    Ok(r)
}

/// Members' need above their own capacity, from the snapshot.
fn needs_on(sub: &str) -> Vec<(String, f64)> {
    crate::mcp::perception::with_snapshot(|s| {
        let on = |pid: &str| {
            s.player_row(pid)
                .and_then(|r| r.get("substationId").or_else(|| r.get("substation_id")))
                .and_then(|v| v.as_str())
                == Some(sub)
        };
        s.players
            .keys()
            .filter(|p| on(p))
            .filter_map(|pid| {
                let ga = |k: &str| s.grid_attr(pid, k).unwrap_or(0) as f64;
                let need = ga("load") + ga("structsLoad") - ga("capacity");
                (need > 0.0).then(|| (pid.clone(), need))
            })
            .collect()
    })
    .unwrap_or_default()
}

pub async fn sub_facts(client: &CosmosClient, id: &str) -> Result<SubFacts, String> {
    let v = client.infra_entity("substation", id).await.map_err(|e| format!("could not read substation {id}: {e}"))?;
    let ga = v.get("gridAttributes");
    let g = |k: &str| num(ga.and_then(|g| g.get(k)));
    let name = v.pointer("/Substation/name").and_then(|n| n.as_str()).unwrap_or("").trim().to_string();
    Ok(SubFacts {
        id: id.to_string(),
        name,
        capacity: g("capacity"),
        load: g("load"),
        connections: g("connectionCount") as u64,
        cap: g("connectionCapacityMaximum"),
        needs: needs_on(id),
    })
}

async fn allocation_power(client: &CosmosClient, id: &str) -> u64 {
    client
        .infra_entity("allocation", id)
        .await
        .ok()
        .map(|v| num(v.pointer("/gridAttributes/power")) as u64)
        .unwrap_or(0)
}

/// Our dynamic allocation from `source` into `dest`.
async fn find_alloc(rows: &[Value], client: &CosmosClient, me: &str, source: &str, dest: &str) -> Option<(String, u64)> {
    let id = rows
        .iter()
        .filter(|a| {
            (source != me || str_of(a, "controller") == me)
                && str_of(a, "sourceObjectId") == source
                && str_of(a, "destinationId") == dest
                && str_of(a, "type") == "dynamic"
        })
        .filter_map(|a| crate::mcp::energy_card::id_of(a))
        .next()?;
    let p = allocation_power(client, &id).await;
    Some((id, p))
}

fn index_of(id: &str) -> u64 {
    id.rsplit('-').next().and_then(|n| n.parse().ok()).unwrap_or(0)
}

pub async fn sell_facts(client: &CosmosClient, pid: &str, guild: &str) -> Result<SellFacts, String> {
    let providers = client.infra_list("provider", "Provider").await.map_err(|e| format!("could not list providers: {e}"))?;
    let allocations = client.infra_list("allocation", "Allocation").await.map_err(|e| format!("could not list allocations: {e}"))?;
    let substations = client.infra_list("substation", "Substation").await.map_err(|e| format!("could not list substations: {e}"))?;
    let mut facts = SellFacts { pid: pid.to_string(), guild: guild.to_string(), ..Default::default() };
    let mine = providers
        .iter()
        .filter(|p| str_of(p, "owner") == pid)
        .max_by_key(|p| index_of(&str_of(p, "id")))
        .cloned();
    if let Some(p) = mine {
        let id = str_of(&p, "id");
        let sub = str_of(&p, "substationId");
        let access = match p.get("accessPolicy") {
            Some(Value::String(s)) => Access::of_wire(s),
            Some(Value::Number(n)) => Access::of_wire(&n.to_string()),
            _ => None,
        };
        let mut rank = false;
        if !guild.is_empty() {
            if let Ok(rows) = crate::mcp::signer::rank_records(client, &id, &guild).await {
                rank = rank_granted(&rows);
            }
        }
        facts.feeding = find_alloc(&allocations, client, pid, pid, &sub).await;
        let height = tip();
        match client.lcd_rows(&format!("/structs/agreement_by_provider/{id}"), "Agreement").await {
            Ok(rows) => facts.agreements = rows.iter().map(|r| (str_of(r, "id"), num(r.get("endBlock")) as u64))
                .filter(|(_, end)| *end > height).collect(),
            Err(e) => facts.agreements_error = Some(format!("Could not read agreements for {id}: {e}")),
        }
        facts.provider = Some(ProviderFact { id, substation: sub, access, rank_granted: rank });
        return Ok(facts);
    }
    let with_provider: Vec<String> = providers.iter().map(|p| str_of(p, "substationId")).collect();
    let fed_by_me = |sub: &str| {
        allocations.iter().any(|a| str_of(a, "sourceObjectId") == pid && str_of(a, "destinationId") == sub && str_of(a, "type") == "dynamic")
    };
    facts.orphan_sub = substations
        .iter()
        .filter(|s| str_of(s, "owner") == pid)
        .map(|s| str_of(s, "id"))
        .filter(|id| !with_provider.contains(id) && fed_by_me(id))
        .max_by_key(|id| index_of(id));
    if facts.orphan_sub.is_none() {
        let orphan = allocations
            .iter()
            .filter(|a| {
                str_of(a, "controller") == pid && str_of(a, "sourceObjectId") == pid && str_of(a, "type") == "dynamic" && str_of(a, "destinationId").is_empty()
            })
            .map(|a| str_of(a, "id"))
            .max_by_key(|id| index_of(id));
        if let Some(id) = orphan {
            let p = allocation_power(client, &id).await;
            facts.orphan_alloc = Some((id, p));
        }
    }
    Ok(facts)
}

// ── Previews ─────────────────────────────────────────────────────────────────

/// `mcp_ticket_preview` for the acts here.
pub async fn preview(act: &str, args: &Value) -> Result<Value, String> {
    let built = tip();
    let pv = match act {
        "sell" => preview_sell(args).await?,
        "withdraw_offer" => preview_withdraw(args).await?,
        "rent" => preview_rent(args).await?,
        "infuse" => preview_infuse(args).await?,
        "feed" => preview_feed(args).await?,
        "approve" => preview_approve(args).await?,
        "send" => preview_send(args).await?,
        "revoke_allocation" => preview_revoke(args),
        "guild_kick" => preview_kick(args),
        "guild_send" => preview_guild_send(args).await?,
        "mint" => preview_mint(args).await?,
        "fund" => preview_fund(args).await?,
        other => return Err(format!("'{other}' is not a Ticket act")),
    };
    let mut pv = pv;
    attach_signers(&mut pv, &primary_id(), &act_guild(args)).await;
    Ok(pv.to_json(act, built))
}

/// The guild a membership act works on: `args.guild` (any guild a held
/// identity answers for), else the primary's.
fn act_guild(args: &Value) -> String {
    let g = s(args, &["guild", "guild_id"]);
    if is_kind(&g, ObjectKind::Guild) { g } else { guild_id() }
}

/// Resolve who signs each step (one `signer_for` per distinct verb and
/// object). An owner that cannot be read leaves the step unnamed here; the
/// sign path re-resolves and refuses it.
async fn attach_signers(pv: &mut Preview, me: &str, guild: &str) {
    let client = CosmosClient::new();
    let mut memo: HashMap<String, Option<Resolution>> = HashMap::new();
    let mut out = Vec::with_capacity(pv.steps.len());
    for st in &pv.steps {
        let Some((verb, object)) = st.op.signs_for(me, guild) else {
            out.push(None);
            continue;
        };
        let key = signer_key(verb, &object);
        if !memo.contains_key(&key) {
            let r = signer::signer_for_with(&client, verb, &object).await.ok();
            memo.insert(key.clone(), r);
        }
        out.push(memo.get(&key).cloned().flatten().map(|r| (key, r)));
    }
    pv.signers = out;
}

struct SellArgs {
    mw: u64,
    rate: u64,
    blocks: u64,
    access: Access,
}

fn sell_args(args: &Value) -> Result<SellArgs, String> {
    let watts = f(args, &["watts"]).or_else(|| f(args, &["power_mw"]).map(|m| m / 1000.0)).or_else(|| f(args, &["kw"]).map(|k| k * 1000.0)).unwrap_or(0.0);
    let rate = f(args, &["rate"]).unwrap_or(0.0);
    let per_day = 86400.0 / crate::chain_clock::block_secs();
    let blocks = f(args, &["duration_blocks"]).or_else(|| f(args, &["days"]).map(|d| d * per_day)).unwrap_or(per_day).round() as u64;
    let access = Access::parse(&s(args, &["access"])).ok_or("access is open or guild")?;
    Ok(SellArgs { mw: (watts.max(0.0) * 1000.0).round() as u64, rate: rate.max(0.0).round() as u64, blocks, access })
}

/// Follow-up: `… · 600 blocks · …` → `… · 600 blocks to 08:13 · …`. Pure.
pub fn rent_until(words: &str, blocks: u64, hhmm: &str) -> String {
    if hhmm.is_empty() {
        return words.to_string();
    }
    let at = format!("{} blocks", group(blocks));
    words.replacen(&at, &format!("{at} to {hhmm}"), 1)
}

/// Follow-up: a wall time as the viewer's clock (`08:13`).
fn local_hhmm(at_ms: f64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_millis_opt(at_ms as i64).single().map(|t| t.format("%H:%M").to_string()).unwrap_or_default()
}

/// Follow-up: a guild named in words (`Orbital Hydro`), else its id.
fn guild_word(guild: &str) -> String {
    crate::guild_directory::guild_name(guild).unwrap_or_else(|| guild.to_string())
}

fn sell_label(a: &SellArgs, guild: &str) -> String {
    let who = match a.access {
        Access::Open => "open market".to_string(),
        Access::Guild => format!("{} only", guild_word(guild)),
    };
    format!("{} · {who} · {}g/kW·block", kw(a.mw as f64), a.rate)
}

async fn preview_sell(args: &Value) -> Result<Preview, String> {
    let a = sell_args(args)?;
    let pid = primary_id();
    let guild = guild_id();
    let mut pv = Preview { plan: format!("Sell {}", sell_label(&a, &guild)), key: "enter", sequential: true, ..Default::default() };
    pv.extra.insert("buyers".into(), match a.access {
        Access::Open => json!({ "kind": "anyone" }),
        Access::Guild => json!({ "kind": "guild", "id": guild }),
    });
    if pid.is_empty() {
        return Ok(pv.refuse("Sell not sent · the game has not signed in yet".into(), "signed_out"));
    }
    if other_player(args).is_some() {
        return Ok(pv.refuse("Sell not sent · only your own power sells".into(), "not_primary"));
    }
    if a.access == Access::Guild && guild.is_empty() {
        pv = pv.refuse("Sell not sent · you are in no guild".into(), "no_guild");
    }
    let client = CosmosClient::new();
    let (facts, r) = tokio::join!(sell_facts(&client, &pid, &guild), reading(&client, &pid));
    let facts = facts?;
    let r = r?;
    // The app's offer is 1 kW at least (§8d 43); 0 only resumes or changes
    // access on a provider already in place, whose terms a sale never
    // touches (§8d 46) — so the rate matters only when one is made.
    if (a.mw > 0 || facts.provider.is_none()) && a.mw < MW_PER_KW as u64 {
        pv = pv.refuse("Sell not sent · 1KW at least".into(), "below_minimum");
    }
    if a.rate == 0 && facts.provider.is_none() {
        pv = pv.refuse("Sell not sent · the rate is 1g/kW·block at least".into(), "rate_zero");
    }
    pv.steps = sell_steps(&facts, a.mw, a.access, a.rate, a.blocks);
    if pv.steps.iter().all(|s| s.done) && pv.refusal.is_none() {
        pv.plan = "No change".into();
    }
    if a.mw as f64 > r.free().max(0.0) + 0.5 {
        pv = pv.refuse(format!("Sell not sent · {} of {} free", kw(a.mw as f64), kw(r.free().max(0.0))), "over_free");
    }
    let after = r.shifted(-(a.mw as f64));
    pv.effect.push(used_row("Your power used", &r, &after));
    pv.effect.push(eff("Free", kw_arrow(r.free(), after.free())));
    let blocks_day = 86400.0 / crate::chain_clock::block_secs();
    let earns = a.rate as f64 * a.mw as f64 * blocks_day;
    pv.effect.push(eff("Earns", format!("{} a day while rented", alpha(earns))));
    if a.access == Access::Guild {
        pv.effect.push(eff("Buyers", format!("{} members", guild_word(&guild))));
    }
    pv.effect.push(eff("Penalties", "none".into()));
    if let Some(p) = &facts.provider {
        pv.extra.insert("provider".into(), json!({ "id": p.id, "substation": p.substation, "access": p.access.map(|a| a.wire()), "rank_granted": p.rank_granted }));
    }
    if facts.orphan_sub.is_some() || facts.orphan_alloc.is_some() {
        pv.extra.insert("resumes".into(), json!(true));
    }
    Ok(pv)
}

async fn preview_withdraw(args: &Value) -> Result<Preview, String> {
    let pid = primary_id();
    let mut pv = Preview { plan: "Withdraw offer".into(), key: "enter", ..Default::default() };
    if pid.is_empty() || other_player(args).is_some() {
        return Ok(pv.refuse("Withdraw not sent · only your own offer withdraws".into(), "not_primary"));
    }
    let client = CosmosClient::new();
    let facts = sell_facts(&client, &pid, &guild_id()).await?;
    match withdraw_steps(&facts, tip()) {
        Ok(steps) => {
            let offered = facts.feeding.as_ref().map(|(_, m)| *m as f64).unwrap_or(0.0);
            pv.plan = format!("Withdraw offer · {}", kw(offered));
            pv.steps = steps;
            if let Ok(r) = reading(&client, &pid).await {
                let after = r.shifted(offered);
                pv.effect.push(used_row("Your power used", &r, &after));
                pv.effect.push(eff("Free", kw_arrow(r.free(), after.free())));
            }
        }
        Err(why) => pv = pv.refuse(format!("Withdraw not sent · {why}"), "withdraw_refused"),
    }
    if sell_running() {
        pv.extra.insert("waits_for".into(), json!("sell"));
    }
    Ok(pv)
}

pub struct ProviderTerms {
    pub owner: String,
    pub substation: String,
    pub denom: String,
    pub rate: u64,
    /// The mW one `rate` buys for a block.
    pub rate_capacity: u64,
    pub shut: Option<&'static str>,
    pub access: Option<Access>,
    pub cap_min: u64,
    pub cap_max: u64,
    pub dur_min: u64,
    pub dur_max: u64,
}

async fn provider_terms(client: &CosmosClient, id: &str) -> Result<ProviderTerms, String> {
    let v = client.infra_entity("provider", id).await.map_err(|e| format!("could not read provider {id}: {e}"))?;
    let p = v.get("Provider").cloned().unwrap_or(v);
    let n = |k: &str| num(p.get(k)) as u64;
    Ok(ProviderTerms {
        owner: str_of(&p, "owner"),
        substation: str_of(&p, "substationId"),
        denom: p.pointer("/rate/denom").and_then(|d| d.as_str()).unwrap_or("ualpha").to_string(),
        rate: num(p.pointer("/rate/amount")) as u64,
        rate_capacity: crate::mcp::providers::rate_capacity(&p),
        shut: crate::mcp::providers::takes_no_business(&p),
        access: match p.get("accessPolicy") {
            Some(Value::String(s)) => Access::of_wire(s).or(if s == "closedMarket" { None } else { Some(Access::Open) }),
            Some(Value::Number(n)) => Access::of_wire(&n.to_string()),
            _ => Some(Access::Open),
        },
        cap_min: n("capacityMinimum"),
        cap_max: n("capacityMaximum"),
        dur_min: n("durationMinimum"),
        dur_max: n("durationMaximum"),
    })
}

/// Rent cost in base units: capacity (mW) ÷ what one rate buys × blocks × rate
/// (§8d 39).
pub fn rent_cost(mw: u64, blocks: u64, rate: u64, per: u64) -> f64 {
    mw as f64 / per.max(1) as f64 * blocks as f64 * rate as f64
}

/// Why a rental is outside the provider's terms. Pure.
pub fn rent_refusal(t: &ProviderTerms, mw: u64, blocks: u64) -> Option<String> {
    if mw == 0 || blocks == 0 {
        return Some("amount and blocks are more than 0".into());
    }
    if let Some(why) = t.shut {
        return Some(why.into());
    }
    if let Some(why) = crate::mcp::providers::uneven(mw, t.rate_capacity) {
        return Some(why);
    }
    if t.cap_min > 0 && mw < t.cap_min {
        return Some(format!("{} at least", kw(t.cap_min as f64)));
    }
    if t.cap_max > 0 && mw > t.cap_max {
        return Some(format!("{} at most", kw(t.cap_max as f64)));
    }
    if t.dur_min > 0 && blocks < t.dur_min {
        return Some(format!("{} blocks at least", group(t.dur_min)));
    }
    if t.dur_max > 0 && blocks > t.dur_max {
        return Some(format!("{} blocks at most", group(t.dur_max)));
    }
    None
}

async fn vault_balance(client: &CosmosClient, owner: &str, denom: &str) -> Option<f64> {
    let (vault, _) = client.vault(owner).await.ok()?;
    let coins = client.bank_balances(&vault).await.ok()?;
    Some(
        coins
            .iter()
            .filter(|c| c.get("denom").and_then(|d| d.as_str()) == Some(denom))
            .map(|c| num(c.get("amount")))
            .sum(),
    )
}

/// R10E · The rental's landing station from the args (`landing` / `substation_id`), if asked.
fn rent_landing_arg(args: &Value) -> Option<String> {
    Some(s(args, &["landing", "substation_id", "substationId"])).map(|l| l.trim().to_string()).filter(|l| !l.is_empty())
}

async fn preview_rent(args: &Value) -> Result<Preview, String> {
    let provider = s(args, &["provider", "provider_id"]);
    let mw = (f(args, &["watts"]).map(|w| w * 1000.0).or_else(|| f(args, &["capacity", "power_mw"])).unwrap_or(0.0)).round() as u64;
    let blocks = f(args, &["duration_blocks", "duration"]).unwrap_or(0.0).round() as u64;
    if !is_kind(&provider, ObjectKind::Provider) {
        return Err(format!("'{provider}' is not a provider id (they look like 10-4)"));
    }
    let pid = primary_id();
    let client = CosmosClient::new();
    let t = provider_terms(&client, &provider).await?;
    let label = format!("{} · {}", feed::name_of(&t.owner), provider);
    let cost = rent_cost(mw, blocks, t.rate, t.rate_capacity);
    let price = if t.denom == "ualpha" { alpha(cost) } else { format!("{} {}", group(cost as u64), t.denom) };
    let mut pv = Preview {
        plan: format!("Rent {} · {label} · {} blocks · {price}", kw(mw as f64), group(blocks)),
        key: "cmd-enter",
        steps: vec![todo(Op::Rent { provider: provider.clone(), mw, blocks, landing: rent_landing_arg(args) }), todo(Op::RentConnect)],
        ..Default::default()
    };
    pv.effect.push(eff("Cost", format!("{} × {} blocks × {} = {price}", kw(mw as f64), group(blocks), if t.rate_capacity > 1 { format!("{} per {}", t.rate, kw(t.rate_capacity as f64)) } else { t.rate.to_string() })));
    if other_player(args).is_some() {
        return Ok(pv.refuse("Rent not sent · only you rent here".into(), "not_primary"));
    }
    if let Some(why) = rent_refusal(&t, mw, blocks) {
        pv = pv.refuse(format!("Rent not sent · {why}"), "out_of_terms");
    }
    match t.access {
        None => pv = pv.refuse(format!("Rent not sent · {label} sells to nobody new"), "closed_market"),
        Some(Access::Guild) => {
            let g = guild_id();
            let ok = if g.is_empty() {
                false
            } else {
                let bit = crate::mcp::guild_admin::bits::PROVIDER_OPEN;
                crate::mcp::signer::rank_records(&client, &provider, &g)
                    .await
                    .is_ok_and(|rows| rows.iter().any(|(p, r)| p & bit == bit && *r >= 1))
            };
            if !ok {
                pv = pv.refuse(format!("Rent not sent · {label} sells to its guild's members only"), "guild_market");
            }
            pv.extra.insert("guild_offer".into(), json!(true));
        }
        Some(Access::Open) => {}
    }
    let asked = rent_landing_arg(args);
    if let Some(l) = asked.as_deref().filter(|l| !is_kind(l, ObjectKind::Substation)) {
        pv = pv.refuse(format!("Rent not sent · '{l}' is not a substation id (they look like 4-12)"), "no_substation");
    }
    if let Ok(r) = reading(&client, &pid).await {
        // R10E: the rental's allocation comes FROM the offer's station, and the
        // chain refuses landing it back there (source_destination_match) after
        // the rent is paid: the seller's station is never a landing.
        let joined = is_kind(&r.substation, ObjectKind::Substation).then(|| r.substation.clone());
        match crate::mcp::energy_card::rent_landing(asked.as_deref(), joined, &t.substation) {
            Err(why) if why.contains("source_destination_match") => {
                let land = asked.clone().unwrap_or_else(|| r.substation.clone());
                pv.effect.push(eff("Lands on", format!("{land} · the seller's own station")));
                pv = pv.refuse(format!("Rent not sent · {land} sells this power: it cannot land there (allocation error on source ({land}): source_destination_match) · pick another station to land it on, or connect to another station first"), "seller_station");
            }
            Err(_) if asked.is_some() => {}
            Err(_) => pv = pv.refuse("Rent not sent · you are on no substation".into(), "no_substation"),
            Ok(land) if land == r.substation => {
                // A rental lands on your substation, split over its connections (§8d 41).
                let n = r.connections.max(1) as f64;
                let slice = 0.9 * mw as f64 / n;
                let after = r.shifted(slice);
                let (b, a) = kw_pair(r.share, r.share + slice);
                pv.effect.push(eff("Lands on", format!("{land} · not the seller's · share {b} → {a}")));
                pv.effect.push(used_row("Your power used", &r, &after));
            }
            Ok(land) => pv.effect.push(eff("Lands on", format!("{land} · not the seller's"))),
        }
        if t.denom == "ualpha" {
            if let Some(bal) = vault_balance(&client, &pid, "ualpha").await {
                pv.effect.push(eff("You", alpha_arrow(bal, bal - cost)));
                if cost > bal {
                    pv = pv.refuse(format!("Rent not sent · {price} of {} held", alpha(bal)), "balance");
                }
            }
        }
    }
    pv.extra.insert("provider".into(), json!({ "id": provider, "owner": t.owner, "substation": t.substation, "rate": t.rate, "denom": t.denom }));
    pv.extra.insert("cost".into(), json!({ "amount": cost, "denom": t.denom }));
    Ok(pv)
}

/// The signer's address for `player` (primary or a replicant).
fn address_of(player: &str) -> Option<String> {
    let me = primary_id();
    if player.is_empty() || player == me || player == "primary" {
        return crate::game_state::GAME_STATE.read().ok().and_then(|g| g.wallet_address.clone()).filter(|a| !a.is_empty());
    }
    crate::mcp::virtual_players::REGISTRY
        .read()
        .ok()?
        .players
        .iter()
        .find(|p| p.player_id.as_deref() == Some(player))
        .map(|p| p.address.clone())
}

async fn reactor_of(client: &CosmosClient, args: &Value) -> (String, f64) {
    let mut id = s(args, &["reactor", "reactor_id"]);
    if id.is_empty() {
        let g = guild_id();
        if !g.is_empty() {
            if let Ok(gp) = crate::mcp::guild_power::resolve_guild_power(client, &g).await {
                return (gp.reactor_id, gp.reactor_commission);
            }
        }
        id = String::new();
    }
    let c = if id.is_empty() {
        0.04
    } else {
        client.infra_entity("reactor", &id).await.ok().map(|v| num(v.pointer("/Reactor/defaultCommission"))).unwrap_or(0.04)
    };
    (id, c)
}

async fn preview_infuse(args: &Value) -> Result<Preview, String> {
    let player = other_player(args).unwrap_or_else(primary_id);
    let ualpha = f(args, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(args, &["amount_ualpha", "ualpha"])).unwrap_or(0.0).round() as u64;
    let generator = s(args, &["generator", "struct_id"]);
    let client = CosmosClient::new();
    if !generator.is_empty() {
        // Follow-up: a generator's gain is fuel × its type's generating rate, at
        // no commission (chain `msg_server_struct_generator_infuse.go`:
        // SetRatio(GeneratingRate), SetCommission(0)). Without a type read the
        // gain stays a named gap.
        let (owner, rate) = generator_facts(&client, &generator).await;
        let gain = rate.filter(|r| *r > 0).map(|r| generator_gain_mw(ualpha, r));
        let mut pv = Preview {
            plan: match gain {
                Some(g) => format!("Infuse {} → +{} · generator {generator}", alpha(ualpha as f64), kw(g)),
                None => format!("Infuse {} · generator {generator}", alpha(ualpha as f64)),
            },
            key: "cmd-enter",
            steps: vec![todo(Op::GeneratorInfuse { struct_id: generator.clone(), ualpha })],
            ..Default::default()
        };
        pv.effect.push(eff("Generator", format!("{generator} · no defuse")));
        match (gain, rate) {
            (Some(g), _) => {
                pv.extra.insert("gain_mw".into(), json!(g));
                if let Some(owner) = owner.filter(|o| !o.is_empty()) {
                    if let Ok(r) = reading(&client, &owner).await {
                        let after = r.shifted(g);
                        let mine = owner == primary_id();
                        pv.effect.push(used_row(if mine { "Your power used" } else { "Power used" }, &r, &after));
                        pv.effect.push(eff("Free", kw_arrow(r.free(), after.free())));
                    }
                }
            }
            (None, Some(0)) => pv = pv.refuse(format!("Infuse not sent · {generator} generates no power"), "not_generator"),
            _ => {
                pv.extra.insert("gaps".into(), json!(["generator gain"]));
            }
        }
        if ualpha == 0 {
            pv = pv.refuse("Infuse not sent · 0g".into(), "zero");
        }
        return Ok(pv);
    }
    let (reactor, commission) = reactor_of(&client, args).await;
    let address = address_of(&player).unwrap_or_default();
    let gain = crate::mcp::tools::infusions::capacity_gain_mw(ualpha as f64, commission);
    let mut pv = Preview {
        plan: format!("Infuse {} → +{}", alpha(ualpha as f64), kw(gain)),
        key: "cmd-enter",
        steps: vec![todo(Op::Infuse { address: address.clone(), reactor: reactor.clone(), ualpha })],
        ..Default::default()
    };
    pv.extra.insert("reactor".into(), json!({ "id": reactor, "commission": commission }));
    pv.extra.insert("gain_mw".into(), json!(gain));
    if ualpha == 0 {
        pv = pv.refuse("Infuse not sent · 0g".into(), "zero");
    }
    if reactor.is_empty() {
        pv = pv.refuse("Infuse not sent · no reactor".into(), "no_reactor");
    }
    if address.is_empty() {
        pv = pv.refuse(format!("Infuse not sent · {player} has no key here"), "no_key");
    }
    if let Ok(r) = reading(&client, &player).await {
        let after = r.shifted(gain);
        let mine = player == primary_id();
        pv.effect.push(used_row(if mine { "Your power used" } else { "Power used" }, &r, &after));
        pv.effect.push(eff("Free", kw_arrow(r.free(), after.free())));
    }
    if let Some(bal) = vault_balance(&client, &player, "ualpha").await {
        pv.effect.push(eff(if player == primary_id() { "You" } else { "Balance" }, alpha_arrow(bal, bal - ualpha as f64)));
        if ualpha as f64 > bal {
            pv = pv.refuse(format!("Infuse not sent · {} of {} held", alpha(ualpha as f64), alpha(bal)), "balance");
        }
    }
    Ok(pv)
}

/// Follow-up: what a generator infusion adds, in mW: fuel (µα) × the type's
/// rate, no commission. Pure.
pub fn generator_gain_mw(ualpha: u64, rate: u64) -> f64 {
    crate::mcp::tools::infusions::capacity_gain_mw(crate::mcp::tools::infusions::power_of(ualpha as f64, rate as f64), 0.0)
}

/// Follow-up: a generator struct's owner and its type's generating rate, from
/// the snapshot, else the chain.
async fn generator_facts(client: &CosmosClient, sid: &str) -> (Option<String>, Option<u64>) {
    let row = crate::mcp::perception::with_snapshot(|s| s.struct_row(sid).map(|r| (r.owner.clone(), r.type_id.clone()))).flatten();
    let (owner, type_id) = match row {
        Some((o, t)) => (Some(o), t),
        None => match client.query_entity("struct", sid).await {
            Ok(v) => (
                v.pointer("/Struct/owner").and_then(|x| x.as_str()).map(String::from),
                crate::mcp::loop_util::extract_type_id(v.get("Struct").unwrap_or(&Value::Null)),
            ),
            Err(_) => (None, String::new()),
        },
    };
    let rate = match type_id.parse::<u64>() {
        Ok(t) => crate::mcp::spectator::generating_rate(client, t).await,
        Err(_) => None,
    };
    (owner, rate)
}

fn source_kind(id: &str) -> Option<SourceKind> {
    match ObjectId::parse(id).ok()?.kind {
        ObjectKind::Player => Some(SourceKind::Player),
        ObjectKind::Substation => Some(SourceKind::Substation),
        ObjectKind::Guild => Some(SourceKind::Guild),
        _ => None,
    }
}

/// The share a dark member needs, and what Replicate wants per birth.
fn min_share() -> f64 {
    crate::mcp::auto_replicate::get().min_share_mw
}

async fn preview_feed(args: &Value) -> Result<Preview, String> {
    let target = s(args, &["substation", "substation_id"]);
    if !is_kind(&target, ObjectKind::Substation) {
        return Err(format!("'{target}' is not a substation id (they look like 4-7)"));
    }
    let me = primary_id();
    let client = CosmosClient::new();
    let sub = sub_facts(&client, &target).await?;
    let rows = client.infra_list("allocation", "Allocation").await.unwrap_or_default();

    // ── Needed: the dark (the guild owes it) and your births ──
    let need = f(args, &["need_share_mw"]).unwrap_or_else(|| sub.need_share());
    let dark = sub.dark();
    let dark_in = if need > sub.share() { dark_mw(&sub, need) } else { 0.0 };
    let (commission, reactor) = {
        let (r, c) = reactor_of(&client, args).await;
        (c, r)
    };
    let mut needed = json!({
        "dark": {
            "count": dark.len(), "connections": sub.connections, "need_mw": need,
            "share_mw": sub.share(), "mw_in": dark_in,
        },
    });
    let rep = crate::mcp::auto_replicate::waiting_now();
    let entry = crate::mcp::auto_replicate::entry_substation().await;
    if entry.as_deref() == Some(target.as_str()) {
        let b_mw = births_mw(&sub, sub.capacity + dark_in, rep.waiting as u64, min_share());
        let a = alpha_for(b_mw, commission);
        needed["births"] = json!({
            "waiting": rep.waiting, "room": room_after(&sub, 0.0, min_share()), "min_share_mw": min_share(),
            "mw_in": b_mw, "alpha_ualpha": a, "mw_bought": crate::mcp::tools::infusions::capacity_gain_mw(a as f64, commission),
            "next": rep.next,
        });
    }

    // ── Sources ──
    let mut sources: Vec<FeedSource> = Vec::new();
    for row in args.get("sources").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
        let from = s(&row, &["from"]);
        let kind = source_kind(&from).ok_or_else(|| format!("'{from}' is not a player, substation or guild"))?;
        let mw = (f(&row, &["kw"]).map(|k| k * MW_PER_KW).or_else(|| f(&row, &["mw"])).unwrap_or(0.0)).round() as u64;
        let existing = find_alloc(&rows, &client, &me, &from, &target).await;
        let stake = if kind == SourceKind::Guild { alpha_for(mw as f64, commission) } else { 0 };
        let mw = if kind == SourceKind::Guild { crate::mcp::tools::infusions::capacity_gain_mw(stake as f64, commission) as u64 } else { mw };
        sources.push(FeedSource { from, kind, mw, existing, stake_ualpha: stake });
    }
    let births = match args.get("births").filter(|b| b.is_object()) {
        Some(b) => {
            let player = Some(s(b, &["player"])).filter(|p| !p.is_empty()).unwrap_or_else(|| me.clone());
            let ualpha = f(b, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(b, &["amount_ualpha"])).unwrap_or(0.0).round() as u64;
            let mw = crate::mcp::tools::infusions::capacity_gain_mw(ualpha as f64, commission) as u64;
            let existing = find_alloc(&rows, &client, &me, &player, &target).await;
            Some(FeedBirths { address: address_of(&player).unwrap_or_default(), player, reactor: reactor.clone(), ualpha, mw, existing })
        }
        None => None,
    };
    let steps = feed_steps(&target, &sources, births.as_ref());

    // ── Plan words ──
    let total: f64 = sources.iter().map(|s| s.mw as f64).sum::<f64>() + births.as_ref().map(|b| b.mw as f64).unwrap_or(0.0);
    let mut sub_names: HashMap<String, SubFacts> = HashMap::new();
    // (who pays, as a name) per source, in sign order.
    let mut payers: Vec<(f64, String, bool)> = Vec::new();
    for s in &sources {
        let who = match s.kind {
            SourceKind::Substation => {
                let f = sub_facts(&client, &s.from).await.unwrap_or(SubFacts { id: s.from.clone(), ..Default::default() });
                let w = f.short();
                sub_names.insert(s.from.clone(), f);
                w
            }
            SourceKind::Guild => treasury_word(&s.from),
            SourceKind::Player if s.from == me => "you".to_string(),
            SourceKind::Player => feed::name_of(&s.from),
        };
        payers.push((s.mw as f64, who, false));
    }
    let births_who = births.as_ref().map(|b| if b.player == me { "you".to_string() } else { feed::name_of(&b.player) });
    let words = feed_words(&sub.short(), &sub.label(), total, &payers, births.as_ref().map(|b| (b.ualpha as f64, births_who.clone().unwrap_or_default())));
    let mut pv = Preview { plan: words.0, key: "cmd-enter", steps, ..Default::default() };
    pv.extra.insert("result_words".into(), json!(words.1));
    pv.extra.insert("needed".into(), needed);
    pv.extra.insert("substation".into(), json!({ "id": sub.id, "name": sub.name, "share_mw": sub.share(), "connections": sub.connections, "cap_mw": sub.cap }));
    if sources.is_empty() && births.is_none() {
        // Opened from a row with no amounts: say what the sized Feed would be
        // (§5c Feed sizing) and sign nothing until the Ticket sends it back.
        let options = from_options(&client, &sub, dark_in, commission).await;
        let births_alpha = pv.extra.get("needed").and_then(|n| n.pointer("/births/alpha_ualpha")).and_then(|a| a.as_u64()).filter(|a| *a > 0);
        pv.extra.insert("proposal".into(), proposal(&options, dark_in, &me, births_alpha));
        pv.extra.insert("from_options".into(), json!(options));
        pv.plan = "No change".into();
    }

    // ── Effect ──
    let add_in = total;
    let share_after = sub.share_with(add_in, 0.0, 0);
    let capped = sub.cap > 0.0 && share_after >= sub.cap - 1.0;
    let row = format!(
        "share {}{} · room {}",
        kw_arrow(sub.share(), share_after),
        if capped { " (cap)" } else { "" },
        room_after(&sub, add_in, min_share()).max(0)
    );
    pv.effect.push(eff(&sub.short(), row));
    let back: Vec<String> = sub.dark().iter().filter(|(_, n)| *n <= share_after).map(|(p, _)| p.clone()).collect();
    if !back.is_empty() {
        let team: Vec<String> = crate::mcp::virtual_players::REGISTRY.read().map(|r| r.players.iter().filter_map(|p| p.player_id.clone()).collect()).unwrap_or_default();
        let reps = back.iter().filter(|p| team.contains(p)).count();
        let named: Vec<String> = back.iter().filter(|p| !team.contains(p)).map(|p| feed::name_of(p)).collect();
        let mut w = names_words(&named);
        if reps > 0 {
            w = if w.is_empty() { format!("{reps} replicant{}", if reps == 1 { "" } else { "s" }) } else { format!("{w} + {reps} replicant{}", if reps == 1 { "" } else { "s" }) };
        }
        pv.effect.push(eff("Back online", w));
    }
    for s in sources.iter().filter(|s| s.kind == SourceKind::Substation) {
        if let Some(f) = sub_names.get(&s.from) {
            let after = f.share_with(0.0, s.mw as f64, 0);
            let mut v = eff(&f.label(), format!("share {}", kw_arrow(f.share(), after)));
            if f.needs.iter().any(|(_, n)| *n <= f.share() && *n > after) {
                v["warn"] = json!(true);
            }
            pv.effect.push(v);
        }
    }
    if let Ok(r) = reading(&client, &me).await {
        let mut d_of = 0.0;
        if r.substation == target {
            d_of += share_after - sub.share();
        }
        for s in &sources {
            if s.kind == SourceKind::Substation && r.substation == s.from {
                if let Some(f) = sub_names.get(&s.from) {
                    d_of += f.share_with(0.0, s.mw as f64, 0) - f.share();
                }
            }
            if s.kind == SourceKind::Player && s.from == me {
                d_of -= s.mw as f64;
            }
        }
        if d_of.abs() >= 1.0 {
            pv.effect.push(used_row("Your power", &r, &r.shifted(d_of)));
        }
    }
    if let Some(b) = births.as_ref().filter(|b| b.player == me) {
        if let Some(bal) = vault_balance(&client, &me, "ualpha").await {
            pv.effect.push(eff("You", alpha_arrow(bal, bal - b.ualpha as f64)));
            if b.ualpha as f64 > bal {
                pv = pv.refuse(format!("Feed {} not sent · {} of {} held", sub.short(), alpha(b.ualpha as f64), alpha(bal)), "balance");
            }
        }
        if b.reactor.is_empty() {
            pv = pv.refuse(format!("Feed {} not sent · no reactor for your births", sub.short()), "no_reactor");
        }
    }
    Ok(pv)
}

/// Follow-up: the Needs-you dark row's sized Feed (DESIGN §3a `Feed North Ring
/// +90.6 kW · 8 kW Dockside · 86g from you ⌘↵`): the plan words, the args that
/// sign them (`proposal` + the row's own) and the substation's name. Two
/// previews: the open one sizes, the sized one words it. `None` when nothing
/// is proposed or the sized Feed would be refused.
pub async fn sized_feed(substation: &str, need_share_mw: f64) -> Option<(String, Value, String)> {
    let open = json!({ "substation_id": substation, "need_share_mw": need_share_mw });
    let pv = preview_feed(&open).await.ok()?;
    let name = pv.extra.get("substation").and_then(|v| v.get("name")).and_then(|n| n.as_str()).unwrap_or("").to_string();
    let mut args = pv.extra.get("proposal")?.clone();
    args["substation_id"] = json!(substation);
    args["need_share_mw"] = json!(need_share_mw);
    let sized = preview_feed(&args).await.ok()?;
    if sized.refusal.is_some() || sized.plan == "No change" {
        return None;
    }
    Some((sized.plan, args, name))
}

/// The sized Feed's args (§5c Feed sizing): the dark line from the first
/// option that carries it (else the treasury, else you), plus your births
/// when any wait on this substation. Pure.
pub fn proposal(options: &[Value], dark_mw: f64, me: &str, births_ualpha: Option<u64>) -> Value {
    let mut sources = Vec::new();
    if dark_mw > 0.0 {
        let pick = options
            .iter()
            .find(|o| o["carries"] == true)
            .or_else(|| options.iter().find(|o| o["right"] == "treasury"))
            .and_then(|o| o["from"].as_str().map(String::from))
            .unwrap_or_else(|| me.to_string());
        sources.push(json!({ "from": pick, "kw": dark_mw / MW_PER_KW }));
    }
    let mut out = json!({ "sources": sources });
    if let Some(a) = births_ualpha {
        out["births"] = json!({ "player": me, "alpha": a as f64 / UALPHA });
    }
    out
}

/// The Feed's plan and result words (§5c Feed Ticket). Pure.
/// Dark only: `Feed North Ring +8 kW · from Dockside` → `North Ring · 4-7 +8 kW
/// · from Dockside`; with births: `Feed North Ring +90.6 kW · 8 kW Dockside ·
/// 86g from you` → `North Ring · 4-7 +90.6 kW · 8 kW from Dockside · infused
/// 86g from you`.
pub fn feed_words(short: &str, label: &str, total_mw: f64, payers: &[(f64, String, bool)], births: Option<(f64, String)>) -> (String, String) {
    let mut plan = Vec::new();
    let mut result = Vec::new();
    if payers.len() == 1 && births.is_none() {
        plan.push(format!("from {}", payers[0].1));
        result.push(format!("from {}", payers[0].1));
    } else {
        for (mw, who, _) in payers {
            plan.push(format!("{} {who}", kw(*mw)));
            result.push(format!("{} from {who}", kw(*mw)));
        }
        if let Some((ualpha, who)) = &births {
            plan.push(format!("{} from {who}", alpha(*ualpha)));
            result.push(format!("infused {} from {who}", alpha(*ualpha)));
        }
    }
    let head = |name: &str| if plan.is_empty() { format!("{name} +{}", kw(total_mw)) } else { format!("{name} +{} · ", kw(total_mw)) };
    (format!("Feed {}{}", head(short), plan.join(" · ")), format!("{}{}", head(label), result.join(" · ")))
}

/// Where the dark line could come from (§5c Feed sizing): guild-owned
/// substations that can send `mw` and keep their own members lit, then the
/// treasury.
async fn from_options(client: &CosmosClient, target: &SubFacts, mw: f64, commission: f64) -> Vec<Value> {
    let g = guild_id();
    let mut out = Vec::new();
    if g.is_empty() || mw <= 0.0 {
        return out;
    }
    let subs = client.infra_list("substation", "Substation").await.unwrap_or_default();
    for row in subs.iter().filter(|r| str_of(r, "owner") == g && str_of(r, "id") != target.id) {
        let Ok(f) = sub_facts(client, &str_of(row, "id")).await else { continue };
        let after = f.share_with(0.0, mw, 0);
        let own_need = f.needs.iter().map(|(_, n)| *n).fold(0.0, f64::max);
        let mut o = json!({
            "from": f.id, "label": f.label(), "kw": mw / MW_PER_KW,
            "share_mw": f.share(), "share_after_mw": after,
            "carries": after >= own_need && after > 0.0,
            "words": format!("{} · share {}", f.label(), kw_arrow(f.share(), after)),
        });
        mark_signer(client, &mut o, "allocate", &f.id).await;
        out.push(o);
    }
    out.sort_by(|a, b| b["carries"].as_bool().cmp(&a["carries"].as_bool()));
    let a = alpha_for(mw, commission);
    let mut t = json!({
        "from": g, "label": "treasury", "kw": crate::mcp::tools::infusions::capacity_gain_mw(a as f64, commission) / MW_PER_KW,
        "alpha_ualpha": a, "right": "treasury",
        "words": format!("{} · infuse {} → {}", treasury_word(&g), alpha(a as f64), kw(crate::mcp::tools::infusions::capacity_gain_mw(a as f64, commission))),
    });
    mark_signer(client, &mut t, "stake", &g).await;
    out.push(t);
    out
}

/// C5: a Feed source names who signs its leg (`signs_as`), or who can
/// (`none_held`: `8 kW from Dockside · needs Corvane (Source allocation on
/// 4-9) · Ping ▸`). An owner that cannot be read names nobody.
async fn mark_signer(client: &CosmosClient, option: &mut Value, verb: &str, object: &str) {
    match signer::signer_for_with(client, verb, object).await {
        Ok(Resolution::Held(sg)) => option["signs_as"] = sg.json(),
        Ok(r @ Resolution::NoneHeld { .. }) => option["none_held"] = r.json(),
        Err(_) => {}
    }
}

/// Follow-up: `Orbital Hydro treasury` when the guild's name is known.
fn treasury_word(guild: &str) -> String {
    match crate::guild_directory::guild_name(guild) {
        Some(n) => format!("{n} treasury"),
        None => "treasury".into(),
    }
}

async fn preview_approve(args: &Value) -> Result<Preview, String> {
    let players: Vec<String> = args
        .get("requests")
        .or_else(|| args.get("player_ids"))
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let substation = s(args, &["substation", "substation_id"]);
    if players.is_empty() {
        return Err("requests names at least one player".into());
    }
    if !substation.is_empty() && !is_kind(&substation, ObjectKind::Substation) {
        return Err(format!("'{substation}' is not a substation id"));
    }
    let rank = rank_arg(args)?;
    let steps = approve_steps(&players, &substation, rank);
    let names: Vec<String> = players.iter().map(|p| feed::name_of(p)).collect();
    let client = CosmosClient::new();
    // C4: the guild the request is for (a founder's guild signs as that
    // founder); with no substation named, its own entry substation.
    let guild = act_guild(args);
    let entry = if substation.is_empty() && !guild.is_empty() {
        client
            .infra_entity("guild", &guild)
            .await
            .ok()
            .map(|g| crate::mcp::guild_membership::Policy::from_guild(g.get("Guild").unwrap_or(&g)).entry_substation)
            .filter(|e| is_kind(e, ObjectKind::Substation))
    } else {
        None
    };
    let lands_on = if substation.is_empty() { entry.clone().unwrap_or_default() } else { substation.clone() };
    let sub = if lands_on.is_empty() { None } else { sub_facts(&client, &lands_on).await.ok() };
    let on = sub.as_ref().map(|f| f.label()).unwrap_or_else(|| "the entry substation".into());
    let rank_words = rank.map(|r| format!(" · rank {r}")).unwrap_or_default();   // Follow-up
    let mut pv = Preview { plan: format!("Approve {} · {on}{rank_words}", names_words(&names)), key: "cmd-enter", steps, ..Default::default() };
    let n_members = pv.steps.iter().filter(|s| matches!(s.op, Op::Approve { .. })).count();
    if let Some(f) = &sub {
        let n = n_members as u64;
        pv.effect.push(eff(&f.label(), format!("{} → {} connections · share {}", f.connections, f.connections + n, kw_arrow(f.share(), f.share_with(0.0, 0.0, n)))));
    }
    pv.effect.push(eff("Members", format!("+{n_members}")));
    if let Some(r) = rank {
        pv.effect.push(eff("Rank", r.to_string()));   // Follow-up
    }
    let signer = match signer::signer_for_with(&client, "approve", &guild).await {
        Ok(Resolution::Held(sg)) => sg.as_admin(),
        // Nobody held can answer: the plan draws dim with who can (`none_held`).
        Ok(Resolution::NoneHeld { .. }) => return Ok(pv),
        Err(e) => return Ok(pv.refuse(format!("Approve not sent · {e}"), "approve_refused")),
    };
    for (p, name) in players.iter().zip(names.iter()) {
        match crate::mcp::guild_admin::preview_as(&signer, Some(guild.clone()), "approve", &json!({ "player": p, "substation": substation })).await {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(true) => {}
            Ok(v) => {
                let why: Vec<String> = v["problems"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                pv = pv.refuse(format!("Approve {name} not sent · {}", why.first().cloned().unwrap_or_else(|| "refused".into())), "approve_refused");
            }
            Err(e) => pv = pv.refuse(format!("Approve {name} not sent · {e}"), "approve_refused"),
        }
    }
    Ok(pv)
}

async fn preview_send(args: &Value) -> Result<Preview, String> {
    let from = other_player(&json!({ "player": s(args, &["from"]) }));
    let (denom, rows) = send_rows(args);
    if rows.is_empty() {
        return Err("to names at least one recipient".into());
    }
    let steps = send_steps(from.as_deref(), &rows, &denom);
    let too_many = rows.len() > SEND_MAX_TO;
    let total: u64 = rows.iter().map(|(_, a)| a).sum();
    let names: Vec<String> = rows.iter().map(|(p, _)| feed::name_of(p)).collect();
    let words = |base: f64| amount_words(&denom, base);
    let mut pv = Preview { plan: format!("Send {} · {}", words(total as f64), names_words(&names)), key: "cmd-enter", steps, ..Default::default() };
    if too_many {
        // One transaction carries them all; the chain takes no more.
        return Ok(pv.refuse(format!("Send not sent · {} players, {SEND_MAX_TO} at most", rows.len()), "too_many"));
    }
    for ((p, a), name) in rows.iter().zip(names.iter()) {
        if *a == 0 {
            pv = pv.refuse(format!("Send to {name} not sent · {}", words(0.0)), "zero");
            continue;
        }
        match crate::mcp::tools::board_pages::mcp_transfer_preview(from.clone(), p.clone(), denom.clone(), *a as f64).await {
            Ok(v) => {
                let why: Vec<String> = v["problems"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).filter(|w| !w.starts_with("balance is")).collect()).unwrap_or_default();
                if let Some(w) = why.first() {
                    pv = pv.refuse(format!("Send to {name} not sent · {w}"), "send_refused");
                }
                if !pv.extra.contains_key("balance") {
                    pv.extra.insert("balance".into(), v.get("balance").cloned().unwrap_or(Value::Null));
                }
            }
            Err(e) => pv = pv.refuse(format!("Send to {name} not sent · {e}"), "send_refused"),
        }
        pv.effect.push(eff(name, format!("+{}", words(*a as f64))));
    }
    if let Some(bal) = pv.extra.get("balance").and_then(|b| b.as_f64()) {
        let who = if from.is_some() { "Balance" } else { "You" };
        pv.effect.insert(0, eff(who, format!("{} → {}", words(bal), words(bal - total as f64))));
        if total as f64 > bal {
            pv = pv.refuse(format!("Send not sent · {} of {} held", words(total as f64), words(bal)), "balance");
        }
    }
    Ok(pv)
}

// ── C1 · Send from a guild vault ─────────────────────────────────────────────

/// The guild a `guild_send` spends from (`args.guild`, `guild_id` or `from`).
fn guild_arg(args: &Value) -> String {
    s(args, &["guild", "guild_id", "from"])
}

/// One vault send per To row from `guild`'s vault. Pure.
pub fn guild_send_steps(guild: &str, to: &[(String, u64)], denom: &str) -> Vec<Step> {
    to.iter().filter(|(_, a)| *a > 0).map(|(p, a)| todo(Op::GuildSend { guild: guild.to_string(), to: p.clone(), amount: *a, denom: denom.to_string() })).collect()
}

/// `Send 40g · Orrin · from Orbital Hydro treasury`: the guild's vault
/// before → after, each recipient's gain; refused when the vault is short or
/// a recipient is not an owner the chain can pay (a player or a guild).
async fn preview_guild_send(args: &Value) -> Result<Preview, String> {
    let guild = guild_arg(args);
    if !is_kind(&guild, ObjectKind::Guild) {
        return Err(format!("'{guild}' is not a guild id (they look like 0-1)"));
    }
    let (denom, rows) = send_rows(args);
    if rows.is_empty() {
        return Err("to names at least one recipient".into());
    }
    let total: u64 = rows.iter().map(|(_, a)| a).sum();
    let names: Vec<String> = rows.iter().map(|(p, _)| feed::name_of(p)).collect();
    let words = |base: f64| amount_words(&denom, base);
    let from = treasury_word(&guild);
    let mut pv = Preview {
        plan: format!("Send {} · {} · from {from}", words(total as f64), names_words(&names)),
        key: "cmd-enter",
        steps: guild_send_steps(&guild, &rows, &denom),
        ..Default::default()
    };
    for ((p, a), name) in rows.iter().zip(names.iter()) {
        if *a == 0 {
            pv = pv.refuse(format!("Send to {name} not sent · {}", words(0.0)), "zero");
        } else if let Err(e) = crate::mcp::send_guard::validate_vault_send(&guild, p, &a.to_string()) {
            pv = pv.refuse(format!("Send to {name} not sent · {e}"), "send_refused");
        }
    }
    let bal = vault_balance(&CosmosClient::new(), &guild, &denom).await;
    match bal {
        Some(b) => {
            pv.effect.push(eff(&from, format!("{} → {}", words(b), words(b - total as f64))));
            pv.extra.insert("balance".into(), json!(b));
            if total as f64 > b {
                pv = pv.refuse(format!("Send not sent · {} of {} in the {from}", words(total as f64), words(b)), "balance");
            }
        }
        None => pv = pv.refuse(format!("Send not sent · the {from} could not be read"), "vault_unread"),
    }
    for ((_, a), name) in rows.iter().zip(names.iter()) {
        pv.effect.push(eff(name, format!("+{}", words(*a as f64))));
    }
    Ok(pv)
}

fn preview_revoke(args: &Value) -> Preview {
    let ids: Vec<String> = args
        .get("allocation_ids")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).filter(|i| is_kind(i, ObjectKind::Allocation)).collect())
        .unwrap_or_default();
    let mut pv = Preview {
        plan: "Revoke allocation".into(),
        key: "cmd-enter",
        steps: ids.iter().map(|id| todo(Op::AllocDelete { id: id.clone() })).collect(),
        ..Default::default()
    };
    if ids.is_empty() {
        pv = pv.refuse("Revoke not sent · no allocation".into(), "no_allocation");
    }
    pv
}

fn preview_kick(args: &Value) -> Preview {
    let p = s(args, &["player"]);
    let mut pv = Preview { plan: format!("Remove from guild · {}", feed::name_of(&p)), key: "cmd-enter", steps: vec![todo(Op::Kick { player: p.clone() })], ..Default::default() };
    if !is_kind(&p, ObjectKind::Player) {
        pv = pv.refuse("Remove not sent · no player".into(), "no_player");
    }
    pv
}

// ── Mint and Fund (r24 C2, C3) ───────────────────────────────────────────────

/// What a Mint preview reads: the guild's vault (α and its own tokens) and
/// its bank (collateral in µα, supply in the token's base units). `None` =
/// not read: drawn as absent, never as 0.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BankFacts {
    pub name: String,
    pub vault_ualpha: Option<f64>,
    pub vault_tokens: Option<f64>,
    pub collateral: Option<f64>,
    pub supply: Option<f64>,
}

/// `40` from 40 whole tokens in base units (10⁶ per token; whole when whole,
/// else up to two places). A count of tokens, not a ladder.
fn amount_num(base: f64) -> String {
    let a = (base.max(0.0) / UALPHA * 100.0).round() / 100.0;
    let whole = a.trunc() as u64;
    let cents = ((a - whole as f64) * 100.0).round() as u64;
    if cents == 0 {
        return group(whole);
    }
    let frac = format!("{cents:02}");
    format!("{}.{}", group(whole), frac.trim_end_matches('0'))
}

/// `{guild, alpha | ualpha | amount_alpha, tokens | amount_token}` →
/// (guild, µα, token base units). Whole tokens and α are 10⁶ base units.
pub fn mint_args(args: &Value) -> (String, u64, u64) {
    let guild = s(args, &["guild", "guild_id"]);
    let ualpha = f(args, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(args, &["ualpha", "amount_alpha"])).unwrap_or(0.0).round().max(0.0) as u64;
    let tokens = f(args, &["tokens"]).map(|t| t * UALPHA).or_else(|| f(args, &["amount_token"])).unwrap_or(0.0).round().max(0.0) as u64;
    (guild, ualpha, tokens)
}

pub fn mint_steps(guild: &str, ualpha: u64, tokens: u64) -> Vec<Step> {
    vec![todo(Op::Mint { guild: guild.to_string(), ualpha, tokens })]
}

/// Pure: the Mint Ticket (G1:4). α leaves the treasury into collateral and
/// the new tokens land in the treasury; the signer's own vault is untouched,
/// so there is no You row. A pair that moves α per token draws it amber
/// (the plan then draws plain).
pub fn mint_preview(guild: &str, b: &BankFacts, ualpha: u64, tokens: u64) -> Preview {
    let name = if b.name.trim().is_empty() { guild.to_string() } else { b.name.clone() };
    let (u, t) = (ualpha as f64, tokens as f64);
    let mut pv = Preview {
        plan: format!("Mint {} {name} tokens · {} from the treasury", amount_num(t), alpha(u)),
        key: "cmd-enter",
        steps: mint_steps(guild, ualpha, tokens),
        ..Default::default()
    };
    let a = match b.vault_ualpha {
        Some(v) => alpha_arrow(v, v - u),
        None => format!("−{}", alpha(u)),
    };
    let k = match b.vault_tokens {
        Some(v) => format!("{} → {} tokens", amount_num(v), amount_num(v + t)),
        None => format!("+{} tokens", amount_num(t)),
    };
    pv.effect.push(eff(&format!("{name} treasury"), format!("{a} · {k}")));
    if let Some(c) = b.collateral {
        pv.effect.push(eff("Collateral", alpha_arrow(c, c + u)));
    }
    if let Some(sup) = b.supply {
        pv.effect.push(eff("Supply", format!("{} → {}", amount_num(sup), amount_num(sup + t))));
    }
    if let (Some(c), Some(sup)) = (b.collateral, b.supply) {
        // µg per base unit = grams per whole token, exact.
        let per = |c: f64, s: f64| (s > 0.0).then(|| c / s * UALPHA);
        let words = match (per(c, sup), per(c + u, sup + t)) {
            (Some(w), Some(n)) => alpha_arrow(w, n),
            (w, n) => format!("{} → {}", w.map(alpha).unwrap_or_else(|| "none".into()), n.map(alpha).unwrap_or_else(|| "none".into())),
        };
        let (was, now) = (per(c, sup).map(alpha), per(c + u, sup + t).map(alpha));
        // The label is never `α …`: a dt is set in caps (the unit keeps its case only in the value).
        let mut row = eff("Price", format!("{words} per token"));
        if was != now && sup > 0.0 {
            row["warn"] = json!(true);
        }
        pv.effect.push(row);
    }
    if ualpha == 0 || tokens == 0 {
        return pv.refuse("Mint not sent · both the Alpha in and the tokens out are needed".into(), "zero");
    }
    if let Some(v) = b.vault_ualpha {
        if u > v {
            pv = pv.refuse(format!("Mint not sent · {} of {} in the treasury", alpha(u), alpha(v)), "balance");
        }
    }
    pv
}

async fn bank_facts(client: &CosmosClient, guild: &str) -> BankFacts {
    let banks = crate::mcp::terminal::terminal_guild_banks().await.ok();
    let row = banks.as_ref().and_then(|b| b["banks"].as_array()).and_then(|rows| rows.iter().find(|r| r["guild_id"].as_str() == Some(guild)).cloned());
    BankFacts {
        name: crate::guild_directory::guild_name(guild).unwrap_or_default(),
        vault_ualpha: vault_balance(client, guild, "ualpha").await,
        vault_tokens: vault_balance(client, guild, &format!("uguild.{guild}")).await,
        collateral: row.as_ref().and_then(|r| r["collateral"].as_f64()),
        supply: row.as_ref().and_then(|r| r["supply"].as_f64()),
    }
}

async fn preview_mint(args: &Value) -> Result<Preview, String> {
    let (guild, ualpha, tokens) = mint_args(args);
    if !is_kind(&guild, ObjectKind::Guild) {
        return Err(format!("'{guild}' is not a guild id"));
    }
    let client = CosmosClient::new();
    Ok(mint_preview(&guild, &bank_facts(&client, &guild).await, ualpha, tokens))
}

/// Who signs a Fund: a guild treasury by its Treasury right (as the
/// `GuildSend` step it signs, `guild_send@<guild>`), a player's vault by its
/// holder.
fn fund_signs_for(from: &str, me: &str) -> (&'static str, String) {
    if is_kind(from, ObjectKind::Guild) {
        ("guild_send", from.to_string())
    } else {
        ("send", from_player(Some(from), me))
    }
}

/// A Fund's args, read: the guild funded, the purse that pays (default your
/// own vault), the amount, and an optional stake of the funded α (the plan
/// that needs two signers: fund, then stake).
#[derive(Clone, Debug, PartialEq)]
pub struct FundArgs {
    pub guild: String,
    pub from: String,
    pub ualpha: u64,
    pub stake: Option<u64>,
}

pub fn fund_args(args: &Value, me: &str) -> Result<FundArgs, String> {
    let guild = s(args, &["guild", "guild_id"]);
    if !is_kind(&guild, ObjectKind::Guild) {
        return Err(format!("'{guild}' is not a guild id"));
    }
    let from = crate::mcp::guild_treasury::fund_from(me, args)?;
    let ualpha = f(args, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(args, &["ualpha", "amount"])).unwrap_or(0.0).round().max(0.0) as u64;
    let stake = f(args, &["stake_alpha"]).map(|a| a * UALPHA).or_else(|| f(args, &["stake_ualpha"])).map(|v| v.round().max(0.0) as u64).filter(|v| *v > 0);
    Ok(FundArgs { guild, from, ualpha, stake })
}

pub fn fund_steps(from: &str, guild: &str, ualpha: u64, stake: Option<u64>) -> Vec<Step> {
    // A treasury pays by the one guild-vault send (C1's `GuildSend`); a
    // player's vault by the Fund plan.
    let pay = if is_kind(from, ObjectKind::Guild) {
        Op::GuildSend { guild: from.to_string(), to: guild.to_string(), amount: ualpha, denom: "ualpha".into() }
    } else {
        Op::Fund { from: from.to_string(), guild: guild.to_string(), ualpha }
    };
    let mut out = vec![todo(pay)];
    if let Some(st) = stake {
        out.push(todo(Op::Stake { guild: guild.to_string(), ualpha: st }));
    }
    out
}

/// A purse a Fund can spend (G1:5's From): a player's vault or a guild
/// treasury, its balance (µα, `None` unread), who signs it, and for a
/// treasury you do not own, its owner's name.
#[derive(Clone, Debug, PartialEq)]
pub struct Purse {
    pub id: String,
    pub name: String,
    pub balance: Option<f64>,
    pub res: Option<Resolution>,
    pub owner_name: Option<String>,
}

impl Purse {
    fn is_treasury(&self) -> bool {
        is_kind(&self.id, ObjectKind::Guild)
    }
    /// A treasury held by a rank or grant, not by ownership: another
    /// player's guild's money (G1:5's amber row).
    fn foreign(&self) -> bool {
        self.is_treasury() && matches!(self.res.as_ref().and_then(|r| r.signer()).map(|s| &s.via), Some(signer::Via::Rank { .. } | signer::Via::Direct | signer::Via::Member { .. }))
    }
    fn signed(&self) -> bool {
        self.res.as_ref().and_then(|r| r.signer()).is_some()
    }
}

/// Pure: From's options in G1:5's order (your vault first, then each
/// treasury), each with its balance and who signs. `can_pay` counts the
/// ones a held identity signs with α in them. The pick is your own vault:
/// a treasury is never the default, so guild money moves only when chosen.
pub fn fund_options(target: &str, me: &str, purses: &[Purse]) -> Value {
    let mut list: Vec<&Purse> = purses.iter().filter(|p| p.id != target).collect();
    list.sort_by_key(|p| (p.id != me, p.is_treasury()));
    let options: Vec<Value> = list
        .iter()
        .map(|p| {
            let mut v = json!({
                "id": p.id,
                "kind": if p.is_treasury() { "treasury" } else { "vault" },
                "name": p.name,
                "balance_ualpha": p.balance,
                "foreign": p.foreign(),
                "owner_name": p.owner_name,
                "can_pay": p.signed() && p.balance.is_some_and(|b| b > 0.0),
            });
            match &p.res {
                Some(r @ Resolution::Held(_)) => v["signs_as"] = r.json(),
                Some(r @ Resolution::NoneHeld { .. }) => v["none_held"] = r.json(),
                None => {}
            }
            v
        })
        .collect();
    let can_pay = options.iter().filter(|o| o["can_pay"] == json!(true)).count();
    json!({ "options": options, "can_pay": can_pay, "pick": me })
}

/// Pure: the Fund Ticket (G1:5) from the purse that pays. Effect: the
/// funded treasury, then the purse (You for your own vault), then the
/// amber row when it is another player's guild's money; a stake adds its
/// own step and signer.
pub fn fund_preview(a: &FundArgs, target_name: &str, target_balance: Option<f64>, from: &Purse, me: &str) -> Preview {
    let u = a.ualpha as f64;
    let target = if target_name.trim().is_empty() { a.guild.clone() } else { target_name.to_string() };
    let from_words = if from.id == me {
        "your vault".to_string()
    } else if from.is_treasury() {
        format!("{} treasury", from.name)
    } else {
        format!("{}'s vault", from.name)
    };
    let mut pv = Preview {
        plan: format!("Fund {target} {} · from {from_words}", alpha(u)),
        key: "cmd-enter",
        steps: fund_steps(&a.from, &a.guild, a.ualpha, a.stake),
        ..Default::default()
    };
    pv.effect.push(eff(
        &format!("{target} treasury"),
        match target_balance {
            Some(v) => alpha_arrow(v, v + u),
            None => format!("+{}", alpha(u)),
        },
    ));
    let label = if from.id == me { "You".to_string() } else if from.is_treasury() { format!("{} treasury", from.name) } else { from.name.clone() };
    if let Some(b) = from.balance {
        pv.effect.push(eff(&label, alpha_arrow(b, b - u)));
    }
    if from.foreign() {
        let owner = from.owner_name.clone().unwrap_or_else(|| "its owner".into());
        let mut row = eff("Moves", format!("{} money to a guild you own · {owner} sees it in the treasury log", from.name));
        row["warn"] = json!(true);
        pv.effect.push(row);
    }
    if let Some(st) = a.stake {
        pv.effect.push(eff("Stake", format!("{} of the {target} treasury", alpha(st as f64))));
    }
    if a.ualpha == 0 {
        return pv.refuse(format!("Fund {target} not sent · 0g"), "zero");
    }
    if a.from == a.guild {
        return pv.refuse(format!("Fund {target} not sent · a treasury never funds itself"), "same");
    }
    if let Some(b) = from.balance {
        if u > b {
            pv = pv.refuse(format!("Fund {target} {} not sent · {} in {from_words}", alpha(u), alpha(b)), "balance");
        }
    }
    pv
}

/// Every purse a Fund can name: your vault, each guild an identity of yours
/// owns, and your own guild's treasury when a right reaches it.
async fn purses(client: &CosmosClient, me: &str) -> Vec<Purse> {
    let mut ids: Vec<(String, String)> = vec![(me.to_string(), feed::name_of(me))];
    for g in signer::held_guilds(client).await {
        if !ids.iter().any(|(i, _)| *i == g.guild_id) {
            let name = if g.name.is_empty() { crate::guild_directory::guild_name(&g.guild_id).unwrap_or_else(|| g.guild_id.clone()) } else { g.name };
            ids.push((g.guild_id, name));
        }
    }
    let own = guild_id();
    if is_kind(&own, ObjectKind::Guild) && !ids.iter().any(|(i, _)| *i == own) {
        ids.push((own.clone(), crate::guild_directory::guild_name(&own).unwrap_or_else(|| own.clone())));
    }
    let mut out = Vec::new();
    for (id, name) in ids {
        let (verb, object) = fund_signs_for(&id, me);
        let res = signer::signer_for_with(client, verb, &object).await.ok();
        let owner_name = if is_kind(&id, ObjectKind::Guild) {
            client.infra_entity("guild", &id).await.ok().map(|g| signer::owner_in(&g, "Guild")).filter(|o| !o.is_empty()).map(|o| feed::name_of(&o))
        } else {
            None
        };
        // Your own guild's treasury is a purse only when a right reaches it.
        if id == own && !res.as_ref().is_some_and(|r| r.signer().is_some()) {
            continue;
        }
        out.push(Purse { balance: vault_balance(client, &id, "ualpha").await, id, name, res, owner_name });
    }
    out
}

async fn preview_fund(args: &Value) -> Result<Preview, String> {
    let me = primary_id();
    let a = fund_args(args, &me)?;
    let client = CosmosClient::new();
    let list = purses(&client, &me).await;
    let from = match list.iter().find(|p| p.id == a.from) {
        Some(p) => p.clone(),
        None => {
            // A purse outside the list (a replicant's vault): read it alone.
            let (verb, object) = fund_signs_for(&a.from, &me);
            Purse {
                id: a.from.clone(),
                name: feed::name_of(&a.from),
                balance: vault_balance(&client, &a.from, "ualpha").await,
                res: signer::signer_for_with(&client, verb, &object).await.ok(),
                owner_name: None,
            }
        }
    };
    let target_name = crate::guild_directory::guild_name(&a.guild).unwrap_or_default();
    let target_balance = vault_balance(&client, &a.guild, "ualpha").await;
    let mut pv = fund_preview(&a, &target_name, target_balance, &from, &me);
    pv.extra.insert("from".into(), json!(a.from));
    let opts = fund_options(&a.guild, &me, &list);
    pv.extra.insert("options".into(), opts["options"].clone());
    pv.extra.insert("can_pay".into(), opts["can_pay"].clone());
    Ok(pv)
}

// ── Signing ──────────────────────────────────────────────────────────────────

/// One Sell pipeline at a time; Withdraw waits for it (§5c Sell inverse).
static SELL_LOCK: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

fn sell_running() -> bool {
    SELL_LOCK.try_lock().is_err()
}

#[derive(Default)]
struct Ctx {
    me: String,
    /// The act's guild (membership acts: the guild the request is for).
    guild: String,
    /// The preview's signers by `signer_key`: what every step must sign as.
    expected: Map<String, Value>,
    /// Who signs each `signer_key`, resolved once per run.
    signers: HashMap<String, Resolution>,
    /// source → the allocation this run made (or found) from it.
    alloc: HashMap<String, String>,
    sub: Option<String>,
    provider: Option<String>,
    rent: Option<Value>,
}

fn progress(app: &tauri::AppHandle, key: &str, act: &str, verb: &str, signed: usize, total: usize, msg: &str) {
    let block = tip();
    let words = format!("{verb} · {signed} of {total} signed · block {}", group(block));
    let _ = crate::mcp::events::emit(
        app,
        crate::mcp::events::AppEvent::TicketProgress(json!({
            "key": key, "act": act, "signed": signed, "total": total, "msg": msg,
            "block": block, "words": words, "done": signed >= total,
        })),
    );
}

fn unconnected_from(me: &str, source: &str) -> impl Fn(&Value) -> bool + Clone {
    let (me, source) = (me.to_string(), source.to_string());
    move |a: &Value| {
        // Ours when the source is us; for a guild source the guild controls it.
        (source != me || str_of(a, "controller") == me)
            && str_of(a, "sourceObjectId") == source
            && str_of(a, "type") == "dynamic"
            && str_of(a, "destinationId").is_empty()
    }
}

async fn newest_id(client: &CosmosClient, kind: &str, key: &str, keep: impl Fn(&Value) -> bool) -> Result<Option<String>, String> {
    crate::mcp::energy_card::newest(client, kind, key, keep).await.map(|v| v.as_ref().and_then(crate::mcp::energy_card::id_of))
}

/// Wait until a new `kind` matching `keep` appears (not `before`).
async fn appeared(client: &CosmosClient, kind: &'static str, key: &'static str, before: Option<String>, keep: impl Fn(&Value) -> bool + Clone) -> Option<String> {
    crate::mcp::energy_card::wait_for(|| {
        let keep = keep.clone();
        let before = before.clone();
        async move {
            newest_id(client, kind, key, keep).await.ok().flatten().filter(|id| Some(id) != before.as_ref()).map(Value::String)
        }
    })
    .await
    .and_then(|v| v.as_str().map(String::from))
}

async fn primary_sign(app: &tauri::AppHandle, type_url: &str, payload: Value, ctx: &str) -> Result<Value, String> {
    crate::mcp::tx_retry::sign_as_primary(app, type_url, payload, ctx.to_string()).await
}

/// The message one To row signs: a vault send to a player or guild, a send
/// from the sender's vault to an outside address — exactly the message the
/// one-recipient Send (`mcp_transfer_execute_impl`) signs for that row, built
/// from that same preview. `Err` = the row's refusal.
pub fn send_msg_of(pv: &Value, ualpha: u64) -> Result<(String, Value), String> {
    if pv.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let why: Vec<&str> = pv["problems"].as_array().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
        return Err(format!("refused: {}", why.join("; ")));
    }
    let denom = pv["denom"].as_str().unwrap_or("ualpha");
    let player_id = pv.pointer("/from/player_id").and_then(|v| v.as_str()).unwrap_or("");
    let amount = ualpha.to_string();
    match pv["to_owner_id"].as_str().filter(|o| !o.is_empty()) {
        Some(owner) => Ok((
            "/structs.structs.MsgVaultSend".into(),
            crate::mcp::send_guard::vault_send_payload(player_id, owner, denom, &amount).map_err(|e| format!("refused: {e}"))?,
        )),
        None => {
            let vault = pv.pointer("/from/vault_address").and_then(|v| v.as_str()).ok_or("refused: the sender's vault could not be read")?;
            let to = pv["to"].as_str().unwrap_or("");
            crate::mcp::send_guard::validate_send(vault, to, &amount).map_err(|e| format!("refused: {e}"))?;
            Ok((
                "/structs.structs.MsgPlayerSend".into(),
                json!({ "fromAddress": vault, "toAddress": to, "amount": [{ "denom": denom, "amount": amount }] }),
            ))
        }
    }
}

/// Send to several in ONE transaction. Every row is re-previewed (the same
/// gates the one-recipient Send runs) and the total re-checked against the
/// vault before anything is signed: the chain runs the messages all or none,
/// so one bad row would sink every recipient. One attempt, never re-sent.
async fn send_many(app: &tauri::AppHandle, from: &Option<String>, to: &[(String, u64)], denom: &str) -> Result<(), String> {
    if to.len() > SEND_MAX_TO {
        return Err(format!("refused: {} recipients, {SEND_MAX_TO} at most in one transaction", to.len()));
    }
    let mut msgs: Vec<(String, Value)> = Vec::with_capacity(to.len());
    let mut index: Option<u32> = None;
    let mut balance: Option<f64> = None;
    for (who, ualpha) in to {
        if *ualpha == 0 {
            return Err(format!("refused: {} · {}", feed::name_of(who), amount_words(denom, 0.0)));
        }
        let pv = crate::mcp::tools::board_pages::mcp_transfer_preview(from.clone(), who.clone(), denom.to_string(), *ualpha as f64).await?;
        let (type_url, payload) = send_msg_of(&pv, *ualpha).map_err(|e| format!("{e} ({})", feed::name_of(who)))?;
        msgs.push((type_url, payload));
        index = pv.pointer("/from/index").and_then(|i| i.as_u64()).map(|i| i as u32);
        balance = balance.or_else(|| pv["balance"].as_f64());
    }
    let total: u64 = to.iter().map(|(_, a)| a).sum();
    if let Some(bal) = balance {
        if total as f64 > bal {
            return Err(format!("refused: {} of {} held", amount_words(denom, total as f64), amount_words(denom, bal)));
        }
    }
    // The primary signs with the device key (HD index 0), a virtual player
    // with its own; one attempt either way — a payment is never blindly re-sent.
    let res = crate::mcp::tx_retry::sign_once_coded_many(app, index.unwrap_or(0), msgs, "board:transfer")
        .await
        .map_err(|(e, code)| if code.is_some() { format!("refused: {e}") } else { e });
    // The Send's one line is the act's own (its result, or where it
    // stopped: `run`), written by the Ticket around this walk.
    res.map(|_| ())
}

/// Who signs `op` (`signer_for`, resolved once per run per verb and object),
/// held to the preview's signer for the same key (r24 risk 3: the preview's
/// `signs_as` is the signer used). `Ok(None)` = nothing signed here.
async fn op_signer(client: &CosmosClient, ctx: &mut Ctx, op: &Op) -> Result<Option<signer::Signer>, String> {
    let Some((verb, object)) = op.signs_for(&ctx.me, &ctx.guild) else { return Ok(None) };
    let key = signer_key(verb, &object);
    let r = match ctx.signers.get(&key) {
        Some(r) => r.clone(),
        None => {
            let r = signer::signer_for_with(client, verb, &object).await?;
            ctx.signers.insert(key.clone(), r.clone());
            r
        }
    };
    held_to_preview(&ctx.expected, &key, op, &r)
}

/// Pure: the run's signer for `key` against the preview's. A preview that
/// named signers must have named this one.
fn held_to_preview(expected: &Map<String, Value>, key: &str, op: &Op, used: &Resolution) -> Result<Option<signer::Signer>, String> {
    if !expected.is_empty() {
        let want = expected.get(key).ok_or_else(|| format!("{} was not in the preview", op.msg()))?;
        signer::check_signs_as(Some(want), used)?;
    }
    match used {
        Resolution::Held(s) => Ok(Some(s.clone())),
        Resolution::NoneHeld { .. } => Err(used.needs_words().unwrap_or_else(|| "nobody you hold can sign this".into())),
    }
}

/// A path that signs only with the primary's key (the board's own create,
/// connect, rent and infuse paths): refuse any other signer by name.
fn only_you(sg: &Option<signer::Signer>, what: &str) -> Result<(), String> {
    match sg {
        Some(s) if !s.is_primary() => Err(format!("{what} signs only as you; {} holds it", s.words())),
        _ => Ok(()),
    }
}

/// One message signed by `sg`'s key (the primary's is HD 0).
async fn sign_with(app: &tauri::AppHandle, sg: &Option<signer::Signer>, type_url: &str, payload: Value, ctx: &str) -> Result<Value, String> {
    match sg {
        Some(s) => crate::mcp::tx_retry::sign_once(app, s.index(), type_url, payload, ctx.to_string()).await,
        None => primary_sign(app, type_url, payload, ctx).await,
    }
}

/// Sign one step as `signer_for` names its signer. `Err` = why it stopped.
async fn run_step(app: &tauri::AppHandle, client: &CosmosClient, ctx: &mut Ctx, op: &Op) -> Result<(), String> {
    use crate::mcp::tools::board_pages as bp;
    let sg = op_signer(client, ctx, op).await?;
    match op {
        Op::AllocCreate { source, mw } => {
            let keep = unconnected_from(&ctx.me, source);
            let before = newest_id(client, "allocation", "Allocation", keep.clone()).await?;
            if *source == ctx.me {
                // Our own power: the brownout guard runs in the board's create.
                only_you(&sg, "allocate")?;
                bp::mcp_allocation_create_impl(app.clone(), source.clone(), "dynamic".into(), *mw as f64).await?;
            } else {
                // A guild-owned source: no controller, so the chain makes the
                // guild the controller (`msg_server_allocation_create.go`: any
                // other controller needs admin on the source). Signed by who
                // holds Source allocation on it (a founder for its guild).
                sign_with(
                    app,
                    &sg,
                    "/structs.structs.MsgAllocationCreate",
                    json!({ "sourceObjectId": source, "allocationType": "dynamic", "power": mw.to_string() }),
                    "ticket:feed:allocate",
                )
                .await?;
            }
            let id = appeared(client, "allocation", "Allocation", before, keep).await.ok_or("the allocation was signed but has not appeared yet")?;
            ctx.alloc.insert(source.clone(), id);
        }
        Op::AllocUpdate { source, id, mw } => {
            only_you(&sg, "allocate")?;
            bp::mcp_allocation_set_power_impl(app.clone(), id.clone(), *mw as f64).await?;
            ctx.alloc.insert(source.clone(), id.clone());
        }
        Op::AllocConnect { source, dest } => {
            only_you(&sg, "connect")?;
            let alloc = ctx.alloc.get(source).cloned().ok_or("no allocation to connect")?;
            let dest = dest.clone().or_else(|| ctx.sub.clone()).ok_or("no substation to connect to")?;
            bp::mcp_allocation_connect_impl(app.clone(), alloc, dest).await?;
        }
        Op::SubstationCreate => {
            only_you(&sg, "substation")?;
            let alloc = ctx.alloc.get(&ctx.me).cloned().ok_or("no allocation to build the substation on")?;
            let me = ctx.me.clone();
            let keep = move |s: &Value| str_of(s, "owner") == me;
            let before = newest_id(client, "substation", "Substation", keep.clone()).await?;
            sign_with(app, &sg, "/structs.structs.MsgSubstationCreate", json!({ "owner": ctx.me, "allocationId": alloc }), "ticket:sell:substation").await?;
            let id = appeared(client, "substation", "Substation", before, keep).await.ok_or("the substation was signed but has not appeared yet")?;
            ctx.sub = Some(id);
        }
        Op::ProviderCreate { access, rate, cap_min, cap_max, dur_min, dur_max } => {
            only_you(&sg, "provider")?;
            let sub = ctx.sub.clone().ok_or("no substation for the provider")?;
            let me = ctx.me.clone();
            let keep = move |p: &Value| str_of(p, "owner") == me;
            let before = newest_id(client, "provider", "Provider", keep.clone()).await?;
            sign_with(
                app,
                &sg,
                "/structs.structs.MsgProviderCreate",
                json!({
                    "substationId": sub,
                    "rate": { "denom": "ualpha", "amount": rate.to_string() },
                    "accessPolicy": access.wire(),
                    "providerCancellationPenalty": "0",
                    "consumerCancellationPenalty": "0",
                    "capacityMinimum": cap_min.to_string(),
                    "capacityMaximum": cap_max.to_string(),
                    "durationMinimum": dur_min.to_string(),
                    "durationMaximum": dur_max.to_string(),
                }),
                "ticket:sell:provider",
            )
            .await?;
            let id = appeared(client, "provider", "Provider", before, keep).await.ok_or("the provider was signed but has not appeared yet")?;
            ctx.provider = Some(id);
        }
        Op::GuildAccess { guild } => {
            only_you(&sg, "guild access")?;
            let p = ctx.provider.clone().ok_or("no provider to open to the guild")?;
            sign_with(app, &sg, "/structs.structs.MsgPermissionGuildRankSet", guild_access_payload(&p, guild), "ticket:sell:guild-access").await?;
        }
        Op::AccessUpdate { access } => {
            only_you(&sg, "access")?;
            let p = ctx.provider.clone().ok_or("no provider")?;
            sign_with(app, &sg, "/structs.structs.MsgProviderUpdateAccessPolicy", json!({ "providerId": p, "accessPolicy": access.wire() }), "ticket:sell:access").await?;
        }
        Op::AllocDelete { id } => {
            sign_with(app, &sg, "/structs.structs.MsgAllocationDelete", json!({ "allocationId": id }), "ticket:allocation-delete").await?;
            crate::mcp::power_outlook::forget(id);
        }
        Op::Infuse { address, reactor, ualpha } => {
            // The infusion path signs as the holder of `address`; the
            // resolved signer must be that holder.
            if let Some(s) = &sg {
                if s.held.address != *address {
                    return Err(format!("infuse signs as {address}, not {}", s.words()));
                }
            }
            crate::mcp::tools::infusions::mcp_infusion_infuse_impl(app.clone(), address.clone(), reactor.clone(), *ualpha as f64).await?;
        }
        Op::GeneratorInfuse { struct_id, ualpha } => {
            let who = sg.as_ref().map(|s| s.player_id().to_string()).unwrap_or_else(|| ctx.me.clone());
            let (url, payload) = crate::mcp::tools::players::build_virtual_msg("generator_infuse", &json!({ "struct_id": struct_id, "amount": ualpha.to_string() }), &who)?;
            sign_with(app, &sg, &url, payload, "ticket:infuse:generator").await?;
        }
        Op::Stake { guild, ualpha } => {
            let who = sg.as_ref().map(|s| s.player_id().to_string()).unwrap_or_else(|| ctx.me.clone());
            let gp = crate::mcp::guild_power::resolve_guild_power(client, guild).await?;
            let plan = crate::mcp::guild_treasury::plan(guild, &who, "stake", &json!({ "amount": ualpha }), &gp.reactor_validator)?;
            sign_with(app, &sg, plan.type_url, plan.payload, "ticket:feed:stake").await?;
        }
        Op::Rent { provider, mw, blocks, landing } => {
            only_you(&sg, "rent")?;
            let v = crate::mcp::energy_card::mcp_energy_rent_impl(app.clone(), provider.clone(), *mw, *blocks, landing.clone()).await?;
            ctx.rent = Some(v);
        }
        Op::RentConnect => {
            if ctx.rent.as_ref().and_then(|v| v.get("connected")).and_then(|c| c.as_bool()) != Some(true) {
                return Err(ctx.rent.as_ref().and_then(|v| v["note"].as_str()).unwrap_or("Allocation connection unconfirmed").into());
            }
        }
        Op::Approve { player, substation } => {
            let admin = admin_of(&sg)?;
            crate::mcp::guild_admin::execute_as(app, &admin, Some(ctx.guild.clone()), "approve", &json!({ "player": player, "substation": substation })).await?;
        }
        Op::SetRank { player, rank } => {
            let admin = admin_of(&sg)?;
            // Follow-up: a rank needs the member; wait for the approve to land (8 × 3 s).
            let g = ctx.guild.clone();
            let member = crate::mcp::energy_card::wait_for(|| {
                let (g, who) = (g.clone(), player.clone());
                async move {
                    client
                        .query_entity("player", &who)
                        .await
                        .ok()
                        .filter(|v| v.pointer("/Player/guildId").and_then(|x| x.as_str()) == Some(g.as_str()))
                }
            })
            .await;
            if member.is_none() {
                return Err(format!("{} was approved but is not a member yet", feed::name_of(player)));
            }
            crate::mcp::guild_admin::execute_as(app, &admin, Some(ctx.guild.clone()), "set_rank", &json!({ "player": player, "rank": rank })).await?;
        }
        Op::Send { from, to, amount, denom } => {
            // The transfer path signs as `from` (its own registry read);
            // `signer_for` named the same player or the step stops above.
            crate::mcp::tools::board_pages::mcp_transfer_execute_impl(app.clone(), from.clone(), to.clone(), denom.clone(), *amount as f64).await?;
        }
        Op::SendMany { from, to, denom } => {
            send_many(app, from, to, denom).await?;
        }
        Op::Kick { player } => {
            let admin = admin_of(&sg)?;
            crate::mcp::guild_admin::execute_as(app, &admin, Some(ctx.guild.clone()), "kick", &json!({ "player": player })).await?;
        }
        Op::GuildSend { guild, to, amount, denom } => {
            // Signed by who `signer_for("guild_send", guild)` named (held to the preview above).
            let payload = crate::mcp::send_guard::vault_send_payload(guild, to, denom, &amount.to_string()).map_err(|e| format!("refused: {e}"))?;
            sign_with(app, &sg, "/structs.structs.MsgVaultSend", payload, "ticket:guild_send").await?;
        }
        Op::Mint { guild, ualpha, tokens } => {
            // C2: the guild named in the message, signed by the held identity
            // that holds Mint and Treasury on it (never index 0 by default).
            let res = sg.clone().map(Resolution::Held).ok_or("no signer for the mint")?;
            let (_, payload) = crate::mcp::terminal::mint_plan(&res, guild, *ualpha, *tokens)?;
            sign_with(app, &sg, "/structs.structs.MsgGuildBankMint", payload, "ticket:mint").await?;
        }
        Op::Fund { from, guild, ualpha } => {
            // C3: the From purse pays; its holder signs.
            let who = sg.as_ref().map(|s| s.player_id().to_string()).unwrap_or_else(|| ctx.me.clone());
            let plan = crate::mcp::guild_treasury::plan(guild, &who, "fund", &json!({ "amount": ualpha, "from": from }), "-")?;
            sign_with(app, &sg, plan.type_url, plan.payload, "ticket:fund").await?;
        }
    }
    Ok(())
}

/// The guild-admin signer for a membership step (always resolved: these
/// ops name the guild).
fn admin_of(sg: &Option<signer::Signer>) -> Result<crate::mcp::founders::Signer, String> {
    sg.as_ref().map(|s| s.as_admin()).ok_or_else(|| "no signer for the guild".into())
}

/// The act's verb for progress and refusals.
fn verb_of(act: &str) -> &'static str {
    match act {
        "sell" => "Sell",
        "withdraw_offer" => "Withdraw",
        "rent" => "Rent",
        "infuse" => "Infuse",
        "feed" => "Feed",
        "approve" => "Approve",
        "send" => "Send",
        "revoke_allocation" => "Revoke",
        "guild_kick" => "Remove",
        "guild_send" => "Send",
        "mint" => "Mint",
        "fund" => "Fund",
        _ => "Act",
    }
}

/// Walk `steps`, signing each pending one. Returns how many are done, and
/// the stop's words when one failed.
async fn walk(app: &tauri::AppHandle, client: &CosmosClient, ctx: &mut Ctx, key: &str, act: &str, steps: &mut [Step]) -> Option<(String, &'static str)> {
    let total = steps.len();
    let verb = verb_of(act);
    for i in 0..total {
        if steps[i].done {
            continue;
        }
        let op = steps[i].op.clone();
        if let Err(e) = run_step(app, client, ctx, &op).await {
            let signed = steps.iter().filter(|s| s.done).count();
            return Some((format!("{e}"), steps[i].op.msg())).map(|(w, m)| {
                let words = if signed == 0 {
                    format!("{verb} not sent · {}", short(&w))
                } else {
                    format!("{verb} stopped at {m} · {signed} of {total} signed · {}", short(&w))
                };
                (words, m)
            });
        }
        steps[i].done = true;
        let signed = steps.iter().filter(|s| s.done).count();
        progress(app, key, act, verb, signed, total, op.msg());
    }
    None
}

fn short(e: &str) -> String {
    let t = e.trim().trim_start_matches("refused: ");
    let cut = t.find('\n').unwrap_or(t.len());
    t[..cut].trim().to_string()
}

/// Sign `act`: re-read, re-plan, walk the pending steps (each waits for the
/// object before it), then write the one feed line. `{ok, result?:{words,
/// block, signed_at_block}, refusal?:{words, code, stopped_at?}, steps,
/// line?}` — both blocks are the head at signing, not the inclusion height.
pub async fn sign(app: &tauri::AppHandle, act: &str, args: &Value) -> Result<Value, String> {
    let key = format!("{act}-{}", now_millis() as u64);
    let _sell = if matches!(act, "sell" | "withdraw_offer") { Some(SELL_LOCK.lock().await) } else { None };
    let pv_json = preview(act, args).await?;
    let built = tip();
    if let Some(r) = pv_json.get("refusal") {
        return Ok(json!({ "ok": false, "key": key, "refusal": r, "steps": pv_json["steps"], "built_at_block": built }));
    }
    if let Some(words) = signer_refusal(act, args, &pv_json) {
        return Ok(json!({ "ok": false, "key": key, "refusal": { "words": words, "code": "signer" }, "steps": pv_json["steps"], "built_at_block": built }));
    }
    let client = CosmosClient::new();
    let me = primary_id();
    let mut ctx = Ctx {
        me: me.clone(),
        guild: act_guild(args),
        expected: pv_json.get("signers").and_then(|v| v.as_object()).cloned().unwrap_or_default(),
        ..Default::default()
    };
    let mut steps: Vec<Step>;
    let guild = guild_id();
    // Re-plan from the same facts the sign walks.
    match act {
        "sell" => {
            let a = sell_args(args)?;
            let facts = sell_facts(&client, &me, &guild).await?;
            if let Some(p) = &facts.provider {
                ctx.provider = Some(p.id.clone());
                ctx.sub = Some(p.substation.clone());
            }
            if let Some(sub) = &facts.orphan_sub {
                ctx.sub = Some(sub.clone());
            }
            if let Some((id, _)) = &facts.orphan_alloc {
                ctx.alloc.insert(me.clone(), id.clone());
            }
            steps = sell_steps(&facts, a.mw, a.access, a.rate, a.blocks);
        }
        "withdraw_offer" => {
            let facts = sell_facts(&client, &me, &guild).await?;
            ctx.provider = facts.provider.as_ref().map(|p| p.id.clone());
            steps = match withdraw_steps(&facts, tip()) {
                Ok(s) => s,
                Err(why) => return Ok(json!({ "ok": false, "key": key, "refusal": { "words": format!("Withdraw not sent · {why}"), "code": "withdraw_refused" } })),
            };
        }
        _ => {
            steps = rebuild_steps(&pv_json, act, args).await?;
        }
    }
    let total = steps.len();
    if total == 0 {
        return Ok(json!({ "ok": true, "key": key, "result": { "words": "No change", "block": tip() }, "steps": [] }));
    }
    let stop = feed::as_quiet(walk(app, &client, &mut ctx, &key, act, &mut steps)).await;
    let block = tip();
    let steps_json: Vec<Value> = steps.iter().map(|s| json!({ "msg": s.op.msg(), "done": s.done })).collect();
    if let Some((words, at)) = stop {
        let mut line = FeedLine::new(feed::acting_actor(), words.clone());
        line.block = Some(block);
        line.severity = Some("notice".into());
        line.more = Some(json!({ "stopped_at": at, "act": act }));
        let line = if cfg!(test) { line } else { feed::push(line) };
        let resumable = act == "sell" && steps.iter().any(|s| s.done);
        return Ok(json!({
            "ok": false, "key": key, "steps": steps_json, "line": line,
            "refusal": { "words": words, "code": "stopped", "stopped_at": at, "resumable": resumable },
        }));
    }
    let (words, line) = result_line(act, args, &pv_json, &ctx, block);
    let line = if cfg!(test) { line } else { feed::push(line) };
    crate::mcp::needs_you::nudge();
    // `block` is the head when the last step was SIGNED: the signer returns
    // before inclusion (the live Send read 3894025, landed in 3894026), and
    // no inclusion height comes back from the steps. `signed_at_block` says
    // so; `block` stays for ticket.js, which reads `result.block`.
    Ok(json!({ "ok": true, "key": key, "result": { "words": words, "block": block, "signed_at_block": block }, "steps": steps_json, "line": line }))
}

/// Pure: why an act must not sign as previewed. Nobody you hold can sign a
/// step (`none_held`), or the Ticket showed one signer and the app would now
/// sign as another (`args.expect_signer`, the id the Ticket's Signs as row
/// named): `Approve not sent · signer changed since the preview · …`.
pub fn signer_refusal(act: &str, args: &Value, pv: &Value) -> Option<String> {
    let verb = verb_of(act);
    if let Some(words) = pv.pointer("/none_held/words").and_then(|w| w.as_str()) {
        return Some(format!("{verb} not sent · {words}"));
    }
    let want = s(args, &["expect_signer"]);
    if want.is_empty() {
        return None;
    }
    let now = pv.pointer("/signs_as/id").and_then(|v| v.as_str()).unwrap_or("");
    (now != want).then(|| {
        let who = pv.pointer("/signs_as/words").and_then(|w| w.as_str()).unwrap_or("nobody you hold");
        format!("{verb} not sent · signer changed since the preview · now {who}")
    })
}

/// The steps the preview planned, rebuilt as ops (acts whose plan is a
/// function of the args alone, re-read at sign).
async fn rebuild_steps(pv: &Value, act: &str, args: &Value) -> Result<Vec<Step>, String> {
    let me = primary_id();
    Ok(match act {
        "rent" => {
            let provider = s(args, &["provider", "provider_id"]);
            let mw = (f(args, &["watts"]).map(|w| w * 1000.0).or_else(|| f(args, &["capacity", "power_mw"])).unwrap_or(0.0)).round() as u64;
            let blocks = f(args, &["duration_blocks", "duration"]).unwrap_or(0.0).round() as u64;
            vec![todo(Op::Rent { provider, mw, blocks, landing: rent_landing_arg(args) }), todo(Op::RentConnect)]
        }
        "infuse" => {
            let generator = s(args, &["generator", "struct_id"]);
            let ualpha = f(args, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(args, &["amount_ualpha", "ualpha"])).unwrap_or(0.0).round() as u64;
            if !generator.is_empty() {
                vec![todo(Op::GeneratorInfuse { struct_id: generator, ualpha })]
            } else {
                let player = other_player(args).unwrap_or_else(|| me.clone());
                let reactor = pv.pointer("/reactor/id").and_then(|r| r.as_str()).unwrap_or("").to_string();
                vec![todo(Op::Infuse { address: address_of(&player).unwrap_or_default(), reactor, ualpha })]
            }
        }
        "feed" => {
            let target = s(args, &["substation", "substation_id"]);
            let client = CosmosClient::new();
            let rows = client.infra_list_live("allocation", "Allocation").await.unwrap_or_default();
            let (reactor, commission) = reactor_of(&client, args).await;
            let mut sources = Vec::new();
            for row in args.get("sources").and_then(|v| v.as_array()).cloned().unwrap_or_default() {
                let from = s(&row, &["from"]);
                let kind = source_kind(&from).ok_or_else(|| format!("'{from}' is not a player, substation or guild"))?;
                let mw = (f(&row, &["kw"]).map(|k| k * MW_PER_KW).or_else(|| f(&row, &["mw"])).unwrap_or(0.0)).round() as u64;
                let existing = find_alloc(&rows, &client, &me, &from, &target).await;
                let stake = if kind == SourceKind::Guild { alpha_for(mw as f64, commission) } else { 0 };
                let mw = if kind == SourceKind::Guild { crate::mcp::tools::infusions::capacity_gain_mw(stake as f64, commission) as u64 } else { mw };
                sources.push(FeedSource { from, kind, mw, existing, stake_ualpha: stake });
            }
            let births = match args.get("births").filter(|b| b.is_object()) {
                Some(b) => {
                    let player = Some(s(b, &["player"])).filter(|p| !p.is_empty()).unwrap_or_else(|| me.clone());
                    let ualpha = f(b, &["alpha"]).map(|a| a * UALPHA).or_else(|| f(b, &["amount_ualpha"])).unwrap_or(0.0).round() as u64;
                    let mw = crate::mcp::tools::infusions::capacity_gain_mw(ualpha as f64, commission) as u64;
                    let existing = find_alloc(&rows, &client, &me, &player, &target).await;
                    Some(FeedBirths { address: address_of(&player).unwrap_or_default(), player, reactor, ualpha, mw, existing })
                }
                None => None,
            };
            feed_steps(&target, &sources, births.as_ref())
        }
        "approve" => {
            let players: Vec<String> = args
                .get("requests")
                .or_else(|| args.get("player_ids"))
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default();
            approve_steps(&players, &s(args, &["substation", "substation_id"]), rank_arg(args)?)
        }
        "send" => {
            let from = other_player(&json!({ "player": s(args, &["from"]) }));
            let (denom, rows) = send_rows(args);
            send_steps(from.as_deref(), &rows, &denom)
        }
        "revoke_allocation" => preview_revoke(args).steps,
        "guild_kick" => preview_kick(args).steps,
        "guild_send" => {
            let (denom, rows) = send_rows(args);
            guild_send_steps(&guild_arg(args), &rows, &denom)
        }
        "mint" => {
            let (guild, ualpha, tokens) = mint_args(args);
            mint_steps(&guild, ualpha, tokens)
        }
        "fund" => {
            let a = fund_args(args, &me)?;
            fund_steps(&a.from, &a.guild, a.ualpha, a.stake)
        }
        other => return Err(format!("'{other}' is not a Ticket act")),
    })
}

/// The result's words (`Offering 1KW · open market · 1g/kW·block`) and
/// its feed line (the same words, lower-cased verb, after the actor).
fn result_line(act: &str, args: &Value, pv: &Value, ctx: &Ctx, block: u64) -> (String, FeedLine) {
    let me = ctx.me.clone();
    let plan = pv.pointer("/plan/label").and_then(|p| p.as_str()).unwrap_or("").to_string();
    let after_verb = |p: &str| p.split_once(' ').map(|(_, r)| r.to_string()).unwrap_or_default();
    let mut subject: Option<Ref> = None;
    let mut refs: Vec<Ref> = Vec::new();
    let mut inverse: Option<Inverse> = None;
    let mut more: Option<Value> = None;
    let (result, words) = match act {
        "sell" => {
            let rest = after_verb(&plan);
            subject = ctx.provider.as_ref().map(|p| Ref::new("provider", p, None));
            inverse = Some(Inverse { label: "Undo (Withdraw)".into(), act: "withdraw_offer".into(), args: json!({ "player": me }), charge: None, until_block: None });
            (format!("Offering {rest}"), format!("offered {rest}"))
        }
        "withdraw_offer" => {
            let rest = plan.trim_start_matches("Withdraw offer").trim_start_matches(" · ").to_string();
            subject = ctx.provider.as_ref().map(|p| Ref::new("provider", p, None));
            (format!("Withdrew offer · {rest}"), format!("withdrew offer · {rest}"))
        }
        "rent" => {
            // Follow-up: the end as a clock time (`600 blocks to 08:13`), at the app's seconds per block.
            let blocks = f(args, &["duration_blocks", "duration"]).unwrap_or(0.0).round() as u64;
            let ends_ms = now_millis() + blocks as f64 * crate::chain_clock::block_secs() * 1000.0;
            let rest = rent_until(&after_verb(&plan), blocks, &local_hhmm(ends_ms));
            let into = pv.pointer("/effect").and_then(|e| e.as_array()).and_then(|a| a.iter().find(|r| r["label"] == "Lands on")).and_then(|r| r["value"].as_str()).and_then(|v| v.split(" · ").next()).unwrap_or("").to_string();
            let tail = if into.is_empty() { String::new() } else { format!(" · into {into}") };
            subject = Some(Ref::new("provider", &s(args, &["provider", "provider_id"]), None));
            (format!("Rented {rest}{tail}"), format!("rented {rest}{tail}"))
        }
        "infuse" => {
            let rest = after_verb(&plan).replace(" → ", " · ");
            (format!("Infused {rest}"), format!("infused {rest}"))
        }
        "feed" => {
            let target = s(args, &["substation", "substation_id"]);
            let words = pv.get("result_words").and_then(|w| w.as_str()).map(String::from).unwrap_or_else(|| after_verb(&plan));
            subject = Some(Ref::new("substation", &target, None));
            let ids: Vec<String> = ctx.alloc.values().cloned().collect();
            if !ids.is_empty() {
                more = Some(json!({ "hold_inverse": { "label": "Revoke allocation", "act": "revoke_allocation", "args": { "allocation_ids": ids } } }));
            }
            (format!("Fed {words}"), format!("fed {words}"))
        }
        "approve" => {
            let rest = after_verb(&plan).replacen(" · ", " on ", 1);
            let players: Vec<String> = args.get("requests").or_else(|| args.get("player_ids")).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            refs = players.iter().map(|p| Ref::new("player", p, Some(feed::name_of(p)))).collect();
            let sub = s(args, &["substation", "substation_id"]);
            if !sub.is_empty() {
                subject = Some(Ref::new("substation", &sub, None));
            }
            more = Some(json!({ "hold_inverses": players.iter().map(|p| json!({ "label": format!("Remove from guild · {}", feed::name_of(p)), "act": "guild_kick", "args": { "player": p } })).collect::<Vec<_>>() }));
            (format!("Approved {rest}"), format!("approved {rest}"))
        }
        "send" => {
            let rest = after_verb(&plan).replacen(" · ", " to ", 1);
            refs = args.get("to").and_then(|v| v.as_array()).map(|a| a.iter().map(|r| s(r, &["player", "to"])).filter(|p| !p.is_empty()).map(|p| Ref::new("player", &p, Some(feed::name_of(&p)))).collect()).unwrap_or_default();
            (format!("Sent {rest}"), format!("sent {rest}"))
        }
        "revoke_allocation" => ("Revoked allocation".into(), "revoked allocation".into()),
        "guild_send" => {
            let rest = after_verb(&plan).replacen(" · ", " to ", 1);
            refs = args.get("to").and_then(|v| v.as_array()).map(|a| a.iter().map(|r| s(r, &["player", "to"])).filter(|p| !p.is_empty()).map(|p| Ref::new("player", &p, Some(feed::name_of(&p)))).collect()).unwrap_or_default();
            let g = guild_arg(args);
            subject = Some(Ref::new("guild", &g, crate::guild_directory::guild_name(&g)));
            (format!("Sent {rest}"), format!("sent {rest}"))
        }
        "guild_kick" => {
            let p = s(args, &["player"]);
            refs = vec![Ref::new("player", &p, Some(feed::name_of(&p)))];
            (format!("Removed {} from guild", feed::name_of(&p)), format!("removed {} from guild", feed::name_of(&p)))
        }
        "mint" | "fund" => {
            // `Minted 20 Ashfall tokens · 20g from the treasury` ·
            // `Funded Tidewright 100g · from your vault`.
            let rest = after_verb(&plan);
            subject = Some(Ref::new("guild", &s(args, &["guild", "guild_id"]), None));
            let done = if act == "mint" { "Minted" } else { "Funded" };
            (format!("{done} {rest}"), format!("{} {rest}", done.to_lowercase()))
        }
        _ => (plan.clone(), plan.to_lowercase()),
    };
    let mut line = FeedLine::new(feed::acting_actor(), words);
    line.block = Some(block);
    line.subject = subject;
    line.refs = refs;
    line.inverse = inverse;
    line.more = more;
    (result, line)
}

// ── Commands ─────────────────────────────────────────────────────────────────

/// Sign a Ticket act: `{act, args}` as `mcp_ticket_preview` took them.
/// Progress arrives as `ticket-progress` (`Sell · 2 of 4 signed · block N`).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_ticket_sign(app: tauri::AppHandle, window: tauri::WebviewWindow, act: String, args: Option<Value>) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    let act = act.trim().to_string();
    // Phase 5 (P5-R): Raid, bulk Raid, Posture, Call off sign in `war`.
    if crate::mcp::war::handles(&act) {
        let args = args.unwrap_or(Value::Null);
        let label = window.label().to_string();
        return feed::as_window(&label, crate::mcp::war::sign(&app, &act, &args)).await;
    }
    if !handles(&act) {
        return Err(format!("'{act}' signs through its own command (one of: {})", ACTS.join(", ")));
    }
    let args = args.unwrap_or(Value::Null);
    let label = window.label().to_string();
    feed::as_window(&label, sign(&app, &act, &args)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sale entered in days lasts those days. At a fixed 5.28 s a block, one
    /// day was signed as 16,364 blocks: seven hours once the chain sped up.
    #[test]
    fn a_sale_of_a_day_lasts_a_day() {
        for days in [1.0, 7.0, 30.0] {
            let blocks = sell_args(&json!({ "kw": 5, "rate": 1, "days": days, "access": "open" })).unwrap().blocks as f64;
            assert!((blocks * crate::chain_clock::block_secs() / 86_400.0 - days).abs() < 0.001, "{days} days is {blocks} blocks");
            let (_, _, least, most) = crate::mcp::energy_card::provider_terms(5e9, days);
            assert!((most as f64 * crate::chain_clock::block_secs() / 86_400.0 - days).abs() < 0.001 && least <= most);
        }
        assert!(sell_args(&json!({ "kw": 5, "rate": 1, "days": 1 , "access": "open" })).unwrap().blocks > 40_000, "the pace on record is about 1.5 s");
        assert_eq!(sell_args(&json!({ "kw": 5, "rate": 1, "duration_blocks": 600, "access": "open" })).unwrap().blocks, 600, "blocks asked for are blocks signed");
    }

    fn kinds(steps: &[Step]) -> Vec<(&'static str, bool)> {
        steps.iter().map(|s| (s.op.msg(), s.done)).collect()
    }

    fn fresh() -> SellFacts {
        SellFacts { pid: "1-195".into(), guild: "0-1".into(), ..Default::default() }
    }

    #[test]
    fn an_open_sale_signs_allocate_substation_provider() {
        let st = sell_steps(&fresh(), 1_000_000, Access::Open, 1, 16_302);
        assert_eq!(signs_words(&st), "allocate 1 · substation 1 · provider 1 · 3 signatures");
        match &st[2].op {
            Op::ProviderCreate { access, rate, cap_min, .. } => {
                assert_eq!(*access, Access::Open);
                assert_eq!(access.wire(), "openMarket");
                assert_eq!((*rate, *cap_min), (1, 1_000_000));
            }
            o => panic!("{o:?}"),
        }
        let pv = Preview { steps: st, sequential: true, ..Default::default() }.to_json("sell", 2_591_348);
        assert_eq!(pv["signs_words"], "allocate 1 · substation 1 · provider 1 · 3 signatures · 3 blocks");
        assert_eq!(pv["blocks"], 3);
        assert_eq!(pv["signs"], json!([{ "msg": "allocate", "count": 1 }, { "msg": "substation", "count": 1 }, { "msg": "provider", "count": 1 }]));
    }

    #[test]
    fn a_guild_sale_adds_guild_access_at_any_rank() {
        let st = sell_steps(&fresh(), 1_000_000, Access::Guild, 1, 16_302);
        assert_eq!(signs_words(&st), "allocate 1 · substation 1 · provider 1 · guild access 1 · 4 signatures");
        assert!(matches!(&st[2].op, Op::ProviderCreate { access: Access::Guild, .. }));
        assert_eq!(Access::Guild.wire(), "guildMarket");
        let p = guild_access_payload("10-77", "0-1");
        assert_eq!(p["rank"], "18446744073709551615");
        assert_eq!(p["rank"].as_str().unwrap().parse::<u64>().unwrap(), u64::MAX);
        assert_eq!(p["permission"], "262144", "provider-open is bit 18");
        assert_eq!(p["objectId"], "10-77");
        assert_eq!(p["guildId"], "0-1");
        // A grant at the default entry rank (101) does not reach every member.
        assert!(!rank_granted(&[(262_144, 101)]));
        assert!(rank_granted(&[(262_144 | 512, u64::MAX)]));
        assert!(!rank_granted(&[(512, u64::MAX)]));
    }

    #[test]
    fn a_half_built_pipeline_resumes_from_its_missing_step() {
        // Allocation signed, substation never appeared: resume at substation.
        let mut f = fresh();
        f.orphan_alloc = Some(("6-900".into(), 1_000_000));
        let st = sell_steps(&f, 1_000_000, Access::Guild, 1, 16_302);
        assert_eq!(kinds(&st), vec![("allocate", true), ("substation", false), ("provider", false), ("guild access", false)]);
        assert_eq!(signs_words(&st), "substation 1 · provider 1 · guild access 1 · 3 signatures");
        // Substation made, provider missing.
        let mut f = fresh();
        f.orphan_sub = Some("4-90".into());
        let st = sell_steps(&f, 1_000_000, Access::Open, 1, 16_302);
        assert_eq!(kinds(&st), vec![("allocate", true), ("substation", true), ("provider", false)]);
        // Provider made, the guild grant never landed: only the grant is left.
        let mut f = fresh();
        f.provider = Some(ProviderFact { id: "10-77".into(), substation: "4-90".into(), access: Some(Access::Guild), rank_granted: false });
        f.feeding = Some(("6-900".into(), 1_000_000));
        let st = sell_steps(&f, 0, Access::Guild, 1, 16_302);
        assert_eq!(signs_words(&st), "guild access 1 · 1 signature");
        // An allocation left at another power is adopted at this sale's.
        let mut f = fresh();
        f.orphan_alloc = Some(("6-900".into(), 2_000_000));
        let st = sell_steps(&f, 1_000_000, Access::Open, 1, 16_302);
        assert_eq!(st[0].op, Op::AllocUpdate { source: "1-195".into(), id: "6-900".into(), mw: 1_000_000 });
        assert!(!st[0].done);
    }

    #[test]
    fn a_later_sale_grows_the_allocation_and_a_changed_access_adds_access() {
        let mut f = fresh();
        f.provider = Some(ProviderFact { id: "10-77".into(), substation: "4-90".into(), access: Some(Access::Open), rank_granted: false });
        f.feeding = Some(("6-900".into(), 1_000_000));
        let st = sell_steps(&f, 1_000_000, Access::Open, 1, 16_302);
        assert_eq!(signs_words(&st), "allocate 1 · 1 signature");
        assert_eq!(st[0].op, Op::AllocUpdate { source: "1-195".into(), id: "6-900".into(), mw: 2_000_000 });
        let st = sell_steps(&f, 1_000_000, Access::Guild, 1, 16_302);
        assert_eq!(signs_words(&st), "allocate 1 · access 1 · guild access 1 · 3 signatures");
        // After a Withdraw the provider stays; the next sale makes and connects.
        f.feeding = None;
        let st = sell_steps(&f, 1_000_000, Access::Open, 1, 16_302);
        assert_eq!(signs_words(&st), "allocate 1 · connect 1 · 2 signatures");
        assert_eq!(st[1].op, Op::AllocConnect { source: "1-195".into(), dest: Some("4-90".into()) });
    }

    #[test]
    fn withdraw_deletes_the_allocation_only_while_nobody_rents() {
        let mut f = fresh();
        assert_eq!(withdraw_steps(&f, 100).unwrap_err(), "nothing on offer");
        f.provider = Some(ProviderFact { id: "10-77".into(), substation: "4-90".into(), access: Some(Access::Open), rank_granted: false });
        f.feeding = Some(("6-900".into(), 1_000_000));
        let st = withdraw_steps(&f, 100).unwrap();
        assert_eq!(signs_words(&st), "allocation delete 1 · 1 signature");
        assert_eq!(st[0].op, Op::AllocDelete { id: "6-900".into() });
        f.agreements_error = Some("Agreements unavailable".into());
        assert_eq!(withdraw_steps(&f, 100).unwrap_err(), "Agreements unavailable");
        f.agreements_error = None;
        f.agreements = vec![("11-82".into(), 2_591_949)];
        assert_eq!(withdraw_steps(&f, 2_591_349).unwrap_err(), "rented by 1 buyer · until block 2,591,949");
        assert!(withdraw_steps(&f, 2_591_950).is_ok(), "an ended agreement no longer holds it");
    }

    #[test]
    fn feed_orders_infuse_first_then_allocate_connect_per_source() {
        let dock = FeedSource { from: "4-9".into(), kind: SourceKind::Substation, mw: 8_000_000, existing: None, stake_ualpha: 0 };
        let births = FeedBirths { player: "1-195".into(), address: "structs1v".into(), reactor: "3-14".into(), ualpha: 86_000_000, mw: 82_560_000, existing: None };
        let st = feed_steps("4-7", &[dock.clone()], Some(&births));
        assert_eq!(signs_words(&st), "infuse 1 · allocate 2 · connect 2 · 5 signatures");
        assert_eq!(
            st.iter().map(|s| s.op.clone()).collect::<Vec<_>>(),
            vec![
                Op::Infuse { address: "structs1v".into(), reactor: "3-14".into(), ualpha: 86_000_000 },
                Op::AllocCreate { source: "4-9".into(), mw: 8_000_000 },
                Op::AllocConnect { source: "4-9".into(), dest: Some("4-7".into()) },
                Op::AllocCreate { source: "1-195".into(), mw: 82_560_000 },
                Op::AllocConnect { source: "1-195".into(), dest: Some("4-7".into()) },
            ]
        );
        // Dark only: one pair.
        let st = feed_steps("4-7", &[dock.clone()], None);
        assert_eq!(signs_words(&st), "allocate 1 · connect 1 · 2 signatures");
        // A source already feeding the target grows its allocation: no connect.
        let grown = FeedSource { existing: Some(("6-50".into(), 2_000_000)), ..dock };
        let st = feed_steps("4-7", &[grown], None);
        assert_eq!(st, vec![todo(Op::AllocUpdate { source: "4-9".into(), id: "6-50".into(), mw: 10_000_000 })]);
        // The treasury stakes before it allocates.
        let t = FeedSource { from: "0-1".into(), kind: SourceKind::Guild, mw: 8_640_000, existing: None, stake_ualpha: 9_000_000 };
        assert_eq!(signs_words(&feed_steps("4-7", &[t], None)), "infuse 1 · allocate 1 · connect 1 · 3 signatures");
    }

    #[test]
    fn feed_sizing_matches_the_north_ring_fixture() {
        // North Ring now: 40 kW in, 24 connections, cap 2.5 kW → share 1.5.
        let nr = SubFacts { id: "4-7".into(), name: "North Ring".into(), capacity: 40e6, load: 0.0, connections: 24, cap: 2.5e6, needs: vec![("1-208".into(), 1.8e6), ("1-195".into(), 1.5e6)] };
        assert_eq!(nr.share(), 1.5e6);
        assert_eq!(nr.dark().len(), 1);
        assert_eq!(nr.need_share(), 1.8e6);
        let dark = dark_mw(&nr, 1.8e6);
        assert_eq!(dark, 8e6, "0.3 × 24 ÷ 0.9 = 8 kW");
        let births = births_mw(&nr, 40e6 + dark, 41, 1.8e6);
        assert_eq!(births, 82e6, "1.8 × 65 ÷ 0.9 − 48 = 82 kW");
        let a = alpha_for(births, 0.04);
        assert_eq!(a, 86_000_000, "⌈82 ÷ 0.96⌉ = 86 α");
        assert_eq!(crate::mcp::tools::infusions::capacity_gain_mw(a as f64, 0.04), 82_560_000.0);
        let fed = 8e6 + 82.56e6;
        assert_eq!(nr.share_with(fed, 0.0, 0), 2.5e6, "lifted to the cap");
        assert_eq!(room_after(&nr, fed, 1.8e6), 41, "⌊117.5 ÷ 1.8⌋ − 24 = 41");
        assert_eq!(room_after(&nr, 0.0, 1.8e6), -4);
        // Dockside sends 8 kW and keeps 2.0 kW for its 14.
        let dock = SubFacts { id: "4-9".into(), capacity: 40e6, connections: 14, cap: 2.5e6, ..Default::default() };
        assert_eq!(dock.share(), 2.5e6);
        assert!((dock.share_with(0.0, 8e6, 0) - 2.0e6).abs() < 1.0);
        // The treasury's dark line: ⌈8 ÷ 0.96⌉ = 9 α.
        assert_eq!(alpha_for(8e6, 0.04), 9_000_000);
    }

    #[test]
    fn feed_plan_and_result_read_as_the_tickets_draw_them() {
        let dark = vec![(8e6, "Dockside".to_string(), false)];
        let (plan, result) = feed_words("North Ring", "North Ring · 4-7", 8e6, &dark, None);
        assert_eq!(plan, "Feed North Ring +8KW · from Dockside");
        assert_eq!(result, "North Ring · 4-7 +8KW · from Dockside");
        let (plan, result) = feed_words("North Ring", "North Ring · 4-7", 90.56e6, &dark, Some((86e6, "you".into())));
        assert_eq!(plan, "Feed North Ring +90.56KW · 8KW Dockside · 86g from you");
        assert_eq!(result, "North Ring · 4-7 +90.56KW · 8KW from Dockside · infused 86g from you");
        // A rental's slice reads to two places (§8c Rent branch), one unit
        // for the pair, written once.
        assert_eq!(kw_pair(1.5e6, 1.5e6 + 0.9e6 / 24.0), ("1.5".to_string(), "1.54KW".to_string()));
        assert_eq!(kw_pair(1.5e6, 1.8e6), ("1.5".to_string(), "1.8KW".to_string()));
        // The live Feed ticket: a 16.33MW share rising to 40.77MW.
        assert_eq!(kw_arrow(16_330_800_000.0, 40_767_000_000.0), "16.33 → 40.77MW");
    }

    #[test]
    fn an_unsized_feed_proposes_the_first_source_that_carries_it() {
        let opts = vec![
            json!({ "from": "4-9", "carries": true }),
            json!({ "from": "4-12", "carries": false }),
            json!({ "from": "0-1", "right": "treasury" }),
        ];
        let p = proposal(&opts, 8e6, "1-195", Some(86_000_000));
        assert_eq!(p["sources"], json!([{ "from": "4-9", "kw": 8.0 }]));
        assert_eq!(p["births"], json!({ "player": "1-195", "alpha": 86.0 }));
        let p = proposal(&opts[1..], 8e6, "1-195", None);
        assert_eq!(p["sources"][0]["from"], "0-1", "nobody carries it: the treasury");
        assert!(p.get("births").is_none());
        assert_eq!(proposal(&[], 8e6, "1-195", None)["sources"][0]["from"], "1-195", "else you");
        assert_eq!(proposal(&opts, 0.0, "1-195", None)["sources"], json!([]));
    }

    #[test]
    fn a_generator_infusion_adds_fuel_times_its_rate() {
        // Follow-up: 1.5 α into a rate-2 generator (Field Generator, 2 kW per α) is +3 kW.
        assert_eq!(generator_gain_mw(1_500_000, 2), 3_000_000.0);
        assert_eq!(generator_gain_mw(0, 2), 0.0);
    }

    #[test]
    fn a_rent_result_says_when_it_ends() {
        // Follow-up: the UI no longer computes `to 08:13`.
        assert_eq!(rent_until("1KW · Ridgeline · 10-4 · 600 blocks · 600g", 600, "08:13"), "1KW · Ridgeline · 10-4 · 600 blocks to 08:13 · 600g");
        assert_eq!(rent_until("1KW · 1,200 blocks · 1,200g", 1200, "09:00"), "1KW · 1,200 blocks to 09:00 · 1,200g");
        assert_eq!(rent_until("1KW · 600 blocks", 600, ""), "1KW · 600 blocks");
    }

    fn founder_res() -> Resolution {
        use crate::mcp::signer::{pick, need_of, Held, Kind, OwnerChain};
        let held = vec![
            Held { index: 0, player_id: "1-195".into(), address: "structs1vesk".into(), name: "Vesk".into(), label: String::new(), kind: Kind::Primary },
            Held { index: 3015, player_id: "1-5124".into(), address: "structs1ash".into(), name: "Ashfall Ops".into(), label: "ashfall".into(), kind: Kind::Founder },
        ];
        let chain = OwnerChain { object: "0-18".into(), owner: "1-5124".into(), guild: Some("0-18".into()), guild_owner: Some("1-5124".into()) };
        pick(&need_of("approve"), &chain, &held, &[])
    }

    #[test]
    fn approve_plans_sign_as_the_founder() {
        let steps = approve_steps(&["1-3402".into()], "", Some(5));
        // Every membership step names the act's guild: the founder answers for 0-18.
        let keys: Vec<String> = steps.iter().map(|st| st.op.signs_for("1-195", "0-18").map(|(v, o)| signer_key(v, &o)).unwrap()).collect();
        assert_eq!(keys, vec!["approve@0-18", "set_rank@0-18"]);
        let r = founder_res();
        let pv = Preview {
            plan: "Approve Wren · Ashfall Yard".into(),
            steps: steps[..1].to_vec(),
            signers: vec![Some((keys[0].clone(), r.clone()))],
            ..Default::default()
        };
        let j = pv.to_json("approve", 2_591_340);
        assert_eq!(j["signs_as"]["words"], "Ashfall Ops · 1-5124 · your founder account · Admit");
        assert_eq!((j["signs_as"]["id"].as_str(), j["signs_as"]["kind"].as_str(), j["signs_as"]["right"].as_str()), (Some("1-5124"), Some("founder"), Some("Admit")));
        assert_eq!(j["steps"][0]["signs_as"]["index"], 3015);
        assert!(j.get("none_held").is_none());
        // The sign path holds every step to the preview's signer, and signs
        // the guild-admin path with the founder's key and label.
        let expected = j["signers"].as_object().cloned().unwrap();
        let used = held_to_preview(&expected, "approve@0-18", &steps[0].op, &r).unwrap().unwrap();
        let admin = admin_of(&Some(used)).unwrap();
        assert_eq!((admin.index, admin.player_id.as_str(), admin.label.as_str()), (3015, "1-5124", "ashfall"));
        assert!(signer_refusal("approve", &json!({ "expect_signer": "1-5124" }), &j).is_none());
    }

    #[test]
    fn a_signer_that_changed_or_is_missing_stops_the_act() {
        let r = founder_res();
        let pv = Preview { steps: approve_steps(&["1-3402".into()], "", None), signers: vec![Some(("approve@0-18".into(), r))], ..Default::default() };
        let j = pv.to_json("approve", 1);
        // The Ticket showed Vesk; the app would now sign as the founder.
        let w = signer_refusal("approve", &json!({ "expect_signer": "1-195" }), &j).unwrap();
        assert!(w.starts_with("Approve not sent · signer changed since the preview"), "{w}");
        // A step resolved to someone else at sign time is refused by name.
        let primary = Resolution::Held(crate::mcp::signer::Signer {
            held: crate::mcp::signer::Held { index: 0, player_id: "1-195".into(), address: "a".into(), name: "Vesk".into(), label: String::new(), kind: crate::mcp::signer::Kind::Primary },
            via: crate::mcp::signer::Via::Owner,
            right: None,
            vault: false,
        });
        let expected = j["signers"].as_object().cloned().unwrap();
        let op = Op::Approve { player: "1-3402".into(), substation: String::new() };
        assert!(held_to_preview(&expected, "approve@0-18", &op, &primary).unwrap_err().contains("signer changed"));
        assert!(held_to_preview(&expected, "kick@0-18", &op, &primary).unwrap_err().contains("not in the preview"));
        // A path that signs only as you refuses a founder by name.
        let f = founder_res().signer().cloned();
        assert!(only_you(&f, "rent").unwrap_err().contains("Ashfall Ops"));
        assert!(only_you(&None, "rent").is_ok());
    }

    #[test]
    fn nobody_held_draws_dim_and_never_signs() {
        // C5: the Dockside leg needs Source allocation on 4-9, held by nobody of yours.
        let none = Resolution::NoneHeld { object: "4-9".into(), who_can: "1-1".into(), right: "Source allocation" };
        let steps = feed_steps(
            "4-7",
            &[FeedSource { from: "4-9".into(), kind: SourceKind::Substation, mw: 8_000_000, existing: None, stake_ualpha: 0 }],
            None,
        );
        let signers = steps.iter().map(|st| st.op.signs_for("1-195", "0-1").map(|(v, o)| (signer_key(v, &o), none.clone()))).collect();
        let pv = Preview { plan: "Feed North Ring".into(), steps, signers, ..Default::default() };
        let j = pv.to_json("feed", 1);
        assert_eq!(j["none_held"]["who_can"], "1-1");
        assert_eq!(j["none_held"]["right"], "Source allocation");
        assert!(j.get("signs_as").is_none());
        let w = signer_refusal("feed", &json!({}), &j).unwrap();
        assert!(w.starts_with("Feed not sent · needs "), "{w}");
        assert!(w.ends_with("(Source allocation on 4-9)"), "{w}");
        let op = Op::AllocCreate { source: "4-9".into(), mw: 1 };
        assert!(held_to_preview(&Map::new(), "allocate@4-9", &op, &none).is_err(), "never signed, preview or not");
    }

    #[test]
    fn two_signers_are_both_named() {
        let f = founder_res();
        let p = Resolution::Held(crate::mcp::signer::Signer {
            held: crate::mcp::signer::Held { index: 0, player_id: "1-195".into(), address: "a".into(), name: "Vesk".into(), label: String::new(), kind: crate::mcp::signer::Kind::Primary },
            via: crate::mcp::signer::Via::Owner,
            right: None,
            vault: true,
        });
        let steps = vec![todo(Op::Infuse { address: "a".into(), reactor: "3-1".into(), ualpha: 1 }), todo(Op::Stake { guild: "0-18".into(), ualpha: 1 })];
        let pv = Preview { steps, signers: vec![Some(("infuse@1-195".into(), p)), Some(("stake@0-18".into(), f))], ..Default::default() };
        let j = pv.to_json("feed", 1);
        let words: Vec<&str> = j["signs_as_list"].as_array().unwrap().iter().map(|v| v["words"].as_str().unwrap()).collect();
        assert_eq!(words, vec!["Vesk · 1-195 · your vault", "Ashfall Ops · 1-5124 · your founder account · Admit"]);
        assert_eq!(j["signs_as"]["id"], "1-195");
    }

    #[test]
    fn every_op_names_whose_key_signs_it() {
        let me = "1-195";
        let k = |op: Op| op.signs_for(me, "0-1").map(|(v, o)| signer_key(v, &o));
        assert_eq!(k(Op::AllocCreate { source: "0-18".into(), mw: 1 }).as_deref(), Some("allocate@0-18"));
        assert_eq!(k(Op::SubstationCreate).as_deref(), Some("sell@1-195"));
        assert_eq!(k(Op::Stake { guild: "0-18".into(), ualpha: 1 }).as_deref(), Some("stake@0-18"));
        assert_eq!(k(Op::GeneratorInfuse { struct_id: "5-12".into(), ualpha: 1 }).as_deref(), Some("infuse@5-12"));
        assert_eq!(k(Op::Kick { player: "1-9".into() }).as_deref(), Some("kick@0-1"));
        assert_eq!(k(Op::Send { from: None, to: "1-9".into(), amount: 1, denom: "ualpha".into() }).as_deref(), Some("send@1-195"));
        assert_eq!(k(Op::Send { from: Some("primary".into()), to: "1-9".into(), amount: 1, denom: "ualpha".into() }).as_deref(), Some("send@1-195"));
        assert_eq!(k(Op::RentConnect), None);
        assert_eq!(k(Op::Infuse { address: "structs1nobody".into(), reactor: "3-1".into(), ualpha: 1 }), None, "an address nobody holds names nobody");
    }

    #[test]
    fn approve_is_one_message_per_member_carrying_the_substation() {
        let st = approve_steps(&["1-3402".into(), "1-3419".into(), "1-3402".into()], "4-9", None);
        assert_eq!(signs_words(&st), "approve 2 · 2 signatures");
        assert_eq!(st[1].op, Op::Approve { player: "1-3419".into(), substation: "4-9".into() });
        assert_eq!(signs_words(&approve_steps(&["1-3402".into()], "4-9", None)), "approve 1 · 1 signature");
        // Follow-up: a rank signs after every approve, one a member.
        let ranked = approve_steps(&["1-3402".into(), "1-3419".into()], "4-9", Some(5));
        assert_eq!(signs_words(&ranked), "approve 2 · rank 2 · 4 signatures");
        assert_eq!(ranked[3].op, Op::SetRank { player: "1-3419".into(), rank: 5 });
        assert_eq!(rank_arg(&json!({ "rank": 5 })), Ok(Some(5)));
        assert_eq!(rank_arg(&json!({})), Ok(None));
        assert!(rank_arg(&json!({ "rank": 0 })).is_err());
    }

    #[test]
    fn send_many_is_one_step_and_one_signature() {
        let rows = vec![("1-529".into(), 24_000_000), ("1-874".into(), 12_000_000), ("1-640".into(), 6_000_000), ("1-9".into(), 0)];
        let st = send_steps(None, &rows, "ualpha");
        assert_eq!(st.len(), 1, "one transaction carries every recipient");
        assert_eq!(signs_words(&st), "send to 3 · 1 signature");
        assert_eq!(signs(&st), vec![("send", 1)]);
        assert_eq!(
            st[0].op,
            Op::SendMany { from: None, to: vec![("1-529".into(), 24_000_000), ("1-874".into(), 12_000_000), ("1-640".into(), 6_000_000)], denom: "ualpha".into() }
        );
        let pv = Preview { plan: "Send 42g · Quell, Ilse, Pike".into(), key: "cmd-enter", steps: st, ..Default::default() }.to_json("send", 9);
        assert_eq!(pv["signatures"], 1);
        assert_eq!(pv["signs_words"], "send to 3 · 1 signature");
        assert_eq!(pv["steps"].as_array().unwrap().len(), 1);
        assert_eq!(names_words(&["Quell".into(), "Ilse".into(), "Pike".into()]), "Quell, Ilse, Pike");
        assert_eq!(names_words(&["A".into(), "B".into(), "C".into(), "D".into(), "E".into()]), "A, B + 3");
    }

    /// More recipients than one transaction carries: refused before any read.
    #[tokio::test]
    async fn send_to_more_than_the_chain_carries_is_refused_up_front() {
        let to: Vec<Value> = (0..=SEND_MAX_TO).map(|i| json!({ "player": format!("1-{}", 9000 + i), "alpha": 1 })).collect();
        let pv = preview_send(&json!({ "to": to })).await.unwrap();
        let (words, code) = pv.refusal.clone().unwrap();
        assert_eq!(code, "too_many");
        assert_eq!(words, format!("Send not sent · {} players, {SEND_MAX_TO} at most", SEND_MAX_TO + 1));
        assert!(pv.effect.is_empty(), "nothing was read for a refused Send");
    }

    #[test]
    fn send_to_one_is_the_one_vault_send_it_always_was() {
        let st = send_steps(Some("1-7"), &[("1-529".into(), 5_000_000), ("1-9".into(), 0)], "ualpha");
        assert_eq!(st, vec![todo(Op::Send { from: Some("1-7".into()), to: "1-529".into(), amount: 5_000_000, denom: "ualpha".into() })]);
        assert_eq!(signs_words(&st), "send 1 · 1 signature");
        assert!(send_steps(None, &[("1-9".into(), 0)], "ualpha").is_empty());
    }

    /// The Asset the player picked is the denom signed. A token row's
    /// `alpha` is the token's display amount, never Alpha: only `amount`
    /// (base units) counts for it.
    #[test]
    fn a_token_send_signs_the_token_not_alpha() {
        let (denom, rows) = send_rows(&json!({ "denom": "uguild.0-1", "to": [{ "player": "1-529", "alpha": 10, "amount": 10_000_000 }] }));
        assert_eq!(denom, "uguild.0-1");
        assert_eq!(rows, vec![("1-529".to_string(), 10_000_000)]);
        let st = send_steps(None, &rows, &denom);
        assert_eq!(st, vec![todo(Op::Send { from: None, to: "1-529".into(), amount: 10_000_000, denom: "uguild.0-1".into() })]);
        // Alpha keeps every spelling it had; no denom is Alpha.
        assert_eq!(send_rows(&json!({ "to": [{ "player": "1-529", "alpha": 5 }] })), ("ualpha".to_string(), vec![("1-529".to_string(), 5_000_000)]));
        // A token row with no base amount sends nothing rather than guessing.
        assert_eq!(send_rows(&json!({ "denom": "uguild.0-1", "to": [{ "player": "1-529", "alpha": 10 }] })).1, vec![("1-529".to_string(), 0)]);
    }

    #[test]
    fn each_row_signs_the_message_the_one_recipient_send_signs() {
        let player = json!({ "ok": true, "problems": [], "denom": "ualpha", "to": "1-529", "to_owner_id": "1-529",
            "from": { "player_id": "1-7", "vault_address": "structs1vault" } });
        let (t, p) = send_msg_of(&player, 24_000_000).unwrap();
        assert_eq!(t, "/structs.structs.MsgVaultSend");
        assert_eq!(p, json!({ "ownerId": "1-7", "recipientOwnerId": "1-529", "amount": [{ "denom": "ualpha", "amount": "24000000" }] }));
        let outside = json!({ "ok": true, "problems": [], "denom": "ualpha", "to": "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv", "to_owner_id": null,
            "from": { "player_id": "1-7", "vault_address": "structs15yk64u7zc9g9k2yr2wmzeva5qgwxps6yznqgfk" } });
        let (t, p) = send_msg_of(&outside, 1_000_000).unwrap();
        assert_eq!(t, "/structs.structs.MsgPlayerSend");
        assert_eq!(p["fromAddress"], "structs15yk64u7zc9g9k2yr2wmzeva5qgwxps6yznqgfk");
        assert_eq!(p["toAddress"], "structs18el2mdgsjwvzezu5cjsyuyx0uru4zrm2ax6xzv");
        assert_eq!(p["amount"][0]["amount"], "1000000");
        // No vault read: a refusal, never a send from somewhere else.
        let mut novault = outside.clone();
        novault["from"]["vault_address"] = Value::Null;
        assert!(send_msg_of(&novault, 1).unwrap_err().starts_with("refused: "));
        let bad = json!({ "ok": false, "problems": ["recipient 1-99999999 could not be confirmed on chain: not found"] });
        let e = send_msg_of(&bad, 1).unwrap_err();
        assert!(e.starts_with("refused: recipient 1-99999999"), "{e}");
    }

    #[test]
    fn rent_prices_whole_alpha_per_kw_block() {
        assert_eq!(rent_cost(1_000_000, 600, 1, 1), 600_000_000.0);
        assert_eq!(alpha(rent_cost(1_000_000, 600, 1, 1)), "600g");
        let t = ProviderTerms { owner: "1-1".into(), substation: "4-1".into(), denom: "ualpha".into(), rate: 1, rate_capacity: 1, shut: None, access: Some(Access::Open), cap_min: 1_000_000, cap_max: 5_000_000, dur_min: 100, dur_max: 50_000 };
        assert!(rent_refusal(&t, 1_000_000, 600).is_none());
        assert_eq!(rent_refusal(&t, 500_000, 600).unwrap(), "1KW at least");
        assert_eq!(rent_refusal(&t, 1_000_000, 50).unwrap(), "100 blocks at least");
        let st = vec![todo(Op::Rent { provider: "10-4".into(), mw: 1_000_000, blocks: 600, landing: None }), todo(Op::RentConnect)];
        assert_eq!(signs_words(&st), "rent 1 · connect 1 · 2 signatures");
    }

    #[test]
    fn words_follow_the_fixtures() {
        assert_eq!(alpha(4_778_500_000.0), "4,778.5g");
        assert_eq!(alpha(86_000_000.0), "86g");
        assert_eq!(alpha(1_500_000.0), "1.5g");
        assert_eq!(alpha(500_000.0), "500mg", "below a gram, still exact");
        assert_eq!(alpha(-5.0), "0g", "a ticket never spells a negative");
        assert_eq!(alpha(14_644_000_000.0), "14,644g");
        assert_eq!(alpha(17_012_000_000.0), "17,012g");
        assert_eq!(kw(1_440_000.0), "1.44KW");
        assert_eq!(kw(14_697_700_000.0), "14.7MW");
        assert_eq!(kw(0.0), "0W");
        // Infuse 1.5g at 4% → +1.44KW; 92% → 85% on the fixture.
        let gain = crate::mcp::tools::infusions::capacity_gain_mw(1_500_000.0, 0.04);
        assert_eq!(kw(gain), "1.44KW");
        let r = Reading { capacity: 16.9e6, load: 0.0, structs_load: 16.9e6, share: 1.5e6, ..Default::default() };
        assert_eq!(pct(r.used()), "92%");
        let after = r.shifted(1.4e6);
        assert_eq!(pct(after.used()), "85%");
        // Sell 1KW after the Infuse: 85% → 90%, amber.
        let row = used_row("Your power used", &after, &after.shifted(-1e6));
        assert_eq!(row["value"], "85% → 90%");
        assert_eq!(row["warn"], true);
        assert!(used_row("x", &r, &after).get("warn").is_none());
        assert_eq!(Access::parse("guild"), Some(Access::Guild));
        assert_eq!(Access::parse(""), Some(Access::Open));
        assert_eq!(Access::parse("closed"), None);
    }

    /// r24 C1: a send from a guild's vault is one `MsgVaultSend{ownerId:
    /// guild}` per To row, signed by who holds the guild's Treasury right
    /// (`signer_for("guild_send", guild)`), and its act is in ACTS.
    #[test]
    fn a_guild_send_spends_the_guild_vault_and_signs_by_the_treasury_right() {
        assert!(ACTS.contains(&"guild_send"));
        assert!(handles("guild_send"));
        let steps = guild_send_steps("0-1", &[("1-311".into(), 40_000_000), ("1-208".into(), 0)], "ualpha");
        assert_eq!(steps, vec![todo(Op::GuildSend { guild: "0-1".into(), to: "1-311".into(), amount: 40_000_000, denom: "ualpha".into() })], "a 0 row signs nothing");
        let op = &steps[0].op;
        assert_eq!(op.msg(), "send");
        assert_eq!(op.signs_for("1-195", "0-18"), Some(("guild_send", "0-1".to_string())), "the guild named, never the act's guild");
        assert_eq!(signs_words(&steps), "send 1 \u{b7} 1 signature");
        let need = crate::mcp::signer::need_of("guild_send");
        assert_eq!((need.bits, need.word), (crate::mcp::guild_admin::bits::TOKEN_TRANSFER, "Treasury"));
        let p = crate::mcp::send_guard::vault_send_payload("0-1", "1-311", "ualpha", "40000000").unwrap();
        assert_eq!(p, json!({ "ownerId": "0-1", "recipientOwnerId": "1-311", "amount": [{ "denom": "ualpha", "amount": "40000000" }] }));
        assert!(crate::mcp::send_guard::validate_vault_send("0-1", "0-1", "1").is_err(), "a vault never pays itself");
        assert_eq!(verb_of("guild_send"), "Send");
        // The preview's signer is the one that signs (risk 3): a rank-3 Vesk.
        let vesk = Resolution::Held(crate::mcp::signer::Signer {
            held: crate::mcp::signer::Held { index: 0, player_id: "1-195".into(), address: "a".into(), name: "Vesk".into(), label: String::new(), kind: crate::mcp::signer::Kind::Primary },
            via: crate::mcp::signer::Via::Rank { guild: "0-1".into(), rank: 3 },
            right: Some("Treasury"),
            vault: false,
        });
        let pv = Preview { plan: "Send".into(), steps: steps.clone(), signers: vec![Some(("guild_send@0-1".into(), vesk.clone()))], ..Default::default() };
        let j = pv.to_json("guild_send", 1);
        assert_eq!(j["signs_as"]["id"], "1-195");
        assert_eq!(j["signs_as"]["right"], "Treasury");
        assert!(held_to_preview(j["signers"].as_object().unwrap(), "guild_send@0-1", op, &vesk).is_ok());
        let none = Resolution::NoneHeld { object: "0-1".into(), who_can: "1-1".into(), right: "Treasury" };
        assert!(held_to_preview(&Map::new(), "guild_send@0-1", op, &none).is_err(), "nobody you hold: never signed");
    }

    #[test]
    fn provider_terms_take_a_day_at_least() {
        let per_day = (86400.0 / crate::chain_clock::block_secs()).round() as u64;
        let (cmin, cmax, dmin, dmax) = terms(1_000_000, 3 * per_day);
        assert_eq!((cmin, cmax), (1_000_000, 1_000_000));
        assert_eq!((dmin, dmax), (per_day, 3 * per_day));
        let (_, _, dmin, dmax) = terms(2_000_000, 10);
        assert_eq!((dmin, dmax), (per_day, per_day), "never under a day");
    }

    // ── r24 C2 · Mint, C3 · Fund ──

    fn vesk(via: crate::mcp::signer::Via, right: Option<&'static str>, vault: bool) -> Resolution {
        Resolution::Held(crate::mcp::signer::Signer {
            held: crate::mcp::signer::Held { index: 0, player_id: "1-195".into(), address: "structs1vesk".into(), name: "Vesk".into(), label: String::new(), kind: crate::mcp::signer::Kind::Primary },
            via,
            right,
            vault,
        })
    }
    fn founder(pid: &str, name: &str, index: u32, guild: &str, verb: &str) -> Resolution {
        use crate::mcp::signer::{need_of, pick, Held, Kind, OwnerChain};
        let held = vec![Held { index, player_id: pid.into(), address: format!("structs1{index}"), name: name.into(), label: name.to_lowercase(), kind: Kind::Founder }];
        let chain = OwnerChain { object: guild.into(), owner: pid.into(), guild: Some(guild.into()), guild_owner: Some(pid.into()) };
        pick(&need_of(verb), &chain, &held, &[])
    }
    fn ashfall_bank() -> BankFacts {
        BankFacts { name: "Ashfall".into(), vault_ualpha: Some(40e6), vault_tokens: Some(60e6), collateral: Some(60e6), supply: Some(60e6) }
    }
    fn effect_words(j: &Value) -> Vec<String> {
        j["effect"].as_array().unwrap().iter().map(|e| format!("{}: {}", e["label"].as_str().unwrap(), e["value"].as_str().unwrap())).collect()
    }

    #[test]
    fn mint_on_ashfall_reads_as_g1_draws_it() {
        let (guild, ualpha, tokens) = mint_args(&json!({ "guild": "0-18", "alpha": 20, "tokens": 20 }));
        assert_eq!((guild.as_str(), ualpha, tokens), ("0-18", 20_000_000, 20_000_000));
        let mut pv = mint_preview(&guild, &ashfall_bank(), ualpha, tokens);
        let key = pv.steps[0].op.signs_for("1-195", "0-1").map(|(v, o)| signer_key(v, &o)).unwrap();
        assert_eq!(key, "mint@0-18", "Mint signs on the guild named, never the primary's");
        pv.signers = vec![Some((key, founder("1-5124", "Ashfall Ops", 3015, "0-18", "mint")))];
        let j = pv.to_json("mint", 2_591_340);
        assert_eq!(j["plan"]["label"], "Mint 20 Ashfall tokens · 20g from the treasury");
        assert_eq!(j["plan"]["key"], "cmd-enter", "no Undo returns a mint");
        assert_eq!(
            effect_words(&j),
            vec!["Ashfall treasury: 40 → 20g · 60 → 80 tokens", "Collateral: 60 → 80g", "Supply: 60 → 80", "Price: 1 → 1g per token"]
        );
        assert!(j["effect"].as_array().unwrap().iter().all(|e| e.get("warn").is_none()), "the price holds: nothing amber");
        assert_eq!(j["signs_words"], "mint 1 · 1 signature");
        assert_eq!(j["signs_as"]["words"], "Ashfall Ops · 1-5124 · your founder account · Mint, Treasury");
        assert_eq!(j["steps"][0]["signs_as"]["index"], 3015);
        assert!(j.get("refusal").is_none());
        // The message is the founder's, carrying the guild (C2).
        let (index, payload) = crate::mcp::terminal::mint_plan(&founder("1-5124", "Ashfall Ops", 3015, "0-18", "mint"), "0-18", ualpha, tokens).unwrap();
        assert_eq!(index, 3015);
        assert_eq!(payload["guildId"], "0-18");
        assert_eq!(payload["amountAlpha"], "20000000");
    }

    #[test]
    fn a_mint_that_moves_the_price_or_overspends_says_so() {
        let j = mint_preview("0-18", &ashfall_bank(), 20_000_000, 40_000_000).to_json("mint", 1);
        let per = j["effect"].as_array().unwrap().iter().find(|e| e["label"] == "Price").unwrap().clone();
        assert_eq!(per["value"], "1g → 800mg per token");
        assert_eq!(per["warn"], true, "a moved price is amber, so the plan draws plain");
        let j = mint_preview("0-18", &ashfall_bank(), 50_000_000, 50_000_000).to_json("mint", 1);
        assert_eq!(j["refusal"]["words"], "Mint not sent · 50g of 40g in the treasury");
        let j = mint_preview("0-18", &ashfall_bank(), 0, 10_000_000).to_json("mint", 1);
        assert_eq!(j["refusal"]["code"], "zero");
        // A bank nobody read draws no invented collateral, supply or price.
        let bare = BankFacts { name: "Ashfall".into(), ..Default::default() };
        let j = mint_preview("0-18", &bare, 20_000_000, 20_000_000).to_json("mint", 1);
        assert_eq!(effect_words(&j), vec!["Ashfall treasury: −20g · +20 tokens"]);
    }

    fn g1_purses() -> Vec<Purse> {
        use crate::mcp::signer::Via;
        vec![
            Purse { id: "0-18".into(), name: "Ashfall".into(), balance: Some(40e6), res: Some(founder("1-5124", "Ashfall Ops", 3015, "0-18", "treasury")), owner_name: Some("Ashfall Ops".into()) },
            Purse { id: "0-1".into(), name: "Orbital Hydro".into(), balance: Some(2_400e6), res: Some(vesk(Via::Rank { guild: "0-1".into(), rank: 3 }, Some("Treasury"), false)), owner_name: Some("Corvane".into()) },
            Purse { id: "1-195".into(), name: "Vesk".into(), balance: Some(4_820e6), res: Some(vesk(Via::Owner, None, true)), owner_name: None },
            Purse { id: "0-17".into(), name: "Lantern".into(), balance: Some(250e6), res: Some(founder("1-5130", "Lantern Ops", 3016, "0-17", "treasury")), owner_name: Some("Lantern Ops".into()) },
            Purse { id: "0-16".into(), name: "Tidewright".into(), balance: Some(0.0), res: Some(founder("1-5140", "Tidewright Ops", 3017, "0-16", "treasury")), owner_name: None },
        ]
    }

    #[test]
    fn fund_lists_every_purse_and_picks_your_vault() {
        let o = fund_options("0-16", "1-195", &g1_purses());
        let ids: Vec<&str> = o["options"].as_array().unwrap().iter().map(|v| v["id"].as_str().unwrap()).collect();
        assert_eq!(ids[0], "1-195", "your vault leads and is the pick");
        assert!(!ids.contains(&"0-16"), "the guild funded is not a source");
        assert_eq!(o["can_pay"], 4, "4 can pay");
        assert_eq!(o["pick"], "1-195");
        let oh = o["options"].as_array().unwrap().iter().find(|v| v["id"] == "0-1").unwrap();
        assert_eq!((oh["kind"].as_str(), oh["foreign"].as_bool()), (Some("treasury"), Some(true)));
        assert_eq!(oh["signs_as"]["via"], "rank");
        let lantern = o["options"].as_array().unwrap().iter().find(|v| v["id"] == "0-17").unwrap();
        assert_eq!((lantern["foreign"].as_bool(), lantern["signs_as"]["label"].as_str()), (Some(false), Some("Lantern Ops")));
    }

    #[test]
    fn fund_from_your_vault_reads_as_g1_draws_it() {
        let a = fund_args(&json!({ "guild": "0-16", "alpha": 100 }), "1-195").unwrap();
        assert_eq!(a.from, "1-195", "none named: your own vault");
        let purses = g1_purses();
        let mine = purses.iter().find(|p| p.id == "1-195").unwrap();
        let mut pv = fund_preview(&a, "Tidewright", Some(0.0), mine, "1-195");
        let key = pv.steps[0].op.signs_for("1-195", "0-1").map(|(v, o)| signer_key(v, &o)).unwrap();
        assert_eq!(key, "send@1-195");
        pv.signers = vec![Some((key, mine.res.clone().unwrap()))];
        let j = pv.to_json("fund", 2_591_340);
        assert_eq!(j["plan"]["label"], "Fund Tidewright 100g · from your vault");
        assert_eq!(effect_words(&j), vec!["Tidewright treasury: 0 → 100g", "You: 4,820 → 4,720g"]);
        assert_eq!(j["signs_words"], "send 1 · 1 signature");
        assert_eq!(j["signs_as"]["words"], "Vesk · 1-195 · your vault");
        // The message is the vault send from the purse that pays.
        let plan = crate::mcp::guild_treasury::plan("0-16", "1-195", "fund", &json!({ "amount": a.ualpha, "from": a.from }), "-").unwrap();
        assert_eq!((plan.payload["ownerId"].as_str(), plan.payload["recipientOwnerId"].as_str()), (Some("1-195"), Some("0-16")));
    }

    #[test]
    fn fund_from_a_treasury_signs_as_its_holder_and_names_corvane() {
        let purses = g1_purses();
        let a = fund_args(&json!({ "guild": "0-16", "alpha": 100, "from": "0-17" }), "1-195").unwrap();
        let lantern = purses.iter().find(|p| p.id == "0-17").unwrap();
        let pv = fund_preview(&a, "Tidewright", Some(0.0), lantern, "1-195");
        let key = pv.steps[0].op.signs_for("1-195", "0-1").map(|(v, o)| signer_key(v, &o)).unwrap();
        assert_eq!(key, "guild_send@0-17", "a treasury signs by its Treasury right, as the guild-vault send");
        let j = pv.to_json("fund", 1);
        assert_eq!(j["plan"]["label"], "Fund Tidewright 100g · from Lantern treasury");
        assert_eq!(effect_words(&j), vec!["Tidewright treasury: 0 → 100g", "Lantern treasury: 250 → 150g"]);
        // Corvane's guild's money to a guild you own: the amber row.
        let a = fund_args(&json!({ "guild": "0-16", "alpha": 100, "from": "0-1" }), "1-195").unwrap();
        let oh = purses.iter().find(|p| p.id == "0-1").unwrap();
        let j = fund_preview(&a, "Tidewright", Some(0.0), oh, "1-195").to_json("fund", 1);
        let moves = j["effect"].as_array().unwrap().iter().find(|e| e["label"] == "Moves").unwrap().clone();
        assert_eq!(moves["value"], "Orbital Hydro money to a guild you own · Corvane sees it in the treasury log");
        assert_eq!(moves["warn"], true);
        // More than the purse holds is refused in the act's voice.
        let a = fund_args(&json!({ "guild": "0-16", "alpha": 100, "from": "0-18" }), "1-195").unwrap();
        let ash = purses.iter().find(|p| p.id == "0-18").unwrap();
        let j = fund_preview(&a, "Tidewright", Some(0.0), ash, "1-195").to_json("fund", 1);
        assert_eq!(j["refusal"]["words"], "Fund Tidewright 100g not sent · 40g in Ashfall treasury");
    }

    #[test]
    fn fund_then_stake_names_both_signers() {
        let a = fund_args(&json!({ "guild": "0-16", "alpha": 100, "stake_alpha": 100 }), "1-195").unwrap();
        let purses = g1_purses();
        let mine = purses.iter().find(|p| p.id == "1-195").unwrap();
        let mut pv = fund_preview(&a, "Tidewright", Some(0.0), mine, "1-195");
        assert_eq!(signs_words(&pv.steps), "send 1 · infuse 1 · 2 signatures");
        let keys: Vec<String> = pv.steps.iter().map(|st| st.op.signs_for("1-195", "0-1").map(|(v, o)| signer_key(v, &o)).unwrap()).collect();
        assert_eq!(keys, vec!["send@1-195", "stake@0-16"]);
        pv.signers = vec![Some((keys[0].clone(), mine.res.clone().unwrap())), Some((keys[1].clone(), founder("1-5140", "Tidewright Ops", 3017, "0-16", "stake")))];
        let j = pv.to_json("fund", 1);
        let words: Vec<&str> = j["signs_as_list"].as_array().unwrap().iter().map(|v| v["words"].as_str().unwrap()).collect();
        assert_eq!(words.len(), 2, "a plan with two signers names both: {words:?}");
        assert!(words[0].starts_with("Vesk · 1-195") && words[1].starts_with("Tidewright Ops · 1-5140"), "{words:?}");
        assert!(handles("mint") && handles("fund"));
        assert_eq!((verb_of("mint"), verb_of("fund")), ("Mint", "Fund"));
    }

    /// r24 Phase 5 integration: a Fund from a guild treasury is C1's
    /// `GuildSend` (one op signs every guild-vault `MsgVaultSend`); from a
    /// player's vault it stays the Fund plan. Both carry the same message.
    #[test]
    fn a_fund_from_a_treasury_is_one_guild_send() {
        let steps = fund_steps("0-17", "0-16", 100_000_000, None);
        assert_eq!(steps, vec![todo(Op::GuildSend { guild: "0-17".into(), to: "0-16".into(), amount: 100_000_000, denom: "ualpha".into() })]);
        assert_eq!(steps[0].op.msg(), "send");
        assert_eq!(fund_signs_for("0-17", "1-195"), ("guild_send", "0-17".to_string()), "the purse list resolves the same signer the step asks for");
        let mine = fund_steps("1-195", "0-16", 100_000_000, Some(5));
        assert!(matches!(mine[0].op, Op::Fund { .. }) && matches!(mine[1].op, Op::Stake { .. }));
        // The message a treasury Fund signs is the guild-vault send's.
        let gs = crate::mcp::send_guard::vault_send_payload("0-17", "0-16", "ualpha", "100000000").unwrap();
        let plan = crate::mcp::guild_treasury::plan("0-16", "1-5130", "fund", &json!({ "amount": 100_000_000u64, "from": "0-17" }), "-").unwrap();
        assert_eq!(gs, plan.payload);
        assert_eq!(plan.type_url, "/structs.structs.MsgVaultSend");
    }
}
