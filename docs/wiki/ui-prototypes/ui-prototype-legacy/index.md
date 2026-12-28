---
title: "Legacy Prototype (Lantern Order)"
source: qoder-repowiki
slug: "ui-prototype-legacy"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototypes"
---
# Legacy Prototype (Lantern Order)

<cite>
**Referenced Files in This Document**
- [index.html](../../../../ui-prototype/index.html)
- [README.md](../../../../ui-prototype/README.md)
- [js/core.js](../../../../ui-prototype/js/core.js)
- [js/shell.js](../../../../ui-prototype/js/shell.js)
- [js/state.js](../../../../ui-prototype/js/state.js)
- [js/icons.js](../../../../ui-prototype/js/icons.js)
- [js/components.js](../../../../ui-prototype/js/components.js)
- [css/tokens.css](../../../../ui-prototype/css/tokens.css)
- [css/shell.css](../../../../ui-prototype/css/shell.css)
- [css/components.css](../../../../ui-prototype/css/components.css)
- [screens/core/index.js](../../../../ui-prototype/screens/core/index.js)
- [screens/economy/index.js](../../../../ui-prototype/screens/economy/index.js)
- [screens/combat/index.js](../../../../ui-prototype/screens/combat/index.js)
- [screens/social/index.js](../../../../ui-prototype/screens/social/index.js)
- [assets/art/MANIFEST.md](../../../../ui-prototype/assets/art/MANIFEST.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [How to Open the Prototype](#how-to-open-the-prototype)
3. [Project Structure](#project-structure)
4. [Routing, Stage Scaling and Keyboard Navigation](#routing-stage-scaling-and-keyboard-navigation)
5. [Shared State (`Proto.state`)](#shared-state-protostate)
6. [Shell API Surface (`Proto.*`)](#shell-api-surface-proto)
7. [Screen Groups and Pending Frames](#screen-groups-and-pending-frames)
8. [Three-Step Workflow for Adding a Screen](#three-step-workflow-for-adding-a-screen)
9. [Component Class Reference](#component-class-reference)
10. [Inline SVG Icon List](#inline-svg-icon-list)
11. [Where Each Concern Lives](#where-each-concern-lives)
12. [Rules Governing Screens](#rules-governing-screens)
13. [Troubleshooting Guide](#troubleshooting-guide)
14. [Conclusion](#conclusion)

## Introduction

The Lantern Order UI prototype under `ui-prototype` is a standalone tap-through mockup of 18 mobile game screens rendered on an 844 × 390 logical stage. It has no build step, no framework, and no runtime dependencies beyond a browser: it is plain HTML, CSS and classic JavaScript scripts that load off a single `index.html`. The visual direction follows a dark military sci-fi style — steel-blue chrome, gold premium accents, chamfered frames and no rounded corners — as described in `docs/ui-brief.md`. Nothing under `assets/reference/` is loaded or copied by the prototype; those boards are reference-only.

Two concerns live in this directory:

1. **A working prototype.** All 18 screens are built and render real-looking game chrome from shared component classes, a currency bar, ring gauges, compass strips, inline SVG icons and generated art files, driven by an in-memory state object (`Proto.state`).
2. **A shell that knows about pending screens.** Any group entry listed without a `file` opens a "pending" frame that tells exactly how to build it, so the shell can be shown today with future screens pre-seeded while still listing them in the switcher.

This document explains how to open the prototype, how routing and keyboard navigation work, the full `Proto.*` API surface, every screen group and its pending-frame behaviour, the three-step workflow for adding a screen, the complete component class reference and inline icon list, and the governance rules for typography, touch targets, colour, layout, generated art provenance, motion, feedback and copy.

## How to Open the Prototype

Open `index.html` directly by double-clicking it — it works from `file://` because all paths inside the prototype are relative. Alternatively serve the folder and open the printed address:

```bash
python -m http.server 8765 --bind 127.0.0.1 --directory ui-prototype
```

Serving matters mainly for font resolution: `css/tokens.css` references fonts via `../fonts/SUIT-Variable.woff2` and `../fonts/ChakraPetch-*.woff2`, which rely on the document's base path resolving correctly when served. Without a server, some browsers refuse cross-origin font resources and the `.woff2` URLs resolve relative to the file's location instead, falling back to the system typeface after `--font-display: swap` delays painting.

### Routing shortcuts

| URL fragment | Behaviour |
| --- | --- |
| `index.html#C2` | Opens screen `C2` immediately on load |
| `index.html?scale=1` | Locks the stage at 1:1 so one CSS pixel equals one review pixel |
| `index.html?scale=0.5` | Zooms out for wide review |
| `index.html?scale=2` | Zooms in for tight review |

Values outside `[0.25, 3]` are clamped, so a stray query cannot zoom to nothing or to a wall of pixels.

### Keyboard navigation

Keyboard support is narrow and deliberate, covering only the controls that matter for walking the 18 screens:

- **Tab** reaches the open screen's controls and the switcher. Inside a rail — the group tabs on the main menu, the category/channel/mode lists on deeper screens — only the selected item participates in Tab traversal via `c-rail[aria-selected]`; arrow keys, Home and End reach the rest of the rail.
- **ArrowRight / ArrowLeft** (Home and End included) move across the group tabs; selecting a tab calls `activateGroup` with `openScreen = true`, so arrowing across group tabs also switches groups and opens the first built screen of that group.
- **Enter** or **Space** opens the currently focused screen button.
- **Current focus** is indicated by a 2 px sky-coloured ring applied via the `is-on` class on the toast container and matched selectors.

## Project Structure

The prototype is organised into four orthogonal layers plus one per-screen-group registry:

| Layer | Location | Responsibility |
| --- | --- | --- |
| Shell | `index.html`, `css/shell.css`, `js/shell.js` | Stage scaling, switcher, on-demand loading, routing, pending frame, toast |
| Core | `js/core.js` | Global `Proto`, group/screen registration, `fmt`, `esc`, `el`, `reducedMotion` |
| State | `js/state.js` | Frozen in-memory store: currencies, quest, waypoint, inbox, subscribers, reset listeners |
| Icons + Art helpers | `js/icons.js`, `js/components.js` | Inline SVG icon set, stars, markers; component builders (currency bar, ring, compass, sheet binding, art mapping) |
| Screen groups | `screens/{core,economy,combat,social}/index.js` | Declares each screen's id, name and optional `file`; each screen's `.js` + `.css` lives beside it |
| Tokens | `css/tokens.css` | Colours, type scale, spacing, shape, duration, reduced-motion override |

```mermaid
graph TB
    HTML["index.html<br/>loads tokens.css, components.css, shell.css"]
    CORE["js/core.js<br/>Proto.group / Proto.screen / fmt / esc / el"]
    STATE["js/state.js<br/>Proto.state frozen store"]
    ICONS["js/icons.js<br/>Proto.icon / stars / markers"]
    COMP["js/components.js<br/>currencyBar / ring / compass / bindSheet / art*"]
    SHELL["js/shell.js<br/>go / back / toast / show / loadScript/loadStyle"]
    GROUPS["screens/*/index.js<br/>Proto.group(...)"]
    SCREENJS["screens/<group>/<file>.js<br/>Proto.screen(id,{mount,triggers})"]
    CSS["css/components.css<br/>c-panel c-btn c-chip c-tabs ..."]

    HTML --> SHELL
    HTML --> CORE
    HTML --> STATE
    HTML --> ICONS
    HTML --> COMP
    SHELL --> GROUPS
    SHELL --> SCREENJS
    SCREENJS --> CORE
    SCREENJS --> STATE
    SCREENJS --> ICONS
    SCREENJS --> COMP
```

**Diagram sources**
- [index.html:1-38](../../../../ui-prototype/index.html#L1-L38)
- [js/core.js:25-93](../../../../ui-prototype/js/core.js#L25-L93)
- [js/shell.js:1-424](../../../../ui-prototype/js/shell.js#L1-L424)
- [screens/core/index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)

## Routing, Stage Scaling and Keyboard Navigation

### Routing

Routing and window handling live in `show`, `setHash`, `defaultScreen` and the `hashchange` listener in `js/shell.js`:

- `setHash(id, push)` writes `history.pushState` / `replaceState`, falling back to direct `location.hash` assignment on failure.
- `show(id, opts)` resolves `Proto.screens[id]`, warns and toasts for unknown ids, appends `activeId` to the trail when `opts.push` transitions between different screens, synchronises the nav, persists the hash, then either lazily loads the group's `.js` / `.css` pair via `Promise.all` or resolves immediately.
- On load success it calls `swap()`, which runs `unmount()` (invoking the previous cleanup inside try/catch), replaces the `stage__screen` class with the lower-cased id plus `data-screen`, then branches: no `entry.file` → pending frame; `entry.file` but no `entry.def` → pending frame with an explanation; otherwise call `entry.def.mount(screenEl)` and store the returned cleanup. On mount error it catches and renders `renderError`. Triggers are always re-rendered, focus is restored if it was inside the screen, and the live region is updated with id/name and the pending note.
- `defaultScreen()` prefers `location.hash.slice(1)` if valid, otherwise iterates groups in order and returns the first screen whose `file` is set, falling back to the first declared screen when no built screen exists.
- The `hashchange` handler guards against `expectedHash` already being set (so programmatic navigation does not re-enter itself), ignores empty or active-hash segments, and pops from the trail if the user navigated back to the previous page.

Because `Proto.go` accepts an arbitrary id and falls through to a pending frame rather than crashing, callers only need a valid id; the shell does the rest.

```mermaid
sequenceDiagram
    participant User as "User"
    participant Shell as "Shell (js/shell.js)"
    participant Registry as "Proto.screens"
    participant Loader as "loadScript / loadStyle"
    participant Entry as "Entry.def.mount"

    User->>Shell: Proto.go("C2")
    Shell->>Shell: show(id, {push:true})
    Shell->>Registry: look up entry
    alt entry.file exists
        Shell->>Loader: loadScript(screens/c/c2-combat-hud.js)
        Shell->>Loader: loadStyle(screens/c/c2-combat-hud.css)
        Loader-->>Shell: Promise resolved
        Shell->>Entry: entry.def.mount(stageScreen)
        Entry-->>Shell: cleanup function
        Shell->>Shell: unmount() previous if any
        Shell->>Shell: renderTriggers(entry)
    else entry is pending
        Shell->>Shell: renderPending(entry)
    end
    Shell->>Shell: history.pushState("#C2")
```

### Stage scaling

`fit()` measures the `stage-area` client rect minus computed padding, divides by the constants `STAGE_W = 844` and `STAGE_H = 390`, and applies the result as both `--s` on `stage-fit` and `--stage-scale` on `documentElement`. A `ResizeObserver` is installed when available and a fallback `resize` listener is attached. `?scale=N` overrides the ratio to an exact multiplier clamped to `[0.25, 3]`, which is useful for pixel review. Only `fit()` touches the DOM, keeping layout recalculation off the hot path.

### Pending frame and error handling

Two renderers distinguish "not yet implemented" from "implementation crashed":

- `renderPending(entry, reason)` builds a panel inside a `pending` wrapper. It prints `Pending screen`, the id and name, and a paragraph giving the concrete folder and filenames to create (`screens/<group>/<file>.js` and the corresponding `.css`) plus the `file: '<file>'` declaration needed in the group index. An optional `reason` appears in a secondary error paragraph.
- `renderError(entry, err)` builds a panel headed "Screen failed to mount" and prints the thrown error message verbatim.

Both exist so a developer never sees a blank frame on a missing implementation. `show` passes the original `err.message` as the reason when lazy loading fails, and passes `'The script loaded but never called Proto.screen("' + id + '").'` when the module ran but did not register itself.

```mermaid
flowchart TD
    Start([Proto.go(id)]) --> Lookup["Resolve entry = Proto.screens[id]"]
    Lookup --> Found{"entry found?"}
    Found -->|No| Warn["console.warn + Proto.toast('Unknown screen ...')"]
    Found -->|Yes| UpdateTrail["trail.push(activeId) if push and different"]
    UpdateTrail --> Sync["activeId = id, activeGroup = group, syncNav()"]
    Sync --> Hash["setHash(id, push)"]
    Hash --> HasFile{"entry.file set?"}
    HasFile -->|No| SwapPending["unmount(), renderPending(entry)"]
    HasFile -->|Yes| Load["Promise.all(loadScript + loadStyle)"]
    Load --> Ready{"load succeeded?"}
    Ready -->|No| RenderErr["entry.error = err<br/>renderError(entry, reason)"]
    Ready -->|Yes| Mount["entry.def.mount(screenEl)"]
    Mounted{"throw?"}
    Mounted -->|Yes| CaptureErr["console.error + renderError(entry)"]
    Mounted -->|No| StoreCleanup["current = { entry, cleanup }"]
    StoreCleanup --> Triggers["renderTriggers(entry)"]
    Triggers --> Focus["restore focus if it was inside"]
    Focus --> Live["set #live aria-live text"]
    Live --> Resolve["resolve Proto.ready"]
    Resolve --> Done([screen ready])
    Warn --> Done
    RenderErr --> Done
    CaptureErr --> Done
```

**Section sources**
- [js/shell.js:1-200](../../../../ui-prototype/js/shell.js#L1-L200)
- [js/shell.js:201-424](../../../../ui-prototype/js/shell.js#L201-L424)

## Shared State (`Proto.state`)

`js/state.js` exposes `Proto.state`, built around a frozen deep clone of a `DEFAULTS` literal holding `currencies`, `quest` and `waypoint`. A second frozen snapshot is produced on every change, so subscribers receive a stable read-only object. Notably, subscribers receive the **same** reference across notifications rather than a new object, which keeps equality checks trivial but means mutation inside a subscriber must be done carefully.

### API table

| Call | Purpose |
| --- | --- |
| `Proto.state.get()` | Returns the current frozen snapshot (`currencies`, `quest`, `waypoint`); treat it as read-only |
| `Proto.state.addCurrency(key, amount)` | Increments one counter — `credits`, `cells` or `prisms`; returns the new value or `null` on unknown key; `cells` is clamped to `[0, cellsMax]`, all others to `[0, Infinity]` |
| `Proto.state.setTrackedQuest({ id, title, objective, status })` | Replaces the tracked quest shown by A2's quest tracker |
| `Proto.state.setWaypoint({ name, distance })` | Replaces the waypoint (pass `null` to clear it) |
| `Proto.state.update({ inbox: { read: true } })` | Shallow merges top-level keys; dispatches a changed-set notification to subscribers |
| `Proto.state.update({ myKey: value })` | Any other cross-screen value kept in memory |
| `Proto.state.subscribe(function (state, changedKeys) {})` | Appends a listener; returns an unsubscribe function |
| `Proto.state.onReset(function () {})` | Registers a callback run after "Reset demo data"; returns an unsubscribe. For screen-local state that a reset should restore |
| `Proto.state.reset()` | Restores defaults, drops screen-local keys added at runtime, notifies subscribers and invokes reset listeners inside try/catch |

### Shape and defaults

The store tracks:

- `currencies.credits` — number, top-bar pill 1. Default seeded by the prototype is `1459000`.
- `currencies.cells` — number, top-bar pill 2, shown alongside `currencies.cellsMax`. Defaults `250` and `800`.
- `currencies.prisms` — number, top-bar pill 3. Default `12480`.
- `quest` — `{ id, title, objective, status: 'active' | 'complete' }`. Defaults to *The Hollow Relay* with objective *Reach the relay vault*.
- `waypoint` — `{ name, distance } | null`. Defaults to *Relay Vault*, distance `217`.
- `inbox` — `{ read: true } | absent`. Intentionally absent until a screen sets it (A2's dispatch sheet), so consumers guard for existence.

Any screen may keep its own keys here too (see `daily` in B3). The design intent is explicit in the file header: anything that must survive leaving a screen belongs in the state rather than local variables.

Subscribers are notified with `(snapshot, changedKeys)` where `changedKeys` is the array of keys whose values differed, and every notify call is wrapped in try/catch so one failing subscriber cannot silence the rest. Reset listeners are likewise wrapped individually.

**Section sources**
- [js/state.js:1-165](../../../../ui-prototype/js/state.js#L1-L165)

## Shell API Surface (`Proto.*`)

Everything hangs off `window.Proto`, created once by `js/core.js` and extended by every other script. The shell contributes `go`, `back` and `toast`, while the core module contributes `version`, `groups`, `screens`, `group`, `screen`, `fmt`, `esc`, `el` and `reducedMotion`; `js/icons.js` adds `icon`, `stars` and `markers`; `js/components.js` adds `currencyBar`, `ring`, `compass`, `bindSheet`, `art`, `itemArt`, `artOrIcon`, `wellArt`, `faceArt` and `clanArt`.

### Registry and declarations

- `Proto.VERSION` — string marker (`'0.1.0'`) for quick identification.
- `Proto.groups` — ordered array of `{ key, label, screens }` populated exclusively by `Proto.group()`.
- `Proto.screens` — id → entry lookup.
- `Proto.group(key, label, screens)` — validates entries requiring an `id` and `name`, rejects duplicates, stores a minimal entry object keyed by id, and returns the created group. `screens` entries are `{ id, name, file }` where `file` is the basename of the screen's `.js` / `.css` inside the group folder; omitting it marks the screen pending.
- `Proto.screen(id, def)` — looks up the existing entry and attaches `{ mount, triggers }` as `entry.def`. Calling `Proto.screen()` before the group is registered logs an error; the caller receives `undefined` rather than throwing, because the check short-circuits.

### Helpers and shell surface

| Call | Purpose |
| --- | --- |
| `Proto.go(id)` | Open a screen (pending ones open the pending frame) |
| `Proto.back()` | Return to the previous screen, or to A2 |
| `Proto.toast(msg)` | Short confirmation inside the stage; use sparingly |
| `Proto.fmt(n)` | Format a number with `toLocaleString('en-US')` and rounding |
| `Proto.esc(text)` | Escape `& < > " '` for safe HTML insertion |
| `Proto.el(html)` | Parse an HTML string via a template node and return its first element child |
| `Proto.reducedMotion()` | `true` when `prefers-reduced-motion: reduce` matches |
| `Proto.icon(name, cls)` | Render an inline `<svg>` glyph 24 × 24 with `class="c-ico"` plus any passed class, `aria-hidden="true"`, `focusable="false"` |
| `Proto.stars(filled, total)` | Five `c-ico` stars (default `total` to 5) with `is-off` on unused ones, wrapped in a `c-stars` span carrying an `img` role and a human-readable aria label |
| `Proto.markers` | Map marker glyphs (`player`, `objective`, `hostile`) shared by A2 and A4 |
| `Proto.ring({ size, value, max, num, unit })` | SVG ring gauge markup using stroke-dasharray rotated −90°; `size` defaults to 104, `r = mid - 13` leaves room for the tick ring |
| `Proto.compass()` | SVG strip (260 × 32) with ticks every 5° from −50° to 50°, long ticks every 15°, cardinal labels and degree numbers, centre caret path; whole group is `aria-hidden` |
| `Proto.currencyBar(host)` | Three top-bar pills for `credits`, `cells`, `prisms`; reads initial values, paints them, subscribes to `currencies` changes and bumps the display when any pill differs; clicks navigate to `B2`. Returns a cleanup function that clears per-pill timers |
| `Proto.bindSheet(sheetEl, close)` | Saves `document.activeElement`, focuses the first focusable descendant matching buttons / inputs / links / `[tabindex]`, installs an Escape-close handler and Tab trap within the sheet, and returns a cleanup function removing the listener and restoring focus |
| `Proto.art(file, cls)` | `<img data-art="ai">` markup pointing at `assets/art/web/<file>`; paths are relative to `index.html` so `file://` works |
| `Proto.itemArt(icon)` | Looks up an item art path through the fixed `ITEM_ART` table keyed by icon name; returns `null` when absent |
| `Proto.artOrIcon(file, icon, cls, face)` | Renders an art slot when `file` is truthy (wrapping the image in a `c-art c-art--fill` with optional `c-art--face`), otherwise falls back to the inline icon plus a `c-ph__tag c-ph__tag--sm` placeholder tag |
| `Proto.wellArt(icon, cls)` | Typed convenience over `artOrIcon` reading from `ITEM_ART` |
| `Proto.faceArt(name, icon)` | Typed convenience over `artOrIcon` reading from the `PORTRAIT` table (Maren Voss, Ysolde Krenn, Orik Dane, Tamsin Hale, Halvard Brenn, Bryn Oakhaven, Soren Vale, Ilse Marrow, Kestrel_Guard, EmberScout, Trainer) |
| `Proto.clanArt(name, icon)` | Typed convenience over `artOrIcon` reading from the `CLAN` table (Ember Crown, Kestrel Guard, First Light, Iron Vigil, Dusk Talon, Tide Wyrm, Ashen Ring) |

An unknown `icon` name logs `unknown icon "<name>"` and returns a small square path, so screens never render nothing.

**Section sources**
- [js/core.js:25-93](../../../../ui-prototype/js/core.js#L25-L93)
- [js/shell.js:1-200](../../../../ui-prototype/js/shell.js#L1-L200)
- [js/icons.js:1-121](../../../../ui-prototype/js/icons.js#L1-L121)
- [js/components.js:1-280](../../../../ui-prototype/js/components.js#L1-L280)

## Screen Groups and Pending Frames

Each group file calls `Proto.group(...)` with a short key, a display label and an array of screen entries. The entry shape is `{ id, name, file }` where `file` is optional — omitting it marks the screen as pending. The four groups are:

| Group key | Label | Entries | Ids |
| --- | --- | --- | --- |
| `core` | Core loop | 5 | A1 main menu, A2 in-game HUD, A3 inventory / character, A4 map, A5 settings |
| `economy` | Economy | 4 | B1 shop, B2 currency packs, B3 daily rewards, B4 battle pass / season track |
| `combat` | Combat and progression | 4 | C1 missions, C2 combat HUD, C3 results screen, C4 upgrades / skills |
| `social` | Social | 5 | D1 friends, D2 chat, D3 clan, D4 leaderboards, D5 profile |

All 18 entries currently carry a `file` because the README states every screen is built. When a screen is under development, leaving `file` off produces a friendly "pending" panel telling the author exactly which files to create and where to declare the `file:` value. Arrowing across group tabs selects the first built screen; a group that has none built stays on its previously active screen.

### Per-screen pending behaviour

When navigation targets an unimplemented screen, `show` skips the lazy load entirely, sets the screen class and calls `renderPending`. That renderer prints the id, name and the exact commands required to build it: create the `.js` and `.css` under `screens/<group>/` and set `file` on the entry in `screens/<group>/index.js`. The switcher counts built screens with `group.screens.filter(function (s) { return !!s.file; }).length` and shows `built/total` in the tab label, so you can tell at a glance which screens are still pending. This is why the shell remains usable while the project grows: the shell is a first-class artefact even before every screen is wired up.

**Section sources**
- [screens/core/index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)
- [screens/economy/index.js:1-14](../../../../ui-prototype/screens/economy/index.js#L1-L14)
- [screens/combat/index.js:1-14](../../../../ui-prototype/screens/combat/index.js#L1-L14)
- [screens/social/index.js:1-15](../../../../ui-prototype/screens/social/index.js#L1-L15)

## Three-Step Workflow for Adding a Screen

Adding a screen requires touching only three things inside that screen's group folder, with no global changes and no build tool:

1. **Create `screens/<group>/<file>.js`.** The file name is lower-case, starts with the screen id and uses hyphens, for example `a1-main-menu.js`. It calls `Proto.screen('AX', { mount(root) { root.innerHTML = ... ; /* register listeners; start any animations */ return function () { /* cleanup: timers, subscriptions */ }; } });` optionally followed by a `triggers` array describing demo buttons shown in the switcher: `[{ label: 'Show unread notice', run: function () { /* ... */ } }]`. Returning a cleanup function is mandatory so the shell can free it during `unmount()`.
2. **Create `screens/<group>/<file>.css`.** Prefix every selector with the screen id (for example `a1-`). Read colours, sizes and spacing from the tokens; reuse the component classes. If the component layer lacks something, define it here and flag it in your report.
3. **Edit `screens/<group>/index.js`** and set `file` on the screen's entry: `{ id: 'A1', name: 'Main menu', file: 'a1-main-menu' }`. The shell loads the `.js` and `.css` the first time the screen is opened.

Screens never edit the shell or any sibling screen's subtree. The contract enforced by the shell is that a mount fills `root` and returns a cleanup function; any trigger callbacks mutate `Proto.state` rather than reaching into DOM.

**Section sources**
- [README.md:35-70](../../../../ui-prototype/README.md#L35-L70)
- [js/shell.js:1-40](../../../../ui-prototype/js/shell.js#L1-L40)

## Component Class Reference

| Class | Use |
| --- | --- |
| `c-panel`, `--glass`, `--hud`, `--dots` | Chamfered panel surface; `--glass` tints translucently, `--hud` positions it in HUD chrome, `--dots` applies the dot grid texture |
| `c-btn`, `--primary`, `--gold`, `--dark`, `--block`, `--short` | 44 px button with double-line frame; `--short` renders a price the player cannot afford |
| `c-chip`, `--hot`, `--limited`, `--teal`, `--gold` | Status chip; `--hot` / `--limited` are lightened versions of the token status colours so white text stays readable |
| `c-row`, `--glass`, `--btn`, `--dim`, `--compact`, `--tight`; `__ico`, `__label`, `__value` | Generic list row; `--compact` is the 26 px row and `--tight` is its alias with 6 px side padding |
| `c-glass`, `c-selected` | Glass surface applied to a row, button or tile; `c-selected` stacks on top as the selected surface |
| `c-card`, `--current`, `--claimed`, `--locked`; `__head`, `__num`, `__unit`, `__hatch`, `__label` | Reward card; fill uses `--card-teal-deep` with gold numerals |
| `c-tile`, `--selected`, `--cooling`, `--locked`, `[aria-pressed="true"]`; `__sweep`, `__cd` | Skill or item tile; `--cooling` applies the cooldown overlay |
| `c-well`, `--lg`; `c-qty`; `c-mat--short` | Item well and quantity chip; `c-mat--short` turns the chip red |
| `c-slot`, `--empty`; `__lv`, `__empty` | Equipment slot, dashed X when empty |
| `c-tabs` > `c-tab[aria-selected]`; `c-tabs--dock` | Horizontal tab bar; `--dock` pins it to the bottom-left edge |
| `c-rail-list` > `c-rail[aria-selected]`, `__text`, `__name` | Vertical rail tab container; the selected rail carries `is-active` on the parent and `aria-selected` on the row |
| `c-side`, `__head` | Right-hand detail panel |
| `c-actions` | Bottom-right button row |
| `c-act` | Round HUD action button |
| `c-ring` | Container for `Proto.ring`, sized via `--ring-size` |
| `c-compass-frame` | Placement anchor for the compass strip at the top of a HUD |
| `c-mapmarks` | Container that styles the `Proto.markers` shapes: block, road, objective, hostile, player |
| `c-chrome`, `c-title`, `c-title--hero`, `c-title--plate`; `c-back`, `c-close` | Top chrome area; `--plate` is a title on a scene plate with a scrim chip |
| `c-heading` | 20 px heading inside a panel, sheet or card |
| `c-sec`, `__rule`, `__sub`, `__sub--count`, `__count` | Section header such as `STATUS ---- / Data Sync`; `__sub--count` is a 13 px sub-label carrying a count |
| `c-bar`, `--danger`, `--gold`, `--ticks`; `__fill` | Progress bar filled by setting `--p` on 0–100; `--danger` and `--gold` recolour, `--ticks` overlays tick marks |
| `c-emblem`, `--sky`, `--danger`, `--plain`; `c-stars` | Emblem and star row |
| `c-brk` | Corner brackets wrapping an element (tiles, map buttons, etc.) |
| `c-stageframe`, `__rail--l`, `__rail--r`; `c-microblock` | Edge framing rails for the stage; combined with `--edge-menu: 20px` on menu screens so rails stay clear |
| `c-sheet`, `__panel`, `__head`, `__title`, `__body`, `__actions` | Modal sheet inside the stage; use `c-sheet` with `hidden` until `bindSheet` reveals it |
| `c-ph`, `--scene`, `--plate`; `__tag`, `__tag--sm` | Art placeholder, always tagged; `--plate` is the framed plate whose SVG fills it |
| `c-art`, `--scene`, `--fill`, `--contain`, `--face` | Frame for generated art; the nested `<img>` carries `data-art="ai"` |
| `c-hatch`, `c-micro`, `c-micro--lg`, `c-ico`, `c-ico--sm`, `c-ico--chev` | Primitives: hatch texture, micro typography and small / chevron icon variants |

**Section sources**
- [README.md:140-195](../../../../ui-prototype/README.md#L140-L195)

## Inline SVG Icon List

The icon catalogue in `js/icons.js` is flat and Pascal-style; there is no hierarchy, no namespace and no default class beyond `c-ico` plus any passed `cls`. The full list is:

`back close chevronUp chevronDown chevronLeft chevronRight plus check lock search credits cells prisms mail log shield bust expand chat calendar gift flame link send squad blade info medal stats hp atk crit spd eva power bolt skillLance skillWard skillNova skillSweep target player objective hostile pin chest vial cog crystal orb core plate emblem star`

Map glyphs belong to `Proto.markers`, not `Proto.icons`:

| Glyph | Meaning | Notes |
| --- | --- | --- |
| `player` | Player position | Derives from the diamond `objective` path rather than reusing it directly |
| `objective` | Objective marker | Base shape used by the mini-map |
| `hostile` | Hostile entity | Extends `objective` with an extra cross mark |

Each screen styles its own `is-player-ring`, `is-objective`, `is-hostile`, `is-hostile-mark` classes.

**Section sources**
- [js/icons.js:1-121](../../../../ui-prototype/js/icons.js#L1-L121)

## Where Each Concern Lives

| Concern | File(s) | Notes |
| --- | --- | --- |
| Shell layout | `css/shell.css`, `js/shell.js`, `index.html` | `nav.sw` switcher, `main.stage-area` viewport, `div.stage-fit` scaler, `div.stage` container |
| Tokens | `css/tokens.css` | Fonts, stage geometry, palette, surfaces, lines/text/status, textures, type scale, spacing, motion and glow |
| Components markup/styling | `css/components.css` | All `c-*` classes listed above |
| Component behaviour | `js/components.js` | `currencyBar`, `ring`, `compass`, `bindSheet`, `art`, `itemArt`, `artOrIcon`, `wellArt`, `faceArt`, `clanArt` |
| Icon catalogue | `js/icons.js` | `Proto.icons`, `Proto.icon`, `Proto.stars`, `Proto.markers` |
| Shared state | `js/state.js` | `Proto.state` store described above |
| Core namespace | `js/core.js` | `Proto.group`, `Proto.screen`, `Proto.fmt`, `Proto.esc`, `Proto.el`, `Proto.reducedMotion` |
| Generated art provenance | `assets/art/MANIFEST.md` | One row per delivered file covering pixels, bytes, target screens, slot, prompt and provenance |

**Section sources**
- [css/tokens.css:1-172](../../../../ui-prototype/css/tokens.css#L1-L172)
- [assets/art/MANIFEST.md:1-24](../../../../ui-prototype/assets/art/MANIFEST.md#L1-L24)

## Rules Governing Screens

These rules come from the prototype README and are enforced through the token file rather than ad hoc decisions:

- **Type.** Text a player must read is 13 px or larger. 8–9 px is decorative micro labelling and never the only carrier of meaning.
- **Touch.** Every tappable element is at least 44 × 44 px.
- **Colour.** Read tokens only. Gold is for premium and currency, teal for "current", indigo for "selected", red for danger. `--text-dim` is for dark surfaces; light cards use `--ink`.
- **Layout.** Edge chrome anchors to the stage edges. Content the reference centres stays inside the 693 px safe area. Menu screens set `--edge-menu: 20px` so the frame rails stay clear.
- **Art.** Scene, portrait, item and clan-crest art is original generated concept art, listed with its prompts and provenance in `assets/art/MANIFEST.md`; no reference-board art is used. The `<img>` that renders it carries `data-art="ai"`; a slot with no art yet keeps its CSS/SVG placeholder and its tag. This supersedes the earlier placeholders-only rule.
- **Motion.** 150–250 ms, `--ease`, glow-in, no bounce. `prefers-reduced-motion` is honoured by the token file and by `Proto.reducedMotion()`.
- **Feedback.** A state change shows on the element itself; toasts are the exception.
- **Copy.** English, invented names. Do not use names from the reference boards.

### Where this departs from the brief

The design document notes these deviations explicitly:

- The stage is 844 × 390 and the type scale is re-derived for it.
- The primary CTA gradient is darkened to `#636bc9 -> #3b46ab` so white 13 px labels reach 4.5:1; the measured light end is kept as the highlight colour.
- The current reward card is filled with a deep teal (`--card-teal-deep`) so the gold numeral stays legible; `--card-teal` remains the glow and line.
- The `HOT` and `LIMITED` chips are darkened for the same reason.
- Widgets over a scene use a dark scrim (`--panel-hud`), not the glass plate.
- B4's Drift Dock Raid starts with 6 of 8 levels claimed, so the board shows claimed, current and locked cards and the first claim pays level 7 (1,000 credits); nothing outside B4 reads the track totals.
- The switcher offers per-screen demo triggers for states that have no natural tap, such as health damage and quest completion.

**Section sources**
- [README.md:196-219](../../../../ui-prototype/README.md#L196-L219)

## Troubleshooting Guide

### Blank frames on failed mounts

If a screen appears completely empty, inspect two places first. `renderError(entry, err)` prints the thrown error message directly under a "Screen failed to mount" heading, so the cause is visible on stage rather than lost. If the file failed to load, `renderPending(entry, reason)` receives the loader's `err.message` instead, so the console warning about the missing asset plus the displayed message together identify the problem. Common causes are a misspelled `file` value in the group index, a typo in the `Proto.screen('ID', ...)` id, or a screen that calls `Proto.screen()` before its group entry exists.

A subtle case: if the script loaded successfully but never called `Proto.screen()`, the shell treats the absence of `entry.def` as pending and renders `The script loaded but never called Proto.screen("<id>").`. This is why `mount` must run at module scope (or be invoked synchronously from a module-level function) rather than being deferred to a later callback.

**Section sources**
- [js/shell.js:230-360](../../../../ui-prototype/js/shell.js#L230-L360)

### Missing icons

`Proto.icon(name, cls)` logs `unknown icon "<name>"` and returns a small square path. If a screen renders blank squares where icons should be, look up the spelling against the catalogue above — the names are Pascal-style compound strings such as `skillLance`, `skillWard`, `skillNova`, `skillSweep`, `creditS`, `cells`, `prisms`, `target`, `player`, `objective`, `hostile`, `pin`, `chest`, `vial`, `cog`, `crystal`, `orb`, `core`, `plate`, `emblem` and `star`. Note that `Proto.markers` is a separate object from `Proto.icons`; map glyphs must be taken from `markera.player`, `markera.objective` or `markera.hostile`, not from the icon map.

**Section sources**
- [js/icons.js:100-121](../../../../ui-prototype/js/icons.js#L100-L121)

### Font loading from `file://`

The font `@font-face` rules in `css/tokens.css` reference fonts two levels up through `../fonts/SUIT-Variable.woff2` and `../fonts/ChakraPetch-*.woff2`. That relative path assumes the CSS is served from the repository root or that `ui-prototype` is opened as a folder so `..` resolves correctly. When `index.html` is opened directly from the filesystem, some browsers refuse cross-origin font resources depending on security policy, and the `--font-display: swap` flag means the text may briefly render in the system fallback. Serve the directory with a local server instead:

```
python -m http.server 8765 --bind 127.0.0.1 --directory ui-prototype
```

Once served, the `.woff2` URLs resolve relative to the document and fonts load normally.

**Section sources**
- [css/tokens.css:17-52](../../../../ui-prototype/css/tokens.css#L17-L52)
- [README.md:10-20](../../../../ui-prototype/README.md#L10-L20)

### Stale demo data

Because the store is in memory, `reset()` restores the `DEFAULTS` object and drops any screen-local keys written at runtime (for example `inbox` or a fight-in-progress counter). However, anything held in a screen's local variables that is not backed by `Proto.state` survives a reset silently. For screen-local state that genuinely needs restoration, use `Proto.state.onReset(fn)` and re-initialise inside the listener; the library calls these functions inside try/catch after notifying subscribers. The "Reset demo data" button in the switcher calls `Proto.state.reset()` and then shows a confirmation toast.

If data appears stuck (for example the unread dot on A1's notice never toggles), verify the screen writes to `Proto.state.update({ menu: { last, unread } })` rather than a local variable, and that the subscription key includes `menu`.

**Section sources**
- [js/state.js:130-165](../../../../ui-prototype/js/state.js#L130-L165)
- [js/shell.js:160-180](../../../../ui-prototype/js/shell.js#L160-L180)

### Navigating to an unimplemented screen

Going to a screen whose group entry lacks a `file` does not crash. `show` skips the lazy load entirely, sets the screen class and calls `renderPending`, which prints the id, name and the exact commands required to build it: create the `.js` and `.css` under `screens/<group>/` and set `file` on the entry in `screens/<group>/index.js`. The switcher counts built screens with `group.screens.filter(function (s) { return !!s.file; }).length` and shows `built/total` in the tab label, so you can tell at a glance which screens are still pending. Arrowing across group tabs calls `activateGroup` with `openScreen = true`, which selects the first built screen — so a group that has none built stays on its previously active screen.

**Section sources**
- [js/shell.js:240-300](../../../../ui-prototype/js/shell.js#L240-L300)

### Unknown screen id

Passing an id that was never declared through `Proto.group()` routes to the unknown-screen branch, which logs a warning and shows a toast naming the requested screen. Because shells accept any id string, this is a common mistake when copy-pasting IDs between groups; confirm the id against the correct group's index file.

**Section sources**
- [js/shell.js:280-320](../../../../ui-prototype/js/shell.js#L280-L320)

## Conclusion

The Lantern Order prototype succeeds as a self-contained design and interaction artefact precisely because its boundaries are tight. The shell owns scaling, routing, loading and presentation; the core module owns registration and escaping; the state module owns a frozen snapshot store with a documented API; the icon and component modules own reusable markup generators; and each screen file owns only its own subtree plus a cleanup function. Adding a screen therefore requires touching only three things inside that screen's group folder — the `.js`, the `.css` and the group index — with no global changes and no build tool.

The design tokens concentrate every colour, type size, spacing unit, shape and duration in one place, and the screen rules translate them into enforceable constraints: 13 px minimum body text, 8–9 px decorative only, 44 × 44 px touch targets, tokens-only colour usage, a 693 px centred safe area, original generated art recorded with prompt and provenance, 150–250 ms easing-based motion with no bounce that honours `prefers-reduced-motion`, element-local feedback, and English copy with invented names. The pending frame mechanism guarantees that an unfinished screen degrades into actionable guidance rather than a blank void, and `Proto.state.onReset` gives screen authors a hook for any transient local state that must survive a reset. Together these make the prototype safe to extend, easy to audit and reliable enough to drive decisions without a compiled product behind it.