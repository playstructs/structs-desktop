//! Today's mining and refining steps of one player, in words.
//!
//! One mine and one refine step a player a UTC day (chain v0.24): a rig is on
//! only while its step is open, and a missed day loses the run. Every tool that
//! describes a player says so from here, in the same words.

use std::collections::HashMap;

use crate::mcp::auto_harvest::{self, Man};
use crate::mcp::production::{self, Next};
use crate::mcp::types::TaskType;

/// `production::word_of`'s word, said to a reader. Pure.
fn said(word: &str, kind: TaskType) -> &'static str {
    let mine = kind == TaskType::Mine;
    match word {
        "done" => "done today",
        "open" => "open: the rig is on and its proof is wanted",
        "todo" => "to do today",
        "no_rig" => if mine { "no Ore Extractor" } else { "no Ore Refinery" },
        "no_ore" => if mine { "no ore left in the planet" } else { "no stored ore to refine" },
        "ore_unknown" => "its ore has not been read yet",
        "under_raid" => "a visiting fleet is at the planet: no proof is taken until it leaves",
        "enough_ore" => "resting: enough stored ore is waiting to be refined",
        "not_wanted" => "this player does not refine (its ore is the lure)",
        "dark" => "offline: it draws more power than it has",
        "no_power" => "not enough spare power to switch the rig on",
        _ => "the chain will not switch the rig on",
    }
}

fn verb(kind: TaskType) -> &'static str {
    if kind == TaskType::Refine { "refine" } else { "mine" }
}

/// One kind's line. Pure.
fn line(man: &Man, page: &production::Page, ore_buffer: u64, kind: TaskType) -> String {
    let s = page.of(kind);
    let rig = if kind == TaskType::Refine { &man.rigs.refinery } else { &man.rigs.miner };
    let steps = if s.required > 0 { format!(" · {} of {} steps", s.progress, s.required) } else { String::new() };
    // A raid holds a run back even when its step could be started.
    let risk = match production::at_risk(page, &man.rigs, ore_buffer, kind) {
        Some(true) => " · AT RISK: the run is lost at 00:00 UTC unless this clears",
        Some(false) => " · missing today loses the run",
        None => "",
    };
    format!("{}{}: {}{steps}{risk}", verb(kind), rig.as_deref().map(|r| format!(" {r}")).unwrap_or_default(), said(production::word_of(page, &man.rigs, ore_buffer, kind), kind))
}

/// The calls that earn the next step, for `vplayer` (its id) or the primary.
/// `None` = nothing more today. Pure.
pub fn next_call(man: &Man, ore_buffer: u64, vplayer: Option<&str>) -> Option<String> {
    let page = man.page.as_ref()?;
    let call = |action: &str, rig: &str| match vplayer {
        Some(p) => format!("structs_players act {{player:\"{p}\", action:\"{action}\", args:{{struct_id:\"{rig}\"}}}}"),
        None => format!("structs_action {{action:\"{action}\", args:{{struct_id:\"{rig}\"}}}}"),
    };
    match production::next(page, &man.rigs, ore_buffer) {
        Next::Prove { kind, rig } => Some(call(verb(kind), &rig)),
        Next::SwitchOn { kind, rig } => Some(format!("{}, then once it is on {}", call("activate", &rig), call(verb(kind), &rig))),
        Next::Rest { .. } => None,
    }
}

/// Why there is nothing to send now, both kinds in a few words. Pure.
pub fn resting(man: &Man, ore_buffer: u64) -> String {
    let Some(page) = &man.page else { return "its daily steps are not read yet".into() };
    [TaskType::Mine, TaskType::Refine]
        .map(|k| format!("{}: {}", verb(k), said(production::word_of(page, &man.rigs, ore_buffer, k), k)))
        .join(" · ")
}

/// The block a player's report carries, each line indented two spaces. Pure.
pub fn lines(man: &Man, ore_buffer: u64, secs_left: f64, by_harvest: bool, vplayer: Option<&str>) -> String {
    let Some(page) = &man.page else {
        return "Today's steps: not read from the chain yet\n".into();
    };
    let mut out = format!("Today's steps (the day ends 00:00 UTC, in {:.1} h):\n", secs_left / 3600.0);
    for kind in [TaskType::Mine, TaskType::Refine] {
        out.push_str(&format!("  {}\n", line(man, page, ore_buffer, kind)));
    }
    match (next_call(man, ore_buffer, vplayer), by_harvest) {
        (Some(_), true) => out.push_str("  Harvest does these on its own.\n"),
        (Some(call), false) => out.push_str(&format!("  Next: {call}\n")),
        (None, _) => {}
    }
    out
}

/// Where our players stand, by id. A player with a rig and no page in the book
/// is read from the chain, at most `reads` of them: a report must not turn into
/// a thousand requests. Empty = no snapshot or struct types yet.
pub async fn standing(client: &crate::mcp::cosmos_client::CosmosClient, players: &[String], reads: usize) -> HashMap<String, Man> {
    let who = {
        let refines: HashMap<String, bool> = auto_harvest::everyone(&auto_harvest::get()).into_iter().collect();
        players.iter().map(|p| (p.clone(), refines.get(p).copied().unwrap_or(true))).collect::<Vec<_>>()
    };
    let at = || auto_harvest::standings(&who).unwrap_or_default();
    let now = at();
    let unread: Vec<String> = now.iter().filter(|m| m.page.is_none() && (m.rigs.miner.is_some() || m.rigs.refinery.is_some())).map(|m| m.player.clone()).take(reads).collect();
    let now = if unread.is_empty() {
        now
    } else {
        let c = client.clone();
        let read = crate::mcp::loop_util::map_concurrent(unread, 4, move |p| {
            let c = c.clone();
            async move { production::read(&c, &p).await.is_ok() }
        });
        // A slow node must not hold up a report that is mostly about other things.
        let _ = tokio::time::timeout(std::time::Duration::from_secs(6), read).await;
        at()
    };
    now.into_iter().map(|m| (m.player.clone(), m)).collect()
}

/// [`lines`] for one of our players, ready to print. `vplayer`: its id when it
/// is not the signed-in player.
pub async fn read(client: &crate::mcp::cosmos_client::CosmosClient, player: &str, vplayer: bool) -> String {
    let cfg = auto_harvest::get();
    match standing(client, &[player.to_string()], 1).await.remove(player) {
        Some(m) if m.page.is_none() && m.rigs.miner.is_none() && m.rigs.refinery.is_none() => "Today's steps: no Ore Extractor or Ore Refinery yet\n".into(),
        Some(m) => {
            let by_harvest = cfg.enabled && auto_harvest::team(&cfg).iter().any(|(p, _, _)| p.as_str() == player);
            lines(&m, cfg.ore_buffer, production::secs_left(), by_harvest, vplayer.then_some(player))
        }
        None => "Today's steps: the app is still loading\n".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::production::{Page, Rigs, Standing};

    fn man_of(mine: Standing, refine: Standing) -> Man {
        Man {
            player: "1-9".into(),
            rigs: Rigs { miner: Some("5-1".into()), refinery: Some("5-2".into()), buried: Some(3), stored: Some(1), refines: true, ..Default::default() },
            page: Some(Page { day: 100, mine: Standing { required: 3, ..mine }, refine: Standing { required: 6, ..refine } }),
        }
    }

    #[test]
    fn a_day_reads_as_steps_risk_and_the_next_call() {
        let m = man_of(Standing { progress: 1, solved_day: Some(100), ..Default::default() }, Standing { progress: 4, solved_day: Some(99), ..Default::default() });
        let t = lines(&m, 2, 7_200.0, false, None);
        assert!(t.contains("in 2.0 h"), "{t}");
        assert!(t.contains("mine 5-1: done today · 1 of 3 steps\n"), "{t}");
        assert!(t.contains("refine 5-2: to do today · 4 of 6 steps · missing today loses the run"), "{t}");
        assert!(t.contains("structs_action {action:\"activate\", args:{struct_id:\"5-2\"}}, then once it is on structs_action {action:\"refine\""), "{t}");
        assert!(lines(&m, 2, 7_200.0, true, None).contains("Harvest does these"));
    }

    #[test]
    fn a_virtual_player_is_named_in_its_own_call() {
        let m = man_of(Standing { open: true, rig: "5-1".into(), ..Default::default() }, Standing { progress: 1, solved_day: Some(100), ..Default::default() });
        assert_eq!(next_call(&m, 2, Some("1-9")).unwrap(), "structs_players act {player:\"1-9\", action:\"mine\", args:{struct_id:\"5-1\"}}");
    }

    #[test]
    fn a_raid_puts_a_run_at_risk_and_nothing_left_has_no_call() {
        let mut m = man_of(Standing { progress: 2, solved_day: Some(99), ..Default::default() }, Standing::default());
        m.rigs.raided = true;
        assert!(lines(&m, 2, 60.0, false, None).contains("AT RISK"));
        let done = man_of(Standing { solved_day: Some(100), ..Default::default() }, Standing { solved_day: Some(100), ..Default::default() });
        assert_eq!(next_call(&done, 2, None), None);
        assert!(lines(&Man { page: None, ..done }, 2, 60.0, false, None).contains("not read"));
    }
}
