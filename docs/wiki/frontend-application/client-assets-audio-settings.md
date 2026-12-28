---
title: "Assets, Audio & Settings Persistence"
source: qoder-repowiki
slug: "client-assets-audio-settings"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "frontend-application"
---
# Assets, Audio & Settings Persistence

<cite>
**Referenced Files in This Document**
- [assets.ts](../../../apps/client/src/assets.ts)
- [audio.ts](../../../apps/client/src/audio.ts)
- [settings.ts](../../../apps/client/src/settings.ts)
- [main.ts](../../../apps/client/src/main.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [platform.ts](../../../apps/client/src/platform.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [fonts.css](../../../apps/client/src/styles/fonts.css)
- [toast.ts](../../../apps/client/src/ui/toast.ts)
- [index.html](../../../apps/client/index.html)
- [package.json](../../../apps/client/package.json)
- [vite.config.ts](../../../apps/client/vite.config.ts)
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
This document explains how the Novus-9 client loads assets, plays audio, and persists user settings. The three modules under focus are:

- **`assets.ts`** — discovers `.png` images at build time, turns them into a key-to-data-URI map (`ASSETS`), and renders `<img>` tags via `icon()`. Phaser uses this map to load textures as inline data URIs.
- **`audio.ts`** — synthesizes all short sound effects with WebAudio oscillators instead of loading audio files, so the single-file bundle stays small. It respects the stored `sound` toggle and `volume`, and guards audio-context creation behind a first user gesture (required inside VK/Telegram WebView wrappers).
- **`settings.ts`** — reads/writes the player's settings from `localStorage` under the key `novus-settings`. It validates each persisted field against defaults and supplies a system-level reduced-motion query that is not written to storage.

Together they are wired up during boot (`main.ts`) and consumed by scenes and UI panels (`MineScene.ts`, `hud.ts`, `screens.ts`, `nav.ts`). The build-time pipeline is defined by `vite.config.ts` plus `package.json` scripts, which produce one self-contained HTML file with everything inlined through `vite-plugin-singlefile`.

## Project Structure
The client workspace contains the game logic and resources under `apps/client`. The relevant pieces for this document are:

| Path | Role |
| --- | --- |
| `apps/client/index.html` | SPA shell; mounts `#game` canvas (`#stage`) and `#ui` overlay; imports `/src/main.ts` as module |
| `apps/client/package.json` | Scripts (`dev`, `build`, `preview`), runtime deps (`phaser`, `@novus/shared`), dev deps (`vite`, `vite-plugin-singlefile`) |
| `apps/client/vite.config.ts` | Single-file bundling, relative base path, ES2020 target, dev proxy |
| `apps/client/src/assets.ts` | Build-time asset discovery → `ASSETS` map + `icon()` helper |
| `apps/client/src/audio.ts` | WebAudio oscillator-based SFX engine with settings-aware play gate |
| `apps/client/src/settings.ts` | LocalStorage-backed settings store with validation, defaults, and reduced motion |
| `apps/client/src/main.ts` | Boot, auth, platform detection, Phaser bootstrap, HUD subscription |
| `apps/client/src/scenes/MineScene.ts` | Phaser scene that loads the asteroid texture via `ASSETS` and calls `play()` |
| `apps/client/src/ui/hud.ts` | HUD rendering that emits audio events and uses `icon()` |
| `apps/client/src/ui/nav.ts` / `screens.ts` | Navigation and screens using `ASSETS`/`icon()` and reading/writing settings |
| `apps/client/src/ui/toast.ts` | Toast notifications gated on `getSettings().sound` |
| `apps/client/src/styles/fonts.css` | Embedded Inter/Tektur fonts as data URIs (no external network request) |
| `apps/client/src/styles.css` | All UI stylesheets inlined into the single file |

```mermaid
graph TB
    subgraph "Build Input"
        IDX["index.html"]
        SRC_MAIN["src/main.ts"]
        SRC_ASSETS["src/assets.ts"]
        SRC_AUDIO["src/audio.ts"]
        SRC_SETTINGS["src/settings.ts"]
        SRC_STYLES["src/styles.css<br/>src/styles/fonts.css"]
        PNGS["src/assets/*.png"]
    end
    subgraph "Vite Pipeline"
        VCFG["vite.config.ts<br/>singlefile plugin"]
        PKG["package.json<br/>scripts"]
    end
    subgraph "Build Output"
        DIST["dist/index.html<br/>(single self-contained file)"]
    end
    subgraph "Runtime"
        PHASER["Phaser Game<br/>(WebGL or Canvas)"]
        STORE["Store (state)"]
        HUD["HUD + Screens"]
        LSTORE["localStorage"]
    end

    SRC_MAIN --> IDX
    PNGS --> SRC_ASSETS
    SRC_ASSETS --> DIST
    SRC_AUDIO --> DIST
    SRC_SETTINGS --> DIST
    SRC_STYLES --> DIST
    PKG --> VCFG
    VCFG --> DIST
    DIST --> PHASER
    PHASER --> STORE
    STORE --> HUD
    HUD --> SRC_AUDIO
    HUD --> SRC_ASSETS
    HDR["MineScene"] --> SRC_ASSETS
    HDR --> SRC_AUDIO
    HDR --> SRC_SETTINGS
    HDR --> PHASER
    HUD --> LSTORE
    HDR --> LSTORE
```

**Diagram sources**
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)

**Section sources**
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)

## Core Components

### `assets.ts` — Asset Discovery and Inline Loading
At build time, `import.meta.glob('./assets/*.png', { eager: true, query: '?inline', import: 'default' })` grabs every PNG found directly under `src/assets/` and inlines it as a data URI. Those entries are normalized into an `ASSETS` map whose keys are the filename without the directory prefix and extension. The exported `icon(key, size)` returns an `<img>` tag when a matching asset exists and an empty string when it does not — this is the "procedural fallback": if no image was declared, the caller keeps rendering text only.

Phaser consumes this map in `MineScene.preload()`: `if (ASSETS.asteroid) this.load.image('asteroid', ASSETS.asteroid);` — the asset is only registered if the bundle actually produced one, so a missing PNG degrades gracefully rather than 404ing. The same map powers the navigation panel background (`base-${faction}`) and hundreds of `<img>` icons rendered through `icon()`.

Path resolution is entirely relative to the build output because `vite.config.ts` sets `base: './'` and the single-file plugin embeds everything. There is no separate manifest file; the glob itself is the manifest, evaluated once at build time.

### `audio.ts` — Synthesized SFX with User-Gesture Gate
All SFX are generated on the fly with WebAudio `OscillatorNode` + `GainNode` tones. A cached module-level `ctx` is lazily created inside `context()`, which:

- Returns `null` when running server-side (`window` undefined).
- Resolves `AudioContext` or the legacy `webkitAudioContext`.
- Catches the constructor failure and returns `null`.
- Calls `resume()` when the context is `suspended` — browsers keep contexts suspended until the user interacts with the page, which is why the guard exists. Every `play()` call goes through `context()`, so the resume is attempted on the first meaningful input.

`play(name)` reads `{ sound, volume }` from `getSettings()`, bails out early when `sound` is off or `volume <= 0`, then dispatches the name into the appropriate frequency/gain/duration `tone(...)` calls. Each `SoundName` variant maps to distinct oscillator types and frequencies (e.g., `'tap'` uses a triangle wave with random pitch variance, `'mega'` double-tone sweep, `'blocked'` square wave, etc.). There is no background track looping; the design intentionally avoids audio files so the app remains a single HTML bundle.

### `settings.ts` — Validated LocalStorage Store
The exported `Settings` interface has four fields: `sound` (boolean), `volume` (number 0..1), `haptics` (boolean), `shake` (boolean). The module-level constant `KEY = 'novus-settings'` names the storage bucket, and `DEFAULTS` provides the initial values.

Reading (`read()`) catches parsing failures — this covers private-mode browsing where `localStorage` throws — and always returns valid defaults. Each parsed field is validated by type and range, so a corrupted or partially migrated value never corrupts the active object. Writing (`updateSettings(patch)`) merges the patch over the current object, serializes to JSON, and writes to `localStorage`; write failures are silently ignored but the in-memory `current` still reflects the change for the rest of the session.

A separate concern is `prefersReducedMotion()`, backed by `window.matchMedia('(prefers-reduced-motion: reduce)')` with a live `change` listener. This value lives in memory only and is refreshed at runtime — it is not persisted.

## Architecture Overview
The boot sequence connects all three subsystems. `main.ts` detects the platform (Telegram WebApp, VK Mini App, or local dev), authenticates, refreshes state, then constructs a Phaser game. Phaser's render loop drives `MineScene`, while a DOM overlay in `#ui` hosts the HUD and screens. The HUD subscribes to the global `store` and re-renders on every state change; it also calls `play()` and `icon()`. Settings are read eagerly at startup so audio and visual preferences apply before the first frame.

```mermaid
sequenceDiagram
    participant Browser as "Browser"
    participant Main as "main.ts"
    participant Platform as "platform.ts"
    participant API as "api.ts (/api/auth)"
    participant Phaser as "Phaser.Game"
    participant Scene as "MineScene.ts"
    participant Assets as "assets.ts"
    participant Audio as "audio.ts"
    participant Settings as "settings.ts"
    participant HUD as "hud.ts"
    participant LStore as "localStorage"

    Browser->>Main: boot()
    Main->>Platform: detect()
    Platform-->>Main: platform (kind, ready, haptic)
    Main->>API: POST /api/auth(payload)
    API-->>Main: token + player
    Main->>Main: startGame()
    Note over Main: mountScreens, store.subscribe(renderHud)
    Main->>Phaser: new Phaser.Game({ canvas, scene, scale })
    Phaser->>Scene: preload()
    Scene->>Assets: check ASSETS.asteroid
    Assets-->>Scene: data URI or undefined
    Scene->>Phaser: load.image(...) only if present
    Phaser->>Scene: create()
    HUD->>LStore: getSettings()
    LStore-->>HUD: Settings snapshot
    HUD->>Audio: play('quota' | 'radar')
    Audio->>Settings: getSettings()
    Settings-->>Audio: { sound, volume }
    Audio->>Browser: Oscillator tone (or silent)
    Player tap->>Scene: handle tap
    Scene->>Audio: play('tap' | 'mega' | 'blocked')
    Scene->>Settings: getSettings().haptics / shake
    Settings-->>Scene: bools
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [MineScene.ts:539-581](../../../apps/client/src/scenes/MineScene.ts#L539-L581)
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)

## Detailed Component Analysis

### Asset Loading Pipeline
Assets live as `*.png` directly under `src/assets/`. The glob `import.meta.glob('./assets/*.png', { eager: true, query: '?inline', import: 'default' })` evaluates at module load time during bundling and produces a `Record<string, string>` mapping the raw path to the embedded data URI. The key normalization strips the leading path segment and the `.png` extension, so a file named `asteroid.png` yields the key `asteroid`. Consumers reference these keys as plain strings — e.g. `ASSETS.asteroid`, `ASSETS['ore-green-3']`, `ASSETS['base-' + faction]`.

Two consumers stand out:

- **Phasar textures** — `MineScene.preload()` conditionally registers the asteroid texture only if the key exists. This means building without the PNG is safe; Phaser simply draws nothing instead of erroring.
- **DOM icons** — `icon(key, size)` returns a fully-formed `<img class="icon" src="${src}" width="${size}" height="${size}">` element, or an empty string when the key is absent. Hundreds of calls across `hud.ts`, `nav.ts`, and `screens.ts` rely on this idempotent nullability.

Because the single-file plugin embeds every resource into the output HTML, there are no independent asset URLs after build. Relative paths only matter at development time, where Vite serves assets from its dev server root.

```mermaid
flowchart TD
    Start(["Bundle start"]) --> Glob["import.meta.glob('./assets/*.png')"]
    Glob --> Inlined{"Inline as data URI?"}
    Inlined -->|Yes| BuildMap["Build Record[path -> data URI]"]
    BuildMap --> Normalize["Strip dir prefix + '.png'"]
    Normalize --> ExportASSETS["Export ASSETS map"]
    ExportASSETS --> ConsumeUI["icon(key) -> <img src=data:...>"]
    ExportASSETS --> ConsumePhaser["preload(): load.image(...) only if present"]
    Inlined -->|No| EmptyKey["Key missing -> icon() returns ''"]
    EmptyKey --> ConsumeUI
    EmptyKey --> ConsumePhaser
    ConsumeUI --> Render(["Rendered in DOM"])
    ConsumePhaser --> Frame(["Drawn on canvas"])
```

**Diagram sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [MineScene.ts:539-581](../../../apps/client/src/scenes/MineScene.ts#L539-L581)
- [hud.ts:78-104](../../../apps/client/src/ui/hud.ts#L78-L104)

**Section sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [MineScene.ts:539-581](../../../apps/client/src/scenes/MineScene.ts#L539-L581)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:15-15](../../../apps/client/src/ui/nav.ts#L15-L15)

### Audio Engine Deep Dive
The audio engine deliberately avoids any audio file dependency. The `SoundName` union (`'tap' | 'mega' | 'blocked' | 'ok' | 'error' | 'quota' | 'radar'`) enumerates every playable event. Each branch in `play(name)` schedules one or two oscillator tones with specific frequencies, durations, gain ramps, and waveform types. Short SFX are instantaneous; there is no looping background music.

Critical behaviors:

- **User-gesture gate.** Browsers suspend `AudioContext` until the user interacts. The `context()` helper calls `resume()` on the first call, so the very first audio-related input unlocks playback. This is essential for Telegram/VK WebViews, which refuse to create a usable context until a native touch/click occurs.
- **Mute/unmute without destroy.** Calling `play()` after toggling `sound` or `volume` simply re-reads `getSettings()` and short-circuits when muted. No teardown or recreation of the context happens. Muting is therefore free and reversible.
- **Volume is applied per tone.** Every `tone` call multiplies its gain by the current `volume`, so adjusting volume mid-session takes effect immediately on subsequent sounds.

```mermaid
flowchart TD
    Call([play(name)]) --> Read["Read { sound, volume } from getSettings()"]
    Read --> Enabled{"sound == true AND volume > 0?"}
    Enabled -->|No| Silent(["Return immediately"])
    Enabled -->|Yes| Ctx["context() -> lazy init + resume"]
    Ctx --> HasCtx{"Context available?"}
    HasCtx -->|No| Silent
    HasCtx -->|Yes| Dispatch{"name"}
    Dispatch -->|"tap"| Tap["triangle 500-580Hz, 60ms"]
    Dispatch -->|"mega"| Mega["triangle 660Hz+990Hz"]
    Dispatch -->|"radar"| Radar["sine 420Hz->760Hz sweep"]
    Dispatch -->|"blocked"| Blocked["square 170Hz, 140ms"]
    Dispatch -->|"ok"| Ok["sine 700Hz->940Hz"]
    Dispatch -->|"error"| Err["sawtooth 230Hz, 180ms"]
    Dispatch -->|"quota"| Quota["triangle 523/659/784 triad"]
```

**Diagram sources**
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)

**Section sources**
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [MineScene.ts:539-581](../../../apps/client/src/scenes/MineScene.ts#L539-L581)
- [hud.ts:43-104](../../../apps/client/src/ui/hud.ts#L43-L104)
- [screens.ts:780-800](../../../apps/client/src/ui/screens.ts#L780-L800)
- [toast.ts:25-25](../../../apps/client/src/ui/toast.ts#L25-L25)

### Settings Persistence Deep Dive
Settings are stored under the single key `novus-settings` as a JSON object. The read path performs defensive validation on each field:

| Field | Type | Validation Rule | Default |
| --- | --- | --- | --- |
| `sound` | boolean | Only accepted if a boolean | `true` |
| `volume` | number | Only accepted if `0 <= n <= 1` | `0.6` |
| `haptics` | boolean | Only accepted if a boolean | `true` |
| `shake` | boolean | Only accepted if a boolean | `true` |

The `prefersReducedMotion()` getter is separate: it is not part of `Settings` and not persisted. It is backed by a media query with a live `change` listener, so disabling motion in the OS takes effect immediately without a reload. The mobile vibration capability comes from `platform.ts`, which wraps `vk_web.HapticFeedback.impactOccurred('light')` inside the Telegram wrapper.

Writes go through `updateSettings(patch)`, which merges over the live `current` object first and then attempts to persist. If `localStorage` is unavailable (private mode, sandbox, quota exceeded), the write fails silently but the in-memory setting still applies until page reload — documented explicitly in the source comment.

```mermaid
classDiagram
    class Settings {
        +boolean sound
        +number volume
        +boolean haptics
        +boolean shake
    }
    class StoreModule {
        -string KEY
        -Settings DEFAULTS
        -Settings current
        -boolean reducedMotion
        +read() Settings
        +getSettings() Settings
        +updateSettings(patch) Settings
        +prefersReducedMotion() boolean
    }
    class Platform {
        +string kind
        +string initData
        +string vkParams
        +string devUid
        +ready() void
        +haptic() void
    }
    class MineScene {
        +preload() void
        +create() void
    }
    class Hud {
        +renderHud(root) void
    }

    StoreModule --> Settings : "produces"
    StoreModule --> StoreModule : "reads current"
    MineScene --> StoreModule : "reads haptics/shake/motion"
    Hud --> StoreModule : "reads sound/volume"
    MineScene --> Platform : "calls haptic()"
```

**Diagram sources**
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [MineScene.ts:1-120](../../../apps/client/src/scenes/MineScene.ts#L1-L120)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)

**Section sources**
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [MineScene.ts:570-581](../../../apps/client/src/scenes/MineScene.ts#L570-L581)
- [screens.ts:500-520](../../../apps/client/src/ui/screens.ts#L500-L520)
- [screens.ts:780-800](../../../apps/client/src/ui/screens.ts#L780-L800)

### Build-Time Pipeline
The client is built with Vite and `vite-plugin-singlefile`:

- **`package.json` scripts:** `dev` runs `vite` (development server with hot reload), `build` runs `vite build`, and `preview` runs `vite preview`. Runtime dependencies are `phaser` and `@novus/shared`; dev dependencies are `vite` and `vite-plugin-singlefile`.
- **`vite.config.ts`:** Sets `base: './'` so references resolve relative to the served HTML document; enables `viteSingleFile()` which bundles CSS and assets inline into the resulting HTML; targets `es2020` with a raised chunk warning limit of 4000; configures a dev proxy forwarding `/api` and `/ws` to `http://localhost:3000`.
- **`index.html`:** Minimal SPA shell with a fixed-width 9:16 column containing `#app`, nested `#game` (holding `#stage` canvas), and `#ui` overlay. It imports `/src/main.ts` as a module. Because the whole payload is embedded, the production artifact is a single standalone HTML file served from any origin without CORS configuration.

For the desktop prototype (not the production client) fonts are loaded via Google Fonts; for the bundled client, `styles/fonts.css` embeds Inter and Tektur as data URIs, keeping zero network requests for fonts.

```mermaid
flowchart LR
    PN["package.json scripts"] --> Vite["vite build / vite dev"]
    VC["vite.config.ts"] --> Vite
    HTML["index.html"] --> Vite
    TS["src/*.ts"] --> Vite
    PNG["src/assets/*.png"] --> Vite
    CSS["src/styles.*"] --> Vite
    Vite --> OUT["dist/index.html<br/>fully inlined"]
```

**Diagram sources**
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [index.html:1-17](../../../apps/client/index.html#L1-L17)

**Section sources**
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [fonts.css:1-14](../../../apps/client/src/styles/fonts.css#L1-L14)

## Dependency Analysis
The three modules sit in a shallow hierarchy with well-defined interfaces.

- `audio.ts` depends only on `settings.ts`.
- `assets.ts` has no dependencies (only a Vite type reference).
- `settings.ts` has no application dependencies; it reads `window` only when available.
- `MineScene.ts` depends on `assets.ts`, `audio.ts`, and `settings.ts`.
- `hud.ts` depends on `assets.ts` and `audio.ts`.
- `main.ts` orchestrates everything but does not import these modules directly; boot order is established by Phaser lifecycle and the DOM subscription chain.

```mermaid
graph LR
    Assets["assets.ts"]
    Audio["audio.ts"]
    Settings["settings.ts"]
    Mine["MineScene.ts"]
    Hud["hud.ts"]
    Nav["nav.ts"]
    Screens["screens.ts"]
    Main["main.ts"]

    Audio --> Settings
    Mine --> Assets
    Mine --> Audio
    Mine --> Settings
    Hud --> Assets
    Hud --> Audio
    Nav --> Assets
    Screens --> Assets
    Screens --> Settings
    Main --> Mine
    Main --> Hud
    Main --> Screens
```

**Diagram sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [MineScene.ts:1-120](../../../apps/client/src/scenes/MineScene.ts#L1-L120)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)

**Section sources**
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)

## Performance Considerations
- **Zero-network asset strategy.** Because the single-file plugin embeds all images and styles, the first paint needs no additional asset fetches beyond the main document. This greatly reduces waterfall latency in constrained environments like mini-app webviews.
- **Oscillator-based SFX.** Synth tones are virtually free compared to decoding/playing an audio buffer. Each SFX allocates an oscillator and gain node, starts them, and stops them within tens of milliseconds — no lingering nodes.
- **Lazy audio context.** The `AudioContext` is constructed once and reused; repeated `play()` calls avoid recreation overhead. `resume()` is idempotent and short-circuited when already resumed.
- **Conditional asset registration.** `if (ASSETS.asteroid)` prevents Phaser from attempting to load a non-existent asset, avoiding wasted work and potential errors.
- **LocalStorage I/O batching.** `updateSettings` writes at most once per settings change; the UI re-reads from the in-memory `current` object between writes.
- **Reduced motion query caching.** `prefersReducedMotion()` maintains a single module-level boolean updated by the media-query event, avoiding repeated query construction.

## Troubleshooting Guide

### Audio does not play until the first interaction
**Cause:** The browser keeps `AudioContext` in the `suspended` state until a user gesture. In Telegram/VK WebViews this requirement is enforced even more strictly.  
**Diagnosis:** Check that `play()` is invoked only in response to a user-initiated event handler (tap, click, button press). Inspect whether `ctx.state === 'suspended'` before calling `resume()` in the `context()` function.  
**Fix:** Ensure audio callbacks are bound to real user gestures, not to timers or auto-execution at boot. The existing `context()` helper already calls `resume()` defensively, so the fix is typically at the call site. Confirm the `sound` flag and `volume > 0` via `getSettings()` before invoking `play()`.

**Section sources**
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)

### Assets return 404 after a rebuild because the base path changed
**Cause:** The dev server and the production output serve assets from different roots. If `base` were set to an absolute path, the inlined data URIs would still work but any URL-style imports would break.  
**Diagnosis:** Verify that `vite.config.ts` declares `base: './'` so all references resolve relative to the served HTML document. Confirm the artifact is the single inlined `dist/index.html` (the `viteSingleFile()` plugin is enabled).  
**Fix:** Keep `base: './'` and do not reference absolute paths in asset code. When adding new assets, place them under `src/assets/` so `import.meta.glob` picks them up automatically; no manifest edit is required.

**Section sources**
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

### Settings do not persist when third-party cookies are blocked
**Cause:** `localStorage` is blocked in private/incognito mode, some privacy-focused browsers, or restrictive iframe/embedding policies. The read/write functions wrap `localStorage` access in `try/catch`, so failures degrade to defaults rather than crashing.  
**Diagnosis:** Open DevTools Application tab → Storage → Local Storage and verify the `novus-settings` key is absent or being rejected.  
**Fix:** Accept that `localStorage` is a best-effort persistence mechanism here. Settings still take effect in-memory for the duration of the page session even when writes fail (documented in `updateSettings`). For truly durable cross-tab/stateless needs, the pattern used elsewhere in the app is to sync via the server endpoint rather than relying on storage alone.

**Section sources**
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)

## Conclusion
The Novus-9 client achieves a tiny, single-file distribution by embedding all assets and styles at build time and synthesizing sound effects with WebAudio oscillators rather than shipping audio files. Asset discovery is driven by `import.meta.glob`, producing a `ASSETS` map that both Phaser textures and DOM icons consume safely with null-friendly lookups. Audio playback is gated behind a user gesture through a lazily initialized `AudioContext`, while mute/unmute is implemented by re-reading settings on every call instead of recreating the context. Settings persistence is a straightforward `localStorage` record with strict per-field validation and sensible defaults, complemented by a non-persisted reduced-motion preference read from the operating system. The build pipeline is minimal: three npm scripts backed by a nine-line Vite config that enables single-file output and a relative base path. Together these choices give robust behavior inside mini-app webviews where networking is restricted and autoplay policies are strict.

## Appendices

### Practical Example: Adding a New SFX Sound
1. Decide the `SoundName` you want (e.g., `'ping'`).  
2. Extend the `SoundName` union in `audio.ts` to include the new name.  
3. Add a branch in `play(name)` that schedules the desired oscillator tone(s) with appropriate frequency, duration, gain, and waveform.  
4. Call `play('ping')` at the relevant event boundary — for example in a HUD handler or a scene tap callback.  
5. Wrap the call behind `getSettings()` checks if you want it affected by the `sound`/`volume` toggles (this is the default behavior of every branch).

**Section sources**
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)

### Practical Example: Adding a New Setting Field with Migration
1. Add the new property to the `Settings` interface in `settings.ts`.  
2. Add a corresponding entry in `DEFAULTS` with the desired initial value.  
3. In `read()`, add a typed/range check that falls back to `DEFAULTS` when the persisted value is missing or invalid. This acts as the migration step for older saved records.  
4. Expose the field where consumed — for instance read it in `MineScene` or `screens.ts` and render/edit it in the settings panel.  
5. Persist updates through `updateSettings({ ... })`, which handles merging and writing.

```mermaid
flowchart TD
    Start(["Read settings"]) --> Raw["localStorage.getItem('novus-settings')"]
    Raw --> Parsed["JSON.parse(raw)"]
    Parsed --> Validate{"Field present AND correct type/range?"}
    Validate -->|Yes| UseValue["Use persisted value"]
    Validate -->|No| UseDefault["Fall back to DEFAULTS.field"]
    UseValue --> Merge["Merge into Settings object"]
    UseDefault --> Merge
    Merge --> Snapshot["Expose via getSettings()"]
    Snapshot --> Apply["Apply to audio, visuals, haptics"]
```

**Diagram sources**
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)

**Section sources**
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [screens.ts:780-800](../../../apps/client/src/ui/screens.ts#L780-L800)

### Practical Example: Running the Client in Development Mode
1. From the client workspace, run `npm run dev`. This starts Vite's dev server.  
2. Open the served URL in a browser. The script tag in `index.html` imports `/src/main.ts`, which boots authentication, platform detection, and Phaser.  
3. Edit any source file (including a PNG under `src/assets/`) — Vite's HMR updates the module graph and assets inlined by `import.meta.glob` pick up new images on the next full reload.  
4. The dev proxy forwards `/api` and `/ws` to `http://localhost:3000`, so the game can reach the backend without changing client code.  
5. When satisfied, run `npm run build` to produce `dist/index.html`, then serve it through a static server or `npm run preview`.

**Section sources**
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)