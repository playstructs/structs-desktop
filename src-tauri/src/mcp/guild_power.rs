//! Guild power-infrastructure resolver — the reactor + entry substation that
//! actually gate the whole fleet's power. Salvaged from the old `structs-bash-bot`
//! growth heuristic (`capacity / (connections + 1)`), which live data confirms:
//! the entry substation's `connectionCapacity` == `capacity / connectionCount`,
//! so every new connection dilutes everyone's per-player share.
//!
//! Used by the Team Ops board (telemetry) and the vplayer-create power guard.
//! All chain numerics arrive as JSON strings (see [[structs_data_shape_gotchas]]),
//! and the power fields live in a `gridAttributes` sub-object, not the entity
//! wrapper.

use crate::mcp::cosmos_client::CosmosClient;
use serde_json::Value;

/// Conservative estimate of how much capacity one connected player consumes,
/// used to translate substation capacity into "how many players can we still
/// power" (and to gate new worker creates). Chain power is in MILLIWATTS (keeper
/// `PlayerPassiveDraw = 25000` mW = 25 W; 1 kW = 1,000,000 mW). The theoretical
/// minimum (base 25k + Command Ship 50k + Extractor 500k + Refinery 500k) is
/// ~1.075 kW, but LIVE fully-built defended workers observe ~2.5 kW `structsLoad`
/// (worker50, verified 2026-07-14), and over-built ones (the pre-fix auto_build
/// duplication bug) hit ~5.6 kW. The old 1.4 kW value overstated headroom ~2.3×
/// and let the create-gate run the fleet toward a simultaneous brownout. Set to
/// 4 kW: comfortably above the ~2.5 kW real draw for a safety margin, so the
/// headroom/create-gate stay conservative even for heavier or slightly-over-built
/// loadouts. All `guild_power` values are raw chain mW; divide by 1e6 for kW.
pub const MIN_PLAYER_DRAW_MW: f64 = 4_000_000.0;

#[derive(Debug, Clone, Default)]
pub struct GuildPower {
    pub guild_id: String,
    pub reactor_id: String,
    pub substation_id: String,
    /// On-chain owner ids (player ids) of the reactor / entry substation, so
    /// callers can decide — for ANY operator, not just this guild — whether the
    /// flywheel can close the loop (we own the substation) or only grows the
    /// infuser's personal capacity (someone else owns it). Empty if unresolved.
    pub reactor_owner: String,
    pub substation_owner: String,
    /// The reactor's validator operator address — infusing = delegating to it.
    pub reactor_validator: String,
    // Reactor
    pub reactor_fuel: f64,
    pub reactor_capacity: f64,
    pub reactor_load: f64,
    pub reactor_commission: f64,
    // Entry substation
    pub sub_capacity: f64,
    pub sub_connection_capacity: f64,
    pub sub_connection_count: u64,
    pub sub_load: f64,
    /// v0.23 per-player cap (`connectionCapacityMaximum`, mW); 0 = unlimited.
    pub sub_connection_max: f64,
    /// Derived: per-connection share if one more player connects, matching the
    /// keeper's `connectionCapacity = usable / connectionCount`
    /// (grid_context.go) — i.e. AVAILABLE capacity over count+1 — then held
    /// at the station's cap, which is what stops a new connection diluting a
    /// capped station.
    pub share_if_one_more: f64,
    /// Derived: how many MORE players the substation can power at `MIN_PLAYER_DRAW_MW`
    /// each (guild-wide; can be negative if already oversubscribed).
    pub supportable_more: i64,
}

/// What a substation can hand out, v0.22+: a fixed 10% operating loss on
/// incoming capacity, then outgoing allocations — `floor(capacity × 9 / 10) −
/// load`, floored at 0. Exact integer arithmetic, as the keeper does it.
/// Verified live on 4-1 (2026-11-01): 41,614,860,000 capacity, 0 load, 5,046
/// connections → connectionCapacity 7,422,388.
pub fn substation_usable(capacity: f64, load: f64) -> f64 {
    usable_station_mw(capacity.max(0.0) as u128, load.max(0.0) as u128) as f64
}

pub(super) fn usable_station_mw(capacity: u128, load: u128) -> u128 {
    (capacity * 9 / 10).saturating_sub(load)
}

/// The growth heuristic, matching the chain keeper exactly: the entry
/// substation's per-connection share is `connectionCapacity = available /
/// connectionCount` where `available` is [`substation_usable`] (grid_context.go), so
/// adding one more connection dilutes everyone to `available / (count + 1)`.
/// Pass `available_capacity` (already net of substation load). Returns
/// `(share_if_one_more, supportable_more)` — the latter is how many additional
/// players fit at `min_draw` each (guild-wide; may be negative).
pub fn derive_headroom(available_capacity: f64, connection_count: u64, min_draw: f64) -> (f64, i64) {
    let available = available_capacity.max(0.0);
    let share_if_one_more = if connection_count > 0 {
        available / (connection_count as f64 + 1.0)
    } else {
        available
    };
    let supportable_more = if min_draw > 0.0 {
        (available / min_draw).floor() as i64 - connection_count as i64
    } else {
        0
    };
    (share_if_one_more, supportable_more)
}

/// A share held at a substation's per-player cap (v0.23); 0 = no cap.
pub fn cap_share(share: f64, maximum: f64) -> f64 {
    if maximum > 0.0 { share.min(maximum) } else { share }
}

/// Computed amounts for the hybrid "owned hub" infrastructure plan: infuse some
/// alpha, keep enough personal capacity to expand, donate the rest into a shared
/// substation. 1 ualpha → 1 mW of capacity (minus the reactor's commission).
/// NB the `_mw` fields below hold raw chain milliwatts; divide by 1e6 for kW.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct InfraPlan {
    pub infuse_ualpha: f64,
    pub gained_capacity_mw: f64, // to the infuser's personal capacity
    pub commission_mw: f64,      // to the reactor (lost to the infuser)
    pub keep_mw: f64,            // kept as personal capacity for own expansion
    pub donate_mw: f64,          // routed out to the shared substation
    pub own_share_gain_mw: f64,  // what feeding the shared pool returns to YOUR connection (donate × 9/10 / connections)
}

/// Plan the infra amounts. `infuse_ualpha`/`keep_w` override the defaults
/// (infuse half your alpha; keep 2× your current struct draw so you can expand).
pub fn plan_infra(
    available_ualpha: f64,
    structs_load_mw: f64,
    commission: f64,
    connection_count: u64,
    infuse_ualpha: Option<f64>,
    keep_w: Option<f64>,
) -> InfraPlan {
    let infuse = infuse_ualpha.unwrap_or(available_ualpha / 2.0).clamp(0.0, available_ualpha);
    let gained = infuse * (1.0 - commission);
    let commission_mw = infuse * commission;
    let keep = keep_w.unwrap_or(structs_load_mw * 2.0).clamp(0.0, gained);
    let donate = (gained - keep).max(0.0);
    // What the donation pays out after the substation's 10% operating loss
    // (v0.22), split across every connection.
    let paid_out = substation_usable(donate, 0.0);
    let own_share_gain_mw = if connection_count > 0 {
        paid_out / connection_count as f64
    } else {
        paid_out
    };
    InfraPlan {
        infuse_ualpha: infuse,
        gained_capacity_mw: gained,
        commission_mw,
        keep_mw: keep,
        donate_mw: donate,
        own_share_gain_mw,
    }
}

use crate::mcp::loop_util::parse_f64 as num;

impl GuildPower {
    /// The entry substation's capacity left for connected players, after the
    /// operating loss and outgoing allocations.
    pub fn available(&self) -> f64 {
        substation_usable(self.sub_capacity, self.sub_load)
    }
}

/// Find `controller`'s existing DYNAMIC allocation feeding `substation_id`, if
/// any, as `(allocation_id, current_power_mw)`. Enables the single-allocation
/// policy: GROW one allocation via `MsgAllocationUpdate` each infuse cycle
/// instead of minting a new one (simpler for us + the chain; the update
/// capacity double-count bug that once forced create-new is fixed). Returns the
/// FIRST match (we deliberately keep exactly one). The allocation LIST endpoint
/// zeroes `power`, so we GET the matched entity for its real value.
pub async fn find_dynamic_allocation(
    client: &CosmosClient,
    controller: &str,
    substation_id: &str,
) -> Result<Option<(String, u64)>, String> {
    // `Err` is "could not look": callers CREATE an allocation on `None`.
    let arr = client.list_all_entities("allocation", "Allocation").await?;
    let Some(id) = arr
        .iter()
        .find(|a| {
            a.get("controller").and_then(|c| c.as_str()) == Some(controller)
                && a.get("destinationId").and_then(|d| d.as_str()) == Some(substation_id)
                && a.get("type").and_then(|t| t.as_str()) == Some("dynamic")
        })
        .and_then(|a| a.get("id").and_then(|i| i.as_str()))
        .map(String::from)
    else {
        return Ok(None);
    };
    let full = client.query_entity("allocation", &id).await?;
    let power = full
        .get("gridAttributes")
        .and_then(|g| g.get("power"))
        .and_then(|p| p.as_str())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    Ok(Some((id, power)))
}

/// Resolve the guild's reactor + entry substation into one power picture.
pub async fn resolve_guild_power(
    client: &CosmosClient,
    guild_id: &str,
) -> Result<GuildPower, String> {
    let guild = client.query_entity("guild", guild_id).await?;
    let g = guild.get("Guild").ok_or("guild entity missing 'Guild'")?;
    let substation_id = g
        .get("entrySubstationId")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let reactor_id = g
        .get("primaryReactorId")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();

    let mut out = GuildPower {
        guild_id: guild_id.to_string(),
        reactor_id: reactor_id.clone(),
        substation_id: substation_id.clone(),
        ..Default::default()
    };

    let owner_of = |entity: &Value, wrapper: &str| -> String {
        entity
            .get(wrapper)
            .and_then(|x| x.get("owner"))
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string()
    };

    // ── Entry substation (the pool every connected player draws from) ──
    if !substation_id.is_empty() {
        // An unread substation is NOT one with no power and nobody on it:
        // callers read zero capacity as "nothing to dilute" and drop their
        // power gate. Only a substation the chain says is gone may be zeros.
        let sub = match client.query_entity("substation", &substation_id).await {
            Ok(v) => Some(v),
            Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => None,
            Err(e) => return Err(format!("substation {substation_id}: {e}")),
        };
        if let Some(sub) = sub {
            let ga = sub.get("gridAttributes");
            out.sub_capacity = num(ga.and_then(|x| x.get("capacity")));
            out.sub_connection_capacity = num(ga.and_then(|x| x.get("connectionCapacity")));
            out.sub_connection_count =
                num(ga.and_then(|x| x.get("connectionCount"))) as u64;
            out.sub_load = num(ga.and_then(|x| x.get("load")));
            out.sub_connection_max = num(ga.and_then(|x| x.get("connectionCapacityMaximum")));
            out.substation_owner = owner_of(&sub, "Substation");
        }
    }

    // ── Primary reactor (fuel + commission) ──
    if !reactor_id.is_empty() {
        if let Ok(reactor) = client.query_entity("reactor", &reactor_id).await {
            let ga = reactor.get("gridAttributes");
            out.reactor_fuel = num(ga.and_then(|x| x.get("fuel")));
            out.reactor_capacity = num(ga.and_then(|x| x.get("capacity")));
            out.reactor_load = num(ga.and_then(|x| x.get("load")));
            out.reactor_commission =
                num(reactor.get("Reactor").and_then(|x| x.get("defaultCommission")));
            out.reactor_owner = owner_of(&reactor, "Reactor");
            out.reactor_validator = reactor
                .get("Reactor")
                .and_then(|x| x.get("validator"))
                .and_then(|x| x.as_str())
                .unwrap_or("")
                .to_string();
        }
    }

    // ── Derived growth headroom ── (after the 10% operating loss, per keeper)
    let available = out.available();
    let (share, more) = derive_headroom(available, out.sub_connection_count, MIN_PLAYER_DRAW_MW);
    out.share_if_one_more = cap_share(share, out.sub_connection_max);
    out.supportable_more = more;

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// v0.23: a capped station does not dilute with one more connection
    /// while the uncapped share is still above the cap.
    #[test]
    fn the_cap_holds_the_next_share() {
        assert_eq!(cap_share(7_422_388.0, 0.0), 7_422_388.0, "0 = unlimited");
        assert_eq!(cap_share(7_422_388.0, 5_000_000.0), 5_000_000.0);
        assert_eq!(cap_share(4_000_000.0, 5_000_000.0), 4_000_000.0, "a ceiling, never a floor");
    }

    #[test]
    fn headroom_matches_live_substation() {
        // Live substation 4-1: capacity 1,512,960,000, load 0, 220 connections →
        // connectionCapacity (1.512B-0)/220 ≈ 6.877M, matching the chain value.
        let (share, more) = derive_headroom(1_512_960_000.0, 220, MIN_PLAYER_DRAW_MW);
        // One more connection dilutes the per-connection share slightly.
        assert!((share - 1_512_960_000.0 / 221.0).abs() < 1.0);
        assert!(share < 6_877_091.0 && share > 6_800_000.0);
        // Headroom scales with the assumed per-player draw: at the current
        // MIN_PLAYER_DRAW_MW (4 kW — matched to observed worker draw) the
        // 1.5B pool supports floor(1.512B/4M)=378 connections → 158 more.
        assert_eq!(more, (1_512_960_000.0 / MIN_PLAYER_DRAW_MW).floor() as i64 - 220);
        assert!(more > 0, "live substation should still have growth headroom");
    }

    #[test]
    fn substation_usable_takes_the_operating_loss_then_load() {
        // Live 4-1, 2026-11-01: the chain's own connectionCapacity.
        let usable = substation_usable(41_614_860_000.0, 0.0);
        assert_eq!(usable, 37_453_374_000.0);
        assert_eq!((usable / 5_046.0).floor(), 7_422_388.0);
        // Floors before subtracting load, and never goes negative.
        assert_eq!(substation_usable(11.0, 0.0), 9.0);
        assert_eq!(substation_usable(100.0, 85.0), 5.0);
        assert_eq!(substation_usable(100.0, 95.0), 0.0);
    }

    #[test]
    fn headroom_zero_connections_uses_full_capacity() {
        let (share, more) = derive_headroom(6_000_000.0, 0, 1_400_000.0);
        assert_eq!(share, 6_000_000.0);
        assert_eq!(more, 4); // floor(6M / 1.4M) - 0
    }

    #[test]
    fn infra_plan_defaults_and_dilution() {
        // Live-ish: 56M ualpha, structsLoad 6.49M, 4% commission, 220 connections.
        let p = plan_infra(56_000_000.0, 6_490_000.0, 0.04, 220, None, None);
        assert_eq!(p.infuse_ualpha, 28_000_000.0); // half
        assert!((p.gained_capacity_mw - 28_000_000.0 * 0.96).abs() < 1.0); // 26.88M
        assert!((p.commission_mw - 28_000_000.0 * 0.04).abs() < 1.0); // 1.12M
        assert_eq!(p.keep_mw, 12_980_000.0); // 2× struct draw
        assert!((p.donate_mw - (26_880_000.0 - 12_980_000.0)).abs() < 1.0); // 13.9M
        // Dilution: donating 13.9M across 220 connections returns only ~63k to us.
        // v0.22: the substation keeps 10% before it splits.
        assert!((p.own_share_gain_mw - (p.donate_mw * 0.9).floor() / 220.0).abs() < 1.0);
        assert!(p.own_share_gain_mw < 64_000.0);
    }

    #[test]
    fn infra_plan_keep_clamped_to_gained() {
        // If keep exceeds what you gained, donate is zero (not negative).
        let p = plan_infra(1_000_000.0, 0.0, 0.04, 10, Some(1_000_000.0), Some(5_000_000.0));
        assert_eq!(p.donate_mw, 0.0);
        assert_eq!(p.keep_mw, p.gained_capacity_mw);
    }
}
