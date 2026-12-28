---
name: structs-raid-ops
description: "Scout, defend or plan raids in Structs. Distinguish entry, queue position, proof eligibility and combat authority. Check recall, raid loops, Patrol and guild rallies."
chain: v0.24.0
---

# Raid operations

Start read-only. A preview is never permission. Use `structs-game-loop`
to verify the player, signer, allowed targets, friendly exclusions, home
risk, loss limit and retreat conditions. With `ask_first`, confirm each
write and signature. Alert the human immediately when threatened. Without a mandate
offer a decision and leave the move to them. Require specific approval for
autonomous combat and separate permission for rally messages and claims.

Read `structs-combat-doctrine` for shots and [reference.md](reference.md)
for status codes and loops.

## What makes a planet raidable

A raid seizes **all** of the target's stored ore. Refined Alpha cannot be
seized. A planet's raid clock (`blockStartRaid`) arms only when **a raiding
fleet is present AND the owner's Command Ship is not online and on station**:

- destroyed in combat;
- switched off (owner overload by itself leaves its online flag unchanged),
- away with the fleet (every sortie opens your own planet for the whole trip).

## Four separate decisions

1. **Scout.** Check stored ore, home exposure, shooter reach and live
   defenders. An overloaded defender can shed load.
2. **Enter.** At a foreign destination check movement readiness and
   `locationListCount < 1 + locationListExtra`. At capacity, wait outside.
   A visitor behind the front fleet must wait for promotion.
3. **Prove.** Only the front raider can finish. Check the fleet ID, live
   raid clock, job status, challenge, first legal height, shield and limit.
   Exposure alone guarantees nothing. Requery after queue or shield changes.
4. **Authorize.** Confirm the exact sortie, participating accounts,
   allowed shots and eventual proof signature. Check protection lists
   and diplomacy. Abort on a stale order, human stop or changed target.

## An approved siege

1. Fly the raider to the target: primary `structs_action {action:"move_fleet", args:{destination:"<planet id>"}}`;
   a virtual player `structs_players {command:"act", player, action:"fleet_move", args:{fleet_id, destination_id}}`.
   Arriving starts the raid record (`initiated`) at once, and leaves your own
   planet open until the fleet is home. Do not fly unless you can kill the
   Command Ship or the window is already open.
2. Strip same-ambit blockers, then kill the Command Ship (`structs_strike`,
   re-invoked each charge cycle). Status goes `initiated` → `shieldsVulnerable`.
3. Start the raid proof the moment the clock arms:
   `structs_action {action:"raid", args:{target_id:"<planet id>"}}` (primary) or
   `act {action:"raid", args:{fleet_id?, target_id}}` (virtual player). Its
   difficulty decays over a range set by the planet's **live** shield; every
   shield struct you destroy shortens it, every one the defender builds
   lengthens it (the app re-tunes the running proof).
4. On success (`raidSuccessful`) the ore moves and the fleet flies home.

The defender can still stop you: rebuilding their Command Ship (once its build
proof lands) closes the window until you kill it again; recalling their fleet
home clears the clock; exploring, possible only from a mined-out planet with the
fleet home, voids the raid (`demilitarized`: 0 ore, the defender keeps
everything and loses the old planet's structs).

## Recall home

Home recall bypasses visitor capacity, even with a full queue. Check the
fleet's movement readiness. Leaving the front of a foreign queue abandons
that raid. After return verify the fleet's location, the Command Ship's
online status, the hostile raid clock and work. A visitor can still block
production even if the clock resets.

## Sending one raider now

`structs_players {command:"raid", args:{target:"<player id or planet id>"}}`
sends one raider virtual player (a player whose profile grants raids; never
the primary) at the target immediately. The siege, the proof and the trip home
then run on their own, even with the autoraid loop off. On a client that
supports MCP Tasks it returns a task that narrates the expedition. Check
in-flight receipts and fleet location separately after cancellation. It is refused for our own team, Allies, Partners and
Protected players.

## Choosing a target

Score on stored ore × open window × weakness × Rival weight. Rules:

- Stored ore is the prize. Check it: `structs_intel {query:"query", args:{type:"player", id}}`
  (`gridAttributes.ore`). A player can mine at most 1 ore per 3 days and
  refine 1 every 6 days. Consider the burden of guarding a large haul.
- An idle defender can respond. Recheck the fleet after arrival.
- Check the raider can actually shoot into the target Command Ship's ambit
  (`structs_intel {query:"strike_options", args:{target}}`). Never send a
  raider with no viable shot.
- Send the raider carrying the least ore, with its Command Ship online.
- A failed attempt should cool that planet down before trying again.

## Defending a raid on us

The window is counted in blocks and set by the shield. Once the clock arms, the
first block a raid proof can land is 18 at shield 25, 62 at 125, 101 at 225 and
151 at 325: about 30 s, 1.5 min, 2.5 min and 4 min at 1.5 s a block. React on
`raid_status: initiated` or `shieldsVulnerable`. Use only authorized responses.

In order of value per transaction:

1. **Fleet away?** A ready fleet can recall. Verify the clock after return.
2. **Command Ship offline?** Check power and consider reactivation.
3. **Target the raider's Command Ship.** Check counter risk, simulate
   with `dry_run:true` and act only within the loss budget. A new visitor
   can take the front position after a kill.
4. **Command Ship destroyed?** Compare the current raid opening with the
   rebuild window. At range 160 the first legal build proof is 93 blocks
   after build start, plus any delay in starting, solving and inclusion.
   Check **Rebuild losses** before starting a duplicate.
5. Exploring voids the raid and keeps all stored ore, but the chain allows it
   only when the planet has **no ore left to mine**, the fleet is home and the
   player is online. It costs every planetary struct and any refine run in
   progress. Obtain explicit approval for those losses.

No mine or refine step can be submitted while any raider is at the planet,
shields up or not, so ore cannot be refined away mid-raid. A proof already found
can still be used on the same live attempt before 00:00 UTC if the
blocker clears. Missing the window breaks the run. Destroying the extractor or refinery also wipes its
run, up to five days of refining. Ore is defended by winning, by recalling the
fleet, or by exploring from a mined-out planet.

Check `structs_players {command:"autoresponse"}` before changing Orders.
In `advise` the shot plan waits as a Needs-you row. Review protection lists
before arming. Allies, Partners and Protected players are skipped during
offensive selection, but Response can fight any attacker. Check
`structs_system {command:"status"}` for `WILL_NOT_FIRE` in advise mode.
For the primary's own planet, Defend and Response act only
while **Protect my own planet and fleet** is on (the default; see
`structs-combat-doctrine`).

## Rallying the guild

A raid on a guild-mate is a guild matter. The guild's own room (members only,
never the planet's public room, which the raider can read) carries the
**rally**, and every member gets it as a Needs-you row offering what they can
do:

- `structs_comms {command:"guild"}`: the ladder (who may post a rally, direct
  the Cluster, publish the War plan, by on-chain rank), your rights, open
  rallies with their tallies, and the claim.
- `structs_comms {command:"rally", rally:{planet, member?, attacker?, fleet?, home?, asks?:["raid","contribute","watch"], direct?}, body?}`:
  post one (refused below the ladder's rank; `raid` needs the raider's
  `home`; `direct` also sends it to the raided member).
- Answers: **Defending** is posted when your fleet comes home while a rally
  names your planet; **Raiding** is the claim; **Contributing** and **Can't**
  are given by hand (`{command:"rally_answer", event_id, key:"contributing"|"cant"}`).
  The tally counts members only and names only those who acted.
- `{command:"rally_claim", event_id}` claims the raider's home: the first claim
  coordinates guild members. It cannot reserve a chain slot. Recheck live
  capacity and authorization before dispatch. `on:false` releases the claim.

When the raid ends the rally closes with its payoff, one GUILD line in the
guild's Log.

## Threat check

1. `structs_dashboard` for owned planets.
2. Per planet: `structs_intel {query:"planet_history", args:{planet_id, window_minutes:60}}`.
3. `structs_intel {query:"raid_readiness", args:{only_gaps:true}}`: ambits our
   fleets cannot answer.
4. `structs_events {threats_only:true, team:true, wait_secs:55}`: a blocking
   under-attack detector.
5. Conclude per planet: quiet / active / contested, the top hostile actor, and
   one defensive or offensive action. If the guild service is unreachable, say
   so and fall back to local reads (`economy_status`, `what_can_i_build`).

## Planning an attack (attack / wait / abort)

Scout (`structs_intel {query:"scout", args:{location_id}}`), simulate the key
shots, count the charge race both ways, and weigh what we expose: stored ore
at home, our planet open while the fleet is away, no fleet builds while away.
Recommend one of attack (with the exact sequence), wait (with the condition to
watch for), or abort.
