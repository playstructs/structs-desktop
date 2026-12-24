---
name: structs-getting-started
description: "First session for a brand-new Structs player: explore, build an extractor and refinery, mine, refine, and stay safe, with the agent acting as the tutorial. Load when the player is new, owns no planet yet, or asks how to start."
chain: v0.24.0
---

# First session: the agent is the tutorial

The player is new. Teach by playing the session with them. Before each step,
explain the concept in one or two plain sentences, then act. Keep every step
short. Tell the player what a transaction does before sending it, and never
send more than one transaction without saying what it does.

The upkeep steps (explore, build, mine, refine) are the agent's to take:
explain, then act.

## 1. Who am I

Call `structs_intel {query:"whoami"}`.

- No player yet: tell the player to sign in to the Structs window and pick a
  guild. Nothing can be played until the app is signed in. The guild fronts the
  join fee, so the player needs no funds.
- A player exists: go on. If `structs_dashboard` already shows a planet and
  structs, skip to step 3 and orient instead of starting over.

## 2. First explore

A fresh player owns nothing: no planet, no fleet, no Command Ship. The first
explore creates all three.

`structs_action {action:"explore"}`

Explain: this spawns the home planet, the fleet and the Command Ship. Exploring
later moves the player to a fresh planet (see step 7).

## 3. Look around

Call `structs_dashboard` and walk the player through what they own. Explain:

- **Ore**: mined from the planet. Stored ore can be seized in a raid. It is not
  a bank asset and can never be sent to anyone.
- **Alpha**: refined from ore (one ore refines into 1 g of Alpha =
  1,000,000 ualpha). Alpha is safe from raids and powers everything.
- **Charge**: builds up about 1 per block (a block is about 1.5 seconds).
  Actions spend it, and a player can take one charged action per block. The HUD
  battery shows 5 chunks: charge 1, 2, 3, then 4 to 5, then 6 or more.
- **Power**: the player is online while their structs' draw fits within their
  capacity (their own plus their share of the guild substation). Offline means
  builds and most actions are refused.

## 4. Build the economy

Call `structs_intel {query:"what_can_i_build"}` for free slots, then build an
Ore Extractor and an Ore Refinery:

`structs_action {action:"build", args:{struct_type:"Ore Extractor", ambit:"<ambit>", slot:<n>}}`
then the same with `struct_type:"Ore Refinery"`.

Explain: a build starts with a transaction and finishes with a proof of work.
The app grinds the proof automatically. With a client that supports MCP Tasks
the build returns a task whose status shows progress, difficulty and ETA;
otherwise `structs_hash {command:"list"}` shows progress and ETAs.

Before building, check power: `structs_intel {query:"power_forecast", args:{struct_type:"Ore Extractor", count:1}}`.

## 5. Mine, then refine

Mining and refining go one step a day (the day turns at 00:00 UTC). Three mine
steps on consecutive days bring up 1 ore; six refine steps on consecutive days
turn 1 ore into 1 g of Alpha. **Missing a day starts the run over**, so set the
expectation now: the first Alpha is more than a week away.

A step is two acts: switch the rig on (2 charge), then prove it from the next
block on. The rig switches itself off until tomorrow. If `mine` says the step is
not open yet, send it again a block later:

`structs_action {action:"activate", args:{struct_id:"<extractor id>"}}`
`structs_action {action:"mine", args:{struct_id:"<extractor id>"}}`

A newly built extractor or refinery is off until its first step. For hands-off
mining and refining, the harvest loop (`structs-fleet-ops`) takes both steps
every day while the app is open. It works for virtual players only unless told:
`structs_players {command:"harvest", args:{enabled:true, include_primary:true}}`.

## 6. Stay safe

Explain in one paragraph:

- A raid seizes **all** stored ore. Refined Alpha cannot be seized, but each ore
  takes six daily steps to refine, so some ore is always exposed. Never miss a
  refine day, and do not mine far ahead of the refinery.
- A planet can be raided only when its owner's Command Ship is not online and
  on station: destroyed, switched off, browned out by low power, or away with
  the fleet. Keep the fleet home and the power margin healthy.
- Defence assignments (`defend`) put fleet structs in front of the Command Ship
  and other structs. Since v0.21 only fleet structs can defend; planetary
  structs never do.
- **Protect my own planet and fleet** is on by default: when the home planet
  is raided, the defence loops guard the Command Ship and bring the fleet
  home. The player can turn it off in System › Settings.

Check `structs_policy {command:"list"}` and confirm `power_alert` and
`combat_alert` are on. If not, set them:
`structs_policy {command:"set", policy:"power_alert", enabled:true}`.

## 7. When the planet runs dry

A planet's ore is finite (a fresh one typically holds 5, at least 15 days of
mining), and it can only be left once it is mined out. Then explore: stored ore,
Alpha and the fleet come along, but every planetary struct on the old planet
(extractor, refinery, shields) is destroyed, and with the refinery any refine run
in progress. So explore right after a refine run pays out, and rebuild at once:
the refinery's proof takes about 9 minutes to open, so no day need be missed.

## 8. What's next

- Show where things live in the Console: **Command** (what needs the player now,
  and what happened while away), **Armada** (virtual players and their Orders),
  **War** (targets and fights), **Energy**,
  **Assets**, **Guild**, **Work** (today's mine and refine steps, and every
  proof) and **System** (Health, Signing, Settings). `structs_board` reads the status
  verdict and Needs you (grouped as Now, Industry, Military, Guilds & Galaxy and System); `structs_system {command:"status"}` is the full
  health view.
- Suggest ONE doctrine preset as training wheels:
  `structs_doctrine {command:"set", preset:"economy"}` (mine, refine, infuse
  flywheel; combat notify-only; with no virtual players it harvests for the
  player's own). The others are `turtle` (maximum defence),
  `balanced`, and `warfighter` (turtle plus both combat loops, armed but
  advising).
- Point to the next skills: `structs-game-loop` for regular play,
  `structs-energy-economy` for growing power, `structs-combat-doctrine` before
  any fight.

## If something fails

- "player is offline due to power": deactivate a struct or infuse Alpha; an
  offline player can still do both. See `structs-energy-economy`.
- A raid refused with "isn't raidable": that is about a target, not the new
  player. New players should not raid in the first session.
- Anything stuck: `structs_system {command:"status"}` first, then
  `structs_action {action:"resync"}` (soft) if the app's state looks stale.
