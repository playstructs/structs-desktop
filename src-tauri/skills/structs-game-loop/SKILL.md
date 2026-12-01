---
name: structs-game-loop
description: "One tick of Structs play (dashboard, assess, plan, execute, verify) and how the agent behaves under the player's AUTHORITY level (Advisor, Copilot, Commander, Autonomous). Load at the start of any regular play session, before acting on the player's behalf, or when a call comes back as a question, Held, or Not done."
chain: v0.23.0
---

# One tick of play

Run this loop each turn. One tick = one highest-priority action, executed and
verified, then a short report.

1. **CHECK.** `structs_dashboard`. It shows the player's state, power,
   structs, fleet, running hash tasks, resources, the current **authority
   line**, and running tasks.
2. **ASSESS** each dimension:
   - Power: load vs capacity, margin, risk of going offline.
   - Economy: ore pipeline (mining, refining, Alpha), idle extractors or
     refineries, planet ore remaining.
   - Military: fleet on station or away, Command Ship online, struct health,
     threats (`structs_events {threats_only:true}`).
   - Operations: running proofs and ETAs, queued builds, charge.
   For a deep review with risk ratings, follow [assessment.md](assessment.md).
3. **PLAN** the single highest-priority action. Useful reads:
   `structs_intel {query:"what_can_i_build"}`, `{query:"economy_status"}`,
   `{query:"forecast"}` (the first block the chain will accept each build,
   mine, refine, raid), `{query:"preview", args:{action, args}}` (dry-run on a
   copy of the world).
4. **EXECUTE** through `structs_action` (or the tool the action belongs to).
5. **VERIFY.** Re-read the state, or `structs_events {category:"tx_settled"}`
   for the receipt. A long action (mine, refine, build, raid, a sequence)
   returns an MCP task on clients that support Tasks: read its status instead
   of polling.
6. **REPORT** what was decided and why, in a line or two, and the next action.

Priority order when several things need doing: a live raid on us (see
`structs-raid-ops`) > Command Ship down or offline > power about to go
offline > idle economy > expansion.

## Authority: how much the agent runs

The player sets how much the agent decides alone. The dashboard shows it, and
so does `structs_policy {command:"authority", config:{action:"show"}}`.

| Level | The agent does alone | The call becomes a question about |
|---|---|---|
| Advisor | nothing that changes state | every change |
| Copilot | upkeep: mining, refining, building, moving, economy loops; spends Alpha within the daily allowance (default 50 g) | raids, attacks, combat loops, fleet changes, guild actions |
| Commander | Copilot's, plus attacks and raids on bots (accounts that granted another player full control), fleet changes | fighting human players, guild actions, spends over the allowance |
| Autonomous (default) | everything the safety gates allow | nothing; it reports |

Levels can differ per area: economy, combat, fleet, guild, comms (chat:
posting asks at Copilot and below; moderation asks below Autonomous). Reads are never
gated.

### Rules

- **The server enforces authority. Just make the call.** A gated call comes
  back as a question to the player (an elicitation form in the client, or a
  Team Ops dialogue). Do NOT also ask in chat.
- **"Not done: the player said no…"**: drop it. Do not retry unless the player
  asks for it.
- **"Held…"**: the question budget (default 3 per hour) is spent. Carry on
  with what the agent may decide alone; the held action is not done.
- **"Yes, and stop asking me about this"** retires that question; later calls
  of the same kind go through.
- **Protected targets are refused outright.** No question is asked; pick
  another target.
- **Never ask mid-fight.** Inside a raid or a defence the agent makes every
  call itself: what to shoot, push or pull back, when to start the proof.
- **Visibility replaces permission.** Decisions the agent takes alone are
  written to the player's event feed. Act, then report briefly what was
  decided and why ("Raided 2-7354: a bot, 66 ore stored, no defenders").
- **Native loops are separate.** auto_raid, auto_response and the economy
  loops run under their own settings and hourly caps (`structs-fleet-ops`);
  authority gates what the agent starts through tool calls.

### Changing the level

- Show: `structs_policy {command:"authority", config:{action:"show"}}`.
- Suggest a change (at most once a day):
  `structs_policy {command:"authority", config:{action:"suggest", level:"commander", area:"combat", reason:"You approved my last 10 raids on bots."}}`.
  Raising asks the player; lowering applies immediately.
- Set: `structs_policy {command:"authority", config:{action:"set", document:{…}}}`
  can only lower. The agent can never raise its own level or limits.
- Suggest lowering after losses ("I lost 2 fleets this week. Take combat back
  to Copilot?"); suggest raising only on a record of approvals.

## Standing orders vs one-off actions

Prefer a standing order over repeating the same action every tick:

- Economy loops (harvest, build, infuse, sweep, replication) live in one
  versioned document: `structs_policy {command:"orders", config:{action:"show"}}`.
  Change it with `{action:"check", document}` then `{action:"apply", document}`.
  `{action:"halt"}` stops every economy loop at once; `{action:"resume"}`
  restores them.
- Combat rules of engagement live in `structs_doctrine`
  (`{command:"show"}`, `{command:"tick"}` for the next move within the
  mandate: retreat > defend > attack > hold).

## When something seems off

`structs_system {command:"status"}` first: loop health, tx success, watchdog,
and the combat autonomy block. A combat loop in `advise` reads as healthy but
fires nothing (`WILL_NOT_FIRE`). Then `structs_system {command:"tx"}` for
recent failures and `{command:"logs", component:"…"}` for detail. Use
`structs_action {action:"resync"}` (soft) only when the app's state is stale.

## Pacing facts

- One charged action per player per block, and at most 5 free transactions per
  address per block. Space actions about a block apart.
- Charge regenerates about 1 per block. A weapon costs 3 or 5; a build costs 1.
- Completing a proof costs no charge.
- A timed-out signing call may still have landed: re-read the balance or
  state before retrying.
