# How a shot resolves

Measured on the live chain. Read alongside [SKILL.md](SKILL.md).

## Order of events in one attack

1. Registered defenders that are eligible to counter do so **before** the
   volley, on every shot. If their counter destroys the attacker, the shot
   deals 0.
2. If a ready same-ambit defender with a relationship to the target exists, the
   shot hits that blocker instead (one level only).
3. Damage lands: `damage - armour reduction` (armour reduces 1; armour-piercing
   ignores it).
4. The target counters **last**, and not at all if it was killed.
5. If the target is a **planetary** struct, the planet's defensive cannons hit
   the attacker (1 damage per shot measured, scaling with the planet's cannon
   count). Shots at fleet structs, including the Command Ship, draw no cannon
   fire.

Reading results: the attack event's own counter field covers only the
target's share. Add every entry in the defender-counter list to get what the
attacker really took.

## Evasion

| defence | hulls | evades |
|---|---|---|
| signal jamming | Battleship, Pursuit Fighter, Cruiser | guided shots, 2 in 3 |
| defensive manoeuvre | High Altitude Interceptor | unguided shots, 2 in 3 |
| stealth mode | Stealth Bomber, Submersible | not evasion (see Stealth) |
| armour | Tank; planetary Field Generator, Continental Power Plant, World Engine | -1 damage |

Evasion is rolled once per target per volley. Never fire guided at a jammer
when an unguided option exists. Almost every weapon is guided; the complete
unguided list:

| weapon | reach | damage | charge |
|---|---|---|---|
| Battleship primary (also armour-piercing) | water, land | 2 | 5 |
| Mobile Artillery primary | water, land | 2 | 5 |
| Tank primary | land | 2 | 3 |
| Starfighter secondary | space | 1 per shot, 3 shots at 1/3 plus 1 guaranteed | 5 |
| Cruiser secondary | air | 2 | 3 |

So: only a Cruiser's secondary kills Pursuit Fighters efficiently; only a
Starfighter's secondary kills Battleships efficiently; a Cruiser falls to a
Battleship or Mobile Artillery.

A planet's Jamming Satellite adds a second evasion layer against guided shots
at planet-borne targets; its success rate is on the planet's attributes.

## Counter values

Command Ship 2 same-ambit / 2 cross; Destroyer 2 same / 1 cross (the only hull
whose same-ambit counter beats its base); every other armed hull 1 / 1;
Mobile Artillery 0 (counter-immune). Destroyer behaviour is untested in live
combat.

## Damage per charge

Per-shot damage is identical, so rank shooters by damage per charge:

| attacker | vs armoured | vs unarmoured |
|---|---|---|
| Tank, 3 charge | 1/3 = 0.33 | 2/3 = 0.67 |
| Battleship (armour-piercing), 5 charge | 2/5 = 0.40 | 2/5 = 0.40 |

Count in blocks. In the 62 blocks (about 1.5 min) before a raid proof can land on
a 125 shield, a 3-charge hull fires about 20 times and a 5-charge hull about 12;
at shield 225 (101 blocks), about 33 and 20.

## Stealth

`stealth_activate` (2 charge) hides a struct. A hidden struct can still be
attacked by id (from its own ambit) and takes normal damage. Attacking breaks
stealth. A hidden defender **stops blocking but still counters**: do not hide a
blocker whose job is absorbing, and treat an enemy's hidden escort as
counter-live, block-dead.

## Planetary structs

No planetary struct is armed, and since v0.21 none can defend. They still
absorb shots aimed at them and each adds to the planet's shield (the raid
proof's decay range): Ore Bunker 50, Orbital Shield Generator 25, Planetary
Defense Cannon 13, Jamming Satellite 12. Shooting one costs the attacker cannon
damage.

## Raidability (combat side)

A planet becomes raidable only when its owner's Command Ship is not online and
on station. A Command Ship switched off (or browned out) opens the planet, and
its own fleet's shots are refused while it is offline. Rebuilding is two steps
(initiate, then a build proof); until the proof lands the planet stays open and
the fleet stays grounded. See `structs-raid-ops`.

## Defence web design

The ideal bodyguard set for a struct is same-ambit blockers plus cross-ambit
hulls whose weapons cover the ambits attackers arrive from. A land target can
be attacked from land (Tank, Mobile Artillery), space (Battleship), air
(Stealth Bomber) and water (Cruiser), so a guard of pure Tanks blocks
everything but answers only the land vector. A guard that can neither block
nor counter is a wasted assignment.
