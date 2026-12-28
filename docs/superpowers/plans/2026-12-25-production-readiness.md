# «Новус-9»: аудит и план вывода в прод (субагентный режим)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Вывести «Новус-9» в продакшен на PostgreSQL с готовностью к ~3 000 игроков на старте: убрать узкие места персистентности, закрыть дыры безопасности и эксплуатации, получить воспроизводимый релизный контур и проверенный план миграции данных.

**Architecture:** Игровое состояние игрока (`PlayerState`) хранится одной JSONB-строкой в `players.state` и меняется атомарно одной строкой (блокировка `SELECT … FOR UPDATE` внутри короткой транзакции) через глубокий модуль `PlayerService`, скрытый за маленьким интерфейсом; под ним порт `PlayerStore` с двумя адаптерами — PostgreSQL/Drizzle и in-memory для тестов. Сезон, фракции, сессии и лимитер вынесены в собственные порты/сервисы; HTTP-слой становится тонким. Целевая топология на старт — один процесс приложения + свой (self-hosted) PostgreSQL, архитектура допускает второй инстанс (блокировки в БД, общий лимитер, лидерство сезонного тика).

**Tech Stack:** Node.js 22+, TypeScript 5.9 strict, bun workspaces, Express 4, PostgreSQL 16 (self-hosted), Drizzle ORM (drizzle-orm, pg, drizzle-kit), ws, pino, prom-client, helmet, compression, Vitest 3, supertest, Playwright (e2e), GitHub Actions.

## Global Constraints

- Node.js 22+, пакетный менеджер bun, зависимости ставятся из корня: `bun install`.
- TypeScript: `strict: true`, `target: ES2022`, `moduleResolution: Bundler`, наследовать `tsconfig.base.json`; каждый пакет проходит `tsc --noEmit`.
- Тесты — Vitest из корня: `bun run test`; новые тесты подключаются через `vitest.config.ts`. Интеграционные тесты с Postgres пропускаются, если не задан `TEST_DATABASE_URL`.
- `@novus/shared` остаётся чистым: никаких импортов Node, DOM, БД, сети; числа баланса в `shared/src/config.ts` без отдельного решения не меняются.
- `docs/wiki/` — производная от Qoder, руками не редактируется (правило из `AGENTS.md`).
- Тексты интерфейса, комментарии, названия тестов — по-русски, как в репозитории.
- Коммиты — conventional commits на русском: `feat(server): …`, `test(server): …`, `docs(plan): …`.
- Никаких заглушек, `TODO`, «добавить обработку ошибок» и «аналогично задаче N»: каждая задача содержит конкретные файлы, интерфейсы, тесты и команды проверки.
- Один писатель на файл в единицу времени. Параллельно запускаются только задачи с непересекающимися наборами файлов (таблица владения в разделе 3.4).
- Внешние контракты на время миграции не ломаются: JSON-ответы HTTP API и `AdminPlayerRow`/`GameResponse` для `apps/admin` сохраняют форму; клиент обновляется совместимо (сначала сервер умеет и старый, и новый формат, затем клиент).
- Секреты и токены никогда не логируются; `Authorization` и тела запросов с токенами редактируются в логах.

---

## 1. Аудит: где проект сейчас

### 1.1 Что уже готово (проверено на коммите f7717f1)

| Проверка | Результат |
|---|---|
| `bun run test` | 44 файла, **527 тестов, все зелёные**, 3.7 с |
| `bunx tsc -p apps/server/tsconfig.json --noEmit` | 0 ошибок |
| `bunx tsc -p apps/client/tsconfig.json --noEmit` | 0 ошибок |
| `bunx tsc -p apps/admin/tsconfig.json --noEmit` | 0 ошибок |
| `bun run build` (клиент) | ок: один `dist/index.html`, **2 045 kB (903 kB gzip)** |
| Архитектура | `shared` (чистая симуляция) → `server` (Express + better-sqlite3 + ws) → `client` (Vite + Phaser, single-file); `admin` — отдельный процесс с SQLite-зеркалом |
| CI, линтер, прод-сборка сервера | отсутствуют |

Сильные стороны, которые нужно сохранить: чистая детерминированная симуляция в `shared`, разделение «сервер — источник истины», компактный API, уже написанные тесты почти на все правила (шансы, квоты, энергия, приказы, сезон, ЧВ, auth), аккуратная проверка подписей Telegram/VK, timing-safe сравнения, админ-дашборд с изолированной базой-зеркалом.

### 1.2 Находки

Приоритеты: **P0** — блокер продакшена; **P1** — нужно до/на старте; **P2** — после запуска.

#### P0 — блокеры

| # | Находка | Где | Последствие на 3k игроков |
|---|---|---|---|
| P0-1 | **Перезапись всего агрегата на каждый запрос.** `load()` делает 8 SELECT (players, ore, structures, enhancers, commands, weapons, veins, mega_veins), `save()` в транзакции делает UPDATE players + DELETE + переINSERT 7 дочерних таблиц. Вызывается даже на `GET /api/state` (опрос каждые 3 с) и `GET /api/commands`. | `apps/server/src/repo.ts:82-241`, `apps/server/src/app.ts:121-126,187-259,417-423` | При пике 300–500 RPS это десятки тысяч SQL-операций в секунду в одном синхронном потоке. С Drizzle в такой же форме станет хуже (N+1 и async-накладные). Нужна одна строка `UPDATE players SET state = …` (JSONB) на запрос. |
| P0-2 | **Модель конкурентности держится на синхронности better-sqlite3.** Чтение-изменение-запись идут без блокировки строки и без версии; `save()` — безусловный UPDATE. Транзакция только вокруг записи в `/api/teleport/send`. | `apps/server/src/app.ts:123-124,187-259,308-326`, `repo.ts:182` | С асинхронной ORM/несколькими инстансами два параллельных запроса одного игрока теряют обновления и допускают дубль ресурсов (руда/котёл). В сезонном тике два инстанса могут одновременно перенести котёл. |
| P0-3 | **Схема БД без миграций.** `CREATE TABLE IF NOT EXISTS` + ручные `ALTER TABLE` по `pragma table_info` на каждом старте; версии схемы нет, отката нет, бэкап/восстановление не описаны. | `apps/server/src/db.ts:10-172` | Неконтролируемая эволюция схемы в проде, невозможность безопасного релиза и восстановления. |
| P0-4 | **Dev-auth включён по умолчанию при незаданном NODE_ENV** (`allowDevAuth = env.NODE_ENV !== 'production'`). Вход без подписи платформы, если в окружении забыли `NODE_ENV`. Валидации обязательных env при старте нет. | `apps/server/src/config.ts`, `apps/server/src/auth.ts:85` | Fail-open: один пропущенный env — и любой может войти под произвольным `devUid`. Должно быть fail-closed. |
| P0-5 | **Сессии в открытом виде и без ограничений.** Токен сессии (32 байта hex) хранится в `sessions.token` как есть; отзыва/выхода нет; каждый `/api/auth` добавляет строку; чистка истёкших — только внутри `createSession`. На `/api/auth` нет лимита. | `apps/server/src/auth.ts:101-102`, `repo.ts:243-262`, `app.ts:85-104` | Утечка БД = угон сессий. Спам `/api/auth` с валидным initData плодит сессии и нагрузку. |
| P0-6 | **Лимитер только на тапы, in-memory, на процесс.** Остальные мутирующие ручки (`upgrade`, `smelt`, `merge`, `commands/*` и т.д.) не ограничены; при нескольких инстансах лимит умножается, рестарт его сбрасывает. | `apps/server/src/limiter.ts`, `app.ts:188` | Любой скрипт с валидной сессией жжёт CPU/БД без границ; горизонтальное масштабирование ломает лимит. |
| P0-7 | **Нет эксплуатационного контура:** нет `/healthz`, `/readyz`, `/metrics`, структурных логов, graceful shutdown, обработки `server error`/unhandled rejection, CI. Сервер в проде запускается через `tsx` (devDependency) из исходников. | `apps/server/src/index.ts:41-48`, `apps/server/package.json` | Нельзя безопасно деплоить, мониторить, перезапускать без потери запросов и откатывать. |
| P0-8 | **Веб-сокеты и «стадо» клиентов.** `broadcast` на каждую сдачу руды всем сокетам (O(клиентов × сдач)); `chipwar`-сообщение заставляет каждого клиента отдельно делать `GET /api/season`; реконнект фиксированный каждые 5 с без джиттера; нет heartbeat и контроля backpressure. | `apps/server/src/app.ts:327`, `ws.ts:6-17`, `apps/client/src/main.ts:69-94`, `apps/client/src/live.ts` | В окне сдачи и после деплоя — лавина запросов и фан-аут на тысячи сокетов, зависшие «мёртвые» соединения. |

#### P1 — до или на старте

| # | Находка | Где | Что делать |
|---|---|---|---|
| P1-1 | Админский `/api/admin/snapshot` — 7 тяжёлых агрегатных SQL по живой игровой базе, синхронно, до 20 000 строк за запрос; после смены схемы (JSONB) перестанет работать. | `apps/server/src/admin.ts:60-240` | Переписать под новую схему/порт, сохранив форму ответа `AdminPlayerRow`; ограничить частоту. |
| P1-2 | Статика и ошибки: `express.static` вешается **после** error-middleware; неизвестный `/api/*` отдаёт HTML 404 Express; нет сжатия, заголовков безопасности/CSP, SPA-fallback. | `apps/server/src/index.ts:38`, `app.ts:481` | Перенести статику внутрь `createApp` до error-middleware, JSON 404 для `/api`, helmet, compression, `Cache-Control`. |
| P1-3 | Валидация тел запросов размазана и неполна: массив в `vkParams`/`initData` роняет `new URLSearchParams(...)` с TypeError → 500 на `/api/auth` (проверено: `new URLSearchParams([1,2])` бросает); имена с платформ без ограничения длины; `ranking(...).find(...)!` без проверки. | `auth.ts:56,80`, `app.ts:85-104,455-478` | Единый модуль валидации на границе HTTP; 400 вместо 500 на любом мусоре. |
| P1-4 | Нет CI и скрипта `typecheck`; e2e-скрипт зашит на Linux-путь Chromium и пишет фикстуру напрямую в SQLite. | `package.json`, `apps/server/test/e2e/smoke.mjs` | CI: typecheck + unit + integration (Postgres) + build; e2e параметризовать путём к браузеру. |
| P1-5 | Админ-дашборд: `SYNC_INTERVAL_MS=''` → `Number('') === 0` → `setInterval(0)` (hot loop); у `fetch` к игровому серверу нет таймаута; циклы синхронизации могут накладываться; нет graceful shutdown; «миграций нет». | `apps/admin/server/config.ts`, `upstream.ts`, `index.ts` | Валидация конфига, `AbortSignal.timeout`, флаг занятости цикла, shutdown, healthz. |
| P1-6 | Клиент: нет обработки 401 (истёкшая сессия — просто ошибки), нет джиттера опроса/реконнекта, нет глобального перехвата ошибок. | `apps/client/src/main.ts`, `store.ts`, `live.ts` | Джиттер, экспоненциальный backoff, однократный re-auth по 401, баннер офлайна. |
| P1-7 | E2E и фикстуры привязаны к старой SQLite-схеме (`seedDrill` пишет в таблицы `players`/`ore`). | `apps/server/test/e2e/smoke.mjs` | Перевести фикстуру на Postgres/JSON-состояние. |

#### P2 — после запуска

- Разбиение/ленивая загрузка клиентского бандла (2 МБ HTML; Phaser — основная масса), pre-compressed `.br` для статики.
- Redis для лимитера/WS-шины при переходе к 3+ инстансам; вынос админ-зеркала в PostgreSQL.
- ESLint/Prettier, error tracking (Sentry), SLO-алерты в мессенджер, проверка доступности с внешних точек.
- Перегенерация `docs/wiki` в Qoder после стабилизации архитектуры.

### 1.3 Главный вывод

Код игровой логики и тесты в хорошем состоянии — риск прода не в правилах игры, а в **слое хранения и эксплуатации**: агрегат переписывается целиком на каждый чих, асинхронная ORM и второй инстанс ломают конкурентность, а деплой/наблюдаемость/секреты не готовы. Поэтому план начинается с глубокого модуля персистентности и атомарного обновления состояния, а не с косметики.

---

## 2. Целевая архитектура и хранилище

### 2.1 Нагрузочный профиль на 3 000 игроков

Исходные допущения (проверяются нагрузочным тестом T3.1):

| Параметр | Оценка | Комментарий |
|---|---|---|
| DAU | 3 000 | «от 3к» на старте |
| Пиковая онлайн-конкурентность | 300–600 | 10–20 % DAU одновременно |
| `GET /api/state` (опрос раз в 3 с видимого клиента) | 100–200 RPS | + всплески после WS-событий и возврата из фона |
| `POST /api/mine` (пачка раз в 1 с на тапающего) | 100–300 RPS в пике | ограничение 20 тапов/с на игрока |
| Прочие действия | 20–80 RPS | |
| **Итого** | **300–600 RPS в пике** | |
| Размер `PlayerState` | ~2–6 КБ JSON | 25 ключей руды ×2, ≤3 жил, ≤5 приказов, усилители |
| Объём данных игроков | ~20–40 МБ | 3 000 × ~10 КБ с индексами |
| Запись | ~300–600 строковых UPDATE/с в пике | при одной строке JSONB на запрос — копейки для PostgreSQL |

Вывод по ресурсам: один инстанс приложения (2 vCPU, 2–4 ГБ) + PostgreSQL (1–2 vCPU, 2–4 ГБ, пул 10–20 соединений) с большим запасом покрывает старт и рост до ~10k игроков. Узким местом при старой схеме был бы не PostgreSQL, а количество SQL-операций на запрос и синхронный драйвер.

### 2.2 Решение по БД и ORM

**SQLite в проде не оставляем:** один писатель, нет горизонтального масштабирования, ручные миграции, бэкап WAL «на месте» без нормального PITR. Целевая СУБД — **PostgreSQL 16** на своём сервере (self-hosted).

| Вариант | Плюсы | Минусы/риски для этого проекта | Вердикт |
|---|---|---|---|
| **PostgreSQL 16 (self-hosted) + Drizzle ORM** | TS-схема, миграции `drizzle-kit generate/migrate`, лёгкий (нет движка и генерации клиента), нативный `jsonb().$type<PlayerState>()`, `.for('update')` и SQL-подобные запросы, ``tx.execute(sql`…`)`` для `pg_advisory_xact_lock` и админских агрегатов, PGlite как опциональный тестовый двойник | Меньше «батареек», чем у Prisma; миграции требуют дисциплины; своего пула нет — используется `pg.Pool` | **Выбрано** |
| PostgreSQL + Prisma | Typed-client, знакомая схема миграций | В query API нет `SELECT … FOR UPDATE` — нужен `$queryRaw`; `Prisma.JsonValue` требует маппера; движок/генерация клиента в деплое | Отклонено |
| PostgreSQL + Kysely / сырой `pg` | Полный контроль, ничего лишнего | Больше ручного кода и своих миграций | Запасной вариант, если Drizzle не подойдёт |

**Решение (зафиксировано 25.12.2026):** СУБД — **PostgreSQL 16 на своём сервере (self-hosted)**, ORM — **Drizzle ORM** (`drizzle-orm`, `pg`, `drizzle-kit`). Конкретные API установленных версий (`.for('update')`, `jsonb().$type<PlayerState>()`, программный `migrate` из `drizzle-orm/node-postgres/migrator`, PGlite) проверить в T0.1 на реально установленных пакетах и зафиксировать в ADR. Декомпозиция задач уже написана под Drizzle: `drizzle.config.ts`, `drizzle/**`, адаптеры `drizzle-*-store.ts`. Главное условие: **не переносить текущую форму `save()` (delete+insert дочерних таблиц)**, а хранить состояние одной JSONB-строкой и обновлять её атомарно.

Отклонённые альтернативы: **Prisma** — нет `FOR UPDATE` в query API, нетипизированный JSON, движок в деплое; **MongoDB** — нет транзакций в Prisma, нет Migrate, схема не описывает динамический `PlayerState`; **Supabase** — managed-хостинг Postgres (не выбран: свой сервер даёт контроль над бэкапами и сетью); **SQLite в проде** — один писатель, ручные миграции, нет PITR (PGlite — только опциональный тестовый двойник, не прод-СУБД).

### 2.3 Модель данных (PostgreSQL)

```sql
-- Игрок: личность + проекции для запросов + всё игровое состояние в JSONB.
CREATE TABLE players (
  id              uuid PRIMARY KEY,
  platform        text NOT NULL,          -- 'tg' | 'vk' | 'dev'
  platform_uid    text NOT NULL,
  name            text NOT NULL,
  faction         text NOT NULL,
  state           jsonb NOT NULL,         -- PlayerState целиком (источник истины)
  version         bigint NOT NULL DEFAULT 1,
  created_at      bigint NOT NULL,        -- миллисекунды эпохи, как в коде и админке
  updated_at      bigint NOT NULL,
  -- Проекции, обновляемые адаптером при сохранении state:
  last_active_at  bigint NOT NULL,        -- бывший energy_at
  drill           int NOT NULL,
  pending_drill   int NOT NULL,
  radar           int NOT NULL,
  processor_auto  int NOT NULL,
  processor_smelt int NOT NULL,
  storage         int NOT NULL,
  reactor         int NOT NULL,
  comm            int NOT NULL,
  teleport        int NOT NULL,
  contribution    bigint NOT NULL,
  processed       bigint NOT NULL,
  deposited       bigint NOT NULL,
  total_mined     bigint NOT NULL,
  total_stock     bigint NOT NULL,
  rare_mined      bigint NOT NULL,
  mined_by_level  jsonb NOT NULL,
  stock_by_level  jsonb NOT NULL,
  daily_streak    int NOT NULL,
  daily_day       int NOT NULL,
  daily_taps      double precision NOT NULL,
  daily_mined     double precision NOT NULL,
  daily_processed double precision NOT NULL,
  daily_deposited double precision NOT NULL,
  daily_commands  int NOT NULL,
  enhancer_count  int NOT NULL,
  enhancer_power  int NOT NULL,
  weapons         jsonb NOT NULL,
  UNIQUE (platform, platform_uid)
);
CREATE INDEX idx_players_faction_drill ON players (faction, drill);
CREATE INDEX idx_players_last_active ON players (last_active_at);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,            -- sha256(hex) от токена клиента
  player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  created_at bigint NOT NULL
);
CREATE INDEX idx_sessions_player ON sessions (player_id);
CREATE INDEX idx_sessions_created ON sessions (created_at);

CREATE TABLE factions (
  id text PRIMARY KEY,
  pot bigint NOT NULL DEFAULT 0,
  season_score bigint NOT NULL DEFAULT 0,
  drill5_count int NOT NULL DEFAULT 0,
  score_reached_at bigint NOT NULL DEFAULT 0
);
CREATE TABLE season (
  id smallint PRIMARY KEY CHECK (id = 1),
  state text NOT NULL,
  created_at bigint NOT NULL,
  started_at bigint,
  ended_at bigint
);
CREATE TABLE chipwars (
  id bigserial PRIMARY KEY,
  ran_at bigint NOT NULL
);
CREATE TABLE microseasons (
  idx int PRIMARY KEY,
  started_at bigint NOT NULL,
  closed_at bigint,
  winner text
);
CREATE TABLE microseason_gains (
  idx int NOT NULL,
  faction text NOT NULL,
  gain bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (idx, faction)
);
-- Для общего лимитера (T2.3), если включается режим нескольких инстансов:
CREATE TABLE rate_buckets (
  key text PRIMARY KEY,
  tokens double precision NOT NULL,
  updated_at bigint NOT NULL
);
```

Почему JSONB вместо 7 дочерних таблиц: один игрок — один агрегат, который всегда читается и пишется целиком; это убирает write amplification (P0-1) и делает смену состояния атомарной (P0-2). Цена — нельзя индексировать произвольные поля состояния; для админки и рейтингов держим плоские проекции в `players` (перечислены выше), которые обновляет адаптер в том же UPDATE. 14 таблиц → 8, миграции — `drizzle-kit generate` (SQL в репозитории) и `drizzle-kit migrate` (накат).

### 2.4 Модули и швы (словарь codebase-design)

Сейчас `app.ts` — набор тонких обработчиков, каждый из которых повторяет `load → settle → apply → track → save` и протаскивает наружу опции settle (`{ autoScan: false }` в `/api/radar` и `/api/autoscan`). Это мелкие модули: интерфейс почти равен реализации, а знание о жизненном цикле размазано по 25 маршрутам.

Целевая декомпозиция:

1. **`PlayerService`** (`apps/server/src/game/player-service.ts`) — глубокий модуль. Маленький интерфейс:
   ```ts
   export type Platform = 'tg' | 'vk' | 'dev';
   export type PlayerOpResult<T = undefined> =
     | { ok: true; player: PlayerState; data: T }
     | { ok: false; error: 'invalid' | 'not_found' | 'rate_limited'; allowed?: number };

   export interface PlayerService {
     create(input: { id: string; platform: Platform; platformUid: string; name: string; faction: FactionId }, now: number): Promise<PlayerState>;
     /** settle + сохранить; используется GET /api/state и GET /api/commands */
     sync(playerId: string, now: number, options?: SettleOptions): Promise<PlayerState>;
     /** settle → apply → trackProgress → syncPendingDrill → save; null от apply = 400 с сохранением settle */
     act<T = undefined>(
       playerId: string,
       now: number,
       apply: (state: PlayerState, now: number) => { state: PlayerState; data?: T } | null,
       options?: SettleOptions
     ): Promise<PlayerOpResult<T>>;
     /** POST /api/mine: лимитер, валидация пачки, мега-жила, жилы, прогресс приказов */
     mine(playerId: string, input: MineInput, now: number): Promise<MineResult>;
     /** POST /api/teleport/send: сдача руды + котёл + broadcast одной транзакцией */
     deposit(playerId: string, amount: number, now: number): Promise<DepositResult>;
   }
   ```
   Внутри скрыты: `settle`, `trackProgress`, `syncPendingDrill`, выбор `SettleOptions`, транзакция, блокировка, ретраи, обновление проекций, вызовы лимитера и `CompetitionService`. Маршруты в `app.ts` только разбирают HTTP и транслируют результат в статусы. Тестируется через этот же интерфейс (in-memory адаптеры) — интерфейс и есть поверхность тестов.

2. **Порт `PlayerStore`** (`apps/server/src/persistence/player-store.ts`) — шов между сервисом и БД:
   ```ts
   export interface StoredPlayer {
     id: string; platform: Platform; platformUid: string; name: string;
     faction: FactionId; state: PlayerState; version: number; createdAt: number;
   }
   export interface PlayerDecision<T> {
     /** Новое состояние; null — не писать (изменений нет). */
     state: PlayerState | null;
     data: T;
     /** Атомарное изменение котла в той же транзакции. */
     potDelta?: { faction: FactionId; units: number };
   }
   export interface PlayerStore {
     create(input: { id: string; platform: Platform; platformUid: string; name: string; faction: FactionId; state: PlayerState }, now: number): Promise<void>;
     findId(platform: Platform, platformUid: string): Promise<string | null>;
     /** Блокирует строку (SELECT … FOR UPDATE), читает состояние, синхронно вызывает decide, сохраняет state/проекции/potDelta одной транзакцией. Возвращает null только если игрока нет; при state === null UPDATE не выполняется (версия не растёт), возвращается { player: текущее состояние, data }. */
     update<T>(playerId: string, decide: (current: StoredPlayer) => PlayerDecision<T>): Promise<{ player: PlayerState; data: T } | null>;
     read(playerId: string): Promise<StoredPlayer | null>;
   }
   ```
   **Два адаптера — шов настоящий:** `drizzle-player-store.ts` (prod; `db.transaction(async (tx) => …)`, блокировка строки через `SELECT … FROM players WHERE id = $1 FOR UPDATE` (`.for('update')` либо ``tx.execute(sql`…`)``), синхронный вызов `decide` под блокировкой, один UPDATE `state` + проекции + `version + 1`, маппер `PlayerState ↔ state jsonb`) и `memory-player-store.ts` (тесты маршрутов и сервиса, без БД). Внутренний шов (`pg.Pool`/Drizzle-клиент) наружу не торчит.

3. **`SessionStore`** — порт хранения сессий (хэш токена, TTL, очистка истёкших); адаптеры Drizzle/Postgres (`drizzle-session-store.ts`) и in-memory.

4. **`CompetitionService`** + порт `CompetitionStore` — фракции, сезон, микросезоны, ЧВ, рейтинг, финальная проверка, админский снапшот. `tick(now)` берёт транзакционную блокировку (`pg_advisory_xact_lock` или `SELECT … FOR UPDATE` строки сезона), поэтому два инстанса не выполнят ЧВ дважды. `ranking()`, `season()`, `microSeasonState(now)`, `deposit()` (пот через `PlayerStore.update`).

5. **`RateLimiter`** — порт `take(key, requested, now): Promise<number>` и фабрика `createRateLimiter({ ratePerSecond, backend })`; экземпляры для разных классов запросов (тапы — 20/с, действия, auth — 20/мин на IP). Реализации: in-memory (один инстанс/тесты) и Postgres (`rate_buckets`, атомарный upsert под блокировкой строки).

6. **`Logger`/`Metrics`** — тонкие обёртки над pino/prom-client, инжектируются в `AppContext`; тесты подставляют молчаливый логгер.

Правило проверки: если удалить `PlayerService`, сложность (лочки, settle-опции, trackProgress, маппинг) вернётся в 25 маршрутов — модуль зарабатывает своё место. Если удалить `memory-player-store`, сложность вернётся только в тесты — адаптер оправдан двумя реализациями.

### 2.5 Топология и эксплуатация

- **Старт:** 1 инстанс приложения за TLS-терминатором (nginx/Caddy) + self-hosted PostgreSQL 16 на отдельном хосте/VM (порт БД закрыт снаружи, приватная сеть, бэкапы — на отдельное хранилище). Деплой — собранный `apps/server/dist/index.js` под systemd/контейнером; статика клиента и админки — из `apps/client/dist` и `apps/admin/dist`.
- **Готовность к 2 инстансам:** блокировки игрока и сезонного тика в БД, общий лимитер (Postgres), WS-рассылка через `Hub` (при 2 инстансах — хотя бы sticky sessions на балансировщике; полноценная шина — P2). На старте второй инстанс не обязателен.
- **Миграции:** `drizzle-kit migrate` (SQL-файлы в `apps/server/drizzle/**`, программно — `migrate` из `drizzle-orm/node-postgres/migrator`) — отдельный шаг релиза до старта приложения; схема версионируется, бэкап перед миграцией.
- **Наблюдаемость:** JSON-логи pino с `requestId`, `/healthz` (жив), `/readyz` (БД доступна), `/metrics` (Prometheus, за `ADMIN_API_TOKEN`), метрики: RPS и гистограмма длительности по маршрутам, 5xx, 429, WS-клиенты, ошибки сезонного тика, лаг event loop.
- **Бэкапы:** ежедневный `pg_dump -Fc` + непрерывное WAL-архивирование (PITR) на своём сервере; раз в квартал — учебное восстановление.
- **Админ-дашборд:** остаётся отдельным процессом со своим SQLite-зеркалом (нагрузка копеечная), но получает валидацию конфига, таймауты и shutdown (T1.9). После перехода игрового сервера на новую схему его `/api/admin/*` сохраняет прежнюю форму ответов.

---

## 3. Субагентный режим работы

### 3.1 Принципы

- **Один task = один субагент (`worker`) в отдельном worktree/ветке** `prod/<task-id>-<slug>` (см. `superpowers:using-git-worktrees`). Ветка живёт недолго, мержится после ревью в интеграционную `feat/production-readiness` (или в `main` по одной задаче, если так принято в команде).
- **Контракты замораживаются до волны.** Интерфейсы из этого документа и ADR T0.1 — закон. Субагент не меняет сигнатуры соседних модулей; при нестыковке возвращает вопрос координатору, а не импровизирует.
- **Ревью — отдельный субагент (`verifier`)** после каждого task: сначала соответствие приёмке (запускает команды сам), затем качество кода (границы модулей, отсутствие заглушек, тесты не тавтологичны). Мерж — только после PASS.
- **Параллельность — по владению файлами**, а не по «независимости мыслей»: одновременно работают только задачи, чьи списки файлов не пересекаются. Критическая линия (`app.ts`, `index.ts`) всегда имеет одного писателя.
- **TDD внутри задачи:** сначала падающий тест на новое поведение, затем минимальная реализация, полный прогон, отчёт. Рефакторинг без изменения поведения — отдельным шагом/коммитом.
- **Маленькие задачи:** если реализация превышает ~400 строк или 8 файлов — задача дробится до старта.
- **Никаких «потом допишем»:** задача либо закрыта с зелёными проверками, либо возвращена с конкретным списком несоответствий.

### 3.2 Шаблон постановки задачи субагенту

```text
Ты — субагент-исполнитель задачи <ID> плана docs/superpowers/plans/2026-12-25-production-readiness.md.
Работай в своём worktree, ветка prod/<ID>-<slug>. Прочитай раздел задачи <ID>, раздел 2 (архитектура) и Global Constraints.

Цель: <одна фраза из карточки>.
Владение файлами (менять можно только их): <список>.
Только чтение: <список>.
Запрещено: менять контракты из раздела 2.4/ADR, трогать shared/src/config.ts, редактировать docs/wiki, добавлять TODO/заглушки.

Обязательные шаги:
1. Написать падающие тесты по разделу «Приёмка».
2. Реализовать минимальный код.
3. Прогнать: bun run test -- <твои тесты>; затем bun run test; bunx tsc -p <tsconfig> --noEmit; (для интеграционных — с TEST_DATABASE_URL).
4. Закоммитить conventional commit на русском.

Верни отчёт строго в формате:
- Статус: DONE | BLOCKED
- Что сделано (3–6 пунктов)
- Изменённые файлы
- Команды проверки и их результат (последние строки вывода)
- Открытые вопросы/отклонения от плана (если есть)
```

Ревьюеру (`verifier`) передаётся карточка задачи + отчёт + диф; он независимо запускает команды и проверяет каждый пункт «Приёмки», возвращая `PASS` или список `FAIL: пункт — факт — что исправить`.

### 3.3 Definition of Done и команды проверки

Задача считается выполненной, когда:

- [ ] Все пункты «Приёмка» подтверждены тестами (для багов — тест воспроизводит баг до фикса и проходит после).
- [ ] `bun run test` зелёный целиком (не только новые тесты).
- [ ] `bun run typecheck` зелёный (скрипт появляется в T0.2).
- [ ] Для задач, меняющих API/схему: соответствующие интеграционные тесты с `TEST_DATABASE_URL` зелёные; форма ответов не сломана (контрактные тесты).
- [ ] Нет новых `any` в публичных интерфейсах, нет секретов в логах, нет `TODO`.
- [ ] Документация, которую задача обязана обновить (ADR, runbook, `.env.example`, README), обновлена в том же коммите/PR.
- [ ] Ревьюер `verifier` дал PASS.

Базовые команды (добавляются в T0.2):

```bash
bun run typecheck                    # tsc --noEmit по shared и трём приложениям
bun run test                         # unit + быстрые тесты с in-memory адаптерами
TEST_DATABASE_URL=... bun run test:integration   # Postgres-адаптеры, миграции, конкурентность
bun run build && bun run build:admin && bun run build:server
bun run e2e                          # после build, с CHROMIUM_PATH
```

### 3.4 Волны, параллелизм и владение файлами

| Волна | Задачи | Параллельно? | Владелец файлов / примечание |
|---|---|---|---|
| 0 | T0.1 | нет (архитектор) | ADR + контракты; блокирует остальное |
| 0 | T0.2, T0.3 | да, параллельно | root-файлы / docker-compose + .env.example |
| 1 | A: T1.1 → T1.2 → T1.3 → T1.4 | внутри A последовательно | `apps/server/src/persistence/**`, `game/**`, `app.ts`, `auth.ts`, `config.ts` |
| 1 | B: T1.5 | параллельно с A после T1.1 | `season*.ts`, `factions.ts`, `admin.ts`, `persistence/competition-store*` — не пересекается с A |
| 1 | C: T1.6 → T1.7 | T1.6 после T1.1/T1.2; первый шаг T1.6 (копия `repo.ts` в legacy) — до удаления `repo.ts` в T1.3; T1.7 после T1.3 и T1.6 | `scripts/migrate-*`, `apps/server/test/**` |
| 1 | D: T1.8 | параллельно с A/B/C | только `apps/client/**` |
| 1 | E: T1.9 | параллельно с A/B/C/D | только `apps/admin/**` |
| 1–2 | G: T2.4 | после T1.5, параллельно с T1.3/T1.4/T1.6–T1.9 | `ws.ts`, `seasonTick.ts`, их тесты; `index.ts` не трогает |
| 2 | F: T2.1 → T2.2 → T2.3 | последовательно, один писатель `app.ts`/`index.ts`; T2.1 потребляет `close()`/`buildSeasonBroadcast` из T2.4 | эксплуатация и HTTP-обвязка сервера |
| 3 | T3.1, T3.2 | параллельно | `scripts/load/**`, `apps/server/test/security*` |
| 3 | T3.3 → T3.4 → T3.5 | после T3.1/T3.2 | `docs/runbook/**`, финальная приёмка |

Правило координатора: перед запуском волны он сверяет списки «Владение файлами» всех активных задач; любое пересечение — задачи выполняются последовательно.

---

## 4. Задачи по волнам

### Волна 0 — решения и каркас

#### T0.1 — ADR: хранилище, контракты модулей
- **Волна:** 0 · **Зависит от:** — · **Блокирует:** все
- **Роль:** architect (+ ревью verifier)
- **Владение файлами:** `docs/superpowers/specs/2026-12-25-production-architecture.md` (новый)
- **Что сделать:**
  1. Зафиксировать в ADR принятое решение (25.12.2026): **self-hosted PostgreSQL 16 + Drizzle ORM** (`drizzle-orm`, `pg`, `drizzle-kit`); зафиксировать отклонённые альтернативы (Prisma, MongoDB, Supabase) и проверить API установленных версий Drizzle: `.for('update')`, `jsonb().$type<PlayerState>()`, программный `migrate` из `drizzle-orm/node-postgres/migrator`, таймауты `pg.Pool`.
  2. Перенести в ADR схему из раздела 2.3, типы `PlayerStore`, `PlayerService`, `CompetitionStore`, `SessionStore`, `RateLimiter` (из 2.4) как замороженные сигнатуры, включая `AppContext` после рефакторинга:
     ```ts
     export interface AppContext {
       playerService: PlayerService;
       competition: CompetitionService;
       sessions: SessionStore;
       config: ServerConfig;
       now: () => number;
       rng: Rng;
       newId: () => string;
       limiter: RateLimiter;
       hub: Hub;
       logger: Logger;
     }
     ```
  3. Зафиксировать топологию (раздел 2.5), SLO на старт: p95 `POST /api/mine` ≤ 150 мс, p95 `GET /api/state` ≤ 100 мс, доля 5xx ≤ 0.1 % при 500 RPS на референсном стенде; целевые метрики/алерты.
  4. Зафиксировать план миграции данных (SQLite → PostgreSQL, maintenance window, идемпотентность, проверка).
- **Приёмка:** ADR содержит все перечисленные сигнатуры и решения; verifier подтверждает, что ни одна задача волн 1–2 не противоречит ADR.
- **Проверка:** чтение документа ревьюером; `git status` чистый по остальным файлам.

#### T0.2 — Скрипты проверки и CI
- **Волна:** 0 · **Зависит от:** T0.1 (команды миграций Drizzle для шага generate) · **Параллельно:** T0.3
- **Роль:** devops
- **Владение файлами:** `package.json`, `.github/workflows/ci.yml` (новый), `apps/server/package.json`, `apps/admin/package.json`, `apps/client/package.json`
- **Что сделать:**
  1. Корневые скрипты: `typecheck` (tsc --noEmit по `shared`, `apps/server`, `apps/client`, `apps/admin`), `test` (как есть), `test:integration` (vitest по `apps/server/test/**/*.pg.test.ts`, требует `TEST_DATABASE_URL`), `build`, `build:admin`; `build:server` добавит T2.1 (не создавать заглушку сейчас).
  2. `.github/workflows/ci.yml`: push/PR → bun install (frozen lockfile), typecheck, test, build клиента, build админки; job `integration` с сервисным контейнером `postgres:16-alpine` (healthcheck, `TEST_DATABASE_URL`) — пока в нём нет тестов, шаг `test:integration` выполняется и печатает «0 tests» либо пропускается до появления файлов; после T1.7 job становится обязательным.
  3. Кэш bun и node_modules в CI.
- **Приёмка:** локально `bun run typecheck` → 0; `bun run test` → 527+ тестов зелёные; workflow валиден и зелёный на текущем коде (проверка PR-прогоном или `act`, если доступен).
- **Проверка:** `bun run typecheck`; `bun run test`; `bun run build`.

#### T0.3 — Локальный PostgreSQL и env-шаблон
- **Волна:** 0 · **Зависит от:** T0.1 · **Параллельно:** T0.2
- **Роль:** devops
- **Владение файлами:** `docker-compose.yml` (новый), `.env.example`, `docs/runbook/local-postgres.md` (новый)
- **Что сделать:**
  1. `docker-compose.yml`: сервис `postgres` (`postgres:16-alpine`, healthcheck `pg_isready`, том, порт 5432), профиль для админки не обязателен.
  2. `.env.example`: добавить `DATABASE_URL`, `TEST_DATABASE_URL`, `TRUST_PROXY`, `LOG_LEVEL`, `METRICS_TOKEN`; пометить `DB_PATH` как устаревший (удаляется после T1.6).
  3. `docs/runbook/local-postgres.md`: `docker compose up -d postgres`, миграции, тесты с `TEST_DATABASE_URL`, очистка тома.
- **Приёмка:** `docker compose config` валиден; инструкция воспроизводит поднятие БД; секреты-заглушки в шаблоне пустые.
- **Проверка:** `docker compose config`; проверка ревьюером.

---

### Волна 1 — ядро сервера и параллельные направления

#### T1.1 — Схема PostgreSQL, миграции Drizzle, клиент
- **Волна:** 1 · **Зависит от:** T0.1, T0.3 · **Параллельно:** T1.8, T1.9
- **Роль:** worker (persistence)
- **Владение файлами:** `apps/server/drizzle.config.ts` (новый), `apps/server/drizzle/**` (миграции и meta, новые), `apps/server/src/persistence/db/schema.ts`, `apps/server/src/persistence/db/client.ts` (новые), `apps/server/package.json`, `apps/server/test/persistence/schema.pg.test.ts` (новый)
- **Что сделать:**
  1. Добавить зависимости в `apps/server/package.json`: `drizzle-orm`, `pg`; devDependencies: `drizzle-kit`, `@types/pg`. Схема на `drizzle-orm/pg-core`: `pgTable`, `uuid`, `text`, `integer`, `bigint({ mode: 'number' })` для миллисекундных меток, `doublePrecision`, `jsonb().$type<…>()`, `primaryKey`, `unique`, индексы, `check` для `season.id = 1`. Таблицы и колонки — строго по разделу 2.3; типы JSONB: `PlayerState` для `state`, `Record<string, number>` для `mined_by_level`/`stock_by_level`, тип `weapons` из `PlayerState`.
  2. `drizzle.config.ts`: `dialect: 'postgresql'`, `schema: './src/persistence/db/schema.ts'`, `out: './drizzle'`, `dbCredentials.url` из `process.env.DATABASE_URL`. Первую миграцию сгенерировать `drizzle-kit generate`; seed фракций `crystal/vortex/shadow` — отдельной custom-миграцией (`drizzle-kit generate --custom --name=seed_factions`) с идемпотентным `INSERT … ON CONFLICT DO NOTHING`.
  3. Клиент на `pg.Pool` + `drizzle(pool)`: фабрика `createDb(url, { poolSize, connectionTimeoutMs })` возвращает клиент `{ db, pool, close(): Promise<void> }` (`close()` вызывает `pool.end()`), проверяет `SELECT 1`; `DB_POOL_SIZE` из env (по умолчанию 15); `DATABASE_URL` читается только из env.
  4. Скрипты в `apps/server/package.json`: `db:generate` (`drizzle-kit generate`), `db:migrate` (`drizzle-kit migrate`), `db:deploy` (релизный накат: программный `migrate(db, { migrationsFolder })` из `drizzle-orm/node-postgres/migrator` по папке `drizzle`, чтобы не зависеть от cwd).
  5. Интеграционный тест (пропускается без `TEST_DATABASE_URL`): программный `migrate` накатывает миграции на пустую БД, повторный накат идемпотентен, все таблицы/индексы и три фракции на месте, `createDb` проходит `SELECT 1` и закрывается без висящих соединений (`pg_stat_activity`).
- **Приёмка:** `schema.pg.test.ts` зелёный с `TEST_DATABASE_URL` и корректно пропущен без него; `bun run test` не сломан; `bunx tsc -p apps/server/tsconfig.json --noEmit` — 0 ошибок.
- **Проверка:** `TEST_DATABASE_URL=… bun run test -- apps/server/test/persistence/schema.pg.test.ts`; `bun run test`; повторный `bun run db:generate` не создаёт новых миграций.

#### T1.2 — Порт PlayerStore, маппер и два адаптера
- **Волна:** 1 · **Зависит от:** T1.1 · **Блокирует:** T1.3, T1.5, T1.6
- **Роль:** worker (persistence)
- **Владение файлами:** `apps/server/src/persistence/player-store.ts`, `mapping.ts`, `drizzle-player-store.ts`, `memory-player-store.ts` (все новые), `apps/server/src/persistence/projections.ts` (новый), `apps/server/test/persistence/player-store.test.ts`, `player-store.pg.test.ts` (новые)
- **Интерфейс:** `PlayerStore`, `StoredPlayer`, `PlayerDecision` из раздела 2.4 — дословно, без изменений.
- **Что сделать:**
  1. `mapping.ts`: `stateToProjections(state)` (плоские колонки `players` из 2.3) и `playerFromRow(row)`; валидация/нормализация `state` при чтении в стиле `parseStored` из `repo.ts` (битый JSON → понятная ошибка, а не падение процесса).
  2. Drizzle/Postgres адаптер (`drizzle-player-store.ts`): `create` (`insert … onConflictDoNothing`), `findId`, `read`; `update` — `db.transaction(async (tx) => { … })`: `tx.select().from(players).where(eq(players.id, playerId)).for('update')` (если API не подтвердится в T0.1 — ``tx.execute(sql`SELECT … FROM players WHERE id = ${playerId} FOR UPDATE`)``), синхронный вызов `decide` под блокировкой, затем один ``tx.update(players).set({ state, …проекции, version: sql`version + 1`, updatedAt: now })``; если `potDelta` — ``tx.update(factions).set({ pot: sql`pot + ${units}` }).where(eq(factions.id, faction))`` в той же транзакции. Возврат `null`, если игрока нет; при `state === null` UPDATE не выполняется (версия не растёт).
  3. In-memory адаптер: `Map`, глубокая копия (`structuredClone`) на входе/выходе, чтобы тесты не ловили алиасинг; поддерживает `potDelta` через переданный объект фракций.
  4. Общий набор контрактных тестов, параметризованный двумя адаптерами: создание/поиск; `update` сохраняет state и проекции; `state: null` не пишет в БД (версия та же) и возвращает `{ player, data }`; `update` несуществующего игрока → `null`; `potDelta` меняет котёл; конкурентный тест (только Postgres): два параллельных `update` одного игрока выполняются последовательно, версия растёт на 2, оба изменения состояния не теряются.
- **Приёмка:** оба прогона контрактных тестов зелёные; `repo.ts` ещё существует и используется маршрутами (удаляется в T1.3).
- **Проверка:** `bun run test -- apps/server/test/persistence/player-store.test.ts`; `TEST_DATABASE_URL=… bun run test -- apps/server/test/persistence/player-store.pg.test.ts`.

#### T1.3 — PlayerService и тонкие маршруты
- **Волна:** 1 · **Зависит от:** T1.2 · **Блокирует:** T1.4, T1.7, T2.x
- **Роль:** worker (server-core)
- **Владение файлами:** `apps/server/src/game/player-service.ts`, `apps/server/src/game/validation.ts`, `apps/server/src/game/errors.ts`, `apps/server/src/persistence/rate-limiter.ts` (порт + адаптер над `TokenBucket`, новые), `apps/server/src/app.ts`, `apps/server/src/actions.ts`, `apps/server/src/repo.ts` (удаляется после переноса маппинга и подтверждения координатора, что T1.6 закоммитил legacy-копию), `apps/server/test/{mine,base,commands,pacing,repo}.test.ts` (перевод на новый `AppContext`; сезонные, админские и auth-тесты — зоны T1.5/T1.4)
- **Что сделать:**
  1. Реализовать `PlayerService` (интерфейс из 2.4): `create`, `sync`, `act`, `mine`, `deposit`. Внутри — `settle` (включая выбор `autoScan: false` для `/api/autoscan` и `/api/radar`, как сейчас), `trackProgress`, `syncPendingDrill`, лимитер, генерация id/времени/rng из зависимостей. Тап-лимитер передаётся через порт `RateLimiter` (адаптер над существующим `TokenBucket` создаётся здесь же, in-memory). Никаких `ctx.db` в маршрутах.
  2. `mine`: перенести цикл из `/api/mine` без изменения поведения (валидация `taps`/`megaHits`/`veinTaps` → 400; 429 с `allowed`; мега-жила; жилы по `spot`; `rollMegaVein`; дневные счётчики; `trackProgress`).
  3. `deposit`: проверка окна `isDepositWindow`, определение победителя микросезона, `sendOre`, `potDelta` в `PlayerStore.update`, `trackProgress`, возврат `{ player, sent }`; broadcast делает маршрут через `ctx.hub` (не сервис), чтобы не тащить сокеты в домен.
  4. `app.ts`: `createApp(ctx: AppContext)` получает новый контекст; маршруты — тонкие async-обёртки; добавить `wrap(fn)` для Express 4, чтобы rejected promise попадал в error-middleware (иначе повисшие запросы/500 без JSON). Маппинг ошибок: `invalid` → 400 `{error:'invalid action'}`, `rate_limited` → 429, `not_found` → 401/404 по смыслу.
  5. `GET /api/state`, `GET /api/commands` вызывают `playerService.sync`; `/api/commands` возвращает `{player, commands, slots, serverTime}`.
  6. Перенести/адаптировать серверные тесты (`mine`, `base`, `commands`, `pacing`, `auth`, `season`, `admin`, `repo`): бывшие тесты `repo` заменяются тестами `PlayerService`/`PlayerStore`; тесты HTTP собирают приложение с in-memory адаптерами. Поведение и коды ответов сохраняются 1:1.
- **Приёмка:** все прежние сценарии HTTP-тестов проходят через `PlayerService` без изменения ожиданий; в `app.ts` нет прямых `load/save/ctx.db` для игрока; новый тест: `act` с `null` от apply возвращает 400 и сохраняет settle-состояние; новый тест: `/api/mine` при 429 отдаёт `allowed`.
- **Проверка:** `bun run test`; `bunx tsc -p apps/server/tsconfig.json --noEmit`.

#### T1.4 — Аутентификация, сессии, конфиг
- **Волна:** 1 · **Зависит от:** T1.3 · **Параллельно:** T1.5, T1.6, T1.8, T1.9
- **Роль:** worker (security-auth)
- **Владение файлами:** `apps/server/src/auth.ts`, `apps/server/src/config.ts`, `apps/server/src/persistence/session-store.ts`, `drizzle-session-store.ts`, `memory-session-store.ts` (новые), `apps/server/test/auth.test.ts`, `config.test.ts` (новый)
- **Что сделать:**
  1. `SessionStore`: `create(playerId, tokenHash, now)` (удаляет истёкшие при создании), `findPlayerId(tokenHash, now)`, `revoke(tokenHash)`. В `drizzle-session-store.ts` (таблица `sessions`) — только `sha256(token)` (hex); клиенту отдаётся сырой токен как сейчас. TTL — `SESSION_TTL_MS` (30 дней). Лимит сессий на игрока не вводим: `logins30d` в админке считает созданные сессии, жёсткий потолок исказил бы метрику.
  2. `config.ts`: `configFromEnv(env)` возвращает валидный конфиг или бросает ошибку со списком проблем: `NODE_ENV=production` требует `DATABASE_URL`, хотя бы один из `TG_BOT_TOKEN`/`VK_APP_SECRET`, целый `PORT`; `allowDevAuth = env.ALLOW_DEV_AUTH === '1' && env.NODE_ENV !== 'production'` (fail-closed в проде); `TRUST_PROXY`, `LOG_LEVEL`, `METRICS_TOKEN`, лимиты лимитера — с дефолтами. Старт при ошибке конфига — немедленный выход с понятным сообщением.
  3. Валидация payload `/api/auth` в `validation.ts`: типы полей (строки/фракция), `name` обрезается до 64 символов, `devUid` ≤ 128; мусор → 400 `{error:'bad request'}` вместо 500. Неверная подпись/таймаут — 401 как сейчас.
  4. Лимит `/api/auth`: 20 запросов/мин на IP через отдельный экземпляр `RateLimiter` (in-memory адаптер, ключ `auth:<ip>`; в T2.3 переключается на общий Postgres-бэкенд), при превышении 429. IP — `req.ip` (настройка `trust proxy` добавляется в T2.2).
  5. Тесты: токен в БД не равен клиентскому и не содержит его; истёкшая сессия → 401; просроченные сессии удаляются при создании новой; `NODE_ENV=production` + `ALLOW_DEV_AUTH=1` → dev-вход запрещён; production без секретов/URL не стартует; битые тела (включая `vkParams`/`initData` массивом) → 400, не 500.
- **Приёмка:** перечисленные тесты зелёные; в `apps/server/src` не осталось хранения сырого токена.
- **Проверка:** `bun run test -- apps/server/test/auth.test.ts apps/server/test/config.test.ts`; `bun run test`.

#### T1.5 — Сезон, фракции, ЧВ, админ-снапшот на новой схеме
- **Волна:** 1 · **Зависит от:** T1.1, T1.2 · **Параллельно:** T1.3, T1.4, T1.6, T1.8, T1.9
- **Роль:** worker (competition)
- **Владение файлами:** `apps/server/src/season.ts`, `apps/server/src/seasonTick.ts`, `apps/server/src/factions.ts`, `apps/server/src/chipwar.ts`, `apps/server/src/admin.ts`, `apps/server/src/persistence/competition-store.ts`, `drizzle-competition-store.ts`, `memory-competition-store.ts` (новые), `apps/server/test/season.test.ts`, `seasonTick.test.ts`, `admin.test.ts`
- **Что сделать:**
  1. Порт `CompetitionStore` + два адаптера. В Drizzle-адаптере (`drizzle-competition-store.ts`) `runChipWar(now)`: одна транзакция `db.transaction(async (tx) => …)` с ``await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('novus:chipwar'))`)``, внутри — вся текущая логика ЧВ (перенос котлов, `started_at`, `refreshDrill5`, запись `chipwars`, микросезоны и их закрытие). Повторный вызов в том же окне ничего не делает. `checkFinal(now)` — в отдельной транзакции с той же блокировкой, чтобы не гоняться с ЧВ.
  2. `ranking()`, `season()`, `microSeasonState(now)`, `gameInfo()` — через порт; `refreshDrill5` считает по колонке `players.drill`/`faction` (проекции из 2.3), а не по JSONB.
  3. `deposit`-пот обновляется в `PlayerStore.update` (см. T1.2/T1.3); `factions.addToPot` уходит.
  4. `admin.ts`: `/api/admin/game` и `/api/admin/snapshot` читают новую схему (проекции `players`, `sessions` для `logins30d`) через `CompetitionStore.snapshot(query)`; форму ответа не менять — добавить контрактный тест на точный набор и типы полей `AdminPlayerRow` (эталон — `apps/admin/server/upstream.ts`). Пагинация `limit/offset`, окно `since/until` и валидация параметров сохраняются.
  5. Тесты сезона перевести на memory-адаптер; добавить интеграционный тест (Postgres): два параллельных `runChipWar` в одном окне → ровно одна запись в `chipwars`, котёл перенесён один раз.
- **Приёмка:** все прежние тесты сезона/ЧВ/админки зелёные; новый конкурентный тест зелёный; ответ `/api/admin/snapshot` проходит контрактный тест.
- **Проверка:** `bun run test -- apps/server/test/season.test.ts apps/server/test/seasonTick.test.ts apps/server/test/admin.test.ts`; `TEST_DATABASE_URL=… bun run test:integration`.

#### T1.6 — Скрипт миграции SQLite → PostgreSQL
- **Волна:** 1 · **Зависит от:** T1.1, T1.2 · **Параллельно:** T1.5, T1.8, T1.9; с T1.3 — только после первого шага (копия `repo.ts` до его удаления)
- **Роль:** worker (migration)
- **Владение файлами:** `apps/server/scripts/migrate-sqlite-to-postgres.ts`, `apps/server/scripts/legacy/load-legacy-state.ts` (замороженная копия маппера из старого `repo.ts`), `apps/server/test/migration.pg.test.ts`, `apps/server/package.json` (better-sqlite3 в devDependencies)
- **Что сделать:**
  1. Первым шагом скопировать текущий `apps/server/src/repo.ts` в `apps/server/scripts/legacy/load-legacy-state.ts` (пока T1.3 не удалил оригинал) и закоммитить копию; дальше читать старую SQLite-базу только на чтение, для каждого игрока собрать `PlayerState` этой замороженной копией `load()`, проверить валидаторами и записать в PostgreSQL батчами по 500 в транзакции (идемпотентно: `ON CONFLICT (id) DO UPDATE` для players; для остальных таблиц — upsert/перезапись).
  2. Перенести `sessions` (`token_hash = sha256(старый_токен)`) — существующие сессии продолжают работать; `factions`, `season`, `chipwars`, `microseasons`, `microseason_gains`; сидировать три фракции.
  3. Флаги `--dry-run` (только подсчёт и отчёт) и `--source <path>`; в конце — отчёт: количество игроков/сессий/строк по таблицам, сверка контрольных сумм (кол-во, сумма `contribution`, выборочное глубокое сравнение 10 случайных `PlayerState`).
  4. Тест на синтетической legacy-БД (fixture создаётся в тесте по старой схеме): миграция проходит, повторный запуск идемпотентен, данные совпадают, токен сессии после миграции находится через `sha256`.
- **Приёмка:** тест зелёный с `TEST_DATABASE_URL`; dry-run не пишет в целевую БД.
- **Проверка:** `TEST_DATABASE_URL=… bun run test:integration`.

#### T1.7 — Тестовая инфраструктура и e2e под Postgres
- **Волна:** 1 · **Зависит от:** T1.3, T1.6 · **Параллельно:** T1.8, T1.9, T2.x (после завершения T1.3)
- **Роль:** worker (test-infra)
- **Владение файлами:** `apps/server/test/helpers/**` (новые), `apps/server/test/*.test.ts` (только доводка сборки приложения), `apps/server/test/e2e/smoke.mjs`, `vitest.config.ts`, `.github/workflows/ci.yml` (job integration)
- **Что сделать:**
  1. Хелперы: `buildTestApp()` (собирает `AppContext` с memory-адаптерами, управляемыми часами `now`, детерминированным `rng`, лимитером) и `withTestDb()` для Postgres-тестов (накат миграций на отдельную схему/базу, очистка между тестами).
  2. Убедиться, что все серверные HTTP-тесты используют хелпер и не открывают SQLite; `*.pg.test.ts` автоматически пропускаются без `TEST_DATABASE_URL`.
  3. `smoke.mjs`: сервер запускается с `DATABASE_URL=TEST_DATABASE_URL` (без `DB_PATH`), фикстура «квота выполнена, бур ждёт приёма» пишется через `pg` в `players.state` JSONB; путь к Chromium: `CHROMIUM_PATH` → автопоиск в кэше Playwright (Windows/Linux) → понятная ошибка; удалить зависимость e2e от старой SQLite-схемы.
  4. CI: job `integration` с сервисом Postgres прогоняет `test:integration` и `e2e` (если браузер ставится в job; допустимо оставить e2e отдельным ручным/ночным job с `workflow_dispatch`).
- **Приёмка:** `bun run test` зелёный без Postgres; CI с Postgres зелёный; e2e проходит локально на Windows при заданном `CHROMIUM_PATH`.
- **Проверка:** `bun run test`; `TEST_DATABASE_URL=… bun run test:integration`; `bun run build && bun run e2e`.

#### T1.8 — Клиент: устойчивость к сети, стаду и истёкшим сессиям
- **Волна:** 1 · **Зависит от:** T0.1 (контракт WS-сообщений) · **Параллельно:** T1.1–T1.7, T1.9
- **Роль:** worker (client)
- **Владение файлами:** `apps/client/src/live.ts`, `apps/client/src/main.ts`, `apps/client/src/api.ts`, `apps/client/src/seasonSync.ts` (новый), `apps/client/test/live.test.ts`, `seasonSync.test.ts` (новые)
- **Что сделать:**
  1. `live.ts`: переподключение с экспоненциальным backoff и джиттером (1 с → 2 → 4 … ≤ 30 с), сброс задержки после успешного `open`; сообщения типизировать; событие `novus:live` сохранить.
  2. `seasonSync.ts`: вынести обновление сезона из `main.ts` в тестируемый модуль: применяет `season`-payload из WS-сообщения `chipwar`, если он есть (без HTTP-запроса), иначе делает `GET /api/season`; при инициализации и по таймеру — с джиттером ±10 %, чтобы клиенты не синхронизировались; опрос состояния игрока (3 с) тоже с джиттером.
  3. `api.ts`/`main.ts`: при 401 от API — один автоматический повтор входа через платформу (`POST /api/auth` теми же данными) и повтор исходного запроса; если не вышло — экран ошибки входа как сейчас. 429/5xx на действия — не терять состояние, показать существующую ошибку (без новых экранов).
  4. Тесты: график backoff с инъекцией `random`/таймеров; применение WS-payload без вызова fetch; fallback на fetch; однократный re-auth на 401 (фейковый fetch).
- **Приёмка:** новые тесты зелёные; `bun run build` и e2e не сломаны; в `main.ts` не осталось фиксированного `setInterval(..., 3000)` без джиттера.
- **Проверка:** `bun run test -- apps/client`; `bun run build`.

#### T1.9 — Админ-дашборд: конфиг, таймауты, shutdown
- **Волна:** 1 · **Зависит от:** — · **Параллельно:** T1.1–T1.8
- **Роль:** worker (admin)
- **Владение файлами:** `apps/admin/server/config.ts`, `upstream.ts`, `index.ts`, `app.ts`, `apps/admin/test/config.test.ts`, `upstream.test.ts`, `app.test.ts`
- **Что сделать:**
  1. `configFromEnv`: `SYNC_INTERVAL_MS` — только конечное число ≥ 30 000 (иначе ошибка конфига с понятным текстом); `ADMIN_PORT` валидируется; пустые строки трактуются как «не задано».
  2. `upstream.ts`: таймаут запроса `AbortSignal.timeout(30_000)` (настраиваемый), ошибка таймаута маппится в понятный текст синхронизации.
  3. `index.ts`: флаг занятости цикла (не запускать новый `syncOnce`, пока идёт предыдущий); graceful shutdown по SIGTERM/SIGINT (остановить таймер, закрыть HTTP-сервер, `db.close()` с WAL checkpoint), таймаут принудительного выхода.
  4. `app.ts`: `GET /healthz` до Basic-гарда, возвращает `{ok:true}` без данных; остальное без изменений (Basic на всех маршрутах, 503 без пароля).
  5. Тесты на перечисленное.
- **Приёмка:** новые тесты зелёные; `bun run test -- apps/admin`; `bun run build:admin`.
- **Проверка:** `bun run test -- apps/admin`.

---

### Волна 2 — эксплуатационная готовность сервера

#### T2.1 — Сборка сервера, логи, health/ready/metrics, graceful shutdown
- **Волна:** 2 · **Зависит от:** T1.3, T1.4, T2.4 · **Блокирует:** T2.2 (общий `app.ts`/`index.ts`)
- **Роль:** worker (server-ops)
- **Владение файлами:** `apps/server/src/observability/logger.ts`, `metrics.ts`, `http.ts` (новые), `apps/server/src/index.ts`, `apps/server/src/app.ts` (только подключение middleware/эндпоинтов), `apps/server/package.json`, `apps/server/tsconfig.json`, `apps/server/test/observability.test.ts` (новый)
- **Что сделать:**
  1. `logger.ts`: pino (JSON, `LOG_LEVEL`, redact `req.headers.authorization`, `token`, `initData`, `vkParams`), `requestId` через `x-request-id` (генерировать при отсутствии), дочерний логгер в `res.locals`.
  2. `http.ts`: middleware запросов (метод, путь без query, статус, длительность, requestId, playerId если есть), `asyncHandler` (если ещё не введён в T1.3).
  3. `metrics.ts`: prom-client, `/metrics` за `Authorization: Bearer <ADMIN_API_TOKEN>` (или `METRICS_TOKEN`, если задан); метрики: `http_request_duration_seconds` (method, route, status), счётчик 429/5xx, `ws_clients`, `season_tick_errors_total`.
  4. `app.ts`: `GET /healthz` → `{status:'ok'}` (без авторизации, без БД); `GET /readyz` → проверка `SELECT 1` через store (503 при недоступности БД); обработчик ошибок логирует через logger (без стеков в ответе).
  5. `index.ts`: запуск через `createApp` + `createServer`; graceful shutdown по SIGTERM/SIGINT (перестать принимать соединения, вызвать `hub.close()` из T2.4, остановить сезонный интервал, `await client.close()` из фабрики T1.1 (`pool.end()`), выход; принудительный таймаут 10 с); обработка `server.on('error')`, `unhandledRejection`, `uncaughtException` (лог + корректный выход). В сезонный тик подключить `buildSeasonBroadcast` из T2.4; интерфейс `Hub` в `app.ts` дополняется `close(): void`.
  6. `build:server`: esbuild-бандл `apps/server/src/index.ts` → `apps/server/dist/index.js` (`--platform=node --format=esm --packages=external`), `start:prod` = `node apps/server/dist/index.js`; убедиться, что путь к `apps/client/dist` находится из `dist`, а миграции (`apps/server/drizzle/**`) накатываются отдельным шагом `db:deploy` до старта приложения (тест/ручная проверка).
  7. Сезонный тик: интервальный guard от наложения (`tickInFlight`), ошибки пишутся в лог и счётчик.
- **Приёмка:** тесты healthz/readyz/metrics (включая 401 без токена), тест graceful shutdown (интервал очищается, сервер закрывается); `bun run build:server && bun run start:prod` поднимает сервер и отвечает на `/healthz`.
- **Проверка:** `bun run test -- apps/server/test/observability.test.ts`; `bun run build:server`; ручной запуск `start:prod` с локальным Postgres.

#### T2.2 — HTTP-обвязка: статика, безопасность, сжатие, 404
- **Волна:** 2 · **Зависит от:** T2.1
- **Роль:** worker (server-ops)
- **Владение файлами:** `apps/server/src/app.ts`, `apps/server/src/index.ts`, `apps/server/src/http/static.ts` (новый), `apps/server/package.json`, `apps/server/test/http.test.ts`
- **Что сделать:**
  1. `createApp(ctx, { staticDir? })`: подключить статику клиента **до** error-middleware; SPA-fallback только для GET не-`/api`-`/ws` путей на `index.html`; для неизвестных `/api/*` — `404 {error:'not found'}` JSON.
  2. `helmet` с CSP под single-file клиент: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'self' https://*.vk.com https://web.telegram.org` (уточнить при e2e в Telegram/VK; задокументировать); остальные заголовки helmet по умолчанию. Включить `app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 0))`.
  3. `compression` для ответов > 1 КБ; `Cache-Control: no-cache` + ETag для `index.html` (пересобирается без смены имени), для `/api` — `no-store`.
  4. Тесты: `/api/nope` → JSON 404; `GET /` с `dist` отдаёт HTML с заголовками безопасности и `Content-Encoding: gzip` при `Accept-Encoding`; ошибка в маршруте → JSON 500 от error-middleware (не HTML); статика не перехватывает `/api`.
- **Приёмка:** тесты зелёные; e2e-смоук с CSP проходит (при необходимости поправить connect-src/script-src).
- **Проверка:** `bun run test -- apps/server/test/http.test.ts`; `bun run build && bun run e2e`.

#### T2.3 — Лимитер: порт, Postgres-адаптер, лимиты на действия и auth
- **Волна:** 2 · **Зависит от:** T2.2 · **Параллельно:** T2.4
- **Роль:** worker (server-ops)
- **Владение файлами:** `apps/server/src/limiter.ts`, `apps/server/src/persistence/rate-limiter.ts`, `postgres-rate-limiter.ts`, `memory-rate-limiter.ts` (новые), `apps/server/src/app.ts`, `apps/server/test/limiter.test.ts`, `rate-limiter.pg.test.ts`
- **Что сделать:**
  1. Порт `RateLimiter { take(key, requested, now): Promise<number> }` (интерфейс из 2.4); существующий `TokenBucket` становится in-memory адаптером (поведение 1:1, тесты сохранить).
  2. Postgres-адаптер: таблица `rate_buckets`; `take` — короткая транзакция с блокировкой строки (upsert + `FOR UPDATE`), расчёт пополнения и списания как в `TokenBucket`; периодическая чистка старых ключей. Выбор адаптера — env `RATE_LIMITER=memory|postgres` (дефолт: `postgres` в production, `memory` иначе).
  3. Middleware общих лимитов: мутирующие `/api/*` кроме `/api/mine` — 30 запросов/10 с на игрока; `/api/auth` — 20/мин на IP (тот же ключ, что в T1.4, но теперь через общий бэкенд); `/api/admin/snapshot` — 10/мин на токен; `/api/mine` — существующий лимит 20 тапов/с (через порт). Константы — в конфиге/константах с дефолтами; ответ 429 — `{error:'rate limit', allowed?}` (сохранить поле `allowed` для `/api/mine`).
  4. Тесты: `TokenBucket` как раньше; Postgres-адаптер (конкурентный тест: два параллельных `take` не превышают лимит); middleware отдаёт 429; `/api/mine` сохраняет контракт.
- **Приёмка:** `bun run test` и интеграционные тесты зелёные; клиентский `store.ts` корректно обрабатывает `allowed` (проверить тестом store).
- **Проверка:** `bun run test -- apps/server/test/limiter.test.ts apps/server/test/rate-limiter.pg.test.ts apps/client/test/store.test.ts`.

#### T2.4 — WebSocket: heartbeat, backpressure, дебаунс, сезон в рассылке
- **Волна:** 1–2 · **Зависит от:** T1.5 · **Блокирует:** T2.1 (проводка в `index.ts`) · **Параллельно:** T1.3, T1.4, T1.6–T1.9
- **Роль:** worker (realtime)
- **Владение файлами:** `apps/server/src/ws.ts`, `apps/server/src/seasonTick.ts`, `apps/server/test/ws.test.ts`, `seasonTick.test.ts` (только эти файлы; `app.ts`/`index.ts` не трогает — проводку делает T2.1)
- **Что сделать:**
  1. `ws.ts`: `ping/pong` каждые 30 с, сокет без `pong` за 2 интервала — `terminate()`; `maxPayload: 4096`; лимит соединений с одного IP (20, с учётом `trust proxy`); при `socket.bufferedAmount > 1_000_000` пропускать рассылку (или закрывать медленный сокет); Hub возвращает `close(): void` (закрыть все сокеты и таймеры heartbeat) — вызов добавит T2.1.
  2. Дебаунс фракций: `broadcast({type:'faction', …})` накапливает последнее значение на фракцию и отправляет не чаще раза в 1 с (trailing), не создавая таймер на каждое сообщение.
  3. `chipwar`-рассылка: экспортировать из `seasonTick.ts` функцию сборки сообщения `buildSeasonBroadcast(competition, now)` — полный снимок сезона в форме `GET /api/season` (`season`, `ranking`, `nextChipWarAt`, `depositOpen`, `microSeason`, `serverTime`) плюс `microSeason` закрытого микросезона как сейчас; T2.1 подключает её в `index.ts`. Клиент T1.8 уже умеет применять `season`-payload без HTTP.
  4. Тесты: heartbeat закрывает мёртвый сокет (фейковые таймеры/реальный ws-клиент); дебаунс отправляет одно сообщение на серию; сообщение `chipwar` содержит поля формы `/api/season` (контрактный тест с клиентским `LiveMessage`).
- **Приёмка:** тесты зелёные; e2e не ломается; после сдачи руды нет шквала рассылок.
- **Проверка:** `bun run test -- apps/server/test/ws.test.ts apps/server/test/seasonTick.test.ts`.

---

### Волна 3 — нагрузка, безопасность, релиз

#### T3.1 — Нагрузочный тест на профиль 3 000 игроков
- **Волна:** 3 · **Зависит от:** T1.7, T2.1–T2.4 · **Параллельно:** T3.2
- **Роль:** worker (perf)
- **Владение файлами:** `scripts/load/run.mjs`, `scripts/load/scenario.mjs`, `scripts/load/README.md` (новые), `docs/runbook/load-report.md` (новый)
- **Что сделать:**
  1. Скрипт на Node (встроенные `fetch`/`WebSocket`, без новых тяжёлых зависимостей) или k6 — запуск одной командой против стенда `BASE_URL`: сид 3 000 игроков, 600 виртуальных пользователей: 60 % опрашивают `GET /api/state` раз в 3 с, 30 % шлют `POST /api/mine` пачками по 10–20 тапов раз в секунду, 10 % делают случайные действия; 1 500 WS-подключений; отдельный сценарий сдачи руды: запуск в UTC-окно сдачи (14:00–17:00) или на тестовом стенде с `NODE_ENV=staging` и тестовым env переопределения часов (в production такой env игнорируется).
  2. Снимать p50/p95/p99 по маршрутам, RPS, error rate, 429, CPU/память процесса, активные соединения Postgres (`pg_stat_activity`), размер БД; зафиксировать SLO из T0.1.
  3. Отчёт `docs/runbook/load-report.md`: конфигурация стенда, сценарии, результаты, узкие места, вывод «проходит/не проходит» по SLO.
- **Приёмка:** отчёт с воспроизводимыми командами и числами; при провале SLO — заведены конкретные задачи-исправления в план.
- **Проверка:** прогон скрипта на стенде; ревью отчёта.

#### T3.2 — Безопасность и негативные тесты
- **Волна:** 3 · **Зависит от:** T1.4, T1.7, T2.2, T2.3 · **Параллельно:** T3.1
- **Роль:** worker (security) + verifier
- **Владение файлами:** `apps/server/test/security.test.ts`, `apps/server/test/security.pg.test.ts` (новые), `docs/runbook/security-review.md` (новый)
- **Что сделать:**
  1. Автотесты: поддельная подпись Telegram/VK → 401; просроченный `auth_date`/`vk_ts` → 401; `platform:'dev'` при `NODE_ENV=production` → 401 даже с `ALLOW_DEV_AUTH=1`; токен сессии не хранится в БД в открытом виде; истёкшая сессия → 401; `/api/auth` лимит; `/api/mine` поддельные `veinTaps`/`megaHits` (отрицательные, дробные, вне узлов, сумма ≠ taps) → 400; `/api/teleport/send` вне окна → 403; действия с чужими id приказов/усилителей → 400 и состояние не меняется; админ-эндпоинты без/с неверным токеном → 401/503; `/metrics` без токена → 401.
  2. Фаззинг тел: для каждого POST-маршрута набор мусорных тел (`null`, массив, строка, числа, строки в пределах 64 КБ) → только 400/401/403/429, никогда 500 и никогда HTML.
  3. Проверить: секреты не попадают в логи (тест логгера с redact), `x-powered-by` скрыт, CSP/заголовки на месте, имена env-переменных не встречаются в собранном клиентском `apps/client/dist/index.html`.
  4. `security-review.md`: чек-лист по фактам, остаточные риски (CSP `unsafe-inline` из-за single-file, отсутствие rate limit на уровне LB), рекомендации.
- **Приёмка:** все тесты зелёные; ни один негативный кейс не даёт 500; отчёт закрыт.
- **Проверка:** `bun run test -- apps/server/test/security.test.ts`; `TEST_DATABASE_URL=… bun run test:integration`.

#### T3.3 — Runbook прода и чек-лист релиза
- **Волна:** 3 · **Зависит от:** T3.1, T3.2 · **Параллельно:** T3.5
- **Роль:** worker (docs/ops)
- **Владение файлами:** `docs/runbook/production.md` (новый), `docs/runbook/backup-restore.md` (новый), `README.md`, `.env.example`
- **Что сделать:**
  1. `production.md`: схема топологии (1 инстанс + Postgres + TLS-прокси), матрица env (обязательные/опциональные/дефолты, что происходит при отсутствии), порядок релиза: бэкап → миграции (`db:deploy`) → `build`/`build:admin`/`build:server` → рестарт → проверки `/healthz`, `/readyz`, `/api/season`, e2e-смоук; порядок отката (предыдущий артефакт; откат миграций — через restore, поэтому схема расширяемая); где лежат секреты.
  2. `backup-restore.md`: ежедневный `pg_dump -Fc` + хранение 14 дней и WAL-архив для PITR на своём сервере, команды восстановления, учебное восстановление на стенд, проверка контрольных сумм.
  3. Алерты: 5xx > 1 % за 5 мин, p95 `/api/mine` > 300 мс за 5 мин, ошибки сезонного тика > 0, недоступность `/readyz` 1 мин, диск > 80 %, `pg_stat_activity` > 80 % пула.
  4. README: актуализировать стек (PostgreSQL 16, Drizzle ORM), команды (`db:generate`, `db:migrate`, `db:deploy`), env; убрать «база — один файл SQLite» и устаревшие упоминания `DB_PATH`.
- **Приёмка:** runbook проверяет второй человек (verifier) строго по шагам на тестовом окружении; каждая команда существует и работает; нет формулировок «настроить по вкусу».
- **Проверка:** ревью документа + dry-run шагов на staging.

#### T3.4 — Приёмочный прогон релиз-кандидата
- **Волна:** 3 · **Зависит от:** T3.3 · **Роль:** verifier
- **Владение файлами:** `docs/runbook/release-report.md` (новый, отчёт)
- **Что сделать:**
  1. На чистом окружении (staging): поднять Postgres, накатить миграции с нуля; собрать все три приложения; запустить собранный сервер (`node dist/index.js`, `NODE_ENV=production`, секреты-заглушки платформ); пройти сценарии: вход через dev-режим на staging (`NODE_ENV=staging`), тапы, действия, сдача руды, сезонный тик (ускоренный тик в тесте), админ-дашборд синхронизируется и показывает игроков, e2e-смоук на собранном клиенте.
  2. Проверить миграцию данных T1.6 на копии текущей базы (или репрезентативной синтетике), замерить длительность окна.
  3. Зафиксировать отчёт: что проверено, результаты команд, отклонения, итог GO/NO-GO.
- **Приёмка:** отчёт с фактами и командами; все пункты чек-листа раздела 6 — PASS или явный блокер.
- **Проверка:** отчёт ревьюит архитектор.

#### T3.5 — Репетиция миграции данных и восстановления
- **Волна:** 3 · **Зависит от:** T1.6 · **Параллельно:** T3.3
- **Роль:** worker (migration)
- **Владение файлами:** `docs/runbook/migration-rehearsal.md` (новый), `scripts/verify-migration.ts` (новый)
- **Что сделать:**
  1. Снять копию SQLite-базы (или сгенерировать репрезентативную: 3 000 игроков с разными состояниями, включая legacy-колонки) и прогнать T1.6 с `--dry-run` и реальным прогоном; замерить длительность, размер БД после миграции.
  2. Выборочно (100 игроков) сравнить поведение: `GET /api/state` до миграции (старый сервер на копии) и после (новый сервер на Postgres) — состояние должно совпадать с точностью до `serverTime` и зависящих от часов полей; сессии из старой базы продолжают работать.
  3. Восстановление: `pg_dump` → удалить БД → восстановить → `/readyz` и чтение игроков работают; записать время восстановления.
- **Приёмка:** отчёт с числами и подтверждённым совпадением состояний; скрипт проверки лежит в репозитории.
- **Проверка:** вывод `scripts/verify-migration.ts`; ревью отчёта.

---

## 5. Риски и точки решения

| Риск | Вероятность/влияние | Митигация |
|---|---|---|
| API Drizzle на установленной версии отличается от ожидаемого (`.for('update')`, типизация `jsonb().$type`, программный `migrate`) | низкая / среднее | Пины версий в `apps/server/package.json`, проверка API в T0.1 на реальных пакетах, запасной путь — ``tx.execute(sql`…`)`` для `FOR UPDATE`; контрактные тесты адаптера (T1.2, T1.5) ловят проблему до интеграции. |
| Ошибки конкурентности (двойное списание, потерянные обновления) при переходе на async | средняя / высокое | Блокировка строки в `PlayerStore.update`, пот в той же транзакции, конкурентные интеграционные тесты (T1.2, T1.5), запрет обходить `PlayerService` из маршрутов. |
| Регрессия правил игры при рефакторинге маршрутов | средняя / высокое | Поведенческие тесты HTTP сохраняются 1:1 (T1.3), parity-проверка миграции состояний (T3.5), `shared` не трогаем. |
| Старый SQLite-код остаётся «второй правдой» после миграции | средняя / среднее | `repo.ts` удаляется в T1.3 после переноса; legacy-маппер живёт только в скрипте миграции; после релиза — удалить `better-sqlite3` из зависимостей сервера. |
| CSP ломает Telegram/VK WebApp | средняя / среднее | Политика составляется в T2.2 и проверяется e2e; при проблемах — точечное ослабление `frame-ancestors`/`connect-src` с комментарием, а не отказ от остальных заголовков. |
| Нагрузочный профиль на 3k не подтверждён цифрами | средняя / высокое | T3.1 — обязательный гейт до релиза; при провале SLO — отдельные задачи на исправление, релиз не подписывается. |
| Self-hosted PostgreSQL: бэкапы/PITR, обновления, безопасность, потеря данных, нет опыта эксплуатации | средняя / высокое | Runbook (T3.3) с `pg_dump -Fc` + WAL-архивированием и готовыми командами, репетиция восстановления (T3.5), порт БД закрыт снаружи, алерты на диск/доступность, health/ready/metrics (T2.1). |
| Расползание объёма: параллельные агенты правят одни файлы | средняя / среднее | Таблица владения (3.4), ревью координатором до старта волны, последовательное выполнение критической линии. |

**Решение зафиксировано (25.12.2026):** self-hosted PostgreSQL 16 + Drizzle ORM. Открытых Decision Gate по хранилищу нет; T0.1 замораживает контракты модулей и проверяет API установленных версий Drizzle.

## 6. Чек-лист готовности к релизу (go/no-go)

- [ ] `bun run typecheck`, `bun run test`, `bun run test:integration`, `bun run build`, `bun run build:admin`, `bun run build:server` — зелёные в CI.
- [ ] Схема БД разворачивается `db:deploy` с нуля и на существующую базу; миграция SQLite → Postgres отрепетирована, данные сверены, сессии сохранены.
- [ ] В игровом сервере нет `better-sqlite3` и `repo.ts`; маршруты ходят только через `PlayerService`.
- [ ] Конкурентные тесты (игрок, котёл, ЧВ, лимитер) зелёные на Postgres.
- [ ] `NODE_ENV=production` без секретов/URL не стартует; dev-auth в production невозможен; токены сессий хешируются; лимиты на auth/actions/mine работают.
- [ ] `/healthz`, `/readyz`, `/metrics` отвечают; логи структурированные, без секретов; graceful shutdown проверен.
- [ ] HTTP: JSON 404 на `/api/*`, CSP и `Cache-Control` на месте, gzip работает, e2e на собранном клиенте проходит.
- [ ] WS: heartbeat, backpressure, дебаунс фракций, сезон в сообщении; клиент реконнектится с backoff и не устраивает herd на `/api/season`.
- [ ] Нагрузочный тест 3 000 игроков / 600 одновременных / 1 500 WS: SLO выполнены, отчёт с числами приложен.
- [ ] Runbook прода, backup/restore, восстановление из бэкапа проверено практически; алерты настроены.
- [ ] Security-ревью и негативные тесты закрыты; остаточные риски перечислены и приняты.
- [ ] Админ-дашборд синхронизируется с новым сервером, контракт `/api/admin/*` не изменён.
