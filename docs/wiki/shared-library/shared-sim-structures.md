---
title: "Veins, Processor & Radar Systems"
source: qoder-repowiki
slug: "shared-sim-structures"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Veins, Processor & Radar Systems

<cite>
**Referenced Files in This Document**
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [veins.test.ts](../../../shared/test/veins.test.ts)
- [processor.test.ts](../../../shared/test/processor.test.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Usage Examples](#usage-examples)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

This document explains the vein discovery and consumption subsystem together with the ore processor subsystem. Veins represent explorable drill spots on an asteroid; discovering veins requires radar energy, and consuming veins generates raw ore that feeds storage quotas and the automatic or manual processing pipeline. The processor then converts raw ore into enhanced items or upgrades ore to the next level, depending on whether auto mode or smelt mode is selected.

The documentation focuses on:

- Starting vein generation through `startingVeins`.
- Radar discovery through `scanVein`.
- Single-spot consumption through `consumeVein` and first-spot consumption through `consumeAnyVein`.
- Integration of scan results with the radar HUD and auto-tap targets.
- Automatic vein scanning and scan toggling.
- Ore selection, batch validation, stock crediting, and processed counters.
- Immediate smelting versus scheduled auto conversion.
- Return values and failure behavior.
- Common implementation mistakes.

These behaviors are implemented as pure, state-updating functions inside the shared simulation layer, which lets the server replay operations deterministically and the client test them without a running process.

## Project Structure

The vein and processor systems live under the shared simulation layer and are consumed by tests, the client radar HUD, and higher-level command handlers. The relationship between the files involved in this domain is shown below.

```mermaid
graph TB
    Types["Types"]
    Config["Shared Configuration"]
    Mining["Mining Helpers<br/>oreKey"]
    Daily["Daily Yield Scale"]
    Veins["Vein Scanner<br/>and Consumer"]
    Enhancers["Enhancer Producer<br/>processOre"]
    Processor["Processor Scheduler<br/>and Smelter"]
    Timers["Build Timer Helpers"]
    Hud["Client Radar HUD"]

    Types --> Veins
    Types --> Processor
    Types --> Enhancers
    Config --> Veins
    Config --> Processor
    Config --> Enhancers
    Mining --> Veins
    Mining --> Enhancers
    Daily --> Veins
    Timers --> Processor
    Veins --> Hud
    Processor --> Enhancers
```

**Diagram sources**
- [veins.ts:1-13](../../../shared/src/sim/veins.ts#L1-L13)
- [processor.ts:1-9](../../../shared/src/sim/processor.ts#L1-L9)
- [enhancers.ts:1-12](../../../shared/src/sim/enhancers.ts#L1-L12)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

**Section sources**
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [types.ts:60-134](../../../shared/src/types.ts#L60-L134)

## Core Components

| Component | Responsibility | Primary Functions | Key State Fields |
|---|---|---|---|
| Vein model | Describes one discovered asteroid spot and its remaining taps | `Vein`, `startingVeins` | `spot`, `tapsLeft`, `maxTaps`, `big?`, `color?` |
| Radar scanner | Checks availability, spends energy, chooses free spot, rolls big veins and colors | `radarBlock`, `radarScanCost`, `radarEnergyCost`, `freeVeinSpots`, `scanVein`, `veinAt` | `energy`, `veins[]`, `megaVein.spot` |
| Vein consumer | Decrements `tapsLeft` and removes exhausted veins | `consumeVein`, `consumeAnyVein`, `veinTapsLeft` | `veins[]` |
| Auto scanner | Repeatedly scans while radar permits and applies daily scaling | `autoScanVeins`, `setAutoScan` | `autoScan`, `radar` |
| Radar upgrade path | Chooses ore cost and increments radar level | `radarUpgradeCost`, `upgradeRadar` | `radar`, `stock` |
| Ore scheduler | Chooses target level/color for periodic conversion and advances the anchor timer | `autoProcessIntervalMs`, `runAutoProcess`, `setAutoProcess` | `autoProcess`, `autoProcessAt`, `stock`, `processed` |
| Manual smelter | Immediately upgrades ore one level without quota credit | `branchOf`, `startBranchUpgrade`, `canSmelt`, `smelt` | `stock`, `processor.smelt` |
| Enhanced producer | Consumes ore batches and may create enhancers | `processChance`, `processOre`, `slotCount` | `stock`, `processed`, `enhancers` |

**Section sources**
- [types.ts:60-134](../../../shared/src/types.ts#L60-L134)
- [veins.ts:15-161](../../../shared/src/sim/veins.ts#L15-L161)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [enhancers.ts:15-43](../../../shared/src/sim/enhancers.ts#L15-L43)

## Architecture Overview

The vein and processor dataflow begins with discovery, continues through tapping, and ends at ore scheduling or smelting.

```mermaid
sequenceDiagram
    participant Client as "Client or Command Handler"
    participant Veins as "Veins Module"
    participant Mining as "Mining Helpers"
    participant Enhancers as "Enhancer Module"
    participant Processor as "Processor Module"
    participant Timers as "Timer Helpers"

    Client->>Veins: startingVeins(seed)
    Veins-->>Client: initial veins[]
    Client->>Veins: scanVein(state, rng, yieldMul)
    Veins->>Veins: radarBlock()
    Veins-->>Client: PlayerState with new vein or null
    Client->>Veins: consumeVein(state, spot) or consumeAnyVein(state)
    Veins-->>Client: Updated state or null
    Client->>Mining: rollTap(result)
    Client->>Enhancers: apply mined ore to stock
    Client->>Processor: runAutoProcess(now, rng, newId)
    Processor->>Enhancers: processOre(level, color, rng, newId)
    Enhancers-->>Processor: { state, enhancer }
    Client->>Processor: smelt(level, color, times)
    Processor->>Timers: startBuild(branch, now) for branch upgrades
    Processor-->>Client: Next ore level without quota credit
```

**Diagram sources**
- [veins.ts:20-161](../../../shared/src/sim/veins.ts#L20-L161)
- [processor.ts:10-81](../../../shared/src/sim/processor.ts#L10-L81)
- [enhancers.ts:24-43](../../../shared/src/sim/enhancers.ts#L24-L43)

## Detailed Component Analysis

### Vein Model and Starting Veins

A vein represents a single asteroid position. It carries:

- `spot`: zero-based position index chosen from generated asteroid node positions.
- `tapsLeft`: remaining taps available for that spot.
- `maxTaps`: original tap value, used for presentation and optional UI comparisons.
- Optional `big`: marks a high-tap vein discovered with a low probability.
- Optional `color`: a base color that forces ore output color and maximum drill level during tapping.

`startingVeins` exists so a player can begin mining before obtaining radar energy. It maps each starting asteroid node returned by `asteroidStartingNodes` into a vein object with equal `tapsLeft` and `maxTaps` taken from `STARTING_VEIN_TAPS`. Neither `big` nor `color` is applied at start.

**Section sources**
- [veins.ts:15-17](../../../shared/src/sim/veins.ts#L15-L17)
- [types.ts:84-95](../../../shared/src/types.ts#L84-L95)

### Radar Discovery Through `scanVein`

`scanVein` is the primary discovery function. Its parameters are the current `PlayerState`, a deterministic `Rng`, and an optional `yieldMul` defaulting to 1. It performs the following steps:

1. Calls `radarBlock`; returns `null` immediately if any constraint fails.
2. Computes `freeVeinSpots`, excluding occupied veins and the megavein spot.
3. Selects one spot by clamping `Math.floor(rng.next() * spots.length)` to the largest valid index.
4. Determines `big` by comparing `rng.next()` against `BIG_VEIN_CHANCE * yieldMul`.
5. Determines `color` only when `big` is false, choosing a random entry from `BASE_COLORS` with probability scaled by `COLORED_VEIN_CHANCE * yieldMul`.
6. Computes tap span using `BIG_VEIN_TAPS_MIN..BIG_VEIN_TAPS_MAX` for big veins and `VEIN_TAPS_MIN..VEIN_TAPS_MAX` otherwise, then clamps within that range.
7. Returns a new `PlayerState` with `energy` reduced by `radarEnergyCost(state)` and a copied `veins` array with the new object appended.

The returned shape is always either `null` or a fresh `PlayerState`. Callers must not assume the old `state.veins` reference still points to the updated collection.

```mermaid
flowchart TD
    Start["scanVein(state, rng, yieldMul = 1)"] --> BlockCheck{"radarBlock() allows scan?"}
    BlockCheck -->|No| ReturnNull["Return null"]
    BlockCheck -->|Yes| FreeSpots["freeVeinSpots(state)"]
    FreeSpots --> PickSpot["Choose random available spot"]
    PickSpot --> RollBig{"rng.next() < BIG_VEIN_CHANCE × yieldMul?"}
    RollBig -->|Yes| BigTaps["Use BIG_VEIN_TAPS_MIN..BIG_VEIN_TAPS_MAX"]
    RollBig -->|No| RollColor{"rng.next() < COLORED_VEIN_CHANCE × yieldMul?"}
    RollColor -->|Yes| ColorChoice["Pick BASE_COLORS[index]"]
    RollColor -->|No| NormalTaps["Use VEIN_TAPS_MIN..VEIN_TAPS_MAX"]
    ColorChoice --> ComputeSpan["Compute tap span from big or normal range"]
    BigTaps --> ComputeSpan
    NormalTaps --> ComputeSpan
    ComputeSpan --> Deduct["Deduct radarEnergyCost(state)"]
    Deduct --> Append["Append vein to copy of veins[]"]
    Append --> ReturnNew["Return new PlayerState"]
```

**Diagram sources**
- [veins.ts:62-94](../../../shared/src/sim/veins.ts#L62-L94)

#### Radar Blocking, Cost, and Spot Availability

`radarBlock` returns a specific reason for denial instead of a boolean, which makes caller-side messaging deterministic:

| Blocked condition | Returned reason | Typical meaning |
|---|---|---|
| `state.veins.length >= MAX_VEINS` | `'limit'` | All allowed vein slots are filled. Drain veins before requesting more radar scans. |
| `state.energy < radarEnergyCost(state)` | `'energy'` | Insufficient energy for the current radar level. |
| `freeVeinSpots(state).length === 0` | `'spots'` | No free asteroid node remains after excluding occupied veins and megavein. |

`radarBlock` intentionally checks the vein limit before energy, because waiting for energy cannot resolve a full-slot situation. `radarScanCost` indexes `RADAR_SCAN_COST` with the radar level clamped to `[1, RADAR_SCAN_COST.length]`, and `radarEnergyCost` derives the per-player amount from `state.radar ?? 1`.

`freeVeinSpots` builds a set of occupied spots from `veins`, adds `megaVein.spot` when present, computes the total node count from `asteroidNodeCount(asteroidSeed(state.id))`, and filters every index in `0..count - 1` against that set.

`veinAt(state, spot)` returns the first vein whose `spot` matches or `null` when none exists. Consumers relying on strict absence should compare against `null` rather than testing array emptiness.

**Section sources**
- [veins.ts:44-77](../../../shared/src/sim/veins.ts#L44-L77)

#### Vein Consumption: `consumeVein` and `consumeAnyVein`

`consumeVein(state, spot)` performs a single tap:

1. Resolves the vein through `veinAt(state, spot)`.
2. Returns `null` immediately when no vein occupies the requested spot.
3. Computes `tapsLeft = vein.tapsLeft - 1`.
4. If `tapsLeft > 0`, maps `state.veins` and updates only the matching vein.
5. Otherwise filters out the spent vein.
6. Returns a new `PlayerState` containing the replaced `veins` array.

The important behavioral detail is that exhaustion removes the vein entry entirely. Therefore `veins.length` decreases once the final tap occurs. Callers that cached the previous array length will observe a stale value unless they read `next.veins.length` from the returned state.

`consumeAnyVein(state)` supports legacy clients and automatic tapping by operating on the first vein element:

1. Reads `state.veins[0]`.
2. Returns `null` when the array is empty.
3. Delegates to `consumeVein(state, vein.spot)`.
4. Returns `{ state: updatedState, spot: vein.spot, vein }` on success, preserving the consumed vein's identity and color for the caller.

Because it forwards to `consumeVein`, `consumeAnyVein` inherits the same removal-on-exhaustion behavior.

#### How Consumption Affects Auto-Tap Targets

Automatic tapping does not store a permanent vein ID. It repeatedly consumes the current `veins[0]`. When that vein is exhausted, filtering removes it, so subsequent taps fall naturally onto the second vein. This makes `veins` behave like an ordered queue rather than a fixed table, and callers should never treat an older `veins` snapshot as stable ownership of the currently tapped spot.

If `autoTap` is enabled but `veins` is empty or storage capacity prevents further production, the consuming layer shows auto-tap as idle while the toggle remains true. The consumer must validate both the toggle and the presence of usable veins before assuming work will proceed.

```mermaid
flowchart TD
    Enter["consumeVein(state, spot)"] --> Find["veinAt(state, spot)"]
    Find --> Found{"Vein found?"}
    Found -->|No| ReturnNull["Return null"]
    Found -->|Yes| Decrement["tapsLeft = tapsLeft - 1"]
    Decrement --> StillTapping{"tapsLeft > 0?"}
    StillTapping -->|Yes| MapVins["Map state.veins<br/>update only matching vein"]
    StillTapping -->|No| FilterVins["Filter state.veins by spot"]
    MapVins --> ReturnUpdated["Return { ...state, veins }"]
    FilterVins --> ReturnUpdated
    ReturnUpdated --> End(["Callers see fewer or unchanged veins"])
```

**Diagram sources**
- [veins.ts:96-121](../../../shared/src/sim/veins.ts#L96-L121)

**Section sources**
- [veins.ts:20-23](../../../shared/src/sim/veins.ts#L20-L23)
- [veins.ts:96-121](../../../shared/src/sim/veins.ts#L96-L121)

### Radar Integration and Scan Feedback

The radar block reason controls whether the radar button is disabled and what explanatory message appears. When `scanVein` returns a non-null state, the consumer reads the last element of the response `veins` array and displays it as the radar result. Because discovery appends a vein and never returns the created object separately, consumers should use the trailing index rather than assuming a previously stored position remains valid after additional discovery or automation.

### Automatic Vein Scanning and Toggling

`autoScanVeins(state, rng)` applies daily scaling and keeps scanning until radar blocks again:

1. Returns the original `state` immediately when `autoScan` is false.
2. Exits early when `state.radar ?? 1` is below `RADAR_AUTO_SCAN_LEVEL`.
3. Computes `yieldMul = dailyYield(state)`.
4. Loops while `radarBlock(next) === null`, calling `scanVein(next, rng, yieldMul)` and advancing `next` for each successful scan.
5. Stops on the first null and returns the accumulated `next` state.

Because `autoScanVeins` assigns a local `next` instead of mutating `state`, repeated invocations are safe and deterministic. It does not return `null`, unlike most other discovery or consumption functions.

`setAutoScan(state, on)` enforces the radar minimum and returns `null` below `RADAR_AUTO_SCAN_LEVEL`. On success it returns a shallow-copied `PlayerState` with `autoScan` updated. It never mutates the caller's `state` directly.

#### `radarUpgradeCost` and `upgradeRadar`

`radarUpgradeCost` returns `null` when `state.radar ?? 1 >= RADAR_MAX_LEVEL`, otherwise it clones `RADAR_UPGRADE`. `upgradeRadar` uses `oreKey` for the stock lookup, validates stock, subtracts the ore cost, and increments `radar`. Both functions participate in the same radar progression boundary enforced by `RADAR_AUTO_SCAN_LEVEL`.

**Section sources**
- [veins.ts:123-161](../../../shared/src/sim/veins.ts#L123-L161)

### Ore Scheduler API

The scheduler determines when and how much ore becomes eligible for conversion. It has two distinct paths:

| Mode | Function | Purpose | Inventory Effect | Quota Effect |
|---|---|---|---|---|
| Scheduled conversion | `runAutoProcess`, guided by `setAutoProcess` | Periodically consumes ore batches and may produce enhancers | Deducts batch from `stock` | Increments `processed` and `daily.processed` |
| Immediate refinement | `smelt`, guarded by `canSmelt` | Upgrades ore into the next level without quota credit | Subtracts source ore, credits target ore | Does not change `mined`, `processed`, or `daily.processed` |

#### `setAutoProcess`

`setAutoProcess(state, choice)` is intentionally fail-safe: it accepts `null` or an `{ level, color }` or `{ mode: 'auto' }` choice and returns a shallow-copied `PlayerState` with `autoProcess` assigned. It never returns `null`. Assigning `null` disables automatic batch processing, which causes `runAutoProcess` to exit immediately.

#### `pickAuto` and `runAutoProcess`

`pickAuto` iterates over every combination of `ORE_LEVELS` and `ALL_COLORS`, sums `stock[`${level}:${color}`] ?? 0`, tracks the best level/color pair by highest amount, and requires at least `PROCESS_BATCH`. It returns `null` when nothing meets the threshold, which signals `runAutoProcess` to stop attempting conversions.

`runAutoProcess(state, now, rng, newId)` implements offline catch-up and batch loops:

1. Returns the original `state` when `state.autoProcess` is falsy.
2. Measures `rawElapsed = Math.max(0, now - state.autoProcessAt)`.
3. Caps elapsed time at `AUTO_PROCESS_CATCHUP_MS` to prevent unbounded offline work.
4. Computes `interval = autoProcessIntervalMs(state)`, which multiplies `AUTO_PROCESS_INTERVAL_MIN[state.processor.auto]` by 60,000 ms.
5. Calculates whole intervals due via `floor(elapsed / interval)` and returns `state` when none remain.
6. Iterates while attempts remain, reading `next.autoProcess` on each iteration.
7. If the saved choice has a `mode` property, calls `pickAuto`; otherwise uses the explicit `{ level, color }`.
8. Stops when the choice disappears or no level/color has sufficient stock.
9. Calls `processOre(next, pick.level, pick.color, rng, newId)` and assigns `next = result.state`.
10. Decrements `left`.
11. Preserves remainder clock only when every scheduled attempt completed and the call did not hit the offline ceiling, storing `now - (elapsed % interval)`.

The return value is always a new `PlayerState`, even when zero conversions happen.

**Section sources**
- [processor.ts:18-74](../../../shared/src/sim/processor.ts#L18-L74)
- [config.ts:1-100](../../../shared/src/config.ts#L1-L100)

### Process Ore Detail

`processOre(state, level, color, rng, newId)` is defined in `enhancers.ts` and called by the processor loop. Its signature differs from the request description: it takes the RNG and an id generator explicitly and returns `{ state, enhancer }` rather than just `PlayerState`. Its behavior is:

1. Builds the key with `oreKey(level, color)`.
2. Reads `have = state.stock[key] ?? 0`.
3. Returns `{ state, enhancer: null }` without mutation when `have < PROCESS_BATCH`. This means insufficient stock is a legitimate non-error case, and callers must break rather than throw.
4. Spends exactly `PROCESS_BATCH` stock, creating an intermediate `spent` state with `processed` and `daily.processed` advanced by `PROCESS_BATCH`.
5. Compares `rng.next()` against `processChance(level, color, state.processor.auto)` and returns `{ state: spent, enhancer: null }` on a miss.
6. Determines enhancer type through `ENHANCER_BY_COLOR`, selecting a random base color when the input color is `rare`.
7. Creates an enhancer object with a unique `id`, type, starting level, and empty slot, then appends it to `spent.enhancers`.

Crediting happens before the chance check, so failed conversions keep the deducted stock but do not create an enhancer. Successful conversion therefore increases `processed`, `daily.processed`, stock for the source ore by a negative amount equal to the batch, and potentially `enhancers`.

```mermaid
flowchart TD
    Start["processOre(state, level, color, rng, newId)"] --> Key["key = oreKey(level, color)"]
    Key --> CheckStock{"stock[key] >= PROCESS_BATCH?"}
    CheckStock -->|No| ReturnNone["Return { state, enhancer: null }"]
    CheckStock -->|Yes| Spend["Create spent with stock minus batch,<br/>processed + batch,<br/>daily.processed + batch"]
    Spend --> Chance{"rng.next() < processChance(..., processor.auto)?"}
    Chance -->|No| ReturnSpent["Return { state: spent, enhancer: null }"]
    Chance -->|Yes| ChooseType["Select ENHANCER_BY[color]<br/>or random base color for rare"]
    ChooseType --> Create["Create enhancer with newId(), level, slot: null"]
    Create --> ReturnEnhancer["Return { state: spent with enhancers, enhancer }"]
```

**Diagram sources**
- [enhancers.ts:24-43](../../../shared/src/sim/enhancers.ts#L24-L43)

**Section sources**
- [enhancers.ts:15-43](../../../shared/src/sim/enhancers.ts#L15-L43)

### Smelt Branch

`canSmelt(state, level, color, times = 1)` validates eligibility without mutating state:

- Rejects non-integer or less-than-1 `times`.
- Rejects levels below 1 or above 4, or above `state.processor.smelt`.
- Requires `stock[level:${color}] ?? 0 >= times * SMELT_RATE`.

`smelt(state, level, color, times = 1)` delegates to `canSmelt` and returns `null` on any failure. On success it:

- Treats `` `${level}:${color}` `` as the source key.
- Treats `` `${level + 1}:${color}` `` as the target key.
- Returns a new state with the source decremented by `times * SMELT_RATE` and the target credited by `times`.

The difference from `processOre` is structural rather than incidental: smelt performs a direct quantity exchange across ore levels with the same color, while `processOre` drains a batch, advances quota metrics, and probabilistically creates an enhancer. Smelt is best understood as a refinement operation.

```mermaid
flowchart TD
    Call["smelt(state, level, color, times = 1)"] --> ValidateInteger{"Number.isInteger(times)<br/>&amp;&amp; times ≥ 1?"}
    ValidateInteger -->|No| Fail["Return null"]
    ValidateInteger -->|Yes| LevelValid{"1 ≤ level ≤ 4<br/>&amp;&amp; level ≤ processor.smelt?"}
    LevelValid -->|No| Fail
    LevelValid -->|Yes| StockEnough{"stock[`level : color`] ≥ times × SMELT_RATE?"}
    StockEnough -->|No| Fail
    StockEnough --> Credit["Subtract source ore,<br/>credit level+1 color"]
    Credit --> ReturnNew["Return new state"]
    Fail --> End(["No state mutation"])
```

**Diagram sources**
- [processor.ts:76-81](../../../shared/src/sim/processor.ts#L76-L81)

### Toggle Storage Location and Upgrade Branch Hooks

The following toggles are stored in structured fields rather than global flags:

| Toggle | Stored Field | Type | Constraint |
|---|---|---|---|
| Auto-processing choice | `state.autoProcess` | `{ level, color }` \| `{ mode: 'auto' }` \| `null` | `null` disables automatic processing |
| Auto-processing anchor | `state.autoProcessAt` | Timestamp | Advanced by `runAutoProcess` remainder logic |
| Auto-scan toggle | `state.autoScan` | Boolean | Only writable when radar level reaches `RADAR_AUTO_SCAN_LEVEL` |
| Processor auto branch level | `state.processor.auto` | Number | Drives `autoProcessIntervalMs` and `processChance` station bonus |
| Processor smelt branch level | `state.processor.smelt` | Number | Maximum source ore level accepted by `smelt` |

`branchOf(branch)` maps `'auto'` to `'processor-auto'` and anything else to `'processor-smelt'`. `startBranchUpgrade(state, branch, now)` wraps that mapping in `startBuild(state, label, now)` to schedule a structure-style build for either processor branch.

**Section sources**
- [processor.ts:10-16](../../../shared/src/sim/processor.ts#L10-L16)
- [types.ts:1-7](../../../shared/src/types.ts#L1-L7)

### Usage Examples

The following example outlines expected usage without embedding implementation code.

**Start with initial veins:**

```text
const initialState = { /* PlayerState shape */ };
initialState.veins = startingVeins(playerSeed);
```

`startingVeins` expects only the player seed and returns a fresh `Vein[]`. Existing `state.veins` must be replaced; the function does not read the caller's `state`.

**Discover a vein:**

```text
const scanned = scanVein(state, rng, yieldMul);
if (!scanned) {
  // radarBlocked reason came from radarBlock(state)
  reportRadarUnavailable(state);
} else {
  const lastVein = scanned.veins[scanned.veins.length - 1];
  displayRadarToast(lastVein);
  state = scanned;
}
```

`scanVein` takes `(state, rng, yieldMul)` and returns `PlayerState | null`. Use the returned state as the next input; the function reduces `energy` and appends a vein to a copied array.

**Consume a known vein:**

```text
const consumed = consumeVein(state, spot);
if (!consumed) {
  // spot had no vein or was already emptied
} else {
  state = consumed;
  // consumeAnyVein returns { state, spot, vein } instead
}
```

`consumeVein` returns `null` when no vein occupies the spot. When `tapsLeft` reaches zero, the vein is filtered from `state.veins`, so the returned array is shorter than the input array.

For legacy or automatic flows:

```text
const result = consumeAnyVein(state);
if (!result) {
  // veins was empty; nothing was tapped
} else {
  state = result.state;
  console.log('Tapped vein', result.vein.color);
}
```

**Run scheduled ore processing:**

```text
let nextState = setAutoProcess(state, { level: 2, color: 'blue' });
// or setAutoProcess(state, { mode: 'auto' })
nextState = runAutoProcess(nextState, now, rng, newId);
if (nextState !== state) {
  state = nextState;
  // check state.processed and state.enhancers for changes
}
```

`setAutoProcess` never returns `null`; passing `null` simply disables the scheduler. `runAutoProcess` always returns a new `PlayerState`, even when no conversions happened, so callers should compare objects and avoid expecting `null` as an error indicator.

**Perform manual smelting:**

```text
const smelted = smelt(state, 1, 'red', 1);
if (!smelted) {
  // failed timing: wrong times, invalid level, closed branch, or insufficient stock
} else {
  state = smelted;
}
```

Remember that smelting does not modify `mined`, `processed`, or `daily.processed`. Validate through `canSmelt` before reporting an actionable error to players.

**Return value summary:**

| Call | Success shape | Failure shape |
|---|---|---|
| `startingVeins` | `Vein[]` | Never fails |
| `scanVein` | New `PlayerState` with one appended vein | `null` when blocked by radar |
| `consumeVein` | New `PlayerState` with decremented or removed vein | `null` when spot has no vein |
| `consumeAnyVein` | `{ state, spot, vein }`, or `null` | `null` when `veins` is empty |
| `setAutoProcess` | New shallow-copied `PlayerState` | Never fails; pass `null` to disable |
| `setAutoScan` | New `PlayerState` or `null` | `null` below `RADAR_AUTO_SCAN_LEVEL` |
| `autoScanVeins` | Always a `PlayerState` | Never `null`; may return unchanged state |
| `runAutoProcess` | Always a new `PlayerState` | Never `null`; may perform zero conversions |
| `processOre` | `{ state, enhancer }` where enhancer may be `null` | Not applicable; insufficient stock yields `state` unchanged |
| `smelt` | New `PlayerState` with refined ore | `null` when `canSmelt` rejects inputs |
| `veinAt` | `Vein` or `null` | `null` when the spot is absent |
| `veinTapsLeft` | Number | Never fails |

**Section sources**
- [veins.ts:20-161](../../../shared/src/sim/veins.ts#L20-L161)
- [processor.ts:18-81](../../../shared/src/sim/processor.ts#L18-L81)
- [enhancers.ts:24-43](../../../shared/src/sim/enhancers.ts#L24-L43)

## Dependency Analysis

```mermaid
graph LR
    Types["shared/src/types.ts"]
    Config["shared/src/config.ts"]
    Veins["shared/src/sim/veins.ts"]
    Mining["shared/src/sim/mining.ts"]
    Daily["shared/src/sim/daily.ts"]
    Enhancers["shared/src/sim/enhancers.ts"]
    Processor["shared/src/sim/processor.ts"]
    Timers["shared/src/sim/timers.ts"]

    Types --> Veins
    Types --> Processor
    Types --> Enhancers
    Config --> Veins
    Config --> Processor
    Config --> Enhancers
    Mining --> Veins
    Mining --> Enhancers
    Daily --> Veins
    Timers --> Processor
```

**Diagram sources**
- [veins.ts:1-13](../../../shared/src/sim/veins.ts#L1-L13)
- [processor.ts:1-9](../../../shared/src/sim/processor.ts#L1-L9)
- [enhancers.ts:1-12](../../../shared/src/sim/enhancers.ts#L1-L12)

The module graph shows controlled coupling:

- `veins.ts` imports configuration constants, asteroid topology helpers, RNG types, player and vein types, `dailyYield`, and `oreKey`.
- `processor.ts` imports processor configuration, RNG and processor types, `processOre` from `enhancers`, and `startBuild` from `timers`.
- `enhancers.ts` provides `processChance` and `processOre` and depends on `oreKey` and `SLOT_UNLOCK_DRILL` from configuration.
- Tests and the client layer depend on these public APIs directly rather than on internal naming assumptions.

There are no direct circular imports between the analyzed modules; `veins.ts` and `enhancers.ts` share `oreKey` through the mining helper instead of importing each other. The processor imports `processOre` from `enhancers` and depends on timers only for branch build scheduling.

**Section sources**
- [veins.ts:1-13](../../../shared/src/sim/veins.ts#L1-L13)
- [processor.ts:1-9](../../../shared/src/sim/processor.ts#L1-L9)
- [enhancers.ts:1-12](../../../shared/src/sim/enhancers.ts#L1-L12)

## Performance Considerations

Both subsystems avoid in-place mutation of complex objects where possible:

- `scanVein` creates a new `veins` array with the appended vein.
- `consumeVein` maps or filters `state.veins` rather than mutating references.
- `autoScanVeins` accumulates state through a local `next` loop instead of writing `state`.
- `runAutoProcess` accumulates state through sequential copies capped by `AUTO_PROCESS_CATCHUP_MS`.
- `smelt` spreads existing stock into a new stock record.

Potential performance notes include:

- Filtering the entire `veins` array per tap introduces linear work relative to the number of undiscovered spots. The bounded size of `MAX_VEINS` keeps this acceptable, but applications should not replace the array with unbounded tracking lists.
- `autoScanVeins` loops until radar blocks. Repeated invocations accumulate safely because each call starts from its own local `next`, but callers should guard high-frequency polling.
- `runAutoProcess` caps offline progress to `AUTO_PROCESS_CATCHUP_MS`, preventing unbounded iteration after long absences. Its inner loop breaks once ore runs out, so expensive enhancer creation is limited to affordable batches.
- `processOre` computes chances with simple arithmetic and avoids heavy allocation except when an enhancer is produced.
- `autoProcessIntervalMs` scales purely off `state.processor.auto`, so no allocation occurs during interval checks.

Optimization opportunities should prioritize keeping `veins` small, avoiding redundant radar queries, and re-rendering the radar HUD only after the final state of a multi-step command sequence.

## Troubleshooting Guide

### Ore Appears Counted Twice Because State Was Mutated In Place

If an application passes the same mutable `state` object to several functions and then merges their results, later writes can overwrite earlier mutations or leave partially applied state behind. Always use the returned `PlayerState` as the next input:

```text
let next = state;
next = scanVein(next, rng, yieldMul);
next = consumeVein(next, spot);
next = runAutoProcess(next, now, rng, newId);
```

Do not read `state.veins`, `state.stock`, `state.processed`, or `state.enhancers` after mutation and expect those values to reflect the latest function return value. Prefer the returned object's own fields.

**Section sources**
- [veins.ts:88-121](../../../shared/src/sim/veins.ts#L88-L121)
- [processor.ts:44-74](../../../shared/src/sim/processor.ts#L44-L74)
- [enhancers.ts:24-43](../../../shared/src/sim/enhancers.ts#L24-L43)

### Auto Processing Produces Nothing Because the Enabled Flag Was Not Saved

`setAutoProcess` stores the choice under `state.autoProcess`. If the caller omits it or passes `null`, `runAutoProcess` exits immediately without processing. Similarly, the scheduler re-reads `next.autoProcess` on every iteration and stops when the choice disappears mid-loop. Verify the saved choice before calculating the timer offset and keep `{ level, color }` or `{ mode: 'auto' }` consistent between user selection and persisted state.

`runAutoProcess` preserves the remainder clock only when all scheduled attempts completed and the call did not exceed `AUTO_PROCESS_CATCHUP_MS`. If partial work completed but some attempts remain unfinished, the anchor resets toward the current moment so no stale offset survives past the offline ceiling.

For radar-dependent behavior, verify that radar level meets `RADAR_AUTO_SCAN_LEVEL` before allowing `setAutoScan(true)`. Below that level, `setAutoScan` returns `null` and the caller must preserve the previous setting or show an upgrade hint.

**Section sources**
- [veins.ts:132-161](../../../shared/src/sim/veins.ts#L132-L161)
- [processor.ts:21-74](../../../shared/src/sim/processor.ts#L21-L74)

### Consuming a Vein With an Out-of-Range Spot Returns Null

`consumeVein` looks up veins by exact `spot` value through `veinAt`, which performs a linear find. Passing a stale index, an unrelated index, or an index belonging to another player returns `null`. Clients should treat `null` as "nothing happened" instead of throwing or retrying blindly.

When using `consumeAnyVein`, an empty `veins` array also yields `null`, indicating that tapping is temporarily impossible rather than that an unexpected error occurred. Exhaustion removes the entry entirely, so callers observing `veins.length` must read the value from the returned state rather than from a stale reference.

**Section sources**
- [veins.ts:20-23](../../../shared/src/sim/veins.ts#L20-L23)
- [veins.ts:96-121](../../../shared/src/sim/veins.ts#L96-L121)

### Unexpected Null From `scanVein`, `consumeVein`, or `smelt`

`scanVein` returns `null` whenever `radarBlock` reports `'limit'`, `'energy'`, or `'spots'`. Report the concrete reason to the caller so the UI can suggest draining veins, resting for energy, or waiting for extra asteroid nodes.

`consumeVein` returns `null` when no vein occupies the given spot. This is the documented exhaustion-and-absence signal, not an exceptional condition.

`smelt` can fail for multiple reasons: non-integer or negative `times`, ore level outside 1–4, ore level closed by `state.processor.smelt`, or insufficient stock. `processOre` does not throw and returns `{ state, enhancer: null }` when the batch threshold is not met, so `runAutoProcess` treats missing stock as a termination condition rather than an error. Check `canSmelt` first when reporting actionable errors to players.

**Section sources**
- [veins.ts:44-77](../../../shared/src/sim/veins.ts#L44-L77)
- [veins.ts:96-121](../../../shared/src/sim/veins.ts#L96-L121)
- [processor.ts:76-81](../../../shared/src/sim/processor.ts#L76-L81)
- [enhancers.ts:24-43](../../../shared/src/sim/enhancers.ts#L24-L43)

## Conclusion

Vein discovery and ore processing are separated by responsibility and explicit return contracts. Veins handle discovery, radar gating, tap lifecycle, and queue-style consumption. The processor handles ore scheduling, batch validation, stat crediting, and manual refinement. Keeping these concerns apart allows radar failures to surface cleanly as `null` returns while ore scheduling remains resilient through deterministic interval calculation, remainder-clock handling, and a caged offline ceiling.

Correct usage depends on three practices:

- Treat every mutating function as returning a new state, except `startingVeins` and `autoScanVeins`, which return only their domain-specific result.
- Propagate the returned state forward instead of reading stale fields on the original object.
- Distinguish ore processing, which credits `processed` and `daily.processed` and may create enhancers, from smelting, which only exchanges source ore for a rarer ore at the next level without touching quota counters.

Following these rules prevents double counting, preserves auto mode settings, and keeps vein and ore state consistent across radar scanning, tapping, automatic vein consumption, scheduled conversion, and manual smelting flows.