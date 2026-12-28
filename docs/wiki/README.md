# Novus-9 Repo Wiki

Generated with the Qoder Repo Wiki and exported into the repository so any agent can read
it without Qoder. Start with [Getting Started](./getting-started.md).

Baseline commit: `25ed7c7f20e12cd5a548d64ba29e651221f78df3` · generated from `25ed7c7f20e12cd5a548d64ba29e651221f78df3`

## Pages

- [Project Overview & Goals](./project-overview.md)
- [Getting Started & Developer Setup](./getting-started.md)
- [Technology Stack & Architecture Overview](./technology-stack/index.md) _(section overview)_
  - [Technology Stack Details](./technology-stack/technology-stack-details.md)
  - [Layered Boundaries & Package Contract](./technology-stack/layered-boundaries.md)
  - [System Context & Data Flow](./technology-stack/system-context-data-flow.md)
  - [Deployment Constraints & Integration Points](./technology-stack/deployment-integration-points.md)
- [Shared Library: Single Source of Truth](./shared-library/index.md) _(section overview)_
  - [Types, Config & Design Tokens](./shared-library/shared-types-and-config.md)
  - [Simulation Core: State Factory, RNG & Timers](./shared-library/shared-sim-core.md)
  - [Mining, Energy & Storage (Base Systems)](./shared-library/shared-sim-mining-base.md)
  - [Veins, Processor & Radar Systems](./shared-library/shared-sim-structures.md)
  - [Enhancers & Command System](./shared-library/shared-sim-enhancers-commands.md)
  - [Megavein, Daily Contracts & Special Events](./shared-library/shared-sim-special-events.md)
  - [Using @novus/shared from Client and Server](./shared-library/shared-contract-library.md)
- [Simulation Engine: Pure Functions](./simulation-engine/index.md) _(section overview)_
  - [Mining: Ore Rolls, Drops & Storage](./simulation-engine/mining-submodule.md)
  - [Base Stats: Energy, Reactor & Contribution](./simulation-engine/base-stats-submodule.md)
  - [Veins: Radar, Spots & Tapping](./simulation-engine/veins-submodule.md)
  - [Processor: Smelting & Auto Processing](./simulation-engine/processor-submodule.md)
  - [Enhancers: Slots, Merge, Equip & Effect Calculation](./simulation-engine/enhancers-submodule.md)
  - [Commands & Contracts: Orders, TTL & Rewards](./simulation-engine/commands-submodule.md)
  - [Megavein Events: Spawning, Hit & Miss](./simulation-engine/megavein-submodule.md)
  - [Daily Contracts: Streaks & Quota Scaling](./simulation-engine/daily-contracts-submodule.md)
  - [Timers: Builds, Drills & Completion Hooks](./simulation-engine/timers-submodule.md)
  - [Settlement Orchestration & State Propagation](./simulation-engine/settlement-and-state-integration.md)
- [Design Tokens & Visual Spec](./design-tokens/index.md) _(section overview)_
  - [Color Tokens & Palette System](./design-tokens/design-tokens-colors.md)
  - [Typography Scale & Font Tokens](./design-tokens/design-tokens-typography.md)
  - [Spacing, Radius, Motion & Derived Effects](./design-tokens/design-tokens-spacing-motion.md)
  - [Component Primitives & HUD Style Layer](./design-tokens/design-tokens-components.md)
- [Backend Service & REST API](./backend-service/index.md) _(section overview)_
  - [Server Boot & Configuration](./backend-service/server-boot-configuration.md)
  - [Authentication, Signatures & Rate Limiting](./backend-service/auth-security-rate-limiting.md)
  - [Persistence, Schema & Repository](./backend-service/persistence-schema-repository.md)
  - [HTTP API Reference](./backend-service/http-api-reference.md)
  - [Season, Chip-War, Factions & Desant Systems](./backend-service/game-systems-server-side.md)
  - [WebSocket Live Feed & Hub](./backend-service/websocket-live-feed.md)
- [Frontend Application & Client Layer](./frontend-application/index.md) _(section overview)_
  - [Boot Sequence & Platform Abstraction](./frontend-application/client-boot-and-platform.md)
  - [Visual Layer & Phaser Canvas Rendering](./frontend-application/client-visual-layer-phaser/index.md) _(section overview)_
    - [Client-Side Asteroid Projection & Hit Zones](./frontend-application/client-visual-layer-phaser/asteroid-projection-client.md)
  - [HUD, Navigation & Presentation Layer](./frontend-application/client-hud-presentation-layer.md)
  - [State Management, Networking & Live Feed](./frontend-application/client-store-networking-livefeed.md)
  - [Assets, Audio & Settings Persistence](./frontend-application/client-assets-audio-settings.md)
- [Gameplay Systems: Economy, Seasons & Live Feed](./gameplay-systems/index.md) _(section overview)_
  - [Economy & Upgrades: Tapping, Base Buildings, Storage & Autotap](./gameplay-systems/economy-and-upgrades.md)
  - [Enhancer System & Ore Processing Pipeline](./gameplay-systems/enhancers-and-processing.md)
  - [Factions, Chip-War & Season Lifecycle](./gameplay-systems/factions-chip-war-season.md)
  - [Megavein Events, Commands & Radar Veins](./gameplay-systems/megavein-commands-radar.md)
  - [Desant Token Bridge & WebSocket Live Feed](./gameplay-systems/desant-token-and-live-feed.md)
  - [Typical Player Session Walkthrough](./gameplay-systems/player-session-walkthrough.md)
  - [Asteroid Generator: Seed-Based Shape & Vein Nodes](./gameplay-systems/asteroid-generator.md)
- [Data Model & Database Schema](./data-model.md)
- [HTTP API Reference](./api-reference/index.md) _(section overview)_
  - [Authentication Endpoints](./api-reference/api-auth.md)
  - [State & Mine Submission](./api-reference/api-state-mine.md)
  - [Season & Faction Endpoints](./api-reference/api-season-faction.md)
  - [Desant Token Endpoint](./api-reference/api-desant.md)
  - [Action Endpoints Reference](./api-reference/api-actions.md)
- [WebSocket Live Feed](./websocket-api.md)
- [Testing Strategy & Quality Assurance](./testing-strategy.md)
- [Environment Configuration & Deployment](./deployment.md)
- [Art & Content Pipeline](./art-content-pipeline/index.md) _(section overview)_
  - [Prompt Authoring & Art Direction](./art-content-pipeline/art-prompt-authoring.md)
  - [Model Build Pipeline (Santa Chooty)](./art-content-pipeline/model-build-pipeline.md)
  - [Ore & Enhancer Recolor Tool](./art-content-pipeline/ore-recolor-tool.md)
  - [Request JSON Definitions](./art-content-pipeline/request-json-definitions.md)
  - [From Generated Assets to Game Display](./art-content-pipeline/assets-to-game-integration.md)
- [UI Prototypes & Captured Deliverables](./ui-prototypes/index.md) _(section overview)_
  - [Legacy Prototype (Lantern Order)](./ui-prototypes/ui-prototype-legacy/index.md) _(section overview)_
    - [Opening the Prototype & Navigation](./ui-prototypes/ui-prototype-legacy/ui-prototype-opening-and-navigation.md)
    - [Shell API & Shared State Reference](./ui-prototypes/ui-prototype-legacy/ui-prototype-shell-api-and-state.md)
    - [Component Class Reference](./ui-prototypes/ui-prototype-legacy/ui-prototype-component-reference.md)
    - [Adding a New Screen](./ui-prototypes/ui-prototype-legacy/ui-prototype-adding-a-screen.md)
    - [Screen Inventory by Group](./ui-prototypes/ui-prototype-legacy/ui-prototype-screen-inventory.md)
  - [Current Experiment (React + Tailwind)](./ui-prototypes/ui-prototype-current.md)
  - [Captured Design Milestones](./ui-prototypes/captured-deliverables.md)
- [AI Agent Skills Catalog](./ai-agent-skills.md)
- [Game Design Documentation & Plans](./game-design-documentation/index.md) _(section overview)_
  - [GDD and Player Archetypes](./game-design-documentation/gdd-and-player-archetypes/index.md) _(section overview)_
    - [GDD: Core Loop, MDA and Economy](./game-design-documentation/gdd-and-player-archetypes/gdd-core-loop-economy.md)
    - [Player Profiles and Archetypes](./game-design-documentation/gdd-and-player-archetypes/player-profiles-archetypes.md)
  - [Superpowers Specs and Plans](./game-design-documentation/superpowers-specs-plans/index.md) _(section overview)_
    - [Design Specs (Intent / Rules)](./game-design-documentation/superpowers-specs-plans/superpowers-specs.md)
    - [Implementation Plans (Task Ordering / Dependencies)](./game-design-documentation/superpowers-specs-plans/implementation-plans.md)
- [Appendix: Glossary, Troubleshooting & FAQ](./appendix-troubleshooting.md)

## Refreshing this copy

The wiki lives in Qoder app data under
`~/.qoder/qoder-knowledge/knowledge-novus9-*/wiki/wiki.v1.db`. After regenerating it in the
Qoder UI, re-export with:

```bash
node scripts/export-repowiki.mjs
```

Pass `--db <path>` when the database is elsewhere. Pages are overwritten wholesale, so prefer
editing `README.md`, `DESIGN.md` or the wiki in Qoder over hand-editing these exports.
