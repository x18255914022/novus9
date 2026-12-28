# Typical Player Session Walkthrough

<cite>
**Referenced Files in This Document**
- [main.ts](file://apps/client/src/main.ts)
- [platform.ts](file://apps/client/src/platform.ts)
- [api.ts](file://apps/client/src/api.ts)
- [store.ts](file://apps/client/src/store.ts)
- [live.ts](file://apps/client/src/live.ts)
- [MineScene.ts](file://apps/client/src/scenes/MineScene.ts)
- [hud.ts](file://apps/client/src/ui/hud.ts)
- [screens.ts](file://apps/client/src/ui/screens.ts)
- [week.ts](file://apps/client/src/ui/week.ts)
- [app.ts](file://apps/server/src/app.ts)
- [auth.ts](file://apps/server/src/auth.ts)
- [season.ts](file://apps/server/src/season.ts)
- [seasonTick.ts](file://apps/server/src/seasonTick.ts)
- [websocket-interface.md](file://docs/wiki/websocket-interface.md)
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

This document follows one complete player session from browser launch to desant token collection and shows how every macro-loop system connects: platform detection, authentication, HUD mounting, the Phaser scene, mining batch requests, store batching and background refresh, the Week Strip and Winner Banner, weekly ranking data, real-time season events, upgrades, radar veinstalking, enhancers, commands, and desant settlement. The walkthrough identifies which client module owns each responsibility, which server handler processes it, and when the WebSocket channel supplies display-only updates. It also provides a screen-to-event mapping table and notes on three common failure points.

## Project Structure

The runtime spans one client application, one server application, and shared simulation utilities:

| Area | Responsibility in this walkthrough | Key files |
|---|---|---|
| Client boot | Detect platform, authenticate, enter the game, start Phaser | `main.ts`, `platform.ts` |
| HTTP client | Bearer token injection, time sync, request envelope | `api.ts` |
| Game state | Local drops, pending taps, flush pipeline, action queue, store subscriptions | `store.ts` |
| Real-time stream | WebSocket connection, `chipwar` callback, `novus:live` custom event | `live.ts` |
| Visual layer | Mine field, veins, mega-vein visuals, layout-driven repaint trigger | `MineScene.ts` |
| HUD overlay | Quota, radar control, drill reception, chip-war countdown, Week Strip, Winner Banner | `hud.ts` |
| Profile and settings tabs | Full tab payloads including microseason summary | `screens.ts` |
| Week Strip helpers | Microseason day hint, Week Strip markup, winner banner, profile summary | `week.ts` |
| Server API | Auth, auth-guarded routes, mine batch, radar, processor, commands, desant | `app.ts` |
| Authentication | Telegram, VK, and development identity verification | `auth.ts` |
| Season microstate | Weekly index, faction gains, last winner, active bonus, next daily bonus | `season.ts` |
| Season broadcasts | Chip-war tick and closed-microseason broadcast helper | `seasonTick.ts`, `websocket-interface.md` |

```mermaid
graph TB
    Main["Client main<br/>apps/client/src/main.ts"] --> Platform["Platform detector<br/>apps/client/src/platform.ts"]
    Main --> Api["HTTP wrapper<br/>apps/client/src/api.ts"]
    Main --> Store["Store and batch pipeline<br/>apps/client/src/store.ts"]
    Main --> Live["WebSocket live feed<br/>apps/client/src/live.ts"]
    Store --> Hud["HUD renderer<br/>apps/client/src/ui/hud.ts"]
    Store --> Screens["Profile/supplemental panels<br/>apps/client/src/ui/screens.ts"]
    Hud --> Week["Week Strip and Winner Banner<br/>apps/client/src/ui/week.ts"]
    Screens --> Week
    Main --> Scene["Phaser MineScene<br/>apps/client/src/scenes/MineScene.ts"]
    Api --> Server["Express server<br/>apps/server/src/app.ts"]
    Main --> Server
    Scene --> Store
    Hud --> Store
    Live --> Main
```

**Diagram sources**
- [main.ts:1-170](file://apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](file://apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](file://apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](file://apps/client/src/store.ts#L1-L300)
- [live.ts:1-43](file://apps/client/src/live.ts#L1-L43)
- [MineScene.ts:1-200](file://apps/client/src/scenes/MineScene.ts#L1-L200)
- [hud.ts:1-120](file://apps/client/src/ui/hud.ts#L1-L120)
- [screens.ts:490-530](file://apps/client/src/ui/screens.ts#L490-L530)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [app.ts:1-492](file://apps/server/src/app.ts#L1-L492)

**Section sources**
- [main.ts:1-170](file://apps/client/src/main.ts#L1-L170)
- [platform.ts:1-63](file://apps/client/src/platform.ts#L1-L63)
- [api.ts:1-30](file://apps/client/src/api.ts#L1-L30)
- [store.ts:1-300](file://apps/client/src/store.ts#L1-L300)
- [live.ts:1-43](file://apps/client/src/live.ts#L1-L43)
- [MineScene.ts:1-200](file://apps/client/src/scenes/MineScene.ts#L1-L200)
- [hud.ts:1-120](file://apps/client/src/ui/hud.ts#L1-L120)
- [screens.ts:490-530](file://apps/client/src/ui/screens.ts#L490-L530)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [app.ts:1-492](file://apps/server/src/app.ts#L1-L492)

## Core Components

### Authentication entry point

`main.ts` calls `detect()` and `platform.ready()`, then calls `POST /api/auth` with platform kind, initialization data, optional VK query parameters, and development UID. For a fresh account whose platform signature is valid but faction is missing, `/api/auth` returns an HTTP 400 body rather than throwing immediately; the `faction required` message selects the faction chooser. On success, `setToken()` persists the bearer token before any subsequent request, `store.setPlayer()` replaces local state, and `store.refresh()` performs a full authoritative read through `GET /api/state`. Finally, `startGame()` mounts the HUD, subscribes to store changes, initializes Phaser, and starts background maintenance.

**Section sources**
- [main.ts:12-169](file://apps/client/src/main.ts#L12-L169)
- [platform.ts:38-63](file://apps/client/src/platform.ts#L38-L63)
- [auth.ts:58-104](file://apps/server/src/auth.ts#L58-L104)
- [app.ts:52-80](file://apps/server/src/app.ts#L52-L80)

### State synchronization model

`store.ts` is the hub behind both the mine loop and the action buttons. Its responsibilities are:

- Keep the current `PlayerState` and recent `TapDrop[]` values for floating feedback.
- Apply new state received from any path through `setPlayer()`.
- Batch unconfirmed taps up to `TAP_RATE_LIMIT`, count megavein hits per tap, split vein taps by spot index, and post them as one `/api/mine` request.
- Run all network actions through a promise chain so responses arrive in posting order.
- Overlay already-confirmed pending taps onto newer state using `withPending()` while skipping responses that arrived earlier.
- Keep mutation actions serialized through `flushPending()` so storage-sensitive endpoints like teleport, process, smelt, equip, and auto-processing see the latest server state.

**Section sources**
- [store.ts:1-120](file://apps/client/src/store.ts#L1-L120)
- [store.ts:180-300](file://apps/client/src/store.ts#L180-L300)

### Mine-batch protocol

A single tap call does not send immediately. It first applies credible local effects, records the tap, pushes the local drops into the HUD buffer, and schedules flush. Flush collects up to `batchCap` pending taps, counts megahits separately, groups ordinary vein taps by spot, posts `{ taps, megaHits, veinTaps }` to `/api/mine`, splices confirmed entries out of the queue, resets `batchCap`, and replaces `drops` with the server-returned result. A `429` response reduces the next batch size without losing pending work.

On the server side, `/api/mine` accepts between 1 and `MAX_TAP_BATCH` taps, validates megahits, optionally enforces client-provided spot-based claims, respects rate limiting, stops at full storage, applies megavein hits, drains claimed veins, rolls ore, applies credits, tracks daily counters, advances drill progress, rolls a new megavein, and returns the player state plus only the actually applied drops.

**Section sources**
- [store.ts:180-270](file://apps/client/src/store.ts#L180-L270)
- [app.ts:101-175](file://apps/server/src/app.ts#L101-L175)

### Microseason view and weekly bonus

The microseason view is owned by two cooperating layers.

The server’s `readMicroSeasonState(db, now)` returns the `MicroSeasonState` contract:

| Field | Meaning |
|---|---|
| `idx` | Zero-indexed microseason covering the week containing `now`. |
| `gains` | Per-faction `season_score` gain accumulated during the current 7-day scoring window. |
| `winner` | Faction that won the most recent closed microseason, or `null` if none has closed. |
| `winnerClosedAt` | Closing timestamp of that winner, or `null`. |
| `winnerActive` | Whether Sunday-of-abundance and the extra contribution multiplier are currently in effect. |
| `nextBonusAt` | Next midnight UTC boundary where the color/day bonus rotates. |

That object is attached to `GET /api/season` as `microSeason`. Every `refreshSeason()` caller stores it under `window.microSeason`, assigns `nextChipWarAt`, sets `bonusAt = data.microSeason?.nextBonusAt`, and reruns `renderHud(hud)` so both the Week Strip and Winner Banner repaint together.

Two callers use the same type and rendering functions:

- `hud.renderHud(nowMs)` calls `renderWeekStrip(nowMs)` and `renderWinnerBanner(player, microSeason)` and places both inside the HUD panel. Because `renderHud` re-evaluates whenever `store` notifies a subscriber, any state change — including a fresh `/api/season` payload — rebuilds the strip.
- `screens.renderTab('profile', ...)` calls `renderWeekSummary(player, extra.microSeason ?? null, serverNow())`, which concatenates the Week Strip, `currentDayHint(now)`, `renderWinnerBanner(...)`, and the per-faction gains line. The profile tab passes the same `extra.microSeason` value that `GET /api/state` includes.

Rendering contracts:

- `renderWeekStrip(now)` produces `<div class="week-strip">...</div>` containing seven `<span class="week-day${index}${index === active ? ' active' : ''}">...</span>` elements. Each day labels the weekday abbreviation and the bonus string: color days show `${COLOR_NAME} ×${COLOR_DAY_MULT}`; Friday becomes `Чип-война`; Saturday (Sunday-of-abundance) displays the percentage base increase derived from `SUNDAY_BASE_MULT`; other days repeat the color formula.
- `currentDayHint(now)` returns a sentence naming today’s special bonus: chip-war warning for Saturday, Sunday-of-abundance description for Sunday, otherwise “Сегодня цветной день” with the matching bonus text.
- `renderWinnerBanner(player, microSeason)` returns an empty string when `microSeason.winner` is falsy. When a winner exists and `winnerActive` is true, it renders `<div class="week-banner c-panel${mine ? ' mine' : ''}">Победитель микросезона: <b>${FACTION_NAMES[winner]}</b> · сегодня +${Math.round((WINNER_CONTRIBUTION_MULT - 1) * 100)}% к вкладу за сдачу${mine ? ' · ваша фракция' : ''}</div>`; otherwise it omits the multiplier note.
- `renderWeekSummary(player, microSeason, now)` joins the strip, hint, banner, and `Прирост сезона за микросезон:` gains list in one HTML fragment. Gains are joined as `фракция: прирост` pairs over all `FACTIONS`, even factions that hold zero.

The active day highlight comes purely from `weekdayOf(now)`, so it reflects wall-clock day-of-week rather than a separate server flag. The banner derives its `active` flag from the combined `winner !== null && isSunday(now)` check on the server, which keeps the bonus consistent across HUD, profile tab, and deposit-window branches.

The client types used by both modules are declared in `week.ts` as `MicroSeasonView`:

```ts
export interface MicroSeasonView {
  idx: number;
  gains: Record<FactionId, number>;
  winner: FactionId | null;
  winnerClosedAt: number | null;
  winnerActive: boolean;
  nextBonusAt: number;
}
```

The corresponding server definition `MicroSeasonState` has the same shape. They cross the wire because `GET /api/season` serializes `readMicroSeasonState(ctx.db, now)` directly under `microSeason`.

A second micro-season reference lives on the deposit path: `POST /api/teleport/send` reads `seasonInfo = readMicroSeasonState(...)` and passes `isWinner = seasonInfo.winnerActive && seasonInfo.winner === before.faction` into `sendOre`, applying the winner bonus only when Sunday-of-abundance matches the player’s own faction. That means a non-winning faction still sees the banner but does not receive the additional contribution multiplier.

**Section sources**
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [hud.ts:41-54](file://apps/client/src/ui/hud.ts#L41-L54)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)
- [season.ts:108-120](file://apps/server/src/season.ts#L108-L120)
- [app.ts:300-312](file://apps/server/src/app.ts#L300-L312)
- [app.ts:437-449](file://apps/server/src/app.ts#L437-L449)

### Real-time season updates

`connectLive(refreshSeason)` opens the WebSocket path under the current protocol and host. Each parsed message dispatches a `novus:live` custom event and triggers `onChipWar` for chip-war messages. In `main.ts`, the `onChipWar` argument is `refreshSeason`, which polls `GET /api/season` and refreshes both the global chip-war timestamp and the HUD countdown. Faction pot updates also flow through the same socket and can be consumed through the `novus:live` custom event.

The chat interface is explicitly fire-and-forget and best-effort. Durable state always comes back from HTTP endpoints such as `/api/state`, `/api/mine`, and `/api/commands`.

**Section sources**
- [live.ts:1-43](file://apps/client/src/live.ts#L1-L43)
- [main.ts:85-134](file://apps/client/src/main.ts#L85-L134)
- [websocket-interface.md:1-140](file://docs/wiki/websocket-interface.md#L1-L140)

## Architecture Overview

```mermaid
sequenceDiagram
    participant Browser as "Browser"
    participant Main as "main.boot()"
    participant Platform as "platform.detect()"
    participant Api as "api.request()"
    participant Auth as "Server POST /api/auth"
    participant Store as "store"
    participant Game as "startGame() + Phaser"
    participant Scene as "MineScene"
    participant H ud as "renderHud()"
    participant S creens as "renderTab(profile)"
    participant W eek as "week helpers"
    participant Live as "connectLive()"

    Browser->>Main: Load page
    Main->>Platform: detect()
    Platform-->>Main: Platform object
    Main->>Api: POST /api/auth (platform payload)
    Api-->>Auth: Signed platform credentials
    Auth-->>Api: { token, player, isNew }
    Api-->>Main: Response data
    Main->>Api: setToken(token)
    Main->>Store: setPlayer(player)
    Main->>Store: refresh() via GET /api/state
    Store->>Api: GET /api/state
    Api-->>Store: Authoritative player state
    Store-->>Main: State ready
    Main->>Game: Mount HUD, subscribe, start Phaser
    Game->>Scene: Create MineScene(platform)
    Scene->>Store: Subscribe for mines/megavein
    Main->>Api: GET /api/season
    Api-->>Main: { nextChipWarAt, microSeason }
    Main->>W eek: renderWeekStrip + renderWinnerBanner
    Main->>H ud: renderHud() repopulates strip/banner
    Game->>Screens: Tab 'profile' reads extra.microSeason
    Screens->>W eek: renderWeekSummary()
    Game->>Live: connectLive(refreshSeason)
    Live->>Live: Open /ws and install listener
    H ud-->>Browser: HUD with energy, quota, radar, drill, strip, banner
    Scene-->>Browser: Asteroid, veins, scanner ring
```

**Diagram sources**
- [main.ts:12-169](file://apps/client/src/main.ts#L12-L169)
- [platform.ts:38-63](file://apps/client/src/platform.ts#L38-L63)
- [api.ts:14-30](file://apps/client/src/api.ts#L14-L30)
- [store.ts:105-126](file://apps/client/src/store.ts#L105-L126)
- [live.ts:15-43](file://apps/client/src/live.ts#L15-L43)
- [MineScene.ts:113-170](file://apps/client/src/scenes/MineScene.ts#L113-L170)
- [hud.ts:41-54](file://apps/client/src/ui/hud.ts#L41-L54)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)
- [week.ts:38-73](file://apps/client/src/ui/week.ts#L38-L73)
- [app.ts:52-80](file://apps/server/src/app.ts#L52-L80)
- [season.ts:108-120](file://apps/server/src/season.ts#L108-L120)

## Detailed Component Analysis

### Step 1 — Launch and platform detection

1. `main.ts` imports `detect` and calls it once at module scope.
2. `platform.detect()` checks for `window.Telegram.WebApp.initData`, then for URL keys beginning with `vk_`, otherwise falls back to `dev`.
3. For Telegram, `ready()` calls `tg.ready()` and `tg.expand()`. For VK and dev, `ready()` is a no-op.
4. `platform.haptic()` maps to Telegram haptics or becomes a no-op elsewhere.
5. The returned platform object is used later by `startGame()` when creating `MineScene`.

If deployment does not expose the expected Telegram globals or contains no VK key prefix, `platform.kind` becomes `'dev'`, `devUid` still comes from `localStorage` when available, and the game proceeds with development identity handling.

**Section sources**
- [platform.ts:1-63](file://apps/client/src/platform.ts#L1-63)
- [main.ts:18-22](file://apps/client/src/main.ts#L18-L22)

### Step 2 — Authentication handshake

The bootstrap flow makes exactly two decisions about failure:

- Any non-faction error after the initial `POST /api/auth` sets a failure string and renders a retry page.
- A failure text equal to `faction required` renders the faction chooser instead.

After successful authentication, `enter()`:

1. Calls `setToken(data.token)`.
2. Sets the authenticated player state locally.
3. Immediately refreshes authoritative state through `store.refresh()`.
4. Starts the game loop.

Because `api.ts` attaches `Authorization: Bearer <token>` whenever `token` is set, the refresh and every later request carry the credential automatically. The server’s `/api/auth` route returns `{ token, player, isNew, serverTime }`, while the authorization middleware for `/api/*` rejects a missing or invalid token with HTTP 401 before reaching game logic.

```mermaid
flowchart TD
    Boot(["boot()"]) --> PostAuth["POST /api/auth"]
    PostAuth --> Fallback{"Response error?"}
    Fallback -->|"Yes"| FailureCheck{"message === 'faction required'?"}
    FailureCheck -->|"No"| RetryPage["Render error page with reload button"]
    FailureCheck -->|"Yes"| FactionUI["Show faction list and confirm"]
    FactionUI --> ConfirmAuth["POST /api/auth with faction"]
    ConfirmAuth --> Enter(["enter(): setToken → setPlayer → refresh → startGame"])
    Fallback -->|"Success"| Enter
```

**Diagram sources**
- [main.ts:80-169](file://apps/client/src/main.ts#L80-L169)
- [api.ts:14-30](file://apps/client/src/api.ts#L14-L30)
- [app.ts:52-108](file://apps/server/src/app.ts#L52-L108)
- [auth.ts:58-104](file://apps/server/src/auth.ts#L58-L104)

**Section sources**
- [main.ts:80-169](file://apps/client/src/main.ts#L80-L169)
- [api.ts:1-30](file://apps/client/src/api.ts#L1-L30)
- [app.ts:52-108](file://apps/server/src/app.ts#L52-L108)
- [auth.ts:1-104](file://apps/server/src/auth.ts#L1-L104)

### Step 3 — Entering the main game and mounting HUD

`startGame()`:

1. Ensures idempotent initialization.
2. Clears and rebuilds the DOM container under `#ui`.
3. Creates the HUD element.
4. Calls `mountScreens(ui)` to prepare navigation containers.
5. Subscribes to `store.subscribe(...)` with `renderHud(hud)`.
6. Renders the initial HUD.
7. Constructs and registers `MineScene`.
8. Starts the per-second chip-war countdown updater.
9. Schedules `refresh()` every 3 seconds while the tab is visible and the store reports idle.
10. Refetches state on visibility change.
11. Performs an immediate `GET /api/season`, hands `refreshSeason` to `connectLive()`, and stores `data.microSeason` on `window.microSeason`.
12. Calls `renderHud(hud)` again so the freshly loaded `microSeason` populates the Week Strip and Winner Banner before the user sees anything.

`MineScene.create()` subscribes to store changes and reacts to layout and resize events. The subscription calls `syncFactionRing()`, `syncVeins()`, and `syncMegaVein()`, so new or changed veins, discovered spots, and megavein presence update the canvas graph on every stored state change.

When `renderHud(hud)` runs, `nowMs = Date.now()`, then it composes:

- `const week = renderWeekStrip(nowMs)` — highlights the actual weekday.
- `const winnerBanner = renderWinnerBanner(player, microSeason)` — rendered only when `microSeason.winner` is truthy.
- These are included in the top panel alongside quota and faction selector.

The profile tab goes through `renderTab('profile')`, where it inserts `<div class="card c-panel">${renderWeekSummary(player, extra.microSeason ?? null, serverNow())}</div>`. Because `renderWeekSummary` wraps `renderWeekStrip` and `renderWinnerBanner` internally, the Strip and Banner content agree whether they appear in the HUD or in the profile pane.

Note that `renderTab('profile', ...)` receives `extra.microSeason` from `refreshAll()`, whereas the HUD reads `window.microSeason`. Both originate from the same `GET /api/season` call invoked from `refreshSeason`, so stale or absent data appears identically as an empty strip plus no banner until the next poll completes.

**Section sources**
- [main.ts:39-134](file://apps/client/src/main.ts#L39-L134)
- [MineScene.ts:113-170](file://apps/client/src/scenes/MineScene.ts#L113-L170)
- [hud.ts:41-54](file://apps/client/src/ui/hud.ts#L41-L54)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)
- [week.ts:38-73](file://apps/client/src/ui/week.ts#L38-L73)

### Step 4 — First taps and /api/mine batching

When the HUD or scene asks the store to `tap(mega, spot)`:

1. If storage is full, the return is marked `blocked` and nothing enters the pending queue.
2. If pending length reaches `OFFLINE_TAP_BACKLOG`, the return is marked `overflow`.
3. For a megavein hit, the drop value is computed credibly, megavein taps decrease, and the tap is recorded even if all drops fit into zero storage slots.
4. For an ordinary vein, the stored location is drained with `consumeVein()`, ore is rolled with `rollTap(...)`, the pending drill is advanced, and a missed ordinary tap decrements megavein HP while active.
5. Drops enter the HUD drop buffer.
6. `scheduleFlush()` arms a 1-second timer.

When flush runs, `pending` becomes a compact batch of up to `batchCap` taps:

- The total number of taps is posted as an integer.
- Megavein taps are reported separately as `megaHits`.
- Ordinary vein taps are grouped by spot index.
- The response includes `accepted`, actual `drops`, updated `player`, and `serverTime`.
- Confirmed entries are removed from `pending`, and `batchCap` is restored to `TAP_RATE_LIMIT`.
- If `applied` is false because another response arrived later, `store.refresh()` pulls authoritative state.

The server handler validates the whole shape of `taps`, `megaHits`, and `veinTaps`, limits the batch, reserves tokens, stops processing when storage fills, applies credited drops only for taps that reach a vein, tracks daily counters, advances drills, rolls megavein, and writes the settled state.

```mermaid
sequenceDiagram
    participant Player as "Player tap"
    participant Store as "store.tap()"
    participant Pending as "pending queue"
    participant Flush as "store.flush()"
    participant Api as "api.request()"
    participant Mine as "Server POST /api/mine"
    participant Scene as "MineScene"
    participant Hud as "hud.renderHud()"

    Player->>Store: tap(mega = false, spot = N)
    Store->>Store: consumeVein + rollTap
    Store->>Pending: push PendingTap
    Store->>Hud: update drops array
    Store->>Pending: scheduleFlush()
    Pending-->>Store: Timer fires
    Store->>Store: build { taps, megaHits, veinTaps }
    Store->>Api: POST /api/mine
    Api->>Mine: JSON payload
    Mine->>Mine: validate, rate-limit, apply drops
    Mine-->>Api: { player, drops, accepted }
    Api-->>Store: Request result
    Store->>Store: splice confirmed pending
    Store->>Pending: replace drops
    Store->>Scene: subscribed state change
    Store->>Hud: subscribed state change
```

**Diagram sources**
- [store.ts:140-270](file://apps/client/src/store.ts#L140-L270)
- [app.ts:101-175](file://apps/server/src/app.ts#L101-L175)
- [MineScene.ts:113-138](file://apps/client/src/scenes/MineScene.ts#L113-L138)

**Section sources**
- [store.ts:90-300](file://apps/client/src/store.ts#L90-L300)
- [app.ts:101-175](file://apps/server/src/app.ts#L101-L175)

### Step 5 — Upgrading a building

Upgrades use the generic `act()` action wrapper in `app.ts`, which settles state, calls the structure-specific builder, advances pending drill progress, saves, and returns the resulting `player`. Building a base upgrade goes through `POST /api/upgrade`; upgrading processor automation or smelting branches uses `POST /api/processor/upgrade`. The caller invokes the mutation through `store.run(path, body)`, which waits until pending taps are flushed first. This ordering protects the economy because drill installation, auto-processing decisions, and processor branch changes all depend on storage levels.

The HUD reads the current drill level and readiness timestamp, but concrete upgrade initiation depends on whatever caller wires the corresponding UI button.

**Section sources**
- [store.ts:270-286](file://apps/client/src/store.ts#L270-L286)
- [app.ts:243-288](file://apps/server/src/app.ts#L243-L288)
- [hud.ts:63-120](file://apps/client/src/ui/hud.ts#L63-L120)

### Step 6 — Switching on auto-processing

Auto-processing has two related surfaces:

- Toggle or configure auto-processing through `POST /api/processor/auto`.
- Choose mode `auto` or a specific `{ level, color }`.

The server handler treats `mode === 'auto'` as a switch and applies `setAutoProcess(state, { mode: 'auto' })` together with `autoProcessAt: now`. Supplying explicit `level` and `color` updates the filter. Changing either choice resets `autoProcessAt` so the next interval starts fresh rather than launching a backlog burst from a stale timestamp.

Before toggling, `store.run()` ensures any queued manual taps are flushed, so automatic ore filtering observes the true stock balance.

**Section sources**
- [app.ts:288-308](file://apps/server/src/app.ts#L288-L308)
- [store.ts:270-286](file://apps/client/src/store.ts#L270-L286)

### Step 7 — Equipping an enhancer

Enhancers follow the same guarded action pipeline:

1. `store.run('/api/equip', { slot, id })` waits for pending taps.
2. `act()` settles state from the database.
3. `equipEnhancer(state, slot, id)` decides whether the slot allows the enhancer and applies the effect.
4. Validation failures produce HTTP 400 `{ error: 'invalid action' }`.
5. The response is merged through `requestState()`, re-applied with pending taps skipped at the confirmed slice, and published to every store subscriber.

Equipping changes multiplier or capacity fields used by ore yield, process output, and radar cost, so the HUD and mine visuals should repaint on the subscribed state change.

**Section sources**
- [app.ts:322-330](file://apps/server/src/app.ts#L322-L330)
- [store.ts:105-126](file://apps/client/src/store.ts#L105-L126)
- [hud.ts:1-40](file://apps/client/src/ui/hud.ts#L1-L40)

### Step 8 — Claiming a command

Commands flow through `GET /api/commands`, which settles state, returns `commands`, and calculates remaining `slots`. Accepting a command uses `POST /api/commands/accept`, and claiming rewards uses `POST /api/commands/claim`. Because these go through `store.run()`, they are protected by the same flush gate. The most important interaction is with autoprocessor and smelter growth: `trackProgress(before, state)` measures progress over the settle-to-action interval, so a rapid claim followed by autotap must not lose the preceding action’s contribution.

**Section sources**
- [app.ts:426-440](file://apps/server/src/app.ts#L426-L440)
- [store.ts:265-286](file://apps/client/src/store.ts#L265-L286)

### Step 9 — Scanning and consuming a radar vein

Radar scanning requires energy and open space. The server endpoint `POST /api/radar` settles state with `autoScan: false` so that the manual scan wins timing against automated scans. It then checks `radarBlock()`, returning distinct errors for insufficient energy, maximum veins found, or no free asteroid spot. When a vein is produced, it wraps the new state through `trackProgress()` and saves it.

The HUD disables the radar button when blocked, prints the reason through `radarWhy()`, plays the radar sound on success, and shows a toast distinguishing big veins, colored veins, and plain discoveries. Consumption happens during normal tapping: `tap()` first calls `consumeVein(next, spot)` and skips the tap entirely when the spot already expired.

```mermaid
flowchart TD
    Tap["Normal tap with spot N"] --> FindVein["Find vein at spot N"]
    FindVein --> Found{"Vein present?"}
    Found -->|"No"| Skip["Return empty drops and keep pending empty"]
    Found -->|"Yes"| Drain["consumeVein(N)"]
    Drain --> Roll["rollTap(drainState, rng, color, dailyYield)"]
    Roll --> Pending["Add to pending and HUD drops"]
    Pending --> Schedule["scheduleFlush()"]
    Schedule --> Serve["POST /api/mine with veinTaps.bySpot"]
    Serve --> ServerDrain["Server consumes matching vein by spot"]
    ServerDrain --> Drops["Return applied drops"]
    Drops --> HUD["Apply drops to HUD buffer"]
```

**Diagram sources**
- [store.ts:140-200](file://apps/client/src/store.ts#L140-L200)
- [app.ts:380-418](file://apps/server/src/app.ts#L380-L418)
- [hud.ts:41-120](file://apps/client/src/ui/hud.ts#L41-L120)

**Section sources**
- [hud.ts:25-120](file://apps/client/src/ui/hud.ts#L25-L120)
- [store.ts:140-200](file://apps/client/src/store.ts#L140-L200)
- [app.ts:380-418](file://apps/server/src/app.ts#L380-L418)

### Step 10 — Watching the Week Strip, Winner Banner and microseason polling

These elements do not participate in resource economics; they translate season facts into readable UI and occasionally influence deposit-side math.

Request sequence:

1. `main.startGame()` invokes `refreshSeason()` once before opening the WebSocket, then hands the same function to `connectLive(refreshSeason)`.
2. `refreshSeason()` issues `request<{ nextChipWarAt: number; microSeason?: MicroSeasonView }>('GET', '/api/season')`.
3. Success stores `chipWarAt = data.nextChipWarAt`, calls `setNextChipWar(data.nextChipWarAt)`, sets `window.microSeason = data.microSeason ?? null`, updates `bonusAt` from `data.microSeason?.nextBonusAt`, and calls `renderHud(hud)`.
4. Failure silently catches and leaves previous cached values in place.
5. `GET /api/season` calls `readMicroSeasonState(ctx.db, now)` and serializes it as `microSeason`, while `ranking(ctx.db)` and `readSeason(ctx.db)` fill the same response alongside the standard season row.

Display sequence:

- `renderHud(hud)` computes `renderWeekStrip(nowMs)` and `renderWinnerBanner(player, microSeason)` and embeds them near the top of the HUD panel.
- `renderTab('profile')` computes `renderWeekSummary(player, extra.microSeason ?? null, serverNow())`. Because `renderWeekSummary` internally calls `renderWeekStrip(now)` and `renderWinnerBanner(player, microSeason)`, both the HUD and profile show the same strip markers. The profile adds an additional gains line below the banner.
- `currentDayHint(now)` describes what today contributes: chip-war transfer for Saturday, Sunday-of-abundance bonus for Sunday, color-day multiplier otherwise.
- When Sunday-of-abundance is active, `WINNER_CONTRIBUTION_MULT` is shown inline with the banner. The deposit path applies it conditionally: only `seasonInfo.winnerActive && seasonInfo.winner === before.faction` receives the extra multiplier.

Update cadence:

- The initial `refreshSeason()` runs synchronously inside `startGame()`.
- The 1000 ms chip-war timer formats `chipWarAt - serverNow()` into `#chipwar-timer`.
- `connectLive(refreshSeason)` replays `refreshSeason` whenever the WebSocket delivers a `chipwar` message.
- The 3-second idle observer refreshes only `/api/state`, not `/api/season`; therefore microseason-level changes normally arrive through the chip-war WebSocket frame.

Because `window.microSeason` is module-scoped state rather than part of the persistent `PlayerState` cache, a full `store.refresh()` does not by itself repopulate the Strip unless the component that owns it explicitly rereads it — which is why `refreshSeason()` is kept as the central setter and invoked by both the initial load and the WebSocket callback.

```mermaid
sequenceDiagram
    participant Main as "main.startGame()"
    participant Api as "api.request()"
    participant Season as "Server GET /api/season"
    participant Week as "week.ts"
    participant H ud as "hud.renderHud()"
    participant S creens as "renderTab(profile)"

    Main->>Api: GET /api/season
    Api->>Season: readMicroSeasonState(db, now)
    Season-->>Api: { microSeason: { idx,gains,winner,... } }
    Api-->>Main: { nextChipWarAt, microSeason }
    Main->>Main: window.microSeason = data.microSeason
    Main->>H ud: renderHud()
    H ud->>Week: renderWeekStrip(now)
    H ud->>Week: renderWinnerBanner(player, microSeason)
    Week-->>H ud: "<div class=week-strip>...<div class=week-banner>..."
    Note over S creens: Tab 'profile' later reads<br/>extra.microSeason via renderWeekSummary()
```

**Diagram sources**
- [main.ts:66-94](file://apps/client/src/main.ts#L66-L94)
- [app.ts:437-449](file://apps/server/src/app.ts#L437-L449)
- [season.ts:108-120](file://apps/server/src/season.ts#L108-L120)
- [hud.ts:48-49](file://apps/client/src/ui/hud.ts#L48-L49)
- [screens.ts:517-517](file://apps/client/src/ui/screens.ts#L517-L517)
- [week.ts:38-73](file://apps/client/src/ui/week.ts#L38-L73)

**Section sources**
- [main.ts:66-94](file://apps/client/src/main.ts#L66-L94)
- [season.ts:108-120](file://apps/server/src/season.ts#L108-L120)
- [app.ts:437-449](file://apps/server/src/app.ts#L437-L449)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [hud.ts:41-54](file://apps/client/src/ui/hud.ts#L41-L54)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)

### Step 11 — Watching the chip-war countdown tick

Two separate mechanisms drive the visible countdown:

1. **Local clock:** `startGame()` installs a 1000 ms interval that formats `chipWarAt - serverNow()` and writes `#chipwar-timer`.
2. **Remote season truth:** `connectLive(refreshSeason)` receives `type: 'chipwar'`, calls `refreshSeason`, which polls `GET /api/season` and stores `nextChipWarAt` globally. That value updates the HUD through `setNextChipWar()`.

The server’s periodic chip-war processor executes every 30 seconds and calls `runChipWar(db, now)`. If `ran` or `ended` is true, it broadcasts `{ type: 'chipwar', ranking }`. The client’s `connectLive()` routes chip-war messages to `onChipWar`, which is `refreshSeason`; every other valid message is also dispatched as `novus:live`.

Because `store.refresh()` continues polling `/api/state` every 3 seconds while idle, the underlying faction ranking eventually catches up even if the WebSocket frame arrives late.

**Section sources**
- [main.ts:85-134](file://apps/client/src/main.ts#L85-L134)
- [live.ts:15-43](file://apps/client/src/live.ts#L15-L43)
- [seasonTick.ts:1-22](file://apps/server/src/seasonTick.ts#L1-L22)
- [websocket-interface.md:90-140](file://docs/wiki/websocket-interface.md#L90-L140)

### Step 12 — Collecting the desant token

Collecting settlement starts from the HUD’s desant button, which dispatches `novus:open` with detail `'desant'`. The opened screen should eventually issue `GET /api/desant`.

On the server, `/api/desant` first returns HTTP 503 if `desantSecret` is absent, then HTTP 409 if the season is still `pending` or has no `startedAt`. Otherwise it loads the player record, finds the faction ranking row, determines whether the season is fully ended, and responds with the signed desant token, place, multiplier, `final` flag, and optional second-game URL.

For the end user, the relevant checkpoints are:

| Condition | Expected response |
|---|---|
| Secret not configured | `503 { error: 'desant secret not configured' }` |
| Season pending | `409 { error: 'season not started', nextChipWarAt }` |
| Season completed | Signed token, place, multiplier, and `final` |

If the client shows a “not started” error while the player expects completion, the most likely cause is stale `nextChipWarAt` on the countdown UI or a season state read that predates the final chip-war broadcast. Refreshing season state through `GET /api/season` or refreshing player state through `GET /api/state` usually resolves the stale view.

**Section sources**
- [hud.ts:105-120](file://apps/client/src/ui/hud.ts#L105-L120)
- [app.ts:468-484](file://apps/server/src/app.ts#L468-L484)

## Dependency Analysis

```mermaid
graph TB
    subgraph ClientModules
        Main["main.ts"]
        Platform["platform.ts"]
        Api["api.ts"]
        Store["store.ts"]
        Live["live.ts"]
        Hud["ui/hud.ts"]
        Screens["ui/screens.ts"]
        Week["ui/week.ts"]
        Scene["scenes/MineScene.ts"]
    end

    subgraph ServerModules
        App["app.ts"]
        Auth["auth.ts"]
        Season["season.ts"]
        SeasonTick["seasonTick.ts"]
        WsDoc["websocket-interface.md"]
    end

    Platform --> Main
    Api --> Main
    Api --> Store
    Api --> App
    Main --> Store
    Main --> Live
    Main --> Scene
    Store --> App
    Hud --> Store
    Screens --> Store
    Scene --> Store
    Live --> Main
    Auth --> App
    Season --> WsDoc
    App --> Season
    Hud --> Week
    Screens --> Week
```

**Diagram sources**
- [main.ts:1-170](file://apps/client/src/main.ts#L1-L170)
- [store.ts:1-300](file://apps/client/src/store.ts#L1-L300)
- [api.ts:1-30](file://apps/client/src/api.ts#L1-L30)
- [live.ts:1-43](file://apps/client/src/live.ts#L1-L43)
- [hud.ts:1-120](file://apps/client/src/ui/hud.ts#L1-L120)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [MineScene.ts:1-200](file://apps/client/src/scenes/MineScene.ts#L1-L200)
- [app.ts:1-492](file://apps/server/src/app.ts#L1-L492)
- [auth.ts:1-104](file://apps/server/src/auth.ts#L1-L104)
- [season.ts:1-229](file://apps/server/src/season.ts#L1-L229)
- [seasonTick.ts:1-22](file://apps/server/src/seasonTick.ts#L1-L22)

### Screen, action, and update mapping

| UI Screen or Panel | Primary User Action | Client Module | Server Handler | Client Update Path | Secondary Real-Time Event |
|---|---|---|---|---|---|
| Auth prompt | Submit platform identity or faction | `main.ts`, `platform.ts`, `api.ts` | `POST /api/auth` | `enter()` stores token, player, and refreshes state | None |
| Faction chooser | Pick and confirm faction | `main.ts` | `POST /api/auth` | Success calls `enter()` | None |
| Mine arena | Tap ore locations or megavein | `MineScene.ts`, `store.ts` | `POST /api/mine` | Applied drops written to HUD drop buffer and store subscribers notify scene/HUD | Optional `chipwar` refresh |
| HUD quota and energy | Observe accumulation | `hud.ts` | Periodic `GET /api/state` | `store.refresh()` every 3 s while idle and on visibility change | `chipwar` updates countdown |
| HUD Week Strip | Observe active day and bonus label | `hud.ts`, `week.ts` | `GET /api/season` | `refreshSeason()` sets `window.microSeason` and reruns `renderHud()` | `chipwar` triggers same poll |
| HUD Winner Banner | Observe last closed winner and active multiplier | `hud.ts`, `week.ts` | `GET /api/season` | `renderWinnerBanner(player, microSeason)` rebuilds panel | `chipwar` triggers same poll |
| Profile tab microseason summary | Inspect strip, hint, banner, gains | `screens.ts`, `week.ts` | `GET /api/state` carries `extra.microSeason` | `renderWeekSummary(player, extra.microSeason, serverNow())` | Optional `chipwar` refresh |
| Deposit window contribution bonus | Transfer ore | HUD or weapon/faction UI | `POST /api/teleport/send` | Settled `player.contribution` returned and refreshed | `type: 'faction', faction, pot` |
| HUD radar | Start radar scan | `hud.ts`, `store.ts` | `POST /api/radar` | Settled state replaces HUD cache and notifies subscribers | Optional `chipwar` |
| HUD drill receive | Accept teleported drill | `hud.ts`, `store.ts` | `POST /api/teleport/receive-drill` | `store.run()` awaits pending taps first | `faction` pot broadcast may occur |
| HUD autotap toggle | Enable or disable auto-tap | `hud.ts`, `store.ts` | `POST /api/autotap` | Stored boolean changes HUD label and mine visuals | None |
| HUD auto-processing | Select `auto` mode or ore-level filter | `hud.ts`, `store.ts` | `POST /api/processor/auto` | Processor settings refresh HUD and drive background ticks | None |
| HUD smelt/process | Process stock | `hud.ts`, `store.ts` | `POST /api/process`, `POST /api/smelt` | Stock and enhancer data update HUD and miner visuals | None |
| HUD inventory/enhancer | Equip or merge | `hud.ts`, `store.ts` | `POST /api/equip`, `POST /api/merge`, `POST /api/unequip` | Enhanced multipliers propagate through `PlayerState` | None |
| HUD commands | Accept or claim | `hud.ts`, `store.ts` | `GET /api/commands`, `POST /api/commands/*` | Command slots and pending rewards refresh HUD | None |
| Chip-war panel | Click to review settlement | `hud.ts` | `GET /api/season`, `GET /api/desant` | Countdown reset and desant panel content | `type: 'chipwar'` |
| Desant panel | Collect token | `hud.ts` | `GET /api/desant` | Shows token, place, multiplier, and finality | Optional `chipwar` |
| Background maintenance | Invisible | `main.ts`, `store.ts` | `GET /api/state`, `GET /api/season` | Idle observer refresh and season setter | `chipwar` overrides countdown |

**Section sources**
- [main.ts:39-169](file://apps/client/src/main.ts#L39-L169)
- [store.ts:140-300](file://apps/client/src/store.ts#L140-L300)
- [hud.ts:41-120](file://apps/client/src/ui/hud.ts#L41-L120)
- [screens.ts:507-520](file://apps/client/src/ui/screens.ts#L507-L520)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [live.ts:15-43](file://apps/client/src/live.ts#L15-L43)
- [app.ts:108-492](file://apps/server/src/app.ts#L108-L492)
- [websocket-interface.md:1-140](file://docs/wiki/websocket-interface.md#L1-L140)

## Performance Considerations

- Taps are intentionally local-first. Immediate credibility avoids a round trip before showing `+N`, while the pending queue bounds memory and guarantees FIFO application.
- Flush waits at least one second, coalescing rapid tapping into batches sized by the current `batchCap`. The server caps each batch at `MAX_TAP_BATCH` and enforces its own per-player bucket.
- A full store refresh runs only when the tab is visible and there is no in-flight flush or pending work. This prevents network contention around frequent handshakes and keeps the visual layer responsive while autoprocessors and energy accumulators advance in the background.
- Every store mutation uses a monotonically increasing `seq` and remembers the last applied sequence. Responses arriving out of their original ordering cannot overwrite newer state.
- `withPending()` recomputes pending drops and megavein effects on top of newer server state, skipping already-confirmed entries. It handles the degenerate case where a claimed vein expired between the local tap and the server round trip.
- `store.idle` drives both the 3-second refresher and visibility refresh policy, which is essential for long sessions where the player stays inside the game but performs no manual taps.
- Mine visuals rebuild destroyed objects during layout recalculations. Repeated rapid resizes therefore tear down and recreate arcs, texts, and graphics; keeping redraws tied to actual `novus:layout` events and Phaser resize events prevents unnecessary allocations outside those boundaries.
- WebSocket broadcasting is linear in the number of connected sockets and deliberately lacks heartbeat or resume semantics. High-frequency deposit activity can produce many frames, while a dropped packet simply falls back to the next meaningful HTTP refresh.
- The Week Strip and Winner Banner are rebuilt on every `renderHud()` call, and `renderWeekSummary()` builds the same fragments inside the profile tab. Because both derive from `Date.now()`-based day computation plus a cached `window.microSeason`, heavy repeated renders allocate temporary arrays and template strings but do not perform additional network I/O — the only network path is through the explicit `GET /api/season` scheduled by `refreshSeason()` and replayed by the WebSocket callback.
- `renderWinnerBanner()` returns an empty string when `microSeason.winner` is falsy, so a missing microseason costs only one null-check per HUD refresh.
- `renderWeekSummary()` iterates `FACTIONS` once per profile render and joins them into a single string. This is negligible relative to DOM parsing, but callers should avoid constructing the profile tab inside tight animation loops.

[No sources needed since this section aggregates general behavior already cited above]

## Troubleshooting Guide

### Authentication token not injected into later requests

**Symptoms**
- Initial `/api/auth` succeeds.
- `GET /api/state`, `POST /api/mine`, or other routes return `401 { error: 'unauthorized' }`.
- The HUD appears briefly but then shows outdated values.

**Likely causes**
- `setToken(data.token)` was bypassed before calling `store.refresh()`.
- A second login occurs without resetting the module-scoped token held by `api.ts`.
- The header expectation differs between the backend loader and the runtime Express middleware.
- The page reloads after auth completes, discarding the in-memory token.

**Checks**
1. Confirm that the successful `/api/auth` body contains a non-empty `token`.
2. Confirm `setToken(...)` executes before any `GET /api/state` or `store.run()` call.
3. Inspect the `Authorization` header on the failing request; it must be exactly `Bearer <token>`.
4. Verify that the server’s `/api` middleware derives the ID from the first seven characters of `authorization` and looks up that session before running game routes.
5. Remember that `/api/auth` itself never reads the `Authorization` header; only the middleware guards subsequent endpoints.

**Section sources**
- [api.ts:14-30](file://apps/client/src/api.ts#L14-L30)
- [main.ts:80-105](file://apps/client/src/main.ts#L80-L105)
- [app.ts:80-108](file://apps/server/src/app.ts#L80-L108)

### Store cache not refreshed after a background tick

**Symptoms**
- Energy and ore counts look frozen until the player manually taps again.
- Drills report as ready while HUD disables the receive button.
- Autoprocessor appears disabled although the toggler shows otherwise.
- A `/api/mine` success applies drops locally, but the HUD does not reflect upgraded structures or new commands.

**Likely causes**
- `store.idle` evaluates to `true` too early, preventing the 3-second observer from polling.
- `refresh()` throws silently while `document.visibilityState !== 'visible'`, hiding the failure.
- A background tick mutated durable state, but no subscriber observed it.
- A late `/api/mine` response was discarded by sequence comparison, leaving the older viewer unclosed.

**Checks**
1. Open the store in debug mode and verify `idle` switches to `false` while `scheduleFlush()` or `flushTask` is active.
2. Force visibility to `visible` and wait; `main.ts` triggers `store.refresh()` on the `visibilitychange` handler.
3. Trigger an explicit action, such as one more mine request, so `store.refresh()` runs under `'screen'` source and forces a full authoritative refresh.
4. Verify that `mine` scenes and HUD both called `store.subscribe(...)`, since `setPlayer()` only notifies registered listeners.
5. For dropped sequence wins, rely on the fallback `refresh()` in `flush()`, which is invoked when `applied` is false.

**Section sources**
- [store.ts:90-126](file://apps/client/src/store.ts#L90-L126)
- [store.ts:236-300](file://apps/client/src/store.ts#L236-L300)
- [main.ts:110-134](file://apps/client/src/main.ts#L110-L134)

### Missing or stale Week Strip and Winner Banner

**Symptoms**
- The HUD renders correctly until the first chip-war frame arrives, then suddenly gains an active-day marker or a hidden banner.
- The Profile tab shows no gains line or a `undefined` banner even though the chip-war timer works.
- The banner shows `+25%` for a faction that did not win.
- `Прирост сезона за микросезон:` lists a faction with a large value even though no ore has been deposited.

**Likely causes**
- `renderHud()` ran before `refreshSeason()` completed, so `window.microSeason` was still `null`; this is harmless and self-heals on the next season poll.
- The WebSocket delivered only the `rankings` field of a chip-war message, triggering `refreshSeason()` while the underlying HTTP request still resolved; if that request fails, `.catch(() => {})` swallows the error and previous values remain unchanged.
- `extra.microSeason` on the profile tab came from `refreshAll()` and was `null` because no prior `/api/season` had completed; switching tabs after the next `chipwar` frame resolves it.
- A winning faction's contribution multiplier is intended to appear only for that faction; if the player belongs to a different faction, the banner names the winner but omits the "+% вкладу за сдачу" clause.
- Gains are accumulated per faction across all factions regardless of whether the player participates, so non-participating columns can show zeros or stale totals until the next closing chip-war.

**Checks**
1. Confirm that `GET /api/season` returns an object shaped like `{ nextChipWarAt, microSeason: { idx, gains, winner, winnerClosedAt, winnerActive, nextBonusAt } }`.
2. Check whether `renderHud(hud)` and the profile tab both execute after `window.microSeason = data.microSeason`.
3. Inspect the chip-war WebSocket message body; `refreshSeason` is only called for messages whose type resolves to the chip-war branch.
4. Compare `microSeason.winner` and `player.faction`; only equality qualifies for the Sunday-of-abundance contribution multiplier in `POST /api/teleport/send`.
5. Verify `WINNER_CONTRIBUTION_MULT` in the shared package equals `1.25` and that `Math.round((1.25 - 1) * 100)` renders `25`.

**Section sources**
- [main.ts:66-94](file://apps/client/src/main.ts#L66-L94)
- [week.ts:1-73](file://apps/client/src/ui/week.ts#L1-L73)
- [hud.ts:48-49](file://apps/client/src/ui/hud.ts#L48-L49)
- [screens.ts:517-517](file://apps/client/src/ui/screens.ts#L517-L517)
- [season.ts:108-120](file://apps/server/src/season.ts#L108-L120)
- [app.ts:300-312](file://apps/server/src/app.ts#L300-L312)

### Missing visual feedback when a drop lands outside the renderable ore range

**Symptoms**
- Mining continues successfully in logs.
- No floating `+N` appears near tapped coordinates.
- The mine scene renders unchanged, but the HUD quota or storage counter advances.
- A radar-found vein disappears without animation, even though tapping succeeded.

**Likely causes**
- `store.pushDrops()` capped the local drop history to `MAX_LOCAL_DROPS = 50`, dropping oldest feedback.
- The selected spot did not match any vein, so `consumeVein()` returned null and the tap contributed no drops.
- Storage had reached capacity; the server intentionally omits `drops`, and `blocked` is true.
- `MineScene.syncVeins()` recreates spot arrays during layout, which can clear per-spot state before the HUD drop overlay finishes animating.
- The Vega-style drop range assumed by the HUD formatting functions does not match the physical ore level currently rendered by the scene.

**Checks**
1. Compare the number of `drops` in the last `/api/mine` response with the number shown on screen.
2. Inspect `player.veins` at the moment of tapping: a null or out-of-range spot yields no drops.
3. Check `storageUsed(player)` versus `storageCapacity(player)`. If equal, the action can be legitimate, not broken.
4. After layout changes, force a republish by causing another store subscription or waiting for the next background refresh.
5. Ensure the HUD’s `levelBadge(level)` and the mine’s VEIN_SPOTS calculation stay consistent with the current drill level.

**Section sources**
- [store.ts:200-215](file://apps/client/src/store.ts#L200-L215)
- [store.ts:140-200](file://apps/client/src/store.ts#L140-L200)
- [MineScene.ts:113-170](file://apps/client/src/scenes/MineScene.ts#L113-L170)
- [hud.ts:41-120](file://apps/client/src/ui/hud.ts#L41-L120)

## Conclusion

A typical Novus‑9 session moves through six cooperating layers rather than one monolithic controller. Platform and authentication establish identity; `enter()` converts the session token into durable client state; `startGame()` mounts the HUD and Phaser scene while subscribing both to store changes and to the live season stream. Every tap is first rendered, then batched, validated, and committed through `/api/mine`. Background polling preserves accuracy when the player does not tap, and the 30-second chip-war broadcast keeps the countdown accurate while durable competition facts always resolve through HTTP.

The Week Strip and Winner Banner form a small fourth subsystem layered on top of that skeleton: `main.startGame()` performs the first `GET /api/season`, `window.microSeason` becomes the single consumer-facing cache, and both `hud.renderHud()` and `screens.renderTab('profile')` derive their markup from the exported `week.ts` helpers. Because `renderWeekSummary()` reuses `renderWeekStrip()` and `renderWinnerBanner()` internally, the HUD and the profile pane stay consistent without duplicating domain rules.

Upgrades, enhancers, commands, radar veinstalking, desant settlement, and microseason fact presentation all pass through predictable hydration points, giving the walk-through consistent failure modes and reliable recovery paths.