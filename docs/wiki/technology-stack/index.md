---
title: "Technology Stack & Architecture Overview"
source: qoder-repowiki
slug: "technology-stack"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Technology Stack & Architecture Overview

<cite>
**Referenced Files in This Document**
- [package.json](../../../package.json)
- [shared/package.json](../../../shared/package.json)
- [shared/src/index.ts](../../../shared/src/index.ts)
- [shared/src/config.ts](../../../shared/src/config.ts)
- [shared/src/palette.ts](../../../shared/src/palette.ts)
- [shared/src/rng.ts](../../../shared/src/rng.ts)
- [apps/client/package.json](../../../apps/client/package.json)
- [apps/client/vite.config.ts](../../../apps/client/vite.config.ts)
- [apps/client/tsconfig.json](../../../apps/client/tsconfig.json)
- [apps/client/src/main.ts](../../../apps/client/src/main.ts)
- [apps/client/src/api.ts](../../../apps/client/src/api.ts)
- [apps/client/src/live.ts](../../../apps/client/src/live.ts)
- [apps/server/package.json](../../../apps/server/package.json)
- [apps/server/tsconfig.json](../../../apps/server/tsconfig.json)
- [apps/server/src/index.ts](../../../apps/server/src/index.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/server/src/db.ts](../../../apps/server/src/db.ts)
- [apps/server/src/ws.ts](../../../apps/server/src/ws.ts)
- [apps/server/src/season.ts](../../../apps/server/src/season.ts)
- [apps/server/src/seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [apps/server/test/e2e/smoke.mjs](../../../apps/server/test/e2e/smoke.mjs)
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
Novus-9 is a vertical idle-mining mini-game for VK Mini Apps and Telegram WebApp. It uses an authoritative-server model where the browser renders the mining scene through Phaser, shows HUD overlays with DOM UI, and defers all state-changing logic to the server. The repository is a TypeScript-first monorepo organized as npm workspaces so that `@novus/shared` can be imported identically by both the client and the server.

The shared package exports pure balance constants, types, palette tokens, a deterministic RNG abstraction, and simulation functions. The client depends only on Phaser and `@novus/shared`; the server depends on Express, better-sqlite3, ws, and `@novus/shared`. Deployment requires a single origin so that mini-apps loaded inside platforms do not need CORS or absolute API URLs.

## Project Structure
The root manifest declares three workspaces: `shared`, `apps/server`, and `apps/client`. Top-level scripts forward commands into workspace packages. The root also installs development tooling used by every workspace: TypeScript, Vitest, Playwright, and tsx.

```mermaid
graph TB
  Root["novus root<br/>npm workspaces"]
  Shared["@novus/shared<br/>types, config, palette, rng, sim"]
  Client["@novus/client<br/>Vite + Phaser + TypeScript"]
  Server["@novus/server<br/>Express + better-sqlite3 + ws"]

  Root --> Shared
  Root --> Client
  Root --> Server
  Client --> Shared
  Server --> Shared
```

**Diagram sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

### Workspace responsibilities

| Workspace | Runtime | Responsibility |
|---|---|---|
| `shared` | Browser and Node | Types, numeric balance configuration, shared palette tokens, deterministic RNG, pure simulation logic |
| `@novus/client` | Browser | Vite build, Phaser canvas rendering, DOM HUD overlay, session entry, tap buffering, store updates, live event handling |
| `@novus/server` | Node.js | Express HTTP routes, authentication middleware, SQLite persistence, rate limiting, seasons, chip wars, factions, WebSocket broadcast hub |

### Development versus production topology

In development, `npm run dev:server` starts Express on `PORT` (default `3000`) and `npm run dev:client` starts Vite on port `5173`. The Vite configuration proxies `/api` and `/ws` to the running server, which avoids cross-origin concerns during iteration.

In production, the compiled client bundle under `apps/client/dist` is served alongside `/api` and `/ws` from the same server process. Relative paths such as `/api/mine` and a `/ws` connection built from `location.host` mean no CORS headers are required.

| Aspect | Development | Production |
|---|---|---|
| Processes | Two: Vite plus Express | One HTTPS server serving static assets and APIs |
| Client URL | `http://localhost:5173` | Platform HTTPS origin |
| API path | Proxied by Vite to `PORT` 3000 | Relative `/api` served by Express |
| WebSocket | Proxied by Vite | Direct `/ws` on the same host |
| Static content | Dev HTML | Compiled `dist` from `apps/client/dist` |
| Database | `data/novus.sqlite` or `:memory:` | Configured through `DB_PATH` |

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [apps/client/vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Core Components
The dependency surface is small and deliberate.

| Package | Declared In | Version Range or Field | Role |
|---|---|---:|---|
| `phaser` | `@novus/client` | `^3.87.0` | Canvas renderer and scene framework |
| `vite` | `@novus/client` | `^8.0.0` | Development server and bundler |
| `vite-plugin-singlefile` | `@novus/client` | `^2.3.0` | Bundles assets into one deployable HTML file |
| `express` | `@novus/server` | `^4.21.2` | HTTP API server |
| `better-sqlite3` | `@novus/server` | `^11.7.0` | Synchronous SQLite driver operating in WAL mode |
| `ws` | `@novus/server` | `^8.18.0` | WebSocket transport for real-time events |
| `playwright` | Root | `^1.66.0` | End-to-end browser automation |
| `vitest` | Root | `^3.0.0` | Test runner invoked from the workspace root |
| `tsx` | Root | `^4.19.0` | Launcher and watcher for TypeScript server code |
| `typescript` | Root | `^5.9.0` | Type checker shared across workspaces |
| `@types/node` | Root | `^22.10.0` | Declarations for the Node.js 22 runtime |

All four workspaces declare `"type": "module"`, so the project uses ESM imports throughout. The root script table exposes `test`, `dev:server`, `dev:client`, `build`, and `e2e`. The build targets only the client because deployment needs one static `index.html`; the e2e script runs the Node-based smoke test.

The `allowScripts` map opts in `better-sqlite3` and esbuild installation scripts, which are needed because the native binding installer does not ship prebuilt binaries for every platform.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

## Architecture Overview
At runtime, Node 22 hosts Express and the WebSocket server. Both use the same synchronous better-sqlite3 instance behind `db.ts`, which opens the database file in WAL mode and creates or migrates tables on first open. The server owns sessions, player state, faction pots, command tracking, chip wars, seasons, and leaderboard data.

The client connects to `/api/auth`, receives a bearer token, then issues authorized requests against relative `/api` paths. Tap input is buffered locally and flushed periodically, while the store periodically reconciles the optimistic copy with the server. A background WebSocket connection to `/ws` delivers season announcements back to connected clients without polling.

```mermaid
graph TB
  subgraph Browser
    Page["Browser tab<br/>index.html"]
    Phaser["Phaser 3<br/>mining scene"]
    DOM["DOM HUD<br/>panels, tabs, screens"]
    Store["Client store<br/>optimistic state + buffer"]
    Live["WebSocket /ws<br/>live event listener"]
  end

  subgraph Server
    Entry["Entry index.ts"]
    App["HTTP app.ts"]
    Hub["ws hub"]
    Season["Season state machine"]
    Tick["season tick scheduler"]
    Persistence["better-sqlite3<br/>SQLite file"]
  end

  Page --> Phaser
  Page --> DOM
  Page --> Store
  Store --> App
  Live --> Hub
  Phaser --> Store
  App --> Persistence
  Tick --> Season
  Season --> Hub
  Hub --> Live
```

**Diagram sources**
- [apps/client/src/main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [apps/client/src/api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/app.ts:1-200](../../../apps/server/src/app.ts#L1-L200)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)

## Detailed Component Analysis

### Shared layer: rules, constants, palette, RNG, and simulation
The `@novus/shared` package has no runtime dependencies. Its barrel at `shared/src/index.ts` re-exports types, configuration, palette, RNG, asteroid helpers, and the simulation modules for state, mining, base behavior, enhancers, commands, megaveins, veins, timers, daily routines, and processors. Consumers therefore import only from `'@novus/shared'`.

Key responsibilities include:

- `shared/src/types.ts` — domain types such as `PlayerState`, `TapDrop`, `Command`, `Enhancer`, `MegaVein`, and faction identifiers.
- `shared/src/config.ts` — numeric balance constants such as ore quotas, level chance cascades, structure costs and capacities, command parameters, weapon definitions, faction lists, season thresholds, rate limits, mega-vein odds, and vein coordinates.
- `shared/src/palette.ts` — the single source of color tokens. It maps hex values to CSS variable names, provides RGB variants for canvas drawing, and defines faction colors. Client tests assert that every registered color remains synchronized between CSS and JavaScript.
- `shared/src/rng.ts` — the deterministic `Rng` interface and its `mulberry32` implementation. Identical seeds produce identical output sequences, which keeps simulation results reproducible.
- `shared/src/sim/*` — mining, base behavior, enhancers, daily routines, processors, megaveins, veins, timers, commands, and state helpers. Simulation functions return new immutable objects instead of mutating inputs.
- `shared/src/asteroid.ts` — per-player asteroid helpers consumed by the main mine route for node count calculations.

Because these files contain no I/O, they compile cleanly for both the browser and Node. The server obtains its own `Rng` seed per bootstrap, while the client can generate local deterministic results from a stable seed.

```mermaid
flowchart TD
  Barrel["@novus/shared/src/index.ts"]
  Types["Types"]
  Config["Balance config"]
  Palette["Palette tokens"]
  Rng["RNG interface + mulberry32"]
  Asteroid["Asteroid helpers"]
  Sim["Simulation modules"]

  Barrel --> Types
  Barrel --> Config
  Barrel --> Palette
  Barrel --> Rng
  Barrel --> Asteroid
  Barrel --> Sim
  Types --> Sim
  Config --> Sim
```

**Diagram sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/config.ts:1-239](../../../shared/src/config.ts#L1-L239)
- [shared/src/palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

**Section sources**
- [shared/src/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/config.ts:1-239](../../../shared/src/config.ts#L1-L239)
- [shared/src/palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)

### Client entry points: boot, auth, game start, and live broadcasts
The browser entry point performs three distinct phases: platform detection, authentication, and game initialization.

1. `detect()` selects the mini-app platform and calls `platform.ready()`.
2. `boot()` sends `{ platform, initData, vkParams, devUid }` to `/api/auth`.
3. On success, `enter()` stores the token, writes the initial player snapshot into the store, refreshes authoritative state, and finally constructs the Phaser game.
4. On failure, a generic error screen is shown unless the server returns `faction required`, in which case the faction chooser UI is displayed.
5. `startGame()` injects the HUD element, mounts screens, subscribes to store changes, picks a WebGL or Canvas renderer, disables window input capture, centers the scene, registers it in Phaser, and starts interval-based refresh loops.

Two periodic operations keep the view current without manual user action. When the miner is idle, the store refreshes every few seconds. When visibility transitions back to visible after a background tab, the store refreshes once. After authentication, the client polls `/api/season` to receive the next chip war timestamp and updates the HUD timer display accordingly.

Authentication requests always attach the `Authorization` header when a token is present. Responses containing a numeric `serverTime` field adjust the client's clock drift estimate, which stabilizes countdown timers across devices. The client's REST helper throws an `ApiError` containing both HTTP status and parsed body; the server uses this object to distinguish validation failures from server errors in the auth route.

Live broadcasts arrive over `/ws`. The WebSocket URL is derived from the current page protocol and host, so `wss` is selected automatically behind HTTPS platforms. Unknown messages are silently ignored, and the connection retries five seconds after each close.

```mermaid
sequenceDiagram
  participant Browser as "Browser"
  participant Main as "main.ts boot"
  participant Auth as "POST /api/auth"
  participant Store as "store"
  participant Game as "Phaser"
  participant Live as "WebSocket /ws"

  Browser->>Main: load index.html
  Main->>Main: detect platform
  Main->>Auth: POST { platform, initData, devId }
  Auth-->>Main: { token, player, isNew, serverTime }
  Main->>Store: setToken and setPlayer
  Main->>Store: refresh authoritative state
  Store-->>Main: updated PlayerState
  Main->>Game: create Phaser.Game with MineScene
  Main->>Live: connectLive(refreshSeason)
  Live-->>Main: chipwar message -> refreshSeason
```

**Diagram sources**
- [apps/client/src/main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [apps/client/src/api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

**Section sources**
- [apps/client/src/main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [apps/client/src/api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

### Backend entry points and module-per-concern layout
The server entry point performs setup before any request is served:

1. Resolve `DB_PATH`, defaulting to `data/novus.sqlite`.
2. Create the parent directory for the database file recursively.
3. Open the database through `openDb`.
4. Load server configuration through `configFromEnv`.
5. Seed the deterministic RNG with the current time.
6. Build an `AppContext` supplying DB, config, RNG, a clock accessor, an initially empty hub, and a `TokenBucket` using `TAP_RATE_LIMIT`.
7. Optionally log that developer login is enabled when `allowDevAuth` is true.
8. Call `createApp(ctx)` to register Express routes.
9. Serve the compiled client bundle from `../../client/dist` if it exists.
10. Create the `ws` hub bound to the same `http.Server`.
11. Start the season tracker, passing the hub broadcast function.
12. Schedule `runSeasonTick` every thirty seconds.
13. Listen on `PORT`, defaulting to `3000`.

A notable detail is the static-file resolution. Instead of relying on `process.cwd()`, the code resolves `../../client/dist` relative to `import.meta.url`. That makes the server runnable from any working directory. It also reinforces the deployment rule that the static client and the API share one origin.

The server uses a module-per-concern layout rather than MVC:

| Module | Responsibility |
|---|---|
| `auth.ts` | Validate platform payload, create session rows, look up or create players, return token and player snapshot |
| `limiter.ts` | Token-bucket rate limiter attached to the context |
| `repo.ts` | Load, persist, and generate IDs for player documents |
| `db.ts` | Open connection, enable WAL and foreign keys, create tables, apply migrations |
| `app.ts` | Express factory, JSON parsing limit, auth middleware, HTTP routes, settle-and-save flow |
| `factions.ts` | Faction pot and score accounting |
| `season.ts` | Pending, active, and ended lifecycle; rankings; finalization checks |
| `seasonTick.ts` | Thirty-second tick wrapper around `runChipWar` |
| `chipwar.ts` | Chip war timing helpers consumed by routes |
| `desant.ts` | Desant token bridge helpers |
| `ws.ts` | `Hub` implementation backed by `ws` |
| `config.ts` | Server-side environment-derived configuration |
| `index.ts` | Bootstrap, static hosting, hub wiring, tick scheduling, and listening |

There is no controller-model-view split because most business logic lives inside pure simulation functions from `@novus/shared`. The server acts as an integration layer that loads mutable player state, settles it against the current time, validates the request, applies simulation changes, persists the result, and emits side effects such as leaderboard broadcasts. Routes are thin compared to the shared simulation layer.

The main authenticated route demonstrates the pattern. It loads the player document, runs settlement, and immediately saves the result even when processing taps. Validation rejects non-integer tap counts, out-of-range values, and malformed `megaHits` or `veinTaps` payloads before calling the limiter. If fewer taps are allowed than requested, the response includes `429` and the remaining allowance. Inside the loop, full storage stops tap consumption; hits against an active mega-vein are resolved before ordinary vein taps are distributed across spots.

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/app.ts:1-200](../../../apps/server/src/app.ts#L1-L200)
- [apps/server/src/db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

### Database schema and migration policy
The database schema is declared in `db.ts` and created with `CREATE TABLE IF NOT EXISTS` statements when the connection opens. Foreign keys are enabled, and the journal mode is set to WAL.

Tables include:

| Table | Purpose |
|---|---|
| `players` | Identity, faction, drill state, energy balances, auto behaviors, contribution, radar settings, timestamps |
| `ore` | Per-player inventory by level and color |
| `structures` | Building levels including processor branches |
| `enhancers` | Equipped items and slots |
| `commands` | Accepted and expired orders |
| `weapons` | Purchased weapons |
| `mega_veins` | Active mega-vein events |
| `veins` | Respawned asteroid vein locations |
| `sessions` | Bearer tokens and expiry anchors |
| `factions` | Per-faction pot, seasonal score, drill count, and score reached time |
| `season` | Single-row lifecycle with creation, start, and end times |
| `chipwars` | Timestamps for executed chip wars |

Indexes exist for faction drill queries, session cleanup, and related ranking workloads. Migrations run after the initial schema creation. They add legacy columns such as `big` and `color` to `veins`, `radar` and `auto_scan` to `players`, readiness fields for structures, processor behavior columns, and daily counters. Legacy processor rows are normalized into the `processor_auto` column, and faction seed rows are inserted with `INSERT OR IGNORE`.

WAL mode matters because the single-process SQLite driver expects a consistent WAL file pair. The e2e smoke script deletes suffixes `-wal` and `-shm` along with the main file during reset, ensuring fixtures cannot leave inconsistent partial databases between runs.

**Section sources**
- [apps/server/src/db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [apps/server/test/e2e/smoke.mjs:1-120](../../../apps/server/test/e2e/smoke.mjs#L1-L120)

### Background season tick and broadcast hub
The server schedules `runSeasonTick` every thirty seconds. Each tick calls `runChipWar` with the current database and time. The season state machine can transition from pending to active on the first chip war, transfer faction pots into seasonal scores, refresh drill-five counts, record execution timestamps, and finalize the season when either every faction reaches the drill-five target or the maximum day limit expires.

If the chip war ran or the season ended, the ticker broadcasts `{ type: 'chipwar', ranking }`. The hub serializes the message and pushes it to every connected WebSocket whose ready state is open. The client handler responds by invoking its `onChipWar` callback, which reloads the season endpoint and refreshes chip-war countdowns.

This arrangement means the client never has to poll for leaderboard changes. Polling is still used for `/api/state` and `/api/season`, but those are lightweight reconciliation operations, while the heavy ranking computation happens once per tick.

```mermaid
flowchart TD
  Interval["Every 30 s"] --> Tick["runSeasonTick(db, now)"]
  Tick --> Run["runChipWar(db, now)"]
  Run --> Decide{"Chip war ran or season ended?"}
  Decide -->|No| Done["Return"]
  Decide -->|Yes| Rank["Compute ranking"]
  Rank --> Broadcast["hub.broadcast({ type: 'chipwar', ranking })"]
  Broadcast --> Hub["ws hub"]
  Hub --> Clients["Connected clients"]
```

**Diagram sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/season.ts:1-99](../../../apps/server/src/season.ts#L1-L99)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

### Client presentation layer: Phaser canvas and DOM HUD
The client separates what Phaser renders from what the DOM shows. Phaser owns the animated mining scene and asteroid visuals. The DOM overlay owns panels, tabs, screens, nav, layout, toasts, formatting utilities, and the base scene panel.

`baseScene.ts` is the closest thing to a view class. It converts `PlayerState` into isotropic building positions, computes tile geometry, derives building levels including processor branches, shades palette values for backgrounds, and draws plots. Colors come exclusively from `@novus/shared` palette tokens. No bare hex literals describing game surfaces appear directly in the scene. The file also includes a deterministic star generator seeded from the faction id so the background pattern is stable per faction.

Other UI modules follow feature-oriented naming rather than MVC roles:

| File | Concern |
|---|---|
| `ui/hud.ts` | HUD container, quota rows, ownership, and chip-war countdown |
| `ui/screens.ts` | Screen registration and switching |
| `ui/nav.ts` | Panel mounting and navigation handlers |
| `ui/tabs.ts` | Tab selection and active state |
| `ui/layout.ts` | Responsive panel placement and mine-center calculations |
| `ui/toast.ts` | Transient feedback notifications |
| `ui/format.ts` | Time, currency, and label formatting helpers |
| `ui/baseScene.ts` | Base building visualization and plot geometry |

The design choice reflects the absence of a template engine or component framework. Phaser cannot easily drive arbitrary HTML panels, and the DOM is difficult to reuse inside Phaser scenes. Splitting features into small, single-responsibility files keeps each concern testable; the existing test suite includes separate files for clock, design system, format, HUD, platform, screens, and store behavior.

**Section sources**
- [apps/client/src/main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [apps/client/src/ui/baseScene.ts:1-200](../../../apps/client/src/ui/baseScene.ts#L1-L200)

## Dependency Analysis
Dependencies are intentionally shallow and directional.

```mermaid
graph LR
  Client["@novus/client"]
  Server["@novus/server"]
  Shared["@novus/shared"]
  Phaser["phaser ^3.87.0"]
  Vite["vite ^8 + vite-plugin-singlefile ^2.3"]
  Express["express ^4.21.2"]
  WS["ws ^8.18.0"]
  BetterSqlite["better-sqlite3 ^11.7.0"]

  Client --> Shared
  Server --> Shared
  Client --> Phaser
  Client --> Vite
  Server --> Express
  Server --> WS
  Server --> BetterSqlite
```

**Diagram sources**
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

The direction is important:

- The client depends only on Phaser and the shared package.
- The server depends only on Express, ws, better-sqlite3, and the shared package.
- `@novus/shared` depends on nothing and contains no I/O.

The root package installs `playwright`, `tsx`, `vitest`, `typescript`, and `@types/node`. Those tools are not runtime dependencies of any workspace; they are developer tooling for testing, watching, and type-checking. The top-level `test` script invokes Vitest, which discovers tests in all workspaces.

Cross-cutting constraints emerge from these boundaries:

1. **Single-origin deployment** is required by design. The server serves `../../client/dist` statically relative to its own source location, and client requests use relative paths. Mini-apps injected by platforms therefore see one origin, removing CORS requirements.
2. **Deterministic simulation** is enforced by publishing the `Rng` interface and `mulberry32` from the shared package. Server and client consume the same balance constants and pure functions, so results stay consistent when replayed locally for debugging or verification.
3. **Set-and-solve mutation semantics** separate transient optimistic client updates from persistent authoritative state. Requests mutate a settled document and save it immediately, while the client may temporarily hold a speculative copy that is later replaced by the authoritative snapshot.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

## Performance Considerations
Several design decisions affect performance in predictable ways.

- **Synchronous SQLite** avoids callback complexity and allows batched SQL inside transactions. Because the server is single-process, there is no connection pool contention, and WAL mode reduces write/read interference.
- **WAL journal mode** improves concurrency for readers while a writer holds a lock. The e2e test deliberately removes `-wal` and `-shm` files during cleanup to prevent partial databases from causing failures.
- **Thirty-second season ticks** concentrate expensive ranking computation off the hot request path. Only the winning-chip-war branch broadcasts a heavyweight ranking object.
- **Batched taps** reduce network round-trips. The server accepts a limited batch size and enforces a token bucket per player ID, returning `429` with the remaining allowance on overload.
- **Optimistic client updates** keep input latency low. Buffers are bounded, retry schedules avoid tight loops, and authoritative refresh replaces speculation on reconnect and visibility change.
- **Single HTML build** eliminates asset fragmentation in production. The Vite plugin inlines or bundles assets so one `index.html` can be served as a static entry.

Testing strategy is layered. Unit tests exercise pure shared logic and server helpers. Integration tests use supertest-style helpers. E2E smoke tests launch the real server, headless Chromium, navigate through faction selection, trigger mining, reload, and assert that quota numbers changed authoritatively and that mine veils remain unobstructed by HUD panels.

**Section sources**
- [apps/server/src/db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/test/e2e/smoke.mjs:1-120](../../../apps/server/test/e2e/smoke.mjs#L1-L120)

## Troubleshooting Guide

| Symptom | Likely cause | Where to inspect |
|---|---|---|
| Client fetches API but receives `401 unauthorized` | Missing or invalid `Authorization` header, or expired session row | `apps/server/src/app.ts` auth middleware and `apps/server/src/auth.ts` |
| Faction chooser appears after login | Server returned the `faction required` error string | `apps/client/src/main.ts` and `apps/server/src/app.ts` |
| Rate limit fires repeatedly | Burst larger than `MAX_TAP_BATCH` or exceeding `TAP_RATE_LIMIT` | `apps/server/src/app.ts` and `apps/server/src/limiter.ts` |
| Server logs developer auth warning | `ALLOW_DEV_AUTH` is set or Node environment is non-production | `apps/server/src/index.ts` |
| `better-sqlite3` fails at install time | Post-install script blocked or Node ABI mismatch | Root `package.json` `allowScripts` section |
| E2E test reports old or stuck database | Leftover WAL or shared-memory files | `apps/server/test/e2e/smoke.mjs` cleanup function |
| WebSocket disconnects permanently | Host name mismatch or missing proxy during development | `apps/client/src/live.ts` |
| Chat or leaderboard never updates | Server-side tick did not call the broadcast callback | `apps/server/src/seasonTick.ts` and `apps/server/src/ws.ts` |

Debugging tip: the server prints startup information including the listening port. Because the client resolves API paths relatively, changing the dev proxy path breaks development even though production would still work. Always verify whether you are troubleshooting the Vite proxy or the deployed origin.

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/app.ts:1-200](../../../apps/server/src/app.ts#L1-L200)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/test/e2e/smoke.mjs:1-120](../../../apps/server/test/e2e/smoke.mjs#L1-L120)

## Conclusion
Novus-9's technology stack follows a clear separation between deterministic shared rules and runtime services. The `@novus/shared` package is the single source of truth for balance constants, types, palette tokens, and simulation functions. The client consumes only Phaser and shared exports, keeping its runtime dependency graph minimal. The server implements HTTP, WebSocket, persistence, and sequencing without importing client code.

The architectural layering is intentional. There is no MVC because most game mechanics are pure functions. The server organizes by concern, exposing a small integration surface around `@novus/shared`. Deployment keeps one origin by serving compiled assets from the same process that owns `/api` and `/ws`, which is exactly what VK Mini Apps and Telegram WebApp expect. Determinism, set-and-solve semantics, and a single WAL-backed SQLite instance complete the contract that lets many clients agree on one authoritative world state.