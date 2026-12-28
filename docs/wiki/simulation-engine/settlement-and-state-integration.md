---
title: "Settlement Orchestration & State Propagation"
source: qoder-repowiki
slug: "settlement-and-state-integration"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Settlement Orchestration & State Propagation

<cite>
**Referenced Files in This Document**
- [shared/index.ts](../../../shared/src/index.ts)
- [shared/src/rng.ts](../../../shared/src/rng.ts)
- [shared/src/sim/state.ts](../../../shared/src/sim/state.ts)
- [shared/src/sim/base.ts](../../../shared/src/sim/base.ts)
- [shared/src/sim/mining.ts](../../../shared/src/sim/mining.ts)
- [shared/src/sim/commands.ts](../../../shared/src/sim/commands.ts)
- [shared/src/sim/daily.ts](../../../shared/src/sim/daily.ts)
- [shared/src/sim/megavein.ts](../../../shared/src/sim/megavein.ts)
- [shared/src/sim/timers.ts](../../../shared/src/sim/timers.ts)
- [shared/src/sim/veins.ts](../../../shared/src/sim/veins.ts)
- [apps/server/src/actions.ts](../../../apps/server/src/actions.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/server/src/repo.ts](../../../apps/server/src/repo.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-manual.md)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
This document explains how the pure simulation modules under `shared/src/sim` are orchestrated by the single `settle()` function exported from `apps/server/src/actions.ts`, and how the resulting immutable state propagates back to the client through the HTTP routes defined in `apps/server/src/app.ts`.

Settlement advances a loaded `PlayerState` to the current moment by chaining deterministic subsystems: mega-vein expiry, timer completion, daily rollover, energy accrual with automatic tapping, automatic ore processing, optional radar scanning, command expiry, progress tracking via `trackProgress(prev, next)`, pending-drill synchronization, and automated command issuance. Every public simulation function returns a new `PlayerState` (or `{ state, ... }`) object built from spread copies; no module mutates its caller's state. That contract is what makes the same code safe on the server, in worker threads, and inside tests, and it makes diffing a previous snapshot against a newly settled one reliable enough for `trackProgress`.

The HTTP layer loads the persistent record, calls `settle()`, persists exactly once, and serves either the full authoritative state (`GET /api/state`) or a minimal payload containing only the newly credited drops plus updated state (`POST /api/mine`). Determinism is preserved because a single process-wide `Rng` instance seeded once with `mulberry32(Date.now())` flows into every settle call, and identifier generation is isolated behind the injected `newId()` factory imported from `repo.ts`.

## Project Structure
The simulation modules live under `shared/src/sim` and are re-exported as one cohesive surface from `shared/src/index.ts`. Both `apps/client` and `apps/server` import exclusively through this package; the server also imports the orchestration helper from `./actions` and persistence helpers from `./repo`.

```mermaid
graph TB
  Client["apps/client"] --> SharedIndex["@novus/shared<br/>shared/src/index.ts"]
  Server["apps/server"] --> SharedIndex
  Server --> Actions["apps/server/src/actions.ts<br/>settle(), SettleOptions"]
  Server --> App["apps/server/src/app.ts"]
  Server --> Repo["apps/server/src/repo.ts<br/>load(), save(), newId()"]
  SharedIndex --> Rng["rng.ts"]
  SharedIndex --> State["sim/state.ts"]
  SharedIndex --> Mining["sim/mining.ts"]
  SharedIndex --> Base["sim/base.ts"]
  SharedIndex --> Commands["sim/commands.ts"]
  SharedIndex --> Daily["sim/daily.ts"]
  SharedIndex --> Megavein["sim/megavein.ts"]
  SharedIndex --> Timers["sim/timers.ts"]
  SharedIndex --> Veins["sim/veins.ts"]
  App --> Actions
  App --> Repo
  Actions --> Rng
  Actions --> State
  Actions --> Mining
  Actions --> Base
  Actions --> Commands
  Actions --> Daily
  Actions --> Megavein
  Actions --> Timers
  Actions --> Veins
```

**Diagram sources**
- [shared/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [apps/server/src/app.ts:1-60](../../../apps/server/src/app.ts#L1-L60)
- [apps/server/src/repo.ts:1-30](../../../apps/server/src/repo.ts#L1-L30)

**Section sources**
- [shared/index.ts:1-15](../../../shared/src/index.ts#L1-L15)

## Core Components
The settlement pipeline composes these responsibilities in a strict order. Each component receives an immutable `PlayerState` and returns a fresh one (or a nullable/optional transition where a hand action explicitly signals invalid input).

| Module | Responsibility in settlement | Return contract |
|---|---|---|
| `state.ts` | `createPlayerState(id, name, faction, now)` initializes zeroed stock, default structures, fresh daily state, starting veins derived from `asteroidSeed(id)`, and null mega-vein. | New `PlayerState` |
| `timers.ts` | `completeTimers(now)` completes overdue builds and drill installations. Returns the unchanged reference when nothing is due, otherwise a new object. | `PlayerState` |
| `daily.ts` | `rolloverDaily(now)` resets counters and regenerates contracts on a day boundary; `claimDailyContract(kind)` applies rewards and streak state. | New `PlayerState`; `claimDailyContract` may return `null`. |
| `base.ts` | `accrueEnergy(now)` updates energy and `energyAt`; `applyAutoTaps(state, now, rng)` runs paid and free taps; `sendOre(amount, now)` deducts energy and credits deposits; `syncPendingDrill(state)` advances drills when quotas allow. | New `PlayerState`; `applyAutoTaps` returns `{ state, taps }`, `applyTapCredited` returns `{ state, drops }`. |
| `mining.ts` | Rolls levels and colors, computes tap power and rare chance, gates placement by `storageCapacity`, tracks quota progress, and exposes `syncPendingDrill`. | New `PlayerState` or `{ state, drops }` |
| `megavein.ts` | `settleMegaVein` expires stale veins, `rollMegaVein` spawns based on aggregate tap count, `applyMegaHit`/`applyMegaMiss` resolve HP and tap-budget costs. | `PlayerState` or `{ state, drops }` |
| `commands.ts` | `expireCommands` prunes TTL-expired commands, `trackProgress(prev, next)` pools delta gains and updates accepted commands, `generateCommand` issues orders bounded by slots and intervals. | `PlayerState`; acceptance/claim may return `null`. |
| `veins.ts` | Starting veins, `consumeAnyVein`/`consumeVein`, radar blocking and cost checks, and `autoScanVeins`. | `PlayerState` or auxiliary values |

No module assigns directly into the fields of the object passed in after its initial read. Spread copies at the relevant level guarantee deterministic replay, test isolation, and safe `prev` vs `next` comparison.

**Section sources**
- [shared/src/sim/state.ts:1-39](../../../shared/src/sim/state.ts#L1-L39)
- [shared/src/sim/timers.ts:75-87](../../../shared/src/sim/timers.ts#L75-L87)
- [shared/src/sim/daily.ts:60-101](../../../shared/src/sim/daily.ts#L60-L101)
- [shared/src/sim/base.ts:1-157](../../../shared/src/sim/base.ts#L1-L157)
- [shared/src/sim/mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [shared/src/sim/megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [shared/src/sim/commands.ts:1-118](../../../shared/src/sim/commands.ts#L1-L118)
- [shared/src/sim/veins.ts:1-161](../../../shared/src/sim/veins.ts#L1-L161)

## Architecture Overview
Every route that touches player state follows the same three-phase pattern: load → settle → save. The HTTP handler is the only place database writes occur; simulation functions remain side-effect free.

```mermaid
sequenceDiagram
    participant Client as "Client"
    participant Express as "Express Router"
    participant Repo as "repo.ts"
    participant Actions as "actions.settle()"
    participant Shared as "sim/* modules"

    Note over Express: GET /api/state
    Express->>Repo: "load(db, playerId)"
    Repo-->>Express: "PlayerState snapshot"
    Express->>Actions: "settle(state, now, ctx.rng, newId)"
    Actions->>Shared: "rolloverDaily(completeTimers(settleMegaVein(...)))"
    Actions->>Shared: "applyAutoTaps(ready, now, rng)"
    Actions->>Shared: "runAutoProcess(auto.state, now, rng, newId)"
    Actions->>Shared: "autoScanVeins(processed, rng) unless options.autoScan false"
    Actions->>Shared: "expireCommands(scanned, now)"
    Actions->>Shared: "syncPendingDrill(trackProgress(originalPrev, expired))"
    Actions->>Shared: "issue commands if slots allow and interval elapsed"
    Actions-->>Express: "settled PlayerState"
    Express->>Repo: "save(db, settledState)"
    Repo-->>Express: "persisted"
    Express-->>Client: "{ player: settledState, serverTime }"

    Note over Express: POST /api/mine {taps, megaHits, veinTaps}
    Express->>Repo: "load(db, playerId)"
    Express->>Actions: "settle(load(...), now, ctx.rng, newId)"
    Express->>Express: "validate taps ∈ [1, MAX_TAP_BATCH], validate megaHits, parse veinTaps"
    Express->>Express: "ctx.limiter.take(playerId, requested)"
    loop per allowed tap
      Express->>Shared: "applyMegaHit(state, now) if megaLeft > 0 and vein active"
      Express->>Shared: "consumeAnyVein() or consumeVein(spot)"
      Express->>Shared: "rollTap(...) + applyTapCredited(tapped, ...)"
    end
    Express->>Shared: "rollMegaVein(state, performed, ctx.rng, now, newId)"
    Express->>Repo: "save(db, state)"
    Express-->>Client: "{ player: state, drops, accepted, serverTime }"
```

**Diagram sources**
- [apps/server/src/app.ts:113-229](../../../apps/server/src/app.ts#L113-L229)
- [apps/server/src/actions.ts:26-60](../../../apps/server/src/actions.ts#L26-L60)
- [apps/server/src/repo.ts:1-30](../../../apps/server/src/repo.ts#L1-L30)
- [shared/src/sim/base.ts:90-157](../../../shared/src/sim/base.ts#L90-L157)

The `act()` helper centralizes the pattern for all non-mine routes: it settles once, applies the specific mutation, advances accepted commands with `syncPendingDrill(trackProgress(before, state))`, saves once, and returns the tracked state plus any additional data. Routes such as `/api/send`, `/api/daily/claim`, `/api/process`, `/api/smelt`, `/api/merge`, and `/api/equip` all go through it.

**Section sources**
- [apps/server/src/app.ts:113-229](../../../apps/server/src/app.ts#L113-L229)

## Detailed Component Analysis

### Settlement Orchestration in actions.settle()
`settle(state, now, rng, newId, options = {})` is the canonical entry point for bringing a persisted snapshot up to date. Its ordering is deliberate and documented inline in the source: mega-vein expiry first, then timer completion and daily rollover, followed by automatic behavior, command management, and finally issued commands.

```mermaid
flowchart TD
  Start(["settle(state, now, rng, newId, options)"]) --> Step1["settleMegaVein(state, now)"]
  Step1 --> Step2["completeTimers(megaSettled, now)"]
  Step2 --> Step3["rolloverDaily(timerCompleted, now)"]
  Step3 --> Step4["applyAutoTaps(dailyState, now, rng)"]
  Step4 --> Step5["runAutoProcess(auto.state, now, rng, newId)"]
  Step5 --> ScanCheck{"options.autoScan === false?"}
  ScanCheck -- "Yes" --> Step6["processed"]
  ScanCheck -- "No" --> Step6["autoScanVeins(processed, rng)"]
  Step6 --> Step7["expireCommands(scanned, now)"]
  Step7 --> Step8["syncPendingDrill(trackProgress(originalPrev, expired))"]
  Step8 --> Slots{"tracked.commands.length >= commandSlots(tracked)?"}
  Slots -- "Yes" --> Done(["return tracked"])
  Slots -- "No" --> Interval{"now - tracked.lastCommandAt < commandIntervalMs(tracked)?"}
  Interval -- "Yes" --> Done
  Interval -- "No" --> Catchup{"dueAt + COMMAND_TTL_MS <= now?"}
  Catchup -- "Yes" --> Skip["fast-forward lastCommandAt past missed intervals"]
  Catchup -- "No" --> Issue
  Skip --> Issue["generateCommand(next, rng, dueAt, newId) in loop until slot limit or dueAt > now"]
  Issue --> Done
```

**Diagram sources**
- [apps/server/src/actions.ts:26-60](../../../apps/server/src/actions.ts#L26-L60)

Key implementation details:

- **Original snapshot preservation for progress tracking.** The very first argument passed to `settle` is captured conceptually as `originalPrev`, so `trackProgress(state, expired)` compares pre-auto-tap state against the post-expiry state. This matters because `applyAutoTaps`, `runAutoProcess`, and the tap loops mutate `stock`, `mined`, `processed`, and `deposited`; comparing against those mutated objects instead of the original would miss the gains entirely.
- **Mega-vein expiry runs before everything else.** A stale mega-vein is cleared immediately so downstream logic such as spot enumeration and spawn probability cannot observe an expired target.
- **Paid auto-tap energy model.** `applyAutoTaps` computes free taps from the base rate and paid acceleration separately; energy accumulates across the whole elapsed interval so offline automation remains meaningful while the cap restricts how much offline time can be consumed per settle.
- **Automated command emission.** Commands are issued inside `settle()` so the UI always has valid commands without relying on a separate polling route. Missed intervals are fast-forwarded so offline time does not inflate an entire command lifetime.
- **`SettleOptions.autoScan` gate.** Manual radar scans deliberately set `autoScan: false` so the hand-initiated scan happens before energy would otherwise be spent by the auto-scan pass. This preserves the intended interaction order and prevents double-spending energy on the same request.

**Section sources**
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [shared/src/sim/base.ts:90-157](../../../shared/src/sim/base.ts#L90-L157)
- [shared/src/sim/commands.ts:26-118](../../../shared/src/sim/commands.ts#L26-L118)

### Mine Batch Orchestration in app.post('/api/mine')
POST `/api/mine` enforces a strict sequence independent of `actions.settle()`: it loads and settles once, validates the batch, budgets megahits, performs taps, counts `performed`, rolls mega-vein spawn, and persists exactly once.

1. Load via `load(ctx.db, playerId)` and settle via `settle(load(...), now, ctx.rng, newId)`.
2. Validate `taps` as an integer in `[1, MAX_TAP_BATCH]`.
3. Validate `megaHits` as an integer in `[0, taps]`.
4. Parse `veinTaps`, assert each spot is within `asteroidNodeCount(asteroidSeed(playerId))` and each count is positive, then verify `claimed + claimedMega === requested`.
5. Take limiter tokens with `ctx.limiter.take(playerId, requested, now)`; short of tokens, persist and respond 429 with `allowed`.
6. Capture `beforeTaps = state` for progress diffing.
7. For each allowed tap:
   - Break immediately if `storageUsed(state) >= storageCapacity(state)` — remaining taps spend no veins or mega-budget and yield no drops.
   - If `megaLeft > 0 && megaVeinActive(state.megaVein, now)`, call `applyMegaHit`, decrement `megaLeft`, accumulate drops, increment `performed`, and `continue`.
   - Otherwise claim against explicit `claims[claimIndex]` or fall back to `consumeAnyVein`. An explicit hit declared against a vein that is already gone becomes an ordinary tap.
   - Build `rollState` reflecting `daily.taps + performed` so `dailyYield` uses the in-batch accumulated tap count, then call `applyTapCredited(tapped, rollTap(tapped, ctx.rng, tappedColor, dailyYield(rollState)))`.
   - Accumulate real `drops`, update `state`, call `applyMegaMiss`, and increment `performed`.
8. Finalize daily counters from `performed` and `drops.reduce(sum + d.amount)`.
9. `syncPendingDrill(trackProgress(beforeTaps, state))` — manual taps advance accepted commands, with growth measured against the pre-batch snapshot.
10. `rollMegaVein(state, performed, ctx.rng, now, newId)` — spawn chance is computed from the total number of taps that actually reached veins.
11. Persist with `save(ctx.db, state)` and respond with `{ player: state, drops, accepted: allowed, serverTime: now }`.

```mermaid
flowchart TD
  Enter(["POST /api/mine"]) --> Load["load(playerId) → settle(...)"]
  Load --> Validate{"taps integer ∈ [1, MAX_TAP_BATCH]?"}
  Validate -- "No" --> Bad["400 bad taps"]
  Validate -- "Yes" --> MegaVal{"megaHits integer ∈ [0, taps]?"}
  MegaVal -- "No" --> Bad
  MegaVal -- "Yes" --> VeinParse{"veinTaps valid spots × counts?<br/>and claimed + mega == requested?"}
  VeinParse -- "No" --> Bad
  VeinParse -- "Yes" --> Limit["limiter.take(playerId, requested)"]
  Limit --> Allowed{"tokens ≥ requested?"}
  Allowed -- "No" --> Throttle["save → 429 {error:'rate limit', allowed}"]
  Allowed -- "Yes" --> LoopStart["for i in allowed"]
  LoopStart --> Full{"storageUsed(state) >= storageCapacity(state)?"}
  Full -- "Yes" --> BreakLoop["break out of loop"]
  Full -- "No" --> MegaCheck{"megaLeft > 0 && vein active?"}
  MegaCheck -- "Yes" --> Hit["applyMegaHit()<br/>megaLeft--, drops+=hit.drops, performed++"]
  MegaCheck -- "No" --> Claim{"explicit claims[claimIndex].left > 0?"}
  Claim -- "Yes" --> Consume["consumeVein(claim.spot)<br/>advance index"]
  Claim -- "No" --> Any["consumeAnyVein()"]
  Consume --> Roll["rollTap(tapped, rng, tappedColor,<br/>dailyYield(rollState))"]
  Any --> Roll
  Roll --> Credit["applyTapCredited(tapped, result)"]
  Credit --> Performed["performed++"]
  Performed --> More{"i < allowed?"}
  More -- "Yes" --> LoopStart
  More -- "No" --> Counters["daily.taps += performed;<br/>daily.mined += sum(drops.amount)"]
  Counters --> Sync["syncPendingDrill(trackProgress(beforeTaps, state))"]
  Sync --> Spawn["rollMegaVein(state, performed, rng, now, newId)"]
  Spawn --> Persist["save(db, state)"]
  Persist --> Reply(["{player, drops, accepted, serverTime}"])
```

**Diagram sources**
- [apps/server/src/app.ts:131-229](../../../apps/server/src/app.ts#L131-L229)
- [shared/src/sim/megavein.ts:80-102](../../../shared/src/sim/megavein.ts#L80-L102)

Important characteristics:

- **One settle, one save per request.** Intermediate calculations never touch the database; only the final `save` writes. Even the rate-limited path saves before returning 429 so the rate-limit decision is durable.
- **Mega-hit budgeting is client-declared but server-gated.** `megaLeft` represents the client's reported megahits; the loop decrements it only when `megaVeinActive` is true. A declared hit against an already-expired or absent vein falls through to an ordinary tap, which still contributes to `performed` and therefore to spawn probability.
- **Credited drops only.** `applyTapCredited` returns an empty list when storage is full and otherwise lists only what actually fit. Clients must rely on the returned `player` object for authoritative totals rather than summing `drops`.
- **Permitted early exit.** When the store is full, the loop breaks before expensive scans and rolls, but still retains the correctly advanced state produced by settlement.
- **Final state persists even with empty drops.** Timer completion, daily counter updates, and drill advancement remain part of the persisted snapshot regardless of whether ore was placed.

**Section sources**
- [apps/server/src/app.ts:131-229](../../../apps/server/src/app.ts#L131-L229)

### Immutable Contract Across Modules
Every simulation module follows the same shape, which is the foundation of trust between the orchestrator and the HTTP layer:

| Function | Signature pattern | Side-effect guarantee |
|---|---|---|
| `accrueEnergy` | `(state, now) → PlayerState` | Reads `energyAt`, returns new object with updated energy window. |
| `applyAutoTaps` | `(state, now, rng) → { state, taps }` | Spreads state per iteration; accumulates `taps`, `paidTaps`, and `minedGain` without mutating the input. |
| `applyTapCredited` | `(state, result) → { state, drops }` | Applies ore only up to capacity and lists only credited drops. |
| `addDrops` / `addDropsCredited` | `(state, drops[]) → PlayerState \| { state, drops }` | Accumulates credited amounts without mutating `state.stock` directly. |
| `applyMegaHit` | `(state, now) → { state, drops }` | Decrements `tapsLeft` and removes vein when depleted. |
| `applyMegaMiss` | `(state, now) → PlayerState` | Decrements HP; removes vein when HP reaches zero. |
| `expireCommands` | `(state, now) → PlayerState` | Returns the unchanged reference when nothing expired, otherwise a new commands array. |
| `trackProgress` | `(prev, next) → PlayerState` | Builds pools from differences and returns updated accepted commands. |
| `completeTimers` | `(state, now) → PlayerState` | Increments levels when build/drill deadlines pass. |
| `sendOre` | `(state, amount, now) → PlayerState \| null` | Returns `null` when amount is invalid or cost exceeds available energy/storage. |

Because functions never reassign fields of the argument object, the following holds across environments:

- **Server:** Each request settles and persists one authoritative version.
- **Worker:** A deterministic `rng` seed produces identical sequences for the same input.
- **Tests:** Previous and next snapshots compare cleanly without hidden shared mutation.
- **Clients:** Only payloads sent over the wire should be trusted; `settle()` on the server remains the authority.

**Section sources**
- [shared/src/sim/base.ts:20-157](../../../shared/src/sim/base.ts#L20-L157)
- [shared/src/sim/mining.ts:80-178](../../../shared/src/sim/mining.ts#L80-L178)
- [shared/src/sim/megavein.ts:60-102](../../../shared/src/sim/megavein.ts#L60-L102)
- [shared/src/sim/commands.ts:80-118](../../../shared/src/sim/commands.ts#L80-L118)
- [shared/src/sim/timers.ts:75-87](../../../shared/src/sim/timers.ts#L75-L87)

### RNG Seeding and ID Injection
Determinism depends on two injected collaborators that bypass global mutable state:

- **Rng:** One generator created once, seeded with `mulberry32(Date.now())`. It flows into every `settle()` call and into manual routes that use their own `ctx.rng`. All random operations—tap color and rarity, automated processor branching, command targets, mega-vein spawn, and drilling—are consumed from this source. Re-seeding per request would break reproducibility for both settlement and mine batches.
- **newId():** Imported from `apps/server/src/repo.ts`, this factory produces identifiers for commands, weapons, and mega-veins. Injecting it allows tests and workers to provide reproducible or mocked IDs without touching platform crypto.

Both appear in the same place where the game is wired together, so the same `ctx.rng` and `newId` reach every route uniformly.

```mermaid
graph LR
  ServerIndex["server index.ts"] --> Mulberry["mulberry32(Date.now())"]
  ServerIndex --> AppCtx["createApp({ rng })"]
  AppCtx --> Routes["Express routes"]
  Routes --> Settle["actions.settle()"]
  Settle --> RngRead["rng.next()"]
  Routes --> MineRoute["app.post('/api/mine')"]
  MineRoute --> RngRead
  MineRoute --> NewId["newId()"]
```

**Diagram sources**
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [apps/server/src/index.ts:1-60](../../../apps/server/src/index.ts#L1-L60)
- [apps/server/src/app.ts:113-229](../../../apps/server/src/app.ts#L113-L229)

**Section sources**
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [apps/server/src/index.ts:1-60](../../../apps/server/src/index.ts#L1-L60)
- [apps/server/src/app.ts:113-229](../../../apps/server/src/app.ts#L113-L229)

### Data Flow: From Persistence to Client
The authoritative data path has three phases repeated by every route:

1. **Load.** `load(ctx.db, playerId)` reads the stored JSON representation into a `PlayerState`.
2. **Settle.** `settle(state, now, ctx.rng, newId, options)` applies deterministic rules and returns a new object.
3. **Save and serve.** `save(ctx.db, state)` persists ownership and the settled record; the response contains either the full player state or the minimal subset including drops just earned.

Route-specific payloads:

| Route | Settle call | Response keys | Notes |
|---|---|---|---|
| `GET /api/state` | Yes, no options | `player`, `serverTime` | Authoritative full state. |
| `POST /api/mine` | Yes, no options | `player`, `drops`, `accepted`, `serverTime` | Validates taps, megaHits, veinTaps; persists once. |
| `POST /api/radar` | Yes, `{ autoScan: false }` | `player`, `serverTime` | Manual scan runs before auto-scan. |
| `POST /api/autotap`, `POST /api/autoscan` | Yes | `player`, `serverTime` | Toggle auto-tap and auto-scan flags. |
| `POST /api/upload` | Through `act()` | `player`, `serverTime` (+ extra data) | Settles before applying the mutation. |
| `POST /api/send` | Yes, before `addToPot` transaction | `player`, `sent`, `serverTime` | Sends ore and faction pot atomically. |
| `POST /api/daily/claim`, `/process`, `/smelt`, etc. | Through `act()` | `player`, `serverTime` (+ extra data) | Progress tracked against `before`. |

For GET `/api/state`, the client replaces its local store copy with the returned `player` object. For POST `/api/mine`, the client merges `drops` locally for animation purposes but accepts `player` as the authority. In all cases, clients must not merge unverified fields received over the wire.

**Section sources**
- [apps/server/src/app.ts:113-229](../../../apps/server/src/app.ts#L113-L229)
- [apps/server/src/app.ts:230-489](../../../apps/server/src/app.ts#L230-L489)

### Other Routes That Trigger Settle Without Tap Processing
Several routes settle and then apply domain-specific mutations. Understanding them clarifies when `settle()` alone versus `settle()` plus a targeted mutation is sufficient:

- **Manual radar.** Settles with `autoScan: false`, blocks with `radarBlock`, invokes `scanVein`, then advances accepted commands via `syncPendingDrill(trackProgress(before, after))`. Responses 400 with `'energy'`, `'limit'`, or `'no free spot'` depending on the block reason.
- **Deposit.** Settles once, calls `sendOre`, verifies `after !== null`, then inside a DB transaction increments the faction pot and advances accepted commands. Broadcasting the updated pot ensures fans see the change consistently.
- **Auto-process toggle.** Resets `autoProcessAt` when switching to auto mode so the interval restarts cleanly rather than issuing a catch-up burst.
- **Acceptance/claim.** `acceptCommand` consumes energy and sets `accepted`; `claimCommand` grants energy, contribution, increments `daily.commandsClaimed`, and removes the command. Both return `null` when the precondition fails, causing the route to reply 400 `invalid action`.

**Section sources**
- [apps/server/src/app.ts:380-489](../../../apps/server/src/app.ts#L380-L489)

## Dependency Analysis
The re-export surface is intentionally narrow. `shared/index.ts` aggregates only high-level simulation modules and configuration, types, and palette constants, so neither the client nor the server needs to know internal file paths.

```mermaid
graph TB
  Index["shared/index.ts"] --> Types["types.ts"]
  Index --> Config["config.ts"]
  Index --> Palette["palette.ts"]
  Index --> Rng["rng.ts"]
  Index --> Asteroid["asteroid.ts"]
  Index --> State["sim/state.ts"]
  Index --> Mining["sim/mining.ts"]
  Index --> Base["sim/base.ts"]
  Index --> Enhancers["sim/enhancers.ts"]
  Index --> Commands["sim/commands.ts"]
  Index --> Megavein["sim/megavein.ts"]
  Index --> Veins["sim/veins.ts"]
  Index --> Timers["sim/timers.ts"]
  Index --> Daily["sim/daily.ts"]
  Index --> Processor["sim/processor.ts"]
  MineRoute["apps/server/app.ts"] --> Actions["actions.settle()"]
  Actions --> Daily
  Actions --> Timers
  Actions --> Base
  Actions --> Mining
  Actions --> Commands
  Actions --> Megavein
  Actions --> Veins
  Actions --> Processor
  MineRoute --> Repo["repo.newId()"]
  MineRoute --> SharedExports["imported exports from @novus/shared"]
```

**Diagram sources**
- [shared/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [apps/server/src/actions.ts:1-60](../../../apps/server/src/actions.ts#L1-L60)
- [apps/server/src/app.ts:1-60](../../../apps/server/src/app.ts#L1-L60)

Coupling analysis:

- `actions.settle()` depends only on exported simulation utilities and does not import `app.ts`; it is fully reusable by server, workers, and tests.
- `base.ts` depends on `daily.dailyYield`, `mining.applyTapCredited/autoTapRate/oreKey/storageCapacity/storageUsed`, and `veins.consumeAnyVein`.
- `mining.ts` depends on `config` and `types`; it is the lowest-level domain helper for ore application and crediting.
- `megavein.ts` depends on `mining.addDropsCredited` and `veins.freeVeinSpots`.
- `commands.ts` depends on `base.accrueEnergy` and `mining.oreKey`.
- `timers.ts` depends on `base.accrueEnergy` and `mining.oreKey`.
- `veins.ts` depends on `daily.dailyYield` and `mining.oreKey`.
- `index.ts` centralizes imports so client and server see one consistent API surface without deep internal paths.

No circular cross-imports appear among these high-level simulation files, which keeps `settle()` safely composed from independently tested units.

**Section sources**
- [shared/index.ts:1-15](../../../shared/src/index.ts#L1-L15)
- [shared/src/sim/base.ts:1-20](../../../shared/src/sim/base.ts#L1-L20)
- [shared/src/sim/commands.ts:1-12](../../../shared/src/sim/commands.ts#L1-L12)
- [shared/src/sim/megavein.ts:1-12](../../../shared/src/sim/megavein.ts#L1-L12)
- [shared/src/sim/veins.ts:1-15](../../../shared/src/sim/veins.ts#L1-L15)

## Performance Considerations
Efficient settlement hinges on bounded iterations and avoiding repeated expensive scans. The table below summarizes the patterns enforced by the current implementation.

| Concern | How the code handles it | Why it matters |
|---|---|---|
| Batch taps | All requested taps flow through one `for` loop in `POST /api/mine` after a single settle() call. | Validation, storage checks, daily counter accumulation, and progression differencing happen once for the whole batch. |
| Storage full | The loop `break`s as soon as `storageUsed(state) >= storageCapacity(state)`. | Remaining taps cannot place ore, so breaking early avoids waste. |
| Vein scans | Auto-scans run inside settle via `autoScanVeins`, bounded by `radarBlock`, not repeatedly in user loops. | Scans may iterate vein spots and compute yields; caching results within settle prevents duplicates. |
| Tap iteration | Per-tap work is O(1): one `consumeAnyVein`/`consumeVein`, one `rollTap`, one `applyTapCredited`. | Stock keys and daily yield maps are O(1); total cost scales with taps, not full-player traversal. |
| Progress tracking | Pass `beforeTaps` and the state after the loop, once. | Pool construction and map diffing are linear in distinct keys; calling it per tap would multiply work. |
| Command issuance | Issued only by `settle()`, capped by `commandSlots(tracked)` and `commandIntervalMs`. | Issuing commands per tap would increase memory churn and network payloads. |
| Energy accrual | Computed once per `applyAutoTaps` call using `(now - energyAt)`. | Avoids recalculating energy windows repeatedly inside the tap loop. |
| Daily yield | Inside `applyAutoTaps`, `dailyYield` is recomputed with `taps` already advanced for that iteration. | Yield multiplier grows inside large batches, so it must reflect previously added taps. |
| Mega-vein spawning | Called once in `POST /api/mine` with aggregated `performed`; `megaVeinSpawnChance` collapses the probability to `1 - (1 - p)^taps`. | Multiplying spawn chances per call could drift probability; aggregate count is correct. |

A well-sized batch gives the best throughput-to-payload ratio while keeping each settle pass roughly O(n) over taps, stock entries, veins, and command pools.

[No sources needed since this section provides general guidance grounded in the patterns above]

## Troubleshooting Guide

### Ordering pitfall: tracking progress too early
If `trackProgress(nextSnapshot, nextSnapshot)` runs before any `applyTapCredited` or `runAutoProcess` change, the mined, processed, and deposited deltas are zero and no command ever completes. Always pass the original snapshot as `prev` and the settled snapshot as `next`. `actions.settle()` passes the *original* first argument and the *expired* result; the mine route passes `beforeTaps` and the state after the loop.

**Section sources**
- [apps/server/src/actions.ts:39-43](../../../apps/server/src/actions.ts#L39-L43)
- [apps/server/src/app.ts:212-215](../../../apps/server/src/app.ts#L212-L215)
- [shared/src/sim/commands.ts:70-118](../../../shared/src/sim/commands.ts#L70-L118)

### Forgetting to persist after mutation
Calling `settle()` without `save()` leaves the database stale, so a later client fetch will overwrite newly authored state. Every route calls `save` — `GET /api/state` does it immediately, and `POST /api/mine` does it after the loop. Custom routes must follow the same discipline, ideally using the `act()` helper.

**Section sources**
- [apps/server/src/app.ts:113-123](../../../apps/server/src/app.ts#L113-L123)
- [apps/server/src/app.ts:217-219](../../../apps/server/src/app.ts#L217-L219)
- [apps/server/src/app.ts:232-252](../../../apps/server/src/app.ts#L232-L252)

### Calling save too often
Persisting once per tap creates N database writes per request. The mine loop aggregates state in variables (`next`, `mutedGain`, `dropped`) and calls `save` once. Routes that mutate frequently should group mutations before the final `save`.

**Section sources**
- [apps/server/src/app.ts:186-229](../../../apps/server/src/app.ts#L186-L229)

### Misinterpreting credited drops
`applyTapCredited` may return an empty `drops` list when the store is full, or only partially credited items when space is tight. Clients should treat `player` as authoritative and use `drops` purely as newly granted items for feedback animations.

**Section sources**
- [shared/src/sim/mining.ts:120-170](../../../shared/src/sim/mining.ts#L120-L170)
- [apps/server/src/app.ts:200-207](../../../apps/server/src/app.ts#L200-L207)

### Mega-vein hit not credited
A hit requires the vein to be active: `tapsLeft > 0`, `hp > 0`, and `expiresAt > now`. A miss reduces HP instead of granting ore, and a miss against an inactive or expired vein is a no-op. Additionally, a client-declared megahit that no longer matches an active vein silently becomes an ordinary tap.

**Section sources**
- [shared/src/sim/megavein.ts:60-102](../../../shared/src/sim/megavein.ts#L60-L102)
- [apps/server/src/app.ts:150-175](../../../apps/server/src/app.ts#L150-L175)

### Unexpected command expiry
Commands expire after their TTL. Long offline periods generate missed intervals, so `settle()` fast-forwards `lastCommandAt` past skipped intervals and only issues commands whose due time is still within the window. An intentional anti-abuse rule caps the remainder of the first catch-up command so offline time cannot purchase a full 12-hour command lifetime.

**Section sources**
- [apps/server/src/actions.ts:45-58](../../../apps/server/src/actions.ts#L45-L58)
- [shared/src/sim/commands.ts:110-118](../../../shared/src/sim/commands.ts#L110-L118)

### Reproducibility problems
When changing the random order, ensure the entire settlement pass consumes the same `Rng` instance in the documented sequence. Do not seed per request and do not use system time as part of game state — time enters only through the `now` parameter. Tests that need fixed outcomes should supply their own `Rng` and `newId` factories.

**Section sources**
- [shared/src/rng.ts:1-17](../../../shared/src/rng.ts#L1-L17)
- [apps/server/src/index.ts:1-60](../../../apps/server/src/index.ts#L1-L60)

### Double energy spending on radar
Manually invoking the radar after settling defaults to `autoScan: true`, which would let the auto-scan pass spend energy again. Always settle manually initiated radar actions with `{ autoScan: false }` so the energy cost happens exactly once, in the order the user expected.

**Section sources**
- [apps/server/src/app.ts:402-428](../../../apps/server/src/app.ts#L402-L428)

## Conclusion
Settlement is a deterministic, side-effect-free computation over snapshots. `apps/server/src/actions.ts.settle()` is the single orchestration boundary: it expires mega-veins, completes timers, rolls over daily state, accrues energy with automatic tapping, processes ore, optionally scans veins, expires commands, diffs progress with `trackProgress(prev, next)`, synchronizes pending drills, and issues commands within slot and interval limits. `apps/server/src/app.ts` wraps that boundary in a uniform load-settle-save cycle for every route, with `POST /api/mine` additionally validating input, running a capped tap loop, crediting only placeable ore, aggregating drops, triggering `rollMegaVein(performed)`, and responding with the minimal payload required by the client.

The immutable return contract is what makes all of this safe to execute across servers, workers, and tests, supports clean delta tracking, and lets clients converge quickly on the authoritative state exposed by `GET /api/state`. Following the prescribed ordering, batching strategy, single-settle-per-request discipline, and `save()`-once policy keeps the simulation correct, efficient, and predictable.

[No sources needed since this section summarizes without analyzing specific files]