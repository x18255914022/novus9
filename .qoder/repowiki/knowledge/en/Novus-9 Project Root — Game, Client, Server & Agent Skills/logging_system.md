## What system/approach is used

The Novus-9 repository does **not** use any logging framework. There are no `pino`, `winston`, `bunyan`, `loglevel`, `debug`, `signale` dependencies in any `package.json`, and no `log/`, `logging/`, or logger utility module anywhere in the tree.

All log output goes through the JavaScript runtime's built-in globals: `console.log`, `console.error`, and `console.warn`. This applies to both Node.js (server) and the browser (Phaser client), where these map to the terminal stdout/stderr or the DevTools console respectively.

## Key files emitting logs

| File | Purpose of log calls |
| --- | --- |
| `apps/server/src/index.ts` | Startup banner (`novus server on :${port}`); dev-mode warning about unsigned platform auth bypass |
| `apps/server/src/app.ts` | `console.error('auth failed:', error)` inside `/api/auth`; `console.error('request failed:', error)` in the error catch-all handler |
| `apps/server/src/seasonTick.ts` | Default `onError` fallback callback for chip-war ticks: `console.error('chip war tick failed:', error)` |
| `apps/client/src/main.ts` | Auth failures, `state refresh failed` from `store.refresh()`, and general bootstrap errors |

No other source file in `apps/server`, `apps/client`, or `shared` contains a `console.*` call; error handling elsewhere returns HTTP status codes or rejects Promises rather than writing to the console.

## Architecture and conventions

There is no centralized logger object, no middleware chain, and no routing of logs to sinks (files, pipes, remote collectors). The observable conventions are:

1. **Direct `console.*` calls at the point of interest.** Every log site is an inline statement inside the business code path — app startup, request handlers, error catch blocks, and boot flow. No helper function wraps them.
2. **Level selection follows the built-in API:** `console.warn` is used only for the optional dev-only warning path (`ALLOW_DEV_AUTH=1` / non-production env), `console.error` for failure paths, and `console.log` for a single liveness banner line. There is no `console.debug` usage.
3. **Message format is positional arguments.** Callers pass a literal string label followed by the raw error/object value, e.g. `console.error('auth failed:', error)` and `console.log(`novus server on :${port}`)`. Arguments are concatenated by `console`; there is no structured field serialization, no JSON envelope, and no timestamp injected.
4. **Errors are logged via `.catch()` rejections.** Both the server and the client surface asynchronous failures into `console.error` through `Promise.catch` chains on `request`/`store.refresh()` rather than via try/catch with a logger.
5. **No distinction between stdout and stderr semantics beyond the method used.** Because everything writes through the process/browser global, separating access logs from error logs would require replacing every call with a formatter.

## Conventions and constraints

- Observed convention: human-readable labels are passed as the first string argument, with payload values (typically `error`) as subsequent arguments — this produces messages such as `auth failed:` followed by the error value, or `state refresh failed:` with the thrown error.
- There is no documented logging policy, no environment variable controlling verbosity (like `LOG_LEVEL`), and no conditional suppression of logs behind debug flags beyond the one explicit `console.warn` gated on `ctx.config.allowDevAuth`.
- Test fixtures (`apps/server/test/`, `apps/client/test/`) also use `console.*` directly where they need to report; nothing intercepts it.
- Because there is no logger abstraction, adding a new sink (file, pipe, remote endpoint) would require editing every call site across the two apps plus test directories.

In short: this repo has a *de facto* logging system composed entirely of bare `console.*` calls, with no framework, no structure, and no shared logger module.