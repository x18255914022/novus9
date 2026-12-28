## Overview

Novus-9 is a **Node.js monorepo** managed through **npm workspaces**. There is no Makefile, no Dockerfile, and no CI pipeline committed to this repository; the build surface consists of:

- A root `package.json` defining workspaces and top-level scripts
- One workspace per package (`@novus/shared`, `@novus/server`, `@novus/client`) each with its own `package.json`
- **Vite** as the client build/preview toolchain (`vite-plugin-singlefile`)
- **Vitest** as the test runner (single config at repo root) 
- **Playwright** only as a devDependency at the repo root
- A small Node script `scripts/export-repowiki.mjs` that materializes documentation from a Qoder knowledge DB

No cross-compilation targets exist beyond the Vite `target: 'es2020'` for the client bundle.

## Key files

- `package.json` — root workspace manifest; scripts: `test` (`vitest run`), `dev:server` / `dev:client` (via `-w`), `build` (only the client), `e2e`.
- `apps/client/package.json` — `@novus/client`; dev/build via `vite` / `vite build` / `vite preview`. Bundles into a single file via `vite-plugin-singlefile`.
- `apps/server/package.json` — `@novus/server`; dev/start via `tsx watch src/index.ts` / `tsx src/index.ts` (no pre-built binary).
- `shared/package.json` — `@novus/shared`; private, uses `exports.` mapping to `./src/index.ts` so it resolves directly from TS sources in the workspace.
- `apps/client/vite.config.ts` — `base: './'`, `target: 'es2020'`, chunk warning limit 4000, proxy `/api` → `http://localhost:3000` and `/ws` WSS → `ws://localhost:3000`.
- `vitest.config.ts` — alias `@novus/shared` → `./shared/src/index.ts`, includes all three packages' `test/**/*.test.ts`, runs in `node` environment.
- `tsconfig.base.json` — strict TS baseline (`ES2022` target, ESNext modules, `moduleResolution: Bundler`).
- `scripts/export-repowiki.mjs` — reads a Qoder knowledge SQLite DB (`wiki.v1.db`) and writes Markdown pages into `docs/wiki` plus a generated TOC.

## Architecture & conventions

**Workspace layout** — `shared/` is consumed by both `@novus/client` and `@novus/server` via the workspace protocol (`"@novus/shared": "*"`). The root `vitest.config.ts` aliases the TS source path directly rather than building the shared package first.

**Build direction is one-way**: the root `build` script runs only `@novus/client` (`npm run build -w @novus/client`); there is no command that builds or compiles `@novus/server` ahead of time — the server runs TypeScript source through `tsx` at runtime.

**Test strategy** — unit tests are discovered by Vitest across `shared/test`, `apps/server/test`, `apps/client/test`; the e2e entrypoint lives in `apps/server/test/e2e/smoke.mjs` invoked by root `e2e`.

**Art / asset tooling** — the art pipeline under `art/models/*/build.py`, `render_preview.py`, `verify.py` and `art/recolor_ore.py` is Python-based and separate from the npm system; it is not wired into any npm script.

**Documentation generation** — `scripts/export-repowiki.mjs` is the only docs-producing build artifact script; it is documented as manual (`After regenerating it in the Qoder UI, re-export with: node scripts/export-repowiki.mjs`).

## Conventions and constraints

- All three packages are marked `"private": true`, so none of them are published to npm.
- All three use `"type": "module"` (ESM) except where overridden per-package.
- Source-only package resolution: `@novus/shared` exposes `./src/index.ts` via `exports`, and vitest aliases it back to the same TS path.
- Client bundles are single-file outputs targeting `es2020` with `vite-plugin-singlefile`; chunk size warning threshold is raised to 4000.
- Dev servers proxy API/WebSocket requests to `http://localhost:3000` / `ws://localhost:3000` as defined in `vite.config.ts`.
- Native addon allowlist: `better-sqlite3@11.10.0` and `esbuild@0.28.2` are explicitly allowed in the root `allowScripts` block.
- No CI, container image, version bump, or release workflow exists in the repository snapshot. The `deliverables/` directory holds frozen prototype snapshots rather than build artifacts produced from this code.