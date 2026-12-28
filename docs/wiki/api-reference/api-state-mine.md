---
title: "State & Mine Submission"
source: qoder-repowiki
slug: "api-state-mine"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "api-reference"
---
# State & Mine Submission

<cite>
**Referenced Files in This Document **
- [app.ts](../../../apps/server/src/app.ts)
- [mine.test.ts](../../../apps/server/test/mine.test.ts)
- [commands.test.ts](../../../apps/server/test/commands.test.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [commands.ts](../../../shared/src/sim/commands.ts)
- [config.ts](../../../shared/src/config.ts)
- [limiter.ts](../../../apps/server/src/limiter.ts)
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

Novus-9’s core single-player loop is centered around tapping veins to mine ore. The client triggers this interaction through two HTTP endpoints:

- `GET /api/state` — returns the player’s current state after advancing it to the current server time.
- `POST /api/mine` — submits a batch of taps and returns the ore actually credited to the player plus an accepted-count reflecting rate limiting.

Together these endpoints form a settle → process → save cycle that guarantees persistent, deterministic game state, while exposing enough information for the client to render drops, progress commands, mega-vein events, and daily counters consistently with server time.

This document focuses on those two endpoints, their request/response contracts, validation rules, settlement pipeline, and the shared simulation functions they call from `shared/src/sim`. It also links to baseline test expectations so developers can reason about behavior without guessing.

## Project Structure

The relevant server routing and state logic live in `apps/server/src`, but almost all game rules are centralized in `shared/src/sim`, which both the server and tests depend on.

```mermaid
graph TB
    Client["Game client"] --> Route["Express route handlers<br/>apps/server/src/app.ts"]
    Route --> Auth["Bearer token auth middleware"]
    Route --> StateRoute["GET /api/state"]
    Route --> MineRoute["POST /api/mine"]
    StateRoute --> Settle["settle(...)"]
    MineRoute --> Validate["Validation<br/>MAX_TAP_BATCH, veinTaps schema"]
    Validate --> Limit["TokenBucket.take(...)"]
    Limit --> Settle
    Settle --> Load["load(ctx.db, playerId)"]
    Settle --> Save["save(ctx.db, state)"]
    MineRoute --> Sim["Shared simulation functions<br/>shared/src/sim/*"]
    Sim --> Mining["mining.ts"]
    Sim --> MegaVein["megavein.ts"]
    Sim --> Veins["veins.ts"]
    Sim --> Base["base.ts"]
    Sim --> Commands["commands.ts"]
    Sim --> Config["config.ts"]
```

**Diagram sources**
- [app.ts:1-489](../../../apps/server/src/app.ts#L1-L489)
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)
- [base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [config.ts:1-244](../../../shared/src/config.ts#L1-L244)

### Relevant Source Locations

| Concern | Primary file | Notes |
|---|---|---|
| Express app and routes | [app.ts](../../../apps/server/src/app.ts) | Bearer middleware, `/api/state`, `/api/mine`, body parsing error handling |
| Tap and storage simulation | [mining.ts](../../../shared/src/sim/mining.ts) | `rollTap`, `applyTapCredited`, `storageCapacity`, `storageUsed`, `syncPendingDrill` |
| Mega-vein simulation | [megavein.ts](../../../shared/src/sim/megavein.ts) | `megaVeinActive`, `rollMegaVein`, `applyMegaHit`, `applyMegaMiss` |
| Vein management | [veins.ts](../../../shared/src/sim/veins.ts) | `consumeVein`, `consumeAnyVein`, `veinAt`, `freeVeinSpots` |
| Auto-tap, energy, contribution | [base.ts](../../../shared/src/sim/base.ts) | `applyAutoTaps`, `sendOre`, `contributionFor` |
| Commands and progress tracking | [commands.ts](../../../shared/src/sim/commands.ts) | `trackProgress`, `syncPendingDrill`, `acceptCommand`, `claimCommand` |
| Balance constants | [config.ts](../../../shared/src/config.ts) | `MAX_TAP_BATCH`, `STORAGE_CAPACITY`, `MEGA_VEIN_*` |
| Per-player tap throttling | [limiter.ts](../../../apps/server/src/limiter.ts) | `TokenBucket`, refillable over configured seconds |

**Section sources**
- [app.ts:1-200](../../../apps/server/src/app.ts#L1-L200)
- [config.ts:180-244](../../../shared/src/config.ts#L180-L244)

## Core Components

The read/write game-play endpoints rely on four cooperating layers:

1. **Authentication layer** — extracts and validates the `Authorization: Bearer <token>` header before any business endpoint runs. A missing or expired token produces a 401 response.
2. **Request validation layer** — enforces `taps`, optional `megaHits`, and optional `veinTaps` schemas before touching persistent state.
3. **Rate-limiting layer** — uses a `TokenBucket` configured by the application context; the returned `accepted` field reflects how many taps were actually allowed, not necessarily the requested amount.
4. **Simulation layer** — pure functions in `shared/src/sim` mutate player state deterministically given RNG and timestamps.

Because every write path calls `settle(...)` before mutation and `save(...)` before responding, callers always observe a version-of-record consistent with server time and the most recent RNG outcomes.

**Section sources**
- [app.ts:55-75](../../../apps/server/src/app.ts#L55-L75)
- [app.ts:115-180](../../../apps/server/src/app.ts#L115-L180)
- [config.ts:220-244](../../../shared/src/config.ts#L220-L244)

## Architecture Overview

Both endpoints follow the same basic transaction pattern, with different post-settlement behavior.

```mermaid
flowchart TD
    Start(["HTTP request"]) --> ParseBody["Parse JSON body"]
    ParseBody --> ParseError{"Parse error?"}
    ParseError -->|Yes| BadRequest["400 { error: 'bad request' }"]
    ParseError -->|No| Auth["Validate Bearer token"]
    Auth --> TokenOk{"Valid and active?"}
    TokenOk -->|No| Unauthorized["401 { error: 'unauthorized' }"]
    TokenOk -->|Yes| Route{"Which endpoint?"}
    Route -->|GET /api/state| SettleState["settle(load(playerId), now, rng, newId)\nsave(ctx.db, state)"]
    Route -->|POST /api/mine| ValidateMine["Validate taps, megaHits, veinTaps"]
    SettleState --> RespondState["200 { player, serverTime }"]
    ValidateMine --> TakeLimit["ctx.limiter.take(playerId, requested, now)"]
    TakeLimit --> AllowedLess{"allowed < requested ?"}
    AllowedLess -->|Yes| PreSave["save(ctx.db, pre-limits state)"]
    PreSave --> RateLimit["429 { error: 'rate limit', allowed }"]
    AllowedLess -->|No| Loop["Per-tap settlement loop"]
    Loop --> CheckStorage{"storageUsed >= capacity ?"}
    CheckStorage -->|Yes| StopLoop["End loop early"]
    CheckStorage -->|No| Apply["Apply mega hit, vein tap,<br/>applyTapCredited, mega miss"]
    Apply --> UpdateDrops["Accumulate credited drops"]
    UpdateDrops --> Loop
    StopLoop --> Daily["Update daily.taps and daily.mined"]
    UpdateDrops --> Daily
    Daily --> Progress["trackProgress(beforeTaps, state)"]
    Progress --> SyncDrill[\"syncPendingDrill(state)\"]
    SyncDrill --> MegaRoll["rollMegaVein(state, performed, rng, now, newId)"]
    MegaRoll --> SaveMine["save(ctx.db, state)"]
    SaveMine --> RespondMine["200 { player, drops[], accepted, serverTime }"]
```

**Diagram sources**
- [app.ts:115-260](../../../apps/server/src/app.ts#L115-L260)
- [mining.ts:100-178](../../../shared/src/sim/mining.ts#L100-L178)
- [megavein.ts:48-102](../../../shared/src/sim/megavein.ts#L48-L102)
- [veins.ts:96-161](../../../shared/src/sim/veins.ts#L96-L161)

## Detailed Component Analysis

### GET /api/state

The state endpoint performs a minimal but deliberate three-step chain: load, settle, save.

#### Request contract

| Field | Value |
|---|---|
| Method | `GET` |
| Path | `/api/state` |
| Authorization | Required: `Authorization: Bearer <token>` |
| Body | None |

#### Behavior

1. Extract `now()` from the application context.
2. Resolve `playerId` from the Bearer header via the shared authentication middleware.
3. Call `settle(load(ctx.db, playerId), now, ctx.rng, newId)`, which advances energy accrual, command TTLs, mega-vein expiry, and other time-dependent fields.
4. Persist the settled state immediately.
5. Return `{ player: state, serverTime: now }`.

The save step is intentional cache-refresh behavior. Because `settle` mutates time-sensitive fields such as `energy`, `autoTapAt`, `daily`, `commands.expiresAt`, and potentially clears expired mega-veins, calling it without saving would make the persisted record drift out of sync with the current timestamp. Saving ensures that subsequent calls — including the first one after `POST /api/mine` — read a version-of-record already consistent with server time and RNG-driven state transitions.

The response includes:

| Field | Type | Meaning |
|---|---|---|
| `player` | Object | Complete settled `PlayerState`, including stock, daily counters, structures, commands, mega-vein, and veins |
| `serverTime` | number | Server-mutated clock used to derive settlement results |

#### Why this matters

Clients use this endpoint as the authoritative snapshot before tapping. By persisting the settled state here, the server avoids a race where a late writer would overwrite freshly advanced time data produced by later writes.

**Section sources**
- [app.ts:108-116](../../../apps/server/src/app.ts#L108-L116)
- [base.ts:40-47](../../../shared/src/sim/base.ts#L40-L47)
- [mine.test.ts:65-78](../../../apps/server/test/mine.test.ts#L65-L78)

### POST /api/mine

The mine endpoint is the write half of the tap-to-mine loop. It accepts batches of taps, settles them under storage-gating and rate limiting, credits only ore that fit into storage, tracks command progress, rolls mega-vein events once per batch, and persists the result.

#### Request envelope

| Field | Required? | Type | Validation |
|---|---:|---|---|
| `taps` | Yes | positive integer | `Number.isInteger(taps) && taps > 0 && taps <= MAX_TAP_BATCH` |
| `megaHits` | No | integer | Must be `>= 0` and `<= taps` |
| `veinTaps` | No | array | Length `<= taps`; each entry must have integer `spot` in `0..nodeCount-1` and integer `count > 0`; sum of all counts plus `megaHits` must equal `taps` |

If `veinTaps` is omitted, taps fall back to consuming any available vein in list order. When present, entries map specific asteroid spots to tap counts.

#### Validation outcomes

| Condition | Response |
|---|---|
| `taps` absent, non-integer, zero, negative, or above `MAX_TAP_BATCH` | `400 { error: 'bad taps' }` |
| `megaHits` present but non-integer, negative, or greater than `taps` | `400 { error: 'bad taps' }` |
| `veinTaps` not an array, longer than `taps`, malformed entry, or mismatched claim sum | `400 { error: 'bad taps' }` |
| Malformed JSON body | `400 { error: 'bad request' }` |
| Payload larger than 64 KB | `413 { error: 'payload too large' }` |
| Missing or expired Bearer token | `401 { error: 'unauthorized' }` |

The string, boolean, `null`, fractional, zero, and out-of-range `taps` values are all rejected as invalid rather than silently coerced. The maximum batch is bounded by `MAX_TAP_BATCH`, currently 40.

#### Settlement sequence

```mermaid
flowchart LR
    SubStart["POST /api/mine"] --> Load["Load + settle"]
    Load --> Valid["Validate taps, megaHits, veinTaps"]
    Valid --> Limit["ctx.limiter.take(playerId, requested, now)"]
    Limit --> Gate{"allowed == requested ?"}
    Gate -->|No| PreSave["save(pre-limits state)"]
    PreSave --> Reject["429 { error: 'rate limit', allowed }"]
    Gate -->|Yes| Init["drops = [], megaLeft = claimedMega,<br/>claimIndex = 0, performed = 0"]
    Init --> LoopGuard{"i < allowed<br/>and not full storage"}
    LoopGuard -->|No| Counters["Update daily.taps and daily.mined"]
    LoopGuard -->|Yes| MegaBranch{"megaLeft > 0<br/>and megaVeinActive"}
    MegaBranch -->|Yes| Hit["applyMegaHit(state, now)"]
    Hit --> Drops["Append credited mega-drops"]
    Drops --> Increment["performed++"]
    Increment --> LoopGuard
    MegaBranch -->|No| VeinBranch["Resolve vein: explicit claim or consumeAnyVein"]
    VeinBranch --> TappedCheck{"Vein present?"}
    TappedCheck -->|No| LoopGuard
    TappedCheck -->|Yes| Credit["applyTapCredited(rollTap(...))"]
    Credit --> MissCheck["applyMegaMiss(state, now)"]
    MissCheck --> Append["Append credited ordinary drops"]
    Append --> Increment
    Counters --> Track["trackProgress(beforeTaps, state)"]
    Track --> Drill["syncPendingDrill(state)"]
    Drill --> MegaRoll["rollMegaVein(state, performed, rng, now, newId)"]
    MegaRoll --> Persist["save(ctx.db, state)"]
    Persist --> Respond["200 { player, drops[], accepted: allowed, serverTime: now }"]
```

**Diagram sources**
- [app.ts:117-260](../../../apps/server/src/app.ts#L117-L260)
- [mining.ts:100-178](../../../shared/src/sim/mining.ts#L100-L178)
- [megavein.ts:83-102](../../../shared/src/sim/megavein.ts#L83-L102)
- [veins.ts:96-161](../../../shared/src/sim/veins.ts#L96-L161)

#### Storage gating

Before processing any individual tap, the handler checks whether `storageUsed(state) >= storageCapacity(state)`. If the inventory is full:

- The per-tap loop terminates.
- No veins or mega-vein HP are consumed.
- No drops are appended.
- Daily counters are still updated with `performed`, which will be zero if the store was already full when the first tap was reached.
- Command progress, pending drill sync, mega-vein rolling, and persistence all run normally using the unmodified pre-loop state as `beforeTaps`.

This prevents clients from wasting taps when inventory cannot accept ore. Ore skipped because of a full store is intentionally excluded from the `drops` array, because showing a credit animation for resource the player did not receive would be misleading.

#### Mega-vein branch

When `megaLeft > 0` and `megaVeinActive(state.megaVein, now)`:

1. `applyMegaHit` generates guaranteed drops across all base colors at the current drill-derived level.
2. Drops are credited only if they fit into remaining storage capacity.
3. `megaLeft` is decremented.
4. The loop continues without invoking ordinary vein consumption.

If the client reports a megavein hit against an expired or dead vein, that megavein counter is still consumed but falls through to ordinary vein consumption instead of being rejected outright.

#### Ordinary vein branch

Otherwise, the handler resolves the target vein:

- With explicit `veinTaps`, claims advance through parsed spot/count entries until the next non-zero claim is found.
- With no explicit mapping, `consumeAnyVein` consumes the first available vein.
- `veinAt` looks up the vein by spot.
- `consumeVein` decrements or removes an exhausted vein.

If no vein exists at the expected spot, the tap is skipped entirely and nothing advances toward `performed`.

The vein color observed before consumption determines whether the tap produces only that vein’s color during `rollTap`.

#### Credits and daily counters

Ordinary taps use the credited variants rather than unconditional deposit:

- `rollTap` chooses ore level, base color, and possible rare drop; when a vein color is provided, `rollTap` forces level `drill + 1` and the vein’s own color instead of rolling level or color.
- `applyTapCredited` stores ore in `state.mined` and `state.stock`, returning only the dropped amounts that fit into remaining capacity.
- After the loop, `daily.taps` is incremented by `performed`, and `daily.mined` is increased by the total amount of ore in `drops`.

Note that `rollTap` is invoked using a cloned state where `daily.taps` has already been advanced by `performed`, so daily yield thresholds inside the loop reflect taps completed earlier in the same batch.

#### Progress tracking and mega-vein rolling

After the loop:

1. `trackProgress(beforeTaps, state)` compares mined, processed, and deposited keys between the pre-tap snapshot and the resulting state, applying gains to accepted commands in pool order.
2. `syncPendingDrill` promotes the pending drill when the next quota is complete.
3. `rollMegaVein(state, performed, ctx.rng, now, newId)` attempts a mega-vein spawn based on `performed`, subject to the once-per-active-vein guard and free-spot availability.
4. `save` persists the final state.

This ordering ensures that a mega-vein appearing during a batch does not retroactively affect command pools derived from `beforeTaps`.

#### Response envelope

| Field | Type | Meaning |
|---|---|---|
| `player` | Object | Fully settled and saved `PlayerState` |
| `drops[]` | Array | Only ore credited to the client after storage capacity checks |
| `accepted` | number | How many taps passed `ctx.limiter.take`; may be less than `requested` |
| `serverTime` | number | Server timestamp used for settlement and response |

If fewer taps were allowed than requested, the caller receives `429` instead and should resubmit only unconsumed taps. If the batch is fully accepted, the response remains `200` even when `drops` is empty due to full storage.

#### Example requests

Minimal batch — twenty taps, no megavein or explicit vein mapping:

```text
curl -X POST http://localhost:3000/api/mine \
     -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d '{"taps":20}'
```

Batch with megavein hits and spot-mapped veins:

```text
curl -X POST http://localhost:3000/api/mine \
     -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d '{
           "taps": 40,
           "megaHits": 3,
           "veinTaps": [
             { "spot": 0, "count": 12 },
             { "spot": 2, "count": 5 },
             { "spot": 5, "count": 20 }
           ]
         }'
```

JavaScript fetch snippet demonstrating batching up to the documented maximum:

```javascript
const TOKEN = '<your bearer token>';
const BATCH = Math.min(40, /* your computed request */);

const res = await fetch('/api/mine', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    taps: BATCH,
    megaHits: megaHits,          // optional 0..taps
    veinTaps: [...spots]        // optional [{ spot, count }, ...]
  })
});

if (res.status === 429) {
  const { allowed } = await res.json();
  // Wait for the configured refill interval, then resend only
  // unconsumed taps (requested - allowed) with a freshly
  // recomputed veinTaps map.
  return;
}

const { player, drops, serverTime } = await res.json();
// Render credited drops only.
```

#### cURL reference patterns

Pattern | Description | Notes |
|---|---|---|
| `-X POST ... -d '{"taps":20}'` | Minimal tap batch | Returns `accepted: 20` when under the per-second limit |
| `-d '{"taps":40,"megaHits":3,"veinTaps":[...]}'` | Full specification | Sum of all `count` values plus `megaHits` must equal `taps` exactly |
| `-H "Authorization: Bearer ..."` | Authentication header | Omitted or expired tokens produce `401 { error: 'unauthorized' }` |
| Empty or malformed `--data` body | Error diagnostics | Produces `400 { error: 'bad request' }` via the parser failure handler |
| Very large `--data` body | Oversize payload | Produces `413 { error: 'payload too large' }` via the `entity.too.large` handler |

**Section sources**
- [app.ts:117-260](../../../apps/server/src/app.ts#L117-L260)
- [app.ts:474-489](../../../apps/server/src/app.ts#L474-L489)
- [mining.ts:116-178](../../../shared/src/sim/mining.ts#L116-L178)
- [megavein.ts:64-102](../../../shared/src/sim/megavein.ts#L64-L102)
- [veins.ts:96-161](../../../shared/src/sim/veins.ts#L96-L161)
- [commands.ts:64-93](../../../shared/src/sim/commands.ts#L64-L93)
- [config.ts:220-244](../../../shared/src/config.ts#L220-L244)

### Validation Flow

```mermaid
flowchart TD
    Entry(["Receive POST /api/mine"]) --> ReadTaps["Read taps"]
    ReadTaps --> TapsValid{"Integer,<br/>positive, <= MAX_TAP_BATCH ?"}
    TapsValid -->|No| BadTaps1["400 { error: 'bad taps' }"]
    TapsValid -->|Yes| ReadMega["Read megaHits"]
    ReadMega --> MegaValid{"Defined? Integer?<br/>0 <= value <= taps ?"}
    MegaValid -->|No| BadTaps2["400 { error: 'bad taps' }"]
    MegaValid -->|Yes| HasVeinTaps{"veinTaps defined?"}
    HasVeinTaps -->|No| Proceed["Proceed to settling"]
    HasVeinTaps -->|Yes| ReadArray{"Array?"}
    ReadArray -->|No| BadTaps3["400 { error: 'bad taps' }"]
    ReadArray --> LenCheck{"Length <= taps ?"}
    LenCheck -->|No| BadTaps4["400 { error: 'bad taps' }"]
    LenCheck --> Entries["Validate each entry:<br/>integer spot in 0..nodeCount-1<br/>integer count > 0"]
    Entries --> SumCheck{"Sum of counts + megaHits === taps ?"}
    SumCheck -->|No| BadTaps5["400 { error: 'bad taps' }"]
    SumCheck -->|Yes| Proceed
```

**Diagram sources**
- [app.ts:117-170](../../../apps/server/src/app.ts#L117-L170)

### Shared Simulation Functions

| Function | Module | Role in mine settlement |
|---|---|---|
| `rollTap` | [mining.ts](../../../shared/src/sim/mining.ts) | Chooses ore level, base color, and possible rare drop; respects vein-specific color when provided |
| `applyTapCredited` | [mining.ts](../../../shared/src/sim/mining.ts) | Applies base and rare drops into mined/stock and returns only credited amounts |
| `storageCapacity` | [mining.ts](../../../shared/src/sim/mining.ts) | Returns storage slot capacity derived from structure level |
| `storageUsed` | [mining.ts](../../../shared/src/sim/mining.ts) | Sums all stock buckets; gates the mine loop |
| `syncPendingDrill` | [mining.ts](../../../shared/src/sim/mining.ts) | Promotes pending drill once the next quota is complete |
| `megaVeinActive` | [megavein.ts](../../../shared/src/sim/megavein.ts) | Checks expiration, remaining taps, and HP |
| `applyMegaHit` | [megavein.ts](../../../shared/src/sim/megavein.ts) | Applies mega-vein drops and decrements available taps |
| `applyMegaMiss` | [megavein.ts](../../../shared/src/sim/megavein.ts) | Decrements mega-vein HP; destroys vein on zero HP |
| `rollMegaVein` | [megavein.ts](../../../shared/src/sim/megavein.ts) | Spawns at most one mega-vein per batch when permitted |
| `consumeVein` | [veins.ts](../../../shared/src/sim/veins.ts) | Consumes a vein by explicit spot |
| `consumeAnyVein` | [veins.ts](../../../shared/src/sim/veins.ts) | Consumes the first available vein for legacy mode |
| `trackProgress` | [commands.ts](../../../shared/src/sim/commands.ts) | Distributes per-tap improvements to accepted commands |
| `applyAutoTaps`, `sendOre`, `contributionFor` | [base.ts](../../../shared/src/sim/base.ts) | Time-driven automation and economy operations used elsewhere in the game |

The mine endpoint deliberately uses the credited versions of `rollTap` and `applyTapCredited` so that partial fill scenarios produce predictable responses.

**Section sources**
- [mining.ts:80-178](../../../shared/src/sim/mining.ts#L80-L178)
- [megavein.ts:64-102](../../../shared/src/sim/megavein.ts#L64-L102)
- [veins.ts:96-161](../../../shared/src/sim/veins.ts#L96-L161)
- [commands.ts:64-118](../../../shared/src/sim/commands.ts#L64-L118)
- [base.ts:68-157](../../../shared/src/sim/base.ts#L68-L157)

## Dependency Analysis

The mine submission depends on several modules whose responsibilities are intentionally narrow.

```mermaid
graph TB
    App["apps/server/src/app.ts"] --> Limiter["TokenBucket"]
    App --> Repo["load, playerIdByToken, save"]
    App --> Actions["settle"]
    App --> SimExports["@novus/shared simulation exports"]
    SimExports --> MiningMod["shared/src/sim/mining.ts"]
    SimExports --> MegaMod["shared/src/sim/megavein.ts"]
    SimExports --> VeinsMod["shared/src/sim/veins.ts"]
    SimExports --> CommandsMod["shared/src/sim/commands.ts"]
    MiningMod --> Config["shared/src/config.ts"]
    MegaMod --> Config
    VeinsMod --> Config
    CommandsMod --> Config
    VeinsMod --> MiningMod
    BaseMod["shared/src/sim/base.ts"] --> MiningMod
    BaseMod --> VeinsMod
```

**Diagram sources**
- [app.ts:1-53](../../../apps/server/src/app.ts#L1-L53)
- [mining.ts:1-17](../../../shared/src/sim/mining.ts#L1-L17)
- [megavein.ts:1-13](../../../shared/src/sim/megavein.ts#L1-L13)
- [veins.ts:1-22](../../../shared/src/sim/veins.ts#L1-L22)
- [base.ts:1-16](../../../shared/src/sim/base.ts#L1-L16)
- [config.ts:1-15](../../../shared/src/config.ts#L1-L15)

Key coupling characteristics:

- The route layer imports simulation names from `@novus/shared` rather than importing simulation files directly. This keeps test fixtures reusable and makes gameplay logic cross-platform.
- `veins.ts` depends on `mining.ts` only for `oreKey`, avoiding a dependency reversal.
- `base.ts` depends on `mining.ts` and `veins.ts`, since auto-tapping consumes veins and applies taps.
- `commands.ts` depends on `base.ts` and `mining.ts` to compute progress pools from accumulated mined quantities.
- All configuration comes from `shared/src/config.ts`, keeping balance constants central.

There is no circular import within the simulation package. The server-side `actions.ts` and repository access remain separate from pure simulation functions.

**Section sources**
- [app.ts:1-53](../../../apps/server/src/app.ts#L1-L53)
- [base.ts:1-16](../../../shared/src/sim/base.ts#L1-L16)
- [veins.ts:1-22](../../../shared/src/sim/veins.ts#L1-L22)

## Performance Considerations

### Batch size

The documented maximum batch is `MAX_TAP_BATCH = 40`. Every additional tap adds one RNG roll, one potential vein lookup, one potential storage write, and one progress-pool update. Keeping batches near the documented maximum minimizes round-trips without forcing the server to iterate unbounded arrays.

### Storage check cost

`storageUsed` sums all stock object values on every loop iteration. For normal play sessions this is fast, but clients should avoid sending excessively large `veinTaps` arrays relative to actual vein activity. The `veinTaps.length <= taps` guard prevents arbitrary array growth beyond tap requests.

### Persistence frequency

The mine endpoint saves exactly once after completing its loop, daily counter updates, command tracking, drill sync, and mega-vein roll. GET `/api/state` also saves once per call to keep settled time consistent. Repeated GET calls therefore refresh the stored snapshot rather than accumulating multiple independent settlements.

### Rate-limit re-check cost

`ctx.limiter.take` is called once per mine request with the requested tap count. Its result becomes `accepted`, which limits the loop to genuinely allowed taps. Clients should treat `accepted < requested` as a signal to pause and retry rather than resubmitting already-consumed megavein hits blindly.

### Randomness determinism

`ctx.rng` is seeded by the application context. Tests control the same seed strategy as the production path, which makes mine settlement reproducible in acceptance tests.

## Troubleshooting Guide

| Symptom | Likely cause | Resolution |
|---|---|---|
| `401 { error: 'unauthorized' }` | Missing, malformed, or expired Bearer token | Authenticate first and attach the latest token |
| `400 { error: 'bad taps' }` | Fractional, string, boolean, null, zero, negative, or above `MAX_TAP_BATCH` taps | Send a positive integer at or below 40 |
| `400 { error: 'bad taps' }` with `veinTaps` | Invalid `spot`, `count`, array shape, or mismatched sum | Ensure `spot` is within `0..nodeCount - 1`, `count > 0`, and summed with `megaHits` equals `taps` |
| `400 { error: 'bad request' }` | Malformed JSON | Send valid `application/json` |
| `413 { error: 'payload too large' }` | Request body exceeds 64 KB | Reduce body size; the mine endpoint’s JSON payload is rarely close to this unless other routes are involved |
| `429 { error: 'rate limit', allowed }` | `TokenBucket` allowed fewer taps than requested | Wait for the configured refill interval, resend only unconsumed taps, and recompute `veinTaps` because previously reported megavein state may differ |
| Empty `drops` despite `accepted > 0` | Inventory became full during settlement | Remove ore via processor, smelt, teleport, or daily mechanisms before next batch |
| Megavein disappears after a miss | `applyMegaMiss` reduced HP to zero | The mega-vein expires naturally once its HP reaches zero |
| Mega-hit counted but vein still present | Claimed megahit exceeded available megavein state | Treat extra claimed megahits as normal vein taps; do not assume the mega-vein survived |

#### Retry-after guidance

`TokenBucket.take(key, requested, now)` refills the bucket linearly from its `ratePerSecond` over elapsed seconds and records either the newly refilled token pool or the remaining allowance for that key. Consequently:

1. Record the `allowed` value from the `429 { error: 'rate limit', allowed }` response.
2. Wait for at least the configured refill interval (one second at the default 20 taps/sec) before resending.
3. Fetch fresh state from `GET /api/state` to confirm remaining storage, mega-vein presence, and vein state.
4. Recompute `veinTaps` rather than blindly replaying a cached mapping.
5. Resubmit only the unconsumed difference (`requested - allowed`) with the same authorization header.

Existing tests cover the 20-taps-per-second limit, recovery after a one-second interval, and the distinction between accepted and sent taps.

**Section sources**
- [app.ts:117-260](../../../apps/server/src/app.ts#L117-L260)
- [app.ts:474-489](../../../apps/server/src/app.ts#L474-L489)
- [limiter.ts:1-33](../../../apps/server/src/limiter.ts#L1-L33)
- [mine.test.ts:90-160](../../../apps/server/test/mine.test.ts#L90-L160)

## Conclusion

`GET /api/state` and `POST /api/mine` together implement a disciplined tap-to-mine cycle:

- Authentication gates access.
- Validation rejects ambiguous input before mutating state.
- Rate limiting controls aggregate throughput and surfaces `accepted` separately from `requested`.
- Each tap respects storage capacity and either credits ore or skips cleanly.
- Mega-vein hits and misses are resolved before ordinary vein consumption.
- Daily counters, command progress, pending-drill promotion, and mega-vein spawning occur deterministically once per batch.
- A single `save` completes the transaction, while `GET /api/state` refreshes settled state so callers never observe stale time-dependent records.

For implementation-level verification, consult the baseline assertions in [mine.test.ts](../../../apps/server/test/mine.test.ts) and the command behavior in [commands.test.ts](../../../apps/server/test/commands.test.ts), and rely on the shared simulation contract in `shared/src/sim` for predictable gameplay across server and client environments.

**Section sources**
- [mine.test.ts:1-200](../../../apps/server/test/mine.test.ts#L1-L200)
- [commands.test.ts:1-127](../../../apps/server/test/commands.test.ts#L1-L127)
- [app.ts:108-260](../../../apps/server/src/app.ts#L108-L260)