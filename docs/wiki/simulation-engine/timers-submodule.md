---
title: "Timers: Builds, Drills & Completion Hooks"
source: qoder-repowiki
slug: "timers-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Timers: Builds, Drills & Completion Hooks

<cite>
**Referenced Files in This Document**
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [actions.ts](../../../apps/server/src/actions.ts)
- [timers.test.ts](../../../shared/test/timers.test.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Data Contracts](#data-contracts)
3. [Level Resolution](#level-resolution)
4. [Read-only Inspection Helpers](#read-only-inspection-helpers)
5. [Build Start Gate and Mutation](#build-start-gate-and-mutation)
6. [Build Completion](#build-completion)
7. [Drill Installation](#drill-installation)
8. [Pipeline Entry Point](#pipeline-entry-point)
9. [Architecture Overview](#architecture-overview)
10. [Usage Examples](#usage-examples)
11. [Relationship with base.accrueEnergy and mining.oreKey](#relationship-with-baseaccrueenergy-and-miningorekey)
12. [Dependency Analysis](#dependency-analysis)
13. [Performance Considerations](#performance-considerations)
14. [Troubleshooting Guide](#troubleshooting-guide)
15. [Conclusion](#conclusion)

## Introduction

`shared/src/sim/timers.ts` is the small but central coordination layer for two construction-like systems in this codebase:

- **Structure upgrades and processor branches.** Starting an upgrade records how much ore must be paid and when the upgrade finishes. When that moment arrives, the game increments `processor.auto`, `processor.smelt`, or the corresponding structure counter.
- **Drill installation.** Installing a higher drill level pays from accumulated reactor energy, waits until the pending drill matures, and then moves the pending level into the active drill.

Because both operations mutate `buildReadyAt`, `drillReadyAt`, `pendingDrill`, and drill/build counters, the module deliberately owns their lifecycle. Callers should never manipulate those timestamps directly; they should go through the exported functions so that stock deductions, energy accumulation, maximum-level checks, and completion hooks stay consistent.

The module reuses three shared primitives:

| Primitive | Location | Purpose |
|---|---|---|
| `oreKey(level, color)` | [mining.ts](../../../shared/src/sim/mining.ts) | Stable inventory index for the store |
| `accrueEnergy(state, now)` | [base.ts](../../../shared/src/sim/base.ts) | Adds unbanked reactor generation to `energy` before drilling |
| Build tables | [config.ts](../../../shared/src/config.ts) | Levels, colors, costs, duration curves, and drill costs |

## Data Contracts

Two interfaces describe what an upgrade can require.

| Type | Shape | Meaning |
|---|---|---|
| `OreRequirement` | `level`, `color`, `amount` | A single ore cost entry consumed from `stock[oreKey(...)]` |
| `UpgradeCost` | optional `secondary` plus required `main` | What an upgrade may require; absent at max level |

`UpgradeCost.secondary` is present only when the current level's step has a positive secondary amount. For example, upgrading the communication station at level 2 requires its main green component plus a black component. The test suite asserts both the one-component and two-component shapes.

**Section sources**
- [timers.ts:12-13](../../../shared/src/sim/timers.ts#L12-L13)
- [timers.ts:28-38](../../../shared/src/sim/timers.ts#L28-L38)
- [timers.test.ts:14-26](../../../shared/test/timers.test.ts#L14-L26)

### UpgradeCost tree

The cost model is intentionally not a flat sum. Each requirement keeps its own level, color, and amount, which lets the UI show primary and secondary colors independently and let the simulation validate them separately.

```mermaid
classDiagram
    class OreRequirement {
        +OreLevel level
        +OreColor color
        +number amount
    }

    class UpgradeCost {
        +OreRequirement main
        +OreRequirement secondary
    }

    class PlayerState {
        +number drill
        +number pendingDrill
        +Record~string,number~ stock
        +number energy
        +Record~string,number~ structures
        +{auto:number;smelt:number} processor
        +Record~string,number~ buildReadyAt
        +number drillReadyAt
    }

    UpgradeCost --> OreRequirement : "has one or two"
    PlayerState --> OreRequirement : "stock addressed by oreKey"
```

**Diagram sources**
- [timers.ts:12-13](../../../shared/src/sim/timers.ts#L12-L13)
- [types.ts:97-118](../../../shared/src/types.ts#L97-L118)
- [config.ts:77-92](../../../shared/src/config.ts#L77-L92)

## Level Resolution

`buildLevel(state, target)` resolves three categories.

| Input | Resolution rule | Where the value lives |
|---|---|---|
| `processor-auto` | Returns `state.processor.auto` | Processor automation branch |
| `processor-smelt` | Returns `state.processor.smelt` | Processor smelting branch |
| Any structure ID | Returns `state.structures[target]` | Building tier |

This indirection lets `upgradeCostFor` and `startBuild` operate on the same abstract target without special-casing every caller.

**Section sources**
- [timers.ts:15-19](../../../shared/src/sim/timers.ts#L15-L19)

## Read-only Inspection Helpers

Three helpers expose the current state without mutating it.

- `isBuilding(state, target)` treats an unset entry as `0`, so it returns `true` whenever a build deadline exists and has not passed. It is a read-only gate, not a state mutation.
- `upgradeCostFor(state, target)` looks up the current level and returns `null` once `MAX_BUILD_LEVEL[target]` is reached. Otherwise it selects the cost row indexed by `level - 1` and builds the main requirement. If the step declares a non-zero secondary amount, it also adds a second requirement whose level is the *previous* level.
- `canAffordUpgrade(state, target)` short-circuits to `false` when the target is already maxed, then verifies both the main and optional secondary requirements against the current stock.

Both inspection functions are pure: they never modify state.

```mermaid
flowchart TD
    Entry(["upgradeCostFor"]) --> Level["Read buildLevel(state, target)"]
    Level --> CheckMax{"level >= MAX_BUILD_LEVEL[target]?"}
    CheckMax -->|Yes| Null["Return null"]
    CheckMax -->|No| Step["Index STRUCTURE_UPGRADE_COSTS[level - 1]"]
    Step --> Main["Build main requirement"]
    Main --> Secondary{"step.secondary > 0?"}
    Secondary -->|Yes| Both["Add secondary with previous level"]
    Secondary -->|No| Only["Return main only"]
    Both --> Return["Return UpgradeCost"]
    Only --> Return
    Null --> Exit(["Exit"])
    Return --> Exit
```

**Diagram sources**
- [timers.ts:28-38](../../../shared/src/sim/timers.ts#L28-L38)
- [config.ts:87-92](../../../shared/src/config.ts#L77-L92)

**Section sources**
- [timers.ts:21-27](../../../shared/src/sim/timers.ts#L21-L27)
- [timers.ts:40-45](../../../shared/src/sim/timers.ts#L40-L45)
- [config.ts:87-92](../../../shared/src/config.ts#L77-L92)
- [timers.test.ts:28-33](../../../shared/test/timers.test.ts#L28-L33)

## Build Start Gate and Mutation

`startBuild` implements a strict gate:

1. Reject if a build is already scheduled for the target.
2. Compute the cost and reject if it is `null`.
3. Recheck affordability because it remains the cheapest failure path for callers.
4. Deduct the main requirement first, then the secondary if present.
5. Return a new object with the updated stock and `buildReadyAt[target] = now + STRUCTURE_BUILD_MS[nextLevel]`.

Note that `STRUCTURE_BUILD_MS` is indexed by the *next* level, which starts at 2 because levels begin at 1 and the constant array itself has no index 1. This means the smallest build delay applies to level 2, and larger delays apply to later upgrades.

**Section sources**
- [timers.ts:47-60](../../../shared/src/sim/timers.ts#L47-L60)
- [config.ts:93-98](../../../shared/src/config.ts#L77-L98)
- [timers.test.ts:35-52](../../../shared/test/timers.test.ts#L35-L52)

### Start-build sequence

```mermaid
sequenceDiagram
    participant UI as "UI or command handler"
    participant Can as "canAffordUpgrade"
    participant Cost as "upgradeCostFor"
    participant Begin as "startBuild"
    participant Config as "config.ts tables"
    participant Store as "PlayerState stock"

    UI->>Can: Request upgrade(target)
    Can->>Cost: Resolve cost
    Cost->>Config: Read MAX_BUILD_LEVEL and level
    Cost->>Config: Select STEP[level - 1]
    Config-->>Cost: Main and optional secondary
    Cost-->>Can: UpgradeCost or null
    Can->>Store: Validate stock via oreKey
    Store-->>Can: Affordability decision
    Can-->>UI: True or False

    UI->>Begin: Approve and call startBuild
    Begin->>Store: Deduct main requirement
    Begin->>Store: Deduct secondary if present
    Begin->>Config: STRUCTURE_BUILD_MS[nextLevel]
    Config-->>Begin: Deadline offset
    Begin-->>UI: New state with buildReadyAt or null
```

**Diagram sources**
- [timers.ts:28-60](../../../shared/src/sim/timers.ts#L28-L60)
- [config.ts:77-98](../../../shared/src/config.ts#L77-L98)
- [mining.ts:24-26](../../../shared/src/sim/mining.ts#L24-L26)
- [app.ts:284-291](../../../apps/server/src/app.ts#L284-L291)

## Build Completion

`completeBuilds` collects entries whose deadline is zero or earlier than the current time. For each due target it deletes the deadline and increments exactly one counter:

| Target category | Completed field |
|---|---|
| `processor-auto` | `processor.auto` |
| `processor-smelt` | `processor.smelt` |
| Ordinary structure | `structures[target]` |

If nothing is due, the original state object is returned unchanged rather than a copy. This avoids unnecessary allocation during normal ticking.

**Section sources**
- [timers.ts:62-75](../../../shared/src/sim/timers.ts#L62-L75)
- [timers.test.ts:54-64](../../../shared/test/timers.test.ts#L54-L64)

## Drill Installation

`startDrillInstall` guards against three invalid states:

- No drill is waiting because `pendingDrill` is less than or equal to the current drill.
- A drill installation is already in progress because `drillReadyAt > 0`.
- Energy did not accrue sufficiently after calling `accrueEnergy`.

When valid, it charges `DRILL_RECEIVE_ENERGY[pendingDrill]` and records `drillReadyAt = now + DRILL_BUILD_MS[pendingDrill]`.

**Section sources**
- [timers.ts:77-83](../../../shared/src/sim/timers.ts#L77-L83)
- [config.ts:98-102](../../../shared/src/config.ts#L77-L98)
- [timers.test.ts:66-73](../../../shared/test/timers.test.ts#L66-L73)

`completeDrillInstall` rejects stale times and otherwise commits the pending level into `drill`, clearing the timer. Note that unlike `completeBuilds`, it passes through the original state when nothing completes instead of creating an empty object copy.

**Section sources**
- [timers.ts:85-88](../../../shared/src/sim/timers.ts#L85-L88)
- [timers.test.ts:66-77](../../../shared/test/timers.test.ts#L66-L77)

### Drill installation flow

```mermaid
sequenceDiagram
    participant Actor as "Player or system"
    participant Install as "startDrillInstall"
    participant Energy as "accrueEnergy"
    participant Base as "base.ts"
    participant Complete as "completeDrillInstall"
    participant Timers as "completeTimers"

    Actor->>Install: pendingDrill greater than current drill?
    Install->>Install: Ensure drillReadyAt is empty
    Install->>Base: Accrue reactor energy
    Base-->>Install: Updated state and energy
    Install->>Install: Compare energy with DRILL_RECEIVE_ENERGY
    Install->>Install: Charge energy and set drillReadyAt
    Install-->>Actor: State with pending drill installation
    Actor->>Timers: completeTimers(now)
    Timers->>Complete: Commit pendingDrill when ready
    Complete-->>Timers: Active drill level updated
```

**Diagram sources**
- [timers.ts:77-93](../../../shared/src/sim/timers.ts#L77-L93)
- [base.ts:28-38](../../../shared/src/sim/base.ts#L28-L38)
- [config.ts:98-102](../../../shared/src/config.ts#L77-L98)

## Pipeline Entry Point

`completeTimers` chains drills after builds:

```
completeTimers(state, now)
    → completeBuilds(state, now)
    → completeDrillInstall(resultOfBuilds, now)
```

The order matters: builds complete first, which can raise structures such as reactors or teleports. Drill installation then observes those updated values while accumulating energy, so longer-running tick calls give miners slightly more opportunities to pay higher drill costs.

**Section sources**
- [timers.ts:90-93](../../../shared/src/sim/timers.ts#L90-L93)

## Architecture Overview

```mermaid
flowchart TD
    Caller["Game logic or server command"] --> Decide["canAffordUpgrade(state, target)"]
    Decide --> Affordable{"Enough ore?"}
    Affordable -->|No| Decline["Reject upgrade request"]
    Affordable -->|Yes| Begin["startBuild(state, target, now)"]
    Begin --> Started{"Return value null?"}
    Started -->|Yes| Decline
    Started -->|No| Schedule["write buildReadyAt[target]<br/>deduct stock"]
    Schedule --> Tick["Tick or settle loop"]
    Tick --> Complete["completeTimers(state, now)"]
    Complete --> BuildPass["completeBuilds: delete timeout<br/>increment level"]
    BuildPass --> DrillPass["completeDrillInstall:<br/>commit pendingDrill → drill"]
    DrillPass --> Ready["State usable by rendering and next command"]
```

**Diagram sources**
- [timers.ts:40-93](../../../shared/src/sim/timers.ts#L40-L93)
- [app.ts:284-291](../../../apps/server/src/app.ts#L284-L291)
- [actions.ts:31](../../../apps/server/src/actions.ts#L31)

## Usage Examples

The repository contains explicit behavioral evidence for typical usage patterns.

| Scenario | Evidence location |
|---|---|
| Checking affordance before showing a button | [timers.test.ts:35-40](../../../shared/test/timers.test.ts#L35-L40) |
| Calling `startBuild` with a concrete timestamp | [timers.test.ts:41-51](../../../shared/test/timers.test.ts#L41-L51) |
| Verifying double-start rejection | [timers.test.ts:51-52](../../../shared/test/timers.test.ts#L51-L52) |
| Using `completeTimers` as the settlement step | [timers.test.ts:54-64](../../../shared/test/timers.test.ts#L54-L64) |
| Verifying independent processor branches | [timers.test.ts:66-73](../../../shared/test/timers.test.ts#L66-L73) |
| Validating drill install, cooldown, and completion | [timers.test.ts:75-79](../../../shared/test/timers.test.ts#L75-L79) |

A practical implementation should therefore follow this order:

1. Call `upgradeCostFor` and `canAffordUpgrade`.
2. Present buttons only when the result is truthy.
3. On user confirmation, pass the authoritative server timestamp to `startBuild`.
4. In every tick or settle batch, call `completeTimers(state, now)`.
5. Derive displayed upgrade prices from the same `upgradeCostFor` used for gating.

The server's integration pattern demonstrates the settled form. The `/api/upgrade` and `/api/processor/upgrade` endpoints validate the requested identifier and call `startBuild` with the request's wall-clock time, letting the surrounding `act` wrapper perform `settle`, save, and response handling.

### Example: building a structure that upgrades processor auto

The most common workflow is a player clicking an upgrade button. The server route receives a structure ID such as `comm`; the processor endpoint prefixes it with `processor-`. Either way the same `startBuild` function gates the request, deducts stock, and writes the finish time. Later, `completeTimers` is invoked inside `settle`, which is called by nearly every API endpoint.

**Section sources**
- [timers.test.ts:35-52](../../../shared/test/timers.test.ts#L35-L52)
- [app.ts:284-291](../../../apps/server/src/app.ts#L284-L291)
- [actions.ts:31](../../../apps/server/src/actions.ts#L31)
- [app.ts:264-272](../../../apps/server/src/app.ts#L264-L272)

### Example: calling completeTimers from settle

On the server, `completeTimers` runs immediately after mega-vein cleanup and daily rollover inside `settle`. Daily counters and mega-vein cleanup run alongside the same timestamp, so timers cannot drift past real elapsed time. Every public route calls `settle`, which makes timer completion happen consistently regardless of whether the caller is fetching state, posting an upgrade, or submitting a command.

```mermaid
flowchart LR
    Route["HTTP route"] --> Act["act wrapper"]
    Act --> Settle["settle"]
    Settle --> MegaVein["settleMegaVein"]
    MegaVein --> Timers["completeTimers"]
    Timers --> Builds["completeBuilds"]
    Builds --> Drills["completeDrillInstall"]
    Drills --> AutoTap["applyAutoTaps"]
    AutoTap --> Commands["generateCommand / expireCommands"]
```

**Diagram sources**
- [actions.ts:30-36](../../../apps/server/src/actions.ts#L30-L36)
- [timers.ts:62-93](../../../shared/src/sim/timers.ts#L62-L93)

## Relationship with base.accrueEnergy and mining.oreKey

`accrueEnergy` converts hours into seconds using the reactor's per-hour curve and caps gains by remaining capacity. Drill installation relies on this so that offline and inter-request intervals contribute realistic energy before charging `DRILL_RECEIVE_ENERGY`.

`oreKey` creates the inventory address used by both `has` and `take`. Because stock uses compound keys of ore level and ore color, any code that reads or writes storage outside these helpers must match exactly; otherwise `has` and `take` will disagree and upgrades can appear affordable even when stock is empty, or deduct the wrong bucket.

**Section sources**
- [base.ts:28-38](../../../shared/src/sim/base.ts#L28-L38)
- [mining.ts:24-26](../../../shared/src/sim/mining.ts#L24-L26)
- [timers.ts:47-60](../../../shared/src/sim/timers.ts#L47-L60)
- [timers.ts:77-83](../../../shared/src/sim/timers.ts#L77-L83)

## Dependency Analysis

```mermaid
graph LR
    Types["types.ts<br/>PlayerState and BuildTarget"] --> Timers["timers.ts"]
    Config["config.ts<br/>Levels, costs, durations"] --> Timers
    Mining["mining.ts<br/>oreKey"] --> Timers
    Base["base.ts<br/>accrueEnergy"] --> Timers
    Timers --> ServerApp["apps/server/src/app.ts"]
    Timers --> ServerActions["apps/server/src/actions.ts"]
```

**Diagram sources**
- [timers.ts:1-12](../../../shared/src/sim/timers.ts#L1-L12)
- [types.ts:1-20](../../../shared/src/types.ts#L1-L20)
- [config.ts:77-102](../../../shared/src/config.ts#L77-L102)
- [mining.ts:24-26](../../../shared/src/sim/mining.ts#L24-L26)
- [base.ts:28-38](../../../shared/src/sim/base.ts#L28-L38)
- [app.ts:284-291](../../../apps/server/src/app.ts#L284-L291)
- [actions.ts:31](../../../apps/server/src/actions.ts#L31)

### Direct dependencies

| Import | Role | Risk if replaced |
|---|---|---|
| `TYPES` from `types.ts` | Type aliases and `PlayerState` | Compile errors and lost structural constraints |
| Build constants from `config.ts` | Level bounds, colors, cost rows, durations | Costs, timings, and maximums diverge from gameplay balance |
| `oreKey` from `mining.ts` | Stock indexing | Storage mismatch causing impossible or free upgrades |
| `accrueEnergy` from `base.ts` | Time-based energy generation | Drills become too cheap early and too expensive after gaps |

### Cohesion observations

`timers.ts` groups everything relevant to deadlines under one unit, but it still performs several distinct responsibilities: querying current levels, computing costs, gating requests, mutating stock, scheduling timers, and committing completions. This makes the module easy to import but harder to isolate in unit tests beyond what the existing file already provides. Adding new build features should preserve the current single-call pattern so callers do not have to choose between multiple inconsistent state writers.

The only external mutable interaction besides the `PlayerState` copy contract is `accrueEnergy`; every upgrade cost comes purely from the configuration array, keeping upgrade pricing deterministic between client and server.

**Section sources**
- [timers.ts:1-12](../../../shared/src/sim/timers.ts#L1-L12)
- [timers.ts:28-93](../../../shared/src/sim/timers.ts#L28-L93)

## Performance Considerations

The module is intentionally small and mostly linear. Key characteristics include:

| Operation | Complexity | Notes |
|---|---|---|
| `buildLevel` | O(1) | Two string comparisons |
| `isBuilding` | O(1) | Optional chaining plus numeric comparison |
| `upgradeCostFor` | O(1) | Constant lookup by level |
| `has` and `take` | O(1) | One hash lookup |
| `canAffordUpgrade` | O(1) | Up to two stock lookups |
| `startBuild` | O(1) | Object spread copies |
| `completeBuilds` | O(U) where U is the number of targets with deadlines | Filters all scheduled entries |
| `startDrillInstall` | O(1) | One energy computation and one payment |
| `completeDrillInstall` | O(1) | Time comparison and property copy |
| `completeTimers` | O(U) | Build pass followed by drill pass |

The dominant workload is `completeBuilds`, which iterates every target holding a non-zero deadline. Most players schedule at most a few items, so this is negligible in practice. During heavy batching or testing with large numbers of simultaneous constructions, prefer passing a fresh shallow copy of `buildReadyAt` once per batch rather than recreating it inside each completion iteration. The current implementation already avoids extra allocation when there are no due tasks.

Stock deductions return new stock objects, so every `startBuild` produces a new `PlayerState`. The module consistently clones only the affected subobjects (`stock`, `buildReadyAt`, `processor`, `structures`) rather than cloning deeply, reducing memory churn compared to recursive spread.

**Section sources**
- [timers.ts:21-93](../../../shared/src/sim/timers.ts#L21-L93)

## Troubleshooting Guide

### Symptom: An upgrade appears possible, but ore is deducted incorrectly

Check whether stock addresses use the exact result of `oreKey(level, color)` everywhere. The validation helper and the deduction helper both rely on this key; a hardcoded string or inverted level–color pair causes silent mismatches. The test suite verifies both main and secondary ore buckets explicitly.

**Section sources**
- [timers.ts:40-60](../../../shared/src/sim/timers.ts#L40-L60)
- [mining.ts:24-26](../../../shared/src/sim/mining.ts#L24-L26)
- [timers.test.ts:35-52](../../../shared/test/timers.test.ts#L35-L52)

### Pitfall: Starting a build while one is already running

`startBuild` returns `null` when `isBuilding` reports true. Do not treat that `null` as “already built.” It means either another upgrade for the same target is pending or the caller skipped the check entirely.

Always branch on the return value before rendering completion promises. If you need to show progress, inspect `isBuilding` and compare `buildReadyAt[target]` to `now` rather than inferring state from `startBuild`.

**Section sources**
- [timers.ts:21-23](../../../shared/src/sim/timers.ts#L21-L23)
- [timers.ts:62-75](../../../shared/src/sim/timers.ts#L62-L75)
- [timers.test.ts:50-52](../../../shared/test/timers.test.ts#L50-L52)

### Pitfall: Skipping the drift/build separation

Do not assign `buildReadyAt[target] = now` to make an upgrade instant. That bypasses `STRUCTURE_BUILD_MS`, skips all visible progression, and places incomplete timing semantics in application code. Instant completion belongs in a developer tool or migration path, not in the live economy.

Similarly, setting `drillReadyAt` directly ignores `DRILL_BUILD_MS`, `accrueEnergy`, and `DRILL_RECEIVE_ENERGY`. Correct drill placement should always flow through `startDrillInstall` and `completeDrillInstall`.

**Section sources**
- [timers.ts:62-75](../../../shared/src/sim/timers.ts#L62-L75)
- [timers.ts:77-93](../../../shared/src/sim/timers.ts#L77-L93)
- [config.ts:93-102](../../../shared/src/config.ts#L77-L98)

### Pitfall: Incrementing levels outside completeBuilds

Upgrading `processor.auto`, `processor.smelt`, or `structures[target]` outside the completion function breaks replay, saves, and server reconciliation. Every increment originates from `completeBuilds`, which pairs the increment with deletion of the scheduled timeout. Adding a direct increment elsewhere leaves a stale or duplicate deadline behind.

### Pitfall: Assuming completeTimers can only handle one operation

`completeTimers` does process all due build deadlines. However, callers should expect it to return a new `PlayerState` and replace their stored copy. If multiple parts of the application retain old references, later readers observe stale structure counts even after `completeTimers` ran.

### Pitfall: Drilling with stale or excessive time deltas

Because `accrueEnergy` uses `now - energyAt`, very large forward jumps can cap gains at reactor capacity. This protects offline growth but does not let players buy higher drills instantly after long idling unless reactors and time provide sufficient room. The safe fix is advancing the reactor level or the accepted command, not overriding `energy`.

### Symptom: Drill installation always fails despite having energy

Verify four conditions in sequence:

1. `pendingDrill` is strictly greater than `drill`.
2. `drillReadyAt` is zero.
3. `accrueEnergy` is called before comparing `energy`.
4. `energy >= DRILL_RECEIVE_ENERGY[pendingDrill]`.

The tests demonstrate both successful installation and two failure modes in a compact assertion style.

**Section sources**
- [timers.ts:77-93](../../../shared/src/sim/timers.ts#L77-L93)
- [base.ts:28-38](../../../shared/src/sim/base.ts#L28-L38)
- [timers.test.ts:66-79](../../../shared/test/timers.test.ts#L66-L79)

## Conclusion

The timer subsystem is a compact coordination boundary rather than a large engine. Its strengths are:

- Deterministic cost resolution through `CONFIGURE_UPGRADE_COSTS` and `MAX_BUILD_LEVEL`.
- Clear distinction between starting, validating, delaying, and completing work.
- Independent handling of ordinary structures, the auto processor branch, the smelt processor branch, and drills.
- Single pipeline entry point so time-related mutations happen in one documented place.

To keep the system trustworthy:

- Gate every interactive upgrade with `upgradeCostFor` and `canAffordUpgrade`.
- Always invoke `completeTimers` with the authoritative server timestamp.
- Never touch `buildReadyAt` or `drillReadyAt` except through the exported functions.
- Access stock through `oreKey`.
- Treat `null` from `startBuild` or `startDrillInstall` as an explicit refusal, not success.
- Keep increment logic inside `completeBuilds` and `completeDrillInstall`.

Following these rules preserves consistency between the client, server, save format, and the balance constants defined beside the module.