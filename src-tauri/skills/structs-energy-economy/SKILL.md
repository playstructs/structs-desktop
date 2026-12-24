---
name: structs-energy-economy
description: "Structs power and economy: the online rule, milliwatt units, the mine → refine → Alpha → infuse flywheel, substations and the v0.23 per-connection cap, the energy market (what a rate buys, closing and recovery), and the infra and infuse commands. Load when power is tight or offline, when deciding what to do with Alpha, before renting or selling energy, or before touching allocations and substations."
chain: v0.24.0
---

# Energy and economy

Formulas, allocation mechanics and market maths are in
[power-model.md](power-model.md).

## Units

- Chain power is in **milliwatts (mW)**. 1 W = 1,000 mW; 1 kW = 1,000,000 mW.
- Alpha: 1 g = 1,000,000 ualpha. Infused, **1 ualpha = 1 mW**, so 1 g of Alpha
  infused is about 1 kW of capacity.
- Ore is not a bank asset: it lives on the player and planet, can never be
  sent, and leaves only by being refined into Alpha or seized in a raid.
- Since v0.22 liquid Alpha lives in each owner's vault. `structs_action {action:"transfer", args:{to, amount}}`
  and `player_send` move it.
- Guild tokens (`uguild.<guild id>`) are bank assets and can be sent.

## The online rule

A player is online while `load + structs draw ≤ capacity + substation share`.

- capacity: the player's own generation, from their infusions. Only this can
  be allocated out to others.
- substation share: what the connected substation gives each connection.
  It cannot be allocated out.
- load: power the player allocates out. structs draw: a base draw plus each
  online struct's passive draw.
- Energy is per block; unused capacity is lost, never banked.

Offline is checked per action: builds and explores are refused, but an
offline player can still **deactivate structs** and **infuse**. A brownout can
take the Command Ship offline, which opens the planet to raids, so treat
"offline" as a combat emergency too.

Before building: `structs_intel {query:"power_forecast", args:{struct_type:"Ore Extractor", count:1}}`.

## The flywheel

mine → refine → Alpha → infuse → more capacity → more structs.

1. Mining and refining go one step a day: three days to an ore, six to a gram
   (see `structs-proof-of-work`); the harvest loop takes the steps.
2. Refine promptly: stored ore is what a raid seizes; Alpha is safe.
3. Infuse surplus Alpha into a reactor to grow your **own** capacity. Keep a
   reserve. The primary's **Infuse** Order:
   `structs_players {command:"infuse", args:{keep_grams:10, now:true}}`
   (`enabled:true` runs it on its interval). It infuses the guild reactor only
   while that raises power. With `target_builds:N` it infuses only what holds
   N builds of power room above the reserve (the room rule, which used to be
   its own "Keep me powered" switch); 0 infuses everything above the reserve.
   One switch, one reserve. The player sees it in Industry › Power.
4. With virtual players, the sweep loop sends their Alpha to the primary first
   (`structs-fleet-ops`).

Infusing grows the infuser's personal capacity; it does **not** grow any
substation. Infusion is reversible (defuse, with a cooldown).

## Growing a substation

A substation grows only when someone connects an allocation into it. Anyone
may feed any substation; no permission from its owner is needed. But a
donation is diluted across every connection, so feeding a large guild pool is
guild support, not self-expansion. Self-hosting players on your own substation
usually gives each less than the free guild share. Plan it with:

`structs_players {command:"infra", args:{mode:"direct"|"hub", infuse_ualpha?, keep_w?}, player?}`

It is advisory: it emits the exact infuse → allocate → substation → feed
transaction sequence with amounts and the dilution maths; you execute it.

`structs_players {command:"capacity"}` reads the guild power budget: how many
more players the entry substation can power, and the break-even for
self-hosting.

## The substation cap (v0.23)

`structs_action {action:"substation", args:{op:"list"}}` shows your stations:
share, connections, per-player cap, and whether you may change it.
`{op:"connection_max", substation_id:"4-N", value:<mW>}` caps what each
connected player draws (0 = unlimited) so new connections stop diluting
everyone. It is a ceiling, never a guarantee, and lowering it can knock
connected players offline. The preview names them; it applies only with
`confirm:true`. It costs no charge and no proof.

## Buying and selling energy

1. `structs_intel {query:"market", args:{denom?}}` for providers and offers.
2. Cross-check `structs_dashboard` power margin and
   `structs_intel {query:"metric_trend", args:{metric:"capacity", object:"<player id>"}}`.
3. If the margin is under about 20% or trending down, recommend renting.
4. Pick the provider by price (restated to one unit, see power-model.md),
   owner reputation, and substation locality.
5. Output: rent / don't rent, the provider, the expected cost.

A provider's rate buys `rate_capacity` milliwatts for one block, and a rental is
a whole number of those (1 mW on every provider older than v0.24). Divide the
rate by it before comparing two offers. To sell, a player needs a
provider on a substation they control:
`structs_action {action:"provider", args:{op:"list"}}`, then `withdraw`,
`capacity_min`/`capacity_max`/`duration_min`/`duration_max` `{value}`,
`access {policy:"open"|"guild"|"closed"}` or `delete`.

`delete` closes 32 agreements at a time: with more, run it again until the
provider is gone. From the first one the provider is **closing**: no new
rentals, extensions or changes of power, and it cannot be undone. If its
balance could not all be paid out, `recover` collects the rest.

## Rules of thumb

- Keep the primary's power margin above the next build's draw.
- If offline: deactivate the least useful struct, or infuse. Never let the
  Command Ship's power lapse.
- Power at 90% used or more shows under Needs you as an uncounted Power line
  (it waits on nobody, so it is never a Needs-you row).
- An allocation commits power at the source the moment it is created; an
  unconnected allocation strands it. Always connect in the same plan.
- If a signed infuse or send times out, check the balance before retrying; it
  may have landed.

Substation depreciation (maintenance debt burned as Alpha) is a proposed design,
not a rule of chain v0.24.0. Do not plan around it.
