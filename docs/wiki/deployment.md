---
title: "Environment Configuration & Deployment"
source: qoder-repowiki
slug: "deployment"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Environment Configuration & Deployment

<cite>
**Referenced Files in This Document**
- [config.ts](../../apps/server/src/config.ts)
- [index.ts](../../apps/server/src/index.ts)
- [app.ts](../../apps/server/src/app.ts)
- [db.ts](../../apps/server/src/db.ts)
- [ws.ts](../../apps/server/src/ws.ts)
- [vite.config.ts](../../apps/client/vite.config.ts)
- [package.json (root)](../../package.json)
- [package.json (server)](../../apps/server/package.json)
- [package.json (client)](../../apps/client/package.json)
- [manifest.json](../../mirofish/novus9-launch/package/manifest.json)
- [seed.md](../../mirofish/novus9-launch/package/seed.md)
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
9. [Security Checklist](#security-checklist)
10. [Deployment Checklists](#deployment-checklists)
11. [Conclusion](#conclusion)

## Introduction

This document explains how to configure and deploy Novus-9. It covers every environment variable consumed by the server's configuration object, the client build strategy that produces a single HTML file suitable for VK/Telegram mini-app hosting, the workspace-level build invocation, the launch manifest metadata used by the MiroFish launcher, and the full production deployment topology. It also provides pre-flight and post-deployment validation checklists plus security considerations for secrets, platform signatures, and public WebSocket exposure.

Novus-9 consists of a Vite-built browser game bundled into one HTML asset and a Node.js server backed by an SQLite database. The client and server share one origin in production so that VK Mini Apps and Telegram WebApps can connect without cross-origin workarounds.

## Project Structure

The repository is a npm workspaces monorepo containing three packages: `@novus/shared` (game simulation constants, types, and RNG), `@novus/server` (Express + WebSocket game server), and `@novus/client` (Vite game client). A separate `mirofish/novus9-launch` directory holds launcher seed data for simulation contexts.

```mermaid
graph TB
    subgraph "npm Workspaces"
        Shared["@novus/shared"]
        Server["@novus/server"]
        Client["@novus/client"]
    end

    Root["Root package.json<br/>workspaces + scripts"]
    Root --> Shared
    Root --> Server
    Root --> Client

    Client -->|"import shared sim types"| Shared
    Server -->|"express routes use"@novus/shared
    Client -->|"API calls"| Server
    Server -->|"WebSocket pushes"| Client

    Launch["mirofish/novus9-launch"]
    Launch --> Manifest["package/manifest.json"]
    Launch --> Seed["package/seed.md"]
```

**Diagram sources**
- [package.json (root):1-27](../../package.json#L1-L27)
- [vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)
- [index.ts:1-47](../../apps/server/src/index.ts#L1-L47)
- [manifest.json:1-63](../../mirofish/novus9-launch/package/manifest.json#L1-L63)

**Section sources**
- [package.json (root):1-27](../../package.json#L1-L27)
- [package.json (server):1-23](../../apps/server/package.json#L1-L23)
- [package.json (client):1-19](../../apps/client/package.json#L1-L19)

## Core Components

### ServerConfig — environment-driven configuration

All runtime behavior of the server is derived from `ServerConfig`, which is constructed once at process start from `process.env` by `configFromEnv` in `apps/server/src/config.ts`. The config has five fields and two related timing constants.

| Field | Environment Variable | Type | Default | Purpose |
| --- | --- | --- | --- | --- |
| `tgBotToken` | `TG_BOT_TOKEN` | string | empty string | Platform signature input for Telegram WebApp authentication. |
| `vkAppSecret` | `VK_APP_SECRET` | string | empty string | Platform signature input for VK Mini App authentication. |
| `desantSecret` | `DESANT_SECRET` | string | empty string | Signing key used to produce signed tokens sent toward the second-game bridge target. |
| `secondGameUrl` | `SECOND_GAME_URL` | string | empty string | Bridge URL that receives the signed desant token after each chip war. |
| `allowDevAuth` | `ALLOW_DEV_AUTH` (plus `NODE_ENV`) | boolean | `true` when `NODE_ENV !== 'production'` | When `true`, login succeeds without a valid platform signature. In non-production environments this defaults to enabled; set `ALLOW_DEV_AUTH=1` explicitly or set `NODE_ENV=production` to disable it. |

Two additional exported constants define lifetime policy for authentication material: `AUTH_MAX_AGE_MS` is 24 hours and prevents replaying a captured launch link, while `SESSION_TTL_MS` is 30 days before a re-login is required.

**Section sources**
- [config.ts:1-24](../../apps/server/src/config.ts#L1-L24)

### Database path

In addition to the fields above, the server resolves its database location independently of `ServerConfig`. `apps/server/src/index.ts` reads `DB_PATH` from the environment and falls back to `data/novus.sqlite`; the parent directory of that value is created with `{ recursive: true }` before any connection happens. This means `DB_PATH` must resolve to a writable directory owned by the runtime user, because the process creates the whole hierarchy itself.

**Section sources**
- [index.ts:17-19](../../apps/server/src/index.ts#L17-L19)

### Build-time inputs vs run-time inputs

The distinction matters during deployment. `ServerConfig` values are read from the environment at boot through `configFromEnv(process.env)` and never re-read; changing them requires a restart. Build-time values (`base`, chunk warning limit, development proxy targets) live in `vite.config.ts` and only affect compilation. `DB_PATH` and `PORT` are read directly in `index.ts` at boot time, not through `ServerConfig`, so they also require a restart rather than a config reload.

**Section sources**
- [index.ts:17-19](../../apps/server/src/index.ts#L17-L19)
- [index.ts:34](../../apps/server/src/index.ts#L34)

## Architecture Overview

At boot, the server initializes the SQLite database with WAL journaling, creates an Express app, optionally serves the compiled static client bundle, starts the season tick scheduler, and opens a WebSocket hub on `/ws`. Clients obtain a session token through `/api/auth`, then call authenticated REST endpoints and subscribe to server events over `/ws`. The client connects to `/api` and `/ws` relative to its own origin, which guarantees same-origin access required by VK/Telegram mini-apps.

```mermaid
graph TB
    Browser["Browser / Mini App Runtime"]
    Static["Static dist<br/>(single index.html)"]
    Express["Express API (/api/*)"]
    Auth["Auth Route /api/auth"]
    DB[("SQLite WAL<br/>DB_PATH")]
    Hub["WS Hub (/ws)"]
    Season["Season Tick Interval (30s)"]
    Config["ServerConfig<br/>from env vars"]

    Browser --> Static
    Browser --> Express
    Browser --> Hub
    Static --> Express
    Express --> Auth
    Express --> DB
    Auth --> Config
    Season --> DB
    Season --> Hub
    Config -.-> Auth
```

**Diagram sources**
- [index.ts:1-47](../../apps/server/src/index.ts#L1-L47)
- [app.ts:1-200](../../apps/server/src/app.ts#L1-L200)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)

## Detailed Component Analysis

### Environment variables consumed by configFromEnv

The function `configFromEnv(env)` maps each process environment variable to a corresponding property and applies the dev-auth default logic. None of these variables is validated for presence or format at this layer — absent values become empty strings. Validation surfaces later in the auth route as explicit error messages such as `'unauthorized'`.

```mermaid
flowchart TD
    Start(["configFromEnv(env)"]) --> ReadEnv["Read TG_BOT_TOKEN,<br/>VK_APP_SECRET,<br/>DESANT_SECRET,<br/>SECOND_GAME_URL,<br/>ALLOW_DEV_AUTH"]
    ReadEnv --> SetStrings["Assign string fields<br/>defaulting to empty string"]
    SetStrings --> ComputeAllow{"ALLOW_DEV_AUTH === '1'<br/>OR NODE_ENV !== production"}
    ComputeAllow -->|Yes| AllowTrue["allowDevAuth = true"]
    ComputeAllow -->|No| AllowFalse["allowDevAuth = false"]
    AllowTrue --> Return(["Return ServerConfig"])
    AllowFalse --> Return
```

**Diagram sources**
- [config.ts:10-20](../../apps/server/src/config.ts#L10-L20)

### Client single-file build strategy

The client uses `vite-plugin-singlefile` together with a base path of `./`. During `npm run build` the entire application — JavaScript modules, styles, fonts, and game assets referenced by the build — is inlined into a single HTML document. Two consequences follow directly:

1. The output contains no external asset references, so there is nothing else a web server must serve besides `index.html`.
2. Because `base` is `./`, the game's relative HTTP calls land on the current host. Combined with the server serving `dist` statically, the API is reached from the same origin as the page, satisfying the same-origin requirement of VK and Telegram mini-app runtimes. No CORS headers are required for those endpoints.

The development `server.proxy` block forwards `/api` and `/ws` to `localhost:3000`, which is why `npm run dev:client` works locally against the hot-reloaded server. That proxy does not apply to production builds.

```mermaid
flowchart LR
    Src["Client Sources<br/>src/main.ts + scenes + ui + styles"] --> Vite["vite build + viteSingleFile"]
    Vite --> Dist["One index.html<br/>inline CSS / JS / assets"]
    Dist --> Static[\"express.static(dist)<br/>same origin as API\"]
    Static --> Runtime["VK Mini App /<br/>Telegram WebApp"]
```

**Diagram sources**
- [vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)
- [index.ts:29-32](../../apps/server/src/index.ts#L29-L32)

**Section sources**
- [vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)
- [package.json (client):1-19](../../apps/client/package.json#L1-L19)

### Database initialization and migration-on-first-open

`openDb` creates the database file at `DB_PATH` (defaulting to `data/novus.sqlite`), enables both WAL journaling and foreign keys. All game tables are created inside a single schema block, and subsequent lines perform safe additive migrations: columns are added only if they do not already exist, legacy processor rows are migrated into player state and removed, and the three faction rows are seeded if missing. Running a fresh database or upgrading an existing one both succeed through the same entry point.

```mermaid
flowchart TD
    Open(["openDb(path)"]) --> Create["Create tables:<br/>players, ore, structures,<br/>enhancers, commands, weapons,<br/>mega_veins, veins, sessions,<br/>factions, season, chipwars"]
    Create --> Pragma["PRAGMA journal_mode=WAL<br/>PRAGMA foreign_keys=ON"]
    Pragma --> VeinColumns{"veins.big / color<br/>present?"}
    VeinColumns -->|No| AddVeinCols["ALTER TABLE veins ADD COLUMN big, color"]
    VeinColumns -->|Yes| PlayerCheck
    AddVeinCols --> PlayerCheck{"players.radar / auto_scan<br/>present?"}
    PlayerCheck -->|No| AddPlayerCols["Add radar and auto_scan columns"]
    PlayerCheck -->|Yes| StructureCheck
    AddPlayerCols --> StructureCheck{"structures.ready_at present?"}
    StructureCheck -->|No| AddStructureCols["Add ready_at column"]
    StructureCheck -->|Yes| MigrateLegacy["Migrate legacy processor rows<br/>to processor_auto, delete old row"]
    MigrateLegacy --> SeedFactions["INSERT OR IGNORE factions<br/>crystal / vortex / shadow"]
    SeedFactions --> Return(["Return Db handle"])
```

**Diagram sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

**Section sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

### Development proxy configuration

During local development the Vite dev server acts as a reverse proxy. Requests beginning with `/api` and `/ws` are forwarded to the server started by `npm run dev:server`. This keeps developer workflow simple: a single `npm run dev:client` command opens a window where every game request is proxied to the live backend. The proxy section should not be interpreted as a production routing mechanism.

**Section sources**
- [vite.config.ts:1-9](../../apps/client/vite.config.ts#L1-L9)

### Workspace build invocation

The root `package.json` declares three workspaces and exposes a `build` script that selects the client workspace using `-w @novus/client`. This means `npm run build` at the repository root compiles only the client, producing the static bundle under `apps/client/dist`. The server is never compiled ahead of time — it runs TypeScript source through `tsx`, either via `npm run start` or `npm run dev`, both of which invoke `tsx` directly on `src/index.ts`.

| Script | Location | What it does |
| --- | --- | --- |
| `npm run build` | Repository root | Builds only `@novus/client` into `apps/client/dist`. |
| `npm run test` | Repository root | Runs `vitest run` across workspaces. |
| `npm run e2e` | Repository root | Executes `apps/server/test/e2e/smoke.mjs`. |
| `npm run dev:server` | Repository root | Starts the server with `tsx watch`. |
| `npm run dev:client` | Repository root | Starts the Vite development server. |
| `npm run start` | `@novus/server` | Boots the server in production mode with `tsx`. |
| `npm run dev` | `@novus/server` | Boots the server with file watching. |
| `npm run build` | `@novus/client` | Vite build producing a single HTML file. |

**Section sources**
- [package.json (root):1-27](../../package.json#L1-L27)
- [package.json (server):1-23](../../apps/server/package.json#L1-L23)
- [package.json (client):1-19](../../apps/client/package.json#L1-L19)

### Static client bundling after server boot

Immediately after creating the Express app, the server computes a `dist` path relative to the loaded module (`../../client/dist` resolved from `import.meta.url`), verifies that the directory exists, and mounts it as `express.static`. If `dist` is absent the line is skipped silently — the server still boots but the browser will not receive the game page. This design lets the same binary serve both API traffic and the single-file client from one origin.

**Section sources**
- [index.ts:29-32](../../apps/server/src/index.ts#L29-L32)

### Launch manifest metadata for launcher contexts

Under `mirofish/novus9-launch/package`, `manifest.json` describes the project to the MiroFish launcher. Key fields relevant to launch context include `title`, `project_name`, `language`, `contentHash`, `generator`, `generatedFrom`, `attachments`, and the `upload` block, which instructs the operator what to paste into the launcher UI (the `Upload seed.md` instruction and the `Paste simulation_requirement.txt` instruction). It also documents recommended maximum round counts to control LLM cost.

The `stats` block records generated graph statistics: actor count (12), role type list, relationship and relation type lists, fact count, and trigger-post count. These numbers describe a simulated stakeholder graph rather than the game itself.

`seed.md` is the human-readable project narrative that the launcher ingests alongside the manifest. It defines the scenario timeline, actors, roles, and the opening context used for prediction scenarios. Together, `manifest.json` and `seed.md` form the launcher contract: the manifest identifies the generator, commit reference, language, and upload steps, while `seed.md` carries the narrative content.

**Section sources**
- [manifest.json:1-63](../../mirofish/novus9-launch/package/manifest.json#L1-L63)
- [seed.md:1-147](../../mirofish/novus9-launch/package/seed.md#L1-L147)

### WebSocket exposure model

The WebSocket server is mounted at `/ws` and shares the same underlying HTTP server instance returned by `createServer(app)`. Every inbound connection is tracked in an in-memory `Set`; messages broadcast iterate only currently connected sockets in `readyState === 1`. There is no authentication handshake at the socket layer and no per-socket authorization filtering. Consequently, anyone who knows the `/ws` path on the published origin can open a connection and receive broadcasts. Treat this as an intentional broadcast channel rather than a per-user authenticated stream, and restrict its addressability through network-layer controls (reverse proxy, firewall, origin policy) rather than relying on application logic.

**Section sources**
- [ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [index.ts:36-46](../../apps/server/src/index.ts#L36-L46)

## Dependency Analysis

```mermaid
graph TB
    RootPkg["Root package.json<br/>workspaces + dev scripts"]
    ClientPkg["apps/client/package.json"]
    ServerPkg["apps/server/package.json"]
    SharedPkg["shared/package.json"]
    Tsx["tsx (devDependency)"]
    Vite["vite + vite-plugin-singlefile"]
    Express["express"]
    WsLib["ws"]
    BetterSqlite["better-sqlite3"]

    RootPkg --> ClientPkg
    RootPkg --> ServerPkg
    RootPkg --> SharedPkg
    RootPkg --> Tsx
    ClientPkg --> Vite
    ClientPkg --> SharedPkg
    ServerPkg --> Express
    ServerPkg --> WsLib
    ServerPkg --> BetterSqlite
    ServerPkg --> SharedPkg
```

**Diagram sources**
- [package.json (root):1-27](../../package.json#L1-L27)
- [package.json (server):1-23](../../apps/server/package.json#L1-L23)
- [package.json (client):1-19](../../apps/client/package.json#L1-L19)

**Section sources**
- [package.json (root):1-27](../../package.json#L1-L27)
- [package.json (server):1-23](../../apps/server/package.json#L1-L23)
- [package.json (client):1-19](../../apps/client/package.json#L1-L19)

## Performance Considerations

WAL mode allows concurrent readers and writers without blocking, which matters because the game writes player state on nearly every tap while reads happen for state synchronization and season queries. The 30-second season tick interval batches periodic work (chip-war transitions, scoring) so the interval timer does not contend with request handlers. The rate limiter is enforced per player and rejects excess taps with a `429` response including the allowed allowance, protecting the server under burst tap traffic. The JSON body parser limits requests to 64kb, bounding request size at the application boundary.

The client chunk warning limit is raised to 4000 kb so the single-file builder does not warn aggressively; remember that everything under that limit ends up inline in `index.html`, which affects initial transfer size even though the file remains a single resource.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
| --- | --- | --- |
| Server boots but the game never loads | `apps/client/dist` was never built or cannot be resolved from the running module path. | Run the build from the workspace selector and confirm the resulting `dist` exists at the expected location before starting the server. |
| Authentication always fails | Missing or empty `TG_BOT_TOKEN` or `VK_APP_SECRET`, or `NODE_ENV` is `production` with an invalid platform signature. | Verify both environment variables match the platforms registered in their developer consoles. Temporarily set `ALLOW_DEV_AUTH=1` only for diagnostics, then remove it. |
| Login works without any signature | `allowDevAuth` evaluated to `true`. | Confirm whether `NODE_ENV` equals `production` and whether `ALLOW_DEV_AUTH` is set. Inspect the startup log line emitted when dev auth is active. |
| Socket connections reach `/ws` but receive nothing | Connections originate from outside the intended origin and are filtered by your reverse proxy, or the server was started on a port behind a listener that blocks `/ws`. | Ensure the deployed host resolves `/ws` to the same process listening on `PORT`. |
| Upgrade errors complaining about unknown columns | Schema version mismatch between deployed code and existing `DB_PATH`. | Restart the process so `openDb` applies its additive migrations; they run at every boot and add columns only when absent. |
| E2E smoke script fails | Backend not reachable or wrong ports. | Start the server first, then run the smoke script. Use the workspace script from the repository root rather than invoking files directly. |

**Section sources**
- [config.ts:10-20](../../apps/server/src/config.ts#L10-L20)
- [index.ts:18-33](../../apps/server/src/index.ts#L18-L33)
- [db.ts:99-163](../../apps/server/src/db.ts#L99-L163)

## Security Checklist

### Secrets handling

- **`DESANT_SECRET`**: supply only through the runtime environment, never through `seed.md`, manifests, logs, or the repository. It signs tokens transmitted to the second-game bridge endpoint; leaking it allows forgery of descent tokens. Rotate it whenever it is exposed accidentally.
- **`TG_BOT_TOKEN`** and **`VK_APP_SECRET`**: store separately per platform. Do not copy the same value into `DESANT_SECRET`. Log masking is recommended in any centralized logging pipeline, since error paths print raw error objects and stack traces.
- **`secondGameUrl`**: treat as operational configuration, not a secret, but validate that the destination origin is whitelisted in a reverse-proxy rule so the bridge cannot be pointed at an arbitrary host.

### Platform-signature enforcement

In production, ensure `NODE_ENV=production` so `allowDevAuth` is not defaulted to `true`. Even with `NODE_ENV=production`, an attacker setting `ALLOW_DEV_AUTH=1` in their environment cannot inject that value into your runner unless you explicitly expose it. Prefer omitting `ALLOW_DEV_AUTH` entirely in deployments.

### Public WebSocket exposure

Because `/ws` accepts unauthenticated connections, avoid binding the server directly to a globally routable interface without a fronting proxy. Restrict `PORT` listeners behind a reverse proxy, and consider restricting the address family to localhost and exposing only through TLS termination at the proxy layer. The server intentionally performs no per-socket identity verification, so network topology is your primary defense.

### Session and authentication lifetime

`AUTH_MAX_AGE_MS` is one day and `SESSION_TTL_MS` is thirty days. Both are compiled into the server module. Any change to these values requires a rebuild/restart. Do not rely on cookies for persistence of sensitive tokens; pass only the opaque bearer token in the documented header.

### Rate limiting

Taps flow through a per-player bucket initialized from the shared `TAP_RATE_LIMIT` constant. Under load, consumers receive `429` with the remaining allowance. Verify that clients back off instead of retrying immediately.

**Section sources**
- [config.ts:1-24](../../apps/server/src/config.ts#L1-L24)
- [app.ts:46-110](../../apps/server/src/app.ts#L46-L110)
- [ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)

## Deployment Checklists

### Pre-flight checks

- [ ] `TG_BOT_TOKEN` is set to the Telegram Bot Token issued in the Telegram developer console.
- [ ] `VK_APP_SECRET` is set to the VK Mini App secret configured in the VK developer console.
- [ ] `DESANT_SECRET` is set to a cryptographically random value and is not recorded in logs, manifests, or artifacts.
- [ ] `SECOND_GAME_URL` points to the intended bridge origin and matches the domain used in upstream allowlists.
- [ ] `NODE_ENV=production` is set.
- [ ] `ALLOW_DEV_AUTH` is NOT set, so `allowDevAuth` evaluates to `false`.
- [ ] `DB_PATH` points to a writable directory owned by the runtime user.
- [ ] `PORT` is set to the intended TCP port.
- [ ] The client bundle exists at the resolved `dist` path relative to the server source directory.
- [ ] Migrations applied cleanly on first boot with an empty `DB_PATH`.
- [ ] `npm run test` passes across all workspaces.
- [ ] `npm run e2e` executes the smoke suite against a real server instance.
- [ ] The SQLite file's parent directory is persisted across restarts, since WAL requires stable file ownership.

### Post-deployment validation steps

1. Request the landing page at the deployment origin and confirm it returns the single `index.html`.
2. Call `/api/auth` with a known platform signature and verify the response includes a `token`, `player` object, `isNew` flag, and `serverTime`.
3. Send a request to `/api/state` using the returned bearer token and verify the `200` response contains `player` and `serverTime`.
4. Attempt an unauthenticated call to a protected route and confirm it returns `401` with `{ "error": "unauthorized" }`.
5. Open a browser WebSocket to `wss://host/ws` and confirm the connection establishes. Remember that connections are anonymous and may receive broadcasts.
6. Tap from the client and confirm rate-limited bursts return `429` with an `allowed` field rather than corrupting state.
7. Restart the process and confirm migrations do not raise schema errors, especially after adding new features.
8. Verify that no platform secret appears in server stdout or structured logs.
9. Confirm that the second-game bridge endpoint only receives traffic from the allowed `SECOND_GAME_URL` origin.
10. Record the `contentHash` from the launch manifest and compare it at next release to detect unintended changes to `seed.md` or generated files.

### Production packaging note

The repository contains auxiliary scripts and directories targeting desktop and macOS artifacts under the broader deliverables surface. These are outside the core build target defined by the workspace scripts, which currently compile only the client. Desktop/macOS packaging is therefore a separate operation from `npm run build` and should be treated as a distinct release artifact.

**Section sources**
- [index.ts:1-47](../../apps/server/src/index.ts#L1-L47)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [manifest.json:1-63](../../mirofish/novus9-launch/package/manifest.json#L1-L63)
- [package.json (root):1-27](../../package.json#L1-L27)

## Conclusion

Deploying Novus-9 reliably comes down to four concerns. First, supply exactly the five server configuration environment variables and choose `NODE_ENV` so that dev-only authentication is disabled. Second, build the client with the workspace selector so that `vite-plugin-singlefile` produces one HTML file the server can serve from the same origin as the API. Third, initialize the database path so that WAL and all additive migrations run once on first boot. Fourth, treat the public `/ws` endpoint as an anonymous broadcast channel and protect it through network boundaries, not application code. With those conditions satisfied, the server starts, binds `PORT`, serves the single-page client, authenticates players through platform-signed identities, and exposes the game's REST and WebSocket interfaces from one origin suitable for VK Mini Apps and Telegram WebApps.