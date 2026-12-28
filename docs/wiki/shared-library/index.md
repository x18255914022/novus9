---
title: "Shared Library: Single Source of Truth"
source: qoder-repowiki
slug: "shared-library"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Shared Library: Single Source of Truth

<cite>
**Referenced Files in This Document**
- [package.json](../../../shared/package.json)
- [index.ts](../../../shared/src/index.ts)
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [palette.ts](../../../shared/src/palette.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [processor.ts](../../../shared/src/sim/processor.ts)
- [enhancers.ts](../../../shared/src/sim/enhancers.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [timers.ts](../../../shared/src/sim/timers.ts)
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

The `@novus/shared` npm package is the single source of truth for every balance number, TypeScript type, and color consumed by both the browser game and the Node.js server. Nothing on either side re-derives a quota, odds ratio, drop amount, or hex code locally — everything resolves through this package. That design has one consequence: duplicating those values on the client or server side is forbidden, because identical literals drift apart at runtime and the resulting bugs become impossible to catch.

The package organizes its surface into three layers:

- **Domain model** (`types.ts`) — interfaces describing the persistent player document plus helper primitives (`OreColor`, `CommandKind`, `EnhancerType`, etc.).
- **Constants** (`config.ts`, `palette.ts`) — balance tables (odds, quotas, capacities, costs) and the design-system color maps consumed by both CSS custom properties and Phaser canvas draws.
- **Pure simulation logic** (`sim/*`) — functions that take a `PlayerState` (plus an `Rng` and/or a `now` timestamp) and return either a new `PlayerState` or a result object pairing one with supplementary data. None of them touch `Date.now()`, any network socket, or the file system, and none mutate their input argument.

Because both the client and server import the same compiled package, changing a number changes exactly one place. The barrel file `shared/src/index.ts` re-exports everything consumers need, so callers resolve the package entry point rather than internal paths such as `../src/config`. This page documents the barrel, the domain model, the constants, the palette, the RNG, the state factory, and each sim module; see the sibling subpages under `docs/wiki/shared-library/` for the deeper per-topic treatments (W009–W015).

## Project Structure

```mermaid
graph TB
    subgraph "@novus/shared"
        IDX["src/index.ts<br/>barrel exports"]
        AST["src/asteroid.ts<br/>node/crater layout"]
        subgraph "Model layer"
            TYPES["src/types.ts<br/>PlayerState and shapes"]
            CONFIG["src/config.ts<br/>balance constants"]
            PALETTE["src/palette.ts<br/>UI_COLORS / ORE_HEX"]
            RNG["src/rng.ts<br/>mulberry32"]
        end
        subgraph "Simulation layer"
            STATE["sim/state.ts<br/>createPlayerState"]
            MINING["sim/mining.ts<br/>rollTap / storageCapacity"]
            BASE["sim/base.ts<br/>energy / applyAutoTaps"]
            ENH["sim/enhancers.ts<br/>processOre / mergeEnhancers"]
            CMD["sim/commands.ts<br/>acceptCommand / generateCommand"]
            MEGA["sim/megavein.ts<br/>rollMegaVein / applyMegaHit"]
            VEINS["sim/veins.ts<br/>scanVein / consumeAnyVein"]
            TIMERS["sim/timers.ts<br/>startBuild / completeTimers"]
            PROC["sim/processor.ts<br/>smelt / runAutoProcess"]
            DAILY["sim/daily.ts<br/>dailyYield / claimDailyContract"]
        end
    end

    IDX --> TYPES
    IDX --> CONFIG
    IDX --> PALETTE
    IDX --> RNG
    IDX --> AST
    IDX --> STATE
    IDX --> MINING
    IDX --> BASE
    IDX --> ENH
    IDX --> CMD
    IDX --> MEGA
    IDX --> VEINS
    IDX --> TIMERS
    IDX --> PROC
    IDX --> DAILY

    MINING --> CONFIG
    BASE --> CONFIG
    BASE --> DAILY
    BASE --> MINING
    BASE --> VEINS
    ENH --> CONFIG
    ENH --> MINING
    CMD --> CONFIG
    CMD --> MINING
    CMD --> BASE
    MEGA --> CONFIG
    MEGA --> MINING
    MEGA --> VEINS
    VEINS --> CONFIG
    VEINS --> DAILY
    VEINS --> MINING
    VEINS --> AST
    TIMERS --> CONFIG
    TIMERS --> MINING
    TIMERS --> BASE
    PROC --> CONFIG
    PROC --> ENH
    PROC --> TIMERS
```

**Diagram sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [mining.ts:1-22](../../../shared/src/sim/mining.ts#L1-L22)
- [base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [veins.ts:1-15](../../../shared/src/sim/veins.ts#L1-L15)
- [megavein.ts:1-10](../../../shared/src/sim/megavein.ts#L1-L10)
- [processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)

The package declares a single entry point via `exports: "."` in `shared/package.json`. The barrel at `src/index.ts` is the only public door — twelve `export *` declarations plus a re-export of `createPlayerState` from `sim/mining.ts` (the canonical constructor callers import from `sim/state.ts` while tests may import directly). Consumers write `import { rollTap } from '@novus/shared'` and receive the typed function; they never reference internal files directly.

**Section sources**
- [package.json](../../../shared/package.json)
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)

## Core Components

### Barrel Export (`shared/src/index.ts`)

The barrel is deliberately flat: one `export *` line per public module. This keeps imports stable and makes the whole public API obvious by scanning the file. Adding a new sim module means adding two lines — one import declaration (for types) and one barrel export line — with no change required in any consumer.

| Exported Module | Public Surface | Notes |
| --- | --- | --- |
| `./types` | `PlayerState`, `Enhancer`, `Command`, `Vein`, `MegaVein`, `TapDrop`, `TapResult`, `DailyContract`, `DailyState`, `WeaponDef`, `OreLevel`, `OreColor`, `BaseColor`, `FactionId`, `StructureId`, `ProcessorBranch`, `BuildTarget`, `EnhancerType`, `CommandKind`, `AutoProcessChoice` | Types only — no runtime code |
| `./config` | `QUOTA_BY_LEVEL`, `quotaFor`, `LEVEL_BASE_CHANCE`, `DRILL_LEVEL_BONUS`, `RARE_BASE_CHANCE`, `BASE_TAP_POWER`, `RARE_DROP_AMOUNT`, `ENHANCER_*`, `STRUCTURES`, `PROCESSOR_BRANCHES`, `STRUCTURE_COLOR`, `STRUCTURE_SECONDARY_COLOR`, `MAX_BUILD_LEVEL`, `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `DRILL_BUILD_MS`, `STARTING_ENERGY`, `STORAGE_CAPACITY`, `REACTOR_*`, `COMM_SLOTS`, `COMMAND_*`, `TELEPORT_*`, `AUTOTAP_*`, `PROCESS_*`, `WEAPONS`, `FACTIONS`, `FACTION_NAMES`, `CONTRIBUTION_RATE`, `DEPOSIT_WINDOW_MS`, `SEASON_*`, `PLACE_MULTIPLIER`, `TAP_RATE_LIMIT`, `MAX_TAP_BATCH`, `OFFLINE_TAP_BACKLOG`, `ASTEROID_*`, `MEGA_VEIN_*`, `RADAR_*`, `STARTING_VEIN_COUNT` | All numeric and array constants |
| `./palette` | `UI_COLORS`, `UiColorName`, `CSS_VARIABLES`, `TERMINAL_HEX`, `TerminalTokenName`, `TERMINAL_CSS_VARIABLES`, `ORE_HEX`, `LEVEL_HEX`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, `CANVAS_COLORS`, `ORE_RGB`, `FACTION_RGB`, `shadeHex`, `rgbaHex` | Consumed by CSS and Phaser |
| `./rng` | `Rng`, `mulberry32` | Deterministic generator interface |
| `./asteroid` | Re-exported from barrel | Node and crater layout helpers |
| `./sim/state` | `createPlayerState` | State factory used by tests and servers |
| `./sim/mining` | `oreKey`, `enhancerLevel`, `weaponBonus`, `tapPower`, `rareChance`, `autoTapRate`, `levelChance`, `rollOreLevel`, `rollTap`, `storageCapacity`, `storageUsed`, `addDrops`, `addDropsCredited`, `applyTap`, `applyTapCredited`, `quotaProgress`, `isQuotaComplete`, `syncPendingDrill` | Core mining math |
| `./sim/base` | `energyCapacity`, `reactorGenPerSecond`, `sessionEnergy`, `accrueEnergy`, `contributionFor`, `sendOre`, `setAutoTap`, `applyAutoTaps` | Energy, teleports, offline taps |
| `./sim/enhancers` | `slotCount`, `processChance`, `processOre`, `mergeEnhancers`, `equipEnhancer`, `unequipEnhancer` | Processor output |
| `./sim/commands` | `commandIntervalMs`, `commandSlots`, `generateCommand`, `acceptCommand`, `trackProgress`, `claimCommand`, `expireCommands` | Command lifecycle |
| `./sim/megavein` | `megaVeinAmount`, `megaVeinLevel`, `megaVeinDrops`, `createMegaVein`, `megaVeinActive`, `settleMegaVein`, `megaVeinSpawnChance`, `rollMegaVein`, `applyMegaHit`, `applyMegaMiss` | Rare asteroid events |
| `./sim/veins` | `startingVeins`, `veinAt`, `freeVeinSpots`, `radarScanCost`, `radarEnergyCost`, `radarBlock`, `scanVein`, `consumeVein`, `consumeAnyVein`, `veinTapsLeft`, `radarUpgradeCost`, `upgradeRadar`, `autoScanVeins`, `setAutoScan` | Radar and vein management |
| `./sim/timers` | `buildLevel`, `isBuilding`, `upgradeCostFor`, `canAffordUpgrade`, `startBuild`, `completeBuilds`, `startDrillInstall`, `completeDrillInstall`, `completeTimers` | Construction queues |
| `./sim/processor` | `branchOf`, `startBranchUpgrade`, `autoProcessIntervalMs`, `setAutoProcess`, `runAutoProcess`, `canSmelt`, `smelt` | Smelting branch |
| `./sim/daily` | `dayOf`, `generateContracts`, `createDailyState`, `sessionTaps`, `dailyYield`, `contractProgress`, `quotaLevel`, `rolloverDaily`, `claimDailyContract` | Contracts and streak |

**Section sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)

### Domain Model (`shared/src/types.ts`)

The domain model defines the persistent shape of a player. Every field carries a JSDoc-style comment explaining why it exists, which doubles as living documentation.

| Interface | Purpose | Key Fields |
| --- | --- | --- |
| `PlayerState` | Root persistent document | `id`, `name`, `faction`, `drill`, `pendingDrill`, `mined`, `stock`, `energy`, `energyAt`, `autoTapAt`, `lastCommandAt`, `structures`, `processor`, `buildReadyAt`, `drillReadyAt`, `autoProcess`, `autoProcessAt`, `daily`, `radar`, `enhancers`, `commands`, `contribution`, `processed`, `deposited`, `weapons`, `autoTap`, `autoScan`, `veins`, `megaVein` |
| `DailyState` | Per-day counters and contracts | `day`, `taps`, `mined`, `processed`, `deposited`, `commandsClaimed`, `contracts[]`, `streak`, `lastCompletedDay` |
| `DailyContract` | One mine/process/deposit target | `kind`, `target`, `claimed`, `rewardEnergy`, `rewardRare`, `rewardContribution` |
| `Enhancer` | Processor reward slot | `id`, `type`, `level`, `slot` |
| `Command` | Generated mission | `id`, `kind`, `color`, `oreLevel`, `target`, `progress`, `rewardContribution`, `rewardEnergy`, `expiresAt`, `accepted` |
| `Vein` | Radar-found ore body | `spot`, `tapsLeft`, `maxTaps`, `big?`, `color?` |
| `MegaVein` | Temporary guaranteed-drop event | `id`, `spot`, `spawnAt`, `expiresAt`, `tapsLeft`, `maxTaps`, `hp`, `maxHp` |
| `TapDrop` | Single drop unit | `level`, `color`, `amount` |
| `TapResult` | Outcome of one tap | `base`, `rare` |
| `WeaponDef` | Faction-owned weapon | `id`, `faction`, `name`, `cost`, `power`, `rare`, `auto` |

Notable design points in the schema:

- `mined` and `stock` are `Record<string, number>` keyed by `oreKey(level, color)` (for example `'1:red'`). That string key is the serialization boundary.
- `structures` uses literal union keys, so a typo like a misspelled structure name fails at compile time.
- `buildReadyAt` is `Partial<Record<BuildTarget, number>>` — targets still building simply have no entry.
- `autoProcess` is nullable: `null` means automatic processing is off; `{ level, color }` pins a target; `{ mode: 'auto' }` means "pick the richest pile".
- `veins` is ordered front-to-back; `consumeAnyVein` always consumes index 0.
- `megaVein` is singular — at most one mega-vein may exist at a time.
- Primitive enums (`OreColor`, `OreLevel`, `FactionId`, `EnhancerType`, `StructureId`, `ProcessorBranch`, `BuildTarget`, `CommandKind`, `DailyContractKind`) keep the contract explicit instead of relying on string comparison alone.

**Section sources**
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

### Constants (`shared/src/config.ts`)

All tunables live here and are grouped by semantic concern. Every group is imported only by sim modules, making the table a leaf dependency.

**Quotas, chances and base taps**

| Constant | Kind | Description |
| --- | --- | --- |
| `QUOTA_BY_LEVEL` | `Record<OreLevel, Record<OreColor, number>>` | Mine targets per ore level |
| `quotaFor(level, color)` | `(OreLevel, OreColor) → number` | Lookup helper over the table |
| `LEVEL_BASE_CHANCE` | `Record<OreLevel, number>` | Cascading drop odds per level |
| `DRILL_LEVEL_BONUS` | `number` | Extra chance added when rolling the drill's own level |
| `RARE_BASE_CHANCE` | `number` | Base rare-ore roll probability |
| `BASE_TAP_POWER` | `number` | Drops per base tap before enhancer/weapon bonuses |
| `RARE_DROP_AMOUNT` | `number` | Units dropped by a single rare hit |
| `ORE_LEVELS`, `BASE_COLORS`, `ALL_COLORS` | `OreLevel[]`, `BaseColor[]`, `OreColor[]` | Ordered enum lists backing iteration and bounds checks |

**Enhancers**

`ENHANCER_BY_COLOR`, `ENHANCER_POWER_PER_LEVEL`, `ENHANCER_RARE_PER_LEVEL`, `BASE_AUTOTAP_RATE`, `ENHANCER_AUTOTAP_PER_LEVEL`, `ENHANCER_RESONANCE_PER_LEVEL`, `MAX_ENHANCER_LEVEL`, `SLOT_UNLOCK_DRILL`, `ENHANCER_DESCRIPTIONS`. Descriptions that render in the UI are built from these constants, so the text can never silently diverge from the numbers.

**Structures and build**

`STRUCTURES`, `PROCESSOR_BRANCHES`, `STRUCTURE_COLOR`, `STRUCTURE_SECONDARY_COLOR`, `MAX_BUILD_LEVEL`, `STRUCTURE_UPGRADE_COSTS`, `STRUCTURE_BUILD_MS`, `DRILL_BUILD_MS`.

**Economy and energy**

`STARTING_ENERGY`, `STORAGE_CAPACITY`, `REACTOR_GEN_PER_HOUR`, `REACTOR_CAPACITY`, `REACTOR_SESSION_SHARE`, `COMM_SLOTS`, `COMM_INTERVAL_MIN`, `COMMAND_ENERGY_COST`, `COMMAND_TTL_MS`, `COMMAND_REWARD_CONTRIBUTION_RATE`, `COMMAND_REWARD_ENERGY`, `COMMAND_TARGET_RANGE`, `MIN_COMMAND_REWARD_CONTRIBUTION`, `TELEPORT_MAX_SEND`, `TELEPORT_ENERGY_PER_UNIT`, `DRILL_RECEIVE_ENERGY`, `AUTOTAP_ENERGY`, `OFFLINE_AUTOTAP_CAP_MS`, `PROCESS_BATCH`, `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL`, `PROCESS_RARE_CHANCE`, `PROCESS_STATION_CHANCE_PER_LEVEL`, `PROCESS_RARE_LEVEL`, `DEPOSIT_WINDOW_MS`, `CONTRIBUTION_RATE`, `MIN_CONTRIBUTION_PER_SEND`.

**Weapons and factions**

`WEAPONS` — nine entries across `crystal`, `vortex`, `shadow`, each offering power, rare-chance, or auto-tap focus. `FACTIONS` and `FACTION_NAMES` pair IDs with display names.

**Daily and session pacing**

`DAY_MS`, `SESSION_TAPS_PER_ENERGY`, `DAILY_FULL_SESSIONS`, `DAILY_HALF_SESSIONS`, `DAILY_ALL_ENERGY`, `DAILY_CONTRACT_TARGETS`, `DAILY_REWARDS`, `DAILY_STREAK_CONTRIBUTION`, `DAILY_STREAK_RARE`, `DAILY_STREAK_DAYS`, `AUTO_PROCESS_INTERVAL_MIN`, `AUTO_PROCESS_CATCHUP_MS`, `SMELT_RATE`, `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `SEASON_DRILL5_TARGET`, `SEASON_MAX_DAYS`, `PLACE_MULTIPLIER`, `MAX_DRILL_LEVEL`.

**Tapping rate limits**

`TAP_RATE_LIMIT` — maximum taps accepted per second. `MAX_TAP_BATCH` — maximum taps processed in one settle call. `OFFLINE_TAP_BACKLOG` — backlog cap. These appear on both sides to prevent request flooding and CPU spikes during long offline periods.

**Asteroid geometry and veins**

`ASTEROID_NODES_MIN`, `ASTEROID_NODES_MAX`, `ASTEROID_CRATERS_MIN`, `ASTEROID_CRATERS_MAX`, `ASTEROID_NODE_MIN_DISTANCE`, `ASTEROID_NODE_RADIUS`, `ASTEROID_CRATER_CLEARANCE`, `STARTING_VEIN_COUNT`, `VEIN_TAPS_MIN`, `VEIN_TAPS_MAX`, `BIG_VEIN_TAPS_MIN`, `BIG_VEIN_TAPS_MAX`, `BIG_VEIN_CHANCE`, `COLORED_VEIN_CHANCE`.

**Mega-vein**

`MEGA_VEIN_SPAWN_CHANCE`, `MEGA_VEIN_MIN_TAPS`, `MEGA_VEIN_MAX_TAPS`, `MEGA_VEIN_HP`, `MEGA_VEIN_TTL_MS`, `MEGA_VEIN_TAP_BONUS`.

**Radar**

`RADAR_ENERGY_COST`, `RADAR_SCAN_COST`, `RADAR_MAX_LEVEL`, `RADAR_AUTO_SCAN_LEVEL`, `RADAR_UPGRADE`.

**Section sources**
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)

### Palette (`shared/src/palette.ts`)

Colors are declared once and mapped to both CSS custom properties and raw RGB integers consumed by Phaser draw calls.

| Export | Type | Consumers |
| --- | --- | --- |
| `UI_COLORS` | `Readonly<Record<UiColorName, string>>` | `:root` CSS variables; asserted by `design-system.test.ts` |
| `CSS_VARIABLES` | `Record<UiColorName, string>` | Maps palette key to CSS property name |
| `TERMINAL_HEX` | `Readonly<Record<TerminalTokenName, string>>` | Additional Sci-Fi Terminal tokens (surfaces, accents, glass) |
| `TERMINAL_CSS_VARIABLES` | `Record<TerminalTokenName, string>` | Auto-derived `--name` mapping |
| `ORE_HEX` | `Record<OreColor, string>` | Canvas ore labels |
| `LEVEL_HEX` | `Record<OreLevel, string>` | Card border and level-badge strokes |
| `ORE_CSS_VARIABLES` | `Record<OreColor, string>` | `--red`, `--blue`, `--green`, `--black`, `--rare` |
| `LEVEL_CSS_VARIABLES` | `Record<OreLevel, string>` | `--lvl-1` … `--lvl-5` |
| `CANVAS_COLORS` | `object` | Numbers consumed by Phaser drawing |
| `ORE_RGB` | `Record<OreColor, number>` | Raw integer RGB values |
| `FACTION_RGB` | `Record<FactionId, number>` | `crystal=red`, `vortex=blue`, `shadow=green` |
| `shadeHex(hex, k)` | `string` | Lighten or darken a hex by mixing toward white/black |
| `rgbaHex(hex, alpha)` | `string` | Semi-transparent variant for canvas use |

Design rationale documented in the file comments: the status colors (`success`, `warn`, `danger`) are intentionally separate from ore colors so "success" was never confused with green ore; `black` ore is lightened above `muted` so labels remain readable against the dark terminal background; faction RGB values map directly onto faction ore colors for shaft identity.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)

### Deterministic Randomness (`shared/src/rng.ts`)

The `Rng` interface has a single `next(): number` method returning `[0, 1)`. The bundled `mulberry32` implementation is a seeded PRNG: identical seeds produce byte-for-byte identical sequences, which is what makes server simulations reproducible and tests fast.

Consumers pass `{ next: () => Math.random() }` when generating real-time content, and `mulberry32(someSeed)` when they need reproducibility — for example, replaying a known mine sequence or constructing test fixtures.

**Section sources**
- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

### State Factory (`shared/src/sim/state.ts`)

`createPlayerState(id, name, faction, now)` produces a fresh `PlayerState`. It is the canonical starting point for:

- New-account creation on the server.
- Test fixtures in both the client and server suites.
- Snapshot reconstruction after deserialization.

It wires together cross-cutting concerns imported from `daily` (`createDailyState`) and `veins` (`startingVeins`), and seeds timing fields (`energyAt`, `autoTapAt`, `lastCommandAt`, `autoProcessAt`) from the caller-provided `now`. Default structure levels are `{ storage, reactor, comm, teleport } = [1, 1, 1, 1]`; processor branches start at 1; `drillReadyAt` is `0`; `autoTap` and `autoScan` default to enabled; weapons, commands, and `megaVein` start empty. The node seed is derived from the player ID via `asteroidSeed(id)` so two players never share an asteroid graph.

**Section sources**
- [state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)

### Pure Simulation Functions

Every function in `sim/*` follows one contract:

> Input: a `PlayerState` plus configuration constants, possibly an `Rng` and/or a `newId()` callback, plus a `now` timestamp.  
> Output: either a brand-new `PlayerState` or a result object pairing a new `PlayerState` with supplementary data.  
> Side effects: none. No global state read or write, no I/O, no mutation of the input argument.

This purity implies three things:

1. A function called from the settle path on the server returns exactly the same value when called from the replay loop on the client.
2. Tests assert exact output without mocking clocks or filesystems.
3. Determinism comes entirely from injecting an `Rng`, never from hidden globals.

Representative usage patterns follow below.

```mermaid
flowchart TD
    Start(["client request"]) --> Validate["Validate arguments<br/>amount, id, timestamps"]
    Validate --> Accrue["accrueEnergy(now)"]
    Accrue --> Check{"Enough<br/>resources?"}
    Check -->|No| Reject["Return null"]
    Check -->|Yes| Transform["Apply transformation<br/>(deduct energy, stock, etc.)"]
    Transform --> Return["Return new PlayerState"]
    Reject --> End(["End"])
    Return --> End
```

[No diagram sources needed since this shows conceptual pure-function flow]

**Section sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)

## Architecture Overview

The sim layer is layered by abstraction, not arbitrarily split. `mining` holds the lowest primitives (`oreKey`, `tapPower`, `rollOreLevel`, `rollTap`, `storageCapacity`, `addDrops`); `base` builds on those plus `daily` and `veins`; higher modules compose further. Nothing depends inward on a more specific module except through that narrow channel, and the direction is strictly upward toward `config`/`types` and downward toward `mining`.

```mermaid
graph LR
    CONFIG["config.ts<br/>constants"]
    RNG["rng.ts<br/>mulberry32"]
    MINING["sim/mining.ts<br/>primitives"]
    DAILY["sim/daily.ts<br/>yield + contracts"]
    VEINS["sim/veins.ts<br/>radar + veins"]
    BASE["sim/base.ts<br/>energy + autotaps"]
    ENH["sim/enhancers.ts<br/>processOre"]
    CMD["sim/commands.ts<br/>command lifecycle"]
    MEGA["sim/megavein.ts<br/>mega events"]
    TIMERS["sim/timers.ts<br/>build queue"]
    PROC["sim/processor.ts<br/>smelt + auto"]
    STATE["sim/state.ts<br/>factory"]

    CONFIG --> MINING
    CONFIG --> BASE
    CONFIG --> ENH
    CONFIG --> CMD
    CONFIG --> MEGA
    CONFIG --> VEINS
    CONFIG --> TIMERS
    CONFIG --> PROC
    RNG --> MINING
    RNG --> BASE
    RNG --> ENH
    RNG --> CMD
    RNG --> MEGA
    RNG --> VEINS
    MINING --> BASE
    DAILY --> BASE
    VEINS --> BASE
    MINING --> ENH
    MINING --> MEGA
    DAILY --> VEINS
    MINING --> TIMERS
    BASE --> TIMERS
    ENH --> PROC
    TIMERS --> PROC
    STATE --> DAILY
    STATE --> VEINS
```

**Diagram sources**
- [mining.ts:1-22](../../../shared/src/sim/mining.ts#L1-L22)
- [base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [enhancers.ts:1-12](../../../shared/src/sim/enhancers.ts#L1-L12)
- [commands.ts:1-12](../../../shared/src/sim/commands.ts#L1-L12)
- [megavein.ts:1-10](../../../shared/src/sim/megavein.ts#L1-L10)
- [veins.ts:1-15](../../../shared/src/sim/veins.ts#L1-L15)
- [timers.ts:1-4](../../../shared/src/sim/timers.ts#L1-L4)
- [processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)
- [daily.ts:1-6](../../../shared/src/sim/daily.ts#L1-L6)

### Settling Order

Settle paths call sim functions in a fixed order so each step observes a consistent snapshot. The typical sequence is:

1. `accrueEnergy(state, now)` — update energy before spending it.
2. `rollMegaVein(...)` — attempt spawn before consuming taps.
3. `consumeAnyVein(state)` — pick the first vein and advance its `tapsLeft`.
4. `rollTap(state, rng, vein.color, dailyYield(state))` — determine drops using the current vein color.
5. `applyTapCredited(state, result)` — commit stock and return credited drops.
6. `trackProgress(prev, next)` — feed command progress deltas.
7. `claimCommand(...)` / `expireCommands(...)` — finalize rewards.
8. `completeTimers(state, now)` — finish builds and drills.
9. `rolloverDaily(state, now)` — advance day counters.

Reversing steps such as 6 and 5 would misattribute mined ore to wrong command pools, because `trackProgress` computes deltas between snapshots.

**Section sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [commands.ts:60-118](../../../shared/src/sim/commands.ts#L60-L118)

## Detailed Component Analysis

### Mining (`shared/src/sim/mining.ts`)

Responsibilities: ore-key formatting, enhancer-level summation, weapon-bonus aggregation, tap-power calculation, rare-roll probability, cascade level selection, ore roll with optional vein color override, storage accounting, and quota enforcement.

Key exported functions:

| Function | Signature Shape | Behavior |
| --- | --- | --- |
| `oreKey(level, color)` | `(OreLevel, OreColor) → string` | Stable `'L:C'` key |
| `enhancerLevel(state, type)` | sums non-null-slot levels of one type | Used by power/rare/auto/bonus calculations |
| `weaponBonus(state)` | returns `{ power, rare, auto }` | Aggregates owned weapons |
| `tapPower(state)` | `→ number` | Base 1 + might bonus + weapon power |
| `rareChance(state)` | `→ number` | Capped at 1.0 |
| `autoTapRate(state)` | `→ number` | Base rate + flow + weapon auto |
| `levelChance(state, level)` | `(OreLevel) → number` | Cascade odds, drill bonus, resonance multiplier |
| `rollOreLevel(state, rng)` | `(OreLevel) → OreLevel` | Top-down cascade returning 1 as fallback |
| `rollTap(state, rng, veinColor?, yieldMul?)` | `→ TapResult` | Level/color/amount plus optional rare |
| `storageCapacity(state)` | `→ number` | Array lookup by storage level |
| `storageUsed(state)` | `→ number` | Sum of stock values |
| `addDrops(state, drops[])` | `→ PlayerState` | Mutates neither arg; returns new state |
| `addDropsCredited(state, drops[])` | `→ { state, drops[] }` | Only credits what fits |
| `applyTap(state, result)` | `→ PlayerState` | Committed tap |
| `applyTapCredited(state, result)` | `→ { state, drops[] }` | Partially-credited tap |
| `quotaProgress(state, level)` | `→ { color, have, need }[]` | Five entries for all colors |
| `isQuotaComplete(state, level)` | `→ boolean` | All five colors met |
| `syncPendingDrill(state)` | `→ PlayerState` | Promotes pending drill if next quota is complete |

Note that `addDrops`/`addDropsCredited` accept an array of `TapDrop`, making megavein multi-color hits a single call instead of repeated invocations.

**Section sources**
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)

#### Sequence: One Tap

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Veins as "sim/veins.ts"
    participant Mining as "sim/mining.ts"
    participant Daily as "sim/daily.ts"
    participant Base as "sim/base.ts"

    Client->>Veins: consumeAnyVein(state)
    Veins-->>Client: { state, spot, vein }
    Client->>Daily: dailyYield(state)
    Daily-->>Client: yieldMul
    Client->>Mining: rollTap(tapped.state, rng, vein.color, yieldMul)
    Mining-->>Client: TapResult { base, rare }
    Client->>Mining: applyTapCredited(tapped.state, result)
    Mining-->>Client: { state, drops }
    Client->>Base: accrueEnergy(next, now)
    Base-->>Client: settled
```

**Diagram sources**
- [veins.ts:118-131](../../../shared/src/sim/veins.ts#L118-L131)
- [mining.ts:84-112](../../../shared/src/sim/mining.ts#L84-L112)
- [base.ts:38-50](../../../shared/src/sim/base.ts#L38-L50)

### Energy and Offline Autotaps (`shared/src/sim/base.ts`)

`energyCapacity`, `reactorGenPerSecond`, `sessionEnergy`, `accrueEnergy`, `contributionFor`, `sendOre`, `setAutoTap`, `applyAutoTaps`.

`accrueEnergy` does not clamp `state.energy` downward — already-high energy survives. `sendOre` validates finiteness, caps units per transmission by `TELEPORT_MAX_SEND[teleportLevel]`, charges `TELEPORT_ENERGY_PER_UNIT[teleportLevel]` per unit, deducts oldest ore first via `takeFromStock`, and increments `deposited` and `contribution` through `contributionFor`.

`applyAutoTaps` is the most complex function in the package. Its algorithm:

1. Bound elapsed time by `OFFLINE_AUTOTAP_CAP_MS`.
2. Compute `rate = autoTapRate(state) × (autoTap ? 1 : 0)`.
3. Split requested taps into `free` (base rate, no energy cost) and paid portion.
4. Accumulate energy generated over the full elapsed window, even beyond the cap.
5. Loop up to `limit`, breaking on empty storage or exhausted vein.
6. For free taps, roll and apply immediately without deducting energy.
7. For paid taps, deduct `AUTOTAP_ENERGY` per tap and break if insufficient.
8. Update `daily.taps` and `daily.mined` with total credited amounts.
9. Set `autoTapAt` back to the beginning of the completed window, or to `now` if capped.

The `paid` counter is subtracted from a snapshot of `state.energy`, but the final write uses `Math.max(0, state.energy - spent)` combined with clamping into `energyCapacity`. This ensures energy earned purely offline is available to pay for paid autotaps while never exceeding capacity on accumulation.

**Section sources**
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)

### Commands (`shared/src/sim/commands.ts`)

`commandIntervalMs`, `commandSlots`, `generateCommand`, `acceptCommand`, `trackProgress`, `claimCommand`, `expireCommands`.

`generateCommand` picks a random kind from `['mine', 'mineRare', 'process', 'deposit']`, then draws a target within `COMMAND_TARGET_RANGE[kind]`, a random ore level up to `drill + 1`, and an optionally random color (mined kinds only). Reward contribution is drawn uniformly from `COMMAND_REWARD_CONTRIBUTION_RATE`, bounded below by `MIN_COMMAND_REWARD_CONTRIBUTION`.

`acceptCommand` requires `COMMAND_ENERGY_COST` and sets `accepted = true`; it refuses already-accepted commands.

`trackProgress` computes deltas between `prev` and `next` into named pools: `process`, `deposit`, and per-ore `mined:<key>`. Because pools share their budget, two competing mine commands split the newly-mined ore proportionally rather than both receiving the full amount.

`claimCommand` adds the full reward energy (may exceed reactor capacity, matching spec) and resets the command array. `expireCommands` filters out commands whose `expiresAt <= now`, returning the original `state` object unchanged when nothing changed.

**Section sources**
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)

#### Flow: Accept Then Claim

```mermaid
flowchart TD
    Gen["generateCommand(rng, now)"] --> Accept{"energy >= COMMAND_ENERGY_COST?"}
    Accept -->|No| Stuck["Command expires unused"]
    Accept -->|Yes| Track["trackProgress(prev, next)<br/>accumulate progress"]
    Track --> Progress{"progress >= target?"}
    Progress -->|No| Wait["Keep tracking on next batch"]
    Progress -->|Yes| Claim["claimCommand: add rewardEnergy<br/>+ rewardContribution<br/>+ commandsClaimed"]
    Wait --> NextBatch["Next settle iteration"]
    NextBatch --> Track
    Claim --> End(["Command resolved"])
```

**Diagram sources**
- [commands.ts:44-118](../../../shared/src/sim/commands.ts#L44-L118)

### Mega-Vein Events (`shared/src/sim/megavein.ts`)

`megaVeinAmount`, `megaVeinLevel`, `megaVeinDrops`, `createMegaVein`, `megaVeinActive`, `settleMegaVein`, `megaVeinSpawnChance`, `rollMegaVein`, `applyMegaHit`, `applyMegaMiss`.

`megaVeinAmount(drill)` returns `1 + drill`; `megaVeinLevel(drill)` returns `drill + 1` capped at `ORE_LEVELS.length`. `megaVeinDrops(state)` emits one guaranteed `TapDrop` per base color at that level, with no rare drop.

`megaVeinSpawnChance(taps)` uses the standard compound probability `1 − (1 − p)^taps`, so a burst of many taps significantly raises the spawn chance — encouraging big plays. `rollMegaVein` refuses to spawn if another active mega-vein exists, skips zero-tap inputs, filters allowed spots through `freeVeinSpots`, and records `spawnAt` alongside `expiresAt`.

`applyMegaHit` returns the credited drops from `addDropsCredited` and decrements `tapsLeft`, removing the mega-vein entirely when it reaches zero. `applyMegaMiss` decrements HP; reaching zero clears the vein without dropping anything — the miss risk is the tension mechanic.

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)

### Veins (`shared/src/sim/veins.ts`)

`startingVeins`, `veinAt`, `freeVeinSpots`, `radarScanCost`, `radarEnergyCost`, `radarBlock`, `scanVein`, `consumeVein`, `consumeAnyVein`, `veinTapsLeft`, `radarUpgradeCost`, `upgradeRadar`, `autoScanVeins`, `setAutoScan`.

`startingVeins(seed)` maps `asteroidStartingNodes(seed)` into veins each with `STARTING_VEIN_TAPS`. `freeVeinSpots` excludes both found veins and the mega-vein spot, so a fresh scan will never collide with an existing vein.

`radarBlock` returns a human-readable reason: `'limit'` if `veins.length >= MAX_VEINS`, `'energy'` if insufficient energy, `'spots'` if no free positions, else `null`. Checking the limit first avoids misleading the player when the radar is effectively idle because the map is full.

`scanVein` resolves big-vs-colored mutually exclusively, then rolls a tap range from the appropriate min/max bracket. `consumeVein` removes the vein entirely when `tapsLeft` reaches 0.

`autoScanVeins` loops until blocked, using the current `dailyYield` as `yieldMul` for each scan. `setAutoScan` guards behind `RADAR_AUTO_SCAN_LEVEL`.

**Section sources**
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)

### Enhancers (`shared/src/sim/enhancers.ts`)

`slotCount`, `processChance`, `processOre`, `mergeEnhancers`, `equipEnhancer`, `unequipEnhancer`.

`processOre` returns `{ state, enhancer: null }` if fewer than `PROCESS_BATCH` ore is present — no partial batches. The enhancer type is chosen by `ENHANCER_BY_COLOR[color]` for colored ore, or randomly from base colors for rare ore. Resulting enhancers enter with `slot: null` until explicitly equipped.

`mergeEnhancers` rejects merging identical IDs, differing types/levels, maxed items, or any enhancer already in a slot — preventing accidental duplication or loss. `equipEnhancer` enforces slot count and forbids two enhancers of the same type in different slots.

**Section sources**
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)

### Timers (`shared/src/sim/timers.ts`)

`buildLevel`, `isBuilding`, `upgradeCostFor`, `canAffordUpgrade`, `startBuild`, `completeBuilds`, `startDrillInstall`, `completeDrillInstall`, `completeTimers`.

`upgradeCostFor` derives the main ore requirement from `STRUCTURE_COLOR[target]` and the secondary from `STRUCTURE_SECONDARY_COLOR[target]`, using `level − 1` to index `STRUCTURE_UPGRADE_COSTS`. `startBuild` debounces (refuses while building), pays both requirements via `take`, then records `buildReadyAt`. `completeBuilds` mutates the appropriate nested structure depending on whether the target is a processor branch or a physical structure.

`startDrillInstall` requires `pendingDrill > drill`, no ongoing install, sufficient `DRILL_RECEIVE_ENERGY[pendingDrill]` after accruing energy, and records `drillReadyAt`. `completeTimers` composes drill completion with build completion.

**Section sources**
- [timers.ts:1-87](../../../shared/src/sim/timers.ts#L1-L87)

### Processor (`shared/src/sim/processor.ts`)

`branchOf`, `startBranchUpgrade`, `autoProcessIntervalMs`, `setAutoProcess`, `runAutoProcess`, `canSmelt`, `smelt`.

`runAutoProcess` computes catchup duration capped at `AUTO_PROCESS_CATCHUP_MS`, divides into whole intervals, and replays `processOre` per interval. If the player left processing pinned to `{ mode: 'auto' }`, it picks the richest available pile. It preserves a remainder offset only when all scheduled attempts completed before the catchup ceiling — otherwise the anchor advances forward so the next call starts fresh rather than reprocessing.

`canSmelt` validates integer `times`, `level` bounds, and availability of `SMELT_RATE` units. `smelt` performs the conversion without touching quotas or `processed`.

**Section sources**
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)

### Daily (`shared/src/sim/daily.ts`)

`dayOf`, `generateContracts`, `createDailyState`, `sessionTaps`, `dailyYield`, `contractProgress`, `quotaLevel`, `rolloverDaily`, `claimDailyContract`.

`sessionTaps(state)` derives sessions from `REACTOR_CAPACITY[reactor] / REACTOR_SESSION_SHARE` multiplied by `SESSION_TAPS_PER_ENERGY`. `dailyYield` returns `1`, `0.5`, or `0.25` based on how far `daily.taps` has advanced past `sessionTaps(state) * DAILY_FULL_SESSIONS` and `DAILY_FULL_SESSIONS * DAILY_HALF_SESSIONS`. This multiplier scales rare-roll probabilities inside `rollTap` and `scanVein`, so late-session mining gradually yields less. `contractProgress` floors the accumulated counter at `target`; `claimDailyContract` handles the all-contracts-streak bonus and the periodic rare/contribution payout gated by `DAILY_STREAK_DAYS`.

**Section sources**
- [daily.ts:1-101](../../../shared/src/sim/daily.ts#L1-L101)

## Dependency Analysis

```mermaid
graph TB
    subgraph "Shared package (@novus/shared)"
        TYPES["types.ts"]
        CONFIG["config.ts"]
        PALETTE["palette.ts"]
        RNG["rng.ts"]
        AST["asteroid.ts"]
        STATE["sim/state.ts"]
        MINING["sim/mining.ts"]
        BASE["sim/base.ts"]
        ENH["sim/enhancers.ts"]
        CMD["sim/commands.ts"]
        MEGA["sim/megavein.ts"]
        VEINS["sim/veins.ts"]
        TIMERS["sim/timers.ts"]
        PROC["sim/processor.ts"]
        DAILY["sim/daily.ts"]
    end

    CONFIG --- MINING
    CONFIG --- BASE
    CONFIG --- ENH
    CONFIG --- CMD
    CONFIG --- MEGA
    CONFIG --- VEINS
    CONFIG --- TIMERS
    CONFIG --- PROC
    CONFIG --- DAILY
    RNG --- MINING
    RNG --- BASE
    RNG --- ENH
    RNG --- CMD
    RNG --- MEGA
    RNG --- VEINS
    AST --- STATE
    AST --- VEINS
    TYPES --- STATE
    STATE --- DAILY
    STATE --- VEINS
    MINING --> BASE
    MINING --> ENH
    MINING --> MEGA
    BASE --> DAILY
    BASE --> MINING
    BASE --> VEINS
    VEINS --> MINING
    VEINS --> DAILY
    PROC --> ENH
    PROC --> TIMERS
    CMD --> BASE
    CMD --> MINING
    TIMERS --> MINING
    TIMERS --> BASE
```

**Diagram sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [mining.ts:1-22](../../../shared/src/sim/mining.ts#L1-L22)
- [base.ts:1-19](../../../shared/src/sim/base.ts#L1-L19)
- [veins.ts:1-15](../../../shared/src/sim/veins.ts#L1-L15)
- [processor.ts:1-8](../../../shared/src/sim/processor.ts#L1-L8)

Coupling characteristics:

- `config.ts` is a leaf dependency — nothing depends on it except other sim modules. It has no reverse references, making it trivially refactorable.
- `types.ts` is imported by almost every module for parameter/result typing. It is also a leaf.
- `mining.ts` is the deepest reusable core; `base.ts` is the next layer. Reordering these would require updating every consumer import.
- `base.ts` imports from `daily`, `mining`, and `veins`, giving it fan-out that mirrors the settle pipeline.
- `processor.ts` sits atop `enhancers` and `timers` — it should not be moved lower, or cycles could form.
- No circular dependencies exist because the direction is strictly upward toward `config`/`types` and downward toward `mining`.

## Performance Considerations

- `storageUsed` iterates `Object.values(state.stock)` on every call. Since `mined` and `stock` share keys after successful deposits, callers cache the result. Batch loops call it once per iteration early and break on capacity.
- `enhancerLevel` filters and reduces the entire `enhancers` array on each query. Most call sites sit in tight autotap loops; keeping enhancer counts low and caching results in callers matters.
- `applyAutoTaps` loops one iteration per tapped second. With a capped backlog of two hours at typical rates, iterations stay bounded by thousands rather than billions.
- `QUOTA_BY_LEVEL` and `STRUCTURE_UPGRADE_COSTS` are plain arrays indexed by level — O(1) lookups.
- `trackProgress` builds a `Map` keyed by pool name and deduplicates mined keys via `new Set([...prev.keys(), ...next.keys()])`, so its complexity is proportional to the number of tracked ore types rather than every individual cell.
- `rollOreLevel` walks downward from `drill + 1` and returns early on the first success — expected constant work for shallow drills.
- `radarBlock` checks `MAX_VEINS` before querying `freeVeinSpots`, avoiding an O(nodes) allocation when the map is already full.

Optimization opportunities visible in the codebase include the pattern `if (due.length === 0) return state` in `completeBuilds` and the identity-return shortcut in `expireCommands`, both of which short-circuit hot paths where nothing changed.

[No section sources needed since this aggregates general guidance derived from observed patterns]

## Troubleshooting Guide

### Balance values diverged between client and server

Symptom: server reports different totals than the client. Root cause is duplicated literals outside `@novus/shared`. Fix: locate the inline number and move it into `config.ts` or `palette.ts`, then import it. Because every client and server imports the same package, divergence becomes impossible once the value is centralized.

### Tests flake on rare rolls

Cause: calling `Math.random()` or reading `Date.now()` inside sim functions. Symptom: assertions differ between runs. Fix: inject an `Rng` created via `mulberry32(seed)` and a fixed `now`. Tests in the `shared/test/` suite demonstrate the pattern.

### Storage overflow silently hides ore

Symptom: player claims they got ore but inventory did not grow. `applyTap` returns the original state unchanged when `storageUsed >= storageCapacity`, while `applyTapCredited` returns `drops: []`. Callers must handle the empty-drops case — showing nothing is correct there, and showing a tooltip explaining the bag is full is better.

### Mega-vein appears at the same spot as another vein

`freeVeinSpots` excludes both found veins and the mega-vein spot, so a fresh scan will never collide. If a bug surfaces, check whether `allowedSpots` is being passed incorrectly from the caller.

### Daily yield unexpectedly 0.25

Check `daily.taps` relative to `sessionTaps(state) * DAILY_FULL_SESSIONS` and `sessionTaps(state) * DAILY_HALF_SESSIONS`. Once more than half a session's worth of taps has happened, the multiplier falls to 0.5 and later 0.25.

### Contribution overcounted on split teleports

`sendOre` recomputes contribution as `contributionFor(totalDeposited) − contributionFor(previousDeposited)`, so splitting one 100-unit send into ten 1-unit sends yields exactly the same contribution. Do not rely on accumulated deltas instead.

### Build never completes

Verify that the caller passes monotonically increasing `now` values. `completeBuilds` compares `endsAt <= now`, so a stale timestamp leaves tasks forever pending. `completeTimers` chains drill completion after build completion; if drill installation started but the build timer fires later, both gates must clear.

**Section sources**
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)

## Conclusion

`@novus/shared` is structured around three pillars: a strict type schema in `types.ts`, a centralized constant set in `config.ts` and `palette.ts`, and pure deterministic functions in `sim/*`. The barrel at `shared/src/index.ts` is the only public door. Duplication of balance numbers, ore colors, or the state shape outside this package defeats its purpose and makes the two halves of the application drift apart. Adding a new constant, type, or simulation function means editing exactly one file plus one barrel line and extending the corresponding test — no spread of ownership, no surprise behavior. The result is a simulation the client and server execute identically, which is the foundation trust in the game rests upon.

[No section sources needed since this summarizes without analyzing specific files]

## Appendices

### Example: Importing and Calling Representative Functions

The following show how callers reach into the barrel for representative operations. Replace the placeholder function bodies with your integration code.

- Creating a fresh account: call `createPlayerState(id, name, faction, now)` from `sim/state.ts` and store the returned `PlayerState`.
- Rolling a tap: call `rollTap(state, rng, veinColor, yieldMul)` from `sim/mining.ts`, then either `applyTap` (committed) or `applyTapCredited` (partial feedback).
- Querying capacity: call `storageCapacity(state)` and `storageUsed(state)`.
- Processing ore: call `processOre(state, level, color, rng, newId)` from `sim/enhancers.ts`; it returns `null` enhancer when fewer than `PROCESS_BATCH` ore are present.
- Managing commands: call `generateCommand`, `acceptCommand(state, id, now)`, `trackProgress(prev, next)`, and `claimCommand(state, id)`.
- Mega-vein lifecycle: call `rollMegaVein(state, taps, rng, now, newId)`, `applyMegaHit`, and `applyMegaMiss`.
- Converting ore: call `smelt(state, level, color, times)` from `sim/processor.ts`.

For determinism, replace the `rng` argument with `mulberry32(seed)` and seed every test with a fixed integer.

**Section sources**
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [enhancers.ts:1-83](../../../shared/src/sim/enhancers.ts#L1-L83)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [processor.ts:1-81](../../../shared/src/sim/processor.ts#L1-L81)

### Checklist: Adding a New Item

1. Add the constant to `shared/src/config.ts` in the group matching its semantics. If it is a color, add it to the corresponding record in `shared/src/palette.ts` and update `UI_COLORS`, `CSS_VARIABLES`, and the matching `_CSS_VARIABLES` map.
2. If it changes the shape of persisted data, add the field to `PlayerState` or the relevant interface in `shared/src/types.ts` and give it a descriptive comment.
3. Add the function in the appropriate `sim/*` file, passing an `Rng` instead of calling `Math.random()`, and a `now: number` instead of reading the clock.
4. Re-export from `shared/src/index.ts`.
5. Add or extend a test in `shared/test/` exercising the happy path and at least one edge case (full storage, insufficient energy, out-of-range inputs).
6. Run the client and server test suites; verify the design-system assertion still passes after any color change.

**Section sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)