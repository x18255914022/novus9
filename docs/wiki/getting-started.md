---
title: "Getting Started & Developer Setup"
source: qoder-repowiki
slug: "getting-started"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Getting Started & Developer Setup

<cite>
**Referenced Files in This Document**
- [package.json](../../package.json)
- [vitest.config.ts](../../vitest.config.ts)
- [shared/package.json](../../shared/package.json)
- [apps/server/package.json](../../apps/server/package.json)
- [apps/client/package.json](../../apps/client/package.json)
- [apps/client/vite.config.ts](../../apps/client/vite.config.ts)
- [apps/server/src/index.ts](../../apps/server/src/index.ts)
- [apps/server/src/config.ts](../../apps/server/src/config.ts)
- [apps/server/test/e2e/smoke.mjs](../../apps/server/test/e2e/smoke.mjs)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Prerequisites and Toolchain](#prerequisites-and-toolchain)
3. [Workspace Layout](#workspace-layout)
4. [Installing Dependencies](#installing-dependencies)
5. [Running the Development Servers](#running-the-development-servers)
6. [Building the Client](#building-the-client)
7. [Running Tests](#running-tests)
8. [End-to-End Verification Workflow](#end-to-end-verification-workflow)
9. [Common Platform Caveats](#common-platform-caveats)
10. [Next Troubleshooting Steps](#next-troubleshooting-steps)

## Introduction

Novus-9 is a vertical-screen idle mining mini-game. A player taps an asteroid vein to collect ore, progresses through drills and upgrades, and participates in faction-based seasonal activity. The backend tracks shared state, while the browser client renders the game and submits tap batches.

The repository uses one npm workspace root with three packages:

| Workspace | Identifier | Role during development |
|---|---|---|
| `shared` | `@novus/shared` | Types, deterministic random-number generator, balance configuration, simulation rules, and command definitions used by both sides |
| `apps/server` | `@novus/server` | Express API, SQLite persistence, WebSocket event hub, platform authentication, rate limiting, and season/chip-war scheduling |
| `apps/client` | `@novus/client` | Phaser 3 mine scene, DOM-based HUD, session store, API and WebSocket calls, plus Vite development and build tooling |

Because the client ships as a single HTML file, the production server can serve both the application assets and the `/api` endpoints from one Origin. That design avoids cross-origin issues inside VK Mini Apps and Telegram WebApp environments while keeping local development straightforward.

## Prerequisites and Toolchain

Before installing dependencies, make sure your machine has Node.js available.

- **Use Node.js 22.** The native bindings for the SQLite backend are built against this version. Other versions frequently fail to install or run those bindings.
- **Use npm from the same Node installation.** All scripts in this guide assume that the current `npm`, `node`, and workspace resolver belong together.
- **Run commands from the repository root.** Workspaces do not manage each other automatically; every dependency installation should begin at `novus9`.

No global package installations are required for normal development. Scripts call Vite, Vitest, TypeScript execution, Playwright, and the project entry points through the workspace resolver.

A minimal verification that your environment is ready is running the test command after dependencies are installed. If that fails because of missing modules or incompatible binaries, correct the Node version or reinstall from the root before continuing.

## Workspace Layout

The root manifest declares the workspaces and the developer commands newcomers should use instead of invoking subproject commands manually.

```mermaid
graph TB
    Root["Repository Root<br/>workspaces + dev scripts"] --> Shared["@novus/shared"]
    Root --> Server["@novus/server"]
    Root --> Client["@novus/client"]
    Client -->|"imports during build and tests"| Shared
    Server -->|"imports during runtime and tests"| Shared
```

**Diagram sources**
- [package.json:1-27](../../package.json#L1-L27)
- [shared/package.json:1-7](../../shared/package.json#L1-L7)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)

| Command | Workspace | Behavior |
|---|---|---|
| `npm run dev:server` | `@novus/server` | Runs the Express application with TypeScript watch mode (`tsx watch`) |
| `npm run dev:client` | `@novus/client` | Starts Vite and proxies API and WebSocket requests to the server |
| `npm run build` | `@novus/client` | Builds the single-file browser bundle using `vite-plugin-singlefile` |
| `npm test` | Root (Vitest) | Runs all TypeScript unit tests across `shared`, server, and client |
| `npm run e2e` | Root | Executes the Playwright smoke test defined in `apps/server/test/e2e/smoke.mjs` |

The Vite alias for `@novus/shared` points directly at the workspace TypeScript index. That means edits to shared types and simulation rules are validated consistently by both Vitest and the client build.

## Installing Dependencies

Install once from the repository root. Do not run separate installs inside `shared`, `apps/server`, or `apps/client`.

```bash
npm install
```

This prepares:

- Vitest, Playwright, tsx, TypeScript, and type declarations at the root workspace.
- Express, WebSocket support, SQLite bindings, and server-side utilities in `apps/server`.
- Vite, single-file bundling, Phaser, and client utilities in `apps/client`.
- The shared package so both other packages can import it.

If installation reports missing native module binaries, verify that Node.js is version 22 and reinstall from the repository root.

The root manifest also allows native prebuild and compilation scripts for two dependencies. Those entries let npm execute background build steps needed by `better-sqlite3` and `esbuild`:

- `better-sqlite3` is a native SQLite binding consumed by the server.
- `esbuild` is used by the client build pipeline.

If these permission settings are removed, dependency restoration may succeed while runtime native startup fails. Keep them when you later update those specific dependency versions.

## Running the Development Servers

Novus-9 normally runs two independent processes during development.

### Start the backend first

Start the server with the workspace script:

```bash
npm run dev:server
```

By default, this runs TypeScript in watch mode and opens the Express HTTP endpoint at port `3000`. The server:

- Reads the database path from `DB_PATH` or falls back to a SQLite file under `data/`.
- Loads server configuration from environment variables.
- Creates a rate limiter for tapping.
- Serves the compiled client directory only if it exists.
- Starts the season ticker and broadcasts periodic events over WebSocket.

You can override ports and storage by adjusting environment variables before launching the process. For example, set `PORT` to use another HTTP port and `DB_PATH` to isolate test data.

### Start the frontend next

Open a second terminal and start Vite:

```bash
npm run dev:client
```

The client development server listens on `http://localhost:5173` and forwards `/api` and `/ws` to `http://localhost:3000`. Open that URL in a browser to see the bootstrap screen.

If the browser shows no game content, check that the server is running and that the page origin matches what your proxy or target expects. During pure development the server only serves static files from its configured `dist`; the initial page is therefore loaded by Vite unless a prior build is present.

For a single-Origin experience similar to deployment, build the client and let the server serve both assets and routes.

## Building the Client

Build the standalone bundle into the client artifact directory:

```bash
npm run build
```

Vite creates a single HTML output containing the compiled client code. This is important for deployed platforms, because:

- An HTML entry simplifies distribution inside WebView-based containers.
- No extra JavaScript loader step is required before executing gameplay logic.
- A matching Origin with the backend removes most cross-origin header requirements in supported app shells.

Production behavior changes slightly from development: when the compiled bundle exists alongside the server, the Express application loads that directory as static content and serves it from the same hostname and scheme as `/api`. This keeps the original application and API under one origin.

Use `npm run preview` only if you need to inspect the built output without deploying it elsewhere. It does not replace the full integration test flow described below.

## Running Tests

Unit testing is centralized through Vitest and configured from the repository root.

Run all tests with:

```bash
npm test
```

The configuration collects three test folders:

- `shared/test`
- `apps/server/test`
- `apps/client/test`

All tests run in Node's simulated environment and share the same `@novus/shared` alias. That ensures shared simulation rules are exercised by shared logic, server-side logic, and client-side logic in one invocation.

Important distinction:

- `npm test` executes Vitest unit tests.
- `npm run e2e` executes a Playwright smoke test that launches a real Chromium instance against a temporary server and client build.

Do not confuse the two when reporting failures. A passing Vitest suite confirms rule and helper correctness, while the end-to-end suite confirms that authentication, database operations, UI rendering, tapping, quota updates, and viewport handling survive a real request cycle.

## End-to-End Verification Workflow

This section describes one complete manual workflow: authenticate, then submit a tap batch, then verify that the backend changed the recorded state.

### Step 1 — Clean previous test data

E2E state is written to an explicit SQLite file rather than memory. If you have run the automated smoke test previously, remove its artifacts so the next cycle starts fresh. Remove the test database file along with WAL and shared-memory variants produced by SQLite.

This matters because many verification steps assume a clean player fixture and a known-quota starting condition.

### Step 2 — Build the client bundle

The E2E launcher requires a packaged client:

```bash
npm run build
```

### Step 3 — Start the test server

The automated smoke runner spawns its own server, disables platform signature validation, selects a temporary port, and clears the test database before asserting results. You usually do not need to invoke that process yourself unless you are debugging it.

For a quick manual check, you may instead run the server directly:

```bash
npm run dev:server
```

Then set:

| Variable | Value | Effect |
|---|---|---|
| `ALLOW_DEV_AUTH` | `1` | Enables anonymous developer login for local verification |
| `DB_PATH` | Any writable SQLite file path | Isolates manual or repeated e2e runs from production data |
| `PORT` | Preferred HTTP port, such as `3999` | Avoids conflicts when the automation runner already uses port `3000` |

Do not leave development auth enabled permanently. Production servers reject anonymous payloads regardless of this setting when proper environment variables indicate a production deployment.

### Step 4 — Open the client locally

Navigate to the address where Vite is listening, or serve the built client through the backend if you want one Origin. For example:

- Development client: `http://localhost:5173`
- Directly served built client: `http://localhost:3999`

Click the button that enters the mining scene. After navigation succeeds and quota rows appear, the mine canvas is exposed and taps can be delivered.

### Step 5 — Authenticate without a real platform payload

In local developer mode, authentication accepts the simulated development identity. This lets smoke workflows proceed without constructing Telegram or VK signatures. In production, only signed payloads from registered platform metadata will succeed.

If authentication returns `401 unauthorized`, check whether:

- `ALLOW_DEV_AUTH` is set correctly during local execution.
- The request contains expected platform fields.
- The client is talking to the server process that actually started your authenticated context.
- The session timestamp is still within the accepted window for signed payloads.

### Step 6 — Issue taps

After entering the mine, click the central vein repeatedly. The client batches taps before sending them to the backend. Allow about one second for the automatic flush, or wait until the HUD reflects the submitted amount.

The automation routine clicks roughly twelve times, waits for the flush window, reloads the page, and compares quotas before and after the reload. Reloading is deliberate: optimistic local updates are discarded, so the displayed values must come from persisted server state.

### Step 7 — Confirm the result

Confirm that:

- The quota panel still displays all five color rows.
- Mined counts increased after the batch.
- The page reloaded successfully.
- The game did not crash or lose vein layout positioning beneath the HUD.
- Navigating to the base panel works afterward.

If tapped ore does not appear, the most likely causes are:

- The backend was not reachable.
- Authentication returned 401 before taps were sent.
- The client and server origins differ and API forwarding failed.
- SQLite could not write to the configured database path.
- Rate limits blocked the rapid tap sequence.

## Common Platform Caveats

### Native builds

`better-sqlite3` compiles a native SQLite binary and relies on a compatible Node.js ABI. Using Node.js 22 reduces the chance of system compiler problems; changing Node versions later often requires removing the existing node tree and reinstalling.

The root `allowScripts` block explicitly permits post-install processing for two native-adjacent dependencies:

- `better-sqlite3`
- `esbuild`

Removing or altering that map can prevent either the server or the client build from completing correctly. Treat it as part of the Node toolchain contract rather than optional manifest noise.

### Same-origin client and API

The production-style deployment serves the single HTML bundle and the API from one host. This matches constraints enforced by some hosted mini-app platforms and avoids requiring the client to guess an absolute API URL.

Local development uses a different shape: Vite hosts the HTML while proxying API and WebSocket URLs to the server. Both patterns require the corresponding backend process to be running for gameplay features beyond the boot screen.

### Authentication model

Local development supports a simple developer identity when enabled. Production mode rejects anonymous attempts to `/api/auth` and validates incoming platform credentials according to server configuration. Signed session parameters are rejected outside their age window even when valid tokens are supplied.

Keep secrets out of logs. Tokens, bot identifiers, application secrets, and generated session information should never be committed.

### Test lifecycle

The automated smoke test manages its own server lifecycle, temporary port, database file, and Chromium viewports. Its readiness check deliberately asserts the exact unauthorized response format from a fresh session. Do not reuse that port with a long-lived server, or stop any leftover process before rerunning the suite.

## Next Troubleshooting Steps

If the stack still does not start after following this guide, continue with the dedicated troubleshooting document. It covers environment variable resolution, port conflicts, authorization details, SQLite recovery, rate-limit diagnostics, and failure summaries organized by category.

Begin by checking:

- Your Node version matches the native expectation.
- Dependencies were installed from the repository root.
- `ALLOW_DEV_AUTH` is present when you intentionally skip platform signatures.
- Port `3000` or whichever custom port is in use is free.
- The Vite proxy target matches the running server address.
- The test database path is writable before running e2e scenarios.

Once environment and workspace setup are confirmed, move to the authentication and database sections of the troubleshooting guide.