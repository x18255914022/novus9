---
title: "Prompt Authoring & Art Direction"
source: qoder-repowiki
slug: "art-prompt-authoring"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "art-content-pipeline"
---
# Prompt Authoring & Art Direction

<cite>
**Referenced Files in This Document**
- [art/prompts.md](../../../art/prompts.md)
- [art/requests/ore.json](../../../art/requests/ore.json)
- [art/requests/drills.json](../../../art/requests/drills.json)
- [art/requests/enhancers.json](../../../art/requests/enhancers.json)
- [art/requests/structures.json](../../../art/requests/structures.json)
- [art/requests/weapons-crystal.json](../../../art/requests/weapons-crystal.json)
- [art/requests/weapons-vortex.json](../../../art/requests/weapons-vortex.json)
- [art/requests/nav-icons.json](../../../art/requests/nav-icons.json)
- [art/requests/enhancer-levels.json](../../../art/requests/enhancer-levels.json)
- [art/requests/base-crystal.json](../../../art/requests/base-crystal.json)
- [art/requests/base-vortex.json](../../../art/requests/base-vortex.json)
- [art/requests/base-shadow.json](../../../art/requests/base-shadow.json)
- [art/requests/ore-levels.json](../../../art/requests/ore-levels.json)
- [art/requests/processor.json](../../../art/requests/processor.json)
- [art/requests/radar-map-icons.json](../../../art/requests/radar-map-icons.json)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Authoritative Brief and Global Constraints](#authoritative-brief-and-global-constraints)
3. [Request File Layout](#request-file-layout)
4. [Matrix Connector Contract](#matrix-connector-contract)
5. [PixelLab MCP Contract](#pixellab-mcp-contract)
6. [Master Table of Strips](#master-table-of-strips)
7. [Aspect Ratio Constraint and the 5:1 / 4:1 Specification](#aspect-ratio-constraint-and-the-51--41-specification)
8. [Alpha Handling and the `-cut.png` Convention](#alpha-handling-and-the-cutpng-convention)
9. [Special Case: drills.png and weapons-crystal.png Regressions](#special-case-drillspng-and-weapons-crystalpng-regressions)
10. [Level-Based Icon Sets and Recoloring](#level-based-icon-sets-and-recoloring)
11. [Dependency Overview](#dependency-overview)
12. [Performance Considerations](#performance-considerations)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Checklist for Submitting a New .json Request File](#checklist-for-submitting-a-new-json-request-file)
15. [Conclusion](#conclusion)

## Introduction

The Novus-9 art pipeline generates two distinct asset families through two different generators, and both are governed by one document: **`art/prompts.md`**. That file states the global style constraints, records every strip and base background as a master table with its literal prompt, and documents the non-obvious engine limitations that cause failures — most notably the generator rejecting any `aspect_ratio` outside 1:3–3:1 and the model returning opaque alpha values instead of real transparency.

This page explains how those rules map onto the `.json` request files under `art/requests/`, why certain fields such as `area` and `output_format` are mandatory rather than optional, and how authors author new requests without breaking the strip slicing or alpha-handling stages that follow generation.

## Authoritative Brief and Global Constraints

`art/prompts.md` is the single source of truth for this section. It opens with a style statement applying to *all* generations:

- crisp pixel art
- limited palette
- dark space sci-fi
- no text
- transparent background

It also declares an **English-only prompt rule**: every prompt must be written in English exactly in the form it will be submitted to `connector__matrix__generate_image`. The same prompts are duplicated into nearby JSON files (`art/requests/<name>.json`) so that generation can be reproduced from JSON alone. Every entry in the master table carries its full natural-language description; the brief therefore acts as both specification and prompt registry.

The brief additionally records the output resolution policy up front: base backgrounds are scaled down to 360×640 *without* being cut into frames, whereas strips are split into fixed 32×32 frames by `normalize_sprite_strip.py` from the game-studio plugin.

**Section sources**
- [art/prompts.md:1-18](../../../art/prompts.md#L1-L18)

## Request File Layout

Two fundamentally different JSON shapes exist, and choosing the wrong one for an asset is the most common first error.

| Shape | Used for | Generator | Top-level keys |
|---|---|---|---|
| Strip / background | Sprite strips and base interiors | `connector__matrix__generate_image` | `prompt`, `aspect_ratio`, `area`, `output_format`, `output_file` |
| Single icon | One 32×32 sprite | `create_image_pixen` (PixelLab MCP) | `tool`, plus either a per-icon object array or `params` + `shapes` |

```mermaid
flowchart TD
    Start(["New asset needed"]) --> Kind{"Strip<br/>or base interior?"}
    Kind -->|"Yes"| Matrix["Connector contract:<br/>prompt / aspect_ratio / area / output_format / output_file"]
    Kind -->|"No - 32x32 icon"| Pixellab{"Batched shapes?"}
    Pixellab -->|"Flat list"| Flat["Per-icon objects with<br/>width / height / no_background<br/>/ outline / detail / seed / output_file"]
    Pixellab -->|"Shared config"| Shared["top-level params block<br/>plus shapes[] entries"]
    Matrix --> Raw["art/raw/<name>.png"]
    Flat --> Client["apps/client/src/assets/<name>.png"]
    Shared --> Client
    Raw --> Alpha["connector__matrix__remove_image_background"]
    Alpha --> Cut["art/raw/<name>-cut.png"]
    Cut --> Split["normalize_sprite_strip.py<br/>32x32 frames"]
    Split --> Client
```

The key observation is that **the request does not always mirror the brief table directly** — the brief is the canonical wording, and the JSON captures the exact fields the chosen generator requires. For PixelLab assets the `params` block (as used in `enhancer-levels.json`, `processor.json`, and `radar-map-icons.json`) is preferred when several icons share identical resolution, outline, and detail settings.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

## Matrix Connector Contract

Every strip and base interior follows the same five-field contract sent to `connector__matrix__generate_image`.

| Field | Purpose | Typical Value |
|---|---|---|
| `prompt` | Natural-language description submitted verbatim to the model | Must embed the five style keywords and describe each subject explicitly |
| `aspect_ratio` | Canvas proportion supplied to the generator | `"3:1"` for strips, `"9:16"` for base interiors |
| `area` | Target resolution bucket | `"2K"` |
| `output_format` | Output container format | `"png"` |
| `output_file` | Destination filename mapping to `art/raw/<output_file>` | e.g. `"ore.png"`, `"drills.png"` |

Because the model fills fully opaque regions with `alpha = 255` everywhere rather than emitting a usable alpha channel, **both `area: "2K"` and `output_format: "png"` are mandatory**: only PNG preserves the raw RGBA data the later `remove_image_background` pass inspects, and only 2K resolution provides sufficient surface area for the smallest target (32×32 icons) up through the largest (360×640 base backgrounds).

```mermaid
flowchart TD
    Start(["Author writes <name>.json"]) --> CheckPrompt["Prompt is in English<br/>and includes style keywords"]
    CheckPrompt --> CheckRatio{"aspect_ratio inside<br/>1:3–3:1?"}
    CheckRatio -->|"No"| Reject["Reject — spec may say 5:1,<br/>engine accepts 1:3–3:1"]
    CheckRatio -->|"Yes"| CheckFormat{"output_format == 'png'?"}
    CheckFormat -->|"No"| Reject2["Reject — default is jpeg,<br/>no alpha possible"]
    CheckFormat -->|"Yes"| Send["Submit to connector__matrix__generate_image"]
    Send --> Raw["art/raw/<name>.png"]
    Raw --> HasAlpha{"Real alpha detected?"}
    HasAlpha -->|"No"| RemoveBG["connector__matrix__remove_image_background"]
    HasAlpha -->|"Yes"| SkipBG["Skip background removal"]
    RemoveBG --> Cut["art/raw/<name>-cut.png"]
    SkipBG --> Cut
    Cut --> Frames["normalize_sprite_strip.py<br/>split into 32x32 frames"]
    Frames --> Final(["Final sprite frames"])
    Reject --> End
    Reject2 --> End
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## PixelLab MCP Contract

Single 32×32 icons bypass Matrix entirely and go through `create_image_pixen` on the PixelLab MCP side. There is no `aspect_ratio` or `area`; resolution comes from explicit `width` and `height`, and transparency comes from `no_background: true` rather than from post-generation background removal.

| Parameter | Meaning | Typical Value |
|---|---|---|
| `width` / `height` | Render dimension | `32`, `32` |
| `no_background` | Request transparency | `true` |
| `outline` | Edge treatment strategy | `"selective outline"` or `"single color black outline"` |
| `detail` | Fidelity budget | `"low detail"` |
| `seed` | Reproducibility key | Integer, unique per icon |
| `output_file` | Destination path | e.g. `"nav-mine.png"` |

The difference between the two contracts is structural rather than superficial:

- Matrix expects one request object whose meaning lives in `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file`.
- PixelLab expects either an array of self-contained icon objects or, for batched sets, a top-level `params` block repeated across many `shapes`, where each shape supplies only `level`, `seed`, and `prompt`.

`enhancer-levels.json` demonstrates the shared-params variant: one `params` block fixes `width`, `height`, `no_background`, `outline`, and `detail`, and each `shape` varies just `level`, `seed`, and `prompt`. `processor.json` and `radar-map-icons.json` use the same `params`-plus-`requests` pattern with fewer entries. `nav-icons.json` uses the flat-array pattern where every object repeats all six shared parameters alongside its own `seed` and prompt.

```mermaid
classDiagram
    class MatrixRequest {
        +string prompt
        +string aspect_ratio
        +string area
        +string output_format
        +string output_file
    }
    class PixellabIcon {
        +string tool
        +string prompt
        +int width
        +int height
        +boolean no_background
        +string outline
        +string detail
        +int seed
        +string output_file
    }
    class PixellabSet {
        +string tool
        +object params
        +Shape[] shapes
        +Tint tint
    }
    class Tint {
        +string note
        +string[] types
        +string output_pattern
    }

    MatrixRequest : "connector__matrix__generate_image"
    PixellabIcon : "create_image_pixen"
    PixellabSet : "create_image_pixen"
    PixellabSet ..> Shape : "many entries"
    PixellabSet ..> Tint : "recolor metadata"
```

**Section sources**
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)
- [art/requests/processor.json:1-17](../../../art/requests/processor.json#L1-L17)
- [art/requests/radar-map-icons.json:1-22](../../../art/requests/radar-map-icons.json#L1-L22)

## Master Table of Strips

The following table consolidates the entries documented in `art/prompts.md` alongside their concrete JSON files and frame geometry. All strips use `aspect_ratio: "3:1"` and slice into fixed 32×32 frames.

| File | `aspect_ratio` | Slots | Frame Size | Subject | Source |
|---|---|---|---|---|---|
| `ore.png` | 3:1 | 5 | 32×32 | Ore chunks — red, blue, green, dark grey, golden rare | [art/requests/ore.json](../../../art/requests/ore.json) |
| `enhancers.png` | 3:1 | 4 | 32×32 | Glowing crystal sockets — red power, blue precision, green flow, dark resonance | [art/requests/enhancers.json](../../../art/requests/enhancers.json) |
| `structures.png` | 3:1 | 4 | 32×32 | Small base buildings — storage silo, energy reactor, antenna station, teleporter pad | [art/requests/structures.json](../../../art/requests/structures.json) |
| `drills.png` | 3:1 | 5 | 32×32 | Mining drills from simple to advanced (pickaxe, hand drill, drill rig, tracked drill, advanced drill) | [art/requests/drills.json](../../../art/requests/drills.json) |
| `weapons-crystal.png` | 3:1 | 3 | 32×32 | Blade, rifle, heavy cannon in red industrial style | [art/requests/weapons-crystal.json](../../../art/requests/weapons-crystal.json) |
| `weapons-vortex.png` | 3:1 | 3 | 32×32 | Blade, rifle, heavy cannon in blue sleek style | [art/requests/weapons-vortex.json](../../../art/requests/weapons-vortex.json) |
| `weapons-shadow.png` | 3:1 | 3 | 32×32 | Blade, rifle, heavy cannon in green shadowy style | [art/prompts.md](../../../art/prompts.md) |
| `base-crystal.png` | 9:16 | tile (not cut) | 360×640 scaled | Asteroid base hall interior, red faction | [art/requests/base-crystal.json](../../../art/requests/base-crystal.json) |
| `base-vortex.png` | 9:16 | tile (not cut) | 360×640 scaled | Asteroid base hall interior, blue faction | [art/requests/base-vortex.json](../../../art/requests/base-vortex.json) |
| `base-shadow.png` | 9:16 | tile (not cut) | 360×640 scaled | Asteroid base hall interior, green faction | [art/requests/base-shadow.json](../../../art/requests/base-shadow.json) |

**Why slots matter more than the listed aspect ratio.** Frames are always sliced into fixed 32×32 cells regardless of canvas aspect ratio, so changing the canvas from the spec's 5:1/4:1 to the engine's 3:1 does not alter the visual result — it only makes each cell narrower. Five icons in a 3:1 strip produce narrower-than-spec cells, but the slot count stays correct. This is why the brief can state 5:1/4:1 while every working request hardcodes 3:1.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)
- [art/requests/drills.json](../../../art/requests/drills.json)

## Aspect Ratio Constraint and the 5:1 / 4:1 Specification

The brief documents the intended proportions for strips as 5:1 and 4:1, but `connector__matrix__generate_image` rejects any `aspect_ratio` outside the range 1:3–3:1. The practical consequence is that the spec value must never be written verbatim into a request: **use `3:1` for all strips**.

Because slicing normalizes to the number of slots, the effective symbol size is determined by slot count, not by canvas width. This means the constraint is a *rejection wall*, not a design requirement — the visual identity of a strip is preserved at 3:1 and only the cell aspect changes. Base interiors are a separate case: they use `9:16` and are explicitly *not* passed through the strip cutter; they are scaled to 360×640 instead.

```mermaid
flowchart LR
    Spec["Spec calls out 5:1 / 4:1"] --> Engine["generator rejects outside 1:3–3:1"]
    Engine --> Accepted["Use 3:1 for all strips"]
    Accepted --> Slices["normalize_sprite_strip.py slices by slot count"]
    Slices --> Result["Visual identity preserved; cell width differs from spec"]
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Alpha Handling and the `-cut.png` Convention

The matrix model draws transparency using checkerboard-style pixels rather than emitting an alpha channel, so raw PNG outputs carry `alpha = 255` across the whole image. The remedy is the dedicated tool `connector__matrix__remove_image_background`, which runs after generation and produces a second artifact in the same directory:

- `art/raw/<name>.png` → raw generation from Matrix.
- `art/raw/<name>-cut.png` → the same content, rewritten with a genuine alpha channel.

Base interiors deliberately skip this step because they are opaque by design. The two filenames are not cosmetic — they encode the entire raw-versus-alpha distinction and are consumed by downstream normalization code, so adding or renaming one without the other breaks the pipeline.

```mermaid
stateDiagram-v2
    [*] --> RawPng : "connector__matrix__generate_image"
    RawPng --> Inspect : "read alpha channel"
    Inspect --> HasAlpha : "alpha < 255 detected"
    Inspect --> Opaque : "alpha = 255 everywhere"
    HasAlpha --> CopyAsIs : "copy as-is to <name>-cut.png"
    Opaque --> RemoveBg : "connector__matrix__remove_image_background"
    RemoveBg --> CutPng : "art/raw/<name>-cut.png"
    CopyAsIs --> Split : "normalize_sprite_strip.py"
    CutPng --> Split
    Split --> [*]
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Special Case: drills.png and weapons-crystal.png Regressions

These two strips are the canonical regression example in the brief. They were originally generated with prompts that did not force centered placement inside individual cells, so when `normalize_sprite_strip.py` sliced the strip, the silhouette of one frame bled into its neighbor:

- Drill handle appearing in the first frame's right edge.
- A broken drill fragment appearing in the second frame.

Both strips were rebaked exactly once with an explicit instruction that **each icon must be centered inside its own equal-width cell**, paired with requirements for clear gaps between icons and clear margins at both ends. After rebaking, every frame was validated against a per-slot bounding-box check confirming no pixel touches the slot boundary; all subsequent strips were accepted on first attempt.

This established the recurring authoring rule applied to every future multi-subject strip: always center each subject inside its own fractional cell and demand visible margins. Without that phrasing, the strip cutter silently produces misaligned frames.

```mermaid
flowchart TD
    First["First generation<br/>no centering instruction"] --> Slice["strip sliced into equal-width cells"]
    Slice --> Bleed{"Silhouette crosses<br/>slot boundary?"}
    Bleed -->|"Yes"| Rebake["Rebake with explicit<br/>'centered inside own equal-width cell'<br/>+ clear gaps and margins"]
    Bleed -->|"No"| Accept["Accept asset"]
    Rebake --> Bbox["per-slot bbox validation:<br/>no pixel touches slot edge"]
    Bbox --> Pass{"All frames pass?"}
    Pass -->|"Yes"| Accept
    Pass -->|"No"| Iterate["Adjust prompt and regenerate"]
    Iterate --> Bbox
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Level-Based Icon Sets and Recoloring

The pipeline evolved from a set of hand-authored single-color icons to grayscale-symbol + recolor-at-runtime assets. The relevant files are `ore-levels.json` and `enhancer-levels.json`, both produced through `create_image_pixen` at 32×32 with `no_background: true`, `outline: "single color black outline"`, and `detail: "low detail"`. Each category ships five grayscale monochrome forms (`ore-<color>-<level>.png`, `enhancer-<type>-<level>.png`), with seeds and prompts recorded alongside the request files.

Runtime recoloring works by brightness quantization of the grayscale input: normalization over a percentile range, 8 discrete steps, interpolation along a ramp. Ore ramps derive from `ORE_HEX` (with `black` getting a darker ramp matching its historical icon), while enhancer types use `might` → red, `precision` → blue, `flow` → green, and `resonance` → purple. The result is 7–8 colors plus a transparent background per final icon. The `tint` block in the JSON encodes the type list and the output filename pattern that the build stage expands.

```mermaid
flowchart LR
    Gen["Grayscale monochrome icon<br/>from create_image_pixen"] --> Percentiles["Normalize brightness<br/>over percentiles"]
    Percentiles --> Steps["Quantize into 8 steps"]
    Steps --> Ramp["Interpolate along ramp<br/>for target type"]
    Ramp --> Final["7-8 colors<br/>plus transparent background"]
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)
- [art/requests/enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

## Dependency Overview

Every `.json` file under `art/requests/` depends on `art/prompts.md` for its valid parameter vocabulary, its exact style wording, and the authoritative list of assets. The level-based `*-levels.json` files add a further dependency on the runtime recolor logic and tint tables.

```mermaid
graph LR
    PROMPTS["art/prompts.md"]
    STRIPS["ore / drills / enhancers<br/>/ structures / weapons-*"]
    BASES["base-crystal / base-vortex<br/>/ base-shadow"]
    ICONS["nav-icons"]
    LEVELS["ore-levels / enhancer-levels"]
    SINGLE["processor / radar-map-icons"]

    PROMPTS --> STRIPS
    PROMPTS --> BASES
    PROMPTS --> ICONS
    PROMPTS --> LEVELS
    PROMPTS --> SINGLE
    LEVELS --> RECOLOR["runtime recolor<br/>brightness quantization + ramps"]
```

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Performance Considerations

- **Resolution headroom.** `area: "2K"` is sized to comfortably cover both the smallest target (32×32) and the largest (360×640 base interiors). Doubling `area` would approximately double generation time and VRAM usage with no visible benefit for these targets, so keep `area` at `2K` unless a new asset genuinely requires more surface.
- **PNG overhead.** `output_format: "png"` is mandatory whenever transparency matters, but PNG files are larger than JPEG. Because every strip is immediately post-processed into a cut file with real alpha, requesting a smaller format buys nothing.
- **Batch versus per-icon.** Matrix strips batch multiple subjects into one call, reducing round-trips. PixelLab icons are inherently one-per-call; grouping via a shared `params` block avoids repeating fields but does not reduce API calls. Prefer Matrix strips when the number of subjects is small and the layout is linear.
- **Alpha-pass cost.** Background removal runs once per generated strip. Opaque base interiors skip it, saving a post-processing step. Authors should never mark an opaque base tile as needing alpha removal.

## Troubleshooting Guide

### Blank Images

A blank or fully white image almost always means the transparency request was omitted or incorrect:

- For Matrix strips: confirm `output_format` is `"png"` (JPEG has no alpha channel at all) and that the prompt contains `transparent background`.
- Confirm the background removal pass ran and produced a `-cut.png` variant next to `<name>.png`.
- For PixelLab icons: verify `no_background: true` is present in every object or in the shared `params` block, and that both `width` and `height` are `32`.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)
- [art/requests/nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)

### Wrong Aspect Ratio

If a strip renders squished or stretched, the likely cause is writing the spec value (`5:1` or `4:1`) directly into `aspect_ratio`. The engine rejects anything outside 1:3–3:1, so always use `3:1` for strips. The spec's higher ratios describe intended proportions only; the slice operation normalizes to the number of slots, so the visual result is equivalent even though the canvas is narrower. Base interiors should use `9:16` and must not go through the strip cutter — they are scaled to 360×640 instead.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

### Missing Alpha or Jagged Edges

When edges look jagged or semi-transparent pixels remain where a sprite should be fully opaque, the background removal step either did not run or the raw image contained no detectable background color:

1. Confirm the raw `<name>.png` exists and was produced by Matrix.
2. Confirm a matching `<name>-cut.png` exists in the same directory.
3. Verify the model actually drew checkerboard-style transparency; if the model filled everything solid, no amount of removal will find a background.

Remember the documented model behavior: the model paints transparency as pixel values rather than emitting an alpha channel, so the `-cut.png` stage is not optional for strips — it is required to obtain a usable alpha channel.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

### Silhouettes Bleeding Across Slots

A symptom identical to the `drills.png` / `weapons-crystal.png` regression is a subject crossing a slot boundary after slicing. Fix by adding the centering clause to the prompt — "each icon centered inside its own equal-width cell" plus "clear gaps and clear margins at both ends" — then regenerate and validate per-slot bounding boxes. See the special case section for the full sequence.

**Section sources**
- [art/prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Checklist for Submitting a New .json Request File

Before submitting, walk through these items in order. Each maps to a specific failure mode described above.

1. **Choose the right generator.** Use Matrix (`connector__matrix__generate_image`) for strips and base interiors. Use PixelLab MCP (`create_image_pixen`) for single 32×32 icons. Do not mix them.
2. **Write the prompt in English only**, and mirror it exactly into the JSON. Do not insert translations or comments inside the prompt string.
3. **Include the style keywords** — `crisp pixel art`, `limited palette`, `no text`, `transparent background` — inside the prompt so the model produces consistent results.
4. **Set `aspect_ratio` correctly** — `3:1` for strips, `9:16` for base interiors. Never write `5:1` or `4:1` even if the spec says so.
5. **Set `area: "2K"`** unless you have a measured reason to change it.
6. **Set `output_format: "png"`** — mandatory for any asset needing transparency.
7. **Set `output_file`** consistently with `art/raw/<name>.png`. The filename drives both the raw output and the subsequent `-cut` artifact.
8. **Center each subject in its own fractional cell** for every multi-subject strip. Add the phrase about equal-width cells, clear gaps, and margins. Treat this as mandatory for any new strip, following the `drills.png` / `weapons-crystal.png` precedent.
9. **Pick a stable `seed`** for every PixelLab icon request. Seeds enable exact reproduction of a symbol and must be committed alongside the request.
10. **Verify naming conventions:**
    - Strips: `art/raw/<name>.png` (raw) and `art/raw/<name>-cut.png` (with alpha).
    - Icons: direct output into `apps/client/src/assets/<icon-name>.png` resolved through lookup keys such as `nav-<id>`.
11. **Validate the output visually before committing** — confirm no silhouette crosses a slot boundary, no text leaked through, and the alpha channel is usable.
12. **Confirm the `.json` file is placed under `art/requests/`** and named after the `output_file` stem (e.g., `ore.json` ↔ `ore.png`).
13. **Cross-check against `art/prompts.md`** — the master table there is the reference of record; if your new asset is not listed, add it.

## Conclusion

The Novus-9 art pipeline is compact but exact, and every ambiguity is anchored in `art/prompts.md`. That single file enforces English-only prompts, uniform pixel-art styling, and an exact contract with two generators that differ in nearly every field: Matrix takes `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file`; PixelLab MCP takes `width`, `height`, `no_background`, `outline`, `detail`, `seed`, and `output_file`. Understanding that division lets an author predict whether an asset will become a sliced strip or a standalone icon before a single request is filed.

The recurring lessons recorded in the brief are equally important: the 1:3–3:1 aspect-ratio rejection wall, the `area: "2K"` and `output_format: "png"` duopoly that makes transparency possible, the `drills.png` / `weapons-crystal.png` regression that taught authors to force per-cell centering, and the two-file naming pair `<name>.png` / `<name>-cut.png` that encodes the raw-versus-alpha distinction. Following the checklist above keeps every new asset compatible with the strip cutter, the alpha remover, and the client-side asset loader.