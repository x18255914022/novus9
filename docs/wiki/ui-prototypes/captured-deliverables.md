---
title: "Captured Design Milestones"
source: qoder-repowiki
slug: "captured-deliverables"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototypes"
---
# Captured Design Milestones

<cite>
**Referenced Files in This Document**
- [README.md](../../../deliverables/last/README.md)
- [capture_screens.py](../../../deliverables/last/capture_screens.py)
- [requirements.txt](../../../deliverables/last/requirements.txt)
- [index.html](../../../deliverables/last/prototype/index.html)
- [tokens.css](../../../deliverables/last/prototype/css/tokens.css)
- [components.css](../../../deliverables/last/prototype/css/components.css)
- [styles.css](../../../deliverables/last/prototype/css/styles.css)
- [main.js](../../../deliverables/last/prototype/js/main.js)
- [scene.js](../../../deliverables/last/prototype/js/scene.js)
- [basescene.js](../../../deliverables/last/prototype/js/basescene.js)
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

The `deliverables/last` directory is a frozen, reproducible design archive for the Novus-9 client prototype. It captures the complete translation of every Novus-9 client screen from the previous “Lantern Order” visual language into the unified Sci-Fi Terminal design system, then pins that exact state to runnable source code plus an automated screenshot pipeline.

Reviewers should treat this folder as the approved visual baseline rather than working source code for live gameplay. Its responsibilities are:

| Responsibility | What it documents | Why reviewers need it |
|---|---|---|
| Frozen visual milestone | The final Sci-Fi Terminal style applied to all screens | Confirms the design language was consistently implemented before further development |
| Change log versus Lantern Order | Palette, geometry, components, and canvas layer changes | Answers exactly what changed after the visual approval |
| Local prototype entry | `prototype/index.html` with local fonts, assets, and optional Google Fonts fallback | Lets reviewers inspect approved visuals without installing tooling |
| Full-screenshot capture pipeline | Python script, Playwright driver, time freeze, reduced motion, output structure | Enables offline confirmation of pixel-fidelity screenshots |
| Captured artifacts | 20 regular PNGs under `screens/` and 3 full-scrollable PNGs under `screens/full/` | Provides reference images that reproduce each reviewed screen at fixed resolution and frozen simulation time |

The archive deliberately keeps most runtime logic (`sim.js`, `state.js`, `constants.js`, `hud.js`, `screens.js`) unchanged while translating styling and drawing layers toward the future trade-terminal vocabulary. Preserved modules and DOM-test hooks were left intact so existing selectors continue to resolve.

## Project Structure

At its core, `deliverables/last` separates four concerns:

1. A standalone HTML entry point under `prototype/`.
2. Style layers under `prototype/css/`: tokens, shared components, and per-screen layouts.
3. Prototype JavaScript under `prototype/js/`: constants, state, simulation, HUD, screens, scene rendering, base scene rendering, and bootstrap logic.
4. Capture infrastructure at the archive root: `requirements.txt`, `capture_screens.py`, and the captured `screens/` directories.

```mermaid
graph TB
    A["deliverables/last"] --> B["prototype/\nindex.html"]
    A --> C["screens/"]
    A --> D["screens/full/"]
    A --> E["capture_screens.py"]
    A --> F["requirements.txt"]

    B --> G["css/\ntokens.css<br/>components.css<br/>styles.css"]
    B --> H["js/\nconstants.js\nstate.js\nsim.js\nformat.js\nhud.js\nscreens.js\nscene.js\nbasescene.js\nmain.js"]
```

**Diagram sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)
- [components.css:1-476](../../../deliverables/last/prototype/css/components.css#L1-L476)
- [styles.css:1-782](../../../deliverables/last/prototype/css/styles.css#L1-L782)
- [main.js:1-343](../../../deliverables/last/prototype/js/main.js#L1-L343)

### How the file loader differs between manual review and automated capture

The manual entry point adds scripts in declaration order so each module can safely assume the namespaces created by earlier modules. Bootstrap-dependent modules load first; `main.js`, which binds events and starts the render loop, loads last. Styles follow the same pattern: typography and design tokens, reusable component primitives, then screen-specific layout rules.

The capture script does not open `prototype/index.html` directly through the operating system’s `file://` handler. It starts a small `http.server` bound to a loopback address and navigates `playwright` to that URL. It also injects a date-freezing initializer into the browser context before loading the page.

| Loading mode | Access path | Time control | Motion handling | Primary reviewer use |
|---|---|---|---|---|
| Manual inspection | `prototype/index.html` via double-click or browser open | Live clock unless overridden | Native browser accessibility behavior | Quick visual check or interaction walkthrough |
| Automated capture | `python capture_screens.py` inside `deliverables/last` | Fixed to `2026-12-20T15:31:00Z` | Explicitly injected into browser context | Repeatable screenshot set |

**Section sources**
- [README.md:1-47](../../../deliverables/last/README.md#L1-L47)
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [capture_screens.py:1-60](../../../deliverables/last/capture_screens.py#L1-L60)

## Core Components

The archive’s visual contract lives in three CSS files and one bootstrap HTML document. Everything else either consumes them or renders into them.

### Design tokens

`t.tokens.css` defines the single source of truth for the terminal look: obsidian background, dark steel panels, tactical cyan, cyber gold, arcane purple, rounded corner radii, spacing scale, typography pairings, soft neon glows, grid textures, and reduced-motion shortcuts. It also includes compatibility aliases so older selectors can still resolve colors used by preserved runtime modules.

Tokens explain how later styles remain consistent without duplicating hex values across panels, buttons, HUD bars, cards, maps, and canvas labels. For example, the main accent color, line emphasis, and glow defaults all derive from the same token families, which is why the mine HUD bar, panel outlines, and radar text stay visually aligned.

### Shared component primitives

`components.css` contains the low-level building blocks that multiple screens reuse. These include micro labels, hatch accents, matte panels with optional glass, HUD panels, buttons, chips, and the early slot indicators intended for the future trade-terminal module.

The important backward-compatible primitives include:

| Primitive family | Purpose | Future relevance |
|---|---|---|
| `.c-panel` | Matte or glass surface with rounded corners and 1px contour | Base shell for inventory, web-vault, alerts, and card containers |
| `.c-btn` | Action button with primary, gold, and dark variants plus disabled state | Trade confirmations, CTA rows, and action prompts |
| `.c-chip` | Compact status or label container | Rarity tags, faction identifiers, and progress hints |
| Slot and indicator roots | `.c-slot`, `.c-talics`, `.c-talic`, `.c-status-banner`, `.c-status-dot`, `.c-currency` | Not fully wired into every current screen but present for the next trade-terminal build phase |

The README change log specifies the new c-slot variant set explicitly: `c-slot--cyan`, `c-slot--purple`, `c-slot--gold`, `c-slot--selected`, and `c-slot__stack`, together with `.c-talics` / `.c-talic` slot indicators, `.c-status-banner` / `.c-status-dot` offline-sync row, and `.c-currency` sum formatting.

### Per-screen stylesheet

`styles.css` wraps the prototypes of onboarding, mine + HUD, base 2.5D scene + sheet, automation, upgrade map, drill, comms, profile, and descent screen. It introduces the unified top header area, bottom dock with a cyan indicator, pill toggles for settings and automation modes, rarity-colored cards with soft radial glow, and the consistent HUD overlay layout.

Its selector hooks—`.hud`, `.chip`, `.card`, `.nav`, `.panel`, `.drill-ready`, `.onboarding`, and DOM-test classes—are explicitly retained so existing DOM-testing hooks and `main.js` remain compatible.

### Canvas drawing layers

Two JavaScript files translate the same token-driven palette into Canvas 2D drawing commands:

- `scene.js` draws the mine viewport: asteroid geometry, vein spots, mega-vein highlighting, tap hit testing, and floating ore numbers.
- `basescene.js` draws the base viewport: isometric tiles, faction-backed terrain, star backdrop, building silhouettes, level rings, selectable plot highlights, and building badges.

Both read game state from `window.NV.proto.state` and rely on `main.js` for event delegation, tab switching, and render scheduling.

**Section sources**
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)
- [components.css:1-476](../../../deliverables/last/prototype/css/components.css#L1-L476)
- [styles.css:1-782](../../../deliverables/last/prototype/css/styles.css#L1-L782)
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [scene.js:1-181](../../../deliverables/last/prototype/js/scene.js#L1-L181)
- [basescene.js:1-782](../../../deliverables/last/prototype/js/basescene.js#L1-L782)

## Architecture Overview

The prototype follows a thin presentation architecture: HTML shells the document, CSS layers provide design tokens → shared components → screen layout, and JavaScript manages prototype state, simulation API exposure, rendered screen markup, canvas drawing, and user events.

```mermaid
graph TB
    subgraph "Document Shell"
        HTML["index.html<br/>head styles + body UI container"]
    end

    subgraph "Presentation Layer"
        TOKENS["tokens.css<br/>colors, radius, typography, texture"]
        COMPONENTS["components.css<br/>panels, buttons, chips, primitives"]
        STYLES["styles.css<br/>screen layouts and overlays"]
    end

    subgraph "Prototype Runtime"
        CONSTANTS["constants.js"]
        STATE["state.js"]
        SIM["sim.js"]
        FORMAT["format.js"]
        HUD["hud.js"]
        SCREENS["screens.js"]
        SCENE["scene.js"]
        BASESCENE["basescene.js"]
        MAIN["main.js"]
    end

    HTML --> TOKENS
    HTML --> COMPONENTS
    HTML --> STYLES

    MAIN --> CONSTANTS
    MAIN --> STATE
    MAIN --> SIM
    MAIN --> FORMAT
    MAIN --> HUD
    MAIN --> SCREENS
    MAIN --> SCENE
    MAIN --> BASESCENE

    STYLES --> COMPONENTS
    STYLES --> TOKENS
    COMPONENTS --> TOKENS
    SCENE --> SIM
    BASESCENE --> SIM
    SCENE --> SCREENS
    BASESCENE --> SCREENS
```

**Diagram sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [main.js:1-200](../../../deliverables/last/prototype/js/main.js#L1-L200)
- [scene.js:1-120](../../../deliverables/last/prototype/js/scene.js#L1-L120)
- [basescene.js:1-140](../../../deliverables/last/prototype/js/basescene.js#L1-L140)

### Data and rendering flow

```mermaid
sequenceDiagram
    participant User as "Reviewer or Screenshot Driver"
    participant Browser as "Browser tab"
    participant Loader as "index.html"
    participant Runtime as "main.js + screens.js"
    participant Sim as "sim.js + state.js"
    participant Scene as "scene.js"
    participant Base as "basescene.js"

    User->>Browser: Open prototype/index.html or navigate to capture server
    Browser->>Loader: Load scripts and CSS in declaration order
    Loader->>Runtime: Initialize NV prototype namespace
    Runtime->>Sim: Create demo state and expose sim methods
    Runtime->>Scene: Initialize canvas and draw initial mine view
    Runtime->>Base: Sync base scene when base tab is active
    User->>Browser: Click nav, action, or panel toggle
    Browser->>Runtime: Delegated click dispatches data-action or data-tab handlers
    Runtime->>Sim: Run business mutation
    Runtime->>Runtime: Re-render HUD and panel markup
    Runtime->>Scene: Redraw scene frame
    Runtime->>Base: Redraw isometric base if needed
```

**Diagram sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [main.js:1-200](../../../deliverables/last/prototype/js/main.js#L1-L200)
- [scene.js:1-120](../../../deliverables/last/prototype/js/scene.js#L1-L120)
- [basescene.js:1-140](../../../deliverables/last/prototype/js/basescene.js#L1-L140)

## Detailed Component Analysis

### Visual migration from Lantern Order to Sci-Fi Terminal

The README change log describes the migration clearly. Reviewers can compare old prototype snapshots against the new tokens and components.

| Aspect | Lantern Order | Sci-Fi Terminal (archive baseline) |
|---|---|---|
| Background | Brighter / warmer lantern tones | Obsidian `#0C131D` with subtle microcircuit SVG background |
| Panels | Chamfered shapes and double borders | Rounded matte surfaces with 1px contours and inner bevels |
| Accent focus | Multiple competing highlights | Tactical cyan as primary accent, cyber gold for currency/premium, arcane purple for rarity |
| Typography | Legacy display pairing | Exo 2 for display headings with Tektur fallback, Inter for body UI |
| Geometry | Angled cuts | Terminal-style rounded corners using a small-to-sheet radius scale |
| Canvas layers | Independent art-driven colors | Palette synchronized with CSS tokens and HUD constants |
| Screen composition | Mixed layouts | Unified top header, bottom dock, pill toggles, and rarity-coded cards |

The repository’s archived README states that components lost their 45° chamfers and double borders and gained rounded matte panels, segmented switches, glowing CTA buttons, and reusable trade-terminal primitives. Styles were rewritten across all nine major screens. Canvas drawing was synchronized. Preserved runtime modules were kept intact where possible.

**Section sources**
- [README.md:14-43](../../../deliverables/last/README.md#L14-L43)
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)
- [components.css:1-40](../../../deliverables/last/prototype/css/components.css#L1-L40)
- [styles.css:1-16](../../../deliverables/last/prototype/css/styles.css#L1-L16)

### Screen layout system

`styles.css` establishes a portrait layout constrained inside `#game`, positioned over the obsidian letterbox background with a radial cyan highlight. Every HUD element is placed within a flex column that spans the visible screen except the bottom dock area. Each screen’s section builds on shared token-derived margins, lines, radii, and typography rather than defining its own geometry.

Key layout behaviors visible in the stylesheet include:

- `#app` centers the vertical column and applies both the obsidian letterbox color and the embedded microcircuit SVG pattern.
- `#game` constrains width to a 9:16 ratio, sets the obsidian stage background, and adds thin left/right cyan borders.
- `.hud` positions the top HUD overlay above the bottom dock zone.
- `.bar` provides pill-shaped progress tracks using the tokenized gradient and recessed surface.
- Per-screen classes keep `.onboarding`, `.drill-ready`, `.nav`, `.panel`, and card classes reachable from DOM tests and runtime code.

**Section sources**
- [styles.css:1-200](../../../deliverables/last/prototype/css/styles.css#L1-L200)

### Canvas mine scene

`scene.js` implements the mine viewport without a game engine. Its responsibilities are geometric calculation, vein placement, hit testing, floating feedback, and drawing the asteroid, veins, and mega-vein.

Important implementation characteristics:

| Concern | Behavior | Design-system alignment |
|---|---|---|
| Colors | Mine ore and accent values mirror the token palette | Keeps canvas and DOM colors consistent |
| Background | Uses the obsidian value directly | Matches `--bg-obsidian` |
| Animation | Respects `prefers-reduced-motion: reduce` | Pulse amplitude is zeroed for accessibility |
| Tap geometry | Veins have distinct radius budgets based on normal vs big veins | Consistent hit testing improves prototype usability |
| Text | Uses Exo 2 with Tektur and Inter fallbacks | Matches `--font-display` |

A simplified decision flow governs ve命中 testing:

```mermaid
flowchart TD
    Start(["Tap received"]) --> CheckMega{"Mega vein active?"}
    CheckMega -->|Yes| TestMegaRadius{"Within mega vein radius?"}
    CheckMega -->|No| LoopVeins["Iterate normal veins"]
    LoopVeins --> FindClosest{"Closest vein within radius?"}
    FindClosest -->|Yes| ReturnVein["Return best vein"]
    FindClosest -->|No| NoHit["Return no hit"]
    TestMegaRadius -->|Yes| ReturnMega["Return mega vein"]
    TestMegaRadius -->|No| LoopVeins
    ReturnMega --> End(["Processing continues in main.js"])
    ReturnVein --> End
    NoHit --> End
```

**Diagram sources**
- [scene.js:1-120](../../../deliverables/last/prototype/js/scene.js#L1-L120)

**Section sources**
- [scene.js:1-181](../../../deliverables/last/prototype/js/scene.js#L1-L181)

### Base isometric scene

`basescene.js` renders the base world as a 2.5D isometric grid. It stores tile plots, building data, faction accents, level palettes, and building name/accent mappings. Drawing is layered into backdrop stars, terrain outline, isometric diamond tiles, free plots, selected plot highlights, buildings, and level badges.

This file is especially relevant to reviewers because it controls two visual details that must match approved screenshots:

1. Isometric base tiles around the asteroid territory.
2. Rounded building badges and level labels derived from the shared level palette.

It also reads reduced-motion preferences similarly to `scene.js`.

**Section sources**
- [basescene.js:1-140](../../../deliverables/last/prototype/js/basescene.js#L1-L140)

### Screenshot capture pipeline

The capture pipeline is designed for reproducibility, not convenience. It must run from the archive root so relative paths resolve correctly.

#### Dependencies

Only one explicit Python dependency is recorded:

| Dependency | Version constraint | Role |
|---|---:|---|
| `playwright` | `>=1.40.0` | Headless Chromium browser driver and screenshot capture |

Installation requires downloading and caching the browser binary itself separately, normally through `playwright install chromium`. That command creates the browser executable path that the script attempts to reuse.

#### Execution requirements

```text
pip install -r deliverables/last/requirements.txt
playwright install chromium
python deliverables/last/capture_screens.py
```

Running the script requires Python 3 with standard-library modules `os`, `pathlib`, `threading`, `functools`, and `http.server`. Playwright provides `sync_api`.

#### Script responsibilities

`capture_screens.py` performs these steps:

1. Creates output directories under `screens/` and `screens/full/`.
2. Starts a threaded HTTP server serving the prototype directory.
3. Launches Chromium with viewport width 390 and height 844.
4. Sets device scale factor to 2.
5. Injects `prefers-reduced-motion: reduce`.
6. Registers an initializer that replaces `Date` with a frozen timestamp.
7. Navigates to `index.html` and waits until network activity is idle and fonts are ready.
8. Replaces `setInterval` with a stub to prevent simulated ticking during capture.
9. Walks through each screen scenario and writes PNG files.
10. Closes the browser and shuts down the internal server in a `finally` block.

#### Frozen time

The snapshot uses ISO time `2026-12-20T15:31:00.000Z`. The script comment notes this is before the first chip-war hour and corresponds to a window where teleport access is relevant. It also avoids relying on the first automated scan tick, which would otherwise drain energy and disturb the sheet scroll position used by full scrolling captures.

Because the script replaces global `Date` construction, any simulated timer behavior built on `Date.now()` receives a constant value. This makes repeated runs deterministic as long as demo-state initialization is also stable.

#### Regular screenshots

The script clicks through tabs, selects factions, confirms actions, opens base sheets, upgrades the radar, installs drills, and resets demo state between scenes so later screens start from known conditions. Captured PNG names encode screen and state, such as onboarding, mine views, drill receive/install flows, base scene, processing station scroll views, automation, map, drill, comms, profile, and descent.

#### Full screenshots

Three screens require scrolling content beyond the 390×844 viewport. The script calculates the real content height by measuring the `#panel` element’s scroll size and applying its computed `top` and `bottom` offsets. It temporarily sets the viewport height to that total, forces the `#game` element to the same height, waits briefly, and then captures the full page before restoring the original viewport dimensions.

The affected artifacts are:

| Artifact | Output location | Reason |
|---|---|---|
| `04-base-map.png` | `screens/` | Standard fixed-height base map |
| `04-base-map.png` | `screens/full/04-base-map.png` | Complete scrollable base map |
| `05-drill.png` | `screens/` | Standard drill screen |
| `05-drill.png` | `screens/full/05-drill.png` | Complete scrollable drill screen |
| `07-profile.png` | `screens/` | Standard profile screen |
| `07-profile.png` | `screens/full/07-profile.png` | Complete scrollable profile screen |

```mermaid
flowchart TD
    Start(["python capture_screens.py"]) --> MakeDirs["Create screens/ and screens/full/"]
    MakeDirs --> Server["Start local ThreadingHTTPServer"]
    Server --> Playwright["Launch Playwright Chromium"]
    Playwright --> Context["New browser context<br/>390×844 @scale 2"]
    Context --> Freeze["Inject frozen Date and reduced motion"]
    Freeze --> Navigate["Load prototype index.html"]
    Navigate --> Ready["Wait for fonts and idle network"]
    Ready --> Screens["Capture regular 20 screens"]
    Screens --> Scrolling["Capture full-page versions of drill, profile, and map"]
    Scrolling --> Close["Close browser"]
    Close --> Shutdown["Shutdown server"]
```

**Diagram sources**
- [capture_screens.py:1-100](../../../deliverables/last/capture_screens.py#L1-L100)
- [capture_screens.py:100-223](../../../deliverables/last/capture_screens.py#L100-L223)

**Section sources**
- [requirements.txt:1-1](../../../deliverables/last/requirements.txt#L1-L1)
- [capture_screens.py:1-100](../../../deliverables/last/capture_screens.py#L1-L100)
- [capture_screens.py:100-223](../../../deliverables/last/capture_screens.py#L100-L223)
- [README.md:34-47](../../../deliverables/last/README.md#L34-L47)

## Dependency Analysis

### Internal module dependencies

Prototype JavaScript depends on declaration order defined in `index.html`. `main.js` assumes `NV`, `NV.C`, `NV.sim`, and `NV.fmt` already exist, meaning it must load after `constants.js`, `state.js`, `sim.js`, `format.js`, `hud.js`, and `screens.js`. Canvas modules additionally mutate the DOM after initialization and rely on `main.js` triggering redraws.

```mermaid
graph LR
    Constants["constants.js"] --> State["state.js"]
    State --> Sim["sim.js"]
    Sim --> Format["format.js"]
    Sim --> HUD["hud.js"]
    Sim --> Screens["screens.js"]
    Screens --> Main["main.js"]
    Sim --> Scene["scene.js"]
    Sim --> Base["basescene.js"]
    Main --> Scene
    Main --> Base
```

**Diagram sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [main.js:1-60](../../../deliverables/last/prototype/js/main.js#L1-L60)

### External runtime dependencies

| Dependency | Loaded by | Offline behavior |
|---|---|---|
| Google Fonts — Exo 2 | `index.html` `rel="stylesheet"` from `fonts.googleapis.com` | `fonts.css` provides a local font-family cascade with Tektur and Inter fallbacks |
| Embedded SVG microcircuit | `tokens.css` | Fully inline base64, no network request |
| PNG assets under `assets/` | Scenes and screens | Must be present locally for proper screenshots |

The archive documentation states that opening the prototype directly from `file://` works because all fonts and assets are bundled locally. It also notes that Exo 2 can additionally be pulled from Google Fonts, while Tektur acts as the offline fallback. Reviewers whose systems lack network access will see the Exo 2 stack fall back through Tektur and Inter.

### Capture-time dependency

Playwright depends on a matching installed Chromium binary. The script tries `CHROMIUM_PATH` first, then inspects the default Windows Playwright cache path and selects the numerically latest installed Chromium executable. If neither exists, Playwright launches with its bundled headless runner.

Missing or mismatched binaries usually surface as launch errors before any screenshot runs. Installing `playwright install chromium` explicitly removes ambiguity.

**Section sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)
- [capture_screens.py:30-60](../../../deliverables/last/capture_screens.py#L30-L60)

## Performance Considerations

The frozen prototype is intentionally lightweight compared to a shipping Phaser-based client, but its performance characteristics matter for reliable screenshots.

| Characteristic | Current behavior | Impact on capture |
|---|---|---|
| Simulation timer | Replaced with a stubbed `setInterval` | Prevents energy consumption and auto-scan redraws from changing screenshots |
| Animation timing | CSS transitions retain declared durations, but `prefers-reduced-motion: reduce` shortens token durations | Makes screenshots deterministic even when hover/focus animations would otherwise occur |
| Canvas animation | Vein and mega-vein pulses are suppressed when reduced motion is detected | Avoids frame-by-frame variation in animated areas |
| Viewport size | Fixed 390×844 with `device_scale_factor=2` | Produces 780×1688 logical pixels suitable for high-density review |
| Font readiness | Waits for `document.fonts.ready` | Ensures text measurements are stable before capture |
| Scroll measurement | Computes real content height dynamically | Prevents cropped full pages, at the cost of extra layout pass before screenshot |
| Toast visibility | Manually removed before screenshot | Avoids capturing transient notification elements |

For reviewers validating fidelity, reduced motion and frozen time are more important than raw speed. A deterministic frame is far more useful than a fast frame whose numeric glyphs or glow states vary between runs.

## Troubleshooting Guide

### Prototype cannot be opened from `file://`

If interactive features fail when opened directly, the preferred workaround is the local server described in the README:

```text
cd prototype
python -m http.server 8765 --bind 127.0.0.1
```

Although modern browsers often allow basic CSS and static assets from `file://`, some interactions or asset-loading patterns behave more reliably under `http://127.0.0.1:8765/`.

**Section sources**
- [README.md:8-17](../../../deliverables/last/README.md#L8-L17)

### Google Fonts download fails or Exo 2 displays incorrectly

Exo 2 is linked from Google Fonts, while `fonts.css` defines `--font-display` using a cascade that falls back to Tektur, Inter, and system sans-serif stacks. On machines without internet access, Exo 2 may not load; Tektur or Inter becomes the active display font.

To inspect the fallback chain, open the browser developer tools and check the resolved value of the display font variable under `:root` in `tokens.css`.

**Section sources**
- [index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)

### Playwright cannot launch Chromium

Common causes:

1. Playwright has not been installed yet.
2. `playwright install chromium` has not downloaded the browser.
3. `CHROMIUM_PATH` points to a missing executable.
4. The default cached Chromium path does not exist on the machine.

Diagnose by confirming:

```text
pip install -r requirements.txt
playwright install chromium
python capture_screens.py
```

If the script prints no screenshot entries, check whether Python launched Chromium successfully. If Chromium launches but the page stays blank, verify that `prototype/` contains `index.html`, `css/`, `js/`, and `assets/`.

**Section sources**
- [capture_screens.py:1-60](../../../deliverables/last/capture_screens.py#L1-L60)

### Screenshots miss scrolled sections

Full-page captures compute `#panel.scrollHeight` together with computed `top` and `bottom`. If a target screen no longer uses `#panel`, the fallback returns 844, and the resulting file may crop tall content.

Confirm that the screen being captured still exposes:

- `#game`
- `#panel`
- Scrollable content below the visible viewport

The capture helper only applies `set_viewport_size` and height overrides to the drill, profile, and map screens, since those are the documented full-scroll artifacts.

**Section sources**
- [capture_screens.py:60-120](../../../deliverables/last/capture_screens.py#L60-L120)
- [capture_screens.py:201-223](../../../deliverables/last/capture_screens.py#L201-L223)

### Screens change between repeated runs

Repeatable results depend on:

- Frozen `Date`.
- Stable demo-state creation.
- Resetting demo state between major scenarios.
- Suppressing `setInterval`.
- Disabled or hidden toast elements.
- Waiting for fonts and idle network before capture.

If a later screen behaves unexpectedly, check whether the preceding click sequence or simulated state mutation modified shared state left over for subsequent scenes.

**Section sources**
- [capture_screens.py:1-60](../../../deliverables/last/capture_screens.py#L1-L60)
- [capture_screens.py:120-200](../../../deliverables/last/capture_screens.py#L120-L200)

## Conclusion

`deliverables/last` is both a design record and a verification artifact. It documents the transition from Lantern Order to Sci-Fi Terminal and then pins that version into immutable source and generated screenshots.

Reviewers have two complementary ways to confirm the approved visual language:

1. Open `prototype/index.html` directly or via the local HTTP server for quick inspection.
2. Run the Playwright pipeline to regenerate the 20 regular and 3 full-scrollable screenshots under `screens/` and `screens/full/`.

Together they answer the central questions of a frozen milestone: what changed visually, where those changes live in tokens, components, styles, and canvas layers, how the prototype runs locally without remote-only assets, and how to reproduce exact reference images for audit or comparison.

## Appendices

### Approved visual summary

| Element | Value |
|---|---|
| Background | Obsidian `#0C131D` |
| Panel surface | Dark steel `#172333` family |
| Primary accent | Tactical cyan `#3CA7D6` |
| Currency / premium accent | Cyber gold `#C89D54` |
| Rarity accent | Arcane purple `#7C5CE0` |
| Background ornament | Subtle microcircuit SVG pattern |
| Corner treatment | Rounded terminal corners |
| Display typography | Exo 2 with Tektur and Inter fallback |
| Body typography | Inter |
| Canvas palette | Synchronized with CSS tokens in `scene.js` and `basescene.js` |
| Common layout | Top header, bottom dock with cyan indicator, pill toggles |
| Card system | Rarity-coded cards with soft radial glow |
| Component migration | Chamfers and double borders replaced by matte rounded panels with 1px outlines |

**Section sources**
- [README.md:14-43](../../../deliverables/last/README.md#L14-L43)
- [tokens.css:1-173](../../../deliverables/last/prototype/css/tokens.css#L1-L173)
- [components.css:1-40](../../../deliverables/last/prototype/css/components.css#L1-L40)
- [styles.css:1-20](../../../deliverables/last/prototype/css/styles.css#L1-L20)

### Capture artifact index

| Group | Count | Meaning |
|---|---:|---|
| `screens/*.png` | 20 | Fixed-viewport screenshots covering onboarding, mine, base scene, base sheets, automation, map, drill, comms, profile, and descent scenarios |
| `screens/full/*.png` | 3 | Complete vertically scrollable captures of the map, drill, and profile screens |

Each filename carries enough positional information to identify the screen and the specific interaction state shown. Reviewers comparing artifacts do not need to launch the prototype; they can visually match names and compositions against the documented capture flow.

**Section sources**
- [capture_screens.py:100-223](../../../deliverables/last/capture_screens.py#L100-L223)
- [README.md:34-47](../../../deliverables/last/README.md#L34-L47)