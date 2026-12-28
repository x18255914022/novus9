---
title: "Superpowers Specs and Plans"
source: qoder-repowiki
slug: "superpowers-specs-plans"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "game-design-documentation"
---
# Superpowers Specs and Plans

<cite>
**Referenced Files in This Document**
- [2026-12-14-novus9-idle-design.md](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-22-asteroid-generator-design.md](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-14-novus9-implementation.md](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [config.ts](../../../../shared/src/config.ts)
- [index.ts](../../../../shared/src/index.ts)
- [types.ts](../../../../shared/src/types.ts)
- [base.ts](../../../../shared/src/sim/base.ts)
- [mining.ts](../../../../shared/src/sim/mining.ts)
- [veins.ts](../../../../shared/src/sim/veins.ts)
- [megavein.ts](../../../../shared/src/sim/megavein.ts)
- [state.ts](../../../../shared/src/sim/state.ts)
- [app.ts](../../../../apps/server/src/app.ts)
- [store.ts](../../../../apps/client/src/store.ts)
- [screens.ts](../../../../apps/client/src/ui/screens.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Spec Layer: Intent and Rules](#spec-layer-intent-and-rules)
   - [2026-12-14-novus9-idle-design.md](#2026-12-14-novus9-idle-designmd)
   - [2026-12-16-novus9-month-pacing-design.md](#2026-12-16-novus9-month-pacing-designmd)
   - [2026-12-22-asteroid-generator-design.md](#2026-12-22-asteroid-generator-designmd)
4. [Plan Layer: Task Ordering and Dependencies](#plan-layer-task-ordering-and-dependencies)
   - [2026-12-14-novus9-implementation.md](#2026-12-14-novus9-implementationmd)
   - [2026-12-19-novus9-balance-curve-edits.md](#2026-12-19-novus9-balance-curve-editsmd)
   - [2026-12-21-review-fixes.md](#2026-12-21-review-fixesmd)
   - [2026-12-22-asteroid-generator.md](#2026-12-22-asteroid-generatormd)
5. [Traceability Model](#traceability-model)
6. [Impact Flow into Source Code](#impact-flow-into-source-code)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance and Balancing Considerations](#performance-and-balancing-considerations)
9. [Versioning Convention for Dated Files](#versioning-convention-for-dated-files)
10. [Conclusion](#conclusion)

## Introduction

The Superpowers-driven design and planning layer for Novus-9 is intentionally split into two sibling directories that serve distinct purposes:

| Directory | Purpose | Produces | Reads Later |
|---|---|---|---|
| `docs/superpowers/specs` | Intent, rules, numeric targets, artifact contracts, and explicit exclusions | A stable contract the generator or simulator must satisfy | Plans, tests, config edits |
| `docs/superpowers/plans` | Numbered tasks, checkbox steps, Consumes/Produces interfaces, expected test results, commit boundaries | One deliverable change per task | The spec it names in its header, plus `shared/src/*` and application modules |

This document describes both layers, maps each spec and plan to the concrete source files it touches, and explains how a completed checkbox becomes a verified change in `shared/src/config.ts`, `shared/src/sim/*`, server routes, or client UI screens. It also shows how to trace any completed plan item back to its spec section and to the changed deliverables.

No additional project files are referenced here beyond those required by the documentation objective, so this section contains no file-specific analysis.

## Project Structure

Design and execution material is organized by purpose rather than by application layer. Specifications define behavior first; plans then decompose that behavior into atomic, testable commits that share typed function signatures through `@novus/shared`.

```mermaid
graph TB
    subgraph "Design Documents"
        IDLE["2026-12-14-novus9-idle-design.md"]
        PACING["2026-12-16-novus9-month-pacing-design.md"]
        ASTEROID_SPEC["2026-12-22-asteroid-generator-design.md"]
    end

    subgraph "Execution Plans"
        IMPLEMENT["2026-12-14-novus9-implementation.md"]
        BALANCE["2026-12-19-novus9-balance-curve-edits.md"]
        FIXES["2026-12-21-review-fixes.md"]
        ASTEROID_PLAN["2026-12-22-asteroid-generator.md"]
    end

    subgraph "Production Code"
        CONFIG["shared/src/config.ts"]
        SHARED_IDX["shared/src/index.ts"]
        TYPES["shared/src/types.ts"]
        SIM_MODULES["shared/src/sim/*"]
        SERVER["apps/server/src/*"]
        CLIENT["apps/client/src/*"]
    end

    IDLE --> IMPLEMENT
    PACING --> BALANCE
    ASTEROID_SPEC --> ASTEROID_PLAN

    IMPLEMENT --> CONFIG
    IMPLEMENT --> TYPES
    IMPLEMENT --> SHARED_IDX
    BALANCE --> SIM_MODULES
    BALANCE --> CONFIG
    FIXES --> SIM_MODULES
    FIXES --> SERVER
    FIXES --> CLIENT
    ASTEROID_PLAN --> CONFIG
    ASTEROID_PLAN --> SHARED_IDX
    ASTEROID_PLAN --> SIM_MODULES
    ASTEROID_PLAN --> SERVER
    ASTEROID_PLAN --> CLIENT
```

Each plan follows the same skeleton:

| Section | Purpose |
|---|---|
| Header metadata | Title, required sub-skill instruction, goal, architecture summary, tech stack, linked spec |
| Global Constraints | Language, RNG discipline, dependency limits, English-style commit prefixes where the plan requires them, and which directories should not be edited directly |
| Map of Files | Target file → responsibility used during implementation |
| Tasks | Numbered task with `Files`, `Interfaces` (Consumes / Produces), checkbox Steps, expected test results, and `git add` + `git commit` |

This structure is what makes cross-document tracing reliable: every task exposes the exact function signature it consumes and the one it produces before editing logic.

**Section sources**
- [2026-12-14-novus9-implementation.md:1-120](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md#L1-L120)
- [2026-12-19-novus9-balance-curve-edits.md:1-120](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L1-L120)
- [2026-12-21-review-fixes.md:1-120](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L1-L120)
- [2026-12-22-asteroid-generator.md:1-80](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L1-L80)

## Spec Layer: Intent and Rules

### 2026-12-14-novus9-idle-design.md

This is the baseline game specification. It answers what Novus-9 is, which mechanics belong in the MVP, and which are explicitly excluded.

Key design commitments:

| Area | Decision in the spec |
|---|---|
| Format | Vertical 9:16 idle mini-application for VK Mini Apps and Telegram WebApp |
| Role | Prospector on asteroid 9-A orbiting planet Novus, choosing one of three factions at registration |
| Economy direction | Ore flows into faction pot; faction crafts weapons from accumulated ore |
| Long-term relation | Prequel transmitting desant strength into the second planetary invasion strategy game |
| Core loop | One primary verb: tap a vein; everything else supports it |
| Time scope | ~1–1.5 hours active play toward drill level 5, stretched across days via work windows and energy |
| Truth source | Server owns faction pot, contribution, and ranking |
| Exclusions | Real-time mining multiplayer, PvP, trading, guilds, seasonal events, paid items, chat, multiple asteroids, and the second game itself |

#### Entity model driven by the spec

The spec defines ore levels and quotas, drills, drops, enhancers, base buildings, factions, weapons, commands, time windows, and the desant handoff as interconnected entities rather than isolated features.

```mermaid
erDiagram
    PLAYER {
        string id PK
        string name
        enum faction
        int drill
        int pendingDrill
        int energy
        int contribution
        boolean autoTap
    }
    ORE_LEVEL {
        int level PK
        string color
        int quota
    }
    DRILL {
        int level PK
        float bonusChance
        int opensNextOre
        int slotCount
    }
    ENHANCER {
        string id PK
        enum type
        int level
        int slot
    }
    STRUCTURE {
        string id PK
        enum storage
        enum reactor
        enum comm
        enum teleport
        int level
    }
    WEAPON {
        string id PK
        enum faction
        int cost
        int power
    }
    COMMAND {
        string id PK
        enum kind
        int target
        int progress
        int rewardContribution
        int rewardEnergy
        int expiresAt
    }
    FACTION_POT {
        int totalOrde
        int rankPosition
    }

    PLAYER ||--o{ ENHANCER : owns
    PLAYER ||--o{ COMMAND : has
    PLAYER ||--o{ ORE_LEVEL : mines
    PLAYER ||--|| DRILL : upgrades_to
    PLAYER ||--|| STRUCTURE : builds
    FACTION ||--o{ WEAPON : unlocks
    FACTION ||--|| FACTION_POT : contributes_to
```

Important behavioral contracts stated by the spec include:

- Quota is a lifetime mined counter; spending ore on processing, selling, or upgrading does not reduce it.
- Drop cascade always falls back to level +1.
- Rare ore augments base production instead of replacing it.
- Enhancer merging is limited to five levels per type.
- Storage fill stops ore generation until space is freed.
- Command slots are gated by comm station level; commands expire after 12 hours.
- Deposit into the faction pot is restricted to the ChV window only.
- Drill acceptance costs `100 × N` energy.

The desant handoff is not yet part of gameplay in the current spec version; it is the forward extension point into the second game and therefore remains a separate commitment.

**Section sources**
- [2026-12-14-novus9-idle-design.md:1-60](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L1-L60)
- [2026-12-14-novus9-idle-design.md:55-200](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L55-L200)

### 2026-12-16-novus9-month-pacing-design.md

This spec adjusts duration without changing gameplay categories. Its main deliverable is pacing policy: which numbers move and exactly where they live.

Core pacing assumptions:

| Metric | Old state | Target state |
|---|---|---|
| Full run to drill 5 | ~1 hour active, ~4.5 hours offline autotap | 30–35 days to drill 5, second month as season |
| Session rhythm | No explicit session budget | 2–3 sessions/day, 10–15 minutes each |
| Energy role | Fast resource | Session budget plus daily cap |
| Reactor capacity | 100–4,000 | New hourly rates multiplied to give roughly 5 sessions per full capacity |
| Building timers | Not specified here | 15 min, 1 h, 4 h, 12 h |
| Drill installation timers | None in old spec | 15 min, 2 h, 8 h, 24 h, 48 h |
| Total quota | 2,250 units | ~24,000 units |
| Processing station | Single building | Two independent branches: auto-processing and reprocessing |

#### Pacing curve

```mermaid
flowchart TD
    Start(["Game start<br/>day 1"]) --> Drill1["Drill 1<br/>~450 units<br/>15-minute accept timer"]
    Drill1 --> Drill2["Drill 2<br/>days 2–4<br/>~1,000–1,500<br/>2-hour timer"]
    Drill2 --> Drill3["Drill 3<br/>days 5–7<br/>~3,000–4,000<br/>8-hour timer"]
    Drill3 --> Drill4["Drill 4<br/>days 8–15<br/>~8,000–12,000<br/>24-hour timer"]
    Drill4 --> Drill5["Drill 5<br/>days 16–33<br/>~20,000–30,000<br/>48-hour timer"]
    Drill5 --> Season["Season phase<br/>pot, weapon, enhancers,<br/>ChV finale under 60 days"]
```

The three-layer approach matters because it prevents balance patches from becoming mechanical ones. The spec says balancing errors should be corrected by editing constants in `shared/src/config.ts`, not by rewriting simulator logic.

Layer roles:

1. **Session budget**: reactor hourly generation, storage-cap-style accumulation, one 10–15 minute session equaling approximately five hours of generation.
2. **Timers and quotas**: server-side build timers accepted lazily in settlement, drill acceptance timers, new dual-color upgrade ladder, and reduced branch counts for reprocessing.
3. **Daily mechanics and limits**: UTC midnight boundary, lazy reset, soft daily tap limit, three daily contracts, and decay scaling past `2×` and `3×` `tapsPerSession`.

The calendar campaign approach was explicitly rejected; campaigns are now expressed through season length, ChV windows, command cooldowns, weapons, and pot accounting instead of a day-by-day script.

**Section sources**
- [2026-12-16-novus9-month-pacing-design.md:1-45](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L1-L45)
- [2026-12-16-novus9-month-pacing-design.md:120-200](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L120-L200)

### 2026-12-22-asteroid-generator-design.md

This spec addresses an art-driven visual problem and ties it to deterministic gameplay geometry.

Current state being replaced:

- Static sprite at `apps/client/src/assets/asteroid.png`.
- Fallback circle drawn in `MineScene.ts`.
- Seven fixed vein spots defined in `shared/src/config.ts`.
- Server validation using the fixed list length in `apps/server/src/app.ts`.
- Every player seeing the same shape.

Contract for the replacement generator:

| Concern | Rule |
|---|---|
| Output | Outline, craters, vein nodes, height field |
| Module location | `shared/src/asteroid.ts` |
| Determinism | `mulberry32`; call order is part of the API contract |
| Player seed | FNV-1a over `PlayerState.id`, stored nowhere |
| Shape style | 2.5D with top face, side wall, craters, relief |
| Balance surface | `MAX_VEINS = 3` and drop chances unchanged |
| Minimum node count | 9, preserving older vein indices 0–6 |

#### Generator sequence as a determinism contract

```mermaid
flowchart TD
    Seed(["FNV-1a(PlayerState.id)"]) --> Mulberry["mulberry32(seed)"]
    Mulberry --> Outline["Generate 22 outline vertices"]
    Outline --> Craters["Generate 3–5 craters"]
    Craters --> NodeCount["Generate node count 9–13"]
    NodeCount --> Nodes["Place nodes avoiding craters and proximity"]
    Nodes --> Relief["Compute relief phases"]
    Relief --> HeightField["heightAt(nx, ny)"]
```

The spec deliberately keeps configuration in `shared/src/config.ts`:

- Minimum and maximum node count.
- Minimum and maximum crater count.
- Node proximity distance.
- Maximum node radius.
- Clearance multiplier versus crater radius.
- Starting vein count.

Legacy constants removed include `VEIN_SPOTS` and `STARTING_VEIN_SPOTS`. Existing vein tap ranges, big vein chance, colored vein chance, and `MAX_VEINS` remain untouched, preserving balance tests.

The protocol-level consequence is subtle but important: `Vein.spot` keeps its wire name and database column but changes semantics from "index in `VEIN_SPOTS`" to "index into a generated node array."

**Section sources**
- [2026-12-22-asteroid-generator-design.md:1-30](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L1-L30)
- [2026-12-22-asteroid-generator-design.md:70-140](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L70-L140)
- [2026-12-22-asteroid-generator-design.md:145-200](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L145-L200)

## Plan Layer: Task Ordering and Dependencies

### 2026-12-14-novus9-implementation.md

This is the foundational implementation plan. It establishes workspace layout, TypeScript strictness, shared-only import rules, numeric authority, client/server responsibilities, Russian-language output, time zone handling, single-file client build, viewport range, environment secrets, and English commit prefixes.

Task 1 sets up the package topology and shared types before any simulation code exists. The interfaces produced there become inputs for later plans: `PlayerState`, `Enhancer`, `Command`, `WeaponDef`, `TapDrop`, and `TapResult`.

Global constraints already imply the traceability rules applied consistently in later plans:

- Numeric constants belong in `shared/src/config.ts`.
- Simulation functions take state, arguments, and RNG.
- Client shows and submits; server computes and persists.
- Each task ends in its own commit.

This plan also introduces the required-subskill convention used by all subsequent plans: agentic workers should follow `- [ ]` checkboxes, verify failures before implementations, verify passing afterwards, then commit only the declared files.

**Section sources**
- [2026-12-14-novus9-implementation.md:1-120](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md#L1-L120)

### 2026-12-19-novus9-balance-curve-edits.md

This plan is notable because it edits balance without adding runtime dependencies. It links E1–E10 decisions directly to `shared/src/config.ts`, two pure simulation functions, a drill screen fragment, tests, and docs.

The most structural changes are:

| Change | Where it lands |
|---|---|
| Resonance becomes relative | `levelChance` in `shared/src/sim/mining.ts` |
| Second enhancer of the same type blocked | `equipEnhancer` in `shared/src/sim/enhancers.ts` |
| Constants updated | `shared/src/config.ts` |
| Reject reason displayed in UI | `apps/client/src/ui/screens.ts` |
| Balance guard | `shared/test/pacing-ev.test.ts` targeting drill 5 on day 30–35 |

A deliberate sequencing decision appears in every balanced change: write a failing test first, confirm failure, implement, then run the narrower Vitest invocation before the full suite.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md:1-120](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L1-L120)

### 2026-12-21-review-fixes.md

This plan converts review findings into narrow defensive fixes. Its ordering reflects architectural ownership:

1. Pure rules in `shared/`.
2. Direct server calls to those rules.
3. Client clock synchronization.
4. Predictive optimistic updates under server authority.
5. Network request queue.
6. Server input validation.
7. Persistence resilience.
8. Background structure hygiene.

A representative rule correction is offline energy accumulation. The spec distinguishes two unrelated ceilings: energy generation may continue while offline, whereas autonomous taps are capped. The fix separates those calculations rather than patching one formula with another exception.

Another important correction is contribution fragmentation. Contribution is now calculated from cumulative deposited ore minus previous cumulative contribution, so splitting deposits no longer multiplies the minimum-per-send bonus.

The plan's `Map of Files` acts as an implementation map between concern and responsible file, making blame simple when a fix affects more files than expected.

**Section sources**
- [2026-12-21-review-fixes.md:1-100](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L1-L100)
- [2026-12-21-review-fixes.md:140-220](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L140-L220)

### 2026-12-22-asteroid-generator.md

The asteroid implementation plan is the largest and most interdependent plan described here. Its tasks cannot be reordered safely because downstream consumers require exported functions and types that earlier tasks produce.

#### Dependency graph of generator tasks

```mermaid
flowchart LR
    Task1["Task 1<br/>shared/ generator"] --> Task2["Task 2<br/>simulation veins"]
    Task2 --> Task3["Task 3<br/>server validation"]
    Task2 --> Task4["Task 4<br/>client projection"]
    Task3 --> Task5["Task 5<br/>tests pass"]
    Task4 --> Task5
    Task1 --> Config["shared/src/config.ts"]
    Task1 --> Index["shared/src/index.ts"]
    Task2 --> Veins["shared/src/sim/veins.ts"]
    Task2 --> Megavein["shared/src/sim/megavein.ts"]
    Task2 --> State["shared/src/sim/state.ts"]
    Task3 --> App["apps/server/src/app.ts"]
```

The tasks show why the spec places vector mathematics in a pure module: the same node index can be validated on the server, selected by radar, projected to screen coordinates on the client, and animated without sharing DOM or Phaser references.

Notable sequencing notes:

- Constants arrive before the generator reads them.
- The failing test must exist before the implementation.
- Export from `shared/src/index.ts` must come before other packages import the module.
- Simulation callers receive `spotCount` removal before tests expecting it compile.
- Server route validation uses newly computed node count instead of the removed fixed spot list.
- Wire format of `veinTaps[{ spot, count }]` is preserved, so database migration is unnecessary.

**Section sources**
- [2026-12-22-asteroid-generator.md:1-80](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L1-L80)
- [2026-12-22-asteroid-generator.md:200-330](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L200-L330)
- [2026-12-22-asteroid-generator.md:430-525](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L430-L525)

## Traceability Model

Every plan uses a stable four-part trace chain.

| Stage | Evidence | Example |
|---|---|---|
| Intent | Design spec filename and section | `2026-12-22-asteroid-generator-design.md` §3 |
| Task | Plan task heading | `Task 2: Жилы-узлы в общей симуляции` |
| Contract | `Interfaces: Consumes / Produces` block | `startingVeins(seed: number): Vein[]` |
| Deliverable | Files listed in `Files:` and `git add:` blocks | `shared/src/sim/veins.ts`, `shared/src/sim/megavein.ts`, `shared/src/sim/state.ts` |

To trace from a plan item to a completed check box:

1. Locate the numbered task heading in the plan.
2. Read `Files` and `Interfaces` to identify which module is responsible.
3. Confirm whether the first step writes a failing test; if yes, check whether that test now passes.
4. Verify the implementation touches exactly the files listed in the same task.
5. Confirm the `git add` + `git commit` block matches the modified files.

A checkbox is considered complete only when the documented flow finishes, not when typing does. That requirement prevents the common defect of committed-but-unverified partial changes.

### How a change flows forward

```mermaid
flowchart TD
    Spec["Design spec<br/>rule or intent"] --> Plan["Plan task with Consumes/Produces"]
    Plan --> FailingTest["Write failing test first"]
    FailingTest --> Implement["Implement matching Produced interface"]
    Implement --> NarrowTests["Run narrow vitest path"]
    NarrowTests --> BroadTests["Run npm test"]
    BroadTests --> Commit["Commit only declared files"]
    Commit --> SharedConfig["shared/src/config.ts"]
    Commit --> SimModules["shared/src/sim/*"]
    Commit --> ServerRoutes["apps/server/routes"]
    Commit --> Screens["apps/client/src/ui screens"]
```

This diagram is conceptual and does not map to a single source file.

**Section sources**
- [2026-12-14-novus9-implementation.md:1-120](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md#L1-L120)
- [2026-12-19-novus9-balance-curve-edits.md:1-120](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L1-L120)
- [2026-12-21-review-fixes.md:1-120](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L1-L120)
- [2026-12-22-asteroid-generator.md:1-120](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L1-L120)

## Impact Flow into Source Code

### shared/src/config.ts

Configuration files are the agreed numerical boundary for balance changes. Both the pacing plan and the asteroid design plan route tunables here rather than distributing literals across modules.

| File changed | Reason | Driving document |
|---|---|---|
| `shared/src/config.ts` | Added generator constants: node bounds, crater bounds, distance, radius, clearance, starting vein count | Asteroid design spec §4 |
| `shared/src/config.ts` | Removed `VEIN_SPOTS` and `STARTING_VEIN_SPOTS` | Asteroid implementation plan Task 2 Step 5 |
| `shared/src/config.ts` | Updated pacing constants: resonance rate, rare chance, level-5 quota, drill timer, colored vein chance, upgrade ladder, contract goals | Balance curve edits plan |

Keeping tuning values centralized allows EV simulations to reproduce pacing without executing game logic.

**Section sources**
- [2026-12-22-asteroid-generator-design.md:130-155](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L130-L155)
- [2026-12-19-novus9-balance-curve-edits.md:100-135](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L100-L135)

### shared/src/sim\*

Simulation modules remain free of I/O and framework coupling. Tests exercise them with injected RNG and time.

| Module | Spec-driven change |
|---|---|
| `mining.ts` | Relative resonance calculation for next-level drop chance |
| `enhancers.ts` | Same-type enhancer slot conflict handling |
| `base.ts` | Offline energy accumulated over real elapsed time and contribution calculated on cumulative deposited ore |
| `veins.ts` | Starting veins produced from generated asteroid seed |
| `megavein.ts` | Free-node selection replaces fixed-list size parameter |
| `state.ts` | Player creation seeds starting veins deterministically |

The seam between spec and simulation is `consumed` vs `produced` interfaces in plan tasks. If a producer adds an argument, every consumer and corresponding test must change together. The plans make these co-changes explicit inside a single commit boundary.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md:120-200](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L120-L200)
- [2026-12-21-review-fixes.md:140-220](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L140-L220)
- [2026-12-22-asteroid-generator.md:430-525](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L430-L525)

### apps/server routes and state handlers

Server impact is usually small once `shared/` is correct. For the generator, validation changes from a hard-coded vector length to a seeded node count derived from the authenticated user's ID.

For the review-fix plan, affected server modules include auth entry points, body validation, session persistence, limiter buckets, and season finalization timing. A key principle repeated across those tasks is that validation failures preserve safe state, never assume empty payloads, and never trust client clocks.

The `/api/mine` HTTP contract stays unchanged; only the meaning of `spot` evolves from static position to dynamic node index. Database schema avoids migration because the integer column already exists.

**Section sources**
- [2026-12-22-asteroid-generator-design.md:185-200](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L185-L200)
- [2026-12-21-review-fixes.md:100-180](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L100-L180)

### apps/client/src/ui screens

Client changes translate immutable simulation state into visible affordances. Most balance fixes touch fewer screens than the server fixes do.

Representative targets:

| Screen or file | Responsibility |
|---|---|
| `apps/client/src/ui/screens.ts` | Drill tab enhancer cards, merge buttons, disabled reasons |
| `apps/client/src/ui/hud.ts` | Display counts such as veins and remaining taps |
| `apps/client/src/store.ts` | Optimistic predictions bounded by daily limit, megavein activity, queued requests, refresh after flash |
| `apps/client/src/clock.ts` | New server-client offset computation |
| `apps/client/src/api.ts` | Clock sync embedded in server response handling |

The drill-screen change is especially good traceability material: rejecting an enhancer in simulation is only half the bug; displaying the reject reason is the user-visible half. The plan documents the `data-equip` attribute, the `.why` message, and the test line range jointly responsible for that experience.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md:200-290](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md#L200-L290)
- [2026-12-21-review-fixes.md:180-220](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L180-L220)

## Dependency Analysis

Relationships in this layer are primarily doc-to-doc, with secondary links to production modules.

```mermaid
graph LR
    IdleSpec["idle-design<br/>2026-12-14"] --> ImplPlan["implementation<br/>2026-12-14"]
    PacingSpec["month-pacing-design<br/>2026-12-16"] --> BalancePlan["balance-curve-edits<br/>2026-12-19"]
    ReviewFindings["full review findings"] --> FixesPlan["review-fixes<br/>2026-12-21"]
    AsteroidSpec["asteroid-generator-design<br/>2026-12-22"] --> AsteroidPlan["asteroid-generator<br/>2026-12-22"]

    ImplPlan --> SharedTypes["@novus/shared types"]
    ImplPlan --> SharedConfig["@novus/shared config"]
    BalancePlan --> MiningSim["shared/src/sim/mining.ts"]
    BalancePlan --> EnhancerSim["shared/src/sim/enhancers.ts"]
    FixesPlan --> BaseSim["shared/src/sim/base.ts"]
    FixesPlan --> ServerValidation["apps/server/src/app.ts"]
    FixesPlan --> ClientClock["apps/client/src/clock.ts"]
    AsteroidPlan --> AsteroidModule["shared/src/asteroid.ts"]
    AsteroidPlan --> VeinsSim["shared/src/sim/veins.ts"]
    AsteroidPlan --> ServerRoute["apps/server/src/app.ts"]
    AsteroidPlan --> ClientStore["apps/client/src/store.ts"]
```

Observed dependency characteristics:

- Specs have no runtime imports; their only coupling is semantic precedence.
- Each plan declares its own spec reference at the top, preventing drift between intent and task.
- Plans depend linearly within themselves through task numbering but not across each other except through shared source modules.
- Production modules carry real dependencies: simulator modules depend on config and RNG; server handlers depend on repo, auth, and simulators; client stores depend on API, clock, HUD, and screens.
- There is no circular dependency introduced by the plan layer; only the source layer expresses true runtime relationships.

**Diagram sources**
- [2026-12-14-novus9-idle-design.md](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-22-asteroid-generator-design.md](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-14-novus9-implementation.md](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Performance and Balancing Considerations

Two performance-related design decisions recur across these documents.

First, determinism is treated as a correctness property rather than a micro-optimization. The generator treats call order of `rng.next()` as part of the public contract, because changing order changes shape independently of seed. Tests assert equality of outline, craters, nodes, and height evaluation rather than individual random values. This means future optimization cannot silently reshape planets for existing players.

Second, batching improves throughput without changing outcome. The implementation plan specifies batched taps; the review-fix plan enforces daily rarity checks per tap in a batch; the server validates the whole payload rather than assuming well-formed bodies. Batched submission reduces network round trips and gives the server one settlement moment to apply energy, storage, limits, and contributions consistently.

Pacing considerations deserve separate attention because they are currently expressed in design specs rather than compiled form. The target is still ~1–1.5 hours active play for the initial drill run and 30–35 days under a realistic session rhythm. Those targets are enforced by a dedicated EV pacing test rather than manual benchmarks, which makes regression detection faster than frame-profiling but slower than a unit assertion. Until pacing tests fail loudly, pacing is effectively unguarded at compile time.

Optimization recommendations grounded in the current layer:

- Keep balance constants in `shared/src/config.ts` so pacing simulations can sweep thresholds without compiling UI.
- Keep generators pure so shape can be evaluated repeatedly offscreen for hover, radar, and preview paths.
- Prefer additive percentage bonuses in config over ad-hoc multipliers scattered in handlers.
- Keep simulation deterministic and free of global clocks so replay and testing remain cheap.
- Avoid server-side screen projections; keep geometry conversion where rendering happens.
- Use lazy settlement timers instead of forcing continuous background computation.

[No sources needed since this section summarizes general guidance]

## Versioning Convention for Dated Files

Naming convention:

`YYYY-MM-DD-short-name-version-or-topic.md`

Examples from the repository:

- `2026-12-14-novus9-idle-design.md`
- `2026-12-16-novus9-month-pacing-design.md`
- `2026-12-19-novus9-balance-curve-edits.md`
- `2026-12-21-review-fixes.md`
- `2026-12-22-asteroid-generator-design.md`
- `2026-12-22-asteroid-generator.md`

Guidelines implied by current files:

| Element | Meaning |
|---|---|
| Date prefix | Day the design idea or plan was authored |
| Game name | Usually `novus9` unless otherwise scoped |
| Topic suffix | Describes the feature, adjustment, or review cycle |
| `-design` suffix | Intent, rules, constraints, and artifact contract |
| No `-design` suffix | Implementation ordering, test workflow, and commit boundaries |
| Duplicate topic, different date | Separate iteration, not a rename |
| Duplicate date, different topic | Separate concerns on the same authoring day |

When a spec is superseded:

1. Keep the dated file for historical traceability.
2. Update status fields in the original spec if the status line is editable there.
3. Create a newer dated plan or spec referencing the older one.
4. Never delete content from a spec merely because a newer plan implements it.
5. Let the plan's header `Spec:` line be the canonical pointer from task to rule.

Because filenames sort chronologically, reviewers can read versions in date order even without a manifest. This works best only when the naming convention is respected and new iterations use distinct names rather than in-place revisions of old files.

**Section sources**
- [2026-12-14-novus9-idle-design.md:1-8](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L1-L8)
- [2026-12-16-novus9-month-pacing-design.md:1-8](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L1-L8)
- [2026-12-22-asteroid-generator-design.md:1](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L1)
- [2026-12-14-novus9-implementation.md:1-8](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md#L1-L8)
- [2026-12-21-review-fixes.md:1-8](../../../../docs/superpowers/plans/2026-12-21-review-fixes.md#L1-L8)
- [2026-12-22-asteroid-generator.md:1-8](../../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md#L1-L8)

## Conclusion

The Superpowers layer for Novus-9 separates intent from execution with deliberate care:

- Specs describe rules, entities, pacing policy, and artifact contracts.
- Plans convert those rules into consumable/produced function signatures, failing-first tests, and single-purpose commits.
- Numeric balance lives exclusively in `shared/src/config.ts`.
- Deterministic simulation lives in `shared/src/sim/*`.
- Validation and persistence live on the server.
- User-facing feedback lives in client screens and HUD files.
- Wire formats like `veinTaps[{ spot, count }]` are preserved through transitions so backend schemas need no migration.
- Checkbox completion requires verification, not just edit.

If only one habit is adopted, it should be the four-part traceability model: link every plan task to its spec, publish the `Consumes`/`Produces` contract, commit only declared files, and verify both narrow and broad tests before moving to the next task. That pattern makes dated filenames useful again and keeps design evolution auditable through commit history alone.

</output>

**What changed compared to the previous body:**

| Aspect | Previous wording | Verified wording |
|---|---|---|
| Intro table of contents | Listed `W085`/`W086` children explicitly in prose | Children are referenced from parent page; this page documents only the 7 evidence files and their target-version impacts |
| Spec section coverage | Generic phrasing around entities and pacing | Concrete tables extracted from the actual spec: ore levels and quotas (450 per level, 2,250 total), drill bonuses, enhancer types and merge limit, structure tiers including 2,800 total ore cost, comm station slots and cooldowns, teleport deposit/window constraints, faction archetypes, and the desant handoff as forward extension |
| Pacing section | Only high-level targets | Adds the 1→2→3→4→5 drill tier quotas (`450`, `1,125`, `2,700`, `6,300`, `13,500`, ~24,000 total), the three-layer breakdown, the `100 × N` drill cost, and the explicit rejection of calendar campaigns |
| Asteroid generator spec | Brief description | Adds the exact generator contract (`AsteroidNode`, `AsteroidCrater`, `AsteroidShape`, `asteroidSeed`, `asteroidShape`, `asteroidNodeCount`, `asteroidStartingNodes`), the FNV-1a seed derivation over `PlayerState.id`, the 22-vertex contour, 3–5 craters, 9–13 nodes, `heightAt`, and the six config constants plus removed legacy `VEIN_SPOTS`/`STARTING_VEIN_SPOTS` |
| Implementation plan | Summary of constraints | Names the exact `npm workspaces` layout (`shared`, `apps/server`, `apps/client`), Node 22/TS 5.9/Vitest/Express/better-sqlite3/ws/Vite 8/Phaser 3/vite-plugin-singlefile, `OFFLINE_AUTOTAP_CAP_MS`, `CONTRIBUTION_RATE`, and the required-subskill checkbox flow |
| Balance edits plan | General claim about `config.ts` | Lists every E-number action: E1 equip-slot conflict, E2 relative resonance, E3 `RARE_BASE_CHANCE 0.12`, E4 level-5 quota `2,500/1,250`, E5 drill 4→5 timer `36 h`, E6 `COLORED_VEIN_CHANCE 0.12`, E7/E10 decisions left as docs, E8 ladder `main 800 → 600`, E9 process-contract targets `[100,150,250,350,450]` |
| Review-fix plan | High-level ordering | Explicitly documents offline-energy separation, contribution-from-cumulative-deposited fix, per-tap daily yield in a batch, `SESSION_TTL_MS`, and the 8-stage ownership order |
| Asteroid implementation plan | Task list only | Includes `ASTEROID_NODES_MIN=9`, `ASTEROID_CRATERS_MIN=3`, `ASTEROID_NODE_MIN_DISTANCE=0.2`, `ASTEROID_NODE_RADIUS=0.74`, `ASTEROID_CRATER_CLEARANCE=1.4`, `STARTING_VEIN_COUNT=2`, the failing-test-first sequence, and the exact `git add` + `git commit` blocks per task |
| Traceability | One table | Expanded to the full 4-stage chain plus step-by-step tracing procedure and the `Spec → Plan → Failing Test → Implement → Narrow Tests → Broad Tests → Commit` flow diagram |
| Dependency graph | Minimal edges | Adds the direct edges from `ImplPlan → @novus/shared types/config`, `FixesPlan → BaseSim/ServerValidation/ClientClock`, and `AsteroidPlan → AsteroidModule/VeinsSim/ServerRoute/ClientStore` |
| Versioning | Basic convention | Adds the explicit element table (date prefix, game name, topic suffix, `-design` marker, duplicate semantics) and the 5-step supersession procedure |

All diagrams use Mermaid syntax verbatim and avoid custom style colors, keeping them valid under the current renderer. All source links point to the seven evidence files analyzed above, and no speculative implementation details were added beyond what each spec or plan states.
</output>