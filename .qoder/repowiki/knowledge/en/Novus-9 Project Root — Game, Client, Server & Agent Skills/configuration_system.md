## What system/approach is used

There is no single configuration framework. The repository combines three distinct layers, each with its own mechanism:

1. **Game-balance / world constants** — plain TypeScript `export const` values in `shared/src/config.ts`, compiled into both client and server.
2. **Server runtime configuration** — `apps/server/src/config.ts`, which reads a small set of environment variables into an in-memory object via `configFromEnv(env)`.
3. **Player preference settings** — `apps/client/src/settings.ts`, which persists user options to `localStorage`.

There are no `.env` files committed to git (`.gitignore` excludes them); `.env.example` documents the required/optional vars. There are no feature flags, config files on disk (YAML/TOML/JSON), or secrets managers.

## Key files and packages

- `shared/src/config.ts` — game-balance constants shared between client and server (ore quotas, drill costs, reactor production, faction definitions, tap rate limits, megavein mechanics, radar upgrades, etc.). Exported from `@novus/shared`.
- `shared/package.json` — `"type": "module"`; the package only re-exports via `exports: { ".": "./src/index.ts" }`.
- `apps/server/src/config.ts` — defines `ServerConfig` interface and the `configFromEnv(env)` factory; also holds `AUTH_MAX_AGE_MS` (24h) and `SESSION_TTL_MS` (30 days).
- `apps/server/src/index.ts` — boots the server, instantiates `AppContext` by calling `configFromEnv(process.env)`, and passes it to `createApp(ctx)`.
- `apps/server/src/auth.ts` — consumes `ServerConfig` and `AUTH_MAX_AGE_MS` to validate platform signatures.
- `apps/server/src/repo.ts` — consumes `SESSION_TTL_MS` for session cleanup queries.
- `apps/client/src/settings.ts` — `Settings` interface (`sound`, `volume`, `haptics`, `shake`) persisted under `localStorage` key `novus-settings`, with typed defaults and validation.
- `.env.example` — documented template for env vars (`PORT`, `DB_PATH`, `NODE_ENV`, `ALLOW_DEV_AUTH`, `TG_BOT_TOKEN`, `VK_APP_SECRET`, `DESANT_SECRET`, `SECOND_GAME_URL`).
- `docs/build-deployment.md`, `docs/technology-stack.md`, `docs/getting-started.md` — describe how `.env` is supplied at runtime; the header comment in `.env.example` explicitly states the server does not read `.env` itself and relies on the host's process env (Node `--env-file` or hosting platform).

## Architecture and conventions

**Layer separation.** Game-balance numbers that must be identical on the client and server live in `shared/src/config.ts`. Runtime/host-specific values that only the server needs live in `apps/server/src/config.ts` and come exclusively from `process.env`.

**Immutable-once-loaded.** `configFromEnv` reads `process.env` once at startup and returns a plain `ServerConfig` object. The value is stored inside `AppContext.config` and consumed via `ctx.config.allowDevAuth`, `ctx.config.<key>` from `app.ts`, `auth.ts`, etc. There is no dynamic reload path.

**Boolean-ish env coercion.** Only one env var needs type coercion: `allowDevAuth` is derived as `env.ALLOW_DEV_AUTH ? env.ALLOW_DEV_AUTH === '1' : env.NODE_ENV !== 'production'`. All other vars are strings.

**Defaults in code, documentation outside.** Missing env vars fall back to in-process defaults:
- `DB_PATH` → `'data/novus.sqlite'` (coerced and created via `mkdirSync(..., { recursive: true })`).
- `PORT` → `3000`.
- Secrets (`TG_BOT_TOKEN`, `VK_APP_SECRET`, `DESANT_SECRET`, `SECOND_GAME_URL`) default to `''`/empty.

The contract for env vars is documented in-line in `.env.example` and in code comments (e.g., `configFromEnv` docstring, `AUTH_MAX_AGE_MS` / `SESSION_TTL_MS` comments). No schema/validation library is used.

**Validation pattern for persisted data.** `settings.ts` validates every field read back from `localStorage` (type checks, range checks for `volume` in `[0,1]`) and falls back to `DEFAULTS` on any failure or when `localStorage` is unavailable. Write errors are silently ignored so the run-time value stays valid.

**Platform-auth token TTLs are constant-only.** `AUTH_MAX_AGE_MS` and `SESSION_TTL_MS` are module-level constants exported from the server `config` file and referenced both in `auth.ts` (signature expiry) and `repo.ts` (session row pruning / lookup window).

## Conventions and constraints

- **Balance vs runtime split**: Anything that changes gameplay behavior for players (ore quotas, upgrade costs, faction lists, rates) belongs in `shared/src/config.ts`. Anything that changes how *this* deployment runs (ports, DB path, secrets, dev-mode flag) belongs in env vars and is read in `apps/server/src/config.ts`.
- **No config files on disk for runtime**: The server never scans `config/` directories. Deployment configuration comes solely from `process.env` (supplied via `--env-file=...` or host environment, per `.env.example`).
- **`DB_PATH` is created automatically**: `index.ts` creates its directory recursively before opening SQLite; passing `:memory:` yields an in-memory DB.
- **Production forces platform auth**: When `NODE_ENV=production`, `allowDevAuth` is `false` unless `ALLOW_DEV_AUTH=1` is explicitly set. `.env.example` warns this must remain off in production.
- **`Settings` keys and defaults are centralized**: Defaults live in `DEFAULTS`; there is no separate `defaults.json`.
- **Secrets are empty-by-default**: Unset secrets result in empty-string fields, causing downstream services (Telegram init check, VK app-signature check, GET `/api/desant`) to fail rather than crash — see the `.env.example` comments describing 401/503 behaviour.
- **Determinism requirement**: Because `shared/config.ts` is imported by both client and server, its values drive deterministic simulation results across the two processes (e.g., ore drop chances, tap power, autotap rates).
- **TTL constants are not configurable at runtime**: Both `AUTH_MAX_AGE_MS = 24 * 3600 * 1000` and `SESSION_TTL_MS = 30 * 24 * 3600 * 1000` are hard-coded literals.