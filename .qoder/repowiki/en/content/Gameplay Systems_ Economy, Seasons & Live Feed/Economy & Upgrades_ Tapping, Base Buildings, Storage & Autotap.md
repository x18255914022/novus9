# Economy & Upgrades: Tapping, Base Buildings, Storage & Autotap

<cite>
**Referenced Files in This Document**
- [shared/src/config.ts](file://shared/src/config.ts)
- [shared/src/sim/base.ts](file://shared/src/sim/base.ts)
- [shared/src/sim/mining.ts](file://shared/src/sim/mining.ts)
- [shared/src/sim/timers.ts](file://shared/src/sim/timers.ts)
- [shared/src/sim/state.ts](file://shared/src/sim/state.ts)
- [shared/src/sim/week.ts](file://shared/src/sim/week.ts)
- [shared/src/sim/megavein.ts](file://shared/src/sim/megavein.ts)
- [shared/src/types.ts](file://shared/src/types.ts)
- [shared/src/index.ts](file://shared/src/index.ts)
- [apps/server/src/app.ts](file://apps/server/src/app.ts)
- [apps/server/src/season.ts](file://apps/server/src/season.ts)
- [apps/server/src/seasonTick.ts](file://apps/server/src/seasonTick.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Weekly Microseason System](#weekly-microseason-system)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)
11. [Appendices](#appendices)

## Introduction
This document explains Novus‑9's economy and upgrade subsystem at the code level. It covers the core tapping loop, ore-level probability cascading through `rollOreLevel` and `rollTap`, crediting drops via `applyTapCredited`, autotap energy consumption governed by `autoTapRate`, storage capacity gating (`storageCapacity` / `storageUsed`), base building cost schedules, build timers, teleport send/receive behavior, route validation before delegation to shared simulation functions centralized in `@novus/shared`, and persistence inside `PlayerState.structures` and `buildReadyAt`.

Starting with commit c700b24c, the subsystem also incorporates the **Weekly Microseason system**: weekday-of-week helpers (`weekdayOf`, `colorDayOf`, `isRareDay`, `isSunday`), the Saturday 17:00 UTC anchor (`MICROSEASON_ANCHOR_MS`), per-day yield multipliers (`baseOreMultiplier`: color day ×2, Sunday +1.25 stacking), Friday rare-chance boost (`rareChanceMultiplier`: ×1.5), and winner contribution bonus on Sundays (`contributionMultiplier`: +25% for the winning faction). Every multiplier is consumed by passing a concrete `now` timestamp into the sim call, keeping deterministic offline computation safe while leaving legacy single-shot calls unaffected.

## Project Structure
The economy is implemented as a **server-authoritative simulation library** (`@novus/shared`) consumed by both client tests and server routes. All tunable balance constants live in `shared/src/config.ts`; all side-effecting gameplay logic lives in `sim/...`; the Express layer in `apps/server` only validates inputs, delegates to the library, and persists state. The new weekly calendar lives in `shared/src/sim/week.ts` and is pure — it has no access to `Date.now()` and can be called from anywhere with an explicit timestamp.

```mermaid
graph TB
  subgraph "Client"
    UI["UI layer<br/>displays HUD, tabs, screens"]
  end
  subgraph "Server"
    APP["express App<br/>app.ts"]
    SEASON["Chip War schedule<br/>season.ts"]
    TICK["chipwar tick<br/>seasonTick.ts"]
  end
  subgraph "Shared library @novus/shared"
    CFG["constants<br/>config.ts"]
    WEEK["weekly calendar<br/>week.ts"]
    SIM["simulation modules<br/>mining.ts, base.ts, timers.ts, state.ts, megavein.ts"]
  end
  DB[("SQLite / in-memory")]
  UI --> APP
  APP --> SEASON
  APP --> DB
  TICK --> SEASON
  SEASON --> DB
  SIM --> CFG
  SIM --> WEEK
  APP --> SIM
```

**Diagram sources**
- [apps/server/src/app.ts:1-100](file://apps/server/src/app.ts#L1-L100)
- [apps/server/src/season.ts:100-220](file://apps/server/src/season.ts#L100-L220)
- [apps/server/src/seasonTick.ts:1-27](file://apps/server/src/seasonTick.ts#L1-L27)
- [shared/src/index.ts:1-15](file://shared/src/index.ts#L1-L15)

**Section sources**
- [shared/src/index.ts:1-15](file://shared/src/index.ts#L1-L15)
- [shared/src/config.ts:1-200](file://shared/src/config.ts#L1-L200)
- [apps/server/src/app.ts:1-100](file://apps/server/src/app.ts#L1-L100)

## Core Components
- `rollOreLevel(state, rng)` — rolls an ore level using `LEVEL_BASE_CHANCE` cascading from drill + 1 down to 2; when nothing hits, level 1 is returned. `levelChance` applies `DRILL_LEVEL_BONUS` when the level equals the drill level and multiplies by `(1 + resonance * ENHANCER_RESONANCE_PER_LEVEL)` for drill + 1, clamped to 1.
- `rollTap(state, rng, veinColor?, yieldMul, now?)` — selects level either directly from the vein (drill + 1, no cascade) or via `rollOreLevel`, picks color, computes base amount via `tapPower`, and optionally adds a rare drop based on `rareChance` scaled by `yieldMul` and — when `now` is provided — by `rareChanceMultiplier(now)`. If `veinColor` is given, the base amount is multiplied by `baseOreMultiplier(color, now)` so that color days and Sundays apply to every hand tap. Without `now`, neither weekly multiplier is applied, preserving backward compatibility for batched offline ticks where the caller does not have a timestamp.
- `applyTapCredited(state, result)` — credits drops into `stock` and `mined` but returns only what actually fit. When storage is full it returns `{ state, drops: [] }` so the UI must not show "+N".
- `autoTapRate(state)` — returns base autotap speed plus flow enhancer and weapon bonuses; drives the per-tick autotap loop. In `applyAutoTaps`, the weekly calendar is not applied to base yields (offline taps use historical state timestamps); only manual taps and mega-vein strikes pass `now`.
- `storageCapacity(state)` / `storageUsed(state)` — read out of `STORAGE_CAPACITY` indexed by `structures.storage` and sum of `state.stock`, respectively. Gating happens in `applyTap`, `applyTapCredited`, and the autotap loop.
- Mega-vein drops call `megaVeinDrops(state, now)` which maps each base color with `amount * (now === undefined ? 1 : baseOreMultiplier(color, now))`, giving the same daily-color bonus as ordinary taps without ever touching `RARE_*`.

**Section sources**
- [shared/src/sim/mining.ts:20-194](file://shared/src/sim/mining.ts#L20-L194)
- [shared/src/sim/base.ts:1-147](file://shared/src/sim/base.ts#L1-L147)
- [shared/src/sim/megavein.ts:1-111](file://shared/src/sim/megavein.ts#L1-L111)

## Architecture Overview
The request path is strict validation → shared sim function → timer advancement → persistence.

```mermaid
sequenceDiagram
  participant Client as "Client"
  participant Express as "Express Router<br/>app.ts"
  participant Act as "act() wrapper<br/>actions.ts"
  participant Settle as "settle()<br/>actions.ts"
  participant Sim as "@novus/shared<br/>timers.ts / mining.ts"
  participant DB as "repo.save()"

  Client->>Express: POST /api/upgrade { structure }
  Express->>Express: verify structure id
  Express->>Act: act(req, res, applyFn)
  Act->>Settle: settle(load(...), now, rng, newId)
  Settle->>Sim: completeTimers / applyAutoTaps / rolloverDaily
  Sim-->>Settle: current PlayerState
  Act->>Sim: startBuild(state, target, now)
  Sim-->>Act: updated state or null
  Act->>DB: save(ctx.db, tracked)
  Act-->>Client: { player, serverTime }
```

**Diagram sources**
- [apps/server/src/app.ts:280-310](file://apps/server/src/app.ts#L280-L310)
- [apps/server/src/actions.ts:1-60](file://apps/server/src/actions.ts#L1-L60)

**Section sources**
- [apps/server/src/app.ts:250-365](file://apps/server/src/app.ts#L250-L365)
- [apps/server/src/actions.ts:1-60](file://apps/server/src/actions.ts#L1-L60)

## Detailed Component Analysis

### Tapping Loop and Probability Cascades
Ore-level selection uses a top-down cascade over `LEVEL_BASE_CHANCE`:
1. Start from the highest open level (`Math.min(drill + 1, ORE_LEVELS.length)`).
2. For each level ≥ 2, compare `rng.next()` against `levelChance`.
3. If no higher level succeeds, return level 1.

`levelChance` applies `DRILL_LEVEL_BONUS` when the level equals the drill level, and multiplies by `(1 + resonance * ENHANCER_RESONANCE_PER_LEVEL)` when the level is exactly one above the drill level, clamped to 1.

```mermaid
flowchart TD
  Start(["rollTap(entry)"]) --> DetermineLevel{"veinColor provided?"}
  DetermineLevel -->|Yes| UseVein["Use min(drill+1, 5) as level<br/>and vein color"]
  DetermineLevel -->|No| Cascade["loop level = top..2<br/>check levelChance"]
  Cascade --> Found{"Any hit?"}
  Found -->|Yes| UseLevel["Return that OreLevel"]
  Found -->|No| Level1["Return 1"]
  UseVein --> PickBase["base = { level, color, tapPower }"]
  UseLevel --> PickBase
  Level1 --> PickBase
  PickBase --> Weekly["baseMul = now === undefined ? 1 : baseOreMultiplier(color, now)<br/>rareMul = now === undefined ? 1 : rareChanceMultiplier(now)"]
  Weekly --> RareCheck{"rng < rareChance(state) * rareMul * yieldMul?"}
  RareCheck -->|Yes| AddRare["Add rare drop (amount RARE_DROP_AMOUNT)"]
  RareCheck -->|No| NoRare["No rare drop"]
  AddRare --> Return(["return { base, rare }"])
  NoRare --> Return
```

**Diagram sources**
- [shared/src/sim/mining.ts:84-112](file://shared/src/sim/mining.ts#L84-L112)

Manual taps are validated and bounded on the server; storage full short-circuits the loop before spending veins.

```mermaid
sequenceDiagram
  participant Client as "Client"
  participant App as "/api/mine<br/>app.ts"
  participant Limiter as "TokenBucket"
  participant Shared as "mining.ts / veins.ts"
  participant Repo as "repo.save()"

  Client->>App: POST { taps, megaHits?, veinTaps? }
  App->>App: validate integer ranges and totals
  App->>Limiter: take(playerId, taps, now)
  alt allowed < taps
    App-->>Client: 429 rate limit
  else all allowed
    loop i in allowed
      App->>App: break if storageUsed >= storageCapacity
      App->>Shared: consumeAnyVein or consumeVein
      App->>Shared: rollTap(veinColor, dailyYield)
      Note right of Shared: now is passed, enabling weekly multipliers
      App->>Shared: applyTapCredited(...)
      Note right of Shared: returns only fits
      App->>App: accumulate drops
    end
    App->>Repo: save(state with updated daily counts)
    App-->>Client: { player, drops, accepted }
  end
```

**Diagram sources**
- [apps/server/src/app.ts:100-230](file://apps/server/src/app.ts#L100-L230)
- [shared/src/sim/mining.ts:112-178](file://shared/src/sim/mining.ts#L112-L178)

**Section sources**
- [shared/src/sim/mining.ts:60-194](file://shared/src/sim/mining.ts#L60-L194)
- [apps/server/src/app.ts:100-230](file://apps/server/src/app.ts#L100-L230)

### Autotap Energy Consumption
Autotaps generate ore without spending energy up to the free base rate (`BASE_AUTOTAP_RATE` seconds of free taps per elapsed second); everything beyond that costs `AUTOTAP_ENERGY` per tap, paid from accumulated energy capped by reactor output over the same interval. Offline time is capped by `OFFLINE_AUTOTAP_CAP_MS`, and every autotap still drains a vein and observes storage capacity. Inside `applyAutoTaps`, the weekly calendar is intentionally not applied to base yields — backlogged offline taps run at historical rates rather than projecting forward into the current day, avoiding cross-day multiplier jumps mid-batch.

```mermaid
flowchart TD
  Start(["applyAutoTaps(now)"]) --> Since["sinceTap = now - autoTapAt<br/>elapsed = min(sinceTap, OFFLINE_AUTOTAP_CAP_MS)"]
  Since --> Rate["rate = autoTapRate(state)"]
  Rate --> Wanted["wanted = floor(elapsed * rate)<br/>free = floor(seconds * BASE_AUTOTAP_RATE)"]
  Wanted --> Available["available = state.energy + generated<br/>generated from reactor since energyAt"]
  Available --> Paid["paid = min(wanted - free, floor(available / AUTOTAP_ENERGY))"]
  Paid --> Loop["for i in wanted"]
  Loop --> Space{"storageUsed(next) < storageCapacity(next)?"}
  Space -->|No| Break["break — storage full"]
  Space -->|Yes| Consume["consumeAnyVein(next)"]
  Consume --> VeinOK{"vein drained?"}
  VeinOK -->|No| Break
  VeinOK -->|Yes| Yield["dailyYield(...) using state.daily.taps + taps"]
  Yield --> FreeOrPaid{"i < free?"}
  FreeOrPaid -->|Yes| FreeDrop["applyTapCredited(base)"]
  FreeOrPaid -->|No| Pay["deduct(AUTOTAP_ENERGY) then applyTapCredited(base)"]
  Pay --> Loop
  FreeDrop --> Loop
  Break --> Finalize["cap energy at energyCapacity, update daily taps/mined"]
  Finalize --> End(["return { state, taps }"])
```

**Diagram sources**
- [shared/src/sim/base.ts:60-147](file://shared/src/sim/base.ts#L60-L147)
- [shared/src/sim/mining.ts:40-60](file://shared/src/sim/mining.ts#L40-L60)
- [shared/src/config.ts:88-105](file://shared/src/config.ts#L88-L105)

**Section sources**
- [shared/src/sim/base.ts:1-147](file://shared/src/sim/base.ts#L1-L147)
- [shared/src/config.ts:88-105](file://shared/src/config.ts#L88-L105)

### Storage Capacity and Full-Storage Gating
`storageCapacity` reads `STORAGE_CAPACITY[state.structures.storage]`; `storageUsed` sums `Object.values(state.stock)`. Gating appears in several places:
- Manual taps: `applyTap` short-circuits when full.
- Crediting taps: `applyTapCredited` returns empty `drops` when full, so callers should not show gain text.
- Autotap loop: breaks out of iteration when `storageUsed(next) >= storageCapacity(next)`.

`STORAGE_CAPACITY` grows from index 1 (500) up to index 5 (8000). The initial state creates each building at level 1.

```mermaid
classDiagram
  class PlayerState {
    +number drill
    +number pendingDrill
    +Record~string,number~ stock
    +number energy
    +number energyAt
    +Record~string,number~ buildReadyAt
    +Record~string,number~ structures
    +number drillReadyAt
  }
  class MiningUtil {
    +storageCapacity(state) number
    +storageUsed(state) number
    +applyTap(state, result) PlayerState
    +applyTapCredited(state, result) Result
  }
  class Config {
    +STORAGE_CAPACITY : number[]
    +STRUCTURES : BuildTarget[]
  }
  PlayerState --> Config : "indexes STORAGE_CAPACITY"
  MiningUtil --> Config : "reads STORAGE_CAPACITY"
  MiningUtil --> PlayerState : "mutates stock/mined"
```

**Diagram sources**
- [shared/src/sim/mining.ts:112-178](file://shared/src/sim/mining.ts#L112-L178)
- [shared/src/config.ts:100-115](file://shared/src/config.ts#L100-L115)
- [shared/src/types.ts:114-117](file://shared/src/types.ts#L114-L117)

**Section sources**
- [shared/src/sim/mining.ts:112-194](file://shared/src/sim/mining.ts#L112-L194)
- [shared/src/sim/state.ts:1-38](file://shared/src/sim/state.ts#L1-L38)

### Base Buildings: Cost Schedule, Timers, and Build Guards
All base buildings are defined under `STRUCTURE_UPGRADE_COSTS`, `MAX_BUILD_LEVEL`, `STRUCTURE_COLOR`, `STRUCTURE_SECONDARY_COLOR`, and `STRUCTURE_BUILD_MS`.

| Building | Max Level | Upgrade Costs (per step) | Build Duration | Special Behavior |
|---|---|---|---|---|
| Storage | 5 | Steps `[main, secondary]: [100,0], [200,50], [400,100], [600,200]` — main ore level equals current level; secondary ore level equals level−1 | 15 min at Lv2, 1 h at Lv3, 4 h at Lv4, 12 h at Lv5 | Capacity grows along `STORAGE_CAPACITY` |
| Reactor | 5 | Same schedule as Storage | Same schedule | Increases `REACTOR_GEN_PER_HOUR` and `REACTOR_CAPACITY` |
| Comm | 5 | Same schedule | Same schedule | Changes available slots (`COMM_SLOTS`) and command interval (`COMM_INTERVAL_MIN`) |
| Teleport | 5 | Same schedule | Same schedule | Bounds `sendOre` via `TELEPORT_MAX_SEND` and cost via `TELEPORT_ENERGY_PER_UNIT` |

Cost lookup is implemented by `upgradeCostFor`:
- Current level is taken from `buildLevel(target)`.
- If `level >= MAX_BUILD_LEVEL[target]`, there is no cost (`null`).
- `STRUCTURE_UPGRADE_COSTS[level - 1]` provides `main` ore requirement; if `secondary > 0` an additional secondary ore requirement is added.
- Affordability checks are done by `canAffordUpgrade` against `state.stock`.

Build initiation (`startBuild`) enforces these guards:
1. Not currently building the same target (`isBuilding`).
2. Has a valid cost (`upgradeCostFor` non-null).
3. Affords both main and optional secondary ore.
4. Deducts ore, increments next level, and writes `buildReadyAt[target] = now + STRUCTURE_BUILD_MS[nextLevel]`.

Completion is deferred until `completeBuilds` runs (invoked from `completeTimers`, which is called by `settle`):
- For `processor-auto`/`processor-smelt`, increment `state.processor.*`.
- For base structures, increment `state.structures[target]`.

```mermaid
flowchart TD
  Call(["startBuild(state, target, now)"]) --> Building{"isBuilding(target)?"}
  Building -->|Yes| FailNull(["return null"])
  Building -->|No| Cost["cost = upgradeCostFor(state, target)"]
  Cost --> HasCost{"cost !== null?"}
  HasCost -->|No| FailNull
  HasCost -->|Yes| Affordable{"canAffordUpgrade?"}
  Affordable -->|No| FailNull
  Affordable -->|Yes| Take["take(stock, main) [+ secondary]"]
  Take --> Next["nextLevel = level + 1"]
  Next --> Ready["set buildReadyAt[target] = now + STRUCTURE_BUILD_MS[nextLevel]"]
  Ready --> Ok(["return updated state"])
```

**Diagram sources**
- [shared/src/sim/timers.ts:1-87](file://shared/src/sim/timers.ts#L1-L87)

**Section sources**
- [shared/src/sim/timers.ts:1-87](file://shared/src/sim/timers.ts#L1-L87)
- [shared/src/config.ts:115-140](file://shared/src/config.ts#L115-L140)

### Teleport: Send and Receive Energy
`sendOre(state, amount, now, isWinner)` from `sim/base.ts` performs the following:
1. Accrue energy to `now`.
2. Clamp requested units to `TELEPORT_MAX_SEND[structures.teleport]` and `storageUsed(settled)`.
3. Compute cost = units × `TELEPORT_ENERGY_PER_UNIT[structures.teleport]`.
4. Deduct energy; if insufficient, return `null` (rejected by the route).
5. Transfer ore by taking from stock starting at lowest levels, increment `deposited`, increase `contribution`, and track in `daily.deposited`.
6. Apply `contributionMultiplier(now, isWinner)` so that Sundays award the winning faction +25% to accumulated contribution.

Receiving a drill installation (`startDrillInstall`) requires `pendingDrill > drill`, no active install (`drillReadyAt === 0`), enough energy (`DRILL_RECEIVE_ENERGY[pendingDrill]`), then sets `drillReadyAt`. The `/api/teleport/send` route additionally gates submissions inside `DEPOSIT_WINDOW_MS` and passes `isWinnerActive && winner === player.faction` down to `sendOre`.

```mermaid
flowchart TD
  S(["sendOre(amount, now, isWinner)"]) --> Accrue["accrueEnergy(state, now)"]
  Accrue --> Units["units = clamp(amount, TELEPORT_MAX_SEND[teleport], storageUsed)"]
  Units --> Positive{"units <= 0?"}
  Positive -->|Yes| Nul(["return null"])
  Positive -->|No| Cost["cost = units * TELEPORT_ENERGY_PER_UNIT[teleport]"]
  Cost --> Paid{"deduct(cost) ok?"}
  Paid -->|No| Nul
  Paid -->|Yes| TakeOre["takeFromStock(stock, units)"]
  TakeOre --> Mul["contributionMul = contributionMultiplier(now, isWinner)"]
  Mul --> Update["deposited++, contribution += depositContribution(deposited)"]
  Update --> Done(["return updated state"])
```

**Diagram sources**
- [shared/src/sim/base.ts:40-100](file://shared/src/sim/base.ts#L40-L100)
- [shared/src/sim/timers.ts:70-87](file://shared/src/sim/timers.ts#L70-L87)

**Section sources**
- [shared/src/sim/base.ts:1-100](file://shared/src/sim/base.ts#L1-L100)
- [apps/server/src/app.ts:310-365](file://apps/server/src/app.ts#L310-L365)

### Route Validation Before Delegation to Shared Sim Functions
`app.ts` is intentionally thin:
- `/api/upgrade` and `/api/processor/upgrade` validate `body.structure` against `STRUCTURES` and `body.branch` against `PROCESSOR_BRANCHES`, then call `startBuild`.
- `/api/autotap` accepts `on` only if it is a boolean; otherwise the `act` wrapper receives `null` and responds `400 invalid action`.
- `/api/process`, `/api/smelt`, `/api/equip`, `/api/radar`, `/api/commands/*`, `/api/buy-weapon`, etc. validate types, enums, integer ranges, and presence of stock before calling sim helpers.
- The shared `act` helper loads state via `settle(...)`, invokes the passed `apply` function, saves the resulting state, advances pending drills via `syncPendingDrill(trackProgress(before, state))`, and returns JSON. Any `null` result means the action was rejected.

The final catch-all middleware maps parse errors to `400 bad request`, payload too large to `413`, and anything else to `500 server error`.

```mermaid
sequenceDiagram
  participant C as "Client"
  participant E as "Express /api/upgrade"
  participant A as "act(...)"
  participant S as "startBuild (timers.ts)"

  C->>E: POST /api/upgrade { structure }
  E->>E: STRUCTURES.includes(structure)?
  E->>A: act(req, res, applyFn)
  A->>A: settle(load(...), now, rng, newId)
  A->>S: startBuild(state, structure, now)
  S-->>A: null | updated state
  A->>A: syncPendingDrill(trackProgress(before,state))
  A->>A: save(...)
  A-->>C: 400 invalid action OR {player,...}
```

**Diagram sources**
- [apps/server/src/app.ts:280-340](file://apps/server/src/app.ts#L280-L340)
- [apps/server/src/app.ts:340-365](file://apps/server/src/app.ts#L340-L365)
- [shared/src/sim/timers.ts:48-70](file://shared/src/sim/timers.ts#L48-L70)

**Section sources**
- [apps/server/src/app.ts:270-365](file://apps/server/src/app.ts#L270-L365)

### Concrete Examples of Successful and Failed Upgrade Calls

**Successful upgrade:**
- Initial state has `{ structures.storage: 1, stock:{ '1:black': 120 } }`.
- Client calls `POST /api/upgrade { structure: 'storage' }`.
- Server validates `structure`, settles, calls `startBuild`.
- Response: HTTP 200; `structures.storage` remains `1` (not yet upgraded), `buildReadyAt.storage` becomes `15 * 60_000`, and `stock['1:black']` becomes `20` after deducting `100`.
- After `tick(15 * 60_000)`, a GET `/api/state` triggers `completeBuilds`, returning `structures.storage == 2` and removing `buildReadyAt.storage`.

This exact scenario is covered by the e2e test `база и телепорт` → `прокачка хранилища списывает чёрную руду и применяется после таймера`.

**Failure due to cooldown:**
- Calling `POST /api/upgrade { structure }` while another upgrade timer is running on the same target returns HTTP 400 `invalid action`, because `isBuilding(state, target)` returns true and `startBuild` returns `null`.
- Calling without enough ore also returns 400, since `canAffordUpgrade` fails and `upgradeCostFor` returns `null`.

These behaviors are verified by tests `без руды прокачка отвечает 400` and the storage upgrade test above.

**Section sources**
- [apps/server/test/base.test.ts:76-95](file://apps/server/test/base.test.ts#L76-L95)
- [shared/src/sim/timers.ts:48-70](file://shared/src/sim/timers.ts#L48-L70)

### Persistence Model: `PlayerState.structures` and `buildReadyAt`
- `structures` maps `storage`, `reactor`, `comm`, `teleport` to numeric levels. Processor levels live under `processor.auto` / `processor.smelt`.
- `buildReadyAt` is `Partial<Record<BuildTarget, number>>`: keys are targets being built, values are timestamps when completion occurs.
- `drillReadyAt` stores the drill installation deadline separately.
- On `settle`, `completeTimers` processes due builds and installs before rolling over daily counters and applying autotaps/auto-processing, ensuring effects are visible to subsequent actions.

```mermaid
erDiagram
  PLAYER_STATE {
    string id
    string name
    string faction
    number drill
    number pendingDrill
    number energy
    number energyAt
    number drillReadyAt
    number lastCommandAt
    boolean autoTap
    boolean autoScan
  }
  STRUCTURES_MAP {
    number storage
    number reactor
    number comm
    number teleport
  }
  PROCESSOR_MAP {
    number auto
    number smelt
  }
  BUILD_READY_AT {
    number storage
    number reactor
    number comm
    number teleport
  }
  STOCK_KEYS {
    string key
    number value
  }
  PLAYER_STATE ||--|| STRUCTURES_MAP : "structures"
  PLAYER_STATE ||--|| PROCESSOR_MAP : "processor"
  PLAYER_STATE ||--o{ BUILD_READY_AT : "buildReadyAt"
  PLAYER_STATE ||--o{ STOCK_KEYS : "stock"
```

**Diagram sources**
- [shared/src/types.ts:110-130](file://shared/src/types.ts#L110-L130)
- [shared/src/sim/state.ts:1-38](file://shared/src/sim/state.ts#L1-L38)
- [shared/src/sim/timers.ts:71-87](file://shared/src/sim/timers.ts#L71-L87)

**Section sources**
- [shared/src/types.ts:110-130](file://shared/src/types.ts#L110-L130)
- [shared/src/sim/state.ts:1-38](file://shared/src/sim/state.ts#L1-L38)

### Why Constants Live in `@novus/shared` and Not Copied Client-Side
`shared/src/index.ts` re-exports `config`, `types`, and every `sim` module. Both the server routes and client-facing tests import directly from `@novus/shared`. Because `STORAGE_CAPACITY`, `STRUCTURE_UPGRADE_COSTS`, `LEVEL_BASE_CHANCE`, `BASE_AUTOTAP_RATE`, `TELEPORT_*`, `RARE_BASE_CHANCE`, `COLOR_DAY_MULT`, `SUNDAY_BASE_MULT`, `RARE_DAY_MULT`, `WINNER_CONTRIBUTION_MULT`, and others originate here, any change to a balance constant automatically affects both sides. Copying numbers client-side would create drift between displayed probabilities/costs and actual simulated outcomes, making exploits possible and testing fragile. Tests in `apps/server/test` import from `@novus/shared` precisely to keep expectations aligned.

**Section sources**
- [shared/src/index.ts:1-15](file://shared/src/index.ts#L1-L15)
- [apps/server/test/base.test.ts:1-15](file://apps/server/test/base.test.ts#L1-L15)

## Weekly Microseason System
The Weekly Microseason system, introduced in commit c700b24c, overlays a fixed week on the global game clock and changes ore yield and contributions without changing the shared simulation state model. Everything is expressed as pure functions of an absolute timestamp, so offline batches and replay-safe tests remain deterministic.

### Calendar Helpers
All helpers live in `shared/src/sim/week.ts` and read constants from `shared/src/config.ts`:

| Helper | Signature | Behavior |
|---|---|---|
| `weekdayOf(now)` | `number` | Returns 0 (Mon) … 6 (Sun) in UTC. Boundary is midnight UTC; offset comes from `WEEKDAY_OFFSET` (Thursday 01.01.1970) so the epoch aligns correctly. |
| `colorDayOf(now)` | `BaseColor \| null` | Monday–Thursday map to `['black', 'blue', 'green', 'red']` from `COLOR_DAY_BY_WEEKDAY`; Friday–Sunday return `null`. |
| `isRareDay(now)` | `boolean` | `true` when `weekdayOf(now) === 4` (Friday). |
| `isSunday(now)` | `boolean` | `true` when `weekdayOf(now) === 6` (Sunday, all day). |
| `microSeasonIndexOf(now)` | `number` | `Math.floor((now - MICROSEASON_ANCHOR_MS) / WEEK_MS)`; zero at `MICROSEASON_ANCHOR_MS`, negative before it, and increases by one each week. |

Anchoring matters: `MICROSEASON_ANCHOR_MS = 2 * DAY_MS + CHIPWAR_HOUR_UTC * 3_600_000`, i.e. the first Saturday 17:00 UTC after the Unix epoch (03.01.1970 17:00 UTC), the first Chip War after the epoch. `WEEK_MS = 7 * DAY_MS` and `CHIPWAR_HOUR_UTC = 17`, `CHIPWAR_MINUTE_UTC = 0` define the Saturday 17:00 UTC boundary used by the Chip War closing schedule.

### Multiplier Functions
Three exported functions translate the weekday into gameplay modifiers. Each takes an explicit `now` argument and returns `1` whenever a caller omits the timestamp — this is the deliberate guardrail that keeps older call sites unchanged.

| Function | Parameters | Returned Value | Meaning |
|---|---|---|---|
| `baseOreMultiplier(color, now)` | `BaseColor`, `number` | `colorDayMult × sundayMult` | Color day matching the ore color yields `COLOR_DAY_MULT` (= 2); Sunday yields `SUNDAY_BASE_MULT` (= 1.25). Both stack multiplicatively: a black resource on Monday produces ×2, but the same black resource on Sunday produces ×2.5. Other colors on non-color days produce ×1; Sundays always multiply even non-color days by 1.25. |
| `rareChanceMultiplier(now)` | `number` | `RARE_DAY_MULT` (= 1.5) on Friday, else 1 | Boosts rare-detection chance once per tap; does not alter base yield. |
| `contributionMultiplier(now, isWinner)` | `number`, `boolean` | `WINNER_CONTRIBUTION_MULT` (= 1.25) on Sunday when the submitting faction won the last closed microseason, else 1 | Applies to the accumulated contribution total, not to individual submitted units — dividing a deposit into small batches cannot inflate the bonus. |

### Where Multipliers Are Consumed
`rollTap(state, rng, veinColor?, yieldMul, now?)` is the single integration point. When `veinColor` is present (a hand tap against a known vein), it calculates `baseMul = baseOreMultiplier(color, now)` and `rareMul = rareChanceMultiplier(now)`, then builds `base.amount = tapPower(state) * baseMul` and tests `rng.next() < rareChance(state) * rareMul * yieldMul`. Passing `undefined` for `now` yields `baseMul = 1` and `rareMul = 1`, so legacy offline paths retain their original math.

Mega-vein drops reuse `baseOreMultiplier` directly through `megaVeinDrops(state, now)`: each of the four base colors is produced with `amount * (now === undefined ? 1 : baseOreMultiplier(color, now))`. No rare outcome is ever rolled for mega veins, consistent with the design note that they guarantee base-color ore only.

`contributionMultiplier` is wired into `sendOre(state, amount, now, isWinner = false)` in `sim/base.ts`; the `isWinner` flag propagates from `apps/server/src/app.ts` `/api/teleport/send`, where `seasonInfo.winnerActive && seasonInfo.winner === before.faction` determines it.

### Server Microseason Indexing
`microSeasonIndexOf` drives the server's Chip War scheduler:

- `readMicroSeasonState(db, now)` returns `{ idx, gains, winner, winnerClosedAt, winnerActive, nextBonusAt }` where `idx` is computed from the current time. `winnerActive` is true only when the last closed season's winner is declared on a Sunday; `nextBonusAt` is set to midnight UTC of the next day.
- `runChipWar(db, now)` computes `scheduled = nextChipWarAt(anchor)`; when `weekdayOf(scheduled) === 5` (the scheduled Chip War falls on Saturday), it treats the incoming pot as closing the previous microseason and queries `microSeasonIndexOf(scheduled - 1)` for the target index instead of the current one. This is why the previous week's pots close on the Saturday window rather than the immediately preceding window.
- Gains are written into `microseason_gains` per `idx`, the winner is chosen by `pickMicroSeasonWinner` (maximum `season_score`; ties break by seasonal ranking order), and the `closed_at`/`winner` columns of `microseasons` are populated.

The `GET /api/season` endpoint attaches `microSeason: readMicroSeasonState(ctx.db, now)` in `app.ts` and the client renders the winner banner plus the per-faction weekly gains strip. `apps/server/src/seasonTick.ts` broadcasts `{ type: 'chipwar', ranking, microSeason? }` only when `result.ran || result.ended`, forwarding the optional `microSeason` when present.

```mermaid
flowchart TD
  Now(["now = Date.now()"]) --> Index["idx = microSeasonIndexOf(now)"]
  Index --> State["readMicroSeasonState(idx)"]
  State --> Closed["lastClosedMicroSeason(db)"]
  Closed --> Active{"closed.winner != null && isSunday(now)?"}
  Active -->|Yes| Winner["winnerActive = true"]
  Active -->|No| NoWinner["winnerActive = false"]
  Winner --> Return({idx, gains, winner, winnerActive, nextBonusAt})
  NoWinner --> Return
```

**Diagram sources**
- [apps/server/src/season.ts:109-136](file://apps/server/src/season.ts#L109-L136)

```mermaid
flowchart TD
  Tap(["manual tap<br/>rollTap(..., now)"]) --> Check{"now provided?"}
  Check -->|No| Plain["baseMul = 1<br/>rareMul = 1"]
  Check -->|Yes| Week["baseMul = baseOreMultiplier(color, now)<br/>rareMul = rareChanceMultiplier(now)"]
  Plain --> Combine["amount = tapPower * baseMul<br/>rare check: rareChance * rareMul * yieldMul"]
  Week --> Combine
  Combine --> Out(["{ base, rare }"])
```

**Diagram sources**
- [shared/src/sim/mining.ts:84-112](file://shared/src/sim/mining.ts#L84-L112)

**Section sources**
- [shared/src/sim/week.ts:1-60](file://shared/src/sim/week.ts#L1-L60)
- [shared/src/config.ts:220-247](file://shared/src/config.ts#L220-L247)
- [shared/src/sim/mining.ts:84-112](file://shared/src/sim/mining.ts#L84-L112)
- [shared/src/sim/megavein.ts:30-45](file://shared/src/sim/megavein.ts#L30-L45)
- [apps/server/src/season.ts:109-220](file://apps/server/src/season.ts#L109-L220)
- [apps/server/src/seasonTick.ts:1-27](file://apps/server/src/seasonTick.ts#L1-L27)
- [apps/server/src/app.ts:300-320](file://apps/server/src/app.ts#L300-L320)

## Dependency Analysis
The dependency direction is one-way: server routes depend on `@novus/shared`; the shared library depends only on its own `config.ts` and `types.ts`. There are no circular imports within the shared package. `week.ts` is imported by `mining.ts`, `base.ts`, and `megavein.ts`; `mining.ts` is imported by `timers.ts`, `base.ts`, `state.ts`, and `megavein.ts`.

```mermaid
graph LR
  CFG["config.ts"] --> MINING["mining.ts"]
  CFG --> BASE["base.ts"]
  CFG --> TIMERS["timers.ts"]
  CFG --> WEEK["week.ts"]
  WEEK --> MINING
  WEEK --> BASE
  WEEK --> MEGA["megavein.ts"]
  MINING --> BASE
  BASE --> MINING
  BASE --> VEINS["veins.ts"]
  BASE --> DAILY["daily.ts"]
  TIMERS --> MINING
  TIMERS --> BASE
  STATE["state.ts"] --> DAILY
  STATE --> MINING
  INDEX["index.ts exports"] --> CLIENT["client tests"]
  SERVER["apps/server app.ts"] --> INDEX
```

**Diagram sources**
- [shared/src/index.ts:1-15](file://shared/src/index.ts#L1-L15)
- [shared/src/config.ts:1-30](file://shared/src/config.ts#L1-L30)
- [shared/src/sim/week.ts:1-10](file://shared/src/sim/week.ts#L1-L10)

**Section sources**
- [shared/src/index.ts:1-15](file://shared/src/index.ts#L1-L15)
- [apps/server/src/app.ts:1-100](file://apps/server/src/app.ts#L1-L100)

## Performance Considerations
- `storageUsed` recomputes `Object.values(state.stock)` on every call; keeping the stock object small avoids unnecessary overhead.
- The autotap loop bounds iterations by `wanted = floor(seconds * rate)` and breaks early on storage full, preventing unbounded CPU usage on long offline windows.
- `OFFLINE_AUTOTAP_CAP_MS` caps the effective backlogged interval, protecting against extreme offline ticks.
- Per-tick processing in `settle` runs once per settled call; `trackProgress` and `syncPendingDrill` run on every actionable route, adding minimal overhead relative to DB writes.
- Weekly multiplier helpers are pure, cheap arithmetic over the input timestamp and the constant tables; their most expensive consumers (`rollTap`, `megaVeinDrops`, `sendOre`) are already bound to the user-driven tap/send path, not the per-second autotap loop.

## Troubleshooting Guide
Common issues and their root causes in code:

- **Upgrading while another upgrade timer is running:** `isBuilding(state, target)` returns true; `startBuild` returns `null`; the `act` wrapper responds `400 invalid action`.
- **Exceeding storage on a large tap:** `applyTapCredited` detects `storageUsed(state) >= storageCapacity(state)` and returns `{ state, drops: [] }`; the caller pushes nothing to `drops`, so no gain message should be shown. In manual tapping, the loop in `/api/mine` also `break`s when storage is full.
- **Same number must exist in `@novus/shared` rather than copied client-side:** All balance constants are declared in `config.ts` and re-exported by `index.ts`. Copying them client-side decouples displayed values from real calculations, causing inconsistency. Keep single-sourced references from `@novus/shared` everywhere.
- **Invalid body types:** The `/api/upgrade` and `/api/processor/upgrade` routes accept only members of `STRUCTURES` / `PROCESSOR_BRANCHES`. Other endpoints validate integers, booleans, array lengths, and enum membership explicitly, rejecting with `400 invalid action` or specific messages like `bad taps`.
- **Weekly multipliers silently ignored:** If `rollTap` is invoked without the server timestamp, `baseMul` and `rareMul` both default to 1. Any difference in observed yield compared to a hand tap must therefore be traced to whether `now` was propagated through the call chain. Only the hand-path in `/api/mine` and mega-vein strike paths pass `now`; autotaps deliberately do not.
- **Microseason index off-by-one across the boundary:** `microSeasonIndexOf` wraps epoch boundaries because it normalizes through modulo arithmetic. The Chip War closing branch special-cases Saturdays by subtracting one millisecond from the scheduled time before indexing, so the Sunday–Saturday cycle closes correctly regardless of when the server starts up.

**Section sources**
- [shared/src/sim/timers.ts:15-48](file://shared/src/sim/timers.ts#L15-L48)
- [shared/src/sim/mining.ts:150-194](file://shared/src/sim/mining.ts#L150-L194)
- [apps/server/src/app.ts:278-365](file://apps/server/src/app.ts#L278-L365)
- [apps/server/src/season.ts:180-209](file://apps/server/src/season.ts#L180-L209)

## Conclusion
Novus-9's economy subsystem centralizes all tunable values in `shared/src/config.ts` and all side-effecting logic in `@novus/shared`. Routes in `apps/server/src/app.ts` perform strict input validation and delegate to shared functions such as `rollTap`, `applyTapCredited`, `autoTapRate`, `storageCapacity`, `startBuild`, and `sendOre`. Storage and energy act as first-class gates: autotaps break out of their loop when storage fills, and `applyTapCredited` deliberately returns empty drops so clients cannot claim gains they did not receive. Building upgrades follow a deterministic schedule from `STRUCTURE_UPGRADE_COSTS` with `STRUCTURE_BUILD_MS` delays enforced via `buildReadyAt`, and are completed deterministically by `completeBuilds` inside `settle`. Keeping constants and simulation in one shared package prevents client/server divergence and keeps tests authoritative.

The Weekly Microseason extension adds pure, timestamp-driven modifiers — color-day doubling, Sunday stacking, Friday rare boost, and Sunday winner contribution bonus — through a single integration point in `rollTap` and through `contributionMultiplier(sendOre)`, while leaving the offline autotap path untouched for deterministic replay. The associated tables `microseasons` and `microseason_gains` together with `GET /api/season.microSeason` expose current and closing week data to both server-side scheduling and the client UI, with `microSeasonIndexOf(now)` as the only bridge between wall-clock time and the fixed weekly frame.

## Appendices

### Key Constants Summary
| Constant | Location | Purpose |
|---|---|---|
| `ORE_LEVELS` | config.ts | Enumerated ore levels [1..5] |
| `LEVEL_BASE_CHANCE` | config.ts | Base cascade probabilities per level |
| `RARE_BASE_CHANCE` | config.ts | Rare drop chance seed |
| `BASE_TAP_POWER` | config.ts | Tap power baseline |
| `RARE_DROP_AMOUNT` | config.ts | Amount for a rare drop |
| `BASE_AUTOTAP_RATE` | config.ts | Base autotap speed |
| `ENHANCER_*` | config.ts | Enhancer scalars and descriptions |
| `STORAGE_CAPACITY` | config.ts | Capacity by storage level |
| `REACTOR_GEN_PER_HOUR` / `REACTOR_CAPACITY` | config.ts | Generation and energy buffer |
| `TELEPORT_MAX_SEND` / `TELEPORT_ENERGY_PER_UNIT` | config.ts | Send limits and cost curve |
| `STRUCTURE_UPGRADE_COSTS` | config.ts | Main/secondary ore costs per step |
| `STRUCTURE_BUILD_MS` | config.ts | Build durations by next level |
| `DRILL_BUILD_MS` / `DRILL_RECEIVE_ENERGY` | config.ts | Drill installation costs |
| `MAX_BUILD_LEVEL` | config.ts | Cap per structure type |
| `AUTOTAP_ENERGY` | config.ts | Energy spent per paid autotap |
| `OFFLINE_AUTOTAP_CAP_MS` | config.ts | Offline autotap window cap |
| `PROCESSED_*` / `PROCESS_BASE_CHANCE` | config.ts | Processing chain parameters |
| `TAP_RATE_LIMIT` / `MAX_TAP_BATCH` / `OFFLINE_TAP_BACKLOG` | config.ts | Tap throttling |
| `DAY_MS` / `WEEK_MS` / `WEEKDAY_OFFSET` | config.ts | Weekly calendar base units |
| `COLOR_DAY_BY_WEEKDAY` / `COLOR_DAY_MULT` | config.ts | Mon–Thu color mapping and ×2 yield |
| `RARE_DAY_MULT` | config.ts | Friday rare chance ×1.5 |
| `SUNDAY_BASE_MULT` | config.ts | Sunday base yield ×1.25 |
| `WINNER_CONTRIBUTION_MULT` | config.ts | Sunday winner contribution ×1.25 |
| `CHIPWAR_HOUR_UTC` / `CHIPWAR_MINUTE_UTC` | config.ts | Saturday 17:00 UTC anchor hour |
| `MICROSEASON_ANCHOR_MS` | config.ts | First Saturday 17:00 UTC after epoch for microseason indexing |

**Section sources**
- [shared/src/config.ts:1-247](file://shared/src/config.ts#L1-L247)