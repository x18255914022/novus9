---
title: "System Context & Data Flow"
source: qoder-repowiki
slug: "system-context-data-flow"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "technology-stack"
---
# System Context & Data Flow

<cite>
**Referenced Files in This Document**
- [store.ts](../../../apps/client/src/store.ts)
- [api.ts](../../../apps/client/src/api.ts)
- [clock.ts](../../../apps/client/src/clock.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [actions.ts](../../../apps/server/src/actions.ts)
- [index.ts](../../../apps/server/src/index.ts)
- [auth.ts](../../../apps/server/src/auth.ts)
- [repo.ts](../../../apps/server/src/repo.ts)
- [limiter.ts](../../../apps/server/src/limiter.ts)
- [db.ts](../../../apps/server/src/db.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
- [seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [season.ts](../../../apps/server/src/season.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Cross-Cutting Constraints](#cross-cutting-constraints)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
Novus-9 is a browser-based idle mining game where authoritative state lives on the server. The client renders a Phaser canvas and overlays a DOM HUD; taps are batched, validated, simulated once deterministically on the server, written to SQLite with write-ahead logging, and returned to the caller. Background events such as chip-war ranking updates and faction-pot changes arrive through a process-local WebSocket broadcast channel.

The two principal data paths are:
- **Mutation path:** player tap → HTTP `POST /api/mine` → authentication, body validation, rate limiting, deterministic simulation, WAL save, and response.
- **Read path:** `GET /api/state` → settle + persist → `{ player, serverTime }`.

A separate broadcast path runs every 30 seconds: the server evaluates chip-war state and pushes `chipwar` messages into all live WebSocket connections so the HUD stays current without polling.

## Project Structure

```mermaid
graph TB
    Player["Player"]
    Browser["Browser Page<br/>Phaser canvas + DOM HUD"]
    Store["Store<br/>apps/client/src/store.ts"]
    API["HTTP Wrapper<br/>apps/client/src/api.ts"]
    Clock["Clock Sync<br/>apps/client/src/clock.ts"]
    Live["Live Client<br/>apps/client/src/live.ts"]
    Express["Express Routes<br/>apps/server/src/app.ts"]
    Auth["Auth Middleware<br/>apps/server/src/auth.ts"]
    Limiter["Token Bucket<br/>apps/server/src/limiter.ts"]
    Actions["Settle & Actions<br/>apps/server/src/actions.ts"]
    Repo["SQLite Repository<br/>apps/server/src/repo.ts"]
    Hub["WS Broadcast Hub<br/>apps/server/src/ws.ts"]
    SeasonTick["Season Tick<br/>apps/server/src/seasonTick.ts"]
    Season["Season Engine<br/>apps/server/src/season.ts"]
    Index["Bootstrapper<br/>apps/server/src/index.ts"]
    DB[("SQLite<br/>WAL")]

    Player --> Browser
    Browser --> Store
    Store --> API
    Store --> Clock
    API --> Express
    Express --> Auth
    Express --> Limiter
    Express --> Actions
    Actions --> SeasonTick
    SeasonTick --> Season
    Express --> Repo
    Repo --> DB
    Index --> Season
    Index --> Hub
    SeasonTick --> Hub
    Live --> Hub
```

**Section sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Core Components

| Component | Responsibility | Ownership |
|---|---|---|
| Client store | Batches taps, applies optimistic local drops, queues network requests, re-applies pending taps after server responses | `apps/client/src/store.ts` |
| HTTP wrapper | Sends JSON payloads, attaches the Bearer token, and syncs the client clock from `serverTime` | `apps/client/src/api.ts` |
| Clock module | Maintains `Date.now() + offset` derived from request round-trip timing | `apps/client/src/clock.ts` |
| Live client | Connects `/ws`, parses messages, dispatches `novus:live`, reconnects after five seconds | `apps/client/src/live.ts` |
| Express routes | Authenticates tokens, validates request bodies, simulates mines, upgrades, processors, commands, teleport deposits, radar scans, and weapon purchases | `apps/server/src/app.ts` |
| Authentication | Verifies Telegram or VK init data via `auth.ts`, finds or creates the player, and issues a session token | `apps/server/src/auth.ts` |
| Limiter | Token-bucket throttle per player controlling accepted taps per second | `apps/server/src/limiter.ts` |
| Settle | Advances persistent state by mega-vein lifecycle, timer rollover, energy, auto-tap, auto-scan, expired commands, and command generation | `apps/server/src/actions.ts` |
| Repository | Loads and persists players, ores, structures, veins, mega veints, enhancers, commands, and weapons into SQLite | `apps/server/src/repo.ts` |
| Database bootstrap | Opens better-sqlite3 with WAL, creates all tables, indexes, runs migrations, and seeds factions | `apps/server/src/db.ts` |
| Bootstrap process | Creates the `AppContext`, starts Express, opens the database, constructs the hub, starts the season row, and installs the 30-second tick | `apps/server/src/index.ts` |
| Season engine | Reads/writes the single-row season, aggregates faction pots, assigns places, checks finality | `apps/server/src/season.ts` |
| WebSocket hub | Tracks active sockets and broadcasts serialized objects | `apps/server/src/ws.ts` |

**Section sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Architecture Overview

```mermaid
sequenceDiagram
    participant P as "Player"
    participant C as "Browser Store"
    participant H as "HTTP REST"
    participant A as "Auth Middleware"
    participant L as "Limiter"
    participant S as "Actions.settle"
    participant D as "SQLite"
    participant W as "WS Hub"

    P->>C: "Tap"
    C->>C: "Optimistic mine + append PendingTap"
    C->>H: "POST /api/mine {taps, megaHits, veinTaps}"
    H->>A: "Validate Authorization header"
    A->>D: "playerIdByToken(token)"
    D-->>A: "playerId or null"
    A-->>H: "Attach playerId"
    H->>L: "take(playerId, taps, now)"
    L-->>H: "allowed"
    alt "allowed < taps"
        H-->>C: "429 {error, allowed}"
    else "accepted"
        H->>S: "settle(load(db, playerId), now, rng, newId)"
        S->>D: "Read player rows"
        D-->>S: "PlayerState"
        S->>S: "Mega-vein, processor, commands, daily"
        S->>D: "save(WAL)"
        H-->>C: "{player, drops, accepted, serverTime}"
        C->>C: "Apply response, skip already-settled pending taps"
    end

    Note over H,W: "Background path"
    Note over D,W: "Chip-war and faction broadcasts keep HUD current"
```

## Detailed Component Analysis

### Write Flow: Tap to Settled State
This flow explains how a local tap becomes an authoritative state change.

```mermaid
flowchart TD
    Start(["Player taps screen"]) --> Opt["Store.tap<br/>apply drops locally<br/>append PendingTap"]
    Opt --> Schedule["scheduleFlush()"]
    Schedule --> Flush["POST /api/mine<br/>taps ≤ MAX_TAP_BATCH"]
    Flush --> Valid{"Body valid?"}
    Valid -->|No| BadReq["400 bad taps"]
    Valid -->|Yes| Auth["Bearer token → playerIdByToken"]
    Auth --> Allowed{"limiter.take(playerId,taps,now)<br/>>= taps?"}
    Allowed -->|No| Rate429["429 {error:'rate limit', allowed}"]
    Allowed -->|Yes| Load["load(db, playerId)"]
    Load --> Settle["settle(load,..., now, rng, newId)"]
    Settle --> Apply["mining, mega-vein, processor,<br/>commands, daily, base sim"]
    Apply --> Save["save(state)"]
    Save --> Respond["Return {drops, accepted, player, serverTime}"]
    Respond --> Overlay["Store.withPending skips already settled taps"]
    Overlay --> Done(["HUD and drops refreshed"])
```

Step-by-step ownership:

1. **Client input and optimistic update.**
   Owning file: `apps/client/src/store.ts`.
   The `tap(mega, spot)` method checks storage capacity, rejects overflow beyond `OFFLINE_TAP_BACKLOG`, and immediately applies drops for the current client frame. It appends a `PendingTap` and schedules a flush while keeping the UI responsive.

2. **Batch boundary and server request.**
   Owning file: `apps/client/src/store.ts`, driven by `scheduleFlush()` and capped at `MAX_TAP_BATCH` from `@novus/shared`. The stored chain ensures out-of-order responses cannot overwrite newer state.

3. **Token attachment and time sync.**
   Owning file: `apps/client/src/api.ts`.
   `request(method, path, body)` adds the `Authorization: Bearer ...` header when set and recalibrates the client offset with `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)`.

4. **Auth middleware.**
   Owning file: `apps/server/src/app.ts` global `/api` handler.
   It reads the header, extracts the token, calls `playerIdByToken(ctx.db, token, ctx.now())`, and returns `401 unauthorized` when no player maps to that session.

5. **Request validation.**
   Owning file: `apps/server/src/app.ts`.
   `taps` must be an integer in `(0, MAX_TAP_BATCH]`. Optional `megaHits` and `veinTaps` are validated numerically and their sum must equal `requested`, including the explicit `spot` bounds against `asteroidNodeCount(asteroidSeed(playerId))`. Invalid values produce `400 bad taps`.

6. **Rate limiting.**
   Owning file: `apps/server/src/limiter.ts`.
   `tokenBucket.take(playerId, requested, now)` refills based on elapsed seconds and returns fewer than requested when exceeded. The route persists the latest settlement snapshot before rejecting and replies `429 rate limit` with the `allowed` count.

7. **Load and simulate.**
   Owning file: `apps/server/src/app.ts` and `apps/server/src/actions.ts`.
   Before accepting the tap budget, the route calls `settle(load(ctx.db, playerId), now, ctx.rng, newId)`, which advances mega-vein lifecycle, timer rollover, energy and auto-taps, auto-processing, expired commands, and command issuance.

8. **Per-tap simulation.**
   Owning file: `apps/server/src/app.ts`.
   For each accepted tap the route consumes a vein or megavein hit, rolls ore quality using shared RNG, credits drops, decrements mega-vein HP on misses, tracks daily counters, and advances pending drill progress. When the storage is full the loop breaks without spending veins or megaveins.

9. **Megavein respawn.**
   Owning file: `apps/server/src/app.ts`.
   After processing allowed taps, `rollMegaVein(state, performed, ctx.rng, now, newId)` can spawn a new megavein once per allowed batch.

10. **Persistence.**
    Owning file: `apps/server/src/repo.ts`.
    `save(state)` writes the full normalized player row plus related entities inside a transaction. The server initializes the database with WAL enabled and foreign keys enforced in `openDb`.

11. **Response overlay.**
    Owning file: `apps/client/src/store.ts`.
    When the promise resolves, `withPending(..., skip = 1)` reapplies queued pending taps against the server-owned state, skipping the first entry because that batch was already counted by the server.

12. **Fallback handling.**
    If the player's storage fills during simulation, later taps in the same batch are dropped without spending veins or megaveins, so only `drops` reflects what the player actually receives.

**Section sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)

### Read Flow: GET /api/state
```mermaid
sequenceDiagram
    participant Store as "Store.refresh()"
    participant Api as "api.request(GET)"
    participant Route as "GET /api/state"
    participant Repo as "repo.load(id)"
    participant Act as "settle(...)"
    participant DB as "SQLite"

    Store->>Api: "GET /api/state"
    Api->>Route: "fetch with Bearer token"
    Route->>Repo: "load(ctx.db, playerId)"
    Repo->>DB: "SELECT players, veins, mega_veins,<br/>structures, etc."
    DB-->>Repo: "Rows"
    Repo-->>Route: "PlayerState"
    Route->>Act: "settle(state, now, rng, newId)"
    Act->>DB: "Timer and event advancement"
    Act-->>Route: "PlayerState"
    Route->>Repo: "save(state)"
    Repo->>DB: "WAL transaction"
    Route-->>Api: "{player, serverTime}"
    Api-->>Store: "Sync offset via serverTime"
    Store->>Store: "setPlayer(state, 'refresh')"
```

Key details:
- The read path is called through `Store.refresh()`, which uses `requestState('GET', '/api/state', undefined, 'refresh')`.
- The server authenticates the bearer token in the shared `/api` guard.
- `settle()` runs before saving so the returned state reflects current mega-veins, timers, daily rollover, auto-taps, auto-scanning, expiry, command generation, and tracked progress.
- The response contains `serverTime`, which `api.ts` uses to adjust the client-side offset toward accurate simulation deadlines.

**Section sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)

### Background Flow: 30-Second Season Tick
```mermaid
sequenceDiagram
    participant Index as "Server Startup<br/>apps/server/src/index.ts"
    participant Tick as "runSeasonTick"
    participant Season as "runChipWar"
    participant Hub as "createHub"
    participant WS as "Browser connectLive"

    Index->>Index: "setInterval(runSeasonTick, 30_000)"
    Index->>Tick: "runSeasonTick(db, Date.now(), hub.broadcast)"
    Tick->>Season: "evaluate chip-war period"
    Season-->>Tick: "{ran, ended, ranking}"
    alt "Chip war started or season ended"
        Tick->>Hub: "broadcast({ type: 'chipwar', ranking })"
        Hub->>WS: "JSON message"
        WS->>WS: "Dispatch CustomEvent and call onChipWar"
    else "Nothing to publish"
        Tick->>Tick: "Wait for next interval"
    end
```

Important behaviors:
- The scheduler originates in `apps/server/src/index.ts`, which starts the Express application, opens the database, constructs the hub, starts the season row, and installs the 30-second interval.
- `runSeasonTick` catches errors internally rather than terminating the process.
- The hub is created through `createHub(server)` in `apps/server/src/ws.ts`; broadcasting serializes each payload and sends to sockets whose `readyState === 1`.
- On disconnect, `apps/client/src/live.ts` retries connection after five seconds unless explicitly closed.

Broadcast events relevant to synchronization:
| Type | Producer | Consumer effect |
|---|---|---|
| `chipwar` | 30-second `seasonTick` | Client refreshes countdown or leaderboards |
| `faction` | Successful `teleport/send` deposit transaction | Client updates faction pot and competitive display |

**Section sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)

### Determinism and State Contracts
```mermaid
classDiagram
    class MulberryRNG {
        +number seed
        +next() number
    }
    class SharedConfig {
        +MAX_TAP_BATCH
        +VEIN_SPOTS
        +MEGA_VEIN_*
        +TELEPORT_*
        +PROCESSOR_*
        +FACTIONS
    }
    class StateFactory {
        +createPlayerState(id,name,faction,now) PlayerState
    }
    class StoreLayer {
        +player
        +pending
        +tap()
        +setPlayer(player,source)
        +withPending(state,skip)
    }
    class ServerRoute {
        +authenticate()
        +validateBody()
        +settle(...)
        +save(...)
    }

    StoreLayer --> MulberryRNG : "Uses shared seed pattern"
    StoreLayer --> SharedConfig : "Bath limits and spots"
    ServerRoute --> MulberryRNG : "Process mining deterministically"
    ServerRoute --> SharedConfig : "Balance and structure rules"
    StoreLayer --> StateFactory : "Receives fresh base shapes"
```

Constraints enforced by this design:
- Same `@novus/shared` config constants and shared simulation functions are loaded by both client and server, so vein coordinates and mining outcomes agree.
- Both ends use deterministic RNG semantics through `@novus/shared`; the server's process seed drives authoritative randomness.
- Initial states are produced without hidden timestamps.

**Diagram sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Cross-Cutting Constraints

### Single-Origin Deployment Required for VK Mini Apps and Telegram WebApp
The Express static directory points to the compiled client bundle colocated with the server (`../../client/dist` relative to `import.meta.url`). Because the page and all `/api/*` endpoints are served from one origin, the platform wrappers (VK Mini App, Telegram WebApp) do not need CORS configuration and do not require an absolute API address. The server can be launched from any working directory since the path is resolved from the module location. This constraint is intentional and documented in the bootstrap code comments; moving the client bundle elsewhere would break these embedded clients.

### Deterministic Shared Sim Functions Make the Server Authoritative
Both client and server depend on `@novus/shared` for RNG, balances, yield curves, and command/timer behavior. Clients simulate taps optimistically for responsiveness, but only the server performs authoritative persistence. Because the same constants drive vein selection, ore rolling, storage capacity, and megavein odds, optimistic and authoritative results diverge only on genuine server-side decisions such as resource exhaustion, storage caps, and random drops — never on balance parameters.

### Set-and-Solve Mutation Semantics Prevent Desync
Every mutation endpoint follows the same shape: load → `settle()` → apply action → `save()`. Even `/api/state` applies the settlement before persisting. Actions declare a desired transformation and return either a new state or a wrapped `{ state, data }` object. Routes then advance pending drill tracking around the applied delta and write once. The read path does not bypass `settle()`, so fetching state also matures timers and commands. This uniformity means a late network replay cannot advance state past its intended position, provided the client honors the `accepted` count and skips already-applied pending taps.

### WebSocket Broadcasts Keep the HUD in Sync Without Polling
`apps/server/src/ws.ts` maintains a `Set<WebSocket>` and exposes `broadcast(message)`. Every socket is written atomically in a tight loop, skipping those whose `readyState !== 1`. Two producers push updates:
- The 30-second `runSeasonTick` path emits `chipwar` ranking snapshots whenever `runChipWar` reports `ran` or `ended`.
- The `/api/teleport/send` route embeds a transaction around `addToPot` + `save`, then broadcasts the updated faction pot and id.

Because the client treats socket events as display hints rather than durable guarantees, it always falls back to polling `/api/state` or calling `Store.refresh()` after reconnecting, and relies on `serverNow()` from `clock.ts` for time-gated mechanics instead of relying on delivery ordering.

## Dependency Analysis

```mermaid
graph LR
    Store["client store.ts"] --> API["client api.ts"]
    Store --> Clock["client clock.ts"]
    API --> App["server app.ts"]
    App --> Auth["server auth.ts"]
    App --> Limiter["server limiter.ts"]
    App --> Actions["server actions.ts"]
    App --> Repo["server repo.ts"]
    App --> WS["server ws.ts"]
    Index["server index.ts"] --> App
    Index --> SeasonTick["server seasonTick.ts"]
    SeasonTick --> Season["server season.ts"]
    SeasonTick --> WS
    Repo --> Db["server db.ts"]
    Index --> Db
    App --> Config["@novus/shared"]
    Store --> Config
    Actions --> Config
```

**Diagram sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)

Coupling observations:
- `apps/server/src/app.ts` is the central mutation coordinator but delegates persistence to `repo.ts`, RNG/config to `@novus/shared`, and periodic evaluation to `seasonTick.ts` / `season.ts`.
- The WebSocket hub has minimal responsibilities: open connections and forward JSON. Authentication and authorization remain HTTP-gated.
- The client's chain queue prevents concurrent POST/PGET ordering races from corrupting `player` state.
- `index.ts` owns process boundaries: context creation, static hosting, hub wiring, season initialization, and the `setInterval` driving `runSeasonTick`.

## Performance Considerations
- Batch mining reduces HTTP overhead but should not exceed `MAX_TAP_BATCH`, otherwise the server rejects the whole request.
- The in-process token bucket grows a `Map` keyed by player id; inactive buckets older than 60 seconds are pruned once the map exceeds 1,000 entries, so the table does not grow without bound under long-lived servers.
- SQLite operations use transactions and WAL for atomicity and reduced write contention; foreign keys are enforced.
- `settle()` touches many subsystems. Repeated rapid reloads should still load and advance efficiently, but expensive simulations grow with owned resources and pending commands.
- Broadcast cost is linear in connected sockets. High-frequency faction deposits produce more frames.
- WebSocket messages do not guarantee delivery order or acknowledgment; long gaps recover through the next `/api/state` fetch, a `Store.refresh()` call, or the next season tick.

## Troubleshooting Guide

### Stale State After Socket Disconnect
- Symptom: HUD shows old chip-war ranking or faction pot.
- Cause: `/ws` is fire-and-forget and does not resume stream content. Close removes the socket from the client set, but messages may be skipped if transmission fails mid-broadcast.
- Resolution:
  - Let `live.ts` reconnect automatically after five seconds.
  - Trigger a state refresh by tapping or calling `Store.refresh()`.
  - Treat socket events as display hints, not durable guarantees.

### Timer Drift Between `clock.ts` and Server Time
- Symptom: Mega-vein expiration looks earlier or later than expected; auto-tap or auto-scan appears to run late.
- Cause: Client `serverNow()` uses `Date.now() + offset`, where offset is estimated from one successful response. Network jitter or delayed JSON parsing distorts that midpoint.
- Resolution:
  - Always include `serverTime` in API responses so `api.ts` can correct the offset via `syncServerTimeFromResponse`.
  - Prefer server time for decisions that gate durability.
  - Avoid assuming stable wall-clock intervals across page suspension or device sleep.

### Fast Tapping Produces 429 Responses
- Symptom: Rapid tapping returns `{ error: 'rate limit', allowed }` instead of immediate resource gains.
- Cause: `TokenBucket.take(playerId, taps, now)` permits only about `TAP_RATE_LIMIT` tokens per second. When more taps arrive than refill, the route saves the latest settled snapshot and replies `429` with the `allowed` count.
- Resolution:
  - Do not retry the rejected batch immediately unless more tokens have accrued.
  - Respect `allowed` and continue accumulating future taps up to the batch cap.
  - Verify that the client batch size stays within `MAX_TAP_BATCH`.

### Local Drops Disappear After Response
- Symptom: UI shows temporary drops that disappear after a slow response.
- Cause: Optimistic `store.ts` applied drops before the server confirmed acceptance; the server may reject taps or return fewer than expected.
- Resolution:
  - `withPending(state, skip)` re-applies only unacknowledged `PendingTap`s.
  - Full storage, vanished veins, and expired megaveins can legitimately drop some pending contributions.

### Authentication Returns 401
- Symptom: All `/api/*` endpoints return `unauthorized`.
- Cause: Missing, malformed, expired, or invalid `Authorization: Bearer ...` header, or a session lookup that returned null.
- Resolution:
  - Ensure `api.ts.setToken` carries the value obtained from `POST /api/auth`.
  - Confirm session TTL has not expired.
  - Check whether Telegram/VK signature verification produced null.

### Body Validation Returns 400
- Symptom: `POST /api/mine` returns `bad taps` even though tapping works in gameplay.
- Cause: `taps` is not an integer in `(0, MAX_TAP_BATCH]`, or `veinTaps` entries contain out-of-range `spot` indices or non-positive counts, or `veinTaps` length exceeds `taps`, or `claimedMega + claimedVein != requested`.
- Resolution:
  - Clamp client batches at `MAX_TAP_BATCH`.
  - Only claim vein slots present on the asteroid, bounded by `asteroidNodeCount(asteroidSeed(playerId))`.
  - Ensure `megaHits` and every `veinTaps[i].count` sum exactly to `taps`.

## Conclusion
Novus-9 separates rendering, batched local simulation, deterministic server simulation, and persistence cleanly. Clients gain responsiveness by drawing taps immediately and re-applying them against the authoritative server response. The server owns all valuable state through validated, limited, and reproducible transitions committed to SQLite with WAL. WebSocket broadcasts complement HTTP by communicating seasonal and faction events quickly, but durable state never depends solely on those events. Understanding the write, read, and background flows, together with authentication, rate limiting, time synchronization, deterministic shared logic, and the single-origin deployment constraint, provides a complete picture of the system context and end-to-end data flow.