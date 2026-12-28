---
title: "Design Tokens & Visual Spec"
source: qoder-repowiki
slug: "design-tokens"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Design Tokens & Visual Spec

<cite>
**Referenced Files in This Document**
- [DESIGN.md](../../../DESIGN.md)
- [palette.ts](../../../shared/src/palette.ts)
- [index.ts (shared barrel)](../../../shared/src/index.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [baseScene.ts](../../../apps/client/src/ui/baseScene.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Usage Patterns](#usage-patterns)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

Novus-9 is a vertical 9:16 idle mini-app whose visual system must remain identical across three rendering targets: the browser DOM, Canvas text drawn by Phaser scenes, and the numeric color values passed to Phaser primitives. The repository contains no Figma token export; the authoritative specification lives in `DESIGN.md`, the ownership authority for colors lives in `shared/src/palette.ts` (re-exported through `shared/src/index.ts`), and the single authored stylesheet is `apps/client/src/styles.css`. Equality between layers is guaranteed at build time by `apps/client/test/design-system.test.ts`, which parses both CSS text and palette exports.

The Sci-Fi Terminal aesthetic is defined by an obsidian background, steel surfaces, tactical cyan as the only action color, cyber-gold for currency, and arcanic purple for rarity. Every token group — colors, typography scales, rounded radii, spacing, motion durations with an ease curve, and component primitives — is described once in the design document and enforced so that canvas overlays never drift from DOM styling.

## Project Structure

```mermaid
flowchart TB
    DesignDoc["DESIGN.md<br/>Authoritative design spec"] --> Palette["shared/src/palette.ts<br/>UI_COLORS, ORE_HEX,<br/>LEVEL_HEX, TERMINAL_HEX,<br/>CANVAS_COLORS"]
    Palette --> Barrel["shared/src/index.ts<br/>Re-exports palette for consumers"]
    Barrel --> Stylesheet["apps/client/src/styles.css<br/>:root custom properties<br/>and c-* primitives"]
    Barrel --> MineScene["apps/client/src/scenes/MineScene.ts<br/>Phaser canvas labels<br/>and procedural fills"]
    Barrel --> BaseScene["apps/client/src/ui/baseScene.ts<br/>Base HUD drawing<br/>and level rings"]
    Stylesheet --> Test["apps/client/test/design-system.test.ts<br/>DOM–canvas parity checks"]
    MineScene --> Test
    BaseScene --> Test
```

`DESIGN.md` declares the visual language, every token value, and which file owns each concern. `shared/src/palette.ts` is explicitly documented as the single source of UI colors and the origin of numbers passed into Phaser. `apps/client/src/styles.css` is the single consumer stylesheet, with CSS variables named after their visual role rather than design-token names. `shared/src/index.ts` re-exports `palette.ts` so consumers import from `@novus/shared`. `apps/client/test/design-system.test.ts` runs at build time and fails when the DOM layer and palette disagree.

**Section sources**
- [DESIGN.md:1-8](../../../DESIGN.md#L1-L8)
- [DESIGN.md:80-95](../../../DESIGN.md#L80-L95)
- [palette.ts:1-15](../../../shared/src/palette.ts#L1-L15)
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [styles.css:1-10](../../../apps/client/src/styles.css#L1-L10)
- [design-system.test.ts:1-10](../../../apps/client/test/design-system.test.ts#L1-L10)

## Core Components

### Ownership model

| Concern | Authoritative owner | Implementation target | Verification |
|---|---|---|---|
| Colors | `shared/src/palette.ts` | `:root` custom properties plus Phaser number exports | `design-system.test.ts` compares both sides |
| Shared barrel | `shared/src/index.ts` | Re-exports palette for TypeScript consumers | N/A — package contract |
| Stylesheet | `apps/client/src/styles.css` | `.c-*`, `.hud-*`, layout classes, canvas label classes | Same test scans markup and CSS |
| Canvas colors | `shared/src/palette.ts` | `CANVAS_COLORS`, `ORE_RGB`, `FACTION_RGB` | Tests validate hex origins |
| Spec language | `DESIGN.md` | Human-readable component and scale definitions | Referenced by documentation wiki |

`UI_COLORS` defines backgrounds, ink, muted tones, warning, success, danger, and status surfaces. `TERMINAL_HEX` adds steel surfaces, accent gradients, CTA gold tones, arcanic purple, translucent borders, panel glass, art veil, and tags. `ORE_HEX` defines ore category labels used for canvas text. `LEVEL_HEX` defines five outline hues used for card and level-badge borders; it deliberately does not duplicate ore colors. `CANVAS_COLORS` converts selected hexes to integers for Phaser graphics APIs.

### Color groups

The palette supports primary UI tokens, terminal accents, ore categories, level outlines, warnings, success, and danger. Cyan is the sole action color; red marks errors; gold marks blocked states and currency; arcanic purple marks rarity or faction identity in canvas contexts where its meaning differs from DOM semantic roles.

The implementation documents that `success` and `danger` are separated from ore variables because green previously looked indistinguishable from a green ore category. Success has both surface and ink variants (`success-surface`, `success-ink`), while danger has surface, border, and ink variants (`danger-surface`, `danger-border`, `danger-ink`).

### Typography scales

| Scale | Role | Target font |
|---|---|---|
| Display | Hero titles and screen headers | Tektur stack |
| Title | Section headings | Tektur stack |
| Section | Uppercase navigation and panel headers | Tektur stack |
| Value | Large numbers and important readouts | Tektur stack |
| Body | Interface prose | Inter stack |
| Caption | Secondary explanatory text | Inter stack |
| Micro | Very small technical labels | Inter stack |
| Canvas-label | Short overlay text on the 2D canvas | Tektur stack |
| Canvas-value | Primary numeric canvas label | Tektur stack |

The canvas scale shares Tektur with display, title, section, and value because all of those belong to the sci-fi terminal brand. Only canvas labels and the desant textarea context use a monospace-safe behavior path, since Canvas text rendering cannot consume CSS `font-family` directly.

### Rounded radii

| Token | Value | Typical use |
|---|---:|---|
| `xs` | 4px | Tight badges, bars, dense chips |
| `sm` | 8px | Small buttons, chips, level indicators |
| `md` | 10px | Panels and main containers |
| `lg` | 14px | Larger panels or elevated cards |
| `sheet` | 16px | Full sheets and major panels |
| `pill` | 999px | Circular toggles, avatar-style elements |

### Spacing grid

The spacing scale starts at 4px and grows through 6px, 8px, 12px, 16px, and 20px. Edge offsets add 12px page padding and 14px menu padding. Interactive areas target a minimum height of 44px, matching the design's touch target rule.

### Motion durations and ease curve

| Token | Duration | Intent |
|---|---:|---|
| Fast | 140ms | Immediate feedback such as focus highlight or small transition |
| Base | 190ms | Default hover, panel transition, and standard state change |
| Slow | 240ms | Prominent state transitions that need extra visibility |
| Ease curve | Cubic-bezier `(0.2, 0.8, 0.2, 1)` | Deceleration tuned for compact portrait layouts |

### Component primitives

| Primitive | Style contract |
|---|---|
| `c-panel` | Surface fill, soft line border, rounded container with content padding |
| `c-panel--hud` | Translucent HUD surface with stronger cyan border |
| `c-btn` | Minimum-height button sharing body typography |
| `c-btn--primary` | Cyan-to-action gradient with light action text |
| `c-btn--gold` | Cyber-gold CTA gradient |
| `c-btn--dark` | Steel-to-recessed gradient for secondary controls |
| `c-chip` | Recessed row unit for small data rows |
| `c-chip--teal` | Success-tinted chip variant |
| `c-tabs` | Tab bar container with inset border |
| `c-tab` | Individual tab with compact rounded edge |
| `c-title--hero` | Display-scale title with stacked cyan–gold gradient |

The stylesheet imports these as `c-*` class conventions and builds them from `:root` variables. Literal color strings outside `:root` are forbidden by the test suite.

**Section sources**
- [DESIGN.md:8-30](../../../DESIGN.md#L8-L30)
- [DESIGN.md:30-95](../../../DESIGN.md#L30-L95)
- [DESIGN.md:95-200](../../../DESIGN.md#L95-L200)
- [palette.ts:10-27](../../../shared/src/palette.ts#L10-L27)
- [palette.ts:53-88](../../../shared/src/palette.ts#L53-L88)
- [palette.ts:90-120](../../../shared/src/palette.ts#L90-L120)
- [palette.ts:121-160](../../../shared/src/palette.ts#L121-L160)
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [styles.css:201-290](../../../apps/client/src/styles.css#L201-L290)

## Architecture Overview

```mermaid
graph TB
    subgraph Spec
        D["DESIGN.md"]
    end

    subgraph Shared
        P["shared/src/palette.ts"]
        I["shared/src/index.ts<br/>Re-exports palette"]
    end

    subgraph ClientDom
        S["apps/client/src/styles.css"]
        T["apps/client/test/design-system.test.ts"]
    end

    subgraph PhaserCanvas
        M["apps/client/src/scenes/MineScene.ts"]
        B["apps/client/src/ui/baseScene.ts"]
    end

    D --> P
    D --> S
    D --> T

    P --> I
    I --> S
    I --> M
    I --> B
    I --> T

    S --> T
    M --> T
    B --> T
```

The dependency graph is intentionally narrow. `DESIGN.md` describes intent, but runtime correctness comes from `palette.ts`, re-exported via `shared/src/index.ts`. Both the stylesheet and the Phaser scenes import palette exports through the shared barrel. The test reads CSS text and validates that `:root` variable values match palette hexes, then verifies markup style contracts independently.

**Diagram sources**
- [DESIGN.md:1-8](../../../DESIGN.md#L1-L8)
- [palette.ts:1-15](../../../shared/src/palette.ts#L1-L15)
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [styles.css:1-10](../../../apps/client/src/styles.css#L1-L10)
- [design-system.test.ts:1-10](../../../apps/client/test/design-system.test.ts#L1-L10)

## Detailed Component Analysis

### Palette module structure

`shared/src/palette.ts` separates four responsibilities:

1. **UI colors** — base surfaces, ink, status semantics, and error surfaces.
2. **CSS variable mapping** — the exact `--name` each exported name becomes in `:root`.
3. **Terminal tokens** — scene-specific surfaces, accent gradients, stroke opacities, panel glass, art veil, and tag colors.
4. **Canvas outputs** — `ORE_HEX`, `LEVEL_HEX`, `CANVAS_COLORS`, `ORE_RGB`, and `FACTION_RGB`.

This separation prevents canvas code and DOM code from drifting. A new UI color needs a mapping key; a terminal-only surface can be added without affecting status semantics; canvas numeric formats stay derived from the same string literals instead of being rewritten manually.

```mermaid
classDiagram
    class Palette {
        +UI_COLORS
        +CSS_VARIABLES
        +TERMINAL_HEX
        +TERMINAL_CSS_VARIABLES
        +ORE_HEX
        +LEVEL_HEX
        +ORE_CSS_VARIABLES
        +LEVEL_CSS_VARIABLES
        +CANVAS_COLORS
        +ORE_RGB
        +FACTION_RGB
        +shadeHex(hex,k): string
        +rgbaHex(hex,alpha): string
    }

    class StylesheetRoot {
        +bg
        +panel
        +line
        +text
        +accent
        +lvl_1_through_lvl_5
        +radius_tokens
        +spacing_tokens
        +motion_tokens
    }

    class CanvasScenes {
        +drawBackdrop()
        +drawScanner()
        +createSpot()
        +syncVeins()
        +syncMegaVein()
        +drawBaseHUD()
    }

    class Tests {
        +validateUiColorToCssVariable()
        +validateOreHexConsistency()
        +validateLevelHexConsistency()
        +validateTerminalTokens()
        +assertNoStrayLiteralColors()
        +assertClassCoverage()
    }

    Palette --> StylesheetRoot : "exports hexes"
    Palette --> CanvasScenes : "exports hex and rgb values"
    Tests --> Palette : "reads exports"
    Tests --> StylesheetRoot : "parses :root and CSS classes"
```

**Diagram sources**
- [palette.ts:10-178](../../../shared/src/palette.ts#L10-L178)
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:31-152](../../../apps/client/test/design-system.test.ts#L31-L152)
- [MineScene.ts:1-10](../../../apps/client/src/scenes/MineScene.ts#L1-L10)
- [baseScene.ts:1-12](../../../apps/client/src/ui/baseScene.ts#L1-L12)

**Section sources**
- [palette.ts:1-15](../../../shared/src/palette.ts#L1-L15)
- [palette.ts:10-27](../../../shared/src/palette.ts#L10-L27)
- [palette.ts:53-88](../../../shared/src/palette.ts#L53-L88)
- [palette.ts:90-120](../../../shared/src/palette.ts#L90-L120)
- [palette.ts:121-160](../../../shared/src/palette.ts#L121-L160)
- [palette.ts:162-178](../../../shared/src/palette.ts#L162-L178)

### Stylesheet token entry point

`apps/client/src/styles.css` begins with a comment stating that every color must originate in `shared/src/palette.ts`, and that equality between the two layers is tested by `design-system.test.ts`. Its `:root` block declares backgrounds, panel surfaces, hairlines, ink, dim and subtle tones, ore colors, level rings, terminal tokens, radii, spacing, motion durations, and the ease curve.

Glow and circuit textures are derived through `color-mix` from existing `:root` tokens, so the test cannot find stray literal colors outside `:root`. Panel glass and HUD surface also keep their alpha within eight-digit hex literals because they would otherwise fall out of the "every color must appear in the palette" assertion.

**Section sources**
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:31-82](../../../apps/client/test/design-system.test.ts#L31-L82)

### Layer-equality strategy

The test performs several independent assertions:

- Each `UI_COLORS` entry maps to a `:root` variable with the same lowercased hex.
- Each `ORE_HEX` entry equals its corresponding `:root` ore variable.
- Each `LEVEL_HEX` entry equals its corresponding `--lvl-N` variable.
- Every `TERMINAL_HEX` entry equals its generated `--name` variable.
- No `:root` variable exists unless it is declared in one of the palette variable maps.
- No literal hex appears anywhere outside `:root` after comments are stripped.
- Every class referenced by client markup either exists in CSS or matches a dynamic family prefix.
- Every CSS class produced by the stylesheet has at least one consumer among rendered HUD templates or scanned client source files.

```mermaid
flowchart TD
    ReadCss["Read apps/client/src/styles.css<br/>and strip comments"] --> RootVars["Extract :root<br/>variable names and hexes"]
    ReadCss --> CssClasses["Collect CSS selectors"]
    ReadPalette["Import palette<br/>exports from shared barrel"] --> UiMapping["Validate UI_COLORS to CSS variables"]
    ReadPalette --> OreMapping["Validate ORE_HEX"]
    ReadPalette --> LevelMapping["Validate LEVEL_HEX"]
    ReadPalette --> TerminalMapping["Validate TERMINAL_HEX"]
    ScanSource["Scan client TypeScript and HTML"] --> MarkupClasses["Collect markup hooks"]
    RenderHud["Render HUD fixtures"] --> MarkupClasses
    MarkupClasses --> ClassCoverage["Assert markup → CSS coverage"]
    CssClasses --> DeadCode["Assert no unused CSS selectors"]
    RootVars --> StrayCheck["Assert no untracked :root variables"]
    RootVars --> StrayHex["Assert no hex literals outside :root"]
```

**Diagram sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

This strategy makes mismatched tokens a test failure rather than a subtle visual difference. Adding a color without updating all four locations — `palette.ts`, the corresponding CSS variable map, `:root`, and consumers — will break CI immediately.

**Section sources**
- [design-system.test.ts:31-82](../../../apps/client/test/design-system.test.ts#L31-L82)
- [design-system.test.ts:83-152](../../../apps/client/test/design-system.test.ts#L83-L152)

### MineScene canvas consumption

`MineScene` consumes palette tokens through the shared barrel, importing `CANVAS_COLORS`, `FACTION_RGB`, `ORE_HEX`, `TERMINAL_HEX`, and `UI_COLORS`. It uses:

- `UI_COLORS.canvas`, `UI_COLORS.letterbox`, `UI_COLORS.primary`, `UI_COLORS['on-primary']`, `UI_COLORS.warning`, `UI_COLORS.danger`, and `UI_COLORS.ink` for fills, strokes, and text.
- `TERMINAL_HEX['surface-steel-hi']` and `TERMINAL_HEX['asteroid-body']` for backdrop gradients and terrain tone.
- `CANVAS_COLORS` for integer values required by Phaser shapes, including vein fill, asteroid body, asteroid shade, asteroid rim, and mega-vein gold.
- `ORE_HEX` and `ORE_RGB` for ore labels, mine drops, and per-category highlights.
- `FACTION_RGB` indirectly through canvas rendering paths where faction identity changes the dominant hue.

Canvas text uses `UI_COLORS.canvas` as the text stroke color so labels remain readable over dark asteroid backgrounds. Dynamic ore labels select between `warning`, a specific ore color from `ORE_HEX`, or neutral ink.

```mermaid
sequenceDiagram
    participant Store as "Player store"
    participant Mine as "MineScene.layout()"
    participant Palette as "@novus/shared"
    participant Graphics as "Phaser Graphics"

    Store->>Mine: "layout or resize event"
    Mine->>Palette: "read canvas, letterbox,<br/>surface-steel-hi"
    Palette-->>Mine: "string hex values"
    Mine->>Graphics: "create radial backdrop"
    Graphics->>Palette: "read CANVAS_COLORS.primary,<br/>asteroidBody, asteroidShade"
    Palette-->>Graphics: "number RGB values"
    Mine->>Palette: "read ORE_HEX and ORE_RGB"
    Palette-->>Mine: "ore colors"
    Mine->>Graphics: "draw veins, scanner ring,<br/>mega-vein, labels"
```

**Diagram sources**
- [MineScene.ts:1-10](../../../apps/client/src/scenes/MineScene.ts#L1-L10)
- [MineScene.ts:253-255](../../../apps/client/src/scenes/MineScene.ts#L253-L255)
- [MineScene.ts:404-404](../../../apps/client/src/scenes/MineScene.ts#L404-L404)
- [MineScene.ts:511-511](../../../apps/client/src/scenes/MineScene.ts#L511-L511)
- [MineScene.ts:630-635](../../../apps/client/src/scenes/MineScene.ts#L630-L635)
- [MineScene.ts:784-805](../../../apps/client/src/scenes/MineScene.ts#L784-L805)
- [palette.ts:121-160](../../../shared/src/palette.ts#L121-L160)

**Section sources**
- [MineScene.ts:1-10](../../../apps/client/src/scenes/MineScene.ts#L1-L10)
- [MineScene.ts:253-255](../../../apps/client/src/scenes/MineScene.ts#L253-L255)
- [MineScene.ts:404-404](../../../apps/client/src/scenes/MineScene.ts#L404-L404)
- [MineScene.ts:443-499](../../../apps/client/src/scenes/MineScene.ts#L443-L499)
- [MineScene.ts:511-511](../../../apps/client/src/scenes/MineScene.ts#L511-L511)
- [MineScene.ts:630-635](../../../apps/client/src/scenes/MineScene.ts#L630-L635)
- [MineScene.ts:678-678](../../../apps/client/src/scenes/MineScene.ts#L678-L678)
- [MineScene.ts:784-813](../../../apps/client/src/scenes/MineScene.ts#L784-L813)
- [palette.ts:121-160](../../../shared/src/palette.ts#L121-L160)

### baseScene HUD application

`baseScene.ts` renders the 2D base HUD in Canvas mode. Like `MineScene`, it imports palette tokens through the shared barrel and derives shading locally rather than reading CSS variables. It assigns building accent colors from `ORE_HEX`: storage uses `ORE_HEX.black`, reactor uses `ORE_HEX.blue`, comm uses `ORE_HEX.green`, teleport uses `ORE_HEX.red`, radar uses `UI_COLORS.primary`, and processor uses `ORE_HEX.rare`.

The scene extracts level rings from `LEVEL_HEX` and shades core surface components from `TERMINAL_HEX['asteroid-body']`. The HUD surface uses a semi-transparent form of `UI_COLORS.surface`, and failure or disabled states use `UI_COLORS.danger`.

The critical integration detail is that canvas text and DOM HUD labels must share the same semantic token. If a developer edits `UI_COLORS.canvas` in `palette.ts` but leaves a literal inside `baseScene.ts`, the DOM text and canvas HUD text will diverge until the next test run catches it.

```mermaid
flowchart LR
    Palette["shared/src/palette.ts"]
    Ores["ORE_HEX"]
    Levels["LEVEL_HEX"]
    Terminal["TERMINAL_HEX"]
    CanvasStyle["baseScene.ts<br/>drawing logic"]
    DomStyle["styles.css<br/>.hud elements"]
    Test["design-system.test.ts"]

    Palette --> CanvasStyle
    Ores --> CanvasStyle
    Levels --> CanvasStyle
    Terminal --> CanvasStyle
    Palette --> DomStyle
    Ores --> DomStyle
    Test --> CanvasStyle
    Test --> DomStyle
    Test --> Palette
```

**Diagram sources**
- [baseScene.ts:1-12](../../../apps/client/src/ui/baseScene.ts#L1-L12)
- [baseScene.ts:59-64](../../../apps/client/src/ui/baseScene.ts#L59-L64)
- [baseScene.ts:102-115](../../../apps/client/src/ui/baseScene.ts#L102-L115)
- [baseScene.ts:360-573](../../../apps/client/src/ui/baseScene.ts#L360-L573)
- [baseScene.ts:639-639](../../../apps/client/src/ui/baseScene.ts#L639-L639)
- [baseScene.ts:701-701](../../../apps/client/src/ui/baseScene.ts#L701-L701)
- [baseScene.ts:850-850](../../../apps/client/src/ui/baseScene.ts#L850-L850)

**Section sources**
- [baseScene.ts:1-12](../../../apps/client/src/ui/baseScene.ts#L1-L12)
- [baseScene.ts:59-64](../../../apps/client/src/ui/baseScene.ts#L59-L64)
- [baseScene.ts:102-115](../../../apps/client/src/ui/baseScene.ts#L102-L115)
- [baseScene.ts:360-401](../../../apps/client/src/ui/baseScene.ts#L360-L401)
- [baseScene.ts:416-573](../../../apps/client/src/ui/baseScene.ts#L416-L573)
- [baseScene.ts:639-639](../../../apps/client/src/ui/baseScene.ts#L639-L639)
- [baseScene.ts:701-701](../../../apps/client/src/ui/baseScene.ts#L701-L701)
- [baseScene.ts:850-850](../../../apps/client/src/ui/baseScene.ts#L850-L850)

## Dependency Analysis

```mermaid
graph LR
    Design["DESIGN.md"]
    Palette["shared/src/palette.ts"]
    Barrel["shared/src/index.ts"]
    Root["apps/client/src/styles.css"]
    Mine["MineScene.ts"]
    Base["baseScene.ts"]
    Test["design-system.test.ts"]

    Design --> Palette
    Design --> Root
    Palette --> Barrel
    Barrel --> Root
    Barrel --> Mine
    Barrel --> Base
    Root --> Test
    Mine --> Test
    Base --> Test
    Test --> Palette
```

There is no circular dependency from CSS back into the TypeScript palette. The cycle is strictly directional: design documents describe intent, palette owns runtime color values, the shared barrel exposes them to consumers, stylesheets and canvas scenes consume palette exports, and the test asserts both consumption points against the same source.

**Section sources**
- [DESIGN.md:1-8](../../../DESIGN.md#L1-L8)
- [palette.ts:1-15](../../../shared/src/palette.ts#L1-L15)
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [design-system.test.ts:1-10](../../../apps/client/test/design-system.test.ts#L1-L10)

## Usage Patterns

### Adding a new color token

Adding a color requires exactly four coordinated steps; omitting any of them causes the design-system test to fail at build time.

1. Add the string hex value to `UI_COLORS` or `TERMINAL_HEX` in `shared/src/palette.ts`. Give it a descriptive camelCase key and choose the correct grouping: status semantics belong in `UI_COLORS`; terminal-only surfaces, accents, gradients, strokе opacities, panel glass, art veil, and tag colors belong in `TERMINAL_HEX`.
2. Declare the corresponding `:root` custom property in `apps/client/src/styles.css`, naming it after its visual role (for example `--highlight-accent`), and keep the hex literal exactly equal to the palette value.
3. Wire the variable name to the palette key in `CSS_VARIABLES` or `TERMINAL_CSS_VARIABLES`, depending on which object owns the token. `TERMINAL_CSS_VARIABLES` is generated automatically from `TERMINAL_HEX` keys, so adding a `TERMINAL_HEX` key registers itself under `--name`.
4. Reference the new `var(--…)` only from stylesheet rules, `canvas-label` / `canvas-value` typography, or palette exports consumed by canvas scenes. Never hard-code a fresh hex literal in canvas code.

The test inspects `:root` declarations, strips CSS comments, and enforces three rules: every `UI_COLORS` / `TERMINAL_HEX` / `ORE_HEX` / `LEVEL_HEX` value has a matching `:root` variable, no additional `:root` variable exists outside the four mapped registries, and no hex literal appears anywhere outside `:root`. Eight-digit alpha literals are accepted only as palette-derived registrations.

A palette consumer updates automatically if it already imports through the shared barrel. A new canvas render call that previously copied a literal must switch to the imported palette key, otherwise it will fail the "stray hex literal" check.

### Adding a canvas label variant

Canvas text does not inherit CSS `font-family` or CSS color variables, so label variants follow a different path than DOM styles:

1. Add or adjust the font family, size, weight, line-height, and letter-spacing under the `canvas-label` or `canvas-value` block in `DESIGN.md` if the visual metric itself changes.
2. Apply the variant in Canvas code by selecting `canvas-label` or `canvas-value` typography settings rather than duplicating pixel values.
3. Choose a text color from `UI_COLORS` (for example `UI_COLORS.ink` or `UI_COLORS.canvas`) and draw it with `label.setColor(...)`, never with a raw hex.
4. Keep `font-variant-numeric: tabular-nums` for numeric overlays so column alignment stays stable across digit widths, mirroring how `.chip`, `.stock-item`, and `.quota-row > b` align HUD numbers.

Because the design-system test does not parse Canvas canvas-text calls, canvas label drift is visible rather than reported. Treat canvas label additions alongside canvas color changes: define the visual property centrally, then apply it from the canonical `canvas-label` or `canvas-value` definition rather than repeating values in individual render calls.

## Performance Considerations

Design tokens should remain cheap. The current architecture keeps performance safe by avoiding redundant conversions:

- Palette objects store string hexes for human readability and test comparison.
- Numeric values for Phaser are derived from palette hexes through `hexToRgb`, keeping a single source of truth.
- `ORE_RGB` and `FACTION_RGB` reuse the same conversion result rather than re-parsing hex strings per frame.
- CSS glow and circuit effects derive from `color-mix(var(--accent), …)` instead of introducing additional color constants that could drift.
- Repeated palette lookups are acceptable because they are object references, not parsed strings or network calls.

If canvas label counts grow large, prefer precomputing a small label-color lookup table from `ORE_HEX` rather than repeated string parsing. Avoid adding expensive per-node shadow computations in frequently redrawn canvas regions.

## Troubleshooting Guide

| Symptom | Likely cause | Resolution |
|---|---|---|
| Canvas text is darker or lighter than the DOM overlay | Hex literal copied into canvas code instead of imported from `palette.ts` | Move the color to `UI_COLORS` or `TERMINAL_HEX`, then reference the import |
| DOM element shows correct cyan but Phaser shape remains old | One layer was updated while the other was not | Update the shared palette export and rerun tests |
| `:root` contains a variable with no palette entry | Variable added outside the mapped exports | Register it in the corresponding palette variable map |
| New color breaks test even though both files look correct | Lowercase normalization mismatch or eight-digit alpha literal not present in all consumers | Ensure both sides normalize hex exactly as the test expects |
| Canvas and DOM differ under reduced-motion settings | Transition duration token not honored by one layer | Use `prefersReducedMotion` where animation affects perceived timing |
| Ore label and faction color look inconsistent | Different code paths importing separate literals | Route both through `ORE_HEX` or `FACTION_RGB` |
| Unused selector or missing class causes unexpected layout behavior | Markup changed but CSS class was renamed | Run `design-system.test.ts`; it reports dead and unstyled tokens |
| Test reports "нет правил для ..." or "правил без потребителей" | A DOM class was added or renamed without a matching CSS rule | Restore the original selector or add a new rule under the appropriate `c-*` primitive |
| Canvas text inherits wrong font | Canvas code bypasses `canvas-label` / `canvas-value` typography settings | Apply the canonical Canvas label variant from the design document |

The fastest diagnosis tool is always the design-system test output. A hex mismatch returns the failing token name, while a missing CSS class returns the offending markup hook. Canvas-to-DOM drift normally appears first in the color or opacity comparison, because canvas rendering does not inherit CSS custom properties.

**Section sources**
- [design-system.test.ts:31-82](../../../apps/client/test/design-system.test.ts#L31-L82)
- [design-system.test.ts:83-152](../../../apps/client/test/design-system.test.ts#L83-L152)
- [palette.ts:90-120](../../../shared/src/palette.ts#L90-L120)

## Conclusion

Novus-9's visual system relies on explicit ownership rather than loose naming conventions. `DESIGN.md` specifies the Sci-Fi Terminal aesthetic and complete token set. `shared/src/palette.ts` owns UI colors, ore levels, terminal tokens, and Phaser numeric values, exposing everything through `shared/src/index.ts`. `apps/client/src/styles.css` is the single stylesheet consumed by the DOM layer. `apps/client/test/design-system.test.ts` enforces parity so canvas text, Phaser shapes, and DOM overlays remain visually equal.

The practical workflow is consistent: start in `palette.ts`, mirror the token into the appropriate CSS variable set if the DOM needs a new name, update any Phaser consumer through palette exports imported from the shared barrel, and rely on the test to detect accidental drift. Canvas label variants should follow the same rule — define the visual property centrally, then apply it from `canvas-label` or `canvas-value` rather than repeating hex values in individual render calls.