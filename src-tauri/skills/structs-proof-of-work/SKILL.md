---
name: structs-proof-of-work
description: "Structs proof of work: difficulty as a decay RANGE vs the leading-zero BAR, when a mine, refine, build or raid proof is worth starting, the planet-anchored ore clock (v0.21+), delegated hashing, the structs_hash commands, and MCP task status for proofs. Load when starting, waiting on or cancelling a proof, when proofs fail with work failure, or when tuning the hashing engine."
chain: v0.23.0
---

# Proof of work

Mining, refining, building and raiding each finish with a SHA-256 proof the
app grinds locally (about 200M hashes/s on a GPU). The maths is in
[difficulty.md](difficulty.md).

## Two numbers called "difficulty"

| name | what it is | example |
|---|---|---|
| **range** | how many blocks the puzzle takes to decay to trivial; fixed per kind | mine 14,000; refine 28,000; build: the struct type's build difficulty; raid: the target planet's live shield |
| **bar** | leading zero hex digits the hash needs **right now** (1 to 64) | 64 at the anchor, falling to 1 when the age reaches the range |

The bar falls as the anchor ages: `bar = 64 - max{k ≤ 63 : range^k ≤ age^63}`.
At age = range the bar is 1. Every step down the bar is 16× less work.
Never confuse the two: `structs_hash start`'s `difficulty_target` is the RANGE.

## When a proof is worth starting

- **Waiting is cheaper than grinding.** One measured raid proof was difficulty
  38 (ETA 32 min) fresh and difficulty 10 (ETA 8 min) twenty-five minutes later.
- Mine and refine cycles do not expire. An old anchor is just a cheap proof;
  completing it starts the next cycle automatically.
- Let the harvest loop decide: it starts each proof once the bar has decayed to
  its threshold (default 4, patient; about 10 harvests roughly 6 h after the
  last cycle). See `structs-fleet-ops`.
- Grind early only when time matters more than hashing: a raid window, a
  Command Ship rebuild (the planet stays raidable and the fleet grounded until
  that build proof lands), or a struct needed for defence.
- `structs_intel {query:"forecast", args:{kinds:["mine","refine","build","raid"]}}`
  gives the first block height the chain will accept each one.

## The ore clock lives on the planet (v0.21+)

- One mining clock and one refining clock per **planet**
  (`planetAttributes.blockStartOreMine` / `blockStartOreRefine`), shared by
  every rig on it. The struct's own fields of the same name always read 0:
  never trust them.
- A cycle begins when the struct comes online. An anchor of 0 means no cycle:
  re-activate the struct to start one.
- Mining and refining **pause while the planet is raided**; the difficulty keeps
  decaying, so the proof is cheaper afterwards.
- Cross-check with the work record:
  `structs_intel {query:"query", args:{type:"work", filter:{by:"player", value:"<player id>"}}}`
  returns `block_start` and `difficulty_target` exactly as the chain holds them.

## Raid proofs

The range is the target planet's **live** shield. Destroying shield structs
lowers it (your proof gets easier); a defender who builds raises it, which
would void a proof ground against the old value. The app re-tunes a running
raid proof when the shield moves, keeping its progress. Re-read the work record
before submitting by hand. See `structs-raid-ops`.

## Commands

- `structs_hash {command:"list"}`: every task plus the engine config.
- `{command:"progress", task_id:"5-1386"}`: one task.
- `{command:"start", task_id, task_type:"MINE"|"REFINE"|"BUILD"|"RAID", block_start?, difficulty_target?, target_id?}`:
  `block_start`/`difficulty_target` are optional for MINE/REFINE (resolved from
  the planet's ore clock and the struct type) and required for BUILD/RAID;
  `target_id` is the planet for RAID. Usually prefer `structs_action mine/refine/build/raid`,
  which start the proof for you.
- `{command:"stop", task_id}`: cancel one task.
- `{command:"config"}` reads the engine; with values it changes it:
  `engine:"auto"|"cpu"|"gpu"`, `difficulty_start` (1 to 64: the bar a worker
  waits for before grinding; lower waits longer for an easier proof),
  `max_concurrent` (1 to 64), `auto_tune` (adaptive tuner).
  `enabled:false` cancels every running task and needs `confirm:true`; change
  engine settings only when the player asked.
- `structs_system {command:"pow"}`: solve stats per engine.

## MCP Tasks

On a client that supports MCP Tasks, mining, refining, building and raiding
calls (`structs_action mine|refine|build|raid`, `structs_players act` with
those actions or `complete_build`, `structs_hash start`, `structs_players raid`,
and `structs_sequence`) return a task instead of a blocking reply:

- Its status message shows what is happening now, for example
  "Mining 5-1386: 41% · difficulty 7 · ETA 2h 10m on GPU".
- Read the task's status rather than polling `structs_hash progress`.
- **Cancelling the task stops the proof.** Cancelling is cooperative: a
  transaction already signed still lands, and the task ends with what really
  happened.
- A task that was running when the app stopped is reported `failed`, saying so;
  start the work again.

Without Tasks, `structs_hash start` returns at once with the task id and
`progress` works as before.

## Delegated hashing

Another player can submit your proofs, and you theirs:

- The chain has four grantable bits: hash build, hash mine, hash refine, hash
  raid (together PermHashAll = 15,728,640). A grant lets a helper finish your
  proofs and nothing else: no tokens, no structs, no account.
- Grant on your player object to one helper, or guild-wide by rank (rank is the
  worst rank allowed; 0 means unset).
- Every completion emits a receipt naming who did the work and at what
  difficulty.
- Completions cost **no charge**. A submitter spends a transaction (one in
  flight per address), so spreading submission across addresses adds
  throughput. One proof per object per block: a duplicate completion is
  rejected.
- The **Cluster** runs this: the `crew` block of the standing orders
  (`structs_policy {command:"orders", config:{action:"show"}}`) and two
  Industry Orders, Cluster work (the hashing) and Cluster sign (submitting
  the completions). Members are **in sync** (Synchronized) or
  not; a hash ask in a guild rally is answered by being in sync.
- **Cluster priority.** A guild member whose on-chain rank meets the guild's
  ladder can direct the Cluster (Guilds & Galaxy › Guild command › Direct ▸):
  a member's own mine or refine goes first from the next rendezvous, ahead
  of pay. The app reads the priority on its own; `structs_comms {command:"guild"}`
  shows it.

## Troubleshooting

- `work failure for input (…)`: the bar was not met at inclusion. Check the
  range first (a raid proof ground against the wrong shield), then the anchor.
  The block in the error is the chain's anchor, not ours.
- Proofs solved but nothing landing: look at `structs_system {command:"tx"}`;
  completions waiting to sign go stale only if the anchor moved.
- Hashing never starts: `structs_system {command:"status"}` and
  `{command:"watchdog"}`; check `structs_hash {command:"config"}` shows
  `enabled`.
