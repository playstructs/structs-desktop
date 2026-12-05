# Loop settings

Every loop is off until enabled. A loop command with no arguments only reads
its current settings; with arguments it changes them. `now:true` runs a scan
immediately (when enabled).

## harvest

`structs_players {command:"harvest", args:{enabled, difficulty, interval_secs, refine, include_primary, auto_explore, now}}`

- Starts a mine or refine proof once the struct's current difficulty has
  decayed to `difficulty` or below. Higher = mine sooner with a pricier proof;
  lower = wait for a cheaper one. Default 4 is deliberately patient (about 10
  harvests roughly 6 h after the last cycle; about 1 is roughly 23 h).
- `refine`: also refine stored ore. `include_primary`: also the primary's
  structs (default: virtual players only).
- `auto_explore` (default on): re-explore a mined-out planet. A productive
  player explores only once drained (planet ore 0 and stored ore 0), so no ore
  is stranded; a Decoy (role `bait`) explores as soon as the planet is dry.
  Exploring destroys the old planet's structs, so keep autobuild on.
- Skips planets under raid (the chain pauses mining there).

## autobuild

`structs_players {command:"autobuild", args:{enabled, complete_difficulty, interval_secs, include_primary, now}}`

Builds out each player's free slots one charge-paced build per scan with the
profile's loadout (by default shields, then fleet defenders, then Ore Bunkers,
power-gated) and completes each build once its proof difficulty is at or below
`complete_difficulty` (default 4). A lost Command Ship is rebuilt by the
**Rebuild losses** Order on the same walk, under its own switch (policy
`auto_rebuild_losses`): holding Build never stops a rebuild; holding Rebuild
losses does. Idles when every slot is full.

## autodefend

`structs_players {command:"autodefend", args:{enabled, interval_secs, include_bait, now}}`

Assigns each player's idle combat structs to defend, following the profile's
defence stance (by default the Command Ship first, then the refinery). One
assignment per player per scan (1 charge). Since v0.21 only fleet structs can
defend. `include_bait` extends it to Decoys (role `bait`).

## autoresponse and autoraid

See `structs-raid-ops` (reference.md).

## infuse

`structs_players {command:"infuse", args:{keep_grams, target_builds, enabled, interval_secs, now}}`

One Order, one reserve. Keeps `keep_grams` of the primary's Alpha in reserve
and, with `target_builds` 0, infuses the rest, signed as the primary. With
`target_builds` N (the room rule, which was once its own "Keep me powered"
switch) it infuses only what holds N builds of power room above the reserve.
`now:true` runs once (under the room rule, one scan of the enabled Order);
`enabled:true` repeats on the interval. Verify with
`structs_players {command:"capacity"}`.

## sweep (standing orders)

Set in the orders document's `sweep` block:
`enabled, interval_secs, min_send_alpha, keep_reserve_alpha, min_charge, max_sends_per_scan, include_bait, dry_run`.
Defaults: off, every 900 s, send once a player holds 5 Alpha, keep 0, only
players with charge 8 or more, 25 players per scan (fullest first), Decoys
excluded. It moves virtual players' Alpha to the primary a few at a time
instead of all at once, which would reset every player's charge in one burst.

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

- One charged action per player per block. Charged messages include build
  initiate, defence set/clear, attack, fleet move and struct move; proof
  completions and permission grants are not charged.
- At most 5 free transactions per address per block.
- The signer has a concurrency cap (`structs_system {command:"config"}`
  `tx_gate_cap`); widening reads is cheap, widening signs is not.
