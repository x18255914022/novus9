---
title: "Authentication, Signatures & Rate Limiting"
source: qoder-repowiki
slug: "auth-security-rate-limiting"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# Authentication, Signatures & Rate Limiting

<cite>
**Referenced Files in This Document**
- [auth.ts](../../../apps/server/src/auth.ts)
- [limiter.ts](../../../apps/server/src/limiter.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [index.ts](../../../apps/server/src/index.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [authentication-identity.md](auth-security-rate-limiting.md)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [HTTP Behavior and Error Responses](#http-behavior-and-error-responses)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

This document explains how the Novus-9 backend authenticates players across Telegram, VK, and development environments, then protects per-player tap throughput with an in-process rate limiter. It covers:

- The `AuthPayload` union accepted by `POST /api/auth`.
- Platform signature verification for Telegram Web App launch data, VK launch parameters, and unconditional developer authentication.
- Identity resolution, new player creation, faction validation, session token issuance, and authenticated state retrieval.
- The `TokenBucket` class implementing a per-player sliding-window allowance system.
- Concrete HTTP examples for authentication, mining authorization, and 429 rate-limit handling.
- Common failures such as malformed signatures, expired timestamps, invalid numeric input, and unbounded bucket memory growth.

The system keeps cryptographic verification synchronous and uses process-scoped JavaScript `Map` storage for sessions and rate limits. Clients are not trusted with game logic or timing.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [config.ts:21](../../../apps/server/src/config.ts#L21)

## Project Structure

Authentication and rate limiting are implemented in two closely coupled server modules plus their shared configuration and repository helpers:

| Layer | Responsibility | Primary File |
|---|---|---|
| Request contract | Platform payload, identity shape | [`auth.ts`](../../../apps/server/src/auth.ts) |
| Cryptography helper | Constant-time string comparison | [`auth.ts`](../../../apps/server/src/auth.ts) |
| Platform verifiers | Telegram HMAC, VK base64url sign check | [`auth.ts`](../../../apps/server/src/auth.ts) |
| Session orchestration | Choose verifier, create or find player, issue session token | [`auth.ts`](../../../apps/server/src/auth.ts) |
| Per-client throttle | Token bucket keyed by `playerId` | [`limiter.ts`](../../../apps/server/src/limiter.ts) |
| Process bootstrap | Instantiate `TokenBucket(TAP_RATE_LIMIT)` | [`index.ts`](../../../apps/server/src/index.ts) |
| HTTP endpoint and middleware | `POST /api/auth`, bearer guard, `POST /api/mine` | [`app.ts`](../../../apps/server/src/app.ts) |
| Faction constants | Valid `FactionId` values used during new player creation | [`factions.ts`](../../../apps/server/src/factions.ts) |
| Age gate constant | 24-hour maximum auth parameter age | [`config.ts`](../../../apps/server/src/config.ts) |

```mermaid
graph TB
    Client["Client"]
    AuthEndpoint["POST /api/auth"]
    Guard["Authorization Middleware"]
    MineEndpoint["POST /api/mine"]
    Authenticator["authenticate()"]
    Telegram["verifyTelegram()"]
    Vk["verifyVk()"]
    Bucket["TokenBucket.take()"]
    Repository["repo.findPlayerId<br/>createPlayer<br/>createSession<br/>load"]
    Config["ServerConfig<br/>AUTH_MAX_AGE_MS"]
    Database["SQLite"]

    Client --> AuthEndpoint
    Client --> Guard
    Client --> MineEndpoint

    AuthEndpoint --> Authenticator
    Authenticator --> Telegram
    Authenticator --> Vk
    Authenticator --> Repository
    Repository --> Database
    Authenticator --> Config

    Guard --> Repository
    MineEndpoint --> Bucket
    MineEndpoint --> Repository
```

**Diagram sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:5-24](../../../apps/server/src/index.ts#L5-L24)

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:1-24](../../../apps/server/src/index.ts#L1-L24)

## Core Components

### `AuthPayload` and `Identity`

`AuthPayload` is the request shape passed to `authenticate`. It contains:

| Field | Type | Required | Purpose |
|---|---|---|---|
| `platform` | `'tg' \| 'vk' \| 'dev'` | Yes | Chooses verification strategy |
| `initData` | `string` | Conditionally required | Telegram Web App query string |
| `vkParams` | `string` | Conditionally required | VK Mini App launch query string |
| `devUid` | `string` | Required when platform is `dev` | Developer identifier without a signature |
| `name` | `string` | Optional | Developer display name override |
| `faction` | `FactionId` | Required for new players | Selected faction validated against `FACTIONS` |

`Identity` is the normalized result produced by every successful verifier:

| Field | Type | Meaning |
|---|---|---|
| `id` | `string` | Stable platform user identifier |
| `name` | `string` | Display name, falling back to a default when missing |

For Telegram, the name is assembled from `first_name` and `last_name` when available, otherwise it becomes `Игрок <id>`. For VK, the name comes from signed `vk_first_name` and `vk_last_name`, also falling back to `Игрок <id>`. In dev mode, the supplied `name` is trimmed and falls back to `Старатель`.

**Section sources**
- [auth.ts:9-19](../../../apps/server/src/auth.ts#L9-L19)
- [auth.ts:24-59](../../../apps/server/src/auth.ts#L24-L59)
- [auth.ts:61-79](../../../apps/server/src/auth.ts#L61-L79)
- [auth.ts:89-104](../../../apps/server/src/auth.ts#L89-L104)

### Timing-Safe Comparison Helper

`safeEqual` converts both inputs to `Buffer`, rejects strings of different length immediately, and compares bytes using Node’s constant-time `timingSafeEqual`. Early length checking prevents naive string operations from leaking length information through timing, while constant-time byte comparison prevents attackers from learning expected HMAC bytes one position at a time. Because both branches must reach comparison, the implementation checks length equality before calling `timingSafeEqual`, keeping behavior safe even when one input is shorter than the other.

**Section sources**
- [auth.ts:10-19](../../../apps/server/src/auth.ts#L10-L19)

### Telegram Verification

`verifyTelegram(initData: string, botToken: string, now: number): Identity | null` performs these steps:

1. Rejects requests without `botToken`.
2. Parses `initData` as a URL query string via `URLSearchParams`.
3. Extracts `hash` from the parsed parameters.
4. Removes `hash` before building the signed parameter string.
5. Sorts remaining entries by key using `localeCompare`, maps each entry to `key=value`, and joins entries with a newline character.
6. Computes `secret` as SHA-256 HMAC of `botToken` with fixed prefix `WebAppData`.
7. Computes `expected` as SHA-256 HMAC of `secret` over the sorted data string and encodes it as hex.
8. Compares the computed digest to the supplied hash with the timing-safe helper.
9. Validates `auth_date` as a finite seconds value within `AUTH_MAX_AGE_MS` (24 hours).
10. Reads and parses `user` JSON; throws through `null` on syntax errors.
11. Rejects objects without a numeric or string `id`.
12. Assembles a default `Игрок <id>` name when first and last names are absent.

The `auth_date` timestamp guards replay of intercepted launch links by refusing launches older than 24 hours.

```mermaid
flowchart TD
    Start(["verifyTelegram"]) --> HasBot{"botToken present?"}
    HasBot -->|No| Fail["Return null"]
    HasBot -->|Yes| Parse["Parse initData as URLSearchParams"]
    Parse --> Hash{"hash present?"}
    Hash -->|No| Fail
    Hash -->|Yes| Remove["Delete hash from params"]
    Remove --> Build["Sort entries by key,<br/>map to key=value joined with newline"]
    Build --> SecretHmac["HMAC-sha256('WebAppData', botToken)<br/>→ secret"]
    SecretHmac --> Expected["HMAC-sha256(secret, dataCheck)<br/>hex digest"]
    Expected --> Compare["Timing-safe compare hash"]
    Compare -->|Mismatch| Fail
    Compare --> Age{"auth_date finite and within AUTH_MAX_AGE_MS?"}
    Age -->|No| Fail
    Age -->|Yes| UserJson["JSON.parse(user)"]
    UserJson --> HasId{"id is number or string?"}
    HasId -->|No| Fail
    HasId --> Name["Build name from first_name and last_name,<br/>fallback Игрок id"]
    Name --> Success(["Return Identity"])
```

**Diagram sources**
- [auth.ts:24-59](../../../apps/server/src/auth.ts#L24-L59)
- [config.ts:21](../../../apps/server/src/config.ts#L21)

**Section sources**
- [auth.ts:24-59](../../../apps/server/src/auth.ts#L24-L59)
- [config.ts:21](../../../apps/server/src/config.ts#L21)

### VK Verification

`verifyVk(params: URLSearchParams, secret: string, now: number): Identity | null` validates VK launch parameters:

1. Rejects requests without `secret`.
2. Requires both `sign` and `vk_user_id` keys in the supplied `URLSearchParams`.
3. Filters parameters whose key starts with `vk_`, excluding `sign`.
4. Encodes each parameter value through `encodeURIComponent`.
5. Sorts keys by `localeCompare`.
6. Joins them as `key=encodedValue` separated by `&`.
7. Computes HMAC-SHA256 over `secret` with the joined query string and encodes it as base64url.
8. Compares the computed value to the received `sign` using the timing-safe helper.
9. Validates `vk_ts` as finite and within `AUTH_MAX_AGE_MS`.
10. Assembles the displayed name from `vk_first_name` and `vk_last_name`, trimming whitespace and ignoring empty parts.
11. Falls back to `Игрок <vk_user_id>` when no usable name exists.

VK intentionally does not call external APIs to obtain the player name; name fields arrive inside the same signed launch parameters, which keeps verification self-contained and bounds the attacker's ability to inject arbitrary names.

**Section sources**
- [auth.ts:61-79](../../../apps/server/src/auth.ts#L61-L79)

### Main Authentication Flow

`authenticate(db, config, payload, now)` chooses the correct verifier and returns either `{ token, state, isNew }` or throws an error:

1. Initialize `identity` as `null`.
2. If `payload.platform === 'tg'` and `payload.initData` exists, run `verifyTelegram(payload.initData, config.tgBotToken, now)`.
3. If `payload.platform === 'vk'` and `payload.vkParams` exists, run `verifyVk(new URLSearchParams(payload.vkParams), config.vkAppSecret, now)`.
4. If `payload.platform === 'dev'`, `config.allowDevAuth` is true, and `payload.devUid` exists, treat `devUid` as the identity and use `payload.name?.trim() || 'Старатель'`.
5. Throw `Error('unauthorized')` when no verifier matched.
6. Look up an existing player by platform and identity id using `findPlayerId`.
7. If no player exists, require `payload.faction`.
8. Validate `faction` against `FACTIONS`; throw `Error('invalid faction')` when invalid.
9. Create a new player ID with `newId()`, persist it via `createPlayer(...)`, and mark `isNew = true`.
10. Generate a random 32-byte token and convert it to 64 hexadecimal characters via `randomBytes(32).toString('hex')`.
11. Persist the session via `createSession(token, playerId, now)`.
12. Load current state and return `{ token, state: load(db, playerId), isNew }`.

Every successful path issues a fresh session token rather than reusing or deriving one from client input. A returned `state` reflects the full `PlayerState` snapshot loaded after any new-player initialization.

```mermaid
flowchart TD
    Start(["authenticate"]) --> PickPlatform{"Which platform?"}
    PickPlatform -->|"tg"| Tg["verifyTelegram(initData, tgBotToken, now)"]
    PickPlatform -->|"vk"| Vk["verifyVk(new URLSearchParams(vkParams), vkAppSecret, now)"]
    PickPlatform -->|"dev"| Dev["allowDevAuth and devUid?"]
    Tg --> Result{"Identity resolved?"}
    Vk --> Result
    Dev --> Result
    Result -->|"No"| Unauthorized["Throw unauthorized"]
    Result -->|"Yes"| Find["findPlayerId(platform, identity.id)"]
    Find --> Exists{"Player found?"}
    Exists -->|"Yes"| NewToken["Generate randomBytes(32) hex token"]
    Exists -->|"No"| NeedFaction{"faction provided?"}
    NeedFaction -->|"No"| FactionRequired["Throw faction required"]
    NeedFaction -->|"Yes"| FactionValid{"faction in FACTIONS?"}
    FactionValid -->|"No"| InvalidFaction["Throw invalid faction"]
    FactionValid -->|"Yes"| Create["newId(), createPlayer(..., now), isNew = true"]
    Create --> NewToken
    NewToken --> Session["createSession(token, playerId, now)"]
    Session --> State["state = load(db, playerId)"]
    State --> Return(["{ token, state, isNew }"])
```

**Diagram sources**
- [auth.ts:81-104](../../../apps/server/src/auth.ts#L81-L104)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)

**Section sources**
- [auth.ts:81-104](../../../apps/server/src/auth.ts#L81-L104)
- [app.ts:68-106](../../../apps/server/src/app.ts#L68-L106)

### Per-Player Rate Limiter

`TokenBucket` implements a token-bucket algorithm keyed by player ID. Its constructor accepts `ratePerSecond`, which is normally the shared `TAP_RATE_LIMIT` value imported from `@novus/shared` and instantiated in `index.ts`. Each bucket stores:

| Field | Type | Meaning |
|---|---|---|
| `tokens` | `number` | Refilled but unconsumed token fraction |
| `at` | `number` | Timestamp of the previous `take` sample |

#### `take(key, requested, now)`

1. Run `prune(now)` before any refill work.
2. Get the existing bucket for `key`; when absent, start with capacity equal to `ratePerSecond` and timestamp `now`.
3. Compute linear refill: elapsed seconds multiplied by `ratePerSecond`.
4. Cap accumulated tokens at `ratePerSecond` using `Math.min`.
5. Floor the refilled amount so only whole taps are granted via `Math.floor(refilled)`.
6. When `requested > available`:
   - Store `{ tokens: refilled, at: now }`.
   - Return `available`, giving the caller partial allowance.
7. When fully allowed:
   - Store `{ tokens: refilled - requested, at: now }`.
   - Return `requested`.

Because the method always writes a fresh bucket entry, callers can distinguish full denial (`allowed === 0`) from partial grant (`0 < allowed < requested`). The `/api/mine` endpoint uses this distinction to save pre-tap state before responding with 429. The constructor argument `ratePerSecond` corresponds directly to the number of permits granted per second.

```mermaid
flowchart TD
    Entry(["take(key, requested, now)"]) --> Prune["prune(now)"]
    Prune --> Existing{"Bucket for key exists?"}
    Existing -->|No| Base["Use { tokens: ratePerSecond, at: now }"]
    Existing -->|Yes| Read["Read { tokens, at }"]
    Base --> Refill["refilled = min(ratePerSecond, tokens + (now - at)/1000 * ratePerSecond)"]
    Read --> Refill
    Refill --> Floor["available = floor(refilled)"]
    Floor --> Enough{"requested <= available?"}
    Enough -->|No| Deny["Save { tokens: refilled, at: now }"]
    Deny --> ReturnAllowed["Return available"]
    Enough -->|Yes| Consume["Save { tokens: refilled - requested, at: now }"]
    Consume --> ReturnAll["Return requested"]
```

**Diagram sources**
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:5-24](../../../apps/server/src/index.ts#L5-L24)

#### `prune(now)`

Idle bucket cleanup prevents unbounded `Map` growth:

| Constant | Value | Role |
|---|---|---|
| `PRUNE_THRESHOLD` | `1_000` | Only begin pruning when the bucket map reaches 1000 entries |
| `IDLE_MS` | `60_000` | Drop buckets last accessed more than 60 seconds ago |

Pruning is skipped when fewer than 1000 buckets exist or when less than 60 seconds have passed since the last prune. On success, `prunedAt` records the current timestamp before iterating the entire Map once to delete idle entries. This avoids performing a full scan on every request under normal low-volume conditions.

**Section sources**
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

## Architecture Overview

The authentication and rate-limiting subsystem integrates four layers:

| Layer | Input | Output |
|---|---|---|
| Platform verifier | Raw platform parameters | `Identity \| null` |
| Orchestrator | `db`, `config`, `payload`, `now` | `{ token, state, isNew }` or thrown error |
| Authorizer | `Authorization: Bearer <token>` | Resolved `playerId` or 401 |
| Throttle | `playerId`, tap count, `now` | Number of granted taps |

```mermaid
sequenceDiagram
    participant Client as "Browser"
    participant Express as "Express app.ts"
    participant Auth as "authenticate"
    participant Verifier as "verifyTelegram / verifyVk"
    participant Repo as "Repository layer"
    participant Bucket as "TokenBucket"
    participant Store as "SQLite"

    Client->>Express: POST /api/auth
    Express->>Auth: authenticate(db, config, req.body, now)
    Auth->>Verifier: Verify platform signature
    Verifier-->>Auth: Identity or null
    alt Signature valid
        Auth->>Repo: findPlayerId(platform, id)
        alt New player
            Repo->>Store: Insert player row
        end
        Auth->>Repo: createSession(randomBytes(32) hex, playerId, now)
        Repo->>Store: Insert session row
        Auth->>Repo: load(playerId)
        Repo->>Store: Select player state
        Store-->>Auth: PlayerState
        Auth-->>Express: { token, state, isNew }
        Express-->>Client: 200 response
    else Invalid signature or failed auth
        Auth-->>Express: Throw unauthorized or faction error
        Express-->>Client: 401 or 400 response
    end

    Client->>Express: POST /api/mine with Authorization header
    Express->>Repo: Resolve token to playerId
    Express->>Bucket: take(playerId, requested, now)
    Bucket-->>Express: granted taps
    alt Below requested
        Express->>Repo: save pre-tap state
        Express-->>Client: 429 { error: 'rate limit', allowed }
    end
```

**Diagram sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:1-24](../../../apps/server/src/index.ts#L1-L24)
- [app.ts:68-200](../../../apps/server/src/app.ts#L68-L200)

## Detailed Component Analysis

### Authentication Module Analysis

The authentication module concentrates all identity-related responsibilities in one file. This improves coherence because the same module defines the payload contract, signature algorithms, default naming, age gates, player lookup, session creation, and token generation.

Key design observations:

- `AuthPayload` remains deliberately small. Extra fields such as `name` are optional, while critical fields like `platform` drive control flow.
- `Identity` is an output-only normalization target, which isolates downstream code from platform-specific naming quirks.
- Verification functions reject rather than coerce. They return `null` for malformed data instead of attempting fallback parsing.
- HMAC computation follows Telegram’s documented structure: `sha256('WebAppData', botToken)` produces the secret used for the actual signature.
- VK verification expects `URLSearchParams`, filters out non-VK keys, sorts alphabetically, and uses base64url comparison.
- `authenticate` centralizes error messages: `unauthorized`, `faction required`, and `invalid faction` are defined in one place and mapped consistently by the HTTP handler.
- Random token generation uses `randomBytes(32).toString('hex')`, producing exactly 64 hexadecimal characters per session.
- The function mutates neither the input payload nor the repository objects — it only calls them.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)

### Rate Limiter Analysis

`TokenBucket` trades strict chronological ordering of individual taps for simplicity. Instead of storing timestamps per tap, it aggregates state into a single `{ tokens, at }` bucket per key. This reduces memory per active player and makes the algorithm straightforward to test and reason about.

Complexity characteristics:

| Operation | Time | Space |
|---|---|---|
| `constructor` | O(1) | O(1) |
| `take` | O(1) amortized | O(1) per key |
| `prune` | O(n) over current buckets | O(1) temporary work |

Under sustained high churn:

- `prune` becomes O(n) each interval once the map reaches 1000 entries.
- Every surviving client holds one `{ tokens, at }` object.
- A short-lived client that never calls `take` after its first access leaves an idle bucket until 60 seconds elapse.
- The threshold-based approach defers full-map scans while still enforcing long-term cleanup.

The implementation has a subtle but important consequence: `take` persists a bucket on both the denied and approved branches. Callers must therefore interpret `allowed < requested` as the authoritative refusal signal rather than assuming zero means no work happened. A `0` grant should be treated identically to any partial grant when deciding whether to continue or wait.

**Section sources**
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

### Endpoint Integration Analysis

The Express application wires authentication and limiting into three behaviors:

| Route | Handler Responsibility | Key Validation |
|---|---|---|
| `POST /api/auth` | Call `authenticate`, map errors to status codes | Body typed as `AuthPayload` |
| `/api/*` middleware | Parse `Bearer` header, resolve session, attach `playerId` | Reject unknown or missing token with 401 |
| `POST /api/mine` | Validate taps, consult limiter, run simulation, save state | Integer, positive, capped at `MAX_TAP_BATCH` |

The authentication error mapping is explicit:

| Thrown message | HTTP status | Body |
|---|---|---|
| `faction required` | 400 | `{ error: 'faction required' }` |
| `invalid faction` | 400 | `{ error: 'invalid faction' }` |
| `unauthorized` | 401 | `{ error: 'unauthorized' }` |
| Other internal error | 500 | `{ error: 'server error' }` |

A generic `/api/state` endpoint loads and settles player state, ensuring that repeated reads reflect consistent time progression before saving again. The `TokenBucket` instance is created once at process startup with `TAP_RATE_LIMIT`, making it process-local rather than per-request.

**Section sources**
- [app.ts:68-200](../../../apps/server/src/app.ts#L68-L200)
- [index.ts:5-24](../../../apps/server/src/index.ts#L5-L24)

## HTTP Behavior and Error Responses

### POST /api/auth — Telegram

Request body:

| Field | Example | Notes |
|---|---|---|
| `platform` | `"tg"` | Telegram Web App |
| `initData` | `auth_date=...&hash=...&user={...}` | Query string containing `hash`, `auth_date`, `user`, and optional profile fields |
| `faction` | Faction identifier | Required when creating a new player |
| `name` | Not sent | Telegram derives names from signed `user.first_name` and `user.last_name` |

Success response:

| Field | Type | Meaning |
|---|---|---|
| `token` | String | Hex session token, exactly 64 characters |
| `state` | Object | Current `PlayerState` snapshot |
| `isNew` | Boolean | True when this request created a new player |
| `serverTime` | Number | Millisecond timestamp from the request cycle |

Failure responses:

| Status | Body | Cause |
|---|---|---|
| 401 | `{ error: 'unauthorized' }` | Missing or invalid Telegram signature, expired `auth_date`, bad `user` JSON, or missing `hash` |
| 400 | `{ error: 'faction required' }` | New player without faction |
| 400 | `{ error: 'invalid faction' }` | Unknown faction identifier |

### POST /api/auth — VK

Request body:

| Field | Example | Notes |
|---|---|---|
| `platform` | `"vk"` | VK Mini App |
| `vkParams` | `vk_user_id=...&sign=...&vk_ts=...` | Query string beginning with `vk_user_id=` and `sign=` |
| `faction` | Faction identifier | Required for new players |

VK verification receives `vkParams` wrapped through `new URLSearchParams(payload.vkParams)`. It ignores any parameter that does not start with `vk_` except `sign`, requires `vk_ts` to remain within `AUTH_MAX_AGE_MS`, and compares the base64url-encoded HMAC digest against `sign`.

Failure responses use the same 401 and 400 pattern as Telegram.

### POST /api/auth — Development

Request body:

| Field | Example | Notes |
|---|---|---|
| `platform` | `"dev"` | Unauthenticated development mode |
| `devUid` | `"test-uid"` | Required when `config.allowDevAuth` is enabled |
| `name` | `"Test Miner"` | Optional display name; trimmed and falls back to `Старатель` |
| `faction` | Faction identifier | Required for new players |

Development mode bypasses all signature verification. It should only be reachable through server-side configuration and never behind untrusted public endpoints in production.

### POST /api/mine — Normal Flow

| Step | Request Data | Server Action | Response |
|---|---|---|---|
| Validate | `taps` integer, `0 < taps <= MAX_TAP_BATCH` | Parse and validate | 400 or continue |
| Authorize | `Authorization: Bearer <token>` | Resolve session | 401 if missing |
| Check limit | `playerId`, `taps`, `now` | `limiter.take(...)` | Continue |
| Proceed | Mining simulation runs | Load, settle, mine, roll events | 200 |
| Deny | Bucket below `requested` | Save pre-tap state | 429 |

When denied, the server saves the player state before returning 429. The response includes `allowed`, telling the client how many taps were actually permitted.

### POST /api/mine — Failure Shapes

| Status | Body | Cause |
|---|---|---|
| 400 | `{ error: 'bad taps' }` | `taps` missing, not integer, non-positive, or greater than `MAX_TAP_BATCH` |
| 400 | `{ error: 'bad taps' }` | `megaHits` outside `[0, taps]` |
| 400 | `{ error: 'bad taps' }` | Malformed `veinTaps` array |
| 401 | `{ error: 'unauthorized' }` | Missing or expired bearer token |
| 429 | `{ error: 'rate limit', allowed }` | Not enough permits; `allowed` shows grants |

**Section sources**
- [app.ts:68-200](../../../apps/server/src/app.ts#L68-L200)
- [auth.ts:81-104](../../../apps/server/src/auth.ts#L81-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

## Dependency Analysis

Authentication depends on cryptography, shared types, server configuration, and repository persistence. The limiter depends only on JavaScript runtime primitives and its own module constants.

```mermaid
classDiagram
    class AuthPayload {
        +platform
        +initData
        +vkParams
        +devUid
        +name
        +faction
    }

    class Identity {
        +id
        +name
    }

    class TokenBucket {
        -buckets : Map
        -prunedAt : number
        +constructor(ratePerSecond)
        +take(key, requested, now) number
        -prune(now) void
    }

    class Authenticator {
        +authenticate(db, config, payload, now)
        +verifyTelegram(initData, botToken, now)
        +verifyVk(params, secret, now)
    }

    class SafeComparator {
        +safeEqual(a, b) bool
    }

    class AppController {
        +postAuth(req, res)
        +authMiddleware(req, res, next)
        +postMine(req, res)
    }

    class ServerIndex {
        +limiter : TokenBucket
    }

    Authenticator --> TokenBucket : "used by app after authentication"
    Authenticator --> SafeComparator : "HMAC comparison"
    AppController --> Authenticator : "calls authenticate"
    AppController --> TokenBucket : "calls take on /api/mine"
    Authenticator --> AuthPayload : "consumes"
    Authenticator --> Identity : "returns"
    ServerIndex --> TokenBucket : "instantiates with TAP_RATE_LIMIT"
```

**Diagram sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:1-24](../../../apps/server/src/index.ts#L1-L24)
- [app.ts:68-200](../../../apps/server/src/app.ts#L68-L200)

Direct dependencies:

| Module | Depends On | Why |
|---|---|---|
| [`auth.ts`](../../../apps/server/src/auth.ts) | `node:crypto` | `createHmac`, `randomBytes`, `timingSafeEqual` |
| [`auth.ts`](../../../apps/server/src/auth.ts) | `@novus/shared` | `FACTIONS`, `FactionId`, `PlayerState` |
| [`auth.ts`](../../../apps/server/src/auth.ts) | `./config` | `AUTH_MAX_AGE_MS`, `ServerConfig` |
| [`auth.ts`](../../../apps/server/src/auth.ts) | `./db` | TypeScript `Db` type |
| [`auth.ts`](../../../apps/server/src/auth.ts) | `./repo` | `createPlayer`, `createSession`, `findPlayerId`, `load`, `newId` |
| [`app.ts`](../../../apps/server/src/app.ts) | `./auth` | Authentication handler |
| [`app.ts`](../../../apps/server/src/app.ts) | `./limiter` | Rate limiting |
| [`app.ts`](../../../apps/server/src/app.ts) | `./repo` | Session resolution and state loading |
| [`limiter.ts`](../../../apps/server/src/limiter.ts) | None | Pure in-process bucket state |
| [`index.ts`](../../../apps/server/src/index.ts) | `@novus/shared` | `TAP_RATE_LIMIT` |
| [`index.ts`](../../../apps/server/src/index.ts) | `./limiter` | Construct `TokenBucket(TAP_RATE_LIMIT)` |

There is no circular dependency between `auth.ts` and `limiter.ts`. The coupling happens exclusively through `app.ts`, which owns HTTP concerns and passes shared context to both modules. `index.ts` creates the shared `TokenBucket` once, whereas `auth.ts` remains completely free of limiter concerns.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [index.ts:1-24](../../../apps/server/src/index.ts#L1-L24)

## Performance Considerations

### Synchronous Cryptographic Work

HMAC computation is synchronous Node code running on the main event loop. Under normal multiplayer load, the cost per request is small because each authentication occurs only when a player obtains or renews a session. Heavy concurrent authentication will serialize on the event loop, but the work per call is bounded by a single fixed-size string operation.

Recommended practice:

- Keep authentication payloads compact. Large `initData` increases string copying, sorting, and hashing costs.
- Avoid retry loops that regenerate malformed signatures repeatedly.
- Monitor authentication latency separately from game action latency.

### In-Process Map Memory

Both session lookup and rate limiting rely on in-process JavaScript structures. Sessions come from the database layer, but `TokenBucket.buckets` lives entirely in process memory.

Risks under high churn:

| Risk | Effect | Mitigation |
|---|---|---|
| Idle bucket growth | Maps retain entries for up to 60 seconds after last access | `prune` removes buckets older than `IDLE_MS` |
| Full-map scans | Occur every minute after 1000 buckets exist | Use background monitoring; scale out when thresholds grow |
| Single-process memory | Does not automatically share buckets across workers | Restart periodically or move to shared storage when cluster size grows |
| Unpredictable retention | A crashed worker leaks all in-memory buckets | Treat limiter as best-effort resilience, not durable accounting |

The 60-second window means short-lived clients may temporarily keep buckets longer than their session lifetime. This is acceptable for a throttle that already caps refill at `ratePerSecond`, but it should not be treated as accurate per-user billing.

### Numerical Safety

JavaScript floating-point arithmetic appears in bucket refill calculations. The implementation floors `refilled` before granting, which ensures whole taps regardless of millisecond precision. However, extreme clock jumps, negative elapsed deltas, or `Infinity` can affect refill math unless callers validate `now`. Tests should exercise:

- Zero elapsed time.
- Past `now` values.
- Very large time gaps.
- Nanosecond-precision fractional timestamps.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

## Troubleshooting Guide

### Authentication Fails With 401

Possible causes and fixes:

| Symptom | Likely Cause | Fix |
|---|---|---|
| `unauthorized` from Telegram | Missing `hash` field | Send complete Web App launch data |
| `unauthorized` from Telegram | `hash` does not match | Rebuild request using official SDK |
| `unauthorized` from Telegram | Expired `auth_date` | Refresh Web App session |
| `unauthorized` from VK | Missing `vk_user_id` | Launch through VK Mini Apps environment |
| `unauthorized` from VK | Expired `vk_ts` | Relaunch app or refresh parameters |
| `unauthorized` from VK | Non-base64url sign | Reconstruct `vkParams` through SDK |
| `unauthorized` from dev | `allowDevAuth` disabled | Enable development configuration |
| `unauthorized` from dev | Missing `devUid` | Include stable developer identifier |

### New Player Fails With 400

| Status | Message | Resolution |
|---|---|---|
| 400 | `faction required` | Include `faction` when creating a new player |
| 400 | `invalid faction` | Use an identifier present in `FACTIONS` |
| 400 | `bad taps` | Ensure `taps` is a positive integer ≤ `MAX_TAP_BATCH` |
| 400 | `bad taps` | Ensure `megaHits` is an integer within `[0, taps]` |

### Rate Limiting Returns 429

A 429 response indicates that the player's permit pool was below `requested`. Always inspect `allowed`:

- If `allowed` equals `requested`, proceed.
- If `allowed` equals `0`, wait at least one second before retrying.
- If `allowed` is partially granted, consume exactly that many taps before the next batch.
- Do not ignore 429 and resend the original `requested` count blindly.

### Unexpected Bucket Memory Growth

Monitor `TokenBucket.buckets.size`. If it approaches `PRUNE_THRESHOLD` quickly:

1. Confirm `PRUNE_THRESHOLD` is intentional and not lowered by accident.
2. Measure `prunedAt` intervals; pruning should happen roughly every 60 seconds after the threshold is reached.
3. Verify that `now` advances monotonically.
4. Expect some residual idle buckets within a 60-second window.
5. Add monitoring for the oldest `bucket.at` values across active keys.

### Clock Sensitivity

Both verifiers depend on `AUTH_MAX_AGE_MS` and bucket refill depends on `(now - at)`. If client and server clocks diverge significantly:

- Telegram or VK authentication may be rejected due to expired timestamps.
- Bucket refill can appear faster or slower depending on whether `now` jumps forward or backward.
- Retrying old requests with stale `now` will not restore extra tokens.

Keep server clock synchronized with NTP and derive `now` from the server timer returned by `ctx.now()`.

**Section sources**
- [auth.ts:24-104](../../../apps/server/src/auth.ts#L24-L104)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [config.ts:21](../../../apps/server/src/config.ts#L21)

## Conclusion

Authentication and rate limiting form a clear boundary between untrusted client input and authoritative game state:

- Telegram and VK signatures protect login parameters against replay and tampering.
- VK parameters are filtered, sorted, encoded, and compared using base64url HMAC digests over `URLSearchParams`.
- Development authentication is a deliberate convenience controlled by server configuration, not a general-purpose bypass.
- Failed signatures produce 401, while new-player faction problems produce 400.
- Successful authentication issues a random 32-byte hex session token tied to exactly one player and returns a full `PlayerState` snapshot along with `isNew`.
- `TokenBucket` provides lightweight per-client throttling using linear refill, floored capacity, and threshold-based cleanup keyed by process ID.
- Both systems are intentionally synchronous and process-local, making them fast to implement but requiring monitoring under scale.

Before adding higher traffic or distributed deployments, move bucket state to shared storage, expand prune metrics, and add separate authentication latency alerts. Until then, this design cleanly separates signature validation, identity normalization, session ownership, and per-player tap allowances.