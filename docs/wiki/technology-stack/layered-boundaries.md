---
title: "Layered Boundaries & Package Contract"
source: qoder-repowiki
slug: "layered-boundaries"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "technology-stack"
---
# Layered Boundaries & Package Contract

<cite>
**Referenced Files in This Document**
- [shared/package.json](../../../shared/package.json)
- [shared/src/index.ts](../../../shared/src/index.ts)
- [shared/src/types.ts](../../../shared/src/types.ts)
- [shared/src/config.ts](../../../shared/src/config.ts)
- [shared/src/palette.ts](../../../shared/src/palette.ts)
- [shared/src/rng.ts](../../../shared/src/rng.ts)
- [shared/src/asteroid.ts](../../../shared/src/asteroid/shape.ts)
- [shared/src/sim/state.ts](../../../shared/src/sim/state.ts)
- [shared/src/sim/mining.ts](../../../shared/src/sim/mining.ts)
- [shared/src/sim/base.ts](../../../shared/src/sim/base.ts)
- [shared/src/sim/veins.ts](../../../shared/src/sim/veins.ts)
- [shared/src/sim/commands.ts](../../../shared/src/sim/commands.ts)
- [shared/src/sim/megavein.ts](../../../shared/src/sim/megavein.ts)
- [shared/src/sim/daily.ts](../../../shared/src/sim/daily.ts)
- [shared/src/sim/timers.ts](../../../shared/src/sim/timers.ts)
- [shared/src/sim/processor.ts](../../../shared/src/sim/processor.ts)
- [shared/src/sim/enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [apps/client/package.json](../../../apps/client/package.json)
- [apps/server/package.json](../../../apps/server/package.json)
- [apps/client/src/ui/hud.ts](../../../apps/client/src/ui/hud.ts)
- [apps/client/src/main.ts](../../../apps/client/src/main.ts)
- [apps/client/src/store.ts](../../../apps/client/src/store.ts)
- [apps/client/src/scenes/MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/server/src/actions.ts](../../../apps/server/src/actions.ts)
- [apps/server/src/repo.ts](../../../apps/server/src/repo.ts)
- [apps/server/src/factions.ts](../../../apps/server/src/factions.ts)
- [apps/server/src/auth.ts](../../../apps/server/src/auth.ts)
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
This document describes the layered boundaries between the three npm workspace packages that form the Novus-9 codebase: `@novus/shared` (the single source of truth), `@novus/client`, and `@novus/server`. It explains how `@novus/shared` exports domain types, tunable constants, color tables, RNG helpers, asteroid geometry, and pure simulation functions; how the barrel index exposes them; and how both apps import identically from `'@novus/shared'` so balance numbers are never duplicated. It then documents the boundary rules — especially that every mutation route must call `settle()` then `save()`, and every read must call `settle(load(...))` — and the design consequence that all shared sim functions are deterministic and idempotent given the same inputs. A module map diagram and troubleshooting guidance for circular imports and browser-only / server-only leaks into `shared` conclude the document.

## Project Structure
The repository is organized as an npm worktree with three primary packages:

- `shared/` — `@novus/shared`, a private package (`"private": true`) whose only export is `./src/index.ts` (declared via `"exports"`). It contains pure logic: domain types, config constants, palette colors, RNG helpers, asteroid geometry, and simulation modules under `sim/`.
- `apps/client/` — `@novus/client`, depends on `@novus/shared` and `phaser`. It owns UI rendering, scenes, HUD, and store wiring.
- `apps/server/` — `@novus/server`, depends on `@novus/shared`, `better-sqlite3`, `express`, and `ws`. It owns persistence, HTTP routes, and WebSocket handling.

```mermaid
graph TB
  subgraph "shared — @novus/shared"
    idx["index.ts<br/>barrel"]
    ty["types.ts"]
    cfg["config.ts"]
    pal["palette.ts"]
    rng["rng.ts"]
    ast["asteroid.ts"]
    subg["sim/"]
    st["state.ts"]
    mn["mining.ts"]
    ba["base.ts"]
    vn["veins.ts"]
    cm["commands.ts"]
    mv["megavein.ts"]
    da["daily.ts"]
    tm["timers.ts"]
    pr["processor.ts"]
    en["enhancers.ts"]
  end

  subgraph "client — @novus/client"
    cli_main["main.ts / ui/* / scenes/* / store.ts"]
  end

  subgraph "server — @novus/server"
    srv_app["app.ts / actions.ts / repo.ts"]
  end

  idx --> ty
  idx --> cfg
  idx --> pal
  idx --> rng
  idx --> ast
  idx --> st
  idx --> mn
  idx --> ba
  idx --> vn
  idx --> cm
  idx --> mv
  idx --> da
  idx --> tm
  idx --> pr

  st --> da
  st --> vn
  st --> ast
  mn --> cfg
  ba --> cfg
  ba --> mn
  ba --> da
  ba --> vn
  vn --> cfg
  vn --> mn
  vn --> ast
  cm --> cfg
  cm --> mn
  mv --> mn
  mv --> vn
  da --> cfg
  tm --> cfg
  pr --> en
  pr --> tm

  cli_main --> idx
  srv_app --> idx
```

**Diagram sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/sim/state.ts:1-8](../../../shared/src/sim/state.ts#L1-L8)
- [shared/src/sim/mining.ts:1-17](../../../shared/src/sim/mining.ts#L1-L17)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)
- [shared/src/sim/megavein.ts:1-11](../../../shared/src/sim/megavein.ts#L1-L11)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)
- [shared/src/sim/timers.ts:1-5](../../../shared/src/sim/timers.ts#L1-L5)
- [shared/src/sim/processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)

**Section sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

## Core Components
`@novus/shared` is organized around five responsibilities, each exported through the barrel index so callers use one uniform import surface.

### Types (single source of truth for the game state model)
`types.ts` declares all domain types consumed by both apps: `PlayerState`, `Enhancer`, `Command`, `Vein`, `MegaVein`, `TapDrop`, `TapResult`, `DailyContract`, `DailyState`, `WeaponDef`, plus supporting scalar types (`BaseColor`, `OreColor`, `OreLevel`, `StructureId`, `ProcessorBranch`, `BuildTarget`, `AutoProcessChoice`, `DailyContractKind`, `EnhancerType`, `FactionId`, `CommandKind`). Because these are `type`s, they never ship runtime code into either bundle beyond the contract — they exist purely as compile-time guarantees shared across the two apps.

**Section sources**
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)

### Config (tunable constants)
`config.ts` exports hundreds of tunables grouped by subsystem: quota targets (`QUOTA_BY_LEVEL`, `quotaFor`), base chances (`LEVEL_BASE_CHANCE`, `RARE_BASE_CHANCE`, `BASE_TAP_POWER`), enhancer stats (`ENHANCER_*`), structure/build data (`STRUCTURES`, `MAX_BUILD_LEVEL`, `STRUCTURE_UPGRADE_COSTS`, `DRILL_BUILD_MS`, `REACTOR_CAPACITY`, `COMM_INTERVAL_MIN`, `COMMAND_*`), teleport costs, autotap limits (`AUTOTAP_ENERGY`, `OFFLINE_AUTOTAP_CAP_MS`), processing rates, weapon definitions (`WEAPONS`), factions (`FACTIONS`, `FACTION_NAMES`), season/seasonal drill thresholds (`SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`), tap-rate limits (`TAP_RATE_LIMIT`, `MAX_TAP_BATCH`, `OFFLINE_TAP_BACKLOG`), vein geometry (`VEIN_SPOTS`, `STARTING_VEIN_SPOTS`, `STARTING_VEIN_TAPS`, `BIG_VEIN_*`, `COLORED_VEIN_CHANCE`, `MAX_VEINS`, `VEIN_TAPS_MIN`, `VEIN_TAPS_MAX`), radar tuning, asteroid node generation constants (`ASTEROID_NODES_MIN`, `ASTEROID_NODES_MAX`, `ASTEROID_CRATERS_MIN`, `ASTEROID_CRATERS_MAX`, `ASTEROID_NODE_RADIUS`, `ASTEROID_NODE_MIN_DISTANCE`, `ASTEROID_CRATER_CLEARANCE`, `STARTING_VEIN_COUNT`), mega-vein tuning, daily contract tuning (`DAY_MS`, `DAILY_*`), auto-process catch-up and smelt rate, and more. The key contract point is that both client and server read these exact constants — there is no per-app copy.

**Section sources**
- [shared/src/config.ts:1-60](../../../shared/src/config.ts#L1-L60)

### Palette (color tables)
`palette.ts` centralizes presentation tokens: `UI_COLORS` (canvas/surface/ink/warning/success/danger variants), `CSS_VARIABLES` mapping token names to CSS custom properties, `TERMINAL_HEX` and `TERMINAL_CSS_VARIABLES` (Sci-Fi terminal tokens used by both DOM and canvas), `ORE_HEX` (ore colors for canvas labels), `LEVEL_HEX` (level card borders), `ORE_RGB` and `FACTION_RGB` (numeric RGB values used directly by the Phaser canvas), plus `CANVAS_COLORS`. `CSS_VARIABLES` deliberately separates status variables (`--success`, `--warn`, `--danger`) from ore colors so success cannot be confused with green ore — a historical fix documented in the module comment.

**Section sources**
- [shared/src/palette.ts:1-40](../../../shared/src/palette.ts#L1-L40)

### RNG helpers
`rng.ts` defines the `Rng` interface and the `mulberry32(seed)` implementation. `mulberry32` is a seeded PRNG that produces identical sequences for identical seeds, which is what makes replay, test determinism, and off-line tick-consistency possible. The server wires this into the app context; tests import it directly.

**Section sources**
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

### Asteroid geometry
`asteroid.ts` generates deterministic asteroid shape, craters, and spot nodes from a numeric seed, exposing `AsteroidShape`, `AsteroidNode`, `AsteroidCrater`, `asteroidSeed`, `asteroidNodeCount`, `asteroidStartingNodes`, and `heightAt`. It is consumed by `sim/state.ts` (initial veins placement) and `sim/veins.ts` (radar scanning), and re-exported from the barrel so clients can inspect generated layout at startup. Unlike pure sim modules, it reads `config` constants for node counts and radii.

**Section sources**
- [shared/src/asteroid.ts:1-40](../../../shared/src/asteroid/shape.ts#L1-L40)

### Simulation modules (pure functions under `sim/`)
Each file under `sim/` implements one subsystem as a set of pure, deterministic functions that take `(state, ...args, rng?)` and return a new state or a `{ state }` pair — no mutable globals, no I/O.

| Module | Responsibility | Representative exports |
|---|---|---|
| `sim/state.ts` | Create a fresh `PlayerState` | `createPlayerState` |
| `sim/mining.ts` | Tap resolution, ore rolling, storage/quota, tap credit | `oreKey`, `tapPower`, `rollOreLevel`, `rollTap`, `addDrops`, `applyTapCredited`, `storageCapacity`, `storageUsed`, `syncPendingDrill`, `autoTapRate` |
| `sim/base.ts` | Energy, contribution, teleported deposit, autotaps | `accrueEnergy`, `sendOre`, `applyAutoTaps`, `setAutoTap`, `energyCapacity`, `contributionFor` |
| `sim/veins.ts` | Radar scanning, vein lifecycle, upgrade | `startingVeins`, `scanVein`, `consumeVein`, `consumeAnyVein`, `radarBlock`, `upgradeRadar`, `autoScanVeins`, `setAutoScan` |
| `sim/commands.ts` | Command generation, acceptance, progress tracking, claiming, expiry | `generateCommand`, `acceptCommand`, `trackProgress`, `claimCommand`, `expireCommands`, `commandSlots`, `commandIntervalMs` |
| `sim/megavein.ts` | Mega-vein spawn, hit, miss, TTL settlement | `createMegaVein`, `megaVeinActive`, `settleMegaVein`, `rollMegaVein`, `applyMegaHit`, `applyMegaMiss` |
| `sim/daily.ts` | Day boundaries, contracts, streaks, yield step | `dayOf`, `generateContracts`, `createDailyState`, `dailyYield`, `rolloverDaily`, `claimDailyContract` |
| `sim/timers.ts` | Structure/drill build timers, completion | `startBuild`, `completeTimers`, `startDrillInstall`, `completeDrillInstall`, `completeTimers`, `canAffordUpgrade` |
| `sim/processor.ts` | Auto-process and smelting | `runAutoProcess`, `smelt`, `canSmelt`, `setAutoProcess`, `branchOf`, `startBranchUpgrade` |
| `sim/enhancers.ts` | Enhancer probability, drop, equip/merge/unequip | `processOre`, `slotCount`, `mergeEnhancers`, `equipEnhancer`, `unequipEnhancer` |

**Section sources**
- [shared/src/sim/state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [shared/src/sim/mining.ts:1-20](../../../shared/src/sim/mining.ts#L1-L20)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)
- [shared/src/sim/megavein.ts:1-11](../../../shared/src/sim/megavein.ts#L1-L11)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)
- [shared/src/sim/timers.ts:1-5](../../../shared/src/sim/timers.ts#L1-L5)
- [shared/src/sim/processor.ts:1-15](../../../shared/src/sim/processor.ts#L1-L15)
- [shared/src/sim/enhancers.ts:1-14](../../../shared/src/sim/enhancers.ts#L1-L14)

### The barrel export contract
`shared/src/index.ts` re-exports everything clients and servers need from a single location: `types`, `config`, `palette`, `rng`, `asteroid`, and each `sim/*` module. It does not re-export individual sub-paths — `shared/package.json` only declares `"exports": { ".": "./src/index.ts" }`, meaning callers resolve `@novus/shared` → `index.ts` exclusively. Consumers therefore always reach every symbol through the public barrel. This design ensures that adding a new symbol means editing one place, and every consumer sees it consistently.

**Section sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

## Architecture Overview
The system follows a strict layering where `@novus/shared` sits at the bottom as the immutable business-kernel layer. `apps/client` renders it; `apps/server` persists it. Neither app can depend on the other, and `shared` must never depend on either.

```mermaid
graph TB
  S["@novus/shared<br/>types · config · palette · rng · asteroid · sim/*"]
  C["@novus/client<br/>phaser + UI"]
  E["@novus/server<br/>express · better-sqlite3 · ws"]

  C -->|"import * from '@novus/shared'"| S
  E -->|"import * from '@novus/shared'"| S

  subgraph "Shared boundary (no app deps)"
    T["types.ts"]
    G["config.ts"]
    P["palette.ts"]
    R["rng.ts"]
    A["asteroid.ts"]
    SI["sim/"]
  end

  S --> T
  S --> G
  S --> P
  S --> R
  S --> A
  S --> SI
```

**Diagram sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

The boundary rule is enforced structurally: `shared/package.json` has no `dependencies`, while `apps/client` and `apps/server` each declare `@novus/shared` explicitly. The client additionally depends on `phaser`; the server additionally depends on `better-sqlite3`, `express`, and `ws`. Because the shared package carries no dependencies, any accidental import of a browser-only or server-only module inside `shared` would immediately break the other consumer's build.

**Section sources**
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

## Detailed Component Analysis

### Shared barrel as the single import surface
Both applications import the same named symbols from the same path. Client-side consumption includes faction metadata, structures, weapons, ore levels, radar behavior, energy/autotap helpers, quotas, vein scanning, tap credit, and daily yield — all resolved once through the barrel. Server-side consumption covers the full mutator surface plus types used by routing.

```mermaid
sequenceDiagram
  participant Client as "@novus/client"
  participant Barrel as "@novus/shared<br/>index.ts"
  participant SimMining as "sim/mining.ts"
  participant SimBase as "sim/base.ts"
  participant SimDaily as "sim/daily.ts"

  Client->>Barrel: import { ..., applyTapCredited, rollTap, ... }
  Barrel->>SimMining: re-export mining.*
  Barrel->>SimBase: re-export base.*
  Barrel->>SimDaily: re-export daily.*
  Client->>SimMining: rollTap(state, rng, vein, mul)
  Client->>SimBase: applyAutoTaps(state, now, rng)
  SimBase->>SimDaily: dailyYield(state)
  SimMining-->>Client: PlayerState
```

**Diagram sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/sim/mining.ts:1-20](../../../shared/src/sim/mining.ts#L1-L20)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)

**Section sources**
- [apps/client/src/ui/hud.ts:1-20](../../../apps/client/src/ui/hud.ts#L1-L20)
- [apps/client/src/main.ts:1-15](../../../apps/client/src/main.ts#L1-L15)
- [apps/client/src/store.ts:1-20](../../../apps/client/src/store.ts#L1-L20)
- [apps/client/src/scenes/MineScene.ts:1-20](../../../apps/client/src/scenes/MineScene.ts#L1-L20)

### Server settle-and-save contract
`apps/server/src/actions.ts` defines `settle(state, now, rng, newId, options)`, which is the canonical way to advance a player's state to the current moment. It composes the deterministic steps in a fixed order:

1. `rolloverDaily(completeTimers(settleMegaVein(state, now), now), now)` — expire mega-vein, finish builds/drills, change day if past `DAY_MS` boundary.
2. `applyAutoTaps(ready, now, rng)` — accrue energy and run free/expensive autotaps over elapsed time.
3. `runAutoProcess(auto.state, now, rng, newId)` — process stock into higher ore levels or enhancers.
4. `autoScanVeins(processed, rng)` — optionally scan veins (disabled by `options.autoScan === false` for manual scans).
5. `expireCommands(scanned, now)` — drop expired commands.
6. `syncPendingDrill(trackProgress(state, expired))` — drain progress pools against accepted commands and enable pending drills.
7. Slot-cap guard, command interval guard, and finally generate a new command if slots allow.

Every mutating HTTP route calls `settle()`, then persists the result. Every read path wraps the loaded value in `settle(load(...))` before answering, guaranteeing freshness. Because `settle` composes only pure, deterministic functions receiving explicit `now` and `rng`, the same inputs always produce the same outputs — enabling offline ticks, replay, and equality-based diff tests.

```mermaid
flowchart TD
  Start(["Mutate route"]) --> Load["load(playerId)"]
  Load --> Settle["settle(state, now, rng, newId)"]
  Settle --> Save["save(playerId, nextState)"]
  Save --> Response(["Return ack/response"])

  StartRead(["Read route"]) --> LoadR["load(playerId)"]
  LoadR --> SettleR["settle(load(...), now, rng, newId)"]
  SettleR --> Response

  subgraph "settle composition"
    S1["settleMegaVein"] --> S2["completeTimers"]
    S2 --> S3["rolloverDaily"]
    S3 --> S4["applyAutoTaps"]
    S4 --> S5["runAutoProcess"]
    S5 --> S6["autoScanVeins"]
    S6 --> S7["expireCommands"]
    S7 --> S8["trackProgress + syncPendingDrill"]
    S8 --> S9["command slot guard + generateCommand"]
  end
```

**Diagram sources**
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [shared/src/sim/megavein.ts:1-11](../../../shared/src/sim/megavein.ts#L1-L11)
- [shared/src/sim/timers.ts:1-5](../../../shared/src/sim/timers.ts#L1-L5)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/processor.ts:1-15](../../../shared/src/sim/processor.ts#L1-L15)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)

**Section sources**
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [apps/server/src/repo.ts:1-30](../../../apps/server/src/repo.ts#L1-L30)
- [apps/server/src/app.ts:1-80](../../../apps/server/src/app.ts#L1-L80)

### Deterministic RNG seed injection
`mulberry32` is imported by the server entry and passed through the app context so that `settle` receives a reproducible sequence. Tests import it directly to pin outcomes. This is the mechanism that turns a `PlayerState` plus `now` plus seed into a fully repeatable transformation.

**Section sources**
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

### Client consumption pattern
The client uses `@novus/shared` for render-time calculations (quotas, probabilities, formatting windows, faction identity, structure info, ore levels, radar blocks, capacity) and for reading state produced by the server. It never calls server-only APIs — those live under `apps/server/src/`.

**Section sources**
- [apps/client/src/ui/hud.ts:1-20](../../../apps/client/src/ui/hud.ts#L1-L20)
- [apps/client/src/main.ts:1-15](../../../apps/client/src/main.ts#L1-L15)

### Server side-only consumers of shared
Several server modules import narrowly scoped shared symbols rather than wholesale barrel access, keeping dependency edges visible:

- `factions.ts` imports `FACTIONS`.
- `auth.ts` imports `FACTIONS`, `FactionId`, `PlayerState`.
- `desant.ts` imports `Enhancer`, `FactionId`.
- `chipwar.ts` imports `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `DEPOSIT_WINDOW_MS`.
- `season.ts` imports `FACTIONS`, `MAX_DRILL_LEVEL`, `PLACE_MULTIPLIER`, `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `FactionId`.

This selective style helps reviewers confirm that the server only pulls what it needs and that no platform-dependent code is being pulled transitively.

**Section sources**
- [apps/server/src/factions.ts:1-5](../../../apps/server/src/factions.ts#L1-L5)
- [apps/server/src/auth.ts:1-5](../../../apps/server/src/auth.ts#L1-L5)
- [apps/server/src/chipwar.ts:1-5](../../../apps/server/src/chipwar.ts#L1-L5)
- [apps/server/src/season.ts:1-5](../../../apps/server/src/season.ts#L1-L5)

## Dependency Analysis
The dependency graph is acyclic with respect to packages, and strictly one-directional across layers.

```mermaid
graph LR
  subgraph "Package Dependencies"
    CLIENT["@novus/client"]
    SERVER["@novus/server"]
    SHARED["@novus/shared"]
    PHASER["phaser"]
    SQLITE["better-sqlite3"]
    EXPRESS["express"]
    WS["ws"]
  end

  CLIENT --> SHARED
  CLIENT --> PHASER
  SERVER --> SHARED
  SERVER --> SQLITE
  SERVER --> EXPRESS
  SERVER --> WS
  SHARED -->|"no project dependencies"| SHARED
```

**Diagram sources**
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

Within `shared`, internal module edges are carefully constrained and documented below.

```mermaid
graph TD
  T["types.ts"]
  C["config.ts"]
  P["palette.ts"]
  R["rng.ts"]
  A["asteroid.ts"]
  ST["sim/state.ts"]
  M["sim/mining.ts"]
  B["sim/base.ts"]
  V["sim/veins.ts"]
  K["sim/commands.ts"]
  MV["sim/megavein.ts"]
  D["sim/daily.ts"]
  TM["sim/timers.ts"]
  PR["sim/processor.ts"]
  EN["sim/enhancers.ts"]

  ST --> D
  ST --> V
  ST --> A
  ST --> C
  M --> C
  M --> R
  B --> C
  B --> M
  B --> D
  B --> V
  B --> R
  V --> C
  V --> M
  V --> A
  V --> D
  V --> R
  K --> C
  K --> M
  K --> R
  K --> B
  MV --> C
  MV --> M
  MV --> V
  MV --> R
  D --> C
  TM --> C
  PR --> C
  PR --> EN
  PR --> TM
  EN --> C
  EN --> M
```

**Diagram sources**
- [shared/src/sim/state.ts:1-8](../../../shared/src/sim/state.ts#L1-L8)
- [shared/src/sim/mining.ts:1-20](../../../shared/src/sim/mining.ts#L1-L20)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)
- [shared/src/sim/megavein.ts:1-11](../../../shared/src/sim/megavein.ts#L1-L11)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)
- [shared/src/sim/timers.ts:1-5](../../../shared/src/sim/timers.ts#L1-L5)
- [shared/src/sim/processor.ts:1-15](../../../shared/src/sim/processor.ts#L1-L15)
- [shared/src/sim/enhancers.ts:1-14](../../../shared/src/sim/enhancers.ts#L1-L14)

The critical observation is that every `sim/*` module depends only on `../config`, `../types`, `../rng`, `../asteroid`, and sibling `sim/*` modules. Nothing imports anything outside `shared`. This is what allows the same module graph to be evaluated in Node (server) and in the browser (client) without modification.

**Section sources**
- [shared/src/sim/mining.ts:1-20](../../../shared/src/sim/mining.ts#L1-L20)
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)
- [shared/src/sim/megavein.ts:1-11](../../../shared/src/sim/megavein.ts#L1-L11)
- [shared/src/sim/daily.ts:1-5](../../../shared/src/sim/daily.ts#L1-L5)
- [shared/src/sim/timers.ts:1-5](../../../shared/src/sim/timers.ts#L1-L5)
- [shared/src/sim/processor.ts:1-15](../../../shared/src/sim/processor.ts#L1-L15)
- [shared/src/sim/enhancers.ts:1-14](../../../shared/src/sim/enhancers.ts#L1-L14)

## Performance Considerations
- **Idempotence over mutability.** All sim functions accept state and return a new state object; none mutate in place except during the narrow inner loop of `applyAutoTaps`, which intentionally reuses a temporary `next` accumulator and returns a freshly spread object. This makes repeated calls safe and enables cheap equality checks.
- **Batched reads and writes.** `storageUsed` iterates over stock keys and `takeFromStock` walks `ORE_LEVELS × ALL_COLORS`. These loops are small and bounded (at most 5 × 5 = 25 entries), so the cost is negligible relative to network or disk. Autotap looping is capped by `OFFLINE_AUTOTAP_CAP_MS` and by storage capacity.
- **Off-line cap.** Both autotaps and auto-processing clamp elapsed time to a ceiling (`OFFLINE_AUTOTAP_CAP_MS` for autotaps, `AUTO_PROCESS_CATCHUP_MS` for processor catch-up), ensuring unbounded logins do not spin forever.
- **Channel separation.** Because balance constants live in exactly one place, changing a number like `LEVEL_BASE_CHANCE` instantly affects server authority and client predictions alike — a single edit is the optimization for consistency.

## Troubleshooting Guide

### Circular-import errors
`shared` modules may import each other, but cycles should be avoided. The established pattern breaks potential circles by funneling cross-cutting values through `config`/`types`:

- `sim/base.ts` needs `simulate.mining` helpers (`applyTapCredited`, `autoTapRate`, `oreKey`, `storageCapacity`, `storageUsed`), `sim/daily.ts` (`dailyYield`), and `sim/veins.ts` (`consumeAnyVein`).
- `sim/veins.ts` imports `sim/mining.ts` only for `oreKey` and `sim/daily.ts` for `dailyYield`.
- `sim/commands.ts` imports `sim/base.ts` only for `accrueEnergy` and `sim/mining.ts` for `oreKey`.
- `sim/processor.ts` imports `sim/enhancers.ts` (`processOre`) and `sim/timers.ts` (`startBuild`).

If you see `Cannot access '...' before initialization` at import time, the cycle likely involves importing a function before it is defined, or a top-level call at module load. Prefer deferring cross-module access into function bodies (as `autoProcessIntervalMs` and `commandSlots` already do via `config` lookups) or extracting the shared primitive into `types`/`config`.

**Section sources**
- [shared/src/sim/base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [shared/src/sim/veins.ts:1-18](../../../shared/src/sim/veins.ts#L1-L18)
- [shared/src/sim/commands.ts:1-13](../../../shared/src/sim/commands.ts#L1-L13)
- [shared/src/sim/processor.ts:1-15](../../../shared/src/sim/processor.ts#L1-L15)

### Accidentally importing server-only or browser-only modules into `shared`
Because `@novus/shared` has zero dependencies, importing a Node/Browser-only library inside `shared` breaks the other consumer. Symptoms include:

- The client build fails with a missing `node:*` module (e.g. `node:crypto`) — because server-only libraries were pulled in transitively.
- The server build fails with a missing `phaser` reference — because the client bundle was dragged into shared.

Remediation: move the platform-specific code out of `shared` into the app that owns it. For example, `apps/server/src/repo.ts` imports `randomUUID` from `node:crypto` and uses `@novus/shared` types only — keep it there. Similarly, `UI_COLORS` and `TERMINAL_HEX` belong in `palette.ts` because they are pure color tables; the DOM overlay consumes them, but the canvas also consumes the numeric equivalents (`ORE_RGB`, `FACTION_RGB`, `CANVAS_COLORS`), so the palette is genuinely shared, not client-only.

A useful check: `shared/package.json` declares `"private": true` and no `dependencies`. If you add a dependency there, pause — verify it truly belongs in the kernel, not in an app.

**Section sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [apps/server/src/repo.ts:1-30](../../../apps/server/src/repo.ts#L1-L30)
- [shared/src/palette.ts:1-40](../../../shared/src/palette.ts#L1-L40)

### Balance drift between client and server
If a player sees different odds or payouts than the server, the first suspect is duplicated constants. Verify that the client reads `@novus/shared` rather than local copies. Confirm the barrel re-export covers the symbol, and that the server and client both resolve `@novus/shared` from the same workspace root.

**Section sources**
- [apps/client/src/store.ts:1-20](../../../apps/client/src/store.ts#L1-L20)
- [apps/client/src/ui/hud.ts:1-20](../../../apps/client/src/ui/hud.ts#L1-L20)
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)

### Off-by-one or stale reads after login
Always read through `settle(load(...))` on the server, never raw `load(...)`. A raw load bypasses energy accrual, autotaps, auto-process, auto-scan, command expiry, progress tracking, pending-drill syncing, and day rollover — returning a snapshot that is up to hours behind. On the client, ensure display reads come from the store state produced by the server, not a local clone.

**Section sources**
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [apps/server/src/repo.ts:1-30](../../../apps/server/src/repo.ts#L1-L30)

## Conclusion
`@novus/shared` is the single source of truth for Novus-9. Its barrel index re-exports domain types, tunable constants, color tables, RNG helpers, asteroid geometry, and pure simulation functions. Both `@novus/client` and `@novus/server` import identically from `'@novus/shared'`, which guarantees balance numbers are never duplicated. The boundary rules are structural and mechanical: `shared` depends on nothing application-specific; the client depends on `shared` plus phaser; the server depends on `shared` plus `better-sqlite3`/`express`/`ws`. Consequently, every mutating route calls `settle()` then `save()`, and every read calls `settle(load(...))`, leveraging the fact that shared sim functions are deterministic and idempotent given the same inputs. Following the troubleshooting guidance — avoiding circular imports, keeping platform-specific code out of `shared`, and always passing reads and writes through `settle` — keeps the architecture consistent across the browser and Node bundles.