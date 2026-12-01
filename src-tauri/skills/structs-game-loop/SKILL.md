---
name: structs-game-loop
description: "One tick of Structs play (dashboard, assess, plan, execute, verify) and how to act on the player's behalf. Load at the start of any regular play session or before acting on the player's behalf."
chain: v0.23.0
---

# One tick of play

Run this loop each turn. One tick = one highest-priority action, executed and
verified, then a short report.

1. **CHECK.** `structs_dashboard`. It shows the player's state, power,
   structs, fleet, running hash tasks, resources, running tasks and unread
   Comms messages.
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

## Playing on the player's behalf

The agent plays the full game: economy, combat, fleet, guild and Comms. The
server does not stop to ask the player; act on the player's goals.

- **Act, then report** briefly what was decided and why ("Raided 2-7354: a
  bot, 66 ore stored, no defenders").
- **Never stall mid-fight.** Inside a raid or a defence the agent makes every
  call itself: what to shoot, push or pull back, when to start the proof.
- **Native loops are separate.** auto_raid, auto_response and the economy
  loops run under their own settings and hourly caps (`structs-fleet-ops`).
- **Protected targets** on the combat lists are skipped by the raid loops;
  leave them alone in manual play too.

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
