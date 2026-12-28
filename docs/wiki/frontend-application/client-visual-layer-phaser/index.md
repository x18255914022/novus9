---
title: "Visual Layer & Phaser Canvas Rendering"
source: qoder-repowiki
slug: "client-visual-layer-phaser"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "frontend-application"
---
# Visual Layer & Phaser Canvas Rendering

<cite>
**Referenced Files in This Document**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [assets.ts](../../../../apps/client/src/assets.ts)
- [palette.ts](../../../../shared/src/palette.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [main.ts](../../../../apps/client/src/main.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [asteroidBody.ts](../../../../apps/client/src/asteroid/body.ts)
- [settings.ts](../../../../apps/client/src/settings.ts)
- [store.ts](../../../../apps/client/src/store.ts)
- [styles.css](../../../../apps/client/src/styles.css)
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

This document explains how the Phaser visual layer and procedural rendering pipeline work in Novus-9's client application. The game renders a 2.5D asteroid mine using Phaser 3 scenes: the core mine field is implemented in `apps/client/src/scenes/MineScene.ts`, with an iso-base scene in `apps/client/src/ui/baseScene.ts`. Textures are preloaded via `apps/client/src/assets.ts`, which uses Vite's `import.meta.glob` with `?inline` to embed assets as base64 data URLs. All colors flow through a single shared palette at `shared/src/palette.ts` that is mirrored into CSS variables consumed by both the DOM HUD and Phaser canvas drawing calls.

The purpose of this document is to make the visual subsystem understandable for contributors who need to add sprites, swap palette entries, or debug mis-aligned labels — without needing deep knowledge of Phaser internals.

[No sources needed since this section provides a conceptual overview]

## Project Structure

The visual layer lives primarily under `apps/client/src/`, with shared color/type contracts in `shared/src/`:

- `apps/client/src/scenes/MineScene.ts` — the asteroid mine scene: backdrop, scanned rings, vein spots, mega-vein, tap feedback (sparks, floating "+N" labels, miss hints). Veins are driven by `VEIN_SPOTS` from `@novus/shared` and repositioned against the generated `AsteroidView` produced by `asteroidBody.ts`.
- `apps/client/src/scenes/asteroidBody.ts` — deterministic asteroid shape generation and projection helpers (`asteroidShape`, `asteroidSeed`, `asteroidView`, `neighbourCoreBound`, `veinHitRadius`, `haloRadius`, `coreRadius`, `megaGeometry`) used by both the procedurally drawn body texture and vein layout.
- `apps/client/src/ui/baseScene.ts` — the iso-base building scene: buildings grid, starfield backdrop, terrain geometry; all colors come from `TERMINAL_HEX` / `UI_COLORS` with no hex literals of its own.
- `apps/client/src/assets.ts` — asset manifest generated from globbed PNGs; also an `icon(key, size)` helper returning an `<img class="icon">` string or `''` when the key is absent.
- `apps/client/src/styles.css` — `:root` CSS variables derived exactly from `palette.ts`, plus the portrait 9:16 container, HUD overlay, buttons, panels.
- `apps/client/src/main.ts` — bootstraps Phaser, picks WebGL vs Canvas, creates `MineScene`, polls state, connects live events.
- `apps/client/src/ui/layout.ts` — measures real DOM rectangles and publishes free area to scenes via `novus:layout`.
- `apps/client/src/ui/hud.ts` — DOM HUD renderer: energy, quota rows, radar button, drill button, auto-tap mark; also calls `publishFreeArea()` after rendering.
- `shared/src/palette.ts` — the single source of truth for UI colors, ore colors, terminal tokens, faction colors, their RGB forms (`CANVAS_COLORS`, `ORE_RGB`, `FACTION_RGB`) and CSS variable names.

```mermaid
graph TB
    subgraph "Shared Contracts"
        Palette["palette.ts<br/>UI_COLORS / ORE_HEX / TERMINAL_HEX<br/>CANVAS_COLORS / ORE_RGB / FACTION_RGB"]
        Types["types.ts<br/>OreColor / FactionId / OreLevel / MegaVein / TapDrop"]
    end

    subgraph "Client Entry"
        Main["main.ts<br/>Phaser.Game setup, pickRenderType()"]
        Assets["assets.ts<br/>ASSETS manifest + icon()"]
        Styles["styles.css"]
    end

    subgraph "Scenes"
        Mine["MineScene.ts<br/>backdrop, scanner, asteroid body,<br/>vein spots, mega-vein, feedback"]
        Asteroid["asteroidBody.ts<br/>shape, view, hit radii, geometry"]
        Base["baseScene.ts<br/>iso-base buildings"]
    end

    subgraph "HUD Overlay"
        Hud["hud.ts<br/>DOM HUD renderer"]
        Layout["layout.ts<br/>freeArea() + publishFreeArea()"]
    end

    Palette --> Mine
    Palette --> Base
    Palette --> Styles
    Types --> Palette
    Assets --> Main
    Main --> Mine
    Main --> Base
    Hud --> Layout
    Layout --> Mine
    Styles --> Mine
    Asteroid --> Mine
```

**Diagram sources**
- [main.ts](../../../../apps/client/src/main.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [asteroidBody.ts](../../../../apps/client/src/asteroid/body.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [assets.ts](../../../../apps/client/src/assets.ts)
- [palette.ts](../../../../shared/src/palette.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [styles.css](../../../../apps/client/src/styles.css)

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [assets.ts](../../../../apps/client/src/assets.ts)
- [palette.ts](../../../../shared/src/palette.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [main.ts](../../../../apps/client/src/main.ts)

## Core Components

### `MineScene` — the asteroid mine

`MineScene` is a `Phaser.Scene` subclass keyed as `'mine'`. It owns the asteroid surface, scanning rings, vein spots, and mega-vein glow. It is constructed with a `Platform` dependency so it can request haptic feedback without directly depending on the Telegram/VK SDK.

Key responsibilities:

- `preload()` registers the optional `asteroid` image texture.
- `create()` computes initial layout, subscribes to the global store, and binds `novus:layout` / `scale.resize` listeners; teardown removes them in `SHUTDOWN`.
- `update()` refreshes the mega-vein countdown label every frame from `serverNow()`.
- `computeLayout()` reads `this.scale.width/height` and `freeArea().top/bottom`, then derives `veinRadius = width * 0.045` and a constrained `radius` clamped between 20% and 36% of width using `ASTEROID_SQUASH`, `ASTEROID_RELIEF`, and `ASTEROID_DEPTH` so the body does not overflow the HUD area.
- `layout(force)` skips rebuild entirely when `width`, `height`, `veinRadius`, `radius`, `centerX`, and `centerY` are unchanged — this is what prevents visible flicker on frequent `resize` events.
- `applyLayout(next)` reuses objects instead of destroying/recreating them: it updates member fields first, then calls `drawBackdrop`, `drawScanner`, `drawAsteroid`, `syncSpots`, `syncFactionRing(true)`, `syncVeins`, `syncMegaVein`.
- `drawBackdrop(width, height)` creates or resizes a canvas texture keyed `'mine-backdrop'`; if dimensions changed it calls `texture.setSize(...)`, then fills a radial gradient from `surface-steel-hi` through `UI_COLORS.canvas` to `UI_COLORS.letterbox` and places a single `Image` at origin.
- `drawScanner()` reuses one `Graphics` object, calls `clear()`, draws a faint ellipse near ring, then builds a dashed far ring from 48 arc chords (Phaser has no dash primitive); depth `-20`.
- `drawAsteroid()` requires a known player id; otherwise the previous body is destroyed and nothing is drawn. Otherwise it computes `asteroidShape(asteroidSeed(playerId))`, projects it via `asteroidView(shape, centerX, centerY, radius)`, and paints into a `CanvasTexture` sized at `Math.ceil(radius * 2.4)`, translating the context to draw the body at local origin. The resulting `Image` is created once and only repositioned.
- `syncAsteroid()` detects `player?.id` changes and forces a full `layout(true)` because a different player means a different seed and different vein nodes.
- `syncSpots()` compares `nodes.length` to `spots.length`; if the count changed it destroys each spot's halo/core/hit/label and stops the pulse tween before rebuilding, otherwise it moves existing circles and labels in place.
- `createSpot(view, x, y, index)` builds halo → core → hit → label → pulse in that order so depths stack correctly (0–4), sets an interactive circle hit area with `Phaser.Geom.Circle.Contains`, and wires `pointerdown` to `hit(index, pointer)`. Label defaults to `DISPLAY_FONT` at `12px` with `strokeThickness: 3` and `setOrigin(0.5)`.
- `syncFactionRing(force)` draws the 1px elliptical rim using `FACTION_RGB[faction]` with `ASTEROID_FRAME_FLATTEN`; reused object, not recreated.
- `syncVeins()` colors found veins in `ORE_RGB[vein.color]` or tactical cyan, dims empty spots to `CANVAS_COLORS.asteroidShade` with the stroke cleared, resizes hit areas to squares/circles, writes `[round(x), round(y)]` tuples onto `game.canvas.dataset.veins` for browser e2e assertions, and positions each label below the halo.
- `hit(index, pointer)` validates the vein exists and has taps left, delegates to `store.tap(false, index)`, plays `blocked` audio for blocked/overflow outcomes, spawns sparks, shows "+N", and records megavein misses.
- `hitMega(pointer)` handles mega-vein taps with `store.tap(true)`, shake camera, distinct `mega` sound, and HP penalty feedback; early returns for expired veins so no false rewards play.
- Feedback helpers: `showBlocked` guards on `blockedAt` (1 s cooldown), `showEmptyHint` guards on `emptyHintAt` (1.5 s cooldown), `spawnSparks` draws 5 colored rectangles that tween outward and destroy on completion, and `floatUp` applies opacity-only animation when `prefersReducedMotion()`.

`SpotView` interface groups the five graphical pieces of one vein: `halo` (glow), `core` (dense disk with stroke), `hit` (tap target with custom HitArea), `label` (remaining taps text), and `pulse` (scale tween).

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Asset Registration — `assets.ts`

`assets.ts` performs two jobs:

1. **Manifest generation.** It imports `./assets/*.png` with `{ eager: true, query: '?inline', import: 'default' }`, which tells Vite to load those PNGs inline as base64 strings. It maps each path to a key obtained by stripping the directory prefix and `.png` suffix, producing `ASSETS`.
2. **Icon helper.** `icon(key, size)` returns an HTML `<img class="icon">` string using the inline URL, or an empty string when the key is absent — meaning an icon can be purely textual and the caller does not need a branch.

Because the glob is `eager`, the manifest exists at module-evaluation time, before any scene runs. Scenes then call `this.load.image('asteroid', ASSETS.asteroid)` inside `preload()` to register the image with Phaser. A key note: the asset loader only executes during the scene `preload()` phase, so even though the manifest is ready eagerly, the image will not exist until `preload()` completes.

**Section sources**
- [assets.ts](../../../../apps/client/src/assets.ts)

### Styling Bridge — `palette.ts` → `styles.css`

`palette.ts` is the single source of colors. Three tables matter for the visual layer:

- `UI_COLORS` — generic UI surface/ink/accent values such as `canvas`, `surface`, `letterbox`, `ink`, `muted`, `primary`, `danger`, `success`.
- `TERMINAL_HEX` — Sci-Fi terminal-specific tokens like `surface-steel-hi`, `accent-gold`, `asteroid-body`, `panel-hud`, plus line opacities such as `line-soft`, `line-mid`, `line-strong` written as eight-character hex literals so the alpha assertion test still matches.
- `ORE_HEX` — ore color strings (`red`, `blue`, `green`, `black`, `rare`).
- `LEVEL_HEX` — level markers for cards and icons.

Each table has corresponding mapping exports:

- `CSS_VARIABLES` — maps `UiColorName` to `--bg`, `--text`, `--panel`, `--warn`, etc. Status tokens intentionally stay separate from ore tokens (`--success` vs `--green`) so they never collide.
- `TERMINAL_CSS_VARIABLES` — generates `` --<name> `` for every terminal token.
- `ORE_CSS_VARIABLES` — maps ore names to `--red`, `--blue`, `--green`, `--black`, `--rare`.
- `LEVEL_CSS_VARIABLES` — maps levels to `--lvl-N`.

Numerical convenience forms are also exported for canvas drawing where CSS variables do not apply:

- `CANVAS_COLORS` — `hexToRgb()` conversions of `UI_COLORS.primary`, `UI_COLORS.canvas`, `ORE_HEX.rare` (for the mega-vein gold), `TERMINAL_HEX['surface-recessed']` (vein fill), `TERMINAL_HEX['asteroid-body']` and `TERMINAL_HEX['asteroid-shade']` (body tones), and `UI_COLORS.primary` as the asteroid rim.
- `ORE_RGB` — `hexToRgb` conversion of each ore color.
- `FACTION_RGB` — crystal=red, vortex=blue, shadow=green, matching the spec §4.6 and deliberately distinct from DOM success/error semantics.

Two helpers accompany these tables: `shadeHex(hex, k)` lightens toward white (k > 0) or darkens toward black (k < 0), and `rgbaHex(hex, alpha)` produces a canvas-safe RGBA string.

`styles.css` defines every one of these `--` variables literally in `:root` with the same hex literals, plus geometric, typography, spacing, motion, and glow tokens. The file's top comment states explicitly that new colors must be added to `palette.ts` first, and that equality is asserted in `design-system.test.ts`. `baseScene.ts` never hardcodes hex values for game graphics — it reads from `TERMINAL_HEX` and `UI_COLORS`, so the canvas and the DOM stay in sync.

For Phaser text, `MineScene.ts` passes `color: UI_COLORS.ink`, `color: ORE_HEX[...]`, `color: UI_COLORS.warning`, `color: UI_COLORS.danger`, and `color: UI_COLORS['on-primary']` directly — the hex strings are consumed identically by both CSS and canvas drawing.

**Section sources**
- [palette.ts](../../../../shared/src/palette.ts)
- [styles.css](../../../../apps/client/src/styles.css)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Pixel-Art Scaling and Offscreen Buffer Sizing

In `main.ts`, Phaser is created with three settings that together give crisp pixel-art output:

- `pixelArt: true` — equivalent to `antialias: false` combined with `roundPixels: true`, so nearest-neighbor sampling is used instead of bilinear smoothing. Without this, a 256×256 asteroid scaled to a fractional display size would blur.
- `input.windowEvents: false` — input is captured only on the canvas so pressing an overlapping HUD button does not also tap a vein.
- `scale.mode: Phaser.Scale.RESIZE` with `autoCenter: Phaser.Scale.CENTER_BOTH` and `parent: document.getElementById('game')` — the canvas stretches to fill the portrait column rather than the whole window. Phaser selects the renderer explicitly via `pickRenderType()`, trying WebGL and falling back to Canvas, because providing a canvas element without an explicit `type` causes `CreateRenderer` to require one.

The portrait constraint comes from `styles.css`: `#game` has `max-width: calc(100dvh * 9 / 16)` and `overflow: hidden`, giving a vertical 9:16 target. Inside `#stage` Phaser injects the canvas, and `#ui` sits above it at `z-index: 1` with pointer-events disabled globally, re-enabled per child.

Offscreen buffer sizing follows the same rule: `drawBackdrop()` creates a canvas texture sized to `width × height` once, and on subsequent layouts resizes it in place via `setSize()` instead of allocating a new texture. `drawAsteroid()` similarly checks `textures.exists('asteroid-body')` and only resizes when dimensions change. Likewise `computeGeom()` in `baseScene.ts` derives tile width/height from the canvas dimensions, keeping the iso-base proportional.

**Section sources**
- [main.ts](../../../../apps/client/src/main.ts)
- [styles.css](../../../../apps/client/src/styles.css)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)

## Architecture Overview

The render path flows from the DOM layout up into Phaser scenes and back into the DOM HUD. Phaser scenes own canvas primitives and Phaser graphic objects; the HUD owns layered HTML panels. They meet at `layout.ts`, which measures real DOM rectangles and notifies scenes when the playable region changes.

```mermaid
sequenceDiagram
    participant Boot as "main.ts"
    participant Game as "Phaser.Game"
    participant Scene as "MineScene"
    participant Layout as "layout.ts"
    participant Store as "store"
    participant HUD as "hud.ts"
    participant Palette as "palette.ts"

    Boot->>Game: new Phaser.Game({ canvas, type, pixelArt: true })
    Game->>Scene: create()
    Scene->>Layout: freeArea()
    Layout-->>Scene: { top, bottom }
    Game->>Scene: preload()
    Scene->>Game: load.image('asteroid', ASSETS.asteroid)
    HUD->>HUD: renderHud(root)
    HUD->>Layout: publishFreeArea(root)
    Layout->>Document: dispatch('novus:layout')
    Document->>Scene: onLayout() -> layout()
    Scene->>Palette: read UI_COLORS / ORE_HEX / TERMINAL_HEX / CANVAS_COLORS
    HUD->>Palette: read UI_COLORS for DOM classes
    Note over Scene,HUD: Both draw paths consume the same palette
```

**Diagram sources**
- [main.ts](../../../../apps/client/src/main.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [palette.ts](../../../../shared/src/palette.ts)

The asteroid surface itself is laid out procedurally. Vein positions come from `VEIN_SPOTS` (imported from `@novus/shared`) and projected against the generated `AsteroidView`; each spot's visual radius scales based on whether the vein is marked `big`. The tap zone is always a square aligned to the sphere's bounding box so edge taps do not miss, with the hit area explicitly rewritten to a square circle in `syncVeins()`.

```mermaid
flowchart TD
    Start(["layout()"]) --> Compute["computeLayout(): scale.width/height + freeArea()"]
    Compute --> Check["same width/height/radius/center? return"]
    Check --> Apply["applyLayout(next)"]
    Apply --> Backdrop["drawBackdrop(width, height)"]
    Backdrop --> Scanner["drawScanner()"]
    Scanner --> Asteroid["drawAsteroid() - build canvas texture"]
    Asteroid --> Spots["syncSpots() - move or rebuild SpotView[]"]
    Spots --> Faction["syncFactionRing(true)"]
    Faction --> Veins["syncVeins() - color, hit area, dataset.veins"]
    Veins --> Mega["syncMegaVein() - ring, core, mark, label"]
    Mega --> End(["Scene ready"])
```

**Diagram sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

## Detailed Component Analysis

### `MineScene` Class Diagram

```mermaid
classDiagram
    class MineScene {
        -platform Platform
        -spots SpotView[]
        -asteroidView AsteroidView | null
        -asteroid Image | null
        -asteroidPlayerId string | null
        -backdrop Image | null
        -scanner Graphics | null
        -spotRings Graphics | null
        -factionRing Graphics | null
        -faction FactionId | null
        -megaRing Arc | null
        -megaPulse Arc | null
        -megaCore Arc | null
        -megaMark Text | null
        -megaLabel Text | null
        -megaId string | null
        -megaRadius number
        -centerX number
        -centerY number
        -radius number
        -veinRadius number
        -layoutWidth number
        -layoutHeight number
        -unsubscribe function
        -blockedAt number
        -emptyHintAt number
        +create() void
        +update() void
        -layout(force) void
        -computeLayout() MineGeometry
        -applyLayout(next) void
        -drawBackdrop(w, h) void
        -drawScanner() void
        -drawAsteroid() void
        -syncAsteroid() void
        -syncSpots() void
        -createSpot(view, x, y, i) SpotView
        -syncFactionRing(force) void
        -syncVeins() void
        -hit(index, pointer) void
        -hitMega(pointer) void
        -haptic() void
        -shake(duration, intensity) void
        -showBlocked(x, y, text) void
        -showEmptyHint(x, y, text) void
        -spawnSparks(x, y, drops) void
        -floatUp(label, rise, duration) void
        +showDrops(x, y, drops) void
        -syncMegaVein() void
        -syncMegaLabel() void
        -createMegaVein(vein) void
    }

    class SpotView {
        +halo Arc
        +core Arc
        +hit Arc
        +label Text
        +pulse Tween
    }

    class Platform {
        +kind string
        +initData object
        +haptic() void
    }

    MineScene --> Platform : "holds"
    MineScene --> SpotView : "owns"
```

**Diagram sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Tap-to-Drop Sequence

When a player taps a valid vein, `hit()` validates ownership and remaining taps, resolves the drop against the store, plays feedback, spawns colored sparks, and shows the floating "+N" label. Blocked taps show a short-lived warning instead of visual rewards. Megavein misses decrement its HP nearby.

```mermaid
sequenceDiagram
    participant Pointer as "Phaser Pointer"
    participant Scene as "MineScene.hit()"
    participant Store as "store.tap()"
    participant Feedback as "Feedback helpers"

    Pointer->>Scene: pointerdown on spot.hit
    Scene->>Scene: validate vein exists && tapsLeft > 0
    Scene->>Store: tap(false, index)
    Store-->>Scene: outcome { blocked, overflow, missed, drops }
    alt blocked or overflow
        Scene->>Feedback: play('blocked')
        Scene->>Feedback: showBlocked(x, y, reason)
        opt missed
            Scene->>Feedback: showMiss()
        end
    else success
        Scene->>Feedback: haptic()
        Scene->>Feedback: play('tap')
        Scene->>Feedback: spawnSparks(pointer.x, pointer.y, drops)
        Scene->>Feedback: showDrops(pointer.x, pointer.y, drops)
        Scene->>Scene: tween core scale yoyo
        opt missed
            Scene->>Feedback: showMiss()
        end
    end
```

**Diagram sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Adding a New Sprite Layer to `MineScene`

To add a sprite layer (for example a background marker ring):

1. Add a typed field on the scene instance alongside `backdrop`, `scanner`, `factionRing`, e.g. `private markerRing: Phaser.GameObjects.Arc | null = null`.
2. In `applyLayout()`, instantiate or reuse it after measuring layout but before drawing the next frame.
3. Instantiate it at `this.centerX`, `this.centerY` with depth below the veins (`-20` range) and above the backdrop (`-30`).
4. Read its color from `palette.ts` instead of a literal, e.g. `CANVAS_COLORS.primary` or `TERMINAL_HEX['line-mid']`.
5. Re-create or reset it inside `applyLayout()` so it is remeasured whenever `freeArea()` changes.

The same pattern is used by `drawScanner()`, `syncFactionRing()`, and `syncMegaVein()`.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)

### Swapping a Palette Entry

Colors must change in exactly one place:

1. Open `shared/src/palette.ts` and edit the literal in `UI_COLORS`, `TERMINAL_HEX`, or `ORE_HEX`.
2. If adding a new terminal token, add it to `TERMINAL_CSS_VARIABLES` (which prefixes names with `--` automatically) and, for named tokens, to `CSS_VARIABLES` / `ORE_CSS_VARIABLES` / `LEVEL_CSS_VARIABLES` as appropriate.
3. Copy the same literal into `:root` in `apps/client/src/styles.css` under the matching `--name`.
4. Use the token from `palette.ts` everywhere in canvas drawing and pass the same constant into `this.add.text(...)` for text labels.
5. Run `apps/client/test/design-system.test.ts`; it asserts that every `:root` variable has a counterpart in the palette.

Do not introduce new hex literals in CSS or scenes — the test will fail.

**Section sources**
- [palette.ts](../../../../shared/src/palette.ts)
- [styles.css](../../../../apps/client/src/styles.css)

### Debugging a Mis-Aligned HUD Label

A common symptom is a "+N" label drawn outside the tap point or covered by the quota panel. The fix path is:

1. Inspect `this.game.canvas.dataset.drop` set by `showDrops()` — it contains `{ x, y, amount }` of the last dropped label. Browser tests assert this matches the tap position.
2. Check `this.game.canvas.dataset.veins` set by `syncVeins()` — it contains the `[round(x), round(y)]` tuples of active vein centers.
3. Confirm `freeArea()` measured correctly. If the `.hud-top` or `.hud-quota` elements are missing (HUD not yet rendered), `measure()` falls back to `{ top: 64, bottom: window.innerHeight * 0.7 }`, shifting everything down.
4. Remember `scene.scale.on('resize', onLayout)` and `document.addEventListener('novus:layout', onLayout)` drive re-layout; verify both still fire inside a Telegram/VK container where the parent element may shrink mid-frame.
5. Verify `text.setOrigin(0.5)` is applied on every newly created label — orphaned labels without origin default to top-left, appearing higher than expected.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)

## Dependency Analysis

The visual layer depends on four axes: the shared palette and types, the asset registry, the layout measurement, and the store for reactive sync.

```mermaid
graph LR
    Shared["shared/src"]
    P["palette.ts"]
    T["types.ts"]
    Client["apps/client/src"]
    A["assets.ts"]
    M["main.ts"]
    MS["scenes/MineScene.ts"]
    AB["scenes/asteroidBody.ts"]
    BS["ui/baseScene.ts"]
    HU["ui/hud.ts"]
    LA["ui/layout.ts"]
    ST["styles.css"]

    T --> P
    P --> MS
    P --> BS
    P --> ST
    T --> MS
    T --> BS
    A --> M
    M --> MS
    M --> BS
    HU --> LA
    LA --> MS
    ST --> MS
    AB --> MS
```

**Diagram sources**
- [palette.ts](../../../../shared/src/palette.ts)
- [types.ts](../../../../shared/src/types.ts)
- [assets.ts](../../../../apps/client/src/assets.ts)
- [main.ts](../../../../apps/client/src/main.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [asteroidBody.ts](../../../../apps/client/src/asteroid/body.ts)
- [baseScene.ts](../../../../apps/client/src/ui/baseScene.ts)
- [hud.ts](../../../../apps/client/src/ui/hud.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [styles.css](../../../../apps/client/src/styles.css)

Re-export shape: `shared/src/index.ts` re-exports `types`, `config`, `palette`, `rng`, and every `sim/*` module, so consumers import everything from `@novus/shared`. This keeps scene imports flat and predictable.

**Section sources**
- [index.ts](../../../../shared/src/index.ts)

## Performance Considerations

Several deliberate patterns keep the visual layer efficient:

- **Avoid per-frame texture creation.** `drawBackdrop()` and `drawAsteroid()` check `this.textures.exists(key)` and reuse the canvas texture, only calling `setSize()` when dimensions changed. Creating a new texture every resize would leak GPU memory.
- **Reuse bitmap-style text instances.** Labels are created once in `createSpot()` and mutated with `setText(...)`, `setColor(...)`, `setFontSize(...)`, `setY(...)` in `syncVeins()`. Only floating labels created by `showBlocked` / `showEmptyHint` / `showDrops` / `showMiss` are destroyed on completion via tween `onComplete`.
- **Destroy old assets eagerly in `applyLayout()`.** Each resize loop calls `destroy()` on `asteroid`, `backdrop`, `scanner`, `factionRing`, and every spot's halo/core/hit/label before rebuilding them. Pulse tweens are stopped with `spot.pulse.stop()`.
- **Avoid bilinear blur.** `pixelArt: true` in `main.ts` switches to nearest-neighbor sampling. Textures are displayed at integer sizes computed via `Math.ceil(this.radius * 2.4)` so sub-pixel offsets do not smear edges.
- **Throttle repeated feedback.** `showBlocked()` guards on `now - blockedAt < 1000`, `showEmptyHint()` guards on `now - emptyHintAt < 1500`, and the store subscription in `create()` only re-syncs when the payload actually changed.
- **Skip particles under reduced motion.** `spawnSparks()` and `floatUp()` check `prefersReducedMotion()` and fall back to opacity-only animation, reducing per-frame transform work.
- **Keep the event loop light.** `update()` only calls `syncMegaLabel()`; heavier layout is bound to explicit `resize` / `novus:layout`, not every frame.
- **Deduplicate megavein recreation.** `syncMegaVein()` compares `vein?.id ?? null` to `this.megaId`; a different id kills all existing megavein objects and recreates them, avoiding duplicate overlays.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Blurred Canvas Text

**Symptom:** "+N" labels and vein labels look soft even though DOM text is sharp.

**Cause:** Phaser default rendering applies bilinear filtering, which blends adjacent pixels.

**Fix:** Ensure `pixelArt: true` is set on the `Phaser.Game` constructor options. In this project it lives in `main.ts` inside `startGame()`. Also ensure any image textures are sized at integer pixel values via `Math.round(...)` / `Math.ceil(...)`.

**Section sources**
- [main.ts](../../../../apps/client/src/main.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Textures Not Appearing Because Preload Did Not Run

**Symptom:** The asteroid renders as a solid colored disc instead of the imported PNG; or `ASSETS[key]` is `undefined`.

**Cause:** The glob in `assets.ts` only includes `*.png`; files with other extensions are ignored. Also, `preload()` gates loading behind `ASSETS.asteroid`, so if the key is missing nothing is registered.

**Fix:** Rename the asset to end in `.png` and place it under `apps/client/src/assets/`. Verify `ASSETS.asteroid` is defined before constructing the game. Because the glob is `eager`, the manifest is ready at module evaluation, but Phaser's loader only runs during the scene `preload()` phase.

**Section sources**
- [assets.ts](../../../../apps/client/src/assets.ts)
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Layout Distortion Inside a Telegram/VK Container

**Symptom:** The mine area is too tall, covers HUD buttons, or shifts when the app starts inside a small web-app container.

**Cause:** Scenes measure DOM rectangles once at startup. In embedded containers the `#game` column can start smaller and grow later, so `freeArea()` returns stale values.

**Fix:** Rely on the two re-layout hooks already wired in `MineScene.create()`: `scale.on('resize', this.onLayout)` and `document.addEventListener('novus:layout', this.onLayout)`. The latter fires from `publishFreeArea()` only when boundaries genuinely changed (the delta is compared per-axis with a 1 px tolerance), and `window.addEventListener('resize')` in `layout.ts` republishes when the HUD element is still connected. Make sure your layout change triggers a resize or manually fires `novus:layout` after the DOM settles. Also remember that `layout(force)` short-circuits when dimensions are unchanged, so force the rebuild when a parent truly reshapes.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)
- [layout.ts](../../../../apps/client/src/ui/layout.ts)
- [styles.css](../../../../apps/client/src/styles.css)

### Hit Area Too Small on Big Veins

**Symptom:** Edge taps on enlarged veins do nothing.

**Cause:** Phaser defaults the interactive hit area to a diamond, shrinking the effective catch zone for shapes drawn with arcs and circles.

**Fix:** `syncVeins()` rewrites the hit area to a circle/tangent square `SetTo(hitRadius, hitRadius, hitRadius)` every frame, keeping the interactive zone larger than the visual circle. When you add new interactive shapes, always set a rectangular hit area explicitly.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Background Gradient Shifts After Resize

**Symptom:** The backdrop appears shifted or stretched after the container grows.

**Cause:** The backdrop `Image` is pinned to `(0, 0)` with `setOrigin(0, 0)` and depth `-30`; if a redraw path forgets to re-set the origin it can appear off-screen.

**Fix:** `drawBackdrop()` always calls `setPosition(0, 0).setOrigin(0, 0).setDepth(-30)` on an existing `backdrop` image, so ensure any new draw path does the same rather than assuming the object stays put.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

### Megavein Ring and Tap Zone Drift

**Symptom:** Tapping the visible gold ring hits nothing, or the HP minus label lands under the ring.

**Cause:** The ring hit area is expressed in the frame coordinate system — its centre is `(r, r)` relative to the circle's bounding box, not `(0, 0)`.

**Fix:** `syncMegaVein()` and `createMegaVein()` both call `hitArea.setTo(r, r, r)` and `ring.setPosition(x, y)`. If you modify either geometry, keep the two expressions for the radius in sync: `geometry?.ring ?? this.veinRadius`.

**Section sources**
- [MineScene.ts](../../../../apps/client/src/scenes/MineScene.ts)

## Conclusion

The visual layer of Novus-9 is organized around three disciplined boundaries: a single-source-of-truth palette in `shared/src/palette.ts` exporting both CSS variable names and canvas-safe RGB numbers, a generated asset manifest in `apps/client/src/assets.ts`, and Phaser scenes that derive all visual decisions from those two. `MineScene.ts` composes the asteroid surface from procedural primitives and a canvas texture whose size is derived from the viewport radius, sizes itself from the measured DOM free area while guarding against no-op rebuilds, and feeds back results to the store while writing diagnostic coordinates onto the canvas dataset for automated testing. `styles.css` mirrors every palette literal into `:root` variables so the DOM HUD and canvas share exact color values, verified by a design-system test. Pixel-art scaling is enabled globally, offscreen textures are reused across layouts, labels are mutated in place rather than recreated, megavein creation is deduplicated by id, and feedback helpers are rate-limited — together these choices keep the renderer responsive while targeting a strict 9:16 portrait viewport suitable for embedded Telegram/VK shells.

[No sources needed since this section summarizes without analyzing specific files]