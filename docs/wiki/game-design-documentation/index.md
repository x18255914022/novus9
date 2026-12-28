---
title: "Game Design Documentation & Plans"
source: qoder-repowiki
slug: "game-design-documentation"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Game Design Documentation & Plans

<cite>
**Referenced Files in This Document**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [README.md (players)](../../../docs/players/README.md)
- [base.md (players)](../../../docs/players/base.md)
- [faction.md (players)](../../../docs/players/faction.md)
- [mining.md (players)](../../../docs/players/mining.md)
- [2026-12-14-novus9-idle-design.md](../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-22-asteroid-generator-design.md](../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-14-novus9-implementation.md](../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
</cite>

## Table of Contents

1. Introduction
2. Project Structure
3. Core Components
4. Architecture Overview
5. Detailed Component Analysis
6. Dependency Analysis
7. Performance Considerations
8. Troubleshooting Guide
9. Conclusion
10. Appendices

## Introduction

This document describes the narrative-game design artifacts for Novus-9 and explains how the design documents, balance specs, implementation plans, simulation constants, and client screens relate to one another. Novus-9 is a portrait-mode idle mining mini-app where tapping veins produces ore, ore fills lifetime quotas, quotas unlock drills and structure upgrades, and faction activity drives seasonal competition. The game also acts as a precursor to a later planetary-invasion strategy game.

The primary audience is maintainers who need to update gameplay numbers or UI labels without silently breaking the intended pacing or rules. The guide is organized so that a reader can start from a player-facing behavior, reach the GDD, connect it to a superpower spec or plan, and finally trace the decision into `shared/src/config.ts` or `apps/client/src/ui/screens.ts`.

## Project Structure

The relevant design materials fall into four layers:

- Player-facing summaries under `docs/players`.
- GDD core loop and economy under `docs/gdd`.
- Superpower specs describing intended design under `docs/superpowers/specs`.
- Implementation plans describing approved change tasks under `docs/superpowers/plans`.
- Shared simulation constants under `shared/src/config.ts`.
- Client screen markup and helper text under `apps/client/src/ui/screens.ts`.

```mermaid
graph TB
    Players["Player Documents<br/>docs/players"] --> GDD["Core Loop & Economy<br/>docs/gdd"]
    GDD --> SpecIdle["Idle Design Spec<br/>spec 2026-12-14"]
    GDD --> SpecPacing["Month Pacing Spec<br/>spec 2026-12-16"]
    SpecPacing --> Config["Shared Simulation Constants<br/>shared/src/config.ts"]
    SpecPacing --> PlanEdits["Balance Curve Edits Plan<br/>plan 2026-12-19"]
    PlanEdits --> Config
    PlanEdits --> Screens["Client Screens<br/>apps/client/src/ui/screens.ts"]
    SpecAsteroid["Asteroid Generator Design<br/>spec 2026-12-22"] --> PlanAsteroid["Asteroid Generator Implementation Plan<br/>plan 2026-12-22"]
    PlanAsteroid --> Config
    PlanAsteroid --> Screens
    ReviewPlan["Review Fixes Plan<br/>plan 2026-12-21"] --> Config
    ReviewPlan --> Screens
```

**Diagram sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [config.ts](../../../shared/src/config.ts)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-22-asteroid-generator-design.md](../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-22-asteroid-generator.md](../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [2026-12-21-review-fixes.md](../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [screens.ts](../../../apps/client/src/ui/screens.ts)

**Section sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)

## Core Components

### Core loop and economy

The documented core unit is one tap on a vein producing ore and contributing toward quota. A session typically runs 10–15 minutes and consumes reactor energy by scanning veins, tapping, running orders, accepting drills, or using teleportation. The day-to-day loop includes collecting three daily contracts, maintaining a series bonus, and optionally participating in weekly chip wars. Longer-term progression combines drill levels, structure upgrades, enhancers, weapons, faction contribution, and the season.

Key assumptions are:

| Area | Assumption | Design reference |
|---|---|---|
| Atomic action | One tap yields base ore plus a rare-drop chance; level drops cascade downward. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [mining.md (players)](../../../docs/players/mining.md) |
| Session budget | One session equals five hours of reactor output. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md), [config.ts](../../../shared/src/config.ts) |
| Daily limit | Soft limit cuts chances after two or three sessions but does not hard-block play. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [mining.md (players)](../../../docs/players/mining.md) |
| Quota behavior | Quota is a lifetime mined counter; spent ore does not reduce progress. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [mining.md (players)](../../../docs/players/mining.md) |
| Meta cycle | Drills, structures, daily contracts, faction contribution, weapon purchases, and seasons form long cycles. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [faction.md (players)](../../../docs/players/faction.md) |
| Energy economics | Capacity limits accumulation more than flow during normal play. | [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md), [config.ts](../../../shared/src/config.ts) |

Energy is treated as an entry threshold rather than a strictly scarce currency. The actual pacing constraint is mostly the soft daily tap limit, drill installation timers, storage capacity, and quota volume.

#### Core loop flow

```mermaid
flowchart TD
    Start["Enter Mine"] --> Veins{"Veins available?"}
    Veins -->|No| Scan["Pay radar energy and scan"]
    Veins -->|Yes| Tap["Tap vein"]
    Tap --> Ores["Add base and possible rare ore"]
    Scan --> MoreVeins["Find ordinary, big, or colored vein"]
    MoreVeins --> Veins
    Ores --> Quota["Increase lifetime mined quota"]
    Quota --> DrillAvailable{"All quota colors complete?"}
    DrillAvailable -->|No| EnergyCheck{"Enough energy for next session action?"}
    DrillAvailable -->|Yes| AcceptDrill["Spend drill acceptance energy and start timer"]
    EnergyCheck -->|Yes| Actions["Scan, order, teleport, auto-tap, build"]
    EnergyCheck -->|No| OfflineAccumulate["Accumulate reactor energy offline"]
    Actions --> SessionEnd["Session ends or soft daily limit applies"]
    OfflineAccumulate --> SessionEnd
    SessionEnd --> DayReset["Day reset at 00:00 UTC"]
    AcceptDrill --> NextDrillLevel["Unlock next ore level and continue meta cycle"]
```

**Diagram sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [mining.md (players)](../../../docs/players/mining.md)
- [faction.md (players)](../../../docs/players/faction.md)

**Section sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [mining.md (players)](../../../docs/players/mining.md)
- [base.md (players)](../../../docs/players/base.md)

### Player archetypes and profiles

The player documentation reads like both a quickstart and an intent map. It describes what new players see in their first five minutes, which tabs correspond to which systems, and what rhythm the designers expect across days. These profiles help tune progression because they state how often players should return, what decisions matter early, and what background automation should preserve.

| Profile area | What it documents | Why it matters for tuning |
|---|---|---|
| First five minutes | Mine tab, initial veins, tap, radar, quota, pending drill, Base, and Drill tabs. | Ensures day-one energy, starting veins, and drill availability produce immediate engagement rather than a wall. |
| Screen and tab map | Mine, Base, Drill, Comm, Profile responsibilities. | Keeps each screen focused on its loop: production, upgrades, enhancement, social/faction goals. |
| Rhythm | Two to three short sessions per day; about 25 hours of energy accumulation; offline automations for tapping and processing. | Justifies reactor capacity, auto-scan, off-limit taps, and long structure/drill timers. |
| Mining | Vein limits, tap results, megavein odds, colors, levels, quota table, drill cost/timer, daily limit, energy, storage. | Taps directly onto simulation tables and constants such as `QUOTA_BY_LEVEL`, `DRILL_BUILD_MS`, `REACTOR_CAPACITY`, and `OFFLINE_AUTOTAP_CAP_MS`. |
| Base | Building costs, secondary ore, timers, radar upgrade, automation toggles, processor branches, enhancer slots and fusion, teleport window. | Provides visible feedback behind every number under `STRUCTURE_UPGRADE_COSTS`, `PROCESS_*`, `AUTOTAP_ENERGY`, `SMELT_RATE`, and `TELEPORT_*`. |
| Faction and comm | Contracts, order types and TTL, contribution rules, weapons, pot window, chip war time, season target, place multiplier. | Connects social loops to `COMMAND_REWARD_*`, `CONTRIBUTION_RATE`, `WEAPONS`, `CHIPWAR_HOUR_UTC`, `DEPOSIT_WINDOW_MS`, and `PLACE_MULTIPLIER`. |

The player README also names Mine, Base, Drill, Comm, and Profile as the primary navigation targets. That means balance changes touching ore generation, processors, teleports, commands, or seasonal rewards must be explainable from those screens.

**Section sources**
- [README.md (players)](../../../docs/players/README.md)
- [mining.md (players)](../../../docs/players/mining.md)
- [base.md (players)](../../../docs/players/base.md)
- [faction.md (players)](../../../docs/players/faction.md)

### Superpower specs

Three main specs describe intended behavior before implementation was finalized:

- Idle design: single-player prototype, core rules, ore/drill/base/enhancer/economy foundations, and the relationship to the future second game.
- Month pacing design: transition from a fast hour-long run to a 1–2 month experience with 10–15 minute sessions, structured session budgets, timers, processor branches, soft daily limits, and quota targets aiming for drill 5 near day 30–35.
- Asteroid generator design: replace the static sprite with a seeded procedural 2.5D body whose outline, craters, node count, and nodes come deterministically from the player ID, while keeping vein economics unchanged.

These specs are design contracts. They explicitly say that final numbers belong in `shared/src/config.ts` and that mechanics should only change when the spec says so. Balance edits under the month-pacing spec were meant to be reached through simulation, tests, and constant updates rather than ad hoc code logic.

**Section sources**
- [2026-12-14-novus9-idle-design.md](../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-22-asteroid-generator-design.md](../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)

### Superpower plans

Plans translate accepted specs into executable tasks. Four plans are relevant here:

| Plan | Purpose | Connection to implementation |
|---|---|---|
| Implementation plan | Bootstrap workspace, shared types, config contract, server truth, client HUD, and test harness. | Establishes the rule that all balance numbers go into `shared/src/config.ts`. |
| Balance curve edits plan | Apply specified rule and number fixes E1–E10, including dual enhancer-type prevention, relative resonance, quota and timer values, and contract targets. | Updates `shared/src/sim/*`, `shared/src/config.ts`, client drill screen handling, and matching tests. |
| Review fixes plan | Correct persistence, clock sync, queue safety, validation, offline accumulation, and background hygiene without changing balance constants. | Touches `shared/src/sim/*`, server actions, client API/store/clock, and per-task tests. |
| Asteroid generator plan | Generate deterministic asteroid shape and vein nodes, add generator constants, and adapt vein/node APIs without changing economy. | Extends `shared/src/config.ts`, adds `shared/src/asteroid.ts`, and updates server validation and client rendering. |

Each plan states its global constraints, file responsibilities, and expected failing pass pattern for tests. This is the mechanism that keeps designs aligned with evolving balance numbers.

**Section sources**
- [2026-12-14-novus9-implementation.md](../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Architecture Overview

Novus-9's design is split between written intent and shared runtime data. Specs describe intent; the GDD captures live rules and curves; shared constants encode current behavior; plans describe intended changes; and screens expose consequences to players.

```mermaid
graph LR
    Spec["Superpower Specs"] --> Intent["Design Intent"]
    GDD["GDD Core Loop"] --> Rules["Live Rules"]
    Rules --> Sim["Simulation Functions"]
    Sim --> Config["shared/src/config.ts"]
    Sim --> Server["Server State and Validation"]
    Sim --> Client["Client Screens"]
    Plan["Implementation Plans"] --> Config
    Plan --> Sim
    Plan --> Client
    Feedback["Playtesting Feedback"] --> GDD
    Feedback --> Spec
    Feedback --> Plan
```

The central rule is that gameplay numbers should remain in `shared/src/config.ts`. Clients and servers read these values or derive effects from them. The client exposes derived meaning through screen texts such as costs, probabilities, reasons for disabled buttons, and timer formatting.

**Diagram sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)

**Section sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)

## Detailed Component Analysis

### Core loop constants and pacing

Quotas define lifetime ore collection by ore level. Current simulation defines increasing totals for levels 1 through 5, with rare ore equal to half the base color quota per level. The GDD records the observed shape as `base_L = 100 · 2.5^(L−1)` before compression and confirms rare quota as roughly half of base color totals.

The following table summarizes constants visible in the current configuration and their visible meaning.

| Constant group | Meaning | Where it affects gameplay |
|---|---|---|
| Quota by level | Lifetime ore required to accept each drill level. | Drill acceptance, drill-level unlocking, miner progression screen. |
| Level chance constants | Base chance per tap for each ore level and drill-level bonus. | Vein rolling, drilling progression feel. |
| Rare chance | Base rare drop probability. | Mining screen rarity feedback. |
| Enhancer constants | Per-level power, precision, flow, and resonance scaling. | Drill screen, mining roll calculations, enhancer descriptions. |
| Structure costs and timers | Main and secondary ore costs, build durations, and maximum levels. | Base screen building cards, automation card, upgrade map. |
| Drill build times | Energy cost and real-time installation duration per drill level. | Mine panel pending-drill button and timer. |
| Reactor constants | Hourly energy generation, capacity, session share, and autotap rules. | Energy HUD, session budget, offline accumulation, tap limit. |
| Faction and season constants | Command rewards, weapons, deposit window, chip war time, season drill 5 target, place multipliers. | Comm and Profile screens, season leaderboard, token display. |
| Asteroid constants | Node range, crater range, clearance, node radius, and starting vein count. | Procedural asteroid generation and initial mine state. |

#### Monthly pacing targets versus current numbers

The month-pacing spec aimed for drill 5 near day 30–35 with two to three daily sessions. The balance curve edit plan then codified specific quota and timer adjustments. In this repository snapshot, the implemented configuration shows:

- Quota totals per level: `[100,250,600,1400,2500]` base colors, `[50,125,300,700,1250]` rare.
- Base drill installation durations of approximately 15 minutes, 2 hours, 8 hours, 24 hours, and 36 hours.
- Drill acceptance energy of `100 × N`.
- Reactor capacities of `[6000,8000,10000,12500,15000]` with hourly generation of `[240,320,400,500,600]`.
- Session share constant set to five hours of reactor output per session.

If a designer wants drill 5 around day 30–35 again, the balance curve edits plan prescribes updating `shared/src/config.ts`, validating with EV/pacing tests, and syncing documentation instead of moving timing logic into simulation functions.

**Section sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [config.ts](../../../shared/src/config.ts)

### Superpower rule fixes and UI implications

The balance curve edits plan links specific rules directly to simulation logic and client text:

- Preventing the same enhancer type from occupying multiple slots.
- Making resonance scale as a relative fraction of the base chance for the next drill level.
- Keeping the rare base chance at the documented value.
- Adjusting level 5 quota to the implemented base and rare values.
- Setting drill 4→5 installation to 36 hours.
- Keeping the colored vein chance documented.
- Using the upper ladder step for structure costs.
- Matching daily contract process targets to their planned sequence.

Each fix has a corresponding file responsibility. For example, the dual-enhancer-type restriction touches the equip function, the Drill screen's equip/disable text, and related tests. This ensures that a numerical or behavioral correction cannot drift away from what the user sees.

#### Enhancer equip decision flow

```mermaid
flowchart TD
    Start["Equip enhancer request"] --> CheckSlot{"Slot valid and open?"}
    CheckSlot -->|No| Reject["Return failure reason"]
    CheckSlot -->|Yes| FindTarget{"Enhancer exists?"}
    FindTarget -->|No| Reject
    FindTarget -->|Yes| SameType{"Another slot already holds same type?"}
    SameType -->|Yes| SameTypeReject["Reject and show 'same type already equipped'"]
    SameType -->|No| PlaceOnSlot["Place enhancer on selected slot"]
    PlaceOnSlot --> ClearOld["Clear previous item in that slot"]
    ClearOld --> Success["Return updated state"]
    Reject --> End(["Action rejected"])
    SameTypeReject --> End
    Success --> End
```

**Diagram sources**
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [screens.ts](../../../apps/client/src/ui/screens.ts)

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [screens.ts](../../../apps/client/src/ui/screens.ts)

### Processor and base-screen behavior

The base documentation describes the two independent processor branches: automatic processing and smelting. Automatic processing makes attempts according to interval, uses the base batch of ten units, avoids spending ore when less than ten units exist, increases a processed counter, and contributes to the daily process contract. Smelting converts ten units of the same color at level `N` into one unit at level `N+1` without energy cost and without adding to quota or processed counts.

The implementation plan for balance edits further ties the enhanced descriptions back to exact per-level constants so interface text stays consistent with rules. This reduces the risk that a maintenance pass rewrites "+2%" in copy while leaving formula constants different.

#### Processor branch selection

```mermaid
flowchart TD
    Start["Process request"] --> Branch{"Branch selected"}
    Branch --> Auto["Auto-processing attempt"]
    Branch --> Smelt["Smelt 10 → 1"]
    Auto --> EnoughOre{"At least 10 units of chosen type?"}
    EnoughOre -->|No| Skip["Skip attempt without spending ore"]
    EnoughOre -->|Yes| Chance["Roll chance with base, ore level, and auto level"]
    Chance --> Result{"Success?"}
    Result -->|Yes| Produce["Grant enhancer or success reward"]
    Result -->|No| Consume["Consume 10 ore"]
    Produce --> UpdateCounts["Update processed counter and contract"]
    Consume --> UpdateCounts
    Smelt --> SmeltValid{"Smelt steps unlocked and enough ore?"}
    SmeltValid -->|No| RejectSmelt["Reject and explain why"]
    SmeltValid -->|Yes| Convert["Convert to higher level"]
    Convert --> Done(["State updated"])
    UpdateCounts --> Done
    Skip --> Done
    RejectSmelt --> Done
```

**Diagram sources**
- [base.md (players)](../../../docs/players/base.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [config.ts](../../../shared/src/config.ts)

**Section sources**
- [base.md (players)](../../../docs/players/base.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [config.ts](../../../shared/src/config.ts)

### Faction, contracts, and season

Faction documentation describes three daily contracts, orders, contribution via teleport, weapons bought with personal contribution, chip-war window, season progression, and place multipliers applied to the second game. Chips, pots, and contribution are governed by shared constants such as `CHIPWAR_HOUR_UTC`, `DEPOSIT_WINDOW_MS`, `CONTRIBUTION_RATE`, `COMMAND_REWARD_CONTRIBUTION_RATE`, `COMMAND_REWARD_ENERGY`, `MIN_COMMAND_REWARD_CONTRIBUTION`, `WEAPONS`, `PLACE_MULTIPLIER`, `MAX_DRILL_LEVEL`, `SEASON_DRILL5_TARGET`, and `SEASON_MAX_DAYS`.

The key maintenance observation is that contract targets, command reward ranges, weapon prices, and season thresholds all appear together in the social loop but have separate impacts on energy balance, faction pot pacing, and end-of-season incentives. When adjusting daily contracts, maintainers should check:

1. Whether contract targets exceed realistic session output.
2. Whether reward energy overfunds reactors and defeats the soft daily limit.
3. Whether contribution rewards unintentionally encourage tiny teleport batches.
4. Whether weapon prices match faction weapon stat progression.
5. Whether season targets still align with the target of roughly month-long participation.

#### Faction contribution decision flow

```mermaid
flowchart TD
    Start["Teleport ore"] --> Window{"Within deposit window?"}
    Window -->|No| Deny["Reject until chip-war window opens"]
    Window -->|Yes| Units{"Units within teleport max send?"}
    Units -->|No| Truncate["Use allowed amount"]
    Units -->|Yes| UseExact["Use requested amount"]
    Truncate --> Energy{"Enough energy?"}
    UseExact --> Energy
    Energy -->|No| Reject["Reject and show missing energy"]
    Energy -->|Yes| Consume["Deduct energy and stock"]
    Contribute["Compute contribution from cumulative deposited ore"]
    UpdateAccount["Increase deposited and faction contribution"]
    SyncPot["Sync faction pot and season score"]
    SyncAccount --> Done(["Confirm successful transfer"])
    Contribute --> SyncAccount
    Reject --> Done
    Deny --> Done
```

**Diagram sources**
- [faction.md (players)](../../../docs/players/faction.md)
- [config.ts](../../../shared/src/config.ts)

**Section sources**
- [faction.md (players)](../../../docs/players/faction.md)
- [config.ts](../../../shared/src/config.ts)

### Asteroid generator design and implementation

The asteroid generator design replaces a static sprite with procedurally generated geometry derived from the player ID. It preserves vein economics, keeps `MAX_VEINS` at three, and maintains compatible vein index semantics by generating at least nine nodes. The design specifies seed computation through FNV-1a over the player ID, followed by ordered PRNG calls producing outline, craters, node count, node positions, and relief phases.

The associated implementation plan adds constants to the shared config, writes deterministic tests, defines the public API, and adapts vein creation, node counting, mega vein acceptance checks, store expectations, and HUD strings.

| Aspect | Design decision | Maintenance implication |
|---|---|---|
| Seed source | FNV-1a from player ID. | No schema migration; identical player ID always reproduces shape. |
| Node count | Nine to thirteen nodes. | Old vein indices 0–6 stay valid for existing players. |
| Starting nodes | Two starting veins. | Initial mine view still matches old UX without veining work. |
| Geometry | Outline, craters, nodes, and height function. | Server and client agree on position math without importing Phaser. |
| VEIN_SPOTS removal | Nodes replace fixed spot positions. | Only `spot` meaning changes; column name and wire format stay stable. |
| Test model | Deterministic seed, bounds, spacing, crater clearance, inside-outline check, distinct starting nodes. | Every future generator change requires regenerating expectations, not editing seeds. |

**Section sources**
- [2026-12-22-asteroid-generator-design.md](../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [2026-12-22-asteroid-generator.md](../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)
- [config.ts](../../../shared/src/config.ts)

## Dependency Analysis

The design documentation layer depends on one central shared artifact: `shared/src/config.ts`. The most common integration mistakes occur when constants are duplicated, renamed locally, or inferred from screenshots instead of reading the shared file.

```mermaid
graph LR
    Config["shared/src/config.ts"] --> Mining["Mining rules"]
    Config --> Base["Base and processor rules"]
    Config --> Faction["Commands, weapons, season"]
    Config --> Asteroid["Generator bounds"]
    Mining --> Screens["apps/client/src/ui/screens.ts"]
    Base --> Screens
    Faction --> Screens
    Asteroid --> Screens
    GDD["GDD core loop"] --> Config
    Plan["Balance and review plans"] --> Config
```

**Diagram sources**
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)

### Trace matrix

The following mapping shows how a typical design decision reaches code.

| Design decision | Design location | Simulation/constant location | UI location |
|---|---|---|---|
| Quota volumes and quota-by-level lookup | Core loop and economy GDD; monthly pacing spec | `QUOTA_BY_LEVEL` and `quotaFor` in `shared/src/config.ts` | Mine quota bar and pending drill prompt |
| Tap level cascade and drill bonus | Core loop and economy GDD; mining player docs | `LEVEL_BASE_CHANCE` and `DRILL_LEVEL_BONUS` in `shared/src/config.ts`; `levelChance` in mining simulation | Miner feedback and drill level badge |
| Relativized resonance benefit | Balance curve edit plan E2 | `ENHANCER_RESONANCE_PER_LEVEL` and resonant chance logic | Drill enhancer description |
| Dual enhancer-type prevention | Balance curve edit plan E1 | Equip logic in `shared/src/sim/enhancers.ts` | Drill screen disable reason |
| Energy generation, capacity, session budget | Month pacing spec; core loop GDD | `REACTOR_GEN_PER_HOUR`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE` | Energy panel and session explanation |
| Structure upgrade costs and timers | Base player docs; month pacing spec | `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_SECONDARY_COLOR`, `STRUCTURE_BUILD_MS` | Base building cards and upgrade map |
| Process chance and intervals | Base player docs; balance edits plan | `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL`, `PROCESS_RARE_CHANCE`, `PROCESS_STATION_CHANCE_PER_LEVEL` | Processor branch cards and manual process panel |
| Contract and faction rewards | Faction player docs; balance edits plan | Command and weapon constants, contribution rate, deposit window | Comm and Profile screens |
| Asteroid node ranges and vein start count | Asteroid generator design and plan | `ASTEROID_NODES_MIN/MAX`, `CRATERS_MIN/MAX`, clearance, radius, starting vein count | Mine vein count header |
| Soft daily limit behavior | Core loop GDD; mining player docs | Daily yield thresholds and session-based tap accounting | Limit chip label and reduced-yield tooltip |

**Section sources**
- [01-core-loop-and-economy.md](../../../docs/gdd/01-core-loop-and-economy.md)
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)

## Performance Considerations

The design favors predictable client-server interactions and deterministic simulation over heavy local computation:

- Simulation logic is defined as pure functions taking state, arguments, and random number generators. This allows testing each balance path without loading network or browser state.
- Configuration concentrates all tunable numbers so a balance pass changes fewer files and can be verified by tests.
- Daily resets, settlement, and offline processing use lazy triggers tied to time boundaries rather than continuous polling.
- The asteroid generator separates pure geometry computation from rendering, letting the server know only the node count needed for vein validation.
- Client screens generate markup from state and formatted helpers, minimizing repeated derivation of raw numbers inside render paths.

Maintainers should prefer pushing constants down rather than hardcoding values in event handlers or screen components. Repeated literals are the fastest way for screen copy and gameplay rules to drift.

[No sources needed since this section provides general guidance based on previously cited architecture and planning constraints]

## Troubleshooting Guide

Common maintenance problems for this project and their recommended checks:

| Symptom | Likely cause | Suggested check |
|---|---|---|
| Button appears enabled but server rejects the action | Client does not reflect a server-side constraint or shared permission rule. | Compare the enabling condition with the relevant guard in simulation or config. |
| New balance numbers look wrong in text but correct in tests | Text built manually from copied literal values. | Replace literals with values imported from `shared/src/config.ts`. |
| Drill progression is faster than the spec | Quota totals, daily yield, or reactor capacity changed without updating pacing expectation. | Re-run pacing/EV tests described in the balance curve edit plan. |
| Contribution rises too fast on small transfers | Contribution computed per-send instead of from cumulative deposited ore. | Use the gap-fix approach: compute against total deposited and enforce minimum per transaction. |
| Off-session energy feels slow or too generous | Offline accumulation capped by an earlier autotap window instead of reactor capacity. | Verify that energy generation spans the full elapsed period while the autotap window remains capped. |
| Vein numbers break after refactoring asteroids | Fixed vein spots replaced by node indices. | Confirm node count is at least nine, starting nodes are distinct, and `spot` references node index rather than array position. |
| Weekly contracts never refresh | Day boundary or settlement trigger not reached. | Check day key calculation, lazy settlement at first request, and whether counters clear on the new day. |
| Chip-war timing mismatches timezone | Chip war time stored in UTC but displayed assuming local offset. | Store chip war hour and window in UTC constants and format with explicit offset notes. |
| Season does not end when expected | Finalization runs only after chip war instead of on every season tick. | Ensure final check occurs on regular season ticks as prescribed by the review fixes plan. |

Most of these failures originate from the same maintenance discipline: keep rules pure, keep constants centralized, document the expected failing test case, commit one logical change, and update documentation alongside implementation.

**Section sources**
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../docs/superpowers/plans/2026-12-21-review-fixes.md)
- [2026-12-22-asteroid-generator.md](../../../docs/superpowers/plans/2026-12-22-asteroid-generator.md)

## Conclusion

Novus-9's design system is intentionally layered:

1. Player documents state what players do and what rhythm they should follow.
2. The GDD captures the current rules, economies, and curves with explicit references to shared simulation files.
3. Superpower specs describe intended design evolution for idle loops, monthly pacing, and procedural asteroid visuals.
4. Implementation plans convert those specs into tested changes bounded by global constraints.
5. `shared/src/config.ts` owns the authoritative numbers.
6. `apps/client/src/ui/screens.ts` renders consequences, explanations, and status messages derived from those constants.

When updating game design documents, treat the current shared configuration as the source of truth for observed numbers, treat specs as the source of intended numbers, and treat plans as the record of approved changes. After any numeric update, verify the pacing expectation, confirm affected tests, and rewrite any screen text that previously contained hand-maintained literals.

## Appendices

### Maintainer checklist for design-document updates

Use this checklist whenever constants, pacing, or player-facing behavior changes.

1. Identify the originating artifact: GDD rule, player doc note, spec decision, or review finding.
2. Locate the current constant in `shared/src/config.ts` or the relevant shared simulation module.
3. Determine affected screens, especially Mine, Base, Drill, Comm, and Profile.
4. Add or update a failing test before editing production behavior.
5. Update `shared/src/config.ts`, then refresh related tests and UI expectations.
6. Rewrite screen copy so it imports numbers rather than duplicating literals.
7. If the mechanic changed materially, update the matching player doc or spec.
8. Record the reason in the appropriate plan if the change is part of a staged effort.
9. Run the single-file test, full test suite, and build script as instructed by the responsible plan.
10. Commit one logical change with a descriptive message and avoid mixing balance edits with unrelated refactors.

**Section sources**
- [config.ts](../../../shared/src/config.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [2026-12-14-novus9-implementation.md](../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
- [2026-12-21-review-fixes.md](../../../docs/superpowers/plans/2026-12-21-review-fixes.md)