---
title: "Commands & Contracts: Orders, TTL & Rewards"
source: qoder-repowiki
slug: "commands-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Commands & Contracts: Orders, TTL & Rewards

<cite>
**Referenced Files in This Document**
- [commands.ts](../../../shared/src/sim/commands.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [commands.test.ts](../../../shared/test/commands.test.ts)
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
This document explains the **command (order) system** implemented in `shared/src/sim/commands.ts`. The system generates work orders for a player, lets them pay an energy cost to accept a pending order, advances those orders proportionally as mining, processing, and deposit counters grow, awards rewards only when an order's target is fulfilled, and finally removes expired or completed orders. It is the contract layer that turns passive production into visible, trackable, and rewarded milestones for the player.

The system is deliberately **stateless per call**: every exported function returns either a new immutable state object or `null`, so calls can be composed, rolled back, and tested without hidden side effects.

## Project Structure
The command system lives entirely inside the shared simulation library under `shared/src/sim/`. It depends on three sibling modules and the central configuration:

```mermaid
graph TB
    subgraph "shared/src"
        Config["config.ts<br/>COMMAND_TTL_MS, COMMAND_ENERGY_COST, COMM_SLOTS, COMM_INTERVAL_MIN,<br/>COMMAND_TARGET_RANGE, COMMAND_REWARD_CONTRIBUTION_RATE,<br/>COMMAND_REWARD_ENERGY, MIN_COMMAND_REWARD_CONTRIBUTION"]
        Types[\"types.ts<br/>Command, CommandKind, PlayerState\"]
        Rng["rng.ts<br/>Rng interface"]
        Base["sim/base.ts<br/>accrueEnergy"]
        Mining["sim/mining.ts<br/>oreKey"]
        Commands["sim/commands.ts<br/>generate / accept / poolKey / trackProgress / claim / expire"]
        Daily["sim/daily.ts<br/>DailyState.commandsClaimed"]
    end
    Config --> Commands
    Types --> Commands
    Rng --> Commands
    Base --> Commands
    Mining --> Commands
    Commands --> Daily
```

**Diagram sources**
- [commands.ts:1-10](../../../shared/src/sim/commands.ts#L1-L10)
- [config.ts:107-119](../../../shared/src/config.ts#L107-L119)

**Section sources**
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [config.ts:107-119](../../../shared/src/config.ts#L107-L119)
- [types.ts:10-11](../../../shared/src/types.ts#L10-L11)
- [types.ts:41-55](../../../shared/src/types.ts#L41-L55)

## Core Components
The module exports five pure functions plus one private helper:

| Export | Signature | Purpose |
| --- | --- | --- |
| `commandIntervalMs` | `(state: PlayerState) => number` | Computes the cooldown between two consecutive commands, based on the current comm station level. |
| `commandSlots` | `(state: PlayerState) => number` | Returns how many open command slots the player currently has, based on the comm station level. |
| `generateCommand` | `(state, rng, now, newId) => Command` | Picks a kind, target range, ore level, optional color, and a random reward/budget; produces an unaccepted command. |
| `acceptCommand` | `(state, id, now) => PlayerState \| null` | Spends `COMMAND_ENERGY_COST` and flips the command to accepted if enough energy is available. |
| `poolKey` | `(command: Command) => string` | Private helper that groups accepted commands into the same progress pool. |
| `trackProgress` | `(prev, next) => PlayerState` | Distributes per-tick deltas across accepted commands proportional to their remaining target. |
| `claimCommand` | `(state, id) => PlayerState \| null` | Verifies fulfillment and pays out `rewardEnergy` + `rewardContribution`, then removes the command and bumps `daily.commandsClaimed`. |
| `expireCommands` | `(state, now) => PlayerState` | Removes commands whose `expiresAt` is no longer in the future. |

**Section sources**
- [commands.ts:20-118](../../../shared/src/sim/commands.ts#L20-L118)

## Architecture Overview
The command pipeline follows a strict lifecycle that is gated by two mechanisms: **TTL expiration** and **acceptance**. An order must first be generated, then accepted (costing energy), then its `progress` must reach its `target`, after which it can be claimed. Expired orders never reach the claim stage.

```mermaid
stateDiagram-v2
    [*] --> Pending : "generateCommand"
    Pending --> Accepted : "acceptCommand (spend COMMAND_ENERGY_COST)"
    Accepted --> Completed : "trackProgress reaches target"
    Accepted --> Expired : "now >= expiresAt"
    Completed --> Claimed : "claimCommand (grant rewardEnergy + contribution)"
    Expired --> [*]
    Claimed --> [*]
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

### How acceptance gates the pipeline
- A newly generated command is always `accepted: false` and sits in the idle slot budget.
- `acceptCommand` refuses any non-existent or already-accepted ID, and refuses if `accrueEnergy(state, now).energy` is below `COMMAND_ENERGY_COST` (20). On shortage it returns `null`, meaning the caller must not persist the returned value.
- Only accepted commands are inspected by `trackProgress`; unaccepted commands carry zero progress gain and never block a pool.
- Only accepted commands whose `progress >= target` are eligible for `claimCommand`.

### How TTL gates the pipeline
- Every generated command receives `expiresAt = now + COMMAND_TTL_MS`, where `COMMAND_TTL_MS` is 12 hours in milliseconds (`12 * 3600 * 1000`).
- `expireCommands` filters the command array with `c => c.expiresAt > now`, keeping the original state object when nothing changes (important for equality checks in clients).

**Diagram sources**
- [commands.ts:29-60](../../../shared/src/sim/commands.ts#L29-L60)
- [commands.ts:117-118](../../../shared/src/sim/commands.ts#L117-L118)
- [config.ts:107-119](../../../shared/src/config.ts#L107-L119)

**Section sources**
- [commands.ts:29-60](../../../shared/src/sim/commands.ts#L29-L60)
- [commands.ts:117-118](../../../shared/src/sim/commands.ts#L117-L118)

## Detailed Component Analysis

### `commandIntervalMs` and `commandSlots`
These two accessor functions translate the player's `structures.comm` level into schedule constants pulled directly from config:

- `commandIntervalMs(state)` → `COMM_INTERVAL_MIN[state.structures.comm] * 60_000`, converting minutes to milliseconds. For comm level 3 the interval is `15 * 60_000` ms.
- `commandSlots(state)` → `COMM_SLOTS[state.structures.comm]`. At level 3 the player has 3 open command slots.

Both functions are pure and depend only on `state.structures.comm`.

**Section sources**
- [commands.ts:20-27](../../../shared/src/sim/commands.ts#L20-L27)
- [config.ts:107-108](../../../shared/src/config.ts#L107-L108)

### `poolKey(command)`
This private helper assigns every accepted command to exactly one progress pool key. The keys are:

| `command.kind` | Resolved `color` | Resulting pool key |
| --- | --- | --- |
| `process` | — | `'process'` |
| `deposit` | — | `'deposit'` |
| `mine` | `command.color` | `'mined:<oreKey(level, color)>'` |
| `mineRare` | `'rare'` | `'mined:<oreKey(level, rare)>'` |

Two mined commands sharing the same `oreLevel` and `color` collide into a single pool and therefore compete for the same per-tick delta. `process` and `deposit` each get their own dedicated global pool.

**Section sources**
- [commands.ts:62-70](../../../shared/src/sim/commands.ts#L62-L70)

### `generateCommand`
`generateCommand(state, rng, now, newId)` builds a brand-new, unaccepted `Command` using the passed RNG and timestamp:

1. **Kind selection** — randomly chosen from `['mine', 'mineRare', 'process', 'deposit']`.
2. **Target** — sampled uniformly inside `COMMAND_TARGET_RANGE[kind]`.
3. **Ore level** — clamped to `Math.min(state.drill + 1, ORE_LEVELS.length)` so it never exceeds what the drill can mine, drawn from `1..topLevel`.
4. **Color** — `BASE_COLORS[...]` for `mine`, otherwise `null` (for `mineRare`, `process`, `deposit`).
5. **Reward contribution rate** — a linear interpolation between `COMMAND_REWARD_CONTRIBUTION_RATE[0]` and `COMMAND_REWARD_CONTRIBUTION_RATE[1]`, bounded below by `MIN_COMMAND_REWARD_CONTRIBUTION`. The contribution is `max(MIN_COMMAND_REWARD_CONTRIBUTION, Math.floor(target * rate))`.
6. **Reward energy** — uniform sample from `COMMAND_REWARD_ENERGY`.
7. **Expiry** — `now + COMMAND_TTL_MS`.
8. **Accepted flag** — always `false`.

```mermaid
flowchart TD
    Start([generateCommand]) --> PickKind["Pick kind from ['mine','mineRare','process','deposit']"]
    PickKind --> Target["Pick target from COMMAND_TARGET_RANGE[kind]"]
    Target --> TopLevel["Compute topLevel = min(drill+1, ORE_LEVELS.length)"]
    TopLevel --> OreLevel["Pick oreLevel in 1..topLevel"]
    OreLevel --> Color{"kind == 'mine'?"}
    Color -->|Yes| MineColor["color = BASE_COLORS[random]"]
    Color -->|No| NullColor["color = null"]
    MineColor --> Rate["rate = interpolate(COMMAND_REWARD_CONTRIBUTION_RATE)"]
    NullColor --> Rate
    Rate --> Reward["rewardContribution = max(MIN_COMMAND_REWARD_CONTRIBUTION, floor(target * rate))"]
    Reward --> Energy["rewardEnergy = sample(COMMAND_REWARD_ENERGY)"]
    Energy --> Expiry["expiresAt = now + COMMAND_TTL_MS"]
    Expiry --> Return(["Return {id,kind,color,oreLevel,target,progress:0,rewardContribution,rewardEnergy,expiresAt,accepted:false}"])
```

**Diagram sources**
- [commands.ts:29-47](../../../shared/src/sim/commands.ts#L29-L47)
- [config.ts:107-119](../../../shared/src/config.ts#L107-L119)

**Section sources**
- [commands.ts:29-47](../../../shared/src/sim/commands.ts#L29-L47)

### `acceptCommand(state, id, now)`
Acceptance enforces three invariants in sequence:

1. Locate the command by `id`; return `null` if missing or already `accepted`.
2. Call `accrueEnergy(state, now)` from `sim/base.ts`; return `null` if the resulting `energy < COMMAND_ENERGY_COST`.
3. Return a new state with the same energy minus `COMMAND_ENERGY_COST`, and a copy of the matching command with `accepted: true`.

Because it passes through `accrueEnergy`, calling `acceptCommand` is safe to invoke before other state mutations that change energy — it will refresh energy accrual and still reject if the total is too low.

```mermaid
sequenceDiagram
    participant Caller as "Client/Server"
    participant Accrue as "accrueEnergy(base.ts)"
    participant Cmd as "acceptCommand(commands.ts)"
    Caller->>Cmd: acceptCommand(state, id, now)
    Cmd->>Cmd: find command by id
    Cmd-->>Cmd: reject if absent or already accepted
    Cmd->>Accrue: settle energy at 'now'
    Accrue-->>Cmd: settled energy
    alt energy < COMMAND_ENERGY_COST
        Cmd-->>Caller: null (shortage)
    else enough energy
        Cmd-->>Caller: new state with energy - COMMAND_ENERGY_COST, command.accepted = true
    end
```

**Diagram sources**
- [commands.ts:49-60](../../../shared/src/sim/commands.ts#L49-L60)
- [base.ts](../../../shared/src/sim/base.ts)

**Section sources**
- [commands.ts:49-60](../../../shared/src/sim/commands.ts#L49-L60)

### `trackProgress(prev, next)`
`trackProgress` converts raw counter growth into per-command progress. Its algorithm:

1. Early-return `next` unchanged when `next.commands.length === 0`.
2. Build a `pools` map seeded with two global pools:
   - `process` ← `max(0, next.processed - prev.processed)`
   - `deposit` ← `max(0, next.deposited - prev.deposited)`
3. Union all `mined` keys from both `prev` and `next`; for each key with positive growth, add a `mined:<key>` pool equal to the delta.
4. Iterate `next.commands` **in list order**, skipping anything not `accepted`:
   - Resolve the pool key via `poolKey`.
   - Take `gain = min(available, target - progress)`.
   - If `gain <= 0`, leave the command untouched.
   - Otherwise deduct `gain` from the pool and advance `progress`.
5. Return a new state holding the updated command array.

The important invariant is **per-unit-at-most-once**: because each pool decrements its own bucket, a 500-unit `deposited` bump fills the first accepted `deposit` order fully and hands the remainder to the next, rather than giving 500 to both. This is exactly what the test case "одно действие не закрывает два приказа одного вида" asserts.

```mermaid
flowchart TD
    Start([trackProgress(prev, next)]) --> Empty{"next.commands.length == 0?"}
    Empty -->|Yes| ReturnNext["return next"]
    Empty -->|No| InitPools["Init pools: process=delta(processed), deposit=delta(deposited)"]
    InitPools --> ScanMined["Scan union of prev.mined + next.mined keys"]
    ScanMined --> ForEachKey[\"For each key with positive delta: pools.set('mined:'+key, delta)\"]
    ForEachKey --> ForCmd["For each command in next.commands (list order)"]
    ForCmd --> IsAccepted{"command.accepted?"}
    IsAccepted -->|No| KeepCmd["keep command unchanged"] --> NextCmd
    IsAccepted -->|Yes| Pool["key = poolKey(command); available = pools.get(key) ?? 0"]
    Pool --> Gain["gain = min(available, target - progress)"]
    Gain --> Positive{"gain > 0?"}
    Positive -->|No| KeepCmd2["keep command unchanged"] --> NextCmd
    Positive -->|Yes| Deduct["pools.set(key, available - gain)"]
    Deduct --> Advance["command.progress += gain"] --> NextCmd["next command"]
    NextCmd --> Done([return { ...next, commands }])
```

**Diagram sources**
- [commands.ts:72-110](../../../shared/src/sim/commands.ts#L72-L110)

**Section sources**
- [commands.ts:72-110](../../../shared/src/sim/commands.ts#L72-L110)

### `claimCommand(state, id)`
Claiming is the final settlement step. It validates:

1. The command exists and is `accepted`.
2. `progress >= target`.

If either check fails, return `null`. On success it returns a new state that:

- Adds `command.rewardEnergy` to `state.energy` — **with no capacity ceiling**, as documented in the source comment.
- Adds `command.rewardContribution` to `state.contribution`.
- Filters the command out of `commands`.
- Bumps `daily.commandsClaimed` by one while preserving all other daily fields.

Note that the daily counter uses `state.daily.commandsClaimed`, not the imported `daily` symbol, so it does not need an external dependency beyond `PlayerState`.

**Section sources**
- [commands.ts:112-116](../../../shared/src/sim/commands.ts#L112-L116)

### `expireCommands(state, now)`
`expireCommands` keeps only commands where `c.expiresAt > now`. When no command is removed, it returns the **original state object** instead of a copy. Callers relying on reference identity for "no change" detection should account for this.

**Section sources**
- [commands.ts:117-118](../../../shared/src/sim/commands.ts#L117-L118)

## Dependency Analysis
The command module has minimal, explicit coupling.

```mermaid
graph LR
    Config["config.ts"] --> Commands["commands.ts"]
    Types["types.ts"] --> Commands
    Rng["rng.ts"] --> Commands
    Base["sim/base.ts<br/>accrueEnergy"] --> Commands
    Mining["sim/mining.ts<br/>oreKey"] --> Commands
    Daily["sim/daily.ts"] -.-> Commands
```

**Diagram sources**
- [commands.ts:1-10](../../../shared/src/sim/commands.ts#L1-L10)

| Dependency | Kind | Usage |
| --- | --- | --- |
| `../config` | Named imports | `COMMAND_ENERGY_COST`, `COMMAND_REWARD_CONTRIBUTION_RATE`, `COMMAND_TARGET_RANGE`, `COMMAND_TTL_MS`, `COMM_INTERVAL_MIN`, `COMM_SLOTS`, `ORE_LEVELS`, `BASE_COLORS`, `MIN_COMMAND_REWARD_CONTRIBUTION` |
| `../rng` | Type import | `Rng` |
| `../types` | Type import | `Command`, `CommandKind`, `OreLevel`, `PlayerState` |
| `./base` | Import | `accrueEnergy` used inside `acceptCommand` |
| `./mining` | Import | `oreKey` used inside `poolKey` |

There are **no circular imports** within the sim folder: `base.ts` and `mining.ts` do not import `commands.ts`. `daily.ts` defines `DailyState` but `commands.ts` reads `PlayerState.daily` as an opaque record, keeping the dependency one-directional.

**Section sources**
- [commands.ts:1-10](../../../shared/src/sim/commands.ts#L1-L10)

## Performance Considerations
- **Pool map construction** is linear in the number of distinct mined keys between the two snapshots, plus a union set over `prev.mined` and `next.mined`. With a handful of ore colors and levels this is trivial; even at scale, the per-tick cost is dominated by the command loop itself.
- **No allocation hotspots** beyond the result objects; `trackProgress` returns a shallow-copied state object containing a new array, which is idiomatic for immutable state updates.
- **Early return** in `expireCommands` avoids creating unnecessary intermediate objects when nothing expired.
- **`Math.max(0, delta)` guards** prevent negative deltas from corrupting pool buckets, avoiding wasted comparisons during ticks with no activity.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Pitfall 1: Granting rewards before progress is fulfilled
If `claimCommand` were changed to credit `rewardEnergy`/`rewardContribution` unconditionally, a player could claim a partially-completed order and receive the full reward. The guard `command.progress < command.target` prevents this, but any bypass will immediately break balance because rewards are uncapped — a single large-order claim could double the player's energy instantly.

### Pitfall 2: Re-applying the same progress delta twice in a tick
Since `trackProgress` mutates the pooled `available` count (`pools.set(key, available - gain)`), applying its effect twice would halve the progress applied to later commands of the same pool. The fix is to call `trackProgress` exactly once per tick and never re-run it on an already-updated `next` state. The test suite verifies the intended ordering: with `deposited` growing by 500 and two accepted `deposit` orders targeting 100 then 500, the first receives 100 and the second receives the remaining 400 — not 500 each.

### Pitfall 3: Forgetting to subtract `COMMAND_ENERGY_COST` before storing
`acceptCommand` computes `energy - COMMAND_ENERGY_COST` and embeds it in the returned state. If a caller instead stores the pre-cost energy (or ignores `accrueEnergy`'s refreshed energy), the player effectively gets free acceptances whenever another code path added energy mid-flight. Because `acceptCommand` delegates to `accrueEnergy`, callers that ignore the returned state or overwrite energy afterward will silently break the gate. Always write the complete returned state object.

### Pitfall 4: Calling `claimCommand` twice
`claimCommand` filters the command out of the array, so a second call on the same ID finds nothing and returns `null`. However, any code that caches the pre-claim state and re-invokes claim on it will double-award contribution and `daily.commandsClaimed`. Keep a single canonical call site.

### Pitfall 5: Assuming `expireCommands` returns a new object
When nothing is expired, `expireCommands` returns the original `state`. Code that relies on `===` being false will see a no-op as a mutation. Compare arrays or use structural equality when checking for change.

### Pitfall 6: Reusing an already-accepted ID
`acceptCommand` returns `null` for already-accepted commands. Treat `null` as "not applied" and roll back any local UI state accordingly — do not treat it as a successful no-op.

**Section sources**
- [commands.ts:49-60](../../../shared/src/sim/commands.ts#L49-L60)
- [commands.ts:72-110](../../../shared/src/sim/commands.ts#L72-L110)
- [commands.ts:112-118](../../../shared/src/sim/commands.ts#L112-L118)
- [commands.test.ts:31-158](../../../shared/test/commands.test.ts#L31-L158)

## Conclusion
The command system is a compact, purely functional pipeline around four phases: generation, acceptance, tracking, and settlement. Its design hinges on two simple gating rules — `acceptCommand` spends energy up front, and `claimCommand` requires `progress >= target` — which together make the reward surface predictable and auditable. TTL expiration keeps old orders from lingering indefinitely, while `poolKey` ensures fairness: orders competing for the same resource pool share a single per-tick bucket in insertion order. Together these rules produce a deterministic, testable contract that maps raw production counters into meaningful player progression.

[No sources needed since this section summarizes without analyzing specific files]