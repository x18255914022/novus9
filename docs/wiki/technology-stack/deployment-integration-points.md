---
title: "Deployment Constraints & Integration Points"
source: qoder-repowiki
slug: "deployment-integration-points"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "technology-stack"
---
# Deployment Constraints & Integration Points

<cite>
**Referenced Files in This Document**
- [.gitignore](../../../.gitignore)
- [package.json](../../../package.json)
- [apps/client/vite.config.ts](../../../apps/client/vite.config.ts)
- [apps/client/src/platform.ts](../../../apps/client/src/platform.ts)
- [apps/client/src/main.ts](../../../apps/client/src/main.ts)
- [apps/server/src/index.ts](../../../apps/server/src/index.ts)
- [apps/server/src/config.ts](../../../apps/server/src/config.ts)
- [apps/server/src/auth.ts](../../../apps/server/src/auth.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/server/src/desant.ts](../../../apps/server/src/desant.ts)
- [apps/server/src/ws.ts](../../../apps/server/src/ws.ts)
- [docs/wiki/build-deployment.md](../deployment.md)
- [docs/wiki/configuration-reference.md](../shared-library/shared-types-and-config.md)
- [docs/wiki/authentication-identity.md](../backend-service/auth-security-rate-limiting.md)
- [docs/wiki/faction-competitive-play/desant-token-bridge.md](../gameplay-systems/desant-token-and-live-feed.md)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Deployment Constraint: Single-Origin Client Bundle](#deployment-constraint-single-origin-client-bundle)
3. [Environment Variables Consumed by ServerConfig](#environment-variables-consumed-by-serverconfig)
4. [Server Startup and Runtime Wiring](#server-startup-and-runtime-wiring)
5. [Platform Detection and Authentication Entry Points](#platform-detection-and-authentication-entry-points)
6. [Session Token Lifecycle and TTL](#session-token-lifecycle-and-ttl)
7. [Second-Game Bridge and DESANT_SECRET](#second-game-bridge-and-desant-secret)
8. [Version Control Strategy Through .gitignore](#version-control-strategy-through-gitignore)
9. [.env Skeleton and Release Checklist](#env-skeleton-and-release-checklist)
10. [Troubleshooting Misconfiguration](#troubleshooting-misconfiguration)
11. [Conclusion](#conclusion)

## Introduction

Novus-9 is a multiplayer idle mining game deployed into VK Mini Apps and Telegram WebApp. Its deployment model differs from a typical frontend-plus-backend split: the browser must load game assets, HTTP endpoints, and WebSocket traffic from one origin so that both platform SDKs can call backend services without cross-origin restrictions.

The constraints shaping this architecture are small but strict:

- The client build produces a single self-contained HTML document.
- The server optionally serves that document from its static directory.
- The server owns `/api` routes and a `/ws` WebSocket hub on the same port as the static files.
- Environment variables control the database path, listening port, platform secrets, development authentication mode, and the second-game bridge.
- Authentication is performed once through `/api/auth`, after which requests carry a session token in the `Authorization` header.
- A signed desant token bridges first-season results to a sequel game without passing secrets through the browser.

This document focuses on those boundary conditions rather than gameplay rules. It explains why the client bundle shape matters, what every environment variable does, how startup wires the Express app, session layer, SQLite database, season ticker, static handler, and WebSocket hub, and where configuration errors typically surface during real deployment.

## Deployment Constraint: Single-Origin Client Bundle

The most important deployment constraint is origin identity. If the game loads from `https://novus.example.com/`, then every API request and WebSocket upgrade must also come from `https://novus.example.com`. Any separate origin for the web client forces CORS negotiation, breaks platform launch expectations, and complicates hosting for VK and Telegram.

Vite enforces this by defaulting the asset base to a relative path and using `vite-plugin-singlefile` to inline styles, scripts, and generated assets into one HTML entry file. Relative paths matter because the production server computes the static directory relative to its own source file instead of relying on the process working directory. That means the same Node runtime works when started from any location, as long as the bundled `dist` directory remains alongside the server source tree.

The practical consequence for deployment is that `npm run build` must be completed before releasing the server binary or container image. The runtime checks whether `../../client/dist` exists before attaching the static handler; if it does not exist, normal page loading fails even though `/api` and `/ws` remain available.

| Build Output | Role |
|---|---|
| `apps/client/dist/index.html` | Single-page entry containing embedded CSS and script blobs. |
| Inline assets | Game artwork, fonts, icons, and generated resources included directly in the HTML. |
| No external CDN references | All client assets resolve locally from the served origin. |
| Relative asset base | Avoids absolute URLs so clients do not need CORS configuration or absolute backend addresses. |

```mermaid
flowchart TD
    Origin["Browser requests https://example.com/"] --> Static["Express static handler serves index.html"]
    Static --> EmbeddedAssets["HTML contains inline CSS and scripts"]
    EmbeddedAssets --> Api["Client calls POST /api/auth"]
    Api --> Ws["Client upgrades GET /ws"]
    Api --> SameOrigin{"All requests use same origin?"}
    Ws --> SameOrigin
    SameOrigin -->|Yes| PlatformSdk["VK Mini App and Telegram WebApp SDK work without extra CORS setup"]
    SameOrigin -->|No| Failure["Platform bridge may fail origin-dependent validations"]
```

**Section sources**
- [apps/client/vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [docs/wiki/build-deployment.md:40-96](../deployment.md#L40-L96)

## Environment Variables Consumed by ServerConfig

Every environment variable consumed by the server is read when `configFromEnv` builds `ServerConfig`. Missing values become empty strings, and missing secrets generally cause the corresponding platform verification to fail rather than crash.

| Variable | Default Used by Code | Primary Consumer | Effect When Missing |
|---|---:|---|---|
| `DB_PATH` | `data/novus.sqlite` | Server startup | Creates or opens an in-process SQLite database relative to the chosen path. |
| `PORT` | `3000` | Server startup | Determines TCP listener port for HTTP and `/ws`. |
| `TG_BOT_TOKEN` | empty string | Telegram signature verification | `verifyTelegram` returns `null` when the bot token is absent. |
| `VK_APP_SECRET` | empty string | VK launch parameter verification | `verifyVk` returns `null` when the application secret is absent. |
| `DESANT_SECRET` | empty string | Desant token builder and verifier | Tokens cannot be verified or issued without it. |
| `SECOND_GAME_URL` | empty string | Desant endpoint response | The returned bridge link stays empty until configured. |
| `NODE_ENV` | unset | Development authentication mode | Production disables developer login unless `ALLOW_DEV_AUTH=1` is set. |
| `ALLOW_DEV_AUTH` | unset | Development authentication mode | Only `1` explicitly enables platform-signature-free development login. |

Two time limits govern identity security:

- `AUTH_MAX_AGE_MS` equals one day. Stale Telegram `auth_date` or VK `vk_ts` timestamps are rejected. This prevents replaying an intercepted login link indefinitely.
- `SESSION_TTL_MS` equals thirty days. After expiration, the session row no longer resolves under the authorization middleware, requiring reauthentication.

```mermaid
flowchart LR
    Env["Process environment"] --> Config["configFromEnv(process.env)"]
    Config --> Auth["Platform verification"]
    Config --> DevAuth["Development auth gate"]
    Auth --> Telegram["verifyTelegram()"]
    Auth --> Vk["verifyVk()"]
    DevAuth --> Identity["authenticate()"]
    Config --> Time["AUTH_MAX_AGE_MS and SESSION_TTL_MS"]
```

**Diagram sources**
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)

**Section sources**
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [docs wiki/configuration-reference.md:217-238](../shared-library/shared-types-and-config.md#L217-L238)
- [docs wiki/build-deployment.md:201-217](../deployment.md#L201-L217)

## Server Startup and Runtime Wiring

Startup begins at `index.ts` and performs five responsibilities in order:

1. Resolve and create the SQLite database parent directory.
2. Open the database and construct an application context with configuration, RNG, timing function, placeholder hub, and token limiter.
3. Optionally log that development authentication is enabled.
4. Create the Express application, attach static content only when `client/dist` exists, start the server, bind `/ws`, initialize the season engine, and schedule the season tick.
5. Attach the running WebSocket hub back into the application context so route handlers can broadcast messages.

SQLite initialization configures WAL journal mode, enables foreign keys, creates all player, ore, structure, enhancer, command, weapon, vein, session, faction, season, and chipwar tables, runs migration compatibility checks, migrates legacy processor data, and seeds faction rows. Creating an invalid parent directory would fail early; however, existing databases without newer columns are extended through compatibility checks rather than replaced.

Static serving is intentionally attached after the JSON body parser and used last in the Express pipeline. The comment inside the startup logic explicitly states the reason: serving the built client together with `/api` and `/ws` keeps the game and its backend on one origin, eliminating CORS requirements for mini-app bridges.

```mermaid
sequenceDiagram
    participant Process as "Node Process"
    participant Index as "index.ts"
    participant Db as "openDb(dbPath)"
    participant App as "createApp(ctx)"
    participant Static as "express.static(dist)"
    participant Wss as "WebSocketServer('/ws)"
    participant Season as "startSeason()"

    Process->>Index: Start with environment
    Index->>Db: mkdirSync(DB_PATH) and openDb()
    Db-->>Index: SQLite connection and schema
    Index->>App: createApp(ctx)
    App-->>Index: Express instance
    Index->>Static: Apply static handler if dist exists
    Index->>Wss: createHub(shared HTTP server)
    Index->>Season: startSeason(ctx.db, Date.now())
    Index->>Index: Schedule runSeasonTick every 30 seconds
    Index->>Index: server.listen(PORT)
```

**Diagram sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

The WebSocket hub shares the same underlying Node HTTP server created around the Express app. Connections are tracked by a `Set`, and broadcasts serialize each message and send it only to sockets still open. This design avoids opening a second network socket purely for real-time events.

The season system starts immediately and repeatedly evaluates the season state every 30 seconds. Each evaluation result is broadcast through the hub, so connected clients receive live updates without polling.

| Component | Configuration or Dependency | Runtime Responsibility |
|---|---|---|
| Database | `DB_PATH` plus `mkdirSync(dirname(dbPath))` | Schema creation, migration checks, and persistence. |
| Authentication | `ServerConfig` | Resolves platform payload to a token and initial player state. |
| Static files | Existing `../../client/dist` | Serves the single-file client bundle. |
| Real-time channel | Shared Node HTTP server plus `/ws` | Broadcasts messages to connected WebSocket clients. |
| Season engine | Database and time functions | Drives Chip Wars state and periodic outcome updates. |

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)

## Platform Detection and Authentication Entry Points

Platform detection happens on the client side in `apps/client/src/platform.ts`, while signature verification and session issuance happen on the server. This separation ensures browser code never holds backend secrets.

The client’s `detect()` function inspects `window.Telegram.WebApp`, URL query parameters beginning with `vk_`, and finally falls back to development mode. Each detected kind carries a stable local `devUid` stored in `localStorage` (with a generated fallback when storage is unavailable) used for nonproduction debugging.

| Detected Environment | Returned Kind | Payload Source | Security Requirement |
|---|---|---|---|
| Telegram WebApp | `tg` | `WebApp.initData` | HMAC signature verification against `TG_BOT_TOKEN`. |
| VK Mini App | `vk` | Full query string starting with `vk_` | HMAC verification against `VK_APP_SECRET`. |
| Anything else | `dev` | Local identifier | Requires `allowDevAuth`, normally `NODE_ENV !== 'production'` or `ALLOW_DEV_AUTH=1`. |

The platform object is handed into `main.ts`, which forwards `kind`, `initData`, `vkParams`, and `devUid` as the authentication body passed to `POST /api/auth`. This keeps the platform discovery result out of the authenticated request fields handled by the server.

Server authentication accepts an `AuthPayload` identifying the platform, optional platform-specific launch data, an optional display name, and a faction. The `authenticate` function maps the payload to an `Identity`, finds or creates the player, validates that the faction is supported, generates a random session token, persists the session row, and returns both the token and the current player state.

Telegram signature validation recomputes an HMAC over sorted key-value pairs after removing the hash field, using a fixed HMAC key derived from `WebAppData` and the bot token. VK validation recomputes an HMAC over `vk_` parameters excluding `sign`, encoding values and comparing with base64url output. Both signatures are compared with constant-time helpers and checked against the maximum age window.

Development authentication has no cryptographic verification. It requires the platform value `dev`, a `devUid`, and an enabled dev-auth flag. Because this bypasses platform signatures, it should never be exposed publicly.

```mermaid
flowchart TD
    Payload["POST /api/auth"] --> Platform{"payload.platform"}
    Platform -->|tg| Tg["verifyTelegram(initData, TG_BOT_TOKEN)"]
    Platform -->|vk| Vk["verifyVk(vkParams, VK_APP_SECRET)"]
    Platform -->|dev| Dev{"ALLOW_DEV_AUTH and devUid present?"}
    Tg --> Identity["Resolve identity"]
    Vk --> Identity
    Dev --> Identity
    Identity --> Lookup["findPlayerId(platform, id)"]
    Lookup --> Exists{"Player exists?"}
    Exists -->|Yes| Token["Generate token and createSession()"]
    Exists -->|No| Faction["Require valid faction and createPlayer()"]
    Faction --> Token
    Token --> Response["Return token, player state, isNew"]
```

**Diagram sources**
- [apps/client/src/platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [apps/server/src/auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)

The `/api/auth` route maps specific error messages to distinct status codes: bad factions return `400`, unauthorized signatures return `401`, and other failures return `500` with minimal detail. Every other `/api` route passes through authorization middleware that parses the `Bearer` header, resolves the token to a player ID, and rejects unauthenticated or expired sessions with `401`.

| Endpoint | Authentication Mode | Purpose |
|---|---|---|
| `POST /api/auth` | None; uses platform launch payload | Verifies identity, creates a player if needed, issues a session token. |
| Other `/api/*` routes | Required `Authorization: Bearer <token>` | Validates active session before executing game actions. |
| `/ws` | Separate connection lifecycle managed by the hub | Provides real-time broadcasts after successful handshake. |
| Static route | None | Serves bundled client assets. |

**Section sources**
- [apps/client/src/platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [apps/client/src/main.ts:97-104](../../../apps/client/src/main.ts#L97-L104)
- [apps/server/src/auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [apps/server/src/app.ts:63-110](../../../apps/server/src/app.ts#L63-L110)
- [docs wiki/authentication-identity.md:88-200](../backend-service/auth-security-rate-limiting.md#L88-L200)

## Session Token Lifecycle and TTL

A session token is a 32-byte cryptographically random hex string stored in the `sessions` table together with the owner's player ID and creation timestamp. Clients persist the token after authentication and attach it with an HTTP bearer header for subsequent requests.

The token itself is opaque: its security depends on randomness, server-side lookup, and the expiration check performed by `playerIdByToken`. Once a token expires, the authorization middleware cannot resolve it to a player and responds with `401 unauthorized`. The client must then repeat `/api/auth`, which preserves the existing player record and only updates the session row.

| Phase | Actor | Behavior |
|---|---|---|
| Creation | Server-side `authenticate` | Generates `randomBytes(32).toString('hex')` and inserts the session row. |
| Attachment | Client API wrapper | Writes `Authorization: Bearer <token>`. |
| Validation | Authorization middleware | Parses bearer token, looks up session, attaches playerId. |
| Expiration | Session lookup function | Rejects tokens older than `SESSION_TTL_MS`. |
| Replay protection | Telegram and VK checks | Reject launch signatures older than `AUTH_MAX_AGE_MS`. |

```mermaid
stateDiagram-v2
    [*] --> Unauthenticated
    Unauthenticated --> Verified : "POST /api/auth succeeds"
    Verified --> Authorized : "Bearer token attached"
    Authorized --> Authorized : "Authenticated game action"
    Authorized --> Expired : "TTL exceeded"
    Verified --> Unauthorized : "Invalid signature"
    Expired --> Unauthenticated : "Re-call /api/auth"
    Unauthorized --> Unauthenticated : "Fix payload or enable dev auth"
    Unauthenticated --> Unauthenticated : "Missing credentials"
```

**Section sources**
- [apps/server/src/auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/app.ts:91-110](../../../apps/server/src/app.ts#L91-L110)
- [docs wiki/authentication-identity.md:200-330](../backend-service/auth-security-rate-limiting.md#L200-L330)

## Second-Game Bridge and DESANT_SECRET

The second-game bridge sends verifiable season results to an external sequel game without placing server secrets in browser code. The bridge module defines a compact token format consisting of two parts separated by a period:

1. A base64url-encoded JSON payload.
2. An HMAC-SHA256 signature over that exact payload.

`makeDesantToken` serializes player identity, faction, rank position, multiplier, season score, contribution, weapons, drill level, enhancers, season identifier, finality flag, and issuance timestamp. It then computes the signature using `DESANT_SECRET` and joins the encoded body with the signature.

`verifyDesantToken` performs the same HMAC computation over the supplied payload and compares signatures with constant-time comparison. Importantly, JSON parsing failure does not throw at the boundary: the verifier returns `null` instead of crashing. This treats corrupted payloads as invalid tokens rather than server failures.

The bridge depends on `DESANT_SECRET` for cryptographic trust and on `SECOND_GAME_URL` for routing metadata. If `DESANT_SECRET` is undefined, signatures cannot be verified or constructed correctly. If `SECOND_GAME_URL` is undefined, the response can return an empty link, leaving the sequel integration inert until the environment is configured.

| Field | Direction | Meaning |
|---|---|---|
| `DESANT_SECRET` | Inbound and outbound | Secret shared between current server and bridge verification boundary. |
| `SECOND_GAME_URL` | Outbound | Sequel game address returned as sequencing metadata. |
| `token` | Outbound | Base64url payload followed by `.signature`. |
| Signature | Verification boundary | HMAC-SHA256 over serialized payload. |

```mermaid
flowchart TD
    Request["GET /api/desant with Bearer token"] --> Auth["Authorization middleware"]
    Auth --> Load["Load player by playerId"]
    Load --> Rank["Read season ranking"]
    Rank --> Make["makeDesantToken(player, rank, season, DESANT_SECRET, now)"]
    Make --> Encode["base64url(JSON) + '.' + HMAC-SHA256(body)"]
    Encode --> Return["Return token and bridge metadata"]
    Return --> Verify["Sequel verifies signature with DESANT_SECRET"]
    Verify --> Valid{"Signature matches?"}
    Valid -->|Yes| Play["Accept season results"]
    Valid -->|No| Reject["Reject malformed or untrusted token"]
```

**Diagram sources**
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [docs wiki/faction-competitive-play/desant-token-bridge.md:140-200](../gameplay-systems/desant-token-and-live-feed.md#L140-L200)

**Section sources**
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [docs wiki/faction-competitive-play/desant-token-bridge.md:1-140](file://docs wiki/faction-competitive-play/desant-token-bridge.md#L1-L140)

## Version Control Strategy Through .gitignore

`.gitignore` distinguishes four categories:

- **Generated artifacts:** `node_modules/`, `dist/`, and `apps/client/dist`.
- **Runtime data:** `*.sqlite`, `apps/server/data`, and end-to-end test screenshots under `apps/server/test/e2e/*.png`.
- **Local machine and tool state:** `.DS_Store`, `.home/`, `.plugin-cache/`, `.superpowers/`, `.archon/`, `.mavis/`, `.tools/`, `.claude/`.
- **Secrets:** `.env`.
- **Skill lock files:** `.skills/`.
- **Artwork intermediates:** `art/raw/` and `art/shots/`.

Deliverable prototypes under `deliverables/` remain in version control because they represent committed UI baselines rather than transient build outputs. The repository root build scripts depend on workspace declarations and test/dev tool versions, but dependency trees themselves stay out of source control.

This strategy has a direct deployment implication: anyone deploying the project must install dependencies separately and rebuild the client before starting the server, because `dist` is ignored. Conversely, database files must not be deployed by copying from another machine unless ownership, permissions, and WAL state are consistent with the target runtime.

| Category | Ignored Pattern | Reason |
|---|---|---|
| Dependencies | `node_modules/` | Large, reproducible from lockfiles. |
| Client build | `apps/client/dist` and `dist/` | Rebuilt per deployment target. |
| Database | `*.sqlite` and `apps/server/data` | Per-machine persistent state. |
| Secrets | `.env` | Never commit tokens or secrets. |
| Artifacts | Screenshots, raw art, shots | Generated outputs outside delivered prototypes. |
| Tool/editor state | `.DS_Store`, `.superpowers/`, `.archon/`, `.mavis/`, `.tools/`, `.claude/` | Nonportable editor and tool state. |
| Skill ecosystem | `.skills/` | Managed skill registry, regenerated from the skill lockfile. |

**Section sources**
- [.gitignore:1-18](../../../.gitignore#L1-L18)
- [package.json:1-27](../../../package.json#L1-L27)

## .env Skeleton and Release Checklist

Use the following skeleton as the authoritative template for production secrets. Do not commit it; write it into the host environment, process supervisor, or container orchestration secrets store instead.

| Variable | Example Value | Notes |
|---|---|---|
| `PORT` | `443` or `8443` | Choose a port handled by your TLS terminator. |
| `DB_PATH` | `/var/lib/novus/novus.sqlite` | Ensure the directory exists and is writable by the runtime user. |
| `NODE_ENV` | `production` | Disables developer authentication by default. |
| `ALLOW_DEV_AUTH` | unset | Leave unset in production unless explicit local testing requires it. |
| `TG_BOT_TOKEN` | Long Telegram bot token string | Required for Telegram WebApp login. |
| `VK_APP_SECRET` | VK application secret string | Required for VK Mini App login. |
| `DESANT_SECRET` | Strong secret string | Used to sign and verify desant bridge tokens. |
| `SECOND_GAME_URL` | `https://second.novus.example.com/season-results` | Keep empty until the sequel game is reachable. |

Before release, verify the following checklist:

| Check | Expected Result | Command or Observation |
|---|---|---|
| SQLite database path | Parent directory exists | `mkdir -p "$(dirname "$DB_PATH")"` and server can open the file. |
| PORT availability | No process owns the port | Confirm absence of another service on the chosen port. |
| Client bundle exists | Static handler is attached | `test -d apps/client/dist` before `start`. |
| Single-file output | One HTML entry with embedded assets | Inspect `dist/index.html` after `npm run build`. |
| TLS termination | HTTPS reaches the process | Port is bound behind a reverse proxy or native HTTPS server. |
| TG_BOT_TOKEN present | Telegram login succeeds | Signature verification should not return null. |
| VK_APP_SECRET present | VK Mini App login succeeds | Launch parameter signature should not be rejected. |
| DESANT_SECRET present | Bridge token verifies | Sequel game receives a valid `body.signature` token. |
| SECOND_GAME_URL present | Sequel address is returned | If unused, keep empty rather than pointing at an internal-only URL. |
| NODE_ENV set | Developer auth disabled | Login fails cleanly when dev UID and platform signatures are missing. |
| WS listens | `/ws` upgrades succeed | Browser debugger should show a WebSocket connection. |
| DB persists across restarts | Player state survives | Confirm SQLite file is not deleted or moved between runs. |

```mermaid
flowchart TD
    Pre["Repository checkout"] --> Install["Install dependencies"]
    Install --> Build["npm run build"]
    Build --> Dist{"apps/client/dist exists?"}
    Dist -->|No| Fail["Do not deploy: static handler skipped"]
    Dist -->|Yes| Prepare["Prepare DB_PATH, PORT, secrets"]
    Prepare --> Start["Start server in non-watch mode"]
    Start --> Health["Verify HTTP, API auth, and /ws"]
    Health --> Ready["Service ready behind TLS terminator"]
```

**Section sources**
- [package.json:8-12](../../../package.json#L8-L12)
- [docs wiki/build-deployment.md:60-96](../deployment.md#L60-L96)
- [docs wiki/configuration-reference.md:217-238](file://docs wiki/configuration-reference.md#L217-L238)
- [docs wiki/authentication-identity.md:330-410](file://docs wiki/authentication-identity.md#L330-L410)

## Troubleshooting Misconfiguration

### Wrong Origin Causes Authentication Failures

If the client is served from a different origin than `/api` or `/ws`, VK Mini App and Telegram WebApp bridges may reject cross-origin access. Symptoms include successful HTML loading, failed WebSocket upgrades, blocked API calls, or platform bridges reporting launch-origin mismatches.

Resolution steps:

1. Confirm the browser loaded `index.html` from the expected HTTPS domain.
2. Confirm `/api/auth` was called against the same origin.
3. Remove custom CORS proxies meant for unrelated origins.
4. Ensure Vite's development proxy is only used locally; production should serve both the static bundle and API from one Node process.
5. If development authentication appears to work unexpectedly, check whether `NODE_ENV` is unset or `ALLOW_DEV_AUTH=1` is present.

### Missing DB_PATH Creates Empty or Unexpected Databases

The server creates the parent directory of `DB_PATH` recursively and opens the database immediately. If the path points to a writable temporary location, a new database can appear silently. Conversely, if the runtime lacks write permission, startup fails before the server logs the familiar listen message.

Common causes:

- Default `data/novus.sqlite` created in the wrong working directory.
- Container filesystem not writable at the selected path.
- Database replaced or truncated between deployments.
- Memory-only `:memory:` database used unintentionally, causing state loss across restarts.

Recommended remediation:

- Pass an absolute path under a persistent volume.
- Back up `*.sqlite` and its write-ahead logs before replacement.
- Verify the table schema exists by connecting to the configured file.
- Never treat an empty database as a fresh installation without checking whether files were relocated.

### Secrets Not Propagated Into Container Environments

Empty environment variables produce empty configuration values, which manifest as silent platform rejection rather than informative startup failures:

- Missing `TG_BOT_TOKEN` → `verifyTelegram` returns `null`, producing `401 unauthorized`.
- Missing `VK_APP_SECRET` → `verifyVk` returns `null`, producing `401 unauthorized`.
- Missing `DESANT_SECRET` → desant bridge token signing or verification cannot complete.
- Missing `SECOND_GAME_URL` → sequel redirect metadata remains empty.
- Enabled `ALLOW_DEV_AUTH` → developers can bypass platform signatures, creating unexpected public access if accidentally deployed.

Resolution order:

1. Compare the running environment against the `.env` skeleton above.
2. Inspect the actual process environment from within the container.
3. Add secrets through the orchestrator's secret manager or compose/secrets configuration.
4. Restart the service after secret changes; configuration is read at startup.
5. Disable developer authentication for all public environments except isolated testing.

| Symptom | Likely Cause | First Fix |
|---|---|---|
| Platform login returns 401 | Missing platform secret | Set `TG_BOT_TOKEN` or `VK_APP_SECRET`. |
| Sequel receives no usable token | Missing `DESANT_SECRET` | Supply and rotate the secret safely. |
| Sequel has no redirect URL | Missing `SECOND_GAME_URL` | Provide the deployed sequent endpoint. |
| Login succeeds with `platform: dev` | `NODE_ENV` unset or `ALLOW_DEV_AUTH=1` | Set `NODE_ENV=production`. |
| Static route returns nothing | Missing `apps/client/dist` | Run `npm run build` before release. |
| New empty database after restart | Incorrect `DB_PATH` or ephemeral storage | Use a persistent path. |
| `/ws` never connects | PORT misconfigured, TLS termination not passed, or hub binding failed | Verify port, forward upgrade headers, and confirm the server prints the listen line. |

**Section sources**
- [apps/server/src/auth.ts:1-104](../../../apps/server/src/auth.ts#L1-L104)
- [apps/server/src/config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [apps/server/src/desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [docs wiki/build-deployment.md:180-238](file://docs wiki/build-deployment.md#L180-L238)

## Conclusion

Novus-9's deployment model is shaped by three tightly coupled constraints:

- The client must load from the same origin as `/api` and `/ws`, enforced by a relative Vite base and a single-file build.
- The server reads environment variables eagerly through `ServerConfig`, where missing secrets become empty values and block platform authentication quietly.
- Authentication is one-shot and session-based: platform signatures establish identity, a randomized session token authenticates later requests, and time-based TTLs protect both launch links and active sessions.

For reliable production operation, treat the build artifact, database path, platform secrets, desant secret, second-game URL, and development authentication switch as a single deployment unit. Validate the built client directory, free port, WebSocket listener, database integrity, and secret propagation before enabling public traffic. This approach keeps VK Mini Apps and Telegram WebApp bridges functional, keeps secrets out of client bundles, and makes configuration mistakes observable through predictable HTTP status codes rather than ambiguous runtime crashes.