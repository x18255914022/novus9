---
title: "Opening the Prototype & Navigation"
source: qoder-repowiki
slug: "ui-prototype-opening-and-navigation"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototype-legacy"
---
# Opening the Prototype & Navigation

<cite>
**Referenced Files in This Document**
- [index.html](../../../../ui-prototype/index.html)
- [core.js](../../../../ui-prototype/js/core.js)
- [shell.js](../../../../ui-prototype/js/shell.js)
- [components.css](../../../../ui-prototype/css/components.css)
- [shell.css](../../../../ui-prototype/css/shell.css)
- [README.md](../../../../ui-prototype/README.md)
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

The Lantern Order UI prototype is a standalone static web page that lets you tap or navigate through 18 screens across four game groups. It has no build step and no framework dependencies; everything ships as plain `index.html`, CSS files under `css/`, JavaScript modules under `js/`, per-screen groups under `screens/<group>/`, assets, fonts, and `css/tokens.css`.

The prototype exists to preview layout, stateful currency pills, rail navigation, tabs, ring gauges, generated art frames, and shell chrome before real application code is wired up. All 18 screens are currently built, so navigation exercises every group: Core loop (A), Economy (B), Combat and progression (C), and Social (D). Screens are loaded on demand, unimplemented screens render a structured pending frame, failed mounting renders an error frame, and a small global API controls routing and demo triggers from anywhere inside the stage.

This document explains how to open the prototype, why both opening it locally with `file://` and serving it work, how the 844 × 390 stage fits without scrollbars, how the switcher and keyboard navigation behave end to end, what data structure drives navigation, and how to diagnose blank frames, missing screen registrations, and stale demo data.

[No sources needed since this section summarizes the project purpose rather than analyzing specific file details]

## Project Structure

At runtime, `index.html` builds the minimal DOM for the shell:

| Element | Class or ID | Purpose |
|---|---|---|
| Switcher container | `nav.sw#switcher` | Hosts brand, tabs, panels, tools, and trigger buttons |
| Stage container | `div.stage-area#stage-area` | Centers and bounds the scaled stage |
| Fit wrapper | `div.stage-fit#stage-fit` | Holds the computed scale variable |
| Logical stage | `div.stage#stage` | Fixed 844 × 390 logical canvas |
| Active screen root | `div.stage__screen#stage-screen` | Replaced each time a screen mounts |
| Status toast | `div.stage__toast#stage-toast[role=status]` | Short confirmation message |
| Live region | `p.sr-only#live` | Announces the current screen to assistive technology |

The `<script>` block loads core primitives first, then behavior and layout helpers, then the four group index files. Each group index registers its own screens by calling `Proto.group(...)`, which populates `Proto.groups` and `Proto.screens`.

```mermaid
graph TB
    HTML["index.html"]
    Core["js/core.js<br/>global Proto API"]
    State["js/state.js<br/>shared state store"]
    Icons["js/icons.js<br/>inline SVG icon set"]
    Components["js/components.js<br/>currency bar, ring, compass, sheet focus"]
    Shell[."js/shell.js<br/>switcher, scaling, routing, asset loader" ]

    GroupA["screens/core/index.js<br/>Core loop"]
    GroupB["screens/economy/index.js<br/>Economy"]
    GroupC["screens/combat/index.js<br/>Combat"]
    GroupD["screens/social/index.js<br/>Social"]

    HTML --> Core
    HTML --> State
    HTML --> Icons
    HTML --> Components
    HTML --> Shell
    HTML --> GroupA
    HTML --> GroupB
    HTML --> GroupC
    HTML --> GroupD

    GroupA --> Core
    GroupB --> Core
    GroupC --> Core
    GroupD --> Core

    Shell --> State
    Shell --> Icons
    Components --> State
```

**Diagram sources**
- [index.html:1-38](../../../../ui-prototype/index.html#L1-L38)
- [core.js:1-93](../../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-60](../../../../ui-prototype/js/shell.js#L1-L60)
- [components.js:1-40](../../../../ui-prototype/js/components.js#L1-L40)
- [core-index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)
- [economy-index.js:1-14](../../../../ui-prototype/screens/economy/index.js#L1-L14)

**Section sources**
- [index.html:1-38](../../../../ui-prototype/index.html#L1-L38)
- [README.md:1-200](../../../../ui-prototype/README.md#L1-L200)

## Core Components

### Global prototype registry

Everything hangs off `window.Proto`. The core module initializes:

| Property | Initial value | Owner | Meaning |
|---|---:|---|---|
| `Proto.VERSION` | `'0.1.0'` | `core.js` | Prototype version |
| `Proto.groups` | empty array | `core.js` | Ordered `{ key, label, screens }` entries registered by group `index.js` files |
| `Proto.screens` | object created with a null prototype | `core.js` | Screen id-to-entry map used during navigation and lookup |
| `Proto.group(key, label, screens)` | function | `core.js` | Declares a group and validates every entry |
| `Proto.screen(id, def)` | function | `core.js` | Associates a mount implementation and optional triggers with a declared entry |

A valid screen entry needs at least `id` and `name`; `file` defaults to `null`. If `file` is absent, the shell shows the pending frame instead of loading anything. Duplicate IDs or malformed entries are rejected through `console.error` and skipped.

Each group entry receives `group: key` and initial `def: null` and `error: null`. Screen implementations populate `entry.def` when they call `Proto.screen(id, def)`.

### Shell responsibilities

The shell owns navigation, stage scaling, hash routing, on-demand asset loading, pending/error rendering, cleanup, demo triggers, and live announcements. Its public API remains stable for screen authors:

| Call | Behavior |
|---|---|
| `Proto.go(id)` | Pushes hash history and shows the named screen |
| `Proto.back()` | Pops one trail entry; if none remains, opens `A2` |
| `Proto.toast(msg)` | Shows a status toast for about 1800 ms |

Screens may also call helper methods provided by the core layer, such as `Proto.fmt(n)`, `Proto.esc(text)`, `Proto.el(html)`, and `Proto.reducedMotion()`.

**Section sources**
- [core.js:1-93](../../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-60](../../../../ui-prototype/js/shell.js#L1-L60)

## Architecture Overview

```mermaid
sequenceDiagram
    participant User as "Keyboard or Pointer"
    participant Nav as "Shell tab/button handlers"
    participant Router as "show(id)"
    participant Loader as "loadScript / loadStyle"
    participant Entry as "Group screen entry"
    participant Screen as "Screen .js + mount()"
    participant Stage as "#stage-screen"
    participant ARIA as "syncNav()"

    User->>Nav: Tab, Enter, Space, Arrow, Home, End
    Nav->>Router: Proto.go(screenId)
    Router->>ARIA: syncNav()
    Router->>Router: setHash(screenId, push)
    Router->>Loader: load JS and CSS when file is declared
    alt file is missing
        Loader-->>Router: resolved promise chain
    else file exists and mounts successfully
        Loader-->>Router: script and style loaded
        Router->>Screen: entry.def.mount(stage)
        Screen-->>Stage: inject DOM
        Screen-->>Router: optional cleanup function
    else file fails to load
        Loader-->>Router: reject with load error
        Router->>Entry: entry.error = err
    else file loaded but never called Proto.screen()
        Router->>Stage: renderPending()
    else mount throws
        Router->>Stage: renderError(entry, err)
    end
    Router->>Stage: renderTriggers(entry)
    Router->>ARIA: aria-selected, aria-current, role values
```

**Diagram sources**
- [shell.js:60-220](../../../../ui-prototype/js/shell.js#L60-L220)
- [shell.js:245-380](../../../../ui-prototype/js/shell.js#L245-L380)
- [core.js:20-75](../../../../ui-prototype/js/core.js#L20-L75)

## Detailed Component Analysis

### File paths and base path derivation

Two launch modes are supported:

1. Double-click `ui-prototype/index.html` to open it directly over `file://`.
2. Serve the repository folder with Python's HTTP server, then open the printed address:
   - `python -m http.server 8765 --bind 127.0.0.1 --directory ui-prototype`

Both modes work because the shell derives its base URL from the running script element. The base computation reads `document.currentScript.src` and removes the trailing `js/shell.js?...` suffix. Every later screen `.js` and `.css` request is prefixed with that base, so both local files and an HTTP server resolve `screens/<group>/<file>.{js,css}` correctly.

If `currentScript` or its `src` were somehow unavailable, the base resolves to an empty string and requests fall back to being relative to the HTML document URL.

**Section sources**
- [shell.js:30-40](../../../../ui-prototype/js/shell.js#L30-L40)
- [shell.js:265-285](../../../../ui-prototype/js/shell.js#L265-L285)
- [README.md:10-20](../../../../ui-prototype/README.md#L10-L20)

### Default screen selection logic

When the shell boots, it must choose a starting screen even when no hash is present. The default-selection algorithm evaluates these options in order:

```mermaid
flowchart TD
    Start(["boot() runs"]) --> Hash{"location.hash minus '#' matches a known screen?"}
    Hash -->|Yes| ReturnHash["Return hash Id"]
    Hash -->|No| LoopGroups["Iterate Proto.groups"]
    LoopGroups --> HasBuilt{"Any group contains a screen entry with file?"}
    HasBuilt -->|Yes| ReturnFirstBuilt["Return the first built screen found in group order"]
    HasBuilt -->|No| Fallback{"At least one group and one screen exist?"}
    Fallback -->|Yes| ReturnFirstOverall["Return the very first screen entry in the first group"]
    Fallback -->|No| Null["Return null"]
```

The important consequence is that hash resolution takes priority only when the hash points to an existing screen id. Otherwise, the builder prefers the earliest *built* screen, not merely the first declared entry. A group whose screens are all still pending will be skipped while earlier groups are searched.

**Diagram sources**
- [shell.js:380-400](../../../../ui-prototype/js/shell.js#L380-L400)

**Section sources**
- [shell.js:380-400](../../../../ui-prototype/js/shell.js#L380-L400)

### Stage scaling and scroll-bar-free fitting

The logical stage is always `844px × 390px`. The surrounding `#stage-fit` element holds the actual rendered width and height as multiples of `--s`:

| Concept | Value or selector | Effect |
|---|---|---|
| Logical width constant | `STAGE_W = 844` | Used to compute automatic scale |
| Logical height constant | `STAGE_H = 390` | Used to compute automatic scale |
| Root scale variable | `--s` on `#stage-fit` | Sets `width: calc(844px * var(--s))` and matching height |
| Inner transform scale | `transform: scale(var(--s))` on `.stage` | Scales content around its top-left origin |
| Transform origin | `transform-origin: 0 0` | Prevents rotation-like centering that could create overflow |
| Clamp range | `Math.max(0.25, Math.min(s, 3))` | Keeps scale between 25% and 300% |
| Forced mode | `?scale=<number>` | Replaces computed `--s` with the given fixed value |

Because `html` and `body` have `overflow: hidden` and the area grid uses `min-width: 0`, a fitted scale above 1 does not introduce horizontal or vertical scrollbars around the stage. Instead, content outside the scaled bounds is clipped by the stage's `overflow: hidden`.

For pixel review, append a scale query parameter so the renderer is locked at exactly one output device pixel per logical point. For example, use `index.html?scale=1` when taking screenshots or comparing against a reference image.

```mermaid
flowchart LR
    Container["Browser viewport"]
    Area["#stage-area<br/>grid center, padding 12 px"]
    Fit["#stage-fit<br/>844 × 390 × --s"]
    Stage[".stage<br/>transform scale --s"]
    Content["Screen DOM<br/>logical 844 × 390"]

    Container --> Area
    Area --> Fit
    Fit --> Stage
    Stage --> Content
```

**Diagram sources**
- [shell.css:180-210](../../../../ui-prototype/css/shell.css#L180-L210)
- [shell.js:240-255](../../../../ui-prototype/js/shell.js#L240-L255)

**Section sources**
- [shell.js:240-255](../../../../ui-prototype/js/shell.js#L240-L255)
- [shell.css:180-210](../../../../ui-prototype/css/shell.css#L180-L210)

### Hash routing

Hash routing works alongside the manual trail stack:

| Operation | History method | Result |
|---|---|---|
| Open a new screen | `history.pushState` | Adds `#screenId` and keeps it as a navigable entry |
| Return through the trail | `history.replaceState` | Replaces the previous route entry without pushing |
| Unknown or invalid screen id | None | Warning plus a short toast; no hash change |
| Browser back/forward | Default browser handling | Changes `location.hash`; `defaultScreen()` decides whether the hash should drive the next boot |

`setHash()` compares the requested hash with `location.hash` first, avoiding unnecessary updates. It writes the expected hash into `expectedHash`, so stale operations can be ignored when the token has moved forward during a rapid sequence of navigations. If `pushState` or `replaceState` throws—for example under special protocols—the shell falls back to writing `location.hash` or `location.replace(hash)`.

**Section sources**
- [shell.js:320-345](../../../../ui-prototype/js/shell.js#L320-L345)
- [shell.js:380-400](../../../../ui-prototype/js/shell.js#L380-L400)

### Switcher layout and navigation tree

The switcher is entirely generated by `buildNav()`, which clears `navEl.textContent` and rebuilds every control element once after reading `Proto.groups`.

```mermaid
classDiagram
    class Switcher {
        +sw__brand "Lantern Order title and stage size"
        +sw__tabs role="tablist"
        +sw__panel[] per group
        +sw__screen[] per screen
        +sw__tool "Reset demo data"
        +sw__triggers visible per active screen
    }

    class Tab {
        +sw__tab role="tab"
        +data-group group key
        +aria-selected
        +aria-controls
        +sw__tab-id
        +sw__tab-name
        +sw__count
    }

    class Panel {
        +sw__panel role="tabpanel"
        +data-group group key
        +aria-labelledby
        +hidden until active
    }

    class ScreenButton {
        +sw__screen type="button"
        +data-screen screen id
        +aria-disabled for pending entries
        +aria-current when active
    }

    Switcher --> Tab : "contains"
    Switcher --> Panel : "contains"
    Panel --> ScreenButton : "contains"
    Tab --> Panel : "aria-controls"
```

**Diagram sources**
- [shell.js:85-175](../../../../ui-prototype/js/shell.js#L85-L175)
- [shell.css:55-170](../../../../ui-prototype/css/shell.css#L55-L170)

#### Full layout breakdown

| Region | Class | Generated or modified by | Responsibilities |
|---|---|---|---|
| Brand | `div.sw__brand` | `buildNav()` | Title and `UI prototype · 844×390` descriptor |
| Group tabs | `div.sw__tabs[role=tablist]` | `buildNav()` | One `button.sw__tab` per group |
| Group panel container | `div.sw__panels` | `buildNav()` | One `div.sw__panel[role=tabpanel]` per group |
| Per-screen buttons | `button.sw__screen` | `buildNav()` | Lists each screen entry, including the pending tag when `file` is missing |
| Demo triggers | `div.sw__triggers` | `renderTriggers()` | Optional list supplied by the active screen definition |
| Reset tool | `button.sw__tool` | `buildNav()` | Calls `Proto.state.reset()` and shows a toast |

#### Tab generation details

For every group:

- The tab label starts with the first character of the first screen id; if the group has no screens, it falls back to the group index plus one.
- The count label reports built-versus-declared screens, calculated by filtering screen entries whose `file` is truthy.
- Each tab gets `role="tab"`, `aria-controls` pointing at its panel id, and a click listener that activates the group.
- The panel gets `role="tabpanel"` and `aria-labelledby` pointing back at the tab id.

#### Per-screen button generation details

Every entry inside a group panel becomes a selectable button. The button includes:

1. The screen id label, colored with the sky accent.
2. The human-readable screen name.
3. A `span.sw__tag` with the text `pending` when `file` is missing.
4. `aria-disabled="true"` when there is no implementation file.
5. A click handler that calls `Proto.go(entry.id)`.

Pending buttons cannot activate their screen contents; the shell deliberately routes them through `show()`, which detects the absence of `file` and renders the pending frame instead.

#### Triggers area

`renderTriggers()` is called whenever a new screen is swapped in. If the entry's definition has a non-empty `triggers` array, the div receives a `span.sw__triggers-label` reading **Demo**, followed by one `button.sw__tool` per trigger. Click handlers wrap each trigger's `run()` function in a try/catch and log `Demo trigger "<label>" failed` when a demo action throws. If no triggers exist, the whole container stays hidden.

#### Role and ARIA maintenance

`syncNav()` keeps the selected tab visually and semantically correct:

| Aspect | Attribute or class | Maintained where |
|---|---|---|
| Selected group tab | `aria-selected="true"` | `syncNav()` sets it only on the currently active group tab |
| Non-selected group tabs | `aria-selected="false"` | `syncNav()` resets other tabs |
| Focusable tab | `tabIndex=0` | `syncNav()` on the active tab |
| Unfocusable tabs | `tabIndex=-1` | `syncNav()` on inactive tabs |
| Active group panel | hidden attribute removed | `syncNav()` by comparing `data-group` |
| Inactive panels | `hidden` added | `syncNav()` |
| Active screen button | `aria-current="true"` | `syncNav()` filters by `dataset.screen === activeId` |
| Other screen buttons | attribute removed | `syncNav()` |

**Section sources**
- [shell.js:85-220](../../../../ui-prototype/js/shell.js#L85-L220)
- [shell.css:55-170](../../../../ui-prototype/css/shell.css#L55-L170)

### Keyboard navigation

Navigation combines standard focus movement with explicit arrow-key behavior.

#### Reachability

Pressing **Tab** reaches any remaining focusable element on the active screen first, then continues into the switcher. Because `syncNav()` assigns `tabIndex=0` only to the selected tab and leaves panels focusable, switching groups shifts keyboard attention naturally within browser expectations.

#### Rail lists

Rail-style menus implement a focused-item model. Only the selected rail item participates in normal Tab traversal. Arrow keys, Home, and End move visual focus between peers without leaving the rail. Arrow Up/Down, Home, and End do not escape the rail list; Shift+Tab wraps from the first rail item to the last and Tab wraps from the last rail item to the first. This keeps a screen with a single rail logically navigable while keeping the full list reachable for power users.

#### Group tabs

Pressing ArrowRight, ArrowLeft, Home, or End while focus is inside the tablist moves focus horizontally:

- ArrowLeft and ArrowRight wrap around the end of the list.
- Home focuses the first tab.
- End focuses the last tab.
- Each move calls `activateGroup(group.key, true)`.

Activation performs three actions:

1. Update the internal `activeGroup`.
2. Call `syncNav()` so roles and styles match.
3. Select the first built screen in that group, unless the already-focused screen belongs to the same group.

#### Opening a screen

After reaching a screen button or triggering a tab activation:

- Press Enter or Space to run that button's click handler.
- The handler calls `Proto.go(screenId)`.
- If the screen has a `file`, the shell loads its script and stylesheet.
- If the file is present but `Proto.screen(id, def)` was never called, the pending frame includes a reason explaining the missing registration.
- If `mount()` succeeds, its returned cleanup function is stored and invoked when the screen leaves.
- If mounting throws, the error frame is shown instead.

#### Focus visibility

Inside the stage, any element receiving focus displays a 2 px solid outline using `var(--brand-sky)`, applied by `.stage :focus-visible`. Focus is restored to the stage itself after swapping screens, but only when the previously focused element belonged to the old screen DOM. This prevents accidental scrolling caused by programmatic focus changes.

A `sr-only` live region announces the new screen id and name; pending screens add ", pending" so screen-reader users know a screen is not implemented yet.

```mermaid
flowchart TD
    Key["Arrow or Enter event"]
    IsKey{"Supported navigation key?"}
    TabCheck{"Is rail-list item?"}
    ArrowKeys{"Left, Right, Up, Down, Home, End?"}
    OpenAction{"Enter or Space on sw__screen?"}
    GoCall["Proto.go(screenId)"]
    Pending{"screen entry.file missing?"}
    Mount{"mount() throws?"}
    Active{"screen def already mounted?"}

    Key --> IsKey
    IsKey -->|No| Ignore["Ignore key"]
    IsKey -->|Yes| TabCheck
    TabCheck -->|Yes| RailMove["Move rail focus"]
    TabCheck -->|No| OpenAction
    OpenAction -->|No| Ignore
    OpenAction -->|Yes| GoCall
    GoCall --> Pending
    Pending -->|Yes| PendingFrame["Render pending frame"]
    Pending -->|No| Mount
    Mount -->|Yes| ErrorFrame["Render error frame"]
    Mount -->|No| Active
    Active -->|Yes| RenderTriggers["Swap content and show demo triggers"]
    Active -->|No| RenderTriggers
```

**Diagram sources**
- [shell.js:175-220](../../../../ui-prototype/js/shell.js#L175-L220)
- [shell.js:260-345](../../../../ui-prototype/js/shell.js#L260-L345)
- [components.css:100-120](../../../../ui-prototype/css/components.css#L100-L120)

**Section sources**
- [shell.js:175-220](../../../../ui-prototype/js/shell.js#L175-L220)
- [shell.js:260-345](../../../../ui-prototype/js/shell.js#L260-L345)
- [shell.css:55-170](../../../../ui-prototype/css/shell.css#L55-L170)
- [components.css:100-120](../../../../ui-prototype/css/components.css#L100-L120)

### Asset loading

The shell avoids downloading screen code until the user actually asks for it. Both loaders cache their promises:

| Loader | Resource | Cache key | Failure treatment |
|---|---|---|---|
| `loadScript(src)` | `<script>` | full `src` | Rejects with an error containing the resource path |
| `loadStyle(href)` | `<link rel=stylesheet>` | full `href` | Logs a warning and resolves anyway so the screen can still mount without styles |

A failing stylesheet therefore renders the screen as unstyled rather than replacing it with an error frame. A failing script cannot reach the `Proto.screen(...)` call, so the resulting error message eventually becomes the pending frame reason.

The Promise is cached by its URL. Reloading the same screen twice reuses the same request, preventing duplicate `<script>` injection and avoiding repeated network traffic. The `token` counter ensures a newer navigation replaces an older result.

**Section sources**
- [shell.js:45-85](../../../../ui-prototype/js/shell.js#L45-L85)
- [shell.js:325-355](../../../../ui-prototype/js/shell.js#L325-L355)

### Pending screen frame

When a user navigates to a declared screen without a corresponding implementation file, `renderPending(entry, reason)` draws a diagnostic card rather than a blank space. It computes:

1. `folder = 'screens/' + entry.group + '/'`
2. `base = entry.file || entry.id.toLowerCase() + '-' + slug(entry.name)`

It then prints:

- `folder + base + '.js'`
- `folder + base + '.css'`
- `folder + 'index.js'`

These paths appear inside `<code>` elements so their spacing and font remain unchanged. When the failure reason is present, it is appended below the construction instructions as `pending__err`. This makes debugging fast: you immediately see which files are missing and how to declare the working screen.

The frame uses the generic pending container styling plus the dotted glass panel class (`c-panel--dots`), so its visual role is unmistakably informational and separate from gameplay UI.

**Section sources**
- [shell.js:255-275](../../../../ui-prototype/js/shell.js#L255-L275)

### Failed-mount error frame

`renderError(entry, err)` is used only after `entry.file` exists and `entry.def` exists. Its caller tries to invoke `entry.def.mount(screenEl)`. If that call throws:

1. An error message is logged as `Mounting <id> failed`.
2. `renderError()` fills `#stage-screen` with the `Screen failed to mount` heading.
3. The screen id and screen name appear as the subheading.
4. Either `err.message` or the exception value appears in the error paragraph.

Unlike the pending frame, the error frame carries a regular panel rather than the dotted panel. It deliberately does not continue execution: there is no opportunity to show demo triggers or restore normal screen state, because mount already failed.

**Section sources**
- [shell.js:276-290](../../../../ui-prototype/js/shell.js#L276-L290)

### Screen swap and cleanup flow

```mermaid
sequenceDiagram
    participant Caller as "Proto.go(id)"
    participant Show as "show(id)"
    participant Load as "Promise.all(files)"
    participant Swap as "swap(reason)"
    participant Old as "previous current"
    participant Stage as "stage-screen"
    participant New as "new entry.def"

    Caller->>Show: id plus push flag
    Show->>Show: update activeId and activeGroup
    Show->>Show: syncNav() and setHash()
    alt has file
        Show->>Load: script and style
        Load-->>Show: resolved or rejected
    else no file
        Load-->>Show: already resolved
    end
    Show->>Swap: pass files promise and optional reason
    Swap->>Old: unmount() then cleanup()
    Swap->>Stage: replace className and data-screen
    alt missing file
        Swap->>Stage: renderPending(entry)
    else script loaded but no def
        Swap->>Stage: renderPending(entry, reason)
    else def.mount throws
        Swap->>Stage: renderError(entry, err)
    else mount succeeded
        Swap->>New: store returned cleanup
    end
    Swap->>Stage: renderTriggers(entry)
    Swap->>Stage: restore focus if needed
```

**Diagram sources**
- [shell.js:255-365](../../../../ui-prototype/js/shell.js#L255-L365)

**Section sources**
- [shell.js:255-365](../../../../ui-prototype/js/shell.js#L255-L365)

### Group declarations and sample definitions

Each group declaration is small and declarative. The Core loop group declares five built screens, the Economy group declares four built screens, and the third and fourth group index files declare the Combat and Social groups. All 18 screens are currently built.

| Group key | Label | Built-screen decision rule |
|---|---|---|
| `core` | Core loop | Five built screens |
| `economy` | Economy | Four built screens |
| `combat` | Combat | Declared by the third group `index.js` |
| `social` | Social | Declared by the fourth group `index.js` |

A group with more declared entries than built entries shows a fraction like `3/5` on its tab. A pending screen button remains disabled and still opens the pending frame when clicked.

**Section sources**
- [core-index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)
- [economy-index.js:1-14](../../../../ui-prototype/screens/economy/index.js#L1-L14)

## Dependency Analysis

```mermaid
graph TB
    Core["core.js"]
    Shell["shell.js"]
    Components["components.js"]
    State["state.js"]
    Index["index.html"]
    GroupA["screens/core/index.js"]
    GroupB["screens/economy/index.js"]
    GroupC["screens/combat/index.js"]
    GroupD["screens/social/index.js"]

    Index --> Core
    Index --> State
    Index --> Components
    Index --> Shell
    Index --> GroupA
    Index --> GroupB
    Index --> GroupC
    Index --> GroupD

    Core --> State
    Shell --> Core
    Shell --> State
    Components --> State
```

The dependency graph is shallow and intentionally free of cycles:

| Module | Imports indirectly from | Provides | Consumed by |
|---|---|---|---|
| `core.js` | none beyond `window` | `Proto.group`, `Proto.screen`, formatting and escaping, reduced-motion check | `shell.js`, `components.js`, every `screens/*/index.js` |
| `shell.js` | `core.js`, `state.js` | Routing, scaling, switcher, asset loader, pending/error frames, public API | Loaded last in `index.html`; consumed by screens via `Proto.go`, `Proto.back`, `Proto.toast` |
| `components.js` | `core.js`, `state.js` | Currency bar, ring gauge, compass, sheet focus generator, art markup helpers | Consumed by individual screens |
| Group `index.js` files | `core.js` | `Proto.group()` declarations | `shell.js`, read during `buildNav()` |

Because every module is classic script, `document.currentScript` resolves to the module whose file is being evaluated, making the base-path strategy reliable. No import graph is analyzed ahead of time, so circular imports cannot accidentally form at load time.

**Diagram sources**
- [index.html:24-38](../../../../ui-prototype/index.html#L24-L38)
- [core.js:1-93](../../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-60](../../../../ui-prototype/js/shell.js#L1-L60)
- [components.js:1-40](../../../../ui-prototype/js/components.js#L1-L40)

**Section sources**
- [index.html:1-38](../../../../ui-prototype/index.html#L1-L38)
- [core.js:1-93](../../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-60](../../../../ui-prototype/js/shell.js#L1-L60)
- [components.js:1-40](../../../../ui-prototype/js/components.js#L1-L40)

## Performance Considerations

- **On-demand loading:** Screen JavaScript and CSS are fetched only when first opened, so opening a fresh prototype does not download all 18 screens.
- **Request caching:** The asset cache stores one Promise per URL. Reopening a screen does not reload resources.
- **Scale clamping:** Scale is clamped between `0.25` and `3`. This prevents extremely large or tiny transforms from degrading text rendering or creating unusable touch targets.
- **Transform scaling:** The stage uses CSS transform scale rather than changing element dimensions. The browser can composite the scaled layer without resizing layout geometry.
- **Stale-result guard:** The incrementing `token` skips results belonging to an earlier navigation when several screens are activated rapidly.
- **Cleanup on unmount:** A screen's returned cleanup function runs before the next screen occupies the same DOM node, reducing timers and subscriptions.
- **Reduced motion:** Motion-related animations consult `Proto.reducedMotion()` and the token/CSS variables, reducing CPU cost on systems asking for less motion.
- **No preloading:** Components such as `Proto.art` generate markup pointing at assets but do not preload images. Assets are referenced from `assets/art/web/` through URLs derived relative to `index.html`, preserving `file://` operation.

[No sources needed since this section provides general optimization guidance]

## Troubleshooting Guide

### Blank frame after clicking a screen

A completely empty stage almost always means the main screen script failed to load before `show()` completed. Inspect the browser console for:

- A warning such as `Could not load <path> - the screen will render unstyled`.
- A rejection message beginning with `Could not load <path>`.

These come from the stylesheet and script error handlers. A stylesheet error still resolves its promise, so a missing CSS file usually yields an unstyled screen rather than a blank one. A missing script, by contrast, cannot execute the body that registers the screen.

Workaround steps:

1. Confirm the filename matches the exact `file` value declared in the group `index.js`.
2. Verify the file sits in `screens/<group>/`.
3. Check the URL shown in the console; it should begin with the base derived from the running `js/shell.js`.
4. If opening over `file://`, ensure relative resource paths inside the screen do not depend on a parent directory resolution that differs between your file manager and a web server.

**Section sources**
- [shell.js:45-85](../../../../ui-prototype/js/shell.js#L45-L85)
- [shell.js:325-355](../../../../ui-prototype/js/shell.js#L325-L355)

### Missing screen implementation

Navigate to a screen whose declaration lacks `file`, or whose file exists but did not call `Proto.screen(id, def)`. The stage shows the `Pending screen` frame and prints:

- The required `.js` path under `screens/<group>/`.
- The required `.css` path under `screens/<group>/`.
- The `index.js` line where `file:` should be assigned.

If the screen file loaded but the registration never ran, the reason inside the frame reads something like: *"The script loaded but never called Proto.screen(\"<id>\")."* Common causes are:

- The file was added to the group index but the screen implementation file does not exist.
- The screen file executed an early `return` before reaching `Proto.screen(...)`.
- The screen file is loaded by another mechanism, so its `Proto.screen(...)` call is not attributed to the shell's expected load.
- A `try/catch` around the script swallowed the actual error.

Fix the declaration or implementation so the id is unique, the file exists, and `Proto.screen(id, def)` executes synchronously or at least before the next navigation completes.

**Section sources**
- [shell.js:255-290](../../../../ui-prototype/js/shell.js#L255-L290)
- [core.js:60-75](../../../../ui-prototype/js/core.js#L60-L75)

### Screen fails to mount

When `entry.def.mount(screenEl)` throws, the shell logs `Mounting <id> failed` and shows the `Screen failed to mount` frame. Unlike the pending frame, this is not a missing-file complaint; it is a runtime exception thrown by the screen's own initialization code.

Diagnosis steps:

1. Locate the exception in the console stack trace.
2. Confirm the id passed to `Proto.screen(...)` matches the group index declaration exactly.
3. Confirm the CSS file is present; otherwise component classes may not style as expected and selectors could fail during DOM setup.
4. Ensure `root.querySelector(...)` calls match elements actually injected into `root`.
5. Verify returned cleanup functions are either `undefined` or a callable function.

**Section sources**
- [shell.js:340-360](../../../../ui-prototype/js/shell.js#L340-L360)

### Stale demo data restored by Reset

The reset button calls `Proto.state.reset()` and then announces success through `Proto.toast('Demo data reset')`. Any demo data altered from the switcher trigger buttons is cleared on refresh because all state is in memory. Use Reset when:

- You want to return a screen with multiple state-dependent branches to its initial condition.
- You edited state directly in the console and need a clean snapshot.
- A currency pill, tracked quest, waypoint, or inbox state no longer matches what you expect.
- Multiple screens share state through `Proto.state.subscribe(...)` and one side changed a value unexpectedly.

Reset does not reload the page, so previously loaded screen scripts remain cached. It resets only in-memory shared state.

**Section sources**
- [shell.js:170-185](../../../../ui-prototype/js/shell.js#L170-L185)
- [README.md:40-120](../../../../ui-prototype/README.md#L40-L120)

### Unexpected default screen

If the prototype opens to a screen different from what you expect, remember that `defaultScreen()`:

1. Returns the hash screen id only if it already exists in `Proto.screens`.
2. Returns the first built screen found while iterating groups in declaration order.
3. Falls back to the very first screen entry in the first group.
4. Returns `null` when there are no groups or no screens.

An explicit `?scale=` query parameter does not affect default-screen selection; it only forces the render scale. To open a specific screen reliably, append its hash: `index.html#A1`, `index.html#B2`, and so on.

**Section sources**
- [shell.js:380-400](../../../../ui-prototype/js/shell.js#L380-L400)

### Keyboard focus behaves incorrectly

Focus issues usually reduce to one of three problems:

| Symptom | Likely cause | Fix |
|---|---|---|
| Tabs cannot be reached | Incorrect `role` or misplaced `tabIndex` | Keep `role="tablist"` on the tabs container and let `syncNav()` manage `tabIndex` |
| Arrow keys move nothing | Event target is not inside `sw__tabs` | Ensure the handler reads tabs from `tabsEl.querySelectorAll('[role="tab"]')` |
| Screen is lost after going back | Cleanup removed focusable descendants before `focusWasInside` was recorded | Record whether focus was inside the stage *before* unmounting, then restore focus afterward |
| Ring around unexpected elements | Focus-visible rule scoped too broadly | Keep the 2 px ring under `.stage :focus-visible` |

`Proto.bindSheet(sheet, close)` handles modal sheets differently: it traps Tab within the sheet, supports Escape to close, and restores the previously focused element on cleanup. If a modal overlay captures focus permanently, confirm it returns the teardown function and that it ran when the screen unmounted.

**Section sources**
- [shell.js:175-220](../../../../ui-prototype/js/shell.js#L175-L220)
- [components.js:140-200](../../../../ui-prototype/js/components.js#L140-L200)
- [components.css:100-120](../../../../ui-prototype/css/components.css#L100-L120)

## Conclusion

The Lantern Order UI prototype achieves its goals through a deliberately minimal design: a single global registry, declarative group indices, on-demand asset loading, and a shell that turns those inputs into a fully keyboard-accessible switcher. The 844 × 390 stage scales cleanly without scrollbars, and both `file://` and HTTP-server launches work because path resolution is anchored to the currently executing script.

Navigation depends on a predictable contract:

- Declare the screen with `Proto.group(...)` and `file`.
- Implement the screen with `Proto.screen(id, def)`.
- Call `Proto.go(id)` to open it.

Errors and incompleteness are surfaced explicitly rather than left as blank pages. A missing implementation produces the `Pending screen` frame with exact file paths. A loading failure records the failing resource in the console and the pending reason. A runtime failure during mount produces the distinct `Screen failed to mount` frame. Shared state is centralized, and the Reset button provides a deterministic starting point without requiring a hard page reload.