---
title: "WebSocket Live Feed & Hub"
source: qoder-repowiki
slug: "websocket-live-feed"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# WebSocket Live Feed & Hub

<cite>
**Referenced Files in This Document**
- [apps/server/src/ws.ts](../../../apps/server/src/ws.ts)
- [apps/server/src/index.ts](../../../apps/server/src/index.ts)
- [apps/server/src/seasonTick.ts](../../../apps/server/src/seasonTick.ts)
- [apps/server/src/app.ts](../../../apps/server/src/app.ts)
- [apps/client/src/live.ts](../../../apps/client/src/live.ts)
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
This document focuses on the live broadcast channel used to publish non-authoritative game updates from the Node server to browser clients. The channel is a plain WebSocket endpoint mounted at `/ws` that broadcasts JSON frames without acknowledgements or request binding. Its primary current role is to publish chip-war ranking snapshots through the 30-second seasonal ticker, while an `add(token, socket)` placeholder exists for future per-client routing.

The design treats this feed as supplementary: durable game state continues to come from HTTP endpoints, and clients should not assume reliable delivery of WebSocket messages. Large payloads are currently discouraged because `broadcast()` serializes once but then fans out the same string to every connected socket without throttling or flow control.

## Project Structure
The feature spans small server files plus one client consumer:

| File | Responsibility |
|---|---|
| `apps/server/src/ws.ts` | Creates the `WebSocketServer`, tracks active sockets, exposes `broadcast(message)` and no-op `add(token, socket)` |
| `apps/server/src/index.ts` | Wires the hub onto `ctx.hub` after Express is created, starts season logic, and schedules the 30-second tick |
| `apps/server/src/seasonTick.ts` | Defines `ChipWarMessage`, calls the chip-war processor, and bridges its result into `broadcast` |
| `apps/server/src/app.ts` | Declares the `Hub` interface and shared `AppContext` |
| `apps/client/src/live.ts` | Connects on mount, parses messages, ignores unknown types, dispatches events, and reconnects on disconnect |

```mermaid
graph TB
    Client["Browser"]
    LiveClient["apps/client/src/live.ts"]
    ServerNode["Node HTTP Server"]
    Hub["apps/server/src/ws.ts createHub()"]
    AppContext["apps/server/src/app.ts Hub interface"]
    Index["apps/server/src/index.ts startup"]
    SeasonTicker["apps/server/src/seasonTick.ts runSeasonTick()"]

    Client --> LiveClient
    LiveClient --> Hub
    ServerNode --> Hub
    Index --> AppContext
    Index --> Hub
    Index --> SeasonTicker
    SeasonTicker --> Hub
```

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/app.ts:84-99](../../../apps/server/src/app.ts#L84-L99)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Core Components

### Server Hub Factory
`createHub(server)` builds a `WebSocketServer` bound to the provided Node `http.Server` with path `/ws`. It keeps an internal `Set<WebSocket>` containing active sockets. When a connection opens, the socket is added; when it closes, its close handler removes itself from the set.

`broadcast(message)`:
- Serializes `message` exactly once using `JSON.stringify`.
- Iterates over all tracked sockets.
- Sends the prebuilt string only when `socket.readyState === 1`.
- Skips closed or closing connections without throwing.

`add(token, socket)` is present to match the public interface but does nothing today. Future features can use this method to associate tokens with individual sockets before broadcasting targeted messages.

The returned object implements the `Hub` interface declared in `app.ts`, which declares `broadcast(message: object): void` and `add(token: string, socket: unknown): void`.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/app.ts:84-99](../../../apps/server/src/app.ts#L84-L99)

### Startup Wiring
`index.ts` initializes an `AppContext` with a temporary no-op `hub`, creates the Express app, constructs the Node HTTP server, and then calls `createHub(server)`. The resulting `hub` is assigned back to `ctx.hub`. After that, seasonal logic is started and the periodic interval is registered.

The 30-second timer calls `runSeasonTick(ctx.db, Date.now(), (message) => hub.broadcast(message))`. That callback receives any `ChipWarMessage` published by the chip-war processor and forwards it to every still-connected socket. No error rejection propagates out of `hub.broadcast`; a failure during serialization or sending would escape the callback and trigger the fallback error logging inside `runSeasonTick`.

Because the broadcast callback holds the final `Hub` value, later route handlers can also call `ctx.hub.broadcast(...)` once authenticated context is available.

**Section sources**
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)

### Chip-War Message Shape
`seasonTick.ts` defines the single message type actively produced by the timer:

| Field | Type | Description |
|---|---|---|
| `type` | `'chipwar'` | Discriminator identifying a chip-war ranking payload |
| `ranking` | `RankRow[]` | Ordered snapshot of faction standings for the latest completed or pending cycle |

`runSeasonTick` wraps the chip-war processor in `try`/`catch`. If `result.ran || result.ended`, it broadcasts `{ type: 'chipwar', ranking: result.ranking }`. Otherwise it simply waits for the next 30-second interval. This is a server-push event tied to the global season lifecycle, not to a specific client request.

**Section sources**
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

### Client Consumer
`connectLive(onChipWar)` returns a cleanup function. Its responsibilities are:

1. Build the correct `ws` or `wss` URL from `location.protocol`.
2. Connect to `${host}/ws`.
3. Parse each incoming message with `JSON.parse`.
4. Ignore malformed JSON rather than crashing.
5. Dispatch a custom `novus:live` event whose `detail` is the parsed message.
6. Call `onChipWar()` when `message.type === 'chipwar'`.
7. Reconnect after five seconds unless the `closed` flag has been set.
8. Clear the reconnection timeout and close the underlying socket when the cleanup function runs.

The consumer deliberately ignores unknown `message.type` values. Only the explicit `chipwar` branch invokes `onChipWar`. Consumers listening to `novus:live` may additionally inspect optional `faction`, `pot`, or `ranking` fields if they appear, though the current timer-only behavior sends `type: 'chipwar'`.

The client model is intentionally defensive: a broken JSON frame becomes an empty pass-through, unknown message types become no-ops, and a dropped connection becomes another `open()` attempt until cleanup is invoked.

**Section sources**
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Architecture Overview
The live feed has two important characteristics:

- **Broadcast direction:** server to all connected clients.
- **Not request-specific:** the message is produced by the seasonal ticker, not by a client call.

```mermaid
sequenceDiagram
    participant Browser as "Browser"
    participant Live as "live.connectLive()"
    participant Hub as "Server Hub"
    participant Timer as "30-Second Interval"
    participant Ticker as "runSeasonTick()"

    Browser->>Live: "Mount component"
    Live->>Hub: "Connect WS /ws"
    Hub-->>Live: "readyState open"

    Timer->>Ticker: "Every 30,000 ms"
    Ticker->>Hub: "broadcast { type: 'chipwar', ranking }"
    Hub-->>Live: "JSON frame"
    Live-->>Browser: "Dispatch novus:live + onChipWar()"

    Note over Live: "On close, schedule reopen after 5 seconds unless explicitly closed"
```

## Detailed Component Analysis

### Hub Lifecycle
The socket lifecycle is intentionally small:

1. **Create:** Express → Node HTTP server → `createHub(server)`.
2. **Add:** Connection handler inserts the socket into the internal `Set`.
3. **Broadcast:** Iterates only over `readyState === 1`.
4. **Close:** Socket removes itself from the set.
5. **Dispose:** The same reference removal prevents the disconnected socket from being retained.

Because the `close` listener deletes the same object pushed by `connection`, there is no dedicated manual cleanup list. The JavaScript garbage collector can drop the disconnected socket once no other strong references exist elsewhere in the application. This automatic Set deletion is the memory-leak prevention mechanism — there is no separate registry to maintain.

```mermaid
flowchart TD
    Start["Server startup"] --> CreateWS["Create WebSocketServer on /ws"]
    CreateWS --> TrackClients["Track sockets in Set"]
    TrackClients --> OpenListener["Register connection listener"]
    OpenListener --> AddSocket["Add socket to Set"]
    AddSocket --> SendLoop{"broadcast() called?"}
    SendLoop -->|Yes| CheckReady{"readyState === 1?"}
    CheckReady -->|Yes| Send["Send serialized JSON"]
    CheckReady -->|No| Skip["Skip closed socket"]
    Send --> NextSocket["Next tracked socket"]
    Skip --> NextSocket
    NextSocket --> SendLoop
    SendLoop -->|No| CloseListener["Register close listener"]
    CloseListener --> RemoveSocket["Delete socket from Set"]
    RemoveSocket --> End["Connection removed from memory graph"]
```

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/app.ts:84-99](../../../apps/server/src/app.ts#L84-L99)

### Season Tick Flow
The tick combines database work with network fan-out:

```mermaid
flowchart TD
    TickStart["setInterval 30,000 ms"] --> RunProcessor["runSeasonTick(db, now, broadcast)"]
    RunProcessor --> TryProcessor["try runChipWar(db, now)"]
    TryProcessor --> Result{"ran or ended?"}
    Result -->|No| ScheduleNext["Wait next 30-second interval"]
    Result -->|Yes| BuildMessage["Build { type: 'chipwar', ranking }"]
    BuildMessage --> Broadcast["hub.broadcast(message)"]
    Broadcast --> FanOut["Send to all ready sockets"]
    TryProcessor --> ErrorPath["catch -> onError"]
    ErrorPath --> Log["Default console.error"]
```

**Section sources**
- [apps/server/src/index.ts:35-45](../../../apps/server/src/index.ts#L35-L45)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)

### Message Shape and Data Model
The active broadcast message uses the `ChipWarMessage` interface:

| Field | Required | Type | Notes |
|---|---|---|---|
| `type` | Yes | `'chipwar'` | Literal discriminator |
| `ranking` | Yes | `RankRow[]` | Per-faction standing snapshot |

Each row produced by the chip-war processor includes `faction`, `place`, `score`, and `multiplier`. Clients must treat the array contents as read-only presentation data and fall back to `/api/state` when authoritative detail is needed.

Note that the client-side model in `live.ts` (`LiveMessage`) is broader than the currently emitted payload. It declares `type: 'faction' \| 'chipwar'` along with optional `faction`, `pot`, and `ranking` fields so consumers can parse messages without failing if the protocol grows. The server does not yet emit `faction` or `pot` messages.

A past documentation objective suggested compensating client clock drift with a `serverTime` field inside the live feed. That field does **not** exist on `ChipWarMessage`. Server time arrives as `serverTime` in HTTP responses from `/api/auth` and `/api/state`. Clients that need an authoritative timestamp should read that value from those endpoints, not from the WebSocket body. A future protocol extension could add a timestamp field to `ChipWarMessage` at that point.

```mermaid
erDiagram
    CHIPWAR_MESSAGE {
        string type
        array ranking
    }
    RANK_ROW {
        string faction
        int place
        number score
        number multiplier
    }
    RANK_ROW ||..o{ CHIPWAR_MESSAGE : "contains"
```

**Section sources**
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/client/src/live.ts:1-11](../../../apps/client/src/live.ts#L1-L11)
- [apps/server/src/app.ts:84-106](../../../apps/server/src/app.ts#L84-L106)

### Client Consumption Rules
Recommended consumption patterns:

| Pattern | Rule |
|---|---|
| Connect on mount | Call `connectLive(onChipWar)` during component initialization |
| Handle messages | Subscribe to `novus:live` and inspect `message.type` |
| Ignore unknown types | Do not assume every message is `chipwar` |
| Handle chip-war events | Refresh ranking UI when `message.type === 'chipwar'` |
| Prevent duplicate listeners | Unsubscribe on unmount and keep the cleanup reference |
| Close gracefully | Return and invoke the cleanup function from `connectLive` |
| Handle reconnection | Treat reconnect as transparent; do not treat it as a user action |
| Compensate for clock drift | Use `serverTime` from the HTTP auth or state response rather than relying on local time |

For clock drift, authenticate through `/api/auth` or query `/api/state` and read `serverTime` from the response. Use that value as the authoritative moment when comparing season timers or calculating age. The live message body currently does not include a timestamp.

**Section sources**
- [apps/client/src/live.ts:14-43](../../../apps/client/src/live.ts#L14-L43)
- [apps/server/src/app.ts:95-106](../../../apps/server/src/app.ts#L95-L106)

## Dependency Analysis
The channel depends on stable references from three server modules and one client module.

```mermaid
graph LR
    Index["index.ts"] --> Ws["ws.ts createHub()"]
    Index --> Tick["seasonTick.ts runSeasonTick()"]
    Index --> AppCtx["app.ts Hub + AppContext"]
    Ws --> AppCtx
    Live["client live.ts"] --> Ws
```

Coupling notes:

- `ws.ts` imports only the Node `Server` type, the `ws` library types, and the `Hub` interface from `app.ts`. This keeps the broadcast transport decoupled from routes and business logic.
- `index.ts` holds the only dependency between HTTP server creation, Express app creation, hub construction, season startup, and the timer.
- `seasonTick.ts` knows about both `Db` and `ChipWarMessage`, but remains generic enough to accept any `broadcast` function.
- `live.ts` has zero runtime dependency on server internals beyond the fixed `/ws` URL.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/app.ts:84-99](../../../apps/server/src/app.ts#L84-L99)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Performance Considerations
- **Serialization cost:** `broadcast(message)` performs exactly one `JSON.stringify(message)` per broadcast call, then fans out the resulting string. This avoids repeated serialization across clients.
- **Fan-out complexity:** The broadcast loop visits every tracked socket, giving O(n) cost per broadcast.
- **Closed-socket safety:** Sockets with `readyState !== 1` are skipped. The set is mutated only inside connection and close handlers, never during iteration, so the current implementation is safe for the present size. Production traffic that changes N mid-broadcast should copy the set before iterating.
- **No throttling:** Frames are sent immediately whenever `broadcast` is called. High-frequency producer paths must avoid calling `broadcast` per mutation without batching or debouncing.
- **No acknowledgements:** There is no per-message receipt confirmation. Missing frames are invisible to the sender.
- **Payload warning:** Large ranking arrays increase bandwidth, JSON serialization work, and browser parsing costs. Keep `ranking` small and remove unnecessary fields if future versions add them.
- **Reconnect rate:** The client reconnects on a fixed five-second delay. This avoids tight loops on rapid failures, but it does not implement exponential backoff or jitter.

## Troubleshooting Guide

| Symptom | Likely Cause | Diagnostic Step | Resolution |
|---|---|---|---|
| No ranking appears | First chip war has not advanced | Check season start conditions and whether the 30-second tick reaches `runChipWar` | Wait for the first eligible period or verify season anchor logic |
| Connection established but no messages | Unknown message type or early disconnect | Inspect Network tab WebSocket frames | Accept only recognized `type` values and handle empty frames safely |
| Messages arrive briefly then stop | Socket closed and client did not reconnect | Verify `closed` flag and presence of cleanup function | Ensure unmount calls the return function from `connectLive` |
| Duplicate ranking refresh | Server broadcasts even when ranking unchanged | Compare previous ranking identity before updating UI | De-duplicate messages on the client before rendering |
| Browser fails upgrade | Wrong protocol or path | Use browser DevTools Network tab WebSocket inspector | Confirm URL begins with `ws://` or `wss://` depending on page protocol and uses `/ws` |
| Broadcasting throws in development | Serialized payload contains non-serializable objects or a socket write fails | Wrap broadcast usage in `try`/`catch` where appropriate | Serialize only plain JSON-safe objects and log the failing payload |

Useful debugging techniques:

- **Browser Network tab WebSocket inspector:** Filter the Network panel by `ws`, watch handshake frames, and inspect each outbound/inbound text frame. Confirm that outgoing frames match `{"type":"chipwar","ranking":[...]}`.
- **Console diagnostics:** Add temporary logging around `runSeasonTick`, `runChipWar`, and `broadcast`. Record how many sockets were seen at broadcast time and whether the message was constructed.
- **Client-side event tracing:** Log when `novus:live` fires, when `onChipWar` runs, and when reconnection occurs.
- **Server-side client count logging:** Log the length of the internal socket set after connection and close. This helps detect unexpected leaks during stress tests.
- **Rate observation:** Count incoming messages over a window. A constant stream implies no throttling, while sudden spikes suggest high-frequency producers.

Graceful shutdown recommendation: store the cleanup function returned by `connectLive`, invoke it on navigation or component unmount, and optionally deregister the interval during graceful shutdown so new connections stop arriving while existing ones complete their send buffers.

**Section sources**
- [apps/server/src/ws.ts:1-19](../../../apps/server/src/ws.ts#L1-L19)
- [apps/server/src/seasonTick.ts:1-22](../../../apps/server/src/seasonTick.ts#L1-L22)
- [apps/server/src/index.ts:1-47](../../../apps/server/src/index.ts#L1-L47)
- [apps/client/src/live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Conclusion
The real-time broadcast channel is a minimal, fire-and-forget push surface centered on `createHub` in `apps/server/src/ws.ts`. It attaches to the existing HTTP server under `/ws`, maintains sockets in a `Set`, skips closed sockets during fan-out, and exposes `broadcast(message)` plus the current no-op `add(token, socket)`. The seasonal ticker in `seasonTick.ts` packages chip-war rankings as `ChipWarMessage`, and `index.ts` wires the hub into `AppContext` while scheduling the 30-second publisher. Clients consume the feed through `connectLive`, ignore unknown message types, dispatch `novus:live`, and reconnect after five seconds. Because the channel has no delivery guarantees or acknowledgement mechanism, clients should keep it strictly for lightweight presentation updates and fall back to authoritative HTTP endpoints for correctness. For durability, reliability, or large-scale throughput, introduce batching, acknowledgment semantics, heartbeat detection, and payload limits.