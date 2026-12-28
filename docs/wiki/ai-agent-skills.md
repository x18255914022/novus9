---
title: "AI Agent Skills Catalog"
source: qoder-repowiki
slug: "ai-agent-skills"
locale: en
branch: main
baseline_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
generated_from_commit: 25ed7c7f20e12cd5a548d64ba29e651221f78df3
parent: ""
---
# AI Agent Skills Catalog

<cite>
**Referenced Files in This Document**
- [SKILL.md (game-docs)](../../.agents/skills/game-docs/SKILL.md)
- [workflow-modes.md](../../.agents/skills/game-docs/references/workflow-modes.md)
- [doc-rules.md](../../.agents/skills/game-docs/references/doc-rules.md)
- [gdd-template.md](../../.agents/skills/game-docs/references/gdd-template.md)
- [feature-templates.md](../../.agents/skills/game-docs/references/feature-templates.md)
- [architecture-template.md](../../.agents/skills/game-docs/references/architecture-template.md)
- [check_docs.py](../../.agents/skills/game-docs/scripts/check_docs.py)
- [SKILL.md (router)](../../.agents/skills/router/SKILL.md)
- [routing-table.md](../../.agents/skills/router/references/routing-table.md)
- [engine-detection.md](../../.agents/skills/router/references/engine-detection.md)
- [custom-engines.md](../../.agents/skills/router/references/custom-engines.md)
- [SKILL.md (create-game-assets)](../../.agents/skills/create-game-assets/SKILL.md)
- [art-direction.md](../../.agents/skills/create-game-assets/references/art-direction.md)
- [raster-pipeline.md](../../.agents/skills/create-game-assets/references/raster-pipeline.md)
- [three-d-pipeline.md](../../.agents/skills/create-game-assets/references/three-d-pipeline.md)
- [provenance.md](../../.agents/skills/create-game-assets/references/provenance.md)
- [asset-manifest.json](../../.agents/skills/create-game-assets/assets/asset-manifest.json)
- [asset_report.py](../../.agents/skills/create-game-assets/scripts/asset_report.py)
- [build_preview_sheet.py](../../.agents/skills/create-game-assets/scripts/build_preview_sheet.py)
- [requirements.txt (create-game-assets)](../../.agents/skills/create-game-assets/scripts/requirements.txt)
- [SKILL.md (web-game-playtest)](../../.agents/skills/web-game-playtest/SKILL.md)
- [browser-plans.md](../../.agents/skills/web-game-playtest/references/browser-plans.md)
- [playtest.mjs](../../.agents/skills/web-game-playtest/scripts/playtest.mjs)
- [SKILL.md (game-loop)](../../.agents/skills/game-loop/SKILL.md)
- [direction.md](../../.agents/skills/game-loop/references/direction.md)
- [playtesting.md](../../.agents/skills/game-loop/references/playtesting.md)
- [checkpoints.md](../../.agents/skills/game-loop/references/checkpoints.md)
- [ultra.md](../../.agents/skills/game-loop/references/ultra.md)
- [SKILL.md (godot-2d-movement)](../../.agents/skills/godot-2d-movement/SKILL.md)
- [controller-recipes.md](../../.agents/skills/godot-2d-movement/references/controller-recipes.md)
- [test_character_controller.gd](../../.agents/skills/godot-2d-movement/assets/test_character_controller.gd)
- [SKILL.md (unity-csharp-scripting)](../../.agents/skills/unity-csharp-scripting/SKILL.md)
- [agent-checks.md](../../.agents/skills/unity-csharp-scripting/references/agent-checks.md)
- [check_unity_project.py](../../.agents/skills/unity-csharp-scripting/scripts/check_unity_project.py)
- [check_test_results.py](../../.agents/skills/unity-csharp-scripting/scripts/check_test_results.py)
- [SKILL.md (roblox-studio-workflow)](../../.agents/skills/roblox-studio-workflow/SKILL.md)
- [studio-mcp.md](../../.agents/skills/roblox-studio-workflow/references/studio-mcp.md)
- [manifest.json](../../mirofish/novus9-launch/package/manifest.json)
- [seed.json](../../mirofish/novus9-launch/seed.json)
- [seed.md](../../mirofish/novus9-launch/package/seed.md)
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

The `.agents/skills` directory contains 70+ reusable AI agent "skill packs" that turn broad game-development requests into focused, engine-aware workflows. Each skill is a folder with a `SKILL.md` describing its intent, optional configuration under `agents/`, optional scripts under `scripts/`, optional static data under `assets/`, and detailed reference notes under `references/`.

This document explains the recurring convention of these skill packs, catalogs the most representative skills for Novus-9 development, documents the launcher manifest and seed files used by the MiroFish simulation toolchain, and shows how to invoke, extend, and contribute new skills consistently.

## Project Structure

Every skill pack follows the same envelope so an agent host can discover it uniformly:

| Path | Purpose |
|---|---|
| `<name>/SKILL.md` | Front matter (`name`, `description`) plus the human-readable workflow, gotchas, references and related-skills list. |
| `<name>/references/*.md` | Deep detail not suitable for the one-page workflow: templates, routing tables, API guides. |
| `<name>/agents/openai.yaml` | Optional host-facing interface name, display name, short description and default prompt. |
| `<name>/scripts/*.py`, `*.mjs` | Helper tools invoked from `SKILL.md`; many declare dependencies inline via PEP 723 or a `requirements.txt`. |
| `<name>/assets/*` | Templates, manifests, sample projects and art-direct briefs copied into the workspace. |

```mermaid
graph TB
    subgraph "Skill envelope"
        SKILL["SKILL.md<br/>intent, workflow, references"]
        REFERENCES["references/<br/>deep detail"]
        AGENTS["agents/openai.yaml<br/>host interface"]
        SCRIPTS["scripts/<br/>helper tools"]
        ASSETS["assets/<br/>templates, manifests"]
    end
    SKILL --> REFERENCES
    SKILL --> SCRIPTS
    SKILL --> ASSETS
    AGENTS -.->|"optional"| SKILL
    SCRIPTS --> ASSETS
```

The repository also keeps a lock file listing every installed skill together with its commit, computed hash, source repository and normalized `skillPath`, which pins skills so updates can be reviewed before adoption.

**Section sources**
- [SKILL.md (game-docs):1-10](../../.agents/skills/game-docs/SKILL.md#L1-L10)
- [SKILL.md (router):1-10](../../.agents/skills/router/SKILL.md#L1-L10)
- [SKILL.md (create-game-assets):1-10](../../.agents/skills/create-game-assets/SKILL.md#L1-L10)

## Core Components

### The router skill

`router` is the entry point for any game-development request. It identifies the engine from project evidence, identifies the task category, and selects the smallest useful skill set. Its front matter declares the role, and its workflow table maps common intents ("make me a game", "how do I get started?", "playtest my browser game") to first moves.

Engine detection reads strong signals from the target project:

| Project evidence | Engine |
|---|---|
| `project.godot` | Godot, including C# |
| `Assets/` and `ProjectSettings/ProjectVersion.txt` | Unity |
| `*.uproject` | Unreal |
| `go.mod` with `github.com/hajimehoshi/ebiten/v2` | Ebitengine |
| `Cargo.toml` with `bevy` | Bevy |
| Imports of `phaser`, `pixi.js` or `three` in game code | Phaser, PixiJS or three.js |
| `game.project` | Defold |
| `conf.lua` or `main.lua` calling `love.*` | LÖVE |
| Python importing `pygame` | pygame |
| `.rbxl`, `.rbxlx` or a Rojo project | Roblox |

The full routing table maps every authored skill to trigger words, file signals, companions and known gaps, separating Engine skills, Disciplines and Genres. When two skills match, the current problem takes priority; when a custom or unsupported engine is detected, the router falls back to local APIs rather than fabricating a skill.

**Section sources**
- [SKILL.md (router):1-30](../../.agents/skills/router/SKILL.md#L1-L30)
- [routing-table.md](../../.agents/skills/router/references/routing-table.md)
- [engine-detection.md](../../.agents/skills/router/references/engine-detection.md)
- [custom-engines.md](../../.agents/skills/router/references/custom-engines.md)

### The game-docs skill

`game-docs` writes and maintains a game's design documentation. It deliberately restricts output: a one-page GDD with a feature index and short per-feature notes, kept in sync with code through `scripts/check_docs.py`. It refuses to generate large design-note sets before code exists, and refuses to restructure an existing GDD unless the user explicitly asks.

Its workflow mode table drives behavior:

| User wants | Mode |
|---|---|
| a GDD, and there is none | **A. Draft the GDD** |
| a new feature written up | **B. New feature** |
| a feature changed after playtest, tuning, rework or cut | **C. Change a feature** |
| the docs to match code just written | **D. Sync after coding** |
| an existing GDD split into this layout | **E. Migrate** |
| a design decision recorded | **F. Record a decision** |

Mode A drafts the GDD from the template and the core features' design notes. Mode D creates `implementation.md` and `testing.md` against real code and uses proof annotations only where a named test proves the criterion. Mode E validates migrations with `--old <copy> --max-issues 0` so no reported line is hidden. Modes B, C and F handle incremental evolution without bloating the GDD.

Verification runs `python3 scripts/check_docs.py <project>/docs` (or another docs folder) and exits 0 on success, 1 after every `ERROR` and confirmed `WARNING` are fixed, or 2 for the wrong folder or `--gdd` name. A `NOTE gdd-no-index` means the GDD is not in this layout — acceptable, and the checker does not want you to restructure it.

**Section sources**
- [SKILL.md (game-docs):11-91](../../.agents/skills/game-docs/SKILL.md#L11-L91)
- [workflow-modes.md](../../.agents/skills/game-docs/references/workflow-modes.md)
- [doc-rules.md](../../.agents/skills/game-docs/references/doc-rules.md)
- [check_docs.py](../../.agents/skills/game-docs/scripts/check_docs.py)

### The create-game-assets skill

`create-game-assets` plans, generates or sources consistent game art and validates it before import. It treats image generation as one production tool inside a controlled pipeline, never proof that an asset is shippable.

Its eleven-step core workflow inspects before inventing, locks the technical frame, names the visual system, produces an asset manifest, approves one visual target, produces families, normalizes deterministically, imports with engine-native settings, validates in context and records provenance, then checks the result. It then branches into the right production path depending on whether the need is a controlled edit, a new 2D family, true pixel art, a tileset, UI art, a 3D model or unavailable generation/edit tools.

Quality gates cover cohesion, gameplay read, technical fit, animation stability, tiling, 3D transforms/UV/topology and rights. Known gotchas include fake transparency, halo around cut-outs, pseudo pixel art, mipmaps on pixel art, unsliced sprite sheets, character drift between batches, texture bleeding, block-compression sizing and undeclared AI content — all of which have concrete checks rather than hand-wavy rules.

The `scripts/asset_report.py` inspector enforces constraints such as size, alpha presence, color count and JSON reports usable by build tooling; it exits 1 when an explicit constraint fails so a script can gate the build. The bundled `scripts/build_preview_sheet.py` builds nearest-neighbor contact sheets over a checkerboard. Both scripts are run with Pillow declared inline (PEP 723) and need Python 3.10+. `assets/asset-manifest.json` is the copyable manifest and `assets/art-direction-brief.md` is the copyable brief template referenced by step 2.

**Section sources**
- [SKILL.md (create-game-assets):1-219](../../.agents/skills/create-game-assets/SKILL.md#L1-L219)
- [asset-manifest.json](../../.agents/skills/create-game-assets/assets/asset-manifest.json)
- [asset_report.py](../../.agents/skills/create-game-assets/scripts/asset_report.py)
- [build_preview_sheet.py](../../.agents/skills/create-game-assets/scripts/build_preview_sheet.py)

### The web-game-playtest skill

`web-game-playtest` playtests a browser game through real inputs and verifies outcomes with screenshots, game state and browser errors. Its workflow finds the launch command and expected outcome, picks an observable before → input → after sequence, waits for interactive state, captures the whole viewport, and reads page exceptions alongside DOM changes.

The bundled `scripts/playtest.mjs` runner accepts either a standalone HTML file via `--file` or a local server URL, driven by a JSON plan. Plans declare viewport, steps (`visible`, `expectText`, `expectState`, `press`, `down`/`up`, `click`/`tap`, `hold`, `holdTouch`, `drag`, `reload`, `capture`) and output directories. Canvas and touch handling follow `references/browser-plans.md`, which describes stable milestones over exact coordinates, touch fractions measured from an element's padding box, video capture via FFmpeg and safe CI practices.

Exit codes are meaningful: 0 means the plan finished with no captured browser errors, 1 a browser or test failure, 2 a setup or plan error. A `report.json` records the browser version and target, excluding the URL query and fragment, and offline mode records the HTML file SHA-256 and flags requests for other local files. Verified with Node.js 24 and Playwright 1.66; the runner needs Node 22+ and a Chromium, Chrome or Edge installation.

**Section sources**
- [SKILL.md (web-game-playtest):1-108](../../.agents/skills/web-game-playtest/SKILL.md#L1-L108)
- [browser-plans.md](../../.agents/skills/web-game-playtest/references/browser-plans.md)
- [playtest.mjs](../../.agents/skills/web-game-playtest/scripts/playtest.mjs)

### Representative engine-specific skills

#### Game loop

`game-loop` builds a complete playable game from a short idea or iterates on an existing game autonomously. It matches effort to budget across Quick Play (up to 3 passes), Arcade (default, up to 8), Overdrive (up to 16), Insane (up to 32) and Ultra (no pass cap). It plays like a newcomer, follows evidence, replays decisions and hands over a working deliverable inspected at play size, not just a screenshot. Passes are tied to explicit time/token/cost limits, and earlier review stops sooner when little remains worth changing. Optional helpers in `references/` cover direction interpretation, playtesting methodology, checkpoints and the long-running Ultra policy.

**Section sources**
- [SKILL.md (game-loop):1-111](../../.agents/skills/game-loop/SKILL.md#L1-L111)
- [direction.md](../../.agents/skills/game-loop/references/direction.md)
- [playtesting.md](../../.agents/skills/game-loop/references/playtesting.md)
- [checkpoints.md](../../.agents/skills/game-loop/references/checkpoints.md)
- [ultra.md](../../.agents/skills/game-loop/references/ultra.md)

#### Godot 2D movement

`godot-2d-movement` targets Godot 4.8 `CharacterBody2D` controllers in GDScript. It requires reading the scene first, choosing `MOTION_MODE_GROUNDED` versus `MOTION_MODE_FLOATING`, setting velocity and calling `move_and_slide()` once per `_physics_process()`, and reading results afterwards. It delegates coyote time, jump buffering, variable jump height and apex tuning to `platformer`, while supplying the Godot hooks those conventions consume. Verification copies `assets/test_character_controller.gd` into `res://tests/` and runs headlessly, treating each `FAIL` line as a named broken behaviour. Headless running in CI belongs to `godot-gdscript-headless-testing`.

**Section sources**
- [SKILL.md (godot-2d-movement):1-41](../../.agents/skills/godot-2d-movement/SKILL.md#L1-L41)
- [controller-recipes.md](../../.agents/skills/godot-2d-movement/references/controller-recipes.md)
- [test_character_controller.gd](../../.agents/skills/godot-2d-movement/assets/test_character_controller.gd)

#### Unity C# scripting

`unity-csharp-scripting` targets Unity 6.3 LTS (6000.3), C# 9 on .NET Standard 2.1. It picks callbacks by purpose, exposes tunables with `[SerializeField] private`, moves files together with their `.meta` to preserve GUIDs, and relies on `scripts/check_unity_project.py` to validate `.meta` integrity, duplicate GUIDs and missing script references before attempting compilation. Behavior is proven through EditMode/PlayMode NUnit tests collected by `scripts/check_test_results.py` or a connected Editor. Package and Engine docs come from the project's own `Packages/manifest.json` and `ProjectVersion.txt` rather than a pinned external link.

**Section sources**
- [SKILL.md (unity-csharp-scripting):1-80](../../.agents/skills/unity-csharp-scripting/SKILL.md#L1-L80)
- [agent-checks.md](../../.agents/skills/unity-csharp-scripting/references/agent-checks.md)
- [check_unity_project.py](../../.agents/skills/unity-csharp-scripting/scripts/check_unity_project.py)
- [check_test_results.py](../../.agents/skills/unity-csharp-scripting/scripts/check_test_results.py)

#### Roblox Studio workflow

`roblox-studio-workflow` edits and tests a Roblox place or Rojo project as a collaborator, not a blank repository. It establishes the source of truth (Studio vs Rojo vs Script Sync vs generated build), inventories before proposing structure, plans the smallest compatible edit, creates meaningful Instances, respects execution and replication boundaries, tests the actual risk on the smallest rung of the verification ladder, cleans experiments and reports precise evidence. When Studio MCP tools such as `list_roblox_studios`, `execute_luau`, `multi_edit`, `start_stop_play`, `get_console_output` and `screen_capture` are available, the same ladder runs through them instead of asking the user to click. If they are absent, the manual Studio and Rojo path is the full default; nothing here requires MCP.

**Section sources**
- [SKILL.md (roblox-studio-workflow):1-70](../../.agents/skills/roblox-studio-workflow/SKILL.md#L1-L70)
- [studio-mcp.md](../../.agents/skills/roblox-studio-workflow/references/studio-mcp.md)

## Architecture Overview

Skills compose in layers: `router` dispatches to engine skills (Godot, Unity, Unreal, Ebitengine, Bevy, Phaser, PixiJS, three.js, Defold, LÖVE, pygame, Roblox), disciplines (art direction, visuals, AI, procedural generation, audio, shaders, physics tuning, level design, input systems, game feel, camera systems, UI/UX, performance optimization) and genres (roguelike, platformer, card game, tower defense, RPG, visual novel, FPS, survival-crafting). The `game-docs` discipline owns cross-engine documentation, while `web-game-playtest` provides engine-independent browser QA. The optional `agents/openai.yaml` supplies a host-facing display name, short description and default prompt.

```mermaid
graph TB
    ROUTER["router<br/>engine detection + routing table"]
    GAMELOOP["game-loop<br/>build and iterate"]
    DOCS["game-docs<br/>GDD + feature notes"]
    ASSETS["create-game-assets<br/>pipeline + QA"]
    PLAYTEST["web-game-playtest<br/>Playwright + plans"]
    GODOT["godot-* skills<br/>engine API"]
    UNITY["unity-* skills<br/>engine API"]
    ROBLOX["roblox-* skills<br/>engine API"]
    DISCIPLINE["cross-engine disciplines"]
    GENRE["genre skills"]

    ROUTER --> GAMELOOP
    ROUTER --> DISCIPLINE
    ROUTER --> GENRE
    DISCIPLINE --> DOCS
    DISCIPLINE --> ASSETS
    GENRE --> GODOT
    GENRE --> UNITY
    GENRE --> ROBLOX
    GAMELOOP --> PLAYTEST
```

[No sources needed since this diagram shows conceptual layering, not exact code structure]

## Detailed Component Analysis

### How a skill pack is organized internally

Every skill pack exposes a consistent surface that the host and the writer both rely on:

```mermaid
flowchart TD
    ENTRY["SKILL.md front matter<br/>name, description"]
    BODY["Workflow sections:<br/>when to use, steps, gotchas"]
    MODES["workflow modes<br/>conditional sub-flow"]
    REFERENCE["references/<br/>deep detail"]
    TOOL["scripts/<br/>helper tools"]
    TPL["assets/<br/>templates, manifests"]
    HOST["agents/openai.yaml<br/>host interface"]

    ENTRY --> BODY
    BODY --> MODES
    BODY --> REFERENCE
    BODY --> TOOL
    BODY --> TPL
    HOST -.-> ENTRY
```

The `game-docs` skill demonstrates this fully: front matter narrows scope, the workflow table selects a mode, each mode has a numbered procedure, references hold templates and doc rules, `scripts/check_docs.py` validates output, and `agents/openai.yaml` names the host interface.

**Diagram sources**
- [SKILL.md (game-docs):1-91](../../.agents/skills/game-docs/SKILL.md#L1-L91)
- [workflow-modes.md](../../.agents/skills/game-docs/references/workflow-modes.md)
- [doc-rules.md](../../.agents/skills/game-docs/references/doc-rules.md)

### Invoking a skill from a task prompt

A prompt becomes actionable when the router resolves it to a skill. The canonical pattern is to prefix the chosen skill with `$` so the host resolves it from its trusted skill list, for example referencing `$game-docs`, `$router`, `$prototype-fast`, `$game-jam`, `$level-design`, `$web-game-playtest` and engine-specific skills such as `$godot-2d-movement` or `$roblox-simulator-economy`.

The `game-docs` skill lists its related skills precisely as they should be referenced downstream, and the router table maps keywords such as "art direction", "sprite sheet", "behavior tree", "save/load", "mixing" and "low FPS" to specific skills plus companions. When no skill fits, the router instructs staying with the custom or unsupported engine and mapping the task to local APIs using project code, examples and build tools.

**Section sources**
- [SKILL.md (game-docs):75-91](../../.agents/skills/game-docs/SKILL.md#L75-L91)
- [routing-table.md](../../.agents/skills/router/references/routing-table.md)
- [SKILL.md (router):90-115](../../.agents/skills/router/SKILL.md#L90-L115)

### Locating references for deeper detail

Each skill's `SKILL.md` ends with a Resources section pointing to `references/` documents that contain the details too verbose for the workflow itself. Examples:

- `game-docs`: references to `workflow-modes.md`, `doc-rules.md`, `gdd-template.md`, `feature-templates.md`, `architecture-template.md` and the read-only checker script.
- `router`: references to `routing-table.md`, `engine-detection.md` and `custom-engines.md`.
- `create-game-assets`: references to `art-direction.md`, `raster-pipeline.md`, `three-d-pipeline.md` and `provenance.md`, plus `scripts/asset_report.py` and `scripts/build_preview_sheet.py`.
- `web-game-playtest`: references to `browser-plans.md` describing canvas, touch, action keys, drag paths, video review and safe repetition.
- `game-loop`: `references/` covering direction interpretation, playtesting methodology, checkpoints and the Ultra pass policy.
- `godot-2d-movement`: `references/controller-recipes.md` for one-way platforms, moving platforms, bounces, acceleration ramps and main `CharacterBody2D` properties.

Following the links inside a `SKILL.md` is the reliable way to move from "what do I run" to "how exactly does this rule work".

**Section sources**
- [SKILL.md (game-docs):75-91](../../.agents/skills/game-docs/SKILL.md#L75-L91)
- [SKILL.md (create-game-assets):190-219](../../.agents/skills/create-game-assets/SKILL.md#L190-L219)
- [SKILL.md (web-game-playtest):1-108](../../.agents/skills/web-game-playtest/SKILL.md#L1-L108)
- [SKILL.md (godot-2d-movement):140-156](../../.agents/skills/godot-2d-movement/SKILL.md#L140-L156)

### Extending a skill by editing its SKILL.md

To modify an existing skill, change only what the change affects and preserve the established shape:

1. Update the YAML front matter if the skill identity, description or host name changed.
2. Edit the closest section of the workflow rather than regenerating the document. `game-docs` models this directly — it edits the affected section, does not regenerate whole docs, and preserves the user's wording because it is part of the design.
3. Add a row to the companion table in `routing-table.md` if a new keyword now triggers the skill.
4. Register or register the host interface in `agents/openai.yaml` so the default prompt surfaces correctly.
5. Pin the updated commit in `skills-lock.json` so the hash reflects the new version.
6. Verify any scripts the skill invokes (`scripts/check_docs.py`, `scripts/asset_report.py`, `scripts/playtest.mjs`, headless Godot tests) rather than assuming they still exit cleanly.

For the `game-docs` skill specifically, any change to numbering, status words or mode procedures must remain consistent with `references/workflow-modes.md`, because the workflow mode table in `SKILL.md` is a summary and the modes themselves live in the reference. For `create-game-assets`, any pipeline change must leave the manifest format and `asset_report.py` contract intact, because both the workflow and external tooling parse them.

**Section sources**
- [SKILL.md (game-docs):1-91](../../.agents/skills/game-docs/SKILL.md#L1-L91)
- [workflow-modes.md](../../.agents/skills/game-docs/references/workflow-modes.md)
- [SKILL.md (create-game-assets):1-219](../../.agents/skills/create-game-assets/SKILL.md#L1-L219)

## Dependency Analysis

Skills depend on each other primarily through explicit companion references rather than direct imports:

```mermaid
graph LR
    R["router"]
    GL["game-loop"]
    GD["game-docs"]
    CA["create-game-assets"]
    WP["web-game-playtest"]
    GM["generic genre skill"]
    ENG["engine skill"]
    DC["discipline skill"]

    R --> GL
    R --> DC
    R --> GM
    GM --> ENG
    GL --> WP
    DC --> GD
    DC --> CA
    GM --> ENG
```

Concrete relationships already visible in the source material:

- `router` composes `game-docs`, `game-jam`, `level-design`, `$prototype-fast` and all engine/discipline skills listed in the routing table.
- `game-docs` depends on `references/workflow-modes.md`, `references/doc-rules.md`, `references/gdd-template.md`, `references/feature-templates.md`, `references/architecture-template.md` and `scripts/check_docs.py`.
- `create-game-assets` depends on `assets/asset-manifest.json`, `references/art-direction.md`, `references/raster-pipeline.md`, `references/three-d-pipeline.md`, `references/provenance.md`, `scripts/asset_report.py`, `scripts/build_preview_sheet.py` and `scripts/requirements.txt`.
- `web-game-playtest` depends on `scripts/playtest.mjs` and `references/browser-plans.md`.
- `godot-2d-movement` depends on `assets/test_character_controller.gd` and optionally `../godot-nodes-scenes/scripts/check_godot_project.py` and the headless-testing skill.
- `unity-csharp-scripting` depends on `scripts/check_unity_project.py` and `scripts/check_test_results.py` plus `references/agent-checks.md`.
- `roblox-studio-workflow` depends on Studio MCP tools such as `list_roblox_studios` and `execute_luau` and `references/studio-mcp.md`.

The launcher side mirrors this composition: `manifest.json` records the generator (`mirofish-seed/render-seed.mjs`), the MiroFish reference commit, `generatedFrom` pointing at `seed.json`, the language, title, project name, content hash and statistics about actors, relationships, facts and trigger posts. The `upload` block instructs operators to upload `seed.md` plus attachments into the MiroFish Home upload zone and paste `simulation_requirement.txt` into the Simulation Prompt field, then perform ontology generation, simulation preparation, execution, prediction report generation and post-run interviews. `seed.json` carries the structured prediction context — question, horizon, timeframe, region, platforms, variables, watch-for criteria — and the scenario object containing background, trigger event, key facts, hot topics, hashtags, narrative directions, tension points and actor profiles. `package/seed.md` is the human-readable counterpart of the same scenario, organized into context, trigger event, chronology and subjects.

**Section sources**
- [routing-table.md](../../.agents/skills/router/references/routing-table.md)
- [SKILL.md (game-docs):75-91](../../.agents/skills/game-docs/SKILL.md#L75-L91)
- [SKILL.md (godot-2d-movement):30-41](../../.agents/skills/godot-2d-movement/SKILL.md#L30-L41)
- [SKILL.md (unity-csharp-scripting):1-80](../../.agents/skills/unity-csharp-scripting/SKILL.md#L1-L80)
- [SKILL.md (roblox-studio-workflow):1-70](../../.agents/skills/roblox-studio-workflow/SKILL.md#L1-L70)
- [manifest.json](../../mirofish/novus9-launch/package/manifest.json)
- [seed.json](../../mirofish/novus9-launch/seed.json)
- [seed.md](../../mirofish/novus9-launch/package/seed.md)

## Performance Considerations

Skill-driven workflows are designed to avoid wasting token budgets on unnecessary artifacts:

- `game-docs` prefers small in-place edits over regeneration, keeps GDDs around one page, and defers implementation and test plans until code actually exists.
- `game-loop` ties passes to explicit effort budgets and stops earlier when a fresh review finds little worth changing. Explicit limits on time, passes, tokens and cost take priority over creative freedom.
- `create-game-assets` uses deterministic normalization, fixed grids and constrained palettes so repeated generations stay cheap to inspect and cheap to store; it warns against trusting generated grids, transparency, seams or pivots and recommends fixing sources instead of compensating at runtime.
- `web-game-playtest` records browser errors, console failures and HTTP failures as low-cost diagnostics before touching game code, and advises recording a failed route in a new directory rather than mutating shared state.
- `godot-2d-movement` recommends running the minimal headless controller test immediately rather than iterating visually, catching regression early.

These habits keep the expensive parts of a session bounded and reversible.

[No sources needed since this section aggregates general guidance already cited above]

## Troubleshooting Guide

Common pitfalls documented by the skills and their owners:

| Symptom | Likely cause | Where to look |
|---|---|---|
| GDD produced more than 20 files | Draft mode expanded beyond the MVP | `game-docs` "What to write, and when" table |
| Empty template returned | Pillars and feature list left without numbers | Mode A and "Gotchas" in `game-docs` |
| Existing GDD was unexpectedly restructured | Checker's `gdd-no-index` treated as hard error | Mode E migration rules |
| Two docs disagree on a number | Copied instead of linked | `doc-rules.md` one-fact-one-home rule |
| Asset has grey/white checkerboard instead of transparency | Prompt alone does not guarantee alpha | `create-game-assets` gotchas and `asset_report.py --require-alpha` |
| Sprite sheet cells drift or mis-align | Generated grids differ per cell | Reslice onto fixed canvas with shared anchor |
| Pixel art blurs or shimmers | Linear filtering or mipmaps enabled | `create-game-assets` raster gotchas |
| Playtest passes without moving | Assertion was already true | `web-game-playtest` gotchas |
| Tap misses on high DPI | Coordinates tied to one viewport | Canvas rectangle instead of screen coordinates |
| Held key does nothing | Focus, overlay or pause state changed | Use `down` then `up` across the transition |
| Every test saves black frame | Renderer/context not ready | `web-game-playtest` verify step |
| Local page loads remote content | Multi-file build not isolated | Use standalone file in offline mode |
| Godot body falls through floor | `move_and_slide()` called in wrong place or mode | `godot-2d-movement` workflow steps |
| Unity ".meta missing" / duplicate GUID | File moved or created outside Unity without preserving `.meta` | `scripts/check_unity_project.py` |
| Studio edit overwritten next sync | Edited non-authoritative tree | `roblox-studio-workflow` source-of-truth rule |

For `game-docs`, always read the conversation and repo diff before asking the user; ask at most one short round and fill the rest with marked `[ASSUMPTION]` entries. For `create-game-assets`, never call an asset production-ready from a prompt result alone — approval requires technical checks plus an in-engine or native-scale inspection. For `web-game-playtest`, exit 0 means the plan finished with no captured browser errors, 1 means failure and 2 means setup or plan error; always read `report.json` and open PNGs even on success.

**Section sources**
- [SKILL.md (game-docs):50-91](../../.agents/skills/game-docs/SKILL.md#L50-L91)
- [SKILL.md (create-game-assets):160-219](../../.agents/skills/create-game-assets/SKILL.md#L160-L219)
- [SKILL.md (web-game-playtest):70-108](../../.agents/skills/web-game-playtest/SKILL.md#L70-L108)
- [SKILL.md (godot-2d-movement):1-41](../../.agents/skills/godot-2d-movement/SKILL.md#L1-L41)
- [SKILL.md (unity-csharp-scripting):1-80](../../.agents/skills/unity-csharp-scripting/SKILL.md#L1-L80)
- [SKILL.md (roblox-studio-workflow):1-70](../../.agents/skills/roblox-studio-workflow/SKILL.md#L1-L70)

## Conclusion

The `.agents/skills` collection turns vague game-development requests into repeatable, verifiable workflows. The convention is uniform: `SKILL.md` states intent and workflow, `references/` holds the detail, `agents/openai.yaml` optionally names the host interface, and `scripts/` plus `assets/` supply tools and templates that the workflow invokes. `router` is the dispatcher, `game-docs` is the documentation discipline, `create-game-assets` is the art-quality discipline, and `web-game-playtest` provides engine-independent browser verification. Together with the launcher manifest and seed files under `mirofish/novus9-launch/`, they form a cohesive chain from prompt to validated output — whether the target is a Godot controller, a Unity build size, a Roblox Studio place, a browser smoke test or a shipped game-documentation set. Contributors extending or adding skills should preserve this envelope, pin updates in `skills-lock.json`, and verify helper scripts rather than assuming outputs still validate.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Appendix A — Skills by category

| Category | Representative skills |
|---|---|
| Documentation | `game-docs` |
| Routing and discovery | `router` |
| Art and assets | `create-game-assets`, `audio-design`, `shader-programming` |
| Visual techniques | `game-visuals`, `camera-systems`, `game-feel`, `game-ui-ux` |
| Systems | `game-ai`, `ai-behavior-trees-utility-ai`, `procedural-gen`, `dialogue-systems`, `save-systems`, `input-systems`, `physics-tuning`, `level-design`, `performance-optimization` |
| Genres | `roguelike`, `platformer`, `card-game`, `tower-defense`, `fps-shooter`, `rpg`, `survival-crafting`, `puzzle`, `visual-novel`, `game-jam`, `prototype-fast` |
| Engine — Godot | `godot-gdscript`, `godot-nodes-scenes`, `godot-signals-groups`, `godot-2d-movement`, `godot-tilemap`, `godot-physics`, `godot-ui-control`, `godot-animation`, `godot-shaders`, `godot-3d-essentials`, `godot-resources`, `godot-audio`, `godot-multiplayer`, `godot-export`, `godot-csharp`, `godot-gdscript-headless-testing` |
| Engine — Unity | `unity-csharp-scripting`, `unity-input-system`, `unity-physics`, `unity-animation`, `unity-scriptableobjects`, `unity-tilemap-2d`, `unity-navmesh`, `unity-build-pipeline`, `unity-build-size` |
| Engine — Unreal | `unreal-blueprints`, `unreal-cpp-gameplay`, `unreal-enhanced-input`, `unreal-behavior-trees`, `unreal-niagara`, `unreal-packaging` |
| Other engines | `ebitengine-game`, `bevy-ecs`, `pygame-core`, `love2d-core`, `defold-core` |
| Roblox | `roblox-luau`, `roblox-datastores`, `roblox-ui`, `roblox-networking`, `roblox-characters`, `roblox-physics`, `roblox-studio-workflow`, `roblox-simulator-economy` |
| Web engines | `phaser-core`, `phaser-arcade-physics`, `pixijs-rendering`, `threejs-scene-setup`, `threejs-gltf-loading`, `threejs-materials-lighting` |
| Publishing and testing | `web-game-playtest`, `steam-publish`, `itch-publish` |

**Section sources**
- [routing-table.md](../../.agents/skills/router/references/routing-table.md)
- [SKILL.md (router):60-115](../../.agents/skills/router/SKILL.md#L60-L115)

### Appendix B — Launcher manifest and seed

`mirofish/novus9-launch/package/manifest.json` is the launcher manifest for the MiroFish simulation workflow. It records the generator module (`mirofish-seed/render-seed.mjs`), the MiroFish repository and commit used to produce it, the source seed file, the project language, title, project name, content hash and statistics describing the generated graph (actors, relationship types, facts, trigger posts). The `upload` block prescribes the operator flow: ontology generation, simulation preparation, execution, prediction report generation and post-run interviews.

`mirofish/novus9-launch/seed.json` supplies the structured launch context: `prediction_request` (question, horizon, timeframe, region, platforms, variables, watch-for criteria) and `scenario` (background, trigger event, key facts, hot topics, hashtags, narrative directions, tension points) followed by the `actors` array, each with name, kind, role type, summary, bio, attributes, stance, profile, social media and statements.

`mirofish/novus9-launch/package/seed.md` is the readable narrative form of the same scenario — context and backstory, trigger event, chronology of key facts and subjects — and is what is uploaded into the MiroFish Home upload zone during simulation preparation.

**Section sources**
- [manifest.json](../../mirofish/novus9-launch/package/manifest.json)
- [seed.json](../../mirofish/novus9-launch/seed.json)
- [seed.md](../../mirofish/novus9-launch/package/seed.md)