# Asteroid Generator: Seed-Based Shape & Vein Nodes

<cite>
**Referenced Files in This Document**
- [shared/src/asteroid/index.ts](file://shared/src/asteroid/index.ts)
- [shared/src/asteroid/shape.ts](file://shared/src/asteroid/shape.ts)
- [shared/src/asteroid/nodes.ts](file://shared/src/asteroid/nodes.ts)
- [shared/src/asteroid/types.ts](file://shared/src/asteroid/types.ts)
- [shared/src/asteroid/tuning.ts](file://shared/src/asteroid/tuning.ts)
- [shared/test/asteroid.test.ts](file://shared/test/asteroid.test.ts)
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

This document describes the **Asteroid Generator**, a deterministic procedural module that turns a player id into a unique 2.5D asteroid body and a list of "vein nodes" — positions where mining veins can be placed. Previously, the mine field was drawn from a static sprite and vein locations came from a fixed array; now every player receives an asteroid whose shape and vein positions are derived solely from their player id via an FNV-1a hash seed.

The generator is intentionally pure and stateless: it consumes only a random-number sequence (via `mulberry32`) and configuration constants, never touching DOM, Phaser, or the file system. This guarantees that both client and server compute identical shapes for the same seed, which is essential because vein indices travel over the wire inside gameplay commands.

Key outputs:

- **`asteroidSeed(playerId)`** — stable 32-bit unsigned integer from the player id string.
- **`asteroidShape(seed)`** — outline, craters, node list, and a relief-height function.
- **`asteroidNodeCount(seed)`** — how many vein slots the asteroid has.
- **`asteroidStartingNodes(seed)`** — indices of the first vein slots handed to a new player.
- **`fallbackNodes(craters, count, taken)`** — deterministic placement fallback when random sampling cannot find enough spots.

## Project Structure

The generator now lives as a folder under the shared TypeScript library (`shared/src/asteroid/`) so that the game client (Phaser-based rendering) and the Node.js server both import the same logic through a single barrel export. The top-level re-export in `shared/src/asteroid/index.ts` forwards all public symbols (`asteroidSeed`, `asteroidShape`, `asteroidNodeCount`, `asteroidStartingNodes`, plus the types and tuning constants), keeping external import paths unchanged for consumers such as the tests and sibling simulation modules.

| File | Responsibility |
|---|---|
| `shared/src/asteroid/index.ts` | Barrel re-export: `export *` from `tuning`, `types`, `shape`, `nodes` |
| `shared/src/asteroid/shape.ts` | Public API: `asteroidSeed`, `asteroidShape`, `asteroidNodeCount`, `asteroidStartingNodes`; re-exports `AsteroidNode`, `AsteroidCrater`, `AsteroidShape` |
| `shared/src/asteroid/nodes.ts` | Deterministic placement algorithm: `placeNodes` (random sampling with rejection) and `fallbackNodes` (golden-angle ring rescue) |
| `shared/src/asteroid/types.ts` | Interfaces `AsteroidNode`, `AsteroidCrater`, `AsteroidShape` |
| `shared/src/asteroid/tuning.ts` | All tunable constants: `ASTEROID_*` tuning knobs, terrain waves, and fallback parameters |
| `shared/src/config.ts` | Cross-cutting constant `STARTING_VEIN_COUNT`, still imported by `shape.ts` |
| `shared/src/rng.ts` | `mulberry32` PRNG used by the generator |
| `shared/test/asteroid.test.ts` | Determinism, bounds, clearance, fallback, and heavy-crater stress coverage |

```mermaid
graph TB
    subgraph "shared/asteroid (organized folder)"
        IDX["index.ts<br/>barrel re-export"]
        SHP["shape.ts<br/>public API + RNG-driven generation"]
        NDS["nodes.ts<br/>placeNodes + fallbackNodes"]
        TYP["types.ts<br/>AsteroidNode / Crater / Shape"]
        Tun["tuning.ts<br/>ASTEROID_* constants"]
    end
    subgraph "shared root"
        CFG["config.ts<br/>STARTING_VEIN_COUNT"]
        RNG["rng.ts<br/>mulberry32"]
    end
    subgraph "server"
        APP["apps/server/src/app.ts<br/>vein index validation"]
    end
    subgraph "client"
        BODY["apps/client/src/scenes/asteroidBody.ts<br/>render 2.5D shape"]
        MINE["apps/client/src/scenes/MineScene.ts<br/>draw backdrop + bodies"]
    end
    subgraph "tests"
        T_AST["test/asteroid.test.ts"]
    end
    IDX --> SHP
    IDX --> NDS
    IDX --> TYP
    IDX --> Tun
    CFG --> SHP
    RNG --> SHP
    SHP --> NDS
    SHP --> T_AST
    SHP --> APP
    SHP --> BODY
    BODY --> MINE
```

**Diagram sources**
- [shared/src/asteroid/index.ts:1-4](file://shared/src/asteroid/index.ts#L1-L4)
- [shared/src/asteroid/shape.ts:1-108](file://shared/src/asteroid/shape.ts#L1-L108)
- [shared/src/asteroid/nodes.ts:1-100](file://shared/src/asteroid/nodes.ts#L1-L100)
- [shared/src/asteroid/types.ts:1-24](file://shared/src/asteroid/types.ts#L1-L24)
- [shared/src/asteroid/tuning.ts:1-63](file://shared/src/asteroid/tuning.ts#L1-L63)

## Core Components

### Type model

Three interfaces describe everything the generator produces and live in their own file so they can be imported independently:

| Symbol | Purpose | Notable fields / behavior |
|---|---|---|
| `AsteroidNode` | A spot where a vein may stand | `x`, `y` as fractions of the asteroid radius |
| `AsteroidCrater` | A dent on the upper face | `x`, `y` plus `r` (crater radius in fraction of radius) |
| `AsteroidShape` | Complete description of the body and vein map | `seed`, `outline`, `craters`, `nodes`, and a `heightAt(x,y): number` method returning -1..1 |

The `heightAt` method is included directly on `AsteroidShape` rather than exposed separately, so callers always receive a self-describing object whose relief function agrees with the phases baked during construction. The interface is defined in `types.ts` and re-exported from `shape.ts` alongside the implementation.

### Public functions

**`asteroidSeed(playerId: string): number`** implements FNV-1a over the player id character codes, starting from `2166136261` and folding with `Math.imul(hash, 16777619)`, finally masked with `>>> 0`. It is deliberately chosen to match the existing hash used elsewhere in the project (`baseScene.ts`), so behavior stays consistent.

**`asteroidShape(seed: number): AsteroidShape`** builds the whole shape. Its documented call contract fixes the order of `rng.next()` consumption as **outline → craters → node count → nodes → phase offsets**; changing this order changes every subsequent shape. The function emits:

1. **Outline** — `ASTEROID_OUTLINE_POINTS` (= 22) vertices, angle spacing `2π/22` with ±0.07 rad jitter, radius `ASTEROID_OUTLINE_RADIUS_MIN + rng() * ASTEROID_OUTLINE_RADIUS_SPAN` (0.86 + rng() * 0.15).
2. **Craters** — a random count between `ASTEROID_CRATERS_MIN` and `ASTEROID_CRATERS_MAX` (3–5) chosen uniformly around the disk at distance `ASTEROID_CRATER_DISTANCE_MIN + rng() * ASTEROID_CRATER_DISTANCE_SPAN` (0.16 + rng() * 0.48) from center, with vertical squashing (`y = sin(angle) * distance * ASTEROID_CRATER_SQUASH`) so indentations land on the flattened upper face; radii `ASTEROID_CRATER_RADIUS_MIN + rng() * ASTEROID_CRATER_RADIUS_SPAN` (0.11 + rng() * 0.12).
3. **Nodes** — delegated to `placeNodes(rng, craters, nodeCount)`, which samples candidates uniformly by area inside a disk of radius `ASTEROID_NODE_RADIUS` (using `sqrt(rng())` for uniform disk distribution) up to `ASTEROID_NODE_ATTEMPTS` (900) attempts. Each candidate is rejected if it lands inside any crater (distance < `crater.r * ASTEROID_CRATER_CLEARANCE`) or within `ASTEROID_NODE_MIN_DISTANCE` of an already-taken node. If the loop ends short, `fallbackNodes(...)` is appended deterministically without consuming RNG.
4. **Relief phases** — two phases `phaseA`, `phaseB` in `[0, 2π)` consumed last, then bound into `heightAt`.

**`asteroidNodeCount(seed: number): number`** simply delegates to `asteroidShape(seed).nodes.length`, giving callers a cheap way to learn slot capacity without allocating the full shape.

**`asteroidStartingNodes(seed: number): number[]`** returns the indices of the first `min(STARTING_VEIN_COUNT, nodes.length)` generated nodes — i.e., the first N indices `0..count-1`. The *indices* themselves do not depend on the seed (always the prefix of the generation order), but the *positions* those indices refer to do, because different seeds produce different node orders and coordinates. New players therefore get exactly `STARTING_VEIN_COUNT` (= 2) veins placed at physically distinct, seed-dependent locations.

### Configuration constants

Tunable shape parameters live in `shared/src/asteroid/tuning.ts`:

| Constant | Value | Meaning |
|---|---|---|
| `ASTEROID_OUTLINE_POINTS` | 22 | Outline vertex count |
| `ASTEROID_OUTLINE_JITTER` | 0.14 | Vertex angle spread |
| `ASTEROID_OUTLINE_RADIUS_MIN` | 0.86 | Minimum outline radius |
| `ASTEROID_OUTLINE_RADIUS_SPAN` | 0.15 | Outline radius variation |
| `ASTEROID_CRATERS_MIN` | 3 | Minimum craters |
| `ASTEROID_CRATERS_MAX` | 5 | Maximum craters |
| `ASTEROID_CRATER_DISTANCE_MIN` | 0.16 | Closest crater center to center |
| `ASTEROID_CRATER_DISTANCE_SPAN` | 0.48 | Extra crater distance range |
| `ASTEROID_CRATER_RADIUS_MIN` | 0.11 | Smallest crater radius |
| `ASTEROID_CRATER_RADIUS_SPAN` | 0.12 | Crater radius variation |
| `ASTEROID_CRATER_SQUASH` | 0.78 | Vertical squash of crater centers |
| `ASTEROID_CRATER_CLEARANCE` | 1.4 | Node must be this many crater-radii away from crater centers |
| `ASTEROID_NODES_MIN` | 9 | Minimum vein slots per asteroid |
| `ASTEROID_NODES_MAX` | 13 | Maximum vein slots per asteroid |
| `ASTEROID_NODE_RADIUS` | 0.74 | Maximum node distance from center |
| `ASTEROID_NODE_MIN_DISTANCE` | 0.2 | Minimum separation between nodes |
| `ASTEROID_NODE_ATTEMPTS` | 900 | Random-sample attempt cap before fallback |
| `ASTEROID_FALLBACK_STEPS` | 72 | Candidates checked per ring |
| `ASTEROID_FALLBACK_RINGS` | 64 | Number of concentric rings tried |
| `ASTEROID_FALLBACK_RING_OFFSET` | 0.618 | Per-ring angular offset |
| `ASTEROID_FALLBACK_GAP_FACTOR` | 1.05 | Ring gap factor above minimum node distance |
| `ASTEROID_FALLBACK_RADIUS_MARGIN` | 1e-9 | Edge-margin for rounding safety |
| `ASTEROID_TERRAIN_MAIN` | 0.55 | Relief main wave amplitude |
| `ASTEROID_TERRAIN_FREQ_X` / `Y` | 1.6 / 1.25 | Main wave frequencies |
| `ASTEROID_TERRAIN_CROSS` / `CROSS_FREQ` | 0.25 / 2.4 | Diagonal relief wave amplitude and frequency |

The remaining balance constants such as `MAX_VEINS`, `VEIN_TAPS_MIN/MAX`, and `BIG_VEIN_*` stay untouched in `shared/src/config.ts` so the overall economy does not shift; what changed is where the generator-specific constants live. The one cross-module value the generator imports is `STARTING_VEIN_COUNT` from `shared/src/config.ts`, which gates how many initial veins a new player receives.

**Section sources**
- [shared/src/asteroid/shape.ts:14-108](file://shared/src/asteroid/shape.ts#L14-L108)
- [shared/src/asteroid/tuning.ts:1-63](file://shared/src/asteroid/tuning.ts#L1-L63)
- [shared/src/asteroid/types.ts:1-24](file://shared/src/asteroid/types.ts#L1-L24)

## Architecture Overview

The generator sits at the boundary between deterministic game data and visual presentation. Below shows the runtime data flow from a player id through generation to a rendered body, using the organized module layout.

```mermaid
sequenceDiagram
    participant Client as "Client (asteroidBody.ts)"
    participant Server as "Server (app.ts)"
    participant Gen as "shape.ts"
    participant Place as "nodes.ts"
    participant Rng as "rng.ts (mulberry32)"
    participant Tun as "tuning.ts"
    participant Cfg as "config.ts"

    Client->>Gen: asteroidSeed(playerId)
    Gen->>Rng: mulberry32(hash)
    Gen-->>Client: seed

    Client->>Gen: asteroidShape(seed)
    Gen->>Tun: read ASTEROID_* constants
    Gen->>Rng: next() x times (outline/craters/nodes/phases)
    Gen->>Place: placeNodes(rng, craters, nodeCount)
    alt not enough candidates
        Place->>Place: fallbackNodes(...)
    end
    Gen-->>Client: AsteroidShape

    Server->>Gen: asteroidSeed(playerId)
    Server->>Gen: asteroidNodeCount(seed)
    Server-->>Client: accepted tap result
```

**Diagram sources**
- [shared/src/asteroid/shape.ts:1-108](file://shared/src/asteroid/shape.ts#L1-L108)
- [shared/src/asteroid/nodes.ts:1-100](file://shared/src/asteroid/nodes.ts#L1-L100)
- [shared/src/asteroid/tuning.ts:1-63](file://shared/src/asteroid/tuning.ts#L1-L63)

## Detailed Component Analysis

### `asteroidSeed` — deterministic player→shape mapping

`asteroidSeed` is the single point of truth tying a logical player identity to a geometric asteroid. Because it uses plain `charCodeAt` iteration and bitwise operations, it is trivially reproducible across JS engines and platforms. Tests assert that `"player-1"` and `"player-2"` produce unequal seeds, while re-hashing the same id returns identical results.

### `asteroidShape` — the main pipeline

The shape builder follows a strict sequential RNG contract. Each step consumes a predetermined number of `rng.next()` calls:

1. Outline: exactly 22 calls (angle jitter and radius per vertex).
2. Craters: one call to pick the crater count, then three calls per crater (angle, radial distance, radius).
3. Nodes: delegated to `placeNodes`, which makes the target-count call internally plus rejection checks up to the attempt cap.
4. Relief phases: two final calls.

Reordering these steps would silently change the output, which is why the order is documented as part of the public contract rather than an internal detail.

#### Placement rejection and the hard cap

The node-sampling loop caps at `ASTEROID_NODE_ATTEMPTS` (= 900). If the loop terminates before reaching `nodeCount`, `placeNodes` immediately invokes `fallbackNodes` to fill the gap. The fallback path consumes **no** RNG, so relief phases remain unaffected regardless of whether the fast path succeeded.

```mermaid
flowchart TD
    Start(["asteroidShape(seed)"]) --> MakeRng["Create mulberry32(seed)"]
    MakeRng --> Outline["Build outline vertices (22)"]
    Outline --> Craters["Pick 3-5 craters from RNG"]
    Craters --> Place["placeNodes(rng, craters, nodeCount)"]
    Place --> Enough{"nodes.length >= nodeCount?"}
    Enough -->|Yes| Phases["Read phaseA and phaseB from RNG"]
    Enough -->|No| Fallback["fallbackNodes(craters, missing, taken)"]
    Fallback --> Phases
    Phases --> Return(["Return {seed, outline, craters, nodes, heightAt}"])
```

**Diagram sources**
- [shared/src/asteroid/shape.ts:40-108](file://shared/src/asteroid/shape.ts#L40-L108)
- [shared/src/asteroid/nodes.ts:35-67](file://shared/src/asteroid/nodes.ts#L35-L67)

### `placeNodes` and `fallbackNodes` — random sample plus deterministic rescue

The placement logic was separated from the shape builder into its own module so the two concerns can be tested and reasoned about independently.

**`placeNodes(rng, craters, count)`** performs the rejection-sampling pass:

- Loops while fewer than `count` nodes exist and the attempt budget remains, drawing `angle = rng.next() * 2π` and `distance = sqrt(rng.next()) * ASTEROID_NODE_RADIUS`.
- Rejects candidates that fall inside a crater or closer than `ASTEROID_NODE_MIN_DISTANCE` to an already-placed node.
- When the budget is exhausted short, appends the rescue set returned by `fallbackNodes(craters, count - nodes.length, nodes)`.

**`fallbackNodes(craters, count, taken = [])`** is a fully deterministic, side-effect-free algorithm:

- Iterates concentric rings outward from `ASTEROID_NODE_RADIUS` using a gap of `ASTEROID_NODE_MIN_DISTANCE * ASTEROID_FALLBACK_GAP_FACTOR` (1.05), so adjacent rings naturally keep candidates far apart.
- Within each ring, scans `ASTEROID_FALLBACK_STEPS` (= 72) angles spaced by the golden angle (`π·(3−√5)`), offset by a per-ring `ASTEROID_FALLBACK_RING_OFFSET` (0.618) so rings do not collide.
- Rejects a candidate if it violates the crater clearance rule or is closer than `ASTEROID_NODE_MIN_DISTANCE` to any already-taken node (including nodes passed in via `taken`).
- Throws an error containing the shortfall count if the target cannot be reached after exhausting all rings — this is a deliberate fail-fast instead of a silent downgrade, protecting invariants and vein index validity.

The test suite exercises heavy crater configurations, including a hand-picked "five big craters covering the center" case that forces the fallback to place 13 nodes while honoring clearance and node-spacing rules. It also asserts that pre-existing nodes from `taken` are respected and that the function throws a message matching `/не удалось разместить/` under impossible conditions.

#### Why golden angle matters

The golden angle distributes angular samples as evenly as possible around a circle, avoiding clumping that would leave large gaps unsearched. Combined with the ring offset, the overall pattern resembles a near-optimal low-discrepancy point set — important because the same algorithm is expected to work reliably across arbitrary crater layouts produced by other players' seeds.

```mermaid
flowchart TD
    FStart(["fallbackNodes(craters, count, taken)"]) --> Init["Copy taken -> nodes<br/>target = taken.length + count"]
    Init --> RingLoop{"ring < 64 && nodes < target?"}
    RingLoop -->|No| CheckFull{"nodes.length == target?"}
    CheckFull -->|Yes| OK(["Return nodes.slice(taken.length)"])
    CheckFull -->|No| Error(["throw Error('...не удалось разместить...')"])
    RingLoop -->|Yes| CalcRadius["radius = NODE_RADIUS - ring*gap - RADIUS_MARGIN"]
    CalcRadius --> RadiusOk{"radius > 0?"}
    RadiusOk -->|No| IncrementRing["ring++"] --> RingLoop
    RadiusOk -->|Yes| StepLoop{"step < 72 && nodes < target?"}
    StepLoop -->|No| IncrementRing
    StepLoop -->|Yes| AngleCalc["angle = (step*GOLDEN_ANGLE + ring*RING_OFFSET) % 2PI"]
    AngleCalc --> Point["x = cos(angle)*radius<br/>y = sin(angle)*radius"]
    Point --> FitCheck{"nodeFits(craters, nodes, x, y)?"}
    FitCheck -->|No| StepInc["step++"] --> StepLoop
    FitCheck -->|Yes| Push["nodes.push({x,y})"] --> StepLoop
```

**Diagram sources**
- [shared/src/asteroid/nodes.ts:28-100](file://shared/src/asteroid/nodes.ts#L28-L100)

### Veins become indices into the node list

The crucial integration change is that veins no longer store world-space positions; they store an **index into `AsteroidShape.nodes`**. The public `Vein.spot` field keeps its original name and wire format (stored under `veins.spot`), but its semantics changed from "position in a static array" to "index into the per-player generated list."

Consequences throughout the stack:

| Area | Change |
|---|---|
| `sim/state.ts` | `createPlayerState(id, ...)` sets `veins: startingVeins(asteroidSeed(id))` — the seed comes from the same `id` everywhere |
| `sim/veins.ts` | `startingVeins(seed)` picks two veins on `asteroidStartingNodes(seed)`; `freeVeinSpots(state)` enumerates `0..nodeCount-1` excluding occupied and megavein spots; `scanVein` selects freely among them |
| `sim/megavein.ts` | `rollMegaVein` and `createMegaVein` drop the explicit `spotCount` argument — the allowed spots are always supplied by `freeVeinSpots` |
| `server/app.ts` | Tap validation checks `asteroidNodeCount(asteroidSeed(playerId))` instead of the old static spot list, using `playerId` available before state load |
| `client/store.ts` and HUD | Tap mechanism unchanged; HUD prints `Жилы: N/MAX_VEINS` as before |

Because vein indices are derived purely from the seed, both client and server agree on what `{ spot }` means without ever exchanging coordinates.

```mermaid
classDiagram
    class AsteroidNode {
        +number x
        +number y
    }
    class AsteroidCrater {
        +number x
        +number y
        +number r
    }
    class AsteroidShape {
        +number seed
        +array outline
        +array craters
        +array~AsteroidNode~ nodes
        +heightAt(x, y) number
    }
    class Vein {
        +number spot
    }
    AsteroidShape "1" o-- "*" AsteroidNode : "contains"
    AsteroidShape "1" o-- "*" AsteroidCrater : "has"
    Vein ..> AsteroidShape : "spot indexes into .nodes"
```

**Diagram sources**
- [shared/src/asteroid/types.ts:1-24](file://shared/src/asteroid/types.ts#L1-L24)

**Section sources**
- [shared/src/asteroid/shape.ts:40-108](file://shared/src/asteroid/shape.ts#L40-L108)
- [shared/src/asteroid/nodes.ts:1-100](file://shared/src/asteroid/nodes.ts#L1-L100)

## Dependency Analysis

The generator has a very shallow dependency graph organized behind a clean internal boundary.

```mermaid
graph LR
    Tun["tuning.ts<br/>ASTEROID_* + terrain constants"]
    Cfg["config.ts<br/>STARTING_VEIN_COUNT"]
    RNG["rng.ts<br/>mulberry32"]
    TYP["types.ts<br/>interfaces"]
    SHP["shape.ts<br/>public API"]
    PL["nodes.ts<br/>placeNodes + fallbackNodes"]
    IDX["index.ts<br/>barrel re-export"]
    VeinsSim["sim/veins.ts"]
    StateMod["sim/state.ts"]
    Mega["sim/megavein.ts"]
    ServerApp["server/app.ts"]
    Body["scenes/asteroidBody.ts"]
    Test["test/asteroid.test.ts"]

    Tun --> SHP
    Tun --> PL
    Cfg --> SHP
    RNG --> SHP
    TYP --> SHP
    TYP --> PL
    SHP --> PL
    SHP --> T_AST
    SHP --> VeinsSim
    SHP --> StateMod
    SHP --> Mega
    SHP --> ServerApp
    SHP --> Body
    PL --> Test
    IDX --> SHP
    IDX --> PL
    IDX --> TYP
    IDX --> Tun
```

**Diagram sources**
- [shared/src/asteroid/index.ts:1-4](file://shared/src/asteroid/index.ts#L1-L4)
- [shared/src/asteroid/shape.ts:1-20](file://shared/src/asteroid/shape.ts#L1-L20)
- [shared/src/asteroid/nodes.ts:1-14](file://shared/src/asteroid/nodes.ts#L1-L14)

Coupling characteristics:

- **Tuning → generator**: only constant reads, no reverse reference — clean pull dependency.
- **Generator → fallback**: the only internal sibling import; the interface is a pair of arrays of `AsteroidNode`, kept minimal.
- **Generator → PRNG**: abstracts randomness behind `mulberry32`, keeping the rest of the simulation independent.
- **Reverse consumers** (`sim/veins.ts`, `sim/state.ts`, `sim/megavein.ts`, `server/app.ts`, client scenes): all consume exported symbols through the barrel re-export; none modify the generator, preserving purity.

Potential risk areas worth monitoring:

- The RNG call-order contract is implicit documentation in source comments rather than an enforced invariant; any refactor that shuffles generation steps needs audit against the spec.
- The fallback `throw` is intentionally loud but means callers wrapping node allocation must handle exceptions (the generator itself calls it only during its own fallback path, so it remains an internal guard).
- `ASTEROID_NODE_RADIUS` and `ASTEROID_NODE_MIN_DISTANCE` together constrain the usable disk area; reducing either raises the probability of falling back, increasing worst-case computation.

**Section sources**
- [shared/src/asteroid/index.ts:1-4](file://shared/src/asteroid/index.ts#L1-L4)
- [shared/src/asteroid/nodes.ts:1-14](file://shared/src/asteroid/nodes.ts#L1-L14)
- [shared/test/asteroid.test.ts:1-168](file://shared/test/asteroid.test.ts#L1-L168)

## Performance Considerations

Several choices aim at predictable, bounded performance:

- **Fixed node attempt cap (`ASTEROID_NODE_ATTEMPTS` = 900)** prevents pathological inputs from blocking indefinitely. In practice the dense random sampling fills the disk quickly; only extremely heavy crater overlaps approach the limit, at which point the fallback completes deterministically.
- **`asteroidNodeCount` avoids full allocation** by returning `.nodes.length` — useful hot paths (such as server-side tap validation) that need only capacity.
- **Fallback skips the entire `rng` stream** so that the phase offsets remain identical whether the fast path succeeded or fallback was invoked; this sidesteps recomputation and preserves determinism guarantees.
- **Golden-angle scanning is O(steps × rings)** with tiny inner loops doing `Math.hypot` comparisons; with `ASTEROID_FALLBACK_STEPS = 72` and up to 64 rings, the worst case is roughly 4,608 distance checks per fallback call — trivial relative to rendering or network round-trips.
- **Crater containment check iterates all craters** per candidate; with at most 5 craters and ≤ 900 candidates this is negligible.

The most expensive branch is actually node creation (the rejection loop), dominated by repeated `hypot` calls against the growing `nodes` array — O(attempts × current_nodes). This is linear per sample and fully acceptable given the small bounds.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common problems and their diagnostics, tied to the test coverage that guards them:

| Symptom | Likely cause | Diagnostic |
|---|---|---|
| Two players see identical asteroids | Wrong seeding — not using `asteroidSeed(playerId)` consistently | Run the determinism test; hashes of distinct ids must differ |
| A player reports missing veins or crashes on old save data | Legacy vein index out of range | `asteroidNodeCount` should reflect actual `nodes.length`; ensure clients and server share the same seed derivation |
| Very few or zero nodes placed | Heavy crater overlap saturating the 900-attempt budget | The fallback is designed to recover; if it still fails, the crate will throw explicitly |
| Fallback throws `Астероид: не удалось разместить ...` | Impossibly dense crater set covering the whole disk | The test covers this exact scenario via the heavy-crater fixture |
| Node-to-node distances inconsistent | Floating-point rounding near the tolerance | Tests use `>= ASTEROID_NODE_MIN_DISTANCE - 1e-9` and accept `1e-9` slack around crater clearance |
| Relief bumps misaligned with vein projections | RNG order changed, shifting `phaseA`/`phaseB` | Keep the documented call order (outline → craters → nodes → phases); compare `heightAt` across runs |

To add confidence around new placements or constants, follow the existing patterns: include a heavy-crater-style stress fixture, verify clearance and bounds, and assert determinism by comparing two consecutive invocations with identical inputs.

**Section sources**
- [shared/test/asteroid.test.ts:88-168](file://shared/test/asteroid.test.ts#L88-L168)
- [shared/src/asteroid/nodes.ts:68-100](file://shared/src/asteroid/nodes.ts#L68-L100)

## Conclusion

The Asteroid Generator replaces a static sprite and fixed vein list with a compact, pure, seed-driven procedure that yields one unique asteroid per player. Three pieces glue it into the wider system:

1. **Seeding** via FNV-1a over the player id gives a stable 32-bit key identical on client and server.
2. **Generation** builds outline, craters, and node slots deterministically from a strict RNG call order, falling back to a golden-angle ring scan when random sampling is blocked by terrain.
3. **Integration** converts veins from world-space positions to indices into `AsteroidShape.nodes`, keeping the wire format (`spot`) unchanged while letting position, count, and starting placement all follow from the seed.

Organizing the module into `shared/src/asteroid/{shape,nodes,types,tuning,index}` keeps related concerns together — public API, placement algorithms, type definitions, and tuning constants — while exposing a flat surface through the barrel re-export so external consumers continue to import the same symbols. The design keeps balance untouched (`MAX_VEINS`, vein taps, chances) and pushes the cost of geometry entirely into a small, test-covered shared module that both halves of the application can trust to agree.

[No sources needed since this section summarizes without analyzing specific files]