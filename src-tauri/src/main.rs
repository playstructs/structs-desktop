// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod chain_clock; // the one measured block time
mod console_review;
mod fd_limit;
mod game_state;
mod guild_config;
mod guild_directory;
mod hasher;
mod http_proxy;
mod identity_backup;
mod macos_keepalive;
mod matrix;
mod mcp;
mod mirror;
mod menu;
mod notifications;
mod remote_image;
mod simulator;
mod deeplink;
mod updater;

fn app_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn main() {
    fd_limit::raise_at_startup();
    #[cfg(debug_assertions)]
    if std::env::args().nth(1).as_deref()==Some("--console-review") {
        let directory=std::env::args().nth(2).expect("Review temp directory required");
        let phase=std::env::args().nth(3).expect("Review phase required").parse().expect("Numeric phase");
        console_review::run(directory.into(),phase);return;
    }

    // Windows WebView2 (Chromium) can crash the renderer with an "Out of Memory"
    // error page at launch when its GPU process / driver over-allocates. Disabling
    // the WebView's GPU compositor forces UI painting onto the CPU (cheap at the
    // app's 1280x760 window) and sidesteps that path. This is a Chromium flag
    // scoped to the WebView2 renderer only — it does NOT touch the native wgpu
    // GPU hasher (src-tauri/src/hasher/gpu.rs), so GPU hashing is unaffected.
    // Must be set before WebView2 initializes. macOS/Linux are unaffected.
    #[cfg(target_os = "windows")]
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--disable-gpu --disable-gpu-compositing",
    );

    let builder = tauri::Builder::default();
    // Windows/Linux: a clicked structs:// link launches a second copy. It must
    // be the FIRST plugin so that copy hands its URL to the running app (the
    // deep-link feature routes it into on_open_url below) and exits. macOS
    // sends the link to the running app itself, and leaving this off there
    // keeps `make dev` usable beside an installed Structs.app.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
        use tauri::Manager;
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    builder
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                matrix::forget_viewed_room(window.label());
            }
        })
        // structs:// links (deeplink.rs; the grammar is structs-app's links.js).
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        // The sound designer's native file picker. Only Rust calls it
        // (mcp/sound.rs); no webview holds a dialog:* permission.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Remember every window's position/size/maximized state across
        // launches, keyed by window label — the game view, Team Ops, the
        // Stream pop-out, and each raid-<location> window all come back where
        // the player parked them. SIZE/POSITION/MAXIMIZED only: restoring
        // VISIBLE would fight the board's own reopen-on-boot flag, and
        // FULLSCREEN restores have known quirks on macOS spaces.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .menu(menu::build)
        .on_menu_event(|app, event| {
            use tauri::Manager;
            // Window ▸ Console / areas / Simulator, Structs ▸ Settings…, View ▸ Text Size (menu.rs).
            if menu::handle(app, event.id().as_ref()) { return; }
            if event.id() == menu::CONSOLE_MENU_ID {
                if let Err(error) = mcp::command_windows::open_console_window(app.clone(), None) {
                    eprintln!("[Structs Menu] Console launch failed: {error}");
                }
            }
            if event.id() == menu::TUTORIAL_MENU_ID {
                // StructsTutorial.replay() (frontend/structs-config.js) opens
                // the webapp's own replay confirmation, so this menu entry and
                // Account > Combat Tutorial are one path into TutorialMode's
                // launch (which carries the player's energy into the
                // simulation, and marks the run a replay so it ends by handing
                // the player back to the game rather than through the FTL jump).
                // The fallback mirrors that launch directly: set the session
                // flags the webapp reads at boot, clear any "just exited" flag,
                // reload. sessionStorage (not local) so the tutorial never
                // outlives the app session.
                if let Some(window) = app.get_webview_window("main") {
                    let script = r#"if (window.StructsTutorial) {
                        window.StructsTutorial.replay() || window.StructsTutorial.launch();
                    } else {
                        try {
                            sessionStorage.setItem('tutorialActive', '1');
                            sessionStorage.setItem('tutorialReplay', '1');
                            sessionStorage.removeItem('tutorialExited');
                        } catch (e) {}
                        location.reload();
                    }"#;
                    if let Err(e) = window.eval(script) {
                        eprintln!("[Structs Menu] tutorial launch failed: {e}");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            guild_config::get_active_guild_config,
            guild_config::get_guild_configs,
            guild_config::set_guild_config,
            guild_config::console_guild_connection,
            guild_config::set_active_guild,
            guild_config::delete_guild_config,
            guild_directory::refresh_guild_directory,
            guild_directory::apply_guild_switch,
            guild_directory::guild_listings,
            guild_directory::follow_saved_player,
            http_proxy::proxy_fetch,
            notifications::send_notification,
            mcp::log_bundle::export_log_bundle,
            identity_backup::save_identity_backup,
            mcp::log_bundle::log_ui_events,
            hasher::start_hash_task,
            hasher::update_hash_task,
            hasher::stop_hash_task,
            hasher::kept::mcp_proofs_kept,
            hasher::kept::mcp_proof_send,
            hasher::kept::mcp_proof_drop,
            hasher::get_hash_task_progress,
            game_state::sync_game_state,
            mcp::config::get_mcp_config,
            mcp::config::set_mcp_enabled,
            mcp::config::get_mcp_token,
            mcp::config::set_mcp_port,
            mcp::tx_queue::mcp_transaction_response,
            mcp::ui_bridge::mcp_ui_response,
            mcp::command_windows::desktop_account_open,
            identity_backup::desktop_account_export,
            identity_backup::desktop_account_export_finish,
            mcp::command_windows::desktop_account_context,
            mcp::command_windows::desktop_guild_mark,
            mcp::vplayer_bridge::vplayer_response,
            mcp::native_signer::native_signer_import,
            mcp::native_signer::native_signer_status,
            mcp::native_signer::native_signer_forget,
            mcp::event_buffer::push_game_event,
            mcp::event_buffer::mcp_grass_recent,
            mcp::event_buffer::mcp_grass_pulse,
            mcp::event_buffer::mcp_grass_history,
            mcp::txq_bridge::txq_response,
            mcp::tools::board::mcp_vplayer_list,
            mcp::tools::board_pages::mcp_roster,
            mcp::tools::board_pages::mcp_roster_refresh,
            mcp::tools::board_pages::mcp_player_detail,
            mcp::tools::board_pages::mcp_energy,
            mcp::tools::board_pages::mcp_work,
            mcp::command_windows::open_console_window,
            mcp::command_windows::open_console_workspace,
            mcp::console_layouts::console_layouts_read,
            mcp::console_layouts::console_layout_save,
            mcp::console_layouts::console_layout_restore,
            mcp::console_layouts::console_layout_preview,
            mcp::console_layouts::console_layout_startup,
            mcp::terminal_cards::terminal_card_install,
            mcp::terminal_cards::terminal_card_remove,
            mcp::terminal_cards::terminal_card_list,
            mcp::terminal_cards::terminal_card_get,
            mcp::terminal_cards::mirror_card_query,
            mcp::terminal::terminal_market,
            mcp::auto_replicate::mcp_replicate,
            mcp::auto_replicate::mcp_queue_replication,
            mcp::auto_replicate::terminal_replication,
            mcp::energy_card::terminal_energy,
            mcp::contribution::terminal_contribution_source,
            mcp::contribution::terminal_contribution_sources,
            mcp::contribution::terminal_contribute_power,
            mcp::power_grid::mcp_grid,
            mcp::power_grid::mcp_grid_stations,
            mcp::power_grid::mcp_grid_station,
            mcp::power_grid::mcp_grid_preview,
            mcp::power_grid::mcp_grid_act,
            mcp::depots::mcp_depots, mcp::depots::mcp_depot, mcp::depots::mcp_depot_preview, mcp::depots::mcp_depot_act,
            mcp::power_outlook::mcp_power_overview,
            mcp::power_outlook::mcp_power_outlook,
            mcp::power_outlook::mcp_power_losses,
            mcp::power_outlook::mcp_power_rented,
            mcp::access::mcp_access,
            mcp::access::mcp_access_station,
            mcp::access::mcp_access_player,
            mcp::access::mcp_access_preview,
            mcp::access::mcp_access_set,
            // R: signers (app round 5)
            mcp::chain_acts::mcp_chain_act_preview,
            mcp::chain_acts::mcp_chain_act_sign,
            mcp::chain_acts::mcp_devices,
            mcp::chain_acts::mcp_device_code_create,
            mcp::chain_acts::mcp_device_pending,
            mcp::chain_acts::mcp_device_code_deny,
            // R2: reads (app round 5)
            mcp::r2_reads::mcp_token_holders,
            mcp::r2_reads::mcp_alpha_days,
            mcp::r2_reads::mcp_proof_worth,
            mcp::r2_reads::mcp_guild_raiders,
            // R4: reads (app round 5)
            mcp::r4_reads::mcp_raid_race,
            mcp::r4_reads::mcp_guard_web,
            mcp::r4_reads::mcp_hits_us,
            mcp::r4_reads::mcp_in_reach,
            mcp::r4_reads::mcp_build_preview, // F9: build preview
            mcp::r4_reads::mcp_behaviour_from_layout,
            // AS: the siege plan (app round 8)
            mcp::siege_plan::mcp_siege_plan,
            mcp::raid_sides::mcp_raid_sides,
            mcp::raid_sides::mcp_war_look,
            // G2: recorded joins (app round 5)
            mcp::join_record::mcp_entry_stayed,
            mcp::energy_card::mcp_energy_share,
            mcp::energy_card::mcp_energy_keep,
            mcp::agreement_extension::terminal_agreement_terms,
            mcp::agreement_extension::terminal_extend_agreement,
            mcp::agreement_extension::terminal_change_agreement,
            mcp::energy_card::mcp_energy_rent,
            mcp::terminal::terminal_ore_radar,
            mcp::terminal::terminal_agreements,
            mcp::terminal::terminal_rental_history,
            mcp::terminal::terminal_guild_bank_mint,
            mcp::terminal::terminal_tearsheet,
            mcp::achievements::terminal_achievements,
            mcp::onboarding::terminal_onboarding,
            mcp::onboarding::metrics::metrics_people,
            mcp::onboarding::metrics::metrics_person,
            mcp::terminal::terminal_guild_banks,
            mcp::terminal::terminal_guild_bank_history,
            mcp::terminal::terminal_guild_bank_redeem,
            mcp::terminal::terminal_guild_bank_quote,
            mcp::terminal::terminal_guild_bank_convert,
            mcp::founders::mcp_founders,
            mcp::founders::mcp_founder_label,
            mcp::guild_invite::mcp_invite_lookup,
            mcp::guild_invite::mcp_invites,
            mcp::guild_invite::mcp_invite_send,
            mcp::guild_invite::mcp_invite_state,
            mcp::guild_invite::mcp_invite_withdraw,
            mcp::guild_invite::mcp_invite_decline,
            mcp::guild_invite::mcp_invite_accept,
            mcp::guild_invite::mcp_invite_prepare,
            mcp::guild_invite::mcp_invite_accounts,
            mcp::guild_invite::mcp_invite_discard,
            mcp::guild_invite::mcp_invite_admit,
            mcp::guild_invite::mcp_member_preview,
            mcp::guild_invite::mcp_member_set,
            mcp::guild_invite::mcp_owner_preview,
            mcp::guild_invite::mcp_owner_goes,
            mcp::guild_invite::mcp_owner_sign,
            mcp::terminal::terminal_rank_quote,
            mcp::terminal::terminal_rank_purchase,
            mcp::terminal::terminal_found_guild_preview,
            mcp::terminal::terminal_found_guild,
            mcp::terminal::terminal_guild_admin_overview,
            mcp::terminal::terminal_guild_admin_preview,
            mcp::terminal::terminal_guild_admin,
            mcp::terminal::terminal_guild_membership,
            mcp::terminal::terminal_found_plan_preview,
            mcp::terminal::terminal_found_plan_get,
            mcp::terminal::terminal_found_plan_start,
            mcp::terminal::terminal_found_plan_abandon,
            mcp::terminal::terminal_found_guildjson,
            mcp::terminal::terminal_found_check_endpoint,
            mcp::terminal::terminal_guild_door,
            mcp::terminal::terminal_guild_inbox,
            mcp::terminal::terminal_providers,
            mcp::terminal::terminal_provider_preview,
            mcp::terminal::terminal_provider_action,
            mcp::terminal::terminal_substations,
            mcp::substations::terminal_contribution_estimate,
            mcp::terminal::terminal_substation_preview,
            mcp::terminal::terminal_substation_action,
            mcp::terminal::terminal_series,
            mcp::influence::terminal_influence,
            mcp::influence::terminal_influence_hunt,
            mcp::influence::terminal_influence_territory,
            mcp::influence::terminal_influence_planet,
            mcp::influence::terminal_influence_me,
            mcp::influence_stream::terminal_influence_tape,
            mcp::contest::mcp_contest,
            mcp::terminal::terminal_series_metrics,
            mcp::charts::terminal_chart_catalog,
            mcp::charts::terminal_chart_series,
            mcp::charts::terminal_charts,
            mcp::charts::terminal_chart_save,
            mcp::charts::terminal_chart_delete,
            mcp::terminal::terminal_scout,
            mcp::terminal::terminal_guild_members,
            mcp::terminal::terminal_player_explore,
            mcp::terminal::terminal_build_slots,
            mcp::terminal::terminal_deploy_slots,
            mcp::terminal::terminal_fleet_move,
            mcp::terminal::terminal_fleet_where,
            mcp::terminal::terminal_struct_types,
            // Comms (federated Matrix chat). Reachable only from the Debug
            // panel for now — see src/matrix/mod.rs.
            matrix::open_chat_window,
            matrix::close_chat_window,
            matrix::matrix_status,
            matrix::matrix_state,
            matrix::matrix_connect,
            matrix::matrix_disconnect,
            matrix::matrix_rooms,
            matrix::matrix_browse,
            matrix::matrix_servers,
            matrix::matrix_timeline,
            matrix::matrix_backfill,
            matrix::matrix_open_url,
            matrix::matrix_media,
            remote_image::remote_image,
            mcp::tools::board_pages::mcp_player_profile,
            mcp::tools::board_pages::mcp_player_search,
            mcp::tools::board_pages::mcp_object_records,
            mcp::recipient::mcp_send_lookup,   // Send's To lookup
            matrix::matrix_members,
            matrix::matrix_room_roles,
            matrix::matrix_room_role_set,
            matrix::matrix_banned_members,
            matrix::matrix_membership,
            matrix::matrix_mark_read,
            matrix::matrix_viewed_room,
            matrix::matrix_send,
            matrix::matrix_join,
            matrix::matrix_leave,
            matrix::matrix_dm,
            matrix::matrix_people,
            matrix::matrix_typing,
            matrix::matrix_badge,
            matrix::matrix_unread,
            matrix::matrix_presence,
            matrix::matrix_object_chatter,
            matrix::matrix_status_sharing,
            matrix::matrix_search,
            matrix::matrix_message_context,
            matrix::matrix_thread_page,
            matrix::matrix_room_threads,
            matrix::matrix_react,
            matrix::matrix_id_suggestions,
            matrix::matrix_redact,
            // P6-C: pings (matrix/ping.rs) and the acting-as offer
            matrix::ping::matrix_ping_post,
            matrix::ping::matrix_thread_ping_post,
            matrix::ping::matrix_ping_redact,
            matrix::ping::matrix_ping_rooms,
            matrix::ping::matrix_acting_as,
            // P6-S: the B14:3 notification routing table (notifications.rs)
            notifications::mcp_notify_routes,
            notifications::mcp_notify_route_set,
            notifications::mcp_notify_route_edit,
            matrix::matrix_edit,
            matrix::matrix_work_offer,
            matrix::matrix_work_verify,
            matrix::matrix_work_accept,
            matrix::matrix_work_params,
            matrix::matrix_work_status,
            matrix::matrix_sim_thread,
            matrix::matrix_sim_post,
            matrix::matrix_sim_reply,
            matrix::matrix_thread_reply,
            matrix::matrix_sim_rooms,
            matrix::matrix_sim_live_open,
            matrix::matrix_sim_live_send,
            matrix::matrix_sim_live_status,
            matrix::matrix_sim_live_close,
            matrix::matrix_sim_ice,
            matrix::matrix_person,
            matrix::matrix_mute,
            matrix::matrix_room_pin,
            matrix::matrix_room_pin_move,
            matrix::matrix_work_submit,
            // Crews — team hashing over the chain's own hash-permission bits.
            mcp::crew::crew_list,
            mcp::crew::crew_reward_edit,
            mcp::crew::crew_save,
            mcp::crew::crew_forget,
            mcp::crew::crew_grant,
            mcp::crew::crew_revoke,
            mcp::crew::crew_open_guild,
            mcp::crew::crew_close_guild,
            mcp::crew::crew_roster,
            mcp::crew::crew_help_guild,
            mcp::crew::crew_help_player,
            mcp::crew::crew_pay_anyone,
            mcp::crew_work::crew_threshold_set,
            mcp::crew::crew_stop,
            mcp::crew::crew_links,
            mcp::crew_work::crew_work_config,
            mcp::crew_work::crew_work_set,
            mcp::crew_work::crew_work_preview,
            mcp::crew_pay::crew_ledger,
            mcp::crew_pay::crew_settle,
            mcp::crew_pay::crew_claim,
            mcp::crew_submit::crew_submit_config,
            mcp::crew_submit::crew_submit_set,
            mcp::companion::companion_toggle,
            mcp::companion::companion_dismiss,
            mcp::companion::companion_drag,
            mcp::companion::companion_state,
            mcp::companion::companion_open,
            mcp::tray::mcp_tray_catalogue,
            mcp::sound::sound_config_get,
            mcp::sound::sound_config_set,
            mcp::sound::sound_mount_set,
            mcp::sound::sound_mount_delete,
            mcp::sound::sound_pick_file,
            mcp::sound::sound_bytes,
            mcp::sound::sound_trace,
            mcp::sound::sound_trace_set,
            mcp::sound::sound_reveal_config,
            mcp::sound::sound_export,
            mcp::sound::sound_import,
            matrix::matrix_pinned,
            matrix::matrix_pin,
            matrix::matrix_refs,
            matrix::matrix_agreement_open,
            matrix::matrix_message_player,
            matrix::matrix_take_pending_room,
            matrix::matrix_share,
            matrix::matrix_open,
            matrix::matrix_group,
            matrix::matrix_take_pending_draft,
            matrix::matrix_open_as,
            matrix::matrix_object_room,
            matrix::matrix_object_room_create,
            matrix::matrix_open_transfer,
            matrix::matrix_resolve_payable,
            mcp::game_stats::mcp_game_stats_snapshot,
            mcp::tools::board_pages::mcp_health,
            mcp::terminal::terminal_tx_receipt,
            mcp::telemetry::terminal_interval_attempts,
            mcp::signed::system_signed_day,
            mcp::signed::system_signed_rows,
            mcp::told::system_told,
            mcp::telemetry::terminal_attempt_followups,
            mcp::tools::board_pages::mcp_allocations,
            mcp::tools::board_pages::mcp_allocation_preview,
            mcp::tools::board_pages::mcp_allocation_set_power,
            mcp::tools::board_pages::mcp_allocation_connect,
            mcp::tools::board_pages::mcp_allocation_create,
            mcp::tools::board_pages::mcp_collect_retained_preview,
            mcp::tools::board_pages::mcp_collect_retained,
            mcp::tools::infusions::mcp_infusions,
            mcp::tools::infusions::mcp_infusion_preview,
            mcp::tools::infusions::mcp_infusion_infuse,
            mcp::tools::infusions::mcp_infusion_defuse,
            mcp::tools::infusions::mcp_infusion_migrate,
            mcp::tools::infusions::mcp_infusion_cancel_defusion,
            mcp::tools::infusions::mcp_infusion_restart,
            mcp::tools::board_pages::mcp_inventory,
            mcp::tools::board_pages::mcp_inventory_history,
            mcp::tools::board_pages::mcp_transfer_preview,
            mcp::tools::board_pages::mcp_transfer_execute,
            mcp::tools::board_pages::mcp_war_bundle,
            mcp::tools::board_pages::mcp_config_bundle,
            mcp::raid_view::mcp_raids,
            mcp::raid_view::mcp_raid_view_open,
            simulator::simulator_open,
            simulator::sim_take_context,
            simulator::sim_challenge_open,
            simulator::sim_address_open,
            simulator::sim_live_join_open,
            mcp::tools::action::mcp_action,
            mcp::tools::players::mcp_struct_act,
            mcp::tools::players::mcp_players,
            mcp::tools::players::signup::console_replicant_signup,
            mcp::raid_view::mcp_raid_view_watch,
            mcp::raid_view::mcp_raid_view_unwatch,
            mcp::raid_view::mcp_raid_state,
            mcp::raid_view::mcp_raid_log,
            mcp::raid_view::replay::mcp_raid_replay, // X3: one raid played back
            mcp::raid_view::mcp_raid_view_open_raid, // X3: the map window on one raid
            mcp::raid_view::rally_activity::mcp_rally_activity,
            mcp::tools::board_pages::mcp_config_set,
            mcp::tools::board_pages::mcp_callsign_get,
            mcp::tools::board_pages::mcp_profiles_get,
            mcp::tools::board_pages::mcp_callsign_set,
            mcp::tools::board_pages::mcp_role_pfp_get,
            mcp::tools::board_pages::mcp_role_pfp_set,
            mcp::tools::board_pages::mcp_tx_snapshot,
            mcp::tools::board_pages::mcp_tx_mutate,
            mcp::tools::mass_action::mcp_mass_action,
            mcp::tools::mass_action::mcp_latest_sweep,
            mcp::tools::map::mcp_render_map,
            mcp::agent_tasks::mcp_agent_tasks,
            mcp::agent_tasks::mcp_sequence_report,
            mcp::feed::mcp_feed_lines,
            mcp::feed::mcp_assignment_trace,
            mcp::feed::mcp_feed_mark_seen,
            mcp::feed::mcp_feed_open,
            mcp::needs_you::mcp_needs_you,
            // G1: Ask the guild for power (app round 5)
            matrix::power_ask::mcp_power_ask_preview,
            matrix::power_ask::mcp_power_ask_send,
            matrix::power_ask::mcp_power_ask_state,
            matrix::power_ask::mcp_power_ask_done,
            mcp::command_windows::mcp_palette_overlay,
            mcp::command_windows::mcp_dossier_window,
            mcp::ticket::mcp_ticket_preview,
            mcp::order_book::mcp_orders_status,
            mcp::order_book::mcp_orders_hold,
            mcp::order_book::mcp_orders_resume,
            mcp::order_book::mcp_signer_pause,
            mcp::order_outlook::mcp_order_hours,
            mcp::order_outlook::mcp_order_outlook,
            mcp::order_outlook::mcp_order_pace,
            mcp::order_outlook::mcp_proof_outlook,
            mcp::order_players::mcp_order_players,
            mcp::order_players::mcp_order_players_set,
            mcp::order_players::mcp_order_players_undo,
            mcp::order_revisions::mcp_orders_history,
            mcp::order_revisions::mcp_orders_revert,
            mcp::order_revisions::mcp_orders_redo,
            mcp::armada::mcp_armada_structs,
            mcp::armada::mcp_behaviour_preview,
            // Phase 4: Ticket acts (Sell/Withdraw/Rent/Infuse/Feed/Approve/Send) + Replicate status
            mcp::ticket_acts::mcp_ticket_sign,
            mcp::auto_replicate::mcp_replicate_status,
            // Phase 5 (P5-R): War — Board prices, Targets
            mcp::war::mcp_board_prices,
            mcp::war::mcp_board_prices_set,
            mcp::war::mcp_war_targets,
            mcp::planet_names::mcp_planet_names,
            game_state::get_sync_interval,
            game_state::notify_hash_complete,
            game_state::conn_log,
            hasher::list_hash_tasks,
            mcp::policy::list_policies,
            mcp::events::events_listening,
            updater::check_for_update,
            updater::open_url,
            updater::updater_supported,
            updater::download_and_install_update,
            updater::relaunch_app,
            mcp::status::mcp_status,
            // r24 1B: signer_for, the held guilds, Show accounts
            mcp::signer::mcp_signer_for,
            mcp::signer::mcp_held_guilds,
            chain_clock::mcp_chain_pace,
            mcp::ui_prefs::mcp_ui_prefs,
            mcp::ui_prefs::mcp_ui_prefs_set,
            // r24 1C: the chart kit's queries.
            mcp::viz::viz_day,
            mcp::viz::viz_flow,
            mcp::viz::viz_pulse,
            mcp::viz::viz_wall,
            mcp::viz::viz_timeline,
            mcp::viz::viz_record,
            mcp::viz::viz_health,
            // r24 2B: Protect my own planet and fleet (Settings, Doctrine).
            mcp::protect::mcp_protect,
            mcp::protect::mcp_protect_set,
            // r24 5I: the Industry room's Harvest waves and guild purses.
            mcp::industry::mcp_alpha_stores,
            // r24 6B: Diplomacy (between us, the war account, the standings).
            mcp::diplomacy::mcp_diplomacy,
            // r24 6C: the planet room as a raid's crowd; its beats, opt-in.
            mcp::tally::mcp_raid_room,
            matrix::rooms::mcp_raid_room_beats_set,
            mcp::war_record::mcp_harm,
            mcp::war_record::mcp_erasures,
            mcp::war_record::mcp_service_record,
            mcp::war_record::mcp_rival,
            mcp::war_record::mcp_chronicle,
            // r24 6E: Guild command (C1): rallies, the Cluster priority, the War plan, the ladder.
            matrix::ping::matrix_rally_post,
            mcp::guild_command::mcp_guild_command,
            mcp::guild_command::mcp_rally_answer,
            mcp::guild_command::mcp_rally_claim,
            mcp::guild_command::mcp_rally_tally,
            // Z2 (app round 5): a rally answered and claimed as a founder account.
            mcp::guild_command::mcp_rally_answer_as,
            mcp::guild_command::mcp_rally_claim_as,
            mcp::guild_command::mcp_guild_priority_set,
            mcp::guild_command::mcp_war_plan_publish,
            mcp::guild_command::mcp_war_plan_preview,
            mcp::guild_command::mcp_war_plan_adopt,
            mcp::guild_command::mcp_war_plan_decline,
            mcp::guild_command::mcp_guild_ladder_set,
            mcp::doctrine_versions::mcp_doctrine,
            mcp::doctrine_versions::mcp_doctrine_versions,
            mcp::doctrine_versions::mcp_doctrine_decisions,
            mcp::doctrine_versions::mcp_doctrine_save,
            mcp::doctrine_versions::mcp_doctrine_restore,
            mcp::doctrine_versions::mcp_doctrine_undo,
            mcp::doctrine_versions::mcp_doctrine_replay,
            mcp::doctrine_versions::mcp_doctrine_fights,
            mcp::raid_scans::mcp_doctrine_by_us,
            mcp::raid_scans::mcp_doctrine_pick_replay,
            mcp::replicant_work::mcp_replicant_work,
            mcp::replicant_work::mcp_replicant_work_open,
            mcp::replicant_work::mcp_replicant_work_close,
        ])
        .manage(std::sync::Arc::new(hasher::types::TaskRegistry::new()))
        .setup(|app| {
            use tauri::{Manager, WebviewWindowBuilder, WebviewUrl};

            // Request notification permission at startup — and bind the app
            // so a clicked alert can open the Map Viewer on its target.
            notifications::bind_app(app.handle());
            notifications::request_permission();
            // The hourly signature limits carry over a restart: read before any loop signs.
            mcp::mandate::begin();

            // Hold an NSProcessInfo activity for the lifetime of the app to
            // prevent macOS App Nap from suspending the process when the
            // window backgrounds. Stored in app state so it's dropped on quit.
            // No-op on non-macOS platforms.
            app.manage(macos_keepalive::begin_keepalive(
                "Structs live game state sync",
            ));

            let config = guild_config::get_active_guild_config();
            let config_json = serde_json::to_string(&config).unwrap_or_else(|_| "null".into());

            // RETIRED: the macOS `html { zoom: 2/4 }` injection that replaced the
            // webapp's per-element `transform: scale()`. Its correctness depended on
            // LEGACY WebKit zoom semantics, where viewport units (100vw/100vh) were
            // divided by the root zoom so full-screen layers still fit. Safari 17.4
            // standardized CSS zoom and viewport units are no longer divided — on any
            // recent macOS the injected `width: 100vw` layers painted at 2x/4x the
            // window, anchored top-left, cropping the ENTIRE app (loading screen
            // included) to its top-left quarter. Verified against a user's 3440x1440
            // screen recording and reproduced pixel-for-pixel in a viewport fixture;
            // the webapp's own transform+50vw path renders correctly at 1512/2560/
            // 3440 wide under both semantics, so macOS now simply uses it, like every
            // browser player does.

            // macOS WKWebView forces all Lottie animations to the canvas renderer for crisp
            // pixel-art. On Chromium (Windows/Linux) this creates a per-animation canvas
            // backing store for every animation — a second memory multiplier — and is
            // unnecessary: the webapp's native `renderer: 'svg'` Lottie + the SVG
            // `image-rendering: pixelated` observer already render crisply and cheaply.
            let macos_lottie_canvas = if cfg!(target_os = "macos") {
                r#"
// Lottie renderer override — every animation in this app is pixel-art, so
// force the canvas renderer (with imageSmoothingEnabled=false applied via
// the global setter wrapper above). Catches every loadAnimation call site,
// existing or future, without per-file build patches.
(function() {
    function tryPatch() {
        var lib = window.lottie || window.bodymovin;
        if (!lib || typeof lib.loadAnimation !== 'function' || lib.loadAnimation.__structsPatched) {
            if (!lib || typeof lib.loadAnimation !== 'function') return setTimeout(tryPatch, 100);
            return;
        }
        var original = lib.loadAnimation.bind(lib);
        var wrapped = function(params) {
            try {
                var p = Object.assign({}, params || {});
                if (!p.renderer || p.renderer === 'svg') p.renderer = 'canvas';
                if (p.renderer === 'canvas') {
                    p.rendererSettings = Object.assign(
                        { clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' },
                        p.rendererSettings || {}
                    );
                }
                var anim = original(p);
                // Belt-and-suspenders: when Lottie's canvas exists, lock
                // imageSmoothingEnabled=false on the 2D context. The global
                // wrapper handles future writes; this covers any initial
                // value Lottie may have set in its own context creation.
                var disable = function() {
                    try {
                        var container = (typeof p.container === 'string')
                            ? document.querySelector(p.container)
                            : p.container;
                        var c = container && container.querySelector ? container.querySelector('canvas') : null;
                        if (c) {
                            var ctx = c.getContext('2d');
                            if (ctx) ctx.imageSmoothingEnabled = false;
                        }
                    } catch (e) { /* ignore */ }
                };
                if (anim && typeof anim.addEventListener === 'function') {
                    anim.addEventListener('DOMLoaded', disable);
                }
                setTimeout(disable, 0);
                return anim;
            } catch (e) {
                console.warn('[Structs Lottie] interceptor error, falling back:', e);
                return original(params);
            }
        };
        wrapped.__structsPatched = true;
        lib.loadAnimation = wrapped;
    }
    tryPatch();
})();
"#
            } else {
                ""
            };

            let init_script = format!(
                r#"
window.__STRUCTS_CONFIG__ = {config_json};

// Guild-switch handoff: the config above is frozen at app start, but a live
// guild switch (guild_directory::apply_guild_switch) stores the new config in
// sessionStorage and reloads. sessionStorage reads are synchronous at
// document-start, so the override wins before any webapp JS parses. Cleared
// on app exit; the next cold start bakes the already-updated persisted config.
try {{
    var __cfgOverride = sessionStorage.getItem('structs_config_override');
    if (__cfgOverride) window.__STRUCTS_CONFIG__ = JSON.parse(__cfgOverride);
}} catch (e) {{}}

// Disable canvas image smoothing globally for pixel-perfect Lottie rendering.
// Wrap the native setter so any write — including Lottie's per-frame reset — always lands as false
// on WebKit's internal slot. A no-op setter would just make reads lie while leaving smoothing on.
(function() {{
    function lockOff(proto, name) {{
        var orig = Object.getOwnPropertyDescriptor(proto, name);
        if (!orig || !orig.set) return;
        Object.defineProperty(proto, name, {{
            get: function() {{ return false; }},
            set: function() {{ orig.set.call(this, false); }},
            configurable: true
        }});
    }}
    var proto = CanvasRenderingContext2D.prototype;
    lockOff(proto, 'imageSmoothingEnabled');
    lockOff(proto, 'webkitImageSmoothingEnabled');
}})();

// Re-disable smoothing after every canvas resize. Setting canvas.width/height
// RESETS the 2D context to defaults (imageSmoothingEnabled=true), so the
// one-time disable at animation load does NOT survive Lottie resizing its
// canvas — which is what leaves idle struct loops, the onboarding portrait,
// and other animations blurry after they're shown/resized. Track which
// canvases are 2D (via getContext) and re-apply smoothing=false on each
// width/height write, before the next draw. Global, so it covers every
// current and future animation without per-site patches.
(function() {{
    if (!window.HTMLCanvasElement || !HTMLCanvasElement.prototype) return;
    var TWO_D = new WeakSet();
    var origGet = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type) {{
        var ctx = origGet.apply(this, arguments);
        if (ctx && type === '2d') {{
            TWO_D.add(this);
            try {{ ctx.imageSmoothingEnabled = false; }} catch (e) {{}}
        }}
        return ctx;
    }};
    ['width', 'height'].forEach(function(prop) {{
        var d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, prop);
        if (!d || !d.set) return;
        Object.defineProperty(HTMLCanvasElement.prototype, prop, {{
            get: d.get,
            set: function(v) {{
                d.set.call(this, v);
                // Only for known-2D canvases, so we never force a 2D context
                // onto a WebGL/other canvas.
                if (TWO_D.has(this)) {{
                    try {{ var c = origGet.call(this, '2d'); if (c) c.imageSmoothingEnabled = false; }} catch (e) {{}}
                }}
            }},
            configurable: true
        }});
    }});
}})();

// SVG image-rendering fix for Lottie animations (defeat/victory banners)
// Sets image-rendering="pixelated" on all SVG <image> elements as they're created
(function() {{
    var observer = new MutationObserver(function(mutations) {{
        mutations.forEach(function(m) {{
            m.addedNodes.forEach(function(node) {{
                if (node.querySelectorAll) {{
                    node.querySelectorAll('image').forEach(function(img) {{
                        img.setAttribute('image-rendering', 'pixelated');
                    }});
                }}
                if (node.tagName === 'image') {{
                    node.setAttribute('image-rendering', 'pixelated');
                }}
            }});
        }});
    }});
    if (document.body) {{
        observer.observe(document.body, {{ childList: true, subtree: true }});
    }} else {{
        document.addEventListener('DOMContentLoaded', function() {{
            observer.observe(document.body, {{ childList: true, subtree: true }});
            document.querySelectorAll('svg image').forEach(function(img) {{
                img.setAttribute('image-rendering', 'pixelated');
            }});
        }});
    }}
}})();

// Pixel art rendering. The global image-rendering rules below apply on every
// platform. On macOS WKWebView only, the cfg-gated CSS injected here also swaps
// the webapp's transform: scale() for html-level zoom (see main.rs); on
// Chromium/WebView2 we keep the webapp's native transform path to avoid OOM.
(function() {{
    function injectPixelStyle() {{
        var style = document.createElement('style');
        style.textContent = `
            *, *::before, *::after {{
                image-rendering: pixelated !important;
                image-rendering: -webkit-optimize-contrast !important;
                -webkit-font-smoothing: none !important;
                -moz-osx-font-smoothing: unset !important;
            }}
            canvas {{
                image-rendering: pixelated !important;
                image-rendering: -webkit-optimize-contrast !important;
                image-rendering: crisp-edges !important;
            }}
            svg, svg image, svg *, .raid-end-banner svg, .raid-end-banner svg image {{
                image-rendering: pixelated !important;
                image-rendering: -webkit-optimize-contrast !important;
            }}
        `;
        document.head.appendChild(style);
    }}
    if (document.head) {{
        injectPixelStyle();
    }} else {{
        document.addEventListener('DOMContentLoaded', injectPixelStyle);
    }}
}})();

{fetch_proxy}

// Rust-driven sync tick — see main.rs setup hook. WKWebView can throttle
// setTimeout under occlusion even with App Nap suppressed, so we also let
// Rust trigger sync. The JS handler just re-dispatches as a CustomEvent so
// structs-config.js can subscribe without holding a Tauri import.
(function() {{
    function attach() {{
        if (!window.__TAURI__ || !window.__TAURI__.event) {{
            return setTimeout(attach, 100);
        }}
        window.__TAURI__.event.listen('structs://sync-tick', function() {{
            window.dispatchEvent(new CustomEvent('structs:sync-tick'));
        }});
        // Registered before events.js exists in this window: announce by hand
        // so the events table does not list the tick as unheard.
        try {{ window.__TAURI__.core.invoke('events_listening', {{ names: ['structs://sync-tick'] }}).catch(function () {{}}); }} catch (e) {{}}
    }}
    attach();
}})();

// Visibility-change bridge — when the window comes back to the foreground,
// fire a custom event the GrassManager patch listens for to verify its
// NATS subscription is still alive (Layer 3 reconnect).
(function() {{
    document.addEventListener('visibilitychange', function() {{
        if (document.visibilityState === 'visible') {{
            window.dispatchEvent(new CustomEvent('structs:grass-resume-check'));
            // Also kick the sync — first-message-on-resume should be fresh.
            window.dispatchEvent(new CustomEvent('structs:sync-tick'));
        }}
    }});
}})();

{macos_lottie_canvas}
"#,
                config_json = config_json,
                macos_lottie_canvas = macos_lottie_canvas,
                // Plain JS in its own file (no format! brace-doubling), so
                // the harness can run exactly what ships.
                fetch_proxy = include_str!("fetch_proxy.js"),
            );

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Structs")
                .inner_size(1280.0, 760.0)
                .min_inner_size(1024.0, 640.0)
                .initialization_script(&init_script)
                .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
                .build()?;

            // Disable WKWebView hidden-page DOM-timer throttling so the grass/NATS
            // heartbeat and JS listeners keep ticking at full rate while the window
            // is occluded/minimized. `background_throttling: Disabled` above only
            // covers the inactive-but-visible path; this covers visibilityState=hidden.
            #[cfg(target_os = "macos")]
            {
                let _ = window.with_webview(|platform_webview| unsafe {
                    macos_keepalive::disable_hidden_page_throttling(platform_webview.inner());
                });
            }

            let _ = window;

            // Reopen the Team Ops (dashboard) window if it was open at last exit.
            // The reopen flag is only ever set after the player intentionally
            // opened the board via MCP, so this never opens for a player who
            // hasn't — it only restores a board they chose to have open.
            if !mcp::console_layouts::restore_startup(app.handle()) {
                mcp::command_windows::reopen_console_if_persisted(app.handle());
            }
            // A window that has since been retired (Team Ops, the Terminal, a
            // Decks window) and was open at last exit: the Console in its place.
            mcp::command_windows::carry_over_retired_windows(app.handle());
            // ...and the companion, which is the one window a player is most
            // likely to have meant to leave on screen.
            // The menu bar is the readout that survives every window being
            // closed, so it goes up whether or not the pet is showing.
            if let Err(e) = mcp::companion::install_tray(app.handle()) {
                eprintln!("[companion] no menu-bar item: {e}");
            }
            mcp::companion::reopen_if_persisted(app.handle());

            // On-chain guild directory refresh (non-blocking; persisted config
            // is authoritative at boot). Keeps guild infra URLs fresh and
            // re-applies the active config if its URLs changed on-chain.
            guild_directory::startup_refresh(app.handle().clone());

            // Resume chat sync for guilds already signed in. A player who has
            // never opened Comms has no stored session, so this is a no-op and
            // the feature stays entirely dormant for them.
            matrix::boot(app.handle().clone());

            // Command's attributed feed (durable, in state.db) and the
            // Needs-you source behind Sitrep, ⌘K and the rail badge.
            mcp::feed::start(app.handle().clone());

            // Orders: holds, the signer pause and the revision log behind
            // `set by` and Undo (after the loops have loaded their settings).
            mcp::order_book::start(app.handle().clone());

            // r24 1A: the machine's one verdict, kept (StatusChanged, the
            // menu bar, Health's Verdict lane).
            mcp::status::start(app.handle().clone());
            // The daily rollup: each completed six-hour slot of the record,
            // kept a year (the 14d and 30d rungs read it).
            mcp::rollup::start();
            // r24 2B: an install with no Protect file gets the default (on),
            // recorded once as a version (`Protect on · default`).
            mcp::protect::start();
            mcp::doctrine_versions::start();
            // r24 B11: the contest switch (`contest-changed`).
            mcp::contest::start(app.handle().clone());

            // Rust-side update check — webview-independent, so a build that
            // breaks its own frontend can still download + stage its replacement
            // and notify the user natively. Applies on next restart (never
            // interrupts a live session).
            updater::check_and_stage_on_startup(app.handle().clone());

            // A window whose page process died comes back by itself.
            mcp::window_rescue::start(app.handle().clone());

            // Rust-driven sync tick. The JS-side setTimeout loop can stall
            // under WKWebView occlusion even with App Nap suppressed, so we
            // also emit a tick from Rust at the same cadence. The frontend's
            // syncGameState is debounced, so a double-fire is harmless.
            {
                let app_handle_tick = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    use tauri::Emitter;
                    loop {
                        let interval_ms = game_state::current_sync_interval_ms();
                        tokio::time::sleep(std::time::Duration::from_millis(interval_ms)).await;
                        let _ = mcp::events::emit(&app_handle_tick, mcp::events::AppEvent::SyncTick);
                        // Watchdog lives on THIS timer (not the sync tick) so a
                        // dead webview/sync pipeline is still detected. Cheap:
                        // self-throttles to one detection pass per minute.
                        // catch_unwind: this task is the resilience backstop —
                        // a panic in a detection or remedy must not kill the
                        // sync-tick fallback AND the watchdog in one stroke.
                        let check = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            mcp::watchdog::check(&app_handle_tick);
                            // Backstop for the raid retune: a `shield_change`
                            // frame can be shed (the ingest path sheds while a
                            // bulk refresh drains), and a refresh installs a
                            // whole new snapshot with no frame at all. Rides
                            // this timer rather than `watchdog::check` because
                            // that self-throttles to once a minute and a raid
                            // window is only a few minutes long; `sweep` has
                            // its own, tighter throttle.
                            hasher::retune::sweep(&app_handle_tick);
                            hasher::kept::sweep(&app_handle_tick);
                        }));
                        if check.is_err() {
                            mcp::telemetry::tlog(
                                "watchdog",
                                mcp::telemetry::Sev::Error,
                                "watchdog check or raid retune sweep panicked — resilience loop continuing",
                            );
                        }
                    }
                });
            }

            // Restore persisted PoW knobs (they were memory-only atomics that
            // reset on every restart before hash_config.json existed).
            hasher::load_persisted_config();

            // Start MCP server (auto-enable on first run)
            let mut mcp_config = mcp::config::McpConfig::load();
            if !mcp_config.enabled {
                mcp_config.enabled = true;
                mcp_config.ensure_token();
                let _ = mcp_config.save();
            }
            let mcp_port = mcp_config.port;
            let mcp_token = mcp_config.bearer_token.clone().unwrap_or_default();
            // Signing-throughput knobs (persisted in mcp_config.json, live-
            // settable via `structs_system config`).
            mcp::vplayer_bridge::set_sign_mode(&mcp_config.sign_mode);
            mcp::verify::set_source(&mcp_config.verify_source);
            mcp::perception::set_snapshot_source(&mcp_config.snapshot_source);
            // Load the local source of truth NOW, not on the first scan: the
            // loops wait for it instead of reading the chain per player.
            {
                let client = mcp::cosmos_client::CosmosClient::new();
                tauri::async_runtime::spawn(async move {
                    mcp::perception::request_refresh(&client);
                });
            }
            // Native signer: load the key from the OS keychain (off-thread);
            // until the game hands one over, native modes fall back to the webview.
            mcp::native_signer::init();
            mcp::grass_native::set_source(&mcp_config.grass_source);
            mcp::grass_native::init(app.handle().clone());
            mcp::history::init();
            // G2: the join record and device activity, written down as the app sees them.
            mcp::join_record::spawn();
            mcp::device_activity::spawn();
            if let Some(cap) = mcp_config.tx_gate_cap {
                mcp::tx_gate::set_cap(cap);
            }
            {
                let registry = app.handle().state::<std::sync::Arc<hasher::types::TaskRegistry>>().inner().clone();
                let app_handle_mcp = app.handle().clone();
                std::thread::spawn(move || {
                    let rt = tokio::runtime::Runtime::new().unwrap();
                    rt.block_on(async {
                        match mcp::server::McpServer::start(registry, app_handle_mcp).await {
                            Ok(_server) => {
                                eprintln!("[Structs MCP] Server started successfully");
                                loop {
                                    tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
                                }
                            }
                            Err(e) => {
                                eprintln!("[Structs MCP] Failed to start: {}", e);
                            }
                        }
                    });
                });
            }

            // Print MCP connection info to the JS console after page loads
            let mcp_js = format!(
                r#"
                setTimeout(function() {{
                    console.log('%c Structs MCP Server ', 'background: #43CDB6; color: #133546; font-weight: bold; padding: 4px 8px;');
                    console.log('URL:   http://127.0.0.1:{port}/mcp');
                    console.log('Token: {token}');
                    console.log('');
                    console.log('Claude Code config (~/.claude.json):');
                    console.log(JSON.stringify({{
                        mcpServers: {{
                            "structs-game": {{
                                type: "http",
                                url: "http://127.0.0.1:{port}/mcp",
                                headers: {{
                                    Authorization: "Bearer {token}"
                                }}
                            }}
                        }}
                    }}, null, 2));
                }}, 2000);
                "#,
                port = mcp_port,
                token = mcp_token,
            );
            window.eval(&mcp_js).ok();

            // structs:// links: those that arrive while the app runs, and the
            // one that launched it (if any) — after the main window exists.
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                // The bundle registers the scheme on macOS (Info.plist) and in
                // the Windows/Linux installers; this covers dev runs there.
                #[cfg(any(target_os = "windows", target_os = "linux"))]
                if let Err(e) = app.deep_link().register_all() {
                    eprintln!("[deeplink] scheme not registered: {e}");
                }
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    for url in event.urls() {
                        deeplink::handle(&handle, url.as_str());
                    }
                });
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    for url in urls {
                        deeplink::handle(app.handle(), url.as_str());
                    }
                }
            }
            Ok(())
        })
        .build(app_context())
        .expect("error while building structs app")
        .run(|_app_handle, event| {
            // Mark shutdown BEFORE windows are torn down, so the board window's
            // close handler treats app-exit teardown as "leave the reopen flag
            // set" (it was open at quit) rather than a user dismiss.
            if let tauri::RunEvent::ExitRequested { .. } = event {
                mcp::command_windows::note_console_quitting();
            }
        });
}
