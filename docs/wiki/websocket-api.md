---
title: "WebSocket Live Feed"
source: qoder-repowiki
slug: "websocket-api"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# WebSocket Live Feed

<cite>
**Referenced Files in This Document**
- [apps/server/src/ws.ts](../../apps/server/src/ws.ts)
- [apps/server/src/app.ts](../../apps/server/src/app.ts)
- [apps/server/src/index.ts](../../apps/server/src/index.ts)
- [apps/server/src/seasonTick.ts](../../apps/server/src/seasonTick.ts)
- [apps/server/src/season.ts](../../apps/server/src/season.ts)
- [apps/server/test/seasonTick.test.ts](../../apps/server/test/seasonTick.test.ts)
- [shared/src/config.ts](../../shared/src/config.ts)
- [apps/client/src/live.ts](../../apps/client/src/live.ts)
- [apps/client/src/store.ts](../../apps/client/src/store.ts)
- [apps/client/src/main.ts](../../apps/client/src/main.ts)
- [apps/client/src/ui/nav.ts](../../apps/client/src/ui/nav.ts)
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
The live feed is a real-time WebSocket channel that keeps compatible browsers synchronized with server-side season and chip-war events. The server listens at `/ws` under the same process as the HTTP API. A client opens one connection per application instance, receives JSON messages, dispatches a small DOM event, and uses the existing store-and-redraw machinery to refresh reactive UI elements. Season progression and chip-war transitions are the primary producers of events; ordinary gameplay changes (taps, commands, resource growth) remain pull-based over the authenticated REST endpoints.

## Project Structure
The real-time feature spans four primary files:

| Role | File | Responsibility |
|---|---|---|
| Server WebSocket hub | `apps/server/src/ws.ts` | Creates the `/ws` endpoint, tracks connected sockets, and broadcasts serialized messages to active clients. |
| Server scheduler | `apps/server/src/index.ts` | Starts Express, creates the shared hub, starts the seasonal lifecycle, and schedules periodic tick calls. |
| Season tick publisher | `apps/server/src/seasonTick.ts` | Runs one seasonal step and emits a message only when a chip-war or season closure event occurs. |
| Client socket wrapper | `apps/client/src/live.ts` | Connects to the relative `/ws`, re-establishes after disconnect, parses messages, and emits a documented custom DOM event. |
| Client state layer | `apps/client/src/store.ts` | Owns player state and subscription listeners; live events trigger screen refetch so displayed numbers match the server. |
| Client entry and integration | `apps/client/src/main.ts` | Boots auth, initializes store, connects the live feed, and periodically refreshes state while idle. |

```mermaid
graph TB
  Browser["Browser client"]
  LiveWrapper["live.ts<br/>WebSocket wrapper"]
  StoreLayer["store.ts<br/>state + subscriptions"]
  NavLayer["ui/nav.ts<br/>screen renderer"]
  Hub["ws.ts / hub<br/>Set&lt;WebSocket&gt;"]
  Scheduler["index.ts<br/>setInterval(30s)"]
  Tick["seasonTick.ts<br/>runSeasonTick"]
  Season["season.ts<br/>chip-war logic"]
  HttpApi["Express API<br/>auth, state, season"]
  Database[("SQLite")]

  Browser -->|"Open wss://host/ws"| Hub
  LiveWrapper -->|"dispatchCustomEvent(novus:live)"| NavLayer
  NavLayer --> StoreLayer
  StoreLayer --> HttpApi
  Scheduler --> Tick
  Tick --> Hub
  Tick --> Season
  Hub --> Browser
  HttpApi --> Database
  Season --> Database
```

**Diagram sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:22-47](../../apps/server/src/index.ts#L22-L47)
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/season.ts:25-96](../../apps/server/src/season.ts#L25-L96)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)
- [apps/client/src/main.ts:102-170](../../apps/client/src/main.ts#L102-L170)

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:22-47](../../apps/server/src/index.ts#L22-L47)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)
- [apps/client/src/main.ts:102-170](../../apps/client/src/main.ts#L102-L170)

## Core Components
The runtime boundary between push and pull is deliberate:

- The WebSocket channel carries only lightweight notification messages.
- Clients always fetch authoritative state through authenticated HTTP requests.
- The hub holds only raw WebSocket objects; it has no authentication, user scoping, rate limiting, or payload validation beyond JSON serialization.
- Reconnection is automatic on the client, but the application still treats events as change indicators and re-reads state from the server.

Key behaviors:

| Layer | Contract |
|---|---|
| Server hub | Adds each new `WebSocket` to an in-process `Set`; deletes it on close; sends JSON-stringified messages to every socket whose ready state is open. |
| Season tick | Runs chip-war logic once per scheduled interval; broadcasts only when `result.ran || result.ended`. Errors are routed to an `onError` callback instead of crashing the scheduler. |
| Client wrapper | Opens `wss` under HTTPS or `ws` otherwise, retries after five seconds if the transport closes while not explicitly closed, ignores unparseable frames, and dispatches a single `novus:live` CustomEvent per message. |
| Reactive consumers | Subscribe to `novus:live`, then request refreshed screens so numbers come from the authenticated API rather than being reconstructed locally. |

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)

## Architecture Overview
Connections are gated before the WebSocket reaches the hub because the server serves both static assets and the Express API from the same origin. Existing HTTP authentication uses a `Bearer` token derived from an established session; there is no separate token exchange performed on the WebSocket frame itself.

```mermaid
sequenceDiagram
  participant Browser as "Browser"
  participant Live as "live.ts connectLive"
  participant Hub as "ws.ts hub"
  participant Index as "index.ts"
  participant Tick as "seasonTick.ts"
  participant Season as "season.ts"
  participant Store as "store.ts"
  participant Nav as "ui/nav.ts"

  Browser->>Live: Application mounts
  Live->>Hub: new WebSocket('/ws')
  Hub-->>Live: connection event registered
  Index->>Tick: setInterval(runSeasonTick, 30000)
  Tick->>Season: runChipWar(now)
  Season-->>Tick: ran / ended / ranking
  alt Chip-war or season closure occurred
    Tick->>Hub: broadcast({type:'chipwar', ranking})
    Hub->>Live: send(JSON.stringify(message))
    Live->>Live: parse message
    Live->>Nav: document.dispatchEvent('novus:live')
    Nav->>Store: render current screen again
    Store-->>Nav: server state via authenticated REST
  else No relevant transition
    Tick->>Tick: keep silence
  end
  Hub-->>Live: close event
  Live->>Live: retry after 5000ms unless explicitly closed
```

**Diagram sources**
- [apps/server/src/index.ts:22-47](../../apps/server/src/index.ts#L22-L47)
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/season.ts:25-96](../../apps/server/src/season.ts#L25-L96)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)

## Detailed Component Analysis

### Server WebSocket Hub
The hub is intentionally minimal. It takes the running Node `http.Server`, binds the `ws.WebSocketServer` to path `/ws`, and tracks connections using an in-memory `Set<WebSocket>`. Every outgoing message is passed through `JSON.stringify` before iteration. Only sockets in ready state `1` are sent; this avoids writing to closing or already-closed transports.

The returned `Hub` interface exposes `broadcast(message)` and a no-op `add()`. The actual `add` method currently stores nothing, which means all clients receive every broadcast. At present there is no per-user or per-faction routing, so consumers must treat messages as global notifications rather than scoped directives. Consumers should rely only on `broadcast`, not on the `clients` set inside the module.

```mermaid
classDiagram
  class Hub {
    +broadcast(message) void
    +add(token) void
  }
  class WebSocketServer {
    +on(event, handler) void
  }
  class WebSocket {
    +readyState number
    +send(text) void
    +close() void
  }
  Hub ..> WebSocket : serializes and sends to open sockets
  WebSocketServer --> WebSocket : connection tracking
```

**Diagram sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/app.ts:67-72](../../apps/server/src/app.ts#L67-L72)

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)

### Connection Lifecycle and Removal
Connection registration happens inside the `connection` listener; removal is wired to `close`. There is no explicit handling for error frames, abort signals, or protocol-level failure callbacks. This simplifies the code but leaves cleanup to transport-layer behavior; therefore, monitoring should distinguish normal disconnects from unexpected failures.

A consumer-facing implication is that the presence of a connection does not imply successful authorization at the transport layer. Authentication is enforced by HTTP middleware for REST calls, not by inspecting incoming frames.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/app.ts:92-104](../../apps/server/src/app.ts#L92-L104)

### Season Tick Publisher
`runSeasonTick` encapsulates one scheduled step. Its parameters are:

| Parameter | Type | Purpose |
|---|---|---|
| `db` | Database handle | Read and mutate season state. |
| `now` | Milliseconds since epoch | Time boundary used by chip-war scheduling. |
| `broadcast` | `(message: ChipWarMessage) => void` | Invoked with `{ type: 'chipwar', ranking }` only when meaningful state changed. |
| `onError` | `(error: unknown) => void`, defaults to console logging | Receives exceptions so the global `setInterval` continues operating. |

The broadcast contract requires exactly one known type today: `chipwar`. It contains:

| Field | Expected type | Semantics |
|---|---|---|
| `type` | `'chipwar'` | Discriminator identifying the event family. |
| `ranking` | Array of rank rows | Ranking produced by the most recent chip-war step. May be absent or empty until the first meaningful transition. |
| `timestamp` | Not included | Messages do not carry a server timestamp. Consumers that need timing should compare against their own wall clock or use the HTTP `/api/state` server time. |

The producer suppresses messages during ordinary in-season ticks. Tests assert silence before the first chip-war, silence between chip-wars, one message at the final season boundary, and delivery of an `onError` callback when database access fails.

```mermaid
flowchart TD
  Start["runSeasonTick(db, now, broadcast, onError)"] --> Try["Call runChipWar(db, now)"]
  Try --> Result{"result.ran or result.ended?"}
  Result -->|No| Exit["Return silently"]
  Result -->|Yes| Emit["broadcast({type:'chipwar', ranking})"]
  Try -->|Exception| Catch["onError(error)"]
  Emit --> Exit
  Catch --> Exit
```

**Diagram sources**
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/test/seasonTick.test.ts:9-52](../../apps/server/test/seasonTick.test.ts#L9-L52)

**Section sources**
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/test/seasonTick.test.ts:9-52](../../apps/server/test/seasonTick.test.ts#L9-L52)

### Broadcast Consumers
Only one direct publisher currently calls `hub.broadcast`: the scheduler in `index.ts`, invoked every 30 seconds. The scheduler passes `hub.broadcast` into `runSeasonTick`. Any future publisher should follow the same function-signature contract rather than holding direct references to sockets.

| Consumer location | Behavior |
|---|---|
| `apps/server/src/index.ts` | Schedules `runSeasonTick` and supplies `hub.broadcast` as the message receiver. |
| `apps/client/src/live.ts` | Parses every inbound frame, recognizes `chipwar`, invokes its callback, and dispatches the generic live event. |
| `apps/client/src/ui/nav.ts` | Subscribes to `novus:live` and re-renders the currently open screen unless it is the mine tab. |

Because broadcasting is currently fan-out to every connection, clients are expected to verify their own context after receiving an event. For example, navigation updates should confirm the season endpoint remains reachable before changing UI state.

**Section sources**
- [apps/server/src/index.ts:22-47](../../apps/server/src/index.ts#L22-L47)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)

### Client Socket Wrapper
`connectLive(onChipWar)` returns a cleanup function. Its responsibilities are:

1. Detect the correct scheme: `wss` under `https:` protocol, `ws` otherwise.
2. Create a single `WebSocket` to `${location.host}/ws`.
3. Attach a `message` listener that parses JSON.
4. Dispatch a `novus:live` CustomEvent using the exported `LIVE_EVENT` constant with the parsed payload as `detail`.
5. Invoke `onChipWar()` specifically when `message.type === 'chipwar'`.
6. Schedule reconnect five seconds after transport close unless the wrapper was explicitly closed.

It deliberately ignores malformed frames without crashing or triggering another reconnection. However, a repeated parsing failure will continue producing zero usable events for the application; recovery depends on the underlying WebSocket reconnecting normally.

| Property | Value | Notes |
|---|---|---|
| Reconnect delay | 5000 milliseconds | Constant; not exponential. |
| Duplicate handlers | One socket and one `message` listener at a time | `open()` replaces the socket variable and attaches listeners fresh per connection. |
| Explicit shutdown | Cleanup function sets `closed` to true, clears pending retry timer, and closes the socket | Use it when the component tree unmounts. |
| Payload shape | `{ type: 'faction' \| 'chipwar', faction?, pot?, ranking? }` | Current server emissions restrict `type` mainly to `chipwar`. |
| Event name | `novus:live` | Exported as `LIVE_EVENT` and consumed directly from `ui/nav.ts`. |

```mermaid
flowchart TD
  Init["connectLive(onChipWar)"] --> Open["open()"]
  Open --> CheckClosed{"closed?"}
  CheckClosed -->|Yes| Return
  CheckClosed -->|No| CreateSocket["new WebSocket(host + '/ws')"]
  CreateSocket --> BindMessage["Bind message listener"]
  CreateSocket --> BindClose["Bind close listener"]
  BindMessage --> Parse["Try JSON.parse(data)"]
  Parse --> Valid{"Valid LiveMessage?"}
  Valid -->|No| Drop["Ignore frame"]
  Valid -->|Yes| Dispatch["Dispatch novus:live(detail=message)"]
  Dispatch --> ChipWarCheck{"type == 'chipwar'?"}
  ChipWarCheck -->|Yes| Callback["Invoke onChipWar()"]
  ChipWarCheck -->|No| Done["Done"]
  BindClose --> CloseReason{"closed flag?"}
  CloseReason -->|Yes| Return
  CloseReason -->|No| Retry["setTimeout(open, 5000)"]
  Open --> Cleanup["return cleanup()"]
  Cleanup --> SetClosed["closed = true"]
  SetClosed --> ClearTimer["clearTimeout(retry)"]
  ClearTimer --> CloseSocket["socket.close()"]
```

**Diagram sources**
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)

**Section sources**
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)

### Store Integration and Reactive Updates
`store.ts` maintains an internal player state object, applies optimistic tap outcomes, batches pending operations, chains asynchronous HTTP requests, and notifies registered listeners. It does not subscribe directly to the live WebSocket; instead:

- `main.ts` subscribes to store changes and redraws HUD components.
- `nav.ts` subscribes to the `novus:live` DOM event. When a non-mine tab is open, it re-renders that screen, which subsequently issues authenticated requests such as `GET /api/season`.
- Because the store is the authoritative React-like source of truth, UI consumers can remain declarative even though the real-time layer is purely event-driven.

| Concern | Implementation approach |
|---|---|
| State ownership | Single local `player` instance updated through setter methods. |
| Update ordering | Sequential promise chain ensures later responses are not applied out of order. |
| Live-triggered refetch | DOM event triggers screen rendering, which obtains data through authenticated REST endpoints. |
| Source tagging | Listener callbacks receive a `source` string so consumers know whether updates came from boot, tap, flush, refresh, action, or screen interactions. |

This design avoids duplicating game rules on the client merely to reconstruct visuals from WebSocket payloads.

**Section sources**
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)
- [apps/client/src/main.ts:102-170](../../apps/client/src/main.ts#L102-L170)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)

### Event Ordering and Timestamp Semantics
There is no version field, sequence number, or server-provided timestamp in the broadcasted messages. Ordering implications include:

- Multiple socket messages arrive asynchronously, so downstream UI operations must tolerate out-of-order arrival and should prefer fetching complete state after any live event.
- The 30-second publish interval can overlap with slow network response times. A robust client should not assume a one-to-one correspondence between live events and HTTP state responses.
- For timestamps tied to chip-war scheduling, clients should rely on `nextChipWarAt` from the season endpoint and shared configuration rather than inferring timing solely from WebSocket frame arrival.

Best practices derived from this contract:

- Treat live events as invalidation markers, not incremental snapshots.
- Apply idempotent refreshes when the active tab does not require immediate visual detail.
- Compare local timestamps only for diagnostics; never for authoritative sequencing of game state.

**Section sources**
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [shared/src/config.ts:157-162](../../shared/src/config.ts#L157-L162)

### Security Model
The security contract rests on two assumptions implemented outside the WebSocket layer:

1. Connections originate from the same server origin as the loaded page. This avoids CORS configuration but does not independently validate session identity.
2. All authenticated operations flow through Express routes requiring a `Bearer` token obtained earlier.

Because the hub has no per-socket credentials, the following constraints apply:

| Aspect | Behavior |
|---|---|
| Session validation | Performed by HTTP middleware, not by WebSocket handlers. |
| Token exchange | None on the WebSocket channel. |
| Message origin trust | Assumed to come from the same application page. |
| Fan-out scope | Currently unrestricted within the process; add scoping only after explicit multi-user requirements exist. |
| Replay protection | Not provided; messages are not signed, nor do they contain monotonically increasing identifiers. |

Any extension that permits arbitrary clients should introduce an opening handshake, authorize through the existing token pipeline, maintain connection maps by authenticated identity, and enforce rate limits before reading shared state.

**Section sources**
- [apps/server/src/app.ts:92-104](../../apps/server/src/app.ts#L92-L104)
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)

## Dependency Analysis
The live system composes a small set of tightly related dependencies:

```mermaid
graph LR
  Config["shared/src/config.ts"]
  Ws["apps/server/src/ws.ts"]
  App["apps/server/src/app.ts"]
  Index["apps/server/src/index.ts"]
  SeasonTick["apps/server/src/seasonTick.ts"]
  ChipWar["apps/server/src/chipwar.ts"]
  Season["apps/server/src/season.ts"]
  LiveClient["apps/client/src/live.ts"]
  Store["apps/client/src/store.ts"]
  Main["apps/client/src/main.ts"]
  Nav["apps/client/src/ui/nav.ts"]

  Config --> ChipWar
  Config --> SeasonTick
  Ws --> App
  Index --> Ws
  Index --> SeasonTick
  SeasonTick --> ChipWar
  SeasonTick --> Season
  LiveClient --> Store
  LiveClient --> Main
  Store --> Main
  Nav --> Store
  Nav --> LiveClient
```

**Diagram sources**
- [shared/src/config.ts:157-162](../../shared/src/config.ts#L157-L162)
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:1-47](../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/chipwar.ts:1-14](../../apps/server/src/chipwar.ts#L1-L14)
- [apps/server/src/season.ts:25-96](../../apps/server/src/season.ts#L25-L96)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)
- [apps/client/src/main.ts:102-170](../../apps/client/src/main.ts#L102-L170)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)

**Section sources**
- [apps/server/src/index.ts:1-47](../../apps/server/src/index.ts#L1-L47)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/client/src/ui/nav.ts:48-63](../../apps/client/src/ui/nav.ts#L48-L63)

## Performance Considerations
The server broadcast loop visits every socket and serializes the entire message for each transmission. At small client counts this overhead is negligible. As the connection count grows, the following costs become relevant:

| Factor | Impact | Mitigation |
|---|---|---|
| Broadcasting to inactive sockets | Prevented by checking `readyState === 1` before sending. | Keep removing closed sockets promptly. |
| JSON duplication | Each recipient receives a fully serialized copy. | Defer heavy structure construction until necessary; avoid embedding large snapshots. |
| Subscriber work after event | One DOM event may trigger additional HTTP fetches. | Coalesce rapid events and reuse recent successful screens. |
| Reconnection storms | Fixed five-second retry can produce bursts. | Use randomized backoff and backpressure once many tabs reconnect simultaneously. |
| Polling overlap | Store refresh runs every few seconds while live events also trigger renders. | Guard background refresh behind `store.idle` and visibility checks. |

Client-side store operations already queue synchronous network calls in a promise chain, which prevents simultaneous responses from overwriting newer state. The live layer does not modify that chain; it simply causes screen re-render and subsequent fetches.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/client/src/store.ts:88-146](../../apps/client/src/store.ts#L88-L146)
- [apps/client/src/main.ts:102-170](../../apps/client/src/main.ts#L102-L170)

## Troubleshooting Guide

### Verify that events are emitted
1. Observe the browser developer tools network pane and select the WebSocket tab.
2. Confirm one active connection to `/ws`.
3. Wait approximately thirty seconds for the server scheduler to call `runSeasonTick`.
4. Look for a message with `type` equal to `chipwar` containing an array value named `ranking`.
5. If no message appears, the season may still be pending, the current tick may have encountered no meaningful transition, or the test/mock environment may not start the season.

### Validate event ordering
- Record the arrival time of each live message.
- After receiving any event, issue an authenticated GET to `/api/season` and compare the returned `nextChipWarAt` with the client's stored value.
- Do not order mutable game state strictly by message arrival without applying the latest confirmed server state.

### Measure publish intervals
- Note the last received `chipwar` event timestamp.
- The server schedules `runSeasonTick` at a fixed 30-second interval, so repeated occurrences should be spaced at least that far apart.
- Smaller observed gaps usually indicate multiple client instances or manual test calls; larger gaps can indicate scheduler suspension, long-running ticks, or network latency before the socket callback fires.

### Observe hub size
- The hub keeps an in-memory `Set` of WebSocket instances, so it has no built-in telemetry endpoint yet.
- During development, attach diagnostic logging to the hub's `connection` and `close` handlers to estimate how many sockets were added and removed during a test run.
- Monitor memory growth and message rates if production traffic scales; fan-out broadcasts scale linearly with alive sockets.

### Recover after network interruption
1. Allow the five-second client retry to reopen the connection.
2. Do not create additional connections while a wrapper instance is active.
3. Unmount the component tree when done; the returned cleanup function clears the retry timer and closes the socket.
4. After reconnection, let the existing `novus:live` listener trigger a fresh screen render.
5. Ignore malformed frames; the wrapper preserves the connection unless the transport itself reports close.

### Common problems and resolutions

| Symptom | Likely cause | Resolution |
|---|---|---|
| No events during play | Normal behavior; live feed is season-scoped, not tap-scoped. | Refresh the season endpoint, then wait for the next scheduled tick. |
| Frame rejected | Invalid JSON body or corrupted transport data. | Inspect server logs; the wrapper silently drops the frame. |
| Stale screen numbers | Live event arrived before the latest HTTP response. | Re-fetch `/api/season` or trigger store refresh once visible. |
| Repeated connect attempts | Page remained mounted with an orphaned wrapper. | Call the returned cleanup function. |
| Events reach unrelated tabs | Unrestricted fan-out broadcast. | Add origin or session gating before introducing per-client routing. |

**Section sources**
- [apps/server/src/ws.ts:1-19](../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/seasonTick.ts:1-22](../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/client/src/live.ts:1-43](../../apps/client/src/live.ts#L1-L43)
- [apps/server/test/seasonTick.test.ts:9-52](../../apps/server/test/seasonTick.test.ts#L9-L52)

## Conclusion
The WebSocket live feed is a lean, server-originated channel optimized for signaling season progress rather than streaming full game state. It exposes a simple broadcast contract that clients translate into a single DOM event. Because the hub is intentionally free of authentication and scoping, the recommended client pattern is to treat every incoming message as a reason to refetch authoritative data from the authenticated REST API and update the reactive store.

The safest operational model separates three concerns:

1. Transport reliability — handled by `connectLive`'s scheme detection, retry timeout, and cleanup contract.
2. Change discovery — handled by `runSeasonTick` emitting only meaningful chip-war or season-closure notifications.
3. Authoritative state — handled by store-driven HTTP fetches triggered from `novus:live`.

Future expansions should preserve this separation. Adding richer events, client targeting, replay guarantees, or timestamped sequences is warranted once usage patterns make it necessary, and any such change should first introduce durable versioning and clear backward compatibility boundaries for the existing `novus:live` consumer.