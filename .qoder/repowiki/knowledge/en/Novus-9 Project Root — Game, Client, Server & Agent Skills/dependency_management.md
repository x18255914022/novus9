## What system/approach is used

Novus-9 uses **npm workspaces** to manage a small Node/TypeScript monorepo. Dependencies are declared per-package via `package.json` (`dependencies` / `devDependencies`) and a single npm lockfile at the repository root pins exact resolved versions. A second, independent registry — `skills-lock.json` — version-controls the game-dev agent skill cards (a different "dependency" concept, but managed with the same idea of explicit pinning).

## Key files and packages

- Root-level: `.gitignore` (`node_modules/`), `package.json`, `package-lock.json`.
- Packages in `apps/client/package.json` (`@novus/client`), `apps/server/package.json` (`@novus/server`), `shared/package.json` (`@novus/shared`).
- `ui-prototype-current/package.json` — standalone Vite+React prototype (not part of the workspace).
- `deliverables/*/prototype/` and `ui-prototype/` — frozen, dependency-free deliverables that copy artifacts out of `apps/client/src/assets` and hard-code balance numbers from `shared/src/config.ts`.
- `skills-lock.json` — pinned list of ~80 LLM agent skills sourced from `gamedev-skills/awesome-gamedev-agent-skills` on GitHub.

## Architecture and conventions

**Monorepo layout.** The root `package.json` declares:
```
  "workspaces": ["shared", "apps/server", "apps/client"]
```
Each package has its own `package.json`, `tsconfig.json`, and a `test/` directory. `shared/package.json` sets `"type": "module"` and an `exports` map pointing at `./src/index.ts`, so consumers can `import` it by name rather than by file path.

**Inter-package linking.** `apps/client` and `apps/server` both depend on `"@novus/shared": "*"`. Within a workspace this resolves to the local symlinked `shared/` tree (the wildcard works because `shared/` is declared as a workspace), which avoids duplicating the shared simulation model across builds.

**Versioning style.** Runtime dependencies use caret ranges (`^3.87.0` for phaser, `^4.21.2` for express, `^11.7.0` for better-sqlite3), while devDependencies follow the same pattern (`vite ^8.0.0`, vitest `^3.0.0`, typescript `^5.9.0`). This pins a minor/patch level while allowing patch bumps; exact versions are recorded only in `package-lock.json`, not in the manifests.

**Build-tool-only coupling.** The root `package.json` forwards workspace commands via `npm run ... -w @novus/client` etc., so scripts live inside each package instead of in one centralized build script.

**Native addon allowance.** `allowScripts` explicitly whitelists two native build dependencies: `better-sqlite3@11.10.0` and `esbuild@0.28.2`. This is the only place where post-install/native hooks are permitted, acting as a soft guard.

**Skills dependency management.** `skills-lock.json` records every skill's `source`, `commit` hash, `computedHash`, and `skillPath` under `skills[...]`, so agent skill cards are pinned to an immutable snapshot of their upstream repository.

## Conventions and constraints

- Only one npm lockfile exists at the repo root (`package-lock.json`); there is no `yarn.lock` or `pnpm-lock.yaml`, and no vendored `node_modules` anywhere in the tree — `node_modules/` is excluded via `.gitignore`.
- Workspace packages share a single TypeScript base config implied by the sibling `tsconfig.base.json`; `apps/client`, `apps/server`, and `shared` each declare their own `tsconfig.json` that extends it.
- Each workspace is marked `"private": true` (client, server, shared), signalling they are never published to the public npm registry.
- Test tooling is centralised through `vitest.config.ts` at the repo root plus a root `npm test` script that runs `vitest run`, while `playwright` is installed as a root devDependency for e2e smoke tests (`apps/server/test/e2e/smoke.mjs`).
- Deliverable prototypes under `deliverables/` and the standalone UI prototype (`ui-prototype-current/`) deliberately do NOT inherit workspace state — they are copied snapshots (fonts are embedded base64 in CSS, balance constants are copied from `shared/src/config.ts`) so they can be opened directly via `file://` without any install step.