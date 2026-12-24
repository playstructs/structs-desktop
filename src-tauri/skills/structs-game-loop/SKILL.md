---
name: structs-game-loop
description: "One tick of Structs play (dashboard, assess, plan, execute, verify) and how to act on the player's behalf. Load at the start of any regular play session or before acting on the player's behalf."
chain: v0.24.0
---

# One tick of play

Run this loop each turn. One tick = one highest-priority action, executed and
verified, then a short report.

1. **CHECK.** `structs_dashboard`. It shows the player's state, power,
   structs, fleet, running hash tasks, resources, running tasks and unread
   Comms messages (`structs_comms {command:"rooms"}` says where, then
   `{command:"read", room:"#sn-corp"}`; answer with `send` or `reply`). Then `structs_board` (no arguments): the status verdict
   (OK · Degraded · Stopped), **Needs you** (the count, then each row with the
   room that answers it) and the Orders by room. A Needs-you row is something
   waiting on the player: a raid on us, an advise plan, a question, a join
   request, a rally, a War plan to adopt.
2. **ASSESS** each dimension:
   - Power: load vs capacity, margin, risk of going offline.
   - Economy: today's mine and refine steps (done, or still to do before 00:00
     UTC), the runs they belong to, stored ore, planet ore remaining.
   - Fleet: it is on station or away, Command Ship online, struct health,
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
offline > a mine or refine step that would miss the day > idle economy >
expansion.

## Where the player sees it

The Console has these rooms. Name them when you tell the player where to look:

| room | holds |
|---|---|
| **Command** | Now (needs you, the map, live raids, the day) · Since you left |
| **Armada** | Field (every virtual player) · Orders · Settings · Behaviours |
| **War** | Targets · Fights |
| **Energy** | the power grid, the market and what the player sells |
| **Assets** | what the player holds, and its History |
| **Guild** | the player's guilds, their people, power and diplomacy |
| **Work** | Proofs (today's mine and refine steps) · GPU · Running, and the Cluster |
| **Intel** | the galaxy, other players and telemetry |
| **System** | Health (the verdict and its parts) · Signing · Settings |

Words the player reads: ore is **seized** in a raid (the game's word for it); the
record of what moved is **History**; a guild is a **Rival**, an **Ally** or a
**Partner**; Patrol **hunts** a Rival guild first.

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

- The standing work is 14 **Orders**: Harvest, Build, Infuse, Sweep,
  Replicate, Cluster work, Cluster sign, Defend, Response, Raid, Patrol, Rebuild
  losses, Delegation and Damage control. `structs_policy {command:"orders", config:{action:"status"}}`
  reads each one's state (running · holding · blocked by ‹what›).
- Economy loops (harvest, build, infuse, sweep, replication) live in one
  versioned document: `structs_policy {command:"orders", config:{action:"show"}}`.
  Change it with `{action:"check", document}` then `{action:"apply", document}`.
  `{action:"hold", scope:"stand_down"}` holds six Orders (Defend,
  Response, Raid, Patrol, Build, Rebuild losses) so their charge is yours to
  spend; Harvest keeps running, at 2 charge a step. `{action:"halt"}` holds every Order, combat included;
  `{action:"resume"}` releases them.
- Combat rules of engagement live in `structs_doctrine`
  (`{command:"show"}`, `{command:"tick"}` for the next move within the
  mandate: retreat > defend > attack > hold). Each change to a combat Order
  saves a **doctrine version** (`{command:"versions"}`; `restore`/`undo` {v}).
  Before restoring one, `{command:"by_us"}` shows what each version would
  have sent at the moments we really sent, beside how those sends went.
- **Protect my own planet and fleet** is on by default: Defend guards the
  primary's Command Ship and Response recalls its fleet when its planet is
  raided. It is the player's setting (System › Settings); change it only when
  asked (`structs_doctrine {command:"set", protect_own}`).

## When something seems off

`structs_system {command:"status"}` first: loop health, tx success, watchdog,
and the combat autonomy block. A combat loop in `advise` reads as healthy but
fires nothing (`WILL_NOT_FIRE`). Then `structs_system {command:"tx"}` for
recent failures and `{command:"logs", component:"…"}` for detail. Use
`structs_action {action:"resync"}` (soft) only when the app's state is stale.

## Pacing facts

- One charged action per player per block, and at most 5 free transactions per
  address per block. Space actions about a block apart.
- Charge regenerates about 1 per block. A weapon costs 3 or 5, switching a
  struct on 2, a build 1.
- Completing a proof costs no charge.
- A timed-out signing call may still have landed: re-read the balance or
  state before retrying.
