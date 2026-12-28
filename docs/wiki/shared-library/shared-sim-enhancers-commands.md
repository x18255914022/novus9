---
title: "Enhancers & Command System"
source: qoder-repowiki
slug: "shared-sim-enhancers-commands"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Enhancers & Command System

<cite>
**Referenced Files in This Document**
- [shared/src/sim/enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [shared/src/sim/commands.ts](../../../shared/src/sim/commands.ts)
- [shared/src/config.ts](../../../shared/src/config.ts)
- [shared/src/types.ts](../../../shared/src/types.ts)
- [shared/src/rng.ts](../../../shared/src/rng.ts)
- [shared/test/enhancers.test.ts](../../../shared/test/enhancers.test.ts)
- [shared/test/commands.test.ts](../../../shared/test/commands.test.ts)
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
This document describes the two closely coupled gameplay subsystems located in `shared/src/sim`: the **Enhancer** subsystem (itemization, slotting, merging, and crafting) and the **Command** subsystem (procedural orders that reward contribution and energy). Both subsystems consume shared balance constants from `shared/src/config.ts`, operate on an immutable `PlayerState` snapshot described in `shared/src/types.ts`, and are exercised by the unit tests under `shared/test/`.

The document explains each function's contract — inputs, outputs, null/error behavior — and the invariants enforced at the call site, using only evidence from the repository source and tests.

## Project Structure
Both subsystems are leaf utilities inside the `shared/src/sim` folder:

| File | Responsibility |
| --- | --- |
| `shared/src/sim/enhancers.ts` | Slot counting, ore processing into enhancers, merging two equal enhancers, equipping/unequipping slots, and enhancer effect helpers (`processChance`). |
| `shared/src/sim/commands.ts` | Generating mine/process/deposit commands, accepting them against energy cost, tracking progress by comparing two states, claiming completed commands, and expiring old commands. |
| `shared/src/config.ts` | All balance constants (`ENHANCER_*`, `SLOT_UNLOCK_DRILL`, `COMM_SLOTS`, `COMMAND_*`, etc.). |
| `shared/src/types.ts` | Shared types: `PlayerState`, `Enhancer`, `Command`, `EnhancerType`, `CommandKind`. |
| `shared/src/rng.ts` | Deterministic RNG used by generators to make output reproducible. |

```mermaid
graph TB
    subgraph "Shared Types"
        TTypes["shared/src/types.ts<br/>PlayerState, Enhancer, Command"]
    end
    subgraph "Shared Config"
        TConfig["shared/src/config.ts<br/>constants"]
    end
    subgraph "Enhancer Subsystem"
        EFile["shared/src/sim/enhancers.ts<br/>merge / equip / unequip<br/>processOre / processChance"]
    end
    subgraph "Command Subsystem"
        CFile["shared/src/sim/commands.ts<br/>generate / accept / claim<br/>trackProgress / expire"]
    end
    TRNG["shared/src/rng.ts<br/>Rng"]
    TTypes --> EFile
    TConfig --> EFile
    TRNG --> EFile
    TTypes --> CFile
    TConfig --> CFile
    TRNG --> CFile
```

**Diagram sources**
- [shared/src/sim/enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [shared/src/sim/commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [shared/src/config.ts:1-200](../../../shared/src/config.ts#L1-L200)
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [shared/src/rng.ts](../../../shared/src/rng.ts)

**Section sources**
- [shared/src/sim/enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [shared/src/sim/commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [shared/src/config.ts:1-200](../../../shared/src/config.ts#L1-L200)
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)

## Core Components
This section summarizes the public API surface that callers depend upon.

### Enhancer API
| Function | Signature Summary | Return Shape | Null Cases |
| --- | --- | --- | --- |
| `slotCount(state)` | `number` | Number of unlocked enhancer slots based on `state.drill`. | Never. |
| `processChance(level, color, stationLevel?)` | Probability in `[0, 1]` | Enhanced chance per processed batch. | Never. |
| `processOre(state, level, color, rng, newId)` | `{ state, enhancer }` | Consumes 10 ore, may drop a random `Enhancer`. Returns `{ state, enhancer: null }` when insufficient stock or roll fails. | Insufficient stock; failed roll. |
| `mergeEnhancers(state, aId, bId)` | `PlayerState \| null` | Merges two equal-type+level enhancers into one higher-level. | Same id; missing ids; mismatch type/level; already maxed; either occupies a slot. |
| `equipEnhancer(state, slot, id)` | `PlayerState \| null` | Moves `id` to `slot`, clearing any other occupant of that slot. | Bad slot; `id` absent; another enhancer of the same type already sits elsewhere. |
| `unequipEnhancer(state, id)` | `PlayerState \| null` | Clears `slot` on the matching enhancer. | `id` not present in `state.enhancers`. |

### Command API
| Function | Signature Summary | Return Shape | Null Cases |
| --- | --- | --- | --- |
| `commandIntervalMs(state)` | `number` | Milliseconds between command ticks based on comm level. | Never. |
| `commandSlots(state)` | `number` | Maximum concurrent command slots via `COMM_SLOTS[comm]`. | Never. |
| `generateCommand(state, rng, now, newId)` | `Command` | New order with randomized target/rewards, `accepted=false`, `expiresAt = now + TTL`. | Never. |
| `acceptCommand(state, id, now)` | `PlayerState \| null` | Deducts cost, sets `accepted=true` on that command. | Command absent or already accepted; after energy accrual remaining `energy < cost`. |
| `trackProgress(prev, next)` | `PlayerState` | Increments `progress` of each accepted command from deltas in the action. | Returns input when no commands remain. |
| `claimCommand(state, id)` | `PlayerState \| null` | Grants rewards, removes command, bumps daily counter. | Absent; not accepted; `progress < target`; also rejected when called twice on the same result. |
| `expireCommands(state, now)` | `PlayerState` | Drops commands whose `expiresAt <= now`. | Never (always returns a state object). |

**Section sources**
- [shared/src/sim/enhancers.ts:9-83](../../../shared/src/sim/enhancers.ts#L9-L83)
- [shared/src/sim/commands.ts:14-118](../../../shared/src/sim/commands.ts#L14-L118)

## Architecture Overview
The two subsystems are independent but share state shape and constants. Commands never mutate a `PlayerState` directly except as return values derived from diffs; progress is accumulated in `mined`/`processed`/`deposited` and reconciled later by `trackProgress`. Enhancers live purely in `state.enhancers[]` and are applied indirectly through other modules reading the `slot` field.

```mermaid
sequenceDiagram
    participant Caller as "Game Loop / UI"
    participant Cmd as "commands.ts"
    participant Enh as "enhancers.ts"
    participant Conf as "config.ts"
    participant Types as "types.ts"

    Note over Callers: Command lifecycle
    Caller->>Cmd: generateCommand(state, rng, now, newId)
    Cmd->>Conf: read COMMAND_TARGET_RANGE / MIN_COMMAND_REWARD_CONTRIBUTION
    Cmd-->>Caller: Command { id, kind, target, ... }
    Caller->>Cmd: acceptCommand(state, id, now)
    Cmd-->>Caller: state' (energy -20, accepted=true)
    Caller->>Cmd: trackProgress(prev, next)
    Cmd-->>Caller: commands updated progress

    Note over Callers: Enhancer lifecycle
    Caller->>Enh: processOre(state, level, color, rng, newId)
    Enh->>Conf: PROCESS_BASE_CHANCE, PROCESS_STATION_CHANCE_PER_LEVEL
    Enh-->>Caller: { state', enhancer? }
    Caller->>Enh: mergeEnhancers(state, aId, bId)
    Enh-->>Caller: merged PlayerState or null
    Caller->>Enh: equipEnhancer(state, slot, id)
    Enh-->>Caller: state' or null
```

**Diagram sources**
- [shared/src/sim/commands.ts:14-118](../../../shared/src/sim/commands.ts#L14-L118)
- [shared/src/sim/enhancers.ts:9-83](../../../shared/src/sim/enhancers.ts#L9-L83)
- [shared/src/config.ts:1-200](../../../shared/src/config.ts#L1-L200)

## Detailed Component Analysis

### Enhancer Merging: `mergeEnhancers`
`mergeEnhancers(state, aId, bId)` implements the "combine two identical items" pattern. It enforces a strict set of preconditions before mutating the inventory:

1. **Self-combine rejection** — `aId === bId` returns `null` to avoid self-increment.
2. **Existence check** — both ids must exist in `state.enhancers`; otherwise `null`.
3. **Equal type and level** — `a.type !== b.type` or `a.level !== b.level` returns `null`.
4. **Cap check** — if `a.level >= MAX_ENHANCER_LEVEL` (5), further merging is blocked.
5. **Uniqueness constraint** — both enhancers must have `slot === null` (unowned). If either is equipped, merge is rejected.
6. **Result** — removes `a` and increments `b.level` by one, returning a new `PlayerState` with the updated `enhancers` array.

Because the function preserves the *second* enhancer's identity, the surviving item keeps its original `id` while advancing to the next level.

```mermaid
flowchart TD
    Start(["mergeEnhancers(a, b)"]) --> Self{"aId === bId?"}
    Self -->|Yes| N1["Return null"]
    Self -->|No| Find["Lookup a and b in enhancers[]"]
    Find --> Found{"Both found?"}
    Found -->|No| N2["Return null"]
    Found -->|Yes| TypeCheck{"Same type AND same level?"}
    TypeCheck -->|No| N3["Return null"]
    TypeCheck -->|Yes| LevelCap{"a.level >= MAX_ENHANCER_LEVEL?"}
    LevelCap -->|Yes| N4["Return null"]
    LevelCap -->|No| SlotsCheck{"Either has slot != null?"}
    SlotsCheck -->|Yes| N5["Return null"]
    SlotsCheck -->|No| Produce["Remove a, bump b.level"]
    Produce --> Done(["Return PlayerState{ enhancers }"])
```

**Diagram sources**
- [shared/src/sim/enhancers.ts:36-47](../../../shared/src/sim/enhancers.ts#L36-L47)

**Section sources**
- [shared/src/sim/enhancers.ts:36-47](../../../shared/src/sim/enhancers.ts#L36-L47)
- [shared/test/enhancers.test.ts:82-110](../../../shared/test/enhancers.test.ts#L82-L110)
- [shared/src/config.ts:57-63](../../../shared/src/config.ts#L57-L63)

### Equip: `equipEnhancer`
`equipEnhancer(state, slot, id)` assigns an unowned enhancer to a specific slot. The rule set is:

- **Slot range gate** — `slot < 0 || slot >= slotCount(state)` returns `null`. Slots open at drill levels listed in `SLOT_UNLOCK_DRILL = [0, 3, 5]`, which yields 1/2/3 slots respectively for drills 0, 3, 5.
- **Item existence** — the enhancer referenced by `id` must exist; otherwise `null`.
- **Same-type conflict** — an enhancer of the same `type` already occupying a *different* slot blocks the move. This prevents stacking two Might enhancers simultaneously.
- **Mutual swap** — if the target `slot` already holds a different enhancer, the occupant is unset (`slot: null`) and the incoming enhancer takes the slot. Replacing the *same* slot with the same item is effectively a no-op.

Note: the function does **not** independently verify that a given index is actually an unlock level — it delegates that gate to `slotCount(state)`, which counts how many indices satisfy `drill >= drillUnlock`. Tests confirm this mapping (drill 0 → 1 slot, drill 3 → 2, drill 5 → 3).

```mermaid
flowchart TD
    S(["equipEnhancer(slot, id)"]) --> Range{"0 <= slot < slotCount()?"}
    Range -->|No| R0["Return null"]
    Range -->|Yes| Lookup{"found(id)?"}
    Lookup -->|No| R1["Return null"]
    Lookup -->|Yes| Conflict{"any e.with slot != null<br/>and e.slot != slot<br/>and e.type == target.type?"}
    Conflict -->|Yes| R2["Return null"]
    Conflict -->|No| Map["For every enhancer:<br/>if id => set slot<br/>else if e.slot == slot => clear slot"]
    Map --> Ok(["Return PlayerState{ enhancers }"])
```

**Diagram sources**
- [shared/src/sim/enhancers.ts:49-60](../../../shared/src/sim/enhancers.ts#L49-L60)
- [shared/src/sim/enhancers.ts:9-11](../../../shared/src/sim/enhancers.ts#L9-L11)
- [shared/src/config.ts:62-62](../../../shared/src/config.ts#L62-L62)

**Section sources**
- [shared/src/sim/enhancers.ts:9-11](../../../shared/src/sim/enhancers.ts#L9-L11)
- [shared/src/sim/enhancers.ts:49-60](../../../shared/src/sim/enhancers.ts#L49-L60)
- [shared/test/enhancers.test.ts:99-134](../../../shared/test/enhancers.test.ts#L99-L134)
- [shared/src/config.ts:62-62](../../../shared/src/config.ts#L62-L62)

### Unequip: `unequipEnhancer`
`unequipEnhancer(state, id)` clears the slot on the matching enhancer and returns a new `PlayerState`. If the `id` is not present in `state.enhancers` it returns `null`, letting callers reject the action at the boundary.

**Section sources**
- [shared/src/sim/enhancers.ts:62-65](../../../shared/src/sim/enhancers.ts#L62-L65)
- [shared/test/enhancers.test.ts:113-117](../../../shared/test/enhancers.test.ts#L113-L117)

### Effect Computation: `processChance` and Derived Bonuses
`processChance(level, color, stationLevel)` computes the probability that processing a batch of ore yields an enhancer. The formula branches on ore color:

- For `rare` ore: base `PROCESS_RARE_CHANCE` plus `PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel`, clamped to `1`.
- For common ore: `PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * level + PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel`, clamped to `1`.

Derived enhancer effects read directly from `state` rather than being cached, which means re-equipping automatically applies the new configuration without any explicit recomputation step. The effect meanings are documented in `ENHANCER_DESCRIPTIONS` and defined by constants in `config.ts`:

| Enhancer Type | Stat Modified | Constant | Meaning |
| --- | --- | --- | --- |
| `might` | Tap power (ore quantity per tap) | `ENHANCER_POWER_PER_LEVEL` | +1 per level |
| `precision` | Rare-drop chance | `ENHANCER_RARE_PER_LEVEL` | +2% per level |
| `flow` | Auto-tap rate | `ENHANCER_AUTOTAP_PER_LEVEL` | +1/sec per level (consumes energy) |
| `resonance` | Next-level ore chance | `ENHANCER_RESONANCE_PER_LEVEL` | +25% of base level chance per level |

Cost scaling up to `MAX_ENHANCER_LEVEL` (5) is expressed through these per-level multipliers; there is no separate monetary cost in `mergeEnhancers` — instead the resource is the second enhancer consumed during combination, capped so that level 5 cannot be advanced further.

Tests assert descriptions embed the exact numeric values from these constants, guaranteeing that UI text cannot drift from the implemented math.

```mermaid
flowchart TD
    PStart(["processChance(level, color, station)"]) --> Branch{"color === 'rare'?"}
    Branch -->|Yes| Rare["base = PROCESS_RARE_CHANCE"]
    Branch -->|No| Common["base = PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * level"]
    Rare --> Add["base += PROCESS_STATION_CHANCE_PER_LEVEL * station"]
    Common --> Add
    Add --> Clamp["min(1, base)"]
    Clamp --> PDone(["probability in [0,1]"])
```

**Diagram sources**
- [shared/src/sim/enhancers.ts:13-20](../../../shared/src/sim/enhancers.ts#L13-L20)
- [shared/src/config.ts:57-81](../../../shared/src/config.ts#L57-L81)

**Section sources**
- [shared/src/sim/enhancers.ts:13-20](../../../shared/src/sim/enhancers.ts#L13-L20)
- [shared/src/config.ts:57-81](../../../shared/src/config.ts#L57-L81)
- [shared/test/enhancers.test.ts:22-37](../../../shared/test/enhancers.test.ts#L22-37)

### Ore Processing: `processOre`
`processOre(state, level, color, rng, newId)`:

1. Builds the stock key via `oreKey(level, color)`.
2. Requires `stock[key] >= PROCESS_BATCH` (10); otherwise returns `{ state, enhancer: null }` unchanged.
3. Spends 10 units from stock, increments `processed` and `daily.processed` by 10.
4. Rolls against `processChance(...)`; on failure returns the spent state with `enhancer: null`.
5. On success picks the enhancer type — `ENHANCER_BY_COLOR[color]`, or a random base-color mapping when the ore is rare — and creates a new `Enhancer` whose level is `PROCESS_RARE_LEVEL` (2) for rare ore or `1` for common ore, with `slot: null`.

The returned `state` is a copy reflecting the stock deduction even on failure, so callers should bind the result before retrying.

**Section sources**
- [shared/src/sim/enhancers.ts:22-34](../../../shared/src/sim/enhancers.ts#L22-34)
- [shared/test/enhancers.test.ts:39-80](../../../shared/test/enhancers.test.ts#L39-80)
- [shared/src/config.ts:156-161](../../../shared/src/config.ts#L156-161)

### Command Slots and Interval: `commandSlots`, `commandIntervalMs`
- `commandSlots(state)` reads `COMM_SLOTS[state.structures.comm]`, returning the maximum number of concurrent commands available at the current comm level.
- `commandIntervalMs(state)` converts `COMM_INTERVAL_MIN[state.structures.comm]` to milliseconds, determining how often new commands are offered.

Tests confirm comm level 3 maps to 3 slots and a 15-minute interval.

**Section sources**
- [shared/src/sim/commands.ts:22-29](../../../shared/src/sim/commands.ts#L22-29)
- [shared/src/config.ts:130-132](../../../shared/src/config.ts#L130-132)
- [shared/test/commands.test.ts:112-115](../../../shared/test/commands.test.ts#L112-115)

### Accepting Commands: `acceptCommand`
`acceptCommand(state, id, now)`:

1. Finds the command by `id`; if absent or already `accepted`, returns `null`.
2. Calls `accrueEnergy(state, now)` to settle pending energy production.
3. If the settled `energy < COMMAND_ENERGY_COST` (20), returns `null`.
4. Otherwise deducts 20 energy and marks the matched command's `accepted = true`.

Returns `PlayerState | null`.

**Section sources**
- [shared/src/sim/commands.ts:47-56](../../../shared/src/sim/commands.ts#L47-56)
- [shared/test/commands.test.ts:37-54](../../../shared/test/commands.test.ts#L37-54)

### Progress Tracking: `trackProgress`
`trackProgress(prev, next)` is a pure diff function that credits accepted commands. Its design deliberately bounds each point of gain to **one unit** even when several commands compete for it:

- Computes three pools: `process` (delta of `processed`), `deposit` (delta of `deposited`), and per-rud `mined:<key>` deltas.
- For each accepted command, resolves its pool key via the internal helper:
  - `process` kind → pool `process`
  - `deposit` kind → pool `deposit`
  - `mineRare` → pool `mined:rare`
  - `mine` with color → pool `mined:<oreKey(level, color)>`
- Caps the gain at `available` and at `target - progress`; decrements the pool accordingly so the first command in list order fills first and later ones share any remainder.
- Unaccepted commands are passed through untouched.

```mermaid
flowchart TD
    TStart(["trackProgress(prev, next)"]) --> Empty{"next.commands.length === 0?"}
    Empty -->|Yes| TRet["return next"]
    Empty -->|No| Pools["build pools: process, deposit,<br/>mined:key for each changed key"]
    Pools --> ForEach{"for each accepted command"}
    ForEach --> Key["resolve poolKey(kind, color, oreLevel)"]
    Key --> Gain["gain = min(pools[poolKey], target - progress)"]
    Gain --> Gt0{"gain > 0?"}
    Gt0 -->|No| Skip["keep command unchanged"]
    Gt0 -->|Yes| Credit["pools[poolKey] -= gain;<br/>command.progress += gain"]
    Skip --> NextC["next command"]
    Credit --> NextC
    NextC --> More{"more commands?"}
    More -->|Yes| ForEach
    More -->|No| TDone["return { ...next, commands }"]
```

**Diagram sources**
- [shared/src/sim/commands.ts:58-102](../../../shared/src/sim/commands.ts#L58-102)

**Section sources**
- [shared/src/sim/commands.ts:58-102](../../../shared/src/sim/commands.ts#L58-102)
- [shared/test/commands.test.ts:56-110](../../../shared/test/commands.test.ts#L56-110)

### Claiming Commands: `claimCommand`
`claimCommand(state, id)`:

1. Looks up the command by `id`; if absent, not accepted, or `progress < target`, returns `null`.
2. Returns a new state that:
   - Adds `rewardEnergy` to `energy` (no cap is applied — the comment explicitly notes rewards can exceed storage capacity).
   - Adds `rewardContribution` to `contribution`.
   - Removes the command from `commands`.
   - Increments `daily.commandsClaimed`.

Crucially, because the command is removed from the array in the returned state, a second call on the same result will find the id absent and return `null` — a natural idempotency guard.

```mermaid
flowchart TD
    CStart(["claimCommand(id)"]) --> Lookup{"found(id)?"}
    Lookup -->|No| CN["return null"]
    Lookup -->|Yes| Accepted{"command.accepted?"}
    Accepted -->|No| CN2["return null"]
    Accepted -->|Yes| Target{"progress >= target?"}
    Target -->|No| CN3["return null"]
    Target -->|Yes| Grant["energy += rewardEnergy<br/>contribution += rewardContribution<br/>remove command<br/>daily.commandsClaimed++"]
    Grant --> CDone(["return new PlayerState"])
```

**Diagram sources**
- [shared/src/sim/commands.ts:104-113](../../../shared/src/sim/commands.ts#L104-113)

**Section sources**
- [shared/src/sim/commands.ts:104-113](../../../shared/src/sim/commands.ts#L104-113)
- [shared/test/commands.test.ts:117-140](../../../shared/test/commands.test.ts#L117-140)

### Generating Commands: `generateCommand`
`generateCommand(state, rng, now, newId)`:

1. Picks a `kind` uniformly from `KINDS = ['mine', 'mineRare', 'process', 'deposit']`.
2. Samples `target` uniformly within `COMMAND_TARGET_RANGE[kind]` using the `between` helper.
3. Derives `topLevel` as `min(drill + 1, ORE_LEVELS.length)` and then samples `oreLevel ∈ [1, topLevel]`.
4. For `mine`, assigns a random base color; `mineRare` uses `null`.
5. Draws `rate` from `COMMAND_REWARD_CONTRIBUTION_RATE` (float band) and computes `rewardContribution = max(MIN_COMMAND_REWARD_CONTRIBUTION, floor(target * rate))`.
6. Draws `rewardEnergy` from `COMMAND_REWARD_ENERGY` range.
7. Sets `expiresAt = now + COMMAND_TTL_MS` and `accepted = false`.

Tests assert every generated target lands inside its declared range, that contribution is at least 1, and that energy is within the configured band.

**Section sources**
- [shared/src/sim/commands.ts:14-45](../../../shared/src/sim/commands.ts#L14-45)
- [shared/src/config.ts:133-143](../../../shared/src/config.ts#L133-143)
- [shared/test/commands.test.ts:18-35](../../../shared/test/commands.test.ts#L18-35)

### Expiration: `expireCommands`
`expireCommands(state, now)` filters out any command with `expiresAt <= now`. When nothing changes it returns the original reference (fast path); otherwise a shallow clone with a filtered `commands` array.

**Section sources**
- [shared/src/sim/commands.ts:115-118](../../../shared/src/sim/commands.ts#L115-118)
- [shared/test/commands.test.ts:142-147](../../../shared/test/commands.test.ts#L142-147)

## Dependency Analysis
The following diagram shows the module dependency graph relevant to these subsystems. The `config.ts` constant sheet is the single source of truth that both subsystems import.

```mermaid
graph LR
    Config["config.ts"]
    Types["types.ts"]
    RNG["rng.ts"]
    Enh["enhancers.ts"]
    Cmd["commands.ts"]
    Mining["mining.ts (imports)"]
    Base["base.ts (imports)"]

    Config --> Enh
    Config --> Cmd
    Types --> Enh
    Types --> Cmd
    RNG --> Enh
    RNG --> Cmd
    Mining --> Cmd
    Base --> Cmd
    Enh --> Mining
```

**Diagram sources**
- [shared/src/sim/enhancers.ts:1-6](../../../shared/src/sim/enhancers.ts#L1-6)
- [shared/src/sim/commands.ts:1-8](../../../shared/src/sim/commands.ts#L1-8)
- [shared/src/config.ts:1-3](../../../shared/src/config.ts#L1-3)
- [shared/src/types.ts:1-10](../../../shared/src/types.ts#L1-10)

### Coupling Observations
- `enhancers.ts` depends on `mining.ts` only for `oreKey`, keeping the enum-to-string mapping centralized.
- `commands.ts` depends on `base.ts` for `accrueEnergy` and on `mining.ts` for `oreKey` resolution in the pool key calculation.
- Neither file imports the other, so there is no circular dependency risk between the two subsystems.
- All balance-sensitive literals are imported from `config.ts`, avoiding duplication.

**Section sources**
- [shared/src/sim/enhancers.ts:1-6](../../../shared/src/sim/enhancers.ts#L1-6)
- [shared/src/sim/commands.ts:1-8](../../../shared/src/sim/commands.ts#L1-8)

## Performance Considerations
- Every mutating function returns a new object (or array) rather than modifying `state` in place. This is intentional for determinism and undoability, but means hot paths allocate small objects. Profile `equipEnhancer` and `trackProgress` when invoked per-tick since they iterate over all enhancers and commands respectively.
- `trackProgress` rebuilds the entire `commands` array on every call; keep the number of outstanding commands bounded by `commandSlots(state)`.
- `processOre` copies the stock map on every invocation even on the fast-fail branch; consider early exit on `have < PROCESS_BATCH` outside the copy scope if perf tuning requires it.
- `expireCommands` short-circuits and returns the original reference when no commands expired, avoiding unnecessary cloning.

## Troubleshooting Guide
Common pitfalls observed through the tests and function contracts:

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| `mergeEnhancers` returns `null` | Items share an `id`, differ in type/level, already maxed, or one is equipped. | Ensure ids are distinct, types and levels match, level < 5, and both are unowned (`slot === null`). |
| `equipEnhancer` returns `null` | Slot index out of range, `id` absent, or a same-type enhancer already occupies a different slot. | Check `slotCount(state)` and ensure no conflicting type is equipped elsewhere. |
| `claimCommand` returns `null` | Command not found, not accepted, or `progress < target`; or claimed twice. | Verify `accepted === true` and `progress >= target`; do not claim the same id on the returned state again. |
| Energy deducted but command not accepted | Cost not yet paid; `acceptCommand` must be called before tracking begins. | Pay with `acceptCommand(state, id, now)` first. |
| Rewards appear duplicated | Claiming twice on the same result or failing to use the returned state. | Use the returned `PlayerState`; `claimCommand` rejects the second call on the same id. |
| `processOre` never drops enhancers | `stock[key] < 10` or the chance roll failed. | Stock at least 10 units of the ore key and increase station level or ore level to raise `processChance`. |
| Drill upgrade does not reveal more slots | Drill level not advanced past `SLOT_UNLOCK_DRILL` entries. | Build drill to levels 0/3/5 to unlock 1/2/3 slots. |
| Description text out of sync with math | Text pulled from `ENHANCER_DESCRIPTIONS` but constant value changed without updating description. | Keep descriptions derived from the same constants the tests assert on. |

**Section sources**
- [shared/test/enhancers.test.ts:82-150](../../../shared/test/enhancers.test.ts#L82-150)
- [shared/test/commands.test.ts:37-158](../../../shared/test/commands.test.ts#L37-158)
- [shared/src/sim/enhancers.ts:9-83](../../../shared/src/sim/enhancers.ts#L9-83)
- [shared/src/sim/commands.ts:14-118](../../../shared/src/sim/commands.ts#L14-118)

## Conclusion
The enhancer and command subsystems follow a consistent pattern: **immutable transitions driven by explicit preconditions**, with all balance logic centralized in `config.ts`. Enhancers expose `merge`, `equip`, and `unequip` with well-defined null contracts for illegal states, while commands expose `generate`, `accept`, `trackProgress`, `claim`, and `expire` with progress credited solely through the diff semantics of `trackProgress`. Because enhancer effects are read directly from `state` and command progress is computed on-demand, re-equipping and mid-run replays remain deterministic without hidden caches. The accompanying tests serve as the definitive specification for edge cases such as slot gating at drill levels 0/3/5, same-type conflict detection, capped merging at level 5, energy-cost gating, and idempotent claiming.