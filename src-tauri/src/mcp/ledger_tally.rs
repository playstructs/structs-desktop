//! Lifetime ledger totals for one player, read once in full and then only
//! the rows that are new.
//!
//! `/api/ledger/list/player/{id}` is one row per movement, newest first
//! (`ORDER BY time DESC, id DESC`, OFFSET paging), and it accepts neither
//! `since_height` nor `updated_since`. The account every virtual player sweeps
//! Alpha INTO grows by a row per sweep: 1-194 measured **296,439 rows** on
//! 2026-12-15, so a dossier walked 30 pages of 10,000, each deeper OFFSET
//! slower than the last, on every visit after a three-minute cache — and was
//! about to pass the 320,000-row cap past which the totals read "—".
//!
//! So a [`Tally`] keeps what was counted (the folded totals, how many rows,
//! and the newest row by the route's own order), on disk. The next read walks
//! from page 1 only until it meets a row it already counted. The route's
//! `total` is the check: what was counted plus what is new must equal it, or
//! the tally is rebuilt from a full walk — an indexer that renumbered or
//! dropped rows cannot leave a quietly wrong figure behind.

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};

use crate::mcp::guild_api::GuildApiClient;

/// The guild's own page maximum (`PaginationLimits::MAX`).
const PAGE: usize = 10_000;
/// An incremental read longer than this many pages is a full one.
const INCREMENTAL_MAX_PAGES: u32 = 20;
/// Runaway guard for a full walk (10M rows).
const FULL_MAX_PAGES: u64 = 1_000;
/// Pages of a full walk read at once.
const FULL_CONCURRENCY: usize = 6;
/// Tallies kept; the least recently read go first.
const KEEP: usize = 256;
const STORE: &str = "ledger_tallies";

/// What has been counted of one player's ledger.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Tally {
    /// The newest row counted, in the route's order: its time (normalised,
    /// see [`time_key`]) and id.
    pub top_time: String,
    pub top_id: u64,
    /// Distinct rows counted.
    pub rows: u64,
    pub totals: HashMap<String, f64>,
    /// When the last full walk finished.
    pub based_ms: f64,
    /// When this tally was last brought up to date.
    pub read_ms: f64,
}

/// Adds one ledger row to the totals. A fold is named, because the totals of
/// two different folds over the same ledger are different tallies.
pub type Fold = fn(&mut HashMap<String, f64>, &Value);

static TALLIES: LazyLock<Mutex<Option<HashMap<String, Tally>>>> = LazyLock::new(|| Mutex::new(None));
static LOCKS: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn with_store<R>(f: impl FnOnce(&mut HashMap<String, Tally>) -> R) -> R {
    let mut g = TALLIES.lock().unwrap_or_else(|e| e.into_inner());
    let store = g.get_or_insert_with(|| crate::mcp::cache_store::load(STORE).unwrap_or_default());
    f(store)
}

fn remember(key: &str, t: &Tally) {
    let snapshot = with_store(|s| {
        s.insert(key.to_string(), t.clone());
        if s.len() > KEEP {
            let mut by_age: Vec<(String, f64)> = s.iter().map(|(k, v)| (k.clone(), v.read_ms)).collect();
            by_age.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
            for (k, _) in by_age.into_iter().take(s.len() - KEEP) {
                s.remove(&k);
            }
        }
        s.clone()
    });
    crate::mcp::cache_store::save_in_background(STORE, snapshot);
}

/// A row's time as a string that sorts the way the route orders it. Postgres
/// prints `2026-12-15 05:05:29.13+00` with the fraction's trailing zeros cut,
/// so the fraction is padded to six digits before strings are compared.
pub fn time_key(t: &str) -> String {
    let t = t.trim();
    if t.len() < 19 {
        return t.to_string();
    }
    let (main, rest) = t.split_at(19);
    let (frac, zone) = match rest.strip_prefix('.') {
        Some(r) => {
            let end = r.find(|c: char| !c.is_ascii_digit()).unwrap_or(r.len());
            (&r[..end], &r[end..])
        }
        None => ("", rest),
    };
    format!("{main}.{frac:0<6}{zone}")
}

/// Whether a row comes after `(top_time, top_id)` in the route's order.
pub fn is_newer(time: &str, id: u64, top_time: &str, top_id: u64) -> bool {
    (time_key(time).as_str(), id) > (top_time, top_id)
}

fn row_id(r: &Value) -> Option<u64> {
    match r.get("id")? {
        Value::String(s) => s.parse().ok(),
        Value::Number(n) => n.as_u64(),
        _ => None,
    }
}

fn row_time(r: &Value) -> String {
    r.get("time").and_then(Value::as_str).unwrap_or_default().to_string()
}

async fn page(g: &GuildApiClient, base: &str, n: u64, with_total: bool) -> Result<(Vec<Value>, Option<u64>), String> {
    let total = if with_total { "&include_total=1" } else { "" };
    let env = g
        .get_envelope(&format!("{base}/page/{n}?limit={PAGE}{total}"))
        .await
        .map_err(|e| format!("ledger page {n}: {e}"))?;
    let rows = match env.get("data") {
        Some(Value::Array(a)) => a.clone(),
        Some(Value::Null) | None => Vec::new(),
        Some(other) => return Err(format!("ledger page {n}: expected a list, got {other}")),
    };
    let total = env.get("total").and_then(|t| t.as_u64().or_else(|| t.as_str().and_then(|s| s.parse().ok())));
    Ok((rows, total))
}

/// Pure: fold the rows not yet counted into `t`. `seen` de-duplicates within
/// one walk (a row inserted at the top mid-walk shifts every page down one,
/// so the row at a page's foot is read again at the next page's head).
/// Returns how many rows were new and whether an already-counted row was met.
pub fn fold_new(t: &mut Tally, rows: &[Value], seen: &mut HashSet<u64>, fold: Fold, cursor: Option<(&str, u64)>) -> (u64, bool) {
    let mut added = 0;
    let mut met_old = false;
    for r in rows {
        let Some(id) = row_id(r) else { continue };
        let time = row_time(r);
        if let Some((ct, cid)) = cursor {
            if !is_newer(&time, id, ct, cid) {
                met_old = true;
                continue;
            }
        }
        if !seen.insert(id) {
            continue;
        }
        fold(&mut t.totals, r);
        t.rows += 1;
        added += 1;
        let key = time_key(&time);
        if (key.as_str(), id) > (t.top_time.as_str(), t.top_id) {
            t.top_time = key;
            t.top_id = id;
        }
    }
    (added, met_old)
}

/// Pure: may `prior` plus `added` new rows stand, given the route's `total`?
pub fn adds_up(prior_rows: u64, added: u64, total: Option<u64>) -> bool {
    total == Some(prior_rows + added)
}

async fn full(g: &GuildApiClient, base: &str, fold: Fold, now: f64) -> Result<Tally, String> {
    let mut t = Tally::default();
    let mut seen = HashSet::new();
    let (first, total) = page(g, base, 1, true).await?;
    let size = first.len().max(1) as u64;
    fold_new(&mut t, &first, &mut seen, fold, None);
    let total = total.unwrap_or(t.rows);
    let pages = total.div_ceil(size).min(FULL_MAX_PAGES);
    let mut last_full = first.len() as u64 >= size && pages <= 1;
    if pages > 1 {
        let mut stream = futures_util::stream::iter((2..=pages).map(|n| async move { (n, page(g, base, n, false).await) }))
            .buffer_unordered(FULL_CONCURRENCY);
        while let Some((n, r)) = stream.next().await {
            let (rows, _) = r?;
            if n == pages {
                last_full = rows.len() as u64 >= size;
            }
            fold_new(&mut t, &rows, &mut seen, fold, None);
        }
    }
    // Rows inserted at the top while the walk ran pushed rows past the last
    // page counted: follow them until a short page.
    let mut n = pages.max(1);
    while last_full && n < FULL_MAX_PAGES {
        n += 1;
        let (rows, _) = page(g, base, n, false).await?;
        last_full = rows.len() as u64 >= size;
        fold_new(&mut t, &rows, &mut seen, fold, None);
    }
    if t.rows < total {
        return Err(format!("ledger walk counted {} of {total} rows", t.rows));
    }
    t.based_ms = now;
    t.read_ms = now;
    Ok(t)
}

async fn incremental(g: &GuildApiClient, base: &str, fold: Fold, prior: &Tally, now: f64) -> Result<Option<Tally>, String> {
    let mut t = prior.clone();
    let mut seen = HashSet::new();
    let mut added = 0;
    let mut total = None;
    let cursor_time = prior.top_time.clone();
    let mut size = None;
    for n in 1..=INCREMENTAL_MAX_PAGES as u64 {
        let (rows, tot) = page(g, base, n, n == 1).await?;
        if n == 1 {
            total = tot;
        }
        let first = *size.get_or_insert(rows.len());
        let (a, met_old) = fold_new(&mut t, &rows, &mut seen, fold, Some((&cursor_time, prior.top_id)));
        added += a;
        if met_old || !crate::mcp::guild_api::page_walk_continues(first, rows.len()) {
            return Ok(adds_up(prior.rows, added, total).then(|| {
                t.read_ms = now;
                t
            }));
        }
    }
    Ok(None)
}

/// One player's ledger totals under `fold`, up to date. `scope` names the
/// guild API the ledger came from (two guilds are two ledgers).
pub async fn totals(g: &GuildApiClient, scope: &str, player: &str, fold_name: &str, fold: Fold) -> Result<Tally, String> {
    let key = format!("{scope}|{fold_name}|{player}");
    let lock = {
        let mut locks = LOCKS.lock().unwrap_or_else(|e| e.into_inner());
        locks.entry(key.clone()).or_default().clone()
    };
    let _held = lock.lock().await;
    let base = format!("/api/ledger/list/player/{player}");
    let now = crate::hasher::types::now_millis();
    let prior = with_store(|s| s.get(&key).cloned());
    if let Some(prior) = prior.filter(|p| p.based_ms > 0.0) {
        if let Some(t) = incremental(g, &base, fold, &prior, now).await? {
            remember(&key, &t);
            return Ok(t);
        }
    }
    // Rows landing at the top while pages are read concurrently can carry a
    // row past a page boundary unread; the count catches it (an error, never
    // a short total), and one more walk almost always lands.
    let t = match full(g, &base, fold, now).await {
        Ok(t) => t,
        Err(e) if e.contains(" rows") && e.starts_with("ledger walk counted") => full(g, &base, fold, now).await?,
        Err(e) => return Err(e),
    };
    remember(&key, &t);
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn count(totals: &mut HashMap<String, f64>, r: &Value) {
        let amt = r.get("amount_p").and_then(Value::as_str).and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
        *totals.entry("sum".into()).or_insert(0.0) += amt;
    }

    fn row(id: u64, time: &str, amt: u64) -> Value {
        json!({"id": id.to_string(), "time": time, "amount_p": amt.to_string()})
    }

    #[test]
    fn a_trimmed_fraction_sorts_where_the_route_put_it() {
        assert_eq!(time_key("2026-12-15 05:05:29.13+00"), "2026-12-15 05:05:29.130000+00");
        assert_eq!(time_key("2026-12-15 05:05:29+00"), "2026-12-15 05:05:29.000000+00");
        assert!(is_newer("2026-12-15 05:05:29.13+00", 1, &time_key("2026-12-15 05:05:29.125+00"), 9));
        assert!(!is_newer("2026-12-15 05:05:29.1+00", 1, &time_key("2026-12-15 05:05:29.13+00"), 0));
        // Same instant: the id breaks the tie, as `id DESC` does.
        let t = time_key("2026-12-15 05:05:29.130844+00");
        assert!(is_newer("2026-12-15 05:05:29.130844+00", 2999967, &t, 2999965));
        assert!(!is_newer("2026-12-15 05:05:29.130844+00", 2999965, &t, 2999965));
    }

    #[test]
    fn a_full_read_counts_each_row_once_though_a_page_shifted() {
        let mut t = Tally::default();
        let mut seen = HashSet::new();
        let p1 = [row(5, "2026-12-15 05:00:05+00", 1), row(4, "2026-12-15 05:00:04+00", 1)];
        // A row landed at the top between the two reads: row 4 is read again.
        let p2 = [row(4, "2026-12-15 05:00:04+00", 1), row(3, "2026-12-15 05:00:03+00", 1)];
        fold_new(&mut t, &p1, &mut seen, count, None);
        fold_new(&mut t, &p2, &mut seen, count, None);
        assert_eq!(t.rows, 3);
        assert_eq!(t.totals["sum"], 3.0);
        assert_eq!(t.top_id, 5);
    }

    #[test]
    fn the_next_read_counts_only_what_is_new_and_stops_at_the_old() {
        let mut t = Tally::default();
        fold_new(&mut t, &[row(5, "2026-12-15 05:00:05+00", 2), row(4, "2026-12-15 05:00:04+00", 2)], &mut HashSet::new(), count, None);
        let prior = t.clone();
        let page1 = [row(7, "2026-12-15 05:00:07+00", 10), row(6, "2026-12-15 05:00:06+00", 10), row(5, "2026-12-15 05:00:05+00", 2)];
        let (added, met_old) = fold_new(&mut t, &page1, &mut HashSet::new(), count, Some((&prior.top_time, prior.top_id)));
        assert_eq!((added, met_old), (2, true));
        assert_eq!(t.rows, 4);
        assert_eq!(t.totals["sum"], 24.0);
        assert_eq!(t.top_id, 7);
        assert!(adds_up(prior.rows, added, Some(4)));
        assert!(!adds_up(prior.rows, added, Some(5)), "a row the cursor skipped (or a renumbered ledger) means a full read");
        assert!(!adds_up(prior.rows, added, None), "no total, no proof: read in full");
    }

    #[test]
    fn a_tally_saved_before_a_field_existed_still_loads() {
        let t: Tally = serde_json::from_value(json!({"top_id": 3, "rows": 3})).unwrap();
        assert_eq!(t.based_ms, 0.0, "no full walk on record: the next read is a full one");
    }
}
