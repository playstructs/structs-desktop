---
name: structs-fleet-ops
description: "Run a Replicant team in Structs. Identify existing virtual players, separate a read-only watcher from a producer, verify policy scope, manage profiles and stop Orders safely."
chain: v0.24.0
---

# Replicants and fleet operations

Start read-only. Use the `structs-game-loop` mandate for each player and
signer. A preview is never permission. `ask_first` requires approval for
each write and signature. It rules out unattended signing. Authorize creation, grants,
production, transfers, spending, combat and Comms separately. See
[loops.md](loops.md) for settings.

## What a virtual player is

An extra Structs player derived from the same mnemonic at another HD index,
joined to the player's guild (the guild fronts the join fee; no Alpha needed).
Keys never leave the app. Each has its own charge bar, planet and fleet.

- `structs_players {command:"list"}`: registry and status.
- `{command:"roster", limit?, offset?, role?}`: team overview from local
  caches, instant at any size: team totals plus one page of players.
- `{command:"state", player}`: one player's on-chain state.
- `{command:"act", player, action, args}` signs as that player with its
  own key. A raw `tx` can sign immediately without preview. `player` is an HD index, address or player id; `"primary"` or `0`
  signs as the primary.

## Two existing Replicants, one shift

1. Read the list and roster. Match each ID to its address, signer, guild
   and live state. Include the primary in the review. Check proofs, pending
   transactions and what the human is already doing.
2. Read `structs_policy {command:"orders", config:{action:"status"}}`,
   `{action:"show"}` and `{action:"players"}` with **no change**. Check
   profiles, enabled loops, per-player exclusions, holds and actual grants.
   Also inspect `structs_policy {command:"list"}`. The separate `auto_refine`
   policy defaults on and can activate and submit for the primary after
   mining even with Harvest off. Resolve conflicts before proceeding.
3. **Watcher** observes threats with `structs_events {threats_only:true, team:true}`.
   Report privately to the human. No signer, movement, post or rally is
   needed. A role name cannot enforce read-only access.
4. **Producer** checks today's rigs and deadlines. Propose a supervised
   step for that ID only. If authorized, use `structs_players act` for the
   named player, verify activation and completion separately and record
   credited steps and any payout. Leave Sweep, Infuse, Build and planet
   replacement out of a production-only mandate.
5. Stop on human takeover, an unexpected order or signer, a threat, low
   power, changed attempt or end of shift. Report each ID's outcome,
   outstanding submissions, remaining limits and the next human choice.

## Can one player work unattended?

The Orders document, individual player switches and combat doctrine are
separate controls. Use a supervised turn if any boundary is unverified.

- These eight Orders support per-player exclusions:
  `harvest`, `build`, `sweep`, `defend`, `response`, `raid`, `patrol`,
  `rebuild_losses`. A per-player `change:{hold:true}` leaves Defend,
  Response and Rebuild losses available. It cannot isolate a watcher.
- For example, `structs_policy {command:"orders", config:{action:"players", players:["1-42"], change:{orders:["harvest"], on:false}}}`
  **writes immediately**. It excludes that player from Harvest. Show the
  proposed changes to the player before sending. Switching on an Order
  for a group can also start it globally and exclude other current IDs.
  Inspect `woke`, `dropped_writes`, then reread status and exclusions.
- Infuse, Replicate, Cluster and System Orders (including Delegation) have
  account-wide scope. Check separate tasks and manual signers. For a
  producer, verify every other ID's exclusions, `include_primary`, and
  `auto_explore:false`. Recheck on roster changes. A missed permission,
  existing Order or shared signer can defeat isolation. Avoid presets.

## Create only when requested

- Confirm terms, new public identity, active guild, name, index and the
  broad delegation first. Desktop attempts a **PermAll** grant from the new
  player to the primary. Delegation defaults on and can restore a missing
  grant. Check
  `state` for primary control. For a proof-only helper use narrow hash
  permissions instead (see `structs-proof-of-work`).
- Check `structs_players {command:"capacity"}` and calculate the entry
  station share **after** adding a connection, counting depots and caps
  (see `structs-energy-economy`). Check existing members still fit.
- `structs_players {command:"create", name:"<3–20 chars>", role?:"bait"|"productive"|"raider"}`
  creates one player. On timeout reconcile signup before retrying.
- Only for an approved first exploration with no planet or pending receipt,
  use `structs_players {command:"act", player:"<id>", action:"explore"}`.
  Confirm the planet, fleet and Command Ship. Review Orders before turning
  any on.

## Roles and behaviour profiles

| role | purpose |
|---|---|
| `bait` (Decoy) | mines only, so ore piles up as a lure for raiders |
| `productive` | runs the flywheel: mine → refine → send Alpha to the primary |
| `raider` | the expendable offensive arm autoraid flies; keeps a refinery to refine seized ore |
| `founder` | made only by `found_guild`; holds a guild; never changes role |

`structs_players {command:"role", player, role}` sets one.

A behaviour profile is a player-authored bundle of loadout, capabilities
(`raids`, `refines`, `explore_when_drained_only`, `sweeps_alpha`,
`auto_defends`), defence stance and temperament that replaces the fixed roles:

- `{command:"profile", args:{action:"list"}}`, `{action:"show", id}` (renders
  what it would actually build and which ambits it answers: check this before
  assigning), `{action:"fork", from, id}`, `{action:"rename"}`, `{action:"set"}`,
  `{action:"delete"}`, `{action:"assign", player, profile}`.
- Built-ins cannot be edited or deleted: fork them.
- Capabilities only switch behaviour off; they never add new powers.
- A bad loadout persists until hulls die or are trashed, so preview first.

## Variance

How much the bots vary when they have a choice:
`{command:"variance", args:{preset:"off"|"measured"|"human"|"wild"}}` or per
role `{raider:{temperature, mistake_rate, hesitate_min_ms, hesitate_max_ms}, bait:{…}, productive:{…}}`.
Temperature 0 always takes the best move; higher samples from the good ones;
`mistake_rate` is the chance of a deliberately worse but legal move. Hard
safety gates are never sampled. The primary always plays at 0. If chain
rejects rise after a change (`structs_system {command:"tx"}`), turn it down.

## The loops

Read live settings first. Native loops can act without further prompts.

| loop | does | switch |
|---|---|---|
| harvest | takes each player's mine and refine step every UTC day; re-explores mined-out planets | `structs_players harvest` |
| autobuild | fills free slots with a defensive loadout and completes builds | `structs_players autobuild` |
| autodefend | assigns idle combat structs to defend | `structs_players autodefend` |
| autoresponse | answers raids on the team | `structs_players autoresponse` |
| autoraid | picks raid targets and dispatches raiders | `structs_players autoraid` |
| infuse | keeps N g of the primary's Alpha in reserve; infuses the rest, or with `target_builds` only what holds that many builds of room | `structs_players infuse` |
| sweep | sends virtual players' Alpha to the primary past a threshold | standing orders `sweep` |
| replicate | creates new virtual players as room allows | standing orders `replicate` |
| Rebuild losses | rebuilds a destroyed Command Ship, from autobuild's walk and from autoresponse | policy `auto_rebuild_losses` (its own switch; holding Build does not stop it) |

Each loop is an **Order**: Harvest, Build, Infuse, Sweep, Replicate, Cluster
work, Cluster sign, Defend, Response, Raid, Patrol, Rebuild losses, Delegation
and Damage control. The player sees them in the Console's Armada room.
`structs_policy {command:"orders", config:{action:"status"}}` reads every
Order's state.

Pairings that matter:

- Harvest auto-explore destroys planetary structures and progress. Leave it
  off without specific approval for those losses and a separate rebuild plan.
- **Sweep before infuse.** Infuse only works the primary's own Alpha.
- For "sweep but don't infuse", check that Infuse is off first. Resolve
  any conflict with the player before sweeping.
- Economy loops defer a player under raid (180 s per alarm) so the defender
  keeps its charge; one charged action per player per block is shared by every
  loop.

A doctrine preset changes several settings in one call. Price and authorize
all affected Orders before using
`structs_doctrine {command:"set", preset:"turtle"|"economy"|"balanced"|"warfighter"}`.

## Standing orders and mandates

The economy loops, profiles, assignments and mandates are one versioned
document:

- `structs_policy {command:"orders", config:{action:"show"}}`.
- `{action:"check", document}` / `{action:"diff", document}` before
  `{action:"apply", document, author?}` (all or nothing).
- `{action:"hold", scope:"stand_down"|"all"|{ids:[…]}}` holds Orders
  (`halt` is the same as scope `"all"`); `{action:"resume", ids?}` releases
  them.
- `{action:"save", name}`, `{action:"library"}`, `{action:"load", name}`,
  `{action:"history"}`.
- **Mandates** such as `mandates: {"auto_sweep": {"max_tx_per_hour": N}}`
  limit landed transactions per loop context over a rolling hour. They
  enforce neither per-player isolation nor a spend ceiling. Ask before
  changing caps. Wait at the cap and check for pending sends.
- `stand_down` holds Defend, Response, Raid, Patrol, Build and Rebuild losses.
  Harvest and Sweep can continue. `halt` holds all Orders. Neither reverses
  broadcasts, revokes grants or guarantees that independent work stops.
  A raid abort bringing the fleet home can still run. The Console's
  **Pause signer** blocks new local signing across accounts.
  Inspect `structs_hash {command:"list"}`, MCP tasks, receipts and Orders
  separately. Resume only explicitly approved held IDs.

## Health

`structs_system {command:"loops"}` (liveness per loop), `{command:"schedule"}`
(why each loop ran or skipped), `{command:"tx"}` (failures by loop). A healthy
economy shows proof completions when steps are due. Verify the credits.

Do not risk distinctive players (unusual loadouts, hand-named) in experiments;
prefer interchangeable generated workers. The primary is never an experiment
subject.
