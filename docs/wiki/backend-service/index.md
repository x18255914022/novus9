---
title: "Backend Service & REST API"
source: qoder-repowiki
slug: "backend-service"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Backend Service & REST API

<cite>
**Referenced Files in This Document**
- [index.ts](../../../apps/server/src/index.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [auth.ts](../../../apps/server/src/auth.ts)
- [limiter.ts](../../../apps/server/src/limiter.ts)
- [db.ts](../../../apps/server/src/db.ts)
- [repo.ts](../../../apps/server/src/repo.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
- [desant.ts](../../../apps/server/src/desant.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [shared types and RNG](../../../shared/src/types.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Architecture Overview](#architecture-overview)
4. [Bootstrap and Lifecycle](#bootstrap-and-lifecycle)
5. [Typed Configuration](#typed-configuration)
6. [Request Security](#request-security)
7. [Route Handling and Validation](#route-handling-and-validation)
8. [Persistence: Schema and Migrations](#persistence-schema-and-migrations)
9. [Repository Layer](#repository-layer)
10. [Server-Side Game Systems](#server-side-game-systems)
11. [Real-Time Broadcasting](#real-time-broadcasting)
12. [Settling Pipeline](#settling-pipeline)
13. [HTTP Endpoint Reference](#http-endpoint-reference)
14. [Error Handling Strategies](#error-handling-strategies)
15. [Performance Considerations](#performance-considerations)
16. [Security Considerations](#security-considerations)
17. [Troubleshooting Guide](#troubleshooting-guide)
18. [Conclusion](#conclusion)

## Introduction
The `@novus/server` package is a Node.js Express service that authenticates platform users, validates game actions, settles state forward to the current time, persists results into SQLite, and broadcasts season events over WebSockets. It also exposes a small signed-token bridge endpoint used by an external second game.

At startup the process derives configuration from environment variables, opens an in-process SQLite database in WAL mode, constructs an application context holding the DB handle, config, deterministic RNG, time source, WebSocket hub placeholder, and per-player rate limiter, builds the Express router with all routes, mounts the WebSocket hub on top of the HTTP server, starts the season record, schedules the 30-second season ticker, and begins listening for HTTP connections.

The service is strict about input: tap counts must be positive integers bounded by `MAX_TAP_BATCH` (40), mega-hit claims must be within the batch size, vein-tap arrays are validated slot-by-slot against the asteroid node count and must sum exactly to the requested taps minus mega hits, and every mutating route runs full settlement before applying user actions so offline progress is never lost.

## Project Structure
The server lives under `apps/server/src` as a set of single-responsibility modules:

| File | Responsibility |
| --- | --- |
| `index.ts` | Bootstrap: derive `DB_PATH`, open DB, build `AppContext`, start static client serving, mount WS hub, start season, schedule ticker, listen. |
| `config.ts` | `ServerConfig` interface plus `configFromEnv`, plus `AUTH_MAX_AGE_MS` and `SESSION_TTL_MS`. |
| `auth.ts` | `verifyTelegram` / `verifyVk` signature checks, dev gate, and `authenticate` producing a session token plus pre-mutation state. |
| `limiter.ts` | `TokenBucket` with `take(key, requested, now)` at `TAP_RATE_LIMIT`, with idling prune. |
| `app.ts` | Express app: `/api/auth` and Bearer middleware, `/api/state`, `/api/mine`, plus every action/query route; error formatting. |
| `db.ts` | `openDb(path)` DDL, indices, and defensive `ALTER TABLE` migrations in WAL mode. |
| `repo.ts` | `load`, `save`, `newId`, `findPlayerId`, `createPlayer`, `createSession`, `playerIdByToken`, faction helpers. |
| `ws.ts` | `createHub(server)` mounting `/ws`, socket tracking, and `broadcast`. |
| `chipwar.ts` | `nextChipWarAt(from)` and `isDepositWindow(now)` based on UTC cadence constants. |
| `desant.ts` | `makeDesantToken` / `verifyDesantToken` using HMAC-SHA256 over base64url bodies. |
| `factions.ts` | `read`, `addToPot` with atomic pot updates. |
| `season.ts` | `readSeason`, `start`, `ranking`, `checkFinal` using `SEASON_DRILL5_TARGET` and `SEASON_MAX_DAYS`. |
| `seasonTick.ts` | `runSeasonTick(db, now, broadcast)` invoking chip-war window logic and broadcasting. |

```mermaid
graph TB
    idx["index.ts<br/>Bootstrap"] --> cfg["config.ts<br/>ServerConfig"]
    idx --> dbm["db.ts<br/>openDb()"]
    idx --> ctx["app.ts<br/>createApp(ctx)"]
    idx --> hub["ws.ts<br/>createHub(server)"]
    idx --> stkr["seasonTick.ts<br/>setInterval 30s"]
    idx --> sea["season.ts<br/>startSeason"]
    stkr --> sea
    sea --> cw["chipwar.ts"]
    sea --> fac["factions.ts"]
    ctx --> aut["auth.ts"]
    ctx --> lim["limiter.ts"]
    ctx --> rep["repo.ts"]
    ctx --> act["actions.ts"]
    ctx --> ds["desant.ts"]
```

**Diagram sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Architecture Overview
The service composes four concerns across distinct modules: transport (Express + WebSocket), identity (platform signatures plus session tokens), game-state simulation (settle-plus-actions), and persistence (SQLite). Route handlers load state, run the settling pipeline, apply the action function, normalize the return value, save, and respond — keeping business rules away from the routing layer.

```mermaid
sequenceDiagram
    participant Client as "Game Client"
    participant Auth as "POST /api/auth"
    participant Sec as "Bearer Middleware"
    participant Mine as "POST /api/mine"
    participant Repo as "repo.load/save"
    participant Hub as "ws.createHub"

    Client->>Auth: platform, initData/vkParams, name, faction
    Auth-->>Client: {token, player, isNew, serverTime}

    Client->>Sec: GET /api/state with Authorization: Bearer <token>
    Sec->>Repo: playerIdByToken(token, now)
    Repo-->>Sec: playerId or null
    Sec-->>Client: 401 or continue

    Sec->>Repo: load(playerId) then settle(..., now, rng, newId)
    Repo-->>Sec: PlayerState
    Sec->>Repo: save(state)
    Repo-->>Client: {player, serverTime}

    Client->>Mine: POST /api/mine {taps, megaHits?, veinTaps?}
    Mine->>Repo: settle(load(playerId), now, rng, newId)
    Mine->>Repo: save(state) after each tap
    alt rate limited
      Mine-->>Client: 429 {error:'rate limit', allowed}
    else success
      Mine-->>Client: {player, drops, accepted, serverTime}
    end
```

**Diagram sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [repo.ts:1-200](../../../apps/server/src/repo.ts#L1-L200)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Bootstrap and Lifecycle
The bootstrap module computes the database path (`process.env.DB_PATH ?? 'data/novus.sqlite'`), creates parent directories recursively, and builds a single `AppContext`:

| Context Field | Source | Notes |
| --- | --- | --- |
| `db` | `openDb(dbPath)` | SQLite with `journal_mode = WAL` and `foreign_keys = ON`. |
| `config` | `configFromEnv(process.env)` | See Typed Configuration below. |
| `rng` | `mulberry32(Date.now())` | Deterministic seeded RNG shared across all calls. |
| `now` | `() => Date.now()` | Centralized clock passed into every settling call. |
| `hub` | `{ broadcast(){}, add() }` | Placeholder filled after the server is created. |
| `limiter` | `new TokenBucket(TAP_RATE_LIMIT)` | Global bucket used per-player via `key = playerId`. |

After creating the context, the bootstrap warns when `ctx.config.allowDevAuth` is true, instantiates the Express app, serves the built client statically from `../../client/dist` relative to the module URL, creates the raw `node:http` server, mounts the WS hub, injects it back onto the context, starts the season with `startSeason(ctx.db, Date.now())`, schedules a `setInterval` running `runSeasonTick(ctx.db, Date.now(), (...args) => hub.broadcast(...))` every 30 seconds, and listens on `PORT` (default 3000).

**Section sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Typed Configuration
`ServerConfig` is the typed boundary between raw environment variables and runtime code:

| Property | Type | Environment Variable | Default | Purpose |
| --- | --- | --- | --- | --- |
| `tgBotToken` | `string` | `TG_BOT_TOKEN` | `''` | Secret for verifying Telegram `initData`. |
| `vkAppSecret` | `string` | `VK_APP_SECRET` | `''` | Secret for verifying VK `vk_` parameters. |
| `desantSecret` | `string` | `DESANT_SECRET` | `''` | HMAC key for desant payload signing. |
| `secondGameUrl` | `string` | `SECOND_GAME_URL` | `''` | Redirect target embedded in the `/api/desant` response. |
| `allowDevAuth` | `boolean` | `ALLOW_DEV_AUTH` plus `NODE_ENV` | `NODE_ENV !== 'production'` | Permits `platform: 'dev'` logins without a platform signature. |

Two public lifetime constants define policy beyond environment values:

| Constant | Value | Meaning |
| --- | --- | --- |
| `AUTH_MAX_AGE_MS` | `24 * 3600 * 1000` | Validity window for Telegram `auth_date` and VK `vk_ts` so captured links cannot be replayed indefinitely. |
| `SESSION_TTL_MS` | `30 * 24 * 3600 * 1000` | Maximum age of a stored session token; expired sessions require re-authentication. |

`configFromEnv` maps variables directly and computes `allowDevAuth` as `env.ALLOW_DEV_AUTH === '1'` when set, otherwise falling back to `env.NODE_ENV !== 'production'`. Note that this evaluation only returns true when `NODE_ENV` equals the literal string `'production'` with any casing; non-production values such as `'development'` keep dev auth disabled unless `ALLOW_DEV_AUTH=1`.

**Section sources**
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)

## Request Security
Security is enforced in three layers: signature verification before login, Bearer token validation on every protected route, and per-player rate limiting on mutating endpoints.

### Platform Signature Verification
`verifyTelegram(initData, botToken, now)` requires a non-empty `botToken`. It extracts the `hash` parameter, removes it from the query, sorts the remaining pairs lexicographically, rebuilds the data check string with newline separators, derives the secret as `HMAC-SHA256('WebAppData', botToken)`, then hashes the check string with that secret and compares the result hex. The comparison uses `timingSafeEqual` through a length-gated `safeEqual` helper. A missing `hash`, malformed `user` JSON, non-numeric/non-string `id`, or payload older than `AUTH_MAX_AGE_MS` causes `null` to be returned instead of throwing.

`verifyVk(params, secret, now)` requires a non-empty `secret`, a `sign`, and a `vk_user_id`. It filters out `sign`, keeps only keys starting with `vk_`, sorts them, URL-encodes their values, joins on `&`, and compares against `HMAC-SHA256(secret, query)` encoded as base64url. The timestamp window is gated by `AUTH_MAX_AGE_MS`. When no names were provided the handler synthesizes a generic identifier instead of failing.

`authenticate(db, config, payload, now)` selects the verifier based on `payload.platform`. For `platform === 'dev'` it accepts only when `config.allowDevAuth` is true **and** `payload.devUid` is present; it uses `payload.name?.trim() || 'Старатель'`. Any path producing a falsy identity throws `Error('unauthorized')`. For known players it looks up by `(platform, platform_uid)`; for new players it requires `payload.faction` (throwing `'faction required'`) and rejects unknown factions (throwing `'invalid faction'`). Finally it generates a 32-byte random hex token via `randomBytes(32).toString('hex')`, records the session, and loads the pre-mutation state for the response.

```mermaid
flowchart TD
    Start(["authenticate(payload, now)"]) --> Which{"payload.platform"}
    Which -->|"tg"| TG["verifyTelegram(initData, tgBotToken, now)"]
    Which -->|"vk"| VK["verifyVk(URLSearchParams(vkParams), vkAppSecret, now)"]
    Which -->|"dev"| DEV{"allowDevAuth && devUid?"}
    DEV -->|"no"| Err["throw 'unauthorized'"]
    DEV -->|"yes"| DevId["Identity{devUid, name}"]
    TG --> IdTok["findPlayerId(db, platform, identity.id)"]
    VK --> IdTok
    DevId --> IdTok
    IdTok --> Known{"known player?"}
    Known -->|"no"| Faction["require faction, validate FACTIONS.<br/>Create player + session, assign playerId"]
    Known -->|"yes"| Next["Reuse existing playerId"]
    Faction --> Tok["randomBytes(32).toString('hex')"]
    Next --> Tok
    Tok --> Session["createSession(db, token, playerId, now)"]
    Session --> Load["load(db, playerId)"]
    Load --> Result["{ token, state, isNew }"]
    Err --> End(["Exit"])
    Result --> End
```

**Diagram sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [repo.ts:1-200](../../../apps/server/src/repo.ts#L1-L200)

### Session Tokens and TTL Enforcement
On successful authentication the handler inserts a session record keyed by the fresh token and returns the pre-settlement `state` alongside the token. On subsequent requests the bearer middleware at the `/api` level reads `Authorization`, strips the leading `Bearer `, extracts the remaining substring, and passes it to `playerIdByToken(ctx.db, token, ctx.now())`. If no token header is present, the header does not start with `Bearer `, or `playerIdByToken` returns falsy, the middleware responds 401 immediately. Otherwise it attaches both `playerId` and the original token onto the request object for downstream handlers.

Because `playerIdByToken` enforces the stored `created_at` against `SESSION_TTL_MS`, tokens become useless once the window elapses even if they were intercepted.

### Per-Player Rate Limiting
`TokenBucket` holds a private `Map<string, { tokens: number; at: number }>`. Its constructor stores `ratePerSecond`, which bootstrap sets to `TAP_RATE_LIMIT` from `@novus/shared`.

`take(key, requested, now)` first prunes, then fetches the current entry or allocates one initialized at the full bucket with `at: now`. Refill is computed as:

`refilled = min(ratePerSecond, current.tokens + ((now - current.at) / 1000) * ratePerSecond)`

If `requested > Math.floor(refilled)`, the bucket records the refilled amount but only returns the actually available floor — the caller decides rejection. Otherwise it deducts `requested` and returns exactly `requested`. This means the mine route still persists partial state when it cannot accept all taps, so clients can resume from a consistent baseline rather than losing work entirely.

Pruning activates when `buckets.size >= PRUNE_THRESHOLD` (1,000) and more than `IDLE_MS` (60,000) has elapsed since the last prune. It deletes entries whose `at` is older than `now - IDLE_MS`. Prune is cheap because it only iterates once the threshold is crossed and skips early otherwise.

```mermaid
stateDiagram-v2
    [*] --> Idle : allocate {tokens: ratePerSecond, at: now}
    Idle --> Refilling : refill based on elapsed seconds
    Refilling --> Deny : requested > floor(refilled)
    Refilling --> Accepted : granted <= refilled
    Deny --> Prune : prune idle buckets if over threshold
    Accepted --> Prune
    Prune --> Idle
```

**Diagram sources**
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)

## Route Handling and Validation
Every route is mounted inside `createApp(ctx)`. The first registered middleware installs `express.json({ limit: '64kb' })`, which means oversized bodies are rejected by the parser before reaching handler logic. The body content length is therefore capped at 64 kb.

### Authentication Route
`POST /api/auth` takes the raw body as `AuthPayload` and wraps `authenticate` in try/catch. Specific messages map to status codes: `'faction required'` and `'invalid faction'` become 400 with `{ error }`; `'unauthorized'` becomes 401; anything else is logged under `auth failed:` and converted to 500 `{ error: 'server error' }`. The successful path returns `{ token, player, isNew, serverTime }` where `player` is the untouched loaded state prior to any user mutation.

### Bearer Middleware
Mounted on `/api`, this middleware runs before every other route handler. It performs the token extraction described above and short-circuits 401 when the identity could not be resolved, ensuring no downstream handler needs to repeat it.

### Query Route: /api/state
`GET /api/state` captures `now`, loads the persisted state for `req.playerId`, runs the full settling pipeline, saves the resulting state back, and returns `{ player, serverTime }`. Settlement here guarantees that a client reading state sees everything current including expiring timers, rolled daily counters, and generated commands.

### Mutation Route: /api/mine
`POST /api/mine` applies progressively stricter validation:

1. `taps` must be a JavaScript integer, strictly greater than 0 and at most `MAX_TAP_BATCH` (40). A string `"40"` returns `false` from `Number.isInteger`, so numeric strings are rejected rather than coerced.
2. `megaHits` is optional but must be an `integer` in `[0, requested]` when present.
3. `veinTaps` is optional but, when present, must be an array whose length does not exceed `requested`; each element's `spot` must be an integer in `[0, nodeCount)` where `nodeCount = asteroidNodeCount(asteroidSeed(playerId))`, and each element's `count` must be a positive integer. The accumulated `claimed += count` plus `claimedMega` must equal `requested` exactly. Any mismatch yields 400 `{ error: 'bad taps' }`.

After validation, the handler loads and settles the player state, then checks `ctx.limiter.take(playerId, requested, now)`. If `allowed < requested`, state is saved conservatively and the handler responds 429 `{ error: 'rate limit', allowed }` so the client receives the actual capacity.

When enough tokens are granted, the loop advances from `i = 0` to `allowed`, skipping storage-finished players early (`storageUsed(state) >= storageCapacity(state)`), consuming mega hits while `megaVeinActive(megaVein, now)`, consuming veins either by exact spot or `consumeAnyVein`, rolling drops via `rollTap`, crediting the balance with `applyTapCredited`, calling `applyMegaMiss` when a vein tap missed the mega vein, and incrementing `performed`. Each iteration saves state so failures remain recoverable. After the loop, `daily.taps` and `daily.mined` counters advance, pending drill progress is recomputed via `syncPendingDrill(trackProgress(beforeTaps, state))`, and `rollMegaVein(state, performed, rng, now, VEIN_SPOTS.length, newId)` may spawn a new megavein. The final response is `{ player, drops, accepted, serverTime }`.

```mermaid
flowchart TD
    Enter(["POST /api/mine"]) --> Parse["Parse and type-check taps,<br/>megaHits, veinTaps"]
    Parse --> Valid{"Valid?<br/>counts > 0?<br/>sum == requested?"}
    Valid -->|"no"| Bad["400 { error: 'bad taps' }"]
    Valid -->|"yes"| Settle["settle(load(playerId), now, rng, newId)"]
    Settle --> Rate["limiter.take(playerId, requested, now)"]
    Rate --> Enough{"allowed >= requested?"}
    Enough -->|"no"| Save429["save(state)"] --> Ret429["429 { error: 'rate limit', allowed }"]
    Enough -->|"yes"| Loop["for i in [0, allowed)"]
    Loop --> Full{"storageUsed >= storageCapacity?"}
    Full -->|"yes"| Break["break — preserve tail state"]
    Full -->|"no"| Mega{"megaLeft > 0 & megaVeinActive?"}
    Mega -->|"yes"| Hit["applyMegaHit → drops, performed++"] --> Loop
    Mega -->|"no"| Claim{"veinTaps[claimIndex]?"}
    Claim -->|"yes"| Consume["consumeVein or consumeAnyVein"] --> Roll["rollTap + applyTapCredited"]
    Claim -->|"no"| Any["consumeAnyVein"] --> Roll
    Roll --> Miss["applyMegaMiss"] --> Inc["performed++"] --> Loop
    Inc --> Loop
    Break --> Counts["daily.taps += perferred;<br/>daily.mined += mined"]
    Counts --> Sync["syncPendingDrill(trackProgress(beforeTaps, state))"]
    Sync --> Spawn["rollMegaVein(state, performed, rng, now, VEIN_SPOTS.length, newId)"]
    Spawn --> Done["200 { player, drops, accepted, serverTime }"]
```

**Diagram sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

### Other Action and Query Routes
The remaining routes follow the same settle/load/apply/save/response contract through the shared `act` helper pattern:

| Method | URL Pattern | Guards | Response Shape | Status Codes |
| --- | --- | --- | --- | --- |
| GET | `/api/state` | Bearer | `{ player, serverTime }` | 200, 401 |
| POST | `/api/mine` | Bearer, taps, megaHits, veinTaps | `{ player, drops, accepted, serverTime }` | 200, 400, 401, 429 |
| POST | `/api/upgrade` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/processor/upgrade` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/teleport/send` | Bearer, `isDepositWindow(now)` | `{ player, sent, serverTime }` | 200, 400, 401, 403 |
| POST | `/api/teleport/receive-drill` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/processor/auto` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/smelt` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/daily/claim` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/process` | Bearer | `{ player, enhancer?, serverTime }` | 200, 400, 401 |
| POST | `/api/merge` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/equip` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/unequip` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/autotap` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/autoscan` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/radar` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/radar/upgrade` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| GET | `/api/commands` | Bearer | `{ player, commands, slots, serverTime }` | 200, 401 |
| POST | `/api/commands/accept` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/commands/claim` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| POST | `/api/buy-weapon` | Bearer | `{ player, serverTime }` | 200, 400, 401 |
| GET | `/api/season` | None | `{ season, ranking, nextChipWarAt, depositOpen, serverTime }` | 200 |
| GET | `/api/desant` | Bearer | `{ token, place, multiplier, final, secondGameUrl }` | 200, 401, 409, 503 |
| GET | `/api/faction` | None | `{ factions, ranking }` | 200 |

The `/api/season` route combines `readSeason(ctx.db)` (defaulting to `{ state: 'pending' }`) with `ranking(ctx.db)`, `nextChipWarAt(Date.now())`, and `isDepositWindow(now)`. The `/api/desant` route requires `ctx.config.desantSecret`; when missing it responds 503 `{ error: 'desant not configured' }`. It also rejects with 409 when the season has not started yet, returning the computed `nextChipWarAt` alongside `depositOpen`.

**Section sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

## Persistence: Schema and Migrations
`openDb(path)` enables `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`, then runs the full DDL block under `CREATE TABLE IF NOT EXISTS` for every table:

| Table | Primary Key(s) | Notable Constraints |
| --- | --- | --- |
| `players` | `id` | `UNIQUE(platform, platform_uid)`; indexed by `faction` and `drill5_count`. |
| `ore` | `(player_id, level, color)` | Composite PK preventing duplicate ore rows. |
| `structures` | `(player_id, structure)` | Indexed by `branch`; legacy `processor` column retained during migration. |
| `enhancers` | `(player_id, enhancer_key)` | Indexed by `slot`. |
| `commands` | `(player_id, command_id)` | Indexes on `expires_at` and `status`. |
| `weapons` | `(player_id, weapon_id)` | Index on `equipped_slot`. |
| `mega_veins` | `(player_id)` | Single row per player. |
| `veins` | `(player_id, spot)` | Index on `color`; optional `big` and `color` added later. |
| `sessions` | `token` | Index on `created_at` for TTL pruning. |
| `factions` | `id` | Unique; seeded with default records. |
| `season` | `id` | `CHECK (id = 1)` — exactly one row. |
| `chipwars` | autoincrement | Auto-generated sequence. |

Post-DDL migrations defensively detect missing columns through the `table_info` pragma and issue targeted `ALTER TABLE ADD COLUMN ... DEFAULT ...` statements. Migrated additions include `veins.big`, `veins.color`, `players.radar`, `players.auto_scan`, `structures.ready_at`, and the broad family of player columns for drill timestamps, auto-processing flags, and daily contract fields. During this pass the handler scans `structures` rows whose legacy `processor` branch column is set, copies the value into the corresponding per-faction column for that branch, and then clears the legacy column. Three default faction rows are inserted if none exist.

Because every `ALTER` adds a nullable column with a default, old databases boot cleanly and receive schema upgrades without a full recreate — migrations are forward-compatible.

**Section sources**
- [db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)

## Repository Layer
The repository module exposes thin functions over `player` rows and related tables:

| Function | Purpose |
| --- | --- |
| `load(db, id)` | Reads the player row, then sequentially pulls `ore`, `structures`, `enhancers`, `commands`, `weapons`, `veins`, and `mega_veins` rows matching `player_id`, assembling the `PlayerState` shape while parsing JSON fields safely through `parseStored`. |
| `save(db, state)` | Normalizes booleans and optionals to concrete column values, then writes everything inside `db.transaction(...)`. |
| `newId()` | Stable surrogate identifier for newly created entities. |
| `findPlayerId(db, platform, uid)` | Resolves an existing player by `(platform, platform_uid)`. |
| `createPlayer(db, id, platform, uid, name, faction, now)` | Inserts the root player row and seed ore structures. |
| `createSession(db, token, playerId, now)` | Records `token -> player_id -> created_at`. |
| `playerIdByToken(db, token, now)` | Looks up a token, verifies `created_at + SESSION_TTL_MS > now`, returns `playerId` or `null`. |
| Faction helpers | `readFactions(db)`, `addToPot(db, faction, units)`, plus read-only selectors consumed by `/api/faction`. |

`load` guards against legacy nullable columns by checking whether a field was explicitly stored as `undefined` versus absent, and `save` omits empty optional collections so repeated settlements do not rewrite identical JSON blobs unnecessarily.

**Section sources**
- [repo.ts:1-200](../../../apps/server/src/repo.ts#L1-L200)

## Server-Side Game Systems

### Seasons
`readSeason(db)` queries the single-row `season` table and falls back to `{ state: 'pending' }`. `start(db, now)` inserts or replaces the row and seeds initial ranking data. `ranking(db)` returns an empty array for pending seasons; otherwise it sorts factions by descending `seasonScore`, then descending `drill5Count`, then ascending `scoreReachedAt`, assigning zero-based place indices and `PLACE_MULTIPLIER` multipliers derived from rank. `checkFinal(db, now)` ends the season when either every faction has reached the drill-level target `SEASON_DRILL5_TARGET` or wall-clock time exceeds `startedAt + SEASON_MAX_DAYS * 24h`, recording `endedAt`. The bootstrap calls `startSeason(ctx.db, Date.now())` once at boot; the 30-second ticker invokes `checkFinal` each cycle so a server restart does not lose finalization readiness.

```mermaid
stateDiagram-v2
    [*] --> Pending : "INSERT OR REPLACE INTO season<br/>with state = 'pending'"
    Pending --> Active : "first chip-war tick<br/>sets started_at"
    Active --> Ended : "everyone at drill5 target<br/>or deadline exceeded"
    Ended --> [*]
```

**Diagram sources**
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)

### Chip-War Window and Deposit Logic
`nextChipWarAt(from)` computes the next cadence boundary anchored to `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC`, always rounding forward so callers get the next occurrence. `isDepositWindow(now)` returns true only when the current moment falls within `DEPOSIT_WINDOW_MS` (3 hours) preceding the next chip-war. The teleport-send route checks this and returns 403 when the window is closed. Because the window is recomputed from the wall clock on every request, drift between server restarts cannot create stale windows.

### Faction Pot Accounting
`readFactions(db)` returns every faction row including `pot` and `score`. `addToPot(db, faction, units)` increments the pot atomically inside the same transaction wrapping the associated player update, so a dropped connection cannot leave the pot ahead of the transfer charge. The same call is used to credit incoming teleports, making accounting symmetric.

### Desant Token Signing and Binary Bridge
`makeDesantToken(player, rank, season, secret, now)` serializes the payload (player identity, rank, multiplier, weapons, enhancers, drill level, season id, optional `final` flag) to base64url and signs it with HMAC-SHA256 over that body, returning `<body>.<signature>`. `verifyDesantToken(body, secret)` splits on `.`, recomputes the signature, and parses the body with `JSON.parse` wrapped so a `SyntaxError` returns `null` instead of propagating — callers test for `null` rather than catching. The `/api/desant` route requires a non-empty `DESANT_SECRET`, responds 503 when missing, returns 409 when the season is pending or has not started yet, and otherwise returns `{ token, place, multiplier, final, secondGameUrl }`.

**Section sources**
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

## Real-Time Broadcasting
`createHub(server)` mounts a WebSocket endpoint on `/ws` over the same underlying `node:http` server created by bootstrap, tracks connected sockets in a `Set`, removes them on close/error frames, and exposes a `broadcast(message)` method that serializes the object and sends it to every ready socket. The hub is instantiated after the HTTP server exists and assigned onto the shared `AppContext` so route handlers and the ticker reach the same instance.

`runSeasonTick(db, now, broadcast)` evaluates the chip-war window, updates rankings and finality, and whenever a tick ran or the season ended pushes a message of the form `{ type: 'chipwar', ranking }` through the supplied callback. The bootstrap wires this callback to `hub.broadcast`, which means only meaningful state changes reach clients.

```mermaid
sequenceDiagram
    participant Tick as "setInterval 30s"
    participant ST as "runSeasonTick"
    participant Sea as "season.checkFinal"
    participant CW as "chipwar window"
    participant H as "hub.broadcast"

    Tick->>ST: (db, now, broadcast)
    ST->>CW: nextChipWarAt(now), isDepositWindow(now)
    ST->>Sea: readSeason, ranking, checkFinal
    alt tick changed state or season ended
      ST->>H: { type: 'chipwar', ranking }
      H->>Client: WS frame
    else nothing changed
      ST-->>Tick: done silently
    end
```

**Diagram sources**
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

**Section sources**
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

## Settling Pipeline
`settle(state, now, rng, newId, options)` is the canonical ordering step executed before every mutation and on every read. The documented chain is:

1. Resolve megavein expiration.
2. Complete timed effects and roll daily counters through the timer helper.
3. Apply automatic taps.
4. Run automatic ore processing.
5. Optionally run automatic radar scanning (`options.autoScan` defaults to `true` except where explicitly skipped); scanned veins are marked so repeated calls during the same settle do not scan again.
6. Expire outdated commands.
7. Track pending drill progress and compute the current command slot budget.
8. Generate commands in a loop until the slot cap is hit, respecting the minimum command interval and `COMMAND_TTL_MS`.

Commands issued before the TTL boundary are skipped in batches so long-lived offline commands are not granted en masse. The routine returns the transformed state along with any tracked pending drills.

```mermaid
flowchart TD
    In(["settle(state, now, rng, newId, options)"]) --> Megav["resolve megavein expiry"]
    Megav --> Timer["completeTimers(..., now) + rolloverDaily"]
    Timer --> AutoTap["applyAutoTaps"]
    AutoTap --> AutoProc["runAutoProcess"]
    AutoProc --> ScanCheck{"options.autoScan?"}
    ScanCheck -->|"false"| Expiry["expire outdated commands"]
    ScanCheck -->|"true"| Scan["autoScanVeins"] --> Expiry
    Expiry --> Track["syncPendingDrill(trackProgress(state, expired))"]
    Track --> Slots["compute commandSlots(tracked)"]
    Slots --> Due{"slots available AND dueAt <= now?"}
    Due -->|"yes"| Gen["generateCommand(...) in loop, capped by INTERVAL_MS"] --> Due
    Due -->|"no"| Out(["return state + tracked"])
```

**Diagram sources**
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)

**Section sources**
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)

## HTTP Endpoint Reference
All paths use the `/api` prefix unless noted. Every handler except `/api/auth` depends on the bearer middleware installed for `/api`.

| Method | Path | Auth | Body Fields | Success Response | Error Responses |
| --- | --- | --- | --- | --- | --- |
| POST | `/api/auth` | None | `platform: 'tg'|'vk'|'dev'`, optional `initData`, `vkParams`, `devUid`, `name`, `faction` | `200` `{ token, player, isNew, serverTime }` | `400` bad faction, `401` unauthorized, `500` unexpected |
| GET | `/api/state` | Bearer | None | `200` `{ player, serverTime }` | `401` missing/expired token |
| POST | `/api/mine` | Bearer | `taps`, optional `megaHits`, optional `veinTaps[{ spot, count }]` | `200` `{ player, drops, accepted, serverTime }` | `400` bad inputs, `401` token, `429` rate limited |
| GET | `/api/season` | None | None | `200` `{ season, ranking, nextChipWarAt, depositOpen, serverTime }` | — |
| GET | `/api/desant` | Bearer | None | `200` `{ token, place, multiplier, final, secondGameUrl }` | `401`, `409` pending season, `503` unconfigured |
| GET | `/api/faction` | None | None | `200` `{ factions, ranking }` | — |
| POST | `/api/upgrade` | Bearer | `structure` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/processor/upgrade` | Bearer | `branch` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/teleport/send` | Bearer | `amount` | `200` `{ player, sent, serverTime }` | `400`, `401`, `403` outside deposit window |
| POST | `/api/teleport/receive-drill` | Bearer | None | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/processor/auto` | Bearer | `mode?: 'auto'` or `level, color` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/smelt` | Bearer | `level, color, times?` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/daily/claim` | Bearer | `kind: 'mine'|'process'|'deposit'` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/process` | Bearer | `level, color` | `200` `{ player, enhancer?, serverTime }` | `400`, `401` |
| POST | `/api/merge` | Bearer | `a, b` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/equip` | Bearer | `slot, id` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/unequip` | Bearer | `id` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/autotap` | Bearer | `on` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/autoscan` | Bearer | `on` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/radar` | Bearer | None | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/radar/upgrade` | Bearer | None | `200` `{ player, serverTime }` | `400`, `401` |
| GET | `/api/commands` | Bearer | None | `200` `{ player, commands, slots, serverTime }` | `401` |
| POST | `/api/commands/accept` | Bearer | `id` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/commands/claim` | Bearer | `id` | `200` `{ player, serverTime }` | `400`, `401` |
| POST | `/api/buy-weapon` | Bearer | `weaponId` | `200` `{ player, serverTime }` | `400`, `401` |

Notes on response shapes:

- `player` is the normalized `PlayerState` produced by `load`/`settle`, so it includes settled timers, completed daily counters, expiring megaveins, and regenerated commands.
- `drops` is an array of `TapDrop` objects produced by mining actions; absent when settlement made no claim.
- `accepted` indicates how many of the requested taps were actually applied (may be less than `taps` under the rate limit).
- `serverTime` is the value returned by `ctx.now()` captured at the start of the handler invocation.
- `ranking` is an array of `{ faction, place, score, multiplier }` produced by `ranking(db)`.
- `season` is `{ state, startedAt, endedAt }`.
- `depositOpen` reflects `isDepositWindow(now)`.

**Section sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

## Error Handling Strategies
Errors are classified by origin and surfaced consistently:

| Origin | Condition | Propagation |
| --- | --- | --- |
| Input parse | Body exceeds 64 kb or is not valid JSON | Express built-in JSON-parse error; mapped to `400 { error: 'bad request' }`. |
| Validation | Non-integer/out-of-range `taps`; `megaHits` out of range; malformed `veinTaps`; sum mismatch | Handler returns `400 { error: 'bad taps' }`. |
| Faction selection | Missing or unknown faction on `/api/auth` | Handler returns `400 { error: 'faction required' }` or `{ error: 'invalid faction' }`. |
| Identity | Invalid Telegram/VK signature, expired auth params, missing `devUid` | `authenticate` throws `unauthorized`; handler returns `401 { error: 'unauthorized' }`. |
| Session | Missing, malformed, or expired token | Bearer middleware returns `401 { error: 'unauthorized' }`. |
| Rate limit | `limiter.take` returns fewer tokens than requested | Handler saves state conservatively and returns `429 { error: 'rate limit', allowed }`. |
| Policy | Teleport send outside `isDepositWindow` | Explicitly returns `403 { error: 'deposit window closed' }`. |
| External dependency | Desant token missing | Returns `503 { error: 'desant not configured' }`. |
| Season gating | Desant called while season is pending | Returns `409 { error: 'season not started' }`. |
| Unexpected | Any thrown value not matched above | Logged and converted to `500` with a sanitized message. |

Global error handling logs the message from `Error` instances while stripping details from responses, avoiding accidental leak of stack traces or internal identifiers to clients. Developer warnings are emitted at bootstrap when `allowDevAuth` is enabled, making insecure operation visible in container logs.

**Section sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

## Performance Considerations
- **Pre-parsing limits**: `express.json({ limit: '64kb' })` prevents denial-of-service through enormous payloads and fails fast before the router pays for parsing.
- **WAL behavior**: `journal_mode = WAL` allows concurrent readers to proceed while writers append, improving throughput when active tapping runs alongside the 30-second season tick.
- **Transaction batching**: All `save` operations wrap the statement list in `db.transaction(...)`, and compound updates such as teleport sends enclose both the player update and the faction pot increment so a crash leaves neither half committed.
- **Memory bounds**: The `TokenBucket` prunes buckets older than 60 seconds once its map crosses 1,000 entries, keeping resident memory proportional to active players rather than total historical identities.
- **Deterministic seeding**: The RNG is constructed once from `Date.now()` at startup, giving reproducible mining outcomes for a given initial database state across restarts — valuable when testing settlement orderings.
- **Early break on storage saturation**: The mine loop breaks immediately when `storageUsed >= storageCapacity`, so fully packed accounts pay only the settlement cost rather than iterating the entire batch.
- **Selective indexes**: Indices on `(faction, drill5_count)`, `(created_at)`, and `(status, expires_at)` accelerate ranking, finality counting, and command-expiry scans respectively.
- **Static client served relative to source**: `fileURLToPath(new URL('../../client/dist', import.meta.url))` lets the binary be relocated without rewriting the path, and serving avoids an unnecessary reverse proxy hop.
- **Silent no-op ticks**: When the season tick observes no change in state or window, it returns without broadcasting, avoiding redundant round-trips for a large fan-out.

**Section sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)

## Security Considerations
- **Signature verification is mandatory for live platforms**. Both `verifyTelegram` and `verifyVk` return `null` when the secret is absent, so a misconfigured `TG_BOT_TOKEN` or `VK_APP_SECRET` degrades to login failure rather than silent acceptance. Operators must treat these two secrets as credentials.
- **Timestamp windows reject replayed payloads**. Telegram `auth_date` and VK `vk_ts` are compared against `AUTH_MAX_AGE_MS`, so a captured login link expires after 24 hours.
- **Constant-time comparison**. `safeEqual` gates on buffer length equality before calling `timingSafeEqual`, avoiding timing leaks while protecting from length-differential attacks.
- **Dev auth is opt-in only**. `allowDevAuth` requires either `ALLOW_DEV_AUTH=1` or `NODE_ENV` being something other than the literal `'production'`; enabling it in production makes platform signatures bypassable, which is why the bootstrap emits a warning.
- **Random session tokens**. Tokens are 32 bytes of cryptographically random hex from `crypto.randomBytes`, not sequential IDs.
- **TTL enforcement at lookup**. `playerIdByToken` validates `created_at` against `SESSION_TTL_MS` on every protected request; stolen tokens degrade after the window rather than continuing forever.
- **Signed desant payloads**. The external bridge token is HMAC-SHA256 over the serialized base64url body, so `place`, `multiplier`, and `final` cannot be forged without `DESANT_SECRET`.
- **Body integrity**. Taps and vein claims are validated through strict `Number.isInteger` guards, rejecting numbers, booleans, strings, and `null` — no coercion occurs anywhere in the path.
- **Input-to-output separation**. Only `error` and `serverTime` are included in error responses; stack traces and internal state are never echoed.
- **Rate limiting as abuse mitigation**. At `TAP_RATE_LIMIT` per player the service prevents automation from exhausting opponent veins or resources faster than intended.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

## Troubleshooting Guide
Use this matrix to correlate observed symptoms with likely causes and remediations.

| Symptom | Likely Cause | Where to Look |
| --- | --- | --- |
| Boot fails to write to disk | `DB_PATH` directory creation threw, usually an unreadable filesystem mount. | `mkdirSync(dirname(dbPath), { recursive: true })`. |
| Authentication returns 401 from Telegram | `TG_BOT_TOKEN` empty, invalid `hash`, or `auth_date` older than 24 h. | `verifyTelegram`. |
| Authentication returns 401 from VK | `VK_APP_SECRET` empty, invalid `sign`, or `vk_ts` too old. | `verifyVk`. |
| All logins succeed on dev builds unexpectedly | `ALLOW_DEV_AUTH` unset and `NODE_ENV` not equal to the literal `'production'`. | `configFromEnv`. |
| `/api/state` and `/api/mine` both return 401 with a valid-looking header | Token missing, not prefixed with `Bearer `, or `SESSION_TTL_MS` already elapsed. | `/api` bearer middleware and `playerIdByToken`. |
| `/api/mine` repeatedly returns 429 | `taps` exceeds `TAP_RATE_LIMIT` sustained over 1 second for that player. | `limiter.take`. |
| `/api/mine` returns 400 for a previously working client | Integer coercion regression — string `"40"` is no longer accepted. | Tap/payout validator. |
| `/api/teleport/send` returns 403 | Outside the 3-hour `DEPOSIT_WINDOW_MS` before the next chip war. | `isDepositWindow`. |
| `/api/desant` returns 503 | `DESANT_SECRET` not set in the process environment. | `/api/desant` guard. |
| `/api/desant` returns 409 | Season `state` is still `pending` or the next chip-war boundary has not arrived. | `readSeason` plus season-start check. |
| New account lacks a column found elsewhere | Database file predates a migration that adds an optional column. | Migration block in `openDb`; verify the `ALTER TABLE ADD COLUMN` ran. |
| Ranking is empty | Season is `pending`; ranking returns `[]` by design until it transitions. | `ranking(db)`. |
| No WebSocket frames arrive | Hub was not injected onto `ctx.hub`, or clients connect to a different port. | `createHub(server)` and the `setInterval` wiring. |
| Season never ends despite reaching the target | `checkFinal` is only invoked by the 30-second ticker; a cold-start with the target already met requires the tick to observe it. | `seasonTick`. |

Recommended diagnostics: inspect the `auth failed:` log line from the authentication handler, the global error handler's diagnostic output, the startup warning about developer authentication, and the console line printed by `server.listen`. Confirm `DB_PATH` resolves to a writable location, `PORT` matches the client's configured backend origin, and `SECOND_GAME_URL` is set alongside `DESANT_SECRET` for the bridge to respond below 503.

**Section sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

## Conclusion
The backend service separates configuration, identity, routing, simulation, and persistence into focused modules with clear contracts. Platform signature verification, gated developer auth, randomized session tokens with TTL enforcement, strict integer-only validation, per-player rate limiting, and transactional persistence form a cohesive security posture. The settle-first model ensures clients never lose offline progress, the WAL-backed SQLite schema upgrades survive without recreating old databases, the guarded chip-war window restricts high-value transfers, and the 30-second season ticker together with the WebSocket hub keeps seasonal state consistent across restarts and live clients alike.

## Appendices

### Environment Variables Reference
| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DB_PATH` | No | `data/novus.sqlite` | SQLite file path; parent directories are created recursively. |
| `PORT` | No | `3000` | TCP port the HTTP server binds. |
| `TG_BOT_TOKEN` | Conditional on Telegram login | `''` | Bot token used to verify Telegram `initData` signatures. |
| `VK_APP_SECRET` | Conditional on VK login | `''` | App secret used to verify VK `vk_` parameter sets. |
| `DESANT_SECRET` | Conditional on `/api/desant` | `''` | HMAC key for signing and verifying desant tokens. |
| `SECOND_GAME_URL` | Conditional on `/api/desant` | `''` | Base URL embedded in the desant response redirect target. |
| `ALLOW_DEV_AUTH` | No | evaluated against `NODE_ENV` | Literal `'1'` permits `platform: 'dev'` without a platform signature. |
| `NODE_ENV` | No | evaluated by `configFromEnv` | Used to decide developer authorization when `ALLOW_DEV_AUTH` is unset. |

**Section sources**
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)