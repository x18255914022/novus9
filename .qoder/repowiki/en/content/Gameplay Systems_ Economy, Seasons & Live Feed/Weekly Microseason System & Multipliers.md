# Weekly Microseason System & Multipliers

<cite>
**Referenced Files in This Document**
- [week.ts](file://shared/src/sim/week.ts)
- [config.ts](file://shared/src/config.ts)
- [mining.ts](file://shared/src/sim/mining.ts)
- [megavein.ts](file://shared/src/sim/megavein.ts)
- [season.ts](file://apps/server/src/season.ts)
- [seasonTick.ts](file://apps/server/src/seasonTick.ts)
- [app.ts](file://apps/server/src/app.ts)
- [week.ts](file://apps/client/src/ui/week.ts)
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

The weekly microseason system adds a time-based rhythm to ore mining and season scoring. It divides time into seven-day cycles anchored to **Chip War** sessions (weekly automatic pot transfers), defines colored days Mon–Thu that double production of matching base ore, a Friday with rare-ore boost, a Chip War close window on Saturday, and Sunday abundance plus a microseason-win contribution bonus. All timing logic lives in shared utilities so both server simulation and client UI can agree on "what day it is".

This document verifies each behavior against the implementation, documents the constants, the branching conditions (`now !== undefined`), and the storage/API surfaces where microseasons are stored and exposed.

**Section sources**
- [config.ts:200-227](file://shared/src/config.ts#L200-L227)
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)

## Project Structure

The microseason mechanic spans three layers:

| Layer | Owning files | Responsibility |
|---|---|---|
| Configuration & calendar math | `shared/src/config.ts`, `shared/src/sim/week.ts` | Constants (`DAY_MS`, `WEEK_MS`, anchor), weekday/index helpers, multiplier functions |
| Simulation integration | `shared/src/sim/mining.ts`, `shared/src/sim/megavein.ts` | Apply multipliers to mine/mega-hit drops when `now` is provided |
| Server lifecycle | `apps/server/src/season.ts`, `apps/server/src/seasonTick.ts`, `apps/server/src/app.ts` | Store microseason rows/gains, close on Saturdays, publish via `/api/season` |
| Client rendering | `apps/client/src/ui/week.ts` | Strip/banner/summary using the same constants and helpers |

```mermaid
graph TB
    subgraph "Shared Library"
        CFG["config.ts<br/>constants"]
        WK["sim/week.ts<br/>calendar + multipliers"]
        MIN["sim/mining.ts<br/>rollTap"]
        MV["sim/megavein.ts<br/>megaVeinDrops"]
    end
    subgraph "Server"
        SEASON["season.ts<br/>microseasons + gains"]
        TICK["seasonTick.ts<br/>runSeasonTick"]
        APP["app.ts<br/>rollTap calls"]
    end
    subgraph "Client"
        WUI["ui/week.ts<br/>strip / banner / summary"]
    end
    CFG --> WK
    WK --> MIN
    WK --> MV
    WK --> WUI
    MIN --> APP
    MV --> APP
    APP --> SEASON
    TICK --> SEASON
    WUI --> APP
```

**Diagram sources**
- [config.ts:200-227](file://shared/src/config.ts#L200-L227)
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)
- [mining.ts:1-50](file://shared/src/sim/mining.ts#L1-L50)
- [megavein.ts:1-45](file://shared/src/sim/megavein.ts#L1-L45)
- [season.ts:1-120](file://apps/server/src/season.ts#L1-L120)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)

**Section sources**
- [config.ts:200-227](file://shared/src/config.ts#L200-L227)
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)

## Core Components

### Calendar Constants (`shared/src/config.ts`)

| Constant | Value | Meaning |
|---|---|---|
| `DAY_MS` | 86_400_000 | One UTC day in ms |
| `WEEKDAY_OFFSET` | 3 | Aligns POSIX epoch Thursday to Monday=0 numbering |
| `WEEK_MS` | `7 * DAY_MS` | Length of one microseason cycle |
| `MICROSEASON_ANCHOR_MS` | `2 * DAY_MS + CHIPWAR_HOUR_UTC * 3_600_000` | First Saturday 17:00 UTC since epoch (03 Jan 1970) |
| `COLOR_DAY_BY_WEEKDAY` | `['black','blue','green','red']` | Indices 0–3 map to colored days Mon–Thu |
| `COLOR_DAY_MULT` | 2 | Base ore ×2 on its color day |
| `RARE_DAY_MULT` | 1.5 | Rare-ore chance ×1.5 on Friday |
| `SUNDAY_BASE_MULT` | 1.25 | Base ore +25% on Sunday |
| `WINNER_CONTRIBUTION_MULT` | 1.25 | Contributor payout +25% for winning faction on Sunday |

The anchor is computed from `CHIPWAR_HOUR_UTC` (17) and `CHIPWAR_MINUTE_UTC` (0); `MICROSEASON_ANCHOR_MS = 2 * DAY_MS + 17 * 3_600_000`. Because `DAY_MS` steps in whole days and the offset starts on Thursday (offset 3), this lands on Saturday 17:00 UTC.

**Section sources**
- [config.ts:150-227](file://shared/src/config.ts#L150-L227)

### Week Helpers (`shared/src/sim/week.ts`)

| Function | Input | Output | Notes |
|---|---|---|---|
| `weekdayOf(now)` | timestamp | 0–6 (Mon=0 … Sun=6) | Uses `WEEKDAY_OFFSET` and floor division by `DAY_MS`; day boundary is 00:00 UTC |
| `colorDayOf(now)` | timestamp | `BaseColor \| null` | Returns black/blue/green/red for indices 0–3, null otherwise |
| `isRareDay(now)` | timestamp | boolean | True only for index 4 (Friday) |
| `isSunday(now)` | timestamp | boolean | True only for index 6 |
| `microSeasonIndexOf(now)` | timestamp | number | `floor((now - MICROSEASON_ANCHOR_MS) / WEEK_MS)` |
| `baseOreMultiplier(color, now)` | BaseColor, timestamp | number | Color match → `COLOR_DAY_MULT`, then multiply by `SUNDAY_BASE_MULT` if Sunday |
| `rareChanceMultiplier(now)` | timestamp | number | Friday → `RARE_DAY_MULT`, else 1 |
| `contributionMultiplier(now, isWinner)` | timestamp, boolean | number | Sunday AND winning faction → `WINNER_CONTRIBUTION_MULT`, else 1 |

The docstring notes the UTC midnight boundary explicitly: the day wraps at 00:00 UTC. `weekdayOf` normalizes modulo results with `(x % 7 + 7) % 7` to handle pre-anchor timestamps producing negative day numbers.

**Section sources**
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)

## Architecture Overview

The flow below shows how a single tap branches into microseason math and how the server persists microseason gains.

```mermaid
sequenceDiagram
    participant Client as "Client app"
    participant App as "server app.ts"
    participant Mining as "sim/mining.ts"
    participant Week as "sim/week.ts"
    participant Season as "server season.ts"
    participant DB as "sqlite microseasons / gains"

    Client->>App: POST /mine {veinColor}
    App->>Mining: rollTap(state, rng, veinColor, dailyYield, now)
    Mining->>Week: baseOreMultiplier(color, now)   // only if now !== undefined
    Week-->>Mining: COLOR_DAY_MULT or SUNDAY_BASE_MULT
    Mining->>Week: rareChanceMultiplier(now)     // only if now !== undefined
    Week-->>Mining: RARE_DAY_MULT or 1
    Mining-->>App: TapResult {base, rare}
    App->>DB: persist mined state (incl. chips / score)
    Note over Season,DB: Later runChipWar() moves pot to season_score
    Season->>Season: pickMicroSeasonWinner(gains)   // Sat 17:00 close
    Season->>DB: UPDATE microseasons SET winner / closed_at
    Season-->>Client: GET /api/season {idx, gains, winner, winnerActive}
```

**Diagram sources**
- [app.ts:200-260](file://apps/server/src/app.ts#L200-L260)
- [mining.ts:120-160](file://shared/src/sim/mining.ts#L120-L160)
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)
- [season.ts:150-215](file://apps/server/src/season.ts#L150-L215)

## Detailed Component Analysis

### Calendar Math and Day Coloring

`weekdayOf` computes the UTC day index using `WEEKDAY_OFFSET = 3`, so Unix epoch Thursday becomes Monday = 0. The day boundary is exactly 00:00 UTC because it uses `Math.floor(now / DAY_MS)`. `colorDayOf` indexes `COLOR_DAY_BY_WEEKDAY`, returning `null` for Fri/Sat/Sun.

```mermaid
flowchart TD
    Start(["weekdayOf(now)"]) --> Divide["day = floor(now / DAY_MS)"]
    Divide --> Normalize["index = ((day + WEEKDAY_OFFSET) % 7 + 7) % 7"]
    Normalize --> ReturnIdx["Return 0..6 (Mon..Sun)"]
    ReturnIdx --> ColorCheck{"index < 4?"}
    ColorCheck -->|Yes| ColorDay["colorDayOf returns COLOR_DAY_BY_WEEKDAY[index]"]
    ColorCheck -->|No| NullDay["colorDayOf returns null (Fri/Sat/Sun)"]
```

**Diagram sources**
- [week.ts:10-20](file://shared/src/sim/week.ts#L10-L20)
- [config.ts:208-216](file://shared/src/config.ts#L208-L216)

### Base-Ore Multiplier Logic

`baseOreMultiplier(color, now)` composes two independent factors: a per-color day factor (`COLOR_DAY_MULT = 2` when the day's color matches) and a Sunday factor (`SUNDAY_BASE_MULT = 1.25`). Both multiply; a Sunday that is also a color day yields `2 × 1.25 = 2.5` for that color.

```mermaid
flowchart TD
    Entry(["baseOreMultiplier(color, now)"]) --> CheckColor["colorDayOf(now) === color ? COLOR_DAY_MULT : 1"]
    CheckColor --> CheckSunday["isSunday(now) ? SUNDAY_BASE_MULT : 1"]
    CheckSunday --> Compose["return colorFactor * sundayFactor"]
```

**Diagram sources**
- [week.ts:35-42](file://shared/src/sim/week.ts#L35-L42)
- [config.ts:214-220](file://shared/src/config.ts#L214-L220)

### Rare-Chance Multiplier

`rareChanceMultiplier(now)` returns `RARE_DAY_MULT = 1.5` only on Friday (weekday index 4). It does not stack with the color-day multiplier, since rarity is orthogonal to base color.

**Section sources**
- [week.ts:44-48](file://shared/src/sim/week.ts#L44-L48)

### Contribution Multiplier

`contributionMultiplier(now, isWinner)` applies `WINNER_CONTRIBUTION_MULT = 1.25` only when **both** Sunday and the faction won the most recent microseason are true. This affects deposit rewards submitted during the Sunday abundance window.

**Section sources**
- [week.ts:50-54](file://shared/src/sim/week.ts#L50-L54)

### Microseason Index Anchor

`microSeasonIndexOf(now)` floors the elapsed time relative to `MICROSEASON_ANCHOR_MS`. Negative indices exist for any timestamp before the anchor (before 03 Jan 1970). The anchor is Saturday 17:00 UTC, so each microseason begins at the next Chip War session after that Saturday 17:00.

**Section sources**
- [week.ts:30-33](file://shared/src/sim/week.ts#L30-L33)
- [config.ts:222-227](file://shared/src/config.ts#L222-L227)

### Integration Point: `rollTap`

`rollTap` is the primary mining entry point. Its `now` parameter is optional; when undefined, both multipliers default to `1` (no weekly effect). When defined, it calls `baseOreMultiplier(color, now)` for base ore amount and `rareChanceMultiplier(now)` for rare-roll probability — evaluated **before** `yieldMul` (daily limit scaling) for rare rolls, as documented in the source comment.

```mermaid
flowchart TD
    Entry(["rollTap(state, rng, veinColor?, yieldMul, now?)"]) --> Level["Compute level (veinColor shortcut or cascade)"]
    Level --> Color["Pick base color"]
    Color --> NowCheck{"now !== undefined?"}
    NowCheck -->|No| NoMulti["baseMul = 1, rareMul = 1"]
    NowCheck -->|Yes| ApplyMulti["baseMul = baseOreMultiplier(), rareMul = rareChanceMultiplier()"]
    NoMulti --> Build["Build {base, rare}"]
    ApplyMulti --> Build
    Build --> Return(["Return TapResult"])
```

**Diagram sources**
- [mining.ts:120-160](file://shared/src/sim/mining.ts#L120-L160)

### Integration Point: Mega-Vein Drops

`megaVeinDrops(state, now?: number)` produces guaranteed drops for all four base colors. It applies `baseOreMultiplier(color, now)` per color when `now` is present — meaning mega hits also benefit from color days and Sunday abundance, but never from Friday rarity.

**Section sources**
- [megavein.ts:1-45](file://shared/src/sim/megavein.ts#L1-L45)

### Server-Side Storage: microseasons & microseason_gains

`readMicroSeason(db, idx)` loads the header row from `microseasons` and then aggregates per-faction gains from `microseason_gains` (one row per `idx, faction` pair, merged with `ON CONFLICT ... DO UPDATE`). Closed microseasons expose `closed_at` and `winner`; open ones have `null` values.

`lastClosedMicroSeason(db)` queries `WHERE closed_at IS NOT NULL ORDER BY closed_at DESC, idx DESC LIMIT 1` to feed the last winner to clients.

**Section sources**
- [season.ts:55-100](file://apps/server/src/season.ts#L55-L100)

### Server-Side Close Logic: Saturday 17:00 UTC

In `runChipWar`, the scheduled chip war time determines whether this is a closing session: `const closing = weekdayOf(scheduled) === 5;` (Saturday). For a closing session:

1. `targetIdx = microSeasonIndexOf(scheduled - 1)` — the previous week's index, whose Chip War pot is being audited.
2. Insert (or ignore) the microseason row for `targetIdx`.
3. Insert per-faction `microseason_gains` rows via upsert.
4. `pickMicroSeasonWinner` selects the faction with the max gain; ties break by current ranking order (highest `seasonScore`, then drill-5 count, then earliest `scoreReachedAt`).
5. Update `microseasons` with `closed_at = scheduled` and `winner`.
6. Seed the next microseason row immediately so it exists before the next close.

The result includes a `ClosedMicroSeason` payload (`idx, winner, closedAt, gains`) propagated through `runSeasonTick` to the websocket broadcast.

```mermaid
flowchart TD
    Start(["runChipWar(now)"]) --> Sched["scheduled = nextChipWarAt(anchor)"]
    Sched --> IsSat{"weekdayOf(scheduled) === 5?"}
    IsSat -->|No| NonClose["targetIdx = microSeasonIndexOf(scheduled)"]
    IsSat -->|Yes| Close["targetIdx = microSeasonIndexOf(scheduled - 1)<br/>closing = true"]
    NonClose --> UpsertGains["INSERT gains per faction"]
    Close --> UpsertGains
    UpsertGains --> Winner{"closing?"}
    Winner -->|No| NoWin["closed = null"]
    Winner -->|Yes| Pick["pickMicroSeasonWinner(gains)<br/>UPDATE microseasons closed_at/winner"]
    Pick --> Next["INSERT OR IGNORE nextIdx"]
    Next --> Broadcast(["{ran:true, ended, ranking, microSeason}"])
```

**Diagram sources**
- [season.ts:155-215](file://apps/server/src/season.ts#L155-L215)
- [seasonTick.ts:1-27](file://apps/server/src/seasonTick.ts#L1-L27)

### API Exposure: `/api/season`

`readMicroSeasonState(db, now)` builds the `MicroSeasonState` returned by the season endpoint:

- `idx` — current microseason index (`microSeasonIndexOf(now)`).
- `gains` — per-faction accumulated gains for the current microseason.
- `winner` — winner of the most recently closed microseason.
- `winnerClosedAt` — when that microseason closed.
- `winnerActive` — true when the last winner exists AND `isSunday(now)` is true (winning faction bonus applies today).
- `nextBonusAt` — midnight of the next day (`(floor(now/DAY_MS)+1) * DAY_MS`).

The endpoint attaches the `microSeason` view alongside `ranking` and `chips`.

**Section sources**
- [season.ts:102-120](file://apps/server/src/season.ts#L102-L120)
- [app.ts:440-450](file://apps/server/src/app.ts#L440-L450)

### Client Rendering: `apps/client/src/ui/week.ts`

Three public renderers consume `MicroSeasonView` from the server and the same shared constants:

| Renderer | Purpose |
|---|---|
| `currentDayHint(now)` | Tooltip text: Chip War Saturday message, Sunday abundance message, or "today's color day" bonus |
| `renderWeekStrip(now)` | Seven `<span class="week-day">` items, the active one marked `active` |
| `renderWinnerBanner(player, microSeason)` | Banner showing last microseason winner; on Sunday adds "+N% к вкладу" and "ваша фракция" flag |
| `renderWeekSummary(player, microSeason, now)` | Combines strip, hint, banner, and per-faction gain totals |

`dayBonus(index)` maps an index (0–6) to a human label using `COLOR_NAMES`, `COLOR_DAY_MULT`, `RARE_DAY_MULT`, the literal string `'Чип-война'` for Saturday, and a percentage derived from `SUNDAY_BASE_MULT`.

**Section sources**
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)

## Dependency Analysis

```mermaid
graph LR
    CFG["config.ts"] --> WK["sim/week.ts"]
    WK --> MIN["sim/mining.ts"]
    WK --> MV["sim/megavein.ts"]
    WK --> WUI["client ui/week.ts"]
    MIN --> APP["server app.ts"]
    MV --> APP
    APP --> SEASON["server season.ts"]
    SEASON --> DB[("sqlite")]
    TICK["server seasonTick.ts"] --> SEASON
```

**Diagram sources**
- [config.ts:200-227](file://shared/src/config.ts#L200-L227)
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)
- [mining.ts:1-50](file://shared/src/sim/mining.ts#L1-L50)
- [megavein.ts:1-45](file://shared/src/sim/megavein.ts#L1-L45)
- [season.ts:1-120](file://apps/server/src/season.ts#L1-L120)
- [app.ts:200-260](file://apps/server/src/app.ts#L200-L260)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)

**Section sources**
- [week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)
- [season.ts:1-215](file://apps/server/src/season.ts#L1-L215)

## Performance Considerations

All week calculations are pure O(1) math: one `Math.floor`, one modulo, and a small array lookup. There are no loops, database access, or allocations inside the multiplier functions. The only cost outside these helpers is the microseason persistence layer, which runs once per chip war (once per week) and writes a handful of rows. Client rendering allocates one small DOM fragment per call but uses plain strings rather than a virtual tree.

## Troubleshooting Guide

| Symptom | Likely cause | Where to check |
|---|---|---|
| Multipliers silently ignored | `now` was `undefined` when calling `rollTap` / `applyMegaHit` | `mining.ts:120-160`, `megavein.ts:1-45` |
| Wrong day on first launch | Clock drift or wrong timezone at startup | `weekdayOf` uses UTC; verify host clock |
| Friday rare boost not visible | Rare chance already capped at 1 by `rareChance(state)` min-clamp | `mining.ts:38-40` |
| Duplicate gains after server restart | Gains persisted per `idx, faction`; idempotent upsert should prevent duplicates | `season.ts:190-200` |
| Sunday bonus banner shown unexpectedly | `winnerActive` requires both winner and `isSunday(now)` | `season.ts:102-120` |

**Section sources**
- [mining.ts:30-160](file://shared/src/sim/mining.ts#L30-L160)
- [megavein.ts:1-45](file://shared/src/sim/megavein.ts#L1-L45)
- [season.ts:102-215](file://apps/server/src/season.ts#L102-L215)

## Conclusion

The weekly microseason system is a clean separation between shared calendar math (`config.ts` + `sim/week.ts`), simulation branching (`sim/mining.ts` + `sim/megavein.ts` gated on `now`), server-side lifecycle with persistent microseasons and gains (`apps/server/src/season.ts`), and a thin client presentation layer (`apps/client/src/ui/week.ts`). Every multiplier has a named constant, every day has a clear rule, and the Saturday-close / Sunday-abundance / contributor-winner rules are enforced in one place. Because the logic is shared, the client and server cannot disagree about "what day it is", which is the key design property that keeps the strip/banner/summary consistent with actual drop amounts.