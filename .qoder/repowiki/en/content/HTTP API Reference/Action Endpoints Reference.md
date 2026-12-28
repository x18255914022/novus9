# Action Endpoints Reference

<cite>
**Referenced Files in This Document**
- [app.ts](file://apps/server/src/app.ts)
- [auth.ts](file://apps/server/src/auth.ts)
- [index.ts](file://apps/server/src/index.ts)
- [types.ts](file://shared/src/types.ts)
- [base.ts](file://shared/src/sim/base.ts)
- [mining.ts](file://shared/src/sim/mining.ts)
- [actions.ts](file://apps/server/src/actions.ts)
- [season.ts](file://apps/server/src/season.ts)
- [db.ts](file://apps/server/src/db.ts)
- [data-model.md](file://docs/wiki/data-model.md)
- [novus9-month-pacing-design.md](file://docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md)
- [auth.test.ts](file://apps/server/test/auth.test.ts)
- [commands.test.ts](file://apps/server/test/commands.test.ts)
- [mine.test.ts](file://apps/server/test/mine.test.ts)
- [seasonTick.test.ts](file://apps/server/test/seasonTick.test.ts)
- [season.test.ts](file://apps/server/test/season.test.ts)
- [repo.test.ts](file://apps/server/test/repo.test.ts)
- [limiter.test.ts](file://apps/server/test/limiter.test.ts)
</cite>

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Season Read Response](#season-read-response)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

This document is a complete API reference for the mutating and read-back routes registered by `createApp` in the Novus 9 server application. It documents every action endpoint grouped by concern, describes the shared `act(req, res, apply, settleOptions)` helper that powers them, and explains the validation rules, authentication expectations, error codes, and response shapes clients must handle.

The endpoints fall into two distinct families:

| Concern | Examples |
|---|---|
| Structure and processor construction | `/api/upgrade`, `/api/processor/upgrade` |
| Drill installation and automation | `/api/teleport/receive-drill`, `/api/autotap`, `/api/autoscan`, `/api/processor/auto` |
| Extraction and processing | `/api/smelt`, `/api/process`, `/api/radar` |
| Daily contracts | `/api/daily/claim` |
| Enhancer management | `/api/merge`, `/api/equip`, `/api/unequip` |
| Command lifecycle | `/api/commands`, `/api/commands/accept`, `/api/commands/claim` |
| Weapon acquisition | `/api/buy-weapon` |

All of these endpoints except `/api/state`, `/api/faction`, `/api/season`, and `/api/desant` go through the same Bearer-token middleware that validates the session, resolves the token to a `playerId`, and attaches both values to the request object. Responses share a common JSON convention: mutation responses include `{ player: tracked, ...data, serverTime: now }`, while pure reads append extra payload fields such as `commands`, `slots`, or `drops`.

A second family of explicitly implemented handlers—`/api/auth`, `/api/mine`, `/api/teleport/send`, `/api/radar`, `/api/faction`, `/api/season`, and `/api/desant`—performs settlement, persistence, broadcasting, or global reads outside the generic wrapper and therefore has its own status semantics. Those endpoints are documented alongside their peers here for completeness; they do not participate in the `invalid action` protocol.

**Section sources**
- [app.ts:1-60](file://apps/server/src/app.ts#L1-L60)
- [app.ts:62-100](file://apps/server/src/app.ts#L62-L100)
- [app.ts:440-489](file://apps/server/src/app.ts#L440-L489)

## Project Structure

The action routes live in a single Express application factory returned by `createApp`. The server bootstraps its dependencies—database, configuration, random-number generator, time source, rate limiter, WebSocket hub, and season tick interval—and wires them into the app before returning it. The routing layer then delegates each path either to an explicit handler or to the shared `act` helper.

```mermaid
graph TB
    Index["express index<br/>bootstraps db, config, rng, limiter"] --> App["createApp(ctx)<br/>Express app factory"]
    App --> JsonParser["express.json({ limit: '64kb' })"]
    App --> AuthMiddleware["/api Bearer-token middleware<br/>sets playerId + token"]
    AuthMiddleware --> ReadRoutes["Read-only routes"]
    AuthMiddleware --> ActRoutes["Mutating routes via act()"]
    ReadRoutes --> StateRoute["GET /api/state"]
    ReadRoutes --> CommandsRoute["GET /api/commands"]
    ReadRoutes --> FactionRoute["GET /api/faction"]
    ReadRoutes --> SeasonRoute["GET /api/season"]
    ReadRoutes --> DesantRoute["GET /api/desant"]
    ActRoutes --> StructureUpgrades["/api/upgrade<br/>/api/processor/upgrade"]
    ActRoutes --> Automation["/api/autotap<br/>/api/autoscan<br/>/api/processor/auto"]
    ActRoutes --> Extractors["/api/smelt<br/>/api/process<br/>/api/radar"]
    ActRoutes --> Enhancers["/api/merge<br/>/api/equip<br/>/api/unequip"]
    ActRoutes --> Economy["/api/buy-weapon<br/>/api/daily/claim"]
    ActRoutes --> Drills["/api/teleport/receive-drill<br/>/api/radar/upgrade"]
    ActRoutes --> SendRoute["POST /api/teleport/send"]
    JsonParser --> ErrorFormatter["Centralized error formatter<br/>bad request / payload too large / server error"]
```

**Diagram sources**
- [index.ts:1-47](file://apps/server/src/index.ts#L1-L47)
- [app.ts:62-100](file://apps/server/src/app.ts#L62-L100)
- [app.ts:296-489](file://apps/server/src/app.ts#L296-L489)

The project groups tests directly beside their feature area under `apps/server/test`. The suites named after client-facing behavior are the most useful references for validating the contracts described below:

| Test suite | Relevance |
|---|---|
| `auth.test.ts` | Token issuance, invalid credentials, and malformed payloads |
| `commands.test.ts` | Command slot computation, acceptance, and claim flow |
| `mine.test.ts` | Batch tap validation, mega-vein behavior, and miner-side timing assumptions |
| `seasonTick.test.ts` | Season state transitions that drive deposit windows and competition results |
| `repo.test.ts` | Persistence of settled state and session handling |
| `limiter.test.ts` | Per-player token-bucket throttling around taps |
| `season.test.ts` | Season lifecycle, ranking shape, desant gating, and microseason winner output on the closing Saturday chip-war |

**Section sources**
- [auth.test.ts](file://apps/server/test/auth.test.ts)
- [commands.test.ts](file://apps/server/test/commands.test.ts)
- [mine.test.ts](file://apps/server/test/mine.test.ts)
- [seasonTick.test.ts](file://apps/server/test/seasonTick.test.ts)
- [season.test.ts](file://apps/server/test/season.test.ts)
- [repo.test.ts](file://apps/server/test/repo.test.ts)
- [limiter.test.ts](file://apps/server/test/limiter.test.ts)

## Core Components

### The Shared `act` Helper

Every mutating route uses a small four-argument wrapper with this signature:

`act(req, res, apply, settleOptions = {})`

It performs one consistent sequence so no individual endpoint can forget settlement, progress tracking, persistence, or error normalization.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Route as "Express route"
    participant Act as "act(req, res, apply)"
    participant Repo as "load / save"
    participant Sim as "settle + apply function"
    participant Tracker as "trackProgress + syncPendingDrill"

    Client->>Act: Request with body and Authorization header
    Act->>Repo: load(playerId)
    Repo-->>Act: raw PlayerState
    Act->>Sim: settle(raw, now, rng, newId, settleOptions)
    Sim-->>Act: before (settled state)
    Act->>Sim: apply(before, req.body ?? {}, now)
    alt apply returns null
        Act->>Repo: save(before)
        Act-->>Client: 400 { error: "invalid action" }
    else result has state
        Act->>Tracker: trackProgress(before, state)
        Tracker->>Tracker: syncPendingDrill(result)
        Tracker-->>Act: tracked
        Act->>Repo: save(tracked)
        Act-->>Client: 200 { player: tracked, ...data, serverTime: now }
    end
```

**Diagram sources**
- [app.ts:258-325](file://apps/server/src/app.ts#L258-L325)

The helper's responsibility boundary is deliberately narrow:

1. **Resolve identity.** It extracts `playerId` from `(req as any).playerId`; it does not re-authenticate. Authentication happens once in the `/api` middleware, so an endpoint only fails later when `apply` returns `null`.
2. **Snapshot and settle.** It loads the row, then runs the public settlement routine with `now`, `ctx.rng`, `newId`, and an optional `SettleOptions`. That option exists specifically for endpoints that must disable energy-consuming auto-scan before applying a user choice—see `/api/autoscan` and `/api/radar`.
3. **Invoke business logic.** `apply(before, req.body ?? {}, now)` receives the fully settled previous state, the parsed request body, and the authoritative timestamp. The handler can return three shapes: a mutated `PlayerState`, a wrapped `{ state, data }` pair, or `null` to signal rejection.
4. **Reject safely on invalid input.** When `apply` returns `null`, the helper persists the unmodified previous state and responds with `400 { error: 'invalid action' }`. Every validation failure across the mutation surface therefore shares one status and message; callers cannot rely on additional detail.
5. **Unwrap enhancer output.** Functions such as `processOre` return `{ state, data }`. The helper detects `typeof result === 'object' && 'state' in result` and forwards only the extra payload alongside `player` and `serverTime`.
6. **Track daily progress.** Before saving, the helper calls `syncPendingDrill(trackProgress(before, state))`. This guarantees accepted command progress reflects the delta since the snapshot rather than some later intermediate value.
7. **Respond atomically.** The tracked state is persisted and immediately returned as `{ player: tracked, ...data, serverTime: now }`.

Because the helper always persists something, even rejected requests produce a clean previous-state record instead of leaving the database inconsistent.

**Section sources**
- [app.ts:258-325](file://apps/server/src/app.ts#L258-L325)
- [actions.ts:19-40](file://apps/server/src/actions.ts#L19-L40)

### Bearer-Token Middleware

Every `/api/*` route shares one authentication middleware. It reads the `Authorization` header, checks for the `Bearer ` prefix, slices off the first seven characters, looks up the token, and rejects unknown tokens with `401 { error: 'unauthorized' }`.

On success, the middleware sets `req.playerId` and `req.token`. Handlers that only need identity read `playerId`; those that need to broadcast or perform token-dependent work use `req.token`.

Some special-case read endpoints bypass authentication entirely because they return global service information rather than per-user state:

| Endpoint | Authentication | Reason |
|---|---|---|
| `/api/faction` | None | Returns faction pot sizes and rankings |
| `/api/season` | None | Returns campaign state, ranking, deadlines, and microseason information |
| `/api/desant` | Requires bearer token plus desant secret configured | Returns season finalization artifacts |
| `/api/state` | Requires bearer token | Returns a fully settled personal state |

**Section sources**
- [app.ts:62-100](file://apps/server/src/app.ts#L62-L100)

### Centralized Error Formatter

The last middleware converts Express errors into compact, machine-readable JSON:

| Condition | Status | Response |
|---|---:|---|
| JSON parse failure (`type === 'entity.parse.failed'`) | 400 | `{ error: "bad request" }` |
| Body exceeds 64 kb (`type === 'entity.too.large'`) | 413 | `{ error: "payload too large" }` |
| Unexpected exception | 500 | `{ error: "server error" }` |

The formatter does not override statuses already set by application handlers. A route that calls `res.status(400)` keeps its own code; only exceptions escaping into Express's error pipeline are caught. Because `express.json({ limit: '64kb' })` registers before the error handler, oversized bodies are converted to the uniform `413` envelope before reaching any route.

**Section sources**
- [app.ts:477-489](file://apps/server/src/app.ts#L477-L489)
- [index.ts:14-19](file://apps/server/src/index.ts#L14-L19)

### Special-Case Mutators Outside `act`

Three mutating endpoints implement their own settlement and persistence logic because they need cross-entity transactions or explicit pre-checks. They do not follow the `400 invalid action` contract and have their own status vocabulary:

| Endpoint | Behavior | Notable codes |
|---|---|---|
| `POST /api/auth` | Issues a session token and returns the newly created or existing player state | `400 faction required`, `400 invalid faction`, `401 unauthorized`, `500 server error` |
| `POST /api/mine` | Taps veins directly with batch limits, mine-limiter check, mega-vein roll, progress tracking, and `drops` emission | `400 bad taps`, `429 rate limit` |
| `POST /api/teleport/send` | Deposits ore only inside the deposit window, updates faction pots inside a transaction, and broadcasts the new pot | `403 deposit window closed`, `400 invalid action` |

Clients should not assume `{ player, ...data, serverTime }` is present on every mutation. The three wrappers above respond with `{ player: tracked, sent: units, serverTime: now }`, `{ player: state, drops, accepted, serverTime: now }`, or the auth-specific shape respectively.

**Section sources**
- [app.ts:38-60](file://apps/server/src/app.ts#L38-L60)
- [app.ts:102-247](file://apps/server/src/app.ts#L102-L247)
- [app.ts:337-363](file://apps/server/src/app.ts#L337-L363)

## Architecture Overview

The following diagram maps the concrete module relationships that support the action endpoints. Note that `SettleOptions` lives in `apps/server/src/actions.ts`, not in `@novus/shared`.

```mermaid
graph TB
    SharedTypes["@novus/shared<br/>StructuresId, ProcessorBranch,<br/>OreLevel, BaseColor,<br/>DailyContractKind, PlayerState"] --> Actions["app.ts<br/>route definitions + act helper"]
    SettleOptions["actions.ts<br/>SettleOptions interface + settle()"] --> Actions
    SharedBase["shared sim base<br/>energy accrual, sendOre,<br/>setAutoTap, autoTaps"] --> Actions
    SharedMining["shared sim mining<br/>oreKey, rollTap, storage,<br/>enhancer utilities"] --> Actions
    Repo["repo<br/>load, save, newId,<br/>playerIdByToken, createPlayer"] --> Actions
    Limiter["limiter<br/>TokenBucket"] --> MineHandler["POST /api/mine"]
    Auth["auth<br/>authenticate, verifyTelegram,<br/>verifyVk"] --> AuthRoute["POST /api/auth"]
    Factions["factions<br/>addToPot, read"] --> SendRoute["POST /api/teleport/send"]
    Season["season<br/>readSeason, readMicroSeasonState,<br/>ranking, runChipWar"] --> SeasonRoute["GET /api/season"]
    ChipWar["chipwar<br/>isDepositWindow, nextChipWarAt"] --> SendRoute
    Season --> SendRoute
```

**Diagram sources**
- [app.ts:1-55](file://apps/server/src/app.ts#L1-L55)
- [actions.ts:1-40](file://apps/server/src/actions.ts#L1-L40)
- [types.ts:1-134](file://shared/src/types.ts#L1-L134)
- [season.ts:1-58](file://apps/server/src/season.ts#L1-L58)

## Detailed Component Analysis

### Structure and Processor Construction

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/upgrade` |
| Authentication | Bearer token required |
| Body schema | `{ structure: StructureId }` where `StructureId ∈ 'storage' \| 'reactor' \| 'comm' \| 'teleport'` |
| Validations | `STRUCTURES.includes(structure)` guards the call; unrecognized keys return `null` |
| Error codes | `401 unauthorized`; `400 invalid action` when `structure` is unrecognized |
| Response shape | `{ player: tracked, serverTime: now }` |

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/processor/upgrade` |
| Authentication | Bearer token required |
| Body schema | `{ branch: ProcessorBranch }` where `ProcessorBranch ∈ 'auto' \| 'smelt'` |
| Validations | `PROCESSOR_BRANCHES.includes(branch)` guards the call; the target id is `` `processor-${branch}` `` |
| Error codes | `401 unauthorized`; `400 invalid action` when `branch` is unrecognized |
| Response shape | `{ player: tracked, serverTime: now }` |

Both routes delegate to `startBuild(state, target, now)`. The upgrade helper itself does not validate membership in `STRUCTURES` or `PROCESSOR_BRANCHES`; `act` records the previous state and returns `400` when the guard evaluates to falsy. Clients must treat that status as confirmation that no progression occurred.

The `StructureId` and `ProcessorBranch` enums come from `@novus/shared`, so duplicate string literals on the client side are unnecessary.

**Section sources**
- [app.ts:327-341](file://apps/server/src/app.ts#L327-L341)
- [types.ts:1-20](file://shared/src/types.ts#L1-L20)

### Drill Installation

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/teleport/receive-drill` |
| Authentication | Bearer token required |
| Body schema | none accepted; `req.body ?? {}` is passed through |
| Validations | Delegates entirely to `startDrillInstall(state, now)` |
| Error codes | `401 unauthorized`; `400 invalid action` when the drill cannot be installed |
| Response shape | `{ player: tracked, serverTime: now }` |

The helper still persists the previous state when `startDrillInstall` returns `null`, so repeated failures do not corrupt progress counters.

**Section sources**
- [app.ts:364-366](file://apps/server/src/app.ts#L364-L366)

### Auto Processing Switch

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/processor/auto` |
| Authentication | Bearer token required |
| Body schema | Either `{ mode: 'auto' }` or `{ level: OreLevel, color: BaseColor }` |
| Validations | `body.mode === 'auto'` takes the fast path; otherwise `ORE_LEVELS.includes(level)` and `ALL_COLORS.includes(color)` must pass |
| Special behavior | Both branches also reset `autoProcessAt: now`, preventing accumulated backlogs |
| Error codes | `401 unauthorized`; `400 invalid action` when level/color pair is invalid |
| Response shape | `{ player: tracked, serverTime: now }` |

The `autoProcessAt` reset is essential. Without it, switching to a different ore or toggling between `'auto'` and a fixed pair would compute a large elapsed window and trigger a burst of immediate processing attempts. Resetting to `now` turns the toggle into a deliberate manual trigger point instead of a passive timer restart.

| `body.mode` value | Resulting effect |
|---|---|
| `'auto'` | Enables automatic processing via `setAutoProcess(state, { mode: 'auto' })` |
| `{ level: N, color: C }` | Pins processing to ore key `N:C` after validating both parts |
| anything else | `apply` returns `null`, producing `400 invalid action` |

**Section sources**
- [app.ts:368-380](file://apps/server/src/app.ts#L368-L380)
- [types.ts:1-10](file://shared/src/types.ts#L1-L10)

### Smelting

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/smelt` |
| Authentication | Bearer token required |
| Body schema | `{ level: OreLevel, color: BaseColor, times?: number }` |
| Validations | `level ∈ ORE_LEVELS` and `color ∈ ALL_COLORS`; `times` is coerced with `Number(...)` |
| Rate cap | `Math.min(100, times)` prevents runaway batch smelts |
| Default | `times === undefined ? 1` |
| Error codes | `401 unauthorized`; `400 invalid action` when ore type is invalid |
| Response shape | `{ player: tracked, serverTime: now }` |

Capping at 100 protects against a forged `times` value larger than the stock pool. The cap is applied before calling `smelt`, so the underlying routine still sees a bounded integer. If coercion produces `NaN`, `ORE_LEVELS.includes(NaN)` fails and the whole call becomes a `400`.

**Section sources**
- [app.ts:382-391](file://apps/server/src/app.ts#L382-L391)

### Daily Contract Claims

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/daily/claim` |
| Authentication | Bearer token required |
| Body schema | `{ kind: 'mine' \| 'process' \| 'deposit' }` |
| Validations | `['mine', 'process', 'deposit'].includes(body.kind)` before calling `claimDailyContract` |
| Error codes | `401 unauthorized`; `400 invalid action` for unknown `kind` or already-completed contract |
| Response shape | `{ player: tracked, serverTime: now }` |

The `DailyContractKind` union matches the array literal exactly, so there is no separate runtime enum object in this route—the string list is the source of truth.

**Section sources**
- [app.ts:393-400](file://apps/server/src/app.ts#L393-L400)
- [types.ts:10-13](file://shared/src/types.ts#L10-L13)

### Batch Processing

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/process` |
| Authentication | Bearer token required |
| Body schema | `{ level: OreLevel, color: BaseColor }` |
| Validations | `level ∈ ORE_LEVELS` and `color ∈ ALL_COLORS`; stock at `oreKey(level, color)` must be at least `PROCESS_BATCH` |
| Special rejection behavior | Under-batch stock returns `null`, becoming `400 { error: 'invalid action' }` instead of silently succeeding |
| Enhanced output | `{ state, data: { enhancer } }` unwrapped by `act` |
| Response shape | `{ player: tracked, enhancer: Enhancer \| null, serverTime: now }` |

The minimum-stock guard is stricter than most other endpoints. Many mutations allow partial execution—for example, tapping with a nearly-full inventory still advances drills—but under-processing yields nothing, so rejecting early keeps the client contract simple: a successful response means a real batch was processed and an enhancer may have been produced.

**Section sources**
- [app.ts:402-414](file://apps/server/src/app.ts#L402-L414)
- [types.ts:1-6](file://shared/src/types.ts#L1-L6)

### Enhancer Merging

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/merge` |
| Authentication | Bearer token required |
| Body schema | `{ a: string, b: string }` where strings are enhancer ids |
| Validations | Passed verbatim to `mergeEnhancers(state, String(a), String(b))`; conversion suppresses non-string types but does not assert existence |
| Error codes | `401 unauthorized`; `400 invalid action` when ids do not exist or cannot merge |
| Response shape | `{ player: tracked, serverTime: now }` |

Unlike `/api/equip`, merging has no pre-check. Invalid identifiers are surfaced as the generic `400 invalid action`, which is appropriate because enhancement validity is inherently state-dependent—two items are simultaneously valid and unusable depending on whether either is currently equipped.

**Section sources**
- [app.ts:415](file://apps/server/src/app.ts#L415)

### Equip and Unequip

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/equip` |
| Authentication | Bearer token required |
| Body schema | `{ slot: number, id: string }` |
| Validations | `Number.isInteger(slot)` is mandatory; non-integer slots reject with `null → 400` |
| Error codes | `401 unauthorized`; `400 invalid action` when slot is not an integer |
| Response shape | `{ player: tracked, serverTime: now }` |

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/unequip` |
| Authentication | Bearer token required |
| Body schema | `{ id: string }` |
| Validations | Passed through to `unequipEnhancer`; coercion to `String(id)` avoids accidental numeric ids |
| Error codes | `401 unauthorized`; `400 invalid action` when the enhancer is not owned or is not equipped |
| Response shape | `{ player: tracked, serverTime: now }` |

The integer check on `equip` matters because JavaScript equality treats `'1' == 1` as true. Accepting arbitrary objects without `Number.isInteger` would let a caller equip at slot `undefined`, `NaN`, `-1`, or `"top-left"`; `equipEnhancer` would receive a non-number and the game's slot indexing would fail or corrupt state. Rejecting early produces the uniform `400 invalid action`.

**Section sources**
- [app.ts:416-422](file://apps/server/src/app.ts#L416-L422)

### Autotap Toggle

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/autotap` |
| Authentication | Bearer token required |
| Body schema | `{ on: boolean }` |
| Validations | `typeof body.on === 'boolean'` before `setAutoTap(state, on)` |
| Error codes | `401 unauthorized`; `400 invalid action` for non-boolean `on` |
| Response shape | `{ player: tracked, serverTime: now }` |

The boolean guard makes `true` behave differently from `1`, `"true"`, and `undefined`. Only an explicit boolean can change `state.autoTap`, which matters because the autotap loop compares the value at evaluation time when deciding how many paid taps to attempt.

**Section sources**
- [app.ts:423-425](file://apps/server/src/app.ts#L423-L425)
- [base.ts:96-99](file://shared/src/sim/base.ts#L96-L99)

### Autoscan Toggle

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/autoscan` |
| Authentication | Bearer token required |
| Body schema | `{ on: boolean }` |
| Validations | `typeof body.on === 'boolean'` before `setAutoScan(state, on)` |
| Settle options | `{ autoScan: false }` passed to `settle`, forcing the switch to take effect before energy accounting |
| Error codes | `401 unauthorized`; `400 invalid action` for non-boolean `on` |
| Response shape | `{ player: tracked, serverTime: now }` |

Disabling autoscan needs to happen before the energy calculation, otherwise the settled state used by later calculations would already assume scanning happened. Passing `autoScan: false` in `SettleOptions` forces that ordering regardless of whatever the last settled value held. Enabling autoscan is less sensitive because the scan decision occurs lazily; turning it off mid-process could otherwise pay for a scan that the caller immediately canceled.

```mermaid
flowchart TD
    Start(["Autoscan POST"]) --> Parse["Parse body.on"]
    Parse --> IsBoolean{"Is boolean?"}
    IsBoolean -->|No| Reject["400 invalid action"]
    IsBoolean -->|Yes| Settle["settle(..., { autoScan: false })"]
    Settle --> Apply["setAutoScan(state, on)"]
    Apply --> Track["trackProgress(before, state)<br/>syncPendingDrill"]
    Track --> Persist["save(ctx.db, tracked)"]
    Persist --> Respond["{ player, serverTime }"]
```

**Diagram sources**
- [app.ts:426-429](file://apps/server/src/app.ts#L426-L429)

### Radar Scanning

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/radar` |
| Authentication | Bearer token required |
| Body schema | none |
| Validations | `radarBlock(before)` evaluated before any scan is attempted, settling with `{ autoScan: false }` |
| Energy rule | Manual scans run before autoscan, so the manual scan cannot be preempted by automated consumption |
| Error codes | `400 { error: 'not enough energy' }`, `400 { error: 'max veins' }`, `400 { error: 'no free spot' }`, `401 unauthorized` |
| Response shape | `{ player: tracked, serverTime: now }` |

`radarBlock(state)` encodes three failure modes into a single discriminator, and the route translates each into a human-readable error string. When scanning proceeds, the result goes through `scanVein(state, ctx.rng, dailyYield(state))`, and a failed low-level attempt produces another `400 { error: 'no free spot' }`.

| `radarBlock` discriminator | HTTP code | Body | Meaning |
|---|---:|---|---|
| `'energy'` | 400 | `{ error: "not enough energy" }` | No funds to consume a vein or reserve space |
| `'limit'` | 400 | `{ error: "max veins" }` | Vein capacity exceeded |
| Missing | 400 | `{ error: "no free spot" }` | Lower-layer scan reported no assignable node |
| `null` | 200 | `{ player, serverTime }` | Scan succeeded |

Because the route explicitly saves the pre-scan state on each rejection branch, the database stays aligned with what the client believes happened.

**Section sources**
- [app.ts:431-454](file://apps/server/src/app.ts#L431-L454)

### Radar Upgrade

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/radar/upgrade` |
| Authentication | Bearer token required |
| Body schema | none |
| Validations | Delegates to `upgradeRadar(state)` |
| Error codes | `401 unauthorized`; `400 invalid action` when upgrade cost or prerequisites fail |
| Response shape | `{ player: tracked, serverTime: now }` |

**Section sources**
- [app.ts:456](file://apps/server/src/app.ts#L456)

### Command Readback

| Field | Value |
|---|---|
| Method | `GET` |
| Path | `/api/commands` |
| Authentication | Bearer token required |
| Body schema | none |
| Validations | None beyond auth and parsing |
| Response shape | `{ player, commands: Command[], slots: number, serverTime: now }` |

`slots` comes from `commandSlots(state)`, whose value depends on active equipment and season rules rather than being derived independently by the client. Clients should render available command slots from the server value instead of counting `state.weapons` locally, because ownership and slot availability can diverge during ownership transfers and seasonal resets.

**Section sources**
- [app.ts:458-464](file://apps/server/src/app.ts#L458-L464)

### Accept and Claim Commands

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/commands/accept` |
| Authentication | Bearer token required |
| Body schema | `{ id: string }` |
| Validations | `String(body.id)` before `acceptCommand(state, id, now)` |
| Error codes | `401 unauthorized`; `400 invalid action` for expired or absent commands |
| Response shape | `{ player: tracked, serverTime: now }` |

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/commands/claim` |
| Authentication | Bearer token required |
| Body schema | `{ id: string }` |
| Validations | `String(body.id)` before `claimCommand(state, id)` |
| Error codes | `401 unauthorized`; `400 invalid action` for already-claimed or unmatched commands |
| Response shape | `{ player: tracked, serverTime: now }` |

Accept and claim operate on the same persisted `Command` array but enforce different invariants. Tests in `apps/server/test/commands.test.ts` cover slot exhaustion, expiration, and reward attribution, which are the exact scenarios clients face when queuing large batches.

**Section sources**
- [app.ts:466-467](file://apps/server/src/app.ts#L466-L467)

### Weapon Purchase

| Field | Value |
|---|---|
| Method | `POST` |
| Path | `/api/buy-weapon` |
| Authentication | Bearer token required |
| Body schema | `{ weaponId: string }` |
| Validations | `WEAPONS.find(w => w.id === body.weaponId && w.faction === state.faction)` must match |
| Duplicate guard | `state.weapons.includes(weapon.id)` rejects owning weapons twice |
| Cost guard | `state.contribution >= weapon.cost` |
| Side effects | `weapons.push(weaponId)` and `contribution -= weapon.cost` |
| Error codes | `401 unauthorized`; `400 invalid action` for wrong faction, duplicates, or insufficient contribution |
| Response shape | `{ player: tracked, serverTime: now }` |

The weapon lookup requires both identifier and faction membership. A weapon belonging to another faction is indistinguishable from a nonexistent weapon from the client's perspective—both yield `400 invalid action`. That is acceptable because exposing "this item exists but belongs to someone else" would leak faction awareness; hiding the difference is the safer tradeoff.

The purchase mutates `weapons` and `contribution` inside a plain object spread rather than delegating to a dedicated domain function, so duplicate, faction, and budget checks must stay together in this route handler. Splitting them into multiple functions risks one check passing while the transactional update runs later.

**Section sources**
- [app.ts:469-476](file://apps/server/src/app.ts#L469-L476)
- [types.ts:34-40](file://shared/src/types.ts#L34-L40)

### Summary Matrix

| Method | Path | Requires Bearer | Key validations | Notable error codes | Primary response fields |
|---|---|---:|---|---|---|
| `POST` | `/api/upgrade` | Yes | `STRUCTURES.includes(structure)` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/processor/upgrade` | Yes | `PROCESSOR_BRANCHES.includes(branch)` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/teleport/receive-drill` | Yes | `startDrillInstall` invariants | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/processor/auto` | Yes | `mode` field or `level + color` subset | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/smelt` | Yes | `level ∈ ORE_LEVELS`, `color ∈ ALL_COLORS`, `times ≤ 100` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/daily/claim` | Yes | `kind ∈ ['mine','process','deposit']` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/process` | Yes | `level`, `color`, stock ≥ `PROCESS_BATCH` | `401`, `400 invalid action` | `player`, `enhancer`, `serverTime` |
| `POST` | `/api/merge` | Yes | String coercion of `a` and `b` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/equip` | Yes | `Number.isInteger(slot)` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/unequip` | Yes | Coerce `id` to string | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/autotap` | Yes | `typeof on === 'boolean'` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/autoscan` | Yes | `typeof on === 'boolean'`; `autoScan: false` settle flag | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/radar` | Yes | `radarBlock` resolved before energy spend | `400 not enough energy`, `400 max veins`, `400 no free spot` | `player`, `serverTime` |
| `POST` | `/api/radar/upgrade` | Yes | `upgradeRadar` invariants | `401`, `400 invalid action` | `player`, `serverTime` |
| `GET` | `/api/commands` | Yes | None beyond auth | `401` | `player`, `commands`, `slots`, `serverTime` |
| `POST` | `/api/commands/accept` | Yes | String coercion of `id` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/commands/claim` | Yes | String coercion of `id` | `401`, `400 invalid action` | `player`, `serverTime` |
| `POST` | `/api/buy-weapon` | Yes | faction match, no duplication, contribution sufficient | `401`, `400 invalid action` | `player`, `serverTime` |
| — | JSON body budget | All | 64 kb enforced by Express | `413 payload too large` | JSON error envelope |

### Global Endpoints

These read endpoints are worth mentioning because they share the `/api` path but deliberately avoid the auth requirement or the `act` contract:

| Method | Path | Authentication | Notes |
|---|---|---|---|
| `POST` | `/api/auth` | None | Issues token; returns `{ token, player, isNew, serverTime }` |
| `GET` | `/api/state` | Bearer token | Settles and persists; returns `{ player, serverTime }` |
| `POST` | `/api/mine` | Bearer token | Full tap batch; returns `429 rate limit` instead of `400` |
| `POST` | `/api/teleport/send` | Bearer token | Deposit-window gated; broadcasts faction pot |
| `GET` | `/api/faction` | None | Returns `{ factions, ranking }` |
| `GET` | `/api/season` | None | Returns `{ season, ranking, nextChipWarAt, depositOpen, microSeason, serverTime }` |
| `GET` | `/api/desant` | Bearer token | Returns `{ token, place, multiplier, final }` or `409`/`503` |

**Section sources**
- [app.ts:38-60](file://apps/server/src/app.ts#L38-L60)
- [app.ts:102-116](file://apps/server/src/app.ts#L102-L116)
- [app.ts:478-488](file://apps/server/src/app.ts#L478-L488)

## Season Read Response

The `/api/season` handler is the single point where campaign-wide state and the weekly microseason context are published to the client. It takes no authentication and returns top-level `season`, `ranking`, `nextChipWarAt`, `depositOpen`, `microSeason`, and `serverTime` fields. The response does not propagate `createdAt` or `startedAt` unless the client is prepared to interpret them, because those timestamps are primarily anchors for external tools.

### Top-Level Shape

| Field | Source | Meaning |
|---|---|---|
| `season.state` | `readSeason(ctx.db)` | Lifecycle phase — `'pending'`, `'active'`, or `'ended'` |
| `season.startedAt` | Row column | First chip-war time after launch |
| `season.endedAt` | Row column | Campaign close time |
| `ranking` | `ranking(ctx.db)` | Sorted faction entries with `faction`, `place`, `score`, and `multiplier`; empty while `state === 'pending'` |
| `nextChipWarAt` | `nextChipWarAt(now)` | Timestamp of the upcoming chip-war event |
| `depositOpen` | `isDepositWindow(now)` | Whether the deposit gate is open right now |
| `microSeason` | `readMicroSeasonState(ctx.db, now)` | Weekly microseason context described below |
| `serverTime` | `ctx.now()` | Authoritative wall-clock used for expiry calculations |

### Microseason Fields

`readMicroSeasonState(db, now)` composes a weekly view from two tables. The current week's aggregate and the last closed week's result are merged into one response object:

| Field | Type | Meaning |
|---|---|---|
| `idx` | `number` | Microseason index derived from `microSeasonIndexOf(now)` |
| `gains` | `Record<FactionId, number>` | Accumulated `season_score` increase credited to each faction during the current microseason |
| `winner` | `FactionId \| null` | Faction id that won the *last* closed microseason, or `null` if no microseason has closed yet |
| `winnerClosedAt` | `number \| null` | Close timestamp of that winning microseason, or `null` |
| `winnerActive` | `boolean` | `winner !== null && isSunday(now)` — whether the winner's bonus is currently resolving |
| `nextBonusAt` | `number` | Midnight UTC of the following day; the next moment the daily bonus window changes |

The `winner` value comes from `lastClosedMicroSeason(db)`, whose query orders `closed_at DESC, idx DESC` and reads the `winner` column from the matching `microseasons` row. Each microseason's `gains` are assembled by joining `microseason_gains` on the same `idx`; an empty gains map is seeded with one zero entry per faction so callers never branch on an absent key. The winning faction is selected by highest aggregate gain, with ties resolved by the full season ranking (season score first, then `drill5_count`, then earliest `scoreReachedAt`).

| Call site | Used field | Effect |
|---|---|---|
| `GET /api/season` | `idx`, `gains`, `winner`, `winnerClosedAt`, `winnerActive`, `nextBonusAt` | UI shows the current week, the last champion banner, and the deadline until the next daily bonus |
| `POST /api/teleport/send` | `winnerActive && winner === faction` | Calls `sendOre(state, amount, now, isWinner)` so deposits land during a Sunday win bonus |
| WS subscribers | Published microseason deltas | Receive the closed microseason summary including `winner`, `closedAt`, and `gains` |

Note that `GET /api/season` passes the `now` value from the server's clock directly into `readMicroSeasonState`. There is no request-local clock negotiation, so clients must compare their local `Date.now()` drift against `serverTime` when they reason about `nextBonusAt` or `winnerActive` themselves.

### Calendar Multiplier Behavior

The microseason week runs from Saturday 17:00 UTC to the next Saturday 17:00 UTC, using `WEEK_MS` spacing anchored at `MICROSEASON_ANCHOR_MS`. Daily boundaries sit at 00:00 UTC (`DAY_MS`), and weekday numbers are computed as `(floor(now / DAY_MS) + 3) % 7`, making Monday index 0. Because the microseason increments on chip-wars rather than midnight, the effective alignment is "seven consecutive chip-wars starting from the anchor."

The weekly multiplier design is documented in the month pacing spec and tested against expected EV corridors. Color days multiply the base amount ×2, Friday increases rare chance by 1.5×, and Sunday adds a flat +25% base plus a +25% contribution bonus for the winning faction. These multipliers do not multiply each other: a color day leaves rare chance untouched, and Friday touches only the base-color tier. Neither contributes to `season_score`; only the raw chip-war pot transfer is recorded there.

| Day | Bonus | Where applied | Weekly factor |
|---|---|---|---|
| Mon–Thu | Color days — black, blue, green, red each ×2 to ore count | `rollTap` `base.amount` | `F_color = 8/7 ≈ 1.143` per color |
| Fri | Rare ×1.5 (12% → 18%) | `rareChance` before daily `yieldMul` | `F_rare = 7.5/7 ≈ 1.071` |
| Sat | Large chip-war at 17:00 UTC, microseason tally | — | — |
| Sun | Base +25% to all; winner gets pennant and +25% contribution | `rollTap` base; contribution delta | `F_base += 1.25/7` |

Weekly totals evaluate to approximately `F_base = 8.25/7 ≈ 1.179` and `F_rare = 7.5/7 ≈ 1.071`, keeping the expected-value corridors of 30–35 / 20–28 / 11–16 intact. Adding a resource-based winner ×2 or expanding Sunday's +25% into the rare tier moves EV out of the corridor and requires a balancing revision; this is precisely why `winnerActive` is exposed as a binary signal to clients rather than baking the multiplier into the API payload itself. Readers should consult the pacing specification for the full EV matrices and the `pacing-ev` test suite for the accepted boundaries.

**Section sources**
- [app.ts:440-454](file://apps/server/src/app.ts#L440-L454)
- [season.ts:41-58](file://apps/server/src/season.ts#L41-L58)
- [season.ts:80-106](file://apps/server/src/season.ts#L80-L106)
- [season.ts:108-134](file://apps/server/src/season.ts#L108-L134)
- [novus9-month-pacing-design.md:379-451](file://docs/superpowers/specs/2026-12-16-novus9-month-pacing-design.md#L379-L451)
- [data-model.md:20-25](file://docs/wiki/data-model.md#L20-L25)
- [season.test.ts:301-343](file://apps/server/test/season.test.ts#L301-L343)

## Dependency Analysis

The endpoint layer has low coupling with simulation internals: routes import pure functions such as `setAutoTap`, `setAutoScan`, `smelt`, `processOre`, `mergeEnhancers`, `equipEnhancer`, `unequipEnhancer`, `acceptCommand`, `claimCommand`, `upgradeRadar`, and `radarBlock`. These functions never read or write `req`, `res`, or `ctx`, which lets the shared test suite under `shared/test` simulate state transitions without spinning up Express.

The most important transitive dependency is `@novus/shared`. Its exported unions appear in almost every route:

| Shared type | Used by |
|---|---|
| `StructuresId` | `/api/upgrade` guard and upgrade target template |
| `ProcessorBranch` | `/api/processor/upgrade` and the `` `processor-${branch}` `` target |
| `OreLevel` | `/api/smelt`, `/api/process`, `/api/processor/auto` |
| `BaseColor` | Same processing paths and radar color enforcement |
| `DailyContractKind` | `/api/daily/claim` |
| `PlayerState` | Settlement signatures, progress tracking, and every response payload |

`SettleOptions` is a local definition in `apps/server/src/actions.ts`, imported back into `app.ts`, and controls settle-time features such as `autoScan`. That placement keeps the server-only settle flags out of the shared package boundary.

```mermaid
graph LR
    App["apps/server/src/app.ts<br/>routes + act"] --> Shared["@novus/shared<br/>sim functions + types"]
    App --> Actions["apps/server/src/actions.ts<br/>SettleOptions + settle"]
    App --> Repo["apps/server/src/repo.ts"]
    App --> Limiter["apps/server/src/limiter.ts"]
    App --> AuthMw["apps/server/src/auth.ts<br/>Bearer resolver"]
    App --> Config["apps/server/src/config.ts"]
    App --> Season["apps/server/src/season.ts"]
    App --> ChipWar["apps/server/src/chipwar.ts"]
    App --> Factions["apps/server/src/factions.ts"]
    Shared --> Types["shared/src/types.ts"]
    Shared --> Mining["shared/src/sim/mining.ts"]
    Shared --> Base["shared/src/sim/base.ts"]
```

**Diagram sources**
- [app.ts:1-55](file://apps/server/src/app.ts#L1-L55)
- [actions.ts:1-40](file://apps/server/src/actions.ts#L1-L40)
- [types.ts:1-134](file://shared/src/types.ts#L1-L134)
- [season.ts:1-58](file://apps/server/src/season.ts#L1-L58)

Circular risk is contained because the server imports simulation helpers but never the reverse; the shared package has no knowledge of Express, databases, sessions, or seasons. Adding cross-imports in either direction is the primary maintenance hazard to avoid.

**Section sources**
- [app.ts:1-55](file://apps/server/src/app.ts#L1-L55)
- [actions.ts:1-40](file://apps/server/src/actions.ts#L1-L40)
- [types.ts:1-134](file://shared/src/types.ts#L1-L134)

## Performance Considerations

| Area | Current behavior | Guidance |
|---|---|---|
| Body size | 64 kb hard ceiling set by `express.json({ limit: '64kb' })` | Keep bulk bodies small; large inventories should paginate rather than serialize wholesale |
| Tuning | No per-endpoint body-size limits | Add route-specific limits only if a specific endpoint begins accepting oversized arrays |
| Settlement | Every mutation settles from the previous persisted row | Avoid long-running `apply` implementations; the locked-in snapshot remains stable regardless of request duration |
| Persistence | One write per accepted mutation | Group operations on the client and submit once where the API offers no transactional multi-action endpoint |
| Rate limiting | Tap volume limited per player by `TokenBucket(TAP_RATE_LIMIT)` | Non-tap actions intentionally skip the limiter; heavy readbacks should be cached by the client |
| Radar batching | No batch radar scanning endpoint | Clients should emit one scan per requested vein to respect `max veins` |
| Autoprocess batching | `smelt` caps `times` at 100; `process` enforces `PROCESS_BATCH` minimum | Large clients should coalesce multiple smelts into separate sequential calls rather than sending extreme counts |
| JSON parsing cost | Entire body parsed into memory before any route runs | The 64 kb budget bounds worst-case memory; shrinking bodies reduces GC pressure |
| Explicit handlers | `/api/mine` reserves bucket allowance before tapping | Do not emulate the reserve-and-roll pattern unless you also hold the limiter slot, or you will leak allowed taps |
| Broadcast cost | `/api/teleport/send` broadcasts one `faction` message per deposit | High-volume deposits are naturally gated by the deposit window; avoid external loops that repeatedly resend the same action |
| Season read | `ranking(ctx.db)` re-executes a join + sort on every request | Cache on the client for several seconds; `ranking` only changes on chip-war events |
| Microseason state | `readMicroSeasonState` joins `microseasons` and `microseason_gains` per call | Cheap relative to other queries, but avoid polling faster than the chip-war cadence |
| Winner-active branch | `POST /api/teleport/send` evaluates `winnerActive` per request | Correct per-request semantics; a short-lived Sunday wins correctly without stale flag leakage |

Because `act` always writes the *previous* state before returning `400`, rejected batches avoid partial writes. Clients benefit from treating `400` as "transaction rolled back" rather than "partial success." The same defensive persistence applies to `/api/radar` and `/api/teleport/send`, where the pre-failure snapshot is explicitly saved in every rejection branch.

## Troubleshooting Guide

### All Mutations Return `400 invalid action`

This is the most common symptom and usually indicates one of three problems:

| Symptom | Likely cause | Resolution |
|---|---|---|
| Random failures at startup | Timestamp or RNG mismatch between client and server settlement | Ensure client and server agree on `now`; settlement is deterministic only when both states advance identically |
| Persistent rejection on every call | Bearer token expired or detached | Re-request `/api/auth`; do not reuse stale headers |
| Consistent rejection on one endpoint | `apply` detected invalid input | Compare the request against the body schemas above; remember that `level` and `color` must survive `Number()` coercion |

When debugging a persistent rejection, compare the client's last known `player.serverTime` against the response's. A gap longer than a second suggests clock skew affecting `autoProcessAt`, `autoTapAt`, and settlement drift.

### `401 unauthorized` Without a Clear Header

Inspect `Authorization` casing. The matcher is case-sensitive and expects exactly `Bearer <token>`; `bearer`, double spaces, or trailing whitespace reduce the slice to an empty token, which fails `playerIdByToken`. Also confirm the platform session has not been invalidated on the server.

### JSON Parser Errors Become `400 bad request`

This occurs when the request body is malformed JSON. Verify content-type and that the serializer has not emitted trailing commas or unquoted keys. Note that this conversion is applied only to exceptions escaping Express's normal error handling; successfully parsed but semantically invalid bodies continue into the route, where they become `400 invalid action`.

### `413 payload too large`

The entire request body, including arrays of mined ore and stored items, counts toward the 64 kb limit. The typical fix is to avoid serializing the full inventory on each operation and instead transmit deltas.

### Radar Reports `no free spot` Despite Visible Veins

The upper check (`radarBlock`) may report `energy` or `limit`, while the lower check reports `no free spot`. Compare the two responses carefully. A `400` from the first branch means the scan never ran; a second `400` means the scan did run but found no assignable node under `dailyYield`. Increasing radar level improves reservation ability but does not guarantee availability against competing requests.

### Autoscan Change Does Not Take Effect Immediately

Forgetting to pass `{ autoScan: false }` to settle means the prior settled state still assumes a scan will occur. Routes that gate user preference before energy spending must use the settle option; routes that only observe the setting afterward can omit it. The current `/api/autoscan` implementation follows the stricter pattern, which is the safer default.

### `buy-weapon` Fails Despite Knowing the ID

The route matches on both `id` and `faction`. A correct-looking ID still rejects if the requesting player's faction differs from the weapon's assigned faction. Check that the client selects weapons through a filtered shop backed by the same `WEAPONS` dataset.

### `429 rate limit` on Mine

Rate limiting is scoped to `/api/mine` only. Other endpoints never return `429`; they proceed normally. A `429` carries `{ error: 'rate limit', allowed }` so the client can back off to the permitted number of taps rather than retrying unchanged.

### Non-Uniform Mutation Responses

Not every mutation returns `{ player, ...data, serverTime }`. `POST /api/auth` returns `{ token, player, isNew, serverTime }`, `POST /api/mine` returns `{ player, drops, accepted, serverTime }`, and `POST /api/teleport/send` returns `{ player, sent, serverTime }`. Relying on a single schema across all paths is a common source of parsing bugs on the client.

### Season Endpoint Returns Unexpected `microSeason.winnerActive`

`winnerActive` is true only when a microseason has already closed *and* the current moment falls on Sunday (`isSunday(now)`). Calling it at any other time yields `false` even for a previously crowned faction, which is intentional — the Sunday-only contribution bonus has not entered the resolution window yet. Compare `serverTime` against the client clock when diagnosing apparent staleness.

### `GET /api/season` Has No Ranking Rows During Initialization

`ranking(ctx.db)` returns an empty array until `readSeason(ctx.db).state !== 'pending'`. A fresh deployment therefore publishes `[]` until the first chip-war crosses the activation threshold. Clients should treat an empty ranking as "pre-launch" rather than an error, and should fall back to local defaults until the first non-empty response arrives.

**Section sources**
- [app.ts:62-100](file://apps/server/src/app.ts#L62-L100)
- [app.ts:258-325](file://apps/server/src/app.ts#L258-L325)
- [app.ts:431-476](file://apps/server/src/app.ts#L431-L476)
- [app.ts:477-489](file://apps/server/src/app.ts#L477-L489)
- [app.ts:440-454](file://apps/server/src/app.ts#L440-L454)
- [season.ts:108-134](file://apps/server/src/season.ts#L108-L134)

## Conclusion

Every mutating action endpoint in `createApp` converges on the same small contract: authenticate, settle, apply, guard, persist, and respond. The `act` helper standardizes rejection behavior so that frontend code handles a single `400 invalid action` case for all validation failures, while more nuanced semantics—such as radar block reasons, processing thresholds, autoprocess backlog prevention, and settle-time scan disabling—are expressed in `apply` and `SettleOptions` rather than in route boilerplate.

For maintainers adding a new action, the recommended checklist is:

1. Import the domain function from `@novus/shared` and accept `PlayerState` plus the typed body fragment.
2. Reject with `null` for every validation failure so `act` produces the documented `400 invalid action`.
3. Return unwrapped `PlayerState` unless the function genuinely produces extra client data, in which case wrap as `{ state, data }`.
4. Use `{ autoScan: false }` in `SettleOptions` whenever the route changes a scan-related preference before energy is spent.
5. Never bypass `act` for ordinary mutations; use an explicit handler only when settle ordering, nested transactions, or broadcasting must differ.
6. Record the invariant under test in `apps/server/test` alongside the endpoint's behavior, following the conventions established by `auth.test.ts`, `commands.test.ts`, `mine.test.ts`, `seasonTick.test.ts`, `repo.test.ts`, `limiter.test.ts`, and `season.test.ts`.
7. Cross-link newly documented read-only response fields to their backing query in `apps/server/src/season.ts`, especially columns populated by `microseasons` and `microseason_gains`, so readers can trace the published `winner`, `winnerClosedAt`, `winnerActive`, and `nextBonusAt` values back to the database and into the weekly multiplier behavior documented in the month pacing specification.

The resulting system has intentionally conservative boundaries: a malformed body, an expired token, an out-of-stock process call, a duplicated weapon, a blocked radar query, and a microseason banner displayed outside Sunday all collapse into clear, predictable responses instead of leaking state inconsistencies or raising unhandled exceptions.