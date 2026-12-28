---
title: "HTTP API Reference"
source: qoder-repowiki
slug: "http-api-reference"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# HTTP API Reference

<cite>
**Referenced Files in This Document**
- [app.ts](../../../apps/server/src/app.ts)
- [auth.ts](../../../apps/server/src/auth.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [state.ts](../../../shared/src/sim/state.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Authentication Endpoint](#authentication-endpoint)
6. [Bearer Authorization Middleware](#bearer-authorization-middleware)
7. [State Synchronization Endpoint](#state-synchronization-endpoint)
8. [Mining Endpoint](#mining-endpoint)
9. [Build and Upgrade Endpoints](#build-and-upgrade-endpoints)
10. [Processor and Smelting Endpoints](#processor-and-smelting-endpoints)
11. [Enhancer Management Endpoints](#enhancer-management-endpoints)
12. [Command Contract Endpoints](#command-contract-endpoints)
13. [Radar and Vein Endpoints](#radar-and-vein-endpoints)
14. [Teleport, Faction, Season, and Desant Endpoints](#teleport-faction-season-and-desant-endpoints)
15. [Shared Type Reference](#shared-type-reference)
16. [Error Handling Strategies](#error-handling-strategies)
17. [Request Limits and Security Considerations](#request-limits-and-security-considerations)
18. [Versioning Guidance](#versioning-guidance)
19. [Endpoint Summary Table](#endpoint-summary-table)

## Introduction

This document is a complete REST API reference for the endpoints registered by `createApp` in `apps/server/src/app.ts`. The server is an Express application that:

- Receives JSON requests under `/api`.
- Authenticates platform logins through `/api/auth`.
- Requires an `Authorization: Bearer <token>` header for authenticated routes.
- Loads, settles, updates, and persists `PlayerState` objects from shared simulation logic.
- Returns compact JSON errors without stack traces or HTML.

The goal is to help clients and maintainers understand exact request shapes, validation rules, authentication requirements, response schemas, status codes, curl examples, and failure behavior. Where applicable, this reference also references shared TypeScript types imported from `@novus/shared`, so that client contracts remain consistent with server-side expectations.

## Project Structure

The API surface lives primarily in `apps/server/src/app.ts`. Its responsibilities are supported by:

- `apps/server/src/auth.ts`: platform identity verification and session creation.
- `apps/server/src/config.ts`: server configuration constants such as token lifetime.
- `shared/src/types.ts`: type contract used by both server and client.
- `shared/src/sim/state.ts`: player state factory used when creating new accounts.

```mermaid
graph TB
    Client["Game Client"] --> App["Express Application<br/>apps/server/src/app.ts"]
    App --> AuthRoute["POST /api/auth<br/>apps/server/src/auth.ts"]
    App --> BearerMiddleware["Bearer Middleware<br/>apps/server/src/app.ts"]
    BearerMiddleware --> Repo["Load / Save<br/>player data"]
    BearerMiddleware --> ActionHandlers["Action Handlers<br/>mine / upgrade / radar / commands"]
    App --> OpenRoutes["Open Read Routes"]
    OpenRoutes --> Season["GET /api/season"]
    OpenRoutes --> Faction["GET /api/faction"]
    App --> ErrorHandler["Global Error Handler"]
```

**Diagram sources**
- [app.ts:1-22](../../../apps/server/src/app.ts#L1-L22)
- [app.ts:76-97](../../../apps/server/src/app.ts#L76-L97)
- [app.ts:385-411](../../../apps/server/src/app.ts#L385-L411)
- [app.ts:458-486](../../../apps/server/src/app.ts#L458-L486)

**Section sources**
- [app.ts:64-86](../../../apps/server/src/app.ts#L64-L86)
- [app.ts:458-486](../../../apps/server/src/app.ts#L458-L486)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [types.ts:1-30](../../../shared/src/types.ts#L1-L30)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

## Core Components

The central component is the `createApp` factory. It builds the Express instance, registers global middleware, and defines route handlers.

Key architectural points:

- All JSON requests are limited to 64 KB.
- `/api/auth` has no authorization requirement.
- `app.use('/api', ...)` performs bearer token validation for every path beginning with `/api`, except `/api/auth`.
- Every action handler follows one of two patterns:
  - `/api/mine` performs its own pre-settlement checks and settlement.
  - Other actions use the internal `act` helper, which loads state, settles it to the current time, applies the business function, advances pending drill progress, saves, and responds.
- Every response uses a short JSON object with `serverTime` on most success responses.

**Section sources**
- [app.ts:64-97](../../../apps/server/src/app.ts#L64-L97)
- [app.ts:99-122](../../../apps/server/src/app.ts#L99-L122)
- [app.ts:337-382](../../../apps/server/src/app.ts#L337-L382)

## Architecture Overview

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Express as "Express Router"
    participant Auth as "authenticate"
    participant Loader as "repo.load"
    participant Limiter as "TokenBucket.take"
    participant Settler as "settle/load/save"
    participant Shared as "@novus/shared sim"

    Client->>Express: POST /api/auth
    Express->>Auth: Authenticate payload
    Auth-->>Express: token, PlayerState, isNew
    Express-->>Client: 200 { token, player, isNew, serverTime }

    Client->>Express: GET /api/state
    Express->>Loader: Load player
    Express->>Settler: Settle to now
    Settler-->>Client: 200 { player, serverTime }

    Client->>Express: POST /api/mine
    Express->>Express: Validate taps, megaHits, veinTaps
    Express->>Settler: settle(load(state), now)
    Express->>Limiter: take(playerId, requested, now)
    Limiter-->>Express: allowed
    Express->>Shared: mine / megavein / rollTap
    Settler-->>Client: 200, 400, or 429
```

**Diagram sources**
- [app.ts:66-122](../../../apps/server/src/app.ts#L66-L122)
- [app.ts:124-336](../../../apps/server/src/app.ts#L124-L336)

## Authentication Endpoint

### POST /api/auth

This endpoint logs a client in and returns a session token. It is not protected by bearer authorization because it establishes the token.

#### Method and Path

- `POST /api/auth`

#### Request Headers

| Header | Required | Notes |
|---|---:|---|
| `Content-Type` | Yes | `application/json` |
| `Authorization` | No | Not consumed by this endpoint |

#### Request Body

| Field | Type | Required | Validation |
|---|---|---:|---|
| `platform` | `'tg' \| 'vk' \| 'dev'` | Yes | Identifies the login provider |
| `initData` | `string` | Conditionally required for Telegram | Used for `platform: 'tg'` |
| `vkParams` | `string` | Conditionally required for VK | Used for `platform: 'vk'` |
| `devUid` | `string` | Conditionally required for development | Used for `platform: 'dev'` |
| `name` | `string` | Optional | Defaulted by server if absent on development login |
| `faction` | `'crystal' \| 'vortex' \| 'shadow'` | Yes for first-time players | Must be a known faction |

Platform-specific rules:

- `platform: 'tg'`: the server verifies Telegram's HMAC signature, checks `auth_date`, and extracts the user identity.
- `platform: 'vk'`: the server verifies VK's base64url HMAC signature and checks the timestamp.
- `platform: 'dev'`: requires `config.allowDevAuth` and a non-empty `devUid`. Optionally accepts `name`.

First-time player rules:

- If the platform identity has no existing account, the server creates a player.
- A valid `faction` is then mandatory.
- Missing or invalid faction throws a server error rather than accepting the account.

#### Success Response: `200 OK`

| Field | Type | Description |
|---|---|---|
| `token` | `string` | Hexadecimal bearer token valid for roughly 30 days |
| `player` | `PlayerState` | Full settled player state |
| `isNew` | `boolean` | True if a new account was created |
| `serverTime` | `number` | Server time passed to authentication |

#### Failure Responses

| Status | Body | Trigger |
|---:|---|---|
| `400` | `{ error: 'faction required' }` | First-time login without `faction` |
| `400` | `{ error: 'invalid faction' }` | `faction` not in the known faction list |
| `401` | `{ error: 'unauthorized' }` | Invalid Telegram/VK signature, expired parameters, missing identifiers, or disabled dev authentication |
| `500` | `{ error: 'server error' }` | Unexpected error during authentication |

#### Curl Example

```bash
curl --include \
  --request POST \
  --header "Content-Type: application/json" \
  --data '{"platform":"dev","devUid":"user-1","name":"Player","faction":"crystal"}' \
  "https://server.example.com/api/auth"
```

**Section sources**
- [app.ts:66-85](../../../apps/server/src/app.ts#L66-L85)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [config.ts:17-24](../../../apps/server/src/config.ts#L17-L24)

## Bearer Authorization Middleware

### Protected Authorization Rule

All paths under `/api` are guarded by a middleware except `/api/auth`.

#### Behavior

1. Read the `Authorization` header.
2. Strip the `Bearer ` prefix.
3. Look up `playerIdByToken` using the extracted token and the current time.
4. If the token is empty, unknown, or expired, respond immediately with `401 unauthorized`.
5. Attach `playerId` and `token` to the request before calling the next handler.
6. Otherwise continue to the matching route handler.

The token TTL comes from `SESSION_TTL_MS`, approximately 30 days.

```mermaid
flowchart TD
    Start["Incoming /api request"] --> ReadHeader["Read Authorization header"]
    ReadHeader --> Parse{"Starts with 'Bearer '"}
    Parse -->|Yes| Extract["Extract token after index 7"]
    Parse -->|No| Empty["Use empty token"]
    Extract --> Lookup["playerIdByToken(token, now)"]
    Empty --> Lookup
    Lookup --> Valid{"Known and active?"}
    Valid -->|No| Unauthorized["401 { error: 'unauthorized' }"]
    Valid -->|Yes| Attach["Attach playerId and token"]
    Attach --> Next["Run target handler"]
```

**Diagram sources**
- [app.ts:87-96](../../../apps/server/src/app.ts#L87-L96)

#### Common Error Case

| Situation | Result |
|---|---|
| Missing `Authorization` header | `401 { error: 'unauthorized' }` |
| Wrong prefix, for example `Basic ...` | `401 { error: 'unauthorized' }` |
| Unknown token | `401 { error: 'unauthorized' }` |
| Expired token | `401 { error: 'unauthorized' }` |
| Route does not exist under `/api` | Handled by Express default routing, not the bearer middleware |

Clients must send:

```text
Authorization: Bearer <hex-token-from-/api/auth>
```

**Section sources**
- [app.ts:87-96](../../../apps/server/src/app.ts#L87-L96)
- [config.ts:21-24](../../../apps/server/src/config.ts#L21-L24)

## State Synchronization Endpoint

### GET /api/state

This endpoint provides the authoritative settled player state. Settlement applies timers, energy regeneration, auto-tap/auto-scan scheduling, daily counters, and pending events up to the current server time.

#### Method and Path

- `GET /api/state`

#### Request Headers

| Header | Required | Notes |
|---|---:|---|
| `Authorization` | Yes | `Authorization: Bearer <token>` |

#### Response: `200 OK`

| Field | Type | Description |
|---|---|---|
| `player` | `PlayerState` | Settled player state, saved back to storage |
| `serverTime` | `number` | Server time used for settlement |

#### Side Effects

The endpoint always settles the loaded state to the current moment and writes the result back to persistence. This prevents long-lived inactive sessions from returning stale states.

#### Curl Example

```bash
curl --include \
  --request GET \
  --header "Authorization: Bearer <token>" \
  "https://server.example.com/api/state"
```

**Section sources**
- [app.ts:98-104](../../../apps/server/src/app.ts#L98-L104)
- [types.ts:108-134](../../../shared/src/types.ts#L108-L134)

## Mining Endpoint

### POST /api/mine

This endpoint consumes tapping attempts, resolves veins, mega-vein effects, ore drops, rate limiting, and storage capacity. It is the most complex write endpoint in the API.

#### Method and Path

- `POST /api/mine`

#### Request Headers

| Header | Required | Notes |
|---|---:|---|
| `Content-Type` | Yes | `application/json` |
| `Authorization` | Yes | `Authorization: Bearer <token>` |

#### Request Body

| Field | Type | Required | Validation |
|---|---|---:|---|
| `taps` | `integer` | Yes | Integer greater than `0` and less than or equal to `MAX_TAP_BATCH` |
| `megaHits` | `integer` | Optional | Non-negative integer less than or equal to `taps` |
| `veinTaps` | Array | Optional | Each item has `spot` (non-negative integer within `VEIN_SPOTS`) and `count` (positive integer) |

Validation rules:

- `taps` rejects strings, booleans, floats, zero, negative values, and values larger than the batch limit.
- If `megaHits` is present, it must be a finite integer within `[0, taps]`.
- If `veinTaps` is present, it must be an array whose length does not exceed `taps`.
- Every `veinTaps` entry must have:
  - `spot`: integer within the configured vein spot range.
  - `count`: positive integer.
- The total claim must satisfy: `sum(veinTaps[].count) + megaHits === taps`.
- Malformed input returns `400 { error: 'bad taps' }`.

Settlement and preconditions:

1. Load and settle the player state.
2. Reserve tokens through `limiter.take(playerId, taps, now)`.
3. Stop tapping if `storageUsed(state) >= storageCapacity(state)`.
4. Mega-vein hits occur only while mega-vein is active.
5. Vein claims resolve into actual vein consumption or any-vein fallback.
6. Missed veins reduce mega-vein HP.
7. Real taps update daily tap and mined counters.
8. Pending drill synchronization runs after real taps.
9. Mega-vein chance is evaluated once per attempted manual tap.
10. Final state is saved.

#### Success Response: `200 OK`

| Field | Type | Description |
|---|---|---|
| `player` | `PlayerState` | Updated state after mining |
| `drops` | `TapDrop[]` | Ore drops actually granted by performed taps |
| `accepted` | `number` | Number of taps accepted and processed |
| `serverTime` | `number` | Server time used during settlement |

When storage is full or rate limits apply, some or all taps may be skipped. Only real drops are returned.

#### Pre-Settlement Limit Response: `429 Too Many Requests`

| Field | Type | Description |
|---|---:|---|
| `error` | `'rate limit'` | Fixed error code |
| `allowed` | `number` | Maximum taps available at current token-bucket level |

This occurs when `limiter.take` cannot fulfill the requested batch size. The client should not mutate state further but may save the returned `allowed` value for retry decisions.

#### Malformed-Body Response: `400 Bad Request`

| Status | Body | Trigger |
|---:|---|---|
| `400` | `{ error: 'bad taps' }` | Any rejected `taps`, `megaHits`, or `veinTaps` value |

#### Curl Example: Batch Tap With Vein Claims

```bash
curl --include \
  --request POST \
  --header "Content-Type: application/json" \
  --header "Authorization: Bearer <token>" \
  --data '{
    "taps": 10,
    "megaHits": 1,
    "veinTaps": [{"spot": 0, "count": 9}]
  }' \
  "https://server.example.com/api/mine"
```

#### Curl Example: Rate-Limited Retry Advice

```bash
curl --include \
  --request POST \
  --header "Content-Type: application/json" \
  --header "Authorization: Bearer <token>" \
  --data '{"taps": 5}' \
  "https://server.example.com/api/mine"
```

Expected failure shape when rate-limited:

```json
{
  "error": "rate limit",
  "allowed": 2
}
```

The client should reduce its tap count to `allowed` or wait until the rate bucket refills.

**Section sources**
- [app.ts:106-336](../../../apps/server/src/app.ts#L106-L336)
- [types.ts:71-78](../../../shared/src/types.ts#L71-L78)

## Build and Upgrade Endpoints

### POST /api/upgrade

Start construction of a structure.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/upgrade` |
| Body | `{ structure: StructureId }` |
| Required Fields | `structure` |
| Valid Values | `'storage' \| 'reactor' \| 'comm' \| 'teleport'` |
| Invalid Body | `400 { error: 'invalid action' }` |
| Success | `200 { player, buildReadyAt?, serverTime }` |

### POST /api/processor/upgrade

Start construction of a processor branch.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/processor/upgrade` |
| Body | `{ branch: ProcessorBranch }` |
| Required Fields | `branch` |
| Valid Values | `'auto' \| 'smelt'` |
| Invalid Branch | `400 { error: 'invalid action' }` |
| Success | `200 { player, buildReadyAt?, serverTime }` |

Both endpoints share the same error strategy: malformed structures produce an `invalid action` error instead of silently succeeding.

**Section sources**
- [app.ts:339-351](../../../apps/server/src/app.ts#L339-L351)
- [types.ts:8-9](../../../shared/src/types.ts#L8-L9)

## Processor and Smelting Endpoints

### POST /api/processor/auto

Toggle automatic ore processing or change the current processor policy.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/processor/auto` |
| Body | `{ mode: 'auto' }` or `{ level: OreLevel, color: OreColor }` |
| Effect | Resets `autoProcessAt` to now |
| Invalid Level/Color | `400 { error: 'invalid action' }` |
| Success | `200 { player, autoProcess, autoProcessAt, serverTime }` |

### POST /api/smelt

Manually smelt ore batches.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/smelt` |
| Body | `{ level: OreLevel, color: OreColor, times?: number }` |
| Defaults | `times = 1` |
| Clamping | `times` is clamped to a maximum of `100` |
| Invalid Level/Color | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

The `process` route itself requires enough stock to satisfy `PROCESS_BATCH`; otherwise it treats the request as having nothing to process.

```mermaid
flowchart TD
    Request["POST /api/process"] --> CheckStock{"Enough stock for PROCESS_BATCH?"}
    CheckStock -->|No| Nothing["Return state unchanged via invalid-action style handler"]
    CheckStock -->|Yes| Process["processOre(state, level, color, rng, newId)"]
    Process --> Data["Return wrapped { state, data: { enhancer } }"]
    Data --> Save["save(tracked)"]
    Save --> Respond["200 { player, enhancer, serverTime }"]
```

**Diagram sources**
- [app.ts:422-432](../../../apps/server/src/app.ts#L422-L432)

**Section sources**
- [app.ts:362-382](../../../apps/server/src/app.ts#L362-L382)
- [app.ts:422-432](../../../apps/server/src/app.ts#L422-L432)

## Enhancer Management Endpoints

### POST /api/equip

Assign an enhancer to an integer slot.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/equip` |
| Body | `{ id: string, slot: number }` |
| Slot Validation | Must be an integer |
| Missing Slot | `400 { error: 'invalid action' }` |
| Invalid Slot or Enhancer | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

### POST /api/merge

Combine two enhancers.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/merge` |
| Body | `{ a: string, b: string }` |
| Invalid IDs | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

### POST /api/unequip

Remove an equipped enhancer by its identifier.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/unequip` |
| Body | `{ id: string }` |
| Invalid ID | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

**Section sources**
- [app.ts:433-440](../../../apps/server/src/app.ts#L433-L440)

## Command Contract Endpoints

### GET /api/commands

Return the command queue and available slots.

| Property | Value |
|---|---|
| Method | `GET` |
| Path | `/api/commands` |
| Success | `200 { player, commands, slots, serverTime }` |

### POST /api/commands/accept

Accept a command by identifier.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/commands/accept` |
| Body | `{ id: string }` |
| Invalid ID | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

### POST /api/commands/claim

Claim an accepted command.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/commands/claim` |
| Body | `{ id: string }` |
| Invalid ID | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

### POST /api/daily/claim

Claim a daily contract.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/daily/claim` |
| Body | `{ kind: DailyContractKind }` |
| Valid Kinds | `'mine' \| 'process' \| 'deposit'` |
| Invalid Kind | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

**Section sources**
- [app.ts:398-420](../../../apps/server/src/app.ts#L398-L420)
- [types.ts:26-38](../../../shared/src/types.ts#L26-L38)

## Radar and Vein Endpoints

### POST /api/radar

Perform an explicit radar scan. Auto-scanning is temporarily disabled for this call to avoid duplicate scanning caused by the middleware order.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/radar` |
| Errors | `400` with reason |
| Error Reasons | `'not enough energy'`, `'max veins'`, `'no free spot'` |
| Success | `200 { player, serverTime }` |

The server explicitly settles the state with `{ autoScan: false }`, evaluates whether scanning is blocked, saves the settled state when blocked, and otherwise scans, syncs pending drill progress, and saves.

### POST /api/radar/upgrade

Upgrade radar level.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/radar/upgrade` |
| Body | none |
| Invalid Precondition | `400 { error: 'invalid action' }` |
| Success | `200 { player, serverTime }` |

**Section sources**
- [app.ts:442-472](../../../apps/server/src/app.ts#L442-L472)

## Teleport, Faction, Season, and Desant Endpoints

### POST /api/teleport/send

Deposit ore into the faction pot during the deposit window.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/teleport/send` |
| Body | `{ amount: number }` |
| Closed Window | `403 { error: 'deposit window closed' }` |
| Invalid Amount | `400 { error: 'invalid action' }` |
| Success | `200 { player, sent: number, serverTime }` |

Deposits use a database transaction updating both the faction pot and the player state. Afterward, it broadcasts a `faction` event containing updated faction information and includes pending drill synchronization.

### POST /api/teleport/receive-drill

Receive a drilled item transferred by teleportation.

| Property | Value |
|---|---|
| Method | `POST` |
| Path | `/api/teleport/receive-drill` |
| Body | none |
| Success | `200 { player, serverTime }` |

### GET /api/faction

Return faction standings without player authentication.

| Property | Value |
|---|---|
| Method | `GET` |
| Path | `/api/faction` |
| Success | `200 { factions: Faction[], ranking: Ranking[], ... }` |

### GET /api/season

Return season metadata and readiness signals.

| Property | Value |
|---|---|
| Method | `GET` |
| Path | `/api/season` |
| Success | `200 { season, ranking, nextChipWarAt, depositOpen, serverTime }` |

The season exposes only `state`, `startedAt`, and `endedAt`; its internal anchor field is not returned.

### GET /api/desant

Return end-of-season bridge data needed by the secondary game.

| Property | Value |
|---|---|
| Method | `GET` |
| Path | `/api/desant` |
| Auth | Bearer token still consumed because this route is mounted under `/api` |
| Unconfigured Secret | `503 { error: 'desant secret not configured' }` |
| Season Not Started | `409 { error: 'season not started', nextChipWarAt }` |
| Success | `200 { token, place, multiplier, final, secondGameUrl }` |

**Section sources**
- [app.ts:353-370](../../../apps/server/src/app.ts#L353-L370)
- [app.ts:474-486](../../../apps/server/src/app.ts#L474-L486)

## Shared Type Reference

The following shared types define the contract between client and server. They are imported from `@novus/shared` and referenced directly by request and response bodies.

### Basic Enumerations

| Type | Values | Usage |
|---|---|---|
| `BaseColor` | `'red' \| 'blue' \| 'green' \| 'black'` | Base ore colors |
| `OreColor` | `BaseColor` plus `'rare'` | Ore including rare variants |
| `OreLevel` | `1` through `5` | Ore rarity tier |
| `StructureId` | `'storage' \| 'reactor' \| 'comm' \| 'teleport'` | Structures eligible for `POST /api/upgrade` |
| `ProcessorBranch` | `'auto' \| 'smelt'` | Processor upgrades under `/api/processor/upgrade` |
| `BuildTarget` | `StructureId` or `` `processor-${ProcessorBranch}` `` | Internal build targets |
| `AutoProcessChoice` | `{ level, color }` or `{ mode: 'auto' }` | Automatic processing policy |
| `DailyContractKind` | `'mine' \| 'process' \| 'deposit'` | Accepted by `POST /api/daily/claim` |
| `FactionId` | `'crystal' \| 'vortex' \| 'shadow'` | Player faction |
| `CommandKind` | `'mine' \| 'mineRare' \| 'process' \| 'deposit'` | Command categories |

### Data Shapes

| Type | Key Fields | Purpose |
|---|---|---|
| `TapDrop` | `level`, `color`, `amount` | Drop returned by `/api/mine` |
| `Vein` | `spot`, `tapsLeft`, `maxTaps`, optional `big`, optional `color` | Known vein location and remaining taps |
| `MegaVein` | `id`, `spot`, spawn/expiry fields, `tapsLeft`, `hp`, `maxHp` | Guaranteed temporary vein |
| `Enhancer` | `id`, `type`, `level`, `slot` | Equippable enhancer |
| `Command` | `id`, `kind`, `progress`, `target`, `expiresAt`, `accepted` | Acceptable and claimable orders |
| `DailyState` | `day`, `taps`, `mined`, `processed`, `deposited`, `contracts`, `streak` | Per-day counters |
| `PlayerState` | See summary below | Primary entity persisted across endpoints |

`PlayerState` includes identifiers, ore records, energy timers, structures, processor branches, build timers, automatic features, daily state, enhancers, commands, contribution totals, weapons, and current veins.

**Section sources**
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)

## Error Handling Strategies

The server intentionally avoids leaking internal details.

### Malformed JSON Body

If Express JSON parsing fails, the global error handler recognizes `entity.parse.failed` and returns:

```json
{
  "error": "bad request"
}
```

with status `400`. This applies before authorization middleware unless parsing happens earlier in the pipeline.

### Oversized Body

If a body exceeds the 64 KB limit, Express reports `entity.too.large`. The server responds:

```json
{
  "error": "payload too large"
}
```

with status `413`.

### Business Logic Rejection

Business-level failures return `400 { error: 'invalid action' }` when a handler returns `null` from the `apply` callback. Examples include:

- Invalid `structure` on `/api/upgrade`.
- Invalid `branch` on `/api/processor/upgrade`.
- Unsupported `kind` on `/api/daily/claim`.
- Invalid ore level or color.
- Missing or invalid command ID.
- Missing or invalid enhancer slot.

### Token Problems

Bearer middleware responds with:

```json
{
  "error": "unauthorized"
}
```

and status `401` when no usable token is available.

### Global Fallback

Unhandled exceptions become:

```json
{
  "error": "server error"
}
```

with status `500`. Stack traces and HTML are not included.

```mermaid
flowchart TD
    Parse["JSON parse"] --> ParseOk{"Parsed?"}
    ParseOk -->|No| BadRequest["400 bad request"]
    ParseOk -->|Yes| Size{"Within 64 KB?"}
    Size -->|No| TooLarge["413 payload too large"]
    Size -->|Yes| Auth{"Authorized?"}
    Auth -->|No| Unauthorized["401 unauthorized"]
    Auth -->|Yes| Business{"Business Valid?"}
    Business -->|No| InvalidAction["400 invalid action"]
    Business -->|Yes| Success["200 successful response"]
    Business -.|"Unexpected exception"| ServerError["500 server error"]
```

**Diagram sources**
- [app.ts:458-486](../../../apps/server/src/app.ts#L458-L486)
- [app.ts:66-85](../../../apps/server/src/app.ts#L66-L85)
- [app.ts:337-351](../../../apps/server/src/app.ts#L337-L351)

**Section sources**
- [app.ts:66-85](../../../apps/server/src/app.ts#L66-L85)
- [app.ts:337-351](../../../apps/server/src/app.ts#L337-L351)
- [app.ts:458-486](../../../apps/server/src/app.ts#L458-L486)

## Request Limits and Security Considerations

| Concern | Current Implementation | Guidance |
|---|---|---|
| JSON body size | `express.json({ limit: '64kb' })` | Keep payloads small; split large operations where feasible |
| Authorization | `Authorization: Bearer <token>` under `/api` | Store the token after `/api/auth` and refresh when receiving `401` |
| Token lifetime | `SESSION_TTL_MS` ≈ 30 days | Treat expiration as normal lifecycle, not a fatal error |
| Platform login age | `AUTH_MAX_AGE_MS` ≈ 24 hours | Resend a fresh platform sign-in flow when signatures expire |
| Malformed input | Strict numeric and enum checks | Do not rely on implicit coercion; validate integers and ranges |
| Duplicate state mutation | Always settle before write | Clients should retry only after reading latest `serverTime` and state |
| Deposit transactions | Faction pot and player state updated atomically | Do not retry deposit twice; follow the server's acknowledgment |
| Rate limiting | `TokenBucket` per player | Respect `429` and `allowed`; implement exponential backoff |
| Error visibility | Short JSON messages only | Log server-side request context separately |

For `POST /api/mine`, always treat `429` as “wait and retry fewer taps.” A practical retry pattern is:

1. Use `allowed` as the new attempt size.
2. If `allowed` is zero, apply exponential backoff.
3. On each retry, re-read `/api/state` or rely on cached state updated by other responses.
4. Avoid submitting `taps > MAX_TAP_BATCH` again.

**Section sources**
- [app.ts:64-65](../../../apps/server/src/app.ts#L64-L65)
- [app.ts:106-122](../../../apps/server/src/app.ts#L106-L122)
- [app.ts:458-486](../../../apps/server/src/app.ts#L458-L486)
- [config.ts:17-24](../../../apps/server/src/config.ts#L17-L24)

## Versioning Guidance

The current API surface is unversioned at the URL level. All public endpoints are prefixed with `/api`. To evolve safely:

- Introduce a URL version prefix before changing response shapes or removing fields, for example `/api/v1`.
- Keep old routes functional while clients migrate, using deprecation headers where appropriate.
- Treat `PlayerState` as an evolving object; add nullable or backward-compatible fields rather than renaming.
- Guard unknown fields: reject clearly unsafe mutations, but tolerate extra unknown fields for read-only responses during migration.
- Record breaking changes separately, since both `/api/state` and `/api/mine` publish substantial `PlayerState` fragments.

**Section sources**
- [app.ts:64-86](../../../apps/server/src/app.ts#L64-L86)
- [app.ts:98-104](../../../apps/server/src/app.ts#L98-L104)

## Endpoint Summary Table

| Method | Path | Auth | Primary Input | Success Codes | Failure Codes |
|---|---|---:|---|---:|---:|
| `POST` | `/api/auth` | None | `platform`, `initData?`, `vkParams?`, `devUid?`, `name?`, `faction?` | `200` | `400`, `401`, `500` |
| `GET` | `/api/state` | Bearer | none | `200` | `401` |
| `POST` | `/api/mine` | Bearer | `taps`, `megaHits?`, `veinTaps?` | `200` | `400`, `429` |
| `POST` | `/api/upgrade` | Bearer | `{ structure }` | `200` | `400` |
| `POST` | `/api/processor/upgrade` | Bearer | `{ branch }` | `200` | `400` |
| `POST` | `/api/processor/auto` | Bearer | `{ mode }` or `{ level, color }` | `200` | `400` |
| `POST` | `/api/smelt` | Bearer | `{ level, color, times? }` | `200` | `400` |
| `POST` | `/api/daily/claim` | Bearer | `{ kind }` | `200` | `400` |
| `POST` | `/api/process` | Bearer | `{ level, color }` | `200` | `400` |
| `POST` | `/api/merge` | Bearer | `{ a, b }` | `200` | `400` |
| `POST` | `/api/equip` | Bearer | `{ id, slot }` | `200` | `400` |
| `POST` | `/api/unequip` | Bearer | `{ id }` | `200` | `400` |
| `POST` | `/api/radar` | Bearer | none | `200` | `400` |
| `POST` | `/api/radar/upgrade` | Bearer | none | `200` | `400` |
| `POST` | `/api/autotap` | Bearer | `{ on: boolean }` | `200` | `400` |
| `POST` | `/api/autoscan` | Bearer | `{ on: boolean }` | `200` | `400` |
| `GET` | `/api/commands` | Bearer | none | `200` | `401` |
| `POST` | `/api/commands/accept` | Bearer | `{ id }` | `200` | `400` |
| `POST` | `/api/commands/claim` | Bearer | `{ id }` | `200` | `400` |
| `POST` | `/api/buy-weapon` | Bearer | `{ weaponId }` | `200` | `400` |
| `POST` | `/api/teleport/send` | Bearer | `{ amount }` | `200` | `400`, `403` |
| `POST` | `/api/teleport/receive-drill` | Bearer | none | `200` | `400` |
| `GET` | `/api/faction` | None | none | `200` | — |
| `GET` | `/api/season` | None | none | `200` | — |
| `GET` | `/api/desant` | Bearer | none | `200` | `409`, `503` |

**Section sources**
- [app.ts:64-486](../../../apps/server/src/app.ts#L64-L486)