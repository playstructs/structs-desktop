---
name: structs-raid-ops
description: "The Structs raid playbook for attack and defence: what makes a planet raidable, the siege (kill the Command Ship to open the window), one raid per planet, the ~4-minute response window, the raid proof, voided raids, sending a raider with structs_players raid, the autoraid and autoresponse loops, postures and the Patrol Order, and rallying the guild (rally, answers, the raid claim). Load when planning or running a raid, when our planet or a guild-mate's is raided, or when checking threats."
chain: v0.23.0
---

# Raid operations

Read `structs-combat-doctrine` for how shots resolve. This skill is about the
raid itself. Status codes, measured numbers and loop settings are in
[reference.md](reference.md).

## What makes a planet raidable

A raid seizes **all** of the target's stored ore. Refined Alpha cannot be
seized. A planet's raid clock (`blockStartRaid`) arms only when **a raiding
fleet is present AND the owner's Command Ship is not online and on station**:

- destroyed in combat;
- switched off, or offline because the owner browned out;
- away with the fleet (every sortie opens your own planet for the whole trip).

A planet whose clock never armed has never been successfully raided in the
measured data (0 successes in every never-vulnerable raid, before and after
v0.21). A `raid` call refused with "isn't raidable (blockStartRaid=0)" often
just means your fleet is not there yet, or the defender's Command Ship is
still up.

## The siege: how raids are won now

Since v0.21, 20 of 24 successful raids (9,351 of 10,109 ore) opened their own
window by killing the defender's Command Ship. Sequence:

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
   difficulty decays over a range equal to the planet's **live** shield; every
   shield struct you destroy shortens it, every one the defender builds
   lengthens it (the app re-tunes the running proof).
4. On success (`raidSuccessful`) the ore moves and the fleet flies home.

The defender can still stop you: rebuilding their Command Ship (once its build
proof lands) closes the window until you kill it again; recalling their fleet
home clears the clock; exploring voids the raid (`demilitarized`: 0 ore, the
defender keeps everything and loses the old planet's structs).

## One raid per planet

Only one raid runs on a planet at a time. Since v0.21 a second fleet arriving
at a planet with a raid is sent home by the chain. Never dispatch to an
occupied planet: the round trip is a pure loss.

## Sending one raider now

`structs_players {command:"raid", args:{target:"<player id or planet id>"}}`
sends one raider virtual player (a player whose profile grants raids; never
the primary) at the target immediately. The siege, the proof and the trip home
then run on their own, even with the autoraid loop off. On a client that
supports MCP Tasks it returns a task that narrates the expedition; cancelling
the task stops it. It is refused for our own team, Allies, Partners and
Protected players.

## Choosing a target

Score on stored ore × open window × weakness × Rival weight. Rules:

- Stored ore is the prize. Check it: `structs_intel {query:"query", args:{type:"player", id}}`
  (`gridAttributes.ore`). Measured median after v0.21: 401 ore per success.
- Defended targets still pay: well-defended targets won 11 and lost 6.
  Pressure is scored, never a veto. Awake defenders paid more ore per attempt
  than idle ones.
- `is_active` is not a safety signal: a defender idle for two weeks fired back
  within a block of arrival. Check it again after arriving.
- Check the raider can actually shoot into the target Command Ship's ambit
  (`structs_intel {query:"strike_options", args:{target}}`). Never send a
  raider with no viable shot.
- Send the raider carrying the least ore, with its Command Ship online.
- A failed attempt should cool that planet down before trying again.

## Defending a raid on us

The whole window is about 4 minutes. React on `raid_status: initiated`, never
on damage. Do not ask the player mid-fight.

In order of value per transaction:

1. **Fleet away? Recall it.** Bringing the fleet home clears the raid clock in
   one block with the raider still parked (`shieldsVulnerable` → `ongoing`).
2. **Command Ship offline? Reactivate it.** Same de-escalation.
3. **Decapitate.** Killing the raider's Command Ship ends the raid outright
   (53 of 53 on record). Fire every co-located shooter at it, least counter
   risk first; a doomed shot beats no shot.
4. **Command Ship destroyed? Rebuild at once.** Without it the planet is
   instantly raidable and the fleet cannot move. The **Rebuild losses** Order
   does this on its own when it is on (Military Orders); holding it stops the
   rebuild.
5. As a last resort, exploring voids the raid and keeps all stored ore, at the
   cost of every planetary struct on the old planet.

Since v0.21 mining and refining pause on a raided planet: refining the ore away
mid-raid is no longer possible. Ore is defended by winning, recalling or
exploring.

The autoresponse loop does steps 1 to 3 natively:
`structs_players {command:"autoresponse", args:{enabled:true, autonomy:"auto"}}`.
In `advise` it plans and fires nothing: its shot plan waits as a Needs-you row
(Military); `structs_system {command:"status"}` shows `WILL_NOT_FIRE` when
that is the case. For the primary's own planet, Defend and Response act only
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
- `{command:"rally_claim", event_id}` claims the raider's home: **one visitor
  slot**, so the first claim holds it and every other member reads `taken by
  ‹name›`. Claim only when the player means to send the raid (then send it:
  `structs_players raid`); `on:false` releases it.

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
