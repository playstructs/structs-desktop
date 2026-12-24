use rmcp::model::{GetPromptResult, Prompt, PromptMessage, Role};
use std::collections::HashMap;

pub fn list() -> Vec<Prompt> {
    vec![
        Prompt::new(
            "getting_started",
            Some("Guided first session for a BRAND-NEW player: explore, build, mine, refine — the agent is the tutorial."),
            None,
        ),
        Prompt::new(
            "structs_first_session",
            Some("Orientation for a new Structs commander. Checks dashboard, identifies priorities."),
            None,
        ),
        Prompt::new(
            "structs_game_loop",
            Some("One tick of the game loop: dashboard, assess, plan, execute, verify."),
            None,
        ),
        Prompt::new(
            "structs_state_assessment",
            Some("Deep analysis: power, threats, economy, fleet. Risk ratings per category."),
            None,
        ),
        Prompt::new(
            "structs_combat_planning",
            Some("Plan a combat operation: scout, simulate, recommend attack/wait/abort."),
            None,
        ),
        Prompt::new(
            "structs_threat_check",
            Some("Threat assessment using Guild API history: planet_history + valid_targets."),
            None,
        ),
        Prompt::new(
            "structs_market_check",
            Some("Power market summary: providers, agreements, capacity-rental recommendation."),
            None,
        ),
    ]
}

/// The skill a prompt is now written in, so clients without the skills
/// extension read the same text.
fn skill_for(prompt: &str) -> Option<&'static str> {
    Some(match prompt {
        "getting_started" | "structs_first_session" => "structs-getting-started",
        "structs_game_loop" | "structs_state_assessment" => "structs-game-loop",
        "structs_combat_planning" | "structs_threat_check" => "structs-raid-ops",
        "structs_market_check" => "structs-energy-economy",
        _ => return None,
    })
}

pub fn get(name: &str, _arguments: Option<HashMap<String, String>>) -> Result<GetPromptResult, String> {
    let body = skill_for(name).and_then(crate::mcp::skills::body).ok_or_else(|| format!("Unknown prompt: {name}"))?;
    Ok(GetPromptResult::new(vec![PromptMessage::new_text(Role::User, body.to_string())]))
}
