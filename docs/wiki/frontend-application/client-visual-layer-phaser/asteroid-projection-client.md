---
title: "Client-Side Asteroid Projection & Hit Zones"
source: qoder-repowiki
slug: "asteroid-projection-client"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "client-visual-layer-phaser"
---
# Client-Side Asteroid Projection & Hit Zones

<cite>
**Referenced Files in This Document**
- [asteroidBody.ts](../../../../apps/client/src/asteroid/body.ts)
- [asteroidBody.test.ts](../../../../apps/client/test/asteroidBody.test.ts)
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
10. [Appendices](#appendices)

## Introduction
This page documents the client-side asteroid projection and hit-zone system implemented in `apps/client/src/scenes/asteroidBody.ts`. The module converts a procedural `AsteroidShape` into screen-space geometry (`AsteroidView`) and derives collision, placement, halo, core, and mega-vein hit radii from it. It also provides rendering helpers for the asteroid body, relief highlight, craters, outline, shadow, and ring-based mega geometry.

The implementation preserves the server's vein ordering as array indices while transforming coordinates through squash, depth, relief, crater clearance, and node separation. Verified behaviors include:

- Vertical squash of the top face and downward wall offset.
- Per-node hit radii computed from screen-space minimum distance.
- Core and halo radii constrained by neighbour cores.
- Node placement bounded by `ASTEROID_NODE_LIMIT`, vertical relief, and crater clearance.
- Mega-ring pulsing that never expands past the hit zone so taps remain reliable.

## Project Structure
```mermaid
graph TB
    A["@novus/shared<br/>AsteroidShape<br/>constants"] --> B["asteroidBody.ts"]
    C["CanvasRenderingContext2D"] --> B
    B --> D["AsteroidView"]
    B --> E["MegaGeometry"]
    F["asteroidBody.test.ts"] --> B
    F --> G["LAYOUTS<br/>SEEDS<br/>helper assertions"]
```

**Diagram sources**
- [asteroidBody.ts:1-204](../../../../apps/client/src/asteroid/body.ts#L1-L204)
- [asteroidBody.ts:206-434](../../../../apps/client/src/asteroid/body.ts#L206-L434)
- [asteroidBody.test.ts:1-60](../../../../apps/client/test/asteroidBody.test.ts#L1-L60)

**Section sources**
- [asteroidBody.ts:1-434](../../../../apps/client/src/asteroid/body.ts#L1-L434)
- [asteroidBody.test.ts:1-280](../../../../apps/client/test/asteroidBody.test.ts#L1-L280)

## Core Components
| Component | Responsibility | Primary Outputs or Effects |
|---|---|---|
| `AsteroidView` | Screen-space snapshot of projected shape, nodes, craters, relief sample function | `{ center, outline, nodes, craters, relief }` |
| `asteroidView(shape, cx, cy, radius)` | Projects shape points, nodes, outline, craters, and exposes relief sampling | Screen-space `AsteroidView` |
| Node spacing functions | Enforce minimum screen-distance between veins | `separateNodes`, `clampNodes`, `liftOutOfCraters` |
| Hit-zone functions | Derive non-overlapping tap zones per vein and mega veins | `veinHitRadius`, `megaHitRadius`, `megaGeometry` |
| Core/halo/radius bounds | Compute safe core, halo, and visible gold-disk radii | `neighbourCoreBound`, `placeLimit`, `haloRadius`, `coreRadius`, `megaCoreRadius` |
| Neighbour queries | Find closest screen distance to another node | `minNodeDistance`, `nodeNeighbourDistance` |
| Rendering helpers | Draw shadow, side wall, face, relief, craters, outline, and optional mega ring visuals | `drawAsteroidBody`, `drawRelief` |

**Section sources**
- [asteroidBody.ts:1-204](../../../../apps/client/src/asteroid/body.ts#L1-L204)
- [asteroidBody.ts:206-434](../../../../apps/client/src/asteroid/body.ts#L206-L434)

## Architecture Overview
```mermaid
sequenceDiagram
    participant Test as "asteroidBody.test.ts"
    participant API as "asteroidBody.ts"
    participant Shared as "@novus/shared"

    Test->>API: asteroidView(shape, cx, cy, radius)
    API->>Shared: read shape.nodes / outline / craters
    API->>API: project into screen coordinates
    API->>API: separateNodes()
    API-->>Test: AsteroidView

    Test->>API: veinHitRadius(view, veinRadius, scale)
    Test->>API: haloRadius(view, index, ...), coreRadius(view, index, ...)
    Test->>API: megaHitRadius(view, spot, veinRadius)
    Test->>API: megaCoreRadius(view, spot, ...)
    Test->>API: megaGeometry(view, spot, veinRadius)
    API-->>Test: verified hit-core-size, non-overlap, pulse limits
```

**Diagram sources**
- [asteroidBody.ts:88-204](../../../../apps/client/src/asteroid/body.ts#L88-L204)
- [asteroidBody.test.ts:60-280](../../../../apps/client/test/asteroidBody.test.ts#L60-L280)

## Detailed Component Analysis

### Projection Constants
These constants define the geometric contract used across projection and hit-zone computations.

| Constant | Meaning | Verified Behavior |
|---|---|---|
| `ASTEROID_SQUASH = 0.55` | Scales Y during projection, flattening the top face so the asteroid is viewable from above and the side | `height / width < 0.8` and lowest outline point lies below center |
| `ASTEROID_RELIEF = 0.1` | Relieves highlights/shadows relative to the shape's height field | Nodes stay within `limit = ASTEROID_NODE_LIMIT × ASTEROID_SQUASH + ASTEROID_RELIEF` after projection |
| `ASTEROID_DEPTH = 0.2` | Side-wall depth pushed beneath the face | Face gradient and outline are drawn with bottom edge shifted by `depth` |
| `ASTEROID_NODE_MIN_SCREEN = 0.25` | Minimum screen spacing in units of radius; used both for node separation and hit bounds | Every node pair satisfies `distance ≥ ASTEROID_NODE_MIN_SCREEN × radius` |
| `ASTEROID_FRAME_FLATTEN` | Frame envelope equal to `ASTEROID_SQUASH + ASTEROID_RELIEF + ASTEROID_DEPTH`; frames must fully surround the stone | Used by caller UI code beyond this module (documented here as invariant boundary) |
| `ASTEROID_MEGA_PULSE = 1.08` | Maximum visible ring scale for the mega vein | Pulse scale is multiplied against ring radius |
| `ASTEROID_MEGA_PULSE_MIN = 1 / ASTEROID_MEGA_PULSE` | Minimum pulse scale | `ring × scale ≤ hit` for sampled scales from minimum to maximum |
| `ASTEROID_MEGA_PULSE_MAX = 1` | Visible ring never exceeds hit radius | `ring × 1 ≤ hit`, so any tap on the visible ring counts |
| `ASTEROID_BIG_SCALE = 1.35` | Scale factor applied to "big" veins for worst-case overlap reasoning | Tests apply `ASTEROID_BIG_SCALE` when verifying big-vein halos and hit bounds |
| `ASTEROID_CORE_RATIO = 0.62` | Dense core occupies this fraction of the vein radius | `coreRadius` is derived from `veinRadius × scale × ASTEROID_CORE_RATIO` |
| `ASTEROID_HALO_GAP = 7` and `ASTEROID_CORE_GAP = 3` | Visual gaps separating halo and core | Both act as hard pixel offsets around the computed limits |
| `ASTEROID_NODE_LIMIT = 0.86` | Maximum normalized distance a node may reach from center | After clamping, `Math.abs(node.x)/radius ≤ 0.86` and same bound applies before vertical adjustments |

**Section sources**
- [asteroidBody.ts:1-87](../../../../apps/client/src/asteroid/body.ts#L1-L87)
- [asteroidBody.test.ts:1-60](../../../../apps/client/test/asteroidBody.test.ts#L1-L60)
- [asteroidBody.test.ts:201-280](../../../../apps/client/test/asteroidBody.test.ts#L201-L280)

### `AsteroidView` Contract
`AsteroidView` is a screen-space data structure ready for drawing or hit testing.

- `center`: Screen origin of the asteroid.
- `outline`: Screen-space polygon traced from shape angles and radii.
- `nodes`: One entry per server vein; indices are stable identifiers.
- `craters`: Ellipses already squashed for screen rendering.
- `relief?`: Optional `(x, y) → height` sampler; its presence selects shaded relief rendering.

Projection rules verified by tests:
- `nodes`, `outline`, and `craters` preserve their input lengths.
- Relative left/right relationships around the center remain consistent.
- Vertical squash makes height smaller than width by at least the tested ratio.
- Relief is preserved only as a sampler; missing relief does not break geometry.

```mermaid
classDiagram
    class AsteroidView {
        +Point center
        +Point[] outline
        +Point[] nodes
        +Crater[] craters
        +relief(x, y) number
    }

    class Point {
        +number x
        +number y
    }

    class MegaGeometry {
        +number ring
        +number hit
        +number core
    }

    AsteroidView --> Point : "contains"
```

**Diagram sources**
- [asteroidBody.ts:60-87](../../../../apps/client/src/asteroid/body.ts#L60-L87)
- [asteroidBody.ts:192-204](../../../../apps/client/src/asteroid/body.ts#L192-L204)

**Section sources**
- [asteroidBody.ts:60-118](../../../../apps/client/src/asteroid/body.ts#L60-L118)
- [asteroidBody.test.ts:60-100](../../../../apps/client/test/asteroidBody.test.ts#L60-L100)

### Projection Pipeline: `asteroidView`
The projection pipeline performs these steps:

1. Translate by `(cx, cy)` and scale shape coordinates by `radius`.
2. Apply `ASTEROID_SQUASH` to Y so the face appears flattened.
3. Lower each point by `shape.heightAt(x, y) × radius × ASTEROID_RELIEF` so relief depresses toward the viewer.
4. Copy `shape.nodes` into screen-projected `nodes`.
5. Run `separateNodes(nodes, shape, project, radius)` to resolve collisions and keep nodes inside the body.
6. Map `shape.outline` using angle-radius parameterization.
7. Map `shape.craters` into ellipses with squashed radii.
8. Export the original `shape.heightAt` as `relief`.

```mermaid
flowchart TD
    Start(["Enter asteroidView"]) --> CopyNodes["Copy shape.nodes"]
    CopyNodes --> Separate["Run separateNodes(nodes, shape, project, radius)"]
    Separate --> Outline["Project outline points"]
    Separate --> Craters["Project craters as squashed ellipses"]
    Craters --> Height["Subtract relief × ASTEROID_RELIEF"]
    Height --> Squash["Apply ASTEROID_SQUASH to Y"]
    Squash --> Translate["Translate by cx, cy<br/>Scale by radius"]
    Translate --> Export["Return AsteroidView"]
    Export --> End(["Screen-space geometry"])
```

**Diagram sources**
- [asteroidBody.ts:88-118](../../../../apps/client/src/asteroid/body.ts#L88-L118)

**Section sources**
- [asteroidBody.ts:88-118](../../../../apps/client/src/asteroid/body.ts#L88-L118)
- [asteroidBody.test.ts:60-100](../../../../apps/client/test/asteroidBody.test.ts#L60-L100)

### Node Separation: Distance Bounds and Placement Invariants
```mermaid
flowchart TD
    Enter(["separateNodes"]) --> Init["minScreen = (ASTEROID_NODE_MIN_SCREEN + 0.01) × radius"]
    Init --> Loop{"Iterate up to 400 rounds"}
    Loop --> Project["Project every node to screen space"]
    Project --> Pairs{"Any pair closer than minScreen?"}
    Pairs -->|No| Clamp["clampNodes(nodes)"]
    Pairs -->|Yes| Push["Push apart along unit direction<br/>Add fractional headroom"]
    Push --> Normalize["Convert push delta back to shape coordinates"]
    Normalize --> Clamp
    Clamp --> Lifting["liftOutOfCraters(nodes, shape, project, radius)"]
    Lifting --> Exit(["Done"])
```

**Diagram sources**
- [asteroidBody.ts:206-262](../../../../apps/client/src/asteroid/body.ts#L206-L262)

Verified guarantees:
- For both layouts and all tested seeds, every node pair stays at least `ASTEROID_NODE_MIN_SCREEN × radius` apart.
- Large-scale vein hit radii still satisfy `hit × 2 ≤ minNodeDistance(view)`.
- Clamping keeps radial distance within `ASTEROID_NODE_LIMIT`.
- The combined vertical limit includes squash and relief, so relief bumps do not place nodes outside the intended volume.

Clamping rejects positions farther than `ASTEROID_NODE_LIMIT` from center, preventing veins from floating off the body. `liftOutOfCraters` searches candidate points along the crater perimeter at several scales (`1`, `1.1`, `1.2`, `1.35`, `1.5`, `1.7`) and takes the one farthest from all other nodes without falling into another crater. If no feasible position exists, the node stays put because inter-vein distance matters more than crater avoidance.

**Section sources**
- [asteroidBody.ts:206-282](../../../../apps/client/src/asteroid/body.ts#L206-L282)
- [asteroidBody.test.ts:100-220](../../../../apps/client/test/asteroidBody.test.ts#L100-L220)

### Hit Radii and Neighbour Bounds
| Function | Input | Computation Summary | Guarantee Tested |
|---|---|---|---|
| `minNodeDistance(view)` | `AsteroidView` | All-pair Euclidean distances; returns smallest | Basis for non-overlapping radii |
| `veinHitRadius(view, veinRadius, scale = 1)` | Vein radius plus optional big-vein scale | `min(veinRadius × scale, minNodeDistance / 2)` | Adjacent zones never intersect |
| `neighbourCoreBound(view, veinRadius)` | Vein radius | `min(veinRadius × ASTEROID_BIG_SCALE × ASTEROID_CORE_RATIO, minNodeDistance / 2)` | Conservative bound used by halo/core safety |
| `placeLimit(view, index, coreBound)` | Index and core bound | `min(minNodeDistance / 2, nodeNeighbourDistance - coreBound - 2)` | Halo cannot cover neighbour's core |
| `haloRadius(view, index, veinRadius, scale, coreBound)` | Vein radius, scale, core bound | `min(veinRadius × scale + ASTEROID_HALO_GAP, placeLimit)` | Big halo ≥ normal halo |
| `coreRadius(view, index, veinRadius, scale, coreBound)` | Same as above | `max(0, min(veinRadius × scale × ASTEROID_CORE_RATIO, placeLimit - ASTEROID_CORE_GAP))` | Click hits the dense core |
| `nodeNeighbourDistance(view, index)` | Index | Closest Euclidean distance to any other node, or `Infinity` | Drives mega constraints |
| `megaHitRadius(view, spot, veinRadius)` | Spot index and vein radius | `min(veinRadius × 1.4, max(0, nodeNeighbourDistance - minNodeDistance/2 - 2))` | Mega hit does not steal neighbours' taps |
| `megaCoreRadius(view, spot, veinRadius, scale)` | Spot, radius, scale | `min(veinRadius × scale, minNodeDistance/2, megaHitRadius)` | Gold disk fits entirely inside mega hit |
| `megaGeometry(view, spot, veinRadius)` | Spot and radius | Returns `{ ring: hit, hit, core: megaCoreRadius(...) }` | `ring === hit` by construction |

```mermaid
flowchart TD
    VH["veinHitRadius"] --> MN["Read minNodeDistance(view)"]
    MN --> Limit["halfMin = min / 2"]
    Limit --> ClampVH["clamped = min(veinRadius * scale, halfMin)"]
    NCB["neighbourCoreBound"] --> BN["BigCore = veinRadius * ASTEROID_BIG_SCALE * ASTERO ID_CORE_RATIO"]
    BN --> ClampNCB["coreBound = min(BigCore, halfMin)"]
    PL["placeLimit"] --> NN["Read nodeNeighbourDistance(index)"]
    NN --> LimitPL["limit = min(halfMin, neighbour - coreBound - 2)"]
    H["haloRadius"] --> LimitH["min(veinRadius * scale + HALO_GAP, limit)"]
    C["coreRadius"] --> LimitC["max(0, min(coreRatio * veinRadius * scale, limit - CORE_GAP))"]
    MHR["megaHitRadius"] --> Room["room = neighbour - halfMin - 2"]
    Room --> ClampMHR["min(veinRadius * 1.4, max(0, room))"]
```

**Diagram sources**
- [asteroidBody.ts:119-204](../../../../apps/client/src/asteroid/body.ts#L119-L204)

Test coverage confirms:
- Normal and big-vein hit radii cover the respective cores.
- Halos never encroach on a neighbour's core.
- Big-vein halos are always at least as large as normal halos.
- Mega hit radii leave enough gap so they cannot intercept adjacent-vein taps.
- `megaGeometry.ring === megaGeometry.hit` holds under all tested seeds and layouts.

**Section sources**
- [asteroidBody.ts:119-204](../../../../apps/client/src/asteroid/body.ts#L119-L204)
- [asteroidBody.test.ts:150-280](../../../../apps/client/test/asteroidBody.test.ts#L150-L280)

### Mega Ring Pulsing Geometry
The mega-ring pulse is visual-only. Its scale oscillates between `ASTEROID_MEGA_PULSE_MIN` and `ASTEROID_MEGA_PULSE_MAX`, where the maximum is exactly 1. Because Phaser's hit area would otherwise scale with the object, the implementation keeps one shared `hit` value and uses `ring === hit` so the player aiming at the golden ring can always click it.

Verified properties:
- Every sampled phase satisfies `ring × scale ≤ hit`.
- The hit zone plus an adjacent big-vein hit radius does not exceed the nearest neighbour distance, preventing interference with nearby veins.
- The visible golden disk remains inside the hit radius for all tested seeds and layouts.

```mermaid
flowchart TD
    MG["megaGeometry(view, spot, veinRadius)"] --> MHR["hit = megaHitRadius(...)"]
    MHR --> Core["core = megaCoreRadius(view, spot, veinRadius, ASTEROID_BIG_SCALE × ASTEROID_CORE_RATIO)"]
    Core --> Return["Return { ring: hit, hit, core }"]
    Return --> Phase["Render ring as hit × scale"]
    Phase --> Limits["scale ∈ [ASTEROID_MEGA_PULSE_MIN, ASTEROID_MEGA_PULSE_MAX]"]
    Limits --> Constraint["Must satisfy ring × scale ≤ hit"]
```

**Diagram sources**
- [asteroidBody.ts:192-204](../../../../apps/client/src/asteroid/body.ts#L192-L204)
- [asteroidBody.test.ts:201-260](../../../../apps/client/test/asteroidBody.test.ts#L201-L260)

**Section sources**
- [asteroidBody.ts:20-37](../../../../apps/client/src/asteroid/body.ts#L20-L37)
- [asteroidBody.ts:192-204](../../../../apps/client/src/asteroid/body.ts#L192-L204)
- [asteroidBody.test.ts:201-260](../../../../apps/client/test/asteroidBody.test.ts#L201-L260)

### Rendering Flow
`drawAsteroidBody(ctx, view, radius)` draws layers in this order:

1. Soft ellipse shadow translated down by the computed wall depth and compressed vertically by `0.62`.
2. Side wall outlined by the squashed perimeter and filled with a darker shade.
3. Top face drawn over the wall with a linear gradient aligned to the squash dimensions.
4. Optional relief highlight clipped to the face silhouette.
5. Craters drawn as radial gradients with bright upper edges to emphasize dents.
6. Cold primary-colour outline matching the outer perimeter.

`drawRelief(ctx, view, radius)` samples `view.relief` on a `0.3` grid, skips small heights, and paints low-opacity radial blobs scaled by `ASTEROID_SQUASH`. Because overlapping passes multiply opacity, brightness is capped to `α = min(0.14, |height| × 0.14)` so the face does not wash out.

```mermaid
flowchart TD
    Entry(["drawAsteroidBody"]) --> Shadow["Draw soft ellipse shadow at depth"]
    Shadow --> Wall["Draw side wall below outline"]
    Wall --> Face["Draw top face gradient"]
    Face --> Clip["Clip to face silhouette"]
    Clip --> Relief{"relief available?"}
    Relief -->|Yes| ReliefPass["Paint low-opacity relief blobs"]
    Relief -->|No| SkipRelief["Skip shading"]
    ReliefPass --> Craters["Draw crater gradients and edge stroke"]
    SkipRelief --> Craters
    Craters --> Outline["Draw cold primary outline"]
    Outline --> Done(["Layer complete"])
```

**Diagram sources**
- [asteroidBody.ts:283-434](../../../../apps/client/src/asteroid/body.ts#L283-L434)

**Section sources**
- [asteroidBody.ts:283-434](../../../../apps/client/src/asteroid/body.ts#L283-L434)

## Dependency Analysis
```mermaid
graph LR
    Shared["@novus/shared<br/>ASTEROID_CRATER_CLEARANCE<br/>TERMINAL_HEX<br/>UI_COLORS<br/>rgbaHex / shadeHex"] --> Body["asteroidBody.ts"]
    Body --> Canvas["CanvasRenderingContext2D"]
    Body --> Tests["asteroidBody.test.ts"]
```

**Diagram sources**
- [asteroidBody.ts:1-11](../../../../apps/client/src/asteroid/body.ts#L1-L11)
- [asteroidBody.test.ts:1-60](../../../../apps/client/test/asteroidBody.test.ts#L1-L60)

The module depends on shared constants for crater clearance, palette accessors, and color utilities. The test file imports both exported geometry helpers and public constants to assert layout-invariant behavior across two screen layouts and forty seed sequences.

**Section sources**
- [asteroidBody.ts:1-11](../../../../apps/client/src/asteroid/body.ts#L1-L11)
- [asteroidBody.test.ts:1-30](../../../../apps/client/test/asteroidBody.test.ts#L1-L30)

## Performance Considerations
- `minNodeDistance` is `O(n²)` because it examines every node pair. Use it sparingly—tests compute it once per view rather than per frame, which avoids repeated quadratic work.
- `nodeNeighbourDistance` is `O(n)` per queried index. Call it only for the vein or mega-spot being laid out.
- `separateNodes` runs at most 400 iterations of an `O(n²)` inner loop with projections, then performs per-crater candidate search. This is acceptable for one-off initialization per view but should not be called per animation frame.
- `drawRelief` samples a fixed grid and paints radial gradients; its cost is independent of node count, making it suitable for initial texture or cached layer creation rather than per-frame redraws.
- Keeping `ring === hit` avoids maintaining two independent radii, reducing state drift and eliminating a potential scaling mismatch on each pulse frame.

[No sources needed since this section provides general guidance grounded in the analyzed module's call graph and test usage patterns]

## Troubleshooting Guide
| Symptom | Likely Cause | Where to Inspect |
|---|---|---|
| Tap lands on the wrong vein | Hit radius exceeds half the nearest screen distance | `veinHitRadius(view, veinRadius, scale)` and `minNodeDistance(view)` |
| Large vein overlaps a neighbour's halo | `coreBound` computed without big-vein worst case | `neighbourCoreBound` and `haloRadius` inputs |
| Clique of mega ring steals neighbour taps | Pulse scaled larger than hit radius | `ASTEROID_MEGA_PULSE_MAX`, ring-to-hit equality |
| Node falls into crater or air | Separator or clamp exceeded feasibility | `liftOutOfCraters` selection logic and `ASTEROID_NODE_LIMIT` |
| Relief washes out the face | Overpass alpha too high | `drawRelief` opacity cap based on `ASTEROID_RELIEF` |
| View loses vein count | Shape copy or node mutation path changed length | `asteroidView` mapping and `separateNodes` |

Reproducing issues is easiest with the existing helper pattern: generate an `AsteroidView` from a seed using the same `LAYOUTS` and `SEEDS` ranges, then assert `minNodeDistance`, `veinHitRadius`, `megaHitRadius`, `haloRadius`, `coreRadius`, and the node boundary checks documented in the test suite.

**Section sources**
- [asteroidBody.ts:119-204](../../../../apps/client/src/asteroid/body.ts#L119-L204)
- [asteroidBody.ts:283-434](../../../../apps/client/src/asteroid/body.ts#L283-L434)
- [asteroidBody.test.ts:60-280](../../../../apps/client/test/asteroidBody.test.ts#L60-L280)

## Conclusion
`asteroidBody.ts` implements a tight contract between procedural shape data and screen-space interaction geometry. By projecting, squashing, limiting relief, resolving craters, separating nodes, and deriving conservative hit radii from the same screen-space metric, it ensures:

- Stable vein identification via unchanged indices.
- Non-overlapping ordinary-vein hit areas.
- Safe halo and core sizes that respect neighbour boundaries.
- A mega ring whose visible size never escapes its hit area.
- Rendering layers that match the mathematical projection.

For maintainers, the authoritative behavioral specification is the collection of layout-, seed-, and scale-oriented assertions in `asteroidBody.test.ts`; new changes should preserve those invariants first and then extend visualization or performance optimizations around them.

[No sources needed since this section summarizes without analyzing additional files]

## Appendices

### Reference Checklist for New Changes
- Verify `ASTEROID_NODE_MIN_SCREEN` separation holds after mutations.
- Verify `ASTEROID_NODE_LIMIT` radial and vertical bounds after relief changes.
- Verify `veinHitRadius` still satisfies `hit × 2 ≤ minNodeDistance(view)` for big-vein scale.
- Verify `haloRadius` never exceeds neighbour core clearance.
- Verify `megaGeometry.ring === megaGeometry.hit` and that every sampled pulse scale remains `≤ hit`.
- Confirm node count remains equal to input shape node count.

[No sources needed since this appendix restates verification criteria already evidenced above]