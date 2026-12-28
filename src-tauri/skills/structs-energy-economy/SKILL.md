---
name: structs-energy-economy
description: "Budget and recover power, route it through substations, calculate post-join shares and compare market offers in Structs. Load before spending, selling or modifying supply."
chain: v0.24.0
---

# Energy and economy

Start read-only. A preview is never permission. Check the
`structs-game-loop` mandate, payer, exact denomination, amount cap,
reserve, duration and recipient. `ask_first` requires approval for every
write and signature. Obtain explicit approval before destroying assets, changing
permissions or starting standing automation.

Formulas, allocation mechanics and market maths are in
[power-model.md](power-model.md).

## Units

- Chain power is in **milliwatts (mW)**. 1 W = 1,000 mW; 1 kW = 1,000,000 mW.
- 1 g of Alpha = 1,000,000 ualpha. At 4% commission, 1 g staked in an
  active reactor produces about 960 W for the staker.
- Ore is not a bank asset: it lives on the player and planet, can never be
  sent, and leaves only by being refined into Alpha or seized in a raid.
- Liquid Alpha lives in each owner's vault. `structs_action {action:"transfer", args:{to, amount}}`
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
- Budget 500 W per activated Extractor or Refinery. With a base draw of
  75 W and no other loads, 575 W runs one at a time and 1,075 W both.
  `power_forecast` counts a new rig as if it were always on.
- Energy is per block; unused capacity is lost, never banked.

## Recover without losing work

A player over capacity can still deactivate structs and infuse. Overload
alone leaves the Command Ship's online flag unchanged. Protect it at home.

1. Identify the shortfall, visitors, active attempts, UTC time remaining
   and power that disappears with each option. Rank by safe net relief.
2. For a 25 W gap, deactivating an unused 75 W Tank restores a 50 W margin.
   Check defence assignments and threats first. Shutting off an active
   Refinery cancels its attempt. Ask the player which asset to protect
   if a threat makes the tradeoff real.
3. Verify the new margin and live work before taking another action.
   Compare incoming power and approved staking if shedding load is unsafe.

Before building: `structs_intel {query:"power_forecast", args:{struct_type:"Ore Extractor", count:1}}`.

## The flywheel

mine → refine → Alpha → infuse → more capacity → more structs.

1. Mining and refining go one step a day: three days to an ore, six to a gram
   (see `structs-proof-of-work`); the harvest loop takes the steps.
2. Never miss a refine day: stored ore is what a raid seizes; Alpha is safe. One
   player makes at most 1 g of Alpha every 6 days, about 5 g a month.
3. Infuse surplus Alpha into a reactor to grow your **own** capacity. Keep a
   reserve. The primary's **Infuse** Order:
   `structs_players {command:"infuse", args:{keep_grams:2, now:true}}`
   (`enabled:true` runs it on its interval; the default reserve is 10 g, about 60
   days of one player's refining). It infuses the guild reactor only
   while that raises power. With `target_builds:N` it infuses only what holds
   N builds of power room above the reserve. Zero infuses everything above it.
   One switch, one reserve. The player sees it in the Console's Energy room.
4. With virtual players, the sweep loop sends their Alpha to the primary first
   (`structs-fleet-ops`).

Infusing grows the infuser's personal capacity; it does **not** grow any
substation. Defusing removes capacity and starts a cooldown. Show the
impact on dependent players and allocations and ask first.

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

## The substation cap

`structs_action {action:"substation", args:{op:"list"}}` shows your stations:
share, connections, per-player cap, and whether you may change it.
`{op:"connection_max", substation_id:"4-N", value:<mW>}` caps what each
connected player draws (0 = unlimited). Additional connections can still
dilute everyone's share. It is a ceiling, never a guarantee, and lowering it can knock
connected players offline. The preview names them; it applies only with
`confirm:true`. It costs no charge and no proof.

## Buying and selling energy

1. `structs_intel {query:"market", args:{denom?}}`: every offer taking renters,
   cheapest first, as a price per kW a day with its step, limits and access.
2. Cross-check `structs_dashboard` power margin and
   `structs_intel {query:"metric_trend", args:{metric:"capacity", object:"<player id>"}}`.
3. Compute usable power at the destination. In mW, divide
   `max(0, floor(9 × capacity / 10) − load)` by the post-join connection
   count and round down. Apply any nonzero `connectionCapacityMaximum`.
   Count connected depots even if empty. Check both current members and
   newcomers against peak demand and effective upstream supply.
4. Compare eligible providers, exact rate denomination, whole capacity
   bundles, duration and full upfront cost. An ordinary eligible standalone
   agreement open or guild bank redemption is network-fee free. Bank fees
   and paid transactions are separate. See [power-model.md](power-model.md)
   for a sized purchase and a rounded token redemption.
5. Check the owning player or guild vault balance and show what remains.
   Quote the original denomination. Refresh the preview and ask again on a
   changed quote, blocked access, missing cap or currency mismatch.
6. For an approved rental, check the destination, then use
   `structs_action {action:"agreement", args:{op:"open", provider_id, power_mw, blocks}}`
   (or `days`; `substation_id` picks where it lands). It previews the cost and
   any refusal; `confirm:true` signs it. `op:"list"` shows what they rent;
   `extend` `{agreement_id, blocks}`, `capacity` `{agreement_id, power_mw}` and
   `close` `{agreement_id}` change it, each a preview first.

A provider's rate buys `rateCapacity` milliwatts for one block, and a rental is
a whole number of those. Compare like currencies and use measured block
pace for time estimates. A day at 1.5 seconds per block is 57,600 blocks. Skip an
offer that is closing or on hold: neither takes a new rental.

To sell, a player puts up an offer on a substation they control:
`structs_action {action:"provider", args:{op:"create", substation_id, power_mw, rate, rate_capacity, min_blocks, max_blocks}}`.
`rate` is a whole number of ualpha (or `denom`) for each `rate_capacity` mW a
block; inspect the exact step in the preview. Read `price_per_kw_a_day` in the preview before
`confirm:true`. Then `op:"list"`, `withdraw`,
`capacity_min`/`capacity_max`/`duration_min`/`duration_max` `{value}`,
`access {policy:"open"|"guild"|"closed"}` or `delete`.

`delete` closes 32 agreements at a time: with more, run it again until the
provider is gone. From the first one the provider is **closing**: no new
rentals, extensions or changes of power, and it cannot be undone. If its
balance could not all be paid out, `recover` collects the rest.

## Rules of thumb

- Keep the primary's power margin above the next build's draw.
- Protect the Command Ship and active production during recovery.
- Power at 90% used or more shows under Needs you as an uncounted Power line
  (it waits on nobody, so it is never a Needs-you row).
- An allocation commits power at the source the moment it is created; an
  unconnected allocation strands it. Always connect in the same plan.
- If a signed infuse or send times out, check the balance before retrying; it
  may have landed.
