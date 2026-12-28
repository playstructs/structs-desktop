# Guild, treasury, provider and substation operations

These are `structs_action` operations. Check the operation and signer
before acting. Use a supported preview to review scope, then obtain approval
before `confirm:true`. `as:"<label>"` selects a labelled founder. Verify the
owner, key and effective permissions for that context separately.

## guild

`{action:"guild", args:{op, guild_id?, as?, …}}`

| op | args | notes |
|---|---|---|
| `overview` | — | read-only |
| `join_proxy_challenge` | `address` | read-only: text the new player must sign |
| `join_proxy` | `address, proof_pub_key, proof_signature, substation?, name?, pfp?, pfp_attributes?` | signs a player up into the signer's guild |
| `primary_reactor` | `reactor` | |
| `owner` | `player` | hands the guild over; irreversible for the signer |
| `pfp` | `pfp` | |
| `rank_permission` / `rank_permission_revoke` | `object?, permissions` (number or names like `membership,substation_connection`), `rank` | never Admin |
| `invite`, `invite_revoke`, `approve`, `deny`, `kick` | `player, substation?` | |
| `set_rank` | `player, rank` | |
| `grant_admin`, `revoke_admin` | `player` | |
| `entry_rank` | `rank` | |
| `entry_substation` | `substation` | moves no existing member |
| `join_minimum` | `amount` | |
| `bypass_request`, `bypass_invite` | `level: closed \| permissioned \| member` | |
| `endpoint` | `endpoint` | |
| `name` | `name` | |
| `rank_sale` | `base, step, minimum_rank, join_enabled` | |
| `convert_in_fee`, `convert_out_fee` | `fee` (0.05 = 5%) | guild bank conversion fees |
| `request`, `accept_invite` | `substation?` | your own membership |
| `request_revoke`, `decline_invite` | — | your own membership |

## treasury (the guild's own power, as its owner)

`{action:"treasury", args:{op, guild_id?, as?, …}}`

| op | args |
|---|---|
| `status` | read-only: vault, capacity, allocations, substations |
| `fund` | `amount` (ualpha, signer's vault → guild vault) |
| `stake`, `unstake` | `amount, reactor?` (default the guild's primary reactor) |
| `allocation_create` | `type: automated \| dynamic \| static, power?` (mW) |
| `allocation_update` | `allocation, power` |
| `substation_create` | `allocation` |
| `allocation_connect` | `allocation, substation` |
| `player_connect` | `player, substation` |
| `substation_name` | `substation, name` |

Order for a treasury-powered guild: fund → stake → allocation_create
(automated) → substation_create → set it as the entry substation → player_connect
each existing member → name it.

## provider (selling energy)

`{action:"provider", args:{op, provider_id?, as?, …}}`: `list` (read-only),
`withdraw`, `capacity_min` / `capacity_max` / `duration_min` / `duration_max`
`{value}`, `access {policy: open | guild | closed}`, `delete` (32 agreements a call: repeat
until the provider is gone; it is closing from the first call and that cannot be
undone), `recover` (collects what a finished delete could not pay out). `list`
shows the rate capacity, and whether it is closing or on hold (the chain has set
its reserve aside: no new business).

## substation

`{action:"substation", args:{op, substation_id?, value?, as?}}`: `list`
(read-only: share, connections, per-player cap, whether you may change it), or
`connection_max {value}` (mW, 0 = unlimited). The cap is a ceiling, never a
guarantee; lowering it can cut power to connected players, and the preview
names them.

## depot (a guild's Fleet Depot, `12-<guild number>`)

Every op but `market` and `show` previews unless `confirm: true`. Amounts are
whole base units of the depot's token.

| op | args |
|---|---|
| `market` | read-only: every depot, its prices, stock and power |
| `show` | `depot, player?`: read-only; what that player could buy, sell and place |
| `buy` | `depot, type_id, slot, player?, ambit?, max_total?` |
| `sell` | `depot, struct, player?, min_total?`: runs a proof, then signs; the ship is gone |
| `sabotage` | `depot, type_id, player?`: destroys stock a depot lacks the power for |
| `fund`, `withdraw` | `depot, amount, denom?` (guild vault ↔ depot vault) |
| `list` | `depot, type_id, bid, ask, maximum` (0 = not buying / not selling) |
| `connect` / `disconnect` | `depot, station` / `depot` |
| `import` | `depot` (receiving), `from, type_id, quantity, max_total?` |

## founder

`{action:"founder", args:{op:"list"}}`, `{op:"show", label}`,
`{op:"label", founder, label}`.
