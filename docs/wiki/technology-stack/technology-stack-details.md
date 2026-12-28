---
title: "Technology Stack Details"
source: qoder-repowiki
slug: "technology-stack-details"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "technology-stack"
---
# Technology Stack Details

<cite>
**Referenced Files in This Document**
- [package.json](../../../package.json)
- [tsconfig.base.json](../../../tsconfig.base.json)
- [vitest.config.ts](../../../vitest.config.ts)
- [shared/package.json](../../../shared/package.json)
- [apps/client/package.json](../../../apps/client/package.json)
- [apps/server/package.json](../../../apps/server/package.json)
- [apps/client/tsconfig.json](../../../apps/client/tsconfig.json)
- [apps/server/tsconfig.json](../../../apps/server/tsconfig.json)
- [shared/tsconfig.json](../../../shared/tsconfig.json)
- [apps/client/vite.config.ts](../../../apps/client/vite.config.ts)
- [apps/server/src/index.ts](../../../apps/server/src/index.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Workspace Layout and npm Workspaces](#workspace-layout-and-npm-workspaces)
3. [Runtime and Developer Dependencies by Package](#runtime-and-developer-dependencies-by-package)
4. [Shared Type and Tooling Roots](#shared-type-and-tooling-roots)
5. [TypeScript Configuration Baseline](#typescript-configuration-baseline)
6. [Client Build Pipeline](#client-build-pipeline)
7. [Server Runtime Dependencies](#server-runtime-dependencies)
8. [Test Toolchain](#test-toolchain)
9. [Version Compatibility Matrix](#version-compatibility-matrix)
10. [Developer Scripts Reference](#developer-scripts-reference)
11. [Troubleshooting the Toolchain](#troubleshooting-the-toolchain)

## Introduction
This document is a focused reference for Novus-9's technology stack. It enumerates every runtime and developer dependency across the three npm workspaces (`@novus/shared`, `@novus/server`, `@novus/client`), explains what each package is used for, why it was chosen, and exactly which package consumes it. It also documents the shared TypeScript compiler baseline, the Node.js version implied by the installed type declarations, and the concrete scripts you can run from the repository root to install, develop, build, test, and smoke-test the whole toolchain.

The layout is intentionally flat on purpose: the browser game depends only on Phaser and the shared simulation package; the server depends on Express, the WebSocket library, `better-sqlite3`, and the same shared package; and all workspaces inherit TypeScript settings from one base so language features stay consistent regardless of where the code lives.

## Workspace Layout and npm Workspaces
Novus-9 uses an npm workspace declared once at the repository root. The root manifest lists three child packages and forwards convenience commands to them rather than duplicating toolchain copies.

```mermaid
graph TB
  Root["novus root<br/>npm workspaces"]
  Shared["@novus/shared<br/>types + simulation"]
  Client["@novus/client<br/>Vite + Phaser + TypeScript"]
  Server["@novus/server<br/>Node + Express + better-sqlite3 + ws"]

  Root -->|"workspaces"| Shared
  Root -->|"workspaces"| Client
  Root -->|"workspaces"| Server
  Client -->|"import |@novus/shared|"<br/>"ESM TS source"| Shared
  Server -->|"import @novus/shared"| Shared
```

**Diagram sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

| Workspace | Declared In | Role | Declares `@novus/shared` |
|---|---|---|---|
| `shared` | [shared/package.json](../../../shared/package.json) | Shared types, numeric config constants, and reusable simulation logic | No — it *is* the dependency |
| `@novus/client` | [apps/client/package.json](../../../apps/client/package.json) | Browser game rendered by Phaser, built by Vite into a single HTML file | Yes |
| `@novus/server` | [apps/server/package.json](../../../apps/server/package.json) | HTTP API, WebSocket broadcast hub, SQLite persistence | Yes |

All three packages use `"type": "module"`, so the entire codebase imports with ESM `import` syntax and `.ts` files are compiled in place by the tools that understand TS natively (Vite, `tsx`, and Vitest). The `shared` package exposes itself through a JSON `exports` map pointing at the TypeScript entry point, which is how `apps/client` and `apps/server` resolve bare module specifiers such as `@novus/shared`.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)

## Runtime and Developer Dependencies by Package

### Root workspace (`novus`)
The root manifest owns the toolchain that operates across workspaces: TypeScript, Vitest, Playwright, and `tsx`. It has **no production dependencies**, which keeps `node_modules` predictable.

| Package | Kind | Version | Used By | Purpose | Why This Choice |
|---|---|---|---|---|---|
| `typescript` | devDependency | `^5.9.0` | Root + all workspaces (via configs) | Language feature support consumed by Vite, `tsx`, and Vitest | Matches the `ESNext` module policy and is compatible with `Bundler` resolution |
| `@types/node` | devDependency | `^22.10.0` | Root (consumed transitively by `tsx`, `vite`, Vitest) | Declarations for the Node.js environment | Anchors the assumed Node major version to 22 |
| `vitest` | devDependency | `^3.0.0` | Root script `npm run test` | Test runner invoked from the workspace root | Unified command across all three workspaces through one alias and one `include` glob pattern |
| `playwright` | devDependency | `^1.66.0` | Root script `npm run e2e` | Headless Chromium used by the smoke script | Validates the full round trip from DOM interaction to SQLite with a real browser |
| `tsx` | devDependency | `^4.19.0` | Root scripts `dev:server` and `dev:client` when started through them | Runs `.ts`/`.mjs` files directly without a pre-compiled artifact | Lets both interactive development and the E2E launcher invoke TypeScript sources |

Additionally, the root declares `allowScripts` entries for `better-sqlite3@11.10.0` and `esbuild@0.28.2`, opting in to their post-install hooks. These two packages ship native C/C++ or prebuilt binaries, so npm requires explicit permission to run their install steps on platforms where script execution is blocked by default. Note that the versions recorded here are the **resolved** versions pulled by the workspace, while `apps/server/package.json` pins `better-sqlite3` to `^11.7.0` — the caret range permits any compatible release, so the resolved variant may differ between machines. Always reinstall after switching Node majors because `better-sqlite3` binds to the active ABI.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)

### Shared workspace (`@novus/shared`)
The shared package has **zero runtime dependencies** and no `devDependencies` block at all. It exports only the TypeScript entry path, which makes it cheap to import everywhere and impossible for consumers to pull in platform-specific binaries.

| Package | Kind | Version | Purpose |
|---|---|---|---|
| `@novus/shared` itself | — | `0.1.0` | `name`, `private`, `type: "module"` |
| `exports: { ".": "./src/index.ts" }` | publish map | — | ESM-style bare-module resolution for consumers |

Because nothing else is listed, `npm install --frozen-lockfile` under this package resolves nothing beyond its own metadata. That is deliberate: shared types and simulation helpers are pure JavaScript at runtime and must not introduce side effects or native compilation.

**Section sources**
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

### Client workspace (`@novus/client`)
The client adds the game renderer and the build pipeline. It declares `phaser` as a runtime dependency and both Vite plugins as development-only dependencies, meaning the shipped `dist/` bundle contains everything the player needs without the bundler.

| Package | Kind | Version | Purpose |
|---|---|---|---|
| `@novus/shared` | dependency | `*` | Types, simulation constants (for example `TAP_RATE_LIMIT`), and RNG helpers imported by the game engine |
| `phaser` | dependency | `^3.87.0` | Canvas/WebGL renderer, scene graph, input handling, and asset loading for the tile-based strategy game |
| `vite` | devDependency | `^8.0.0` | Development server and incremental ESM bundler |
| `vite-plugin-singlefile` | devDependency | `^2.3.0` | Inline all generated assets into one deployable `index.html` during `vite build` |

A wildcard `*` for `@novus/shared` is used instead of a caret range because both packages are always published or used together from the same tree.

**Section sources**
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)

### Server workspace (`@novus/server`)
The server layer owns the network surface. Its runtime dependencies are the shared types plus the HTTP framework, the WebSocket transport, and the embedded database driver.

| Package | Kind | Version | Purpose |
|---|---|---|---|
| `@novus/shared` | dependency | `*` | Simulation constants such as `mulberry32` seeders and `TAP_RATE_LIMIT` consumed by the limiter and season tick loop |
| `better-sqlite3` | dependency | `^11.7.0` | Synchronous SQLite access behind a prepared-statement cache used by request handlers and the season tick |
| `express` | dependency | `^4.21.2` | HTTP router and middleware driving `/api` routes and static serving of the built client |
| `ws` | dependency | `^8.18.0` | WebSocket server attached to the same HTTP server for the real-time broadcast hub |
| `supertest` | devDependency | `^7.0.0` | HTTP integration helper firing real requests against the Express application from tests |
| `@types/better-sqlite3` | devDependency | `^7.6.12` | Type declarations for the synchronous DB driver |
| `@types/express` | devDependency | `^4.17.21` | Type declarations for the Express app and request context |
| `@types/supertest` | devDependency | `^6.0.2` | Overloads `supertest` assertions and response shape |
| `@types/ws` | devDependency | `^8.5.13` | Declaration types for the socket event model |

The entry point (`apps/server/src/index.ts`) shows the actual consumption pattern: it imports `mulberry32` and `TAP_RATE_LIMIT` from `@novus/shared`, wraps Express in `createApp(ctx)` with the shared context object, attaches the hub via `createHub(server)`, seeds `data/novus.sqlite` when absent, and runs a 30-second interval that drives season ticks through the same hub.

**Section sources**
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Shared Type and Tooling Roots
Three root-level manifests coordinate tool behaviour across every workspace, and they are consulted by `npm run test`, the per-workspace `dev` scripts, and the `e2e` launcher.

| File | Role | Important Settings |
|---|---|---|
| [package.json](../../../package.json) | Root workspace, scripts, toolchain, native-script allowlist | `workspaces`, `test`, `dev:server`, `dev:client`, `build`, `e2e`; `allowScripts` for `better-sqlite3` and `esbuild` |
| [tsconfig.base.json](../../../tsconfig.base.json) | Base compiler options inherited by every package | `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "Bundler"`, `strict`, `esModuleInterop`, `resolveJsonModule`, `types: ["node"]` |
| [vitest.config.ts](../../../vitest.config.ts) | Single test invocation across workspaces | Alias `@novus/shared` → `./shared/src/index.ts`; `include` globs over `shared/test`, `apps/server/test`, and `apps/client/test`; `environment: "node"` |

The Vitest configuration is notable because it points the `@novus/shared` alias at the TypeScript source file directly. That means tests execute against `.ts` files without an intermediate build step, so adding a new symbol to the shared package is visible to `apps/server/test` and `apps/client/test` immediately.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [tsconfig.base.json:1-12](../../../tsconfig.base.json#L1-L12)
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)

## TypeScript Configuration Baseline
Every package extends `tsconfig.base.json` and overrides only what differs for its environment.

| Setting | Shared value | Per-package override | Rationale |
|---|---|---|---|
| `target` | `ES2022` | none — unchanged | Modern runtime target for the shared module and server |
| `module` | `ESNext` | none — unchanged | Lets Vite, `tsx`, and Vitest apply their own transformation rules |
| `moduleResolution` | `Bundler` | none — unchanged | Required for bare specifier resolution such as `@novus/shared` without a separate resolver |
| `strict` | `true` | none — inherited | Uniform strictness guarantees across all workspaces |
| `skipLibCheck` | `true` | none — inherited | Speeds up checks against large type declarations (Phaser, Express, node typings) |
| `esModuleInterop` | `true` | none — inherited | Permits default imports of CommonJS-style modules such as `express` and `better-sqlite3` |
| `resolveJsonModule` | `true` | none — inherited | Allows `import`-ing JSON resource arrays directly |
| `types` | `["node"]` | Client overrides to `[]` | Prevents Node globals from leaking into browser code checked by the client |
| `lib` | inherited from Node defaults | Client adds `ES2022`, `DOM`, `DOM.Iterable` | Gives browser symbols (`window`, `document`, `Element`) type coverage in the canvas-rendering layer |
| `noEmit` | none | All three packages set it | This repository never ships `.js`; consumers compile with their own toolchain (`vite build`, `tsx`, or `tsc` if invoked) |
| `include` | none | `src` / `src`+`test` per package | Controls what each `tsc -p` check covers independently |

Practical consequence: adding a DOM global to the client requires no change to the base file, and removing it does not break the server. Conversely, adding a purely Node global should be added to the base so clients cannot accidentally consume it.

```mermaid
flowchart LR
  Base["tsconfig.base.json"]
  SharedCfg["shared/tsconfig.json<br/>noEmit + include src,test"]
  ClientCfg["apps/client/tsconfig.json<br/>noEmit + lib DOM + types [] + include src"]
  ServerCfg["apps/server/tsconfig.json<br/>noEmit + include src,test"]

  Base --> SharedCfg
  Base --> ClientCfg
  Base --> ServerCfg
```

**Diagram sources**
- [tsconfig.base.json:1-12](../../../tsconfig.base.json#L1-L12)
- [shared/tsconfig.json:1-5](../../../shared/tsconfig.json#L1-L5)
- [apps/client/tsconfig.json:1-5](../../../apps/client/tsconfig.json#L1-L5)
- [apps/server/tsconfig.json:1-5](../../../apps/server/tsconfig.json#L1-L5)

**Section sources**
- [tsconfig.base.json:1-12](../../../tsconfig.base.json#L1-L12)
- [shared/tsconfig.json:1-5](../../../shared/tsconfig.json#L1-L5)
- [apps/client/tsconfig.json:1-5](../../../apps/client/tsconfig.json#L1-L5)
- [apps/server/tsconfig.json:1-5](../../../apps/server/tsconfig.json#L1-L5)

## Client Build Pipeline
`apps/client/package.json` wires `dev`, `build`, and `preview` to Vite commands. Production output goes into `dist/` and is served statically by the server process relative to itself, which removes CORS requirements between the HTML document and the `/api` backend.

`apps/client/vite.config.ts` defines four things:

| Option | Value | Effect |
|---|---|---|
| `base` | `'./'` | Generates asset URLs relative to the single HTML file rather than an absolute site root |
| `plugins` | `[viteSingleFile()]` | Inlines JS chunks and referenced assets into the output `index.html` |
| `build.target` | `'es2020'` | Targets modern browsers while leaving a small gap from the TypeScript `ES2022` target, so older environments get transformed |
| `build.chunkSizeWarningLimit` | `4000` | Raises the chunk-warning threshold from 500 KB to 4 MB so Phaser and embedded sprites trigger no noise |
| `server.proxy` | `/api` → `http://localhost:3000`, `/ws` → `ws://localhost:3000` with `ws: true` | Forwarding API calls to the running backend without configuring CORS during development |

The `base: './'` option is significant when pairing the plugin with `vite-plugin-singlefile`: since the output is one self-contained file, every emitted URL must be relative to that file rather than the directory above it.

**Section sources**
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/client/vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)

## Server Runtime Dependencies
`apps/server/package.json` declares four runtime dependencies that together form the deployment footprint outside the generated client dist.

| Dependency | Consumed By | Usage Pattern |
|---|---|---|
| `@novus/shared` | `src/index.ts`, `src/config.ts`, `src/limiter.ts` (and others) | Imports constants and utilities such as `mulberry32` and `TAP_RATE_LIMIT` |
| `better-sqlite3` | `src/db.ts` (through `openDb(dbPath)`) | Synchronous open and statement preparation against `data/novus.sqlite`; WAL mode lets readers coexist with writer-only background ticks |
| `express` | `src/index.ts` (`createServer(app)`) and the app factory | Routing layer hosting `/api`, the season endpoint, and `dist/` static assets |
| `ws` | `src/ws.ts` via `createHub(server)` | A `WebSocketServer` bound to the same HTTP server on `/ws`, broadcasting JSON messages to a tracked socket set |

The server does **not** depend on Vite, Phaser, or any browser-only symbol — those live exclusively under `@novus/client`. Because `@novus/shared` is pure TypeScript, installing the server workspace pulls only the Node-native bindings needed for SQLite, not the WebGL renderer.

The server also reads `DB_PATH`, `PORT`, `NODE_ENV`, and `ALLOW_DEV_AUTH` from `process.env` and applies sensible defaults (`data/novus.sqlite`, port 3000). Dev-mode auth is opt-in through the `allowDevAuth` flag, so the runtime refuses unsigned local tokens in normal operation.

**Section sources**
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

## Test Toolchain
Three distinct test layers share a single invocation surface.

```mermaid
flowchart LR
  Root["npm run test at repo root"] --> Vitest["vitest run"]
  Vitest --> Alias["@novus/shared → ./shared/src/index.ts"]
  Vitest --> Include["include globs"]
  Include --> T1["shared/test/*.test.ts"]
  Include --> T2["apps/server/test/*.test.ts"]
  Include --> T3["apps/client/test/*.test.ts"]
  T1 --> Pkg1["@novus/shared"]
  T2 --> Pkg2["@novus/server"]
  T3 --> Pkg3["@novus/client"]
```

**Diagram sources**
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)

| Layer | Launcher | Runner | What It Validates | Environment |
|---|---|---|---|---|
| Unit tests across all workspaces | `npm run test` | Vitest (`vitest.run`) | Pure helper logic and simulation correctness | Node — browser globals unavailable unless configured per-file |
| Server HTTP integration | `apps/server/test/**/*.test.ts` | Vitest + `supertest` | Real requests against a started Express app without a browser | Node |
| E2E smoke test | `npm run e2e` | Playwright Chromium launched from `node apps/server/test/e2e/smoke.mjs` | Full round trip from DOM HUD updates to persisted SQLite state | Node, launches a child server process through `tsx` |

The unit layer is strictly Node-oriented. Browser-specific code paths in `@novus/client/test` therefore validate only UI helpers — formatting, clocks, layout calculations — rather than rendering. The E2E harness deliberately bypasses `vitest` and starts its own Chromium session, because it needs an actual page layout and touch events to verify that tap counts propagate to the server and restore correctly after reload.

**Section sources**
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)
- [apps/server/test/e2e/smoke.mjs:1-200](../../../apps/server/test/e2e/smoke.mjs#L1-L200)

## Version Compatibility Matrix
The following constraints follow directly from the resolved versions in the lockfile-backed workspaces.

| Constraint | Evidence | Impact |
|---|---|---|
| Node ≥ 22 | `@types/node ^22.10.0` at the root; smoke script uses `node --import` | Keep your active runtime pinned to Node 22 when developing; lower versions lack loaders the smoke script exercises |
| TypeScript ~ 5.9 | Root `devDependencies.typescript ^5.9.0` | Must match the version that `tsx`, Vitest, and Vite internally expect to parse the `.ts` sources |
| `moduleResolution: Bundler` with bare `@novus/shared` | [tsconfig.base.json](../../../tsconfig.base.json) sets both settings | Resolves workspace-scoped specifiers without extra resolver plugins — remove either and imports fail |
| `better-sqlite3 ^11.7.0` resolved as 11.10.0 | Root `allowScripts.better-sqlite3@11.10.0` | Native binary is built for the active ABI; switch Node majors and reinstall to avoid binding errors |
| `esbuild @0.28.2` allowed | Root `allowScripts.esbuild@0.28.2` | Transforms used by Vite and `tsx` need matching `esbuild` expectations |
| Vite `^8.0.0` with `vite-plugin-singlefile ^2.3.0` | [apps/client/package.json](../../../apps/client/package.json) | The `base: './'` and inline-flatten behaviour targets the Vite 8 plugin contract |
| `phaser ^3.87.0` | [apps/client/package.json](../../../apps/client/package.json) | Canvas fallback is retained for older devices, matching the broad mobile viewports exercised by the E2E suite |
| Express `^4.21.2` with `@types/express ^4.17.21` | [apps/server/package.json](../../../apps/server/package.json) | Runtime accepts legacy middleware patterns; types describe the stable v4 interface |
| `ws ^8.18.0` | [apps/server/package.json](../../../apps/server/package.json) | RFC-compliant frame encoding for the broadcast hub; the simplest compliant server wins over higher-level frameworks |
| `supertest ^7.0.0` with `@types/supertest ^6.0.2` | [apps/server/package.json](../../../apps/server/package.json) | Test assertions and overload signatures remain aligned |
| `vitest ^3.0.0` | [package.json](../../../package.json) | `defineConfig` shape and `node` environment match the imported `vitest/config` entry |
| `playwright ^1.66.0` | [package.json](../../../package.json) | Drives a headless Chromium for the smoke harness |

Two important compatibility notes apply to installation rather than runtime:

1. **Native bindings are ABI-sensitive.** `better-sqlite3` compiles against the exact Node ABI in effect at install time. Moving from Node 22 to another major version requires re-running the workspace install so the binary is rebuilt; otherwise the server fails to load the extension.
2. **Workspace aliases depend on the root monorepo.** Running Vitest, `tsx`, or Vite from inside `apps/server` or `apps/client` will resolve `@novus/shared` only because npm hoists the workspace mapping through the root `package.json`. Installing dependencies out-of-tree or publishing packages individually would require a fixed caret range instead of the current `*` pin.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [tsconfig.base.json:1-12](../../../tsconfig.base.json#L1-L12)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [shared/package.json:1-7](../../../shared/package.json#L1-L7)

## Developer Scripts Reference
All long-lived operations are wired at the repository root, then forwarded to the responsible workspace. Running a command from the root installs and links workspaces automatically.

| Script | Command | What It Does |
|---|---|---|
| `npm test` | `vitest run` | Executes the single Vitest run whose config aggregates all three workspace test folders |
| `npm run dev:server` | `npm run dev -w @novus/server` → `tsx watch src/index.ts` | Starts the Express/SQLite hub with live `.ts` reload |
| `npm run dev:client` | `npm run dev -w @novus/client` → `vite` | Starts the Vite dev server proxying `/api` and `/ws` to `localhost:3000` |
| `npm run build` | `npm run build -w @novus/client` → `vite build` | Produces `dist/index.html` with all assets inlined by `vite-plugin-singlefile` |
| `npm run e2e` | `node apps/server/test/e2e/smoke.mjs` | Launches Playwright Chromium, boots the real server through `tsx`, and asserts end-to-end behaviour |

Workspaces provide their own secondary scripts too: `@novus/server` exposes `dev` (watch) and `start` (one-shot), and `@novus/client` exposes `dev`, `build`, and `preview` for inspecting the built output locally. Use `npm run <script> -w @novus/<workspace>` to target a specific package when the root delegation is not precise enough.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [apps/server/package.json:1-23](../../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../../apps/client/package.json#L1-L19)

## Troubleshooting the Toolchain
Common failure modes mapped back to their owning configuration file.

| Symptom | Likely Cause | Where to Look |
|---|---|---|
| `npm install` aborts compiling native code | Post-install hooks blocked by npm defaults | `package.json` `allowScripts` for `better-sqlite3` and `esbuild` |
| `better-sqlite3` fails to load | ABI mismatch from switching Node versions | Reinstall under the correct Node 22 runtime |
| `vite build` cannot find `@novus/shared` | Root workspaces or module resolution changed | [package.json](../../../package.json) `workspaces` and [tsconfig.base.json](../../../tsconfig.base.json) `moduleResolution` |
| TypeScript errors in the client mention `globalThis.fetch` or missing DOM APIs | Node globals leaked into browser types | [apps/client/tsconfig.json](../../../apps/client/tsconfig.json) overrides `types` to `[]` |
| Client dev request to `/api` or `/ws` returns 404 | Proxy not forwarding to the running backend | [apps/client/vite.config.ts](../../../apps/client/vite.config.ts) `server.proxy` block |
| `npm run test` finds no tests | Include globs or the shared alias broken | [vitest.config.ts](../../../vitest.config.ts) `include` list and `alias` |
| `npm run e2e` never reports readiness | Port collision or slow start | [apps/server/test/e2e/smoke.mjs](../../../apps/server/test/e2e/smoke.mjs) polls until `GET /api/season` returns `401` |
| E2E stale database interference | Previous run left WAL or SHM files | Fixture cleanup of `apps/server/test/e2e/novus-e2e.sqlite*` between runs |
| `npm run build` produces an HTML still referencing `/vite.svg` style paths | Vite `base` no longer `./` | [apps/client/vite.config.ts](../../../apps/client/vite.config.ts) `base` must stay relative for the single-file output |

Quick recovery sequence:

1. Clean-install once: run `npm install` from the repository root so workspace symlinks are created.
2. Run the unit suite with `npm test` to confirm every workspace compiles and passes under Node.
3. Start the server watcher with `npm run dev:server`; confirm `novus server on :3000`.
4. Start the client dev server with `npm run dev:client`; the proxy forwards `/api` and `/ws` to port 3000.
5. Build the deployable artifact with `npm run build`, which outputs one `index.html` plus inlined assets.
6. Execute the end-to-end smoke suite with `npm run e2e`, which spins up its own temporary server and Chromium session on a fixed port.

**Section sources**
- [package.json:1-27](../../../package.json#L1-L27)
- [apps/client/tsconfig.json:1-5](../../../apps/client/tsconfig.json#L1-L5)
- [apps/client/vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [vitest.config.ts:1-12](../../../vitest.config.ts#L1-L12)

## Conclusion
Novus-9's toolchain is minimal and layered:

- `@novus/shared` contributes pure TypeScript types and simulation logic with **zero** runtime dependencies.
- `@novus/client` adds only Phaser and Vite, building a single self-contained HTML document inlined through `vite-plugin-singlefile`.
- `@novus/server` adds Express, `ws`, and `better-sqlite3` to serve the API, relay real-time events, and persist state in WAL mode.
- The root ties everything together with one `test` command, delegated `dev` and `build` scripts, a Playwright-driven `e2e` harness, and an explicit `allowScripts` map for native installations.

Installing from the repository root, running `npm test`, then launching `dev:server` and `dev:client` gives immediate feedback; `npm run build` produces the deployable single-file client, and `npm run e2e` verifies that the combined stack behaves end to end in a headless browser. Everything a newcomer needs to verify the whole toolchain — install, build, develop, test, smoke — is covered by these five root scripts and the shared configuration files cited throughout this page.