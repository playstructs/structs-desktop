# Loop settings

Inspect live Orders before changing them. A loop command with no arguments only reads
its current settings; with arguments it changes them. `now:true` runs a scan
immediately (when enabled).

## harvest

`structs_players {command:"harvest", args:{enabled, ore_buffer, interval_secs, refine, include_primary, auto_explore, now}}`

- Takes each player's mine and refine step once a UTC day: switches the rig on,
  proves it, and the chain switches it off (see `structs-proof-of-work`).
  A run in progress goes first, since a missed day loses it.
- `ore_buffer`: a refining player that already holds this much ore starts no
  new mine run. One ore is six days of refining, and stored ore can be raided.
- `refine`: also refine stored ore. `include_primary`: also the primary's
  structs (default: virtual players only).
- A whole roster is a day's hashing: every step is about 600 million hashes, so
  a machine has room for only so many steps before midnight.
- `auto_explore` (default on): re-explore a mined-out planet. A productive
  player explores only once drained (planet ore 0 and stored ore 0), so no ore
  is stranded; a Decoy (role `bait`) explores as soon as the planet is dry.
  This destroys all planetary structs. Disable auto-explore in any proposed
  production-only configuration, even with Build on.
- Skips planets under raid (the chain takes no step there).

## autobuild

`structs_players {command:"autobuild", args:{enabled, complete_difficulty, interval_secs, include_primary, now}}`

Builds out each player's free slots one charge-paced build per scan with the
profile's loadout (by default shields, then fleet defenders, then Ore Bunkers,
power-gated) and completes each build once its proof difficulty is at or below
`complete_difficulty` (1 to 7, default 4). A lost Command Ship is rebuilt by the
**Rebuild losses** Order on the same walk, under its own switch (policy
`auto_rebuild_losses`): holding Build never stops a rebuild; holding Rebuild
losses does. Idles when every slot is full.

## autodefend

`structs_players {command:"autodefend", args:{enabled, interval_secs, include_bait, now}}`

Assigns each player's idle combat structs to defend, following the profile's
defence stance (by default the Command Ship first, then the refinery). One
assignment per player per scan (1 charge). Only fleet structs can
defend. `include_bait` extends it to Decoys (role `bait`).

## autoresponse and autoraid

See `structs-raid-ops` (reference.md).

## infuse

`structs_players {command:"infuse", args:{keep_grams, target_builds, enabled, interval_secs, now}}`

One Order, one reserve. Keeps `keep_grams` of the primary's Alpha in reserve
and, with `target_builds` 0, infuses the rest, signed as the primary. With
`target_builds` N it infuses only what holds N builds of power room above the reserve.
`now:true` runs once (under the room rule, one scan of the enabled Order);
`enabled:true` repeats on the interval. Verify with
`structs_players {command:"capacity"}`.

## sweep (standing orders)

Set in the orders document's `sweep` block:
`enabled, interval_secs, min_send_alpha, keep_reserve_alpha, min_charge, max_sends_per_scan, include_bait, dry_run`.
Defaults: off, every 900 s, send once a player holds 5 Alpha (30 days of one
player's refining; set `min_send_alpha` to 1 or 2 for a steady income), keep 0,
only players with charge 8 or more, 25 players per scan (fullest first), Decoys
excluded. A send costs no charge; the small batches keep the signing queue
clear.

## replicate (standing orders)

Set in the orders document's `replicate` block:
`enabled, interval_secs, max_per_round, min_share_mw, cpu_ceiling, pending_per_worker, ceiling, dry_run, random_rounds, weights`.
Off by default: it signs signups and explores and grows the roster on its own.
Each round creates at most `max_per_round` players, bounded by energy (the
entry substation must still offer `min_share_mw` per connection), hashing room
(CPU load and hasher backlog) and `ceiling` (0 = unlimited). New players take
profiles by quota over each profile's replication weight.

## crew (standing orders): the Cluster

The `crew` block runs the Cluster: delegated hashing (other players' machines
finishing our proofs, or ours finishing theirs). See `structs-proof-of-work`.

## Mandates

`mandates: {"<loop context>": {"max_tx_per_hour": N}}` in the orders document,
keyed by the loop's context prefix (for example `auto_sweep`). A send past the
cap is skipped before signing and recorded in `structs_system {command:"tx"}`.

## Pacing limits every loop shares

- At most one charged action per player per block. Charge is the nonnegative
  difference between height and last action. Charged actions include activate (2, so each daily
  mine or refine step costs 2), build initiate, defence set/clear, attack, struct
  move, stealth on/off and trash. Not charged: fleet move, deactivate, sends,
  proof completions and permission grants.
- At most 5 free transactions per address per block.
- The signer has a concurrency cap (`structs_system {command:"config"}`
  `tx_gate_cap`); widening reads is cheap, widening signs is not.
