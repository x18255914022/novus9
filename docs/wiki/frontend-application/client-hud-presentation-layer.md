---
title: "HUD, Navigation & Presentation Layer"
source: qoder-repowiki
slug: "client-hud-presentation-layer"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "frontend-application"
---
# HUD, Navigation & Presentation Layer

<cite>
**Referenced Files in This Document**
- [main.ts](../../../apps/client/src/main.ts)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [tabs.ts](../../../apps/client/src/ui/tabs.ts)
- [layout.ts](../../../apps/client/src/ui/layout.ts)
- [toast.ts](../../../apps/client/src/ui/toast.ts)
- [format.ts](../../../apps/client/src/ui/format.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [baseScene.ts](../../../apps/client/src/ui/baseScene.ts)
- [DESIGN.md](../../../DESIGN.md)
- [hud.test.ts](../../../apps/client/test/hud.test.ts)
- [screens.test.ts](../../../apps/client/test/screens.test.ts)
- [format.test.ts](../../../apps/client/test/format.test.ts)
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
This document describes Novus-9's interactive DOM overlay: the HUD panels shown over the Phaser canvas, the tab navigation state machine that owns the Mine / Base / Drill / Communication / Profile screens plus the full-screen Desant bridge, and the rendering pipeline that keeps both layers aligned. Every interactive element is a plain HTML template mounted into a single `root` element; no component framework is used. Reactivity is achieved by subscribing to the singleton store so that HUD re-renders on every player-state change, while screen content is refreshed selectively through `renderScreen`, which refetches remote-only data and rebinds listeners.

The overlay consists of two sibling DOM subtrees rooted under `#ui`: the HUD (always visible) and the navigation panel (hidden until a non-Mine tab opens). Phaser renders its canvas as an absolute child of `#game`; CSS ensures the `#ui` layer sits above the canvas with `z-index: 1`, because otherwise Phaser appending the canvas element last would draw it on top of all UI. The HUD itself owns none of this — it only knows about energy, quota rows, the auto-tap status, the radar row, the "receive drill" call-to-action, and the storage-full warning. All of those are pure string templates composed from `store.player`.

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [styles.css:1-131](../../../apps/client/src/styles.css#L1-L131)
- [DESIGN.md:264-290](../../../DESIGN.md#L264-L290)

## Project Structure
The overlay lives entirely under `apps/client/src/ui/` and is wired from `main.ts`. The layout contract between the DOM overlay and the Phaser canvas is published through `layout.ts`, while tokenized naming conventions live in `styles.css` and the design manifest `DESIGN.md`.

```mermaid
graph TB
    Main["main.ts<br/>boot + enter"] --> Store["store.ts<br/>Store singleton"]
    Main --> HUD[\"ui/hud.ts<br/>renderHud\"]
    Main --> Nav[\"ui/nav.ts<br/>mountScreens\"]
    Nav --> Screens["ui/screens.ts<br/>html + renderScreen"]
    Screens --> Tabs["ui/tabs.ts<br/>TABS constants"]
    HUD --> Format["ui/format.ts"]
    HUD --> Layout["ui/layout.ts"]
    Nav --> Format
    Screens --> Format
    Screens --> Toast["ui/toast.ts"]
    Nav --> Toast
    Main --> Platform["platform.ts<br/>detect()"]
    Styles["styles.css"] --- HUD
    Styles --- Screens
    Design["DESIGN.md"] --- Styles
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-149](../../../apps/client/src/store.ts#L1-L149)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [screens.ts:1-800](../../../apps/client/src/ui/screens.ts#L1-L800)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [toast.ts:1-28](../../../apps/client/src/ui/toast.ts#L1-L28)
- [styles.css:1-131](../../../apps/client/src/styles.css#L1-L131)
- [DESIGN.md:1-507](../../../DESIGN.md#L1-L507)

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-149](../../../apps/client/src/store.ts#L1-L149)
- [styles.css:1-131](../../../apps/client/src/styles.css#L1-L131)
- [DESIGN.md:1-507](../../../DESIGN.md#L1-L507)

## Core Components

### `hud.ts` — Panel Mounting and Lifecycle
`hud.ts` owns the HUD subtree. It does not receive props from any parent; instead it reads `store.player` synchronously at the top of `renderHud(root)` and returns early when the player is absent. It computes the effective ore level from `player.drill + 1`, whether storage is full, the per-color quota progress, and the auto-tap status, then builds the entire subtree via `innerHTML`. Each quota row embeds the ore icon, the localised color name, and an inline-styled `<i>` inside `<i class="bar">` whose `width` is `(have / need) * 100` — matching `{components.progress-bar}` in the design manifest. After building the DOM it attaches click handlers only to elements matching `[data-action]` (radar, desant, receive), and finally calls `publishFreeArea(root)` so the canvas layer learns where the HUD begins and ends.

Responsibilities rendered here:
- Chip-war countdown button (`data-action="desant"`) dispatching `novus:open` with `detail: 'desant'`.
- Energy line showing `formatNumber(player.energy)` over `energyCapacity(player)`.
- Storage line showing `storageUsed(player)` over `storageCapacity(player)`.
- Hint banner visible while `minedTotal < 5`, which disappears automatically on next render.
- Quota title containing `levelBadge(level)` and `autoTapMark(player)`.
- One `.quota-row` per color produced by `quotaProgress`.
- `.drill-ready` button when `player.pendingDrill > player.drill`.
- Warning banner when storage is full.
- Auto-tap and auto-scan badges.

Note that the chip-war timer interval is owned by `main.ts` (it updates `chipwar-timer` text once per second), while `setNextChipWar(at)` mutates the module-level `nextChipWarAt` cache that `hud.ts` formats into the label. The radar click handler additionally plays a success sound and emits a toast keyed by the vein type — big veins get an `'ok'` toast, colored veins get the colour name, and plain veins emit a neutral `'info'` toast.

**Section sources**
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)

### `tabs.ts` — Tab Descriptor Registry
`t TABS` is the single source of tab metadata and is used both to render nav buttons and as the domain type for `TabId`. The array has five entries: Mine, Base, Drill, Communication, and Profile. `TabId` extends the table id set with `'desant'`, which is pushed by the Desant screen back onto the profile rather than being listed in the permanent nav bar. Pure helper maps — `STRUCTURE_NAMES`, `STRUCTURE_HINT`, `ENHANCER_NAMES`, `COMMAND_KIND_NAMES` — are consumed by both HUD and screens so they never hard-code labels. `factionName`, `factionWeapons`, and `structureList` expose current view data without mutating state.

Because `TABS` is imported by `nav.ts`, adding a new tab requires a single line in this file plus wiring elsewhere — but note that the active-tab highlight logic in `nav.ts` explicitly special-cases `desant`, so ad-hoc destinations must be accounted for there too.

**Section sources**
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)

### `screens.ts` — Full-Screen View Rendering
`screens.ts` exports two entry points: `html(player, tab, extra)` returns pure markup for each tab using the same card/row class grammar as `styles.css`, and `renderScreen(tab, root)` is the async route entry. `renderScreen` first guards on `store.player` and the `mine` tab, increments a module-level `renderSeq` counter, and immediately clears `root.innerHTML` to a loading placeholder whenever the target tab changed — this prevents stale content from leaking beneath a newer screen while the response travels. It then conditionally fetches remote-only data into `extra`: `/api/faction` for Profile and Desant, `/api/season` for Base, `/api/commands` for Communication, and Desant-specific endpoints when the season is past pending. A staleness check `if (seq !== renderSeq) return` guarantees an outdated HTTP answer never overwrites newer content. Finally it rebuilds markup with `html(store.player ?? player, tab, extra)`, preserves the base-scene canvas across rebinds, restores `scrollTop`, and calls `bind(root, tab)`.

Scroll-position preservation is deliberate: `renderScreen` captures `const scrollTop = root.scrollTop` **before** replacing `root.innerHTML` with rebuilt markup, then assigns `root.scrollTop = scrollTop` **after** the new node tree exists and before `bind()` runs. This means background polling and other store-driven re-render paths no longer jump the player back to the top of the Base screen — a regression that was observed during automatic state updates while the user was reading further down the sheet. The same block also saves the previous `#base-canvas` node and re-inserts it after the rebuild so the Phaser animation loop stays uninterrupted.

The `bind(root, tab)` function installs event listeners for every action surface: upgrades, processor branch upgrades, daily claims, auto-mode toggles, smelt, radar upgrades, sub-tabs, sheet close, process/smelt selections, equip/unequip/merge, command accept/claim, weapon buy, and the desant/back buttons. Actions go through a shared `act(path, body, done?)` helper that wraps `store.run(...)`, shows error toasts, and always calls `rerender()` on success or failure so the UI stays consistent even when a server-side toggle rejects.

```mermaid
flowchart TD
    Start(["renderScreen(tab, root)"]) --> Player{"store.player exists?"}
    Player -->|No| Exit([Return])
    Player --> Inc["++renderSeq"]
    Inc --> Changed{"root.dataset.tab != tab?"}
    Changed -->|Yes| Clear["Clear innerHTML to loader<br/>set root.dataset.tab"]
    Changed -->|No| Fetch
    Clear --> Fetch["Fetch remote-only extra data"]
    Fetch --> Stale{"seq == renderSeq?"}
    Stale -->|No| Exit
    Stale --> Capture["Capture scrollTop before<br/>rebuilding markup"]
    Capture --> Rebuild["Rebuild markup via html()<br/>restore base-scene canvas<br/>restore scrollTop"]
    Rebuild --> Bind["bind(root, tab)"]
    Bind --> Exit
```

**Diagram sources**
- [screens.ts:578-645](../../../apps/client/src/ui/screens.ts#L578-L645)
- [screens.ts:617-800](../../../apps/client/src/ui/screens.ts#L617-L800)

**Section sources**
- [screens.ts:1-800](../../../apps/client/src/ui/screens.ts#L1-L800)

### `nav.ts` — Top-Level Navigation State and Active Tab
`nav.ts` owns the panel/container DOM and the persistent bottom nav. `mountScreens(root)` appends a `.panel` and a `.nav` container, renders one `<button data-tab="...">` per entry in `TABS`, registers a click listener on each, and subscribes to the global `novus:open` event (dispatched by HUD and screens) so both can push a tab onto the stack. It maintains `current: TabId = 'mine'` as the sole source of truth.

The `open(tab)` closure performs the full transition: writes `current`, highlights the right button (special-casing `desant → profile`), sets the faction background image for Base only, hides the panel for Mine, adds `.open` for other tabs, and awaits `renderScreen(tab, panel)`. Global listeners refresh the open screen when `LIVE_EVENT` fires (Котёл/ranking changes) and when the store emits a refresh/flush update — these are debounced via a microtask guard so rapid bursts do not re-render repeatedly. An exception is made for an open `select` inside the panel to avoid collapsing a list while the background redraw runs.

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)

### `layout.ts` — Flex/Grid Utility Functions for Responsive Panels
`layout.ts` provides the measurement contract between the DOM overlay and the Phaser canvas. `freeArea()` returns the currently measured gap between the top chips and the quota block, defaulting to 64 px top and 70% of the viewport height bottom. `measure(element)` uses `getBoundingClientRect()` on `.hud-top` and `.hud-quota` respectively. `publishFreeArea(element)` dispatches a `novus:layout` custom event only when the measured gap actually changed (tolerance ±1 px), which avoids redundant work on every store subscription. A window `resize` handler re-measures and republishes when the panel is still connected, keeping the canvas scene layout in sync when the viewport changes without re-rendering the HUD.

The exported interface is deliberately minimal — just `{ top, bottom }` — so consumers such as the base-scene renderer can use it without importing the whole UI tree.

**Section sources**
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)

### `toast.ts` — Transient Feedback Popups
`toast.ts` renders a single floating status bubble above the navigation. `mountToast(root)` creates the element with role `status`, sets `data-kind='info'`, and appends it to the same root used by the screens. `showToast(message, kind)` writes the message, switches the `data-kind` attribute, adds `.open`, plays the matching audio cue for `ok`/`error` (skipped for neutral `info`), and clears any existing timeout before starting a new 4-second dismissal. Because it mutates the same singleton node, concurrent toasts overwrite each other rather than stacking — a deliberate trade-off to keep the overlay uncluttered on small screens.

**Section sources**
- [toast.ts:1-28](../../../apps/client/src/ui/toast.ts#L1-L28)

### `format.ts` — Number/Currency/Energy Formatting Helpers
`format.ts` is the only place formatting rules are centralised, and every HUD widget goes through it.

- `formatNumber(value)` — three-way thresholding: ≥ 1 000 000 displays as X.X млн, ≥ 10 000 as X.X тыс, everything else as a floored integer. The boundary at 999 999 rounds up to 1.0 млн to avoid the visual stutter described in the tests.
- `formatTime(ms)` — zero-padded `HH:MM:SS`, clamped to ≥ 0.
- `formatClock(ms)` — prefix of `formatTime` truncated to 5 characters, used for compact chips where column width must not jitter.
- `formatDuration(ms)` — human-readable durations `"2 д 3 ч"` / `"1 ч 12 мин"` / `"15 мин"` / `"42 с"`, also clamped to ≥ 0.
- `COLOR_NAMES` — localised ore color names consumed everywhere quota bars and toast messages render.
- `levelBadge(level)` — a span with `lvl lvl-{N}` and the Roman numeral, falling back to the digit beyond V.
- `escapeHtml(text)` — escapes `& < > " '` against a fixed map, used for user-provided display names.
- `errorText(error)` — translates API error codes and HTTP statuses into player-facing Russian strings (not enough energy, max veins, no free spot, session expired, deposit window closed, throttling, server unavailable).

**Section sources**
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [format.test.ts:1-39](../../../apps/client/test/format.test.ts#L1-L39)

## Architecture Overview
The overlay is two sibling DOM subtrees rooted under `#ui`: the HUD (always present, drawn above the canvas because `#ui { z-index: 1 }`) and the navigation panel (hidden until a non-Mine tab opens). Phaser's canvas is an absolute child of `#game`; CSS comment documentation explicitly notes that without the explicit `z-index` on `#ui`, the interface would fall below the canvas because Phaser appends the canvas element last.

```mermaid
sequenceDiagram
    participant Boot as "main.ts boot()"
    participant API as "/api/auth"
    participant Store as "store.ts"
    participant Game as "Phaser.Game"
    participant HUD as "hud.ts"
    participant Nav as "nav.ts"

    Boot->>API: POST auth(payload)
    API-->>Boot: { token, player }
    Boot->>Store: setPlayer(player)
    Store-->>HUD: subscribe(callback) fires
    Boot->>Store: refresh()
    Store->>API: GET /api/state
    API-->>Store: player
    Store->>HUD: setPlayer fires again
    Boot->>Game: new Phaser.Game({ scale mode RESIZE })
    Boot->>Nav: mountScreens(ui)
    Nav->>HUD: publishFreeArea after first render
    Note over HUD,Nav: Both subtrees share #ui with z-index 1 over the canvas
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-149](../../../apps/client/src/store.ts#L1-L149)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [styles.css:1-131](../../../apps/client/src/styles.css#L1-L131)

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [styles.css:1-131](../../../apps/client/src/styles.css#L1-L131)
- [DESIGN.md:264-290](../../../DESIGN.md#L264-L290)

## Detailed Component Analysis

### Imperative Mounting Pattern
`main.ts` is the single mount point. `boot()` calls `enter(data)` after a successful `POST /api/auth`. `enter(data)` calls `setToken`, `store.setPlayer(player)`, then `await store.refresh().catch(...)` and only then calls `startGame()`. `startGame()` empties `#ui`, creates the HUD div, appends it, calls `mountScreens(ui)`, subscribes `store.subscribe(renderHud)`, does one initial `renderHud(hud)`, and finally constructs the Phaser game with `scale.mode RESIZE` and `input.windowEvents: false` (so tapping a HUD button does not also tap a vein hidden behind the panel).

This ordering matters: the store subscription and the first render both happen before the canvas exists, so `renderHud` receives a fully populated DOM node and can safely measure `.hud-top` / `.hud-quota` during its first run. The HUD is subscribed to the store directly, so every future `store.setPlayer(drops)` from remote sync, action results, or simulated taps triggers a complete DOM subtree rebuild. Screens are different — `renderScreen` is called imperatively by `nav.open()` or by the store's refresh flush callback, and it carefully coalesces repeated calls through the `scheduled` flag plus `queueMicrotask`.

```mermaid
sequenceDiagram
    participant User as "User / App"
    participant Main as "main.ts"
    participant Store as "store.ts"
    participant HUD as "hud.ts"
    participant Nav as "nav.ts"

    User->>Main: enter(data)
    Main->>Store: setPlayer(player)
    Store->>HUD: invoke all listeners
    Main->>Store: refresh()
    Store->>HUD: invoke all listeners
    Main->>Main: startGame()
    Main->>Main: mountScreens(ui)
    Main->>HUD: subscribe(renderHud)
    Main->>HUD: renderHud(hud)
    HUD->>Layout: publishFreeArea(hud)
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-149](../../../apps/client/src/store.ts#L1-L149)

### Relationship Between Tabs and Screens
Selecting a tab pushes a screen onto the implicit stack; pressing Back pops it. The mechanism is an event bus built from two CustomEvents:

- **Push:** HUD's desant button and the Desant screen's back button both dispatch `novus:open` with `detail: 'desant'` or `detail: 'profile'`. `nav.ts` listens for this globally and routes it through `open(tab)`.
- **Active highlighting:** when the requested tab is `desant`, `nav.ts` applies `.active` to the `profile` button instead, so the user sees that Profile is "selected" while Desant overlays it. When returning to `profile`, the same rule keeps the profile button highlighted.
- **Mine is passive:** when `tab === 'mine'`, `open()` removes `.open` from the panel and returns without fetching or rebinding, so the Mine view is always the default.
- **Backgrounds:** for `base`, `nav.ts` sets `panel.style.backgroundImage` from the stored faction asset; for every other tab the background is cleared to the panel's flat color.

On the screen side, `screens.ts` binds both `data-action="desant"` and `data-action="back"` to dispatch `novus:open` with the correct target. There is no explicit navigation history list — the "stack" is represented purely by the two possible values `'desant'` and `'profile'`. Any future deeper nesting must preserve this convention: push targets should dispatch `novus:open` so `nav.ts` can handle them uniformly.

```mermaid
stateDiagram-v2
    [*] --> Mine
    Mine --> Base : "user clicks Base"
    Mine --> Drill : "user clicks Drill"
    Mine --> Comm : "user clicks Comm"
    Mine --> Profile : "user clicks Profile"
    Profile --> Desant : "novus:open 'desant'"
    Desant --> Profile : "novus:open 'profile' (back)"
    Base --> Mine : "user clicks Mine"
    Drill --> Mine : "user clicks Mine"
    Comm --> Mine : "user clicks Mine"
    Profile --> Mine : "user clicks Mine"
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [screens.ts:617-800](../../../apps/client/src/ui/screens.ts#L617-L800)

### Reactive Re-render Model
There are three distinct reactive channels, and understanding which one fires depends on the widget:

1. **Every store write → full HUD rebuild.** `store.subscribe(renderHud)` means HUD is rebuilt on *every* `setPlayer` call, including intermediate states from large batch actions. This is safe because the whole subtree is replaced via `innerHTML`, but it is also the reason `hud.ts` caches derived values locally rather than calling expensive helpers lazily.
2. **Store refresh/flush → debounced screen re-render.** `nav.ts` subscribes with a `scheduled` flag that guards the current tab (never Mine, since Mine is not backed by a screen) and deduplicates within a microtask. It also checks `document.activeElement` against an open `<select>` inside the panel, refusing to collapse a user-held dropdown while background rebind fires.
3. **Live WebSocket → immediate screen re-render.** A separate `LIVE_EVENT` listener calls `renderScreen(current, panel)` directly, bypassing the store path, so Котёл и ranking updates reach the user as soon as the server broadcasts them.

```mermaid
flowchart TD
    Write(["store.write"]) --> Route{"source == refresh || flush?"}
    Route -->|No| Ignore([Ignore for screens])
    Route -->|Yes| Mine{"current == 'mine'?"}
    Mine -->|Yes| Ignore
    Mine -->|No| Sched{"already scheduled?"}
    Sched -->|Yes| Ignore
    Sched -->|No| Micro["queueMicrotask"]
    Micro --> Active{"open select inside panel?"}
    Active -->|Yes| Ignore
    Active -->|No| Render(["renderScreen(current, panel)"])
    Live(["LIVE_EVENT"]) --> Render
```

**Diagram sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)

### Complete End-to-End Example: Adding a New Screen/Tab
Adding a navigable screen touches four files. Follow the steps in order, because each step imports the previous one.

**Step 1 — Register the tab descriptor in `tabs.ts`.** Add a new object to the `TABS` array with a unique `id` and human-visible `label`. If the screen needs labelled resources (structures, commands, enhancers), add entries to the corresponding maps (`STRUCTURE_NAMES`, `STRUCTURE_HINT`, `ENHANCER_NAMES`, `COMMAND_KIND_NAMES`). Remember that `TabId` is inferred from the array literal, so TypeScript will reject callers if you forget to register the id.

**Step 2 — Provide the markup factory in `screens.ts`.** Extend the `html(player, tab, extra)` switch so that the new `tab` value produces a valid subtree using the existing card/row class grammar. Any remote-only data must be fetched inside `renderScreen` and attached to the `extra` object; the staleness guard `if (seq !== renderSeq) return` makes sure a late response is ignored once the tab has moved on.

**Step 3 — Wire the button in `nav.ts`.** Import the new id (via the expanded `TabId` union if needed) and, if the destination is a temporary overlay like Desant, special-case it in the `open(tab)` active-highlighting block so the originating tab stays highlighted. If the screen needs to appear with the panel open, remove the `if (tab === 'mine') return` shortcut in `open`.

**Step 4 — Expose data through store subscriptions.** If the screen depends on fields that are supplied by remote-only endpoints, call `store.fetchState('GET', '/api/...')` inside `renderScreen` and merge results into `extra`. For fields already present in `store.player`, rely on the automatic store-driven re-render; for volatile metrics broadcast over WebSockets, rely on the `LIVE_EVENT` listener.

A concrete reference for the resulting shape: the existing Desant flow is the closest analogue to a "pushed screen" that is not in the permanent nav bar. Its markup comes from `html(...)` with `tab === 'desant'`, its backing data is merged from `/api/season` and `/api/desant`, and its back action dispatches `novus:open` with `detail: 'profile'`.

```mermaid
flowchart TD
    A["1. Add entry to TABS in tabs.ts"] --> B["2. Add branch to html()/bind() in screens.ts"]
    B --> C["3. Import id in nav.ts and wire open()"]
    C --> D["4. Fetch remote data via store.fetchState in renderScreen()"]
    D --> E["5. Tests assert markup fragments in screens.test.ts"]
```

[No sources needed since this diagram shows procedural guidance, not actual code structure]

**Section sources**
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [screens.ts:1-800](../../../apps/client/src/ui/screens.ts#L1-L800)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [screens.test.ts:1-200](../../../apps/client/test/screens.test.ts#L1-L200)

### Accessibility Guidance
Several accessibility concerns are baked into the current implementation; these must be respected when adding widgets.

- **Keyboard focus order for panels.** `publishFreeArea` measures only geometry; it does not participate in tab order. Users navigate into a panel by moving focus with Tab from whatever the document contained before mounting. Buttons carry semantic `class="c-btn"` tokens and meaningful `data-*` payloads; any new control should follow that convention. The HUD's hint/battery rows are pure presentation, so no roles are assigned to them.
- **Screen-reader roles for toasts.** `toast.ts` sets `role="status"` on the toast element, which is correct for transient announcements; avoid removing or downgrading it when wrapping toast output in additional wrappers.
- **ARIA state for tabs.** The internal sub-tabs in the Base screen correctly pass `aria-pressed="${active === 'scene'}"`. The top-level nav buttons, however, currently apply only the `.active` class and do **not** emit `aria-current="page"` on the active button — the design manifest lists this as an outstanding improvement. Any new top-level tab must therefore copy the correct pattern if parity is desired, or acknowledge the gap deliberately.
- **Form controls inside screens.** Selects used for processor/smelt levels must retain their `id` and `value` attributes exactly as `bind()` expects, because `bind()` locates them by selector and reads `.value` directly. Changing ids in `html()` without updating the selectors in `bind()` silently breaks the auto-sync.
- **Focus preservation across rebind.** `bind()` reattaches listeners on every `renderScreen`, so handlers must be stable (no inline closures capturing stale variables) — all references go through `root.querySelector` lookups inside the handler body.

**Section sources**
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [toast.ts:1-28](../../../apps/client/src/ui/toast.ts#L1-L28)
- [screens.ts:617-800](../../../apps/client/src/ui/screens.ts#L617-L800)
- [DESIGN.md:264-290](../../../DESIGN.md#L264-L290)

### Responsive Layout Behavior for Narrow VK/Telegram Viewports
`layout.ts` exposes the measured gap between the HUD top chips and the quota block as `novus:layout`, and Phaser reads this to shrink the drawing area accordingly. On narrow viewports (VK Mini Apps, Telegram webview, portrait mobile), the HUD occupies roughly 64 px at the top plus a proportionate bottom margin, and the `publishFreeArea` debounce skips the resize event unless the measured gap genuinely changed. The consequence for developers is that the HUD and the Phaser scene can never drift apart — even when only one is re-rendered — provided `publishFreeArea(root)` remains the last statement in `renderHud`.

Responsive styling is purely CSS-based: `#ui` is positioned absolutely with `z-index: 1`, `.panel` gains a `.open` modifier controlled by `nav.ts`, and `.nav button.active` drives the highlight. No JavaScript breakpoint detection occurs in the UI layer.

The Base screen sheet is part of the normal panel flow rather than a separate scrolling viewport: `.base-sheet` overrides `position`, `max-height`, and `overflow-y` to `static`/`none`/`visible` so the sheet participates in the panel's own scrollbar. Card margins inside it are handled by the adjacent-rule trick `.base-sheet .card:last-child { margin-bottom: 0; }`, which removes the trailing space after the final card in the sheet body without touching cards elsewhere in the tree. This is the only place the sheet modifies card appearance, so adding cards to another panel does not affect the sheet's bottom padding.

**Section sources**
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [styles.css:538-579](../../../apps/client/src/styles.css#L538-L579)

### Pitfalls

| Pitfall | Symptom | Mitigation |
|---|---|---|
| Updating too many DOM nodes per frame | HUD janks on every store write because `store.subscribe(renderHud)` replaces the entire subtree | Keep `renderHud` purely templating; defer expensive work (images, heavy layouts) out of the render path. Use `publishFreeArea`'s tolerance check to avoid redundant resize republishing. Debounce rapid store bursts — already implemented in `nav.ts` via `scheduled` + `queueMicrotask`. |
| Losing the active tab after a route refresh | `current` resets to `'mine'` because it is a module-level variable declared inside `mountScreens`, and the navigation subtree is rebuilt by `startGame()` | Persist the tab in `localStorage` or in `settings.ts`, and re-resolve it after mount. Until then, every reload lands on Mine, which is currently intentional. |
| Stale HTTP response overwriting newer content | Switching away quickly leaves old markup visible | Already handled: `renderSeq` increments per call and `if (seq !== renderSeq) return` short-circuits. Do not remove the check. |
| Scrolling jumping back to top on background refresh | Content rebuild loses `root.scrollTop` | Already handled: `renderScreen` captures `scrollTop` before `innerHTML = html(...)` and restores it after the fresh node tree is in place, so automatic state updates during polling no longer jump the Base screen back to the top. |
| Canvas animation resetting on background refresh | Base-scene animation restarts because the canvas node is replaced | Already handled: `renderScreen` saves the previous `#base-canvas` node and re-inserts it after rebuild. Do not give the canvas a different id. |
| Listener leaks after rebind | Old click handlers fire alongside new ones | `renderScreen` rebinds all handlers on every render; ensure handlers are attached unconditionally on the fresh root, not cached across calls. |
| Error swallowed silently on navigation | A failed `renderScreen` call drops the request into the console | Always wrap navigation calls with `.catch(error => showToast(errorText(error)))` — this is already the pattern in `nav.ts` and `bind()`. |
| Toasts disappearing mid-user action | Overlapping toasts replace each other because only one node exists | Accept the single-toast limitation for now; if stacking becomes necessary, introduce a queue based on the existing `timer` field. |
| Duplicate card-style rules bleeding elsewhere | A compound descendant selector intended for one context accidentally matches every `.card` | When a rule targets a specific context (e.g. the Base sheet), keep it scoped under a strict ancestor such as `.base-sheet .card`, and keep general `.card` properties under the bare class rule — review new selectors before committing. |

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [screens.ts:578-645](../../../apps/client/src/ui/screens.ts#L578-L645)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [toast.ts:1-28](../../../apps/client/src/ui/toast.ts#L1-L28)
- [styles.css:699-745](../../../apps/client/src/styles.css#L699-745)

## Dependency Analysis

```mermaid
graph LR
    Main["main.ts"] --> Store["store.ts"]
    Main --> HUD["hud.ts"]
    Main --> Nav["nav.ts"]
    HUD --> Format["format.ts"]
    HUD --> Layout["layout.ts"]
    HUD --> Toast["toast.ts"]
    Nav --> Tabs["tabs.ts"]
    Nav --> Screens["screens.ts"]
    Nav --> Format
    Nav --> Toast
    Screens --> Tabs
    Screens --> Format
    Screens --> Toast
    Screens --> Base["baseScene.ts"]
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [screens.ts:1-800](../../../apps/client/src/ui/screens.ts#L1-L800)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [toast.ts:1-28](../../../apps/client/src/ui/toast.ts#L1-L28)

Key observations:
- `format.ts` is a leaf dependency with no inward imports other than shared types and `ApiError`; it can be unit-tested in isolation, which it is in `format.test.ts`.
- `layout.ts` has no inward dependencies either — it only reaches out to `window` and `document`.
- `tabs.ts` is likewise a leaf; its only outward import is `@novus/shared`, which is correct — labels must never depend on UI state.
- `screens.ts` is the widest consumer: it imports `@novus/shared`, `../api`, `../assets`, `../audio`, `../clock`, `../settings`, `../store`, and several peer modules under `./`. This breadth is unavoidable because the Base screen owns structures, processors, automators, weapons, and enhancement logic in one render tree.

**Section sources**
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [screens.ts:1-800](../../../apps/client/src/ui/screens.ts#L1-L800)

## Performance Considerations
- **HUD rebuild cost.** `renderHud(root)` performs a full `innerHTML` replacement on every store write. For a player who mashes taps, the store may fire dozens of times per second, so keep the template cheap: all formatting goes through the constant-time helpers in `format.ts`, and the `play('quota')` sound is gated on a monotonic `lastPendingDrill` comparison so it plays once per growth rather than once per frame.
- **Debounce background screen refresh.** `nav.ts` already coalesces store-driven refreshes into a single microtask and skips them entirely for Mine and for already-scheduled runs. Adding a new screen that reacts to store writes belongs here — do not subscribe directly to the store from a screen, or you will double-fire against the nav guard.
- **Avoid per-frame network calls.** Only `renderScreen` issues HTTP requests, and it guards against staleness with `renderSeq`. Never call `request`/`store.fetchState` from a `resize` handler, a `visibilitychange` handler, or a fast timer.
- **Prefer `formatClock` over `formatTime` for chips.** `formatClock` truncates to five characters (`HH:MM`), so the column width never jumps as seconds roll. Chips that widen and shrink cause the HUD layout to shift, which invalidates the free area and forces another publish.
- **Preserve the base-scene canvas.** `renderScreen` caches the `#base-canvas` node across rebuilds precisely to keep the animation loop uninterrupted. Replacing it causes the scene to destroy and restart, wasting a frame.
- **Preserve scroll position on re-render.** Because `renderScreen` rebuilds `root.innerHTML` synchronously during a background poll, capturing and restoring `scrollTop` around the assignment is mandatory for any long-running screen. Do not clear `scrollTop` inside `bind()` or the Base scene handler.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- **"Энергия не хватает" / "Не хватает энергии на радар"** — translated by `errorText` from the server's `not enough energy` error data; verify the player actually has enough energy (remember HUD computes *accrued* energy via `accrueEnergy(player, serverNow())`, not the raw snapshot).
- **"Все жилы уже найдены"** — server returned `max veins`; confirm the call count against `MAX_VEINS`.
- **"Сессия истекла — перезапустите игру"** — HTTP 401; the caller should trigger a full reload, which is what the onboarding retry button does.
- **"Окно сдачи закрыто — откроется за N ч. до ЧВ"** — HTTP 403; the number is derived from `DEPOSIT_WINDOW_MS`.
- **"Слишком много действий — подождите секунду"** — HTTP 429; the client already backs off implicitly by waiting for the next store round.
- **"Сервер недоступен"** — HTTP ≥ 500; ask the operator to check upstream readiness.
- **HUD timers frozen after switching apps** — `main.ts` already polls `store.refresh()` every 3000 ms when `document.visibilityState === 'visible'` and when idle; if the panel appears frozen, verify that the polling interval is firing and that `store.idle` is not permanently true.
- **Tab selection disappears after page reload** — see the "Pitfalls" table above; persist the tab in settings before relying on it surviving a reload.
- **Base screen scrolls to top while readings continue** — verify `renderScreen` is still performing the pre/post `scrollTop` capture; this was fixed by saving the value before `innerHTML` replacement and restoring it afterwards, so routine store refreshes no longer force-scroll.
- **Card bottom margin duplicated in the Base sheet** — verify only the scoped rule `.base-sheet .card:last-child` adjusts margins; general card spacing lives under the bare `.card` block, and mixing the two produces double trailing space.

**Section sources**
- [format.ts:1-68](../../../apps/client/src/ui/format.ts#L1-L68)
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [screens.ts:578-645](../../../apps/client/src/ui/screens.ts#L578-L645)
- [styles.css:699-745](../../../apps/client/src/styles.css#L699-745)

## Conclusion
The DOM overlay is intentionally minimal: a single mounting sequence in `main.ts`, a pair of sibling subtrees managed by `hud.ts` and `nav.ts`, and one declarative routing hub in `screens.ts`. Reactivity flows along three paths — store subscriptions for the HUD, microtask-coalesced store flushes for opened screens, and live-event listeners for real-time KPIs. Tab ↔ screen linkage is expressed entirely through `novus:open` CustomEvents with `detail`, avoiding any explicit navigation-history stack and making the Desant→Profile relationship trivially symmetric. Adding new screens follows the four-step recipe (descriptor → markup → nav wiring → store subscription) and is covered by isolated tests for HUD rows, screen fragments, and formatting thresholds. The rendering pipeline also protects against common regressions: scroll position is captured before markup replacement and restored afterwards so background polls do not jump the user, the stale base-scene canvas node is preserved so animation loops survive rebinds, and `renderSeq` short-circuits late HTTP responses.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Appendix A — Test Coverage Summary
- `hud.test.ts` asserts quota-row widths, the introductory hint, auto-tap state variants, the chip-war timer element, receive-drill gating on energy, accrued-energy computation, the drill-building timer, the daily-limit percentage ladder, and radar availability under energy / vein-limit / no-veins conditions.
- `screens.test.ts` mocks the `api` module, covers the Desant token flow pre-first-Chip-War, Profile ranking absence, upgrade-button disabling at stock-zero and at-maximum, base-scene canvas presence and building-card cards, the upgrade-map listing, processor chances versus station level, dual branches (auto / smelt), construction timers, secondary ore in costs, and build-ready-at formatting.
- `format.test.ts` pins the `formatNumber` rounding boundaries (`999_999 → 1.0 млн`, `999_400 → 999.4 тыс`, fractional floor, thousands/millions thresholds), and validates `formatTime`/`formatDuration` ranges including negative inputs and multi-day spans.

**Section sources**
- [hud.test.ts:1-197](../../../apps/client/test/hud.test.ts#L1-L197)
- [screens.test.ts:1-200](../../../apps/client/test/screens.test.ts#L1-L200)
- [format.test.ts:1-39](../../../apps/client/test/format.test.ts#L1-L39)