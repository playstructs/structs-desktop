# Deep state assessment

Use when the player asks "how am I doing?", at the start of a long session, or
after a loss. Reads only; nothing here changes state.

## Gather

1. `structs_dashboard`: current state.
2. `structs_intel {query:"economy_status"}`: the resource pipeline.
3. `structs_hash {command:"list"}`: running proofs and ETAs.
4. `structs_intel {query:"raid_readiness", args:{only_gaps:true}}`: which
   ambits the player's own fleet cannot answer.
5. `structs_events {threats_only:true, team:true}`: recent threats.
6. Optional: `structs_intel {query:"forecast", args:{project:true}}` to play
   the planet forward (mines, refines, Alpha, when the planet runs dry).

## Rate each category Green / Yellow / Red

**POWER**
- Online rule: load + structs draw must fit within capacity + substation share.
- Red: offline, or the next planned build would push the player offline.
- Yellow: margin under about 20% (the old market rule of thumb for renting).
- Check `structs_intel {query:"power_forecast", args:{struct_type:"<name>", count:1}}`
  before any build.

**THREATS**
- Red: a raid on any of our planets (`raid_status` initiated or
  shieldsVulnerable), a Command Ship destroyed or offline, the fleet away from
  home while ore is stored.
- Yellow: more than 2 ore stored (12 days of refining), or stored ore with no
  refine run going; `raid_readiness` shows PARTIAL or
  BLIND ambits; hostile activity in `structs_intel {query:"planet_history", args:{planet_id, window_minutes:60}}`.
- Green: Command Ship online and on station, a refine run going and 2 ore or less
  stored, every ambit answerable.

**ECONOMY**
- Red: extractor or refinery destroyed, or today's step still open late in the
  UTC day (a rig that is off after its step is normal); planet mined out with no
  explore planned; a run with steps in it that a raider or low power is holding up
  near 00:00 UTC (the run is lost at midnight).
- Yellow: proofs ripe but not completing; Alpha piling up unspent with no
  plan (see `structs-energy-economy` for infusing).
- Note the planet's remaining ore; a fresh planet typically holds 5.

**OPERATIONS**
- Red: hashing disabled or stalled (`structs_system {command:"status"}`,
  `{command:"pow"}`); signing failures in `{command:"tx"}`.
- Yellow: long ETAs on build or raid proofs that would be cheap after waiting (see
  `structs-proof-of-work`).
- Charge: is there enough to answer a raid right now? Economy actions spend
  the charge a defender needs.

## Conclude

One line overall, then the top 3 actions in priority order, each with the
exact tool call. Act on the first one.
