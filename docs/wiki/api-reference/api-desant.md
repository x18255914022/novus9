---
title: "Desant Token Endpoint"
source: qoder-repowiki
slug: "api-desant"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "api-reference"
---
# Desant Token Endpoint

<cite>
**Referenced Files in This Document**
- [app.ts](../../../apps/server/src/app.ts)
- [desant.ts](../../../apps/server/src/desant.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [HTTP Contract](#http-contract)
3. [Preconditions and Error Responses](#preconditions-and-error-responses)
4. [Token Construction](#token-construction)
5. [Derived Response Fields](#derived-response-fields)
6. [Second Game Navigation](#second-game-navigation)
7. [Security Boundary](#security-boundary)
8. [Error Handling Conventions](#error-handling-conventions)
9. [Example Usage](#example-usage)
10. [Troubleshooting](#troubleshooting)

## Introduction

The **Desant Token Endpoint** (`GET /api/desant`) is the end-of-season bridge between Novus-9 and a secondary game (the planetary landing experience). Its single responsibility is to hand an authenticated player's finalized season results to that next game as one compact, cryptographically signed payload.

Calling clients should internalize three facts before integrating with it:

1. The endpoint returns both human/readable metadata and a signed credential. `place`, `multiplier`, and `final` are convenient snapshots for the UI; the canonical proof is the signed `token`.
2. A `503 desant secret not configured` response is a deployment mistake, not a client bug. A `409 season not started` response means the season has not advanced far enough to issue tokens.
3. The receiving game must validate the signature independently rather than trust the payload values. If the receiver does not possess the signing secret, verification must occur back on the Novus-9 server itself.

| Aspect | Behavior |
| --- | --- |
| Method and path | `GET /api/desant` |
| Authentication | Required through the global `/api` Bearer guard |
| Success status | `200 { token, place, multiplier, final, secondGameUrl }` |
| Secret missing | `503 { error: 'desant secret not configured' }` |
| Season not ready | `409 { error: 'season not started', nextChipWarAt: number }` |
| Unauthorized | `401 { error: 'unauthorized' }` from the `/api` guard |
| Error body shape | `{ error: string }` — never HTML |

## HTTP Contract

A request carrying a valid `Authorization: Bearer <session-token>` header reaches the desant handler after the Express JSON parser and the per-route authorization middleware. Authorization is performed once per process under the shared `/api` route group by inspecting the `authorization` header, extracting the `Bearer` portion, resolving the session row, and attaching `playerId` plus `token` onto the request object. A call without a recognized session receives `401 { error: 'unauthorized' }` before any desant logic runs.

Inside the handler, execution proceeds through ordered checks and returns early from each branch, keeping cheap failures predictable:

```mermaid
flowchart TD
    Request["GET /api/desant"] --> Json["express.json({ limit: '64kb' })"]
    Json --> Guard["/api Bearer guard"]
    Guard --> ValidSession{"Valid session row?"}
    ValidSession -->|No| Unauthorized["401 {error:'unauthorized'}"]
    ValidSession -->|Yes| CheckSecret{"ctx.config.desantSecret truthy?"}
    CheckSecret -->|No| SecretError["503 {error:'desant secret not configured'}"]
    CheckSecret -->|Yes| ReadSeason["readSeason(ctx.db)"]
    ReadSeason --> SeasonStarted{"state !== 'pending'<br/>and startedAt !== null"}
    SeasonStarted -->|No| SeasonError["409 {error:'season not started', nextChipWarAt}"]
    SeasonStarted -->|Yes| LoadState["load(ctx.db, playerId)"]
    LoadState --> RankLookup["ranking(ctx.db).find(faction)"]
    RankLookup --> ComputeFinal["final = season.state === 'ended'"]
    ComputeFinal --> BuildToken["makeDesantToken(state, rank, {id: startedAt, final}, secret, now())"]
    BuildToken --> Success["200 {token, place, multiplier, final, secondGameUrl}"]
```

The success response shape is documented under [HTTP Contract](#http-contract); this diagram shows the decision order that produces it.

## Preconditions and Error Responses

### 1. Configuration secret presence

If `ctx.config.desantSecret` is falsy, the endpoint responds immediately with:

```json
{ "error": "desant secret not configured" }
```

with HTTP status `503`. The secret originates from `DESANT_SECRET` in the environment via `configFromEnv`, defaulting to an empty string when absent. This error indicates the deployment did not set `DESANT_SECRET`; callers should treat it as a configuration failure rather than retrying with different request parameters.

### 2. Season readiness

The handler calls `readSeason(ctx.db)` and requires two conditions simultaneously:

- `season.state !== 'pending'`
- `season.startedAt !== null`

When either fails, it responds with:

```json
{ "error": "season not started", "nextChipWarAt": number }
```

with HTTP status `409`. `nextChipWarAt` is produced by `nextChipWarAt(ctx.now())`, which computes the earliest chip-war clock tick at or after the current time using the shared `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC` constants, falling back to the next day when the candidate slot has already passed. This value gives the caller a timing hint about when the season lifecycle can advance out of the pending phase and make the endpoint usable again.

Note that `readSeason` returns a safe sentinel `{ state: 'pending', createdAt: 0, startedAt: null, endedAt: null }` when no `season` row exists yet, so the readiness check remains correct before `start(db, ...)` writes the first row. The same helper also drives `runChipWar`, which is responsible for transitioning `state` from `'pending'` to `'active'` and populating `started_at`; until then the endpoint refuses to produce tokens.

### 3. Unauthorized calls

Requests without a recognized `Bearer` token fail earlier, at the `/api` guard, with `401 { error: 'unauthorized' }`. This status belongs to the global authentication layer and is not specific to the desant handler, but it is part of the endpoint's observable contract.

### Summary table

| Condition | Status | Body | Interpretation |
| --- | --- | --- | --- |
| No valid Bearer session | `401` | `{ error: 'unauthorized' }` | Returned by the shared `/api` guard |
| `desantSecret` missing or falsy | `503` | `{ error: 'desant secret not configured' }` | Configure `DESANT_SECRET` |
| Season is `pending` or `startedAt` is `null` | `409` | `{ error: 'season not started', nextChipWarAt: number }` | Wait until the first chip war advances the season |

## Token Construction

On success the handler produces the token through a single function, `makeDesantToken(player, rank, season, secret, now)`, passing:

- `player` — the persisted `PlayerState` loaded for the authenticated `playerId`;
- `rank` — the faction's row from `ranking(ctx.db)`, selected with `.find((r) => r.faction === state.faction)!`;
- `season` — the object `{ id: season.startedAt, final }` where `final` is `season.state === 'ended'`;
- `secret` — `ctx.config.desantSecret`;
- `now` — `ctx.now()`, an explicit timestamp parameter passed by the application context rather than read directly inside the module.

The function builds a deterministic `DesantPayload`:

| Field | Source | Purpose |
| --- | --- | --- |
| `v` | `1` | Payload version discriminator |
| `player` | `state.id` | Persisted player identifier |
| `faction` | `state.faction` | Faction identity embedded in the token |
| `place` | `rank.place` | 1-based faction position |
| `multiplier` | `rank.multiplier` | Placement multiplier derived from `PLACE_MULTIPLIER[index] ?? 1` |
| `seasonScore` | `rank.score` | Faction score carried into the payload |
| `contribution` | `state.contribution` | Player contribution |
| `weapons` | `state.weapons` | Persistent weapon ids |
| `drill` | `state.drill` | Persistent drill level |
| `enhancers` | `state.enhancers` | Persistent enhancer records |
| `season` | `season.startedAt` | Epoch milliseconds marking the season anchor |
| `final` | `season.final` | Whether the season is `ended` |
| `issuedAt` | `now` | Issuance time from the application context |

Two encoding steps produce the returned string:

1. The payload is serialized with `JSON.stringify(payload)` and converted to a `base64url` string.
2. An HMAC is computed over that base64url text using `createHmac('sha256', secret)` and digested as `base64url`.

The returned `token` is exactly `body + "." + signature` — a two-part base64url structure separated by a single dot. Because the signature covers the encoded body rather than the raw object, whitespace-only serialization differences, key reordering, trailing newline changes, or a different JSON serializer all invalidate the token even when the semantic content is unchanged. The `issuedAt` field anchors issuance to an explicit wall-clock value injected through `ctx.now()` instead of a hidden global, making the behavior deterministic under tests.

For comparison, the companion `verifyDesantToken(token, secret)` performs the inverse operation: it splits the token on `.`, rejects the empty or malformed case, recomputes the expected signature, applies `timingSafeEqual` with a strict length check, and finally decodes the base64url body as UTF-8 JSON, returning `null` on parse failure instead of throwing. That asymmetry is deliberate — a bad body is treated as an invalid token, not a server crash.

## Derived Response Fields

Four additional fields accompany `token` in every successful response. They are convenience copies taken from live data at request time, not embedded independently in the token.

| Field | Type | Derivation | Notes |
| --- | --- | --- | --- |
| `place` | `number` | `rank.place` | Copied verbatim from the faction ranking row |
| `multiplier` | `number` | `rank.multiplier` | Copied verbatim; equals `PLACE_MULTIPLIER[index] ?? 1` |
| `final` | `boolean` | `season.state === 'ended'` | Mirrors the season row rather than the token payload |
| `secondGameUrl` | `string` | `ctx.config.secondGameUrl` | Provided by the deployment; may be empty |

The `ranking` helper returns an empty array while the season is `'pending'`, but the handler only reaches the ranking lookup after passing the readiness gate, so a match is expected for the active faction. It selects the row with `.find((r) => r.faction === state.faction)!`, relying on the assertion that the requester's faction appears in the list. Clients should assume these four fields are snapshots; the authoritative record is always `token`.

Because `final` is recalculated from the fresh `season.state` on every request, calling multiple times during a transition correctly reflects the current phase, whereas `place` and `multiplier` reflect whatever `ranking()` produced at that exact moment. Callers that cache should apply their own cache policy rather than trusting unconditional long-lived storage.

## Second Game Navigation

`secondGameUrl` comes directly from `ctx.config.secondGameUrl`, populated from the `SECOND_GAME_URL` environment variable through `configFromEnv`. Its role is to tell the calling client where to navigate after a successful desant call, so operators can relocate the secondary game without editing client code.

Clients should not construct the destination themselves. If `secondGameUrl` is empty, the caller cannot complete navigation unless it has an alternate strategy, because the deployment chose not to publish a destination. The example usage below treats a missing URL as a deployment configuration problem rather than a normal absence of data.

A successful handler invocation looks like this:

| Field | Example Value | Meaning |
| --- | --- | --- |
| `token` | `"eyJ...abc.DEf...xyz"` | Base64url body followed by dot and HMAC signature |
| `place` | `3` | 1-based faction position |
| `multiplier` | `1.5` | Multiplicative scoring factor applied to faction results |
| `final` | `true` | Season state is `ended` |
| `secondGameUrl` | `"https://land.example.com/start?ref=desant"` | Deployment-owned navigation target |

## Security Boundary

The token carries verified season outcomes and therefore acts as a security artifact as much as a credential. Its signature was created with `createHmac('sha256', secret)` over a fixed encoding of the player, faction, placement, equipment, and season identity. Verification requires the identical algorithm, secret, and encoding order.

Recommended boundaries:

| Rule | Reason |
| --- | --- |
| Never embed `desantSecret` in client-side code | Anyone obtaining it can forge tokens |
| Do not validate the token on the receiving game using the Novus-9 secret unless both deployments intentionally share it | Sharing secrets across services expands the attack surface |
| Prefer independent signature verification when each service holds its own copy | Keeps trust policy local and auditable |
| Forward unknown or unverifiable tokens back to the Novus-9 server for confirmation otherwise | Preserves centralized authority over placement data |
| Treat `token` as authoritative; `place`, `multiplier`, and `final` are convenience fields | Those convenience values can drift or be spoofed if accepted alone |

The recommended flow for a third-party receiver is therefore one of: (a) hold a copy of the secret and recompute the HMAC exactly as `makeDesantToken` does, or (b) reject the token and ask the Novus-9 server to confirm it. Either way, do not accept the payload values merely because they appear in a URL or a message.

## Error Handling Conventions

The desant route follows the same repository-wide API conventions used by the rest of the Express application:

| Convention | Where it applies |
| --- | --- |
| Global JSON body parser | `express.json({ limit: '64kb' })` installed on the root app |
| JSON error bodies | Every documented failure writes `{ error: string }` via `res.status(...).json(...)` |
| No HTML fragments in error responses | All handlers use `res.json`, not templated or redirect responses |
| Parse failures happen before handler execution | Non-JSON bodies or oversized payloads are rejected by Express; elsewhere in the app such errors surface as `400` responses |
| Unhandled exceptions bubble to the Express pipeline | Individual handlers emit explicit `500` responses inside their own error paths; desant is read-only and completes normally through its control flow |

Desant is a pure read path, so its own control flow does not throw during normal operation. The important distinction for callers is between expected protocol states (`401`, `409`, `503`, `200`) and genuine server faults. Malformed input belongs to the API-level parse rules; unexpected internal errors should escape rather than being caught and turned into fake success responses.

## Example Usage

### curl request

```text
curl -i \
  -H "Authorization: Bearer YOUR_SEASON_TOKEN" \
  https://novus9.example.com/api/desant
```

Expected success output shape:

```text
HTTP/1.1 200 OK
Content-Type: application/json

{"token":"eyJ...","place":3,"multiplier":1.5,"final":true,"secondGameUrl":"https://land.example.com/start?ref=desant"}
```

Expected premature failure:

```text
HTTP/1.1 409 Conflict
Content-Type: application/json

{"error":"season not started","nextChipWarAt":1769059200000}
```

Expected misconfiguration failure:

```text
HTTP/1.1 503 Service Unavailable
Content-Type: application/json

{"error":"desant secret not configured"}
```

### Post-success navigation snippet

```javascript
const url = result.secondGameUrl;

if (!url) {
  throw new Error(
    'secondGameUrl is empty; deploy SECOND_GAME_URL'
  );
}

// Navigate using the deployment-owned destination
// window.location.href = `${url}?token=${encodeURIComponent(result.token)}`;
```

The essential requirement is that the caller consumes `result.secondGameUrl` exactly as provided. Calling applications should pass the `token` through the destination's documented channel — query parameter, header, or post-message frame — using only the transport the receiving game accepts.

## Troubleshooting

### 503 desant secret not configured

This occurs when `ctx.config.desantSecret` is falsy, i.e., `DESANT_SECRET` is absent or empty in the process environment. Resolution is a deployment change: set `DESANT_SECRET` and restart the server. Confirm that `configFromEnv(env)` picked up the value before treating anything else as broken.

### 409 season not started

This occurs when `readSeason(ctx.db)` returns a row whose `state` is still `'pending'` or whose `startedAt` is `null`. Neither condition implies a credential problem; it means the season lifecycle has not yet begun. Use the `nextChipWarAt` hint to schedule retries, and rely on `runChipWar(db, now)` transitions to advance `state` to `'active'` while populating `started_at`. If `startedAt` becomes non-null but the response looks wrong afterward, inspect `ranking(ctx.db)` to confirm the requester's faction is present and that `PLACE_MULTIPLIER` yields the expected value at that index.

### Signature verification fails in another service

| Cause | Symptom | Fix |
| --- | --- | --- |
| Secret mismatch | Verification returns `null` | Ensure both services use identical secrets only if both deployments intentionally share it |
| Invalid split format | Two parts separated by exactly one dot expected | Pass the token literally; avoid decoding the body portion separately |
| Encoded body altered | Computed signature differs | Do not re-serialize, prettify, or rewrite token internals |
| Malformed body JSON | Verifier returns `null` safely | Reject as invalid and ask the issuer again |

A failing verification typically means the receiver recomputed the HMAC over different bytes than the original signer produced. Compare the signing order, digest encoding, and separator character first.

### Navigation breaks after receiving a token

| Check | Action |
| --- | --- |
| `result.secondGameUrl` exists | Treat empty values as a deployment configuration gap |
| Destination preserves required parameters | Transmit `token` via the receiver's documented channel |
| Network origin is reachable | Validate DNS, proxy, and CORS settings around `secondGameUrl` |
| Caller caches stale responses | Refresh when the season transitions toward `ended` or when the UI enters the season-end flow |

### Why `final` disagrees with what the token says

`final` is computed in the handler as `season.state === 'ended'`, whereas `season.final` inside the token reflects whatever value was supplied to `makeDesantToken`. During the brief window where `checkFinal` has moved the row to `ended` but a previous request issued a token, the handler's `final` will report `true` and the token's `final` may differ only if issued earlier. The top-level `final` is therefore the live view; the token's `final` is the historic snapshot recorded at issuance. Both are correct and carry different meanings — choose which one your interface should display.