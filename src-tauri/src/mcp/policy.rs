use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::RwLock;

use crate::game_state::{GameStateSync, GAME_STATE};

const POLICY_FILENAME: &str = "policies.json";

/// A declarative automation policy evaluated on state transitions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Policy {
    pub name: String,
    pub enabled: bool,
    pub config: serde_json::Value,
}

/// All policies persisted to disk.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PolicyStore {
    pub policies: HashMap<String, Policy>,
}

/// Events emitted by the policy engine when a policy triggers.
#[derive(Debug, Clone, Serialize)]
pub struct PolicyEvent {
    pub policy: String,
    pub action: String,
    pub detail: String,
    pub timestamp: f64,
}

/// A refinery the auto_refine policy wants to start a REFINE task on.
///
/// Names the rig and nothing else: what to hash is read from the chain once the
/// rig is switched on for today's step.
#[derive(Debug, Clone)]
pub struct AutoRefine {
    pub struct_id: String,
}

/// Result of evaluating hash-completion policies: events to log plus an optional
/// auto-refine request for the caller to launch.
pub struct HashCompletionOutcome {
    pub events: Vec<PolicyEvent>,
    pub auto_refine: Option<AutoRefine>,
}

/// A combat policy's recommended response to a detected threat. `mode` is the
/// policy's configured posture: "notify" (alert only), "ask" (a structs_ui
/// prompt the human approves before it executes), or "auto" (execute within a
/// charge budget, no prompt). `action` is a concrete (action, args) for the tx
/// path when the engine can compute one; `None` means recommendation-only.
#[derive(Debug, Clone)]
pub struct ThreatResponse {
    pub policy: String,
    pub mode: String,
    pub recommendation: String,
    pub action: Option<(String, serde_json::Value)>,
}

/// Outcome of `assess_threats`: a headline/detail for the real-time alert plus
/// the per-policy recommended responses.
#[derive(Debug, Clone)]
pub struct ThreatAssessment {
    pub headline: String,
    pub detail: String,
    pub responses: Vec<ThreatResponse>,
}

/// Snapshot of state for delta tracking.
#[derive(Debug, Clone, Default)]
pub struct StateSnapshot {
    /// Map of struct_id -> (status, task_in_progress)
    pub struct_states: HashMap<String, (u64, bool)>,
    /// Extractors and refineries: the chain switches one off each time it
    /// finishes its day's step, which is no news.
    pub rigs: std::collections::HashSet<String>,
    pub block_height: u64,
    pub load: f64,
    pub capacity: f64,
    pub stored_ore: f64,
}

impl StateSnapshot {
    pub fn from_game_state(gs: &GameStateSync, has_hash_task: impl Fn(&str) -> bool) -> Self {
        let mut struct_states = HashMap::new();
        for (id, s) in &gs.structs {
            let in_progress = has_hash_task(id);
            struct_states.insert(id.clone(), (s.status, in_progress));
        }
        let rigs = gs
            .structs
            .iter()
            .filter(|(_, s)| gs.struct_types.values().any(|t| t.id == s.struct_type_id && (t.ore_mining_difficulty > 0 || t.ore_refining_difficulty > 0)))
            .map(|(id, _)| id.clone())
            .collect();
        Self {
            struct_states,
            rigs,
            block_height: gs.current_block_height,
            load: gs.total_load(),
            capacity: gs.total_capacity(),
            stored_ore: gs.stored_ore.unwrap_or(0.0),
        }
    }
}

/// The policy engine. Evaluates policies on state transitions.
pub static POLICY_ENGINE: std::sync::LazyLock<RwLock<PolicyEngine>> =
    std::sync::LazyLock::new(|| RwLock::new(PolicyEngine::new()));

pub struct PolicyEngine {
    pub store: PolicyStore,
    pub previous_state: Option<StateSnapshot>,
    pub event_log: Vec<PolicyEvent>,
    pub combat_mode: bool,
    pub last_combat_event_block: u64,
}

impl PolicyEngine {
    pub fn new() -> Self {
        let store = PolicyStore::load();
        // Set defaults if empty
        let mut engine = Self {
            store,
            previous_state: None,
            event_log: Vec::new(),
            combat_mode: false,
            last_combat_event_block: 0,
        };
        engine.ensure_defaults();
        engine
    }

    fn ensure_defaults(&mut self) {
        // Prune dead policies that an older binary may have PERSISTED to the
        // config store. They were advertised but never wired to engine logic;
        // ensure_defaults only adds missing defaults, so without this prune they
        // linger in the saved store and `structs_policy list` keeps showing them.
        for dead in ["never_build_unsafe", "auto_defend", "sequence_retry"] {
            self.store.policies.remove(dead);
        }

        // Only policies the engine actually evaluates are seeded as defaults.
        // (never_build_unsafe / auto_defend / sequence_retry were advertised but
        // never wired up — removed to keep `structs_policy list` honest.)
        let defaults = vec![
            ("auto_refine", true, serde_json::json!({})),
            ("power_alert", true, serde_json::json!({"threshold_pct": 80})),
            // Tier-2 real-time threat alert: fire a native notification + UI toast
            // the instant combat/destruction involving you is detected. On by default.
            ("combat_alert", true, serde_json::json!({})),
            // Master toggle for agent-driven UI. Enabled by default; the human can
            // turn it off via `structs_policy set agent_ui false`.
            ("agent_ui", true, serde_json::json!({})),
            // Standing combat orders — DISABLED by default (they surface advisory
            // alerts when triggered; enable per-policy to opt in). Safety-sensitive.
            ("auto_counterattack", false, serde_json::json!({})),
            ("auto_retreat_if_cmd_below", false, serde_json::json!({"hp": 4})),
            ("auto_rebuild_losses", false, serde_json::json!({})),
            // Rules of engagement — human→agent standing intents the agent reads
            // via structs_intel {query:"intents"}. e.g. {posture, pinned_target}.
            ("rules_of_engagement", false, serde_json::json!({"posture": "defensive"})),
            // Home guard — the primary fleet stays home while the stored-ore pile
            // is worth raiding or power headroom is thin. Leaving home arms OUR
            // raid clock and exposes the Command Ship (every CMD loss on record
            // happened with the fleet away). ON by default: it only blocks
            // primary fleet-move/raid, it never signs anything.
            ("primary_home_guard", true, serde_json::json!({"max_stored_ore": 10.0, "min_headroom_pct": 15.0})),
            // Opt-in: let IMPORTANT event-feed entries auto-open the Team Ops
            // window. OFF by default — the window stays closed unless the player
            // opted in via `structs_policy set board_auto_open true`, no matter
            // how important the event; entries still land in the feed either way.
            ("board_auto_open", false, serde_json::json!({})),
            // Watchdog self-healing: reset wedged loop guards, cancel stalled
            // hash tasks, re-nudge a dead sync tick. ON by default — every
            // remedy is logged to telemetry + the feed, and a native
            // notification fires only when the same remedy fails twice.
            ("watchdog_remediate", true, serde_json::json!({})),
        ];

        for (name, default_enabled, default_config) in defaults {
            if !self.store.policies.contains_key(name) {
                self.store.policies.insert(
                    name.to_string(),
                    Policy {
                        name: name.to_string(),
                        enabled: default_enabled,
                        config: default_config,
                    },
                );
            }
        }
        let _ = self.store.save();
    }

    /// Evaluate all policies against the current vs previous state.
    /// Returns any triggered events.
    pub fn evaluate(&mut self, current: StateSnapshot) -> Vec<PolicyEvent> {
        let mut events = vec![];
        let now = crate::hasher::types::now_millis();

        if let Some(prev) = &self.previous_state {
            // ── Power Alert ──
            if self.is_enabled("power_alert") {
                let threshold = self
                    .store
                    .policies
                    .get("power_alert")
                    .and_then(|p| p.config.get("threshold_pct"))
                    .and_then(|v| v.as_f64())
                    .unwrap_or(80.0);

                if current.capacity > 0.0 {
                    let utilization = current.load / current.capacity * 100.0;
                    let prev_util = if prev.capacity > 0.0 {
                        prev.load / prev.capacity * 100.0
                    } else {
                        0.0
                    };

                    // Alert on crossing the threshold
                    if utilization >= threshold && prev_util < threshold {
                        events.push(PolicyEvent {
                            policy: "power_alert".to_string(),
                            action: "alert".to_string(),
                            detail: format!(
                                "Power utilization crossed {}% — now at {:.0}% ({}/{})",
                                threshold,
                                utilization,
                                crate::mcp::tools::format::format_power(current.load),
                                crate::mcp::tools::format::format_power(current.capacity)
                            ),
                            timestamp: now,
                        });
                    }

                    // Critical alert if offline
                    if current.load > current.capacity && prev.load <= prev.capacity {
                        events.push(PolicyEvent {
                            policy: "power_alert".to_string(),
                            action: "critical".to_string(),
                            detail: "PLAYER OFFLINE — load exceeds capacity! All operations halted."
                                .to_string(),
                            timestamp: now,
                        });
                    }
                }
            }

            // ── Struct state transitions ──
            for (struct_id, &(status, in_progress)) in &current.struct_states {
                let prev_state = prev.struct_states.get(struct_id);

                // Detect: was building (status & 2 == 0), now built (status & 2 != 0)
                if let Some(&(prev_status, _)) = prev_state {
                    if prev_status & 2 == 0 && status & 2 != 0 {
                        events.push(PolicyEvent {
                            policy: "info".to_string(),
                            action: "struct_built".to_string(),
                            detail: format!("Struct {} has finished building", struct_id),
                            timestamp: now,
                        });
                    }

                    // Detect: was online (status & 4 != 0), now offline (status & 4 == 0)
                    if prev_status & 4 != 0 && status & 4 == 0 && status & 32 == 0 && !current.rigs.contains(struct_id) {
                        events.push(PolicyEvent {
                            policy: "info".to_string(),
                            action: "struct_offline".to_string(),
                            detail: format!("Struct {} went offline", struct_id),
                            timestamp: now,
                        });
                    }

                    // Detect: destroyed
                    if prev_status & 32 == 0 && status & 32 != 0 {
                        events.push(PolicyEvent {
                            policy: "info".to_string(),
                            action: "struct_destroyed".to_string(),
                            detail: format!("Struct {} was destroyed!", struct_id),
                            timestamp: now,
                        });
                    }
                }
            }
        }

        // ── Combat Mode ──
        // Check event buffer for recent combat events that actually involve
        // the logged-in player. NATS streams events for the whole guild (and
        // sometimes beyond), so a raid on someone else's planet used to flip
        // combat_mode too — fixed here by filtering on the event subject.
        //
        // Subject pattern produced by webapp listeners is `structs.<entity>.<id>`,
        // e.g. `structs.planet.2-5` for a raid on planet 2-5. We accept the event
        // only when that id matches one of our owned entities (planet, fleet, or
        // any struct).
        {
            use crate::mcp::event_buffer;
            use crate::game_state::GAME_STATE;

            // Snapshot the player's owned-entity IDs once, drop the lock before
            // the iter below — avoids holding it across get_recent's own lock.
            let owned: std::collections::HashSet<String> = {
                let gs = GAME_STATE.read().unwrap();
                let mut s = std::collections::HashSet::new();
                if let Some(p) = &gs.planet_id { s.insert(p.clone()); }
                if let Some(f) = &gs.fleet_id { s.insert(f.clone()); }
                for sid in gs.structs.keys() { s.insert(sid.clone()); }
                s
            };

            let involves_me = |subject: &str| -> bool {
                // Subjects are dot-delimited, and an owned id is always a whole
                // segment — so test every segment. This covers any subject shape
                // (the id is not always last: `structs.planet.<pid>.<player>`)
                // without the substring fallback that used to be here, which
                // claimed every id we happen to be a prefix of: owning `2-422`
                // matched `2-4228`, so someone else's fight read as our combat.
                subject
                    .split('.')
                    .any(|seg| !seg.is_empty() && owned.contains(seg))
            };

            let combat_events = event_buffer::get_recent(20, None, None);
            let has_combat = combat_events.iter().any(|e| {
                matches!(
                    e.category.as_str(),
                    "raid_status" | "struct_attack" | "fleet_arrive"
                ) && involves_me(&e.subject)
            });

            if has_combat {
                self.last_combat_event_block = current.block_height;
                if !self.combat_mode {
                    self.combat_mode = true;
                    crate::game_state::set_sync_interval(3000);
                    events.push(PolicyEvent {
                        policy: "combat_mode".to_string(),
                        action: "activated".to_string(),
                        detail: "Combat detected — sync interval reduced to 3s".to_string(),
                        timestamp: now,
                    });
                }
            } else if self.combat_mode
                && current.block_height > self.last_combat_event_block + 30
            {
                self.combat_mode = false;
                crate::game_state::set_sync_interval(10000);
                events.push(PolicyEvent {
                    policy: "combat_mode".to_string(),
                    action: "deactivated".to_string(),
                    detail: "No combat for 30 blocks — sync interval restored to 10s".to_string(),
                    timestamp: now,
                });
            }
        }

        // Store events in log (single pass — logged exactly once). Mirrored to
        // the persistent telemetry store so policy history survives restarts.
        for event in &events {
            crate::mcp::telemetry::tlog_kv(
                "policy",
                crate::mcp::telemetry::Sev::Info,
                format!("{}: {}", event.policy, event.action),
                serde_json::json!({ "detail": event.detail }),
            );
            self.event_log.push(event.clone());
            if self.event_log.len() > 500 {
                self.event_log.remove(0);
            }
        }

        // Rotate state
        self.previous_state = Some(current);

        events
    }

    /// Tier 1/2 threat assessment. Given the events JUST produced by `evaluate`
    /// plus the fresh game state, decide whether the player is under threat and
    /// what (if anything) each enabled combat policy recommends. Pure + lock-free
    /// of async — the caller (which holds the AppHandle) performs the actual
    /// notification / UI prompt / tx, mirroring the `auto_refine` split.
    pub fn assess_threats(
        &self,
        events: &[PolicyEvent],
        state: &GameStateSync,
    ) -> Option<ThreatAssessment> {
        let combat_started = events
            .iter()
            .any(|e| e.policy == "combat_mode" && e.action == "activated");
        let destroyed: Vec<String> = events
            .iter()
            .filter(|e| e.action == "struct_destroyed")
            .map(|e| e.detail.clone())
            .collect();
        if !combat_started && destroyed.is_empty() {
            return None;
        }

        let mode_of = |name: &str| -> String {
            self.store
                .policies
                .get(name)
                .and_then(|p| p.config.get("mode"))
                .and_then(|v| v.as_str())
                .unwrap_or("ask")
                .to_string()
        };

        let headline = if !destroyed.is_empty() {
            "Struct lost in combat".to_string()
        } else {
            "Combat detected at your position".to_string()
        };
        let mut detail = String::new();
        if combat_started {
            detail.push_str("Hostile activity involves your planet/fleet. ");
        }
        if !destroyed.is_empty() {
            detail.push_str(&destroyed.join("; "));
        }

        let mut responses = vec![];

        // auto_retreat_if_cmd_below — when the Command Ship drops below the HP
        // threshold, recommend pulling the fleet back to the home planet. This is
        // the one concrete, reversible action we can compute from state alone.
        if self.is_enabled("auto_retreat_if_cmd_below") {
            let thr = self
                .store
                .policies
                .get("auto_retreat_if_cmd_below")
                .and_then(|p| p.config.get("hp"))
                .and_then(|v| v.as_f64())
                .unwrap_or(4.0);
            if let Some(cmd) = state.structs.values().find(|s| {
                s.struct_type_name
                    .as_deref()
                    .map(|n| n.contains("Command"))
                    .unwrap_or(false)
            }) {
                if let Some(hp) = cmd.health {
                    if hp < thr {
                        let action = match (&state.fleet_id, &state.planet_id) {
                            (Some(f), Some(p)) => Some((
                                "move_fleet".to_string(),
                                serde_json::json!({ "fleet_id": f, "destination_id": p }),
                            )),
                            _ => None,
                        };
                        responses.push(ThreatResponse {
                            policy: "auto_retreat_if_cmd_below".into(),
                            mode: mode_of("auto_retreat_if_cmd_below"),
                            recommendation: format!(
                                "Command Ship HP {:.0} < {:.0} — retreat the fleet to your home planet.",
                                hp, thr
                            ),
                            action,
                        });
                    }
                }
            }
        }

        // auto_counterattack — recommendation only: the attacker id isn't in the
        // grass stream (no struct_attack), so a counter needs a battle_log/scout
        // lookup the agent performs. We surface the prompt, not an auto-tx.
        if self.is_enabled("auto_counterattack") && combat_started {
            responses.push(ThreatResponse {
                policy: "auto_counterattack".into(),
                mode: mode_of("auto_counterattack"),
                recommendation:
                    "Identify the attacker (structs_intel battle_log / valid_targets) and counter if reachable with charge ready."
                        .into(),
                action: None,
            });
        }

        // auto_rebuild_losses — on a destruction, recommend rebuilding. Concrete
        // type/slot recovery needs the pre-destruction record; surfaced as a prompt.
        if self.is_enabled("auto_rebuild_losses") && !destroyed.is_empty() {
            responses.push(ThreatResponse {
                policy: "auto_rebuild_losses".into(),
                mode: mode_of("auto_rebuild_losses"),
                recommendation: format!("Rebuild what you lost: {}.", destroyed.join("; ")),
                action: None,
            });
        }

        Some(ThreatAssessment { headline, detail, responses })
    }

    /// Evaluate policies triggered by hash task completion.
    /// Called from game_state::notify_hash_complete.
    ///
    /// Returns the events plus, when `auto_refine` should fire, the refinery to
    /// start a REFINE task on. The caller (a Tauri command) performs the actual
    /// task launch since it holds the AppHandle + TaskRegistry — keeping the lock
    /// scope here minimal and the engine free of UI dependencies.
    pub fn evaluate_hash_completion(
        &mut self,
        task_type: &str,
        struct_id: &str,
    ) -> HashCompletionOutcome {
        let mut events = vec![];
        let mut auto_refine: Option<AutoRefine> = None;
        let now = crate::hasher::types::now_millis();

        // Auto-refine: when the player's own MINE completes, take today's refine
        // step too. Harvest does both itself when it runs for this player.
        let harvest = crate::mcp::auto_harvest::get();
        if crate::mcp::types::TaskType::parse(task_type) == Some(crate::mcp::types::TaskType::Mine)
            && self.is_enabled("auto_refine")
            && !(harvest.enabled && harvest.include_primary)
            && GAME_STATE.read().is_ok_and(|g| g.structs.contains_key(struct_id))
        {
            let gs = GAME_STATE.read().unwrap();

            // A built refinery: it is switched off between daily steps, so
            // "online" would find none.
            let refinery = gs.structs.iter().find_map(|(id, s)| {
                let t = gs.struct_types.get(&s.struct_type_id.to_string())?;
                if t.ore_refining_difficulty > 0 && s.status & 2 != 0 && s.status & 32 == 0 {
                    Some(id.clone())
                } else {
                    None
                }
            });

            match refinery {
                Some(refinery_id) if gs.stored_ore.unwrap_or(0.0) > 0.0 => {
                    events.push(PolicyEvent {
                        policy: "auto_refine".to_string(),
                        action: "triggered".to_string(),
                        detail: format!(
                            "Mine step done on {}. Taking today's refine step on {}.",
                            struct_id, refinery_id
                        ),
                        timestamp: now,
                    });
                    auto_refine = Some(AutoRefine {
                        struct_id: refinery_id,
                    });
                }
                Some(refinery_id) => {
                    events.push(PolicyEvent {
                        policy: "auto_refine".to_string(),
                        action: "skipped".to_string(),
                        detail: format!(
                            "Refinery {} has no stored ore to refine yet.",
                            refinery_id
                        ),
                        timestamp: now,
                    });
                }
                None => {
                    events.push(PolicyEvent {
                        policy: "auto_refine".to_string(),
                        action: "skipped".to_string(),
                        detail: format!(
                            "Mine step done on {}, but there is no built Ore Refinery.",
                            struct_id
                        ),
                        timestamp: now,
                    });
                }
            }
        }

        // Log all events (mirrored to persistent telemetry, as in `evaluate`).
        for event in &events {
            crate::mcp::telemetry::tlog_kv(
                "policy",
                crate::mcp::telemetry::Sev::Info,
                format!("{}: {}", event.policy, event.action),
                serde_json::json!({ "detail": event.detail }),
            );
            self.event_log.push(event.clone());
            if self.event_log.len() > 500 {
                self.event_log.remove(0);
            }
        }

        HashCompletionOutcome { events, auto_refine }
    }

    pub fn is_enabled(&self, name: &str) -> bool {
        self.store
            .policies
            .get(name)
            .map(|p| p.enabled)
            .unwrap_or(false)
    }

    /// (enabled, config) for a policy, if present.
    pub fn policy_state(&self, name: &str) -> Option<(bool, serde_json::Value)> {
        self.store
            .policies
            .get(name)
            .map(|p| (p.enabled, p.config.clone()))
    }

    pub fn set_policy(&mut self, name: &str, enabled: bool, config: Option<serde_json::Value>) {
        let policy = self
            .store
            .policies
            .entry(name.to_string())
            .or_insert_with(|| Policy {
                name: name.to_string(),
                enabled,
                config: serde_json::json!({}),
            });
        policy.enabled = enabled;
        if let Some(c) = config {
            policy.config = c;
        }
        let _ = self.store.save();
    }

    pub fn remove_policy(&mut self, name: &str) -> bool {
        let removed = self.store.policies.remove(name).is_some();
        if removed {
            let _ = self.store.save();
        }
        removed
    }
}

// ── Home guard ──

/// Pure rule for `primary_home_guard`: given the primary's stored ore and power
/// numbers plus the policy thresholds, return why the fleet must stay home
/// (None = free to leave). Fleet-away arms our own raid clock; a raid seizes
/// ALL stored ore, so the pile size is the stake we'd be gambling.
pub fn home_guard_reason_from(
    stored_ore: f64,
    total_load: f64,
    total_capacity: f64,
    max_stored_ore: f64,
    min_headroom_pct: f64,
) -> Option<String> {
    if stored_ore > max_stored_ore {
        return Some(format!(
            "stored ore {:.0} exceeds the home-guard limit of {:.0} — a raid seizes ALL stored ore, and sending the fleet out arms our own raid clock. Refine the pile down first (or raise max_stored_ore).",
            stored_ore, max_stored_ore
        ));
    }
    if total_capacity > 0.0 {
        let headroom_pct = (total_capacity - total_load) / total_capacity * 100.0;
        if headroom_pct < min_headroom_pct {
            return Some(format!(
                "power headroom {:.1}% is below the home-guard floor of {:.0}% — dropping offline takes the Command Ship offline and makes the planet raidable.",
                headroom_pct, min_headroom_pct
            ));
        }
    }
    None
}

/// If the `primary_home_guard` policy is enabled and currently binding, returns
/// the human-readable reason the PRIMARY fleet must not leave home (raid or
/// fleet-move away). Vplayer actions are unaffected — expendable raiders are
/// the intended offense. Returns None when the policy is off or satisfied.
pub fn home_guard_block_reason() -> Option<String> {
    let (max_ore, min_headroom) = {
        let engine = POLICY_ENGINE.read().ok()?;
        match engine.policy_state("primary_home_guard") {
            Some((true, cfg)) => (
                cfg.get("max_stored_ore").and_then(|v| v.as_f64()).unwrap_or(10.0),
                cfg.get("min_headroom_pct").and_then(|v| v.as_f64()).unwrap_or(15.0),
            ),
            _ => return None,
        }
    };
    let (stored_ore, load, capacity) = {
        let gs = GAME_STATE.read().ok()?;
        (gs.stored_ore.unwrap_or(0.0), gs.total_load(), gs.total_capacity())
    };
    home_guard_reason_from(stored_ore, load, capacity, max_ore, min_headroom)
        .map(|r| format!("primary_home_guard: {}", r))
}

// ── Tauri Command ──

#[tauri::command]
pub async fn list_policies() -> Result<serde_json::Value, String> {
    let engine = POLICY_ENGINE.read().map_err(|e| e.to_string())?;
    let mut policies = serde_json::Map::new();
    for (name, policy) in &engine.store.policies {
        policies.insert(
            name.clone(),
            serde_json::json!({
                "enabled": policy.enabled,
                "config": policy.config,
            }),
        );
    }
    Ok(serde_json::json!(policies))
}

impl PolicyStore {
    fn config_path() -> Option<PathBuf> {
        dirs::config_dir().map(|d| d.join("structs-app").join(POLICY_FILENAME))
    }

    pub fn load() -> Self {
        let Some(path) = Self::config_path() else {
            return Self::default();
        };
        crate::mcp::config_store::load_or_default(&path)
    }

    pub fn save(&self) -> Result<(), String> {
        let path = Self::config_path().ok_or("Could not determine config directory")?;
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        crate::mcp::config_store::write_state(&path, json.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_guard_blocks_on_big_pile() {
        let r = home_guard_reason_from(134.0, 100.0, 400.0, 10.0, 15.0);
        assert!(r.is_some());
        assert!(r.unwrap().contains("stored ore 134"));
    }

    #[test]
    fn home_guard_blocks_on_thin_headroom() {
        // 96% utilization → 4% headroom < 15% floor
        let r = home_guard_reason_from(0.0, 384.0, 400.0, 10.0, 15.0);
        assert!(r.is_some());
        assert!(r.unwrap().contains("power headroom"));
    }

    #[test]
    fn home_guard_clear_when_lean_and_powered() {
        assert!(home_guard_reason_from(5.0, 100.0, 400.0, 10.0, 15.0).is_none());
        // zero capacity (state not synced yet) must not false-positive on headroom
        assert!(home_guard_reason_from(0.0, 0.0, 0.0, 10.0, 15.0).is_none());
    }
}
