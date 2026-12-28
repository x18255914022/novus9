---
title: "Season, Chip-War, Factions & Desant Systems"
source: qoder-repowiki
slug: "game-systems-server-side"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# Season, Chip-War, Factions & Desant Systems

<cite>
**Referenced Files in This Document**
- [apps/server/src/season.ts](../../../apps/server/src/season.ts)
- [apps/server/src/seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [apps/server/src/chipwar.ts](../../../apps/server/src/chipwar.ts)
- [apps/server/src/factions.ts](../../../apps/server/src/factions.ts)
- [apps/server/src/desant.ts](../../../apps/server/src/desant.ts)
- [shared/src/config.ts](../../../shared/src/config.ts)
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

This document describes the server-side systems that govern **seasons**, **chip-wars (ЧВ)**, **faction pots and rankings**, and the **desant token bridge** that exposes verified end-of-season results to an external game client. These systems live under `apps/server/src` and expose their behaviour through route handlers and a single scheduled tick function, but the business logic is organised as small pure-ish modules with thin database wiring.

A **season** begins when the first daily chip-war executes; it then stays active until either all factions have accumulated enough max-level drill players (`SEASON_DRILL5_TARGET`) or the maximum 60-day window passes. During the season, chip-war events translate per-faction deposit "pots" into permanent `season_score`, and they refresh the count of players who reached the maximum drill level (`drill5_count`). After the season ends, the `/api/desant` endpoint can issue a cryptographically signed record for a player including their place, multiplier, score, drill level, weapons, and enhancers, which a second game verifies before crediting rewards.

## Project Structure

The relevant source tree for this subsystem is:

```mermaid
graph TB
    subgraph "Shared constants"
        SHC["shared/src/config.ts"]
    end

    subgraph "Server module layer"
        SEASON["season.ts"]
        TICK["seasonTick.ts"]
        CHIPWAR["chipwar.ts"]
        FACTIONS["factions.ts"]
        DESANT["desant.ts"]
    end

    subgraph "Persistence"
        DB["Db (sqlite via db.ts)"]
    end

    SHC --> SEASON
    SHC --> TICK
    SHC --> CHIPWAR
    SHC --> DESANT
    CHIPWAR --> SEASON
    SEASON --> FACTIONS
    SEASON --> TICK
    SEASON --> DESANT
    DB --> SEASON
    DB --> TICK
    DB --> FACTIONS
```

**Diagram sources**
- [apps/server/src/season.ts:1-5](../../../apps/server/src/season.ts#L1-L5)
- [apps/server/src/seasonTick.ts:1-2](../../../apps/server/src/seasonTick.ts#L1-L2)
- [apps/server/src/chipwar.ts:1-1](../../../apps/server/src/chipwar.ts#L1-L1)
- [apps/server/src/factions.ts:1-2](../../../apps/server/src/factions.ts#L1-L2)
- [apps/server/src/desant.ts:1-2](../../../apps/server/src/desant.ts#L1-L2)

All balance parameters — `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `DEPOSIT_WINDOW_MS`, `MAX_DRILL_LEVEL`, `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `PLACE_MULTIPLIER`, `FACTIONS` — come from the shared configuration so that the client, server, and tests agree on the same numbers.

**Section sources**
- [shared/src/config.ts](../../../shared/src/config.ts)

## Core Components

| Module | Responsibility | Public API surface |
|---|---|---|
| `season.ts` | Season lifecycle, ranking, pot-to-score transfer, finalisation | `readSeason`, `start`, `ranking`, `runChipWar`, `checkFinal` |
| `seasonTick.ts` | Scheduled invocation wrapper with error isolation | `runSeasonTick` |
| `chipwar.ts` | UTC chip-war schedule and 3-hour deposit window | `nextChipWarAt`, `isDepositWindow` |
| `factions.ts` | Read faction rows with renamed columns, increment pot | `read`, `addToPot` |
| `desant.ts` | Create and verify HMAC-signed JSON tokens | `makeDesantToken`, `verifyDesantToken` |

These modules form a one-way dependency chain: the route layer calls both `season` and `chipwar`; `season` depends on `factions` and imports `nextChipWarAt`; nothing below the chain has knowledge of the HTTP layer. This keeps the test suites able to import individual functions directly without booting Express.

**Section sources**
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [apps/server/src/factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

## Architecture Overview

The runtime interaction between the HTTP client, route handlers, and the persistence store is shown below. Two separate consumers exercise the same business logic: the `/api/season` GET endpoint reads state without mutating it, while the `runSeasonTick` scheduler performs the full transactional transition.

```mermaid
sequenceDiagram
    participant Client as "HTTP Client"
    participant App as "Express routes (app.ts)"
    participant Tick as "runSeasonTick (seasonTick.ts)"
    participant Season as "season.ts"
    participant Chips as "chipwar.ts"
    participant Factions as "factions.ts"
    participant DB as "SQLite (db.ts)"

    Client->>App: GET /api/season
    App->>Season: readSeason(db), ranking(db)
    Season->>Factions: read(db)
    Factions->>DB: SELECT * FROM factions
    DB-->>Factions: rows
    Factions-->>Season: FactionRow[]
    Season-->>App: RankRow[]
    App-->>Client: {season, ranking, nextChipWarAt, depositOpen}

    Note over Tick,Season: Scheduler-driven path

    Tick->>Season: runChipWar(db, now)
    Season->>Chips: nextChipWarAt(anchor)
    Chips-->>Season: timestamp
    alt within deposit window
        Season->>Factions: read + refreshDrill5
        Season->>DB: UPDATE season, factions, INSERT chipwars
        Season->>Season: checkFinal(db, now)
        Season-->>Tick: { ran, ended, ranking }
        Tick->>App: broadcast({ type: 'chipwar', ranking })
    else outside window
        Season->>Season: checkFinal(db, now)
        Season-->>Tick: { ran: false, ended, ranking }
    end
```

**Diagram sources**
- [apps/server/src/season.ts:52-99](../../../apps/server/src/season.ts#L52-L99)
- [apps/server/src/seasonTick.ts:14-22](../../../apps/server/src/seasonTick.ts#L14-L22)
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

## Detailed Component Analysis

### Season Lifecycle (`season.ts`)

The `SeasonState` union (`'pending' | 'active' | 'ended'`) is the sole source of truth about where a season is. `SeasonRow` carries the immutable anchor `createdAt`, the moment the first chip-war fired as `startedAt`, and `endedAt`.

Key behaviours:

- **`readSeason(db)`**: queries `season WHERE id = 1`; if no row exists, returns the canonical empty shape `{ state: 'pending', createdAt: 0, startedAt: null, endedAt: null }`. Column aliases map snake_case storage fields (`created_at`, `started_at`, `ended_at`) to camelCase property names.
- **`start(db, now)`**: uses `INSERT OR IGNORE` with `id = 1`, making it safe to call repeatedly at process boot or tick entry. It does **not** start the season — the season only enters `'active'` on the first chip-war.
- **`ranking(db)`**: returns `[]` while the season is `'pending'`. Otherwise it sorts factions by `seasonScore` descending, then `drill5Count` descending, then `scoreReachedAt` ascending, mapping each row into `{ faction, place, score, multiplier }` where `place` is `index + 1` and `multiplier` is read from `PLACE_MULTIPLIER[index]` defaulting to `1`.
- **`runChipWar(db, now)`**: short-circuits with `ran: false, ended: false, ranking` when the season is already `ended` or never started (`createdAt === 0`). It looks up `MAX(ran_at)` from the `chipwars` table to derive the anchor; if the current time is still earlier than `nextChipWarAt(anchor)`, it skips the transfer and instead evaluates `checkFinal` — this is what allows a season to close mid-window rather than waiting for the next day. On a real chip-war it runs everything inside a single transaction: set `state = 'active'` and `started_at` (guarded by `state = 'pending'` so it happens exactly once), transfer every non-zero `pot` into `season_score` with `score_reached_at = now`, reset all pots to zero, refresh drill counts, and append a `chipwars` row. Finalisation runs **after** the transaction so the last chip-war's pot survives even at the exact deadline.
- **`checkFinal(db, now)`**: guarded against `ended` and against non-active/missing `startedAt`. It re-counts `players` grouped by `faction` filtered on `drill = MAX_DRILL_LEVEL` and compares each faction's count against `SEASON_DRILL5_TARGET`. The expiry check compares `now` against `startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000`. When either condition holds it refreshes drill counts atomically and sets `state = 'ended'` with `ended_at = now`.

```mermaid
flowchart TD
    Start(["runChipWar(db, now)"]) --> CheckStart{"state == ended<br/>or createdAt == 0?"}
    CheckStart -->|Yes| ReturnEarly["return { ran:false, ended:false, ranking }"]
    CheckStart -->|No| LoadAnchor["last = MAX(ran_at) from chipwars<br/>anchor = last ?? season.createdAt"]
    LoadAnchor --> InWindow{"now >= nextChipWarAt(anchor) ?"}
    InWindow -->|No| EvalFinal["final = checkFinal(db, now)<br/>return { ran:false, ended: final.ended, ranking }"]
    InWindow -->|Yes| TxBegin["BEGIN TRANSACTION"]
    TxBegin --> Activate["UPDATE season SET state='active',<br/>started_at=now WHERE state='pending'"]
    Activate --> Transfer["UPDATE factions SET season_score += pot,<br/>score_reached_at=now WHERE pot > 0"]
    Transfer --> Reset["UPDATE factions SET pot = 0"]
    Reset --> Refresh["refreshDrill5(db)"]
    Log["INSERT INTO chipwars (ran_at) VALUES (now)"] --> TxEnd["COMMIT"]
    TxEnd --> PostFinal["final = checkFinal(db, now)"]
    PostFinal --> ReturnTrue["return { ran:true, ended:final.ended, ranking }"]
```

**Diagram sources**
- [apps/server/src/season.ts:52-90](../../../apps/server/src/season.ts#L52-L90)
- [apps/server/src/season.ts:92-99](../../../apps/server/src/season.ts#L92-L99)
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

#### Season State Transitions

```mermaid
stateDiagram-v2
    [*] --> Pending : start(db, now) creates row(id=1)
    Pending --> Active : first runChipWar triggers at nextChipWarAt(anchor)
    Active --> Ended : everyone has >= SEASON_DRILL5_TARGET<br/>at drill level 5
    Active --> Ended : now >= startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000
    Active --> Active : repeat runChipWar transfers remaining pots
    Ended --> Ended : subsequent calls return ended=false, ran=false
```

**Diagram sources**
- [apps/server/src/season.ts:5-6](../../../apps/server/src/season.ts#L5-L6)
- [apps/server/src/season.ts:22-26](../../../apps/server/src/season.ts#L22-L26)
- [apps/server/src/season.ts:52-99](../../../apps/server/src/season.ts#L52-L99)

**Section sources**
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)

### Season Tick Wrapper (`seasonTick.ts`)

`runSeasonTick(db, now, broadcast, onError)` centralises two cross-cutting concerns:

1. Calling `runChipWar` and forwarding its result so callers do not duplicate the `{ ran, ended, ranking }` interpretation.
2. Broadcasting `{ type: 'chipwar', ranking }` **only** when `result.ran || result.ended`, which suppresses spurious broadcasts between chip-wars while still alerting clients when a season closes.

The default `onError` implementation wraps failures in a descriptive message via `console.error('chip war tick failed:', error)`, which means a crashed database connection stops a whole server process only if the caller did not override the hook. The test suite exercises the fallback by injecting a `Db` whose `prepare()` throws synchronously and asserting that the error arrives on `onError` while `messages` is unchanged — i.e. the exception never escapes the scheduler.

| Parameter | Type | Meaning |
|---|---|---|
| `db` | `Db` | Read/write database handle passed straight through to `runChipWar`. |
| `now` | `number` | Monotonic epoch milliseconds supplied by the clock provider. |
| `broadcast` | `(message: ChipWarMessage) => void` | Outbound channel; expected to fan out to all sockets. |
| `onError` | `(error: unknown) => void` | Default is `console.error(...)`, used whenever `runChipWar` throws. |

Expected response from the broadcast channel:

| Field | Type | Example value |
|---|---|---|
| `type` | `"chipwar"` | literal tag for routing on the client side |
| `ranking` | `RankRow[]` | `[ { faction:'shadow', place:1, score:900, multiplier:1.5 }, ... ]` |

**Section sources**
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

### Chip-War Scheduling (`chipwar.ts`)

Two pure functions drive the chip-war cadence:

- **`nextChipWarAt(from)`**: builds a Date from the input millisecond timestamp, constructs the candidate midnight-aligned UTC instant using `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC` (defined as `17` and `0` respectively in shared config, i.e. **17:00 UTC**), returning that candidate directly when it lies ahead of `from`, or advancing it by exactly one day otherwise. Crucially the comparison is strict (`candidate > from`), so a request received exactly on the slot schedules the next cycle rather than rescheduling itself.
- **`isDepositWindow(now)`**: delegates to `nextChipWarAt(now)` and returns `true` while `now` is inside `[next - DEPOSIT_WINDOW_MS, next)`. Since `DEPOSIT_WINDOW_MS` is `3 * 3600 * 1000`, deposits are accepted during the three hours immediately preceding the daily 17:00 UTC chip-war.

The deposit gate is wired directly into the transport endpoint in `app.ts`: requests to `/api/teleport/send` receive a `403` with `{ error: 'deposit window closed' }` when `isDepositWindow(now)` is false. Once inside the window, the handler commits the pot increment alongside the player update, then reads back the updated pot and broadcasts a `{ type: 'faction', faction, pot }` message so the UI stays in sync.

```mermaid
gantt
    title "Chip-War Deposit Window"
    dateFormat X
    axisFormat %H:%M
    tickInterval 60m

    section Daily Slot
    nextChipWarAt anchor     :t1, 14h
    nextChipWarAt deadline   :t2, 16h
    Deposit Window (3h open) :t3, 17h
    Chip-War               :crit, t4, 1min

    note right of t4 : 17:00 UTC\n(CHIPWAR_HOUR_UTC=17,\n CHIPWAR_MINUTE_UTC=0)
```

**Diagram sources**
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [shared/src/config.ts](../../../shared/src/config.ts)

**Section sources**
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

### Pot-to-Score Transfer Flow

The transfer path touches four tables across a single SQLite transaction:

1. `UPDATE season SET state = 'active', started_at = now WHERE id = 1 AND state = 'pending'` — idempotent activation.
2. `UPDATE factions SET season_score = season_score + pot, score_reached_at = now WHERE pot > 0` — merges only non-empty pots, recording *when* the threshold was hit.
3. `UPDATE factions SET pot = 0` — resets accumulation space.
4. `UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = MAX_DRILL_LEVEL)` — computed from `players`, so stale cache values cannot falsely trigger closure.
5. `INSERT INTO chipwars (ran_at) VALUES (?)` — grows the historical ledger consumed by `MAX(ran_at)`.

Because the query in step 2 filters on `pot > 0`, factions that never deposited keep `score_reached_at = NULL` (or whatever pre-existed) and fall to the bottom of the sort. Ties are broken deterministically by drill count then by the earliest reach timestamp.

**Section sources**
- [apps/server/src/season.ts:52-76](../../../apps/server/src/season.ts#L52-L76)
- [apps/server/src/factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)

### Faction Data Model (`factions.ts`)

`FactionRow` is the projection returned by `read(db)`. It maps snake_case column names to camelCase properties: `id`, `pot`, `seasonScore ← season_score`, `drill5Count ← drill5_count`, and `scoreReachedAt ← score_reached_at`. `addToPot(db, faction, units)` is intentionally minimal — a single parameterised `UPDATE factions SET pot = pot + ? WHERE id = ?`. The `?` binding means negative values pass through, so callers must guard against them; there is no validation inside the module.

| Property | Storage Column | Mutated By |
|---|---|---|
| `id` | `id` | read-only here |
| `pot` | `pot` | `addToPot`, `runChipWar` reset |
| `seasonScore` | `season_score` | `runChipWar` transfer |
| `drill5Count` | `drill5_count` | `refreshDrill5` / `checkFinal` |
| `scoreReachedAt` | `score_reached_at` | `runChipWar` transfer |

**Section sources**
- [apps/server/src/factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)

### Desant Token System (`desant.ts`)

The desant module implements a compact signed payload format used to prove a player's final standing to an untrusted second client.

**Payload shape** (`DesantPayload`):

| Field | Type | Description |
|---|---|---|
| `v` | `1` | schema version, always literal `1` |
| `player` | `string` | player id |
| `faction` | `FactionId` | one of `crystal` / `vortex` / `shadow` |
| `place` | `number` | league position |
| `multiplier` | `number` | prize share for the place |
| `seasonScore` | `number` | raw season score at time of issuance |
| `contribution` | `number` | total contribution recorded on the player row |
| `weapons` | `string[]` | owned weapon ids |
| `drill` | `number` | current drill level |
| `enhancers` | `Enhancer[]` | equipped enhancers |
| `season` | `number` | epoch millis of the season's first chip-war (`season.startedAt`) |
| `final` | `boolean` | whether the season was already `ended` when issued |
| `issuedAt` | `number` | epoch millis of issuance |

**Signing algorithm in `makeDesantToken`**:

1. Build the payload object with the ten fields above plus `issuedAt`.
2. Serialize to UTF-8 JSON.
3. Encode to **base64url** → this is the `body`.
4. Compute `HMAC-SHA256(body, secret)` and base64url-encode the digest → the `signature`.
5. Concatenate as `${body}.${signature}` and return.

**Verification algorithm in `verifyDesantToken`**:

1. Split on `.`, requiring exactly two segments; return `null` if malformed.
2. Recompute `HMAC-SHA256(body, secret)` in base64url.
3. Compare the stored signature against the recomputed one using `Buffer.byteLength` length check followed by `timingSafeEqual`, **constant-time** against the original.
4. If lengths differ or the constant-time compare fails, return `null`.
5. Parse `body` as JSON. Any parse failure is caught and converted to `null` rather than propagating — the comment in the source explicitly notes that malformed JSON is an invalid token, not a crash.

```mermaid
classDiagram
    class DesantPayload {
        +number v
        +string player
        +FactionId faction
        +number place
        +number multiplier
        +number seasonScore
        +number contribution
        +string[] weapons
        +number drill
        +Enhancer[] enhancers
        +number season
        +boolean final
        +number issuedAt
    }

    class DesantPlayer {
        +string id
        +FactionId faction
        +number drill
        +number contribution
        +string[] weapons
        +Enhancer[] enhancers
    }

    class DesantSeason {
        +number id
        +boolean final
    }

    class desant_api {
        +makeDesantToken(player, rank, season, secret, now) string
        +verifyDesantToken(token, secret) DesantPayload|null
    }

    desant_api ..> DesantPayload : produces / validates
    desant_api ..> DesantPlayer : consumes
    desant_api ..> DesantSeason : consumes
```

**Diagram sources**
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

**Section sources**
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

## Dependency Analysis

```mermaid
graph LR
    SHARED["@novus/shared config"]
    CHIPS["chipwar.ts<br/>nextChipWarAt / isDepositWindow"]
    SEASON["season.ts<br/>readSeason / start / ranking / runChipWar / checkFinal"]
    TICK["seasonTick.ts<br/>runSeasonTick"]
    FACS["factions.ts<br/>read / addToPot"]
    DES["desant.ts<br/>makeDesantToken / verifyDesantToken"]

    SHARED --> CHIPS
    SHARED --> SEASON
    SHARED --> TICK
    SHARED --> DES
    CHIPS --> SEASON
    FACS --> SEASON
    SEASON --> TICK
```

**Diagram sources**
- [apps/server/src/season.ts:1-5](../../../apps/server/src/season.ts#L1-L5)
- [apps/server/src/seasonTick.ts:1-2](../../../apps/server/src/seasonTick.ts#L1-L2)
- [apps/server/src/chipwar.ts:1-1](../../../apps/server/src/chipwar.ts#L1-L1)

Observations on coupling:

- `season.ts` imports both `@novus/shared` and `./chipwar`, making it the heaviest leaf of the dependency tree; this is intentional since chip-war timing and drilling thresholds are part of the season rules.
- `seasonTick.ts` is deliberately tiny and stateless, depending only on `season.ts` types and functions — ideal for swapping in another scheduler later.
- `factions.ts` has zero internal dependencies beyond `Db` and `@novus/shared`, keeping pot arithmetic free of side effects.
- There is **no circular import**: the edge graph is strictly acyclic.

**Section sources**
- [apps/server/src/season.ts:1-5](../../../apps/server/src/season.ts#L1-L5)
- [apps/server/src/seasonTick.ts:1-2](../../../apps/server/src/seasonTick.ts#L1-L2)

## Performance Considerations

- All writes that affect ranking consistency happen inside `db.transaction`, so `runChipWar` is atomic: if the pot-to-score transfer succeeds but the drill refresh fails, the entire operation rolls back and `checkFinal` never observes a partially-translated season. The same applies to `checkFinal`.
- `refreshDrill5` issues one correlated `UPDATE ... = (SELECT COUNT(...) GROUP BY faction)` statement per refresh rather than loading all `players` rows into JavaScript and computing locally. For a large player table this shifts the aggregation cost into the database engine, which is the expected trade-off given that `checkFinal` runs once per chip-war tick or per window boundary rather than per request.
- `ranking(db)` re-reads `factions` from the database on every call. Because it is called from hot paths (`/api/season` and after every transaction) and the `factions` table is typically a handful of rows, this pattern trades a small amount of memory for simplicity and correctness — there is no in-process cache of faction rows anywhere in the server.
- `nextChipWarAt` allocates a temporary `Date` object on every call. Since it is invoked twice per tick (once in `isDepositWindow` and once in the route handler) plus once per chip-war evaluation, the allocation is negligible relative to the round-trip latency.
- `verifyDesantToken` computes the HMAC twice (once to validate, once implicitly inside the `try` block's buffer creation) and performs a constant-time comparison only after a cheap `Buffer.byteLength` check, avoiding branch divergence on mismatched lengths.

## Troubleshooting Guide

### Stalled seasons (never leave `pending`)

**Symptoms:** `/api/season` reports `{ state: 'pending', startedAt: null, endedAt: null }` indefinitely despite chips being deposited.

**Likely causes and checks:**

1. **Tick is not being invoked.** `runSeasonTick` is the *only* path that advances the season. If the scheduler exits early, calls `runChipWar` with a stale clock, or catches the exception before reaching `broadcast`, the season stays `pending` forever. Verify that the caller passes a monotonic `now()` and that `onError` is not swallowing errors.
2. **Clock skew backward.** `nextChipWarAt(anchor)` uses strict inequality: if `now` ever goes backwards past `anchor`, the candidate may stay behind the wall-clock and the window is never satisfied. Supply a monotonically increasing clock from the host environment rather than delegating to `Date.now()` on a machine whose time drifts.
3. **Duplicate `id` row prevents activation.** `INSERT OR IGNORE` silently skips a re-creation attempt, but the activation query `WHERE id = 1 AND state = 'pending'` will also skip any subsequent call once `started_at` is written — which is the intended behaviour. A `started_at` that is somehow set without `state` being updated (manual repair) would make `runChipWar` consider the season already active without a chip-war ever running; re-seed `season` with `state = 'pending'`.
4. **Database connection errors.** `runSeasonTick` isolates exceptions via `onError` (defaulting to `console.error('chip war tick failed:', error)`). Inspect the console log for stack traces originating from `db.prepare(...)` calls — a corrupted schema or disconnected SQLite WAL file surfaces here rather than crashing the server.

Recovery option (from the test harness): call `start(db, now)` to ensure the seed row exists, then advance the clock past `nextChipWarAt(clock())` and invoke `runSeasonTick` again. Because `INSERT OR IGNORE` is idempotent and the activation guard requires `state = 'pending'`, a retry against a repaired clock is safe.

**Section sources**
- [apps/server/src/season.ts:22-26](../../../apps/server/src/season.ts#L22-L26)
- [apps/server/src/season.ts:52-90](../../../apps/server/src/season.ts#L52-L90)
- [apps/server/src/seasonTick.ts:14-22](../../../apps/server/src/seasonTick.ts#L14-L22)

### Missed chip-wars (pots accumulating, no score)

**Symptoms:** `factors.pot` keeps growing while `factors.season_score` stays flat; the `chipwars` table has fewer rows than days elapsed.

**Checks:**

1. Confirm `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC` match the deployment timezone intent. They are currently `17` and `0` UTC, so if the server's wall clock is offset — or if the scheduler rounds to local time — the window slides away unnoticed.
2. Check that `runSeasonTick` is executed *at least once* per day near the deadline. Because `runChipWar` short-circuits on `now < nextChipWarAt(anchor)`, skipping an entire day simply defers the transfer to the next evaluation of `checkFinal` — so missed chip-wars degrade to late point collection rather than data loss, provided the scheduler eventually fires.
3. Inspect the `ran_at` column of `chipwars`: `NULL` here means the table was created but never written, which should be impossible unless the `INSERT` failed after the preceding transactions committed.
4. Verify the deposit gate isn't rejecting traffic: `/api/teleport/send` returns `403 { error: 'deposit window closed' }` outside the three-hour window ending at the chip-war. A client miscomputing `isDepositWindow` appears as silent failures rather than an API error if it never retries.

**Section sources**
- [apps/server/src/chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [apps/server/src/season.ts:52-90](../../../apps/server/src/season.ts#L52-L90)
- [shared/src/config.ts](../../../shared/src/config.ts)

### Signature mismatches on desant tokens

**Symptoms:** the verifying client receives `null` from `verifyDesantToken` even though the token was freshly requested from `/api/desant`.

**Diagnostic order:**

1. **Truncated or URL-encoded token.** `split('.')` requires exactly two segments; a missing segment or an embedded `.` inside the base64url encoding decodes as `null`. Base64url forbids `.`, so an actual period inside the body indicates a client re-escaped the token before sending it. Send the token verbatim.
2. **Mismatched secrets.** `HMAC-SHA256` is keyed on `ctx.config.desantSecret` at sign time and on the same value at verify time. If the second game caches an older secret (for example `DESANT_SECRET` changed between deployments), every old token becomes permanently invalid — which is the correct security property. Re-issue tokens after rotation.
3. **Altered payload.** Changing any field — even `place` or `multiplier` — recalculates the body hash and breaks verification. Treat the token as opaque after receipt.
4. **Malformed body.** If the HMAC matches but `JSON.parse` fails, `verifyDesantToken` returns `null` *without throwing*. This is by design and means the body was produced by a different schema version; increment `v` on the payload and reject unknown versions on the verifier.
5. **Type mismatch on the server side.** A client sending a `place` or `multiplier` other than the one returned from `/api/desant` will pass HMAC (because the token was minted correctly) but will disagree with the server-derived rank. Always compare the received `place`/`multiplier` against the fresh ranking at verification time, not just the payload.

Helpful reference for the exact format: the token is literally `<base64url(JSON body)>.<base64url(HMAC-SHA256 body)>`, and `makeDesantToken` returns `` `${body}.${signature}` `` directly, so no whitespace or padding is present.

**Section sources**
- [apps/server/src/desant.ts:45-76](../../../apps/server/src/desant.ts#L45-L76)

### General response shapes for the season endpoints

| Endpoint | Success shape | Failure shape | Status |
|---|---|---|---|
| `GET /api/season` | `{ season: { state, startedAt, endedAt }, ranking: RankRow[], nextChipWarAt: number, depositOpen: boolean, serverTime: number }` | none (errors bubble to the global handler) | `200` |
| `GET /api/desant` | `{ token: string, place: number, multiplier: number, final: boolean, secondGameUrl: string }` | `{ error: 'desant secret not configured' }` | `503` |
| `GET /api/desant` | — | `{ error: 'season not started', nextChipWarAt: number }` | `409` |
| `POST /api/teleport/send` | `{ player, sent: number, serverTime: number }` | `{ error: 'deposit window closed' }` | `403` |

**Section sources**
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)

## Conclusion

The season, chip-war, faction, and desant modules form a clean, layered system built around two stable invariants: (1) the season transitions irreversibly from `pending` to `active` to `ended`, with the transition timestamps recorded as `createdAt`, `startedAt`, and `endedAt` anchors; (2) every monetary effect — adding to a pot and transferring it into `season_score` — is wrapped in a database transaction so partial failures cannot corrupt the leaderboard.

The key design decisions worth preserving are:

- **Schedule-driven, not request-driven progression.** Seasons advance through `runSeasonTick`, which normalises the chip-war decision and broadcasts a single canonical message only on state change.
- **Deterministic tie-breaking.** Ranking order is fully defined by `(seasonScore desc, drill5Count desc, scoreReachedAt asc)`, giving place and multiplier unambiguous values regardless of insert order.
- **Guarded finalisation.** Both the drill threshold and the 60-day expiry are evaluated on every tick, including inside the non-chip-war branch, so a season closes promptly rather than drifting.
- **Cryptographic proof with defensive parsing.** The desant token is a self-contained signed blob that never throws on bad input, returning `null` so callers can treat it as "unverified".

For anyone extending these systems, the recommended approach is to add new constants to `shared/src/config.ts`, wire them into the existing pure functions in `season.ts` / `chipwar.ts`, and add assertions through the existing test files — the current coverage in `test/season.test.ts` and `test/seasonTick.test.ts` demonstrates the pattern for seeding a `:memory:` database, advancing a fake clock, and asserting intermediate persistence states.