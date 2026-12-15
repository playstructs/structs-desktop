//! The chart kit's queries (V1): one async command per story, each taking a
//! window (`1h · 8h · 24h · 7d · 30d`) and a scope (`me · armada ·
//! guild:<id> · galaxy`), each answering every number with the rows it came
//! from and every span it could not see.
//!
//! * `viz_day` — net ore and α, stepped, with the day's markers.
//! * `viz_flow` — the energy lifecycle: Mine + raid → ore → Refine → α →
//!   Sweep → Keep · Infuse · Pay out, the leak, power at now.
//! * `viz_pulse` — proofs by task per bin on the five-step ramp, and the
//!   next waves the mirror forecasts.
//! * `viz_wall` — one cell per player, by behaviour or substation, with
//!   headroom and stored ore.
//! * `viz_timeline` — one raid's lanes: shots per ambit, the window, the
//!   proof, the end.
//! * `viz_record` — raids by outcome each way, ore, hulls, and who holds
//!   the ore that was taken.
//! * `viz_health` — the machine's day: the verdict lane, signatures by Order
//!   and outcome, proofs, loop runs, faults and fixes.
//!
//! **Absent is not zero (§0).** Bins sit on the clock (V1 frame 1: 24 h is
//! 145 ten-minute bins). A bin the record holds no frame for is `null` in
//! every series, and `gaps` lists each silent span at minute resolution so
//! the kit can break the line exactly there. The 30d rung reads the daily
//! rollup (`rollup.rs`); a slot before the rollup's first is `null` and the
//! answer says where the record starts.
//!
//! Units are the chain's base units: ore in grams (`_g`), α in ualpha
//! (`_ualpha`), power in milliwatts (`_mw`); the frontend formats them with
//! `StructsUnits`. Results are cached per (query, window, scope, minute).

use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use crate::hasher::types::now_millis;
use crate::mcp::rollup::{self, Fact, Frame, Lookups};

const MINUTE_MS: i64 = 60_000;
const TEN_MIN_MS: f64 = 600_000.0;

// ── Window, scope, grid ──────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Window {
    H1,
    H8,
    H24,
    D7,
    D30,
}

impl Window {
    pub fn parse(s: Option<&str>) -> Result<Window, String> {
        Ok(match s.map(|x| x.trim().to_ascii_lowercase()).as_deref().unwrap_or("24h") {
            "1h" => Window::H1,
            "8h" => Window::H8,
            "24h" | "1d" | "" => Window::H24,
            "7d" => Window::D7,
            "30d" => Window::D30,
            other => return Err(format!("unknown window '{other}' (1h, 8h, 24h, 7d, 30d)")),
        })
    }
    pub fn word(self) -> &'static str {
        match self {
            Window::H1 => "1h",
            Window::H8 => "8h",
            Window::H24 => "24h",
            Window::D7 => "7d",
            Window::D30 => "30d",
        }
    }
    pub fn span_ms(self) -> i64 {
        match self {
            Window::H1 => 3_600_000,
            Window::H8 => 8 * 3_600_000,
            Window::H24 => 24 * 3_600_000,
            Window::D7 => 7 * 86_400_000,
            Window::D30 => 30 * 86_400_000,
        }
    }
    /// V1 frame 1's ladder: 1-minute, 5-minute, 10-minute, 1-hour, 6-hour bins.
    pub fn bin_ms(self) -> i64 {
        match self {
            Window::H1 => 60_000,
            Window::H8 => 300_000,
            Window::H24 => 600_000,
            Window::D7 => 3_600_000,
            Window::D30 => rollup::SLOT_MS,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Scope {
    Me,
    Armada,
    Guild(String),
    Galaxy,
}

impl Scope {
    pub fn parse(s: Option<&str>) -> Result<Scope, String> {
        let raw = s.map(str::trim).unwrap_or("armada");
        let low = raw.to_ascii_lowercase();
        Ok(match low.as_str() {
            "me" => Scope::Me,
            "armada" | "" => Scope::Armada,
            "galaxy" => Scope::Galaxy,
            _ => {
                let id = raw.strip_prefix("guild:").unwrap_or(raw);
                if crate::mcp::types::GuildId::parse(id).is_err() {
                    return Err(format!("unknown scope '{raw}' (me, armada, guild:<id>, galaxy)"));
                }
                Scope::Guild(id.to_string())
            }
        })
    }
    pub fn key(&self) -> String {
        match self {
            Scope::Me => "me".into(),
            Scope::Armada => "armada".into(),
            Scope::Guild(g) => format!("guild:{g}"),
            Scope::Galaxy => "galaxy".into(),
        }
    }
    /// The head's scope word (V1: `Scope Armada`).
    pub fn word(&self) -> String {
        match self {
            Scope::Me => "Me".into(),
            Scope::Armada => "Armada".into(),
            Scope::Guild(g) => guild_word(g).unwrap_or_else(|| g.clone()),
            Scope::Galaxy => "Galaxy".into(),
        }
    }
}

/// A guild's name as the galaxy's guild list has it.
fn guild_word(gid: &str) -> Option<String> {
    let snap = crate::mcp::game_stats::snapshot();
    snap.get("guilds")?
        .as_array()?
        .iter()
        .find(|g| g.get("guild_id").and_then(|v| v.as_str()) == Some(gid))?
        .get("name")?
        .as_str()
        .filter(|n| !n.is_empty())
        .map(String::from)
}

/// The bins of one window, on the clock: the first holds the window's
/// start, the last holds now; both may be partial.
#[derive(Clone, Debug, PartialEq)]
pub struct Grid {
    pub now_ms: f64,
    pub from_ms: f64,
    pub bin_ms: i64,
    pub first: i64,
    pub n: usize,
}

impl Grid {
    pub fn new(w: Window, now_ms: f64) -> Grid {
        let bin = w.bin_ms();
        let from = now_ms - w.span_ms() as f64;
        let first = (from as i64).div_euclid(bin) * bin;
        let last = (now_ms as i64).div_euclid(bin) * bin;
        Grid { now_ms, from_ms: from, bin_ms: bin, first, n: ((last - first) / bin + 1) as usize }
    }
    pub fn start(&self, i: usize) -> i64 {
        self.first + i as i64 * self.bin_ms
    }
    /// The bin a moment falls in, if it is inside the window.
    pub fn bin_of(&self, ts: f64) -> Option<usize> {
        if ts < self.from_ms || ts > self.now_ms {
            return None;
        }
        let i = ((ts as i64) - self.first).div_euclid(self.bin_ms);
        (i >= 0 && (i as usize) < self.n).then_some(i as usize)
    }
    pub fn starts(&self) -> Vec<i64> {
        (0..self.n).map(|i| self.start(i)).collect()
    }
}

/// Who is who, for one query.
pub struct Ctx<'a> {
    pub now_ms: f64,
    pub primary: Option<String>,
    /// The armada: the primary and every registered player.
    pub team: HashSet<String>,
    /// player → behaviour group (`primary`, `productive`, `raider`, `decoy`, `founder`).
    pub groups: HashMap<String, &'static str>,
    pub lk: Lookups<'a>,
}

impl Ctx<'static> {
    pub fn live(now_ms: f64) -> Ctx<'static> {
        let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).filter(|p| !p.is_empty());
        let mut team = HashSet::new();
        let mut groups = HashMap::new();
        for (pid, _, role) in crate::mcp::virtual_players::collect_targets(true) {
            let id = pid.as_str().to_string();
            let g = match role {
                None => "primary",
                Some(r) => group_of_role(r),
            };
            groups.insert(id.clone(), g);
            team.insert(id);
        }
        if let Some(p) = &primary {
            team.insert(p.clone());
            groups.insert(p.clone(), "primary");
        }
        Ctx { now_ms, primary, team, groups, lk: Lookups::live() }
    }
}

pub fn group_of_role(r: crate::mcp::virtual_players::VPlayerRole) -> &'static str {
    use crate::mcp::virtual_players::VPlayerRole as R;
    match r {
        R::Bait => "decoy",
        R::Productive => "productive",
        R::Raider => "raider",
        R::Founder => "founder",
    }
}

impl Scope {
    pub fn has(&self, ctx: &Ctx, owner: &str, guild: Option<&str>) -> bool {
        match self {
            Scope::Me => ctx.primary.as_deref() == Some(owner),
            Scope::Armada => ctx.team.contains(owner),
            Scope::Guild(g) => {
                guild == Some(g.as_str()) || owner == g || (guild.is_none() && (ctx.lk.guild_of)(owner).as_deref() == Some(g.as_str()))
            }
            Scope::Galaxy => true,
        }
    }
    /// Is the fact's other side outside this scope (α that truly arrived or left)?
    fn outside(&self, ctx: &Ctx, f: &Fact) -> bool {
        match f.other.as_deref() {
            None => true,
            Some(o) => !self.has(ctx, o, f.other_guild.as_deref()),
        }
    }
    /// The owners the record may be narrowed to (the owner index), or
    /// `None` to read every owner.
    fn owner_filter(&self, ctx: &Ctx) -> Option<Vec<String>> {
        match self {
            Scope::Me => Some(ctx.primary.iter().cloned().collect()),
            Scope::Armada => Some(ctx.team.iter().cloned().collect()),
            _ => None,
        }
    }
    /// The rollup owners whose rows make up this scope.
    fn rollup_owners(&self, ctx: &Ctx) -> Vec<String> {
        match self {
            Scope::Me => ctx.primary.iter().cloned().collect(),
            Scope::Armada => ctx.team.iter().cloned().collect(),
            Scope::Guild(g) => vec![rollup::guild_key(g)],
            Scope::Galaxy => vec![rollup::GALAXY.into()],
        }
    }
}

type Agg = BTreeMap<String, f64>;

fn add(m: &mut Agg, k: &str, v: f64) {
    *m.entry(k.to_string()).or_insert(0.0) += v;
}

/// What one fact adds to a scope's sums: α sends and receipts count only
/// when the other side is outside the scope (a sweep inside the armada is a
/// move, not a gain).
fn fold_fact(m: &mut Agg, scope: &Scope, ctx: &Ctx, f: &Fact) {
    if !scope.has(ctx, &f.owner, f.guild.as_deref()) {
        return;
    }
    match f.metric {
        "alpha_sent" => {
            if scope.outside(ctx, f) {
                add(m, "alpha_out", f.amount);
            }
        }
        "alpha_received" => {
            if scope.outside(ctx, f) {
                add(m, "alpha_in", f.amount);
            }
        }
        k => add(m, k, f.amount),
    }
}

/// A rollup slot's owner rows as one scope's sums (the same metric names
/// [`fold_fact`] writes).
fn slot_as_scope(scope: &Scope, rows: &BTreeMap<String, f64>) -> Agg {
    let mut m = Agg::new();
    let g = |k: &str| rows.get(k).copied().unwrap_or(0.0);
    for (k, v) in rows {
        match k.as_str() {
            "alpha_in" | "alpha_out" | "alpha_in_team" | "alpha_out_team" => {}
            _ => add(&mut m, k, *v),
        }
    }
    let (inn, out) = match scope {
        Scope::Armada => (g("alpha_in") - g("alpha_in_team"), g("alpha_out") - g("alpha_out_team")),
        _ => (g("alpha_in"), g("alpha_out")),
    };
    if inn != 0.0 {
        m.insert("alpha_in".into(), inn);
    }
    if out != 0.0 {
        m.insert("alpha_out".into(), out);
    }
    m
}

/// A rollup slot's rows (`None` = a written slot with nothing in it) as a
/// scope's sums, for the chart catalogue's `ledger` source.
pub fn slot_metrics(scope: &Scope, rows: Option<&BTreeMap<String, f64>>) -> Agg {
    rows.map(|r| slot_as_scope(scope, r)).unwrap_or_default()
}

/// The rollup owners whose rows make up `scope`.
pub fn rollup_owners_of(scope: &Scope, ctx: &Ctx) -> Vec<String> {
    scope.rollup_owners(ctx)
}

pub fn ore_net(m: &Agg) -> f64 {
    let g = |k: &str| m.get(k).copied().unwrap_or(0.0);
    g("ore_mined") + g("ore_seized_in") - g("ore_refined") - g("ore_seized_out") + 0.0
}

pub fn alpha_net(m: &Agg) -> f64 {
    let g = |k: &str| m.get(k).copied().unwrap_or(0.0);
    g("alpha_refined") + g("alpha_in") - g("alpha_infused") - g("alpha_out") + 0.0
}

// ── The record over a window ─────────────────────────────────────────────────

/// One window of the record for one scope: per-bin sums (`None` = the bin
/// was not heard), per-bin cover, the silent spans, and the facts.
pub struct Series {
    pub grid: Grid,
    pub bins: Vec<Option<Agg>>,
    pub cover: Vec<Option<f64>>,
    pub gaps: Vec<(f64, f64)>,
    pub facts: Vec<Fact>,
    /// The 30d rung: where the rollup's record starts.
    pub first_record_ms: Option<i64>,
    pub source: &'static str,
}

/// Minute coverage → per-bin cover and the silent spans, inside `[from, now]`.
pub fn coverage(grid: &Grid, minutes: &HashSet<i64>) -> (Vec<Option<f64>>, Vec<(f64, f64)>) {
    let lo = (grid.from_ms as i64).div_euclid(MINUTE_MS);
    // Only minutes that have begun before now can have been heard.
    let hi = ((grid.now_ms - 1.0) as i64).div_euclid(MINUTE_MS);
    let mut per = vec![(0u32, 0u32); grid.n];
    let mut gaps = Vec::new();
    let mut run: Option<i64> = None;
    for m in lo..=hi {
        let heard = minutes.contains(&m);
        if let Some(i) = grid.bin_of((m * MINUTE_MS).max(grid.from_ms as i64) as f64) {
            per[i].1 += 1;
            if heard {
                per[i].0 += 1;
            }
        }
        match (heard, run) {
            (false, None) => run = Some(m),
            (true, Some(s)) => {
                gaps.push(((s * MINUTE_MS) as f64, (m * MINUTE_MS) as f64));
                run = None;
            }
            _ => {}
        }
    }
    if let Some(s) = run {
        gaps.push(((s * MINUTE_MS) as f64, grid.now_ms));
    }
    let cover = per.into_iter().map(|(h, t)| if t == 0 { None } else { Some(h as f64 / t as f64) }).collect();
    (cover, gaps)
}

pub fn read_series(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope) -> Result<Series, String> {
    let grid = Grid::new(w, ctx.now_ms);
    if w == Window::D30 {
        return read_series_rollup(conn, ctx, grid, scope);
    }
    let minutes = rollup::covered_minutes(conn, grid.from_ms, grid.now_ms + 1.0)?;
    let (cover, gaps) = coverage(&grid, &minutes);
    let owners = scope.owner_filter(ctx);
    let frames = rollup::read_frames(conn, grid.from_ms, grid.now_ms + 1.0, owners.as_deref())?;
    let facts: Vec<Fact> = frames.iter().flat_map(|f| rollup::facts_of(f, &ctx.lk)).collect();
    let mut bins: Vec<Option<Agg>> = cover.iter().map(|c| c.filter(|x| *x > 0.0).map(|_| Agg::new())).collect();
    for f in &facts {
        if let Some(i) = grid.bin_of(f.ts_ms) {
            if let Some(m) = bins[i].as_mut() {
                fold_fact(m, scope, ctx, f);
            }
        }
    }
    for (ts, task, owner) in rollup::read_proofs(conn, grid.from_ms, grid.now_ms + 1.0)? {
        let (Some(i), Some(metric)) = (grid.bin_of(ts), rollup::proof_metric(&task)) else { continue };
        if owner.as_deref().is_some_and(|o| scope.has(ctx, o, None)) {
            if let Some(m) = bins[i].as_mut() {
                add(m, metric, 1.0);
            }
        }
    }
    fold_hooks(conn, ctx, scope, &grid, &mut bins, None)?;
    let facts = facts.into_iter().filter(|f| f.ts_ms >= grid.from_ms && f.ts_ms <= grid.now_ms).collect();
    Ok(Series { grid, bins, cover, gaps, facts, first_record_ms: None, source: "record" })
}

/// Hook rows (track 2C: `hulls_rebuilt`, `erased_blocks_*`) live only in
/// `daily_rollup` (src `hook`), never in the frames, so every window reads
/// them here (r24 5M). A slot's sums go to the first heard bin where the
/// slot meets the window: a hook knows its six-hour slot, not its minute,
/// so a slot that straddles the window's start counts whole. `skip` holds
/// the slots already read whole from the rollup (the 30d rung's written
/// slots).
fn fold_hooks(conn: &Connection, ctx: &Ctx, scope: &Scope, grid: &Grid, bins: &mut [Option<Agg>], skip: Option<&BTreeMap<i64, u32>>) -> Result<(), String> {
    let owners = serde_json::to_string(&scope.rollup_owners(ctx)).unwrap_or_default();
    let mut st = conn
        .prepare(
            "SELECT slot_ms, metric, SUM(value) FROM daily_rollup
             WHERE src = 'hook' AND owner_id IN (SELECT value FROM json_each(?1)) AND slot_ms >= ?2 AND slot_ms <= ?3
             GROUP BY slot_ms, metric",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![owners, rollup::slot_start(grid.from_ms), grid.now_ms as i64], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?))
        })
        .map_err(|e| e.to_string())?;
    for r in rows {
        let (slot, metric, v) = r.map_err(|e| e.to_string())?;
        if skip.is_some_and(|w| w.contains_key(&slot)) {
            continue;
        }
        let a = (slot as f64).max(grid.from_ms);
        let b = ((slot + rollup::SLOT_MS - 1) as f64).min(grid.now_ms);
        let (Some(i0), Some(i1)) = (grid.bin_of(a), grid.bin_of(b)) else { continue };
        if let Some(i) = (i0..=i1).find(|i| bins[*i].is_some()) {
            if let Some(m) = bins[i].as_mut() {
                add(m, &metric, v);
            }
        }
    }
    Ok(())
}

/// The 30d rung: rollup slots, plus the record for the slots not rolled up
/// yet (the current one, and any the roll has not reached).
fn read_series_rollup(conn: &Connection, ctx: &Ctx, grid: Grid, scope: &Scope) -> Result<Series, String> {
    let end = grid.start(grid.n - 1) + grid.bin_ms;
    let written = rollup::written_slots(conn, grid.first, end)?;
    let rows = rollup::read_owner_slots(conn, &scope.rollup_owners(ctx), grid.first, end)?;
    let first_record_ms = rollup::first_slot(conn)?;
    let mut bins: Vec<Option<Agg>> = vec![None; grid.n];
    let mut cover: Vec<Option<f64>> = vec![None; grid.n];
    let mut live_from: Option<i64> = None;
    for i in 0..grid.n {
        let s = grid.start(i);
        if let Some(c) = written.get(&s) {
            bins[i] = Some(rows.get(&s).map(|r| slot_as_scope(scope, r)).unwrap_or_default());
            cover[i] = Some((*c as f64 / (rollup::SLOT_MS / MINUTE_MS) as f64).min(1.0));
        } else if s as f64 >= ctx.now_ms - Window::D7.span_ms() as f64 {
            live_from.get_or_insert(s);
        }
    }
    let mut facts = Vec::new();
    let mut gaps: Vec<(f64, f64)> = Vec::new();
    if let Some(from) = live_from {
        // The tail the roll has not reached reads the record itself.
        let tail = Grid { now_ms: grid.now_ms, from_ms: from as f64, bin_ms: grid.bin_ms, first: from, n: ((end - from) / grid.bin_ms) as usize };
        let minutes = rollup::covered_minutes(conn, tail.from_ms, tail.now_ms + 1.0)?;
        let (tcover, tgaps) = coverage(&tail, &minutes);
        gaps.extend(tgaps);
        let frames = rollup::read_frames(conn, tail.from_ms, tail.now_ms + 1.0, scope.owner_filter(ctx).as_deref())?;
        facts = frames.iter().flat_map(|f| rollup::facts_of(f, &ctx.lk)).collect();
        for (j, c) in tcover.iter().enumerate() {
            let i = ((from - grid.first) / grid.bin_ms) as usize + j;
            if i < grid.n && bins[i].is_none() && c.is_some_and(|x| x > 0.0) {
                bins[i] = Some(Agg::new());
                cover[i] = *c;
            }
        }
        for f in &facts {
            if let Some(i) = grid.bin_of(f.ts_ms) {
                if !written.contains_key(&grid.start(i)) {
                    if let Some(m) = bins[i].as_mut() {
                        fold_fact(m, scope, ctx, f);
                    }
                }
            }
        }
    }
    fold_hooks(conn, ctx, scope, &grid, &mut bins, Some(&written))?;
    // Every unheard bin is a gap; spans join neighbours.
    let mut spans: Vec<(f64, f64)> = Vec::new();
    for i in 0..grid.n {
        if bins[i].is_none() {
            let a = (grid.start(i) as f64).max(grid.from_ms);
            let b = ((grid.start(i) + grid.bin_ms) as f64).min(grid.now_ms);
            match spans.last_mut() {
                Some(l) if (l.1 - a).abs() < 1.0 => l.1 = b,
                _ => spans.push((a, b)),
            }
        }
    }
    spans.extend(gaps);
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(Series { grid, bins, cover, gaps: spans, facts, first_record_ms, source: "rollup" })
}

fn gaps_json(g: &[(f64, f64)]) -> Value {
    Value::Array(g.iter().map(|(a, b)| json!({ "from_ms": a, "to_ms": b })).collect())
}

/// A per-bin series of one figure, `null` where the bin was not heard.
fn per_bin(s: &Series, f: impl Fn(&Agg) -> f64) -> Vec<Option<f64>> {
    s.bins.iter().map(|b| b.as_ref().map(&f)).collect()
}

/// Stepped running sum from the window's start: `null` in an unheard bin,
/// then on from the known sum (the silent span's own movement is unknown and
/// is never filled in).
fn running(deltas: &[Option<f64>]) -> Vec<Option<f64>> {
    let mut acc = 0.0;
    deltas
        .iter()
        .map(|d| {
            d.map(|v| {
                acc += v;
                acc + 0.0
            })
        })
        .collect()
}

fn totals(s: &Series) -> Agg {
    let mut t = Agg::new();
    for b in s.bins.iter().flatten() {
        for (k, v) in b {
            add(&mut t, k, *v);
        }
    }
    t
}

fn heard(s: &Series) -> bool {
    s.bins.iter().any(|b| b.is_some())
}

/// A total that is a number only when the record heard the window.
fn total_or_null(s: &Series, v: f64) -> Value {
    if heard(s) {
        json!(v)
    } else {
        Value::Null
    }
}

// ── Markers ──────────────────────────────────────────────────────────────────

/// One mark on a marker lane (V1 frame 2): a raid by us or on us, hulls lost
/// together, the player's own act.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct Marker {
    pub t_ms: f64,
    pub lane: &'static str,
    pub kind: &'static str,
    pub count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub planet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub words: Option<String>,
}

fn raid_kind(metric: &str) -> Option<(&'static str, &'static str)> {
    Some(match metric {
        "raids_by_landed" => ("by_us", "landed"),
        "raids_by_defeated" => ("by_us", "defeated"),
        "raids_by_left" => ("by_us", "left"),
        "raids_by_voided" => ("by_us", "voided"),
        "raids_on_landed" => ("on_us", "landed"),
        "raids_on_repelled" => ("on_us", "repelled"),
        "raids_on_left" => ("on_us", "attacker_left"),
        "raids_on_voided" => ("on_us", "voided"),
        _ => return None,
    })
}

/// Raid and hull marks from the facts. Hulls lost in one volley at one
/// planet in one minute are ONE mark with their count (V1 note 9).
pub fn combat_markers(s: &Series, scope: &Scope, ctx: &Ctx) -> Vec<Marker> {
    let mut out = Vec::new();
    let mut hulls: BTreeMap<(i64, String, String), Marker> = BTreeMap::new();
    for f in &s.facts {
        if !scope.has(ctx, &f.owner, f.guild.as_deref()) {
            continue;
        }
        if let Some((lane, kind)) = raid_kind(f.metric) {
            out.push(Marker { t_ms: f.ts_ms, lane, kind, count: 1, planet: f.planet.clone(), owner: Some(f.owner.clone()), other: f.other.clone(), line_id: None, words: None });
        } else if f.metric == "hulls_lost" || f.metric == "hulls_hit" {
            // A loss and a hit at one minute are two marks (r24 N1: `hit · 1`, `lost · 4`).
            let kind = if f.metric == "hulls_lost" { "lost" } else { "hit" };
            let key = ((f.ts_ms as i64).div_euclid(MINUTE_MS), format!("{kind}|{}", f.planet.clone().unwrap_or_default()), f.owner.clone());
            hulls
                .entry(key)
                .and_modify(|m| m.count += 1)
                .or_insert(Marker { t_ms: f.ts_ms, lane: "hulls", kind, count: 1, planet: f.planet.clone(), owner: Some(f.owner.clone()), other: f.other.clone(), line_id: None, words: None });
        }
    }
    out.extend(hulls.into_values());
    out.sort_by(|a, b| a.t_ms.total_cmp(&b.t_ms));
    out
}

/// The player's own acts and the Rebuild Order's starts, from the feed, and
/// each combat mark's own feed line (its readout row reads that line).
fn feed_markers(grid: &Grid, scope: &Scope, marks: &mut Vec<Marker>) {
    let lines = crate::mcp::feed::mcp_feed_lines(Some(grid.from_ms), Some(grid.now_ms), None, None, Some(1000), None, None);
    let lines: Vec<Value> = lines.get("lines").and_then(|l| l.as_array()).cloned().unwrap_or_default();
    let s = |l: &Value, k: &str| l.get(k).and_then(|v| v.as_str()).map(String::from);
    let t = |l: &Value| l.get("t_ms").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let names = |l: &Value, id: &str| {
        l.get("subject").and_then(|x| x.get("id")).and_then(|v| v.as_str()) == Some(id)
            || l.get("refs").and_then(|r| r.as_array()).is_some_and(|r| r.iter().any(|x| x.get("id").and_then(|v| v.as_str()) == Some(id)))
    };
    for m in marks.iter_mut() {
        let Some(p) = m.planet.clone() else { continue };
        let hit = lines.iter().find(|l| {
            let (a, b) = l.get("span").map(|sp| (sp["from_ms"].as_f64().unwrap_or(0.0), sp["to_ms"].as_f64().unwrap_or(0.0))).unwrap_or((t(l), t(l)));
            names(l, &p) && m.t_ms >= a - 600_000.0 && m.t_ms <= b + 600_000.0
        });
        if let Some(l) = hit {
            m.line_id = s(l, "id");
            m.words = s(l, "words");
        }
    }
    if !matches!(scope, Scope::Me | Scope::Armada) {
        return;
    }
    for l in &lines {
        let actor = s(l, "actor").unwrap_or_default();
        let order = s(l, "order").unwrap_or_default();
        let words = s(l, "words").unwrap_or_default();
        let (lane, kind) = if actor == "YOU" {
            let w = words.to_ascii_lowercase();
            ("you", if w.starts_with("held") || w.starts_with("hold") { "held" } else if w.starts_with("resum") { "resumed" } else { "act" })
        } else if actor == "ORDER" && order.eq_ignore_ascii_case("Rebuild losses") {
            ("hulls", "rebuild_started")
        } else {
            continue;
        };
        if grid.bin_of(t(l)).is_none() {
            continue;
        }
        marks.push(Marker { t_ms: t(l), lane, kind, count: 1, planet: None, owner: None, other: None, line_id: s(l, "id"), words: Some(words) });
    }
    marks.sort_by(|a, b| a.t_ms.total_cmp(&b.t_ms));
}

fn marker_counts(marks: &[Marker]) -> Value {
    let mut c: BTreeMap<&str, BTreeMap<&str, u32>> = BTreeMap::new();
    for m in marks {
        *c.entry(m.lane).or_default().entry(m.kind).or_insert(0) += m.count;
    }
    json!(c)
}

// ── viz_day ──────────────────────────────────────────────────────────────────

pub fn day(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope) -> Result<Value, String> {
    day_with(conn, ctx, w, scope, false)
}

/// [`day`], with the feed's own marks (the player's acts, Rebuild losses)
/// and each mark's feed line when `with_feed`.
pub fn day_with(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope, with_feed: bool) -> Result<Value, String> {
    let s = read_series(conn, ctx, w, scope)?;
    let t = totals(&s);
    let g = |k: &str| t.get(k).copied().unwrap_or(0.0);
    let ore_d = per_bin(&s, ore_net);
    let alpha_d = per_bin(&s, alpha_net);
    let mut marks = combat_markers(&s, scope, ctx);
    if with_feed && w != Window::D30 {
        feed_markers(&s.grid, scope, &mut marks);
    }
    Ok(json!({
        "window": w.word(), "scope": scope.key(), "scope_word": scope.word(),
        "now_ms": s.grid.now_ms, "from_ms": s.grid.from_ms, "bin_ms": s.grid.bin_ms, "bins": s.grid.starts(),
        "cover": s.cover, "gaps": gaps_json(&s.gaps), "source": s.source, "first_record_ms": s.first_record_ms,
        "ore_net_g": running(&ore_d), "alpha_net_ualpha": running(&alpha_d),
        "ore_delta_g": ore_d, "alpha_delta_ualpha": alpha_d,
        "totals": {
            "ore_mined_g": total_or_null(&s, g("ore_mined")),
            "ore_taken_g": total_or_null(&s, g("ore_seized_in")),
            "ore_in_g": total_or_null(&s, g("ore_mined") + g("ore_seized_in")),
            "ore_refined_g": total_or_null(&s, g("ore_refined")),
            "ore_lost_g": total_or_null(&s, g("ore_seized_out")),
            "ore_net_g": total_or_null(&s, ore_net(&t)),
            "alpha_refined_ualpha": total_or_null(&s, g("alpha_refined")),
            "alpha_infused_ualpha": total_or_null(&s, g("alpha_infused")),
            "alpha_out_ualpha": total_or_null(&s, g("alpha_out")),
            "alpha_in_ualpha": total_or_null(&s, g("alpha_in")),
            "alpha_net_ualpha": total_or_null(&s, alpha_net(&t)),
        },
        "markers": marks,
        "marker_counts": marker_counts(&marks),
    }))
}

// ── viz_flow ─────────────────────────────────────────────────────────────────

pub fn flow(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope) -> Result<Value, String> {
    let s = read_series(conn, ctx, w, scope)?;
    let t = totals(&s);
    let g = |k: &str| t.get(k).copied().unwrap_or(0.0);
    let hours = (s.grid.now_ms - s.grid.from_ms) / 3_600_000.0;
    // Per member: whose ore waits, and where the α sits.
    let mut per: HashMap<String, Agg> = HashMap::new();
    let mut swept = 0.0;
    let mut landings = 0u32;
    let primary = ctx.primary.clone().filter(|p| scope.has(ctx, p, None));
    for f in &s.facts {
        if !scope.has(ctx, &f.owner, f.guild.as_deref()) {
            continue;
        }
        if f.metric == "raids_by_landed" {
            landings += 1;
        }
        let m = per.entry(f.owner.clone()).or_default();
        match f.metric {
            "alpha_sent" => {
                add(m, "alpha_out_any", f.amount);
                if primary.as_deref().is_some_and(|p| f.other.as_deref() == Some(p) && f.owner != p) {
                    swept += f.amount;
                }
            }
            "alpha_received" => add(m, "alpha_in_any", f.amount),
            k => add(m, k, f.amount),
        }
    }
    let member_net = |m: &Agg| {
        let x = |k: &str| m.get(k).copied().unwrap_or(0.0);
        x("alpha_refined") + x("alpha_in_any") - x("alpha_infused") - x("alpha_out_any")
    };
    let mut to_refine: BTreeMap<&str, f64> = BTreeMap::new();
    let (mut kept, mut held) = (None::<f64>, 0.0);
    for (owner, m) in &per {
        let ore = ore_net(m);
        if ore != 0.0 {
            *to_refine.entry(ctx.groups.get(owner).copied().unwrap_or("other")).or_insert(0.0) += ore;
        }
        if primary.as_deref() == Some(owner.as_str()) {
            kept = Some(member_net(m));
        } else {
            held += member_net(m);
        }
    }
    let kept = match (&primary, kept) {
        (Some(_), None) if heard(&s) => Some(0.0),
        (_, k) => k,
    };
    let power = primary.as_deref().and_then(power_now);
    let n = |v: f64| total_or_null(&s, v);
    let ore_in = g("ore_mined") + g("ore_seized_in");
    let rate = |v: f64| if heard(&s) && hours > 0.0 { json!(v / hours) } else { Value::Null };
    Ok(json!({
        "window": w.word(), "scope": scope.key(), "scope_word": scope.word(),
        "now_ms": s.grid.now_ms, "from_ms": s.grid.from_ms, "gaps": gaps_json(&s.gaps), "source": s.source,
        "stages": {
            "mined_g": n(g("ore_mined")),
            "taken_g": n(g("ore_seized_in")),
            "landings": if heard(&s) { json!(landings) } else { Value::Null },
            "lost_g": n(g("ore_seized_out")),
            "ore_in_g": n(ore_in),
            "refined_ore_g": n(g("ore_refined")),
            "refined_ualpha": n(g("alpha_refined")),
            "to_refine_g": n(ore_net(&t)),
            "to_refine_by_group_g": to_refine,
            "swept_ualpha": if primary.is_some() { n(swept) } else { Value::Null },
            "on_holders_ualpha": n(held),
            "kept_ualpha": kept,
            "infused_ualpha": n(g("alpha_infused")),
            "paid_out_ualpha": n(g("alpha_out")),
            "received_in_ualpha": n(g("alpha_in")),
            "alpha_net_ualpha": n(alpha_net(&t)),
            "ore_net_g": n(ore_net(&t)),
        },
        "edges": [
            { "from": "mine", "to": "ore", "unit": "ore", "amount_g": n(g("ore_mined")) },
            { "from": "raid", "to": "ore", "unit": "ore", "amount_g": n(g("ore_seized_in")) },
            { "from": "ore", "to": "refine", "unit": "ore", "amount_g": n(g("ore_refined")) },
            { "from": "refine", "to": "alpha", "unit": "alpha", "amount_ualpha": n(g("alpha_refined")) },
            { "from": "alpha", "to": "sweep", "unit": "alpha", "amount_ualpha": if primary.is_some() { n(swept) } else { Value::Null } },
            { "from": "sweep", "to": "infuse", "unit": "alpha", "amount_ualpha": n(g("alpha_infused")) },
            { "from": "sweep", "to": "pay_out", "unit": "alpha", "amount_ualpha": n(g("alpha_out")) },
        ],
        "leak": { "lost_g": n(g("ore_seized_out")), "red": g("ore_seized_out") > 0.0 },
        "rates_per_h": { "mined_g": rate(g("ore_mined")), "refined_ualpha": rate(g("alpha_refined")), "swept_ualpha": if primary.is_some() { rate(swept) } else { Value::Null } },
        "faucets": {
            "ore": { "in_g": n(ore_in), "out_g": n(g("ore_refined")), "lost_g": n(g("ore_seized_out")), "net_g": n(ore_net(&t)) },
            "alpha": { "in_ualpha": n(g("alpha_refined") + g("alpha_in")), "out_ualpha": n(g("alpha_infused") + g("alpha_out")), "net_ualpha": n(alpha_net(&t)) },
        },
        "power": power,
    }))
}

/// A player's power at now, from the snapshot: own capacity, the substation
/// share, the draw. `None` when the snapshot does not hold the player.
fn power_now(pid: &str) -> Option<Value> {
    crate::mcp::perception::with_snapshot(|s| {
        let row = s.player_row(pid)?;
        let ga = |k: &str| s.grid_attr(pid, k);
        let sub = row.get("substationId").or_else(|| row.get("substation_id")).and_then(|v| v.as_str()).filter(|x| !x.is_empty());
        let share = sub.and_then(|id| s.grid.get(id)).map(|a| a[6]);
        let cap = ga("capacity")?;
        let draw = ga("load").unwrap_or(0) + ga("structsLoad").unwrap_or(0);
        let supply = cap + share.unwrap_or(0);
        Some(json!({
            "player": pid, "capacity_mw": cap, "share_mw": share, "substation": sub,
            "draw_mw": draw, "supply_mw": supply,
            "used_pct": if supply > 0 { Some((draw as f64 / supply as f64 * 1000.0).round() / 10.0) } else { None },
        }))
    })
    .flatten()
}

// ── viz_pulse ────────────────────────────────────────────────────────────────

const TASKS: [&str; 4] = ["MINE", "REFINE", "BUILD", "RAID"];

/// The heartbeat's five steps per 10 minutes (CANON): `0 · 1–4 · 5–9 ·
/// 10–19 · 20+`. A bin of another width reads at its 10-minute rate.
pub fn level(count: u32, bin_ms: i64) -> u8 {
    let per10 = count as f64 * TEN_MIN_MS / bin_ms as f64;
    match per10 {
        x if x <= 0.0 => 0,
        x if x < 5.0 => 1,
        x if x < 10.0 => 2,
        x if x < 20.0 => 3,
        _ => 4,
    }
}

fn complete_action(task: &str) -> &'static str {
    match task {
        "MINE" => "/structs.structs.MsgStructOreMinerComplete",
        "REFINE" => "/structs.structs.MsgStructOreRefineryComplete",
        "BUILD" => "/structs.structs.MsgStructBuildComplete",
        _ => "/structs.structs.MsgPlanetRaidComplete",
    }
}

pub fn pulse(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope, forecast: &[(String, String, u64, Option<f64>)]) -> Result<Value, String> {
    let grid = Grid::new(w, ctx.now_ms);
    let minutes = rollup::covered_minutes(conn, grid.from_ms, grid.now_ms + 1.0)?;
    let (cover, gaps) = coverage(&grid, &minutes);
    let mut counts: BTreeMap<&str, Vec<u32>> = TASKS.iter().map(|t| (*t, vec![0u32; grid.n])).collect();
    let mut refused: BTreeMap<&str, Vec<u32>> = TASKS.iter().map(|t| (*t, vec![0u32; grid.n])).collect();
    let mut total = 0u32;
    for (ts, task, owner) in rollup::read_proofs(conn, grid.from_ms, grid.now_ms + 1.0)? {
        let Some(i) = grid.bin_of(ts) else { continue };
        let Some(t) = TASKS.iter().find(|t| t.eq_ignore_ascii_case(&task)) else { continue };
        if !owner.as_deref().is_some_and(|o| scope.has(ctx, o, None)) && !matches!(scope, Scope::Galaxy) {
            continue;
        }
        counts.get_mut(t).unwrap()[i] += 1;
        total += 1;
    }
    {
        let mut st = conn
            .prepare("SELECT ts_ms, action, player_id FROM tx_attempts WHERE ts_ms >= ?1 AND ts_ms <= ?2 AND outcome NOT IN ('success', 'skipped') AND action IN (?3, ?4, ?5, ?6)")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(
                rusqlite::params![grid.from_ms, grid.now_ms, complete_action("MINE"), complete_action("REFINE"), complete_action("BUILD"), complete_action("RAID")],
                |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)),
            )
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (ts, action, pid) = r.map_err(|e| e.to_string())?;
            let Some(i) = grid.bin_of(ts) else { continue };
            let Some(t) = TASKS.iter().find(|t| complete_action(t) == action) else { continue };
            if matches!(scope, Scope::Galaxy) || pid.as_deref().is_some_and(|p| scope.has(ctx, p, None)) {
                refused.get_mut(t).unwrap()[i] += 1;
            }
        }
    }
    let rows: Vec<Value> = TASKS
        .iter()
        .map(|t| {
            let c = &counts[t];
            let lv: Vec<Option<u8>> = c.iter().zip(&cover).map(|(n, cv)| cv.filter(|x| *x > 0.0).map(|_| level(*n, grid.bin_ms))).collect();
            let cnt: Vec<Option<u32>> = c.iter().zip(&cover).map(|(n, cv)| cv.filter(|x| *x > 0.0).map(|_| *n)).collect();
            json!({ "task": t, "counts": cnt, "levels": lv, "refused": refused[t], "total": c.iter().sum::<u32>() })
        })
        .collect();
    // The forecast: the next 8 hours in the window's own bins, one count per
    // rig the mirror says ripens in that bin.
    let ahead_n = (8 * 3_600_000 / grid.bin_ms) as usize;
    let ahead_first = grid.start(grid.n - 1) + grid.bin_ms;
    let mut ahead: BTreeMap<&str, Vec<u32>> = [("MINE", vec![0u32; ahead_n]), ("REFINE", vec![0u32; ahead_n])].into_iter().collect();
    let mut beyond: BTreeMap<&str, (u32, Option<u64>, Option<u64>)> = BTreeMap::new();
    let mut next_mine: Option<(f64, u64)> = None;
    for (kind, owner, height, eta) in forecast {
        if !scope.has(ctx, owner, None) && !matches!(scope, Scope::Galaxy) {
            continue;
        }
        let k: &str = if kind == "mine" { "MINE" } else if kind == "refine" { "REFINE" } else { continue };
        let Some(eta) = eta else { continue };
        let j = ((*eta as i64) - ahead_first).div_euclid(grid.bin_ms);
        if j >= 0 && (j as usize) < ahead_n {
            ahead.get_mut(k).unwrap()[j as usize] += 1;
        } else if j >= ahead_n as i64 {
            let e = beyond.entry(k).or_insert((0, None, None));
            e.0 += 1;
            e.1 = Some(e.1.map_or(*height, |h| h.min(*height)));
            e.2 = Some(e.2.map_or(*height, |h| h.max(*height)));
        }
        if k == "MINE" && *eta >= ctx.now_ms && next_mine.map_or(true, |(t, _)| *eta < t) {
            next_mine = Some((*eta, *height));
        }
    }
    // The next wave: the rigs ripening within an hour of the first.
    let next_wave = next_mine.map(|(t0, h0)| {
        let rigs = forecast
            .iter()
            .filter(|(k, o, _, e)| k == "mine" && (scope.has(ctx, o, None) || matches!(scope, Scope::Galaxy)) && e.is_some_and(|e| e >= t0 && e < t0 + 3_600_000.0))
            .count();
        json!({ "eta_ms": t0, "block": h0, "rigs": rigs })
    });
    Ok(json!({
        "window": w.word(), "scope": scope.key(), "scope_word": scope.word(),
        "now_ms": grid.now_ms, "from_ms": grid.from_ms, "bin_ms": grid.bin_ms, "bins": grid.starts(),
        "cover": cover, "gaps": gaps_json(&gaps),
        "legend": ["0", "1–4", "5–9", "10–19", "20+"],
        "rows": rows,
        "total": if cover.iter().any(|c| c.is_some_and(|x| x > 0.0)) { json!(total) } else { Value::Null },
        "forecast": {
            "first_ms": ahead_first, "bins": ahead_n,
            "mine": ahead["MINE"], "refine": ahead["REFINE"],
            "beyond": beyond.iter().map(|(k, (n, lo, hi))| json!({ "task": k, "rigs": n, "from_block": lo, "to_block": hi })).collect::<Vec<_>>(),
            "next_wave": next_wave,
        },
    }))
}

/// `(kind, owner, ready_height, eta_ms)` for every waiting or ready mine and
/// refine forecast of the scope's owners: the mirror's own arithmetic at
/// Harvest's ripeness bar.
async fn pulse_forecast(ctx_team: Vec<String>, now_ms: f64) -> Vec<(String, String, u64, Option<f64>)> {
    let cfg = crate::mcp::auto_harvest::get();
    let opts = crate::mirror::forecast::Options { target: cfg.difficulty_threshold, within: None, project: false, verify: false };
    let Some(now) = crate::mirror::forecast_now(None, Some(&ctx_team), &opts).await else { return Vec::new() };
    let block_ms = crate::mcp::energy_card::BLOCK_SECS * 1000.0;
    now.forecasts
        .iter()
        .filter(|f| matches!(f.kind, crate::mirror::forecast::Kind::Mine | crate::mirror::forecast::Kind::Refine))
        .filter(|f| matches!(f.status, crate::mirror::forecast::Status::Ready | crate::mirror::forecast::Status::Waiting))
        .filter_map(|f| {
            let h = f.ready_height?;
            let kind = if matches!(f.kind, crate::mirror::forecast::Kind::Mine) { "mine" } else { "refine" };
            let eta = now_ms + (h.saturating_sub(now.tip)) as f64 * block_ms;
            Some((kind.to_string(), f.owner.clone(), h, Some(eta)))
        })
        .collect()
}

// ── viz_wall ─────────────────────────────────────────────────────────────────

/// The headroom legend's words, on the power ladder: `under 0.25KW` ·
/// `0.25–0.5KW` · `0.5–1KW` · `1KW and up`. Pure.
fn headroom_legend() -> Value {
    let (a, b) = crate::mcp::tools::format::power_pair(250_000.0, 500_000.0);
    let (c, d) = crate::mcp::tools::format::power_pair(500_000.0, 1_000_000.0);
    let one = crate::mcp::tools::format::format_power(1_000_000.0);
    json!(["dark", format!("under {}", crate::mcp::tools::format::format_power(250_000.0)), format!("{a}–{b}"), format!("{c}–{d}"), format!("{one} and up")])
}

/// Headroom per connection, five steps (V1 frame 1): dark · under 0.25KW ·
/// 0.25–0.5KW · 0.5–1KW · 1KW and up. `0` is dark.
pub fn headroom_level(dark: bool, headroom_mw: f64) -> u8 {
    if dark {
        return 0;
    }
    match headroom_mw / 1_000_000.0 {
        x if x < 0.25 => 1,
        x if x < 0.5 => 2,
        x if x < 1.0 => 3,
        _ => 4,
    }
}

/// Readiness's facts for one planet (r24 5M, M1 frame 1): its Command Ship
/// (the fleet's `commandStruct`) and its state, whether the fleet is home
/// (with the Command Ship online, that shuts the window), the live hull of
/// the player's own that guards it, and the charge against that hull's own
/// shot; unguarded, the cheapest armed hull a Guard would send. A guard owned
/// by another player is not read here (`guarded` false). `None` = not read.
pub fn ready_facts(s: &crate::mcp::perception::Snapshot, pid: &str, tip: u64, costs: &HashMap<String, Option<u64>>) -> Value {
    use crate::mcp::perception::status;
    let Some(p) = s.player_row(pid) else { return Value::Null };
    let word = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let (home, fleet_id) = (word(p, "planetId"), word(p, "fleetId"));
    let fleet = s.fleet_row(&fleet_id);
    let cmd = fleet.map(|f| word(f, "commandStruct")).filter(|c| !c.is_empty() && s.struct_exists(c));
    let last = s.grid_attr(pid, "lastAction").filter(|l| *l > 0 && tip > 0);
    let charge = last.map(|l| crate::mirror::rules::charge(tip, l));
    let Some(cmd) = cmd else {
        return json!({ "cmd": "none", "home": Value::Null, "guarded": false, "guard": Value::Null, "charge": charge, "cost": Value::Null });
    };
    let at_home = fleet.map(|f| !home.is_empty() && word(f, "locationId") == home);
    let idx = crate::mcp::types::StructId::parse(&cmd).map(|x| x.index()).unwrap_or(0);
    let live = |sid: &String| {
        let st = s.struct_status(sid);
        st & status::DESTROYED == 0 && st & status::BUILT != 0
    };
    let ids: Vec<String> = s.player_struct_ids(pid).into_iter().filter(|x| *x != cmd && live(x)).collect();
    let guard = ids.iter().find(|x| idx != 0 && s.struct_attr(x, "protectedStructIndex") == Some(idx)).cloned();
    let cost_of = |x: &String| s.struct_row(x).and_then(|r| costs.get(&r.type_id).copied().flatten());
    let cost = match &guard {
        Some(g) => cost_of(g),
        None => ids.iter().filter_map(cost_of).min(),
    };
    json!({
        "cmd": crate::mcp::armada::state_of(s.struct_status(&cmd)), "cmd_id": cmd, "home": at_home,
        "guarded": guard.is_some(), "guard": guard, "charge": charge, "cost": cost,
    })
}

/// One cell per player in scope, from the snapshot.
fn wall(ctx: &Ctx, scope: &Scope, group_by: &str, station: Option<&str>, power_only: bool) -> Result<Value, String> {
    let (costs, clock): (HashMap<String, Option<u64>>, u64) = if power_only || station.is_some() {
        (HashMap::new(), 0)
    } else {
        crate::game_state::GAME_STATE
        .read()
        .map(|g| (g.struct_types.iter().map(|(k, t)| (k.clone(), crate::mcp::armada::per_shot_of(t))).collect(), g.current_block_height))
        .unwrap_or_default()
    };
    // Resolve local callsigns once, outside the snapshot read. Re-entering the
    // snapshot lock for each remote guildmate can stall behind a waiting writer.
    let mut names: HashMap<String, String> = crate::mcp::virtual_players::REGISTRY.read().unwrap()
        .players.iter().filter(|p| !p.name.trim().is_empty())
        .filter_map(|p| Some((p.player_id.clone()?, p.name.clone()))).collect();
    if let Ok(game) = crate::game_state::GAME_STATE.read() {
        if let (Some(id), Some(name)) = (&game.player_id, &game.player_name) {
            if !name.trim().is_empty() { names.insert(id.clone(), name.clone()); }
        }
    }
    let mut result = crate::mcp::perception::with_snapshot(|s| {
        wall_reading(s, ctx, scope, group_by, station, (!power_only).then_some(&costs), clock)
    }).ok_or("no snapshot yet")?;
    let portraits = if power_only && station.is_none() && matches!(scope, Scope::Armada) {
        crate::mcp::roster_cache::cached_portraits(&ctx.team)
    } else { HashMap::new() };
    for field in ["cells", "unread_players"] {
        if let Some(rows) = result.get_mut(field).and_then(Value::as_array_mut) {
            for row in rows {
                if row["pfp_attrs"].is_null() {
                    if let Some(attrs) = row["id"].as_str().and_then(|id| portraits.get(id)) {
                        row["pfp_attrs"] = json!(attrs);
                    }
                }
                if let Some(name) = row["id"].as_str().and_then(|id| names.get(id)) {
                    row["name"] = json!(name);
                }
            }
        }
    }
    Ok(result)
}

fn substation_of(player: &Value) -> Option<&str> {
    player.get("substationId").or_else(|| player.get("substation_id"))?.as_str().filter(|id| !id.is_empty())
}

fn wall_reading(
    s: &crate::mcp::perception::Snapshot, ctx: &Ctx, scope: &Scope, group_by: &str,
    station: Option<&str>, costs: Option<&HashMap<String, Option<u64>>>, clock: u64,
) -> Value {
    let by_sub = group_by == "substation";
    let tip = clock.max(s.height);
    let mut cells = Vec::new();
    let mut groups: BTreeMap<String, (u32, u32, f64, bool)> = BTreeMap::new();
    let mut subs: BTreeMap<String, (u32, u32, f64)> = BTreeMap::new();
    let mut ids: Vec<&String> = s.players.iter()
        .filter(|(pid, row)| {
            let included = match scope {
                Scope::Guild(guild) => row.get("guildId").or_else(|| row.get("guild_id")).and_then(Value::as_str) == Some(guild.as_str()),
                _ => scope.has(ctx, pid, None),
            };
            included && station.is_none_or(|id| substation_of(row) == Some(id))
        })
        .map(|(pid, _)| pid).collect();
    ids.sort_by_key(|p| p.split('-').nth(1).and_then(|n| n.parse::<u64>().ok()).unwrap_or(u64::MAX));
    for pid in ids {
        let row = &s.players[pid];
        let ga = |k: &str| s.grid_attr(pid, k);
        let sub = substation_of(row).map(String::from);
        let share = sub.as_deref().and_then(|id| s.grid.get(id)).map(|a| a[6] as f64);
        let cap = ga("capacity").map(|v| v as f64);
        let draw = match (ga("load"), ga("structsLoad")) {
            (Some(a), Some(b)) => a.checked_add(b).map(|v| v as f64),
            _ => None,
        };
        let (dark, headroom) = match (cap, draw) {
            (Some(c), Some(d)) => {
                let supply = c + share.unwrap_or(0.0);
                (crate::mcp::substations::dark_need(d, c, share.unwrap_or(0.0)).is_some(), Some(supply - d))
            }
            _ => (false, None),
        };
        let ore = ga("ore");
        let group = ctx.groups.get(pid).copied().unwrap_or("other");
        let key = if by_sub { sub.clone().unwrap_or_else(|| "none".into()) } else { group.to_string() };
        let e = groups.entry(key.clone()).or_insert((0, 0, 0.0, false));
        e.0 += 1;
        e.1 += dark as u32;
        e.2 += ore.unwrap_or(0) as f64;
        e.3 |= ore.is_some();
        if let Some(sb) = &sub {
            let x = subs.entry(sb.clone()).or_insert((0, 0, 0.0));
            x.0 += 1;
            x.1 += dark as u32;
            if dark {
                if let (Some(c), Some(d)) = (cap, draw) {
                    x.2 = x.2.max(d - c);
                }
            }
        }
        cells.push(json!({
            "id": pid, "name": row.get("username").or_else(|| row.get("name")).and_then(Value::as_str)
                .filter(|name| !name.trim().is_empty()).unwrap_or(pid), "group": group, "key": key,
            "substation": sub, "share_mw": share, "capacity_mw": cap, "draw_mw": draw,
            "headroom_mw": headroom, "dark": dark,
            "level": headroom.map(|h| headroom_level(dark, h)),
            "stored_ore_g": ore,
            "ready": costs.filter(|_| station.is_none()).map(|catalog| ready_facts(s, pid, tip, catalog)),
        }));
    }
    let groups: Vec<Value> = groups
        .into_iter()
        .map(|(k, (n, dark, ore, known))| json!({ "key": k, "count": n, "dark": dark, "stored_ore_g": if known { json!(ore) } else { Value::Null } }))
        .collect();
    let subs: Vec<Value> = subs
        .into_iter()
        .map(|(id, (n, dark, need))| {
            let a = s.grid.get(&id);
            json!({
                "id": id, "members_in_scope": n, "dark": dark, "largest_need_mw": if dark > 0 { json!(need) } else { Value::Null },
                "capacity_mw": a.map(|a| a[2]), "load_mw": a.map(|a| a[3]),
                "connections": a.map(|a| a[7]), "share_mw": a.map(|a| a[6]),
            })
        })
        .collect();
    let mut result = json!({
        "scope": scope.key(), "scope_word": scope.word(), "group_by": if by_sub { "substation" } else { "behaviour" },
        "height": s.height, "age_ms": s.age_ms(),
        "legend": headroom_legend(),
        "cells": cells, "groups": groups, "substations": subs,
    });
    if costs.is_none() && station.is_none() && matches!(scope, Scope::Armada) {
        result["operator"] = json!(ctx.primary);
        let mut missing: Vec<_> = ctx.team.iter().filter(|id| !s.players.contains_key(*id)).collect();
        missing.sort();
        result["unread_players"] = json!(missing.into_iter().map(|id| json!({"id":id})).collect::<Vec<_>>());
        if let Some(cells) = result["cells"].as_array_mut() {
            for cell in cells {
                if let Some(player) = cell["id"].as_str().and_then(|id| s.player_row(id)) {
                    cell["pfp_attrs"] = player.get("pfpClientRenderAttributes").or_else(|| player.get("pfp_client_render_attributes")).cloned().unwrap_or(Value::Null);
                }
            }
        }
    }
    result
}

// ── viz_record ───────────────────────────────────────────────────────────────

pub fn record(conn: &Connection, ctx: &Ctx, w: Window, scope: &Scope, with_feed: bool) -> Result<Value, String> {
    let s = read_series(conn, ctx, w, scope)?;
    let t = totals(&s);
    let g = |k: &str| t.get(k).copied().unwrap_or(0.0);
    let n = |v: f64| total_or_null(&s, v);
    let by = ["landed", "defeated", "left", "voided"];
    let on = ["landed", "repelled", "left", "voided"];
    let side = |pre: &str, keys: &[&str]| {
        let mut m = serde_json::Map::new();
        let mut sum = 0.0;
        for k in keys {
            let v = g(&format!("raids_{pre}_{k}"));
            sum += v;
            m.insert(k.to_string(), n(v));
        }
        m.insert("total".into(), n(sum));
        Value::Object(m)
    };
    let lane = |k: &str| per_bin(&s, |b| b.get(k).copied().unwrap_or(0.0));
    let mut marks = combat_markers(&s, scope, ctx);
    if with_feed && w != Window::D30 {
        feed_markers(&s.grid, scope, &mut marks);
    }
    Ok(json!({
        "window": w.word(), "scope": scope.key(), "scope_word": scope.word(),
        "now_ms": s.grid.now_ms, "from_ms": s.grid.from_ms, "bin_ms": s.grid.bin_ms, "bins": s.grid.starts(),
        "cover": s.cover, "gaps": gaps_json(&s.gaps), "source": s.source, "first_record_ms": s.first_record_ms,
        "raids_by": side("by", &by), "raids_on": side("on", &on),
        "ore_taken_g": n(g("ore_seized_in")), "ore_lost_g": n(g("ore_seized_out")),
        "hulls_lost": n(g("hulls_lost")), "hulls_killed": n(g("hulls_killed")),
        // Rebuilds are a hook's (2C); absent until it writes them.
        "hulls_rebuilt": t.get("hulls_rebuilt").copied(),
        // Hulls lost by struct type, for the Record's Net at your board prices
        // (r24 5M). The 30d rung reads the rollup, which keeps no type: absent.
        "hulls_lost_types": if w == Window::D30 { Value::Null } else { lost_types(conn, ctx, scope, &s.grid)? },
        // Work erased, in blocks (2C's hooks; absent until one is written).
        "erased_blocks": {
            "by_fire": t.get("erased_blocks_by_fire").copied(), "own_act": t.get("erased_blocks_own_act").copied(),
            "dealt": t.get("erased_blocks_dealt").copied(), "their_own_act": t.get("erased_blocks_their_own_act").copied(),
        },
        "lanes": {
            "by_us": lane("raids_by_landed"), "on_us": lane("raids_on_landed"),
            "hulls_lost": lane("hulls_lost"), "ore_taken_g": lane("ore_seized_in"),
        },
        "markers": marks,
        "marker_counts": marker_counts(&marks),
        "stored_ore": stored_ore(ctx, scope),
    }))
}

/// Our hulls destroyed in the window, by the shot's `targetStructType`
/// (`unknown` when a shot names none): `{type: count}`.
fn lost_types(conn: &Connection, ctx: &Ctx, scope: &Scope, grid: &Grid) -> Result<Value, String> {
    let mut st = conn
        .prepare("SELECT detail FROM grass_events WHERE category = 'struct_attack' AND ts_ms >= ?1 AND ts_ms <= ?2")
        .map_err(|e| e.to_string())?;
    let rows = st.query_map(rusqlite::params![grid.from_ms, grid.now_ms], |r| r.get::<_, Option<String>>(0)).map_err(|e| e.to_string())?;
    let mut by: BTreeMap<String, u64> = BTreeMap::new();
    for r in rows {
        let Some(d) = r.map_err(|e| e.to_string())?.and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { continue };
        for shot in d.get("eventAttackShotDetail").and_then(|x| x.as_array()).into_iter().flatten() {
            let destroyed = match shot.get("targetDestroyed") {
                Some(Value::Bool(b)) => *b,
                Some(Value::String(s)) => s == "true",
                _ => false,
            };
            let owner = shot.get("targetPlayerId").and_then(|v| v.as_str()).unwrap_or("");
            if !destroyed || owner.is_empty() || !scope.has(ctx, owner, None) {
                continue;
            }
            let ty = match shot.get("targetStructType") {
                Some(Value::String(s)) if !s.is_empty() => s.clone(),
                Some(v @ Value::Number(_)) => v.to_string(),
                _ => "unknown".into(),
            };
            *by.entry(ty).or_insert(0) += 1;
        }
    }
    Ok(json!(by))
}

/// Who holds ore now (B14): stored ore per player in scope, by behaviour.
pub fn stored_ore(ctx: &Ctx, scope: &Scope) -> Value {
    crate::mcp::perception::with_snapshot(|s| {
        let mut by: BTreeMap<&str, f64> = BTreeMap::new();
        let mut players: Vec<(String, &str, u64)> = Vec::new();
        let mut known = false;
        for pid in s.players.keys().filter(|p| scope.has(ctx, p, None)) {
            let Some(ore) = s.grid_attr(pid, "ore") else { continue };
            known = true;
            let g = ctx.groups.get(pid).copied().unwrap_or("other");
            *by.entry(g).or_insert(0.0) += ore as f64;
            if ore > 0 {
                players.push((pid.clone(), g, ore));
            }
        }
        if !known {
            return Value::Null;
        }
        players.sort_by(|a, b| b.2.cmp(&a.2));
        let total: f64 = by.values().sum();
        json!({
            "total_g": total, "by_group_g": by, "holders": players.len(),
            "players": players.iter().take(200).map(|(p, g, o)| json!({ "id": p, "group": g, "stored_ore_g": o })).collect::<Vec<_>>(),
        })
    })
    .unwrap_or(Value::Null)
}

// ── viz_timeline ─────────────────────────────────────────────────────────────

const AMBITS: [&str; 4] = ["space", "air", "land", "water"];

/// One raid's lanes from its planet's frames: shots per ambit (the target's
/// ambit; ours rise, theirs hang), the window and the proof as spans, the
/// arrivals, the end.
pub fn timeline(frames: &[Frame], ctx: &Ctx, scope: &Scope, planet: &str, now_ms: f64) -> Value {
    let mut lanes: BTreeMap<&str, Vec<Value>> = AMBITS.iter().map(|a| (*a, Vec::new())).collect();
    let mut fleet = Vec::new();
    let mut window: Vec<Value> = Vec::new();
    let mut proof: Vec<Value> = Vec::new();
    let mut ends = Vec::new();
    let (mut open_at, mut proof_at): (Option<(f64, Option<u64>)>, Option<(f64, Option<u64>)>) = (None, None);
    let ours = |p: &str| scope.has(ctx, p, None);
    let num = |v: Option<&Value>| crate::mcp::types::numeric_u64(v);
    let yes = |v: Option<&Value>| matches!(v, Some(Value::Bool(true))) || v.and_then(|x| x.as_str()) == Some("true");
    // Where the newest raid begins: each raider's arrival and each `initiated`,
    // each end with its fleet, and each volley's attacker, in the frames' order.
    let mut arrivals: Vec<(f64, Option<u64>, String)> = Vec::new();
    let mut initiated: Vec<(f64, Option<u64>, Option<String>)> = Vec::new();
    let mut end_marks: Vec<(f64, Option<String>)> = Vec::new();
    let mut volleys: Vec<(f64, String)> = Vec::new();
    for f in frames {
        let d = &f.detail;
        let block = num(d.get("block_height"));
        let sv = |k: &str| d.get(k).and_then(|v| v.as_str()).map(String::from);
        match f.category.as_str() {
            "struct_attack" => {
                let attacker = sv("attackerPlayerId").unwrap_or_default();
                volleys.push((f.ts_ms, attacker.clone()));
                let shots: Vec<&Value> = d.get("eventAttackShotDetail").and_then(|x| x.as_array()).into_iter().flatten().collect();
                // The attacker can die in its own volley: to the planet's cannon, or to any
                // return fire that leaves it at zero. Those are stated on the volley, not
                // on a shot, and are written on the volley's last shot.
                let volley_kill = yes(d.get("planetaryDefenseCannonDamageDestroyedAttacker"))
                    || matches!((num(d.get("attackerHealthBefore")), num(d.get("attackerHealthAfter"))), (Some(a), Some(0)) if a > 0);
                let mut attacker_dead = false;
                for (i, shot) in shots.iter().enumerate() {
                    let s2 = |k: &str| shot.get(k).and_then(|v| v.as_str()).map(String::from);
                    let ambit = s2("targetStructOperatingAmbit").unwrap_or_default().to_ascii_lowercase();
                    let lane = AMBITS.iter().find(|a| **a == ambit).copied().unwrap_or("land");
                    let b = |k: &str| match shot.get(k) {
                        Some(Value::Bool(x)) => *x,
                        Some(Value::String(x)) => x == "true",
                        _ => false,
                    };
                    let by_shot = b("targetCounterDestroyedAttacker")
                        || shot.get("eventAttackDefenderCounterDetail").and_then(|x| x.as_array()).into_iter().flatten().any(|c| yes(c.get("counterDestroyedAttacker")));
                    let dead = !attacker_dead && (by_shot || (volley_kill && i + 1 == shots.len()));
                    attacker_dead |= dead;
                    lanes.get_mut(lane).unwrap().push(json!({
                        "t_ms": f.ts_ms, "block": block,
                        "side": if ours(&attacker) { "us" } else { "them" },
                        "attacker": attacker, "attacker_struct": sv("attackerStructId"), "attacker_type": sv("attackerStructType"),
                        "target": s2("targetPlayerId"), "target_struct": s2("targetStructId"), "target_type": s2("targetStructType"),
                        "hp_before": num(shot.get("targetHealthBefore")), "hp_after": num(shot.get("targetHealthAfter")),
                        "destroyed": b("targetDestroyed"), "countered": b("targetCountered"),
                        "evaded": b("evaded"), "blocked": b("blocked"),
                        // The attacker destroyed by the answer to this shot (the target's own
                        // counter, a defender's counter), once per volley.
                        "attacker_destroyed": dead,
                        // The struct that stepped in front of this shot, and whether it died there.
                        "blocker_struct": s2("blockedByStructId"), "blocker_type": s2("blockedByStructType"),
                        "blocker_destroyed": b("blockerDestroyed"),
                    }));
                }
            }
            "fleet_arrive" | "fleet_depart" => {
                if f.category == "fleet_arrive" {
                    if let Some(fl) = sv("fleet_id") {
                        arrivals.push((f.ts_ms, block, fl));
                    }
                }
                fleet.push(json!({
                "t_ms": f.ts_ms, "block": block, "kind": if f.category == "fleet_arrive" { "arrived" } else { "left" },
                "fleet": sv("fleet_id"), "owner": sv("fleet_id").and_then(|fl| (ctx.lk.fleet_owner)(&fl)),
                }))
            }
            "raid_status" => {
                let status = sv("status").unwrap_or_default();
                if status == "initiated" {
                    initiated.push((f.ts_ms, block, sv("fleet_id")));
                }
                if status == "shieldsVulnerable" && open_at.is_none() {
                    open_at = Some((f.ts_ms, block));
                }
                if let Some((by, _)) = rollup::raid_outcome(&status) {
                    if let Some((a, ab)) = open_at.take() {
                        window.push(json!({ "from_ms": a, "from_block": ab, "to_ms": f.ts_ms, "to_block": block, "state": "open" }));
                    }
                    if let Some((a, ab)) = proof_at.take() {
                        proof.push(json!({ "from_ms": a, "from_block": ab, "to_ms": f.ts_ms, "to_block": block }));
                    }
                    let raider = sv("fleet_id").and_then(|fl| (ctx.lk.fleet_owner)(&fl));
                    end_marks.push((f.ts_ms, sv("fleet_id")));
                    ends.push(json!({
                        "t_ms": f.ts_ms, "block": block, "status": status,
                        "outcome": by.trim_start_matches("raids_by_"),
                        "fleet": sv("fleet_id"), "raider": raider, "defender": sv("player_id"),
                        "side": if raider.as_deref().is_some_and(ours) { "us" } else if sv("player_id").as_deref().is_some_and(ours) { "them" } else { "neither" },
                        "seized_ore_g": d.get("seized_ore").and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|x| x.parse().ok()))),
                    }));
                }
            }
            "block_raid_start" => {
                let start = num(d.get("block_start_raid")).unwrap_or(0);
                if start > 0 {
                    proof_at = Some((f.ts_ms, Some(start)));
                } else if let Some((a, ab)) = proof_at.take() {
                    proof.push(json!({ "from_ms": a, "from_block": ab, "to_ms": f.ts_ms, "to_block": block }));
                }
            }
            _ => {}
        }
    }
    // Spans still running reach now.
    if let Some((a, ab)) = open_at {
        window.push(json!({ "from_ms": a, "from_block": ab, "to_ms": now_ms, "to_block": Value::Null, "state": "open", "live": true }));
    }
    if let Some((a, ab)) = proof_at {
        proof.push(json!({ "from_ms": a, "from_block": ab, "to_ms": now_ms, "to_block": Value::Null, "live": true }));
    }
    let raid = newest_raid(ctx, scope, &arrivals, &initiated, &end_marks, &volleys, ends.last());
    json!({
        "planet": planet, "scope": scope.key(),
        "raid": raid,
        "lanes": AMBITS.iter().map(|a| json!({ "ambit": a, "marks": lanes[a] })).collect::<Vec<_>>(),
        "fleet": fleet, "window": window, "proof": proof, "ends": ends,
        // The race readout is the Raid view's simulation; this record holds no odds.
        "odds": Value::Null,
        "frames": frames.len(),
    })
}

/// The newest raid in the frames: whose fleet, who defended, and when it ran.
///
/// A planet's frames hold every fleet that came and went in the window: the
/// owner's own fleet coming home, and earlier raids. A raid begins when the
/// RAIDING fleet arrives (the chain writes `raid_status: initiated` for that
/// fleet at its arrival), so `from_ms` is that fleet's last arrival after the
/// raid before it ended; with no arrival in the record, its `initiated`; with
/// neither, its first volley. `after_ms` is the end of the raid before this
/// one: nothing at or before it belongs to this raid. `Null` when the frames
/// name no raid.
fn newest_raid(
    ctx: &Ctx,
    scope: &Scope,
    arrivals: &[(f64, Option<u64>, String)],
    initiated: &[(f64, Option<u64>, Option<String>)],
    end_marks: &[(f64, Option<String>)],
    volleys: &[(f64, String)],
    last_end: Option<&Value>,
) -> Value {
    // A raid still running: an `initiated` after the last end.
    let last_end_ts = end_marks.last().map(|e| e.0);
    let live = initiated.last().filter(|i| last_end_ts.is_none_or(|e| i.0 > e));
    let (to_ms, after_ms, fleet, end) = match (live, end_marks.last()) {
        (Some(i), _) => (None, last_end_ts, i.2.clone(), None),
        (None, Some((ts, fl))) => {
            let before = end_marks.len().checked_sub(2).map(|i| end_marks[i].0);
            let fl = fl.clone().or_else(|| initiated.iter().rev().find(|i| i.0 <= *ts && before.is_none_or(|b| i.0 > b)).and_then(|i| i.2.clone()));
            (Some(*ts), before, fl, last_end)
        }
        (None, None) => return Value::Null,
    };
    let inside = |ts: f64| after_ms.is_none_or(|a| ts > a) && to_ms.is_none_or(|t| ts <= t);
    let raider = fleet.as_deref().and_then(|fl| (ctx.lk.fleet_owner)(fl)).or_else(|| end.and_then(|e| e["raider"].as_str().map(String::from)));
    let arrived = fleet.as_deref().and_then(|fl| arrivals.iter().rev().find(|a| a.2 == fl && inside(a.0)));
    let began = initiated.iter().rev().find(|i| inside(i.0) && (fleet.is_none() || i.2.is_none() || i.2 == fleet));
    let first_shot = raider.as_deref().and_then(|r| volleys.iter().find(|v| v.1 == r && inside(v.0)));
    let (from_ms, from_block, from) = match (arrived, began, first_shot) {
        (Some(a), _, _) => (Some(a.0), a.1, "arrival"),
        (None, Some(i), _) => (Some(i.0), i.1, "initiated"),
        (None, None, Some(v)) => (Some(v.0), None, "first_shot"),
        _ => (None, None, "unknown"),
    };
    let defender = end.and_then(|e| e["defender"].as_str().map(String::from));
    json!({
        "fleet": fleet, "raider": raider, "defender": defender,
        "raider_guild": raider.as_deref().and_then(|p| (ctx.lk.guild_of)(p)),
        "defender_guild": defender.as_deref().and_then(|p| (ctx.lk.guild_of)(p)),
        "side": if raider.as_deref().is_some_and(|p| scope.has(ctx, p, None)) { "us" } else if defender.as_deref().is_some_and(|p| scope.has(ctx, p, None)) { "them" } else { "neither" },
        "from_ms": from_ms, "from_block": from_block, "from": from,
        "to_ms": to_ms, "after_ms": after_ms, "live": to_ms.is_none(),
        "took_ms": match (from_ms, to_ms) { (Some(a), Some(b)) if b >= a => Some(b - a), _ => None },
    })
}

/// The names behind a timeline's ids, from what this install already knows
/// (the primary, the replicants' callsigns, the snapshot's usernames, the
/// guild list): `{players: {id: name}, guilds: {id: name}}` and the planet's
/// owner. An id with no known name is left out: the screen shows the id.
pub(crate) fn name_timeline(mut v: Value) -> Value {
    let mut players: BTreeMap<String, String> = BTreeMap::new();
    let mut guilds: BTreeMap<String, String> = BTreeMap::new();
    let mut ids: Vec<String> = Vec::new();
    let planet = v["planet"].as_str().unwrap_or_default().to_string();
    let owner = crate::mcp::perception::with_snapshot(|s| {
        s.planet_row(&planet).and_then(|r| r.get("owner")).and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from)
    })
    .flatten();
    ids.extend(owner.clone());
    for k in ["raider", "defender"] {
        ids.extend(v["raid"][k].as_str().map(String::from));
    }
    for e in v["ends"].as_array().into_iter().flatten() {
        for k in ["raider", "defender"] {
            ids.extend(e[k].as_str().map(String::from));
        }
    }
    for f in v["fleet"].as_array().into_iter().flatten() {
        ids.extend(f["owner"].as_str().map(String::from));
    }
    for l in v["lanes"].as_array().into_iter().flatten() {
        for m in l["marks"].as_array().into_iter().flatten() {
            for k in ["attacker", "target"] {
                ids.extend(m[k].as_str().map(String::from));
            }
        }
    }
    ids.sort();
    ids.dedup();
    let lk = Lookups::live();
    for id in ids.iter().filter(|i| !i.is_empty()) {
        let n = crate::mcp::feed::name_of(id);
        if !n.is_empty() && n != *id {
            players.insert(id.clone(), n);
        }
        if let Some(g) = (lk.guild_of)(id) {
            if let Some(n) = guild_word(&g).or_else(|| crate::guild_directory::guild_name(&g)) {
                guilds.insert(g, n);
            }
        }
    }
    let owner_guild = owner.as_deref().and_then(|o| (lk.guild_of)(o));
    v["planet_owner"] = json!(owner);
    v["planet_owner_guild"] = json!(owner_guild);
    v["names"] = json!({ "players": players, "guilds": guilds });
    v
}

fn planet_frames(conn: &Connection, planet: &str, from_ms: f64, to_ms: f64) -> Result<Vec<Frame>, String> {
    // A whole subject token: `structs.planet.2-102.` never matches 2-1020.
    let prefix = format!("structs.planet.{planet}.");
    let mut st = conn
        .prepare(
            "SELECT ts_ms, category, subject, detail FROM grass_events
             WHERE ts_ms >= ?1 AND ts_ms <= ?2 AND substr(subject, 1, ?3) = ?4
               AND category IN ('struct_attack','raid_status','block_raid_start','fleet_arrive','fleet_depart')
             ORDER BY ts_ms",
        )
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms, prefix.len() as i64, prefix], |r| {
            let detail: Option<String> = r.get(3)?;
            Ok(Frame {
                ts_ms: r.get(0)?,
                category: r.get(1)?,
                subject: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                detail: detail.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null),
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

/// The planet of the scope's newest raid in the window, either side.
fn latest_raid_planet(conn: &Connection, ctx: &Ctx, scope: &Scope, from_ms: f64, to_ms: f64) -> Result<Option<String>, String> {
    let mut st = conn
        .prepare("SELECT ts_ms, category, subject, detail FROM grass_events WHERE category = 'raid_status' AND ts_ms >= ?1 AND ts_ms <= ?2 ORDER BY ts_ms DESC LIMIT 5000")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map(rusqlite::params![from_ms, to_ms], |r| {
            let detail: Option<String> = r.get(3)?;
            Ok(detail.and_then(|s| serde_json::from_str::<Value>(&s).ok()).unwrap_or(Value::Null))
        })
        .map_err(|e| e.to_string())?;
    for r in rows {
        let d = r.map_err(|e| e.to_string())?;
        let s = |k: &str| d.get(k).and_then(|v| v.as_str()).map(String::from);
        let raider = s("fleet_id").and_then(|f| (ctx.lk.fleet_owner)(&f));
        if raider.as_deref().is_some_and(|p| scope.has(ctx, p, None)) || s("player_id").as_deref().is_some_and(|p| scope.has(ctx, p, None)) {
            return Ok(s("planet_id"));
        }
    }
    Ok(None)
}

// ── viz_health ───────────────────────────────────────────────────────────────

/// A status row's verdict: `ok`, `degraded` or `stopped`, from its fields or
/// its message (track 1A writes one a minute, component `status`).
pub fn verdict_of(message: &str, kv: Option<&Value>) -> Option<&'static str> {
    let word = kv
        .and_then(|k| k.get("verdict").or_else(|| k.get("status")).or_else(|| k.get("state")))
        .and_then(|v| v.as_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_else(|| message.to_ascii_lowercase());
    let w = word.trim();
    if w.starts_with("stopped") {
        Some("stopped")
    } else if w.starts_with("degraded") {
        Some("degraded")
    } else if w.starts_with("ok") {
        Some("ok")
    } else {
        None
    }
}

fn verdict_rank(v: &str) -> u8 {
    match v {
        "stopped" => 2,
        "degraded" => 1,
        _ => 0,
    }
}

pub fn health(conn: &Connection, ctx: &Ctx, w: Window) -> Result<Value, String> {
    let grid = Grid::new(if w == Window::D30 { Window::D7 } else { w }, ctx.now_ms);
    let (from, to) = (grid.from_ms, grid.now_ms + 1.0);
    // Verdict lane: the worst verdict in each bin; a bin with no status row
    // is unheard.
    let mut verdict: Vec<Option<&'static str>> = vec![None; grid.n];
    let mut changes: Vec<Value> = Vec::new();
    {
        let mut st = conn
            .prepare("SELECT ts_ms, message, kv FROM events WHERE component = 'status' AND ts_ms >= ?1 AND ts_ms < ?2 ORDER BY ts_ms")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![from, to], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)))
            .map_err(|e| e.to_string())?;
        let mut last: Option<&'static str> = None;
        for r in rows {
            let (ts, msg, kv) = r.map_err(|e| e.to_string())?;
            let kv = kv.and_then(|s| serde_json::from_str::<Value>(&s).ok());
            let Some(v) = verdict_of(&msg, kv.as_ref()) else { continue };
            if let Some(i) = grid.bin_of(ts) {
                if verdict[i].map_or(true, |o| verdict_rank(v) > verdict_rank(o)) {
                    verdict[i] = Some(v);
                }
            }
            if last != Some(v) {
                changes.push(json!({ "t_ms": ts, "verdict": v }));
                last = Some(v);
            }
        }
    }
    // Signatures by Order and outcome.
    let mut sigs: BTreeMap<String, BTreeMap<String, Vec<u32>>> = BTreeMap::new();
    {
        let mut st = conn
            .prepare("SELECT ts_ms, context, outcome FROM tx_attempts WHERE ts_ms >= ?1 AND ts_ms < ?2 AND outcome != 'skipped'")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![from, to], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (ts, ctxs, outcome) = r.map_err(|e| e.to_string())?;
            let Some(i) = grid.bin_of(ts) else { continue };
            let who = crate::mcp::feed::order_of(&ctxs).unwrap_or_else(|| crate::mcp::feed::actor_of(&ctxs, None).0.as_str().to_string());
            let out = if outcome == "success" { "signed".to_string() } else { "refused".to_string() };
            sigs.entry(who).or_default().entry(out).or_insert_with(|| vec![0; grid.n])[i] += 1;
        }
    }
    // Proofs by task.
    let mut proofs: BTreeMap<String, Vec<u32>> = BTreeMap::new();
    for (ts, task, _) in rollup::read_proofs(conn, from, to)? {
        if let Some(i) = grid.bin_of(ts) {
            proofs.entry(task.to_ascii_uppercase()).or_insert_with(|| vec![0; grid.n])[i] += 1;
        }
    }
    // Loop runs per loop.
    let mut loops: BTreeMap<String, (Vec<u32>, Vec<u32>)> = BTreeMap::new();
    {
        let mut st = conn
            .prepare("SELECT started_ms, loop_name, errors FROM loop_runs WHERE started_ms >= ?1 AND started_ms < ?2")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![from, to], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (ts, name, errs) = r.map_err(|e| e.to_string())?;
            let Some(i) = grid.bin_of(ts) else { continue };
            let e = loops.entry(name).or_insert_with(|| (vec![0; grid.n], vec![0; grid.n]));
            e.0[i] += 1;
            if errs > 0 {
                e.1[i] += 1;
            }
        }
    }
    // Faults: the watchdog's findings.
    let mut faults = Vec::new();
    {
        let mut st = conn
            .prepare("SELECT ts_ms, severity, message FROM events WHERE component = 'watchdog' AND severity IN ('warn','error') AND ts_ms >= ?1 AND ts_ms < ?2 ORDER BY ts_ms LIMIT 500")
            .map_err(|e| e.to_string())?;
        let rows = st
            .query_map(rusqlite::params![from, to], |r| Ok((r.get::<_, f64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))
            .map_err(|e| e.to_string())?;
        for r in rows {
            let (ts, sev, msg) = r.map_err(|e| e.to_string())?;
            faults.push(json!({ "t_ms": ts, "severity": sev, "words": msg }));
        }
    }
    Ok(json!({
        "window": grid_word(w), "now_ms": grid.now_ms, "from_ms": grid.from_ms, "bin_ms": grid.bin_ms, "bins": grid.starts(),
        "verdict": verdict, "verdict_changes": changes,
        "signatures": sigs.into_iter().map(|(who, m)| json!({ "who": who, "outcomes": m })).collect::<Vec<_>>(),
        "proofs": proofs,
        "loops": loops.into_iter().map(|(n, (runs, errs))| json!({ "loop": n, "order": crate::mcp::feed::order_of(&n), "runs": runs, "with_errors": errs })).collect::<Vec<_>>(),
        "faults": faults,
    }))
}

/// The health view keeps seven days of detail; a 30d ask answers 7d.
fn grid_word(w: Window) -> &'static str {
    if w == Window::D30 {
        Window::D7.word()
    } else {
        w.word()
    }
}

/// Damage control's fixes in the window, from the feed.
fn fixes(from_ms: f64, to_ms: f64) -> Value {
    let lines = crate::mcp::feed::mcp_feed_lines(Some(from_ms), Some(to_ms), None, Some("ORDER Damage control".into()), Some(500), None, None);
    let lines: Vec<Value> = lines.get("lines").and_then(|l| l.as_array()).cloned().unwrap_or_default();
    Value::Array(
        lines
            .iter()
            .map(|l| json!({ "t_ms": l.get("t_ms"), "words": l.get("words"), "line_id": l.get("id") }))
            .collect(),
    )
}

// ── The cache and the commands ───────────────────────────────────────────────

static CACHE: LazyLock<Mutex<HashMap<String, (i64, Value)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Answer `key` from this minute's cache, or compute it off the async
/// threads (SQLite and snapshot walks block).
async fn cached<F>(key: String, f: F) -> Result<Value, String>
where
    F: FnOnce(f64) -> Result<Value, String> + Send + 'static,
{
    let now = now_millis();
    let minute = (now as i64).div_euclid(MINUTE_MS);
    if let Ok(c) = CACHE.lock() {
        if let Some((m, v)) = c.get(&key) {
            if *m == minute {
                return Ok(v.clone());
            }
        }
    }
    let v = tokio::task::spawn_blocking(move || f(now)).await.map_err(|e| e.to_string())??;
    if let Ok(mut c) = CACHE.lock() {
        c.retain(|_, (m, _)| *m == minute);
        c.insert(key, (minute, v.clone()));
    }
    Ok(v)
}

fn with_db<T>(f: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let conn = crate::mcp::telemetry::read_conn()?;
    f(&conn)
}

/// `viz_day({window?, scope?})` → net ore and α, stepped per bin, the
/// window's totals, and its markers (By us, On us, Hulls, You).
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_day(window: Option<String>, scope: Option<String>) -> Result<Value, String> {
    let (w, sc) = (Window::parse(window.as_deref())?, Scope::parse(scope.as_deref())?);
    cached(format!("day|{}|{}", w.word(), sc.key()), move |now| {
        let ctx = Ctx::live(now);
        with_db(|c| day_with(c, &ctx, w, &sc, true))
    })
    .await
}

/// `viz_flow({window?, scope?})` → the lifecycle's stages, edges, stores,
/// the leak and power at now.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_flow(window: Option<String>, scope: Option<String>) -> Result<Value, String> {
    let (w, sc) = (Window::parse(window.as_deref())?, Scope::parse(scope.as_deref())?);
    cached(format!("flow|{}|{}", w.word(), sc.key()), move |now| {
        let ctx = Ctx::live(now);
        with_db(|c| flow(c, &ctx, w, &sc))
    })
    .await
}

/// `viz_pulse({window?, scope?})` → proofs by task per bin on the five-step
/// ramp, refusals, and the next 8 hours of forecast waves.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_pulse(window: Option<String>, scope: Option<String>) -> Result<Value, String> {
    let (w, sc) = (Window::parse(window.as_deref())?, Scope::parse(scope.as_deref())?);
    let key = format!("pulse|{}|{}", w.word(), sc.key());
    let now = now_millis();
    let owners: Vec<String> = match &sc {
        Scope::Galaxy | Scope::Guild(_) => Vec::new(),
        _ => Ctx::live(now).team.into_iter().collect(),
    };
    let fc = if owners.is_empty() { Vec::new() } else { pulse_forecast(owners, now).await };
    cached(key, move |now| {
        let ctx = Ctx::live(now);
        with_db(|c| pulse(c, &ctx, w, &sc, &fc))
    })
    .await
}

/// `viz_wall({window?, scope?, group_by?})` → one cell per player in scope
/// (`group_by`: `behaviour` or `substation`). The wall is now; `window` is
/// accepted for the kit's one signature. A station filter reads power from the
/// latest snapshot and omits combat readiness.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_wall(window: Option<String>, scope: Option<String>, group_by: Option<String>, station: Option<String>, power_only: Option<bool>) -> Result<Value, String> {
    let _ = Window::parse(window.as_deref())?;
    let sc = Scope::parse(scope.as_deref())?;
    let gb = group_by.unwrap_or_else(|| "behaviour".into());
    if let Some(id) = station {
        use crate::mcp::types::{ObjectId, ObjectKind};
        if !ObjectId::parse(&id).is_ok_and(|o| o.kind == ObjectKind::Substation) {
            return Err("Expected a substation ID".into());
        }
        // A contribution receipt can be reopened within the cached wall's minute.
        return tokio::task::spawn_blocking(move || {
            wall(&Ctx::live(now_millis()), &sc, &gb, Some(&id), true)
        }).await.map_err(|e| e.to_string())?;
    }
    if power_only == Some(true) {
        return tokio::task::spawn_blocking(move || wall(&Ctx::live(now_millis()), &sc, &gb, None, true))
            .await.map_err(|e| e.to_string())?;
    }
    cached(format!("wall|{}|{gb}", sc.key()), move |now| {
        let ctx = Ctx::live(now);
        wall(&ctx, &sc, &gb, None, false)
    })
    .await
}

/// Name the time window a timeline was read over and where its frames came
/// from. The word goes in `window_word`: a timeline's own `window` is its
/// shield-open spans, and writing the word there erased them.
pub(crate) fn stamp_timeline(mut v: Value, window_word: &str, source: &str) -> Value {
    v["window_word"] = json!(window_word);
    v["source"] = json!(source);
    v
}

/// `viz_timeline({window?, scope?, planet?})` → one raid's lanes. Without a
/// planet: the scope's newest raid in the window.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_timeline(window: Option<String>, scope: Option<String>, planet: Option<String>) -> Result<Value, String> {
    let w = Window::parse(window.as_deref())?;
    let sc = Scope::parse(scope.as_deref())?;
    let planet = match planet.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        Some(p) => Some(crate::mcp::types::PlanetId::parse(p).map_err(|_| format!("'{p}' is not a planet id"))?.to_string()),
        None => None,
    };
    let key = format!("timeline|{}|{}|{}", w.word(), sc.key(), planet.clone().unwrap_or_default());
    let local = cached(key, move |now| {
        let ctx = Ctx::live(now);
        let from = now - w.span_ms() as f64;
        with_db(|c| {
            let Some(p) = planet.clone().or(latest_raid_planet(c, &ctx, &sc, from, now)?) else {
                return Ok(json!({ "planet": Value::Null, "scope": sc.key(), "window": [], "window_word": w.word(), "frames": 0 }));
            };
            let frames = planet_frames(c, &p, from, now)?;
            Ok(name_timeline(stamp_timeline(timeline(&frames, &ctx, &sc, &p, now), w.word(), "record")))
        })
    })
    .await?;
    if local["frames"].as_u64().unwrap_or(0) > 0 || local["planet"].is_null() {
        return Ok(local);
    }
    // The record heard nothing at that planet: ask the indexer's log.
    let p = local["planet"].as_str().unwrap_or_default().to_string();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    let now = now_millis();
    let from = now - w.span_ms() as f64;
    let mut frames = Vec::new();
    for page in 1..=5u32 {
        let Ok(pg) = client.guild.planet_activity_by_planet(&p, page).await else { break };
        let more = pg.has_more;
        let mut older = false;
        for item in pg.items {
            let ts = item.get("time").and_then(|v| v.as_str()).and_then(crate::mcp::raid_view::parse_guild_time).unwrap_or(0.0);
            if ts < from {
                older = true;
                continue;
            }
            let detail = match item.get("detail") {
                Some(Value::String(s)) => serde_json::from_str(s).unwrap_or(Value::Null),
                Some(o) => o.clone(),
                None => Value::Null,
            };
            let category = item.get("category").and_then(|v| v.as_str()).unwrap_or("").to_string();
            frames.push(Frame { ts_ms: ts, category, subject: format!("structs.planet.{p}"), detail });
        }
        if !more || older {
            break;
        }
    }
    frames.sort_by(|a, b| a.ts_ms.total_cmp(&b.ts_ms));
    let sc = Scope::parse(scope.as_deref())?;
    let v = tokio::task::spawn_blocking(move || {
        let ctx = Ctx::live(now);
        name_timeline(stamp_timeline(timeline(&frames, &ctx, &sc, &p, now), w.word(), "indexer"))
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(v)
}

/// `viz_record({window?, scope?})` → raids by outcome each way, ore, hulls,
/// the marker lanes, and stored ore per holder.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_record(window: Option<String>, scope: Option<String>) -> Result<Value, String> {
    let (w, sc) = (Window::parse(window.as_deref())?, Scope::parse(scope.as_deref())?);
    cached(format!("record|{}|{}", w.word(), sc.key()), move |now| {
        let ctx = Ctx::live(now);
        with_db(|c| record(c, &ctx, w, &sc, true))
    })
    .await
}

/// `viz_health({window?, scope?})` → the machine's day: verdict lane,
/// signatures by Order and outcome, proofs, loop runs, faults, fixes. The
/// machine is this app's, so scope is accepted and does not filter.
#[tauri::command(rename_all = "snake_case")]
pub async fn viz_health(window: Option<String>, scope: Option<String>) -> Result<Value, String> {
    let w = Window::parse(window.as_deref())?;
    let _ = Scope::parse(scope.as_deref())?;
    cached(format!("health|{}", w.word()), move |now| {
        let ctx = Ctx::live(now);
        let mut v = with_db(|c| health(c, &ctx, w))?;
        let from = v["from_ms"].as_f64().unwrap_or(now);
        v["fixes"] = fixes(from, now);
        Ok(v)
    })
    .await
}

#[cfg(test)]
mod tests;
