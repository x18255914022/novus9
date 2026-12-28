---
title: "Enhancer System & Ore Processing Pipeline"
source: qoder-repowiki
slug: "enhancers-and-processing"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gameplay-systems"
---
# Enhancer System & Ore Processing Pipeline

<cite>
**Referenced Files in This Document**
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [enhancers.test.ts](../../../shared/test/enhancers.test.ts)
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

The enhancer system and ore-processing pipeline convert raw mined ore into persistent mining upgrades. The workflow has two layers:

- **Ore processing.** A batched conversion of ore into random enhancers, with the outcome influenced by ore level, ore color, auto-process station level, and a server-side randomness source.
- **Enhancer management.** Inventory-backed merging of two matching enhancers into a single higher-level enhancer, plus slot-based equip/unequip operations that change what augments mining.

Every mutable value is owned by `PlayerState`. Pure simulation functions accept a state snapshot and return either a new immutable state or `null` when an action cannot be performed. Server endpoints validate request shapes before calling those simulation functions. All balance values such as batch sizes, probabilities, drill unlock levels, and maximum enhancer levels come from `@novus/shared`; only identifiers, randomness anchors, and timestamps are supplied at runtime.

## Project Structure

| Area | Responsibility | Primary files |
|---|---|---|
| Simulation core | Immutable state transitions for ore processing, merging, equipping, and smelting | `shared/src/sim/enhancers.ts`, `shared/src/sim/processor.ts`, `shared/src/sim/mining.ts` |
| Shared types and balance data | Shape of `PlayerState`, enhancer metadata, drill unlocks, and probability constants | `shared/src/types.ts`, `shared/src/config.ts` |
| Server HTTP routes | Request validation, settlement, persistence, and delegation to pure simulators | `apps/server/src/app.ts` |
| Tests | Behavior verification of process chance, automatic batching, smelt limits, merge rules, and slot counts | `shared/test/enhancers.test.ts`, `shared/test/processor.test.ts` |

```mermaid
graph TB
  Client["Client"]
  Http["Express API<br/>apps/server/src/app.ts"]
  Settler["settle<br/>shared/sim/state"]
  EnhSim["Enhancer simulator<br/>shared/sim/enhancers.ts"]
  ProcSim["Processor simulator<br/>shared/src/sim/processor.ts"]
  MineSim["Mining helpers<br/>shared/src/sim/mining.ts"]
  Config["Balance constants<br/>shared/src/config.ts"]
  Types["State and type definitions<br/>shared/src/types.ts"]
  Db["Persistent player record"]

  Client --> Http
  Http --> Settler
  Http --> EnhSim
  Http --> ProcSim
  Settler --> EnhSim
  Settler --> ProcSim
  EnhSim --> MineSim
  EnhSim --> Config
  EnhSim --> Types
  ProcSim --> Config
  ProcSim --> Types
  Http --> Db
```

**Diagram sources**
- [app.ts:270-411](../../../apps/server/src/app.ts#L270-L411)
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [config.ts:1-200](../../../shared/src/config.ts#L1-L200)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

**Section sources**
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [app.ts:270-411](../../../apps/server/src/app.ts#L270-L411)

## Core Components

### Drill-slot unlocks

The number of available enhancer slots is derived solely from the current drill level. `slotCount(state)` counts how many entries in `SLOT_UNLOCK_DRILL = [0, 3, 5]` are less than or equal to `state.drill`:

| Slot index | Required drill level |
|---|---|
| 0 | 0 |
| 1 | 3 |
| 2 | 5 |

Consequences:

- A brand-new player with `drill === 0` has one slot.
- Reaching drill level 3 adds the second slot.
- Reaching drill level 5 adds the third and final slot.

Slot count does not require explicit storage updates. It is computed from `state.drill`, so a pending drill installation becomes effective only after the installation completes and the persisted `drill` value advances.

### Inventory-backed merge

`mergeEnhancers(state, aId, bId)` performs an inventory operation over `state.enhancers`:

- Rejects duplicate IDs (`aId === bId`).
- Requires both enhancers to exist in the same `PlayerState`.
- Requires identical type and level.
- Rejects enhancement beyond `MAX_ENHANCER_LEVEL` (5).
- Rejects either enhancer if it is already equipped (`slot !== null`).
- Removes the first enhancer ID from the list and promotes the second enhancer's level by one.

The caller should treat `null` as "no mutation occurred". It must not discard an existing response merely because the client re-submitted the same merge.

### Equipment lifecycle

Equipping enforces:

1. The slot must be within `[0, slotCount(state))`.
2. The enhancer must exist in `state.enhancers`.
3. No other equipped enhancer may share the target type.
4. Equipping into an occupied slot moves ownership from the previous enhancer back to the inventory.

Unequipping sets `slot` to `null` for the given ID. Unequip accepts any valid ID even if the enhancer is currently unequipped; this makes the request safe to retry.

### Effect types and how they mutate outcomes

Enhancer types are `'might'`, `'precision'`, `'flow'`, and `'resonance'`, mapped from base ore colors through `ENHANCER_BY_COLOR`:

| Base color | Enhancer type |
|---|---|
| red | might |
| blue | precision |
| green | flow |
| black | resonance |

Enhancers do not modify the miner directly. `shared/src/sim/mining.ts` reads equipped enhancer totals at tap time:

| Effect type | Computed metric | How it changes mining |
|---|---|---|
| might | Sum of equipped levels | Adds per-tap base yield through `tapPower` |
| precision | Sum of equipped levels | Increases rare-ore probability through `rareChance` |
| flow | Sum of equipped levels | Increases autonomous taps per second through `autoTapRate` |
| resonance | Sum of equipped levels | Scales next-level ore probability through `levelChance` |

All four metrics use the sum of equipped levels, not just one enhancer. The maximum individual enhancer level is five, so stacking multiple equipped enhancers is required for multi-digit effects. Because these are read during `rollTap` and tap-rate calculations rather than applied inside `processOre`, changing equipment affects future mine and autotap rounds, not already-finished conversions.

**Section sources**
- [enhancers.ts:10-83](../../../shared/src/sim/enhancers.ts#L10-L83)
- [config.ts:20-50](../../../shared/src/config.ts#L20-L50)

## Architecture Overview

```mermaid
sequenceDiagram
  participant UI as "Client UI"
  participant HTTP as "POST /api/process"
  actor State as "Settled PlayerState"
  participant Process as "processOre"
  participant Equip as "equipEnhancer"
  participant Merge as "mergeEnhancers"

  UI->>HTTP: "{ level, color }"
  HTTP->>State: Validate level, color, stock >= 10
  alt Insufficient ore
    HTTP-->>UI: { error: "invalid action" }
  else Success
    HTTP->>Process: Consume 10 ore and roll enhancer
    Process-->>HTTP: { state, enhancer? }
    Note over Process: Rare ore can produce level-2 output
    HTTP->>HTTP: syncPendingDrill + trackProgress
    HTTP-->>UI: { player, enhancer? }
  end

  UI->>HTTP: "{ id, slot }"
  HTTP->>Equip: Enforce unlocked slot and unique type
  Equip-->>HTTP: New state or null
  HTTP-->>UI: Updated player state

  UI->>HTTP: "{ a, b }"
  HTTP->>Merge: Validate matching types/levels
  Merge-->>HTTP: Promoted enhancer or null
  HTTP-->>UI: Updated inventory
```

**Diagram sources**
- [app.ts:338-411](../../../apps/server/src/app.ts#L338-L411)
- [enhancers.ts:30-83](../../../shared/src/sim/enhancers.ts#L30-L83)

## Detailed Component Analysis

### Ore-conversion function

`processOre(state, level, color, rng, newId)` is the authoritative converter. It returns `{ state, enhancer }` where `enhancer` is nullable:

1. Build the stock key as `oreKey(level, color)`, i.e. `<level>:<color>`.
2. Read the available amount (`state.stock[key] ?? 0`).
3. If fewer than `PROCESS_BATCH` (10) units remain, return `{ state, enhancer: null }` unchanged.
4. Deduct exactly ten units and create a temporary spent state tracking the deducted stock plus incremented `processed` and `daily.processed`.
5. Roll against `processChance(level, color, state.processor.auto)` using `rng.next()`.
6. On failure, return only the deducted-and-counted state with no enhancer.
7. On success, determine enhancer type from the provided color via `ENHANCER_BY_COLOR[color]`; for `color === 'rare'`, pick randomly from `ENHANCER_BY_COLOR[BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)]]`.
8. Return level `PROCESS_RARE_LEVEL` (2) for rare ore and level 1 for ordinary ore.
9. Append the enhancer to `state.enhancers` with `slot` initially `null`.

This function never throws. It always returns a well-formed result object containing both the updated state and a nullable enhancer.

```mermaid
flowchart TD
  Start(["processOre call"]) --> Key["Compute stock key from level and color"]
  Key --> CheckStock{"stock >= PROCESS_BATCH?"}
  CheckStock -->|No| NoOre["Return { state, enhancer: null }"]
  CheckStock -->|Yes| Spend["Spend 10 ore<br/>increment processed counters"]
  Spend --> Roll["Roll against<br/>base + level + station bonus"]
  Roll --> Hit{"Random value below chance?"}
  Hit -->|No| ReturnSpent["Return spent state without enhancer"]
  Hit -->|Yes| SelectType["Select enhancer type<br/>from color or BASE_COLORS"]
  SelectType --> Create["Create level-1 enhancer<br/>or level-2 for rare ore"]
  Create --> Append["Append to state.enhancers"]
  Append --> Success(["Return enhancer and state"])
```

**Diagram sources**
- [enhancers.ts:30-52](../../../shared/src/sim/enhancers.ts#L30-L52)
- [config.ts:150-210](../../../shared/src/config.ts#L150-L210)

### Chance calculation

`processChance(level, color, stationLevel = 1)` distinguishes ordinary and rare ore:

- Rare ore uses the rare base chance plus the auto-process station bonus, capped at 1.
- Ordinary ore uses `PROCESS_BASE_CHANCE`, plus `PROCESS_CHANCE_PER_LEVEL * level`, plus the auto-process station bonus, also capped at 1.
- The station bonus is `PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel`. The default `stationLevel` is 1, but callers pass `state.processor.auto` — meaning manual processing still benefits from the upgraded auto branch, while the numeric value acts as the station level.

### Automatic processor branch

Automatic processing is configured through three fields on `PlayerState`:

- `autoProcess`: choice shape `{ mode: 'auto' }` or `{ level, color }`.
- `autoProcessAt`: last anchor timestamp.
- `processor.auto`: station level controlling the interval.

`setAutoProcess(state, choice)` simply clones state with the new `autoProcess` value, returning `{ ...state, autoProcess: choice }`. It accepts `AutoProcessChoice | null`, so the endpoint can disable automation entirely.

`runAutoProcess(state, now, rng, newId)` is the loop:

1. Returns `state` immediately if `autoProcess` is falsy.
2. Reads `anchor = state.autoProcessAt`.
3. Computes `rawElapsed = max(0, now - anchor)` and clamps it to `AUTO_PROCESS_CATCHUP_MS`.
4. Derives `interval = AUTO_PROCESS_INTERVAL_MIN[state.processor.auto] * 60_000` and `due = floor(elapsed / interval)`.
5. Returns early when `due <= 0`.
6. For each remaining attempt: stops if `autoProcess` became disabled, picks the requested color or the most abundant eligible ore via `pickAuto`, verifies at least `PROCESS_BATCH` ore units remain, calls `processOre`, decrements the counter, and keeps `next` as the latest result.
7. Preserves the fractional remainder only when every due attempt succeeded AND `rawElapsed` did not hit the catch-up ceiling, then writes `autoProcessAt: now - remainder`.

`/api/processor/auto` accepts `mode: 'auto'` or `{ level, color }`, rejects invalid combinations by returning `null`, and resets `autoProcessAt` whenever the selected ore or mode changes. When `mode === 'auto'`, it also sets `autoProcessAt: now` so timing restarts deterministically.

### Manual smelt branch

`smelt(state, level, color, times)` converts ore of level N into level N+1 using the same color. Its guard is delegated to `canSmelt`:

- `times` must be an integer of at least one.
- The ore level must be between 1 and 4, and must not exceed `state.processor.smelt`.
- The stock must contain at least `times * SMELT_RATE`.
- Smelt mutates the source stock downward and the target stock upward in one cloned `stock` record.
- Smelt never updates `processed`, daily counters, or quota progress.

Smelt is therefore a high-density upgrade path for advancing ore level, whereas `processOre` trades ore probability for potential enhancer drops.

### Endpoints invoked from the mine settlement path

The general `act` wrapper validates, settles, applies, tracks pending drill progress, persists, and responds. Used by the enhancer and processor endpoints:

- `/api/process` — validates ore level and color, guards `PROCESS_BATCH` on the client-side stock check, calls `processOre`, and wraps the result as `{ state, data: { enhancer } }`.
- `/api/merge` — calls `mergeEnhancers(state, String(body.a), String(body.b))`.
- `/api/equip` — validates that `body.slot` is an integer and delegates to `equipEnhancer`.
- `/api/unequip` — delegates to `unequipEnhancer`.
- `/api/smelt` — normalizes `times` to a default of one, clamps the multiplier to 100, and calls `smelt`.
- `/api/processor/auto` — accepts `mode` or `{ level, color }`, rejects invalid combinations, and resets `autoProcessAt`.

`/api/mine` is separate but shares the same settle/load/save discipline. It credits drops via `applyTapCredited`, advances drill eligibility through `syncPendingDrill(trackProgress(...))`, rolls mega-vein opportunities, and persists before responding.

```mermaid
sequenceDiagram
  participant API as "express handler"
  participant Act as "act wrapper"
  participant Sim as "pure sim function"
  participant Dr = "syncPendingDrill"

  API->>Act: POST /api/process or /api/merge
  Act->>Act: settle(load(...), now, rng, newId)
  Act->>Sim: apply(before, body, now)
  Sim-->>Act: state, modified state, or null
  actalt Invalid action
    Act-->>API: Save before state and respond { error: "invalid action" }
  else Valid mutation
    Act->>Dr: syncPendingDrill(trackProgress(before, state))
    Dr-->>Act: tracked state
    Act-->>API: Save tracked and return { player, enhancer?, ...data }
  end
```

**Diagram sources**
- [app.ts:222-271](../../../apps/server/src/app.ts#L222-L271)
- [app.ts:338-411](../../../apps/server/src/app.ts#L338-L411)

### Request and response shapes

#### Convert ore — `POST /api/process`

Request body:

```json
{ "level": 1, "color": "red" }
```

Success responses (no enhancer):

```json
{
  "player": { "stock": { "1:red": 490 }, "daily": { "processed": 110 }, "...": "trimmed" },
  "serverTime": 1700000000000
}
```

Success response (with enhancer):

```json
{
  "player": { "stock": { "1:red": 490 }, "enhancers": [...], "...": "trimmed" },
  "enhancer": {
    "id": "<newly generated UUID>",
    "type": "might",
    "level": 1,
    "slot": null
  },
  "serverTime": 1700000000000
}
```

Failure response (insufficient ore or invalid input):

```json
{ "error": "invalid action" }
```

Note the field name is `a`/`b` on merge inputs and `level`/`color` here; the level and color must be members of `ORE_LEVELS` and `ALL_COLORS` respectively.

#### Merge two enhancers — `POST /api/merge`

Request body:

```json
{ "a": "<enhancer-id-first>", "b": "<enhancer-id-second>" }
```

Success response carries the merged enhancer as the sole member of `state.enhancers` with level increased by one and the first ID removed:

```json
{ "player": { "enhancers": [{ "id": "<b-id>", "type": "might", "level": 2, "slot": null }] }, "serverTime": 1700000000000 }
```

Failure response:

```json
{ "error": "invalid action" }
```

Blocked conditions are: `a === b`, missing enhancer, mismatched type or level, level already at `MAX_ENHANCER_LEVEL`, or either enhancer currently equipped.

#### Equip into an unlocked slot — `POST /api/equip`

Request body:

```json
{ "slot": 0, "id": "<enhancer-id>" }
```

Success response replaces the chosen `slot` number and clears the slot previously held by another enhancer:

```json
{ "player": { "enhancers": [{ "id": "...", "type": "might", "level": 1, "slot": 0 }] }, "serverTime": 1700000000000 }
```

Failure response:

```json
{ "error": "invalid action" }
```

Blocked conditions are: `slot` not an integer, `slot < 0` or `slot >= slotCount(state)`, unknown ID, or another enhancer already occupying the same type.

#### Set auto mode — `POST /api/processor/auto`

Request bodies:

```json
{ "mode": "auto" }
```

```json
{ "level": 1, "color": "red" }
```

Both return the updated `player` with `autoProcess` populated and `autoProcessAt` reset to `now`. Invalid combinations return `{ "error": "invalid action" }`.

#### Smelt ore — `POST /api/smelt`

Request body:

```json
{ "level": 2, "color": "blue", "times": 3 }
```

`times` defaults to 1, then gets clamped to a maximum of 100 by the endpoint before reaching `smelt`. Success mutates source and target stock keys together; the enhancer list is untouched. Failure returns `{ "error": "invalid action" }` when the branch is unsupported, the level is out of range, the level exceeds `processor.smelt`, or stock is insufficient.

### Error summary

| Condition | Returned shape |
|---|---|
| Insufficient ore for one process batch | `{ error: "invalid action" }` |
| Unrecognized level or color | `{ error: "invalid action" }` |
| Invalid equipment slot | `null` → `{ error: "invalid action" }` |
| Unknown enhancer ID | `null` → `{ error: "invalid action" }` |
| Same-type conflict on equip | `null` → `{ error: "invalid action" }` |
| Smelt exceeds branch level or ore | `null` → `{ error: "invalid action" }` |
| Invalid JSON or oversized payload | `{ error: "bad request" }` or `{ error: "payload too large" }` |
| Auto process choosing `mode: 'auto'` without prior configuration | handled by caller; `runAutoProcess` short-circuits when `autoProcess` is falsy |

All numeric constraints come from `@novus/shared`: `PROCESS_BATCH = 10`, `PROCESS_BASE_CHANCE = 0.12`, `PROCESS_CHANCE_PER_LEVEL = 0.02`, `PROCESS_RARE_CHANCE = 0.3`, `PROCESS_STATION_CHANCE_PER_LEVEL = 0.03`, `PROCESS_RARE_LEVEL = 2`, `MAX_ENHANCER_LEVEL = 5`, `SMELT_RATE`, `AUTO_PROCESS_CATCHUP_MS`, `AUTO_PROCESS_INTERVAL_MIN`, `SLOT_UNLOCK_DRILL`, `ORE_LEVELS`, and `ALL_COLORS`.

**Section sources**
- [enhancers.ts:30-83](../../../shared/src/sim/enhancers.ts#L30-L83)
- [processor.ts:12-81](../../../shared/src/sim/processor.ts#L12-L81)
- [app.ts:222-411](../../../apps/server/src/app.ts#L222-L411)
- [processor.test.ts:20-131](../../../shared/test/processor.test.ts#L20-L131)

## Dependency Analysis

```mermaid
graph LR
  Types["types.ts"]
  Config["config.ts"]
  Mining["mining.ts"]
  Enhancers["enhancers.ts"]
  Processor["processor.ts"]
  App["apps/server/app.ts"]
  TestEnh["enhancers.test.ts"]
  TestProc["processor.test.ts"]

  TestEnh --> Enhancers
  TestProc --> Processor
  Processor --> Enhancers
  Processor --> Timers["timers.ts"]
  Enhancers --> Config
  Enhancers --> Types
  Enhancers --> Mining
  App --> Enhancers
  App --> Processor
  App --> Mining
  App --> Config
  App --> Types
  Processor --> Config
  Processor --> Types
```

**Diagram sources**
- [enhancers.ts:1-11](../../../shared/src/sim/enhancers.ts#L1-L11)
- [processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)
- [app.ts:1-60](../../../apps/server/src/app.ts#L1-L60)

Key coupling observations:

- `enhancers.ts` depends on `mining.ts` for the `oreKey` representation and imports configuration constants.
- `processor.ts` depends on `enhancers.ts` for `processOre`, on `config.ts` for batch size, smelt cost, and interval constants, and on `timers.ts` for `startBuild`.
- `app.ts` depends on both pure modules plus shared utilities such as `syncPendingDrill` and `trackProgress`.
- Neither module mutates a global store; they all receive and return snapshots.
- Tests assert behavior that is otherwise unreachable from the visual layer alone, making them important behavioral contracts.

**Section sources**
- [enhancers.ts:1-11](../../../shared/src/sim/enhancers.ts#L1-L11)
- [processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)
- [app.ts:1-60](../../../apps/server/src/app.ts#L1-L60)

## Performance Considerations

The design favors correctness over micro-optimization:

- Batch sizes are constant integers, avoiding repeated allocation of dynamic batches.
- Merging, equipping, and smelting operate over small fixed-size arrays or records rather than scanning large inventories.
- Automatic processing bounds its loop by the lesser of elapsed attempts and offline-catchup attempts, preventing unbounded offline loops while still permitting bulk backfill.
- Storage capacity checks are O(storage keys). Storage grows as ore level × color combinations increase, so the inner loop in `storageUsed` scales with distinct stock keys rather than total ore amount.
- Probability arithmetic uses single-precision random values and avoids unnecessary recomputation across calls.

For scaling improvements, consider:

- Caching slot count per player tier if slot changes become more complex.
- Indexing `enhancers` by type and level during high-volume equipment swaps.
- Keeping `stock` sparse but bounded; the current string-key format aligns with `oreKey` and needs no additional structure.
- Measuring offline catch-up performance when `AUTO_PROCESS_CATCHUP_MS` or the automax interval combination produces hundreds of attempts.

## Troubleshooting Guide

### Slots remain locked after drill level-up

If the UI shows slot 1 or 2 as unavailable after upgrading, verify:

1. The persisted `drill` field reached 3 or 5. Slot derivation depends only on `state.drill`.
2. The drill installation completed. `pendingDrill` does not itself create slots.
3. The client called `/api/state` or received the settled response instead of trusting a stale local snapshot.
4. The route was `/api/upgrade` for a structure rather than a drill installation flow.

Re-check slot count after the server-saved state reaches drill 3 and drill 5.

### Auto versus smelt produces ambiguous results

Use this decision table:

| Goal | Route | Input | Outcome |
|---|---|---|---|
| Convert ore into enhancers | `/api/process` | `{ level, color }` | Deducts ten ore, optionally yields a level-1 enhancer or none |
| Upgrade ore level for density | `/api/smelt` | `{ level, color, times }` | Converts multiples of `SMELT_RATE` from level N into N+1 |
| Keep the machine converting ore automatically | `/api/processor/auto` | `{ mode: 'auto' }` or `{ level, color }` | Updates `autoProcess` and restarts `autoProcessAt` |

Common mistakes and their responses:

- Calling `/api/process` with fewer than ten ore returns `{ error: "invalid action" }`.
- Passing an unsupported level or color also returns `{ error: "invalid action" }`.
- Calling `/api/smelt` with an unsupported ore branch or insufficient ore returns `{ error: "invalid action" }`.
- Switching auto mode without expecting `autoProcessAt` to reset will observe unexpected timing.
- `smelt` does not increase `processed`; do not rely on it for daily-process targets.
- Remember that `processChance` receives `state.processor.auto`, so the station level influences probability regardless of whether the player manually pressed the button.

### Multiple rapid taps create duplicates

Both `/api/merge` and `/api/equip` are designed for safe retries:

- `mergeEnhancers` returns `null` if the inputs are the same enhancer, missing, mismatched type/level, max-level, or equipped.
- `equipEnhancer` returns `null` for blocked slots, unknown enhancers, or conflicting types.
- `unequipEnhancer` treats a repeated unequip as idempotent because setting `slot` to `null` again is harmless.

The server wrapper saves the pre-action state when the simulated action returns `null`, preventing accidental loss when retrying failed requests. Clients should still avoid treating a rejected merge as success; compare returned state and enhancer lists to detect whether anything actually changed.

### Idempotency across a batched tap window

`processOre` consumes stock inside the pure function and the server validates `stock >= PROCESS_BATCH` before calling it, so a second identical request cannot accidentally spend ore already deducted by a previous request within the same settled transaction. `runAutoProcess` breaks out of its loop as soon as `next.stock[key] < PROCESS_BATCH`, so late arrivals stop rather than underflow stock. `mergeEnhancers` and `equipEnhancer` both fail fast on duplicate or absent IDs, so replaying a merge once per unique pair cannot promote a single item twice.

**Section sources**
- [enhancers.test.ts:60-150](../../../shared/test/enhancers.test.ts#L60-L150)
- [processor.test.ts:20-131](../../../shared/test/processor.test.ts#L20-L131)
- [app.ts:222-411](../../../apps/server/src/app.ts#L222-L411)

## Conclusion

The enhancer system separates three concerns cleanly: ore-to-enhancer probability, inventory-backed promotion, and equip-driven stat influence. `processOre` guarantees deterministic stock consumption and counter increments regardless of the roll result. `mergeEnhancers`, `equipEnhancer`, and `unequipEnhancer` reject unsafe mutations explicitly rather than silently failing. `smelt` offers a parallel path for increasing ore level without touching processing quotas.

When documenting player-visible behavior, always tie outcomes back to:

- the ore level and color passed into `processOre`;
- the `processor.auto` station level used in `processChance`;
- the `processor.smelt` branch level checked by `canSmelt`;
- the drill level that determines `slotCount`;
- the equipped enhancer totals read during tap resolution; and
- the batch size, probability caps, and maximum enhancer level defined in `config.ts`.

The server endpoints provide predictable rejection shapes for blocked slots and insufficient resources, while the pure simulation layer remains testable without networking or persistence.