---
title: "Mining, Energy & Storage (Base Systems)"
source: qoder-repowiki
slug: "shared-sim-mining-base"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Mining, Energy & Storage (Base Systems)

<cite>
**Referenced Files in This Document**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [index.ts](../../../shared/src/index.ts)
- [mining.test.ts](../../../shared/test/mining.test.ts)
- [base.test.ts](../../../shared/test/base.test.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Core Concepts and Return Contracts](#core-concepts-and-return-contracts)
3. [Mining Core: Ore Selection and Tap Results](#mining-core-ore-selection-and-tap-results)
4. [Storage Accounting](#storage-accounting)
5. [Energy Model](#energy-model)
6. [Sending Ore to Faction Contribution](#sending-ore-to-faction-contribution)
7. [Auto-Tapping System](#auto-tapping-system)
8. [Real Call Examples](#real-call-examples)
9. [Dependency Analysis](#dependency-analysis)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction

This document explains the mining, energy, and storage foundations that drive Novus9’s game loop. The logic lives primarily in `shared/src/sim/mining.ts` and `shared/src/sim/base.ts`, both implemented as pure functions over an immutable `PlayerState`. They never perform network or filesystem I/O; instead, they receive a state object, compute a new state object, and return structured results describing what actually changed.

Two concerns must be kept separate when calling these functions:

- **What was rolled:** `rollTap` describes what a tap would produce under current drill level, enhancers, weapons, and vein conditions.
- **What was actually credited:** `applyTapCredited` records ore only if the stock has room, returning exactly the amount that fit.

Similarly, energy generation always credits reactor output up to capacity, but only the Flow-enhanced portion of auto-taps consumes energy. The base auto-tap rate exists specifically so reactors continue generating usable energy instead of being drained by free taps.

**Section sources**
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

## Core Concepts and Return Contracts

The system is built around four durable contracts rather than imperative mutations.

| Contract | Purpose | Key Input | Main Output | Side Effects |
|---|---|---|---|---|
| Ore roll | Decide ore level, color, base amount, and possible rare drop | State and deterministic RNG | A read-only description of what came out of the drill | None |
| Tap application | Move drops into mined totals and stock | State and a `TapResult` | New state with updated counters | None on state; only returns the updated value |
| Credited application | Apply drops but respect storage limits | State and a `TapResult` | New state plus list of actually placed drops | None on state |
| Teleport send | Remove ore, charge energy, and update contribution totals | State, request amount, timestamp | New state or null | None |

The crucial rule for callers is that functions return a new object rather than mutating the caller’s argument. In particular:

- Do not write back to the input `state`. Always use the returned state.
- For actions that can be rejected, inspect the explicit result type: `sendOre` returns `null`, while credited tap helpers still return a state but may return empty or smaller `drops`.
- RNG must come from `mulberry32(seed)` whenever deterministic behavior or replay matters.

```mermaid
flowchart LR
    Roll["rollTap"] --> Credit["applyTapCredited"]
    Credit --> Stock["Stock and mined counters"]
    Credit --> Display["UI shows credited drops"]
    Send["sendOre"] --> Contribution["Faction contribution"]
    Send --> Deposited["Deposited counter"]
    Auto["applyAutoTaps"] --> Veins["Vein tap count"]
    Auto --> Energy["Flow tap energy cost"]
```

**Diagram sources**
- [mining.ts:60-178](../../../shared/src/sim/mining.ts#L60-L178)
- [base.ts:45-157](../../../shared/src/sim/base.ts#L45-L157)

**Section sources**
- [types.ts:44-134](../../../shared/src/types.ts#L44-L134)
- [mining.ts:60-178](../../../shared/src/sim/mining.ts#L60-L178)

## Mining Core: Ore Selection and Tap Results

### Level access and cascade selection

The drill level determines which ore tiers are reachable. For any `level`, the probability is zero when the requested tier exceeds `drill + 1`. Within that range:

1. Start from `drill + 1` down to level 2.
2. Compare a uniform RNG value against the chance for each level.
3. Return the first successful tier.
4. If nothing above level 2 succeeds, return level 1.

Level one therefore acts as a guaranteed fallback when no higher tier hits. The cascade direction matters: a higher level is tested before lower levels, so success at level 3 cannot “spill down” to level 2 even though both could satisfy their chances.

The computed chance combines three inputs:

- `LEVEL_BASE_CHANCE[level]`.
- A `DRILL_LEVEL_BONUS` bonus applied when the level equals the current drill.
- A resonance enhancer multiplier for `drill + 1`.

```mermaid
flowchart TD
    Start(["rollOreLevel"]) --> Top["Compute drill + 1 capped by available ore levels"]
    Top --> Loop["Start at top and iterate downward to level 2"]
    Loop --> Chance["Check RNG against levelChance"]
    Chance --> Hit{"Higher tier hit?"}
    Hit -->|Yes| ReturnTier[\"Return selected level\"]
    Hit -->|No| Next{\"Next level ≥ 2?\"}
    Next -->|Yes| Loop
    Next -->|No| Fallback["Return level 1"]
```

**Diagram sources**
- [mining.ts:72-86](../../../shared/src/sim/mining.ts#L72-L86)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)

**Section sources**
- [mining.ts:72-86](../../../shared/src/sim/mining.ts#L72-L86)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)

### `rollTap(state, rng, veinColor?, yieldMul)` mechanics

The public signature is `rollTap(state, rng, veinColor?, yieldMul = 1)`. Its behavior falls into two paths.

**Normal roll**

When `veinColor` is absent, the algorithm calls `rollOreLevel` to determine the highest eligible tier, then selects a regular base color by multiplying the RNG value by `BASE_COLORS.length`. Base amount comes from `tapPower(state)`. Finally, it tests whether a rare drop occurs using `RARE_BASE_CHANCE` scaled by precision enhancers, owned weapons, and `yieldMul`.

**Vein roll**

When a base color is provided, the function bypasses the cascade entirely. It uses `Math.min(drill + 1, ORE_LEVELS.length)` as the level and forces the vein’s color. Rare detection still occurs, but the base roll itself does not consult the cascade tables.

| Condition | Level | Color source | Amount |
|---|---|---|---|
| Normal roll without vein | Cascade decision or level 1 fallback | `BASE_COLORS` | `tapPower(state)` |
| Colored vein | `min(drill + 1, maximum ore level)` | Explicit `veinColor` | `tapPower(state)` |
| Rare roll | Same as base tier | `'rare'` | `RARE_DROP_AMOUNT` |
| Full storage path through credited helper | Same roll result | No guarantee | Only amount that fits |

The return value is a `TapResult`:

| Field | Type | Meaning |
|---|---|---|
| `base` | `TapDrop` | Mandatory base amount for the selected ore level and color |
| `rare` | `TapDrop \| null` | Additional single rare unit when the rare check passes |

A `TapDrop` contains `level`, `color`, and `amount`. Neither field mutates existing counters until `applyTap` or a credited variant stores them.

#### `rollTap` Decision Sequence

```mermaid
flowchart TD
    Entry(["rollTap"]) --> HasVein{"veinColor supplied?"}
    HasVein -->|Yes| ForceTier["Use min(drill + 1, max ore level)\nwith explicit vein.color"]
    HasVein -->|No| Cascade["rollOreLevel"]
    ForceTier --> PickColor["Use vein.color"]
    Cascade --> PickColor
    PickColor --> Base["Create base TapDrop\nwith tapPower(state)"]
    Base --> RareTest{"Rare chance after\nyield scaling?"}
    RareTest -->|Yes| AddRare["Add rare TapDrop"]
    RareTest -->|No| SkipRare["Keep rare null"]
    AddRare --> Result(["Return TapResult"])
    SkipRare --> Result
```

**Diagram sources**
- [mining.ts:88-102](../../../shared/src/sim/mining.ts#L88-L102)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)

**Section sources**
- [mining.ts:88-102](../../../shared/src/sim/mining.ts#L88-L102)
- [mining.test.ts:88-141](../../../shared/test/mining.test.ts#L88-L141)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)

### `applyTapCredited(state, tapped)` semantics

`applyTapCredited` performs the same storage bookkeeping as `applyTap`, but exposes exactly how much dropped ore became creditable.

Rules:

1. If `storageUsed(state) >= storageCapacity(state)`, return the original state and an empty `drops` array.
2. Place the base drop into a new intermediate state.
3. Push its actual amount into `credited` only when more than zero units fit.
4. Process the optional rare drop starting from that intermediate state.
5. Add the rare drop to `credited` only when more than zero units fit.
6. Return the final state and the list of credited drops.

Because rare processing starts from the post-base state, rare drops occupy space that remains after the base drop is stored. When storage is full before any operation, neither drop appears in `drops`, but the returned state remains unchanged.

| Scenario | Returned state | `drops.length` |
|---|---|---|
| Full stock | Original state | 0 |
| Room for base only | Base-placed state | 1 |
| Room for both | Fully updated state | 2 |
| Rare checked after partial base placement | Updated state | Either 1 or 2 |

**Section sources**
- [mining.ts:150-168](../../../shared/src/sim/mining.ts#L150-L168)
- [mining.test.ts:126-141](../../../shared/test/mining.test.ts#L126-141)

## Storage Accounting

Storage is represented as a flat map keyed by `oreKey(level, color)`, such as `"1:red"` or `"4:rare"`. Two queries are central to every automation path.

| Function | Complexity | Behavior |
|---|---|---|
| `storageCapacity(state)` | O(1) | Reads `STORAGE_CAPACITY[state.structures.storage]`. |
| `storageUsed(state)` | O(n) where n is number of non-zero keys | Sums all values in `state.stock`. |

`storageUsed` scans every entry in `stock`, including entries equal to zero. That means very large historical maps can make repeated automated loops slightly more expensive. Because automation runs inside tight batches, keep stock sparse enough and avoid leaving stale zero-value keys larger than necessary.

Storage checks gate several automation decisions:

- `applyTap` and `applyTapCredited` refuse credit when used capacity reaches capacity.
- `applyAutoTaps` breaks immediately once the next iteration would exceed capacity.
- `sendOre` caps deposited units by `storageUsed(...)`, so excess requests cannot invent negative stock.

```mermaid
flowchart TD
    Deposit["Incoming ore"] --> Free["Compute capacity minus used"]
    Free --> Fit{"Amount ≤ free?"}
    Fit -->|No| Zero["Mark added as 0"]
    Fit -->|Yes| Insert["Insert into stock and mined"]
    Insert --> ReturnAdded(["Return inserted count"])
    Zero --> ReturnZero(["Return 0"])
```

**Diagram sources**
- [mining.ts:104-149](../../../shared/src/sim/mining.ts#L104-L149)

**Section sources**
- [mining.ts:104-149](../../../shared/src/sim/mining.ts#L104-L149)
- [config.ts:118](../../../shared/src/config.ts#L118)

## Energy Model

Energy separates two distinct ideas:

1. **Reactor generation** — time-based credit toward the reactor’s capacity.
2. **Auto-tap spending** — per-extra-tap deduction reserved only for taps faster than the base automatic rate.

`energyCapacity(state)` looks up `REACTOR_CAPACITY[state.structures.reactor]`. At reactor level 1 this is 6000 energy. `accrueEnergy(state, now)` computes elapsed seconds since `energyAt`, multiplies by hourly generation divided by 3600, and adds only what fits under the remaining capacity. Critically, preexisting energy above capacity is preserved. Reactors therefore do not penalize a player who owns more energy than the nominal upper bound.

`sessionEnergy(state)` divides capacity by `REACTOR_SESSION_SHARE`, giving a budget suitable for individual operations within a session. This differs from `accrueEnergy`, which is purely wall-clock accumulation.

`applyAutoTaps` handles offline periods with three separate windows:

| Window | Role | Limit mechanism |
|---|---|---|
| Elapsed since last autotap | Drives wanted tap count | Capped by `OFFLINE_AUTOTAP_CAP_MS`. |
| Generated energy | Funds paid taps | Computed over `now - energyAt`; not itself capped here. |
| Paid tap budget | Limits Flow acceleration spending | Available paid energy divided by `AUTOTAP_ENERGY`. |

Free taps are limited to `seconds × BASE_AUTOTAP_RATE`. Only taps beyond that threshold consume energy. This design prevents free automatic mining from consuming the generator’s entire hourly output and starving commands, teleport sends, and drill reception.

| Parameter | Value | Role |
|---|---:|---|
| `STARTING_ENERGY` | 300 | Initial reactor energy at spawn. |
| `REACTOR_CAPACITY[1]` | 6000 | Default energy tank cap. |
| `REACTOR_GEN_PER_HOUR[1]` | 240 | Default hourly generation. |
| `AUTOTAP_ENERGY` | 1 | Cost per Flow-accelerated tap. |
| `OFFLINE_AUTOTAP_CAP_MS` | 7,200,000 | Two-hour offline autocraft limit. |
| `BASE_AUTOTAP_RATE` | 1 | Taps/sec that cost no energy. |

```mermaid
flowchart TD
    Interval["Elapsed since last autotap"] --> Cap["Cap at 2 hours"]
    Cap --> Seconds["Convert milliseconds to seconds"]
    Seconds --> Wanted["Multiply by effective rate"]
    Wanted --> Free["Free taps = elapsed × BASE_AUTOTAP_RATE"]
    Wanted --> Paid["Paid taps from excess taps"]
    Paid --> Energy["Available energy + generated"]
    Energy --> Budget["Divide paid budget by AUTOTAP_ENERGY"]
    Free --> Budget
    Budget --> Loop["Process taps until stock, veins, or energy stop iteration"]
```

**Diagram sources**
- [base.ts:19-157](../../../shared/src/sim/base.ts#L19-L157)
- [config.ts:117-121](../../../shared/src/config.ts#L117-L121)

**Section sources**
- [base.ts:19-43](../../../shared/src/sim/base.ts#L19-L43)
- [base.ts:121-157](../../../shared/src/sim/base.ts#L121-L157)
- [base.test.ts:24-41](../../../shared/test/base.test.ts#L24-L41)
- [config.ts:112-121](../../../shared/src/config.ts#L112-L121)

## Sending Ore to Faction Contribution

`sendOre(state, amount, now)` implements a single transfer:

1. Reject nonfinite numbers immediately.
2. Accrue reactor energy up to `now`.
3. Clamp deposit volume to the integer floor of the request, teleport maximum per slot, and currently available storage.
4. Compute energy cost from teleport structure level.
5. Deduct energy; reject if insufficient funds.
6. Remove units from stock using lowest ore level first.
7. Update `deposited`, `contribution`, and daily deposited counters.

`takeFromStock` walks `ORE_LEVELS` in ascending order and cycles every color through `ALL_COLORS`. The first color with positive inventory receives as much as needed, and removal proceeds upward in level until the requested units are fully taken. This creates predictable lexicographic ordering across levels and colors, which tests rely on when asserting that level-one red ore is removed before level-two blue ore.

Single-transfer hard caps include:

| Source | Value or Lookup | Effect |
|---|---:|---|
| Requested amount | Integer floor | Prevents fractional deposits. |
| Teleport slot | `TELEPORT_MAX_SEND[teleportLevel]` | Level 1 default is 100. |
| Stock | `storageUsed(settled)` | Cannot deposit ore you do not hold. |
| Energy | Deduction must succeed | Returns `null` when unpaid. |

`contributionFor(units)` maps total units to faction contribution:

- Zero or fewer units return `0`.
- Otherwise return at least `MIN_CONTRIBUTION_PER_SEND`.
- Scale proportionally by `CONTRIBUTION_RATE`.

Because contribution is calculated cumulatively, batching one large deposit produces the same total as splitting multiple sublimit transfers of equal size. Tests explicitly verify that splitting a ten-unit batch into ten single units does not increase total contribution beyond the bulk result.

```mermaid
sequenceDiagram
    participant Caller as "Caller"
    participant Send as "sendOre"
    participant Accrue as "accrueEnergy"
    participant Stock as "takeFromStock"
    Caller->>Send: "sendOre(state, amount, now)"
    Send->>Accrue: "settle reactor output"
    Accrue-->>Send: "settled state with updated energy"
    Send->>Stock: "clamp units and remove lowest-first stock"
    Stock-->>Send: "reduced stock map"
    Send->>Send: "add units and marginal contribution"
    Send-->>Caller: "new PlayerState or null"
```

**Diagram sources**
- [base.ts:55-102](../../../shared/src/sim/base.ts#L55-L102)

**Section sources**
- [base.ts:55-102](../../../shared/src/sim/base.ts#L55-L102)
- [base.test.ts:43-114](../../../shared/test/base.test.ts#L43-L114)

## Auto-Tapping System

### Configuration constants

| Constant | Meaning |
|---|---|
| `BASE_AUTOTAP_RATE` | Free automatic taps per second: 1 by default. |
| `ENHANCER_AUTOTAP_PER_LEVEL` | Extra taps per second per Flow enhancer level. |
| `ENHANCER_POWER_PER_LEVEL` | Adds `tapPower` per Might level. |
| `ENHANCER_RARE_PER_LEVEL` | Adds rare chance per Precision level. |
| `ENHANCER_RESONANCE_PER_LEVEL` | Increases `drill + 1` chance relative to base level chance. |
| `AUTOTAP_ENERGY` | One unit of energy per paid tap. |
| `OFFLINE_AUTOTAP_CAP_MS` | Two-hour maximum auto-tap growth window. |
| `VEIN_SPOTS` | Asteroid positions consumed by discovered veins. |
| `RADAR_AUTO_SCAN_LEVEL` | Radar enables automatic scanning at level 2. |
| `TOOL_POWER_FROM_WEAPON` | Summed through `weaponBonus(...).power`. |

### Rate computation

`autoTapRate(state)` begins with `BASE_AUTOTAP_RATE`, adds Flow enhancement, and adds weapon automation bonuses. This is the target taps-per-second used to compute the requested tap count; it is not itself a per-frame accumulator.

### Time handling and offline protection

`applyAutoTaps(state, now, rng)` computes `sinceTap` and then bounds elapsed time by the two-hour offline cap. The energy window remains unbounded because energy belongs to the reactor’s real progress, whereas accelerated tapping may benefit only limited offline time.

Inside the loop:

1. Stop if stock is already full.
2. Consume the first vein. Stop if no vein remains.
3. Determine daily yield from current tap count before this tap.
4. For free taps, call `applyTapCredited` directly.
5. For paid taps, deduct energy, then apply the result.
6. Accumulate real mined gain from credited drops.
7. Increment total tap counters and, for paid taps, paid counters.

After iteration, spent energy is subtracted and clamped between zero and the updated energy capacity. The next `autoTapAt` advances deterministically when auto mode completed the requested window without interruption. If another constraint stopped the batch, `autoTapAt` moves forward to `now`, waiting for the next real-time boundary.

### Vein consumption and stop condition

Each processed tap attempts `consumeAnyVein(next)`. When all veins are exhausted, the loop terminates early. Similarly, a full storage tank short-circuits before any further vein consumption or drop placement. These are the primary reasons auto-tapping stops besides timer bounds and energy depletion.

### Free versus paid taps

The distinction controls both balance and persistence:

- First `seconds × BASE_AUTOTAP_RATE` taps are free.
- Remaining taps are funded from `available = energy + generatedEnergy`.
- Every extra tap costs exactly one energy unit.
- Daily tap counts and real mined totals are still recorded regardless of payment.
- Rare chance uses the day stage derived from prior taps plus already-completed taps.

This guarantees that turning on auto-tap does not automatically drain everything needed for manual command submission or teleport operations.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Running : "autoTap enabled and elapsed > 0"
    Running --> Running : "More veins, stock, or paid energy remain"
    Running --> Idle : "Stock full, no veins, or paid energy exhausted"
    Idle --> Idle : "Elapsed exceeds 2 hours or desired taps were free"
```

**Diagram sources**
- [base.ts:121-157](../../../shared/src/sim/base.ts#L121-L157)
- [veins.ts:118-141](../../../shared/src/sim/veins.ts#L118-L141)

**Section sources**
- [base.ts:104-157](../../../shared/src/sim/base.ts#L104-L157)
- [base.test.ts:116-200](../../../shared/test/base.test.ts#L116-L200)
- [veins.ts:118-141](../../../shared/src/sim/veins.ts#L118-L141)

## Real Call Examples

The examples below describe expected shapes and constraints rather than literal implementation details.

### Basic tap roll

Call `rollTap` with deterministic RNG so the same seed produces identical outputs:

```ts
const result = rollTap(state, mulberry32(seed));
```

Expected shape:

```ts
{
  base: { level: 1 | 2 | 3 | 4 | 5, color: 'red' | 'blue' | 'green' | 'black' | 'rare', amount: number },
  rare: { level, color: 'rare', amount } | null
}
```

Always store the result in a local variable and pass the whole `result` to a credited helper. Never call `rollTap` again right before applying, because it consumes additional randomness.

### Batched offline auto-taps

Pass a realistic client or server time so reactor accrual and the offline cap are accurate:

```ts
const next = applyAutoTaps(state, Date.now(), mulberry32(42));
```

Expected shape:

```ts
{
  state: PlayerState,
  taps: number
}
```

`next.taps` is the total number of processed taps, including both free and paid iterations. The returned `state` includes updated energy, stock, mined counters, vein tap counts, and daily totals.

### Single deposit

Submit one bounded deposit, letting the function enforce the per-request teleport cap:

```ts
const deposit = sendOre(state, 100, Date.now());
if (deposit === null) { /* not enough ore, energy, or exceeded limit */ }
```

When successful, examine:

- `deposit.deposited`
- `deposit.contribution`
- `deposit.energy`
- `deposit.daily.deposited`
- Reduced stock entries

If rejection occurs, the function returns `null` and the original state must be preserved.

| Operation | Safe pattern | Failure signal |
|---|---|---|
| Roll | Keep RNG seed stable, then reuse returned result | No failure |
| Credit drops | Read `drops` length and `amount` fields | Empty array when full |
| Apply tap without credit tracking | Reuse previous `TapResult` | Unchanged state when full |
| Deposit | Replace state only on non-null response | Explicitly check for `null` |
| Offline automation | Use monotonic increasing timestamps | Smaller `taps` than requested |

**Section sources**
- [mining.ts:88-168](../../../shared/src/sim/mining.ts#L88-L168)
- [base.ts:55-157](../../../shared/src/sim/base.ts#L55-L157)
- [base.test.ts:43-200](../../../shared/test/base.test.ts#L43-L200)

## Dependency Analysis

The mining core depends on shared configuration, RNG types, cross-module helpers, and external game systems such as daily yield and veins. The base layer additionally composes mining functions into higher-level economy operations.

```mermaid
graph TB
    Types["Types<br/>shared/src/types.ts"] --> Mining["mining.ts"]
    Config["Constants<br/>shared/src/config.ts"] --> Mining
    Config --> Base["base.ts"]
    Rng["Rng interface<br/>shared/src/rng.ts"] --> Mining
    Daily["Daily yield helpers<br/>sim/daily.ts"] --> Base
    Veins["Vein management<br/>shared/src/sim/veins.ts"] --> Base
    Mining --> Base
    State["createPlayerState<br/>sim/state.ts"] --> Base
    Base --> Economy["Deposit, contribution, and energy model"]
```

**Diagram sources**
- [mining.ts:1-12](../../../shared/src/sim/mining.ts#L1-L12)
- [base.ts:1-20](../../../shared/src/sim/base.ts#L1-L20)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

The most important coupling is that `base.ts` imports `applyTapCredited`, `autoTapRate`, `oreKey`, `rollTap`, `storageCapacity`, and `storageUsed` from `mining.ts`. This keeps ore roll policy centralized and ensures offline auto-taps use exactly the same level cascade, power calculation, and storage accounting as manual taps.

`base.ts` also imports `dailyYield` and `consumeAnyVein`. The former scales rare chance by the daily stage during the auto-tap batch; the latter decrements tap reserves so mining stalls without active radar work.

**Section sources**
- [mining.ts:1-12](../../../shared/src/sim/mining.ts#L1-L12)
- [base.ts:1-20](../../../shared/src/sim/base.ts#L1-L20)
- [config.ts:1-239](../../../shared/src/config.ts#L1-L239)

## Troubleshooting Guide

### Upgrade raises drill level but yields zero drops

The most common cause is that the player believes tap rolls are reaching the new level while the effective `drill` property still points to the old level. The cascade permits levels up to `drill + 1`. If the upgrade did not actually advance `state.drill`, `rollOreLevel` will fall back to level 1 even if stock shows earlier progress.

Verify:

1. `state.drill` reflects the current mine level.
2. `syncPendingDrill(state)` ran after quota completion.
3. Quotas for all required colors and rare tiers are satisfied.
4. Enhancer resonance affects only the next level above `drill`, not levels far ahead.
5. Tests confirm that `levelChance` returns zero beyond `drill + 1`.

A secondary check involves the display layer: if storage is full, `applyTapCredited` returns an empty `drops` array, so UI indicators based solely on `drops` may appear incorrect even though a valid `TapResult` was produced.

### Auto-tap reports zero taps even though time passed

Three independent conditions control output:

- `setAutoTap(state, false)` sets the flag and `applyAutoTaps` multiplies the rate by zero when disabled.
- The two-hour offline cap limits the effective elapsed interval.
- Stock, veins, or missing paid energy can stop the iteration before reaching `wanted`.

Run these diagnostics in order:

1. Confirm `state.autoTap` is true.
2. Confirm `rate > 0`, meaning either `BASE_AUTOTAP_RATE` or enhancement gives a nonzero value.
3. Confirm `elapsed < OFFLINE_AUTOTAP_CAP_MS`.
4. Confirm at least one vein exists; `consumeAnyVein` returning `null` aborts the loop.
5. Confirm `storageUsed(state) < storageCapacity(state)`.
6. Confirm `energy + generatedEnergy` covers at least one paid Flow tap.

The test suite verifies that disabling auto-tap yields `taps === 0` even with Flow enhancers present, and that energy accumulation continues while auto-tap stays disabled.

### Contribution doubles when `sendOre` is called twice in a loop

`sendOre` mutates several counters in place relative to its input state:

- `deposited`
- `contribution`
- `daily.deposited`
- stock contents
- `energy`

If a loop calls `sendOre` once, reads a local copy, and then calls it again on the *original* argument, the second call operates from stale counters while still advancing timestamps and stock. The correct pattern is to chain returned states:

```ts
let currentState = state;
for (const unit of units) {
  const next = sendOre(currentState, amount, now);
  if (next === null) break;
  currentState = next;
}
```

Equally important is recognizing that split deposits should **not** inflate contribution. The formula uses the marginal contribution difference between the previous and new deposited total, and tests explicitly verify that ten single-unit deposits do not beat one grouped deposit. If a developer recalculates contribution outside `sendOre`, the marginal guard disappears and double counting becomes likely.

### Energy is not decreasing

Energy normally decreases only when Flow-accelerated taps exhaust all free tap allowances. Check:

| Cause | Evidence | Fix |
|---|---|---|
| Auto-tap disabled | `state.autoTap` is false | Enable auto-tap; base rate alone never spends energy. |
| All taps were free | `paidTaps` stayed at zero | Accept lower production or allow Flow enhancement to create paid taps. |
| Veins exhausted | `consumeAnyVein` returned null | Run radar scans. |
| Storage full | `storageUsed >= storageCapacity` | Deposit ore or build storage. |
| Energy already above capacity | Stored energy exceeds `REACTOR_CAPACITY` | Spend through commands, teleport sends, or drills. Note that excess capacity is preserved, not truncated. |
| Timestamp not advanced | `applyAutoTaps` called with identical `now` | Use monotonically increasing timestamps for intervals longer than zero. |

Note carefully that `applyAutoTaps` resets `energy` to `available`, pays for Flow taps, then clamps to the current energy capacity. Pre-capacity overflow survives, so a value of 6500 at capacity 6000 may remain visible while paid taps reduce it accordingly.

**Section sources**
- [mining.ts:60-102](../../../shared/src/sim/mining.ts#L60-L102)
- [mining.ts:150-178](../../../shared/src/sim/mining.ts#L150-L178)
- [base.ts:45-157](../../../shared/src/sim/base.ts#L45-L157)
- [base.test.ts:116-200](../../../shared/test/base.test.ts#L116-L200)

## Conclusion

The mining and base subsystem is deliberately separated into two cooperating pure layers. `mining.ts` answers “what does this drill attempt to produce?” and “how much storage remains?” while `base.ts` answers “how much reactor energy has accumulated,” “what can a single transfer move,” and “how should offline progress scale safely.”

The safest long-term maintenance practice is to treat each function as an immutable transformation over `PlayerState`:

- Capture `rollTap` output before applying it.
- Replace state exclusively with the returned value.
- Inspect `null` and empty drop arrays as legitimate outcomes.
- Keep RNG seeds stable when testing rolling behavior.
- Chain every `sendOre` call so contribution margins remain consistent.
- Remember that base auto-taps generate energy, while Flow enhancement consumes it.

These rules preserve deterministic replay, prevent phantom contribution growth, and keep reactor economics aligned with the intended progression curve.