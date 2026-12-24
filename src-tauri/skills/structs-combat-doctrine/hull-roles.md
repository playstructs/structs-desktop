# Hull roles

What each struct type is for in a fight, from live measurements. Numbers the
chain can change (HP, charge, reach, build difficulty, power draw) are in
[struct-types.md](struct-types.md), generated from the chain; when the two
disagree, the generated table wins. Hulls not listed here have not been
measured in combat.

## Fleet hulls

| hull | stands in | reaches | role and facts |
|---|---|---|---|
| Command Ship | any of the four (movable, 3 charge) | its own ambit (local weapon, guided, 2 dmg) | 6 HP, counters 2 / 2. The raid gate: while it is online and on station the planet cannot be raided. Destroying it ends the owner's raid, opens the owner's home planet and grounds the fleet. Rebuilt in two steps (initiate, then a build proof); it can be built into an occupied fleet slot. |
| Battleship | space | water, land | Unguided and armour-piercing primary, 5 charge. Signal jamming (evades guided 2 in 3). Strips land and water targets from space; full damage against Tanks and armoured planetary structs. Counters land attackers it reaches. |
| Mobile Artillery | land | water, land | Counter-immune: the premier siege hull, grinding a defended Command Ship at zero attrition. Unguided, 5 charge, not armour-piercing (does 1 vs a Tank). Closes the water gap from land. |
| Tank | land | land | Unguided, 3 charge, the only armoured fleet hull (-1). The standard blocker for a land Command Ship. Same-ambit only, so it eats full counters when attacking. |
| Cruiser | water | water, land (primary, guided) | Secondary is unguided into air at 3 charge: the only efficient answer to Pursuit Fighters. Signal jamming. Hits land from water cross-ambit (a measured raid defence ended in about 5 blocks this way). |
| Starfighter | space | space | 3 charge primary. Secondary: 3 shots × 1 dmg at 1/3, plus 1 guaranteed, unguided: the only efficient answer to Battleships. Defending a land struct it does nothing (cannot block land, cannot reach land). |
| Pursuit Fighter | air | air | 3 charge, guided. Signal jamming makes it hard to kill without a Cruiser secondary. |
| Submersible | water | water, space | Stealth mode. Hits space from water with no counter from space-only hulls. |
| Stealth Bomber | air | land, water | Stealth mode. Cross-ambit answer to land and water targets from air. |
| SAM Launcher | land (in the reordered loadout) | air, space | Covers the air and space vectors from land. |
| Destroyer | — | water, air | Advanced counter: 2 same-ambit / 1 cross. Untested in live combat. |
| High Altitude Interceptor | — | — | Defensive manoeuvre: evades unguided 2 in 3 (the inverse of jamming). |

Charge tiers: Tank, Starfighter, Pursuit Fighter and Command Ship cost 3 per
shot; other hulls cost 5.

## Planetary structs

None is armed and none can defend (v0.21+). Each absorbs shots aimed at itself
and most add planetary shield, which is the raid proof's decay range.

| struct | role |
|---|---|
| Ore Extractor | mines the planet's ore |
| Ore Refinery | refines stored ore into Alpha |
| Ore Bunker | stores ore; +50 shield. Planets with one held far bigger raid prizes in the measured data |
| Orbital Shield Generator | +25 shield |
| Planetary Defense Cannon | +13 shield; hits attackers of planetary structs for 1 per shot. Measured: many hits, no kills |
| Jamming Satellite | +12 shield; second evasion layer against guided shots at planet-borne targets |
| Field Generator, Continental Power Plant, World Engine | power generators; armour -1, 8 to 10 HP |

## Fleet readiness

Readiness is posture, not reach: for each ambit an enemy Command Ship could sit
in, does the fleet have a counter-immune shot (best), a cross-ambit shot, only
a same-ambit shot, or none? Measured across a large roster, the most common gap
was **water**: legacy fleets stood their water-reaching hulls in water, so
every answer into water was same-ambit. A Mobile Artillery, Battleship or
Stealth Bomber closes it.

A built struct can be destroyed by its owner (struct trash) to free a slot,
for example to refit a fleet whose loadout cannot answer an ambit. On a
mined-out planet, explore instead.
