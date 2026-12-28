---
title: "Authentication Endpoints"
source: qoder-repowiki
slug: "api-auth"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "api-reference"
---
# Authentication Endpoints

<cite>
**Referenced Files in This Document**
- [auth.ts](../../../apps/server/src/auth.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [repo.ts](../../../apps/server/src/repo.ts)
- [types.ts](../../../shared/src/types.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [api.ts](../../../apps/client/src/api.ts)
- [main.ts](../../../apps/client/src/main.ts)
- [platform.ts](../../../apps/client/src/platform.ts)
- [auth.test.ts](../../../apps/server/test/auth.test.ts)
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
This document describes Novus‑9's authentication surface, centered on the `POST /api/auth` endpoint. It explains how a platform identity (Telegram or VK) plus a chosen faction is converted into a short-lived session token and a player state snapshot, along with an `isNew` flag telling the client whether a fresh record was created. The document covers every field of `AuthPayload`, the full success response shape, both verification flows (`verifyTelegram` and `verifyVk`), error responses with exact status codes and bodies, TTL policy, security considerations, and practical curl examples. For reference assertions, see `apps/server/test/auth.test.ts`.

## Project Structure
The authentication logic spans a few focused modules:

- Server entry and routing live in `app.ts`, which mounts the JSON body parser and the `POST /api/auth` handler.
- Core authentication and signature verification live in `auth.ts`.
- Session storage helpers are in `repo.ts`.
- Server configuration (including secrets and the 24-hour session age gate) is in `config.ts`.
- Faction lookup/validation helpers are in `factions.ts`.
- The client API wrapper and its global token holder are in `api.ts`; client boot/entrance flow is in `main.ts`, with platform detection in `platform.ts`.
- Shared types (e.g., `FactionId`, `PlayerState`) are in `shared/src/types.ts`.

```mermaid
graph TB
    Client["Client App<br/>apps/client/src/main.ts"] --> APIWrapper["API Wrapper<br/>apps/client/src/api.ts"]
    APIWrapper --> Server["Express App<br/>apps/server/src/app.ts"]
    Server --> Auth["Auth Module<br/>apps/server/src/auth.ts"]
    Auth --> Repo["Repo Helpers<br/>apps/server/src/repo.ts"]
    Auth --> Config["Server Config<br/>apps/server/src/config.ts"]
    Repo --> DB[("Database")]
```

**Diagram sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)

## Core Components
- **Request:** `POST /api/auth` accepts a JSON body described below. No `Authorization` header is required or accepted at this endpoint; authorization applies only to later endpoints guarded by the Bearer middleware.
- **Response:** `{ token: string, player: PlayerState, isNew: boolean }` — a short-lived session token, the current player state, and a flag indicating whether the player was just created.
- **Error responses:** A generic `{ error: string }` body is returned with either HTTP 400 (new-player faction errors) or HTTP 401 (unauthorized / unknown platform).

Key implementation facts:
- The route handler lives in `app.ts`. It parses `req.body` as an `AuthPayload`, calls `authenticate()`, and catches thrown errors to emit `400` vs `401` status codes based on the message text.
- Signature verification is implemented in `verifyTelegram()` and `verifyVk()` in `auth.ts`. A plaintext `devUid` passthrough is used only when `allowDevAuth` is enabled.
- On success, a fresh random token is created and persisted as a session row pointing at the player record; the player is then loaded back via `load(db, playerId)` from `repo.ts`.
- The Bearer middleware in `app.ts` performs the later lookup via `playerIdByToken(db, token, ctx.now())`.

**Section sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)
- [repo.ts:105-200](../../../apps/server/src/repo.ts#L105-L200)

## Architecture Overview
The full auth flow is a two-phase process:

1. **Phase 1 — `POST /api/auth`:** The client sends platform credentials. The server verifies them (HMAC for `tg`/`vk`, plaintext for `dev` if allowed), resolves or creates the player, records a 30-day session, and returns the token plus the initial player state.
2. **Phase 2 — subsequent `/api/*` calls:** The client attaches the returned token in the `Authorization: Bearer <token>` header. The server's middleware resolves the token back to a player id, rejects the request with `401 { "error":"unauthorized" }` if the token is missing/invalid/expired, and otherwise proceeds.

```mermaid
sequenceDiagram
    participant C as "Client"
    participant A as "/api/auth handler"
    participant V as "verifiers"
    participant R as "repo"
    participant D as "Database"

    C->>A: POST /api/auth {platform, initData/vkParams/devUid, name?, faction?}
    A->>V: verifyTelegram() / verifyVk() / dev passthrough
    V-->>A: Identity | null
    alt identity resolved
        A->>R: findPlayerId(platform, identity.id)
        R->>D: SELECT ...
        D-->>R: playerId | null
        opt new player
            A->>R: createPlayer(..., faction)
            R->>D: INSERT players ...
            A->>R: randomBytes -> createSession(token, playerId)
            R->>D: INSERT sessions ...
        end
        A->>R: load(playerId)
        R->>D: SELECT players ...
        D-->>R: PlayerState
        A-->>C: {token, player, isNew}
    else no identity
        A-->>C: 401 {error:"unauthorized"}
    end

    Note over C,A: For every later /api/* call, client sends Authorization: Bearer <token>.
```

**Diagram sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)

## Detailed Component Analysis

### Request Body Schema (`POST /api/auth`)
| Field | Type | Required | Description |
|---|---|---|---|
| `platform` | `'tg' \| 'vk' \| 'dev'` | Yes | Identifies the platform that supplied the credential payload. |
| `initData` | `string` | Conditional | Present for `platform: 'tg'`. Contains the Telegram WebApp initialization string carrying the signed fields including `hash`. |
| `vkParams` | `string` | Conditional | Present for `platform: 'vk'`. A URL-encoded query string whose parameters must begin with `vk_` and include a `sign` produced by VK. |
| `devUid` | `string` | Conditional | Present for `platform: 'dev'` only; used verbatim as the platform identity. Requires `config.allowDevAuth`. |
| `name` | `string` | Optional | Display name supplied by the client (for `dev`). Overridden for `tg`/`vk` from the platform identity. |
| `faction` | `'crystal' \| 'vortex' \| 'shadow'` | Conditional | Only mandatory when creating a new player; rejected when the value is not one of the three factions. |

Note that the shared type `FactionId` limits valid values to exactly `crystal`, `vortex`, and `shadow`.

**Section sources**
- [auth.ts:10-18](../../../apps/server/src/auth.ts#L10-L18)
- [types.ts:6-6](../../../shared/src/types.ts#L6-L6)

### Response Schema
| Field | Type | Description |
|---|---|---|
| `token` | `string` | Hex-encoded random session token. Valid for 30 days per the `SESSION_TTL_MS` constant (30 × 24 × 3600 × 1000 ms). Store this value and attach it via `Authorization: Bearer <token>` for all later requests. |
| `player` | `PlayerState` | Full player state object returned by `load(db, playerId)` from `repo.ts` (`id`, `name`, `faction`, economy fields, structures, enhancers, commands, weapons, megaVein). See `shared/src/types.ts`. |
| `isNew` | `boolean` | `true` when a brand-new player record was created during this call; `false` when the existing player was found by platform + uid. |
| `serverTime` | `number` | The server timestamp passed into the handler, forwarded to let clients round-trip time checks. |

**Section sources**
- [app.ts:63-71](../../../apps/server/src/app.ts#L63-L71)
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)
- [repo.ts:105-200](../../../apps/server/src/repo.ts#L105-L200)
- [config.ts:18-24](../../../apps/server/src/config.ts#L18-L24)

### Error Codes
| Status | Condition | Response Body |
|---|---|---|
| `400` | New player but `faction` omitted | `{ "error": "faction required" }` |
| `400` | New player with invalid `faction` | `{ "error": "invalid faction" }` |
| `401` | Invalid/old platform signature (Telegram/VK), missing platform secret, unknown `platform`, malformed `user` JSON falling through to `null`, or `platform: 'dev'` without `allowDevAuth` | `{ "error": "unauthorized" }` |
| `500` | Any unexpected error escaping the `try` block | `{ "error": "server error" }` |

Status selection is driven by comparing the caught error message: only `faction required` and `invalid faction` become `400`; anything else becomes `401` after logging via `console.error('auth failed:', error)` and finally returning `500` for any other path.

**Section sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)
- [auth.ts:58-104](../../../apps/server/src/auth.ts#L58-L104)

### HMAC Verification Logic

#### Telegram (`platform: 'tg'`)
- The body field `initData` is parsed as a URL query string via `URLSearchParams`.
- The `hash` parameter is removed first, remaining entries are sorted lexicographically by key using `localeCompare`, serialized as `key=value\n...`, and then cryptographically verified.
- The HMAC key material is derived by `createHmac('sha256', 'WebAppData').update(botToken).digest()`, and a second HMAC over the sorted data uses that digest as the key. The resulting hex digest is compared against the sent `hash` using `safeEqual`.
- `auth_date` must be finite and within `AUTH_MAX_AGE_MS` (24 hours = 24 × 3600 × 1000 ms) of the current time; older links are rejected to prevent replay of captured URLs.
- `user` must be parseable JSON carrying a numeric or string `id`. If present, `first_name` and `last_name` are joined into a display name; otherwise the name falls back to `Игрок <id>`. A non-parseable user JSON causes the function to return `null` and propagate to the unauthorized path.

#### VK (`platform: 'vk'`)
- Parameters starting with `vk_` (excluding `sign`) are filtered, sorted by key, encoded as `key=encodeURIComponent(value)&...`, and signed with `createHmac('sha256', secret)` to produce a base64url digest compared constantly against `sign`.
- `vk_ts` must be finite and within `AUTH_MAX_AGE_MS`.
- `vk_first_name` / `vk_last_name` form the display name when present; otherwise the name falls back to `Игрок <id>`.

#### Development (`platform: 'dev'`)
- If `config.allowDevAuth` is enabled (default except in production, unless explicitly overridden by `ALLOW_DEV_AUTH=1`), `devUid` is treated as the platform identity and `name` is taken from the request (falling back to `Старатель`). Otherwise the request is rejected as unauthorized.

Verification returns an `Identity { id, name }`. Failure yields `null` in both Telegram and VK verifiers.

```mermaid
flowchart TD
    Start(["authenticate(payload)"]) --> Pick{"payload.platform?"}
    Pick -->|'tg'| TG["verifyTelegram(initData, tgBotToken, now)"]
    Pick -->|'vk'| VK["verifyVk(URLSearchParams(vkParams), vkAppSecret, now)"]
    Pick -->|'dev'| DEV{"config.allowDevAuth && devUid?"}
    DEV -->|no| Unauthorized["throw Error('unauthorized')"]
    DEV -->|yes| UseDev["identity = {id: devUid, name: name.trim()}"]
    TG --> IdRes{"Identity | null"}
    VK --> IdRes
    UseDev --> IdRes
    IdRes -->|null| Unauthorized
    IdRes -->|Identity| FindPlayer["findPlayerId(db, platform, identity.id)"]
    FindPlayer -->|not found| CheckFaction{"faction present?"}
    CheckFaction -->|no| Throw400["throw Error('faction required')"]
    CheckFaction -->|yes| ValidFaction{"FACTIONS.includes(faction)?"}
    ValidFaction -->|no| Throw400b["throw Error('invalid faction')"]
    ValidFaction -->|yes| CreateNew["newId(), createPlayer(...), isNew = true"]
    FindPlayer -->|found| SkipCreate["skip create; isNew stays false"]
    CreateNew --> Token["randomBytes(32) -> createSession(token, playerId)"]
    SkipCreate --> Token
    Token --> LoadState["state = load(db, playerId)"]
    LoadState --> Ok["return { token, state, isNew }"]
```

**Diagram sources**
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)

**Section sources**
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)

### Endpoint Handler Flow
The `/api/auth` handler wires everything together. It runs inside a try/catch block, maps specific messages to `400`, maps `unauthorized` to `401`, logs any other error via `console.error('auth failed:', error)`, and finally responds with `500 { "error": "server error" }`.

```mermaid
flowchart TD
    Entry(["POST /api/auth"]) --> Parse["req.body as AuthPayload"]
    Parse --> Run["result = authenticate(ctx.db, ctx.config, req.body, ctx.now())"]
    Run --> Success["res.json({ token, player: result.state, isNew: result.isNew, serverTime: ctx.now() })"]
    Run --> Catch{"catch error"}
    Catch --> Msg400{"message === 'faction required' || 'invalid faction'?"}
    Msg400 -->|Yes| E400["res.status(400).json({ error: message }); return"]
    Msg400 -->|No| MsgUnauth{"message === 'unauthorized'?"}
    MsgUnauth -->|Yes| E401["res.status(401).json({ error: 'unauthorized' }); return"]
    MsgUnauth -->|No| Log["console.error('auth failed:', error)"]
    Log --> E500["res.status(500).json({ error: 'server error' })"]
```

**Diagram sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)

**Section sources**
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)

### Session TTL Policy
Tokens are created by `createSession(db, token, playerId, now)` in `repo.ts`, which:
1. Deletes any session rows with `created_at < now - SESSION_TTL_MS`.
2. Inserts a new session row `(token, player_id, created_at)` bound to `now`.

`SESSION_TTL_MS` equals 30 days (30 × 24 × 3600 × 1000 ms). When looking up a player by token in the Bearer middleware, `playerIdByToken(db, token, ctx.now())` filters by `created_at >= now - SESSION_TTL_MS`. Consequently, an expired token cannot resolve to a player and the middleware responds with `401 { "error": "unauthorized" }`.

The 24-hour freshness gate for `initData`/`vkParams` is separate from the token TTL: `verifyTelegram` and `verifyVk` reject `auth_date`/`vk_ts` older than `AUTH_MAX_AGE_MS` (24 hours) to prevent replaying captured links.

```mermaid
flowchart LR
    subgraph "Session creation"
      T["authenticate()"] --> CS["createSession(token, playerId, now)"]
      CS --> Clean["DELETE sessions WHERE created_at < now - SESSION_TTL_MS"]
      CS --> Insert["INSERT INTO sessions (token, player_id, created_at) VALUES (?,?,?)"]
    end
    subgraph "Bearer validation"
      MH["/api Bearer middleware"] --> PB["playerIdByToken(db, token, now)"]
      PB --> Filter["SELECT player_id FROM sessions WHERE token = ? AND created_at >= now - SESSION_TTL_MS"]
      Filter --> Hit{"row found?"}
      Hit -->|no| Rej["res.status(401).json({ error: 'unauthorized' })"]
      Hit -->|yes| Allow["attach playerId + token; next()"]
    end
```

**Diagram sources**
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)
- [app.ts:98-116](../../../apps/server/src/app.ts#L98-L116)

**Section sources**
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)
- [app.ts:98-116](../../../apps/server/src/app.ts#L98-L116)
- [config.ts:18-24](../../../apps/server/src/config.ts#L18-L24)

### Security Considerations
- **Never echo back `initData` or `vkParams` client-side.** These strings contain sensitive signature material and should remain server-only.
- **Reject oversized payloads.** The app uses `express.json({ limit: '64kb' })` at app bootstrap, so excessively large bodies fail early. Clients must stay under 64 KB.
- **Gate dev auth behind a config toggle.** `config.allowDevAuth` is enabled only when `NODE_ENV` is not `production` or when `ALLOW_DEV_AUTH` is set to `'1'`. With `allowDevAuth` disabled, `platform: 'dev'` throws `unauthorized`.
- **Constant-time comparison.** Both verifiers compare signatures using `safeEqual`, which wraps `timingSafeEqual` and also checks buffer length equality to prevent timing side channels. Never use `===` for cryptographic comparisons.
- **Freshness gates.** `AUTH_MAX_AGE_MS` prevents replay of intercepted login links. Always pass the server-provided `now` timestamp.
- **Malformed user JSON falls through to null.** In `verifyTelegram`, a non-parseable `user` field causes the function to return `null`, which propagates to the `unauthorized` error path.
- **HMAC computation details.** The HMAC is computed via `createHmac('sha256', ...)`, and the expected digest is compared with `safeEqual` (constant-time). For Telegram the key derivation adds the bot token; for VK the secret alone signs the URL-encoded parameter list.

**Section sources**
- [auth.ts:19-27](../../../apps/server/src/auth.ts#L19-L27)
- [auth.ts:28-84](../../../apps/server/src/auth.ts#L28-L84)
- [app.ts:62-62](../../../apps/server/src/app.ts#L62-L62)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)

## Dependency Analysis

```mermaid
graph LR
    Auth["auth.ts<br/>authenticate, verifyTelegram, verifyVk"] --> Crypto["node:crypto<br/>createHmac, randomBytes, timingSafeEqual"]
    Auth --> Config["config.ts<br/>ServerConfig, AUTH_MAX_AGE_MS, SESSION_TTL_MS"]
    Auth --> Repo["repo.ts<br/>createPlayer, createSession, findPlayerId, load, newId"]
    App["app.ts<br/>createApp, routes, Bearer middleware"] --> Auth
    App --> Repo
    Repo --> Config
    Middleware["/api Bearer middleware"] --> Repo
```

**Diagram sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)
- [app.ts:62-116](../../../apps/server/src/app.ts#L62-L116)

**Section sources**
- [auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [app.ts:62-116](../../../apps/server/src/app.ts#L62-L116)
- [repo.ts:243-261](../../../apps/server/src/repo.ts#L243-L261)

## Performance Considerations
- HMAC verification is linear in the size of the payload (hashing the normalized parameter string); keep payloads small.
- Database round trips on the auth path are minimal: one `findPlayerId`, optionally one `createPlayer`, one `createSession`, and one `load`. All use prepared statements.
- The `auth_date`/`vk_ts` freshness check is a simple numeric comparison against a constant window and avoids network calls.
- The Bearer middleware resolves tokens with a single indexed look-up and rejects immediately on miss.

## Troubleshooting Guide

**`400 { "error": "faction required" }`**
- Cause: A first-time login did not include `faction`.
- Fix: Include `faction: 'crystal' | 'vortex' | 'shadow'` when `isNew` will be `true`.

**`400 { "error": "invalid faction" }`**
- Cause: The supplied `faction` value is not one of `crystal`, `vortex`, or `shadow`.
- Fix: Validate against `FActionId` before sending.

**`401 { "error": "unauthorized" }`**
- Causes: Invalid or stale platform signature (Telegram/VK), missing platform secret, malformed `user` JSON falling through to `null`, unknown `platform` value, or `platform: 'dev'` when `allowDevAuth` is false. Also surfaces when the Bearer token is missing, invalid, or expired.
- Fixes: Regenerate `initData`/`vkParams` close to send time; ensure `TG_BOT_TOKEN`/`VK_APP_SECRET` are configured; confirm `ALLOW_DEV_AUTH=1` when testing `dev`. For bearer issues, re-authenticate.

**`500 { "error": "server error" }`**
- Cause: Any unexpected error escaping the `try` block.
- Observation: The handler compares the error message string-first for known cases (`faction required`, `invalid faction`, `unauthorized`), then logs via `console.error('auth failed:', error)`, and finally returns `500`. Inspect server logs for details.

**Expired tokens surface as `401 unauthorized` in the shared `/api` middleware.** The middleware strips the `Bearer ` prefix, looks up the token via `playerIdByToken(db, token, ctx.now())`, and rejects when no row matches the TTL window.

**Reference assertions:** See `apps/server/test/auth.test.ts` for verified behaviors around Telegram signatures, VK signatures, freshness windows, first-login player creation, and `allowDevAuth` config combinations.

**Section sources**
- [app.ts:63-116](../../../apps/server/src/app.ts#L63-L116)
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)
- [auth.test.ts:1-119](../../../apps/server/test/auth.test.ts#L1-L119)

## Conclusion
`POST /api/auth` converts a platform identity plus faction into a session token and a player state snapshot. Telegram and VK identities are cryptographically validated with SHA-256 HMAC and compared via a constant-time helper, with strict freshness guards. A plaintext `dev` passthrough is gated by `allowDevAuth`. Success returns `{ token, player, isNew }`; failures return precise `400`/`401`/`500` codes with structured error bodies. Subsequent requests must carry `Authorization: Bearer <token>`; expired or absent tokens are rejected centrally by the `/api` middleware. Keep payloads under 64 KB, never echo back raw `initData`/`vkParams` client-side, and rely on `ALLOW_DEV_AUTH` toggling for development access.

## Appendices

### Practical curl Examples

**Telegram (`tg`)**

```bash
curl -X POST http://localhost:3000/api/auth \
  -H "Content-Type: application/json" \
  -d '{
    "platform": "tg",
    "initData": "auth_date=1700000000&user=%7B%22id%22:%2242%22,%22first_name%22:%22Ivan%22,%22last_name%22:%22Petrov%22%7D&hash=aabbccdd...",
    "faction": "crystal"
  }'
```

Expected success response:
```json
{
  "token": "...",
  "player": { "id": "...", "name": "Ivan Petrov", "faction": "crystal", /* ... */ },
  "isNew": true,
  "serverTime": 1700000000000
}
```

Subsequent requests must include:
```bash
Authorization: Bearer <token-from-above>
```

**Development (`dev`)** — requires `ALLOW_DEV_AUTH=1` or non-production `NODE_ENV`:

```bash
curl -X POST http://localhost:3000/api/auth \
  -H "Content-Type: application/json" \
  -d '{
    "platform": "dev",
    "devUid": "dev-1",
    "name": "Разраб",
    "faction": "crystal"
  }'
```

When `allowDevAuth` is off, this returns `401 { "error": "unauthorized" }`.

**Section sources**
- [auth.ts:28-104](../../../apps/server/src/auth.ts#L28-L104)
- [app.ts:63-96](../../../apps/server/src/app.ts#L63-L96)
- [config.ts:12-24](../../../apps/server/src/config.ts#L12-L24)