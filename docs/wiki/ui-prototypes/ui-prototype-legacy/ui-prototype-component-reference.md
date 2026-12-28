---
title: "Component Class Reference"
source: qoder-repowiki
slug: "ui-prototype-component-reference"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototype-legacy"
---
# Component Class Reference

<cite>
**Referenced Files in This Document**
- [components.css](../../../../ui-prototype/css/components.css)
- [tokens.css](../../../../ui-prototype/css/tokens.css)
- [shell.css](../../../../ui-prototype/css/shell.css)
- [icons.js](../../../../ui-prototype/js/icons.js)
- [core.js](../../../../ui-prototype/js/core.js)
- [README.md](../../../../ui-prototype/README.md)
- [MANIFEST.md](../../../../ui-prototype/assets/art/MANIFEST.md)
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
This document is the authoritative class reference for the Lantern Order UI prototype component layer (`ui-prototype/css/components.css`). It catalogs every published `c-*` class, its visual effect, modifiers, child requirements, accessibility attributes, and where it belongs in the screen architecture. It also documents the `c-mapmarks` and `c-compass-frame` placement roles, the relationship between `Proto.markers` glyphs and marker styles, the full inline icon inventory, sizing conventions, typography, color discipline, layout safe area, edge chrome anchoring, motion budgets, feedback-first behavior, English invented-name copy rules, and the provenance rule that governs generated art.

The component layer is pure CSS plus a small JS registry; screens compose classes rather than creating bespoke DOM structures. The tokens file (`ui-prototype/css/tokens.css`) is the single source of truth for color, size, spacing, shape, and motion — components must never invent their own.

**Section sources**
- [tokens.css:1-30](../../../../ui-prototype/css/tokens.css#L1-L30)
- [components.css:1-60](../../../../ui-prototype/css/components.css#L1-L60)

## Project Structure
The prototype separates design surface into three CSS files and one JavaScript icon registry:

| Layer | File | Responsibility |
| --- | --- | --- |
| Tokens | `css/tokens.css` | Colors, fonts, type scale, spacing, motion, stage geometry, reduced-motion fallback |
| Base + Components | `css/components.css` | All `c-*` classes, keyframes, global reset |
| Shell | `css/shell.css` | Dev-mode switcher shell around the stage |
| Icon registry | `js/icons.js` | `Proto.icons`, `Proto.icon()`, `Proto.stars()`, `Proto.markers` |

```mermaid
graph TB
    subgraph "Presentation Layer"
        A["ui/index.html"]
        B["css/tokens.css"]
        C["css/components.css"]
        D["css/shell.css"]
        E["js/icons.js"]
    end
    A --> B
    A --> C
    A --> D
    A --> E
    C --> B
    E --> B
    E --> C
```

**Diagram sources**
- [components.css:1-60](../../../../ui-prototype/css/components.css#L1-L60)
- [tokens.css:1-30](../../../../ui-prototype/css/tokens.css#L1-L30)
- [icons.js:1-25](../../../../ui-prototype/js/icons.js#L1-L25)

**Section sources**
- [components.css:1-60](../../../../ui-prototype/css/components.css#L1-L60)
- [tokens.css:1-30](../../../../ui-prototype/css/tokens.css#L1-L30)

## Core Components
The following table summarizes the role, visual effect, and modifier surface of every first-class component class in `components.css`. See [Detailed Component Analysis](#detailed-component-analysis) for required markup, children, and accessibility.

| Class | Role | Visual Effect / Modifier Surface |
| --- | --- | --- |
| `.c-panel` | Chamfered panel frame | `--fill/--line/--line-2/--notch/--gap`; variants `.c-panel--glass`, `.c-panel--hud`, `.c-panel--dots` |
| `.c-glass` / `.c-row--glass` | Transparent row/tile surface | 0.08 white fill, inner hairline; hover brightens the border only on real buttons |
| `.c-stageframe/__rail/__rail--l/__rail--r` | Outer stage frame | Hairline + corner brackets via `inset: 5px`, micro vertical rail labels rotated per side |
| `.c-microblock` | Micro block container (absolute bottom-left) | Grid pinned to left via `var(--edge-menu, var(--edge))`, bottom 10 px |
| `.c-brk` | Corner bracket decoration | 8 px L-shaped tick bars offset outside via layered `linear-gradient` on `::after` |
| `.c-chrome/c-title/--plate/--hero` | Top chrome rail and title | Anchored at `var(--edge-menu)` top/left/right, `height: var(--tap)` |
| `.c-heading` | Panel heading / detail row heading | 20 px title weight, tight line-height |
| `.c-back` | Elongated back arrow touch target | 44×44 grid target, 34 px `c-ico`, sky glow on hover |
| `.c-close` | Bracketed close | 44×44, diamond inset box via `::before` plus 8 corner ticks via `::after` |
| `.c-btn` | Primary / gold / dark / block / short button | `min-width/min-height: var(--tap) 44px`; brightness filter; `--btn-glow` |
| `.c-chip/--hot/--limited/--teal/--gold` | Status label badge | 22 px tall, bold caps; notch 5 px, gap 0 |
| `.c-currency > .c-pill` | Currency pill in the top bar | 30 px height × 104 px min-width, badge column at `-9px` left |
| `.c-sec/__rule/__sub/__sub--count/__count` | Section header | Uppercase label + 1 px rule + optional sub-count; `--count` reads at 13 px |
| `.c-row/--glass/--btn/--dim/--compact/--tight/__ico/__label/__value` | List row | 28 px default height, right-aligned value; `--compact`/`--tight` shrink to 26 px |
| `.c-selected` | Selected row highlight | Indigo-tinted background, indigo border — follows `.c-glass` so the border wins |
| `.c-rail-list/>c-rail[aria-selected]::__text/__name` | Vertical rail tab | 132 px grid pin; `[aria-selected='true']` or `.is-active` adds a left sky bar and right gold chevron |
| `.c-tabs>/c-tab[aria-selected]` | Horizontal tab bar | `[aria-selected='true']` lifts 3 px, paints hatch top bar |
| `.c-tabs--dock` | Docked tab bar at bottom-left | Anchors to `--edge-menu` bottom at `9px` |
| `.c-card/--current/--claimed/--locked/__head/__num/__unit/__hatch/__label` | Reward card | Deep teal fill on current, gradient numerals per variant |
| `.c-well/--lg` | Item icon well | 44×44 grid cell with 26 px icon; `--lg` is 56×56 with a 32 px icon |
| `.c-qty` | Quantity overlay chip | Absolute `right: -6px; bottom: -9px`, body-weight text |
| `.c-mat--short` | Material cost shortfall host | Causes the nested `c-qty` border to turn red instead of the mid line color |
| `.c-slot/--empty/__lv/__empty` | Equipment slot | 72×72 with dashed X when empty, level label at bottom-right |
| `.c-emblem/--sky/--danger/--plain` | Party/clan emblem plate | Radial gradient by default; plain removes gradient and border |
| `.c-stars` | Rating star strip | Gold stars at 14 px; `is-off` dimmed; `role="img"` + aria-label from `Proto.stars()` |
| `.c-ring` | Circular gauge ring | 104 px default via `--ring-size`; track, ticks, arc, numeral, unit slots |
| `.c-bar/--danger/--gold/--ticks/__fill` | Straight progress bar | `--p` 0–100 drives width; animated over `--dur-slow` |
| `.c-ph/--scene/--plate/__tag/__tag--sm` | Art placeholder | Always-visible dashed tag; scene fills bounding box, plate adds dashed frame |
| `.c-art/--scene/--fill/--contain/--face` | Generated art frame | `<img>` carries `data-art="ai"`; clip-path matches parent chamfer |
| `.c-hatch` / `.c-micro/--lg` / `.c-ico/--sm/--chev/--fill` | Primitives | Hatch band, micro cap, 24/18/14 px icons, solid-fill glyph option |
| `.c-sheet/__panel/__head/__title/__body/__actions` | Modal sheet | Fade-in backdrop at z-index 20; panel animates in with glow-in |
| `.c-compass/.c-compass-frame` | Compass strip placement | Absolute top-center with a horizontal gradient veil |
| `.c-mapmarks` | Marker style container | Names `.is-block/.is-road/.is-objective/.is-hostile(.is-hostile-mark)/.is-player-ring/.is-player` |
| `.c-side/__head` | Right-hand detail panel | Pinned `right: --edge-menu`, `top: 68px`, 224 px wide |
| `.c-actions` | Bottom-right action buttons | Docked at `--edge-menu` right, `bottom: 9px`; expands child button min-width to 112 px |
| `.c-act` | Round HUD action button | 64×64 radial circle at bottom-right with cyan ring shadow |

**Section sources**
- [components.css:60-180](../../../../ui-prototype/css/components.css#L60-L180)
- [components.css:180-470](../../../../ui-prototype/css/components.css#L180-L470)
- [components.css:470-750](../../../../ui-prototype/css/components.css#L470-L750)
- [components.css:750-1089](../../../../ui-prototype/css/components.css#L750-L1089)

## Architecture Overview
The component layer composes around a fixed logical stage. Every screen mounts into `.stage`, which sets the logical 844 × 390 resolution, the typographic baseline, and resets user-select. The safe content area is 693 px wide and centered; edge chrome is anchored with `--edge: 12px` and menu chrome with `--edge-menu: 20px`. Top chrome uses `.c-chrome` anchored from all three edges and `--tap` height, while bottom anchors are applied by `.c-actions`, `.c-tabs--dock`, and `.c-act`.

```mermaid
graph TB
    Stage[".stage<br/>844 × 390, font, select-none"]
    Frame[".c-stageframe<br/>inset 5px, brackets"]
    Top[".c-chrome<br/>top/left/right = --edge-menu"]
    Title[".c-title / c-title--hero / c-title--plate"]
    Back[".c-back"]
    Close[".c-close"]
    Rail[".c-rail-list / c-rail"]
    Well[".c-well / c-qty"]
    Card[".c-card / c-well / c-slot"]
    Bar[".c-bar"]
    Tabs[".c-tabs > c-tab"]
    Side[".c-side / c-actions"]
    Act[".c-act 64 px round"]
    Map[".c-mapmarks"]
    Compass[".c-compass-frame + c-compass"]
    Sheet[".c-sheet / c-sheet__panel"]

    Stage --> Frame
    Stage --> Top
    Top --> Title
    Top --> Back
    Top --> Close
    Stage --> Rail
    Stage --> Well
    Stage --> Card
    Stage --> Bar
    Stage --> Tabs
    Stage --> Side
    Stage --> Act
    Stage --> Map
    Stage --> Compass
    Stage --> Sheet
```

**Diagram sources**
- [components.css:60-120](../../../../ui-prototype/css/components.css#L60-L120)
- [components.css:260-340](../../../../ui-prototype/css/components.css#L260-L340)
- [components.css:620-750](../../../../ui-prototype/css/components.css#L620-L750)
- [components.css:750-820](../../../../ui-prototype/css/components.css#L750-L820)
- [components.css:820-1000](../../../../ui-prototype/css/components.css#L820-L1000)
- [components.css:1000-1089](../../../../ui-prototype/css/components.css#L1000-L1089)

## Detailed Component Analysis

### Frames and Surfaces: `.c-panel/--glass/--hud/--dots`, `.c-glass`, `.c-stageframe/__rail--l/__rail--r`, `.c-microblock`, `.c-brk`, `.c-chrome/c-title/--hero/--plate`, `.c-back`, `.c-close`, `.c-heading`

`.c-panel`, `.c-btn`, `.c-chip`, `.c-card`, `.c-tile`, `.c-well`, `.c-slot`, and `.c-sheet__panel` share one shared pseudo-element drawing routine: outer hairline border, diagonal notch of the notched top-left corner, the fill, and an inset hairline forming a double-line frame. Customization happens entirely through CSS custom properties — `--fill`, `--line`, `--line-2`, `--notch`, `--gap`, `--line-style`.

- `.c-panel` sets default padding `var(--sp-4)`, defaults `--notch: 12px`, and overrides `--line-2` to `var(--line-inner)`. `.c-panel--glass` switches fill to translucent glass (`--panel-glass`) with a strong line and clears the inner line. `.c-panel--hud` swaps in the HUD scrim surface (`--panel-hud`). `.c-panel--dots::before` stacks a radial dot-grid between the notch gradient and the fill.
- `.c-glass` and `.c-row--glass` apply a thin translucent surface and inner hairline; intended for rows or tiles directly placed on the stage background. Hovering changes the border only when the element is actually a `button`, preventing static rows from appearing interactive.
- `.c-stageframe` adds a hairline border and bracket ticks via `::after`, pinned with `inset: 5px` and `z-index: 4`. Its descendant `.c-stageframe__rail` positions micro vertical labels; `.c-stageframe__rail--l` sits at `left: 2px` and `.c-stageframe__rail--r` at `right: 2px` rotated 180°.
- `.c-microblock` is a grid container pinned at the left edge and bottom 10 px using `var(--edge-menu, var(--edge))`.
- `.c-brk` provides eight corner ticks via layered `linear-gradient` backgrounds offset outside at `inset: -4px`; it is purely decorative.
- `.c-chrome` is absolutely positioned at `top/left/right: var(--edge-menu, var(--edge))`, `height: var(--tap)`, `z-index: 5`, containing `.c-chrome__title` or a direct `.c-title` pushed left with `margin-right: auto`.
- `.c-title--plate` pads slightly with a HUD scrim behind only the text. `.c-title--hero` uses an italic display face, gradient fill clipped via `background-clip: text`, and sky glow.
- `.c-back` and `.c-close` are both 44×44 grid targets. `.c-back` draws the elongated diamond-cut arrow via a 34px `c-ico`; `.c-close` draws a diamond inset box via `::before` plus the bracket ticks via `::after` around a 22px `c-ico`. Both glow sky on hover.
- `.c-heading` is the 20 px panel heading used in sheets, side panels, and cards.

```mermaid
flowchart TD
    Start(["Panel surface"]) --> Props["Read --fill / --line / --line-2 / --notch / --gap"]
    Props --> DrawBorder["Draw outer hairline border via ::before"]
    DrawBorder --> DrawNotch["Overlay notch gradient at top-left"]
    DrawNotch --> ApplyFill["Paint --fill background"]
    ApplyFill --> InsetLine["Inset --line-2 gap for double frame"]
    InsetLine --> Clip["clip-path polygon cuts the notched corner"]
    Clip --> End(["Surface ready"])
```

**Diagram sources**
- [components.css:100-180](../../../../ui-prototype/css/components.css#L100-L180)
- [components.css:180-270](../../../../ui-prototype/css/components.css#L180-L270)

**Section sources**
- [components.css:80-180](../../../../ui-prototype/css/components.css#L80-L180)
- [components.css:270-470](../../../../ui-prototype/css/components.css#L270-L470)

### Input Controls: `.c-btn/--primary/--gold/--dark/--block/--short`, `.c-chip/--hot/--limited/--teal/--gold`, `.c-currency/.c-pill`

`.c-btn` defines a 44 × 44 minimum touch target (`--tap`), uppercase body-weight text with caps letter-spacing, inner 14 px horizontal padding, and per-modifier fill, line, inner line, and glow variables. Hover brightens through `--btn-b`; active presses down 1 px; disabled and `[aria-disabled='true']` remove glow and lower opacity.

- `.c-btn--primary` supplies the indigo gradient fill (`--cta-primary-a` → `--cta-primary-b`), white line, white inner line, and `--glow-indigo`; hover replaces brightness with a doubled glow.
- `.c-btn--gold` supplies gold gradient fill (`--cta-gold-a` → `--cta-gold-b`), warm line, dark inner line, and `--glow-gold`; its text color is `var(--ink)` so it reads on light gold.
- `.c-btn--dark` uses the pill-dark fill and soft line.
- `.c-btn--block` forces full width within its flex container.
- `.c-btn--short` turns the border red and recolors the first child icon to `--danger`, signalling the player cannot afford the price.

`.c-chip` is a compact 22 px tall status badge with its own notch/gap defaults (`--notch: 5px`, `--gap: 0`), available in `.c-chip--hot`, `.c-chip--limited`, `.c-chip--teal`, and `.c-chip--gold`.

`.c-currency` is a flex row holding multiple `.c-pill` items spaced 10 px apart. Each `.c-pill` is a 30 px × 104 px button-like container: a left coin badge column at `left: -9px` (28 px circle, gold tinted ring), the numeric value right-aligned, and an optional `+n` readout in `.c-pill__add`. The entire pill widens its hit area to 44 px tall via a `::after` ghost set at `inset: -8px 0`. `.c-pill.is-bump` applies a gold border and glow temporarily on value change.

**Section sources**
- [components.css:180-270](../../../../ui-prototype/css/components.css#L180-L270)
- [components.css:340-470](../../../../ui-prototype/css/components.css#L340-L470)

### Sections and Lists: `.c-sec/__rule/__sub/__sub--count/__count`, `.c-row/--glass/--btn/--dim/--compact/--tight/__ico/__label/__value`, `.c-rail-list/>c-rail[aria-selected]/__text/__name`

`.c-sec` is an uppercase section header at body weight with 0.14em letter-spacing; `.c-sec__rule` takes the remaining space as a 1 px separator; `.c-sec__sub` is a dimmed micro label in normal casing; `.c-sec__sub--count` reverts to 13 px load-bearing weight and no tracking because a count must be readable; `.c-sec__count` is a standalone dimmed count next to a section heading.

`.c-row` is a horizontal flex row with `c-row__ico`, `c-row__label`, and `c-row__value` slots, defaulting to 28 px min-height with `var(--sp-3)` side padding and a bold right-aligned value column. `.c-row--glass` and `.c-glass` provide the transparent surface; `.c-row--btn` forces a 44 px touch target and full width. `.c-row--dim` uses `--text-dim`. `.c-row--compact` and `.c-row--tight` set 26 px min-height, widening to 6 px padding only on `--tight` through `--row-pad`.

Hover on `.c-glass` only changes the border color when the element is actually a `button`, preventing static rows from appearing interactive. `.c-selected` must follow `.c-glass`/`.c-row--glass` in the stylesheet so its border specificity wins for selected rows.

`.c-rail-list` is a 132 px wide grid pinned at `left: var(--edge-menu)` and `top: 68px`. `.c-rail` is each row's touch target with 44 px height and a 10 px side pad. `[aria-selected='true']` or `.is-active` paints a left 3 px sky bar and a right gold chevron; nested `.c-micro` copies turn full text color. `.c-rail__text` groups the label/name columns, and `.c-rail__name` is the bold readable row title.

```mermaid
classDiagram
    class CRow {
        +flex row
        +c_row__ico
        +c_row__label
        +c_row__value
        +c_selected
        +c_glass_or_c_row_glass
        +c_row_btn
        +c_row_dim
        +c_row_compact_or_tight
    }
    class CSec {
        +uppercase_label
        +c_sec_rule
        +c_sec_sub_or_count
    }
    class CRailList {
        +grid 132px wide
        +position absolute
    }
    class CRail {
        +c_ico
        +c_rail__text
        +c_rail__name
        +aria_selected_or_is_active
    }
    CRailList --> CRail : contains multiple
    CRow <.. CRail : shares row grammar
```

**Diagram sources**
- [components.css:470-560](../../../../ui-prototype/css/components.css#L470-L560)
- [components.css:560-640](../../../../ui-prototype/css/components.css#L560-L640)

**Section sources**
- [components.css:470-560](../../../../ui-prototype/css/components.css#L470-L560)
- [components.css:560-640](../../../../ui-prototype/css/components.css#L560-L640)

### Selection States: `.c-selected`, `.c-tile/--selected/--cooling/--locked/[aria-pressed]`

`.c-selected` gives a glass row an indigo-tinted background (`rgba(109, 123, 241, 0.2)`) and indigo border. It must follow `.c-glass`/`.c-row--glass` in the stylesheet so the border wins.

`.c-tile` is a 44 × 44 square grid (`width/height: var(--tap)`) used for skills and item selection. `.c-tile--selected` swaps the line and glow to gold. `.c-tile--cooling` dims the tile and its icon (`opacity: 0.82`, icon at 0.18). `.c-tile--locked` uses the same dimmed fill but keeps readability through `--text-dim`; if a locked tile is also selected, `.c-tile--locked.c-tile--selected` restores the glow. `[aria-pressed='true']` drives the same gold visual as selected plus a right gold chevron `::after`. `.c-tile__sweep` renders a conic-gradient cooldown sweep driven by `--p`, and `.c-tile__cd` positions the cooldown label dead center. `.c-tile.is-ready` plays the glow-in animation when the skill becomes available.

**Section sources**
- [components.css:340-360](../../../../ui-prototype/css/components.css#L340-L360)
- [components.css:520-560](../../../../ui-prototype/css/components.css#L520-L560)

### Cards and Wells: `.c-card/--current/--claimed/--locked/__head/__num/__unit/__hatch/__label`, `.c-well/--lg`, `.c-qty`, `.c-mat--short`

`.c-card` is a vertically stacked reward card with 12 px notch, ink-colored text, and 8 px padding. `.c-card--current` applies the deep teal fill (`--card-teal-deep`), teal lines, teal inner line glow, and light text — the gold numeral gradient is switched to a yellow gradient on this variant to maintain contrast against the dark fill. `.c-card--locked` fades the card and numeral; `.c-card--claimed` uses a dark fill and soft line. Children: `.c-card__head` (flex row of head and number), `.c-card__num` (display numeral with variant gradients), `.c-card__unit` (micro unit text), `.c-card__hatch` (6 px hatch band), `.c-card__label` (micro label).

`.c-well` is a 44 × 44 grid cell with an inner 26 px icon; `.c-well--lg` is 56 × 56 with a 32 px icon. `.c-qty` overlays at `right: -6px` / `bottom: -9px` with a negative-margin badge appearance and reads at body weight. `.c-mat--short` does not add any new structure — it is a host class whose presence causes the nested `c-qty` border to turn red instead of the mid line color.

**Section sources**
- [components.css:520-560](../../../../ui-prototype/css/components.css#L520-L560)
- [components.css:560-640](../../../../ui-prototype/css/components.css#L560-L640)

### Tabs and Rails: `.c-tabs>/c-tab[aria-selected]`, `.c-tabs--dock`

`.c-tabs` is a flex row with 2 px gap. Each `.c-tab` is a minimum 72 px wide, `--tap` tall tab with a nested icon at 16 px, a darkened translucent background, and a subtle inner-border base. `[aria-selected='true']` raises the tab 3 px upward, darkens the background, midlines the border, and paints a hatch-colored top bar via `::after`. `.c-tabs--dock` pins the tab row to the bottom-left of the stage using `left: var(--edge-menu); bottom: 9px` so menu screens can dock tabs along the stage edge.

**Section sources**
- [components.css:640-670](../../../../ui-prototype/css/components.css#L640-L670)

### Panels and Sheets: `.c-side/__head`, `.c-actions`, `.c-sheet/__panel/__head/__title/__body/__actions`

`.c-side` is the right-hand detail panel pinned at `right: var(--edge-menu)` and `top: 68px`, 224 px wide with `--sp-4` padding and `align-content: start`; `.c-side__head` is a flex header row holding an icon, title, and actions. `.c-actions` pins a bottom-right button row at `right: var(--edge-menu)` / `bottom: 9px`, scaling its child buttons' min-width to 112 px. `.c-sheet` is the modal backdrop at z-index 20 with a fade animation; `.c-sheet__panel` is the chamfered content container (340 px wide, 14 px padding, glow-in animation); `.c-sheet__head` / `.c-sheet__title` / `.c-sheet__body` / `.c-sheet__actions` build the modal interior, and `.c-sheet[hidden]` hides it completely.

**Section sources**
- [components.css:670-700](../../../../ui-prototype/css/components.css#L670-L700)
- [components.css:760-790](../../../../ui-prototype/css/components.css#L760-L790)

### Progress, Rings, Emblem, Stars, and Slots: `.c-bar/--danger/--gold/--ticks/__fill`, `.c-ring`, `.c-emblem/--sky/--danger/--plain`, `.c-stars`, `.c-slot/--empty/__lv/__empty`

`.c-bar` is an 8 px high bar with a translucent track. Its width is driven by the CSS custom property `--p` via `calc(var(--p, 0) * 1%)`, animated over `--dur-slow` with `--ease`. The fill uses an indigo-to-sky gradient by default. `.c-bar--danger` overrides the fill to a danger gradient; `.c-bar--gold` uses gold tones. `.c-bar--ticks` overlays repeating vertical stripes via `::after` so each 10% segment is visible.

`.c-ring` is a circular gauge: a 104 px default via `--ring-size`, an absolute `c-ring__svg` container carrying `c-ring__track`, `c-ring__ticks` (dashed at `1 5`), and `c-ring__arc` in sky stroke with an outer glow; inside sits `c-ring__body` holding `c-ring__num` and `c-ring__unit`.

`.c-emblem` is a 56 px radial plate holding a `c-ico` scaled to 58% of the frame. `.c-emblem--sky` is sky-colored; `.c-emblem--danger` is danger-red; `.c-emblem--plain` removes the radial gradient and border for roster/podium use cases. `.c-stars` lays out star icons at 14 px with 1 px gap; `is-off` dims a star, and `Proto.stars()` generates the wrapper with `role="img"` and an `aria-label` of filled-of-total stars.

`.c-slot` is a 72 × 72 equipment slot with an inner 34 px icon and `.c-slot__lv` level label at bottom-right. `.c-slot--empty` clears the notch to 0, makes the border dashed, fills with a translucent panel color, and draws a dashed X cross through two overlapping linear gradients on `::before`. `.c-slot__empty` is the absolute bottom center micro label sitting atop a scrim band so it reads over the crosshair.

**Section sources**
- [components.css:500-520](../../../../ui-prototype/css/components.css#L500-L520)
- [components.css:600-640](../../../../ui-prototype/css/components.css#L600-L640)
- [components.css:820-880](../../../../ui-prototype/css/components.css#L820-L880)

### HUD Action Button: `.c-act`

`.c-act` is the 64 × 64 round HUD action button positioned at the bottom-right of the in-game HUD (A2, C2). It centers a 32 px `c-ico`, wraps it in a radial dark background, applies an inset cyan ring shadow, and glows sky. Hover increases brightness; active scales to 0.95.

**Section sources**
- [components.css:700-730](../../../../ui-prototype/css/components.css#L700-L730)

### Placeholders and Generated Art: `.c-ph/--scene/--plate/__tag/__tag--sm`, `.c-art/--scene/--fill/--contain/--face`, `.c-hatch`, `.c-micro/--lg`, `.c-ico/--sm/--chev/--fill`

`.c-ph` is always tagged: `.c-ph__tag` is a semi-opaque label at the top-left with a dashed border, with `.c-ph__tag--sm` reducing to micro size at tighter offsets. `.c-ph--scene` fills the bounding box with a deep radial scene background and a dashed perimeter stroke; `.c-ph--plate` adds a dashed mid-tone frame and lets an absolutely-positioned child SVG fill the plate.

`.c-art` clips its child `<img>` to match a parent slot's chamfer. The `.c-well > .c-art`, `.c-tile > .c-art`, and `.c-slot > .c-art` selectors propagate a `clip-path: polygon(...)` so the generated artwork respects the chamfered corner. Variants: `.c-art--scene` is absolute full-size backdrop; `.c-art--fill` inherits parent positioning for emblems/wells/tiles/slots; `.c-art--contain` centers an unscaled image against `--bg-stage`; `.c-art--face` crops a portrait by enlarging the image to 166 % and translating it so the head fits. The `<img>` carries `data-art="ai"` to mark it as generated art, allowing the script to distinguish real art from the placeholder.

`.c-hatch` produces the 6 px diagonal hatch band using the `--hatch` repeating-linear-gradient. `.c-micro` is 600 weight micro text at `--fs-micro` with `ls-micro` tracking in `--text-dim`; `.c-micro--lg` steps up to `--fs-micro-lg`. `.c-ico` is the base 24 × 24 icon with 1.5 px stroke, miter join, and butt caps; `.c-ico--sm` is 18 × 18, `.c-ico--chev` is 14 × 14, and `.c-ico--fill` uses a solid-fill glyph instead of the outline stroke.

**Section sources**
- [components.css:60-80](../../../../ui-prototype/css/components.css#L60-L80)
- [components.css:1000-1080](../../../../ui-prototype/css/components.css#L1000-L1080)

### Placement Roles: `c-mapmarks` and `c-compass-frame`

`.c-mapmarks` is the container that applies semantic styling to markers drawn by `Proto.markers`. It does not draw shapes itself; it names the resulting classes:

| Marker class | Fill / Stroke | Meaning |
| --- | --- | --- |
| `.is-block` | Navy fill, muted blue stroke, 1 px | Static map block/hex |
| `.is-road` | No fill, mid-blue stroke, 3 px | Road or path |
| `.is-objective` | Sky-tinted fill, sky stroke, 1.5 px | Player goal or waypoint |
| `.is-hostile` | Red-tinted fill, danger stroke, 1.5 px | Enemy presence |
| `.is-hostile-mark` | Neutral stroke over hostile, 1.5 px | Inner hostile mark |
| `.is-player-ring` | Translucent gold fill, gold stroke, 1 px | Player range ring |
| `.is-player` | Solid gold fill, no stroke | Player position |

`.c-compass` sizes the strip at 260 × 32 and provides typed styles for `.is-card` (13 px card labels), `.is-deg` (9 px degree ticks), `.is-tick` / `.is-tick--long` (tick strokes), and `.is-caret` (the gold pointer). `.c-compass-frame` pins the compass strip at the top of the HUD with `left: 50%; transform: translateX(-50%); top: 8px`, backing it with a horizontal gradient veil so the compass text sits above the scene without a full box.

```mermaid
flowchart LR
    Markers["Proto.markers glyphs"] --> SVG["SVG output with is-* classes"]
    SVG --> Mapmarks["Container .c-mapmarks"]
    Mapmarks --> Blocks[".is-block"]
    Mapmarks --> Roads[".is-road"]
    Mapmarks --> Objectives[".is-objective"]
    Mapmarks --> Hostile[".is-hostile(+mark)"]
    Mapmarks --> PlayerRing[".is-player-ring"]
    Mapmarks --> Player[".is-player"]
```

**Diagram sources**
- [components.css:940-970](../../../../ui-prototype/css/components.css#L940-L970)
- [icons.js:100-121](../../../../ui-prototype/js/icons.js#L100-L121)

**Section sources**
- [components.css:900-970](../../../../ui-prototype/css/components.css#L900-L970)

### Inline SVG Icon Inventory
All icons live in `js/icons.js` on a 24 × 24 grid with 1.5 px stroke, miter joins, and butt caps. Accents come from the parent's `color`: gold for currency/objectives, red for danger, sky for information. Accessible usage goes through `Proto.icon(name, cls)`, which wraps the returned paths in an `<svg>` with `viewBox="0 0 24 24"`, `aria-hidden="true"`, and `focusable="false"`. Unknown keys fall back to a warning and a generic rectangle path.

Grouped logically below:

| Group | Icons | Notes |
| --- | --- | --- |
| Navigation and chrome | `back`, `close`, `chevronUp`, `chevronDown`, `chevronLeft`, `chevronRight` | `back` is the elongated diamond-cut arrow; `close` is an X inside a diamond |
| Search and mode selectors | `plus`, `check`, `lock`, `search` | Used for toggle modes, search input, and guarded states |
| System actions | `mail`, `log`, `expand`, `send` | Mail, log book, expand pane, message send |
| Currency and economy | `credits`, `cells`, `prisms`, `gift`, `link` | Credits hexagon, cells octagon, prism diamond, wrapped gift box, chained link |
| Combat | `shield`, `squad`, `blade`, `bolt` | Shield, squad formation, blade slash, lightning bolt |
| Skills and abilities | `skillLance`, `skillWard`, `skillNova`, `skillSweep`, `target` | Four skill marks, reticle |
| Combat stats | `hp`, `atk`, `crit`, `spd`, `eva`, `power` | Health cross, attack diagonals, crit flash, speed lines, evasion shield, power starburst |
| Character and clan | `bust`, `eye` (none), `plate`, `emblem`, `star`, `orb`, `core` | Knight bust, herald plate, faction emblem, filled star, orbital orb, crystalline core |
| World objects | `pin`, `chest`, `vial`, `cog`, `crystal`, `card` (via other tokens) | Map pin, loot chest, potion vial, gear cog, crystal shard |
| Generic info/stats/medals | `info`, `medal`, `stats`, `chat`, `calendar`, `flame` | Question info, ribbon medal, bar chart stat axes, chat bubble, date grid, energy flame |

`Proto.stars(filled, total)` returns a `span.c-stars` wrapping repeated `star` glyphs with `is-off` for unfilled stars, and emits `aria-label` describing the count. `Proto.markers` returns `player`, `objective`, and `hostile` glyphs pre-tagged with the corresponding `.is-*` classes consumed by `.c-mapmarks`.

**Section sources**
- [icons.js:1-121](../../../../ui-prototype/js/icons.js#L1-L121)

### Sizing Conventions
- Touch targets: every tappable element is at least 44 × 44 px. Buttons use `min-width/min-height: var(--tap)`; chips enforce 22 px height with adequate horizontal padding; rails and tabs force `--tap` height; wells and tiles are exactly 44 × 44; slots are 72 × 72; the HUD action button is 64 × 64; back and close are 44 × 44; the currency pill widens its hit area with a 44 px `::after` ghost.
- Icon sizes: `.c-ico` is 24 × 24; `.c-ico--sm` is 18 × 18; `.c-ico--chev` is 14 × 14. `.c-ico--fill` selects a solid-fill glyph variant instead of the stroke-based outline.
- Decorative-only sizes: `.c-hatch` is 6 px; `.c-micro` is `--fs-micro` (8 px); `.c-micro--lg` is `--fs-micro-lg` (9 px). These are decorative labels only and must never be the sole carrier of meaning.

**Section sources**
- [tokens.css:30-40](../../../../ui-prototype/css/tokens.css#L30-L40)
- [tokens.css:40-60](../../../../ui-prototype/css/tokens.css#L40-L60)
- [components.css:60-80](../../../../ui-prototype/css/components.css#L60-L80)

## Dependency Analysis
Components depend only on tokens. No component sets a raw color, duration, spacing, or size — they all read from `--*` variables. This creates a flat dependency graph with no circularity. The token file declares stage geometry, colors, textures, typography, spacing, motion, and glows; the component file consumes them; the icon registry contributes markup only.

```mermaid
graph LR
    Tokens["css/tokens.css"]
    Components["css/components.css"]
    ShellCSS["css/shell.css"]
    Icons["js/icons.js"]
    CoreJS["js/core.js"]
    Screens["screens/*/*.css"]

    Tokens --> Components
    Tokens --> ShellCSS
    Tokens --> Screens
    Components --> Screens
    Icons --> Components
    CoreJS --> Components
```

**Diagram sources**
- [tokens.css:60-172](../../../../ui-prototype/css/tokens.css#L60-L172)
- [components.css:1-60](../../../../ui-prototype/css/components.css#L1-L60)
- [icons.js:1-25](../../../../ui-prototype/js/icons.js#L1-L25)

Key observable dependencies:

| Component | Depends On |
| --- | --- |
| `.c-panel`, `.c-btn`, `.c-chip`, `.c-card`, `.c-tile`, `.c-well`, `.c-slot`, `.c-sheet__panel` | `--fill/--line/--line-2/--notch/--gap/--line-style` from tokens |
| `.c-btn--primary/--gold/--dark` | `--cta-primary-a/-b`, `--cta-gold-a/-b`, `--glow-indigo`, `--glow-gold`, `--ink` |
| `.c-chip--hot/--limited/--teal/--gold` | `--tag-hot`, `--tag-limited`, `--accent-teal-deep`, `--brand-gold`, `--ink` |
| `.c-bar--danger/--gold/--ticks` | `--danger-deep/--danger`, `--cta-gold-b`, `--brand-gold`, `--line-inner` |
| `.c-mapmarks .is-*` | `--brand-sky`, `--brand-gold`, `--danger`, `--text`, `--line-mid`, `--line-strong` |
| Motion-sensitive classes | `--dur-fast/--dur/--dur-slow`, `--ease`, keyframes `c-fade` and `c-glow-in` |
| `Proto.icon` | Returns markup referencing `c-ico` and optional `c-ico--sm`, `c-ico--chev`, `c-ico--fill` |

**Section sources**
- [components.css:180-270](../../../../ui-prototype/css/components.css#L180-L270)
- [components.css:600-640](../../../../ui-prototype/css/components.css#L600-L640)
- [components.css:940-970](../../../../ui-prototype/css/components.css#L940-L970)

## Performance Considerations
Motion budgets are declared once in tokens: 150 ms for fast transitions, 200 ms for standard transitions, and 250 ms for slow transitions, all using the single `--ease` cubic-bezier curve. Animations are limited to opacity, filter, width, transform, background-color, border-color, and stroke-dasharray; no expensive paint-triggering properties are animated on hot paths.

Every animation respects `prefers-reduced-motion`: the media query in `tokens.css` collapses durations to 1 ms and zeroes delays for the whole page root, while `components.css` also enforces animation duration, delay, iteration count, transition duration, delay, and scroll behavior through `!important` overrides in `@media (prefers-reduced-motion: reduce)`. The code comments explicitly prohibit delayed animations that could hide content, and no animation here uses bounce easing or long delays.

Reduced motion is also exposed programmatically through `Proto.reducedMotion()` in `core.js`, built on a cached `matchMedia('(prefers-reduced-motion: reduce)')` query. JavaScript should check `Proto.reducedMotion()` before starting non-essential effects.

**Section sources**
- [tokens.css:130-172](../../../../ui-prototype/css/tokens.css#L130-L172)
- [components.css:1080-1089](../../../../ui-prototype/css/components.css#L1080-L1089)
- [core.js:80-93](../../../../ui-prototype/js/core.js#L80-L93)

## Troubleshooting Guide

**Problem: A button has no visible fill.**
Cause: components inherit `--fill` from the shared declaration block. If a component class omits a more specific `--fill` assignment, the default may be the panel-solid token. Check whether a sibling modifier like `.c-btn--primary` is missing. Also verify the surrounding background — glass surfaces require white text against `--panel-glass`.

**Problem: A placeholder tag is not showing.**
Cause: `.c-ph__tag` uses `z-index: 2` and `pointer-events: none`. If another ancestor has a higher stacking context that covers it, the tag disappears. The `.c-ph` container must exist; `.c-ph--scene` adds its own dashed border and fills the box even without a tag.

**Problem: `c-mapmarks` shapes are invisible.**
Cause: `.c-mapmarks` only names styles; the shapes come from `Proto.markers` and must include the matching `is-*` class on the rendered SVG elements. Also confirm the container element has the `c-mapmarks` class so those style blocks take effect.

**Problem: Text falls below 13 px legibility.**
Cause: the token file declares `--fs-micro` as 8 px and `--fs-micro-lg` as 9 px for decorative labeling only. Any text a player must read must be `>= --fs-body` (13 px). Wrap micro copy in `.c-micro` and do not let it be the only meaning-carrying label. Note that `.c-sec__sub--count` and `.c-sec__count` deliberately override to 13 px because counts are load-bearing text.

**Problem: An action feels janky or bounces.**
Cause: there is no bounce easing anywhere in the stylesheet. If motion looks wrong, inspect whether custom inline `transition-timing-function` or `animation-delay` is being added by a screen, since the `prefers-reduced-motion` media queries override durations but not additional timing functions.

**Problem: A modal does not appear over everything.**
Cause: `.c.sheet` sets `z-index: 20` as its highest practical layer in this prototype. If a screen sets `z-index` on ancestors, order can shift; avoid raising parent stacking contexts beyond the sheet layer.

**Problem: A rail or tab does not select.**
Cause: selection for rails is driven by `[aria-selected='true']` or the legacy `.is-active` class, and for tabs by `[aria-selected='true']`. Adding only a hover state or a custom class will not trigger the correct styles.

**Problem: Screen assets fail to load.**
Cause: the shell warns via console when a screen CSS or JS cannot load, then resolves anyway so the screen still renders unstyled. Inspect the console for the warning URL and confirm the group index lists the correct `file` name.

**Section sources**
- [shell.css:1-60](../../../../ui-prototype/css/shell.css#L1-L60)
- [tokens.css:130-172](../../../../ui-prototype/css/tokens.css#L130-L172)
- [components.css:1000-1089](../../../../ui-prototype/css/components.css#L1000-L1089)

## Conclusion
The Lantern Order prototype component layer is deliberately small and dependency-free: one token file defines every value, one stylesheet declares every public `c-*` class, one JS module publishes the icon, star, and marker glyph registries, and screens compose these pieces. The most important rules to keep when extending the layer are: derive nothing outside `tokens.css`; size every tap target to at least 44 × 44 px; keep legible text at or above 13 px; reserve gold for premium/currency emphasis and use teal for current/active states, indigo for selected rows, and red only for danger; anchor all edge chrome with `--edge` or `--edge-menu`; and honor `prefers-reduced-motion` both through the token media query and `Proto.reducedMotion()`. Generated art is tracked separately through `assets/art/MANIFEST.md`, and the `data-art="ai"` attribute on the `<img>` inside `.c-art` lets scripts tell final art apart from the always-tagged `.c-ph` placeholder without losing the tag when art is still absent. Feedback should show on the element itself first — toasts via `Proto.toast()` are the exception — and all screen copy must use English invented names taken from the reference boards.