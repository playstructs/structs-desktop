//! What was signed: each transaction once, under whoever made it.
//!
//! The ledger (`tx_attempts`) writes two rows for a transaction the chain took
//! and then refused: the broadcast (`success`) and the settlement
//! (`settle_failed`, whose own context names nobody). Read apart they count one
//! failure as a success of the Order and a refusal of the player's. [`walk`] is
//! the one reading of the ledger that puts them back together; every count of
//! signatures by lane goes through it.
use std::collections::{BTreeMap, HashMap};
use std::sync::{LazyLock, Mutex};

use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::{feed, order_book};

pub const HOUR_MS: f64 = 3_600_000.0;
pub const HOURS: usize = 24;
/// A lane with this many or fewer is drawn one mark at a time.
const MARKS: usize = 60;
/// Rows a page of the list holds.
const PAGE: usize = 50;

/// Whose signature a context is: an Order's id, `you` or `agent`. Pure.
pub fn lane_of(context: &str) -> &'static str {
    // A raid called off is still Raid's.
    if crate::mcp::mandate::loop_of(context).trim() == "auto_raid_abort" {
        return "raid";
    }
    match order_book::order_of_context(context) {
        Some(o) => o.id,
        None if feed::order_of(context).is_some() => "other",
        None => match feed::actor_of(context, None).0 {
            feed::Actor::Agent => "agent",
            _ => "you",
        },
    }
}

fn lane_name(lane: &str) -> String {
    match lane {
        "you" => "By hand".into(),
        "agent" => "Agent".into(),
        "other" => "Other".into(),
        id => order_book::def(id).map_or_else(|| id.to_string(), |o| o.name.to_string()),
    }
}

/// One transaction, as it ended.
#[derive(Clone, Debug, PartialEq)]
pub struct Act {
    pub id: i64,
    /// When it was sent; a refusal that came later is dated when it came.
    pub ts_ms: f64,
    pub lane: &'static str,
    pub action: String,
    pub ok: bool,
    /// Why it failed, in the ledger's words.
    pub why: Option<String>,
}

fn is_hash(h: &str) -> bool {
    h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Every transaction from `from` up to `to`, oldest first.
pub fn walk(conn: &Connection, from: f64, to: f64) -> Result<Vec<Act>, String> {
    let e = |e: rusqlite::Error| e.to_string();
    let mut st = conn
        .prepare("SELECT id, ts_ms, context, action, outcome, tx_hash, COALESCE(translated, raw_error) FROM tx_attempts WHERE ts_ms >= ?1 AND ts_ms < ?2 AND outcome != 'skipped' ORDER BY ts_ms, id")
        .map_err(e)?;
    let mut rows = st.query([from, to]).map_err(e)?;
    let mut out: Vec<Act> = Vec::new();
    // Where the broadcast of a hash stands in `out`.
    let mut sent: HashMap<String, usize> = HashMap::new();
    while let Some(r) = rows.next().map_err(e)? {
        let (id, ts_ms, context, action, outcome): (i64, f64, String, String, String) =
            (r.get(0).map_err(e)?, r.get(1).map_err(e)?, r.get(2).map_err(e)?, r.get(3).map_err(e)?, r.get(4).map_err(e)?);
        let hash = r.get::<_, Option<String>>(5).map_err(e)?.filter(|h| is_hash(h)).map(|h| h.to_ascii_uppercase());
        let why: Option<String> = r.get(6).map_err(e)?;
        if outcome == "settle_failed" {
            if let Some(h) = &hash {
                if let Some(&i) = sent.get(h) {
                    let a: &mut Act = &mut out[i];
                    (a.ok, a.ts_ms, a.id, a.why) = (false, ts_ms, id, why);
                    continue;
                }
                let origin: Option<(String, String)> = conn
                    .query_row(
                        "SELECT context, action FROM tx_attempts WHERE outcome = 'success' AND tx_hash = ?1 COLLATE NOCASE ORDER BY id DESC LIMIT 1",
                        [h],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()
                    .map_err(e)?;
                if let Some((context, action)) = origin {
                    sent.insert(h.clone(), out.len());
                    out.push(Act { id, ts_ms, lane: lane_of(&context), action, ok: false, why });
                    continue;
                }
            }
        }
        let ok = outcome == "success";
        if let (true, Some(h)) = (ok, hash) {
            sent.insert(h, out.len());
        }
        out.push(Act { id, ts_ms, lane: lane_of(&context), action, ok, why: if ok { None } else { why } });
    }
    Ok(out)
}

/// A refusal's reason without the ids, hashes and figures that make each one
/// different, so the same trouble is one line. Pure.
pub fn same_reason(why: &str) -> String {
    if let Some(said) = feed::short_of(why) {
        return feed::capital(&said);
    }
    // "<action> did NOT land: <reason>" · "…; message index: 0: <reason>"
    let tail = why.rsplit_once("message index: ").map(|(_, t)| t.split_once(": ").map_or(t, |x| x.1)).unwrap_or(why);
    let tail = tail.split_once("did NOT land: ").map_or(tail, |x| x.1);
    let tail = tail.split_once(" (codespace").map_or(tail, |x| x.0);
    let mut out = String::new();
    for w in tail.split_whitespace() {
        let bare = w.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        let id = bare.split_once('-').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty() && a.bytes().chain(b.bytes()).all(|c| c.is_ascii_digit()));
        if id || is_hash(bare) {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(w);
    }
    let out = out.trim_end_matches([':', ' ', ';', '.', ',']).to_string();
    if out.is_empty() { "No reason given".into() } else { feed::capital(&out) }
}

/// The last 24 hours by lane, oldest hour first; the last is the hour running
/// now, measured back from `to`. Pure over the ledger.
pub fn day_on(conn: &Connection, to: f64) -> Result<Value, String> {
    let from = to - HOURS as f64 * HOUR_MS;
    let acts = walk(conn, from, to)?;
    #[derive(Default)]
    struct Lane {
        ok: [u64; HOURS],
        failed: [u64; HOURS],
        marks: Vec<(i64, f64, bool)>,
    }
    let mut lanes: BTreeMap<&'static str, Lane> = BTreeMap::new();
    // (lane, action, reason) → (count, last time, last row)
    let mut faults: HashMap<(&'static str, String, String), (u64, f64, i64)> = HashMap::new();
    for a in &acts {
        let h = (((a.ts_ms - from) / HOUR_MS).max(0.0) as usize).min(HOURS - 1);
        let l = lanes.entry(a.lane).or_default();
        if a.ok { l.ok[h] += 1 } else { l.failed[h] += 1 }
        if l.marks.len() <= MARKS {
            l.marks.push((a.id, a.ts_ms, a.ok));
        }
        if !a.ok {
            let f = faults.entry((a.lane, a.action.clone(), same_reason(a.why.as_deref().unwrap_or("")))).or_default();
            f.0 += 1;
            if a.ts_ms >= f.1 {
                (f.1, f.2) = (a.ts_ms, a.id);
            }
        }
    }
    let mut faults: Vec<_> = faults.into_iter().collect();
    faults.sort_by(|a, b| b.1 .0.cmp(&a.1 .0).then(b.1 .1.total_cmp(&a.1 .1)));
    Ok(json!({
        "from_ms": from,
        "to_ms": to,
        "hours": HOURS,
        "lanes": lanes.iter().map(|(id, l)| json!({
            "id": id, "name": lane_name(id), "order": order_book::def(id).is_some(),
            "ok": l.ok, "failed": l.failed,
            "marks": (l.marks.len() <= MARKS).then(|| l.marks.iter().map(|(id, t, ok)| json!([id.to_string(), t, ok])).collect::<Vec<_>>()),
        })).collect::<Vec<_>>(),
        "faults": faults.into_iter().take(24).map(|((lane, action, why), (n, last_ms, id))| json!({
            "lane": lane, "name": lane_name(lane), "action": action, "what": feed::act_words(&action), "why": why, "n": n, "last_ms": last_ms, "record_id": id.to_string(),
        })).collect::<Vec<_>>(),
    }))
}

/// A day of the ledger is some twenty thousand rows: twice a minute is enough.
static DAY: LazyLock<Mutex<Option<(f64, Value)>>> = LazyLock::new(|| Mutex::new(None));

fn day() -> Result<Value, String> {
    let now = now_millis();
    if let Some((at, v)) = DAY.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        if now - at < 30_000.0 {
            return Ok(v.clone());
        }
    }
    let mut v = day_on(&crate::mcp::telemetry::read_conn()?, now)?;
    // Each Order's own limit, where one is set, and what it has used this hour.
    v["limits"] = json!(order_book::limits().into_iter().map(|(id, limit, used)| (id, json!({ "limit": limit, "used": used }))).collect::<BTreeMap<_, _>>());
    *DAY.lock().unwrap_or_else(|e| e.into_inner()) = Some((now, v.clone()));
    Ok(v)
}

/// `system_signed_day()` → `{from_ms, to_ms, hours, lanes: [{id, name, order,
/// ok: [24], failed: [24], marks: [[record_id, ts_ms, ok]] | null}], faults:
/// [{lane, name, action, what, why, n, last_ms, record_id}], limits: {id:
/// {limit, used}}}`: the last 24 hours, each transaction once.
#[tauri::command(rename_all = "snake_case")]
pub async fn system_signed_day() -> Result<Value, String> {
    tokio::task::spawn_blocking(day).await.map_err(|e| e.to_string())?
}

/// What a send's message moves: `[{to, amount, denom}]`, `to` an owner's id or an
/// address. `null` for a message that sends nothing. Pure; reads the chain's
/// spelling and this app's own.
pub fn sent_of(message: &Value) -> Value {
    let text = |ks: &[&str]| ks.iter().find_map(|k| message[*k].as_str().filter(|s| !s.is_empty()).map(String::from));
    let (Some(to), Some(coins)) = (text(&["recipientOwnerId", "recipient_owner_id", "toAddress", "to_address"]), message["amount"].as_array()) else { return Value::Null };
    json!(coins.iter().map(|c| json!({ "to": to, "amount": c["amount"], "denom": c["denom"] })).collect::<Vec<_>>())
}

/// What a row of sends moved, from the message this app built for it: the one
/// built while it was being signed. Two sends under way at once cannot be told
/// apart, so unless they moved the same thing neither is named.
fn sent_by(conn: &Connection, r: &Value) -> Option<Value> {
    let action = r["action"].as_str().filter(|a| a.contains("VaultSend") || a.contains("PlayerSend"))?;
    let at = r["accepted_at_ms"].as_f64().or_else(|| r["ts_ms"].as_f64())?;
    let began = at - r["duration_ms"].as_f64()?;
    let built: Vec<String> = conn
        .prepare("SELECT DISTINCT payload FROM tx_builds WHERE ts_ms >= ?1 AND ts_ms <= ?2 AND context = ?3 AND action = ?4 AND payload IS NOT NULL LIMIT 2")
        .ok()?
        .query_map(rusqlite::params![began - 5.0, at, r["context"].as_str()?, action], |x| x.get(0))
        .ok()?
        .collect::<Result<_, _>>()
        .ok()?;
    let [raw] = built.as_slice() else { return None };
    let built: Value = serde_json::from_str(raw).ok()?;
    let each = built.as_array().cloned().unwrap_or_else(|| vec![built]);
    let sent: Vec<Value> = each.iter().filter_map(|m| sent_of(m).as_array().cloned()).flatten().collect();
    (!sent.is_empty()).then(|| json!(sent))
}

/// One lane's transactions, newest first; `failed` is every lane's failures.
pub fn rows_on(conn: &Connection, lane: &str, from: f64, to: f64, before: Option<&str>) -> Result<Value, String> {
    if !matches!(lane, "you" | "agent" | "failed" | "other") && order_book::def(lane).is_none() {
        return Err(format!("Nothing signs as {lane}."));
    }
    if !from.is_finite() || !to.is_finite() || from < 0.0 || to < from {
        return Err("Invalid time.".into());
    }
    let mut rows = crate::mcp::telemetry::lane_rows(conn, PAGE + 1, lane, from, to, before)?;
    let more = rows.len() > PAGE;
    rows.truncate(PAGE);
    for r in &mut rows {
        let (lane, what) = (lane_of(r["context"].as_str().unwrap_or("")), feed::act_words(r["action"].as_str().unwrap_or("")));
        let why = if r["outcome"] == "success" { Value::Null } else { json!(same_reason(r["translated"].as_str().or(r["raw_error"].as_str()).unwrap_or(""))) };
        r["lane"] = json!(lane);
        r["lane_name"] = json!(lane_name(lane));
        r["what"] = json!(what);
        r["why"] = why;
        if let Some(sent) = sent_by(conn, r) {
            r["sent"] = sent;
        }
    }
    let next = if more { rows.last().map(|r| r["record_id"].clone()) } else { None };
    Ok(json!({ "lane": lane, "rows": rows, "next": next }))
}

/// The failures of the last day that are one line of `faults`: the same act,
/// refused for the same reason, for the same Order as record `like`.
pub fn like_on(conn: &Connection, like: &str, from: f64, to: f64, before: Option<&str>) -> Result<Value, String> {
    let of = |r: &Value| (r["lane"].clone(), r["action"].clone(), r["why"].clone());
    let at = just_after(conn, like)?;
    let first = rows_on(conn, "failed", from.min(at), at, None)?;
    let row = first["rows"].get(0).filter(|r| r["record_id"] == json!(like)).ok_or("That record is not a failure.")?;
    let (want, mut rows, mut next) = (of(row), Vec::new(), before.map(str::to_string));
    loop {
        let page = rows_on(conn, "failed", from, to, next.as_deref())?;
        for r in page["rows"].as_array().into_iter().flatten().filter(|r| of(r) == want) {
            if rows.len() == PAGE {
                let last: &Value = &rows[PAGE - 1];
                let next = last["record_id"].clone();
                return Ok(json!({ "lane": "failed", "rows": rows, "next": next }));
            }
            rows.push(r.clone());
        }
        match page["next"].as_str() {
            Some(n) => next = Some(n.to_string()),
            None => return Ok(json!({ "lane": "failed", "rows": rows, "next": null })),
        }
    }
}

/// The moment just after a record, so a page that ends there starts with it.
fn just_after(conn: &Connection, id: &str) -> Result<f64, String> {
    let id = id.parse::<i64>().ok().filter(|i| *i > 0).ok_or("Invalid record.")?;
    conn.query_row("SELECT ts_ms FROM tx_attempts WHERE id = ?1", [id], |r| r.get::<_, f64>(0)).map(f64::next_up).map_err(|_| "That record is no longer kept.".to_string())
}

/// `system_signed_rows({lane, from_ms?, to_ms?, before_id?, at_id?, like_id?})` → `{lane, rows,
/// next, names}`: fifty of a lane's transactions, newest first. `lane` is an
/// Order's id, `you`, `agent` or `failed`; the last day unless a time is given;
/// `at_id` starts the page at that record; `like_id` keeps to the failures that
/// are the same trouble as that one.
#[tauri::command(rename_all = "snake_case")]
pub async fn system_signed_rows(lane: String, from_ms: Option<f64>, to_ms: Option<f64>, before_id: Option<String>, at_id: Option<String>, like_id: Option<String>) -> Result<Value, String> {
    let to = to_ms.unwrap_or_else(now_millis);
    let from = from_ms.unwrap_or(to - HOURS as f64 * HOUR_MS);
    let mut v = tokio::task::spawn_blocking(move || {
        let conn = crate::mcp::telemetry::read_conn()?;
        if let Some(id) = like_id {
            return like_on(&conn, &id, from.min(to), to, before_id.as_deref());
        }
        let to = at_id.map_or(Ok(to), |id| just_after(&conn, &id))?;
        rows_on(&conn, &lane, from.min(to), to, before_id.as_deref())
    })
        .await
        .map_err(|e| e.to_string())??;
    let mut ids: Vec<String> = Vec::new();
    for r in v["rows"].as_array().into_iter().flatten() {
        // A context names its subject second (`auto_harvest:1-7:…`) where the row does not.
        let id = r["player_id"].as_str().or_else(|| r["context"].as_str().and_then(|c| c.split(':').nth(1))).unwrap_or("");
        if crate::mcp::types::ObjectId::parse(id).is_ok() && !ids.iter().any(|x| x == id) {
            ids.push(id.to_string());
        }
    }
    for to in v["rows"].as_array().into_iter().flatten().filter_map(|r| r["sent"].as_array()).flatten().filter_map(|s| s["to"].as_str()) {
        if crate::mcp::types::ObjectId::parse(to).is_ok() && !ids.iter().any(|x| x == to) {
            ids.push(to.to_string());
        }
    }
    v["names"] = feed::names_for(&ids);
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY_MS: f64 = 86_400_000.0;

    #[test]
    fn a_send_says_what_went_and_to_whom() {
        let coin = json!([{ "amount": "5", "denom": "ualpha" }]);
        assert_eq!(sent_of(&json!({ "ownerId": "1-7", "recipientOwnerId": "1-9", "amount": coin })), json!([{ "to": "1-9", "amount": "5", "denom": "ualpha" }]));
        assert_eq!(sent_of(&json!({ "@type": "x", "to_address": "structs1abc", "amount": coin }))[0]["to"], "structs1abc");
        assert_eq!(sent_of(&json!({ "structId": "5-1" })), Value::Null);
        // The one built for it while it was being signed, never a guess between two.
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE tx_builds (ts_ms REAL, context TEXT, action TEXT, payload TEXT)").unwrap();
        let act = "/structs.structs.MsgVaultSend";
        for (t, to) in [(100.0, "1-8"), (200.0, "1-9"), (400.0, "1-10")] {
            let p = json!({ "recipientOwnerId": to, "amount": coin }).to_string();
            c.execute("INSERT INTO tx_builds VALUES (?1,'board:transfer',?2,?3)", rusqlite::params![t, act, p]).unwrap();
        }
        let row = |at: f64, took: f64| json!({ "ts_ms": at, "accepted_at_ms": null, "duration_ms": took, "context": "board:transfer", "action": act });
        assert_eq!(sent_by(&c, &row(300.0, 100.0)).unwrap()[0]["to"], "1-9");
        assert!(sent_by(&c, &row(50.0, 10.0)).is_none());
        assert!(sent_by(&c, &row(300.0, 200.0)).is_none(), "another was built while it was signed: neither is named");
        let undated = json!({ "ts_ms": 300.0, "accepted_at_ms": null, "context": "board:transfer", "action": act });
        assert!(sent_by(&c, &undated).is_none());
    }

    fn ledger(rows: &[(f64, &str, &str, &str, Option<&str>, Option<&str>)]) -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(crate::mcp::telemetry::TEST_SCHEMA).unwrap();
        for (ts, ctx, action, outcome, hash, why) in rows {
            c.execute(
                "INSERT INTO tx_attempts (ts_ms, context, action, player_id, attempt, outcome, tx_hash, translated) VALUES (?1,?2,?3,NULL,1,?4,?5,?6)",
                rusqlite::params![ts, ctx, action, outcome, hash, why],
            )
            .unwrap();
        }
        c
    }
    const H1: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const H2: &str = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
    const ON: &str = "/structs.structs.MsgStructActivate";
    const NO: &str = "/structs.structs.MsgStructActivate did NOT land: failed to execute message; message index: 0: struct (5-77) not found";

    #[test]
    fn a_transaction_the_chain_refused_later_is_one_failure_of_whoever_sent_it() {
        let c = ledger(&[
            (1000.0, "auto_response:1-7", ON, "success", Some(H1), None),
            (2000.0, "act:send", "/cosmos.bank.v1beta1.MsgSend", "success", Some(H2), None),
            (3000.0, "settle:/structs.structs.MsgStructActivate", ON, "settle_failed", Some(&H1.to_lowercase()), Some(NO)),
        ]);
        let got = walk(&c, 0.0, DAY_MS).unwrap();
        assert_eq!(got.iter().map(|a| (a.lane, a.ok, a.ts_ms)).collect::<Vec<_>>(), [("response", false, 3000.0), ("you", true, 2000.0)]);
        // Its broadcast is outside the window: still Response's, and still one.
        let late = walk(&c, 2500.0, DAY_MS).unwrap();
        assert_eq!(late.iter().map(|a| (a.lane, a.ok)).collect::<Vec<_>>(), [("response", false)]);
    }

    #[test]
    fn a_settlement_nobody_is_known_to_have_sent_is_yours() {
        let c = ledger(&[(1000.0, "settle:x", ON, "settle_failed", Some(H1), Some("dropped"))]);
        assert_eq!(walk(&c, 0.0, DAY_MS).unwrap()[0].lane, "you");
    }

    #[test]
    fn a_raid_called_off_is_raids_and_an_agent_is_not_you() {
        assert_eq!((lane_of("auto_raid_abort:9-1"), lane_of("pow_complete:5-1:build"), lane_of("mcp:act"), lane_of("act:send")), ("raid", "build", "agent", "you"));
    }

    #[test]
    fn the_same_trouble_is_one_line_whoever_it_happened_to() {
        assert_eq!(same_reason(NO), "Struct not found");
        assert_eq!(same_reason(&NO.replace("5-77", "5-1099")), "Struct not found");
        assert_eq!(same_reason("broadcast returned 502 Bad Gateway: "), "Broadcast returned 502 Bad Gateway");
        assert_eq!(same_reason(""), "No reason given");
    }

    #[test]
    fn the_day_counts_each_lane_by_the_hour_and_groups_its_failures() {
        let mut rows = vec![(1000.0, "auto_response:1-7", ON, "failed", None, Some(NO)), (2000.0, "auto_response:1-8", ON, "failed", None, Some(NO))];
        rows.extend((0..70).map(|i| (DAY_MS - 1000.0 - i as f64, "auto_harvest:1-7", ON, "success", None, None)));
        rows.push((500.0, "auto_harvest:1-7", ON, "skipped", None, None));
        let v = day_on(&ledger(&rows), DAY_MS).unwrap();
        let lane = |id: &str| v["lanes"].as_array().unwrap().iter().find(|l| l["id"] == id).unwrap().clone();
        assert_eq!((&lane("harvest")["ok"][23], &lane("harvest")["marks"]), (&json!(70), &Value::Null));
        assert_eq!((&lane("response")["failed"][0], lane("response")["marks"].as_array().unwrap().len()), (&json!(2), 2));
        assert_eq!(v["faults"].as_array().unwrap().len(), 1);
        assert_eq!((&v["faults"][0]["n"], &v["faults"][0]["last_ms"], &v["faults"][0]["why"]), (&json!(2), &json!(2000.0), &json!("Struct not found")));
    }

    #[test]
    fn a_lane_is_paged_newest_first_and_holds_nobody_elses() {
        let mut rows: Vec<_> = (0..60).map(|i| (i as f64 * 1000.0, "auto_harvest:1-7", ON, "success", None, None)).collect();
        rows.push((61_000.0, "auto_response:1-7", ON, "success", Some(H1), None));
        rows.push((62_000.0, "settle:x", ON, "settle_failed", Some(H1), Some(NO)));
        let c = ledger(&rows);
        let a = rows_on(&c, "harvest", 0.0, DAY_MS, None).unwrap();
        assert_eq!((a["rows"].as_array().unwrap().len(), &a["rows"][0]["ts_ms"]), (50, &json!(59_000.0)));
        let b = rows_on(&c, "harvest", 0.0, DAY_MS, a["next"].as_str()).unwrap();
        assert_eq!((b["rows"].as_array().unwrap().len(), &b["rows"][0]["ts_ms"], &b["next"]), (10, &json!(9_000.0), &Value::Null));
        for lane in ["response", "failed"] {
            let r = rows_on(&c, lane, 0.0, DAY_MS, None).unwrap();
            assert_eq!((r["rows"].as_array().unwrap().len(), &r["rows"][0]["lane"], &r["rows"][0]["why"]), (1, &json!("response"), &json!("Struct not found")), "{lane}");
        }
        assert!(rows_on(&c, "you", 0.0, DAY_MS, None).unwrap()["rows"].as_array().unwrap().is_empty());
        // A page that starts at a record starts with it.
        let to = just_after(&c, "30").unwrap();
        assert_eq!(rows_on(&c, "harvest", 0.0, to, None).unwrap()["rows"][0]["record_id"], json!("30"));
        assert!(just_after(&c, "9999").is_err());
        assert!(rows_on(&c, "nobody", 0.0, DAY_MS, None).is_err());
    }

    #[test]
    fn one_trouble_is_listed_apart_from_the_others_and_paged() {
        let mut rows: Vec<_> = (0..70).map(|i| (i as f64 * 1000.0, "auto_response:1-7", ON, "failed", None, Some(NO))).collect();
        rows.push((71_000.0, "auto_harvest:1-7", ON, "failed", None, Some(NO)));
        rows.push((72_000.0, "auto_response:1-7", ON, "failed", None, Some("broadcast returned 502 Bad Gateway")));
        rows.push((73_000.0, "auto_response:1-7", ON, "success", None, None));
        let c = ledger(&rows);
        let a = like_on(&c, "70", 0.0, DAY_MS, None).unwrap();
        assert_eq!((a["rows"].as_array().unwrap().len(), &a["rows"][0]["record_id"]), (50, &json!("70")));
        let b = like_on(&c, "70", 0.0, DAY_MS, a["next"].as_str()).unwrap();
        assert_eq!((b["rows"].as_array().unwrap().len(), &b["next"]), (20, &Value::Null));
        assert!(like_on(&c, "72", 0.0, DAY_MS, None).unwrap()["rows"].as_array().unwrap().len() == 1);
        assert!(like_on(&c, "73", 0.0, DAY_MS, None).is_err(), "what was signed is no trouble");
    }
}
