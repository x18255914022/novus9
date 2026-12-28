---
title: "Gameplay Systems: Economy, Seasons & Live Feed"
source: qoder-repowiki
slug: "gameplay-systems"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Gameplay Systems: Economy, Seasons & Live Feed

<cite>
**Referenced Files in This Document**
- [base.ts](../../../shared/src/sim/base.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [chipwar.ts](../../../apps/server/src/chipwar.ts)
- [season.ts](../../../apps/server/src/season.ts)
- [seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [factions.ts](../../../apps/server/src/factions.ts)
- [desant.ts](../../../apps/server/src/desant.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [base.md](../../../docs/players/base.md)
- [mining.md](../../../docs/players/mining.md)
- [faction.md](../../../docs/players/faction.md)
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
This document explains the interlocking systems behind Novus-9’s session experience: mining, storage, base upgrades, enhancers, processor branches, daily contracts, megavein events, radar and veins, faction pots, Chip Wars, season lifecycle, the desant token bridge, and the live WebSocket feed. It connects gameplay rules with shared simulation functions, server scheduling, and client consumption so both players and integrators can reason about what happens when a player taps, builds, processes, deposits, scans, claims, or watches the season progress.

## Project Structure
The session is driven by immutable-style state updates in `shared/src/sim`, validated by constants from `shared/src/config`, persisted by the server, and surfaced through HTTP plus a minimal WebSocket broadcast hub consumed by `apps/client`.

```mermaid
graph TB
  subgraph "Shared simulation"
    M["mining.ts<br/>tap, roll, quota"]
    B["base.ts<br/>energy, send, autoTap"]
    E["enhancers.ts<br/>slots, processChance, merge, equip"]
    P["processor.ts<br/>auto vs smelt"]
    C["commands.ts<br/>issue, accept, track, claim"]
    D["daily.ts<br/>contracts, yield, streak"]
    V["veins.ts<br/>scan, consume, autoScan"]
    G["megavein.ts<br/>roll, hit, miss"]
    T["timers.ts<br/>build timers"]
    S["state.ts<br/>createPlayerState"]
  end

  subgraph "Server"
    F["factions.ts<br/>read + addToPot"]
    Hw["chipwar.ts<br/>nextChipWarAt, isDepositWindow"]
    Sn["season.ts<br/>runChipWar, checkFinal, ranking"]
    St["seasonTick.ts<br/>runSeasonTick"]
    Ws["ws.ts<br/>hub.broadcast"]
    De["desant.ts<br/>makeDesantToken, verify"]
  end

  subgraph "Client"
    L["live.ts<br/>/ws consumer"]
  end

  M --> E
  B --> M
  V --> M
  P --> E
  D --> M
  C --> M
  G --> M
  Sn --> Ws
  Sn --> St
  Hw --> Sn
  F --> Sn
  De --> Sn
  Ws --> L
```

**Diagram sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

**Section sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Core Components
- Ore mining and level cascading: tap power, base and rare chance, drill gating, level chance, roll, storage accounting, quota tracking, and pending drill synchronization. Autotap rate increases with flow enhancers and weapons; only speed above the free base costs energy per extra tap.
- Enhancers: slot unlocks at drill levels derived from configuration, random drop on processing, merge of two free equal-type level-N into one level-N+1, equip/unequip with single-slot type conflict checks, and effects classified as might, precision, flow, and resonance.
- Processor: auto-processing picks ore types by availability or fixed choice, consumes batches, increments processed counters, rolls for an enhancer, and catches up offline; smelt converts `SMELT_RATE` units of level-N color ore into `times` units of level-(N+1) of the same color without contributing to quotas or processed totals.
- Veins and radar: fixed spot map produced from the asteroid seed; big veins and colored veins are mutually exclusive per scan; radar upgrade reduces scan cost and enables automatic scanning at the configured level.
- Daily contracts: three ordered targets per day tied to current drill; progress includes mine, process, and deposit plus accepted command completion; full completion grants bonus energy and weekly streak bonuses including rare drops and contribution.
- Commands and commands-contribution: issued with bounded targets, TTL expiry, and acceptance energy cost; tracked against per-source pools (`process`, `deposit`, `mined:<level>:<color>`); claiming removes the command and adds energy and contribution credits.
- Faction common pot: contributions come from teleported ore during the deposit window, accepted command reward contribution, and completed contract reward contribution; pots transfer into faction season scores and zero out on each Chip War.
- Season lifecycle: `pending → active` after the first Chip War; finalization when every faction reaches the drill-5 target or the hard deadline passes; ranking reads faction rows only while no longer `pending`, using score, drill-5 count, and earliest `scoreReachedAt`; place multipliers feed second-game startup resources.
- Desant token: signed JSON payload delivered over the second game's `GET /api/desant`, containing identity, season identifier, rank, multiplier, score, weapons, drill, enhancers, and final flag.
- Live feed: connection set managed by `ws.ts`; `runSeasonTick` broadcasts `{ type: 'chipwar', ranking }` whenever a chip war ran or the season ended; clients connect to `/ws`, parse messages, dispatch `novus:live`, and invoke the supplied callback.

**Section sources**
- [mining.ts:20-178](../../../shared/src/sim/mining.ts#L20-L178)
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:40-99](../../../apps/server/src/season.ts#L40-L99)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Architecture Overview
```mermaid
sequenceDiagram
  participant Client as "Browser client"
  participant Server as "Node server"
  participant DB as "SQLite"
  participant Season as "season.ts"
  participant Tick as "seasonTick.ts"
  participant Hub as "ws.ts"
  participant Store as "client store.live"

  Client->>Server: "GET /api/desant"
  Server->>Season: "ranking()"
  Season->>DB: "read() factors + faction rows"
  DB-->>Season: "scores, drills"
  Season-->>Server: "RankRow[]"
  Server->>Server: "makeDesantToken(...)"
  Server-->>Client: "signed JSON"

  Note over Tick,Hub: "Server setInterval probes seasons."
  Tick->>Season: "runChipWar(db, now)"
  Season->>DB: "transaction"
  Season-->>Tick: "{ ran | ended, ranking }"
  Tick->>Hub: "broadcast({ type: 'chipwar', ranking })"
  Hub-->>Store: "JSON message"
  Store-->>Client: "refresh season UI"
```

**Diagram sources**
- [season.ts:40-99](../../../apps/server/src/season.ts#L40-L99)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Detailed Component Analysis

### Economy loop: tapping, autotap, and storage gating
Tapping produces base ore determined by tap power, drill level, and color choices, with optional rare drops. Level chances cascade from drill + 1 down, modified by resonance. `applyAutoTaps` handles offline accumulation: it caps elapsed time by `OFFLINE_AUTOTAP_CAP_MS`, computes the free batch from `BASE_AUTOTAP_RATE`, then buys additional taps at `AUTOTAP_ENERGY` until storage, energy, or the cap runs out. Autotap also advances a vein from the front of the list and respects the daily yield tier inside each iteration.

Storage capacity gates all adding functions. Credits return only what fits so clients can avoid floating “+N” animations. When storage is full, tapping returns empty drops and autotap halts automatically until space frees.

```mermaid
flowchart TD
  Start(["Tap"]) --> Check["Check storage capacity"]
  Check -->|Full| NoOp["Return no drops"]
  Check -->|Free| RollLevel["Roll ore level"]
  RollLevel --> Base["Create base drop"]
  Base --> Rare{"Rare check<br/>with precision and weapon bonus"}
  Rare -->|Yes| AddRare["Create rare drop"]
  Rare -->|No| TryAdd["Add base to stock"]
  AddRare --> TryAdd
  TryAdd --> Quota["Update mined and quota"]
  Quota --> End(["Complete"])
```

Practical behavior:
- Drill level gates which ore levels can drop; the next level opens once all quota entries for that level are complete.
- Autotap rate increases with flow enhancers and weapons. The first `BASE_AUTOTAP_RATE × seconds` free taps cost nothing; any extra speed requires energy. Offline acceleration is limited by `OFFLINE_AUTOTAP_CAP_MS` but still counts toward energy generation and energy capacity.
- Storage capacity gates all adding functions. `applyTapCredited` returns empty drops when storage is full.

**Diagram sources**
- [mining.ts:60-150](../../../shared/src/sim/mining.ts#L60-L150)
- [base.ts:95-157](../../../shared/src/sim/base.ts#L95-L157)

**Section sources**
- [mining.ts:40-178](../../../shared/src/sim/mining.ts#L40-L178)
- [base.ts:40-157](../../../shared/src/sim/base.ts#L40-L157)
- [mining.md:1-94](../../../docs/players/mining.md#L1-L94)

#### Upgrade paths and build timers
Base structures use uniform cost staircases and construction timers. Each structure has a main ore color and sometimes a secondary ore type one level below. A building is locked while a timer is active; multiple builds cannot overlap on the same target. Key upgrades include storage capacity growth, reactor generation plus total energy capacity, comm station slots and interval reduction, teleport per-send capacity plus energy-per-unit scaling, and processor branches.

Build start consumes ores, sets a `buildReadyAt` timestamp, and completes asynchronously on the next tick. Drill installation separately costs energy and has its own build timer; it becomes available once its quota is complete. Energy accrual uses `energyCapacity(state)` from the reactor level and caps accumulated energy but never burns already-held energy such as command or contract rewards. Teleport sends `MIN(amount, TELEPORT_MAX_SEND[level], storageUsed)` at `TELEPORT_ENERGY_PER_UNIT[level]`, deducting from the lowest ore levels first and crediting `deposited` and contribution with a floor of `MIN_CONTRIBUTION_PER_SEND`.

```mermaid
flowchart TD
  Request["Upgrade request"] --> IsBuilding{"Is already building?"}
  IsBuilding -->|Yes| Reject["Reject duplicate"]
  IsBuilding -->|No| Cost["Compute main + optional secondary cost"]
  Cost --> CanAfford{"Can afford?"}
  CanAfford -->|No| Insufficient["Return not affordable"]
  CanAfford -->|Yes| Consume["Deduct ores from stock"]
  Consume --> SetTimer["Set buildReadyAt"]
  SetTimer --> Complete["On tick: remove timer<br/>increase level"]
```

**Diagram sources**
- [timers.ts:20-87](../../../shared/src/sim/timers.ts#L20-L87)
- [base.md:1-114](../../../docs/players/base.md#L1-L114)

**Section sources**
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)
- [base.ts:1-94](../../../shared/src/sim/base.ts#L1-L94)
- [base.md:1-114](../../../docs/players/base.md#L1-L114)

### Enhancer system
Enhancers grant **might**, **precision**, **flow**, and **resonance** effects. Slot count comes from drill thresholds defined in `SLOT_UNLOCK_DRILL`: the initial slot opens immediately, and additional slots unlock progressively as the drill reaches those thresholds. Drops occur during ore processing; rare ore always produces a level `PROCESS_RARE_LEVEL` enhancer whose type is drawn from `ENHANCER_BY_COLOR` mapped over base colors.

Merge requires two free (unequipped) enhancers of the same type and level and skips when either is equipped or already at `MAX_ENHANCER_LEVEL`. Equip enforces exactly one equipped copy of a given type across slots; unequip clears a slot. Processing probability comes from `processChance(level, color, stationLevel)`, adding `PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel` on top of the base per-level curve.

```mermaid
classDiagram
  class PlayerState {
    +number[] drill
    +object stock
    +array~Enhancer~ enhancers
    +number structures
    +object processor
  }
  class Enhancer {
    +string id
    +string type
    +number level
    +number? slot
  }
  PlayerState --> Enhancer : "owns many"
  Enhancer --> PlayerState : "affects power, rare chance, auto rate, resonance"
```

Behavior highlights:
- Flow enhances autonomous tap rate but increasing beyond the free base costs `AUTOTAP_ENERGY` per extra autotap during `applyAutoTaps`.
- Resonance influences the probability of dropping drill + 1 ore and scales with enhancer level.
- A newly spawned enhancer enters `slot: null`, meaning it occupies inventory rather than a drill slot until `equipEnhancer` succeeds.

**Diagram sources**
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [mining.ts:20-60](../../../shared/src/sim/mining.ts#L20-L60)

**Section sources**
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [mining.ts:40-100](../../../shared/src/sim/mining.ts#L40-L100)

### Ore processing: auto vs smelt
Processing branches let players convert bulk ore into enhancers or higher-grade ore.

Auto branch:
- `setAutoProcess` records a fixed choice or `null`; `runAutoProcess` returns early if disabled.
- Catch-up uses `AUTO_PROCESS_CATCHUP_MS` and divides elapsed time by `autoProcessIntervalMs(state)` to determine how many attempts are due.
- `pickAuto` selects ore with the best available quantity among all `(level, color)` keys holding at least `PROCESS_BATCH`; attempts stop early when selection or inventory is insufficient.
- Every attempt calls `processOre`, deduces `PROCESS_BATCH` ore, increments `processed`, updates daily `processed`, and rolls for an enhancer.
- The remainder survives only when all due attempts finished and the raw interval did not exceed the catch-up ceiling; otherwise the accumulator resets.

Smelt branch:
- `canSmelt` validates integer `times ≥ 1`, `1 ≤ level ≤ 4`, `level ≤ processor.smelt`, and sufficient `SMELT_RATE × times` inventory.
- Smelt transfers ore from `${level}:${color}` to `${level + 1}:${color}` and does not contribute to quotas or `processed`.

```mermaid
flowchart TD
  Choice{"Processor branch"} -->|Auto| Schedule["Pick ore by preference"]
  Schedule --> Deduct["Deduct PROCESS_BATCH ore"]
  Deduct --> ProcessRoll["Roll for enhancer chance"]
  ProcessRoll --> Success{"Hit?"}
  Success -->|Yes| Create["Create enhancer"]
  Success -->|No| KeepOre["Keep ore spent"]
  Create --> Continue["Advance queue"]
  KeepOre --> Continue
  Choice -->|Smelt| Validate["Check N, color, times, smelt level"]
  Validate --> Transfer["Move SMELT_RATE×t → new level"]
```

**Diagram sources**
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)

**Section sources**
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [base.md:1-114](../../../docs/players/base.md#L1-L114)

### Factions and the common pot economy
A faction owns `pot`, `season_score`, `drill5_count`, and `score_reached_at`. Contribution comes primarily from teleported ore deposited during the deposit window, accepted command rewards, and completed contract rewards. Factions are read via `read(db)` and updated directly in SQL; `addToPot(db, faction, units)` adds to the running pot between Chip Wars. At each Chip War boundary, `runChipWar` adds positive pots into `season_score`, zeroes them, refreshes drill-5 counts, and logs the run.

Lifecycle summary:
- The deposit window opens shortly before the daily Chip War and excludes the exact boundary.
- At the boundary, the faction pot transfers into season score and resets.
- Season transitions from `pending` to `active` on the first scheduled boundary with work queued.
- Finalization occurs when every faction reaches the drill-5 target or the season exceeds `SEASON_MAX_DAYS`.
- Ranking reads faction rows only after the season is no longer `pending`; tiebreakers are season score, drill-5 count, and earlier `scoreReachedAt`. Place multipliers use `PLACE_MULTIPLIER[index] ?? 1` for companion application startup resources.

```mermaid
flowchart TD
  Window["Deposit window open"] --> Send["Teleport ore → faction pot"]
  Send --> War["Daily chip war time"]
  War --> Transfer["Pot → season_score"]
  Transfer --> Reset["pot = 0"]
  Reset --> Refresh["Count drill-5 players"]
  Refresh --> Rank["Broadcast ranking"]
  Rank --> Active{"First war?"}
  Active -->|Yes| Activate["Season → active"]
  Active -->|No| AwaitFinal{"Target or deadline reached?"}
  Activate --> AwaitFinal
  AwaitFinal -->|No| Wait["Wait next chip war"]
  AwaitFinal -->|Yes| Ended["Season → ended"]
```

**Diagram sources**
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:40-99](../../../apps/server/src/season.ts#L40-L99)

**Section sources**
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [factions.ts:1-24](../../../apps/server/src/factions.ts#L1-L24)

### Daily chip war scheduling and deposit window
The scheduling helper builds a UTC date from `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC`, returning the next occurrence strictly after the input time or the same calendar moment plus 24 hours. The deposit window begins `DEPOSIT_WINDOW_MS` before that boundary and explicitly excludes the moment itself through `now < next`. Clients may gate deposit flows and display countdowns using these values.

```mermaid
flowchart TD
  From["Current time"] --> Candidate["Build UTC date<br/>with CHIPWAR_HOUR_UTC / MINUTE_UTC"]
  Candidate --> Ahead{"Candidate > From ?"}
  Ahead -->|Yes| ReturnNow["Return candidate"]
  Ahead -->|No| Tomorrow["Return candidate + 24 hours"]
  Tomorrow --> CheckWindow["Compare now >= candidate - DEPOSIT_WINDOW_MS"]
  ReturnNow --> CheckWindow
  CheckWindow --> Result["isDepositWindow(now)"]
```

**Diagram sources**
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)

**Section sources**
- [chipwar.ts:1-14](../../../apps/server/src/chipwar.ts#L1-L14)
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)

### Season lifecycle and final ranking
The season starts as `pending` with `startedAt: null`. `start(db, now)` inserts a row only when absent. On the scheduled Chip War boundary, if work is due, the transaction:
- Promotes `pending → active` and records `started_at`.
- Adds faction pot into `season_score` for factions with positive pots and fixes `score_reached_at` to the boundary time.
- Resets faction pot to zero.
- Refreshes drill-5 counts.
- Logs the run in `chipwars`.

Each tick between boundaries also calls `checkFinal`, which returns early for `ended` or non-active states, then checks whether every faction meets `SEASON_DRILL5_TARGET` or whether the wall-clock limit `startedAt + SEASON_MAX_DAYS × 24h` has passed. Finalization refreshes drill-5 counts again and sets `state = 'ended'`, `ended_at`.

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> active : "first chip war"
  active --> ended : "all factions meet SEASON_DRILL5_TARGET"
  active --> ended : "SEASON_MAX_DAYS expired"
  ended --> [*]
```

**Diagram sources**
- [season.ts:40-99](../../../apps/server/src/season.ts#L40-L99)

**Section sources**
- [season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)

### Commands and daily contracts
Commands are issued with a kind selected from `['mine', 'mineRare', 'process', 'deposit']`, a random target within `COMMAND_TARGET_RANGE`, an ore level up to `min(drill + 1, ORE_LEVELS.length)`, and an optional color for `mine`. Contribution follows a uniform distribution in `COMMAND_REWARD_CONTRIBUTION_RATE` floored by `MIN_COMMAND_REWARD_CONTRIBUTION`. Energy reward comes from `COMMAND_REWARD_ENERGY`. The TTL is `COMMAND_TTL_MS` and defaults to `accepted: false`.

Acceptance requires enough accrued energy to pay `COMMAND_ENERGY_COST`. Progress tracks deltas since the previous state snapshot. `trackProgress` builds pools for `process`, `deposit`, and `mined:${key}` using `prev` → `next` differences and distributes gain to accepted commands of matching kinds in array order, so competing `mine` commands sharing a color share the same pool. `claimCommand` requires the command to be accepted and fully satisfied, then adds `rewardEnergy` and `rewardContribution`, removes the command, and increments `daily.commandsClaimed`. Expiration filters commands past `expiresAt`.

Daily contracts regenerate each UTC day boundary via `rolloverDaily`, selecting targets from `DAILY_CONTRACT_TARGETS` keyed by drill index. Contract progress maps `mine` to `daily.mined`, `process` to `daily.processed`, and `deposit` to `daily.deposited + commandsClaimed × DAILY_CONTRACT_TARGETS.deposit`. Claiming applies energy, contribution, rare drops at the quota level, and—if all three contracts claimed—grants `DAILY_ALL_ENERGY`, carries or resets `streak` and `lastCompletedDay`, and on every `DAILY_STREAK_DAYS`th consecutive day awards `DAILY_STREAK_RARE` plus `DAILY_STREAK_CONTRIBUTION`.

```mermaid
flowchart TD
  DayStart["UTC day change"] --> Renew["Reset daily counters"]
  Renew --> Generate["Generate daily contracts from drill"]
  Generate --> Action["Mine / Process / Deposit / Accept command"]
  Action --> Progress["Increment daily counters"]
  Progress --> Claimable{"All targets completed?"}
  Claimable -->|No| Continue["Continue playing"]
  Claimable -->|Yes| Reward["Grant energy, rare, contribution"]
  Reward --> Streak{"Every 7th day?"}
  Streak -->|Yes| Extra["Extra rare and contribution"]
  Streak -->|No| Idle["Normal cycle"]
```

**Diagram sources**
- [daily.ts:15-101](../../../shared/src/sim/daily.ts#L15-L101)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)

**Section sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)

### Megavein events
Megaveins spawn probabilistically based on accumulated taps using `megaVeinSpawnChance(taps) = 1 − (1 − MEGA_VEIN_SPAWN_CHANCE)^taps`. `rollMegaVein` short-circuits when a megavein already exists, when no fresh taps were applied, or when no free spots remain. Free spots exclude currently discovered veins and the megavein itself so radar never places a vein beneath it. Creation assigns a random free node, `tapsLeft ∈ [MEGA_VEIN_MIN_TAPS, MEGA_VEIN_MAX_TAPS]`, `hp = MEGA_VEIN_HP`, and an expiration at `spawnAt + MEGA_VEIN_TTL_MS`.

Hit: `applyMegaHit` applies `megaVeinDrops`, which guarantees `MEGA_VEIN_TAP_BONUS + drill` units of **every** base color at `megaVeinLevel(drill) = min(drill + 1, ORE_LEVELS.length)`. Only amounts fitting storage are credited; `tapsLeft` decrements and the vein disappears when it reaches zero. Miss: `applyMegaMiss` decreases `hp` by one and drops the vein when `hp ≤ 0`. `settleMegaVein` silently removes expired or depleted veines on later visits.

```mermaid
flowchart TD
  Tap["Manual taps accumulate"] --> Roll{"Probabilistic spawn check"}
  Roll -->|No| Normal["Regular mining continues"]
  Roll -->|Yes| Spawn["Create megavein at free spot"]
  Spawn --> Hit{"Hit?"}
  Hit -->|Yes| Drops["Drop base ore per drill level"]
  Drops --> ReduceTaps["Decrease tapsLeft"]
  ReduceTaps --> Exists{"tapsLeft > 0?"}
  Exists -->|Yes| Keep["Keep megavein alive"]
  Exists -->|No| Clear["Remove megavein"]
  Hit -->|No| HP["Reduce hp"]
  HP --> Alive{"hp > 0 ?"}
  Alive -->|Yes| Keep
  Alive -->|No| Clear
```

**Diagram sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [mining.md:1-94](../../../docs/players/mining.md#L1-L94)

### Radar and veins
Radar scanning searches free spots, spending `radarEnergyCost(state)`. Vein properties may be a big vein with more taps, or a colored vein whose color is respected by tapping. Big veins and colored veins are mutually exclusive per scan; both probabilities are scaled by `dailyYield`. A block predicate prevents scanning under constraints: maximum vein count checked first, then energy, then available spots. Upgrading the radar via `upgradeRadar` deducts ore from `stock` and advances the radar level; `radarUpgradeCost` returns `null` at `RADAR_MAX_LEVEL`. Automatic scanning enabled by `setAutoScan` loops `scanVein` while unblocked and `dailyYield` is applied per attempt. Autoprocess logic integrates with daily yield limits.

```mermaid
sequenceDiagram
  participant U as "User or automation"
  participant R as "veins.ts"
  participant D as "daily.ts"

  U->>R: "scanVein()"
  R->>R: "radarBlock() checks limit, energy, spots"
  alt blocked
    R-->>U: "null, no scan performed"
  else available
    R->>D: "dailyYield()"
    D-->>R: "multiplier"
    R->>R: "roll big, colored, taps"
    R-->>U: "updated veins and reduced energy"
  end
```

**Diagram sources**
- [veins.ts:40-140](../../../shared/src/sim/veins.ts#L40-L140)
- [daily.ts:35-55](../../../shared/src/sim/daily.ts#L35-L55)

**Section sources**
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [mining.md:1-94](../../../docs/players/mining.md#L1-L94)

### Desant token bridge
The desant bridge exports a signed token summarizing final season results. The server composes a `DesantPayload` containing version, player identity, faction, place, multiplier, season score, contribution, weapons, drill, enhancers, season identifier (`id`), final flag, and `issuedAt`. The body is encoded as base64url, signed with HMAC-SHA256 over the same base64url body, and returned as `body . signature`. Verification rejects tokens missing segments, mismatched lengths, timing-unsafe signature mismatches, and malformed JSON bodies—all returning `null` rather than throwing. Second games validate this token before granting placement-derived rewards.

```mermaid
flowchart TD
  Load["Load player + rank + season"] --> Compose["Compose DesantPayload"]
  Compose --> Encode["base64url(body)"]
  Encode --> Sign["HMAC-SHA256(secret, body)"]
  Sign --> Token["body + '.' + signature"]
  Token --> Verify{"Timing-safe equal + valid JSON?"}
  Verify -->|Yes| Read["Return payload"]
  Verify -->|No| Reject["Return null"]
```

**Diagram sources**
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)

**Section sources**
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)

### Live feed: hub lifecycle and client refresh
The server creates a broadcast hub backed by a `ws` connection set. `createHub` registers every socket on `connection` and removes it on `close`. `broadcast` serializes the message once and iterates the set, sending only to sockets whose `readyState === WebSocket.OPEN`. `add()` remains a stable no-op placeholder so callers do not branch on API changes. The hub path is `/ws`.

`runSeasonTick` wraps `runChipWar` in a `try/catch`, calling the injected `onError` defaulting to console logging, then broadcasts `{ type: 'chipwar', ranking }` when `result.ran || result.ended` is true. Clients connect to `/ws`, parse JSON safely, dispatch a `novus:live` DOM event with the message, and invoke the supplied `onChipWar` callback. Reconnection is handled by the client wrapper; the server-side hub assumes the caller manages reconnect cadence.

```mermaid
sequenceDiagram
  participant Client as "Browser"
  participant WSS as "WebSocketServer"
  participant Hub as "hub.broadcast"
  participant Season as "seasonTick.ts"

  Client->>WSS: "connect /ws"
  WSS->>Hub: "register socket"
  Note over Season,Hub: "Scheduled tick runs runChipWar"
  Season->>Hub: "broadcast({ type: 'chipwar', ranking })"
  Hub-->>Client: "JSON message"
  Client-->>Client: "dispatch novus:live"
  Client->>Client: "refresh season UI"
```

**Diagram sources**
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

**Section sources**
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Dependency Analysis
Shared modules depend primarily on configuration constants and RNG utilities. The most important direct relationships are:
- `sendOre` and `applyAutoTaps` in `base.ts` import `config`, call `accrueEnergy`, `storageCapacity`, `storageUsed`, `autoTapRate`, `rollTap`, `applyTapCredited`, `consumeAnyVein`, and `dailyYield`.
- `enhancers` depends on `processChance`, `slotCount`, `mergeEnhancers`, and `equipEnhancer`, which affect mining probabilities and autotap rates.
- `processor` composes `processOre` and `smelt`, consuming ore, updating daily counters, and using `AUTO_PROCESS_CATCHUP_MS` and `autoProcessIntervalMs`.
- `commands` imports `accrueEnergy`, `oreKey`, and uses `TRACK_PROGRESS` pools keyed by kind.
- `veins` integrates `radarScanCost`, `freeVeinSpots`, and `dailyYield`.
- `timers` bridges base energy accrual and `oreKey` normalization into unified build and drill install workflows.
- `daily` re-exports `quotaFor` and `REACTOR_CAPACITY` for downstream consumers.

```mermaid
graph LR
  Config["@novus/shared config"] --> Mining["mining.ts"]
  Config --> Base["base.ts"]
  Config --> Enhancers["enhancers.ts"]
  Config --> Processor["processor.ts"]
  Config --> Commands["commands.ts"]
  Config --> Veins["veins.ts"]
  Config --> Daily["daily.ts"]
  Config --> Timers["timers.ts"]
  Base --> Mining
  Base --> Daily
  Base --> Veins
  Mining --> Enhancers
  Processor --> Enhancers
  Commands --> Mining
  Daily --> Mining
  Veins --> Daily
  Timers --> Mining
```

**Diagram sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [mining.ts:1-60](../../../shared/src/sim/mining.ts#L1-L60)
- [enhancers.ts:1-40](../../../shared/src/sim/enhancers.ts#L1-L40)
- [processor.ts:1-40](../../../shared/src/sim/processor.ts#L1-L40)
- [commands.ts:1-40](../../../shared/src/sim/commands.ts#L1-L40)
- [veins.ts:1-60](../../../shared/src/sim/veins.ts#L1-L60)
- [daily.ts:1-40](../../../shared/src/sim/daily.ts#L1-L40)
- [timers.ts:1-40](../../../shared/src/sim/timers.ts#L1-L40)

**Section sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)

## Performance Considerations
- Prefer `applyTapCredited` or `addDropsCredited` variants when clients render animations: they return only added amounts and avoid redundant rendering when storage is full.
- Batch offline autotap work carefully: `applyAutoTaps` caps elapsed time by `OFFLINE_AUTOTAP_CAP_MS`, breaks on empty storage, drains veins eagerly, and applies per-tap energy deduction after the free batch.
- Auto processor respects `AUTO_PROCESS_CATCHUP_MS`; ensure callers invoke `runAutoProcess` at most once per tick to prevent double-counting.
- Avoid repeated radar scans within a blocked state; always inspect `radarBlock(state)` before invoking `scanVein`, since `limit` takes priority over `energy` hints.
- Season tick is intentionally coarse and idempotent; rely on `MAX(ran_at)` and `INSERT OR IGNORE` patterns rather than polling faster.
- Use the `rank` array once per broadcast; do not re-query factions on every client callback.
- Telegram-style incremental progress in `trackProgress` should be called with consistent `prev`/`next` snapshots so pooled deltas stay non-negative.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and where they originate:
- Storage appears to keep ore but the display does not increase: `applyTapCredited` returns empty drops when storage is full. Check capacity, `storageUsed`, and consumption via smelt or teleport.
- Autotap drains energy unexpectedly beyond expectations: free taps up to `BASE_AUTOTAP_RATE × seconds` cost nothing; only excess speed is paid, but offline compensation still accumulates energy first. Verify `OFFLINE_AUTOTAP_CAP_MS` and `AUTOTAP_ENERGY`.
- Teleport fails silently: `sendOre` requires finite amount, remaining storage, and enough accrued energy; all failures return `null`.
- Auto processor stops unexpectedly: the routine breaks when `autoProcess` is `null`, when `pickAuto` returns `null`, or when inventory falls below `PROCESS_BATCH`. Confirm the chosen mode and stock.
- Scanning does nothing: verify `radarBlock` results (`limit`, `energy`, or `spots`) and confirm radar level before enabling auto-scan.
- Enhancer merge fails silently: ensure both enhancers exist, are free, have the same type and level, and are not at `MAX_ENHANCER_LEVEL`.
- Command progress stays flat: confirm the command was accepted, check the key returned by `poolKey(command)`, and verify that the corresponding counter advanced in the same transition.
- Contract shows incomplete despite meeting a raw count: `contractProgress` uses capped daily counters plus `commandsClaimed × DAILY_CONTRACT_TARGETS.deposit` for deposit.
- Season ranking empty while expecting placement: `ranking()` returns an empty array while `season.state === 'pending'`. Wait until after the first Chip War.
- Live feed not refreshing: inspect socket `readyState` inside `broadcast` and client retry logic; malformed server JSON is dropped silently by the client parser.
- Desant token rejected by the second game: verify both `.` parts exist, the signature length matches, and the base64url body decodes to valid JSON.

**Section sources**
- [base.ts:40-157](../../../shared/src/sim/base.ts#L40-L157)
- [processor.ts:40-81](../../../shared/src/sim/processor.ts#L40-L81)
- [commands.ts:40-118](../../../shared/src/sim/commands.ts#L40-L118)
- [veins.ts:40-110](../../../shared/src/sim/veins.ts#L40-L110)
- [enhancers.ts:40-83](../../../shared/src/sim/enhancers.ts#L40-L83)
- [season.ts:25-45](../../../apps/server/src/season.ts#L25-L45)
- [ws.ts:8-15](../../../apps/server/src/ws.ts#L8-L15)
- [desant.ts:44-76](../../../apps/server/src/desant.ts#L44-L76)

## Conclusion
Novus-9’s core session is an interconnected chain: tap and roll ore into limited storage, spend resources to build structures and improve enhancers, process ore toward goals, claim daily contracts, and funnel energy-rich ore into faction pots just before the daily Chip War. The season state machine aggregates pots into scores, ranks factions deterministically, and delivers a signed desant token summarizing outcomes. Servers broadcast season changes minimally, letting clients reconnect gracefully and refresh UI. Understanding these boundaries—storage, energy, build timers, deposit windows, command TTL, season milestones, and megavein activity—makes the whole system predictable even during long offline periods.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Typical player walkthrough
A typical session follows this arc:
1. Launch and observe veins; let autotap gather basic ore until storage nears capacity.
2. Tap veins until a new ore level opens, complete its quota, and schedule drill installation.
3. Build storage and reactor to raise throughput and energy capacity.
4. Start processor auto or initiate manual processing to obtain enhancers.
5. Merge unequipped enhancers and equip them into unlocked drill slots.
6. Use radar to discover big and colored veins; enable auto-scan after unlocking the required radar level.
7. During the deposit window, send ore through teleport to fill the faction pot.
8. Watch the live feed for Chip Wars, see rankings move, and collect the updated desant token from the profile screen.

**Section sources**
- [mining.md:1-94](../../../docs/players/mining.md#L1-L94)
- [base.md:1-114](../../../docs/players/base.md#L1-L114)
- [faction.md:1-74](../../../docs/players/faction.md#L1-L74)

### Integration notes: ticker to client store.live
- Server schedules season ticks and pushes `{ type: 'chipwar', ranking }` through the hub only when a Chip War ran or the season ended.
- Client listens to `/ws`, parses messages, dispatches `novus:live`, and invokes the provided `onChipWar` callback.
- Client stores the latest ranking locally; use the event to invalidate and reload ranked views rather than polling.
- Reconnection is automatic where the client wrapper handles retries; the server-side hub exposes `broadcast` and a stable no-op `add` for future expansion.
- Because the hub persists the raw `ws` socket set, clients must close old connections to prevent memory leaks after navigation or tab switches.

**Section sources**
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)