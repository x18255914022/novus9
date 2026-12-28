---
title: "Server Boot & Configuration"
source: qoder-repowiki
slug: "server-boot-configuration"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# Server Boot & Configuration

<cite>
**Referenced Files in This Document**
- [apps/server/src/index.ts](../../../apps/server/src/index.ts)
- [apps/server/src/config.ts](../../../apps/server/src/config.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/server/src/db.ts](../../../apps/server/src/db.ts)
- [apps/server/src/ws.ts](../../../apps/server/src/ws.ts)
- [apps/server/src/limiter.ts](../../../apps/server/src/limiter.ts)
- [apps/server/package.json](../../../apps/server/package.json)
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
This document explains the bootstrap and typed configuration layer for the Novus game server. It covers how `apps/server/src/index.ts` initializes runtime state, how `apps/server/src/config.ts` defines `ServerConfig` and environment-driven defaults, and how the HTTP server mounts the built client and starts real-time season updates over a WebSocket hub.

## Project Structure
The server module is an ES module (`"type": "module"`), implemented in TypeScript under `apps/server/src`. The entry point is `index.ts`; related initialization responsibilities are split among `config.ts`, `app.ts`, `db.ts`, `limiter.ts`, and `ws.ts`. Runtime scripts expose `dev` (watch) and `start` (direct run).

```mermaid
graph TB
  A["apps/server/src/index.ts"] --> B["apps/server/src/config.ts"]
  A --> C["apps/server/src/db.ts"]
  A --> D["apps/server/src/app.ts"]
  A --> E["apps/server/src/ws.ts"]
  A --> F["apps/server/src/limiter.ts"]
  D --> G["apps/server/src/actions.ts"]
  D --> H["apps/server/src/auth.ts"]
  D --> I["apps/server/src/repo.ts"]
  A --> J["apps/server/src/season.ts"]
  A --> K["apps/server/src/seasonTick.ts"]
  E --> L["WebSocket Hub"]
```

**Diagram sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**Section sources**
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

## Core Components
- **Bootstrap orchestration** in `index.ts`: reads `DB_PATH`, creates its parent directory, builds `AppContext`, mounts the static client bundle, creates the HTTP server, constructs the WebSocket hub, assigns it back into the context, starts season management, and installs a 30-second season tick.
- **Typed configuration** in `config.ts`: strongly-typed `ServerConfig` and deterministic defaulting through `configFromEnv`, plus two expiration constants for launch parameters and session tokens.
- **Database access** in `db.ts`: returns an SQLite database configured for WAL journaling and foreign keys, creating and migrating tables at startup.
- **Application wiring** in `app.ts`: shared `AppContext` type definition, authentication middleware, and protected routes consuming the context.
- **Rate limiting** in `limiter.ts`: a per-key `TokenBucket` used to cap taps per player.
- **Real-time transport** in `ws.ts`: attaches a `WebSocketServer` to `/ws` on the same HTTP server and exposes broadcast.

**Section sources**
- [apps/server/src/index.ts:12-47](../../../apps/server/src/index.ts#L12-L47)
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Architecture Overview
Bootstrap establishes a shared context before any request handling or timer fires. Static client delivery, authenticated APIs, and live season updates all originate from the same Node HTTP server, which means clients and the API share one origin.

```mermaid
flowchart TD
  Start(["Node process"]) --> ReadEnv["Read DB_PATH<br/>and PORT"]
  ReadEnv --> CreateDir["mkdirSync dirname(DB_PATH)<br/>{ recursive: true }"]
  CreateDir --> BuildCtx["Build AppContext:<br/>openDb + configFromEnv + mulberry32(Date.now())<br/>+ now closure + stub hub + TokenBucket"]
  BuildCtx --> WarnDev{"ctx.config.allowDevAuth?"}
  WarnDev -->|Yes| LogWarn["console.warn developer-auth warning"]
  WarnDev -->|No| SkipWarn["Skip warning"]
  LogWarn --> CreateApp["createApp(AppContext)"]
  SkipWarn --> CreateApp
  CreateApp --> MountStatic{"client/dist exists?"}
  MountStatic -->|Yes| UseStatic["express.static(dist)"]
  MountStatic -->|No| SkipStatic["No static files mounted"]
  UseStatic --> CreateServer["createServer(app)"]
  SkipStatic --> CreateServer
  CreateServer --> CreateHub["createHub(server)"]
  CreateHub --> AssignHub["ctx.hub = hub"]
  AssignHub --> StartSeason["startSeason(ctx.db, Date.now())"]
  StartSeason --> Tick["setInterval 30_000ms:<br/>runSeasonTick(ctx.db, Date.now(), cb)"]
  Tick --> Listen["server.listen(port, log)"]
```

**Diagram sources**
- [apps/server/src/index.ts:12-47](../../../apps/server/src/index.ts#L12-L47)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Detailed Component Analysis

### Bootstrap Orchestration (`apps/server/src/index.ts`)
Step-by-step behavior during startup:

1. Resolve `DB_PATH` from `process.env.DB_PATH`; fall back to `data/novus.sqlite`.
2. Ensure the target directory exists using `mkdirSync(dirname(dbPath), { recursive: true })`.
3. Construct `AppContext` containing:
   - `db` via `openDb(dbPath)`.
   - `config` via `configFromEnv(process.env)`.
   - `rng` via `mulberry32(Date.now())` from `@novus/shared`.
   - `now` as a closure returning `Date.now()`.
   - A temporary stub `hub` with empty `broadcast()` and `add()`.
   - `limiter` as `new TokenBucket(TAP_RATE_LIMIT)`.
4. If `ctx.config.allowDevAuth` is enabled, emit a single developer-auth warning once.
5. Call `createApp(ctx)` to build the Express app.
6. Resolve the listening port from `Number(process.env.PORT ?? 3000)`.
7. Compute the client distribution path relative to `import.meta.url` (`../../client/dist`), then conditionally mount it with `app.use(express.static(dist))` only if `existsSync(dist)` is true. This path resolution is file-relative rather than working-directory-relative, so the server can be launched from any directory.
8. Create the Node HTTP server wrapping the Express app with `createServer(app)`.
9. Create the WebSocket hub with `createHub(server)` and assign it back into `ctx.hub` so route handlers and other modules resolve the live hub.
10. Start season management with `startSeason(ctx.db, Date.now())`.
11. Install a 30-second interval calling `runSeasonTick(ctx.db, Date.now(), (message) => hub.broadcast(message))`. Passing `Date.now()` explicitly ensures the timestamp advances consistently even after cold restarts.
12. Start listening; print `novus server on :<port>`.

Important details about the origin strategy:
- The client bundle is served from the same origin as the API, so VK and Telegram mini-apps do not require CORS headers or an absolute API URL.

Timing and broadcasting:
- Each tick calls `runSeasonTick(ctx.db, Date.now(), ...)` so progression stays tied to wall time rather than the event-loop clock.
- Season messages are forwarded through `hub.broadcast`, which serializes them with `JSON.stringify` and sends them to every socket whose `readyState === 1` (OPEN).

Startup flow sequence:

```mermaid
sequenceDiagram
  participant Node as "Node Process"
  participant Index as "index.ts"
  participant Cfg as "config.ts"
  participant Db as "db.ts"
  participant Lim as "limiter.ts"
  participant App as "app.ts"
  participant Ws as "ws.ts"
  participant Season as "season.ts / seasonTick.ts"
  Node->>Index: Start server script
  Index->>Cfg: configFromEnv(process.env)
  Index->>Db: openDb(DB_PATH)
  Index->>Lim: new TokenBucket(TAP_RATE_LIMIT)
  Index->>App: createApp(ctx)
  Index->>Wsr: createServer(app)
  Index->>Ws: createHub(server)
  Index->>Index: ctx.hub = hub
  Index->>Season: startSeason(db, Date.now())
  Note over Season: setInterval 30 s → runSeasonTick + broadcast
  Season-->>Ws: hub.broadcast(message)
  Index-->>Node: console.log("novus server on :port")
```

**Diagram sources**
- [apps/server/src/index.ts:12-47](../../../apps/server/src/index.ts#L12-L47)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

### Typed Configuration (`apps/server/src/config.ts`)
`ServerConfig` fields:
- `tgBotToken`: Telegram bot integration token.
- `vkAppSecret`: VK application secret.
- `desantSecret`: Desant platform bridge secret.
- `secondGameUrl`: Second game service URL used by competitive/faction flows.
- `allowDevAuth`: Boolean flag controlling developer authentication mode.

`configFromEnv(env): ServerConfig` provides defaults:
- All integrations default to empty strings unless their corresponding environment variable is set (`TG_BOT_TOKEN`, `VK_APP_SECRET`, `DESANT_SECRET`, `SECOND_GAME_URL`).
- `allowDevAuth` evaluates strictly:
  - If `ALLOW_DEV_AUTH` is set, it is treated as `true` only when exactly equal to `"1"`; any other value yields `false`.
  - Otherwise, dev auth is enabled whenever `NODE_ENV !== 'production'`.

Two constants protect session and link integrity:
- `AUTH_MAX_AGE_MS = 24 * 3600 * 1000` — lifetime of launch parameters. Expired signatures are rejected so a captured link cannot be replayed against another session.
- `SESSION_TTL_MS = 30 * 24 * 3600 * 1000` — session token TTL; clients must re-login after this period expires.

Boolean logic flow:

```mermaid
flowchart TD
  A["Input: env.NODE_ENV, env.ALLOW_DEV_AUTH"] --> CheckVar{"Is ALLOW_DEV_AUTH set?"}
  CheckVar -->|No| Default["Default: allowDevAuth = NODE_ENV !== 'production'"]
  CheckVar -->|Yes| Compare["Compare ALLOW_DEV_AUTH === '1'"]
  Compare --> Result{"Equal to '1'?"}
  Result -->|Yes| DevOn["allowDevAuth = true"]
  Result -->|No| DevOff["allowDevAuth = false"]
```

**Diagram sources**
- [apps/server/src/config.ts:8-18](../../../apps/server/src/config.ts#L8-L18)

**Section sources**
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)

### Database Context (`apps/server/src/db.ts`)
`openDb(path): Db` performs these tasks deterministically at startup:
- Opens `better-sqlite3` at `path`.
- Enables WAL mode and foreign key enforcement through pragmas.
- Creates core tables if they do not exist: players, ore, structures, enhancers, commands, weapons, mega_veins, veins, sessions, factions, season, chipwars.
- Adds indexes supporting faction drill queries and session cleanup.
- Applies incremental migrations by checking column presence and adding missing columns where required.
- Translates legacy processor levels into `processor_auto` values and removes obsolete rows.
- Pre-seeds faction records.

Runtime implications:
- WAL mode improves concurrent read throughput.
- Foreign key checks prevent orphaned references between player-owned entities.
- Backward-compatible migrations keep existing databases usable without manual intervention.

**Section sources**
- [apps/server/src/db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)

### Rate Limiting Bucket (`apps/server/src/limiter.ts`)
`TokenBucket` implements a per-key sliding-cap limiter used by tapping endpoints. Its constructor receives `ratePerSecond` (bound to `TAP_RATE_LIMIT` from `@novus/shared`).

- `take(key, requested, now)`: refills tokens based on elapsed time, caps refill at `ratePerSecond`, returns the number of taps actually allowed (which may be less than `requested`), and stores remaining tokens. When more requests arrive than available tokens, the call is effectively denied upstream by returning a smaller allowance.
- `prune(now)`: removes idle buckets older than `IDLE_MS` (60 s) once the internal map exceeds `PRUNE_THRESHOLD` (1000), preventing unbounded growth keyed by active players.

`index.ts` instantiates a single shared instance with `new TokenBucket(TAP_RATE_LIMIT)` and passes it through `AppContext` so every endpoint shares one bucket policy.

**Section sources**
- [apps/server/src/limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [apps/server/src/index.ts:19-25](../../../apps/server/src/index.ts#L19-L25)

### WebSocket Hub (`apps/server/src/ws.ts`)
`createHub(server: Server): Hub` attaches a `ws` `WebSocketServer` to the Node HTTP server on path `/ws`, sharing the same TCP listener. It maintains a `Set` of connected sockets, registers each on connection, and removes it on close.

Exposed contract:
- `broadcast(message)`: serializes the message with `JSON.stringify` and sends it to every socket whose `socket.readyState === 1`.
- `add(token, socket)`: no-op placeholder retained to satisfy the `AppContext.Hub` interface.

Because the hub is created against the Node HTTP server rather than a separate listener, all connections share a single origin. `index.ts` immediately assigns the returned hub back onto `ctx.hub`, making it reachable from `app.ts` routes.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:39-40](../../../apps/server/src/index.ts#L39-L40)

### Application Context (`apps/server/src/app.ts`)
`AppContext` is the central typed dependency graph passed to `createApp` and consumed by route handlers:
- `db`: SQLite handle from `db.ts`.
- `config`: `ServerConfig` from `config.ts`.
- `rng`: seeded RNG function from `@novus/shared`.
- `now`: deterministic time accessor.
- `hub`: real-time broadcast interface bound later by `index.ts`.
- `limiter`: rate-limiting bucket shared by actions such as tapping.

`createApp(ctx): express.Express` wires JSON parsing (`64kb` limit), `/api/auth`, bearer-token authorization middleware, and protected action routes. Its type signature is imported by `index.ts`, `auth.ts`, and other server modules.

**Section sources**
- [apps/server/src/app.ts:74-104](../../../apps/server/src/app.ts#L74-L104)
- [apps/server/src/app.ts:106-130](../../../apps/server/src/app.ts#L106-L130)

## Dependency Analysis
Initialization dependencies follow a clear order: configuration and database first, then Express app creation, then hub attachment and timers, finally HTTP listening. The `AppContext` object is assembled eagerly before `createApp` is called, but its `hub` field is a stub that `index.ts` replaces immediately afterward.

```mermaid
graph LR
  Cfg["config.ts<br/>configFromEnv"] --> Ctx["AppContext"]
  Db["db.ts<br/>openDb"] --> Ctx
  Lim["limiter.ts<br/>TokenBucket"] --> Ctx
  Shared["@novus/shared<br/>mulberry32 + TAP_RATE_LIMIT"] --> Ctx
  App["app.ts<br/>createApp"] --> Http["HTTP server"]
  Ctx --> App
  Ctx --> Season["season.ts + seasonTick.ts"]
  Ws["ws.ts<br/>createHub"] --> Http
  Http --> Season
  Hub["Hub (assigned into ctx.hub)"] --> Season
```

**Diagram sources**
- [apps/server/src/index.ts:12-47](../../../apps/server/src/index.ts#L12-L47)
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/app.ts:74-130](../../../apps/server/src/app.ts#L74-L130)

**Section sources**
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [apps/server/src/index.ts:12-47](../../../apps/server/src/index.ts#L12-L47)

## Performance Considerations
- Use `DB_PATH` pointing to fast local storage for development and staging. On production, prefer a dedicated database volume rather than a path inside a container filesystem subject to frequent writes.
- Keep `PORT` fixed and managed by the deployment layer (reverse proxy, health checks).
- Avoid mounting `client/dist` in environments where a CDN serves frontend assets; the conditional `existsSync(dist)` check already prevents unnecessary use.
- The 30-second season interval is intentional and bounded; adjust only if game design requires faster seasonal cadence, remembering that each tick processes persistence and broadcasts to all connected WebSocket clients.
- `TokenBucket` prunes idle keys after 60 seconds once the map grows past 1000 entries, keeping memory bounded under high unique-player churn.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Startup error while writing to the database because the directory does not exist | `mkdirSync(dirname(dbPath), { recursive: true })` was not reached, or an unexpected exception occurs earlier | Verify `DB_PATH` contains a valid parent path that the process can write to. Ensure Node runs from a location and user context permitted to create directories there. |
| Cannot listen on port | `PORT` conflicts with another process, or permissions block privileged ports | Set `PORT` to an available port such as `3000` or higher. Check for existing listeners before starting. |
| Client requests receive cross-origin warnings in VK or Telegram mini-apps | Frontend is not served from the same origin as the API | Confirm `client/dist` is present and mounted. When mounted, both API and UI share the same origin, so mini-apps require no explicit CORS or absolute API URL. |
| Developer authentication unexpectedly disabled | `NODE_ENV` is `production` and `ALLOW_DEV_AUTH` is unset or not exactly `'1'` | For non-production runs, ensure `NODE_ENV !== 'production'`. For production testing, set `ALLOW_DEV_AUTH=1`. |
| Developer authentication warning appears | `allowDevAuth` resolved to `true` | Treat the warning as informational in development; remove `ALLOW_DEV_AUTH=1` if unintended. In production, disable it completely. |
| No WebSocket messages after connection | Hub may have been assigned too late, or clients disconnected | Confirm `ctx.hub` is replaced by `createHub(server)` before broadcasts begin. Inspect WebSocket network frames and verify `/ws` is reachable. |
| Season events stop advancing | Interval not firing or `runSeasonTick` throwing silently | Confirm the server logged `novus server on :port` and check for unhandled exceptions in the season tick callback. |
| Taps rate-limited with status 429 | Player exceeded tap allowance governed by `TokenBucket(TAP_RATE_LIMIT)` | Reduce tap frequency; the bucket refills at the configured rate per second and enforces batch sizes up to `MAX_TAP_BATCH`. |

Practical environment examples:
- Local development: set `NODE_ENV=development`, provide `TG_BOT_TOKEN`, `VK_APP_SECRET`, `DESANT_SECRET`, and `SECOND_GAME_URL` as needed, optionally `ALLOW_DEV_AUTH=1`, and keep `DB_PATH` at its default `data/novus.sqlite` or a writable temp path. Run with `npm run dev` to get watch semantics.
- Production: set `NODE_ENV=production`, supply all secrets explicitly, omit `ALLOW_DEV_AUTH=1`, bind `PORT` to the deployment-required value, and store the SQLite file under `DB_PATH` on durable storage.

Startup diagnostic:
- Successful bootstrap ends with the log line printed by the server: `novus server on :<port>`.
- During context construction, if `allowDevAuth` is enabled, a single warning about developer authentication is emitted before `createApp` runs.

**Section sources**
- [apps/server/src/index.ts:18-47](../../../apps/server/src/index.ts#L18-L47)
- [apps/server/src/config.ts:8-24](../../../apps/server/src/config.ts#L8-L24)
- [apps/server/src/limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)

## Conclusion
The Novus server bootstrap is deliberately minimal: a typed `AppContext` carries database, configuration, randomness, clock, real-time hub, and rate limiting into the Express application. Environment variables drive integration tokens and a strict developer-auth policy that falls back to being enabled outside `production`. Launch parameter signatures expire after one day to reject replayed links, while session tokens remain valid for 30 days before requiring re-login. Serving the compiled client alongside `/api` from the same origin ensures VK and Telegram mini-apps operate without additional CORS or absolute API configuration.