# ADR 2026-12-25: хранилище «Новус-9» — self-hosted PostgreSQL 16 + Drizzle ORM

- **Статус:** принято 25.12.2026; API установленных версий проверены, контракты заморожены.
- **Область:** хранилище игрового сервера (distributed data layer), контракты модулей, топология, SLO на старт, план миграции данных SQLite → PostgreSQL.
- **Волны:** документ закрывает T0.1 и фиксирует фактические контракты после реализации T0.3 и T1.1–T1.7. Задачи T1.8 (клиент), T1.9 (админ-дашборд) и волны 2–3 в объём этого этапа не входят; для них ADR задаёт ограничения (общие порты и точки расширения).

## 1. Контекст

Аудит на коммите `f7717f1` (план `docs/superpowers/plans/2026-12-25-production-readiness.md`) показал, что узкое место прода — не игровые правила, а слой хранения и эксплуатации:

- `load()` делал 8 SELECT, а `save()` — UPDATE `players` и DELETE+INSERT по 7 дочерним таблицам на каждый запрос, включая `GET /api/state` (опрос каждые 3 с).
- Конкурентность держалась на синхронном `better-sqlite3`; чтение-изменение-запись шло без блокировки строки, `save()` — безусловный UPDATE; два инстанса могли потерять обновление или дважды провести ЧВ.
- Схема эволюционировала через `CREATE TABLE IF NOT EXISTS` и ручные `ALTER TABLE` по `pragma table_info` на каждом старте; отката и версии схемы не было.
- Сессии хранились в открытом виде, лимит на `/api/auth` отсутствовал, `allowDevAuth` был fail-open при незаданном `NODE_ENV`.

Нагрузочный профиль на старт: 3 000 DAU, пик 300–600 RPS, 300–600 строковых UPDATE/с, размер `PlayerState` ~2–6 КБ JSON, объём данных игроков ~20–40 МБ. Один инстанс приложения (2 vCPU, 2–4 ГБ) + PostgreSQL (1–2 vCPU, 2–4 ГБ, пул 10–20 соединений) покрывает старт и рост до ~10k игроков.

## 2. Решение

**СУБД:** PostgreSQL 16 на своём сервере (self-hosted), контейнер `postgres:16-alpine` локально и в CI.

**ORM и драйвер:** Drizzle ORM — `drizzle-orm`, `pg`, `drizzle-kit`, типы `@types/pg`@.

Закреплённые версии (проверены в `apps/server/package.json` и установленных пакетах):

| Пакет | Диапазон в package.json | Установлено |
|---|---|---|
| `drizzle-orm` | `^0.45.4` | 0.45.4 |
| `pg` | `^8.23.1` | 8.23.1 |
| `drizzle-kit` (dev) | `^0.31.11` | 0.31.11 |
| `@types/pg` (dev) | `^8.23.1` | 8.23.1 |
| `better-sqlite3` (dev) | `^11.7.0` | 11.10.0 — только скрипт миграции и его тест, в рантайме сервера не используется |

**Модель данных:** всё игровое состояние хранится одной JSONB-строкой `players.state` и меняется атомарно в короткой транзакции с `SELECT … FOR UPDATE`; плоские проекции в `players` пересчитываются адаптером в том же UPDATE; для соревновательных данных и ЧВ — отдельные таблицы под транзакционной advisory-блокировкой; сессии — только как `sha256(token)` hex.

**Главное условие:** форма старого `save()` (delete+insert дочерних таблиц) не переносится. 14 таблиц SQLite заменены 8 таблицами PostgreSQL.

### 2.1 Отклонённые альтернативы

| Вариант | Плюсы | Причины отклонения | Вердикт |
|---|---|---|---|
| SQLite в проде | Ноль инфраструктуры | Один писатель, нет горизонтального масштабирования, ручные миграции, бэкап WAL «на месте» без PITR | Отклонено |
| PostgreSQL + Prisma | Typed-client, миграции | В query API нет `SELECT … FOR UPDATE` (нужен `$queryRaw`); `Prisma.JsonValue` требует ручного маппера; движок и генерация клиента в деплое | Отклонено |
| MongoDB | Гибкая схема | Нет транзакций в выбранном слое/миграций, схема не описывает динамический `PlayerState`, нет причин уходить от реляционной целостности | Отклонено |
| Supabase (managed Postgres) | Хостинг из коробки | Managed-хостинг: меньше контроля над бэкапами, сетью и стоимостью; выбран свой сервер | Отклонено |
| PostgreSQL + Kysely / сырой `pg` | Полный контроль | Больше ручного кода и собственных миграций; Drizzle покрывает все нужные API | Запасной вариант, не понадобился |
| PGlite | Лёгкий тестовый двойник | Не установлен и не используется: PG-тесты идут на реальном PostgreSQL, HTTP-тесты — на in-memory адаптерах | Опционально на будущее, не прод-СУБД |

## 3. Проверенные API установленных версий

Все перечисленные API проверены на реально установленных пакетах (typecheck + интеграционные тесты на `postgres:16-alpine`):

| API | Где применено | Чем подтверждено |
|---|---|---|
| `jsonb('state').$type<PlayerState>()` | `persistence/db/schema.ts` (`players.state`, `mined_by_level`, `stock_by_level`, `weapons`) | `bun run typecheck`; JSONB round-trip в `player-store.pg.test.ts` и `migration.pg.test.ts` |
| `tx.select().from(players).where(eq(players.id, playerId)).for('update')` | `drizzle-player-store.ts`, метод `update()` | Конкурентный тест `player-store.pg.test.ts`: два параллельных `update` одного игрока дают `version = 3` и оба изменения состояния |
| `db.transaction(async (tx) => …)` + откат при ошибке | `drizzle-player-store.ts`, `drizzle-session-store.ts`, `drizzle-competition-store.ts`, скрипт миграции | Тест с триггером, роняющим `UPDATE factions`: запись игрока и `potDelta` откатываются вместе, `version` не меняется |
| `tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('novus:chipwar'))`)` | `drizzle-competition-store.ts`, `runExclusive()` | `competition.pg.test.ts`: два параллельных `runChipWar` в одном окне → одна строка в `chipwars`, котёл перенесён один раз |
| `migrate(db, { migrationsFolder })` из `drizzle-orm/node-postgres/migrator` | `scripts/db-deploy.ts`, `test/helpers/pg.ts` | `schema.pg.test.ts`: накат на пустую БД, повторный накат идемпотентен (`drizzle.__drizzle_migrations`), все таблицы/индексы/ограничения на месте |
| `new pg.Pool({ connectionString, max, connectionTimeoutMillis, idleTimeoutMillis })` и `pool.end()` | `persistence/db/client.ts`, `createDb(url, { poolSize, connectionTimeoutMs })` | `schema.pg.test.ts`: `SELECT 1` проходит, после `close()` в `pg_stat_activity` нет висящих соединений |
| `drizzle-kit generate` и `drizzle-kit generate --custom --name=seed_factions` | `drizzle.config.ts`, `apps/server/drizzle/0000_init.sql`, `0001_seed_factions.sql` | Миграции применяются `db:deploy`; seed фракций идемпотентен (`ON CONFLICT DO NOTHING`) |
| `bigserial('id', { mode: 'number' })`, `check('season_single_row', sql`…`)`, `unique('players_platform_uid_unique')`, `primaryKey({ columns })` | `schema.ts` | `schema.pg.test.ts` проверяет имена ограничений и индексов |
| `onConflictDoNothing()`, `onConflictDoUpdate({ target, set: { … sql`excluded.col` } })` | адаптеры, скрипт миграции | Контрактные PG-тесты и `migration.pg.test.ts` (повторный запуск идемпотентен) |

Запасной путь для блокировки строки (`tx.execute(sql`SELECT … FOR UPDATE`)`) не понадобился: типизированный `.for('update')` работает.

## 4. Модель данных PostgreSQL

Актуальная DDL создаётся миграциями `apps/server/drizzle/0000_init.sql` и `0001_seed_factions.sql` и соответствует `apps/server/src/persistence/db/schema.ts`:

`@sql
CREATE TABLE players (
  id              uuid PRIMARY KEY,
  platform        text NOT NULL,          -- 'tg' | 'vk' | 'dev'
  platform_uid    text NOT NULL,
  name            text NOT NULL,
  faction         text NOT NULL,
  state           jsonb NOT NULL,         -- PlayerState целиком (источник истины)
  version         bigint NOT NULL DEFAULT 1,
  created_at      bigint NOT NULL,        -- миллисекунды эпохи
  updated_at      bigint NOT NULL,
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
  CONSTRAINT players_platform_uid_unique UNIQUE (platform, platform_uid)
);
CREATE INDEX idx_players_faction_drill ON players (faction, drill);
CREATE INDEX idx_players_last_active ON players (last_active_at);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,            -- sha256(hex) токена клиента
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
  id smallint PRIMARY KEY,
  state text NOT NULL,
  created_at bigint NOT NULL,
  started_at bigint,
  ended_at bigint,
  CONSTRAINT season_single_row CHECK (id = 1)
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

CREATE TABLE rate_buckets (
  key text PRIMARY KEY,
  tokens double precision NOT NULL,
  updated_at bigint NOT NULL
);
`@

**Проекции** (`persistence/projections.ts`, `stateToProjections(state)`) пересчитываются при каждой записи:

- плоские поля из `state`: `lastActiveAt = energyAt`, `drill`, `pendingDrill`, `radar`, `processorAuto/Smelt`, `storage/reactor/comm/teleport`, `contribution`, `processed`, `deposited`, дневные счётчики, `enhancerCount/Power`;
- карты `minedByLevel` / `stockByLevel` содержат только ненулевые уровни (нулевые уровни не попадают), `rareMined` считается отдельно, `totalMined` / `totalStock` — сумма по всем ключам;
- `weapons` копируется массивом (без алиасинга исходного состояния).

## 5. Замороженные контракты модулей

Сигнатуры ниже — закон для задач волн 1–2. Субагент не меняет их без нового ADR.

### 5.1 PlayerStore (`persistence/player-store.ts`)

`@ts
export type Platform = 'tg' | 'vk' | 'dev';

export interface StoredPlayer {
  id: string;
  platform: Platform;
  platformUid: string;
  name: string;
  faction: FactionId;
  state: PlayerState;
  version: number;
  createdAt: number;
}

export interface PlayerDecision<T> {
  /** Новое состояние; null — не писать (изменений нет). */
  state: PlayerState | null;
  data: T;
  /** Атомарное изменение котла в той же транзакции. */
  potDelta?: { faction: FactionId; units: number };
}

export interface CreatePlayerInput {
  id: string;
  platform: Platform;
  platformUid: string;
  name: string;
  faction: FactionId;
  state: PlayerState;
}

export interface PlayerStore {
  create(input: CreatePlayerInput, now: number): Promise<void>;
  findId(platform: Platform, platformUid: string): Promise<string | null>;
  update<T>(
    playerId: string,
    decide: (current: StoredPlayer) => PlayerDecision<T>
  ): Promise<{ player: PlayerState; data: T } | null>;
  read(playerId: string): Promise<StoredPlayer | null>;
}
`@

**Контракт `update()` (заморожен):**

1. Возвращает `null` **только** если игрока нет (включая невалидный UUID — без обращения к БД в PG-адаптере).
2. При `decision.state === null` UPDATE не выполняется, `version` не растёт, но возвращается `{ player: текущее состояние, data }`.
3. `decide` вызывается синхронно под блокировкой строки (`SELECT … FOR UPDATE`); внутри него нельзя ждать сеть/таймеры.
4. `state`, проекции, `name`, `version + 1` и `updatedAt` пишутся одним UPDATE; `potDelta` меняет `factions.pot` в той же транзакции (откат при ошибке затрагивает обе записи).
5. Нормализация `state` при чтении (`mapping.ts`): `normalizePlayerState` чинит отсутствующие/битые поля в стиле старого `parseStored`, не-объект даёт `CorruptedPlayerStateError` с id игрока.
6. Два адаптера: `drizzle-player-store.ts` (prod) и `memory-player-store.ts` (тесты; `structuredClone` на входе/выходе, без алиасинга).

### 5.2 PlayerService (`game/player-service.ts`)

`@ts
export type PlayerOpResult<T = undefined> =
  | { ok: true; player: PlayerState; data: T }
  | { ok: false; error: 'invalid' | 'not_found' | 'rate_limited'; allowed?: number };

export type PlayerAction<T = undefined> = (
  state: PlayerState,
  now: number
) => { state: PlayerState; data?: T } | PlayerState | null;

export interface MineInput {
  taps?: unknown;
  megaHits?: unknown;
  veinTaps?: unknown;
}

export type MineResult =
  | { ok: true; player: PlayerState; drops: TapDrop[]; accepted: number }
  | { ok: false; error: 'invalid' | 'not_found' }
  | { ok: false; error: 'rate_limited'; allowed: number };

export type DepositResult =
  | { ok: true; player: PlayerState; sent: number; pot: number }
  | { ok: false; error: 'invalid' | 'not_found' };

export interface PlayerService {
  create(
    input: { id: string; platform: Platform; platformUid: string; name: string; faction: FactionId },
    now: number
  ): Promise<PlayerState>;
  /** settle + сохранить; используется GET /api/state и GET /api/commands. */
  sync(playerId: string, now: number, options?: SettleOptions): Promise<PlayerState>;
  /** settle → apply → trackProgress → syncPendingDrill → save; null от apply = 400 с сохранением settle. */
  act<T = undefined>(
    playerId: string,
    now: number,
    apply: PlayerAction<T>,
    options?: SettleOptions
  ): Promise<PlayerOpResult<T>>;
  /** POST /api/mine: валидация пачки, лимитер, мега-жила, жилы, прогресс приказов. */
  mine(playerId: string, input: MineInput, now: number): Promise<MineResult>;
  /** POST /api/teleport/send: сдача руды + котёл в одной транзакции PlayerStore.update. */
  deposit(playerId: string, amount: number, now: number): Promise<DepositResult>;
}

export interface PlayerServiceDeps {
  store: PlayerStore;
  limiter: RateLimiter;
  competition: Pick<CompetitionService, 'microSeasonState' | 'factions'>;
  rng: Rng;
  newId: () => string;
}
`@

**Поведенческие инварианты:**

- `act()`: `apply === null` → 400 `invalid`, при этом settle-состояние сохраняется; `trackProgress` и `syncPendingDrill` считают прирост от состояния до действия.
- `mine()`: лимитер `limiter.take(playerId, requested, now)` вызывается **до** транзакции; при `allowed < requested` возвращается `rate_limited` с `allowed`, а settle-состояние в этой же транзакции сохраняется (429 на `/api/mine` не теряет settle и отдаёт `allowed`).
- `deposit()`: проверка окна сдачи (`isDepositWindow`), учёт победителя микросезона, `sendOre`, `potDelta` и `trackProgress` в одной транзакции `PlayerStore.update`; broadcast фракции делает маршрут через `ctx.hub`, не сервис.
- `sync()` при отсутствии игрока бросает `PlayerNotFoundError` (error-middleware отдаёт 401); `act/mine/deposit` возвращают `not_found` (маршрут отдаёт 401).
- `create()` создаёт `PlayerState` через `createPlayerState` и пишет через `PlayerStore.create`.

### 5.3 CompetitionStore и CompetitionService (`persistence/competition-store.ts`, `game/competition-service.ts`)

`@ts
export interface SnapshotQuery {
  since?: number;
  until: number;
  limit: number;
  offset: number;
  now: number;
}

export interface SnapshotResult {
  total: number;
  players: AdminPlayerRow[];
}

export interface CompetitionTx {
  readSeason(): Promise<SeasonRow>;
  readFactions(): Promise<FactionRow[]>;
  readMicroSeason(idx: number): Promise<MicroSeasonInfo>;
  lastChipWarAt(): Promise<number | null>;
  applyChipWar(now: number): Promise<void>;
  refreshDrill5(): Promise<void>;
  insertChipWar(now: number): Promise<void>;
  ensureMicroSeason(idx: number, startedAt: number): Promise<void>;
  addMicroSeasonGain(idx: number, faction: FactionId, gain: number): Promise<void>;
  closeMicroSeason(idx: number, closedAt: number, winner: FactionId): Promise<void>;
  drill5Counts(): Promise<Record<FactionId, number>>;
  closeSeason(now: number): Promise<void>;
}

export interface CompetitionStore {
  ensureSeason(now: number): Promise<void>;
  readSeason(): Promise<SeasonRow>;
  readFactions(): Promise<FactionRow[]>;
  readMicroSeason(idx: number): Promise<MicroSeasonInfo>;
  lastClosedMicroSeason(): Promise<MicroSeasonInfo | null>;
  lastChipWarAt(): Promise<number | null>;
  listChipWars(): Promise<number[]>;
  runExclusive<T>(fn: (tx: CompetitionTx) => Promise<T>): Promise<T>;
  snapshot(query: SnapshotQuery): Promise<SnapshotResult>;
}

export interface CompetitionService {
  start(now: number): Promise<void>;
  season(): Promise<SeasonRow>;
  ranking(): Promise<RankRow[]>;
  factions(): Promise<FactionRow[]>;
  microSeasonState(now: number): Promise<MicroSeasonState>;
  runChipWar(now: number): Promise<ChipWarResult>;
  checkFinal(now: number): Promise<{ ended: boolean }>;
  gameInfo(now: number): Promise<GameInfo>;
  snapshot(query: SnapshotQuery): Promise<SnapshotResult>;
}
`@

- `runExclusive()` в PG-адаптере открывает транзакцию и берёт `pg_advisory_xact_lock(hashtext('novus:chipwar'))`; `runChipWar()` и `checkFinal()` выполняются под этой блокировкой, поэтому два инстанса не проведут ЧВ дважды.
- `refreshDrill5()` считает по проекциям `players.drill` и `players.faction`, а не по JSONB.
- `AdminPlayerRow` — замороженная форма ответа `/api/admin/snapshot` (34 поля, эталон — `apps/admin/server/upstream.ts`): `id, name, platform, faction, createdAt, lastActiveAt, drill, pendingDrill, radar, processorAuto, processorSmelt, storage, reactor, comm, teleport, totalMined, totalStock, rareMined, minedByLevel, stockByLevel, processed, deposited, contribution, dailyStreak, dailyDay, dailyTaps, dailyMined, dailyProcessed, dailyDeposited, dailyCommands, enhancerCount, enhancerPower, weapons, logins30d`. Набор и типы полей проверяет контрактный тест в `apps/server/test/admin.test.ts`; `logins30d` считает сессии за 30 дней без потолка сессий на игрока.
- `gameInfo()` сохраняет форму `GET /api/admin/game`: `season` без внутреннего `createdAt`, `ranking`, `factions`, `chipwars`, `constants`, `serverTime`.
- `serializeSeasonState` / `buildSeasonBroadcast` из T2.4 строятся поверх `CompetitionService`/@CompetitionStore` и этот контракт не меняют.

### 5.4 SessionStore и RateLimiter

`@ts
export interface SessionStore {
  /** Удаляет истёкшие сессии и сохраняет новую (tokenHash = sha256-hex токена клиента). */
  create(playerId: string, tokenHash: string, now: number): Promise<void>;
  findPlayerId(tokenHash: string, now: number): Promise<string | null>;
  revoke(tokenHash: string): Promise<void>;
}

export function hashSessionToken(token: string): string; // sha256 hex

export interface RateLimiter {
  take(key: string, requested: number, now: number): Promise<number>;
}
`@

- В `sessions` хранится только `sha256(token)` hex; клиенту отдаётся сырой токен как раньше. TTL — `SESSION_TTL_MS` (30 дней); `create()` удаляет истёкшие сессии. Лимита сессий на игрока нет.
- Текущие реализации `RateLimiter`: `createTokenBucketRateLimiter(ratePerSecond)` (обёртка над `TokenBucket`, тапы 20/с) и `WindowRateLimiter(limit, windowMs)` (окно, `/api/auth` — 20 запросов/мин на IP с ключом `auth:<ip>`). T2.3 добавляет Postgres-адаптер (`rate_buckets`) за тем же портом и выбор `RATE_LIMITER=memory|postgres`.
- `/api/auth`: неверная подпись/таймаут — 401; мусорные тела (включая `vkParams`/`initData` массивами) — 400 `{error:'bad request'}`; имя обрезается до 64 символов, `devUid` ≤ 128.

### 5.5 Конфигурация и логгер

`ServerConfig` (`config.ts`): `tgBotToken`, `vkAppSecret`, `desantSecret`, `secondGameUrl`, `allowDevAuth`, `adminToken?`, `databaseUrl`, `dbPoolSize`, `port`, `trustProxy`, `logLevel`, `metricsToken?`.

Замороженные правила `configFromEnv(env)`:

- `NODE_ENV=production` требует `DATABASE_URL`, хотя бы один из `TG_BOT_TOKEN`/`VK_APP_SECRET` и целый `PORT` 1..65535; иначе ошибка со списком всех проблем и немедленный выход при старте.
- `allowDevAuth = env.ALLOW_DEV_AUTH === '1' && env.NODE_ENV !== 'production'` — fail-closed: в production dev-вход запрещён даже при `ALLOW_DEV_AUTH=1`.
- `TRUST_PROXY` (0..1 000 000), `DB_POOL_SIZE` (1..1000, по умолчанию 15), `LOG_LEVEL` (по умолчанию `info`), `METRICS_TOKEN` — с дефолтами.
- `Logger` (`observability/logger.ts`): `info/warn/error(message, meta?)`; в тестах `silentLogger`. В T1 реализован минимальный интерфейс, замена на pino с redact и `requestId` — T2.1.

### 5.6 AppContext (`app.ts`) — фактический контракт

`@ts
export interface Hub {
  broadcast(message: object): void;
  add(token: string, socket: unknown): void;
}

export interface AppContext {
  playerService: PlayerService;
  competition: CompetitionService;
  /** Нужен аутентификации (поиск игрока по платформе) и GET /api/desant (чтение без settle). */
  players: PlayerStore;
  sessions: SessionStore;
  config: ServerConfig;
  now: () => number;
  rng: Rng;
  newId: () => string;
  limiter: RateLimiter;
  /** Отдельный лимитер POST /api/auth (20 запросов/мин на IP). */
  authLimiter: RateLimiter;
  hub: Hub;
  logger: Logger;
}
`@

**Отклонение от черновика §2.4 плана (зафиксировано осознанно):** в `AppContext` добавлены `players: PlayerStore` и `authLimiter: RateLimiter`, а в `ServerConfig` — `databaseUrl`, `dbPoolSize`, `trustProxy`, `logLevel`, `metricsToken`. Причины: `auth.ts` ищет/создаёт игрока до вызова `PlayerService`, `GET /api/desant` читает игрока без settle, а лимит `/api/auth` должен быть отдельным экземпляром лимитера с ключом `auth:<ip>`. Маршруты по-прежнему не работают с БД напрямую: только через `PlayerService`/`CompetitionService`/`PlayerStore`.

## 6. Топология и эксплуатация

- **Старт:** 1 инстанс приложения за TLS-терминатором (nginx/Caddy) + self-hosted PostgreSQL 16 на отдельном хосте/VM. Порт БД закрыт снаружи, приватная сеть, бэкапы — на отдельное хранилище. Деплой — собранный `apps/server/dist/index.js` под systemd/контейнером (сборка — T2.1); статика клиента и админки — из `apps/client/dist` и `apps/admin/dist`.
- **Готовность к 2 инстансам:** блокировки игрока и сезонного тика в БД, общий лимитер (Postgres, T2.3), WS-рассылка через `Hub` (при 2 инстансах — sticky sessions на балансировщике; полноценная шина — P2). На старте второй инстанс не обязателен.
- **Миграции:** SQL-файлы в `apps/server/drizzle/**` версионируются в репозитории; накат — отдельный шаг релиза до старта приложения: `db:deploy` (программный `migrate(db, { migrationsFolder })` из `drizzle-orm/node-postgres/migrator`, не зависит от cwd). `db:generate` — для разработки, `db:migrate` — через `drizzle-kit`. Перед миграцией — бэкап.
- **Наблюдаемость (T2.1):** JSON-логи pino с `requestId`, `/healthz` (жив, без БД), `/readyz` (`SELECT 1`, 503 при недоступности БД), `/metrics` (Prometheus, за `ADMIN_API_TOKEN`/`METRICS_TOKEN`); метрики: RPS и гистограмма длительности по маршрутам, 5xx, 429, WS-клиенты, ошибки сезонного тика, лаг event loop.
- **Бэкапы:** ежедневный `pg_dump -Fc` + непрерывное WAL-архивирование (PITR) на своём сервере; хранение 14 дней (или PITR), раз в квартал — учебное восстановление на стенде.
- **Админ-дашборд:** остаётся отдельным процессом со своим SQLite-зеркалом (T1.9), но получает валидацию конфига, таймауты и shutdown; (`/api/admin/*`) игрового сервера сохраняет прежнюю форму ответов.

## 7. SLO и алерты

**SLO на старт (референсный стенд, проверяется нагрузочным тестом T3.1):**

- p95 `POST /api/mine` ≤ 150 мс;
- p95 `GET /api/state` ≤ 100 мс;
- доля 5xx ≤ 0.1 % при 500 RPS.

**Целевые метрики/алерты (T2.1–T3.3):**

- доля 5xx > 1 % за 5 минут;
- p95 `/api/mine` > 300 мс за 5 минут;
- ошибки сезонного тика > 0;
- недоступность `/readyz` 1 минута;
- заполнение диска > 80 %;
- соединения `pg_stat_activity` > 80 % пула.

## 8. План миграции данных SQLite → PostgreSQL

Артефакты: `apps/server/scripts/migrate-sqlite-to-postgres.ts`, замороженная копия старого маппера `apps/server/scripts/legacy/load-legacy-state.ts`, тест `apps/server/test/migration.pg.test.ts` (3 теста, зелёные с `TEST_DATABASE_URL`). Скрипт в рантайме сервера не импортируется.

### 8.1 Алгоритм

1. **Чтение только на чтение:** `better-sqlite3` открывает исходник с `readonly: true`; каждый игрок собирается в `PlayerState` замороженной копией `load()` и нормализуется `normalizePlayerState`. Невалидные UUID/платформа/фракция/ссылки сессий дают понятную ошибку до записи.
2. **Запись батчами по 500 в отдельных транзакциях:** игроки — `INSERT … ON CONFLICT (id) DO UPDATE` (обновляются `state`, проекции, метаданные и `updated_at`; **сохраняются** `version` и `created_at` — повторный запуск не сбрасывает версию, выросшую после первого прогона); сессии — `token_hash = sha256(старый_токен)` hex, существующие сессии продолжают работать; гарантируются три фракции (`crystal`, `vortex`, `shadow`) с недостающими нулями; сезон upsert-ится (если в SQLite строки сезона нет — создаётся `pending`); `chipwars` переносятся с явными id и `setval` для `bigserial`-последовательности; `microseasons` и `microseason_gains` — upsert/перезапись.
3. **Идемпотентность:** повторный запуск на той же базе не плодит строки, не удваивает `gain`/`pot` и возвращает те же контрольные суммы.
4. **Dry-run** (`--dry-run`): читает и валидирует SQLite, печатает отчёт, **не подключается** к целевой БД и ничего в неё не пишет (проверено тестом на очищенной целевой базе).
5. **Отчёт и сверка:** количество игроков/сессий/фракций/сезона/ЧВ/микросезонов/приростов, сумма `contribution`, состояние и даты сезона, глубокое сравнение 10 случайных `PlayerState` (через `isDeepStrictEqual`) с исходными. При любом расхождении скрипт завершается ошибкой (код 1) после печати отчёта.

### 8.2 Флаги и команды

`@bash
# Предпросмотр без записи в PostgreSQL (DATABASE_URL не требуется):
bunx tsx apps/server/scripts/migrate-sqlite-to-postgres.ts --source data/novus.sqlite --dry-run

# Реальный прогон (схема в целевой БД должна быть накатана db:deploy):
DATABASE_URL=postgres://novus:novus@localhost:5432/novus bunx tsx apps/server/scripts/migrate-sqlite-to-postgres.ts --source data/novus.sqlite

# Или через скрипт пакета:
bun run --cwd apps/server migrate:sqlite -- --source data/novus.sqlite
`@

`--source <path>` — путь к SQLite (по умолчанию `DB_PATH` или `data/novus.sqlite`); `--dry-run` — только подсчёт и отчёт; `--help` — подсказка.

### 8.3 Окно обслуживания

1. Остановить старый сервер (запись в SQLite должна прекратиться; параллельный запуск старого и нового сервера на одной базе недопустим).
2. Снять бэкап SQLite (`novus.sqlite` вместе с `-wal` и `-shm`, если есть) и бэкап целевой PostgreSQL (`pg_dump -Fc`).
3. Накатить схему: `DATABASE_URL=… bun run --cwd apps/server db:deploy` (идемпотентно).
4. Прогнать `--dry-run`, сверить отчёт с ожиданиями.
5. Выполнить реальный прогон; убедиться, что отчёт содержит `ok`, все контрольные суммы совпали, расхождений нет.
6. Запустить новый сервер с `DATABASE_URL`; проверить `GET /api/season`, `GET /api/state` с существующим токеном (сессия из старой базы работает через `sha256`), вход и базовые действия.
7. **Откат:** остановить новый сервер и вернуть старый на нетронутую SQLite-базу (источник только читался). При необходимости — восстановить PostgreSQL из бэкапа. Схема расширяемая: откат миграций делается через restore.

### 8.4 Проверка и репетиция

- Автотест `migration.pg.test.ts`: синтетическая legacy-БД по старой схеме (3 игрока с разными состояниями, сессии, фракции без `shadow`, сезон `active`, `chipwars` с явными id, микросезоны и приросты); проверяет dry-run (ноль записей), полный перенос и проекции, поиск сессии по `sha256`, сохранность последовательности `chipwars`, идемпотентность и сохранение `version`.
- Репетиция на репрезентативной базе ~3 000 игроков, замер окна и parity-проверка поведения `GET /api/state` до/после — задача T3.5 (волна 3), в этот этап не входит.
- После релиза и подтверждённой миграции `better-sqlite3` удаляется из зависимостей сервера (остаётся только на время миграции).

## 9. Тестовая инфраструктура и CI (T1.7)

- `apps/server/test/helpers/app.ts` — `buildTestApp()`: `AppContext` с in-memory адаптерами (`MemoryBackend`, `createMemoryPlayerStore`, `createMemorySessionStore`, `createMemoryCompetitionStore`), управляемыми часами, детерминированным `rng` и лимитерами; HTTP-тесты не открывают SQLite.
- `apps/server/test/helpers/pg.ts` — `withTestDb()`: создаёт отдельную временную базу `novus_t_<hex>` на сервере `TEST_DATABASE_URL`, накатывает миграции из `apps/server/drizzle`, даёт `reset()`, `migrate()` и `close()` (`DROP DATABASE … WITH (FORCE)`). Без `TEST_DATABASE_URL` файлы `*.pg.test.ts` пропускаются через `describe.skipIf(!hasTestDatabase)`.
- `vitest.integration.config.ts` и корневой скрипт `test:integration` гоняют только `apps/server/test/**/*.pg.test.ts`. На этапе T1.7 это 26 PG-тестов: схема, PlayerStore (контракт + конкурентность + откат), SessionStore, CompetitionStore (конкурентный ЧВ), миграция SQLite → PostgreSQL.
- `apps/server/test/e2e/smoke.mjs`: сервер стартует с `DATABASE_URL = TEST_DATABASE_URL || DATABASE_URL` (без `DB_PATH`), перед стартом накатывает `db:deploy`; фикстуры `seedDrill` и `setDrillReady` пишут через `pg` в `players.state` (JSONB) и проекции; Chromium выбирается так: `CHROMIUM_PATH` → `chromium.executablePath()` → автопоиск в кэше Playwright (Windows/Linux/macOS) → понятная ошибка.
- CI (`.github/workflows/ci.yml`): `check` (bun install --frozen-lockfile, `typecheck`, `test`, `build`, `build:admin`), `integration` (сервис `postgres:16-alpine` с healthcheck, `TEST_DATABASE_URL`, `test:integration`), `e2e` (ручной/ночной `workflow_dispatch`/`schedule`: установка Chromium, `build`, `e2e`). Кэшируются `~/.bun/install/cache` и `node_modules`.

## 10. Отклонения от плана и открытые вопросы

1. **`AppContext` расширен** полями `players` и `authLimiter` относительно черновика §2.4 (см. 5.6) — маршруты остаются тонкими, доступ к БД только через порты/сервисы.
2. **`RateLimiter`:** вместо единой фабрики `createRateLimiter({ ratePerSecond, backend })` реализованы две in-memory реализации за замороженным портом; Postgres-адаптер и переменная `RATE_LIMITER` — задача T2.3. Контракт порта не изменится.
3. **`better-sqlite3`** пока остаётся в `devDependencies` `apps/server/package.json` (нужен скрипту миграции и `migration.pg.test.ts`); удаляется после релиза. В `src/` SQLite не используется.
4. **HTTP-метрики, `/healthz`, `/readyz`, pino** не входят в волну 1 и появятся в T2.1–T2.3; сейчас логирование идёт через `Logger` (console/silent), метрик нет.
5. **`audit`/e2e-артефакты:** смоук пишет скриншоты `apps/server/test/e2e/shot-*.png` (как и раньше); на Windows e2e пройден, браузер найден автоматически из кэша Playwright.
6. **T3.5** (репетиция миграции 3 000 игроков и учебное восстановление) остаётся в волне 3; текущий тест покрывает функциональную корректность и идемпотентность.

## 11. Источники

- План: `docs/superpowers/plans/2026-12-25-production-readiness.md` (разделы 2.2–2.5, 4: T0.1–T1.7).
- Схема и миграции: `apps/server/src/persistence/db/schema.ts`, `apps/server/src/persistence/db/client.ts`, `apps/server/drizzle/`, `apps/server/drizzle.config.ts`, `apps/server/scripts/db-deploy.ts`.
- Адаптеры и сервисы: `apps/server/src/persistence/`, `apps/server/src/game/`, `apps/server/src/app.ts`, `apps/server/src/index.ts`, `apps/server/src/config.ts`.
- Миграция данных: `apps/server/scripts/migrate-sqlite-to-postgres.ts`, `apps/server/scripts/legacy/load-legacy-state.ts`, `apps/server/test/migration.pg.test.ts`.
- Контракт админки: `apps/admin/server/upstream.ts`, `apps/server/test/admin.test.ts`.
- Инфраструктура: `docker-compose.yml`, `.env.example`, `docs/runbook/local-postgres.md`, `vitest.integration.config.ts`, `.github/workflows/ci.yml`.
