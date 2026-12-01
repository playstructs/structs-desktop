# Difficulty maths

## The bar (v0.22+, integer)

```
age = current block − anchor block
bar = 64 − max{ k ≤ 63 : range^k ≤ age^63 }
```

- At the anchor (age small) the bar is near 64: effectively impossible.
- At age = range the bar is 1.
- The bar only falls with age, so a proof that met the bar when ground still
  meets it when it lands later.
- Each step of the bar is one hex digit: 16× the work.

Equivalently, the age at which the bar reaches `d` is about
`range^((64 − d) / 63)` blocks. Examples (range → blocks to reach bar `d`):

| range | bar 10 | bar 7 | bar 4 | bar 1 |
|---|---|---|---|---|
| 125 (a raid on a planet with shield 125) | ~63 | ~79 | ~99 | 125 |
| 14,000 (mine) | ~3,580 | ~5,640 | ~8,890 | 14,000 |
| 28,000 (refine) | ~6,480 | ~10,560 | ~17,190 | 28,000 |

A block is roughly 5.3 to 5.8 seconds, so a mine reaches bar 10 after about
5.5 hours and bar 1 after about 22 hours.

## Where each range comes from

| kind | range | source |
|---|---|---|
| MINE | 14,000 | the extractor type |
| REFINE | 28,000 | the refinery type |
| BUILD | the struct type's build difficulty | `structs-combat-doctrine/struct-types.md` |
| RAID | the target planet's live `planetaryShield` | moves with every shield struct built or destroyed |

The anchor for MINE and REFINE is the planet's ore clock; for BUILD the
struct's build start; for RAID the planet's raid clock (`blockStartRaid`).

The proof input is `{object}MINE{anchor}NONCE…` (and REFINE, BUILD, RAID
likewise): when only the raid shield moves, the input is unchanged and only
the acceptance bar shifts, which is why a running raid proof can be re-tuned
without losing work.

## Reading it from the chain

`structs_intel {query:"query", args:{type:"work", filter:{by:"player", value:"<player id>"}}}`
returns each open piece of work with `category`, `object_id`, `target_id`,
`block_start` and `difficulty_target` (the range). That record is
authoritative; never compute a raid range from memory.
