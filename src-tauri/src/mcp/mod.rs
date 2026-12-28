pub mod access;
pub mod achievements;
pub mod agent_tasks;
pub mod callsign;
pub mod chain_codec;
pub mod chain_acts; // R: signers (app round 5)
pub mod r2_reads; // R2: reads (app round 5)
pub mod r4_reads; // R4: reads (app round 5)
pub mod raid_sides; // both fleets of raids not yet sent, for the odds (Console v2, War)
pub mod siege_plan; // AS: the siege plan for a shut planet (app round 8)
pub mod join_record; // G2: recorded joins → entry-station stayed (app round 5)
pub mod device_activity; // G2: device activity history (app round 5)
pub mod combat;
pub mod native_signer;
pub mod combat_lists;
pub mod auto_raid;
pub mod command_ship;
pub mod auto_response;
pub mod companion;
pub mod tray; // the menu-bar menu: catalogue, settings, plan
pub mod config;
pub mod config_store;
pub mod cache_store;
pub mod cosmos_client;
pub mod chain_health;
pub mod crew;
pub mod crew_pay;
pub mod depots; // v0.24: Fleet Depots, ships bought and sold for guild tokens
pub mod crew_submit;
pub mod crew_work;
pub mod delegation;
pub mod enrich;
pub mod error_translator;
pub mod auto_build;
pub mod auto_defend;
pub mod auto_harvest;
pub mod command_windows;
pub mod feed;
pub mod needs_you;
pub mod order_book;
pub mod order_outlook;
pub mod order_players;
pub mod order_revisions;
pub mod armada;
pub mod ticket;
pub mod ticket_acts;
pub mod war; // P5-R: prices, targets, raid / raid_bulk / posture Tickets
pub mod terminal;
pub mod terminal_cards;
pub mod charts;
pub mod auto_infuse;
pub mod auto_sweep;
pub mod auto_replicate;
pub mod agreement_extension;
pub mod energy_card;
pub mod contribution;
pub mod onboarding;
pub mod orders;
pub mod onboarding_history;
pub mod onboarding_players;
pub mod pirate;
pub mod rates;
pub mod recipient;
pub mod game_stats;
pub mod grass_native;
pub mod guild_api;
pub mod influence;
pub mod influence_stream;
pub mod guild_economy;
pub mod guild_admin;
pub mod guild_membership;
pub mod guild_founding;
pub mod guild_invite;
pub mod founders;
pub mod guild_treasury;
pub mod power_grid;
pub mod power_outlook;
pub mod providers;
pub mod substations;
pub mod guild_auth;
pub mod guild_power;
pub mod history;
pub mod ledger;
pub mod ledger_tally;
pub mod infra;
pub mod loop_util;
pub mod mandate;
pub mod event_buffer;
pub mod capacity;
pub mod events;
pub mod handler;
pub mod perception;
pub mod pfp;
pub mod policy;
pub mod prompts;
pub mod raid_view;
pub mod production;
pub mod profile;
pub mod readiness;
pub mod variance;
pub mod verify;
pub mod spectator;
pub mod resources;
pub mod roster_cache;
pub mod send_guard;
pub mod schedule;
pub mod sound;
pub mod server;
pub mod skills;
pub mod telemetry;
pub mod tools;
pub mod log_bundle;
pub mod tx_gate;
pub mod types;
pub mod tx_queue;
pub mod tx_retry;
pub mod txq_bridge;
pub mod watchdog;
pub mod window_rescue;
pub mod web_board;
pub mod web_spectator;
pub mod ui_bridge;
pub mod virtual_players;
pub mod vplayer_bridge;
pub mod status; // r24 1A: the one verdict
pub mod signed; // what was signed, each transaction once
pub mod signer;
pub mod ui_prefs;
pub mod rollup;
pub mod told; // what the player was told, and the day's own alarms
pub mod viz;
// r24 2B: Protect my own planet and fleet (Defend and Response).
pub mod protect;
pub mod contest; // r24 B11: is a contest running
pub mod record_hooks; // r24 B10: hours erased, hulls rebuilt
pub mod industry; // r24 5I: Harvest waves, the guild purses you can spend
pub mod diplomacy; // r24 6B: what lies between us and another guild (D1)
pub mod tally; // r24 6C (G5): reaction tallies, the raid room's crowd
pub mod war_record; // r24 6A: Harm, erasures, service records, rivals, a guild's week
pub mod guild_command; // r24 6E: rallies, the ladder, Cluster priority, the War plan (C1)
pub mod doctrine_versions;
pub mod raid_scans;
pub mod planet_namer; // a name for a planet about to be explored, made as the web client makes one
pub mod planet_names; // a planet's on-chain name beside its id, from the snapshot
pub mod replicant_work; // r24 6D (D1): doctrine versions, the player's rules, Restore and Undo

pub mod window_placement;

pub mod console_layouts;
