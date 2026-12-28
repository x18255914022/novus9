---
title: "Shell API & Shared State Reference"
source: qoder-repowiki
slug: "ui-prototype-shell-api-and-state"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototype-legacy"
---
# Shell API & Shared State Reference

<cite>
**Referenced Files in This Document**
- [core.js](../../../../ui-prototype/js/core.js)
- [shell.js](../../../../ui-prototype/js/shell.js)
- [state.js](../../../../ui-prototype/js/state.js)
- [components.js](../../../../ui-prototype/js/components.js)
- [icons.js](../../../../ui-prototype/js/icons.js)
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
This document describes the public shell and shared-state surface that screen authors use inside the UI prototype. Everything is reachable from a single global object declared on `window`: `window.Proto`.

The registry in `core.js` declares groups, registers implementations, and holds version and text helpers. The shell in `shell.js` owns routing, on-demand script/style loading, the screen trail, navigation state, the stage lifecycle, and the toast overlay. The shared store in `state.js` provides a frozen snapshot plus mutation helpers for currencies, the quest, the waypoint, and screen-local values that survive resets without remounting. Rendering helpers in `components.js` build component markup and wire subscription-based updates so screens never need to manipulate DOM directly. Icon markup helpers in `icons.js` add star rows and the shared marker glyph map.

Screen authors should treat `Proto` as an immutable contract: call its methods, read snapshots through `get()`, and clean up subscriptions, timers, and listeners returned by helpers.

## Project Structure
The prototype uses classic scripts loaded directly in the browser. Each screen folder under `ui-prototype/screens/<group>/` registers with the registry via `Proto.group()` and `Proto.screen()`. The shell discovers those registrations and builds the switcher.

```mermaid
graph TB
  Core["ui-prototype/js/core.js<br/>registry, VERSION, fmt, esc, el, reducedMotion"]
  Icons["ui-prototype/js/icons.js<br/>icon, stars, markers"]
  Shell["ui-prototype/js/shell.js<br/>go, back, toast, ready, mount lifecycle"]
  State["ui-prototype/js/state.js<br/>snapshot store, update, addCurrency,<br/>subscribe, onReset, reset"]
  Components["ui-prototype/js/components.js<br/>currencyBar, ring, compass,<br/>bindSheet, art helpers"]
  Screens["ui-prototype/screens/*<br/>register groups and screens"]
  Index["ui-prototype/index.html<br/>loads core, icons, state, components, shell, screens"]

  Index --> Core
  Index --> Icons
  Index --> State
  Index --> Components
  Index --> Shell
  Index --> Screens

  Shell --> Core
  Shell --> State
  Shell --> Components
  Components --> Core
  Components --> State
  Icons --> Core
  Screens --> Core
  Screens --> State
  Screens --> Components
  Screens --> Icons
```

**Diagram sources**
- [core.js:1-93](../../../../ui-prototype/js/core.js#L1-L93)
- [shell.js:1-424](../../../../ui-prototype/js/shell.js#L1-L424)
- [state.js:1-165](../../../../ui-prototype/js/state.js#L1-L165)
- [components.js:1-280](../../../../ui-prototype/js/components.js#L1-L280)
- [icons.js:1-121](../../../../ui-prototype/js/icons.js#L1-L121)

## Core Components
Every member on `Proto` belongs to one of four layers:

| Layer | Responsibility | Key members |
|---|---|---|
| Registry and version | Declare groups, register implementations, provide constants and text helpers | `VERSION`, `group()`, `screen()`, `fmt()`, `esc()`, `el()`, `reducedMotion()` |
| Icon helpers | Inline icon markup, star rating rows, and shared map marker glyphs | `icon()`, `stars()`, `markers` |
| Navigation | Route between screens, maintain the back trail, push/pop URL history, show brief toasts | `go()`, `back()`, `toast()`, `ready` |
| Shared state | Hold cross-screen data as an immutable snapshot with safe mutation and notification | `state.get()`, `state.update()`, `state.addCurrency()`, `state.setTrackedQuest()`, `state.setWaypoint()`, `state.subscribe()`, `state.onReset()`, `state.reset()` |
| Rendering helpers | Build markup, animate currency pills, manage sheet focus traversal, map icon names to art files | `ring()`, `compass()`, `currencyBar()`, `bindSheet()`, `art()`, `itemArt()`, `artOrIcon()`, `wellArt()`, `faceArt()`, `clanArt()` |

A helper returns markup unless stated otherwise. A screen function returning a cleanup will be invoked when the next screen mounts or during unmount, and any thrown error is logged rather than aborting navigation.

## Architecture Overview
Routing follows a fixed sequence: request → lookup → lazy load → mount → notify subscribers → resolve `ready`.

```mermaid
sequenceDiagram
  participant Screen as "Screen handler"
  participant Shell as "Proto.go / Proto.back"
  participant Router as "show()"
  participant Loader as "loadScript / loadStyle"
  participant Stage as "Mount phase"
  participant Store as "Proto.state"
  participant Sub as "Subscribers"

  Screen->>Shell: go(id)
  Shell->>Router: show(id, {push:true})
  Router->>Router: update activeId, group, nav, hash
  Router->>Loader: request screen.js + .css
  alt Script already cached
    Loader-->>Router: Promise resolved
  else First load
    Loader-->>Router: Promise resolves after onload
  end
  Router->>Stage: unmount() previous
  Router->>Stage: swap() set classes
  Router->>Stage: mount(entry.def.mount(screenEl))
  Store-->>Screen: get() / update() / addCurrency()
  Store-->>Sub: notify(changed keys)
  Router->>Router: render triggers and live label
  Router-->>Shell: readyResolve()
  Shell-->>Screen: ready promise fulfilled
```

**Diagram sources**
- [shell.js:260-408](../../../../ui-prototype/js/shell.js#L260-L408)
- [state.js:53-159](../../../../ui-prototype/js/state.js#L53-L159)

## Detailed Component Analysis

### Registry and version

#### `Proto.VERSION`
- **Type:** string
- **Purpose:** Stable identifier carried in the `Proto` namespace.
- **Return value:** `'0.1.0'` at the time this reference was recorded.
- **Side effects:** None.
- **Usage pattern:** Display the prototype version once at boot; do not mutate it.

#### `Proto.group(key, label, screens)`
- **Parameters**
  - `key`: Group key used for tab and panel identifiers.
  - `label`: Human-readable group name rendered in the switcher.
  - `screens`: Array of `{ id, name, file? }`. `file` can be omitted while a screen is pending.
- **Purpose:** Register a navigation group and every screen that belongs to it.
- **Side effects**
  - Adds a `{ key, label, screens }` entry to `Proto.groups`.
  - Creates per-screen entries in `Proto.screens` and stores them again inside the group array.
  - Logs a warning for duplicate IDs or missing `id`/`name`.
- **Return value:** The created group object `{ key, label, screens }`.
- **Usage pattern:** Call once per screen group from the group's `index.js`, before calling `Proto.screen()` for each individual screen.

#### `Proto.screen(id, { mount, triggers })`
- **Parameters**
  - `id`: Existing screen ID registered by `Proto.group()`.
  - `mount(root)`: Fills the stage element and may return a cleanup function.
  - `triggers`: Optional array of `{ label, run }` demo buttons shown in the shell switcher.
- **Purpose:** Attach implementation metadata to a previously declared screen.
- **Side effects**
  - Fills `entry.def` on the matching registry entry.
  - Logs if the ID has no registry entry.
  - Does not load or mount anything immediately; loading happens later through `Proto.go()`.
- **Return value:** `undefined`.
- **Error handling:** Unknown IDs produce a console warning only. They do not prevent future registration attempts because there is no persistent “defined” flag.
- **Usage pattern:** Place the call inside the screen module so the shell can lazily discover and mount it.

```mermaid
flowchart TD
  Start(["Proto.group(key, label, screens)"]) --> Loop{"For each screen entry"}
  Loop -->|Has id and name| CreateEntry["Create entry with id, name, file, group, def=null"]
  CreateEntry --> Duplicate{"Proto.screens[id] exists?"}
  Duplicate -->|Yes| WarnDup["console.error duplicate id"]
  Duplicate -->|No| Store["Store entry and push into group.screens"]
  WarnDup --> Loop
  Store --> Loop
  Loop -->|Done| PushGroup["Push group to Proto.groups"]
  PushGroup --> ReturnGroup["Return group"]
```

**Diagram sources**
- [core.js:26-72](../../../../ui-prototype/js/core.js#L26-L72)

**Section sources**
- [core.js:18-72](../../../../ui-prototype/js/core.js#L18-L72)

### Text and element helpers

#### `Proto.fmt(n)`
- **Signature:** `(n) => string`
- **Purpose:** Round the argument and format it using `en-US` locale grouping.
- **Side effects:** None.
- **Return value:** Formatted number string; non-numbers become `"0"`.
- **Usage pattern:** Use whenever display numbers must be thousands-separated, including currency counts and distances.

#### `Proto.esc(text)`
- **Signature:** `(text) => string`
- **Purpose:** Escape characters safe for HTML content insertion.
- **Side effects:** None.
- **Return value:** String with `& < > " '` replaced.
- **Usage pattern:** Wrap all user-controlled strings injected into innerHTML or constructed HTML fragments.

#### `Proto.el(html)`
- **Signature:** `(html) => Element`
- **Purpose:** Parse one child element from an HTML string using `<template>`.
- **Side effects:** None beyond creating and discarding the template.
- **Return value:** The first child element, or `null` if none matched.
- **Usage pattern:** Prefer this over `innerHTML` plus `querySelector` when exactly one root node is needed.

#### `Proto.reducedMotion()`
- **Signature:** `() => boolean`
- **Purpose:** Detect `prefers-reduced-motion` support and current match.
- **Side effects:** None. May capture a `matchMedia` listener handle internally at creation time.
- **Return value:** `true` when motion should be minimized.
- **Usage pattern:** Check before starting animations; animation frames are also skipped by `currencyBar()` when reduced motion is enabled.

**Section sources**
- [core.js:74-92](../../../../ui-prototype/js/core.js#L74-L92)

### Icon helpers

#### `Proto.icon(name, cls)`
- **Parameters:** Icon name and an optional CSS class applied to the returned element.
- **Return value:** An HTML string containing an inline SVG icon from the icon set. It does not modify the DOM.
- **Usage pattern:** Embed the string in `innerHTML` or pass through `Proto.el()` when an `Element` is required.

#### `Proto.stars(filled, total)`
- **Signature:** `(filled, total) => string`
- **Parameters**
  - `filled`: Number of filled stars.
  - `total`: Total star slots; defaults to `5`.
- **Purpose:** Generate a star-rating row suitable for ratings or tier indicators.
- **Return value:** A `<span class="c-stars">` element string whose aria-label reports the filled count. Unfilled stars receive the `is-off` class.
- **Usage pattern:** Used by inventory and daily reward screens to express level promotion state and tier progress.

#### `Proto.markers`
- **Type:** Object mapping three landmark kinds to SVG fragment strings on a 24×24 grid.
- **Meaning:** The marker map `{ player, objective, hostile }` is the single source for shapes drawn by both the HUD mini map (A2) and the map screen (A4).
- **Properties**
  - `player`: Outline circle plus a small polygon arrow head.
  - `objective`: Diamond path centered at (12, 12).
  - `hostile`: Diamond path plus two short vertical stroke marks.
- **Access pattern:** Read `Proto.markers[kind]` and insert the fragment inside a container styled by `.c-mapmarks`. Do not treat the strings as DOM nodes—they must be parsed before insertion.

**Section sources**
- [icons.js:70-121](../../../../ui-prototype/js/icons.js#L70-L121)

### Navigation API

#### `Proto.go(id)`
- **Signature:** `(id) => void`
- **Purpose:** Open a screen and optionally add an entry to the browser history.
- **Processing steps**
  1. Look up `Proto.screens[id]`; log a warning and show a toast if not found.
  2. Save the previous screen in `trail` when `push` is truthy and the ID differs from the current one.
  3. Update `activeId` and `activeGroup`, then redraw the switcher.
  4. Write `#id` into history; fall back to direct `location.hash` on failures.
  5. Load the screen script and stylesheet only on the first visit.
  6. Unmount the previous screen.
  7. Render either a pending notice, an error banner, or call `mount()`.
  8. Wrap `mount()`'s result in a cleanup closure.
  9. Resolve `Proto.ready` once, then never again.
- **Side effects**
  - Modifies navigation state, DOM contents, and possibly the URL.
  - Lazy-load adds a `<script>` and optional `<link>` to the document.
  - Consumes and replaces the first resolution of `ready`.
- **Return value:** `undefined`.
- **Concurrency control:** Each navigation increments a local `token`; only the latest token survives to dispatch `swap()`.
- **Usage pattern:** Call from button handlers, trigger functions, and route links. Always pass an existing screen ID.

#### `Proto.back()`
- **Signature:** `() => void`
- **Purpose:** Navigate to the previous screen on the trail.
- **Behavior**
  - Pops the trail and shows the previous ID without pushing another history entry.
  - When the trail is empty, navigates to `A2` with a fresh history push.
- **Return value:** `undefined`.
- **Usage pattern:** Call from back buttons. Do not rely on an external stack; `A2` is the documented fallback target.

#### `Proto.toast(message)`
- **Signature:** `(message) => void`
- **Purpose:** Show transient confirmation feedback below the stage.
- **Side effects**
  - Replaces the toast text and sets the `is-on` class.
  - Clears any earlier timeout and starts a new 1800 ms timer.
- **Return value:** `undefined`.
- **Usage pattern:** Call after mutations such as purchases, resets, or warnings about unknown targets.

```mermaid
flowchart TD
  Go(["Proto.go(id)"]) --> Lookup{"Screen registered?"}
  Lookup -->|No| WarnAndToast["Warn, toast 'Unknown screen ...'"]
  Lookup -->|Yes| Trail["Maybe push activeId to trail"]
  Trail --> History["Update activeId, group, nav, hash"]
  History --> Load{"Has file and first load?"}
  Load -->|No| SwapNow["Swap immediately"]
  Load -->|Yes| Fetch["loadScript + loadStyle"]
  Fetch --> Loaded{"Same navigation token?"}
  Loaded -->|No| Abort["Ignore stale completion"]
  Loaded -->|Yes| SwapNow
  SwapNow --> Unmount["Run previous cleanup safely"]
  Unmount --> Render{"Pending or mounted definition?"}
  Render -->|Neither| PendingNotice["Render pending instructions"]
  Render -->|Definition| MountCall["Try entry.def.mount(stage)"]
  MountCall --> Cleanup["Store typed cleanup or null"]
  MountCall --> MountError["Log and render error banner"]
  PendingNotice --> Triggers["Render triggers section"]
  Cleanup --> Triggers
  MountError --> Triggers
  Triggers --> ResolveReady["Resolve Proto.ready once"]
```

**Diagram sources**
- [shell.js:260-408](../../../../ui-prototype/js/shell.js#L260-L408)

**Section sources**
- [shell.js:260-408](../../../../ui-prototype/js/shell.js#L260-L408)

### In-memory shared state store

#### Snapshot shape
The default snapshot is deep-frozen:

```mermaid
erDiagram
  STORE ||--|| CURRENCIES : "has"
  STORE ||--o{ QUEST : "tracks"
  STORE ||--o{ WAYPOINT : "shows distance"
  STORE ||--o{ INBOX : "may exist"
  STORE ||--o{ EXTRA_KEYS : "screen-local additions"

  CURRENCIES {
    number credits
    number cells
    number cellsMax
    number prisms
  }

  QUEST {
    string id
    string title
    string objective
    string status
  }

  WAYPOINT {
    string name
    number distance
  }

  INBOX {
    boolean read
  }
```

**Diagram sources**
- [state.js:44-64](../../../../ui-prototype/js/state.js#L44-L64)

Key defaults:

| Property | Type | Default behavior |
|---|---|---|
| `currencies.credits` | number | Starts at 1459000 |
| `currencies.cells` | number | Starts at 250 |
| `currencies.cellsMax` | number | Starts at 800; cannot be added as a currency |
| `currencies.prisms` | number | Starts at 12480 |
| `quest` | object | Initial tracked quest with `id`, `title`, `objective`, `status` |
| `waypoint` | object | Initial `{ name: 'Relay Vault', distance: 217 }` |
| `inbox.read` | boolean | Not present by default; created when the dispatch sheet opens |
| Extra top-level keys | Any | Created by screens; dropped after `reset()` |

#### `Proto.state.get()`
- **Returns:** The current frozen snapshot.
- **Side effects:** None.
- **Semantics:** Treat the returned object as read-only. Deep subobjects are also frozen, and new references obtained after an update are not related to older ones.

#### `Proto.state.update(patch)`
- **Signature:** `(patch) => Snapshot`
- **Purpose:** Replace only changed top-level keys atomically and re-freeze the whole snapshot.
- **Shallow semantics:** Only direct keys of `patch` participate. If you write an object value, you replace the entire top-level property.
- **Changed keys:** Compared using strict inequality before building the next object.
- **Side effects:** Creates a new snapshot, freezes it, and notifies subscribers whose keys differ.
- **Return value:** New snapshot.
- **Pitfall:** Nested changes passed as a single patch only apply one shallow key replacement; nested updates must include each affected parent path.

#### `Proto.state.addCurrency(key, amount)`
- **Signature:** `(key, amount) => number | null`
- **Purpose:** Add a signed amount to a known currency counter.
- **Clamping rules**
  - Returns `null` and logs when the key is not a direct property of `currencies` or equals `'cellsMax'`.
  - `cells` is clamped to `[0, cellsMax]`.
  - Other currencies clamp to a minimum of `0`.
- **Return value:** The new currency value, or `null` for validation failures.
- **Subscription:** Updates `currencies`, so the currency bar animates accordingly.
- **Usage example source:** B2 spends prisms and receives credits or cells through two consecutive calls.

#### `Proto.state.setTrackedQuest(quest)`
- **Signature:** `(quest) => undefined`
- **Purpose:** Replace the currently tracked quest.
- **Side effects:** Shallow-merges `{ quest }` and notifies subscribers.
- **Return value:** `undefined`.

#### `Proto.state.setWaypoint(waypoint)`
- **Signature:** `(waypoint) => undefined`
- **Purpose:** Set the HUD waypoint readout.
- **Side effects:** Coalesces falsy values to `null` before updating.
- **Return value:** `undefined`.
- **Usage example source:** A4 sets a selected marker waypoint and clears it when deselected.

#### `Proto.state.subscribe(fn)`
- **Signature:** `(fn) => unsubscribeFn`
- **Purpose:** Watch for snapshot changes and rerender dependent UI.
- **Arguments delivered:** The new frozen snapshot followed by the array of changed top-level keys.
- **Return value:** A function that removes that exact subscription.
- **Error isolation:** Failures inside subscriber callbacks are caught and logged; they do not stop the rest of the notification cycle.
- **Usage pattern:** Store the returned cleanup in the same scope as your `mount()` closure.

#### `Proto.state.onReset(fn)`
- **Signature:** `(fn) => unsubscribeFn`
- **Purpose:** Handle screen-local values that should be restored to defaults when the player chooses Reset demo data.
- **When called:** After the default snapshot is restored and subscribers have been notified.
- **Return value:** A function that removes that exact listener.
- **Error isolation:** Reset listener errors are caught and logged.
- **Semantics:** These listeners run in registration order. Do not assume they are executed synchronously relative to other side effects outside the listener callback chain.

#### `Proto.state.reset()`
- **Purpose:** Restore defaults, drop extra top-level keys, notify all changed-key subscribers, then fire reset listeners.
- **Sequence**
  1. Deep-clone `DEFAULTS`.
  2. Build a changed-key list containing every existing top-level key, plus default keys that were newly missing.
  3. Replace the frozen snapshot with the fresh clone.
  4. Notify subscribers with the composed key list.
  5. Invoke each reset listener in registration order, catching errors.
- **Important consequences**
  - Keys introduced by screens are removed from the new snapshot.
  - Subscribers receive their old references until `update()` replaces the snapshot again.
  - Stored field references become stale after every change; always read from `get()`.

```mermaid
flowchart TD
  Mutation["update / addCurrency / set*"] --> Changed{"Any top-level key replaced?"}
  Changed -->|No| ReturnOld["Return unchanged snapshot"]
  Changed -->|Yes| Next["Create new next snapshot"]
  Next --> Freeze["Freeze the new snapshot"]
  Freeze --> Notify["Notify subscribers with changed keys"]
  Notify --> Returned["Return new snapshot"]

  Reset["reset()"] --> CloneDefault["Deep clone DEFAULTS"]
  CloneDefault --> Keys["Compute changed keys: old + absent defaults"]
  Keys --> NewSnapshot["Replace frozen snapshot"]
  NewSnapshot --> NotifySubs["notify(changed)"]
  NotifySubs --> FireListeners["Call onReset listeners in order"]
  FireListeners --> Done(["Store restored"])
```

**Diagram sources**
- [state.js:70-159](../../../../ui-prototype/js/state.js#L70-L159)

**Section sources**
- [state.js:1-165](../../../../ui-prototype/js/state.js#L1-L165)

### Rendering helpers

#### `Proto.ring(opts)`
- **Signature:** `(opts) => string`
- **Options**
  - `value`: Current gauge value.
  - `max`: Maximum value; zero or less yields a zero-width arc.
  - `num`: Optional numeric label; falls back to `value`.
  - `unit`: Optional unit label.
  - `size`: Diameter; default 104.
- **Side effects:** None.
- **Return value:** A complete `c-ring` wrapper containing SVG circles. The progress circle uses a `stroke-dasharray` computed from the circumference and clamped percentage, rotated so the gap begins at the top.
- **Complexity:** Constant CPU and allocation cost per call. Avoid recreating large rings every frame; prefer updating a stored element's style or attributes.

#### `Proto.compass()`
- **Signature:** `() => string`
- **Purpose:** Produce a 260×32 SVG strip showing cardinal direction ticks from −50° to 50°.
- **Details:** Major ticks every 15°, minor ticks every 5°, labeled north and diagonal cardinals.
- **Return value:** An `aria-hidden` SVG element string intended for HUD headers.

#### `Proto.currencyBar(host)`
- **Signature:** `(host) => cleanupFn`
- **Purpose:** Render the three currency pills under a host container and keep them synchronized with `Proto.state.currencies`.
- **Behaviors**
  - Adds the `c-currency` class and inserts one pill per predefined currency entry.
  - Displays `credits`, `prisms`, and `cells` formatted with the currency maximum.
  - Animates transitions by interpolating the displayed count when the value changes. Animation duration is controlled by `Proto.reducedMotion()`.
  - Bumps the pill's highlight class briefly after each bump.
  - Redirects clicks on any pill to `Proto.go('B2')`.
  - Subscribes to `currencies` changes.
- **Return value:** A cleanup function that unsubscribes the state listener and clears every per-pill interval.
- **Usage pattern:** Call once in `mount()`, store the returned function, and invoke it when the screen unmounts.

#### `Proto.bindSheet(sheetEl, close)`
- **Signature:** `(sheetEl, close) => cleanupFn`
- **Purpose:** Establish trap-style focus management for an overlay sheet.
- **Behaviors**
  - Saves the previously focused element.
  - Focuses the first focusable descendant when available.
  - Handles `Escape` by calling `close()`.
  - Handles `Tab` and `Shift+Tab` to loop within focusable descendants.
- **Return value:** A cleanup function that removes the keydown listener and refocuses the prior element if it is still connected.
- **Usage pattern:** Call when opening a modal sheet, discard the cleanup when the overlay closes permanently, and keep the subscription scoped to the mount.

#### `Proto.art(file, cls)`
- **Signature:** `(file, cls) => string`
- **Purpose:** Generate an `<img>` element pointing at a web art asset.
- **Side effects:** None. No loading or preloading occurs.
- **Return value:** An `img` element string with `data-art="ai"` and the optional class.

#### `Proto.itemArt(icon)`
- **Signature:** `(icon) => string | null`
- **Purpose:** Resolve the item image path for a named icon.
- **Return value:** Asset path if listed in the item mapping; `null` otherwise.

#### `Proto.artOrIcon(file, icon, cls, face)`
- **Signature:** `(file, icon, cls, face) => string`
- **Purpose:** Provide real art when a file exists, or the placeholder icon plus a `PH` tag when art is unavailable.
- **Parameter:** `face` controls whether the art span receives the face sizing modifier.
- **Return value:** Markup string.

#### `Proto.wellArt(icon, cls)`
- **Signature:** `(icon, cls) => string`
- **Purpose:** Resolve an item well slot.
- **Behavior:** Looks up `ITEM_ART[icon]` and delegates to `artOrIcon`. Unknown icons produce placeholder markup.

#### `Proto.faceArt(name, icon)`
- **Signature:** `(name, icon) => string`
- **Purpose:** Resolve a portrait slot by character name, falling back to an explicit icon.
- **Behavior:** Looks up `PORTRAIT[name]` and passes the face modifier.

#### `Proto.clanArt(name, icon)`
- **Signature:** `(name, icon) => string`
- **Purpose:** Resolve a clan crest slot by clan name.
- **Behavior:** Looks up `CLAN[name]` and renders normal well art.

**Section sources**
- [components.js:27-280](../../../../ui-prototype/js/components.js#L27-L280)

### Concrete screen author patterns

#### Purchase and navigation
Screens spend one currency and credit another through `addCurrency`, then navigate with `go`. This appears across economy and combat screens where rewards, costs, and follow-up destinations are wired together.

- Spending and receiving: see B1, B2, B4, and C1 reward flows.
- Closing and returning: screens call `go('A2')` from close buttons.
- Conditional destinations: results screens branch between retry and main menu based on data attributes.

#### Mount returns a cleanup
A `mount(root)` function should perform everything it needs to own—event listeners, intervals, timeouts, and subscriptions—and return a single cleanup that reverses those actions. The shell runs the cleanup before mounting a new screen and even when the current route is abandoned by a newer navigation.

#### Using `triggers` for demo buttons
Provide `triggers: [{ label, run }]` to expose quick tests in the switcher. The shell creates tool buttons and wraps each invocation in a try/catch so test failures are reported but do not break the UI.

**Section sources**
- [a2-hud.js:109-111](../../../../ui-prototype/screens/core/a2-hud.js#L109-L111)
- [b1-shop.js:359-438](../../../../ui-prototype/screens/economy/b1-shop.js#L359-L438)
- [b2-currency-packs.js:256-310](../../../../ui-prototype/screens/economy/b2-currency-packs.js#L256-310)
- [b4-battle-pass.js:274-308](../../../../ui-prototype/screens/economy/b4-battle-pass.js#L274-308)
- [c3-results.js:137-140](../../../../ui-prototype/screens/combat/c3-results.js#L137-140)

### Lifecycle, readiness, and failure surfaces

#### `Proto.ready`
- **Type:** Promise
- **Resolution:** The first successful `swap()` after a launch completes resolves the promise exactly once.
- **Re-resolution guard:** The resolver closure is cleared after fulfillment, so subsequent navigations cannot reject or overwrite a settled promise.
- **Failure paths:** Script and style rejection do not settle an already-resolved promise; instead, the failed screen receives an error banner and a diagnostic message in the live region.

#### Mount and cleanup error handling
- Mount throwing is captured, logged, and converted into an error view.
- The shell never throws out of the swap pipeline because both cleanup and trigger callbacks are wrapped in `try/catch`.

#### Hash fallback
If `history.pushState` or `history.replaceState` fails, the shell falls back to `location.hash` or `location.replace`. This allows prototypes to open from contexts where the full navigation API is restricted.

**Section sources**
- [shell.js:199-315](../../../../ui-prototype/js/shell.js#L199-L315)
- [shell.js:317-360](../../../../ui-prototype/js/shell.js#L317-L360)
- [shell.js:400-424](../../../../ui-prototype/js/shell.js#L400-L424)

## Dependency Analysis

```mermaid
graph LR
  Core["Proto.<br/>VERSION, group, screen,<br/>fmt, esc, el, reducedMotion"]
  Icons["Proto.<br/>icon, stars, markers"]
  Shell["Proto.<br/>go, back, toast,<br/>ready, mount lifecycle"]
  State["Proto.state.<br/>get, update, addCurrency,<br/>setTrackedQuest, setWaypoint,<br/>subscribe, onReset, reset"]
  Comp["Proto.<br/>currencyBar, ring, compass,<br/>bindSheet, art helpers"]

  ScreenA["A1, A2, A3, A4, A5"]
  ScreenE["B1, B2, B3, B4"]
  ScreenC["C1, C2, C3, C4"]
  ScreenS["D1, D2, D3, D4, D5"]

  Shell --> Core
  Shell --> State
  Shell --> Comp
  Comp --> Core
  Comp --> State
  Icons --> Core

  ScreenA --> Shell
  ScreenA --> State
  ScreenA --> Comp
  ScreenA --> Icons
  ScreenE --> Shell
  ScreenE --> State
  ScreenE --> Comp
  ScreenE --> Icons
  ScreenC --> Shell
  ScreenC --> State
  ScreenC --> Comp
  ScreenC --> Icons
  ScreenS --> Shell
  ScreenS --> State
  ScreenS --> Comp
  ScreenS --> Icons
```

**Diagram sources**
- [core.js:16-93](../../../../ui-prototype/js/core.js#L16-L93)
- [shell.js:26-408](../../../../ui-prototype/js/shell.js#L26-L408)
- [state.js:31-165](../../../../ui-prototype/js/state.js#L31-L165)
- [components.js:23-280](../../../../ui-prototype/js/components.js#L23-L280)
- [icons.js:70-121](../../../../ui-prototype/js/icons.js#L70-L121)

Coupling summary:
- Screens depend on the public shell, state, components, and icon namespaces.
- The shell depends on all other layers but exposes no further internal symbols.
- Component helpers depend only on `Proto`, keeping them reusable and free of hidden globals.
- Direct circular imports do not occur; dependency flow is layered outward from the core registry.

**Section sources**
- [shell.js:1-408](../../../../ui-prototype/js/shell.js#L1-L408)
- [components.js:1-280](../../../../ui-prototype/js/components.js#L1-L280)

## Performance Considerations
- `state.update` performs a shallow compare against the current snapshot keys before constructing a replacement. Small patches therefore avoid unnecessary substitution work.
- `JSON.parse(JSON.stringify(value))` provides simple deep cloning at the cost of copying objects; use `reset()` only explicitly rather than repeatedly.
- Currency bump animation clears an existing interval per pill and schedules at most one interval per currency. High-frequency updates coalesce to the running interval for that key.
- `store.subscribers` and `resetListeners` arrays support O(`n`) remove operations; the number of screen subscriptions is expected to remain small per session.
- `Proto.ring` recomputes SVG geometry on every call. Cache returned markup or reuse elements and update only the changing attributes.
- The shell loads each screen script and stylesheet only once through an assets cache keyed by URL.
- `setHash` short-circuits when the requested hash matches the current one, avoiding redundant history operations.
- All asynchronous load failures degrade gracefully to unstyled or error UI instead of rejecting overall initialization.

## Troubleshooting Guide

| Symptom | Likely cause | How to confirm and fix |
|---|---|---|
| `Proto.go(id)` warns “unknown screen” | The ID was never declared in a `Proto.group()` index. | Verify `screens/<group>/index.js` includes `{ id }`. Call `Proto.screen(id, def)` before navigating to it. |
| Currency pills do not animate | The mutation did not target `currencies`, or `addCurrency` returned `null`. | Log the actual `key` passed to `addCurrency`. `cellsMax` is intentionally unsupported, and unknown keys fail early. |
| Old currency values appear after `reset()` | Code reads from a stale snapshot reference captured before the reset. | Rerun subscription logic inside subscribers and read `Proto.state.get()` at render time. |
| `Promise` remains pending or rejects later | `Proto.ready` can resolve only once and does not reject on screen mount failure. | Inspect the stage live region and error banner written for failed or unregistered screens. |
| Clicking a currency pill does nothing | No currency bar was attached, or the click bubbled past the `.c-pill` hit area. | Ensure `Proto.currencyBar(host)` is called with a proper host container before rendering content. |
| Modal focus escapes or traps unexpectedly | The sheet element has no focusable children, or the cleanup was discarded. | Confirm `bindSheet()` ran after the overlay became visible and is closed by calling its cleanup. |
| Crash or error when leaving a screen | The cleanup callback threw, or it was never installed. | The shell catches and logs cleanup failures. Ensure `mount()` returns a function that closes every listener, interval, and subscription. |
| `reset()` drops screen-added fields | Fields created dynamically on the snapshot are intentionally not part of `DEFAULTS`. | Initialize screen-local state in an `onReset()` listener and restore it there. |
| Double animation jump on rapid updates | Multiple timers were previously created for the same pill. | `currencyBar` clears the existing interval before starting a new one per currency key. |
| Toast timing feels off | Later toasts clear earlier ones by design. | Recheck the 1800 ms timeout assignment; repeated calls extend visibility only from the last call. |
| Star row shows 5 stars regardless of input | Passed a single argument where `Proto.stars(filled, total)` expects two arguments. | Supply both `filled` and `total`; omitting `total` defaults to 5. |
| Map markers render as raw strings | Inserted `Proto.markers` entries directly into `innerHTML` without parsing. | Build markup through `Proto.el()` or wrap the fragments in an SVG container that parses the fragments. |

**Section sources**
- [shell.js:317-408](../../../../ui-prototype/js/shell.js#L317-L408)
- [components.js:47-151](../../../../ui-prototype/js/components.js#L47-L151)
- [components.js:152-207](../../../../ui-prototype/js/components.js#L152-L207)
- [state.js:70-159](../../../../ui-prototype/js/state.js#L70-L159)
- [icons.js:105-121](../../../../ui-prototype/js/icons.js#L105-L121)

## Conclusion
`window.Proto` is the single extension point for prototype screens. The registry separates layout declarations from runtime definitions, the shell handles routing and lifecycle concerns, the shared store offers a frozen snapshot with well-defined shallow mutation semantics, and the component layer encapsulates common DOM markup and wiring. Screen authors should route exclusively through `go()` and `back()`, mutate state exclusively through its public methods, subscribe for every derived UI, and clean up every resource their mount returns. Following these rules keeps navigation predictable, prevents leaked timers and listeners, and makes resets behave deterministically.