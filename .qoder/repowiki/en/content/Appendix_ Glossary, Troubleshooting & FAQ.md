# Appendix: Glossary, Troubleshooting &amp; FAQ

<cite>
**Referenced Files in This Document**
- [shared/src/types.ts](../../shared/src/types.ts)
- [shared/src/config.ts](../../shared/src/config.ts)
- [shared/src/index.ts](../../shared/src/index.ts)
- [shared/package.json](../../shared/package.json)
- [apps/server/src/config.ts](../../apps/server/src/config.ts)
- [apps/server/src/db.ts](../../apps/server/src/db.ts)
- [apps/server/src/desant.ts](../../apps/server/src/desant.ts)
- [apps/server/src/limiter.ts](../../apps/server/src/limiter.ts)
- [apps/server/src/ws.ts](../../apps/server/src/ws.ts)
- [apps/client/vite.config.ts](../../apps/client/vite.config.ts)
- [apps/client/src/main.ts](../../apps/client/src/main.ts)
- [apps/client/src/api.ts](../../apps/client/src/api.ts)
- [apps/client/src/store.ts](../../apps/client/src/store.ts)
- [apps/client/src/settings.ts](../../apps/client/src/settings.ts)
- [docs/wiki/developer-onboarding-troubleshooting.md](../../docs/wiki/developer-onboarding-troubleshooting.md)
- [docs/wiki/persistence-state-management.md](../../docs/wiki/persistence-state-management.md)
- [docs/wiki/README.md](../../docs/wiki/README.md)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Glossary of Novus-9 Terminology](#glossary-of-novus-9-terminology)
3. [Troubleshooting Reference](#troubleshooting-reference)
4. [FAQ: Set-and-Solve Pattern](#faq-set-and-solve-pattern)
5. [FAQ: Why the Shared Library Must Not Be Duplicated Client-Side](#faq-why-the-shared-library-must-not-be-duplicated-client-side)
6. [FAQ: Why the Client Is Compiled to a Single HTML File](#faq-why-the-client-is-compiled-to-a-single-html-file)
7. [Escalation Paths and Wiki Index](#escalation-paths-and-wiki-index)
8. [Conclusion](#conclusion)

## Introduction

This appendix consolidates three recurring knowledge needs for contributors working on Novus-9: a terminology glossary, an expanded troubleshooting reference, and frequently asked architectural questions. The glossary defines domain vocabulary in direct correspondence with the exported type system used by both the client and the server. The troubleshooting section extends the existing developer onboarding guide with recurrent issues that appear when building native dependencies on Windows, running WebSocket services locally, or mutating balance configuration. The FAQ section explains three design decisions that repeatedly confuse newcomers: the set-and-solve pattern, the single shared library, and the single-file client build.

All definitions are grounded in `shared/src/types.ts`, `shared/src/config.ts`, and the server and client modules listed below. Where a term has no exact match in those files, this document notes the closest real counterpart rather than inventing one.

## Glossary of Novus-9 Terminology

### Core Loop Terms

| Term | Definition (matching `shared/src/types.ts`) | Related Symbol or Field |
|---|---|---|
| **Tap** | A manual mining action against a vein node. A tap may produce ore, rarely produce extra rare ore, occasionally hit the next ore tier, and be subject to energy cost, quota, and rate limiting. | `veins` entries consumed by `consumeVein`; `TAP_RATE_LIMIT`, `OFFLINE_TAP_BACKLOG` in `config.ts`; `tap()` in `store.ts`. |
| **Vein** | A discovered mineral deposit at a spot on the asteroid. Each vein stores `spot`, remaining `tapsLeft`, maximum `maxTaps`, and optional colour or mega-flags. A coloured vein yields only ore of that colour at the drill's current level; a big vein is a large radar-find with excess taps. | Interface `Vein` (`spot`, `tapsLeft`, `maxTaps`, `big`, `color`). |
| **Mega-vein** | A temporary, always-fortune vein that spawns randomly during tapping. It guarantees production while active, has a bounded tap budget and HP reserve that depletes on misses, and dissolves after its TTL. | Interface `MegaVein` (`id`, `spot`, `spawnAt`, `expiresAt`, `tapsLeft`, `maxTaps`, `hp`, `maxHp`). |
| **Miner / Drill** | The player's active mining instrument whose integer `drill` level controls ore-level access, bonus chances, structure upgrades, and enhancer slot unlocks. The pending upgrade sits behind a timed installation window. | `PlayerState.drill`, `pendingDrill`, `drillReadyAt`; `SLOT_UNLOCK_DRILL`, `DRILL_BUILD_MS` in `config.ts`. |
| **Enhancer** | An instanced modifier with a stable `id`, a `type` chosen per ore colour, a `level` up to 5, and an optional drilled `slot`. Types are might, precision, flow, and resonance. | Interface `Enhancer`; constant `ENHANCER_BY_COLOR` and `MAX_ENHANCER_LEVEL`. |
| **Command** | A faction order issued through the comm station. It has a `kind`, optional target `color` and `oreLevel`, a numeric `target`, cumulative `progress`, two reward fields, an expiry timestamp, and an accepted flag. | Interface `Command`; `CommandKind`, `COMMAND_TARGET_RANGE`, `COMMAND_REWARD_CONTRIBUTION_RATE`, `COMMAND_REWARD_ENERGY`, `COMMAND_TTL_MS`. |
| **Chip-war** | The faction-competition event scheduled around `CHIPWAR_HOUR_UTC` and `CHIPWAR_MINUTE_UTC`. Commands contribute contribution points that feed the faction pot and season ranking, gated by the deposit window. | Constants `CHIPWAR_HOUR_UTC`, `CHIPWAR_MINUTE_UTC`, `DEPOSIT_WINDOW_MS`; referenced via `/api/season` and next-chip-war timing from `chipwar.ts`. |
| **Megavein** | The gameplay concept named for the `MegaVein` type. In common usage it refers both to the active temporary instance stored as `megaVein` on `PlayerState` and to the feature chapter described under special events. | Type `MegaVein`; field `megaVein` on `PlayerState`; `MEGA_VEIN_*` constants. |
| **Faction** | One of three immutable affiliations — crystal, vortex, or shadow — chosen once during registration. Faction determines which weapons the player can purchase and which competitive pot their commands contribute to. | `FactionId`, `FACTIONS`, `FACTION_NAMES`. |
| **Base** | The player settlement represented by `structures`, each keyed by `StructureId` (`storage`, `reactor`, `comm`, `teleport`). Structures raise storage capacity, generate energy, spawn commands, and provide teleport delivery slots. | `STRUCTURES`, `STORAGE_CAPACITY`, `REACTOR_GEN_PER_HOUR`, `REACTOR_CAPACITY`, `COMM_SLOTS`, `COMM_INTERVAL_MIN`, `TELEPORT_MAX_SEND`, `TELEPORT_ENERGY_PER_UNIT`. |
| **Season** | A fixed-length game interval governed by `SEASON_MAX_DAYS`, capped by `SEASON_DRILL5_TARGET` and the highest achievable drill level `MAX_DRILL_LEVEL`. Season thresholds gate permanent progress visibility and progression gates. | Constants `SEASON_MAX_DAYS`, `SEASON_DRILL5_TARGET`, `MAX_DRILL_LEVEL`. |
| **Desant token** | A signed bridge token produced by the server for a second game using `DESANT_SECRET`. When `DESANT_SECRET` is absent the endpoint returns 503 instead of issuing the token. | Server config `desantSecret`; factory `makeDesantToken`; `DESANT_SECRET` env variable documented in the environment appendix. |

### Supporting Domain Vocabulary

| Term | Definition | Source Anchor |
|---|---|---|
| **Quota** | Lifetime tally of ore units per colour recorded in `mined`; quotas advance through `QUOTA_BY_LEVEL` and cap further credit until replenished. | `QUOTA_BY_LEVEL`, `quotaFor`. |
| **Stock** | Ore currently held in storage, counted by `stock` per colour and gated by `STORAGE_CAPACITY`. Excess taps become "blocked" instead of credited. | `PlayerState.stock`, `STORAGE_CAPACITY`. |
| **Auto-tap backlog** | Queued offline taps retained when the connection is lost, limited by `OFFLINE_TAP_BACKLOG`. | Constant `OFFLINE_TAP_BACKLOG`; queue in `Store.pending`. |
| **Auto-process choice** | Whether processing targets auto mode or a specific ore level+colour pair. | Type `AutoProcessChoice`. |
| **Processor branch** | Either `auto` or `smelt`; treated as a compound build target alongside structures. | Type `ProcessorBranch`, constant `PROCESS_BATCH`. |
| **Radar scan** | Energy-gated search that discovers a new vein at an asteriod node; level-2 radar halves scan cost and enables automatic scanning. | `RADAR_ENERGY_COST`, `RADAR_SCAN_COST`, `radarBlock`, `scanVein`, `player.radar`, `autoScan`. |
| **Settlement** | The server pipeline that advances energy, auto-tap timers, expiring commands, and command issuance before persisting state. | Documentation chapter on persistence and state management. |
| **Contribution** | Points contributed toward faction competition; tracked as `contribution` on `PlayerState` and derived from command rewards. | Constant `CONTRIBUTION_RATE`, `MIN_CONTRIBUTION_PER_SEND`. |

**Section sources**
- [shared/src/types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [shared/src/config.ts:1-244](../../shared/src/config.ts#L1-L244)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [docs/wiki/persistence-state-management.md:20-50](../../docs/wiki/persistence-state-management.md#L20-L50)
- [apps/server/src/desant.ts:1-76](../../apps/server/src/desant.ts#L1-L76)
- [apps/server/src/config.ts:1-24](../../apps/server/src/config.ts#L1-L24)

## Troubleshooting Reference

The following table expands the developer onboarding guide with recurrent issues, root causes, diagnostics, and resolutions. Every entry links to the relevant source anchor so the cause can be verified directly in code.

| Symptom | Root Cause | Evidence to Inspect | Resolution |
|---|---|---|---|
| SQLite WAL file locking after crash | WAL journal mode keeps `-wal` and `-shm` files owned by a terminated process; another process cannot obtain an exclusive write lock. | Process list holding `novus.sqlite`; stale `-wal`/`-shm` timestamps; restart error from `db.ts`. | Stop all server processes, back up the whole `data` directory, delete the corrupted `.sqlite`, remove stale WAL/SHM if they block reopen, then restart the server so schema recreates. |
| Native dependency build failure under Windows (`better-sqlite3`, `esbuild`) | Prebuilt binaries exist only for supported runtimes; Node version mismatch or missing build toolchain triggers compilation failures. | `ERR_SOCKET_TIMEOUT`, `node_modules\node_modules\better-sqlite3\...` compilation output, `Cannot find module './binding'` errors. | Use Node.js 22, reinstall dependencies from the repository root with `npm install`, and avoid running workspace installs inside subdirectories. |
| VK / Telegram CORS requirement when running locally | The browser refuses `POST /api/auth` from a different origin unless Vite proxies requests to the Express server serving the same page origin. | Network tab showing CORS preflight rejection against `localhost:5173` → `http://localhost:3000`. | Confirm `vite.config.ts` proxies `/api` and `/ws` to `http://localhost:3000`, keep both processes running, and prefer built deployment where client and API share Origin. |
| Phaser canvas blur when `pixelArt` is disabled | Disabling `pixelArt` switches rendering to bilinear filtering; a 256×256 asteroid scaled to fractional screen size becomes blurry even though DOM icons stay sharp. | Canvas image looks soft while HUD text remains crisp. | Keep `pixelArt: true` so Phaser uses nearest-neighbour sampling (`antialias: false`, `roundPixels: true`). |
| Store subscription loops | `setPlayer` iterates every registered listener synchronously; a listener that calls `setPlayer` again, dispatches UI work, or mutates global state can trigger re-renders that call back into the store. | Event loop grows with nested refresh calls; `subscribe` callback invoked repeatedly without network activity. | Ensure listeners only read `store.player` and render the DOM. Do not call `setPlayer`, `refresh`, or any async action inside a subscribe handler. Debounce rapid refreshes and rely on `store.idle` as the guard before polling. |
| WebSocket disconnect / reconnect confusion | `createHub` tracks clients in an in-memory `Set` and removes them on `close`; there is no retry or heartbeat, and broadcasts skip closed sockets using `readyState`. | Connection drops leave stale entries or silent broadcast failures; refreshing restores everything because state comes over HTTP. | Treat WS as best-effort overlay. All authoritative state arrives over REST `/api/state`, `/api/mine`, and boot payloads. Never depend on messages surviving a navigation or page reload; always call `store.refresh` after reconnect. |
| Balance regression caused by mutating `shared/src/config.ts` directly | Both client and server import constants from the same package. Editing it locally in a build artifact without rebuilding propagates inconsistent rules between sides. | Tapping behaves differently from simulation expectations; balance values differ between dev client and server logs. | Rebuild the client and restart the server after every change to `shared/`, since that package controls shared simulation values consumed by both sides. Never hardcode a local copy of a shared constant. |

### Expanded Diagnostic Sections

#### SQLite WAL Lock Recovery Procedure

The recovery path is deterministic: stop every process first, then replace the known-stale database and its sibling files. WAL semantics make copying only the `.sqlite` file unsafe, so the complete `data` directory is the backup unit.

```mermaid
flowchart TD
    Start["Server starts"] --> ResolvePath["Resolve DB_PATH or default data/novus.sqlite"]
    ResolvePath --> MakeDir["Create parent directory recursively"]
    MakeDir --> OpenDb["Open better-sqlite3 connection"]
    OpenDb --> EnableWal["Enable WAL journal_mode"]
    EnableWal --> EnsureFk["Enable foreign_keys"]
    EnsureFk --> CreateSchema["CREATE TABLE IF NOT EXISTS"]
    CreateSchema --> Ready["Database ready"]
    Ready --> Running{"Corruption detected?"}
    Running -->|No| Continue["Continue normal operation"]
    Running -->|Yes| StopProc["Stop all server processes"]
    StopProc --> Backup["Copy the whole data directory"]
    Backup --> DeleteStale["Delete corrupted .sqlite"]
    DeleteStale --> RemoveWals["Optionally remove stale -wal and -shm"]
    RemoveWals --> Restart["Restart server to recreate schema"]
```

**Diagram sources**
- [apps/server/src/db.ts:1-106](../../apps/server/src/db.ts#L1-L106)

**Section sources**
- [docs/wiki/developer-onboarding-troubleshooting.md:290-340](../../docs/wiki/developer-onboarding-troubleshooting.md#L290-L340)
- [docs/wiki/persistence-state-management.md:20-35](../../docs/wiki/persistence-state-management.md#L20-L35)
- [apps/server/src/db.ts:1-106](../../apps/server/src/db.ts#L1-L106)

#### Native Build Failures Under Windows

Native addons require a runtime with matching prebuilt binaries. When the installed Node.js does not match the published ABI range, the installer falls back to compiling C/C++ sources, which requires a platform compiler toolchain that most developer laptops do not ship configured. Two symptoms dominate:

- `ERR_SOCKET_TIMEOUT` during npm download stages, usually caused by the cache being populated from an incompatible binary channel.
- Compilation output mentioning `windows.h`, `MSBUILD`, or `gyp`, indicating the native build was triggered.

The correct remedy is to align the runtime first, then invalidate the broken install rather than patching individual packages. Install Node.js 22 from the official distribution, open the repository root in a fresh terminal, and run `npm install`. If an older project-lock snapshot references a different Node ABI, deleting `package-lock.json` forces resolution against the current registry metadata.

Keep these additional checks: never run `npm install` inside `apps/server`, `apps/client`, or `shared`, because the workspace layout expects dependency roots resolved relative to the repository root. Always use workspace scripts such as `npm run dev:server`, `npm run dev:client`, `npm test`, `npm run build`, and `npm run e2e`.

**Section sources**
- [docs/wiki/developer-onboarding-troubleshooting.md:120-165](../../docs/wiki/developer-onboarding-troubleshooting.md#L120-L165)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)

#### CORS Requirements for Local Development

During development the Phaser + DOM application is served by Vite on its own origin, while authentication and state come from the Express server. Browsers enforce cross-origin request policies, so raw `fetch('/api/auth')` sent from `localhost:5173` is blocked unless the browser receives explicit CORS headers or the request passes through Vite's proxy.

Vite resolves this in development by mapping `/api` and `/ws` to `http://localhost:3000`:

- `/api` forwards the request body and preserves the JSON content-type header.
- `/ws` activates WebSocket forwarding so live subscriptions reuse the authenticated session.

Because production builds serve the static application alongside the server on one Origin, the CORS workaround is unnecessary outside development. Prefer `npm run build && npm run start -w @novus/server` when validating behaviour like production.

**Section sources**
- [apps/client/vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)

#### Phaser Pixel-Art Rendering

Phaser's `pixelArt` option bundles `antialias: false` and `roundPixels: true`, forcing integer pixel rounding rather than bilinear interpolation. Disabling it is the single most common cause of a soft-looking asteroid sprite, because Phaser otherwise interpolates texture pixels when the canvas is scaled non-integer amounts by `scale.RESIZE`.

Configuration details worth checking:

| Setting | Value in source | Effect |
|---|---|---|
| `pixelArt` | `true` | Nearest-neighbour sampling for raster assets. |
| `canvas` | injected `stage` element | Phaser renders into the dedicated container rather than creating one. |
| `input.windowEvents` | `false` | Prevents DOM button clicks underneath panels from also tapping veins. |
| `scale.mode` | `RESIZE` | Canvas inherits the portrait column width, requiring accurate parent sizing. |

**Section sources**
- [apps/client/src/main.ts:40-85](../../apps/client/src/main.ts#L40-L85)

#### Store Subscription Loops

The client store holds listeners in a `Set<Listener>` and invokes each synchronously from `setPlayer`. This is efficient but unforgiving: if any listener performs heavy work, calls an API, or indirectly changes state, the render loop amplifies the effect.

Recommended discipline:

1. Treat `store.player` as read-only inside listeners.
2. Perform DOM updates imperatively instead of re-subscribing.
3. Guard long-running work behind `store.idle`, which returns true only when there are no pending taps, no active flush task, and no timer.
4. Avoid calling `setPlayer` from user handlers; route all mutations through `tap`, `refresh`, `fetchState`, or higher-level action methods.
5. Use `store.subscribe(...)` exactly once per component or panel; unsubscribers returned by the subscription must be called on unmount.

The store already serializes asynchronous operations through `enqueue` and a FIFO `chain` promise queue, and sequences responses with `seq`/`appliedSeq` so late answers cannot overwrite newer ones. Do not bypass `chain` directly when implementing custom actions.

**Section sources**
- [apps/client/src/store.ts:1-200](../../apps/client/src/store.ts#L1-L200)

#### WebSocket Disconnect and Reconnect Behaviour

`createHub` constructs a `WebSocketServer` attached to the Express server at path `/ws`, tracks connected sockets in a plain `Set`, and deletes them on `close`. Broadcast iterates the set and sends only sockets whose `readyState === 1` (OPEN). There is no ping/pong heart-beat, no reconnection handling, and no message acknowledgment layer.

Practical implications:

- A lost TCP connection leaves the client unaware until the next send fails, so browsers will eventually surface an `onerror` event rather than a clean disconnect.
- Because every authoritative value arrives over HTTP, a disconnected client recovers fully by calling `store.refresh()` on visibility change or next user action.
- The client should never interpret a missing WebSocket update as evidence that the server failed. Authentication tokens, seasons, chip-war countdowns, and player state all arrive via REST responses or explicit polling.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/client/src/live.ts](../../apps/client/src/live.ts)

#### Balance Mutation Regressions

`shared/src/config.ts` is compiled into the distributed client and imported by the server at runtime. Any edit made inside a build artifact, or any local override imported from elsewhere in the client bundle, produces two divergent rule sets:

- Player-facing numbers such as quotas, drop chances, build costs, and command ranges render from one value.
- The server applies taps, credits, and limits from another.

The safest practice is to treat `shared/src/config.ts` as the single source of truth and rebuild consistently after changing it. Rebuilding the client ensures the browser bundle carries the updated constants, and restarting the server reloads the shared module so simulation and persistence agree. Tests under `shared/test/` are especially useful here because they execute against the same shared package the server imports.

**Section sources**
- [shared/src/config.ts:1-244](../../shared/src/config.ts#L1-L244)
- [shared/package.json:1-7](../../shared/package.json#L1-L7)
- [docs/wiki/developer-onboarding-troubleshooting.md:430-462](../../docs/wiki/developer-onboarding-troubleshooting.md#L430-L462)

## FAQ: Set-and-Solve Pattern

### What Is the Set-and-Solve Pattern?

The set-and-solve pattern describes how Novus-9 presents a target and lets players progress towards it naturally rather than forcing them into a single scripted sequence. On the display side the interface states the problem — mine X ore, process Y units, deposit Z, collect a daily contract — and on the operational side the player achieves it through ordinary mining, processing, and depositing flows. Command completion, daily contracts, contribution totals, and seasonal thresholds are all solved through the same underlying actions.

### Where Does It Appear in Code?

| Area | Pattern Expression |
|---|---|
| Commands | `commands` array on `PlayerState` contains accepted orders with `target`, `progress`, `rewardContribution`, and `rewardEnergy`. The comm station generates candidates and the tracking functions advance `trackProgress`. |
| Daily contracts | `DailyContract` stores `kind`, `target`, `claimed`, and reward fields; `dailyYield` computes yield so progress stays consistent with balance constants. |
| Quotas | `QUOTA_BY_LEVEL` encodes lifetime goals per ore colour and level; the display shows how close the player is. |
| Drills and structures | `drillReadyAt`, `buildReadyAt`, and `STRUCTURE_UPGRADE_COSTS` encode time- and resource-bound steps that unlock the next phase of the loop. |
| Season threshold | `SEASON_DRILL5_TARGET` caps permanent progress visibility at the end of the season. |
| Deposit window | `DEPOSIT_WINDOW_MS` gates the time during which faction contributions count toward competition. |

### Why It Matters for Troubleshooting

When a quest appears impossible, inspect the solver side rather than only the presenter:

1. Verify the command's `progress` is increasing. If it is not, confirm the related action — mine, process, deposit — executed successfully and did not return 429 or fail validation.
2. Check whether the player's effective target came from `COMMAND_TARGET_RANGE`, since each kind randomizes within a permitted interval.
3. Check `lastCommandAt` aging if old commands disappear earlier than expected.
4. Confirm `COMMAND_REWARD_CONTRIBUTION_RATE` and `MIN_COMMAND_REWARD_CONTRIBUTION` were not overridden by local edits to `shared/src/config.ts`.
5. Remember that contribution counts only accrue while the deposit window is open; outside it the deposits still occur but do not affect faction competition.

```mermaid
flowchart TD
    Goal["Interface states goal<br/>mine / process / deposit"] --> Action["Player performs ordinary action"]
    Action --> Validate["Server validates input,<br/>checks quota, energy, batch, bucket"]
    Validate --> Track["trackProgress updates target and progress"]
    Track --> Credit["Apply rewardContribution,<br/>rewardEnergy, contribution"]
    Credit --> Complete{"progress >= target?"}
    Complete -->|No| Display["Update HUD and remaining delta"]
    Complete -->|Yes| Claim["Make claimable;<br/>collect reward on claim"]
    Claim --> Display
```

**Diagram sources**
- [shared/src/types.ts:40-90](../../shared/src/types.ts#L40-L90)
- [shared/src/config.ts:90-170](../../shared/src/config.ts#L90-L170)

**Section sources**
- [shared/src/types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [shared/src/config.ts:1-244](../../shared/src/config.ts#L1-L244)

## FAQ: Why the Shared Library Must Not Be Duplicated Client-Side

### Why One Copy Exists

The `@novus/shared` package is declared private with a single export map pointing at `./src/index.ts`, and that index re-exports types, configuration, palette, RNG utilities, and every simulation subsystem: `state`, `mining`, `base`, `enhancers`, `commands`, `megavein`, `veins`, `timers`, `daily`, and `processor`.

Both the server and the client resolve the package from the same workspace dependency, so there is one physical module graph and one set of constants. The consequences are intentional:

- Balance formulas cannot drift apart between rendering logic and authority.
- The `FactionId`, `OreColor`, `OreLevel`, `CommandKind`, and `BuildTarget` domains share exact string unions, so TypeScript rejects accidental typos.
- Simulation helpers such as `applyTapCredited`, `syncPendingDrill`, `addDrops`, `rollTap`, `megaVeinDrops`, and `storageCapacity` behave identically on both sides.
- Random seeds and probability distributions derive from the shared RNG, preventing determinism mismatches during local playback.

### What Happens If It Is Duplicated

If a developer copies `shared/src/types.ts` or `shared/src/config.ts` into the client bundle, three failure modes appear most often:

1. **Numeric drift.** Changes to `shared/src/config.ts` no longer reach the client build. Quota numbers, enhancement bonuses, or command targets shown to the user diverge from the values applied by the server, producing apparent regressions with no server error.
2. **Type narrowing loss.** Duplicate literal unions break cross-file checks against the original `FactionId` or `CommandKind`. Code begins to compile only because the local copy widened the union.
3. **Determinism inconsistency.** Client-local simulation code seeded differently from the server's RNG produces outcomes that never match the authoritative result, confusing balance verification and automated tests.

### How to Confirm You Are Using the Real Package

Verify the import path begins with `@novus/shared` rather than a relative `../shared/...` reference. Confirm `shared/package.json` remains in the workspace declaration so the workspace resolver picks the source file instead of a transitive dependency. After editing any file under `shared/src/`, rebuild the client and restart the server.

**Section sources**
- [shared/package.json:1-7](../../shared/package.json#L1-L7)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [docs/wiki/developer-onboarding-troubleshooting.md:440-462](../../docs/wiki/developer-onboarding-troubleshooting.md#L440-L462)

## FAQ: Why the Client Is Compiled to a Single HTML File

### The Current Configuration

The client build uses Vite with the `vite-plugin-singlefile` plugin and a `base` of `./`. The resulting bundle embeds CSS and JavaScript into one HTML document so the browser can load the entire application from a single response. Assets such as fonts, sprites, and audio are referenced separately during development but participate in the same build surface area.

| Option | Value | Consequence |
|---|---|---|
| `base` | `./` | Resolves assets relative to the served HTML location, which suits static hosting and avoids absolute-origin assumptions. |
| `plugins[viteSingleFile()]` | enabled | Emits one HTML artifact with inline resources instead of multiple chunks. |
| `build.target` | `es2020` | Targets modern browsers without injecting legacy polyfills, keeping the output predictable. |
| `chunkSizeWarningLimit` | 4000 | Suppresses the warning about oversized chunks so the intentional single-file output is not flagged during review. |

### Why This Design Fits Novus-9

- **Zero routing complexity for a single-page experience.** The client is a Phaser canvas plus a DOM overlay; there is no deep navigation tree to preserve across history entries.
- **Consistent asset resolution.** With `base` set to `./`, the deployed HTML and its embedded content load together regardless of the hosting prefix.
- **Predictable caching semantics.** A single built HTML file changes only when the application code changes, making CDN invalidation simpler than managing many small fragments.
- **Deployment simplicity.** Serving the static build from the Express server or any static host works without a separate asset router.

### Known Limitations Worth Stating Explicitly

- Large media assets remain external references when they cannot be inlined, so deployments still need the asset directory present or uploaded alongside the HTML.
- Debugging a monolithic bundle means source maps must accompany the build when diagnosing client-side problems.
- Hot module replacement in development behaves differently than a chunked build; some shared module changes require a full page refresh.

If the application grows into distinct pages, reconsider splitting the bundle later and introduce a minimal client router before moving assets to a separate delivery layer. For now, keep `vite-plugin-singlefile` and ensure the base path matches the actual deployment URL.

**Section sources**
- [apps/client/vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)

## Escalation Paths and Wiki Index

Use the table below to choose where a question belongs. Each entry points to the wiki page designed to answer it.

| Question Category | Primary Page | Secondary Pages |
|---|---|---|
| First-time setup, Node version, workspaces | [Developer Onboarding & Troubleshooting](../../docs/wiki/developer-onboarding-troubleshooting.md) | [Getting Started](../../docs/wiki/getting-started.md), [Technology Stack](../../docs/wiki/technology-stack.md) |
| Database corruption or WAL lock | [Developer Onboarding & Troubleshooting](../../docs/wiki/developer-onboarding-troubleshooting.md) | [Persistence & State Management](../../docs/wiki/persistence-state-management.md), [Database Schema Design](../../docs/wiki/database-schema-design.md) |
| Authentication and platform signatures | [Authentication & Identity](../../docs/wiki/authentication-identity.md) | [HTTP API Reference — Authentication](../../docs/wiki/http-api-reference/http-api-auth.md) |
| Token endpoints and desant bridge | [HTTP API Reference — Desant](../../docs/wiki/http-api-reference/http-api-desant.md) | [Desant Token Bridge](../../docs/wiki/faction-competitive-play/desant-token-bridge.md) |
| Rate limits, 429 behavior, security | [Rate Limiting & Security](../../docs/wiki/rate-limiting-security.md) | [Developer Onboarding & Troubleshooting](../../docs/wiki/developer-onboarding-troubleshooting.md) |
| Client bootstrap and store lifecycle | [Client Application Architecture — Boot, Store & API](../../docs/wiki/client-application-architecture/client-boot-store-and-api.md) | [Persistence & State Management](../../docs/wiki/persistence-state-management.md) |
| Phaser rendering, visual layer, DOM HUD | [Client Application Architecture — Visual Layer & UI System](../../docs/wiki/client-application-architecture/client-visual-layer-and-ui-system.md) | [UI Presentation Layer — Phaser Visual Layer](../../docs/wiki/ui-presentation-layer/phaser-visual-layer.md), [DOM Overlay](../../docs/wiki/ui-presentation-layer/dom-overlay-hud/index.md) |
| Tapping, quotas, drills, enhancers | [Gameplay Systems Deep Dive](../../docs/wiki/gameplay-systems/index.md) | [Tapping & Quota System](../../docs/wiki/gameplay-systems/tapping-and-quota-system.md), [Base Upgrades, Drilling & Enhancers](../../docs/wiki/gameplay-systems/base-upgrades-drill-enhancers.md) |
| Faction orders and contribution | [Commands & Orders](../../docs/wiki/gameplay-systems/commands-and-orders.md) | [Teleport, Weapons & Faction Economy](../../docs/wiki/gameplay-systems/teleport-weapons-faction-economy.md) |
| Megavein mechanics | [Special Events — Megavein](../../docs/wiki/megavein-special-events.md) | [Shared Simulation Commands & Megavein](../../docs/wiki/shared-library-api/shared-sim-commands-megavein.md) |
| Chip wars and seasons | [Chip Wars & Season Lifecycle](../../docs/wiki/faction-competitive-play/chipwars-season-lifecycle.md) | [Faction Pot & Accounting](../../docs/wiki/faction-competitive-play/faction-pot-accounting.md) |
| Shared library contract and RNG | [Shared Library API Overview](../../docs/wiki/shared-library-api/index.md) | [Types & RNG](../../docs/wiki/shared-library-api/shared-types-and-rng.md), [State, Base & Mining](../../docs/wiki/shared-library-api/shared-sim-state-base-mining.md), [Enhancers](../../docs/wiki/shared-library-api/shared-sim-enhancers.md) |
| WebSocket protocol details | [WebSocket Interface](../../docs/wiki/websocket-interface.md) | [Client Application Architecture](../../docs/wiki/client-application-architecture/index.md) |
| Environment variables and defaults | [Appendices — Environment Variable Reference](../../docs/wiki/appendices.md) | [Configuration Reference](../../docs/wiki/configuration-reference.md) |
| Build and deployment | [Build & Deployment Guide](../../docs/wiki/build-deployment.md) | [Testing Strategy](../../docs/wiki/testing-strategy.md) |

### Quick Decision Flow

```mermaid
flowchart TD
    Issue["Symptom reported"] --> Env{"Missing dependency<br/>native build<br/>Node version"}
    Env -->|Yes| Onboard["Developer Onboarding & Troubleshooting"]
    Env -->|No| Net{"Auth rejected<br/>CORS blocked<br/>API unreachable"}
    Net -->|Yes| Auth["Authentication & Identity"]
    Net -->|No| Data{"Reset unexpectedly<br/>tables recreated<br/>locks fail"}
    Data -->|Yes| Persistence["Persistence & State Management"]
    Data -->|No| Game{"Mining, quota,<br/>command, or enhance bug"}
    Game -->|Yes| Gameplay["Gameplay Systems Deep Dive"]
    Game -->|No| Ux{"Blurry canvas<br/>HUD wrong<br/>render glitch"}
    Ux -->|Yes| Visual["Visual Layer & UI System"]
    Ux -->|No| Other["Ask maintainer and include log lines"]
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

**Section sources**
- [docs/wiki/README.md:1-109](../../docs/wiki/README.md#L1-L109)

## Conclusion

Novus-9's appendix surfaces three interconnected truths about working on the project:

1. **Terminology is typed.** Words like tap, vein, miner/drill, enhancer, command, chip-war, megavein, faction, base, season, and desant token all correspond to concrete types, interfaces, or constants in `shared/src/types.ts` and `shared/src/config.ts`. When uncertain, prefer reading the declaration rather than recalling a definition.
2. **Most bugs are setup problems.** The onboarding guide correctly identifies Node version, workspace installation, port ownership, secrets presence, WAL recovery, and Playwright configuration as the dominant categories. The expanded entries for SQLite locks, Windows native builds, local CORS, Phaser blur, subscription loops, WebSocket disconnects, and balance mutation regressions follow the same pattern: diagnose the environment first, then inspect the boundary where two components disagree.
3. **The shared library is the contract, not a utility.** It exists precisely so the server's authority and the client's presentation cannot silently diverge. Rebuild after every `shared/` edit, import from `@novus/shared`, and avoid duplicating its constants or types anywhere else in the client bundle.
4. **The single-file client is deliberate.** `vite-plugin-singlefile` with `base: './'` trades debuggable chunk granularity for simpler deployment, consistent asset resolution, and a single artifact that ships with the game.

Keep this appendix linked from the developer onboarding guide and escalate unanswered cases to the relevant wiki chapter using the escalation matrix above.