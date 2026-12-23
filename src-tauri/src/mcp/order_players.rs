//! Which players sit an Order out.
//!
//! An Order's switch covers everyone. This is the finer half: per player, the
//! Orders switched off for them, so a group can be held, or raid alone, while
//! the rest carry on. It only ever takes away: a player whose behaviour does
//! not raid still does not raid with Raid on.
//!
//! Every automatic loop asks [`off`] where it picks its players, and the
//! signing paths ask again through `order_book::refusal_why` (which calls
//! [`off_why`]), so a write queued a moment before the switch is refused too.
//! A raid's retreat home is never stopped (`order_book::order_of_context`).

use crate::mcp::feed::{self, Actor, FeedLine, Inverse};
use crate::mcp::order_book;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::{LazyLock, Mutex, RwLock};

/// The Orders that act for one player at a time, so can be off for one. The
/// others (Infuse, Replicate, the Cluster and System Orders) act once for the
/// whole account.
pub const PER_PLAYER: &[&str] = &["harvest", "build", "sweep", "defend", "response", "raid", "patrol", "rebuild_losses"];

/// What holding a player switches off: everything that is not defence.
pub const HOLD_SET: &[&str] = &["harvest", "build", "sweep", "raid", "patrol"];

/// The named sets, as the Orders each leaves on. The names are the doctrine's
/// own presets (`tools::doctrine::PRESETS`); here they choose Orders only.
pub const SETS: &[(&str, &[&str])] = &[
    ("economy", &["harvest", "build", "sweep", "defend", "rebuild_losses"]),
    ("turtle", &["harvest", "build", "defend", "response", "rebuild_losses"]),
    ("warfighter", &["harvest", "build", "sweep", "defend", "response", "raid", "patrol", "rebuild_losses"]),
];

type Mask = u16;

fn bit(order: &str) -> Mask {
    PER_PLAYER.iter().position(|o| *o == order).map(|i| 1 << i).unwrap_or(0)
}

fn mask(orders: &[&str]) -> Mask {
    orders.iter().fold(0, |m, o| m | bit(o))
}

fn names(m: Mask) -> Vec<&'static str> {
    PER_PLAYER.iter().enumerate().filter(|(i, _)| m & (1 << i) != 0).map(|(_, o)| *o).collect()
}

const EVERY: Mask = (1 << 8) - 1;

/// One player's hold: what it switched off that was on before, so a release
/// gives back exactly that.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Held {
    added: Mask,
    at_ms: f64,
}

/// The whole state: a player absent from `off` has every Order.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct State {
    off: HashMap<String, Mask>,
    held: HashMap<String, Held>,
}

/// On disk the Orders go by id, so reordering [`PER_PLAYER`] cannot change
/// what a saved file means.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct File {
    off: BTreeMap<String, Vec<String>>,
    held: BTreeMap<String, FileHeld>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct FileHeld {
    added: Vec<String>,
    at_ms: f64,
}

impl State {
    fn from_file(f: File) -> State {
        let m = |v: &[String]| v.iter().fold(0, |m, o| m | bit(o));
        State {
            off: f.off.iter().map(|(p, v)| (p.clone(), m(v))).filter(|(_, m)| *m != 0).collect(),
            held: f.held.iter().map(|(p, h)| (p.clone(), Held { added: m(&h.added), at_ms: h.at_ms })).collect(),
        }
    }

    fn to_file(&self) -> File {
        let v = |m: Mask| names(m).into_iter().map(String::from).collect::<Vec<_>>();
        File {
            off: self.off.iter().map(|(p, m)| (p.clone(), v(*m))).collect(),
            held: self.held.iter().map(|(p, h)| (p.clone(), FileHeld { added: v(h.added), at_ms: h.at_ms })).collect(),
        }
    }

    fn of(&self, player: &str) -> Mask {
        self.off.get(player).copied().unwrap_or(0)
    }

    fn put(&mut self, player: &str, m: Mask) {
        if m == 0 {
            self.off.remove(player);
        } else {
            self.off.insert(player.to_string(), m);
        }
    }

    /// Switch `orders` on for `players`. A player given back part of what a
    /// hold took is no longer held.
    fn on(&mut self, players: &[String], orders: Mask) {
        for p in players {
            let now = self.of(p) & !orders;
            self.put(p, now);
            if now & mask(HOLD_SET) != mask(HOLD_SET) {
                self.held.remove(p);
            }
        }
    }

    fn off(&mut self, players: &[String], orders: Mask) {
        for p in players {
            self.put(p, self.of(p) | orders);
        }
    }

    /// Hold `players`. One already held keeps its first hold, so releasing
    /// never gives back an Order that was off before it.
    fn hold(&mut self, players: &[String], at_ms: f64) {
        for p in players {
            if self.held.contains_key(p) {
                continue;
            }
            let was = self.of(p);
            self.held.insert(p.clone(), Held { added: mask(HOLD_SET) & !was, at_ms });
            self.put(p, was | mask(HOLD_SET));
        }
    }

    /// `orders` were held for the whole account and are about to run for some:
    /// everyone else stays held out of them, each remembering what was off.
    fn keep_held(&mut self, players: &[String], orders: Mask, at_ms: f64) {
        for p in players {
            let was = self.of(p);
            self.held.entry(p.clone()).or_insert(Held { added: 0, at_ms }).added |= orders & !was;
            self.put(p, was | orders);
        }
    }

    fn release(&mut self, players: &[String]) {
        for p in players {
            if let Some(h) = self.held.remove(p) {
                self.put(p, self.of(p) & !h.added);
            }
        }
    }
}

const FILE: &str = "order_players.json";

static STATE: LazyLock<RwLock<State>> = LazyLock::new(|| {
    RwLock::new(if cfg!(test) { State::default() } else { State::from_file(crate::mcp::config_store::load_config::<File>(FILE)) })
});

fn read() -> std::sync::RwLockReadGuard<'static, State> {
    STATE.read().unwrap_or_else(|e| e.into_inner())
}

fn write() -> std::sync::RwLockWriteGuard<'static, State> {
    STATE.write().unwrap_or_else(|e| e.into_inner())
}

/// Is this Order off for this player? The question every loop asks where it
/// picks its players. Says nothing about the Order's own switch.
pub fn off(order: &str, player: &str) -> bool {
    read().of(player) & bit(order) != 0
}

/// Every Order off for this player.
pub fn off_list(player: &str) -> Vec<&'static str> {
    names(read().of(player))
}

/// Who a transaction context acts for: the player it names, or the owner of
/// the struct or fleet whose proof it completes.
fn player_of_context(context: &str) -> Option<String> {
    let subject = context.split(':').nth(1).map(str::trim).filter(|s| !s.is_empty())?;
    if subject == "primary" {
        return crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone());
    }
    match subject.split_once('-') {
        Some(("1", _)) => Some(subject.to_string()),
        // A fleet shares its owner's index (fleet 9-N is player 1-N's).
        Some(("9", n)) => Some(format!("1-{n}")),
        Some(("5", _)) => crate::mcp::perception::with_snapshot(|s| s.struct_row(subject).map(|r| r.owner.clone())).flatten(),
        _ => None,
    }
}

fn is_command_ship(struct_id: &str) -> bool {
    let Some(type_id) = crate::mcp::perception::with_snapshot(|s| s.struct_row(struct_id).map(|r| r.type_id.clone())).flatten() else { return false };
    crate::game_state::GAME_STATE.read().ok().and_then(|g| g.struct_types.get(&type_id).map(|t| t.name.eq_ignore_ascii_case("Command Ship"))).unwrap_or(false)
}

/// The Order a context counts under for one player. A Command Ship's build
/// proof finishes what Rebuild losses began, so it goes with that Order: a
/// held player still gets its Command Ship back.
fn order_for_player(context: &str) -> Option<&'static str> {
    let id = order_book::order_of_context(context)?.id;
    if id == "build" {
        if let Some(s) = context.strip_prefix("pow_complete:").and_then(|r| r.split(':').next()) {
            if is_command_ship(s) {
                return Some("rebuild_losses");
            }
        }
    }
    Some(id)
}

/// The mark a refusal here carries (`order_book::is_hold_refusal`).
pub const OFF_MARK: &str = " off for ";

/// Why a write under `context` belongs to an Order its player sits out
/// (`Order Raid off for 1-9`), if it does.
pub fn off_why(context: &str) -> Option<String> {
    // Nobody sits anything out: the usual case, and the cheap one.
    if read().off.is_empty() {
        return None;
    }
    let order = order_for_player(context)?;
    let player = player_of_context(context)?;
    off(order, &player).then(|| format!("Order {}{OFF_MARK}{player}", order_book::def(order).map(|d| d.name).unwrap_or(order)))
}

// ── Changing it ──────────────────────────────────────────────────────────────

/// Our replicants and you.
fn everyone() -> Vec<String> {
    crate::mcp::virtual_players::collect_targets(true).into_iter().map(|(p, _, _)| p.as_str().to_string()).collect()
}

/// What to change, for whom.
#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    /// Switch these Orders on or off.
    Switch { orders: Vec<String>, on: bool },
    /// Leave exactly this set on ([`SETS`]).
    Set(String),
    Hold,
    Release,
}

impl Change {
    /// `{orders: […], on}` · `{set: "economy"}` · `{hold: true|false}`.
    pub fn parse(v: &Value) -> Result<Change, String> {
        if let Some(h) = v.get("hold").and_then(|x| x.as_bool()) {
            return Ok(if h { Change::Hold } else { Change::Release });
        }
        if let Some(s) = v.get("set").and_then(|x| x.as_str()) {
            return SETS.iter().find(|(n, _)| *n == s).map(|(n, _)| Change::Set(n.to_string())).ok_or_else(|| format!("no set of Orders '{s}'"));
        }
        let on = v.get("on").and_then(|x| x.as_bool()).ok_or("say `on`, `set` or `hold`")?;
        let mut orders = Vec::new();
        for o in v.get("orders").and_then(|x| x.as_array()).into_iter().flatten().filter_map(|x| x.as_str()) {
            let d = order_book::by_name(o).ok_or_else(|| format!("no Order '{o}'"))?;
            if bit(d.id) == 0 {
                return Err(format!("{} acts for the whole account, not one player", d.name));
            }
            orders.push(d.id.to_string());
        }
        if orders.is_empty() {
            return Err("no Orders named".into());
        }
        Ok(Change::Switch { orders, on })
    }
}

/// `next` after `change` for `players`, and the Orders whose own switch must
/// go on for it. Switching an Order on for a group while it is off for
/// everyone switches it on and leaves everyone else out, so a group's press
/// never starts it for the rest. Releasing a group from a hold on everyone
/// gives them those Orders back, less any that was off for them already, and
/// leaves the rest held. Pure.
fn plan(now: &State, change: &Change, players: &[String], all: &[String], is_on: impl Fn(&str) -> bool, is_held: impl Fn(&str) -> bool, at_ms: f64) -> (State, Vec<&'static str>) {
    let mut next = now.clone();
    let mut wake: Vec<&'static str> = Vec::new();
    let mut turn_on = |next: &mut State, orders: Mask| {
        for o in names(orders) {
            if !is_on(o) {
                let theirs: HashSet<&String> = players.iter().collect();
                let rest: Vec<String> = all.iter().filter(|p| !theirs.contains(p)).cloned().collect();
                next.off(&rest, bit(o));
                wake.push(o);
            }
        }
        next.on(players, orders);
    };
    match change {
        Change::Switch { orders, on } => {
            let m = orders.iter().fold(0, |m, o| m | bit(o));
            if *on {
                turn_on(&mut next, m);
            } else {
                next.off(players, m);
            }
        }
        Change::Set(name) => {
            let keep = SETS.iter().find(|(n, _)| n == name).map(|(_, v)| mask(v)).unwrap_or(EVERY);
            turn_on(&mut next, keep);
            next.off(players, EVERY & !keep);
            for p in players {
                next.held.remove(p);
            }
        }
        Change::Hold => next.hold(players, at_ms),
        Change::Release => {
            next.release(players);
            let held: Vec<&'static str> = HOLD_SET.iter().copied().filter(|o| is_held(o)).collect();
            if !held.is_empty() {
                let theirs: HashSet<&String> = players.iter().collect();
                let rest: Vec<String> = all.iter().filter(|p| !theirs.contains(p)).cloned().collect();
                next.keep_held(&rest, mask(&held), at_ms);
                wake = held;
            }
        }
    }
    (next, wake)
}

/// The words of a change, as its log line opens. Pure.
fn words(change: &Change, n: usize) -> String {
    let who = format!("{n} {}", if n == 1 { "player" } else { "players" });
    let named = |v: &[String]| v.iter().map(|o| order_book::def(o).map(|d| d.name).unwrap_or(o)).collect::<Vec<_>>().join(", ");
    match change {
        Change::Switch { orders, on } => format!("switched {} {} for {who}", named(orders), if *on { "on" } else { "off" }),
        Change::Set(s) => {
            let mut c = s.chars();
            let s = c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default();
            format!("set {who} to {s}")
        }
        Change::Hold => format!("held {who}"),
        Change::Release => format!("released {who}"),
    }
}

/// What one change replaced: put back whole by [`undo`].
struct Undo {
    id: u64,
    players: Vec<(String, Mask, Option<Held>)>,
    woke: Vec<&'static str>,
}

const UNDO_KEPT: usize = 20;
static UNDO: LazyLock<Mutex<(u64, VecDeque<Undo>)>> = LazyLock::new(|| Mutex::new((0, VecDeque::new())));

/// Changes are one at a time: each reads the state it replaces.
static CHANGING: Mutex<()> = Mutex::new(());

/// Put `next` in force: saved, then every queued write it stops is dropped.
fn commit(next: State) -> usize {
    if !cfg!(test) {
        crate::mcp::config_store::save_config(FILE, &next.to_file());
    }
    *write() = next;
    crate::mcp::schedule::mark_dirty();
    crate::mcp::tx_gate::drop_queued_named(|c| off_why(c).is_some()).len()
}

/// Make `change` for `players` (exact ids of ours). Returns `{changed,
/// dropped_writes, woke, undo}`.
pub fn change(change: &Change, players: &[String], by: Actor) -> Result<Value, String> {
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    let all = everyone();
    let ours: HashSet<&String> = all.iter().collect();
    if let Some(p) = players.iter().find(|p| !ours.contains(p)) {
        return Err(format!("{p} isn't one of your players"));
    }
    change_among(change, players, &all, by)
}

fn change_among(change: &Change, players: &[String], all: &[String], by: Actor) -> Result<Value, String> {
    if players.is_empty() {
        return Err("no players named".into());
    }
    let now = read().clone();
    let on = |o: &str| order_book::switch_on(o) && !order_book::is_held(o);
    let (next, wake) = plan(&now, change, players, all, on, order_book::is_held, crate::hasher::types::now_millis());
    if wake.contains(&"patrol") && order_book::patrol_stash().map(|s| s.is_empty()).unwrap_or(true) {
        // Patrol's switch is its list of guilds: with none there is nothing
        // to switch on. A set simply goes without it.
        if matches!(change, Change::Switch { .. }) {
            return Err("Patrol has no guilds to hunt".into());
        }
    }
    let touched: Vec<(String, Mask, Option<Held>)> = all
        .iter()
        .filter(|p| now.of(p) != next.of(p) || now.held.get(*p) != next.held.get(*p))
        .map(|p| (p.clone(), now.of(p), now.held.get(p).copied()))
        .collect();
    if touched.is_empty() && wake.is_empty() {
        return Ok(json!({ "changed": 0, "dropped_writes": 0, "woke": [], "undo": null }));
    }
    // The players first: an Order must never wake for somebody left out of it.
    let dropped = commit(next);
    order_book::wake(&wake, by);
    let id = {
        let mut u = UNDO.lock().unwrap_or_else(|e| e.into_inner());
        u.0 += 1;
        let id = u.0;
        u.1.push_back(Undo { id, players: touched.clone(), woke: wake.clone() });
        while u.1.len() > UNDO_KEPT {
            u.1.pop_front();
        }
        id
    };
    let said = words(change, players.len());
    let mut line = FeedLine::new(by, said.clone());
    line.inverse = Some(Inverse { label: "Undo".into(), act: "order_players_undo".into(), args: json!({ "id": id }), charge: None, until_block: None });
    if !cfg!(test) {
        feed::push(line);
    }
    crate::mcp::telemetry::tlog("orders", crate::mcp::telemetry::Sev::Notice, format!("{} {said}; {dropped} queued write(s) dropped", by.as_str()));
    order_book::notify("players");
    Ok(json!({ "changed": touched.len(), "dropped_writes": dropped, "woke": wake, "undo": id, "words": said }))
}

/// Put back what change `id` replaced, for the players it touched.
pub fn undo(id: u64, by: Actor) -> Result<Value, String> {
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    let u = {
        let mut all = UNDO.lock().unwrap_or_else(|e| e.into_inner());
        let at = all.1.iter().position(|u| u.id == id).ok_or("that change can't be undone any more")?;
        all.1.remove(at).expect("position is in range")
    };
    let mut next = read().clone();
    for (p, m, h) in &u.players {
        next.put(p, *m);
        match h {
            Some(h) => next.held.insert(p.clone(), *h),
            None => next.held.remove(p),
        };
    }
    // What the change woke goes back to sleep first.
    order_book::sleep(&u.woke, by);
    let dropped = commit(next);
    if !cfg!(test) {
        feed::push(FeedLine::new(by, format!("undid a change to Orders for {} players", u.players.len())));
    }
    order_book::notify("players");
    Ok(json!({ "changed": u.players.len(), "dropped_writes": dropped }))
}

/// `{per_player, hold_set, sets, off: {order: [player]}, held: {player:
/// at_ms}}`: who sits out what.
pub fn status() -> Value {
    let s = read();
    let mut off: BTreeMap<&str, Vec<&String>> = BTreeMap::new();
    for (p, m) in &s.off {
        for o in names(*m) {
            off.entry(o).or_default().push(p);
        }
    }
    off.values_mut().for_each(|v| v.sort());
    let held: BTreeMap<&String, f64> = s.held.iter().map(|(p, h)| (p, h.at_ms)).collect();
    json!({
        "per_player": PER_PLAYER,
        "hold_set": HOLD_SET,
        "sets": SETS.iter().map(|(n, v)| json!({ "id": n, "orders": v })).collect::<Vec<_>>(),
        "off": off,
        "held": held,
    })
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command(async, rename_all = "snake_case")]
pub fn mcp_order_players() -> Value {
    status()
}

/// `change`: `{orders: […], on}` · `{set}` · `{hold}`.
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_order_players_set(window: tauri::WebviewWindow, players: Vec<String>, change: Value) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    set_from(players, change).await
}

pub async fn set_from(players: Vec<String>, what: Value) -> Result<Value, String> {
    let c = Change::parse(&what)?;
    let by = feed::acting_actor();
    tokio::task::spawn_blocking(move || change(&c, &players, by)).await.map_err(|e| e.to_string())?
}

#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_order_players_undo(window: tauri::WebviewWindow, id: u64) -> Result<Value, String> {
    crate::mcp::tools::board_pages::require_trusted(&window)?;
    undo_from(id).await
}

pub async fn undo_from(id: u64) -> Result<Value, String> {
    let by = feed::acting_actor();
    tokio::task::spawn_blocking(move || undo(id, by)).await.map_err(|e| e.to_string())?
}

/// Tests: put `orders` off for `player`, or clear them.
#[cfg(test)]
pub(crate) fn test_off(player: &str, orders: &[&str]) {
    write().put(player, mask(orders));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }
    fn sw(orders: &[&str], on: bool) -> Change {
        Change::Switch { orders: ids(orders), on }
    }

    #[test]
    fn a_release_gives_back_only_what_its_hold_took() {
        let mut s = State::default();
        s.off(&ids(&["1-2"]), mask(&["raid"]));
        s.hold(&ids(&["1-2", "1-3"]), 1.0);
        // Defence stays on for both.
        for p in ["1-2", "1-3"] {
            assert_eq!(names(s.of(p)), HOLD_SET, "{p}");
        }
        // A second hold must not forget what the first one found.
        s.hold(&ids(&["1-2"]), 2.0);
        s.release(&ids(&["1-2", "1-3", "1-4"]));
        assert_eq!(names(s.of("1-2")), ["raid"], "raid was off before the hold");
        assert_eq!(s.of("1-3"), 0);
        assert!(s.held.is_empty());
    }

    #[test]
    fn giving_a_held_player_one_order_ends_its_hold() {
        let mut s = State::default();
        s.hold(&ids(&["1-2"]), 1.0);
        s.on(&ids(&["1-2"]), bit("raid"));
        assert!(s.held.is_empty());
        assert!(s.of("1-2") & bit("harvest") != 0, "the rest stay off");
        s.hold(&ids(&["1-2"]), 1.0);
        s.off(&ids(&["1-2"]), bit("defend"));
        assert_eq!(s.held.len(), 1, "taking more away keeps the hold");
    }

    #[test]
    fn an_order_off_for_everyone_wakes_for_the_group_alone() {
        let all = ids(&["1-1", "1-2", "1-3"]);
        let (s, wake) = plan(&State::default(), &sw(&["raid"], true), &ids(&["1-2"]), &all, |o| o != "raid", |_| false, 0.0);
        assert_eq!(wake, ["raid"]);
        assert_eq!((s.of("1-1"), s.of("1-2"), s.of("1-3")), (bit("raid"), 0, bit("raid")));
        // Already on: nobody else is touched.
        let (s, wake) = plan(&State::default(), &sw(&["raid"], true), &ids(&["1-2"]), &all, |_| true, |_| false, 0.0);
        assert!(wake.is_empty() && s == State::default());
    }

    #[test]
    fn a_group_let_go_of_a_hold_on_everyone_leaves_the_rest_held() {
        let all = ids(&["1-1", "1-2", "1-3"]);
        let held = |o: &str| ["harvest", "raid"].contains(&o);
        let mut now = State::default();
        now.off(&ids(&["1-2", "1-3"]), bit("raid"));
        let (s, wake) = plan(&now, &Change::Release, &ids(&["1-1", "1-2"]), &all, |o| !held(o), held, 5.0);
        assert_eq!(wake, ["harvest", "raid"]);
        assert_eq!(s.of("1-1"), 0);
        assert_eq!(s.of("1-2"), bit("raid"), "raid was off for it before the hold");
        assert_eq!(names(s.of("1-3")), ["harvest", "raid"]);
        assert!(s.held.contains_key("1-3") && s.held.len() == 1);
        // Letting the last one go later gives it what it had, and touches nobody.
        let (s, wake) = plan(&s, &Change::Release, &ids(&["1-3"]), &all, |_| true, |_| false, 6.0);
        assert!(wake.is_empty() && s == now);
    }

    #[test]
    fn a_set_leaves_exactly_its_orders_on() {
        let all = ids(&["1-1", "1-2"]);
        let mut now = State::default();
        now.hold(&ids(&["1-1"]), 0.0);
        let (s, _) = plan(&now, &Change::Set("turtle".into()), &all, &all, |_| true, |_| false, 0.0);
        for p in &all {
            assert_eq!(names(s.of(p)), ["sweep", "raid", "patrol"]);
        }
        assert!(s.held.is_empty());
        // Every named set names real Orders, and no two are the same.
        for (n, v) in SETS {
            assert_eq!(mask(v).count_ones() as usize, v.len(), "{n}");
            assert!(crate::mcp::tools::doctrine::PRESETS.contains(n), "{n} is a doctrine preset");
        }
    }

    #[test]
    fn the_file_keeps_orders_by_id_and_drops_what_it_does_not_know() {
        let mut s = State::default();
        s.hold(&ids(&["1-2"]), 5.0);
        let text = serde_json::to_string(&s.to_file()).unwrap();
        assert!(text.contains("\"harvest\""), "{text}");
        assert_eq!(State::from_file(serde_json::from_str(&text).unwrap()), s);
        let odd: File = serde_json::from_str(r#"{"off":{"1-9":["raid","no_such"],"1-8":["no_such"]}}"#).unwrap();
        let s = State::from_file(odd);
        assert_eq!(names(s.of("1-9")), ["raid"]);
        assert!(!s.off.contains_key("1-8"));
        for o in PER_PLAYER {
            assert!(order_book::def(o).is_some(), "{o}");
        }
        assert!(EVERY.count_ones() as usize == PER_PLAYER.len());
    }

    #[test]
    fn a_change_reads_from_the_window_and_refuses_what_it_cannot_do() {
        assert_eq!(Change::parse(&json!({ "hold": true })), Ok(Change::Hold));
        assert_eq!(Change::parse(&json!({ "hold": false })), Ok(Change::Release));
        assert_eq!(Change::parse(&json!({ "set": "economy" })), Ok(Change::Set("economy".into())));
        assert_eq!(Change::parse(&json!({ "orders": ["Rebuild losses"], "on": false })), Ok(sw(&["rebuild_losses"], false)));
        assert!(Change::parse(&json!({ "orders": ["infuse"], "on": true })).unwrap_err().contains("whole account"));
        assert!(Change::parse(&json!({ "orders": [], "on": true })).is_err());
        assert!(Change::parse(&json!({ "set": "balanced" })).is_err());
        assert_eq!(words(&sw(&["raid", "patrol"], false), 1), "switched Raid, Patrol off for 1 player");
        assert_eq!(words(&Change::Set("economy".into()), 24), "set 24 players to Economy");
    }

    #[test]
    fn a_write_for_a_player_sitting_out_is_refused_and_the_way_home_is_not() {
        let _l = order_book::test_lock();
        test_off("1-7001", &["raid", "harvest", "build"]);
        let shot = json!({ "operatingStructId": "5-1", "targetStructId": "5-2" });
        let say = |c: &str| order_book::write_refusal(c, "/structs.structs.MsgStructAttack", &shot);
        let w = say("auto_raid_siege:1-7001").expect("off for 1-7001");
        assert_eq!(w, "Attack 5-2 not sent · Order Raid off for 1-7001");
        assert!(crate::mcp::tx_retry::was_skipped(&w), "our own deferral: no back-off");
        assert!(say("auto_raid_abort:1-7001").is_none(), "the retreat is never stopped");
        assert!(say("auto_raid_siege:1-70").is_none(), "ids match whole");
        assert!(say("auto_raid_siege:1-70010").is_none(), "ids match whole");
        assert!(say("auto_response:1-7001").is_none(), "another Order");
        assert!(say("board:1-7001").is_none(), "your own acts are yours");
        // A raid's proof names the fleet, which shares its owner's index.
        assert!(say("pow_complete:9-7001:raid").is_some());
        assert!(say("pow_complete:9-7002:raid").is_none());
        test_off("1-7001", &[]);
        assert!(say("auto_raid_siege:1-7001").is_none());
    }

    #[test]
    fn a_change_can_be_undone_once() {
        let _l = order_book::test_lock();
        let all = ids(&["1-7101", "1-7102"]);
        test_off("1-7101", &["sweep"]);
        let r = change_among(&Change::Hold, &all, &all, Actor::You).unwrap();
        assert_eq!(r["changed"], 2);
        assert!(off("harvest", "1-7101") && off("harvest", "1-7102") && !off("defend", "1-7101"));
        let id = r["undo"].as_u64().unwrap();
        undo(id, Actor::You).unwrap();
        assert_eq!(off_list("1-7101"), ["sweep"]);
        assert!(off_list("1-7102").is_empty());
        assert!(undo(id, Actor::You).is_err());
        assert!(change(&Change::Hold, &ids(&["1-999999"]), Actor::You).unwrap_err().contains("isn't one of your players"));
        test_off("1-7101", &[]);
    }

    /// Each loop picks its players past this list. Read from the source,
    /// because a loop that forgot would act for a held player in silence.
    #[test]
    fn every_loop_asks_who_sits_it_out() {
        for (file, src, order) in [
            ("auto_harvest", include_str!("auto_harvest.rs"), "harvest"),
            ("auto_build", include_str!("auto_build.rs"), "build"),
            ("auto_build", include_str!("auto_build.rs"), "rebuild_losses"),
            ("auto_defend", include_str!("auto_defend.rs"), "defend"),
            ("auto_sweep", include_str!("auto_sweep.rs"), "sweep"),
            ("auto_response", include_str!("auto_response.rs"), "response"),
            ("auto_raid", include_str!("auto_raid.rs"), "raid"),
            ("auto_raid", include_str!("auto_raid.rs"), "patrol"),
        ] {
            let body = src.split("#[cfg(test)]\nmod tests").next().unwrap();
            assert!(body.contains(&format!("order_players::off(\"{order}\"")), "{file} never asks who sits {order} out");
        }
        assert!(PER_PLAYER.len() == 8, "a new per-player Order needs its loop listed here");
    }
}
