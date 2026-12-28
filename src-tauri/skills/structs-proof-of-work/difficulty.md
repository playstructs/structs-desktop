# Difficulty maths

## What is hashed

`sha256(challenge ‖ nonce)`: the 32-byte challenge of the open job, then the
nonce as 8 bytes, big-endian. The challenge comes from the chain (the job's
work query) and changes with the player, the object, the kind and the day or
start block. There is no way to build one by hand.

A live job must have positive work. Compare the first eight digest bytes
as an unsigned big-endian integer to the inclusive chain limit,
`floor((2^64 − 1) / work)`. The display bar alone cannot establish a pass.

## Mine and refine

Read live work. At 600,000,000 expected hashes a step and 200M hashes/s
the mean search is 3 seconds. At 1M hashes/s it is 10 minutes. This excludes
queueing, activation, signing and inclusion. Elapsed search gives no credit
toward a solution. Daily work stays fixed throughout the window.

## Build and raid: easing with age

```
age  = current block − start block
bits = 256 − max{ k ≤ 252 : range^k ≤ age^252 }     (4 once age ≥ range)
bar  = bits ÷ 4, rounded down
```

For ranges and ages of at least 2, work is `2^bits` once eligible at 31
bits or less. Bar 7 covers 28 through 31 bits. At a fixed range, the
earliest eligible ages for each displayed bar are below. Recheck the
challenge and limit after a raid shield or queue change.

| range | bar 7 (first legal) | bar 5 | bar 3 | bar 1 |
|---|---|---|---|---|
| 100 | 62 | 71 | 82 | 95 |
| 700 | 347 | 428 | 526 | 648 |
| 3,600 | 1,498 | 1,942 | 2,519 | 3,266 |

Block time changes; `structs_system {command:"status"}` shows the measured pace.

## Where each range comes from

| kind | range | source |
|---|---|---|
| BUILD | the struct type's build difficulty | `structs-combat-doctrine/struct-types.md` |
| RAID | from the target planet's live `planetaryShield` | moves with every shield struct built or destroyed |

For a raid, the first 200 points of shield above the base of 25 count for three
quarters: shield 125 is a range of 100, shield 225 is 175, shield 325 is 275.
Under 25 there is no raid job at all.

A BUILD counts from the struct's build start; a RAID from the planet's raid
clock (`blockStartRaid`). When only the shield moves the challenge is
unchanged. Check the live limit again when the range changes.
