---
title: "UI Prototypes & Captured Deliverables"
source: qoder-repowiki
slug: "ui-prototypes"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# UI Prototypes & Captured Deliverables

<cite>
**Referenced Files in This Document**
- [Lantern Order prototype README](../../../ui-prototype/README.md)
- [index.html (Lantern Order prototype)](../../../ui-prototype/index.html)
- [core.js](../../../ui-prototype/js/core.js)
- [state.js](../../../ui-prototype/js/state.js)
- [icons.js](../../../ui-prototype/js/icons.js)
- [components.js](../../../ui-prototype/js/components.js)
- [shell.js](../../../ui-prototype/js/shell.js)
- [screens/core/index.js](../../../ui-prototype/screens/core/index.js)
- [screens/economy/index.js](../../../ui-prototype/screens/economy/index.js)
- [screens/combat/index.js](../../../ui-prototype/screens/combat/index.js)
- [screens/social/index.js](../../../ui-prototype/screens/social/index.js)
- [Sci-Fi Terminal deliverable README](../../../deliverables/last/README.md)
- [capture_screens.py](../../../deliverables/last/capture_screens.py)
- [requirements.txt (delivered prototype)](../../../deliverables/last/requirements.txt)
- [prototype/index.html (delivered prototype)](../../../deliverables/last/prototype/index.html)
- [React JSX prototype README](../../../ui-prototype-current/README.md)
- [package.json (React prototype)](../../../ui-prototype-current/package.json)
</cite>

## Table of Contents

1. Introduction
2. Project Structure
3. Core Components
4. Architecture Overview
5. Detailed Component Analysis
6. Dependency Analysis
7. Performance Considerations
8. Troubleshooting Guide
9. Conclusion
10. Appendices

## Introduction

This document describes how Novus‑9 preserves its approved visual language as a non-shipped prototype and turns approved screens into frozen delivered screenshots.

Three artifacts serve different purposes:

| Artifact | Folder | Purpose | Participates in production? |
|---|---|---|---|
| Lantern Order reference prototype | `ui-prototype` | 18-screen standalone mobile UI mockup with a shared design system, screen registry, routing, and frozen state | No |
| Sci-Fi Terminal deliverable snapshot | `deliverables/last` | Frozen copy of an interactive Novus‑9 terminal prototype plus PNG capture output | No |
| React experimental prototype | `ui-prototype-current` | React 18 + Tailwind CSS sketch of the same screens for layout review only | No |

The active reference prototype under `ui-prototype` is editable development work. `deliverables/last` is the captured milestone that can be compared without disturbing either prototype or the shipped client. A human-authored audit folder records which screens satisfy accessibility, sizing, copy, motion, art provenance, and component rules. Screenshots are generated through Playwright by `deliverables/last/capture_screens.py`.

## Project Structure

Each artifact is organized around a small shell plus separate screen folders; nothing in those folders edits another artifact.

```mermaid
graph TB
    Index["ui-prototype/index.html<br/>links CSS + JS"]
    Tokens["css/tokens.css<br/>colours, type,<br/>spacing, shape, motion"]
    ShellCSS["css/shell.css"]
    ComponentsCSS["css/components.css"]
    Core["js/core.js<br/>Proto API"]
    State["js/state.js<br/>in-memory store"]
    Icons["js/icons.js<br/>inline SVG icons"]
    ComponentsJS["js/components.js<br/>currency bar, ring, sheet"]
    Shell["js/shell.js<br/>routing + switcher"]
    GroupCore["screens/core/index.js"]
    GroupEconomy["screens/economy/index.js"]
    GroupCombat["screens/combat/index.js"]
    GroupSocial["screens/social/index.js"]
    LastHTML["deliverables/last/prototype/index.html"]
    LastCapture["capture_screens.py"]

    Index --> Tokens
    Index --> ShellCSS
    Index --> ComponentsCSS
    Index --> Core
    Index --> State
    Index --> Icons
    Index --> ComponentsJS
    Index --> Shell
    Index --> GroupCore
    Index --> GroupEconomy
    Index --> GroupCombat
    Index --> GroupSocial
    Shell --> State
    Shell --> Icons
    Shell --> Core
    ComponentsJS --> State
    ComponentsJS --> Icons
    LastCapture --> LastHTML
```

### Design-system files in the reference prototype

| File | Responsibility |
|---|---|
| `css/tokens.css` | Colours, spacing, scale, radii, easing, and reduced-motion defaults |
| `css/components.css` | Reusable frame, panel, button, chip, tile, well, tab rail, gauge, progress, emblem, sheet, slot, placeholder, and generated-art classes |
| `js/icons.js` | 24 × 24 inline SVG paths used by buttons, chips, map markers, and placeholders |
| `js/components.js` | Markup helpers such as the currency bar, ring gauge, compass strip, and sheet focus handling |
| `js/state.js` | Frozen in-memory snapshot of currencies, quest, waypoint, inbox, and cross-screen values |
| `js/core.js` | Global `Proto` API, group/screen registration, formatting, text escaping, DOM helper, and motion detection |
| `js/shell.js` | Switcher, scaling, on-demand screen loading, routing, pending frame, demo triggers, toast, and history tracking |

The shell and index explicitly document that screens must not edit them. A new screen belongs to one screen group. Its implementation and styles stay inside that group's folder, and the entry gets `file: '<name>'` in that group's `index.js`. A screen without a file is treated as pending and opens a guidance frame instead of breaking navigation.

**Section sources**
- [index.html:1-38](../../../ui-prototype/index.html#L1-L38)
- [Lantern Order prototype README:1-219](../../../ui-prototype/README.md#L1-L219)
- [screens/core/index.js:1-15](../../../ui-prototype/screens/core/index.js#L1-L15)
- [screens/economy/index.js:1-14](../../../ui-prototype/screens/economy/index.js#L1-L14)
- [screens/combat/index.js:1-14](../../../ui-prototype/screens/combat/index.js#L1-L14)
- [screens/social/index.js:1-15](../../../ui-prototype/screens/social/index.js#L1-L15)

### Screenshot audit folder

The audit folder holds human-written acceptance notes for the prototype rather than automatically generated HTML:

| Report | Role |
|---|---|
| `ACCEPTANCE-AUDIT.md` | Records which screens pass or fail the agreed rules |
| `NO-PLACEHOLDER-ACCEPTANCE.md` | Confirms that art slots use either original AI concept art listed in `assets/art/MANIFEST.md` or the tagged placeholder glyph; it forbids importing reference-board artwork |

Screens are accepted per rule category: minimum type size, 44 px touch targets, token-only colours, edge chrome, generated-art provenance, motion duration, feedback placement, English copy, and component usage.

### Delivered visual milestone captures

`deliverables/last` contains a frozen copy of an interactive Novus‑9 terminal prototype together with Playwright capture output. Its README documents the translation from the Lantern Order visual language to the unified **Sci-Fi Terminal** design system and the changed files.

| Path | What it preserves |
|---|---|
| `README.md` | Launch instructions, changes from the Lantern Order prototype, and capture commands |
| `prototype/index.html` | Russian-language static shell linking fonts, tokens, components, styles, and frozen simulation scripts |
| `prototype/css/tokens.css` | Obsidian background (`#0C131D`), dark-steel panels (`#172333`), tactical cyan, cyber gold, arcane purple, circuit pattern, terminal radii, Exo 2 plus Inter typography |
| `prototype/css/components.css` | Rounded matte panels, 1px contours, segmented switches, glow CTA, inventory/Web-Vault slots, status banner, and currency formatting primitives |
| `prototype/css/styles.css` | All screens translated to the terminal vocabulary with a shared top header, bottom cyan indicator dock, pill toggles, and rarity colouring |
| `prototype/js/*` | Simulated constants, state, game logic, formatting, HUD, screen wiring, asteroid scene, 2.5D base scene, and bootstrap |
| `screens/` | PNG screenshots at 390 × 844 @2x |
| `screens/full/` | Full-height scrollable pages for tall scenes |
| `capture_screens.py` | Python script that starts a local server, freezes the clock, disables recurring timers, and saves PNGs |
| `requirements.txt` | Captures `playwright>=1.40.0` |

The deliverable uses the portrait stage and keeps all game logic and test selectors intact while changing the visual layer toward the Sci-Fi Terminal design system. The frozen timestamp corresponds to `2026-12-20T15:31:00.000Z`, before the 1 hour 29 minute teleportal event window.

**Section sources**
- [Sci-Fi Terminal deliverable README:1-47](../../../deliverables/last/README.md#L1-L47)
- [prototype/index.html:1-34](../../../deliverables/last/prototype/index.html#L1-L34)
- [capture_screens.py:1-223](../../../deliverables/last/capture_screens.py#L1-L223)
- [requirements.txt:1-1](../../../deliverables/last/requirements.txt#L1-L1)

## Core Components

The reference prototype is designed so that a designer or developer can add a screen without editing shared files.

```mermaid
flowchart TD
    Entry["Open index.html"] --> Boot["Shell boots"]
    Boot --> Nav["Build group tabs and built-screen list"]
    Boot --> Scale["Calculate stage scale from viewport"]
    Boot --> Default["Resolve default screen from URL hash"]
    Default --> Open["Open first built screen"]
    Open --> Load["Load .js and .css only once"]
    Load --> Mount["Call mount(root)"]
    Mount --> Cleanup["Return cleanup on unmount"]
    Nav --> Click{"User picks group or screen?"}
    Click -->|"Pending"| Pending["Show pending frame with instructions"]
    Click -->|"Built"| Open
    Click -->|"Back"| Trail["Go to previous screen or A2"]
```

### Shared state model

The global store is intentionally small and frozen. Screens receive a read-only snapshot and publish shallow patches.

| Key | Example value | Primary screen |
|---|---|---|
| `currencies.credits` | `1459000` | Top-left pill |
| `currencies.cells` | `250` | Middle pill |
| `currencies.cellsMax` | `800` | Clamp target for cells |
| `currencies.prisms` | `12480` | Right pill |
| `quest` | `{ id, title, objective, status }` | A2 quest tracker |
| `waypoint` | `{ name, distance }` | A2 distance readout |
| `inbox.read` | `true` after dispatches open | A2 inbox dot |

`addCurrency` clamps cells between zero and `cellsMax`, rejects unknown currency keys, and notifies subscribers. `setTrackedQuest` and `setWaypoint` replace values atomically. `reset()` replaces the frozen snapshot and calls reset listeners, which allows screens to restore transient combat state without remounting.

**Section sources**
- [state.js:1-165](../../../ui-prototype/js/state.js#L1-L165)
- [Lantern Order prototype README:1-219](../../../ui-prototype/README.md#L1-L219)

### Icon system

Every icon is a path on the same 24 × 24 grid. Callers control colour through parent semantics: gold for premium or currency, red for danger, sky or information accents elsewhere. Missing icon names log a warning and fall back to a blank square rather than crashing.

| Category | Examples |
|---|---|
| Navigation and chrome | `back`, `close`, chevrons, search |
| Currency badges | `credits`, `cells`, `prisms` |
| System | `mail`, `log`, `shield`, `chat`, `calendar`, `gift` |
| Combat and stats | `hp`, `atk`, `crit`, `spd`, `eva`, `power`, `bolt` |
| Skills | `skillLance`, `skillWard`, `skillNova`, `skillSweep` |
| Map markers | `player`, `objective`, `hostile` |
| Items | `chest`, `vial`, `cog`, `crystal`, `orb`, `core`, `plate` |
| Emblems and stars | `emblem`, `star` |

Map marker glyphs are exported separately through `Proto.markers`. Both A2 HUD and A4 map consume the same source.

**Section sources**
- [icons.js:1-121](../../../ui-prototype/js/icons.js#L1-L121)
- [Lantern Order prototype README:1-219](../../../ui-prototype/README.md#L1-L219)

## Architecture Overview

Navigation and screen lifecycle flow through three contracts:

```mermaid
sequenceDiagram
    participant User as "Designer or reviewer"
    participant Index as "index.html"
    participant Shell as "shell.js"
    participant Registry as "core.js"
    participant Group as "screens/<group>/index.js"
    participant Screen as "screens/<group>/<file>.js"
    participant State as "state.js"

    User->>Index: "Open file or server URL"
    Index-->>Registry: "Define groups"
    Index-->>Group: "Register every screen id and optional file"
    Index-->>Shell: "Boot navigation"
    Shell->>Registry: "Query screens"
    Shell->>Screen: "Load and call Proto.screen(id, def)"
    User->>Shell: "Click screen or press Enter"
    Shell->>Screen: "Mount(screenEl)"
    Screen->>State: "Subscribe or update currencies"
    Shell->>User: "Render stage content, triggers, toast"
    User->>Shell: "Press Back"
    Shell-->>User: "Previous screen or A2"
```

### Screen routing contract

Each screen registers itself by calling `Proto.screen(id, def)`. The `def.mount(root)` function fills the current stage and returns an optional cleanup function. Optional demo triggers appear under the active group tab for states that have no natural user trigger.

| Contract member | Effect |
|---|---|
| `Proto.go(id)` | Pushes the previous screen onto the trail and loads the requested screen |
| `Proto.back()` | Returns to the prior screen or to A2 if there is none |
| `Proto.toast(message)` | Shows a confirmation inside the stage for about 1.8 seconds |
| `Proto.currencyBar(host)` | Renders credits, cells, and prisms and animates increment changes |
| `Proto.ring(options)` | Returns a ring gauge string with value, max, and unit |
| `Proto.compass()` | Returns the top HUD compass SVG |
| `Proto.bindSheet(sheet, close)` | Traps Tab navigation and restores focus when closed |
| `Proto.art(file, cls)` | Returns `<img data-art="ai">` markup for an asset in `assets/art/web/` |
| `Proto.icon(name, cls)` | Returns inline SVG |
| `Proto.state.get()/update/addCurrency/setTrackedQuest/setWaypoint` | Provides shared read/write accessors |
| `Proto.reducedMotion()` | Honours `prefers-reduced-motion` |

**Section sources**
- [shell.js:1-424](../../../ui-prototype/js/shell.js#L1-L424)
- [components.js:1-200](../../../ui-prototype/js/components.js#L1-L200)
- [Lantern Order prototype README:1-219](../../../ui-prototype/README.md#L1-L219)

### A2 HUD as a sample screen

A2 demonstrates the intended screen pattern:

- Build static markup inside `root.innerHTML`.
- Read live values through `Proto.state.get()`.
- Subscribe to `Proto.state` for currency, quest, waypoint, and inbox changes.
- Bind temporary behavior such as skill cooldowns, health transitions, and sheet dismissal to a cleanup function.
- Use `triggers` for actions like taking damage, restoring health, completing or reopening the tracked quest.

A2 does not mutate its own DOM outside mount; long-lived display updates go through component helpers or subscription callbacks.

**Section sources**
- [a2-hud.js:1-180](../../../ui-prototype/screens/core/a2-hud.js#L1-L180)
- [components.js:1-200](../../../ui-prototype/js/components.js#L1-L200)

## Detailed Component Analysis

### Lantern Order reference prototype (`ui-prototype`)

#### Organization by screen group

The four folders mirror the accepted product areas:

| Group | Folder | IDs | Meaning |
|---|---|---|---|
| Core loop | `screens/core` | `A1`–`A5` | Main menu, HUD, inventory, map, settings |
| Economy | `screens/economy` | `B1`–`B4` | Shop, currency packs, daily rewards, battle pass |
| Combat | `screens/combat` | `C1`–`C4` | Missions, combat HUD, results, upgrades |
| Social | `screens/social` | `D1`–`D5` | Friends, chat, clan, leaderboards, profile |

Every `index.js` declares only identifiers and an optional `file`. Built screens load their sibling `.js` and `.css` on first navigation. Pending screens never load anything.

#### Design rules recorded in the prototype README

The prototype README records the accepted rules that audit reports should check. These include 13 px or larger readable type, 44 × 44 px tap targets, token-only colours, 693 px safe area content, edge chrome, generated-art provenance, 150–250 ms easing-in animations, element-level feedback instead of scattered toasts, English invented copy, and `prefers-reduced-motion` support.

It also lists the approved public component classes including `c-panel`, `c-btn`, `c-chip`, `c-row`, `c-card`, `c-tile`, `c-well`, `c-tabs`, `c-rail-list`, `c-sheet`, `c-bar`, `c-slot`, `c-emblem`, `c-stageframe`, `c-art`, `c-ph`, and the `c-ico*` primitive sizes. The README documents `items` such as the `itemArt`, `artOrIcon`, `wellArt`, `faceArt`, and `clanArt` helpers that render the final image or the still-tagged placeholder when art is missing.

#### Screenshot audit folder

Under `ui-prototype/screens/audit`, reviewers record which screens satisfy the prototype's rules. For example:

- **Accessibility:** `aria-*` labels, visible focus, tab order, and Live Region updates are verified during keyboard navigation.
- **Typography and touch:** 13 px or greater body text and minimum 44 px controls.
- **Colour tokens:** Only tokens from `tokens.css` are used for text and interactive affordances.
- **Art provenance:** Every generated image uses `data-art="ai"` and appears in `assets/art/MANIFEST.md`; reference-board images are rejected.
- **Motion:** Durations remain within 150–250 ms and avoid bounce.
- **Placeholders:** Slots still waiting for art keep their tag rather than silently hiding meaning.

**Section sources**
- [Lantern Order prototype README:1-219](../../../ui-prototype/README.md#L1-L219)
- [screens/core/index.js:1-15](../../../ui-prototype/screens/core/index.js#L1-L15)
- [screens/economy/index.js:1-14](../../../ui-prototype/screens/economy/index.js#L1-L14)
- [screens/combat/index.js:1-14](../../../ui-prototype/screens/combat/index.js#L1-L14)
- [screens/social/index.js:1-15](../../../ui-prototype/screens/social/index.js#L1-L15)
- [shell.js:1-424](../../../ui-prototype/js/shell.js#L1-L424)

### Captured deliverables (`deliverables/last`)

`deliverables/last/prototype` is intentionally similar enough to inspect, but distinct enough to serve as a time capsule. It adapts the earlier static Novus‑9 test client to the Sci-Fi Terminal palette and component vocabulary before the shipped client integrates it.

Key differences from the reference prototype are reflected in the frozen CSS and HTML:

| Area | Reference prototype | Delivered prototype |
|---|---|---|
| Stage | Landscape 844 × 390 | Portrait 390 × 844 |
| Shape language | Chamfered frames, double-line chrome, no rounded corners | Rounded terminal surfaces, 1px strokes, recessed track switches |
| Typography | Inter and Tektur | Exo 2 display plus Inter UI |
| Palette | Steel-blue and gold theme | Obsidian background, tactical cyan, cyber gold, arcane purple |
| Background texture | None in base tokens | Subtle circuit SVG pattern |
| Art and canvas logic | Original UI mockup | Canvas miner, asteroid veins, 2.5D base scene, freeze-frame timestamps |
| Language | English comments | Russian interface strings; assets preserved |

The capture script documents the captured state explicitly. The frozen timestamp corresponds to `2026-12-20T15:31:00.000Z`, before the 1 hour 29 minute event window. The script starts a local HTTP server over `prototype/`, launches Chromium through Playwright, injects a frozen `Date.now()`, removes all `setInterval` registrations, reduces motion, then navigates from onboarding through mining, drill receive/install, the 2.5D base scene, building sheets (storage, reactor, comm, radar, teleport), processor scrolling, automation, and finally the map with a full-height scroll capture.

```mermaid
flowchart TD
    Start(["capture_screens.py"]) --> Server["Start local HTTP server over prototype/"]
    Server --> Browser["Launch Chromium via Playwright"]
    Browser --> Freeze["Inject FrozenDate, remove setInterval, reduce motion"]
    Freeze --> Base["Navigate to index.html, wait networkidle and fonts.ready"]
    Base --> Onboarding["Screenshot onboarding and faction selection"]
    Onboarding --> Mine["Take mining screenshots; simulate pending drill; receive and install"]
    Mine --> BaseScene["Switch to base scene; screenshot terrain"]
    BaseScene --> Sheets["Open storage, reactor, comm, radar, teleport, processor sheets"]
    Sheets --> Processing["Screenshot processor near top, then scroll to bottom"]
    Processing --> Automation["Screenshot automation tab"]
    Automation --> Map["Screenshot map and capture full-height scroll page"]
    Map --> Done(["PNGs saved under screens/ and screens/full/"])
```

**Section sources**
- [capture_screens.py:1-223](../../../deliverables/last/capture_screens.py#L1-L223)
- [Sci-Fi Terminal deliverable README:1-47](../../../deliverables/last/README.md#L1-L47)

#### Acceptance report expectations

Run the script after saving the prototype. Then check:

| Capture | Expected condition |
|---|---|
| `00-onboarding.png` | Faction card selected or ready for confirmation |
| `00-onboarding-faction-selected.png` | Crystal, Vortex, or Shadow selection highlighted |
| `01-mine.png` | Asteroid field, veins, energy, quota panel, radar, and HUD chips |
| `01-mine-receive-drill.png` | Drill preview with cost, queue count, and accept prompt |
| `01-mine-drill-install.png` | Selected drill ready for installation |
| `02-base-scene.png` | Isometric terrain, buildings, and level badges |
| `02-base-sheet-storage.png` | Storage improvement card |
| `02-base-sheet-reactor.png` | Reactor improvement card |
| `02-base-sheet-comm.png` | Communication improvement card |
| `02-base-sheet-radar.png` | Radar upgrade options |
| `02-base-sheet-teleport.png` | Teleport deposit window open |
| `02-base-sheet-teleport-closed.png` | Closed teleportal when the deposit check is suppressed |
| `02-base-sheet-processor.png` | Processor automation page near top |
| `02-base-sheet-processor-2.png` | Processor page scrolled to bottom |
| `03-base-automation.png` | Automation toggle rows |
| `04-base-map.png` and `screens/full/04-base-map.png` | Map layout and full-height scroll capture |

**Section sources**
- [capture_screens.py:1-223](../../../deliverables/last/capture_screens.py#L1-L223)
- [Sci-Fi Terminal deliverable README:1-47](../../../deliverables/last/README.md#L1-L47)

### Experimental React prototype (`ui-prototype-current`)

`ui-prototype-current` is a separate React 18 + Tailwind CSS workspace. It includes:

| File | Purpose |
|---|---|
| `src/main.jsx` | Mounts React into `#root` |
| `src/App.jsx` | Seven screens: onboarding, mine, base 2.5D/automation/map, drill, comms, profile, deployment |
| `src/index.css` | Tailwind base, components, utilities, and hidden scrollbars |
| `index.html` | Russian shell with viewport, theme color, and inline SVG favicon |
| `package.json` | `dev`, `build`, and `preview` scripts with React, Tailwind, PostCSS, autoprefixer, and Vite |
| `vite.config.js`, `tailwind.config.js`, `postcss.config.js` | Dev server on port 8765 and Tailwind processing |
| `screenshots/` | Headless browser captures of 390 × 844 scenes and desktop view |

The JSX prototype does not participate in production builds. It intentionally drops the live WebAssembly-style simulation and Phaser-based canvas in favour of DOM/SVG markup. Upgrades and rewards apply instantly so UI changes can be reviewed directly, and the phone-sized portrait column centres at `max-width: calc(100dvh * 9 / 16)` with no external frame or Telegram header. Fonts are loaded through Google Fonts inside `App.jsx` with system fallbacks.

It is useful for reviewing layout decisions, Tailwind token naming, component composition, responsive column proportions, and headless screenshot quality. Changes here do not affect `apps/client` because neither the prototype nor its dependencies import the application bundle.

**Section sources**
- [React JSX prototype README:1-40](../../../ui-prototype-current/README.md#L1-L40)
- [package.json:1-23](../../../ui-prototype-current/package.json#L1-L23)

## Dependency Analysis

The reference prototype avoids modules, bundlers, and network dependencies for most operations. The delivered prototype bundles static copies of its scripts and relies only on Playwright for capture. The React prototype depends on React 18, lucide-react, and the Vite/Tailwind toolchain used only for preview and build.

```mermaid
graph LR
    Index["ui-prototype/index.html"] --> Tokens["css/tokens.css"]
    Index --> ShellCSS["css/shell.css"]
    Index --> ComponentsCSS["css/components.css"]
    Index --> Core["js/core.js"]
    Index --> State["js/state.js"]
    Index --> Icons["js/icons.js"]
    Index --> ComponentsJS["js/components.js"]
    Index --> ShellJS["js/shell.js"]
    Index --> GroupA["screens/core/index.js"]
    Index --> GroupB["screens/economy/index.js"]
    Index --> GroupC["screens/combat/index.js"]
    Index --> GroupD["screens/social/index.js"]
    ShellJS --> Core
    ShellJS --> State
    ShellJS --> Icons
    ShellJS --> ComponentsJS
    ComponentsJS --> State
    ComponentsJS --> Icons
    A2["screens/core/a2-hud.js"] --> State
    A2 --> Icons
    A2 --> ShellJS
    LastCapture["deliverables/last/capture_screens.py"] --> LastIndex["prototype/index.html"]
```

**Section sources**
- [index.html:1-38](../../../ui-prototype/index.html#L1-L38)
- [core.js:1-93](../../../ui-prototype/js/core.js#L1-L93)
- [state.js:1-165](../../../ui-prototype/js/state.js#L1-L165)
- [icons.js:1-121](../../../ui-prototype/js/icons.js#L1-L121)
- [components.js:1-200](../../../ui-prototype/js/components.js#L1-L200)
- [shell.js:1-424](../../../ui-prototype/js/shell.js#L1-L424)
- [a2-hud.js:1-180](../../../ui-prototype/screens/core/a2-hud.js#L1-L180)
- [capture_screens.py:1-223](../../../deliverables/last/capture_screens.py#L1-L223)
- [package.json:1-23](../../../ui-prototype-current/package.json#L1-L23)

Coupling is intentionally shallow:

- Groups only depend on `Proto.group` and define screen metadata.
- Screens depend only on `Proto.screen`, shared state, and icons.
- The shell owns layout, routing, and file loading.
- The state module exposes plain functions and returns unsubscribe closures.

There is no circular module graph, because every file executes as classic script code attached to the global scope.

**Section sources**
- [core.js:1-93](../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-424](../../../ui-prototype/js/shell.js#L1-L424)
- [state.js:1-165](../../../ui-prototype/js/state.js#L1-L165)

## Performance Considerations

For a non-bundled prototype, performance matters mostly for review speed and screenshot stability.

| Concern | Prototype behaviour | Review impact |
|---|---|---|
| Script loading | Screen `.js` and `.css` load lazily and cache once | Adding many built screens increases initial script requests |
| Image assets | Generated art references live files; no preload happens in `components.js` | Slow disks or offline files may leave placeholders until the browser resolves paths |
| Currency animation | Uses a timed interval with cubic easing | Disabled completely under reduced motion |
| Sheet focus trap | Stores previously focused element and restores focus on close | Prevents focus drift between nested modal-like screens |
| Hash routing | Updates history only when meaningful; ignores duplicates | Keeps back navigation predictable without flooding entries |
| Scale clamping | Forces the scale between 0.25× and 3× | Prevents extremely large canvases on big windows |
| Time freezing | Freezes `Date.now()` and removes `setInterval` | Makes capture screenshots stable across runs |
| Resize observer | Recomputes scale without remounting screens | Avoids unnecessary subscriptions or expensive redraws |

A screen should return a cleanup function and cancel intervals, clear timeouts, unsubscribe from state, and remove key listeners. Mount failures and cleanup errors are logged with the screen id so a broken screen shows an error block instead of replacing the entire stage with empty markup.

## Troubleshooting Guide

| Symptom | Likely cause | Fix |
|---|---|---|
| Opening a screen shows "pending" | The `index.js` entry has no `file`, or the file was not created yet | Create `screens/<group>/<name>.js` and `screens/<group>/<name>.css`, then set `file: '<name>'` |
| The screen loaded but shows a missing-function error | `.js` executed before calling `Proto.screen(id, def)` | Register the screen id in the group first, then call `Proto.screen` with matching id |
| A screen renders unstyled | Its `.css` failed to load | Check relative paths from `index.html` and console warnings |
| Clicking a pending button navigates nowhere | The entry lacks `file` | Add `file` only when the implementation exists |
| Demo triggers fail silently | An action accessed an undefined variable or wrong state key | Inspect the error message appended to the stage label |
| Currency pills animate strangely | A subscription updated a currency too often | Throttle or batch state updates |
| Tabs move unexpectedly | Arrow keys navigate group tabs | Intended behaviour; Home and End jump to the first or last tab |
| Back goes to A2 | There was no previous screen | Add a destination before entering the flow or navigate using `go('A2')` |
| Screenshot differs on another machine | Font cache or Playwright binary version changed | Use `deliverables/last/requirements.txt`, install Chromium, and re-run `capture_screens.py` |
| Playwright cannot find Chromium | Executable is missing or cached path differs | Install Playwright browsers or set `CHROMIUM_PATH` to an available executable |
| React preview outputs `.js` as plain text | Windows HTTP server MIME type | Preview through Vite or serve `dist/` with a server that serves JavaScript correctly |

If a change accidentally alters shipped behavior, make the change in `ui-prototype` or `ui-prototype-current` first. Then compare against `deliverables/last` screenshots before updating the frozen archive.

**Section sources**
- [shell.js:1-424](../../../ui-prototype/js/shell.js#L1-L424)
- [Sci-Fi Terminal deliverable README:1-47](../../../deliverables/last/README.md#L1-L47)
- [capture_screens.py:1-223](../../../deliverables/last/capture_screens.py#L1-L223)
- [React JSX prototype README:1-40](../../../ui-prototype-current/README.md#L1-L40)

## Conclusion

`ui-prototype` is the maintained design review prototype. It separates the shell and design system from individual screen implementations, and every screen adds itself only to its group folder. The audit folder records what the approved visual language requires, while `deliverables/last` captures what was actually approved at a point in time.

`ui-prototype-current` provides a modern React + Tailwind experiment without touching production client code. It is appropriate for layout and composition review, but it should not be confused with the frozen visual archive.

Use these guidelines to preserve fidelity:

1. Treat `ui-prototype` as the single editable reference UI.
2. Keep all styling in `css/tokens.css` and `css/components.css`; add screen-specific style only in the screen's CSS file.
3. Keep shared behavior in `js/core.js`, `js/state.js`, `js/icons.js`, `js/components.js`, and `js/shell.js` only when a whole group benefits.
4. Record missing widgets in the group's report instead of inventing ad hoc class names.
5. Verify typography, touch targets, token colours, motion, and art provenance before accepting a screen.
6. Re-run `capture_screens.py` only after updating `deliverables/last/prototype`, never while shipping unchanged client code.
7. Preserve `screens/full/` alongside older captures so visual regressions can be compared by date.
8. Leave `ui-prototype-current` isolated and document any deviation from the frozen visual language before proposing delivery.

## Appendices

### How to run prototypes locally

| Prototype | Command | Address | Notes |
|---|---|---|---|
| Lantern Order | `python -m http.server 8765 --bind 127.0.0.1 --directory ui-prototype` | `http://127.0.0.1:8765/` | Also works by double-clicking `ui-prototype/index.html` |
| React JSX | `npm install` followed by `npm run dev` | `http://127.0.0.1:8765/` | Requires Node; uses Vite and Tailwind |
| Delivered capture script | `pip install -r requirements.txt`, `playwright install chromium`, then `python capture_screens.py` | Writes PNGs under `deliverables/last/screens/` | Freezes clock to `2026-12-20T15:31:00Z` and reduces motion automatically |

### Navigating the reference prototype

- Open `ui-prototype/index.html`.
- Choose a group tab, then choose a screen.
- Press Enter or Space to open the currently selected screen.
- Press Left or Right to move between group tabs and open the first built screen in that group.
- Press Tab, Home, or End to navigate the open screen and the top switcher; arrow keys, Home, and End reach the rail items.
- Use `#<ID>` to jump to a screen directly, for example `#A2`.
- Append `?scale=1` for 1:1 pixel review.
- Select Reset demo data to restore default currencies, quest, waypoint, and inbox state.

### Updating a prototype without modifying shipped code

```mermaid
flowchart TD
    Start["Approved design request"] --> Branch["Edit only ui-prototype or ui-prototype-current"]
    Branch --> Screen["Create <group>/<file>.js and .css"]
    Screen --> Registry["Add or enable file entry in the group index.js"]
    Registry --> Review["Test navigation, keyboard, state, and tokens"]
    Review --> Audit["Update audit report or screenshot evidence"]
    Audit --> Compare{"Changed visuals differ from approved milestone?"}
    Compare -->|"Yes"| Freeze["Re-generate deliverables/last screenshots"]
    Compare -->|"No"| Ship["Keep frozen deliverables untouched"]
    Freeze --> Ship
```

### Preserving the approved visual language

- Change only tokens and public component classes when altering the design system.
- Do not duplicate token names unless the color means something different.
- Keep all player-facing strings English and invented.
- Keep scenes, portraits, items, and clan crests in `assets/art/` with documented prompts.
- Always mark generated images with `data-art="ai"`.
- When a slot has no final image, keep its CSS/SVG placeholder and the placeholder tag.
- Respect 13 px readability, 44 px touch targets, 150–250 ms easing, and reduced motion.
- Compare new screenshots against the archived `screens/full/` snapshots to detect unintended drift.