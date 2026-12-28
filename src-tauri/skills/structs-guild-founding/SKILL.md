---
name: structs-guild-founding
description: "Founding and running a Structs guild: found_guild planning, founder contexts (as:<label>), the personal vs treasury power route, entry substations, membership and join policy, ranks, join-proxy signup, and Guild command in the guild you serve in (the ladder, rallies, Cluster priority, the War plan and Adopt). Load when the player wants to found a guild, manage one they own, change membership, run guild-owned power, or answer a War plan."
chain: v0.24.0
---

# Guild founding and management

Start read-only. Identify the owning guild, player, founder context, signer
and rank. Follow the `structs-game-loop` mandate. A preview is never permission.
With `ask_first`, confirm each write and signature. Obtain specific approval for
founding, new accounts, migrations, permission changes and irreversible
actions. Authorize posts, policy changes and treasury spending separately.
Use `confirm:true` only for the approved, unchanged plan. Check each receipt
and actual state before continuing. See [operations.md](operations.md).

## Chain facts for founding

- Founding needs no reactor of your own: any unjailed reactor will do.
- It costs **2 g of Alpha** from the founder's vault, and the guild-create
  message is a priced transaction (paid gas).
- A new guild is **open** (join minimum 0) from its first block, with no name
  and no substation. Set policy, name and power straight away.
- The guild records the player's first address as `creator`, not the signer;
  bind anything you track to the owner.
- Every guild has a **Fleet Depot** (`12-<guild number>`) that
  buys and sells ships for the guild's token: `structs_action depot` (ops in
  operations.md). A depot connected to a substation counts as one connection
  there, and stock it lacks the power for can be destroyed by any player.
- Changing the guild's entry substation moves no one: existing members must be
  connected to the new substation individually.

## Plan, then run

`structs_action {action:"found_guild", args:{name, tag?, members?, policy?:"application"|"invite"|"stake"|"open", hosting?:"none"|"self", endpoint?, pitch?, reactor?, power?:"personal"|"treasury", substation?:"new"|"none"|"<4-N>", founder?:"you"|"new", label?}}`

It plans the whole founding (power, join policy, name) and runs it step by
step. Without `confirm:true` it previews: owner and name checks, jailed
reactor, vault balance, the founder's power before and after, members-sized
power, and blocking issues with the stage that fixes each. Re-preview right
before confirming; a stale preview signs old answers.

Inspect the plan with `{op:"status", label?}` or `{op:"list"}`. Reconcile
receipts before any retry. `resume` can sign immediately. Review each
remaining effect and obtain authority before resuming or abandoning.
Foundings queue one at a time.

Bare founding: `{reactor_id, endpoint, entry_substation_id}` founds with
nothing else (costs 2 Alpha).

## Choosing the power route

| route | how | pick when |
|---|---|---|
| `personal` | the founder infuses, allocates their own capacity into a new substation | small guilds; the founder wants to keep control in their own name |
| `treasury` | fund the guild's vault, stake it into a reactor as the guild, automated allocation and substation owned by the guild | more than about 25 members, or the founder would have to stake anyway |
| `substation:"<4-N>"` | use an existing substation you may connect players to | power already exists |
| `substation:"none"` | found only (policy, name) | power comes later |

Leaving `power` empty lets the planner pick. Sizing used by the planner:
allocation ≈ members × 2.18 kW × 1.5 / 0.9 (upper-quartile member draw, 50%
headroom, the substation's 10% operating loss). Validate the actual
post-join share against agreed peak service. Include connected depots even
when empty, existing load, upstream commitments and any per-connection cap.
See `structs-energy-economy` for a worked example.

## Founder contexts

To found a guild without touching the primary or the fleet, create a dedicated
founder account:

- `found_guild {founder:"new", label:"acme", …}` (a label implies a new
  founder). Labels are 2 to 32 characters, lower-case letters, digits and
  `-_.`, starting with a letter. The founder is funded from the primary's
  vault and named by the label; each label keeps its own plan.
- Later, pass `as:"<label>"` to `guild`, `treasury`, `provider` and
  `substation` to sign as that founder instead of the primary.
- `structs_action {action:"founder", args:{op:"list"}}`, `{op:"show", label}`
  (guild, treasury, plan), `{op:"label", founder, label}`.
- Founders are hidden from the roster unless you ask for `role:"founder"`, and
  no fleet loop touches them.

**Sign guild-owned power as its owner.** The guild owner passes every
permission check on guild-owned objects, but the signing key must hold each
bit, and a grant on the guild object does not reach guild-owned power. So
treasury, substation and provider operations on guild power must be signed as
the founder that owns the guild (`as:"<label>"`).

## Membership

A join minimum establishes eligibility. A join by infusion can migrate the
**full eligible outside stake** to a different reactor. A 1 Alpha minimum
can therefore move 100 Alpha. Read the actual position, any pending move,
destination validator status, stake cap, diversity, commission and power
dependencies first. Show the full amount and ask before a migration.

Check the chosen substation or default guild entry station across membership
paths. Compare the player's new supply and the share left for everyone.
After approval verify the committed membership, rank, stake and power.

- Read: `structs_action {action:"guild", args:{op:"overview", guild_id?}}`.
- Join policy and gates: `bypass_request` / `bypass_invite {level:"closed"|"permissioned"|"member"}`,
  `join_minimum {amount}`, `entry_rank {rank}`, `entry_substation {substation}`.
- Answering players: `invite`, `invite_revoke`, `approve`, `deny`, `kick`
  `{player, substation?}`; `set_rank {player, rank}`.
- Your own membership: `request {substation?}`, `accept_invite {substation?}`,
  `request_revoke`, `decline_invite`.
- Applications never expire and carry no note. Review them with the player. Pending asks to
  any guild the player holds show as one Needs-you row per guild, with Approve signed by whoever holds that right.

## Join proxy (signing players up into your guild)

1. `guild {op:"join_proxy_challenge", address}` returns the exact text the new
   player's key must sign.
2. The new player's own front end signs it; the agent cannot make that proof.
3. `guild {op:"join_proxy", address, proof_pub_key:"<33-byte compressed hex>", proof_signature:"<64-byte hex>", substation?, name?, pfp?, pfp_attributes?}`
   signs them up into the **signer's** guild. The proof is checked before
   sending.

The signer must be a member holding the membership permission; that same
permission allows kicking, so give a signup agent the worst rank.

## Ranks and rank sales

- `structs_action {action:"rank_quote", args:{target_rank, guild_id?}}`: read-only
  price of a better rank (or admission) in the guild's token.
- `{action:"rank_purchase", args:{target_rank, guild_id?, max_price?}}`.
- As owner: `guild {op:"rank_sale", base, step, minimum_rank, join_enabled}`,
  `rank_permission {object?, permissions, rank}` (never Admin; rank grants
  carrying Admin confer nothing).

## Guild command (the guild you serve in)

A guild coordinates in its own private room, never in a planet's public one.
The player sees it in the Console's Guild room: a guild they own opens on
its treasury, people and power; the guild they serve in opens on Guild
command. `structs_comms {command:"guild"}` reads it all.

- **The ladder.** Who may post a rally, direct the Cluster and publish the
  War plan, by on-chain rank. The guild's on-chain owner publishes it; a
  ladder from anyone else does not count. Rank gates posting, never
  receiving: every member, rank 101 included, gets rallies and plans.
- **Rallies.** A raid on a member: post one, answer it, claim the raid slot
  (`structs-raid-ops`, "Rallying the guild").
- **Cluster priority.** Direct ▸ puts a member's own mine or refine first in
  the Cluster from the next rendezvous, ahead of pay (`structs-proof-of-work`).
- **The War plan.** Versioned guild doctrine: standings (Rival, Ally,
  Partner), Rivals first, Raid's ore floor, the Cluster cap. Each member sees
  only the lines that change something of theirs (`Adopt 4 settings`,
  `1 of 5 settings applies to you`).
  `structs_doctrine {command:"war_plan"}` shows it;
  `{command:"war_plan", plan_action:"adopt", v, lines?}` writes the chosen
  lines as ONE doctrine version by GUILD (local settings, nothing signed);
  `plan_action:"decline"` changes nothing. Both answers are posted to the
  plan. Adopt only when the player wants the guild's plan.
- **Diplomacy.** The Guild room's diplomacy sets a guild's standing: Rival
  (Raid picks them first, Patrol hunts them first), Ally or Partner (never picked; a Partner
  is the allied veto with its own label). The agent sets the same through
  `structs_doctrine {command:"lists", kind:"rival_guild"|"ally"|"partner", id}`.
