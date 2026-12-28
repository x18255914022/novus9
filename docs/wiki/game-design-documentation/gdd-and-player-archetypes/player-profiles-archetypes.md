---
title: "Player Profiles and Archetypes"
source: qoder-repowiki
slug: "player-profiles-archetypes"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gdd-and-player-archetypes"
---
# Player Profiles and Archetypes

<cite>
**Referenced Files in This Document**  
- [README.md](../../../../docs/players/README.md)
- [mining.md](../../../../docs/players/mining.md)
- [base.md](../../../../docs/players/base.md)
- [faction.md](../../../../docs/players/faction.md)
- [config.ts](../../../../shared/src/config.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [nav.ts](../../../../apps/client/src/ui/nav.ts)
- [tabs.ts](../../../../apps/client/src/ui/tabs.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Five-Minute Onboarding Flow](#five-minute-onboarding-flow)
3. [Screen and Tab Map](#screen-and-tab-map)
4. [Daily Rhythm](#daily-rhythm)
5. [Veins, Radar, and Tap System](#veins-radar-and-tap-system)
6. [Quota Tables, Lifetime Counts, and Drill Acceptance](#quota-tables-lifetime-counts-and-drill-acceptance)
7. [Daily-Limit Chips](#daily-limit-chips)
8. [Energy, Reactor Curve, and Storage Limits](#energy-reactor-curve-and-storage-limits)
9. [Base Subsystem](#base-subsystem)
10. [Faction, Daily Contracts, Pot, and Desant](#faction-daily-contracts-pot-and-desant)
11. [Player Segmentation and Design Intent](#player-segmentation-and-design-intent)
12. [Traceability Reference](#traceability-reference)

## Introduction

Novus-9 is a background-running asteroid mining game: players tap veins, fill lifetime ore quotas, buy drills through a teleport gate, upgrade their base, assign enhancers to drill slots, and cooperate with a faction to fill the season pot before daily chip-wars close the window. The authoritative player-facing rules live in the `docs/players` guides; the same numbers are enforced by shared constants in `shared/src/config.ts`, verified by simulation functions in `shared/src/sim/*`, and rendered into HUD panels, nav tabs, screens, and layout components under `apps/client/src/ui`.

This document translates those rules into playable guidance while cross-referencing every rule back to its constant and to the client screen that exposes it, so writers and QA can trace a player-facing claim to source code and back again.

| Player claim | Authoritative source | Client screen that shows it |
|---|---|---|
| Five-minute onboarding flow | [README.md](../../../../docs/players/README.md) | Mine HUD → Drill slot screen → Base Main/Automation/Map tabs |
| Quota tables for four main colors plus rare | [config.ts QUOTA_BY_LEVEL](../../../../shared/src/config.ts) | Mine quota rows |
| Level II–V level chance cascade | [config.ts LEVEL_BASE_CHANCE and DRILL_LEVEL_BONUS](../../../../shared/src/config.ts) | Mine level chance display |
| Autotap session share and energy curve | [config.ts REACTOR_* arrays](../../../../shared/src/config.ts) | Base Automation panel |
| Storage limits gating autotap | [config.ts STORAGE_CAPACITY](../../../../shared/src/config.ts) | Mine stock block |
| Every building cost ladder and build time | [config.ts STRUCTURE_UPGRADE_COSTS and STRUCTURE_BUILD_MS](../../../../shared/src/config.ts) | Base Scene card + Base Map view |
| Enhancer type→color mapping and slots | [config.ts ENHANCER_BY_COLOR and SLOT_UNLOCK_DRILL](../../../../shared/src/config.ts) | Drill tab |
| Daily contract targets and streak rewards | [faction.md](../../../../docs/players/faction.md) | Comms tab |
| Command target-type ranges | [config.ts COMMAND_TARGET_RANGE](../../../../shared/src/config.ts) | Comms tab |
| Contribution rate and weapon prices | [config.ts CONTRIBUTION_RATE and WEAPONS](../../../../shared/src/config.ts) | Profile tab |
| Deposit window, season start/end, Place multipliers | [config.ts DEPOSIT_WINDOW_MS, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, PLACE_MULTIPLIER](../../../../shared/src/config.ts) | Profile Desant view |
| Megavein spawn chance and TTL | [config.ts MEGA_VEIN_SPAWN_CHANCE, MEGA_VEIN_MIN_TAPS, MEGA_VEIN_MAX_TAPS, MEGA_VEIN_HP, MEGA_VEIN_TTL_MS](../../../../shared/src/config.ts) | Mine megavein overlay |

## Five-Minute Onboarding Flow

The first session begins on the Mine screen. Two starting veins hold ten taps each, and the bottom quota panel reads “Руда I · бур 0.” Tapping adds ore to both the lifetime mined count and the on-hand stock. When veins run out, the Radar option costs 20 energy per scan. Filling all four basic colors and 50 rare completes Quota I and reveals the Accept Drill button. Buying the next drill costs 100 energy and requires 15 minutes of installation time; completing it opens the next ore level.

The onboarding then directs players to inspect Base for building upgrades, autoprocess controls, and the teleport deposit card, and to open the Drill screen, where slots and enhancers are managed.

| Step | Player action | Rule or constant | Display location |
|---|---|---|---|
| 1 | Open game on Mine screen | `STARTING_VEIN_COUNT = 2`; simulation initializes two ten-tap veins | Mine HUD |
| 2 | Tap veins until exhausted | 6–14 taps per normal vein | Vein overlay |
| 3 | Run Radar when out of veins | 20 energy per scan | Mine HUD Radar button |
| 4 | Fill 100 red/blue/green/black + 50 rare | Quota I row | Bottom quota panel |
| 5 | Accept drill | `DRILL_RECEIVE_ENERGY[1] = 100`, `DRILL_BUILD_MS[1] = 15 * 60_000` | Drill acceptance prompt |
| 6 | Inspect Base tabs | Three independent Base views | Base tab → scenes, automation, map |
| 7 | Assign enhancers | Slot gates `[0, 3, 5]` | Drill tab |

The Mine HUD is also responsible for the early hints: when the first five units of ore have not been mined yet, it shows “Тапайте по жилам — руда идёт в квоту”; when veins are empty, it shows “Жил нет — запустите радар”. Both disappear automatically as the state changes.

**Section sources**
- [README.md:1-45](../../../../docs/players/README.md#L1-L45)
- [mining.md:1-94](../../../../docs/players/mining.md#L1-L94)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

## Screen and Tab Map

Navigation is declared as five identifiers in the `TABS` array—Mine, Base, Drill, Comms, Profile—and implemented in `nav.ts`, which renders them, tracks the currently active tab, and re-renders the visible screen on server-driven refreshes without closing an open selection list.

| Screen | Tabs and panels | Primary responsibility | Constant-backed feature |
|---|---|---|---|
| **Mine** | Vein tapping, Radar scan, quota progress, drill acceptance, chips Energy / Limit / Storage | Generate drops, consume veins, show lifetime progress | `QUOTA_BY_LEVEL`, `RARE_BASE_CHANCE`, `LEVEL_BASE_CHANCE`, `STORAGE_CAPACITY`, `DRILL_RECEIVE_ENERGY`, `OFFLINE_AUTOTAP_CAP_MS` |
| **Base** | Buildings (Main), Radar/Station/Teleport (Main), Autotap/Autoscan (Automation), Upgrade summary (Map) | Build, scan, teleport, automate | `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `RADAR_SCAN_COST`, `PROCESS_BATCH`, `TELEPORT_MAX_SEND` |
| **Drill** | Slots, equip, unequip, merge | Configure enhancer loadout | `ENHANCER_BY_COLOR`, `SLOT_UNLOCK_DRILL`, `MAX_ENHANCER_LEVEL` |
| **Comms** | Daily contracts and faction orders | Complete daily and order targets | `COMMAND_TTL_MS`, `COMMAND_REWARD_CONTRIBUTION_RATE`, `COMMAND_REWARD_ENERGY`, `CONTRIBUTION_RATE` |
| **Profile** | Faction, contribution, faction weapons, settings, Desant entry | Compare stats, purchase equipment, track season | `FACTIONS`, `WEAPONS`, `PLACE_MULTIPLIER`, `SEASON_DRILL5_TARGET` |

The Mine tab bypasses the standard panel rendering because tapping happens directly on the scene; everything else renders inside a panel and refreshes automatically when the store emits a `refresh` or `flush` event. The Desant entry opens on top of Profile and keeps Profile highlighted rather than replacing it, because `desant` is mapped to `profile` for the active-button state even though its tab identifier is distinct.

```mermaid
flowchart LR
    Nav["Bottom nav<br/>Mine · Base · Drill · Comms · Profile"] --> Mine["Mine:<br/>taps, radar, quota, drill chips"]
    Nav --> Base["Base:<br/>buildings, radar, station, teleport"]
    Nav --> Drill["Drill:<br/>slots, equip, unequip, merge"]
    Nav --> Comm["Comms:<br/>daily contracts, faction orders"]
    Nav --> Profile["Profile:<br/>faction, contribution, weapons,<br/>settings, Desant"]
```

**Diagram sources**
- [nav.ts:1-63](../../../../apps/client/src/ui/nav.ts#L1-L63)
- [tabs.ts:1-34](../../../../apps/client/src/ui/tabs.ts#L1-L34)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)

**Section sources**
- [nav.ts:1-63](../../../../apps/client/src/ui/nav.ts#L1-L63)
- [tabs.ts:1-34](../../../../apps/client/src/ui/tabs.ts#L1-L34)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)

## Daily Rhythm

The documented rhythm is intentionally short: visit 2–3 times a day for 10–15 minutes. Energy fills continuously according to reactor output and capacity, which the overview describes as roughly 25 hours. The `REACTOR_GEN_PER_HOUR` and `REACTOR_CAPACITY` arrays define exact production and size curves across levels 1–5; `accrueEnergy` computes accumulation and clamps to `energyCapacity(player)`; and the session boundary is derived from `REACTOR_CAPACITY / REACTOR_SESSION_SHARE`, where `REACTOR_SESSION_SHARE = 5` makes one session equal exactly five hours of reactor generation.

Background play supports three different backfill windows:

| Feature | Backfill limit | Behavior when inactive |
|---|---:|---|
| Autotap | 2 hours | Continues consuming veins and producing ore within free and paid autotap budgets |
| Offline autotap accounting | 2 hours | Applied only up to `OFFLINE_AUTOTAP_CAP_MS = 2 * 3600 * 1000` ms |
| Auto-process catch-up | 24 hours | Processor attempts scheduled turns during missed time |
| Day reset | 00:00 UTC (03:00 MSK) | Refreshes daily contracts, daily counters, and the soft daily limit |

Autotap itself runs at `BASE_AUTOTAP_RATE = 1` tap per second by default. Each additional speed unit provided by Flow enhancers or weapons consumes `AUTOTAP_ENERGY = 1` energy per extra tap. If no veins remain or storage is full, autotap stops immediately, and the Mine HUD marks the status as “· авто-тап стоит” instead of pretending to work.

**Section sources**
- [README.md:1-45](../../../../docs/players/README.md#L1-L45)
- [mining.md:1-94](../../../../docs/players/mining.md#L1-L94)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

## Veins, Radar, and Tap System

Veins form the central interaction. Up to three exist simultaneously, constrained by `MAX_VEINS` used in the radar block message and the `Жилы: …/${MAX_VEINS}` HUD label. Normal veins require 6–14 taps; large veins have a 10% chance and require 30–50 taps; colored veins appear with a 12% chance and force their color and advance one ore level. Large and colored properties never stack. A Radar scan costs `RADAR_SCAN_COST[0] = 20` energy, or `RADAR_SCAN_COST[1] = 10` after the Radar reaches level 2.

A single manual tap produces one base-unit of ore plus random base color and has a base `RARE_BASE_CHANCE = 0.12` chance of also producing rare ore. The level cascade starts from the highest available level and works downward, using `LEVEL_BASE_CHANCE`, then applying `DRILL_LEVEL_BONUS = 0.15` for the drill’s current level, then multiplying the drill+1 tier by resonance. Current drill levels II–V keep falling at their base chance plus 15%; everything else becomes Level I.

Megaveins are distinct high-value events. They spawn manually at `MEGA_VEIN_SPAWN_CHANCE = 0.002` (approximately once per 500 taps), last `MEGA_VEIN_TTL_MS = 60_000`, yield between `MEGA_VEIN_MIN_TAPS = 5` and `MEGA_VEIN_MAX_TAPS = 15` hits, disappear after `MEGA_VEIN_HP = 5` misses, drop `1 + drill` units of each base color at the next ore level, exclude rare drops, and respond only to manual taps.

```mermaid
flowchart TD
    Start(["Tap or autotap"]) --> IsVein{"Colored vein?"}
    IsVein -->|"Yes"| ForcedLevel["Use drill + 1<br/>forced base color"]
    IsVein -->|"No"| Cascade["Roll from drill + 1 down"]
    Cascade --> ApplyBaseChance["Apply LEVEL_BASE_CHANCE"]
    ApplyBaseChance --> DrillLevel{"Level equals current drill?"}
    DrillLevel -->|"Yes"| AddBonus["Add DRILL_LEVEL_BONUS"]
    DrillLevel -->|"No"| NextCheck["Check next lower level"]
    AddBonus --> NextCheck
    NextCheck --> BaseColor["Pick random base color"]
    ForcedLevel --> DropBase["Drop drill + 1 ore × tap power"]
    BaseColor --> CheckRare["Multiply RARE_BASE_CHANCE by daily step"]
    CheckRare --> HitStorage{"Storage free?"}
    HitStorage -->|"No"| StopCount{"Return zero credited drops"}
    HitStorage -->|"Yes"| CreditDrops["Write lifetime mined and stock"]
    StopCount --> End(["Done"])
    CreditDrops --> End
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

### Quota Tables and Lifetime Counts

Quota progress compares `state.mined` against `QUOTA_BY_LEVEL` for the four base colors and rare ore. Overmined amounts are capped per row before being displayed, so excess mining cannot inflate the quota bar. Lifetime mined counts are written before any downstream storage or processing consumption subtracts stock, which means quotas are total lifetime values unaffected by construction, smelting, processing, or teleport deliveries.

| Ore level | Red / Blue / Green / Black | Rare | Total |
|---|---:|---:|---:|
| I | 100 | 50 | 450 |
| II | 250 | 125 | 1 125 |
| III | 600 | 300 | 2 700 |
| IV | 1 400 | 700 | 6 300 |
| V | 2 500 | 1 250 | 11 250 |

Completing all rows marks the next drill as pending. The accept button, energy cost, and elapsed-time cost are driven by:

| New drill | `DRILL_RECEIVE_ENERGY[n]` | `DRILL_BUILD_MS[n]` |
|---|---:|---:|
| 1 | 100 | 15 min |
| 2 | 200 | 2 h |
| 3 | 300 | 8 h |
| 4 | 400 | 24 h |
| 5 | 500 | 36 h |

The accepted drill remains installed offline. While installation is running, the button shows “Установка бура · <remaining>” and rejects accepting the next drill until the timer expires.

#### Daily-Limit Chips

The Limit chip reports `dailyYield(player) * 100`, rounded to an integer percentage. The underlying multiplier is computed from `REACTOR_CAPACITY / REACTOR_SESSION_SHARE`, giving one session of five hours of reactor generation; the threshold moves forward as `sessionEnergy` accumulates. The stages affect non-basic-drop opportunities rather than basic ore:

| Session range for current reactor session | Multiplier effect |
|---|---|
| First 2 sessions | 100% baseline |
| Sessions 2–3 | 0.5× rare, colored-vein, and large-vein chances |
| After 3 sessions | 0.25× rare, colored-vein, and large-vein chances |

Basic ore still drops and there is no absolute hard cap preventing further play. Because autotap batches can cross thresholds mid-batch, the calculation uses taps already counted inside the same batch instead of an initially snapshot value.

#### Energy and Storage Limits

Energy growth uses `REACTOR_GEN_PER_HOUR` and `REACTOR_CAPACITY`:

| Reactor level | Generation per hour | Capacity |
|---|---:|---:|
| 1 | 240 | 6 000 |
| 2 | 320 | 8 000 |
| 3 | 400 | 10 000 |
| 4 | 500 | 12 500 |
| 5 | 600 | 15 000 |

Storage grows through the Storage structure according to `STORAGE_CAPACITY = [0, 500, 1000, 2000, 4000, 8000]`. The storage rule is strict:

- Full storage returns zero credited drops instead of adding anything.
- Autotap breaks its loop as soon as `storageUsed(next) >= storageCapacity(next)`.
- The Mine HUD prints “Хранилище полно — добыча стоит”.
- Ores spendable for construction, processing, and teleport reduce storage usage, which is why upgrading Storage and clearing stock must remain part of routine maintenance.

```mermaid
flowchart TD
    MineTap(["Manual or autotap"]) --> ComputeDrop["Compute base and rare drops"]
    ComputeDrop --> FreeSpace["Calculate free storage space"]
    FreeSpace --> Enough{"Free space > 0?"}
    Enough -->|"No"| NoCredit["Return zero credited drops"]
    Enough -->|"Yes"| WriteMined["Increment lifetime mined counter"]
    WriteMined --> WriteStock["Add units to inventory stock"]
    WriteStock --> UpdateUI["Update quota, stock block, chips"]
    NoCredit --> UpdateUI
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

**Section sources**
- [mining.md:1-94](../../../../docs/players/mining.md#L1-L94)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

## Base Subsystem

The Base tab has three independent views declared in the renderer: Scene (buildings, radar, station, teleport), Automation (autotap and autoscan toggles), and Map (all structures with cost and effect summaries).

### Building Types and Cost Ladder

Every structure follows the same primary-and-optional-secondary cost progression encoded in `STRUCTURE_UPGRADE_COSTS`:

| Step | Primary ore | Secondary ore |
|---|---|---|
| 1 → 2 | 100 + level 1 | None |
| 2 → 3 | 200 + level 2 | 50 + level 1 |
| 3 → 4 | 400 + level 3 | 100 + level 2 |
| 4 → 5 | 600 + level 4 | 200 + level 3 |

Primary ore matches the structure’s `STRUCTURE_COLOR`; secondary ore maps from `STRUCTURE_SECONDARY_COLOR`. The complete mapping is:

| Structure | Assigned primary color | Secondary color | Max level |
|---|---|---|---:|
| Storage | black | red | 5 |
| Reactor | blue | green | 5 |
| Comm station | green | black | 5 |
| Teleport | red | blue | 5 |
| Processor – Auto | rare | red | 5 |
| Processor – Smelt | rare | red | 4 |

Build timings use `STRUCTURE_BUILD_MS`:

| Target level | Duration |
|---|---:|
| 2 | 15 min |
| 3 | 1 h |
| 4 | 4 h |
| 5 | 12 h |

A building takes exactly one timer. While building, the card displays remaining duration and rejects duplicate upgrades. Builds complete offline.

### Radar and Level 2 Unlock

Radar level 1 scans cost `RADAR_SCAN_COST[0] = 20` energy. Level 2 costs 20 rare ore at level 1, has no timer, halves the scan cost to `RADAR_SCAN_COST[1] = 10`, and unlocks autoscan via `RADAR_AUTO_SCAN_LEVEL`. The Base Map view includes the Radar node separately because it shares structure-style placement while owning a separate upgrade path.

### Automation Settings

Automation exposes two toggles:

| Toggle | Gate | Behavior |
|---|---|---|
| Autotap | Enabled when `autoTapRate(player) > 0` | One free tap per second; extra speed from Flow or weapon costs `AUTOTAP_ENERGY` per extra tap |
| Autoscan | Requires Radar ≥ level 2 | Repeats Radar scans while energy, vein capacity, and total vein count allow |

If Flow provides zero extra speed, autotap still offers the free `BASE_AUTOTAP_RATE` tap, but nothing would be enhanced beyond the default rate. Offline autotap computes elapsed time capped at `OFFLINE_AUTOTAP_CAP_MS`, converts wanted taps into free and paid tiers, and respects storage emptiness and vein consumption for each iteration.

### Station Processing Branches

Both processor branches sit behind the same structure-level machinery but have different maximum levels and semantics:

| Branch | Levels | Purpose |
|---|---:|---|
| Auto-processing | 1–5 | Increases enhancer drop chance and reduces attempt interval |
| Smelting | 1–4 | Opens conversion steps |

Auto-processing attempts process `PROCESS_BATCH = 10` ores of one selected level and color into either a failed attempt or an enhancer. Failure still spends 10 units and increases processed counters. For regular colors the probability formula is `PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * ore_level + PROCESS_STATION_CHANCE_PER_LEVEL * auto_station_level`. For rare ore the probability switches to `PROCESS_RARE_CHANCE + PROCESS_STATION_CHANCE_PER_LEVEL * auto_station_level`, and a successful result is a randomly chosen level-2 enhancer type.

Smelting is a 10-to-1, costless conversion along the chain +N → +(N+1). Unlike normal processing, converted ore does not feed quotas or processed counters. The smallest available +N→+(N+1) step based on current smelt level is shown by the client.

| Smelt level | Available step |
|---|---|
| 1 | +1 → +2 |
| 2 | +2 → +3 |
| 3 | +3 → +4 |
| 4 | +4 → +5 |

### Enhancer Type-to-Color Mapping

Enhancer types are derived from ore color through `ENHANCER_BY_COLOR`:

| Enhancer type | Source ore | Level-1 effect |
|---|---|---|
| Might | red | +1 tap power |
| Precision | blue | +2% rare chance |
| Flow | green | +1 autotap per second; extra speed costs energy |
| Resonance | black | +25% base next-level chance per enhancer level |
| Rare | rare | Random enhancer at level 2 |

Enhancers occupy slots revealed by `SLOT_UNLOCK_DRILL = [0, 3, 5]`. Equip validation prevents conflicts, refuses duplicate active types in different slots, and accepts empty-slot merges only when both copies share type, level, and are below `MAX_ENHANCER_LEVEL`. Unequipping is required before merging equipped enhancers.

```mermaid
flowchart TD
    HaveEnhancers["Two enhancer items"] --> MatchType{"Same type?"}
    MatchType -->|"No"| Reject["Reject merge"]
    MatchType -->|"Yes"| MatchLevel{"Same level?"}
    MatchLevel -->|"No"| Reject
    MatchLevel -->|"Yes"| AtMax{"At MAX_ENHANCER_LEVEL?"}
    AtMax -->|"Yes"| Reject
    AtMax -->|"No"| BothEmpty{"Both unassigned?"}
    BothEmpty -->|"No"| Reject
    BothEmpty -->|"Yes"| Promote["Remove source,<br/>promote target by one level"]
    Reject --> End(["State unchanged"])
    Promote --> End
```

**Diagram sources**
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

**Section sources**
- [base.md:1-114](../../../../docs/players/base.md#L1-L114)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [tabs.ts:1-34](../../../../apps/client/src/ui/tabs.ts#L1-L34)

## Faction, Daily Contracts, Pot, and Desant

Daily contracts reset with the daily cycle beginning at 00:00 UTC (03:00 MSK). The table specifies three targets and three separate rewards, with stacking bonuses when all three are collected and a special reward at every seventh consecutive day.

| Contract | Progression shape | Reward |
|---|---|---|
| Mine | Escalates from 500 to 4 000 | +150 energy |
| Process | Escalates from 100 to 450 | Rare ore matching current quota level |
| Command or deposit | Fixed at 300 delivered commands or orders | +10 contribution |

Collecting all three gives +300 energy, extends the day series when applicable, and resets stale rewards at day boundaries. The seven-day series additionally grants +30 rare ore and +30 contribution. Unclaimed daily rewards expire at day reset.

Faction orders differ from contracts in supply, lifetime, gating cost, and scope:

| Parameter | Value |
|---|---|
| Command window length | `COMMAND_TTL_MS = 12 * 3600 * 1000` ms |
| Slot count | `COMM_SLOTS` indexed 0–5, i.e. 1–5 depending on Comm station level |
| Spawn interval | `COMM_INTERVAL_MIN = [0, 30, 20, 15, 10, 5]` minutes |
| Accept cost | `COMMAND_ENERGY_COST = 20` energy |
| Target types | `COMMAND_TARGET_RANGE`: mine 50–300, mineRare 5–25, process 50–200, deposit 100–500 |
| Reward shape | contribution from `COMMAND_REWARD_CONTRIBUTION_RATE = [0.1, 0.4]` plus energy from `COMMAND_REWARD_ENERGY = [50, 300]`, minimum contribution `MIN_COMMAND_REWARD_CONTRIBUTION = 1` |

Only accepted-order progress contributes toward the contract target, and collecting completed orders counts toward the “command or deposit” contract row.

Contribution originates from several sources:

- Teleporting ore during the deposit window
- Completed orders
- The daily “command or deposit” contract
- Every seventh consecutive day

Each deposited unit yields `CONTRIBUTION_RATE = 0.1` contribution rounded down to a floor of `MIN_CONTRIBUTION_PER_SEND = 1`. Faction weapons come from `WEAPONS`, grouped by faction (`FACTIONS = ['crystal', 'vortex', 'shadow']`) and priced 100, 300, and 800 points respectively:

| Price | Effect |
|---:|---|
| 100 | +1 tap power |
| 300 | +5% rare chance |
| 800 | +2 autotap per second; acceleration costs energy |

Pot deposits are gated by a three-hour window opening before chip-war defined by `DEPOSIT_WINDOW_MS = 3 * 3600 * 1000`. Chip-war itself occurs at `CHIPWAR_HOUR_UTC = 17`, `CHIPWAR_MINUTE_UTC = 0`, closes the deposit window by converting that day’s pot into the seasonal score, and resets the pot. Season placement determines the second-game resource multiplier:

| Placement | `PLACE_MULTIPLIER[i]` |
|---|---|
| 1st | 1.5 |
| 2nd | 1.2 |
| 3rd | 1.0 |

Season start occurs at the first chip-war. Before that moment, faction places are undefined and the Desant token is not issued. A season ends when every faction reaches `SEASON_DRILL5_TARGET = 500` players with drill 5, or after `SEASON_MAX_DAYS = 60` from start. The Desant screen on Profile shows faction place, multiplier, gap, drill-5 progress, token status, and the second-game link once unlocked.

```mermaid
sequenceDiagram
    participant Day as "Day boundary 00:00 UTC"
    participant Comms as "Comms tab"
    participant OrderService as "Order generator"
    participant Pot as "Faction pot"
    participant ChipWar as "Chip-war 17:00 UTC"
    participant Profile as "Profile Desant"

    Day->>Comms: Reset contracts and daily counters
    Comms->>OrderService: Begin new COMM_INTERVAL_MIN intervals
    OrderService-->>Comms: New command with COMMAND_TTL_MS lifetime
    participant User as "Player"
    User->>Pot: Send ore via teleport during DEPOSIT_WINDOW_MS
    Pot-->>User: Add CONTRIBUTION_RATE floor MIN_CONTRIBUTION_PER_SEND
    ChipWar->>Pot: Convert pot to season score
    Pot-->>Profile: Publish ranking and final token state
```

**Diagram sources**
- [faction.md:1-74](../../../../docs/players/faction.md#L1-L74)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

**Section sources**
- [faction.md:1-74](../../../../docs/players/faction.md#L1-L74)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)

## Player Segmentation and Design Intent

BARTL segmentation explains which systems matter to which audience members and, critically, what was deliberately left out.

| Segment | Engaged surface | Deliberate constraint |
|---|---|---|
| Achievers | Quotas, drills, enhancer collection | Progression is paced by energy, storage, and build timers rather than combat dominance |
| Socializers | Comms, pots, chip-war, Desant | Cooperation is additive contribution, not direct player-versus-player targeting |
| Killers | Chip-war, season ranking | Pure PvP verbs are absent; influence is mediated through faction pot placement |
| Explorers | Random scans, colored veins, megaveins, enhancer outcomes | Discovery is randomized and bounded rather than fully explorable |

The resulting UX exposes a single dominant verb — tapping — and builds deeper systems around it rather than surrounding it with complex controls. That keeps the onboarding flow short, keeps autotap readable, and makes every advanced subsystem traceable back to one balance file. Writers should treat `shared/src/config.ts` as the binding reference whenever a player-facing number changes; QA should verify the same number in `shared/src/sim/*`, the relevant Base or Mine card, and the corresponding navigation tab.

## Traceability Reference

Every player-facing claim in this page should resolve to a line in one of these artifacts.

| Claim | Documentation | Constant | Simulation function | Client component |
|---|---|---|---|---|
| Two starting veins | [README.md](../../../../docs/players/README.md) | `STARTING_VEIN_COUNT` | Initialization | Mine scene |
| Vein sizes and chance cascade | [mining.md](../../../../docs/players/mining.md) | `LEVEL_BASE_CHANCE`, `RARE_BASE_CHANCE`, `DRILL_LEVEL_BONUS` | Mining sim | Mine HUD |
| Megavein chance, TTL, taps, HP | [mining.md](../../../../docs/players/mining.md) | `MEGA_VEIN_SPAWN_CHANCE`, `MEGA_VEIN_MIN_TAPS`, `MEGA_VEIN_MAX_TAPS`, `MEGA_VEIN_TTL_MS`, `MEGA_VEIN_HP` | Mining sim | Mine megavein overlay |
| Quota rows | [mining.md](../../../../docs/players/mining.md) | `QUOTA_BY_LEVEL` | Mining sim | Mine quota rows |
| Lifetime-mined-first ordering | [mining.md](../../../../docs/players/mining.md) | `QUOTA_BY_LEVEL` | `addOre` | Mine HUD |
| Drill energy and install times | [mining.md](../../../../docs/players/mining.md) | `DRILL_RECEIVE_ENERGY`, `DRILL_BUILD_MS` | Base sim | Mine drill acceptance button |
| Limit chip stages | [mining.md](../../../../docs/players/mining.md) | `REACTOR_*`, `REACTOR_SESSION_SHARE` | `dailyYield`, `energyCapacity` | `hud.ts` chips |
| Autotap rates, budget, blocks | [mining.md](../../../../docs/players/mining.md), [base.md](../../../../docs/players/base.md) | `BASE_AUTOTAP_RATE`, `AUTOTAP_ENERGY`, `OFFLINE_AUTOTAP_CAP_MS` | Base sim | Mine autotap mark, Base Automation |
| Storage growth | [mining.md](../../../../docs/players/mining.md) | `STORAGE_CAPACITY` | Base sim | Mine stock block |
| Radar cost at levels 1 and 2 | [base.md](../../../../docs/players/base.md) | `RADAR_SCAN_COST`, `RADAR_AUTO_SCAN_LEVEL` | Radar logic | Mine HUD, Base Map |
| Structure cost ladder and max levels | [base.md](../../../../docs/players/base.md) | `STRUCTURE_UPGRADE_COSTS`, `MAX_BUILD_LEVEL` | Base sim | Base Scene card, Base Map |
| Build durations | [base.md](../../../../docs/players/base.md) | `STRUCTURE_BUILD_MS` | Base sim | Base build timer UI |
| Auto-process probabilities and batch | [base.md](../../../../docs/players/base.md) | `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL`, `PROCESS_RARE_CHANCE`, `PROCESS_BATCH`, `PROCESS_STATION_CHANCE_PER_LEVEL` | Base sim | Base Auto/Smelt cards |
| Smelt steps | [base.md](../../../../docs/players/base.md) | `MAX_BUILD_LEVEL['processor-smelt']` | Base sim | Base Smelt card |
| Enhancer types and slots | [base.md](../../../../docs/players/base.md) | `ENHANCER_BY_COLOR`, `SLOT_UNLOCK_DRILL`, `MAX_ENHANCER_LEVEL` | Enhancer sim | Drill screen |
| Daily contracts | [faction.md](../../../../docs/players/faction.md) | Daily contract definitions applied by the server | Server contract engine | Comms tab |
| Command supply and TTL | [faction.md](../../../../docs/players/faction.md) | `COMM_SLOTS`, `COMM_INTERVAL_MIN`, `COMMAND_TTL_MS` | Command generator | Comms tab |
| Command target ranges | [faction.md](../../../../docs/players/faction.md) | `COMMAND_TARGET_RANGE` | Command generator | Comms tab |
| Contribution rate and weapon prices | [faction.md](../../../../docs/players/faction.md) | `CONTRIBUTION_RATE`, `WEAPONS` | Base sim | Profile tab |
| Deposit window and chip-war timing | [faction.md](../../../../docs/players/faction.md) | `DEPOSIT_WINDOW_MS`, `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC` | Server scheduler | Profile Desant |
| Season conditions and Place multipliers | [faction.md](../../../../docs/players/faction.md) | `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `PLACE_MULTIPLIER` | Season engine | Profile Desant |
| Navigation and tabs | [README.md](../../../../docs/players/README.md) | — | — | `TABS`, `nav.ts` |

**Section sources**
- [README.md:1-45](../../../../docs/players/README.md#L1-L45)
- [mining.md:1-94](../../../../docs/players/mining.md#L1-L94)
- [base.md:1-114](../../../../docs/players/base.md#L1-L114)
- [faction.md:1-74](../../../../docs/players/faction.md#L1-L74)
- [config.ts:1-244](../../../../shared/src/config.ts#L1-L244)
- [hud.ts:1-120](../../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../../apps/client/src/ui/nav.ts#L1-L63)
- [tabs.ts:1-34](../../../../apps/client/src/ui/tabs.ts#L1-L34)