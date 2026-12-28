---
title: "From Generated Assets to Game Display"
source: qoder-repowiki
slug: "assets-to-game-integration"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "art-content-pipeline"
---
# From Generated Assets to Game Display

<cite>
**Referenced Files in This Document**
- [palette.ts](../../../shared/src/palette.ts)
- [index.ts](../../../shared/src/index.ts)
- [assets.ts](../../../apps/client/src/assets.ts)
- [prompts.md](../../../art/prompts.md)
- [ore-levels.json](../../../art/requests/ore-levels.json)
- [enhancer-levels.json](../../../art/requests/enhancer-levels.json)
- [nav-icons.json](../../../art/requests/nav-icons.json)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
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

This document explains the complete path from a generated art artifact to what actually appears on screen. The asset family is produced as per-item 32×32 grayscale or fully-colored PNGs (for ore and enhancers), background halls, and menu icons — then resolved by stable key names into the DOM HUD overlay or canvas rendering paths. Gray-base ore and enhancer shapes are not painted ahead of time for every level; instead their brightness maps at runtime through an eight-step ramp tied to `shared/src/palette.ts`, using `ORE_HEX` for ore colors and type-specific ramp directions for enhancers. That same palette also controls CSS variables, canvas colors, and test assertions, so a change rarely touches only one file.

The asteroid background is no longer part of the request-driven art pipeline: its former static entry was removed alongside `art/requests/asteroid.json`, and the asteroid is now procedurally regenerated from the player id. The remaining art pipeline still follows the prompt → generate → normalize/slice → publish PNG → resolve-by-key flow.

The documentation covers:

- How ore and enhancer shapes are generated as 32×32 grayscale frames via PixelLab MCP (`create_image_pixen`) and how backgrounds are downscaled without cutting.
- How gray-base ore and enhancer shapes get color at render time using brightness normalization over the 4th–96th percentiles into eight steps.
- How `ORE_HEX` and `LEVEL_HEX` form the contract between CSS, the canvas, request JSON ramps, and post-processing scripts.
- How `apps/client/src/assets.ts` resolves images by stable keys and feeds the DOM HUD overlay.
- Concrete steps for adding an ore level or enhancing a building icon, plus a side-effect checklist and troubleshooting list.

## Project Structure

The relevant boundary consists of four layers:

1. **Art prompts and requests.** Prompts drive generation; `art/requests/*.json` declares dimensions, outlines, prompts, tint rules, and output patterns. The asteroid entry previously existed here but was removed because the asteroid is no longer produced by that pipeline.
2. **Post-processing.** Strips become per-slot PNGs via `normalize_sprite_strip.py`; base-hall backgrounds are resized; transparency is cleaned with `connector__matrix__remove_image_background` where applicable. Menu navigation icons are already single 32×32 files with `no_background: true` and bypass slicing entirely.
3. **Shared palette, types, and procedural geometry.** `shared/src/palette.ts`, `shared/src/types.ts`, and the re-exported shared module provide hex tables, type definitions, derived RGB values consumed by both CSS and Phaser, and deterministic asteroid shapes built from the player id.
4. **Client asset resolution and rendering.** `apps/client/src/assets.ts` builds a key-to-file map used by UI templates; HUD and screen code emit `nav-*`, `ore-*`, `enhancer-*`, `structure-*`, and related image tags.

```mermaid
flowchart LR
    Prompt["PixelLab / MCP<br/>32x32 grayscale shape"] --> PNG["Single PNG per item"]
    Prompt --> Background["Base hall 360x640"]
    Prompt --> NavIcon["Single 32x32 nav icon"]
    PNG --> Store["apps/client/src/assets/<key>.png"]
    Background --> Store
    NavIcon --> Store
    Store --> AssetsMap["ASSETS map<br/>icon(key)"]
    AssetsMap --> HUD["DOM HUD overlay"]
    Palette["shared/src/palette.ts"] --> DOM
    Palette --> Canvas["Phaser canvas renderer"]
    AsteroidLib["shared/src/asteroid.ts"] --> Canvas
    PlayerId --> AsteroidLib
```

**Section sources**
- [prompts.md:1-86](../../../art/prompts.md#L1-L86)
- [ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)
- [nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [palette.ts:94-128](../../../shared/src/palette.ts#L94-L128)

## Core Components

### Shared Palette Contract

`palette.ts` is the canonical source for interface colors, terminal tokens, ore colors, level colors, and canvas-derived colors. It does not hard-code usage per feature; instead it exposes maps that are checked against CSS and referenced from canvas code.

Important members include:

| Member | Purpose | Consumers |
|---|---|---|
| `UI_COLORS` | Base terminal surface, ink, accent, warning, success, danger, and related token colors | `CSS_VARIABLES`, `CANVAS_COLORS`, CSS tokens |
| `TERMINAL_HEX` | Additional Sci-Fi Terminal tokens including panel glass, lines, gold, cyan, purple, and asteroid tones | `TERMINAL_CSS_VARIABLES`, canvas fills |
| `ORE_HEX` | Hex codes for red, blue, green, black, and rare ores | Canvas figures, tests, recoloring scripts |
| `LEVEL_HEX` | Level border colors for levels 1 through 5 | CSS variables and UI badges |
| `ORE_RGB` | Numeric RGB counterparts of `ORE_HEX` for Phaser drawing | Canvas miner visual layer |
| `FACTION_RGB` | Faction colors derived from ore colors | Miner vein visuals |
| `shadeHex`, `rgbaHex` | Canvas-friendly helpers | Rendering utilities |

Two naming conventions are kept separate: status-related tokens such as warning and danger, and ore-color tokens. Status variables intentionally do not reuse the same names as ore colors, because the design once made "success" indistinguishable from green ore.

The contract has three enforcement points:

- The design-system test asserts that every `UI_COLORS` value exists in CSS under its `CSS_VARIABLES` name.
- The same test asserts that `ORE_HEX` and `LEVEL_HEX` exactly match the corresponding `:root` variable values.
- The test also ensures no new untracked token leaks into `:root`, and that no stray literal color escapes outside `:root`.

#### `CANVAS_COLORS` and asteroid shading

`CANVAS_COLORS` turns selected palette entries into the numeric RGB triples the canvas layer needs. Its fields are:

| Field | Source | Meaning |
|---|---|---|
| `primary` | `UI_COLORS.primary` | UI accent, reused for the asteroid rim |
| `canvas` | `UI_COLORS.canvas` | Empty playfield background |
| `megaVein` | `ORE_HEX.rare` | Gold mega-vein color layered above ordinary veins |
| `veinFill` | `TERMINAL_HEX['surface-recessed']` | Recessed channel shade behind veins |
| `asteroidBody` | `TERMINAL_HEX['asteroid-body']` | Deterministic asteroid surface tone |
| `asteroidShade` | `TERMINAL_HEX['asteroid-shade']` | Crater-edge shade |
| `asteroidRim` | `UI_COLORS.primary` | Outer edge highlight |

Because these derive straight from `TERMINAL_HEX` and `UI_COLORS`, changing the underlying palette changes the canvas terrain automatically. Conversely, adding an asteroid-specific surface token requires updating both `TERMINAL_HEX` and the field referencing it.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [design-system.test.ts:60-105](../../../apps/client/test/design-system.test.ts#L60-L105)

### Client Asset Map and Icon Helper

`apps/client/src/assets.ts` creates an asset manifest by globbing all `.png` files under `apps/client/src/assets/`, stripping the common prefix, and removing the `.png` extension. The resulting `ASSETS` map uses stable filenames as keys.

The exported `icon(key, size)` function returns either an inline `<img>` element or an empty string when the key has no matching file. An empty result is significant: missing assets degrade silently to text rather than throwing. This behavior makes 404s harder to notice during development, which is why the asset lifecycle is documented as a separate verification step.

Key families referenced by client code include:

| Prefix | Example key | Rendered by |
|---|---|---|
| `nav-` | `nav-mine`, `nav-base`, `nav-drill`, `nav-comm`, `nav-profile` | Main navigation tab buttons |
| `ore-` | `ore-red-1`, `ore-blue-3` | HUD quota rows and storage view |
| `enhancer-` | `enhancer-might-2`, `enhancer-resonance-5` | Drill slots and enhancement pool |
| `structure-` | `structure-storage`, `structure-radar`, `structure-processor` | Base sheet, upgrade cards, and map |
| `drill-` | `drill-1` | Drill header and drill slot UI |
| `weapon-` | `weapon-crystal-cutter` | Factions and weapons panel |
| `upgrade-` | `upgrade-map` | Map action button inside the base tab |

The module comment is explicit that an empty manifest means procedural rendering. This matters for the asteroid case: any previous expectation that an asteroid image would be resolved through `icon()` must no longer apply, because there is no `asteroid-*.png` artifact in the pipeline anymore.

**Section sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [hud.ts:73-83](../../../apps/client/src/ui/hud.ts#L73-L83)
- [screens.ts:235-244](../../../apps/client/src/ui/screens.ts#L235-L244)
- [screens.ts:450-472](../../../apps/client/src/ui/screens.ts#L450-L472)
- [nav.ts:10-20](../../../apps/client/src/ui/nav.ts#L10-L20)

### Procedural Asteroid Instead of an Art File

The asteroid background no longer travels through `art/requests`, nor is it represented by a PNG that `assets.ts` could pick up. Its old declaration was deleted from `art/requests/asteroid.json` alongside the associated static sprite.

Instead, the asteroid is assembled deterministically from the player id and drawn by the canvas renderer from shape data and palette-derived color triples. No art request file and no static PNG are involved, and nothing about the remaining art pipeline depends on the deleted asteroid entry.

The shape object supplies its body, craters, and shade using the `asteroidBody`, `asteroidShade`, and `asteroidRim` values from `CANVAS_COLORS`. The body tone itself comes from `TERMINAL_HEX['asteroid-body']`, so its hue stays consistent with the rest of the terminal theme.

The shared library continues to re-export everything needed through `shared/src/index.ts`, preserving the public surface after removal of the static-art concept.

**Section sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [palette.ts:118-130](../../../shared/src/palette.ts#L118-L130)

## Architecture Overview

The display pipeline has three independent branches now:

1. **Per-item assets.** Ore and enhancer shapes are generated as grayscale 32×32 frames, published as `ore-<color>-<level>.png` and `enhancer-<type>-<level>.png`, registered by stable filename, and resolved by `icon()`.
2. **Background and icon assets.** Base-hall backgrounds are downscaled to `360×640` without slicing and served by the same `ASSETS` map; navigation icons are single 32×32 PNGs produced with `no_background: true`.
3. **Procedural content.** The asteroid surface is recomputed per player id and composed by the canvas renderer from shape data and palette-derived color triples.

Canvas drawing consumes the palette separately from DOM rendering. CSS reads `palette.ts` through `:root` custom properties; Phaser reads the raw `CANVAS_COLORS`, `ORE_RGB`, `FACTION_RGB`, and `LEVEL_HEX` values. Tests bind them back together.

```mermaid
graph TB
    RequestJSON["art/requests/*.json"]
    Generator["PixelLab MCP / connector"]
    PNG["Per-item PNG or strip"]
    Cutter["normalize_sprite_strip.py"]
    Resizer["Resize without crop"]
    Store["apps/client/src/assets/*.png"]
    AssetModule["apps/client/src/assets.ts"]
    Templates["HUD and screen templates"]
    DOM["DOM overlay"]
    Palette["shared/src/palette.ts"]
    AsteroidLib["shared/src/asteroid.ts"]
    Canvas["Phaser canvas renderer"]
    
    RequestJSON --> Generator
    Generator --> PNG
    PNG --> Cutter
    PNG --> Resizer
    Cutter --> Store
    Resizer --> Store
    Store --> AssetModule
    AssetModule --> Templates
    Templates --> DOM
    PlayerId --> AsteroidLib
    AsteroidLib --> Canvas
    Palette --> DOM
    Palette --> Canvas
```

**Diagram sources**
- [prompts.md:58-86](../../../art/prompts.md#L58-L86)
- [assets.ts:5-14](../../../apps/client/src/assets.ts#L5-L14)
- [palette.ts:94-128](../../../shared/src/palette.ts#L94-L128)

## Detailed Component Analysis

### Sprite Generation and Normalization: Frames to Per-Slot PNGs

Ore and enhancer images are requested as sets of grayscale monochrome shapes rather than wide strips. The `art/requests` declarations describe grid parameters, per-level prompts, outline style, tint rule, and output pattern. Each level is rendered independently as a 32×32 image.

For ore, the output is five levels across one ore color: `ore-<color>-<level>.png`. For enhancers, the output is five levels across an enhancer type: `enhancer-<type>-<level>.png`. Navigation icons are already small single images with `no_background: true`, so they skip slicing and are written directly as `nav-<id>.png`.

The normalization rule is:

1. Generate one grayscale 32×32 frame per level using `create_image_pixen` with `outline: single color black outline` and `detail: low detail`.
2. If a wider strip was used, run `normalize_sprite_strip.py` from the game-studio plugin to extract each 32×32 cell.
3. Clean the alpha channel where required — transparency is important because the renderer draws a checkerboard pixel-by-pixel rather than trusting pre-multiplied alpha.
4. Move the resulting PNGs into `apps/client/src/assets/` with stable filenames.
5. Rebuild the client so Vite's asset loader picks them up.

Frame alignment depends on keeping each shape centered inside its own cell. Content crossing a cell boundary causes shifted or truncated content on later keys and misalignment at frame edges. The `prompts.md` notes that early drills and weapon strips were regenerated precisely because some icons touched tile boundaries.

```mermaid
flowchart TD
    Start["Generate grayscale 32x32 per level"] --> CheckAlign{"Shape fits<br/>within cell?"}
    CheckAlign -->|"No"| CenterFix["Regenerate with centered content"]
    CheckAlign -->|"Yes"| Alpha["Remove background if transparent"]
    Alpha --> Rename["Use stable filename:<br/>ore-<color>-<level>.png<br/>or enhancer-<type>-<level>.png"]
    Rename --> Register["Move to apps/client/src/assets"]
    Register --> Verify["Run client build and verify icon"]
```

**Section sources**
- [ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)
- [nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [prompts.md:24-57](../../../art/prompts.md#L24-L57)

### Background and Base Downscaling Without Cutting

Backgrounds are treated differently from frames. The prompt records that base interiors use a 9:16 aspect ratio, whereas strips and icons use 3:1. Base-hall backgrounds are resized to `360×640` without any slicing.

The prompt explicitly calls out the asymmetry: base interiors are meant to fill larger spaces, whereas strips are divided into independent 32×32 slots. If a background were mistakenly sliced, each slot would contain part of the hall and break room-scale rendering. If a multi-slot strip were mistakenly resized without slicing, all frame offsets would shift.

Transparency handling differs by target too. Frames and icons go through background removal because their alpha channel matters; base halls remain opaque by intent and are not masked out.

### Grayscale Shape Color Mapping

Both ore and enhancer base shapes are grayscale monochrome sprites. Their final appearance is not baked per level into separate full palettes; instead, the brightness of each pixel determines which ramp step receives it.

#### Ore mapping

Ore shapes follow the documented rule:

- Normalize brightness using lower and upper bound percentiles — specifically the 4th and 96th percentiles.
- Map normalized brightness onto eight discrete steps.
- Interpolate the chosen step along a ramp anchored to `ORE_HEX` for that ore color.
- Use a special dark ramp for `black` so low-brightness ore remains readable against dark surfaces.

Ramp anchor colors come directly from `ORE_HEX`. Changing that table changes every ore icon, every level badge color, and the miner's canvas-colored veins unless the ramp definition, stored expected ramp, and recoloring script are updated together.

#### Enhancer mapping

Enhancer icons use the same brightness-normalized eight-step ramp approach, mapped by enhancer type:

| Enhancer type | Ramp direction | Palette anchor |
|---|---|---|
| `might` | Brightness → red | `ORE_HEX.red` |
| `precision` | Brightness → blue | `ORE_HEX.blue` |
| `flow` | Brightness → green | `ORE_HEX.green` |
| `resonance` | Brightness → purple | Purple token from `TERMINAL_HEX` |

#### Why eight steps matter

Eight steps create a quantized glow effect rather than a smooth gradient. This preserves the pixel-art style and keeps per-pixel shading cheap. Too few steps collapse midlevels into adjacent levels; too many steps introduce unintended intermediate shades and make visual comparisons fragile.

#### Runtime flow

```mermaid
flowchart TD
    Start["Gray ore or enhancer shape"] --> Collect["Collect opaque pixel luminance"]
    Collect --> Percentile["Find 4th and 96th percentile bounds"]
    Percentile --> Normalize["Normalize brightness into 0..1"]
    Normalize --> Quantize["Quantize into 8 steps"]
    Quantize --> Step{"Step index"}
    Step --> Lower["Interpolate toward dark ramp stop"]
    Step --> Mid["Interpolate across middle ramp stops"]
    Step --> Upper["Interpolate toward white-stop ramp entry"]
    Lower --> ChooseBase["Choose base by ore or enhancer type"]
    Mid --> ChooseBase
    Upper --> ChooseBase
    ChooseBase --> Output["Final colored shape"]
```

**Section sources**
- [ore-levels.json:30-42](../../../art/requests/ore-levels.json#L30-L42)
- [enhancer-levels.json:30-42](../../../art/requests/enhancer-levels.json#L30-L42)
- [palette.ts:94-107](../../../shared/src/palette.ts#L94-L107)

### Palette Contracts

#### `ORE_HEX`

`ORE_HEX` defines:

- `red`
- `blue`
- `green`
- `black`
- `rare`

`black` is intentionally brighter than the UI muted text so labels stay readable. `rare` drives both mining labels and the canvas mega-vein color. Canvas vein fills and asteroid tones additionally reference `TERMINAL_HEX`, keeping miner visuals consistent with the terminal theme.

#### `LEVEL_HEX`

`LEVEL_HEX` ties level numbers to border colors:

| Level | Meaning | Visual role |
|---|---|---|
| 1 | Lowest ore or enhancement tier | Neutral steel border |
| 2 | Second tier | Cyan highlight |
| 3 | Third tier | Purple accent |
| 4 | Fourth tier | Gold accent |
| 5 | Highest tier | Warning orange accent |

Because `LEVEL_HEX` entries feed CSS variables and are validated by `design-system.test.ts`, inserting a new level requires changing TypeScript, CSS variables, tests, and any ramp expectation if the new level participates in color mapping.

#### `TERMINAL_HEX` and `UI_COLORS`

`UI_COLORS` contains the core terminal surface, ink, accent, and state colors. `TERMINAL_HEX` extends that set with terminal-only tokens such as panel glass, lines, gold gradients, cyan accents, purple accents, and asteroid tones. Both use the same underlying hex system. `UI_COLORS` is transformed into CSS variables through `CSS_VARIABLES`; `TERMINAL_HEX` is transformed through `TERMINAL_CSS_VARIABLES`, which derives names by prepending `--` to each key.

`design-system.test.ts` enforces several important rules:

1. Every `UI_COLORS` value matches its registered CSS variable.
2. Every `ORE_HEX` and `LEVEL_HEX` value matches its registered CSS variable.
3. Every `TERMINAL_HEX` value matches its registered CSS variable.
4. No extra color appears in `:root` except those explicitly registered.
5. No literal hex color exists outside `:root`.

These rules mean manual edits to CSS for colors will fail CI after the first mismatch, forcing synchronization with `palette.ts`.

#### `ORE_CSS_VARIABLES` and `LEVEL_CSS_VARIABLES`

The paired `*_CSS_VARIABLES` maps translate the same enumerations into `--name` identifiers. They are what consumers generate rather than hand-write, which reduces accidental drift between the TypeScript tables and actual `:root` keys.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [design-system.test.ts:60-105](../../../apps/client/test/design-system.test.ts#L60-L105)

### recolor_ore.py Contract

`recolor_ore.py` maintains consistency between stored PNGs and the shared color system. Its responsibilities include loading expected files for every ore color and enhancer type across levels 1–5, recovering the actual ramp embedded in the PNGs, comparing the recovered ramp against `EXPECTED_RAMP`, verifying that ore ramps are derived from the expected formula, and computing a round-trip mapping from old base colors to new base colors.

The script groups assets by ore color and enhancer type:

| Group | Pattern | Expected ramp purpose |
|---|---|---|
| `red` | `ore-red-%d.png` | Red ore brightness ramp |
| `blue` | `ore-blue-%d.png` | Blue ore brightness ramp |
| `green` | `ore-green-%d.png` | Green ore brightness ramp |
| `black` | `ore-black-%d.png` | Dark ore brightness ramp |
| `rare` | `ore-rare-%d.png` | Rare ore brightness ramp |
| `might` | `enhancer-might-%d.png` | Might enhancer ramp |
| `precision` | `enhancer-precision-%d.png` | Precision enhancer ramp |
| `flow` | `enhancer-flow-%d.png` | Flow enhancer ramp |
| `resonance` | `enhancer-resonance-%d.png` | Resonance enhancer ramp |

`OLD_BASE` and `NEW_BASE` express the transition from previously shipped colors to the canonical terminal palette. This prevents accidental reapplication: running the script again after it has already been applied would mix bases unless the inputs still match `EXPECTED_RAMP`.

The validation checks are important:

| Check | Consequence of failure |
|---|---|
| Recovered ramp ≠ `EXPECTED_RAMP` | Script refuses to continue processing that group |
| Formula deviation > threshold | Stored PNG no longer matches expected mathematical ramp |
| Round-trip mapping fails | Base-color transformation is unstable |

**Section sources**
- [prompts.md:72-80](../../../art/prompts.md#L72-L80)

## Dependency Analysis

The bridge between artifacts and display has layered dependencies, but the asteroid branch is now independent of the request-driven art pipeline.

```mermaid
graph TD
    Types["types.ts"]
    Palette["palette.ts"]
    Test["design-system.test.ts"]
    Requests["art/requests/*.json"]
    Recolor["recolor_ore.py"]
    Prompts["prompts.md"]
    Assets["assets.ts"]
    HUD["hud.ts"]
    Screens["screens.ts"]
    Nav["nav.ts"]
    Asteroid["asteroid.ts"]
    
    Types --> Palette
    Types --> ConsumerTypes["Consumer modules"]
    Palette --> Test
    Palette --> Screens
    Requests --> Prompts
    Requests --> Assets
    Requests --> Recolor
    Recolor --> Assets
    Assets --> HUD
    Assets --> Screens
    Assets --> Nav
    HUD --> Screens
    Nav --> Screens
    Asteroid --> ConsumerTypes
    Palette --> Asteroid
```

**Diagram sources**
- [palette.ts:1-10](../../../shared/src/palette.ts#L1-L10)
- [assets.ts:5-14](../../../apps/client/src/assets.ts#L5-L14)
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)

The strongest coupling remains the shared color contract. `types.ts` defines `OreColor`, `OreLevel`, and `EnhancerType`. `palette.ts` references those types and derives arrays from them. UI templates construct strings from the same enumerations. The Python script reads the same enumerations through explicit group names. Breaking any member without updating the others produces inconsistent behavior across test, web UI, canvas, and post-processing.

The asteroid dependency is simpler: the asteroid module imports configuration constants and the PRNG, and derives its seed purely from the player id. `CANVAS_COLORS` supplies its palette-derived tones. No art request file and no static PNG are involved.

## Performance Considerations

The most relevant performance characteristics of this bridge are:

| Concern | Current characteristic | Recommended practice |
|---|---|---|
| Frame count | Five levels per ore color and enhancer type | Keep exactly five per group unless balance requires more |
| Frame size | 32×32 icons | Do not increase cell size without updating the normalization and layout assumptions |
| Asset count | One PNG per stable key | Prefer reuse across levels and types rather than duplicating nearly identical sheets |
| Alpha handling | Frames use cleaned transparency; base halls remain opaque | Never run background removal on base-hall backgrounds |
| Ramp quantization | Eight steps | Avoid increasing step count unless it improves clarity, because more steps add shade complexity |
| Missing assets | `icon()` returns an empty string | Treat blank icons as developer feedback, not normal gameplay state |
| Asteroid generation | Fully deterministic from player id; cached or regenerated once per session | Do not regenerate per frame |

The bright-side design choice is that brightness-based color assignment happens once per render decision rather than requiring dozens of pre-rendered full-color PNGs. The downside is that tone sensitivity lives in two places: the request/tint description and the ramp recovery/recolor logic. Removing an art asset like `art/requests/asteroid.json` removes one network fetch and one texture upload, replacing them with cheap deterministic math.

## Troubleshooting Guide

### Misaligned Slots

**Symptom:** Icons appear shifted horizontally, half a cell off, or clipped at the right edge.

**Likely cause:** The input strip width is not exactly `N × 32`, or the generator placed content near the frame boundary.

**Verification steps:**

1. Inspect the strip width in pixels.
2. Divide it by 32. Confirm the result is an exact integer.
3. Preview each extracted cell independently.
4. Confirm no important artwork crosses into another cell.
5. Regenerate with centered shapes if bbox checks fail.

Related guidance in the art pipeline emphasizes centering content inside each cell and regenerating assets whose initial frames were clipped at tile boundaries.

### Incorrect Frame Count

**Symptom:** Later keys skip levels, show the next level's art, or load a sibling color's art.

**Likely cause:** The number of extracted frames differs from the number of template keys, typically level 1–5.

**Verification steps:**

1. Compare extracted files to the pattern `ore-<color>-<level>.png` and `enhancer-<type>-<level>.png`.
2. Confirm levels 1, 2, 3, 4, and 5 exist for every participating color or type.
3. Ensure no filename omits the leading zero padding or swaps level positions.
4. Rebuild the client and confirm Vite found the expected files.

### Hex Mismatches

**Symptom:** Levels display the wrong border color, ore labels are unexpected colors, or CI fails on palette assertions.

**Likely cause:** `palette.ts` was changed without updating corresponding CSS variables, or vice versa.

**Verification steps:**

1. Change `palette.ts` first.
2. Update every associated CSS variable declared alongside the token.
3. Run the design-system test suite to check:
   - Every `UI_COLORS` value
   - Every `ORE_HEX` value
   - Every `LEVEL_HEX` value
   - Every `TERMINAL_HEX` value
4. Confirm no stray literal color exists outside `:root`.
5. Confirm no new unregistered color leaked into `:root`.

### Silent Asset 404s

**Symptom:** An icon area is empty, but no exception is logged and surrounding text still renders.

**Likely cause:** `icon()` returned an empty string because the key has no matching PNG.

**Verification steps:**

1. Confirm the PNG exists in `apps/client/src/assets/`.
2. Confirm its filename exactly matches the requested key with the `.png` extension removed.
3. Confirm the client rebuild ran after placing the file.
4. Inspect the built HTML to verify the image URL is present.
5. Treat a blank icon during development as a build or filename mismatch rather than valid gameplay state.

### Unexpected Blank Asteroid or Old 404 Reference

**Symptom:** An asteroid placeholder is blank, an old build still expects an asteroid PNG, or a log references a missing art file.

**Likely cause:** Some code path still looks for an asteroid image instead of computing it, or the project assumes `art/requests/asteroid.json` still exists.

**Verification steps:**

1. Confirm `art/requests/asteroid.json` is absent — it should be.
2. Trace the caller of any `icon("asteroid-...")` or similar request.
3. Replace it with `asteroidSeed(playerId)` and pass the result to `asteroidShape()`.
4. Confirm the caller reads `asteroidBody`, `asteroidShade`, and `asteroidRim` from `CANVAS_COLORS`.
5. Confirm the shape's outline, craters, nodes, and `heightAt` are handed to the canvas drawing routine rather than a bitmap sampler.

The shared module is re-exported through `shared/src/index.ts`; if the caller imports from there, the public surface is unchanged and only the consumer's strategy for obtaining the shape must be verified.

### Ruptured Ramp Expectations

**Symptom:** `recolor_ore.py` reports that the stored ramp does not match the expected ramp, or the formula deviation exceeds its threshold.

**Likely cause:** The stored PNGs no longer correspond to the canonical ramp or were modified by a second application.

**Verification steps:**

1. Regenerate the original grayscale shape.
2. Apply normalization and recolor once from clean assets.
3. Confirm the group's recovered ramp equals `EXPECTED_RAMP`.
4. Confirm ore groups still satisfy their formula relationship.
5. Run with a check mode first if available before writing back changed files.

### Adding a New Ore Level

A safe sequence is:

1. Add the new level to `LEVEL_HEX` in `palette.ts`.
2. Add its CSS variable declaration and update `LEVEL_CSS_VARIABLES`.
3. Run the design-system test suite to confirm CSS stays synchronized.
4. Add the level to the ore level request's `shapes` array in `art/requests/ore-levels.json`.
5. Regenerate the grayscale ore shape with the new prompt and seed.
6. Publish the PNG as `ore-<color>-<level>.png` into `apps/client/src/assets/`.
7. Update `EXPECTED_RAMP` and any ramp formula if the additional step changes how percentiles map.
8. Run `recolor_ore.py` against the new grayscale shape.
9. Rebuild the client and verify storage views, quota rows, and HUD icons render the new level correctly.
10. Verify canvas behavior separately, since canvas visuals derive their ore colors from the same `ORE_HEX` and `ORE_RGB` tables.

### Adding a Building Enhancement Icon

A safe sequence is:

1. Add the new enhancer type and level to `types.ts` if it introduces a new type or level range.
2. Add the level and ramp row to `enhancer-levels.json`.
3. Regenerate the grayscale enhancer shape.
4. Normalize it into `enhancer-<type>-<level>.png` files.
5. Map the new type to its ramp color: might→red, precision→blue, flow→green, resonance→purple.
6. Add the `EXPECTED_RAMP` rows and update the recolor grouping if needed.
7. Run `recolor_ore.py` after confirming the stored ramp matches expectations.
8. Update HUD and screen templates that iterate over levels and types.
9. Confirm drill slots show the correct `enhancer-<type>-<level>` key.
10. Verify merge, equip, and max-level paths still resolve the new key.

### Side-Effect Checklist

When touching assets or colors, check every downstream location:

- [ ] `shared/src/palette.ts` color table
- [ ] `shared/src/types.ts` enum for new ore, level, or enhancer type
- [ ] CSS `:root` variables alongside the token
- [ ] Design-system palette assertions
- [ ] `art/requests/*-levels.json` prompt, seed, and output pattern
- [ ] `art/recolor_ore.py` group mappings, `OLD_BASE`, `NEW_BASE`, and `EXPECTED_RAMP`
- [ ] All stable PNG keys in `apps/client/src/assets/`
- [ ] Client asset manifest rebuild
- [ ] HUD rows showing ore counts
- [ ] Drill slots showing enhancers
- [ ] Storage view showing ore stock per level and color
- [ ] Base upgrade sheet showing structure icons
- [ ] Navigator tab icons
- [ ] Phaser canvas visuals reading `CANVAS_COLORS`, `ORE_RGB`, `FACTION_RGB`, or `LEVEL_HEX`
- [ ] Automated test suites that assert CSS and palette consistency

Do not assume the asteroid pipeline is affected by an ore, enhancer, or palette change. Remove only the obsolete `art/requests/asteroid.json` reference and related static art path when you refactor that branch specifically.

### Quick Decision Summary

| Problem area | First artifact to inspect | Primary correction |
|---|---|---|
| Misalignment | Raw PNG strip width | Produce exact multiples of 32 and center content |
| Wrong frame position | Extracted `*.png` filenames | Preserve strict level ordering and naming |
| Wrong border color | `LEVEL_HEX` and CSS variables | Update palette and run palette assertions |
| Wrong ore color | `ORE_HEX` and tint note | Update palette, test, request, and ramp together |
| Blank icon | Filename in `assets/` | Match exact key and rebuild Vite |
| Ramp assertion failure | `EXPECTED_RAMP` and original grayscale shape | Regenerate and reapply once from clean input |
| Blank asteroid or stale reference | Caller resolving an asteroid image | Route through `asteroidSeed()` / `asteroidShape()` and `CANVAS_COLORS` |

## Conclusion

The bridge from generated art to screen display remains deliberately separated into production, normalization, palette, and client-resolution phases — but the asteroid is now a fourth, fully procedural branch rather than an art-file artifact. Stability still depends on maintaining the contracts that span multiple locations:

1. Strip geometry must match `N × 32` so `normalize_sprite_strip.py` extracts intact frames.
2. Base-hall backgrounds must be resized to `360×640`, never cut.
3. Gray-base ore and enhancer shapes must be colored by an eight-step brightness ramp tied to `ORE_HEX` and type-specific mapping rules, with the 4th–96th percentile normalization preserved.
4. Stable PNG filenames must match template keys so `icon()` can resolve resources deterministically.
5. The asteroid must not be sought as an `art/requests` declaration or a static `*.png`; obtain it through `asteroidSeed` and `asteroidShape` and draw it from `CANVAS_COLORS`.

Because `palette.ts` anchors CSS, canvas colors, faction identity, and tests, and because `recolor_ore.py` compares stored PNGs to expected ramp mathematics, color and level changes are rarely isolated. The safest workflow treats the palette, request JSON, stored PNGs, recolor expectations, and client keys as one coherent unit — verify each endpoint rather than assuming one successful step guarantees a successful display. Removing an art asset like `art/requests/asteroid.json` is a valid, targeted operation; it affects only callers still looking for a file, not the strip, base-hall, or recolor portions of this pipeline.