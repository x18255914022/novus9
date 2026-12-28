---
title: "Megavein Events: Spawning, Hit & Miss"
source: qoder-repowiki
slug: "megavein-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Megavein Events: Spawning, Hit & Miss

<cite>
**Referenced Files in This Document**
- [megavein.ts](../../../shared/src/sim/megavein.ts)
- [veins.ts](../../../shared/src/sim/veins.ts)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [types.ts](../../../shared/src/types.ts)
- [config.ts](../../../shared/src/config.ts)
- [base.ts](../../../shared/src/sim/base.ts)
- [megavein.test.ts](../../../shared/test/megavein.test.ts)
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

Megavein is a short-lived special mining event that appears at one asteroid node slot and hands out deterministic ore instead of random rolls. Every successful hit yields one guaranteed unit of each base ore color at the megavein level; rare ore is never part of the drop. The event ends when either its remaining taps run out or enough misses reduce its health to zero. It also expires after a fixed lifetime even if neither condition has occurred.

The behavior lives in one pure module, `shared/src/sim/megavein.ts`, which is consumed by simulation code responsible for mine settlement and state normalization. Balance constants come from `shared/src/config.ts`, data shapes come from `shared/src/types.ts`, and spawn placement integrates with `shared/src/sim/veins.ts` through `freeVeinSpots`. Client and server both use these same pure functions so the local simulation and authoritative server stay in sync.

This document explains how megaveins are created, how hits and misses change them, and how expired or exhausted megaveins are removed during state settlement. It includes call examples, dependency diagrams, and troubleshooting guidance for the most common integration mistakes.

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [types.ts:88-115](../../../shared/src/types.ts#L88-L115)

## Project Structure

The megavein subsystem is deliberately small and layered:

| Layer | Responsibility | Example entry points |
| --- | --- | --- |
| Shared simulation rules | Pure functions for amounts, levels, drops, creation, rolling, active checks, settlement, hits, and misses | `megaVeinAmount`, `createMegaVein`, `rollMegaVein`, `applyMegaHit`, `applyMegaMiss`, `settleMegaVein` |
| Configuration | Tunable numbers such as HP, tap range, TTL, spawn probability, and ore definitions | `MEGA_VEIN_*` and `BASE_COLORS` constants |
| Type model | Public API shape for `MegaVein`, `TapDrop`, and `PlayerState.megaVein` | `MegaVein` interface |
| Vein integration | Free spot selection that must avoid ordinary veins and existing megaveins | `freeVeinSpots` |
| Tests | Deterministic verification of amounts, limits, spawn filtering, and lifecycle behavior | `shared/test/megavein.test.ts` |

```mermaid
graph TB
  Config["config.ts<br/>MEGA_VEIN_* constants"]
  Types["types.ts<br/>MegaVein / PlayerState"]
  Mining["mining.ts<br/>addDropsCredited"]
  Veins["veins.ts<br/>freeVeinSpots"]
  Megavein["megavein.ts<br/>spawn, hits, misses, settlement"]
  Test["megavein.test.ts<br/>deterministic assertions"]

  Config --> Megavein
  Types --> Megavein
  Mining --> Megavein
  Veins --> Megavein
  Megavein --> Veins
  Test --> Megavein
  Test --> Config
```

**Diagram sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [config.ts](../../../shared/src/config.ts)
- [types.ts:88-115](../../../shared/src/types.ts#L88-L115)
- [mining.ts](../../../shared/src/sim/mining.ts)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)
- [megavein.test.ts:1-143](../../../shared/test/megavein.test.ts#L1-L143)

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)
- [types.ts:88-115](../../../shared/src/types.ts#L88-L115)
- [megavein.test.ts:1-143](../../../shared/test/megavein.test.ts#L1-L143)

## Core Components

### Amount and level helpers

`megaVeinAmount(drill)` returns `MEGA_VEIN_TAP_BONUS + drill`. This value is the per-color quantity awarded on every successful hit, so higher drills produce more ore of each base color.

`megaVeinLevel(drill)` returns `Math.min(drill + 1, ORE_LEVELS.length)` cast back to `OreLevel`. The megavein uses the next ore tier relative to the current drill, capped at the highest defined ore level. This prevents undefined or overflowing level indices when the drill exceeds the configured ore levels.

`megaVeinDrops(state)` computes an array of exactly four `TapDrop` entries, one for each base color. All drops share the megavein level and amount, and no rare entry is produced. Because the function derives both amount and level from the player's drill, it must be called with the full current `PlayerState` even though only `drill` is used internally.

#### Complexity notes

| Function | Time | Space | Reason |
| --- | --- | --- | --- |
| `megaVeinAmount` | O(1) | O(1) | Single arithmetic expression |
| `megaVeinLevel` | O(1) | O(1) | One comparison and clamp |
| `megaVeinDrops` | O(C) | O(C) | Produces one item per base color; C is the constant length of `BASE_COLORS` |

Because all three functions are side-effect free and depend only on immutable arguments, they can be safely reused across client and server calls.

**Section sources**
- [megavein.ts:10-25](../../../shared/src/sim/megavein.ts#L10-L25)
- [megavein.test.ts:18-32](../../../shared/test/megavein.test.ts#L18-L32)

### Lifecycle creation and spawning

`createMegaVein(rng, now, id, allowedSpots)` constructs a fresh megavein with deterministic randomness using an already-filtered spot array:

1. `maxTaps` is chosen uniformly from `[MEGA_VEIN_MIN_TAPS, MEGA_VEIN_MAX_TAPS]` using the Rng and the configured span (`MEGA_VEIN_MAX_TAPS - MEGA_VEIN_MIN_TAPS + 1`).
2. A spot index is picked inside `allowedSpots`; the helper clamps the raw index with `Math.min(allowedSpots.length - 1, Math.floor(rng.next() * allowedSpots.length))` so an empty input cannot throw.
3. Initial values are `hp = MEGA_VEIN_HP`, `tapsLeft = maxTaps`, `maxHp = MEGA_VEIN_HP`, `spawnAt = now`, and `expiresAt = now + MEGA_VEIN_TTL_MS`.

The caller owns the legal spot list before passing it in. Callers should compute `allowedSpots` from `freeVeinSpots(state)` filtered by the map boundary (see below). Passing an empty `allowedSpots` results in a degenerate megavein pointing at a clamped index rather than being rejected by this function, so callers must keep the list non-empty or test the result afterward.

`rollMegaVein(state, taps, rng, now, newId)` tries to spawn a megavein:

- Returns immediately if `state.megaVein` is present.
- Returns immediately if `taps <= 0`.
- Compares `rng.next()` against `megaVeinSpawnChance(taps)` and returns unchanged state on failure.
- Looks up `freeVeinSpots(state)` and returns unchanged state when the list is empty.
- Otherwise creates the megavein through `createMegaVein` with a freshly generated `id` and the whole free-spot array.

Callers typically pass the accumulated number of recent taps so chance accumulates correctly over a batch of mine actions. Note that `rollMegaVein` passes `freeVeinSpots(state)` directly into `createMegaVein` — it does not apply a `< spotCount` filter itself. The caller that wants to constrain spawns to the first `N` asteroid nodes must build its own filtered list before calling `rollMegaVein`, or call `rollMegaVein` with a synthetic state whose `freeVeinSpots` already reflects that constraint.

`megaVeinActive(vein, now)` returns true only when all four conditions hold: the reference exists (`!!vein`), the current time is strictly before `expiresAt`, `tapsLeft > 0`, and `hp > 0`. Any missing condition makes the megavein inactive without removing it; removal is handled by settlement or miss logic.

`megaVeinSpawnChance(taps)` explicitly returns zero when `taps <= 0`, otherwise evaluates `1 - Math.pow(1 - MEGA_VEIN_SPAWN_CHANCE, taps)`. The cumulative formula means a burst of taps has a substantially higher total probability than a single isolated tap.

#### Create-flow overview

```mermaid
flowchart TD
  Start(["createMegaVein"]) --> Span["Compute tap span<br/>from min and max config"]
  Span --> MaxTaps["Choose maxTaps from RNG"]
  MaxTaps --> PickSpot["Pick spot from allowedSpots<br/>(clamped to array bounds)"]
  PickSpot --> Build["Set spawnAt, expiresAt,<br/>tapsLeft, maxTaps, hp, maxHp"]
  Build --> Done(["Return MegaVein"])
```

**Diagram sources**
- [megavein.ts:27-44](../../../shared/src/sim/megavein.ts#L27-L44)

**Section sources**
- [megavein.ts:27-58](../../../shared/src/sim/megavein.ts#L27-L58)
- [megavein.test.ts:34-75](../../../shared/test/megavein.test.ts#L34-L75)

### State settlement

`settleMegaVein(state, now)` preserves authority separation between activation and cleanup:

- If there is no megavein, return the state unchanged.
- If `megaVeinActive` is still true, return the state unchanged.
- Otherwise return a shallow copy of `state` with `megaVein` replaced by null.

This means expired, tapped-out, and HP-exhausted megaveins are all normalized away together. The active check is intentionally conservative, so any future additional failure condition must also be folded into `megaVeinActive`.

**Section sources**
- [megavein.ts:46-53](../../../shared/src/sim/megavein.ts#L46-L53)
- [megavein.test.ts:77-82](../../../shared/test/megavein.test.ts#L77-L82)

### Hit processing

`applyMegaHit(state, now)` handles a successful megavein strike:

1. Guard against null or inactive megavein and return `{ state, drops: [] }` when inactive.
2. Ask `addDropsCredited` from `mining.ts` to compute the credited stock update.
3. Compute `tapsLeft = vein.tapsLeft - 1`.
4. Return a new state that spreads `credited.state` and sets `megaVein` to `null` once `tapsLeft` reaches zero, or a copy of the vein with the decremented `tapsLeft` while it remains positive.
5. Return the updated state together with the credited drops.

The return shape is intentionally not just `PlayerState`; it carries `drops` so callers can emit notifications, audit logs, or UI effects while still committing storage through the credited function.

A subtle but important rule: `addDropsCredited` reports how much could actually fit into storage. When the player's inventory is full, `credited.drops` may contain zero entries, yet the function still performs normal authoritative bookkeeping on `mined` and `stock`. Callers must not assume every returned `TapDrop` was fully credited if they track payout independently.

**Section sources**
- [megavein.ts:60-73](../../../shared/src/sim/megavein.ts#L60-L73)
- [mining.ts:147-159](../../../shared/src/sim/mining.ts#L147-L159)
- [megavein.test.ts:56-72](../../../shared/test/megavein.test.ts#L56-L72)

### Miss processing

`applyMegaMiss(state, now)` handles a failed strike:

1. Guard against null or inactive megavein and return `state` unchanged.
2. Subtract one from `hp`.
3. Replace `megaVein` with `null` when `hp` reaches zero.
4. Return the possibly updated state.

The function returns only `PlayerState`, unlike `applyMegaHit`. Callers should read `state.megaVein` afterward instead of expecting a result object.

A miss does not consume `tapsLeft`. Confusing these two counters is a common integration error: taps measure accepted hits, while hp measures tolerated misses. Both must remain positive simultaneously for the megavein to stay alive.

**Section sources**
- [megavein.ts:75-82](../../../shared/src/sim/megavein.ts#L75-L82)
- [megavein.test.ts:65-76](../../../shared/test/megavein.test.ts#L65-L76)

## Architecture Overview

```mermaid
sequenceDiagram
  participant Mine as "Mine Settlement"
  participant Spawn as "rollMegaVein"
  participant Active as "megaVeinActive"
  participant Hit as "applyMegaHit"
  participant Credited as "addDropsCredited"
  participant Miss as "applyMegaMiss"
  participant Settle as "settleMegaVein"

  Mine->>Spawn: rollMegaVein(taps, RNG, now, newId)
  alt Spawn succeeds
    Spawn-->>Mine: state with megaVein
  else No spawn
    Spawn-->>Mine: unchanged state
  end

  Mine->>Active: is megaVein currently valid?
  Active-->>Mine: yes or no

  opt Hit
    Mine->>Hit: applyMegaHit(state, now)
    Hit->>Credited: add drops to stock
    Credited-->>Hit: credited state and drops
    Hit-->>Mine: decremented tapsLeft or null
  end

  opt Miss
    Mine->>Miss: applyMegaMiss(state, now)
    Miss-->>Mine: decremented hp or null
  end

  Mine->>Settle: normalize expired or empty megavein
  Settle-->>Mine: megaVein null when inactive
```

**Diagram sources**
- [megavein.ts:27-82](../../../shared/src/sim/megavein.ts#L27-L82)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)

The megavein lifecycle consists of these phases:

1. **Rollover** — after accumulating enough taps, the system attempts a spawn through `rollMegaVein`.
2. **Activation** — `createMegaVein` assigns random taps, location, lifetime, and initial HP.
3. **Interaction** — `applyMegaHit` consumes taps and credited drops; `applyMegaMiss` consumes HP.
4. **Cleanup** — `settleMegaVein` removes expired or dead megaveins from `PlayerState.megaVein`.

## Detailed Component Analysis

### Data model

The megavein shares the persistent `MegaVein` type with other parts of the simulation. The following diagram summarizes its relationship to `PlayerState` and the drop shape.

```mermaid
classDiagram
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
    +OreLevel level
    +OreColor color
    +number amount
  }

  class PlayerState {
    +number drill
    +Record<string,number> stock
    +boolean autoTap
    +MegaVein megaVein
    +Vein[] veins
  }

  PlayerState --> MegaVein : "optional field"
  TapDrop ..> OreLevel : "uses"
  TapDrop ..> OreColor : "uses"
```

**Diagram sources**
- [types.ts:63-115](../../../shared/src/types.ts#L63-L115)

| Field | Meaning | Changed By |
| --- | --- | --- |
| `id` | Stable identifier used by clients to match new megaveins | `createMegaVein` |
| `spot` | Asteroid position shared with ordinary veins | `createMegaVein` |
| `spawnAt` | Creation timestamp | `createMegaVein` |
| `expiresAt` | Expiration boundary used by active and settle checks | `createMegaVein` |
| `tapsLeft` | Remaining accepted hits | `applyMegaHit` |
| `maxTaps` | Random click budget used for balance tracking | `createMegaVein` |
| `hp` | Tolerated misses | `applyMegaMiss` |
| `maxHp` | Initial miss tolerance | `createMegaVein` |

**Section sources**
- [types.ts:88-115](../../../shared/src/types.ts#L88-L115)

### Spawn pipeline

The spawn decision combines accumulated taps, an existing megavein guard, probability accumulation, and free-spot availability.

```mermaid
flowchart TD
  Start(["rollMegaVein"]) --> Existing{"state.megaVein exists?"}
  Existing -->|Yes| ReturnOriginal["Return original state"]
  Existing -->|No| Zero{"taps <= 0?"}
  Zero -->|Yes| ReturnOriginal
  Zero -->|No| Chance["Compare RNG against megaVeinSpawnChance"]
  Chance --> MissChance["Not enough chance"]
  MissChance --> ReturnOriginal
  Chance --> RollSuccess["Spawn chance succeeded"]
  RollSuccess --> Free["freeVeinSpots(state)"]
  Free --> Empty{"Any usable spot?"}
  Empty -->|No| ReturnOriginal
  Empty -->|Yes| Create["createMegaVein(newId(), free spots)"]
  Create --> Attach["Attach new megaVein"]
  Attach --> End(["Return updated state"])
```

**Diagram sources**
- [megavein.ts:27-73](../../../shared/src/sim/megavein.ts#L27-L73)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)

Key design decisions:

- One megavein can exist at a time.
- Zero taps cannot produce a megavein.
- Spawns accumulate over a batch of taps.
- Map bounds are enforced by the caller before `rollMegaVein` receives `freeVeinSpots`, since `rollMegaVein` does not filter by `spotCount` itself.
- Ordinary veins occupy spots, and `freeVeinSpots` also reserves the current megavein spot so a radar scan cannot overlap it.

**Section sources**
- [megavein.ts:58-73](../../../shared/src/sim/megavein.ts#L58-L73)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)
- [megavein.test.ts:92-141](../../../shared/test/megavein.test.ts#L92-L141)

### Hit-and-miss logic

Hits and misses follow parallel but asymmetrical rules. Hits produce a result object with drops; misses mutate only HP.

```mermaid
flowchart TD
  Start(["applyMegaMiss"]) --> Null{"megaVein present?"}
  Null -->|No| Original["Return state unchanged"]
  Null -->|Yes| Active{"megaVeinActive?"}
  Active -->|No| Original
  Active -->|Yes| Decrease["hp = hp - 1"]
  Decrease --> Dead{"hp > 0?"}
  Dead -->|Yes| Keep["Return state with reduced hp"]
  Dead -->|No| Remove["Return state with megaVein null"]
```

**Diagram sources**
- [megavein.ts:75-82](../../../shared/src/sim/megavein.ts#L75-L82)

`applyMegaMiss` must be called only for non-mega misses. If a client sends megavein hits through the normal mine batch, they should be resolved through `applyMegaHit`; regular tap failures go through the miss path.

**Section sources**
- [megavein.ts:75-82](../../../shared/src/sim/megavein.ts#L75-L82)
- [megavein.test.ts:65-76](../../../shared/test/megavein.test.ts#L65-L76)

### Drop calculation

`megaVeinDrops` does not perform a random roll. Instead, it maps each base color to a `TapDrop` sharing:

- `level` from `megaVeinLevel(state.drill)`.
- `color` from `BASE_COLORS`.
- `amount` from `megaVeinAmount(state.drill)`.

Rare drops are excluded by design. This guarantees predictable megavein payouts and keeps testing deterministic without seeding every ore outcome.

#### Probability table

| Input drill | `megaVeinAmount` | `megaVeinLevel` |
| --- | --- | --- |
| 0 | `MEGA_VEIN_TAP_BONUS + 0` | 1 |
| 2 | `MEGA_VEIN_TAP_BONUS + 2` | 3 |
| 5 | `MEGA_VEIN_TAP_BONUS + 5` | 5 |
| More than 4 | `MEGA_VEIN_TAP_BONUS + drill` | Capped at 5 |

Tests assert the exact four-color structure and the capped fifth level.

**Section sources**
- [megavein.ts:10-25](../../../shared/src/sim/megavein.ts#L10-L25)
- [megavein.test.ts:18-39](../../../shared/test/megavein.test.ts#L18-L39)

## Dependency Analysis

```mermaid
graph LR
  Config["config.ts"]
  Rng["rng.ts"]
  Types["types.ts"]
  Mining["mining.ts"]
  Veins["veins.ts"]
  Base["base.ts"]
  Megavein["megavein.ts"]
  Test["megavein.test.ts"]

  Config --> Megavein
  Rng --> Megavein
  Types --> Megavein
  Mining --> Megavein
  Veins --> Megavein
  Base --> Test
  Megavein --> Veins
  Test --> Megavein
  Test --> Config
```

**Diagram sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [base.ts](../../../shared/src/sim/base.ts)
- [types.ts:63-134](../../../shared/src/types.ts#L63-L134)

Direct imports into `megavein.ts`:

| Import | Used By | Purpose |
| --- | --- | --- |
| `BASE_COLORS` | `megaVeinDrops` | Determines the four deterministic colors |
| `MEGA_VEIN_*` | multiple functions | Constants for HP, TTL, tap range, bonus, and spawn probability |
| `ORE_LEVELS` | `megaVeinLevel` | Upper bound for megavein ore level |
| `Rng` | `createMegaVein`, `rollMegaVein` | Deterministic random selection |
| `addDropsCredited` | `applyMegaHit` | Storage-aware credited drop accounting |
| `freeVeinSpots` | `rollMegaVein` | Legal spawn locations excluding ordinary and megaveins |
| `MegaVein`, `OreLevel`, `PlayerState`, `TapDrop` | several functions | Shared TypeScript contracts |

There is no circular dependency into `base.ts` or `mining.ts` beyond `addDropsCredited`; the megavein module depends outward only on configuration, types, RNG, credits, and spot discovery.

**Section sources**
- [megavein.ts:1-102](../../../shared/src/sim/megavein.ts#L1-L102)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)
- [base.ts](../../../shared/src/sim/base.ts)

## Performance Considerations

| Operation | Cost | Recommendation |
| --- | --- | --- |
| `megaVeinAmount` | O(1) | Safe to call per tap |
| `megaVeinLevel` | O(1) | Safe to call per tap |
| `megaVeinDrops` | O(C) | Only call when a hit is about to occur, not every frame |
| `megaVeinSpawnChance` | O(1) | Safe to call once per settlement window |
| `rollMegaVein` | O(V) | V is the free-spot count; keep it bounded by asteroid node count |
| `freeVeinSpots` | O(V + N) | O(V) to build the busy set from `veins`, plus iterating `0..asteroidNodeCount-1` |
| `applyMegaHit` | O(C) | Limited by base color count |
| `applyMegaMiss` | O(1) | Minimal mutation |

Most operations are effectively constant because `BASE_COLORS` is small and asteroid node counts are bounded by game configuration. Avoid iterating drops repeatedly inside hot rendering paths; compute them once per mine action or command batch.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Spawning when an active megavein already exists

**Symptom:** A second megavein appears alongside the first, or old UI elements do not disappear.

**Cause:** `rollMegaVein` returns the original state when `state.megaVein` is truthy. However, callers that mutate `state.megaVein` directly without going through `createMegaVein` bypass the active guard.

**Fix:** Always create megaveins through `createMegaVein` and assign the result to `state.megaVein`. Ensure `rollMegaVein` runs before any hand-written assignment. Verify `applyMegaHit` also removes the megavein by returning null when `tapsLeft` becomes zero.

**Section sources**
- [megavein.ts:58-73](../../../shared/src/sim/megavein.ts#L58-L73)
- [megavein.test.ts:84-92](../../../shared/test/megavein.test.ts#L84-L92)

### Letting mega vein HP drop below zero

**Symptom:** HP reaches negative values or the megavein survives past expected misses.

**Cause:** Calling `applyMegaMiss` on an already-null megavein is safe and returns unchanged state, but calling it after `hp` reaches zero without checking `megaVeinActive` would mean incorrect application elsewhere.

**Fix:** Check `megaVeinActive(vein, now)` before applying another miss. Because `applyMegaMiss` already replaces the megavein with null when `hp` reaches zero, downstream code should treat a null reference as terminal.

**Section sources**
- [megavein.ts:46-82](../../../shared/src/sim/megavein.ts#L46-L82)
- [megavein.test.ts:65-82](../../../shared/test/megavein.test.ts#L65-L82)

### Counting drops against storage when full

**Symptom:** The megavein hit appears to work visually, but ore is not added to stock.

**Cause:** `applyMegaHit` delegates stock addition to `addDropsCredited`. That helper returns how much actually fits; a full inventory reduces credited amounts.

**Fix:** Inspect `result.drops` from `applyMegaHit`, not only the returned state. If payout logic requires knowing whether anything was credited, compare the returned drop totals with the requested drops. Never credit ore twice through independent code paths.

**Section sources**
- [megavein.ts:60-73](../../../shared/src/sim/megavein.ts#L60-L73)
- [mining.ts:147-159](../../../shared/src/sim/mining.ts#L147-L159)

### Confusing `tapsLeft` with `hp`

**Symptom:** The megavein disappears after misses when it should have survived, or after hits when it should have kept running.

**Cause:** `tapsLeft` measures accepted hits; `hp` measures tolerated misses. They are checked independently by `megaVeinActive`.

**Fix:**

| Situation | Counter affected | Removal trigger |
| --- | --- | --- |
| Successful hit | `tapsLeft` | Reaches zero after decrement |
| Non-mega miss | `hp` | Reaches zero after decrement |
| Expired lifetime | None directly | `now >= expiresAt` in `megaVeinActive` |

Test coverage verifies that exactly `MEGA_VEIN_HP - 1` misses reduce HP to one, and that the final miss removes the megavein.

**Section sources**
- [megavein.ts:46-82](../../../shared/src/sim/megavein.ts#L46-L82)
- [megavein.test.ts:65-82](../../../shared/test/megavein.test.ts#L65-L82)

### Spawn location outside the intended map area

**Symptom:** A megavein appears at a spot index larger than the intended map width.

**Cause:** `rollMegaVein` passes `freeVeinSpots(state)` straight to `createMegaVein` without applying a `< spotCount` filter. If the caller builds `allowedSpots` from a broader pool, high indices can leak into the spawn point.

**Fix:** Build `allowedSpots` from `freeVeinSpots(state)` filtered by `< spotCount` before calling `rollMegaVein`. Confirm that ordinary veins occupying high indices make high indices unavailable through `freeVeinSpots`, and that `asteroidNodeCount(asteroidSeed(state.id))` defines the real map width.

**Section sources**
- [megavein.ts:58-73](../../../shared/src/sim/megavein.ts#L58-L73)
- [veins.ts:35-44](../../../shared/src/sim/veins.ts#L35-L44)
- [megavein.test.ts:124-141](../../../shared/test/megavein.test.ts#L124-L141)

### Invalid or empty `allowedSpots`

**Symptom:** A megavein is created at an unexpected node, or a crash occurs when no free spots exist.

**Cause:** `createMegaVein` uses `Math.min(allowedSpots.length - 1, ...)` to clamp the random index. With an empty array, `length - 1` equals `-1`, so the clamped index is always `-1` and the resulting megavein points at `allowedSpots[-1]`, i.e., `undefined`.

**Fix:** Ensure `allowedSpots` is non-empty before calling `createMegaVein`. In practice this guard lives in `rollMegaVein`, which returns the original state when `freeVeinSpots` is empty, so callers should route all spawns through `rollMegaVein` rather than calling `createMegaVein` directly.

**Section sources**
- [megavein.ts:27-44](../../../shared/src/sim/megavein.ts#L27-L44)
- [megavein.test.ts:124-141](../../../shared/test/megavein.test.ts#L124-L141)

### Call Examples

#### Rolling a megavein during mine settlement

Call `rollMegaVein(state, taps, rng, now, newId)`. Use the accumulated tap count for the settlement window rather than a single tap. If the spawn succeeds, attach the returned `megaVein` to the updated state. If it fails, reuse the original state unchanged.

If you need to restrict spawns to the first `N` asteroid nodes, derive `spots = freeVeinSpots(state).filter(s => s < N)` yourself before calling `rollMegaVein`, since the helper does not filter by `spotCount`.

**Section sources**
- [megavein.ts:58-73](../../../shared/src/sim/megavein.ts#L58-L73)
- [megavein.test.ts:94-105](../../../shared/test/megavein.test.ts#L94-L105)

#### Hitting it with applied taps

Call `applyMegaHit(state, now)` when the player successfully strikes the megavein. Read `drops` for UI or auditing and commit `state` back to the simulation store. After `tapsLeft` reaches zero, `state.megaVein` will be null.

**Section sources**
- [megavein.ts:60-73](../../../shared/src/sim/megavein.ts#L60-L73)
- [megavein.test.ts:56-72](../../../shared/test/megavein.test.ts#L56-L72)

#### Missing several times and seeing it disintegrate

Call `applyMegaMiss(state, now)` for every miss that should weaken the megavein. Stop applying after `megaVeinActive` returns false. On the miss that reduces `hp` to zero, `state.megaVein` becomes null.

**Section sources**
- [megavein.ts:75-82](../../../shared/src/sim/megavein.ts#L75-L82)
- [megavein.test.ts:65-82](../../../shared/test/megavein.test.ts#L65-L82)

#### Settling an expired megavein on next settle

Call `settleMegaVein(state, now)` whenever normalizing player state for persistence or synchronization. The function removes the megavein if it no longer satisfies `megaVeinActive`.

**Section sources**
- [megavein.ts:46-53](../../../shared/src/sim/megavein.ts#L46-L53)
- [megavein.test.ts:77-82](../../../shared/test/megavein.test.ts#L77-L82)

## Conclusion

The megavein subsystem separates spawn chance, creation, lifetime, hit drops, miss damage, and cleanup into small pure functions. Its main safeguards are:

- One active megavein at a time, guarded by `rollMegaVein`.
- Cumulative spawn probability based on collected taps via `1 - (1 - p)^taps`.
- Guaranteed base-color drops calculated from drill, drill-plus-one, and base color count.
- Separate decay mechanisms: `tapsLeft` for hits and `hp` for misses.
- Lifetime expiration enforced by `megaVeinActive` and normalized by `settleMegaVein`.
- Placement restricted to `freeVeinSpots` managed by the caller.

Correct integration requires choosing the right function for the right phase, reading `drops` from `applyMegaHit`, guarding against a preexisting megavein, respecting storage capacity through `addDropsCredited`, treating `tapsLeft` and `hp` as distinct resources, and filtering `freeVeinSpots` by the intended `spotCount` before passing it into `createMegaVein`.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Constants Summary

| Constant Category | Fields Affected |
| --- | --- |
| Location | `asteroidNodeCount`, `spot` |
| Lifetime | `MEGA_VEIN_TTL_MS`, `spawnAt`, `expiresAt` |
| Duration budget | `MEGA_VEIN_MIN_TAPS`, `MEGA_VEIN_MAX_TAPS`, `maxTaps` |
| Miss resilience | `MEGA_VEIN_HP`, `maxHp`, `hp` |
| Payout | `MEGA_VEIN_TAP_BONUS`, `ORE_LEVELS`, `BASE_COLORS` |
| Chance | `MEGA_VEIN_SPAWN_CHANCE`, `megaVeinSpawnChance` |

Tests verify minimum and maximum tap counts, HP boundaries, deterministic four-color output, level capping at five, lifetime settlement, and spawn filtering against ordinary veins and map limits.

**Section sources**
- [config.ts](../../../shared/src/config.ts)
- [megavein.test.ts:1-143](../../../shared/test/megavein.test.ts#L1-L143)