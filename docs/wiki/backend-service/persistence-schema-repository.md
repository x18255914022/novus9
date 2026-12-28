---
title: "Persistence, Schema & Repository"
source: qoder-repowiki
slug: "persistence-schema-repository"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "backend-service"
---
# Persistence, Schema & Repository

<cite>
**Referenced Files in This Document**
- [db.ts](../../../apps/server/src/db.ts)
- [repo.ts](../../../apps/server/src/repo.ts)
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

Novus9 stores all player-owned state in a single SQLite database opened through `better-sqlite3`. Two modules implement persistence inside `apps/server/src/`:

- `apps/server/src/db.ts` — exports `openDb(path)`, which opens the connection, sets `journal_mode = WAL`, enables `foreign_keys`, defines every table with `CREATE TABLE IF NOT EXISTS`, adds missing columns via migration guards seeded through `PRAGMA table_info(...)`, seeds the three faction reference rows, and migrates the obsolete `structures.structure = 'processor'` row into the modern `processor_auto` field.
- `apps/server/src/repo.ts` — exports the repository boundary (`newId`, `findPlayerId`, `createPlayer`, `load`, `save`) that maps TypeScript entities such as `PlayerState`, `Command`, `Enhancer`, `Vein`, and `MegaVein` to relational rows inside explicit transactions.

The design emphasizes forward compatibility without a dedicated migration runner: older databases are upgraded in place by detecting absent columns, new rows are written atomically so a crash cannot leave one collection consistent and another inconsistent, time is stored as epoch milliseconds, and every request follows load → settle → apply → save so timestamps are never reused across round trips.

## Project Structure

Persistence-related source files live directly under `apps/server/src/`:

| File | Responsibility |
| --- | --- |
| `apps/server/src/db.ts` | `openDb(path)`, schema creation, pragma configuration, column migrations, faction seed, legacy processor migration |
| `apps/server/src/repo.ts` | `newId`, `findPlayerId`, `createPlayer`, `load`, `save` |
| `apps/server/src/config.ts` | `SESSION_TTL_MS` used by session helper logic elsewhere in the server |

```mermaid
graph TB
  subgraph "Server"
    APP["HTTP route"]
    REPO["repo.ts<br/>repository API"]
    DBMOD["db.ts<br/>openDb + schema"]
  end
  subgraph "SQLite"
    PLAYERS["players"]
    ORE["ore"]
    STRUCTURES["structures"]
    ENHANCERS["enhancers"]
    COMMANDS["commands"]
    WEAPONS["weapons"]
    MEGAVEINS["mega_veins"]
    VEINS["veins"]
    SESSIONS["sessions"]
    FACTIONS["factions"]
    SEASON["season"]
    CHIPWARS["chipwars"]
  end
  APP --> REPO
  REPO --> DBMOD
  REPO --> PLAYERS
  REPO --> ORE
  REPO --> STRUCTURES
  REPO --> ENHANCERS
  REPO --> COMMANDS
  REPO --> WEAPONS
  REPO --> MEGAVEINS
  REPO --> VEINS
  REPO --> SESSIONS
  FACTIONS --> DBMOD
```

**Diagram sources**
- [db.ts:8-106](../../../apps/server/src/db.ts#L8-L106)
- [repo.ts:17-178](../../../apps/server/src/repo.ts#L17-L178)

**Section sources**
- [db.ts:1-163](../../../apps/server/src/db.ts#L1-L163)
- [repo.ts:1-261](../../../apps/server/src/repo.ts#L1-L261)

## Core Components

### Database initialization

`openDb(path)` executes four steps in order:

1. Construct the `better-sqlite3` connection object.
2. Apply `PRAGMA journal_mode = WAL` so page writes become atomic and recoverable after an abrupt termination.
3. Apply `PRAGMA foreign_keys = ON` so `ON DELETE CASCADE` relationships declared in `REFERENCES` clauses are enforced by the storage engine.
4. Execute the full schema block containing every `CREATE TABLE IF NOT EXISTS` definition plus two index statements: `idx_players_faction_drill` on `(faction, drill)` and `idx_sessions_created_at` on `(created_at)`.

After schema creation completes, the function inspects existing tables with `PRAGMA table_info(...)` and runs safe `ALTER TABLE ADD COLUMN` statements only when older deployments still lack newly added fields. Finally it runs legacy migration logic and inserts the three faction reference rows.

### Repository API

| Function | Direction | Notes |
| --- | --- | --- |
| `newId()` | Generator | Returns `crypto.randomUUID()` for command and mega vein identifiers |
| `findPlayerId(db, platform, platformUid)` | Read | Resolves internal ID; returns `null` when no row matches the composite identity |
| `createPlayer(db, id, platform, platformUid, name, faction, now)` | Write | Builds a `PlayerState`, then passes its mutation callback to `db.transaction(() => {...})()` |
| `load(db, id)` | Fan-in | Selects `players` plus five child collections and coerces booleans and JSON payloads |
| `save(db, state)` | Fan-out | Updates `players`, then deletes and reinserts every child collection within one transaction |

**Section sources**
- [db.ts:4-163](../../../apps/server/src/db.ts#L4-L163)
- [repo.ts:17-261](../../../apps/server/src/repo.ts#L17-L261)

## Architecture Overview

Request handling wraps persistence in strict transaction boundaries. Account creation creates exactly one `players` row and immediately populates its children inside the same synchronous transaction, while every subsequent request loads canonical state, advances it deterministically, mutates it, and saves it back atomically.

```mermaid
sequenceDiagram
  participant Client as "Client App"
  participant App as "HTTP route"
  participant Repo as "repo.ts"
  participant Db as "SQLite (WAL)"
  participant Sim as "shared simulation"

  Client->>App: "POST /api/process {level, color}"
  App->>Repo: "load(playerId)"
  Repo->>Db: "SELECT * FROM players WHERE id = ?"
  Db-->>Repo: "scalar row"
  Repo->>Db: "SELECT child collections by player_id"
  Db-->>Repo: "ore, structures, enhancers,<br/>commands, weapons, veins, mega_veins"
  Repo-->>App: "PlayerState"
  App->>Sim: "settle(state, now, rng, newId)"
  Sim-->>App: "canonical state"
  App->>Repo: "save(db, tracked)"
  Repo->>Db: "UPDATE players + DELETE/INSERT children"
  Db-->>Repo: "commit"
  Repo-->>App: "void"
  App-->>Client: "{player, data}"
```

Load and save are inverse operations constrained by identical column ordering. Load interprets snake_case columns such as `energy_at` and `last_command_at` as JavaScript camelCase fields, whereas save uses positional parameters matching its literal `UPDATE players SET ...` template string. Every parameter corresponds positionally to a column value, so adding a field at any point other than the end risks misalignment unless every intermediate parameter remains intact.

```mermaid
flowchart TD
  Start([Repository Call]) --> Phase{"Phase"}
  Phase -->|Load| SelectPlayer["SELECT * FROM players WHERE id = ?"]
  SelectPlayer --> Found{"Row found?"}
  Found -->|No| ThrowError["throw Error('player not found: ${id}')"]
  Found -->|Yes| LoadChildren["Fan-in ore, structures, enhancers,<br/>commands, weapons, veins, mega_veins"]
  LoadChildren --> Normalize["Coerce booleans and nulls"]
  Normalize --> ParseJson["parseStored for daily_contracts<br/>and auto_process"]
  ParseJson --> BuildState["Assemble PlayerState"]
  BuildState --> End

  Phase -->|Save| BeginTransaction["db.transaction(() => {...})()"]
  BeginTransaction --> UpdatePlayer["UPDATE players WITH scalar + daily fields"]
  UpdatePlayer --> DeleteOre["DELETE FROM ore WHERE player_id"]
  DeleteOre --> InsertOre["Iterate ORE_LEVELS x ALL_COLORS<br/>INSERT only nonzero entries"]
  InsertOre --> DeleteStructures["DELETE FROM structures WHERE player_id"]
  DeleteStructures --> InsertStructures["Insert one row per STRUCTURES"]
  InsertStructures --> ClearEnhancers["DELETE FROM enhancers WHERE player_id"]
  ClearEnhancers --> InsertEnhancers["Insert enhanced set"]
  InsertEnhancers --> ClearCommands["DELETE FROM commands WHERE player_id"]
  ClearCommands --> InsertCommands["Insert queued commands"]
  InsertCommands --> ClearWeapons["DELETE FROM weapons WHERE player_id"]
  ClearWeapons --> InsertWeapons["Insert owned weapon ids"]
  InsertWeapons --> ClearVeins["DELETE FROM veins WHERE player_id"]
  ClearVeins --> InsertVeins["Insert active veins"]
  InsertVeins --> ClearMega["DELETE FROM mega_veins WHERE player_id"]
  InsertMega{"state.megaVein present?"}
  UpsertMega["Insert MegaVein row"] --> Commit["Commit transaction"]
  NoMega["Skip mega_veins"] --> Commit
  Commit --> End
```

**Diagram sources**
- [repo.ts:39-261](../../../apps/server/src/repo.ts#L39-L261)

## Detailed Component Analysis

### Schema summary

Every table declaring a child reference applies `ON DELETE CASCADE` so removing a player automatically removes related state, while singleton or global tables omit that clause.

| Table | Primary key or uniqueness | Notable constraints | Child scope |
| --- | --- | --- | --- |
| `players` | `id TEXT PRIMARY KEY`, `UNIQUE(platform, platform_uid)` | Timestamps as `INTEGER`; flags stored as `INTEGER` | All other player tables except `sessions` |
| `ore` | `PRIMARY KEY (player_id, level, color)` | `level` 1–5, `color` from `ALL_COLORS`, defaults 0 | Per level × color cell |
| `structures` | `PRIMARY KEY (player_id, structure)` | `structure` comes from `STRUCTURES`; `ready_at` is optional default | One row per building |
| `enhancers` | `id TEXT PRIMARY KEY` | `slot` may be `NULL` when unequipped | Globally unique but bound to `player_id` |
| `commands` | `id TEXT PRIMARY KEY` | `accepted INTEGER DEFAULT 0`, nullable `color` and `ore_level` | Queued off-time actions |
| `weapons` | `PRIMARY KEY (player_id, weapon_id)` | Membership table of owned identifiers | Owned weapon identifiers |
| `mega_veins` | `player_id TEXT PRIMARY KEY` | Only one active vein per player | Single-row scoped entity |
| `veins` | `PRIMARY KEY (player_id, spot)` | Added later via migration: `big` and `color` | Tapped mining spots |
| `sessions` | `token TEXT PRIMARY KEY` | `created_at` used for TTL cleanup | Bound to `players.id` |
| `factions` | `id TEXT PRIMARY KEY` | Three reference rows seeded at startup | Global aggregates |
| `season` | `id INTEGER PRIMARY KEY CHECK (id = 1)` | Singleton guarantee enforced by the database | Season metadata |
| `chipwars` | `id INTEGER PRIMARY KEY AUTOINCREMENT` | Non-zero-auto primary key | Completed cycle ledger |

```mermaid
erDiagram
  PLAYERS {
    string id PK
    string platform
    string platform_uid
    string name
    string faction
    integer drill
    integer pending_drill
    real energy
    integer energy_at
    integer auto_tap_at
    integer last_command_at
    boolean auto_tap
    integer contribution
    integer processed
    integer deposited
    integer radar
    integer auto_scan
    integer created_at
  }

  ORE {
    string player_id FK
    integer level
    string color
    integer mined
    integer stock
  }

  STRUCTURES {
    string player_id FK
    string structure
    integer level
    integer ready_at
  }

  ENHANCERS {
    string id PK
    string player_id FK
    string type
    integer level
    integer slot
  }

  COMMANDS {
    string id PK
    string player_id FK
    string kind
    string color
    integer ore_level
    integer target
    integer progress
    integer reward_contribution
    integer reward_energy
    integer expires_at
    integer accepted
  }

  WEAPONS {
    string player_id FK
    string weapon_id
  }

  MEGA_VEINS {
    string player_id PK
    string id
    integer spot
    integer spawn_at
    integer expires_at
    integer taps_left
    integer max_taps
    integer hp
    integer max_hp
  }

  VEINS {
    string player_id FK
    integer spot
    integer taps_left
    integer max_taps
    integer big
    string color
  }

  SESSIONS {
    string token PK
    string player_id FK
    integer created_at
  }

  FACTIONS {
    string id PK
    integer pot
    integer season_score
    integer drill5_count
    integer score_reached_at
  }

  SEASON {
    integer id PK
    string state
    integer created_at
    integer started_at
    integer ended_at
  }

  CHIPWARS {
    integer id PK
    integer ran_at
  }

  PLAYERS ||--o{ ORE : "contains"
  PLAYERS ||--o{ STRUCTURES : "owns"
  PLAYERS ||--o{ ENHANCERS : "equips"
  PLAYERS ||--o{ COMMANDS : "issues"
  PLAYERS ||--o{ WEAPONS : "possesses"
  PLAYERS ||--|| MEGA_VEINS : "carries"
  PLAYERS ||--o{ VEINS : "mines"
  PLAYERS ||--|| SESSIONS : "authenticates"
```

**Diagram sources**
- [db.ts:8-106](../../../apps/server/src/db.ts#L8-L106)

#### Sample row shapes

These conceptual shapes describe how rows appear after normal `load`/`save` cycles:

| Entity | Shape characteristics |
| --- | --- |
| `players` | Stable `id` returned to clients; `platform` and `platform_uid` form the external identity pair; timestamps are epoch milliseconds; numeric flags become `0`/`1` before being saved back |
| `ore` | Rows exist only when either `mined > 0` or `stock > 0`; empty cells are omitted instead of inserted as zeros |
| `structures` | Defaults to level 1 for every built-in build target; `ready_at` stays 0 when idle |
| `enhancers` | Each record carries its own stable ID, type, level, and optional slot |
| `commands` | Includes nullable `color` and `ore_level` where applicable; `accepted` becomes JavaScript `boolean` on load |
| `weapons` | Flat array of identifiers materialized from a projection |
| `veins` | May include optional `big` and `color` properties; absent columns remain falsy during deserialization and map to safe defaults |
| `mega_veins` | Nullable single row representing the current asteroid event |
| `sessions` | Bearer token mapped to `player_id` and a creation timestamp |
| `factions` | Reference aggregates; only three rows can exist |
| `season` | Exactly one row because of `CHECK (id = 1)` |
| `chipwars` | Monotonic counter produced by SQLite |

**Section sources**
- [db.ts:8-106](../../../apps/server/src/db.ts#L8-L106)

### Migration guards in `openDb`

Migration logic runs after every successful schema creation, so earlier deployments keep functioning until their rows are refreshed. Each guard checks whether the desired column already exists before issuing `ALTER TABLE`.

| Target column(s) | Added table | Default value | Purpose |
| --- | --- | --- | --- |
| `big` | `veins` | `INTEGER NOT NULL DEFAULT 0` | Marks large vein events |
| `color` | `veins` | `TEXT` (nullable) | Associates an ore color with a spot |
| `radar` | `players` | `INTEGER NOT NULL DEFAULT 1` | Radar capability flag |
| `auto_scan` | `players` | `INTEGER NOT NULL DEFAULT 1` | Automatic scanning toggle |
| `ready_at` | `structures` | `INTEGER NOT NULL DEFAULT 0` | Per-building completion time |
| `drill_ready_at` | `players` | `INTEGER NOT NULL DEFAULT 0` | Drill upgrade readiness |
| `processor_auto` | `players` | `INTEGER NOT NULL DEFAULT 1` | Auto-processing processor tier |
| `processor_smelt` | `players` | `INTEGER NOT NULL DEFAULT 1` | Smelter tier |
| `processor_auto_ready_at` | `players` | `INTEGER NOT NULL DEFAULT 0` | Processor-auto completion time |
| `processor_smelt_ready_at` | `players` | `INTEGER NOT NULL DEFAULT 0` | Smelter completion time |
| `auto_process` | `players` | `TEXT` | JSON payload of an `AutoProcessChoice` or `null` |
| `auto_process_at` | `players` | `INTEGER NOT NULL DEFAULT 0` | Next auto-processing time |
| `daily_day` | `players` | `INTEGER NOT NULL DEFAULT 0` | Daily contract day index |
| `daily_taps` | `players` | `REAL NOT NULL DEFAULT 0` | Accumulated tap counter |
| `daily_mined` | `players` | `REAL NOT NULL DEFAULT 0` | Miners' daily output |
| `daily_processed` | `players` | `REAL NOT NULL DEFAULT 0` | Processors' daily output |
| `daily_deposited` | `players` | `REAL NOT NULL DEFAULT 0` | Deposited daily output |
| `daily_commands_claimed` | `players` | `INTEGER NOT NULL DEFAULT 0` | Accepted command count |
| `daily_streak` | `players` | `INTEGER NOT NULL DEFAULT 0` | Contract streak tracker |
| `daily_last_completed` | `players` | `INTEGER NOT NULL DEFAULT 0` | Most recent completed-day timestamp |
| `daily_contracts` | `players` | `TEXT` | JSON array of `DailyContract` |

Three faction reference rows are inserted using `INSERT OR IGNORE INTO factions (id)`, producing `crystal`, `vortex`, and `shadow` without failing if they already exist.

**Section sources**
- [db.ts:107-163](../../../apps/server/src/db.ts#L107-L163)

#### Legacy processor migration

Older deployments stored processor level directly in the `structures` table as a row with `structure = 'processor'`. The migration converts that value safely into the new player-level `processor_auto` field and removes the obsolete row.

The conversion clamps historical levels into the inclusive range 1–5 with `Math.max(1, Math.min(5, row.level))` before writing, so negative or excessively large historical values cannot reach invalid processor tiers. After updating affected players, the legacy `processor` row is unconditionally deleted. Future feature changes should extend this pattern by clamping values into narrower valid ranges before copying them, then cleaning up the deprecated source rows explicitly rather than assuming the column itself is sufficient proof that migration occurred.

```mermaid
flowchart TD
  Start([openDb completes schema]) --> InspectVeins["PRAGMA table_info(veins)"]
  InspectVeins --> VeinBig{"missing big column?"}
  VeinBig -->|Yes| AddVeinBig["ALTER TABLE veins ADD COLUMN big<br/>DEFAULT 0"]
  VeinBig -->|No| VeinColor
  AddVeinBig --> VeinColor{"missing color column?"}
  VeinColor -->|Yes| AddVeinColor["ALTER TABLE veins ADD COLUMN color TEXT"]
  VeinColor -->|No| InspectPlayers["PRAGMA table_info(players)"]
  AddVeinColor --> InspectPlayers

  InspectPlayers --> PlayerRadar{"missing radar column?"}
  PlayerRadar -->|Yes| AddRadar["ALTER TABLE players ADD COLUMN radar<br/>DEFAULT 1"]
  PlayerRadar -->|No| PlayerScan
  AddRadar --> PlayerScan{"missing auto_scan column?"}
  PlayerScan -->|Yes| AddAutoScan["ALTER TABLE players ADD COLUMN auto_scan<br/>DEFAULT 1"]
  PlayerScan -->|No| InspectStructures

  AddAutoScan --> InspectStructures["PRAGMA table_info(structures)"]
  InspectStructures --> ReadyAt{"missing ready_at column?"}
  ReadyAt -->|Yes| AddReadyAt["ALTER TABLE structures ADD COLUMN ready_at<br/>DEFAULT 0"]
  ReadyAt -->|No| AddPlayerColumns["Add drill_ready_at through daily_* columns"]

  AddReadyAt --> AddPlayerColumns
  AddPlayerColumns --> LegacyQuery["SELECT player_id, level<br/>WHERE structure = 'processor'"]
  LegacyQuery --> Clamp["Clamp value to min(1, max(5, level))"]
  Clamp --> SetProcessorAuto["UPDATE players SET processor_auto = ?"]
  SetProcessorAuto --> DeleteLegacy["DELETE FROM structures WHERE structure = 'processor'"]
  DeleteLegacy --> SeedFactions["INSERT OR IGNORE crystal, vortex, shadow"]
  SeedFactions --> Done([Return db instance])
```

**Diagram sources**
- [db.ts:107-163](../../../apps/server/src/db.ts#L107-L163)

**Section sources**
- [db.ts:107-163](../../../apps/server/src/db.ts#L107-L163)

### Repository analysis

#### `newId` and identity resolution

`newId()` delegates to `crypto.randomUUID()`, producing version-4 UUIDs suitable for commands and mega vein identifiers. `findPlayerId(db, platform, platformUid)` executes a direct lookup against `players.platform` and `players.platform_uid` and returns `null` when the composite identity does not match anything. The repository never creates rows during a find, so callers can distinguish “unknown user” from “existing user” reliably.

#### `createPlayer` transaction semantics

`createPlayer` first builds an initial `PlayerState` through `createPlayerState`, then passes its mutation callback to `db.transaction(() => {...})()`. Inside that callback it inserts exactly one `players` row and immediately calls `save`. Because the same synchronous transaction wraps both operations, a failed insert of any child collection rolls back the `players` row rather than leaving an orphaned identity.

The caller receives the freshly constructed state while the underlying SQLite transaction guarantees that all subsequent child rows will exist on a successful return.

#### `parseStored` and JSON resilience

`parseStored<T>(raw, fallback, valid)` protects against malformed persisted JSON in three layers:

1. If `raw` is `null`, `undefined`, or any falsy value, the supplied `fallback()` runs immediately.
2. `JSON.parse` catches syntax errors and falls back safely instead of propagating an exception to the caller.
3. The `valid` predicate rejects objects whose shape does not satisfy the expected runtime contract, also routing to `fallback()`.

Two typed predicates protect the two serialized player fields:

| Field | Validator | Fallback behavior |
| --- | --- | --- |
| `daily_contracts` | `isDailyContracts(value)` returns true only for arrays | `generateContracts(row.drill)` produces contracts based on the current drill level |
| `auto_process` | `isAutoProcessChoice(value)` allows `null`, rejects non-objects and arrays, requires `mode === 'auto'` when the `mode` property exists, otherwise validates an explicit `{ level, color }` object against `ORE_LEVELS` and `ALL_COLORS` | Returns `null`, disabling automatic processing for that player |

This design allows the client or server to send newer payload variants without corrupting existing accounts. Unknown object shapes become disabled auto-processing rather than undefined fields.

#### `load` assembly

`load(id)` raises `Error('player not found: ${id}')` when the top-level row is missing. It then fans out to seven secondary queries and normalizes each result into a flat `PlayerState`:

- `ore` → two `Record<string, number>` maps keyed by `oreKey(level, color)`, filled from the combined `level`/`color`/`mined`/`stock` result set.
- `structures` → starts with every built-in structure at level 1, then overwrites with persisted levels for known keys.
- `buildReadyAt` → maps per-structure `ready_at` when greater than zero, plus special `processor-auto` and `processor-smelt` targets taken directly from `players`.
- `daily` → fills counters from `daily_*` columns with `?? 0` guards, parsing contracts through `parseStored`.
- `enhancers` → retains `null` slots explicitly, projecting only `id`, `type`, `level`, `slot`.
- `commands` → casts `accepted` through `Boolean()`, mapping nullable `color` and `ore_level` to `null`.
- `weapons` → projects only `weapon_id` from the membership table.
- `veins` → orders by `rowid` and conditionally spreads `big` and `color` only when truthy.
- `mega_vein` → collapses the optional single row into `MegaVein | null`.

Booleans are carefully normalized in both directions. `auto_tap` becomes `Boolean(row.auto_tap)`, while `auto_scan` compares against `0` so the legacy default `1` remains truthy when the column has not been migrated. Undefined daily columns fall back to `0` through `??`, and the `processor` object supplies `{ auto: row.processor_auto ?? 1, smelt: row.processor_smelt ?? 1 }` so older rows still produce usable defaults.

```mermaid
classDiagram
  class PlayerState {
    +string id
    +string name
    +string faction
    +number drill
    +number pendingDrill
    +Record~string,number~ mined
    +Record~string,number~ stock
    +number energy
    +number energyAt
    +number autoTapAt
    +number lastCommandAt
    +Record~string,number~ structures
    +object processor
    +Record~string,number~ buildReadyAt
    +number drillReadyAt
    +object autoProcess
    +number autoProcessAt
    +DailyState daily
    +boolean autoTap
    +boolean autoScan
    +Enhancer[] enhancers
    +Command[] commands
    +number contribution
    +number processed
    +number deposited
    +string[] weapons
    +Vein[] veins
    +MegaVein megaVein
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

  class Enhancer {
    +string id
    +string type
    +number level
    +number slot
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

  PlayerState --> Command
  PlayerState --> Enhancer
  PlayerState --> Vein
  PlayerState --> MegaVein
  PlayerState --> DailyState
```

**Diagram sources**
- [repo.ts:39-178](../../../apps/server/src/repo.ts#L39-L178)

#### `save` transaction truncation

`save(db, state)` issues one synchronous transaction containing the complete fan-out for a player. Its truncation strategy is deliberately simple and predictable:

1. `UPDATE players` writes scalars, flags, timer columns, the `auto_process` JSON, and the entire daily contract and counter array. The `auto_process` value is serialized through `JSON.stringify(state.autoProcess)` only when it is non-null; a falsy field is persisted as `NULL`, letting the JSON layer fall back again later. The `processor_ready_at` helpers resolve `state.buildReadyAt[target] ?? 0` for both `processor-auto` and `processor-smelt` targets.
2. Every child collection begins with `DELETE FROM ... WHERE player_id = ?`.
3. Each collection rebuilds its rows by iterating the canonical in-memory source rather than diffing previously stored IDs.
4. `ore` iterates the product of `ORE_LEVELS` and `ALL_COLORS`, inserting only entries where `mined` or `stock` exceeds zero.
5. `structures` iterates the entire `STRUCTURES` list so no unrecognized building survives stale references.
6. `commands`, `weapons`, `enhancers`, and `veins` use exact iteration over their current arrays.
7. `mega_veins` deletes any previous entry and writes only when the current state contains one.

Because deletion happens before insertion within the same transaction, partial failures roll back consistently. The trade-off is that this approach always regenerates every child row rather than mutating only changed rows. For a typical player state, that cost is small relative to HTTP latency and settlement work, but extremely large command queues could make future optimization worthwhile if profiling shows `save` becoming hot.

The `delete-orphan` strategy is safe only because the repository clears everything by `player_id` before reinserting. Code that inserts child rows outside `save` would risk leaving unmatched records.

**Section sources**
- [repo.ts:39-261](../../../apps/server/src/repo.ts#L39-L261)

### Versioning and forward-compatibility rules

| Rule | Location | Consequence |
| --- | --- | --- |
| Tables use `CREATE TABLE IF NOT EXISTS` | `db.ts` schema block | A second startup never recreates the schema |
| Missing columns use `PRAGMA table_info` | `db.ts` migration section | Older deployments add only the columns they lack |
| Booleans are typed coercively | `repo.ts` load path | Old `INTEGER` columns behave correctly before and after `auto_tap`/`auto_scan` coercion changes |
| Serialized JSON is guarded | `repo.ts` parse helpers | Malformed or evolved objects return safe fallbacks instead of crashing requests |
| Orphan-deletion fan-out | `repo.ts` save path | Deleted in-memory items disappear without needing `deleted_at` markers |
| External identity is unique | `UNIQUE(platform, platform_uid)` | Re-registration preserves no conflicting identity pairs |
| Singleton tables enforce cardinality | `season.id CHECK`, `mega_veins.player_id PRIMARY KEY` | Business invariants are partly guaranteed by storage |

For a new persistence field, the required sequence is:

1. Declare the column in the `CREATE TABLE` block with an appropriate default.
2. Add a corresponding `PRAGMA table_info` branch if the column might not exist on existing databases.
3. Include the field in `load`'s fan-in mapping.
4. Include the field in `save`'s positional `UPDATE players` statement.
5. If the field is JSON, supply a `parseStored` fallback and `valid` predicate.
6. Treat any legacy raw value through the clamp-and-transfer pattern used by the processor migration.

A frequent implementation error is adding only the `PRAGMA` branch without updating `load` and `save`, which produces silent `undefined` fields rather than helpful runtime failures.

**Section sources**
- [db.ts:8-163](../../../apps/server/src/db.ts#L8-L163)
- [repo.ts:17-261](../../../apps/server/src/repo.ts#L17-L261)

### Index usage

| Index | Columns | Usage |
| --- | --- | --- |
| `idx_players_faction_drill` | `(faction, drill)` | Supports checks that scan players by faction drill state |
| `idx_sessions_created_at` | `(created_at)` | Speeds periodic cleanup performed alongside session writes |

All other lookups depend on declared primary keys or `UNIQUE` constraints.

## Dependency Analysis

Persistence depends on shared constants rather than duplicating validation lists. Ore levels, ore colors, structure identifiers, and lifecycle helpers flow from `@novus/shared`, keeping the in-memory model, repository loops, and UI concepts aligned. Session lifetime bounds come from `apps/server/src/config.ts`.

```mermaid
graph LR
  DB["db.ts openDb"] --> SHAREDCFG["@novus/shared constants"]
  REPO["repo.ts"] --> SHAREDCFG
  REPO --> SHAREDTYPES["@novus/shared types"]
  REPO --> CONFIG["config.ts SESSION_TTL_MS"]
  REPO --> SQLITE["better-sqlite3"]
  DB --> SQLITE
```

**Diagram sources**
- [repo.ts:1-16](../../../apps/server/src/repo.ts#L1-L16)
- [db.ts:1](../../../apps/server/src/db.ts#L1)

The strongest coupling is between the literal position of parameters in `save` and the order of columns in its `UPDATE players` statement. Because the statement is a template string rather than a named-parameter query, adding a field at any point other than the end risks misalignment unless every intermediate parameter remains intact. A safer long-term alternative is a named-parameter update or a builder function generating parameter lists, but the current approach is readable and acceptable given the small number of player columns.

**Section sources**
- [repo.ts:179-178](../../../apps/server/src/repo.ts#L179-L178)

## Performance Considerations

WAL journal mode improves several areas:

- **Crash recovery.** Partial pages from an aborted write do not corrupt the main database file.
- **Reader concurrency.** Readers see a snapshot committed at transaction boundary instead of blocking writers.
- **Checkpoint efficiency.** Checkpoints run lazily rather than blocking writes for every commit.

Several design choices reduce database pressure:

- Empty ore cells are skipped, avoiding thousands of zero-valued rows.
- The `unique` constraint on `(platform, platform_uid)` prevents duplicate identities without a separate existence check.
- Foreign keys are enabled once, enabling cascade deletions without manual cascades from application code.
- `load` reads child rows using prepared statements per child table rather than individual queries per row.
- `ore` iteration only emits entries with positive `mined` or `stock` totals.

Potential bottlenecks appear where `save` performs a total replacement. If command queues grow unusually large or ore grids expand significantly, the `DELETE`-then-insert cycle may exceed per-request latency budgets. At that scale, an optimistic-diff write or batched UPSERT approach would require careful handling of the `primary key` conflict behavior currently relied upon for clean reinsertion.

## Troubleshooting Guide

| Symptom | Likely cause | Resolution |
| --- | --- | --- |
| `player not found` after a fresh process start | File path differs across deployment or bootstrap resets `DB_PATH` | Verify the caller resolves the intended file and that `data/novus.sqlite` persists |
| Missing `big`, `color`, `radar`, `auto_scan`, `ready_at`, `processor*`, or `daily_*` columns on restart | Database was created by an older binary | Run the latest server once to trigger `PRAGMA table_info` migration guards |
| JSON exception in gameplay handler | `daily_contracts` or `auto_process` contains unexpected bytes | The guards fall back to `generateContracts(drill)` or `null`; investigate the writer that produced malformed JSON |
| Player loads with `undefined` field | Column added to schema but not wired into `load` | Complete all six locations required by the versioning checklist |
| Player lost after an action failure | Parent row written before children, or code bypasses `save` | Keep all mutations inside `repo.save` so the transaction rolls back together |
| Duplicate identity conflicts | `UNIQUE(platform, platform_uid)` violated | Ensure `findPlayerId` gates account creation and that identity normalization matches before insert |
| Stale sessions keep passing authentication | `SESSION_TTL_MS` too large or cleanup call skipped | Confirm session cleanup runs before insertion and that bounded `now` is applied |
| Cascade delete fails | Foreign keys were somehow disabled | Ensure `foreign_keys = ON` runs before DML and that no connection overrides it |
| Legacy processor row still present | Migration did not run | Force another startup or manually run the clamp-to-1..5 transfer and delete; verify the resulting `processor_auto` value |
| Old `veins` rows lack `big` or `color` | New deployment created a partially migrated database | Reopen with the updated binary; the guards add columns with safe defaults |

The most common root cause of persistence bugs is schema drift: newer code expects columns that old `.sqlite` files lack. Prefer adding a migration guard or a safe default in `load` rather than assuming the column exists. Similarly, prefer explicit `null` handling around JSON fields so that a corrupted record degrades features instead of terminating the request.

**Section sources**
- [db.ts:107-163](../../../apps/server/src/db.ts#L107-L163)
- [repo.ts:21-178](../../../apps/server/src/repo.ts#L21-L178)

## Conclusion

Novus9’s persistence layer separates responsibility cleanly: `db.ts` owns connection policy, schema evolution, and global seeds, while `repo.ts` owns bidirectional mapping between `PlayerState` and relational rows. Transactions wrap both account creation and per-request saves, making them the smallest consistent unit. Forward compatibility is achieved by defensive schema inspection, clamping for legacy values, and JSON validators that degrade gracefully. WAL journal mode provides crash safety for single-process SQLite usage, and `onDelete cascade` keeps player ownership consistent across nearly every table.

Future changes should continue the existing conventions: idempotent `CREATE`/`ADD COLUMN` guards, canonical `delete-then-reinsert` saving, typed JSON validation, clamping for legacy numbers, and conservative boolean coercion. Following these rules keeps older databases operable and keeps runtime behavior predictable when deployed versions differ from stored state.