---
title: "Asteroid Generator: Seed-Based Shape & Vein Nodes"
source: qoder-repowiki
slug: "asteroid-generator"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "gameplay-systems"
---
# Asteroid Generator: Seed-Based Shape & Vein Nodes

<cite>
**Referenced Files in This Document**
- [asteroid.ts](../../../shared/src/asteroid/shape.ts)
- [asteroid-nodes.ts](../../../shared/src/asteroid/nodes.ts)
- [config.ts](../../../shared/src/config.ts)
- [asteroid.test.ts](../../../shared/test/asteroid.test.ts)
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

This document describes the **Asteroid Generator**, a deterministic procedural module that turns a player id into a unique 2.5D asteroid body and a list of "vein nodes" — positions where mining veins can be placed. Previously, the mine field was drawn from a static sprite and vein locations came from a fixed `VEIN_SPOTS` array; now every player receives an asteroid whose shape and vein positions are derived solely from their player id via an FNV-1a hash seed.

The generator is intentionally pure and stateless: it consumes only a random-number sequence (via `mulberry32`) and configuration constants, never touching DOM, Phaser, or the file system. This guarantees that both client and server compute identical shapes for the same seed, which is essential because vein indices travel over the wire inside gameplay commands.

Key outputs:

- **`asteroidSeed(playerId)`** — stable 32-bit unsigned integer from the player id string.
- **`asteroidShape(seed)`** — outline, craters, node list, and a relief-height function.
- **`asteroidNodeCount(seed)`** — how many vein slots the asteroid has.
- **`asteroidStartingNodes(seed)`** — indices of the first vein slots handed to a new player.
- **`fallbackNodes(craters, count, taken)`** — deterministic placement fallback when random sampling cannot find enough spots.

## Project Structure

The generator lives in the shared TypeScript library so that the game client (Phaser-based rendering) and the Node.js server both import the same logic. The relevant layout is:

| File | Responsibility |
|---|---|
| `shared/src/asteroid.ts` | Public API: `asteroidSeed`, `asteroidShape`, `asteroidNodeCount`, `asteroidStartingNodes`; defines `AsteroidNode`, `AsteroidCrater`, `AsteroidShape` |
| `shared/src/asteroid-nodes.ts` | Deterministic fallback placement algorithm (`fallbackNodes`) |
| `shared/src/config.ts` | `ASTEROID_*` tuning constants and `STARTING_VEIN_COUNT` |
| `shared/src/rng.ts` | `mulberry32` PRNG used by the generator |
| `shared/test/asteroid.test.ts` | Determinism, bounds, clearance, and fallback tests |

```mermaid
graph TB
    subgraph "shared (pure game logic)"
        AST["asteroid.ts<br/>public API + RNG-driven generation"]
        ANO["asteroid-nodes.ts<br/>fallbackNodes deterministic placement"]
        CFG["config.ts<br/>ASTEROID_* constants"]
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
    RNG --> AST
    CFG --> AST
    AST --> ANO
    AST --> T_AST
    AST --> APP
    AST --> BODY
    BODY --> MINE
```

**Diagram sources**
- [asteroid.ts:1-138](../../../shared/src/asteroid/shape.ts#L1-L138)
- [asteroid-nodes.ts:1-63](../../../shared/src/asteroid/nodes.ts#L1-L63)
- [config.ts:200-210](../../../shared/src/config.ts#L200-L210)
- [asteroid.test.ts:1-165](../../../shared/test/asteroid.test.ts#L1-L165)

**Section sources**
- [asteroid.ts:1-138](../../../shared/src/asteroid/shape.ts#L1-L138)
- [config.ts:200-210](../../../shared/src/config.ts#L200-L210)

## Core Components

### Type model

Three interfaces describe everything the generator produces. They are declared at the top of the public module so they can be imported anywhere.

| Symbol | Purpose | Notable fields / behavior |
|---|---|---|
| `AsteroidNode` | A spot where a vein may stand | `x`, `y` as fractions of the asteroid radius |
| `AsteroidCrater` | A dent on the upper face | `x`, `y` plus `r` (crater radius in fraction of radius) |
| `AsteroidShape` | Complete description of the body and vein map | `seed`, `outline`, `craters`, `nodes`, and a `heightAt(x,y): number` method returning -1..1 |

The `heightAt` method is included directly on `AsteroidShape` rather than exposed separately, so callers always receive a self-describing object whose relief function agrees with the phases baked during construction.

### Public functions

**`asteroidSeed(playerId: string): number`** implements FNV-1a over the player id character codes, starting from `2166136261` and folding with `Math.imul(hash, 16777619)`, finally masked with `>>> 0`. It is deliberately chosen to match the existing hash used elsewhere in the project (`baseScene.ts`), so behavior stays consistent.

**`asteroidShape(seed: number): AsteroidShape`** builds the whole shape. Its documented call contract fixes the order of `rng.next()` consumption as **outline → craters → node count → nodes → phase offsets**; changing this order changes every subsequent shape. The function emits:

1. **Outline** — 22 vertices, angle spacing `2π/22` with ±0.07 rad jitter, radius `0.86 + rng() * 0.15`.
2. **Craters** — 3–5 craters chosen uniformly around the disk at distance `0.16 + rng() * 0.48` from center, with vertical squashing (`y = sin(angle) * distance * 0.78`) so indentations land on the flattened upper face; radii `0.11 + rng() * 0.12`.
3. **Nodes** — 9–13 candidate points sampled uniformly by area inside a disk of radius `ASTEROID_NODE_RADIUS` (using `sqrt(rng())` for uniform disk distribution). Each candidate is rejected if it lands inside any crater (distance < `crater.r * ASTEROID_CRATER_CLEARANCE`) or within `ASTEROID_NODE_MIN_DISTANCE` of an already-taken node, up to 900 attempts.
4. **Fallback** — if the loop ends short, `fallbackNodes(...)` is appended deterministically without consuming RNG.
5. **Relief phases** — two phases `phaseA`, `phaseB` in `[0, 2π)` consumed last, then bound into `heightAt`.

**`asteroidNodeCount(seed: number): number`** simply delegates to `asteroidShape(seed).nodes.length`, giving callers a cheap way to learn slot capacity without allocating the full shape.

**`asteroidStartingNodes(seed: number): number[]`** returns the indices of the first `min(STARTING_VEIN_COUNT, nodes.length)` generated nodes — i.e., the first N indices `0..count-1`. The *indices* themselves do not depend on the seed (always the prefix of the generation order), but the *positions* those indices refer to do, because different seeds produce different node orders and coordinates. New players therefore get exactly `STARTING_VEIN_COUNT` (= 2) veins placed at physically distinct, seed-dependent locations.

### Configuration constants

All tunables live in `shared/src/config.ts`:

| Constant | Value | Meaning |
|---|---|---|
| `ASTEROID_NODES_MIN` | 9 | Minimum vein slots per asteroid |
| `ASTEROID_NODES_MAX` | 13 | Maximum vein slots per asteroid |
| `ASTEROID_CRATERS_MIN` | 3 | Minimum craters |
| `ASTEROID_CRATERS_MAX` | 5 | Maximum craters |
| `ASTEROID_NODE_MIN_DISTANCE` | 0.2 | Minimum separation between nodes (fraction of radius) |
| `ASTEROID_NODE_RADIUS` | 0.74 | Maximum node distance from center (fraction of radius) |
| `ASTEROID_CRATER_CLEARANCE` | 1.4 | Node must be this many crater-radii away from crater centers |
| `STARTING_VEIN_COUNT` | 2 | How many veins a new player starts with |

Vein counts such as `MAX_VEINS`, `VEIN_TAPS_MIN/MAX`, and `BIG_VEIN_*` remain untouched so balance does not shift.

**Section sources**
- [asteroid.ts:14-138](../../../shared/src/asteroid/shape.ts#L14-L138)
- [config.ts:200-210](../../../shared/src/config.ts#L200-L210)

## Architecture Overview

The generator sits at the boundary between deterministic game data and visual presentation. Below shows the runtime data flow from a player id through generation to a rendered body.

```mermaid
sequenceDiagram
    participant Client as "Client (asteroidBody.ts)"
    participant Server as "Server (app.ts)"
    participant Gen as "asteroid.ts (generator)"
    participant Rng as "rng.ts (mulberry32)"
    participant Conf as "config.ts"

    Client->>Gen: asteroidSeed(playerId)
    Gen->>Rng: mulberry32(hash)
    Gen-->>Client: seed

    Client->>Gen: asteroidShape(seed)
    Gen->>Conf: read ASTEROID_* constants
    Gen->>Rng: next() x times (outline/craters/nodes/phases)
    Gen->>Gen: fallbackNodes() if under threshold
    Gen-->>Client: AsteroidShape

    Server->>Gen: asteroidSeed(playerId)
    Server->>Gen: asteroidNodeCount(seed)
    Server-->>Client: accepted tap result
```

**Diagram sources**
- [asteroid.ts:1-138](../../../shared/src/asteroid/shape.ts#L1-L138)
- [asteroid-nodes.ts:1-63](../../../shared/src/asteroid/nodes.ts#L1-L63)
- [config.ts:200-210](../../../shared/src/config.ts#L200-L210)

## Detailed Component Analysis

### `asteroidSeed` — deterministic player→shape mapping

`asteroidSeed` is the single point of truth tying a logical player identity to a geometric asteroid. Because it uses plain `charCodeAt` iteration and bitwise operations, it is trivially reproducible across JS engines and platforms. Tests assert that `"player-1"` and `"player-2"` produce unequal seeds, while re-hashing the same id returns identical results.

### `asteroidShape` — the main pipeline

The shape builder follows a strict sequential RNG contract. Each step consumes a predetermined number of `rng.next()` calls:

1. Outline: exactly 22 calls (angle jitter and radius per vertex).
2. Craters: one call to pick the crater count, then three calls per crater (angle, radial distance, radius).
3. Nodes: one call for the target count, then up to ~900×2 calls for rejection testing.
4. Relief phases: two final calls.

Reordering these steps would silently change the output, which is why the order is documented as part of the public contract rather than an internal detail.

#### Placement rejection and the hard cap

The node-sampling loop caps at 900 attempts. If the loop terminates before reaching `nodeCount`, the caller gets fewer nodes than requested. Rather than silently producing an undersized set (which would break legacy vein index validity), the code immediately invokes `fallbackNodes` to fill the gap. The fallback path consumes **no** RNG, so relief phases are unaffected.

```mermaid
flowchart TD
    Start(["asteroidShape(seed)"]) --> MakeRng["Create mulberry32(seed)"]
    MakeRng --> Outline["Build 22 outline vertices"]
    Outline --> Craters["Pick 3-5 craters (rng.next)"]
    Craters --> NodesLoop["Sample 9-13 nodes with rejection (<=900 attempts)"]
    NodesLoop --> Enough{"nodes.length >= nodeCount?"}
    Enough -->|Yes| Phases["Read phaseA and phaseB from RNG"]
    Enough -->|No| Fallback["fallbackNodes(craters, missing, taken)"]
    Fallback --> Phases
    Phases --> Return(["Return {seed, outline, craters, nodes, heightAt}"])
```

**Diagram sources**
- [asteroid.ts:60-138](../../../shared/src/asteroid/shape.ts#L60-L138)

### `fallbackNodes` — deterministic rescue placement

When random sampling fails to place enough nodes (for example, large overlapping craters covering most of the disk), `fallbackNodes` takes over. It is a fully deterministic, side-effect-free algorithm:

- Iterates concentric rings outward from `ASTEROID_NODE_RADIUS` using a gap of `ASTEROID_NODE_MIN_DISTANCE * 1.05`, so adjacent rings naturally keep candidates far apart.
- Within each ring, scans `FALLBACK_STEPS` (= 72) angles spaced by the golden angle (`π·(3−√5)`), offset by a per-ring `RING_OFFSET` (0.618) so rings do not collide.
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
- [asteroid-nodes.ts:28-63](../../../shared/src/asteroid/nodes.ts#L28-L63)

### Veins become indices into the node list

The crucial integration change is that veins no longer store world-space positions; they store an **index into `AsteroidShape.nodes`**. The public `Vein.spot` field keeps its original name and wire format (stored under `veins.spot`), but its semantics changed from "position in a static array" to "index into the per-player generated list."

Consequences throughout the stack:

| Area | Change |
|---|---|
| `sim/state.ts` | `createPlayerState(id, ...)` sets `veins: startingVeins(asteroidSeed(id))` — the seed comes from the same `id` everywhere |
| `sim/veins.ts` | `startingVeins(seed)` picks two veins on `asteroidStartingNodes(seed)`; `freeVeinSpots(state)` enumerates `0..nodeCount-1` excluding occupied and megavein spots; `scanVein` selects freely among them |
| `sim/megavein.ts` | `rollMegaVein` and `createMegaVein` drop the explicit `spotCount` argument — the allowed spots are always supplied by `freeVeinSpots` |
| `server/app.ts` | Tap validation checks `asteroidNodeCount(asteroidSeed(playerId))` instead of `VEIN_SPOTS.length`, using `playerId` available before state load |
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
- [asteroid.ts:14-38](../../../shared/src/asteroid/shape.ts#L14-L38)

**Section sources**
- [asteroid.ts:40-138](../../../shared/src/asteroid/shape.ts#L40-L138)
- [asteroid-nodes.ts:1-63](../../../shared/src/asteroid/nodes.ts#L1-L63)

## Dependency Analysis

The generator has a very shallow dependency graph, which makes it easy to reason about and test in isolation.

```mermaid
graph LR
    Config["config.ts<br/>ASTEROID_* + STARTING_VEIN_COUNT"]
    RNG["rng.ts<br/>mulberry32"]
    Asteroid["asteroid.ts<br/>public API"]
    Fallback["asteroid-nodes.ts<br/>fallbackNodes"]
    VeinsSim["sim/veins.ts"]
    StateMod["sim/state.ts"]
    Mega["sim/megavein.ts"]
    ServerApp["server/app.ts"]
    Body["scenes/asteroidBody.ts"]
    Test["test/asteroid.test.ts"]

    Config --> Asteroid
    RNG --> Asteroid
    Asteroid --> Fallback
    Asteroid --> VeinsSim
    Asteroid --> StateMod
    Asteroid --> Mega
    Asteroid --> ServerApp
    Asteroid --> Body
    Asteroid --> Test
    Fallback --> Test
```

**Diagram sources**
- [asteroid.ts:1-10](../../../shared/src/asteroid/shape.ts#L1-L10)
- [asteroid-nodes.ts:1-2](../../../shared/src/asteroid/nodes.ts#L1-L2)

Coupling characteristics:

- **Config → generator**: only constant reads, no reverse reference — clean pull dependency.
- **Generator → fallback**: the only internal sibling import; the interface is a pair of arrays of `AsteroidNode`, kept minimal.
- **Generator → PRNG**: abstracts randomness behind `mulberry32`, keeping the rest of the simulation independent.
- **Reverse consumers** (`sim/veins.ts`, `sim/state.ts`, `sim/megavein.ts`, `server/app.ts`, client scenes): all consume exported symbols; none modify the generator, preserving purity.

Potential risk areas worth monitoring:

- The RNG call-order contract is implicit documentation in source comments rather than an enforced invariant; any refactor that shuffles generation steps needs audit against the spec.
- The fallback `throw` is intentionally loud but means callers wrapping node allocation must handle exceptions (the generator itself calls it only during its own fallback path, so it remains an internal guard).
- `ASTEROID_NODE_RADIUS` and `ASTEROID_NODE_MIN_DISTANCE` together constrain the usable disk area; reducing either raises the probability of falling back, increasing worst-case computation.

**Section sources**
- [asteroid.ts:1-10](../../../shared/src/asteroid/shape.ts#L1-L10)
- [asteroid-nodes.ts:1-2](../../../shared/src/asteroid/nodes.ts#L1-L2)
- [asteroid.test.ts:1-165](../../../shared/test/asteroid.test.ts#L1-L165)

## Performance Considerations

Several choices aim at predictable, bounded performance:

- **Fixed node attempt cap (900)** prevents pathological inputs from blocking indefinitely. In practice the dense random sampling fills the disk quickly; only extremely heavy crater overlaps approach the limit, at which point the fallback completes deterministically.
- **`asteroidNodeCount` avoids full allocation** by returning `.nodes.length` — useful hot paths (such as server-side tap validation) that need only capacity.
- **Fallback skips the entire `rng` stream** so that the phase offsets remain identical whether the fast path succeeded or fallback was invoked; this sidesteps recomputation and preserves determinism guarantees.
- **Golden-angle scanning is O(steps × rings)** with tiny inner loops doing `Math.hypot` comparisons; with `FALLBACK_STEPS = 72` and up to 64 rings, the worst case is roughly 4,608 distance checks per fallback call — trivial relative to rendering or network round-trips.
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
- [asteroid.test.ts:88-165](../../../shared/test/asteroid.test.ts#L88-L165)
- [asteroid-nodes.ts:48-63](../../../shared/src/asteroid/nodes.ts#L48-L63)

## Conclusion

The Asteroid Generator replaces a static sprite and fixed vein list with a compact, pure, seed-driven procedure that yields one unique asteroid per player. Three pieces glue it into the wider system:

1. **Seeding** via FNV-1a over the player id gives a stable 32-bit key identical on client and server.
2. **Generation** builds outline, craters, and node slots deterministically from a strict RNG call order, falling back to a golden-angle ring scan when random sampling is blocked by terrain.
3. **Integration** converts veins from world-space positions to indices into `AsteroidShape.nodes`, keeping the wire format (`spot`) unchanged while letting position, count, and starting placement all follow from the seed.

The design keeps balance untouched (`MAX_VEINS`, vein taps, chances) and pushes the cost of geometry entirely into a small, test-covered shared module that both halves of the application can trust to agree.

[No sources needed since this section summarizes without analyzing specific files]