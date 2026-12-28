---
title: "Project Overview & Goals"
source: qoder-repowiki
slug: "project-overview"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Project Overview & Goals

<cite>
**Referenced Files in This Document**
- [DESIGN.md](../../DESIGN.md)
- [package.json](../../package.json)
- [apps/client/package.json](../../apps/client/package.json)
- [apps/server/package.json](../../apps/server/package.json)
- [shared/src/index.ts](../../shared/src/index.ts)
- [docs/players/README.md](../../docs/players/README.md)
- [deliverables/novus9-ui-scifi-terminal/prototype/index.html](../../deliverables/novus9-ui-scifi-terminal/prototype/index.html)
- [ui-prototype/index.html](../../ui-prototype/index.html)
- [mirofish/novus9-launch/seed.json](../../mirofish/novus9-launch/seed.json)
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

Novus-9 is a portrait (9:16) idle mining mini-application built around a vertical screen, a compact tap-and-mining core, and an asynchronous simulation that keeps running while the player is away. The client is a Vite project using Phaser 3 for the canvas-based mine visualization and DOM-driven HUD panels; the server is an Express application backed by better-sqlite3 with WebSocket support for live state and faction competition; and `shared` contains a pure TypeScript simulation library reused by both sides.

The player’s loop is simple to describe but deep enough to sustain daily play: tap ores on veins, fill the quota, install drills through the teleport, upgrade the base, deploy enhancers into drills, participate in orders, contribute to a faction pot, and accumulate seasonal reward points. Ore comes in five levels — red, blue, green, black, and rare — and three competing factions share a global pot. At season end, a signed desant token can be handed off to a second game representing a planetary landing.

```mermaid
flowchart TD
    Player["Player taps<br/>on asteroid vein"] --> Client["Vite + Phaser<br/>client"]
    Client --> Server["Express + SQLite server"]
    Server --> Shared["Shared simulation rules"]
    Shared --> Database[("SQLite database")]
    Server --> GameLoop["Season ticks,<br/>daily counters,<br/>chip-war results"]
    GameLoop --> Client
    Client --> Desant["Desant token<br/>handed to next game"]
```

This document orients new readers before they enter subsystems. It explains purpose, audience, platform targets, visual language, deliverables boundaries, shared vocabulary, and the high-level monorepo map. Implementation details and API references belong to later documentation areas.

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [docs/players/README.md:1-45](../../docs/players/README.md#L1-L45)

## Project Structure

The repository is organized as a small monorepo with clear layer separation rather than feature nesting. Every major responsibility has its own directory:

| Directory | Responsibility | Status |
|---|---|---|
| `apps/client` | Vite + Phaser client, scenes, HUD screens, store, API bridge | Implemented production code |
| `apps/server` | Express endpoints, authentication, seasons, chip-wars, desant bridge, rate limits, SQLite persistence | Implemented production code |
| `shared` | Pure simulation types, palette, RNG, mining, base, drill, enhancer, veins, processor, commands, timers, daily logic | Shared library used by both clients and tests |
| `art` | Procedural asset requests, models, recolor script, and prompts for AI-generated content | Reference and build-time pipeline |
| `docs` | Player guide, GDD notes, superpowers plans/specs, wiki architecture and API reference | Authoritative design and technical reference |
| `deliverables` | Frozen prototype snapshots, capture scripts, and milestone releases such as `last`, `novus9-ui-2026-12-20`, and `novus9-ui-scifi-terminal` | Archival output, not runtime code |
| `ui-prototype` | Pre-release interactive UI concepts including combat, economy, and social screens | Exploration and UX reference, not current product source |
| `ui-prototype-current` | Current React/Vite preview of UI components | Experimental frontend preview |
| `.agents/skills` | Per-skill SKILL.md metadata, references, scripts, and agents for automated workflows | Developer automation and workflow scaffolding |
| `mirofish/novus9-launch` | Launch packaging configuration, manifest, seed data, and simulation requirements | Distribution and seeding support |
| `scripts` | Repository tooling, including wiki export utilities | Maintenance tooling |

```mermaid
graph TB
    Root["Repository root"]
    Root --> Apps["apps/<br/>client, server"]
    Root --> Shared["shared"]
    Root --> Docs["docs"]
    Root --> Art["art"]
    Root --> Deliverables["deliverables"]
    Root --> UiPrototype["ui-prototype"]
    Root --> Current["ui-prototype-current"]
    Root --> Skills[".agents/skills"]
    Root --> Launch["mirofish/novus9-launch"]
    Root --> Scripts["scripts"]
    Apps --> Client["Phaser 3 client"]
    Apps --> Server["Express server"]
    Shared --> Sim["Mining, base,<br/>veins, processors,<br/>commands, daily, timers"]
    Deliverables --> Frozen["Frozen UI snapshots"]
    UiPrototype --> Concept["Exploration UI"]
```

### Delivered versus aspirational

What is implemented lives under `apps` and `shared`, plus the documentation and art pipelines referenced by those applications. What should be treated as historical, exploratory, or frozen evidence includes:

- **Frozen milestones** under `deliverables/last`, `deliverables/novus9-ui-2026-12-20`, and `deliverables/novus9-ui-scifi-terminal`. These are presentation artifacts and captured prototypes used to agree on look, layout, and interaction before implementation.
- **UI prototypes** under `ui-prototype`, which explore combat, inventory, shop, battle pass, friends, chat, clan, leaderboards, and profile screens. They are useful context for user flows but should not be assumed present in the shipped game unless documented elsewhere.
- **Current preview work** under `ui-prototype-current`, a separate React and Tailwind experiment rather than the Phaser client currently shipped through `apps/client`.
- **Launch packaging** under `mirofish/novus9-launch`, which defines manifest and seed configuration used when distributing or launching packaged builds.
- **Agent skill metadata** under `.agents/skills`, where each folder documents reusable knowledge about engines, patterns, and tools. Some skills are directly relevant to Novus-9, especially Phaser, game visuals, audio, gameplay loops, testing, and documentation templates.

The important boundary rule is practical: if it exists in `apps` or `shared` and is linked from the build graph or API documentation, it is part of the shipped system. If it lives only in prototypes, deliverables, experimental previews, or agent folders, treat it as reference or planning material until integration changes are recorded in the code and documentation.

**Section sources**
- [deliverables/novus9-ui-scifi-terminal/prototype/index.html:1-34](../../deliverables/novus9-ui-scifi-terminal/prototype/index.html#L1-L34)
- [ui-prototype/index.html:1-1](../../ui-prototype/index.html#L1-L1)
- [mirofish/novus9-launch/seed.json:1-1](../../mirofish/novus9-launch/seed.json#L1-L1)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)

## Core Components

Novus-9 splits cleanly into three layers. Understanding these layers first makes every subsystem easier to reason about.

| Layer | Primary files and modules | Role |
|---|---|---|
| Client | `apps/client` | Renders the mine scene, manages the HUD, navigation, tabs, store, settings, audio, clock, API calls, and platform bridge |
| Server | `apps/server` | Owns persistence, authentication, seasons, chip-wars, desant bridge, factions, weekly/daily pacing, WebSocket sync, and security limits |
| Simulation | `shared` | Holds immutable-ish simulation logic for state, veins, mining, base facilities, drills, enhancers, processors, timers, daily counters, megavein events, commands, palette, RNG, and types |

The public surface of the shared simulation is exported from `shared/src/index.ts`. That module re-exports simulation state, mining behavior, base upgrades, enhancers, commands, megavein logic, vein generation, timers, daily accounting, and the processor. Because the simulation library is pure, both the server and any future client or test harness can reproduce the same outcomes from the same inputs.

```mermaid
graph TB
    subgraph "Client"
        C1["Phaser mine scene"]
        C2[\"HUD screens\"]
        C3[\"Store and settings\"]
        C4[\"API and WebSocket bridge\"]
    end
    subgraph \"Server\"
        S1[\"Express routes\"]
        S2[\"Authentication\"]
        S3[\"Season and pacing\"]
        S4[\"Chip-war engine\"]
        S5[\"Desant bridge\"]
        S6[\"WebSocket broadcast\"]
    end
    subgraph \"Shared simulation\"
        M[\"Mega event and miner\"]
        B[\"Base and buildings\"]
        D[\"Drill slots and enhancers\"]
        V[\"Veins\"]
        P[\"Processor\"]
        T[\"Timers and daily counter\"]
    end
    C1 --> S1
    C2 --> S1
    C4 --> S6
    S1 --> M
    S1 --> B
    S1 --> D
    S1 --> V
    S1 --> P
    S1 --> T
    M --> S6
    S6 --> C4
```

### What counts as implemented

From the package manifests, shared exports, and deliverable structure, the implemented system includes:

- A vertically framed Vite build targeting web-first deployment platforms.
- A Phaser-driven mine visualization layered over DOM-based HUD screens.
- Base facilities that accept upgrades and connect to the ore processor.
- Drill slots and enhancer management connected to mining output.
- Vein discovery, quota accumulation, and mining simulation logic.
- Daily reset behavior and timed constructions.
- Faction contribution accounting and competitive chip-war events.
- Seasonal structure with timing and results.
- A desant token bridge intended for handoff to a second game.
- Authentication, SQLite persistence, WebSocket updates, and request limiting.
- Tests for the shared simulation, server state transitions, authentication, commands, mining pacing, and seasons.

### What counts as aspirational or exploratory

- Full combat, battle pass, shop currency packs, friend systems, clans, chat, and leaderboard interactions defined by `ui-prototype` remain UX exploration unless explicitly integrated into `apps/client`.
- Prototype HTML assets under `deliverables` demonstrate accepted layouts and terminology but are archives.
- The exact release target names for VK Mini Apps and Telegram WebApp should be verified against build and launch manifests rather than assuming that every prototype capability ships identically.
- Future expansions should be recorded as integration changes in code and documentation before being treated as part of the shipped experience.

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [docs/players/README.md:1-45](../../docs/players/README.md#L1-L45)

## Architecture Overview

Novus-9 follows a familiar client-server split wrapped around one stable center: the shared simulation. The server is authoritative for owned state, money, progress, competition, and persistence. The client owns presentation, input, local storage behavior, and optimistic display. The shared library removes ambiguity by defining how a command changes simulated state without depending on HTTP, databases, or browser APIs.

```mermaid
sequenceDiagram
    participant Player as "Player"
    participant Client as "Phaser + DOM Client"
    participant Api as "Express API"
    participant Share as "Shared Simulation"
    participant Db as "SQLite"
    participant Ws as "WebSocket"

    Player->>Client: "Tap ore on vein"
    Client->>Api: "Submit action"
    Api->>Share: "Validate and apply command"
    Share-->>Api: "New deterministic state"
    Api->>Db: "Persist ownership and resources"
    Api->>Ws: "Broadcast state update"
    Ws-->>Client: "Updated mining, quota, and season data"
    Client-->>Player: "Mine animation, updated HUD"
```

The desant handoff is conceptually a bridge at the edge of the game. After seasonal competition resolves, the server produces a signed token describing outcome and identity context, and a client-facing endpoint exposes it so another application — a planetary landing simulation — can verify and consume it. This creates a cross-game continuity moment without turning Novus-9 into a general blockchain or identity provider.

```mermaid
flowchart LR
    Season["Season result"] --> Server["Server validation"]
    Server --> Token["Signed desant token"]
    Token --> Bridge["HTTP bridge endpoint"]
    Bridge --> NextGame["Planetary landing game"]
    NextGame --> Verify["Verify signature<br/>and record result"]
```

Platform delivery is described in terms of VK Mini Apps and Telegram WebApp. Both are web-like surfaces, which matches the Vite-based client and HTTPS-deployed server. Packaging detail is held near launch metadata, while production deployment and environment setup belong to build and infrastructure documentation.

**Section sources**
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [deliverables/novus9-ui-scifi-terminal/prototype/index.html:1-34](../../deliverables/novus9-ui-scifi-terminal/prototype/index.html#L1-L34)

## Detailed Component Analysis

### Purpose and Audience

Novus-9 serves three audiences:

| Audience | What they need | Where to look |
|---|---|---|
| Players | A clear daily loop, readable screens, and reliable idle progression | `docs/players/README.md` and in-game HUD panels |
| Operators | Server startup, environment, security limits, database file location, logs, and restart behavior | Server package scripts, persistence documentation, and runtime tests |
| Developers | Clean entry points, shared simulation contracts, tests, and integration boundaries | `shared`, `apps/client`, `apps/server`, `docs/wiki`, `vitest.config.ts` |

For players, the loop begins on the mine screen. Tap veins to earn ore, meet color quotas, discover new veins, install drills, upgrade buildings, process ore, equip enhancers, complete daily orders, and collect faction contributions toward seasonal points. Progress remains visible because days, energy, and offline processing are modeled deterministically.

For operators, the main concerns are service health, authentication errors, SQLite lock or migration problems, WebSocket connection failures, rate-limit triggers, and season resets. The server’s package scripts show development and start commands, and the server tests demonstrate the expected call paths.

For developers, the most valuable contract is `shared/src/index.ts`: it tells you exactly which simulation modules are considered public. Anything imported from there should survive across the client, server, and test boundary without needing server-only modules.

### Visual Language: Sci-Fi Terminal

The visual language is called “Sci-Fi Terminal” in the design document. Its essence is dark obsidian backgrounds, metallic surfaces, cyan for actionable items, gold-toned accents for currency or premium signals, and arcanic purple for rare elements. Typography favors Tektur for headings and Inter for body text. Spacing, rounded corners, component classes, and motion durations are documented alongside hex tokens.

The design document also states the source-of-truth policy clearly: the shared palette belongs to `shared/src/palette.ts`, styles belong to `apps/client/src/styles.css`, and visual equality between CSS and palette values is validated by `apps/client/test/design-system.test.ts`. Figma or external token exports are absent; the code holds authority. This reduces confusion because designers and engineers no longer argue about whether a shade came from a sketch file or the compiled bundle.

```mermaid
flowchart LR
    Palette["shared palette constants"] --> Css["Client CSS tokens"]
    Css --> Canvas["Phaser canvas colors"]
    Css --> Hud["DOM overlay panels"]
    Test["Design system test"] --> Palette
    Test --> Css
```

The sci-fi terminal style is preserved in archived deliverables such as `deliverables/novus9-ui-scifi-terminal/prototype/index.html`, where the prototype declares fonts, tokens, component styles, game canvas, and DOM UI layer. That HTML is documentation of the approved visual direction, not runtime source.

### Core Vocabulary

The following terms are the vocabulary of the codebase and should be used consistently in conversation, PR descriptions, tickets, and documentation.

| Term | Meaning | Where it appears conceptually |
|---|---|---|
| Tap | Player interaction that deposits ore into the quota and storage during manual mining | MineScene and mining simulation modules |
| Vein | A clickable ore resource with limited taps, level, and color | `shared/src/sim/veins.ts` and related shared tests |
| Drill | Building extracted from a vein and installed through the teleport after paying energy and waiting | Base facilities and upgrade flow |
| Enhancer | Module equipped into a drill slot that modifies mining yield, capacity, or efficiency | Enhancer tables and commands |
| Command | A validated game action consumed by the shared simulation | `shared/src/sim/commands.ts` |
| Chip-war | Competitive faction activity producing outcomes, points, and pot effects | Server-side chip-war module and faction accounting |
| Megavein | A special event vein with elevated rewards and constraints | Megavein module and seasonal pacing |
| Faction | One of crystal, vortex, or shadow, contributing toward a shared seasonal pot | Factions and season modules |
| Season | A bounded period containing contracts, chip-war rounds, pot accounting, and a final reward result | Season lifecycle and tick logic |
| Base | Player-owned storage, reactor, comm station, and teleport facilities | Base upgrade model |
| Desant | A signed token handed off to a second game after season resolution | Desant bridge and distribution spec |

These terms keep discussions precise. For example, asking whether a vein refill is a tap, vein refresh, drill output, or megavein event requires this vocabulary. Similarly, distinguishing a faction contribution from a personal stash prevents mistakes in balance analysis.

**Section sources**
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [DESIGN.md:1-15](../../DESIGN.md#L1-L15)
- [docs/players/README.md:1-45](../../docs/players/README.md#L1-L45)

### Scope Boundaries

Scope should be stated explicitly when adding features.

Implemented scope includes mining progression, ore levels, base upgrades, drills, enhancers, processing, quotas, daily reset, seasons, chip-war competition, server-side persistence, authentication, WebSocket updates, desant bridging, and design-token consistency testing.

Out of scope for the shipped system are unlinked prototype screens such as full combat flow, clan membership management, real-time chat, currency-pack storefronts, and friend leaderboards, unless their implementation is added under `apps/client` and covered by tests. Placeholder animations, speculative economy hooks, and agent-assisted asset suggestions also count as potential expansion unless committed through normal code reviews.

Boundary questions have simple answers:

- Does the rule change simulate differently? Update or add tests under `shared/test`.
- Does the client display different behavior? Update the matching screen or HUD module under `apps/client`.
- Does ownership, persistence, or competition change? Update the server and its tests under `apps/server`.
- Is it purely presentation or archival? Keep it under `art`, `ui-prototype`, `deliverables`, or docs until integration occurs.

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [DESIGN.md:15-30](../../DESIGN.md#L15-L30)

### High-Level Monorepo Map

Use this map when deciding where to look or where to place a change:

```mermaid
graph TB
    Root["Novus-9 Monorepo"]
    Root --> Client["@novus/client"]
    Root --> Server["@novus/server"]
    Root --> Shared["@novus/shared"]
    Root --> Docs["Design, gameplay, architecture docs"]
    Root --> Art["Procedural asset definitions and scripts"]
    Root --> Deliverables["Frozen prototype snapshots"]
    Root --> UiProto["Pre-release UI prototypes"]
    Root --> Launch["Packaging manifest and seed"]

    Shared -- "imported by" --> Client
    Shared -- "imported by" --> Server
    Client -- "renders" --> Docs["Player guides and UI wiki"]
    Server -- "operates" --> Deliverables["Frozen milestones for comparison"]
    Launch -- "packages" --> Client
    Art -- "feeds" --> Client
```

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)
- [deliverables/novus9-ui-scifi-terminal/prototype/index.html:1-34](../../deliverables/novus9-ui-scifi-terminal/prototype/index.html#L1-L34)
- [docs/players/README.md:1-45](../../docs/players/README.md#L1-L45)

## Dependency Analysis

At the application level, the dependency graph is intentionally narrow:

- `@novus/client` depends on `@novus/shared` and Phaser.
- `@novus/server` depends on `@novus/shared`, Express, better-sqlite3, and ws.
- Neither client nor server depends on the other directly; communication happens through HTTP and WebSocket.
- The shared library should not depend on Express, WebSocket, SQLite, Phaser, or browser globals. Its only responsibilities are simulation data, algorithms, palette, RNG, and type contracts.

```mermaid
graph TB
    Client["@novus/client"]
    Server["@novus/server"]
    Shared["@novus/shared"]
    Phaser["Phaser framework"]
    Express["Express framework"]
    Sqlite["better-sqlite3"]
    Ws["ws WebSocket library"]

    Client --> Shared
    Client --> Phaser
    Server --> Shared
    Server --> Express
    Server --> Sqlite
    Server --> Ws
    Shared -.->|"no reverse dependency"| Client
    Shared -.->|"no reverse dependency"| Server
```

External distributions such as VK Mini Apps and Telegram WebApp expect a static web client and an HTTPS-capable backend. Package scripts point toward conventional development and build paths rather than custom packaging engines, so platform submission work should attach to existing builds instead of replacing them.

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)

## Performance Considerations

Novus-9 is an idle game, so performance priorities differ from fast-action titles. The client must render quickly on small phones inside constrained browsers, while the server must safely compute long-running time deltas without blocking request handling.

Key considerations include:

- Keep DOM overlay operations minimal during heavy interactions, since HUD updates happen frequently while taps, quotas, and timer countdowns change.
- Reuse Phaser textures and avoid reconstructing scenes unnecessarily during routine HUD interactions.
- Batch or debounce WebSocket broadcasts so a single season tick does not flood all connected clients.
- Run expensive per-season and per-day computations asynchronously or within worker-like scheduling controlled by the server’s tick logic.
- Avoid holding large objects in local storage; cache only what the client needs for offline display or resuming sessions.
- Validate and limit network payloads early with the server’s limiter module.
- Treat determinism as a performance and debugging aid: reproducible simulation means slow servers can replay events reliably rather than guessing state differences.

These measures protect against the two most common idle-game problems: sluggish mobile interfaces and unpredictable offline progression.

**Section sources**
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)

## Troubleshooting Guide

Use this quick mapping when something breaks.

| Symptom | Likely area to inspect |
|---|---|
| Mine canvas shows wrong shades or incorrect contrast | Shared palette vs CSS token consistency and the design system test |
| Quota numbers stop updating | Command simulation, server validation, and WebSocket broadcast path |
| Drills appear but produce nothing | Vein exhaustion, drill installation, and enhancer slot assignment |
| Daily contracts never reset | Server daily counter and UTC midnight boundary |
| Offline progress jumps unexpectedly | Server season tick, daily accumulator, and client resume clock |
| Authentication fails | Auth module and identity cookie/session setup |
| WebSocket disconnects during load | Rate-limiter, server overload, and client reconnection flow |
| Desant handshake fails downstream | Signature field shape, timestamp validity, and bridge endpoint |
| Build cannot find shared symbols | Check that imports come through `shared/src/index.ts` exports |

Start every bug report with three facts: the action taken, the observed simulation state, and whether the server returned different data from the client display. That separates client rendering problems from authoritative state problems immediately.

**Section sources**
- [apps/server/package.json:1-23](../../apps/server/package.json#L1-L23)
- [apps/client/package.json:1-19](../../apps/client/package.json#L1-L19)
- [DESIGN.md:1-30](../../DESIGN.md#L1-L30)
- [shared/src/index.ts:1-15](../../shared/src/index.ts#L1-L15)

## Conclusion

Novus-9 is a compact, vertically framed idle mining game built around a stable shared simulation. Players tap veins, manage drills and enhancers, maintain a base, cooperate with their faction, compete in chip-wars, and eventually receive a signed desant token for handoff to a planetary landing game. Operators run a predictable server; developers extend deterministic simulation rules; players gain visible idle progress that respects daily resets and seasons.

The most important decisions for the team are architectural and lexical. Use `shared` for rules that both client and server must interpret identically. Keep presentation in `apps/client` and ownership, persistence, and competition in `apps/server`. Freeze visual direction under `deliverables`, keep code alive under `apps`, and label `ui-prototype` content as exploratory until integration. Agree on tap, vein, drill, enhancer, command, chip-war, megavein, faction, season, base, and desant before debating implementation. With those boundaries respected, the monorepo stays readable and expansion remains controllable.