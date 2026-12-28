# Implementation Plans (Task Ordering / Dependencies)

<cite>
**Referenced Files in This Document**
- [2026-12-14-novus9-implementation.md](file://../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [2026-12-14-novus9-idle-design.md](file://../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-22-asteroid-generator-design.md](file://../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-16-novus9-month-pacing-design.md](file://../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [01-core-loop-and-economy.md](file://../../../../docs/gdd/01-core-loop-and-economy.md)
- [config.ts](file://../../../../shared/src/config.ts)
- [rng.ts](file://../../../../shared/src/rng.ts)
- [index.ts](file://../../../../shared/src/index.ts)
- [vitest.config.ts](file://../../../../vitest.config.ts)
- [package.json](file://../../../../package.json)
- [pacing-ev.test.ts](file://../../../../shared/test/pacing-ev.test.ts)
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

The `docs/superpowers/plans` directory holds four chronological, task-ordered execution plans that translate design specifications into shippable work items for the Novus 9 idle mining game. Each plan is written as a checklist using `- [ ]` syntax; every task breaks down into numbered steps — "write a failing test", "verify it fails", "implement", "verify it passes", "commit one logical change". Tasks declare which files they modify or create, which interfaces they consume and produce, and exactly which shell command to run at each step. This document explains how the plans relate to each other, how later tasks depend on earlier foundation pieces, and how an agent worker should execute them sequentially through subagent-driven-development.

The plans cover four distinct development phases:

| Plan | Date | Phase | Focus |
|---|---|---|---|
| `2026-12-14-novus9-implementation.md` | Dec 14 | Foundation | Global constraints, npm workspaces, strict TypeScript, shared exports, player/mining schemas, constants |
| `2026-12-19-novus9-balance-curve-edits.md` | Dec 19 | Balance | GDD E1–E10 edits: enhancer stacking ban, relative resonance curve, constant updates, daily contracts, pacing guard |
| `2026-12-21-review-fixes.md` | Dec 21 | Bugfixes | P1–P3 review findings: offline energy accumulation, teleport contribution exploit, per-tap rarity check, server resilience |
| `2026-12-22-asteroid-generator.md` | Dec 22 | New Feature | Deterministic asteroid body generator and vein-to-node index migration |

All four plans share the same working conventions described below, so understanding this shared layer once unlocks reading any of the plans.

## Project Structure

The repository is an npm workspace project with three top-level packages declared under the root `package.json`:

```mermaid
graph TB
    Root["Root package<br/>novus9"] --> Shared["@novus/shared"]
    Root --> Server["apps/server"]
    Root --> Client["apps/client"]
    Shared --> Sim["sim/* pure functions"]
    Shared --> Config["config.ts constants"]
    Shared --> Types["types.ts schemas"]
    Shared --> Index["index.ts barrel export"]
    Client --> Clock["clock.ts server time offset"]
    Client --> Api["api.ts clock sync"]
    Client --> Store["store.ts prediction queue"]
    Client --> Screens["ui/screens.ts HUD markup"]
    Server --> Actions["actions.ts settle()"]
    Server --> Repo["repo.ts session persistence"]
    Server --> Limiter["limiter.ts buckets"]
    Server --> Season[\"season.ts ticks\"]
```

**Diagram sources**
- [package.json](file://../../../../package.json)
- [index.ts](file://../../../../shared/src/index.ts)

The root `package.json` declares `"workspaces": ["shared", "apps/server", "apps/client"]` and scripts that delegate to workspaces via `-w`. The workspace root also holds `tsconfig.base.json` (shared compiler options) and `vitest.config.ts` (global alias mapping `@novus/shared` → `shared/src/index.ts`, plus test file globs for `shared`, `apps/server`, and `apps/client`).

**Section sources**
- [package.json](file://../../../../package.json)
- [vitest.config.ts](file://../../../../vitest.config.ts)
- [index.ts](file://../../../../shared/src/index.ts)

## Core Components

### The Plan-to-Spec Linkage Pattern

Every plan opens with the same elements that define its contract:

1. **Goal** — one sentence describing what the phase delivers (build the vertical idle game, apply balance curve edits, fix review defects, generate asteroids).
2. **Architecture** — which layers are touched and why, e.g. "rules stay in pure TypeScript in `shared/`, no server or Phaser dependencies".
3. **Tech Stack** — exact versions: Node 22, TypeScript 5.9, Vitest, Express, better-sqlite3, ws, Vite 8, Phaser 3, vite-plugin-singlefile.
4. **Spec** — the upstream spec file(s) that authorize the change, e.g. `docs/superpowers/specs/2026-12-14-novus9-idle-design.md` or `docs/superpowers/specs/2026-12-22-asteroid-generator-design.md`.
5. **Global Constraints** — non-negotiable rules for the whole plan: single-package source of truth for balances, Russian UI text, UTC timezone handling, secrets from environment only, commit messages in English format `feat:` / `fix:` / `test:` / `chore:` / `docs:`, one commit per logical change.

A critical recurring convention is the **no-new-dependencies** rule: plans must not add runtime dependencies; `shared` must remain dependency-free except for the PRNG (`mulberry32` from `shared/src/rng.ts`).

**Section sources**
- [2026-12-14-novus9-implementation.md](file://../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

### Task Template Used by All Plans

Each task in every plan follows a fixed five-step template:

```mermaid
flowchart TD
    Start(["Task start"]) --> Step1["Step 1: write failing test<br/>with exact path + snippet"]
    Step1 --> Step2["Step 2: run test and confirm FAIL<br/>expected error message quoted"]
    Step2 --> Step3["Step 3: implement the change<br/>exact file path and line range"]
    Step3 --> Step4["Step 4: run test again and confirm PASS"]
    Step4 --> Step5["Step 5: git add + commit<br/>files listed explicitly, English msg"]
    Step5 --> End(["Task done"])
```

The plan-to-spec linkage is enforced by requiring the exact spec clause that justifies each edit, and by checking expectations against the constants declared in `shared/src/config.ts`. When a constant changes, dependent tests are updated alongside it — the plan always lists the full set of affected test files in the "Map of files" table.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Architecture Overview

The four plans operate on the same layered architecture, but progressively widen the surface area of change. The diagram below shows how later plans reuse foundations established by earlier ones.

```mermaid
graph TB
    subgraph "Foundation (Plan 1)"
        Cfg["shared/src/config.ts<br/>constants"]
        Types["shared/src/types.ts<br/>PlayerState, Command, WeaponDef..."]
        Index["shared/src/index.ts<br/>barrel exports"]
        VCfg["vitest.config.ts<br/>@novus/shared alias"]
    end

    subgraph "Balance Edits (Plan 2)"
        Enhancers["shared/src/sim/enhancers.ts<br/>equipEnhancer + null guard"]
        Mining["shared/src/sim/mining.ts<br/>levelChance relative resonance"]
        Screen["apps/client/src/ui/screens.ts<br/>drill screen refusal text"]
        EV["shared/test/pacing-ev.test.ts<br/>EV guard"]
    end

    subgraph "Review Fixes (Plan 3)"
        Base["shared/src/sim/base.ts<br/>energy, contribution, daily limits"]
        Processor["shared/src/sim/processor.ts<br/>auto-process remainder"]
        Megavein["shared/src/sim/megavein.ts<br/>free spot selection"]
        App["apps/server/src/app.ts<br/>session, validation"]
        Repo["apps/server/src/repo.ts<br/>JSON.parse resilience"]
        Clock["apps/client/src/clock.ts<br/>serverNow offset"]
        Store["apps/client/src/store.ts<br/>prediction queue"]
    end

    subgraph "Asteroid Generator (Plan 4)"
        Asteroid["shared/src/asteroid.ts<br/>seed/shape/nodeCount/startingNodes"]
        Veins["shared/src/sim/veins.ts<br/>spot → node index"]
        State["shared/src/sim/state.ts<br/>createPlayerState veins"]
        MineScene["apps/client/src/scenes/MineScene.ts<br/>2.5D canvas drawing"]
    end

    Cfg --> Enhancers
    Cfg --> Mining
    Types --> Enhancers
    Index --> Asteroid
    Asteroid --> Veins
    Veins --> State
    Base --> App
    Base --> Store
```

**Diagram sources**
- [config.ts](file://../../../../shared/src/config.ts)
- [index.ts](file://../../../../shared/src/index.ts)
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Detailed Component Analysis

### Plan 1 — 2026-12-14-novus9-implementation.md (Global Constraints and Foundation)

This plan establishes the entire build and type foundation. Its global constraints require Node 22, npm workspaces (`shared`, `apps/server`, `apps/client`), TypeScript strict mode, importing common types only through `@novus/shared`, all balance numbers living in `shared/src/config.ts`, pure-function simulators `(state, args, rng) => state`, Russian UI text, UTC+3 Moscow time handling (the chipwar hour is stored as `CHIPWAR_HOUR_UTC = 17`), a single-file Vite bundle without CDN, vertical 9:16 viewport (360×640 to 430×932), secrets from environment variables only, and commit messages in English `feat:` / `fix:` / `test:` / `chore:` / `docs:` format.

**Task 1** creates the project skeleton: root `package.json`, `tsconfig.base.json`, `vitest.config.ts`; then `shared/package.json`, `shared/tsconfig.json`, `shared/src/types.ts`, `shared/src/config.ts`, `shared/src/index.ts`; plus `shared/test/config.test.ts` and `.gitignore` updates for `.env`, `apps/client/dist`, and `apps/server/data`.

The produced interfaces form the public contract of `@novus/shared`:

| Type | Purpose |
|---|---|
| `PlayerState` | Player-owned fields: faction, drill, mining records, stock, energy ledger, structures, enhancers, commands, contribution/processed/deposited counters, weapons list, autoTap flag |
| `Enhancer { id, type, level, slot }` | Equipped upgrade in a slot (or null when unequipped) |
| `Command { id, kind, color, oreLevel, target, progress, rewardContribution, rewardEnergy, expiresAt, accepted }` | Accepted mine/process/deposit order |
| `WeaponDef { id, faction, name, cost, power, rare, auto }` | Faction weapon definition |
| `TapDrop { level, color, amount }` | Single ore drop result |
| `TapResult { base, rare }` | Tap outcome carrying optional rare drop |
| `BaseColor`, `OreColor`, `OreLevel`, `StructureId`, `EnhancerType`, `FactionId`, `CommandKind` | Literal union enums used across the sim |

Constants produced include `ORE_LEVELS`, `BASE_COLORS`, `ALL_COLORS`, and the per-level quota table `QUOTA_BY_LEVEL` plus its accessor `quotaFor(level, color)`. Later tasks are expected to build directly on this foundation: they import from `@novus/shared` rather than duplicating types, read constants only from `shared/src/config.ts`, and rely on the vitest alias plus the workroot scripts (`npm test`, `npm run build`, `npm run e2e`, `npm run dev:server`, `npm run dev:client`) for verification. The documented structure implies subsequent tasks extend `types.ts` and `config.ts` while keeping `shared` free of runtime dependencies.

**Section sources**
- [2026-12-14-novus9-implementation.md](file://../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [package.json](file://../../../../package.json)
- [vitest.config.ts](file://../../../../vitest.config.ts)
- [config.ts](file://../../../../shared/src/config.ts)

### Plan 2 — 2026-12-19-novus9-balance-curve-edits.md (GDD E1–E10 Map)

This plan applies balance curve edits from GDD §6 E1–E10. It explicitly states that the server is not changed — `equipEnhancer` returning `null` already propagates through `act`, which returns 400. The pacing EV guard lives in `shared/test/pacing-ev.test.ts`. Its literal values required per edit are:

| Edit | Required Change |
|---|---|
| E1 | Ban a second enhancer of the same type in another slot |
| E2 | Resonance becomes relative: `base × (1 + 0.25 × level)` |
| E3 | `RARE_BASE_CHANCE = 0.12` |
| E4 | Quota level 5 = 2500/1250 |
| E5 | Timer drill 4→5 = 36 hours |
| E6 | `COLORED_VEIN_CHANCE = 0.12` |
| E7 | Decision: leave as is (documentation only) |
| E8 | Upper ladder step `main 800 → 600` |
| E9 | Process contract targets = `[100,150,250,350,450]` |
| E10 | Decision: do not change (documentation only) |

#### File Responsibility Map

| File | Responsibility |
|---|---|
| `shared/src/sim/enhancers.ts` | `equipEnhancer` denies duplicate enhancer type in a slot (E1) |
| `shared/src/sim/mining.ts` | `levelChance` makes resonance multiply base next-level chance (E2) |
| `shared/src/config.ts` | Constants E2, E3, E4, E5, E6, E8, E9 |
| `apps/client/src/ui/screens.ts` | Drill screen "Equip" button and refusal reason (E1) |
| `shared/test/enhancers.test.ts`, `mining.test.ts`, `config.test.ts`, `daily.test.ts`, `veins.test.ts` | Updated expectations |
| `apps/client/test/screens.test.ts` | Drill screen refusal reason test |
| `shared/test/pacing-ev.test.ts` | New EV guardian for the 30–35 day curve |
| `docs/gdd/01-core-loop-and-economy.md`, `docs/players/*.md` | Number synchronization and E7/E10 statuses |

#### Sequence of Tasks

```mermaid
sequenceDiagram
    participant Worker as "Agent Worker"
    participant EnhancersTest as "enhancers.test.ts"
    participant Enhancers as "shared/src/sim/enhancers.ts"
    participant ScreensTest as "screens.test.ts"
    participant Screens as "apps/client/src/ui/screens.ts"
    participant MiningTest as "mining.test.ts"
    participant Config as "shared/src/config.ts"
    participant EV as "pacing-ev.test.ts"

    Worker->>EnhancersTest: Step 1 write failing test
    Worker->>EnhancersTest: Step 2 run -> FAIL
    Worker->>Enhancers: Step 3 equipEnhancer null-guard
    Worker->>EnhancersTest: Step 4 run -> PASS
    Worker->>ScreensTest: Step 1 write failing test
    Worker->>ScreensTest: Step 2 run -> FAIL
    Worker->>Screens: Step 3 drill markup refusal text
    Worker->>ScreensTest: Step 4 run -> PASS
    Worker->>MiningTest: Step 1 add ENHANCER_RESONANCE_PER_LEVEL import + test
    Worker->>Config: Step 3 update constants E2/E3/E4/E5/E6
    Worker->>MiningTest: Step 4 run -> PASS
    Worker->>EV: Step 5 verify EV curve 30-35 days
```

**Diagram sources**
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [pacing-ev.test.ts](file://../../../../shared/test/pacing-ev.test.ts)

Key detail on E2: `levelChance(state, level)` for `level === drill + 1` returns `min(1, LEVEL_BASE_CHANCE[level] × (1 + резонанс × ENHANCER_RESONANCE_PER_LEVEL))`; other levels are unchanged.

Key detail on the drill screen (E1): the render block computes `sameType` and `equipWhy`, renders `data-equip` buttons with `disabled` when refused, and appends a `.why` div with the refusal string.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [pacing-ev.test.ts](file://../../../../shared/test/pacing-ev.test.ts)

### Plan 3 — 2026-12-21-review-fixes.md (P1–P3 Review Findings)

This plan closes confirmed review defects in rules, economy, client sync, and server resilience. Unlike Plan 2 it does not touch balance constants — new constants are allowed only where a task explicitly introduces them, such as `SESSION_TTL_MS`. Changes flow first into pure rules in `shared/` and precise server calls, then into client-side server time, safe predictions, and sequential request queues, ending with server validation, robust DB loading, and background struct hygiene. Each task finishes with its own commit and its own test.

#### File Responsibility Map

| File | Responsibility |
|---|---|
| `shared/src/sim/base.ts` | Offline energy, teleport contribution, daily tap limit, fractional auto-tap |
| `shared/src/sim/processor.ts` | Auto-process timer remainder preservation |
| `shared/src/sim/megavein.ts` | Free megavein spot selection |
| `apps/server/src/actions.ts` | Offline order catch-up in `settle()` |
| `apps/server/src/app.ts` | `serverTime`, strict `megaHits`, login/body errors, session expiry |
| `apps/server/src/repo.ts` | Resilient `JSON.parse`, session cleanup and expiry |
| `apps/server/src/limiter.ts` | Inactive bucket cleanup |
| `apps/server/src/season.ts` | `checkFinal` every tick, not only after ČV |
| `apps/server/src/config.ts` | `SESSION_TTL_MS` |
| `apps/client/src/clock.ts` | Client-server time offset, `serverNow()` |
| `apps/client/src/api.ts` | Clock sync from `serverTime` response |
| `apps/client/src/store.ts` | Predictions with daily limit, megavein activity, request queue, `run` after flush |
| `apps/client/src/ui/screens.ts`, `ui/hud.ts`, `main.ts` | Timers via `serverNow()`, energy checks in buttons |
| `apps/client/src/scenes/MineScene.ts` | Correct out-of-queue overflow feedback, stop megavein twin |
| `apps/client/src/platform.ts` | Safe `localStorage` in `devUid` |

#### Task Progression Flow

```mermaid
flowchart TD
    T1["Task 1: offline energy<br/>accumulates over all elapsed time"] --> T2["Task 2: teleport contribution<br/>no fragmentation exploit"]
    T2 --> T3["Task 3: per-tap daily rarity<br/>check inside a tap batch"]
    T3 --> T4["Task 4: processor remainder<br/>preserved across sessions"]
    T4 --> T5["Task 5: megavein free spot<br/>selection fix"]
    T5 --> T6["Task 6: server actions settle()<br/>offline order catch-up"]
    T6 --> T7["Task 7: server app.ts<br/>serverTime, strict megaHits, session TTL"]
    T7 --> T8["Task 8: repo limiter season<br/>resilient JSON.parse, bucket cleanup, checkFinal"]
    T8 --> T9["Task 9: client clock.ts<br/>offset serverNow()"]
    T9 --> T10["Task 10: client api store screens hud scenes platform<br/>sync, predictions, queue, timers, localStorage"]
```

**Diagram sources**
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)

Task 1's interface: `applyAutoTaps` uses `OFFLINE_AUTOTAP_CAP_MS` to bound only the auto-tap window, while energy generation is computed from `state.energyAt` to `now` and bounded only by reactor capacity. Expected failure reads `expected 480 to be close to 2400` because the current implementation clamps `elapsed` to two hours before computing `generated`.

Task 2's interface: `contributionFor(units)` returns `0` for `units <= 0` and `max(1, floor(units * 0.1))` otherwise. `sendOre` credits `contributionFor(paid.deposited + units) - contributionFor(paid.deposited)`, so total contribution depends on cumulative deposited ore, not on number of requests. Expected failure reads `expected 10 to be 1` since each unit send currently awards the minimum of 1.

Task 3 changes both the pure rule in `shared/src/sim/base.ts` and the wiring in `apps/server/src/app.ts` lines 171 and 195–198, ensuring the daily rarity check runs on each individual tap within a batch rather than only once per batch.

**Section sources**
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)

### Plan 4 — 2026-12-22-asteroid-generator.md (Direct Spec Translation)

This plan is a direct translation of `docs/superpowers/specs/2026-12-22-asteroid-generator-design.md` into executable tasks. Its goal: replace the static asteroid sprite with a procedural 2.5D body whose shape is derived from the player id, and migrate veins from seven fixed spots to generated nodes of that body.

#### Global Constraints Specific to This Plan

- Spec: `docs/superpowers/specs/2026-12-22-asteroid-generator-design.md`, implemented without expanding scope.
- RNG: only `mulberry32` from `shared/src/rng.ts`. Call order is fixed — outline → craters → node count → nodes → relief phases — rearranging changes the shape and thus must not happen without changing the seed.
- Seed: FNV-1a over the `PlayerState.id` string, coerced to `uint32`. Not stored in the DB; no schema migrations.
- Minimum 9 nodes: there were previously 7 fixed spots, so older players' vein indices 0–6 remain valid.
- Colors: only from `shared/src/palette.ts`; no hex literals outside the palette (enforced by `apps/client/test/design-system.test.ts`).
- Commits: one commit = one logical change; only this task's files go in.

#### Exact Run Commands Given in the Plan

| Command | Context |
|---|---|
| `npx vitest run shared/test/asteroid.test.ts` | Single-file run for the generator spec |
| `npm test` | Full test suite |
| `npm run build` | Client single-file bundle build |
| `npm run e2e` | E2E smoke test |
| `npm run dev:server` | Dev server |
| `npm run dev:client` | Dev client |

#### Generator Contract and Generated Interfaces

| Function / Interface | Signature | Notes |
|---|---|---|
| `asteroidSeed(playerId)` | `number` | FNV-1a of id, uint32 |
| `asteroidShape(seed)` | `AsteroidShape` | outline, craters, nodes, heightAt |
| `asteroidNodeCount(seed)` | `number` | Nodes count |
| `asteroidStartingNodes(seed)` | `number[]` | First two node indices |
| `AsteroidNode { x, y }` | `number` pairs | Positions as radius fractions |
| `AsteroidCrater { x, y, r }` | `number` | Crater as radius fraction |
| `AsteroidShape` | object | seed, outline, craters, nodes, heightAt |

Generated constants added to `shared/src/config.ts`:

| Constant | Value Meaning |
|---|---|
| `ASTEROID_NODES_MIN` | 9 — minimum node count |
| `ASTEROID_NODES_MAX` | 13 — maximum node count |
| `ASTEROID_CRATERS_MIN` | 3 — minimum crater count |
| `ASTEROID_CRATERS_MAX` | 5 — maximum crater count |
| `ASTEROID_NODE_MIN_DISTANCE` | 0.2 — inter-node distance as radius fraction |
| `ASTEROID_NODE_RADIUS` | 0.74 — max distance from center as radius fraction |
| `ASTEROID_CRATER_CLEARANCE` | 1.4 — node must be farther from crater center than `r × 1.4` |
| `STARTING_VEIN_COUNT` | 2 — veins given to a new player |

#### Algorithmic Steps of the Generator

```mermaid
flowchart TD
    A["asteroidSeed(id)<br/>FNV-1a → uint32"] --> B["outline<br/>22 vertices, angle step 2PI/22<br/>jitter +/-0.07 rad<br/>radius 0.86 + rnd*0.15"]
    B --> C["craters<br/>3-5 centers at 0.16-0.64 radius<br/>radius 0.11-0.23"]
    C --> D["nodes<br/>9-13 positions uniform disk r=0.74<br/>reject if inside crater<br/>reject if closer than 0.20 to existing node"]
    D --> E["first two nodes = starting nodes"]
    E --> F["relief phases from seed"]
    F --> G["heightAt(x,y) = sum 3 harmonics<br/>phases from seed"]
```

**Diagram sources**
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [2026-12-22-asteroid-generator-design.md](file://../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)

#### Wireframe of Changed Files Across the Codebase

| Layer | File | Change |
|---|---|---|
| `shared/src/config.ts` | Add `ASTEROID_*` constants after `VEIN_SPOTS`, before mega-vein comment |
| `shared/src/asteroid.ts` | Implement `asteroidSeed`/`asteroidShape`/`asteroidNodeCount`/`asteroidStartingNodes` |
| `shared/test/asteroid.test.ts` | Determinism, bounds, crater clearance, node distance, containment, starting nodes |
| `shared/src/index.ts` | Barrel export `./asteroid` |
| `shared/src/sim/veins.ts` | `startingVeins(seed)`, `freeVeinSpots(state)`, `scanVein(state,rng,yieldMul)` |
| `shared/src/sim/megavein.ts` | `rollMegaVein` removes `spotCount`; `createMegaVein` removes `spotCount` |
| `shared/src/sim/state.ts` | `createPlayerState` seeds `veins: startingVeins(asteroidSeed(id))` |
| `apps/server/src/app.ts` | `/api/mine` node index validates against `asteroidNodeCount(asteroidSeed(playerId))`; `rollMegaVein` called without `VEIN_SPOTS.length` |
| `apps/client/src/store.ts` & HUD | `veinTaps: [{ spot, count }]` protocol untouched; HUD `Жилы: N/MAX_VEINS` unchanged |
| `apps/client/src/scenes/MineScene.ts` | Offscreen Canvas 2D draw, shadow, side wall, top face, craters, rim; stop megavein twin |
| `apps/client/src/platform.ts` | Safe `localStorage` in `devUid` |

#### What Must NOT Change

- `MAX_VEINS` stays untouched — the generator must not break the economic balance.
- `VEIN_TAPS_MIN`/`MAX`, `BIG_VEIN_*`, `COLORED_VEIN_CHANCE` remain as before.
- `Vein.spot` is **not renamed**; it keeps meaning as an index into the generated node list rather than a position in a fixed array.
- No schema migration — `spot` already lives in the `veins.spot` column.

#### Cross-Cutting Conventions Restated for This Plan

- Use subagent-driven-development to execute checkboxes strictly in sequence.
- Do not introduce new dependencies.
- Comments, UI text, and commit messages stay Russian per repository convention.
- Regenerate the wiki manually only through `node scripts/export-repowiki.mjs`; never edit `docs/wiki/` by hand.
- One commit per logical change; only files belonging to the current task.

#### Risk Notes Highlighted in the Plan

Two risks call out explicitly in the plan narrative: breaking the RNG call-order contract (which would silently change every player's asteroid shape and their available node indices) and mishandling the `Vein.spot` migration (keeping the field name but changing its semantic meaning requires every consumer to treat the value as a node index rather than a list position). Both are mitigated by keeping the deterministic `mulberry32` ordering and by not touching `MAX_VEINS` or `balance`.

**Section sources**
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [2026-12-22-asteroid-generator-design.md](file://../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)

## Dependency Analysis

The four plans form a linear dependency chain: each plan depends on the artifact produced by the previous one, and within each plan tasks depend on files declared earlier in that plan's task list.

```mermaid
graph LR
    P1["Plan 1<br/>Foundation"] --> P2["Plan 2<br/>Balance Edits"]
    P1 --> P3["Plan 3<br/>Review Fixes"]
    P1 --> P4["Plan 4<br/>Asteroid Generator"]
    P2 --> P4
    P3 --> P4
    P2 -->|"uses"| Cfg["shared/src/config.ts"]
    P3 -->|"mutates"| Base["shared/src/sim/base.ts"]
    P4 -->|"creates"| Ast["shared/src/asteroid.ts"]
    Ast -->|"consumes"| Rng["shared/src/rng.ts"]
    Ast -->|"replaces"| Spots["VEIN_SPOTS"]
    Rng -->|"supplies PRNG"| Base
    Rng -->|"supplies PRNG"| Ast
```

**Diagram sources**
- [2026-12-14-novus9-implementation.md](file://../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

Dependency direction summary:

| Dependent | Depends On | Why |
|---|---|---|
| Plan 2 | Plan 1's `config.ts` constants | E2–E9 mutate these constants; E1/E2 mutate `enhancers.ts`/`mining.ts` that import them |
| Plan 3 | Plan 1's pure rules in `base.ts` | Offline energy and teleport exploits live in those pure functions |
| Plan 4 | Plan 1's `config.ts` + `rng.ts` | Generator adds constants to `config.ts` and consumes `mulberry32` from `rng.ts` |
| Plan 4 | Plan 2's `config.ts` state | Old `VEIN_SPOTS` constant is removed by the same change that adds generator constants |
| Plan 4 | Plan 3's `app.ts` wiring | Server validates node indices against `asteroidNodeCount(asteroidSeed(playerId))` |

## Performance Considerations

These plans prioritize correctness and determinism over optimization, but several performance characteristics matter:

- **Deterministic RNG**: the asteroid generator's fixed call order means re-running the same seed produces identical output without any caching, so repeated computation is acceptable for generation-time cost, but callers must not reorder RNG calls.
- **Pure functions**: every simulator function in `shared/` is pure `(state, args, rng) => state`, which enables exhaustive testing and server replay without I/O during the hot path.
- **Single bundle build**: Plan 1 enforces a single-file Vite build with no external CDN, minimizing network round-trips at startup.
- **Batched taps**: the architecture sends taps in batches, and Plan 3 tightens the per-tap daily rarity check so batching does not bypass the daily limit.
- **Reactor capacity cap**: Plan 3 corrects offline energy accumulation so generation is capped by reactor capacity, avoiding runaway overnight growth.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common failure modes and their expected messages as documented in the plans:

| Symptom | Where Expected | Likely Cause | Resolution |
|---|---|---|---|
| `Failed to resolve import "../src/asteroid"` | `npx vitest run shared/test/asteroid.test.ts` before implementing | Test added before `shared/src/asteroid.ts` exists | Complete Step 4 to create the module |
| `expected { ... } to be null` | `node_modules/.bin/vitest run shared/test/enhancers.test.ts` | Duplicate enhancer type still equips into a second slot | Implement the `sameTypeConflict` guard in `equipEnhancer` |
| `expected 480 to be close to 2400` | `shared/test/base.test.ts` | `elapsed` clamped to 2 hours before energy calculation | Split energy accumulation from the auto-tap window in `applyAutoTaps` |
| `expected 10 to be 1` | `shared/test/base.test.ts` | Each unit send awards the minimum contribution | Switch `contributionFor` to accumulate on `deposited` |
| Button `data-equip="e2"` missing `disabled` | `apps/client/test/screens.test.ts` | Refusal branch absent from drill markup | Add `equipWhy` and `.why` block to the map render |
| `expected 10 to be 1` in the split-path assertion | `shared/test/base.test.ts` | Fragmentation exploit still active | Credit `contributionFor(paid.deposited + units) - contributionFor(paid.deposited)` |
| Wiki drift after editing `docs/wiki/` | Manual editor | Files are generated | Re-run `node scripts/export-repowiki.mjs` instead |

Verification commands grouped by plan:

| Scope | Command |
|---|---|
| Single-file test | `node_modules/.bin/vitest run <path>` or `npx vitest run shared/test/<file>.test.ts` |
| Full test run | `node_modules/.bin/vitest run` or `npm test` |
| Build | `npm run build` |
| E2E smoke | `node apps/server/test/e2e/smoke.mjs` or `npm run e2e` |
| Type check | `npx tsc --noEmit -p shared/tsconfig.json`, `-p apps/server/tsconfig.json`, `-p apps/client/tsconfig.json` |
| Dev | `npm run dev:server`, `npm run dev:client` |

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md](file://../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](file://../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](file://../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Conclusion

The four plans together describe a disciplined, incrementally verifiable implementation strategy for Novus 9. Plan 1 builds the workspace, TypeScript strict configuration, and the `@novus/shared` type/constant contract that every later plan consumes. Plan 2 mutates a small, well-scoped surface — enhancer stacking, resonance curvature, constants, drill-screen refusal text — and gates balance validity with an EV curve check covering the 30–35 day target. Plan 3 closes real defects found in a full code review, moving from pure rules outward to client/server wiring while forbidding any balance constant changes. Plan 4 translates a detailed spec into deterministic generator code, migrates veins from fixed spots to generated node indices, and carefully protects equilibrium values like `MAX_VEINS`.

Across all four plans, the execution discipline is uniform: checkbox-tracked steps, fail-then-pass test loops, explicit `git add` per task, English commit messages in standard categories, no new dependencies, Russian comments and UI text, and regeneration of the wiki only through the script. Following the plans strictly in this order guarantees that each logical change is isolated, tested before it becomes green, and committed alone.