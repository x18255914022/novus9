---
title: "Desant Token Bridge & WebSocket Live Feed"
source: qoder-repowiki
slug: "desant-token-and-live-feed"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gameplay-systems"
---
# Desant Token Bridge & WebSocket Live Feed

<cite>
**Referenced Files in This Document**
- [desant.ts](../../../apps/server/src/desant.ts)
- [ws.ts](../../../apps/server/src/ws.ts)
- [app.ts](../../../apps/server/src/app.ts)
- [index.ts](../../../apps/server/src/index.ts)
- [seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [config.ts](../../../apps/server/src/config.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [main.ts](../../../apps/client/src/main.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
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
This document explains two cross-cutting delivery mechanisms used by Novus 9:

- **Desant token bridge**: how the server creates and signs a player summary token, which HTTP endpoint exposes it, what response shape callers receive, and how a cooperating second service verifies it.
- **WebSocket live feed**: how the server maintains an in-memory broadcast hub, how the seasonal chip-war tick pushes ranking updates into it, and how the client reconnects after drops, publishes a normalized event, and delegates authoritative state recovery to the store.

Both are supplementary delivery channels. Authoritative game state still flows through REST endpoints, so clients recover by refetching when streaming gaps or stale envelopes appear.

## Project Structure
Server-side transport and signing live under `apps/server/src`; the browser-side wrapper, process bootstrap, and navigation integration live under `apps/client/src`.

```mermaid
graph TB
  Client["Browser<br/>apps/client/src"]
  Main["Main bootstrap<br/>main.ts"]
  LiveModule["connectLive()<br/>live.ts"]
  Nav["Navigation mount<br/>ui/nav.ts"]
  Store["Store<br/>store.ts"]
  WSServer["HTTP + /ws Hub<br/>index.ts → ws.ts"]
  ExpressApp["Express routes<br/>app.ts"]
  Hub["createHub()<br/>ws.ts"]
  SeasonTick["runSeasonTick<br/>seasonTick.ts"]
  Season["runChipWar / season<br/>season.ts"]
  Desant["desant.make / verify<br/>desant.ts"]

  Client --> Main
  Main --> LiveModule
  Main --> Store
  Nav --> Store
  LiveModule --> WSServer
  WSServer --> Hub
  ExpressApp --> Hub
  ExpressApp --> Desant
  SeasonTick --> Season
  SeasonTick --> Hub
```

**Section sources**
- [index.ts:24-47](../../../apps/server/src/index.ts#L24-L47)
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)
- [app.ts:435-461](../../../apps/server/src/app.ts#L435-L461)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [main.ts:95-106](../../../apps/client/src/main.ts#L95-L106)
- [nav.ts:47-53](../../../apps/client/src/ui/nav.ts#L47-L53)

## Core Components
- **`makeDesantToken` and `verifyDesantToken`** produce a base64url-encoded version-one payload plus an HMAC-SHA256 signature derived from `DESANT_SECRET`, and validate both with constant-time comparison.
- **GET `/api/desant`** checks for the configured secret, refuses operation until the season has started, looks up the active player's faction rank, and returns `{ token, place, multiplier, final, secondGameUrl }`.
- **`createHub(server)`** registers a `ws` server at `/ws`, tracks each socket in a `Set`, removes it on close, serializes every envelope once, and only delivers to sockets whose `readyState === 1`.
- **`runSeasonTick(db, now, broadcast, onError)`** invokes `runChipWar` every 30 seconds and broadcasts `{ type: 'chipwar', ranking }` only when that function reports `ran` or `ended`.
- **`connectLive(onChipWar)`** resolves origin-dependent `wss`/`ws` against `location`, opens `/ws`, dispatches a parsed `novus:live` event plus a targeted callback, reschedules a reconnect five seconds after every close unless explicitly torn down, and returns teardown.
- **`Store`** remains outside the WebSocket layer; it queues ordered state requests, overlays unacknowledged taps through `withPending`, and notifies listeners so screens can refetch authoritative data without reloading.

**Section sources**
- [desant.ts:30-76](../../../apps/server/src/desant.ts#L30-L76)
- [app.ts:445-461](../../../apps/server/src/app.ts#L445-L461)
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)
- [index.ts:35-47](../../../apps/server/src/index.ts#L35-L47)
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)
- [store.ts:85-92](../../../apps/client/src/store.ts#L85-L92)

## Architecture Overview
The desant bridge exchanges signed HTTP payloads between backends, while the live feed publishes lightweight notifications over a single persistent WebSocket per browser tab.

```mermaid
sequenceDiagram
  participant Second as "Second game"
  participant Server as "Express<br/>app.ts"
  participant Desant as "desant.ts"
  participant Browser as "Browser"
  participant Live as "connectLive<br/>live.ts"
  participant Hub as "Hub<br/>ws.ts"
  participant Tick as "seasonTick.ts"

  Second->>Server: "GET /api/desant"
  Server->>Desant: "makeDesantToken(state, rank, season, secret, now)"
  Desant-->>Server: "body.signature"
  Server-->>Second: "{ token, place, multiplier, final, secondGameUrl }"
  Second->>Desant: "verifyDesantToken(token, DESANT_SECRET)"
  Desant-->>Second: "payload or null"

  Browser->>Live: "connectLive(refreshSeason)"
  Live->>Hub: "WebSocket open to /ws"
  Note over Hub,Browser: "Client added to in-memory Set"

  Server->>Tick: "every 30 s runSeasonTick(...)"
  Tick->>Tick: "runChipWar(db, now)"
  Tick->>Hub: "broadcast { type: 'chipwar', ranking }"
  Hub-->>Live: "message frame"
  Live-->>Browser: "CustomEvent 'novus:live'"
```

**Section sources**
- [app.ts:445-461](../../../apps/server/src/app.ts#L445-L461)
- [desant.ts:30-76](../../../apps/server/src/desant.ts#L30-L76)
- [index.ts:35-47](../../../apps/server/src/index.ts#L35-L47)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)

## Detailed Component Analysis

### Desant Token Bridge

#### Payload creation
`makeDesantToken(player, rank, season, secret, now)` builds a version-one object with the player identifier, faction, drill level, contribution, weapons, enhancers, computed place, place-based multiplier, score, season start timestamp, completion flag, and issuance time. It base64url-encodes the JSON body and appends a separate base64url HMAC-SHA256 signature produced from the same `secret`. The returned value is `body.signature`.

Key behavior verified from the implementation:
- Signature covers only the already base64url-encoded body text.
- Timestamps are numeric epoch milliseconds; `season` carries `season.startedAt`, not an integer season ID.
- On invalid inputs (for example, empty strings or missing arrays), the caller is responsible for preventing malformed construction — the function does not throw but may return unexpected string fragments if called incorrectly. Callers must check upstream validation.

```mermaid
flowchart TD
  Start(["makeDesantToken(...)"]) --> Build["Build v1 DesantPayload"]
  Build --> Encode["base64url(JSON.stringify(payload))"]
  Encode --> Sign["HMAC-SHA256(body, secret).digest('base64url')"]
  Sign --> Join["Return body + '.' + signature"]
```

**Section sources**
- [desant.ts:1-33](../../../apps/server/src/desant.ts#L1-L33)
- [desant.ts:34-49](../../../apps/server/src/desant.ts#L34-L49)

#### Signature verification
`verifyDesantToken(token, secret)` splits on the first dot. If either part is empty, recomputation proceeds but fails because the inputs differ. Otherwise it:

1. Recomputes the HMAC from the received base64url body using the provided `secret`.
2. Compares lengths with `!==` before calling `timingSafeEqual`, short-circuiting mismatched-length cases.
3. Compares buffers constantly.
4. Decodes the body from base64url and parses JSON.
5. Returns `null` when JSON parsing fails, including for malformed tokens.

Successful verification yields a `DesantPayload` object whose fields must all be checked by the consumer: `v`, `player`, `faction`, `place`, `multiplier`, `seasonScore`, `contribution`, `weapons`, `drill`, `enhancers`, `season`, `final`, and `issuedAt`.

```mermaid
flowchart TD
  Split(["Split token at '.'"]) --> Parts{"Exactly two parts?"}
  Parts -->|No| Null(["Return null"])
  Parts -->|Yes| Compute["Recompute HMAC(base64url(body), secret)"]
  Compute --> Length{"Buffer lengths equal?"}
  Length -->|No| Null
  Length -->|Yes| Constant{"timingSafeEqual match?"}
  Constant -->|No| Null
  Constant -->|Yes| Parse["base64url decode then JSON.parse"]
  Parse --> Valid{"Parseable JSON?"}
  Valid -->|No| Null
  Valid -->|Yes| Payload(["Return DesantPayload"])
```

**Section sources**
- [desant.ts:51-76](../../../apps/server/src/desant.ts#L51-L76)

#### Endpoint contract
The route lives at `GET /api/desant`:

| Aspect | Behavior |
|---|---|
| Method | GET |
| Missing secret | Responds `503` with `{ error: "desant secret not configured" }` |
| Season pending | Responds `409` with `{ error: "season not started", nextChipWarAt }` before computing any token |
| Active request | Loads `load(ctx.db, playerId)`, finds the matching faction row via `ranking(ctx.db)`, and computes `final` from `season.state === 'ended'` |
| Response body | `{ token, place, multiplier, final, secondGameUrl }` |
| Time source | `ctx.now()`, not unsynchronized client clock |
| Intended audience | Backends; authentication is expected to come from the surrounding application context |

Important practical consequence: unlike many other endpoints, `/api/desant` does **not** include `nextChipWarAt` when it succeeds. Only the failure branch returns that field. Consumers should treat an empty `secondGameUrl` as an explicit deployment signal, but should never use it alone to locate the real endpoint.

Failure path matrix:

| Condition | Status | Body |
|---|---|---|
| `ctx.config.desantSecret` missing | 503 | `{ error: "desant secret not configured" }` |
| `season.state === 'pending'` or `startedAt === null` | 409 | `{ error: "season not started", nextChipWarAt }` |
| Faction row not found by `find(r => r.faction === state.faction)` | Unhandled `TypeError` from `!` | Propagates to Express error handler, not a friendly envelope |
| Success | 200 | `{ token, place, multiplier, final, secondGameUrl }` |

Callers should always inspect `response.status` and handle the 409 branch before treating `token` as usable.

**Section sources**
- [app.ts:445-461](../../../apps/server/src/app.ts#L445-L461)
- [config.ts:1-19](../../../apps/server/src/config.ts#L1-L19)

#### Second-game receive-and-verify flow
A cooperating second service should:

1. Request `GET /api/desant` and read `response.status` before reading the body.
2. Reject `503` as configuration failure and `409` as an immature season.
3. Read `token` and its companion fields (`place`, `multiplier`, `final`, `secondGameUrl`).
4. Validate `token.length > 0` before passing it to verification.
5. Verify locally using its own copy of the exact same `DESANT_SECRET`.
6. Treat `null` as denial; do not log the raw token unless required for diagnostics.
7. Inspect `v`, `season`, `issuedAt`, and `final`, then validate `faction` and `player` before trusting rank-related numbers.
8. Refetch from the authoritative API when `final` changes, since `final` also reflects whether the season ended.

Common diagnosis order:

1. Check response status instead of assuming a parseable body.
2. Confirm `DE SANT_SECRET` matches exactly between deployments, including trailing whitespace and environment loader differences.
3. Confirm the signer uses `base64url` for both body and digest — `Buffer.from(string).toString('base64url')` is not identical to `Buffer.from(string).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')` performed manually.
4. Confirm `secondGameUrl` points at the intended host; a wrong value usually indicates deployment drift that often accompanies secret drift.
5. Ensure `/api/desant` is reachable from the second service's network boundary.

[No diagram needed beyond the sequence above.]

### WebSocket Live Feed

#### Hub lifecycle
`createHub(server)` attaches a `ws.WebSocketServer` to the shared Node `http.Server` with `path: '/ws'`. Every accepted connection adds its socket to a module-scoped `Set`. A one-argument `close` listener deletes exactly that socket. There is no ping loop, heartbeat, expiry, or backlog cleanup.

Broadcast behavior:

- `JSON.stringify(message)` happens once per call.
- Each stored socket is inspected; only those with `readyState === WebSocket.OPEN` receive `send`.
- Iterating over a live `Set` while deleting is safe here because deletion occurs in a separate `close` listener, not inside the loop itself.
- There is no acknowledgement, subscription model, duplicate filter, re-synchronization protocol, or maximum message size guard.
- Broadcasting errors during `socket.send` propagate to the runtime's default unhandled rejection behavior; production consumers should wrap calls in their own safety net if customizing `broadcast`.

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Connected : "connection accepted"
  Connected --> Closed : "socket.close"
  Connected --> Removed : "close event removes from Set"
  Removed --> Idle : "garbage collected"
  Note right of Removed : "Closed sockets stay as long as\nthe tab reference survives,\nbut readyState != OPEN blocks send"
```

**Section sources**
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)

#### Broadcast contract
Message envelopes carry a required `type` discriminator.

| Envelope field | `chipwar` |
|---|---|
| `type` | `"chipwar"` |
| `ranking` | `RankRow[]` supplied by `runChipWar` |
| `faction` | Absent |
| `pot` | Absent |

Clients also parse a legacy-looking `faction` / `pot` shape declared in `LiveMessage`, but the current server produces only the `chipwar` variant from `seasonTick.ts`. Safe consumers ignore unknown types and tolerate absent optional fields.

Contract rules:
- Callers must pass a complete envelope; `JSON.stringify` tolerates extra properties but downstream parsers should ignore them.
- Clients must de-duplicate consecutive snapshots; there is no semantic change indicator embedded in the message.
- No acknowledgment or replay guarantee exists.
- A disconnected client receives later authoritative data through normal HTTP endpoints rather than through the stream.

**Section sources**
- [ws.ts:11-18](../../../apps/server/src/ws.ts#L11-L18)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [live.ts:5-10](../../../apps/client/src/live.ts#L5-L10)

#### Season tick and push logic
Startup wiring:

1. `index.ts` creates the Express app, the Node HTTP server, and the hub.
2. `ctx.hub` is assigned the live hub so routes can publish if needed.
3. `startSeason(ctx.db, Date.now())` initializes the season engine.
4. A process-wide `setInterval` with 30,000 ms period invokes `runSeasonTick(ctx.db, Date.now(), (message) => hub.broadcast(message))`.

Inside `runSeasonTick`:

1. `runChipWar(db, now)` runs the chip-war advancement step.
2. If the result reports `result.ran` or `result.ended`, the hook emits `{ type: 'chipwar', ranking: result.ranking }`.
3. Errors from `runChipWar` go to `onError`, which defaults to `console.error('chip war tick failed:', error)`; a failing database query cannot terminate the process through this interval.

```mermaid
flowchart TD
  Interval(["Every 30,000 ms"]) --> Run["runSeasonTick(db, now, broadcast)"]
  Run --> Try{"runChipWar() throws?"}
  Try -->|Yes| Log["onError(error)"]
  Try -->|No| Decision{"result.ran || result.ended?"}
  Decision -->|No| Skip["No broadcast this tick"]
  Decision -->|Yes| Emit["broadcast({ type: 'chipwar', ranking })"]
```

**Section sources**
- [index.ts:35-47](../../../apps/server/src/index.ts#L35-L47)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)

### Client WebSocket Wrapper

#### Connection lifecycle
`connectLive(onChipWar)` defines three internal flags:

| Flag | Purpose |
|---|---|
| `socket` | Current `ws.WebSocket` instance or `null` |
| `retry` | Timeout handle for the 5,000 ms reconnect delay |
| `closed` | Teardown sentinel preventing further reconnect attempts |

`open()` skips immediately if already closed, constructs an origin-safe URL from `location.protocol` and `location.host`, and installs `message` and `close` handlers. Malformed JSON is silently ignored. For `type === 'chipwar'`, the caller's `onChipWar` executes, then a `CustomEvent` named `novus:live` is dispatched with the whole parsed envelope. Any subsequent close triggers another attempt only while `closed` remains false.

Teardown sets the sentinel, clears the pending retry timer, and closes the underlying socket. Repeated teardown calls are idempotent because `open()` guards on `closed`.

Current characteristics worth documenting explicitly:

- Fixed five-second reconnect delay — no exponential backoff and no jitter.
- Exactly one active socket per `connectLive` invocation.
- No reconnection counter, session resume, or reconnect reason exposed.
- A component owning the returned teardown must retain it; otherwise every closing tab, SPA navigation, or Phaser destroy leaks a reconnect loop until the page is unloaded.

```mermaid
stateDiagram-v2
  [*] --> Opening : "connectLive()"
  Opening --> Opened : "connection opened"
  Opened --> Opened : "parse → dispatch novus:live"
  Opened --> Scheduled : "close with closed === false"
  Scheduled --> Opening : "setTimeout(open, 5000)"
  Opening --> Closed : "teardown invoked"
  Closed --> Closed : "no further attempts"
```

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

#### Integration with bootstrap and navigation
`startGame()` in `main.ts` mounts screen components, subscribes HUD rendering, begins visibility-aware polling, and finally calls `connectLive(refreshSeason)`. The refresh callback performs `GET /api/season`, captures `nextChipWarAt`, and forwards it to the HUD countdown; failures are swallowed so a dropped feed does not block game boot.

`mountScreens` in `ui/nav.ts` subscribes to `novus:live`. When the currently shown tab is not `'mine'`, it re-renders that screen. `Store.subscribe` additionally schedules a microtask-only re-render after `refresh` or `flush` operations, avoiding redundant work while keeping lists consistent across tabs.

The important distinction: the WebSocket wrapper **does not update `Store.player` directly**. Its purpose is to alert the UI layer that something may have changed; the menu and screens respond by re-rendering, and the underlying player values come from the store populated by explicit HTTP calls such as `store.refresh()`, `store.fetchState(path)`, and POST actions.

Practical workflow:

| Step | Action | Location |
|---|---|---|
| Bootstrap | Call `connectLive(refreshSeason)` after mounting screens | [main.ts:95-106](../../../apps/client/src/main.ts#L95-L106) |
| Listen | Attach a listener to `LIVE_EVENT` (`novus:live`) for routing to the correct panel | [nav.ts:47-53](../../../apps/client/src/ui/nav.ts#L47-L53) |
| Chip-war visual | Invoke the passed `onChipWar`, which calls `refreshSeason()` | [main.ts:99-105](../../../apps/client/src/main.ts#L99-L105) |
| Authoritative refresh | Use `store.refresh()` or `store.fetchState('/api/state')` | [store.ts:85-92](../../../apps/client/src/store.ts#L85-L92) |
| Optimistic overlay | Keep local pending tap results and merge with server replies through `withPending` | [store.ts:94-186](../../../apps/client/src/store.ts#L94-L186) |

**Section sources**
- [main.ts:78-106](../../../apps/client/src/main.ts#L78-L106)
- [nav.ts:47-62](../../../apps/client/src/ui/nav.ts#L47-L62)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [store.ts:85-186](../../../apps/client/src/store.ts#L85-L186)

### Practical Examples

#### Connecting to the live feed
Begin the connection during game boot and keep the teardown function for cleanup:

- Startup: `connectLive(refreshSeason)` starts one persistent `/ws` connection for the tab.
- Subscription: add a `novus:live` document listener wherever a specific panel needs richer detail.
- Lifecycle: capture the returned teardown in component state or a cleanup callback so SPA navigation and hard reloads stop retries.
- Error handling: malformed frames drop silently; visible failures should be surfaced by the receiving UI or by periodic `store.refresh()` polling.

**Section sources**
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)
- [main.ts:95-106](../../../apps/client/src/main.ts#L95-L106)
- [nav.ts:47-53](../../../apps/client/src/ui/nav.ts#L47-L53)

#### Reacting to season transitions
Season progression travels differently from instantaneous gameplay messages:

- `runSeasonTick` emits a chip-war snapshot whenever the chip-war period advanced or the season completed.
- `connectLive`'s `onChipWar` callback calls `refreshSeason()`, which fetches `GET /api/season` and writes `nextChipWarAt` to the HUD countdown and `setNextChipWar`.
- `main.ts` maintains a window-scoped `chipWarAt` value refreshed by both that endpoint and the regular three-second `store.refresh()` poll when the page is visible.
- Navigation panels re-render on `novus:live`, so rankings and season banners reach users even when only passive tabs were open.

Defensive practice: compare new `nextChipWarAt` with the cached value and only advance banners when the timestamp strictly changes, and always prefer server time returned by `/api/season` for display boundaries.

**Section sources**
- [main.ts:78-106](../../../apps/client/src/main.ts#L78-L106)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)

#### Rebroadcasting safely
The hub serializes each message once and walks a plain set, so callers should:

- Avoid wrapping `hub.broadcast` in unnecessary batches for the current small channel.
- Compare previous snapshot references before re-displaying leaderboards or tables.
- Never hold large objects in the hub state.
- Prefer debouncing heavy dashboards themselves rather than buffering server emissions.

Because the season ticker sends a snapshot whenever `ran` or `ended` is true, clients should de-duplicate consecutive arrays before diffing DOM content.

**Section sources**
- [ws.ts:11-18](../../../apps/server/src/ws.ts#L11-L18)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)

## Dependency Analysis
The two mechanisms share environment configuration but communicate over entirely different transports.

```mermaid
graph TB
  Config["ServerConfig<br/>config.ts"]
  Desant["makeDesantToken / verifyDesantToken<br/>desant.ts"]
  Route["GET /api/desant<br/>app.ts"]
  Index["Process setup + 30 s interval<br/>index.ts"]
  Tick["runSeasonTick<br/>seasonTick.ts"]
  Season["runChipWar / season<br/>season.ts"]
  Hub["createHub<br/>ws.ts"]
  Live["connectLive<br/>live.ts"]
  Store["Store<br/>store.ts"]
  Main["startGame + connectLive<br/>main.ts"]
  Nav["mountScreens<br/>ui/nav.ts"]

  Config --> Route
  Config --> Desant
  Route --> Desant
  Index --> Tick
  Index --> Hub
  Tick --> Season
  Tick --> Hub
  Main --> Live
  Nav --> Live
  Live --> Store
  Store -.authoritative refetch.-> Store
```

**Section sources**
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [desant.ts:1-76](../../../apps/server/src/desant.ts#L1-L76)
- [app.ts:435-461](../../../apps/server/src/app.ts#L435-L461)
- [index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [main.ts:78-106](../../../apps/client/src/main.ts#L78-L106)
- [nav.ts:47-62](../../../apps/client/src/ui/nav.ts#L47-L62)

### Critical coupling notes
- `DESANT_SECRET` is the sole security boundary for the desant bridge. Different secrets across deployments cause silent signature mismatches rather than descriptive HTTP errors.
- `SECOND_GAME_URL` is included verbatim in the `/api/desant` response. A mismatched value signals broader configuration drift alongside potential secret drift, but it does not affect the cryptographic verification itself.
- The hub stores raw `ws` sockets and has no per-client identity map; `add()` is intentionally a no-op placeholder. Per-token routing would require attaching metadata to each socket.
- The season ticker owns emission gating; routes need not repeat ranking comparisons. Consumers must nonetheless compare snapshots before mutating expensive UI.
- The client wrapper is scoped per tab and has no automatic cleanup tied to `document.visibilitychange`; leaving the teardown uninvoked leaks background reconnect timers.

**Section sources**
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)
- [app.ts:445-461](../../../apps/server/src/app.ts#L445-L461)
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)
- [live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)

## Performance Considerations
Connection churn:
- `connectLive` retries after every soft close with a fixed five-second delay. Long-lived SPAs must call the teardown function when a component unmounts or the user navigates away. Reconnecting on `document.hidden`/`visible` is useful for visibility awareness but should not create a new socket per event.
- The server iterates its entire `Set` on every broadcast. At very high concurrency, consider worker-local hubs, an outbox queue, or coarse debouncing for frequent messages.

Redundant broadcasts:
- `runSeasonTick` emits `{ type: 'chipwar', ranking }` whenever `result.ran` or `result.ended` is truthy. Identical ranking sets may still be transmitted.
- Compare `ranking.length` and stable element references before re-rendering leaderboard rows. A deep equality check prevents painting thousands of list items when nothing changed.

Memory cost:
- Every open `ws` reference remains in memory until its `close` event fires. Ensure teardown is always reached so detached SPA components do not accumulate socket handles.
- `Store` grows a listener set, a pending-tap queue, and recent drops. Limit queued offline taps and unsubscribe stale listeners on component unmount to prevent retained closures over rendered state.

Throughput guidance:
- Avoid batching `hub.broadcast` for simple fan-out unless downstream consumers coalesce. One `JSON.stringify` plus a set loop is inexpensive for small channel sizes.
- Use the live feed for lightweight notifications and refresh screens. Pull heavyweight authoritative state through `store.refresh()` and `store.fetchState(path)`.

## Troubleshooting Guide

### Dead connections lingering in the hub
Symptoms:
- Broadcast CPU grows without additional visible clients.
- Some connections survive tab closure in debugging tools.

Checks:
- Verify the socket passed to `close` is the exact instance added during `connection`; a replaced socket variable will leave the original behind.
- Confirm teardown clears the retry timer and closes the socket so pages do not reopen silently.
- Remember that the set loop guards against dead sockets through `readyState === 1`; removing elements during iteration is currently avoided, so a future rewrite collecting candidates before deletion is safer.

**Section sources**
- [ws.ts:6-18](../../../apps/server/src/ws.ts#L6-L18)
- [live.ts:33-42](../../../apps/client/src/live.ts#L33-L42)

### Stale broadcasts after reconnect
Symptoms:
- Client shows old rankings after reconnecting.
- Faction pot temporarily disagrees with displayed values.

Resolutions:
- Treat incoming envelopes as best-effort hints.
- After reconnect or meaningful inactivity, call `store.refresh()` or `store.fetchState('/api/state')` to obtain authoritative state.
- Compare ranking lengths and element identities before mutating table entries.
- De-duplicate consecutive chip-war snapshots before expensive re-rendering.

**Section sources**
- [live.ts:24-38](../../../apps/client/src/live.ts#L24-L38)
- [store.ts:85-92](../../../apps/client/src/store.ts#L85-L92)
- [seasonTick.ts:11-22](../../../apps/server/src/seasonTick.ts#L11-L22)

### Desant tokens fail signature verification when secrets differ
Symptoms:
- The second service receives a valid `token` field, but `verifyDesantToken` returns `null`.
- Inspection appears to show equal body and expected signature only when comparing decoded outputs rather than raw bytes.

Diagnosis checklist:
1. Confirm the second service reads `DESANT_SECRET` through the same environment strategy as the server.
2. Confirm the deployment did not rotate `DESANT_SECRET` without issuing fresh tokens.
3. Confirm `/api/desant` responds `200`. A `503` means `desantSecret` was empty; a `409` means the season has not started yet.
4. Inspect `secondGameUrl` for consistency with the deployment domain — a wrong value usually indicates broader configuration drift that commonly accompanies secret drift.
5. Remember that the signature covers `base64url(JSON.stringify(payload))`, not the original JavaScript object or pretty-printed JSON.
6. Confirm length comparison happens before `timingSafeEqual`; unequal buffer lengths will reject the token even when the overlapping segment matches.
7. Inspect the actual response object shape: successful responses carry `token`, `place`, `multiplier`, `final`, and `secondGameUrl`; the 409 branch carries `error` and `nextChipWarAt`.

**Section sources**
- [app.ts:445-461](../../../apps/server/src/app.ts#L445-L461)
- [desant.ts:30-76](../../../apps/server/src/desant.ts#L30-L76)
- [config.ts:1-24](../../../apps/server/src/config.ts#L1-L24)

### Debugging season transitions and announcements
Clients react to season transitions through separate paths rather than through the raw live envelope:

- The chip-war callback drives countdown and leaderboard refresh via `refreshSeason()`, which reads `nextChipWarAt` from `/api/season`.
- Navigation panels re-render on `novus:live`, allowing faction or ranking details to reach opened screens.
- Local store logic applies optimistic tap outcomes and overlays them on top of authoritative server state; it stays disconnected from the WebSocket message format.

Recommended defensive practices:
- Guard against unexpected `null`, `undefined`, or empty `ranking` arrays.
- Refetch season data when a transition banner appears or when `nextChipWarAt` regresses.
- Respect server time for chip-war boundaries; the client's cached `chipWarAt` is updated from the server response, not assumed from the message.
- Use `store.idle` to avoid refreshing unnecessarily while the user is actively performing tap bursts, and rely on the three-second background poll only when idle.

**Section sources**
- [main.ts:78-106](../../../apps/client/src/main.ts#L78-L106)
- [nav.ts:47-62](../../../apps/client/src/ui/nav.ts#L47-L62)
- [store.ts:85-92](../../../apps/client/src/store.ts#L85-L92)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Conclusion
The desant bridge and WebSocket live feed provide complementary, non-authoritative delivery paths. The token bridge supplies a compact, HMAC-SHA256–signed summary for backend-to-backend exchange, guarded solely by `DESANT_SECRET`. The live feed publishes lightweight fire-and-forget notifications over a single in-memory broadcast hub, while authoritative player state continues to be refreshed through `Store` methods backed by REST endpoints. Reliable operation requires matching deployment configuration across both services, tearing down the connection explicitly, guarding against silent 503/409 responses, comparing snapshots before re-rendering, and refetching authoritative state after reconnection or season transitions.