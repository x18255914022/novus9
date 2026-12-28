---
title: "Mining: Ore Rolls, Drops & Storage"
source: qoder-repowiki
slug: "mining-submodule"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: "simulation-engine"
---
# Mining: Ore Rolls, Drops & Storage

<cite>
**Referenced Files in This Document**
- [mining.ts](../../../shared/src/sim/mining.ts)
- [config.ts](../../../shared/src/config.ts)
- [types.ts](../../../shared/src/types.ts)
- [rng.ts](../../../shared/src/rng.ts)
- [state.ts](../../../shared/src/sim/state.ts)
- [daily.ts](../../../shared/src/sim/daily.ts)
- [mining.test.ts](../../../shared/test/mining.test.ts)
- [app.ts](../../../apps/server/src/app.ts)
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
This document explains the **mining subsystem** that lives in `shared/src/sim/mining.ts`. It is a purely functional (immutable-state) module consumed by both the server and the client to simulate mining gameplay: rolling ore levels and colors, computing tap power and rare chance, placing drops into stock, tracking quota progress, and unlocking drill advancement. Because this is shared library code, every exported function takes the current `PlayerState` as its first argument and returns a *new* state object rather than mutating global config or fields — immutability is the single most important correctness rule for callers.

## Project Structure
The mining module is small and self-contained. It depends on three thin layers:
- `../config` — pure constants defining ore levels, base chances, capacity tables, enhancer rates, weapon stats, quotas, and the `quotaFor` helper.
- `../rng` — the `Rng` interface and deterministic RNG implementations (`mulberry32`) used for reproducible rolls.
- `../types` — the immutable data shapes (`PlayerState`, `TapResult`, `TapDrop`, `OreLevel`, `BaseColor`, `OreColor`, `EnhancerType`, etc.).
- `./state` — re-exported `createPlayerState` for constructing a fresh `PlayerState`.
- `../sim/daily` — the `dailyYield` helper that scales rare chance for autotap batches; imported at call sites in the server pipeline but not directly inside this module.

```mermaid
graph TB
    subgraph "Consumers"
        Server["Server app.ts / actions.ts"]
        Client["Client store / HUD"]
    end

    subgraph "Mining module (mining.ts)"
        RollOre["rollOreLevel"]
        RollTap["rollTap"]
        Apply["applyTap / applyTapCredited"]
        AddDrops["addDrops / addDropsCredited"]
        Capacity["storageCapacity / storageUsed"]
        Quota["quotaProgress / isQuotaComplete / syncPendingDrill"]
    end

    subgraph "Shared libraries"
        Config["config.ts<br/>constants + quotas + quotaFor"]
        Rng["rng.ts<br/>Rng interface"]
        Types["types.ts<br/>shapes"]
        State["state.ts<br/>createPlayerState"]
        Daily["daily.ts<br/>dailyYield"]
    end

    Server --> RollTap
    Server --> AddDrops
    Server --> Apply
    Server --> Quota
    Client --> RollTap
    Client --> Apply
    Client --> Capacity

    RollOre --> Config
    RollTap --> RollOre
    RollTap --> Apply
    AddDrops --> Capacity
    Apply --> Capacity
    Quota --> Config
    RollTap --> Rng
    RollOre --> Rng
    Daily --> Server
```

**Diagram sources**
- [mining.ts:1-13](../../../shared/src/sim/mining.ts#L1-L13)
- [config.ts:1-40](../../../shared/src/config.ts#L1-L40)
- [types.ts:1-7](../../../shared/src/types.ts#L1-L7)
- [app.ts:239](../../../apps/server/src/app.ts#L239)

**Section sources**
- [mining.ts:1-30](../../../shared/src/sim/mining.ts#L1-L30)
- [config.ts:1-40](../../../shared/src/config.ts#L1-L40)

## Core Components
All exported symbols fall into four logical groups:

| Group | Functions | Responsibility |
| --- | --- | --- |
| Helpers & bonuses | `oreKey`, `enhancerLevel`, `weaponBonus` | Key generation and stat extraction |
| Tap statistics | `tapPower`, `rareChance`, `autoTapRate`, `levelChance`, `rollOreLevel` | Compute odds and determine level |
| Drop synthesis | `rollTap` | Produce a `TapResult` (base + optional rare) |
| Stock placement | `storageCapacity`, `storageUsed`, `addDrops`, `addDropsCredited`, `applyTap`, `applyTapCredited` | Mutate state immutably |
| Drill gating | `quotaProgress`, `isQuotaComplete`, `syncPendingDrill` | Gate drill advancement |

### TypeScript-Accurate Signatures

```ts
oreKey(level: OreLevel, color: OreColor): string
enhancerLevel(state: PlayerState, type: EnhancerType): number
weaponBonus(state: PlayerState): { power: number; rare: number; auto: number }
tapPower(state: PlayerState): number
rareChance(state: PlayerState): number
autoTapRate(state: PlayerState): number
levelChance(state: PlayerState, level: OreLevel): number
rollOreLevel(state: PlayerState, rng: Rng): OreLevel
rollTap(state: PlayerState, rng: Rng, veinColor?: BaseColor | null, yieldMul = 1): TapResult
storageCapacity(state: PlayerState): number
storageUsed(state: PlayerState): number
addDrops(state: PlayerState, drops: TapDrop[]): PlayerState
addDropsCredited(state: PlayerState, drops: TapDrop[]): { state: PlayerState; drops: TapDrop[] }
applyTap(state: PlayerState, result: TapResult): PlayerState
applyTapCredited(state: PlayerState, result: TapResult): { state: PlayerState; drops: TapDrop[] }
quotaProgress(state: PlayerState, level: OreLevel): { color: OreColor; have: number; need: number }[]
isQuotaComplete(state: PlayerState, level: OreLevel): boolean
syncPendingDrill(state: PlayerState): PlayerState
```

Each function takes the full `PlayerState` so that nothing is read from or written to any global variable. Every function that changes the game world returns a brand-new state object built with spread operators, leaving the caller's input untouched. This design enables deterministic replay, simple diff-based persistence, and concurrent use without locks.

**Section sources**
- [mining.ts:1-178](../../../shared/src/sim/mining.ts#L1-L178)
- [types.ts:1-7](../../../shared/src/types.ts#L1-L7)

## Architecture Overview
The mining pipeline has two distinct phases that are frequently confused:

1. **Roll time** — when the ore is determined. This is where `rollOreLevel` picks a level via the cascade, `BASE_COLORS` picks a color at random, `rareChance` decides whether a rare drop exists, and `yieldMul` scales rare chance for autotap batches.
2. **Apply time** — when the determined ore is actually placed into `stock` and `mined`. This is where `storageCapacity`/`storageUsed` clamp the amount and where a full storage short-circuits credit return.

```mermaid
flowchart TD
    Start(["rollTap called"]) --> CheckVein{"veinColor provided?"}
    CheckVein -->|Yes| SetMax["level = min(drill+1, max level)"]
    CheckVein -->|No| Cascade["rollOreLevel<br/>cascade top-down"]
    SetMax --> ColorForce["color = veinColor"]
    Cascade --> ColorRandom["color = BASE_COLORS[random index]"]
    ColorForce --> RareRoll{"rng < rareChance * yieldMul?"}
    ColorRandom --> RareRoll
    RareRoll -->|Yes| WithRare["base + rare"]
    RareRoll -->|No| NoRare["base only"]
    WithRare --> Return([return TapResult])
    NoRare --> Return
    Return --> ApplyTime(["applyTap / applyTapCredited"])
    ApplyTime --> FullCap{"storageUsed >= capacity?"}
    FullCap -->|Yes| ShortCircuit["return original state (no drops)"]
    FullCap -->|No| Place["addOre per drop"]
    Place --> Done(["return new PlayerState"])
```

**Diagram sources**
- [mining.ts:64-120](../../../shared/src/sim/mining.ts#L64-L120)

## Detailed Component Analysis

### oreKey(level, color) → string
Builds the stable lookup key used for both `mined` and `stock` maps. The key is `` `${level}:${color}` ``, e.g. `"3:black"` or `"1:rare"`. It appears as the join point between configuration, quota tracking, and storage accounting, which makes it the canonical identifier for an ore bucket.

**Section sources**
- [mining.ts:16-18](../../../shared/src/sim/mining.ts#L16-L18)
- [mining.ts:100-110](../../../shared/src/sim/mining.ts#L100-L110)

### enhancerLevel(state, type) → number
Sums the `level` of every active enhancer whose `type` matches and whose `slot` is not `null`. Slot filtering matters because un-slotted enhancers must not inflate power/rare/auto/statistics even if they exist on the player card.

**Section sources**
- [mining.ts:20-24](../../../shared/src/sim/mining.ts#L20-L24)

### weaponBonus(state) → { power, rare, auto }
Finds all weapons present in `state.weapons` and aggregates their `power`, `rare`, and `auto` deltas. This lets three distinct balance axes — **might** (power), **precision** (rare chance), and **flow** (autotap rate) — each receive independent contributions from both enhancers and faction weapons.

**Section sources**
- [mining.ts:26-34](../../../shared/src/sim/mining.ts#L26-L34)
- [config.ts:220-239](../../../shared/src/config.ts#L220-L239)

### tapPower(state) → number
Returns the base units of common ore handed out per tap. It sums `BASE_TAP_POWER`, plus the total might enhancer level multiplied by `ENHANCER_POWER_PER_LEVEL`, plus the weapon power bonus.

**Section sources**
- [mining.ts:36-36](../../../shared/src/sim/mining.ts#L36-L36)
- [config.ts:32-36](../../../shared/src/config.ts#L32-L36)

### rareChance(state) → number
Returns the per-tap probability of spawning a rare drop, clamped to at most 1. It adds `RARE_BASE_CHANCE` (0.12) plus the precision enhancer contribution (`level × ENHANCER_RARE_PER_LEVEL`) plus the weapon rarity bonus. Note this value is a *probability*, not a percentage, so callers compare it against `rng.next()`.

**Section sources**
- [mining.ts:38-40](../../../shared/src/sim/mining.ts#L38-L40)
- [config.ts:32-36](../../../shared/src/config.ts#L32-L36)

### autoTapRate(state) → number
Yields taps-per-second. Starts from `BASE_AUTOTAP_RATE` and adds flow enhancer levels scaled by `ENHANCER_AUTOTAP_PER_LEVEL`, then the weapon auto bonus. Autotap batches consume energy proportional to this rate; note that `dailyYield` does **not** scale this rate — it scales the rare-roll multiplier passed into `rollTap` instead.

**Section sources**
- [mining.ts:42-44](../../../shared/src/sim/mining.ts#L42-L44)
- [config.ts:38-42](../../../shared/src/config.ts#L38-L42)
- [app.ts:239](../../../apps/server/src/app.ts#L239)

### levelChance(state, level) → number
Encodes the gate rules for which ore levels can be produced by `rollOreLevel`:
- Levels above `drill + 1` return 0 (strictly blocked).
- The base chance comes from `LEVEL_BASE_CHANCE[level]`.
- When the requested level equals `drill`, a flat `DRILL_LEVEL_BONUS` (0.15) is added.
- When the requested level equals `drill + 1` — the next-open level — the base chance is multiplied by `1 + enhancerLevel(resonance) * ENHANCER_RESONANCE_PER_LEVEL`. Resonance does **not** ungate the level; it only boosts the already-gated probability.
- The final value is clamped to 1.

This cascade means that rolling from drill 2 gives you a shot at level 3, but only at `LEVEL_BASE_CHANCE[3] × (1 + resonance)`; level 2 gets the same base chance plus the flat drill bonus.

**Section sources**
- [mining.ts:46-54](../../../shared/src/sim/mining.ts#L46-L54)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)

### rollOreLevel(state, rng) → OreLevel
Walks downward from `top = min(drill + 1, ORE_LEVELS.length)` down to 2, returning the first level whose `levelChance` beats `rng.next()`. If nothing succeeds, it always falls back to 1. This guarantees level 1 is a safe fallback and produces the intended "highest possible first" bias.

**Section sources**
- [mining.ts:56-62](../../../shared/src/sim/mining.ts#L56-L62)

### rollTap(state, rng, veinColor?, yieldMul = 1) → TapResult
The entry point for synthesizing one tap's worth of ore:
- If `veinColor` is truthy, the level is forced to the maximum available level (`min(drill + 1, ORE_LEVELS.length)`), bypassing the cascade entirely, and the color is forced to `veinColor`. No level nor color randomness occurs.
- Otherwise, the level comes from `rollOreLevel` and the color is picked uniformly from `BASE_COLORS` (capped to array length).
- The base drop carries `{ level, color, amount: tapPower(state) }`.
- A rare drop is rolled independently using `rng.next() < rareChance(state) * yieldMul`. If successful, `rare` is `{ level, color: 'rare', amount: RARE_DROP_AMOUNT }`.

Because `yieldMul` defaults to `1`, autotap batches scale rare chance linearly with batch size — passing `dailyYield(rollState)` (from `daily.ts`) as `yieldMul` makes rare odds match the tiered daily contract curve. Callers must not forget this multiplier; otherwise autotap will under-reward compared to manual tapping.

**Call examples.**
- **Open-roll tap** (normal click): `rollTap(player(), rng)` yields a level from the cascade and a random base color.
- **Vein-colored tap** (a discovered vein): `rollTap(player(), rng, 'black')` forces level `drill + 1` and color `'black'`, skipping the cascade entirely.
- **Autotap batch** with daily scaling: `rollTap(tapped, ctx.rng, tappedColor, dailyYield(rollState))` as done by the server pipeline.

**Section sources**
- [mining.ts:64-80](../../../shared/src/sim/mining.ts#L64-L80)
- [config.ts:24-28](../../../shared/src/config.ts#L24-L28)
- [app.ts:235-239](../../../apps/server/src/app.ts#L235-L239)

### storageCapacity(state) / storageUsed(state)
- `storageCapacity` indexes `STORAGE_CAPACITY[state.structures.storage]` so that storage upgrades directly expand the cap.
- `storageUsed` sums every value in `state.stock`. Both run in O(1) and O(S) respectively where S is the number of non-zero stock keys, and are read on nearly every tap path.

**Section sources**
- [mining.ts:82-86](../../../shared/src/sim/mining.ts#L82-L86)

### Internal: addOre(state, level, color, amount) → { state, added }
Immutably increments `state.mined[key]` and `state.stock[key]` by the clamped amount. The clamp is `Math.max(0, Math.min(amount, free))`, where `free = storageCapacity - storageUsed`. If nothing fits, it returns the unchanged state and `added: 0`. This single helper is what keeps `addDrops`, `addDropsCredited`, `applyTap`, and `applyTapCredited` consistent.

**Section sources**
- [mining.ts:88-106](../../../shared/src/sim/mining.ts#L88-L106)

### addDrops(state, drops) → PlayerState
Iterates drops and threads the resulting state through each `addOre` call, finally returning the accumulated new state. It **always appends** whatever the clamp allows — callers that need to know how much fit cannot use this function. Typical usage: bulk events such as a megavein hit that must persist regardless of UI feedback.

**Section sources**
- [mining.ts:108-112](../../../shared/src/sim/mining.ts#L108-L112)

### addDropsCredited(state, drops) → { state, drops }
Mirrors `addDrops` but collects only the portions that actually fit. The returned `drops` array contains clones of the originals with `amount` replaced by the per-drop `added` value. If a drop contributed zero, it is omitted entirely. This is the correct choice whenever the caller wants to render a "+N" popup — a drop that was silently dropped by a full storage must not show up. An important rule: when the storage is already full, nothing is appended and the `drops` list is empty, signalling the client to skip the "+N" popup.

**Section sources**
- [mining.ts:114-126](../../../shared/src/sim/mining.ts#L114-L126)

### applyTap(state, result) → PlayerState
The simplest placement path: if the storage is already full, return the input state unchanged (a no-op). Otherwise attempt to place `result.base`, and if a `result.rare` exists, attempt to place it too using the state updated by the base placement. Returns the possibly-modified state. Use this when there is no need to report the actual credited amount.

**Section sources**
- [mining.ts:128-133](../../../shared/src/sim/mining.ts#L128-L133)

### applyTapCredited(state, result) → { state, drops }
The version that reports exactly what fit:
- Short-circuits to `{ state, drops: [] }` when the storage is full, so clients never pop up a "+N" on a full inventory.
- Places `result.base`; if anything was added it is appended to `credited` with its clamped `amount`.
- Then places `result.rare` (if present) against the post-base state, again appending only what actually fit.

The subtle invariant: the rare roll in `rollTap` happens *before* placement, so even a partially-filled storage can earn a rare that failed to fit; the caller receives the rare omission, i.e. the rare never appears in `credits`. The server relies on this shape to send only genuinely credited drops back to the client ([app.ts:239-245](../../../apps/server/src/app.ts#L239-L245)).

**Section sources**
- [mining.ts:135-151](../../../shared/src/sim/mining.ts#L135-L151)
- [app.ts:235-245](../../../apps/server/src/app.ts#L235-L245)

### quotaProgress(state, level) → { color, have, need }[]
Produces one entry per `ALL_COLORS` for the given level. The `have` field is the mined count for that color clamped at `quotaFor(level, color)`, and `need` is the raw quota. Clamping `have` ensures that over-quota mining does not make the progress appear complete early.

**Section sources**
- [mining.ts:153-158](../../../shared/src/sim/mining.ts#L153-L158)
- [config.ts:1-16](../../../shared/src/config.ts#L1-L16)

### isQuotaComplete(state, level) → boolean
Checks whether every color's `have >= need` for the given level. All five colors (including `rare`) must meet their quotas; missing any one keeps the drill gated.

**Section sources**
- [mining.ts:160-162](../../../shared/src/sim/mining.ts#L160-L162)

### syncPendingDrill(state) → PlayerState
Advances `state.pendingDrill` to `state.drill + 1` **only when**:
1. The next level does not exceed `ORE_LEVELS.length`;
2. `pendingDrill` has not already reached or passed that level; and
3. `isQuotaComplete(state, next)` is true — i.e. **all colors** of the next level satisfy their quotas.

If none of these hold, it returns the original state unchanged. The server calls this once per tick after `trackProgress` so that completing the last color of a level instantaneously marks the next drill as ready to accept, rather than waiting for another command pass. The client also drives acceptance through the UI, using `pendingDrill` as the gate.

**Section sources**
- [mining.ts:164-168](../../../shared/src/sim/mining.ts#L164-L168)
- [app.ts:252](../../../apps/server/src/app.ts#L252)

## Dependency Analysis
The module has a deliberately shallow dependency graph, which is what allows the same file to run identically on the server and in the browser.

```mermaid
graph LR
    Config["config.ts<br/>ORE_LEVELS, LEVEL_BASE_CHANCE,<br/>DRILL_LEVEL_BONUS, RARE_BASE_CHANCE,<br/>BASE_COLORS, BASE_TAP_POWER,<br/>STORAGE_CAPACITY, WEAPONS,<br/>QUOTA_BY_LEVEL, *_PER_LEVEL,<br/>quotaFor"]
    Types["types.ts<br/>PlayerState, TapResult, TapDrop,<br/>OreLevel, BaseColor, EnhancerType,<br/>OreColor"]
    RNG["rng.ts<br/>Rng interface"]
    StateMod["state.ts<br/>createPlayerState"]
    Mine["mining.ts<br/>all exported functions"]

    Config --> Mine
    Types --> Mine
    RNG --> Mine
    StateMod --> Mine
```

**Diagram sources**
- [mining.ts:1-13](../../../shared/src/sim/mining.ts#L1-L13)

Key coupling observations:
- `levelChance` ties together `LEVEL_BASE_CHANCE`, `DRILL_LEVEL_BONUS`, and `ENHANCER_RESONANCE_PER_LEVEL` — changing any of these immediately retunes the cascade.
- `rollTap` consumes `BASE_COLORS`, `RARE_BASE_CHANCE`, `RARE_DROP_AMOUNT`, and `tapPower` in a single call, making `yieldMul` the only knob for adjusting rare odds without touching balances.
- `storageCapacity` reads the `structures.storage` integer from state; upgrading storage therefore affects every subsequent tap's ability to accept material.
- `syncPendingDrill` depends on `isQuotaComplete`, which depends on `quotaProgress`, which depends on `QUOTA_BY_LEVEL`. There is no circularity here, and the chain is read-only apart from the returned new state.
- The autotap rare-scaling contract flows outward: `dailyYield` (from `daily.ts`) is composed by the caller, not by `rollTap` itself.

**Section sources**
- [mining.ts:1-168](../../../shared/src/sim/mining.ts#L1-L168)
- [daily.ts:48-52](../../../shared/src/sim/daily.ts#L48-L52)
- [app.ts:239](../../../apps/server/src/app.ts#L239)

## Performance Considerations
- `storageUsed` iterates all stock keys on every tap path. Since stock entries grow with unique `(level, color)` pairs, and there are at most 5 × 5 = 25 such keys, this is bounded and fast in practice.
- `quotaProgress` allocates a new array and objects per call; cache it at the UI layer if you call it every frame for a level, and only rebuild on changes.
- `weaponBonus` and `enhancerLevel` both filter over arrays; they are small (weapons ≤ 9, enhancers limited by `MAX_ENHANCER_LEVEL` and slot count), so repeated calls are cheap.
- `syncPendingDrill` is a no-op when conditions fail — avoid calling it inside hot loops that mutate nothing useful.

## Troubleshooting Guide

### Pitfall 1: Mutating global config instead of passing state
Never write `LEVEL_BASE_CHANCE[...] = ...` or touch `STORAGE_CAPACITY` directly. Balance tuning belongs exclusively in `config.ts`; gameplay changes belong in functions that take `state` and return a new state. Tests like `mining.test.ts` rely on creating fresh states via `createPlayerState` precisely because the module never holds hidden mutable globals.

### Pitfall 2: Forgetting to check storageCapacity before crediting
`applyTap` and `applyTapCredited` internally guard against a full storage, but `addDrops` and `addDropsCredited` do **not** short-circuit early — they still thread state through each drop. If you need a guaranteed empty `credits` array on a full storage, prefer `applyTapCredited`. Conversely, if you must guarantee the drops are persisted regardless of UI, prefer `addDrops`. Remember: a full storage yields zero credited drops, so the client must skip the "+N" popup.

### Pitfall 3: Confusing roll time with apply time
`rollTap` determines *what* the tap yields but does **not** modify `stock`. `applyTap` / `applyTapCredited` are the ones that move ore into stock and `mined`. If you record the `TapResult` in a log and separately call `applyTap`, ensure the same RNG seed is used for both, or better yet, reuse the same `TapResult` object so the rare decision is singular and authoritative.

### Pitfall 4: Not accounting for dailyYield scaling of rare chance in autotap batches
Autotap computes rare chance per-tap, so the correct way to model a batch of N taps is `rareChance(state) * N`, expressed via `yieldMul`. The server passes `dailyYield(rollState)` as this multiplier, which returns `1` for the full-session tier, `0.5` for the half-session tier, and `0.25` for the third tier — meaning rare rolls are proportionally weaker as the daily session runs long. Passing `1` (the default) would dramatically over-report rare drops relative to manual taps. Always compute `yieldMul` from the batch state; never hardcode it.

### Pitfall 5: Using `applyTap` vs `applyTapCredited` for feedback
Use `applyTap` when the caller does not need to know how much fit. Use `applyTapCredited` when rendering a "+N" tooltip: on a full storage it returns an empty `drops` array, which is exactly the signal that tells the client to skip the popup.

### Pitfall 6: Resonance gating misunderstanding
Resonance multiplies the chance of the *next* level relative to the base chance; it does **not** grant access to levels above `drill + 1`. A player with drill 2 and high resonance still cannot produce level 4 ore — only the ratio for level 3 improves. Verify this with `levelChance` directly.

### Pitfall 7: Assuming `addDrops` reports fit amounts
`addDrops` returns only the resulting `PlayerState`; it discards how much actually fit. Any logic that needs the exact credited amounts (popups, daily counters, network payloads) must go through `addDropsCredited` or `applyTapCredited`.

## Conclusion
The mining subsystem is a compact, fully-functional core that separates ore determination (`rollOreLevel`/`rollTap`) from placement (`addDrops`/`applyTap`). Its safety relies on immutability: every mutating operation returns a new `PlayerState`, every statistic reads from the passed `state`, and the only external mutators are `config.ts` constants. Correct usage requires distinguishing roll time from apply time, respecting the full-storage short-circuit on credited paths, applying `yieldMul` (typically `dailyYield(...)`) for batched autotaps, and understanding that drill advancement waits until **every** ore color of the next level meets its quota. Together these rules keep client and server simulation identical and deterministic.