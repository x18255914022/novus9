---
title: "Megavein, Daily Contracts & Special Events"
source: qoder-repowiki
slug: "shared-sim-special-events"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Megavein, Daily Contracts & Special Events

<cite>
**Referenced Files in This Document**
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [types.ts](../../../shared/src/types.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [config.ts](../../../shared/src/config.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [megavein.test.ts](../../../shared/test/megavein.test.ts)
- [daily.test.ts](../../../shared/test/daily.test.ts)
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

This document describes two closely related scheduled behaviors in the shared simulation layer:

1. **Megavein special events**, a short-lived mining bonus created by accumulated manual tapping rather than by individual ore rolls. It grants guaranteed base-color drops, has its own tap budget and miss tolerance, and is displayed on the radar as a separate golden vein.
2. **Daily contracts**, a persistent daily goal system that generates mine, process, and deposit targets based on drill level, tracks progress through counters, and rewards completion with energy, rare ore, contribution, and streak bonuses.

The megavein is not an ordinary vein: it lives in `PlayerState.megaVein`, has its own spawn chance formula, and uses separate hit, miss, and settlement logic. The daily subsystem lives under `DailyState` and never reads or mutates `megaVein`. Understanding this separation matters because both systems appear during tapping but affect completely different counters. Megavein drops go through credited ore accounting; daily progress advances through `mined`, `processed`, `deposited`, and `commandsClaimed`.

## Project Structure

The relevant implementation is split between pure shared simulation functions, types, client-side optimistic simulation, and the authoritative server route:

| Responsibility | File | Notes |
| --- | --- | --- |
| Megavein creation, spawning, hit, miss, settlement | `shared/src/sim/megavein.ts` | Pure functions reused by client and server |
| Free asteroid spot enumeration | `shared/src/sim/veins.ts` | Supplies allowed spots to `createMegaVein` |
| Player state construction | `shared/src/sim/state.ts` | Initializes `megaVein: null` and `daily: createDailyState(...)` |
| Daily state, contracts, rollover, streak | `shared/src/sim/daily.ts` | Deterministic generation from `drill`; no RNG |
| Public types including `MegaVein` and `DailyState` | `shared/src/types.ts` | Shared interface surface |
| Drop accounting and storage-aware crediting | `shared/src/sim/mining.ts` | `addDropsCredited` is reused by megavein hits |
| Configuration constants | `shared/src/config.ts` | TTL ranges, reward rates, quotas, thresholds |
| Client tap queue and optimistic simulation | `apps/client/src/store.ts` | Fast local prediction before server confirmation |
| Radar and megavein rendering | `apps/client/src/scenes/MineScene.ts` | Golden ring over the correct asteroid spot |
| Authoritative mine loop | `apps/server/src/app.ts` | Validates batch size, applies megavein first, then veins |

```mermaid
graph TB
  subgraph "Shared simulation"
    Types["types.ts"]
    Config["config.ts"]
    Mining["mining.ts"]
    Veins["sim/veins.ts"]
    StateMod["sim/state.ts"]
    Mega["sim/megavein.ts"]
    Daily["sim/daily.ts"]
  end

  subgraph "Client"
    Store["client/store.ts"]
    Scene["client/scenes/MineScene.ts"]
  end

  subgraph "Server"
    App["server/app.ts"]
  end

  Mega --> Types
  Mega --> Config
  Mega --> Mining
  Mega --> Veins
  StateMod --> Types
  StateMod --> Mining
  StateMod --> Daily
  Daily --> Types
  Daily --> Config
  Daily --> Mining
  Daily --> Veins
  Store --> Types
  Store --> Mega
  Store --> Daily
  Scene --> Types
  App --> Mega
  App --> Daily
  App --> Mining
  Scene --> Store
  Store --> App
  App --> Store
```

**Diagram sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-100](../../../shared/src/sim/veins.ts#L1-L100)

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

## Core Components

### Megavein probability window and activation check

`rollMegaVein(state, taps, rng, now, newId)` is the per-batch entry point for megavein spawning. Its cumulative model accepts the player's accumulated tap count so the probability can be applied consistently across an entire request rather than per tap. Allowed asteroid positions come directly from `freeVeinSpots(state)`, whose size depends on the asteroid's node geometry and currently occupied regular veins. The old design accepted an explicit `spotCount`; callers must no longer supply one.

The function returns immediately without mutation when:

- A megavein already exists on `state.megaVein`.
- `taps <= 0`.
- `rng.next()` fails against `megaVeinSpawnChance(taps)`.
- `freeVeinSpots(state)` returns an empty array.

When successful, it constructs a fresh `MegaVein` through `createMegaVein(rng, now, newId(), spots)`, which assigns:

- A random tap budget between `MEGA_VEIN_MIN_TAPS` and `MEGA_VEIN_MAX_TAPS`.
- A `spot` chosen from the provided `allowedSpots` array.
- `spawnAt` equal to `now`.
- `expiresAt` equal to `now + MEGA_VEIN_TTL_MS`.
- `tapsLeft` and `maxTaps` equal to the randomly chosen budget.
- `hp` and `maxHp` equal to `MEGA_VEIN_HP`.

The probability behavior comes from `megaVeinSpawnChance(taps)`, which implements the cumulative window `1 - (1 - p)^taps` using `MEGA_VEIN_SPAWN_CHANCE`. Zero taps always return zero probability. Tests verify near-zero probability at one tap, substantial probability after hundreds of taps, monotonic growth across the tested range, rejection when a live megavein exists, and safe placement on a free asteroid node even when ordinary veins occupy other spots. If every asteroid node is taken, `rollMegaVein` returns the original state instead of throwing.

The key behavioral change visible to consumers is that `rollMegaVein` no longer takes `spotCount`. Spot selection moved into this module via `freeVeinSpots(state)`, so the only public way to derive allowed places remains the rolled state object.

```mermaid
flowchart TD
  Start(["rollMegaVein"]) --> HasVein{"state.megaVein present?"}
  HasVein -->|Yes| ReturnOriginal["Return unchanged state"]
  HasVein -->|No| TapsOk{"taps > 0?"}
  TapsOk -->|No| ReturnOriginal
  TapsOk -->|Yes| RollChance{"rng.next()<br/>megaVeinSpawnChance(taps)?"}
  RollChance -->|No| ReturnOriginal
  RollChance -->|Yes| AllowedSpots["freeVeinSpots(state)"]
  AllowedSpots --> HasSpot{"spots.length > 0?"}
  HasSpot -->|No| ReturnOriginal
  HasSpot -->|Yes| Create["createMegaVein(rng, now,<br/>newId(), spots)"]
  Create --> SetMegaVein["Return { ...state, megaVein: created }"]
```

**Diagram sources**
- [megavein.ts:71-86](../../../shared/src/sim/megavein.ts#L71-L86)
- [megavein.ts:22-60](../../../shared/src/sim/megavein.ts#L22-L60)
- [megavein.test.ts:110-143](../../../shared/test/megavein.test.ts#L110-L143)

**Section sources**
- [megavein.ts:22-86](../../../shared/src/sim/megavein.ts#L22-L86)
- [megavein.test.ts:110-143](../../../shared/test/megavein.test.ts#L110-L143)

### MegaVein lifetime helpers and miss resolution

`megaVeinActive(vein, now)` is the single source of truth for whether a megavein may still participate in gameplay. Its four independent conditions are:

| Condition | Meaning | Failure result |
| --- | --- | --- |
| `!!vein` | A megavein object exists | Treated as inactive |
| `now < vein.expiresAt` | Event TTL has not passed | Inactive |
| `vein.tapsLeft > 0` | Remaining attack taps remain | Inactive |
| `vein.hp > 0` | Misses have not destroyed it | Inactive |

It is used in megavein hit resolution, server mine-loop decisions, client optimistic drop application, and the client path that decides whether a non-mega miss should also decrement megavein HP.

`settleMegaVein(state, now)` performs the corresponding cleanup path. If there is no megavein or the event is still active, the original state is returned. Otherwise it copies the state with `megaVein` set to `null`. Settlement is therefore idempotent and removes the event exactly once any failure reason becomes true.

`applyMegaHit(state, now)` grants the megavein bonus and consumes one tap budget. It returns the explicit shape `{ state, drops }`:

- No megavein or inactive megavein returns the original state and an empty `drops` array.
- Drops are produced by `megaVeinDrops(state)`, which maps one `TapDrop` per `BASE_COLORS` entry using `megaVeinAmount(drill)` and `megaVeinLevel(drill)`.
- No rare-ore drop is included.
- Credits flow through `addDropsCredited(state, ...)`, so stored amounts respect current storage capacity.
- `tapsLeft` is decremented.
- `tapsLeft` reaching zero or below replaces `megaVein` with `null`.
- Otherwise the updated vein retains its reduced `tapsLeft`.

`applyMegaMiss(state, now)` models a regular tap landing next to the active megavein instead of hitting it. It returns `state` unchanged when there is no megavein or it is inactive, subtracts one from `hp`, removes the megavein entirely when `hp` reaches zero, otherwise returns a shallow copy with the reduced `hp`. Unlike the hit path, miss resolution does not touch ore counts, energy, commands, or contracts. Tests confirm that `MEGA_VEIN_HP - 1` misses reduce `hp` one by one and that the following final miss clears `megaVein` completely.

```mermaid
flowchart TD
  HitStart(["applyMegaHit"]) --> Active{"vein exists and<br/>is active?"}
  Active -->|No| Empty["Return { state, drops: [] }"]
  Active -->|Yes| Credited["addDropsCredited(<br/>current stock, base drops)"]
  Credited --> Decrement["tapsLeft -= 1"]
  Decrement --> AnyLeft{"tapsLeft > 0?"}
  AnyLeft -->|Yes| Keep["Keep vein with reduced tapsLeft"]
  AnyLeft -->|No| Remove["Set megaVein to null"]
  Keep --> ReturnResult["Return { state, drops }"]
  Remove --> ReturnResult

  MissStart(["applyMegaMiss"]) --> ActiveMiss{"vein exists and<br/>is active?"}
  ActiveMiss -->|No| ReturnState["Return state unchanged"]
  ActiveMiss -->|Yes| Subtract{"hp > 0?"}
  Subtract -->|Yes| Copy["Copy state with hp - 1"]
  Subtract -->|No| Clear["Set megaVein to null"]
```

**Diagram sources**
- [megavein.ts:22-26](../../../shared/src/sim/megavein.ts#L22-L26)
- [megavein.ts:61-102](../../../shared/src/sim/megavein.ts#L61-L102)
- [mining.ts:126-143](../../../shared/src/sim/mining.ts#L126-L143)

**Section sources**
- [megavein.ts:22-102](../../../shared/src/sim/megavein.ts#L22-L102)
- [mining.ts:126-143](../../../shared/src/sim/mining.ts#L126-L143)
- [megavein.test.ts:57-79](../../../shared/test/megavein.test.ts#L57-L79)

### MegaVein and PlayerState interaction

`MegaVein` is defined in `shared/src/types.ts` and stores both transient gameplay values (`id`, `spot`, `tapsLeft`, `hp`) and durability-related metadata (`spawnAt`, `expiresAt`, `maxTaps`, `maxHp`). `PlayerState.megaVein` is optional and begins as `null` through `createPlayerState`.

Important structural facts:

- `megaVein` sits alongside `veins`, `daily`, `processed`, `deposited`, `radar`, `stock`, and other tracking fields in `PlayerState`.
- It is separate from ordinary `Vein[]` entries; `rollMegaVein` uses `freeVeinSpots(state)` specifically to avoid colliding with regular veins.
- It is separate from `DailyState`; contract progress never changes megavein state and vice versa.
- `radar` is distinct from the megavein. The radar selects ordinary veins; the megavein is drawn through its own `spot` index after spawning.
- The radar field is a scalar indicating radar level, while `veins` is the full list of discovered ordinary veins.

```mermaid
erDiagram
  PLAYER_STATE {
    string id
    number drill
    record mined
    record stock
    number processed
    number deposited
    number radar
    Vein[] veins
    MegaVein mega_vein
    DailyState daily
  }

  MEGA_VEIN {
    string id
    number spot
    number spawnAt
    number expiresAt
    number tapsLeft
    number maxTaps
    number hp
    number maxHp
  }

  DAILY_STATE {
    number day
    number taps
    number mined
    number processed
    number deposited
    number commandsClaimed
    int streak
    number lastCompletedDay
    DailyContract[] contracts
  }

  PLAYER_STATE ||--o| MEGA_VEIN : "optional single instance"
  PLAYER_STATE ||--|| DAILY_STATE : "one daily bucket"
  PLAYER_STATE ||--o{ VEIN : "contains"
```

**Diagram sources**
- [types.ts:63-134](../../../shared/src/types.ts#L63-L134)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

**Section sources**
- [types.ts:63-134](../../../shared/src/types.ts#L63-L134)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

### DailyState fields and deterministic lifecycle

`DailyState` begins with seven numeric counters, one command claim counter, an initialized contract array, a streak value, and a `lastCompletedDay` sentinel. `createDailyState(now, drill)` initializes all of them deterministically with no RNG involvement.

| Field | Initial role | Change rule |
| --- | --- | --- |
| `day` | Integer day computed from `now / DAY_MS` | Set by `rolloverDaily` on cross-day settlement |
| `taps` | Session tap meter used by yield tiers | Incremented elsewhere in the simulation pipeline |
| `mined` | Mine contract progress | Accumulated by mining paths |
| `processed` | Process contract progress | Accumulated by processing paths |
| `deposited` | Deposit contract progress | Accumulated by deposit paths |
| `commandsClaimed` | Counts orders claimed toward deposit target | Incremented by command acceptance |
| `contracts` | Three `DailyContractKind` entries | Regenerated from `drill` on rollover |
| `streak` | Consecutive completed days | Reset or incremented by `claimDailyContract` |
| `lastCompletedDay` | Day of previous full completion | Updated when all contracts are claimed |

Contract generation depends only on `drill`. Each generated array contains exactly three entries:

| Index | `kind` | Target derivation | Reward triple source |
| --- | --- | --- | --- |
| 0 | `mine` | Indexed by `drill` clamped within `MAX_DRILL_LEVEL - 1` | `DAILY_REWARDS.mine` |
| 1 | `process` | Indexed by `drill` clamped within `MAX_DRILL_LEVEL - 1` | `DAILY_REWARDS.process` |
| 2 | `deposit` | Flat `DAILY_CONTRACT_TARGETS.deposit` | `DAILY_REWARDS.deposit` |

Each `DailyContract` carries `rewardEnergy`, `rewardRare`, and `rewardContribution`, plus `target` and `claimed`. Progress computation distinguishes contract kinds:

- `mine` compares `contract.target` against `state.daily.mined`.
- `process` compares against `state.daily.processed`.
- `deposit` combines `state.daily.deposited` with `state.daily.commandsClaimed * DAILY_CONTRACT_TARGETS.deposit`.

The combined deposit formula means accepting orders can partially close or fully complete the deposit contract without any actual ore deposits yet occurring. That matches the intended design, because command claims contribute progress and contribute toward the same economy objective.

`quotaLevel(state)` caps progress display at drill-derived `1..5`, while `generateContracts` uses `Math.max(0, Math.min(drill, MAX_DRILL_LEVEL - 1))` to clamp target indexing. These helpers intentionally differ: the display level prevents undefined array access during UI rendering, whereas target selection maps directly to the configured drilling curve.

**Section sources**
- [daily.ts:11-33](../../../shared/src/sim/daily.ts#L11-L33)
- [daily.ts:34-49](../../../shared/src/sim/daily.ts#L34-L49)
- [types.ts:12-31](../../../shared/src/types.ts#L12-L31)
- [daily.test.ts:18-51](../../../shared/test/daily.test.ts#L18-L51)

### Rollover, streak decay, and last-completed day semantics

`rolloverDaily(state, now)` is a no-op when the current daily `day` equals the computed day. Otherwise it returns a new state with:

- `daily.day` updated.
- All per-day counters reset: `taps`, `mined`, `processed`, `deposited`, `commandsClaimed`.
- A brand-new `contracts` array regenerated from `state.drill`.
- `streak` and `lastCompletedDay` left untouched unless later changed by contract claims.

Streak decay therefore happens conceptually through comparison rather than through an explicit subtraction operation. When a new day arrives:

1. If the player completes all three contracts that day, `lastCompletedDay` becomes that day.
2. On the next day, claiming completes again only if `lastCompletedDay === next.daily.day - 1`; otherwise streak becomes `1`.
3. Skipping multiple days keeps failing that equality check until the next full completion resumes the series from `1`.

The test verifies that rollover resets counters but preserves the pre-existing streak, that missing one day resets the series before starting again from `1`, that completing all contracts on the day after day 5 produces streak `1`, that completing on successive days reaches the configured `DAILY_STREAK_DAYS`, and that the seventh-day milestone adds the extra rare ore and contribution on top of the regular all-contract reward.

### Relationship between daily limits and quota caps

Daily limits and quota caps serve different purposes and should not be conflated:

| Mechanism | Purpose | Governing location |
| --- | --- | --- |
| Daily session yield tiers | Scales rare-drop chance across a day's worth of reactor sessions | `sessionTaps` and `dailyYield` |
| Contract targets | Boundaries a player must reach to claim rewards | `generateContracts` and `contractProgress` |
| Quota thresholds | Determine whether drill upgrades are available | `quotaFor`, re-exported from `daily.ts` |
| `MIN_COMMAND_REWARD_CONTRIBUTION` and command rates | Bound command contributions | Server command subsystem |
| Storage capacity | Bounds how much ore can be added per credited operation | `mining.ts` |

`sessionTaps(state)` derives session boundary size from reactor capacity and session share, while `dailyYield(state)` returns `1`, `0.5`, or `0.25` based on multiples of that boundary. Those multipliers affect random outcomes such as rare ore in ordinary tapping. They do not prevent megavein drops from being granted, because `applyMegaHit` does not consult `dailyYield`.

Quota caps influence drill progression and display-safe reporting. They are read by `quotaFor`, re-exported from `daily.ts`, and used by quota checking in the mining layer. Contract targets grow with drill level, so higher drill levels require more activity before rewards can be claimed. However, completing a megavein hit does not by itself advance the daily counters needed to claim those contracts, since megavein drops go through credited ore accounting rather than through the ordinary mine/processed/deposited counters.

**Section sources**
- [daily.ts:34-69](../../../shared/src/sim/daily.ts#L34-L69)
- [daily.ts:11-49](../../../shared/src/sim/daily.ts#L11-L49)
- [daily.test.ts:18-51](../../../shared/test/daily.test.ts#L18-L51)

### Examples and verified return shapes

#### Example: rolling, activating, and settling a megavein

```text
const next = rollMegaVein(player(), taps, rng, now, () => 'm1');
if (next.megaVein) {
  const hit = applyMegaHit(next, now);
  // Use hit.drops and handle hit.state accordingly
}
const settled = settleMegaVein(finalState, now);
```

Expected return shapes:

| Expression | Return type | Content |
| --- | --- | --- |
| `rollMegaVein(...)` | `PlayerState` | Original state when spawn failed; new state with `megaVein` on success |
| `applyMegaHit(state, now)` | `{ state: PlayerState; drops: TapDrop[] }` | Stock changes plus possibly cleared `megaVein` |
| `applyMegaMiss(state, now)` | `PlayerState` | Updated or unchanged `megaVein.hp`, or `null` |
| `settleMegaVein(state, now)` | `PlayerState` | Original when active; `megaVein: null` after expiration or destruction |
| `megaVeinActive(vein, now)` | `boolean` | Combined alive check used throughout the pipeline |

Edge cases covered by tests include four base drops when the megavein has remaining taps, stock increases for every color, removal of the megavein after its final accepted tap, non-mutation when the megavein is expired, monotonic spawn probability, prevention of spawning a second megavein while one is alive, safe spot placement away from ordinary veins, and refusal to spawn when all asteroid nodes are occupied.

#### Example: advancing daily contracts

There is no helper named `updateDailyContracts` in this repository. The documented workflow composes the concrete operations exported by `daily.ts`:

| Operation | Return type | Meaning |
| --- | --- | --- |
| `createDailyState(now, drill)` | `DailyState` | Fresh daily bucket |
| `generateContracts(drill)` | `DailyContract[]` | New contract array |
| `claimDailyContract(state, kind)` | `PlayerState \| null` | Claimed state, or `null` if nothing changed |
| `rolloverDaily(state, now)` | `PlayerState` | Always returns a `PlayerState` |
| `contractProgress(state, contract)` | `number` | Progress clamped to `target` |
| `sessionTaps(state)` | `number` | Session tap boundary used by yield tiers |
| `dailyYield(state)` | `number` | Current session multiplier |
| `quotaLevel(state)` | `1..5` | Display-safe drill-derived level |
| `dayOf(now)` | `number` | Integer day used by rollover decisions |

A realistic sequence looks like:

1. Call `rolloverDaily(state, now)` during authoritative state settlement.
2. Read `dailyYield(state)` to determine session scaling for ordinary taps.
3. After mining or processing updates `mined`/`processed`/`deposited`/`commandsClaimed`, call `contractProgress` for display and `claimDailyContract` for rewards.
4. When all contracts are claimed, expect streak and possible streak milestone reward to change.
5. Repeat the same claim call on the same unclaimed contract; the implementation returns `null` and leaves state unchanged.

A realistic claim sequence is expressed in the test helper `claimAll(...)`, which calls `claimDailyContract` three times in order for mine, process, and deposit. The first two calls mark their respective contracts claimed, while the third detects that `every((c) => c.claimed)` became true and additionally adds the all-daily energy bonus, updates streak and `lastCompletedDay`, and applies the streak milestone bonus when `streak % DAILY_STREAK_DAYS === 0`.

**Section sources**
- [daily.ts:11-101](../../../shared/src/sim/daily.ts#L11-L101)
- [megavein.ts:88-102](../../../shared/src/sim/megavein.ts#L88-L102)
- [megavein.test.ts:34-147](../../../shared/test/megavein.test.ts#L34-L147)
- [daily.test.ts:24-85](../../../shared/test/daily.test.ts#L24-L85)

### Client radar, megavein rendering, and optimistic updates

The client stores `PlayerState` and maintains an optimistic tap queue. For megaveins, its responsibilities are:

| Layer | Responsibility |
| --- | --- |
| `Store.tap` | Optimistically simulate credited drops, push pending outcome, and schedule flush |
| `Store.withPending` | Reapply confirmed megavein hits and missed-tap HP reduction when server state arrives |
| `MineScene.syncMegaVein` | Destroy stale megavein visuals and draw a golden ring around the megavein's `spot` |
| `MineScene.update` | Render countdown labels so users see shrinking HP, taps, and TTL |
| `asteroidBody.ts` | Calculate megavein hit and core radii from `vein.spot` and `veinRadius` |
| Server `/api/mine` | Validate batch size, apply megavein hits before ordinary veins, and return authoritative state |

The client's optimistic replay validates `megaVeinActive(next.megaVein, serverNow())` before simulating hit and miss effects. Claims about megavein hits must sum to the total requested batch size; otherwise the server rejects the request. The scene passes `x`, `y`, `spot`, `hp`, and `tapsLeft` into a canvas dataset so diagnostic tooling can correlate DOM events with simulation state.

```mermaid
sequenceDiagram
  participant User as "Player"
  participant Scene as "MineScene"
  participant Store as "Store"
  participant Api as "/api/mine"
  participant Rules as "megavein.ts / mining.ts"
  participant Response as "Authoritative state"

  User->>Scene: click megavein circle
  Scene->>Store: tap(mega = true)
  Store->>Store: optimistic credited drops
  Store->>Store: pending.push
  Store->>Api: POST { taps, megaHits }
  Api->>Rules: megaVeinActive(vein, now)
  Rules-->>Api: true/false
  Api->>Rules: applyMegaHit(state, now)
  Rules-->>Api: { state, drops }
  Api-->>Response: updated state and serverTime
  Response->>Store: withPending(skip)
  Store->>Store: reconcile tapsLeft and dropped drops
  Store-->>Scene: new state for syncMegaVein
  Scene->>Scene: draw or remove golden ring
```

**Diagram sources**
- [store.ts:1-200](../../../apps/client/src/store.ts#L1-L200)
- [MineScene.ts:1-200](../../../apps/client/src/scenes/MineScene.ts#L1-L200)
- [megavein.ts:88-102](../../../shared/src/sim/megavein.ts#L88-L102)

**Section sources**
- [store.ts:1-200](../../../apps/client/src/store.ts#L1-L200)
- [MineScene.ts:1-200](../../../apps/client/src/scenes/MineScene.ts#L1-L200)
- [app.ts:1-200](../../../apps/server/src/app.ts#L1-L200)

## Dependency Analysis

```mermaid
graph LR
  Config["config.ts"]
  Types["types.ts"]
  Mining["mining.ts"]
  Veins["sim/veins.ts"]
  State["sim/state.ts"]
  Mega["sim/megavein.ts"]
  Daily["sim/daily.ts"]
  ClientStore["client/store.ts"]
  Scene["client/scenes/MineScene.ts"]
  ServerApp["server/app.ts"]

  Config --> Types
  Config --> Mega
  Config --> Daily
  Config --> Mining
  Types --> State
  Types --> Mega
  Types --> Daily
  Types --> Mining
  Veins --> Mega
  Mining --> Mega
  State --> Daily
  State --> Mining
  State --> Mega
  Mega --> ClientStore
  Daily --> ClientStore
  Mining --> ClientStore
  ClientStore --> Scene
  Mega --> ServerApp
  Daily --> ServerApp
  Mining --> ServerApp
```

**Diagram sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-100](../../../shared/src/sim/veins.ts#L1-L100)

Coupling observations:

- `megavein.ts` depends on `mining.ts` only for `addDropsCredited`, not for ordinary tapping logic. It also imports `freeVeinSpots` from `sim/veins.ts` to obtain the asteroid's free spots, removing the former caller responsibility for `spotCount`.
- `daily.ts` imports `oreKey` from `mining.ts` because deposit progress can involve command-derived ore keys. It re-exports `quotaFor` and `REACTOR_CAPACITY` for consumer convenience but does not import megavein code.
- `state.ts` wires `megaVein: null` and `daily: createDailyState(...)` together, keeping lifecycle initialization centralized.
- The server imports megavein and daily helpers directly, so game rules are shared rather than duplicated.
- The client imports `megaVeinActive` and `megaVeinDrops` for optimistic behavior, matching the server's public API surface.

Potential circular concerns are minimal: configuration and types are leaf dependencies; `state.ts` is built from `daily.ts`, `mining.ts`, and `veins`; `megavein.ts` and `daily.ts` do not import each other.

**Section sources**
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-100](../../../shared/src/sim/veins.ts#L1-L100)

## Performance Considerations

Megavein and daily systems are both lightweight, but their costs appear at different points:

| Function | Cost characteristic | Primary concern |
| --- | --- | --- |
| `megaVeinSpawnChance` | Constant logarithmic-style expression | Negligible |
| `rollMegaVein` | Calls `freeVeinSpots` once per batch | Only notable if the vein scan touches many large arrays frequently |
| `createMegaVein` | Allocates one small object and chooses a spot | Constant per successful spawn |
| `megaVeinActive` | Four constant-time comparisons | Safe to call per tap because it is cheap |
| `applyMegaHit` | Iterates `BASE_COLORS` and applies up to four credited drops | Bounded by constant drop count |
| `applyMegaMiss` | Constant-time copy or removal | Cheap |
| `generateContracts` | Constant-size array construction | Negligible |
| `contractProgress` | Constant per contract branch | Runs once per displayed contract |
| `claimDailyContract` | Iterates the fixed three-contract list | Small constant cost |
| `rolloverDaily` | Generates three contracts and copies the daily object | Called only during settlement |

Optimization opportunities are limited by the small constant sizes involved. More valuable work lies outside these files: avoid recomputing megavein activation more often than necessary inside heavy loops, cache display-safe quota-level values when iterating large lists of contracts, ensure settlement runs once per authoritative state load rather than every render frame, and treat megavein and daily objects as immutable snapshots because both modules already follow that pattern.

[No sources needed since this section provides general guidance derived from analyzed implementations]

## Troubleshooting Guide

### `rollMegaVein` no longer accepts `spotCount`

If TypeScript errors mention `rollMegaVein` receiving an unexpected argument, the signature has changed. The function is declared as `rollMegaVein(state: PlayerState, taps: number, rng: Rng, now: number, newId: () => string): PlayerState`. There is no fourth `spotCount` parameter; spot enumeration moved into this file via `freeVeinSpots(state)`.

Callers that previously passed a manually computed node count must stop doing so. `createMegaVein` still needs the allowed spots, and that value is now supplied internally as `freeVeinSpots(state)`. Consumers cannot pass their own spot list through `rollMegaVein` anymore; if custom placement logic is required, call `createMegaVein(rng, now, id, allowedSpots)` directly with the desired `allowedSpots` array.

Known constraints of the new design:

- `freeVeinSpots(state)` reflects the asteroid's currently occupied spots and excludes ordinary veins.
- An asteroid with no free nodes causes `rollMegaVein` to return the original state without throwing.
- `createMegaVein` bounds the random index to `Math.min(allowedSpots.length - 1, ...)`, but callers should still rely on the early return when `spots.length === 0`.

### Megavein bonuses stack incorrectly across sessions

Symptoms include duplicate ore counts, double megavein visuals, or clients showing a megavein whose `tapsLeft` does not match the server.

Likely causes and resolutions:

1. **Client optimistic replay ran twice.** The client uses `skipPending` when applying the server response so that already acknowledged megavein hits are not reapplied. Verify that every network response path uses `withPending(data.player, skipPending)` rather than iterating all pending taps unconditionally.
2. **Client and server time drifted.** The store computes megavein activation locally using `serverNow()`, while the server passes authoritative `now`. Bad clock drift can make a client show an expired megavein as alive or cause the server to reject later clicks. Always prefer the server's state after response arrival.
3. **Storage-full crediting looked like lost drops.** `addDropsCredited` returns only what fits. Clients should not assume `megaVeinDrops(state).length` always equals four. Compare `drop.drops.length` with expected length to distinguish "fully blocked" from "partially filled."
4. **Old megavein `id` reuse caused stale DOM elements.** The megavein `id` identifies a specific event. If the renderer did not destroy the old ring before drawing a new one, visuals can overlap. Use the ID comparison pattern shown in `MineScene.syncMegaVein`.
5. **Megavein rolled again while still active.** `rollMegaVein` guards against this by returning early when `state.megaVein` is non-null. If duplicates appeared, trace the caller to confirm it did not bypass `rollMegaVein` and assign a second megavein directly.
6. **Migration confusion caused by the removed parameter.** Legacy save data containing stale megavein positions is unrelated to `spotCount`. A migration step that rewrites old `MegaVein` values should preserve `id`, `spot`, and timestamps rather than attempting to interpret a nonexistent spot-count value.

### Contracts not expiring because TTL logic lives in the server route but the contract shape is defined here

In this repository, the daily contract shape is intentionally free of an expiration timestamp. Each `DailyContract` records only `kind`, `target`, `claimed`, and reward triples. Expiration for other order-like content belongs to the command system's `Command.expiresAt` field, which is a distinct type defined in `types.ts`.

If contract behavior appears permanent:

1. Confirm whether the observed content is a `DailyContract` or a `Command`. Commands carry `expiresAt`; daily contracts do not.
2. Remember that daily contracts expire implicitly through `rolloverDaily`, which replaces `contracts` with a fresh array every day.
3. Check that rollover is called from authoritative settlement during state persistence rather than only in client-side code.
4. If a developer wants explicit contract TTLs, add a dedicated field to `DailyContract` and guard `claimDailyContract` against it. Adding the field requires updating `createDailyState`, `generateContracts`, rollover regeneration, and existing tests.

### Streak increments happening more than once per day

The intended design gives one streak increment per consecutive full completion, not one increment per individually completed contract. Review these conditions:

1. The all-contracts bonus executes only when `next.daily.contracts.every((c) => c.claimed)` is true. If additional calls mutate `lastCompletedDay` or `energy` outside that block, they can duplicate the all-daily bonus.
2. Streak becomes `1` when `lastCompletedDay !== next.daily.day - 1`. If `lastCompletedDay` is written outside `claimDailyContract`, subsequent claims will continue from an incorrect baseline.
3. The seventh-day milestone is additive: it adds `DAILY_STREAK_RARE` and `DAILY_STREAK_CONTRIBUTION` on top of the regular completion reward. The test expects `10 + 30` contribution when the streak reaches the configured `DAILY_STREAK_DAYS`, so seeing a larger value usually means the milestone was applied more than once.
4. Do not confuse streak with `commandsClaimed`. Command claims raise deposit progress and may help complete the deposit contract sooner, but they do not extend the daily streak by themselves.
5. Because `rolloverDaily` resets counters but leaves streak and `lastCompletedDay` intact, streak persists across midnight until the next full completion determines whether it continues or resets.

### Megavein disappears too quickly or refuses to spawn

Check these conditions explicitly:

| Symptom | Likely cause | Where to inspect |
| --- | --- | --- |
| Megavein never appears | Spawn chance failed, `freeVeinSpots` empty, or batch had zero taps | `rollMegaVein` and associated tests |
| Megavein vanishes immediately | `now >= expiresAt` | `megaVeinActive` |
| Tap has no effect | `tapsLeft` reached zero | `applyMegaHit` |
| Missing taps destroy it too fast | Every miss subtracts one `hp` | `applyMegaMiss` |
| Drops are fewer than four | Storage capacity exceeded | `addDropsCredited` |
| Extra tap spent with no usable resource | Storage full prevented accepted resource addition | `applyMegaHit` credited path |

A useful debugging approach is to keep a stable RNG seed, assert the exact `tapsLeft` after each hit, and assert both stock counts and megavein presence after the final hit. The existing megavein tests cover deterministic creation, guaranteed base drops, tap exhaustion, miss destruction, expiration settlement, monotonic spawn probability, prevention of a second roll while alive, and safe free-node placement.

**Section sources**
- [megavein.ts:22-102](../../../shared/src/sim/megavein.ts#L22-L102)
- [megavein.test.ts:34-147](../../../shared/test/megavein.test.ts#L34-L147)
- [daily.ts:11-101](../../../shared/src/sim/daily.ts#L11-L101)
- [daily.test.ts:18-85](../../../shared/test/daily.test.ts#L18-L85)
- [store.ts:1-200](../../../apps/client/src/store.ts#L1-L200)
- [MineScene.ts:1-200](../../../apps/client/src/scenes/MineScene.ts#L1-L200)

## Conclusion

The megavein special event and daily contract system are two independent scheduled behaviors layered on top of ordinary mining:

- Megaveins are time-limited, RNG-triggered, and tap-resolved. Their lifecycle is governed by `rollMegaVein`, `megaVeinActive`, `applyMegaHit`, `applyMegaMiss`, and `settleMegaVein`, all operating on `PlayerState.megaVein`. `rollMegaVein` no longer takes `spotCount`; it delegates asteroid-spot selection to `freeVeinSpots(state)`, which enumerates the asteroid's free nodes and excludes normally occupied ones. They provide deterministic base-color ore, never rare drops, and interact with storage capacity through `addDropsCredited`.
- Daily contracts are purely deterministic counters derived from `DailyState`. They generate mine, process, and deposit targets based on drill level, allow partial credit from commands and deposits, and grant streak-related energy and rare-ore milestones only when all three contracts are claimed.
- Integration occurs through `PlayerState`, the client tap store, the radar-scene renderer, and the authoritative server mine loop. The clearest operational rule is that megavein hits consume priority tap budget and must be validated server-side, while daily counters advance through ordinary mining and command pathways.

For robust maintenance, treat megavein and daily updates as pure, immutable transformations. Keep their scopes separate, validate megavein hits through `megaVeinActive`, replay client predictions with explicit skip indices, resolve streak decisions only in the contract claim path, and prefer the authoritative server response whenever client optimism diverges from reality. The existing test suites provide reliable regression anchors for both systems.