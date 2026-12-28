---
title: "Spacing, Radius, Motion & Derived Effects"
source: qoder-repowiki
slug: "design-tokens-spacing-motion"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "design-tokens"
---
# Spacing, Radius, Motion & Derived Effects

<cite>
**Referenced Files in This Document**
- [styles.css](../../../apps/client/src/styles.css)
- [palette.ts](../../../shared/src/palette.ts)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Where These Tokens Live](#where-these-tokens-live)
3. [Core Tokens in :root](#core-tokens-in-root)
4. [Spacing Tokens](#spacing-tokens)
5. [Geometry Tokens](#geometry-tokens)
6. [Radius Token Set](#radius-token-set)
7. [Motion Token Set](#motion-token-set)
8. [Derived Effect Tokens](#derived-effect-tokens)
9. [How Tokens Compose Components](#how-tokens-compose-components)
10. [Design System Enforcement Rules](#design-system-enforcement-rules)
11. [Choosing a Token When Adding an Element](#choosing-a-token-when-adding-an-element)
12. [Why color-mix Derivations Are Required](#why-color-mix-derivations-are-required)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Conclusion](#conclusion)

## Introduction

This document explains the geometric, motion, spacing, and derived effect tokens declared in the `:root` block of the client stylesheet. They are the single source of truth for how space, curvature, timing, glow, borders, and textures look across every HUD panel, button, sheet, toast, and tile in the game's UI layer.

The central contract is discipline by convention: colors, spacings, radii, and timings are always referenced through CSS custom properties rather than repeated as literals. A regression test reads `:root`, extracts every variable whose value is a hex literal, and compares them against the mappings exported from `@novus/shared`. Any unregistered hex variable inside `:root` or any literal hex color remaining outside `:root` causes the test suite to fail.

When adding a new visual element, pick an existing token first. If the needed spacing, radius, duration, border thickness, or glow does not exist, extend the palette and add the corresponding variable in `:root`; do not hard-code a number or inline alpha next to a color.

**Section sources**
- [styles.css:1-116](../../../apps/client/src/styles.css#L1-L116)
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Where These Tokens Live

The tokens described here live exclusively in one file: `apps/client/src/styles.css`. Their enforcing logic lives in `apps/client/test/design-system.test.ts`, which:

- Loads `../src/styles.css` (with comments stripped).
- Extracts every `:root { ... }` block and captures only declarations whose value matches a hex literal of 6–8 characters.
- Compares those variable names and values against exported mappings from `@novus/shared`: `UI_COLORS` / `CSS_VARIABLES`, `ORE_HEX` / `ORE_CSS_VARIABLES`, `LEVEL_HEX` / `LEVEL_CSS_VARIABLES`, and `TERMINAL_HEX` / `TERMINAL_CSS_VARIABLES`.
- Re-scans rendered markup and all `.ts`/`.html` client sources to verify class coupling in both directions.
- Asserts that no literal hex color remains after the entire `:root { ... }` block is stripped from the stylesheet text.

```mermaid
flowchart TD
    Palette["palette.ts exports<br/>UI_COLORS / ORE_HEX / LEVEL_HEX / TERMINAL_HEX"] --> Test["design-system.test.ts"]
    Styles["apps/client/src/styles.css<br/>:root variables"] --> Test
    Test["Extract --name: <hex> pairs from :root"] --> Compare["Compare name via CSS_VARIABLES maps and value against hex literal"]
    Test["Strip :root from stylesheet text"] --> Scan["Scan remaining CSS for #... hex"]
    Scan --> Stray{"Any stray literal color?"}
    Stray -->|No| Pass["Test passes"]
    Stray -->|Yes| Fail["Build fails until fixed"]
    Test --> Consumers["Verify markup ↔ CSS class coupling"]
```

**Diagram sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Core Tokens in :root

The file opens with a comment stating that terminal-style values equal `UI_COLORS`, `ORE_HEX`, `LEVEL_HEX`, and `TERMINAL_HEX` from `shared/src/palette.ts`, and that equality is verified by `design-system.test.ts`. New colors must be added there first.

The relevant blocks in `:root` fall into these categories:

- **Interface palette** — background, panel surface, line, text, dim, warning, success, danger, accent, and related surfaces.
- **Ore level colors** — card frame and level-badge border colors; the comment explicitly states the palette does not repeat ore colors themselves.
- **Terminal tokens** — extra surfaces, accent families, stroke opacity levels, glass variants, tag colors, and four `--line-*` opacity levels.
- **Geometry** — `--edge`, `--edge-menu`, `--tap`, `--hair`, and the six radius variables.
- **Typography** — fonts, font sizes, line heights, letter-spacing scales.
- **Spacing** — `--sp-1` through `--sp-6`.
- **Motion** — `--ease`, `--dur-fast`, `--dur`, `--dur-slow`.
- **Derived effects** — glows, inner bevel, circuit pattern, dot grid.

The visible design contract is that *visual language is theme-level* and *component behavior is property-level*. A component never invents a literal hex such as `#3CA7D6`; it asks for `var(--accent)` or a semi-transparent mixture of it.

**Section sources**
- [styles.css:1-116](../../../apps/client/src/styles.css#L1-L116)
- [palette.ts:11-84](../../../shared/src/palette.ts#L11-L84)

## Spacing Tokens

Spacing is deliberately sparse so layout rhythm stays consistent between the mobile 9:16 game column, the wider desktop container, and panels nested at many depths.

| Token | Value | Intended purpose | Where it appears |
|---|---|---|---|
| `--sp-1` | `4px` | Tight micro gaps between adjacent small elements | `.dim` margins, icon/text rows |
| `--sp-2` | `6px` | Small gap between chip labels and badges | `.hud-top`, quota headers, `.setting` row |
| `--sp-3` | `8px` | Default content gap between siblings and group members | `.hud` flex children, quota rows, nav groups |
| `--sp-4` | `12px` | Base panel padding and internal card spacing | `.c-panel`, `.card`, `.panel` header inset |
| `--sp-5` | `16px` | Larger structural offsets such as section-to-section gaps | `.panel h3` section heading margins |
| `--sp-6` | `20px` | Largest available vertical rhythm | Outer `.panel` bottom padding, drawer bottoms |

Use the smallest token that satisfies readability and touch targets. Connected siblings should use `--sp-1` or `--sp-2`; separate groups should prefer `--sp-3` or larger. Avoid hard-coded `margin` values on newly added elements, because arbitrary numbers break the documented spacing ladder and make width-sensitive layouts drift.

`--sp-4` is the canonical default for anything resembling a card or panel interior, used by both `.c-panel` and `.card` as their base padding.

**Section sources**
- [styles.css:97-102](../../../apps/client/src/styles.css#L97-L102)
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)
- [styles.css:728-733](../../../apps/client/src/styles.css#L728-L733)
- [styles.css:983-986](../../../apps/client/src/styles.css#L983-L986)

## Geometry Tokens

The four geometry tokens define physical constraints rather than styling decisions. They answer three questions: how far should floating content sit from edges, how big should a tappable hit area be, and how thin should a divider be.

| Token | Value | Meaning | Consumer example |
|---|---:|---|---|
| `--edge` | `12px` | HUD inset from screen edge in portrait mode | `.hud` uniform padding around its children |
| `--edge-menu` | `14px` | Drawer and panel content inset wider than the HUD | Left/right padding inside `.panel` and tab bodies; negative margin pull-outs |
| `--tap` | `44px` | Minimum interactive target height/width | `.c-btn` minimum dimensions and radar-style buttons |
| `--hair` | `1px` | Thinnest legal divider thickness | Borders, dividers, and progress-track strokes |

`--edge` is the HUD anchor. The `.hud` container applies it as uniform padding and nests children with `--sp-3` and `--sp-2`, keeping the HUD visually aligned with the canvas even though the canvas itself draws `--hair` borders on each side.

`--edge-menu` is intentionally larger because menus are dense lists of selectable items. Its multiplier form also appears in negative margin calculations that let pull-out drawers reach under sticky headers without being clipped by ancestor padding.

`--tap` is both a constraint and a consistency marker. Buttons declare it as their minimum width and height, while non-button touch targets such as the radar row and `.setting` explicitly restate `min-height: var(--tap)`. Keeping 44px consistent across platform styles removes ambiguity about what counts as a reachable control.

`--hair` is the project-wide divider token. It is used together with `--line-soft`, `--line-mid`, and `--line-strong`, where `--hair` supplies the unit and the named line tokens supply the opacity and color mix. The distinction matters: changing a global `--line-*` value shifts hair-line borders everywhere at once instead of requiring individual edits.

```mermaid
flowchart LR
    Screen["Phone / Desktop viewport"] --> Edge["--edge = 12px<br/>HUD inset"]
    Screen --> MenuEdge["--edge-menu = 14px<br/>Drawer inset"]
    Edge --> Content["Content columns<br/>gap via --sp-*"]
    MenuEdge --> List["Selectable list<br/>gaps via --sp-3"]
    Hit["Every interactive node"] --> Tap["--tap = 44px min size"]
    Divider["Any linear separator"] --> Hair["--hair = 1px"]
```

**Diagram sources**
- [styles.css:69-72](../../../apps/client/src/styles.css#L69-L72)
- [styles.css:337-342](../../../apps/client/src/styles.css#L337-L342)
- [styles.css:224-231](../../../apps/client/src/styles.css#L224-L231)
- [styles.css:750-752](../../../apps/client/src/styles.css#L750-L752)

**Section sources**
- [styles.css:69-72](../../../apps/client/src/styles.css#L69-L72)
- [styles.css:337-342](../../../apps/client/src/styles.css#L337-L342)
- [styles.css:224-231](../../../apps/client/src/styles.css#L224-L231)
- [styles.css:296-302](../../../apps/client/src/styles.css#L296-L302)
- [styles.css:750-752](../../../apps/client/src/styles.css#L750-L752)

## Radius Token Set

The radius tokens follow a deliberate progression from sharp-but-not-sharp to fully rounded.

| Token | Value | Visual role | Representative consumer |
|---|---:|---|---|
| `--radius-xs` | `4px` | Tiny chips, level badges, and low-priority warnings | `.warn`, `.map-step` |
| `--radius-sm` | `8px` | Secondary controls and compact labels | Primary `.c-btn`, `.c-chip`, close buttons, action rows |
| `--radius-md` | `10px` | First-class panels and segmented containers | `.c-panel`, `.c-tabs`, `.card` |
| `--radius-lg` | `14px` | Prominent grouped blocks and onboarding selection cards | `.onboarding` outer shell |
| `--radius-sheet` | `16px` | Full-sheet drawers rising from the bottom | Bottom-sheet corners excluding the anchored edge |
| `--radius-pill` | `999px` | Caps, infinite rounding, progress fills | `.bar` track/fill, map nodes, select focus rings, checkbox knobs |

### Which token governs which shape

**Cards.** The project treats `.c-panel` as the canonical card shell. Its default state applies `--radius-md`, a `--hair` border using `var(--line)`, and `--sp-4` padding. Because `.c-panel` declares local overrides for `--fill` and `--line`, card appearance adapts per variant (for example `.c-panel--hud`) without redefining radius, padding, or spacing. A second, lower-level card primitive `.card` exists alongside `.c-panel` and uses the same `--radius-md` plus `--inner-bevel`, so both shells agree.

**Sheets.** The bottom sheet is distinct from a card because it occupies full width and anchors to the bottom edge. The `.base-sheet` and `.panel` shells apply `--edge-menu` horizontal insets and `--sp-6` bottom padding. `.panel` is opened by toggling the `.open` class, which triggers the `c-fade` animation at `--dur`.

**Pills.** `--radius-pill` is reserved for elongated caps rather than bounded rectangles. The `.bar` track and fill both use it so the cap always follows the track height. Buttons and chips intentionally do *not* use `--radius-pill`; they use `--radius-sm` because pills would look like capsules rather than control tiles.

**Small badges.** `--radius-xs` is used for data markers that overlap or stack, where `8px` would visually eat into neighboring glyphs. Level badges and map step boxes use it.

```mermaid
flowchart LR
    Xs["--radius-xs<br/>4px"] --> Badge["Level badges<br/>.warn/.map-step"]
    Sm["--radius-sm<br/>8px"] --> Controls["Buttons<br/>.c-chip<br/>.panel h2/close actions"]
    Md["--radius-md<br/>10px"] --> Card[".c-panel/.card"]
    Lg["--radius-lg<br/>14px"] --> Onboarding[".onboarding shell"]
    Sheet["--radius-sheet<br/>16px"] --> SheetRoot["Bottom sheets"]
    Pill["--radius-pill<br/>999px"] --> Cap[".bar<br/>Nodes, selects, checkboxes"]
```

**Diagram sources**
- [styles.css:73-78](../../../apps/client/src/styles.css#L73-L78)
- [styles.css:186-197](../../../apps/client/src/styles.css#L186-L197)
- [styles.css:221-222](../../../apps/client/src/styles.css#L221-L222)
- [styles.css:304-309](../../../apps/client/src/styles.css#L304-L309)
- [styles.css:436-440](../../../apps/client/src/styles.css#L436-L440)
- [styles.css:543-546](../../../apps/client/src/styles.css#L543-L546)
- [styles.css:793-798](../../../apps/client/src/styles.css#L793-L798)

**Section sources**
- [styles.css:73-78](../../../apps/client/src/styles.css#L73-L78)
- [styles.css:186-197](../../../apps/client/src/styles.css#L186-L197)
- [styles.css:286-294](../../../apps/client/src/styles.css#L286-L294)
- [styles.css:304-309](../../../apps/client/src/styles.css#L304-L309)
- [styles.css:376-382](../../../apps/client/src/styles.css#L376-L382)
- [styles.css:436-440](../../../apps/client/src/styles.css#L436-L440)
- [styles.css:543-546](../../../apps/client/src/styles.css#L543-L546)
- [styles.css:793-798](../../../apps/client/src/styles.css#L793-L798)

## Motion Token Set

Motion is expressed as one easing curve plus three durations. The easing curve is the only function-style value declared in `:root`, which is intentional: duration and curve always travel together in transition rules, so exposing them as named variables lets hover, focus, active-state, and animation code stay predictable.

| Token | Value | Category | Where it animates |
|---|---|---|---|
| `--ease` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Accelerating ease | Almost all transitions and entrance animations |
| `--dur-fast` | `140ms` | Snappy response | `transform` and `filter` feedback on pressed states |
| `--dur` | `190ms` | Default interaction | Hover color/border/box-shadow/background transitions |
| `--dur-slow` | `240ms` | Structural reveal | Sheet entrance animations, long progress bar fills, slide-ins |

### Timing rationale

`--dur-fast` is deliberately shorter than `--dur`. Fast properties respond to finger contact quickly enough that the press feels grounded, while slower visual properties such as glow and background color take slightly longer to avoid competing with instantaneous positional feedback.

`--dur` is the baseline transition time. `.c-panel`, `.c-btn`, `.card`, most `.nav` state selectors, `.onboarding [data-faction]`, and `.setting input[type="checkbox"]` apply it to color, border, shadow, background, and transform.

`--dur-slow` is reserved for reveals and progress changes that span meaningful structural transitions — a drawer arriving on screen or a bar filling across multiple ticks. Animations using it include `c-glow-in` on sheets and the `.bar` progress width change. The top-level `prefers-reduced-motion: reduce` media query then collapses every `transition-duration` to `1ms` and every animation duration accordingly.

### Interaction sequence

```mermaid
sequenceDiagram
    participant User as "Player"
    participant Button as ".c-btn"
    participant Tabs as ".c-tab"
    participant Panel as ".c-panel /.card"

    User->>Button: Pointer enter
    Button->>Button: Apply brightness filter + accent border
    Button->>User: Background/border transition at --dur via --ease
    User->>Button: Pointer down
    Button->>Button: Brightness drop + translateY(1px)
    Button->>User: transform/filter at --dur-fast via --ease
    User->>Button: Pointer up
    Button->>User: Return to idle over --dur

    User->>Tabs: Tab hover / aria-selected
    Tabs->>Tabs: Text → elevated gradient
    Tabs->>User: Color/background/border/box-shadow at --dur via --ease

    User->>Panel: Hover
    Panel->>User: Border and shadow transition at --dur via --ease
```

**Diagram sources**
- [styles.css:104-107](../../../apps/client/src/styles.css#L104-L107)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:304-310](../../../apps/client/src/styles.css#L304-L310)
- [styles.css:186-197](../../../apps/client/src/styles.css#L186-L197)

**Section sources**
- [styles.css:104-107](../../../apps/client/src/styles.css#L104-L107)
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:304-310](../../../apps/client/src/styles.css#L304-L310)
- [styles.css:388-394](../../../apps/client/src/styles.css#L388-L394)
- [styles.css:636-640](../../../apps/client/src/styles.css#L636-L640)
- [styles.css:700-701](../../../apps/client/src/styles.css#L700-L701)
- [styles.css:1018-1024](../../../apps/client/src/styles.css#L1018-L1024)

## Derived Effect Tokens

The derived tokens create layered visuals without introducing new color literals. Each declaration references palette variables through `color-mix(in srgb, ...)`, so the color system remains authoritative.

| Token | Composition type | Purpose |
|---|---|---|
| `--glow-cyan` | `box-shadow` via `color-mix(in srgb, var(--accent) 28%, transparent)` | Primary action halo |
| `--glow-gold` | `box-shadow` via `color-mix(in srgb, var(--accent-gold) 28%, transparent)` | Currency/upgrade action halo |
| `--glow-purple` | `box-shadow` via `color-mix(in srgb, var(--accent-purple) 30%, transparent)` | Rare/elevated-state halo |
| `--inner-bevel` | `inset 0 1px 0 var(--line-inner)` | Surface rim lighting on panels, buttons, chips, sheets |
| `--bg-circuit` | Inline SVG data URI | Faint terminal microchip trace texture imported at ~0.09 stroke opacity |
| `--dot-grid` | Radial gradient via `color-mix` | Fine repeating dot field sized to a 12px tile |

### Opacity strategy

None of these effects hard-code a numeric alpha next to a literal hex in the CSS layer:

- `--glow-cyan`, `--glow-gold`, and `--glow-purple` compute opacity as `28%`, `28%`, and `30%` against `transparent` in sRGB color space.
- `--line-inner` supplies a precomputed neutral inner highlight tone derived from the palette.
- `--bg-circuit` embeds a self-contained SVG whose strokes and dot fills already carry `stroke-opacity="0.09"` and `fill-opacity="0.18"` in the resource itself; the CSS layer imports the whole resource as a single token and does not add transparency.
- `--dot-grid` computes each 1px dot’s color from `var(--accent)` mixed at `14%`.

The difference between the three glows is semantic: cyan for primary interactions, gold for economy-related interactions, and purple for rare/elevated signals. Changing `--accent`, `--accent-gold`, or `--accent-purple` automatically retunes every glow that depends on it.

### Where derivations appear elsewhere

Derivation is not limited to the `:root` block. The rest of the stylesheet similarly mixes palette tokens for soft backgrounds, borders, and decorative halos, while keeping literal hexes confined to `:root`. Examples include the hint background/border, selected tab drop-shadow, `.c-btn--gold`, `.bar` progress track border, `.warn` background/border, level badge backgrounds, `.onboarding [data-faction]` selected radial gradient, and `.nav button.active .icon` filter.

```mermaid
graph TB
    Accent["--accent"] --> MixA["color-mix<br/>Cyan glow"]
    Gold["--accent-gold"] --> MixG["color-mix<br/>Gold glow"]
    Purple["--accent-purple"] --> MixP["color-mix<br/>Purple glow"]
    InnerLine["--line-inner"] --> Bevel["--inner-bevel"]
    Pattern["Inline SVG<br/>opacity attributes"] --> Circuit["--bg-circuit"]
    Accent --> DotGrid["radial-gradient<br/>--dot-grid"]
    MixA --> Shadows["box-shadow consumers"]
    MixG --> Shadows
    MixP --> Shadows
    Bevel --> Panels["Panels, buttons, chips, sheets"]
    Circuit --> AppBg["Terminal screen edge background"]
    DotGrid --> Decorative["Decorative fields"]
```

**Diagram sources**
- [styles.css:109-116](../../../apps/client/src/styles.css#L109-L116)
- [styles.css:383-388](../../../apps/client/src/styles.css#L383-L388)
- [styles.css:793-798](../../../apps/client/src/styles.css#L793-L798)

**Section sources**
- [styles.css:109-116](../../../apps/client/src/styles.css#L109-L116)
- [styles.css:146-156](../../../apps/client/src/styles.css#L146-L156)
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:383-388](../../../apps/client/src/styles.css#L383-L388)
- [styles.css:793-798](../../../apps/client/src/styles.css#L793-L798)

## How Tokens Compose Components

Components are thin compositions of token variables plus minimal localized overrides. They rarely contain raw units except where accessibility requires a minimum.

### `.c-panel` composition

`.c-panel` demonstrates the intended architecture:

1. It declares three local CSS custom properties: `--fill` defaults to `var(--panel)`, `--line` defaults to `var(--line-soft)`, and `--glow` defaults to `none`.
2. It applies `padding: var(--sp-4)`.
3. It applies `background: var(--fill)`.
4. It draws a `--hair` border using `var(--line)`.
5. It rounds with `--radius-md`.
6. It composes shadows from `var(--inner-bevel)` and `var(--glow)`.
7. It transitions `border-color` and `box-shadow` with `--dur` and `--ease`.

The modifier `.c-panel--hud` does not redefine the shell. It changes `--fill` to `var(--panel-hud)` and `--line` to `var(--line-mid)`, adds backdrop blur, and replaces the box-shadow with a colored tint, producing a HUD-specific panel with the same radius, padding, and transition timing. This is why panels compose cleanly and why changing `--sp-4`, `--radius-md`, or `--dur` updates every panel variant at once.

```mermaid
classDiagram
    class RootVariables {
        +--panel
        +--panel-hud
        +--line
        +--line-soft
        +--line-mid
        +--inner-bevel
        +--radius-md
        +--sp-4
        +--dur
        +--ease
    }
    class CPanel {
        +string fill
        +string line
        +string glow
        +applyPadding()
        +applyBackground()
        +applyBorder()
        +applyRadius()
        +applyBoxShadow()
        +transitionHoverActive()
    }
    class CPanelHud {
        +overrideFill(panel_hud)
        +overrideLine(line_mid)
    }
    CPanel --> RootVariables : "reads default tokens"
    CPanelHud --|> CPanel : "overrides fill and line"
```

**Diagram sources**
- [styles.css:60-78](../../../apps/client/src/styles.css#L60-L78)
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)

### `.c-btn` composition

`.c-btn` consumes:

- `--sp-2` as the gap between icon and label.
- `--tap` for both `min-width` and `min-height`.
- `--hair` for the border.
- `--radius-sm` as its radius.
- `--inner-bevel` for the inset rim.
- Variant-local `--fill`, `--line`, and `--btn-glow`.
- Duration-based transitions for background, border, shadow, transform, and filter.

Variants show the extension point model clearly. `.c-btn--primary`, `.c-btn--gold`, and `.c-btn--dark` override `--fill`, `--line`, `--btn-glow`, and optionally `color`. They do not change padding, radius, timing, or hit size. Hover raises brightness and accent-border color; active presses lower brightness and translate the button downward; disabled variants suppress glow, reduce opacity, desaturate, and reset the transform.

### Tabs

`.c-tabs` provides the segmented rail using `--surface-recessed` background, `--hair` border, and `--radius-md`. Individual tabs use a local `7px` corner value and transition color, background, border, and box-shadow over `--dur` with `--ease`. Selected or pressed tabs switch to an indigo-to-recessed gradient with an accent-colored computed drop-shadow. The tab's own radius differs from `--radius-md` because the container already carries the parent curvature.

### Navigation buttons

`.nav button` applies `--dur` and `--ease` to color, background, icon opacity, and filter transitions. Active icons receive a tighter accent drop-shadow built from `color-mix`, reinforcing that derived glows live in the composition layer rather than the token declaration.

```mermaid
flowchart TD
    Tokens[":root spacing, radius,<br/>motion, derived tokens"] --> Shell[".c-panel<br/>.c-btn<br/>.c-tabs<br/>.nav button"]
    Shell --> Variants[".c-panel--hud<br/>.c-btn--primary<br/>.c-btn--gold<br/>.c-btn--dark<br/>.tab selected"]
    Variants --> States[":hover<br/>*:active<br/>*:disabled<br/>[aria-selected]"]
    States --> Shadow["box-shadow and<br/>drop-shadow via<br/>--inner-bevel or glow"]
```

**Diagram sources**
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:304-310](../../../apps/client/src/styles.css#L304-L310)
- [styles.css:636-640](../../../apps/client/src/styles.css#L636-L640)

**Section sources**
- [styles.css:186-248](../../../apps/client/src/styles.css#L186-L248)
- [styles.css:304-310](../../../apps/client/src/styles.css#L304-L310)
- [styles.css:636-640](../../../apps/client/src/styles.css#L636-L640)

## Design System Enforcement Rules

The test enforces four related contracts that make token discipline machine-checked rather than socially enforced.

### Contract 1 — Every palette variable exists in `:root` with the same value

For each entry in `UI_COLORS`, the test looks up the generated CSS variable name from `CSS_VARIABLES` and expects the extracted `:root` value to equal the lowercase hex. Ore and level tokens are checked against `ORE_HEX`/`LEVEL_HEX` using `ORE_CSS_VARIABLES`/`LEVEL_CSS_VARIABLES`. Terminal tokens are checked against `TERMINAL_HEX` and `TERMINAL_CSS_VARIABLES`.

### Contract 2 — No unknown hex-declared variable lives in `:root`

The test collects the full set of tracked variable names from `CSS_VARIABLES`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, and `TERMINAL_CSS_VARIABLES`. It then scans `:root` for every `--name: <hex>` declaration and asserts that none fall outside this set. This closes the gap where a developer could add a descriptive variable holding a literal hex without registering it in `shared`.

### Contract 3 — No literal hex color appears outside `:root`

After removing the entire `:root { ... }` block from the stylesheet text, the test scans the remainder for `#[0-9a-fA-F]{3,8}`. If any match remains, the test fails. This is exactly what prevents ad hoc inline alpha values, hardcoded borders, or accidental color literals in later selectors.

### Contract 4 — Markup and CSS stay coupled

Two tests verify the reverse direction:

- Every exact class from markup has a corresponding CSS rule, unless it is listed in `MARKUP_HOOKS` (`stock`, `settings`).
- Every dynamic family prefix from markup, such as `lvl-`, is matched by at least one CSS class starting with that prefix.
- Every CSS class has a consumer in either the rendered HUD output or the scanned `.ts`/`.html` client sources.

This means unused style modules cannot grow silently, and orphaned classes get reported as failures during testing.

```mermaid
flowchart TD
    ReadStyles["Read styles.css"] --> StripRoot["Strip :root block"]
    ReadStyles --> ExtractVars["Extract --name: hex pairs"]
    Stripped["Remaining CSS"] --> StrayCheck{"Contains<br/>literal hex?"}
    ExtractVars --> TrackedSet["Known variable names"]
    ExtractVars --> ValueCheck{"Value equals<br/>shared palette?"}
    StrayCheck -->|Yes| Fail["Fail: stray literal color"]
    StrayCheck -->|No| Pass1["Pass"]
    ValueCheck -->|Mismatch| Fail
    ValueCheck -->|Match| KnownCheck{"Variable name<br/>in tracked set?"}
    KnownCheck -->|No| Fail
    KnownCheck -->|Yes| CoupleTests["Markup ↔ CSS coupling"]
    CoupleTests --> ConsumerCheck{"All classes consumed?"}
    ConsumerCheck -->|No| Fail
    ConsumerCheck -->|Yes| AllPass["Full pass"]
```

**Diagram sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## Choosing a Token When Adding an Element

When adding a new layout or interactive element, follow this decision order.

### Choose spacing

1. Start with `--sp-3` for generic sibling separation.
2. Use `--sp-4` when creating anything resembling a card interior.
3. Use `--sp-1` or `--sp-2` for tightly related adjacent tokens.
4. Use `--sp-5` when grouping sections, and `--sp-6` for large container offsets.
5. Never write `margin: 12px` unless the number genuinely falls outside the ladder.
6. Use `--edge` for HUD gutters and `--edge-menu` for dense menu content.

### Choose a radius

1. Is the element a full card shell? Use `--radius-md`.
2. Is it a secondary control, chip, or close action? Use `--radius-sm`.
3. Is it a tiny badge or low-status indicator? Use `--radius-xs`.
4. Is it a prominent card in a grouped selection? Use `--radius-lg`.
5. Is it a bottom sheet drawer? Use `--radius-sheet` for the open corners only.
6. Is it a long-cap shape such as a progress fill? Use `--radius-pill`.
7. Never combine `--radius-pill` with `--radius-*` on the same element unless the intent is a capsule.

### Choose a duration

1. Does the change affect immediate tactile feedback such as `transform` or `filter`? Use `--dur-fast`.
2. Does the change affect color, border, shadow, or background state? Use `--dur`.
3. Is the change a reveal or multi-tick fill? Use `--dur-slow`.
4. Always pair the chosen duration with `--ease` in the same `transition` declaration.
5. Keep hover, focus, and active transitions on the same property chain whenever possible.

### Choose a derived effect

1. If you need glow, choose the semantic color first, then use the matching `--glow-*` token.
2. If you need an inset rim, use `--inner-bevel`.
3. If you need a repeating subtle field, reuse `--bg-circuit` or construct another radial gradient from `color-mix(in srgb, var(--accent), ...)`.
4. If you need a soft tinted surface, mix the palette variable rather than writing a new hex string.

### Concrete reference examples

- A new HUD card should start with the same composition as `.c-panel`: `--fill`, `--line`, `--sp-4`, `--radius-md`, `--hair`, `--inner-bevel`, `--dur`, and `--ease`. Override `--fill` and `--line` for variants the same way `.c-panel--hud` does.
- A new modal drawer should use `--edge-menu` insets, `--radius-sheet` for the opening corners, `--sp-4` content padding, `--dur-slow` for entrance animation, and `--ease` for every timing.
- A new progress-like element should use `--radius-pill` for ends and `--dur-slow` for width animation.
- A new action row should respect `--tap` for height, `--sp-2` for internal gap, and `--radius-sm` for the control surface.
- A new setting row should mirror `.setting`: `min-height: var(--tap)` with a `12px` gap between the toggle and its label.

**Section sources**
- [styles.css:69-78](../../../apps/client/src/styles.css#L69-L78)
- [styles.css:97-107](../../../apps/client/src/styles.css#L97-L107)
- [styles.css:109-116](../../../apps/client/src/styles.css#L109-L116)
- [styles.css:186-200](../../../apps/client/src/styles.css#L186-L200)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:543-546](../../../apps/client/src/styles.css#L543-L546)
- [styles.css:750-752](../../../apps/client/src/styles.css#L750-L752)

## Why color-mix Derivations Are Required

The test strips `:root` and then asserts zero hex literals remain in the rest of the stylesheet. That assertion alone makes inline alpha hexes impossible to add accidentally:

- Writing a border as `border: 1px solid #3CA7D63D` is rejected by the test, even though `#3CA7D63D` is semantically "cyan at partial alpha".
- Writing a background as `rgba(...)` may bypass the regex, but the design intent captured in the comment block is that *color derivation happens through variables*, not ad hoc expressions.
- Deriving through `color-mix(in srgb, var(--accent) N%, transparent)` keeps the hue under central control. Swapping `--accent` retunes every surface, glow, hint, tab shadow, and decorative gradient together.

Three reasons explain why the project chose this route over inline alpha hexes:

1. **Single source of hue.** Alpha varies the intensity; hue varies the meaning. The palette owns meaning.
2. **One place to audit visual contrast.** Contrast issues can be investigated by inspecting the palette and its mixes rather than searching every selector for scattered hex strings.
3. **Testable invariant.** A regex over the stylesheet can reject accidental divergence. Literal hexes in selectors defeat that guarantee.

The inline SVG in `--bg-circuit` is a narrow, byte-level exception: it contains embedded `#` literals because CSS cannot express an SVG path tree without an inline resource. However, the `stroke-opacity` and `fill-opacity` attributes are already tuned, and the CSS layer imports the whole resource as a single token. The important boundary is that CSS-side colors still flow through variables.

**Section sources**
- [design-system.test.ts:124-130](../../../apps/client/test/design-system.test.ts#L124-L130)
- [styles.css:109-116](../../../apps/client/src/styles.css#L109-L116)
- [styles.css:1-5](../../../apps/client/src/styles.css#L1-L5)

## Troubleshooting Guide

### Build fails saying a color literal was found outside `:root`

Move the color into `:root` as a token or derive it from an existing palette variable. Do not rewrite it as `rgba()` merely to silence the regex; the review expectation is variable-driven composition.

### Test reports a missing palette variable in `:root`

Add the new color to `shared/src/palette.ts` first, then add the matching CSS variable name and hex value to `:root`. Both sides must stay synchronized for the equality assertions to pass.

### Test reports an unknown variable in `:root`

A variable holds a literal hex but its name is not registered in `CSS_VARIABLES`, `ORE_CSS_VARIABLES`, `LEVEL_CSS_VARIABLES`, or `TERMINAL_CSS_VARIABLES`. Register it alongside the palette export.

### Test reports unstyled classes or dead classes

Either add a corresponding CSS rule for the markup class, remove the class from markup, or mark the hook as a markup-only marker if it genuinely has no visual rule. The test walks rendered HTML, template strings, and class-list mutations before comparing against the style module.

### A panel looks too sharp or too rounded

Change the token, not the component. Cards use `--radius-md`; buttons and chips use `--radius-sm`; sheets use `--radius-sheet`. Editing `.c-panel`'s radius locally will decouple that panel from other panels.

### Hover feels too slow or too fast

Do not change `--ease` globally unless you want every transition to move differently. Adjust the specific transition's duration slot — `--dur-fast` for transform/filter, `--dur` for color/shadow, `--dur-slow` for structural reveals.

### Glow is too strong or invisible

Ensure the element receives the expected `--glow-*` token through its local `--btn-glow` or `box-shadow` usage, and confirm the underlying palette variable is not overridden to black or neutral. Note that disabled elements explicitly set their glow to `none` by design.

### Accessibility concern for a small touch target

Apply `--tap` as the minimum dimension rather than shrinking padding to fit content. The HUD radar row shows the correct pattern for a large textual touch target that is not a `.c-btn`.

### Animation timing conflicts

If two properties on the same element animate with different durations, the shorthand can drop the longer duration. Put transitions on the shortest common denominator or separate the animations onto distinct properties.

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)
- [styles.css:214-234](../../../apps/client/src/styles.css#L214-L234)
- [styles.css:750-752](../../../apps/client/src/styles.css#L750-L752)

## Conclusion

The `:root` block in the client stylesheet is a compact contract rather than a collection of aesthetic constants. Spacing covers `--sp-1` through `--sp-6`; geometry defines `--edge`, `--edge-menu`, `--tap`, and `--hair`; radii progress from `--radius-xs` through `--radius-pill`; motion reduces all interaction timing to one easing curve and three durations; and derived effects create glows, inner bevels, circuit textures, and dot grids exclusively through palette variables.

Components consume these tokens rather than inventing them. `.c-panel` composes `--fill`, `--line`, `--radius-md`, `--sp-4`, `--hair`, `--inner-bevel`, `--dur`, and `--ease`, while variants override only semantics. `.c-btn` composes `--tap`, `--radius-sm`, `--sp-2`, and duration-aware transitions, with variants overriding `--fill`, `--line`, and `--btn-glow`. Tabs and navigation buttons follow the same pattern.

The enforcement test guarantees the discipline survives refactors. It checks that every palette token exists in `:root` with the correct value, that no undocumented hex variable is declared, that no literal color leaks outside `:root`, and that markup and CSS stay bijectively coupled. Following the token-selection guidance in this document keeps new components inside that invariant automatically.