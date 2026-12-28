---
title: "HTTP API Reference"
source: qoder-repowiki
slug: "api-reference"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# HTTP API Reference

<cite>
**Referenced Files in This Document**
- [index.ts](../../../apps/server/src/index.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [auth.ts](../../../apps/server/src/auth.ts)
- [desant.ts](../../../apps/server/src/desant.ts)
- [limiter.ts](../../../apps/server/src/limiter.ts)
- [repo.ts](../../../apps/server/src/repo.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [mine.test.ts](../../../apps/server/test/mine.test.ts)
- [auth.test.ts](../../../apps/server/test/auth.test.ts)
- [base.test.ts](../../../apps/server/test/base.test.ts)
- [limiter.test.ts](../../../apps/server/test/limiter.test.ts)
- [season.test.ts](../../../apps/server/test/season.test.ts)
- [http-api-auth.md](api-auth.md)
- [http-api-common-conventions.md](file://docs wiki/http-api-reference/http-api-common-conventions.md)
- [http-api-desant.md](api-desant.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)
10. [Appendices](#appendices)

## Introduction
This document is the authoritative HTTP API reference for Novus-9's Express server. It covers five endpoints used by the client and the secondary game: `POST /api/auth`, `GET /api/state`, `POST /api/mine`, `GET /api/season`, and `GET /api/desant`. For each endpoint it specifies the HTTP method, URL pattern, authentication requirements, request schema, success responses, error responses (400 validation, 401 unauthorized, 409 conflict, 413 payload too large, 429 rate limit, 503), rate limiting policy, and versioning assumptions. It also documents protocol-specific client implementation guidelines such as sending Bearer tokens, retry-after behavior on 429, batching taps client-side up to the allowed maximum, handling partial responses, refreshing state after background events, and recovering from stale sessions. Where applicable, curl-style examples are included, and all behavioral claims link to the test assertions in `apps/server/test`.

## Project Structure
The HTTP surface is implemented as an Express application composed of small modules:

- `apps/server/src/index.ts` — bootstrap: resolves environment configuration, opens the SQLite database, constructs the shared context (database, config, RNG, time source, limiter, hub), mounts the static client bundle, wires the WebSocket hub, starts seasonal chip-war tracking, and listens on the configured port.
- `apps/server/src/app.ts` — the Express router factory. It registers the JSON body parser (`express.json({ limit: '64kb' })`), the unguarded `/api/auth` route, the `/api` authorization guard, the mutating routes under the guard (`/api/mine`, `/api/upgrade`, `/api/teleport/send`, `/api/daily/claim`, `/api/process`, `/api/equip`, etc.), the read-only guarded routes (`/api/state`, `/api/commands`, `/api/faction`, `/api/season`, `/api/desant`), and a final error handler that always returns compact JSON (no stack traces, no HTML).
- `apps/server/src/auth.ts` — platform signature verification (`verifyTelegram`, `verifyVk`) and the `authenticate` entry point that creates or resolves a player and issues a session token.
- `apps/server/src/desant.ts` — creation and verification of the self-signed desant token exchanged with the secondary game.
- `apps/server/src/limiter.ts` — per-player `TokenBucket` rate limiter used by `/api/mine`.
- `apps/server/src/repo.ts` — persistence helpers (`load`, `save`, `createPlayer`, `createSession`, `playerIdByToken`).
- `apps/server/src/config.ts` — environment-derived `ServerConfig` plus the TTL constants `AUTH_MAX_AGE_MS` (24 h) and `SESSION_TTL_MS` (30 days).
- `apps/server/src/chipwar.ts` — next chip-war timestamp calculation (`nextChipWarAt`) and deposit-window predicate (`isDepositWindow`).
- `apps/server/src/season.ts` — season lifecycle and ranking computation consumed by `/api/season` and `/api/desant`.

```mermaid
graph TB
    subgraph "Bootstrap"
        IDX["apps/server/src/index.ts"]
    end
    subgraph "HTTP Surface"
        APP["apps/server/src/app.ts"]
        AUTH["apps/server/src/auth.ts"]
        DESANT["apps/server/src/desant.ts"]
        LIMITER["apps/server/src/limiter.ts"]
        CHIPWAR["apps/server/src/chipwar.ts"]
        SEASON["apps/server/src/season.ts"]
    end
    subgraph "Persistence"
        REPO["apps/server/src/repo.ts"]
        DB[("SQLite")]
    end
    IDX --> APP
    APP --> AUTH
    APP --> DESANT
    APP --> LIMITER
    APP --> CHIPWAR
    APP --> SEASON
    APP --> REPO
    REPO --> DB
```

**Diagram sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)

## Core Components
Two cross-cutting mechanisms govern every endpoint:

- **JSON body parsing**: `express.json({ limit: '64kb' })` applies globally. Requests whose bodies exceed 64 KiB produce `413 { error: 'payload too large' }`, while malformed JSON produces `400 { error: 'bad request' }` via the top-level error handler — never HTML or stack traces.
- **Authorization guard**: mounted at the `/api` prefix, it reads the `authorization` header, accepts only headers beginning with the literal prefix `Bearer `, slices off the 7-character prefix to obtain the raw token, then calls `playerIdByToken(ctx.db, token, ctx.now())` and responds with `401 { error: 'unauthorized' }` when no matching non-expired session exists. The `/api/auth` route is the single exception—it is not guarded because it is the token issuer.

These conventions are verified by the smoke and unit tests, which assert 401 without a token, 400 for bad JSON, and a generic `500 { error: 'server error' }` on internal failures.

**Section sources**
- [app.ts:52-80](../../../apps/server/src/app.ts#L52-L80)
- [app.ts:468-489](../../../apps/server/src/app.ts#L468-L489)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [repo.ts:242-261](../../../apps/server/src/repo.ts#L242-L261)
- [base.test.ts:14-40](../../../apps/server/test/base.test.ts#L14-L40)

## Architecture Overview
The overall API contract separates one-time identity establishment from authenticated, stateful gameplay. `POST /api/auth` establishes identity and returns a short-lived session token; every subsequent endpoint under `/api*` must carry that token as a Bearer header. Read endpoints settle the player's state against the current server clock, while mutating endpoints funnel through the shared `act()` pipeline, which loads, settles, applies an action, tracks progress, persists, and returns `{ player, ...data, serverTime }`. Rate limiting on `/api/mine` is reportative: the bucket returns how many taps were accepted rather than silently dropping them, so clients learn the true batch size from `accepted`.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Auth as "POST /api/auth"
    participant Guard as "/api Bearer guard"
    participant Mine as "POST /api/mine"
    participant Repo as "repo.ts"
    participant Limiter as "TokenBucket"
    participant Season as "season.ts"

    Client->>Auth: {platform, initData|vkParams|devUid, name?, faction?}
    Auth-->>Client: {token, player, isNew, serverTime}

    Client->>Guard: GET /api/state + Authorization: Bearer <token>
    Guard->>Repo: playerIdByToken(token, now)
    Repo-->>Guard: playerId
    Guard->>Guard: settle(load(playerId))
    Guard-->>Client: {player, serverTime}

    Client->>Mine: POST + {taps, megaHits?, veinTaps?}
    Mine->>Limiter: take(playerId, requested, now)
    alt over limit
        Mine-->>Client: 429 {error:'rate limit', allowed}
    else accepted
        Mine->>Repo: load + settle + save
        Mine-->>Client: {player, drops, accepted, serverTime}
    end

    Client->>Guard: GET /api/season
    Guard-->>Client: {season, ranking, nextChipWarAt, depositOpen, serverTime}

    Client->>Guard: GET /api/desant
    alt secret unset or season pending
        Guard-->>Client: 503 / 409
    else ok
        Guard-->>Client: {token, place, multiplier, final, secondGameUrl}
    end
```

**Diagram sources**
- [app.ts:52-80](../../../apps/server/src/app.ts#L52-L80)
- [app.ts:82-100](../../../apps/server/src/app.ts#L82-L100)
- [app.ts:102-200](../../../apps/server/src/app.ts#L102-L200)
- [app.ts:440-466](../../../apps/server/src/app.ts#L440-L466)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

## Detailed Component Analysis

### POST /api/auth — Platform Identity Submission and Session Issuance

**Purpose.** Establish a player identity through a trusted platform credential and issue a session token together with the resolved player state. On first login it also creates a new player record.

**Authentication.** None. This endpoint is exempt from the `/api` Bearer guard.

**Method and URL.** `POST /api/auth`

**Request body schema.** A single JSON object:

| Field | Type | Required | Description |
|---|---|---|---|
| `platform` | `'tg' \| 'vk' \| 'dev'` | Yes | Identifies the platform that produced the credential payload. |
| `initData` | `string` | Conditional | Present for `platform: 'tg'`. The Telegram WebApp initialization query string carrying the signed `hash` field. |
| `vkParams` | `string` | Conditional | Present for `platform: 'vk'`. A URL-encoded query string whose parameters begin with `vk_` and include a VK-produced `sign`. |
| `devUid` | `string` | Conditional | Present for `platform: 'dev'`. Used verbatim as the platform identity. Requires `config.allowDevAuth`. |
| `name` | `string` | Optional | Display name supplied by the client (for `dev`). Overridden for `tg`/`vk` from the platform identity. |
| `faction` | `'crystal' \| 'vortex' \| 'shadow'` | Conditional | Mandatory when creating a new player; rejected if absent or unknown. |

**Verification flow.** `authenticate` dispatches on `platform`:

- `tg` → `verifyTelegram(initData, tgBotToken, now)` builds the canonical lexicographically sorted parameter text, signs it with `SHA256-HMAC('WebAppData', botToken)`, compares the digest against the sent `hash` with constant-time comparison, enforces `auth_date` within `AUTH_MAX_AGE_MS` (24 hours), and parses `user` into `{ id, first_name, last_name }`. If `botToken` is empty or `hash` is missing, identity resolution fails.
- `vk` → `verifyVk(URLSearchParams(vkParams), vkAppSecret, now)` filters `vk_` parameters (excluding `sign`), sorts them, base64url-encodes values, signs with HMAC-SHA256 using the app secret, and enforces `vk_ts` within `AUTH_MAX_AGE_MS`. Returns null if `sign` or `vk_user_id` is missing.
- `dev` → plaintext passthrough when `allowDevAuth` is enabled and `devUid` is present; otherwise throws `unauthorized`.

If identity resolution fails, the thrown message is `unauthorized`. If a new player is created but `faction` is missing or invalid, the thrown messages are `faction required` and `invalid faction`. Success generates a 32-byte random hex token, stores `(token, playerId, now)` via `createSession` (which also prunes sessions older than `SESSION_TTL_MS`), and returns `{ token, state: load(playerId), isNew }`.

**Success response (200).**

| Field | Type | Description |
|---|---|---|
| `token` | `string` | Hex-encoded 32-byte session token. Store it and attach it via `Authorization: Bearer <token>` for all later requests. |
| `player` | `PlayerState` | Full settled player state object returned by `load` (see shared type definitions). |
| `isNew` | `boolean` | `true` when a brand-new player record was created during this call; `false` when the existing player was found by platform + uid. |
| `serverTime` | `number` | Epoch milliseconds taken from `ctx.now()` at invocation time. Clients should prefer this for any timestamped decisions rather than their own clock. |

**Error responses.**

| Status | Condition | Response Body |
|---|---|---|
| `400` | New player but `faction` omitted | `{ "error": "faction required" }` |
| `400` | New player with invalid `faction` | `{ "error": "invalid faction" }` |
| `401` | Invalid or expired platform signature, missing platform secret, unknown `platform`, dev auth disabled, or missing credentials | `{ "error": "unauthorized" }` |
| `500` | Any other internal failure | `{ "error": "server error" }` (stacks and HTML are intentionally excluded) |

**Rate limiting.** Not applied.

**Versioning.** No version field in the request body; the desant endpoint uses an explicit `v` inside its payload instead.

**curl-style example.**

```shell
# Develop mode login:
curl -X POST http://localhost:3000/api/auth \
  -H 'Content-Type: application/json' \
  -d '{"platform":"dev","devUid":"dev-1","name":"Tester","faction":"crystal"}'

# Expected 200:
{
  "token": "<hex>",
  "player": { "id": "...", "faction": "crystal", "structures": { "storage": 1 }, ... },
  "isNew": true,
  "serverTime": 1700000000000
}
```

The token is subsequently passed to every guarded endpoint via `Authorization: Bearer <token>`. Tests assert that a missing token yields `401`, an expired token yields `401`, a missing faction yields `400`, and an internal failure yields `500 { error: 'server error' }`.

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [app.ts:52-80](../../../apps/server/src/app.ts#L52-L80)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [repo.ts:222-234](../../../apps/server/src/repo.ts#L222-L234)
- [auth.test.ts:1-119](../../../apps/server/test/auth.test.ts#L1-L119)
- [mine.test.ts:20-70](../../../apps/server/test/mine.test.ts#L20-L70)

### GET /api/state — Settled Player State

**Purpose.** Resolve the currently authenticated player's authoritative state against the server clock, advance timers, auto-process ore, and sync pending drill progress, then persist the settled mutations so the next request sees a consistent snapshot.

**Authentication.** Required. The `/api` guard demands a valid `Authorization: Bearer` token.

**Method and URL.** `GET /api/state`

**Query parameters.** None.

**Success response (200).**

| Field | Type | Description |
|---|---|---|
| `player` | `PlayerState` | Fully settled player state after advancing timers, auto-processing, pending-drill syncing, and daily counter updates. All fields reflect the authoritative database snapshot. |
| `serverTime` | `number` | Epoch milliseconds produced by `ctx.now()`. |

**Caching behavior.** Each call performs a fresh `settle(load(ctx.db, playerId), now, ctx.rng, newId)` followed by `save(ctx.db, state)`. There is no in-memory cache: the returned `player` reflects the database row immediately after the write. Consequently, calling `/api/state` repeatedly is safe and idempotent, but it incurs a round-trip and a persistent write on every call. Clients that already hold a recent state may skip frequent polling; clients that have been idle should call `/api/state` before issuing writes so that timers and daily counters advance correctly.

**Error responses.**

| Status | Condition | Response Body |
|---|---|---|
| `401` | Missing, malformed, or expired Bearer token | `{ "error": "unauthorized" }` |

**Rate limiting.** Not applied.

**curl-style example.**

```shell
curl -H 'Authorization: Bearer <token>' http://localhost:3000/api/state
```

**Section sources**
- [app.ts:82-100](../../../apps/server/src/app.ts#L82-L100)
- [mine.test.ts:46-60](../../../apps/server/test/mine.test.ts#L46-L60)

### POST /api/mine — Tap Batch Settlement

**Purpose.** Submit a batch of manual taps, validate them deterministically, apply per-second rate limiting, roll outcomes, update mines, veins, mega-veins, daily counters, and command progress, then return the resulting state plus the list of drops actually credited.

**Authentication.** Required. The `/api` guard demands a valid `Authorization: Bearer` token.

**Method and URL.** `POST /api/mine`

**Request body schema.** A single JSON object:

| Field | Type | Required | Validation Rules |
|---|---|---|---|
| `taps` | `number` | Yes | Must be a finite integer greater than 0 and at most `MAX_TAP_BATCH` (the per-second tap ceiling enforced by the rate limiter). Strings, booleans, `null`, zero, negatives, floats, and values exceeding `MAX_TAP_BATCH` all fail validation. |
| `megaHits` | `number` | Optional | Integer count of taps in the batch that target the active mega-vein. Must satisfy `0 <= megaHits <= taps`. When provided, these taps are handled before normal vein claims. |
| `veinTaps` | `Array<{ spot: number, count: number }>` | Optional | Array of per-vein claims. Each `spot` must be a non-negative integer less than the node count derived from the player's asteroid seed; each `count` must be a positive integer. The sum of all `count` values plus `megaHits` must equal exactly `taps`. Omitting `veinTaps` falls back to the legacy "any available vein" behavior for older clients. |

**Validation contract summary.** Validation is strict and ordered:

1. `taps` must be a positive integer bounded by `MAX_TAP_BATCH`.
2. If `megaHits` is provided, it must be a non-negative integer no larger than `taps`.
3. If `veinTaps` is provided, the array length must not exceed `taps`; each item's `spot` and `count` must be integers in bounds; and `sum(veinTaps[].count) + megaHits == taps`.
4. Failure at any step returns `400 { error: 'bad taps' }` — the same error shape is reused for all tap-shape violations.

**Rate-limit check and 429.** Before applying any game logic, the handler calls `ctx.limiter.take(playerId, requested, now)`. The `TokenBucket` refills linearly at `ratePerSecond` tokens per second, capped at the constructor rate. If `allowed < requested`, the handler saves the unsettled state, stops processing, and returns `429 { error: 'rate limit', allowed }` where `allowed` tells the client how many taps were genuinely accepted. The bucket prunes entries older than 60 seconds once the in-memory map exceeds 1,000 entries, keeping memory bounded.

**Settlement call chain.** Accepted taps iterate up to `allowed`:

- A fully filled storage (`storageUsed(state) >= storageCapacity(state)`) stops further tapping; remaining taps contribute nothing and yield no drops.
- While `megaLeft > 0` and a mega-vein is active, `applyMegaHit` is invoked with guaranteed basic ore drops and no rare ore; the drop is pushed, `performed` is incremented, and the loop continues.
- Otherwise the claim (explicit `veinTaps` or any vein via `consumeAnyVein`) is consumed. If a claimed hit lands on an already-depleted mega-vein, it is demoted to a normal tap by draining one `megaHits` and falling through to vein consumption.
- Vein-based taps consume `veinAt(state, claim.spot)` and push real drops via `applyTapCredited`, rolling damage with `rollTap(...)` and `dailyYield(...)`.
- A miss against the mega-vein drains HP via `applyMegaMiss(state, now)` regardless of which vein was tapped.
- After the loop, `state.daily.taps` and `state.daily.mined` are finalized, pending drill progress advances via `trackProgress(before, state)` and `syncPendingDrill`, and a mega-vein spawn roll occurs per performed tap, capped once per player.
- The mutated state is persisted.

**Success response (200).**

| Field | Type | Description |
|---|---|---|
| `player` | `PlayerState` | Updated full player state after all accepted taps. |
| `drops` | `TapDrop[]` | Only the drops actually credited. Empty when storage was full or no veins were hit. |
| `accepted` | `number` | How many of the requested taps were genuinely processed (may be less than `taps` under rate limiting). |
| `serverTime` | `number` | Epoch milliseconds produced by `ctx.now()`. |

**Error responses.**

| Status | Condition | Response Body |
|---|---|---|
| `400` | `taps` not a valid positive integer, out of bound, or `megaHits`/`veinTaps` malformed | `{ "error": "bad taps" }` |
| `429` | Rate limit exceeded | `{ "error": "rate limit", allowed }` |
| `401` | Missing or invalid Bearer token | `{ "error": "unauthorized" }` |
| `413` | Request body exceeds the 64 KiB parser limit | `{ "error": "payload too large" }` |
| `400` | Non-parseable JSON | `{ "error": "bad request" }` |

**Rate limiting policy.** A per-player `TokenBucket` initialized with `TAP_RATE_LIMIT` (the shared `MAX_TAP_BATCH` value). Refill is linear at `ratePerSecond` tokens per second. A burst above the limit is capped and reported via `allowed` rather than silently dropping the whole request. The bucket self-prunes inactive keys after 60 seconds when the map grows past 1,000 entries.

**curl-style example.**

```shell
# Valid batch:
curl -X POST http://localhost:3000/api/mine \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"taps":10,"megaHits":0,"veinTaps":[{"spot":2,"count":10}]}'

# Exceeds per-second limit:
curl -X POST http://localhost:3000/api/mine \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"taps":30}'
# -> 429 { "error":"rate limit", "allowed": N }

# Bad taps:
curl -X POST http://localhost:3000/api/mine \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"taps":"ten"}'
# -> 400 { "error":"bad taps" }
```

Tests confirm that `taps` accepts only integers, that a full storage yields `drops: []`, that 429 fires above the limit, that a 1-second wait restores the bucket, that daily yield thresholds reduce rare drops, and that malformed JSON produces a JSON `400` rather than an HTML stack trace.

**Section sources**
- [app.ts:102-227](../../../apps/server/src/app.ts#L102-L227)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)
- [limiter.test.ts:1-13](../../../apps/server/test/limiter.test.ts#L1-L13)

### GET /api/season — Season Metadata and Standing

**Purpose.** Return the current season phase, the ranked faction standing, the next chip-war timestamp, and whether the ore deposit window is open. Designed to be polled cheaply by the HUD.

**Authentication.** None. This endpoint bypasses the `/api` Bearer guard and is publicly readable.

**Method and URL.** `GET /api/season`

**Query parameters.** None.

**Success response (200).**

| Field | Type | Description |
|---|---|---|
| `season` | `{ state: 'pending' \| 'active' \| 'ended', startedAt: number\|null, endedAt: number\|null }` | Internal `createdAt` is deliberately excluded from the wire contract; callers see only the observable lifecycle markers. |
| `ranking` | `RankRow[]` | Faction standings sorted descending by `seasonScore`, then by `drill5Count`, then by earlier `scoreReachedAt`. Each row has `faction`, `place` (1-based), `score`, and `multiplier` (from `PLACE_MULTIPLIER[index] ?? 1`). |
| `nextChipWarAt` | `number` | Timestamp of the next chip-war transition computed by `nextChipWarAt(now)`, aligned to `CHIPWAR_HOUR_UTC`/`CHIPWAR_MINUTE_UTC` and rolled forward 24 h if already passed. |
| `depositOpen` | `boolean` | Result of `isDepositWindow(now)` — whether ore may be deposited into the faction pot in the three-hour window before the next chip war. |
| `serverTime` | `number` | Epoch milliseconds produced by `ctx.now()`. |

**Season lifecycle notes.** Seasons start as `pending` and transition to `active` on the first chip war, at which point faction pots are rolled into `season_score`, pots are zeroed, `drill5_count` is refreshed, and a `chipwars` row is inserted. They end when every faction has reached `SEASON_DRILL5_TARGET` level-5 drill holders or when `SEASON_MAX_DAYS * 24h` elapses after the first chip war. While `pending`, `ranking()` returns an empty array so clients cannot display meaningless positions.

**Error responses.** None beyond unexpected server errors, which fall through to the global handler returning `500 { error: 'server error' }`.

**curl-style example.**

```shell
curl http://localhost:3000/api/season
# -> { "season": { "state":"pending", "startedAt":null, "endedAt":null }, "ranking": [], "nextChipWarAt": ..., "depositOpen": false, "serverTime": ... }
```

**Section sources**
- [app.ts:440-453](../../../apps/server/src/app.ts#L440-L453)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.test.ts:1-200](../../../apps/server/test/season.test.ts#L1-L200)

### GET /api/desant — Signed Token Retrieval for the Secondary Game

**Purpose.** At season end, issue a self-contained, tamper-evident token proving a player's final rank, multiplier, season score, contribution, weapons, drill level, and equipped enhancers. The secondary game verifies this token without additional round-trips.

**Authentication.** Required. The `/api` guard demands a valid `Authorization: Bearer` token.

**Method and URL.** `GET /api/desant`

**Query parameters.** None.

**Success response (200).**

| Field | Type | Description |
|---|---|---|
| `token` | `string` | `<base64url-body>.<base64url-sha256-hmac-signature>` produced by `makeDesantToken`. Verify it with `verifyDesantToken` before trusting any field. |
| `place` | `number` | 1-based faction placement from `ranking()`. |
| `multiplier` | `number` | Multiplier assigned to the place from `PLACE_MULTIPLIER[index] ?? 1`. |
| `final` | `boolean` | `true` when the season state is `ended`. |
| `secondGameUrl` | `string` | Base URL of the secondary game entry point from `ctx.config.secondGameUrl`. |

**Token payload contract.** `makeDesantToken` serializes a `DesantPayload` to JSON, encodes it as base64url, computes `HMAC-SHA256(secret, body)` in base64url, and concatenates `body + '.' + signature`. The payload fields are:

| Field | Type | Description |
|---|---|---|
| `v` | `1` | Literal schema version `1`. |
| `player` | `string` | Player UUID from the loaded player record. |
| `faction` | `FactionId` | `'crystal'`, `'vortex'`, or `'shadow'`. |
| `place` | `number` | 1-based ranking position. |
| `multiplier` | `number` | Place multiplier. |
| `seasonScore` | `number` | Faction season score at issuance (`rank.score`). |
| `contribution` | `number` | Player total season contribution from `player.contribution`. |
| `weapons` | `string[]` | IDs of purchased weapons from `player.weapons`. |
| `drill` | `number` | Player drill level from `player.drill`. |
| `enhancers` | `Enhancer[]` | Equipped enhancers from `player.enhancers`. |
| `season` | `number` | Season identifier — epoch milliseconds of the first chip war (`season.startedAt`). |
| `final` | `boolean` | Whether the season state is `ended`. |
| `issuedAt` | `number` | Epoch milliseconds when the token was created. |

Verification (`verifyDesantToken`) splits on `.`, recomputes the expected signature with constant-time comparison, and safely catches a parse failure — returning `null` instead of throwing, since a corrupt body is an invalid token rather than a server crash.

**Error responses.**

| Status | Condition | Response Body |
|---|---|---|
| `401` | Missing or invalid Bearer token | `{ "error": "unauthorized" }` |
| `503` | `DESANT_SECRET` is unset or empty | `{ "error": "desant secret not configured" }` |
| `409` | Season is `pending` or `startedAt` is `null` | `{ "error": "season not started", "nextChipWarAt": <ms> }` |

**Error ordering.** The secret gate runs first, then the season gate, so a misconfigured server reports `503` before a pre-start season would report `409`. Callers must treat both as distinct conditions: `503` is an infrastructure configuration error, while `409` is an expected temporal condition.

**curl-style example.**

```shell
curl -H 'Authorization: Bearer <token>' http://localhost:3000/api/desant
# -> { "token": "<body>.<signature>", "place": 1, "multiplier": 1.5, "final": false, "secondGameUrl": "https://..." }

# Pre-season:
# -> 409 { "error": "season not started", "nextChipWarAt": ... }
```

The receiving service must call `verifyDesantToken(token, publicSecret)` and reject the response whenever verification returns `null`. Never trust `place` or `multiplier` without verification.

**Section sources**
- [app.ts:455-466](../../../apps/server/src/app.ts#L455-L466)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [http-api-desant.md:1-200](api-desant.md#L1-L200)

## Dependency Analysis

```mermaid
graph LR
    APP["app.ts<br/>routes + act()"] --> AUTH["auth.ts<br/>verify + authenticate"]
    APP --> DESANT["desant.ts<br/>make/verify token"]
    APP --> LIMITER["limiter.ts<br/>TokenBucket"]
    APP --> CHIPWAR["chipwar.ts<br/>nextChipWarAt/isDepositWindow"]
    APP --> SEASON["season.ts<br/>readSeason/ranking"]
    APP --> REPO["repo.ts<br/>load/save/playerIdByToken"]
    AUTH --> REPO
    REPO --> DB[("SQLite")]
```

**Diagram sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)

**Section sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)

## Performance Considerations
- Every mutating endpoint performs a database load, settlement, application of the action, progress tracking, and a persistent save. Batch operations like `/api/mine` amortize this across up to `MAX_TAP_BATCH` taps per request, so batching is strongly preferred over one tap per request.
- The `TokenBucket` maintains an in-process `Map` keyed by player id with `IDLE_MS = 60_000` pruning below a `PRUNE_THRESHOLD` of 1,000 entries. Under sustained high unique-client volume, keep the effective per-second limit reasonable to avoid unbounded growth until pruning triggers.
- `/api/state` always reads and re-saves the player row. Frequent polling adds write traffic; poll on UI transitions or after background events rather than on a tight timer.
- The global JSON body limit is 64 KiB. Enforce a smaller request budget in the client to fail fast and avoid the `413` path.
- Season ranking touches the factions table and may refresh `drill5_count`; it is suitable for low-frequency polling by the HUD.

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `401 unauthorized` on every guarded endpoint | Missing, malformed, or expired `Authorization: Bearer` token | Re-run `POST /api/auth` and attach the returned token. Test expiry by advancing the clock past `SESSION_TTL_MS` and asserting `401`. |
| `400 bad request` | Malformed JSON body (Express entity parser) | Ensure `Content-Type: application/json` and a valid payload. The handler rejects with `400 { error: 'bad request' }` and never returns HTML or a stack. |
| `400 payload too large` | Body exceeds the 64 KiB parser limit | Reduce the request body; do not send oversized arrays. |
| `400 bad taps` | `taps` is not a positive integer, or `megaHits`/`veinTaps` violate bounds or sum rules | Validate locally before sending; ensure `sum(veinTaps[].count) + megaHits == taps`. |
| `429 rate limit` | Per-second tap ceiling exceeded | Respect the `allowed` field in the response, wait, and resend in batches up to the reported allowance. |
| `409 season not started` | Calling `/api/desant` before the first chip war | Retry after `nextChipWarAt`; this is expected before the season opens. |
| `503 desant secret not configured` | `DESANT_SECRET` environment variable is unset or empty | Configure the server environment; clients should treat this as a deployment issue rather than a user problem. |
| `403 deposit window closed` | Ore deposition attempted outside the three-hour chip-war window | Wait until `depositOpen` is `true`; check `nextChipWarAt` for the next opening. |
| `500 server error` | Internal failure (e.g., disk I/O, broken database handle) | Inspect server logs. Test coverage includes a simulated disk-write failure during deposit to verify the faction pot stays atomic and the client receives a plain JSON error. |
| **No `404` handling** | Unregistered routes fall through to the default Express 404 middleware, which renders HTML, not JSON. Clients must not rely on a JSON error envelope for unknown URLs. | Do not depend on `404` responses from `/api/*`; register or detect known endpoints first. |

**Recovery patterns.**
- **Stale session recovery.** When the client receives `401`, it should re-invoke `/api/auth` rather than retry the original request. The returned `serverTime` supersedes any locally held timestamp.
- **Partial responses.** Because `/api/mine` returns `accepted` alongside `drops`, clients must honor `accepted` even when `drops` is shorter than `accepted` — for example, when storage fills mid-batch. Always treat `drops` as the ground truth of credited rewards and update local optimistic counts accordingly.
- **Background event refresh.** When the app returns to the foreground, call `GET /api/state` first to advance timers, then resume mining. This avoids applying client-side timestamps that lag behind the server.

**Section sources**
- [app.ts:82-100](../../../apps/server/src/app.ts#L82-L100)
- [app.ts:102-227](../../../apps/server/src/app.ts#L102-L227)
- [app.ts:440-466](../../../apps/server/src/app.ts#L440-L466)
- [app.ts:468-489](../../../apps/server/src/app.ts#L468-L489)
- [base.test.ts:40-110](../../../apps/server/test/base.test.ts#L40-L110)

## Conclusion
Novus-9's HTTP API follows a strict separation between a single unauthenticated identity handshake (`POST /api/auth`) and authenticated, deterministic gameplay endpoints. Authentication uses HMAC-backed platform signatures for Telegram and VK with a developer passthrough gated by `ALLOW_DEV_AUTH`. Sessions are represented by a random hex token validated through a shared `Authorization: Bearer` middleware that enforces the 30-day `SESSION_TTL_MS` lifetime. Gameplay endpoints such as `/api/state` and `/api/mine` settle state against an authoritative server timestamp and persist results, guaranteeing monotonic consistency even under concurrent background clocks. Rate limiting is per-player and reportative: the client learns exactly how many taps were accepted via the `accepted` field. The seasonal endpoints expose an immutable contract around season state and ranking, and the desant endpoint produces a verifiable, self-contained token for the secondary game that carries no trust boundary violation because every field must be validated independently. Compatibility relies on backward-compatible extension of optional fields (`megaHits`, `veinTaps`) rather than path-based versions.

## Appendices

### Protocol-Specific Client Guidelines

- **Sending Bearer tokens.** Attach `Authorization: Bearer <token>` on every `/api*` request except `/api/auth`. A header missing the exact `Bearer ` prefix is treated as empty and yields `401`.
- **Retry-after behavior on 429.** Respect the `allowed` field returned in the `429` response. Do not retry immediately with the full batch. Back off, cap retries, and resend at most `allowed` taps per request.
- **Batching taps client-side.** Aggregate taps up to the allowed maximum (`MAX_TAP_BATCH`) and flush after a short debounce (the end-to-end smoke test flushes accumulated taps approximately 1.5 s after the first tap). Batching reduces round-trips and avoids individual 429s.
- **Handling partial responses.** Treat `drops` as the definitive credit list. If `drops.length < accepted` or `drops.length < taps`, assume the remainder were dropped due to capacity or missed veins and reconcile against the returned `player` snapshot.
- **Refreshing state after background events.** On app foregrounding, request `GET /api/state` to let timers and daily counters advance, then resume gameplay.
- **Recovering from stale sessions.** On `401`, call `POST /api/auth` to obtain a fresh token and updated `serverTime`. Compare `player.id` against the stored identity to detect account migration anomalies.
- **Unknown endpoints.** Unknown URLs under `/api` render a default HTML 404 rather than a JSON envelope. Clients must not branch on a JSON `404`.
- **Reference assertions.** All behaviors described here are asserted in the server test suite: `apps/server/test/auth.test.ts`, `apps/server/test/mine.test.ts`, `apps/server/test/base.test.ts`, `apps/server/test/limiter.test.ts`, and `apps/server/test/season.test.ts`, plus the Playwright-driven smoke harness at `apps/server/test/e2e/smoke.mjs`.

### Endpoint Summary Matrix

| Method | URL | Auth | Success | Errors |
|---|---|---|---|---|
| `POST` | `/api/auth` | None | `200 { token, player, isNew, serverTime }` | `400 faction required`, `400 invalid faction`, `401 unauthorized`, `500 server error` |
| `GET` | `/api/state` | Bearer | `200 { player, serverTime }` | `401 unauthorized` |
| `POST` | `/api/mine` | Bearer | `200 { player, drops, accepted, serverTime }` | `400 bad taps`, `429 rate limit`, `401 unauthorized`, `413 payload too large`, `400 bad request` |
| `GET` | `/api/season` | None | `200 { season, ranking, nextChipWarAt, depositOpen, serverTime }` | `500 server error` |
| `GET` | `/api/desant` | Bearer | `200 { token, place, multiplier, final, secondGameUrl }` | `401 unauthorized`, `503 desant secret not configured`, `409 season not started` |

### Versioning Assumptions
- No `/api/vN` path segment is used; routing is flat under `/api/*`. Compatibility relies on backward-compatible extension of optional fields (`megaHits`, `veinTaps`) rather than path-based versions.
- The desant payload carries an explicit `v` field (currently `1`) so the consuming side can reject unknown schemas.
- Time is always interpreted as epoch milliseconds from `serverTime` in responses.

**Section sources**
- [app.ts:52-466](../../../apps/server/src/app.ts#L52-L466)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)
- [http-api-common-conventions.md:1-200](index.md#L1-L200)