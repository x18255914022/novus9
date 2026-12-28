---
title: "Enhancers: Slots, Merge, Equip & Effect Calculation"
source: qoder-repowiki
slug: "enhancers-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Enhancers: Slots, Merge, Equip & Effect Calculation

<cite>
**Referenced Files in This Document**
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [enhancers.test.ts](../../../shared/test/enhancers.test.ts)
</cite>

## Table of Contents
1. Introduction
2. Project Structure
3. Core Components
4. Architecture Overview
5. Detailed Component Analysis
6. Dependency Analysis
7. Concrete Examples
8. Performance Considerations
9. Troubleshooting Guide
10. Common Pitfalls
11. Conclusion

## Introduction
This document describes the enhancer system centered on `shared/src/sim/enhancers.ts`. It explains how equipment slots are unlocked by drill level, how ore processing produces enhancers with color-based and rare-based outcomes, how two enhancers merge into a stronger one, and how equip/unequip manages slots without mutating existing inventory items in place. It also clarifies that this module does not apply mining effects; it only prepares enhancer state while actual effect read-out happens through `mining.ts`.

## Project Structure
The enhancer system lives inside the shared simulation library under `shared/src/sim`. The core behavior is implemented in `enhancers.ts`, which depends on:
- Cross-cutting configuration constants from `../config`.
- Player state, item identifiers, and type information from `../types`.
- A numeric RNG interface from `../rng`.
- The ore key helper from `./mining`.
- Initial player structure created in `./state`.

```mermaid
graph TB
  Config["Configuration Constants<br/>shared/src/config.ts"]
  Types["Shared Type Definitions<br/>shared/src/types.ts"]
  Rng["RNG Interface<br/>shared/src/rng.ts"]
  Mining["Ore Keys and Effect Readers<br/>shared/src/sim/mining.ts"]
  State["Player Factory<br/>shared/src/sim/state.ts"]
  Enhancers["Enhancer Logic<br/>shared/src/sim/enhancers.ts"]

  Config --> Enhancers
  Types --> Enhancers
  Rng --> Enhancers
  Mining --> Enhancers
  State --> Mining

  Enhancers -.effects via mining.->|read-only| Mining
```

**Section sources**
- [enhancers.ts:1-18](../../../shared/src/sim/enhancers.ts#L1-L18)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

## Core Components
| Component | Purpose | Main Signature Notes |
|---|---|---|
| `slotCount` | Returns how many enhancer slots the player has based on current `drill` versus `SLOT_UNLOCK_DRILL` | Takes `PlayerState`; returns `number` |
| `processChance` | Computes success probability for ore processing, including station bonus and rare vs base formulas | Takes `OreLevel`, `OreColor`, optional station level |
| `processOre` | Consumes ore stock, attempts processing, and optionally creates an enhancer item | Takes `PlayerState`, ore level, color, RNG, ID factory |
| `mergeEnhancers` | Promotes one enhancer to level+1 and removes another when valid | Takes `aId`, `bId`; may return `null` |
| `equipEnhancer` | Assigns an enhancer to a slot while enforcing slot and same-type constraints | May move held enhancer out |
| `unequipEnhancer` | Clears the slot for an owned enhancer | Returns new state or `null` if id unknown |

**Section sources**
- [enhancers.ts:19-83](../../../shared/src/sim/enhancers.ts#L19-L83)
- [enhancers.test.ts:20-150](../../../shared/test/enhancers.test.ts#L20-L150)

## Architecture Overview
The enhancer workflow begins with stored ore, continues through a probabilistic process step, resolves type and level, and produces a new enhancer with no slot assigned. Slots become available as drills advance. Merging upgrades non-equipped enhancers. Equip validates slot range and uniqueness within a type and then swaps between old slot assignment and empty. Effect application is intentionally excluded here: callers use `mining.ts` readers to compute tap power, rare chance, auto-tap rate, and resonance scaling.

```mermaid
flowchart TD
  Start(["Calling Code"]) --> StockCheck["Does stock contain required batch?"]
  StockCheck -->|No| NoEnhancer["Return original state<br/>no enhancer"]
  StockCheck -->|Yes| SpendStock["Deduct batch<br/>increment processed counters"]
  SpendStock --> ChanceRoll{"Random roll below processChance?"}
  ChanceRoll -->|No| SuccessFalse["Return spent state<br/>no enhancer"]
  ChanceRoll -->|Yes| ResolveType{"Is color 'rare'?"}
  ResolveType -->|Yes| RareBranch["Select random BaseColor mapping<br/>set level PROCESS_RARE_LEVEL"]
  ResolveType -->|No| NormalBranch["Use ENHANCER_BY_COLOR[color]<br/>set level 1"]
  RareBranch --> CreateItem["Create enhancer with slot null and new ID"]
  NormalBranch --> CreateItem
  CreateItem --> PushToInventory["Add enhancer to state.enhancers"]
  PushToInventory --> ReturnEnhancer(["Return enhanced state + enhancer"])
```

**Diagram sources**
- [enhancers.ts:31-53](../../../shared/src/sim/enhancers.ts#L31-L53)

## Detailed Component Analysis

### Slot Counting
`s lotCount(state)` filters `SLOT_UNLOCK_DRILL`, counting entries whose threshold is less than or equal to `state.drill`. At default drill level zero there is one slot. The test suite verifies unlock thresholds corresponding to drill levels 0/3/5.

Concrete rules observed in testing:
- With no explicit drill increase beyond starting state, slot count equals 1.
- When `drill` becomes 3, slot count rises to 2.
- When `drill` reaches 5, slot count rises to 3.

This means `SLOT_UNLOCK_DRILL` defines discrete unlock points, and `slotCount` performs an O(n) scan across configured thresholds where `n` is small and fixed.

**Section sources**
- [enhancers.ts:19-23](../../../shared/src/sim/enhancers.ts#L19-L23)
- [config.ts:64-64](../../../shared/src/config.ts#L64-L64)
- [enhancers.test.ts:106-114](../../../shared/test/enhancers.test.ts#L106-L114)

### Processing Chance
`processChance(level, color, stationLevel)` adds a station-level bonus calculated as `PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel`, capped at 1 per branch:

- Rare branch uses `PROCESS_RARE_CHANCE + bonus`.
- Normal branch uses `PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * level + bonus`.

Testing confirms:
- Probability increases with ore level.
- Station level increases both base and rare probabilities.
- Final values remain bounded at 1.

The station level comes from `state.processor.auto`, passed by calling code rather than read internally.

**Section sources**
- [enhancers.ts:25-30](../../../shared/src/sim/enhancers.ts#L25-L30)
- [config.ts:186-193](../../../shared/src/config.ts#L186-L193)
- [enhancers.test.ts:27-46](../../../shared/test/enhancers.test.ts#L27-L46)

### Ore Processing
`processOre` implements the full creation lifecycle:

1. Compute ore key using `oreKey(level, color)`.
2. Read available stock; reject immediately when stock is smaller than `PROCESS_BATCH`.
3. Build a spent state: reduce stock by one batch, increment total `processed`, and increment `daily.processed`.
4. Roll against `processChance(level, color, state.processor.auto)`. Failures return the spent state without an enhancer.
5. Resolve enhancer type:
   - Rare color selects a random base color through `BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)]` and maps it via `ENHANCER_BY_COLOR`.
   - Non-rare color maps directly through `ENHANCER_BY_COLOR[color]`.
6. Construct the enhancer with a new identifier, a resolved type, and a level:
   - Rare: `PROCESS_RARE_LEVEL`.
   - Normal: `1`.
7. Add the enhancer with `slot: null` to the enhancer list and return both the enriched state and the enhancer.

Important behavioral consequences verified by tests:
- A successful call always deducts `PROCESS_BATCH` even if the RNG fails afterward.
- Successful results increment both global `processed` and `daily.processed`.
- Rare enhancements have higher initial level.
- Normal red enhancers map to the `'might'` type through `ENHANCER_BY_COLOR['red']`.

```mermaid
sequenceDiagram
  participant Caller as "Caller"
  participant Process as "processOre"
  participant Config as "Config Constants"
  participant RNG as "RNG Provider"
  participant Result as "Result Object"

  Caller->>Process: "level, color, rng, newId"
  Process->>Config: "resolve oreKey and PROCESS_BATCH"
  Process->>Process: "check state.stock[key]"
  alt "below PROCESS_BATCH"
    Process-->>Caller: "original state, null enhancer"
  else "enough stock"
    Process->>Process: "deduct stock, increment counters"
    Process->>RNG: "next()"
    RNG-->>Process: "probability"
    Process->>Process: "compare with processChance"
    alt "roll >= chance"
      Process-->>Caller: "spent state, null enhancer"
    else "roll < chance"
      Process->>Config: "ENHANCER_BY_COLOR, BASE_COLORS"
      Process->>RNG: "random base color when rare"
      Process->>Result: "create enhancer with newId()"
      Result-->>Caller: "enhanced state + enhancer"
    end
  end
```

**Diagram sources**
- [enhancers.ts:31-53](../../../shared/src/sim/enhancers.ts#L31-L53)
- [mining.ts:12-14](../../../shared/src/sim/mining.ts#L12-L14)
- [config.ts:25-37](../../../shared/src/config.ts#L25-L37)

### Merging Enhancers
`mergeEnhancers(state, aId, bId)` rejects invalid inputs early and returns `null`:
- Identical IDs.
- Either enhancer missing.
- Different types.
- Different levels.
- Level already at `MAX_ENHANCER_LEVEL`.
- Either enhancer currently equipped (`slot !== null`).

On success, it:
- Creates a filtered enhancer array excluding `a`.
- Finds `b` and clones it at `level + 1`.
- Preserves all other enhancers unchanged.
- Returns a new `PlayerState` with the updated enhancer list.

Because filtering deletes `a` before mapping, `b` must be distinguished solely by its ID. This works because each enhancer carries a unique identifier.

**Section sources**
- [enhancers.ts:55-68](../../../shared/src/sim/enhancers.ts#L55-L68)
- [config.ts:39](../../../shared/src/config.ts#L39-L39)
- [enhancers.test.ts:74-104](../../../shared/test/enhancers.test.ts#L74-L104)

### Equipping Enhancers
`equipEnhancer(state, slot, id)` validates:
- `0 ≤ slot < slotCount(state)`.
- Target enhancer exists.
- No conflicting owned enhancer of the same type is already occupying a different occupied slot.

If valid, it constructs a new enhancer list:
- The target enhancer receives `slot`.
- Any enhancer currently holding that slot is cleared to `slot: null`.
- All others remain unchanged.

The function therefore does not move a physically separate item instance; it updates the `slot` field on the matching enhancer object references inside the new list. If the slot was already occupied by another enhancer, that older enhancer is displaced back to `null`. If the same type occupies another valid slot, the entire operation returns `null`, preventing duplicates of the same type.

**Section sources**
- [enhancers.ts:70-79](../../../shared/src/sim/enhancers.ts#L70-L79)
- [enhancers.test.ts:116-145](../../../shared/test/enhancers.test.ts#L116-L145)

### Unequipping Enhancers
`unequipEnhancer(state, id)` returns `null` if the enhancer does not exist in `state.enhancers`. Otherwise it returns a new state where only the matching enhancer has its slot set to `null`. Ownership check is enforced by requiring the id to already belong to an enhancer in the array.

**Section sources**
- [enhancers.ts:81-83](../../../shared/src/sim/enhancers.ts#L81-L83)

## Dependency Analysis
The enhancer module imports balance parameters and lookup tables from `config.ts`. From usage, the following dependencies are observable:

| Dependency | Used By | Role |
|---|---|---|
| `SLOT_UNLOCK_DRILL` | `slotCount` | Drill thresholds unlocking slots |
| `PROCESS_STATION_CHANCE_PER_LEVEL` | `processChance` | Station bonus slope |
| `PROCESS_RARE_CHANCE`, `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL` | `processChance` | Base and level scaling |
| `PROCESS_BATCH` | `processOre` | Minimum ore cost per attempt |
| `PROCESS_RARE_LEVEL` | `processOre` | Initial level for rare enhancers |
| `ENHANCER_BY_COLOR` | `processOre` | Color-to-type resolution |
| `BASE_COLORS` | `processOre` | Random base selection for rare outcome |
| `MAX_ENHANCER_LEVEL` | `mergeEnhancers` | Upper cap for merges |
| `oreKey` | `processOre` | Hashed ore dimension |
| `Rng` interface | `processOre` | Random decision support |
| `MINING.enhancerLevel` | called by gameplay consumers | Read-only effect calculation |

```mermaid
graph LR
  Enhancers["enhancers.ts"]
  Config["config.ts"]
  Mining["mining.ts<br/>oreKey"]
  Types["types.ts"]
  Rng["rng.ts"]

  Enhancers --> Config
  Enhancers --> Types
  Enhancers --> Rng
  Enhancers --> Mining

  Miners["Game Consumers"] -.read effects.-> Mining
  Mining -.uses|equipped| Enhancers
```

**Diagram sources**
- [enhancers.ts:1-18](../../../shared/src/sim/enhancers.ts#L1-L18)
- [mining.ts:22-32](../../../shared/src/sim/mining.ts#L22-L32)

**Section sources**
- [enhancers.ts:1-18](../../../shared/src/sim/enhancers.ts#L1-L18)
- [mining.ts:12-45](../../../shared/src/sim/mining.ts#L12-L45)

## Concrete Examples

### Generating an Enhancer from Smelt Output
A common pattern is to feed ore into `processOre`:
- Provide ore stored under `oreKey(level, color)`.
- Ensure at least `PROCESS_BATCH` units exist.
- Supply an RNG and an ID generator.
- On success, the returned enhancer has `slot: null`, so it enters inventory unequipped.

Tests show that repeated calls drain stock by exactly `PROCESS_BATCH`, update both `processed` and `daily.processed`, and produce `'might'` enhancers when the input color is `'red'`. They also verify that rare ore produces an enhancer with initial level `PROCESS_RARE_LEVEL`.

**Section sources**
- [enhancers.test.ts:48-86](../../../shared/test/enhancers.test.ts#L48-L86)
- [enhancers.ts:31-53](../../../shared/src/sim/enhancers.ts#L31-L53)

### Merging Two Level-1 Precision Enhancers into Level-2
Merging requires:
- Both enhancers owned.
- Same type and level.
- Neither equipped.
- Level below `MAX_ENHANCER_LEVEL`.
- Distinct IDs.

When these hold, `mergeEnhancers` removes the first argument's entry and elevates the second argument to `level + 1`. Testing covers two identical might enhancers upgrading to level 2 and prevents further merge at maximum level.

**Section sources**
- [enhancers.test.ts:74-104](../../../shared/test/enhancers.test.ts#L74-L104)
- [enhancers.ts:55-68](../../../shared/src/sim/enhancers.ts#L55-L68)

### Equipping Slot 1
Before equipping a second slot:
- Confirm `slotCount(state)` includes slot index 1.
- Confirm the enhancer is unequipped.
- Call `equipEnhancer(state, 1, id)`.
- Expect the enhancer to report `slot === 1`.
- Use `mining.ts` readers such as `tapPower` or `enhancerLevel` to verify applied bonuses through equipped slots only.

Slots are unlocked by drill, and the test suite demonstrates direct dependency on `slotCount`, not arbitrary slot numbers.

**Section sources**
- [enhancers.test.ts:106-145](../../../shared/test/enhancers.test.ts#L106-L145)
- [mining.ts:22-45](../../../shared/src/sim/mining.ts#L22-L45)

### Failing to Equip When Another Precision Occupies Slot 1
Attempting to equip another `'precision'` enhancer while a different `'precision'` enhancer already occupies a different slot should return `null`. The conflict detector checks:
- Other owned enhancer exists.
- Its slot is not `null`.
- Its slot differs from the requested slot.
- Its type matches the target type.

Revisiting slot 0 with a higher-level `'might'` enhancer is allowed; the earlier occupant is bumped to `slot: null`. The constraint is about duplicate type presence, not about replacing the strongest existing enhancer across unrelated types.

**Section sources**
- [enhancers.ts:70-79](../../../shared/src/sim/enhancers.ts#L70-L79)
- [enhancers.test.ts:125-145](../../../shared/test/enhancers.test.ts#L125-L145)

### Effect Application Is Read-Only Here
`enhancers.ts` never reads or mutates game-effect values directly. The relevant effect reader lives in `mining.ts`:

- `enhancerLevel(state, type)` sums `level` of all enhancers matching the type whose `slot` is not `null`.
- That value feeds computed properties such as `tapPower`, `rareChance`, `autoTapRate`, and resonance scaling.

Consequently, the write path is limited to enhancer ownership, level, and slot fields. Consumers must pass `state` around and recompute effects. There is no hidden auto-application trigger inside `enhancers.ts`.

**Section sources**
- [mining.ts:22-45](../../../shared/src/sim/mining.ts#L22-L45)
- [enhancers.ts:55-83](../../../shared/src/sim/enhancers.ts#L55-L83)

## Performance Considerations
- `slotCount` scans `SLOT_UNLOCK_DRILL`. The constant size makes it cheap, but repeated invocations in hot paths could be memoized if drill changes infrequently.
- `processChance` and `processOre` perform constant-time arithmetic and map lookups per ore key. The dominant cost is the RNG call and object spread operations.
- `mergeEnhancers` creates a new array and clones one enhancer. Copying scales linearly with enhancer list length, which is normally small.
- `equipEnhancer` maps over the full enhancer list once. Large inventories would benefit from indexing by ID or type, although current gameplay scale suggests linear scanning remains acceptable.
- All functions return new `PlayerState` snapshots rather than mutating arrays in place, ensuring deterministic replayability and simpler server-side verification at the cost of frequent object allocation.

[No sources needed since this section provides general guidance grounded in visible implementations]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| `processOre` returns no enhancer but stock was reduced | Required batch quantity was below `PROCESS_BATCH` or RNG roll failed | Check stock quantity and `processor.auto`; increase station level if desired |
| `mergeEnhancers` returns `null` unexpectedly | Identical IDs, missing enhancer, type mismatch, level mismatch, max level reached, or any enhancer equipped | Validate both IDs, confirm equal type and level, ensure level is below `MAX_ENHANCER_LEVEL`, and unequip first |
| `equipEnhancer` returns `null` | Slot out of range, missing enhancer, or same-type conflict elsewhere | Verify `slotCount(state)` allows the slot, confirm the enhancer belongs to current player, and ensure no other owned enhancer of the same type occupies a different slot |
| Unequipping returns `null` | Item id is not present in `state.enhancers` | Check ownership before calling unequip |
| Expected bonus did not change after equip | Enhancer was not actually moved into an occupied slot, or the consumer did not recalculate from updated `state` | Re-read values through `mining.ts` effect readers using the returned state |
| Rare enhancer type appears unexpected | Rare color resolves to a randomly chosen base color before mapping through `ENHANCER_BY_COLOR` | Treat base color choice as random; expect distribution across mapped types rather than a single deterministic type |

**Section sources**
- [enhancers.ts:25-83](../../../shared/src/sim/enhancers.ts#L25-L83)
- [enhancers.test.ts:27-145](../../../shared/test/enhancers.test.ts#L27-L145)

## Common Pitfalls
- **Equipping moves the item instead of flipping slots**: The implementation sets `slot` on the matching enhancer and clears the previously occupied slot. It does not swap whole objects by value. Viewers should inspect `slot` fields rather than assuming identity swapping.
- **Allowing duplicates of the same type**: Equip explicitly rejects a second enhancer of the same type unless the replacement targets the exact slot that already holds that type. Do not bypass `equipEnhancer` when enforcing uniqueness.
- **Assuming merge increases level beyond `MAX_ENHANCER_LEVEL`**: Merge returns `null` when either enhancer is already at maximum level. Always check the returned state before applying the upgraded result.

**Section sources**
- [enhancers.ts:55-79](../../../shared/src/sim/enhancers.ts#L55-L79)
- [enhancers.test.ts:96-145](../../../shared/test/enhancers.test.ts#L96-L145)

## Conclusion
The enhancer system cleanly separates creation, upgrading, and slot management from effect computation. `slotCount`, `processChance`, and `processOre` determine availability and produce new enhancers deterministically given a seed. `mergeEnhancers` enforces strong constraints around ownership, identity, type alignment, level equality, and maximum level. `equipEnhancer` and `unequipEnhancer` treat slots as exclusive, type-scoped positions and mutate only the affected enhancer entries. Game effects remain read-only accessors in `mining.ts`, which keeps this module predictable and safe for simulation, serialization, and replay.

[No sources needed since this section summarizes without analyzing specific files]