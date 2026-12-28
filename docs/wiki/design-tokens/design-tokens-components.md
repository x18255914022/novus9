---
title: "Component Primitives & HUD Style Layer"
source: qoder-repowiki
slug: "design-tokens-components"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "design-tokens"
---
# Component Primitives & HUD Style Layer

<cite>
**Referenced Files in This Document**
- [styles.css](../../../apps/client/src/styles.css)
- [design-system.test.ts](../../../apps/client/test/design-system.test.ts)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [baseScene.ts](../../../apps/client/src/ui/baseScene.ts)
- [tabs.ts](../../../apps/client/src/ui/tabs.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [layout.ts](../../../apps/client/src/ui/layout.ts)
- [format.ts](../../../apps/client/src/ui/format.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [The Class-Naming Contract](#the-class-naming-contract)
7. [The Design-System Test Guard](#the-design-system-test-guard)
8. [HUD Rendering and Z-Index Strategy](#hud-rendering-and-z-index-strategy)
9. [Adding a New Primitive: Step-by-Step Walkthrough](#adding-a-new-primitive-step-by-step-walkthrough)
10. [Conclusion](#conclusion)

## Introduction

This document describes the DOM-overlay component primitive layer that sits on top of the design tokens. The game renders its 2D world inside a Phaser canvas, and every piece of UI — chips, tabs, panels, buttons, progress bars, and overlays — is drawn with plain HTML/CSS into a sibling `#ui` container whose `z-index` is set above the canvas.

The layer has three responsibilities:

1. **Design-token surface:** all colors, sizes, radii, motion values, and glows are declared as CSS custom properties under `:root`, mirroring the `@novus/shared` palette (`UI_COLORS`, `ORE_HEX`, `LEVEL_HEX`, `TERMINAL_HEX`). The stylesheet header explicitly states that these values equal the shared palette so the equality can be verified by the test file.
2. **Primitive class library:** reusable visual building blocks prefixed with `c-` (for example `.c-panel`, `.c-chip`, `.c-btn`, `.c-tabs`, `.c-tab`, `.c-title--hero`) plus structural classes used by the client's `ui/*` modules.
3. **Validation contract:** `design-system.test.ts` walks every rendered class and every CSS rule, enforcing that markup and styles stay in perfect sync in both directions.

The vocabulary is deliberately small and compositional. A surface gets a fill/line/glow through CSS variables; a variant overrides those variables with a modifier block (e.g. `.c-panel--hud`). Dynamic families such as `.lvl-${level}` produce concrete selectors like `.lvl-1` … `.lvl-5`.

## Project Structure

The relevant pieces live under `apps/client`:

```mermaid
graph TB
    subgraph "apps/client/src"
        css["styles.css<br/>tokens + primitives"]
        ui_hud["ui/hud.ts<br/>renderHud"]
        ui_screens["ui/screens.ts<br/>html() + screen rendering"]
        ui_base["ui/baseScene.ts<br/>isometric base scene"]
        ui_tabs["ui/tabs.ts<br/>TABS definitions"]
        ui_nav["ui/nav.ts<br/>mountScreens"]
        ui_layout["ui/layout.ts<br/>publishFreeArea"]
        ui_format["ui/format.ts<br/>levelBadge()"]
    end
    subgraph "apps/client/test"
        test_design["test/design-system.test.ts<br/>classTokens()"]
    end
    subgraph "shared"
        palette["@novus/shared<br/>UI_COLORS, ORE_HEX, LEVEL_HEX"]
    end

    css --> ui_hud
    css --> ui_screens
    ui_hud --> ui_layout
    ui_screens --> ui_base
    ui_screens --> ui_tabs
    ui_nav --> ui_screens
    test_design --> css
    test_design --> ui_screens
    css -.-> palette
```

**Diagram sources**
- [styles.css:1-40](../../../apps/client/src/styles.css#L1-L40)
- [hud.ts:1-20](../../../apps/client/src/ui/hud.ts#L1-L20)
- [screens.ts:1-60](../../../apps/client/src/ui/screens.ts#L1-L60)
- [baseScene.ts:1-40](../../../apps/client/src/ui/baseScene.ts#L1-L40)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [nav.ts:1-30](../../../apps/client/src/ui/nav.ts#L1-L30)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)

The token surface is defined first in `:root`, after which global resets, the `#app` wrapper, the `#game` viewport, and finally the component layer follow. All components reference only `var(--*)` names — no raw color literals appear anywhere outside `:root`.

**Section sources**
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:1-40](../../../apps/client/test/design-system.test.ts#L1-L40)

## Core Components

Every primitive in `styles.css` follows the same BEM-ish shape: a base selector declares `--fill`, `--line`, and optionally a glow variable, then a modifier block redeclares them.

### .c-panel — modular surface

Base declaration sets default `--fill: var(--panel)`, `--line: var(--line-soft)`, `--glow: none`, a soft border, rounded corners, inner bevel shadow, and transitioned `border-color` / `box-shadow`. It is the card/panel building block reused by quota blocks and upgrade cards.

The HUD modifier `.c-panel--hud` swaps `--fill` to `var(--panel-hud)` and `--line` to `var(--line-mid)`, adds `backdrop-filter: blur(10px)` and a lift shadow, giving translucent HUD surfaces their characteristic glassy look.

### .c-btn — terminal button reset and variants

Button styling lives under `:where(#game) :where(button)`, which inherits font/color from the interface and strips margin/padding/background/border while setting `cursor: pointer`, disabling tap highlight, and allowing touch manipulation. Disabled buttons get `cursor: default`.

The actual visible button is `.c-btn` with default `--fill: var(--pill-dark)`, a minimum `var(--tap)` hit area, display-flex centering, caps letter-spacing, uppercase text, and transitions on background/border-color/box-shadow/transform/filter. Variants override the local `--fill`:

- `.c-btn--primary` — cyan gradient, dark `--on-accent` text (contrast 6.7:1), cyan glow.
- `.c-btn--gold` — CTA gold gradient with `--btn-glow: var(--glow-gold)`.
- `.c-btn--dark` — steel/recessed gradient, dim border.
- `.c-btn--block` — full width, normal text wrapping.
- `.c-btn--text` — uses `--font-ui`, no caps, for long labels.

Hover brightens via `filter: brightness(1.09)` and shifts the border to `--accent-cyan-hi`; active presses darken (`filter: brightness(0.92)`) and translate down by 1px. `:disabled` and `[aria-disabled='true']` zero out the glow, reduce opacity, and desaturate.

### Focus-visible ring

A single rule, `:where(#game) :focus-visible { outline: 2px solid var(--accent-cyan-hi); outline-offset: 2px; }`, provides the keyboard-accessible focus ring for everything inside the game viewport. Input controls that need different offsets redefine it locally (for example selects use `outline-offset: 1px`).

### .c-chip — short label badge

Inline-flex chip with a translucent `--panel-hud` fill, soft line, bevel, 28px min-height, and muted dimmed text. `.c-chip--teal` overrides the fill/border with success-tinted `color-mix()` and raises contrast with `--success-ink`.

### .c-tabs / .c-tab — segmented switcher

`.c-tabs` is a recessed pill container with flex layout and gap. Each `.c-tab` is a flex item with minimum 72×38px dimensions and dim text. The selected state is driven purely by attributes: `[aria-selected='true']` or `[aria-pressed='true']` apply an indigo-to-recessed gradient, a `--line-mid` border, an inner bevel plus a subtle accent glow, and bold weight. No JS class management is needed.

### Additional structural primitives

Beyond the `c-*` prefix, several classes are consumed directly by the client templates and style just layout/typography rather than introducing a new visual concept:

- **Level badges:** `.lvl` plus `.lvl-1` .. `.lvl-5`, each pairing a distinct border color from `--lvl-N` with a matching text tint and a faint colored background. These are produced by `levelBadge(level)` in `format.ts`.
- **Progress bar:** `.bar` with an absolutely-positioned `<i>` child whose `width` is set inline (percentage), animated by CSS transitions.
- **HUD zones:** `.hud`, `.hud-top`, `.hud-quota`, `.quota-title`, `.quota-row`, `.hint`, `.warn`.
- **Drill action area:** `.drill-ready` (full-width gold button wrapper).
- **Radar row:** `.radar-row`, `.radar` (long-label variant of a dark button), `.radar-count`.
- **Cards:** `.card`, `.card.item.lvl-N` (per-level border color), `.card.mine`.
- **Base sheet:** `.base-view`, `.base-sheet`, `.base-sheet__head`, `.base-sheet__close`, `.base-sheet__stock`.
- **Navigation dock:** `.nav` with per-button states (`.active`) and an indicator pseudo-element.
- **Panel screens:** `.panel` + `.panel.open`.
- **Onboarding:** `.onboarding`, `[data-faction]`, `[data-action="confirm"]`.
- **Toast:** `.toast` with `[data-kind="ok|error"]` modifiers and `.toast[data-kind...]`.
- **Upgrade map:** `.upgrade-map`, `.map-node`, `.map-head`, `.map-level`, `.map-track`, `.map-step[data-state=...]`.
- **Settings rows:** `.setting` with styled range inputs and checkboxes.
- **Stock rows / settings rows:** `.stock-row`, `.stock-item`.
- **Title accent:** `.c-title--hero` — display title using `background-clip: text` over a gradient mix of `--text` and `--accent`, with a drop-shadow glow.
- **Chip-button helper:** `.chip-button` extends a static chip into a clickable row with gold-tinted border and bold accent value.

**Section sources**
- [styles.css:200-360](../../../apps/client/src/styles.css#L200-L360)
- [styles.css:360-600](../../../apps/client/src/styles.css#L360-L600)
- [styles.css:600-1025](../../../apps/client/src/styles.css#L600-L1025)
- [format.ts:48-56](../../../apps/client/src/ui/format.ts#L48-L56)

## Architecture Overview

The rendering pipeline separates *geometry* (Phaser canvas) from *chrome* (DOM overlay). Both share the design tokens; only one source of truth exists for every color and spacing value.

```mermaid
sequenceDiagram
    participant Store as "store.ts"
    participant HUD as "ui/hud.ts"
    participant Layout as "ui/layout.ts"
    participant Screens as "ui/screens.ts"
    participant Base as "ui/baseScene.ts"
    participant Canvas as "#game canvas"
    participant UI as "#ui overlay"

    Store->>HUD: renderHud(root)
    HUD->>HUD: compute quota / hint / radar blocked
    HUD->>UI: write root.innerHTML (chip/c-btn/.hud classes)
    HUD->>Layout: publishFreeArea(root)
    Layout->>Document: dispatch('novus:layout')
    Screens->>Base: renderScreen(tab, panel)
    Base->>Canvas: drawBackdrop / terrain / plots
    Base->>Screens: notify open base-sheet when building clicked
    Note over UI: z-index 1 via #ui puts chrome above canvas
```

**Diagram sources**
- [hud.ts:45-120](../../../apps/client/src/ui/hud.ts#L45-L120)
- [layout.ts:25-39](../../../apps/client/src/ui/layout.ts#L25-L39)
- [screens.ts:100-200](../../../apps/client/src/ui/screens.ts#L100-L200)
- [baseScene.ts:1-40](../../../apps/client/src/ui/baseScene.ts#L1-L40)

## Detailed Component Analysis

### HUD Panel and Chips

`renderHud(root)` builds the entire HUD string, mixing `c-*` primitives with structural classes. Every interactive element also carries a `data-action` attribute used by event delegation later. Key combinations:

- Chip row uses `.chip.c-chip` (structural + component) plus `.c-btn.c-btn--dark` for the war button.
- Quota block wraps `.hud-quota.c-panel.c-panel--hud`.
- Radar button uses `.radar.c-btn.c-btn--dark`.
- Drill actions use `.drill-ready.c-btn.c-btn--gold.c-btn--block`.

The helper `autoTapMark()` emits `<span class="autotap">· авто-тап N/с</span>` (or `.autotap.off`) so the HUD shows auto-tap status without opening the Base panel.

**Section sources**
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [styles.css:360-420](../../../apps/client/src/styles.css#L360-L420)

### Tabs and Panels

Tabs are declared by `baseTabs(active)` inside `screens.ts` using the `.subtabs c-tabs` combination where each tab button is `.c-tab` with a `data-base-tab` attribute and `aria-pressed`. The `data-state` attribute pattern repeats in `levelTrack()` and `mapNode()` for the upgrade map's step pills.

Panels are created in `mountScreens(nav.ts)`, which instantiates a `.panel` container and a `.nav` dock. Clicking a nav item toggles `active` on the corresponding button and calls `renderScreen()`, which appends the screen DOM and adds `.panel.open`.

**Section sources**
- [screens.ts:100-200](../../../apps/client/src/ui/screens.ts#L100-L200)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [styles.css:650-720](../../../apps/client/src/styles.css#L650-L720)

### Layout Free-Area Measurement

`publishFreeArea(element)` measures `.hud-top` and `.hud-quota` bounding rectangles to tell the base scene where the HUD occupies vertical space. Only real changes (threshold ±1px) emit `novus:layout`. On window resize it recalculates if the element is still connected, keeping the isometric grid aligned with the visible area.

**Section sources**
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)

### MineScene Procedural Labels

`MineScene` renders procedural level labels alongside the DOM overlay. It draws the isometric base on a canvas beneath the DOM layer, and the DOM overlay carries the HUD/chips/tabs/panels. The canvas produces deterministic visuals (stars, terrain, plots) seeded by faction name, while the DOM overlay carries all user-facing text and interaction.

Because the canvas is inserted as a child of `#game` by Phaser's `AddToDOM`, it ends up as the last child and would visually cover `#ui` unless we give `#ui` explicit stacking.

**Section sources**
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [styles.css:100-120](../../../apps/client/src/styles.css#L100-L120)

## The Class-Naming Contract

The contract between markup and CSS is encoded in two rules observed by the test harness.

### Exact static class names

Any class that does **not** end with `-` is considered an exact static token. These must have a corresponding `.classname` rule in the stylesheet. Examples consumed today include `hud`, `hud-top`, `hud-quota`, `c-panel`, `c-chip`, `c-btn`, `c-btn--primary`, `c-panel--hud`, `c-tabs`, `c-tab`, `bar`, `warn`, `hint`, `lvl`, `.card`, `.nav`, `.panel`, `.onboarding`, `.toast`, `.upgrade-map`, `.map-node`, `.map-level`, `.map-step`, `.stock-row`, `.setting`.

### Dynamic family prefixes

Any class that **ends with a trailing hyphen** is treated as a dynamic family prefix. For instance, `lvl-${level}` contributes the prefix `lvl-` to the dynamic set. The test then verifies that **at least one CSS rule starts with that prefix** — here `.lvl`, `.lvl-1`, `.lvl-2`, … satisfy it. This means the check does not depend on which levels happened to appear in the fixture data; it only validates that the family exists.

Two categories of markup-only hooks are exempted entirely via `MARKUP_HOOKS = ['stock', 'settings']`. These are presentational anchors that the tests deliberately do not require a CSS rule for.

```mermaid
flowchart TD
    Start(["classTokens(markup)"]) --> ExtractExact["Extract exact names<br/>(no trailing -)"]
    Start --> ExtractDynamic["Extract dynamic prefixes<br/>(ending with -)"]
    ExtractExact --> SetExact["Set.of(exact)"]
    ExtractDynamic --> SetDynamic["Set.of(prefixes)"]
    SetExact --> CompareCSS["Compare against cssClasses"]
    SetDynamic --> ComparePrefix["Check any cssClass.startsWith(prefix)"]
    CompareExact["exact.filter(not in cssClasses)<br/>minus MARKUP_HOOKS"] --> Dead{"Unstyled?"}
    Dead -->|Yes| Fail["FAIL: unstyled classes"]
    Dead -->|No| Pass["OK"]
    ComparePrefix --> Missing{"Missing prefix?"}
    Missing -->|Yes| Fail
    Missing -->|No| DeadRule["cssClasses minus exact<br/>and minus dynamic families"]
    DeadRule --> Unmapped{"Any dead rule?"}
    Unmapped -->|Yes| Fail
    Unmapped -->|No| Pass
```

**Diagram sources**
- [design-system.test.ts:40-70](../../../apps/client/test/design-system.test.ts#L40-L70)
- [design-system.test.ts:120-152](../../../apps/client/test/design-system.test.ts#L120-L152)

**Section sources**
- [design-system.test.ts:40-70](../../../apps/client/test/design-system.test.ts#L40-L70)
- [design-system.test.ts:120-152](../../../apps/client/test/design-system.test.ts#L120-L152)

## The Design-System Test Guard

`design-system.test.ts` enforces both directions of the contract.

**Palette checks (lines ~74-118):**
- Every `UI_COLORS` entry exists as a `:root` variable under its `CSS_VARIABLES[name]` key, compared normalized.
- `ORE_HEX` and `LEVEL_HEX` are each checked against `ORE_CSS_VARIABLES` / `LEVEL_CSS_VARIABLES`.
- Every `TERMINAL_HEX` token is present under `TERMINAL_CSS_VARIABLES`.
- Nothing in `:root` exceeds the tracked token set — so adding a stray hex literal fails.
- No non-`#root` rule block contains a bare hex literal — all colors must go through variables.

**Class checks (lines ~120-152):**
- `beforeAll` boots the module graph under stubbed `window`/`document`, runs `renderHud` across multiple player fixtures (including stock and pending drills), calls `html(...)` for each screen kind (`base`, `drill`, `comm`, `profile`, `desant` in multiple states), and concatenates all parsed `.ts` and `.html` files from `src/` plus `index.html`.
- Test 1 ("у каждого класса из разметки есть правило в CSS"): filters out `MARKUP_HOOKS`, asserts `exact` is empty, and asserts each dynamic prefix matches a CSS class starting with it.
- Test 2 ("у каждого правила CSS есть потребитель в клиенте"): computes the dead-set as classes appearing in CSS but never rendered and not covered by any dynamic family, and asserts it is empty.

```mermaid
flowchart TD
    A["sources(): walk src/*.ts + index.html"] --> B["classTokens(): exact vs dynamic"]
    B --> C["CSS: strip comments + extract all .class selectors"]
    C --> D["Root vars: parse :root declarations"]
    A --> E["Fixture flow: renderHud x 3 + html(x5)"]
    E --> F["Test: exact in cssClasses?"]
    F --> G["Test: dynamic prefix matches CSS?"]
    G --> H["Test: dead rules absent?"]
```

**Diagram sources**
- [design-system.test.ts:1-40](../../../apps/client/test/design-system.test.ts#L1-L40)
- [design-system.test.ts:74-152](../../../apps/client/test/design-system.test.ts#L74-L152)

**Section sources**
- [design-system.test.ts:1-152](../../../apps/client/test/design-system.test.ts#L1-L152)

## HUD Rendering and Z-Index Strategy

### Stacking order

The critical rule is `#ui { position: absolute; inset: 0; z-index: 1; display: flex; flex-direction: column; pointer-events: none; }`. Because Phaser moves the `<canvas>` into the parent during `AddToDOM`, the canvas becomes the last child and would otherwise sit above `#ui`. Explicit `z-index: 1` keeps the DOM overlay on top. Two subtleties matter:

1. `#ui > * { pointer-events: auto; }` restores interactivity to children — `pointer-events: none` on the container allows clicks to pass through gaps.
2. `.hud > * { pointer-events: auto; }` repeats this at the HUD level so only HUD children are interactive.
3. An exception is the toast: `#ui > .toast { pointer-events: none; }` keeps tooltips above navigation without intercepting clicks underneath.

### Applying style classes to HUD elements

`renderHud()` writes the complete HUD tree, using the composition described earlier. `publishFreeArea(root)` is called immediately after to measure `.hud-top` and `.hud-quota` and emit `novus:layout`, letting the base scene know where the HUD ends vertically. This is what keeps the isometric grid centered between the top chips and the quota panel.

### MineScene labels alongside the DOM overlay

`MineScene` draws the isometric base onto a `<canvas>` placed inside `#game`, while the DOM overlay (produced by `hud.ts` and `screens.ts`) renders chips, tabs, panels, and badges above it via `#ui`. Both layers share the same design tokens, so the procedural ore/level visuals (e.g. `.lvl-N` borders) always match the DOM-side badges produced by `levelBadge(level)` in `format.ts`.

**Section sources**
- [styles.css:100-120](../../../apps/client/src/styles.css#L100-L120)
- [hud.ts:45-120](../../../apps/client/src/ui/hud.ts#L45-L120)
- [layout.ts:25-39](../../../apps/client/src/ui/layout.ts#L25-L39)
- [format.ts:48-56](../../../apps/client/src/ui/format.ts#L48-L56)

## Adding a New Primitive: Step-by-Step Walkthrough

Adding a primitive requires coordinated changes across tokens, rules, and markup, validated automatically by the test guard.

**Step 1 — Declare the token under `:root`.**  
If the primitive needs a new color, add it under `:root` in `styles.css` and import/mirror it into `@novus/shared` (`palette.ts`). The test assertions `каждый токен UI_COLORS объявлен в CSS под своим именем` and `в :root нет цветов, которых нет в палитре` will fail otherwise, as will `вне :root цвета не прописаны литералом`.

**Step 2 — Add the base rule with composable variables.**  
Define a new class (ideally following the `c-*` convention for a reusable primitive) that declares local `--fill`, `--line`, and optional `--glow`/`--btn-glow` variables, references them for `background`, `border`, and `box-shadow`, and adds `transition` for smooth state changes. Keep all spacing/radii as `var(--sp-N)`, `var(--radius-N)`.

**Step 3 — Add modifiers if needed.**  
Follow the existing pattern: a modifier block (e.g. `.c-xxx--variant`) that redeclares the local variables.

**Step 4 — Apply it from a client template.**  
Use it in `hud.ts`, `screens.ts`, or the relevant `ui/*` module. If the class is new and not in `MARKUP_HOOKS`, the test will flag it as "unstyled" until the CSS rule exists.

**Step 5 — Run the design-system test.**  
`npx vitest run test/design-system.test.ts` (or the configured alias). Both directions are checked:

- **Dead-rule detection:** if you added a CSS rule but forgot to consume it in markup, the second test reports `правил без потребителей:` with the orphaned class names.
- **Unstyled-hook detection:** if you added a class to markup but forgot its rule, the first test reports `нет правил для ...`.

Because the test parses every `class="..."`, `className=...`, and `classList.add/remove/toggle('...')` call across `src/*.ts` + `index.html`, and because it renders real fixtures through `renderHud` and `html(...)`, there is no manual checklist left.

```mermaid
flowchart LR
    T["New token in :root<br/>+ shared palette"] --> R["New .c-xxx rule<br/>with --fill/--line/--glow"]
    M["Apply in ui/* template"] --> V["Run design-system test"]
    R --> V
    V -->|pass| Done["No dead/unmapped classes"]
    V -->|fail| Fix["Fix missing rule or consumer"]
```

**Diagram sources**
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:74-152](../../../apps/client/test/design-system.test.ts#L74-L152)

**Section sources**
- [styles.css:1-120](../../../apps/client/src/styles.css#L1-L120)
- [design-system.test.ts:74-152](../../../apps/client/test/design-system.test.ts#L74-L152)

## Conclusion

The DOM-overlay primitive layer is intentionally minimal and fully self-documenting through its validation harness:

- **One source of truth** for color/space/motion: `:root` variables mirroring `@novus/shared`.
- **Composable primitives** (`c-panel`, `c-chip`, `c-btn`, `c-tabs`, `c-tab`, `c-title--hero`, plus structural chips, bars, layouts) composed via CSS variable overrides.
- **Attribute-driven state** (`aria-selected`, `aria-pressed`, `data-state`, `data-kind`, `data-action`) rather than JavaScript-mutated presentation classes.
- **A two-way test contract** that detects both dead CSS rules and unmapped markup classes, with `MARKUP_HOOKS` for deliberately hook-only markup.
- **Clear stacking**: `#ui { z-index: 1 }` keeps the chrome above Phaser's canvas, with `pointer-events: none` on the container and restored `auto` on meaningful children.

Following the five-step walkthrough keeps the system consistent: declare the token, add the composable rule, apply it in markup, and run the design-system test to confirm zero dead and zero unmapped classes.

[No sources needed since this section summarizes without analyzing specific files]