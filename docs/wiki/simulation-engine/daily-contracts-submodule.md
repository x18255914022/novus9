---
title: "Daily Contracts: Streaks & Quota Scaling"
source: qoder-repowiki
slug: "daily-contracts-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Daily Contracts: Streaks & Quota Scaling

<cite>
**Referenced Files in This Document**
- [daily.ts](../../../shared/src/sim/daily.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [daily.test.ts](../../../shared/test/daily.test.ts)
- [daily-limits.test.ts](../../../shared/test/daily-limits.test.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Relationship With Mining and Veins](#relationship-with-mining-and-veins)
7. [Complete Examples](#complete-examples)
8. [Dependency Analysis](#dependency-analysis)
9. [Performance Considerations](#performance-considerations)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
This document describes the daily-contract subsystem implemented in `shared/src/sim/daily.ts`. It explains how a player's day boundary is computed through `DAY_MS`, how three per-drill contracts are generated from `DAILY_REWARDS.mine/process/deposit` and `DAILY_CONTRACT_TARGETS`, how reactor energy capacity converts into tap limits via `REACTOR_SESSION_SHARE` and `SESSION_TAPS_PER_ENERGY`, how the daily yield multiplier scales rare-ore and megavein probabilities, how streaks are maintained across days, and how daily counters must be reset when the day rolls over. It also clarifies the relationship with quota mechanics in `shared/src/sim/mining.ts`, including `isQuotaComplete`, `syncPendingDrill`, and the way `quotaLevel` bridges daily bonuses into the ore storage keyspace.

The intended audience includes both developers integrating the system and testers validating edge cases such as mid-day rollover, partial progress retention, multi-contract claiming order, deposit-command shortcut semantics, and streak continuity.

## Project Structure
The daily subsystem lives inside `shared/src/sim`, alongside mining, veins, processor, commands, and enhancers. The most important integration points for this feature are:

- **Configuration:** Constants such as `DAY_MS = 86_400_000`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE = 5`, `SESSION_TAPS_PER_ENERGY = 1.3`, `DAILY_FULL_SESSIONS = 2`, `DAILY_HALF_SESSIONS = 3`, `MAX_DRILL_LEVEL = 5`, `DAILY_STREAK_DAYS = 7`, `DAILY_ALL_ENERGY = 300`, `DAILY_STREAK_RARE = 30`, `DAILY_STREAK_CONTRIBUTION = 30`, `DAILY_REWARDS`, and `DAILY_CONTRACT_TARGETS` live in `shared/src/config.ts` and are imported by `daily.ts`.
- **Types:** `DailyState`, `DailyContract`, `DailyContractKind`, `OreColor`, and `PlayerState` are declared in `shared/src/types.ts`; they describe contract metadata, per-day counters, kind identifiers used by `mine` / `process` / `deposit`, and the owner state passed into every helper.
- **Mining subsystem:** `oreKey(level, color)` produces stock keys such as `${level}:${color}`, while `quotaFor(level, color)`, `isQuotaComplete(state, level)`, and `syncPendingDrill(state)` determine which drill level is accepted and whether `pendingDrill` advances. `rollTap(state, rng, veinColor?, yieldMul = 1)` accepts an optional `yieldMul` used to scale rare drops.
- **Veins subsystem:** `scanVein(state, rng, yieldMul = 1)` and `autoScanVeins(state, rng)` receive `dailyYield(state)` as `yieldMul`, so rare vein and colored-vein probabilities scale consistently with daily usage.
- **Tests:** `shared/test/daily.test.ts` validates rollover, session-based thresholds, contract targets, claim rejection, the deposit command shortcut, full-completion bonus, and streak behavior. `shared/test/daily-limits.test.ts` validates that `yieldMul` affects rare drops and megaveins and that base ore remains unaffected.

```mermaid
graph TB
  A["daily.ts"] --> B["config.ts<br/>DAY_MS, REACTOR_, SESSION_TAPS,<br/>DAILY_REWARDS, DAILY_CONTRACT_TARGETS,<br/>DAILY_STREAK_, MAX_DRILL_LEVEL"]
  A --> C["types.ts<br/>DailyState, DailyContract, PlayerState, OreColor"]
  A --> D["mining.ts<br/>oreKey, quotaFor, isQuotaComplete, syncPendingDrill"]
  E["veins.ts"] --> A
  F["mining.ts<br/>rollTap, addDrops, applyTap"] --> G["counters updated by callers"]
  H["daily.test.ts"] --> A
  I["daily-limits.test.ts"] --> A
```

**Diagram sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-155](../../../shared/src/sim/veins.ts#L1-L155)
- [config.ts:221-239](../../../shared/src/config.ts#L221-L239)

**Section sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-155](../../../shared/src/sim/veins.ts#L1-L155)
- [types.ts:1-200](../../../shared/src/types.ts#L1-L200)

## Core Components
The subsystem exposes the following responsibilities:

| Function | Responsibility |
|---|---|
| `dayOf(now)` | Converts a timestamp into an integer day using `Math.floor(now / DAY_MS)`. |
| `generateContracts(drill)` | Produces three `mine`, `process`, and `deposit` contracts from `DAILY_REWARDS` and `DAILY_CONTRACT_TARGETS`, clamped by `MAX_DRILL_LEVEL`. |
| `createDailyState(now, drill)` | Initializes `day`, `taps`, `mined`, `processed`, `deposited`, `commandsClaimed`, `contracts`, `streak`, and `lastCompletedDay`. |
| `sessionTaps(state)` | Computes the number of taps corresponding to one reactor session from reactor capacity, share per session, and energy-to-tap rate. |
| `dailyYield(state)` | Returns `1`, `0.5`, or `0.25` based on daily tap boundaries against `DAILY_FULL_SESSIONS` and `DAILY_HALF_SESSIONS`. |
| `contractProgress(state, contract)` | Reports effective progress for `mine`, `process`, and special `deposit` progress. |
| `quotaLevel(state)` | Maps `drill + 1` into a capped quota level between `1` and `5` for use as a stock key. |
| `rolloverDaily(state, now)` | Resets daily counters and regenerates contracts only when the day changes. |
| `claimDailyContract(state, kind)` | Validates existence and `claimed` flags, checks minimum progress, grants `rewardEnergy` and `rewardContribution`, writes stock when `rewardRare > 0`, awards `DAILY_ALL_ENERGY` streak bonus plus extra rare and contribution rewards when the streak hits multiples of `DAILY_STREAK_DAYS`, and persists `lastCompletedDay`. |

**Section sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)

## Architecture Overview
Daily contracts form a per-day lifecycle that interacts with tapping, processing, command completion, ore shipping, streaks, and probability scaling.

```mermaid
flowchart TD
  Start["Player action or simulation step"] --> CheckDay["Check dayOf(now)"]
  CheckDay --> DayChanged{"Rollover required?"}
  DayChanged -->|Yes| Reset["Reset taps/mined/processed/deposited/commandsClaimed"]
  Reset --> Regenerate["Regenerate contracts from state.drill"]
  DayChanged -->|No| UseExisting["Use existing daily state"]
  Regenerate --> UseExisting
  UseExisting --> ClaimCheck{"Contract completed?"}
  ClaimCheck -->|No| Progress["Accumulate tapped, processed,<br/>deposited, or commandsClaimed"]
  ClaimCheck -->|Yes| Grant["Grant energy, contribution, stock"]
  Grant --> RareCheck{"rewardRare > 0?"}
  RareCheck -->|Yes| Stock["Add rare ore at quotaLevel"]
  RareCheck -->|No| FullCheck
  Stock --> FullCheck{"All three claimed?"}
  FullCheck -->|No| Done(["Return next state"])
  FullCheck -->|Yes| Streak["Compute streak from lastCompletedDay"]
  Streak --> Bonus["Add DAILY_ALL_ENERGY"]
  Bonus --> Milestone{"streak % DAILY_STREAK_DAYS === 0?"}
  Milestone -->|Yes| Extra["Add DAILY_STREAK_RARE and DAILY_STREAK_CONTRIBUTION"]
  Milestone -->|No| Persist["Set lastCompletedDay and streak"]
  Extra --> Persist
  Persist --> Done
  Yield["Apply dailyYield to rare and megavein chance"] --> Done
```

**Diagram sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [veins.ts:67-83](../../../shared/src/sim/veins.ts#L67-L83)

## Detailed Component Analysis

### `dayOf(now)`
`dayOf` computes the absolute day by dividing `now` by `DAY_MS` (`86_400_000 ms`) and flooring the result. This value determines whether the daily state should be rolled over and is referenced by `createDailyState`, `rolloverDaily`, and any caller needing a stable daily key independent of timestamps.

**Section sources**
- [daily.ts:11-13](../../../shared/src/sim/daily.ts#L11-L13)

### `generateContracts(drill)`
`generateContracts` maps the player's current `drill` level to contract indices:

- `index = Math.max(0, Math.min(drill, MAX_DRILL_LEVEL - 1))`, clamping drill into the range `0..MAX_DRILL_LEVEL - 1`.
- `mine.target = DAILY_CONTRACT_TARGETS.mine[index]`
- `process.target = DAILY_CONTRACT_TARGETS.process[index]`
- `deposit.target = DAILY_CONTRACT_TARGETS.deposit` — a constant global value, not indexed.
- Each contract receives `kind`, `target`, initial `claimed: false`, `rewardEnergy`, `rewardRare`, and `rewardContribution` taken from `DAILY_REWARDS.mine`, `.process`, or `.deposit`.

```mermaid
flowchart LR
  A["drill"] --> Clamp["Clamp to 0..MAX_DRILL_LEVEL-1"]
  Clamp --> Mine["mine.target from mine[index]"]
  Clamp --> Process["process.target from process[index]"]
  Const["DAILY_CONTRACT_TARGETS.deposit"] --> Deposit["deposit.target (constant)"]
```

**Diagram sources**
- [daily.ts:15-25](../../../shared/src/sim/daily.ts#L15-L25)

**Section sources**
- [daily.ts:15-25](../../../shared/src/sim/daily.ts#L15-L25)

### `createDailyState(now, drill)`
`createDailyState` returns an initial `DailyState`:

- `day` ← `dayOf(now)`
- `taps`, `mined`, `processed`, `deposited`, `commandsClaimed`, `streak`, `lastCompletedDay` ← `0`
- `contracts` ← `generateContracts(drill)`

New players and fresh days therefore start with clean counters and contracts derived from the current drill level. Tests confirm default contract targets for drills `0`, `2`, and `4`, as well as `quotaLevel` mapping for drill `4`.

**Section sources**
- [daily.ts:27-33](../../../shared/src/sim/daily.ts#L27-L33)
- [daily.test.ts:32-40](../../../shared/test/daily.test.ts#L32-L40)

### `sessionTaps(state)`
`sessionTaps` computes the number of taps represented by one reactor energy session:

```
sessionTaps(state) = REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE × SESSION_TAPS_PER_ENERGY
```

With `REACTOR_SESSION_SHARE = 5` and `SESSION_TAPS_PER_ENERGY = 1.3`, the base reactor produces roughly `6000 / 5 × 1.3 = 1560` session taps. This value is the base unit used by `dailyYield` to construct the full/half session boundaries.

**Section sources**
- [daily.ts:35-37](../../../shared/src/sim/daily.ts#L35-L37)
- [config.ts:104-106](../../../shared/src/config.ts#L104-L106)
- [config.ts:223-225](../../../shared/src/config.ts#L223-L225)
- [daily.test.ts:25-28](../../../shared/test/daily.test.ts#L25-L28)

### `dailyYield(state)`
`dailyYield` returns one of three multipliers based on `state.daily.taps`:

| Tap range | Yield | Effect |
|---|---:|---|
| `0` up to but not including `sessionTaps × DAILY_FULL_SESSIONS` | `1` | Full rarity probability. |
| At least `DAILY_FULL_SESSIONS` but below `DAILY_HALF_SESSIONS` | `0.5` | Half rarity probability. |
| At or above `DAILY_HALF_SESSIONS` | `0.25` | Quarter rarity probability. |

Only the rare check downstream is scaled; base ore drops are never truncated. Integration tests verify that yield `1` can still produce rare outcomes where `0.5` cannot, confirming multiplicative handling inside `rollTap` and `scanVein`.

```mermaid
flowchart TD
  A["daily.taps"] --> B["boundary = sessionTaps(state)"]
  B --> C{"less than boundary × DAILY_FULL_SESSIONS?"}
  C -->|Yes| Y1["return 1"]
  C -->|No| D{"less than boundary × DAILY_HALF_SESSIONS?"}
  D -->|Yes| Y2["return 0.5"]
  D -->|No| Y3["return 0.25"]
```

**Diagram sources**
- [daily.ts:37-41](../../../shared/src/sim/daily.ts#L37-L41)
- [daily-limits.test.ts:17-29](../../../shared/test/daily-limits.test.ts#L17-L29)

**Section sources**
- [daily.ts:37-41](../../../shared/src/sim/daily.ts#L37-L41)
- [daily-limits.test.ts:17-29](../../../shared/test/daily-limits.test.ts#L17-L29)

### `contractProgress(state, contract)`
`contractProgress` computes the effective completion amount:

- For `mine`, return `Math.min(contract.target, state.daily.mined)`.
- For `process`, return `Math.min(contract.target, state.daily.processed)`.
- For `deposit`, return `Math.min(contract.target, state.daily.deposited + state.daily.commandsClaimed × DAILY_CONTRACT_TARGETS.deposit)`.

The deposit variant allows either physical ore shipment accumulated in `deposited` or mine-or-deposit commands accumulated in `commandsClaimed` to count toward completion, each contributing exactly `DAILY_CONTRACT_TARGETS.deposit`. `claimDailyContract` compares this result against `contract.target` before granting rewards.

**Section sources**
- [daily.ts:43-47](../../../shared/src/sim/daily.ts#L43-L47)
- [daily.test.ts:46-54](../../../shared/test/daily.test.ts#L46-L54)

### `quotaLevel(state)`
`quotaLevel` maps `state.drill + 1` into a capped quota level between `1` and `5` using `Math.min(5, ...)`:

- Inputs lower than `1` produce `1`.
- Outputs greater than `5` are clamped to `5`.
- Drill `4` maps to quota level `5`.

This function is used as the ore level when selecting the rare-ore stock key during reward delivery, tying daily bonuses to the same level bucket used by ordinary ore drops produced by `rollOreLevel` and `addOre`.

**Section sources**
- [daily.ts:49-51](../../../shared/src/sim/daily.ts#L49-L51)
- [daily.test.ts:40](../../../shared/test/daily.test.ts#L40)

### `rolloverDaily(state, now)`
`rolloverDaily` performs the daily reset:

1. Compute `day = dayOf(now)`.
2. If `state.daily.day === day`, return the original state unchanged — this guards against double resets within the same day.
3. Otherwise, copy the outer state and create a new `daily` object with updated `day`, zeroed `taps`/`mined`/`processed`/`deposited`/`commandsClaimed`, and new `contracts` from `generateContracts(state.drill)`.

It does **not** reset `streak` or `lastCompletedDay`. These survive across midnight so streak continuity can be evaluated by the next full-day completion. The tests verify that after crossing `DAY_MS`, counters reset while the previous streak remains intact until a new full-day completion occurs.

```mermaid
flowchart TD
  A["rolloverDaily(state, now)"] --> B["day = dayOf(now)"]
  B --> C{"state.daily.day === day?"}
  C -->|Yes| Return["Return original state"]
  C -->|No| New["Create new daily with day reset"]
  New --> Contracts["Regenerate contracts from state.drill"]
  Contracts --> CopyState["Copy outer state"]
  CopyState --> Done(["Return updated state"])
```

**Diagram sources**
- [daily.ts:55-65](../../../shared/src/sim/daily.ts#L55-L65)

**Section sources**
- [daily.ts:55-65](../../../shared/src/sim/daily.ts#L55-L65)
- [daily.test.ts:15-23](../../../shared/test/daily.test.ts#L15-L23)

### `claimDailyContract(state, kind)`
`claimDailyContract` handles validation, reward delivery, and streak accounting. Its flow is:

1. Find the contract whose `kind` matches; reject and return `null` if no match exists or `contract.claimed` is true.
2. Reject and return `null` if `contractProgress(state, contract) < contract.target`.
3. Build the next state:
   - Add `contract.rewardEnergy` to `energy`.
   - Add `contract.rewardContribution` to `contribution`.
   - Shallow-copy `stock` for mutation safety.
   - Clone contracts and mark the selected one `claimed: true`.
4. If `contract.rewardRare > 0`, insert rare ore under `oreKey(quotaLevel(state), 'rare')`, accumulating into `next.stock[key] ?? 0`.
5. If `next.daily.contracts.every((c) => c.claimed)`:
   - Compute `streak = next.daily.lastCompletedDay === next.daily.day - 1 ? next.daily.streak + 1 : 1`.
   - Add `DAILY_ALL_ENERGY` to energy and set `lastCompletedDay = next.daily.day`.
   - If `streak % DAILY_STREAK_DAYS === 0`, add `DAILY_STREAK_RARE` rare ore and `DAILY_STREAK_CONTRIBUTION` to contribution.
6. Return the next state, or `null` if the claim is rejected.

The test confirms that an incomplete contract returns `null`, a previously claimed contract returns `null`, completing `mine` → `process` → `deposit` adds expected energy, rare ore, total contribution, streak `1`, and `lastCompletedDay`, skipping a day resets the streak to `1`, and reaching a `DAILY_STREAK_DAYS` milestone increases contribution beyond the base reward.

```mermaid
flowchart TD
  Start["claimDailyContract(state, kind)"] --> Find["Find contract by kind"]
  Find --> Exists{"Found and not claimed?"}
  Exists -->|No| Null["Return null"]
  Exists --> Progress{"Progress meets target?"}
  Progress -->|No| Null
  Progress --> Build["Build next state<br/>energy, contribution, stock, claimed"]
  Build --> Rare{"rewardRare > 0?"}
  Rare -->|Yes| RareStock["Add rare stock at quotaLevel"]
  Rare -->|No| All
  RareStock --> All{"All contracts claimed?"}
  All -->|No| Next["Return next"]
  All -->|Yes| Streak["Compute streak from lastCompletedDay"]
  Streak --> Bonus["Add DAILY_ALL_ENERGY"]
  Bonus --> Milestone{"streak % DAILY_STREAK_DAYS === 0?"}
  Milestone -->|Yes| Extra["Add DAILY_STREAK_RARE and DAILY_STREAK_CONTRIBUTION"]
  Milestone -->|No| Persist["Set lastCompletedDay and streak"]
  Extra --> Persist
  Persist --> Next
```

**Diagram sources**
- [daily.ts:67-100](../../../shared/src/sim/daily.ts#L67-L100)
- [daily.test.ts:42-85](../../../shared/test/daily.test.ts#L42-L85)

**Section sources**
- [daily.ts:67-100](../../../shared/src/sim/daily.ts#L67-L100)
- [daily.test.ts:42-85](../../../shared/test/daily.test.ts#L42-L85)

## Relationship With Mining and Veins
Although `quotaLevel` resides in `daily.ts`, it delegates drill-to-level mapping used for rare-ore stock keys. The broader quota and drill-advance mechanics live in `shared/src/sim/mining.ts`:

- `oreKey(level, color)` produces keys such as `${level}:${color}` for both `mined` and `stock` entries.
- `isQuotaComplete(state, level)` reports whether every color of the specified ore level satisfies `quotaFor(level, color)`.
- `syncPendingDrill(state)` increments `next = state.drill + 1`, exits if `next` exceeds `ORE_LEVELS.length`, returns unchanged if `state.pendingDrill >= next`, skips advancement unless `isQuotaComplete(state, next)`, and otherwise sets `pendingDrill = next`.
- `rollTap(state, rng, veinColor?, yieldMul = 1)` applies `yieldMul` against `rareChance(state)` before inserting the rare drop.
- `applyTap(state, result)` and `addDrops(state, drops)` move ore quantities into `mined` and `stock` but do not evaluate `dailyYield`.

`quotaLevel` connects the two systems because daily rare-ore rewards are inserted under `oreKey(quotaLevel(state), 'rare')`, ensuring rare ore lands in the same storage key space used by ordinary ore drops. Meanwhile, `dailyYield` is consumed by the veins subsystem rather than directly inside `rollTap`: `scanVein(state, rng, yieldMul = 1)` and `autoScanVeins(state, rng)` call `dailyYield(state)` and pass it as `yieldMul` so rare and colored-vein probabilities follow the same daily scaling as tapping.

```mermaid
flowchart LR
  Daily["daily.quotaLevel(state)"] --> Key["oreKey(level, 'rare')"]
  Key --> Stock["state.stock[key]"]
  Veins["veins.scanVein / autoScanVeins"] --> Y["dailyYield(state)"]
  Veins --> Call["rollTap(..., yieldMul)"]
  Call --> Prob["Scale rare / megavein chance"]
  Mine["mining.isQuotaComplete(state, level)"] --> Sync["mining.syncPendingDrill(state)"]
  Sync --> Pending["state.pendingDrill"]
```

**Diagram sources**
- [daily.ts:49-51](../../../shared/src/sim/daily.ts#L49-L51)
- [mining.ts:12-178](../../../shared/src/sim/mining.ts#L12-L178)
- [veins.ts:67-83](../../../shared/src/sim/veins.ts#L67-L83)
- [veins.ts:144-153](../../../shared/src/sim/veins.ts#L144-L153)

**Section sources**
- [mining.ts:12-178](../../../shared/src/sim/mining.ts#L12-L178)
- [veins.ts:67-155](../../../shared/src/sim/veins.ts#L67-L155)

### How `dailyYield` Is Applied in Simulation Paths
The correct call site for the yield multiplier is `veins.ts`, not inside `mining.ts` ore-transfer helpers. In `shared/src/sim/veins.ts`, `autoScanVeins` computes `const yieldMul = dailyYield(state)` once per scanning loop and passes it into each `scanVein(next, rng, yieldMul)` invocation. Inside `scanVein`, both `BIG_VEIN_CHANCE * yieldMul` and `COLORED_VEIN_CHANCE * yieldMul` are evaluated before deciding vein type and tapping reserve. `rollTap` then scales the rare drop by its own `yieldMul` parameter. Tests in `daily-limits.test.ts` confirm that a smaller multiplier reduces rare outcomes without changing guaranteed base drops, which proves that base amounts travel through `tapPower` untouched while only the randomized rare check is multiplied.

```mermaid
sequenceDiagram
    participant Sim as "Simulation"
    participant Veins as "veins.ts"
    participant Daily as "daily.ts"
    participant Mine as "mining.ts"
    Sim->>Veins: scanVein(...)
    Veins->>Daily: dailyYield(state)
    Daily-->>Veins: 1 | 0.5 | 0.25
    Veins->>Mine: rollTap(..., yieldMul)
    Mine->>Mine: Scale rareChance by yieldMul
    Mine-->>Veins: TapResult {base, rare}
    Veins-->>Sim: Updated state with scanned vein
```

**Diagram sources**
- [veins.ts:67-83](../../../shared/src/sim/veins.ts#L67-L83)
- [veins.ts:144-153](../../../shared/src/sim/veins.ts#L144-L153)
- [daily.ts:37-41](../../../shared/src/sim/daily.ts#L37-L41)
- [mining.ts:90-111](../../../shared/src/sim/mining.ts#L90-L111)

**Section sources**
- [daily-limits.test.ts:17-29](../../../shared/test/daily-limits.test.ts#L17-L29)
- [veins.ts:67-155](../../../shared/src/sim/veins.ts#L67-L155)

## Complete Examples

### Example 1 — Completing all three contracts in one day
Assume a player with `drill = 1`:

1. `createDailyState(now, 1)` creates contracts with mine and process targets derived from index `1` and deposit target equal to the constant `DAILY_CONTRACT_TARGETS.deposit`.
2. Accumulate `mined`, `processed`, and `deposited` through tapping, processing, and shipping, or use `commandsClaimed` to shortcut the deposit contract.
3. Call `claimDailyContract(state, 'mine')`, then `'process'`, then `'deposit'`.
4. After the third claim:
   - Energy increases by each per-contract reward plus `DAILY_ALL_ENERGY = 300`.
   - Contribution increases by per-contract rewards plus streak-milestone contribution when applicable.
   - Rare ore is added using `oreKey(quotaLevel(state), 'rare')`.
   - `streak` becomes `1` and `lastCompletedDay` equals the current day.

Test coverage verifies the combined energy, rare ore at quota level, final contribution, streak `1`, and `lastCompletedDay`.

**Section sources**
- [daily.ts:27-100](../../../shared/src/sim/daily.ts#L27-L100)
- [daily.test.ts:56-74](../../../shared/test/daily.test.ts#L56-L74)

### Example 2 — Earning the day-bonus
The day-bonus triggers immediately when the third contract is claimed:

- `DAILY_ALL_ENERGY = 300` is granted once.
- `streak` is recomputed: if `lastCompletedDay === day - 1` then `streak + 1`, otherwise `1`.
- `lastCompletedDay` is updated to `day`.

A later day where no contract is finished leaves these values untouched until the next full completion decides whether the streak continues. No bonus is paid again until the full three-contract cycle completes.

**Section sources**
- [daily.ts:76-99](../../../shared/src/sim/daily.ts#L76-L99)
- [daily.test.ts:75-85](../../../shared/test/daily.test.ts#L75-L85)

### Example 3 — Keeping the streak across days
If the player completes all three contracts on day `N`, then on day `N + 1` again completes all contracts before midnight, the second completion observes `lastCompletedDay === day - 1`, producing `streak = 2`. The test asserts that a consecutive pattern continues streak growth and that skipping a day resets it to `1`.

When `streak % DAILY_STREAK_DAYS === 0`, the extra `DAILY_STREAK_RARE = 30` rare ore and `DAILY_STREAK_CONTRIBUTION = 30` contribution are applied only at that milestone; intermediate days receive only the base `DAILY_ALL_ENERGY` and per-contract rewards.

**Section sources**
- [daily.ts:85-99](../../../shared/src/sim/daily.ts#L85-L99)
- [daily.test.ts:75-85](../../../shared/test/daily.test.ts#L75-L85)

### Example 4 — Rolling over mid-day
Suppose `state.daily.day === 0` and `now = DAY_MS`:

- `rolloverDaily(state, now)` detects `day !== state.daily.day`.
- It zeros `taps`, `mined`, `processed`, `deposited`, and `commandsClaimed`.
- It regenerates contracts based on `state.drill`.
- It preserves `streak` and `lastCompletedDay`.

Subsequent claims in day `1` work against fresh targets and counters. Repeated rollovers within the same day are idempotent because the early `state.daily.day === day` guard returns the original state unchanged.

**Section sources**
- [daily.ts:55-65](../../../shared/src/sim/daily.ts#L55-L65)
- [daily.test.ts:15-23](../../../shared/test/daily.test.ts#L15-L23)

### Example 5 — Collecting a partial-progress contract later
Because `createDailyState` and `rolloverDaily` set `mined`, `processed`, and `deposited` to zero only on rollover, and because rollover happens only when `dayOf(now) !== state.daily.day`, partial accumulation is naturally retained until the day boundary. A player may accumulate `mined = 500`, claim the `mine` contract later that day, and continue accumulating toward `process` and `deposit`. Only rollover resets these counters.

Note that `commandsClaimed` is also cleared on rollover, so partial progress toward the deposit shortcut survives only until the day changes. The deposit calculation `deposited + commandsClaimed × DAILY_CONTRACT_TARGETS.deposit` always reflects the sum of both accumulation sources available during the current day.

**Section sources**
- [daily.ts:27-33](../../../shared/src/sim/daily.ts#L27-L33)
- [daily.ts:55-65](../../../shared/src/sim/daily.ts#L55-L65)
- [daily.ts:43-47](../../../shared/src/sim/daily.ts#L43-L47)

## Dependency Analysis
The daily subsystem depends on:

- Configuration constants for timing, session sizing, daily rewards, targets, and streak thresholds, all exported from `shared/src/config.ts`.
- `oreKey(level, color)` from `shared/src/sim/mining.ts` for stock keys, including the rare branch.
- `types.ts` for `DailyState`, `DailyContract`, `DailyContractKind`, `OreColor`, and `PlayerState`.
- `shared/src/sim/veins.ts`, which imports `dailyYield` and forwards it as `yieldMul` into `scanVein` and `autoScanVeins`.

The mining subsystem depends on quota logic via `quotaFor`, which is separate from daily contracts but shares the `OreColor` and `OreLevel` model. `quotaLevel` bridges them only by computing the integer level fed into `oreKey(..., 'rare')`.

```mermaid
graph LR
  Config["config.ts"] --> Daily["daily.ts"]
  Types["types.ts"] --> Daily
  Mining["mining.ts"] --> Daily
  Veins["veins.ts"] --> Daily
  Daily --> Config
  Daily --> Types
  Daily --> Mining
  Veins --> Daily
```

**Diagram sources**
- [daily.ts:1-2](../../../shared/src/sim/daily.ts#L1-L2)
- [veins.ts:19](../../../shared/src/sim/veins.ts#L19)

**Section sources**
- [daily.ts:1-2](../../../shared/src/sim/daily.ts#L1-L2)
- [daily-limits.test.ts:1-16](../../../shared/test/daily-limits.test.ts#L1-L16)

## Performance Considerations
- `sessionTaps` and `dailyYield` perform constant-time arithmetic with one lookup and two comparisons. They are cheap but should ideally be computed once per frame or per event batch rather than repeatedly per individual tap.
- `contractProgress` short-circuits by kind and performs a single `Math.min` per branch.
- `rolloverDaily` copies the outer state and constructs a new contracts array only when the day actually changes, guarded by the `state.daily.day === day` comparison.
- Generating contracts is proportional to exactly three entries and uses safe index clamping.
- Avoid calling `claimDailyContract` on every simulated tap; batch events before checking contract completion to reduce object allocations and repeated state copying.
- Because daily counters affect probability, ensure that batching does not skip `dailyYield` evaluation for random events. The correct call site is `veins.ts`, which computes `yieldMul` once per scanning loop. `addDrops` and `applyTap` only move ore quantities and must not be used as the place to apply `dailyYield`.

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Contract never becomes claimable despite large `mined` or `processed` | `contractProgress` was compared against the wrong threshold, or accumulation happened after the rollover path was skipped. | Verify `rolloverDaily` ran before the new day's accumulation, and compare against `contract.target`, not raw counters. |
| `deposit` contract claims too easily | Confusing the per-contract target with the per-claim contribution. | `DAILY_CONTRACT_TARGETS.deposit` is the contract target. Each command claim contributes exactly `DAILY_CONTRACT_TARGETS.deposit` into the cumulative deposit shortcut sum. |
| Rarity seems unaffected by daily usage | `dailyYield` is not being applied to the randomness source. | Ensure `dailyYield(state)` is passed into `veins.ts` as `yieldMul` and not bypassed by a direct call to `rollTap` with the default `yieldMul = 1`. |
| Streak disappears unexpectedly | `lastCompletedDay` changed without resetting `streak`. | When a full-day completion occurs, the implementation sets `lastCompletedDay = day` and recomputes streak only relative to the previous day. Do not mutate `lastCompletedDay` independently of a real completion. |
| Streak does not grow on the next day | The player did not finish all three contracts on the following day. | `streak` is incremented only inside `claimDailyContract` when all three contracts are found already claimed in that call. |
| Midnight rollover doubled or lost progress | Rollover was called twice with different days, or not called at all. | Always route timestamp transitions through `dayOf(now)` and `rolloverDaily`, and rely on the equality guard that returns the original state for the current day. |
| Partial progress disappears overnight | The day boundary crossed while some counters were accumulated. | This is intended: `rolloverDaily` resets `taps`, `mined`, `processed`, `deposited`, and `commandsClaimed`. Design UI and persistence around visible remaining progress versus today's target. |
| Streak bonus applies incorrectly | Milestone condition evaluated on a stale state version. | Apply `streak % DAILY_STREAK_DAYS === 0` against the streak computed after setting `lastCompletedDay`, exactly as `claimDailyContract` does. |
| Double-counted deposit progress | Counting `commandsClaimed` separately from actual deposits instead of using `contractProgress`. | Use `contractProgress` so `deposited + commandsClaimed × DAILY_CONTRACT_TARGETS.deposit` is compared against `contract.target` in one expression. |

**Section sources**
- [daily.ts:11-100](../../../shared/src/sim/daily.ts#L11-L100)
- [daily.test.ts:15-85](../../../shared/test/daily.test.ts#L15-L85)
- [daily-limits.test.ts:1-56](../../../shared/test/daily-limits.test.ts#L1-L56)

## Conclusion
The daily-contract subsystem separates four concerns cleanly:

1. **Timekeeping** through `dayOf` and `rolloverDaily`.
2. **Contract generation and progression** through `generateContracts`, `createDailyState`, and `contractProgress`.
3. **Probability scaling** through `sessionTaps` and `dailyYield`, integrated at the vein-scanning layer rather than inside pure ore-transfer helpers.
4. **Reward and streak accounting** through `claimDailyContract`, which grants per-contract energy and contribution, writes stock for rare rewards, applies `DAILY_ALL_ENERGY` on full completion, tracks `lastCompletedDay` for streak continuity, and awards `DAILY_STREAK_RARE` plus `DAILY_STREAK_CONTRIBUTION` at `DAILY_STREAK_DAYS` milestones.

Correct usage requires respecting the per-contract target semantics—especially the deposit contract's combination of `deposited` and `commandsClaimed`—performing rollover only when the day boundary changes, preserving `streak` and `lastCompletedDay` across rollovers, and applying `dailyYield` inside randomized paths through `veins.ts`. Tests demonstrate the intended behaviors for rollover, session-based thresholds, progress shortcuts, full-completion bonuses, and streak milestones, making them a useful baseline for regressions.