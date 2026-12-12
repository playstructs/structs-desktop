//! Planet names. A planet carries an on-chain `name` ("Oymop Major"); the
//! perception snapshot keeps it on the planet row. Everything here reads that
//! row only: local, cheap, never the network. A planet with no name set has
//! no entry: the screen then shows its id. Nothing here invents a name.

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

/// "Oymop Major" for a named planet, else the id: for a window title or a line of words.
pub fn label(planet_id: &str) -> String {
    name_of(planet_id).unwrap_or_else(|| planet_id.to_string())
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
/// `{names: {"2-223": "Oymop Major"}, found: [{planet_id, planet_name, owner, owner_name}]}`.
/// Read-only and local (the snapshot): an unnamed or unknown planet is left
/// out of `names`.
#[tauri::command]
pub async fn mcp_planet_names(ids: Option<Vec<String>>, query: Option<String>) -> Result<Value, String> {
    let ids = ids.unwrap_or_default();
    if ids.len() > 5000 {
        return Err("At most 5000 planet ids at once".into());
    }
    let query = query.unwrap_or_default();
    let (names, hits) = crate::mcp::perception::with_snapshot(|s| {
        let names = names_from(&ids, &|id| s.planet_row(id).and_then(name_in));
        let hits = search_in(s.planets.iter(), &query, 8);
        (names, hits)
    })
    .unwrap_or_else(|| (json!({}), Vec::new()));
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
    Ok(json!({ "names": names, "found": found }))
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
