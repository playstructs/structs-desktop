//! The Infuse Order: "keep a reserve, infuse the rest" for the PRIMARY
//! player. Grows the primary's own capacity (reactor infusion is 96% to the
//! infuser, undiluted) while always retaining a reserve of liquid Alpha. This
//! is the last step of the flywheel: productive vplayers funnel alpha to the
//! primary, and this infuses it.
//!
//! r24 B1: Keep me powered is this Order's **room rule**, not an Order of its
//! own. With `target_builds` > 0 the Order infuses only enough (above the
//! reserve) to hold that many builds of room; with 0 it infuses everything
//! above the reserve. One switch, one reserve (`keep_grams`), one unit
//! (`infuses/h`), and every infusion it signs is Infuse's (`auto_infuse:`).
//! The old `energy_card.json` is read into this file once ([`migrate_keep`]).
//!
//! Mechanism: reactor infuse is NOT on the primary tx bridge, so we sign
//! `MsgReactorInfuse` through the vplayer façade at **HD index 0** — which derives
//! the primary's own key off the shared mnemonic (m/44'/118'/0'/0/0). Keys stay
//! JS-side as always.
//!
//! Off by default (it stakes real Alpha — reversible only via defuse + cooldown).
//! `structs_players infuse {args:{keep_grams, enabled, now}}` configures/runs it.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_infuse.json";
/// Keep me powered's own file before B1 (read once, never written).
const KEEP_FILENAME: &str = "energy_card.json";
/// 1 gram of Alpha = 1,000,000 ualpha = 1 kW of capacity (ReactorFuelToEnergyConversion = 1).
pub const UALPHA_PER_GRAM: u64 = 1_000_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoInfuseConfig {
    /// Auto-run the rule each scan (off by default — it stakes real Alpha).
    pub enabled: bool,
    /// The reserve: always keep at least this many grams of liquid Alpha.
    pub keep_grams: u64,
    /// Min seconds between auto-runs.
    pub interval_secs: u64,
    /// The room rule (was Keep me powered): hold at least this many builds of
    /// room, infusing only what that needs. 0 = infuse everything above the
    /// reserve.
    pub target_builds: u32,
    /// Keep me powered's file has been read into this one.
    pub keep_powered_migrated: bool,
}

impl Default for AutoInfuseConfig {
    fn default() -> Self {
        Self { enabled: false, keep_grams: 10, interval_secs: 600, target_builds: 0, keep_powered_migrated: false }
    }
}

/// Keep me powered's settings as they were saved before B1
/// (`energy_card.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct KeepPoweredFile {
    pub enabled: bool,
    pub target_builds: u32,
    pub reserve_grams: f64,
    pub interval_secs: u64,
}

impl Default for KeepPoweredFile {
    fn default() -> Self {
        Self { enabled: false, target_builds: 3, reserve_grams: 5.0, interval_secs: 300 }
    }
}

/// Fold Keep me powered's old settings into Infuse, once. Pure.
///
/// * Keep me powered on, Infuse off → Infuse on with Keep's target, reserve
///   and interval: the player keeps exactly the rule they ran.
/// * Both on → Infuse as it was (it infused everything above its reserve,
///   which already held the room Keep asked for).
/// * Keep me powered off → nothing changes.
///
/// Either way the result is marked, so the old file is read only once.
pub fn migrate_keep(mut cfg: AutoInfuseConfig, keep: Option<&KeepPoweredFile>) -> AutoInfuseConfig {
    if cfg.keep_powered_migrated {
        return cfg;
    }
    if let Some(k) = keep.filter(|k| k.enabled && !cfg.enabled) {
        cfg.enabled = true;
        cfg.target_builds = k.target_builds.max(1);
        cfg.keep_grams = k.reserve_grams.max(0.0).ceil() as u64;
        cfg.interval_secs = k.interval_secs.max(60);
    }
    cfg.keep_powered_migrated = true;
    cfg
}

static CONFIG: LazyLock<RwLock<AutoInfuseConfig>> = LazyLock::new(|| RwLock::new(load()));
static LAST_RUN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static RUNNING: AtomicBool = AtomicBool::new(false);

fn load() -> AutoInfuseConfig {
    let cfg: AutoInfuseConfig = crate::mcp::config_store::load_config(FILENAME);
    if cfg.keep_powered_migrated {
        return cfg;
    }
    let keep: KeepPoweredFile = crate::mcp::config_store::load_config(KEEP_FILENAME);
    let cfg = migrate_keep(cfg, Some(&keep));
    crate::mcp::config_store::save_config(FILENAME, &cfg);
    cfg
}
pub fn get() -> AutoInfuseConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}
pub fn set(cfg: AutoInfuseConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    crate::mcp::config_store::save_config(FILENAME, &cfg);
}

/// The reserve in grams (what Needs you's Power line measures the wallet
/// against, and what Back online never spends below).
pub fn reserve_grams() -> f64 {
    get().keep_grams as f64
}

/// Infuse's report: its ORDER line, naming the player it infuses for; its
/// door Power. A notice.
pub(crate) fn infuse_line(words: String, pid: &str) -> crate::mcp::feed::FeedLine {
    use crate::mcp::feed::{Door, FeedLine, Ref, Severity};
    FeedLine::order("Infuse", words).naming(Ref::player(pid)).door_to(Door::system("power")).sev(Severity::Notice)
}

/// Outcome of an infuse attempt, for reporting.
pub struct InfuseResult {
    pub infused_ualpha: u64,
    /// The reactor it went into (the guild's unless that would lower power).
    pub reactor_id: String,
    pub kept_ualpha: u64,
    pub tx: String,
}

/// Infuse the primary's Alpha above the `keep_grams` reserve into the guild reactor.
/// Signs `MsgReactorInfuse` as the primary via the façade at HD index 0.
pub async fn infuse_primary_excess(
    app_handle: &tauri::AppHandle,
    keep_grams: u64,
) -> Result<InfuseResult, String> {
    let (primary_addr, primary_pid, guild_id) = {
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        (
            gs.wallet_address.clone().unwrap_or_default(),
            gs.player_id.clone().unwrap_or_default(),
            gs.guild_id.clone().unwrap_or_default(),
        )
    };
    if primary_addr.is_empty() || primary_pid.is_empty() {
        return Err("primary identity not synced yet".into());
    }
    if guild_id.is_empty() {
        return Err("guild id not synced yet".into());
    }
    let client = CosmosClient::new();
    let gp = crate::mcp::guild_power::resolve_guild_power(&client, &guild_id).await?;

    // Current liquid Alpha (ualpha) — `rocks` is the player VAULT's spendable
    // balance since v0.22, which is exactly what an infuse spends.
    let balance = match client.query_entity("player", &primary_pid).await {
        Ok(v) => {
            // The signing read stays on the chain; it also measures the ledger.
            let live = crate::mcp::ledger::rocks_of(&v);
            crate::mcp::ledger::note_live_alpha(&primary_pid, live);
            live.max(0) as u64
        }
        Err(e) => return Err(format!("couldn't read primary balance: {}", e)),
    };
    let keep = keep_grams.saturating_mul(UALPHA_PER_GRAM);
    let infuse = balance.saturating_sub(keep);
    if infuse == 0 {
        return Err(format!(
            "nothing to infuse: balance {} ualpha ≤ {} g reserve ({} ualpha)",
            balance, keep_grams, keep
        ));
    }

    // v0.22: reactor power has a portfolio bonus, so more stake in an already
    // concentrated reactor can LOWER total power. Keep the guild's reactor
    // while it still raises power; otherwise the best reactor that does.
    let Some((reactor_id, validator, _net)) = crate::mcp::tools::infusions::plan_infuse_target(
        &client,
        &primary_pid,
        infuse as f64,
        Some(gp.reactor_id.as_str()).filter(|r| !r.is_empty()),
    )
    .await?
    else {
        return Err(format!(
            "no reactor would raise power with {} (portfolio concentration or stake caps) — kept liquid",
            crate::mcp::tools::format::format_alpha(infuse as f64)
        ));
    };

    // v0.22: stake comes from the player's vault, selected by owner id. The
    // signing address holds no liquid Alpha any more; naming it as delegator
    // would resolve to whatever owns it, not necessarily this vault.
    let payload = json!({
        "ownerId": primary_pid,
        "validatorAddress": validator,
        "amount": { "denom": "ualpha", "amount": infuse.to_string() },
    });
    // HD index 0 = the primary's own key off the shared mnemonic.
    let res = crate::mcp::tx_retry::sign_with_retry(
        app_handle,
        0,
        "/structs.structs.MsgReactorInfuse",
        payload,
        &format!("auto_infuse:{primary_pid}"),
    )
    .await?;
    let tx = res
        .get("transactionHash")
        .and_then(|h| h.as_str())
        .unwrap_or("(pending)")
        .to_string();
    Ok(InfuseResult { infused_ualpha: infuse, reactor_id, kept_ualpha: keep, tx })
}

/// Grams the room rule infuses: enough to get `headroom_mw` back to `target`
/// builds of `build_mw` after the reactor's `commission`, never below the
/// `reserve_g` (0 when there is room enough or nothing to spend). Pure.
pub fn room_grams(headroom_mw: f64, build_mw: f64, target: u32, wallet_g: f64, reserve_g: f64, commission: f64) -> f64 {
    let want = target as f64 * build_mw.max(1.0);
    if headroom_mw >= want {
        return 0.0;
    }
    let spendable = (wallet_g - reserve_g).max(0.0);
    let g = crate::mcp::energy_card::grams_for(want - headroom_mw, commission).min(spendable);
    if g < 0.01 {
        0.0
    } else {
        g
    }
}

/// `1 build`, `3 builds`.
fn builds_words(n: u32) -> String {
    format!("{n} {}", if n == 1 { "build" } else { "builds" })
}

/// The room rule (was Keep me powered): when the primary is below
/// `target_builds` of room, infuse just enough above the reserve to get back
/// to it. Never pauses structs, never rents, never touches allocations.
/// `Ok(None)` = nothing needed.
async fn infuse_for_room(app: &tauri::AppHandle, cfg: &AutoInfuseConfig) -> Result<Option<(f64, String, String)>, String> {
    let v = crate::mcp::energy_card::terminal_energy(Some(false)).await?;
    let num = |k: &str| crate::mcp::loop_util::parse_f64(v.get(k));
    let commission = v.pointer("/reactor/commission").and_then(|c| c.as_f64()).unwrap_or(0.04);
    let grams = room_grams(num("headroom_mw"), num("build_mw"), cfg.target_builds, num("wallet_g"), cfg.keep_grams as f64, commission);
    if grams <= 0.0 {
        return Ok(None);
    }
    let (Some(address), Some(pid)) = (
        v.get("address").and_then(|a| a.as_str()).filter(|a| !a.is_empty()),
        v.get("player_id").and_then(|p| p.as_str()).filter(|p| !p.is_empty()),
    ) else {
        return Err("primary identity not synced yet".into());
    };
    // The guild's reactor while it still raises power; otherwise the best
    // reactor that does (v0.22 portfolio bonus — more stake in a concentrated
    // reactor can lower power, the opposite of what the room rule is for).
    let client = CosmosClient::new();
    let prefer = v.pointer("/reactor/id").and_then(|r| r.as_str());
    let reactor = match crate::mcp::tools::infusions::plan_infuse_target(&client, pid, grams * UALPHA_PER_GRAM as f64, prefer).await? {
        Some((id, _, _)) => id,
        None => {
            crate::mcp::feed::report(infuse_line(format!("no reactor would raise power with {} · kept it liquid", crate::mcp::tools::format::format_alpha_whole(grams)), pid));
            return Ok(None);
        }
    };
    let res = crate::mcp::tools::infusions::infuse_as(app.clone(), address.to_string(), reactor.clone(), grams * UALPHA_PER_GRAM as f64, "auto_infuse").await;
    let line = match &res {
        Ok(_) => infuse_line(format!("infused {} into reactor {reactor} \u{b7} room for {}", crate::mcp::tools::format::format_alpha_whole(grams), builds_words(cfg.target_builds)), pid)
            .about(crate::mcp::feed::Ref::new("reactor", &reactor, None)),
        Err(e) => infuse_line(format!("infuse {} not sent \u{b7} {}", crate::mcp::tools::format::format_alpha_whole(grams), crate::mcp::feed::short_words(e)), pid),
    };
    crate::mcp::feed::report(line);
    res.map(|_| Some((grams, reactor, pid.to_string())))
}

/// Auto-run hook (throttled). Each interval, when on: the room rule when the
/// Order has a target, else the primary's whole excess above the reserve.
pub async fn tick(app_handle: &tauri::AppHandle, force: bool) {
    let cfg = get();
    if !cfg.enabled {
        return;
    }
    let now = now_millis();
    if !force {
        let mut last = LAST_RUN.lock().unwrap();
        if now - *last < (cfg.interval_secs as f64) * 1000.0 {
            return;
        }
        *last = now;
    } else if let Ok(mut last) = LAST_RUN.lock() {
        *last = now;
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let gen = RUN_GEN.load(Ordering::SeqCst);
    let run = crate::mcp::telemetry::LoopRun::start("auto_infuse");
    run.players.fetch_add(1, Ordering::Relaxed);
    if cfg.target_builds > 0 {
        match infuse_for_room(app_handle, &cfg).await {
            Ok(Some((grams, reactor, _))) => {
                run.actions.fetch_add(1, Ordering::Relaxed);
                run.acted();
                crate::mcp::telemetry::tlog(
                    "auto_infuse",
                    crate::mcp::telemetry::Sev::Notice,
                    format!("room rule: infused {} into {reactor} (target {} builds, kept {})", crate::mcp::tools::format::format_alpha_whole(grams), cfg.target_builds, crate::mcp::tools::format::format_alpha_whole(cfg.keep_grams as f64)),
                );
            }
            Ok(None) => {}
            Err(e) if e.ends_with("not synced yet") => run.blocked(e),
            Err(e) => {
                run.errors.fetch_add(1, Ordering::Relaxed);
                crate::mcp::telemetry::tlog("auto_infuse", crate::mcp::telemetry::Sev::Warn, &e);
            }
        }
    } else {
        match infuse_primary_excess(app_handle, cfg.keep_grams).await {
            Ok(r) => {
                run.actions.fetch_add(1, Ordering::Relaxed);
                crate::mcp::telemetry::tlog(
                    "auto_infuse",
                    crate::mcp::telemetry::Sev::Notice,
                    format!(
                        "infused {} into {} (kept {}), tx {}",
                        crate::mcp::tools::format::format_alpha(r.infused_ualpha as f64), r.reactor_id, crate::mcp::tools::format::format_alpha_whole(cfg.keep_grams as f64), r.tx
                    ),
                );
                let _ = app_handle;
                crate::mcp::feed::report(
                    crate::mcp::feed::FeedLine::order(
                        "Infuse",
                        format!("infused {} into reactor {} · kept {}", crate::mcp::tools::format::format_alpha(r.infused_ualpha as f64), r.reactor_id, crate::mcp::tools::format::format_alpha_whole(cfg.keep_grams as f64)),
                    )
                    .sev(crate::mcp::feed::Severity::Notice)
                    .about(crate::mcp::feed::Ref::new("reactor", &r.reactor_id, None)),
                );
            }
            Err(e) => {
                // Nothing to do, or not ready yet, is normal and quiet; only note
                // real failures.
                let idle = e.starts_with("nothing to infuse")
                    || e.starts_with("no reactor would raise power")
                    || e.ends_with("not synced yet");
                if idle {
                    run.blocked(e);
                } else {
                    run.errors.fetch_add(1, Ordering::Relaxed);
                    crate::mcp::telemetry::tlog("auto_infuse", crate::mcp::telemetry::Sev::Warn, &e);
                }
            }
        }
    }
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        run.finish_stale(Some("invalidated by watchdog reset mid-run".into()));
        return;
    }
    run.finish(None);
    RUNNING.store(false, Ordering::SeqCst);
}

/// Run generation: bumped by every watchdog reset. See auto_build::RUN_GEN —
/// a run whose generation went stale must not clear the guard or report
/// liveness (a newer run owns them).
static RUN_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Watchdog remediation: invalidate the wedged run and clear the
/// single-flight guard so the next tick can run again.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    RUNNING.store(false, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_off_keep_10g() {
        let c = AutoInfuseConfig::default();
        assert!(!c.enabled);
        assert_eq!(c.keep_grams, 10);
        assert_eq!(c.target_builds, 0, "a new install infuses everything above the reserve");
    }

    #[test]
    fn keep_me_powered_folds_into_infuse_once() {
        let keep_on = KeepPoweredFile { enabled: true, target_builds: 4, reserve_grams: 42.3, interval_secs: 300 };
        // Keep on, Infuse off: Infuse runs Keep's rule.
        let c = migrate_keep(AutoInfuseConfig::default(), Some(&keep_on));
        assert!(c.enabled && c.keep_powered_migrated);
        assert_eq!((c.target_builds, c.keep_grams, c.interval_secs), (4, 43, 300), "the reserve rounds up: never spend below it");
        // Read once: a second pass changes nothing, even with the old file still there.
        let mut off = c.clone();
        off.enabled = false;
        assert_eq!(migrate_keep(off.clone(), Some(&keep_on)), off);
        // Both on: Infuse already infused everything above its reserve.
        let both = migrate_keep(AutoInfuseConfig { enabled: true, ..Default::default() }, Some(&keep_on));
        assert_eq!((both.enabled, both.target_builds, both.keep_grams), (true, 0, 10));
        // Keep off (or no file): nothing but the mark.
        let none = migrate_keep(AutoInfuseConfig::default(), Some(&KeepPoweredFile::default()));
        assert_eq!(none, AutoInfuseConfig { keep_powered_migrated: true, ..Default::default() });
        assert_eq!(migrate_keep(AutoInfuseConfig::default(), None), none);
    }

    #[test]
    fn an_old_infuse_file_reads_with_defaults_for_the_room_rule() {
        let old: AutoInfuseConfig = serde_json::from_str(r#"{"enabled":true,"keep_grams":25,"interval_secs":600}"#).unwrap();
        assert_eq!((old.enabled, old.keep_grams, old.target_builds, old.keep_powered_migrated), (true, 25, 0, false));
        let keep: KeepPoweredFile = serde_json::from_str(r#"{"enabled":true,"target_builds":3,"reserve_grams":5.0,"interval_secs":300}"#).unwrap();
        assert_eq!(keep.target_builds, 3);
    }

    #[test]
    fn the_room_rule_infuses_only_what_the_target_needs_above_the_reserve() {
        // 3 builds of 0.5 kW wanted, 0.2 kW room: 1.3 kW after a 4% cut → 1.36 g.
        assert_eq!(room_grams(200_000.0, 500_000.0, 3, 50.0, 5.0, 0.04), 1.36);
        // Room enough: nothing.
        assert_eq!(room_grams(2_000_000.0, 500_000.0, 3, 50.0, 5.0, 0.04), 0.0);
        // Never below the reserve: 5.5 g held, 5 kept → at most 0.5 g.
        assert_eq!(room_grams(0.0, 500_000.0, 3, 5.5, 5.0, 0.04), 0.5);
        assert_eq!(room_grams(0.0, 500_000.0, 3, 4.0, 5.0, 0.04), 0.0, "under the reserve: nothing to spend");
    }

    #[test]
    fn its_line_is_order_infuse_with_power_as_its_door() {
        let l = infuse_line("infused 1.50g into reactor 3-14".into(), "1-195");
        assert_eq!((l.actor, l.order.as_deref()), (crate::mcp::feed::Actor::Order, Some("Infuse")));
        assert!(l.refs.iter().any(|r| r.id == "1-195"));
    }

    #[test]
    fn reserve_math() {
        // 55 g balance, keep 10 g → infuse 45 g.
        let balance: u64 = 55 * UALPHA_PER_GRAM;
        let keep: u64 = 10 * UALPHA_PER_GRAM;
        assert_eq!(balance.saturating_sub(keep), 45_000_000);
        // balance at/below reserve → nothing.
        assert_eq!((5 * UALPHA_PER_GRAM).saturating_sub(keep), 0);
    }
}
