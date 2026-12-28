---
title: "Types, Config & Design Tokens"
source: qoder-repowiki
slug: "shared-types-and-config"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "shared-library"
---
# Types, Config & Design Tokens

<cite>
**Referenced Files in This Document**
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [palette.ts](../../../shared/src/palette.ts)
- [index.ts](../../../shared/src/index.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [tabs.ts](../../../apps/client/src/ui/tabs.ts)
- [main.ts](../../../apps/client/src/main.ts)
- [config.test.ts](../../../shared/test/config.test.ts)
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

The `@novus/shared` package is the single source of truth for game semantics: the shape of every domain value (types), every numeric balance rule (config), and every visual token (palette). It is published as one module (`index.ts`) re-exporting `types`, `config`, `palette`, `rng`, and the whole `sim/*` family, so both the server, the client, and the tests resolve identical values.

This document describes three tightly coupled layers:

- **Types** — union aliases and interfaces that define the contract between client, server, and persistence.
- **Config** — immutable constant tables that drive simulation math, pacing, costs, rewards, and drop rates.
- **Palette** — hex color tables that feed CSS custom properties and Phaser canvas rendering.

The central design rule enforced by this fileset is **no duplication**. A balance number exists in exactly one place; a color exists in exactly one place; a type string exists in exactly one place. Any change must touch those places only, and tests verify the consequences automatically.

[No sources needed since this section summarizes without analyzing specific files]

## Project Structure

The shared library is organized as thin declarations plus runtime helpers:

| File | Role |
| --- | --- |
| [types.ts](../../../shared/src/types.ts) | Domain unions (`BaseColor`, `OreLevel`, …) and state interfaces (`PlayerState`, `Command`, …) |
| [config.ts](../../../shared/src/config.ts) | All balance constants and lookup maps consumed by sim functions |
| [palette.ts](../../../shared/src/palette.ts) | Hex color tables and their CSS variable name maps |
| [rng.ts](../../../shared/src/rng.ts) | Deterministic PRNG (`mulberry32`) and `Rng` interface |
| [index.ts](../../../shared/src/index.ts) | Re-exports every public symbol |
| [sim/state.ts](../../../shared/src/sim/state.ts) | `createPlayerState` constructor |
| [sim/*](../../../shared/src/sim/mining.ts) | Simulation functions importing `config.ts` |

```mermaid
graph TB
  subgraph "Shared Library"
    T["types.ts"]
    C["config.ts"]
    P["palette.ts"]
    R["rng.ts"]
    S["sim/state.ts"]
    M["sim/* (mining, enhancers, ...)"]
    IDX["index.ts"]
  end

  subgraph "Consumer Side"
    UI["apps/client/styles.css"]
    HUD["apps/client/src/ui/*"]
    SIM["server/src/* + shared/test/*"]
  end

  T --> IDX
  C --> IDX
  P --> IDX
  R --> IDX
  S --> IDX
  M --> IDX

  S --> C
  M --> C
  IDX --> HUD
  IDX --> SIM
  P --> UI
```

**Diagram sources**
- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)

**Section sources**
- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

## Core Components

### Type Layer

All type aliases live at the top of [types.ts](../../../shared/src/types.ts). The union aliases are deliberately small so that TypeScript rejects misspelled literals anywhere they appear.

| Exported Type | Kind | Values | Notes |
| --- | --- | --- | --- |
| `BaseColor` | union alias | `'red' \| 'blue' \| 'green' \| 'black'` | Four ore colors used everywhere except rare drops |
| `OreColor` | union alias | `BaseColor` \| `'rare'` | Adds `rare` for bonus drops and processing |
| `OreLevel` | union alias | `1 \| 2 \| 3 \| 4 \| 5` | Five drill levels; matches `DRILL_BUILD_MS` length - 1 |
| `StructureId` | union alias | `'storage' \| 'reactor' \| 'comm' \| 'teleport'` | Buildings built on the base |
| `ProcessorBranch` | union alias | `'auto' \| 'smelt'` | Two processor work-flow branches |
| `BuildTarget` | union alias | `StructureId` \| `` `processor-${ProcessorBranch}` `` | Union of buildings and processor branches |
| `AutoProcessChoice` | discriminated union | `{ level, color }` or `{ mode: 'auto' }` | How auto-processing decides what to accept |
| `DailyContractKind` | union alias | `'mine' \| 'process' \| 'deposit'` | Three daily contract categories |
| `EnhancerType` | union alias | `'might' \| 'precision' \| 'flow' \| 'resonance'` | Four enhancer kinds tied to ore colors |
| `FactionId` | union alias | `'crystal' \| 'vortex' \| 'shadow'` | Three factions |
| `CommandKind` | union alias | `'mine' \| 'mineRare' \| 'process' \| 'deposit'` | Actions a command can target |

#### State Interfaces

| Interface | Key Fields | Purpose |
| --- | --- | --- |
| `DailyContract` | `kind`, `target`, `claimed`, `rewardEnergy`, `rewardRare`, `rewardContribution` | One item inside `PlayerState.daily.contracts` |
| `DailyState` | `day`, `taps`, `mined`, `processed`, `deposited`, `commandsClaimed`, `contracts`, `streak`, `lastCompletedDay` | Day-tracking accounting for dailies |
| `Enhancer` | `id`, `type`, `level`, `slot` | One equipped enhancer; `slot` is `null` when unequipped |
| `Command` | `id`, `kind`, `color`, `oreLevel`, `target`, `progress`, `rewardContribution`, `rewardEnergy`, `expiresAt`, `accepted` | A pending automated task; both `color` and `oreLevel` are nullable because a processed command carries neither ore identity nor drill level |
| `TapDrop` | `level`, `color`, `amount` | Result of a single tap |
| `TapResult` | `base`, `rare` | Base and optional rare drop from a tap; `rare` is `TapDrop \| null` |
| `Vein` | `spot`, `tapsLeft`, `maxTaps`, `big?`, `color?` | Radar-found vein with remaining taps; `color` locks yield to a specific ore color at maximum drill level |
| `MegaVein` | `id`, `spot`, `spawnAt`, `expiresAt`, `tapsLeft`, `maxTaps`, `hp`, `maxHp` | Temporary guaranteed-drop vein with hit tolerance |
| `WeaponDef` | `id`, `faction`, `name`, `cost`, `power`, `rare`, `auto` | Purchased passive buff owned per `WeaponDef.id` string |

#### PlayerState Field Mapping

`PlayerState` is the surface that travels across the network and into every save file. Each field maps to either a UI panel, a server accounting column, or a simulation input:

| Field | UI Panel / Accounting Column | Explanation |
| --- | --- | --- |
| `id` | Identity | Stable session/player identifier |
| `name` | Profile screen | Displayed name |
| `faction` | Faction select, weapon list | Chooses faction-specific weapons via `WEAPONS.filter(w => w.faction)` |
| `drill` | Drill tab | Current drill level (1..5) |
| `pendingDrill` | Drill tab | Build-in-progress countdown until next level |
| `mined` | Mined stats, quotas | Cumulative tapped ore keyed by `"level:color"` |
| `stock` | Inventory panels | Per-color per-level stockpile keyed by `"level:color"` |
| `energy` | Energy meter | Current energy reserve |
| `energyAt` | Auto-tap timer | Timestamp when last energy tick was applied |
| `autoTapAt` | Auto-tap indicator | When next auto-tap occurs |
| `lastCommandAt` | Comm queue | Last command accepted timestamp |
| `structures` | Structures tabs | Per-building level map (`StructureId → number`) |
| `processor` | Processor panel | Branch levels `{ auto: number; smelt: number }` |
| `buildReadyAt` | Build queues | Partial map of `BuildTarget → ready-time` |
| `drillReadyAt` | Drill build progress | When pending drill completes |
| `autoProcess` | Processor auto-settings | `AutoProcessChoice` or `null` |
| `autoProcessAt` | Processor timer | Next auto-process tick |
| `daily` | Daily contracts screen | Nested `DailyState` object |
| `radar` | Radar panel | Radar level 1–2; level 2 enables discounted scan cost and auto-scan toggle |
| `enhancers` | Enhancers panel | Array of `Enhancer` objects |
| `commands` | Command queue panel | Array of `Command` objects |
| `contribution` | Faction pot tracking | Global contribution toward seasons and desant bridge |
| `processed` | Process stat | Total processed count |
| `deposited` | Deposit stat | Total deposited count |
| `weapons` | Weapon slots | Array of owned `WeaponDef.id` strings; resolved to full `WeaponDef` by `WEAPONS` at render time |
| `autoTap` | Toggle in HUD/drill | Whether auto-tap is enabled |
| `autoScan` | Toggle near radar | Whether auto-scan runs; requires radar ≥ 2 |
| `veins` | Radar/vein indicators | Array of `Vein` records |
| `megaVein` | Mega-vein overlay | Null when no mega-vein active |

The fields above are all initialized by `createPlayerState` in [state.ts](../../../shared/src/sim/state.ts), which uses `STARTING_ENERGY` from [config.ts](../../../shared/src/config.ts) and seeds `veins` via `startingVeins()` from [sim/veins.ts](../../../shared/src/sim/veins.ts).

```mermaid
classDiagram
  class PlayerState {
    +string id
    +string name
    +FactionId faction
    +number drill
    +number pendingDrill
    +Record mined
    +Record stock
    +number energy
    +number energyAt
    +number autoTapAt
    +number lastCommandAt
    +Record structures
    +object processor
    +Partial buildReadyAt
    +number drillReadyAt
    +AutoProcessChoice autoProcess
    +number autoProcessAt
    +DailyState daily
    +number radar
    +Enhancer[] enhancers
    +Command[] commands
    +number contribution
    +number processed
    +number deposited
    +string[] weapons
    +boolean autoTap
    +boolean autoScan
    +Vein[] veins
    +MegaVein megaVein
  }

  class DailyState {
    +number day
    +number taps
    +number mined
    +number processed
    +number deposited
    +number commandsClaimed
    +DailyContract[] contracts
    +number streak
    +number lastCompletedDay
  }

  class DailyContract {
    +DailyContractKind kind
    +number target
    +boolean claimed
    +number rewardEnergy
    +number rewardRare
    +number rewardContribution
  }

  class Enhancer {
    +string id
    +EnhancerType type
    +number level
    +number slot
  }

  class Command {
    +string id
    +CommandKind kind
    +OreColor color
    +OreLevel oreLevel
    +number target
    +number progress
    +number rewardContribution
    +number rewardEnergy
    +number expiresAt
    +boolean accepted
  }

  class TapResult {
    +TapDrop base
    +TapDrop rare
  }

  class TapDrop {
    +OreLevel level
    +OreColor color
    +number amount
  }

  class Vein {
    +number spot
    +number tapsLeft
    +number maxTaps
    +boolean big
    +BaseColor color
  }

  class MegaVein {
    +string id
    +number spot
    +number spawnAt
    +number expiresAt
    +number tapsLeft
    +number maxTaps
    +number hp
    +number maxHp
  }

  class WeaponDef {
    +string id
    +FactionId faction
    +string name
    +number cost
    +number power
    +number rare
    +number auto
  }

  PlayerState --> DailyState : "contains"
  DailyState --> DailyContract : "array of"
  PlayerState --> Enhancer : "array of"
  PlayerState --> Command : "array of"
  PlayerState --> Vein : "array of"
  PlayerState --> MegaVein : "optional"
  TapResult --> TapDrop : "base and rare"
  PlayerState --> WeaponDef : "owned ids"
```

**Diagram sources**
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

**Section sources**
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

### Configuration Layer

[config.ts](../../../shared/src/config.ts) groups its exports into logical families. Every constant here is read by simulation functions and UI formatting code.

#### Balance and Probability

| Constant | Meaning | Consumed By |
| --- | --- | --- |
| `ORE_LEVELS` | `[1,2,3,4,5]` iteration table | UI, tests |
| `BASE_COLORS` | `['red','blue','green','black']` | Iteration over ore colors |
| `ALL_COLORS` | `BASE_COLORS` + `['rare']` | Drop loops |
| `QUOTA_BY_LEVEL` | 5×5 nested map of quota targets | Quota tracking |
| `quotaFor(level, color)` | Map function returning the quota for a level/color pair | UI progress bars |
| `LEVEL_BASE_CHANCE` | Cascade of base chance per level (`{1:1, 2:0.25, 3:0.1, 4:0.04, 5:0.015}`) | Mining roll logic |
| `DRILL_LEVEL_BONUS` | `0.15` per drill level above 1 | Enhanced chance calculation |
| `RARE_BASE_CHANCE` | `0.12` base rare chance | Rare drop rolls |
| `BASE_TAP_POWER` | `1` base units per tap | Tap resolution |
| `RARE_DROP_AMOUNT` | `1` rare unit per rare hit | Drop amounts |

#### Enhancer Constants

| Constant | Value | Meaning |
| --- | --- | --- |
| `ENHANCER_BY_COLOR` | `{ red:'might', blue:'precision', green:'flow', black:'resonance' }` | Color-to-enhancer mapping |
| `ENHANCER_POWER_PER_LEVEL` | `1` | Extra tap power per level |
| `ENHANCER_RARE_PER_LEVEL` | `0.02` | Extra rare chance per level |
| `BASE_AUTOTAP_RATE` | `1` | Units tapped per second without enhancers |
| `ENHANCER_AUTOTAP_PER_LEVEL` | `1` | Extra auto-tap units per level |
| `ENHANCER_RESONANCE_PER_LEVEL` | `0.25` | Share of base next-level chance |
| `MAX_ENHANCER_LEVEL` | `5` | Upgrade ceiling |
| `ENHANCER_DESCRIPTIONS` | Template-based strings assembled from the above numbers | Tooltip text |
| `SLOT_UNLOCK_DRILL` | `[0, 3, 5]` | Drill level thresholds for each enhancer slot |

#### Building, Storage, and Economy

| Constant | Meaning |
| --- | --- |
| `STRUCTURES` | `['storage','reactor','comm','teleport']` |
| `PROCESSOR_BRANCHES` | `['auto','smelt']` |
| `STRUCTURE_COLOR` | Main ore color per building/build target |
| `STRUCTURE_SECONDARY_COLOR` | Secondary ore color per building/build target |
| `MAX_BUILD_LEVEL` | Max level per building/build target |
| `STRUCTURE_UPGRADE_COSTS` | Cost ladder indexed by upgrade step (`{ main, secondary }`) |
| `STRUCTURE_BUILD_MS` | Build duration by resulting level (levels 2–5 mapped to milliseconds) |
| `DRILL_BUILD_MS` | Drill build duration by level, index = level |
| `STARTING_ENERGY` | Initial energy injected into `PlayerState` |
| `STORAGE_CAPACITY` | Capacity by storage level, index = level |
| `REACTOR_GEN_PER_HOUR` | Energy generated per hour by reactor level, index = level |
| `REACTOR_CAPACITY` | Max energy buffer per reactor level, index = level |
| `REACTOR_SESSION_SHARE` | Session budget share in hours (5) |
| `COMM_SLOTS` | Communication channel slots per comm level, index = level |
| `COMM_INTERVAL_MIN` | Command interval by comm level, index = level |
| `COMMAND_ENERGY_COST` | Per-command energy cost |
| `COMMAND_TTL_MS` | Command time-to-live (`12 * 3600 * 1000`) |
| `COMMAND_REWARD_CONTRIBUTION_RATE` | Contribution reward range `[0.1, 0.4]` |
| `COMMAND_REWARD_ENERGY` | Energy reward range `[50, 300]` |
| `COMMAND_TARGET_RANGE` | Target ranges per `CommandKind` |
| `MIN_COMMAND_REWARD_CONTRIBUTION` | Floor for contribution reward |
| `TELEPORT_MAX_SEND` | Amount sendable per teleport level, index = level |
| `TELEPORT_ENERGY_PER_UNIT` | Energy cost per unit by level, index = level |
| `DRILL_RECEIVE_ENERGY` | Energy received per drill level, index = level |
| `AUTOTAP_ENERGY` | Energy consumed per auto-tap |
| `OFFLINE_AUTOTAP_CAP_MS` | Offline auto-tap cap window (`2 * 3600 * 1000`) |
| `PROCESS_BATCH` | Units processed per batch |
| `PROCESS_BASE_CHANCE` | Base process success chance |
| `PROCESS_CHANCE_PER_LEVEL` | Per-level process boost |
| `PROCESS_RARE_CHANCE` | Rare enhancer chance during processing |
| `PROCESS_STATION_CHANCE_PER_LEVEL` | Extra enhancer chance per processor level |

#### Weapons and Factions

| Constant | Description |
| --- | --- |
| `WEAPONS` | Array of `WeaponDef` entries; 3 per faction, total 9 |
| `FACTIONS` | `['crystal','vortex','shadow']` |
| `FACTION_NAMES` | Localized names per faction |

#### Season, Daily, and Vein Constants

| Constant | Description |
| --- | --- |
| `CONTRIBUTION_RATE` | Fraction converted into faction contribution |
| `MIN_CONTRIBUTION_PER_SEND` | Minimum per-send contribution |
| `PROCESS_RARE_LEVEL` | Lowest level capable of producing rare |
| `CHIPWAR_HOUR_UTC` / `CHIPWAR_MINUTE_UTC` | Chip War schedule (17:00 UTC) |
| `DEPOSIT_WINDOW_MS` | Deposit validity window (`3 * 3600 * 1000`) |
| `MAX_DRILL_LEVEL` | Maximum drill level counted for season threshold |
| `SEASON_DRILL5_TARGET` | Drill-5 milestones target (500) |
| `SEASON_MAX_DAYS` | Season length (60) |
| `PLACE_MULTIPLIER` | Placement difficulty multipliers `[1.5, 1.2, 1.0]` |
| `TAP_RATE_LIMIT` / `MAX_TAP_BATCH` / `OFFLINE_TAP_BACKLOG` | Rate limiting (`20` / `40` / `300`) |
| `ASTEROID_NODES_MIN` / `ASTEROID_NODES_MAX` | Asteroid node count range |
| `ASTEROID_CRATERS_MIN` / `ASTEROID_CRATERS_MAX` | Crater count range |
| `ASTEROID_NODE_MIN_DISTANCE` / `ASTEROID_NODE_RADIUS` / `ASTEROID_CRATER_CLEARANCE` | Node placement geometry |
| `STARTING_VEIN_COUNT` | Number of veins given to a new player (2) |
| `MEGA_VEIN_SPAWN_CHANCE` / `MEGA_VEIN_MIN_TAPS` / `MEGA_VEIN_MAX_TAPS` / `MEGA_VEIN_HP` / `MEGA_VEIN_TTL_MS` / `MEGA_VEIN_TAP_BONUS` | Mega-vein parameters |
| `RADAR_ENERGY_COST` / `RADAR_SCAN_COST` / `RADAR_MAX_LEVEL` / `RADAR_AUTO_SCAN_LEVEL` / `RADAR_UPGRADE` | Radar tuning |
| `MAX_VEINS` / `VEIN_TAPS_MIN` / `VEIN_TAPS_MAX` / `STARTING_VEIN_TAPS` / `BIG_VEIN_CHANCE` / `BIG_VEIN_TAPS_MIN` / `BIG_VEIN_TAPS_MAX` / `COLORED_VEIN_CHANCE` | Normal and special veins |
| `DAY_MS` / `SESSION_TAPS_PER_ENERGY` / `DAILY_FULL_SESSIONS` / `DAILY_HALF_SESSIONS` / `DAILY_CONTRACT_TARGETS` / `DAILY_REWARDS` / `DAILY_ALL_ENERGY` / `DAILY_STREAK_DAYS` / `DAILY_STREAK_RARE` / `DAILY_STREAK_CONTRIBUTION` | Daily pacing |
| `AUTO_PROCESS_INTERVAL_MIN` / `AUTO_PROCESS_CATCHUP_MS` / `SMELT_RATE` | Processing automation |

#### Why These Must Never Be Duplicated

Every simulation function imports these constants directly from `../config`. Examples include `mining.ts` (chances, quotas, process tables), `base.ts` (energy ticks, auto-tap rate), `timers.ts` (command expiry), `daily.ts` (contract targets and rewards), `enhancers.ts` (per-level boosts), `processor.ts` (batch and chance tables), `megavein.ts` (spawn odds), and `veins.ts` (spot selection). If a caller duplicated a constant locally, it could diverge from the authoritative value and silently desynchronize display math from authoritative simulation results. The same applies to `CLIENT` vs `SERVER`: both run against the same package, so there is no permission boundary worth guarding at the constant layer — duplicating only adds drift risk.

**Section sources**
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)
- [mining.ts:18-...](../../../shared/src/sim/mining.ts#L18-L...)
- [base.ts:14-...](../../../shared/src/sim/base.ts#L14-L...)
- [state.ts:1-38](../../../shared/src/sim/state.ts#L1-L38)

### Palette Layer

[palette.ts](../../../shared/src/palette.ts) is the origin of every color in the application. Its header comment documents the rule explicitly: *every color change happens here, equality between CSS and palette is verified by `apps/client/test/design-system.test.ts`*. The visual style is described as "Sci-Fi Terminal": obsidian background, steel surfaces, tactical cyan, and cyber-gold.

#### Tables

| Export | Shape | Consumption |
| --- | --- | --- |
| `UI_COLORS` | `Record<UiColorName, string>` | `CSS_VARIABLES` keys map each entry into a `--variable-name` |
| `CSS_VARIABLES` | `Record<UiColorName, string>` | Maps JS property names to CSS variable names such as `--accent`, `--bg`, `--text`, `--warn`, `--success`, `--danger` |
| `TERMINAL_HEX` | `Record<TerminalTokenName, string>` | Terminal-only tokens (surfaces, accents, gradients, strokes, panel glass) |
| `TERMINAL_CSS_VARIABLES` | Computed `Record<TerminalTokenName, string>` | `Object.fromEntries` of `--<name>` |
| `ORE_HEX` | `Record<OreColor, string>` | Ore drop labels rendered on the Phaser canvas |
| `LEVEL_HEX` | `Record<OreLevel, string>` | Card border and level badge stroke |
| `ORE_CSS_VARIABLES` | `Record<OreColor, string>` | Maps `oreKey` colors to `--red/--blue/--green/--black/--rare` |
| `LEVEL_CSS_VARIABLES` | `Record<OreLevel, string>` | Maps levels to `--lvl-1` … `--lvl-5` |
| `CANVAS_COLORS` | Derived RGB record | Hex inputs parsed via `hexToRgb` for drawing; includes mega-vein gold, asteroid body/shade rim, and vein fill |
| `ORE_RGB` | `Record<OreColor, number>` | Same values as `ORE_HEX` but as integers |
| `FACTION_RGB` | `Record<FactionId, number>` | `crystal→red`, `vortex→blue`, `shadow→green`, mirroring the matching ore color for scene identity |
| `shadeHex(hex, k)` | Utility | Lightens (`k > 0`) or darkens (`k < 0`) a hex toward white/black |
| `rgbaHex(hex, alpha)` | Utility | Converts a hex to an alpha-blended rgba string for canvas fills |

#### How CSS Consumes the Tables

[styles.css](../../../apps/client/src/styles.css) declares the `:root` variables whose names come from `CSS_VARIABLES`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, and `TERMINAL_CSS_VARIABLES`. The first lines of the stylesheet explicitly note that its values equal the corresponding entries in `UI_COLORS`, `ORE_HEX`, `LEVEL_HEX`, and `TERMINAL_HEX`, and that any new color must be added in `palette.ts` first.

Phaser label rendering consumes `ORE_HEX` directly (the comments explain that DOM icons are PNGs, so the canvas text label must use the same hex as the inventory color system). Canvas fills derive from `CANVAS_COLORS` and `ORE_RGB`, including the asteroid body/shade rim taken from terminal tokens so the scene matches the panel surfaces.

```mermaid
flowchart TD
  A["palette.ts<br/>UI_COLORS / ORE_HEX / LEVEL_HEX / TERMINAL_HEX"] --> B["CSS_VARIABLES / ORE_CSS_VARIABLES / LEVEL_CSS_VARIABLES / TERMINAL_CSS_VARIABLES"]
  B --> C[":root custom properties in styles.css"]
  A --> D["Canvas draw calls<br/>CANVAS_COLORS / ORE_RGB / FACTION_RGB"]
  C --> E[".c-panel .c-* rules"]
  C --> F["Phaser HTML labels<br/>via --red/--blue/--green/--black/--rare"]
  D --> G["Asteroid shape, veins, mega-veil overlay"]
```

**Diagram sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Architecture Overview

The consumer side is split into two paths: the presentation path (CSS + UI classes) and the simulation path (config-driven math). Both converge on the shared package.

```mermaid
graph LR
  T["shared/types.ts"] --> IDX["shared/index.ts"]
  C["shared/config.ts"] --> IDX
  P["shared/palette.ts"] --> IDX
  R["shared/rng.ts"] --> IDX
  ST["shared/sim/state.ts"] --> IDX
  SM["shared/sim/*.ts"] --> IDX

  IDX --> CLIENT_UI["apps/client/src/ui/*"]
  IDX --> CLIENT_STYLES["apps/client/src/styles.css"]
  IDX --> SERVER["apps/server/src/*"]
  IDX --> SHARED_TESTS["shared/test/*"]

  CLIENT_STYLES --> DESIGNED["design-system.test.ts asserts parity"]
  SM --> C
```

**Diagram sources**
- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

The design-system test walks every `.ts` and `.html` file under `apps/client/src`, extracts raw markup, and performs four assertions:

1. Every `UI_COLORS` entry has a matching `:root` declaration under the mapped CSS variable name.
2. Every `ORE_HEX` and `LEVEL_HEX` entry equals its `:root` declaration.
3. Every `TERMINAL_HEX` entry has a matching `:root` declaration.
4. No color literal is written outside `:root`, and no registered variable is missing a `:root` entry.

This is the mechanism that makes the "change colors only here" rule mechanically enforceable.

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Detailed Component Analysis

### Types Deep Dive

#### Union Aliases

The four ore-color roots (`BaseColor`) form a subset of `OreColor`, which adds `rare`. `OreLevel` is a narrow `1..5` union rather than a `number`, which means accidental `6` or negative drills cannot pass type checking. `StructureId` and `ProcessorBranch` compose into `BuildTarget`, ensuring processor branch keys such as `'processor-auto'` are always constructed from the two primitives instead of typed out free-form. `EnhancerType` is the enum-style core behind `ENHANCER_BY_COLOR`; adding a fifth enhancer requires touching this union plus the color map and descriptions together. `CommandKind` adds `mineRare` alongside the mine/process/deposit actions, reflecting the dedicated rare-mining command.

#### State Interfaces

`DailyContract` carries `kind`, `target`, `claimed`, and the three reward buckets (`rewardEnergy`, `rewardRare`, `rewardContribution`). `DailyState` mirrors the columns persisted for day progression, with `contracts: DailyContract[]` plus counters (`taps`, `mined`, `processed`, `deposited`, `commandsClaimed`) and streak bookkeeping. `Command` is the most complex surface: it carries the full resolution outcome (`progress`, `rewardContribution`, `rewardEnergy`) so the queue can display expected yield even before claim, plus an `expiresAt` deadline governed by `COMMAND_TTL_MS`. Crucially, both `color` and `oreLevel` are nullable because a processed command carries no ore identity or drill level; downstream rendering must handle the `null` case. `Enhancer.slot` being `number | null` encodes "equipped into slot N" versus "idle on the shelf". `Vein` uses `big?` and `color?` optionality to distinguish ordinary finds, large finds, and color-locked finds that always yield the maximum drill level of a given color. `MegaVein` adds `hp`/`maxHp` for missed taps and a TTL window. `WeaponDef` captures purchase cost, passive power multiplier, rare-chance boost, and auto-tap add-on — the UI renders a full object while the persisted `PlayerState.weapons` stores only `id` strings.

```mermaid
sequenceDiagram
  participant Caller as "Client/UI or Server"
  participant Sim as "sim/* functions"
  participant Config as "shared/config.ts"
  participant Types as "shared/types.ts"

  Caller->>Sim: applyTap(...) or rollTap(...)
  Sim->>Config: LEVEL_BASE_CHANCE, RARE_BASE_CHANCE, BASE_TAP_POWER
  Sim->>Types: TapDrop / TapResult
  Sim->>Sim: build base + optional rare
  Sim-->>Caller: TapResult
  Caller->>Sim: syncPendingDrill(...)
  Sim->>Config: DRILL_LEVEL_BONUS, QUOTA_BY_LEVEL, STARTING_ENERGY
  Sim-->>Caller: updated PlayerState fragment
```

**Diagram sources**
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

**Section sources**
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)

### Config Deep Dive

#### Flow Into Simulation Functions

| Group | Entry Points in `sim/*` |
| --- | --- |
| Probability (`LEVEL_BASE_CHANCE`, `DRILL_LEVEL_BONUS`, `RARE_BASE_CHANCE`, `BASE_TAP_POWER`, `RARE_DROP_AMOUNT`) | `mining.ts` |
| Enhancement (`ENHANCER_*`, `MAX_ENHANCER_LEVEL`, `SLOT_UNLOCK_DRILL`, `ENHANCER_DESCRIPTIONS`) | `enhancers.ts` |
| Power supply (`STARTING_ENERGY`, `REACTOR_GEN_PER_HOUR`, `AUTOTAP_ENERGY`, `DRILL_RECEIVE_ENERGY`) | `base.ts`, `state.ts` |
| Automation (`BASE_AUTOTAP_RATE`, `ENHANCER_AUTOTAP_PER_LEVEL`) | `timers.ts`, `base.ts` |
| Commands (`COMMAND_ENERGY_COST`, `COMMAND_TTL_MS`, `COMMAND_REWARD_*`, `COMMAND_TARGET_RANGE`, `COMM_SLOTS`) | `commands.ts` |
| Processing (`PROCESS_BATCH`, `PROCESS_BASE_CHANCE`, `PROCESS_CHANCE_PER_LEVEL`, `PROCESS_RARE_CHANCE`, `PROCESS_STATION_CHANCE_PER_LEVEL`) | `processor.ts` |
| Veins (`VEIN_TAPS_*`, `BIG_VEIN_CHANCE`, `BIG_VEIN_TAPS_*`, `COLORED_VEIN_CHANCE`, `MAX_VEINS`, `STARTING_VEIN_COUNT`) | `veins.ts` |
| Mega-vein (`MEGA_VEIN_*`) | `megavein.ts` |
| Dailies (`DAILY_CONTRACT_TARGETS`, `DAILY_REWARDS`, `DAILY_STREAK_*`, `AUTO_PROCESS_INTERVAL_MIN`) | `daily.ts` |
| Radar (`RADAR_*`, `RADAR_MAX_LEVEL`, `RADAR_AUTO_SCAN_LEVEL`, `RADAR_UPGRADE`) | `veins.ts`, `base.ts` |
| Asteroids (nodes/craters, spacing, clearance) | `astroid-nodes.ts` consumers |

#### Test-Enforced Contracts

[config.test.ts](../../../shared/test/config.test.ts) anchors the balance surface to concrete expectations. It verifies:

- Every array-style table (`STORAGE_CAPACITY`, `REACTOR_CAPACITY`, `REACTOR_GEN_PER_HOUR`, `COMM_SLOTS`, `COMM_INTERVAL_MIN`, `TELEPORT_MAX_SEND`, `TELEPORT_ENERGY_PER_UNIT`) has length 6 with index 0 equal to `0`, because indices are level minus one.
- Quota totals per level are `450`, `1125`, `2700`, `6300`, `11250`, and sample lookups `quotaFor(2,'red') === 250`, `quotaFor(5,'red') === 2500`, `quotaFor(5,'rare') === 1250`.
- Upgrade costs follow `100 → 200+50 → 400+100 → 600+200`, secondary colors match, and processor-max levels are `5` and `4`.
- Build timers match the expected millisecond arrays.
- `PLACE_MULTIPLIER` is `[1.5, 1.2, 1.0]`, each faction has exactly three weapons, and `DAILY_CONTRACT_TARGETS.mine` has five tiers.
- `COLORED_VEIN_CHANCE === 0.12`.

```mermaid
flowchart TD
  Start(["Edit a constant"]) --> Which{"Which group?"}
  Which -->|Probability| Prob["Change LEVEL_BASE_CHANCE / RARE_BASE_CHANCE etc."]
  Which -->|Building| Build["Change STRUCTURE_* / MAX_BUILD_LEVEL tables"]
  Which -->|Economy| Econ["Change REACTOR_*, STORAGE_CAPACITY, COMMAND_*"]
  Which -->|Weapons/Factions| WF["Push WEAPONS row and/or update FACTIONS"]
  Which -->|Veins|Radar["Change VEIN_* / MEGA_VEIN_*"]
  Which -->|Daily| Daily["Change DAILY_* / AUTO_PROCESS_*"]

  Prob --> Run["Run shared/test and app tests"]
  Build --> Run
  Econ --> Run
  WF --> Run
  Radar --> Run
  Daily --> Run

  Run --> CheckTests{"Tests passing?"}
  CheckTests -->|Yes| Commit["Commit"]
  CheckTests -->|No| Fix["Fix mismatch — typically a table length or index shift"]
  Fix --> Run
```

**Diagram sources**
- [config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)

**Section sources**
- [config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)

### Palette Deep Dive

Adding a new color is a four-step change enforced by the parity test:

1. Add the hex entry to the appropriate table in [palette.ts](../../../shared/src/palette.ts) — `UI_COLORS`, `TERMINAL_HEX`, `ORE_HEX`, or `LEVEL_HEX`.
2. If the new entry belongs in `UI_COLORS`, add the corresponding key/value pair to `CSS_VARIABLES`. For `TERMINAL_HEX`, no manual map is needed because `TERMINAL_CSS_VARIABLES` is computed by `Object.fromEntries`.
3. Declare the same hex in `:root` in [styles.css](../../../apps/client/src/styles.css) under the variable name produced by the CSS-variable map.
4. Run `design-system.test.ts`; it will fail if any declared variable is unregistered or any color literal appears outside `:root`.

Because `ORE_HEX` colors also populate `ORE_RGB` and `FACTION_RGB`, changing ore or faction colors automatically affects canvas drawing, not just the DOM. `FACTION_RGB` deliberately mirrors the faction's matching ore color so the mine scene's faction identity stays consistent with the inventory view. Note that status variables (`--success`, `--warn`, `--danger`) are intentionally separated from ore-color variables (`--green`, `--rare`, `--red`) so that "success" remains visually distinct from green ore.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:60-112](../../../apps/client/test/design-system.test.ts#L60-L112)

## Dependency Analysis

The dependency graph is intentionally shallow and acyclic within `shared`. `sim/*` depends on `config` and `types`; `config` depends on none (only on `types` for import typing); `palette` depends on `types`; `rng` is independent. Nothing in the client or server imports another client/server file directly — they communicate through the package.

```mermaid
graph TD
  Types["types.ts"]
  Config["config.ts"]
  Palette["palette.ts"]
  Rng["rng.ts"]
  State["sim/state.ts"]
  Mining["sim/mining.ts"]
  Base["sim/base.ts"]
  Timers["sim/timers.ts"]
  Daily["sim/daily.ts"]
  Enhancers["sim/enhancers.ts"]
  Processor["sim/processor.ts"]
  Megavein["sim/megavein.ts"]
  Veins["sim/veins.ts"]
  Index["index.ts"]

  Config --> Types
  Palette --> Types
  State --> Config
  Mining --> Config
  Base --> Config
  Timers --> Config
  Daily --> Config
  Enhancers --> Config
  Processor --> Config
  Megavein --> Config
  Veins --> Config

  Index --> Types
  Index --> Config
  Index --> Palette
  Index --> Rng
  Index --> State
  Index --> Mining
  Index --> Base
  Index --> Enhancers
  Index --> Commands
  Index --> Megavein
  Index --> Veins
  Index --> Timers
  Index --> Daily
  Index --> Processor
```

**Diagram sources**
- [index.ts:1-14](../../../shared/src/index.ts#L1-L14)
- [config.ts:1-5](../../../shared/src/config.ts#L1-L5)
- [palette.ts:1-3](../../../shared/src/palette.ts#L1-L3)
- [state.ts:1-6](../../../shared/src/sim/state.ts#L1-L6)

External consumers pull uniformly from the barrel:

- Client UI reads `FACTION_NAMES`, `STRUCTURES`, `WEAPONS`, `MAX_DRILL_LEVEL`, `PROCESS_BATCH`, `TELEPORT_MAX_SEND`, `DRILL_RECEIVE_ENERGY`, `MAX_VEINS`, `ORE_LEVELS`, `RADAR_AUTO_SCAN_LEVEL`, `DEPOSIT_WINDOW_MS`, `OFFLINE_TAP_BACKLOG`, `TAP_RATE_LIMIT`, `CREATE_PLAYER_STATE` helpers, and `TYPE` guards — see [tabs.ts](../../../apps/client/src/ui/tabs.ts), [main.ts](../../../apps/client/src/main.ts), [hud.ts](../../../apps/client/src/ui/hud.ts).
- Server reads `FACTIONS`, `MAX_DRILL_LEVEL`, `SEASON_*`, `PLACE_MULTIPLIER`, `CHIPWAR_*`, `DEPOSIT_WINDOW_MS`, `MULTIPLY*` constants, `createPlayerState`, `mulberry32`, and `type`s such as `FactionId`, `PlayerState`, and `Enhancer` — see `server/src/season.ts`, `auth.ts`, `desant.ts`, `chipwar.ts`.
- Tests assert structural invariants (table lengths, totals, exact arrays), confirming that a balance change breaks the right tests.

**Section sources**
- [tabs.ts:1-1](../../../apps/client/src/ui/tabs.ts#L1-L1)
- [hud.ts:1-1](../../../apps/client/src/ui/hud.ts#L1-L1)
- [main.ts:1-4](../../../apps/client/src/main.ts#L1-L4)
- [config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)

## Performance Considerations

The shared package contains only data declarations and pure constants — there is no per-frame allocation in these modules. The practical performance implications are:

- **Zero allocation hot path**: `ORE_HEX`, `LEVEL_HEX`, `QUOTA_BY_LEVEL`, and `ENHANCER_BY_COLOR` are plain objects resolved once; repeated access inside `rollTap`/`applyTap` branches avoids re-computation.
- **Avoid local copies**: Copying `LEVEL_BASE_CHANCE` or `QUOTA_BY_LEVEL` into a closure would multiply allocations per call site; keep the reference on the imported binding.
- **Array-length checks**: `STORAGE_CAPACITY` and similar tables are sized with a sentinel `0` at index 0 so `LENGTH === MAX_LEVEL + 1` checks stay simple; changing a table length should go through `config.test.ts`, which enforces length-6 for all level-indexed tables.
- **Deterministic RNG**: `mulberry32` produces the same sequence from the same seed, which keeps replay and offline backlog deterministic — important for validating offline `AUTO_TAP` and `OFFLINE_TAP_BACKLOG` behavior.
- **CSS variable resolution**: Declaring all colors in `:root` means browsers resolve them once at stylesheet load; deriving glows via `color-mix` in CSS rather than computing rgba in JavaScript moves work off the layout thread.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Symptom: Color mismatch between panel and canvas

Check whether the changed value lives in `palette.ts` only or was also duplicated elsewhere. Run `apps/client/test/design-system.test.ts`; it will report which color name failed. Remember that `ORE_HEX` feeds both `ORE_RGB` and `FACTION_RGB`, so a change may affect canvas faction coloring too.

### Symptom: Quota progress bar looks wrong after editing a table

Confirm `QUOTA_BY_LEVEL` and `quotaFor` were edited, not a local copy, and rerun `shared/test/config.test.ts`. The quota total check will fail immediately if any level-row sum changed unexpectedly.

### Symptom: New button renders unstyled

If you added a DOM class but the design-system test reports an unstyled class, either the class name is a dynamic prefix that does not end with `-` (and therefore is not matched by the dynamic-family matcher) or the corresponding rule in `styles.css` is missing. Note that `MARKUP_HOOKS` in the test deliberately whitelists `stock` and `settings` as markers rather than styled classes — avoid reusing those names for real style targets.

### Symptom: Build or upgrade cost errors on edge levels

Verify the array indexing convention: tables indexed by level-minus-one must have a leading `0` sentinel at index 0 and a trailing entry for the maximum level. The test enforces length 6 for all level-indexed arrays; a table that gained or lost an entry will fail there.

### Symptom: Random reproduction differs between client and server

Ensure the same `seed` is passed through `mulberry32` from the same deterministic input (typically `player.id` plus session epoch). Because the PRNG is exported from `rng.ts`, neither side may implement its own version — the test suite compares sequences against recorded fixtures.

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)
- [config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)
- [rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

## Conclusion

`types.ts`, `config.ts`, and `palette.ts` together form the contract of Novus9. Types guarantee that literals cannot drift; constants guarantee that every balance decision is authored once and tested against explicit totals; the palette guarantees that every visual token is authored once, mirrored into CSS variables, and checked against every declaration in `:root`. The recommended maintenance workflow is: edit only the source table, then run the combined test suite (`shared/test/config.test.ts`, `apps/client/test/design-system.test.ts`, plus any sim test that exercises the affected path). Any divergence in a consumer should be expressed as an additional assertion rather than a parallel constant.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Concrete Import Examples

Typical consumption patterns throughout the codebase:

```ts
import { createPlayerState, storageCapacity } from '@novus/shared'
import { ORE_LEVELS, ENHANCER_BY_COLOR } from '@novus/shared'
import { FACTION_NAMES, STRUCTURES, WEAPONS, type CommandKind, type EnhancerType, type PlayerState } from '@novus/shared'
import { UI_COLORS, ORE_HEX, LEVEL_HEX } from '@novus/shared'
```

These mirror actual imports in `apps/client/src/ui/hud.ts`, `apps/client/src/ui/tabs.ts`, `apps/client/src/main.ts`, and `apps/client/test/design-system.test.ts`.

### Adding a New Constant

1. Decide the owning group in [config.ts](../../../shared/src/config.ts).
2. Place the constant next to the existing related constants so the grouping stays obvious.
3. Add an explicit assertion in [config.test.ts](../../../shared/test/config.test.ts) for anything with business meaning (totals, ranges, lengths, sampled lookups).
4. If the constant changes a formula used in a sim function, add a dedicated scenario in the relevant `shared/test/<module>.test.ts`.

### Extending an Enum-Style Union

To add a new value to a union alias in [types.ts](../../../shared/src/types.ts):

1. Add the string literal to the union (for example, a new `EnhancerType` variant).
2. Extend every mapping table that uses that union as a key — `ENHANCER_BY_COLOR`, `ENHANCER_DESCRIPTIONS`, and the color-related lookup arrays.
3. Update any `switch`/`map` branches in `sim/*` and in UI rendering (HUD/tabs/screens) so TypeScript flags unmatched cases.
4. Add a fixture and an assertion in the relevant tests.

### Registering a New Palette Entry

1. Add the hex to `UI_COLORS`, `TERMINAL_HEX`, `ORE_HEX`, or `LEVEL_HEX` in [palette.ts](../../../shared/src/palette.ts).
2. If the entry belongs to `UI_COLORS`, register it in `CSS_VARIABLES`.
3. Declare the same hex under the mapped variable name in `:root` in [styles.css](../../../apps/client/src/styles.css).
4. Run `design-system.test.ts`; every assertion in the test must still pass.

**Section sources**
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)
- [config.test.ts:1-68](../../../shared/test/config.test.ts#L1-L68)