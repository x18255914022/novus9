---
title: "Art & Content Pipeline"
source: qoder-repowiki
slug: "art-content-pipeline"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Art & Content Pipeline

<cite>
**Referenced Files in This Document**
- [prompts.md](../../../art/prompts.md)
- [build.py](../../../art/models/santa-chooty/build.py)
- [render_preview.py](../../../art/models/santa-chooty/render_preview.py)
- [verify.py](../../../art/models/santa-chooty/verify.py)
- [recolor_ore.py](../../../art/recolor_ore.py)
- [asteroid.json](../gameplay-systems/asteroid-generator.md)
- [base-crystal.json](../../../art/requests/base-crystal.json)
- [base-shadow.json](../../../art/requests/base-shadow.json)
- [base-vortex.json](../../../art/requests/base-vortex.json)
- [drills.json](../../../art/requests/drills.json)
- [enhancers.json](../../../art/requests/enhancers.json)
- [structures.json](../../../art/requests/structures.json)
- [weapons-crystal.json](../../../art/requests/weapons-crystal.json)
- [weapons-vortex.json](../../../art/requests/weapons-vortex.json)
- [weapons-shadow.json](../../../art/requests/weapons-shadow.json)
- [nav-icons.json](../../../art/requests/nav-icons.json)
- [processor.json](../../../art/requests/processor.json)
- [radar-map-icons.json](../../../art/requests/radar-map-icons.json)
- [ore-levels.json](../../../art/requests/ore-levels.json)
- [enhancer-levels.json](../../../art/requests/enhancer-levels.json)
- [palette.ts](../../../shared/src/palette.ts)
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [assets.ts](../../../apps/client/src/assets.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Artist Workflow](#artist-workflow)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

The art and content pipeline for Novus-9 is split into two coordinated tracks. The first produces game assets: pixel icons, sprite strips, three-dimensional character models, backgrounds, and level textures. The second converts those assets into a small set of JSON request definitions plus TypeScript types and palette tables that both the shared simulation and client code consume.

`art/prompts.md` is the authoritative authoring contract. It declares the generation style, every prompt string, aspect-ratio rule, regeneration history, transparency handling, and which outputs belong to the image-generation model versus the PixelLab MCP tool. `art/requests` holds one JSON manifest per asset family, so each PNG can be reproduced from source without consulting commit history.

The 3D track under `art/models/santa-chooty` converts an existing RFDB GLB export into a PBR-ready asset with one mesh, one material, metric scale, and consistent skinning. That track has its own build script, preview renderer, and verification step.

Finally, `art/recolor_ore.py` updates already-shaped grayscale ore and enhancer sprites to follow the current palette ramp instead of regenerating art. The final visual result depends on `shared/src/palette.ts`, whose hex values drive CSS variables, canvas colors, faction identity, and the same values that recolor_ore uses as the old and new base colors.

## Project Structure

```mermaid
flowchart LR
    A["art/prompts.md<br/>style + prompts"] --> B["art/requests/*.json"]
    B --> C["connector__matrix__generate_image"]
    C --> D["generated PNG artifacts"]
    D --> E["apps/client/src/assets/*.png"]
    E --> F["vite inline build"]
    G["art/models/santa-chooty/build.py"] --> H["santa-chooty.glb"]
    H --> I["santa-chooty-basecolor.png"]
    J["art/models/santa-chooty/render_preview.py"] --> K["preview images"]
    L["art/models/santa-chooty/verify.py"] --> H
    M["art/recolor_ore.py"] --> N["shared/src/palette.ts"]
    O["shared/src/types.ts"] --> P["shared/src/config.ts"]
```

The repository organizes artifacts by purpose rather than by engine.

| Directory | Responsibility |
|---|---|
| `art/prompts.md` | Generation style, prompts, aspect ratios, regeneration notes, transparency rules, and tool routing. |
| `art/requests` | JSON manifests used to reproduce every icon, weapon, structure, base background, nav item, and level-set asset. |
| `art/models/santa-chooty` | 3D asset build, preview rendering, and equivalence verification. |
| `art/recolor_ore.py` | Palette-aligned recoloring utility for ore and enhancer levels. |
| `shared/src` | Shared types, palette, and balance configuration consumed by both server and client simulations. |
| `apps/client/src` | Sprite assets, asset resolution, and UI logic that render the final display. |

**Section sources**
- [prompts.md:1-86](../../../art/prompts.md#L1-L86)

## Core Components

### `art/prompts.md`: Direction Brief and Authoring Contract

The file begins with the unified generation style: crisp pixel art, limited palette, dark space sci-fi, no text, transparent background. Every outgoing prompt string must be exactly what is sent through `connector__matrix__generate_image`.

The central table maps output filenames to `aspect_ratio` and the complete English prompt. Strip assets — ore chunks, enhancer sockets, structures, drills, and weapons — use `3:1`; base backgrounds use `9:16`.

Important authoring constraints documented here are:

- Strip images must not generate frames where the icon silhouette touches the frame edge; this was previously broken for `drills.png` and `weapons-crystal.png`.
- Models do not emit alpha channels; they draw a checkerboard. Transparent strips and the asteroid are therefore additionally passed through `remove_image_background`, while opaque base backgrounds intentionally skip background removal.
- Aspect ratio support is limited to 1:3–3:1, so historically requested 5:1 and 4:1 strips were produced at 3:1. The consumer slice logic still divides the canvas into the correct number of slots.
- Requests include `output_format: png` and `area: 2K` because JPEG would discard transparency and only 2K resolution is needed for 32×32 icons and 360×640 base backgrounds.
- Lower navigation icons are generated differently, through `create_image_pixen`, with explicit width, height, outline mode, detail level, and seed.
- Ore and enhancer levels are gray shape sets colored at runtime, while individual single-purpose icons such as the processor, radar dish, and upgrade map also come from `create_image_pixen`.

**Section sources**
- [prompts.md:1-86](../../../art/prompts.md#L1-L86)

### `art/requests`: Reproducible Request Definitions

Each request file contains either:

- `requests`: an array of image-generation entries, or
- `tool` and `params` describing the `create_image_pixen` tool, with either nested `requests` or `shapes` and an optional `tint` block.

For image-generation files, the fields are `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file`. For the Level-driven and icon-based tools, the top-level keys describe the generator and per-item variation.

| File | Generator | Output Role |
|---|---|---|
| `ore.json` | Image generator | Horizontal strip of five ore colors |
| `enhancers.json` | Image generator | Horizontal strip of four enhancer socket variants |
| `structures.json` | Image generator | Storage silo, energy reactor, antenna station, teleporter pad |
| `drills.json` | Image generator | Pickaxe through advanced drill |
| `weapons-crystal.json` | Image generator | Crystal weapon set |
| `weapons-vortex.json` | Image generator | Vortex weapon set |
| `weapons-shadow.json` | Image generator | Shadow weapon set |
| `base-crystal.json` | Image generator | Red industrial base background |
| `base-vortex.json` | Image generator | Blue sleek base background |
| `base-shadow.json` | Image generator | Green shadowy base background |
| `nav-icons.json` | `create_image_pixen` | Mine, base, drill, communications, profile icons |
| `processor.json` | `create_image_pixen` | Processing station icon |
| `radar-map-icons.json` | `create_image_pixen` | Radar station and upgrade map icons |
| `ore-levels.json` | `create_image_pixen` | Five grayscale ore shapes tinted by color ramp |
| `enhancer-levels.json` | `create_image_pixen` | Five grayscale enhancer shapes tinted by type ramp |

Level-driven manifests differ slightly: they share common `width`, `height`, `no_background`, `outline`, and `detail` parameters, then declare `shapes` or nested `requests`. The ore manifest lists `red`, `blue`, `green`, `black`, and `rare`; the enhancer manifest lists `might`, `precision`, `flow`, and `resonance`. Both include an output pattern pointing to `apps/client/src/assets/`.

**Section sources**
- [drills.json:1-11](../../../art/requests/drills.json#L1-L11)
- [weapons-crystal.json:1-11](../../../art/requests/weapons-crystal.json#L1-L11)
- [base-shadow.json:1-11](../../../art/requests/base-shadow.json#L1-L11)
- [structures.json:1-11](../../../art/requests/structures.json#L1-L11)
- [nav-icons.json:1-59](../../../art/requests/nav-icons.json#L1-L59)
- [processor.json:1-17](../../../art/requests/processor.json#L1-L17)
- [radar-map-icons.json:1-22](../../../art/requests/radar-map-icons.json#L1-L22)
- [ore-levels.json:1-42](../../../art/requests/ore-levels.json#L1-L42)
- [enhancer-levels.json:1-42](../../../art/requests/enhancer-levels.json#L1-L42)

### `shared/src/palette.ts` and `types.ts`

Palette and type declarations are part of the shared artifact surface because the same names and colors appear in artwork, CSS, and canvas rendering.

- `OreColor` and `OreLevel` come from `types.ts`.
- `ORE_HEX` and `ORE_RGB` define red, blue, green, black, and rare.
- `FACTION_RGB` binds crystal to red, vortex to blue, and shadow to green.
- `LEVEL_HEX` defines five level outline colors distinct from ore colors.
- `UI_COLORS`, `TERMINAL_HEX`, and their CSS variable maps feed the “Sci-Fi Terminal” theme.
- Canvas helpers like `shadeHex` and `rgbaHex` convert hex values for procedural drawing.

This means changing `ore-red` or `enhancer-might` is not only an art change; it changes gameplay label coloring, faction shading, and the palette recoloring script’s expected base colors.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [types.ts:1-10](../../../shared/src/types.ts#L1-L10)

## Architecture Overview

```mermaid
graph TB
    subgraph "Brief and Manifest"
        Prompts["art/prompts.md"]
        Requests["art/requests/*.json"]
    end

    subgraph "Art Generation"
        ModelGen["connector__matrix__generate_image"]
        Pixen["PixelLab create_image_pixen"]
        Alpha["remove_image_background"]
    end

    subgraph "Sprite Assets"
        ClientAssets["apps/client/src/assets/*.png"]
        AssetMap["apps/client/src/assets.ts"]
    end

    subgraph "Shared Visual Contract"
        Palette["shared/src/palette.ts"]
        Types["shared/src/types.ts"]
        Config["shared/src/config.ts"]
    end

    Prompts --> Requests
    Requests --> ModelGen
    Requests --> Pixen
    ModelGen --> Alpha
    Alpha --> ClientAssets
    Pixen --> ClientAssets
    ClientAssets --> AssetMap
    AssetMap --> Types
    AssetMap --> Palette
    Palette --> Config
```

Generation follows a deliberate order:

1. Write or update the style rule and prompt in `prompts.md`.
2. Add or modify the corresponding JSON entry in `art/requests`.
3. Run the generator referenced by that file.
4. Remove the synthetic background for transparency-sensitive assets.
5. Place final PNG frames into `apps/client/src/assets`.
6. Validate that the palette hex values match the new art or the updated ramp.
7. Rebuild the client so assets become inlined data URIs.

The 3D branch is separate. `build.py` consumes a source GLB and texture atlas, produces a normalized glTF model, and writes loose texture PNGs. `render_preview.py` serves those assets through a local browser page and captures before-and-after screenshots. `verify.py` independently reconstructs world-space positions and checks UV color correspondence, skeleton animation matches, metric placement, mesh consolidation, textures, and joint list equality.

## Detailed Component Analysis

### 3D Build Pipeline: `art/models/santa-chooty/build.py`

`build.py` is responsible for turning the raw `chootysanta_rfdb.glb` export and its paired texture atlases into a game-ready asset. The module docstring documents the intent: PBR output, a single draw call, metric units, Y-up orientation, and one skinned mesh.

Texture processing includes:

- Edge-fill dilation so upscaling does not darken fur edges.
- Lanczos upsampling.
- Unsharp sharpening of the stitched albedo atlas.
- Derivation of a tangent-space normal map from a high-passed detail layer rather than the baked albedo lighting.
- Construction of an occlusion–roughness–metallic (ORM) pack, with brass regions mapped to lower roughness and full metallic.
- Assembly into a combined 1024×2048 basecolor atlas and separate normal and ORM images.

Model processing merges the original twelve meshes into one, remaps U coordinates into the correct atlas half, renormalizes normals, applies inverse-bound matrices for scaled skeleton roots, and keeps animations intact. The target height of 1.80 meters is baked into vertex placement, translation, scale, and inverse bind matrices so the character stands on `y = 0` without wrapper transforms.

The last section of the function logs atlas size, compressed GLB bytes, total texture payload, computed scale, center point, bounding box, and counts of nodes, meshes, materials, animations, and root bones.

```mermaid
flowchart TD
    Start([build.py main]) --> Textures["Upscale, stitch, unsharpen albedo<br/>Generate normal and ORM maps"]
    Textures --> Atlas["Write santa-chooty-basecolor.png,<br/>santa-chooty-normal.png, santachooty-orm.png"]
    Atlas --> ReadModel["Read source GLB metadata and binary"]
    ReadModel --> Merge["Merge 12 meshes,<br/>remap UV halves, normalize normals"]
    Merge --> Metric["Apply target height 1.80 m,<br/>center feet at y = 0"]
    Metric --> Skin["Compute new inverse bind matrices"]
    Skin --> Assem["Assemble glTF buffer,<br/>accessors, views, and animation data"]
    Assem --> Write(["Write santa-chooty.glb"])
```

**Diagram sources**
- [build.py:1-40](../../../art/models/santa-chooty/build.py#L1-L40)
- [build.py:239-290](../../../art/models/santa-chooty/build.py#L239-L290)
- [build.py:291-496](../../../art/models/santa-chooty/build.py#L291-L496)

**Section sources**
- [build.py:1-40](../../../art/models/santa-chooty/build.py#L1-L40)
- [build.py:239-496](../../../art/models/santa-chooty/build.py#L239-L496)

### Preview Renderer: `art/models/santa-chooty/render_preview.py`

The preview script runs a lightweight HTTP handler over `art/models` and loads `<model-viewer>` from a CDN inside Playwright. It launches Chromium with SwiftShader so WebGL rendering does not depend on native drivers.

It renders four jobs:

| Label | Model | Camera orbit | Animation | Output |
|---|---|---|---|---|
| original | Source RFDB export | 180deg orbit, adjusted distance | None | `preview-original-fixed.png` |
| improved | Built GLB | 180deg orbit | None | `preview-after-fixed.png` |
| improved-3q | Built GLB | 38deg orbit | Peace idle | `preview-after-fixed-3q.png` |
| improved-war | Built GLB | 180deg orbit | Ward attack | `preview-after-fixed-war.png` |

Each rendering attempt retries navigation and waits for `loaded` until a timeout is reached. On success it captures the page and appends a labeled overlay. When both original and improved previews succeed, it composes them side-by-side into `preview-compare-fixed.png`.

A critical detail is the orbit distance: the original model has a much larger unit radius than the rebuilt 1.8-meter model, so the distances cannot be identical. The `JOBS` list assigns a distinct distance value for each label so both the legacy and rebuilt models look correctly framed.

```mermaid
sequenceDiagram
    participant User as "Author"
    participant Script as "render_preview.py"
    participant Server as "Local HTTP server"
    participant Browser as "Chromium + model-viewer"
    participant Disk as "Preview images"

    User->>Script: python render_preview.py
    Script->>Server: start serving art/models
    Script->>Browser: launch headless browser with SwiftShader
    loop Four JOBS
        Script->>Server: GET view.html?src=&anim=
        Server-->>Script: HTML template
        Script->>Browser: navigate and wait for loaded
        Browser-->>Script: model rendered
        Script->>Browser: set cameraOrbit
        Script->>Disk: screenshot PNG
    end
    Browser-->>User: close browser
    Script->>Disk: compose preview-compare-fixed.png
```

**Diagram sources**
- [render_preview.py:1-60](../../../art/models/santa-chooty/render_preview.py#L1-L60)
- [render_preview.py:61-120](../../../art/models/santa-chooty/render_preview.py#L61-L120)
- [render_preview.py:121-158](../../../art/models/santa-chooty/render_preview.py#L121-L158)

**Section sources**
- [render_preview.py:1-158](../../../art/models/santa-chooty/render_preview.py#L1-L158)

### Verification: `art/models/santa-chooty/verify.py`

Verification does not compare files byte-for-byte. Instead, it reuses the reader and accessor machinery from `build.py` to reconstruct comparable representations. It checks:

1. **UV mapping**: every original mesh samples the same color from its original atlas half as the consolidated mesh samples from the new combined atlas. Mean difference, 95th percentile, maximum, and the worst mesh are printed.
2. **Skinning**: world-space vertices for rest pose and several animation points must agree within a tight tolerance after scaling and center adjustment.
3. **Metric placement**: height equals 1.80 meters, feet reach `y = 0`, and X/Z bounding boxes are centered around zero.
4. **Structure**: one mesh, one material, matching animation count, matching joint list, and exactly three images.

Failures are collected with labels, printed after all checks, and the script exits nonzero when any check fails. This makes it suitable for automation.

```mermaid
flowchart TD
    Start([verify.py]) --> Load["Load source GLB<br/>and new GLB"]
    Load --> UV["Sample atlas colors along TEXCOORD_0<br/>Compare mean, p95, max"]
    UV --> Skin{"Rest and animated poses<br/>match after scaling?"}
    Skin -->|No| RecordFail["Record failure"]
    Skin -->|Yes| Metrics{"Height 1.80 m?<br/>Feet at y = 0?<br/>Center X/Z ≈ 0?"}
    Metrics -->|No| RecordFail
    Metrics -->|Yes| Structure{"1 mesh, 1 material,<br/>animations equal, joints equal,<br/>3 images?"}
    Structure -->|No| RecordFail
    Structure -->|Pass| Success(["All checks pass"])
    RecordFail --> Exit(["Exit non-zero"])
```

**Diagram sources**
- [verify.py:1-60](../../../art/models/santa-chooty/verify.py#L1-L60)
- [verify.py:61-200](../../../art/models/santa-chooty/verify.py#L61-L200)
- [verify.py:201-238](../../../art/models/santa-chooty/verify.py#L201-L238)

**Section sources**
- [verify.py:1-238](../../../art/models/santa-chooty/verify.py#L1-L238)

### Recolor Utility: `art/recolor_ore.py`

`art/recolor_ore.py` deliberately avoids regenerating art. Its stated responsibility is to map an existing eight-step brightness ramp onto a new base color while preserving shape, pixel grid, silhouette, and transparency.

It maintains:

- `GROUPS`: naming patterns for five ore colors and four enhancer types across levels 1–5.
- `OLD_BASE` and `NEW_BASE`: old and new canonical hex colors.
- `EXPECTED_RAMP`: the exact eight hex colors currently baked into the sprites. If the actual pixel collection differs, the script aborts before rewriting anything.
- `ORE_MULT` and `ORE_WHITE`: the deterministic formula used for ore ramps, validated against the file colors with a permitted channel error.
- `retint`: an HSL-relative retint that preserves warm vs cool character by tracking hue shift relative to the base.
- Round-trip protection: converting a stop from the old base back to the old base must reproduce the original color within one channel unit.

When not run with `--check`, it performs nearest-stop matching and writes updated pixels back to `apps/client/src/assets`. Because the file reads directly from that assets directory, authors should confirm assets are present and committed before running it.

```mermaid
flowchart TD
    Start([recolor_ore.py]) --> Loop["Iterate GROUPS"]
    Loop --> Recover["Collect non-transparent RGBA<br/>Sort by luminance"]
    Recover --> Compare{"Recovered steps<br/>equal EXPECTED_RAMP?"}
    Compare -->|No| Fail["Abort:<br/>ramp mismatch"]
    Compare -->|Yes| Formula{"Ore group<br/>formula validation"}
    Formula --> Mapping["Build old-base → new-base color mapping"]
    Mapping --> RoundTrip{"Round-trip<br/>error ≤ 1/channel?"}
    RoundTrip -->|No| Fail
    RoundTrip -->|Yes| Check{"--check mode?"}
    Check -->|Yes| Success([Check passed])
    Check -->|No| Write["Replace pixels via nearest-stop match"]
    Write --> Success2(["Finish"])
```

**Diagram sources**
- [recolor_ore.py:1-70](../../../art/recolor_ore.py#L1-L70)
- [recolor_ore.py:71-140](../../../art/recolor_ore.py#L71-L140)
- [recolor_ore.py:141-227](../../../art/recolor_ore.py#L141-L227)

**Section sources**
- [recolor_ore.py:1-227](../../../art/recolor_ore.py#L1-L227)

### Request-to-Display Contract

Request files document *what* was asked for; the display contract describes *how* it reaches the player.

- Icon filenames become asset keys after Vite removes the path prefix and `.png` extension.
- `apps/client/src/assets.ts` globs those PNGs and builds an `ASSETS` record.
- `icon(key)` returns an inline image element if found, otherwise empty string. Empty strings let UI components fall back to text labels instead of rendering missing images.
- `shared/src/types.ts` defines stable identifiers such as `BaseColor`, `OreLevel`, `EnhancerType`, and `FactionId`.
- `shared/src/config.ts` defines families and balances derived from those identifiers, including ore quotas, enhancer effects, structure lists, faction identity arrays, drill build times, weapon tables, and vein placement constants.

Although request filenames are human-facing, the stable consumer boundary is the shared identifier surface. For example, `FACTION_RGB` binds factions directly to ore colors; `STRUCTURE_COLOR` binds structures to ore colors; `ENHANCER_BY_COLOR` binds base ore colors to enhancer types; and `QUOTA_BY_LEVEL` and `WEAPONS` use `OreColor`, `EnhancerType`, and `FactionId`.

```mermaid
classDiagram
    class OreColor {
        "red"
        "blue"
        "green"
        "black"
        "rare"
    }

    class EnhancerType {
        "might"
        "precision"
        "flow"
        "resonance"
    }

    class FactionId {
        "crystal"
        "vortex"
        "shadow"
    }

    class OreLevel {
        1
        2
        3
        4
        5
    }

    class Types {
        +OreColor
        +OreLevel
        +EnhancerType
        +FactionId
        +WeaponDef
        +Enhancer
    }

    class Palette {
        +ORE_HEX
        +ORE_RGB
        +FACTION_RGB
        +LEVEL_HEX
        +UI_COLORS
        +shadeHex()
    }

    class Config {
        +BASE_COLORS
        +ALL_COLORS
        +QUOTA_BY_LEVEL
        +ENHANCER_BY_COLOR
        +STRUCTURE_COLOR
        +WEAPONS
        +FACTIONS
    }

    Types <.. Palette : "identifier names"
    Types <.. Config : "identifiers used in balances"
    Palette .. Config : "colors influence faction and display mapping"
```

**Diagram sources**
- [types.ts:1-10](../../../shared/src/types.ts#L1-L10)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [config.ts:1-60](../../../shared/src/config.ts#L1-L60)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

**Section sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [types.ts:1-134](../../../shared/src/types.ts#L1-L134)
- [config.ts:1-200](../../../shared/src/config.ts#L1-L200)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)

## Dependency Analysis

```mermaid
graph LR
    Prompts["art/prompts.md"] --> Requests["art/requests"]
    Requests --> Sprites["apps/client/src/assets/*.png"]
    Sprites --> AssetsTS["apps/client/src/assets.ts"]
    AssetsTS --> UI["Client UI"]
    Requests --> Palette["shared/src/palette.ts"]
    Requests --> Types["shared/src/types.ts"]
    Types --> Config["shared/src/config.ts"]
    Palette --> Config
    Recolor["art/recolor_ore.py"] --> Palette
    Recolor --> Sprites
    Build["build.py"] --> Verify["verify.py"]
    Build --> Preview["render_preview.py"]
```

Key observations:

- `art/prompts.md` is the narrative source for `art/requests`, but request files are independently valid inputs for reproduction. They are not imported at runtime.
- Runtime consumers read `apps/client/src/assets/*.png` and `shared/src/palette.ts`. No JavaScript imports `art/requests` directly.
- `verify.py` dynamically executes `build.py` through `importlib.util` and shares its GLB reader, accessor helper, and NumPy type table. This coupling is intentional: the verifier compares against the same construction assumptions used to produce the model.
- `recolor_ore.py` reads and writes `apps/client/src/assets` directly and compares its recovered palette against `EXPECTED_RAMP`. Changing sprites outside this script invalidates the assertion without immediately corrupting files if `--check` is used.
- The most sensitive bidirectional link between art and code is the name-and-color contract expressed by `OreColor`, `EnhancerType`, `FactionId`, and `LEVEL_HEX`.

**Section sources**
- [verify.py:1-40](../../../art/models/santa-chooty/verify.py#L1-L40)
- [recolor_ore.py:1-60](../../../art/recolor_ore.py#L1-L60)
- [types.ts:1-10](../../../shared/src/types.ts#L1-L10)

## Performance Considerations

The pipeline is designed around cheap runtime cost rather than flexible runtime switching:

- Sprite sheets and small icons are embedded as data URIs during the Vite build, producing a single deployable HTML output. There is no per-frame asset fetch or lazy lookup for icons.
- The GLB builder merges twelve meshes into one primitive and uses one material, reducing draw calls.
- Animations survive transformation through direct accessors and sampler copies, avoiding extra runtime resampling.
- Texture work happens once during author time: edge filling, Lanczos upsampling, unsharp sharpening, noise-injected detail separation, Sobel gradient derivation, Gaussian smoothing, and packing.
- The preview renderer uses offscreen software WebGL to avoid driver differences during review, trading GPU speed for consistency.
- Verification recomputes world-space positions for multiple animations; it is an offline quality gate and should not be mistaken for a fast sanity check.

Artists and reviewers should prefer checking a single asset family at a time rather than rerunning full preview generation repeatedly.

## Artist Workflow

### Step 1: Define direction

Update or reference the relevant entry in `art/prompts.md` before writing a request. If the asset belongs to a different tool path — PixelLab `create_image_pixen` instead of `connector__matrix__generate_image` — document the tool, width, height, background behavior, outline mode, detail setting, and seed explicitly.

### Step 2: Author the request

Add an entry to the appropriate JSON file under `art/requests`.

For generic strips, include `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file`.

For PixelLab tool inputs, use `tool`, `params`, and either nested `requests` or `shapes`. Include `seed` for repeatable icons and specify a safe `output_file`.

### Step 3: Generate

Run the generation process implied by the request. For connector image generation, pass the same fields described in the file. For PixelLab requests, generate each shape or request using its recorded seed and size.

### Step 4: Handle transparency

If the asset needs transparency, run background removal so raw outputs move from temporary storage into the final image. Do not apply background removal to base hall backgrounds, which are intentionally opaque.

### Step 5: Prepare client assets

Place the final frames or icons in `apps/client/src/assets`. Strip assets must be pre-sliced into frames because `assets.ts` keys assets by filename. Keep the naming convention stable, because `icon(key)` looks up filenames directly.

### Step 6: Validate geometry and visual fidelity

For the Santa Chooty model:

1. Run `build.py` to produce `santa-chooty.glb` and the three associated PNG atlases.
2. Run `render_preview.py` and inspect `preview-compare-fixed.png`.
3. Run `verify.py` and address every reported failure. Treat failures in UV color difference, skinning position error, height alignment, feet placement, centering, mesh consolidation, animation count, joint list, or image count as blockers.

For leveled ore and enhancers:

1. Verify the sprite palette still matches `EXPECTED_RAMP`.
2. Run `art/recolor_ore.py --check` before touching files.
3. Update `OLD_BASE` and `NEW_BASE` alongside `shared/src/palette.ts`.
4. Rerun the check again to confirm round-trip integrity.

### Step 7: Link to shared types and palette

Confirm that:

- All colors introduced by the request exist in `shared/src/palette.ts`.
- Every identifier appears in `shared/src/types.ts`.
- Any faction or structure change is reflected in `shared/src/config.ts`.
- CSS tokens in `UI_COLORS` or `TERMINAL_HEX` correspond to the intended visual outcome.

### Step 8: Rebuild

Rebuild the client so PNGs become inlined data URIs. A successful build is not enough; verify visually because misnamed keys silently fall back to text rather than throwing.

## Troubleshooting Guide

### Missing textures

If a HUD or panel shows text instead of an icon, `assets.ts` returned an empty string because no PNG key matched. Common causes are:

- The output filename in the request does not match the expected asset key.
- Frames were not sliced into `apps/client/src/assets` under their expected names.
- The asset was placed outside the globbed assets directory.
- The generator wrote into temporary storage instead of the final assets directory.

Because missing keys return empty strings rather than errors, this category of bug rarely surfaces as a crash. Visual inspection during rebuild is required.

### Mismatched hex codes

If artwork no longer looks correct after a palette change, suspect:

- `shared/src/palette.ts` being updated without updating `art/recolor_ore.py`’s `OLD_BASE` or `NEW_BASE`.
- An unrecognized pixel stop being snapped to the nearest ramp color instead of following the intended mapping.
- A file whose recovered ramp differs from `EXPECTED_RAMP`.
- Using an ore hex where a faction or level token was intended.

Use `--check` first. If the actual raster colors differ from the expectation, the script will refuse to overwrite files. Fix the generated source, regenerate, and rerun the check.

### Invalid request schemas

A malformed or incomplete JSON request typically fails at generation time, not at runtime. Before regenerating:

- Ensure the file has a top-level object.
- Use `requests` for connector-style image generation.
- Use `tool` with `params` for PixelLab assets.
- Include `prompt`, `aspect_ratio`, `area`, `output_format`, and `output_file` for connector requests.
- Include `seed`, `width`, `height`, `no_background`, `outline`, and `detail` for `create_image_pixen`.
- Validate the overall shape by comparing with another working file in the same directory.

### Bad 3D model outputs

| Symptom | Likely cause | Diagnostic |
|---|---|---|
| UV color drift | UV remapping or atlas stitching changed | Review mean, 95th percentile, and maximum differences in verification output |
| Skinning distortion | Inverse bind matrices were not updated for the new rig scale | Inspect per-animation position error |
| Character floating or sinking | Target height, feet placement, or skeleton-root translation changed | Verify height equals 1.80 meters and minimum Y is near zero |
| Wrong proportions | Center offset or uniform scale calculation changed | Verify X and Z centers are near zero |
| Extra meshes or materials | Original topology or material assignment changed unexpectedly | Confirm exactly one mesh and one material |
| Missing textures | Only one of three images was registered | Confirm `basecolor`, `normal`, and `orm` images are present |
| Preview appears wrong size | Orbit distance tuned for source model units | Re-run with adjusted distance for the rebuilt 1.8-meter asset |

### Transparency problems

If a PNG shows a checkerboard where transparency is expected:

- Confirm background removal was applied to the stripped assets.
- Remember that base backgrounds should remain opaque.
- Remember the model itself does not emit alpha; it draws checkerboard pixels.
- Confirm `output_format: png` is present, because JPEG discards transparency.

### Animation or rig issues

Animation verification assumes local node transforms are copied unchanged and that only the skeleton root carries the metric transform. Problems usually arise when:

- Skeleton root transforms or scales were edited manually.
- Inverse bind matrices were regenerated without applying the reciprocal scale and center transformation.
- Bone indices or names changed.

The joint list comparison is explicit, so mismatched skeletons fail clearly.

**Section sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [recolor_ore.py:71-140](../../../art/recolor_ore.py#L71-L140)
- [verify.py:201-238](../../../art/models/santa-chooty/verify.py#L201-L238)
- [prompts.md:50-86](../../../art/prompts.md#L50-L86)

## Conclusion

Novus-9’s art and content pipeline separates creative intent, reproducible artifacts, and runtime contracts.

`art/prompts.md` captures intent. `art/requests` captures execution. Generated images land in the client assets directory. `apps/client/src/assets.ts` converts filenames into keyed resources, and `shared/src` expresses the stable color, type, and balance contract.

For 3D assets, the three scripts form a tight cycle. `build.py` produces the model and metrics. `render_preview.py` produces human-readable comparisons. `verify.py` enforces mathematical equivalence and structural expectations without relying on visual guesswork.

For leveled ores and enhancers, the pipeline deliberately avoids regenerating shapes. `art/recolor_ore.py` moves the existing brightness ramp between base colors and validates round-trip integrity, keeping visuals aligned with `shared/src/palette.ts`.

The most reliable authoring rule is to keep four things synchronized whenever something visual changes: the brief, the request manifest, the final asset key, and the shared type or palette value that the game uses to render it. Breaking any one of those links creates the kind of silent UI fallback and palette drift that is harder to find than an obvious exception.