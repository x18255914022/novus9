---
title: "Data Model & Database Schema"
source: qoder-repowiki
slug: "data-model"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# Data Model & Database Schema

<cite>
**Referenced Files in This Document**
- [types.ts](../../shared/src/types.ts)
- [state.ts](../../shared/src/sim/state.ts)
- [daily.ts](../../shared/src/sim/daily.ts)
- [mining.ts](../../shared/src/sim/mining.ts)
- [actions.ts](../../apps/server/src/actions.ts)
- [db.ts](../../apps/server/src/db.ts)
- [repo.ts](../../apps/server/src/repo.ts)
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
This document describes Novus-9's persistent domain: the `PlayerState` entity, the in-memory domain models defined in `shared`, and the SQLite-backed schema used by the server. It explains what is stored on disk versus derived at read time, how the database evolves across deployments through migration guards, and the durability guarantees provided by WAL mode. It also documents the load/save contract in `repo.ts`, the creation-on-first-login lifecycle, retention assumptions, per-token isolation, and consistency risks around a save failing mid-settle along with recommended retry/backoff patterns.

## Project Structure
The data model spans two layers:
- **Shared in-memory types** (`shared/src`) define the client/server domain model that flows over the wire and into the simulation layer.
- **Server persistence** (`apps/server/src/db.ts`, `apps/server/src/repo.ts`, `apps/server/src/actions.ts`) defines the relational schema, the serialization boundary, and the settled-state derivation that produces values written by `save()`.

```mermaid
graph TB
    subgraph "shared (in-memory domain)"
        Types["shared/src/types.ts<br/>domain interfaces"]
        State["shared/src/sim/state.ts<br/>createPlayerState()"]
        Daily["shared/src/sim/daily.ts<br/>DailyState + contracts"]
        Mining["shared/src/sim/mining.ts<br/>oreKey(), enhancer helpers"]
    end

    subgraph "server (persistence)"
        Actions["apps/server/src/actions.ts<br/>settle(state, now, rng, newId)"]
        DB["apps/server/src/db.ts<br/>schema + migrations"]
        Repo["apps/server/src/repo.ts<br/>load/save/newId/playerIdByToken"]
        SQLite[("SQLite database file")]
    end

    Types --> State
    Types --> Daily
    Mining --> State
    Repo --> Types
    Repo --> State
    Repo --> Daily
    Repo --> DB
    Actions --> Types
    Repo --> DB
    DB --> SQLite
```

**Diagram sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [state.ts:1-39](../../shared/src/sim/state.ts#L1-L39)
- [daily.ts:1-101](../../shared/src/sim/daily.ts#L1-L101)
- [mining.ts:1-178](../../shared/src/sim/mining.ts#L1-L178)
- [actions.ts:1-60](../../apps/server/src/actions.ts#L1-L60)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

**Section sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

## Core Components
Three entities form the core of the persistent domain:

| Component | Role | Storage location |
|---|---|---|
| `PlayerState` | Top-level player profile plus aggregated mining stats | `players` row |
| `DailyState` | Per-day progress and claimable daily contracts | columns under `daily_*` prefix plus serialized `daily_contracts` JSON |
| Per-entity collections (`Enhancer`, `Command`, `Vein`, `MegaVein`, ore/structures/weapons) | Detail tables referenced back to `players(id)` | `enhancers`, `commands`, `veins`, `mega_veins`, `ore`, `structures`, `weapons` |

Additional supporting tables are `sessions` (token-to-player mapping), `factions` (faction pot/season score), `season` (lifecycle), and `chipwars` (event log).

**Section sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

## Architecture Overview
The system follows a strict **mutate-in-memory, serialize-at-save** pattern. Player state is never mutated directly in the database; instead, simulation functions return new or updated `PlayerState` values, and only the `save()` path writes them to SQLite. `createPlayer()` wraps insertion and the first save inside a transaction so a partially created player can never be left in an inconsistent state.

```mermaid
sequenceDiagram
    participant Client as "Game Client"
    participant Server as "HTTP/Ws handlers"
    participant Actions as "settle(actions.ts)"
    participant Repo as "repo.ts"
    participant Db as "db.ts / better-sqlite3"
    participant Disk as "SQLite (WAL)"

    Client->>Server: "login()"
    Server->>Repo: "findPlayerId(platform, platformUid)"
    alt existing
        Repo->>Db: "SELECT id FROM players WHERE platform=... AND platform_uid=..."
        Db-->>Repo: "id"
        Server->>Repo: "load(id)"
        Repo->>Db: "SELECT * FROM players" + related tables
        Db-->>Repo: "rows"
        Server->>Actions: "settle(load(...), now, rng, newId)"
        Actions-->>Server: "derived PlayerState"
        Repo-->>Server: "PlayerState"
    else new
        Server->>Repo: "createPlayer(id, platform, uid, name, faction, now)"
        Repo->>Db: "INSERT players"
        Repo->>Repo: "save(state) inside transaction"
        Repo-->>Server: "PlayerState"
    end
    Server->>Repo: "playerIdByToken(token)"
    Repo->>Db: "SELECT player_id FROM sessions WHERE token = ..."
    Db-->>Repo: "player_id or null"
    Repo-->>Server: "player_id"

    Note over Client,Db: "All mutations flow through settle()-produced state being persisted by save() in repo.ts"
```

**Diagram sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [actions.ts:1-60](../../apps/server/src/actions.ts#L1-L60)

## Detailed Component Analysis

### PlayerState Entity — Field Reference
`PlayerState` lives in `shared/src/types.ts` and is constructed by `createPlayerState` in `shared/src/sim/state.ts`. The table below lists each field with its type, meaning, validation constraints, storage target, and whether it is persisted or derived.

| Field | Type | Meaning | Validation / constraints | Stored where | Derived? |
|---|---|---|---|---|---|
| `id` | `string` | UUID primary key for the player | Generated by `newId()` | `players.id` (PK) | No |
| `name` | `string` | Display name | Not null | `players.name` | No |
| `faction` | `FactionId` (`'crystal' \| 'vortex' \| 'shadow'`) | Selected faction | Must match `FactionId`; factions seeded by migration | `players.faction` | No |
| `drill` | `number` | Current drill level (affects rare yield and daily targets) | Grown via upgrades | `players.drill` | No |
| `pendingDrill` | `number` | Drill upgrade queued but not yet ready | Cleared when build completes via `syncPendingDrill` | `players.pending_drill` | No |
| `mined` | `Record<string, number>` | Cumulative ores mined per `level:color` key | Keys come from `oreKey(level, color)` | `ore.mined` (flat table keyed by `player_id+level+color`) | Yes, denormalized |
| `stock` | `Record<string, number>` | Ores currently held | Same key scheme | `ore.stock` | Yes, denormalized |
| `energy` | `number` | Consumable resource spent to tap/build | Non-negative by convention | `players.energy` | No |
| `energyAt` | `number` | Timestamp of last energy update | Coalesced with `auto_tap_at` | `players.energy_at` | No |
| `autoTapAt` | `number` | Next auto-tap timestamp | Monotonic-ish timer | `players.auto_tap_at` | No |
| `lastCommandAt` | `number` | Last command issuance timestamp | Used for throttling | `players.last_command_at` | No |
| `structures` | `Record<StructureId, number>` | Building levels `{storage, reactor, comm, teleport}` | Enum keys; default all 1 | `structures.level` per structure | Yes, denormalized |
| `processor` | `{ auto: number; smelt: number }` | Processor branch levels | Default `{1,1}` | `players.processor_auto`, `players.processor_smelt` | Yes, flattened |
| `buildReadyAt` | `Partial<Record<BuildTarget, number>>` | When each build target finishes upgrading | Key includes `processor-auto` / `processor-smelt` | `structures.ready_at` plus `processor_*_ready_at` | Yes, flattened |
| `drillReadyAt` | `number` | When next drill level finishes | Default 0 | `players.drill_ready_at` | No |
| `autoProcess` | `AutoProcessChoice \| null` | Auto-process rule (`{mode:'auto'}` or `{level,color}`) | Validated during load via `isAutoProcessChoice` | `players.auto_process` (JSON text) | Yes, JSON round-trip |
| `autoProcessAt` | `number` | Last auto-process tick | Default 0 | `players.auto_process_at` | No |
| `daily` | `DailyState` | Per-day counters, streak, and contracts | See `DailyState` below | `daily_*` columns + `daily_contracts` JSON | Mixed |
| `radar` | `number` | Radar tier (1 basic, 2 discounts) | Added by migration | `players.radar` | No |
| `enhancers` | `Enhancer[]` | Upgrades with type, level, slot | FK to `enhancers` table | `enhancers` | Yes, flattened |
| `commands` | `Command[]` | Active/accepted quests with expiry | Includes `expiresAt` | `commands` | Yes, flattened |
| `contribution` | `number` | Global contribution points | Accumulates across events | `players.contribution` | No |
| `processed` | `number` | Total processed count | Counter | `players.processed` | No |
| `deposited` | `number` | Total deposited count | Counter | `players.deposited` | No |
| `weapons` | `string[]` | Owned weapon IDs | List of ids | `weapons.weapon_id` | Yes, flattened |
| `autoTap` | `boolean` | Toggle for auto tapping | Stored as integer 0/1 | `players.auto_tap` | No |
| `autoScan` | `boolean` | Toggle for auto vein scanning | Stored as integer 0/1 | `players.auto_scan` | No |
| `veins` | `Vein[]` | Found veins on the asteroid | Ordered for deterministic traversal | `veins` | Yes, flattened |
| `megaVein` | `MegaVein \| null` | Temporary guaranteed-yield event vein | Single row per player | `mega_veins` | Yes, flattened |

**Serialization notes:**
- `mined`/`stock` are flattened into the `ore` table because both are keyed by `(level, color)`. The key string is generated by `oreKey()` in `shared/src/sim/mining.ts`.
- `structures` is a `Record<StructureId, number>` mapped to one row per structure in `structures`.
- `processor` and `buildReadyAt` are split across several columns (`processor_auto`, `processor_smelt`, `processor_auto_ready_at`, `processor_smelt_ready_at`, `drill_ready_at`, and `structures.ready_at`).
- `autoProcess` is persisted as a JSON string and re-parsed on load with `parseStored(...)` and validated by `isAutoProcessChoice`.
- `daily.contracts` is persisted as a JSON array of `DailyContract` objects reconstructed by `generateContracts(drill)` when missing or invalid.

**Section sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [state.ts:1-39](../../shared/src/sim/state.ts#L1-L39)
- [mining.ts:1-178](../../shared/src/sim/mining.ts#L1-L178)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

#### Sample Serialized Payload for `PlayerState`
Below is the shape of a fully loaded `PlayerState` as produced by `load()`. Field names match `PlayerState` exactly; nested arrays and records map to their respective tables.

```json
{
  "id": "a1b2c3d4-...",
  "name": "TapperOne",
  "faction": "crystal",
  "drill": 3,
  "pendingDrill": 0,
  "mined": {
    "1:green": 1200,
    "2:red": 450,
    "5:rare": 1
  },
  "stock": {
    "1:green": 100,
    "2:red": 40,
    "5:rare": 0
  },
  "energy": 340,
  "energyAt": 1766800000,
  "autoTapAt": 1766800010,
  "lastCommandAt": 1766800005,
  "structures": { "storage": 3, "reactor": 2, "comm": 1, "teleport": 1 },
  "processor": { "auto": 2, "smelt": 1 },
  "buildReadyAt": { "storage": 1766800500, "processor-auto": 0 },
  "drillReadyAt": 1766800600,
  "autoProcess": { "level": 2, "color": "green" },
  "autoProcessAt": 1766800000,
  "daily": {
    "day": 42,
    "taps": 180.0,
    "mined": 1200,
    "processed": 450,
    "deposited": 0,
    "commandsClaimed": 1,
    "contracts": [
      { "kind": "mine", "target": 500, "claimed": true, "rewardEnergy": 60, "rewardRare": 1, "rewardContribution": 10 },
      { "kind": "process", "target": 200, "claimed": false, "rewardEnergy": 40, "rewardRare": 0, "rewardContribution": 5 },
      { "kind": "deposit", "target": 0, "claimed": false, "rewardEnergy": 30, "rewardRare": 0, "rewardContribution": 0 }
    ],
    "streak": 1,
    "lastCompletedDay": 42
  },
  "radar": 2,
  "enhancers": [
    { "id": "e1", "type": "might", "level": 2, "slot": 0 }
  ],
  "commands": [
    {
      "id": "cmd-001",
      "kind": "mine",
      "color": "green",
      "oreLevel": 2,
      "target": 200,
      "progress": 80,
      "rewardContribution": 10,
      "rewardEnergy": 30,
      "expiresAt": 1766900000,
      "accepted": true
    }
  ],
  "contribution": 120,
  "processed": 450,
  "deposited": 0,
  "weapons": ["wp-crystal-a"],
  "autoTap": true,
  "autoScan": true,
  "veins": [
    { "spot": 0, "tapsLeft": 10, "maxTaps": 10, "big": false, "color": "red" },
    { "spot": 1, "tapsLeft": 5, "maxTaps": 20 }
  ],
  "megaVein": null
}
```

**Section sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

### Supporting Domain Models (stored vs. derived)

```mermaid
classDiagram
    class Enhancer {
        +string id
        +string type
        +number level
        +number slot
    }
    class Command {
        +string id
        +string kind
        +string color
        +number oreLevel
        +number target
        +number progress
        +number rewardContribution
        +number rewardEnergy
        +number expiresAt
        +boolean accepted
    }
    class Vein {
        +number spot
        +number tapsLeft
        +number maxTaps
        +boolean big
        +string color
    }
    class MegaVein {
        +string id
        +number spot
        +number spawnAt
        +number expiresAt
        +number tapsLeft
        +number maxTaps
        +number hp
        +number maxHp
    }
    class TapDrop {
        +number level
        +string color
        +number amount
    }
    class TapResult {
        +TapDrop base
        +TapDrop rare
    }
    class DailyContract {
        +string kind
        +number target
        +boolean claimed
        +number rewardEnergy
        +number rewardRare
        +number rewardContribution
    }
    class DailyState {
        +number day
        +number taps
        +number mined
        +number processed
        +number deposited
        +number commandsClaimed
        +DailyContract[] contracts
        +number streak
        +number lastCompletedDay
    }
    class WeaponDef {
        +string id
        +string faction
        +string name
        +number cost
        +number power
        +number rare
        +number auto
    }

    PlayerState "1" o-- "*" enhancers : Enhancer[]
    PlayerState "1" o-- "*" commands : Command[]
    PlayerState "1" o-- "*" veins : Vein[]
    PlayerState "1" -- "0..1" megaVein : MegaVein
    DailyState "1" o-- "*" contracts : DailyContract[]
    TapResult "1" -- TapDrop base
    TapResult "1" -- TapDrop rare
```

**Diagram sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)

**Storage mapping summary**

| Domain model | Stored? | Persistence mechanism | Notes |
|---|---|---|---|
| `Enhancer` | Yes | `enhancers` table (FK to `players.id`) | `slot` is nullable; null means unassigned |
| `Command` | Yes | `commands` table | `accepted` boolean stored as integer |
| `Vein` | Yes | `veins` table | `spot` is the asteroid index; `color`/`big` optional |
| `MegaVein` | Yes | `mega_veins` table | One row per player; PK is `player_id` |
| `TapDrop`, `TapResult` | No (derived) | Simulation output only | Produced by tapping logic, never persisted |
| `DailyContract` | Yes (snapshot) | Serialized inside `players.daily_contracts` JSON | Re-generated via `generateContracts(drill)` on load if missing |
| `DailyState` | Yes (flattened) | Columns `daily_day`, `daily_taps`, ..., `daily_last_completed`, plus `daily_contracts` | Contracts array is JSON-encoded |
| `WeaponDef` | Partial | Only owned IDs kept in `weapons.weapon_id` list | Full definitions live in game config/assets, not in DB |

**Section sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [daily.ts:1-101](../../shared/src/sim/daily.ts#L1-L101)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

### Server Schema Definition (`apps/server/src/db.ts`)

**Pragmas applied on open:**
- `journal_mode = WAL` → write-ahead logging for concurrent readers and durability without full table locks.
- `foreign_keys = ON` → constraint enforcement enabled.

**Tables and constraints**

| Table | Primary key | Important columns | Constraints / indexes |
|---|---|---|---|
| `players` | `id TEXT` | `platform`, `platform_uid`, `name`, `faction`, `drill`, `pending_drill`, `energy`, `energy_at`, `auto_tap_at`, `last_command_at`, `auto_tap`, `contribution`, `processed`, `deposited`, `radar`, `auto_scan`, `created_at`, `drill_ready_at`, `processor_auto`, `processor_smelt`, `processor_auto_ready_at`, `processor_smelt_ready_at`, `auto_process`, `auto_process_at`, `daily_*` fields | `UNIQUE(platform, platform_uid)`; index `idx_players_faction_drill(faction, drill)` |
| `ore` | (`player_id`, `level`, `color`) | `mined`, `stock` | FK `REFERENCES players(id) ON DELETE CASCADE` |
| `structures` | (`player_id`, `structure`) | `level`, `ready_at` | FK `ON DELETE CASCADE`; populated for all four structures on save |
| `enhancers` | `id` | `player_id`, `type`, `level`, `slot` | FK `ON DELETE CASCADE` |
| `commands` | `id` | `player_id`, `kind`, `color`, `ore_level`, `target`, `progress`, `reward_contribution`, `reward_energy`, `expires_at`, `accepted` | FK `ON DELETE CASCADE` |
| `weapons` | (`player_id`, `weapon_id`) | — | FK `ON DELETE CASCADE` |
| `mega_veins` | `player_id` | `id`, `spot`, `spawn_at`, `expires_at`, `taps_left`, `max_taps`, `hp`, `max_hp` | FK `ON DELETE CASCADE` (single-row per player) |
| `veins` | (`player_id`, `spot`) | `taps_left`, `max_taps`, `big`, `color` | FK `ON DELETE CASCADE` |
| `sessions` | `token` | `player_id`, `created_at` | FK `ON DELETE CASCADE`; index `idx_sessions_created_at(created_at)` |
| `factions` | `id` | `pot`, `season_score`, `drill5_count`, `score_reached_at` | Populated with three factions by migration |
| `season` | `id INTEGER CHECK (id = 1)` | `state`, `created_at`, `started_at`, `ended_at` | Single-row season table |
| `chipwars` | `id INTEGER AUTOINCREMENT` | `ran_at` | Event log for chip-wars |

**Section sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

### Migration Strategy — `ALTER TABLE` Guards
`openDb()` runs `CREATE TABLE IF NOT EXISTS ...` first, then applies `ALTER TABLE ... ADD COLUMN ... DEFAULT ...` guarded by `pragma('table_info(<table>)')` checks. This approach guarantees forward compatibility:

- Existing deployments keep their pre-existing columns untouched.
- New deployments get all columns added.
- Missing or renamed columns fall back safely to defaults (for example, `radar`, `auto_scan`, `drill_ready_at`, processor columns, and the full `daily_*` set).
- Legacy migration moves the old `structures.structure = 'processor'` row into `players.processor_auto`, capping the value to `[1,5]`, deletes the legacy row, and seeds the three faction rows via `INSERT OR IGNORE`.

```mermaid
flowchart TD
    Start(["openDb(path)"]) --> CreateTables["CREATE TABLE IF NOT EXISTS ..."]
    CreateTables --> SetWal["PRAGMA journal_mode=WAL<br/>PRAGMA foreign_keys=ON"]
    SetWal --> InspectVeins["PRAGMA table_info(veins)<br/>add 'big', 'color' if missing"]
    InspectVeins --> InspectPlayers["PRAGMA table_info(players)<br/>add radar, auto_scan if missing"]
    InspectPlayers --> InspectStructures["PRAGMA table_info(structures)<br/>add ready_at if missing"]
    InspectStructures --> AddPlayerColumns["Add remaining player columns<br/>via addPlayerColumn() helper"]
    AddPlayerColumns --> MigrateLegacy["Move legacy processor level<br/>into processor_auto, delete legacy row"]
    MigrateLegacy --> SeedFactions["INSERT OR IGNORE INTO factions"]
    SeedFactions --> ReturnDb(["return db"])
```

**Diagram sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

**Section sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

### WAL Mode Implications
- **Durability**: On crash or power loss, only transactions checkpointed in the WAL to the main file are fully durable; in-flight WAL frames may be lost. However, WAL avoids full-table locks, so concurrent reads proceed while a writer commits.
- **Concurrency**: Multiple readers can access the database concurrently; writes serialize on a database-level lock. This suits a single-writer, many-reader game-server topology.
- **Disk growth**: WAL grows as long as checkpoints do not run. Long-running idle servers may accumulate `.wal` / `-shm` files; periodic checkpointing or regular backups mitigates this.
- **Backup strategy**: For a consistent snapshot without blocking reads, stop the server (or checkpoint the WAL) before copying the file.

**Section sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

### Load/Save Contract in `repo.ts`

```mermaid
flowchart LR
    A["createPlayer(db, id, platform, uid, name, faction, now)"] --> B["db.transaction(() => ...)"]
    B --> C["INSERT INTO players (...)"]
    C --> D["save(db, state)"]
    D --> E["UPDATE players SET ... (one large statement)"]
    E --> F["DELETE + INSERT ore, structures, enhancers, commands, weapons, veins, mega_veins"]
```

**Diagram sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

**Key operations**

| Function | Purpose | Behavior |
|---|---|---|
| `newId()` | Generate a unique player id | Wraps `crypto.randomUUID()`; UUID v4 |
| `findPlayerId(db, platform, platformUid)` | Lookup existing player by identity | Returns `id` or `null` using the `UNIQUE(platform, platform_uid)` guard |
| `createPlayer(db, ...)` | Create a brand-new player | Creates default `PlayerState`, inserts the `players` row, then immediately calls `save(state)` inside a single transaction |
| `load(db, id)` | Hydrate `PlayerState` from disk | Joins `players` plus related tables; parses `daily_contracts` and `auto_process`; throws `player not found: ${id}` when missing |
| `save(db, state)` | Persist the whole state | One `UPDATE players SET ...` followed by **delete-all-then-insert** for each child collection; wrapped in `db.transaction` |
| `createSession(db, token, playerId, now)` | Record a login session | Prunes expired sessions older than `SESSION_TTL_MS`, then inserts the row |
| `playerIdByToken(db, token, now?)` | Resolve a token to a player | Without `now`, returns any matching row; with `now`, enforces `created_at >= now - SESSION_TTL_MS` |

**Persistence boundary and `settle()`**
Mutations should not bypass `save()`. The intended boundary is: call `settle()` (the settled-state derivation in `actions.ts`) to compute a new `PlayerState` representing accumulated changes, then persist the result through `save()`. `settle()` itself is pure—it derives megavein timers, energy, auto-taps, auto-processing, auto-scan, expired commands, pending drills, and new command generation—and does not touch the database. Because `save()` uses a `better-sqlite3` transaction, partial writes cannot leave the database in a half-written state; a failure inside the transaction rolls back entirely. If `settle()` fails to route its result through `save()`, unsaved mutations are silently lost on restart. Always ensure every mutation path ends in `save()`.

**Retrieval behavior for optional fields**
- `daily_contracts`: parsed from JSON; falls back to `generateContracts(row.drill)` when absent or invalid.
- `auto_process`: parsed via `parseStored` with `isAutoProcessChoice`; falls back to `null`.
- `daily_*` numeric columns use the `?? 0` fallback on `load`, which covers legacy databases where those columns were added later.
- `auto_tap` is coerced through `Boolean(...)`, and `auto_scan` compares against `0` explicitly.

**Section sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [actions.ts:1-60](../../apps/server/src/actions.ts#L1-L60)

### Data Lifecycle

```mermaid
stateDiagram-v2
    [*] --> FirstLogin
    FirstLogin --> Active : "createPlayer() then save()"
    Active --> Mutating : "settle() -> modified PlayerState"
    Mutating --> Settled : "save() in transaction"
    Mutating --> Lost : "no save() before disconnect"
    Settled --> Active : "next operation loads from DB"
    Lost --> Active : "reload from last saved state"
    Active --> Retired : "soft-delete / purge"
    Retired --> [*]
```

- **Creation**: A new player appears on first login. `findPlayerId` looks up by `(platform, platform_uid)`; on miss, `createPlayer` generates the UUID, inserts the `players` row, and saves the freshly constructed `PlayerState` within the same transaction.
- **Mutations**: All in-memory edits happen on the `PlayerState` object returned by `settle()`. Nothing touches the database except via `save()`.
- **Retention**: SQLite-backed local deployments retain rows indefinitely unless purged explicitly. The `sessions` table is trimmed on every `createSession`; other tables rely on `ON DELETE CASCADE` (triggered when a player row is deleted) and manual archival if needed.
- **Privacy/access controls**: Rows are partitioned implicitly by `platform` + `platform_uid` (used to resolve `id`) and explicitly by `player_id` foreign keys. Token-to-player resolution happens exclusively through `playerIdByToken`, which validates the session against `SESSION_TTL_MS`. There is no shared row visibility — each player's rows are isolated by `player_id`.

**Section sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

### Consistency Risks Around a Save Failing Mid-Settle
- **Risk**: If `settle()` does not route the current state through `save()`, or if `save()` crashes after the initial `UPDATE players` but before child tables finish, the latest mutations disappear on restart.
- **Mitigation — always wrap saves in a transaction**: `save()` already does this, so rollbacks are atomic across all child tables.
- **Recommended retry/backoff pattern**:
  1. Catch write errors (lock conflicts, I/O failures).
  2. Retry with exponential backoff capped at a maximum interval, e.g. `base * 2^attempt`, clamped to `MAX_DELAY`.
  3. Abort after a fixed retry ceiling to avoid infinite loops.
  4. On exhaustion, mark the client-side operation as failed and revert any local optimistic updates once the authoritative `load()` returns.
  5. Use idempotent writes where possible (replay-safe sequences).

```mermaid
flowchart TD
    S(["on settle(): save(state)"]) --> Try{"write ok?"}
    Try -->|Yes| Done(["committed"])
    Try -->|No| Attempt["attempt++"]
    Attempt --> Check{"attempt < max?"}
    Check -->|No| Fail(["abort and revert local state"])
    Check -->|Yes| Wait["backoff(base*2^attempt)"]
    Wait --> Try
```

**Section sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

## Dependency Analysis

```mermaid
graph TB
    Types["shared/src/types.ts"]
    State["shared/src/sim/state.ts"]
    Daily["shared/src/sim/daily.ts"]
    Mining["shared/src/sim/mining.ts"]
    Actions["apps/server/src/actions.ts"]
    Repo["apps/server/src/repo.ts"]
    Db["apps/server/src/db.ts"]

    Types --> State
    Types --> Daily
    Types --> Repo
    Types --> Actions
    State --> Repo
    Daily --> Repo
    Mining --> Repo
    Repo --> Db
    Actions --> Repo
```

**Diagram sources**
- [types.ts:1-134](../../shared/src/types.ts#L1-L134)
- [state.ts:1-39](../../shared/src/sim/state.ts#L1-L39)
- [daily.ts:1-101](../../shared/src/sim/daily.ts#L1-L101)
- [mining.ts:1-178](../../shared/src/sim/mining.ts#L1-L178)
- [actions.ts:1-60](../../apps/server/src/actions.ts#L1-L60)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

**Coupling observations**
- `repo.ts` is the sole bridge between the in-memory `PlayerState` and the `db.ts` schema; it owns all column ↔ field mappings.
- `daily.ts` is mostly pure functions driven by constants from `../config`; it is invoked at load time to reconstruct contracts and at rollover time to reset counters.
- `mining.ts` supplies `oreKey` and enhancer helpers consumed during load/save normalization.
- `db.ts` is intentionally side-effect-free beyond opening a connection and running migrations; schema evolution is centralized there.
- `actions.ts` holds the pure `settle()` pipeline; `app.ts` composes it with `load()`/`save()` to form the persistence cycle.

**Section sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [actions.ts:1-60](../../apps/server/src/actions.ts#L1-L60)

## Performance Considerations
- **Flat vs. nested storage**: Keeping `mined`, `stock`, `structures`, `enhancers`, and `commands` as separate tables avoids heavy JSON blobs and allows indexed queries (e.g., leaderboards by `players.faction, players.drill`).
- **Single UPDATE per row**: `save()` performs one wide `UPDATE players` plus targeted DELETE/INSERT pairs for child tables, keeping per-save I/O bounded and predictable.
- **Indexes**: `idx_players_faction_drill` supports quick top-N queries by faction/skill tier; `idx_sessions_created_at` accelerates TTL pruning in `createSession`.
- **WAL concurrency**: Heavy write amplification is minimized, but frequent saves still contend on the database lock; batch operations where feasible.

**Section sources**
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)

## Troubleshooting Guide
- **`player not found` error**: Thrown by `load()` when no `players` row matches the supplied `id`. Common causes: stale client-side id, or the row was removed due to cascade deletion.
- **Missing daily columns**: The `ALTER TABLE` guards add `daily_*` columns with defaults; clients connecting to older schemas will receive safe defaults (zeroes) until upgraded.
- **Stale contracts**: If `daily_contracts` JSON is corrupt or missing, `parseStored` regenerates contracts from `generateContracts(drill)`, ensuring the UI always shows valid targets.
- **Token not resolving**: `playerIdByToken` returns `null` when the token is missing or expired. Ensure callers check for `null` and prompt a fresh login.
- **Schema mismatch after deployment**: If a new `daily_*` column is added, verify the `pragma('table_info(players)')` guard exists; otherwise players on older databases will fail subsequent `save()`.

**Section sources**
- [repo.ts:1-261](../../apps/server/src/repo.ts#L1-L261)
- [db.ts:1-163](../../apps/server/src/db.ts#L1-L163)

## Conclusion
Novus-9's persistent domain centers on a single rich `PlayerState` entity, with flat child tables for high-cardinality details (ore, structures, enhancers, commands, veins, weapons) and a dedicated `mega_veins` row per player. The separation between `shared/src/*` types and `apps/server/src/db.ts` keeps the API contract explicit, while `repo.ts` provides a clean `load`/`save` boundary that guarantees atomicity through transactions. The pure `settle()` pipeline in `actions.ts` drives all derived state such as megaveins, auto-taps, auto-processing, commands, and pending drills before persistence. The migration strategy using `ALTER TABLE` guards, combined with WAL mode, ensures that deployments evolve safely and remain concurrently accessible. Following the recommended retry/backoff patterns and enforcing that all mutations pass through `settle()` -> `save()` protects against silent data loss under failure scenarios.