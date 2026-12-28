---
title: "Request JSON Definitions"
source: qoder-repowiki
slug: "request-json-definitions"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "art-content-pipeline"
---
# Request JSON Definitions

<cite>
**Referenced Files in This Document**
- [art/requests/ore.json](../../../art/requests/ore.json)
- [art/requests/enhancers.json](../../../art/requests/enhancers.json)
- [art/requests/structures.json](../../../art/requests/structures.json)
- [art/requests/drills.json](../../../art/requests/drills.json)
- [art/requests/weapons-crystal.json](../../../art/requests/weapons-crystal.json)
- [art/requests/weapons-vortex.json](../../../art/requests/weapons-vortex.json)
- [art/requests/weapons-shadow.json](../../../art/requests/weapons-shadow.json)
- [art/requests/base-crystal.json](../../../art/requests/base-crystal.json)
- [art/requests/base-vortex.json](../../../art/requests/base-vortex.json)
- [art/requests/base-shadow.json](../../../art/requests/base-shadow.json)
- [art/requests/nav-icons.json](../../../art/requests/nav-icons.json)
- [art/requests/ore-levels.json](../../../art/requests/ore-levels.json)
- [art/requests/enhancer-levels.json](../../../art/requests/enhancer-levels.json)
- [art/requests/processor.json](../../../art/requests/processor.json)
- [art/requests/radar-map-icons.json](../../../art/requests/radar-map-icons.json)
- [shared/src/palette.ts](../../../shared/src/palette.ts)
- [shared/src/types.ts](../../../shared/src/types.ts)
- [apps/client/src/assets.ts](../../../apps/client/src/assets.ts)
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

The `art/requests/*.json` files are the canonical, version-controlled source of truth for every AI-generated asset in Novus9. They record **exactly what was asked** (prompts, aspect ratios, seeds, output filenames) so that any accepted image can be regenerated identically later. This section describes the two request schemas used across these files and maps each file to its destination asset and consuming code path.

Two distinct top-level structures exist:

| Structure | Used by | Purpose |
|---|---|---|
| Connector/matrix strip object (`prompt`, `aspect_ratio`, `area`, `output_format`, `output_file`) inside a top-level `requests` array | Strip generators (`connector__matrix__generate_image`) | Horizontal sprite strips: ore, enhancers, structures, drills, weapons, base interiors |
| PixelLab MCP entry with `tool: "create_image_pixen"` plus `params`, `shapes`, `tint`, and per-shape `prompt`, `seed`, `output_file` | PixelLab MCP endpoint `create_image_pixen` | Single 32×32 icons: nav icons, per-level ore/enhancer variants, processor, radar/map icons |

All generated images ultimately feed into `shared/src/palette.ts` (color tokens `ORE_HEX`, `LEVEL_HEX`, `UI_COLORS`, `TERMINAL_HEX`) and Phaser asset keys loaded by `apps/client/src/assets.ts`.

**Section sources**
- [art/requests/ore.json:1-11](../../../art/requests/ore.json#L1-L11)
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)

## Project Structure

The request directory holds one `.json` file per asset family. Each file is either a single generator object (PixelLab MCP) or an object wrapping its requests in a top-level `requests` array (connector/matrix).

```mermaid
graph TB
    subgraph "art/requests"
        OR["ore.json"]
        ENH["enhancers.json"]
        STR["structures.json"]
        DRILL["drills.json"]
        WCRY["weapons-crystal.json"]
        WVORX["weapons-vortex.json"]
        WSHA["weapons-shadow.json"]
        BC["base-crystal.json"]
        BV["base-vortex.json"]
        BS["base-shadow.json"]
        NAV["nav-icons.json"]
        ORELV["ore-levels.json"]
        ENHLV["enhancer-levels.json"]
        PROC["processor.json"]
        RADAR["radar-map-icons.json"]
    end

    subgraph "Generator"
        MATRIX["connector__matrix__generate_image<br/>strip generator"]
        PIXEL["create_image_pixen<br/>PixelLab MCP"]
    end

    subgraph "Output Pipeline"
        PNG["PNG sprites"]
        PALETTE["shared/src/palette.ts<br/>ORE_HEX / LEVEL_HEX / UI_COLORS / TERMINAL_HEX"]
        ASSETS["apps/client/src/assets.ts<br/>ASSETS map + icon(key)"]
    end

    OR --> MATRIX
    ENH --> MATRIX
    STR --> MATRIX
    DRILL --> MATRIX
    WCRY --> MATRIX
    WVORX --> MATRIX
    WSHA --> MATRIX
    BC --> MATRIX
    BV --> MATRIX
    BS --> MATRIX
    NAV --> PIXEL
    ORELV --> PIXEL
    ENHLV --> PIXEL
    PROC --> PIXEL
    RADAR --> PIXEL

    MATRIX --> PNG
    PIXEL --> PNG
    PNG --> PALETTE
    PNG --> ASSETS
```

**Diagram sources**
- [art/requests/ore.json:1-11](../../../art/requests/ore.json#L1-L11)
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

## Core Components

### The Connector/Matrix Schema (Strip Generators)

Files using this schema produce **horizontal strips** — a single wide PNG containing multiple equally-spaced cell frames, later sliced at 32×32. The file wraps each strip request in a top-level `requests` array. Required fields are `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file`:

| Field | Type | Allowed Values | Notes |
|---|---|---|---|
| `requests` | array | — | Top-level container; each element is one strip request |
| `prompt` | string | any English prompt | Describes every frame and spacing rules |
| `aspect_ratio` | string | `1:3` – `3:1` inclusive | Strip sheets use `3:1`; base backgrounds use `9:16` |
| `area` | string | `2K` | Resolution bucket sufficient for 32×32 icons and 360×640 backgrounds |
| `output_format` | string | `png` required | Must be `png` because model defaults to JPEG, which lacks alpha transparency |
| `output_file` | string | filename only | Destination filename, e.g. `ore.png`, `weapons-crystal.png` |

This schema is consumed by `connector__matrix__generate_image`.

**Section sources**
- [art/requests/ore.json:1-11](../../../art/requests/ore.json#L1-L11)
- [art/requests/drills.json:1-11](../../../art/requests/drills.json#L1-L11)
- [art/requests/enhancers.json:1-11](../../../art/requests/enhancers.json#L1-L11)
- [art/requests/structures.json:1-11](../../../art/requests/structures.json#L1-L11)
- [art/requests/weapons-crystal.json:1-11](../../../art/requests/weapons-crystal.json#L1-L11)

### The PixelLab MCP Schema (Single Icons)

Files using this schema drive the PixelLab MCP endpoint `create_image_pixen`. There are three usage shapes in the repository.

**Shape A — top-level `tool` plus top-level `requests[]`, where each item carries `prompt`, `width`, `height`, `no_background`, `outline`, `detail`, `seed`, `output_file`**:

Used by `nav-icons.json` and `radar-map-icons.json`, where shared geometry parameters live in a `params` block alongside `tool` and each request lists its own `prompt`, `seed`, and `output_file`.

**Shape B — flat list where every entry declares `tool`, `params`, `shapes[]`, and `tint`** (used by `ore-levels.json` and `enhancer-levels.json`). Both declare `width: 32`, `height: 32`, `no_background: true`, `outline: "single color black outline"`, `detail: "low detail"`, then enumerate `shapes` as `{ level, seed, prompt }` entries and a `tint` block describing brightness-based recoloring and the `output_pattern`.

| Shape field | Type | Meaning |
|---|---|---|
| `tool` | string | Literal `"create_image_pixen"` |
| `params.width` / `params.height` | number | `32` for all current uses |
| `params.no_background` | boolean | `true` everywhere — background removed downstream |
| `params.outline` | string | Either `"selective outline"` or `"single color black outline"` |
| `params.detail` | string | `"low detail"` everywhere |
| `shapes[].level` | number | `1`–`5`, driving the `<level>` slot in `output_pattern` |
| `shapes[].seed` | number | Stable seed per shape; must never change |
| `shapes[].prompt` | string | Grayscale monochrome description of the form to be tinted |
| `tint.note` | string | Documentation about ramp normalization and steps |
| `tint.colors` / `tint.types` | string[] | Enumerated categories consumed by the coloring code |
| `tint.output_pattern` | string | Pattern such as `apps/client/src/assets/ore-<color>-<level>.png` |

**Shape C — top-level `tool` plus a `params` block and a `requests[]` array**, used by `processor.json` and `radar-map-icons.json`, where `seed` and `output_file` sit on each request rather than on `shapes`.

**Section sources**
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)
- [art/requests/processor.json:1-17](../../../art/requests/processor.json#L1-L17)
- [art/requests/radar-map-icons.json:1-22](../../../art/requests/radar-map-icons.json#L1-L22)

### Base Interior Backgrounds

Three files describe the asteroid base hall backgrounds — one per faction color scheme. All share `aspect_ratio: "9:16"`, `area: "2K"`, and `output_format: "png"`, differing only in the faction-specific descriptor inside `prompt` and the target `output_file`:

| File | Faction descriptor | `output_file` |
|---|---|---|
| `base-crystal.json` | red industrial faction style | `base-crystal.png` |
| `base-vortex.json` | blue sleek faction style | `base-vortex.png` |
| `base-shadow.json` | green shadowy faction style | `base-shadow.png` |

These are full-bleed backgrounds (not transparent), so they skip background removal and are downscaled without cutting.

**Section sources**
- [art/requests/base-crystal.json:1-11](../../../art/requests/base-crystal.json#L1-L11)
- [art/requests/base-vortex.json:1-11](../../../art/requests/base-vortex.json#L1-L11)
- [art/requests/base-shadow.json:1-11](../../../art/requests/base-shadow.json#L1-L11)

### Drill Progression Icons

`drills.json` requests a `3:1` strip of five separate mining drill icons ordered from simple to advanced: pickaxe, hand drill, drill rig, tracked drill, advanced drill. The prompt enforces equal-width fifth-of-canvas placement, clear gaps, and margins. Output: `drills.png`. After generation the strip is sliced into 32×32 frames; both the drill strip and the weapon strips were regenerating once because the first pass did not center each icon within its cell — the corrected prompt requires `"each icon centered inside its own equal-width cell"` and content bounding-box verification per slot.

**Section sources**
- [art/requests/drills.json:1-11](../../../art/requests/drills.json#L1-L11)

### Enhancer Socket Icons

Two related files cover enhancer sockets. `enhancers.json` produces a `3:1` strip of four colored glowing crystal socket icons — red power, blue precision, green flow, dark resonance — into `enhancers.png`. `enhancer-levels.json` instead generates grayscale monochrome forms via `create_image_pixen`: five shapes (levels 1–5) with explicit seeds, then recolored by brightness at runtime into eight steps using per-type ramps (`might` = red, `precision` = blue, `flow` = green, `resonance` = purple). Output pattern: `apps/client/src/assets/enhancer-<type>-<level>.png`.

**Section sources**
- [art/requests/enhancers.json:1-11](../../../art/requests/enhancers.json#L1-L11)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

### Faction Weapon Sets

Three files define the same three-icon weapon set (blade, rifle, heavy cannon) but with faction-specific palettes, producing `weapons-crystal.png`, `weapons-vortex.png`, and `weapons-shadow.png`. Each uses a `3:1` aspect ratio and documents the visual identity per faction: red industrial, blue sleek, green shadowy. The consuming game types define `FactionId` as `crystal` \| `vortex` \| `shadow`, and `WeaponDef` ties an `id`, `faction`, name, cost, power, rare, and auto stats.

**Section sources**
- [art/requests/weapons-crystal.json:1-11](../../../art/requests/weapons-crystal.json#L1-L11)
- [art/requests/weapons-vortex.json:1-11](../../../art/requests/weapons-vortex.json#L1-L11)
- [art/requests/weapons-shadow.json:1-11](../../../art/requests/weapons-shadow.json#L1-L11)
- [shared/src/types.ts:1-12](../../../shared/src/types.ts#L1-L12)

### Generic Structures

`structures.json` requests a `3:1` strip of four small base building icons — storage silo, energy reactor, antenna station, teleporter pad — into `structures.png`. The corresponding `StructureId` type enumerates `'storage' \| 'reactor' \| 'comm' \| 'teleport'`, and `PlayerState` stores structure levels keyed by `StructureId`.

**Section sources**
- [art/requests/structures.json:1-11](../../../art/requests/structures.json#L1-L11)
- [shared/src/types.ts:1-6](../../../shared/src/types.ts#L1-L6)

### Ore Definition Entries

`ore.json` requests a `3:1` strip of five ore chunk icons — red, blue, green, dark grey, golden rare — into `ore.png`. The consuming palette defines `ORE_HEX` mapping `OreColor` (`red`, `blue`, `green`, `black`, `rare`) to hex values, and `FACTION_RGB` maps `FactionId` to those same colors. Note that `OreColor` extends `BaseColor` (`red`, `blue`, `green`, `black`) with the addition of `rare`.

**Section sources**
- [art/requests/ore.json:1-11](../../../art/requests/ore.json#L1-L11)
- [shared/src/palette.ts:96-113](../../../shared/src/palette.ts#L96-L113)

### Per-Level Ore Variants

`ore-levels.json` generates grayscale monochrome raw-crystal shapes for levels 1–5, each with a stable seed, then tints them by brightness normalized over the 4th–96th percentile band into eight steps. Ramp colors are `red`, `blue`, `green`, `black`, `rare`, producing `apps/client/src/assets/ore-<color>-<level>.png`. The `black` ramp is intentionally darker than other ramps. The `shapes` entries use seeds 1001, 1002, 1004, 1005, 1003.

**Section sources**
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)

### Navigation Icons

`nav-icons.json` drives five 32×32 navigation icons via `create_image_pixen`: `nav-mine.png`, `nav-base.png`, `nav-drill.png`, `nav-comm.png`, `nav-profile.png`. Every entry shares `width: 32`, `height: 32`, `no_background: true`, `outline: "selective outline"`, `detail: "low detail"`, and a unique seed (901–905). These are placed at `apps/client/src/assets/nav-<id>.png` and accessed via key `nav-<id>`.

**Section sources**
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)

### Radar and Map Icons

`radar-map-icons.json` generates `structure-radar.png` and `upgrade-map.png` at 32×32 with `no_background: true`, `outline: "selective outline"`, `detail: "low detail"`, and seeds 1201 / 1202. The radar icon appears on the Base radar card and in its map node; the upgrade-map icon appears on the Map tab and in the map header.

**Section sources**
- [art/requests/radar-map-icons.json:1-22](../../../art/requests/radar-map-icons.json#L1-L22)

### Processor Station Icon

`processor.json` generates `structure-processor.png` (32×32, transparent background) via `create_image_pixen` with `no_background: true`, `outline: "selective outline"`, `detail: "low detail"`, and seed 1101. It is used in the processor card, the map node, and the Processing section.

**Section sources**
- [art/requests/processor.json:1-17](../../../art/requests/processor.json#L1-L17)

## Architecture Overview

The consumption pipeline flows from JSON definition through generator, post-processing, palette registration, and finally into Phaser asset keys.

```mermaid
sequenceDiagram
    participant Dev as "Developer"
    participant Req as "art/requests/<name>.json"
    participant Gen as "Generator"
    participant Post as "Background Removal / Normalization"
    participant Pal as "shared/src/palette.ts"
    participant Ast as "apps/client/src/assets.ts"

    Dev->>Req: Edit prompt, seed, aspect_ratio
    Dev->>Gen: Submit request (matrix or pixen)
    Gen->>Post: Return PNG (alpha or opaque)
    Post->>Req: Record accepted output filename
    Post->>Pal: Colorize by ORE_HEX / LEVEL_HEX / UI_COLORS
    Ast->>Ast: import.meta.glob('./assets/*.png')
    Ast->>Ast: Build ASSETS key -> url map
    Dev->>Ast: icon("nav-mine", size)
    Ast-->>Dev: <img class="icon" src="..." width N height N>
```

**Diagram sources**
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [shared/src/palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

## Detailed Component Analysis

### Request-to-Output Mapping Table

| Request file | Schema | Aspect ratio | Output filename(s) | Consuming code path |
|---|---|---|---|---|
| `ore.json` | Connector/matrix | `3:1` | `ore.png` | Palette `ORE_HEX`, canvas drawing |
| `enhancers.json` | Connector/matrix | `3:1` | `enhancers.png` | Palette color channels for UI |
| `structures.json` | Connector/matrix | `3:1` | `structures.png` | `StructureId` rendering |
| `drills.json` | Connector/matrix | `3:1` | `drills.png` | Drill progression tiers |
| `weapons-crystal.json` | Connector/matrix | `3:1` | `weapons-crystal.png` | `WeaponDef.factor == "crystal"` |
| `weapons-vortex.json` | Connector/matrix | `3:1` | `weapons-vortex.png` | `WeaponDef.factor == "vortex"` |
| `weapons-shadow.json` | Connector/matrix | `3:1` | `weapons-shadow.png` | `WeaponDef.factor == "shadow"` |
| `base-crystal.json` | Connector/matrix | `9:16` | `base-crystal.png` | Asteroid interior background |
| `base-vortex.json` | Connector/matrix | `9:16` | `base-vortex.png` | Asteroid interior background |
| `base-shadow.json` | Connector/matrix | `9:16` | `base-shadow.png` | Asteroid interior background |
| `nav-icons.json` | PixelLab MCP | 32×32 | `nav-mine.png`, `nav-base.png`, `nav-drill.png`, `nav-comm.png`, `nav-profile.png` | `icon("nav-<id>")` in `assets.ts` |
| `ore-levels.json` | PixelLab MCP | 32×32 | `ore-<color>-<level>.png` (×5 × 5) | `ORE_HEX` ramps, canvas colors |
| `enhancer-levels.json` | PixelLab MCP | 32×32 | `enhancer-<type>-<level>.png` (×4 × 5) | Per-type ramps documented here |
| `processor.json` | PixelLab MCP | 32×32 | `structure-processor.png` | Processor card and map node |
| `radar-map-icons.json` | PixelLab MCP | 32×32 | `structure-radar.png`, `upgrade-map.png` | Radar card and Map tab |

**Section sources**
- [art/requests/ore.json:1-11](../../../art/requests/ore.json#L1-L11)
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

### How Images Feed `palette.ts`

`shared/src/palette.ts` is the single source of color tokens. The following exports consume or coordinate with generated assets:

| Export | Kind | Consumed by | Relation to generated assets |
|---|---|---|---|
| `ORE_HEX` | `Record<OreColor, string>` | Canvas labels, UI text | Maps `red`, `blue`, `green`, `black`, `rare` to hex; drives ore ramp color base |
| `LEVEL_HEX` | `Record<OreLevel, string>` | Card/level outlines | Levels `1`–`5` to hex; matches `ore-levels.json` shapes |
| `UI_COLORS` | `UiColorName → string` | CSS `:root` variables | Primary surface, ink, warning, success, danger tokens |
| `TERMINAL_HEX` | `TerminalTokenName → string` | `:root` terminal tokens | Surface recesses, line opacities, asteroid body/shade tokens |
| `ORE_CSS_VARIABLES` | `OreColor → CSS var name` | CSS injection | Names under which ore colors are declared (`--red`, `--blue`, ...) |
| `LEVEL_CSS_VARIABLES` | `OreLevel → CSS var name` | CSS injection | Names `--lvl-1` … `--lvl-5` |
| `CANVAS_COLORS` | numeric RGB objects | Phaser canvas drawing | Uses `ORE_HEX.rare` for mega veins, `TERMINAL_HEX['surface-recessed']` for vein fill, `asteroid-body` / `asteroid-shade` / `primary` for asteroid shell |
| `ORE_RGB` | `OreColor → number` | Phaser canvas drawing | Same values as `ORE_HEX`, parsed via `hexToRgb` |
| `FACTION_RGB` | `FactionId → number` | Mine canvas drawing | `crystal`→`ORE_RGB.red`, `vortex`→`ORE_RGB.blue`, `shadow`→`ORE_RGB.green` |

```mermaid
flowchart TD
    Start(["Generated PNG arrives"]) --> CheckOpaque{"Opaque background?"}
    CheckOpaque -->|"Yes, base bg"| Downscale["Downscale to 360x640, no cut"]
    CheckOpaque -->|"No, icon"| RemoveBg["connector__matrix__remove_image_background"]
    RemoveBg --> Slice["normalize_sprite_strip.py, cut 32x32 cells"]
    Downscale --> Register["Register output filename in requests json"]
    Slice --> Register
    Register --> Tint["Recolor by ORE_HEX / LEVEL_HEX / ramp"]
    Tint --> Assets["apps/client/src/assets.ts glob *.png"]
    Assets --> KeyMap["Build ASSETS key -> url"]
    KeyMap --> Use["icon(key, size) returns <img>"]
```

**Diagram sources**
- [shared/src/palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

**Section sources**
- [shared/src/palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

## Dependency Analysis

The dependency graph below shows how request files depend on downstream consumers.

```mermaid
graph LR
    subgraph "Definitions"
        REQ_ORE["ore.json"]
        REQ_ENH["enhancers.json"]
        REQ_STR["structures.json"]
        REQ_DRILL["drills.json"]
        REQ_WEAPONS["weapons-{crystal,vortex,shadow}.json"]
        REQ_BASES["base-{crystal,vortex,shadow}.json"]
        REQ_NAV["nav-icons.json"]
        REQ_OLV["ore-levels.json"]
        REQ_ELV["enhancer-levels.json"]
        REQ_PROC["processor.json"]
        REQ_RAD["radar-map-icons.json"]
    end

    subgraph "Shared Types"
        TYPES["shared/src/types.ts"]
    end

    subgraph "Palette"
        PALETTE["shared/src/palette.ts"]
    end

    subgraph "Runtime"
        ASSETS["apps/client/src/assets.ts"]
    end

    REQ_ORE --> PALETTE
    REQ_OLV --> PALETTE
    REQ_ENH --> TYPES
    REQ_STR --> TYPES
    REQ_WEAPONS --> TYPES
    REQ_DRILL --> ASSETS
    REQ_NAV --> ASSETS
    REQ_PROC --> ASSETS
    REQ_RAD --> ASSETS
    REQ_BASES --> ASSETS

    PALETTE --> TYPES
    TYPES --> ASSETS
```

**Diagram sources**
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [shared/src/palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

**Section sources**
- [shared/src/types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [shared/src/palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

## Performance Considerations

- **Resolution budget**: All requests use `area: "2K"`, which comfortably covers both 32×32 icons and the 360×640 base backgrounds; increasing resolution costs generation time and memory with little visible benefit.
- **Transparent backgrounds**: Icons require `output_format: png` and background removal. Forcing JPEG would embed a solid alpha channel and break sprite slicing; PNG adds file overhead but is unavoidable for icons.
- **Grayscale-first forms**: Generating single grayscale forms (in `ore-levels.json`, `enhancer-levels.json`) and recoloring at runtime avoids N identical geometries in the request set, keeping JSON small while still allowing many color variants.
- **Seed stability**: Because every shape carries an explicit `seed`, re-generating a single shape does not disturb others — critical when iterating on one level while preserving thousands of previously accepted assets.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Invalid Schemas

**Symptom**: Generator rejects the request outright.

| Cause | Fix |
|---|---|
| `aspect_ratio` outside `1:3` – `3:1` | Clamp to that range; strip sheets must use `3:1`, backgrounds `9:16` |
| `output_format` missing or not `png` | Set `output_format: "png"` — the connector defaults to JPEG, which lacks alpha |
| `width`/`height` missing in PixelLab MCP shapes | Set `width: 32`, `height: 32` in `params` or per-request |
| Missing `tool`, `prompt`, `seed`, or `output_file` in a PixelLab MCP shape | Add the absent field exactly as shown in existing files |

**Section sources**
- [art/requests/drills.json:1-11](../../../art/requests/drills.json#L1-L11)

### Missing Outputs

**Symptom**: The expected PNG is absent after generation; the requesting code falls back to text instead of rendering an icon.

| Cause | Fix |
|---|---|
| Alpha baked in as `255` instead of real transparency | Run background removal step; `art/raw/<name>.png` is the raw copy and `art/raw/<name>-cut.png` is the alpha-ed result |
| Strip cells not centered | Regenerate with `"each icon centered inside its own equal-width cell"` and verify per-slot bbox |
| `assets.ts` glob does not match the filename | Ensure the output lands under `apps/client/src/assets/` and ends in `.png`; keys are derived by stripping `./assets/` prefix and `.png` suffix |
| Icon key mismatch | `icon(key, size)` looks up `ASSETS[key]`; empty string means procedural fallback — double-check the exact key passed (e.g. `nav-mine` vs `nav_mine`) |

**Section sources**
- [apps/client/src/assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

### Seed Drift

**Symptom**: A re-run changes an already-accepted asset even though only a different level was edited.

| Cause | Fix |
|---|---|
| `seed` omitted or changed | Keep the `seed` value constant for a given shape; it is the only thing distinguishing otherwise-identical prompts |
| Seed reused across unrelated shapes | Assign unique seeds (`901`–`905` for nav, `1001`–`1010` for levels, `1101` processor, `1201`–`1202` radar/map) |
| Prompt wording drifts between runs | Pin the exact English prompt in the JSON; re-generations must use the documented prompt verbatim |

**Section sources**
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)
- [art/requests/processor.json:1-17](../../../art/requests/processor.json#L1-L17)
- [art/requests/radar-map-icons.json:1-22](../../../art/requests/radar-map-icons.json#L1-L22)

## Conclusion

The `art/requests/*.json` files form a complete, reproducible provenance record for every AI-generated asset in Novus9. Two schemas cover all cases: the connector/matrix schema for horizontal sprite strips (ore, enhancers, structures, drills, weapons, base interiors) and the PixelLab MCP schema for individual 32×32 icons (navigation, per-level ore and enhancer variants, processor, radar/map). Every accepted image is recorded with its prompt and parameters so regeneration is deterministic, and every resulting image feeds `shared/src/palette.ts` color tokens and Phaser asset keys via `apps/client/src/assets.ts`. Validation is anchored by three hard rules — required fields, `aspect_ratio` in the `1:3`–`3:1` range, mandatory `output_format: png`, and stable per-shape `seed` values — and troubleshooting addresses invalid schemas, missing outputs from alpha/background issues, and seed drift when re-running generations.

[No sources needed since this section summarizes without analyzing specific files]