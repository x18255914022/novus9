---
title: "GDD and Player Archetypes"
source: qoder-repowiki
slug: "gdd-and-player-archetypes"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "game-design-documentation"
---
# GDD and Player Archetypes

<cite>
**Referenced Files in This Document**
- [01-core-loop-and-economy.md](../../../../docs/gdd/01-core-loop-and-economy.md)
- [README.md](../../../../docs/players/README.md)
- [base.md](../../../../docs/players/base.md)
- [faction.md](../../../../docs/players/faction.md)
- [mining.md](../../../../docs/players/mining.md)
- [config.ts](../../../../shared/src/config.ts)
- [mining.ts](../../../../shared/src/sim/mining.ts)
- [base.ts](../../../../shared/src/sim/base.ts)
- [veins.ts](../../../../shared/src/sim/veins.ts)
- [enhancers.ts](../../../../shared/src/sim/enhancers.ts)
- [screens.ts](../../../../apps/client/src/ui/screens.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Design Contract](#core-design-contract)
4. [Core Components](#core-components)
5. [Architecture Overview](#architecture-overview)
6. [Detailed Component Analysis](#detailed-component-analysis)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Maintainer Guidance](#maintainer-guidance)
10. [Conclusion](#conclusion)

## Introduction

This document explains the design contract between Novus-9’s game design, its balance constants, and its player-facing documentation. The core contract is expressed in `docs/gdd/01-core-loop-and-economy.md`. That document defines the atomic unit of play, the 10–15 minute session cycle, the day-to-month meta-cycle, positive and negative loops, the MDA breakdown, and sections 3.1–3.3 of the economy.

The player-facing guides translate those rules into playable instructions:

- `docs/players/README.md` describes a five-minute onboarding flow, the main screens and tabs, the daily rhythm, and where deeper guidance lives.
- `docs/players/mining.md` describes veins, radar, tap behavior, ore levels and colors, megavein events, quota progress, drill installation timers, the soft daily yield limit, energy capacity, and storage.
- `docs/players/base.md` describes buildings, construction costs and timers, radar upgrades, automation toggles, the processing station, smelting, enhancer slots, fusion, teleport deposit, and offline behavior.
- `docs/players/faction.md` describes daily contracts, faction commands, contribution accounting, weapons, the chip-war window, season tracking, and the second-game multiplier.

The GDD explicitly declares that its numbers come from `shared/src/config.ts` and `shared/src/sim/*`; the GDD itself must not become the authoritative source. This guide therefore pairs every narrative rule with concrete constants, simulation functions, and UI locations.

## Project Structure

Novus-9 separates design intent from implementation and presentation:

| Layer | Responsibility | Representative files |
|---|---|---|
| Game design contract | Core loop, loops, MDA analysis, curve shape, pacing goals | `docs/gdd/01-core-loop-and-economy.md` |
| Player-facing rules | Human instructions, screen descriptions, daily rhythm | `docs/players/README.md`, `mining.md`, `base.md`, `faction.md` |
| Balance constants | Every tunable number exposed to simulation and UI | `shared/src/config.ts` |
| Simulation logic | Mining rolls, vein consumption, energy accrual, auto-tap, quotas, drills, enhancers | `shared/src/sim/mining.ts`, `base.ts`, `veins.ts`, `enhancers.ts` |
| Client interface | Tabs, cards, affordances, help text for builders and players | `apps/client/src/ui/screens.ts` |

```mermaid
graph TB
    Design["Design Contract<br/>Core Loop and Economy"]
    PlayerDocs["Player Guides<br/>Base, Faction, Mining"]
    Constants["Balance Constants<br/>shared/src/config.ts"]
    SimMining["Mining Simulation<br/>rollTap, applyTap, quotaProgress"]
    SimVeins["Vein and Radar Simulation<br/>scanVein, consumeAnyVein, autoScanVeins"]
    SimBase["Energy and Auto-Tap Simulation<br/>accrueEnergy, applyAutoTaps"]
    Enhancers["Enhancer Logic<br/>processOre, mergeEnhancers"]
    UI["Client Screens<br/>Base, Mine, Connection, Profile"]

    Design --> Constants
    Design --> SimMining
    Design --> PlayerDocs
    PlayerDocs --> Constants
    PlayerDocs --> SimMining
    PlayerDocs --> SimVeins
    PlayerDocs --> SimBase
    PlayerDocs --> Enhancers
    Constants --> SimMining
    Constants --> SimVeins
    Constants --> SimBase
    Constants --> Enhancers
    Constants --> UI
    SimMining --> UI
    SimVeins --> UI
    SimBase --> UI
    Enhancers --> UI
```

**Diagram sources**
- [01-core-loop-and-economy.md:1-35](../../../../docs/gdd/01-core-loop-and-economy.md#L1-L35)
- [README.md:1-45](../../../../docs/players/README.md#L1-L45)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-178](../../../../shared/src/sim/mining.ts#L1-L178)
- [veins.ts:1-161](../../../../shared/src/sim/veins.ts#L1-L161)
- [base.ts:1-157](../../../../shared/src/sim/base.ts#L1-L157)
- [enhancers.ts:1-83](../../../../shared/src/sim/enhancers.ts#L1-L83)
- [screens.ts:1-200](../../../../apps/client/src/ui/screens.ts#L1-L200)

**Section sources**
- [01-core-loop-and-economy.md:1-35](../../../../docs/gdd/01-core-loop-and-economy.md#L1-L35)
- [README.md:1-45](../../../../docs/players/README.md#L1-L45)
- [config.ts:1-30](../../../../shared/src/config.ts#L1-L30)

## Core Design Contract

### Atomic Unit

One action produces one deterministic chain:

1. Tap a vein.
2. Convert the tap into ore and optional rare ore.
3. Increase permanent `mined` quota counters.
4. Fill or partially fill a color-specific quota row.
5. When all five colors reach their level quotas, make the next drill pending.
6. Spend energy and start a real-time drill installation timer.
7. Complete the drill to open a higher ore level.

The GDD calls this “tap → ore → quota.” It is implemented by mining roll logic and applied through credited drop accounting so the UI only displays ore actually added to stock.

```mermaid
flowchart TD
    Start["Tap vein"] --> VeinAvailable{"Vein slot available?"}
    VeinAvailable -->|No| Blocked["No taps until radar scan"]
    VeinAvailable -->|Yes| Consume["Deduct one vein tap"]
    Consume --> RollColor{"Colored vein?"}
    RollColor -->|Yes| FixedLevel["Use vein color and current drill + 1 level"]
    RollColor -->|No| Cascade["Roll cascading ore level"]
    FixedLevel --> RollRare["Roll rare chance"]
    Cascade --> RollRare
    RollRare --> AddStock["Add base and rare drops"]
    AddStock --> QuotaRow["Increase per-color mined counter"]
    QuotaRow --> CheckQuota{"All five colors complete?"}
    CheckQuota -->|Yes| PendingDrill["Set next drill as pending"]
    CheckQuota -->|No| Done["Keep playing current ore level"]
    PendingDrill --> Done
    Blocked --> Done
```

**Diagram sources**
- [mining.ts:67-114](../../../../shared/src/sim/mining.ts#L67-L114)
- [mining.ts:161-178](../../../../shared/src/sim/mining.ts#L161-L178)
- [veins.ts:101-146](../../../../shared/src/sim/veins.ts#L101-L146)

### Session Cycle

A session has an explicit budget. One session equals the reactor’s hourly generation multiplied by five hours, controlled by `REACTOR_SESSION_SHARE = 5`. On a level-2 radar, a scan costs 10 energy and yields about 13 taps, so one session contains `cap / 5 / 10 × 13` taps. The exact values scale with reactor level 1 through 5.

Two full sessions exhaust the full daily yield reward. A third session runs at half yield; later sessions run at quarter yield. Base ore can still be produced, so the limit is a soft gating mechanism rather than a hard stop.

### Meta-Cycle

| Cycle | Boundary | Primary decision | Implementation anchor |
|---|---|---|---|
| Tap | Seconds | Where and whether to tap a vein | `applyTapCredited`, `rollTap` |
| Vein | Minutes | Sufficient time left to finish a scan batch | `consumeAnyVein`, `scanVein` |
| Autotap | Offlines up to two hours | Whether free taps are being spent and how much paid autotap fits in accumulated energy | `applyAutoTaps` |
| Scan / build | Minutes to days | First replenish veins, then spend energy on installations | `radarBlock`, `STRUCTURE_BUILD_MS` |
| Day | 00:00 UTC | Reset contracts, tally, and soft daily limit | `DAY_MS`, `DAILY_*` |
| Month | 60 days or 500 drill-5 players per faction | Season resolution and multiplier reset | `SEASON_MAX_DAYS`, `SEASON_DRILL5_TARGET` |

### Loops

- **Positive loop:** stronger reactor → longer useful session → more ore → faster quota completion → higher drill → access to better ore levels.
- **Soft negative loop:** after the second session, the probability of large, colored, and rare veins halves; after the third session it quarters. Base ore production is unaffected.
- **Return loop:** reactor energy restores over roughly 25 hours; level-2 autoscanning refills veins while away; offline autoprocessing catches up for up to 24 hours.

**Section sources**
- [01-core-loop-and-economy.md:11-92](../../../../docs/gdd/01-core-loop-and-economy.md#L11-L92)
- [config.ts:112-201](../../../../shared/src/config.ts#L112-L201)
- [base.ts:110-157](../../../../shared/src/sim/base.ts#L110-L157)

## Core Components

### Energy

Energy is the entry ticket to a productive session rather than a permanently scarce resource. Reactor generation grows from 240 to 600 energy per hour across reactor levels 1–5, while capacity grows from 6,000 to 15,000. The capacity ceiling represents roughly 25 hours of production.

Costs include radar scans, drill installation orders, faction command acceptance, ore teleportation, and autotap acceleration beyond the free base rate of one tap per second. The GDD’s key economic conclusion holds under the code: at about two sessions per day, total energy spending remains below reactor generation, but storage, daily limits, and veins still pace the session.

### Ore

Ore is tracked both as lifetime quota progress and immediate stock. Lifetime `mined` increases permanently, which means construction and smelting do not retrograde quota progress. Stock is the constrained local resource consumed by buildings, enhancement processing, smelting, and teleport deposits.

Key outputs include normal cascade ore, level-capped colored ore from radar scans, rare ore, enhanced ore via processor branching, and boosted output from a megavein event. Key sinks include structure upgrades, process attempts, smelt ratios, faction contributions, and full-storage blockage.

### Contribution, Commands, Enhancers, and Weapons

Contribution comes from faction deposits, completed faction commands, selected daily contracts, weekly streak rewards, and occasionally mission targets. Factions spend contribution on weapons that modify power, rare-chance, or autotap speed.

Enhancers attach to drill slots. Slot availability opens at drill 1, 3, and 5. Fusion combines two free enhancers of the same type and level into the next level up to the maximum. Processing ore creates enhancers; rarity-based processing yields a random level-2 enhancer.

**Section sources**
- [config.ts:80-170](../../../../shared/src/config.ts#L80-L170)
- [config.ts:171-244](../../../../shared/src/config.ts#L171-L244)
- [mining.ts:37-114](../../../../shared/src/sim/mining.ts#L37-L114)
- [enhancers.ts:11-83](../../../../shared/src/sim/enhancers.ts#L11-L83)
- [screens.ts:94-185](../../../../apps/client/src/ui/screens.ts#L94-L185)

## Architecture Overview

```mermaid
classDiagram
    class Config {
        +ORE_LEVELS
        +BASE_COLORS
        +QUOTA_BY_LEVEL
        +LEVEL_BASE_CHANCE
        +DRILL_LEVEL_BONUS
        +RARE_BASE_CHANCE
        +REACTOR_GEN_PER_HOUR
        +REACTOR_CAPACITY
        +REACTOR_SESSION_SHARE
        +SMELT_RATE
        +PROCESS_BATCH
        +AUTO_PROCESS_INTERVAL_MIN
        +COMM_INTERVAL_MIN
        +TELEPORT_ENERGY_PER_UNIT
        +MAX_VEINS
    }

    class MiningSim {
        +tapPower()
        +rareChance()
        +autoTapRate()
        +levelChance()
        +rollOreLevel()
        +rollTap()
        +applyTap()
        +quotaProgress()
        +syncPendingDrill()
    }

    class VeinSim {
        +startingVeins()
        +radarBlock()
        +scanVein()
        +consumeVein()
        +consumeAnyVein()
        +upgradeRadar()
        +autoScanVeins()
    }

    class BaseSim {
        +energyCapacity()
        +reactorGenPerSecond()
        +sessionEnergy()
        +accrueEnergy()
        +sendOre()
        +applyAutoTaps()
    }

    class EnhancerSim {
        +slotCount()
        +processChance()
        +processOre()
        +mergeEnhancers()
        +equipEnhancer()
        +unequipEnhancer()
    }

    Config <.. MiningSim : "reads"
    Config <.. VeinSim : "reads"
    Config <.. BaseSim : "reads"
    Config <.. EnhancerSim : "reads"
    VeinSim <.. BaseSim : "consumed by autotap"
    MiningSim <.. BaseSim : "rolls credits"
    MiningSim <.. EnhancerSim : "stock keys"
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:23-114](../../../../shared/src/sim/mining.ts#L23-L114)
- [veins.ts:14-161](../../../../shared/src/sim/veins.ts#L14-L161)
- [base.ts:12-157](../../../../shared/src/sim/base.ts#L12-L157)
- [enhancers.ts:11-83](../../../../shared/src/sim/enhancers.ts#L11-L83)

## Detailed Component Analysis

### MDA Mapping

The GDD maps mechanics directly to dynamics and aesthetics:

| Mechanic | Dynamic consequence | Dominant aesthetic | Supporting code anchors |
|---|---|---|---|
| Tap cascade, four base colors, 12% rare chance | Feed lagging colors, watch quota bar | Submission, Sensation | `rollTap`, `applyTapCredited` |
| Energy → radar → vein decision | Order actions before logging off | Challenge | `radarBlock`, `applyAutoTaps` |
| Large and colored veins | Seek better scans; manual tap beats weak automation | Discovery, Challenge | `scanVein`, `yieldMul` |
| Quota → drill timer → new ore level | Visible long-term milestone | Achievement | `syncPendingDrill`, `DRILL_BUILD_MS` |
| Process → enhancer, fuse identical | Assemble personal progression style | Expression, Collection | `processOre`, `mergeEnhancers` |
| Smelt 10 → 1 | Sacrifice mass for future levels | Challenge trade-off | `SMELT_RATE`, client smelt button path |
| Daily contracts and streak | Visit habit | Submission, Fellowship | `DAILY_REWARDS`, `DAILY_STREAK_*` |
| Commands, pot, chip war, season | Team competition and belonging | Fellowship, Competition | contribution and season constants |
| Megavein spawn | Rare high-yield discovery moment | Discovery, Sensation | `MEGA_VEIN_SPAWN_CHANCE` |

Bartle segmentation follows the single-main-verb design: Achievers and Socializers receive most content paths. Killers obtain chip-war season standing and faction comparison points rather than direct PvP. Explorers receive moderate engagement from randomized scanning and vein variety because scanning, megaveins, and enhancer creation create enough variety without requiring multiple primary verbs.

**Section sources**
- [01-core-loop-and-economy.md:93-127](../../../../docs/gdd/01-core-loop-and-economy.md#L93-L127)
- [mining.ts:89-114](../../../../shared/src/sim/mining.ts#L89-L114)
- [base.ts:112-157](../../../../shared/src/sim/base.ts#L112-L157)

### Session Flow

```mermaid
sequenceDiagram
    participant Player as "Player"
    participant Screen as "Mine and Base screens"
    participant Veins as "Vein simulation"
    participant Mining as "Mining simulation"
    participant Base as "Energy simulation"
    participant UI as "HUD and tooltip helpers"

    Player->>Screen: "Open Mine screen"
    Screen->>Veins: "Check veins and scan cost"
    Veins-->>Screen: "Free spots, energy block, or limit reason"
    Screen->>UI: "Show auto-scan explanation"
    Player->>Veins: "Scan if veins are missing"
    Veins->>Base: "Deduct radar energy"
    Veins-->>Screen: "New vein state"
    Player->>Mining: "Tap vein"
    Mining->>Mining: "Roll level, color, rare chance"
    Mining->>Base: "Credit ore and update quota counters"
    Screen->>UI: "Update quota rows and drill-pending status"
    Screen->>Veins: "Auto-scan if enabled and available"
    Screen->>Base: "Autotap free and paid taps over elapsed time"
```

**Diagram sources**
- [screens.ts:124-185](../../../../apps/client/src/ui/screens.ts#L124-L185)
- [veins.ts:52-100](../../../../shared/src/sim/veins.ts#L52-L100)
- [mining.ts:89-114](../../../../shared/src/sim/mining.ts#L89-L114)
- [base.ts:112-157](../../../../shared/src/sim/base.ts#L112-L157)

### Economy Balancing Rules

#### Energy Sources and Sinks

| Source | Constant | Value or range |
|---|---|---|
| Reactor generation | `REACTOR_GEN_PER_HOUR` | 240, 320, 400, 500, 600 per hour |
| Starting energy | `STARTING_ENERGY` | 300 |
| Mine contract reward | `DAILY_REWARDS.mine.energy` | 150 |
| Complete-all bonus | `DAILY_ALL_ENERGY` | 300 |
| Command reward | `COMMAND_REWARD_ENERGY` | 50–300 |

| Sink | Constant | Cost or behavior |
|---|---|---|
| Radar scan | `RADAR_SCAN_COST` | 20 at level 1; 10 at level 2 |
| Command acceptance | `COMMAND_ENERGY_COST` | 20, TTL `COMMAND_TTL_MS` |
| Teleport ore | `TELEPORT_ENERGY_PER_UNIT` | 2.0 down to 0.6 per unit |
| Drill acceptance | `DRILL_RECEIVE_ENERGY` | 100–500 |
| Autotap acceleration | `AUTOTAP_ENERGY` | 1 per extra tap |

The important balancing fact is visible in the simulation: base autotaps are free, and only Flow-enhanced or weapon-augmented extra taps consume energy. The offlining autotap cap prevents infinite paid growth behind the energy-cap boundary.

#### Ore Growth and Limits

| Rule | Constant | Meaning |
|---|---|---|
| Base ore amount | `BASE_TAP_POWER` | Starts at 1 |
| Cascade probability | `LEVEL_BASE_CHANCE` | Level I V, III 10%, IV 4%, V 1.5% |
| Current drill bonus | `DRILL_LEVEL_BONUS` | Adds 15% at the drill’s own level |
| Rare base probability | `RARE_BASE_CHANCE` | 0.12 |
| Resonance boost | `ENHANCER_RESONANCE_PER_LEVEL` | 0.25 of base chance per resonance level |
| Storage cap | `STORAGE_CAPACITY` | 500 to 8,000 |
| Process batch | `PROCESS_BATCH` | 10 per attempt |
| Smelt ratio | `SMELT_RATE` | 10 → 1 |
| Daily full sessions | `DAILY_FULL_SESSIONS` | 2 |
| Daily half sessions | `DAILY_HALF_SESSIONS` | 3 |

#### Enhancement and Drilling

| Rule | Constant | Meaning |
|---|---|---|
| Maximum enhancer level | `MAX_ENHANCER_LEVEL` | 5 |
| Might strength | `ENHANCER_POWER_PER_LEVEL` | 1 per level |
| Precision increase | `ENHANCER_RARE_PER_LEVEL` | 0.02 per level |
| Flow autotap | `ENHANCER_AUTOTAP_PER_LEVEL` | 1 additional tap per second per level |
| Slot unlocks | `SLOT_UNLOCK_DRILL` | Levels 0, 3, 5 |
| Process base chance | `PROCESS_BASE_CHANCE` | 0.12 |
| Per-level process bonus | `PROCESS_CHANCE_PER_LEVEL` | 0.02 |
| Rare process base chance | `PROCESS_RARE_CHANCE` | 0.30 |
| Processor-station bonus | `PROCESS_STATION_CHANCE_PER_LEVEL` | 0.03 per building level |

These constants appear together in three places worth remembering when updating balance: `shared/src/config.ts`, `shared/src/sim/enhancers.ts` for processing, and the client screen builder for display strings.

**Section sources**
- [config.ts:12-201](../../../../shared/src/config.ts#L12-L201)
- [config.ts:202-244](../../../../shared/src/config.ts#L202-L244)
- [enhancers.ts:11-83](../../../../shared/src/sim/enhancers.ts#L11-L83)
- [base.ts:12-110](../../../../shared/src/sim/base.ts#L12-L110)

### Five-Minute Onboarding Translation

| GDD concept | Player instruction | Simulation anchor |
|---|---|---|
| Atomic tap | Open Mine; tap veins; see ore go into quota and stock | `rollTap`, `addDrops` |
| Empty veins | Use radar scan | `scanVein` |
| Quota reward | Accept drill when all colors are complete | `isQuotaComplete`, `syncPendingDrill` |
| Upgrade path | Open Base and read the upgrade map | `upgradeCostFor`, `mapNode` |
| Offline value | Leave autotap running; returns up to two hours; autoprogramming catches up for 24 hours | `OFFLINE_AUTOTAP_CAP_MS`, `AUTO_PROCESS_CATCHUP_MS` |

The tutorial intentionally avoids overwhelming the player with commands or faction economics. Faction and contribution details live under Connection and Profile, matching the `factions` section of `docs/players/faction.md`.

**Section sources**
- [README.md:8-45](../../../../docs/players/README.md#L8-L45)
- [screens.ts:1-80](../../../../apps/client/src/ui/screens.ts#L1-L80)

### Screen Tab Map

| Screen | Purpose | Player-guide section | Simulation or constant |
|---|---|---|---|
| Mine | Veins, radar, quota, accept drill, chips for energy/daily-limit/storage | `docs/players/mining.md` | `VEINS`, `DRILL_BUILD_MS`, `dailyYield`, `STORAGE_CAPACITY` |
| Base | Buildings, radar, autoprocessing, smelting, teleport, upgrade map | `docs/players/base.md` | `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `RADAR_SCAN_COST`, `PROCESS_*` |
| Drill | Equip, remove, fuse enhancers | `docs/players/base.md` | `SLOT_UNLOCK_DRILL`, `mergeEnhancers`, `equipEnhancer` |
| Connection | Contracts, faction orders, contribution, chip-war status | `docs/players/faction.md` | `DAILY_CONTRACT_TARGETS`, `COMMAND_INTERVAL`, `DEPOSIT_WINDOW_MS` |
| Profile | Faction placement, multiplier, weapons, settings | `docs/players/faction.md` | `PLACE_MULTIPLIER`, `FACTION_NAMES`, `WEAPONS` |

**Section sources**
- [README.md:25-45](../../../../docs/players/README.md#L25-L45)
- [base.md:1-114](../../../../docs/players/base.md#L1-L114)
- [faction.md:1-74](../../../../docs/players/faction.md#L1-L74)
- [mining.md:1-94](../../../../docs/players/mining.md#L1-L94)

## Dependency Analysis

```mermaid
graph LR
    Config["shared/src/config.ts"]
    MiningSim["shared/src/sim/mining.ts"]
    VeinSim["shared/src/sim/veins.ts"]
    BaseSim["shared/src/sim/base.ts"]
    EnhancerSim["shared/src/sim/enhancers.ts"]
    Screens["apps/client/src/ui/screens.ts"]

    Config --> MiningSim
    Config --> VeinSim
    Config --> BaseSim
    Config --> EnhancerSim
    MiningSim --> BaseSim
    VeinSim --> BaseSim
    MiningSim --> EnhancerSim
    Config --> Screens
    MiningSim --> Screens
    VeinSim --> Screens
    BaseSim --> Screens
    EnhancerSim --> Screens
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [mining.ts:1-22](../../../../shared/src/sim/mining.ts#L1-L22)
- [veins.ts:1-18](../../../../shared/src/sim/veins.ts#L1-L18)
- [base.ts:1-12](../../../../shared/src/sim/base.ts#L1-L12)
- [enhancers.ts:1-11](../../../../shared/src/sim/enhancers.ts#L1-L11)
- [screens.ts:1-80](../../../../apps/client/src/ui/screens.ts#L1-L80)

### Coupling Notes

- Constants are the shared source of truth. Both simulation and UI import them directly.
- Mining depends on configuration, types, RNG, and enhancer/stat calculations used elsewhere.
- Veins depend on asteroid geometry constants and the daily yield multiplier for rare/large/color chances.
- Base energy simulation consumes autotap rates, storage capacity, daily yield, and vein consumption.
- UI reads configuration names, constants, and helper simulation functions such as `autoTapRate`, `processChance`, `slotCount`, `storageCapacity`, and `storageUsed`.

### Potential Friction Points

| Risk | Reason | Maintenance signal |
|---|---|---|
| Hard-coded copy drift | Numbers displayed in strings can diverge from constants | Prefer importing `AUTOTAP_ENERGY`, `PROCESS_STATION_CHANCE_PER_LEVEL`, and similar constants into tooltips |
| Offlining assumptions | Two-hour autotap cap and 24-hour autocatchup define perceived progress | Change only together with player feedback on overnight gaps |
| Soft daily limit scaling | Third-session penalties change expected session length | Test with `SESSION_TAPS_PER_ENERGY` and reactor capacity changes together |
| Fusion eligibility | Only free, equal-type, equal-level enhancers may merge | Verify `mergeEnhancers` when changing `MAX_ENHANCER_LEVEL` |
| Full storage behavior | Storage full blocks credit and autotap | Keep error messaging near the Mine card so players understand why tapping did nothing |

**Section sources**
- [screens.ts:94-185](../../../../apps/client/src/ui/screens.ts#L94-L185)
- [base.ts:110-157](../../../../shared/src/sim/base.ts#L110-L157)
- [enhancers.ts:44-83](../../../../shared/src/sim/enhancers.ts#L44-L83)

## Performance Considerations

The critical performance concern is the autotap batch loop. A long offline interval computes a bounded number of taps based on elapsed seconds, free rate, paid rate, available energy, and storage remaining. Each iteration calls `consumeAnyVein` and rolls tape results. Two safeguards bound the work:

1. `OFFLINE_AUTOTAP_CAP_MS` caps simulated autotap time to two hours.
2. The loop breaks early when storage fills or veincards disappear.

Secondary concerns include the daily-yield calculation inside the autotap loop, because it recomputes yield based on already-applied tap count. The design accepts this trade-off because yield may change mid-batch, especially near the boundary between full, half, and quarter stages. For very large batches, keep tests covering `applyAutoTaps` edge transitions.

Autoscan uses a `while` loop gated by `radarBlock`, so it stops once energy, vein slots, or available spots are exhausted. No unbounded external request is made there; energy and inventory remain the limits.

## Maintainer Guidance

### How to Update a Number Without Breaking the GDD

1. Identify which GDD claim the number supports.
   - Tap base value, cascade probabilities, and rare probability belong to `docs/gdd/01-core-loop-and-economy.md`, section 4.
   - Session budget belongs to the 10–15 minute cycle.
   - Radar, storage, and autotap costs belong to sections 3.1 and 3.2.
   - Daily contracts and streak bonuses belong to section 1.3 and faction documentation.
2. Edit only `shared/src/config.ts`.
3. Propagate visual copy through UI helpers instead of hard-coding another string.
4. Update the matching player guide if human phrasing now differs from simulation.
5. Add or adjust a test unless a test already exists.

### Pacing Verification Checklist

Before claiming a balance change preserves the intended experience, verify these observed milestones:

- First drill reaches completion within the first few sessions.
- Two full sessions cover the designed full-daily yield.
- The third session is noticeably gentler without blocking progression.
- Autotap feels productive for minutes or short offlines, but does not replace meaningful decisions.
- A level-2 radar reduces friction by allowing autoscan and cheaper scans.
- Enhanced ore production remains meaningful but not dominant over raw tapping.
- Contribution remains a slow accumulation toward weapons and season standing.

### Evidence Hierarchy

Priority order when resolving ambiguity:

1. Playtesting metrics: time to first drill, daily active minutes, autotap usage, vein exhaustion frequency, and late-session churn.
2. Shared constants: they are the actual executable rules.
3. Player guides: they communicate expected behavior.
4. This GDD draft: it states the intended arc.

If observed retention improves after a small reduction in late-session penalties, document the decision in the superpowers balance plan rather than silently rewriting the GDD to match a temporary spike.

### Documentation Updates Required After Common Changes

| Change required updates | Documents needing review |
|---|---|
| `DRILL_BUILD_MS` | GDD section 1.3, `mining.md` drill table |
| `STORAGE_CAPACITY` | `mining.md`, `base.md` storage paragraph |
| `REACTOR_GEN_PER_HOUR` and `REACTOR_CAPACITY` | `mining.md` energy paragraph, `base.md` generator table |
| `DAILY_CONTRACT_TARGETS` | `faction.md` contract table |
| `AUTO_PROCESS_INTERVAL_MIN` | `base.md` autoprocessing paragraph |
| `COMMAND_INTERVAL_MIN` | `faction.md` command refresh paragraph |
| `PLACE_MULTIPLIER` and season thresholds | `faction.md` season section |

**Section sources**
- [base.ts:110-157](../../../../shared/src/sim/base.ts#L110-L157)
- [veins.ts:149-161](../../../../shared/src/sim/veins.ts#L149-L161)
- [config.ts:105-244](../../../../shared/src/config.ts#L105-L244)

## Conclusion

Novus-9’s core loop is intentionally narrow: one principal verb supported by radar planning, quota-driven drill progression, energy budgeting, and enhancement collection. That simplicity makes the system easier to balance and easier to explain.

The strongest maintenance discipline is one-directional knowledge flow:

- Design documents describe the intended loop, curves, and audience motivation.
- `shared/src/config.ts` holds executable constants.
- `shared/src/sim/*` implements the resulting behavior.
- Player guides translate rules into human decisions.
- Client screens render affordances and explanations tied back to constants.

When maintainers change pacing or numbers, they should treat observation as evidence, constants as authority, tests as safety, and documentation as the shared promise shown to the player. This keeps the GDD aligned with what Novus-9 actually does rather than with an outdated statement of intent.