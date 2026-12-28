---
title: "Design Specs (Intent / Rules)"
source: qoder-repowiki
slug: "superpowers-specs"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "superpowers-specs-plans"
---
# Design Specs (Intent / Rules)

<cite>
**Referenced Files in This Document**   
- [2026-12-14-novus9-idle-design.md](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-22-asteroid-generator-design.md](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md)
- [config.ts](../../../../shared/src/config.ts)
- [index.ts](../../../../shared/src/index.ts)
- [rng.ts](../../../../shared/src/rng.ts)
- [types.ts](../../../../shared/src/types.ts)
- [state.ts](../../../../shared/src/sim/state.ts)
- [veins.ts](../../../../shared/src/sim/veins.ts)
- [mining.ts](../../../../shared/src/sim/mining.ts)
- [base.ts](../../../../shared/src/sim/base.ts)
- [enhancers.ts](../../../../shared/src/sim/enhancers.ts)
- [daily.ts](../../../../shared/src/sim/daily.ts)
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

`docs/superpowers/specs` is the intent layer for Novus-9: a vertical 9:16 idle miner about ore collection on asteroid 9-A around the planet Novus. Three dated specification files form an evolving contract that `shared/src/config.ts`, `shared/src/sim/*`, and the client/server apps implement.

The specifications differ from plans by separating **what must be true** from **when it will be built**. A plan such as [2026-12-14-novus9-implementation.md](../../../../docs/superpowers/plans/2026-12-14-novus9-implementation.md) describes build order; a spec describes values, numeric tables, boundaries, constants, and deterministic behavior. When balance changes are needed, the pacing spec requires adjusting numbers rather than mechanics.

All three specs begin with date and status metadata so that decisions can be tracked chronologically even before implementation:

| Specification | Date | Status | Primary purpose |
|---|---|---|---|
| 2026-12-14-novus9-idle-design.md | 2026-12-14 | утверждено | Game identity, ore levels, quotas, drill, enhancements, buildings, faction economy, chip-war window, season, desant token, screens, API table |
| 2026-12-16-novus9-month-pacing-design.md | 2026-12-16 | утверждено | Three-layer pacing model, monthly drill targets, reactor budget, building ladder, processor split, daily reset and soft tap limit |
| 2026-12-22-asteroid-generator-design.md | 2026-12-22 | утверждено | Replace static sprite with deterministic procedural 2.5D body and vein nodes generated from player ID |

Filenames encode versioning by ISO date followed by the artifact name. Later editions do not overwrite earlier ones because their filename includes the publication date. For example, the generation change in [2026-12-22-asteroid-generator-design.md](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md) is attached to the December 22 decision rather than replacing the December 14 rules about ore or drills.

The original idle design specifies one HTML build running inside both VK Mini Apps and Telegram WebApp, a single main verb (tap a vein), server-side truth for contribution and seasons, and a seasonal finish that passes state through a desant token into a second game. Its explicit out-of-MVP list removes real-time multiplayer mining, PvP, player trading, clans, seasonal events, paid items, chat, and multiple asteroids. It also keeps the second strategy game out of scope except for the transition mechanism.

The pacing design revises the progression curve so the entire run stretches toward one month under a two-to-three-session-per-day play pattern. Drill 1 is targeted on day 1, drill 5 on days 16–33, and month 2 becomes the season. It introduces session-based reactor budgets, server-side construction timers, lazy daily rollover, and contract rewards tied to streak completion. It rejects calendar-based campaigns but keeps season, chip war, orders, weapons, and descent rules intact.

The asteroid generator design replaces the static `asteroid.png` sprite plus `VEIN_SPOTS` array with a deterministic procedural 2.5D body whose shape and vein-node count derive from an FNV-1a hash of the player id. It defines a public RNG contract for `shared/src/asteroid.ts` and migrates the semantic meaning of the `Vein.spot` field from an index into a fixed list to an index into per-player node slots — without renaming the stored column.

**Section sources**
- [2026-12-14-novus9-idle-design.md:1-30](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L1-L30)
- [2026-12-14-novus9-idle-design.md:30-65](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L30-L65)
- [2026-12-16-novus9-month-pacing-design.md:1-35](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L1-L35)
- [2026-12-22-asteroid-generator-design.md:1-40](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L1-L40)

## Project Structure

The three specs occupy the same directory under the project’s documentation tree, while plans occupy a sibling directory that organizes development tasks:

```text
docs/
  superpowers/
    specs/
      2026-12-14-novus9-idle-design.md
      2026-12-16-novus9-month-pacing-design.md
      2026-12-22-asteroid-generator-design.md
    plans/
      2026-12-14-novus9-implementation.md
```

This separation reinforces the design-vs-execution distinction. Plans organize tasks for development and testing; specs define invariant values used across shared simulation code, server logic, tests, and the client display layer.

A single file maps the relationship between documentation and implementation:

```mermaid
graph TB
  SpecIdle["idle design spec"] --> Config["shared/src/config.ts"]
  SpecPacing["month pacing spec"] --> Config
  SpecAsteroid["asteroid generator spec"] --> Config
  SpecAsteroid --> Types["shared/src/types.ts"]
  SpecAsteroid --> State["shared/src/sim/state.ts"]
  SpecAsteroid --> Veins["shared/src/sim/veins.ts"]
  SpecAsteroid --> Asteroid["shared/src/asteroid.ts"]
  SpecIdle --> Mining["shared/src/sim/mining.ts"]
  SpecPacing --> Daily["shared/src/sim/daily.ts"]
  SpecPacing --> Base["shared/src/sim/base.ts"]
  SpecIdle --> Enhancers["shared/src/sim/enhancers.ts"]
  Config --> SimExports["shared/src/index.ts"]
  SimExports --> ClientApp["apps/client"]
  SimExports --> ServerApp["apps/server"]
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [index.ts:1-15](../../../../shared/src/index.ts#L1-L15)

**Section sources**
- [2026-12-14-novus9-idle-design.md:250-369](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L250-L369)
- [2026-12-22-asteroid-generator-design.md:320-342](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L320-L342)

## Core Components

Each spec corresponds to a group of game rules whose final numeric values live in one place.

### Ore levels and lifetime quotas

The base spec defines five ore levels plus rare ore inside every level. The per-level quota is 100 × 4 base colors + 50 rare = 450 units per level, 2,250 total. Quota is a lifetime counter based on `mined`; crafting, processing, and deposit do not reduce it.

The pacing spec revises the long-term curve so the entire run stretches toward one month. The revised totals become approximately 450 + 1,125 + 2,700 + 6,300 + 13,500 ≈ 24,000 quota units, with the rare share equal to one-eighth of each level's base sum.

| Level | Base color | Rare | Total (pacing) |
|---|---:|---:|---:|
| 1 | 100 | 50 | 450 |
| 2 | 250 | 125 | 1,125 |
| 3 | 600 | 300 | 2,700 |
| 4 | 1,400 | 700 | 6,300 |
| 5 | 3,000 | 1,500 | 13,500 |

The current `QUOTA_BY_LEVEL` contains the pacing revision for all five levels: level 1 stays at 100+50, while levels 2–5 follow the paced values, including 2,500 per base color and 1,250 rare at level 5. New simulations should use the pacing values until the owning file explicitly rolls them back.

**Section sources**
- [2026-12-14-novus9-idle-design.md:30-60](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L30-L60)
- [2026-12-16-novus9-month-pacing-design.md:20-65](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L20-L65)
- [config.ts:1-20](../../../../shared/src/config.ts#L1-L20)

### Drill, slots, and per-tap chance cascade

Drill level N opens ore N+1 and adds a flat bonus to its own level's chance. Slot openings follow `[0, 3, 5]`: one slot at start, two more starting at drill 3, three more starting at drill 5. After drill 5 the game continues freely, quota disappears, and stock feeds both the faction pot and processing.

Per-tap chances cascade downward. Level +1 is always the fallback. Level +5 has a base chance of 1.5% and 16.5% when drill 5 is active. Resonance multiplies the next-level base chance rather than adding to the already-drilled chance. Rare ore is a secondary roll after base drops.

| Level | Base chance | With matching drill |
|---|---:|---:|
| +1 | 100% (fallback) | — |
| +2 | 25% | 40% |
| +3 | 10% | 25% |
| +4 | 4% | 19% |
| +5 | 1.5% | 16.5% |

```mermaid
flowchart TD
  Start["Tap accepted"] --> OpenLevel["Open highest drill + 1"]
  OpenLevel --> Cascade{"Roll from top down"}
  Cascade -->|Hit| Success["Drop ore at chosen level"]
  Cascade -->|Miss| NextLower["Try lower level"]
  NextLower --> MoreLevels{"More levels remain?"}
  MoreLevels -->|Yes| Cascade
  MoreLevels -->|No| Fallback["Always drop +1"]
  Success --> RareCheck{"Rare roll"}
  Fallback --> RareCheck
  RareCheck -->|Success| RareDrop["Additional rare ore"]
  RareCheck -->|Fail| Complete["Complete"]
  RareDrop --> Complete
```

**Diagram sources**
- [2026-12-14-novus9-idle-design.md:60-110](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L60-L110)
- [config.ts:20-40](../../../../shared/src/config.ts#L20-L40)
- [mining.ts:55-110](../../../../shared/src/sim/mining.ts#L55-L110)

**Section sources**
- [2026-12-14-novus9-idle-design.md:60-140](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L60-L140)
- [config.ts:20-55](../../../../shared/src/config.ts#L20-L55)
- [mining.ts:55-115](../../../../shared/src/sim/mining.ts#L55-L115)

### Enhancer types and effects

Ore color determines enhancer type. There is no direct mapping from enhancer level to drill level except where required by slot unlocking and merge limits.

| Ore color | Type | Effect |
|---|---|---|
| Red | might | Tap power increases by 1 per level |
| Blue | precision | Rare chance increases by 2% per level |
| Green | flow | Autotap speed increases by 1 per second per level |
| Black | resonance | Next-level ore chance increases by 25% of base per level |

Enhancement levels run from 1 to 5. Merging requires matching type and level, both unslotted, and produces a single enhancer at level +1. Processing cost is a batch of 10 ore; success is 12% plus 2% per ore level, or 30% for rare ore producing level-2 enhancers. The processing station's auto branch contributes a +3% bonus per station level.

Descriptions are computed from balance constants so interface text cannot drift from implemented values.

**Section sources**
- [2026-12-14-novus9-idle-design.md:100-140](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L100-L140)
- [config.ts:20-55](../../../../shared/src/config.ts#L20-L55)
- [enhancers.ts:1-40](../../../../shared/src/sim/enhancers.ts#L1-L40)

### Buildings and cost ladder

Early design names the four main structures storage, energy reactor, comm station, and teleport. All begin at level 1 and progress to 5. Pacing replaces the separate per-building color-and-level tables with one ladder per upgrade step, doubling the main ore and adding secondary ore at 25% from step 2 onward.

| Upgrade step | Main ore | Secondary ore |
|---|---:|---:|
| 1 → 2 | 100 level 1 | none |
| 2 → 3 | 200 level 2 | 50 level 1 |
| 3 → 4 | 400 level 3 | 100 level 2 |
| 4 → 5 | 800 level 4 | 200 level 3 |

Main ore color is fixed by structure; secondary ore follows a circular rule: teleport red → blue, reactor blue → green, comm green → black, storage black → red, processor red → red, smelt red → red. Build times use minutes in milliseconds for levels 2–5, and the drill installation ladder also includes longer later install times up to 36 hours.

Storage capacity grows from 500 to 8,000. Reactor output is hourly and converted to per-second generation, with capacity defining only accumulation room. Comm slots grow from 1 to 5 and command interval from 30 to 5 minutes. Teleport send amounts are 100, 250, 500, 1,000, 2,500 with decreasing energy per unit. Drill receive energy is 100 × N.

Processor upgrades into two independent tracks sharing one cost ladder. Main ore is rare for both branches; secondary ore is red for both. Auto branch covers 1→5 with the old +3% processing chance baseline; smelt branch covers 1→4 with a 10 ore at level N → 1 ore at level N+1 conversion. Old saves migrate a single `processor` level into auto branch with smelt starting at level 1.

```mermaid
flowchart LR
  Storage["Storage<br/>black main"] --> BuildStep["One shared cost ladder"]
  Reactor["Reactor<br/>blue main"] --> BuildStep
  Comm["Comm station<br/>green main"] --> BuildStep
  Teleport["Teleport<br/>red main"] --> BuildStep
  Processor["Processor<br/>rare main"] --> BuildStep
  AutoBranch["Auto branch 1→5"] --> BuildStep
  SmeltBranch["Smelt branch 1→4"] --> BuildStep
  BuildStep --> Output["Level-dependent main and optional secondary ore"]
```

**Diagram sources**
- [2026-12-16-novus9-month-pacing-design.md:100-140](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L100-L140)
- [config.ts:55-95](../../../../shared/src/config.ts#L55-L95)

**Section sources**
- [2026-12-14-novus9-idle-design.md:140-220](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L140-L220)
- [2026-12-16-novus9-month-pacing-design.md:100-160](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L100-L160)
- [config.ts:55-120](../../../../shared/src/config.ts#L55-L120)

### Faction archetypes and contribution system

Three factions are chosen during registration and are immutable. The archetype-color-base triplet is crystal-red-forgery, vortex-blue-dispatch, shadow-green-observatory. Contribution uses floor rounding with a minimum of 1 point per transmission. Faction pot weight counts deposited units regardless of ore level. Chip-war windows and season thresholds are server-side configuration rather than hard-coded gameplay exclusions.

| Faction | Archetype | Color | Home base |
|---|---|---|---|
| Crystal | machine | red | Crystal forge |
| Vortex | trade | blue | Vortex dispatch |
| Shadow | mystical | green | Shadow observatory |

Weapons are faction gear purchased with personal contribution, three tiers per faction. The costs are 100, 300, and 800 contribution points. Each weapon provides some combination of tap power, rare chance, and autotap rate. Weapons accompany contribution into the second game.

| Faction | 100 points | 300 points | 800 points |
|---|---|---|---|
| Crystal | Plasma cutter: +1 tap power | Thermal carbine: +5% rare | Fire railgun: +2 autotap/s |
| Vortex | Storm blade: +1 tap power | Impulse rifle: +5% rare | Thunder railgun: +2 autotap/s |
| Shadow | Void blade: +1 tap power | Needle launcher: +5% rare | Twilight emitter: +2 autotap/s |

**Section sources**
- [2026-12-14-novus9-idle-design.md:160-215](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L160-L215)
- [2026-12-14-novus9-idle-design.md:215-275](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L215-L275)
- [config.ts:120-165](../../../../shared/src/config.ts#L120-L165)

### Chip-war deposit window

Chip war occurs once per day at 20:00 Moscow time, exposed as UTC 17:00 via `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC`. Only the 3-hour `DEPOSIT_WINDOW_MS` deposit window before chip war accepts teleport deposits. Outside the window, ore accumulates in storage.

At chip war, each faction's pot increments its season score and resets. The spec defines two protection points: the season must reach 500 qualified players across all three factions (`SEASON_DRILL5_TARGET`), but it automatically closes after 60 days since the first chip war regardless of final standings (`SEASON_MAX_DAYS`). Place multiplier applies when the second game receives resources: 1st ×1.5, 2nd ×1.2, 3rd ×1.0.

```mermaid
sequenceDiagram
    participant Player as "Player"
    participant Client as "Client"
    participant Server as "Server"
    participant Season as "Season state"
    Player->>Client: Tap deposit button
    Client->>Server: POST transfer ore
    Server->>Server: Check deposit window
    alt Inside window
        Server->>Server: Accept amount
        Server->>Season: Add to faction pot
        Server-->>Client: Updated contribution and deposited state
    else Outside window
        Server-->>Client: Reject deposit
    end
    Note over Server: On chip-war tick, move pot into season score and clear pot
```

**Diagram sources**
- [2026-12-14-novus9-idle-design.md:215-245](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L215-L245)
- [config.ts:165-200](../../../../shared/src/config.ts#L165-L200)

**Section sources**
- [2026-12-14-novus9-idle-design.md:215-275](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L215-L275)
- [config.ts:165-200](../../../../shared/src/config.ts#L165-L200)

### Desant token bridge contract

The desant bridge does not transfer assets directly. It transfers a signed string containing faction standing, resource multiplier, season score, personal contribution, purchased weapons, drill level, installed enhancers, season number tied to the first chip war, and whether the season ended. Before the first chip war, `GET /api/desant` returns HTTP 409 with a season-not-started response. The second game validates the signature and reconstructs startup state.

The spec keeps the second game out of scope; Novus-9 only builds the token and the transition screen. Its risks include the case where the link leads to an awaiting screen instead of a deployed second game.

**Section sources**
- [2026-12-14-novus9-idle-design.md:245-280](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L245-L280)
- [2026-12-14-novus9-idle-design.md:280-300](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L280-L300)

### Three-layer pacing model

The pacing spec defines a layered control surface instead of calendar quests:

1. Session budget — reactor hourly generation × session fraction ≈ 5 hours of output equals 10–15 minutes of tapping. Capacity accumulates about one full day's output, which equals roughly five sessions.
2. Timers and quotas — construction, drill installation, drill quotas, radar scan, and processor cycles.
3. Daily mechanics and limits — reset boundary, contracts, streak, and soft tap limit.

Drill targets move from drill 1 on day 1 through drill 5 on days 16–33, then month 2 becomes the season. If a simulation fails to meet these ranges, the spec requires changing configuration values instead of altering mechanics.

| Stage | Timeframe | Target quota | Drill timer |
|---|---|---|---|
| Drill 1 | Day 1 | 450 | 15 minutes |
| Drill 2 | Days 2–4 | ~1,000–1,500 | 2 hours |
| Drill 3 | Days 5–7 | ~3,000–4,000 | 8 hours |
| Drill 4 | Days 8–15 | ~8,000–12,000 | 24 hours |
| Drill 5 | Days 16–33 | ~20,000–30,000 | 48 hours |

Start inventory is 300 energy and veins offering initial taps.

**Section sources**
- [2026-12-16-novus9-month-pacing-design.md:1-30](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L1-L30)
- [2026-12-16-novus9-month-pacing-design.md:30-110](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L30-L110)

### Daily reset boundary and soft tap limit

Daily reset boundary is UTC 00:00. The day key is `floor(now / 86_400_000)` via `DAY_MS`. Reset is lazy and runs on the first `settle` request of a new day. Taps, contracts, and contract progress are reset, while day streak and last completed day are preserved unless the previous day was incomplete.

Soft tap limit uses sessions derived from current reactor capacity:

`tapsPerSession = (reactorCapacity / 5) × 1.3`

Full yield applies below `2 × tapsPerSession`. Between `2×` and `3×`, rare ore and vein shape chances are halved. Above `3×`, those chances drop to 25%. Base ore and hard stop are unaffected. The third visit remains possible with diminishing returns.

The session-bounded multiplier appears in `dailyYield` as three steps: factor 1, factor 0.5, and factor 0.25. Contracts depend on this multiplier indirectly because mine/process/deposit targets drive daily engagement, while streak bonuses reward completing all three contracts in a day.

| Session boundary | Multiplier | Effect |
|---|---:|---|
| Below 2× taps per session | 1.0 | Full rare and vein-shape chances |
| 2× – 3× | 0.5 | Halved rare, big, colored vein chances |
| Above 3× | 0.25 | Quartered rare, big, colored vein chances |

Contract targets and rewards are driven by `DAILY_CONTRACT_TARGETS` and `DAILY_REWARDS`, with all-energy completion giving 300 energy and incrementing streak. Every seventh streak day adds 30 rare ore and 30 contribution.

**Section sources**
- [2026-12-16-novus9-month-pacing-design.md:160-220](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L160-L220)
- [config.ts:200-244](../../../../shared/src/config.ts#L200-L244)
- [daily.ts:1-65](../../../../shared/src/sim/daily.ts#L1-L65)

### Processor split into auto and smelt branches

Processor upgrades into two independent tracks sharing one cost ladder. Main ore is rare for both branches; secondary ore is red for both.

| Branch | Level range | Responsibility |
|---|---:|---|
| Auto | 1–5 | Chance bonus, periodic enhancer attempts, manual 10-unit attempt |
| Smelt | 1–4 | Level-up conversion: 10 ore at level N → 1 ore at level N+1 |

Auto branch preserves the old processing chance baseline and adds the station's bonus. Smelt branch uses its level as the opening key and never touches quota counters or processed counters. Auto intervals by level are 60 / 45 / 30 / 15 / 5 minutes. Offline catch-up is capped at about 24 hours.

**Section sources**
- [2026-12-16-novus9-month-pacing-design.md:130-200](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L130-L200)
- [config.ts:55-95](../../../../shared/src/config.ts#L55-L95)

### Deterministic asteroid body and vein nodes

The generator lives in `shared/src/asteroid.ts` and is pure TypeScript with no DOM, Phaser, or filesystem dependency. Everything is seeded from `mulberry32` through `shared/src/rng.ts`, using the same PRNG source as the rest of the simulation.

| Decision | Choice | Rationale |
|---|---|---|
| What to generate | Body outline, relief, craters, vein nodes | Customer-selected |
| Where generator lives | `shared/src/asteroid.ts` | Client draws the same shape the server knows |
| Veins | Become asteroid nodes generated from seed | Customer-selected |
| Seed | Derived from player `id` via FNV-1a, not stored | No schema migration needed |
| Visual style | 2.5D top-face ellipse, side wall, craters, relief | Customer-selected |
| Vein economy | No change: `MAX_VEINS = 3`, same taps and chances | Generator must not break balance |

The public contract exposes `AsteroidNode`, `AsteroidCrater`, and `AsteroidShape`, plus `asteroidSeed(playerId)`, `asteroidShape(seed)`, `asteroidNodeCount(seed)`, and `asteroidStartingNodes(seed)`.

Deterministic RNG ordering is fixed as part of the contract: outline → craters → node count → nodes → relief phases. Reordering steps changes the resulting shape, so the order cannot change without re-seeding old players.

| Phase | Detail |
|---|---|
| Outline | 22 vertices, angular step `2π/22` with ±0.07 rad jitter, vertex radius `0.86 + rnd × 0.15` |
| Craters | 3–5, center within 0.16–0.64 radius from center, crater radius 0.11–0.23 |
| Nodes | 9–13; first two in generation order are starting nodes; candidate uniform in disk radius 0.74; rejected inside craters (`r × 1.4`) or closer than 0.20 to another node; minimum 9 |
| Relief | `heightAt(x, y)` sums three smooth harmonics with phases from the seed; identical on client and server |

Configuration constants replace the removed `VEIN_SPOTS` and `STARTING_VEIN_SPOTS`. Remaining vein-related constants like `VEIN_TAPS_MIN/MAX`, `BIG_VEIN_*`, `COLORED_VEIN_CHANCE`, and `MAX_VEINS` stay unchanged.

| Constant | Value | Meaning |
|---|---|---|
| `ASTEROID_NODES_MIN` | 9 | Minimum vein-node slots |
| `ASTEROID_NODES_MAX` | 13 | Maximum vein-node slots |
| `ASTEROID_CRATERS_MIN` | 3 | Minimum craters |
| `ASTEROID_CRATERS_MAX` | 5 | Maximum craters |
| `ASTEROID_NODE_MIN_DISTANCE` | 0.2 | Minimum distance between nodes in radius fractions |
| `ASTEROID_NODE_RADIUS` | 0.74 | Maximum distance of a node from center |
| `ASTEROID_CRATER_CLEARANCE` | 1.4 | Node distance multiplier from crater radius |
| `STARTING_VEIN_COUNT` | 2 | Starting vein slots |

The `Vein.spot` field keeps its wire and database column name but changes semantics from an index in a fixed array to an index into `0..nodeCount-1`. `freeVeinSpots(state)` therefore enumerates valid indices instead of filtering `VEIN_SPOTS`. `createMegaVein` no longer receives `spotCount`; the allowed set always comes from `freeVeinSpots`. `rollMegaVein(state, ...)` reads `nodeCount` from the player-derived seed.

```mermaid
flowchart TD
  Id["player id"] --> Hash["FNV-1a uint32 hash"]
  Hash --> Seed["asteroidSeed(id)"]
  Seed --> Outline["Outline phase"]
  Outline --> Craters["Craters phase"]
  Craters --> Count["Node count phase"]
  Count --> Slots["Node positions phase"]
  Slots --> Relief["Relief harmonics phase"]
  Seed --> CountCheck["asteroidNodeCount"]
  Seed --> StartCheck["asteroidStartingNodes"]
  Seed --> Shape["asteroidShape"]
```

**Diagram sources**
- [2026-12-22-asteroid-generator-design.md:30-120](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L30-L120)

**Section sources**
- [2026-12-22-asteroid-generator-design.md:1-130](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L1-L130)
- [2026-12-22-asteroid-generator-design.md:130-210](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L130-L210)
- [config.ts:200-244](../../../../shared/src/config.ts#L200-L244)

### Client canvas projection

Projection is client-only because the server never needs screen coordinates. Normalized top-face coordinates `(nx, ny)` map to screen space, with squash applied to Y and relief subtracted from Y.

```
normalized top-face point (nx, ny) → screen:
  x = cx + nx * R
  y = cy + ny * R * SQUASH - heightAt(nx, ny) * R * RELIEF
```

| Constant | Value | Meaning |
|---|---:|---|
| `SQUASH` | 0.55 | Top face flattened into an ellipse |
| `RELIEF` | 0.10 | Relief amplitude |
| `DEPTH` | 0.20 | Side-wall height, all in radius fractions |

Layers drawn bottom-up: scene background radial gradient, body shadow shifted down by `DEPTH`, side wall filled with `asteroid-shade`, top face filled with a linear gradient from `#2C4058` to `#1B2839`, craters with radial gradient and highlighted arc, and an outer rim combining cold contour line with brighter upper-left arc.

**Section sources**
- [2026-12-22-asteroid-generator-design.md:210-342](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L210-L342)

## Architecture Overview

The specifications connect to implementation through `shared/src/config.ts`. Configuration constants define ore levels, base chances, drill bonus, enhancement properties, structure definitions, costs, build times, reactor output and capacity, comm timing, teleport limits, mining and vein limits, and asteroid generator settings. Simulation functions read those constants instead of repeating rules.

```mermaid
graph TB
  Spec["Design specs"] --> Config["shared/src/config.ts"]
  Config --> Constants["Balance constants"]
  Constants --> Mining["sim/mining.ts"]
  Constants --> Base["sim/base.ts"]
  Constants --> Enhancers["sim/enhancers.ts"]
  Constants --> Daily["sim/daily.ts"]
  Constants --> Types["shared/src/types.ts"]
  Constants --> Asteroid["shared/src/asteroid.ts"]
  Asteroid --> Veins["sim/veins.ts"]
  Veins --> Mining
  Base --> Veins
  Client["Client canvas and HUD"] --> Config
  Server["Server validation and settlement"] --> Config
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [index.ts:1-15](../../../../shared/src/index.ts#L1-L15)

**Section sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [index.ts:1-15](../../../../shared/src/index.ts#L1-L15)

## Detailed Component Analysis

### How spec numbers flow into config and sim modules

| Rule | Owning spec | Owning constant | Dependent sim function | Test or UI touched |
|---|---|---|---|---|
| Five ore levels plus rare | Idle design | `ORE_LEVELS`, `ALL_COLORS`, `BASE_COLORS` | `rollOreLevel`, `levelChance`, `rollTap`, `quotaFor` | `shared/test/mining.test.ts`, `shared/test/config.test.ts` |
| Lifetime quota by level | Idle + Pacing | `QUOTA_BY_LEVEL` | `quotaFor`, `mining` | `shared/test/mining.test.ts` |
| Per-tap cascade | Idle design | `LEVEL_BASE_CHANCE`, `DRILL_LEVEL_BONUS`, `RARE_BASE_CHANCE` | `rollTap`, `levelChance` | `shared/test/mining.test.ts` |
| Enhancer effects | Idle design | `ENHANCER_BY_COLOR`, `ENHANCER_POWER_PER_LEVEL`, `ENHANCER_RARE_PER_LEVEL`, `ENHANCER_AUTOTAP_PER_LEVEL`, `ENHANCER_RESONANCE_PER_LEVEL`, `MAX_ENHANCER_LEVEL` | `enhancers`, `applyTapCredited` | `shared/test/enhancers.test.ts` |
| Building costs and build times | Pacing | `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_SECONDARY_COLOR`, `STRUCTURE_BUILD_MS`, `MAX_BUILD_LEVEL` | `base` | `shared/test/base.test.ts`, `shared/test/config.test.ts` |
| Drill installation times | Pacing | `DRILL_BUILD_MS` | `base` | `shared/test/base.test.ts` |
| Reactor generation and capacity | Pacing | `REACTOR_GEN_PER_HOUR`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE`, `STARTING_ENERGY` | `base`, `daily` | `shared/test/base.test.ts` |
| Soft daily tap limit | Pacing | `SESSION_TAPS_PER_ENERGY`, `DAILY_FULL_SESSIONS`, `DAILY_HALF_SESSIONS`, `DAY_MS` | `daily`, `base` | `shared/test/daily.test.ts` |
| Contracts | Pacing | `DAILY_CONTRACT_TARGETS`, `DAILY_REWARDS`, `DAILY_ALL_ENERGY`, `DAILY_STREAK_DAYS`, `DAILY_STREAK_RARE`, `DAILY_STREAK_CONTRIBUTION` | `daily` | `shared/test/daily.test.ts` |
| Auto-process intervals | Pacing | `AUTO_PROCESS_INTERVAL_MIN`, `AUTO_PROCESS_CATCHUP_MS`, `PROCESS_STATION_CHANCE_PER_LEVEL`, `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL` | `enhancers`, `processor` | `shared/test/processor.test.ts` |
| Smelt conversion | Pacing | `SMELT_RATE` | `processor` | `shared/test/processor.test.ts` |
| Faction data | Idle design | `FACTIONS`, `FACTION_NAMES`, `CONTRIBUTION_RATE`, `MIN_CONTRIBUTION_PER_SEND` | server faction endpoints | `shared/test/factions.*` if present |
| Weapons | Idle design | `WEAPONS` | server buy endpoint | `apps/server/test/commands.test.ts` or client tests |
| Chip war and season | Idle design | `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `DEPOSIT_WINDOW_MS`, `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `PLACE_MULTIPLIER` | server season/chip-war handlers | `apps/server/test/season.test.ts` |
| Radar and veins | Idle design | `MAX_VEINS`, `VEIN_TAPS_MIN`, `VEIN_TAPS_MAX`, `STARTING_VEIN_TAPS`, `BIG_VEIN_CHANCE`, `BIG_VEIN_TAPS_*`, `COLORED_VEIN_CHANCE`, `RADAR_*` | `veins`, `megavein` | `apps/server/test/mine.test.ts` |
| Asteroid body | Asteroid generator | `ASTEROID_NODES_MIN/MAX`, `ASTEROID_CRATERS_MIN/MAX`, `ASTEROID_NODE_MIN_DISTANCE`, `ASTEROID_NODE_RADIUS`, `ASTEROID_CRATER_CLEARANCE`, `STARTING_VEIN_COUNT` | `asteroid.ts`, `veins`, `megavein`, `state`, `app.ts mine` | `apps/server/test/mine.test.ts` |

Two specific cross-file responsibilities deserve emphasis. First, the asteroid validation route reads `playerId` before loading the player record so it can compute `asteroidNodeCount(asteroidSeed(playerId))` without an extra database round trip. Second, `createPlayerState` derives the seed from the same player `id` on both server and client, guaranteeing identical starting veins for a given account.

**Section sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [2026-12-22-asteroid-generator-design.md:130-210](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L130-L210)
- [apps/server/test/mine.test.ts:1-10](../../../../apps/server/test/mine.test.ts#L1-L10)
- [apps/server/test/mine.test.ts:290-320](../../../../apps/server/test/mine.test.ts#L290-L320)

### Trace examples linking rules to owning files

The most concrete traceable chain is the asteroid replacement path.

1. The spec states that `VEIN_SPOTS` and `STARTING_VEIN_SPOTS` must be removed from the shared config.
2. `shared/src/config.ts` now declares `ASTEROID_NODES_MIN`, `ASTEROID_NODES_MAX`, `ASTEROID_CRATERS_MIN`, `ASTEROID_CRATERS_MAX`, `ASTEROID_NODE_MIN_DISTANCE`, `ASTEROID_NODE_RADIUS`, `ASTEROID_CRATER_CLEARANCE`, and `STARTING_VEIN_COUNT`.
3. `shared/src/asteroid.ts` implements `asteroidSeed`, `asteroidShape`, `asteroidNodeCount`, and `asteroidStartingNodes` against `mulberry32`.
4. `shared/src/sim/veins.ts` switches `freeVeinSpots` to enumerate `0..nodeCount-1` and `startingVeins` uses `asteroidStartingNodes(seed)`.
5. `shared/src/sim/megavein.ts` stops passing `spotCount`; `allowedSpots` come exclusively from `freeVeinSpots`.
6. `shared/src/sim/state.ts` seeds `veins` with `startingVeins(asteroidSeed(id))`.
7. `apps/server/src/app.ts` `/api/mine` validates spots against `asteroidNodeCount(asteroidSeed(playerId))` before state load.
8. Client store still sends `{ spot, count }` pairs and HUD renders `N/MAX_VEINS` unchanged.
9. `apps/server/test/mine.test.ts` imports `asteroidSeed` and `asteroidStartingNodes` and asserts the starting vein indices.

A second chain connects pacing to the daily module. The spec requires UTC 00:00 boundary, lazy settle-triggered rollover, contract reset, and streak preservation. `shared/src/sim/daily.ts` provides rollover, `dailyYield` tier calculation, contract generation, claim handling, and streak math. `shared/src/config.ts` carries `DAY_MS`, `DAILY_FULL_SESSIONS`, `DAILY_HALF_SESSIONS`, `SESSION_TAPS_PER_ENERGY`, and all contract targets/rewards. Tests are called out for `timers.test.ts`, `daily.test.ts`, `processor.test.ts`, and updates to `config.test.ts`, `base.test.ts`, `enhancers.test.ts`, `mining.test.ts`, and `veins.test.ts`.

A third chain connects processor branching to the base simulation. Auto branch chance becomes `12% + 2% × oreLevel + 3% × auto`, smelt branch uses its level as the step key without touching quota or processed counters, and offline catchup is bounded at 24 hours.

**Section sources**
- [2026-12-22-asteroid-generator-design.md:130-210](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L130-L210)
- [2026-12-16-novus9-month-pacing-design.md:200-356](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L200-L356)
- [daily.ts:1-65](../../../../shared/src/sim/daily.ts#L1-L65)
- [config.ts:200-244](../../../../shared/src/config.ts#L200-L244)

### Pitfalls when editing constants

Several documented pitfalls apply to all three specs.

| Pitfall | Symptom | Fix |
|---|---|---|
| Changing a constant without updating tests | Balance regression goes undetected | Update the test listed in the owning spec's section |
| Editing `QUOTA_BY_LEVEL` without regenerating pacing simulation | Drill targets shift without notice | Re-run the simulated daily curve before merging |
| Reordering `asteroid.ts` RNG calls | Existing players get different shapes | Treat the call order as part of the contract and preserve it |
| Renaming `Vein.spot` | Database column and protocol mismatch | Keep the wire name; only change its semantic meaning |
| Deleting `VEIN_SPOTS` without migrating callers | Mine validation crashes | Replace every index access with `asteroidNodeCount`/`freeVeinSpots` |
| Setting `ASTEROID_NODES_MIN < 9` | Existing vein indices become invalid | Keep 9 so legacy indices remain legal |
| Lowering `SEASON_DRILL5_TARGET` past playable audiences | Season closes too fast | Use `SEASON_MAX_DAYS` as the guaranteed close |
| Removing the desant 409 guard | Second game loads uninitialized state | Return season-not-started before the first chip war |
| Treating capacity as spendable energy | Early-game starvation after reactor upgrades | Remember capacity bounds accumulation, not spending |
| Assuming hard stop at 3× tap limit | Third visit blocked | Only rare/colored/big vein chances degrade |

The pacing spec explicitly permits tuning constants but not mechanics. The asteriod generator spec states that vein economy must remain unchanged so generation cannot disturb balance. Both constraints narrow what a responsible edit may touch.

**Section sources**
- [2026-12-16-novus9-month-pacing-design.md:30-35](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L30-L35)
- [2026-12-22-asteroid-generator-design.md:30-40](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L30-L40)
- [2026-12-14-novus9-idle-design.md:245-280](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L245-L280)

## Dependency Analysis

The following diagram shows how each spec drives particular pieces of shared configuration and simulation, and where those pieces are consumed.

```mermaid
graph TB
  subgraph IntentLayer
    S1["2026-12-14-novus9-idle-design.md"]
    S2["2026-12-16-novus9-month-pacing-design.md"]
    S3["2026-12-22-asteroid-generator-design.md"]
  end

  subgraph SharedConstants
    C1["QUOTA_BY_LEVEL<br/>LEVEL_BASE_CHANCE"]
    C2["ENHANCER_*"]
    C3["STRUCTURE_*<br/>PROCESSOR_BRANCHES"]
    C4["REACTOR_*<br/>COMM_*<br/>TELEPORT_*"]
    C5["DAILY_*<br/>DAY_MS"]
    C6["ASTEROID_*<br/>MAX_VEINS"]
  end

  subgraph Simulation
    SM["sim/mining.ts"]
    SE["sim/enhancers.ts"]
    SB["sim/base.ts"]
    SD["sim/daily.ts"]
    SV["sim/veins.ts"]
    SA["asteroid.ts"]
  end

  subgraph Runtime
    CLI["apps/client"]
    SRV["apps/server"]
  end

  S1 --> C1
  S1 --> C2
  S1 --> C3
  S1 --> C4
  S1 --> C6
  S2 --> C3
  S2 --> C4
  S2 --> C5
  S3 --> C6

  C1 --> SM
  C2 --> SE
  C3 --> SB
  C4 --> SB
  C5 --> SD
  C6 --> SA
  SA --> SV
  SV --> SM
  SB --> SV

  SM --> CLI
  SM --> SRV
  SE --> CLI
  SD --> SRV
  SV --> SRV
```

The most sensitive boundary is the RNG call sequence. Any rearrangement of outline, crater, node-count, node-position, and relief phases changes every future shape, so the spec treats that sequence as part of the external contract rather than internal implementation detail.

## Performance Considerations

Specs deliberately cap per-operation work so mobile WebView clients remain usable. The idle design sets `TAP_RATE_LIMIT = 20`, `MAX_TAP_BATCH = 40`, and `OFFLINE_TAP_BACKLOG = 300` to prevent large reconnect batches from hammering the server. Client backlog is dropped above 300 taps; the server rejects beyond 20 taps per second.

The pacing design makes reactor-capacity budgets scale the per-session allowance so early levels produce short sessions while late levels accumulate larger reserves, but it does not add per-tap complexity to `mine`. Soft tap decay reduces rare and vein-shape probabilities rather than introducing new checks.

The generator spec keeps rendering in a client offscreen texture and drawing layers in a fixed order. Because `heightAt` is pure and identical on client and server, no network call is needed for alignment, and the expensive harmonic summation is performed once per frame cache rather than per vein query.

## Troubleshooting Guide

### Tap returns no ore on a known free spot

Verify the player's node count rather than assuming `VEIN_SPOTS.length`. Under the new contract, valid indices are `0..asteroidNodeCount(seed)-1`, and `asteroidStartingNodes(seed)` marks the first two as occupied. If an old save still references an out-of-range spot, the server validate check against `asteroidNodeCount(asteroidSeed(playerId))` rejects it.

### Hardcap reached immediately after reactor upgrade

Recheck `tapsPerSession` after the upgrade. Because the threshold is derived from current reactor capacity, the boundary moves upward and previously excessive tapping may drop back into the full-yield tier. This is expected behavior, not a bug.

### Chips-war deposit suddenly unavailable

Confirm the current local time against `CHIPWAR_HOUR_UTC` and the 3-hour `DEPOSIT_WINDOW_MS` offset, not the displayed clock alone. The spec stores hour and minute in the server timezone concept, so client display translation must not affect server validation.

### Desant link goes to waiting screen

Before the first chip war, `GET /api/desant` returns HTTP 409 because the season has not started. This is intentional; the waiting screen with the next chip-war countdown is the documented fallback when the second game is not yet deployed.

### Contract bonus not applying after claiming three contracts

Claims are claimed individually. Only after all three contracts have been claimed does the daily bonus (+300 energy, streak increment) fire, and the seventh-streak rare and contribution bonuses only pay out at a multiple of seven. Unclaimed contracts expire with the day rollover.

### Player receives a different asteroid from others

This is correct. The shape derives from `asteroidSeed(playerId)`, which hashes each player's id independently. Two accounts will never collide unless they share an identifier, which the authentication layer rejects.

### Old save loses progress on processor upgrade

Migration converts a single `structures.processor` level into `processor_auto = L` and initializes `processor_smelt = 1`. Energy above the new reactor capacity is preserved because capacity limits accumulation, not spending. Drill installation timers and `drill_ready_at` fields are added lazily through default values.

## Conclusion

The three docs/superpowers/specs files together describe everything that is not yet implementation order. The idle design establishes game identity, ore economics, drill cascade, enhancing, building costs, faction economy, chip-war seasonization, and the desant handoff. The pacing design overlays a three-layer schedule—session budget, timers and quotas, daily mechanics—so that the full run stretches toward one month under a 2–3 session daily cadence. The asteroid generator design detaches geometry from art assets and locks vein placement to a deterministic seed, preserving the existing vein economy while making the visual world unique per player.

The shared constants file is the only balance authority across client, server, and tests. Its categories map cleanly onto the specs: ore and drill constants from the idle spec; structure, reactor, comm, teleport, and weapon constants from the idle and pacing specs; daily and contract constants from the pacing spec; radar, vein, and asteroid constants from both the idle and generator specs. Every dependent module reads those constants rather than duplicating rules, which is what makes the specified “tune numbers, not mechanics” constraint actually enforceable.

When working with these specs, treat date-prefixed filenames as immutable records, keep RNG call sequences stable, preserve `Vein.spot` wire compatibility, update the corresponding unit and server test listed in the owning spec, and never assume a higher-level mechanic changed just because a constant or rendering artifact did.

**Section sources**
- [2026-12-14-novus9-idle-design.md:1-369](../../../../docs/superpowers/specs/2026-12-14-novus9-idle-design.md#L1-L369)
- [2026-12-16-novus9-month-pacing-design.md:1-356](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L1-L356)
- [2026-12-22-asteroid-generator-design.md:1-342](../../../../docs/superpowers/specs/2026-12-22-asteroid-generator-design.md#L1-L342)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [index.ts:1-15](../../../../shared/src/index.ts#L1-L15)