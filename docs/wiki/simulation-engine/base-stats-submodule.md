---
title: "Base Stats: Energy, Reactor & Contribution"
source: qoder-repowiki
slug: "base-stats-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Base Stats: Energy, Reactor & Contribution

<cite>
**Referenced Files in This Document**
- [base.ts](../../../shared/src/sim/base.ts)
- [config.ts](../../../shared/src/config.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [types.ts](../../../shared/src/types.ts)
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

## Introduction
This document explains the energy generation and reactor subsystem as implemented by `shared/src/sim/base.ts`. The module defines pure functions that compute how much energy a settlement's reactor can hold, how fast it generates energy, how much energy is available per session, how energy accrues over time, how ore teleportation costs energy and contributes to faction contribution, and how automatic tapping consumes veins while balancing free base taps with paid flow and weapon acceleration. It also describes the business rules around daily yield scaling, offline autotap caps, storage limits, vein exhaustion, and the pure-function state contract. These helpers are called during settlement rounds so that production, sending, mining, and contribution updates stay consistent.

The documentation targets both new contributors and experienced maintainers who need to understand why stored energy cannot go negative, how offline processing is bounded, and how any returned state object must replace the previous one instead of being mutated in place.

## Project Structure
`base.ts` sits in the shared simulation layer under `shared/src/sim`. It imports configuration values, RNG types, player state definitions, daily yield logic, mining storage helpers, and vein consumption logic. Its primary responsibility is energy accounting plus coordination between teleportation, basic mining rate, enhanced mining rate, daily yield, and veins.

```mermaid
graph TB
    Base["base.ts<br/>energy capacity, generation, accrual,<br/>sendOre, setAutoTap, applyAutoTaps"]
    Config["config.ts<br/>REACTOR_CAPACITY,<br/>REACTOR_GEN_PER_HOUR,<br/>TELEPORT_ENERGY_PER_UNIT,<br/>MIN_CONTRIBUTION_PER_SEND"]
    Mining["mining.ts<br/>storageCapacity,<br/>storageUsed,<br/>autoTapRate,<br/>applyTapCredited"]
    Daily["daily.ts<br/>dailyYield"]
    Veins["veins.ts<br/>consumeAnyVein"]
    Types["types.ts<br/>PlayerState, Rng"]
    Base --> Config
    Base --> Types
    Base --> Mining
    Base --> Daily
    Base --> Veins
```

**Diagram sources**
- [base.ts:1-10](../../../shared/src/sim/base.ts#L1-L10)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

**Section sources**
- [base.ts:1-10](../../../shared/src/sim/base.ts#L1-L10)

## Core Components
This section lists every exported member of interest together with its input contract and behavior.

| Export | Inputs | Return type | Business rule summary |
|---|---|---|---|
| `energyCapacity(state)` | `state.energy`, `state.structures.reactor` | Number | Returns `REACTOR_CAPACITY[state.structures.reactor]`. |
| `reactorGenPerSecond(state)` | `state.structures.reactor` | Number | Hourly reactor output divided by 3600. |
| `sessionEnergy(state)` | `state.structures.reactor` | Number | `energyCapacity / REACTOR_SESSION_SHARE`. |
| `accrueEnergy(state, now)` | Current state, current timestamp | `PlayerState` | Adds seconds × hourly-generation / 3600 up to remaining room; never burns existing energy above capacity; resets `energyAt` to `now`. |
| `contributionFor(units)` | Number of units | Number | Zero for non-positive units; otherwise clamped at `MIN_CONTRIBUTION_PER_SEND`. |
| `sendOre(state, amount, now)` | Amount, state, timestamp | `PlayerState` or `null` | Accrues energy, clamps units by teleport limit and available stock, deducts cost per unit, moves stock lowest level first, increments deposited, contribution deltas, and daily deposited. |
| `setAutoTap(state, on)` | State, boolean flag | `PlayerState` | Replaces state with new `autoTap` flag. |
| `applyAutoTaps(state, now, rng)` | State, timestamp, RNG | `{ state, taps }` | Free base taps consume no energy; acceleration costs `AUTOTAP_ENERGY`; bounded by OFFLINE_AUTOTAP_CAP_MS; stops at full storage, exhausted veins, or unpaid energy; scales rare chance through `dailyYield(taps already consumed in same batch)`; closes `autoTapAt` only when desired tap count was fully processed within cap window. |

### Typical settlement round
A caller should:

1. Compute the current timestamp.
2. Call `accrueEnergy(state, now)` before deductions.
3. Gate order costs against the accrued energy.
4. Update stock, contributions, and daily totals only if all validations pass.
5. Replace the old state entirely with each returned state object.

### Pure-function contract
Every exported function reads the incoming `PlayerState` without mutating it and returns either a new object or `null`. Callers must not assume that intermediate objects remain stable after later calls; they must use the returned state from each step.

**Section sources**
- [base.ts:26-157](../../../shared/src/sim/base.ts#L26-L157)
- [mining.ts:108-178](../../../shared/src/sim/mining.ts#L108-L178)
- [daily.ts:37-52](../../../shared/src/sim/daily.ts#L37-L52)
- [types.ts:83-134](../../../shared/src/types.ts#L83-L134)

## Architecture Overview
Energy is produced by the reactor, held in `state.energy` up to `REACTOR_CAPACITY[reactor]`, and consumed by two main paths inside this module: teleportation and paid autotap acceleration. Autotaps themselves do not consume free base output; only flow and weapon acceleration taps pay per tapped instance. Accumulated energy also funds orders elsewhere in the simulation, which is why `accrueEnergy` must run before any spending path.

```mermaid
flowchart LR
    Reactor["Reactor hourly output"] --> Gen["reactorGenPerSecond"]
    ReactorCap["REACTOR_CAPACITY[reactor]"] --> Cap["energyCapacity"]
    Session["REACTOR_SESSION_SHARE"] --> Cap
    Session --> Gen
    Time["now - energyAt"] --> Accrue["accrueEnergy"]
    Accrue --> Energy["state.energy<br/>clamped to capacity"]
    Energy --> Send["sendOre<br/>teleport cost"]
    Energy --> Autotap["applyAutoTaps<br/>paid acceleration"]
    Autotap --> Veins["consumeAnyVein"]
    Autotap --> Storage["storageUsed <= storageCapacity"]
    Autotap --> Daily["dailyYield(taps consumed this batch)"]
    Autotap --> Taps["taps++ and mined gain"]
```

**Diagram sources**
- [base.ts:26-157](../../../shared/src/sim/base.ts#L26-L157)
- [mining.ts:108-178](../../../shared/src/sim/mining.ts#L108-L178)
- [daily.ts:37-52](../../../shared/src/sim/daily.ts#L37-L52)

## Detailed Component Analysis

### Energy Capacity and Generation
`energyCapacity` resolves reactor capacity by structure level, and `reactorGenPerSecond` converts the per-hour constant into a per-second value. `sessionEnergy` uses the same reactor lookup plus `REACTOR_SESSION_SHARE` to size session-scoped calculations such as daily yield boundaries.

These values are intentionally derived from structure levels rather than hard-coded multipliers, so upgrades to reactor structures affect both generation and storage consistently.

```mermaid
classDiagram
    class PlayerState {
        +number energy
        +number energyAt
        +number autoTapAt
        +Record structures
        +DailyState daily
    }

    class BaseStats {
        +energyCapacity(state) number
        +reactorGenPerSecond(state) number
        +sessionEnergy(state) number
        +accrueEnergy(state, now) PlayerState
        +contributionFor(units) number
        +sendOre(state, amount, now) PlayerState
        +setAutoTap(state, on) PlayerState
        +applyAutoTaps(state, now, rng) Result
    }

    class MiningStorage {
        +storageCapacity(state) number
        +storageUsed(state) number
        +applyTapCredited(state, result) TapResult
    }

    class DailyYield {
        +dailyYield(state) number
    }

    PlayerState <.. BaseStats : "input"
    BaseStats --> MiningStorage : "uses storage"
    BaseStats --> DailyYield : "scales rare chance"
```

**Diagram sources**
- [base.ts:26-61](../../../shared/src/sim/base.ts#L26-L61)
- [mining.ts:108-140](../../../shared/src/sim/mining.ts#L108-L140)
- [daily.ts:37-52](../../../shared/src/sim/daily.ts#L37-L52)
- [types.ts:83-134](../../../shared/src/types.ts#L83-L134)

#### AccrueEnergy Rules
- Elapsed seconds are computed as `(now − energyAt) / 1000`, floored at zero.
- Gained energy equals elapsed seconds multiplied by `reactorGenPerSecond`.
- Room is `max(0, energyCapacity − state.energy)`.
- Added gain is `min(gained, room)`.
- Existing energy above capacity is preserved; only accumulation is capped.
- `energyAt` advances to `now`.

```javascript
// Inside a settlement round, always accrue before spending:
const settled = accrueEnergy(state, now);
if (deduct(settled, cost)) {
  // safe to proceed knowing energy >= cost
} else {
  // insufficient energy — reject or fall back
}
```

**Section sources**
- [base.ts:40-50](../../../shared/src/sim/base.ts#L40-L50)
- [config.ts:103-106](../../../shared/src/config.ts#L103-L106)

### Ore Teleportation
`sendOre` performs these steps in order:

1. Validate that `amount` is finite.
2. Accrue energy through `accrueEnergy(state, now)`.
3. Clamp requested units to `TELEPORT_MAX_SEND[teleport]` and current `storageUsed(settled)`.
4. Reject when no positive units remain.
5. Compute `units * TELEPORT_ENERGY_PER_UNIT[teleport]`.
6. Deduct via the private `deduct`; reject if insufficient energy exists.
7. Move stock starting at the lowest ore level using `takeFromStock`.
8. Increase `deposited`, adjust `contribution` by delta between new and old deposit totals, and increment `daily.deposited`.

Because `sendOre` accepts an `amount` but internally floors and clamps it, callers treat it as "request, not guarantee." The function returns `null` when validation fails, which allows UI and server commands to reject invalid transfers cleanly.

```mermaid
flowchart TD
    Start(["sendOre(amount, now)"]) --> Finite{"Is amount finite?"}
    Finite -->|No| NullReturn["Return null"]
    Finite -->|Yes| Accrue["accrueEnergy(state, now)"]
    Accrue --> Units["units = clamp(amount,<br/>TELEPORT_MAX_SEND,<br/>storageUsed)"]
    Units --> Positive{"units > 0?"}
    Positive -->|No| NullReturn
    Positive -->|Yes| Cost["cost = units × TELEPORT_ENERGY_PER_UNIT"]
    Cost --> Paid{"Can deduct(cost)?"}
    Paid -->|No| NullReturn
    Paid --> Move["stock = takeFromStock(lowest-first)"]
    Move --> Update["deposited += units<br/>contribution delta<br/>daily.deposited += units"]
    Update --> Next(["Return updated PlayerState"])
```

**Diagram sources**
- [base.ts:62-97](../../../shared/src/sim/base.ts#L62-L97)

**Section sources**
- [base.ts:62-97](../../../shared/src/sim/base.ts#L62-L97)
- [config.ts:121-126](../../../shared/src/config.ts#L121-L126)

### Contribution Calculation
`contributionFor(units)` returns zero for non-positive inputs and otherwise returns at least `MIN_CONTRIBUTION_PER_SEND`, even when the raw product is smaller. `sendOre` calculates contribution differences between the old and new cumulative deposits, preventing duplicate credit across command splits.

Tests confirm that bulk sending and many small sends produce equal contributions and that zero units do not alter contribution totals.

**Section sources**
- [base.ts:52-56](../../../shared/src/sim/base.ts#L52-L56)
- [config.ts:154-155](../../../shared/src/config.ts#L154-L155)
- [base.test.ts:64-97](../../../shared/test/base.test.ts#L64-L97)

### Automatic Tapping Batch Loop
`applyAutoTaps` implements the most complex settlement rule set in the file. Its sequence is important for correctness.

```mermaid
flowchart TD
    Entry(["applyAutoTaps(state, now, rng)"]) --> Window["sinceTap = now − autoTapAt"]
    Window --> CapWindow["elapsed = min(sinceTap, OFFLINE_AUTOTAP_CAP_MS)"]
    CapWindow --> Seconds["seconds = elapsed / 1000"]
    Seconds --> Rate["rate = autoTap ? autoTapRate(state) : 0"]
    Rate --> Wanted["wanted = floor(seconds × rate)"]
    Wanted --> Free["free = min(wanted,<br/>floor(seconds × BASE_AUTOTAP_RATE))"]
    Free --> EnergyAccrue["energySeconds = max(0, now − energyAt) / 1000"]
    EnergyAccrue --> Available["available = state.energy + generated"]
    Available --> Paid["paid = floor(available / AUTOTAP_ENERGY)"]
    Paid --> Limit["limit = free + paid"]
    Limit --> Init["next = fresh state<br/>next.energy = available<br/>taps = 0"]
    Init --> LoopStart{"i < limit?"}
    LoopStart -->|No| CloseWindow["Close autoTapAt<br/>if all wanted ran and window valid"]
    LoopStart -->|Yes| StorageFull{"storageUsed(next) >= capacity?"}
    StorageFull -->|Yes| LoopStart
    StorageFull -->|No| Consume["consumeAnyVein(next)"]
    Consume --> VeinAvail{"Vein found?"}
    VeinAvail -->|No| CloseWindow
    VeinAvail -->|Yes| YieldMul["yieldMul = dailyYield(...with taps consumed so far...)"]
    YieldMul --> FreeCheck{"i < free?"}
    FreeCheck -->|Yes| ApplyFree["applyTapCredited(base drops)"]
    ApplyFree --> Count["taps++"]
    Count --> LoopStart
    FreeCheck -->|No| CanPay{"Can deduct(AUTOTAP_ENERGY)?"}
    CanPay -->|No| CloseWindow
    CanPay -->|Yes| ApplyPaid["applyTapCredited(paid drops)"]
    ApplyPaid --> PayCount["taps++<br/>paidTaps++"]
    PayCount --> LoopStart
    CloseWindow --> Clamp["Clamp final energy to capacity"]
    Clamp --> Done(["{ state, taps }"])
```

**Diagram sources**
- [base.ts:99-157](../../../shared/src/sim/base.ts#L99-L157)

Key rules enforced by the loop:

- Basic taps are free. This prevents autotap from consuming reactor generation needed for teleports, orders, and drill acceptance.
- Flow and weapon acceleration taps each cost `AUTOTAP_ENERGY`.
- Offline processing is bounded by `OFFLINE_AUTOTAP_CAP_MS`, but reactor energy continues accumulating over the entire real-world interval since `energyAt`.
- Production stops at full storage.
- Production stops when `consumeAnyVein` fails, which models the uncovered mine producing nothing until a radar scan discovers a vein.
- The daily yield multiplier is recalculated for each iteration using the number of taps already executed inside the current batch.
- Completed window closure sets `autoTapAt` to the next scheduled tap time only when the desired tap count was achieved and the elapsed window did not exceed the offline cap.

#### Closed-Loop Multi-Minute Example Concept
When an offline window spans several minutes or hours:

1. Compute `sinceTap` and cap it with `OFFLINE_AUTOTAP_CAP_MS`.
2. Compute total `wanted` taps from `autoTapRate`.
3. Divide into free base taps and paid acceleration taps.
4. Accumulate energy from the whole real-world interval since `energyAt`.
5. Run the loop up to `limit = free + paid`.
6. Stop early if storage fills, veins run out, or paid energy runs out.
7. On success, advance `autoTapAt` by the theoretical duration of the completed batch.
8. Otherwise keep `autoTapAt` at `now` so remaining work can continue next update.

```javascript
// A realistic closed-loop settlement call over an offline window:
function settle(state, now, rng) {
  // Step 1 — accrue energy for everything else first
  let s = accrueEnergy(state, now);

  // Step 2 — pay known deterministic costs (orders, drills, etc.)
  s = applyKnownOrders(s, orders, now);

  // Step 3 — batch process autotaps, which may spend extra energy
  const result = applyAutoTaps(s, now, rng);
  s = result.state;

  // Step 4 — send accumulated ore; sendOre re-accrues internally
  const sent = sendOre(s, MAX_REQUESTED, now);
  s = sent ?? s;   // fall back on rejection

  // Step 5 — persist the replaced state reference
  return s;
}
```

**Section sources**
- [base.ts:99-157](../../../shared/src/sim/base.ts#L99-L157)
- [mining.ts:38-60](../../../shared/src/sim/mining.ts#L38-L60)
- [daily.ts:37-52](../../../shared/src/sim/daily.ts#L37-L52)
- [config.ts:125-126](../../../shared/src/config.ts#L125-L126)

#### Daily Yield Scaling Inside the Batch
The batch passes `state.daily.taps + taps` into `dailyYield`, so a batch crossing a daily threshold sees progressively lower rare chances. This matters because `rollTap` multiplies the rare chance by `yieldMul`. The first few taps may still be in the full-yield tier while later taps drop to half or quarter yields, depending on `SESSION_TAPS_PER_ENERGY` and `DAILY_FULL_SESSIONS`/`DAILY_HALF_SESSIONS`.

```mermaid
sequenceDiagram
    participant Caller as "Settlement round"
    participant Base as "applyAutoTaps"
    participant Daily as "dailyYield"
    participant Mine as "mining.rollTap"
    participant Store as "mining.applyTapCredited"

    Caller->>Base: state, now, rng
    loop For each intended tap
        Base->>Daily: dailyYield({ daily.taps + taps })
        Daily-->>Base: yieldMul
        Base->>Mine: rollTap(state, rng, color, yieldMul)
        Mine-->>Base: TapResult
        Base->>Store: applyTapCredited
        Store-->>Base: credited drops
        Base->>Base: taps++, add mined gain
    end
    Base-->>Caller: { state, taps }
```

**Diagram sources**
- [base.ts:99-157](../../../shared/src/sim/base.ts#L99-L157)
- [daily.ts:37-52](../../../shared/src/sim/daily.ts#L37-L52)
- [mining.ts:120-140](../../../shared/src/sim/mining.ts#L120-L140)

### Closing the Auto-Tap Window
The completion check requires:

- `autoTap` enabled.
- `rate > 0`.
- Exactly `wanted` taps ran.
- `sinceTap` remains within the offline cap.
- The current time is at least the original `autoTapAt`.

If satisfied, `autoTapAt` advances by `(wanted / rate) × 1000`, moving scheduling forward. Otherwise, it stays at `now`, allowing subsequent calls to continue processing. This design preserves determinism: partial batches leave progress intact, while complete batches re-anchor the next scheduled window.

**Section sources**
- [base.ts:140-157](../../../shared/src/sim/base.ts#L140-L157)

## Dependency Analysis
`base.ts` has direct dependencies on configuration constants, mining storage and crediting helpers, daily yield scaling, and vein discovery. These relationships define a clear one-way data flow: configuration and structure levels drive capacity and rate, the current state drives accrual and decisions, and production outputs feed back into new state objects.

```mermaid
graph TB
    Base["base.ts"]
    Conf["config.ts"]
    Mine["mining.ts"]
    Day["daily.ts"]
    Vei["veins.ts"]
    Typ["types.ts"]

    Base --> Conf
    Base --> Mine
    Base --> Day
    Base --> Vei
    Base --> Typ
    Day --> Mine
```

**Diagram sources**
- [base.ts:1-10](../../../shared/src/sim/base.ts#L1-L10)
- [daily.ts:1-10](../../../shared/src/sim/daily.ts#L1-L10)
- [mining.ts:1-14](../../../shared/src/sim/mining.ts#L1-L14)

**Section sources**
- [base.ts:1-10](../../../shared/src/sim/base.ts#L1-L10)
- [daily.ts:1-10](../../../shared/src/sim/daily.ts#L1-L10)

## Performance Considerations
- `accrueEnergy` is O(1), which makes it safe to call frequently before every deduction.
- `sendOre` performs constant-time arithmetic plus one linear scan over ore level/color keys in `takeFromStock`. The scanner is bounded by `ORE_LEVELS × ALL_COLORS`, currently five levels times five colors.
- `applyAutoTaps` iterates once per intended tap, but short-circuits on full storage, empty veins, or insufficient paid energy. For large offline windows, it avoids simulating every second; instead it computes integer counts and runs one deterministic RNG call per accepted tap.
- Storing `energy` above `energyCapacity` is intentional. Avoid code paths that implicitly truncate existing energy solely because it exceeds capacity; only new accumulation should be capped.
- Recreating nested objects such as `daily` and `stock` follows the immutability pattern. Keep spreads shallow where possible, but preserve the invariant that each call returns a new state reference.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely cause | Resolution |
|---|---|---|
| Energy goes negative | Calling a payment helper directly without using `deduct` or skipping `accrueEnergy`. | Always use `deduct` inside `sendOre` and `applyAutoTaps`, and call `accrueEnergy` before spending. |
| Offline autotap processes more than expected | Using real elapsed time without `OFFLINE_AUTOTAP_CAP_MS`. | Bound `elapsed = min(sinceTap, OFFLINE_AUTOTAP_CAP_MS)`; only autotap count uses the cap. |
| Nothing happens when autotap is enabled | No veins present or reactor has no discoverable vein yet. | Ensure a radar scan created a vein; `consumeAnyVein` returning false stops the loop. |
| Stored energy disappears after long offline periods | Code truncating existing energy above capacity. | Preserve `Math.max(0, state.energy − spent)` and clamp final energy only at the end. |
| Daily rare chance does not decrease mid-batch | Passing only `state.daily.taps` instead of already-consumed taps. | Pass `{ ...next, daily: { ...next.daily, taps: state.daily.taps + taps } }` into `dailyYield`. |
| Contribution increases on failed transfers | Ignoring `sendOre` return value. | Proceed only when the returned state is not `null`. |
| Autotap drains all reactor power and leaves no energy for commands | Treating base autotap as paid instead of free. | Only iteration indices `i >= free` pay `AUTOTAP_ENERGY`; `applyAutoTaps` enforces this separation. |
| Vein tappers appear to run even though the radar has not scanned | Assuming `consumeAnyVein` always succeeds. | `consumeAnyVein` returns `null` when no undiscovered veins exist; the loop breaks and closes the window. |

**Section sources**
- [base.ts:52-157](../../../shared/src/sim/base.ts#L52-L157)
- [base.test.ts:99-190](../../../shared/test/base.test.ts#L99-L190)
- [veins.ts:109-114](../../../shared/src/sim/veins.ts#L109-L114)

## Conclusion
`base.ts` centralizes the reactor's energy model and reconciles three interacting systems: passive energy production, teleportation costs, and autotap batching. Its main guarantees are:

- Energy generation scales with reactor level and is converted from hourly to per-second consistently.
- `accrueEnergy` never discards pre-existing energy; only new accumulation respects capacity.
- `sendOre` gates volume by teleport maximum, stock availability, and prepaid energy while crediting contribution as a cumulative delta.
- `applyAutoTaps` balances free base taps with paid acceleration, bounds offline progress, respects storage and vein limits, and recalculates daily rarity within each batch.
- Every operation replaces returned state rather than mutating the input, preserving determinism and making tests easy to reason about.

Following the pure-function contract and the guarded ordering documented here keeps energy accounting, contribution tracking, vein consumption, and daily counters synchronized across settlement rounds.