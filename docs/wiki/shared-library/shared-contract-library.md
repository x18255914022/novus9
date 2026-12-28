---
title: "Using @novus/shared from Client and Server"
source: qoder-repowiki
slug: "shared-contract-library"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Using @novus/shared from Client and Server

<cite>
**Referenced Files in This Document **
- [shared/package.json](../../../shared/package.json)
- [shared/src/index.ts](../../../shared/src/index.ts)
- [shared/src/types.ts](../../../shared/src/types.ts)
- [shared/src/config.ts](../../../shared/src/config.ts)
- [shared/src/palette.ts](../../../shared/src/palette.ts)
- [shared/src/rng.ts](../../../shared/src/rng.ts)
- [shared/src/asteroid.ts](../../../shared/src/asteroid/shape.ts)
- [shared/src/sim/base.ts](../../../shared/src/sim/base.ts)
- [apps/server/test/base.test.ts](../../../apps/server/test/base.test.ts)
- [apps/server/test/mine.test.ts](../../../apps/server/test/mine.test.ts)
- [apps/server/src/repo.ts](../../../apps/server/src/repo.ts)
- [apps/client/test/store.test.ts](../../../apps/client/test/store.test.ts)
- [apps/client/src/ui/format.ts](../../../apps/client/src/ui/format.ts)
- [vitest.config.ts](../../../vitest.config.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Package Contract](#package-contract)
3. [Barrel Architecture](#barrel-architecture)
4. [Single Source of Truth Rule](#single-source-of-truth-rule)
5. [Import Patterns](#import-patterns)
6. [Settle Workflow Pattern](#settle-workflow-pattern)
7. [Testing Setup and Deterministic RNG](#testing-setup-and-deterministic-rng)
8. [Extension Points](#extension-points)
9. [Common Mistakes](#common-mistakes)
10. [Conclusion](#conclusion)

## Introduction

`@novus/shared` is the single, versioned balance surface for Novus 9. Both the game client and the server derive their visible mechanics, UI colors, timing values, type literals, and random-number behavior from this package. Its manifest marks the package as a private workspace entry while exposing `src/index.ts` as the module resolution point under the name `@novus/shared`.

This document explains how to consume the package correctly, how the barrel re-exports connect simulation functions to applications, and why duplicating constants or literal types anywhere outside the shared layer breaks consistency and makes tests unreliable. It includes practical settle-style examples, deterministic testing guidance with `mulberry32`, and an ordered checklist for adding extensions safely.

The primary consumers described here are:

| Consumer | Typical responsibility |
|---|---|
| Client application | Reads balance-derived visuals, quotas, deposit windows, asteroid shapes, and state shape through imported values and types. |
| Server application | Loads persisted `PlayerState`, computes elapsed time, advances state through simulation functions, persists only new state objects, and returns a serialized snapshot. |
| Shared tests | Validate constants, probabilities, and pure simulation logic against fixed seeds. |

**Section sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)

## Package Contract

The public contract is intentionally small and deliberately narrow. The package declares:

| Field | Value | Meaning |
|---|---|---|
| `name` | `@novus/shared` | Stable workspace import name used by apps, tests, and sibling packages. |
| `version` | `0.1.0` | Local workspace version; development builds reference source directly through aliasing. |
| `private` | `true` | Prevents accidental publishing of internal simulation logic. |
| `type` | `module` | Treats `.ts` files through ESM semantics during linking. |
| `exports`.`.` | `./src/index.ts` | Only the barrel receives default resolution, keeping implementation details behind a boundary. |

```mermaid
graph TB
    Client["Client Application"] --> Barrel["@novus/shared ('.')"]
    Server["Server Application"] --> Barrel
    Tests["Shared and Test Suites"] --> Barrel
    Barrel --> Index["shared/src/index.ts"]
    Index --> Types["Types"]
    Index --> Config["Constants"]
    Index --> Palette["Visual Tokens"]
    Index --> Asteroid["Asteroid generation"]
    Index --> Rng["Seeded RNG"]
    Index --> State["State factories"]
    Index --> Simulation["Simulation modules"]
```

The important operational consequence is that every meaningful balance symbol should enter client and server code through `@novus/shared`. A consumer can safely rely on `config`, `palette`, `rng`, `asteroid`, `types`, and `sim/*` only when those symbols are present in `shared/src/index.ts`.

**Diagram sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)

**Section sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)

## Barrel Architecture

The barrel forwards the following groups:

| Barrel export group | Primary purpose |
|---|---|
| `types` | Player domain model, including `PlayerState`, `Vein`, `MegaVein`, `Enhancer`, `Command`, `DailyState`, `TapResult`, and related literals. |
| `config` | Balance tables such as `ORE_LEVELS`, `BASE_COLORS`, `ALL_COLORS`, `QUOTA_BY_LEVEL`, `WEAPONS`, `FACTIONS`, daily limits, build timers, reactor capacity, tap rate limits, vein chances, radar costs, and deposit window parameters. |
| `palette` | UI, canvas, level, ore, and faction color tokens plus CSS variable names. |
| `asteroid` | Randomized asteroid mesh utilities consumed by both client visualization and shared probability surfaces. |
| `rng` | `Rng` interface and deterministic `mulberry32`. |
| `sim/state` | Persistent state creation and lifecycle helpers. |
| `sim/mining` | Tap probabilities, storage capacity, quota progress, rolling, and credited drop application. |
| `sim/base` | Energy generation, sending ore, auto-tap accumulation, and energy deduction. |
| `sim/enhancers` | Enhancer effects derived from constants and state. |
| `sim/commands` | Command acceptance, progress, expiry, and claim logic. |
| `sim/megavein` | Mega-vein spawn chance, taps, HP, TTL, and tapping bonus rules. |
| `sim/veins` | Vein discovery, colored veins, radar search, and `consumeAnyVein`. |
| `sim/timers` | Time-related transitions that must run deterministically inside settle. |
| `sim/daily` | Daily contracts, streaks, and yield steps. |
| `sim/processor` | Processor branch behavior and enhancement chance calculations. |

```mermaid
graph LR
    Types["shared/src/types.ts"]
    Config["shared/src/config.ts"]
    Palette["shared/src/palette.ts"]
    Asteroid["shared/src/asteroid.ts"]
    Rng["shared/src/rng.ts"]
    Base["shared/src/sim/base.ts"]
    Mining["shared/src/sim/mining.ts"]
    Commands["shared/src/sim/commands.ts"]
    Enhancers["shared/src/sim/enhancers.ts"]
    Daily["shared/src/sim/daily.ts"]
    Megavein["shared/src/sim/megavein.ts"]
    Veins["shared/src/sim/veins.ts"]
    Timers["shared/src/sim/timers.ts"]
    Processor["shared/src/sim/processor.ts"]
    StateSim["shared/src/sim/state.ts"]
    Index["shared/src/index.ts"]

    Index --> Types
    Index --> Config
    Index --> Palette
    Index --> Asteroid
    Index --> Rng
    Index --> StateSim
    Index --> Mining
    Index --> Base
    Index --> Commands
    Index --> Enhancers
    Index --> Megavein
    Index --> Veins
    Index --> Timers
    Index --> Daily
    Index --> Processor

    Base --> Mining
    Base --> Daily
    Base --> Veins
    Base --> Config
```

`shared/src/sim/base.ts` demonstrates the intended data flow clearly. It imports balance values from `../config`, player types from `../types`, the simulated RNG interface from `../rng`, and simulation helpers from `mining`, `veins`, and `daily`. The file then provides pure `PlayerState`-returning functions such as `accrueEnergy`, `sendOre`, `setAutoTap`, and `applyAutoTaps`. Auto-tapping uses the provided RNG for rare-roll decisions, applies each tap through mining utilities, deducts paid auto-tap energy, and returns a fresh state object with updated `energy`, `autoTapAt`, and counters.

Because `base.ts` depends on simulation submodules rather than on clients or servers, it can be tested directly from `shared/test/mining.test.ts`, which imports `createPlayerState`, `rollTap`, `applyTap`, and `mulberry32`.

**Diagram sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/sim/base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)

**Section sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/sim/base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)

## Single Source of Truth Rule

The central rule is simple: **balance numbers, duration values, limit boundaries, color definitions, and type literals belong in `@novus/shared`, not in application files.**

Duplicating any of these has concrete negative effects:

1. **Balance drift** — An app may display one quota number while the server enforces another. Players observe inconsistent behavior across platforms.
2. **Visual mismatch** — Client rendering can diverge from shared palette constants if hex values are copied instead of imported.
3. **Unstable tests** — Hard-coded thresholds become silent assumptions. A later change in `config.ts` does not update duplicated assumptions elsewhere.
4. **Serialization risk** — If `PlayerState` structure is edited without updating the canonical type, client views and server persistence can desynchronize.
5. **Deterministic failure** — Reproducing a bug requires identical roll sequences, but duplicated probability constants produce different outcomes.

The repository reinforces this rule visually and structurally. `shared/src/config.ts` contains all numeric balance surfaces, while `shared/src/types.ts` holds the canonical domain literals and shapes. Visual identity lives in `shared/src/palette.ts`, which also maps raw color keys to CSS variables and canvas RGB values.

For example, `apps/client/src/ui/format.ts` imports `DEPOSIT_WINDOW_MS` and `MAX_VEINS` from the package and formats error messages based on server status codes. Client error text shows the deposit window indirectly by dividing its millisecond value, which keeps client wording synchronized with server-side limits without copying magic numbers.

**Section sources**
- [shared/src/config.ts:1-239](../../../shared/src/config.ts#L1-L239)
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [shared/src/palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)
- [apps/client/src/ui/format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)

## Import Patterns

### Server pattern

A typical server path performs four stages:

1. Authenticate and load current state from persistence.
2. Compute elapsed milliseconds since the last recorded timestamp.
3. Call deterministic simulators with an explicit seed RNG.
4. Replace the loaded state object with the returned state object.

The server test infrastructure follows this same shape. Each setup creates an in-memory database, injects `mulberry32(seed)` into the request context, and advances a controlled clock through `tick`. Requests such as `/api/mine`, `/api/process`, and `/api/auth` return serialized bodies whose `player` fields correspond to `PlayerState`.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Route as "Server Route"
    participant Repo as "Repository"
    participant Sim as "@novus/shared Simulator"
    participant Storage as "Database"

    Client->>Route: HTTP request with body and token
    Route->>Repo: Load PlayerState
    Repo-->>Route: Persisted state
    Route->>Route: Compute now − state.lastActionAt
    Route->>Sim: applyAutoTaps(state, now, mulberry32(seed))
    Sim-->>Route: New state and auto-tap counts
    Route->>Sim: Roll taps and process ore
    Sim-->>Route: Updated state without mutation
    Route->>Storage: Persist new state object
    Storage-->>Route: Success
    Route-->>Client: Serialized snapshot
```

The critical implementation detail is **state replacement**. Simulation functions in the `sim` layer return updated `PlayerState` objects. Routes should assign the returned object rather than mutating a global or request-scoped pointer. The server repository creates initial players through `createPlayerState(id, name, faction, now)` rather than constructing them inline. Existing server tests check response status, persisted structure, command progress, processing batch success, and error bodies. They do not depend on real network noise because they set `rng: mulberry32(...)` during setup.

### Client pattern

Client modules import readable balance tables, visual tokens, and simulation-free utilities. For example, `apps/client/src/ui/format.ts` obtains `DEPOSIT_WINDOW_MS` and `MAX_VEINS` from `@novus/shared` rather than recreating them locally. The store suite also relies on package symbols such as `OFFLINE_TAP_BACKLOG`, `TAP_RATE_LIMIT`, `createPlayerState`, and `storageUsed` so that UI validation stays aligned with server balance rules. The format layer converts timestamps, large numbers, durations, levels, and user input into readable output while relying on shared limits for validation messaging.

### Type-only usage

Type consumers should use TypeScript import syntax so no runtime copy is created. Domain types include:

| Symbol | Role |
|---|---|
| `OreLevel` | Level literal `1`–`5`. |
| `OreColor` | `red`, `blue`, `green`, `black`, or `rare`. |
| `BaseColor` | Non-rare ore base colors. |
| `FactionId` | `crystal`, `vortex`, `shadow`. |
| `StructureId` | Buildable structure identifiers. |
| `BuildTarget` | Structure or processor target. |
| `PlayerState` | Canonical saved and transmitted player model. |

The same literal set appears in both `config.ts` and `types.ts`: `BaseColor`, `OreColor`, `OreLevel`, `StructureId`, `ProcessorBranch`, `BuildTarget`, and `EnhancerType` are shared between configuration arrays and function signatures. Adding a literal must therefore touch the union first.

**Section sources**
- [apps/server/test/mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)
- [apps/server/test/base.test.ts:1-213](../../../apps/server/test/base.test.ts#L1-L213)
- [apps/server/src/repo.ts:1-44](../../../apps/server/src/repo.ts#L1-L44)
- [apps/client/test/store.test.ts:1-10](../../../apps/client/test/store.test.ts#L1-L10)
- [apps/client/src/ui/format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)

## Settle Workflow Pattern

A complete settle-like operation moves from persistent state to a fresh simulated state without mutating anything in place.

Recommended step order:

| Step | Responsibility | Why |
|---|---|---|
| 1 | Load `PlayerState` from persistence | Ensures offline progression starts from a known record. |
| 2 | Measure elapsed time | `now - state.energyAt` and similar offsets drive deterministic growth. |
| 3 | Run time-dependent simulators | Energy, timers, daily cycles, veining, and auto-tap advance before action rolls. |
| 4 | Perform requested actions | Mine, process, build, equip, send, deposit, or accept commands. |
| 5 | Use returned state objects | Each simulator replaces relevant fields immutably. |
| 6 | Persist only once | One transaction guarantees that charge and reward changes remain atomic. |
| 7 | Serialize and return | Return `serverTime` alongside the snapshot. |

A manual tap sequence therefore reads roughly like “load → compute elapsed → `applyAutoTaps` with seeded RNG → roll taps → credit drops → process ore or building requests → replace state”. The mine integration test confirms this pattern: authentication establishes context, the test supplies deterministic `Rng`, the mine endpoint accepts a tap batch, and assertions check drops, accepted count, and command progress.

```mermaid
flowchart TD
    Load["Load PlayerState"] --> Elapsed["Compute elapsed milliseconds"]
    Elapsed --> AutoTaps["applyAutoTaps with seeded RNG"]
    AutoTaps --> Action{"Which requested action?"}
    Action -->|Mine| Roll["Roll taps through shared sim"]
    Action -->|Process| Credit["Apply process credit to stock and rewards"]
    Action -->|Send| Send["Consume stock and energy"]
    Action -->|Build or equip| Update["Replace matching state fields"]
    Roll --> Merge["Merge returned state"]
    Credit --> Merge
    Send --> Merge
    Update --> Merge
    Merge --> Save["Persist new state object"]
    Save --> Respond["Return snapshot and server time"]
```

The flow emphasizes two rules:

1. **Every sim call receives or returns explicit state.** There is no hidden store inside the shared package at runtime.
2. **RNG must come from the caller.** Passing `mulberry32` or another `Rng` instance keeps probability branches testable and reproducible.

`shared/src/sim/base.ts` illustrates rule 2 directly. Its auto-tap loop calls `rollTap(tapped.state, rng, tapped.vein.color, yieldMul)` using only the injected `rng`. Paid auto-taps still go through the same path, except they first attempt `deduct` against accumulated or stored energy. If storage fills up or energy cannot cover paid auto-taps, the loop stops early. That stop point is precisely where deterministic tests should verify edge conditions.

**Diagram sources**
- [shared/src/sim/base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [apps/server/test/mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)

**Section sources**
- [shared/src/sim/base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [apps/server/test/mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)

## Testing Setup and Deterministic RNG

### Root Vitest configuration

The repository root contains `vitest.config.ts`, which:

- Aliases `@novus/shared` to `./shared/src/index.ts`.
- Includes `shared/test/**/*.test.ts`, `apps/server/test/**/*.test.ts`, and `apps/client/test/**/*.test.ts`.
- Uses Node environment so simulation and config suites run off-process without a browser.

This alias is essential. It lets tests import `@novus/shared` by package name while running directly from source. As long as the barrel points at `src/index.ts`, tests stay aligned with what workspace packages compile.

### Shared unit tests

Tests in `shared/test/` validate pure logic. A representative suite imports:

| Concern | Example source symbol |
|---|---|
| Constants integrity | `QUOTA_BY_LEVEL`, `REACTOR_CAPACITY`, `DRILL_BUILD_MS`, `STORAGE_CAPACITY`, `PLACE_MULTIPLIER`, `WEAPONS`, `COLORED_VEIN_CHANCE` |
| Utility lookup | `quotaFor(level, color)` |
| Probability cascades | `levelChance`, `rollTap`, `tapPower` |
| Storage and credits | `storageCapacity`, `applyTap`, `applyTapCredited` |
| Quota completion | `isQuotaComplete`, `syncPendingDrill`, `quotaProgress` |
| Deterministic sampling | `mulberry32` |

`shared/test/mining.test.ts` constructs `PlayerState` through `createPlayerState('p1', 'Тест', 'crystal', 0)` and wraps RNG operations with `mulberry32(...)` calls. Large loops assert statistical ranges, while exact-input cases pass fixed-probability generators directly. For example, `{ next: () => 0.99 }` forces a specific roll outcome so colored-vein behavior can be verified without statistical fluke.

`shared/test/config.test.ts` guards balance design: storage/reactor/communication, teleport, and upgrade tables have expected lengths and index patterns, quota totals match published numbers, upgrade cost chains stay consistent, drill and building timers equal documented durations, weapon distribution per faction stays correct, and the colored-vein chance equals its configured percentage.

### Recommended deterministic testing practice

When adding a new sim function, follow this sequence:

1. Make the function pure with respect to `PlayerState`, elapsed time, `Rng`, and input arguments.
2. Construct an initial `PlayerState` through `createPlayerState`.
3. Pass `mulberry32(seed)` to every probability-producing call.
4. Assert either exact values for forced RNG inputs or bounded probabilities for large Monte Carlo runs.
5. Keep the assertion close to the exported symbol being changed.
6. Re-run after any change to `config.ts`, `types.ts`, or the barrel.

For broader integration, `apps/server/test/*.test.ts` verifies API endpoints with an in-memory database, a mock hub, a `TokenBucket`, and a mocked clock. These suites confirm that a route loads state, calls simulation helpers, persists only new state, validates request payloads, and returns consistent error JSON. The `base.test.ts` suite further proves that authenticated routes read `mulberry32(5)` from the request context and that time-sensitive behaviors such as deposit-window expiration behave consistently under controlled `tick` increments.

**Section sources**
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)
- [shared/test/config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [shared/test/mining.test.ts:1-154](../../../shared/test/mining.test.ts#L1-L154)
- [apps/server/test/base.test.ts:1-213](../../../apps/server/test/base.test.ts#L1-L213)
- [apps/server/test/mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

## Extension Points

Adding extension points is easiest when treated as one coordinated change.

### Adding a constant to config.ts

Useful for new balances, cooldowns, or table entries. Follow existing conventions:

- Put numeric tables inside typed structures, such as records indexed by `OreLevel` or `StructureId`.
- Derive display-friendly strings from numeric constants, mirroring `ENHANCER_DESCRIPTIONS`.
- Export lookup helpers when the value is part of the public balance surface.
- Add a corresponding guard in `shared/test/config.test.ts`.

Afterward, add the export line to `shared/src/index.ts`. Do not import `config.ts` directly from app routes unless it remains a true workspace dependency with the same package name resolved.

### Adding a new union member to types.ts

Updating `BaseColor`, `OreColor`, `OreLevel`, `FactionId`, `EnhancerType`, `CommandKind`, `StructureId`, or `ProcessorBranch` requires more than editing the union. The compiler will warn wherever the value is used:

1. Extend the literal in `types.ts`.
2. Update every array that enumerates valid members in `config.ts`.
3. Update any color or level mapping tables.
4. Update CSS variable and rendering mappings in `shared/src/palette.ts`.
5. Add tests covering the new case.
6. Verify the barrel forwards the type unchanged.

Because balance and visualization layers read from the same shared module, extending the union here keeps client visuals, server decisions, and test fixtures consistent.

### Exporting a new function from shared/src/sim/<module>.ts

Keep the module focused on one gameplay concern and keep its signature pure. Good indicators are:

- First argument is state or a plain configuration object.
- All randomness comes through an injected `Rng`.
- No global or mutable shared store is modified.
- Return value describes the resulting state or a structured result.
- Calling it never reads from I/O or clocks except via explicit parameters.

Then register it in `shared/src/index.ts`, add targeted tests under `shared/test/`, and add integration checks in `apps/server/test/` if a route calls it.

### Adding a test in shared/test/

Place the file near the simulated behavior it validates. Prefer narrow expectations over broad snapshots:

- Exact outputs for controlled RNG inputs.
- Range bounds for probabilistic results.
- Boundary behavior for full storage, zero energy, expired commands, and disabled abilities.
- Constant-table length and index checks for numeric tables.

### Updating the barrel

Whenever a new symbol becomes part of the public balance or API surface, add its export to `shared/src/index.ts`. This is the actual barrier consumers face. Symbols hidden here force consumers to bypass the package contract and create maintenance debt.

```mermaid
flowchart TD
    Change["New Balance or Behavior Need"] --> Location{"Where does the value live?"}
    Location -->|Constant| Config["Update shared/src/config.ts"]
    Location -->|Domain Literal| Types["Update shared/src/types.ts"]
    Location -->|UI Color| Palette["Update shared/src/palette.ts"]
    Location -->|Asteroid generator| Asteroid["Update shared/src/asteroid.ts"]
    Location -->|Logic| Module["Add to shared/src/sim/<module>.ts"]
    Config --> Barrel["Register in shared/src/index.ts"]
    Types --> Barrel
    Palette --> Barrel
    Asteroid --> Barrel
    Module --> Barrel
    Barrel --> Test["Add shared/test/ case"]
    Test --> Integration["Add server or client test"]
    Integration --> Validate["Run vitest through root config"]
```

**Diagram sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/test/config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)

**Section sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/test/config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

## Common Mistakes

### Importing .ts files directly instead of using `@novus/shared`

Direct relative imports inside `shared/src` are normal, because internal files need direct access. However, apps and external tests should import through `@novus/shared`. Direct importing bypasses the package alias and makes workspace resolution and publish boundaries ambiguous. When a new symbol needs to be consumed outside the `shared` directory, add it to the barrel and import the package.

### Mutating state in place

Most simulation functions return updated `PlayerState` objects. Auto-tapping, accrual, crediting drops, storage deduction, and vein consumption all operate on copies. If a caller mutates `state.stone`, `state.stock`, or `state.daily` directly, tests that expect deterministic updates will observe side effects from previous test runs. Always treat sim results as immutable.

### Calling sim functions outside a settle path

Some functions assume elapsed time, session start time, or command deadlines are already applied. For example, auto-tapping depends on `autoTapAt` and accumulated `energy`; sending ore depends on `teleport` structure levels and `storageUsed`; processing and commands depend on validated state and timestamps. Calling such functions before applying energy accrual or daily/yield logic can produce inconsistent results. Batch them inside a dedicated settle routine that loads state, advances time-based systems, performs the action, then replaces state exactly once.

### Relying on `crypto.randomInt` instead of seeded RNG

Production servers may generate random values for unrelated features such as debug logging or diagnostic IDs, but gameplay randomness must always use the injected `Rng`. The project exposes `mulberry32`, which produces the same sequence for the same integer seed. Using non-seeded randomness means a reported bug can no longer be reproduced deterministically. Tests therefore construct `mulberry32(123)` or `mulberry32(5)` explicitly, pass it into setup, and use its `next()` method to force edge outcomes when needed.

### Other frequent issues

| Symptom | Likely cause | Fix |
|---|---|---|
| Client shows different quota than server | Duplicate quota constant | Import `@novus/shared` quota symbols. |
| Color mismatch between DOM and canvas | Manual hex copy | Use `UI_COLORS`, `TERMINAL_HEX`, `ORE_HEX`, or `FACTION_RGB`. |
| Test succeeds locally but fails intermittently | Hidden `Math.random` or `Date.now` | Inject RNG and clock. |
| New constant ignored by consumers | Not exported from barrel | Add `export *` line to `shared/src/index.ts`. |
| Build error after adding a literal | Enum array not extended | Extend every enumerated list in `config.ts`. |
| Serialization difference after changing state shape | Missing migration or stale view | Update canonical type in `shared/src/types.ts` and refresh client/server mappings. |

**Section sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [shared/src/config.ts:1-239](../../../shared/src/config.ts#L1-L239)
- [shared/src/palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)
- [apps/server/test/mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)

## Conclusion

`@novus/shared` is more than a convenience package. It is the boundary where Novus 9’s math, state model, visual tokens, RNG, and asteroid generation converge. The correct consumption pattern is:

- Import constants, types, palette tokens, asteroid utilities, and simulation functions through `@novus/shared`.
- Treat `PlayerState` as immutable and replace it after each simulated step.
- Always compute elapsed milliseconds explicitly and thread a seeded `Rng` into every probabilistic decision.
- Keep balance numbers, level and color literals, and visual tokens in one shared layer.
- Gate public symbols behind `shared/src/index.ts`.
- Verify new behavior with exact-controlled-RNG tests and, where applicable, integration tests backed by an in-memory database and mocked clock.

Following this contract ensures that client, server, and tests always speak the same language. When the economy changes, only `config.ts`, `types.ts`, `palette.ts`, and the appropriate `sim` module need careful editing — everything else derives its truth from there.