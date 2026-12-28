# Raid reference

## raid_status values

| status | meaning |
|---|---|
| `initiated` | a raider is present; the clock has not armed (the defender's Command Ship is still up) |
| `shieldsVulnerable` | clock armed, recheck the front fleet and live work before completion |
| `ongoing` | was vulnerable, then the defender closed the window (recalled the fleet, reactivated or rebuilt the Command Ship) |
| `raidSuccessful` | the proof landed; ore seized; the raiding fleet flies home |
| `attackerDefeated` | the raider's Command Ship was destroyed |
| `attackerRetreated` | the raiding fleet left |
| `demilitarized` | the defender explored to a new planet mid-raid: raid void, 0 ore seized |

A planet with no Command Ship at all goes straight to `shieldsVulnerable` on
the raider's arrival, with no `initiated` phase.

Match the `fleet_id` of a status row against the active raid before believing
it.

## Planning windows

- From `shieldsVulnerable`, the first block a proof can land follows the shield:
  18 at 25, 40 at 75, 62 at 125, 101 at 225, 151 at 325.
- A 3-charge weapon can fire every 3 blocks if no other charged action
  competes. Include time to act and confirm.
- Shield does not predict the outcome; it sets how long the proof takes.
  Shield contributions: Ore Bunker 50, Orbital Shield Generator 25, Planetary
  Defense Cannon 13, Jamming Satellite 12.
- Influence (the guild contest) is scored only from raids on other guilds'
  planets.

## The raid proof

The proof's decay range comes from the target planet's live `planetaryShield`.
Use the read-only `structs_intel {query:"forecast"}` and verify the live job
for the front fleet. `structs_hash {command:"start", task_id:"<raiding fleet id>", task_type:"RAID"}`
starts work that can sign. Confirm authorization first. See
`structs-proof-of-work`.

## autoraid (the targeting loop)

`structs_players {command:"autoraid", args:{…}}`. It scores every player
outside our team, Allies, Partners and Protected and dispatches a raider virtual player, never the primary. With no
arguments it prints each candidate as GO / low / no-go (low = passed every
gate, under `min_score`).

| field | meaning |
|---|---|
| `enabled`, `autonomy` (`advise`/`auto`) | on/off; advise plans only |
| `posture` | `cautious` (min_ore 30, min_score 60, give up after 30 min, raids only windows already open), `opportunist` (default: 5 / 40 / 60, sieges), `aggressive` (1 / 25 / 90, sieges). Posture rewrites `min_ore`/`min_score`/`give_up_after_mins` in one move. 5 ore is at least 15 days of a target's mining and 30 is at least 90 |
| `max_concurrent_raids` | default 2 |
| `target_cooldown_mins` | default 120; a failed attempt doubles that planet's cooldown (capped), a seize resets it |
| `w_ore`, `w_opening`, `w_weakness`, `w_grudge` | scoring weights, default 1 / 1 / 0.6 / 0.6 (`w_grudge` weights Rivals) |
| `hunt_guilds`, `hunt_bots_only`, `hunt_skips_rest`, `hunt_only` | the Patrol Order (below) |
| `now` | scan immediately |

Built-in behaviour: a raider with no viable shot into the Command Ship's ambit
is never sent; a siege that fires nothing for 3 scans aborts; anyone raided in
the last 24 h rests (except Patrol targets when `hunt_skips_rest` is on).

### Patrol (config key `hunt_guilds`)

`hunt_guilds:["<guild id>", …]` makes a guild's members the first targets every
scan. A Patrol is after structs, not ore:

- `hunt_bots_only` (default **on**): only the guild's replicants (accounts that
  granted another player full control). Off: the whole guild, replicants first.
- It shoots everything it can reach: the Command Ship first, then
  planetary-shield structs (each one eases the raid proof), then the cheapest
  kill. Unbuilt structs cannot be attacked.
- It attempts a proof when the clock arms,
  whatever ore the target holds. A bare bot whose raid is open is a target too.
- Setting `hunt_guilds:[]` calls Patrols in flight home.
- `hunt_only` (default **off**): while a guild is named, Raid sends no other
  raids (no ore raids on anyone else); the rest wait as `hunting: Patrol sends
  no other raids`. With no guild named or with Patrol held, Raid can still send raids.

Setting a guild's standing to Rival (`structs_doctrine {command:"lists", list_action:"add", kind:"rival_guild", id}`)
puts it on Patrol's list first; while Patrol is held the change waits in the
hold and applies on resume. A guild's War plan can set standings too (see
`structs-guild-founding`).

Patrol is a standing combat Order. Obtain explicit approval for the guild,
target scope, loss limits and stop conditions before arming.

## autoresponse (the defence loop)

`structs_players {command:"autoresponse", args:{enabled, autonomy:"advise"|"auto", max_shots_per_hour, include_primary_shooters, now}}`.
On a raid alarm it reactivates or recalls the defender's own fleet, identifies
the attacker, records them as a Rival, and fires every co-located shooter at the
raider's Command Ship, least counter risk first. Check the hourly shot budget, holds and per-player exclusions. Off until enabled, and `advise` until set to `auto`.

Economy loops defer for a player under raid for 180 s after each alarm, so the
defender keeps its charge for shooting.

## Combat lists

`structs_doctrine {command:"lists", list_action, kind, id, weight?, note?}`:

- `grudge` (the Rival list): added automatically on every confirmed attack on
  us; can be added by hand.
- `priority_guild`: biases every member of a guild.
- `rival_guild`: a guild **Patrol hunts first** (set while Patrol is held,
  it waits in the hold until resume).
- `ally`, `partner`, `protected` (the Protected list): hard vetoes on
  **target selection**: Raid and Patrol never pick them. A Partner is the
  allied-guild veto with its own label. They never restrain defence: anyone
  who raids us is fought, guild-mate or not.
