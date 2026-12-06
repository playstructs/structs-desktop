//! `mcp_ticket_preview`: the Ticket's read rows (DESIGN §5c) for a struct act,
//! from the chain-rules mirror — Effect, Signs, Charge and, when the chain is
//! certain to refuse, the refusal in the act's voice. Nothing is signed.
//!
//! The mirror's preview (`mirror/preview.rs`) and pre-sign gate
//! (`mirror/gate.rs`) were reachable only as text (`mirror_card_query
//! preview`); a Ticket needs fields. The act names are `mcp_struct_act`'s, so
//! a Ticket previews and signs the same `{act, args}`.

use serde_json::{json, Value};

/// The §5b act word a Signs row prints (`guard 1 · 1 signature`).
pub fn sign_word(act: &str) -> &'static str {
    match act {
        "defend" => "guard",
        "defense_clear" => "clear guard",
        "activate" => "activate",
        "deactivate" => "deactivate",
        "attack" => "attack",
        "deploy" => "move",
        "stealth_activate" => "stealth",
        "stealth_deactivate" => "stealth off",
        "build" => "build",
        "build_cancel" => "cancel build",
        "generator_infuse" => "infuse",
        _ => "sign",
    }
}

/// The act's verb for a refusal (`Guard 5-9021 not sent · …`).
fn verb(act: &str) -> &'static str {
    match act {
        "defend" => "Guard",
        "defense_clear" => "Clear guard",
        "activate" => "Activate",
        "deactivate" => "Deactivate",
        "attack" => "Attack",
        "deploy" => "Move",
        "stealth_activate" | "stealth_deactivate" => "Stealth",
        "build" => "Build",
        "build_cancel" => "Cancel build",
        _ => "Act",
    }
}

fn s(args: &Value, k: &str) -> String {
    args.get(k).and_then(|v| v.as_str()).unwrap_or("").trim().to_string()
}

/// The struct whose owner pays, and the struct the act is about.
fn payer_and_subject(act: &str, args: &Value) -> (String, String) {
    match act {
        "defend" => (s(args, "defender_id"), s(args, "protected_id")),
        "defense_clear" => (s(args, "defender_id"), s(args, "defender_id")),
        "attack" => (s(args, "attacker_id"), s(args, "target_id")),
        _ => (s(args, "struct_id"), s(args, "struct_id")),
    }
}

/// The StructType charge this act needs (§2c: guard 1, activate 2, a shot
/// 3 or 5, a move 3; deactivate none).
fn need_of(act: &str, args: &Value, t: &crate::game_state::StructTypeInfo) -> u64 {
    match act {
        "defend" | "defense_clear" => t.defend_change_charge.unwrap_or(1),
        "activate" => t.activate_charge.unwrap_or(2),
        "deploy" => t.move_charge.unwrap_or(3),
        "stealth_activate" | "stealth_deactivate" => t.stealth_activate_charge.unwrap_or(1),
        "build_cancel" => t.build_charge.unwrap_or(1),
        "attack" => {
            let secondary = matches!(s(args, "weapon").as_str(), "secondary" | "secondaryWeapon");
            if secondary { t.secondary_weapon_charge.unwrap_or(5) } else { t.primary_weapon_charge.unwrap_or(5) }
        }
        _ => 0,
    }
}

/// Pure: the refusal words for a battery short of its need.
pub fn charge_refusal(act: &str, subject: &str, have: u64, ready_at: u64) -> String {
    format!("{} {subject} not sent · charge {} of 5 · back at block {}", verb(act), have.min(5), fmt_block(ready_at))
}

/// `2591345` → `2,591,345` (§8c prints blocks with separators).
pub fn fmt_block(b: u64) -> String {
    let d = b.to_string();
    let mut out = String::new();
    for (i, c) in d.chars().enumerate() {
        if i > 0 && (d.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

fn status_word(status: u64) -> &'static str {
    use crate::mcp::perception::status;
    if status & status::DESTROYED != 0 {
        "destroyed"
    } else if status & status::ONLINE != 0 {
        "online"
    } else if status & status::BUILT != 0 {
        "deactivated"
    } else {
        "building"
    }
}

fn typed(sid: &str) -> String {
    match crate::mcp::feed::struct_facts(sid).0 {
        Some(t) => format!("{t} {sid}"),
        None => sid.to_string(),
    }
}

/// `before → after` power on one shared unit, written once: `1.5 → 2KW`.
fn kw_arrow(before: u64, after: u64) -> String {
    let (b, a) = crate::mcp::tools::format::power_pair(before as f64, after as f64);
    format!("{b} → {a}")
}

/// `mcp_ticket_preview({act, args})` → `{effect:[{label,value}],
/// signs:[{msg,count}], charge?:{owner,from,to,need,full_at_block},
/// refusal?:{words,code}, built_at_block}`. `act`/`args` are
/// `mcp_struct_act`'s (`args.player` optional: the struct's owner signs).
#[tauri::command(rename_all = "snake_case")]
pub async fn mcp_ticket_preview(act: String, args: Option<Value>) -> Result<Value, String> {
    // Phase 4: Sell, Withdraw, Rent, Infuse, Feed, Approve, Send (`ticket_acts`).
    if crate::mcp::ticket_acts::handles(act.trim()) {
        return crate::mcp::ticket_acts::preview(act.trim(), &args.unwrap_or(Value::Null)).await;
    }
    // Phase 5: Raid, bulk Raid, Posture, Call off (`war`).
    if crate::mcp::war::handles(act.trim()) {
        return crate::mcp::war::preview(act.trim(), &args.unwrap_or(Value::Null)).await;
    }
    preview_struct_act(act, args)
}

/// The struct acts' preview (Phase 2), unchanged.
pub fn preview_struct_act(act: String, args: Option<Value>) -> Result<Value, String> {
    let args = args.unwrap_or(Value::Null);
    let act = act.trim().to_string();
    let primary = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).unwrap_or_default();
    let player = Some(s(&args, "player")).filter(|p| !p.is_empty() && p != "primary").unwrap_or(primary);
    let (type_url, payload) = crate::mcp::tools::players::build_virtual_msg(&act, &args, &player)?;

    let tip = {
        let clock = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
        clock.max(crate::mcp::perception::with_snapshot(|s| s.height).unwrap_or(0))
    };
    let exec = crate::mirror::rules::earliest_execution(tip);
    let (payer_struct, subject) = payer_and_subject(&act, &args);

    // ── Signs ──
    let mut signs = Vec::new();
    if act == "defend" && args.get("activate").and_then(|v| v.as_bool()) == Some(true) {
        signs.push(json!({ "msg": "activate", "count": 1 }));
    }
    signs.push(json!({ "msg": sign_word(&act), "count": 1 }));

    // ── Charge ──
    let facts = crate::mcp::perception::with_snapshot(|snap| {
        let row = snap.struct_row(&payer_struct)?.clone();
        let last = snap.grid_attr(&row.owner, "lastAction");
        Some((row, last))
    })
    .flatten();
    let mut charge = Value::Null;
    let mut refusal = Value::Null;
    if let Some((row, last)) = &facts {
        let t = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.struct_types.get(&row.type_id).cloned());
        let need = t.as_ref().map(|t| need_of(&act, &args, t)).unwrap_or(0);
        if need > 0 {
            if let Some(last) = last.filter(|l| *l > 0 && tip > 0) {
                let have = crate::mirror::rules::charge(exec, last);
                let ready = crate::mirror::rules::charge_height(last, need);
                charge = json!({
                    "owner": crate::mcp::feed::name_of(&row.owner),
                    "owner_id": row.owner,
                    "from": have.min(5),
                    "to": 0,
                    "need": need,
                    "has": have,
                    // Signed at `exec`, the battery is full again five blocks on.
                    "full_at_block": crate::mirror::rules::charge_height(exec.max(ready), 5),
                });
                if have < need {
                    refusal = json!({ "words": charge_refusal(&act, &subject, have, ready), "code": "insufficient_charge" });
                }
            }
        }
    }

    // ── Effect ──
    let mut effect: Vec<Value> = Vec::new();
    match act.as_str() {
        "defend" => {
            effect.push(json!({ "label": "Guarded", "value": typed(&subject) }));
            effect.push(json!({ "label": "By", "value": typed(&payer_struct) }));
        }
        "defense_clear" => effect.push(json!({ "label": "Guard", "value": format!("{} stands down", typed(&payer_struct)) })),
        "attack" => {
            effect.push(json!({ "label": "Target", "value": typed(&subject) }));
            effect.push(json!({ "label": "Shooter", "value": typed(&payer_struct) }));
        }
        _ => {}
    }
    if let Some(m) = crate::mirror::preview::Move::parse(&type_url, &payload) {
        if let Some(p) = crate::mirror::preview::preview_now(&m) {
            match p.result {
                Ok(applied) => {
                    for e in applied.effects {
                        use crate::mirror::transition::Effect;
                        match e {
                            Effect::Status { structure, after } => {
                                let before = crate::mcp::perception::with_snapshot(|s| s.struct_status(&structure)).unwrap_or(0);
                                effect.push(json!({
                                    "label": typed(&structure),
                                    "value": format!("{} → {}", status_word(before), status_word(after)),
                                }));
                            }
                            Effect::StructsLoad { player, after } => {
                                let before = crate::mcp::perception::with_snapshot(|s| s.grid_attr(&player, "structsLoad")).flatten().unwrap_or(0);
                                effect.push(json!({
                                    "label": format!("Load · {}", crate::mcp::feed::name_of(&player)),
                                    "value": kw_arrow(before, after),
                                }));
                            }
                            Effect::LastAction { .. } => {}
                            other => effect.push(json!({ "label": "Effect", "value": serde_json::to_value(&other).unwrap_or(Value::Null) })),
                        }
                    }
                }
                Err(r) => {
                    if refusal.is_null() {
                        refusal = json!({ "words": format!("{} {subject} not sent · {}", verb(&act), r.detail), "code": r.rule });
                    }
                }
            }
        }
    }
    // The gate decides what the preview cannot (a weapon's charge, a guard's).
    if refusal.is_null() {
        if let Some(d) = crate::mirror::gate::check_message(&type_url, &payload) {
            if d.refused() {
                let words = match (d.rule, d.ready_at, &charge) {
                    ("insufficient_charge", Some(at), c) => charge_refusal(&act, &subject, c.get("has").and_then(|v| v.as_u64()).unwrap_or(0), at),
                    _ => format!("{} {subject} not sent · {}", verb(&act), d.detail),
                };
                refusal = json!({ "words": words, "code": d.rule });
            }
        }
    }

    let mut out = json!({
        "effect": effect,
        "signs": signs,
        "built_at_block": tip,
        "exec_block": exec,
    });
    if !charge.is_null() {
        out["charge"] = charge;
    }
    if !refusal.is_null() {
        out["refusal"] = refusal;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signs_use_the_design_act_words() {
        assert_eq!(sign_word("defend"), "guard");
        assert_eq!(sign_word("defense_clear"), "clear guard");
        assert_eq!(sign_word("deploy"), "move");
    }

    #[test]
    fn a_short_battery_refuses_in_the_acts_voice() {
        assert_eq!(charge_refusal("defend", "5-9021", 0, 2_591_345), "Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345");
        assert_eq!(fmt_block(999), "999");
        assert_eq!(fmt_block(1_000), "1,000");
    }

    #[test]
    fn charge_needs_follow_the_catalogue_with_section_2c_fallbacks() {
        let t = crate::game_state::StructTypeInfo::default();
        assert_eq!(need_of("defend", &json!({}), &t), 1);
        assert_eq!(need_of("activate", &json!({}), &t), 2);
        assert_eq!(need_of("deactivate", &json!({}), &t), 0);
        let t = crate::game_state::StructTypeInfo { primary_weapon_charge: Some(3), secondary_weapon_charge: Some(5), ..Default::default() };
        assert_eq!(need_of("attack", &json!({ "weapon": "primary" }), &t), 3);
        assert_eq!(need_of("attack", &json!({ "weapon": "secondary" }), &t), 5);
    }

    #[test]
    fn the_preview_builds_the_same_message_struct_act_signs() {
        // No snapshot in a test: rows come back without charge, never an error.
        let v = preview_struct_act("defend".into(), Some(json!({ "player": "1-195", "defender_id": "5-9040", "protected_id": "5-9021" }))).unwrap();
        assert_eq!(v["signs"], json!([{ "msg": "guard", "count": 1 }]));
        assert_eq!(v["effect"][0]["label"], "Guarded");
        assert!(preview_struct_act("defend".into(), Some(json!({}))).is_err(), "missing ids are refused like the act");
        let both = preview_struct_act("defend".into(), Some(json!({ "defender_id": "5-1", "protected_id": "5-2", "activate": true }))).unwrap();
        assert_eq!(both["signs"], json!([{ "msg": "activate", "count": 1 }, { "msg": "guard", "count": 1 }]));
    }
}
