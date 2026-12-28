---
title: "State Management, Networking & Live Feed"
source: qoder-repowiki
slug: "client-store-networking-livefeed"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "frontend-application"
---
# State Management, Networking & Live Feed

<cite>
**Referenced Files in This Document **
- [store.ts](../../../apps/client/src/store.ts)
- [api.ts](../../../apps/client/src/api.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [clock.ts](../../../apps/client/src/clock.ts)
- [main.ts](../../../apps/client/src/main.ts)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [config.ts](../../../shared/src/config.ts)
- [store.test.ts](../../../apps/client/test/store.test.ts)
- [clock.test.ts](../../../apps/client/test/clock.test.ts)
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

This document explains four cooperating client modules that keep the Novus 9 web game consistent with its backend: the store (in-memory state and tap batching), the API layer (HTTP transport with Bearer auth), the live feed (WebSocket broadcasts for season and chip-war events), and the clock (server-time derivation used by every timer). Together they implement a single-source-of-truth design where the browser holds a copy of `PlayerState` and applies server messages into it while rendering only when actually interesting data changes.

The store is the central object — it owns the player snapshot, a listener registry, a pending-tap queue, and a promise-chain gate that guarantees network responses are applied in send order. The API module wraps `fetch` and injects the session token; the live module opens a WebSocket and dispatches broadcast messages as custom DOM events; the clock module tracks the offset between local `Date.now()` and the server timestamp returned from `/api/state`, so all game timers can query `serverNow()` deterministically.

## Project Structure

The four files under scrutiny sit at the root of the client application's `src/` directory and are imported by scene, UI, and navigation layers:

```mermaid
graph TB
    subgraph "Client Application"
        MAIN["main.ts<br/>boot, auth, refresh loop"]
        STORE["store.ts<br/>Store singleton"]
        API["api.ts<br/>request(), setToken()"]
        LIVE["live.ts<br/>connectLive()"]
        CLOCK["clock.ts<br/>syncServerTime(), serverNow()"]
        HUD["ui/hud.ts<br/>subscribe + store.run()"]
        NAV["ui/nav.ts<br/>LIVE_EVENT handler"]
        SCENE["scenes/MineScene.ts<br/>store.subscribe + tap()"]
    end

    MAIN --> STORE
    MAIN --> API
    MAIN --> LIVE
    STORE --> API
    STORE --> CLOCK
    HUD --> STORE
    NAV --> LIVE
    SCENE --> STORE
```

**Diagram sources **
- [main.ts:70-94](../../../apps/client/src/main.ts#L70-L94)
- [store.ts:1-20](../../../apps/client/src/store.ts#L1-L20)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [hud.ts:80-120](../../../apps/client/src/ui/hud.ts#L80-L120)
- [nav.ts:1-45](../../../apps/client/src/ui/nav.ts#L1-L45)

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)

## Core Components

### Store — the in-memory cache of PlayerState

The store is exported as a singleton instance `store`. Its responsibilities are:

- **In-memory cache**: `player: PlayerState | null` holds the latest authoritative snapshot. It starts as `null` until boot resolves `/api/state`, after which every mutation flows through this field.
- **Drop trail**: `drops: TapDrop[]` keeps up to `MAX_LOCAL_DROPS = 50` recent drops so floating "+N" labels have something to render. Old entries are spliced off once the list grows beyond the limit.
- **Subscription registry**: `this.listeners` is a `Set<Listener>` populated by `store.subscribe(listener)` and torn down via the returned cleanup function. Every time `setPlayer(...)` runs, each listener is invoked with the new player snapshot and a `StateSource` tag (`'boot' | 'tap' | 'flush' | 'refresh' | 'action' | 'screen'`).
- **Tap outcome model**: `TapOutcome` describes what the caller should show — the real credits dropped, whether the hit was on the mega vein, whether it missed the mega vein, whether the storage was full (`blocked`), or whether the pending queue overflowed (`overflow`).
- **Pending taps**: `pending: PendingTap[]` records each locally credited tap so the server can be reconciled later. Each entry carries whether it targeted the mega vein, which spot was tapped, the local drops, and whether it also damages the mega vein.
- **Batching and flushing**: taps are not sent immediately. They are coalesced over a one-second window by `scheduleFlush()`; when the flush task begins, up to `batchCap` taps (defaulted to `TAP_RATE_LIMIT = 20`) are sliced off the front of the queue and POSTed as a single `/api/mine` request. A 200 response splices confirmed taps out of `pending`; a 429 shrinks `batchCap` to the server-advertised `allowed` count so the next attempt fits. `idle` reports `true` only when there are no pending taps, no flush task in flight, and no scheduled timer — a scheduled debounce also blocks polling.
- **Request chaining and sequence guard**: `this.chain` is a Promise chain that serializes all `requestNow` calls, guaranteeing FIFO ordering. `seq` / `appliedSeq` counters ensure a late response cannot overwrite a newer state if someone bypasses the chain.
- **Periodic reconciliation**: `refresh()` issues a GET against `/api/state`, tagged `'refresh'`. The top-level interval in `main.ts` calls `store.refresh()` every 3 seconds whenever the tab is visible and `store.idle` is true, keeping cached state in sync with the server even when the player is not actively tapping.

**Section sources**
- [store.ts:20-200](../../../apps/client/src/store.ts#L20-L200)
- [store.ts:200-300](../../../apps/client/src/store.ts#L200-L300)
- [config.ts:166-168](../../../shared/src/config.ts#L166-L168)

### api.ts — HTTP transport with Bearer injection

`api.ts` exposes exactly two exported symbols relevant to state management:

- `setToken(value)` persists the session bearer in module scope.
- `request(method, path, body?)` performs the fetch. It stamps `sentAt = Date.now()`, builds headers with `Content-Type: application/json` and an optional `Authorization: Bearer <token>`, stringifies the body only when present, then awaits `response.json()` (falling back to `{}` if JSON parse fails). Non-OK responses throw `ApiError(status, data)`; successful responses with a numeric `serverTime` field call `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)` before returning.

Errors bubble as `ApiError`, carrying the raw HTTP status and the parsed body — callers such as `hud.ts` inspect `errorText(error)` and toast them.

Note that the base URL for `path` is resolved relative to `location.origin` by the browser's native `fetch`; the code passes bare paths such as `/api/state`, `/api/mine`, `/ws`, which resolve against the host serving the page. No explicit base URL configuration exists.

**Section sources**
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)

### live.ts — WebSocket broadcast and reconnect

`connectLive(onChipWar)` opens a `WebSocket` to `${protocol}://${host}/ws` (switching between `wss`/`ws` based on `location.protocol`). On every `message` event it JSON-parses the payload; invalid frames are dropped silently. Recognized messages dispatch two things: an `onChipWar()` callback for `type === 'chipwar'`, and a `new CustomEvent(LIVE_EVENT, { detail: message })` on `document` for everything else (including faction pot/ranking updates).

Reconnection is automatic: on `close`, if the socket was not intentionally closed, a 5-second `setTimeout` reopens it. The returned cleanup function sets `closed = true`, cancels the retry timer, and closes the socket. There is no explicit `reject` handler in this file — the `close` event is the sole disconnect signal used.

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

### clock.ts — server-time derivation without polling

Three exports cooperate to replace `Date.now()` for game logic:

- `syncServerTime(serverTime, clientTime)` stores `offset = serverTime - clientTime`, ignoring non-finite values.
- `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)` computes the midpoint `(sentAt + receivedAt) / 2` as the effective local clock value when `serverTime` was captured, calling `syncServerTime`.
- `serverNow()` returns `Date.now() + offset`.

Because the offset is stored once per round trip and never polled again, every subsequent check of `serverNow()` stays consistent across mines, drill readiness, mega-vein expiry, and daily yields.

**Section sources**
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [clock.test.ts:1-42](../../../apps/client/test/clock.test.ts#L1-L42)

## Architecture Overview

The four modules coordinate around a single `PlayerState` replica. Boot pulls the initial snapshot and token; the store owns mutations and pushes them to listeners; the API layer supplies the wire format; the live module injects cross-client events; the clock keeps timestamps comparable.

```mermaid
sequenceDiagram
    participant Browser as "Browser"
    participant Main as "main.ts"
    participant Store as "store.ts"
    participant Api as "api.ts"
    participant Clock as "clock.ts"
    participant Server as "Backend"

    Browser->>Main: load page
    Main->>Api: request('POST', '/api/auth', payload)
    Api->>Clock: syncServerTimeFromResponse(serverTime, sentAt, receivedAt)
    Api-->>Main: { token, player }
    Main->>Store: setToken(token), setPlayer(player)
    Main->>Store: store.refresh()
    Store->>Api: request('GET', '/api/state')
    Api->>Clock: syncServerTimeFromResponse(...)
    Api-->>Store: data.player
    Store->>Store: setPlayer(data.player, 'refresh')
    Store-->>Main: listeners fire -> renderHud(hud)

    Note over Store,Api: Periodic 3s refresh when idle
    Store->>Api: request('GET', '/api/state')
    Api->>Server: GET /api/state
    Server-->>Api: { player, serverTime }
    Api->>Clock: syncServerTimeFromResponse(...)
    Api-->>Store: data
    Store->>Store: setPlayer(data.player, 'refresh')
```

**Diagram sources **
- [main.ts:70-94](../../../apps/client/src/main.ts#L70-L94)
- [store.ts:45-110](../../../apps/client/src/store.ts#L45-L110)
- [api.ts:15-30](../../../apps/client/src/api.ts#L15-L30)
- [clock.ts:5-18](../../../apps/client/src/clock.ts#L5-L18)

## Detailed Component Analysis

### Store internals — tap→buffer→POST pipeline

The tap path is split into three phases. First, `tap(mega, spot)` performs *local* validation and crediting against the in-memory `player`:

- If there is no cached player, return an empty outcome.
- If `storageUsed(player) >= storageCapacity(player)`, mark `blocked` and do not touch veins or the mega vein.
- If `pending.length >= OFFLINE_TAP_BACKLOG` (300), mark `overflow` and reject the tap entirely.
- For mega hits, verify `megaVeinActive(vein, serverNow())`; an expired mega vein returns `expired` and leaves `tapsLeft` unchanged. Otherwise credit `addDropsCredited`, decrement `tapsLeft`, push a `{ mega: true, ... }` pending entry, append drops, call `setPlayer(next, 'tap')`, and schedule the flush.
- For ordinary taps, resolve the vein by `spot`, call `consumeVein`, roll `rollTap(...)` and `applyTapCredited`, apply `syncPendingDrill`, and record `missed` if the mega vein was active and loses HP. Push the pending entry, update state, and schedule the flush.

Then `scheduleFlush()` debounces with a single `window.setTimeout` over 1 second. When it fires, `flush()` serialises a batch via `enqueue(() => ...)`, slices `Math.min(this.pending.length, this.batchCap)` entries, counts mega hits separately, aggregates ordinary taps by `spot` into a `veinTaps` array, and posts `{ taps, megaHits, veinTaps }` to `/api/mine`. On success it splices the batch from `pending`, resets `batchCap = TAP_RATE_LIMIT`, replaces `drops` with the server-issued ones, and — if the response was skipped because it had already been accounted for — issues a full `refresh()`. On failure, the batch stays in `pending` and `batchCap` is clamped to `max(1, min(TAP_RATE_LIMIT, allowed))`. After finishing, a follow-up flush is rescheduled 2 seconds later if anything is still pending.

A separate helper, `run(path, body)`, awaits `flushPending()` then issues a generic `POST /...` action, used by `hud.ts` for radar, teleport receive-drill, and similar commands. The top-level interval in `main.ts` also guards against stale state by calling `store.refresh()` every 3 s when the tab is visible and `store.idle`.

```mermaid
flowchart TD
    Start(["tap(mega, spot)"]) --> HasPlayer{"player cached?"}
    HasPlayer -->|No| EmptyOutcome["Return empty TapOutcome"]
    HasPlayer -->|Yes| FullStorage{"storageUsed >= capacity?"}
    FullStorage -->|Yes| Blocked["Return blocked = true"]
    FullStorage -->|No| Overflow{"pending.length >= 300?"}
    Overflow -->|Yes| OverFlow["Return overflow = true"]
    Overflow -->|No| IsMega{"mega?"}
    IsMega -->|Yes| MegaValid{"megaVein active?"}
    MegaValid -->|No| Expired["Return expired = true"]
    MegaValid -->|Yes| CreditMega["addDropsCredited, dec tapsLeft"]
    CreditMega --> PushMega["push pending {mega:true}, setPlayer, scheduleFlush"]
    IsMega -->|No| ResolveVein["consumeVein(veins by spot)"]
    ResolveVein --> VeinOk{"vein consumed?"}
    VeinOk -->|No| NoHit["Return empty drops"]
    VeinOk -->|Yes| Roll["applyTapCredited + rollTap"]
    Roll --> MissCheck{"megaVein active?"}
    MissCheck -->|Yes| DecHp["decrement megaVein.hp"]
    MissCheck -->|No| KeepHp["no change"]
    DecHp --> PushOrdinary["push pending {spot,drops,missed}"]
    KeepHp --> PushOrdinary
    PushMega --> Schedule["scheduleFlush()"]
    PushOrdinary --> Schedule
    Schedule --> Debounce["setTimeout 1s"]
    Debounce --> Flush["flush(): enqueue(batch of batchCap)"]
    Flush --> PostMine["POST /api/mine {taps, megaHits, veinTaps}"]
    PostMine --> Ok{"status ok?"}
    Ok -->|Yes| Splice["splice batch, reset batchCap, replace drops"]
    Ok -->|No| Backlog["cap pending at 300"]
    Splice --> NextTick["next pending scheduled at 2s"]
    Backlog --> NextTick
```

**Diagram sources **
- [store.ts:140-200](../../../apps/client/src/store.ts#L140-L200)
- [store.ts:200-300](../../../apps/client/src/store.ts#L200-L300)
- [config.ts:166-168](../../../shared/src/config.ts#L166-L168)

**Section sources**
- [store.ts:20-200](../../../apps/client/src/store.ts#L20-L200)
- [store.ts:200-300](../../../apps/client/src/store.ts#L200-L300)
- [store.test.ts:1-120](../../../apps/client/test/store.test.ts#L1-L120)

### Subscribe-driven re-render path

Every component registers interest in state changes rather than polling. `main.ts` subscribes once during boot and renders the whole HUD; `MineScene.ts` subscribes in its own lifecycle; `ui/nav.ts` subscribes specifically keyed by source so it can react differently to `'tap'` versus `'screen'` updates. Because `setPlayer` iterates `this.listeners` synchronously, re-renders happen inline with state mutation, and components may perform identity checks on their selector-derived values to skip redundant work. `nav.ts` ignores `'refresh'` and `'flush'` updates and throttles screen redraw through `queueMicrotask`, so it only repaints when the open panel is not the mine itself.

```mermaid
sequenceDiagram
    participant Scene as "MineScene.ts"
    participant Hud as "hud.ts"
    participant Store as "store.ts"
    participant Nav as "nav.ts"

    Scene->>Store: store.subscribe(callback)
    Hud->>Store: store.subscribe(() => renderHud(hud))
    Nav->>Store: store.subscribe((_player, source) => ...)
    Note over Store: listeners Set populated

    Store->>Store: setPlayer(newPlayer, 'tap')
    Store->>Scene: callback(newPlayer, 'tap')
    Store->>Hud: callback(newPlayer, 'tap')
    Store->>Nav: callback(newPlayer, 'tap')
    Note over Scene,Hud,Nav: Each listener decides independently what to repaint
```

**Diagram sources **
- [store.ts:60-80](../../../apps/client/src/store.ts#L60-L80)
- [main.ts:40-50](../../../apps/client/src/main.ts#L40-L50)
- [MineScene.ts:100-110](../../../apps/client/src/scenes/MineScene.ts#L100-L110)
- [nav.ts:47-52](../../../apps/client/src/ui/nav.ts#L47-L52)

### How mine submission routes through the store

Although `api.ts` exposes `request()`, tapping never calls it directly. Instead, `store.tap(...)` builds `PendingTap` objects and lets `flush()` decide the timing and grouping. This centralization is what allows:

- deduplication of consecutive taps targeting the same vein into a single `veinTaps` count,
- enforcement of `OFFLINE_TAP_BACKLOG` (300) and `TAP_RATE_LIMIT` (20),
- rate-limit feedback from `429 { allowed }` shrinking the next batch size,
- atomic removal of only confirmed entries from `pending`,
- correct `blocked`/`overflow`/`expired` diagnostics surfaced to callers.

Generic actions that must observe an up-to-date inventory use `store.run(path, body)`, which awaits `flushPending()` first so the server sees any queued taps before processing the command.

**Section sources**
- [store.ts:220-300](../../../apps/client/src/store.ts#L220-L300)
- [api.ts:15-30](../../../apps/client/src/api.ts#L15-L30)

### Live feed message flow

Broadcasts arrive as standard DOM custom events, decoupled from the store entirely. Consumers subscribe to `LIVE_EVENT` and read `event.detail.type`, distinguishing `faction` (pot, ranking) from `chipwar` (special overlay trigger). When the connection drops, the internal `close` handler waits five seconds and reopens automatically; a consumer-supplied `onChipWar` callback fires synchronously inside the `message` handler so chip-war visuals can be raised immediately, before the periodic refresh would otherwise notice. `main.ts` wires `connectLive(refreshSeason)` so each incoming broadcast also re-fetches the season countdown.

```mermaid
sequenceDiagram
    participant WS as "WebSocket /ws"
    participant Live as "live.ts"
    participant Doc as "document"
    participant Nav as "nav.ts"

    Live->>WS: new WebSocket('/ws')
    WS-->>Live: message { type: 'faction', pot, ranking }
    Live->>Doc: CustomEvent('novus:live', { detail })
    Doc-->>Nav: event listener fires
    Nav->>Nav: redraw faction panel from event.detail
    WS-->>Live: close
    Live->>Live: setTimeout(open, 5000)
    Live->>WS: re-open after 5s
```

**Diagram sources **
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)
- [nav.ts:40-50](../../../apps/client/src/ui/nav.ts#L40-L50)

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

### Clock synchronization details

Clock correction happens exclusively inside `api.request()`, invoked by `store.refresh()` (periodic), by `store.requestNow()` on the flush post, and during boot authentication. `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)` takes the midpoint of the round-trip as the effective local instant, which makes the computed offset robust against transmission delay. From that point on, `serverNow()` is the canonical time source for `megaVeinActive`, `dailyYield`, drill readiness, and all other timed gameplay logic. Tests confirm that setting the system clock forward still yields a monotonic `serverNow()` and that the midpoint heuristic produces exact alignment when the server timestamp equals the mid-interval wall clock.

**Section sources**
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [clock.test.ts:1-42](../../../apps/client/test/clock.test.ts#L1-L42)

## Dependency Analysis

```mermaid
graph LR
    API["api.ts"] --> CLOCK["clock.ts"]
    STORE["store.ts"] --> API
    STORE --> CLOCK
    MAIN["main.ts"] --> STORE
    MAIN --> API
    MAIN --> LIVE["live.ts"]
    HUD["ui/hud.ts"] --> STORE
    NAV["ui/nav.ts"] --> LIVE
    SCENE["scenes/MineScene.ts"] --> STORE
    TESTS["test/*.ts"] --> STORE
    TESTS --> CLOCK
```

**Diagram sources **
- [store.ts:1-20](../../../apps/client/src/store.ts#L1-L20)
- [api.ts:1-5](../../../apps/client/src/api.ts#L1-L5)
- [main.ts:1-10](../../../apps/client/src/main.ts#L1-L10)

Key observations:

- **No circular imports**: `store.ts` imports from `api.ts` and `clock.ts`; `api.ts` imports only `clock.ts`; `clock.ts` has no project dependencies. This acyclic shape keeps testing straightforward.
- **Single shared reference**: the singleton `store` instance is the only place `PlayerState` is mutated; every consumer reads through selectors or subscriptions.
- **Cross-module coupling via `clientTime` aliasing**: `store.ts` imports `serverNow` from `clock.ts` inside the tap branch, meaning the local mega-vein decision depends on clock state being initialized — typically by the first `request()` during boot.

**Section sources**
- [store.ts:1-20](../../../apps/client/src/store.ts#L1-L20)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)

## Performance Considerations

**Selector-driven re-renders.** `store.subscribe` invokes *all* registered listeners on every `setPlayer` call, including on every tap and every refresh. Components that render large subtrees should derive immutable values inside their callbacks and compare identity before touching the DOM. For example, comparing `prev.energy === energy` avoids rebuilding the HUD when only unrelated fields changed. `ui/nav.ts` already inspects the `StateSource` argument to treat `'tap'` and `'screen'` differently and ignores `'refresh'`/`'flush'` updates entirely, which limits reactive updates to the panels that actually care about them.

**Tap batching reduces HTTP overhead.** A burst of taps becomes batches of `TAP_RATE_LIMIT = 20` instead of individual posts. Combined with the one-second debounce in `scheduleFlush`, rapid clicking does not produce proportional network churn. When the backlog fills at `OFFLINE_TAP_BACKLOG = 300`, additional taps are rejected immediately rather than queuing unbounded work.

**Promise chaining avoids interleaved patches.** `this.chain` serializes `requestNow`, so even if two flushes race, their responses are applied strictly in send order. The `seq`/`appliedSeq` counters provide a safety net against any future bypass of the chain.

**Freshness cost.** The 3-second interval in `main.ts` runs only when `store.idle` is true (no pending taps, no flush in flight, and no scheduled timer), avoiding a refresh storm during heavy interaction. The `idle` getter intentionally includes the timer flag so that a debounced flush also suppresses polling.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Excessive re-renders

Symptom: HUD blinks or janks repeatedly during fast tapping, and the profiler shows many identical render calls.

Diagnosis: `store.setPlayer` calls every listener synchronously, so a broad subscription re-renders everything on every change. Check whether your subscriber recomputes the whole view instead of selecting specific fields. Compare previous and next selector values by identity (`===`) before mutating the DOM. Confirm you are not registering duplicate subscribers in a hot path (e.g., inside a draw loop).

Evidence: `store.subscribe` adds unconditionally to the `Set`, and `setPlayer` iterates the entire set.

**Section sources**
- [store.ts:60-80](../../../apps/client/src/store.ts#L60-L80)
- [hud.ts:80-120](../../../apps/client/src/ui/hud.ts#L80-L120)

### Race conditions between queued taps and pending responses

Symptom: a tap appears twice, or a vein is drained faster than expected after network recovery.

Diagnosis: The store protects ordering with `seq`/`appliedSeq` and `this.chain`, but a fresh `refresh()` can overlap a flush if the refresh completes before the prior flush's `.finally` clears `flushTask`. Inside `requestNow`, `skipPending` is passed to `withPending` for `/api/mine` answers so a response acknowledging a batch is not double-applied — the current `withPending(state, skip)` signature receives the skip count and loops starting at that index, which is correct for preventing a re-application of already-batched credits. Verify that no caller invokes `refresh()` concurrently with an in-flight `run(path, body)` beyond the intended idle-gate.

Evidence: `run()` awaits `flushPending()` before issuing its own `requestState`, ensuring pending taps are flushed first; `refresh()` is gated by `store.idle`, which includes both the flush task and the scheduled timer.

**Section sources**
- [store.ts:90-140](../../../apps/client/src/store.ts#L90-L140)
- [store.ts:280-300](../../../apps/client/src/store.ts#L280-L300)

### Duplicate messages after reconnect

Symptom: a faction pot change fires twice immediately after the socket reconnects.

Diagnosis: `live.ts` reconnects only on `close`, resubscribing the `message` and `close` handlers on the *new* socket instance. A duplicate should therefore be impossible unless an external consumer adds multiple listeners. If duplicates occur, check whether the page is instantiated more than once (multiple `connectLive` calls) or whether a higher-level handler re-adds the `LIVE_EVENT` listener. Also note that this implementation does not handle `reject` (the `error` event); connectivity problems surface through `close`, so a misbehaving server closing the handshake can be indistinguishable from an intentional shutdown in this layer.

**Section sources**
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)

### Incorrect energy counts caused by clock skew

Symptom: drill readiness shows wrong countdowns, mega veines expire unexpectedly early or late, or daily yields are calculated wrong.

Diagnosis: All time-based decisions call `serverNow()`, which depends on `offset` established by `syncServerTimeFromResponse`. That call runs only inside `request()` — i.e., on `/api/auth`, `/api/state`, and `/api/mine` responses. If a session boots quickly and the player never observes a clock-synced request before relying on time, `offset` remains the uninitialized default (`0`), and `serverNow()` degrades to `Date.now()`. Ensure `store.refresh()` is awaited during boot before any timed UI is shown. In tests, `serverNow()` is verified to advance monotonically after `syncServerTime` and to respect the RTT midpoint heuristic.

**Section sources**
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [clock.test.ts:1-42](../../../apps/client/test/clock.test.ts#L1-L42)
- [main.ts:70-94](../../../apps/client/src/main.ts#L70-L94)

### Practical usage patterns

- **Submitting taps in one request**: call `store.tap(...)` repeatedly in quick succession, then advance fake timers by one second so `scheduleFlush()` fires; `flush()` sends `Math.min(total, batchCap)` taps in a single POST. With the default `TAP_RATE_LIMIT = 20`, a burst of 40 taps splits into exactly two requests of 20 each; the tests verify that larger bursts drain across multiple requests.
- **Subscribing to just one field**: register a subscriber that derives only the energy value, compares it against the previous value by `===`, and returns early if unchanged. Combine with the `StateSource` parameter in `nav.ts` to ignore `'refresh'` and `'flush'` updates and avoid unnecessary redraws on other screens.
- **Handling a lost socket during a long play session**: rely on `connectLive`'s built-in `close` → 5 s retry. To make the UI tolerant, add a `visibilitychange` handler that calls `store.refresh()` when the tab regains focus, as `main.ts` already does. The `ApiError` thrown by `request()` propagates through `store.run()` chains and can be caught by callers for user-facing messages.

**Section sources**
- [store.test.ts:40-120](../../../apps/client/test/store.test.ts#L40-L120)
- [main.ts:70-94](../../../apps/client/src/main.ts#L70-L94)
- [api.ts:15-30](../../../apps/client/src/api.ts#L15-L30)
- [config.ts:166-168](../../../shared/src/config.ts#L166-L168)

## Conclusion

The store–api–live–clock quartet implements a clean separation of concerns: the store owns mutable `PlayerState` and emits changes, the API handles serialization and timing, the live module broadcasts cross-client events, and the clock provides a drift-corrected global timestamp. The design keeps a single in-memory cache authoritative, batches taps into one HTTP call, serializes responses so no patch ever races another, and drives the UI purely through explicit subscriptions. Understanding these boundaries makes it straightforward to add new observable fields (by adding a subscriber), tolerate transient disconnects (via the pending queue and automatic WS reconnect), and diagnose timing-related bugs by tracing `serverNow()` back to its last `syncServerTimeFromResponse` invocation.