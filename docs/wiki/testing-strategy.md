---
title: "Testing Strategy & Quality Assurance"
source: qoder-repowiki
slug: "testing-strategy"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Testing Strategy & Quality Assurance

<cite>
**Referenced Files in This Document**
- [vitest.config.ts](../../vitest.config.ts)
- [package.json](../../package.json)
- [shared/package.json](../../shared/package.json)
- [apps/server/package.json](../../apps/server/package.json)
- [apps/client/package.json](../../apps/client/package.json)
- [shared/test/asteroid.test.ts](../../shared/test/asteroid.test.ts)
- [shared/test/mining.test.ts](../../shared/test/mining.test.ts)
- [shared/test/config.test.ts](../../shared/test/config.test.ts)
- [shared/test/enhancers.test.ts](../../shared/test/enhancers.test.ts)
- [shared/test/megavein.test.ts](../../shared/test/megavein.test.ts)
- [shared/test/base.test.ts](../../shared/test/base.test.ts)
- [shared/test/timers.test.ts](../../shared/test/timers.test.ts)
- [shared/test/pacing-ev.test.ts](../../shared/test/pacing-ev.test.ts)
- [shared/test/veins.test.ts](../../shared/test/veins.test.ts)
- [shared/test/daily.test.ts](../../shared/test/daily.test.ts)
- [shared/test/daily-limits.test.ts](../../shared/test/daily-limits.test.ts)
- [shared/test/processor.test.ts](../../shared/test/processor.test.ts)
- [shared/test/commands.test.ts](../../shared/test/commands.test.ts)
- [apps/server/test/auth.test.ts](../../apps/server/test/auth.test.ts)
- [apps/server/test/base.test.ts](../../apps/server/test/base.test.ts)
- [apps/server/test/limiter.test.ts](../../apps/server/test/limiter.test.ts)
- [apps/server/test/repo.test.ts](../../apps/server/test/repo.test.ts)
- [apps/server/test/season.test.ts](../../apps/server/test/season.test.ts)
- [apps/server/test/seasonTick.test.ts](../../apps/server/test/seasonTick.test.ts)
- [apps/server/test/mine.test.ts](../../apps/server/test/mine.test.ts)
- [apps/server/test/commands.test.ts](../../apps/server/test/commands.test.ts)
- [apps/server/test/pacing.test.ts](../../apps/server/test/pacing.test.ts)
- [apps/server/test/e2e/smoke.mjs](../../apps/server/test/e2e/smoke.mjs)
- [apps/client/test/asteroidBody.test.ts](../../apps/client/test/asteroidBody.test.ts)
- [apps/client/test/clock.test.ts](../../apps/client/test/clock.test.ts)
- [apps/client/test/design-system.test.ts](../../apps/client/test/design-system.test.ts)
- [apps/client/test/format.test.ts](../../apps/client/test/format.test.ts)
- [apps/client/test/hud.test.ts](../../apps/client/test/hud.test.ts)
- [apps/client/test/platform.test.ts](../../apps/client/test/platform.test.ts)
- [apps/client/test/screens.test.ts](../../apps/client/test/screens.test.ts)
- [apps/client/test/store.test.ts](../../apps/client/test/store.test.ts)
</cite>

## Table of Contents
1. Introduction
2. Project Structure
3. Core Components
4. Architecture Overview
5. Detailed Component Analysis
6. Dependency Analysis
7. Performance Considerations
8. Troubleshooting Guide
9. Conclusion

## Introduction

Novus-9 uses a layered testing strategy anchored in Vitest, npm workspaces, and one Playwright-based smoke test. The goal is to protect three distinct concerns:

| Layer | Responsibility | Runner |
|---|---|---|
| Simulation unit tests | Deterministic or seedable probability, quotas, storage, enhance processing, timers, veins, pacing expectations | Vitest in Node, with an alias for `@novus/shared` |
| Client unit tests | Formatting, HUD markup, clock drift, platform detection, store queue, screen rendering, asteroid body geometry | Vitest in Node, with `window`, `document`, and `localStorage` stubs |
| Server integration tests | Real Express route behavior, authentication, token bucket limits, repository round-trips, season lifecycle | Vitest in Node using Supertest against an in-process application |
| End-to-end smoke test | A deployed distribution, real browser interaction, quota growth after reload, HUD occlusion, and headless screenshot capture | Custom script launched through `npm run e2e` |

The root `test` command discovers all `.test.ts` suites under `shared/test`, `apps/server/test`, and `apps/client/test` in a single run. The separate `e2e` script launches the server, initializes Playwright, and asserts the complete client flow from faction selection to quota synchronization.

**Section sources**
- [package.json:1-26](../../package.json#L1-L26)
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)

## Project Structure

Vitest configuration is centralized at the repository root. It resolves the shared package through its TypeScript entry, includes test files across the three packages, and runs every suite in the Node environment. Each workspace declares its own runtime dependencies; the server integration layer depends on Supertest, while Playwright drives only the E2E smoke runner.

```mermaid
graph TB
    Root["Repository"]
    Config["Root vitest.config.ts"]
    Shared["@novus/shared"]
    Server["@novus/server"]
    Client["@novus/client"]
    E2E["Playwright smoke"]

    Root --> Config
    Root --> Shared
    Root --> Server
    Root --> Client

    Config --> SharedTests["shared/test/*.test.ts"]
    Config --> ClientTests["apps/client/test/*.test.ts"]
    Config --> ServerTests["apps/server/test/**/*.test.ts"]
    E2E --> ServerSource["apps/server/src/index.ts"]
    E2E --> ClientDist["Built client bundle"]
```

**Diagram sources**
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)
- [apps/server/test/e2e/smoke.mjs:1-60](../../apps/server/test/e2e/smoke.mjs#L1-L60)

### Workspace scripts

| Script | Scope | Effect |
|---|---|---|
| `npm test` | Repository root | Runs `vitest run` and collects every discovered suite into one report |
| `npm run dev:server` | Workspace manager | Starts the server with `tsx watch` |
| `npm run dev:client` | Workspace manager | Starts Vite development mode |
| `npm run build` | Workspace manager | Builds the client bundle used by production and the E2E suite |
| `npm run e2e` | Repository root | Launches `apps/server/test/e2e/smoke.mjs` with Playwright |

The server workspace exposes `dev` and `start` but does not define its own `test` script; server suites are executed together with shared and client suites by the root Vitest invocation. The client workspace defines `build` and `preview`, which the E2E suite expects to have been produced before exercising the built distribution.

**Section sources**
- [package.json:1-26](../../package.json#L1-L26)
- [shared/package.json:1-7](../../shared/package.json#L1-L7)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)

## Core Components

### Global Vitest configuration

The root configuration provides the cross-package resolution boundary used by both server and client test files.

| Option | Value | Purpose |
|---|---|---|
| `resolve.alias['@novus/shared']` | Resolved path to `shared/src/index.ts` | Lets imports resolve the shared library without requiring compiled output |
| `test.include` | Three glob patterns | Discovers `.test.ts` files under `shared/test`, `apps/server/test`, and `apps/client/test` |
| `test.environment` | `node` | Enables real module loading, Supertest, SQLite, child process spawning, and filesystem access |

There is no global `beforeAll` setup in this file. Test-level fixtures remain responsible for opening databases, generating deterministic RNG instances, constructing minimal app contexts, and clearing globals through Vitest's `afterEach` hooks.

**Section sources**
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)

### Root npm workflow

```mermaid
flowchart TD
    Start(["npm test"]) --> RunVitest["vitest run"]
    RunVitest --> ResolveAlias["Resolve @novus/shared"]
    ResolveAlias --> DiscoverShared["Discover shared/test"]
    ResolveAlias --> DiscoverClient["Discover apps/client/test"]
    ResolveAlias --> DiscoverServer["Discover apps/server/test"]
    DiscoverShared --> Report["Single Vitest report"]
    DiscoverClient --> Report
    DiscoverServer --> Report
    Start2(["npm run e2e"]) --> Spawn["Start Node + tsx server"]
    Spawn --> Ready["Poll /api/season until 401 unauthorized"]
    Ready --> Browser["Open Chromium per viewport"]
    Browser --> Assert["Assert login, taps, quota, HUD, Base tab"]
```

**Diagram sources**
- [package.json:1-26](../../package.json#L1-L26)
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)
- [apps/server/test/e2e/smoke.mjs:60-140](../../apps/server/test/e2e/smoke.mjs#L60-L140)

### Shared simulation test coverage

The shared package contains pure functions and immutable balance data that determine game behavior. Its tests validate those calculations directly without HTTP, DOM, or asynchronous processes.

| Suite | Module under test | Verified behavior |
|---|---|---|
| `config` | Configuration constants | Table lengths, structure costs, level-one quota totals, multipliers, weapons per faction |
| `mining` | Mining, quotas, storage | Level cascade chances, drill bonuses, rare ore probability, storage caps, credited drops, auto-tap accounting |
| `enhancers` | Enhancer processing | Chance curves, ore deduction, reward bounds, merge rules, slots, equip effects, UI description constants |
| `megavein` | Megavein events | Seed-driven spawn, hit/miss progression, tap tracking, HP decrement, TTL expiry, level cap, capped amounts |
| `base` | Base stats and upgrades | Capacity caps, upgrade costs, teleport limits, input validation, offline auto-tap accumulation |
| `timers` | Building and drill installation | Price ladders, affordability, dual-resource deduction, independent branches, build duration gates, energy requirements |
| `pacing-ev` | Expected-value pacing model | Session-taps-per-energy consistency, stage-day ranges, total session length, resonance impact bounds |
| `veins` | Vein state machine | Taps remaining, max-tap caps, color inheritance, big vein classification, and settlement cleanup |
| `daily` | Daily contract generation | Contract creation from seed, expiration logic, and progress reporting |
| `daily-limits` | Daily session boundaries | Caps per day and session resets |
| `processor` | Processing automation | Auto-processing decisions, mode persistence, ore filtering, and cooldown handling |
| `asteroid` | Asteroid node layout helpers | Geometric placement formulas used by procedural scenes |
| `commands` | Command ordering and intervals | Slot limits, legacy format handling, and accept-before-execute enforcement |

Deterministic simulation tests fall into two categories. Exact-math tests such as storage capacity, upgrade costs, multiplier arrays, and quota totals compare exact expected values. Probability-bearing tests create a seeded PRNG and run thousands of rolls, asserting that empirical rates remain inside narrow intervals rather than claiming an exact hit count.

**Section sources**
- [shared/test/mining.test.ts:1-154](../../shared/test/mining.test.ts#L1-L154)
- [shared/test/timers.test.ts:1-79](../../shared/test/timers.test.ts#L1-L79)
- [shared/test/pacing-ev.test.ts:1-50](../../shared/test/pacing-ev.test.ts#L1-L50)
- [shared/test/asteroid.test.ts](../../shared/test/asteroid.test.ts)

### Server integration test coverage

Server suites exercise real routes over a real in-memory database and, where applicable, an actual SQLite file. They use Supertest instead of isolated function calls so routing, middleware, token validation, request parsing, rate limiting, transactions, and repository mapping are included.

| Suite | Verification focus |
|---|---|
| `auth` | Telegram HMAC construction, VK signed-parameter verification, expiration checks, account idempotency, faction validation, dev-login policy, and environment parsing |
| `base` | Storage upgrades, teleports, autotap toggle, payload validation, batch processing, command accept/claim flow, transactional integrity when player save fails, enhancer reprocessing, weapon purchase, and ownership checks |
| `limiter` | Token bucket initialization, stale bucket cleanup, and fresh-key retention |
| `repo` | Player/session creation, full-state round-trip, processor migration, malformed JSON recovery, token lookup, TTL eviction, and index creation |
| `season` | Pending period, first-season start, idempotent replay, ranking tiebreakers, seasonal guard, early closure, desant signing, status codes, faction pot accumulation, and de-sent ticket issuance |
| `seasonTick` | Broadcast on Chip War start and season end, silence during idle ticks, error delivery to `onError`, and end-state transitions |
| `mine` | Batched taps, inventory limits, 429 behavior, malformed payloads, timing recovery, mega-vein outcomes, parameter validation, radar scanning, vein life cycles, and auto-scanning controls |
| `commands` | Command interval, slot limits, legacy format, accept-before-execute protection, and claim gating |
| `pacing` | Upgrade timer progression, drill acceptance, reforging steps, daily contracts, fixed-error validation, and auto-processing anchor reset |

```mermaid
sequenceDiagram
    participant Test as "Supertest"
    participant App as "Express instance"
    participant Auth as "Authentication"
    participant Limiter as "TokenBucket"
    participant Repo as "SQLite repository"

    Test->>App: POST /api/auth {platform, faction}
    App->>Auth: verify credential and generate token
    Auth-->>App: identity payload
    App->>Repo: createPlayer or authenticate
    Repo-->>App: persisted player record
    App->>Limiter: initialize limiter for session
    Limiter-->>App: ready
    App-->>Test: token and player snapshot

    Test->>App: authenticated gameplay endpoints
    App->>Limiter: bucket.take(key, cost, timestamp)
    Limiter-->>App: allow or 429
    App->>Repo: load and persist state
    Repo-->>App: updated state
    App-->>Test: response body
```

**Diagram sources**
- [apps/server/test/base.test.ts:1-60](../../apps/server/test/base.test.ts#L1-L60)
- [apps/server/test/limiter.test.ts:1-13](../../apps/server/test/limiter.test.ts#L1-L13)
- [apps/server/test/repo.test.ts:1-129](../../apps/server/test/repo.test.ts#L1-L129)

### Client unit test coverage

Client tests isolate formatting utilities, HUD rendering, platform detection, store queues, screen markup, asteroid body geometry, and design-token consistency. Because they run in Node, they install lightweight globals instead of relying on a real browser layout engine.

| Suite | Assertion focus |
|---|---|
| `clock` | Server time sync, mid-RTT offset calculation, fake timer control, and async clock synchronization |
| `design-system` | CSS variable equality with `palette.ts` exported constants, markup class coverage, and dead rule detection |
| `format` | Rounding, thousands/millions thresholds, and time display formatting |
| `hud` | Quota bar widths, tip visibility, auto-tap text, timer labels, and pending drill button presence |
| `platform` | `localStorage` failure handling, dev-uid generation, storage, and reuse |
| `screens` | Markup generation for multiple screens against mock API responses, disabled states, request emission, and text assertions |
| `store` | Tap batching, 429 backoff, online/offline transitions, retry semantics, and megavein click behavior driven by fake timers |
| `asteroidBody` | Geometric body layout routines that drive asteroid visuals |

The most important structural assertion lives in `design-system.test.ts`. Instead of importing compiled styles, it reads `src/styles.css`, extracts `:root` variables, walks source files and `index.html` for class names, then compares palette tokens directly with exported color maps from `@novus/shared`. This ensures the frontend never drifts from shared color definitions.

```mermaid
flowchart LR
    Css["styles.css"] --> ParseVars[":root variable extractor"]
    Palette["@novus/shared palette exports"] --> TokenMap["CSSVariable to hex map"]
    Sources["Client source and HTML"] --> ClassTokens["Exact and dynamic class extraction"]
    ParseVars --> CheckVar["Verify token name equals palette hex"]
    TokenMap --> CheckVar
    ClassTokens --> Coverage{"Every class styled<br/>and every rule consumed?"}
    CheckVar --> Pass["Design tokens consistent"]
    Coverage --> Pass
```

**Diagram sources**
- [apps/client/test/design-system.test.ts:1-152](../../apps/client/test/design-system.test.ts#L1-L152)

**Section sources**
- [apps/client/test/clock.test.ts:1-42](../../apps/client/test/clock.test.ts#L1-L42)
- [apps/client/test/design-system.test.ts:1-152](../../apps/client/test/design-system.test.ts#L1-L152)
- [apps/client/test/platform.test.ts:1-43](../../apps/client/test/platform.test.ts#L1-L43)

### E2E smoke test

The E2E script starts the running server, waits for the readiness condition, and then opens three viewports: narrow mobile, slightly taller phone, and a tablet-like size. For each viewport it performs the same core flow:

1. Start the server with `ALLOW_DEV_AUTH = 1`, `DB_PATH` pointing to a fixed SQLite file, and the selected port.
2. Poll `/api/season` until a `401` with the documented `{ error: 'unauthorized' }` body appears.
3. Log in through the generated development credentials stored under `localStorage`.
4. Select the Crystal faction and confirm.
5. Wait for the mine scene to publish veins.
6. Click the vein exactly once more than needed to push the base-level quota forward.
7. Reload and verify that the HUD shows accumulated mined totals matching server state.
8. Verify that no visible vein falls beneath HUD panels.
9. Open the Base tab and assert its heading.

Readiness deliberately requires an unauthenticated error rather than any other successful response. That prevents the runner from accepting another process already listening on port `3999` as valid. The seed fixture builds the full-level-1 quota directly against the stopped database before the next suite begins; this avoids races between a background worker and live route processing.

A special `seedDrill` helper completes the primary acceptance scenario by setting `pending_drill`, energy, `last_command_at`, and ore tables. This mirrors the exact balance numbers found in the shared config, because the smoke test exercises the built client rather than shared TypeScript modules. The drill cycle then triggers the "Accept drill through teleport" flow, waits for HUD confirmation of drill 1 and Ore II, records progress-bar formatting, and captures a screenshot artifact.

```mermaid
stateDiagram-v2
    [*] --> Starting : "spawn(tsx)"
    Starting --> Polling : "HTTP GET /api/season"
    Polling --> Ready : "status=401 and body.error='unauthorized'"
    Polling --> Failed : "timeout or unexpected status"
    Ready --> Browsing : "launch chromium per viewport"
    Browsing --> ClaimVein : "select faction and wait veins"
    ClaimVein --> QuotaAssert : "tap and reload"
    QuotaAssert --> LayoutCheck : "compare HUD and vein coordinates"
    LayoutCheck --> BaseAssert : "open Base tab"
    BaseAssert --> Cleanup : "stop server and remove DB"
    Cleanup --> [*]
    Failed --> Cleanup
```

**Diagram sources**
- [apps/server/test/e2e/smoke.mjs:1-200](../../apps/server/test/e2e/smoke.mjs#L1-L200)

**Section sources**
- [apps/server/test/e2e/smoke.mjs:1-200](../../apps/server/test/e2e/smoke.mjs#L1-L200)

## Architecture Overview

Testing mirrors production ownership boundaries. Simulation logic has no side effects, so it can be verified deterministically. Server code owns network, database, and concurrency contracts, so its tests must reach actual routes. The client presentation layer needs DOM-equivalent behavior, but heavy rendering assertions can be reduced to markup classes and stylesheet membership. The E2E smoke test closes the loop by validating both sides through a real browser.

```mermaid
graph TB
    subgraph "Test Entrypoints"
        TestCmd["npm test"]
        E2ECmd["npm run e2e"]
    end

    subgraph "Vitest Layer"
        SharedSuites["shared/test"]
        ClientSuites["apps/client/test"]
        ServerSuites["apps/server/test"]
    end

    subgraph "Runtime Dependencies"
        SharedPackage["@novus/shared"]
        Database[":memory: SQLite"]
        RealDB["e2e SQLite file"]
        ExpressInstance["In-process Express app"]
        HeadlessBrowser["Headless Chromium via Playwright"]
    end

    TestCmd --> SharedSuites
    TestCmd --> ClientSuites
    TestCmd --> ServerSuites

    SharedSuites --> SharedPackage
    ServerSuites --> ExpressInstance
    ServerSuites --> Database
    ServerSuites --> RealDB

    E2ECmd --> HeadlessBrowser
    E2ECmd --> RealDB
    HeadlessBrowser --> ExpressInstance
    ExpressInstance --> Database
```

**Diagram sources**
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)
- [apps/server/test/e2e/smoke.mjs:60-200](../../apps/server/test/e2e/smoke.mjs#L60-L200)
- [apps/server/test/base.test.ts:1-60](../../apps/server/test/base.test.ts#L1-L60)

## Detailed Component Analysis

### Writing effective shared simulation tests

Simulation tests should isolate pure functions and avoid external state. When randomness is involved, inject the seeded PRNG returned by the shared RNG implementation. Use sample sizes large enough to smooth small deviations but small enough to keep test execution fast. Prefer closed interval bounds for probabilities and exact comparisons for pure arithmetic.

Recommended pattern:

- Create a fixed fixture through `createPlayerState` plus overrides.
- Generate `mulberry32(seed)` explicitly for each test needing probability results.
- Compare deterministic outputs directly.
- Wrap random loops with bounded assertions rather than expecting exact counts.
- Keep every assertion focused on one balance invariant.

Use fake timers only when timing interacts with a tested function; otherwise prefer explicit millisecond arguments passed to functions like `completeTimers`. This keeps timing logic separate from unrelated math.

```mermaid
flowchart TD
    Fixture["Create deterministic fixture"] --> Injection["Inject seeded RNG or explicit timestamp"]
    Injection --> Call["Call simulation function"]
    Call --> Result{"Exact value?"}
    Result -->|"Yes"| Exact["Compare against expectation"]
    Result -->|"No"| Sample["Repeat within fixed iteration count"]
    Sample --> Bounds["Assert minimum and maximum bounds"]
    Exact --> Report["Record pass or failure"]
    Bounds --> Report
```

### Isolating server integration tests

Server tests construct a minimal context rather than importing a partially initialized production app. The typical shape includes:

| Context item | Stubbed purpose |
|---|---|
| `db` | In-memory SQLite for isolation |
| `config` | Minimal auth and feature flags |
| `rng` | Deterministic generator passed into routes |
| `now` | Fake time controlling timeouts, sessions, and chip-war deadlines |
| `hub` | No-op broadcast/add for WebSocket integration points |
| `limiter` | Initialized TokenBucket for realistic rate-limit behavior |

Transaction-integrity failures are intentionally simulated by wrapping `prepare` and intercepting `run` on player updates. A `Proxy` returns a failing statement only for the targeted query while allowing everything else through. This verifies that depositing into the faction pot and debiting the player roll back together.

**Section sources**
- [apps/server/test/base.test.ts:1-213](../../apps/server/test/base.test.ts#L1-L213)
- [apps/server/test/repo.test.ts:1-129](../../apps/server/test/repo.test.ts#L1-L129)

### Clock and timing assumptions

Clock behavior deserves special attention because server requests and client timestamps interact through round-trip delay. Tests set fake system time before synchronizing, call `syncServerTimeFromResponse`, and advance the virtual clock manually. Asynchronous `request` tests also replace `fetch` so the simulated receive time differs from the send time.

Always clean up with `vi.useRealTimers()` and `vi.unstubAllGlobals()` in `afterEach`; leftover fakes leak into later tests and produce misleading `Date.now` differences.

**Section sources**
- [apps/client/test/clock.test.ts:1-42](../../apps/client/test/clock.test.ts#L1-L42)

### Design-system token assertions

The design-system test operates in five phases:

1. Read and comment-strip the client stylesheet.
2. Extract exact class names and dynamic `*-` prefixes from rendered HUD, screen markup, and every TypeScript/HTML client file.
3. Parse `:root` variables into a case-insensitive hex map.
4. Compare palette constants with corresponding CSS variables.
5. Confirm that every class appears in a stylesheet rule and every rule has a usage.

Markup-only hook classes such as `stock` and `settings` are excluded from styling expectations because they carry state rather than visual treatment. Dynamic prefixes are matched as families instead of literal names.

**Section sources**
- [apps/client/test/design-system.test.ts:1-152](../../apps/client/test/design-system.test.ts#L1-L152)

### E2E viewport matrix

The E2E suite uses three fixed viewports. Each profile asserts the same logical behaviors:

| Viewport width × height | Primary concern |
|---|---|
| 360 × 640 | Narrow-phone layout, HUD overlap with veins, and bottom-action elements |
| 360 × 700 | Phone-height variant where HUD and mine viewport geometry differ |
| 430 × 932 | Tablet-sized layout, ensuring larger canvas placement and panel positioning |

Because procedural nodes are randomized, the test waits for the mine scene dataset, inspects published vein coordinates relative to the page canvas, and clicks within the drawn vein. If the scene has not generated veins during the autoplay scan, the test triggers radar discovery instead of hard-clicking an arbitrary coordinate. Request interception validates that batch bodies actually contain `veinTaps`, confirming taps were addressed to veins rather than lost to empty areas.

**Section sources**
- [apps/server/test/e2e/smoke.mjs:1-200](../../apps/server/test/e2e/smoke.mjs#L1-L200)

## Dependency Analysis

The root `package.json` wires Vitest and Playwright into a single repository while workspace packages declare only their immediate runtime needs. Shared modules do not depend on a test framework, so test suites import `@novus/shared` solely for exported logic and types. Server suites import Supertest and SQLite, while the E2E script consumes Playwright and `better-sqlite3` directly.

```mermaid
graph LR
    Vitest["Vitest"] --> SharedSuite["shared/test"]
    Vitest --> ClientSuite["apps/client/test"]
    Vitest --> ServerSuite["apps/server/test"]

    SharedSuite --> SharedModule["@novus/shared"]
    ClientSuite --> SharedModule
    ClientSuite --> ClientRuntime["Phaser and Vite build target"]

    ServerSuite --> ServerSrc["@novus/server"]
    ServerSuite --> Supertest["Supertest"]
    ServerSuite --> MemoryDB[":memory: SQLite"]

    E2E["E2E smoke.mjs"] --> Playwright["Playwright"]
    E2E --> DistBundle["Built client dist"]
    E2E --> LiveServer["Running server process"]
    LiveServer --> LiveDB["Fixed SQLite file"]
```

**Diagram sources**
- [package.json:1-26](../../package.json#L1-L26)
- [shared/package.json:1-7](../../shared/package.json#L1-L7)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/test/e2e/smoke.mjs:1-60](../../apps/server/test/e2e/smoke.mjs#L1-L60)

There is no circular test dependency. Shared tests read shared TypeScript sources; server and client tests import those packages through the workspace graph; the E2E runner communicates exclusively over HTTP and filesystem artifacts.

**Section sources**
- [package.json:1-26](../../package.json#L1-L26)
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)

## Performance Considerations

The suite separates fast unit checks from slow browser interactions:

- Simulation and formatting tests run entirely in memory and typically finish quickly.
- Probability-heavy mining, enhancer, and megavein tests iterate several thousand times but use a local seeded generator.
- Server integration tests perform many HTTP cycles against SQLite, but every test owns its own in-memory database, so concurrent test execution does not share persistent rows.
- Only `npm run e2e` launches Chromium and controls a real browser, making it intentionally slower and unsuitable as part of a hot-reload or frequent developer cycle.

For rapid iteration, prefer a narrower include pattern targeting one suite folder rather than rerunning the full repository suite. Rebuilding the client before running E2E guarantees the smoke runner matches the latest deployment artifact.

## Troubleshooting Guide

### Flaky probability assertions

If a probability test fails near its upper or lower bound, check whether iteration count or seed distribution is marginal rather than immediately changing the threshold. Larger sample sizes reduce variance around expected rates. For mines, rare-drop probability, and enhancer rewards, maintain symmetric bounds that reflect observed tolerance instead of forcing exact percentages.

### Fake timer leakage

Leftover fakes cause `setTimeout`-based clients and servers to hang indefinitely. Every clock-aware test should restore real timers and clear globals. `afterEach` in the clock and platform suites demonstrates this requirement.

### Time-dependent authentication and session expiration

Expiration-sensitive cases should pass a fixed base timestamp into verification helpers instead of reading `Date.now()`. This makes validity windows deterministic and removes race conditions caused by system-clock drift between test lines.

### SQLite locking during E2E

The E2E runner stops the server with `SIGTERM`, waits up to the exit timeout, escalates to `SIGKILL`, and then removes the main database plus WAL and SHM files. If the previous run did not shut down cleanly, residual locks or stale processes holding port `3999` prevent the next suite from starting. Always inspect the runner logs for "server exited before ready" or "server did not close even after SIGKILL".

### Stale CSS or design tokens

`design-system.test.ts` throws with lists of missing selectors or unused rules. Treat failures as architectural regression: either add the missing CSS declaration or remove unused markup. Because the test scans actual source files, adding new classes automatically becomes part of the contract enforced by future runs.

### Inconsistent readiness signal

The smoke test rejects any response except `401` with `{ error: 'unauthorized' }` from `/api/season`. If that endpoint changes status behavior, update both the route and the readiness check. Keeping them identical prevents accidentally passing readiness while the authentication pipeline actually changed.

**Section sources**
- [apps/client/test/clock.test.ts:1-42](../../apps/client/test/clock.test.ts#L1-L42)
- [apps/client/test/design-system.test.ts:1-152](../../apps/client/test/design-system.test.ts#L1-L152)
- [apps/server/test/auth.test.ts:1-119](../../apps/server/test/auth.test.ts#L1-L119)
- [apps/server/test/e2e/smoke.mjs:60-140](../../apps/server/test/e2e/smoke.mjs#L60-L140)

## Running Suites Incrementally

| Goal | Command pattern |
|---|---|
| All suites | `npm test` |
| One shared suite | Add a filtered include or path argument to Vitest pointing at the `.test.ts` file |
| One client suite | Filter `apps/client/test` |
| One server suite | Filter `apps/server/test` |
| Single E2E scenario | `npm run e2e` |
| Build then smoke | Build the client first, then execute `npm run e2e` |

When debugging a particular test file, narrow the runner by selecting only that directory. Keep the full suite in continuous integration; use incremental runs locally to speed edits.

**Section sources**
- [package.json:1-26](../../package.json#L1-L26)
- [vitest.config.ts:1-12](../../vitest.config.ts#L1-L12)

## Interpreting Failures

| Symptom | Likely cause | First action |
|---|---|---|
| Probability fluctuates between CI and local runs | Insufficient samples or seed distribution skew | Increase iterations and review the chosen seed path |
| `server did not close even after SIGKILL` | Child process or leftover process occupied port `3999` | Stop existing Node tasks and re-run the E2E suite |
| Design token assertion reports missing colors | New palette constant lacks a corresponding CSS variable | Update `palette.ts` export or add the matching CSS variable |
| Design-rule assertion reports unused CSS | Old selector left behind or moved markup | Remove unused rule or update selector to match current class |
| Clock tests pass locally but hang in CI | Missing `useRealTimers` or global cleanup | Move restoration into `afterEach` |
| Auth test rejects an otherwise valid token | Expired parameters passed through `Date.now()` | Pass the deterministic timestamp fixture into verification |
| Transaction rollback failure | Deposit operation succeeded but player update failed | Confirm both mutations belong to the same database transaction |
| Mine route reports 429 unexpectedly | Per-session bucket was exhausted | Add a dedicated TokenBucket per test or reset the limiter |
| E2E reports no taps reached the server | Scene had no veins; ensure radar fallback or wait for vein publication | Verify `ensureVein` path exercised the radar or initial vein list |
| E2E readiness rejects the server | Another process responded on port 3999 with a different status | Kill prior workers before restarting the suite |
| Drill-cycle HUD does not show drill 1 or progress bar | Energy, `pending_drill`, or `drill_ready_at` values not mirrored to the stopped database | Confirm `seedDrill` fixture and subsequent `UPDATE` touch the correct `devUid` |

**Section sources**
- [apps/server/test/base.test.ts:60-213](../../apps/server/test/base.test.ts#L60-L213)
- [apps/server/test/limiter.test.ts:1-13](../../apps/server/test/limiter.test.ts#L1-L13)
- [apps/server/test/e2e/smoke.mjs:60-200](../../apps/server/test/e2e/smoke.mjs#L60-L200)
- [apps/client/test/design-system.test.ts:1-152](../../apps/client/test/design-system.test.ts#L1-L152)

## Conclusion

Novus-9's quality strategy deliberately aligns test scope with runtime responsibility. Pure simulation logic is protected by deterministic or sampled tests. Client formatting, clocks, platform safety, store queues, style-contract consistency, and asteroid geometry are checked in Node with minimal mocks. Server routing, authentication, rate limiting, persistence, and season lifecycle run against real in-process instances. The E2E smoke test validates the final deployed relationship between headless browser behavior, server state, and persisted data.

Effective tests in this repository follow four habits: seed randomness explicitly, drive timing with explicit milliseconds or controlled virtual clocks, keep repositories and services in isolation fixtures, and treat stylesheet declarations as typed contracts rather than free-form markup attributes. Following these rules keeps the growing gameplay surface stable across balance revisions and UI refactors.