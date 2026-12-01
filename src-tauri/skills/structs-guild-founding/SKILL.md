---
name: structs-guild-founding
description: "Founding and running a Structs guild: found_guild planning, founder contexts (as:<label>), the personal vs treasury power route, entry substations, membership and join policy, ranks, and join-proxy signup. Load when the player wants to found a guild, manage one they own, change membership, or run guild-owned power."
chain: v0.23.0
---

# Guild founding and management

Every guild action is in the **guild** authority area: below Autonomous the
server puts it to the player, so just make the call. Most guild calls preview
until sent again with `confirm:true`. Show the preview, then confirm. The full
op list is in [operations.md](operations.md).

## Chain facts that shape a founding (v0.22+)

- Founding needs no reactor of your own: any unjailed reactor will do.
- It costs **2 g of Alpha** from the founder's vault, and the guild-create
  message is a priced transaction (paid gas).
- A new guild is **open** (join minimum 0) from its first block, with no name
  and no substation. Set policy, name and power straight away.
- The guild records the player's first address as `creator`, not the signer;
  bind anything you track to the owner.
- Changing the guild's entry substation moves no one: existing members must be
  connected to the new substation individually.

## Plan, then run

`structs_action {action:"found_guild", args:{name, tag?, members?, policy?:"application"|"invite"|"stake"|"open", hosting?:"none"|"self", endpoint?, pitch?, reactor?, power?:"personal"|"treasury", substation?:"new"|"none"|"<4-N>", founder?:"you"|"new", label?}}`

It plans the whole founding (power, join policy, name) and runs it step by
step. Without `confirm:true` it previews: owner and name checks, jailed
reactor, vault balance, the founder's power before and after, members-sized
power, and blocking issues with the stage that fixes each. Re-preview right
before confirming; a stale preview signs old answers.

Follow a plan with `{op:"status"|"resume"|"abandon", label?}`; `{op:"list"}`
shows every plan. Resumed steps adopt whatever the chain already holds, so a
failed run is resumed, not restarted. Foundings queue one at a time.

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
headroom, the substation's 10% operating loss). The treasury route has not yet
been run on the live chain: preview carefully and verify each step.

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

- Read: `structs_action {action:"guild", args:{op:"overview", guild_id?}}`.
- Join policy and gates: `bypass_request` / `bypass_invite {level:"closed"|"permissioned"|"member"}`,
  `join_minimum {amount}`, `entry_rank {rank}`, `entry_substation {substation}`.
- Answering players: `invite`, `invite_revoke`, `approve`, `deny`, `kick`
  `{player, substation?}`; `set_rank {player, rank}`.
- Your own membership: `request {substation?}`, `accept_invite {substation?}`,
  `request_revoke`, `decline_invite`.
- Applications never expire and carry no note; answer them.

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
  carrying Admin confer nothing on v0.22+).
