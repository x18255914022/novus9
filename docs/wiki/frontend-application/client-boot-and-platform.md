---
title: "Boot Sequence & Platform Abstraction"
source: qoder-repowiki
slug: "client-boot-and-platform"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "frontend-application"
---
# Boot Sequence & Platform Abstraction

<cite>
**Referenced Files in This Document**
- [main.ts](../../../apps/client/src/main.ts)
- [platform.ts](../../../apps/client/src/platform.ts)
- [api.ts](../../../apps/client/src/api.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [clock.ts](../../../apps/client/src/clock.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [index.html](../../../apps/client/index.html)
- [vite.config.ts](../../../apps/client/vite.config.ts)
- [package.json](../../../apps/client/package.json)
- [platform.test.ts](../../../apps/client/test/platform.test.ts)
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

The `@novus/client` package is the browser-based game client for Novus-9, a tile-based mining and faction-competition simulation rendered with Phaser 3. The client's **boot sequence** is the single most important piece of client-side code: it discovers where the page is running (Telegram Mini App, VK Mini App, or a plain browser), authenticates against the backend via `POST /api/auth`, hydrates a reactive store with the player state, and finally mounts the Phaser canvas plus a DOM overlay HUD. Understanding this sequence is essential for anyone adding platform support, changing authentication behavior, tuning rendering settings, or debugging why the page renders blank on first load.

This document traces the boot from `index.html` through `main.ts`, explains the `Platform` abstraction in `platform.ts`, documents the thin HTTP helper in `api.ts`, and shows how `store.ts` receives the session token so the rest of the application can authenticate every server call. It also provides concrete code examples drawn from the real files, a step-by-step walkthrough of launching the client with `npm run dev` (the Vite development command declared in `apps/client/package.json`), and troubleshooting guidance for the three most common failure modes: CORS errors, missing/stale tokens, and silent authentication failures that leave the page blank.

## Project Structure

The client lives entirely under `apps/client/`. Its runtime surface is deliberately small: one HTML shell, one bootstrap entrypoint, four foundational modules (`platform`, `api`, `store`, `clock`), plus UI, scene, audio, live, assets, and settings modules.

```mermaid
flowchart TD
  HTML["index.html<br/>#app > #game + #stage + #ui"] --> MAIN["main.ts<br/>boot()"]
  MAIN --> PLATFORM["platform.ts<br/>detect()"]
  MAIN --> API["api.ts<br/>request(), setToken()"]
  MAIN --> STORE["store.ts<br/>Store"]
  MAIN --> LIVE["live.ts<br/>connectLive()"]
  MAIN --> SCENE["scenes/MineScene.ts"]
  MAIN --> HUD["ui/hud.ts"]
  API --> CLOCK["clock.ts<br/>serverNow()"]
```

**Diagram sources**
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)

The HTML shell is intentionally minimal: it defines the `#app` root, the `#game` container holding `<canvas id="stage">` and the `#ui` overlay div, and loads `/src/main.ts` as an ES module. There is no inline logic — everything happens inside `main.ts`.

**Section sources**
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [package.json:1-19](../../../apps/client/package.json#L1-L19)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)

## Core Components

### Platform Detection (`platform.ts`)

`platform.ts` exports a single factory function, `detect()`, which inspects the runtime environment and returns a `Platform` object conforming to the following interface:

| Member | Type | Description |
| --- | --- | --- |
| `kind` | `'tg' \| 'vk' \| 'dev'` | Which host SDK detected us |
| `initData` | `string?` | Telegram WebApp serialized init string, present only in `tg` mode |
| `vkParams` | `string?` | Raw URL search string with the leading character stripped, present only in `vk` mode |
| `devUid` | `string` | A stable-ish identifier cached in `localStorage` under `novus-dev-uid` |
| `ready()` | `void` | No-op in `vk`/`dev`; calls `tg.ready()` + `tg.expand()` in `tg` |
| `haptic()` | `void` | No-op in `vk`/`dev`; calls `HapticFeedback.impactOccurred('light')` in `tg` |

Detection priority is strict: if `window.Telegram?.WebApp?.initData` is truthy the environment is treated as Telegram; otherwise any URL query key beginning with `vk_` means VK Mini App; otherwise everything falls back to `dev`. The `dev` variant is what you get when launching from Vite locally.

`devUid()` encapsulates localStorage access with try/catch blocks on both `getItem` and `setItem`, because private browsing modes and some sandboxed iframes throw `SecurityError` rather than returning `null`. When storage is unavailable the uid exists only for the lifetime of the page.

**Section sources**
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)

### API Helper (`api.ts`)

`api.ts` is a tiny but central module. It holds a module-scoped `token` variable, exposes `setToken(value)` to populate it, and exports the typed `ApiError` class plus the async `request(method, path, body?)` function.

Key behaviors of `request()`:

| Behavior | Detail |
| --- | --- |
| Base URL resolution | Calls `fetch(path)` with the relative `path` directly — there is no configurable base URL prefix. Requests go to the current origin, e.g. `/api/auth`, `/api/state`, `/ws`. |
| Bearer token injection | If the module-scoped `token` is non-empty, the `Authorization: Bearer <token>` header is appended alongside `Content-Type: application/json`. |
| Body serialization | `body` is `JSON.stringify`'d only when defined; `undefined` omits the `body` field entirely so GET requests do not send a JSON body. |
| Response parsing | `response.json()` is wrapped in `.catch(() => ({}))` so non-JSON error bodies do not throw before status checking. |
| 4xx/5xx handling | `response.ok === false` raises `new ApiError(response.status, data)`. Callers catch this and branch on the error message (e.g. `'faction required'`). |
| Server-time sync | If the parsed response object has a numeric `serverTime` property, `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)` is invoked to keep `clock.ts`'s offset accurate. |

Because `token` is a module-level variable shared by all imports, calling `setToken(data.token)` from `main.ts` instantly makes it available to every future `request()` invocation — including the subsequent `store.refresh()` and every tap-flush call in `store.ts`.

**Section sources**
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)

### Reactive Store (`store.ts`)

`store.ts` exports a singleton `store` instance of the internal `Store` class. Its responsibilities include holding `player: PlayerState | null`, the latest server snapshot, and `drops: TapDrop[]`, a capped buffer (max 50) used to show "+N" popups. It tracks `pending: PendingTap[]`, the queue of taps not yet confirmed by the server, capped at `OFFLINE_TAP_BACKLOG`. It exposes `tap(mega, spot)` for optimistic local updates, `refresh()` for `GET /api/state`, and `run(path, body)`-style methods that flush pending taps before issuing an action request. It maintains a promise chain (`this.chain`) so all network requests execute FIFO and never interleave state application, and applies a per-request `skipPending` parameter so the server-confirmed batch is not double-applied when the response already accounts for it.

`idle` returns true only when the pending queue, the flush timer, and the flush task are all empty — `main.ts` uses this to decide whether background refresh is worth doing.

**Section sources**
- [store.ts:1-200](../../../apps/client/src/store.ts#L1-L200)

### Live Channel (`live.ts`)

`connectLive(onChipWar)` opens a WebSocket to `wss://${host}/ws` (or `ws://` over http), dispatches a `novus:live` custom event for each message, and calls `onChipWar` when `type === 'chipwar'`. On close, it schedules `open()` again after 5 seconds unless explicitly closed. This is the mechanism that keeps the chip-war countdown and faction pot figures fresh without polluting the request queue.

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Architecture Overview

The bootstrap is strictly linear: detect → authenticate → hydrate store → start game. Once the game starts, two bidirectional channels begin: the store pushes updates into the DOM HUD via `subscribe()`, and the server pushes live events that cause screens to redraw.

```mermaid
graph TB
  subgraph "Bootstrap Phase"
    BOOT["main.ts boot()"] --> DETECT["platform.ts detect()"]
    DETECT --> AUTH["api.ts POST /api/auth"]
    AUTH --> CHOOSE{"needs faction?"}
    CHOOSE -- "Yes" --> FCHOSE["Faction chooser UI"]
    FCHOSE --> AUTH
    CHOOSE -- "No" --> ENTER["enter(token, player)"]
    ENTER --> REFRESH["store.refresh() GET /api/state"]
    REFRESH --> GAME["startGame()"]
  end

  subgraph "Runtime Phase"
    ST["Store.player"] --> SUB["store.subscribe(renderHud)"]
    DROPS["Store.drops (cap 50)"] --> HUD["DOM HUD"]
    PENDING["pendingTaps (cap OFFLINE_TAP_BACKLOG)"] --> FLUSH["flush() POST /api/mine"]
    REFRESH --> PHASER["Phaser.Game + MineScene"]
    FLUSH --> REFRESH
  end

  BOOT --> DETECT
  GAME --> SUB
  GAME --> FLUSH
  GAME --> PHASER
  PHASER --> ST
  PHASER --> HOVER["connectLive(refreshSeason)"]
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Detailed Component Analysis

### Platform Detection Deep Dive

`detect()` performs environment detection using a fixed precedence order. The first truthy check wins, which matters because both Telegram and VK inject globals that may or may not be present.

```mermaid
flowchart TD
  START(["detect()"]) --> QY["Read new URLSearchParams(location.search)"]
  QY --> TGCHK["Is window.Telegram?.WebApp?.initData truthy?"]
  TGCHK -- "Yes" --> TGP["Return kind='tg'<br/>initData=tg.initData<br/>ready→tg.ready()+expand()<br/>haptic→HapticFeedback"]
  TGCHK -- "No" --> VKCHK["Any URL key starts with 'vk_'?"]
  VKCHK -- "Yes" --> VKP["Return kind='vk'<br/>vkParams=location.search.slice(1)<br/>removes leading char (? or &)"]
  VKCHK -- "No" --> DEVP["Return kind='dev'<br/>devUid=persisted or generated"]
  TGP --> END(["return Platform"])
  VKP --> END
  DEVP --> END
```

**Diagram sources**
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)

A subtle but important detail: `vkParams` stores `location.search.slice(1)` — i.e. the full query string *minus* its leading character (usually `?`), so consumers still expect exactly what the URL carries after the first character and should strip any remaining separators themselves if needed.

The `devUid()` helper is tested thoroughly in `test/platform.test.ts`, which verifies that detection survives `localStorage` throwing a `SecurityError`, and that the generated UID is cached under `novus-dev-uid` across multiple `detect()` calls.

**Section sources**
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [platform.test.ts:1-43](../../../apps/client/test/platform.test.ts#L1-L43)

### Authentication and Faction Chooser in `main.ts`

`main.ts` is the orchestration layer. It imports `detect` from `platform.ts`, `request` and `setToken` from `api.ts`, `store` from `store.ts`, and the UI/rendering pieces, then immediately executes `const platform = detect(); platform.ready();` at module top level.

The `boot()` function builds the auth payload: `{ platform: platform.kind, initData: platform.initData, vkParams: platform.vkParams, devUid: platform.devUid }`. It then awaits `request('POST', '/api/auth', payload)` inside a `try`/`catch`, capturing any thrown error message into a `failure` variable. Note that the payload passes `platform.kind` specifically (not the whole object), since the server needs the detection discriminator.

Authentication branches on the captured error:

| Condition | Action |
| --- | --- |
| Success (`failure === null`) | Call `enter(data)` |
| Error message exactly `'faction required'` | Render irreversible faction chooser UI |
| Any other error | Log `"auth failed:"` and render an error screen with a retry button that reloads the page |

The faction chooser iterates `FACTIONS`, renders each with its display name from `FACTION_NAMES` and the list of weapons unique to that faction from `WEAPONS`, tracks the chosen id, and on confirm issues `POST /api/auth { ...payload, faction }`. If confirmation fails, the error text is placed into the `#auth-error` element and the confirm button is re-enabled.

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)

### Game Startup and Pixel-Art Rendering

`startGame()` is gated by a module-level `started` boolean so the Phaser initializer runs exactly once even if called redundantly. Its steps:

1. Clear `#ui.innerHTML` and create a `.hud-root` div, appending it to `#ui`.
2. Call `mountScreens(ui)` to attach tabs/screens.
3. Subscribe `renderHud(hud)` to every store mutation and perform an initial render.
4. Instantiate `new Phaser.Game({...})` bound to `#stage`, with `pixelArt: true`, `input.windowEvents: false`, `scale.mode: RESIZE` centered in `#game`, the canvas background color from `UI_COLORS.canvas`, and `[new MineScene(platform)]` as the scene array.
5. Install a 1-second interval that updates the `chipwar-timer` element using `formatClock(chipWarAt - serverNow())`.
6. Define `refreshSeason()` which calls `GET /api/season` and persists `nextChipWarAt` both into the local `chipWarAt` variable and into the HUD via `setNextChipWar(...)`.
7. Install a 3-second interval that calls `store.refresh()` only when `document.visibilityState === 'visible'` and `store.idle`.
8. Listen for `visibilitychange` and force a refresh on return to visibility.
9. Call `refreshSeason()` and `connectLive(refreshSeason)`.

`pickRenderType()` attempts `canvas.getContext('webgl')`, requests the `WEBGL_lose_context` extension, immediately loses it (freeing the GPU context budget), and returns `Phaser.WEBGL` on success or `Phaser.CANVAS` on failure or exception. The `pixelArt: true` flag sets `antialias: false` plus `roundPixels: true`, giving nearest-neighbor scaling instead of bilinear smoothing — crucial because the asteroid is a 256×256 texture that would blur at fractional scale. The DOM overlay stays crisp independently via `image-rendering: pixelated` CSS.

```mermaid
flowchart TD
  SG(["startGame()"]) --> CLEAR["Clear #ui, create hud div,<br/>mountScreens(ui)"]
  CLEAR --> SUB["store.subscribe(renderHud)<br/>renderHud(hud)"]
  SUB --> PG["new Phaser.Game({canvas=#stage,<br/>type=pickRenderType(), pixelArt=true,<br/>scale=RESIZE in parent #game,<br/>scene=[MineScene])"]
  PG --> TICK["setInterval 1s → formatClock(chipWarAt)"]
  TICK --> SEASON["refreshSeason(): GET /api/season"]
  SEASON --> INTERVAL["setInterval 3s store.refresh() when idle+visible"]
  INTERVAL --> VIS["visibilitychange listener"]
  VIS --> LIVE["connectLive(refreshSeason)"]
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)

### Data Flow: `store.ts` Interaction with `api.ts` and `platform.ts`

`store.ts` does not import `platform.ts` directly, but it depends on `api.ts` for all HTTP traffic and on `clock.ts` for time-sensitive decisions like `megaVeinActive()`. The relationship between the three modules is:

- `main.ts` creates the `platform` object, passes it into `MineScene`, and calls `setToken()` after successful auth.
- `api.ts` reads the module-scoped `token` (set by `main.ts`) and attaches it as the `Authorization` bearer header on every request.
- `store.ts` uses `api.request()` internally through `requestState()`/`requestNow()`, so every state-sync and tap-flush request carries the token automatically.
- `store.ts` calls `syncServerTimeFromResponse(...)` indirectly via `api.ts`, keeping `clock.serverNow()` aligned with the server — which affects `tap()`, `consumeVein()`, and mega-vein expiry checks.

```mermaid
sequenceDiagram
  participant M as "main.ts"
  participant P as "platform.ts"
  participant A as "api.ts"
  participant S as "store.ts"
  participant C as "clock.ts"
  participant H as "HTTP Server"

  M->>P: detect()
  P-->>M: Platform {kind, initData, vkParams, devUid}
  M->>A: request("POST", "/api/auth", payload)
  A->>C: Date.now() (sentAt)
  A->>H: fetch("/api/auth", {headers: Authorization: Bearer})
  H-->>A: {token, player} + optional serverTime
  A->>C: syncServerTimeFromResponse(serverTime, sentAt, receivedAt)
  A-->>M: {token, player}
  M->>A: setToken(token)
  M->>S: setPlayer(player)
  M->>S: refresh()
  S->>A: request("GET", "/api/state")
  A->>H: fetch("/api/state")
  H-->>A: {player}
  A-->>S: data
  S->>S: setPlayer(withPending(data.player), "refresh")
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)

### Launch Walkthrough with `npm run dev`

The client script names are `dev`, `build`, and `preview` inside `apps/client/package.json`, invoked as `npm run dev` from the repository root (the workspace root script). Below is the exact sequence that occurs, mapped to source lines:

1. Vite starts the dev server with `base: './'` and a single-file plugin, proxying `/api` to `http://localhost:3000` and `/ws` to `ws://localhost:3000`. See [vite.config.ts:7](../../../apps/client/vite.config.ts#L7).
2. The browser loads `index.html`, which contains `#stage` and `#ui`. See [index.html:1-17](../../../apps/client/index.html#L1-L17).
3. The ES module loader executes `/src/main.ts`. See [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170).
4. `detect()` runs, resolving `kind` based on URL query keys and `window.Telegram.WebApp`. See [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63).
5. `boot()` sends `POST /api/auth` with `{ platform: platform.kind, initData, vkParams, devUid }`. See [main.ts:112-140](../../../apps/client/src/main.ts#L112-L140).
6. On success, `enter(data)` sets the token, hydrates the store, and calls `store.refresh()` → `GET /api/state`. See [main.ts:96-101](../../../apps/client/src/main.ts#L96-L101).
7. `startGame()` mounts the HUD, picks the render type, and instantiates `Phaser.Game`. See [main.ts:38-90](../../../apps/client/src/main.ts#L38-L90).
8. Intervals begin updating the chip-war timer, refreshing state every 3 seconds while idle, and `connectLive(refreshSeason)` connects the WebSocket. See [main.ts:90-170](../../../apps/client/src/main.ts#L90-L170).

If the server responds with an error whose message is `'faction required'`, step 6 instead renders the faction chooser UI and waits for user confirmation before sending a second `POST /api/auth` with the `faction` field included.

### Platform-Gated Behavior Behind the Checks

`main.ts` gates every platform-specific concern behind the `platform` object returned by `detect()`:

- The auth payload always includes `platform.kind`, `platform.initData`, `platform.vkParams`, and `platform.devUid`.
- `platform.ready()` is called at module top level before anything else, ensuring the Telegram app signals readiness and expands immediately.
- `haptic()` is available on the `platform` reference passed into `MineScene`, so the game loop can trigger haptics without knowing which platform it is on.
- All networking goes through `request()`, which transparently injects the token regardless of platform.

There are no `if (platform.kind === 'tg')` conditionals scattered throughout the game logic; the abstraction concentrates all branching in `platform.ts` and in the few places in `main.ts` that need platform-aware input or initialization.

## Dependency Analysis

The dependency graph below shows how the boot-layer modules relate to each other and to the shared library.

```mermaid
graph LR
  INDEX["index.html"] --> MAIN["main.ts"]
  MAIN --> PLATFORM["platform.ts"]
  MAIN --> API["api.ts"]
  MAIN --> STORE["store.ts"]
  MAIN --> LIVE["live.ts"]
  MAIN --> SCENE["MineScene.ts"]
  MAIN --> HUD["ui/hud.ts"]
  API --> CLOCK["clock.ts"]
  STORE --> API
  STORE --> SHARED["@novus/shared"]
  MAIN --> SHARED
  SCENE --> SHARED
  SCENE --> STORE
  SCENE --> PLATFORM
  HUD --> STORE
```

**Diagram sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)

Notable observations:

- `main.ts` depends on `platform.ts`, `api.ts`, `store.ts`, `live.ts`, `MineScene`, and the UI modules, making it the single composition root.
- `api.ts` depends only on `clock.ts` — no coupling to store or main.
- `store.ts` depends on `api.ts` and `clock.ts`, plus the shared simulation types.
- `platform.ts` has no internal dependencies, only a global type augmentation for `Window.Telegram.WebApp`.
- There are no circular imports among these core modules; the only cross-dependency is `store.ts` → `api.ts` → `clock.ts`, a clean one-directional chain.

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)

## Performance Considerations

Several design choices in the boot and API layers favor responsiveness and correctness over raw throughput:

- **Deterministic render-type selection**: `pickRenderType()` requests and immediately releases the WebGL context, avoiding permanent context ownership that could starve other tabs.
- **Pixel-art scaling**: `pixelArt: true` avoids bilinear interpolation entirely for the canvas, preventing blur at zoom levels other than 1x. This is a per-pixel optimization for a 256×256 asteroid texture.
- **Input scoping**: `input.windowEvents: false` confines keyboard/touch input to the canvas, preventing accidental mine clicks when tapping UI buttons overlaid on top of the game area.
- **Scale RESIZE**: The canvas derives its size from the parent element, which is important for portrait-column layouts and responsive resizing without explicit resize handlers.
- **Optimistic taps**: `store.tap()` applies drops locally first, deferring network I/O to a debounced flush batch. This keeps the UI instantaneous even when the network is slow.
- **Request chaining**: `store.enqueue()` serializes all network calls, so responses cannot overwrite newer state applied out of order. A `seq`/`appliedSeq` guard guards against race conditions where a late response would otherwise mutate state.
- **Visibility-aware polling**: The 3-second refresh is skipped while the tab is hidden, reducing unnecessary traffic during background operation in mini-apps.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### CORS Errors When the Client Is Not Served From the Same Origin as the Server

Symptom: `POST /api/auth` or `GET /api/state` fails with a CORS error in the console, and the page renders nothing.

Cause: `api.ts` calls `fetch(path)` with a bare relative path such as `/api/auth`. If the client is served from a different origin (for example, a standalone build hosted elsewhere) than the server at `localhost:3000`, the browser will refuse the cross-origin request unless the server emits the correct CORS headers.

Resolution options:

1. Use the Vite dev server proxy: `vite.config.ts` configures `/api` → `http://localhost:3000` and `/ws` → `ws://localhost:3000`, so local development works without CORS. See [vite.config.ts:7](../../../apps/client/vite.config.ts#L7).
2. Serve the built client from the same origin as the server, or configure the server's CORS policy to allow the client origin.
3. Avoid building the client into a bundle and serving it from another origin unless CORS headers are explicitly configured on the server.

A useful diagnostic: open the Network panel, inspect the preflight request, and confirm the server replies with `Access-Control-Allow-Origin` matching the page origin.

**Section sources**
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)

### Missing or Stale Session Tokens

Symptom: The client logs `"auth failed:"` repeatedly, or every request gets rejected with a 401-like error, but the page does not show an obvious error screen.

Cause: The bearer token is held in a module-scoped `token` variable inside `api.ts`. If `setToken(data.token)` is never called (for example because `boot()` takes the faction-choosing branch), every subsequent `request()` call sends an empty `Authorization` header, and the server rejects the request. Similarly, a token obtained in a previous session that is still attached to the cookie/localStorage of the page (by external code) but not refreshed by `main.ts` becomes stale.

Resolution:

1. Confirm that `boot()` completes the auth branch. In the faction-required case, the error message is exactly `'faction required'` and must not be treated as a generic failure. See [main.ts:127-145](../../../apps/client/src/main.ts#L127-L145).
2. Verify that `enter(data)` runs `setToken(data.token)` before `store.refresh()`. See [main.ts:96-101](../../../apps/client/src/main.ts#L96-L101).
3. Inspect the `Authorization` header in the Network panel — it should read `Bearer <token>` only after a successful `POST /api/auth`.
4. If a token is being persisted elsewhere (e.g. cookies), clear it so that only `api.ts`'s module-scoped `token` governs the session.

**Section sources**
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)

### Page Fails to Render Because Authentication Failed Silently

Symptom: The page shows either a blank screen or an error screen, with no playable game.

Cause breakdown:

| Scenario | Visual Result | Root Cause |
| --- | --- | --- |
| Auth throws a non-faction error | Error screen with `"Новус-9"` title, explanatory text, and a retry button | `failure` is captured and displayed; the game is never started |
| Auth succeeds but `store.refresh()` rejects | Error screen (same as above), because `enter()` catches the promise rejection and continues to `startGame()` | Network unreachable or token invalid |
| Faction chooser confirm fails | Same onboarding with `#auth-error` filled and `confirm` re-enabled | `UiError` thrown, caught, and logged |

Diagnostic steps:

1. Open the console. `main.ts` logs `"auth failed:"` for non-faction errors and additionally logs `"state refresh failed:"` when `store.refresh()` rejects. See [main.ts:132-139](../../../apps/client/src/main.ts#L132-L139).
2. Check the Network tab for the status code and the error body returned by `/api/auth`.
3. If you see the faction chooser, the first `POST /api/auth` did *not* fail — it returned a response that told the server the player needs to pick a faction. This is not an error condition.
4. If the page is completely blank (no error screen at all), verify that `document.getElementById('ui')` resolves in `boot()` and `enter()`; a missing `#ui` element causes an early crash due to the `!` assertion. See [main.ts:109-110](../../../apps/client/src/main.ts#L109-L110).
5. For the faction chooser specifically, ensure `FACTIONS` and `FACTION_NAMES` resolve from `@novus/shared`; a missing export would throw during JSX/template construction.

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)

### Additional Edge Cases Worth Knowing

- **Private browsing / blocked localStorage**: `devUid()` swallows `SecurityError` on both read and write, falling back to an in-memory uid. The detection still returns `kind === 'dev'`. This is exercised by `test/platform.test.ts`.
- **VK query string format**: `vkParams` stores `location.search.slice(1)`, so it retains whatever follows the leading character in the query string (typically `?`). Servers consuming it should strip that character.
- **Stale server time**: If the client machine's clock drifts significantly, `serverNow()` computed in `clock.ts` will be off. The `serverTime` field in API responses continuously re-synchronizes the offset; if the server never supplies it, time-sensitive features like mega-vein expiry may behave incorrectly.

**Section sources**
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [platform.test.ts:1-43](../../../apps/client/test/platform.test.ts#L1-L43)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)

## Conclusion

The `@novus/client` boot sequence is a compact, well-layered pipeline: `platform.ts` identifies the runtime, `main.ts` authenticates and branches on server feedback, `api.ts` centralizes bearer-token attachment and error typing, and `store.ts` optimistically buffers and reconciles player state. The `Platform` abstraction successfully isolates Telegram, VK, and dev environments behind `kind`, `ready()`, and `haptic()`, so platform-specific behavior does not leak into game logic.

Three lessons stand out for future maintenance:

1. **Keep authentication branching in one place.** The `'faction required'` sentinel value is the contract between client and server; changing it requires coordination across `main.ts`, tests, and any third-party integration.
2. **Preserve the one-way dependency chain.** `main.ts` → `platform`/`api`/`store`, and `api.ts` → `clock.ts`. Adding cycles here risks unpredictable module evaluation order.
3. **Always route new server communication through `request()`.** Direct `fetch()` calls bypass token injection and server-time sync, silently reintroducing the CORS and stale-clock bugs this layer was designed to prevent.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Quick Reference: Module Responsibilities

| Module | Responsibility | Key Exports |
| --- | --- | --- |
| `main.ts` | Bootstrap orchestration, auth flow, Phaser startup, intervals, live connect | None (script entrypoint) |
| `platform.ts` | Runtime detection, `Platform` interface, dev UID | `detect()` |
| `api.ts` | Token holder, HTTP transport, typed errors | `request()`, `setToken()`, `ApiError` |
| `store.ts` | Optimistic player state, tap batching, flushing | `store` |
| `clock.ts` | Server-client time sync | `syncServerTime`, `syncServerTimeFromResponse`, `serverNow` |
| `live.ts` | WebSocket reconnect loop | `connectLive`, `LIVE_EVENT` |
| `index.html` | Canvas + DOM mount points | `#game`, `#ui`, `#stage` |
| `vite.config.ts` | Dev server proxy configuration | `proxy: ['/api', '/ws']` |

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [index.html:1-17](../../../apps/client/index.html#L1-L17)
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)