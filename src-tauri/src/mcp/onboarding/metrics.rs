//! The Console's Metrics room: one row per person, so every view and every
//! filter counts the same list. `terminal_onboarding` answers ready-made
//! figures per segment; here the window does the counting, because a share, a
//! week and a "who are they" list that come from three folds never agree.
//!
//! Replicants are never in it. Test accounts (`is_test_name`) are only when
//! asked for. A child of `onboarding`, whose crawls and caches it reads: it
//! starts no crawl of its own beyond the ones that room already ran.
//!
//! Opening one person reads their last events from the guild's feed, which
//! reaches past the 30 days the daily counts cover.

use super::*;
use crate::mcp::onboarding_players::{epoch_day, PlayerFacts, RaidSeen, Snapshot};

/// What a day held, as bits: small enough to send every day of everyone.
pub const DID: [(&str, u32); 13] = [
    ("mined", 1),
    ("refined", 2),
    ("raid", 4),
    ("mine_step", 8),
    ("refine_step", 16),
    ("build", 32),
    ("attack", 64),
    ("defend", 128),
    ("fleet", 256),
    ("move", 512),
    ("raided", 1024),
    ("attacked", 2048),
    ("played", 4096),
];

fn bit(name: &str) -> u32 {
    DID.iter().find(|(n, _)| *n == name).map_or(0, |(_, b)| *b)
}

/// One feed count (`category/role`) as the bit it sets; `None` = nothing a
/// view asks about.
fn feed_bit(kind: &str) -> Option<u32> {
    Some(bit(match kind {
        "struct_block_ore_mine_start/owner" | "struct_block_ore_mine_start/planet_owner" => "mine_step",
        "struct_block_ore_refine_start/owner" | "struct_block_ore_refine_start/planet_owner" => "refine_step",
        "struct_block_build_start/owner" => "build",
        "struct_attack/attacker" => "attack",
        "struct_attack/target" => "attacked",
        "struct_defense_add/defender" | "struct_defense_remove/defender" => "defend",
        "fleet_depart/fleet_owner" | "fleet_arrive/fleet_owner" => "fleet",
        "struct_move/owner" => "move",
        "raid_status/fleet_owner" => "raid",
        // The planet's owner is on every raid row, their own raids included,
        // so being raided comes from the raid log instead.
        _ => return None,
    }))
}

/// Every day anything is known of, as bits.
pub fn day_bits(p: &PlayerFacts, raid_days: &[i32], raids: &[RaidSeen]) -> BTreeMap<i32, u32> {
    let mut out: BTreeMap<i32, u32> = BTreeMap::new();
    let mut set = |days: &[i32], b: u32| days.iter().for_each(|d| *out.entry(*d).or_default() |= b);
    set(&p.mine_days, bit("mined") | bit("played"));
    set(&p.refine_days, bit("refined") | bit("played"));
    set(raid_days, bit("raid") | bit("played"));
    set(&p.play_days, bit("played"));
    if let Some(t) = p.last_active_ms {
        set(&[epoch_day(t)], bit("played"));
    }
    for (d, kinds) in &p.did {
        // The planet's ore clock also moves without its owner: a raid paused and
        // restarted it, and v0.24.0 reset every one of them the day before it
        // counted. From v0.24.0 only switching a rig on starts it, which the
        // same day's status change shows.
        let theirs = *d >= epoch_day(CHAIN_UPGRADES[1].1) && kinds.contains_key("struct_status/owner");
        let b = kinds.keys().filter(|k| theirs || !k.starts_with("struct_block_ore_") || k.ends_with("/owner")).filter_map(|k| feed_bit(k)).fold(0, |a, b| a | b);
        if b != 0 {
            *out.entry(*d).or_default() |= b;
        }
    }
    for r in raids.iter().filter(|r| !r.mine && r.status == "initiated") {
        if let Some(t) = r.ms {
            *out.entry(epoch_day(t)).or_default() |= bit("raided");
        }
    }
    out
}

/// A player's state now, from the app's own copy of the chain. A field is
/// `null` when that copy does not hold it: unread, not "fine".
fn standing(ids: &HashSet<String>) -> HashMap<String, Value> {
    crate::mcp::perception::with_snapshot(|s| {
        ids.iter()
            .filter_map(|id| {
                let row = s.player_row(id)?;
                let fleet = row.get("fleetId").and_then(Value::as_str).unwrap_or("");
                let planet = row.get("planetId").and_then(Value::as_str).unwrap_or("");
                let ship = s.fleet_row(fleet).and_then(|f| f.get("commandStruct")).and_then(Value::as_str).map(|c| !c.is_empty());
                let unbuilt = s
                    .player_struct_ids(id)
                    .iter()
                    .filter(|sid| s.struct_attr(sid, "blockStartBuild").unwrap_or(0) > 0)
                    .count();
                Some((
                    id.clone(),
                    json!({ "lit": crate::mcp::r4_reads::player_online(s, id), "ship": ship, "explored": !planet.is_empty(), "unbuilt": unbuilt }),
                ))
            })
            .collect()
    })
    .unwrap_or_default()
}

fn person(id: &str, p: &PlayerFacts, u: &Snapshot, raids: &[RaidSeen], session: Option<&PlayerSession>, runs: &[&Run], host: Option<&str>, now_state: Option<&Value>, test: bool) -> Value {
    let stats = u.stats.get(id);
    let raid_days: &[i32] = stats.map_or(&[], |s| &s.raid_days);
    let days: Vec<Value> = day_bits(p, raid_days, raids).into_iter().map(|(d, b)| json!([d, b])).collect();
    let sess = session.filter(|s| !s.events.is_empty());
    let completed = sess.map_or(false, |s| s.completed()) || runs.iter().any(|r| r.outcome == "completed");
    let started = sess.map_or(false, |s| s.reached(LOADING_STEP).is_some()) || !runs.is_empty();
    let offered = started || sess.map_or(false, |s| s.reached(OFFER_STEP).is_some() || s.skipped(OFFER_STEP));
    let guild = owner_guild(Some(p.guild.as_str()), sess.map_or("", |s| s.guild.as_str()), false);
    json!({
        "id": id,
        "name": p.name,
        "guild": guild,
        "host": host,
        "joined": p.created_ms,
        "exact": p.created_ms.map(|t| t >= crate::mcp::pirate::JOIN_DATES_EXACT_FROM_MS),
        "app": sess.map(|s| s.interface.as_str()).filter(|i| !i.is_empty()),
        "version": sess.map(|s| s.version.as_str()).filter(|v| !v.is_empty()),
        // null = no record kept of their sign-up, which is not "no steps".
        "steps": sess.map(|s| s.events.iter().map(|e| json!([e.k, e.t, e.s])).collect::<Vec<_>>()),
        "training": crate::mcp::pirate::tutorial_group(completed, started, offered),
        "runs": runs.len(),
        "last": p.last_active_ms,
        "mined_g": p.mined_g,
        "refined_g": p.refined_g,
        "first_mined": p.first_mined_ms,
        "first_refined": p.first_refined_ms,
        "first_raid": stats.and_then(|s| s.first_raid_ms),
        "raids": stats.map(|s| s.raids_initiated),
        "raids_won": stats.map(|s| s.raids_won),
        "days": days,
        "feed_ms": if p.activity_ms > 0 { json!(p.activity_ms) } else { Value::Null },
        // [when, their own raid, status]
        "log": raids.iter().filter(|r| r.status != "ongoing").filter_map(|r| r.ms.map(|t| json!([t, r.mine, r.status]))).collect::<Vec<_>>(),
        "now": now_state.cloned().unwrap_or(Value::Null),
        "test": test,
    })
}

// ── Releases ────────────────────────────────────────────────────────────────

const RELEASES_URL: &str = "https://api.github.com/repos/playstructs/structs-desktop/releases?per_page=100";
const RELEASES_TTL: Duration = Duration::from_secs(6 * 3_600);
const RELEASES_CACHE: &str = "metrics_releases";
/// Asked again no sooner than this after a failure: the API allows 60 calls an hour.
const RELEASES_RETRY: Duration = Duration::from_secs(15 * 60);

/// A day the game itself changed under everyone's feet.
const CHAIN_UPGRADES: [(&str, i64); 2] = [("v0.23.0", 1_794_873_600_000), ("v0.24.0", 1_798_070_400_000)];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Release {
    pub tag: String,
    pub ms: i64,
}

/// Published releases, newest first. Drafts are nobody's yet.
pub fn releases_from(v: &Value) -> Vec<Release> {
    let mut out: Vec<Release> = v
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["draft"] != json!(true))
        .filter_map(|r| Some(Release { tag: r["tag_name"].as_str()?.to_string(), ms: parse_ts(r["published_at"].as_str()?)? }))
        .collect();
    out.sort_by_key(|r| std::cmp::Reverse(r.ms));
    out
}

/// A fresh page of releases over what was kept: the list serves 100, and
/// older ones must stay on the charts.
pub fn keep_releases(kept: Vec<Release>, fresh: Vec<Release>) -> Vec<Release> {
    let known: HashSet<String> = fresh.iter().map(|r| r.tag.clone()).collect();
    let mut out = fresh;
    out.extend(kept.into_iter().filter(|r| !known.contains(&r.tag)));
    out.sort_by_key(|r| std::cmp::Reverse(r.ms));
    out
}

/// (releases, whether the last ask worked). `None` = never read.
async fn releases(fresh: bool) -> (Option<Vec<Release>>, bool) {
    static HELD: LazyLock<tokio::sync::Mutex<Option<(Instant, Option<Vec<Release>>, bool)>>> = LazyLock::new(|| tokio::sync::Mutex::new(None));
    let mut held = HELD.lock().await;
    if let Some((at, rows, ok)) = held.as_ref() {
        if at.elapsed() < if *ok && !fresh { RELEASES_TTL } else { RELEASES_RETRY } {
            return (rows.clone(), *ok);
        }
    }
    let kept: Option<Vec<Release>> = held.as_ref().and_then(|h| h.1.clone()).or_else(|| crate::mcp::cache_store::load(RELEASES_CACHE));
    let read = async {
        let r = crate::http_proxy::shared_client()
            .get(RELEASES_URL)
            .header("User-Agent", "structs-desktop")
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .ok()?;
        if !r.status().is_success() {
            return None;
        }
        Some(releases_from(&r.json::<Value>().await.ok()?)).filter(|v| !v.is_empty())
    }
    .await;
    let ok = read.is_some();
    let rows = match read {
        Some(new) => {
            let all = keep_releases(kept.unwrap_or_default(), new);
            crate::mcp::cache_store::save_in_background(RELEASES_CACHE, all.clone());
            Some(all)
        }
        None => kept,
    };
    *held = Some((Instant::now(), rows.clone(), ok));
    (rows, ok)
}

// ── The reads ───────────────────────────────────────────────────────────────

/// The last answer, by whether test accounts were in it.
static LAST: LazyLock<Mutex<HashMap<bool, (Instant, Value)>>> = LazyLock::new(Default::default);
static BEHIND: AtomicBool = AtomicBool::new(false);
/// Newer than this, the last answer is the answer; one given while everyone
/// was still being read is only so for a moment.
const LAST_IS_NEW: Duration = Duration::from_secs(5 * 60);
const LAST_WAS_PART: Duration = Duration::from_secs(10);
/// Older than this it is read again before anything is shown.
const LAST_KEPT: Duration = Duration::from_secs(12 * 3_600);

/// What to do with a last answer this old: `None` = read first, else whether
/// to read again behind it.
fn last_serves(age: Duration, part: bool) -> Option<bool> {
    (age < LAST_KEPT).then_some(age >= if part { LAST_WAS_PART } else { LAST_IS_NEW })
}

/// Lets the next read behind start, however this one ended.
struct ReadBehind;
impl Drop for ReadBehind {
    fn drop(&mut self) {
        BEHIND.store(false, Ordering::SeqCst);
    }
}

/// Everyone who isn't a replicant, and what each server counts for itself.
/// Every guild's server is asked, and one that is slow or gone holds the whole
/// answer up, so the last one is given at once and read again behind; it says
/// so (`read.running`), and the window looks again.
#[tauri::command]
pub async fn metrics_people(tests: Option<bool>, fresh: Option<bool>) -> Result<Value, String> {
    let (tests, fresh) = (tests.unwrap_or(false), fresh.unwrap_or(false));
    let last = LAST.lock().unwrap_or_else(|p| p.into_inner()).get(&tests).map(|(at, v)| (at.elapsed(), v.clone()));
    if let Some((age, mut v)) = last.filter(|_| !fresh) {
        if let Some(again) = last_serves(age, v["read"]["running"] == json!(true)) {
            if again {
                v["read"]["running"] = json!(true);
                if !BEHIND.swap(true, Ordering::SeqCst) {
                    tauri::async_runtime::spawn(async move {
                        let _done = ReadBehind;
                        let _ = read_people(tests, false).await;
                    });
                }
            }
            return Ok(v);
        }
    }
    read_people(tests, fresh).await
}

async fn read_people(tests: bool, fresh: bool) -> Result<Value, String> {
    let v = gather_people(tests, fresh).await?;
    LAST.lock().unwrap_or_else(|p| p.into_inner()).insert(tests, (Instant::now(), v.clone()));
    Ok(v)
}

async fn gather_people(tests: bool, fresh: bool) -> Result<Value, String> {
    let (entries, servers, versions, catalogs) = directory(fresh).await?;
    if crawl_due(fresh) {
        spawn_crawl(entries.clone(), servers.clone(), DEFAULT_IDLE_HOURS);
    }
    start_history_ticker();
    let u = crate::mcp::onboarding_players::snapshot_for(tests);
    let sessions = PLAYERS.lock().unwrap_or_else(|p| p.into_inner()).clone();
    let version = versions.first().cloned().unwrap_or_else(|| format!("{VERSION_PREFIX}1"));

    let (aggs, runs, (released, releases_ok)) = tokio::join!(
        futures_util::future::join_all(servers.iter().map(|sv| guild_aggregate(&sv.host, &sv.api, &version, DEFAULT_IDLE_HOURS, None, tests, fresh))),
        futures_util::future::join_all(servers.iter().map(|sv| guild_runs(&sv.host, &sv.api, &version, DEFAULT_IDLE_HOURS, tests, fresh))),
        releases(fresh),
    );

    let ids: HashSet<String> = u.players.keys().filter(|id| id.starts_with("1-") && !u.is_replicant(id)).cloned().collect();
    let raids = crate::mcp::onboarding_players::raids_of(&ids);
    let now_of = standing(&ids);
    let host_of: HashMap<&str, &str> = servers.iter().flat_map(|sv| sv.guilds.iter().map(move |g| (g.as_str(), sv.host.as_str()))).collect();
    let mut runs_of: HashMap<&str, Vec<&Run>> = HashMap::new();
    for r in runs.iter().flat_map(|g| g.runs.iter()) {
        if let Some(p) = r.player.as_deref() {
            runs_of.entry(p).or_default().push(r);
        }
    }
    let mut sorted: Vec<&String> = ids.iter().collect();
    sorted.sort_by_key(|id| std::cmp::Reverse(player_index(id).unwrap_or(0)));
    let none: Vec<RaidSeen> = Vec::new();
    let people: Vec<Value> = sorted
        .into_iter()
        .map(|id| {
            let p = &u.players[id];
            person(
                id,
                p,
                &u,
                raids.get(id).unwrap_or(&none),
                sessions.get(id),
                runs_of.get(id.as_str()).map_or(&[][..], |v| &v[..]),
                host_of.get(p.guild.as_str()).copied(),
                now_of.get(id),
                u.tests.contains_key(id),
            )
        })
        .collect();

    let server_rows: Vec<Value> = servers
        .iter()
        .zip(aggs.iter())
        .zip(runs.iter())
        .map(|((sv, a), r)| {
            let (started, signed) = signup_counts(a);
            json!({
                "host": sv.host, "api": api_key(&sv.api).trim_end_matches("/api"), "guilds": sv.guilds,
                "error": a.error, "records": !a.missing,
                "started": started, "signed_up": signed, "steps": step_totals(a),
                "runs": r.read.then_some(r.runs.len()),
            })
        })
        .collect();
    let days: Vec<Value> = crate::mcp::onboarding_history::recent(crate::mcp::onboarding_history::KEEP_DAYS)
        .iter()
        .filter_map(|d| d.server.as_ref().map(|s| (d, s)))
        .map(|(d, s)| json!({ "day": d.day, "version": s.version, "partial": s.partial, "servers": s.guilds, "steps": s.steps }))
        .collect();
    let chain: Vec<Value> = PHASES
        .iter()
        .flat_map(|ph| catalogs.get(&version).map(|c| phase_chain(c, ph)).unwrap_or_default().into_iter().map(move |(k, prev, _)| json!({ "phase": ph, "key": k, "after": prev })))
        .collect();
    let names: Vec<Value> = entries
        .iter()
        .map(|e| json!({ "id": e.id, "name": e.name, "tag": e.tag, "host": host_of.get(e.id.as_str()), "error": e.error }))
        .collect();
    let finished = CRAWL.lock().unwrap_or_else(|p| p.into_inner()).finished_ms;
    let round = crate::mcp::onboarding_players::UNIVERSE_CRAWL.lock().unwrap_or_else(|p| p.into_inner());
    let mut tested: Vec<(&String, &(String, String))> = u.tests.iter().collect();
    tested.sort_by_key(|(id, _)| std::cmp::Reverse(player_index(id).unwrap_or(0)));
    let tested: Vec<Value> = tested.into_iter().map(|(id, (name, guild))| json!({ "id": id, "name": name, "guild": guild })).collect();
    let errors: Vec<&str> = [&round.tables_error, &round.replicants_error, &round.ledger_last_error, &round.activity_last_error].into_iter().filter_map(|e| e.as_deref()).collect();
    let when = |t: i64| if t > 0 { json!(t) } else { Value::Null };
    Ok(json!({
        "now": now_ms(),
        "people": people,
        "bits": DID.iter().map(|(n, b)| (n.to_string(), json!(b))).collect::<serde_json::Map<_, _>>(),
        "guilds": names,
        "servers": server_rows,
        "days": days,
        "steps": chain,
        "version": version,
        "versions": versions,
        "releases": released,
        "releases_ok": releases_ok,
        "chain": CHAIN_UPGRADES.iter().map(|(t, ms)| json!({ "tag": t, "ms": ms })).collect::<Vec<_>>(),
        "exact_from": crate::mcp::pirate::JOIN_DATES_EXACT_FROM_MS,
        "left_out": {
            "replicants": u.players.keys().filter(|id| u.is_replicant(id)).count(),
            "tests": tested,
            "tests_in": tests,
        },
        "read": {
            "running": CRAWLING.load(Ordering::SeqCst),
            "finished": when(finished),
            "people": when(u.refreshed_ms),
            "replicants": when(u.replicants_ms),
            "errors": errors,
            "todo": round.activity_todo.saturating_sub(round.activity_read),
        },
    }))
}

/// Rows of the feed one person's page asks for.
const LAST_EVENTS: usize = 60;

/// The last things that happened to one person, newest first, from the
/// guild's feed. Kept past the 30 days the daily counts reach.
#[tauri::command]
pub async fn metrics_person(id: String) -> Result<Value, String> {
    if crate::mcp::types::PlayerId::parse(&id).is_err() {
        return Err("not a player id".into());
    }
    let c = crate::mcp::cosmos_client::CosmosClient::new().guild;
    let (rows, _, whole) = c.planet_activity_by_player(&id, &Default::default(), LAST_EVENTS, 1).await?;
    let events: Vec<Value> = rows
        .iter()
        .filter_map(|r| {
            let t = parse_ts(&text(r.get("time")))?;
            let d = r.get("detail_json").cloned().filter(|v| v.is_object()).unwrap_or_else(|| serde_json::from_str(&text(r.get("detail"))).unwrap_or(Value::Null));
            Some(json!({
                "t": t, "kind": text(r.get("category")), "role": r.get("role").cloned().unwrap_or(Value::Null),
                "planet": text(r.get("planet_id")), "status": d.get("status").cloned().unwrap_or(Value::Null),
                "struct": d.get("struct_id").cloned().unwrap_or(Value::Null),
            }))
        })
        .collect();
    Ok(json!({ "id": id, "events": events, "whole": whole }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seen(ms: i64, mine: bool, status: &str) -> RaidSeen {
        RaidSeen { ms: Some(ms), mine, status: status.into() }
    }

    #[test]
    fn a_day_holds_what_was_done_and_what_was_done_to_them() {
        let p = PlayerFacts {
            mine_days: vec![10],
            play_days: vec![11],
            last_active_ms: Some(12 * DAY_MS + 5),
            did: [(11, [("struct_attack/attacker".to_string(), 3), ("raid_status/planet_owner".to_string(), 2)].into())].into(),
            ..Default::default()
        };
        let d = day_bits(&p, &[13], &[seen(14 * DAY_MS, false, "initiated"), seen(13 * DAY_MS, true, "initiated"), seen(15 * DAY_MS, false, "raidSuccessful")]);
        assert_eq!(d[&10], bit("mined") | bit("played"));
        assert_eq!(d[&11], bit("played") | bit("attack"), "the planet owner's row on a raid says nothing about who raided");
        assert_eq!(d[&12], bit("played"));
        assert_eq!(d[&13], bit("raid") | bit("played"));
        assert_eq!(d[&14], bit("raided"), "being raided is not playing");
        assert!(!d.contains_key(&15), "one raid, one day: its start");
    }

    /// The real answer, into a file, to look at the room with: run the built test binary with HOME set to a folder holding a
    /// COPY of the app's cache (a crawl it starts saves there) and METRICS_OUT to the file to write.
    #[tokio::test]
    #[ignore]
    async fn metrics_on_a_copy_of_the_cache() {
        let out = std::env::var("METRICS_OUT").expect("METRICS_OUT");
        let v = metrics_people(Some(false), Some(false)).await.expect("the read");
        std::fs::write(out, v.to_string()).expect("written");
    }

    #[test]
    fn a_clock_its_owner_did_not_start_is_not_playing() {
        let at = epoch_day(CHAIN_UPGRADES[1].1);
        let day = |k: &[&str]| k.iter().map(|k| (k.to_string(), 1)).collect::<BTreeMap<String, u32>>();
        let reset = ["struct_block_ore_mine_start/planet_owner", "struct_block_ore_refine_start/planet_owner", "struct_status/owner"];
        let p = PlayerFacts { did: [(at - 1, day(&reset)), (at, day(&reset)), (at + 1, day(&reset[..2]))].into(), ..Default::default() };
        let d = day_bits(&p, &[], &[]);
        assert!(!d.contains_key(&(at - 1)), "the upgrade reset every rig: nobody played");
        assert_eq!(d[&at], bit("mine_step") | bit("refine_step"), "a rig switched on");
        assert!(!d.contains_key(&(at + 1)), "a clock let go with no switch of theirs");
    }

    #[test]
    fn the_last_answer_is_given_at_once_and_read_again_when_old() {
        let min = |n: u64| Duration::from_secs(n * 60);
        assert_eq!(last_serves(min(1), false), Some(false), "a minute old: as it is");
        assert_eq!(last_serves(min(6), false), Some(true), "older: given, and read again behind");
        assert_eq!(last_serves(min(1), true), Some(true), "a part answer is read again soon");
        assert_eq!(last_serves(min(13 * 60), false), None, "half a day old: read first");
    }

    #[test]
    fn every_bit_is_its_own() {
        let all = DID.iter().fold(0u32, |a, (_, b)| a + b);
        assert_eq!(all.count_ones() as usize, DID.len());
        for (cat, role) in crate::mcp::onboarding_players::PLAYED_ACTIONS {
            assert!(feed_bit(&format!("{cat}/{role}")).is_some(), "{cat}/{role} counts as playing, so a view must be able to name it");
        }
    }

    #[test]
    fn someone_with_no_record_is_not_someone_who_did_nothing() {
        let p = PlayerFacts { name: "Ada".into(), guild: "0-1".into(), created_ms: Some(1_795_000_000_000), ..Default::default() };
        let v = person("1-9", &p, &Snapshot::default(), &[], None, &[], None, None, false);
        assert_eq!(v["steps"], Value::Null);
        assert_eq!(v["app"], Value::Null);
        assert_eq!(v["now"], Value::Null);
        assert_eq!(v["mined_g"], Value::Null, "an unread ledger is not zero ore");
        assert_eq!(v["training"], json!("none"));
        assert_eq!(v["exact"], json!(true));
    }

    #[test]
    fn a_draft_is_not_a_release_and_old_ones_are_kept() {
        let v = json!([
            { "tag_name": "v3", "draft": true, "published_at": "2026-12-25T00:00:00Z" },
            { "tag_name": "v1", "draft": false, "published_at": "2026-12-20T00:00:00Z" },
            { "tag_name": "v2", "draft": false, "published_at": "2026-12-24T00:00:00Z" },
        ]);
        let new = releases_from(&v);
        assert_eq!(new.iter().map(|r| r.tag.as_str()).collect::<Vec<_>>(), ["v2", "v1"]);
        let all = keep_releases(vec![Release { tag: "v0".into(), ms: 5 }, Release { tag: "v1".into(), ms: 6 }], new);
        assert_eq!(all.iter().map(|r| r.tag.as_str()).collect::<Vec<_>>(), ["v2", "v1", "v0"]);
    }

    #[test]
    fn the_upgrade_dates_are_the_days_they_went_live() {
        let days: Vec<String> = CHAIN_UPGRADES.iter().map(|(_, t)| day_of(*t)).collect();
        assert_eq!(days, ["2026-11-17", "2026-12-24"]);
    }
}
