---
title: "GDD: Core Loop, MDA and Economy"
source: qoder-repowiki
slug: "gdd-core-loop-economy"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gdd-and-player-archetypes"
---
# GDD: Core Loop, MDA and Economy

<cite>
**Referenced Files in This Document**
- [config.ts](../../../../shared/src/config.ts)
- [mining.ts](../../../../shared/src/sim/mining.ts)
- [veins.ts](../../../../shared/src/sim/veins.ts)
- [daily.ts](../../../../shared/src/sim/daily.ts)
- [processor.ts](../../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../../shared/src/sim/enhancers.ts)
- [state.ts](../../../../shared/src/sim/state.ts)
- [timers.ts](../../../../shared/src/sim/timers.ts)
- [season.ts](../../../../apps/server/src/season.ts)
- [chipwar.ts](../../../../apps/server/src/chipwar.ts)
- [factions.ts](../../../../apps/server/src/factions.ts)
- [screens.ts](../../../../apps/client/src/ui/screens.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [01-core-loop-and-economy.md](../../../../docs/gdd/01-core-loop-and-economy.md)
- [2026-12-16-novus9-month-pacing-design.md](../../../../docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [2026-12-19-novus9-balance-curve-edits.md](../../../../docs/superpowers/plans/2026-12-19-novus9-balance-curve-edits.md)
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

This chapter documents the Novus-9 Game Design Document (GDD) core loop, economy and curves. It describes the atomic unit of play — one tap on a vein producing ore that advances quota progress — the session cycle of 10–15 minutes built from `REACTOR_SESSION_SHARE = 5`, the day→month meta-cycle with quota → drill and base upgrades across six goals, daily contracts, and social systems including teleportation to the faction pot, commands at 20 energy with 12-hour TTL, weapons bought at 100/300/800 contribution, chip-war at 17:00 UTC with a 3-hour deposit window, and the season cap of 60 days or 500 drill-5 players per faction.

All balance numbers in this document are read from `shared/src/config.ts`; the GDD is **read-only relative to code** — changing a constant such as `QUOTA_BY_LEVEL` or `DRILL_BUILD_MS` is the single source of truth, and every formula in simulation modules references it directly. The document tracks observed playtesting feedback and the specs under `docs/superpowers/specs` (idle design, month pacing, balance curve edits) so that maintainers can keep this doc aligned with real behaviour.

A practical walkthrough at the end shows how to calculate expected taps per session at radar level 2 for reactor levels 1..5, how the dailyYield soft cap scales the negative loop, and where each mechanic renders in `apps/client/src/ui`.

## Project Structure

The core loop lives entirely in the shared simulator (`shared/src/sim/*`) plus constants (`shared/src/config.ts`). The server owns seasonal and competitive state; the client owns presentation.

```mermaid
graph TB
    subgraph "Shared library"
        CFG["shared/src/config.ts<br/>constants only"]
        MINING["sim/mining.ts<br/>tap, quota, drill"]
        VEINS["sim/veins.ts<br/>radar, veins, mega-vein"]
        DAILY["sim/daily.ts<br/>contracts, streaks, yield"]
        PROCESS["sim/processor.ts<br/>auto-process, smelt"]
        ENH["sim/enhancers.ts<br/>merge, equip"]
    end

    subgraph "Server"
        SEASON["apps/server/src/season.ts<br/>chip-war, final, ranking"]
        CHIP["apps/server/src/chipwar.ts<br/>nextChipWarAt, deposit window"]
        FAC["apps/server/src/factions.ts<br/>pot, scores"]
    end

    subgraph "Client UI"
        SCREENS["apps/client/src/ui/screens.ts<br/>all screens"]
        BASE["apps/client/src/ui/baseScene.ts<br/>building scene"]
        HUD["apps/client/src/ui/hud.ts<br/>energy, quota bars"]
    end

    CFG --> MINING
    CFG --> VEINS
    CFG --> DAILY
    CFG --> PROCESS
    ENH --> MINING
    PROCESS --> ENH
    VEINS --> DAILY
    MINING --> DAILY

    SEASON --> FAC
    CHIP --> SEASON
    FAC --> SCREENS
    CONFIG_CONSTANTS["REACTOR_GEN_PER_HOUR /<br/>STORAGE_CAPACITY /<br/>STRUCTURE_UPGRADE_COSTS"] --> SCREENS
    QUOTA_DATA["QUOTA_BY_LEVEL /<br/>LEVEL_BASE_CHANCE"] --> MINING
    SESSION_DATA["REACTOR_SESSION_SHARE/<br/>DAILY_FULL_SESSIONS"] --> DAILY
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-178](../../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-161](../../../../shared/src/sim/veins.ts#L1-L161)
- [daily.ts:1-101](../../../../shared/src/sim/daily.ts#L1-L101)
- [processor.ts:1-81](../../../../shared/src/sim/processor.ts#L1-L81)
- [season.ts:1-99](../../../../apps/server/src/season.ts#L1-L99)
- [chipwar.ts:1-14](../../../../apps/server/src/chipwar.ts#L1-L14)
- [screens.ts:1-200](../../../../apps/client/src/ui/screens.ts#L1-L200)

**Section sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-178](../../../../shared/src/sim/mining.ts#L1-L178)
- [01-core-loop-and-economy.md:1-447](../../../../docs/gdd/01-core-loop-and-economy.md#L1-L447)

## Core Components

### Atomic unit: tap → ore → quota

One tap yields `tapPower` ore of a random base color, with the level determined by cascading probability from the highest open level down to 1. A separate rare-roll adds a small amount of rare ore. Quota progress is recorded in the lifetime counter `mined`, which never decreases when ore is spent.

Key responsibilities:

| Module | Responsibility | Key constant / function |
|---|---|---|
| `shared/src/config.ts` | All balance constants | `BASE_TAP_POWER`, `RARE_BASE_CHANCE`, `LEVEL_BASE_CHANCE`, `QUOTA_BY_LEVEL`, `MAX_DRILL_LEVEL` |
| `shared/src/sim/mining.ts` | Tap cascade, roll, quota progress, pending drill sync | `tapPower`, `rollOreLevel`, `quotaProgress`, `isQuotaComplete`, `syncPendingDrill` |
| `shared/src/sim/veins.ts` | Vein lifecycle, radar scanning, mega-vein spawn | `scanVein`, `consumeAnyVein`, `veinTapsLeft` |
| `shared/src/sim/daily.ts` | Daily yield scaling, contract targets, streaks | `sessionTaps`, `dailyYield`, `generateContracts` |

**Section sources**
- [mining.ts:43-72](../../../../shared/src/sim/mining.ts#L43-L72)
- [mining.ts:155-178](../../../../shared/src/sim/mining.ts#L155-L178)
- [config.ts:1-40](../../../../shared/src/config.ts#L1-L40)

### Session cycle of 10–15 minutes built from REACTOR_SESSION_SHARE

A session is defined as five hours of reactor production: `REACTOR_SESSION_SHARE = 5` multiplied by the reactor's hourly output. At radar level 2, `SESSION_TAPS_PER_ENERGY = 1.3` translates one scan into roughly thirteen taps. Two full sessions mark the boundary of the full daily limit; the third session pays half; anything beyond pays a quarter. Base ore is never cut, so there is no hard stop.

Energy generation and capacity come from `REACTOR_GEN_PER_HOUR[1..5]` and `REACTOR_CAPACITY[1..5]`. Energy is not a scarce currency — it is a session-entry threshold, while the soft daily tap limit governs actual pace.

**Section sources**
- [config.ts:100-106](../../../../shared/src/config.ts#L100-L106)
- [config.ts:217-222](../../../../shared/src/config.ts#L217-L222)
- [daily.ts:37-52](../../../../shared/src/sim/daily.ts#L37-L52)

### Day→month meta-cycle: quota → drill, base upgrades, daily contracts, social systems

| Cycle | Mechanic | Where defined |
|---|---|---|
| Quota → drill | When all five colors reach their quota, `drill` becomes a pending upgrade costing `100 × N` energy and building over `DRILL_BUILD_MS` | `mining.ts:155-178`, `config.ts:98-99` |
| Base upgrades | Six goals (storage, reactor, comm, teleport, auto processor, smelt) on one cost ladder `100/200/400/600` main + `0/50/100/200` secondary | `config.ts:84-97` |
| Daily contracts | Three contracts (mine, process, deposit) plus a bonus if all three are claimed; 7-day streak rewards rare ore and contribution | `daily.ts:66-101` |
| Social systems | Teleport ore to faction pot at 10% contribution, commands at 20 energy with 12 h TTL, weapons at 100/300/800 contribution | `config.ts:117-123`, `126-133`, `135-145` |
| Chip-war | Daily event at 17:00 UTC with a 3-hour deposit window | `config.ts:152-153`, `chipwar.ts:4-14` |
| Season | Caps at 60 days or 500 drill-5 players per faction | `season.ts:1-99`, `config.ts:156-157` |

**Section sources**
- [mining.ts:155-178](../../../../shared/src/sim/mining.ts#L155-L178)
- [daily.ts:1-101](../../../../shared/src/sim/daily.ts#L1-L101)
- [season.ts:60-99](../../../../apps/server/src/season.ts#L60-L99)
- [chipwar.ts:1-14](../../../../apps/server/src/chipwar.ts#L1-L14)

### Mechanics, dynamics and aesthetics (MDA table)

| Mechanic | Dynamics | Aesthetics |
|---|---|---|
| Tap on vein, cascade levels, four colors | Player feeds lagging color, watches quota bar | Submission, Sensation |
| Energy → scan → vein | Planning entry order: veins first, everything else after | Challenge (optimisation) |
| Colored and big veins, mega-vein | Chase a good scan; manual taps worth more than autotap | Discovery, Challenge |
| Quota → drill timer → new level | Long goal with visible progress, ritual of "acceptance" | Achievement (Challenge) |
| Processing → enhancers, merge 2→1 | Collection and assembling a build to your style | Expression, Collection |
| Smelting 10→1 | Strategic choice: burn 90% for the next level | Challenge (trade-off) |
| Daily contracts and streak | Habit of returning every day | Submission, Fellowship |
| Orders, pot, chip-war, season, desant | Competition and faction belonging | Fellowship, Competition |

Bartle audience mapping: Achievers (quotas, drills, enhancer collection) and Socializers (faction, pot, chip-war). Killers get the chip-war and season ranking; Explorers get moderate randomness (random scans, hunting colored veins). There is no pure PvP.

The sensory layer (juice) consists of pop-ups over veins, ore particles, the quota bar and the pulsing mega-vein. Constraints are recorded in `DESIGN.md` ("Known gaps" 1–3): no `prefers-reduced-motion` toggle for the mega-vein pulse, button disabled contrast and focus styles should be treated as part of the mechanic, not polish.

**Section sources**
- [01-core-loop-and-economy.md:126-154](../../../../docs/gdd/01-core-loop-and-economy.md#L126-L154)

## Architecture Overview

The economy flows through four layers: energy budget (session), tap output (mining), processing chain (enhancers + smelt), and meta-progression (quota → drill → base upgrades → social systems).

```mermaid
flowchart TD
    Start(["Game start<br/>STARTING_ENERGY, 2 veins"]) --> RadarScan["Radar scans<br/>cost RADAR_SCAN_COST[level]"]
    RadarScan --> Veins{"Veins found?"}
    Veins -->|Yes| Tap["Tap vein<br/>tapPower, rollOreLevel"]
    Tap --> OreStock["Ore into stock<br/>mined + stock"]
    Veins -->|No| EnergyWait["Accumulate energy<br/>~25 hours capacity"]
    EnergyWait --> RadarScan
    OreStock --> QuotaCheck{"Next level quota full?"}
    QuotaCheck -->|No| ProcessChoice["Process / Smelt"]
    QuotaCheck -->|Yes| PendingDrill["pendingDrill<br/>100×N energy"]
    ProcessChoice --> Enhancers["Enhancers via station"]
    Enhancers --> QuotaCheck
    PendingDrill --> DrillBuild["DRILL_BUILD_MS timer"]
    DrillBuild --> NewLevel["Next ore level"]
    NewLevel --> QuotaCheck
```

**Diagram sources**
- [config.ts:90-133](../../../../shared/src/config.ts#L90-L133)
- [mining.ts:43-178](../../../../shared/src/sim/mining.ts#L43-L178)
- [veins.ts:73-110](../../../../shared/src/sim/veins.ts#L73-L110)
- [processor.ts:60-81](../../../../shared/src/sim/processor.ts#L60-L81)

## Detailed Component Analysis

### §3 — Energy sources and sinks

| Source | Formula | Value |
|---|---|---|
| Reactor generation | `REACTOR_GEN_PER_HOUR[1..5]` | 240 / 320 / 400 / 500 / 600 energy/h (5 760–14 400 energy/day) |
| Start | `STARTING_ENERGY` | 300 |
| Contract "mine" | `DAILY_REWARDS.mine` | +150 energy |
| Bonus for all 3 contracts | `DAILY_ALL_ENERGY` | +300 energy |
| Order | `COMMAND_REWARD_ENERGY` | 50–300 energy |
| Accumulation cap | `REACTOR_CAPACITY[1..5]` | 6 000 / 8 000 / 10 000 / 12 500 / 15 000 (~25 h generation) |

| Sink | Cost | Comment |
|---|---|---|
| Radar scan | 20 (level 1) / 10 (level 2) | 13 taps per scan at level 2 → 1.3 taps/energy |
| Order accept | 20 | TTL 12 h |
| Ore teleport | 2.0 / 1.6 / 1.2 / 0.9 / 0.6 energy/unit | maximum 100–2 500 units at once |
| Accept drill N | 100 × N | 100 / 200 / 300 / 400 / 500 |
| Acceleration via "Flow" and weapons | 1 energy/tap | base autotap is free |

Observation: at two sessions per day, 2 400 of 5 760 energy is consumed (41%) and the tank still hits capacity. **Energy is not a scarce currency but an entry threshold into a session**; the real pace limiter is the soft daily tap cap.

**Section sources**
- [config.ts:95-119](../../../../shared/src/config.ts#L95-L119)
- [config.ts:202-234](../../../../shared/src/config.ts#L202-L234)

### §3 — Ore sources and sinks

| Source | Value |
|---|---|
| Tap | 1 unit (`tapPower`) color 1/4, level by cascade; 12% +1 rare |
| Colored vein (10.8% scans) | 100% taps → level `drill+1`, vein color |
| Mega-vein (0.2%/manual tap) | 1 hit = `1 + drill` units of each base color at level `drill+1`, 5–15 hits, HP 5, TTL 60 s |
| Smelting | 10 units level L → 1 unit L+1 same color (`SMELT_RATE = 10`) |
| Contract "process" | +15 rare ore at level `min(drill+1, 5)` |
| 7-day streak | +30 rare |

| Sink | Value |
|---|---|
| Buildings and station branches | ladder 100/200/400/600 + 0/50/100/200; total for 6 goals 7 200 main + 1 900 secondary |
| Processing | 10 units per attempt; enhancer chance `12% + 2%·ore-level + 3%·auto-level` (rare: `30% + 3%·auto-level` → random level 2 enhancer) |
| Smelting | 90% mass burns |
| Teleport to pot | spends ore, gives 10% contribution |
| Storage overflow | production above `STORAGE_CAPACITY` (500–8 000) does not count |

Note: quota counts `mined` (lifetime), so storage spending does not slow quota — competition exists only for immediate supply and for shelf space.

**Section sources**
- [config.ts:121-133](../../../../shared/src/config.ts#L121-L133)
- [config.ts:148-150](../../../../shared/src/config.ts#L148-L150)
- [processor.ts:60-81](../../../../shared/src/sim/processor.ts#L60-L81)

### §3 — Contribution, formulas and slot unlocks

| Flow | Formula |
|---|---|
| Contribution | 10% of submitted units (`CONTRIBUTION_RATE`), order — 10–40% of target, contract "deposit" +10, streak +30 |
| Weapons for contribution | 100 — might +1; 300 — rare +5%; 800 — autotap +2 (`WEAPONS`) |
| Enhancer | ore color → type: red=might, blue=precision, green=flow, black=resonance; merge 2 equal → +1 level up to 5 |
| Slots | `SLOT_UNLOCK_DRILL = [0, 3, 5]` → 1 slot from start, 2nd at drill 3, 3rd at drill 5 |
| Enhancer power | might +1/level; rare +2%/level; autotap +1/s/level; resonance +25% to base chance of `drill+1` per level |

**Section sources**
- [config.ts:117-133](../../../../shared/src/config.ts#L117-133)
- [config.ts:135-145](../../../../shared/src/config.ts#L135-L145)

### §4 — Progression curves

#### Quotas

| Level (drill→next) | Base color | Rare | Total | Ratio to previous |
|---|---:|---:|---:|---:|
| 1 (drill 0→1) | 100 | 50 | 450 | — |
| 2 (1→2) | 250 | 125 | 1 125 | ×2.50 |
| 3 (2→3) | 600 | 300 | 2 700 | ×2.40 |
| 4 (3→4) | 1 400 | 700 | 6 300 | ×2.33 |
| 5 (4→5) | 2 500 | 1 250 | 11 250 | ×1.79 |

Form: `base_L = 100 · 2.5^(L−1)`, top compressed by factor 0.64 (solution `4f0e3ba`). Rare = half of base color. Total run ~21 800 units.

#### Level drop chances per tap

`LEVEL_BASE_CHANCE = {1: 1, 2: 0.25, 3: 0.10, 4: 0.04, 5: 0.015}` — geometry `0.25 · 0.39^(L−2)`. Plus `DRILL_LEVEL_BONUS = 0.15` to the current level and `× (1 + 0.25 × resonance)` to the base chance of the next level; rare: `RARE_BASE_CHANCE = 0.12`.

#### Timers

| Goal | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Building / branch (level) | — | 15 min | 1 h | 4 h | 12 h |
| Install drill (new drill) | 15 min | 2 h | 8 h | 24 h | 36 h |

#### Reactor and session

| Level | Output, energy/h | Capacity | Session, energy | Taps/session (radar 2) | Taps/day (2 sessions) |
|---|---:|---:|---:|---:|---:|
| 1 | 240 | 6 000 | 1 200 | 1 560 | 3 120 |
| 2 | 320 | 8 000 | 1 600 | 2 080 | 4 160 |
| 3 | 400 | 10 000 | 2 000 | 2 600 | 5 200 |
| 4 | 500 | 12 500 | 2 500 | 3 250 | 6 500 |
| 5 | 600 | 15 000 | 3 000 | 3 900 | 7 800 |

#### Enhancers

| Enhancer level | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Copies needed (merge) | 1 | 2 | 4 | 8 | 16 |
| Enhancer chance (ore lvl 1, station lvl 1) | 15% | — | — | — | — |

Auto-processing: 1 attempt per 60 / 45 / 30 / 15 / 5 min (level 1..5), free, catch-up up to 24 h. Chance at station level 5 and ore level 5: `12% + 10% + 15% = 37%` per 10 ore.

#### Building costs

| Step | Main | Secondary | Total across all 6 goals |
|---|---:|---:|---:|
| 1→2 | 100 +1 | — | 600 |
| 2→3 | 200 +2 | 50 +1 | 1 500 |
| 3→4 | 400 +3 | 100 +2 | 3 000 |
| 4→5 | 600 +4 | 200 +3 | 4 000 (smelt max level 4) |

Total across all goals: **7 200 main + 1 900 secondary ore**.

**Section sources**
- [config.ts:5-106](../../../../shared/src/config.ts#L5-L106)
- [config.ts:128-133](../../../../shared/src/config.ts#L128-L133)
- [config.ts:154-164](../../../../shared/src/config.ts#L154-L164)
- [01-core-loop-and-economy.md:201-238](../../../../docs/gdd/01-core-loop-and-economy.md#L201-L238)

### Balance check (analytical EV model)

Assumptions: profile of two full sessions per day (`dailyYield = 1`), radar level 2, `RARE_BASE_CHANCE = 0.12`, without enhancers unless stated otherwise. Taps per day: `cap × 0.52` → 3 120 / 4 160 / 5 200 / 6 500 / 7 800 for reactor 1..5. One scan (radar 2): 0.1 big (40 taps) + 0.108 colored (10) + 0.792 normal (10) = 13.0 taps; colored tap share 1.08/13 = **8.31%** (colored vein replaces normal with the same tap range — 13 taps/scan is unchanged; by color 2.08%). Colored tap yields ore of vein level `drill + 1` in vein color; rare roll (12%) occurs on each tap including colored ones, so rare `drill + 1` arrives at frequency `0.12 × (p_next + 0.0831)`. Smelting goes to quota: `smelt` changes only `stock`, `mined` does not grow, so it is excluded from quota EV. Mega-veins (manual taps only), orders, contracts, buildings and their timers are not included — these are corrections for "manual" style and offline construction. EV per tap for one color = `0.25·p_next` (direct drop) `+ 0.0208` (colored vein); for rare — `0.12·(p_next + 0.0831)`.

Bottlenecks by quota level:

| Quota | Drill level | Base color: EV/tap → taps | Rare: EV/tap → taps | What binds |
|---|---|---:|---:|---|
| 1 (450) | 0 | 0.2500 → 400 | 0.1200 → 417 | rare, 0.4k |
| 2 (1 125) | 1 | 0.0833 → 3 002 | 0.0400 → 3 127 | rare, 3.1k |
| 3 (2 700) | 2 | 0.0458 → 13 109 | 0.0220 → 13 656 | rare, 13.7k |
| 4 (6 300) | 3 | 0.0308 → 45 499 | 0.0148 → 47 396 | rare, 47.4k |
| 5 (11 250) | 4 | 0.0245 → 101 961 | 0.0118 → 106 210 | rare, 106.2k |

Starting from the 4th quota, rare keeps pace with base colors (L5: 106.2k vs 102.0k taps), and 85% of base color supply comes from **colored veins** (0.0208 out of 0.0245 EV/tap) — late-game pace is maintained on 11% scans.

Quota 5 sensitivity:

| Scenario | EV/tap per color | Taps (rare) | r3 (5 200/day) | r4 (6 500/day) | r5 (7 800/day) |
|---|---:|---:|---:|---:|---:|
| no resonance | 0.0245 (rare 0.0118) | 106 210 | 21.9 | 17.8 | 15.1 |
| + resonance 1 (×1.25) | 0.0255 (rare 0.0122) | 102 308 | 21.2 | 17.2 | 14.6 |
| + resonance 2 (×1.50) | 0.0264 (rare 0.0127) | 98 670 | 20.5 | 16.7 | 14.1 |
| 1 slot: resonance 5 (×2.25) | 0.0292 (rare 0.0140) | 89 165 | 18.6 | 15.2 | 12.9 |
| 3 slots × resonance 5 | — | — | — | — | removed by edit E1 |

Overall curve and spec verification:

| Milestone | Spec target | Estimate (EV, 2 sessions/day) | Status |
|---|---|---|---|
| Drill 1 | day 1 | day 1 (0.4k taps) | ✓ |
| Drill 2 | days 2–4 | day 2 (3.1k taps + 2 h) | ✓ |
| Drill 3 | ≤ day 7 | days 5–6 (13.7k taps at r2) | ✓ |
| Drill 4 | days 8–15 | days 14–16 (47.4k taps at r3) | edge |
| Drill 5 | days 30–33 | day ~33 (EV sum 32.8 at r4; at r3 — ~37) | ✓ at reactor 4 |

After edits E1–E6, E8, E9 the EV stage sum is 32.8 days (0.14 / 1.09 / 3.62 / 10.11 / 17.84). Without E4 (quota 5) it would be ~34.1; without E3 (rare 0.10) — ~38.8; without E6 (colored 0.10) — ~36.9. The corridor guard is `shared/test/pacing-ev.test.ts` (30–35 days, stage 4→5 — 16–18 days).

**Section sources**
- [01-core-loop-and-economy.md:239-300](../../../../docs/gdd/01-core-loop-and-economy.md#L239-L300)
- [daily.ts:37-52](../../../../shared/src/sim/daily.ts#L37-L52)

### Practical example walkthrough

#### Expected taps per session at radar level 2 for reactor 1..5

At radar level 2, the scan costs 10 energy and yields 1.3 taps per energy. The session size equals `REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE`. Multiplying gives:

- Reactor 1: 6 000 / 5 = 1 200 energy → 1 560 taps
- Reactor 2: 8 000 / 5 = 1 600 energy → 2 080 taps
- Reactor 3: 10 000 / 5 = 2 000 energy → 2 600 taps
- Reactor 4: 12 500 / 5 = 2 500 energy → 3 250 taps
- Reactor 5: 15 000 / 5 = 3 000 energy → 3 900 taps

These figures appear in both the GDD table (§4.4) and the month-pacing spec table (§3).

#### How dailyYield soft cap scales the negative loop

`sessionsTaps(state)` returns `(capacity / 5) * 1.3`. The multiplier is:

- Full return until `2 × sessionTaps`
- Half return between `2 × sessionTaps` and `3 × sessionTaps`
- Quarter return after `3 × sessionTaps`

With reactor 3 at 10 000 capacity, one session is 2 000 energy and 2 600 taps; the full-return boundary is 5 200 taps per day and the half-return boundary is 7 800. The soft cap cuts the rarity and big/colored-vein probabilities rather than cutting base ore, preserving a third visit path with decreasing payout.

#### Where each mechanic renders in apps/client/src/ui

| UI Area | Rendering | Source location |
|---|---|---|
| Energy and storage bar | HUD header, capacity shown in build card tooltip | `hud.ts`, `screens.ts` structureEffect |
| Veins and mega-vein pulse | Phaser visual layer on the base scene canvas | `baseScene.ts` |
| Quota bars | Per-color progress in the drill screen | `screens.ts` drill tab |
| Drill placement timer | Countdown overlay showing remaining seconds | `screens.ts` drill tab |
| Building and branch cards | Upgrade ladder with main + secondary cost and why-text | `screens.ts` map node |
| Auto-processing interval and catch-up | Automation tab, interval shown in minutes | `screens.ts` branchCard |
| Commands panel | Energy cost 20, TTL 12 h countdown | `screens.ts` command kind names |
| Faction pot and season ranking | Faction screen with place/multiplier columns | `screens.ts` faction rows |
| Deposit window countdown | Banner showing hours left before 17:00 UTC | `screens.ts` DEPOSIT_HOURS |
| Weapons shop | List at 100/300/800 contribution tiers | `screens.ts` factionWeapons |
| Daily contracts | Mine/process/deposit targets with claim buttons | `screens.ts` contractProgress |

**Section sources**
- [daily.ts:37-52](../../../../shared/src/sim/daily.ts#L37-L52)
- [screens.ts:70-200](../../../../apps/client/src/ui/screens.ts#L70-L200)
- [01-core-loop-and-economy.md:180-238](../../../../docs/gdd/01-core-loop-and-economy.md#L180-L238)

## Dependency Analysis

The dependency graph is intentionally shallow: simulation modules consume constants only; the UI imports both constants and derived helpers; the server owns persistence of seasonal data.

```mermaid
graph LR
    Config["config.ts"] --> Mining["mining.ts"]
    Config --> Veins["veins.ts"]
    Config --> Daily["daily.ts"]
    Config --> Processor["processor.ts"]
    Config --> Screens["screens.ts"]
    Config --> Season["season.ts"]
    Config --> Chip["chipwar.ts"]
    Enhancers["enhancers.ts"] --> Mining
    Processor --> Enhancers
    Daily --> Mining
    Veins --> Daily
    Chip --> Season
    Factions["factions.ts"] --> Season
    Season --> Screens
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-10](../../../../shared/src/sim/mining.ts#L1-L10)
- [veins.ts:1-15](../../../../shared/src/sim/veins.ts#L1-L15)
- [daily.ts:1-10](../../../../shared/src/sim/daily.ts#L1-L10)
- [processor.ts:1-7](../../../../shared/src/sim/processor.ts#L1-L7)
- [season.ts:1-3](../../../../apps/server/src/season.ts#L1-L3)
- [chipwar.ts:1-2](../../../../apps/server/src/chipwar.ts#L1-L2)

Coupling notes:

- `config.ts` has zero runtime dependencies — it is a pure constant table. This makes it the safe editing surface for all balance changes.
- `mining.ts` depends on `config` and `rng`; it exposes pure functions (`tapPower`, `levelChance`, `rollTap`, `applyTap`) that the server uses deterministically.
- `veins.ts` depends on `daily` for `yieldMul`, creating a directed link: vein outcomes scale with the daily soft cap.
- `processor.ts` calls `enhancers.processOre` and `timers.startBuild`, connecting the processing chain to equipment and construction timers.
- `season.ts` depends on `chipwar.nextChipWarAt` and `factions.read`, keeping competition state isolated from the simulator.

Potential circular risks: `veins → daily → mining` exists conceptually, but `daily` only reads `state.daily.taps` and `state.daily.mined` values set elsewhere, so the actual call direction remains safe. No module imports another purely for types without use.

**Section sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-10](../../../../shared/src/sim/mining.ts#L1-L10)
- [veins.ts:1-15](../../../../shared/src/sim/veins.ts#L1-L15)
- [daily.ts:1-10](../../../../shared/src/sim/daily.ts#L1-L10)
- [processor.ts:1-7](../../../../shared/src/sim/processor.ts#L1-L7)

## Performance Considerations

Energy accumulation caps at reactor capacity (~25 hours of output), so the server never needs to simulate arbitrarily long offline periods for energy. Offline autotap is capped at two hours, and offline auto-processing catches up over a 24-hour ceiling — both bounded loops, not unbounded accumulation.

Per-tap branching is constant-time: cascade loops from the highest open level down to 2, then falls back to level 1. Scan allocation picks a spot from a filtered list of free nodes; the list size is bounded by `ASTEROID_NODES_MAX = 13`. The daily yield multiplier is computed once per session and passed as `yieldMul` through `rollTap` and `scanVein`, so the scaling is O(1) per interaction.

The heaviest recurring work is auto-processing catch-up: it walks attempts up to the caught-up count but short-circuits when chosen ore falls below `PROCESS_BATCH`. With `AUTO_PROCESS_CATCHUP_MS = 24 h` and intervals of 5 min at max level, the bound is 288 attempts, each allocating a small processed result object — acceptable for a single player request.

For large-scale tuning runs, the EV guard `shared/test/pacing-ev.test.ts` keeps the 30–35 day total stable and asserts the 4→5 gap stays within 16–18 days.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common diagnostic checks when the loop feels off:

| Symptom | Check | Where to look |
|---|---|---|
| Quota bar stalls early | Confirm `mined` increments via `applyTap` and is not being overwritten by `smelt` | `mining.ts:120-153` |
| Session feels too long or short | Verify `REACTOR_SESSION_SHARE` and `REACTOR_CAPACITY` pair correctly to produce the intended tap budget | `config.ts:101-106` |
| Late game stretches beyond 33 days | Run `shared/test/pacing-ev.test.ts`; compare against the target range | `01-core-loop-and-economy.md:280-300` |
| Same-type enhancers stack | Check `equipEnhancer` blocks duplicate type in another slot | `enhancers.ts:64-78` |
| Resonance overpowers level chance | Verify `levelChance` multiplies the base chance by `1 + resonance × ENHANCER_RESONANCE_PER_LEVEL` | `mining.ts:57-63`, `config.ts:38` |
| Daily negative loop too harsh | Confirm `dailyYield` returns 0.25 only after `3 × sessionTaps` | `daily.ts:45-52` |
| Chip-war timing drift | Check `nextChipWarAt` anchors to the last ran-at timestamp | `chipwar.ts:4-14` |
| Season ends unexpectedly | Inspect `checkFinal`: either all factions reached 500 drill-5 or `SEASON_MAX_DAYS` elapsed | `season.ts:78-99` |
| Radars stops scanning | Look at `radarBlock`: limit → energy → spots ordering matters | `veins.ts:62-71` |
| Auto-processing hangs | Ensure `autoProcessAt` remainder is reset only when all due attempts finished inside the 24 h ceiling | `processor.ts:37-56` |

When a number feels wrong, change it **only in `shared/src/config.ts`**. The project rule states that simulators must treat config as the single source of truth and must not contain literal balance literals. After a change, re-run `node_modules/.bin/vitest run` (full suite) and especially `pacing-ev.test.ts` for curve stability.

**Section sources**
- [mining.ts:57-72](../../../../shared/src/sim/mining.ts#L57-L72)
- [mining.ts:120-153](../../../../shared/src/sim/mining.ts#L120-L153)
- [daily.ts:45-52](../../../../shared/src/sim/daily.ts#L45-L52)
- [veins.ts:62-71](../../../../shared/src/sim/veins.ts#L62-L71)
- [processor.ts:37-56](../../../../shared/src/sim/processor.ts#L37-L56)
- [season.ts:78-99](../../../../apps/server/src/season.ts#L78-L99)
- [chipwar.ts:4-14](../../../../apps/server/src/chipwar.ts#L4-L14)

## Conclusion

The Novus-9 core loop is anchored on one atomic unit — tap on vein → ore → quota — and is wrapped by three nested cycles: a 10–15 minute session governed by energy budget and the soft daily tap cap, a daily cycle of three contracts with a seven-day streak, and a month-scale meta-cycle driven by quota → drill upgrades, six base-building goals, weapons, the faction pot, chip-war at 17:00 UTC, and a season ending at 60 days or 500 drill-5 players per faction.

Balance numbers live exclusively in `shared/src/config.ts`. The GDD is read-only relative to code: writers describe observed behaviour and formulas, while maintainers express intent through constant edits validated by `shared/test/pacing-ev.test.ts`. Playtesting feedback is channelled into the spec plans under `docs/superpowers/specs` (idle design, month pacing, balance curve edits), which drive concrete edit tasks (E1–E10) and the resulting 30–33 day pacing target. The recommended workflow is therefore: observe a symptom, attribute it to a constant or formula in config, adjust it there, and validate against the EV guard and the spec tables — never duplicate the number elsewhere.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Appendix A — Constant reference index

| Constant | Value / Shape | Section |
|---|---|---|
| `ORE_LEVELS` | `[1, 2, 3, 4, 5]` | §4.1 |
| `BASE_COLORS` | `['red', 'blue', 'green', 'black']` | §3.2 |
| `ALL_COLORS` | base + `'rare'` | §3.2 |
| `QUOTA_BY_LEVEL` | nested `{ color: amount }` per level | §4.1 |
| `LEVEL_BASE_CHANCE` | `{1:1, 2:0.25, 3:0.10, 4:0.04, 5:0.015}` | §4.2 |
| `DRILL_LEVEL_BONUS` | `0.15` | §4.2 |
| `RARE_BASE_CHANCE` | `0.12` | §3.2 |
| `BASE_TAP_POWER` | `1` | §3.2 |
| `RARE_DROP_AMOUNT` | `1` | §3.2 |
| `ENHANCER_BY_COLOR` | `{might, precision, flow, resonance}` | §3.3 |
| `ENHANCER_POWER_PER_LEVEL` | `1` | §3.3 |
| `ENHANCER_RARE_PER_LEVEL` | `0.02` | §3.3 |
| `BASE_AUTOTAP_RATE` | `1` | §1.1 |
| `ENHANCER_AUTOTAP_PER_LEVEL` | `1` | §3.3 |
| `ENHANCER_RESONANCE_PER_LEVEL` | `0.25` | §4.2 |
| `MAX_ENHANCER_LEVEL` | `5` | §4.5 |
| `SLOT_UNLOCK_DRILL` | `[0, 3, 5]` | §3.3 |
| `STRUCTURES` | `['storage','reactor','comm','teleport']` | §1.3 |
| `PROCESSOR_BRANCHES` | `['auto','smelt']` | §1.3 |
| `STRUCTURE_UPGRADE_COSTS` | 4 steps main + secondary | §4.6 |
| `STRUCTURE_BUILD_MS` | levels 2–5 in ms | §4.3 |
| `DRILL_BUILD_MS` | `[0, 15m, 2h, 8h, 24h, 36h]` | §4.3 |
| `STARTING_ENERGY` | `300` | §3.1 |
| `STORAGE_CAPACITY` | `[0, 500, 1000, 2000, 4000, 8000]` | §3.2 |
| `REACTOR_GEN_PER_HOUR` | `[0, 240, 320, 400, 500, 600]` | §3.1 |
| `REACTOR_CAPACITY` | `[0, 6000, 8000, 10000, 12500, 15000]` | §3.1 |
| `REACTOR_SESSION_SHARE` | `5` | §1.2 |
| `COMM_SLOTS` | `[0..5]` | §1.3 |
| `COMM_INTERVAL_MIN` | `[0, 30, 20, 15, 10, 5]` | §1.3 |
| `COMMAND_ENERGY_COST` | `20` | §1.3 |
| `COMMAND_TTL_MS` | `12 h` | §1.3 |
| `COMMAND_REWARD_ENERGY` | `[50, 300]` | §3.1 |
| `AUTOTAP_ENERGY` | `1` | §3.1 |
| `OFFLINE_AUTOTAP_CAP_MS` | `2 h` | §1.1 |
| `PROCESS_BATCH` | `10` | §3.2 |
| `PROCESS_BASE_CHANCE` | `0.12` | §3.2 |
| `PROCESS_CHANCE_PER_LEVEL` | `0.02` | §3.2 |
| `PROCESS_RARE_CHANCE` | `0.3` | §3.2 |
| `PROCESS_STATION_CHANCE_PER_LEVEL` | `0.03` | §3.2 |
| `WEAPONS` | nine entries, 100/300/800 | §3.3 |
| `FACTIONS` | `['crystal','vortex','shadow']` | §1.3 |
| `CONTRIBUTION_RATE` | `0.1` | §3.3 |
| `PROCESS_RARE_LEVEL` | `2` | §3.2 |
| `CHIPWAR_HOUR_UTC` | `17` | §1.3 |
| `DEPOSIT_WINDOW_MS` | `3 h` | §1.3 |
| `MAX_DRILL_LEVEL` | `5` | §1.3 |
| `SEASON_DRILL5_TARGET` | `500` | §1.3 |
| `SEASON_MAX_DAYS` | `60` | §1.3 |
| `PLACE_MULTIPLIER` | `[1.5, 1.2, 1.0]` | §1.3 |
| `MEGA_VEIN_SPAWN_CHANCE` | `0.002` | §1.2 |
| `MEGA_VEIN_MIN_TAPS` | `5` | §1.2 |
| `MEGA_VEIN_MAX_TAPS` | `15` | §1.2 |
| `MEGA_VEIN_HP` | `5` | §1.2 |
| `MEGA_VEIN_TTL_MS` | `60 s` | §1.2 |
| `VEIN_TAPS_MIN` | `6` | §1.2 |
| `VEIN_TAPS_MAX` | `14` | §1.2 |
| `BIG_VEIN_CHANCE` | `0.1` | §1.2 |
| `COLORED_VEIN_CHANCE` | `0.12` | §1.2 |
| `DAY_MS` | `86 400 000` | §6 |
| `SESSION_TAPS_PER_ENERGY` | `1.3` | §4.4 |
| `DAILY_FULL_SESSIONS` | `2` | §1.2 |
| `DAILY_HALF_SESSIONS` | `3` | §1.2 |
| `DAILY_CONTRACT_TARGETS` | mine/process arrays + deposit flat | §3.1 |
| `DAILY_REWARDS` | mine/process/deposit reward objects | §3.1 |
| `DAILY_ALL_ENERGY` | `300` | §3.1 |
| `DAILY_STREAK_DAYS` | `7` | §1.3 |
| `DAILY_STREAK_RARE` | `30` | §1.3 |
| `DAILY_STREAK_CONTRIBUTION` | `30` | §1.3 |
| `AUTO_PROCESS_INTERVAL_MIN` | `[0, 60, 45, 30, 15, 5]` | §4.5 |
| `AUTO_PROCESS_CATCHUP_MS` | `24 h` | §4.5 |
| `SMELT_RATE` | `10` | §3.2 |

**Section sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)