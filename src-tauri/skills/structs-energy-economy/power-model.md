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

## Substation share (v0.22 / v0.23)

```
usable = floor(capacity × 9 / 10)          (10% operating loss on player shares)
share  = floor( max(usable − load, 0) / max(connectionCount, 1) )
share  = min(share, connectionCapacityMaximum)   when the cap is > 0
```

- A substation's capacity is the sum of the allocations connected into it.
- Connecting an allocation adds capacity, not a connection.
- Every new connection dilutes everyone's share; the v0.23 cap limits each
  connection's draw so newcomers stop diluting existing members.
- Brownout cascade: when an object's load exceeds its capacity, the chain
  destroys its outgoing allocations in creation order until it fits.
  Oversubscribing a substation knocks players offline and can cascade.

## Reactors and infusion

- Infusing (staking Alpha into a reactor) grows the infuser's personal capacity
  at 1 ualpha = 1 mW, less the reactor's commission, which goes to the
  reactor's own capacity.
- Since v0.22 reactor power also carries an owner diversity bonus and a stake
  cap. The app's infusion preview prices both; prefer the guild reactor only
  while infusing it still raises power.
- Reversible: defuse, then wait out the cooldown. Reactors cannot be raided.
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
  substation at once. Batch deletes so other members never brown out.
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
  milliwatts (1 unless the provider says otherwise).
- Changing a rental's power keeps whole blocks only; what no longer fits is
  cancelled at the consumer penalty, rounded up.
- Offers come in `ualpha` or a guild's `uguild.<id>`. Convert a guild token by
  its guild bank's collateral ratio (ualpha per token). An offer whose token
  has no readable bank cannot be priced; treat it as unpriced, never at par.
- Restating an offer:

```
ualpha per mW per block = rate × fx(denom) ÷ rate capacity
Alpha per kW per day    = that × blocks per day     (about 57,600 at 1.5 s a block; status shows the measured pace)
```

## Sizing guild power

Measured human draw: median about 0.92 kW, upper quartile about 2.18 kW per
member. Powering 10 members took about 25 g of Alpha staked. Measured in
November 2026, before v0.24 switched rigs off between daily steps: real draw is
probably lower now, so this errs on the safe side.
