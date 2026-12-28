---
title: "Processor: Smelting & Auto Processing"
source: qoder-repowiki
slug: "processor-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Processor: Smelting & Auto Processing

<cite>
**Referenced Files in This Document**
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [types.ts](../../../shared/src/types.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [processor.test.ts](../../../shared/test/processor.test.ts)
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

The processor module implements two related ore progression actions: **smelting** and automatic ore processing. Both modify `PlayerState.stock`, but they produce fundamentally different economic tracking results.

Smelting converts several units of an existing ore level into one unit of the next higher ore level with the same color. It deliberately does not count as mined or processed material and does not affect daily quotas or quota-related counters. Automatic processing consumes full batches from stock, advances `processed` and `daily.processed`, and may generate enhancers through `processOre`.

Both features share their configuration values from the shared constant collection and delegate upgrade lifecycle management to the timer subsystem. Upgrading the smelt limit or auto processing rate happens through build queues and completion rather than direct mutation of `processor.smelt` or `processor.auto`.

This document explains branch mapping, interval computation, explicit mode selection, automatic best-stock selection, catch-up processing, remainder preservation, smelt validation, concrete usage examples, relationships with timers and `processOre`, and common pitfalls.

## Project Structure

```mermaid
graph TB
    Config["Constants<br/>ORE_LEVELS, ALL_COLORS,<br/>PROCESS_BATCH, SMELT_RATE,<br/>AUTO_PROCESS_*"] --> Processor["Processor Module"]
    Types["Types<br/>AutoProcessChoice,<br/>OreLevel, OreColor,<br/>PlayerState, ProcessorBranch"] --> Processor
    Mining["oreKey"] --> Enhancers
    Types --> Enhancers
    Enhancers["Enhancers<br/>processOre, processChance"] --> Processor
    TimerTypes["BuildTarget"] --> Timers
    Timers["Timers<br/>startBuild,<br/>completeBuilds"] --> Processor
    Processor --> PlayerState["PlayerState<br/>stock, processor,<br/>autoProcess, autoProcessAt"]
```

**Diagram sources**
- [processor.ts:1-10](../../../shared/src/sim/processor.ts#L1-L10)
- [enhancers.ts:1-13](../../../shared/src/sim/enhancers.ts#L1-L13)
- [timers.ts:1-13](../../../shared/src/sim/timers.ts#L1-L13)
- [types.ts:1-13](../../../shared/src/types.ts#L1-L13)

The module lives under `shared/src/sim`, alongside other independent simulation modules. It imports constant collections from the config layer, reads player state from `types.ts`, calls `enhancers.ts` for batch consumption and enhancement logic, and delegates processor build target lifecycle to `timers.ts`.

**Section sources**
- [processor.ts:1-10](../../../shared/src/sim/processor.ts#L1-L10)
- [types.ts:1-13](../../../shared/src/types.ts#L1-L13)

## Core Components

| Function | Input | Output | Primary Purpose |
|---|---|---|---|
| `branchOf` | `ProcessorBranch` | `'processor-auto' \| 'processor-smelt'` | Normalizes the short branch string into the build target identifier used by timers |
| `startBranchUpgrade` | `PlayerState`, branch, timestamp | Updated `PlayerState` or `null` | Starts a build queue entry for the selected processor branch |
| `autoProcessIntervalMs` | `PlayerState` | Milliseconds | Converts `processor.auto` into a millisecond interval |
| `setAutoProcess` | `PlayerState`, choice or `null` | Updated `PlayerState` | Stores an explicit `{level, color}` choice or disables automatic mode |
| `pickAuto` | `PlayerState` | Best level/color pair or `null` | Scans all ore levels and colors for the largest stack at or above `PROCESS_BATCH` |
| `runAutoProcess` | `PlayerState`, current time, random generator, ID factory | Updated `PlayerState` | Catches up offline time and processes eligible batches according to current mode |
| `canSmelt` | `PlayerState`, ore level, color, times | Boolean | Validates integer amount and smelt level permissions |
| `smelt` | `PlayerState`, ore level, color, times | Updated `PlayerState` or `null` | Deducts source units and adds target units without changing quota counters |

**Section sources**
- [processor.ts:11-15](../../../shared/src/sim/processor.ts#L11-L15)
- [processor.ts:17-19](../../../shared/src/sim/processor.ts#L17-L19)
- [processor.ts:21-23](../../../shared/src/sim/processor.ts#L21-L23)
- [processor.ts:25-27](../../../shared/src/sim/processor.ts#L25-L27)
- [processor.ts:29-41](../../../shared/src/sim/processor.ts#L29-L41)
- [processor.ts:43-81](../../../shared/src/sim/processor.ts#L43-L81)
- [processor.ts:83-99](../../../shared/src/sim/processor.ts#L83-L99)

## Architecture Overview

```mermaid
sequenceDiagram
    participant Caller as "Caller"
    participant Processor as "processor.ts"
    participant Timers as "timers.startBuild"
    participant Enhancers as "enhancers.processOre"
    participant Rng as "Random Source"

    Caller->>Processor: runAutoProcess(state, now, rng, newId)
    Processor->>Processor: read autoProcess and autoProcessAt
    Processor->>Processor: compute rawElapsed, elapsed, interval, due
    loop Each remaining attempt
        alt Choice already explicit
            Processor->>Processor: use level and color directly
        else Choice has mode
            Processor->>Processor: pickAuto scans ORE_LEVELS × ALL_COLORS
        end
        Processor->>Processor: verify PROCESS_BATCH threshold
        Processor->>Enhancers: processOre(level, color, rng, newId)
        Enhancers-->>Processor: updated state and possible enhancer
        Processor->>Processor: decrement left count
    end
    Processor->>Processor: preserve remainder only if fully satisfied and within catch-up ceiling
    Processor-->>Caller: updated PlayerState
```

**Diagram sources**
- [processor.ts:43-81](../../../shared/src/sim/processor.ts#L43-L81)
- [enhancers.ts:25-51](../../../shared/src/sim/enhancers.ts#L25-L51)

The processor functions are pure state transformers. They do not mutate `PlayerState`; callers must replace old state with returned state. Build upgrades pass through `timers.startBuild`, while actual ore advancement passes through `enhancers.processOre`.

## Detailed Component Analysis

### Branch Mapping and Upgrade Start

`branchOf` maps `'auto'` and `'smelt'` into the string identifiers `'processor-auto'` and `'processor-smelt'`. These identifiers correspond to the special `BuildTarget` type values recognized by `timers.buildLevel`, `upgradeCostFor`, and `startBuild`.

`startBranchUpgrade` forwards the normalized target plus the current timestamp to `startBuild`. It returns `null` when no upgrade can be started and otherwise returns updated state containing `buildReadyAt` with a future completion time.

```mermaid
flowchart TD
    Input["ProcessorBranch input"] --> Check{"Branch equals auto?"}
    Check -->|Yes| AutoTarget["Return processor-auto"]
    Check -->|No| SmeltTarget["Return processor-smelt"]
    AutoTarget --> StartCall["startBranchUpgrade calls startBuild"]
    SmeltTarget --> StartCall
    StartCall --> TimersResult{"Timers accepted build?"}
    TimersResult -->|Yes| UpdatedState["Updated PlayerState with queued build"]
    TimersResult -->|No| NullResult["Return null"]
```

**Diagram sources**
- [processor.ts:11-15](../../../shared/src/sim/processor.ts#L11-L15)
- [timers.ts:36-49](../../../shared/src/sim/timers.ts#L36-L49)

The important design boundary is that starting a processor upgrade never changes `processor.auto` or `processor.smelt` immediately. Those fields are incremented only by `completeBuilds`.

**Section sources**
- [processor.ts:11-15](../../../shared/src/sim/processor.ts#L11-L15)
- [timers.ts:36-49](../../../shared/src/sim/timers.ts#L36-L49)
- [timers.ts:51-69](../../../shared/src/sim/timers.ts#L51-L69)

### Automatic Interval Calculation

`autoProcessIntervalMs` multiplies `AUTO_PROCESS_INTERVAL_MIN[state.processor.auto]` by `60_000`. The index array is zero-based and ordered `[0, 60, 45, 30, 15, 5]`, so `auto = 1` produces a 60-minute interval and `auto = 5` produces a 5-minute interval.

If a caller interprets this value as minutes instead of milliseconds, subsequent elapsed calculations will produce too few attempts. Always treat the return value as a millisecond offset.

**Section sources**
- [processor.ts:21-23](../../../shared/src/sim/processor.ts#L21-L23)
- [config.ts:241-244](../../../shared/src/config.ts#L241-L244)

### Explicit Mode Selection

`setAutoProcess` creates an immutable copy of `PlayerState` and replaces `autoProcess`.

An explicit choice has the shape `{level, color}`. Passing `null` disables automatic processing entirely. When `runAutoProcess` receives a non-null explicit choice, it uses that exact level and color rather than scanning the inventory. A choice whose object contains a `'mode'` property is treated specially: the code detects `'mode' in choice` and runs `pickAuto` instead of using the object as coordinates. This distinction lets `{mode: 'auto'}` select the richest available ore while `{level, color}` locks a deterministic stream.

**Section sources**
- [processor.ts:25-27](../../../shared/src/sim/processor.ts#L25-L27)
- [processor.ts:55-56](../../../shared/src/sim/processor.ts#L55-L56)

### Automatic Stock Scanner

`pickAuto` performs a nested scan over `ORE_LEVELS` followed by `ALL_COLORS`. For each combination it reads `state.stock[\`${level}:${color}\`] ?? 0`.

It keeps the combination with the highest stock amount provided the amount meets the `PROCESS_BATCH` requirement. If several combinations tie, later iterations overwrite the earlier result because the comparison requires a strictly greater amount. Iteration order therefore becomes the tiebreaker.

```mermaid
flowchart TD
    Start["Begin scanner"] --> LevelLoop["Iterate ORE_LEVELS"]
    LevelLoop --> ColorLoop["Iterate ALL_COLORS"]
    ColorLoop --> ReadStock["Read stock[level,color] with empty default"]
    ReadStock --> Threshold{"Meets PROCESS_BATCH?"}
    Threshold -->|No| NextColor["Try next color"]
    Threshold -->|Yes| Compare["Compare with best found so far"]
    Compare --> Better{"Strictly larger?"}
    Better -->|Yes| UpdateBest["Update best level and color"]
    Better -->|No| KeepOld["Keep previous best"]
    UpdateBest --> NextColor
    KeepOld --> NextColor
    NextColor --> MoreColors{"More colors?"}
    MoreColors -->|Yes| ColorLoop
    MoreColors -->|No| MoreLevels{"More levels?"}
    MoreLevels -->|Yes| LevelLoop
    MoreLevels -->|No| ReturnBest["Return best or null"]
```

**Diagram sources**
- [processor.ts:29-41](../../../shared/src/sim/processor.ts#L29-L41)
- [config.ts:3-5](../../../shared/src/config.ts#L3-L5)

**Section sources**
- [processor.ts:29-41](../../../shared/src/sim/processor.ts#L29-L41)

### Catch-Up Auto Processing Loop

`runAutoProcess` handles three responsibilities:

1. Compute how much time has passed since `autoProcessAt`, clamped to `AUTO_PROCESS_CATCHUP_MS`.
2. Determine how many full intervals fit into the clamped elapsed time.
3. Repeatedly apply either the stored explicit choice or `pickAuto`, then call `processOre`.

A choice object that lacks a `'mode'` key is used directly as `{level, color}`. The loop validates that enough ore remains before each attempt, calls `processOre`, then advances state via `.state` and decrements `left`. It breaks when a choice is absent, when `pickAuto` finds no qualifying ore, or when stock falls below `PROCESS_BATCH`.

After the loop, the function preserves a sub-interval remainder only when `left === 0` and `rawElapsed <= AUTO_PROCESS_CATCHUP_MS`. In that case the stored anchor becomes `now - (elapsed % interval)` so partially elapsed work is not lost on the next call. Otherwise the anchor is reset to `now`, which intentionally resets progress when the offline window was large or an attempt could not complete.

```mermaid
flowchart TD
    Entry["runAutoProcess"] --> HasChoice{"autoProcess present?"}
    HasChoice -->|No| ReturnCurrent["Return unchanged state"]
    HasChoice -->|Yes| Anchor["Compute rawElapsed from anchor"]
    Anchor --> Clamp["Clamp elapsed to AUTO_PROCESS_CATCHUP_MS"]
    Clamp --> Interval["Compute interval from auto level"]
    Interval --> Due["Compute floor(elapsed / interval)"]
    Due --> Enough{"due greater than zero?"}
    Enough -->|No| ReturnCurrent
    Enough -->|Yes| LoopStart["Loop while left > 0"]
    LoopStart --> ModeCheck{"choice has mode?"}
    ModeCheck -->|Yes| UseExplicit["Use level and color"]
    ModeCheck -->|No| PickLevel["Call pickAuto"]
    UseExplicit --> ValidPick{"Choice exists?"}
    PickLevel --> ValidPick
    ValidPick -->|No| BreakLoop["Stop iterating"]
    ValidPick -->|Yes| BatchCheck{"Stock >= PROCESS_BATCH?"}
    BatchCheck -->|No| BreakLoop
    BatchCheck -->|Yes| Process["Call processOre"]
    Process --> Decrement["Decrement left"]
    Decrement --> LoopStart
    BreakLoop --> Remainder{"left === 0 and rawElapsed <= ceiling?"}
    Remainder -->|Yes| Preserve["Preserve elapsed % interval"]
    Remainder -->|No| Reset["Reset anchor to now"]
    Preserve --> Exit["Return updated state"]
    Reset --> Exit
```

**Diagram sources**
- [processor.ts:43-81](../../../shared/src/sim/processor.ts#L43-L81)
- [enhancers.ts:25-51](../../../shared/src/sim/enhancers.ts#L25-L51)
- [config.ts:242](../../../shared/src/config.ts#L242)

The loop calls `processOre` for each successful attempt and uses the returned `.state` value for every iteration. Because `left` is decremented independently of the clamping rule, any partial run resets the anchor. Offline catch-up is bounded at `AUTO_PROCESS_CATCHUP_MS`, which corresponds to 24 hours; longer idle periods are intentionally capped.

**Section sources**
- [processor.ts:43-81](../../../shared/src/sim/processor.ts#L43-L81)
- [config.ts:242](../../../shared/src/config.ts#L242)

### Enhanced Batch Consumption

`processOre` forms the stock key through `oreKey(level, color)` and verifies that the requested ore has at least `PROCESS_BATCH` units. If insufficient stock remains, it returns the original state and a null enhancer.

On success it creates an intermediate `spent` state that deducts exactly `PROCESS_BATCH` from stock, increments `processed` by `PROCESS_BATCH`, and increments `daily.processed` by the same amount. Enhancement probability comes from `processChance`, which combines base probability, per-level scaling, station-level bonus, and rare-color adjustment using `state.processor.auto`. If no enhancement succeeds, the spent state is still returned. On success it generates an enhancer whose type derives from the ore color and whose level is either `PROCESS_RARE_LEVEL` for rare ore or `1` otherwise.

```mermaid
flowchart TD
    Call["processOre(state, level, color, rng, newId)"] --> Key["Form oreKey from level and color"]
    Key --> Have["Read stock[key] with empty default"]
    Have --> Batch{"have >= PROCESS_BATCH?"}
    Batch -->|No| NoSpending["Return unchanged state and null enhancer"]
    Batch -->|Yes| Spend["Deduct PROCESS_BATCH, increment processed and daily.processed"]
    Spend --> Chance{"RNG below enhanced probability?"}
    Chance -->|No| ReturnSpent["Return spent state with null enhancer"]
    Chance -->|Yes| Type["Select enhancer type from ore color or roll BASE_COLORS"]
    Type --> Create["Create enhancer object with new id"]
    Create --> Append["Append enhancer to list"]
    Append --> ReturnEnhanced["Return state with enhancer"]
```

**Diagram sources**
- [enhancers.ts:25-51](../../../shared/src/sim/enhancers.ts#L25-L51)
- [enhancers.ts:16-23](../../../shared/src/sim/enhancers.ts#L16-L23)

**Section sources**
- [enhancers.ts:16-51](../../../shared/src/sim/enhancers.ts#L16-L51)
- [mining.ts:1-4](../../../shared/src/sim/mining.ts#L1-L4)

### Smelt Validation

`canSmelt` enforces five rules in order:

1. `times` must be an integer.
2. `times` must be at least 1.
3. `level` must be between 1 and 4 inclusive.
4. `level` must not exceed `state.processor.smelt`.
5. Source stock must contain at least `times * SMELT_RATE`.

A common mistake is passing a float such as `2.5`. JavaScript's `Number.isInteger(2.5)` is false, so `canSmelt` rejects it. Another common mistake is assuming level 5 smelting is allowed; the valid input range stops at 4 because the output would become level 5, which cannot be smelted further.

**Section sources**
- [processor.ts:83-87](../../../shared/src/sim/processor.ts#L83-L87)

### Smelt Execution

`smelt` calls `canSmelt` first. If validation fails, it returns `null`. Otherwise it forms a `source` key as `\`${level}:${color}\`` and a `target` key as `\`${level + 1}:${color}\``. It returns a new state where:

- The source balance decreases by `times * SMELT_RATE`.
- The target balance increases by `times`.

The implementation comment states explicitly that smelting does not count toward quota or `processed`. No field modifies `mined`, `processed`, or `daily`. This distinction is important for balance-sensitive UI and for testing assertions.

```mermaid
flowchart TD
    Call["smelt(state, level, color, times)"] --> Validate["canSmelt check"]
    Validate --> Allowed{"Allowed?"}
    Allowed -->|No| Reject["Return null"]
    Allowed -->|Yes| Source["source = level:color"]
    Source --> Target["target = (level + 1):color"]
    Target --> Deduct["Deduct times * SMELT_RATE from source"]
    Deduct --> Add["Add times to target"]
    Add --> Immutable["Return new PlayerState"]
```

**Diagram sources**
- [processor.ts:83-99](../../../shared/src/sim/processor.ts#L83-L99)

**Section sources**
- [processor.ts:83-99](../../../shared/src/sim/processor.ts#L83-L99)

### Concrete Examples

#### Example 1: Smelt Green Ore Level 1 Two Times

Input: `stock[oreKey(1, 'green')]` is 25.  
Desired action: smelt twice.  
Assumed rate: ten level 1 units become one level 2 unit.

Expected result after two smelts:

- `stock[oreKey(1, 'green')]` becomes 5.
- `stock[oreKey(2, 'green')]` becomes 2.
- `mined` stays equal to its prior contents.
- `processed` remains 0.

This demonstrates that smelting is purely a transformation, not production reporting.

**Section sources**
- [processor.test.ts:100-109](../../../shared/test/processor.test.ts#L100-L109)
- [processor.ts:83-99](../../../shared/src/sim/processor.ts#L83-L99)

#### Example 2: Run Auto Process Until Stock Is Gone

Set `processor.auto` to 2 and stock to 100 red ore at level 1. Set `autoProcess` to `{level: 1, color: 'red'}`.

With `AUTO_PROCESS_INTERVAL_MIN[2] = 30`, the interval is 1,800,000 ms.

First call with `now = interval`:

- Stock becomes 90.
- `processed` becomes 10.
- One enhancer is added.
- `autoProcessAt` moves to `interval`.

Second call with `now = interval * 2`:

- Stock becomes 80.

As long as each interval finishes and sufficient ore remains, the loop continues until ore drops below `PROCESS_BATCH`. Once below the batch threshold, the loop breaks and `autoProcessAt` is set to the current timestamp rather than preserving a subinterval remainder.

If more than 24 hours pass, the catch-up ceiling applies: 24 hours divided by 5 minutes (the maximum auto level) yields 288 attempts, consuming 2,880 ore at most regardless of how long the real clock jumped.

**Section sources**
- [processor.test.ts:28-49](../../../shared/test/processor.test.ts#L28-L49)
- [processor.test.ts:51-61](../../../shared/test/processor.test.ts#L51-L61)
- [processor.test.ts:67-86](../../../shared/test/processor.test.ts#L67-L86)
- [processor.ts:43-81](../../../shared/src/sim/processor.ts#L43-L81)
- [config.ts:241-242](../../../shared/src/config.ts#L241-L242)

#### Example 3: Select Deterministic Mode

Set `mode` to `{level: 2, color: 'green'}`. During `runAutoProcess`, the `!('mode' in choice)` branch is taken and the chosen level and color pair are used for every attempted interval.

Deterministic mode is useful when tests must avoid randomness or when a player wants to focus a particular ore stream. Note that even in deterministic mode, `processOre` can still fail to produce an enhancer based on RNG; the guarantee only applies to ore consumption, not to enhancement generation.

**Section sources**
- [processor.ts:55-56](../../../shared/src/sim/processor.ts#L55-L56)
- [processor.test.ts:88-98](../../../shared/test/processor.test.ts#L88-L98)

#### Example 4: Select Best Stock Automatically

Set `autoProcess` to `{mode: 'auto'}` with 20 red units and 40 blue units at level 1.

`pickAuto` scans both colors and selects blue because 40 is strictly greater than 20. After one successful batch, blue stock becomes 30 and red stock stays 20. Subsequent iterations continue choosing the largest available stack above `PROCESS_BATCH`. If the richest color ever dips below `PROCESS_BATCH`, the scanner skips it and may fall back to another qualifying ore.

**Section sources**
- [processor.ts:29-41](../../../shared/src/sim/processor.ts#L29-L41)
- [processor.test.ts:88-98](../../../shared/test/processor.test.ts#L88-L98)

#### Example 5: Upgrade and Complete Through Timers

Starting state contains 100 rare ore and `processor.auto` at 1. Calling `startBranchUpgrade(state, 'auto', 0)` accepts the cost and returns state with `processor.auto` at 2. Calling `completeTimers` after the required build time completes the build and raises `processor.auto` again. This confirms the upgrade path through the timer subsystem rather than direct assignment.

**Section sources**
- [processor.test.ts:111-122](../../../shared/test/processor.test.ts#L111-L122)
- [timers.ts:51-69](../../../shared/src/sim/timers.ts#L51-L69)
- [timers.ts:75-83](../../../shared/src/sim/timers.ts#L75-L83)

## Dependency Analysis

```mermaid
graph LR
    Config["Constants"] --> Processor["processor.ts"]
    Types["Types<br/>PlayerState, AutoProcessChoice,<br/>ProcessorBranch, OreLevel, OreColor"] --> Processor
    Types --> Timers["timers.ts"]
    Mining["mining.oreKey"] --> Enhancers["enhancers.ts"]
    Types --> Enhancers
    Enhancers --> Processor
    Timers --> Processor
    Processor --> PlayerStock["PlayerState.stock"]
    Processor --> PlayerProcessor["PlayerState.processor"]
    Processor --> PlayerAutoProcess["PlayerState.autoProcess"]
    Processor --> PlayerAnchor["PlayerState.autoProcessAt"]
```

**Diagram sources**
- [processor.ts:1-10](../../../shared/src/sim/processor.ts#L1-L10)
- [enhancers.ts:1-13](../../../shared/src/sim/enhancers.ts#L1-L13)
- [timers.ts:1-13](../../../shared/src/sim/timers.ts#L1-L13)
- [types.ts:1-13](../../../shared/src/types.ts#L1-L13)

The processor module sits between configuration, player state, timer builds, and ore enhancement. Its most important external side effect is invoking `processOre`; everything else returns new immutable objects.

**Section sources**
- [processor.ts:1-10](../../../shared/src/sim/processor.ts#L1-L10)
- [enhancers.ts:1-13](../../../shared/src/sim/enhancers.ts#L1-L13)

### Relationship With Timers

`startBranchUpgrade` connects to `timers.startBuild`, while `timers.completeBuilds` performs the only upward mutation of `processor.auto` and `processor.smelt`. Any code path that increments those fields outside `completeBuilds` would break timer-driven progression consistency.

`timers.buildLevel` recognizes `'processor-auto'` and `'processor-smelt'` as separate targets from regular structures, returning `state.processor.auto` or `state.processor.smelt` respectively. Cost lookup uses `STRUCTURE_UPGRADE_COSTS` indexed by the current level, so upgrading from 1 to 2 and 2 to 3 pulls different steps.

**Section sources**
- [processor.test.ts:111-122](../../../shared/test/processor.test.ts#L111-L122)
- [timers.ts:15-22](../../../shared/src/sim/timers.ts#L15-L22)
- [timers.ts:51-69](../../../shared/src/sim/timers.ts#L51-L69)

### Relationship With processOre

`runAutoProcess` treats `processOre` as the authoritative batch consumer. It:

- Reads `next.autoProcess`.
- Picks an explicit choice when the choice object lacks a `'mode'` key.
- Uses `pickAuto` when the choice includes `'mode'`.
- Guards on `PROCESS_BATCH`.
- Calls `processOre`.
- Uses `.state` from the return object for the next loop iteration.

Because `processOre` updates `processed` and `daily.processed`, automatic processing affects quota-related counters. Smelting deliberately bypasses these counters.

**Section sources**
- [processor.ts:55-76](../../../shared/src/sim/processor.ts#L55-L76)
- [enhancers.ts:25-51](../../../shared/src/sim/enhancers.ts#L25-L51)

## Performance Considerations

The dominant computational cost in `runAutoProcess` is the number of `processOre` invocations. Each invocation allocates new state slices and performs constant-time stock access.

Two bounds limit work:

1. `AUTO_PROCESS_CATCHUP_MS` caps offline catch-up at 24 hours. Even a very long clock jump cannot create infinite intervals.
2. The loop exits when stock drops below `PROCESS_BATCH`.

`pickAuto` is proportional to `ORE_LEVELS × ALL_COLORS`. Since both sets come from fixed configuration arrays, its complexity is effectively constant relative to runtime.

Potential optimization candidates include caching the computed stock map before repeated lookups or moving `pickAuto` out of hot loops when called frequently. The existing double-loop design remains simple and safe for small configuration tables.

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Fix |
|---|---|---|
| `smelt` returns `null` despite having enough ore | `times` is not an integer or is less than 1 | Pass a whole number at least 1 |
| `smelt` fails at level 4 | Smelt level exceeds `processor.smelt` | Upgrade `processor.smelt` through `startBranchUpgrade` and `completeTimers` |
| `smelt` cannot reach level 5 | Valid `level` argument stops at 4 | Accept that level 5 ore cannot be smelted further |
| `smelt` leaves `processed` unchanged | This is correct behavior | Do not assert `processed` after smelt |
| Quota counters remain steady after smelt | Smelting does not count as mined or processed | Verify expectations in tests |
| Auto process appears stuck | `autoProcess` is null or below `PROCESS_BATCH` | Set an explicit choice or stock at least one full batch |
| Offline catch-up produces fewer cycles than clock delta suggests | `AUTO_PROCESS_CATCHUP_MS` caps elapsed time | Inspect raw elapsed and compare with the ceiling |
| Timer resets unexpectedly after partial run | `left > 0` when the loop stopped early | Preserve no remainder when the interval could not be completed |
| Interval appears too large | Minutes were not multiplied by `60_000` | Use `autoProcessIntervalMs` and remember it returns milliseconds |
| Auto mode picks unexpected ore | Multiple levels or colors share the same highest stock | Assume last-scanned combination wins ties because comparison requires strictly larger amounts |
| Enhancement still fails in deterministic level/color mode | Enhancement probability still depends on RNG | Expect possible `enhancer === null` results |
| Auto process runs too fast | Auto level was upgraded unintentionally | Check `processor.auto` before computing the interval |
| `{mode: 'auto'}` does not select desired ore | `pickAuto` ignores choices lacking the `mode` key and always scans inventory | Store the choice as `{mode: 'auto'}` rather than mixing `mode` with coordinate fields |

**Section sources**
- [processor.ts:25-99](../../../shared/src/sim/processor.ts#L25-L99)
- [processor.test.ts:28-122](../../../shared/test/processor.test.ts#L28-L122)

## Conclusion

The processor module cleanly separates ore conversion into two distinct paths:

- **Automatic processing** consumes batches, advances `processed` and `daily.processed`, and may generate enhancers through `processOre`. It supports both explicit `{level, color}` selection and automatic selection of the largest qualifying stock via `pickAuto`. It respects an offline catch-up cap and carefully preserves sub-interval progress only when every attempted interval completed. Choosing `{mode: 'auto'}` routes selection to `pickAuto`; anything else with a `level`/`color` pair is used deterministically.
- **Smelting** mutates stock balances across adjacent ore levels while intentionally skipping quota counters. It validates integers, legal levels, smelt permissions, and sufficient source stock.

The module intentionally delegates processor upgrade state to the timer subsystem. Upgrades are queued by `startBuild` and applied by `completeBuilds`. Direct mutation of `processor.auto` or `processor.smelt` should be avoided unless replacing the documented timer flow.

Understanding these boundaries prevents the most common integration errors: treating smelt as production, expecting quota growth after smelting, forgetting the minute-to-millisecond scale factor, attempting invalid smelt ranges or non-integer counts, assuming leftover ore survives partial catch-up, and confusing `{mode: 'auto'}` with a coordinate choice object.