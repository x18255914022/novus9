---
title: "Simulation Engine: Pure Functions"
source: qoder-repowiki
slug: "simulation-engine"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Simulation Engine: Pure Functions

<cite>
**Referenced Files in This Document**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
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
This document describes the pure simulation engine that drives Novus-9 gameplay math. The engine lives in `shared/src/sim` and exposes small, deterministic functions that transform an immutable `PlayerState` into a new state while returning extra metadata when needed. These functions are safe to run on the server and inside tests because they read constants from `config.ts`, take their RNG or timestamp through parameters, never mutate passed objects, and always produce fresh state objects.

The documented subsystems are:
- Mining: ore rolls, tap power, autotap rates, rare chance, storage gating, and quota synchronization.
- Base stats: energy, reactor generation, storage, communication slots, and teleport limits.
- Veins: discovery, consumption, radar blocking, upgrading, and auto scanning.
- Processor: manual smelting and automatic enhancement conversion with batch logic.
- Enhancers: slot unlocks, merging, equipping, and effect application through computed stats.
- Commands: order generation, acceptance, progress tracking, claiming, and expiration.
- Megavein: spawn rolling, hit and miss resolution, and lifetime settlement.
- Daily contracts: generation, completion thresholds, streak tracking, and reward application.
- Timers: shared drill and build timers used by base and processor modules.

## Project Structure
The simulation engine is organized one module per game mechanic:

```mermaid
graph TB
    Config["config.ts<br/>Constants and tables"]
    Types["types.ts<br/>State shapes"]
    Mining["mining.ts<br/>Rolls, drops, quotas"]
    Base["base.ts<br/>Energy, autotaps, send"]
    Veins["veins.ts<br/>Radar and veins"]
    Processor["processor.ts<br/>Auto process, smelt"]
    Enhancers["enhancers.ts<br/>Process ore, merge, equip"]
    Commands["commands.ts<br/>Orders, TTL, progress, claim"]
    Megavein["megavein.ts<br/>Spawn, hit, miss, TTL"]
    Daily["daily.ts<br/>Contracts, streak, yield"]
    Timers["timers.ts<br/>Build and drill timers"]

    Config --> Mining
    Config --> Veins
    Config --> Processor
    Config --> Commands
    Config --> Megavein
    Config --> Daily
    Config --> Timers
    Types --> Mining
    Types --> Base
    Types --> Veins
    Types --> Processor
    Types --> Enhancers
    Types --> Commands
    Types --> Megavein
    Daily --> Base
    Base --> Veins
    Base --> Mining
    Miner["Miner call chain"]
    Miner --> Base
    Miner --> Mining
    Miner --> Veins
    Miner --> Processor
    Miner --> Enhancers
    Miner --> Commands
    Miner --> Megavein
    Miner --> Daily
    Miner --> Timers
```

**Diagram sources**
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)

**Section sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

## Core Components
The engine's core contract is:

| Concern | Key responsibilities | Primary pure functions |
|---|---|---|
| Mining | Roll ore level and color, compute tap power, rate, rare chance, gate drops by storage, track quotas | `rollTap`, `applyTapCredited`, `tapPower`, `rareChance`, `autoTapRate`, `levelChance`, `addDropsCredited` |
| Base stats | Energy capacity and accumulation, per-second reactor generation, autotap scheduling, ore sending, command switching | `energyCapacity`, `reactorGenPerSecond`, `sessionEnergy`, `accrueEnergy`, `sendOre`, `setAutoTap`, `applyAutoTaps` |
| Veins | Starting veins, discovery with block checks, single and any-vein consumption, radar cost and upgrade, auto scan | `startingVeins`, `scanVein`, `consumeVein`, `consumeAnyVein`, `radarScanCost`, `upgradeRadar`, `setAutoScan`, `autoScanVeins` |
| Processor | Convert ore batches to enhancers and higher ores; manage auto processing interval and catch-up | `processOre`, `smelt`, `setAutoProcess`, `runAutoProcess`, `canSmelt` |
| Enhancers | Compute available slots, process chance, merging pipeline, equip and unequip | `slotCount`, `processOre`, `mergeEnhancers`, `equipEnhancer`, `unequipEnhancer` |
| Commands | Generate orders with randomized targets and rewards, accept for energy, track pooled progress, claim, expire | `generateCommand`, `commandSlots`, `acceptCommand`, `trackProgress`, `claimCommand`, `expireCommands` |
| Megavein | Spawn roll over tapped count, active window, guaranteed hits, miss HP decay | `rollMegaVein`, `megaVeinActive`, `applyMegaHit`, `applyMegaMiss`, `createMegaVein`, `megaVeinAmount`, `megaVeinDrops` |
| Daily | Day numbering, contract generation and completion, streak maintenance, daily yield multiplier | `dayOf`, `generateContracts`, `claimDailyContract`, `dailyYield`, `rolloverDaily` |
| Timers | Build costs, start and complete timer steps, drill installation | `startBuild`, `completeTimers`, `startDrillInstall`, `completeDrillInstall`, `isBuilding`, `canAffordUpgrade` |

Each function returns a new object or an explicit failure value such as `null`. Callers must handle null responses before writing state downstream.

**Section sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

## Architecture Overview
The settle orchestrator reads all timers and timestamps from the current time, processes autonomous behavior, then applies player actions. The flow is intentionally layered so randomness comes from caller-supplied RNG, time comes from the `now` parameter, and side effects like database writes happen only at the orchestration boundary.

```mermaid
sequenceDiagram
    participant Settle as "Settle() Orchestrator"
    participant Daily as "daily.ts"
    participant Timers as "timers.ts"
    participant Base as "base.ts"
    participant Autotap as "mining.ts / base.ts"
    participant Veins as "veins.ts"
    participant Process as "processor.ts"
    participant Commands as "commands.ts"
    participant Player as "Player action"

    Settle->>Daily: rolloverDaily(now)
    Settle->>Timers: completeTimers(now)
    Settle->>Base: accrueEnergy(now)
    Settle->>Autotap: applyAutoTaps(now, rng)
    Autotap->>Veins: consumeAnyVein(state)
    Settle->>Process: runAutoProcess(now, rng, newId)
    Settle->>Commands: generateCommand(now, rng, newId), expireCommands(now)
    Settle->>Commands: trackProgress(prevState, nextState)
    Player->>Settle: tap(), smelt(), scanVein(), acceptCommand(), claimCommand()
    Settle-->>Player: new immutable PlayerState + client event list
```

**Diagram sources**
- [base.ts](../../../shared/src/sim/base.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)

## Detailed Component Analysis

### Mining
Mining converts a tap decision into rolled ore and gated storage credits.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `oreKey` | `level`, `color` | string | Stable storage key built from ore level and color. |
| `enhancerLevel` | `state`, `type` | number | Sum of equipped levels of a specific enhancer type. |
| `weaponBonus` | `state` | `{ power, rare, auto }` | Sums owned weapon bonuses across owned weapons. |
| `tapPower` | `state` | number | Base tap power plus might enhancer levels and weapon power. |
| `rareChance` | `state` | number | Base rare chance plus precision enhancer bonus and weapon bonus, capped at 1. |
| `autoTapRate` | `state` | number | Base autotap rate plus flow enhancer bonus and weapon auto rate. |
| `levelChance` | `state`, `level` | number | Capped chance to reach requested ore level; drills protect against exceeding `drill + 1`, resonance multiplies the chance for `drill + 1`. |
| `rollOreLevel` | `state`, `rng` | `OreLevel` | Cascade from highest unlocked level down; defaults to level 1. |
| `rollTap` | `state`, `rng`, optional `veinColor`, optional `yieldMul` | `TapResult` | Returns base drop and optional rare drop. Colored veins force vein color and maximum available ore level. |
| `storageCapacity` | `state` | number | Storage capacity indexed by `structures.storage`. |
| `storageUsed` | `state` | number | Sum of every stock quantity. |
| `addDrops` | `state`, `drops` | `PlayerState` | Credits all drops without reporting what was rejected. |
| `addDropsCredited` | `state`, `drops` | `{ state, drops }` | Credits drops but returns only amounts actually added. |
| `applyTap` | `state`, `result` | `PlayerState` | Applies both drops when free space exists. |
| `applyTapCredited` | `state`, `result` | `{ state, drops }` | Gates application by storage and returns exactly credited quantities. |
| `quotaProgress` | `state`, `level` | array of color progress | Per-color mined totals capped by quota. |
| `isQuotaComplete` | `state`, `level` | boolean | All colors at or above quota. |
| `syncPendingDrill` | `state` | `PlayerState` | Makes next drill pending only when its quota is satisfied. |

Concrete call example:
- Roll a tap with yield scaling and then credit it:
  - `const result = rollTap(state, rng, vein?.color, dailyYield(state));`
  - `const { state: next, drops } = applyTapCredited(next, result);`
- Gate a megavein hit similarly:
  - `const { state: megaNext, drops: megaDrops } = applyMegaHit(state, now);`

Expected immutability: none of these functions mutate `state`; returned `state` is always a new object, and returned drop arrays contain copies of relevant values.

Pitfalls:
- Always use `applyTapCredited` when the UI needs a trustworthy "+N" notification, because `applyTap` silently drops overflow.
- Never write credits directly to `state.stock` without calling the credited helper, since storage capacity must be respected consistently.
- Remember that autotap calls `applyAutoTaps`, which rolls per tap and computes a fresh `dailyYield` after each successful tap rather than once before the loop.

**Section sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Base Stats, Energy, and Automation
Base stats describe capacities, generation rates, and offline automation windows.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `energyCapacity` | `state` | number | Reactor capacity by `structures.reactor`. |
| `reactorGenPerSecond` | `state` | number | Hourly generator constant divided by 3600. |
| `sessionEnergy` | `state` | number | Reactor capacity divided by session share. |
| `accrueEnergy` | `state`, `now` | `PlayerState` | Adds elapsed-generation energy without burning previously stored energy above capacity. |
| `sendOre` | `state`, `amount`, `now` | `PlayerState \| null` | Fees energy per unit, deducts stock from lowest ore upward, updates contribution and daily totals, and respects teleport max. |
| `setAutoTap` | `state`, `on` | `PlayerState` | Toggles autotap flag. |
| `applyAutoTaps` | `state`, `now`, `rng` | `{ state, taps }` | Free taps equal `BASE_AUTOTAP_RATE × seconds`; paid taps draw remaining desired taps minus free taps using energy budget; each consumes a vein, uses current `dailyYield`, gates storage, and advances `autoTapAt`. |

Concrete call example during settlement:
- Accumulate energy first, then schedule autotaps:
  - `const accrued = accrueEnergy(state, now);`
  - `const { state: autotaped, taps } = applyAutoTaps(accrued, now, rng);`

Autotap interaction with veins:
- Each autotap invokes `consumeAnyVein(state)` before rolling. If no vein remains, autotaps stop even if energy is available. This keeps unscanned asteroids from generating ore indefinitely.

**Section sources**
- [base.ts](../../../shared/src/sim/base.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Veins: Discovery, Consumption, Radar Blocking
Veins represent discoverable ore surfaces with limited taps.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `startingVeins` | `seed` | `Vein[]` | One starting vein per `STARTING_VEIN_SPOTS`, each with identical initial taps. |
| `veinAt` | `state`, `spot` | `Vein \| null` | Lookup by spot index. |
| `freeVeinSpots` | `state` | `number[]` | Spots not occupied by normal veins or megavein. |
| `radarScanCost` | `level` | number | Indexed scan energy by radar level. |
| `radarEnergyCost` | `state` | number | Current radar's scan energy. |
| `radarBlock` | `state` | `RadarBlock \| null` | Order: maximum veins first, then energy, then availability of empty spots. |
| `scanVein` | `state`, `rng`, optional `yieldMul` | `PlayerState \| null` | Costs energy; big vein and colored vein are mutually exclusive; random taps within range; adds new vein. |
| `consumeVein` | `state`, `spot` | `PlayerState \| null` | Decreases taps; removes vein when exhausted. |
| `consumeAnyVein` | `state` | `{ state, spot, vein } \| null` | Auto-tap interface consuming the first vein. |
| `veinTapsLeft` | `state` | number | Aggregate remaining vein taps. |
| `radarUpgradeCost` | `state` | `{ level, color, amount } \| null` | Cost when below maximum radar level. |
| `upgradeRadar` | `state` | `PlayerState \| null` | Deducts stock and increases radar by one. |
| `autoScanVeins` | `state`, `rng` | `PlayerState` | Repeatedly scans while enabled, radar level allows, and `radarBlock` stays null. |
| `setAutoScan` | `state`, `on` | `PlayerState \| null` | Allowed only at radar 2 or higher. |

Sequence diagram for radar discovery:

```mermaid
sequenceDiagram
    participant Caller as "Caller"
    participant Veins as "veins.ts"
    participant Block as "radarBlock"
    participant Rng as "rng.next()"
    participant State as "new state"

    Caller->>Veins: scanVein(state, rng, yieldMul)
    Veins->>Block: radarBlock(state)
    alt blocked
        Block-->>Veins: error tag
        Veins-->>Caller: null
    else allowed
        Block-->>Veins: null
        Veins->>Rng: choose spot
        Veins->>Rng: decide big vein with yieldMul
        Veins->>Rng: decide color unless big
        Veins->>Rng: choose taps
        Veins->>State: deduct energy, append vein
        State-->>Veins: new state
        Veins-->>Caller: new state
    end
```

**Diagram sources**
- [veins.ts](../../../shared/src/sim/veins.ts)
- [config.ts](../../../shared/src/config.ts)

Concrete call example:
- Safe automated scan during settlement:
  - `const scanned = autoScanVeins(state, rng);`
- Manual discovery:
  - `if (radarBlock(state)) showFeedback(radarBlock(state)); else const next = scanVein(state, rng, dailyYield(state));`

**Section sources**
- [veins.ts](../../../shared/src/sim/veins.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Processor and Conversion Pipeline
The processor converts ore batches either to higher ores via smelting or to random enhancers via automatic processing.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `branchOf` | `branch` | `processor-auto \| processor-smelt` | Normalizes client branch names to build targets. |
| `startBranchUpgrade` | `state`, `branch`, `now` | `PlayerState \| null` | Starts the corresponding processor build. |
| `autoProcessIntervalMs` | `state` | number | Minutes-to-millisecond interval selected by `processor.auto` level. |
| `setAutoProcess` | `state`, `choice` | `PlayerState` | Sets fixed ore choice or automatic mode. |
| `pickAuto` | `state` | `{ level, color } \| null` | Chooses the ore color/level with the largest batch meeting threshold. |
| `runAutoProcess` | `state`, `now`, `rng`, `newId` | `PlayerState` | Calculates caught-up intervals up to a ceiling, loops while choices and stock allow, and preserves remainder only under ceiling conditions. |
| `canSmelt` | `state`, `level`, `color`, optional `times` | boolean | Validates integer times, level bounds, processor level, and stock. |
| `smelt` | `state`, `level`, `color`, optional `times` | `PlayerState \| null` | Converts lower-level ore to next-level same-colored ore; does not affect quotas or processed counters. |

Processing flow:

```mermaid
flowchart TD
    Start["Run auto process or manual process"] --> CheckChoice["Is autoProcess set?"]
    CheckChoice -->|No| Exit["Return unchanged state"]
    CheckChoice -->|Yes| Interval["Compute caught-up intervals"]
    Interval --> Loop{"Interval remaining?"}
    Loop -->|No| Exit
    Loop -->|Yes| Pick["Pick ore or auto pick highest stock"]
    Pick --> Enough{"Stock >= PROCESS_BATCH?"}
    Enough -->|No| Exit
    Enough --> Consume["Reduce stock and update counters"]
    Consume --> Roll{"Roll success by processChance?"}
    Roll -->|No| LeftDec["Decrement due counter"]
    Roll -->|Yes| AddEnhancer["Append new enhancer"]
    AddEnhancer --> LeftDec
    LeftDec --> Loop
```

**Diagram sources**
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [config.ts](../../../shared/src/config.ts)

Concrete call example:
- Manual smelt:
  - `if (!canSmelt(state, level, color)) return null; return smelt(state, level, color, times);`
- Batch automation:
  - `const next = runAutoProcess(state, now, rng, newId);`

Note that `processOre` is defined in `enhancers.ts` but imported by `processor.ts`. It reduces stock, records `processed` totals, and may create an enhancer whose type depends on ore color and whether the roll succeeded.

**Section sources**
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Enhancers: Slots, Merging, Equipping, and Effects
Enhancer effects are applied indirectly by changing computed stats. The mining subsystem reads them through `enhancerLevel` and `slotCount`.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `slotCount` | `state` | number | Number of unlocked slots equals drill levels present in `SLOT_UNLOCK_DRILL`. |
| `processChance` | `level`, `color`, stationLevel | number | Base or rare process chance plus station bonus, capped at 1. |
| `processOre` | `state`, `level`, `color`, `rng`, `newId` | `{ state, enhancer }` | Spends batch, updates counters, rolls enhancer or nothing. Rare ores may map to any enhancer type. |
| `mergeEnhancers` | `state`, `aId`, `bId` | `PlayerState \| null` | Requires different ids, same type and level, both unequipped, and not at maximum level. |
| `equipEnhancer` | `state`, `slot`, `id` | `PlayerState \| null` | Validates slot bounds and removes conflicting same-type equipment; occupies or releases target slot. |
| `unequipEnhancer` | `state`, `id` | `PlayerState \| null` | Clears slot if enhancer exists. |

Class-like relationships among enhancer data:

```mermaid
classDiagram
    class Enhancer {
        +string id
        +EnchantmentType type
        +number level
        +number slot
    }
    class PlayerState {
        +Enhancer[] enhancers
        +number drill
        +Record~string,number~ stock
        +ProcessorBranch autoProcess
        +number structures
    }
    class ConfigTable {
        +EnchantmentType ENHANCER_BY_COLOR
        +EnchantmentType SLOT_UNLOCK_DRILL
        +number MAX_ENHANCER_LEVEL
    }
    PlayerState --> Enhancer : "contains"
    PlayerState --> ConfigTable : "reads via config"
    Enhancers["enhancers.ts"] : "computes slotCount, processOre, merge, equip"
    ConfigTable <.. Enhancers
```

**Diagram sources**
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

Slot unlock progression:
- Drill level 0 unlocks slot 0.
- Drill level 3 unlocks slot 1.
- Drill level 5 unlocks slot 2.

Effect application paths:
- Might increases `tapPower`.
- Precision increases `rareChance`.
- Flow increases `autoTapRate`.
- Resonance increases `levelChance` for `drill + 1`.

These paths are read from `mining.ts`, keeping enhancer mutation separate from stat calculation.

**Section sources**
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Commands: Orders, TTL, Progress, and Claims
Commands turn ongoing activity into timed goals.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `commandIntervalMs` | `state` | number | Communication tower interval in milliseconds. |
| `commandSlots` | `state` | number | Maximum concurrent commands for comm level. |
| `generateCommand` | `state`, `rng`, `now`, `newId` | `Command` | Random kind, random valid target range, valid ore level up to `drill + 1`, randomized reward contribution rate, randomized energy reward, and TTL expiry. |
| `acceptCommand` | `state`, `id`, `now` | `PlayerState \| null` | Accepts only unaccepted commands after accruing energy and paying energy cost. |
| `trackProgress` | `prev`, `next` | `PlayerState` | Computes deltas between previous and new states and distributes gains by process, deposit, or mined pool keys. |
| `claimCommand` | `state`, `id` | `PlayerState \| null` | Awards full energy and contribution rewards, removes command, and increments daily command claims. |
| `expireCommands` | `state`, `now` | `PlayerState` | Removes expired commands without mutating unchanged state unnecessarily. |

Command pool key normalization:
- `process` maps to `"process"`.
- `deposit` maps to `"deposit"`.
- Mine kinds map to `"mined:<level>:<color>"`, with mineRare mapping to `"mined:<level>:rare"`.

Concrete call sequence:

```mermaid
sequenceDiagram
    participant Server as "Server Settle"
    participant Cmd as "commands.ts"
    participant Rng as "rng"
    participant Id as "newId"

    Server->>Cmd: generateCommand(state, rng, now, newId)
    Cmd-->>Server: Command with expiresAt
    Server->>Cmd: acceptCommand(state, id, now)
    Cmd-->>Server: accepted state or null
    Server->>Cmd: trackProgress(prev, next)
    Cmd-->>Server: updated commands
    Server->>Cmd: claimCommand(state, id)
    Cmd-->>Server: claimed state or null
    Server->>Cmd: expireCommands(state, now)
```

**Diagram sources**
- [commands.ts](../../../shared/src/sim/commands.ts)

Common pitfall:
- `trackProgress` compares two snapshots. A caller that updates `processed` or stock before generating the next snapshot will lose attribution. Always pass the previous settled state and the newly produced settled state.

**Section sources**
- [commands.ts](../../../shared/src/sim/commands.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Megavein: Event Rolling, Hit, Miss, and Settlement
Megaveins are temporary high-reward opportunities tied to vein discovery geometry.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `megaVeinAmount` | `drill` | number | Guaranteed drop amount equals `MEGA_VEIN_TAP_BONUS + drill`. |
| `megaVeinLevel` | `drill` | `OreLevel` | Drops at `drill + 1`, clamped to maximum ore levels. |
| `megaVeinDrops` | `state` | `TapDrop[]` | One entry per base color; no rare roll. |
| `createMegaVein` | `rng`, `now`, `id`, `allowedSpots` | `MegaVein` | Random taps, chosen spawn spot, TTL, and fixed HP. |
| `megaVeinActive` | `vein`, `now` | boolean | True while alive, not expired, with taps remaining and HP greater than zero. |
| `settleMegaVein` | `state`, `now` | `PlayerState` | Clear dead or finished mega vein. |
| `megaVeinSpawnChance` | `taps` | number | Compound probability over tapped count. |
| `rollMegaVein` | `state`, `taps`, `rng`, `now`, `newId` | `PlayerState` | Skips spawn while mega vein is active or taps are zero; filters spots internally. |
| `applyMegaHit` | `state`, `now` | `{ state, drops }` | Credits guaranteed drops and decrements taps; drops empty when storage is full. |
| `applyMegaMiss` | `state`, `now` | `PlayerState` | Decrements HP and clears vein at zero. |

Flowchart for activation and hit/miss:

```mermaid
flowchart TD
    Tap["Tap"] --> Active{"Mega vein active?"}
    Active -->|No| Skip["Normal tap path"]
    Active -->|Yes| Hit["applyMegaHit"]
    Hit --> Credit["Credit drops through addDropsCredited"]
    Credit --> Decrement["Decrement tapsLeft"]
    Decrement --> Alive{"tapsLeft > 0?"}
    Alive -->|Yes| Keep["Keep mega vein"]
    Alive -->|No| Clear["Remove mega vein"]
    Miss["ApplyMegaMiss"] --> HPCheck{"hp > 0?"}
    HPCheck -->|Yes| Keep
    HPCheck -->|No| Clear
```

**Diagram sources**
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)

Important detail:
- `applyMegaHit` returns only the credited drops. Because it delegates to `addDropsCredited`, clients should avoid showing positive feedback when the returned drop array is empty.

**Section sources**
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Daily Contracts: Lifecycle, Streaks, Rewards
Daily contracts bound short-term goals to day boundaries and streak incentives.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `dayOf` | `now` | number | Integer day derived from `DAY_MS`. |
| `generateContracts` | `drill` | `DailyContract[]` | Mine, process, and deposit targets based on drill level. |
| `createDailyState` | `now`, `drill` | `DailyState` | Initializes daily counters, day, contracts, streak, and last completed day. |
| `sessionTaps` | `state` | number | Session tap budget from reactor capacity and session share. |
| `dailyYield` | `state` | number | Multiplier 1, 0.5, or 0.25 by accumulated session taps. |
| `contractProgress` | `state`, `contract` | number | Counts towards contract from daily totals and, for deposit, adds claimed commands. |
| `quotaLevel` | `state` | `1 \| 2 \| 3 \| 4 \| 5` | Current quota tier resolved from state. |
| `rolloverDaily` | `state`, `now` | `PlayerState` | Resets counters and regenerates contracts when day changes. |
| `claimDailyContract` | `state`, `kind` | `PlayerState \| null` | Applies rewards, optionally grants rare ore, and resets streak when all contracts are completed. |

Streak rules:
- A full streak increment occurs when all contracts are claimed in a day and `lastCompletedDay` is the previous day.
- Every `DAILY_STREAK_DAYS` a special rare ore and contribution reward are granted.

Concrete call example:
- During settlement:
  - `const rolled = rolloverDaily(state, now);`
  - `const next = claimDailyContract(rolled, kind);`

**Section sources**
- [daily.ts](../../../shared/src/sim/daily.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

### Timers: Shared Drills and Builds
Timers implement construction queues independent from direct gameplay actions.

Key exported functions and business rules:

| Function | Parameters | Return | Business rule |
|---|---|---|---|
| `buildLevel` | `state`, `target` | number | Reads structure or processor branch level. |
| `isBuilding` | `state`, `target` | boolean | Reports non-zero finish time. |
| `upgradeCostFor` | `state`, `target` | `UpgradeCost \| null` | Computes ore cost for current step or null if at maximum. |
| `canAffordUpgrade` | `state`, `target` | boolean | Checks main and optional secondary requirements. |
| `startBuild` | `state`, `target`, `now` | `PlayerState \| null` | Takes ore, marks building end time. |
| `completeBuilds` | `state`, `now` | `PlayerState` | Increments level when end time has passed. |
| `startDrillInstall` | `state`, `now` | `PlayerState \| null` | Accrues energy, pays receive energy, starts drill ready queue. |
| `completeDrillInstall` | `state`, `now` | `PlayerState` | Promotes pending drill when ready. |
| `completeTimers` | `state`, `now` | `PlayerState` | Chains builds and drill completion. |

`completeTimers` is normally called during settlement so queued upgrades do not advance outside authoritative time.

**Section sources**
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

## Dependency Analysis
The engine separates concerns by import direction. Modules depend upward on configuration and downward on smaller utilities, but never create cyclic gameplay mutations.

```mermaid
graph LR
    Config["config.ts"]
    Types["types.ts"]
    Mining["mining.ts"]
    Daily["daily.ts"]
    Veins["veins.ts"]
    Base["base.ts"]
    Enhancers["enhancers.ts"]
    Processor["processor.ts"]
    Commands["commands.ts"]
    Megavein["megavein.ts"]
    Timers["timers.ts"]

    Config --> Mining
    Config --> Veins
    Config --> Processor
    Config --> Commands
    Config --> Megavein
    Config --> Daily
    Config --> Timers
    Types --> Mining
    Types --> Base
    Types --> Veins
    Types --> Processor
    Types --> Enhancers
    Types --> Commands
    Types --> Megavein
    Daily --> Base
    Base --> Veins
    Base --> Mining
    Processor --> Enhancers
    Processor --> Timers
    Commands --> Base
    Commands --> Mining
    Megavein --> Mining
    Megavein --> Veins
```

**Diagram sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

Coupling summary:
- `mining.ts` is a hub for ore math and is consumed by base, megavein, veins, and timers-related operations.
- `base.ts` coordinates passive economy and depends on `daily`, `mining`, and `veins`.
- `processor.ts` delegates ore conversion to `enhancers.ts` and uses `timers.ts` for build targeting.
- `commands.ts` depends on `accrueEnergy` and ore-key helpers.
- `megavein.ts` depends only on `mining` drops and `veins.freeVeinSpots`.

There are no circular gameplay dependencies. Time and randomness cross boundaries explicitly through parameters.

**Section sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)

## Performance Considerations
- Use `processOre` only for the configured batch size. Smaller batches cause repeated invocations with redundant stock lookups.
- Avoid recalculating `storageUsed()` repeatedly inside tight loops; cache it where practical.
- Let `completeTimers` and `accrueEnergy` run once per settlement pass instead of repeatedly.
- Prefer `applyTapCredited` when rendering numbers, but avoid re-running the whole tap cascade solely for display formatting.
- Auto process intervals should scale with level; keep the caught-up loop bounded by `AUTO_PROCESS_CATCHUP_MS`.
- Autotap loops should respect `OFFLINE_AUTOTAP_CAP_MS` and stop when storage is full or veins are exhausted.

## Troubleshooting Guide
Common pitfalls and remedies:

| Pitfall | Symptom | Remedy |
|---|---|---|
| Modify global config | Offline runs change production values; tests affect each other | Change only the `state` argument passed to functions. Read tuning values exclusively from `config.ts`. |
| Forget to credit storage | UI shows "+N" but nothing arrived; double spending possible | Always route drops through `applyTapCredited`, `addDropsCredited`, or equivalent credited helpers. |
| Confuse roll time with apply time | Reward counts appear earlier or later than expected | `rollTap` produces hypothetical drops; `applyTapCredited` or `applyMegaHit` decides what survives storage and completes the transition. |
| Treat `scanVein` output as guaranteed | `radarBlock` caused null return | Check null and display block reason from `radarBlock`. |
| Apply commands without accruing energy | Acceptance fails deterministically | Call `acceptCommand` with a settled `now`; it internally calls `accrueEnergy`. |
| Track progress incorrectly | Orders stall | Pass `prev` and `next` settled snapshots into `trackProgress`; pools are delta-based. |
| Equip enhancers too early | Equipment rejected | Slot is available only when `drill >= SLOT_UNLOCK_DRILL[slot]`. |
| Assume megavein rare rolls | Mega vein produces no rare drops | Use `megaVeinDrops`, which guarantees base colors only. |

**Section sources**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [config.ts](../../../shared/src/config.ts)

## Conclusion
The Novus-9 simulation engine is a small but carefully constrained set of pure functions. Each module reads only constants from configuration and values from passed state, returns new immutable state, and documents its own failure cases as explicit `null` values or structured results. This design makes settlement predictable, testable, and safely runnable on both server and test code. When integrating with settlement, follow the order shown in the architecture overview: roll date and timers first, then passive energy and autotap flows, then automation, then commands and megavein events, and finally translate player commands into validated pure-function calls that return concrete new states and client notifications.