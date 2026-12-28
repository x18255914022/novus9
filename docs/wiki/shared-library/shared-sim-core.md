---
title: "Simulation Core: State Factory, RNG & Timers"
source: qoder-repowiki
slug: "shared-sim-core"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Simulation Core: State Factory, RNG & Timers

<cite>
**Referenced Files in This Document**   
- [state.ts](../../../shared/src/sim/state.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [types.ts](../../../shared/src/types.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [config.ts](../../../shared/src/config.ts)
- [index.ts](../../../shared/src/index.ts)
- [mine.test.ts](../../../apps/server/test/mine.test.ts)
- [timers.test.ts](../../../shared/test/timers.test.ts)
- [base.test.ts](../../../shared/test/base.test.ts)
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

This document describes the foundational building blocks that other simulation modules depend on: the player state factory, the deterministic random-number generator, and the timer utilities. These components define what a `PlayerState` object contains, how ore drops are generated deterministically from a seed, and how time-dependent actions such as builds, drill installations, and energy accrual are evaluated.

The documentation is written for readers with limited technical background first, then deepens into exact function contracts, data shapes, test-driven usage, and failure modes. It avoids embedding source code inside the text; instead it points to the precise repository locations where each behavior is implemented and verified.

## Project Structure

The relevant implementation lives under `shared`, which exports both public types and simulation helpers. The state factory imports configuration, daily contracts, and vein layout, while the RNG module is imported by the mining and auto-tap logic. The timer utilities read build costs and timers from configuration and operate purely on immutable state snapshots.

```mermaid
graph TB
    Types["Types and PlayerState shape"]
    Config["Balance constants"]
    StateFactory["createPlayerState factory"]
    Daily["Daily state generation"]
    Veins["startingVeins"]
    Rng["Rng interface and mulberry32"]
    Mining["oreKey and rollTap"]
    Base["Energy and auto-tap logic"]
    Timers["Build and drill timers"]

    Types --> StateFactory
    Config --> StateFactory
    Daily --> StateFactory
    Veins --> StateFactory
    Rng --> Mining
    Rng --> Base
    Config --> Mining
    Types --> Timers
    Config --> Timers
    Mining --> Timers
```

**Diagram sources**

- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [config.ts:1-239](../../../shared/src/config.ts#L1-L239)

The `shared/src/index.ts` barrel re-exports the simulation entry points, so consumers such as the server tests can import functions directly rather than tracking internal paths.

**Section sources**

- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)

## Core Components

Three tightly coupled primitives form the simulation core:

| Component | Responsibility | Key Inputs | Key Output |
|---|---|---|---|
| State factory | Creates an immutable initial `PlayerState` | Player id, name, faction, current timestamp | A new `PlayerState` object |
| RNG | Produces reproducible floating-point values between zero and one | Integer seed | `next()` returns `number` |
| Timers | Evaluates build and drill completion times | Current `PlayerState` and a millisecond timestamp | New immutable state or `null` |

The factory does not mutate existing objects. Every helper returns either a new object or `null` when an operation cannot proceed, which makes server-side and client-side replay predictable.

**Section sources**

- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)

## Architecture Overview

```mermaid
sequenceDiagram
    participant Client as "Client Test"
    participant Server as "Server Test"
    participant Shared as "@novus/shared"
    participant Factory as "createPlayerState"
    participant Daily as "createDailyState"
    participant Mining as "oreKey and rollTap"
    participant Timers as "startBuild / completeTimers"

    Client->>Server: "Login and request state"
    Server->>Shared: "Import createPlayerState and config"
    Shared->>Factory: "createPlayerState(id, name, faction, now)"
    Factory->>Daily: "createDailyState(now, 0)"
    Factory-->>Server: "PlayerState snapshot"
    Server-->>Client: "Persisted state"
    Client->>Mining: "Seed RNG and call rollTap"
    Mining-->>Client: "Deterministic TapResult"
    Client->>Timers: "Start and advance builds"
    Timers-->>Client: "New immutable state"
```

**Diagram sources**

- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)

The server settle path constructs a fresh state snapshot for every action and persists only what changed, while tests construct matching states using the same factory and the same seed. Because both paths use identical pure functions, they produce byte-compatible state representations.

## Detailed Component Analysis

### Player State Factory

`createPlayerState(id, name, faction, now)` returns a complete, ready-to-persist `PlayerState`. It is declared in `shared/src/sim/state.ts` and uses four stable inputs that have no dependency on process-global state.

| Parameter | Type | Purpose |
|---|---|---|
| `id` | `string` | Stable identity used by sessions and persistence; also seeds asteroid veins |
| `name` | `string` | Displayable player name |
| `faction` | `FactionId` | One of the shared factions |
| `now` | `number` | Millisecond timestamp that initializes all time fields |

The returned object has well-known defaults:

| Field | Initial Value | Meaning |
|---|---|---|
| `id`, `name`, `faction` | Copy of the three arguments | Identity across game play |
| `drill` | `0` | Current drill level |
| `pendingDrill` | `0` | Next available drill awaiting quota fulfillment |
| `mined` | `{}` | Lifetime mining totals per ore key |
| `stock` | `{}` | Usable inventory per ore key |
| `energy` | `STARTING_ENERGY` | Starting stored energy |
| `energyAt` | `now` | Last time energy was recorded |
| `autoTapAt` | `now` | Last auto-tap window start |
| `lastCommandAt` | `now` | Last command activity timestamp |
| `structures` | `{ storage: 1, reactor: 1, comm: 1, teleport: 1 }` | Initial structure levels |
| `processor` | `{ auto: 1, smelt: 1 }` | Initial processor branch levels |
| `buildReadyAt` | `{}` | Pending construction finish timestamps |
| `drillReadyAt` | `0` | No drill upgrade is active |
| `autoProcess` | `null` | Auto-processing is disabled at startup |
| `autoProcessAt` | `now` | Reset alongside the first timestamp |
| `daily` | `createDailyState(now, 0)` | Fresh daily contract profile |
| `radar` | `1` | Radar starts at its lowest enabled level |
| `enhancers` | `[]` | No enhancer slots initially |
| `commands` | `[]` | No commands initially |
| `contribution` | `0` | Faction contribution starts at zero |
| `processed` | `0` | Ore processing counter |
| `deposited` | `0` | Teleport deposit counter |
| `weapons` | `[]` | No weapons owned initially |
| `autoTap` | `true` | Auto-tap starts enabled |
| `autoScan` | `true` | Auto scan starts enabled |
| `veins` | `startingVeins(asteroidSeed(id))` | Asteroid tap targets seeded by player id |
| `megaVein` | `null` | No megavein event at creation |

The factory invokes two additional sub-factories: `createDailyState(now, 0)` builds empty daily counters, and `startingVeins(asteroidSeed(id))` produces per-player starting asteroid columns. Both are called exactly once per invocation, so callers never see uninitialized arrays or undefined stock keys.

Every numeric field except empty records uses either `0` or a value derived from `now`, so two factories created with the same `now` produce identical base timestamps without depending on global time.

**Section sources**

- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [config.ts:95-101](../../../shared/src/config.ts#L95-L101)

### PlayerState Shape

`PlayerState` is the persisted simulation snapshot. The most important groups are:

| Group | Fields | Persistence Notes |
|---|---|---|
| Identity | `id`, `name`, `faction` | Immutable across game play; unique by design |
| Drill progression | `drill`, `pendingDrill`, `drillReadyAt` | Requires energy and completed quotas |
| Inventory | `mined`, `stock` | Keys are combined level and color strings |
| Economy | `energy`, `energyAt`, `processed`, `deposited`, `contribution` | Energy uses millisecond time math |
| Construction | `structures`, `processor`, `buildReadyAt` | Builds are time-gated upgrades |
| Automation | `autoProcess`, `autoProcessAt`, `autoTap`, `autoTapAt`, `autoScan` | Toggles plus next execution times |
| Daily goals | `daily` | Contracts, streaks, and session counters |
| Radar and veins | `radar`, `veins`, `megaVein` | Scan targets and temporary events |
| Combat and rewards | `enhancers`, `commands`, `weapons` | Upgrades, orders, and owned effects |

The `mined` and `stock` maps use a composite string produced by `oreKey(level, color)`. That key format must remain stable because old saved files contain exactly that representation.

**Section sources**

- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)

### Ore Key Helper

`oreKey(level, color)` returns a string combining the ore level and ore color. The format is level followed by a colon and color, for example `"1:red"`.

This helper is central to stock indexing because:

- All structures, processor branches, and balance tables agree on the same ordering of levels and colors.
- Tests assert exact keys after building or tapping.
- Storage cost lookups iterate levels before colors, so the key order must match iteration order.

```mermaid
flowchart TD
    Level["OreLevel<br/>1 through 5"]
    Color["OreColor<br/>colors plus rare"]
    Join["Combine with colon"]
    Key["Stock Index String"]

    Level --> Join
    Color --> Join
    Join --> Key
```

**Diagram sources**

- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [types.ts:1-10](../../../shared/src/types.ts#L1-L10)

**Section sources**

- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)

### Deterministic RNG

The `Rng` interface exposes one method:

| Method | Return | Contract |
|---|---|---|
| `next()` | `number` | Returns a value in the half-open range zero to one, derived from an internal mutable state |

`mulberry32(seed)` creates an instance whose internal state begins at the unsigned 32-bit form of the supplied seed. Each call advances the state using a fixed integer sequence, applies bitwise XOR and multiply operations, normalizes the result into the zero-to-one floating-point range, and returns it.

Because the algorithm is fully specified and side-effect free apart from advancing its own state, identical seeds produce identical sequences. This allows:

- The server to reproduce ore distribution during replay and testing.
- Clients and servers to agree on which ore level and color appear after the same tap sequence.
- Tests to replace real randomness with an injectable `Rng` object.

```mermaid
classDiagram
    class Rng {
        <<interface>>
        +next() number
    }

    class Mulberry32Impl {
        -a number
        +next() number
    }

    class Miner {
        +rollTap(state, rng, veinColor, yieldMul) TapResult
    }

    class AutoTap {
        +applyAutoTaps(state, now, rng) AutoTapResult
    }

    Rng <|.. Mulberry32Impl : "implemented by"
    Miner --> Rng : "uses"
    AutoTap --> Rng : "uses"
```

**Diagram sources**

- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)

The interface exists precisely so that production runs receive one RNG instance while tests can supply another. Passing `undefined` to a consumer expecting `next()` would be a type-level error unless the caller intentionally wraps the undefined case.

#### Why Identical Seeds Yield Identical Drops

A single tap may decide several outcomes:

1. The highest ore level rolled.
2. If no color restriction exists, the ore color.
3. Whether a rare drop occurs.
4. Rare drops that consume further RNG calls.

If the server calls `next()` in the same order as the client, both calculate identical results regardless of system clock, locale, or hardware. Seeding from a deterministic combination of player identifier and tick ensures different players do not collide and that historical ticks remain reproducible.

**Section sources**

- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)

### Timer Utilities

The timer module is responsible for construction and drill installation workflows. Its exported responsibilities are:

| Function | Behavior |
|---|---|
| `buildLevel` | Returns the current level of a structure or processor branch |
| `isBuilding` | Reports whether any build target still has a positive expiry |
| `upgradeCostFor` | Computes main and optional secondary ore requirements |
| `canAffordUpgrade` | Checks both availability and ore affordability |
| `startBuild` | Deducts ores and sets a future `buildReadyAt` entry if valid |
| `completeBuilds` | Increments structure or processor levels when expiry is reached |
| `startDrillInstall` | Deducts energy and starts drill installation if allowed |
| `completeDrillInstall` | Commits the pending drill when the timer expires |
| `completeTimers` | Applies builds then drill installation together |

```mermaid
flowchart TD
    Start(["completeTimers(state, now)"])
    BuildCheck{"Any buildReadyAt entry expired?"}
    UpdateBuilds["Remove expiry and increment level"]
    DrillCheck{"Drill is installed and timer passed?"}
    CommitDrill["Set drill level and clear timer"]
    Return(["Return new immutable state"])

    Start --> BuildCheck
    BuildCheck -->|Yes| UpdateBuilds
    BuildCheck -->|No| DrillCheck
    UpdateBuilds --> DrillCheck
    DrillCheck -->|Yes| CommitDrill
    DrillCheck -->|No| Return
    CommitDrill --> Return
```

**Diagram sources**

- [timers.ts:25-87](../../../shared/src/sim/timers.ts#L25-L87)

#### How Timestamps Compare Against Expiry Times

Construction comparisons follow a simple rule:

- A build is considered finished when `endsAt > 0` and `endsAt <= now`.
- Starting a build computes `now + STRUCTURE_BUILD_MS[nextLevel]`.
- Drill installation uses `now + DRILL_BUILD_MS[settled.pendingDrill]`.
- A drill completes when `drillReadyAt <= 0` is false and `now >= drillReadyAt`.

Because all timestamps are milliseconds, comparison remains consistent across clients and servers provided they share a reliable `now` source. Server tests explicitly advance an injected clock rather than reading `Date.now()`, which removes browser and OS timing variation from assertions.

**Section sources**

- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)
- [config.ts:90-97](../../../shared/src/config.ts#L90-L97)

### Server and Test Invocation Paths

Both server integration tests and unit tests construct state using the shared factory. Server tests log in through the application, load persisted state from the database, modify selected fields, and then call API endpoints that perform settlement and return a new state. This means both paths exercise the same `createPlayerState` defaults and the same type contract.

The mine integration test sets deterministic veins and commands before tapping, proving that the API settlement layer produces consistent outcomes when input state is known. The timer and base tests construct a base state through a helper that spreads `createPlayerState` and then overlays overrides. This pattern confirms that additional fields such as `veins` and `structures` are compatible with the factory's output.

**Section sources**

- [mine.test.ts:1-40](../../../apps/server/test/mine.test.ts#L1-L40)
- [timers.test.ts:1-40](../../../shared/test/timers.test.ts#L1-L40)
- [base.test.ts:1-40](../../../shared/test/base.test.ts#L1-L40)

## Dependency Analysis

```mermaid
graph LR
    SharedIndex["shared/index.ts"]
    Types["shared/src/types.ts"]
    Config["shared/src/config.ts"]
    StateFile["sim/state.ts"]
    MiningFile["sim/mining.ts"]
    DailyFile["sim/daily.ts"]
    RngFile["src/rng.ts"]
    BaseFile["sim/base.ts"]
    TimersFile["sim/timers.ts"]

    SharedIndex --> Types
    SharedIndex --> Config
    SharedIndex --> StateFile
    SharedIndex --> MiningFile
    SharedIndex --> DailyFile
    SharedIndex --> RngFile
    SharedIndex --> BaseFile
    SharedIndex --> TimersFile

    StateFile --> Types
    StateFile --> Config
    StateFile --> DailyFile
    MiningFile --> RngFile
    MiningFile --> Config
    BaseFile --> RngFile
    BaseFile --> MiningFile
    TimersFile --> Types
    TimersFile --> Config
    TimersFile --> BaseFile
```

**Diagram sources**

- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)

The dependency graph is layered:

1. `types.ts` defines shared interfaces.
2. `config.ts` defines balance and timing constants.
3. `state.ts` depends on configuration, daily logic, and vein layout.
4. `rng.ts` has no project dependencies and can safely drive all probabilistic behavior.
5. `mining.ts` and `base.ts` depend on RNG, configuration, and types.
6. `timers.ts` depends on configuration and helper functions for stock indexing.

No circular state mutation flows exist. Every update path returns a new object, so downstream callers always observe consistent snapshots even when multiple simulators compose state updates.

**Section sources**

- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [config.ts:1-239](../../../shared/src/config.ts#L1-L239)

## Performance Considerations

The factory itself performs constant-time initialization. Stock and mined objects start empty, so early calculations iterate over them in expected short order. Real work scales with:

- Number of stock entries during storage capacity checks.
- Number of structure upgrades queued in `buildReadyAt`.
- Number of commands and daily contracts.
- Number of taps processed by auto-tap, capped by storage capacity, vein taps, and offline limits.

Important performance characteristics include:

- Auto-tap stops when storage fills, preventing unbounded loops at near-full inventories.
- Offline auto-tapping caps elapsed time, bounding total loop iterations even for long sessions.
- Construction completion scans only existing build entries instead of every possible target.
- Ore consumption iterates preordered levels and colors, avoiding unpredictable map traversal order.

If batch sizes grow unusually large, consider capping loop counts where the caller can split work across frames. For state snapshots, prefer replacing objects rather than mutating nested arrays in place, since spreading already keeps allocations shallow and readable.

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Negative or unexpectedly short auto-tap windows | Stale or backward `now` causes negative `now - autoTapAt` | Always pass a monotonic timestamp from the same time source used for `energyAt` |
| Randomness differs between client and server | Different seed or different `next()` call order | Derive the seed identically from player id and tick, and call `next()` in exactly the same order |
| `Rng.next()` throws | An undefined or invalid RNG instance was passed | Require `mulberry32(seed)` and avoid `undefined` seeds |
| Builds never complete | Timestamps were not advanced past `buildReadyAt` | Advance time through the same `now` value used to start the build |
| Drill stays at previous level | `drillReadyAt` exceeded but `completeTimers` was not called | Use `completeDrillInstall` or `completeTimers` with the same expiration timestamp |
| Persistent save shrinks after restart | Code mutated an existing object reference instead of replacing it | Replace the state object after each simulation step |
| Saved stock keys break migration | Changed `oreKey` format or color list | Keep `'level:color'` stable and sort migrations by version |
| Tests fail intermittently | Test reads live `Date.now()` | Inject a fixed clock like `clock += ms` in server tests |

The most common mistake is passing a timestamp before `energyAt`. Energy accrual clamps elapsed seconds to zero with `Math.max(0, ...)`, so energy does not go negative, but subsequent auto-tap window calculations will compare against the wrong baseline. Always keep `energyAt`, `autoTapAt`, and `lastCommandAt` synchronized when constructing or resetting a player state.

Another frequent issue is treating the factory result as a mutable template. Functions such as `startBuild`, `sendOre`, `completeTimers`, and `applyAutoTaps` assume ownership of their argument's object references. Reusing a single object across calls can corrupt later snapshots when spread helpers copy properties from partially updated state.

**Section sources**

- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [timers.ts:25-87](../../../shared/src/sim/timers.ts#L25-L87)
- [mine.test.ts:1-40](../../../apps/server/test/mine.test.ts#L1-L40)

## Conclusion

The foundation of this simulation rests on three principles:

1. **Immutable snapshots.** Every factory and utility returns a new state object so that settlement paths, clients, and tests can persist or replay transitions without shared-mutation bugs.
2. **Deterministic randomness.** The `Rng` interface separates probability from implementation, and `mulberry32` guarantees that a shared seed yields identical ore rolls when both sides call `next()` in the same order.
3. **Explicit time.** Construction, drill installation, energy growth, and auto-tap windows all use explicit millisecond timestamps, making them auditable and comparable across environments.

When adding new mechanics, preserve these rules. Introduce fresh pure functions, accept explicit timestamps and RNG instances, and express all persistent quantities through the documented `PlayerState` shape. Tests should continue deriving state through `createPlayerState` and supplying deterministic inputs rather than relying on live clocks or global random state.

## Appendices

### Usage Summary

| Task | Recommended Entry Point |
|---|---|
| Create a fresh player | `createPlayerState('p1', 'Test', 'crystal', Date.now())` |
| Index stock | `oreKey(level, color)` |
| Generate an ore roll | `rollTap(state, rng, veinColor, yieldMul)` |
| Apply automated mining | `applyAutoTaps(state, now, rng)` |
| Start construction | `startBuild(state, target, now)` |
| Finish scheduled work | `completeTimers(state, now)` |
| Seed reproducible mining | `mulberry32(playerIdHash * PRIME + tick)` |

Two calls with the same seed and identical state produce the same outcome because the RNG state is advanced deterministically and every ore decision consumes `next()` in a fixed order. Server integration tests confirm that settlement paths behave reproducibly, while the timer and base tests confirm that timestamps and builds behave consistently in isolation.