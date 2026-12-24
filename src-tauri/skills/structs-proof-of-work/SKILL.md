---
name: structs-proof-of-work
description: "Structs proof of work: the daily mine and refine steps (v0.24+), difficulty as a decay RANGE vs the leading-zero BAR for builds and raids, when a proof is worth starting, delegated hashing, the structs_hash commands, and MCP task status for proofs. Load when starting, waiting on or cancelling a proof, when proofs fail with work failure, or when tuning the hashing engine."
chain: v0.24.0
---

# Proof of work

Mining, refining, building and raiding each finish with a SHA-256 proof the
app grinds locally (about 200M hashes/s on a GPU). The maths is in
[difficulty.md](difficulty.md).

## Two kinds of work (v0.24+)

| kind | cost | waiting |
|---|---|---|
| **MINE, REFINE** | the same all day: about 600 million hashes a step, a few seconds on a GPU | saves nothing, and a missed day loses the run |
| **BUILD, RAID** | falls with age, over a range in blocks | makes it cheaper |

## Mining and refining: one step a day

- Each **player** has one mine step and one refine step per UTC day, however
  many rigs they own. The day resets at 00:00 UTC.
- A step: switch the rig on (it costs charge and holds the rig's power), prove
  the step's hashes, and finishing it switches the rig **off** again. An
  extractor or refinery that is off is normal: it is done for the day, or not
  started.
- **Three mine steps on consecutive days** take 1 ore from the planet. **Six
  refine steps on consecutive days** turn 1 stored ore into 1 g of Alpha.
- **Miss a day and the run starts over from step 1.** Finishing a run in
  progress is worth more than starting a new one.
- Mining needs ore left in the planet; refining needs stored ore. Neither can
  be finished while the planet is raided.
- The struct types still list mining and refining difficulties (14,000 and
  28,000). They no longer price anything.

The harvest loop does all of this. By hand: activate the rig, then
`structs_action mine` or `refine`.

## Builds and raids: two numbers called "difficulty"

| name | what it is | example |
|---|---|---|
| **range** | how many blocks the puzzle takes to ease to trivial | build: the struct type's build difficulty; raid: from the target planet's live shield |
| **bar** | leading zero hex digits the hash needs **right now** | 64 at the start, 1 once the age reaches the range |

Every step down the bar is 16× less work. The chain refuses a proof while the
bar is still above 7: `first_legal_height` is the first block it will take one.
Never confuse the two numbers.

- **Waiting is cheaper than grinding** for a build or a raid.
- Grind early only when time matters more than hashing: a raid window, a
  Command Ship rebuild (the planet stays raidable and the fleet grounded until
  that build proof lands), or a struct needed for defence.
- `structs_intel {query:"forecast", args:{kinds:["mine","refine","build","raid"]}}`
  gives the first block height the chain will accept each one.

## Raid proofs

The range follows the target planet's **live** shield (the first 200 above the
base of 25 count three quarters; see [difficulty.md](difficulty.md)).
Destroying shield structs lowers it (your proof gets easier); a defender who
builds raises it, which would void a proof ground against the old value. The
app re-tunes a running raid proof when the shield moves, keeping its progress.
See `structs-raid-ops`.

## Commands

- `structs_hash {command:"list"}`: every task plus the engine config.
- `{command:"progress", task_id:"5-1386"}`: one task.
- `{command:"start", task_id, task_type:"MINE"|"REFINE"|"BUILD"|"RAID"}`: the
  chain is asked for the open job, so there is nothing else to give. `task_id`
  is the struct, or for RAID the raiding fleet. It is refused when no job is
  open (a rig that is off, a step already done today). Usually prefer
  `structs_action mine/refine/build/raid`, which start the proof for you.
- `{command:"stop", task_id}`: cancel one task.
- `{command:"config"}` reads the engine; with values it changes it:
  `engine:"auto"|"cpu"|"gpu"`, `difficulty_start` (1 to 7: the bar a build or
  raid waits for before grinding; it opens at 7, and lower waits longer for an
  easier proof),
  `max_concurrent` (1 to 64), `auto_tune` (adaptive tuner), `first:["RAID", …]`
  (which kinds a free worker takes first; the rest go cheapest first).
  `paused:true` stops grinding and keeps every proof where it is; prefer it to
  `enabled:false`, but a pause past 00:00 UTC still costs the day's steps.
  `enabled:false` cancels every running task and needs `confirm:true`; change
  engine settings only when the player asked.
- `structs_system {command:"pow"}`: solve stats per engine.

## MCP Tasks

On a client that supports MCP Tasks, mining, refining, building and raiding
calls (`structs_action mine|refine|build|raid`, `structs_players act` with
those actions or `complete_build`, `structs_hash start`, `structs_players raid`,
and `structs_sequence`) return a task instead of a blocking reply:

- Its status message shows what is happening now, for example
  "BUILD 5-1386: 41.0% · difficulty 7 · ETA 5m · 210M h/s".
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
  proofs and nothing else: no tokens, no structs, no account. For a mine or
  refine step that is only the hashing and the submitting: you, or your harvest
  loop, must switch the rig on first, every day.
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
  Orders, Cluster work (the hashing) and Cluster sign (submitting
  the completions). Members are **in sync** (Synchronized) or
  not; a hash ask in a guild rally is answered by being in sync.
- **Cluster priority.** A guild member whose on-chain rank meets the guild's
  ladder can direct the Cluster (the Console's Guild room, Direct ▸):
  a member's own mine or refine goes first from the next rendezvous, ahead
  of pay. The app reads the priority on its own; `structs_comms {command:"guild"}`
  shows it.

## Troubleshooting

- `work failure`: the chain did not take the proof for the job open now. For a
  raid, the shield moved; for a mine or refine, the day turned over or the
  step was already done. Start it again: the job is read fresh.
- Proofs solved but nothing landing: look at `structs_system {command:"tx"}`;
  a mine or refine step waiting to sign is lost at 00:00 UTC.
- Hashing never starts: `structs_system {command:"status"}` and
  `{command:"watchdog"}`; check `structs_hash {command:"config"}` shows
  `enabled`.
