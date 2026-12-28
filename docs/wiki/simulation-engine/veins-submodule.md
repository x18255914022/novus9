---
title: "Veins: Radar, Spots & Tapping"
source: qoder-repowiki
slug: "veins-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Veins: Radar, Spots & Tapping

<cite>
**Referenced Files in This Document**
- [veins.ts](../../../shared/src/sim/veins.ts)
- [asteroid.ts](../../../shared/src/asteroid/shape.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [actions.ts](../../../apps/server/src/actions.ts)
- [veins.test.ts](../../../shared/test/veins.test.ts)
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

Veins are the player's mineable resources on an asteroid. The shared module `shared/src/sim/veins.ts` controls the entire vein lifecycle: starting veins, radar scans, spot selection, big and colored veins, tap consumption, auto-scan loops, and radar upgrades.

The vein map is derived from each player's deterministic asteroid shape instead of a fixed grid. Each `Vein.spot` value is therefore **an index into the per-player node array produced by `asteroidShape(asteroidSeed(state.id))`**, not an index into a shared `VEIN_SPOTS` constant. `freeVeinSpots` enumerates `0 .. nodeCount - 1` for that seed and excludes already-owned spots plus the mega-vein spot, so the same integer range is guaranteed legal across every player while remaining independent between clients and server.

This design preserves legacy client behavior: old clients stored small integers as vein indices (for example `0..6`) and expected them to remain meaningful after regeneration. Because both sides compute nodes from `asteroidSeed`, those indices still address real asteroid locations without any migration code.

The feature is deliberately deterministic at decision boundaries:
- Radar decisions read the current `PlayerState`.
- Random placement and rare-roll helpers receive an external `Rng` instance.
- Daily stages pass `yieldMul` so big and colored vein probabilities scale alongside ore rarity.
- Spot availability excludes both existing veins and the mega-vein tile, so radars never place normal veins under a mega-vein.

This document explains each public export, why it returns its values, when radar scanning succeeds or fails, how autotap interacts with exhausted veins, and how players should interpret energy, limit, and spot block messages.

## Project Structure

The vein system lives in the shared simulation package and integrates with the asteroid shape generator, the broader mining, daily, megavein, RNG, and state modules:

```mermaid
graph TB
    Player["PlayerState"]
    Config["Configuration constants<br/>spot counts, costs, chances, levels"]
    Rng["Rng generator"]
    Daily["dailyYield() for yieldMul"]
    Mining["oreKey(), rollTap(), stock keys"]
    Asteroid["asteroidShape + asteroidStartingNodes"]
    Mega["mega-vein spot exclusion"]
    Veins["Vein radar functions"]
    Base["autotap calls consumeAnyVein()"]
    State["createPlayerState builds initial veins"]

    Config --> Veins
    Player --> Veins
    Rng --> Veins
    Daily --> Veins
    Mining --> Veins
    Asteroid --> Veins
    Asteroid --> State
    Mega --> Veins
    State --> Player
    Base --> Veins
    Veins --> Player
```

Veins are seeded through `createPlayerState`, which calls `startingVeins(asteroidSeed(id))`. A new player receives ready-to-tap veins rather than waiting for the first radar run. Autotap depends on `consumeAnyVein`, which means a fresh player can mine through starting veins without running the radar until those taps are exhausted.

## Core Components

| Export | Purpose | Main return value |
|---|---|---|
| `startingVeins(seed)` | Create one vein per starting node, all with identical tap capacity | `Vein[]` |
| `veinAt(state, spot)` | Look up the vein whose spot equals the given asteroid-node index | `Vein \| null` |
| `freeVeinSpots(state)` | Enumerate `0..nodeCount-1` excluding owned veins and mega-vein spot | `number[]` |
| `radarScanCost(level)` | Lookup scan cost for a radar level | `number` |
| `radarEnergyCost(state)` | Apply radar-level discount | `number` |
| `radarBlock(state)` | Name the real blocker before any state mutation | `RadarBlock \| null` |
| `scanVein(state, rng, yieldMul?)` | Deduct energy and append one vein | `PlayerState \| null` |
| `consumeVein(state, spot)` | Decrement taps; remove vein at 0 | `PlayerState \| null` |
| `consumeAnyVein(state)` | Tap the first vein for autotap and legacy clients | `{ state, spot, vein } \| null` |
| `veinTapsLeft(state)` | Sum remaining taps across all veins | `number` |
| `radarUpgradeCost(state)` | Required rare ore upgrade; `null` at maximum level | `{ level, color, amount } \| null` |
| `upgradeRadar(state)` | Spend stock and increase radar level | `PlayerState \| null` |
| `autoScanVeins(state, rng)` | Scan while radar permits, using daily `yieldMul` | `PlayerState` |
| `setAutoScan(state, on)` | Enable or disable autotap radar | `PlayerState \| null` |

`radarBlock` has special ordering because the displayed blocker should reflect the actual limitation:

1. Check `state.veins.length >= MAX_VEINS` → `'limit'`.
2. Check remaining energy against `radarEnergyCost(state)` → `'energy'`.
3. Check whether `freeVeinSpots(state)` is empty → `'spots'`.
4. Otherwise return `null`.

A full board must be reported before energy is mentioned, because waiting for energy does nothing once there is no room for more veins.

### RadarBlock union

`RadarBlock` is exported as `'energy' | 'limit' | 'spots'`:

| Blocker | Meaning |
|---|---|
| `'limit'` | `veins.length >= MAX_VEINS`; tap existing veins first |
| `'energy'` | `state.energy < radarEnergyCost(state)`; accumulate reactor energy |
| `'spots'` | No unowned spot exists except the active mega-vein spot |

## Architecture Overview

The scan workflow reads configuration, consults blocks, finds a free spot, resolves mutually exclusive vein type, rolls taps, deducts radar energy, and appends the vein. Autotap later consumes veins through `consumeAnyVein`, while `autoScanVeins` loops while radar allows.

Spot enumeration is derived from the player's asteroid shape rather than a constant table:

```mermaid
flowchart TD
    Start(["Call scanVein or autoScanVeins"]) --> BlockCheck["radarBlock"]
    BlockCheck --> Blocked{"Blocked?"}
    Blocked -->|Yes| ReturnNull["Return null<br/>no state change"]
    Blocked -->|No| Spots["freeVeinSpots"]
    Spots --> Nodes["count = asteroidNodeCount(asteroidSeed(state.id))"]
    Nodes --> Filter[0 .. count-1 minus owned and mega spots]
    Filter --> SelectSpot["Pick random spot"]
    SelectSpot --> BigRoll["Roll BIG_VEIN_CHANCE × yieldMul"]
    BigRoll --> ColorRoll["If not big,<br/>roll COLORED_VEIN_CHANCE × yieldMul"]
    ColorRoll --> TapRange["Roll min–max taps<br/>big or standard range"]
    TapRange --> Deduct["Subtract radarEnergyCost"]
    Deduct --> Append["Append vein to state.veins"]
    Append --> End(["Return updated PlayerState"])
```

The same call site feeds two distinct consumers:
- Manual clients receive `null` when radar cannot proceed.
- `autoScanVeins` keeps looping while `radarBlock(next)` remains `null`.

```mermaid
sequenceDiagram
    participant Caller as "Caller"
    participant Auto as "autoScanVeins"
    participant Radar as "radarBlock"
    participant Scanner as "scanVein"
    participant Blocks as "radarEnergyCost / freeVeinSpots"
    participant Shape as "asteroidNodeCount"
    participant Next as "updated state"

    Caller->>Auto: "start with state and rng"
    Auto->>Auto: "check autoScan flag and radar level"
    Auto->>Blocks: "compute daily yield"
    loop While radar permits
        Auto->>Radar: "check blocker"
        Radar-->>Auto: "null or error code"
        Auto->>Scanner: "scanVein(next, rng, yieldMul)"
        Scanner->>Blocks: "cost and available spots"
        Scanner->>Shape: "count nodes for this seed"
        Scanner-->>Auto: "updated state or null"
        Auto->>Next: "loop with new state"
    end
    Auto-->>Caller: "final state after exhaustion"
```

## Detailed Component Analysis

### Starting veins and state initialization

`startingVeins` maps every starting node returned by `asteroidStartingNodes(seed)` into an equally initialized vein. The function receives only the player seed; it does not receive the whole `PlayerState`, which keeps it pure.

`asteroidStartingNodes` generates `asteroidShape(seed)` and returns the first `STARTING_VEIN_COUNT` node indices. Those indices are stable positions — they do not depend on the seed — but the coordinates behind them do, so different players see veins at different visible locations even though the integer indices remain consistent.

`createPlayerState` invokes `startingVeins(asteroidSeed(id))`. Because both `createPlayerState` and `freeVeinSpots` derive their data from `asteroidSeed`, the client and server always agree on shape and on which indices are legal. That agreement is what allows legacy stored indices such as `0..6` to continue addressing real asteroid nodes.

| Property | Meaning |
|---|---|
| `spot` | Node index into this player's asteroid node array |
| `tapsLeft` | Remaining taps; decremented by `consumeVein` |
| `maxTaps` | Original capacity used by display and validation |
| `big?` | Present only for big veins |
| `color?` | Present only for colored veins |

### Free spots and mega-vein exclusion

`freeVeinSpots` replaces iteration over a static `VEIN_SPOTS` array with a range computed from `asteroidNodeCount(asteroidSeed(state.id))`. It collects occupied vein spots into a set, optionally adds the mega-vein spot, and filters that range.

This matters in two ways:

1. **Correctness.** Each player's asteroid may contain a different number of nodes. Computing the range per seed guarantees no out-of-range access regardless of map size.
2. **Legacy compatibility.** Old save data stores small integers as spots. Both sides regenerate the same node layout for the same seed, so those integers still resolve to the intended location without migration.

Mega-vein exclusion prevents the radar from placing a normal vein directly beneath an active mega-vein. `freeVeinSpots` is also consumed by `megavein.ts`, so both systems share the definition of a legal spawn point.

The test asserts that the total node count is at least `MAX_VEINS + 1`, leaving room for the maximum vein list plus the mega-vein spot. Even so, `freeVeinSpots` must keep the mega-vein guard because the extra slot may coincide with the last legal spot.

```mermaid
flowchart TD
    Start(["freeVeinSpots"]) --> Owned["Collect occupied vein spots"]
    Owned --> HasMega{"Active mega-vein?"}
    HasMega -->|Yes| AddMega["Add mega-vein spot"]
    HasMega -->|No| Count
    AddMega --> Count["count = asteroidNodeCount(asteroidSeed(state.id))"]
    Count --> Range["Build 0 .. count-1"]
    Range --> Filter["Remove owned and mega spots"]
    Filter --> Return["Return free spots"]
```

### Radar blocking rules

`radarBlock` answers a single question: what is the real reason radar cannot scan right now?

| Condition | Returned blocker | Player action |
|---|---|---|
| `veins.length >= MAX_VEINS` | `'limit'` | Tap existing veins first |
| `energy < radarEnergyCost(state)` | `'energy'` | Accumulate energy from reactor or wait |
| No entry in `freeVeinSpots(state)` | `'spots'` | Wait for a vein or mega-vein to expire or be tapped out |
| None of these | `null` | Scan proceeds |

Limit is checked before energy because showing energy when the vein list is already full misleads the player. Energy is only useful once there is room for new veins.

| Radar state | Expected outcome |
|---|---|
| Level 1 | Full `RADAR_SCAN_COST[0]` |
| Level 2 | Reduced second cost |
| Below or above stored level | Clamped to valid `RADAR_SCAN_COST` indices |
| Missing `state.radar` | Treated as radar level 1 |

### Scan logic and mutually exclusive vein types

`scanVein` performs the following steps:

1. Return `null` when `radarBlock(state)` is not `null`.
2. Get free spots.
3. Pick one spot using the RNG clamped to `spots.length - 1`.
4. Roll `big` independently against `BIG_VEIN_CHANCE * yieldMul`.
5. If not big, roll colored independently against `COLORED_VEIN_CHANCE * yieldMul`.
6. Choose tap range based on `big`.
7. Subtract radar energy.
8. Append the vein.

Both chance checks multiply by `yieldMul`, which `autoScanVeins` derives from `dailyYield(state)`. That is why daily stages can boost big and colored vein probabilities in lockstep with rare-ore odds.

The tests verify key probability thresholds:
- Exactly `BIG_VEIN_CHANCE - 0.001` produces a big vein.
- Exactly `BIG_VEIN_CHANCE` does not.
- Exactly `COLORED_VEIN_CHANCE` does not produce a color.
- The chosen tap count stays inside the selected big or standard range.
- `maxTaps` always equals the rolled `tapsLeft`.
- Energy is reduced by `radarEnergyCost(state)`.

```mermaid
flowchart TD
    Entry(["scanVein"]) --> Valid{"radarBlock == null"}
    Valid -->|No| Null["Return null"]
    Valid -->|Yes| Spot["Pick spot from freeVeinSpots"]
    Spot --> BigCheck["rng.next() < BIG_VEIN_CHANCE × yieldMul"]
    BigCheck -->|Yes| BigVein["Mark big;<br/>use BIG_VEIN_TAPS_MIN/MAX"]
    BigCheck -->|No| ColorCheck["rng.next() < COLORED_VEIN_CHANCE × yieldMul"]
    ColorCheck -->|Yes| Colored["Choose random base color"]
    ColorCheck -->|No| Standard
    BigVein --> Range["Compute tap span"]
    Standard --> Range
    Colored --> Range
    Range --> Cost["Subtract radarEnergyCost"]
    Cost --> Build["Build vein object"]
    Build --> Append["Push into veins array"]
    Append --> Exit(["Return new PlayerState"])
```

### Consuming veins

`consumeVein` looks up the exact spot:
- Not found → `null`.
- Found but taps remain → decrement and keep the vein.
- Last tap reached → remove the vein entirely.

`consumeAnyVein` exists for backward compatibility and autotap. It takes the vein at index `0`, runs `consumeVein`, and returns the original vein together with the updated state. Legacy callers that do not send a vein ID use this path; autotap reuses it so both paths share tap-count logic. Note that `consumeAnyVein` intentionally captures the old `vein` reference before calling `consumeVein`, so callers retain the original color or big flag even after the vein has been removed.

```mermaid
flowchart TD
    Consume["consumeVein(state, spot)"] --> Find["veinAt"]
    Find --> Found{"Found?"}
    Found -->|No| Null["Return null"]
    Found -->|Yes| Dec["Decrement tapsLeft"]
    Dec --> More{"tapsLeft > 0?"}
    More -->|Yes| Update["Replace vein with lower taps"]
    More -->|No| Remove["Filter out the vein"]
    Update --> Result(["Return updated state"])
    Remove --> Result
```

### Auto-scan loop and autotap interaction

`autoScanVeins` is stricter than manual scanning:
- If `state.autoScan` is false, return the unchanged state immediately.
- If the radar is below `RADAR_AUTO_SCAN_LEVEL`, return the unchanged state immediately.
- Use `dailyYield(state)` as `yieldMul`.
- Loop while `radarBlock(next) === null`.
- Stop when a scan returns `null`.

Autotap consumes veins through `consumeAnyVein`. When `consumeAnyVein` returns `null`, the autotap loop breaks. That is why a player sees automatic mining stop when all veins are exhausted and the radar has not discovered more:
- Autotap needs a vein to tap.
- `consumeAnyVein` cannot tap an empty list.
- Autotap exits cleanly rather than throwing.
- The player must either run the radar or wait until daily cycles replenish discovery opportunities.

`applyAutoTaps` performs the per-step autotap work, while `autoScanVeins` discovers veins ahead of tapping. On the server, `app.ts` calls `consumeAnyVein` directly for autotap and `setAutoScan` for toggling the autotap flag; `actions.ts` composes `applyAutoTaps` with optional `autoScanVeins`, disabled when `options.autoScan === false`.

```mermaid
flowchart TD
    Auto["applyAutoTaps"] --> Rate["Compute wanted taps"]
    Rate --> Loop["For each wanted tap"]
    Loop --> Storage{"Storage full?"}
    Storage -->|Yes| Break["Stop"]
    Storage -->|No| TryVein["consumeAnyVein"]
    TryVein --> HasVein{"Vein found?"}
    HasVein -->|No| Break
    HasVein -->|Yes| Yield["dailyYield for this tap batch"]
    Yield->>Paid{"Free or paid tap?"}
    Paid --> Roll["rollTap with color and yieldMul"]
    Roll --> Add["applyTapCredited"]
    Add --> Continue["Continue loop"]
    Break --> End(["Return accumulated taps and updated state"])
    Continue --> Loop
```

### Radar upgrades

`radarUpgradeCost` returns `null` once the player reaches `RADAR_MAX_LEVEL`. Otherwise it clones `RADAR_UPGRADE`, which supplies:
- `level`: the ore level required.
- `color`: typically rare.
- `amount`: ore quantity needed.

`upgradeRadar` checks:
1. Whether an upgrade cost exists.
2. Whether sufficient ore exists in `state.stock` using `oreKey(level, color)`.
3. On success, subtracts ore and increments `state.radar`.

The upgrade cost is derived directly from `state.radar ?? 1`, so missing radar state is treated as level 1 until upgraded. `setAutoScan` returns `null` when the radar is below `RADAR_AUTO_SCAN_LEVEL`, enforcing the same gating that `autoScanVeins` applies internally.

## Dependency Analysis

`veins.ts` has clear, unidirectional dependencies:

| Import | Used by | Reason |
|---|---|---|
| Configuration constants | All vein, radar, upgrade, and chance logic | Centralized tuning avoids magic numbers |
| `asteroidNodeCount`, `asteroidSeed`, `asteroidStartingNodes` | `startingVeins`, `freeVeinSpots` | Deterministic per-player node ranges |
| `Rng` interface | `scanVein`, `autoScanVeins` | Deterministic sampling |
| `dailyYield` | `autoScanVeins` | Scales big and colored vein chances by daily stage |
| `oreKey` | `upgradeRadar` | Stock lookup key |
| `PlayerState` and `Vein` types | Every function | Immutable state contracts |

`freeVeinSpots` is imported by `megavein.ts`. Both systems therefore depend on the same definition of what counts as a legal spawn point. That is intentional: a normal vein and a mega-vein may never occupy the same spot.

`base.ts` imports `consumeAnyVein`, making the shared vein consumer the official integration point between autotap and vein consumption. On the server, `app.ts` additionally imports `consumeAnyVein` and `setAutoScan` for autotap execution and toggle endpoints, and `actions.ts` imports `applyAutoTaps` and `autoScanVeins` for request processing.

```mermaid
graph LR
    Config["../config"] --> Veins
    Types["../types"] --> Veins
    RngTypes["../rng.Rng"] --> Veins
    Asteroid["../asteroid"] --> Veins
    Daily["./daily.yield"] --> AutoScan
    Mining["./mining.oreKey"] --> Upgrade
    Veins --> Base
    Veins --> State
    Veins --> Mega
    State --> Base
    Mega --> Veins
    App["apps/server app"] --> Veins
    Actions["apps/server actions"] --> Base
    Actions --> Veins
```

## Performance Considerations

Most operations are cheap relative to the size of a single run:
- `freeVeinSpots` performs one pass over `state.veins`, one generation of `asteroidShape`, and one filter over `0 .. nodeCount - 1`.
- `radarBlock` performs constant-time checks plus one `freeVeinSpots` call only when needed.
- `scanVein` allocates a small object and a shallow `veins` array copy.
- `autoScanVeins` repeats this loop while `radarBlock` allows.

The main loop budget comes from `MAX_VEINS`. The tests confirm that total spots can accommodate `MAX_VEINS + 1`, including the possible mega-vein slot. Clients should treat `autoScanVeins` as finite per call: it stops naturally when veins hit `MAX_VEINS`, energy is insufficient, or no free spots remain.

Memory implications are minimal because every mutation returns a new immutable `PlayerState`. The primary optimization concern is avoiding redundant calls from UI layers: query `radarBlock(state)` once and reuse its result rather than calling it repeatedly in a tight render loop.

## Troubleshooting Guide

### Player sees "no energy"

This means:
- `state.energy < radarEnergyCost(state)`.
- The current radar level determines the cost.
- Level 2 costs less than level 1.
- Radar scanning happens separately from energy-producing commands such as depositing ore.

Fixes:
- Wait for reactor generation.
- Avoid spamming radar while other actions drain energy.
- Confirm the radar level shown to the player matches the actual `state.radar ?? 1`.
- Remember that `radarBlock` returns `'energy'` only after confirming the limit check did not already fail.

### Player sees "no spots"

This means `freeVeinSpots(state)` returned an empty list. Causes include:
- Every legal spot currently holds a vein.
- An active mega-vein occupies one of the legal spots.
- The generated map produced fewer nodes than older designs assumed.

Fixes:
- Tap veins until they are removed.
- Let the mega-vein timeout, run out of taps, or break.
- Do not assume radar failure is always energy; spot exhaustion is a real gameplay constraint.

### Player sees "limit"

This means `veins.length >= MAX_VEINS`. Because `radarBlock` checks limit before energy, the UI correctly identifies the actual blocker even if energy is also low.

Fix:
- Drain veins by tapping them.
- Understand that scanning while full is impossible regardless of how much energy accumulates.

### Autotap stopped despite the radar being enabled

Autotap requires a vein to tap. When `consumeAnyVein(state)` returns `null`, the autotap loop ends. Common reasons:
- All veins have reached `tapsLeft <= 0`.
- No veins exist yet.
- The radar was not run.
- Autotap disabled itself by returning early when `state.autoScan` is false.
- Autotap skipped scanning entirely when radar is below `RADAR_AUTO_SCAN_LEVEL`.

Run radar manually, or wait for daily cycles and exploration that produces new veins. Note that `autoScanVeins` is gated by radar level; switching autotap with `setAutoScan` is also blocked when radar is below the required level.

### Radar appears blocked even though energy seems sufficient

Re-check the ordered logic. A full vein list hides the energy condition. Also verify radar level changes: `radarEnergyCost` uses `state.radar`, and default behavior falls back to level 1 when undefined.

### Radar upgrade does nothing

`upgradeRadar` returns `null` when:
- `radarUpgradeCost` is `null` (already at maximum).
- Stock does not contain enough `oreKey(level, color)`.

Use `radarUpgradeCost` to show requirements before attempting the command.

### Veins behave differently between sessions or players

Because `spot` is now an index into the per-seed asteroid node list, two different players can have the same numeric `spot` value pointing at different physical locations. Only `state.id` determines the seed via `asteroidSeed`, so the same user always regenerates the same node layout. If you move storage between users or seed arbitrarily, vein indices will no longer match the intended locations.

## Conclusion

Veins combine three concerns:
- Discovery through radar, driven by energy, limit, and available spots.
- Type resolution through big versus colored rolls, scaled by daily `yieldMul`.
- Consumption through taps, ending in removal and enabling autotap progression.

The shift from a fixed `VEIN_SPOTS` array to per-player asteroid-node indexing makes spot allocation robust while preserving legacy compatibility. `startingVeins` now derives indices from `asteroidStartingNodes`, and `freeVeinSpots` enumerates `0 .. nodeCount - 1` rather than iterating a constant table. Because both the client and server obtain shape through `asteroidSeed`, saved vein indices stay meaningful after regeneration.

The design prioritizes accurate diagnostics, deterministic decision boundaries, and clean separation between discovery and tapping. Autotap intentionally stops when veins are exhausted because mining is defined by existing veins; discovering new veins belongs to radar. Limit, energy, and spot blockers are ordered so the user-facing message reflects the real constraint, and `freeVeinSpots` guarantees that mega-veins and normal veins cannot collide.

## Appendices

### Call examples explained conceptually

**Normal scan**
- Ensure radar permits scanning.
- Provide an `Rng`.
- Pass default `yieldMul = 1` unless simulating a daily stage.
- On success, expect decreased energy, one extra vein, and one new free asteroid-node index.

**Blocked scan due to no free spots**
- If every legal asteroid-node index is owned by a vein or mega-vein, `radarBlock` returns `'spots'`.
- `scanVein` returns `null`.
- No energy is deducted.

**Consume the last tap of a vein**
- Call `consumeVein(state, spot)` with the target spot.
- At zero taps, the vein disappears from `state.veins`.
- Repeating the call returns `null`.

**Upgrade radar from level 1 to 2**
- Verify `radarUpgradeCost` is non-null.
- Ensure sufficient stock for the required ore key.
- `upgradeRadar` returns a new state with higher radar and reduced stock.
- `radarEnergyCost` and `radarScanCost` then reflect level 2 pricing.

These behaviors are validated by the shared unit tests.