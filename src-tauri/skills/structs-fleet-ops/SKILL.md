---
name: structs-fleet-ops
description: "Running virtual players in Structs: creating and bootstrapping them, delegation to the primary, roles and behaviour profiles, variance, the native loops (harvest, autobuild, autodefend, autoresponse, autoraid, infuse, sweep, replicate) and their hourly transaction caps. Load when creating or managing virtual players, switching or tuning a loop, or when the roster looks idle or stuck."
chain: v0.24.0
---

# Fleet operations

Every loop's arguments are in [loops.md](loops.md).

## What a virtual player is

An extra Structs player derived from the same mnemonic at another HD index,
joined to the player's guild (the guild fronts the join fee; no Alpha needed).
Keys never leave the app. Each has its own charge bar, planet and fleet.

- `structs_players {command:"list"}`: registry and status.
- `{command:"roster", limit?, offset?, role?}`: team overview from local
  caches, instant at any size: team totals plus one page of players.
- `{command:"state", player}`: one player's on-chain state.
- `{command:"act", player, action, args}`: act as that player, signed by its
  own key. `player` is an HD index, address or player id; `"primary"` or `0`
  signs as the primary.

## Create and bootstrap

1. Check room first: `structs_players {command:"capacity"}` (how many more
   players the entry substation can power). Oversubscribing the substation
   knocks players offline.
2. `structs_players {command:"create", name:"<3–20 chars>", role?:"bait"|"productive"|"raider"}`.
3. **Explore once.** A new player is an empty guild member: no planet, fleet or
   Command Ship, and the loops cannot bootstrap it.
   `structs_players {command:"act", player:"<id>", action:"explore"}`. Batch a
   few at a time.
4. From then on autobuild fills the loadout, harvest mines and refines,
   autodefend arms.

Delegation: holding a player's key is not authority on chain. Each virtual
player grants the primary full control (PermAll) on its own player object; the
app does this at creation and backfills it. Grants cost no charge. A player
that grants another player full control is what the game reads as a bot (a
replicant).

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

Native loops run in the app with their own settings; each is off until enabled.

| loop | does | switch |
|---|---|---|
| harvest | takes each player's mine and refine step every UTC day; re-explores mined-out planets | `structs_players harvest` |
| autobuild | fills free slots with a defensive loadout and completes builds | `structs_players autobuild` |
| autodefend | assigns idle combat structs to defend | `structs_players autodefend` |
| autoresponse | answers raids on the team | `structs_players autoresponse` |
| autoraid | picks raid targets and dispatches raiders | `structs_players autoraid` |
| infuse | keeps N g of the primary's Alpha in reserve; infuses the rest, or with `target_builds` only what holds that many builds of room (was Keep me powered) | `structs_players infuse` |
| sweep | sends virtual players' Alpha to the primary past a threshold | standing orders `sweep` |
| replicate | creates new virtual players as room allows | standing orders `replicate` |
| Rebuild losses | rebuilds a destroyed Command Ship, from autobuild's walk and from autoresponse | policy `auto_rebuild_losses` (its own switch; holding Build does not stop it) |

Each loop is an **Order** with a room: Industry (Harvest, Build, Infuse,
Sweep, Replicate, Cluster work, Cluster sign), Military (Defend, Response,
Raid, Patrol, Rebuild losses), System (Delegation, Damage control).
`structs_policy {command:"orders", config:{action:"status"}}` reads every
Order's state by room, as the player's Orders band does.

Pairings that matter:

- **harvest's auto-explore needs autobuild on.** Exploring destroys every
  planetary struct; without autobuild the player lands on an empty planet and
  goes idle.
- **Sweep before infuse.** Infuse only works the primary's own Alpha.
- If the player says "sweep but don't infuse", switch infuse off first: it
  runs on its own interval.
- Economy loops defer a player under raid (180 s per alarm) so the defender
  keeps its charge; one charged action per player per block is shared by every
  loop.

Doctrine presets switch coherent bundles in one call:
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
- **Mandates**: `mandates: {"auto_sweep": {"max_tx_per_hour": N}}` caps how many
  transactions a loop may land per rolling hour; a send past the cap is skipped
  and recorded. Raising a cap is always put to the player; lowering is the
  agent's call. When a loop is at its cap, hold until the hour rolls on.

## Health

`structs_system {command:"loops"}` (liveness per loop), `{command:"schedule"}`
(why each loop ran or skipped), `{command:"tx"}` (failures by loop). A healthy
economy always shows proof completions in the tx record.

Do not risk distinctive players (unusual loadouts, hand-named) in experiments;
prefer interchangeable generated workers. The primary is never an experiment
subject.
