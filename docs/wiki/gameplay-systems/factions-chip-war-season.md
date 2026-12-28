---
title: "Factions, Chip-War & Season Lifecycle"
source: qoder-repowiki
slug: "factions-chip-war-season"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gameplay-systems"
---
# Factions, Chip-War & Season Lifecycle

<cite>
**Referenced Files in This Document**
- [index.ts](../../../apps/server/src/index.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [config.ts](../../../shared/src/config.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Timeline Examples](#timeline-examples)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

This document describes the server-side competitive meta-loop that turns individual player ore deposits into a faction-wide competition and then resolves it into season rankings with place multipliers. The loop has four cooperating layers:

- **Per-faction accounting** lives in `factions.ts`, which exposes `read` and `addToPot`. Each of the three factions — `crystal`, `vortex`, `shadow` — tracks a `pot` (raw units deposited since the last chip war), a `seasonScore` (sum of rolled pots across finished chip wars), a `drill5Count` (players reaching maximum drill level), and a `scoreReachedAt` timestamp.
- **Daily scheduling** lives in `chipwar.ts`, which computes the next daily UTC chip-war occurrence and whether the current moment falls inside the deposit window (`DEPOSIT_WINDOW_MS = 3 hours`).
- **Season lifecycle** lives in `season.ts`, driving the `pending → active → ended` state machine, rolling pot values into `season_score`, and resolving final places once every faction reaches `SEASON_DRILL5_TARGET` (500 players at drill level 5) or the hard deadline of `SEASON_MAX_DAYS` (60 days) expires.
- **Tick bridge** lives in `seasonTick.ts`, wrapping `runChipWar` on the server's 30-second heartbeat and broadcasting when a chip war runs or the season ends.

Everything is wired by a single `setInterval` started in `apps/server/src/index.ts`. When a chip war runs or a season ends, the new ranking is broadcast to all connected clients through the WebSocket hub created in `ws.ts`, and the client filters on `type === 'chipwar'` to refresh the HUD.

## Project Structure

The competitive meta-loop spans six small server modules plus shared configuration. The diagram below maps each file to its concrete responsibility.

```mermaid
graph TB
    subgraph "Shared"
        cfg["@novus/shared<br/>config.ts"]
        types["types.ts"]
    end
    subgraph "Server runtime"
        idx["index.ts<br/>server bootstrap + 30s setInterval"]
        st["seasonTick.ts<br/>runSeasonTick"]
        cw["chipwar.ts<br/>timing helpers"]
        sn["season.ts<br/>state machine"]
        fac["factions.ts<br/>FactionRow + addToPot"]
        ws["ws.ts<br/>WebSocket hub"]
        app["app.ts<br/>/api/teleport/send + /api/season"]
    end
    subgraph "Persistence"
        db[("SQLite database<br/>season / chipwars / factions / players")]
    end
    client["Client live.ts"]

    cfg --> cw
    cfg --> sn
    types --> sn
    idx --> st
    idx --> ws
    st --> sn
    sn --> fac
    sn --> cw
    sn --> db
    fac --> db
    app --> cw
    app --> fac
    idx --> db
    ws --> client
```

**Diagram sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [app.ts:300-330](../../../apps/server/src/app.ts#L300-L330)

**Section sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [config.ts:197-210](../../../shared/src/config.ts#L197-L210)

## Core Components

| Module | Exported Symbols | Responsibility |
|---|---|---|
| `chipwar.ts` | `nextChipWarAt(from)`, `isDepositWindow(now)` | Compute the next UTC daily chip-war occurrence and whether the current moment falls inside the deposit window |
| `season.ts` | `readSeason(db)`, `start(db, now)`, `ranking(db)`, `runChipWar(db, now)`, `checkFinal(db, now)`, `SeasonState`, `SeasonRow`, `RankRow` | State machine and season score aggregation |
| `factions.ts` | `read(db)`, `addToPot(db, faction, units)`, `FactionRow` | Read/write faction rows used by the season logic |
| `seasonTick.ts` | `runSeasonTick(db, now, broadcast, onError)`, `ChipWarMessage` | One season tick; broadcasts when a chip war ran or the season ended |
| `ws.ts` | `createHub(server)` | WebSocket broadcast hub used by `index.ts` |
| `index.ts` | server bootstrap, `setInterval(..., 30_000)` | Starts the server, seeds the season row, and drives the tick loop |
| `config.ts` | `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `DEPOSIT_WINDOW_MS`, `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `MAX_DRILL_LEVEL`, `PLACE_MULTIPLIER`, `FACTIONS` | Shared timing and balance constants |

**Section sources**
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [config.ts:197-210](../../../shared/src/config.ts#L197-L210)

## Architecture Overview

The scheduler is intentionally minimal: a cron-like `setInterval` probes a single-row `season` table plus a growing `chipwars` log, applying deterministic state transitions only when the wall-clock crosses the scheduled boundary.

```mermaid
sequenceDiagram
    participant Boot as "bootstrap (index.ts)"
    participant DB as "SQLite (season / chipwars / factions / players)"
    participant Tick as "setInterval (every 30s)"
    participant SW as "season.ts runChipWar"
    participant CW as "chipwar.ts nextChipWarAt"
    participant FAC as "factions.ts read/addToPot"
    participant ST as "seasonTick.ts"
    participant WSS as "ws.ts hub"

    Boot->>DB: openDb(DB_PATH)
    Boot->>SW: start(db, Date.now())
    Tick->>ST: runSeasonTick(db, Date.now(), broadcast)
    ST->>SW: runChipWar(db, now)
    SW->>DB: readSeason()
    alt already ended or never started
        SW-->>ST: { ran: false, ranking }
    else before next chip war
        SW->>SW: checkFinal(db, now)
        SW-->>ST: { ran: false, ended }
    else due
        SW->>CW: nextChipWarAt(anchor)
        CW-->>SW: candidate timestamp
        SW->>DB: transaction update season/factions/drills
        SW->>SW: checkFinal(db, now)
        SW-->>ST: { ran: true, ended, ranking }
        ST->>WSS: broadcast({ type: 'chipwar', ranking })
    end
```

**Diagram sources**
- [index.ts:36-47](../../../apps/server/src/index.ts#L36-L47)
- [seasonTick.ts:12-22](../../../apps/server/src/seasonTick.ts#L12-L22)
- [season.ts:56-99](../../../apps/server/src/season.ts#L56-L99)
- [chipwar.ts:4-13](../../../apps/server/src/chipwar.ts#L4-L13)
- [factions.ts:10-24](../../../apps/server/src/factions.ts#L10-L24)
- [ws.ts:8-15](../../../apps/server/src/ws.ts#L8-L15)

## Detailed Component Analysis

### Timing Helpers — `chipwar.ts`

#### `nextChipWarAt(from)`

Computes the next chip-war occurrence at or after `from`. It constructs a `Date.UTC` value using `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC` taken from the day of `from`. If that candidate is still ahead of `from` it returns it immediately; otherwise it rolls over to the next day by adding 24 hours in milliseconds. The function is idempotent and safe to call repeatedly with any anchor time.

#### `isDepositWindow(now)`

Returns `true` when the current moment lies within the `DEPOSIT_WINDOW_MS` (3 hours) preceding the next chip war, i.e. `now >= next - DEPOSIT_WINDOW_MS && now < next`. Clients use this to show the deposits-accepted banner and to gate certain UI flows. The HTTP route `/api/teleport/send` also gates itself with this check, returning 403 with `{ error: 'deposit window closed' }` when the window is closed.

```mermaid
flowchart TD
    Start(["nextChipWarAt(from)"]) --> Build["Build UTC date for CHIPWAR_HOUR_UTC / CHIPWAR_MINUTE_UTC on same day"]
    Build --> Check{"candidate > from ?"}
    Check -->|Yes| ReturnCandidate["Return candidate"]
    Check -->|No| RollOver["Return candidate + 24 * 3600 * 1000"]
    ReturnCandidate --> End(["Exit"])
    RollOver --> End
```

**Diagram sources**
- [chipwar.ts:4-11](../../../apps/server/src/chipwar.ts#L4-L11)

**Section sources**
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [app.ts:300-310](../../../apps/server/src/app.ts#L300-L310)
- [config.ts:197-199](../../../shared/src/config.ts#L197-L199)

### Faction Pot Accounting — `factions.ts`

`FactionRow` is a plain TypeScript value type representing one persisted faction record. Its fields deliberately use camelCase JavaScript property names while mapping onto snake_case SQLite columns.

| Field | Type | Source Column | Meaning |
|---|---|---|---|
| `id` | `FactionId` | `factions.id` | `'crystal'`, `'vortex'`, or `'shadow'` |
| `pot` | `number` | `factions.pot` | Total units credited to this faction since creation; reset per chip war |
| `seasonScore` | `number` | `factions.season_score` | Seasonal accumulation used by seasonal scoring |
| `drill5Count` | `number` | `factions.drill5_count` | Cumulative count toward drill level 5 achievement |
| `scoreReachedAt` | `number` | `factions.score_reached_at` | Epoch time when the faction obtained its current `seasonScore` |

`read(db)` re-executes `SELECT * FROM factions` and reconstructs objects, so later changes are reflected automatically. `addToPot(db, faction, units)` performs an incremental single-row update: `UPDATE factions SET pot = pot + ? WHERE id = ?`. Because it updates rather than replaces, repeated deposits within the same deposit window accumulate safely. It returns `void`, so callers must call `read` again if they need the new value.

```mermaid
classDiagram
    class FactionRow {
        +FactionId id
        +number pot
        +number seasonScore
        +number drill5Count
        +number scoreReachedAt
    }
    class Db {
        <<interface>>
        +prepare(sql) Statement
        +transaction(fn) Result
    }
    FactionRow --> Db : "persisted via"
```

**Diagram sources**
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)

**Section sources**
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [app.ts:300-330](../../../apps/server/src/app.ts#L300-L330)

### State Machine — `season.ts`

#### Types

| Symbol | Kind | Description |
|---|---|---|
| `SeasonState` | type alias | `'pending' \| 'active' \| 'ended'` |
| `SeasonRow` | interface | `state`, `createdAt`, `startedAt` (null until first chip war), `endedAt` |
| `RankRow` | interface | `faction`, `place`, `score`, `multiplier` |

#### `readSeason(db)`

Selects the single row keyed by `id = 1`. If absent it returns defaults: `state: 'pending'`, `createdAt: 0`, `startedAt: null`, `endedAt: null`. When present it normalizes `created_at`, coalesces `started_at`, and coalesces `ended_at`.

#### `start(db, now)`

Issues `INSERT OR IGNORE INTO season (...) VALUES (1, 'pending', ?)` with `now`. The `OR IGNORE` guarantees the season row is created exactly once even if bootstrap runs several times; subsequent calls silently do nothing. Note that this only persists the row — the season itself starts at the first chip war.

#### `ranking(db)`

Short-circuits to `[]` while `season.state === 'pending'`, reflecting that no place assignments have been earned yet. Once active, it reads all factions, sorts by descending `seasonScore`, then descending `drill5Count`, then ascending `scoreReachedAt`. Each entry receives `place = index + 1` and `multiplier = PLACE_MULTIPLIER[index] ?? 1`.

#### `runChipWar(db, now)` — step-by-step

1. Load the current season anchor and state via `readSeason`.
2. Early return `{ ran: false, ended: false, ranking }` when the season already ended or when `createdAt === 0` (no bootstrap has ever run). We still return the current ranking so callers get usable data.
3. Look up `SELECT MAX(ran_at) AS last FROM chipwars`. If none exists, `last.last` is `null`.
4. Set `anchor = last.last ?? season.createdAt`. Using the last run as the scheduling anchor prevents double-counting across restarts because `MAX(ran_at)` survives restarts.
5. Guard that no further work happens before the scheduled slot via `nextChipWarAt(anchor)`. On every quiet tick between chip wars the branch also calls `checkFinal(db, now)`, so the season can still transition to `ended` without running a chip war.
6. Inside `db.transaction(...)`: transition `pending → active` while writing `started_at = now`, gated by `WHERE state = 'pending'`; add each non-zero `pot` into `season_score` and set `score_reached_at = now`; zero out every `pot`; recalculate `drill5_count` via `refreshDrill5`; insert a `chipwars` log row with `ran_at`.
7. After the transaction, call `checkFinal(db, now)` to detect end-of-season, then return `{ ran: true, ended, ranking }`.

#### `checkFinal(db, now)`

1. If `season.state === 'ended'`, return `{ ended: true }`.
2. If the season is not `active` or `startedAt` is null, return `{ ended: false }`.
3. Count players per faction where `drill = MAX_DRILL_LEVEL` (5) via `GROUP BY faction`. Every faction must have at least `SEASON_DRILL5_TARGET` (500) such players.
4. Compute `expired = now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000`.
5. If neither condition holds, return `{ ended: false }`.
6. Otherwise, refresh `drill5_count` and write `state = 'ended'` with `ended_at = now`.

```mermaid
stateDiagram-v2
    [*] --> pending : "start(db, now) creates row"
    pending --> active : "runChipWar(db, now) runs first chip war"
    active --> active : "runChipWar rolls pot into season_score"
    active --> ended : "every faction >= SEASON_DRILL5_TARGET or season expired"
    ended --> [*]
```

**Diagram sources**
- [season.ts:18-99](../../../apps/server/src/season.ts#L18-L99)

#### Where `seasonScore` Is Written

`seasonScore` (column `season_score`) is written exclusively inside `runChipWar` during the transaction: `UPDATE factions SET season_score = season_score + pot, score_reached_at = ? WHERE pot > 0`. It is never touched directly by `addToPot` or the deposit endpoint. The `scoreReachedAt` column records the epoch millisecond when that particular `pot` was rolled in.

**Section sources**
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [config.ts:197-210](../../../shared/src/config.ts#L197-L210)

### Season Tick — `seasonTick.ts`

`runSeasonTick(db, now, broadcast, onError)` wraps `runChipWar(db, now)` in a try/catch. On success, if `result.ran || result.ended`, it broadcasts `{ type: 'chipwar', ranking: result.ranking }` through the provided callback. Failures are routed to `onError`, which defaults to logging instead of crashing the process.

**Section sources**
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

### Server Bootstrap and 30-Second Tick — `index.ts`

The server opens the SQLite database, creates a `TokenBucket` limiter, initializes Express, builds a `Hub` via `createHub`, calls `start(ctx.db, Date.now())`, and installs a `setInterval` that fires every 30,000 ms calling `runSeasonTick(ctx.db, Date.now(), (message) => hub.broadcast(message))`. Errors thrown inside the tick bubble into the global unhandled-rejection path, but `runSeasonTick` itself swallows failures through `onError`, so a failed tick does not crash the whole server and the next tick will retry.

The `broadcast` lambda forwards the message into `hub.broadcast(message)`, which serializes it to JSON and sends it to every socket whose `readyState === 1`.

```mermaid
sequenceDiagram
    participant OS as "Node.js event loop"
    participant Srv as "createServer(app)"
    participant Hub as "hub (ws.ts)"
    participant T as "setInterval (30s)"
    participant ST as "runSeasonTick"
    participant SN as "runChipWar"
    participant DB as "SQLite"

    OS->>Srv: createServer(createApp(ctx))
    OS->>SN: start(ctx.db, Date.now())
    OS->>Hub: createHub(server)
    OS->>T: setInterval(runSeasonTick, 30000)
    loop every 30 seconds
        T->>ST: runSeasonTick(ctx.db, Date.now(), broadcast)
        ST->>SN: runChipWar(db, now)
        alt chip war runs or season ended
            ST->>Hub: broadcast({ type: 'chipwar', ranking })
            Hub->>Hub: send JSON to every open socket
        else quiet tick
            ST-->>T: noop
        end
    end
```

**Diagram sources**
- [index.ts:36-47](../../../apps/server/src/index.ts#L36-L47)
- [seasonTick.ts:12-22](../../../apps/server/src/seasonTick.ts#L12-L22)
- [ws.ts:8-15](../../../apps/server/src/ws.ts#L8-L15)

**Section sources**
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

### Deposit Window Gate — `app.ts`

The `/api/teleport/send` route gates on `isDepositWindow(now)` and returns a 403 with `{ error: 'deposit window closed' }` when the window is closed. Inside the transaction it calls `addToPot`, saving both the player's updated contribution/deposited totals and the faction's incremented pot atomically. After the transaction it reads back the fresh faction rows and broadcasts the new pot with `type: 'faction'`. The `/api/season` GET endpoint exposes `nextChipWarAt(now)` and `isDepositWindow(now)` alongside the resolved ranking, giving the UI all the context it needs to render the countdown banner.

**Section sources**
- [app.ts:300-330](../../../apps/server/src/app.ts#L300-L330)
- [app.ts:436-450](../../../apps/server/src/app.ts#L436-L450)

### Client Broadcast Contract — `live.ts`

The client subscribes via `LIVE_EVENT` ('novus:live') and dispatches a custom `novus:live` event. It filters on `message.type === 'chipwar'` and invokes the handler exposed as `onChipWar`, exposing `ranking` to the HUD. The `LiveMessage` interface declares `type: 'faction' | 'chipwar'` with optional `faction`, `pot`, and `ranking` fields, matching the two broadcast topics emitted by the server — `type: 'faction'` for the per-deposit pot bump and `type: 'chipwar'` for the full ranking.

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

### Ranking Calculation and Place Multipliers

Place ordering uses three criteria in order: descending `seasonScore`, descending `drill5Count`, then ascending `scoreReachedAt`. The multiplier for each place comes from `PLACE_MULTIPLIER`, an array indexed by zero-based position: `[1.5, 1.2, 1.0]`. Index 0 (first place) gets 1.5x, index 1 (second place) gets 1.2x, index 2 (third place) gets 1.0x. Any place beyond index 2 falls back to `?? 1`. Because `ranking()` short-circuits to `[]` while the season is `pending`, no multiplier is ever computed before the first chip war has run.

```mermaid
flowchart TD
    Start(["ranking(db)"]) --> ReadSeason["readSeason(db)"]
    ReadSeason --> Pending{"state === 'pending' ?"}
    Pending -->|Yes| Empty["Return []"]
    Pending -->|No| ReadFactions["read(db) -> all faction rows"]
    ReadFactions --> Sort["Sort by: seasonScore DESC, drill5Count DESC, scoreReachedAt ASC"]
    Sort --> Map["Map index to place=index+1, multiplier=PLACE_MULTIPLIER[index] ?? 1"]
    Map --> End(["Return RankRow[]"])
```

**Diagram sources**
- [season.ts:32-44](../../../apps/server/src/season.ts#L32-L44)
- [config.ts:206](../../../shared/src/config.ts#L206)

## Dependency Analysis

The competitive meta-loop has shallow, acyclic dependencies. `season.ts` depends on `chipwar.ts` and `factions.ts`; `seasonTick.ts` depends on `season.ts`; `index.ts` wires them together; `app.ts` depends on `chipwar.ts` for the deposit window and on `factions.ts` for the pot increment. There is no circular dependency between these modules.

```mermaid
graph LR
    config["@novus/shared/config.ts"] --> chipwar["chipwar.ts"]
    config --> season["season.ts"]
    types["shared/types.ts"] --> season
    chipwar --> season
    factions["factions.ts"] --> season
    index["index.ts"] --> season
    index --> seasonTick["seasonTick.ts"]
    seasonTick --> season
    index --> ws["ws.ts"]
    app["app.ts"] --> chipwar
    app --> factions
```

**Diagram sources**
- [index.ts:1-14](../../../apps/server/src/index.ts#L1-L14)
- [seasonTick.ts:1-2](../../../apps/server/src/seasonTick.ts#L1-L2)
- [season.ts:1-6](../../../apps/server/src/season.ts#L1-L6)
- [chipwar.ts:1-1](../../../apps/server/src/chipwar.ts#L1-L1)
- [factions.ts:1-2](../../../apps/server/src/factions.ts#L1-L2)
- [app.ts:1-10](../../../apps/server/src/app.ts#L1-L10)

**Section sources**
- [index.ts:1-14](../../../apps/server/src/index.ts#L1-L14)
- [season.ts:1-6](../../../apps/server/src/season.ts#L1-L6)

## Performance Considerations

- **Tick frequency**: The 30-second interval balances responsiveness against disk writes. Each active chip war causes three `UPDATE` statements plus one `COUNT(*)` query; this is negligible at scale but keeps latency predictable.
- **Transaction boundaries**: All pot rollovers happen inside a single `db.transaction`, guaranteeing that `season_score`, `score_reached_at`, and `pot = 0` are applied atomically. A failure midway would roll everything back, preventing partially scored chip wars.
- **Query shape**: `refreshDrill5` uses a correlated subquery aggregating `COUNT(*)` from `players`. It is executed once per chip war, not per deposit, so the dominant cost is the `GROUP BY faction` scan, which is proportional to the number of players rather than the number of deposits.
- **Broadcast fan-out**: `hub.broadcast` iterates over all open sockets and serializes the message once per socket. During end-of-season resolution this means every connected client receives the full `ranking` array simultaneously.

## Timeline Examples

The following timelines illustrate day-to-day progress from the first deposit through chip war rollover and finally season end. Times are shown as UTC offsets relative to `CHIPWAR_HOUR_UTC = 17:00`.

### Day N — Deposits Accumulate

```mermaid
gantt
    title "Day N — deposits into faction pot"
    dateFormat HH:mm
    axisFormat %H:%M
    section Deposit window
    Window opens          :2026-12-23, 14:00, 1h
    Player deposits       :2026-12-23, 14:30, 30m
    Window closes         :2026-12-23, 17:00, 0h
    section Chip War
    Chip war rolls pot    :2026-12-23, 17:00, 0h
```

- `14:00–17:00`: `isDepositWindow(now)` is `true`; `/api/teleport/send` accepts requests and calls `addToPot`, which increments `factions.pot`.
- At `17:00`: `nextChipWarAt` returns the candidate for today. Since `now >= candidate`, `runChipWar` enters the transaction block, moves `pot` into `season_score`, zeroes `pot`, refreshes `drill5_count`, and logs the `chipwars.ran_at` timestamp. The season remains `active` unless the finality threshold is met.

### Day 1 — First Run After Bootstrap

| Time (UTC) | Action | Effect |
|---|---|---|
| boot | `startSeason(ctx.db, Date.now())` | Creates the `season` row with `state = 'pending'`, `created_at = bootTime`, `started_at = null` |
| t0..tN | `setInterval` ticks (every 30 s) | `nextChipWarAt(created_at)` is still ahead; `runChipWar` returns `{ ran: false, ended: false }` |
| 17:00 UTC | tick catches up | `runChipWar` transitions `pending → active`, writes `started_at`, rolls pot, inserts `chipwars` row |
| same tick | `checkFinal` | Both conditions false — season stays `active` |

### Day 2..M — Repeated Daily Chips

Each day the same cycle repeats: the `chipwars.ran_at` row becomes the `anchor`, so `nextChipWarAt(anchored_last_ran_at)` always points to the following day at 17:00 UTC. If the server sleeps past the exact second, the next wake-up still sees `now >= nextChipWarAt(anchor)` and processes the missed chip war exactly once — the `MAX(ran_at)` guard ensures no duplicates.

### End-of-Season Resolution

```mermaid
flowchart TD
    Tick["Every 30s tick"] --> Check{"runChipWar due?"}
    Check -->|No| Quiet["call checkFinal(db, now)"]
    Check -->|Yes| Roll["roll pot, set started_at, zero pot, log chipwars"]
    Roll --> FinalCheck["checkFinal(db, now)"]
    Quiet --> FinalCheck
    FinalCheck --> Everyone{"All factions >= 500 drill-5?"}
    FinalCheck --> Expired{"now >= startedAt + 60 days?"}
    Everyone -->|Yes| Ended["state = 'ended', ended_at = now"]
    Expired -->|Yes| Ended
    Everyone -->|No| Active["season stays active"]
    Expired -->|No| Active
    Ended --> Broadcast["rankings become immutable"]
```

**Diagram sources**
- [season.ts:56-99](../../../apps/server/src/season.ts#L56-L99)

Two independent triggers can close a season:

1. **Completeness trigger** — `checkFinal` groups `players` by `faction` where `drill = MAX_DRILL_LEVEL` and checks `FACTIONS.every(f => count[f] >= SEASON_DRILL5_TARGET)`. Once all three factions have at least 500 drill-5 players, the season ends on the next tick.
2. **Deadline trigger** — `now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000`. With `SEASON_MAX_DAYS = 60`, a season that never satisfies the completeness criterion still terminates after 60 days.

In both cases the sequence inside `checkFinal` refreshes `drill5_count` and writes `state = 'ended'` with `ended_at = now`. Subsequent `ranking()` calls continue to resolve places normally, because the `pending` shortcut only applies to the `pending` state — once `ended`, ranking is fully computed.

## Troubleshooting Guide

### Missing score updates when a season never transitions

If `seasonScore` never changes, verify that `runChipWar` actually reached the transaction block. Common causes:

- `createdAt === 0`: `start(db, now)` was never called during bootstrap. `index.ts` calls `startSeason(ctx.db, Date.now())` immediately after creating the context, so a missing call indicates a code path that bypassed initialization.
- `nextChipWarAt(anchor)` returned a future time because the schedule clock drifted past the chip-war hour without the service running. The guard `if (now < nextChipWarAt(anchor)) return ...` skips the update.
- `season.state === 'ended'`: an earlier `checkFinal` already finalized the season. Query `season.state` and `ended_at` to confirm.

Because `ranking(db)` returns `[]` while `pending`, clients seeing an empty ranking mean the season has not yet advanced — not that scoring is broken.

### Duplicate deposits across timezones

The deposit window is defined purely by wall-clock milliseconds in UTC, so local timezone differences cannot create duplicates as long as both client and server agree on `now`. The window is `now >= next - DEPOSIT_WINDOW_MS && now < next`, with the upper bound exclusive. Two deposits landing in the same 3-hour window both call `addToPot`, which uses `pot = pot + ?`, so they accumulate correctly rather than overwrite. If you see unexpected duplicate counts, inspect the client's reported `serverTime` (returned by the status endpoint alongside `nextChipWarAt` and `depositOpen`) and compare it with the server's wall clock; a large skew is the usual cause.

### Debugging why a faction's pot appears unrounded

`pot` and `season_score` are persisted as integers and accumulated with integer addition. There is no rounding logic anywhere in the pipeline — `addToPot` adds integers, `runChipWar` adds integers, and the ranking sorts integers. If a value appears fractional, it originates in a client-side calculation or a view layer, not in the server accumulator. Always round only in presentation code, never in persistence.

### Why `ranking` is empty before the first chip war

`ranking()` returns `[]` while `season.state === 'pending'`. The season only becomes `active` when the first chip war runs, which only happens when `runChipWar` finds `now >= nextChipWarAt(anchor)`. Until then, `multiplier` is never assigned and `place` is undefined. This is by design: no place assignment exists until at least one chip war has completed.

### Clock drift and timezone assumptions

All scheduling constants are explicitly UTC: `CHIPWAR_HOUR_UTC = 17`, `CHIPWAR_MINUTE_UTC = 0`. `nextChipWarAt` constructs timestamps with `Date.UTC` and uses `getUTCMonth`/`getUTCDate`/`getUTCFullYear`, so the schedule is invariant under the host's local timezone setting. The only assumption is that the server's system clock approximates real time closely enough that `setInterval(Date.now(), 30_000)` fires within the expected window. If `systemctl` or a container orchestrator pauses the process, the next wake-up simply sees a much larger `now`, and the next chip war will fire on the next tick. Use a monotonic reference only for ordering; wall-clock remains the authority.

**Section sources**
- [season.ts:32-44](../../../apps/server/src/season.ts#L32-L44)
- [season.ts:56-99](../../../apps/server/src/season.ts#L56-L99)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [factions.ts:10-24](../../../apps/server/src/factions.ts#L10-L24)
- [index.ts:36-47](../../../apps/server/src/index.ts#L36-L47)
- [app.ts:300-330](../../../apps/server/src/app.ts#L300-L330)

## Conclusion

Novus-9's competitive meta-loop composes four small, low-coupling modules around a single shared configuration surface. The `factions` module owns raw accounting; `chipwar` owns deterministic UTC scheduling; `season` owns the `pending → active → ended` state machine and final place resolution; `seasonTick` bridges the 30-second heartbeat to broadcasts through `ws`. The deposit window acts as the only admission gate, and the transaction in `runChipWar` guarantees atomicity of pot rollover, drill-level recalculation, and chip-war logging. Two independent termination conditions — completeness across all factions and a 60-day hard deadline — drive the finalization of `checkFinal`, after which `ranking()` produces stable place assignments with `PLACE_MULTIPLIER` multipliers. The client's `LiveMessage` contract — `type: 'faction'` for per-depot bumps and `type: 'chipwar'` for full rankings — keeps the HUD in lockstep with the resolved standings.