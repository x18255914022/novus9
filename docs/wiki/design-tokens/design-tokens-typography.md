---
title: "Typography Scale & Font Tokens"
source: qoder-repowiki
slug: "design-tokens-typography"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "design-tokens"
---
# Typography Scale & Font Tokens

<cite>
**Referenced Files in This Document**
- [styles.css](../../../apps/client/src/styles.css)
- [fonts.css](../../../apps/client/src/styles/fonts.css)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [baseScene.ts](../../../apps/client/src/ui/baseScene.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
</cite>

## Table of Contents

1. Introduction
2. Project Structure
3. Core Typography Tokens
4. Architecture Overview
5. Detailed Component Analysis
6. Canvas Text Exception
7. Choosing a Size Token for New HUD Text
8. Troubleshooting Guide
9. Conclusion

## Introduction

The Novus-9 client implements its type scale as plain CSS custom properties declared under `:root` in `apps/client/src/styles.css`. Those properties are intentionally minimal: two font families, seven font sizes, two line-heights, and two letter-spacing values. They model the “Sci-Fi Terminal” visual language — a dark obsidian background with steel surfaces, tactical cyan accents, and cyber-gold values where data is more important than decoration.

The scale is deliberately small and flat by design. There is no large typographic hierarchy such as `h1–h6` sizing. Instead, semantic composition rules such as `.c-panel`, `.c-btn`, `.chip`, `.quota-title`, `.panel h2`, and `.c-title--hero` combine the tokens so each screen region has one intended weight, size, and spacing. DOM-based text reads those tokens through inheritance or explicit declarations; Canvas-rendered game labels do not, which keeps the DOM HUD visually separable from the game world below it.

This document catalogs every typography token, explains where each applies in the HUD, documents the rule that canvas rendering must not consume the CSS variables directly, and provides decision guidance for adding new HUD text without creating an undocumented ad-hoc pixel size.

**Section sources**
- [styles.css:1-10](../../../apps/client/src/styles.css#L1-L10)
- [styles.css:81-93](../../../apps/client/src/styles.css#L81-L93)
- [styles.css:118-133](../../../apps/client/src/styles.css#L118-L133)
- [design-tokens-and-styling.md](index.md)

## Project Structure

Typography tokens live in exactly one stylesheet. Their declaration order groups font families first, then the full size chain, then line height and tracking, then spacing and motion tokens used by surrounding layout. The base `html/body` rule near the top of the file establishes UI default inheritance for everything layered on top of the Phaser canvas.

```mermaid
graph TB
    Root[":root<br/>CSS custom properties"] --> FontUi["--font-ui"]
    Root --> FontDisplay["--font-display"]
    Root --> Sizes["--fs-micro … --fs-hero"]
    Root --> LineHeights["--lh-tight<br/>--lh-body"]
    Root --> Tracking["--ls-micro<br/>--ls-caps"]
    FontUi --> HtmlBody["html / body<br/>default overlay stack"]
    FontUi --> Chip[".chip"]
    FontDisplay --> Title["quota-title"]
    FontDisplay --> Btn[".c-btn"]
    FontDisplay --> Value[".hud__value"]
    FontUi --> Nav[".nav button"]
    FontDisplay --> Hero[".c-title--hero"]
    Sizes --> Panel[".c-panel"]
    Sizes --> Caption[".hud__caption"]
```

**Diagram sources**
- [styles.css:81-93](../../../apps/client/src/styles.css#L81-L93)
- [styles.css:125-127](../../../apps/client/src/styles.css#L125-L127)
- [styles.css:220-262](../../../apps/client/src/styles.css#L220-L262)
- [styles.css:314-350](../../../apps/client/src/styles.css#L314-L350)
- [styles.css:396-430](../../../apps/client/src/styles.css#L396-L430)
- [styles.css:571-600](../../../apps/client/src/styles.css#L571-600)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:750-785](../../../apps/client/src/styles.css#L750-785)

The font faces themselves are registered in a separate file via `@font-face`. Inter supplies the general interface surface, while Tektur supplies the display family chosen for titles, buttons, value surfaces, and the canvas label constant. Both include the Latin and Cyrillic subsets needed by the Russian-language product.

**Section sources**
- [fonts.css:1-14](../../../apps/client/src/styles/fonts.css#L1-L14)
- [styles.css:81-93](../../../apps/client/src/styles.css#L81-L93)

## Core Typography Tokens

### Font Families

| CSS custom property | Declared value family | Intended purpose |
|---|---|---|
| `--font-ui` | `'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif` | Primary reading stack: chip labels, quota rows, descriptions, navigation labels, select controls, settings, dim explanations |
| `--font-display` | `'Tektur', 'Inter', system-ui, 'Segoe UI', sans-serif` | Emphasis stack: panel titles, buttons, HUD value numbers, level badges, section headers, hero headings, tabular-value contexts |

`--font-ui` prefers a highly legible rounded sans stack. It is the correct default when the content is ordinary operational text rather than a labeled interface element.

`--font-display` prefers Tektur. Because Tektur is a display typeface, it should generally accompany larger sizes, short text, uppercase styling, or numeric emphasis. Several selectors apply it even at 11px or 12px, but only because the tokens are deliberately decorative: `.lvl`, `.chip b`, `.quota-row > b`, `.button`, and several panel header blocks use it alongside caps, tighter spacing, and stronger contrast.

Font fallback behavior means both families degrade consistently when Tektur cannot be loaded, since Inter and the system stacks appear after it.

**Section sources**
- [styles.css:81-82](../../../apps/client/src/styles.css#L81-L82)
- [fonts.css:1-14](../../../apps/client/src/styles/fonts.css#L1-L14)

### Font Sizes

| CSS custom property | Nominal size | Typical HUD consumer |
|---|---:|---|
| `--fs-micro` | 9px | Auxiliary micro labels reserved for extremely constrained detail |
| `--fs-micro-lg` | 10px | Captions slightly larger than metadata but still subordinate to body |
| `--fs-body` | 13px | Base HTML/default text; quota rows; dim explanation text; select control; setting row; card defaults; most body captions |
| `--fs-body-lg` | 15px | Base-sheet head label; selected faction name bold headline; settings-level heading |
| `--fs-value` | 16px | Strong numeric or value emphasis such as `.hud__value`; onboarding choice button; section header |
| `--fs-title` | 18px | Semantic title scale entry currently kept unused by component rules |
| `--fs-hero` | 40px | Large campaign or onboarding headline surface |

The scale contains a deliberate jump between `--fs-body` (13px) and `--fs-value` (16px). That gap is what distinguishes supporting information from a primary number read during repeated resource checking. The larger jumps toward `--fs-title` and `--fs-hero` are reserved for isolated attention surfaces rather than repeated table-like text.

Although the objective names the micro and micro-large tokens, current production style rules primarily anchor on `--fs-body`, `--fs-body-lg`, `--fs-value`, and `--fs-hero`. Adding `--fs-micro` and `--fs-micro-lg` into a new selector keeps them within the single source of truth instead of introducing another fixed pixel size.

**Section sources**
- [styles.css:83-89](../../../apps/client/src/styles.css#L83-L89)
- [styles.css:361-371](../../../apps/client/src/styles.css#L361-L371)
- [styles.css:411-418](../../../apps/client/src/styles.css#L411-L418)
- [styles.css:571-586](../../../apps/client/src/styles.css#L571-L586)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:941-952](../../../apps/client/src/styles.css#L941-952)

### Line Heights

| CSS custom property | Value | Effect |
|---|---:|---|
| `--lh-tight` | 1.15 | Used where labels sit beside icons or values and where extra vertical space would break compact rows |
| `--lh-body` | 1.45 | Page baseline inherited by `html/body`, giving comfortable paragraph and list readability |

Because the overlay sets `line-height` explicitly on `html/body`, child elements inherit a normal reading rhythm unless they declare their own compact value. Buttons, chips, tabs, and badges intentionally switch to smaller line-heights because they contain one line of short interface text.

**Section sources**
- [styles.css:90-91](../../../apps/client/src/styles.css#L90-L91)
- [styles.css:127](../../../apps/client/src/styles.css#L127)
- [styles.css:221-224](../../../apps/client/src/styles.css#L221-224)
- [styles.css:341-344](../../../apps/client/src/styles.css#L341-344)
- [styles.css:671-674](../../../apps/client/src/styles.css#L671-674)

### Letter Spacing

| CSS custom property | Value | Typical usage |
|---|---:|---|
| `--ls-micro` | 0.14em | Wide-tracking micro label reserved for very small metadata |
| `--ls-caps` | 0.07em | Compact tracking for uppercase action and status labels |

`--ls-caps` is paired with `text-transform: uppercase` on buttons, panel headers, value surfaces, and section labels. Its narrower tracking compensates for the increased optical width created by capitalizing words, keeping rows readable at phone widths.

`--ls-micro` represents a looser tracking treatment suited only to genuinely tiny text where extra breathing room prevents crowding. Since there is currently no dominant production consumer of the variable, it functions as part of the complete published scale rather than a frequently applied value.

**Section sources**
- [styles.css:92-93](../../../apps/client/src/styles.css#L92-L93)
- [styles.css:224](../../../apps/client/src/styles.css#L224)
- [styles.css:343](../../../apps/client/src/styles.css#L343)
- [styles.css:405](../../../apps/client/src/styles.css#L405)
- [styles.css:673](../../../apps/client/src/styles.css#L673)
- [styles.css:845](../../../apps/client/src/styles.css#L845)

## Architecture Overview

The typography layer flows from a single root into three reuse areas: base defaults, reusable components, and HUD-specific overrides. Each area has one responsibility.

```mermaid
flowchart TD
    Root[":root token block"] --> Defaults["html / body<br/>UI default"]
    Root --> Components["c-btn, c-chip, c-tabs, c-panel"]
    Root --> Headings["panel h2, panel h3, c-title--hero"]
    Root --> HudSpecific[".chip, .quota-title,<br/>.quota-row, .hud__value"]
    Defaults --> Overlay["Overlay inherits across all HUD screens"]
    Components --> Buttons["HUD actions and nav items"]
    Headings --> Screens["Screen section headings"]
    HudSpecific --> Quota["Mined ore rows and numeric values"]
```

**Diagram sources**
- [styles.css:118-133](../../../apps/client/src/styles.css#L118-133)
- [styles.css:220-262](../../../apps/client/src/styles.css#L220-262)
- [styles.css:280-322](../../../apps/client/src/styles.css#L280-322)
- [styles.css:340-350](../../../apps/client/src/styles.css#L340-350)
- [styles.css:358-418](../../../apps/client/src/styles.css#L358-418)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:838-849](../../../apps/client/src/styles.css#L838-849)

At the bottom of the file, panel headers and sheet headings continue this same pattern: a display font, uppercase treatment, visible spacing, and either `--fs-value` or a closely related explicit body size.

**Section sources**
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:838-849](../../../apps/client/src/styles.css#L838-849)
- [styles.css:941-952](../../../apps/client/src/styles.css#L941-952)

## Detailed Component Analysis

### Body Text, Captions, and Description Labels

Body and caption layers rely on inheritance from `html/body` wherever possible. When a specific visual distinction is required, the selector declares `font-size` relative to `--fs-body`, `--fs-body-lg`, or a literal small size used only for tightly scoped metadata.

| Element or class | Size, line height, font | Meaning in the HUD |
|---|---|---|
| `html/body` | `--fs-body`, `var(--lh-body)` | Default overlay text and inherited stack |
| `.hud-quota` | Explicit padding; inherits UI defaults | Quota container background and internal spacing |
| `.quota-row` | `--fs-body` | Mined ore row; supports icon, label, progress bar, and number |
| `.dim` | `--fs-body`, `--why` color | Disabled reason text beneath actions |
| `.why` | Literal `12px` with `--why` color | Shorter-than-body explanation when an action is blocked |
| `.onboarding p` | `--fs-body` | Centered onboarding description |
| `.onboarding p.dim` | Literal `12px` with secondary ink | Sub-explanatory onboarding note |
| `.card select` | `--fs-body`, `--font-ui` | Screen form controls |
| `.setting` | Literal `14px` with medium weight | Control label rows |

Caption-level text therefore usually follows the `13px` body token. Only explanatory hints, disabled reasons, and very localized onboarding notes use a smaller literal. In those cases, keep the literal close to the established scale and prefer overriding only color rather than inventing a new size.

**Section sources**
- [styles.css:125-127](../../../apps/client/src/styles.css#L125-127)
- [styles.css:396-418](../../../apps/client/src/styles.css#L396-418)
- [styles.css:480-502](../../../apps/client/src/styles.css#L480-502)
- [styles.css:571-586](../../../apps/client/src/styles.css#L571-586)
- [styles.css:750-760](../../../apps/client/src/styles.css#L750-760)
- [styles.css:941-948](../../../apps/client/src/styles.css#L941-948)

### Value Panels and Numeric Emphasis

Numeric panels are the area most sensitive to monospacing and contrast. `.quota-row > b` and other value cells use `font-family: var(--font-display)`, medium-to-bold weight, right alignment, tabular numeric digits, and tight `white-space: nowrap`. Numbers change frequently as mining, tapping, and daily yield accumulate, so consistent width prevents row wrapping.

`--fs-value` is used where the number itself is the primary piece of data being offered or confirmed. Examples include value-sensitive onboarding buttons and sections where emphasis exceeds ordinary body text but does not yet become a page header.

```mermaid
flowchart TD
    Start["Add HUD number"] --> Purpose{"Is it<br/>a repeated scanning value?"}
    Purpose -->|"Yes"| Body["Use --fs-body + display font + tabular nums"]
    Body --> NoWrap["Keep white-space nowrap"]
    NoWrap --> Row["Place in a structured quota-like grid"]
    Purpose -->|"No — brief confirmation" | Value["Use --fs-value with display font"]
    Value --> Contrast["Ensure strong ink against panel background"]
    Row --> Align["Right-align numeric column"]
    Align --> End(["Render through .quota-row"])
    Contrast --> End
```

**Diagram sources**
- [styles.css:411-428](../../../apps/client/src/styles.css#L411-428)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:941-952](../../../apps/client/src/styles.css#L941-952)

**Section sources**
- [styles.css:411-428](../../../apps/client/src/styles.css#L411-428)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)

### Titles and Section Headers

Three distinct title treatments exist in the stylesheet.

| Surface | Class or selector | Size and emphasis |
|---|---|---|
| Hero headline | `.c-title--hero` | `--fs-hero`, heavier weight, gradient fill, drop shadow, uppercase |
| Screen header | `.panel h2` | `--fs-value`, display font, tight body-capable line height, strong tracking |
| Secondary section label | `.panel h3` | Literal `12px`, display font, tighter height, subdued ink and underline treatment |

`.c-title--hero` is clearly an attention-catching surface: large size, display font, gradient clipping, and filter glow. It belongs to introduction, campaign framing, or onboarding screens rather than repeating HUD regions.

`.panel h2` is the appropriate header when a screen opens and the user needs an immediately recognizable region title. It uses `--fs-value` and a compressed line height so the title sits cleanly above dense content.

`.panel h3` is subordinate to `h2`. Its trailing gradient hairline separates grouped content inside a sheet or panel.

**Section sources**
- [styles.css:340-350](../../../apps/client/src/styles.css#L340-350)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:700-718](../../../apps/client/src/styles.css#L700-718)
- [styles.css:838-849](../../../apps/client/src/styles.css#L838-849)

### Reusable Rule Composition: `.c-panel`, `.c-btn`, `.c-chip`, and `.hud__value`

The design favors composition over unique per-rule typography. A component receives a visual identity through its modifier classes, while typography comes from tokens.

- `.c-panel` provides surface, padding, border, radius, and inner bevel. Typography inside it is usually set by child components such as `.hud-quota`, `.quota-title`, `.quota-row`, `.warn`, or `.hint`.
- `.c-btn` composes `--fs-body`, `--font-display`, `--ls-caps`, uppercase transformation, and `white-space: nowrap`. The long-label override `.c-btn--text` switches back to `--font-ui`, removes caps, and allows wrapping.
- `.c-chip` defines the compact metadata cell at `12px`, `--font-ui`, and `--dim`. Child `<b>` elements inside chip patterns typically reinforce the value with `--font-display` and `--text` ink.
- `.hud__value` is expressed structurally through value emphasis rules: a display font, larger weight, right alignment, tabular numerals, and `--fs-value` or explicit value-sized text where that emphasis matters most.
- Navigation items under `.nav button` use `11px`, `--font-ui`, and subtle tracking. This anchors the dock as lower importance than HUD chips.

```mermaid
classDiagram
    class TypographyRoot {
        +font_ui
        +font_display
        +fs_micro
        +fs_body
        +fs_value
        +fs_hero
        +lh_tight
        +lh_body
        +ls_caps
    }
    class CButton {
        +fs_body
        +font_display
        +ls_caps
    }
    class CChip {
        +fs_12px
        +font_ui
        +dim_color
    }
    class Panel {
        +background
        +padding
        +radius
    }
    class HudValue {
        +display_font
        +tabular_nums
        +right_align
    }
    class NavItem {
        +font_ui
        +light_tracking
        +low_emphasis
    }
    TypographyRoot --> CButton : "provides"
    TypographyRoot --> CChip : "provides"
    TypographyRoot --> Panel : "used by children"
    TypographyRoot --> HudValue : "composed through"
    TypographyRoot --> NavItem : "anchors"
    CPanel : "surrounds"
    HudValue : "belongs to"
    CChip : "sits inside"
```

**Diagram sources**
- [styles.css:81-93](../../../apps/client/src/styles.css#L81-93)
- [styles.css:220-262](../../../apps/client/src/styles.css#L220-262)
- [styles.css:280-322](../../../apps/client/src/styles.css#L280-322)
- [styles.css:358-371](../../../apps/client/src/styles.css#L358-371)
- [styles.css:571-600](../../../apps/client/src/styles.css#L571-600)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [styles.css:838-849](../../../apps/client/src/styles.css#L838-849)

**Section sources**
- [styles.css:220-262](../../../apps/client/src/styles.css#L220-262)
- [styles.css:280-322](../../../apps/client/src/styles.css#L280-322)
- [styles.css:358-371](../../../apps/client/src/styles.css#L358-371)
- [styles.css:411-428](../../../apps/client/src/styles.css#L411-428)
- [styles.css:571-600](../../../apps/client/src/styles.css#L571-600)
- [styles.css:838-849](../../../apps/client/src/styles.css#L838-849)

### HUD Generation Chain

The HUD template builds chips, quotas, progress bars, warnings, and action rows dynamically. It does not write inline font sizes for the whole screen; CSS provides the visual treatment, and the TypeScript module provides markup structure and state-driven class selection.

```mermaid
sequenceDiagram
    participant Store as "Player store"
    participant Huds as "renderHud()"
    participant Template as "DOM template"
    participant Styles as "styles.css"
    participant Screen as "Open screen"
    Store->>Huds: provide player and simulation state
    Huds->>Huds: compute levels, quota, radar state, energy
    Huds->>Template: build .hud-top, .hud-quota, rows, buttons
    Template->>Styles: .c-chip, .quota-title, .bar, .drill-ready
    Styles-->>Template: font, size, tracking, color rules
    Huds->>Store: attach action listeners
    Huds->>Screen: publish free-area measurement for scene layout
```

**Diagram sources**
- [hud.ts:26-120](../../../apps/client/src/ui/hud.ts#L26-L120)
- [styles.css:280-322](../../../apps/client/src/styles.css#L280-322)
- [styles.css:358-430](../../../apps/client/src/styles.css#L358-430)

**Section sources**
- [hud.ts:26-120](../../../apps/client/src/ui/hud.ts#L26-L120)

### Navigation Items

Navigation tokens deliberately stay smaller and lighter than HUD chips. The `nav` button uses `11px`, `--font-ui`, `letter-spacing: 0.02em`, and low-emphasis `--dim` ink. On activation, it switches to the active accent color with glow and a thin top indicator.

This is a good example of using the scale to express position in the visual hierarchy: the dock communicates navigation, not data. Adding a new nav item should reuse the existing `.nav button` block rather than create a local font definition.

**Section sources**
- [styles.css:571-600](../../../apps/client/src/styles.css#L571-600)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)

## Canvas Text Exception

Canvas-rendered labels are **not** styled by the `:root` typography tokens. Canvas drawing APIs accept native point sizes, font families, and stroke configuration, but they do not inherit CSS custom properties from the containing `Document`.

Two canonical consumers illustrate the separation:

| Consumer | Responsibility | Visual hierarchy approach |
|---|---|---|
| `baseScene.ts` | Isometric base scene graphics | Derives colors from `TERMINAL_HEX` and `UI_COLORS`; avoids CSS variables entirely, including for alpha values computed through `rgba()` |
| `MineScene.ts` | Asteroid, vein rings, tapped counter, mega-vein label | Uses a `TEXT_STROKE` based on canvas palette ink and declares `DISPLAY_FONT` as a native string, keeping canvas glyphs away from the DOM text stack |

The practical implication is that canvas text forms its own tier. It may share the Tektur/Inter family family name so the styles feel coherent, but it does not receive `--fs-hero`, `--fs-value`, `--lh-tight`, or any tracked pixel-size token. If a designer wants canvas label sizes to move together, that movement must be coordinated explicitly in the canvas constants, not through CSS.

```mermaid
stateDiagram-v2
    [*] --> DomLayer
    DomLayer --> CanvasLayer : "Phaser creates #stage canvas"
    DomLayer : "Reads :root variables"
    CanvasLayer : "Uses native point size + shared family name"
    CanvasLayer --> DomLayer : "Free-area layout synchronizes positions"
    DomLayer --> CanvasLayer : "Click events flow into scenes"
```

**Diagram sources**
- [baseScene.ts:1-50](../../../apps/client/src/ui/baseScene.ts#L1-L50)
- [baseScene.ts:60-112](../../../apps/client/src/ui/baseScene.ts#L60-L112)
- [MineScene.ts:20-52](../../../apps/client/src/scenes/MineScene.ts#L20-L52)
- [MineScene.ts:130-170](../../../apps/client/src/scenes/MineScene.ts#L130-L170)

**Section sources**
- [baseScene.ts:60-112](../../../apps/client/src/ui/baseScene.ts#L60-L112)
- [MineScene.ts:20-52](../../../apps/client/src/scenes/MineScene.ts#L20-L52)

## Choosing a Size Token for New HUD Text

Follow this decision path whenever adding a new text node to the HUD.

```mermaid
flowchart TD
    Start["New HUD text"] --> Role{"Role"}
    Role -->|"Supporting description" | Body["Use html/body inheritance<br/>or --fs-body"]
    Role -->|"Action button or short status" | Button["Use --fs-body with --font-display<br/>and --ls-caps"]
    Role -->|"Repeated numeric value" | Value["Use --fs-value + display font + tabular nums"]
    Role -->|"Region or screen header" | Header["Use --fs-value panel h2 or c-title--hero"]
    Role -->|"Micro detail below everything" | Micro["Use --fs-micro or --fs-micro-lg<br/>with appropriate tracking"]
    Button --> Existing["Prefer .c-btn, .c-chip, or .button"]
    Value --> Existing
    Header --> Existing
    Body --> Existing
    Micro --> Existing
    Existing --> Check{"Already covered<br/>by a component?"}
    Check -->|"Yes"| OverrideSize["Override only size if needed"]
    Check -->|"No"| AddRule["Add a narrow rule tied to the token set"]
    OverrideSize --> Done["Keep fonts, tracking, and casing consistent"]
    AddRule --> Done
```

Use this preference ordering:

1. Prefer inheritance from `html/body` when the text is ordinary prose, explanation, or description.
2. Use `--fs-body` (13px) with `--font-ui` when the text is operational interface copy.
3. Switch to `--fs-value` (16px) when the value is the central focus of a card, button, or confirmation prompt.
4. Use `--fs-title` (18px) when a title is needed but does not belong to the existing panel-header convention.
5. Reserve `--fs-hero` (40px) for full-screen campaign, onboarding, or attention surfaces.
6. Use `--fs-micro` (9px) only for detail too small to earn body presence.
7. Apply `--ls-caps` only when text is also capitalized.
8. Keep Canvas text out of the token system until the shared `DISPLAY_FONT` constant is updated by design.

If adding a new rule, prefer attaching to an existing structural class or defining a narrowly scoped component that composes these variables. Avoid dropping raw pixel values next to unrelated components, because the automated design-system tests scan CSS classes and compare color tokens; leaving ad-hoc typography behind increases maintenance risk even though font-size linting is not enforced by the current test suite.

**Section sources**
- [styles.css:83-93](../../../apps/client/src/styles.css#L83-93)
- [styles.css:125-127](../../../apps/client/src/styles.css#L125-127)
- [design-system.test.ts:60-93](../../../apps/client/test/design-system.test.ts#L60-L93)
- [design-system.test.ts:134-151](../../../apps/client/test/design-system.test.ts#L134-L151)

## Troubleshooting Guide

### A new selector does not pick up the correct size

First determine whether the selector inherits from `html/body` or overrides `font-size`. The base rule sets `--fs-body`; many HUD components intentionally override that with `12px` or another small value. Confirm the desired token against the table above before changing the base rule.

### Uppercase text wraps unexpectedly

Uppercase tracking can widen short phrases. The `.c-btn--text` override exists specifically because long natural-language labels should not use the capsule button style. Prefer that override or a non-uppercased component instead of widening `.c-btn` globally.

### Numeric columns shift while counters update

Values must use `font-variant-numeric: tabular-nums`, `white-space: nowrap`, and a stable font family. The `.quota-row > b` rule already provides tabular digits and display-font emphasis; copying that block preserves numeric alignment.

### A panel header looks taller or shorter than expected

Headlines under `.panel h2` and `.c-title--hero` use tighter line heights than `--lh-body`. If a header feels loose, check whether a descendant changed `line-height` away from the compact value used by its component.

### Canvas text becomes unreadable on the asteroid

Canvas text uses native stroke color and font size, not `--text` or `--fs-*`. Ensure the label stroke uses the canvas-inferred dark ink and that the point size remains distinct from DOM values so the player can tell HUD labels apart from scene labels.

### Adding a font size triggers a visual consistency problem

Because `:root` is the declared source for both color and typography tokens, introduce new size or spacing values under the same comments block rather than creating a second origin. Consistency checks validate color token equality between `shared/src/palette.ts` and CSS; keeping typography centralized preserves the same maintainability philosophy.

**Section sources**
- [styles.css:125-133](../../../apps/client/src/styles.css#L125-133)
- [styles.css:220-262](../../../apps/client/src/styles.css#L220-262)
- [styles.css:411-428](../../../apps/client/src/styles.css#L411-428)
- [styles.css:670-695](../../../apps/client/src/styles.css#L670-695)
- [MineScene.ts:20-52](../../../apps/client/src/scenes/MineScene.ts#L20-52)
- [design-system.test.ts:60-93](../../../apps/client/test/design-system.test.ts#L60-93)

## Conclusion

The Novus-9 typography scale is intentionally small and token-consistent. Two font families divide work between general UI and emphatic display, while the seven size tokens cover support captions, base body, value emphasis, title entries, and hero surfaces. Line height and tracking remain limited to tight and body states plus micro and caps variants because nearly every HUD region targets a single-line status row.

The strongest architectural rule is compositional re-use: `.c-panel`, `.c-btn`, `.c-chip`, `.quota-title`, `.quota-row`, panel headers, and navigation items compose the tokens rather than define independent text systems. The equally important exception is Canvas text, which must be sized natively and styled through its own constant family and stroke values. Keeping DOM and Canvas hierarchies visually distinct ensures players can always distinguish HUD information from the simulated mine surface beneath it.

When adding new HUD text, choose the smallest token that fulfills the semantic role, reuse an existing component class, and never bypass the `:root` declaration without documenting why. This preserves a predictable scale, readable phone layouts, and straightforward future refinement of the Sci-Fi Terminal type system.