---
title: "Season & Faction Endpoints"
source: qoder-repowiki
slug: "api-season-faction"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "api-reference"
---
# Season & Faction Endpoints

<cite>
**Referenced Files in This Document**
- [app.ts](../../../apps/server/src/app.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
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

## Introduction
This document specifies three closely related Novus-9 server endpoints used for seasonal competition and live faction accounting:

- `GET /api/season` — public read-only season metadata, including current state, ranking, next chip-war time, deposit window availability, and server time. It does not require player identity.
- `GET /api/faction` — public read-only list of all factions with their pots and the same ranking view as the season endpoint.
- `POST /api/teleport/send` — authenticated deposit that deducts ore from the requesting player and atomically increases the corresponding faction pot during a short closing window before the daily chip war.

The season endpoint intentionally exposes only the external game-facing properties of the internal season row. The internal anchor value remains inside the server and is deliberately omitted from the wire payload.

[No sources needed since this section summarizes concepts rather than analyzing specific code lines]

## Project Structure
The relevant implementation lives primarily in the Express application router. Supporting logic is split across dedicated modules:

| Layer | Responsibility | Example Source |
|---|---|---|
| HTTP router | Request handling, response shaping, middleware wiring | `apps/server/src/app.ts` |
| Season lifecycle | Read season row, compute ranking, determine start/end transitions | `apps/server/src/season.ts` |
| Faction storage | Read faction rows and append to `pot` | `apps/server/src/factions.ts` |
| Chip-war timing | Compute next chip-war timestamp and deposit-window gate | `apps/server/src/chipwar.ts` |
| WebSocket broadcast | Canonical push integration for downstream consumers | `apps/server/src/ws.ts` |

```mermaid
graph TB
  Client["Client App<br/>HTTP + WebSocket"] --> Router["Express Router<br/>/api/*"]
  Router --> SeasonRead["Season Read<br/>readSeason + ranking"]
  Router --> FactionRead["Faction Read<br/>read + addToPot"]
  Router --> Window["Chip-War Timing<br/>nextChipWarAt + isDepositWindow"]
  Router --> Broadcast["WebSocket Hub<br/>Hub.broadcast"]
  Client --> WSChannel["WebSocket /ws"]
  WSChannel --> Broadcast
```

**Diagram sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)
- [season.ts:10-81](../../../apps/server/src/season.ts#L10-L81)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**Section sources**
- [app.ts:430-465](../../../apps/server/src/app.ts#L430-L465)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Core Components

### GET /api/season
Returns public seasonal metadata without requiring authentication. The global `/api` middleware is bypassed for this route because the handler takes no `(req, res)` arguments beyond routing.

**Endpoint:** `GET /api/season`

**Authentication:** Not required. Returns the same information regardless of client identity.

**Response:**

| Field | Type | Description |
|---|---|---|
| `season.state` | `"pending" \| "active" \| "ended"` | Current season phase. Pending means the first chip war has not yet occurred. |
| `season.startedAt` | `number \| null` | Unix milliseconds when the active phase began, or `null` while pending. |
| `season.endedAt` | `number \| null` | Unix milliseconds when finalization completed, or `null` until finished. |
| `ranking` | `RankingEntry[]` | Ranked factions after the first chip war. Empty while `state === 'pending'`. |
| `nextChipWarAt` | `number` | Next daily chip-war deadline calculated from the request time. |
| `depositOpen` | `boolean` | Whether deposits are permitted; true only within the three-hour closing window. |
| `serverTime` | `number` | Server decision time used by clients for countdown rendering. |

The API deliberately omits `createdAt`. That property is an internal anchor used to compute chip-war scheduling and is documented as server-private.

**curl example**
```text
curl https://host.example/api/season
```

**Section sources**
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)
- [season.ts:10-29](../../../apps/server/src/season.ts#L10-L29)
- [chipwar.ts:4-14](../../../apps/server/src/chipwar.ts#L4-L14)

### GET /api/faction
Returns the full faction roster together with the current ranking.

**Endpoint:** `GET /api/faction`

**Authentication:** Not required.

**Response:**

| Field | Type | Description |
|---|---|---|
| `factions` | `FactionRow[]` | All factions, each carrying its identifier, pot, season score, drill-5 count, and earliest score timestamp. |
| `ranking` | `RankingEntry[]` | Factions ordered by season score, drill-5 counts, and earlier score arrival. |

A single faction record includes:

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Faction identifier such as crystal, vortex, or shadow. |
| `pot` | `number` | Accumulated deposit units carried through the season cycle. |
| `seasonScore` | `number` | Transferred pot value applied to season scoring after the first chip war. |
| `drill5Count` | `number` | Number of players at maximum drill level for this faction. |
| `scoreReachedAt` | `number` | Moment the faction's season score was last updated. |

Clients render one leaderboard row per entry, combining place, faction identity, multiplier, and pot value into the competition view.

**curl example**
```text
curl https://host.example/api/faction
```

**Section sources**
- [app.ts:440-443](../../../apps/server/src/app.ts#L440-L443)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [season.ts:43-56](../../../apps/server/src/season.ts#L43-L56)

### POST /api/teleport/send
Authenticated deposit action. A valid `Authorization` header is enforced by the global `/api` middleware, which responds with `401 { error: 'unauthorized' }` when no usable token is present.

**Endpoint:** `POST /api/teleport/send`

**Required Header:**

| Header | Format | Purpose |
|---|---|---|
| `Authorization` | `Bearer <token>` | Resolves the caller to a persisted player and permits faction deposits. |

**Request Body:**

| Field | Type | Required | Rule |
|---|---|---|---|
| `amount` | number | No | Parsed as a JavaScript `Number`; non-numeric values coerce to `NaN` and later fail simulation. A failed ore deduction produces `400 { error: 'invalid action' }`. |

**Status codes:**

| Status | Trigger | Response Shape |
|---|---|---|
| `401` | Missing or invalid `Bearer` token. | `{ error: 'unauthorized' }` |
| `403` | `isDepositWindow(now)` returned false. | `{ error: 'deposit window closed' }` |
| `400` | Ore deduction failed or `sendOre` returned `null`. | `{ error: 'invalid action' }` |
| `200` | Success. | `{ player, sent, serverTime }` |

**Success flow:**

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Router as "Express Router"
    participant Gate as "isDepositWindow"
    participant Sim as "sendOre"
    participant DB as "Database Transaction"
    participant Live as "hub.broadcast"

    Client->>Router: "POST /api/teleport/send with Bearer token and amount"
    Router->>Gate: "isDepositWindow(now)"
    alt "Window open"
        Router->>Sim: "debit player and compute result"
        alt "Deduction fails"
            Router->>DB: "persist rollback state (before)"
            Router-->>Client: "400 { error: 'invalid action' }"
        else "Deduction succeeds"
            Router->>DB: "addToPot and syncPendingDrill save"
            DB-->>Router: "atomic commit"
            Router->>Live: "broadcast { type: 'faction', faction, pot }"
            Router-->>Client: "200 { player, sent, serverTime }"
        end
    else "Window closed"
        Router-->>Client: "403 { error: 'deposit window closed' }"
    end
```

**Diagram sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**curl examples**

Valid deposit during the window:
```text
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"amount": 10}' \
  https://host.example/api/teleport/send
```

Closed window:
```text
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"amount": 10}' \
  https://host.example/api/teleport/send
```

Missing credentials:
```text
curl -X POST \
  -H "Content-Type: application/json" \
  -d '{"amount": 10}' \
  https://host.example/api/teleport/send
```

**Section sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [app.ts:73-88](../../../apps/server/src/app.ts#L73-L88)
- [chipwar.ts:4-14](../../../apps/server/src/chipwar.ts#L4-L14)

## Architecture Overview
Both read endpoints are cheap state queries driven by database reads and the chip-war timing helpers. The deposit write path performs validation, immutable simulation through `sendOre`, an atomic transaction updating both player and faction tables, and a live WebSocket broadcast so subscribed clients see the updated faction pot immediately.

```mermaid
flowchart TD
  SeasonRequest["GET /api/season"] --> SeasonRow["readSeason(db)"]
  SeasonRequest --> RankingCall["ranking(db)"]
  SeasonRequest --> NextCall["nextChipWarAt(now)"]
  SeasonRequest --> DepositFlag["isDepositWindow(now)"]

  FactionRequest["GET /api/faction"] --> FactionList["read factions db"]
  FactionRequest --> RankingCall

  SendRequest["POST /api/teleport/send"] --> WindowCheck{"Deposit window open?"}
  WindowCheck -->|No| Closed["403 deposit window closed"]
  WindowCheck -->|Yes| Debit["sendOre(before, amount, now)"]
  Debit -->|Null| Invalid["save(before), 400 invalid action"]
  Debit --> Units["units = deposited delta"]
  Units --> Tx["ctx.db.transaction:<br/>addToPot, syncPendingDrill, save"]
  Tx --> Broadcast["hub.broadcast({type:'faction', faction, pot})"]
  Broadcast --> Ok["200 { player, sent, serverTime }"]
```

**Diagram sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)
- [season.ts:10-56](../../../apps/server/src/season.ts#L10-L56)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Detailed Component Analysis

### Season response shape and `createdAt` exclusion
`readSeason` retrieves the persisted season row and normalizes nullable timestamps. The router then constructs the public response using only `state`, `startedAt`, and `endedAt`. The internal anchor `createdAt` exists on the server-side row but is excluded from the JSON serialization.

| Internal Row Property | Exposed? | Wire Field | Rationale |
|---|---:|---|---|
| `state` | Yes | `season.state` | Game-facing season phase. |
| `createdAt` | No | none | Internal scheduling anchor. |
| `startedAt` | Yes | `season.startedAt` | Transition boundary from pending to active. |
| `endedAt` | Yes | `season.endedAt` | Finalization boundary. |

The router comment explicitly documents that `createdAt` is a server-only anchor and that only season state escapes into the payload.

```mermaid
flowchart LR
  Row["Season Row<br/>state, createdAt, startedAt, endedAt"] --> Mapper["Public Response Mapper"]
  Mapper -->|"Expose"| State["state"]
  Mapper -->|"Expose"| Start["startedAt"]
  Mapper -->|"Expose"| End["endedAt"]
  Mapper -->|"Strip"| Anchor["createdAt"]
```

**Diagram sources**
- [season.ts:10-29](../../../apps/server/src/season.ts#L10-L29)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)

**Section sources**
- [season.ts:10-29](../../../apps/server/src/season.ts#L10-L29)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)

### Ranking computation and multipliers
`ranking(db)` returns an empty array while `state === 'pending'`. Once a chip war occurs, factions are sorted by descending season score, then drill-5 count, then earliest score arrival. Place values begin at `1`, and the multiplier array provides per-place coefficients. Multiplier semantics derive from `PLACE_MULTIPLIER` indexed by final place, defaulting to `1` when no coefficient exists.

| Concept | Behavior |
|---|---|
| Pending ranking | `[]` because no chip war has yet produced standings. |
| Score ordering | Highest `seasonScore` first, breaking ties with more `drill5Count` and earlier `scoreReachedAt`. |
| Place indexing | Array index `i` becomes `place = i + 1`. |
| Multiplier derivation | `PLACE_MULTIPLIER[index] ?? 1`. |
| Season closure | Requires either every faction to reach `SEASON_DRILL5_TARGET` drill-level-5 players or the expiration of `SEASON_MAX_DAYS` after `startedAt`. |

```mermaid
flowchart TD
  ReadSeason["readSeason(db)"] --> IsPending{"state == 'pending'?"}
  IsPending -->|Yes| Empty["return []"]
  IsPending -->|No| Sort["Sort by seasonScore,<br/>drill5Count,<br/>scoreReachedAt"]
  Sort --> MapPlace["Map rank entries<br/>faction, place = index+1, score, multiplier"]
  MapPlace --> Multipliers["PLACE_MULTIPLIER[index] ?? 1"]
```

**Diagram sources**
- [season.ts:43-56](../../../apps/server/src/season.ts#L43-L56)

**Section sources**
- [season.ts:43-56](../../../apps/server/src/season.ts#L43-L56)
- [season.ts:78-98](../../../apps/server/src/season.ts#L78-L98)

### Deposit window and close-path behavior
The deposit window opens up to `DEPOSIT_WINDOW_MS` before the next chip-war moment and closes precisely at that transition. When `isDepositWindow(now)` is false, the handler returns `403 { error: 'deposit window closed' }` before touching any player data.

| Time Relative to Next Chip War | Window State | Effect on Deposit |
|---|---|---|
| More than the configured window before | Closed | `403` returned immediately. |
| Within the configured window before the transition | Open | Deposit processed if debit succeeds. |
| At or past transition | Closed | `403` returned immediately. |

**curl reference for the closed-window case**
```text
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"amount": 1}' \
  https://host.example/api/teleport/send
```

**Section sources**
- [chipwar.ts:4-14](../../../apps/server/src/chipwar.ts#L4-L14)
- [app.ts:298-304](../../../apps/server/src/app.ts#L298-L304)

### Atomicity of ore deduction and faction pot increment
After `sendOre` returns a new state, the endpoint computes `units = after.deposited - before.deposited`. Both deductions and pot increments must be durable together. The implementation therefore:

1. Invokes `ctx.db.transaction(...)`.
2. Calls `addToPot(ctx.db, after.faction, units)`.
3. Computes `trackProgress(before, after)` and advances accepted orders via `syncPendingDrill`.
4. Saves the resulting tracked state.
5. Reads the published faction pot through `readFactions(ctx.db)`.
6. Broadcasts the updated message.

If `sendOre` returns `null`, the endpoint persists `before` and returns `400 { error: 'invalid action' }` without running the transaction, ensuring no partial accounting changes leak out.

```mermaid
flowchart TD
  Before["before: settled player state"] --> Debit["sendOre(before, amount, now)"]
  Debit --> Valid{"Result is non-null?"}
  Valid -->|No| SaveBefore["save(before)<br/>Return 400 invalid action"]
  Valid -->|Yes| Units["units = after.deposited - before.deposited"]
  Units --> BeginTx["Begin ctx.db.transaction()"]
  BeginTx --> AddPot["addToPot(faction, units)"]
  AddPot --> Progress["trackProgress(before, after)"]
  Progress --> Sync["syncPendingDrill(...)"]
  Sync --> Persist["save(tracked)"]
  Persist --> Commit["Commit transaction"]
  Commit --> Publish["publish and return 200"]
```

**Diagram sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [factions.ts:15-24](../../../apps/server/src/factions.ts#L15-L24)

**Section sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [factions.ts:15-24](../../../apps/server/src/factions.ts#L15-L24)

### WebSocket broadcast contract
`Hub.broadcast(message)` serializes the message object with `JSON.stringify` and sends it to every connected socket still in ready state. The canonical message published by the deposit handler is `{ type: 'faction', faction, pot }`. Downstream consumers connect to `/ws` and receive the serialized payload directly.

| Consumer | Expected Message Shape | Typical Handling |
|---|---|---|
| HUD panel | `{ type: 'faction', faction?, pot? }` | Update the live pot bar for the owning faction. |
| Leaderboard renderer | Optionally carries ranking payloads | Replace cached ranking snapshot. |

```mermaid
sequenceDiagram
    participant Handler as "POST /api/teleport/send"
    participant Hub as "Hub.broadcast"
    participant Socket as "WebSocket Server"
    participant Live as "client.connectLive"

    Handler->>Hub: "{ type: 'faction', faction, pot }"
    Hub->>Socket: "JSON string on ready sockets"
    Socket-->>Live: "message event"
    Live-->>Live: "parse and dispatch custom event"
    Live-->>HUD: "update faction pot"
```

**Diagram sources**
- [app.ts:326-333](../../../apps/server/src/app.ts#L326-L333)
- [ws.ts:8-18](../../../apps/server/src/ws.ts#L8-L18)

**Section sources**
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [app.ts:326-333](../../../apps/server/src/app.ts#L326-L333)

### How Clients Combine the Endpoints
Clients typically perform these steps to render chip-war countdown bars and leaderboard tables:

1. Call `GET /api/season` early and on refresh.
2. Use `season.nextChipWarAt` and `serverTime` to compute the remaining countdown duration.
3. Render a progress bar whose target is the next chip-war deadline.
4. Set the visibility of the deposit button using `season.depositOpen`.
5. Load `GET /api/faction` and map `ranking[i].multiplier` onto the corresponding row.
6. Subscribe to `/ws` broadcasts so the live pot column updates without polling.
7. On receipt of `{ type: 'chipwar' }`, refetch both endpoints to obtain fresh rankings and status.

```mermaid
flowchart LR
  Seed["Start client"] --> Season["GET /api/season"]
  Season --> Countdown["Render countdown<br/>from serverTime and nextChipWarAt"]
  Season --> Deposit["Enable or hide deposit control"]
  Seed --> Faction["GET /api/faction"]
  Faction --> Table["Render leaderboard with multipliers"]
  WS["WebSocket /ws"] --> Pot["Update faction pot"]
```

[No sources needed since this diagram shows conceptual client composition behavior rather than a direct code mapping]

## Dependency Analysis
The endpoints share a small set of runtime dependencies. The following diagram maps those relationships without implying unrelated module usage elsewhere in the repository.

```mermaid
graph LR
  App["Express Router<br/>app.ts"] --> SeasonMod["season.ts<br/>readSeason, ranking"]
  App --> FactionMod["factions.ts<br/>read, addToPot"]
  App --> ChipWar["chipwar.ts<br/>isDepositWindow, nextChipWarAt"]
  App --> Hub["ws.ts<br/>Hub.broadcast"]
  SeasonMod --> FactionMod
  ChipWar --> Shared["@novus/shared<br/>CHIPWAR_* constants"]
  App --> Shared
```

**Diagram sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)
- [season.ts:1-56](../../../apps/server/src/season.ts#L1-L56)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**Section sources**
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [app.ts:440-452](../../../apps/server/src/app.ts#L440-L452)

## Performance Considerations
- `GET /api/season` and `GET /api/faction` issue direct database reads and simple sorting. They do not mutate state, so repeated calls are lightweight.
- Season reads reuse the same settle/load rhythm used throughout other routes, avoiding ad hoc recomputation outside the established persistence pipeline.
- Ranking depends on a faction query plus sort cost proportional to the number of factions. This remains fast under ordinary team sizes.
- The deposit transaction holds database resources briefly. Because the handler exits promptly after the transaction and broadcast, long-running work should remain out of the critical path.
- Clients should avoid hot-polling `/api/season` while relying on `/ws` for real-time pot updates. Cache `season.depositOpen` and `season.nextChipWarAt` locally until the server clock indicates a nearby window change.

[No sources needed since this section provides general performance guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `401 { error: 'unauthorized' }` on deposit | Missing or invalid `Authorization: Bearer` header. | Re-authenticate and attach the token. |
| `403 { error: 'deposit window closed' }` | `isDepositWindow(now)` returned false because the request fell outside the configured pre-chip-war interval. | Retry nearer to the next chip-war time reported by `nextChipWarAt`. |
| `400 { error: 'invalid action' }` | `sendOre` returned `null`, usually due to insufficient funds or invalid state. | Verify ore balance, cooldowns, and player configuration before retrying. |
| Pot appears stale after success | Downstream consumer did not process the `/ws` message. | Inspect the broadcast payload `{ type: 'faction', faction, pot }` and confirm the client socket is connected. |
| Ranking is empty | Season is still pending; no chip war has run. | Check `season.state` and wait for the first scheduled chip war. |
| `createdAt` appears in season payload | Response mapper was changed. | Ensure only `state`, `startedAt`, and `endedAt` are included before responding. |

**Section sources**
- [app.ts:73-88](../../../apps/server/src/app.ts#L73-L88)
- [app.ts:298-335](../../../apps/server/src/app.ts#L298-L335)
- [chipwar.ts:4-14](../../../apps/server/src/chipwar.ts#L4-L14)
- [season.ts:43-56](../../../apps/server/src/season.ts#L43-L56)

## Conclusion
`GET /api/season` and `GET /api/faction` provide a consistent, unauthenticated view of the competitive lifecycle, while `POST /api/teleport/send` supplies the authoritative update mechanism. The server protects deposits with a strict timing gate, validates immutable simulation before mutating state, and commits both ore deduction and faction pot growth in one transaction. Successful deposits publish `{ type: 'faction', faction, pot }` through the canonical `Hub.broadcast` channel so live feeds can update without redundant polling. Clients combine season metadata for countdown bars and faction data for ranked tables, falling back to cache-refresh strategies around chip-war transitions and broadcast events.

[No sources needed since this section summarizes findings without analyzing additional files]