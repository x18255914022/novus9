# Error Handling in Novus-9

## Approach Overview

The repository uses a small, convention-driven error handling scheme across three tiers: the **server Express middleware** that centralizes request errors into short JSON codes, the **client `ApiError` type** that wraps HTTP failures for typed propagation, and the **UI layer's `errorText` renderer** that maps server codes into player-facing Russian strings.

There is no third-party error library (no `http-errors`, `zod` output schemas, `ts-error`, etc.) and no `panic`/`recover` concept (JavaScript only). Errors are propagated as thrown JavaScript `Error` / subclasses or as rejected promises (`Promise.reject` is not used explicitly; rejections come from `.catch` branches).

## Key Files and Packages

| File | Role |
|---|---|
| `apps/server/src/app.ts` | Central Express error handler (last `app.use(err, req, res, next)`) plus per-route inline `res.status(...).json({ error })` calls |
| `apps/client/src/api.ts` | `ApiError extends Error(status, data)` + shared `request()` fetch helper |
| `apps/client/src/ui/format.ts` | `errorText(error): string` client-side humanisation of `ApiError` codes |
| `apps/server/src/auth.ts` | Throws `Error('unauthorized')` / `Error('faction required')` / `Error('invalid faction')` on auth checks |
| `apps/server/src/repo.ts` | `load(...)` throws `Error('player not found: ...')` when DB row missing |
| `apps/server/src/seasonTick.ts` | Scheduled chip-war tick catches and forwards via an `onError` callback defaulting to `console.error` |
| `apps/client/src/ui/hud.ts`, `nav.ts`, `screens.ts`, `main.ts` | Attach `.catch((error) => showToast(errorText(error)))` handlers at UI call sites |

## Server-Side Conventions

1. **All route handlers respond through the final error middleware.** The comment at the top of the middleware block states the intent: *"Финальный обработчик ошибок: разбор тела запроса — ошибка клиента, всё остальное — ошибка сервера. Стеков и HTML в ответе нет: клиент всегда получает короткий JSON-код."* (Final error handler: classify request body as client vs server error. No stacks or HTML in the response — the client always receives a short JSON code.).

2. **Two explicit `type` fields gate known client errors:**
   - `{ type: 'entity.parse.failed' }` → 400 `bad request`
   - `{ type: 'entity.too.large' }` → 413 `payload too large`
   Everything else goes to 500 `server error` after `console.error('request failed:', error)`.

3. **Per-route validation returns `res.status(…).json({ error: '<short code>' })` directly instead of throwing.** Examples seen in `app.ts`: `'bad taps'`, `'unauthorized'`, `'invalid action'`, `'deposit window closed'`, `'no free spot'`, `'season not started'`, `'desant secret not configured'`, and rate-limit `'rate limit'` (with an `allowed` field alongside it).

4. **Business-layer modules throw plain `Error`s**, and let the middleware catch them. In `auth.ts`, `if (!identity) throw new Error('unauthorized');` and related checks for missing / invalid faction. In `repo.ts`, `throw new Error(`player not found: ${id}`);`. These become 500s because their messages carry no `type`, which matches the middleware rule.

5. **Scheduled background work (`seasonTick.ts`) does not propagate to the HTTP pipeline.** It declares an `onError` hook with signature `(error: unknown) => void` and defaults it to `console.error('chip war tick failed:', error)`, allowing tests to override it with a stub.

6. **No custom base error class hierarchy exists on the server side.** All thrown values are plain `Error` instances; discrimination is done via the `type` string property.

## Client-Side Conventions

1. **`ApiError extends Error`** in `api.ts` carries two exposed readonly properties:
   - `status: number` — the raw HTTP status
   - `data: any` — the parsed response body (commonly `{ error: '<code>' }`), falling back to `{}` if `response.json()` rejects

   Its message is `data?.error ?? \`http ${status}\``.

2. **`request<T>()` centralises failure conversion.** Any non-`ok` response throws `new ApiError(response.status, data)`; otherwise the returned `data` is passed up to callers. Time-sync data is also extracted here before returning.

3. **Callers catch at the boundary where a user-visible result is produced**, not inside async helpers. Typical pattern:
   ```ts
   store.run('/api/teleport/receive-drill', {}).catch((error: unknown) =>
     showToast(errorText(error))
   );
   ```
   This pattern appears identically in `ui/hud.ts`, `ui/nav.ts`, and `ui/screens.ts`.

4. **Top-level boot-time rejections log rather than surface**: `store.refresh().catch((error: unknown) => console.error('state refresh failed:', error));` in `main.ts`.

5. **`errorText(error)` in `ui/format.ts` is the single renderer mapping server codes to Russian strings.** Known mappings include:
   - `not enough energy` → 'Не хватает энергии на радар'
   - `max veins` → localised count of `MAX_VEINS`
   - `no free spot` → 'На астероиде нет свободного места для жилы'
   - `400` status → 'Не хватает ресурсов или действие недоступно'
   - `401` status → 'Сессия истекла — перезапустите игру'
   - `403` status → 'Окно сдачи закрыто…' (with `DEPOSIT_WINDOW_MS` countdown)
   - `429` status → 'Слишком много действий — подождите секунду'
   - `>= 500` status → 'Сервер недоступен — попробуйте позже'
   The file comment explains this module exists because *the server answers with short codes without text for the player.*

6. **Unhandled promise rejections are intentionally swallowed in low-stakes paths.** For example, `audio.ts` does `void ctx.resume().catch(() => {});` and `store.ts` does `this.refresh().catch(() => {})`; these do not surfuce to the user and exist to avoid unhandled rejection noise.

## Architecture Notes and Constraints Observed

- The HTTP contract between server and client is that the server returns a flat object `{ error: '<code>' }` with an integer status, never a stack trace. The comment in `app.ts` describes this as a deliberate requirement.
- Because there is no common server-side error base class, discriminating among business exceptions relies either on the optional `type` property consumed by the middleware or on the literal error message (currently only used for the 400 path inside the middleware). New transient failure modes that should reach the API must either set `{ type: '...' }` or be caught by per-route handlers before they reach the catch-all.
- The client assumes every `ApiError.data` shape has a possible `error` sub-field, which mirrors the server payload shape.
- Tests under `apps/server/test/` assert against these concrete status codes and `error` strings (e.g., `limiter.test.ts`, `mine.test.ts`), making the exact strings part of the enforced interface.
- Shared simulation code in `shared/src/**` contains no error propagation of its own: `repo.ts` is the only throw site, and the rest of the shared model is deterministic pure functions without throwing branches in the scanned files.