//! The viz queries on a fixture `grass_events` slice that reproduces CANON's
//! day (Scope Armada = Vesk + replicants; 07:13 Nov 30 → 07:13 Dec 1):
//! ore in 2,134 = 214 mined + 1,920 taken (6 landings × 320), refined 188,
//! α net +140 = 188 − 6 infused − 42 bounty. Mine waves are V1 frame 3's
//! (10:33 · 17:32 · 23:03 · 06:02–06:20 = 54 · 53 · 54 · 53), so the 03:10
//! readout is V1 frame 2's (ore +1,573, α +188).

use super::*;
use crate::mcp::rollup;
use serde_json::json;

const NOW: f64 = 1_796_109_180_000.0; // 07:13 Dec 1 (UTC)
const DEC1: f64 = NOW - (7.0 * 60.0 + 13.0) * 60_000.0;
const NOV30: f64 = DEC1 - 86_400_000.0;

fn at(day: u8, h: u32, m: u32) -> f64 {
    (if day == 0 { NOV30 } else { DEC1 }) + (h as f64 * 60.0 + m as f64) * 60_000.0
}

const VESK: &str = "1-100";

fn productive(i: usize) -> String {
    format!("1-{}", 201 + i)
}
fn raider(i: usize) -> String {
    format!("1-{}", 301 + i)
}

fn fleet_owner(f: &str) -> Option<String> {
    f.strip_prefix("9-").map(|n| format!("1-{n}"))
}
fn guild_of(p: &str) -> Option<String> {
    let n: u64 = p.strip_prefix("1-")?.parse().ok()?;
    Some(if n < 500 { "0-1".into() } else { "0-2".into() })
}

fn ctx() -> Ctx<'static> {
    let mut team = HashSet::new();
    let mut groups = HashMap::new();
    team.insert(VESK.to_string());
    groups.insert(VESK.to_string(), "primary");
    for i in 0..72 {
        team.insert(productive(i));
        groups.insert(productive(i), "productive");
    }
    for i in 0..9 {
        team.insert(raider(i));
        groups.insert(raider(i), "raider");
    }
    Ctx { now_ms: NOW, primary: Some(VESK.into()), team, groups, lk: Lookups { fleet_owner: &fleet_owner, guild_of: &guild_of } }
}

fn db() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch(
        "CREATE TABLE grass_events (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, category TEXT NOT NULL, subject TEXT, detail TEXT, owner_id TEXT);
         CREATE TABLE pow_solves (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, object_id TEXT NOT NULL, task_type TEXT NOT NULL, engine TEXT NOT NULL,
           difficulty INTEGER NOT NULL, difficulty_target INTEGER NOT NULL, duration_ms REAL NOT NULL, iterations INTEGER, hashrate REAL, struct_type TEXT, planet_id TEXT, owner_id TEXT);
         CREATE TABLE tx_attempts (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, context TEXT NOT NULL, action TEXT NOT NULL, player_id TEXT,
           attempt INTEGER NOT NULL DEFAULT 1, outcome TEXT NOT NULL, tx_hash TEXT, code INTEGER, raw_error TEXT, translated TEXT, duration_ms REAL);
         CREATE TABLE events (id INTEGER PRIMARY KEY, ts_ms REAL NOT NULL, component TEXT NOT NULL, severity TEXT NOT NULL, message TEXT NOT NULL, kv TEXT);
         CREATE TABLE loop_runs (run_id INTEGER PRIMARY KEY, loop_name TEXT NOT NULL, started_ms REAL NOT NULL, finished_ms REAL,
           players_scanned INTEGER NOT NULL DEFAULT 0, actions_fired INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0, notes TEXT);",
    )
    .unwrap();
    rollup::ensure_schema(&c).unwrap();
    c
}

fn put(c: &Connection, ts: f64, cat: &str, subject: &str, d: Value) {
    let owner = crate::mcp::telemetry::grass_owner(&d).unwrap_or_default();
    c.execute(
        "INSERT INTO grass_events (ts_ms, category, subject, detail, owner_id) VALUES (?1,?2,?3,?4,?5)",
        rusqlite::params![ts, cat, subject, d.to_string(), owner],
    )
    .unwrap();
}

fn ledger(action: &str, denom: &str, dir: &str, owner: &str, amount: f64, other: Option<&str>) -> Value {
    json!({
        "action": action, "denom": denom, "direction": dir, "owner_id": owner, "owner_type": "player",
        "player_id": owner, "guild_id": guild_of(owner), "amount_p": amount,
        "counterparty_owner_id": other, "counterparty_guild_id": other.and_then(guild_of).unwrap_or("noGuild".into()),
    })
}

fn raid(c: &Connection, ts: f64, status: &str, planet: &str, defender: &str, attacker: &str) {
    let fleet = format!("9-{}", attacker.trim_start_matches("1-"));
    put(c, ts, "raid_status", &format!("structs.planet.{planet}.{defender}"), json!({
        "status": status, "planet_id": planet, "player_id": defender, "fleet_id": fleet, "seized_ore": "0",
    }));
}

fn volley(c: &Connection, ts: f64, planet: &str, attacker: &str, killed: &[&str]) {
    let shots: Vec<Value> = killed
        .iter()
        .map(|t| json!({ "targetPlayerId": t, "targetDestroyed": true, "targetStructOperatingAmbit": "space", "targetStructId": "5-1" }))
        .collect();
    put(c, ts, "struct_attack", &format!("structs.planet.{planet}.1-999"), json!({ "attackerPlayerId": attacker, "eventAttackShotDetail": shots }));
}

/// CANON's day, frame by frame.
fn canon_day(c: &Connection) {
    // The heartbeat: a block frame every minute, but nothing 04:02–04:12.
    let mut t = NOV30 + (7.0 * 60.0 + 13.0) * 60_000.0;
    while t <= NOW {
        let silent = t >= at(1, 4, 2) && t < at(1, 4, 12);
        if !silent {
            put(c, t + 1_000.0, "block", "structs.block", json!({ "height": 1 }));
        }
        t += 60_000.0;
    }
    // Mine waves (V1 frame 3): 54 · 53 · 54 · 53 = 214.
    let mut rig = 0usize;
    for (day, h, m, n) in [(0u8, 10u32, 33u32, 54usize), (0, 17, 32, 53), (0, 23, 3, 54), (1, 6, 2, 53)] {
        for k in 0..n {
            let ts = at(day, h, m) + (k as f64) * 20_000.0;
            let who = productive(rig % 72);
            rig += 1;
            put(c, ts, "mined", "s", ledger("mined", "ore", "credit", &who, 1.0, None));
        }
    }
    // Refine 188: 62 · 64 · 62 in the 09:00, 17:00 and 01:00 hours.
    let mut k = 0usize;
    for (day, h, n) in [(0u8, 9u32, 62usize), (0, 17, 64), (1, 1, 62)] {
        for j in 0..n {
            let ts = at(day, h, 0) + j as f64 * 50_000.0;
            let who = productive(k % 72);
            k += 1;
            put(c, ts, "refined", "s", ledger("refined", "ore", "debit", &who, 1.0, None));
            put(c, ts, "refined", "s", ledger("refined", "ualpha", "credit", &who, 1_000_000.0, None));
        }
    }
    // Sweep 160 to Vesk: 52 · 54 · 48, then 6 at 05:02.
    for (day, h, m, n) in [(0u8, 10u32, 30u32, 52.0f64), (0, 18, 30, 54.0), (1, 2, 30, 48.0), (1, 5, 2, 6.0)] {
        let ts = at(day, h, m);
        let who = productive(0);
        put(c, ts, "sent", "s", ledger("sent", "ualpha", "debit", &who, n * 1e6, Some(VESK)));
        put(c, ts, "received", "s", ledger("received", "ualpha", "credit", VESK, n * 1e6, Some(&who)));
    }
    // Infuse 6 at 05:10: the debit, and the stake leg that is not α leaving.
    put(c, at(1, 5, 10), "infused", "s", ledger("infused", "ualpha", "debit", VESK, 6e6, None));
    put(c, at(1, 5, 10), "infused", "s", ledger("infused", "ualpha.infused", "credit", VESK, 6e6, None));
    // The bounty at 06:10: 42 α to three outsiders (Ilse, Pike, Quell).
    for who in ["1-601", "1-602", "1-603"] {
        put(c, at(1, 6, 10), "sent", "s", ledger("sent", "ualpha", "debit", VESK, 14e6, Some(who)));
        put(c, at(1, 6, 10), "received", "s", ledger("received", "ualpha", "credit", who, 14e6, Some(VESK)));
    }
    // Six landings × 320 ore.
    for (i, (day, h, m)) in [(0u8, 8u32, 5u32), (0, 12, 30), (0, 16, 55), (0, 20, 20), (1, 1, 12), (1, 4, 40)].iter().enumerate() {
        let (r, victim, planet) = (raider(i), format!("1-{}", 501 + i), format!("2-{}", 501 + i));
        let ts = at(*day, *h, *m);
        raid(c, ts, "raidSuccessful", &planet, &victim, &r);
        put(c, ts, "seized", "s", ledger("seized", "ore", "credit", &r, 320.0, Some(&victim)));
        put(c, ts, "forfeited", "s", ledger("forfeited", "ore", "debit", &victim, 320.0, Some(&r)));
    }
    // Two defeats: the raider's Command Ship dies each time.
    for (r, day, h, m) in [(raider(6), 0u8, 10u32, 10u32), (raider(7), 0, 23, 45)] {
        raid(c, at(day, h, m), "attackerDefeated", "2-700", "1-700", &r);
        volley(c, at(day, h, m), "2-700", "1-700", &[r.as_str()]);
    }
    raid(c, at(0, 14, 30), "demilitarized", "2-701", "1-701", &raider(5));
    // 06:40: Oriel-88 loses two hulls in one volley at 2-5307, leaves 06:41.
    volley(c, at(1, 6, 40), "2-5307", "1-5307", &[raider(8).as_str(), raider(8).as_str()]);
    raid(c, at(1, 6, 41), "attackerRetreated", "2-5307", "1-5307", &raider(8));
    // On us: three repelled, Kestrin left at 03:14 with nothing.
    for (day, h, m) in [(1u8, 0u32, 20u32), (0, 9, 40), (0, 18, 5)] {
        raid(c, at(day, h, m), "attackerDefeated", "2-4410", VESK, "1-2207");
    }
    raid(c, at(1, 3, 14), "attackerRetreated", "2-4410", VESK, "1-2207");
    // Somebody else's galaxy business, which no Armada figure may count.
    put(c, at(0, 12, 0), "mined", "s", ledger("mined", "ore", "credit", "1-800", 5.0, None));
    put(c, at(0, 12, 0), "sent", "s", ledger("sent", "ualpha", "debit", "1-800", 9e6, Some("1-801")));
    // After the clock: never counted.
    put(c, NOW + 60_000.0, "mined", "s", ledger("mined", "ore", "credit", &productive(1), 1.0, None));
}

#[test]
fn the_day_reproduces_canon() {
    let c = db();
    canon_day(&c);
    let v = day(&c, &ctx(), Window::H24, &Scope::Armada).unwrap();
    let t = &v["totals"];
    assert_eq!(t["ore_mined_g"], 214.0);
    assert_eq!(t["ore_taken_g"], 1920.0);
    assert_eq!(t["ore_in_g"], 2134.0);
    assert_eq!(t["ore_refined_g"], 188.0);
    assert_eq!(t["ore_lost_g"], 0.0);
    assert_eq!(t["ore_net_g"], 1946.0);
    assert_eq!(t["alpha_refined_ualpha"], 188e6);
    assert_eq!(t["alpha_infused_ualpha"], 6e6);
    assert_eq!(t["alpha_out_ualpha"], 42e6);
    assert_eq!(t["alpha_net_ualpha"], 140e6);
    // 24 h is 145 ten-minute bins on the clock (V1 frame 1).
    assert_eq!(v["bins"].as_array().unwrap().len(), 145);
    assert_eq!(v["bin_ms"], 600_000);
    let bins: Vec<f64> = v["bins"].as_array().unwrap().iter().map(|b| b.as_f64().unwrap()).collect();
    let i = |ts: f64| bins.iter().rposition(|b| *b <= ts).unwrap();
    // V1 frame 2's readout at 03:10: ore +1,573, α +188.
    assert_eq!(v["ore_net_g"][i(at(1, 3, 10))], 1573.0);
    assert_eq!(v["alpha_net_ualpha"][i(at(1, 3, 10))], 188e6);
    // α reads +140 from 06:10 to now; the last bin ends on the day's totals.
    for b in i(at(1, 6, 10))..145 {
        assert_eq!(v["alpha_net_ualpha"][b], 140e6, "bin {b}");
    }
    assert_eq!(v["ore_net_g"][144], 1946.0);
}

#[test]
fn the_gap_is_a_gap_never_a_zero() {
    let c = db();
    canon_day(&c);
    let v = day(&c, &ctx(), Window::H24, &Scope::Armada).unwrap();
    let gaps = v["gaps"].as_array().unwrap();
    assert_eq!(gaps.len(), 1, "{gaps:?}");
    assert_eq!(gaps[0]["from_ms"], at(1, 4, 2));
    assert_eq!(gaps[0]["to_ms"], at(1, 4, 12));
    let bins: Vec<f64> = v["bins"].as_array().unwrap().iter().map(|b| b.as_f64().unwrap()).collect();
    let i = |ts: f64| bins.iter().rposition(|b| *b <= ts).unwrap();
    assert_eq!(v["cover"][i(at(1, 4, 0))], 0.2);
    assert_eq!(v["cover"][i(at(1, 4, 10))], 0.8);
    assert_eq!(v["cover"][i(at(1, 3, 0))], 1.0);

    // A window the record never heard: every series null, every total null.
    let quiet = db();
    let v = day(&quiet, &ctx(), Window::H24, &Scope::Armada).unwrap();
    assert!(v["ore_net_g"].as_array().unwrap().iter().all(Value::is_null));
    assert!(v["totals"]["alpha_net_ualpha"].is_null());
    assert!(v["totals"]["ore_mined_g"].is_null());
}

#[test]
fn the_day_s_markers_are_canon_s_events() {
    let c = db();
    canon_day(&c);
    let ctx = ctx();
    let s = read_series(&c, &ctx, Window::H24, &Scope::Armada).unwrap();
    let marks = combat_markers(&s, &Scope::Armada, &ctx);
    let counts = marker_counts(&marks);
    assert_eq!(counts["by_us"], json!({ "landed": 6, "defeated": 2, "voided": 1, "left": 1 }));
    assert_eq!(counts["on_us"], json!({ "repelled": 3, "attacker_left": 1 }));
    // Hulls lost together are one mark with their count: 1 · 1 · 2 = 4.
    let hulls: Vec<u32> = marks.iter().filter(|m| m.lane == "hulls").map(|m| m.count).collect();
    assert_eq!(hulls, vec![1, 1, 2]);
    assert_eq!(counts["hulls"]["lost"], 4);
}

#[test]
fn the_flow_splits_the_day_canon_s_way() {
    let c = db();
    canon_day(&c);
    let v = flow(&c, &ctx(), Window::H24, &Scope::Armada).unwrap();
    let s = &v["stages"];
    assert_eq!(s["ore_in_g"], 2134.0);
    assert_eq!(s["landings"], 6);
    assert_eq!(s["refined_ualpha"], 188e6);
    assert_eq!(s["swept_ualpha"], 160e6);
    // Vesk 160 = 112 kept + 6 infused + 42 bounty; 28 stay on replicants.
    assert_eq!(s["kept_ualpha"], 112e6);
    assert_eq!(s["on_holders_ualpha"], 28e6);
    assert_eq!(s["infused_ualpha"], 6e6);
    assert_eq!(s["paid_out_ualpha"], 42e6);
    assert_eq!(s["alpha_net_ualpha"], 140e6);
    // Ore to refine: 1,920 on raiders · 26 on Productive.
    assert_eq!(s["to_refine_by_group_g"], json!({ "productive": 26.0, "raider": 1920.0 }));
    // Nothing lost: the leak carries nothing and is not red.
    assert_eq!(v["leak"], json!({ "lost_g": 0.0, "red": false }));
}

#[test]
fn scope_filters_rows_never_the_sums_rule() {
    let c = db();
    canon_day(&c);
    // Vesk alone: the sweep arrives from outside him, so it is his α in.
    let me = day(&c, &ctx(), Window::H24, &Scope::Me).unwrap();
    assert_eq!(me["totals"]["alpha_in_ualpha"], 160e6);
    assert_eq!(me["totals"]["alpha_net_ualpha"], 112e6);
    assert_eq!(me["totals"]["ore_mined_g"], 0.0);
    // The galaxy sees the outsider's mining too, and the bounty stays inside it.
    let gx = day(&c, &ctx(), Window::H24, &Scope::Galaxy).unwrap();
    assert_eq!(gx["totals"]["ore_mined_g"], 219.0);
    assert_eq!(gx["totals"]["alpha_out_ualpha"], 0.0);
}

#[test]
fn heartbeat_bins_sit_on_the_five_step_legend() {
    // 0 · 1–4 · 5–9 · 10–19 · 20+ per 10 minutes.
    for (n, want) in [(0, 0), (1, 1), (4, 1), (5, 2), (9, 2), (10, 3), (19, 3), (20, 4), (53, 4)] {
        assert_eq!(level(n, 600_000), want, "{n} proofs");
    }
    // Other bins read at their 10-minute rate: 20 in a 20-minute bin is 10.
    assert_eq!(level(20, 1_200_000), 3);
    assert_eq!(level(10, 300_000), 4);
    assert_eq!(level(1, 3_600_000), 1);

    let c = db();
    canon_day(&c);
    let proof = |ts: f64, task: &str, owner: &str| {
        c.execute(
            "INSERT INTO pow_solves (ts_ms, object_id, task_type, engine, difficulty, difficulty_target, duration_ms, owner_id) VALUES (?1,'5-1',?2,'gpu',5,14000,1.0,?3)",
            rusqlite::params![ts, task, owner],
        )
        .unwrap();
    };
    for k in 0..20 {
        proof(at(1, 6, 2) + k as f64 * 20_000.0, "MINE", &productive(k));
    }
    for k in 0..7 {
        proof(at(1, 1, 0) + k as f64 * 10_000.0, "REFINE", &productive(k));
    }
    proof(at(1, 1, 0), "REFINE", "1-800"); // not the armada's
    let fc = vec![("mine".to_string(), productive(3), 2_593_984u64, Some(at(1, 11, 33)))];
    let v = pulse(&c, &ctx(), Window::H24, &Scope::Armada, &fc).unwrap();
    let bins: Vec<f64> = v["bins"].as_array().unwrap().iter().map(|b| b.as_f64().unwrap()).collect();
    let i = |ts: f64| bins.iter().rposition(|b| *b <= ts).unwrap();
    let mine = &v["rows"][0];
    assert_eq!(mine["task"], "MINE");
    assert_eq!(mine["counts"][i(at(1, 6, 0))], 20);
    assert_eq!(mine["levels"][i(at(1, 6, 0))], 4);
    assert_eq!(mine["levels"][i(at(1, 5, 0))], 0);
    let refine = &v["rows"][1];
    assert_eq!(refine["counts"][i(at(1, 1, 0))], 7);
    assert_eq!(refine["levels"][i(at(1, 1, 0))], 2);
    // The silent span has no level at all.
    assert!(mine["levels"][i(at(1, 4, 0))].is_number(), "a partly heard bin still reads");
    assert_eq!(v["total"], 27);
    // The forecast: 8 hours of the window's own bins; cohort B at 11:33.
    assert_eq!(v["forecast"]["bins"], 48);
    assert_eq!(v["forecast"]["next_wave"]["block"], 2_593_984u64);
    assert_eq!(v["forecast"]["next_wave"]["rigs"], 1);
}

#[test]
fn the_30d_rung_before_the_rollup_s_first_day_is_a_gap_not_zeros() {
    let c = db();
    let ctx = ctx();
    let ours = rollup::Ours { team: ctx.team.clone() };
    // The rollup's record starts 3 days ago; one slot rolled from the record.
    let first = rollup::slot_start(NOW - 3.0 * 86_400_000.0);
    let rows = rollup::SlotRows { owners: [(VESK.to_string(), [("ore_mined", 5.0)].into_iter().collect())].into_iter().collect(), ..Default::default() };
    rollup::write_slot(&c, first, &rows, 360, NOW).unwrap();
    rollup::write_slot(&c, first + rollup::SLOT_MS, &rollup::SlotRows::default(), 360, NOW).unwrap();
    let _ = ours;
    let v = day(&c, &ctx, Window::D30, &Scope::Armada).unwrap();
    assert_eq!(v["source"], "rollup");
    assert_eq!(v["bins"].as_array().unwrap().len(), 121);
    assert_eq!(v["first_record_ms"], first);
    let bins: Vec<i64> = v["bins"].as_array().unwrap().iter().map(|b| b.as_i64().unwrap()).collect();
    let fi = bins.iter().position(|b| *b == first).unwrap();
    for b in 0..fi {
        assert!(v["ore_delta_g"][b].is_null(), "bin {b} before the first day must be a gap");
    }
    assert_eq!(v["ore_delta_g"][fi], 5.0);
    // A rolled-up slot where nothing happened is a real zero.
    assert_eq!(v["ore_delta_g"][fi + 1], 0.0);
    // The span before the first day is one gap.
    let gaps = v["gaps"].as_array().unwrap();
    assert!(gaps[0]["to_ms"].as_f64().unwrap() <= first as f64 + 1.0);
}

#[test]
fn the_rollup_and_the_record_count_the_same_day() {
    let c = db();
    canon_day(&c);
    // A slot rolls whole; the fixture's one frame after the clock is not the day's.
    c.execute("DELETE FROM grass_events WHERE ts_ms > ?1", [NOW]).unwrap();
    let ctx = ctx();
    let ours = rollup::Ours { team: ctx.team.clone() };
    let mut s = rollup::slot_start(NOV30);
    while s < NOW as i64 {
        rollup::roll_slot(&c, s, &ours, &ctx.lk, NOW).unwrap();
        s += rollup::SLOT_MS;
    }
    let mut t = Agg::new();
    for (_, m) in rollup::read_owner_slots(&c, &ctx.team.iter().cloned().collect::<Vec<_>>(), 0, i64::MAX).unwrap() {
        for (k, v) in slot_as_scope(&Scope::Armada, &m) {
            add(&mut t, &k, v);
        }
    }
    // The fixture's day is wider than its slots' edges by minutes only;
    // every fact sits inside the slots rolled.
    assert_eq!(ore_net(&t), 1946.0);
    assert_eq!(alpha_net(&t), 140e6);
    assert_eq!(t["raids_by_landed"], 6.0);
    assert_eq!(t["hulls_lost"], 4.0);
}

#[test]
fn the_verdict_lane_reads_the_status_rows() {
    let c = db();
    let row = |ts: f64, v: &str| {
        c.execute(
            "INSERT INTO events (ts_ms, component, severity, message, kv) VALUES (?1,'status','info',?2,?3)",
            rusqlite::params![ts, format!("{v} · 11 of 12 OK"), json!({ "verdict": v }).to_string()],
        )
        .unwrap();
    };
    let mut t = at(1, 2, 0);
    while t < at(1, 5, 0) {
        let v = if t >= at(1, 4, 2) && t < at(1, 4, 3) { "Stopped" } else if t >= at(1, 2, 30) { "Degraded" } else { "OK" };
        row(t, v);
        t += 60_000.0;
    }
    c.execute("INSERT INTO tx_attempts (ts_ms, context, action, outcome) VALUES (?1,'auto_sweep:1-201','/x','success')", [at(1, 4, 1)]).unwrap();
    c.execute("INSERT INTO tx_attempts (ts_ms, context, action, outcome) VALUES (?1,'auto_sweep:1-201','/x','chain_error')", [at(1, 4, 2)]).unwrap();
    c.execute("INSERT INTO loop_runs (run_id, loop_name, started_ms, errors) VALUES (1,'auto_sweep',?1,1)", [at(1, 4, 2)]).unwrap();
    let v = health(&c, &ctx(), Window::H24).unwrap();
    let bins: Vec<f64> = v["bins"].as_array().unwrap().iter().map(|b| b.as_f64().unwrap()).collect();
    let i = |ts: f64| bins.iter().rposition(|b| *b <= ts).unwrap();
    assert_eq!(v["verdict"][i(at(1, 2, 20))], "ok");
    assert_eq!(v["verdict"][i(at(1, 2, 30))], "degraded");
    assert_eq!(v["verdict"][i(at(1, 4, 0))], "stopped");
    assert!(v["verdict"][i(at(1, 6, 0))].is_null(), "no status row is no verdict");
    let ch: Vec<&str> = v["verdict_changes"].as_array().unwrap().iter().map(|x| x["verdict"].as_str().unwrap()).collect();
    assert_eq!(ch, vec!["ok", "degraded", "stopped", "degraded"]);
    let sweep = v["signatures"].as_array().unwrap().iter().find(|x| x["who"] == "Sweep").unwrap();
    assert_eq!(sweep["outcomes"]["signed"][i(at(1, 4, 0))], 1);
    assert_eq!(sweep["outcomes"]["refused"][i(at(1, 4, 0))], 1);
    assert_eq!(v["loops"][0]["order"], "Sweep");
    assert_eq!(verdict_of("Degraded", None), Some("degraded"));
    assert_eq!(verdict_of("whatever", Some(&json!({ "status": "STOPPED" }))), Some("stopped"));
    assert_eq!(verdict_of("tick", None), None);
}

#[test]
fn a_raid_s_lanes_come_from_its_planet_only() {
    let c = db();
    let p = "2-8812";
    let f = |ts: f64, cat: &str, planet: &str, d: Value| put(&c, ts, cat, &format!("structs.planet.{planet}.1-9000"), d);
    f(at(1, 7, 0), "raid_status", p, json!({ "status": "shieldsVulnerable", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301", "block_height": 354 }));
    f(at(1, 7, 1), "block_raid_start", p, json!({ "block_start_raid": 365, "block_height": 365 }));
    f(at(1, 7, 2), "struct_attack", p, json!({ "attackerPlayerId": raider(0), "block_height": 376, "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-33138", "targetStructType": "Command Ship", "targetStructOperatingAmbit": "land",
          "targetHealthBefore": "2", "targetHealthAfter": "0", "targetDestroyed": true }] }));
    f(at(1, 7, 3), "raid_status", p, json!({ "status": "raidSuccessful", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301", "seized_ore": "3900", "block_height": 382 }));
    // A planet whose id has 2-8812 as a prefix is somebody else's raid.
    f(at(1, 7, 2), "struct_attack", "2-88120", json!({ "attackerPlayerId": "1-5", "eventAttackShotDetail": [{ "targetPlayerId": "1-6", "targetStructOperatingAmbit": "space" }] }));
    let frames = planet_frames(&c, p, NOW - 3_600_000.0, NOW).unwrap();
    assert_eq!(frames.len(), 4);
    let v = timeline(&frames, &ctx(), &Scope::Armada, p, NOW);
    let land = v["lanes"].as_array().unwrap().iter().find(|l| l["ambit"] == "land").unwrap();
    assert_eq!(land["marks"][0]["side"], "us");
    assert_eq!(land["marks"][0]["destroyed"], true);
    assert_eq!(v["window"][0]["from_block"], 354);
    assert_eq!(v["window"][0]["to_block"], 382);
    // What the command adds must leave the shield-open spans in place.
    let stamped = stamp_timeline(v.clone(), "7d", "record");
    assert_eq!(stamped["window"], v["window"]);
    assert_eq!(stamped["window"][0]["from_block"], 354);
    assert_eq!(stamped["window_word"], "7d");
    assert_eq!(stamped["source"], "record");
    assert_eq!(v["proof"][0]["from_block"], 365);
    assert_eq!(v["ends"][0]["outcome"], "landed");
    assert_eq!(v["ends"][0]["side"], "us");
    assert_eq!(v["ends"][0]["seized_ore_g"], 3900.0);
    assert!(v["odds"].is_null());
}

#[test]
fn windows_and_scopes_parse_and_bins_sit_on_the_clock() {
    for (w, n) in [("1h", 61), ("8h", 97), ("24h", 145), ("7d", 169), ("30d", 121)] {
        let g = Grid::new(Window::parse(Some(w)).unwrap(), NOW);
        assert_eq!(g.n, n, "{w}");
        assert_eq!(g.first % g.bin_ms, 0);
    }
    assert!(Window::parse(Some("2h")).is_err());
    assert_eq!(Scope::parse(Some("guild:0-18")).unwrap(), Scope::Guild("0-18".into()));
    assert_eq!(Scope::parse(Some("0-18")).unwrap(), Scope::Guild("0-18".into()));
    assert_eq!(Scope::parse(None).unwrap(), Scope::Armada);
    assert!(Scope::parse(Some("1-195")).is_err());
    // A guild scope is the whole id, never a prefix: 0-1 is not 0-18.
    let ctx = ctx();
    assert!(!Scope::Guild("0-1".into()).has(&ctx, "1-x", Some("0-18")));
    assert!(Scope::Guild("0-18".into()).has(&ctx, "1-x", Some("0-18")));
}

/// r24 N1 (Now's Hulls lane): a hull that took damage and lived is a `hit`
/// mark; a hit and a loss in one minute stay two marks. Kestrin's 03:10 shot
/// took Vesk's Command Ship 6 → 4 (`hit · 1` beside `lost · 4`).
#[test]
fn a_hull_that_lived_is_a_hit_mark_beside_the_losses() {
    let c = db();
    canon_day(&c);
    put(&c, at(1, 3, 10), "struct_attack", "structs.planet.2-4410.1-2207", json!({ "attackerPlayerId": "1-2207", "eventAttackShotDetail": [
        { "targetPlayerId": VESK, "targetStructId": "5-9021", "targetHealthBefore": "6", "targetHealthAfter": "4", "targetDestroyed": false },
        // A shot that missed (evaded) took nothing: no mark.
        { "targetPlayerId": VESK, "targetStructId": "5-9021", "targetHealthBefore": "4", "targetHealthAfter": "4", "targetDestroyed": false, "evaded": true },
    ] }));
    let ctx = ctx();
    let s = read_series(&c, &ctx, Window::H24, &Scope::Armada).unwrap();
    let marks = combat_markers(&s, &Scope::Armada, &ctx);
    let counts = marker_counts(&marks);
    assert_eq!(counts["hulls"], json!({ "lost": 4, "hit": 1 }));
    let hit: Vec<&Marker> = marks.iter().filter(|m| m.kind == "hit").collect();
    assert_eq!(hit.len(), 1);
    assert_eq!(hit[0].t_ms, at(1, 3, 10));
    assert_eq!(hit[0].planet.as_deref(), Some("2-4410"));
    assert_eq!(hit[0].other.as_deref(), Some("1-2207"));
}

// ── r24 5M · Military ────────────────────────────────────────────────────────

/// 2C's hook rows (`hulls_rebuilt`, `erased_blocks_*`) count on every rung,
/// not only on 30d's rolled slots: Vant-21's 07:02 rebuild and Patrol's
/// erased mining are in the Record's 24 h, its 8 h and its 1 h (the 06:00
/// slot meets 06:13–07:13), and in 30d before the slot is rolled.
#[test]
fn hook_rows_count_on_every_window() {
    let c = db();
    canon_day(&c);
    let ctx = ctx();
    rollup::hook_add(&c, &raider(0), "hulls_rebuilt", 1.0, at(1, 7, 2)).unwrap();
    rollup::hook_add(&c, &raider(1), "erased_blocks_dealt", 6570.0, at(1, 3, 20)).unwrap();
    // Not ours: never in scope Armada.
    rollup::hook_add(&c, "1-999", "hulls_rebuilt", 5.0, at(1, 7, 2)).unwrap();
    for w in [Window::H1, Window::H8, Window::H24, Window::D7, Window::D30] {
        let v = record(&c, &ctx, w, &Scope::Armada, false).unwrap();
        assert_eq!(v["hulls_rebuilt"], 1.0, "{} hulls_rebuilt", w.word());
    }
    let h1 = record(&c, &ctx, Window::H1, &Scope::Armada, false).unwrap();
    assert!(h1["erased_blocks"]["dealt"].is_null(), "03:20 is not in the last hour's slot");
    for w in [Window::H8, Window::H24, Window::D7, Window::D30] {
        let v = record(&c, &ctx, w, &Scope::Armada, false).unwrap();
        assert_eq!(v["erased_blocks"]["dealt"], 6570.0, "{} erased", w.word());
        assert!(v["erased_blocks"]["by_fire"].is_null(), "no hook written: absent, never 0");
    }
    // Hulls lost by type sum to hulls lost (the Net at board prices prices each);
    // the fixture's shots name no type. 30d keeps no type: absent.
    let d24 = record(&c, &ctx, Window::H24, &Scope::Armada, false).unwrap();
    let typed: u64 = d24["hulls_lost_types"].as_object().unwrap().values().map(|v| v.as_u64().unwrap()).sum();
    assert_eq!(typed as f64, d24["hulls_lost"].as_f64().unwrap());
    assert_eq!(d24["hulls_lost_types"]["unknown"], 4);
    assert!(record(&c, &ctx, Window::D30, &Scope::Armada, false).unwrap()["hulls_lost_types"].is_null());
    // Scope Me (Vesk) holds neither.
    let me = record(&c, &ctx, Window::H24, &Scope::Me, false).unwrap();
    assert!(me["hulls_rebuilt"].is_null());
    // A rolled slot is read whole from the rollup, never twice.
    let ours = rollup::Ours { team: ctx.team.clone() };
    rollup::roll_slot(&c, rollup::slot_start(at(1, 7, 2)) - rollup::SLOT_MS, &ours, &ctx.lk, NOW).unwrap();
    let d30 = record(&c, &ctx, Window::D30, &Scope::Armada, false).unwrap();
    assert_eq!(d30["erased_blocks"]["dealt"], 6570.0);
}

/// Readiness's four facts come from the snapshot: the fleet's Command Ship
/// and its state, home or away, the own hull that guards it, and the charge
/// against that hull's own shot (unguarded: the cheapest armed hull).
#[test]
fn ready_facts_read_the_command_ship_its_guard_and_the_charge() {
    use crate::mcp::perception::{Snapshot, StructRow, GRID_ATTRS, STRUCT_ATTRS};
    let mut s = Snapshot::default();
    let si = |n: &str| STRUCT_ATTRS.iter().position(|x| *x == n).unwrap();
    let put_struct = |s: &mut Snapshot, id: &str, ty: &str, status: u64, protects: u64| {
        s.structs.insert(id.into(), StructRow { id: id.into(), type_id: ty.into(), owner: "1-195".into(), location_type: "fleet".into(), location_id: "9-195".into(), ..Default::default() });
        let mut a = [0u64; 7];
        a[si("status")] = status;
        a[si("protectedStructIndex")] = protects;
        s.struct_attrs.insert(id.into(), a);
    };
    s.players.insert("1-195".into(), json!({ "planetId": "2-4410", "fleetId": "9-195" }));
    s.fleets.insert("9-195".into(), json!({ "commandStruct": "5-9021", "locationId": "2-4410", "space": ["5-9040"], "land": ["5-9044"] }));
    put_struct(&mut s, "5-9021", "1", 7, 0); // Command Ship, online
    put_struct(&mut s, "5-9040", "3", 7, 0); // Starfighter, 3 a shot
    put_struct(&mut s, "5-9044", "4", 7, 0); // Frigate, 5 a shot
    let mut g = [0u64; crate::mcp::perception::GRID_N];
    g[GRID_ATTRS.iter().position(|x| *x == "lastAction").unwrap()] = 2_591_335;
    s.grid.insert("1-195".into(), g);
    let costs: HashMap<String, Option<u64>> = [("1".into(), Some(3)), ("3".into(), Some(3)), ("4".into(), Some(5))].into_iter().collect();
    let v = ready_facts(&s, "1-195", 2_591_340, &costs);
    assert_eq!(v["cmd"], "online");
    assert_eq!(v["home"], true);
    assert_eq!(v["guarded"], false, "nothing protects 5-9021");
    assert_eq!(v["cost"], 3, "unguarded: the Starfighter a Guard would send");
    assert_eq!(v["charge"], 5);
    // The Frigate guards it: its own shot (5) is the bar.
    put_struct(&mut s, "5-9044", "4", 7, 9021);
    let v = ready_facts(&s, "1-195", 2_591_340, &costs);
    assert_eq!(v["guarded"], true);
    assert_eq!(v["guard"], "5-9044");
    assert_eq!(v["cost"], 5);
    // Fleet away: not home. A destroyed guard is no guard.
    s.fleets.insert("9-195".into(), json!({ "commandStruct": "5-9021", "locationId": "2-8812" }));
    put_struct(&mut s, "5-9044", "4", 7 | 32, 9021);
    let v = ready_facts(&s, "1-195", 2_591_340, &costs);
    assert_eq!(v["home"], false);
    // No Command Ship: `none`; an unknown player: null.
    s.fleets.insert("9-195".into(), json!({ "locationId": "2-4410" }));
    assert_eq!(ready_facts(&s, "1-195", 2_591_340, &costs)["cmd"], "none");
    assert!(ready_facts(&s, "1-404", 2_591_340, &costs).is_null());
}

#[test]
fn station_power_reads_only_this_armadas_connections() {
    let mut snapshot = crate::mcp::perception::Snapshot::default();
    for (id, station) in [(VESK, "4-37"), ("1-201", "4-38"), ("1-600", "4-37")] {
        snapshot.players.insert(id.into(), json!({ "substationId": station }));
    }
    let reading = wall_reading(&snapshot, &ctx(), &Scope::Armada, "substation", Some("4-37"), Some(&HashMap::new()), 0);
    let cells = reading["cells"].as_array().unwrap();
    assert_eq!(cells.len(), 1);
    assert_eq!(cells[0]["id"], VESK);
    assert!(cells[0]["ready"].is_null());
    assert!(cells[0]["share_mw"].is_null());
    assert_eq!(reading["substations"][0]["members_in_scope"], 1);
    let team = ctx();
    snapshot.players.get_mut(VESK).unwrap()["pfp_client_render_attributes"] = json!("{\"head\":29}");
    let margins = wall_reading(&snapshot, &team, &Scope::Armada, "substation", None, None, 0);
    assert_eq!(margins["operator"], json!(team.primary));
    let missing = margins["unread_players"].as_array().unwrap();
    assert_eq!(missing.len() + margins["cells"].as_array().unwrap().len(), team.team.len());
    assert!(missing.iter().all(|row| !snapshot.players.contains_key(row["id"].as_str().unwrap())));
    assert_eq!(margins["cells"].as_array().unwrap().iter().find(|row| row["id"] == VESK).unwrap()["pfp_attrs"], "{\"head\":29}");
    let unfiltered = wall_reading(&snapshot, &ctx(), &Scope::Armada, "substation", None, Some(&HashMap::new()), 0);
    assert_eq!(unfiltered["cells"].as_array().unwrap().len(), 2);
    assert!(unfiltered["cells"][0]["ready"].is_object());
}

#[test]
fn guild_power_uses_membership_in_the_observed_snapshot() {
    let mut snapshot = crate::mcp::perception::Snapshot::default();
    snapshot.players.insert(VESK.into(), json!({"guildId":"0-2","substationId":"4-37"}));
    snapshot.players.insert("1-600".into(), json!({"guild_id":"0-7","substationId":"4-37"}));
    let result = wall_reading(&snapshot, &ctx(), &Scope::Guild("0-7".into()), "substation", None, None, 0);
    assert_eq!(result["cells"].as_array().unwrap().len(), 1);
    assert_eq!(result["cells"][0]["id"], "1-600");
    assert!(result["cells"][0]["ready"].is_null());
    assert_eq!(result["substations"][0]["members_in_scope"], 1);
}

/// REVIEW_2 fix-first 1 and 2, shaped like the raid on 2-111085: the owner's
/// own fleet came home the day before, our fleet arrived at 01:03 and left at
/// 01:55, and our attackers died to return fire.
#[test]
fn a_raid_runs_from_the_raiders_arrival_and_counts_attackers_killed_by_return_fire() {
    let c = db();
    let p = "2-111085";
    let f = |ts: f64, cat: &str, d: Value| put(&c, ts, cat, &format!("structs.planet.{p}.1-9000"), d);
    // The defender's own fleet, home the morning before: not this raid.
    f(at(0, 10, 38), "fleet_arrive", json!({ "fleet_id": "9-9000", "planet_id": p }));
    // An earlier raid on the same planet, by somebody else, ended.
    f(at(0, 12, 0), "raid_status", json!({ "status": "initiated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-7000" }));
    f(at(0, 12, 5), "struct_attack", json!({ "attackerPlayerId": "1-7000", "attackerStructId": "5-70", "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-90", "targetStructOperatingAmbit": "land", "targetDestroyed": true }] }));
    f(at(0, 12, 30), "raid_status", json!({ "status": "attackerRetreated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-7000" }));
    // Ours.
    f(at(1, 1, 3), "fleet_arrive", json!({ "fleet_id": "9-301", "planet_id": p, "block_height": 500 }));
    f(at(1, 1, 3), "raid_status", json!({ "status": "initiated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301", "block_height": 500 }));
    // The target's own counter kills our attacker.
    f(at(1, 1, 10), "struct_attack", json!({ "attackerPlayerId": raider(0), "attackerStructId": "5-1", "attackerStructType": "Starfighter",
        "attackerHealthBefore": "2", "attackerHealthAfter": "0", "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-90", "targetStructType": "Command Ship", "targetStructOperatingAmbit": "space",
          "targetHealthBefore": "6", "targetHealthAfter": "4", "targetCountered": true, "targetCounterDestroyedAttacker": true }] }));
    // A defender's counter kills the next one; its shot destroys the blocker that stepped in.
    f(at(1, 1, 20), "struct_attack", json!({ "attackerPlayerId": raider(0), "attackerStructId": "5-2", "attackerStructType": "Starfighter", "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-90", "targetStructType": "Command Ship", "targetStructOperatingAmbit": "space", "blocked": true,
          "blockedByStructId": "5-939896", "blockedByStructType": "Frigate", "blockerDestroyed": true,
          "eventAttackDefenderCounterDetail": [{ "counterByStructId": "5-91", "counterDamage": "2", "counterDestroyedAttacker": true }] }] }));
    // The planet's cannon kills the third, after it destroyed a target.
    f(at(1, 1, 30), "struct_attack", json!({ "attackerPlayerId": raider(0), "attackerStructId": "5-3", "attackerStructType": "Tank",
        "planetaryDefenseCannonDamageDestroyedAttacker": true, "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-92", "targetStructType": "Tank", "targetStructOperatingAmbit": "land", "targetDestroyed": true },
        { "targetPlayerId": "1-9000", "targetStructId": "5-93", "targetStructType": "Tank", "targetStructOperatingAmbit": "land" }] }));
    // One that lived.
    f(at(1, 1, 40), "struct_attack", json!({ "attackerPlayerId": raider(0), "attackerStructId": "5-4", "attackerStructType": "Tank",
        "attackerHealthBefore": 3, "attackerHealthAfter": 2, "eventAttackShotDetail": [
        { "targetPlayerId": "1-9000", "targetStructId": "5-93", "targetStructType": "Tank", "targetStructOperatingAmbit": "land" }] }));
    f(at(1, 1, 55), "fleet_depart", json!({ "fleet_id": "9-301", "planet_id": p }));
    f(at(1, 1, 55), "raid_status", json!({ "status": "attackerRetreated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301" }));
    let frames = planet_frames(&c, p, NOW - 7.0 * 86_400_000.0, NOW).unwrap();
    let v = timeline(&frames, &ctx(), &Scope::Armada, p, NOW);

    // Fix-first 2: the clock starts at OUR fleet's arrival, 52 minutes before the end.
    let raid = &v["raid"];
    assert_eq!(raid["fleet"], "9-301");
    assert_eq!(raid["raider"], raider(0));
    assert_eq!(raid["defender"], "1-9000");
    assert_eq!(raid["side"], "us");
    assert_eq!(raid["from"], "arrival");
    assert_eq!(raid["from_ms"], at(1, 1, 3));
    assert_eq!(raid["to_ms"], at(1, 1, 55));
    assert_eq!(raid["took_ms"], 52.0 * 60_000.0);
    assert_eq!(raid["after_ms"], at(0, 12, 30), "the raid before this one ends where this one may begin");
    assert_eq!(raid["raider_guild"], "0-1");
    assert_eq!(raid["defender_guild"], "0-2");

    // Fix-first 1: three attackers died to return fire, each once; the blocker died too.
    let marks: Vec<&Value> = v["lanes"].as_array().unwrap().iter().flat_map(|l| l["marks"].as_array().unwrap().iter()).collect();
    let ours_dead: Vec<&str> = marks.iter().filter(|m| m["side"] == "us" && m["attacker_destroyed"] == true).map(|m| m["attacker_struct"].as_str().unwrap()).collect();
    assert_eq!(ours_dead.len(), 3, "{ours_dead:?}");
    for id in ["5-1", "5-2", "5-3"] {
        assert!(ours_dead.contains(&id), "{id} died to return fire");
    }
    assert!(!ours_dead.contains(&"5-4"), "hit, not destroyed");
    let blocker = marks.iter().find(|m| m["blocker_destroyed"] == true).unwrap();
    assert_eq!(blocker["blocker_struct"], "5-939896");
    assert_eq!(blocker["blocker_type"], "Frigate");
    // The cannon's kill is written once, on the volley's last shot.
    let cannon: Vec<&&Value> = marks.iter().filter(|m| m["attacker_struct"] == "5-3").collect();
    assert_eq!(cannon.len(), 2);
    assert_eq!(cannon.iter().filter(|m| m["attacker_destroyed"] == true).count(), 1);
}

#[test]
fn a_raid_with_no_arrival_in_the_record_starts_at_its_initiated_and_a_live_one_has_no_end() {
    let c = db();
    let p = "2-4410";
    let f = |ts: f64, cat: &str, d: Value| put(&c, ts, cat, &format!("structs.planet.{p}.1-9000"), d);
    f(at(1, 2, 0), "raid_status", json!({ "status": "initiated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301" }));
    f(at(1, 2, 9), "raid_status", json!({ "status": "raidSuccessful", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-301", "seized_ore": 12 }));
    let frames = planet_frames(&c, p, NOW - 86_400_000.0, NOW).unwrap();
    let v = timeline(&frames, &ctx(), &Scope::Armada, p, NOW);
    assert_eq!(v["raid"]["from"], "initiated");
    assert_eq!(v["raid"]["took_ms"], 9.0 * 60_000.0);
    assert_eq!(v["raid"]["live"], false);
    // A second raid begins and has not ended.
    f(at(1, 3, 0), "raid_status", json!({ "status": "initiated", "planet_id": p, "player_id": "1-9000", "fleet_id": "9-302" }));
    let frames = planet_frames(&c, p, NOW - 86_400_000.0, NOW).unwrap();
    let v = timeline(&frames, &ctx(), &Scope::Armada, p, NOW);
    assert_eq!(v["raid"]["fleet"], "9-302");
    assert_eq!(v["raid"]["live"], true);
    assert!(v["raid"]["to_ms"].is_null());
    assert!(v["raid"]["took_ms"].is_null());
    assert_eq!(v["raid"]["after_ms"], at(1, 2, 9));
    // No raid in the frames: no raid named.
    let none = timeline(&[], &ctx(), &Scope::Armada, p, NOW);
    assert!(none["raid"].is_null());
}
