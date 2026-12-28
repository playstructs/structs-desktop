---
name: structs-getting-started
description: "Teach a first turn or resume a returning player safely. Check identity, authority and pending work before exploring, building, mining or refining."
chain: v0.24.0
---

# Start together

Ask which decisions the player wants to make and who signs. Default to
read-only coaching. Follow `structs-game-loop` for the mandate. `ask_first`
requires approval for each write and signature, even the first explore or build.
A preview is never permission. Explain one step at a time, then pause for
a human move or verify the approved action before continuing.

## 1. Resume first

Read `structs_intel {query:"whoami"}`, `structs_dashboard`, active Orders
(`structs_policy {command:"orders", config:{action:"status"}}`), running proofs
(`structs_hash {command:"list"}`) and recent `structs_events {category:"tx_settled"}`.
Match the chain, player ID, address and signer to the human's intent. Check
their latest moves, planet, rigs, daily slots, attempts and pending receipts.

- Missing or conflicting identity? Stop. Have the player check the active
  account, sign-in and guild. A failed read cannot establish a new account.
  Only create a player with consent for that account and its public record.
- Existing planet? Continue at step 3. Resume work on the same attempt,
  including a Refinery near payout. An empty deposit still belongs to a
  planet. Replacement destroys its structures and progress.
- Confirmed new player with no planet and no explore pending? Continue below.

Before mining, inspect `structs_policy {command:"list"}` as well as
Harvest. The separate `auto_refine` policy defaults on and can activate
a Refinery and submit a step after the primary mines, even with Harvest off.
If the human keeps signatures, pause here until they approve disabling it.
Verify both settings and any pending tasks.

## 2. First explore

`structs_action {action:"explore"}` creates the home planet, fleet and
Command Ship. Confirm all three on chain. If the result is uncertain, reconcile
the receipt and current player before trying again.

## 3. Look around

Call `structs_dashboard` and walk the player through what they own. Explain:

- **Ore**: mined from the planet. Stored ore can be seized in a raid. It is not
  a bank asset and can never be sent to anyone.
- **Alpha**: refined from ore (one ore refines into 1 g of Alpha =
  1,000,000 ualpha). Alpha is safe from raids and powers everything.
- **Charge** is `max(0, height − lastAction)`. A charged action resets it.
  Actions spend it, and a player can take one charged action per block. The HUD
  battery shows 5 chunks: charge 1, 2, 3, then 4 to 5, then 6 or more.
- **Power**: the player is online while their structs' draw fits within their
  capacity (their own plus their share of the guild substation). Offline means
  builds and most actions are refused.

## 4. Build the economy

Read `structs_intel {query:"what_can_i_build"}` and
`structs_intel {query:"power_forecast", args:{struct_type:"Ore Extractor", count:1}}`.
Check occupied slots and builds in progress. A built, idle rig may have no
active job. Skip what exists. Protect the home Command Ship. With 75 W
already drawn and 500 W per active rig, **575 W** supports one rig at a time
and **1,075 W** supports both. Include other loads before promising either.

Build the missing Ore Extractor first when starting without stored ore.
For stored ore, prioritize a missing Ore Refinery. Confirm power, free slot
and the player's choice before committing it.

`structs_action {action:"build", args:{struct_type:"Ore Extractor", ambit:"<ambit>", slot:<n>}}`
starts a build and proof. Use `"Ore Refinery"` for the other building.
Get authority for the eventual signed completion before starting. Track
the MCP task or `structs_hash {command:"list"}`, then verify the built rig.

## 5. Mine, then refine

Earn one step of each kind per player per UTC day. Three consecutive mining
days produce 1 ore. Six consecutive refining days produce 1 g of Alpha in
the vault. A missed day breaks that run. Starting empty, the third mining
day can also be the first refining day. The earliest first payout is day 8.

1. Recheck today's slot and input. If credited, stop. Resume a live attempt
   without activating again. Each new activation costs 2 charge and holds
   500 W. Use `structs_action {action:"activate", args:{struct_id:"<rig id>"}}`
   only after checking power and the signing mandate.
2. Verify activation on chain. From the next block, check the same attempt,
   challenge, eligibility and time left before 00:00 UTC.
   `structs_action {action:"mine", args:{struct_id:"<extractor id>"}}`
   or `refine` starts work that can sign. Approval must cover the completion.
   The player can keep signatures by having you coach instead.
3. Confirm the committed result, credited step, any payout and released
   power before switching on the other rig. With 575 W, mine first on day 3,
   verify the stored ore and switch to refining. Prefer a run near payout
   when time is short. While a visitor blocks submission, protect the active
   attempt and check again when clear. See `structs-proof-of-work`.

Recurring Harvest is a separate decision. Check which Replicants it covers,
whether it includes the primary and whether it can replace planets before
proposing it. A single day's approval covers no recurring Orders.

## 6. Stay safe

Explain in one paragraph:

- A raid seizes **all** stored ore. Refined Alpha cannot be seized, but each ore
  takes six daily steps to refine, so some ore is always exposed. Never miss a
  refine day, and do not mine far ahead of the refinery.
- A visiting fleet can start a raid. A successful proof needs exposure.
  Keep the Command Ship online and at home. Watch for a siege, low power
  and sorties that leave home unprotected.
- Defence assignments (`defend`) put fleet structs in front of the Command Ship
  and other structs. Only fleet structs can defend; planetary
  structs never do.
- **Protect my own planet and fleet** is on by default: when the home planet
  is raided, the defence loops guard the Command Ship and bring the fleet
  home. The player can turn it off in System › Settings.

Read `structs_policy {command:"list"}`. Explain any gaps in power and combat
alerts. Ask before changing settings.

## 7. When the planet runs dry

Replacement exploration requires an online player, a depleted planet and
the fleet home. Stored ore, Alpha and fleet travel with you. Every planetary
struct, generator fuel investment and unfinished refine run is lost. Show
that inventory, the next payout and the rebuild plan. Wait for explicit
approval. Consider finishing the run and checking the remaining UTC window
before moving.

## 8. What's next

- Show where things live in the Console: **Command** (what needs the player now,
  and what happened while away), **Armada** (virtual players and their Orders),
  **War** (targets and fights), **Energy**,
  **Assets**, **Guild**, **Work** (today's mine and refine steps, and every
  proof) and **System** (Health, Signing, Settings). `structs_board` reads the status
  verdict and Needs you (grouped as Now, Industry, Military, Guilds & Galaxy and System); `structs_system {command:"status"}` is the full
  health view.
- Let the player choose a next goal. A doctrine preset can enable several
  Orders together. For example, `economy` can harvest, sweep Alpha to the
  primary and stake it. Discuss each effect separately.
- Point to the next skills: `structs-game-loop` for regular play,
  `structs-energy-economy` for growing power, `structs-combat-doctrine` before
  any fight.

## If something fails

- Offline? Protect active runs and defence. Compare safe load reductions
  before proposing any spend. See `structs-energy-economy`.
- A raid refused with "isn't raidable": that is about a target, not the new
  player. New players should not raid in the first session.
- Anything stuck: `structs_system {command:"status"}` first, then
  `structs_action {action:"resync"}` (soft) if the app's state looks stale.
