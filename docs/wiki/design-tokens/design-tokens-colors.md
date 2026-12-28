---
title: "Color Tokens & Palette System"
source: qoder-repowiki
slug: "design-tokens-colors"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "design-tokens"
---
# Color Tokens & Palette System

<cite>
**Referenced Files in This Document**
- [palette.ts](../../../shared/src/palette.ts)
- [index.ts](../../../shared/src/index.ts)
- [types.ts](../../../shared/src/types.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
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

`shared/src/palette.ts` is the single source of truth for every color used by Novus 9's client UI, DOM overlay, and Phaser canvas layers. The file exports five independent color concerns:

| Concern | What It Holds | Consumer |
|---|---|---|
| UI colors | Surface, text, borders, and semantic feedback hexes | `:root` variables under `--bg`, `--panel`, `--text`, `--line`, `--dim`, `--why`, `--accent`, `--warn`, `--success`, `--danger`, plus variants |
| Ore identity | Physical ore categories shown on canvases and labels | Canvas fills and DOM labels |
| Level badges | Card border and level badge colors for levels 1–5 | CSS variable `--lvl-N` |
| Terminal extras | Sci-Fi Terminal surfaces, accents, CTA gradient steps, translucent strokes, glass panels, art veils, and tags | `:root` variables under `--*` names derived from token keys |
| Numeric conversions | Hex strings converted into base-16 integers Phaser accepts | Minescene and other Phaser scenes via the shared package |

Every literal hex string in `apps/client/src/styles.css` is declared only once in this module. A test harness in `apps/client/test/design-system.test.ts` enforces that rule across multiple axes: each palette token has a matching `:root` CSS custom property, no stray hex literals exist outside `:root`, every registered root variable has a known palette owner, terminal tokens are paired correctly with their generated CSS variable names, and no untracked color exists in the root block.

The project uses a deliberate two-path design. The CSS path produces human-readable theme variables consumed by `var(--name)` rules through `CSS_VARIABLES`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, and `TERMINAL_CSS_VARIABLES`. The canvas path converts the same hex values into base-16 integers passed to Phaser graphics through `CANVAS_COLORS`, `ORE_RGB`, and `FACTION_RGB`.

The separation between ore colors (`--red`, `--blue`, `--green`, `--black`, `--rare`) and status colors (`--success`, `--warn`, `--danger`) was introduced because success previously reused green, making a successful action indistinguishable from green ore. Keeping them in separate exported groups prevents that collision from returning while still allowing canvas geometry to reuse identical RGB integers for both ore surfaces and faction rings.

This document describes each exported group in full, its mapping logic, how hex strings become Phaser numbers, which consumers use each family, and the step-by-step process for adding a new color safely.

## Project Structure

The palette lives in the cross-environment package exposed through `shared/src/index.ts`, which re-exports `palette.ts` alongside types and simulation modules. Clients import it as `@novus/shared`.

```mermaid
graph TB
    SharedIndex["shared/src/index.ts"]
    Palette["shared/src/palette.ts"]
    Types["shared/src/types.ts"]
    Styles["apps/client/src/styles.css"]
    DesignTest["apps/client/test/design-system.test.ts"]
    MineScene["apps/client/src/scenes/MineScene.ts"]

    SharedIndex --> Palette
    SharedIndex --> Types
    Palette --> Types
    Styles --> Palette
    DesignTest --> Palette
    DesignTest --> Styles
    MineScene --> Palette
    MineScene --> SharedIndex
```

**Diagram sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [styles.css:1-100](../../../apps/client/src/styles.css#L1-L100)
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)
- [MineScene.ts:1-30](../../../apps/client/src/scenes/MineScene.ts#L1-L30)

The top-level header comment in `styles.css` states explicitly that its values match `UI_COLORS`, `ORE_HEX`, `LEVEL_HEX`, and `TERMINAL_HEX` from `shared/src/palette.ts`, and that equality is verified by the design-system test. Every new color therefore belongs in `palette.ts` first; the CSS declaration follows that definition.

**Section sources**
- [index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [styles.css:1-6](../../../apps/client/src/styles.css#L1-L6)

## Core Components

### `UI_COLORS`

`UI_COLORS` is the primary interface palette. It defines backgrounds, surface tones, dividers, readable text, muted secondary and tertiary information, and semantic warning, success, and danger colors. The object is declared with `as const`, so TypeScript derives literal string types for each value rather than generic `string`.

| Property | Meaning |
|---|---|
| `primary` | Accent color used for buttons, indicators, scanner rings, and canvas highlights |
| `on-primary` | Text drawn on top of the accent color |
| `primary-pressed` | Highlight state for pressed interactive elements |
| `canvas` | Background of Phaser-rendered content areas |
| `surface` | Panel and card backgrounds |
| `letterbox` | Outer frame background around the 9:16 game column |
| `hairline` | One-pixel divider stroke |
| `ink` | Primary readable text color |
| `muted` | Secondary descriptive text |
| `subtle` | Tertiary low-emphasis information |
| `warning` | Action risk or attention indication |
| `success` | Positive completion feedback |
| `success-surface` | Success panel or confirmation background |
| `success-ink` | Success label text |
| `danger` | Error or destructive action color |
| `danger-surface` | Danger panel background |
| `danger-border` | Danger outline and focus rings |
| `danger-ink` | Danger label text |

The `UiColorName` type is derived from `keyof typeof UI_COLORS`, so adding or removing a key automatically updates the union without manual maintenance.

### `CSS_VARIABLES`

`CSS_VARIABLES` maps each UI color name to the CSS custom property assigned under `:root`. This mapping is what allows tests to verify that `UI_COLORS.primary` corresponds exactly to the `--accent` declaration and its hex value.

| UI Color Key | CSS Variable |
|---|---|
| `primary` | `--accent` |
| `on-primary` | `--on-accent` |
| `primary-pressed` | `--accent-pressed` |
| `canvas` | `--bg` |
| `surface` | `--panel` |
| `letterbox` | `--letterbox` |
| `hairline` | `--line` |
| `ink` | `--text` |
| `muted` | `--dim` |
| `subtle` | `--why` |
| `warning` | `--warn` |
| `success` | `--success` |
| `success-surface` | `--success-surface` |
| `success-ink` | `--success-ink` |
| `danger` | `--danger` |
| `danger-surface` | `--danger-surface` |
| `danger-border` | `--danger-border` |
| `danger-ink` | `--danger-ink` |

Because `CSS_VARIABLES` is typed as `Record<UiColorName, string>`, TypeScript requires every `UI_COLORS` key to have a corresponding variable entry. This is the first guard that keeps UI meaning consistent between JS and CSS.

### `TERMINAL_HEX`

Terminal tokens supply the additional Sci-Fi Terminal surface, accent, CTA gradient step, asteroid, translucent line, glass panel, art veil, and tag colors that do not belong in the base UI group. The module documents these explicitly because they are not part of the core application surface taxonomy.

| Token | Role |
|---|---|
| `surface-steel-hi` | Bright steel backdrop used behind major game objects |
| `surface-recessed` | Recessed surface used as vein fill and dark panel tone |
| `surface-dock` | Lowest visible dock area tone |
| `pill-dark` | Dark pill element background |
| `tile-indigo` | Indigo tile background |
| `accent-cyan-hi` | Cyan accent highlight |
| `accent-cyan-deep` | Deeper cyan accent used for focused states |
| `accent-gold` | Gold accent base |
| `accent-gold-hi` | Gold accent highlight |
| `accent-gold-deep` | Gold accent shade |
| `accent-purple` | Purple faction-related accent |
| `accent-purple-hi` | Purple accent highlight |
| `cta-gold-a` | First CTA gradient step |
| `cta-gold-b` | Second CTA gradient step |
| `asteroid-body` | Asteroid main surface body |
| `asteroid-shade` | Asteroid shaded region |
| `line-soft` | Soft cyan translucent stroke at roughly 25% opacity |
| `line-mid` | Medium cyan translucent stroke at roughly 50% opacity |
| `line-strong` | Strong cyan translucent stroke at roughly 85% opacity |
| `line-inner` | Inner bevel highlight stroke |
| `line-neutral` | Neutral translucent stroke |
| `panel-glass` | Translucent panel surface |
| `panel-hud` | HUD panel surface |
| `art-veil` | Art layer backdrop |
| `art-veil-soft` | Softer art layer backdrop |
| `tag-hot` | Hot limited-time item tag |
| `tag-limited` | Limited availability tag |

Translucent terminal tokens are written as eight-character hex codes consisting of six color digits followed by two alpha digits. They cannot be expressed cleanly as opaque six-digit values, so they remain inline hexes in `TERMINAL_HEX` and `:root`. This is intentional: without centralizing them, the parser checking "every color is registered" would not recognize them as legitimate palette entries unless they were first declared in one place.

The `TERMINAL_CSS_VARIABLES` map is generated programmatically by prefixing every terminal token name with `--`. This keeps CSS naming consistent and avoids hand-copying twenty-seven entries manually.

### Ore Colors and Level Colors

`ORE_HEX` models physical ore categories shown on canvases and labels. Each entry is keyed by an `OreColor` defined in `shared/src/types.ts`: `red`, `blue`, `green`, `black`, and `rare`.

| Ore Key | Hex | Intended Visual Role |
|---|---|---|
| `red` | `#E85D55` | Crystal / high-risk ore |
| `blue` | `#3CA7D6` | Vortex / standard ore |
| `green` | `#3CC68A` | Shadow / safe ore |
| `black` | `#B8CADF` | Low-contrast black ore label |
| `rare` | `#E6B85C` | Mega vein reward |

The documentation notes that `black` is deliberately brighter than `muted`. If black were equal to or darker than muted text, black ore labels would disappear beneath service-interface text.

`LEVEL_HEX` provides card borders and small level badges at levels 1 through 5. These deliberately reuse none of the ore colors, keeping rarity distinction separate from ore-type distinction.

| Level | Border Badge Color |
|---|---|
| 1 | Neutral gray-blue |
| 2 | Cyan-tinted light |
| 3 | Purple |
| 4 | Gold |
| 5 | Warm orange gold |

### Faction RGB Colors

`FACTION_RGB` assigns one numeric RGB per faction: crystal → red, vortex → blue, shadow → green. These values reference the same underlying RGB numbers as the corresponding ore colors so that canvas faction identity matches ore visual identity. However, in the DOM the names carry different responsibilities: `--success`, `--warn`, and `--danger` are UI semantics, while `--red`, `--blue`, `--green`, `--black`, and `--rare` are ore identities. This duplication exists because canvas painting needs base-16 integers for both ore surfaces and faction rings, while CSS names express separate meaning.

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [types.ts:1-9](../../../shared/src/types.ts#L1-L9)

## Architecture Overview

The color system has three connected flows. The central file produces plain-name-to-variable mappings and raw hex values. Consumers translate those into either CSS variables or canvas numbers. The test harness validates that no consumer bypasses the central file.

```mermaid
flowchart LR
    Palette["shared/src/palette.ts"]

    StyleVar["CSS variables<br/>CSS_VARIABLES<br/>ORE_CSS_VARIABLES<br/>LEVEL_CSS_VARIABLES<br/>TERMINAL_CSS_VARIABLES"]
    Hex["Hex constants<br/>UI_COLORS<br/>TERMINAL_HEX<br/>ORE_HEX<br/>LEVEL_HEX"]

    Styles["styles.css :root"]
    PhaserHex["Canvas numeric constants<br/>CANVAS_COLORS<br/>ORE_RGB<br/>FACTION_RGB"]

    Miner["MineScene.ts<br/>Phaser Graphics"]
    Test["design-system.test.ts"]

    Palette --> Hex
    Palette --> StyleVar
    Palette --> PhaserHex

    Hex --> Styles
    Hex --> PhaserHex
    StyleVar --> Styles

    PhaserHex --> Miner
    Styles --> Styles

    Test --> Palette
    Test --> Styles
```

**Diagram sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [styles.css:1-100](../../../apps/client/src/styles.css#L1-L100)
- [design-system.test.ts:80-152](../../../apps/client/test/design-system.test.ts#L80-L152)
- [MineScene.ts:1-30](../../../apps/client/src/scenes/MineScene.ts#L1-L30)

The CSS flow reads hex values as literal properties so browsers can use them as `var(--name)` inputs. The canvas flow converts hex strings into `Number.parseInt(hex.slice(1), 16)` results so Phaser's drawing functions accept integer ARGB values instead of CSS strings.

### CSS Variable Mapping Flow

```mermaid
sequenceDiagram
    participant Dev as "Developer"
    participant Palette as "shared/src/palette.ts"
    participant Styles as "styles.css :root"
    participant Test as "design-system.test.ts"

    Dev->>Palette: Add or edit a color token
    Dev->>Styles: Declare matching --var under :root
    Test->>Palette: Read UI_COLORS or TERMINAL_HEX
    Test->>Styles: Parse :root declarations
    Test->>Palette: Read CSS_VARIABLES or TERMINAL_CSS_VARIABLES
    Test->>Test: Compare registry values with CSS value
    Test-->>Dev: Fail if mismatch, pass if synchronized
```

**Diagram sources**
- [palette.ts:10-68](../../../shared/src/palette.ts#L10-L68)
- [styles.css:1-100](../../../apps/client/src/styles.css#L1-L100)
- [design-system.test.ts:80-122](../../../apps/client/test/design-system.test.ts#L80-L122)

### Hex-to-RGB Conversion Flow for Phaser

```mermaid
flowchart TD
    Start(["Canvas color request"]) --> Source["Source value comes from<br/>UI_COLORS, TERMINAL_HEX, or ORE_HEX"]
    Source --> Slice["Parse hex string, remove '#'"]
    Slice --> Parse["parseInt(hex, 16)"]
    Parse --> Result{"Value valid?"}
    Result -->|Yes| Return["Base-16 number<br/>returned to Phaser"]
    Result -->|No| Error["Return NaN or invalid draw color"]
    Return --> Draw["Graphics.fillStyle,<br/>Graphics.lineStyle,<br/>add.circle()"]
    Draw --> End(["Phaser renders color"])
    Error --> End
```

**Diagram sources**
- [palette.ts:127-154](../../../shared/src/palette.ts#L127-L154)
- [MineScene.ts:190-236](../../../apps/client/src/scenes/MineScene.ts#L190-L236)

## Detailed Component Analysis

### Palette Module Breakdown

The palette module consists of independently validated token groups plus conversions to numeric form. Grouping keeps related concerns separable, so an ore color change does not accidentally force UI semantic behavior changes.

| Concern | Constant | Type | Mapped By | Consumed By |
|---|---|---|---|---|
| UI theme colors | `UI_COLORS` | `as const` object | `Css_variables` | DOM panels, buttons, text, borders |
| UI variable map | `CSS_VARIABLES` | `Record<UiColorName, string>` | None; authoritative lookup | Test harness and maintainers |
| Terminal extras | `TERMINAL_HEX` | `as const` object | `TERMINAL_CSS_VARIABLES` | HUD glass, veins, tags, accents |
| Terminal variable map | `TERMINAL_CSS_VARIABLES` | Generated `Record<TerminalTokenName, string>` | None | Test harness |
| Ore identity | `ORE_HEX` | `Record<OreColor, string>` | `ORE_CSS_VARIABLES` | Canvas ore shapes and DOM labels |
| Ore numeric colors | `ORE_RGB` | `Record<OreColor, number>` | None | Canvas shape fills and strokes |
| Level badge colors | `LEVEL_HEX` | `Record<OreLevel, string>` | `LEVEL_CSS_VARIABLES` | Card borders and level badges |
| Faction identity | `FACTION_RGB` | `Record<FactionId, number>` | None | Canvas faction ring and visuals |
| Canvas utility | `hexToRgb` | Local helper | `CANVAS_COLORS`, `ORE_RGB` | Canvas layer only |

#### Class Relationship Diagram

```mermaid
classDiagram
    class UiColorName {
        <<Type>>
        primary
        on-primary
        primary-pressed
        canvas
        surface
        letterbox
        hairline
        ink
        muted
        subtle
        warning
        success
        success-surface
        success-ink
        danger
        danger-surface
        danger-border
        danger-ink
    }

    class TerminalTokenName {
        <<Type>>
        surface-steel-hi
        surface-recessed
        surface-dock
        cta-gold-a
        cta-gold-b
        line-soft
        line-mid
        line-strong
        art-veil
        tag-hot
        tag-limited
    }

    class OreColor {
        <<Type>>
        red
        blue
        green
        black
        rare
    }

    class OreLevel {
        <<Type>>
        1
        2
        3
        4
        5
    }

    class FactionId {
        <<Type>>
        crystal
        vortex
        shadow
    }

    class UI_COLORS {
        +primary
        +on-primary
        +canvas
        +surface
        +warning
        +success
        +danger
    }

    class CANVAS_COLORS {
        +primary
        +canvas
        +megaVein
        +veinFill
        +asteroidBody
        +asteroidShade
        +asteroidRim
    }

    class ORE_RGB {
        +red
        +blue
        +green
        +black
        +rare
    }

    class FACTION_RGB {
        +crystal
        +vortex
        +shadow
    }

    UI_COLORS --> CANVAS_COLORS : "converted by hexToRgb"
    ORE_HEX --> ORE_RGB : "converted by hexToRgb"
    ORE_RGB --> FACTION_RGB : "reused for identity"
```

**Diagram sources**
- [palette.ts:9-178](../../../shared/src/palette.ts#L9-L178)
- [types.ts:1-9](../../../shared/src/types.ts#L1-L9)

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [types.ts:1-9](../../../shared/src/types.ts#L1-L9)

### `hexToRgb` Behavior and Safety

`hexToRgb` removes the leading `#` and parses the remainder as a base-16 integer using `Number.parseInt(hex.slice(1), 16)`. It returns `NaN` when given anything other than a valid hexadecimal suffix, which means malformed hex will produce an invalid drawing color rather than a thrown exception inside the parser itself.

There is no explicit try/catch. This is acceptable because all callers construct values from the same literal constants. External callers should still validate before drawing if they accept user input, but palette consumers like `CANVAS_COLORS`, `ORE_RGB`, and `FACTION_RGB` are computed once at module load time.

| Input | Output Shape | Phaser Result |
|---|---|---|
| Valid 6-digit hex | Integer up to 16,777,215 | Normal color |
| Valid 8-digit hex including alpha | Alpha digits are included in parsing | Unintended result, since alpha is treated as higher-order color bits |
| Malformed hex | `NaN` | PhantomJS/Phaser error may occur during rendering |

Alpha-aware canvas colors require extra handling because Phaser interprets pure ARGB integers differently from CSS alpha syntax. The current palette uses CSS transparency for translucent strokes and veils, and reserves numeric colors for fully opaque surface fills. This is a good reason to keep alpha hex tokens out of `ORE_RGB` and `CANVAS_COLORS`; only opaque colors should go there.

The module also provides `shadeHex(hex, k)`, where `k > 0` moves a color toward white and `k < 0` moves it toward black. It parses the three channels, then interpolates each channel toward a target (255 for brightening, 0 for darkening) by the absolute amount. The `rgbaHex(hex, alpha)` function performs the same channel split but returns a CSS `rgba()` string suitable for canvas contexts where CSS variables do not work. Both helpers follow the same parsing convention, so any new caller should use them rather than reimplement channel math.

**Section sources**
- [palette.ts:127-178](../../../shared/src/palette.ts#L127-L178)

### How Canvas Consumers Use Numeric Colors

`MineScene.ts` imports `CANVAS_COLORS`, `FACTION_RGB`, `OLE_HEX`, `ORE_RGB`, `TERMINAL_HEX`, and `UI_COLORS` from the shared package and applies them to Phaser rendering primitives. The scene documents several depth-related constants controlling the order in which the mega-veil ring, normal veils, and cores are painted.

| Consumer | Token | Usage Pattern |
|---|---|---|
| Backdrop gradient | `TERMINAL_HEX.surface-steel-hi`, `UI_COLORS.canvas`, `UI_COLORS.letterbox` | Radial canvas gradient stops |
| Scanner rings | `CANVAS_COLORS.primary` | Line style and dotted arc segments |
| Asteroid surface | `CANVAS_COLORS.asteroidBody`, `CANVAS_COLORS.asteroidShade` | Filled circles |
| Asteroid rim | `CANVAS_COLORS.asteroidRim` | Stroked circle outline |
| Vein halo | `CANVAS_COLORS.asteroidShade` | Arc with low alpha |
| Vein core | `CANVAS_COLORS.veinFill` and `CANVAS_COLORS.canvas` | Filled and stroked arcs |
| Vein hit area | `CANVAS_COLORS.veinFill` | Nearly invisible interactive circle |
| Vein label text | `UI_COLORS.ink` and `UI_COLORS.canvas` | Fill color and stroke for legibility |
| Faction ring | `FACTION_RGB[faction]` | Stroke color selected by player faction |

The scene declares `TEXT_STROKE = UI_COLORS.canvas` so that on-canvas labels receive a dark outline against the asteroid. Only `CANVAS_COLORS` values are used for base colors; opacity and alpha are supplied separately. This pairing is important because mixing CSS-style alpha hexes with numeric color integers would corrupt channel interpretation.

**Section sources**
- [MineScene.ts:1-30](../../../apps/client/src/scenes/MineScene.ts#L1-L30)
- [MineScene.ts:187-240](../../../apps/client/src/scenes/MineScene.ts#L187-L240)
- [palette.ts:127-178](../../../shared/src/palette.ts#L127-L178)

### Why Status and Ore Colors Are Separate

The palette contains two distinct color families that look similar in isolation:

- **Ore family**: `--red`, `--blue`, `--green`, `--black`, `--rare`.
- **Status family**: `--success`, `--warn`, `--danger`, `--danger-border`, `--danger-ink`, `--success-surface`, `--success-ink`.

If success were mapped to green, a successful tap or deposit could visually resemble green ore. That ambiguity is called out directly in the `CSS_VARIABLES` documentation. Separating them means:

- UI semantic meaning travels through `--success`, `--warn`, and `--danger`.
- Game object identity travels through ore variables.
- Changes to one family do not silently alter the other.
- Tests compare each family against its own variable map.

This trade-off slightly increases repetition, but it preserves unambiguous feedback. In a mining game where color carries gameplay meaning, that clarity outweighs compactness.

**Section sources**
- [palette.ts:36-68](../../../shared/src/palette.ts#L36-L68)
- [palette.ts:142-160](../../../shared/src/palette.ts#L142-L160)
- [styles.css:13-26](../../../apps/client/src/styles.css#L13-L26)

## Dependency Analysis

The dependency direction is strictly outward from `palette.ts`. No production CSS code imports the TypeScript file, and no Canvas code imports styles. Communication occurs through duplicated literal hex values enforced by the test harness.

```mermaid
graph LR
    Palette["shared/src/palette.ts"]

    Test["apps/client/test/design-system.test.ts"]
    Styles["apps/client/src/styles.css"]
    Mine["apps/client/src/scenes/MineScene.ts"]

    Types["shared/src/types.ts"]

    Palette --> Types
    Test --> Palette
    Test --> Styles
    Mine --> Palette
```

**Diagram sources**
- [palette.ts:1-5](../../../shared/src/palette.ts#L1-L5)
- [design-system.test.ts:1-16](../../../apps/client/test/design-system.test.ts#L1-L16)
- [MineScene.ts:1-16](../../../apps/client/src/scenes/MineScene.ts#L1-L16)

The design test imports named exports from `@novus/shared`: `UI_COLORS`, `CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, `LEVEL_HEX`, `ORE_CSS_VARIABLES`, `ORE_HEX`, `TERMINAL_CSS_VARIABLES`, and `TERMINAL_HEX`, plus `createPlayerState` and the `OreLevel`, `PlayerState` types. It also parses comments out of `styles.css`, strips selector bodies, scans markup, and inspects `:root`. This makes the test expensive compared to a simple constant comparison, but it catches drift across four different artifact kinds.

### Assertions Implemented by the Design System Test

The test suite defines five assertions about the palette contract.

| Assertion Index | Responsibility | Failure Signal |
|---|---|---|
| 1 | Every `UI_COLORS` key declares a matching CSS variable with the correct hex | Missing or mismatched UI token variable |
| 2 | `ORE_HEX` and `LEVEL_HEX` equal their corresponding CSS variables | Missing or mismatched ore or level variable |
| 3 | Every `TERMINAL_HEX` token registers its generated `--name` variable | Missing or mismatched terminal token variable |
| 4 | No `:root` color variable is unregistered | Stray palette variable outside tracked groups |
| 5 | No literal hex exists outside `:root` | Handwritten stray hex in component CSS |

The fifth assertion operates on the entire CSS source after comments are removed. It replaces everything inside `:root` with empty space and then searches the remaining selector blocks for hex patterns ranging from three to eight digits. A developer who writes `background: #FF00FF` directly inside `.c-panel` will fail this check even if the color is visually correct.

The fourth assertion builds a `Set` from all exported variable names across `CSS_VARIABLES`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, and `TERMINAL_CSS_VARIABLES`. Any `:root` variable absent from that set fails the test. This encourages centralized declarations over ad hoc additions.

The second assertion verifies both ore and level variables in a single test case, which keeps the expected failure list short when either group drifts.

```mermaid
flowchart TD
    Start(["Run design-system test"]) --> ParseCss["Strip CSS comments and selector bodies"]
    ParseCss --> ScanRoot["Read all --variables under :root"]
    ScanRoot --> CheckUi["Check UI_COLORS variable mapping"]
    ScanRoot --> CheckOre["Check ORE_HEX and LEVEL_HEX mapping"]
    ScanRoot --> CheckTerminal["Check TERMINAL_HEX mapping"]
    CheckUi --> TrackVars["Build tracked variable set"]
    CheckOre --> TrackVars
    CheckTerminal --> TrackVars
    TrackVars --> CheckUntracked{"Any untracked :root variable?"}
    CheckUntracked -->|Yes| Fail["Fail: unregistered root var"]
    CheckUntracked -->|No| CheckStray{"Any hex outside :root?"}
    CheckStray -->|Yes| FailStray["Fail: stray literal hex"]
    CheckStray -->|No| Pass["Design system passes"]
```

**Diagram sources**
- [design-system.test.ts:80-152](../../../apps/client/test/design-system.test.ts#L80-L152)

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Performance Considerations

The palette module itself performs almost no runtime work. Conversions happen once when `@novus/shared` loads:

- `Object.entries(TERMINAL_HEX)` generates a fixed-length array.
- `Object.fromEntries(...)` creates the terminal variable map once.
- `Object.entries(ORE_HEX).map(...)` creates a fixed five-entry RGB map once.
- `hexToRgb` executes once per canvas color.

Per-frame costs are negligible compared to scene layout and Phaser geometry drawing. The heavier operation in the related module tree is the design test, which:

1. Reads all TypeScript and HTML files from `apps/client/src`.
2. Regex-scans class names from dynamic template injection.
3. Removes all CSS selectors and comments.
4. Parses `:root` variables.
5. Compares sets.

That cost is acceptable for CI and local development but irrelevant at runtime. Production consumers never read CSS ASTs or walk directories.

Two canvas-side recommendations follow from the current implementation:

- Keep numeric color conversion at module initialization time.
- Avoid converting hex strings per frame.
- Keep alpha-dependent tokens in CSS, not numeric color maps.
- Reuse `CANVAS_COLORS` entries rather than recreating numbers per vertex.
- Use `rgbaHex` for canvas alpha when a CSS variable cannot be applied.

## Troubleshooting Guide

### Adding a New UI Color Token

Follow these steps exactly so the design system stays green.

1. Add the hex value to `UI_COLORS` using a stable kebab-case name.
2. Derive the desired CSS variable name and add it to `CSS_VARIABLES` under the same key.
3. Open `apps/client/src/styles.css`.
4. Add `--variable-name: #HEXVALUE;` under the existing `/* Палитра интерфейса */` block.
5. Run the design-system test to confirm registration.
6. Apply the variable in relevant DOM classes instead of duplicating the hex.

If the new color should appear in Phaser output, add it to `CANVAS_COLORS` after calling `hexToRgb(...)`. Do not put translucent alpha hexes there unless you explicitly understand Phaser's numeric ARGB interpretation.

### Adding a Terminal Token

Terminal tokens are intentionally separate from the base UI group. Follow the same process, but use `TERMINAL_HEX` and rely on the auto-generated `TERMINAL_CSS_VARIABLES`. Add the corresponding `--name` under the `/* Терминальные токены */` block in `styles.css`. Because the variable name is derived from the token name, you must preserve spelling exactly between the JavaScript key and the CSS `--name`.

### Adding an Ore Color

Adding an ore color affects gameplay identity and canvas output. Update `ORE_HEX`, the `OreColor` union in `types.ts`, and `ORE_CSS_VARIABLES`. Then update `ORE_RGB` only if canvas geometry needs the numeric form. Finally, update `FACTION_RGB` only if the faction's gameplay color should change; changing `FACTION_RGB` changes both canvas and implied identity.

### Common Design System Failures

#### Unregistered Root Variable

Error pattern: assertion 4 finds a `:root` variable name absent from all four tracked variable lists.

Fix options:
- Map the name in the appropriate `*_CSS_VARIABLES` record.
- Remove the variable if it is unused.
- Move a copied value back into `palette.ts` and reference it from CSS.

Do not disable the assertion to hide a leaked variable.

#### Stray Literal Hex Outside `:root`

Error pattern: assertion 5 finds a hex string anywhere outside `:root`.

Typical cause: a component class sets `background`, `color`, `border-color`, or `box-shadow` directly.

Fix: replace the hex with `var(--name)` from the palette. If the value is a semi-transparent version of an existing token, derive it with `color-mix` or `rgba()` around the CSS variable rather than introducing another standalone literal.

#### Mismatched Value

Error pattern: assertion 1, 2, or 3 reports a specific token whose CSS value differs from the exported constant.

Likely cause: one file was edited and the other forgotten.

Fix: edit `palette.ts` first, then run the failing test to identify the exact CSS variable, then synchronize `styles.css`.

#### Missing Palette Export

Error pattern: test compilation fails, or TypeScript reports a missing export.

Cause: the test imports something that is not re-exported through `shared/src/index.ts`, or a newly added key was omitted from a `*_CSS_VARIABLES` map.

Fix: ensure the export exists in `palette.ts` and flows through `index.ts`, and verify every token key has a corresponding CSS mapping.

#### Canvas Color Looks Wrong

Error pattern: hex-based UI color is correct, but Phaser geometry shows black, white, or distorted hue.

Causes include:

- Passing an 8-digit alpha hex into `CANVAS_COLORS`, where the alpha bytes become high-order color channels.
- Using a CSS variable where Phaser expects a numeric color.
- Mixing CSS opacity with numeric alpha arguments incorrectly.
- Reusing an alpha token through `ORE_RGB` or `CANVAS_COLORS`.

Inspect the specific `*RGB` map being consumed. Only non-alpha hexes should enter numeric color maps.

**Section sources**
- [design-system.test.ts:80-152](../../../apps/client/test/design-system.test.ts#L80-L152)
- [palette.ts:70-178](../../../shared/src/palette.ts#L70-L178)
- [styles.css:1-100](../../../apps/client/src/styles.css#L1-L100)

## Conclusion

Novus 9's palette system centralizes color meaning in one module and verifies that CSS and canvas outputs stay synchronized. The split between UI, terminal, ore, level, and faction concerns gives designers and engineers clear ownership boundaries. The split between ore identity and UI status semantics guards against the most likely visual regression: confusing success with green ore.

The strongest mechanism is not the TypeScript types alone, but the design-system test, which treats `shared/src/palette.ts` as binding between JavaScript and CSS. As long as developers treat the TypeScript file as the source of truth and use the listed workflow, the system continues to prevent accidental drift.

For future expansion, prefer extending the existing token groups rather than introducing ad hoc colors. When canvas consumption is required, convert hex through `hexToRgb` once and cache the result. Keep alpha and translucency in CSS variables unless Phaser numeric ARGB interpretation is explicitly intended.

## Appendices

### Step-by-Step Workflow Summary

| Step | File | Change Required |
|---|---|---|
| 1 | `shared/src/palette.ts` | Add hex to the appropriate token group |
| 2 | `shared/src/palette.ts` | Add variable mapping to the appropriate `*_CSS_VARIABLES` record |
| 3 | `shared/src/types.ts` | Extend union type only for ore, level, or faction membership |
| 4 | `apps/client/src/styles.css` | Add matching `:root` custom property |
| 5 | `apps/client/src/styles.css` | Replace stray literal with `var(--name)` where used |
| 6 | Optional: `shared/src/palette.ts` | Add numeric entry to `CANVAS_COLORS` or `*RGB` |
| 7 | `apps/client/test/design-system.test.ts` | No edit should be required |
| 8 | Run Vitest | Confirm all five assertions pass |

**Section sources**
- [palette.ts:1-178](../../../shared/src/palette.ts#L1-L178)
- [types.ts:1-9](../../../shared/src/types.ts#L1-L9)
- [design-system.test.ts:80-152](../../../apps/client/test/design-system.test.ts#L80-L152)