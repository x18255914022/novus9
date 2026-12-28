---
title: "Screen Inventory by Group"
source: qoder-repowiki
slug: "ui-prototype-screen-inventory"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "ui-prototype-legacy"
---
# Screen Inventory by Group

<cite>
**Referenced Files in This Document**
- [ui-prototype/screens/core/index.js](../../../../ui-prototype/screens/core/index.js)
- [ui-prototype/screens/economy/index.js](../../../../ui-prototype/screens/economy/index.js)
- [ui-prototype/screens/combat/index.js](../../../../ui-prototype/screens/combat/index.js)
- [ui-prototype/screens/social/index.js](../../../../ui-prototype/screens/social/index.js)
- [ui-prototype/js/shell.js](../../../../ui-prototype/js/shell.js)
- [ui-prototype/js/state.js](../../../../ui-prototype/js/state.js)
- [ui-prototype/js/components.js](../../../../ui-prototype/js/components.js)
- [ui-prototype/js/core.js](../../../../ui-prototype/js/core.js)
- [ui-prototype/screens/core/a1-main-menu.js](../../../../ui-prototype/screens/core/a1-main-menu.js)
- [ui-prototype/screens/core/a2-hud.js](../../../../ui-prototype/screens/core/a2-hud.js)
- [ui-prototype/screens/core/a3-inventory.js](../../../../ui-prototype/screens/core/a3-inventory.js)
- [ui-prototype/screens/core/a4-map.js](../../../../ui-prototype/screens/core/a4-map.js)
- [ui-prototype/screens/core/a5-settings.js](../../../../ui-prototype/screens/core/a5-settings.js)
- [ui-prototype/screens/economy/b1-shop.js](../../../../ui-prototype/screens/economy/b1-shop.js)
- [ui-prototype/screens/economy/b2-currency-packs.js](../../../../ui-prototype/screens/economy/b2-currency-packs.js)
- [ui-prototype/screens/economy/b3-daily-rewards.js](../../../../ui-prototype/screens/economy/b3-daily-rewards.js)
- [ui-prototype/screens/economy/b4-battle-pass.js](../../../../ui-prototype/screens/economy/b4-battle-pass.js)
- [ui-prototype/screens/combat/c1-missions.js](../../../../ui-prototype/screens/combat/c1-missions.js)
- [ui-prototype/screens/combat/c2-combat-hud.js](../../../../ui-prototype/screens/combat/c2-combat-hud.js)
- [ui-prototype/screens/combat/c3-results.js](../../../../ui-prototype/screens/combat/c3-results.js)
- [ui-prototype/screens/combat/c4-upgrades.js](../../../../ui-prototype/screens/combat/c4-upgrades.js)
- [ui-prototype/screens/social/d1-friends.js](../../../../ui-prototype/screens/social/d1-friends.js)
- [ui-prototype/screens/social/d2-chat.js](../../../../ui-prototype/screens/social/d2-chat.js)
- [ui-prototype/screens/social/d3-clan.js](../../../../ui-prototype/screens/social/d3-clan.js)
- [ui-prototype/screens/social/d4-leaderboards.js](../../../../ui-prototype/screens/social/d4-leaderboards.js)
- [ui-prototype/screens/social/d5-profile.js](../../../../ui-prototype/screens/social/d5-profile.js)
- [ui-prototype/assets/art/MANIFEST.md](../../../../ui-prototype/assets/art/MANIFEST.md)
- [ui-prototype/README.md](../../../../ui-prototype/README.md)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Shell Routing and the Pending Frame](#shell-routing-and-the-pending-frame)
4. [Shared State Surface](#shared-state-surface)
5. [Component Helpers Used by Screens](#component-helpers-used-by-screens)
6. [Detailed Screen Inventory by Group](#detailed-screen-inventory-by-group)
7. [Cross-Screen State and Dependencies](#cross-screen-state-and-dependencies)
8. [Screenshot and Art Asset Pipeline](#screenshot-and-art-asset-pipeline)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)
11. [Appendices](#appendices)

## Introduction

This document is a complete inventory of all 18 prototype screens organized across four groups: Core loop (A), Economy (B), Combat and progression (C), and Social (D). For every screen it states the file name, its group-assigned id, the human-readable name as listed in its group index, the expected CSS class prefix derived from that id, the sibling folder where it must be registered, and whether it is fully built or still pending.

Two concepts drive this page. First, the **pending frame**: any entry whose `file` property is omitted opens a structured "Pending screen" instruction instead of a blank frame — that is how partially implemented features are visually tracked during construction. Second, the **shared state surface** exposed on `Proto.state`, which keeps currency counters, quests, waypoints, and per-screen data consistent when screens navigate into and out of each other.

Every screen registers itself with `Proto.screen(id, { mount, triggers })`; the shell discovers groups through `Proto.groups`, mounts the matching entry, injects optional trigger buttons, and exposes `api` to those triggers.

[Section sources]
- [ui-prototype/screens/core/index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)
- [ui-prototype/screens/economy/index.js:1-14](../../../../ui-prototype/screens/economy/index.js#L1-L14)
- [ui-prototype/screens/combat/index.js:1-14](../../../../ui-prototype/screens/combat/index.js#L1-L14)
- [ui-prototype/screens/social/index.js:1-15](../../../../ui-prototype/screens/social/index.js#L1-L15)

## Project Structure

Screens are grouped by feature area under `ui-prototype/screens/`. Each group has an `index.js` that calls `Proto.group(key, label, [...])` with entries holding `id`, `name`, and — when implemented — `file`. The group key (`core`, `economy`, `combat`, `social`) doubles as the folder name; `Proto.go` resolves `<group>/<file>` paths.

| Group | Key | Label | Folder | Registration |
|---|---|---|---|---|
| A - Core loop | `core` | `Core loop` | `screens/core` | [index.js](../../../../ui-prototype/screens/core/index.js#L10-L15) |
| B - Economy | `economy` | `Economy` | `screens/economy` | [index.js](../../../../ui-prototype/screens/economy/index.js#L10-L14) |
| C - Combat and progression | `combat` | `Combat and progression` | `screens/combat` | [index.js](../../../../ui-prototype/screens/combat/index.js#L10-L14) |
| D - Social | `social` | `Social` | `screens/social` | [index.js](../../../../ui-prototype/screens/social/index.js#L10-L15) |

```mermaid
graph TB
    subgraph Shell["shell.js"]
        SWITCHER["Switcher + tabs + panels"]
        ROUTER["show() / Proto.go / Proto.back"]
        LOADER["loadScript + loadStyle"]
        PENDING["renderPending / renderError"]
    end
    subgraph Store["state.js"]
        STORE["Proto.state"]
    end
    subgraph Components["components.js + core.js"]
        HELPERS["currencyBar, ring, compass, art, markers, faceArt, wellArt"]
    end
    subgraph "Group A - Core loop"
        AIDX["core/index.js"]
        A1["a1-main-menu.js"]
        A2["a2-hud.js"]
        A3["a3-inventory.js"]
        A4["a4-map.js"]
        A5["a5-settings.js"]
    end
    subgraph "Group B - Economy"
        BIDX["economy/index.js"]
        B1["b1-shop.js"]
        B2["b2-currency-packs.js"]
        B3["b3-daily-rewards.js"]
        B4["b4-battle-pass.js"]
    end
    subgraph "Group C - Combat"
        CIDX["combat/index.js"]
        C1["c1-missions.js"]
        C2["c2-combat-hud.js"]
        C3["c3-results.js"]
        C4["c4-upgrades.js"]
    end
    subgraph "Group D - Social"
        DIDX["social/index.js"]
        D1["d1-friends.js"]
        D2["d2-chat.js"]
        D3["d3-clan.js"]
        D4["d4-leaderboards.js"]
        D5["d5-profile.js"]
    end
    SWITCHER --> ROUTER --> LOADER
    LOADER --> A1; LOADER --> B1; LOADER --> C1; LOADER --> D1
    ROUTER --> PENDING
    A1 --> STORE; A2 --> STORE; B1 --> STORE; C1 --> STORE
    ROUTER --> COMPONENTS
    HELPERS --> STORE
```

[Diagram sources]
- [ui-prototype/js/shell.js:1-20](../../../../ui-prototype/js/shell.js#L1-L20)
- [ui-prototype/js/shell.js:200-284](../../../../ui-prototype/js/shell.js#L200-L284)

[Section sources]
- [ui-prototype/screens/core/index.js:1-15](../../../../ui-prototype/screens/core/index.js#L1-L15)
- [ui-prototype/screens/economy/index.js:1-14](../../../../ui-prototype/screens/economy/index.js#L1-L14)
- [ui-prototype/screens/combat/index.js:1-14](../../../../ui-prototype/screens/combat/index.js#L1-L14)
- [ui-prototype/screens/social/index.js:1-15](../../../../ui-prototype/screens/social/index.js#L1-L15)

## Shell Routing and the Pending Frame

The shell owns everything outside a screen: the switcher, stage scaling, on-demand loading of screen files, routing, the pending frame, and the toast bar. Screens never need to edit `shell.js`.

### Public API surfaces used by screens

| Call | Purpose |
|---|---|
| `Proto.go(id)` | open a screen; pending screens open the pending frame |
| `Proto.back()` | previous screen, or A2 |
| `Proto.toast(msg)` | short confirmation inside the stage |

### Pending-frame behavior

When the user clicks a switcher entry, the shell reads `entry.file`:

- If `entry.file` is truthy, the button is enabled, and the shell loads both `<group>/<file>.js` and `<group>/<file>.css` via `loadScript` / `loadStyle`. On success it calls `mount(screenEl)` and attaches the optional trigger buttons.
- If `entry.file` is missing, the button still exists but is marked `aria-disabled` and carries a `pending` tag. Clicking calls `Proto.go(entry.id)`; `show()` then renders a framed instruction reading **"Pending screen"** with the exact filenames to create and the location where `file: '<file>'` must be added in `<group>/index.js`.

The same pending panel is also reused when a script fails to call `Proto.screen(id)` (reason: *"The script loaded but never called Proto.screen(...)"*), and when `mount()` throws — that case shows **"Screen failed to mount"** with the thrown message. The sheet failure path uses the same panel too, so a missing stylesheet does not produce a crash; it warns and leaves the screen unstyled.

```mermaid
flowchart TD
    Start(["User clicks switcher entry"]) --> HasFile{"entry.file present?"}
    HasFile -->|Yes| LoadFiles["loadScript + loadStyle<br/>for '<group>/<file>'"]
    HasFile -->|No| Pending["renderPending()<br/>shows 'Pending screen' frame"]
    LoadFiles --> Mounted{"entry.def.mount()<br/>returned without throwing?"}
    Mounted -->|Yes| Show["Attach triggers and focus,<br/>set live-region text"]
    Mounted -->|No| Error["renderError()<br/>shows 'Screen failed to mount'"]
    Show --> End(["Screen visible"])
    Pending --> End
    Error --> End
```

[Diagram sources]
- [ui-prototype/js/shell.js:200-284](../../../../ui-prototype/js/shell.js#L200-L284)
- [ui-prototype/js/shell.js:300-380](../../../../ui-prototype/js/shell.js#L300-L380)

[Section sources]
- [ui-prototype/js/shell.js:1-20](../../../../ui-prototype/js/shell.js#L1-L20)
- [ui-prototype/js/shell.js:200-284](../../../../ui-prototype/js/shell.js#L200-L284)
- [ui-prototype/js/shell.js:300-380](../../../../ui-prototype/js/shell.js#L300-L380)

## Shared State Surface

`js/state.js` provides an in-memory store for values that cross screens. There is no persistence layer: a browser reload starts from the defaults, and the **"Reset demo data"** button in the switcher restores them at any time.

### Default initial data

| Key | Value | Consumed by |
|---|---|---|
| `currencies.credits` | `1459000` | A1/A2 top-bar pill |
| `currencies.cells` | `250` | A1/A2 pill, clamped to `cellsMax` |
| `currencies.cellsMax` | `800` | pillar denominator shown beside cells |
| `currencies.prisms` | `12480` | A1/A2 pill; spending currency for B1/B2/B3/B4/C4 |
| `quest` | `{ id: 'q-hollow-relay', title: 'The Hollow Relay', objective: 'Reach the relay vault', status: 'active' }` | A2 quest tracker; overwritten by C1 |
| `waypoint` | `{ name: 'Relay Vault', distance: 217 }` | A2 distance readout; cleared when A4 clears it |
| `inbox` | `{ read: true }` or absent | A2 dispatch/inbox read flag; dropped by reset |

### API surfaces exercised by screens

| Method | Effect | Notes |
|---|---|---|
| `Proto.state.get()` | Returns the frozen snapshot | Treat as read-only |
| `Proto.state.update(patch)` | Shallow merge of top-level keys; returns the new snapshot | Unknown keys are stored alongside defaults |
| `Proto.state.addCurrency(key, amount)` | Increments one counter; `cells` clamped to `[0, cellsMax]` | Unknown key logs an error and returns `null` |
| `Proto.state.setTrackedQuest(quest)` | Replaces `quest` | Used by C1; A2 reads it |
| `Proto.state.setWaypoint(waypoint)` | Replaces `waypoint`; `null` clears it | Used by A4; A2 reads it |
| `Proto.state.subscribe(fn)` | Notified on every change with `(snapshot, changedKeys)`; returns unsubscribe | Screens subscribe inside `mount()` |
| `Proto.state.onReset(fn)` | Run after "Reset demo data" | Use for local UI state that should restore without remount |
| `Proto.state.reset()` | Rebuilds from `DEFAULTS`, notifies subscribers for every changed key, runs all reset listeners | Drops any screen-added keys not present in `DEFAULTS` |

### Reset semantics worth knowing

`reset()` clones `DEFAULTS` back into place, computes the union of currently known keys (so screen-added keys are reported as changed/dropped), fires all `onReset` listeners, and sets `state` to the fresh frozen object. Values that screens store directly in `Proto.state` but are **not** part of `DEFAULTS` — for example `daily`, `knight`, `settings`, `shop`, `packs`, `pass`, `missions`, `profile` — are dropped and become unreadable again on the next visit unless the screen repopulates them. That is why screens such as B3 (which tracks `daily` sub-keys) and A5 (which writes `settings`) rely on their own subscription cycles rather than expecting persistence beyond a single prototype session.

[Section sources]
- [ui-prototype/js/state.js:1-165](../../../../ui-prototype/js/state.js#L1-L165)

## Component Helpers Used by Screens

`js/components.js` builds or wires behaviour that pairs with classes defined in `css/components.css`. Screens access it through the `Proto` namespace.

| Helper | Called from | Behavior |
|---|---|---|
| `Proto.currencyBar(host)` | A1, A2, B1, B2, B3, B4 | Renders three pills, subscribes to `Proto.state`, animates increments |
| `Proto.ring({ value, max, num, unit, size })` | A2, A3, C3, D5 | Ring gauge markup |
| `Proto.compass()` | A2, C2 | Compass strip markup (HUD screens) |
| `Proto.bindSheet(sheet, close)` | A2 | Focus handling for a `c-sheet`; returns cleanup |
| `Proto.art(file, cls)` | A1–A5, B4, C1–C4, D3–D5 | `<img>` markup for a file in `assets/art/web/` |
| `Proto.itemArt(icon)` | B1, B3, C1, C4 | Item art file for an icon name, or `null` |
| `Proto.artOrIcon(file, icon, cls, face)` | A4, B3, B4, C3, D5 | Resolves art or falls back to an icon tagged as placeholder |
| `Proto.wellArt(icon, cls)` | A4, B1, D5 | `artOrIcon` for an item icon inside a `c-well` |
| `Proto.faceArt(name, icon)` | A3, C3, D5 | `artOrIcon` for a character portrait; resolves portraits keyed by name |
| `Proto.clanArt(name, icon)` | D3 | `artOrIcon` for a clan crest |
| `Proto.markers.*` | A2, A4 | Map marker glyphs: `player`, `objective`, `hostile` |
| `Proto.fmt(n)` | B1, B2, B3, C1 | Number formatting |
| `Proto.icon(name, cls)` | All | Inline 24 px SVG icon |
| `Proto.stars(n)` | D5 | Star row |
| `Proto.el(html)` | Internal helpers | DOM template helper |
| `Proto.reducedMotion()` | components.js currency bump | Honours `prefers-reduced-motion: reduce` |

`Proto.reducedMotion()` delegates to `matchMedia('(prefers-reduced-motion: reduce)')`; when it matches, the currency pill animation is skipped entirely, which is what wiring A5's reduced-motion toggle achieves.

[Section sources]
- [ui-prototype/js/components.js:1-280](../../../../ui-prototype/js/components.js#L1-L280)
- [ui-prototype/js/core.js:80-93](../../../../ui-prototype/js/core.js#L80-L93)

## Detailed Screen Inventory by Group

Every group entry below lists: the id, the name exactly as it appears in the group index, the filename (without extension) that the shell loads, the expected CSS selector prefix derived from the id, the folder it lives in, and its completion status. An entry is considered **fully built** only when both `<group>/<file>.js` and `<group>/<file>.css` exist **and** `file:` is set on its entry. Otherwise the shell treats it as pending.

### Group A — Core loop

| Id | Name | File | Expected CSS Prefix | Built | Notes |
|---|---|---|---|---|---|
| A1 | Main menu | `a1-main-menu` | `a1-*` | Yes | Switcher / currency-bar entry point; reads and writes `Proto.state.menu` (`last`, `unread`); calls `Proto.currencyBar`, `Proto.go('A2')`, `Proto.icon`. Backdrop `Proto.art('scenes/scene-a1-main-menu.jpg')`. |
| A2 | In-game HUD | `a2-hud` | `a2-*` | Yes | Reads `Proto.state.quest` and `Proto.state.waypoint`; writes `Proto.state.quest` via `setTrackedQuest` and `Proto.state.waypoint` via `setWaypoint`; compass strip `Proto.compass()`; ring gauge `Proto.ring({value,max,num,unit,size})`; markers `Proto.markers.objective/hostile/player`; inbox flag persisted at `Proto.state.inbox`; dispatch/inbox sheet lifecycle bound here. Triggers demonstrate damage/heal/complete objective/open main menu/profile/chat. Backdrop `Proto.art('scenes/scene-a2-vista.jpg')`. |
| A3 | Inventory / character | `a3-inventory` | `a3-*` | Yes | Wells, tiles, slots, emblems. Knight level in `Proto.state.knight`; title equip writes `Proto.state.profile.title`, consumed by D5; skills/stats use wells/tiles; rings via `Proto.ring` for XP fill. Backdrop `Proto.art('scenes/scene-a3-character.jpg')`, plus face portrait via `Proto.faceArt`. |
| A4 | Map | `a4-map` | `a4-*` | Yes | Marker overlay on terrain plate using `c-mapmarks`; player/objective/hostile glyphs from `Proto.markers`; zone outlines, zoom levels, filter toggles. `Set waypoint` updates `Proto.state.waypoint`, reflected by A2's readout. Uses `Proto.art('scenes/scene-a4-map-terrain.jpg')` and `Proto.artOrIcon`/`Proto.wellArt` for marker rewards. |
| A5 | Settings | `a5-settings` | `a5-*` | Yes | Reduced motion toggle wired to `Proto.reducedMotion()`; tokens drive sliders/segments/toggles. Draft saved to `Proto.state.settings`. Backdrop `Proto.art('scenes/scene-a5-settings-backdrop.jpg')`. Reset/Apply clear the unsaved marker. |

```mermaid
flowchart LR
    A1["A1 Main menu"] -->|"Start"| A2["A2 In-game HUD"]
    A1 -->|"Squad"| A3["A3 Inventory / character"]
    A1 -->|"Shop"| B1["B1 Shop"]
    A1 -->|"Events"| B4["B4 Battle pass"]
    A1 -->|"Settings"| A5["A5 Settings"]
    A2 -->|"Missions"| C1["C1 Missions"]
    A2 -->|"Combat"| C2["C2 Combat HUD"]
    A2 -->|"Map"| A4["A4 Map"]
    A2 -->|"Chat"| D2["D2 Chat"]
    A2 -->|"Profile"| D5["D5 Profile"]
    A2 -->|"Main menu"| A1
    A2 -->|"Hide/Restore self"| A2
    A4 -->|"setWaypoint"| A2
    A3 -->|"profile.title"| D5
    A5 -->|"reducedMotion()"| A5
```

#### A1 — Main menu

Presents the opening switcher surface with a full-width backdrop, top-bar currency bar, nav rail, lockup logo, notice toggle, and the Start action. It opens A2 on Start and routes other rows to their destinations. Persisted keys: `menu.last` / `menu.unread`, written via `Proto.state.update`.

[Section sources]
- [ui-prototype/screens/core/a1-main-menu.js:90-123](../../../../ui-prototype/screens/core/a1-main-menu.js#L90-L123)

#### A2 — In-game HUD

The primary play viewport. It drives the quest tracker (reads `Proto.state.quest` and `Proto.state.waypoint` so remote writers like C1 and A4 can update it), the waypoint distance readout, party list, skills, health ring, combat action button, and the dispatch/inbox sheet whose read flag is stored at `Proto.state.inbox`. Uses `Proto.compass()`, `Proto.markers.*`, `Proto.ring(...)`, `Proto.faceArt(...)`, and `Proto.art('scenes/scene-a2-vista.jpg')`. Trigger actions exist to simulate damage, restore health, and flip quest status.

[Section sources]
- [ui-prototype/screens/core/a2-hud.js](../../../../ui-prototype/screens/core/a2-hud.js)

#### A3 — Inventory / character

Character sheet with tabs (Squad/Gear/Info/Skills/Title), well-based stat rows, tile skill select, XP ring, level promotion gated behind a level threshold, and title equipping. Stores persistent knight state at `Proto.state.knight` and profile title at `Proto.state.profile.title`.

[Section sources]
- [ui-prototype/screens/core/a3-inventory.js](../../../../ui-prototype/screens/core/a3-inventory.js)

#### A4 — Map

Tactical map with zone SVG layer, clickable markers, detail panel, zoom levels (100/125/150), and filter toggles for zones/objectives/hostiles. `Set waypoint` marks the marker and calls `Proto.state.setWaypoint()`, including `setWaypoint(null)` to clear it. Reads `Proto.markers.objective/hostile/player` and resolves item art via `Proto.artOrIcon`/`Proto.wellArt`. The marker container and legend both carry `c-mapmarks`.

[Section sources]
- [ui-prototype/screens/core/a4-map.js:100-182](../../../../ui-prototype/screens/core/a4-map.js#L100-L182)
- [ui-prototype/screens/core/a4-map.js:270-277](../../../../ui-prototype/screens/core/a4-map.js#L270-L277)

#### A5 — Settings

Category-driven settings editor with toggles, sliders, segments, value displays, copy-to-clipboard, Apply/Reset, and description side panel. Saves draft locally until Apply; reduced-motion option wires into `Proto.reducedMotion()`; token values control styling. Persistent under `Proto.state.settings`.

[Section sources]
- [ui-prototype/screens/core/a5-settings.js](../../../../ui-prototype/screens/core/a5-settings.js)

### Group B — Economy

All four economy screens are fully built. They consume and mutate currencies via `Proto.state.addCurrency('credits'|'cells'|'prisms', ...)` and persist purchase history under screen-specific keys in state.

| Id | Name | File | Expected CSS Prefix | Built | State changes |
|---|---|---|---|---|---|
| B1 | Shop | `b1-shop` | `b1-*` | Yes | Spends `currencies.prisms` on confirm via `addCurrency`; purchased counts stored at `Proto.state.shop`; product art via `Proto.wellArt`; category carousel and purchase-confirmation sheet. |
| B2 | Currency packs | `b2-currency-packs` | `b2-*` | Yes | First-purchase bonus doubles the amount; spends `currencies.prisms` and bumps `currencies.credits` or `currencies.cells` through `addCurrency`; animates pill bumps; pack history under `Proto.state.packs`. |
| B3 | Daily rewards | `b3-daily-rewards` | `b3-*` | Yes | Claims mark days as claimed and credit the matching counters; attendance progress tracked under `Proto.state.daily` (sub-keys such as `login` added by this screen); uses `Proto.artOrIcon`/`Proto.itemArt` fallback for reward art; re-renders whenever `changed.indexOf('daily') !== -1`. |
| B4 | Battle pass / season track | `b4-battle-pass` | `b4-*` | Yes | Taps claim to advance to next level and credit the top bar; tracked levels under `Proto.state.pass`. Final-level completion card prevents leaving the current slot empty. Art resolved via `Proto.artOrIcon`. |

[Section sources]
- [ui-prototype/screens/economy/b1-shop.js](../../../../ui-prototype/screens/economy/b1-shop.js)
- [ui-prototype/screens/economy/b2-currency-packs.js](../../../../ui-prototype/screens/economy/b2-currency-packs.js)
- [ui-prototype/screens/economy/b3-daily-rewards.js:250-310](../../../../ui-prototype/screens/economy/b3-daily-rewards.js#L250-L310)
- [ui-prototype/screens/economy/b4-battle-pass.js](../../../../ui-prototype/screens/economy/b4-battle-pass.js)

### Group C — Combat and progression

All four screens are fully built.

| Id | Name | File | Expected CSS Prefix | Built | Notes |
|---|---|---|---|---|---|
| C1 | Missions | `c1-missions` | `c1-*` | Yes | Tracks `Proto.state.quest` through `Proto.state.setTrackedQuest()`, claims currency rewards and persists under `Proto.state.missions`, and uses wells for rewards. Opens from A2. |
| C2 | Combat HUD | `c2-combat-hud` | `c2-*` | Yes | Per-mount combat loop: reticle, target bosses, floating numerals, DPS rulers, comms. Targets cloned per mount and reset by "Reset demo data"; never leaks across visits. Compass strip via `Proto.compass()`. Backdrop `Proto.art('scenes/scene-c2-combat-arena.jpg')`. |
| C3 | Results screen | `c3-results` | `c3-*` | Yes | Victory/defeat variants driven by trigger buttons; shows rank ring via `Proto.ring(...)`, squad faces via `Proto.faceArt`, reward wells via `Proto.artOrIcon`. Confirm returns to A2, Retry reopens C2. |
| C4 | Upgrades / skills | `c4-upgrades` | `c4-*` | Yes | Skill tree with level-up gating (locked/maxed/materials/points/credits), materials grid, and stat deltas. Persistent level/materials/points under `Proto.state.skills`; debits credits on upgrade via `addCurrency('credits', -cost)`. |

[Section sources]
- [ui-prototype/screens/combat/c1-missions.js:280-300](../../../../ui-prototype/screens/combat/c1-missions.js#L280-L300)
- [ui-prototype/screens/combat/c2-combat-hud.js](../../../../ui-prototype/screens/combat/c2-combat-hud.js)
- [ui-prototype/screens/combat/c3-results.js](../../../../ui-prototype/screens/combat/c3-results.js)
- [ui-prototype/screens/combat/c4-upgrades.js](../../../../ui-prototype/screens/combat/c4-upgrades.js)

### Group D — Social

All five social screens are registered with `file:` entries in `social/index.js`, meaning the skeleton for these screens is already linked from the switcher and navigable. Their presence in the index makes them distinguishable from truly unregistered entries, and the `built/n` count shown on the group tab includes them.

| Id | Name | File | Expected CSS Prefix | Built | Notes |
|---|---|---|---|---|---|
| D1 | Friends | `d1-friends` | `d1-*` | Registered | Listed in the Social group index. |
| D2 | Chat | `d2-chat` | `d2-*` | Registered | Linked from A2's chat shortcut. |
| D3 | Clan | `d3-clan` | `d3-*` | Registered | Includes backdrop art registered under scenes. |
| D4 | Leaderboards | `d4-leaderboards` | `d4-*` | Registered | Includes backdrop art registered under scenes. |
| D5 | Profile | `d5-profile` | `d5-*` | Registered | Reads `Proto.state.profile.title` set from A3; includes a share sheet that copies profile link / player ID and offers send-to-clan. Backdrop `Proto.art('scenes/scene-d5-profile-backdrop.jpg')`. |

[Section sources]
- [ui-prototype/screens/social/index.js:1-15](../../../../ui-prototype/screens/social/index.js#L1-L15)
- [ui-prototype/screens/social/d5-profile.js:1-200](../../../../ui-prototype/screens/social/d5-profile.js#L1-L200)

## Cross-Screen State and Dependencies

Navigation, shared state, and shared assets/helpers together form the dependency graph between screens. The most important channel is `Proto.state`, because many screens only hold references while others write the authoritative values.

```mermaid
graph TB
    A1["A1 Main menu"] -->|"go('A2') go('A3') go('B1') go('B4') go('A5')"| A2
    A1 -->|"writes menu"| M["Proto.state.menu"]
    A2 -->|"setTrackedQuest / setWaypoint"| S["Proto.state.quest / waypoint"]
    A2 -->|"markers"| A4
    A2 -->|"faceArt / ring"| C3
    A3 -->|"writes profile.title"| P["Proto.state.profile"]
    A5 -->|"reducedMotion()"| A5
    B2 -->|"addCurrency prisms/credits/cells"| S
    B3 -->|"writes daily sub-keys"| S
    C1 -->|"setTrackedQuest"| S
    C4 -->|"debit credits / skills persistence"| S
    A4 -->|"setWaypoint(null or position)"| S
    D5 -->|"reads profile.title"| P
```

Key relationships to observe:

- A2 is the hub. It reads `quest` and `waypoint`, exposes `inbox`, and bridges to C1, A4, D2, D5, and back to A1.
- C1 is the primary writer of `quest.status`; A2 reflects it immediately.
- A4 writes `waypoint` (including `null`), which A2 consumes for its distance readout.
- A3 writes `profile.title`; D5 reads it back.
- B1/B2/B3/B4/C1/C4 debit `currencies.prisms` and credit `currencies.credits` or `currencies.cells` through `addCurrency`, causing the A1/A2 currency pill to animate.
- B3 is the clearest example of a screen adding its own non-default keys: `Proto.state.update({ daily: { login: day } })`, and its subscriber listens for `changed.indexOf('daily')`.

[Section sources]
- [ui-prototype/js/state.js:1-165](../../../../ui-prototype/js/state.js#L1-L165)
- [ui-prototype/js/shell.js:200-284](../../../../ui-prototype/js/shell.js#L200-L284)

## Screenshot and Art Asset Pipeline

Original concept art lives under `ui-prototype/assets/art/` and is documented in `assets/art/MANIFEST.md`. The manifest records tool, date, requested sizes, style constraints, per-file provenance, and which screens consume each file. It also states explicitly that every file is an original generation — nothing in the manifest is derived from, traced from, or copied from reference boards, and no reference file was opened during production.

Style constraints recorded in the manifest header: near-black navy stage (`#0b1119`), steel-blue chrome, brand blues `#7abdf9` / `#6d7bf1`, sparing gold `#f8c231`, teal for the active element, red only for danger, chamfered edges, glow rather than drop shadow, and scene plates keeping the middle band dark and low-contrast. No text, lettering, numbers, watermark, logo, insignia, or UI chrome was requested or found on review.

| Source file | Size | Slots | Screens consuming it |
|---|---|---|---|
| `scenes/scene-a1-main-menu.png` | 1792×1024 | backdrop | A1 |
| `scenes/scene-a2-vista.png` | 1792×1024 | backdrop | A2 |
| `scenes/scene-a4-map-terrain.png` | 1792×1024 | backdrop | A4 |
| `scenes/scene-c1-mission-select.png` | 1792×1024 | backdrop | C1 |
| `scenes/scene-c2-combat-arena.png` | 1792×1024 | backdrop | C2 |
| `scenes/scene-c3-results.png` | 1792×1024 | backdrop | C3 |
| `scenes/scene-d3-clan-hall.png` | 1792×1024 | backdrop | D3 |
| `scenes/scene-d4-leaderboard-stage.png` | 1792×1024 | backdrop | D4 |
| `scenes/scene-d5-profile-backdrop.png` | 1792×1024 | backdrop | D5 |
| `scenes/scene-a5-settings-backdrop.png` | 1792×1024 | backdrop | A5 |
| `portraits/portrait-a3-knight.png` | 1024×1024 | portrait | A3, C3, D5 (Maren Voss) |
| `portraits/portrait-c4-upgrade.png` | 1024×1024 | portrait | C4 |

Screens resolve these through `Proto.art` / `Proto.itemArt` / `Proto.artOrIcon` / `Proto.wellArt` / `Proto.faceArt` / `Proto.clanArt`, which return `<img>` markup referencing the encoded copies under `assets/art/web/` (path prefixes such as `scenes/...jpg`). Every generated image element carries `data-art="ai"`; a slot with no art keeps its CSS/SVG placeholder and its tag. Screens load the encoded copies by path prefix rather than listing them individually in code.

Screenshots are captured under `ui-prototype/screenshots/`, with one capture per screen plus changed states. Art-enabled versions are captured under `ui-prototype/screenshots/art/` alongside acceptance, audit, final, and refactor folders. The artifact manifests govern the relationship between original generated files, delivered web assets, and what each screen consumes.

[Section sources]
- [ui-prototype/assets/art/MANIFEST.md:1-159](../../../../ui-prototype/assets/art/MANIFEST.md#L1-L159)
- [ui-prototype/README.md:30-60](../../../../ui-prototype/README.md#L30-L60)

## Troubleshooting Guide

Common issues and their indicators:

- **Blank or "Pending screen" frame:** The entry in the group index has no `file` property. The shell renders a framed instruction naming the exact `.js` and `.css` to create and pointing at `'<group>/index.js'`. Build both files and restart to clear this state.
- **"Screen failed to mount":** The script loaded but threw during `mount`. The shell shows the thrown message inside the same pending-style frame.
- **Unstyled screen:** The associated `.css` could not be loaded. `loadStyle` resolves even on error and logs `Could not load <href> - the screen will render unstyled`, so the screen still mounts — just bare. Add the matching `<file>.css` in the same group folder and ensure the `file:` entry matches.
- **Unknown currency on spend:** `addCurrency` logs `unknown currency "<key>"` and returns `null`. Ensure the key matches an existing key in `state.currencies` (`credits`, `cells`, `cellsMax`, `prisms`). Note that `cellsMax` is defensively rejected even if present.
- **Values disappearing after "Reset demo data":** Any key written to `Proto.state` that is not part of `DEFAULTS` (for example `daily`, `knight`, `settings`, `shop`, `packs`, `pass`, `missions`, `profile`, `menu`) is dropped by `reset()`. Register a `Proto.state.onReset(fn)` handler to restore local UI state, or store critical values under a default-preserving field if they must survive resets.
- **Subscriber errors silently fail:** If a subscriber throws, `notify` catches it and logs `Proto.state subscriber failed`, continuing with remaining subscribers. Inspect the console when a screen stops re-rendering after a state change.
- **Stale subscriptions leak timers:** Screens must return a cleanup function from `mount` (for example unsubscribing the state subscriber and cancelling the currency-bar timer), otherwise background work persists across navigation.

[Section sources]
- [ui-prototype/js/shell.js:200-284](../../../../ui-prototype/js/shell.js#L200-L284)
- [ui-prototype/js/state.js:80-165](../../../../ui-prototype/js/state.js#L80-L165)

## Conclusion

All 18 screens are declared across four groups, and all four group indexes currently include `file:` entries, so none are stuck in the pending frame. Groups A, B, and C are fully implemented with paired JS and CSS files and active `file:` registrations; Group D's five social screens follow the same pattern. The shell's pending-frame mechanism remains the intended visual signal for partially implemented features — an entry created in the codebase but without its `file:` setter — and the shared `Proto.state` surface keeps economy counters, quests, waypoints, and per-screen data consistent across navigation. Screens that add non-default state keys (`daily`, `knight`, `settings`, `shop`, `packs`, `pass`, `missions`, `profile`, `menu`) do so deliberately and accept that `"Reset demo data"` discards them unless restored by `onReset`.

## Appendices

### Appendix A — Complete screen table

| Group | Id | Name | File (prefix) | CSS Prefix | Folder | Status |
|---|---|---|---|---|---|---|
| A - Core loop | A1 | Main menu | `a1-main-menu` | `a1-*` | `screens/core` | Fully built |
| A - Core loop | A2 | In-game HUD | `a2-hud` | `a2-*` | `screens/core` | Fully built |
| A - Core loop | A3 | Inventory / character | `a3-inventory` | `a3-*` | `screens/core` | Fully built |
| A - Core loop | A4 | Map | `a4-map` | `a4-*` | `screens/core` | Fully built |
| A - Core loop | A5 | Settings | `a5-settings` | `a5-*` | `screens/core` | Fully built |
| B - Economy | B1 | Shop | `b1-shop` | `b1-*` | `screens/economy` | Fully built |
| B - Economy | B2 | Currency packs | `b2-currency-packs` | `b2-*` | `screens/economy` | Fully built |
| B - Economy | B3 | Daily rewards | `b3-daily-rewards` | `b3-*` | `screens/economy` | Fully built |
| B - Economy | B4 | Battle pass / season track | `b4-battle-pass` | `b4-*` | `screens/economy` | Fully built |
| C - Combat | C1 | Missions | `c1-missions` | `c1-*` | `screens/combat` | Fully built |
| C - Combat | C2 | Combat HUD | `c2-combat-hud` | `c2-*` | `screens/combat` | Fully built |
| C - Combat | C3 | Results screen | `c3-results` | `c3-*` | `screens/combat` | Fully built |
| C - Combat | C4 | Upgrades / skills | `c4-upgrades` | `c4-*` | `screens/combat` | Fully built |
| D - Social | D1 | Friends | `d1-friends` | `d1-*` | `screens/social` | Fully built |
| D - Social | D2 | Chat | `d2-chat` | `d2-*` | `screens/social` | Fully built |
| D - Social | D3 | Clan | `d3-clan` | `d3-*` | `screens/social` | Fully built |
| D - Social | D4 | Leaderboards | `d4-leaderboards` | `d4-*` | `screens/social` | Fully built |
| D - Social | D5 | Profile | `d5-profile` | `d5-*` | `screens/social` | Fully built |

### Appendix B — Adding a pending screen

To make a new screen visible in the switcher and navigable (but still pending):

1. Create `screens/<group>/<file>.js` naming your id and calling `Proto.screen('<Id>', { mount(root) { ... }, triggers?: [...] })`.
2. Create `screens/<group>/<file>.css` prefixing every selector with the lower-case id (`a1-`, `d5-`, and so on).
3. Edit `screens/<group>/index.js` and set `file: '<file>'` on the entry.
4. Keep `file` omitted while it is pending — the shell then renders the structured "Pending screen" frame pointing at your own folder and index, which is exactly how you track partial implementation visually.

If you register an entry without either a `file` or a correct `file:` setting, the shell's `defaultScreen` selection loop skips it (it requires a truthy `file`), and clicking its tab reports `built/n` where `n` counts only entries that successfully registered themselves.

[Section sources]
- [ui-prototype/README.md:60-100](../../../../ui-prototype/README.md#L60-L100)
- [ui-prototype/js/shell.js:120-150](../../../../ui-prototype/js/shell.js#L120-L150)
- [ui-prototype/js/shell.js:360-424](../../../../ui-prototype/js/shell.js#L360-L424)

### Appendix C — Default state reference

```text
Proto.state.get()
{
  currencies: { credits: 1459000, cells: 250, cellsMax: 800, prisms: 12480 },
  quest: { id: 'q-hollow-relay', title: 'The Hollow Relay', objective: 'Reach the relay vault', status: 'active' },
  waypoint: { name: 'Relay Vault', distance: 217 }
}
```

Writable screens commonly extend this with additional top-level keys such as `menu`, `inbox`, `daily`, `knight`, `settings`, `shop`, `packs`, `pass`, `missions`, `profile`, or `skills`. Because `Proto.state.update` performs a shallow merge, nested patches replace entire branches — for example `setWaypoint({ name, distance })` replaces the whole `waypoint` object, and `update({ daily: updatedDaily })` replaces the whole `daily` object.

[Section sources]
- [ui-prototype/js/state.js:40-100](../../../../ui-prototype/js/state.js#L40-L100)