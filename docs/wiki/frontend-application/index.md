---
title: "Frontend Application & Client Layer"
source: qoder-repowiki
slug: "frontend-application"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Frontend Application & Client Layer

<cite>
**Referenced Files in This Document**
- [main.ts](../../../apps/client/src/main.ts)
- [platform.ts](../../../apps/client/src/platform.ts)
- [api.ts](../../../apps/client/src/api.ts)
- [store.ts](../../../apps/client/src/store.ts)
- [live.ts](../../../apps/client/src/live.ts)
- [clock.ts](../../../apps/client/src/clock.ts)
- [settings.ts](../../../apps/client/src/settings.ts)
- [assets.ts](../../../apps/client/src/assets.ts)
- [audio.ts](../../../apps/client/src/audio.ts)
- [hud.ts](../../../apps/client/src/ui/hud.ts)
- [baseScene.ts](../../../apps/client/src/ui/baseScene.ts)
- [MineScene.ts](../../../apps/client/src/scenes/MineScene.ts)
- [nav.ts](../../../apps/client/src/ui/nav.ts)
- [screens.ts](../../../apps/client/src/ui/screens.ts)
- [tabs.ts](../../../apps/client/src/ui/tabs.ts)
- [layout.ts](../../../apps/client/src/ui/layout.ts)
- [toast.ts](../../../apps/client/src/ui/toast.ts)
- [format.ts](../../../apps/client/src/ui/format.ts)
- [styles.css](../../../apps/client/src/styles.css)
- [fonts.css](../../../apps/client/src/styles/fonts.css)
- [vite.config.ts](../../../apps/client/vite.config.ts)
- [palette.ts](../../../shared/src/palette.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Boot Sequence: Platform Detection, Authentication, and Game Startup](#boot-sequence-platform-detection-authentication-and-game-startup)
4. [Platform Abstraction](#platform-abstraction)
5. [Presentation Layer](#presentation-layer)
6. [Scene Management](#scene-management)
7. [State Management](#state-management)
8. [HTTP Helper, Live Stream, Clock, Settings, Assets, and Audio](#http-helper-live-stream-clock-settings-assets-and-audio)
9. [Styling and Design Tokens](#styling-and-design-tokens)
10. [Architecture Overview](#architecture-overview)
11. [Detailed Component Analysis](#detailed-component-analysis)
12. [Dependency Analysis](#dependency-analysis)
13. [Performance Considerations](#performance-considerations)
14. [Troubleshooting Guide](#troubleshooting-guide)
15. [Quick Walkthrough: Adding a Screen and Its Tab Button](#quick-walkthrough-adding-a-screen-and-its-tab-button)
16. [Conclusion](#conclusion)

## Introduction

The `@novus/client` package is the Phaser + Vite entry point for Novus-9. It renders a portrait 9:16 idle game whose procedural asteroid mine lives on a Canvas layer while all navigation, status panels, tabs, screens, toast feedback, and settings remain in an overlaying DOM layer. The client does not contain the simulation; it owns optimistic state, tap buffering, authentication flow, assets, audio, time synchronization, platform integration, and presentation logic. The shared `@novus/shared` library provides palettes, simulation helpers, types, and constants, so styling stays consistent between CSS, Phaser, and canvas rendering code.

Key characteristics:

- Platform abstraction routes authentication data through three runtimes: Telegram WebApp (`tg`), VK Mini App URL parameters (`vk`), or local development (`dev`).
- Authentication uses `POST /api/auth` and returns `{ token, player }`. A special `'faction required'` error triggers an irreversible faction chooser before retrying the same endpoint with `{ ...payload, faction }`.
- Store-based reactivity drives only the HUD; screens refresh from explicit refresh sources so the most expensive layouts are not repainted on every minor event.
- Tap inputs are optimistic, buffered up to `OFFLINE_TAP_BACKLOG`, flushed in batches constrained by the server's remaining per-second allowance, and merged with server state using sequence counters to prevent stale responses from overwriting newer results.
- All visuals ultimately derive colors from `shared/src/palette.ts`; an automated design system test asserts that every declared color has exactly one matching CSS custom property and no stray literals remain in the stylesheet.

## Project Structure

| Path | Responsibility |
|---|---|
| `apps/client/index.html` | Mounts `#app`, `#game`, `<canvas id="stage">`, and `#ui` container |
| `apps/client/vite.config.ts` | Single-file build target, dev proxy for `/api` and `/ws`, and chunk warning limit |
| `apps/client/src/main.ts` | Boot, detect platform, authenticate, show faction chooser if needed, hydrate store, start Phaser, schedule periodic updates and live subscription |
| `apps/client/src/platform.ts` | Detect `tg`, `vk`, or `dev`, provide `ready()` and haptic hooks, persist `devUid` |
| `apps/client/src/store.ts` | Optimistic `player`, buffered drops, pending tap queue, rate-limited flush, batch cap adjustment, screen-data requests, lifecycle subscriptions |
| `apps/client/src/api.ts` | Token holder, fetch wrapper, `ApiError`, response clock sync |
| `apps/client/src/live.ts` | WebSocket to `/ws`, reconnect after 5 seconds, dispatches `novus:live` |
| `apps/client/src/clock.ts` | One-client offset between local time and authoritative server time |
| `apps/client/src/settings.ts` | Persisted `Settings` plus `prefersReducedMotion()` |
| `apps/client/src/assets.ts` | Eager PNG manifest and icon helper |
| `apps/client/src/audio.ts` | WebAudio oscillator sounds gated by settings |
| `apps/client/src/ui/hud.ts` | Top row chips, quota panel, radar, receive drill, auto-tap marker |
| `apps/client/src/ui/baseScene.ts` | Isometric base scene built directly on Canvas 2D |
| `apps/client/src/scenes/MineScene.ts` | Phaser scene for asteroid, veins, mega vein, taps, sparks, drops, scanner rings |
| `apps/client/src/ui/layout.ts` | Publishes free area between HUD rows so Phaser can constrain the viewport |
| `apps/client/src/ui/nav.ts` | Tabs, active state, open panel background, live refresh routing |
| `apps/client/src/ui/screens.ts` | Imperative screen builders and screen-level API calls |
| `apps/client/src/ui/tabs.ts` | Constant list of tabs and label/lookup tables consumed by UI modules |
| `apps/client/src/ui/toast.ts` | Single visible toast element |
| `apps/client/src/ui/format.ts` | Numbers, durations, chip-clock width, level badge, escaping, error mapping |
| `apps/client/src/styles.css` | Design tokens, layout shell, component primitives, HUD and navigation rules |
| `apps/client/src/styles/fonts.css` | Embedded Inter and Tektur with Cyrillic support |
| `shared/src/palette.ts` | Authoritative color source, hex-to-RGB conversion, variable name mappings |

```mermaid
graph TB
  HTML["index.html"] --> BOOT["main.ts boot()"]
  BOOT --> PLATFORM["platform.ts detect()"]
  BOOT --> AUTH["api.ts request POST /api/auth"]
  AUTH --> STORE["store.ts refresh()"]
  STORE --> GAME["Phaser.Game"]
  GAME --> MINE["MineScene.ts"]
  GAME --> BASE["baseScene.ts"]
  STORE --> HUD["ui/hud.ts"]
  HUD --> LAYOUT["ui/layout.ts"]
  GAME --> ASSETS["assets.ts"]
  MINE --> AUDIO["audio.ts"]
  MINE --> SETTINGS["settings.ts"]
  STORE --> CLOCK["clock.ts"]
  BOOT --> LIVE["live.ts connectLive()"]
  STYLE["styles.css"] --> HUD
  STYLE --> NAV["ui/nav.ts"]
  PALETTE["shared/palette.ts"] --> STYLE
  PALETTE --> MINE
  PALETTE --> BASE
```

## Boot Sequence: Platform Detection, Authentication, and Game Startup

Boot begins at the bottom of `main.ts` by calling `boot()`. Before anything else, the module imports font stylesheets, global `styles.css`, shared simulation constants, and all runtime collaborators. Then `detect()` runs immediately and its returned object's `ready()` method is invoked. Only inside `boot()` does the actual session handshake begin.

`boot()` builds a payload containing `platform`, `initData`, `vkParams`, and `devUid`, then sends it as JSON to `POST /api/auth`. There are three distinct outcomes:

1. Normal success returns `{ token, player }`. The code awaits this result and passes it straight into `enter(data)`.
2. Faction-required failure throws an error whose message is exactly `'faction required'`. The caller catches it and stores it in `failure`.
3. Any other network or parsing failure also ends up in `failure`.

The subsequent branching is what makes the entry point resilient:

- `failure === null` means authentication succeeded. Control returns and `startGame()` was already awaited inside `enter()`.
- Non-faction errors render an `onboarding` card with the title "Новус-9", a short Russian error message explaining that the user should restart the application, and a "Попробовать снова" button bound to `location.reload()`.
- Exactly `'faction required'` replaces the entire `#ui` root with a faction selector. Each faction button lists the faction name from `FACTION_NAMES[id]` and the comma-separated weapon names from `WEAPONS.filter(...)`. Confirmation is disabled until one faction button is pressed, after which it shows "Подтвердить: <faction>". Pressing a faction again toggles `aria-pressed` across all faction buttons, making the selection discoverable to assistive technology. Confirming issues the same `POST /api/auth` with `{ ...payload, faction: chosen }`. If that nested call fails, the visible error paragraph reads "Не удалось войти. Попробуйте ещё раз." and confirmation is un-disabled so the user may pick another faction.

`enter(data)` is intentionally minimal: it calls `setToken(token)`, sets the initial model through `store.setPlayer(player)`, awaits `store.refresh()`, and only then starts the game. Waiting for `/api/state` before creating the Phaser instance ensures mining scenes see a non-null `player` immediately and avoid defensive fallback branches during their first frame.

`startGame()` enforces single-run behavior with a `started` flag, clears `#ui`, mounts the HUD node, mounts all screens, subscribes `renderHud(hud)` to every store change, renders once eagerly, and constructs the Phaser game with:

- `canvas = #stage`,
- WebGL chosen via `pickRenderType()` when `WEBGL_lose_context` is available, otherwise Canvas,
- `pixelArt: true`,
- `input.windowEvents = false` so interface buttons layered above the mine do not also register vein taps,
- `scale.mode RESIZE` anchored to `#game`,
- `backgroundColor UI_COLORS.canvas`,
- `[new MineScene(platform)]`.

After construction, `startGame()` installs four independent observers:

1. A 1000 ms ticker updating the chip-war countdown from a cached `chipWarAt`, computed initially as `serverNow() + 3600_000`.
2. A 3000 ms interval that calls `store.refresh()` only when `document.visibilityState === 'visible'` and `store.idle` is true.
3. A `visibilitychange` listener refreshing once when visibility returns to visible.
4. An immediate `refreshSeason()` call followed by `connectLive(refreshSeason)`, which re-polled `/api/season` whenever the live feed arrives.

`refreshSeason()` writes both the cached countdown value and the HUD display through `setNextChipWar(...)`, so the two update paths never diverge even when the WebSocket path wins a race.

```mermaid
sequenceDiagram
  participant User as "Player"
  participant Main as "main.ts boot()"
  participant Auth as "api.ts request"
  participant Server as "Server /api/auth"
  participant Store as "store.ts"
  participant Game as "startGame()"
  participant Live as "live.ts"

  User->>Main: page loads
  Main->>Auth: POST /api.auth with platform payload
  alt server needs faction
    Auth-->>Main: ApiError('faction required')
    Main->>User: render faction chooser
    User->>Main: select faction and confirm
    Main->>Auth: POST /api.auth with faction
    Auth->>Server: authenticated auth request
    Server-->>Auth: {token, player}
    Auth-->>Main: {token, player}
  else already authenticated
    Server-->>Auth: {token, player}
    Auth-->>Main: {token, player}
  end
  Main->>Store: setToken(token), setPlayer(player)
  Main->>Store: refresh()
  Store-->>Main: PlayerState from GET /api/state
  Main->>Game: startGame()
  Game->>Game: new Phaser.Game(MineScene)
  Game->>Store: subscribe(renderHud)
  Game->>Live: connectLive(refreshSeason)
```

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)

## Platform Abstraction

`platform.ts` exports a small interface describing the environment rather than coupling callers to SDK details:

| Member | Meaning |
|---|---|
| `kind` | `'tg'`, `'vk'`, or `'dev'` |
| `initData` | Telegram raw signature payload when present |
| `vkParams` | Full search string without leading `?` when any URL key starts with `vk_` |
| `devUid` | Stable identifier persisted under `novus-dev-uid` in `localStorage` |
| `ready()` | Side-effect hook executed before authentication |
| `haptic()` | No-op in `vk` and `dev`, Telegram light impact otherwise |

The detection order inside `detect()` is strict:

1. `window.Telegram?.WebApp.initData` is truthy → `kind: 'tg'`, passing `initData`, expanding and ready-ing Telegram on `ready()`, and forwarding `haptic()` to `HapticFeedback.impactOccurred('light')`.
2. `URLSearchParams.keys()` contains any key beginning with `vk_` → `kind: 'vk'`, passing the remaining URL query as `vkParams`, empty `ready()`, and no-op `haptic()`.
3. Default branch → `kind: 'dev'`, empty `ready()` and `haptic()`.

The `devUid` helper tries to read `novus-dev-uid` from `localStorage`, generates a `dev-` prefixed random suffix otherwise, and persists it back only when storage is writable. Failures are swallowed because the UID is purely cosmetic: it helps the server distinguish overlapping developer sessions without breaking a sandboxed or private-browsing tab.

`boot()` spreads the resulting object into the auth payload verbatim, so adding another platform field requires changing only `detect()`. Every downstream consumer — authentication, the `MineScene` constructor, and potentially future input or rendering paths — receives the same capability object without importing the SDK directly.

**Section sources**
- [platform.ts:1-63](../../../apps/client/src/platform.ts#L1-L63)
- [main.ts:35-58](../../../apps/client/src/main.ts#L35-L58)

## Presentation Layer

#### DOM Overlay HUD

HUD is an absolutely positioned sibling of the Phaser canvas. `startGame()` creates a `<div>` and appends it to `#ui`, and `renderHud(hud)` fills its innerHTML on every store change. Important layout facts:

- The top row includes a Desant (Desant/Drop) button used to open the profile, energy with `energyCapacity(...)`, current daily yield percentage, and storage usage.
- Quota progress renders one row per ore type plus the current drill level, the auto-tap marker, and the radar row.
- A first-mine hint and a no-veins hint explain the loop during early play, and disappear automatically once five units have been mined.
- Radar button state reflects `radarBlock(...)`, including energy, maximum veins, or lack of free spots.
- `publishFreeArea(root)` measures `.hud-top` and `.hud-quota`, publishes `novus:layout`, and skips the CustomEvent when neither pixel boundary changes by at least one unit.
- The chip timer itself is driven by the global 1 second ticker from `startGame()` reading the cached `nextChipWarAt`; `renderHud` formats it but does not create the interval.

A global window resize listener recalculates free area only while the HUD root is still connected, avoiding measurement work after disposal.

#### Pixel-Art Scaling

Canvas text blurs unless Phaser chooses integer pixel sampling. The configuration sets `pixelArt: true`, which disables antialiasing and rounds drawing coordinates. When an embedded `asteroid` PNG exists, `MineScene.drawAsteroid()` uses the whole texture with `setDisplaySize(Math.round(radius * 2), Math.round(radius * 2))`, preventing half-pixel offsets that cause banding at fractional scale values.

#### Navigation, Tabs, and Screens

`mountScreens(ui)` creates the toast node, the tab bar, and the panel element. Tabs come from `ui/tabs.ts`; each button is rendered as `<button data-tab="${tab.id}">${icon('nav-' + tab.id, 20)}${tab.label}</button>`. Selection computes the effective active tab because `desant` visually highlights `profile` rather than becoming its own bottom tab. Base backgrounds come from `ASSETS.base-${faction}` when the tab is `base`; other tabs keep the plain panel color. Switching away from `mine` adds `open` to the panel and invokes `renderScreen(tabId, panel)` asynchronously, catching rejection through `showToast(errorText(...))`.

Navigation responds to four signals:

- Click on a tab button.
- `novus:open` dispatched by HUD's Desant button.
- `novus:live` event from `live.ts`, which re-renders the currently opened non-mine screen.
- `store.subscribe(...)` for `refresh` and `flush` sources, debounced with a microtask guard and exempting the mine tab. The subscription also avoids interrupting an actively focused `<select>` sitting inside the panel so dropdown interaction survives a background refresh.

Every screen builder imports shared simulation functions and renders state-driven cards, upgrade tracks, cost explanations, missing-resource hints, and actions bound to `store.run(...)`.

**Section sources**
- [hud.ts:1-120](../../../apps/client/src/ui/hud.ts#L1-L120)
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)
- [layout.ts:1-39](../../../apps/client/src/ui/layout.ts#L1-L39)
- [screens.ts:1-120](../../../apps/client/src/ui/screens.ts#L1-L120)

### Scene Management

#### Base Scene

`baseScene.ts` implements the 2.5D base view entirely with Canvas 2D inside the shared scene system. Each building plot has an iso position, derived building level, accent color, and optional build target. Background stars and terrain use deterministic seed generators keyed on faction so different factions see identical world shape while identity remains a color difference. Colors come exclusively from `@novus/shared`; there are no artwork-style hex literals intended to be tracked elsewhere. `export const BUILDING_NAMES` exposes localized labels consumed by the base tab screen.

#### Mine Scene

`MineScene` holds:

- Asteroid body or procedural fallback circle.
- Optional radial backdrop.
- Scanner ring graphics.
- Faction identity ring.
- Per-vein spot arrays holding halo, core, hit circle, tap counter label, and pulse tween.
- Mega-vein gold ring, filled core, label, and cached identifier.
- Layout state derived from canvas size and HUD-free boundaries.
- Subscription to store changes triggering faction-ring sync, vein sync, and mega-vein sync.
- Pointer listeners attached to vein hit circles.
- Per-click sparks, floating drop numbers, blocked feedback, and shake.

Vein clicks read the stored `veins` array through `spot index`; empty spots never drain anything. Big veins scale larger so their rarity is obvious before any tooltip. The tapped-hit area is expanded to a square covering diameter, so edge taps stay inside interaction bounds even as the visual radius changes. Haptics and camera shake both read local preferences and the system reduced-motion setting.

Asset integration is intentionally minimal: `preload()` loads `asteroid` only when `ASSETS.asteroid` exists. The rest of the asteroid is procedurally drawn as a gradient surface, shade, and rim stroke. Canvas texture reuse keeps backdrop creation cheap during resize.

**Section sources**
- [baseScene.ts:1-120](../../../apps/client/src/ui/baseScene.ts#L1-L120)
- [MineScene.ts:1-400](../../../apps/client/src/scenes/MineScene.ts#L1-L400)

### State Management

The store class owns four important pieces of memory:

| Field | Purpose |
|---|---|
| `player` | Authoritative player snapshot with optimistic merges |
| `drops` | Last few local drops shown as floating feedback |
| `pending` | Taps confirmed locally but not yet acknowledged by `/api/mine` |
| `listeners` | Reactive subscribers with typed `StateSource` |

Subscriptions return cleanup functions and always receive `(player, source)`. Valid sources are `boot`, `tap`, `flush`, `refresh`, `action`, and `screen`. `setPlayer` notifies all listeners synchronously, which makes HUD fast but requires callers to be careful about how frequently updates occur.

The tap buffer works as follows:

- `storageUsed >= storageCapacity` returns `blocked` without enqueuing anything. A full-storage tap deliberately avoids touching vein HP so the server does not spend a real vein against offline-only input.
- `pending.length >= OFFLINE_TAP_BACKLOG` returns `overflow` and discards extra taps.
- Regular taps calculate consumption, rolling yields with a seeded `mulberry32`, syncing pending drill state, possibly reducing mega-vein HP when ordinary taps miss, pushing drops, scheduling flush, and notifying the subscriber.
- Mega veined taps apply guaranteed credited drops, reduce `tapsLeft`, push pending entries, and schedule flush.
- Flush takes `Math.min(pending.length, batchCap)`, separates mega hits from per-spot ordinary hits, posts `{ taps, megaHits, veinTaps }` to `/api/mine`, splices confirmed taps out, resets `batchCap` to `TAP_RATE_LIMIT`, applies returned drops, and calls `refresh()` only when the response was superseded by a newer sequence.
- `429 allowed` shrinks the next batch safely to at least 1.
- Pending flush retries after 2 seconds whenever items remain.
- `run(path, body)` drains pending first, then issues the action request through `requestState('POST', path, body, 'action')` under the FIFO chain, ensuring queued taps reach the server before another player-state mutation.

Refresh timing is deliberately conservative: the interval runs only when the page is visible and `store.idle` is true, where idle means no outstanding pending taps, no flush task, and no flush timer. Returning to a tab or mini-app triggers one immediate refresh so backlogged energy and orders appear correctly.

Sequence protection matters because network responses are not strictly ordered. Each request increments `seq`; a response is applied only if `seq <= appliedSeq` is false. A later result updates `appliedSeq`, while an older result silently skips mutation. `withPending(state, skip)` overlays unacknowledged local taps onto fresh server state, skipping `skip` already-applied entries so a successful `/api/mine` response does not double-count drops it delivered.

```mermaid
flowchart TD
  Input["Tap event"] --> Player{"Has player?"}
  Player -- "No" --> DropOnly["Return empty outcome"]
  Player -- "Yes" --> Full{"Storage full?"}
  Full -- "Yes" --> Blocked["Return blocked"]
  Full -- "No" --> Overflow{"Pending equals backlog cap?"}
  Overflow -- "Yes" --> OverflowReturn["Return overflow"]
  Overflow -- "No" --> Mega{"Mega vein?"}
  Mega -- "Yes" --> ApplyMega["Apply credited drops, reduce tapsLeft"]
  Mega -- "No" --> Consume["Consume vein, roll yield, sync drill"]
  ApplyMega --> Enqueue["Push pending and scheduleFlush"]
  Consume --> Enqueue
  Enqueue --> Notify["setPlayer tap"]
  Notify --> Flush{"Flush timer already running?"}
  Flush -- "No" --> Timer["Set 1 second timeout"]
  Flush -- "Yes" --> Batch["Collect up to batchCap"]
  Timer --> Batch
  Batch --> Server["POST /api/mine"]
  Server --> Confirmed{"Acknowledged?"}
  Confirmed -- "Yes" --> Remove["Splice confirmed, reset batchCap"]
  Confirmed -- "No" --> Backoff["Reduce batchCap on 429"]
  Remove --> Next["Retry if pending remains"]
  Backoff --> Next
```

**Diagram sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)

### HTTP Helper and Live Stream

`api.ts` exports three members:

| Export | Behavior |
|---|---|
| `setToken(value)` | Stores a bearer token used for subsequent headers |
| `ApiError` | Wraps non-ok status and parsed JSON body, defaulting message to `data.error ?? \`http ${status}\`` |
| `request(method, path, body?)` | Sends JSON with optional `Authorization: Bearer <token>` |

`request()` records `sentAt` before `fetch` and `receivedAt` afterwards. `response.json().catch(() => ({}))` ensures a malformed body becomes `{}`, so `ApiError` can still report a status even when the body is unparsable. When the resolved data is an object containing a numeric `serverTime`, the request path synchronizes the global offset through `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)`.

`live.ts` connects to `wss` or `ws` on the current host under `/ws`. Messages are parsed inside a try block; invalid JSON returns early without replacing socket state or scheduling a reconnect. A `chipwar` message forwards to `onChipWar`, and every accepted message dispatches `novus:live` so screens, nav, and HUD can update reactively. Disconnect schedules reopen after 5 seconds unless `closed` is true. The teardown function returned by `connectLive(onChipWar)` sets `closed`, cancels the retry timeout, and closes the socket.

**Section sources**
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

### Clock, Settings, Assets, and Audio

#### Time Synchronization

`clock.ts` maintains a single signed offset. `syncServerTime(serverTime, clientTime)` ignores non-finite server timestamps. `syncServerTimeFromResponse(serverTime, sentAt, receivedAt)` estimates the midpoint between send and receive timestamps, giving a better approximation than treating arrival as server time. `serverNow()` is the value used by mining cooldowns, mega-vein expiry, auto-tap rates, and countdown formatting. Centralizing time prevents some timers from comparing `Date.now()` while others compare server-derived values.

#### Local Persistence

`settings.ts` serializes `sound`, `volume`, `haptics`, and `shake` under `novus-settings`. Reading validates each field and falls back to defaults on corrupt or partially written JSON. Writing wraps persistence in try/catch so in-memory preference changes still take effect in private browsing or sandboxed contexts. Reduced motion comes from `matchMedia('(prefers-reduced-motion: reduce)')` rather than stored preferences, so device-level accessibility settings override local ones and react to native switches without saving.

#### Asset Loading

`assets.ts` eagerly collects files matching `./assets/*.png` with `{ eager: true, query: '?inline' }` and maps each relative path segment to a key by stripping the `assets/` directory and `.png` extension. Icon strings embed an `<img>` tag with explicit width and height; missing keys produce empty strings, letting surrounding text remain readable when an art asset is absent.

#### Audio Hooks

`audio.ts` synthesizes tones rather than loading external sound files. Every exported sound respects `getSettings().sound` and `volume`, resumes a suspended `AudioContext` on first touch, slightly randomizes pitch for `tap`, and scales amplitude by volume. Tone envelopes ramp gain exponentially from `0.0001` to the target value over 10 ms and fade out at the envelope tail, which prevents audible click transients when a browser stops oscillators abruptly. Sound names include `tap`, `mega`, `blocked`, `ok`, `error`, `quota`, and `radar`; unknown names play a three-note triangle chord.

**Section sources**
- [clock.ts:1-20](../../../apps/client/src/clock.ts#L1-L20)
- [settings.ts:1-61](../../../apps/client/src/settings.ts#L1-L61)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)
- [audio.ts:1-70](../../../apps/client/src/audio.ts#L1-L70)

### Styling and Design Tokens

`styles.css` declares the entire design surface: background, panels, borders, text, success/warning/danger surfaces, typography variables, spacing, motion curves, border radii, glows, circuit SVG textures, dot grids, and UI components. The file documents that every color matches a value in `shared/src/palette.ts`; equality is enforced by `apps/client/test/design-system.test.ts`.

The design system test:

- Reads raw CSS.
- Walks TypeScript and HTML sources inside `apps/client/src` plus `index.html`.
- Extracts static and dynamic class families from markup.
- Verifies that every `UI_COLORS`, `ORE_HEX`, `LEVEL_HEX`, and `TERMINAL_HEX` token maps to the expected CSS custom property.
- Asserts no additional color literals leak outside `:root`.
- Asserts every CSS rule is referenced somewhere in production markup.

`fonts.css` embeds Inter and Tektur using data URIs so the prototype works offline and avoids cross-origin font-blocking in file-mode browsers. Both include Cyrillic subsets because the original prototype fonts lacked Russian glyphs.

Palette mapping flows one direction:

1. `shared/src/palette.ts` defines `UI_COLORS`, `TERMINAL_HEX`, `ORE_HEX`, and `LEVEL_HEX`.
2. `CSS_VARIABLES`, `TERMINAL_CSS_VARIABLES`, `ORE_CSS_VARIABLES`, and `LEVEL_CSS_VARIABLES` map each token name to a `--name` CSS variable.
3. `styles.css` declares those variables.
4. Canvas code converts hex values to RGB integers with palette helpers.
5. `FACTION_RGB` and `ORE_RGB` supply Phaser drawing colors.

**Section sources**
- [styles.css:1-200](../../../apps/client/src/styles.css#L1-L200)
- [fonts.css:1-48](../../../apps/client/src/styles/fonts.css#L1-L48)
- [palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)

## Architecture Overview

The application separates three concerns:

1. **Environment bridge** — `platform.ts` translates browser or SDK presence into a uniform `Platform` object.
2. **Session and data layer** — `api.ts` injects credentials and synchronized time, `store.ts` owns optimistic state, and `live.ts` adds long-lived streaming.
3. **Presentation layer** — Phaser draws procedural game elements, while pure DOM handles panels, tabs, screens, and feedback. Neither side mutates shared game state directly; both talk through `store`.

```mermaid
graph TB
  subgraph "Entry"
    M["main.ts"]
  end

  subgraph "Environment"
    P["platform.ts"]
    C["clock.ts"]
    S["settings.ts"]
    A["assets.ts"]
    AU["audio.ts"]
  end

  subgraph "Data"
    AP["api.ts"]
    ST["store.ts"]
    LV["live.ts"]
  end

  subgraph "Presentation"
    HU["hud.ts"]
    NV["nav.ts"]
    SC["screens.ts"]
    BS["baseScene.ts"]
    MI["MineScene.ts"]
    LA["layout.ts"]
  end

  M --> P
  M --> AP
  M --> ST
  M --> MI
  AP --> C
  ST --> AP
  ST --> C
  ST --> HU
  HU --> LA
  HU --> NV
  NV --> SC
  MI --> ST
  MI --> A
  MI --> AU
  MI --> S
  MI --> P
  BS --> SC
  LV --> NV
  P --> MI
```

## Detailed Component Analysis

### Bootstrap Sequence

| Step | Code Location | Effect |
|---|---|---|
| Import assets and styles | `main.ts` top | Loads `fonts.css` and `styles.css` |
| Resolve platform | `platform.detect()` | Produces `tg`, `vk`, or `dev` capability object |
| Call `platform.ready()` | top-level expression | Expands Telegram, leaves other environments unchanged |
| Build auth payload | `boot()` | Collects platform kind, initData, vkParams, devUid |
| Authenticate | `api.request('POST', '/api/auth', payload)` | Returns token and player or faction-required error |
| Show error screen | `boot()` | Renders reloadable error card for unexpected failures |
| Show faction chooser | `boot()` | Lists factions and their weapons, enables confirmation on selection |
| Enter session | `enter(data)` | Sets bearer token, hydrates store, awaits `/api/state` |
| Start game | `startGame()` | Creates HUD, subscribes, picks WebGL/Canvas, mounts MineScene |
| Schedule refresh | `startGame()` | Polls `/api/state` every 3 seconds while idle |
| Connect live stream | `connectLive(...)` | Opens WebSocket, updates chip-war and faction data |

**Section sources**
- [main.ts:1-170](../../../apps/client/src/main.ts#L1-L170)

### Store Lifecycle and Batch Behavior

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Buffering : "tap()"
  Buffering --> Flushing : "1 second timeout"
  Flushing --> Buffering : "more pending taps arrive"
  Flushing --> Idle : "acknowledged by server"
  Flushing --> Retry : "network error or 429"
  Retry --> Flushing : "2 second retry"
```

**Diagram sources**
- [store.ts:150-300](../../../apps/client/src/store.ts#L150-L300)

Important ordering guarantees:

1. `tap()` mutates the displayed `player` immediately for responsiveness.
2. The same tap is added to `pending` for batching.
3. The next `store.run(...)` awaits flush of all pending items before posting the screen action.
4. `flush()` is wrapped in `enqueue(...)`, so simultaneous network writes cannot interleave.
5. `requestNow(...)` compares `seq` against `appliedSeq` so late replies are discarded.
6. Server `droplift` from `/api/mine` becomes the authoritative recent drop list after success.

**Section sources**
- [store.ts:1-300](../../../apps/client/src/store.ts#L1-L300)

### Canvas Text and Visual Consistency

Crisp canvas output depends on four decisions working together:

1. Phaser created with `pixelArt: true` disables bilinear interpolation.
2. `MineScene.drawAsteroid()` uses `Math.round(radius * 2)` and `setDisplaySize(size, size)` so the whole texture snaps to exact pixels.
3. HUD text lives in DOM HTML, where normal font rules keep icons sharp even though canvas content follows different scaling logic.
4. `baseScene.ts` avoids CSS variables inside canvas draws and instead passes precomputed RGB strings produced by palette helpers.

If text blurs despite `pixelArt`, inspect whether canvas transforms place drawing coordinates between integer pixel boundaries. Vector graphics commands behave better than stretched low-resolution images at fractional zoom.

**Section sources**
- [MineScene.ts:201-260](../../../apps/client/src/scenes/MineScene.ts#L201-L260)
- [baseScene.ts:1-150](../../../apps/client/src/ui/baseScene.ts#L1-L150)
- [palette.ts:110-160](../../../shared/src/palette.ts#L110-L160)

### Socket Disconnection Handling

WebSocket handling isolates retry state from socket state using three local variables:

- `closed`: prevents reopening after teardown.
- `retry`: holds the reconnect timeout so closing a previous attempt cancels pending retries.
- `socket`: replaced on reconnect.

The close handler schedules reopen after 5 seconds only when not intentionally closed. Parse errors inside the message handler return early without replacing the socket, so a malformed packet cannot crash the connection loop. Consumers should rely on `LIVE_EVENT` rather than inspecting internal socket state.

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)

## Dependency Analysis

| Module | Depends On | Reason |
|---|---|---|
| `main.ts` | `platform`, `api`, `clock`, `live`, `MineScene`, `store`, `hud`, `nav` | Boot, authentication, startup |
| `store.ts` | `@novus/shared`, `api`, `clock` | Optimistic mutation, requests, time |
| `api.ts` | `clock` | Time synchronization |
| `MineScene.ts` | `phaser`, `@novus/shared`, `assets`, `audio`, `clock`, `platform`, `settings`, `store`, `layout` | Rendering and input |
| `baseScene.ts` | `@novus/shared`, `settings` | Static scene drawing and reduced motion |
| `hud.ts` | `@novus/shared`, `assets`, `audio`, `clock`, `store`, `format`, `layout`, `toast` | Status row and action buttons |
| `nav.ts` | `assets`, `live`, `store`, `format`, `screens`, `tabs`, `toast` | Tab selection and screen routing |
| `screens.ts` | `@novus/shared`, `api`, `assets`, `audio`, `clock`, `settings`, `store`, `format`, `baseScene`, `tabs`, `toast` | Complex screen layouts |
| `layout.ts` | `document`, `window` | Measure HUD rows for Phaser |
| `platform.ts` | `window.Telegram` | Runtime detection |
| `settings.ts` | `localStorage`, `window.matchMedia` | Persisted controls and accessibility |
| `live.ts` | `WebSocket`, `document` | Streaming channel |
| `audio.ts` | `settings` | Oscillator playback |

There is no circular import between `store.ts` and `api.ts` because `store` only calls `request` and never re-imports module-level state back through `api`. The only bidirectional dependency is the reactive relationship: UI modules subscribe to `store`, and `store` never subscribes to UI modules.

```mermaid
graph LR
  MAIN["main.ts"] --> PLATFORM["platform.ts"]
  MAIN --> STORE["store.ts"]
  MAIN --> HUD["hud.ts"]
  MAIN --> NAV["nav.ts"]
  MAIN --> MINE["MineScene.ts"]
  STORE --> API["api.ts"]
  STORE --> CLOCK["clock.ts"]
  MINE --> STORE
  MINE --> ASSETS["assets.ts"]
  MINE --> AUDIO["audio.ts"]
  MINE --> SETTINGS["settings.ts"]
  HUD --> FORMAT["format.ts"]
  HUD --> TOAST["toast.ts"]
  HUD --> LAYOUT["layout.ts"]
  NAV --> SCREENS["screens.ts"]
  NAV --> TABS["tabs.ts"]
  NAV --> LIVE["live.ts"]
  API --> CLOCK
  LIVE --> NAV
  PALETTE["palette.ts"] --> CSS["styles.css"]
  PALETTE --> MINE
  PALETTE --> BASE["baseScene.ts"]
```

## Performance Considerations

1. **Avoid excessive store subscriptions.** Every subscriber runs synchronously. The HUD is one subscriber, but individual screen builders may need throttling. Prefer `store.subscribe(...)` around a single expensive layout caller, especially when the same source could trigger many rapid refreshes.

2. **Keep tap batching tight.** `flush()` uses `Math.min(pending.length, batchCap)`. If server limits tighten rapidly, repeated small batches create more WebSocket traffic than one properly sized batch. Let `batchCap` shrink naturally on `429` rather than artificially forcing an aggressive flush.

3. **Reuse Canvas textures.** MineScene creates the backdrop canvas texture once and resizes it on subsequent layout calls. Destroy and recreate only when the element geometry genuinely changes.

4. **Prefer `store.run(...)` over direct `POST` for stateful screens.** Direct requests bypass pending tap flushing, risking server-side stock or energy checks running against stale local balances.

5. **Respect `prefersReduced-motion`.** Camera shake and heavy tweens can harm low-power devices. MineScene already gates shake; extend similar checks to new animations.

6. **Do not block layout with synchronous work.** `publishFreeArea` ignores changes smaller than 1px, saving DOM measurement and CustomEvent dispatch work when style calculations did not actually change.

7. **Watch the 4000 KB chunk warning.** Vite config raises `chunkSizeWarningLimit` for a large single-file bundle. Add new scenes or heavy asset manifests carefully so the final packaged output does not exceed platform memory budgets.

## Troubleshooting Guide

### CORS Errors When the Client Is Not Served From the Same Origin

Symptoms:

- `POST /api/auth` fails with a network or CORS rejection.
- Development proxy logs are not reached.
- Production client hosted on a CDN cannot reach the API origin.

Checks:

- Confirm the request path reaches the configured proxy. In development, `vite.config.ts` proxies `/api` to `http://localhost:3000` and `/ws` with `ws: true`.
- Confirm the deployed client resolves relative paths from `base: './'`. Single-file mode preserves asset URLs inside the bundled document.
- Verify the server sets `Access-Control-Allow-Origin`, credentials, and allowed methods for the deployed frontend domain. Bearer-token authorization headers are automatically included by `api.ts`, so CORS must allow `Authorization` unless the proxy strips them.
- Test from the exact deployment origin, not localhost, because cookies and storage policies differ.

If `fetch(path)` is called with an absolute server URL from a different origin, add proper CORS headers on the server or route everything through a backend-origin proxy that shares the client's origin.

**Section sources**
- [vite.config.ts:1-9](../../../apps/client/vite.config.ts#L1-L9)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)

### Canvas Text Blurring Without Proper Pixel Art

Symptoms:

- Asteroid texture shows jagged bands at non-integer scale.
- Small HUD text drawn on canvas looks blurry while DOM text is sharp.
- Retina-style zoom makes vector edges fuzzy.

Causes and fixes:

- Ensure Phaser initialization includes `pixelArt: true`. The current bootstrap already sets it.
- Avoid setting image display dimensions to fractional values. `MineScene` rounds radius twice when loading the asteroid asset.
- Keep DOM icons separate from canvas assets. `assets.ts` generates `<img>` tags with explicit width and height for crisp DOM icons.
- Do not rotate or scale Phaser containers by values that land between pixels unless intentional anti-aliasing is desired.

**Section sources**
- [main.ts:30-80](../../../apps/client/src/main.ts#L30-L80)
- [MineScene.ts:201-260](../../../apps/client/src/scenes/MineScene.ts#L201-L260)
- [assets.ts:1-14](../../../apps/client/src/assets.ts#L1-L14)

### Store Subscriptions Firing Excessively

Symptoms:

- A screen performs heavy DOM mutations every few hundred milliseconds.
- Chip-war countdown flickers or unrelated tabs redraw when only HUD state changed.
- Animation performance drops when switching screens.

Root causes:

- A subscriber performs expensive work synchronously inside `setPlayer`.
- Multiple layers subscribe to the same high-frequency store mutation without checking `source`.
- Nav or HUD re-renders screens during background refresh.

Fixes:

- Inspect `StateSource` and filter expensive handlers to `refresh`, `flush`, `action`, or `screen`.
- Remember that HUD intentionally subscribes to every state change because it represents light DOM fragments.
- Screen rendering uses a render sequence guard internally and debounces unnecessary re-invocations while a microtask refresh is scheduled.
- Use `store.run(...)` rather than manual fetch+mutation when a screen action must wait for pending taps.

**Section sources**
- [store.ts:60-149](../../../apps/client/src/store.ts#L60-L149)
- [store.ts:260-300](../../../apps/client/src/store.ts#L260-L300)
- [nav.ts:35-63](../../../apps/client/src/ui/nav.ts#L35-L63)

### Socket Disconnect Handling

Symptoms:

- Chip-war countdown stops refreshing.
- Faction pot or ranking stays stale after switching tabs.
- A network drop leaves the app frozen instead of reconnecting.

Behavior:

- `connectLive(...)` automatically retries after 5 seconds.
- Closing the returned teardown function cancels retries and closes the socket.
- Malformed messages are ignored without breaking the connection.
- The chip-war callback is invoked for every incoming `chipwar` message, while generic screen updates propagate through `novus:live`.

Diagnostics:

- Open browser networking tools and watch for `/ws`. Confirm scheme switches from `ws` to `wss` when served over HTTPS.
- Check whether the app is still mounted when disconnect occurs. Detached DOM nodes do not guarantee cleanup elsewhere, so components managing independent sockets should store and call the teardown function.
- If reconnection appears stuck, confirm the server accepts WebSocket upgrades from the deployed frontend origin.

**Section sources**
- [live.ts:1-43](../../../apps/client/src/live.ts#L1-L43)
- [main.ts:90-115](../../../apps/client/src/main.ts#L90-L115)

### Auth Failure and Faction Chooser Problems

Symptoms:

- Page shows "Не удалось войти" repeatedly.
- Faction confirmation does nothing.
- After losing network, sessions do not recover.

Behavior:

- Non-faction errors replace `#ui` with a simple error screen containing a reload button.
- Only the literal message `'faction required'` opens the faction chooser.
- Confirmation is disabled until exactly one faction button is pressed, and pressing it again toggles `aria-pressed` across buttons.
- Successful auth persists the token for all later requests, including `/api/state`, `/api/radar`, `/api/mine`, and screen endpoints.

Diagnostics:

- Inspect `ApiError.status` and `data.error` for human-readable translation through `errorText(...)`.
- If login hangs, verify `POST /api/auth` matches the expected payload structure and that the server accepts `platform`, `initData`, `vkParams`, and optional `faction`.

**Section sources**
- [main.ts:100-170](../../../apps/client/src/main.ts#L100-L170)
- [api.ts:1-30](../../../apps/client/src/api.ts#L1-L30)
- [format.ts:46-68](../../../apps/client/src/ui/format.ts#L46-L68)

## Quick Walkthrough: Adding a Screen and Its Tab Button

This walkthrough assumes a plain tab screen. For screens with heavy canvas rendering, follow the additional steps in the Base Screen subsection.

### Step 1: Add the Tab Declaration

Edit `apps/client/src/ui/tabs.ts` and append a new entry to `TABS`:

1. Choose a stable lowercase `id`.
2. Give a localized `label`.
3. Add any lookup constants the screen will consume.
4. Run the design system test so markup classes and palette tokens remain validated.

`TabId` derives from `(typeof TABS)[number]['id'] | 'desant'`, so the union expands automatically.

**Section sources**
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)

### Step 2: Add Markup Classes to Styles

Create required CSS selectors in `apps/client/src/styles.css`. Keep colors under the `:root` token list and reuse existing component primitives such as `c-panel` and `c-btn` wherever possible. Do not introduce new hard-coded hex literals unless they correspond to a new token in `shared/src/palette.ts`.

When adding a new color, create it in `palette.ts`, register its CSS variable mapping, declare the corresponding `--name` in `styles.css`, and update related tests.

**Section sources**
- [styles.css:1-200](../../../apps/client/src/styles.css#L1-L200)
- [palette.ts:1-160](../../../shared/src/palette.ts#L1-L160)

### Step 3: Implement the Screen Builder

Add a builder function inside `apps/client/src/ui/screens.ts`. Recommended contract:

| Aspect | Recommendation |
|---|---|
| Entry | Read state from `store.player` and the `extra` screen data field |
| Mutations | Call `store.run(...)` instead of issuing manual `fetch` |
| Errors | Route failures through `showToast(errorText(error))` |
| Formatting | Use `format.ts` helpers rather than inline number/date formatting |
| Icons | Use `icon(key, size)` from `assets.ts` |
| Labels | Use `tabs.ts` lookup maps, not duplicated strings |

Each screen receives screen data supporting faction rankings, deposit state, base tabs, selected building, chip-war metadata, token, rank, multi-game links, and gap text. Extend `ScreenData` when a screen needs fresh server fields beyond `PlayerState`.

**Section sources**
- [screens.ts:1-120](../../../apps/client/src/ui/screens.ts#L1-L120)

### Step 4: Render the Screen From the Navigation Layer

Update the tab-switch case so the panel calls the new screen builder. Keep the error path inside `void renderScreen(...).catch(...)`, because navigation should show a toast rather than crash the tab bar.

If the screen is expensive, prefer lazy invocation inside `open(...)`. The existing pattern already rejects promise rejections gracefully.

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)

### Step 5: Wire the Tab Button

`mountScreens` already maps `TABS` to buttons. No DOM wiring is necessary for the tab itself. Extra buttons inside your screen can emit a `novus:open` event to switch screens from arbitrary UI locations, such as HUD or deep screen actions.

For `desant`, the navigation layer treats it specially because it highlights `profile` rather than becoming its own bottom tab. If you add a permanent bottom tab, omit that conditional override.

**Section sources**
- [nav.ts:1-63](../../../apps/client/src/ui/nav.ts#L1-L63)
- [tabs.ts:1-34](../../../apps/client/src/ui/tabs.ts#L1-L34)

### Step 6: Handle Refresh Sources Carefully

If the screen shows data that changes independently of direct taps, subscribe defensively:

1. Filter on `source === 'refresh' || source === 'flush'` when background pull affects displayed numbers.
2. Guard against re-entry with a flag or `queueMicrotask` debounce.
3. Respect active focus so dropdown overlays are not unexpectedly refreshed behind user input.
4. Never mutate `store.player` directly except through store helpers; hydration and merge logic belongs in the store.

**Section sources**
- [nav.ts:35-63](../../../apps/client/src/ui/nav.ts#L35-L63)
- [store.ts:1-149](../../../apps/client/src/store.ts#L1-L149)

## Conclusion

The `@novus/client` layer is organized into three cooperating subsystems: environment detection, request-backed optimistic state, and a dual-layer presentation system. Phaser renders gameplay directly to Canvas while the DOM layer manages the terminal-shell interface. Rather than choosing between frameworks, the code integrates them by publishing free layout bounds from DOM to Phaser and broadcasting store changes to both HUD and active screens.

The most valuable architectural contracts are narrow and explicit:

- `main.ts` decides when to authenticate, choose a faction, hydrate state, and start the game.
- `store.ts` guarantees that displayed taps appear instantly, that batches are bounded, and that stale responses never overwrite newer state.
- `api.ts` centralizes bearer tokens and clock sync.
- `live.ts` offers reconnect-safe streaming through one well-named custom event.
- `platform.ts` hides SDK differences behind `ready()` and `haptic()`.
- `palette.ts` is the sole truth for colors, and the design system test enforces that decision.

Following these boundaries keeps the interactive parts responsive without turning the client into a full state owner. Adding new screens usually requires only a tab declaration, styles, a builder, and safe navigation wiring; changing colors or behaviors outside `shared/src` breaks consistency checks before reaching production.