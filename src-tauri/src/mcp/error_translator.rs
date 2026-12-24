//! Chain and guild errors, said as what to do next.
//!
//! Matched on the chain's own sentences (`x/structs/types/errors_structured.go`,
//! `x/structs/keeper`), never on a bare "code 7": the same number means one
//! thing to the SDK and another to `structs`, and "code 7" is inside "code 70".

/// What each sentence means, first match wins. Lowercase.
const SAID: &[(&[&str], &str)] = &[
    (&["account sequence mismatch"], "Transaction sequence mismatch — another transaction is pending. Wait a few seconds and retry."),
    (&["insufficient funds", "cannot afford"], "Insufficient funds. Check the balance of the account that pays."),
    // Charge: `NewInsufficientChargeError`.
    (&["insufficient charge", "required charge of"], "Insufficient charge. It builds up by 1 a block and any charged action empties it: wait, then send again."),
    // Power: `NewPlayerPowerError`.
    (&["is offline due to power", "player offline due to power"], "The player is OFFLINE: it draws more power than it has. Switch structs off or add power before anything else."),
    (&["cannot handle new load requirements", "player capacity exceeded"], "Not enough spare power for this struct. Free some, or add capacity (structs_intel power_forecast shows the gap)."),
    (&["is halted"], "The player is halted: the chain takes no action from it now."),
    // The daily steps and proofs.
    (&["solved_today"], "Today's step is already done. The next one opens at 00:00 UTC."),
    (&["under_raid"], "A visiting fleet is at the planet: no mine or refine proof is taken until it leaves. A finished proof keeps until 00:00 UTC."),
    (&["work failure", "proof_rejected"], "The chain refused the proof: the job had changed, or it came too early. Start it again; the open job is read fresh."),
    (&["has_ore"], "The planet still has ore. A new planet can be explored only once this one is mined out."),
    (&["queue_full"], "The planet's queue of visiting fleets is full. Pick another target, or wait for one to leave."),
    // Power offers.
    (&["not_rate_capacity_multiple"], "The power must be a whole number of the offer's steps (its rateCapacity). structs_intel market shows each offer's step."),
    (&["no_whole_increment_in_range"], "No rental would fit: the offer's smallest and largest contract hold no whole step of its rateCapacity between them."),
    (&["provider_closing"], "The offer is being closed by its owner: it takes no new, longer or larger rentals."),
    (&["reserve_set_aside"], "The offer is on hold: the chain has set its reserve aside, so it takes no new, longer or larger rentals."),
    (&["source_destination_match"], "That power cannot land on the station it comes from. Pick another station."),
    // Places and targets.
    (&["already has a struct on that slot", "occupied"], "That slot is taken. Pick a free one (structs_intel slot_map)."),
    (&["doesn't have that slot available", "invalid location", "invalid_location", "cannot exist in ambit"], "Invalid location — the slot or ambit is not valid for this struct."),
    (&["invalid target", "target struct ("], "Invalid target — it is out of this weapon's reach, hidden, blocked or already destroyed (structs_intel valid_targets)."),
    (&["has no play permission"], "No play permission. With no \"on <target>\" in the message, the acting struct is usually destroyed or not yours."),
    (&["invalid signature"], "Invalid signature — the transaction signature was rejected. Retry; if it persists the signing key or account sequence may be wrong."),
    (&["out of gas"], "The transaction ran out of gas. Send it again; if it repeats, split it into smaller ones."),
    // The guild service.
    (&["guild api requires login", "authentication_error", "login required"], "Guild API requires login. Sign in to the Structs app, then retry — the MCP shares the webview's session."),
    (&["guild api http error", "guild api read error"], "Guild API unreachable. Check your network or the configured guild_api URL in settings."),
    (&["guild api 404"], "Guild API: resource not found (the ID may not exist or the index isn't built yet)."),
    (&["guild api 5"], "Guild API server error. The backend may be overloaded."),
    (&["not found"], "Not found. It may not exist yet, or it was destroyed."),
];

/// Whether `word` stands in `text` on its own: `stale` is not in `stalemate`,
/// and `occupied` is not in `unoccupied`.
fn stands_in(text: &str, word: &str) -> bool {
    text.match_indices(word).any(|(i, _)| {
        let edge = |c: Option<char>| c.is_none_or(|c| !c.is_ascii_alphanumeric());
        let ends = |c: Option<char>| !c.is_some_and(|c| c.is_ascii_lowercase() || c == '_') || !word.ends_with(|c: char| c.is_ascii_alphabetic());
        edge(text[..i].chars().next_back()) && ends(text[i + word.len()..].chars().next())
    })
}

/// Translate opaque chain error messages into actionable human-readable messages.
/// The original always follows, so nothing it named is lost.
pub fn translate_error(error: &str) -> String {
    if let Some(said) = crate::mcp::depots::said_by_chain(error) {
        return format!("{said} Original: {error}");
    }
    let lower = error.to_lowercase();
    match SAID.iter().find(|(any, _)| any.iter().any(|w| stands_in(&lower, w))) {
        Some((_, said)) => format!("{said} Original: {error}"),
        None => error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn starts(raw: &str, want: &str) {
        let t = translate_error(raw);
        assert!(t.starts_with(want), "{raw} -> {t}");
        assert!(t.ends_with(raw), "the original is kept: {t}");
    }

    #[test]
    fn the_chains_own_sentences_are_understood() {
        starts("Broadcasting transaction failed with code 1200 (codespace: structs). Log: struct type (14) required charge of 2 for activate, but player (1-9) only had 0", "Insufficient charge");
        starts("player (1-9) is offline due to power", "The player is OFFLINE");
        starts("player (1-9) cannot handle new load requirements (required: 500, available: 20)", "Not enough spare power");
        starts("struct (5-1) is solved_today but must be next_window for activate", "Today's step is already done");
        starts("agreement: not_rate_capacity_multiple", "The power must be a whole number");
        starts("the planet (2-1) already has a struct on that slot", "That slot is taken");
        starts("provider (10-4) not found", "Not found");
    }

    #[test]
    fn a_number_alone_is_never_guessed_at() {
        for raw in ["failed with code 70 (codespace: x)", "code 6", "something novel", "an unoccupied berth"] {
            assert_eq!(translate_error(raw), raw);
        }
    }
}
