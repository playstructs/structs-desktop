---
name: structs-proof-of-work
description: "Plan Structs daily steps, build and raid proofs. Check attempts, deadlines, cost, delegation, signer approval and MCP Tasks when starting or troubleshooting work."
chain: v0.24.0
---

# Proof of work

Start read-only. Check the owner, signer, time left and existing tasks.
Follow `structs-game-loop`. A preview is never permission. With `ask_first`,
require approval for each write and signature. Distinguish three decisions.

- **Compute only.** A CLI helper with `--proof-only` keeps the result local.
  A human can own activation and submission. Keep proofs and keys private.
- **Compute and submit.** Desktop work can submit when solved. Before
  launch, obtain approval covering the specific completion, ID and deadline.
- **Recurring work.** Harvest and Cluster Orders need their own scope and
  stop plan. Check affected players, signing authority and any auto-explore.

For human-only signing, also read `structs_policy {command:"list"}`.
The separate `auto_refine` policy defaults on and can activate and submit
for the primary after mining even with Harvest off. Verify it is disabled
and resolve pending tasks before starting. Ask before changing policy.

## Two kinds of work

Check [difficulty.md](difficulty.md) for the exact target. Budget inclusion
time and use measured throughput on this device.

| kind | cost | waiting |
|---|---|---|
| **MINE, REFINE** | fixed per step, 600 million expected hashes under default rules | saves nothing, and a missed day loses the run |
| **BUILD, RAID** | falls with age, over a range in blocks | makes it cheaper |

## Mining and refining: one step a day

- Each **player** has one mine step and one refine step per UTC day, however
  many rigs they own. The day resets at 00:00 UTC.
- Each new activation spends 2 charge. Confirm commitment and read the
  challenge, attempt, owner, window deadline and first legal height. A live
  step reserves rig power. Resume it without activating again. Submission
  requires at least the next block after activation and costs no charge.
- Before submitting, check the same attempt and challenge, no submission
  blocker and time for inclusion before the deadline. An idle rig can be
  done today or waiting to start. Verify a credited step and any payout
  separately after commitment. A completed step releases the rig's power.
- **Three mine steps on consecutive days** take 1 ore from the planet. **Six
  refine steps on consecutive days** turn 1 stored ore into 1 g of Alpha.
- **Miss a day and the run starts over from step 1.** Finishing a run in
  progress is worth more than starting a new one.
- Mining needs ore left in the planet; refining needs stored ore. Neither can
  be finished while the planet is raided.
- A visitor blocks submission even with the Command Ship home. Keep a
  valid attempt active. When clear, recheck the deadline, inputs, power
  and challenge. Deactivating a rig cancels that attempt.

For supervised play check for a live job first. If needed, activate the rig,
then use `structs_action mine` or `refine` within the signing mandate.

## Builds and raids: two numbers called "difficulty"

| name | what it is | example |
|---|---|---|
| **range** | how many blocks the puzzle takes to ease to trivial | build: the struct type's build difficulty; raid: from the target planet's live shield |
| **bar** | leading zero hex digits the hash needs **right now** | 64 at the start, 1 once the age reaches the range |

The bar groups four bit values. Work halves with each bit removed.
The opening gate is 31 bits. `firstLegalHeight` is the first block the
chain can take a proof if the job and range remain unchanged.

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
builds raises it. A change can close the opening. Requery the live job,
check eligibility and compare a saved result to the current limit only for
the same challenge. Discard candidates on a challenge change.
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
  transaction already signed can still land. Check for a receipt.
- A task that was running when the app stopped is reported `failed`, saying so;
  check receipts, the live attempt and authorization before restarting.

Without Tasks, `structs_hash start` returns at once with the task id and
`progress` follows the job.

## Delegated hashing

Another player can submit your proofs, and you theirs:

- For completions on already active rigs use only the required hash bits.
  Mine is 2097152 and refine 4194304, together **6291456**. Check effective
  address and object permissions. Keep activation with the player.
  `PermHashAll` (15728640) also covers build and raid proofs.
- Adding `PermPlay` enables exploration, attacks and irreversible trash.
  `PermTokenInfuse` can burn generator fuel or stake funds from another
  registered address of the same player. Keep reserves under a separate
  authority. Ask before any permission change.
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

- `work failure` can mean a new target, a changed challenge, rollover or
  a step already credited. Re-read the job and receipt before retrying.
- Proofs solved but nothing landing: look at `structs_system {command:"tx"}`;
  a mine or refine step waiting to sign is lost at 00:00 UTC.
- Hashing never starts: `structs_system {command:"status"}` and
  `{command:"watchdog"}`; check `structs_hash {command:"config"}` shows
  `enabled`.
