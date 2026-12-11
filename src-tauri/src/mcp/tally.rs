//! Reaction tallies (r24 G5; boards S2 frames 2–4 and C1 5).
//!
//! A room's reactions counted the way the boards print them:
//!
//! * **Members only.** A reaction counts when its reactor is a member of the
//!   set the caller names: the planet room's joined players for the S2 crowd,
//!   the guild's members for a rally. Anyone else's reaction is not counted.
//! * **Names only actors.** A key the caller marks as an act (a rally's
//!   Raiding, Contributing, Defending) names who pressed it; every other key
//!   (Can't, the crowd's GG · o7 · +1) is a count and names nobody.
//! * **Per beat.** The planet room carries the raid's REGISTRY beats as
//!   notices (`matrix::rooms::beat_body`); each beat's reactions are its own
//!   count, so the crowd's 23 sits on the kill at 376 and its 47 on the
//!   landing at 382.
//!
//! The crowd is the room's joined players (`32 in the room`, CANON r13): the
//! app cannot see link viewers, so there is no "watching" number.
//!
//! `matrix::client` is read only here (`timeline_of`, `members`); a reactor
//! arrives as the name `reactions_for` resolves (the chain name for a player),
//! and membership is matched on that same name.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// One key's count, and who pressed it when the key is an act.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct KeyCount {
    pub key: String,
    pub count: u64,
    /// Only for an act key; empty for a count.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub names: Vec<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Tally {
    /// Every counted reaction (one per member per key).
    pub total: u64,
    /// Most first, then by key, so equal keys never swap places.
    pub keys: Vec<KeyCount>,
}

/// Pure: reactions `(key, reactors)` counted over `members`; the reactors of
/// a key in `acts` are named (sorted), every other key is a count.
pub fn tally(reactions: &[(String, Vec<String>)], members: &BTreeSet<String>, acts: &[&str]) -> Tally {
    let mut by: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for (key, who) in reactions {
        let key = key.trim();
        if key.is_empty() {
            continue;
        }
        let set = by.entry(key.to_string()).or_default();
        for w in who {
            if members.contains(w) {
                set.insert(w.clone());
            }
        }
    }
    let mut keys: Vec<KeyCount> = by
        .into_iter()
        .filter(|(_, who)| !who.is_empty())
        .map(|(key, who)| {
            let named = acts.iter().any(|a| *a == key);
            KeyCount { count: who.len() as u64, names: if named { who.into_iter().collect() } else { Vec::new() }, key }
        })
        .collect();
    keys.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.key.cmp(&b.key)));
    Tally { total: keys.iter().map(|k| k.count).sum(), keys }
}

/// A message the room holds: its body, whether it is a notice, and its
/// reactions as `(key, reactor names)`.
#[derive(Clone, Debug, Default)]
pub struct Note {
    pub event_id: String,
    pub body: String,
    pub notice: bool,
    pub reactions: Vec<(String, Vec<String>)>,
}

/// One beat's reactions.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BeatTally {
    pub block: u64,
    pub words: String,
    pub event_id: String,
    pub total: u64,
    pub keys: Vec<KeyCount>,
}

/// Pure: the planet's beats (notices in `beat_body`'s grammar) with their
/// reactions counted over `members`, oldest block first. Two notices of one
/// beat (two installs posting it) are one beat: a member counts once per key.
pub fn beats(planet: &str, notes: &[Note], members: &BTreeSet<String>) -> Vec<BeatTally> {
    let mut by: BTreeMap<u64, (String, String, Vec<(String, Vec<String>)>)> = BTreeMap::new();
    for n in notes {
        if !n.notice {
            continue;
        }
        let Some((block, words)) = crate::matrix::rooms::parse_beat(planet, &n.body) else { continue };
        let e = by.entry(block).or_insert_with(|| (words.clone(), n.event_id.clone(), Vec::new()));
        e.2.extend(n.reactions.iter().cloned());
    }
    by.into_iter()
        .map(|(block, (words, event_id, reactions))| {
            let t = tally(&reactions, members, &[]);
            BeatTally { block, words, event_id, total: t.total, keys: t.keys }
        })
        .collect()
}

/// Pure: the joined players among a room's members (`client::members` rows):
/// their names for the member set, and the crowd count. Bots and service
/// accounts are not the crowd.
pub fn crowd(rows: &[Value]) -> (BTreeSet<String>, u64) {
    let players: Vec<&Value> = rows.iter().filter(|r| r.get("player_id").and_then(|p| p.as_str()).is_some_and(|p| !p.is_empty())).collect();
    let names = players.iter().filter_map(|r| r.get("name").and_then(|n| n.as_str())).map(String::from).collect();
    (names, players.len() as u64)
}

fn absent(planet: &str, connected: bool) -> Value {
    json!({ "planet": planet, "connected": connected, "room_id": null, "in_room": null,
            "beats_on": crate::matrix::rooms::beats_on(planet).is_some(), "beats": [] })
}

/// The planet room as the raid's crowd: `{planet, connected, room_id,
/// in_room, beats_on, beats: [{block, words, event_id, total, keys:[{key,
/// count}]}]}`. `in_room` is null (never 0) when the members were not read;
/// beats carry counts only when the members were.
#[tauri::command]
pub async fn mcp_raid_room(planet_id: String) -> Result<Value, String> {
    use crate::matrix::{client, rooms, store};
    let planet = planet_id.trim().to_string();
    if rooms::kind_word(&planet) != Some("planet") {
        return Err(format!("{planet} is not a planet"));
    }
    let Some(guild) = crate::matrix::own_guild_id() else { return Ok(absent(&planet, false)) };
    let Ok(session) = crate::matrix::session_for(&store::key_for(&guild, None)) else { return Ok(absent(&planet, false)) };
    let room_id = match rooms::beats_on(&planet) {
        Some(r) => Some(r.room_id),
        None => match rooms::owner_guild(&planet).await.and_then(|h| rooms::alias_on(&planet, &h.server)) {
            Some(alias) => client::room_id_for_alias(&session, &alias).await.ok().flatten(),
            None => None,
        },
    };
    let Some(room_id) = room_id else { return Ok(absent(&planet, true)) };
    let members = client::members(&session, &room_id).await.ok();
    let (_, msgs) = client::timeline_of(&session.guild_id, &room_id, &session.user_id);
    let notes: Vec<Note> = msgs
        .iter()
        .map(|m| Note {
            event_id: m.event_id.clone(),
            body: m.body.clone(),
            notice: m.kind == "notice",
            reactions: m.reactions.iter().map(|r| (r.key.clone(), r.who.clone())).collect(),
        })
        .collect();
    let (names, in_room) = match &members {
        Some(rows) => {
            let (n, c) = crowd(rows);
            (Some(n), Some(c))
        }
        None => (None, None),
    };
    // Counts need the member set; without it a beat is drawn with no count.
    let beats: Vec<Value> = match &names {
        Some(n) => beats(&planet, &notes, n).into_iter().map(|b| json!(b)).collect(),
        None => beats(&planet, &notes, &BTreeSet::new())
            .into_iter()
            .map(|b| json!({ "block": b.block, "words": b.words, "event_id": b.event_id, "total": null, "keys": [] }))
            .collect(),
    };
    Ok(json!({
        "planet": planet, "connected": true, "guild_id": guild, "room_id": room_id, "in_room": in_room,
        "beats_on": rooms::beats_on(&planet).is_some(), "beats": beats,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|s| s.to_string()).collect()
    }
    fn r(key: &str, who: &[&str]) -> (String, Vec<String>) {
        (key.to_string(), who.iter().map(|s| s.to_string()).collect())
    }

    #[test]
    fn counts_members_only() {
        let members = set(&["Sable", "Juno", "Pike"]);
        let t = tally(&[r("GG", &["Sable", "Juno", "Mallory"]), r("o7", &["Mallory"])], &members, &[]);
        assert_eq!(t.total, 2, "Mallory is not in the room: neither reaction counts");
        assert_eq!(t.keys, vec![KeyCount { key: "GG".into(), count: 2, names: vec![] }]);
    }

    #[test]
    fn names_only_actors_and_cant_is_a_count() {
        let members = set(&["Pike", "Quell", "Ilse"]);
        let t = tally(&[r("raiding", &["Pike"]), r("cant", &["Quell", "Ilse"])], &members, &["raiding", "contributing", "defending"]);
        let raid = t.keys.iter().find(|k| k.key == "raiding").unwrap();
        let cant = t.keys.iter().find(|k| k.key == "cant").unwrap();
        assert_eq!(raid.names, vec!["Pike".to_string()]);
        assert_eq!((cant.count, cant.names.len()), (2, 0), "nobody is named for can't");
        assert_eq!(t.keys[0].key, "cant", "most first");
    }

    #[test]
    fn the_crowd_keys_are_counts_and_order_is_stable() {
        let members = set(&["a", "b", "c", "d"]);
        let t = tally(&[r("o7", &["a", "b"]), r("GG", &["c", "d"]), r("+1", &["a"]), r("", &["b"])], &members, &[]);
        let ks: Vec<(&str, u64)> = t.keys.iter().map(|k| (k.key.as_str(), k.count)).collect();
        assert_eq!(ks, vec![("GG", 2), ("o7", 2), ("+1", 1)]);
        assert!(t.keys.iter().all(|k| k.names.is_empty()));
        assert_eq!(t.total, 5);
    }

    fn beat(planet: &str, block: u64, words: &str, id: &str, reactions: Vec<(String, Vec<String>)>) -> Note {
        Note { event_id: id.into(), body: crate::matrix::rooms::beat_body(planet, block, words), notice: true, reactions }
    }

    #[test]
    fn per_beat_counts() {
        let members = set(&["s1", "s2", "s3", "s4", "s5", "s6", "s7"]);
        let notes = vec![
            beat("2-8812", 2_591_376, "Tollan-3's Battleship destroyed Halcyon's Command Ship", "$kill",
                vec![r("GG", &["s1", "s2", "s3"]), r("o7", &["s4", "s5"]), r("+1", &["s6"])]),
            beat("2-8812", 2_591_356, "Tollan-3's Mobile Artillery hit Halcyon's Command Ship · 6 → 4", "$hit", vec![r("+1", &["s1", "s2"])]),
            // A person's message in the room is not a beat, whatever it says.
            Note { event_id: "$chat".into(), body: "cmd ship at 2. who has charge".into(), notice: false, reactions: vec![r("GG", &["s1"])] },
            // Another planet's beat (the prefix trap) is not this planet's.
            beat("2-88120", 2_591_376, "landed", "$other", vec![r("GG", &["s7"])]),
            // The same beat posted by a second install: one beat, a member once per key.
            beat("2-8812", 2_591_376, "Tollan-3's Battleship destroyed Halcyon's Command Ship", "$kill2", vec![r("GG", &["s1", "s7"])]),
        ];
        let b = beats("2-8812", &notes, &members);
        assert_eq!(b.iter().map(|x| (x.block, x.total)).collect::<Vec<_>>(), vec![(2_591_356, 2), (2_591_376, 7)]);
        let kill = &b[1];
        assert_eq!(kill.event_id, "$kill");
        assert_eq!(kill.keys.iter().map(|k| (k.key.as_str(), k.count)).collect::<Vec<_>>(), vec![("GG", 4), ("o7", 2), ("+1", 1)]);
    }

    #[test]
    fn a_notice_in_another_grammar_is_not_a_beat() {
        let n = Note { event_id: "$x".into(), body: "Raid 2-8812 · proof started · 6.2 MH/s".into(), notice: true, reactions: vec![] };
        assert!(beats("2-8812", &[n], &set(&[])).is_empty());
    }

    #[test]
    fn the_crowd_is_joined_players() {
        let rows = vec![
            json!({ "user_id": "@1-4471:h", "name": "Juno", "player_id": "1-4471" }),
            json!({ "user_id": "@1-1077:h", "name": "Sable", "player_id": "1-1077" }),
            json!({ "user_id": "@guild-bot:h", "name": "guild-bot", "player_id": null }),
            json!({ "user_id": "@1-9:h", "name": "<img src=x onerror=alert(1)>", "player_id": "1-9" }),
        ];
        let (names, n) = crowd(&rows);
        assert_eq!(n, 3, "the guild's bot did not choose to be seen");
        assert!(names.contains("<img src=x onerror=alert(1)>"), "a hostile name is data, matched as written");
        assert!(!names.contains("guild-bot"));
    }
}
