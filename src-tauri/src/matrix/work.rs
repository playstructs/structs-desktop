//! Sharing proof-of-work over chat.
//!
//! A job's challenge is public: anyone can read it from the chain by object id
//! and grind it. No key, no signature. An offer therefore only has to NAME the
//! work; both sides read what to hash, and what passes, from the chain.
//!
//! Submission is the part that needs permission: the completion message
//! carries `{structId|fleetId, proof, nonce}` and the signer injects
//! `creator`, so only the owner can send it. That asymmetry is the whole
//! feature — computation is free to share, authority is not.
//!
//! See `proposals/shared-proof-of-work.md` for the review this came from.

use serde_json::{json, Value};

use crate::hasher::job::Job;

/// The four kinds of work the chain issues a proof puzzle for.
pub const KINDS: [&str; 4] = ["MINE", "REFINE", "BUILD", "RAID"];

/// A nonce the chain can read: decimal, no leading zero, within a u64.
pub fn nonce_is_sound(nonce: &str) -> bool {
    crate::hasher::work::canonical_nonce(nonce)
}

/// Check a nonce somebody else found, against the job as THIS side read it
/// from the chain — never against anything the message says about it. A result
/// arriving over federation is a claim, and the number is the only part of it
/// worth carrying. Returns the proof.
///
/// A nonce that will only pass once a build or raid opens counts: whoever
/// submits it waits for that.
pub fn verify(job: &Job, nonce: &str) -> Option<String> {
    use crate::hasher::work;
    if !nonce_is_sound(nonce) {
        return None;
    }
    let digest = work::work_digest(&job.challenge, nonce.parse().ok()?);
    (work::proof_score(&digest) <= job.pricing.goal_at(job.start, job.height + 1)).then(|| work::to_hex(&digest))
}

/// Read a `structs.work` block out of a message, if it carries one and it is
/// well formed.
///
/// Strict on purpose. This is other people's JSON arriving over federation,
/// and a half-parsed offer renders as a card inviting somebody to spend an
/// hour of GPU on nonsense.
/// The event type a work frame is sent AS on the bus.
///
/// A frame used to ride inside an `m.room.message` beside a human `body`,
/// which made every other Matrix client render the bus as a firehose of
/// chat and made every frame carry prose nobody reads. As its own event
/// type it is still federated, ordered and persisted exactly the same, but
/// a chat client shows nothing, push rules count nothing, and a sync filter
/// can select or exclude it by name.
pub const EVENT_TYPE: &str = "structs.work";

/// Read a frame off an event of either shape: the typed event, whose
/// content IS the frame, or the older message with the frame beside its
/// body. Both are read for as long as any machine may still send the old
/// one; the content rules are identical.
pub fn parse_event(etype: &str, content: &Value) -> Option<Value> {
    if etype == EVENT_TYPE {
        parse(&json!({ "structs.work": content }))
    } else {
        parse(content)
    }
}

/// The one line a person would read for a frame that carries no body of
/// its own. Written for the timeline, not for parsing — nothing reads it.
pub fn body_for(w: &Value) -> String {
    let s = |k: &str| w.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let anchor = w.get("block_start").and_then(|b| b.as_u64()).unwrap_or(0);
    match s("kind") {
        "offer" => format!("Work wanted: {} {} @{}", s("object"), s("task"), anchor),
        "result" => format!("Solved {} {} @{}: nonce {}", s("object"), s("task"), anchor, s("nonce")),
        "done" => format!(
            "Finished {} on {}{} \u{2014} tx {}",
            s("task"),
            s("object"),
            w.get("helper").and_then(|h| h.as_str()).map(|h| format!(" from {h}'s proof")).unwrap_or_default(),
            s("tx")
        ),
        _ => String::new(),
    }
}

pub fn parse(content: &Value) -> Option<Value> {
    let w = content.get("structs.work")?;
    if w.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }
    let kind = w.get("kind").and_then(|k| k.as_str())?;
    let task = w.get("task").and_then(|t| t.as_str())?;
    if !KINDS.contains(&task) {
        return None;
    }
    let object = w.get("object").and_then(|o| o.as_str())?;
    if super::refs::parse_id(object).is_none() {
        return None;
    }
    let block_start = w.get("block_start").and_then(|b| b.as_u64())?;
    if block_start == 0 {
        return None; // no cycle running; nothing to prove
    }
    // A raid is named by its planet as well as its fleet: the fleet alone could
    // be raiding somewhere else by the time it is read.
    let target = w.get("target").and_then(|t| t.as_str()).filter(|t| !t.is_empty());
    if task == "RAID" && target.is_none() {
        return None;
    }
    if let Some(t) = target {
        if super::refs::parse_id(t).is_none() {
            return None;
        }
    }

    let mut out = json!({
        "kind": kind, "task": task, "object": object,
        "block_start": block_start, "target": target,
        "difficulty": w.get("difficulty").and_then(|d| d.as_u64()).unwrap_or(0),
    });
    match kind {
        "offer" => {}
        "result" => {
            let nonce = w.get("nonce").and_then(|n| n.as_str())?;
            if !nonce_is_sound(nonce) {
                return None;
            }
            out["nonce"] = json!(nonce);
        }
        // A crewmate finished this one themselves and is telling us where to
        // look. The hash is a POINTER, not evidence: what settles the claim is
        // the transaction it names, read from the chain by whoever is paying.
        "done" => {
            let tx = w.get("tx").and_then(|t| t.as_str())?;
            if !tx_hash_is_sound(tx) {
                return None;
            }
            out["tx"] = json!(tx.to_uppercase());
            // Who computed it, when the SPENDER is telling the room. A
            // player id or nothing — never an arbitrary string to render.
            out["helper"] = json!(w
                .get("helper")
                .and_then(|h| h.as_str())
                .filter(|h| super::refs::parse_id(h).is_some()));
        }
        _ => return None,
    }
    Some(out)
}

/// A Cosmos transaction hash: 64 hex characters and nothing else.
///
/// Checked before the string is ever put in a URL. It is read off a federated
/// message, and the only defence against a hostile one is refusing to carry
/// anything that is not exactly the shape of a hash.
pub fn tx_hash_is_sound(tx: &str) -> bool {
    tx.len() == 64 && tx.chars().all(|c| c.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A job easy enough to solve in a test: 16 tries, past its range.
    fn job(object: &str) -> Job {
        use crate::hasher::{job::Pricing, types::fixtures};
        Job { height: 2_000, ..fixtures::job(crate::mcp::types::TaskType::Build, object, 1_000, Pricing::Timed { range: 700 }) }
    }

    #[test]
    fn a_nonce_is_judged_by_our_reading_of_the_job() {
        let j = job("5-2184");
        let good = (0u64..).map(|n| n.to_string()).find(|n| verify(&j, n).is_some()).unwrap();
        let digest = crate::hasher::work::work_digest(&j.challenge, good.parse().unwrap());
        assert_eq!(verify(&j, &good), Some(hex::encode(digest)));
        // Another opening of the same object has another challenge.
        assert_ne!(verify(&Job { challenge: [8; 32], ..j.clone() }, &good), verify(&j, &good));
        // The same nonce on a job that has only just opened is nowhere near.
        assert_eq!(verify(&Job { height: 1_001, ..j }, &good), None);
    }

    #[test]
    fn a_done_frame_carries_a_well_formed_transaction_hash() {
        let good = "A".repeat(64);
        let c = json!({ "structs.work": { "v": 1, "kind": "done", "task": "MINE",
            "object": "5-2184", "block_start": 812004, "tx": good } });
        assert_eq!(parse(&c).unwrap()["tx"], json!(good));
    }

    /// This string goes into a URL. Anything that is not exactly a hash is
    /// refused before it can get there.
    #[test]
    fn a_done_frame_with_anything_but_a_hash_is_refused() {
        for bad in ["", "not-a-hash", "../../secret", &"A".repeat(63), &"A".repeat(65), &format!("{}z", "A".repeat(63))] {
            let c = json!({ "structs.work": { "v": 1, "kind": "done", "task": "MINE",
                "object": "5-2184", "block_start": 812004, "tx": bad } });
            assert!(parse(&c).is_none(), "{bad:?} must not parse");
        }
        // ...and one with no tx at all is not a done frame.
        let c = json!({ "structs.work": { "v": 1, "kind": "done", "task": "MINE",
            "object": "5-2184", "block_start": 812004 } });
        assert!(parse(&c).is_none());
    }

    #[test]
    fn a_nonce_is_what_the_chain_can_read() {
        for good in ["0", "12345", "18446744073709551615"] {
            assert!(nonce_is_sound(good), "{good}");
        }
        // `CheckWorkProof` parses it as a canonical u64 and refuses the rest.
        for bad in ["", " 12", "12 ", "012", "12a45", "0x1f", "-5", "1.5", "18446744073709551616"] {
            assert!(!nonce_is_sound(bad), "{bad:?}");
        }
    }

    fn offer(extra: Value) -> Value {
        let mut w = json!({
            "v": 1, "kind": "offer", "task": "MINE",
            "object": "5-2184", "block_start": 812004, "difficulty": 5
        });
        if let (Some(w), Some(extra)) = (w.as_object_mut(), extra.as_object()) {
            for (k, v) in extra {
                w.insert(k.clone(), v.clone());
            }
        }
        json!({ "body": "work wanted", "structs.work": w })
    }

    /// The typed event's content IS the frame; the old message wraps it.
    /// Same rules, same result, and a frame that fails them fails both ways.
    #[test]
    fn a_typed_event_and_a_wrapped_message_read_the_same() {
        let frame = json!({ "v": 1, "kind": "result", "task": "MINE", "object": "5-2184",
            "block_start": 812004, "nonce": "12345" });
        let typed = parse_event(EVENT_TYPE, &frame).expect("typed");
        let wrapped = parse_event("m.room.message", &json!({ "body": "x", "structs.work": frame })).expect("wrapped");
        assert_eq!(typed, wrapped);
        assert!(parse_event(EVENT_TYPE, &json!({ "v": 1, "kind": "result" })).is_none(), "malformed is malformed");
        assert!(parse_event("m.room.message", &json!({ "body": "hello" })).is_none(), "a plain message has no frame");
        assert!(body_for(&typed).contains("5-2184") && body_for(&typed).contains("12345"));
    }

    #[test]
    fn a_well_formed_offer_parses() {
        let got = parse(&offer(json!({}))).unwrap();
        assert_eq!(got["task"], "MINE");
        assert_eq!(got["object"], "5-2184");
        assert_eq!(got["block_start"], 812004);
    }

    #[test]
    fn malformed_work_is_not_a_card() {
        // Other people's JSON over federation. A half-parsed offer renders as
        // a card inviting somebody to spend an hour of GPU on nonsense.
        assert!(parse(&json!({ "body": "hi" })).is_none(), "no work block");
        assert!(parse(&offer(json!({ "v": 2 }))).is_none(), "unknown version");
        assert!(parse(&offer(json!({ "task": "SUDO" }))).is_none(), "unknown task");
        assert!(parse(&offer(json!({ "object": "nonsense" }))).is_none(), "bad id");
        assert!(parse(&offer(json!({ "block_start": 0 }))).is_none(), "no cycle");
        assert!(parse(&offer(json!({ "kind": "whatever" }))).is_none(), "unknown kind");
        // A raid without a target would have every solver grinding the wrong
        // string and blaming the chain for refusing it.
        assert!(parse(&offer(json!({ "task": "RAID" }))).is_none(), "raid needs a target");
        assert!(
            parse(&offer(json!({ "task": "RAID", "target": "2-15361" }))).is_some(),
            "raid with a target is fine"
        );
    }

    #[test]
    fn a_result_must_carry_a_usable_nonce() {
        let result = |nonce: Value| {
            offer(json!({ "kind": "result", "nonce": nonce }))
        };
        assert_eq!(parse(&result(json!("918273645"))).unwrap()["nonce"], "918273645");
        assert!(parse(&result(json!(""))).is_none());
        assert!(parse(&result(json!("cafe"))).is_none(), "the chain reads decimal");
        // A number rather than a string: nonces exceed 2^53 and JSON would
        // round them. The string form is the only one that survives.
        assert!(parse(&result(json!(918273645u64))).is_none());
        assert!(parse(&offer(json!({ "kind": "result" }))).is_none(), "no nonce at all");
    }
}
