//! Planet names. A planet carries an on-chain `name` ("Oymop Major"); the
//! perception snapshot keeps it on the planet row. Everything here reads that
//! row only: local, cheap, never the network. Nothing here invents a name.
//!
//! Few planets carry one (the game's web client names a planet as a player
//! explores; a planet explored another way has none). An UNNAMED planet is
//! called by its owner, the way the game's own raid card is ("Gary-Carter's
//! planet"): the owner's id from the planet row, their name from what this
//! install already knows. Only where the owner is unknown too is it the id.
//! `name_of` / `names` are the real names alone (a planet is found by those);
//! `label` / `said_of` / `owners` carry the owner form.

use serde_json::{json, Map, Value};

/// A whole planet id: `2-<1..9 digits>`.
pub fn is_planet_id(id: &str) -> bool {
    match id.strip_prefix("2-") {
        Some(n) => !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()),
        None => false,
    }
}

/// The name on a planet row, when one is set: trimmed, not empty, and not the
/// planet's own id (the chain refuses id-shaped names; an indexer default
/// would be one).
pub fn name_in(row: &Value) -> Option<String> {
    let n = row.get("name").and_then(|v| v.as_str())?.trim();
    if n.is_empty() || is_planet_id(n) {
        return None;
    }
    Some(n.to_string())
}

/// A planet's name as the snapshot has it now.
pub fn name_of(planet_id: &str) -> Option<String> {
    if !is_planet_id(planet_id) {
        return None;
    }
    crate::mcp::perception::with_snapshot(|s| s.planet_row(planet_id).and_then(name_in)).flatten()
}

/// The owner on a planet row: a whole player id.
pub fn owner_in(row: &Value) -> Option<String> {
    let o = row.get("owner").and_then(|v| v.as_str())?.trim();
    let n = o.strip_prefix("1-")?;
    (!n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())).then(|| o.to_string())
}

/// What an unnamed planet is called after its owner: "Gary-Carter's planet".
pub fn owner_form(owner_name: &str) -> String {
    format!("{}'s planet", owner_name.trim())
}

/// Pure: a player's name as a planet may be called by it: trimmed, not empty,
/// and a name, not their id standing in for one.
pub fn owner_name_ok(owner_id: &str, name: &str) -> Option<String> {
    let n = name.trim();
    (!n.is_empty() && n != owner_id).then(|| n.to_string())
}

/// The owner of a planet as the snapshot has it now, with their name where
/// this install knows it (the signed-in account, the roster, the snapshot's
/// player rows): `(player id, name)`. Local; never the network.
pub fn owner_of(planet_id: &str) -> Option<(String, Option<String>)> {
    if !is_planet_id(planet_id) {
        return None;
    }
    // The snapshot is let go before the name is looked up (that reads it again).
    let owner = crate::mcp::perception::with_snapshot(|s| s.planet_row(planet_id).and_then(owner_in)).flatten()?;
    let name = owner_name_ok(&owner, &crate::mcp::feed::name_of(&owner));
    Some((owner, name))
}

/// Pure: how a planet is said: its name, else "<owner>'s planet", else `None`
/// (the id stands).
pub fn said_with(name: Option<String>, owner_name: Option<String>) -> Option<String> {
    name.or_else(|| owner_name.map(|n| owner_form(&n)))
}

/// How a planet is said in a line of words: "Oymop Major", else
/// "Gary-Carter's planet"; `None` when neither is known.
pub fn said_of(planet_id: &str) -> Option<String> {
    said_with(name_of(planet_id), None).or_else(|| said_with(None, owner_of(planet_id).and_then(|o| o.1)))
}

/// "Oymop Major" for a named planet, "Gary-Carter's planet" for an unnamed one
/// whose owner is known, else the id: for a window title or a line of words.
pub fn label(planet_id: &str) -> String {
    said_of(planet_id).unwrap_or_else(|| planet_id.to_string())
}

/// Pure: `{planet id: {id: owner id, name: owner name}}` for the ids that are
/// planets with NO name of their own and an owner whose name is known.
pub fn owners_from(ids: &[String], name: &dyn Fn(&str) -> Option<String>, owner: &dyn Fn(&str) -> Option<(String, Option<String>)>) -> Value {
    let mut out = Map::new();
    for id in ids.iter().filter(|i| is_planet_id(i)) {
        if name(id).is_some() {
            continue;
        }
        if let Some((oid, Some(oname))) = owner(id) {
            out.insert(id.clone(), json!({ "id": oid, "name": oname }));
        }
    }
    Value::Object(out)
}

/// Pure: `{id: name}` for the ids that are planets with a name.
pub fn names_from(ids: &[String], name: &dyn Fn(&str) -> Option<String>) -> Value {
    let mut out = Map::new();
    for id in ids.iter().filter(|i| is_planet_id(i)) {
        if let Some(n) = name(id) {
            out.insert(id.clone(), json!(n));
        }
    }
    Value::Object(out)
}

/// Pure: `text` with every whole planet id that has a name replaced by the
/// name ("Raid on 2-8812" → "Raid on Oymop Major"). An id inside a longer id
/// or word is left alone (`12-223`, `2-2231` for `2-223`), and so is an
/// unnamed planet's.
pub fn in_words_with(text: &str, name: &dyn Fn(&str) -> Option<String>) -> String {
    let b = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let (mut i, mut kept) = (0usize, 0usize);
    while i < b.len() {
        let starts = b[i] == b'2' && i + 1 < b.len() && b[i + 1] == b'-' && (i == 0 || !(b[i - 1].is_ascii_alphanumeric() || b[i - 1] == b'-' || b[i - 1] == b'.'));
        if starts {
            let mut k = i + 2;
            while k < b.len() && b[k].is_ascii_digit() {
                k += 1;
            }
            let ends = k == b.len() || !(b[k].is_ascii_alphanumeric() || b[k] == b'-');
            if k > i + 2 && k - (i + 2) <= 9 && ends {
                if let Some(n) = name(&text[i..k]) {
                    out.push_str(&text[kept..i]);
                    out.push_str(&n);
                    kept = k;
                }
                i = k;
                continue;
            }
        }
        i += 1;
    }
    out.push_str(&text[kept..]);
    out
}

/// [`in_words_with`] over a `{id: name}` map (the one [`names_from`] gives).
pub fn in_words_from(text: &str, names: &Value) -> String {
    in_words_with(text, &|id| names.get(id).and_then(|n| n.as_str()).filter(|n| !n.trim().is_empty()).map(String::from))
}

/// Every whole planet id in `text`, once each.
pub fn ids_in(text: &str) -> Vec<String> {
    crate::mcp::feed::ids_in(text).into_iter().filter(|i| is_planet_id(i)).collect()
}

/// The keys under which an answer carries a planet id, and the key the name
/// goes under beside each.
const ID_KEYS: &[(&str, &str)] = &[
    ("planet_id", "planet_name"),
    ("planetId", "planetName"),
    ("planet", "planet_name"),
    ("target_planet", "target_planet_name"),
    ("home_planet", "home_planet_name"),
];

/// Pure: beside every planet id an answer carries under a known key, the
/// planet's name (when it has one and the answer does not already say it).
/// Returns how many names were added.
pub fn annotate_with(v: &mut Value, name: &dyn Fn(&str) -> Option<String>) -> usize {
    match v {
        Value::Array(a) => a.iter_mut().map(|x| annotate_with(x, name)).sum(),
        Value::Object(m) => {
            let mut n = 0;
            for (ik, nk) in ID_KEYS {
                if m.contains_key(*nk) {
                    continue;
                }
                let Some(id) = m.get(*ik).and_then(|x| x.as_str()).filter(|s| is_planet_id(s)) else { continue };
                if let Some(nm) = name(id) {
                    m.insert((*nk).to_string(), json!(nm));
                    n += 1;
                }
            }
            n + m.values_mut().map(|x| annotate_with(x, name)).sum::<usize>()
        }
        _ => 0,
    }
}

/// [`annotate_with`] over the snapshot. One read lock for the whole answer.
pub fn annotate(v: &mut Value) {
    crate::mcp::perception::with_snapshot(|s| {
        annotate_with(v, &|id| s.planet_row(id).and_then(name_in));
    });
}

/// Pure: planets whose name contains `query` (case ignored), best first: an
/// exact name, then a name that starts with it, then by name. `rows` is
/// (id, row).
pub fn search_in<'a>(rows: impl Iterator<Item = (&'a String, &'a Value)>, query: &str, limit: usize) -> Vec<(String, String, Option<String>)> {
    let q = query.trim().to_lowercase();
    if q.chars().count() < 2 {
        return Vec::new();
    }
    let mut hits: Vec<(u8, String, String, Option<String>)> = rows
        .filter_map(|(id, row)| {
            let n = name_in(row)?;
            let low = n.to_lowercase();
            let rank = if low == q {
                0
            } else if low.starts_with(&q) {
                1
            } else if low.contains(&q) {
                2
            } else {
                return None;
            };
            let owner = row.get("owner").and_then(|o| o.as_str()).filter(|o| !o.is_empty()).map(String::from);
            Some((rank, n, id.clone(), owner))
        })
        .collect();
    hits.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase())).then_with(|| a.2.cmp(&b.2)));
    hits.truncate(limit);
    hits.into_iter().map(|(_, n, id, o)| (id, n, o)).collect()
}

/// Names for the planet ids a screen shows, and planets found by name.
/// `{names: {"2-223": "Oymop Major"}, owners: {"2-111076": {id: "1-4410", name: "Gary-Carter"}},
///   found: [{planet_id, planet_name, owner, owner_name}]}`.
/// Read-only and local (the snapshot): an unnamed or unknown planet is left
/// out of `names`; an unnamed one whose owner is known is in `owners`, so a
/// screen can call it by them ("Gary-Carter's planet") and still tell that
/// from a name. A planet is found by its own name only.
#[tauri::command]
pub async fn mcp_planet_names(ids: Option<Vec<String>>, query: Option<String>) -> Result<Value, String> {
    let ids = ids.unwrap_or_default();
    if ids.len() > 5000 {
        return Err("At most 5000 planet ids at once".into());
    }
    let query = query.unwrap_or_default();
    let (names, hits, unnamed) = crate::mcp::perception::with_snapshot(|s| {
        let names = names_from(&ids, &|id| s.planet_row(id).and_then(name_in));
        let hits = search_in(s.planets.iter(), &query, 8);
        // The owner ids of the unnamed ones; their names are looked up once the snapshot is let go.
        let unnamed: Vec<(String, String)> = ids
            .iter()
            .filter(|i| is_planet_id(i))
            .filter_map(|id| {
                let row = s.planet_row(id)?;
                if name_in(row).is_some() {
                    return None;
                }
                Some((id.clone(), owner_in(row)?))
            })
            .collect();
        (names, hits, unnamed)
    })
    .unwrap_or_else(|| (json!({}), Vec::new(), Vec::new()));
    let mut known: std::collections::HashMap<String, Option<String>> = std::collections::HashMap::new();
    let mut owners = Map::new();
    for (pid, oid) in unnamed {
        let name = known.entry(oid.clone()).or_insert_with(|| owner_name_ok(&oid, &crate::mcp::feed::name_of(&oid))).clone();
        if let Some(n) = name {
            owners.insert(pid, json!({ "id": oid, "name": n }));
        }
    }
    let found: Vec<Value> = hits
        .into_iter()
        .map(|(id, name, owner)| {
            let mut m = json!({ "planet_id": id, "planet_name": name });
            if let Some(o) = owner {
                let n = crate::mcp::feed::name_of(&o);
                if !n.is_empty() && n != o {
                    m["owner_name"] = json!(n);
                }
                m["owner"] = json!(o);
            }
            m
        })
        .collect();
    Ok(json!({ "names": names, "owners": owners, "found": found }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book(id: &str) -> Option<String> {
        match id {
            "2-223" => Some("Oymop Major".into()),
            "2-4410" => Some("Brell IV".into()),
            _ => None,
        }
    }

    #[test]
    fn a_name_is_read_from_the_row_and_never_invented() {
        assert_eq!(name_in(&json!({"id": "2-22432", "name": "Oymop Major"})).as_deref(), Some("Oymop Major"));
        assert_eq!(name_in(&json!({"id": "2-22432", "name": "  Oymop Major "})).as_deref(), Some("Oymop Major"));
        assert_eq!(name_in(&json!({"id": "2-22432", "name": ""})), None);
        assert_eq!(name_in(&json!({"id": "2-22432", "name": "   "})), None);
        assert_eq!(name_in(&json!({"id": "2-22432"})), None);
        assert_eq!(name_in(&json!({"id": "2-22432", "name": null})), None);
        assert_eq!(name_in(&json!({"id": "2-22432", "name": "2-22432"})), None, "an id is not a name");
    }

    #[test]
    fn only_whole_planet_ids_are_planets() {
        assert!(is_planet_id("2-223"));
        assert!(!is_planet_id("2-"));
        assert!(!is_planet_id("12-223"));
        assert!(!is_planet_id("2-22a"));
        assert!(!is_planet_id("2-1234567890"));
        assert!(!is_planet_id("1-223"));
    }

    #[test]
    fn names_are_given_only_for_named_planets() {
        let ids = vec!["2-223".to_string(), "2-999".to_string(), "1-194".to_string(), "2-4410".to_string()];
        let v = names_from(&ids, &book);
        assert_eq!(v, json!({"2-223": "Oymop Major", "2-4410": "Brell IV"}));
    }

    #[test]
    fn an_unnamed_planet_is_called_by_its_owner_and_never_by_a_made_up_name() {
        assert_eq!(owner_form("Gary-Carter"), "Gary-Carter's planet");
        assert_eq!(said_with(Some("Oymop Major".into()), Some("Gary-Carter".into())).as_deref(), Some("Oymop Major"), "a real name wins");
        assert_eq!(said_with(None, Some("Gary-Carter".into())).as_deref(), Some("Gary-Carter's planet"));
        assert_eq!(said_with(None, None), None, "owner unknown too: the id stands");
        assert_eq!(owner_in(&json!({"id": "2-9", "owner": "1-4410"})).as_deref(), Some("1-4410"));
        assert_eq!(owner_in(&json!({"id": "2-9", "owner": ""})), None);
        assert_eq!(owner_in(&json!({"id": "2-9", "owner": "2-9"})), None, "only a player owns a planet");
        assert_eq!(owner_in(&json!({"id": "2-9"})), None);
        assert_eq!(owner_name_ok("1-4410", " Gary-Carter ").as_deref(), Some("Gary-Carter"));
        assert_eq!(owner_name_ok("1-4410", "1-4410"), None, "an id standing in for a name is not a name");
        assert_eq!(owner_name_ok("1-4410", "  "), None);
    }

    #[test]
    fn owners_are_given_only_for_unnamed_planets_whose_owner_is_known() {
        let ids = vec!["2-223".to_string(), "2-999".to_string(), "2-1000".to_string(), "2-1001".to_string(), "1-194".to_string()];
        let owner = |id: &str| match id {
            "2-223" => Some(("1-5".to_string(), Some("Named Owner".to_string()))),
            "2-999" => Some(("1-4410".to_string(), Some("Gary-Carter".to_string()))),
            "2-1000" => Some(("1-77".to_string(), None)),
            _ => None,
        };
        let v = owners_from(&ids, &book, &owner);
        assert_eq!(v, json!({"2-999": {"id": "1-4410", "name": "Gary-Carter"}}));
        // The names map is unchanged by it: a planet is found, and listed, by its own name only.
        assert_eq!(names_from(&ids, &book), json!({"2-223": "Oymop Major"}));
    }

    #[test]
    fn words_say_an_unnamed_planet_by_its_owner() {
        let said = |id: &str| said_with(book(id), if id == "2-999" { Some("Gary-Carter".to_string()) } else { None });
        assert_eq!(in_words_with("Raid on 2-999 · 2-223 · 2-1000", &said), "Raid on Gary-Carter's planet · Oymop Major · 2-1000");
    }

    #[test]
    fn an_answer_gains_the_name_beside_each_planet_id() {
        let mut v = json!({
            "rows": [
                {"player_id": "1-194", "planet_id": "2-223"},
                {"player_id": "1-88", "planet_id": "2-999"},
                {"player_id": "1-77", "planet_id": "2-4410", "planet_name": "Kept"},
                {"Player": {"planetId": "2-4410"}},
            ],
            "plan": {"args": {"planet": "2-223"}},
            "planet": {"id": "2-223"},
            "planet_id": 7,
        });
        assert_eq!(annotate_with(&mut v, &book), 3);
        assert_eq!(v["rows"][0]["planet_name"], json!("Oymop Major"));
        assert!(v["rows"][1].get("planet_name").is_none(), "an unnamed planet gets no name");
        assert_eq!(v["rows"][2]["planet_name"], json!("Kept"), "a name the answer already says is kept");
        assert_eq!(v["rows"][3]["Player"]["planetName"], json!("Brell IV"));
        assert_eq!(v["plan"]["args"]["planet_name"], json!("Oymop Major"));
        assert!(v.get("planet_name").is_none(), "an object under `planet` is not an id");
    }

    #[test]
    fn words_say_the_name_for_a_whole_planet_id_only() {
        assert_eq!(in_words_with("Raid on 2-223", &book), "Raid on Oymop Major");
        assert_eq!(in_words_with("2-223 · 2-4410, 2-999", &book), "Oymop Major · Brell IV, 2-999");
        assert_eq!(in_words_with("12-223 2-2231 x2-223 2-223-1 v0.2-223", &book), "12-223 2-2231 x2-223 2-223-1 v0.2-223");
        assert_eq!(in_words_with("Raid on us · 2-223.", &book), "Raid on us · Oymop Major.");
        assert_eq!(in_words_with("é 2-223 é", &book), "é Oymop Major é");
        assert_eq!(in_words_from("Your planet 2-223", &json!({"2-223": "Oymop Major"})), "Your planet Oymop Major");
        assert_eq!(in_words_from("Your planet 2-223", &json!({})), "Your planet 2-223");
        assert_eq!(ids_in("Raid on 2-223 by 1-88 at 2-4410, 2-223"), vec!["2-223".to_string(), "2-4410".to_string()]);
    }

    #[test]
    fn a_planet_is_found_by_its_name() {
        let rows: Vec<(String, Value)> = vec![
            ("2-1".into(), json!({"id": "2-1", "name": "New Oymop", "owner": "1-5"})),
            ("2-2".into(), json!({"id": "2-2", "name": "Oymop Major", "owner": "1-195"})),
            ("2-3".into(), json!({"id": "2-3", "name": "Brell IV"})),
            ("2-4".into(), json!({"id": "2-4"})),
            ("2-5".into(), json!({"id": "2-5", "name": "Oymop"})),
        ];
        let hits = search_in(rows.iter().map(|(k, v)| (k, v)), "oymop", 8);
        assert_eq!(hits.iter().map(|h| h.0.as_str()).collect::<Vec<_>>(), vec!["2-5", "2-2", "2-1"]);
        assert_eq!(hits[1].2.as_deref(), Some("1-195"));
        assert!(search_in(rows.iter().map(|(k, v)| (k, v)), "o", 8).is_empty(), "one letter is not a search");
        assert!(search_in(rows.iter().map(|(k, v)| (k, v)), "2-4", 8).is_empty(), "an unnamed planet is not found by name");
        assert_eq!(search_in(rows.iter().map(|(k, v)| (k, v)), "oymop", 1).len(), 1);
    }
}
