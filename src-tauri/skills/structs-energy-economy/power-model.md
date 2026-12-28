# Power model

## Player

```
online  ⇔  load + structsLoad  ≤  capacity + capacitySecondary
```

| field | meaning |
|---|---|
| `capacity` | personal generation from the player's infusions; the only power they can allocate out |
| `capacitySecondary` | the connected substation's per-connection share (`connectionCapacity`) |
| `load` | power allocated out to others (allocations only) |
| `structsLoad` | the player's base draw plus every online struct's passive draw |

Passive draw per struct type is in `structs-combat-doctrine/struct-types.md`
(generated from the chain), in mW.

## Substation share

```
usable = floor(capacity × 9 / 10)          (10% operating loss on player shares)
share  = floor( max(usable − load, 0) / max(connectionCount, 1) )
share  = min(share, connectionCapacityMaximum)   when the cap is > 0
```

- A substation's capacity is the sum of the allocations connected into it.
- Connecting an allocation adds capacity, not a connection.
- Use live connections plus planned additions, including empty connected
  depots. Recompute with all commitments. A cap gives no guaranteed floor.
- Check effective supply along the whole route. A cascade can tear down
  outgoing allocations in textual ID order when the source overloads.
  Recheck dependent players after any change.

## Reactors and infusion

- Infusing (staking Alpha into a reactor) grows the infuser's personal capacity
  at 1 ualpha = 1 mW, less the reactor's commission, which goes to the
  reactor's own capacity.
- Reactor power also carries an owner diversity bonus and a stake
  cap. The app's infusion preview prices both; prefer the guild reactor only
  while infusing it still raises power.
- Defusing removes capacity and starts a cooldown. Ask for approval and
  check dependent players and allocations before acting.
- Power generators (Field Generator, Continental Power Plant, World Engine)
  convert Alpha to power at a higher ratio but irreversibly (the Alpha is
  destroyed), and they are planetary structs, so they can be shot.

## Allocations

| type | behaviour |
|---|---|
| static | fixed; cannot be updated or deleted while connected |
| dynamic | updatable (`MsgAllocationUpdate` power is the new absolute mW) and deletable |
| automated | one per source; auto-resizes to the source's FULL capacity (donates everything) |
| provider agreement | managed by the energy market |

Facts that bite:

- Creating an allocation commits the power at the source immediately, even
  before it is connected. Connect it in the same plan.
- Allocation ids are global across all players; find yours by controller,
  never by assuming the next id.
- Deleting a connected allocation disconnects it and removes its power from the
  substation at once. Check every dependent before removing supply.
- Feeding a substation needs no permission from its owner.
- Keep personal headroom: use static or dynamic, not automated, unless you mean
  to give everything.

Raw transactions for a virtual player or the primary go through
`structs_players {command:"act", player:"<id>|primary", action:"tx", args:{type_url, msg}}`,
for example `/structs.structs.MsgAllocationCreate {controller, sourceObjectId, allocationType:"dynamic", power}`
then `/structs.structs.MsgSubstationAllocationConnect {allocationId, destinationId}`.
Prefer the `infra` planner's output over hand-built sequences.

## Energy market

- A provider sells capacity from a substation it controls. A buyer opens an
  agreement and pays **(capacity ÷ rate capacity) × duration × rate** up front; revenue drips to
  the provider each block.
- `rate` is in the denom's base units, per block, for each **rate capacity** of
  milliwatts. Read the actual increment for each provider.
- Changing a rental's power keeps whole blocks only; what no longer fits is
  cancelled at the consumer penalty, rounded up.
- Check the exact `ualpha`, `uguild.<id>` or supported IBC voucher denom.
  Compare unlike assets only with a verified exit route. A collateral ratio
  gives a gross estimate. Losses from fees, redemption rounding, dilution
  and confiscation can matter. Leave unpriced assets unpriced.
- Restating an offer:

```
ualpha per mW per block = rate × fx(denom) ÷ rate capacity
Alpha per kW per day    = that × blocks per day     (about 57,600 at 1.5 s a block; status shows the measured pace)
```

## Size a rental

At 4% commission, 25 g of active stake yields 24 kW for the staker.
If all 24 kW feed a station with zero load and no cap, 21.6 kW remains for
connections. Twenty players each get 1,080 W. Add one empty connected depot
and each share falls to 1,028,571 mW. A 1,075 W target needs 22,575,000 mW
after loss, or at least 25,083,334 mW of input. Buy two whole 1 kW bundles
if available. One leaves just 1,071,428 mW per connection. Two give
1,114,285 mW. At 1 ualpha per bundle per block for 50,000 blocks, the
vault pays 100,000 ualpha upfront. Recheck the actual allocation, connection
count, cap and shares after commitment.

## Compare realized proceeds

Check provider settlement, withdrawal and vault credit separately. For
15 guild token base units, 100 ualpha collateral, 110 units outstanding
and a 15% exit fee, gross redemption is `floor(15 × 100 / 110) = 13`.
The bank keeps `ceil(13 × 0.15) = 2`. Net is **11 ualpha**, a tie with
11 ualpha paid directly. Re-read the bank and set a positive minimum net
payout before redemption. Reinvestment needs a separate mandate.
