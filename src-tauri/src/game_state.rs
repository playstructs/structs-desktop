use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::RwLock;

/// Synced subset of the webapp's gameState, pushed from JS to Rust periodically.
/// The MCP server reads this to auto-fill parameters like block_start and difficulty_target.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GameStateSync {
    pub current_block_height: u64,
    pub player_id: Option<String>,
    pub planet_id: Option<String>,
    pub fleet_id: Option<String>,
    pub wallet_address: Option<String>,
    pub player_name: Option<String>,
    pub guild_id: Option<String>,
    pub alpha: Option<f64>,
    pub ore: Option<f64>,
    pub stored_ore: Option<f64>,
    pub load: Option<f64>,
    pub structs_load: Option<f64>,
    pub capacity: Option<f64>,
    pub capacity_secondary: Option<f64>,
    /// Last action block height — used to calculate charge
    pub last_action_block_height: Option<u64>,
    /// Fleet status: "onStation" or "away"
    pub fleet_status: Option<String>,
    /// Remaining ore on current planet
    pub planet_ore: Option<f64>,
    /// Map of struct_id -> StructInfo
    pub structs: HashMap<String, StructInfo>,
    /// Map of struct_type_id -> StructTypeInfo
    pub struct_types: HashMap<String, StructTypeInfo>,
}

/// Milliwatts per watt. The chain counts power in MILLIWATTS; the webapp's
/// player and struct-type figures (`load`, `structs_load`, `capacity`,
/// `connection_capacity`, `passive_draw`, `build_draw`) are divided by its
/// ENERGY precision (1000) into WATTS before the game window pushes them here
/// (the Guild API keeps the raw milliwatts beside them as `*_p`).
pub const MW_PER_W: f64 = 1000.0;

impl GameStateSync {
    /// Bring the webapp's WATT figures to the chain's MILLIWATTS, once, at the
    /// boundary. Every Rust reader — the ops board, the dashboard, the power
    /// guards, the Needs-you sizing, the unit ladder in `format_power` — reads
    /// these fields as milliwatts, like every other power number in the app.
    /// Stored as watts, the board printed the primary's 141.0 MW as
    /// "141.01KW", and draw guards compared watts against milliwatt headroom.
    pub fn into_milliwatts(mut self) -> Self {
        let up = |v: Option<f64>| v.map(|w| (w * MW_PER_W).round());
        self.load = up(self.load);
        self.structs_load = up(self.structs_load);
        self.capacity = up(self.capacity);
        self.capacity_secondary = up(self.capacity_secondary);
        for t in self.struct_types.values_mut() {
            t.passive_draw = up(t.passive_draw);
            // The build draw too: the mirror's `build_headroom`, the power
            // outlook and the build preview weigh it against milliwatt load.
            // Only the watt figure is multiplied; one already in milliwatts
            // (`build_draw_mw`) is taken as it is, and wins when both came.
            t.build_draw = t.build_draw_mw.take().or_else(|| t.build_draw.map(|w| w.saturating_mul(MW_PER_W as u64)));
        }
        self
    }

    /// Total load = load (allocated out) + structs_load (struct consumption)
    pub fn total_load(&self) -> f64 {
        self.load.unwrap_or(0.0) + self.structs_load.unwrap_or(0.0)
    }

    /// Total capacity = capacity (personal) + capacity_secondary (substation)
    pub fn total_capacity(&self) -> f64 {
        self.capacity.unwrap_or(0.0) + self.capacity_secondary.unwrap_or(0.0)
    }

    /// Calculate current charge (1 per block since last action)
    pub fn get_charge(&self) -> u64 {
        if self.current_block_height == 0 {
            return 0;
        }
        match self.last_action_block_height {
            Some(last) if last < self.current_block_height => {
                self.current_block_height - (last + 1)
            }
            _ => 0,
        }
    }

    /// Estimate blocks until target charge is reached
    pub fn blocks_until_charge(&self, target: u64) -> u64 {
        let current = self.get_charge();
        if current >= target {
            0
        } else {
            target - current
        }
    }

    /// Check if a struct type has reached its per-player limit
    pub fn count_structs_of_type(&self, type_name: &str) -> usize {
        self.structs
            .values()
            .filter(|s| {
                s.struct_type_name
                    .as_deref()
                    .map(|n| n.eq_ignore_ascii_case(type_name))
                    .unwrap_or(false)
                    && s.status & 32 == 0 // not destroyed
            })
            .count()
    }

    /// Struct types limited to 1 per player
    pub fn is_limited_type(type_name: &str) -> bool {
        matches!(
            type_name.to_lowercase().as_str(),
            "command ship"
                | "ore extractor"
                | "ore refinery"
                | "field generator"
                | "continental power plant"
                | "world engine"
                | "planetary defense cannon"
                | "jamming satellite"
        )
    }

    /// Get the difficulty target for a given struct and task type.
    pub fn get_difficulty_for_struct(&self, struct_id: &str, task_type: &str) -> Option<u64> {
        let struct_info = self.structs.get(struct_id)?;
        let struct_type = self.struct_types.get(&struct_info.struct_type_id.to_string())?;
        use crate::mcp::types::TaskType;
        match TaskType::parse(task_type)? {
            TaskType::Build => Some(struct_type.build_difficulty),
            TaskType::Mine => Some(struct_type.ore_mining_difficulty),
            TaskType::Refine => Some(struct_type.ore_refining_difficulty),
            TaskType::Raid => None,
        }
    }

    /// Get struct type name for a given struct
    pub fn get_struct_type_name(&self, struct_id: &str) -> Option<String> {
        let struct_info = self.structs.get(struct_id)?;
        let struct_type = self.struct_types.get(&struct_info.struct_type_id.to_string())?;
        Some(struct_type.name.clone())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StructInfo {
    pub id: String,
    pub struct_type_id: u64,
    pub struct_type_name: Option<String>,
    pub owner: String,
    pub status: u64,
    pub location_type: Option<String>,
    pub location_id: Option<String>,
    pub operating_ambit: Option<String>,
    pub health: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StructTypeInfo {
    pub id: u64,
    pub name: String,
    pub category: Option<String>,
    pub build_difficulty: u64,
    pub ore_mining_difficulty: u64,
    pub ore_refining_difficulty: u64,
    pub passive_draw: Option<f64>,
    pub max_health: Option<f64>,
    // Per-action charge costs (from the chain's StructType record). All optional
    // so a sync that predates these fields degrades gracefully to fallbacks.
    #[serde(default)]
    pub build_charge: Option<u64>,
    #[serde(default)]
    pub activate_charge: Option<u64>,
    #[serde(default)]
    pub move_charge: Option<u64>,
    #[serde(default)]
    pub defend_change_charge: Option<u64>,
    #[serde(default)]
    pub stealth_activate_charge: Option<u64>,
    #[serde(default)]
    pub ore_mining_charge: Option<u64>,
    #[serde(default)]
    pub ore_refining_charge: Option<u64>,
    #[serde(default)]
    pub primary_weapon_charge: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_charge: Option<u64>,
    // Combat targeting bitmasks (Water=2, Land=4, Air=8, Space=16).
    #[serde(default)]
    pub possible_ambit: Option<u64>,
    /// v0.21.0: may this type be REGISTERED as a defender (block/counter)?
    /// Fleet types ship true, planetary types false. Optional so a pre-0.21
    /// sync degrades to the category heuristic instead of breaking.
    #[serde(default)]
    pub can_defend: Option<bool>,
    #[serde(default)]
    pub primary_weapon_ambits: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_ambits: Option<u64>,
    // Combat math fields (for the ruleset matrix + damage simulator). All optional.
    #[serde(default)]
    pub primary_weapon: Option<String>,
    #[serde(default)]
    pub primary_weapon_control: Option<String>,
    #[serde(default)]
    pub primary_weapon_shots: Option<u64>,
    #[serde(default)]
    pub primary_weapon_damage: Option<u64>,
    #[serde(default)]
    pub primary_weapon_recoil_damage: Option<u64>,
    #[serde(default)]
    pub primary_weapon_shot_success_numerator: Option<u64>,
    #[serde(default)]
    pub primary_weapon_shot_success_denominator: Option<u64>,
    #[serde(default)]
    pub primary_weapon_guaranteed_shots: Option<u64>,
    #[serde(default)]
    pub primary_weapon_blockable: Option<bool>,
    #[serde(default)]
    pub primary_weapon_counterable: Option<bool>,
    #[serde(default)]
    pub secondary_weapon: Option<String>,
    #[serde(default)]
    pub secondary_weapon_control: Option<String>,
    #[serde(default)]
    pub secondary_weapon_shots: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_damage: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_recoil_damage: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_shot_success_numerator: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_shot_success_denominator: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_guaranteed_shots: Option<u64>,
    #[serde(default)]
    pub secondary_weapon_blockable: Option<bool>,
    #[serde(default)]
    pub secondary_weapon_counterable: Option<bool>,
    #[serde(default)]
    pub counter_attack: Option<u64>,
    #[serde(default)]
    pub counter_attack_same_ambit: Option<u64>,
    #[serde(default)]
    pub attack_reduction: Option<u64>,
    /// Can attacks made BY this struct be countered at all?
    ///
    /// Struct-level, and it OVERRIDES the per-weapon `*_counterable` flags.
    /// Mobile Artillery declares `attackCounterable: false` while its primary
    /// declares `primaryWeaponCounterable: true`; measured live, the struct-level
    /// flag wins — it shot a surviving same-ambit Tank and took no counter at
    /// all, where a Tank doing the same took 1. That makes it the only hull that
    /// can grind a defended target without attrition (`indirectCombatModule`).
    #[serde(default)]
    pub attack_counterable: Option<bool>,
    #[serde(default)]
    pub post_destruction_damage: Option<u64>,
    #[serde(default)]
    pub has_stealth_system: Option<bool>,
    // ── Defensive / evasion model ──
    // The chain exposes evasion as two rates keyed on the INCOMING weapon's
    // control. e.g. the Battleship's signalJamming is guided 2/3 (66% miss vs
    // guided) and unguided 0/0 (no effect). Without these the simulator treated
    // every shot as landing, which is why guided attacks kept underperforming.
    #[serde(default)]
    pub unit_defenses: Option<String>,
    #[serde(default)]
    pub guided_defensive_success_rate_numerator: Option<u64>,
    #[serde(default)]
    pub guided_defensive_success_rate_denominator: Option<u64>,
    #[serde(default)]
    pub unguided_defensive_success_rate_numerator: Option<u64>,
    #[serde(default)]
    pub unguided_defensive_success_rate_denominator: Option<u64>,
    // Armour-piercing weapons ignore the target's attack_reduction.
    #[serde(default)]
    pub primary_weapon_armour_piercing: Option<bool>,
    #[serde(default)]
    pub secondary_weapon_armour_piercing: Option<bool>,
    // Planetary layer: `lowOrbitBallisticInterceptorNetwork` (Jamming Satellite)
    // gives the whole planet a compounding evade chance vs GUIDED ordnance only.
    #[serde(default)]
    pub planetary_defenses: Option<String>,
    #[serde(default)]
    pub planetary_shield_contribution: Option<u64>,
    /// True on the Command Ship: destroying it while its fleet is away ends the
    /// raid (`attackerDefeated`). The authoritative marker for a decapitation
    /// target — preferred over hardcoding struct type "1".
    #[serde(default)]
    pub trigger_raid_defeat_by_destruction: Option<bool>,
    #[serde(default)]
    pub movable: Option<bool>,

    // ── Cheatsheet copy ──
    // Human-written labels and descriptions for each ability, synced from the
    // game window. They live only on the Guild API's `/struct/type` record,
    // which requires a logged-in session, so the window is the sole path by
    // which they can reach anything else in the app. All optional: an app that
    // has not synced yet must degrade to the enum names, not to "undefined".
    #[serde(default)]
    pub class_name: Option<String>,
    #[serde(default)]
    pub class_abbreviation: Option<String>,
    #[serde(default)]
    pub default_cosmetic_model_number: Option<String>,
    #[serde(default)]
    pub default_cosmetic_name: Option<String>,
    /// The build draw. Pushed by the game window as WATTS (the Guild API's
    /// snake_case `build_draw`); milliwatts once `into_milliwatts` has run.
    #[serde(default)]
    pub build_draw: Option<u64>,
    /// The build draw when its source gave MILLIWATTS (the Guild API's raw
    /// `build_draw_p`, or the chain's camelCase `buildDraw`): taken as it is,
    /// never multiplied. Folded into `build_draw` by `into_milliwatts`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub build_draw_mw: Option<u64>,
    #[serde(default)]
    pub generating_rate: Option<u64>,
    #[serde(default)]
    pub primary_weapon_label: Option<String>,
    #[serde(default)]
    pub primary_weapon_description: Option<String>,
    #[serde(default)]
    pub secondary_weapon_label: Option<String>,
    #[serde(default)]
    pub secondary_weapon_description: Option<String>,
    #[serde(default)]
    pub passive_weaponry: Option<String>,
    #[serde(default)]
    pub passive_weaponry_label: Option<String>,
    #[serde(default)]
    pub passive_weaponry_description: Option<String>,
    #[serde(default)]
    pub unit_defenses_label: Option<String>,
    #[serde(default)]
    pub unit_defenses_description: Option<String>,
    #[serde(default)]
    pub ore_reserve_defenses: Option<String>,
    #[serde(default)]
    pub ore_reserve_defenses_label: Option<String>,
    #[serde(default)]
    pub ore_reserve_defenses_description: Option<String>,
    #[serde(default)]
    pub planetary_defenses_label: Option<String>,
    #[serde(default)]
    pub planetary_defenses_description: Option<String>,
    #[serde(default)]
    pub planetary_mining: Option<String>,
    #[serde(default)]
    pub planetary_refinery: Option<String>,
    #[serde(default)]
    pub power_generation: Option<String>,
    #[serde(default)]
    pub drive_label: Option<String>,
    #[serde(default)]
    pub drive_description: Option<String>,
}

/// Global synced game state, protected by RwLock for concurrent access
/// from both Tauri commands (write) and MCP server (read).
pub static GAME_STATE: std::sync::LazyLock<RwLock<GameStateSync>> =
    std::sync::LazyLock::new(|| {
        let mut gs = GameStateSync::default();
        if crate::console_review::root().is_some() { return RwLock::new(gs); }
        // Load persisted player ID so it's available before first JS sync
        if let Some(path) = dirs::config_dir().map(|d| d.join("structs-app").join("last_player.txt")) {
            if let Ok(pid) = std::fs::read_to_string(&path) {
                let pid = pid.trim().to_string();
                if !pid.is_empty() {
                    eprintln!("[Structs Sync] Loaded persisted player ID: {}", pid);
                    gs.player_id = Some(pid);
                }
            }
        }
        RwLock::new(gs)
    });


/// Replace the webapp's copy of the primary's structs and grid figures with
/// the trusted perception snapshot's, when it has the player. The webapp's
/// gameState is fed by the same GRASS stream but kept by different code, and
/// fifteen readers (policy, dashboard, strike, intel, the energy card…) read
/// GAME_STATE — so they read what the snapshot says, not a parallel belief.
/// Untrusted snapshot, or a player it does not know: the webapp's push stands.
/// Struct-type data (names, draw, max health) stays the webapp's: the
/// snapshot does not hold types.
pub fn overlay_from_snapshot(state: &mut GameStateSync) {
    let Some(pid) = state.player_id.clone().filter(|p| !p.is_empty()) else { return };
    if !crate::mcp::perception::trusted() {
        return;
    }
    let types = state.struct_types.clone();
    let overlay = crate::mcp::perception::with_snapshot(|s| {
        s.player_row(&pid)?;
        let structs: HashMap<String, StructInfo> = s
            .struct_list_rows(None, Some(&pid))
            .into_iter()
            // The webapp drops a struct once it is destroyed; so does this.
            .filter(|r| r.get("is_destroyed").and_then(|v| v.as_bool()) != Some(true))
            .filter_map(|r| {
                let id = r.get("id")?.as_str()?.to_string();
                let type_id = r.get("type").and_then(|t| t.as_str().map(String::from).or_else(|| t.as_u64().map(|n| n.to_string())))?;
                let text = |k: &str| r.get(k).and_then(|v| v.as_str()).filter(|v| !v.is_empty()).map(String::from);
                Some((
                    id.clone(),
                    StructInfo {
                        id,
                        struct_type_id: type_id.parse().unwrap_or(0),
                        struct_type_name: types.get(&type_id).map(|t| t.name.clone()),
                        owner: pid.clone(),
                        status: r.get("status").and_then(|v| v.as_u64()).unwrap_or(0),
                        location_type: text("location_type"),
                        location_id: text("location_id"),
                        operating_ambit: text("operating_ambit"),
                        health: r.get("health").and_then(|v| v.as_f64()),
                    },
                ))
            })
            .collect();
        let g = |k: &str| s.grid_attr(&pid, k);
        Some((structs, g("capacity"), g("load"), g("structsLoad"), g("lastAction")))
    })
    .flatten();
    let Some((structs, capacity, load, structs_load, last_action)) = overlay else { return };
    state.structs = structs;
    // Grid values are milliwatts on the chain, as these fields are by now.
    if let Some(v) = capacity { state.capacity = Some(v as f64); }
    if let Some(v) = load { state.load = Some(v as f64); }
    if let Some(v) = structs_load { state.structs_load = Some(v as f64); }
    if let Some(v) = last_action { state.last_action_block_height = Some(v); }
}

// ── Tauri Command ──

static SYNC_LOGGED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub async fn sync_game_state(
    state: GameStateSync,
    // Used by the Tier-1/2 autonomous threat responder below (notify / prompt / tx).
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    // Watts from the webapp, milliwatts from here on (see `into_milliwatts`).
    let mut state = state.into_milliwatts();
    // The webapp's gameState is a second copy of the world; where the trusted
    // snapshot knows the player, ITS figures win, so every reader of
    // GAME_STATE agrees with the loops, verify and the windows.
    overlay_from_snapshot(&mut state);
    // Liveness heartbeat for the watchdog — a stalled sync starves every loop.
    crate::mcp::watchdog::note_sync_ran();
    if !SYNC_LOGGED.swap(true, std::sync::atomic::Ordering::Relaxed) {
        eprintln!(
            "[Structs Sync] Connected: player={:?}, block={}, structs={}, types={}",
            state.player_id, state.current_block_height, state.structs.len(), state.struct_types.len()
        );
        // Persist player ID so it's available immediately on next launch
        if let Some(pid) = &state.player_id {
            let _ = std::fs::create_dir_all(
                dirs::config_dir()
                    .map(|d| d.join("structs-app"))
                    .unwrap_or_default(),
            );
            if let Some(path) = dirs::config_dir().map(|d| d.join("structs-app").join("last_player.txt")) {
                let _ = std::fs::write(&path, pid);
            }
        }
    }

    // Player-follows-guild reconciler: if the player's guild (chain-verified)
    // differs from the active infrastructure config, silently switch and
    // reload. Cheap fast path — spawns async LCD verification only on
    // mismatch or slow backstop cadence.
    crate::guild_directory::note_player_guild(
        app_handle.clone(),
        state.guild_id.clone(),
        state.player_id.clone(),
    );

    // Evaluate policies on state transition. Collect events outside the lock so
    // we can push autonomous UI directives without holding the engine write lock
    // across an await.
    let events = {
        use crate::mcp::policy::{StateSnapshot, POLICY_ENGINE};
        let snapshot = StateSnapshot::from_game_state(&state, |_struct_id| false);
        match POLICY_ENGINE.write() {
            Ok(mut engine) => engine.evaluate(snapshot),
            Err(_) => Vec::new(),
        }
    };
    for event in &events {
        eprintln!(
            "[Structs Policy] {} — {} — {}",
            event.policy, event.action, event.detail
        );
        // Pipe into the Team Ops feed. Power problems are the silent
        // planet-opener (offline CMD ⇒ raidable), so they rate Important.
        let sev = if event.policy == "power_alert" && event.action.contains("critical") {
            crate::mcp::feed::Severity::Important
        } else {
            crate::mcp::feed::Severity::Notice
        };
        let primary = GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
        crate::mcp::feed::report(policy_line(&event.policy, &event.action, &event.detail, sev, &primary));
    }

    // ── Tier 1/2 autonomous threat response ──
    // When this tick's events signal combat/destruction involving us, assess the
    // threat against the enabled combat policies (lock-free), then act with the
    // AppHandle: Tier 2 = fire a real-time native notification + UI toast; Tier 1
    // = per-policy response — "auto" submits the tx within budget, "ask" pops a
    // structs_ui approval prompt and submits only on approval, "notify" just alerts.
    // (Discrete event triggers — combat_mode/activated, struct_destroyed — are
    // emitted once, so this is naturally debounced and won't spam each sync tick.)
    let assessment = {
        use crate::mcp::policy::POLICY_ENGINE;
        POLICY_ENGINE
            .read()
            .ok()
            .and_then(|engine| engine.assess_threats(&events, &state))
    };

    // An account switch in the game window must re-scope everything keyed by
    // the signed-in player (the virtual-player registry); detect it here, act
    // after the lock is released.
    let new_pid = state.player_id.clone();
    let account_changed = {
        let prev = GAME_STATE.read().ok().and_then(|g| g.player_id.clone());
        new_pid.is_some() && prev != new_pid
    };
    {
        let mut gs = GAME_STATE.write().map_err(|e| e.to_string())?;
        // The webview's copy of the head is a ~10 s poll; the block heartbeat
        // has usually moved it on since (`note_block`). Never rewind it.
        let live = gs.current_block_height;
        *gs = state;
        if gs.current_block_height < live {
            gs.current_block_height = live;
        }
    }
    crate::chain_clock::note(GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0));
    if account_changed {
        crate::mcp::virtual_players::rescope_to_current();
    }

    if let Some(assess) = assessment {
        let combat_alert_on = {
            use crate::mcp::policy::POLICY_ENGINE;
            POLICY_ENGINE.read().map(|e| e.is_enabled("combat_alert")).unwrap_or(false)
        };
        // Tier 2 — real-time alert (native notification + in-app toast), plus an
        // IMPORTANT feed entry (auto-opens the Team Ops window so the player
        // actually sees it — the feed is invisible while that window is closed).
        if combat_alert_on {
            let title = format!("⚠ Structs: {}", assess.headline);
            let body = if assess.detail.is_empty() {
                "Open Structs to respond.".to_string()
            } else {
                assess.detail.clone()
            };
            // Where a click goes: the fleet while it is away (that is where
            // the fight is), the home planet otherwise.
            let target = GAME_STATE.read().ok().and_then(|g| {
                crate::notifications::primary_target(g.planet_id.as_deref(), g.fleet_id.as_deref(), g.fleet_status.as_deref())
            });
            crate::notifications::notify_on_target("combat_alert", &title, &body, target.as_deref());
            // No main-window toast: the native notification above + this
            // Important feed entry (which can auto-open the Team Ops window if
            // the player opted in) are the alert surfaces. Agent/automation
            // visuals never overlay the game view.
            crate::mcp::feed::report(threat_line(&format!("{} — {}", assess.headline, assess.detail), target.as_deref()));
        }
        // Tier 1 — per-policy response.
        for r in assess.responses {
            match r.mode.as_str() {
                "auto" => {
                    if let Some((action, args)) = r.action.clone() {
                        let app_a = app_handle.clone();
                        let pol = r.policy.clone();
                        tokio::spawn(async move {
                            // Through tx_retry, not tx_queue directly: an
                            // autonomous combat action must land in the
                            // tx_attempts ledger and feed the AIMD controller
                            // like every other loop-issued transaction.
                            let ctx = format!("policy:{pol}");
                            match crate::mcp::tx_retry::submit_with_retry(&app_a, &action, args, &ctx).await {
                                Ok(r) if r.success => {
                                    eprintln!("[Structs Auto] {} auto-response submitted", pol)
                                }
                                Ok(r) => eprintln!(
                                    "[Structs Auto] {} auto-response rejected: {}",
                                    pol,
                                    r.error.unwrap_or_else(|| "unknown".into())
                                ),
                                Err(e) => eprintln!("[Structs Auto] {} auto-response failed: {}", pol, e),
                            }
                        });
                    }
                }
                "ask" => {
                    let app_p = app_handle.clone();
                    let pol = r.policy.clone();
                    let rec = r.recommendation.clone();
                    let act = r.action.clone();
                    tokio::spawn(async move {
                        let comp = serde_json::json!({
                            "kind": "dialogue",
                            "title": format!("Agent · {}", pol),
                            "message": rec,
                            "buttons": [
                                {"label": "Approve", "value": "approve"},
                                {"label": "Dismiss", "value": "dismiss"}
                            ]
                        });
                        match crate::mcp::ui_bridge::show_ui(&app_p, "prompt", comp, Some(120)).await {
                            Ok(crate::mcp::ui_bridge::UiOutcome::Answered(v))
                                if v.as_str() == Some("approve") =>
                            {
                                if let Some((action, args)) = act {
                                    let ctx = format!("policy:{pol}");
                                    let _ = crate::mcp::tx_retry::submit_with_retry(&app_p, &action, args, &ctx).await;
                                }
                            }
                            _ => {}
                        }
                    });
                }
                _ => { /* "notify" — covered by the Tier-2 alert above */ }
            }
        }
    }

    // ── Tier 2, team coverage ──
    // The assessment above only sees the PRIMARY player (GAME_STATE). The bait
    // fleet — every virtual player — is the most likely attack target, so scan
    // the grass buffer against the whole team's planets/fleets each tick and fire
    // a native notification + toast when a vplayer is hit. Cheap: team ownership
    // is cached after the first resolve; the buffer scan is in-memory. A persistent
    // high-water mark debounces (first tick only baselines; alerts only on new hits).
    {
        use crate::mcp::policy::POLICY_ENGINE;
        static TEAM_HW: std::sync::LazyLock<std::sync::Mutex<f64>> =
            std::sync::LazyLock::new(|| std::sync::Mutex::new(0.0));
        let combat_alert_on = POLICY_ENGINE
            .read()
            .map(|e| e.is_enabled("combat_alert"))
            .unwrap_or(false);
        if combat_alert_on {
            let since = *TEAM_HW.lock().unwrap();
            let (hw, groups) = crate::mcp::tools::events::poll_team_threats_by_planet(since).await;
            *TEAM_HW.lock().unwrap() = hw;
            // One alert PER PLANET (most urgent first, at most three a tick),
            // so a click opens the Map Viewer on the planet it names rather
            // than on whichever of several was listed first. Everything
            // still lands in the feed, each row with its own door.
            for (planet, lines) in groups.into_iter().take(3) {
                let n = lines.len();
                let body = lines.into_iter().take(6).collect::<Vec<_>>().join("; ");
                let title = match &planet {
                    Some(p) => format!("⚠ Structs: {} team threat(s) at planet {}", n, p),
                    None => format!("⚠ Structs: {} team threat(s) detected", n),
                };
                crate::notifications::notify_on_target("team_threat", &title, &body, planet.as_deref());
                // Vplayer info stays OUT of the main game window: pipe it into
                // the Team Ops feed instead (Important ⇒ the window auto-opens).
                crate::mcp::feed::report(threat_line(&format!("{} team threat(s): {}", n, body), planet.as_deref()));
            }
        }
    }

    // ── The automation loops ── one scheduler decides which run on this tick,
    // in priority order (combat first), skipping need-gated loops that have
    // nothing due. See mcp::schedule.
    crate::mcp::schedule::on_sync(&app_handle);
    // The companion draws from what those loops just did, so it is told
    // after them rather than polling for it.
    crate::mcp::companion::push(&app_handle);
    crate::mcp::onboarding::resume_history_ticker();
    Ok(())
}

// ── Sync Interval Control ──

static SYNC_INTERVAL_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(10000);

#[tauri::command]
pub async fn get_sync_interval() -> Result<u64, String> {
    Ok(SYNC_INTERVAL_MS.load(std::sync::atomic::Ordering::Relaxed))
}

pub fn set_sync_interval(ms: u64) {
    let clamped = ms.clamp(2000, 30000);
    SYNC_INTERVAL_MS.store(clamped, std::sync::atomic::Ordering::Relaxed);
}

/// Snapshot of the current sync interval for non-async callers (e.g. the
/// Rust-driven sync-tick loop). Returns the same value as `get_sync_interval`.
/// A `block` heartbeat frame from GRASS: the chain's head, NOW. Charge is
/// `height − (lastAction + 1)` everywhere it is computed (roster, snapshots,
/// loop gating), and it used to move only when the game window's ~10 s state
/// push landed — so every battery stepped in ten-second lurches and a loop
/// could judge charge against a head up to two blocks stale. The heartbeat
/// is per block; this keeps the head on it.
pub fn note_block(height: u64) {
    if height == 0 {
        return;
    }
    if let Ok(mut gs) = GAME_STATE.write() {
        if height > gs.current_block_height {
            gs.current_block_height = height;
        } else {
            return;
        }
    }
    crate::chain_clock::note(height);
}

pub fn current_sync_interval_ms() -> u64 {
    SYNC_INTERVAL_MS.load(std::sync::atomic::Ordering::Relaxed)
}

// ── Hash Completion Notification ──

#[tauri::command]
pub async fn notify_hash_complete(
    struct_id: String,
    task_type: String,
    app_handle: tauri::AppHandle,
    registry: tauri::State<'_, std::sync::Arc<crate::hasher::types::TaskRegistry>>,
) -> Result<(), String> {
    use crate::mcp::policy::POLICY_ENGINE;

    eprintln!("[Structs Auto] Hash complete: {} {}", task_type, struct_id);

    // Evaluate inside a tight lock scope, then release before launching any task.
    let auto_refine = {
        if let Ok(mut engine) = POLICY_ENGINE.write() {
            let outcome = engine.evaluate_hash_completion(&task_type, &struct_id);
            for event in &outcome.events {
                eprintln!(
                    "[Structs Policy] {} — {} — {}",
                    event.policy, event.action, event.detail
                );
            }
            outcome.auto_refine
        } else {
            None
        }
    };

    // auto_refine: start the REFINE hash task now that we hold AppHandle + registry.
    if let Some(req) = auto_refine {
        // Never stomp a refine already in flight on this refinery.
        // `start_hash_task_core` CANCELS any task sharing the struct id, so
        // without this guard a completing MINE would kill a live REFINE (e.g.
        // one auto_harvest started when include_primary is on) and restart it.
        // Completed tasks linger in the registry — those we do re-issue.
        if let Some(t) = registry.tasks.get(&req.struct_id) {
            if matches!(
                t.snapshot().status.as_str(),
                "running" | "waiting" | "starting"
            ) {
                eprintln!(
                    "[Structs Auto] auto_refine skipped {} — a refine is already in flight",
                    req.struct_id
                );
                return Ok(());
            }
        }

        // Anchor the proof on the PLANET's shared refine clock, read fresh from
        // the chain. The current block height is NOT a valid anchor — the prefix
        // is {structId}REFINE{blockStartOreRefine}NONCE and the chain rejects
        // anything else. Since chain v0.21.0 that clock belongs to the planet,
        // not the refinery, whose own field now permanently reads 0 (mirrors
        // tools::action::action_refine).
        let client = crate::mcp::cosmos_client::CosmosClient::new();
        let planet_id = match client.entity("struct", &req.struct_id).await {
            // A planetary rig's locationId IS its planet id.
            Ok(v) => v
                .get("Struct")
                .and_then(|s| s.get("locationId"))
                .and_then(|l| l.as_str())
                .map(str::to_string),
            Err(e) => {
                eprintln!(
                    "[Structs Auto] auto_refine lookup failed for {}: {}",
                    req.struct_id, e
                );
                return Ok(());
            }
        };
        let Some(planet_id) = planet_id else {
            eprintln!(
                "[Structs Auto] auto_refine skipped {} — no planet location",
                req.struct_id
            );
            return Ok(());
        };
        let block_height = match client.entity("planet", &planet_id).await {
            Ok(p) => crate::mcp::loop_util::planet_ore_anchor(Some(&p), crate::mcp::types::TaskType::Refine),
            Err(e) => {
                eprintln!(
                    "[Structs Auto] auto_refine planet lookup failed for {}: {}",
                    planet_id, e
                );
                return Ok(());
            }
        };
        if block_height == 0 {
            eprintln!(
                "[Structs Auto] auto_refine skipped {} — planet {} has no refine clock running",
                req.struct_id, planet_id
            );
            return Ok(());
        }

        let params = crate::hasher::types::TaskParams::for_ore(
            &req.struct_id,
            "REFINE",
            block_height,
            req.difficulty_target,
        );
        match crate::hasher::start_hash_task_core(params, app_handle.clone(), registry.inner()) {
            Ok(()) => eprintln!(
                "[Structs Auto] auto_refine started REFINE on {} (difficulty {}, block {})",
                req.struct_id, req.difficulty_target, block_height
            ),
            Err(e) => eprintln!("[Structs Auto] auto_refine failed to start: {}", e),
        }
    }

    Ok(())
}

// ── Connection Health Logging ──

/// Mirror a connection-monitor status/remedy message to the terminal AND the
/// persistent telemetry store, so dropped grass/signing connections and
/// auto-reloads are visible after the fact (not just with DevTools open).
#[tauri::command]
pub async fn conn_log(msg: String) -> Result<(), String> {
    crate::mcp::telemetry::tlog("conn", crate::mcp::telemetry::Sev::Notice, &msg);
    Ok(())
}


/// A policy engine event as a line. `power_alert` is the record's voice
/// about the primary's power (door: Power); `info` names the struct it is
/// about; `combat_mode` is the app's own sync cadence; a policy that is an
/// Order's switch is that ORDER. Pure.
pub fn policy_line(policy: &str, action: &str, detail: &str, sev: crate::mcp::feed::Severity, primary: &str) -> crate::mcp::feed::FeedLine {
    use crate::mcp::feed::{Actor, Door, FeedLine, Ref};
    let words = if policy == "info" { detail.to_string() } else { format!("{} · {detail}", action.replace('_', " ")) };
    let line = match policy {
        "power_alert" => {
            let l = FeedLine::new(Actor::Registry, words);
            let l = if primary.is_empty() { l.about(Ref::system("power", "Power")) } else { l.about(Ref::player(primary)) };
            l.door_to(Door::system("power"))
        }
        "info" => {
            let subject = detail.split_whitespace().map(|w| w.trim_matches(|c: char| !(c.is_ascii_digit() || c == '-'))).find_map(Ref::of_id);
            let l = FeedLine::new(Actor::Registry, words);
            match subject {
                Some(r) => l.about(r),
                None => l.about(Ref::system("log", "Systems log")),
            }
        }
        "combat_mode" => FeedLine::new(Actor::Registry, words).about(Ref::system("engine", "Engine")),
        other => match crate::mcp::feed::order_of(other) {
            Some(order) => FeedLine::order(&order, words),
            None => FeedLine::new(Actor::Registry, words).about(Ref::system("policies", "Policies")),
        },
    };
    line.sev(sev)
}

/// A threat assessment (the primary's or the team's) as THEM's line on the
/// place it is about, `Map ›` its door. Important. Pure.
pub fn threat_line(words: &str, place: Option<&str>) -> crate::mcp::feed::FeedLine {
    use crate::mcp::feed::{Actor, FeedLine, Severity};
    let l = FeedLine::new(Actor::Them, words.trim_start_matches(|c: char| !c.is_alphanumeric()).lines().next().unwrap_or("").to_string())
        .sev(Severity::Important)
        .naming_ids();
    match place {
        Some(p) => l.at(p),
        None => l,
    }
}

/// Tests that move the process-global head, or that assume it is 0 (the
/// hasher's ripeness tests), hold this so they never interleave.
#[cfg(test)]
pub static HEAD_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
mod head_tests {
    use super::*;

    /// The block heartbeat moves the head forward and never back; the
    /// webview's ~10 s copy can only lag it (`sync_game_state` keeps the max).
    #[test]
    fn heartbeat_advances_the_head_and_never_rewinds_it() {
        let _head = HEAD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let before = GAME_STATE.read().unwrap().current_block_height;
        let target = before.max(1) + 1_000_000;
        note_block(target);
        assert_eq!(GAME_STATE.read().unwrap().current_block_height, target);
        note_block(target - 5);
        assert_eq!(GAME_STATE.read().unwrap().current_block_height, target, "an older height is ignored");
        note_block(0);
        assert_eq!(GAME_STATE.read().unwrap().current_block_height, target, "a zero (no height) is ignored");
        // Put the head back: other tests judge ripeness against it.
        GAME_STATE.write().unwrap().current_block_height = before;
    }

    /// The primary 1-194 live: the webapp pushed watts (load 141,001,002 W,
    /// capacity 166,940,968 W with a 7,380 W connection share); the board must
    /// read megawatts, not "141.01KW/166.95KW".
    #[test]
    fn webapp_watts_become_milliwatts_at_the_boundary() {
        use crate::mcp::tools::format::format_power;
        let mut types = HashMap::new();
        types.insert(
            "14".to_string(),
            StructTypeInfo { id: 14, name: "Ore Extractor".into(), passive_draw: Some(500.0), ..Default::default() },
        );
        let gs = GameStateSync {
            load: Some(140_994_472.0),
            structs_load: Some(6_530.0),
            capacity: Some(166_940_968.0),
            capacity_secondary: Some(7_380.0),
            struct_types: types,
            ..Default::default()
        }
        .into_milliwatts();
        assert_eq!(gs.load, Some(140_994_472_000.0));
        assert_eq!(gs.total_load(), 141_001_002_000.0);
        assert_eq!(format_power(gs.total_load()), "141MW");
        assert_eq!(format_power(gs.total_capacity()), "166.95MW");
        assert_eq!(format_power(gs.structs_load.unwrap()), "6.53KW");
        assert_eq!(gs.struct_types["14"].passive_draw, Some(500_000.0), "500 W extractor draw");
        assert_eq!(format_power(500_000.0), "0.5KW");
        // Absent stays absent — never a zero.
        assert_eq!(GameStateSync::default().into_milliwatts().load, None);
    }

    /// The webapp's `build_draw` is watts like `passive_draw` (TutorialStructTypes:
    /// `build_draw` 50 beside `build_draw_p` 50000). Both cross as milliwatts.
    #[test]
    fn build_draw_becomes_milliwatts_too() {
        let mut types = HashMap::new();
        types.insert("1".to_string(), StructTypeInfo { id: 1, name: "Command Ship".into(), build_draw: Some(50), passive_draw: Some(50.0), ..Default::default() });
        types.insert("14".to_string(), StructTypeInfo { id: 14, name: "Ore Extractor".into(), build_draw: Some(500), passive_draw: Some(500.0), ..Default::default() });
        types.insert("99".to_string(), StructTypeInfo { id: 99, name: "Unsynced".into(), ..Default::default() });
        let gs = GameStateSync { struct_types: types, ..Default::default() }.into_milliwatts();
        assert_eq!(gs.struct_types["1"].build_draw, Some(50_000), "50 W Command Ship = 50,000 mW");
        assert_eq!(gs.struct_types["1"].passive_draw, Some(50_000.0));
        assert_eq!(gs.struct_types["14"].build_draw, Some(500_000), "500 W extractor = 500,000 mW");
        assert_eq!(gs.struct_types["99"].build_draw, None, "absent stays absent");
    }

    /// Each source form the game window pushes, as JSON: the snake_case watt
    /// figure is multiplied; a milliwatt figure (`build_draw_mw`, from the Guild
    /// API's `build_draw_p` or the chain's camelCase `buildDraw`) is not.
    #[test]
    fn build_draw_converts_only_the_watt_form() {
        let push = |ty: serde_json::Value| -> Option<u64> {
            let mut t = serde_json::json!({ "id": 1, "name": "Command Ship", "build_difficulty": 0, "ore_mining_difficulty": 0, "ore_refining_difficulty": 0, "passive_draw": 50.0 });
            t.as_object_mut().unwrap().extend(ty.as_object().unwrap().clone());
            let gs: GameStateSync = serde_json::from_value(serde_json::json!({ "current_block_height": 1, "structs": {}, "struct_types": { "1": t } })).unwrap();
            gs.into_milliwatts().struct_types["1"].build_draw
        };
        assert_eq!(push(serde_json::json!({ "build_draw": 50 })), Some(50_000), "snake_case watts × 1000");
        assert_eq!(push(serde_json::json!({ "build_draw_mw": 50_000 })), Some(50_000), "camelCase buildDraw / build_draw_p milliwatts as they are");
        assert_eq!(push(serde_json::json!({ "build_draw": 50, "build_draw_mw": 50_000 })), Some(50_000), "milliwatts win; never 50,000,000");
        assert_eq!(push(serde_json::json!({ "build_draw_mw": 500_000 })), Some(500_000), "the 500 W extractor from the chain's buildDraw");
        assert_eq!(push(serde_json::json!({})), None, "absent stays absent");
        // Converted once: the milliwatt field is spent, nothing left to fold again.
        let gs = GameStateSync { struct_types: HashMap::from([("1".to_string(), StructTypeInfo { build_draw_mw: Some(50_000), ..Default::default() })]), ..Default::default() }.into_milliwatts();
        assert_eq!((gs.struct_types["1"].build_draw, gs.struct_types["1"].build_draw_mw), (Some(50_000), None));
    }
}
