# Админ-дашборд «Новус-9» — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Отдельное веб-приложение в `apps/admin`, которое читает данные обо всех игроках и фракциях через новый read-only `/api/admin/*` игрового сервера, ведёт собственную историю снимков и показывает экономику, активность, скорость прогресса и сегменты игроков с фильтрами по всем параметрам и выгрузкой выборки.

**Architecture:** Игровой сервер получает два read-only эндпоинта (`/api/admin/game`, `/api/admin/snapshot`), защищённые токеном `ADMIN_API_TOKEN`; модуль `apps/server/src/admin.ts` — тонкий SELECT над существующими таблицами. Приложение `apps/admin` — отдельный Node-процесс (порт 3100) с собственной SQLite-базой-зеркалом: планировщик раз в 5 минут тянет снапшот, раскладывает его в `mirror_players` и дневные срезы `player_daily`, а всё производное (метрики, сегменты, фильтры, графики) считает по своему зеркалу. UI — React SPA на своём Vite-порту 5174, доступ закрыт HTTP Basic.

**Tech Stack:** Node.js 22, TypeScript 5.9 (strict), Express 4, better-sqlite3 11, React 18, Vite 8, react-router-dom, TanStack Table, Recharts, Vitest 3, supertest.

## Global Constraints

- Node.js 22, bun workspaces в корне; зависимости ставятся из корня: `bun install`.
- TypeScript: `strict: true`, `target: ES2022`, `moduleResolution: Bundler`, наследовать `tsconfig.base.json`.
- Тесты — Vitest, общий прогон `bun run test` из корня; новые файлы подключаются в `vitest.config.ts`.
- Игровой сервер и дашборд **никогда не пишут друг в друга**: дашборд не открывает игровую базу и не пишет в неё; игровой сервер не хранит состояние дашборда.
- Админ-эндпоинты игрового сервера доступны только по `Authorization: Bearer <ADMIN_API_TOKEN>`; если токен не настроен — `503`.
- Дашборд доступен только по HTTP Basic; если `ADMIN_PASSWORD` не задан — все маршруты отдают `503`, приложение пишет предупреждение в лог при старте.
- `ADMIN_API_TOKEN` не попадает в браузер: SPA ходит только в `/api/*` дашборда.
- Тексты интерфейса, комментарии в коде и названия тестов — по-русски, как в репозитории.
- Цвета руды и уровней берутся из `@novus/shared` (`palette.ts`), свои значения руды не дублируются.
- Коммиты — conventional commits на русском, как в истории репозитория: `feat(admin): …`, `test(admin): …`, `docs(admin): …`.
- Никаких `TODO`, «добавить обработку ошибок» и прочих заглушек: каждый шаг содержит готовый код.

## Карта файлов

**Игровой сервер (изменения, 3 файла + 1 тест):**

| Файл | Ответственность |
|---|---|
| `apps/server/src/admin.ts` | read-only эндпоинты `/api/admin/game` и `/api/admin/snapshot`, проверка токена |
| `apps/server/src/config.ts` | поле `adminToken` в `ServerConfig` |
| `apps/server/src/app.ts` | монтирование админ-роутера **до** bearer-миддлвара `/api` |
| `apps/server/test/admin.test.ts` | тесты админ-эндпоинтов |

**Приложение дашборда (новый воркспейс):**

| Файл | Ответственность |
|---|---|
| `apps/admin/package.json` | воркспейс `@novus/admin`, скрипты, зависимости |
| `apps/admin/tsconfig.json` | extends корневого tsconfig, jsx, lib DOM |
| `apps/admin/vite.config.ts` | сборка SPA в `apps/admin/dist`, dev-прокси `/api` → 3100 |
| `apps/admin/server/config.ts` | env → `AdminConfig` |
| `apps/admin/server/auth.ts` | HTTP Basic, timing-safe сравнение |
| `apps/admin/server/upstream.ts` | HTTP-клиент игрового API, типы `AdminPlayerRow`/`SnapshotResponse`/`GameResponse` |
| `apps/admin/server/db.ts` | схема базы-зеркала, `openDb` |
| `apps/admin/server/ingest.ts` | опрос, upsert зеркала, дневные срезы, агрегаты, статус синхронизации |
| `apps/admin/server/metrics.ts` | метрики игроков, когорты, `progressIndex`, `churnRisk`, сегменты |
| `apps/admin/server/queries.ts` | фильтры, сортировка, пагинация, CSV |
| `apps/admin/server/api.ts` | маршруты `/api/*` дашборда |
| `apps/admin/server/index.ts` | сборка Express, Basic-аутентификация, планировщик, статика SPA |
| `apps/admin/src/*` | React SPA: каркас, страницы, компоненты, стили |
| `apps/admin/src/theme.ts` | мост к палитре игры: цвета руды и уровней в CSS-переменные |
| `apps/admin/test/*` | тесты auth, db, ingest, metrics, queries, api |

---

### Task 1: Админ-эндпоинты игрового сервера

**Files:**
- Create: `apps/server/src/admin.ts`
- Modify: `apps/server/src/config.ts` (поле `adminToken` в `ServerConfig` и в `configFromEnv`)
- Modify: `apps/server/src/app.ts` (монтирование роутера до bearer-миддлвара)
- Modify: `apps/server/src/db.ts` (индексы `players(energy_at)` и `enhancers(player_id)`)
- Test: `apps/server/test/admin.test.ts`

**Interfaces:**
- Consumes: `AppContext` из `apps/server/src/app.ts`; `read()` из `apps/server/src/factions.ts`; `ranking()`, `readSeason()` из `apps/server/src/season.ts`; `FACTION_NAMES`, `MAX_DRILL_LEVEL`, `QUOTA_BY_LEVEL` из `@novus/shared`.
- Produces:
  - `createAdminRouter(ctx: AppContext): Router` — роутер с префиксом `/api/admin`.
  - `safeEqual(a: string, b: string): boolean` — сравнение без утечки времени.
  - `ServerConfig.adminToken?: string` — пустая строка или `undefined` → админ-эндпоинты отдают `503`.

- [ ] **Step 1: Написать падающий тест**

Создать `apps/server/test/admin.test.ts`:

```ts
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@novus/shared';
import { buildSnapshotSql } from '../src/admin';
import { createApp } from '../src/app';
import { openDb, type Db } from '../src/db';
import { TokenBucket } from '../src/limiter';

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 86_400_000;

function setup(adminToken?: string) {
  const db = openDb(':memory:');
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: '', secondGameUrl: '', allowDevAuth: true, adminToken },
    rng: mulberry32(1),
    now: () => NOW,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db };
}

function seedPlayer(db: Db, id: string, faction: string, createdAt: number, energyAt: number): void {
  db.prepare(
    `INSERT INTO players (id, platform, platform_uid, name, faction, drill, energy_at, auto_tap_at, last_command_at, created_at)
     VALUES (?, 'test', ?, ?, ?, 2, ?, 0, 0, ?)`
  ).run(id, id, `Игрок ${id}`, faction, energyAt, createdAt);
}

describe('админ-API', () => {
  it('без токена отвечает 401', async () => {
    const { app } = setup('secret');
    expect((await request(app).get('/api/admin/game')).status).toBe(401);
  });

  it('с чужим токеном отвечает 401', async () => {
    const { app } = setup('secret');
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer other');
    expect(res.status).toBe(401);
  });

  it('когда токен не настроен, отвечает 503', async () => {
    const { app } = setup(undefined);
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(503);
  });

  it('с верным токеном отдаёт состояние игры', async () => {
    const { app } = setup('secret');
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.factions).toHaveLength(3);
    expect(res.body.season.state).toBe('pending');
    expect(res.body.ranking).toEqual([]);
  });

  it('снапшот отдаёт всех игроков', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'p2', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.players).toHaveLength(2);
    expect(res.body.players[0].drill).toBe(2);
  });

  it('фильтр since отсекает неактивных', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'old', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'fresh', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app).get(`/api/admin/snapshot?since=${NOW - 3600_000}`).set('Authorization', 'Bearer secret');
    expect(res.body.players.map((p: { id: string }) => p.id)).toEqual(['fresh']);
    expect(res.body.total).toBe(1);
  });

  it('limit и offset режут страницу', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'crystal', NOW - DAY, NOW);
    seedPlayer(db, 'p2', 'crystal', NOW - DAY, NOW);
    const res = await request(app).get('/api/admin/snapshot?limit=1&offset=1').set('Authorization', 'Bearer secret');
    expect(res.body.players).toHaveLength(1);
    expect(res.body.total).toBe(2);
  });

  it('в ответе нет platform_uid', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'shadow', NOW, NOW);
    const res = await request(app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.body.players[0].platform_uid).toBeUndefined();
    expect(res.body.players[0].platform).toBe('test');
  });

  it('окно until ограничивает выборку', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'old', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'fresh', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app)
      .get(`/api/admin/snapshot?since=${NOW - 3600_000}&until=${NOW}`)
      .set('Authorization', 'Bearer secret');
    expect(res.body.players.map((player: { id: string }) => player.id)).toEqual(['fresh']);
    expect(res.body.until).toBe(NOW);
  });

  it('некорректные числа отвечают 400, а не 500', async () => {
    const { app } = setup('secret');
    for (const query of ['limit=1.5', 'offset=1.5', 'since=abc', 'until=abc']) {
      const res = await request(app).get(`/api/admin/snapshot?${query}`).set('Authorization', 'Bearer secret');
      expect(res.status, query).toBe(400);
    }
  });

  it('сводные выборы идут по индексу, а не сканируют таблицы', () => {
    const db = openDb(':memory:');
    const sql = buildSnapshotSql('energy_at > ? AND energy_at <= ?');
    const params: Record<string, unknown[]> = {
      oreByLevel: [0, NOW],
      rareOre: [0, NOW],
      structures: [0, NOW],
      enhancers: [0, NOW],
      weapons: [0, NOW],
      sessions: [0, 0, NOW]
    };
    for (const key of Object.keys(params)) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql[key as keyof typeof sql]}`).all(...params[key]) as { detail: string }[];
      const details = plan.map((row) => row.detail).join(' | ');
      expect(details, key).not.toContain('SCAN');
    }
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bunx vitest run apps/server/test/admin.test.ts`
Expected: FAIL — модуль `../src/app` ещё не знает про `/api/admin`, ответ 404 вместо 401.

- [ ] **Step 3: Добавить `adminToken` в конфиг сервера**

В `apps/server/src/config.ts` интерфейс `ServerConfig` получить новое необязательное поле и добавить его в `configFromEnv`:

```ts
export interface ServerConfig {
  tgBotToken: string;
  vkAppSecret: string;
  desantSecret: string;
  secondGameUrl: string;
  /** Вход без подписи платформы (platform: 'dev'): включён, пока NODE_ENV не production, либо явно задан ALLOW_DEV_AUTH=1. */
  allowDevAuth: boolean;
  /** Токен доступа к админ-эндпоинтам. Пусто — админ-эндпоинты отдают 503. */
  adminToken?: string;
}
```

и в `configFromEnv`:

```ts
    adminToken: env.ADMIN_API_TOKEN ?? ''
```

- [ ] **Step 4: Написать `apps/server/src/admin.ts`**

```ts
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { FACTION_NAMES, MAX_DRILL_LEVEL, QUOTA_BY_LEVEL } from '@novus/shared';
import type { AppContext } from './app';
import { read as readFactions } from './factions';
import { ranking, readSeason } from './season';

const DAY_MS = 86_400_000;
const DEFAULT_LIMIT = 5000;
const MAX_LIMIT = 20000;

/**
 * Сравнение строк без утечки времени: сравниваем хеши одинаковой длины,
 * чтобы timingSafeEqual не падал на разной длине входа.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Целое число из query-параметра со значением по умолчанию.
 * undefined — параметр не передан, null — значение неверное (400), иначе число в границах.
 */
function intParam(raw: unknown, fallback: number, min: number, max: number): number | null {
  if (raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return null;
  const value = Number(raw);
  if (!Number.isInteger(value)) return null;
  return Math.min(max, Math.max(min, value));
}

/** Необязательное целое: undefined — параметра нет, null — значение неверное. */
function optionalIntParam(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (typeof raw !== 'string') return null;
  const value = Number(raw);
  if (!Number.isInteger(value)) return null;
  return value;
}

/** SQL выборок снапшота: окно игроков ограничивает и сводные выборки. */
export interface SnapshotSql {
  scope: string;
  players: string;
  oreByLevel: string;
  rareOre: string;
  structures: string;
  enhancers: string;
  weapons: string;
  sessions: string;
}

/**
 * Собирает все SQL снапшота из одного окна игроков.
 * Сводные выборы идут через player_id IN (SELECT id FROM players ...): индекс по
 * player_id превращает их в точечные выборки вместо скана таблицы целиком.
 */
export function buildSnapshotSql(windowClause: string): SnapshotSql {
  const scope = `player_id IN (SELECT id FROM players WHERE ${windowClause})`;
  return {
    scope,
    players: `SELECT id, name, platform, faction, created_at, energy_at, drill, pending_drill, radar,
                processor_auto, processor_smelt, processed, deposited, contribution,
                daily_streak, daily_day, daily_taps, daily_mined, daily_processed, daily_deposited,
                daily_commands_claimed AS daily_commands
              FROM players WHERE ${windowClause}
              ORDER BY energy_at DESC, id
              LIMIT ? OFFSET ?`,
    oreByLevel: `SELECT player_id, level, SUM(mined) AS mined, SUM(stock) AS stock
                  FROM ore WHERE ${scope} GROUP BY player_id, level`,
    rareOre: `SELECT player_id, SUM(mined) AS mined FROM ore WHERE color = 'rare' AND ${scope} GROUP BY player_id`,
    structures: `SELECT player_id, structure, level FROM structures WHERE ${scope}`,
    enhancers: `SELECT player_id, COUNT(*) AS count, COALESCE(SUM(level), 0) AS power
                  FROM enhancers WHERE ${scope} GROUP BY player_id`,
    weapons: `SELECT player_id, weapon_id FROM weapons WHERE ${scope}`,
    sessions: `SELECT player_id, COUNT(*) AS count FROM sessions WHERE created_at >= ? AND ${scope} GROUP BY player_id`
  };
}

/**
 * Read-only доступ к данным игры для админ-дашборда.
 * Роутер монтируется до bearer-миддлвара `/api` и проверяет собственный токен.
 */
export function createAdminRouter(ctx: AppContext): Router {
  const router = Router();

  router.use((req: Request, res: Response, next: () => void) => {
    const token = ctx.config.adminToken ?? '';
    if (!token) {
      res.status(503).json({ error: 'admin token not configured' });
      return;
    }
    const header = req.header('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!safeEqual(provided, token)) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  });

  router.get('/game', (_req: Request, res: Response) => {
    const now = ctx.now();
    const season = readSeason(ctx.db);
    res.json({
      serverTime: now,
      season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
      ranking: ranking(ctx.db),
      factions: readFactions(ctx.db).map((row) => ({
        id: row.id,
        pot: row.pot,
        seasonScore: row.seasonScore,
        drill5Count: row.drill5Count,
        scoreReachedAt: row.scoreReachedAt
      })),
      chipwars: (ctx.db.prepare('SELECT ran_at AS ranAt FROM chipwars ORDER BY ran_at').all() as { ranAt: number }[]),
      constants: {
        factionNames: FACTION_NAMES,
        quotaByLevel: QUOTA_BY_LEVEL,
        maxDrillLevel: MAX_DRILL_LEVEL
      }
    });
  });

  router.get('/snapshot', (req: Request, res: Response) => {
    const now = ctx.now();
    const since = optionalIntParam(req.query.since);
    const untilParam = optionalIntParam(req.query.until);
    const limit = intParam(req.query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
    const offset = intParam(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
    if (since === null || untilParam === null || limit === null || offset === null) {
      res.status(400).json({ error: 'bad request' });
      return;
    }
    const until = untilParam ?? now;
    if (since !== undefined && since > until) {
      res.status(400).json({ error: 'bad request' });
      return;
    }

    // Окно синхронизации фиксировано: игроки, активные между since и until.
    // Страницы одного окна не пересекаются, следующее окно начинается с until.
    const windowClause = since === undefined ? 'energy_at <= ?' : 'energy_at > ? AND energy_at <= ?';
    const windowParams: unknown[] = since === undefined ? [until] : [since, until];
    const sql = buildSnapshotSql(windowClause);

    const total = (
      ctx.db.prepare(`SELECT COUNT(*) AS n FROM players WHERE ${windowClause}`).get(...windowParams) as { n: number }
    ).n;
    const players = ctx.db
      .prepare(sql.players)
      .all(...windowParams, limit, offset) as Record<string, number | string>[];

    const minedByPlayer = new Map<string, Record<string, number>>();
    const stockByPlayer = new Map<string, Record<string, number>>();
    for (const row of ctx.db
      .prepare(sql.oreByLevel)
      .all(...windowParams) as { player_id: string; level: number; mined: number; stock: number }[]) {
      const mined = minedByPlayer.get(row.player_id) ?? {};
      mined[String(row.level)] = row.mined;
      minedByPlayer.set(row.player_id, mined);
      const stock = stockByPlayer.get(row.player_id) ?? {};
      stock[String(row.level)] = row.stock;
      stockByPlayer.set(row.player_id, stock);
    }
    const rare = new Map<string, number>();
    for (const row of ctx.db
      .prepare(sql.rareOre)
      .all(...windowParams) as { player_id: string; mined: number }[]) {
      rare.set(row.player_id, row.mined);
    }
    const structures = new Map<string, Record<string, number>>();
    for (const row of ctx.db
      .prepare(sql.structures)
      .all(...windowParams) as { player_id: string; structure: string; level: number }[]) {
      const entry = structures.get(row.player_id) ?? {};
      entry[row.structure] = row.level;
      structures.set(row.player_id, entry);
    }
    const enhancers = new Map<string, { count: number; power: number }>();
    for (const row of ctx.db
      .prepare(sql.enhancers)
      .all(...windowParams) as { player_id: string; count: number; power: number }[]) {
      enhancers.set(row.player_id, { count: row.count, power: row.power });
    }
    const weapons = new Map<string, string[]>();
    for (const row of ctx.db
      .prepare(sql.weapons)
      .all(...windowParams) as { player_id: string; weapon_id: string }[]) {
      const list = weapons.get(row.player_id) ?? [];
      list.push(row.weapon_id);
      weapons.set(row.player_id, list);
    }
    const logins = new Map<string, number>();
    for (const row of ctx.db
      .prepare(sql.sessions)
      .all(now - 30 * DAY_MS, ...windowParams) as { player_id: string; count: number }[]) {
      logins.set(row.player_id, row.count);
    }

    res.json({
      serverTime: now,
      since: since ?? null,
      until,
      total,
      players: players.map((row) => {
        const id = String(row.id);
        const mined = minedByPlayer.get(id) ?? {};
        const stock = stockByPlayer.get(id) ?? {};
        const buildings = structures.get(id) ?? {};
        const enhancer = enhancers.get(id) ?? { count: 0, power: 0 };
        return {
          id,
          name: String(row.name),
          platform: String(row.platform),
          faction: String(row.faction),
          createdAt: Number(row.created_at),
          lastActiveAt: Number(row.energy_at),
          drill: Number(row.drill),
          pendingDrill: Number(row.pending_drill),
          radar: Number(row.radar),
          processorAuto: Number(row.processor_auto),
          processorSmelt: Number(row.processor_smelt),
          storage: Number(buildings.storage ?? 1),
          reactor: Number(buildings.reactor ?? 1),
          comm: Number(buildings.comm ?? 1),
          teleport: Number(buildings.teleport ?? 1),
          totalMined: Object.values(mined).reduce((sum, value) => sum + value, 0),
          totalStock: Object.values(stock).reduce((sum, value) => sum + value, 0),
          rareMined: rare.get(id) ?? 0,
          minedByLevel: mined,
          stockByLevel: stock,
          processed: Number(row.processed),
          deposited: Number(row.deposited),
          contribution: Number(row.contribution),
          dailyStreak: Number(row.daily_streak),
          dailyDay: Number(row.daily_day),
          dailyTaps: Number(row.daily_taps),
          dailyMined: Number(row.daily_mined),
          dailyProcessed: Number(row.daily_processed),
          dailyDeposited: Number(row.daily_deposited),
          dailyCommands: Number(row.daily_commands),
          enhancerCount: enhancer.count,
          enhancerPower: enhancer.power,
          weapons: weapons.get(id) ?? [],
          logins30d: logins.get(id) ?? 0
        };
      })
    });
  });

  return router;
}
```

- [ ] **Step 5: Подключить роутер в `apps/server/src/app.ts`**

В `createApp` вставить строку **до** `app.use('/api', ...)` (общий bearer-мидлвар иначе потребует игровую сессию и админ-эндпоинты не дойдут):

```ts
  app.use('/api/admin', createAdminRouter(ctx));
```

и добавить импорт:

```ts
import { createAdminRouter } from './admin';
```

- [ ] **Step 6: Добавить индексы для выборок снапшота**

В `apps/server/src/db.ts` в блоке `db.exec(...)`, где уже создаются индексы `idx_players_faction_drill` и `idx_sessions_created_at`, добавить две строки:

```sql
    CREATE INDEX IF NOT EXISTS idx_players_energy_at ON players (energy_at);
    CREATE INDEX IF NOT EXISTS idx_enhancers_player_id ON enhancers (player_id);
```

Первый индекс нужен, чтобы выборка игроков окна шла по индексу, а не сканировала таблицу. Второй — чтобы сводная выборка усилителей шла по индексу: в игровой базе у таблицы `enhancers` нет индекса по `player_id`, хотя сервер читает её по игроку при каждой загрузке состояния. Индексы не меняют данные игроков — только ускоряют выборки.

- [ ] **Step 7: Убедиться, что тест проходит**

Run: `bunx vitest run apps/server/test/admin.test.ts`
Expected: PASS — тесты из брифа.

Run: `bun run test`
Expected: PASS — все тесты репозитория, включая существующие (поле `adminToken` необязательное, старые литералы `ServerConfig` остаются валидными).

- [ ] **Step 8: Закоммитить**

```bash
git add apps/server/src/admin.ts apps/server/src/config.ts apps/server/src/app.ts apps/server/src/db.ts apps/server/test/admin.test.ts
git commit -m "feat(server): read-only админ-API для дашборда"
```

---

### Task 2: Воркспейс дашборда: каркас, конфиг, HTTP Basic, клиент игрового API

**Files:**
- Create: `apps/admin/package.json`
- Create: `apps/admin/tsconfig.json`
- Create: `apps/admin/server/config.ts`
- Create: `apps/admin/server/auth.ts`
- Create: `apps/admin/server/upstream.ts`
- Create: `apps/admin/test/auth.test.ts`
- Modify: `package.json` (workspaces + scripts)

**Interfaces:**
- Consumes: ничего (первый таск приложения).
- Produces:
  - `AdminConfig` и `configFromEnv(env: NodeJS.ProcessEnv): AdminConfig`.
  - `safeEqual(a: string, b: string): boolean`, `basicAuth(user: string, password: string): RequestHandler`.
  - `AdminPlayerRow`, `SnapshotResponse`, `GameResponse`, `Upstream` (`game()`, `snapshot(since)`), `createUpstream(config: AdminConfig): Upstream`.

- [ ] **Step 1: Создать `apps/admin/package.json`**

```json
{
  "name": "@novus/admin",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch server/index.ts",
    "dev:web": "vite",
    "build": "vite build",
    "start": "tsx server/index.ts"
  },
  "dependencies": {
    "@novus/shared": "*",
    "@tanstack/react-table": "^8.21.3",
    "better-sqlite3": "^11.7.0",
    "express": "^4.21.2",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.30.0",
    "recharts": "^2.15.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.12",
    "@types/express": "^4.17.21",
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@types/supertest": "^6.0.2",
    "@vitejs/plugin-react": "^6.4.0",
    "supertest": "^7.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.9.0",
    "vite": "^8.0.0"
  }
}
```

- [ ] **Step 2: Создать `apps/admin/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["node", "vite/client"],
    "noEmit": true
  },
  "include": ["server/**/*.ts", "src/**/*.ts", "src/**/*.tsx", "test/**/*.ts", "vite.config.ts"]
}
```

- [ ] **Step 3: Подключить воркспейс в корневом `package.json`**

В поле `workspaces` добавить `"apps/admin"`:

```json
  "workspaces": ["shared", "apps/server", "apps/client", "apps/admin"],
```

В `scripts` добавить:

```json
    "dev:admin": "npm run dev -w @novus/admin",
    "dev:admin:web": "npm run dev:web -w @novus/admin",
    "build:admin": "npm run build -w @novus/admin",
    "start:admin": "npm run start -w @novus/admin",
```

- [ ] **Step 4: Установить зависимости**

Run: `bun install`
Expected: `… packages installed` — в корне появится `node_modules/@novus/admin` (ссылка на воркспейс), в `node_modules` — react, recharts и прочие; bun обновит `bun.lock`. Если сеть недоступна, остановиться и сообщить: без react/recharts SPA не собрать.

- [ ] **Step 5: Написать `apps/admin/server/config.ts`**

```ts
import { fileURLToPath } from 'node:url';

export interface AdminConfig {
  /** Порт дашборда. */
  port: number;
  /** Адрес игрового сервера без слеша на конце. */
  gameApiUrl: string;
  /** Токен доступа к /api/admin/* игрового сервера. */
  adminToken: string;
  /** Логин администратора для HTTP Basic. */
  adminUser: string;
  /** Пароль администратора. Пусто — дашборд закрыт (503). */
  adminPassword: string;
  /** Период опроса игрового API, мс. */
  syncIntervalMs: number;
  /** Файл базы-зеркала. */
  dbPath: string;
}

/** Файл базы по умолчанию — рядом с приложением, независимо от рабочего каталога. */
const DEFAULT_DB_PATH = fileURLToPath(new URL('../data/admin.sqlite', import.meta.url));

export function configFromEnv(env: NodeJS.ProcessEnv): AdminConfig {
  return {
    port: Number(env.PORT ?? 3100),
    gameApiUrl: (env.GAME_API_URL ?? 'http://localhost:3000').replace(/\/+$/, ''),
    adminToken: env.ADMIN_API_TOKEN ?? '',
    adminUser: env.ADMIN_USER ?? 'admin',
    adminPassword: env.ADMIN_PASSWORD ?? '',
    syncIntervalMs: Number(env.SYNC_INTERVAL_MS ?? 300_000),
    dbPath: env.DB_PATH ?? DEFAULT_DB_PATH   // подтенено решением 8 задачи 14: дашборд читает подользовательную переменную вместо появного `ADMIN_DB_PATH`
  };
}
```

- [ ] **Step 6: Написать `apps/admin/server/auth.ts`**

```ts
import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Сравнение строк без утечки времени: сравниваем хеши одинаковой длины,
 * чтобы timingSafeEqual не падал на разной длине входа.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** HTTP Basic на весь дашборд: без пароля страница не грузится вовсе. */
export function basicAuth(user: string, password: string): RequestHandler {
  return (req, res, next) => {
    // Незаданный пароль — это не «пустой пароль», а отсутствие доступа.
    if (!password) {
      res.status(503).json({ error: 'admin password not configured' });
      return;
    }
    const header = req.header('authorization') ?? '';
    if (!header.startsWith('Basic ')) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Novus Admin"');
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    const name = separator >= 0 ? decoded.slice(0, separator) : '';
    const pass = separator >= 0 ? decoded.slice(separator + 1) : '';
    // Оба сравнения выполняем всегда: короткое замыкание раскрывало бы правильность логина по времени.
    const userMatches = safeEqual(name, user);
    const passwordMatches = safeEqual(pass, password);
    if (!userMatches || !passwordMatches) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Novus Admin"');
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };
}
```

- [ ] **Step 7: Написать `apps/admin/server/upstream.ts`**

```ts
import type { AdminConfig } from './config';

export interface AdminPlayerRow {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  dailyDay: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  dailyCommands: number;
  enhancerCount: number;
  enhancerPower: number;
  weapons: string[];
  logins30d: number;
}

export interface SnapshotResponse {
  serverTime: number;
  since: number | null;
  total: number;
  players: AdminPlayerRow[];
}

export interface GameResponse {
  serverTime: number;
  season: { state: string; startedAt: number | null; endedAt: number | null };
  ranking: { faction: string; place: number; score: number; multiplier: number }[];
  factions: { id: string; pot: number; seasonScore: number; drill5Count: number; scoreReachedAt: number }[];
  chipwars: { ranAt: number }[];
  constants: {
    factionNames: Record<string, string>;
    quotaByLevel: Record<string, Record<string, number>>;
    maxDrillLevel: number;
  };
}

export class GameApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'GameApiError';
  }
}

export interface Upstream {
  game(): Promise<GameResponse>;
  /**
   * Снимок игроков окна (since, until]; limit и offset нужны, чтобы забрать всех
   * изменённых постранично. Окно фиксировано на весь обход страниц.
   */
  snapshot(since: number | null, until: number, limit?: number, offset?: number): Promise<SnapshotResponse>;
}

/** Клиент read-only админ-API игрового сервера. Токен живёт только на сервере дашборда. */
export function createUpstream(config: AdminConfig): Upstream {
  const headers = { Authorization: `Bearer ${config.adminToken}` };
  async function getJson<T>(path: string): Promise<T> {
    const response = await fetch(`${config.gameApiUrl}${path}`, { headers });
    if (!response.ok) {
      throw new GameApiError(response.status, await response.text());
    }
    return (await response.json()) as T;
  }
  return {
    game: () => getJson<GameResponse>('/api/admin/game'),
    snapshot: (since: number | null, until: number, limit = 5000, offset = 0) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset), until: String(until) });
      if (since !== null) params.set('since', String(since));
      return getJson<SnapshotResponse>(`/api/admin/snapshot?${params.toString()}`);
    }
  };
}
```

- [ ] **Step 8: Написать `apps/admin/test/auth.test.ts`**

```ts
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { basicAuth, safeEqual } from '../server/auth';

function setup() {
  const app = express();
  app.get('/secret', basicAuth('admin', 'pass'), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('HTTP Basic', () => {
  it('без заголовка отвечает 401', async () => {
    expect((await request(setup()).get('/secret')).status).toBe(401);
  });

  it('с неверным паролем отвечает 401', async () => {
    expect((await request(setup()).get('/secret').auth('admin', 'wrong')).status).toBe(401);
  });

  it('с неверным логином отвечает 401', async () => {
    expect((await request(setup()).get('/secret').auth('root', 'pass')).status).toBe(401);
  });

  it('с верным паролем пропускает запрос', async () => {
    const res = await request(setup()).get('/secret').auth('admin', 'pass');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('сравнение строк корректно при разной длине', () => {
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'b')).toBe(false);
    expect(safeEqual('', 'x')).toBe(false);
  });

  it('с незаданным паролем отвечает 503, а не пускает с пустым паролем', async () => {
    const app = express();
    app.get('/secret', basicAuth('admin', ''), (_req, res) => {
      res.json({ ok: true });
    });
    const res = await request(app).get('/secret').auth('admin', '');
    expect(res.status).toBe(503);
  });

  it('мусорный base64 и payload без двоеточия отвечают 401', async () => {
    const res1 = await request(setup()).get('/secret').set('Authorization', 'Basic ###');
    expect(res1.status).toBe(401);
    const res2 = await request(setup())
      .get('/secret')
      .set('Authorization', `Basic ${Buffer.from('admin').toString('base64')}`);
    expect(res2.status).toBe(401);
  });

  it('чужая схема авторизации отвечает 401', async () => {
    const res = await request(setup()).get('/secret').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 9: Подключить тесты дашборда к общему прогону**

В `vitest.config.ts` в `include` добавить:

```ts
    include: [
      'shared/test/**/*.test.ts',
      'apps/server/test/**/*.test.ts',
      'apps/client/test/**/*.test.ts',
      'apps/admin/test/**/*.test.ts'
    ],
```

- [ ] **Step 10: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/auth.test.ts`
Expected: PASS — 8 тестов.

- [ ] **Step 11: Закоммитить**

```bash
git add package.json bun.lock apps/admin/package.json apps/admin/tsconfig.json apps/admin/server/config.ts apps/admin/server/auth.ts apps/admin/server/upstream.ts apps/admin/test/auth.test.ts vitest.config.ts
git commit -m "feat(admin): каркас приложения, конфиг и HTTP Basic"
```

---

### Task 3: База-зеркало

**Files:**
- Create: `apps/admin/server/db.ts`
- Create: `apps/admin/test/db.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces: `openDb(path: string): Db` — подключение к базе-зеркалу со схемой; тип `Db = Database.Database`.

- [ ] **Step 1: Написать падающий тест `apps/admin/test/db.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { openDb } from '../server/db';

describe('база-зеркало', () => {
  it('создаёт все таблицы', () => {
    const db = openDb(':memory:');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    const names = tables.map((table) => table.name);
    expect(names).toContain('mirror_players');
    expect(names).toContain('player_daily');
    expect(names).toContain('daily_faction');
    expect(names).toContain('daily_overview');
    expect(names).toContain('game_state');
    expect(names).toContain('sync_state');
  });

  it('в player_daily есть признак базовой строки', () => {
    const db = openDb(':memory:');
    const columns = db.pragma('table_info(player_daily)') as { name: string }[];
    expect(columns.map((column) => column.name)).toContain('baseline');
  });

  it('повторное открытие не падает', () => {
    expect(() => openDb(':memory:')).not.toThrow();
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bunx vitest run apps/admin/test/db.test.ts`
Expected: FAIL — `Cannot find module '../server/db'`.

- [ ] **Step 3: Написать `apps/admin/server/db.ts`**

```ts
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * База дашборда: зеркало игроков, дневные срезы и служебное состояние.
 * Схема создаётся при первом открытии, миграций нет: состав таблиц стабилен.
 */
export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS mirror_players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      faction TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_active_at INTEGER NOT NULL,
      drill INTEGER NOT NULL,
      pending_drill INTEGER NOT NULL,
      radar INTEGER NOT NULL,
      processor_auto INTEGER NOT NULL,
      processor_smelt INTEGER NOT NULL,
      storage INTEGER NOT NULL,
      reactor INTEGER NOT NULL,
      comm INTEGER NOT NULL,
      teleport INTEGER NOT NULL,
      total_mined REAL NOT NULL,
      total_stock REAL NOT NULL,
      rare_mined REAL NOT NULL,
      mined_by_level TEXT NOT NULL,
      stock_by_level TEXT NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      daily_streak INTEGER NOT NULL,
      daily_day INTEGER NOT NULL,
      daily_taps REAL NOT NULL,
      daily_mined REAL NOT NULL,
      daily_processed REAL NOT NULL,
      daily_deposited REAL NOT NULL,
      daily_commands INTEGER NOT NULL,
      enhancer_count INTEGER NOT NULL,
      enhancer_power INTEGER NOT NULL,
      weapons TEXT NOT NULL,
      logins_30d INTEGER NOT NULL,
      synced_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mirror_faction ON mirror_players (faction);
    CREATE INDEX IF NOT EXISTS idx_mirror_active ON mirror_players (last_active_at);
    CREATE TABLE IF NOT EXISTS player_daily (
      player_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      drill INTEGER NOT NULL,
      total_mined REAL NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      active INTEGER NOT NULL,
      baseline INTEGER NOT NULL DEFAULT 0,
      last_active_at INTEGER NOT NULL,
      PRIMARY KEY (player_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_player_daily_day ON player_daily (day);
    CREATE TABLE IF NOT EXISTS daily_faction (
      day INTEGER NOT NULL,
      faction TEXT NOT NULL,
      players INTEGER NOT NULL,
      active INTEGER NOT NULL,
      mined REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      pot INTEGER NOT NULL,
      season_score INTEGER NOT NULL,
      drill5 INTEGER NOT NULL,
      PRIMARY KEY (day, faction)
    );
    CREATE TABLE IF NOT EXISTS daily_overview (
      day INTEGER PRIMARY KEY,
      players_total INTEGER NOT NULL,
      active_1d INTEGER NOT NULL,
      active_7d INTEGER NOT NULL,
      new_players INTEGER NOT NULL,
      mined REAL NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      taps REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      synced_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  return db;
}
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/db.test.ts`
Expected: PASS — 3 теста.

- [ ] **Step 5: Закоммитить**

```bash
git add apps/admin/server/db.ts apps/admin/test/db.test.ts
git commit -m "feat(admin): схема базы-зеркала"
```

---

### Task 4: Ингест снапшотов и дневные срезы

**Files:**
- Create: `apps/admin/server/ingest.ts`
- Create: `apps/admin/test/ingest.test.ts`

**Interfaces:**
- Consumes: `Db` из `apps/admin/server/db.ts`; `AdminPlayerRow`, `Upstream`, `GameResponse` из `apps/admin/server/upstream.ts`.
- Produces:
  - `dayOf(now: number): number` — номер суток UTC.
  - `upsertPlayers(db: Db, rows: AdminPlayerRow[], now: number): number`.
  - `recordDaily(db: Db, rows: AdminPlayerRow[], now: number): void`.
  - `recomputeDailyAggregates(db: Db, day: number, game?: GameResponse | null, now?: number): void` — остатки фракций (котёл, очки сезона, игроки на буре-5) пишутся из состояния игры, но только за текущий день (`day === dayOf(now)`); иначе сохраняются прежние значения строк. Строку истории получают и фракции из состояния игры, у которых нет игроков в зеркале.
  - `saveGameState(db: Db, game: GameResponse, now: number): void`.
  - `readSyncState(db: Db): SyncState` — `{ lastSyncAt, lastFullSyncAt, lastError, lastErrorAt, players, historySince }`.
  - `runSync(db: Db, upstream: Upstream, now: number, options?: { full?: boolean }): Promise<SyncState>`.

**Решения контроллера (задача 4, по итогам ревью коммита 98f8683):**

1. `recordDaily`: в `ON CONFLICT(player_id, day) DO UPDATE` обновляются `active` и `baseline` — первая запись игрока за день базовая (`baseline = 1`), последующие — `baseline = 0`.
2. `readSyncState().lastError`: пустая строка в `sync_state` означает «ошибки нет» → `null`.
3. `sync_state.players` — число игроков В ЗЕРКАЛЕ (`SELECT COUNT(*) FROM mirror_players`), а не число игроков, изменившихся в окне снапшота: `total` в ответе `/api/admin/snapshot` считается по окну.
4. Обход страниц снапшота не завершается из-за уменьшения `total`: страницы берутся до пустой страницы; если уникальных игроков собрано меньше `total` последней страницы, обход повторяется с нуля (не более 3 попыток). Остаточный риск (сортировка сервера по изменяемому `energy_at` плюс OFFSET-пагинация) фиксируется комментарием: гарантированный обход потребовал бы keyset-пагинации в `/api/admin/snapshot`, что меняет контракт задачи 1 и вынесено в отложенные находки финального ревью.
5. Семантика флага `baseline`: `baseline = 1` — первая запись для пары (игрок, день), `baseline = 0` — срез дня уже существовал и обновился. Дельта за день считается между соседними днями одного игрока (нужна предыдущая строка), а не по флагу `baseline`; флаг не является признаком пригодности строки для дельты.
6. Тесты: брифовые тесты остаются дословно; дополнительно покрываются `readSyncState` (пустая ошибка → `null`, текст ошибки сохраняется, `players` = число игроков в зеркале) и `runSync` (обход страниц, `lastSyncAt` = `until`, ошибка upstream пишется в `sync_state` и не выходит наружу).

- [ ] **Step 1: Написать падающий тест `apps/admin/test/ingest.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { openDb } from '../server/db';
import { dayOf, recordDaily, recomputeDailyAggregates, upsertPlayers } from '../server/ingest';
import type { AdminPlayerRow } from '../server/upstream';

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 86_400_000;

function row(overrides: Partial<AdminPlayerRow> = {}): AdminPlayerRow {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: NOW - 10 * DAY,
    lastActiveAt: NOW,
    drill: 2,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    minedByLevel: { '1': 600, '2': 400 },
    stockByLevel: { '1': 100 },
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyDay: dayOf(NOW),
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    dailyCommands: 1,
    enhancerCount: 2,
    enhancerPower: 4,
    weapons: ['crystal-cutter'],
    logins30d: 5,
    ...overrides
  };
}

describe('ингест', () => {
  it('раскладывает игроков в зеркало', () => {
    const db = openDb(':memory:');
    expect(upsertPlayers(db, [row()], NOW)).toBe(1);
    const stored = db.prepare('SELECT * FROM mirror_players WHERE id = ?').get('p1') as any;
    expect(stored.name).toBe('Игрок');
    expect(stored.total_mined).toBe(1000);
    expect(JSON.parse(stored.mined_by_level)).toEqual({ '1': 600, '2': 400 });
  });

  it('повторный снапшот обновляет строку, а не плодит новые', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row()], NOW);
    upsertPlayers(db, [row({ drill: 3, totalMined: 1500 })], NOW + 1000);
    const count = db.prepare('SELECT COUNT(*) AS n FROM mirror_players').get() as { n: number };
    expect(count.n).toBe(1);
    const stored = db.prepare('SELECT drill, total_mined FROM mirror_players WHERE id = ?').get('p1') as any;
    expect(stored.drill).toBe(3);
    expect(stored.total_mined).toBe(1500);
  });

  it('дневной срез пишется за день последней активности', () => {
    const db = openDb(':memory:');
    const yesterday = NOW - DAY;
    recordDaily(db, [row({ lastActiveAt: yesterday })], NOW);
    const stored = db.prepare('SELECT * FROM player_daily WHERE player_id = ?').get('p1') as any;
    expect(stored.day).toBe(dayOf(yesterday));
    expect(stored.active).toBe(1);
    expect(stored.baseline).toBe(1);
  });

  it('вторая запись того же дня перезаписывает срез без duplicate', () => {
    const db = openDb(':memory:');
    recordDaily(db, [row({ drill: 2 })], NOW);
    recordDaily(db, [row({ drill: 4, totalMined: 2000 })], NOW + 1000);
    const rows = db.prepare('SELECT * FROM player_daily WHERE player_id = ?').all('p1') as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].drill).toBe(4);
    expect(rows[0].baseline).toBe(0);
  });

  it('агрегаты за день считают активность и дельты', () => {
    const db = openDb(':memory:');
    upsertPlayers(db, [row({ id: 'p1', lastActiveAt: NOW, totalMined: 1000, deposited: 200 })], NOW);
    recordDaily(db, [row({ id: 'p1', lastActiveAt: NOW, totalMined: 1000, deposited: 200 })], NOW);
    // Первая строка игрока — базовая, дельта за день не считается.
    recomputeDailyAggregates(db, dayOf(NOW));
    const overview = db.prepare('SELECT * FROM daily_overview WHERE day = ?').get(dayOf(NOW)) as any;
    expect(overview.active_1d).toBe(1);
    expect(overview.players_total).toBe(1);
    expect(overview.mined).toBe(0);
    const faction = db.prepare('SELECT * FROM daily_faction WHERE day = ? AND faction = ?').get(dayOf(NOW), 'crystal') as any;
    expect(faction.active).toBe(1);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bunx vitest run apps/admin/test/ingest.test.ts`
Expected: FAIL — `Cannot find module '../server/ingest'`.

- [ ] **Step 3: Написать `apps/admin/server/ingest.ts`**

```ts
import type { Db } from './db';
import type { AdminPlayerRow, GameResponse, Upstream } from './upstream';

const DAY_MS = 86_400_000;

/** Номер суток UTC — тот же счётчик, что у игры в `dayOf` из `@novus/shared`. */
export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS);
}

export interface SyncState {
  lastSyncAt: number;
  lastFullSyncAt: number;
  lastError: string | null;
  lastErrorAt: number;
  players: number;
  /** Начало собранной истории — день первого снимка. */
  historySince: number | null;
}

function readState(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM sync_state WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function writeState(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

export function readSyncState(db: Db): SyncState {
  return {
    lastSyncAt: Number(readState(db, 'lastSyncAt') ?? 0),
    lastFullSyncAt: Number(readState(db, 'lastFullSyncAt') ?? 0),
    lastError: readState(db, 'lastError'),
    lastErrorAt: Number(readState(db, 'lastErrorAt') ?? 0),
    players: Number(readState(db, 'players') ?? 0),
    historySince: readState(db, 'historySince') === null ? null : Number(readState(db, 'historySince'))
  };
}

/** Раскладывает строки снапшота в зеркало игроков. Возвращает число обновлённых строк. */
export function upsertPlayers(db: Db, rows: AdminPlayerRow[], now: number): number {
  const statement = db.prepare(`
    INSERT INTO mirror_players (
      id, name, platform, faction, created_at, last_active_at, drill, pending_drill, radar,
      processor_auto, processor_smelt, storage, reactor, comm, teleport,
      total_mined, total_stock, rare_mined, mined_by_level, stock_by_level,
      processed, deposited, contribution,
      daily_streak, daily_day, daily_taps, daily_mined, daily_processed, daily_deposited, daily_commands,
      enhancer_count, enhancer_power, weapons, logins_30d, synced_at
    ) VALUES (
      @id, @name, @platform, @faction, @created_at, @last_active_at, @drill, @pending_drill, @radar,
      @processor_auto, @processor_smelt, @storage, @reactor, @comm, @teleport,
      @total_mined, @total_stock, @rare_mined, @mined_by_level, @stock_by_level,
      @processed, @deposited, @contribution,
      @daily_streak, @daily_day, @daily_taps, @daily_mined, @daily_processed, @daily_deposited, @daily_commands,
      @enhancer_count, @enhancer_power, @weapons, @logins_30d, @synced_at
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      platform = excluded.platform,
      faction = excluded.faction,
      created_at = excluded.created_at,
      last_active_at = excluded.last_active_at,
      drill = excluded.drill,
      pending_drill = excluded.pending_drill,
      radar = excluded.radar,
      processor_auto = excluded.processor_auto,
      processor_smelt = excluded.processor_smelt,
      storage = excluded.storage,
      reactor = excluded.reactor,
      comm = excluded.comm,
      teleport = excluded.teleport,
      total_mined = excluded.total_mined,
      total_stock = excluded.total_stock,
      rare_mined = excluded.rare_mined,
      mined_by_level = excluded.mined_by_level,
      stock_by_level = excluded.stock_by_level,
      processed = excluded.processed,
      deposited = excluded.deposited,
      contribution = excluded.contribution,
      daily_streak = excluded.daily_streak,
      daily_day = excluded.daily_day,
      daily_taps = excluded.daily_taps,
      daily_mined = excluded.daily_mined,
      daily_processed = excluded.daily_processed,
      daily_deposited = excluded.daily_deposited,
      daily_commands = excluded.daily_commands,
      enhancer_count = excluded.enhancer_count,
      enhancer_power = excluded.enhancer_power,
      weapons = excluded.weapons,
      logins_30d = excluded.logins_30d,
      synced_at = excluded.synced_at
  `);
  const write = db.transaction((players: AdminPlayerRow[]) => {
    for (const player of players) {
      statement.run({
        id: player.id,
        name: player.name,
        platform: player.platform,
        faction: player.faction,
        created_at: player.createdAt,
        last_active_at: player.lastActiveAt,
        drill: player.drill,
        pending_drill: player.pendingDrill,
        radar: player.radar,
        processor_auto: player.processorAuto,
        processor_smelt: player.processorSmelt,
        storage: player.storage,
        reactor: player.reactor,
        comm: player.comm,
        teleport: player.teleport,
        total_mined: player.totalMined,
        total_stock: player.totalStock,
        rare_mined: player.rareMined,
        mined_by_level: JSON.stringify(player.minedByLevel),
        stock_by_level: JSON.stringify(player.stockByLevel),
        processed: player.processed,
        deposited: player.deposited,
        contribution: player.contribution,
        daily_streak: player.dailyStreak,
        daily_day: player.dailyDay,
        daily_taps: player.dailyTaps,
        daily_mined: player.dailyMined,
        daily_processed: player.dailyProcessed,
        daily_deposited: player.dailyDeposited,
        daily_commands: player.dailyCommands,
        enhancer_count: player.enhancerCount,
        enhancer_power: player.enhancerPower,
        weapons: JSON.stringify(player.weapons),
        logins_30d: player.logins30d,
        synced_at: now
      });
    }
  });
  write(rows);
  return rows.length;
}

/**
 * Дневной срез игрока: строка за день его последней активности.
 * Первая наблюдаемая строка игрока помечается базовой — по ней нельзя посчитать дельту.
 */
export function recordDaily(db: Db, rows: AdminPlayerRow[], now: number): void {
  const existing = db.prepare('SELECT 1 FROM player_daily WHERE player_id = ? AND day = ?');
  const insert = db.prepare(`
    INSERT INTO player_daily (
      player_id, day, drill, total_mined, processed, deposited, contribution, active, baseline, last_active_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(player_id, day) DO UPDATE SET
      drill = excluded.drill,
      total_mined = excluded.total_mined,
      processed = excluded.processed,
      deposited = excluded.deposited,
      contribution = excluded.contribution,
      last_active_at = excluded.last_active_at
  `);
  const write = db.transaction((players: AdminPlayerRow[]) => {
    for (const player of players) {
      const day = dayOf(player.lastActiveAt);
      const known = existing.get(player.id, day);
      insert.run(
        player.id,
        day,
        player.drill,
        player.totalMined,
        player.processed,
        player.deposited,
        player.contribution,
        known ? 0 : 1,
        player.lastActiveAt
      );
    }
  });
  write(rows);
}

/**
 * Пересчитывает агрегаты за день: активность, новые игроки и дельты накопленных счётчиков.
 * Дельта считается как разница со срезом предыдущего дня; базовые строки в дельту не входят.
 */
interface DailyAggregateRow {
  player_id: string;
  day: number;
  total_mined: number;
  processed: number;
  deposited: number;
  contribution: number;
}

export function recomputeDailyAggregates(db: Db, day: number, game?: GameResponse | null, now?: number): void {
  const players = db.prepare('SELECT * FROM mirror_players').all() as Record<string, number>[];
  const dayStart = day * DAY_MS;
  const dayEnd = dayStart + DAY_MS;
  const activeIds = new Set(
    (db.prepare('SELECT player_id FROM player_daily WHERE day = ? AND active = 1').all(day) as { player_id: string }[]).map(
      (row) => row.player_id
    )
  );
  // Дельта за день считается от предыдущего наблюдения игрока: он мог не заходить
  // несколько дней подряд, и тогда его вклад в этот день виден целиком.
  const deltas = new Map<string, { mined: number; processed: number; deposited: number; contribution: number }>();
  let previousRow: DailyAggregateRow | undefined;
  for (const row of db
    .prepare(
      `SELECT player_id, day, total_mined, processed, deposited, contribution
       FROM player_daily ORDER BY player_id, day`
    )
    .all() as DailyAggregateRow[]) {
    if (previousRow && previousRow.player_id === row.player_id) {
      const delta = {
        mined: Math.max(0, row.total_mined - previousRow.total_mined),
        processed: Math.max(0, row.processed - previousRow.processed),
        deposited: Math.max(0, row.deposited - previousRow.deposited),
        contribution: Math.max(0, row.contribution - previousRow.contribution)
      };
      if (row.day === day) {
        const current = deltas.get(row.player_id) ?? { mined: 0, processed: 0, deposited: 0, contribution: 0 };
        current.mined += delta.mined;
        current.processed += delta.processed;
        current.deposited += delta.deposited;
        current.contribution += delta.contribution;
        deltas.set(row.player_id, current);
      }
    }
    previousRow = row;
  }

  let active1d = 0;
  let active7d = 0;
  let newPlayers = 0;
  let mined = 0;
  let processed = 0;
  let deposited = 0;
  let contribution = 0;
  let taps = 0;
  const weekStart = (day - 6) * DAY_MS;
  const factionAgg = new Map<string, { players: number; active: number; mined: number; deposited: number; contribution: number }>();

  for (const player of players) {
    const faction = String(player.faction);
    const createdAt = Number(player.created_at);
    const lastActiveAt = Number(player.last_active_at);
    const bucket = factionAgg.get(faction) ?? { players: 0, active: 0, mined: 0, deposited: 0, contribution: 0 };
    bucket.players += 1;
    if (createdAt >= dayStart && createdAt < dayEnd) newPlayers += 1;
    if (activeIds.has(String(player.id))) {
      active1d += 1;
      bucket.active += 1;
      taps += Number(player.daily_taps);
      const delta = deltas.get(String(player.id));
      if (delta) {
        mined += delta.mined;
        processed += delta.processed;
        deposited += delta.deposited;
        contribution += delta.contribution;
        bucket.mined += delta.mined;
        bucket.deposited += delta.deposited;
        bucket.contribution += delta.contribution;
      }
    }
    if (lastActiveAt >= weekStart && lastActiveAt < dayEnd) active7d += 1;
    factionAgg.set(faction, bucket);
  }

  db.prepare(
    `INSERT INTO daily_overview (day, players_total, active_1d, active_7d, new_players, mined, processed, deposited, contribution, taps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(day) DO UPDATE SET
       players_total = excluded.players_total,
       active_1d = excluded.active_1d,
       active_7d = excluded.active_7d,
       new_players = excluded.new_players,
       mined = excluded.mined,
       processed = excluded.processed,
       deposited = excluded.deposited,
       contribution = excluded.contribution,
       taps = excluded.taps`
  ).run(day, players.length, active1d, active7d, newPlayers, mined, processed, deposited, contribution, taps);

  // Остатки фракций из состояния игры: котёл, очки сезона, число игроков на буре-5.
  const gameFactions = new Map((game?.factions ?? []).map((item) => [item.id, item]));

  // Остатки относятся к тому дню, в который их отдал игровой сервер: за прошлый день
  // сегодняшний котёл записывать нельзя, там сохраняется прежнее значение.
  const useGameStocks = game !== undefined && game !== null && now !== undefined && day === dayOf(now);

  // Фракция из состояния игры без игроков в зеркале тоже получает строку истории:
  // в таблице сравнения она видна со своим котлом, а без строки история была бы пустой.
  for (const id of gameFactions.keys()) {
    if (!factionAgg.has(id)) {
      factionAgg.set(id, { players: 0, active: 0, mined: 0, deposited: 0, contribution: 0 });
    }
  }

  for (const [faction, bucket] of factionAgg) {
    // Котёл, очки сезона и число игроков на буре-5 — остатки, а не потоки:
    // их значение даёт состояние игры. Если состояния нет или в нём нет этой фракции,
    // прежнее значение строки сохраняется — пересчёт не обнуляет собранную историю.
    const gameState = gameFactions.get(faction);
    const previous = db.prepare('SELECT pot, season_score, drill5 FROM daily_faction WHERE day = ? AND faction = ?').get(
      day,
      faction
    ) as { pot: number; season_score: number; drill5: number } | undefined;
    db.prepare(
      `INSERT INTO daily_faction (day, faction, players, active, mined, deposited, contribution, pot, season_score, drill5)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(day, faction) DO UPDATE SET
         players = excluded.players,
         active = excluded.active,
         mined = excluded.mined,
         deposited = excluded.deposited,
         contribution = excluded.contribution,
         pot = excluded.pot,
         season_score = excluded.season_score,
         drill5 = excluded.drill5`
    ).run(
      day,
      faction,
      bucket.players,
      bucket.active,
      bucket.mined,
      bucket.deposited,
      bucket.contribution,
      useGameStocks ? (gameState?.pot ?? previous?.pot ?? 0) : (previous?.pot ?? 0),
      useGameStocks ? (gameState?.seasonScore ?? previous?.season_score ?? 0) : (previous?.season_score ?? 0),
      useGameStocks ? (gameState?.drill5Count ?? previous?.drill5 ?? 0) : (previous?.drill5 ?? 0)
    );
  }
}

/** Сохраняет состояние игры (котёл, сезон, ЧВ) в зеркало. */
export function saveGameState(db: Db, game: GameResponse, now: number): void {
  const write = db.prepare(
    'INSERT INTO game_state (key, value, synced_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, synced_at = excluded.synced_at'
  );
  const save = db.transaction(() => {
    write.run('game', JSON.stringify(game), now);
    for (const faction of game.factions) {
      write.run(`faction:${faction.id}`, JSON.stringify(faction), now);
    }
  });
  save();
}

/**
 * Полный цикл синхронизации: тянет состояние игры и снапшот игроков, раскладывает их
 * в зеркало и дневные срезы, пересчитывает агрегаты за текущий день.
 */
export async function runSync(db: Db, upstream: Upstream, now: number, options: { full?: boolean } = {}): Promise<SyncState> {
  const state = readSyncState(db);
  const full = options.full === true || state.lastFullSyncAt === 0 || now - state.lastFullSyncAt >= DAY_MS;
  const since = full ? null : state.lastSyncAt || null;
  // Окно синхронизации фиксируется до обхода страниц: игрок, активный во время
  // обхода, попадёт в следующее окно, а не потеряется между страницами.
  const until = now;
  try {
    const game = await upstream.game();
    saveGameState(db, game, now);
    // Изменённых игроков может быть больше одной страницы — забираем всё постранично,
    // иначе часть игроков молча выпадет из инкрементальной синхронизации.
    const rows: AdminPlayerRow[] = [];
    let total = 0;
    for (;;) {
      const page = await upstream.snapshot(since, until, 5000, rows.length);
      rows.push(...page.players);
      total = page.total;
      if (page.players.length === 0 || rows.length >= total) break;
    }
    upsertPlayers(db, rows, now);
    recordDaily(db, rows, now);
    recomputeDailyAggregates(db, dayOf(now), game, now);
    const historySince = state.historySince ?? dayOf(now);
    writeState(db, 'historySince', String(historySince));
    writeState(db, 'lastSyncAt', String(until));
    if (full) writeState(db, 'lastFullSyncAt', String(now));
    writeState(db, 'players', String(total));
    writeState(db, 'lastError', '');
    writeState(db, 'lastErrorAt', '0');
    return readSyncState(db);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeState(db, 'lastError', message);
    writeState(db, 'lastErrorAt', String(now));
    return readSyncState(db);
  }
}
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/ingest.test.ts`
Expected: PASS — 5 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add apps/admin/server/ingest.ts apps/admin/test/ingest.test.ts
git commit -m "feat(admin): синхронизация снапшотов и дневные срезы"
```

### Task 5: Метрики, когорты и сегменты

**Files:**
- Create: `apps/admin/server/metrics.ts`
- Create: `apps/admin/test/metrics.test.ts`

**Interfaces:**
- Consumes: `Db` из `apps/admin/server/db.ts`; `dayOf` из `apps/admin/server/ingest.ts`.
- Produces:
  - `SegmentId` — `'new' | 'veteran_slow' | 'slow_progress' | 'dormant_30d' | 'dormant_7d' | 'at_risk' | 'active' | 'regular'`.
  - `SEGMENT_LABELS: Record<SegmentId, string>` — подписи сегментов по-русски.
  - `PlayerMetrics` — `{ ageDays, daysSinceLastSeen, activeDays30, drillPerDay, minedPerDay, depositedPerDay, progressIndex, churnRisk, segment, estimated }`.
  - `PlayerView` — строка зеркала, развёрнутая в camelCase, с полем `metrics`.
  - `computeMetrics(db: Db, now: number): { players: PlayerView[]; historyDays: number }`.
  - `readPlayerViews(db: Db, now: number): { players: PlayerView[]; historyDays: number }` — с кэшем на 60 секунд.
  - `invalidateMetricsCache(): void` — сброс кэша после синхронизации.

**Решения контроллера (задача 5, по итогам ревью коммита 5b85a67):**

1. Бриф противоречил сам себе в двух фикстурах теста; исправлены фикстуры, формулы реализации не менялись: (a) зеркало сеялось с `total_mined = 0` при дневных срезах 100 и 300 — в жизни невозможно (зеркало хранит последнее состояние игрока, его итоги не могут быть меньше итогов последнего среза), ожидание `minedPerDay = 100` достижимо только при согласованной фикстуре; (b) `progressIndex` — перцентиль прогресса внутри когорты, одиночный игрок всегда медиана (50), поэтому тест `veteran_slow` моделирует когорту из 12 игроков. `percentileRank` и `segmentOf` остаются как в брифе.
2. Кэш `readPlayerViews` привязан к базе: запись кэша хранится в `WeakMap` по экземпляру `Db`, `invalidateMetricsCache()` очищает кэши всех баз. Прежний вариант (один модульный кэш) отдавал данные чужой базы.
3. Дополнительно покрыты тестами `readPlayerViews` и `invalidateMetricsCache`: кэш, TTL 60 секунд, отсутствие утечки данных между базами.

- [ ] **Step 1: Написать падающий тест `apps/admin/test/metrics.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { openDb, type Db } from '../server/db';
import { dayOf } from '../server/ingest';
import { computeMetrics } from '../server/metrics';

const NOW = Date.UTC(2026, 0, 31, 12);
const DAY = 86_400_000;

interface Seed {
  id: string;
  faction?: string;
  createdAt?: number;
  lastActiveAt?: number;
  drill?: number;
  totalMined?: number;
  deposited?: number;
  contribution?: number;
  logins30d?: number;
}

function seed(db: Db, player: Seed): void {
  const createdAt = player.createdAt ?? NOW - 40 * DAY;
  const lastActiveAt = player.lastActiveAt ?? NOW;
  db.prepare(
    `INSERT INTO mirror_players (
       id, name, platform, faction, created_at, last_active_at, drill, pending_drill, radar,
       processor_auto, processor_smelt, storage, reactor, comm, teleport,
       total_mined, total_stock, rare_mined, mined_by_level, stock_by_level,
       processed, deposited, contribution, daily_streak, daily_day, daily_taps, daily_mined,
       daily_processed, daily_deposited, daily_commands, enhancer_count, enhancer_power, weapons, logins_30d, synced_at
     ) VALUES (?, ?, 'tg', ?, ?, ?, ?, 0, 1, 1, 1, 1, 1, 1, 1, ?, 0, 0, '{}', '{}', 0, ?, ?, 0, ?, 0, 0, 0, 0, 0, 0, 0, '[]', ?, ?)`
  ).run(
    player.id,
    `Игрок ${player.id}`,
    player.faction ?? 'crystal',
    createdAt,
    lastActiveAt,
    player.drill ?? 2,
    player.totalMined ?? 0,
    player.deposited ?? 0,
    player.contribution ?? 0,
    dayOf(NOW),
    player.logins30d ?? 0,
    NOW
  );
}

function seedDaily(db: Db, player: Seed, daysAgo: number, drill: number, mined: number, deposited: number): void {
  db.prepare(
    `INSERT INTO player_daily (player_id, day, drill, total_mined, processed, deposited, contribution, active, baseline, last_active_at)
     VALUES (?, ?, ?, ?, 0, ?, 0, 1, 0, ?)`
  ).run(player.id, dayOf(NOW) - daysAgo, drill, mined, deposited, NOW - daysAgo * DAY);
}

function setHistory(db: Db, days: number): void {
  db.prepare('INSERT OR REPLACE INTO sync_state (key, value) VALUES (?, ?)').run('historySince', String(dayOf(NOW) - days));
}

describe('метрики', () => {
  it('считает возраст и давность последнего захода', () => {
    const db = openDb(':memory:');
    seed(db, { id: 'p1', createdAt: NOW - 40 * DAY, lastActiveAt: NOW - 3 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.ageDays).toBe(40);
    expect(players[0].metrics.daysSinceLastSeen).toBe(3);
  });

  it('считает активные дни по дневным срезам', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1' });
    seedDaily(db, { id: 'p1' }, 2, 2, 100, 10);
    seedDaily(db, { id: 'p1' }, 5, 1, 50, 5);
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.activeDays30).toBe(2);
  });

  it('скорость прогресса считается по дельте за окно', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1', drill: 5 });
    seedDaily(db, { id: 'p1' }, 10, 3, 100, 10);
    seedDaily(db, { id: 'p1' }, 2, 5, 300, 40);
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.drillPerDay).toBe(1);
    expect(players[0].metrics.minedPerDay).toBe(100);
  });

  it('показывает оценку, пока истории меньше окна', () => {
    const db = openDb(':memory:');
    setHistory(db, 2);
    seed(db, { id: 'p1', drill: 4, createdAt: NOW - 4 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.estimated).toBe(true);
    expect(players[0].metrics.drillPerDay).toBe(1);
  });

  it('неактивного игрока относит к dormant_30d', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1', lastActiveAt: NOW - 31 * DAY });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.segment).toBe('dormant_30d');
    expect(players[0].metrics.activeDays30).toBe(0);
  });

  it('давно играющего, но редко заходящего относит к veteran_slow', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'p1', createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 8 * DAY, drill: 1 });
    const { players } = computeMetrics(db, NOW);
    expect(players[0].metrics.segment).toBe('veteran_slow');
  });

  it('progressIndex выше у быстрого игрока внутри когорты', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    for (let i = 0; i < 12; i++) {
      seed(db, { id: `slow-${i}`, createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 9 * DAY, drill: 1 });
      seed(db, { id: `fast-${i}`, createdAt: NOW - 60 * DAY, lastActiveAt: NOW, drill: 5 });
    }
    const { players } = computeMetrics(db, NOW);
    const slow = players.find((player) => player.id === 'slow-0')!.metrics;
    const fast = players.find((player) => player.id === 'fast-0')!.metrics;
    expect(fast.progressIndex).toBeGreaterThan(slow.progressIndex);
    expect(slow.progressIndex).toBeLessThan(50);
  });

  it('churnRisk растёт у давно не заходившего игрока', () => {
    const db = openDb(':memory:');
    setHistory(db, 40);
    seed(db, { id: 'fresh', lastActiveAt: NOW });
    seed(db, { id: 'gone', createdAt: NOW - 60 * DAY, lastActiveAt: NOW - 20 * DAY });
    const { players } = computeMetrics(db, NOW);
    const fresh = players.find((player) => player.id === 'fresh')!.metrics;
    const gone = players.find((player) => player.id === 'gone')!.metrics;
    expect(gone.churnRisk).toBeGreaterThan(fresh.churnRisk);
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bunx vitest run apps/admin/test/metrics.test.ts`
Expected: FAIL — `Cannot find module '../server/metrics'`.

- [ ] **Step 3: Написать `apps/admin/server/metrics.ts`**

```ts
import type { Db } from './db';
import { dayOf } from './ingest';

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
const COHORT_MIN = 10;

export type SegmentId =
  | 'new'
  | 'veteran_slow'
  | 'slow_progress'
  | 'dormant_30d'
  | 'dormant_7d'
  | 'at_risk'
  | 'active'
  | 'regular';

export const SEGMENT_LABELS: Record<SegmentId, string> = {
  new: 'Новичок',
  veteran_slow: 'Давно играет, редко заходит',
  slow_progress: 'Медленный прогресс',
  dormant_30d: 'Не заходил 30+ дней',
  dormant_7d: 'Не заходил 7+ дней',
  at_risk: 'Риск оттока',
  active: 'Активный',
  regular: 'Обычный'
};

export interface PlayerMetrics {
  ageDays: number;
  daysSinceLastSeen: number;
  activeDays30: number;
  drillPerDay: number;
  minedPerDay: number;
  depositedPerDay: number;
  progressIndex: number;
  churnRisk: number;
  segment: SegmentId;
  /** Метрики скорости посчитаны по неполному окну — это оценка, а не точные данные. */
  estimated: boolean;
}

export interface PlayerView {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  logins30d: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  weapons: string[];
  metrics: PlayerMetrics;
}

interface MirrorRow {
  id: string;
  name: string;
  platform: string;
  faction: string;
  created_at: number;
  last_active_at: number;
  drill: number;
  pending_drill: number;
  radar: number;
  processor_auto: number;
  processor_smelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  total_mined: number;
  total_stock: number;
  rare_mined: number;
  processed: number;
  deposited: number;
  contribution: number;
  daily_streak: number;
  daily_taps: number;
  daily_mined: number;
  daily_processed: number;
  daily_deposited: number;
  logins_30d: number;
  mined_by_level: string;
  stock_by_level: string;
  weapons: string;
}

interface DailyRow {
  player_id: string;
  day: number;
  drill: number;
  total_mined: number;
  deposited: number;
  active: number;
  baseline: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function ageBucket(ageDays: number): number {
  if (ageDays <= 3) return 0;
  if (ageDays <= 14) return 1;
  if (ageDays <= 60) return 2;
  return 3;
}

/** Перцентиль значения в отсортированном массиве: доля значений не больше заданного. */
function percentileRank(sorted: number[], value: number): number {
  const n = sorted.length;
  if (n === 0) return 50;
  let low = 0;
  let high = n;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  const lower = low;
  let equal = 0;
  while (low + equal < n && sorted[low + equal] === value) equal += 1;
  return ((lower + equal / 2) / n) * 100;
}

function segmentOf(metrics: Omit<PlayerMetrics, 'segment'>): SegmentId {
  if (metrics.ageDays <= 3) return 'new';
  if (metrics.ageDays >= 14 && metrics.daysSinceLastSeen >= 7 && metrics.progressIndex < 30) return 'veteran_slow';
  if (metrics.ageDays >= 7 && metrics.progressIndex < 25) return 'slow_progress';
  if (metrics.daysSinceLastSeen >= 30) return 'dormant_30d';
  if (metrics.daysSinceLastSeen >= 7) return 'dormant_7d';
  if (metrics.churnRisk >= 60) return 'at_risk';
  if (metrics.daysSinceLastSeen <= 1) return 'active';
  return 'regular';
}

/** Пересчитывает метрики всех игроков зеркала. */
export function computeMetrics(db: Db, now: number): { players: PlayerView[]; historyDays: number } {
  const rows = db.prepare('SELECT * FROM mirror_players').all() as MirrorRow[];
  const historyRow = db.prepare("SELECT value FROM sync_state WHERE key = 'historySince'").get() as
    | { value: string }
    | undefined;
  const historySince = historyRow ? Number(historyRow.value) : null;
  const historyDays = historySince === null ? 0 : Math.max(0, dayOf(now) - historySince);

  const windowStart = dayOf(now) - WINDOW_DAYS + 1;
  const daily = db
    .prepare(
      `SELECT player_id, day, drill, total_mined, deposited, active, baseline
       FROM player_daily WHERE day >= ? ORDER BY player_id, day`
    )
    .all(windowStart) as DailyRow[];

  const byPlayer = new Map<string, DailyRow[]>();
  for (const row of daily) {
    const list = byPlayer.get(row.player_id) ?? [];
    list.push(row);
    byPlayer.set(row.player_id, list);
  }

  const views: PlayerView[] = rows.map((row) => {
    const ageDays = Math.max(0, Math.floor((now - row.created_at) / DAY_MS));
    const daysSinceLastSeen = Math.max(0, Math.floor((now - row.last_active_at) / DAY_MS));
    const history = byPlayer.get(row.id) ?? [];
    const activeDays = history.filter((entry) => entry.active === 1).length;
    const first = history[0];
    const estimated = historyDays < WINDOW_DAYS;

    let drillPerDay: number;
    let minedPerDay: number;
    let depositedPerDay: number;
    let activeDays30 = activeDays;

    if (history.length > 0) {
      const denominator = Math.max(1, activeDays);
      drillPerDay = (row.drill - first.drill) / denominator;
      minedPerDay = (row.total_mined - first.total_mined) / denominator;
      depositedPerDay = (row.deposited - first.deposited) / denominator;
    } else if (historyDays >= WINDOW_DAYS) {
      // Окно закрыто и игрок не появлялся — он не активен, прогресса не было.
      drillPerDay = 0;
      minedPerDay = 0;
      depositedPerDay = 0;
      activeDays30 = 0;
    } else {
      // Истории пока мало: оцениваем по накопленным итогам и суткам в игре.
      const denominator = Math.max(1, ageDays);
      drillPerDay = row.drill / denominator;
      minedPerDay = row.total_mined / denominator;
      depositedPerDay = row.deposited / denominator;
      activeDays30 = Math.min(row.logins_30d, WINDOW_DAYS);
    }

    return {
      id: row.id,
      name: row.name,
      platform: row.platform,
      faction: row.faction,
      createdAt: row.created_at,
      lastActiveAt: row.last_active_at,
      drill: row.drill,
      pendingDrill: row.pending_drill,
      radar: row.radar,
      processorAuto: row.processor_auto,
      processorSmelt: row.processor_smelt,
      storage: row.storage,
      reactor: row.reactor,
      comm: row.comm,
      teleport: row.teleport,
      totalMined: row.total_mined,
      totalStock: row.total_stock,
      rareMined: row.rare_mined,
      processed: row.processed,
      deposited: row.deposited,
      contribution: row.contribution,
      dailyStreak: row.daily_streak,
      dailyTaps: row.daily_taps,
      dailyMined: row.daily_mined,
      dailyProcessed: row.daily_processed,
      dailyDeposited: row.daily_deposited,
      logins30d: row.logins_30d,
      minedByLevel: parseJson<Record<string, number>>(row.mined_by_level, {}),
      stockByLevel: parseJson<Record<string, number>>(row.stock_by_level, {}),
      weapons: parseJson<string[]>(row.weapons, []),
      metrics: {
        ageDays,
        daysSinceLastSeen,
        activeDays30,
        drillPerDay,
        minedPerDay,
        depositedPerDay,
        progressIndex: 0,
        churnRisk: 0,
        segment: 'regular',
        estimated
      }
    };
  });

  // Когорты: фракция × возрастной бакет. Малые когорты укрупняются до фракции, затем до общей выборки.
  const cohortOf = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const view of views) {
    const key = `${view.faction}:${ageBucket(view.metrics.ageDays)}`;
    cohortOf.set(view.id, key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const factionCounts = new Map<string, number>();
  for (const view of views) factionCounts.set(view.faction, (factionCounts.get(view.faction) ?? 0) + 1);

  const groups = new Map<string, PlayerView[]>();
  for (const view of views) {
    const bucket = cohortOf.get(view.id)!;
    const faction = view.faction;
    const key =
      (counts.get(bucket) ?? 0) >= COHORT_MIN
        ? bucket
        : (factionCounts.get(faction) ?? 0) >= COHORT_MIN
          ? faction
          : '*';
    const list = groups.get(key) ?? [];
    list.push(view);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    const drills = group.map((view) => view.drill).sort((a, b) => a - b);
    const mined = group.map((view) => view.metrics.minedPerDay).sort((a, b) => a - b);
    const deposited = group.map((view) => view.metrics.depositedPerDay).sort((a, b) => a - b);
    for (const view of group) {
      const progressIndex =
        (percentileRank(drills, view.drill) +
          percentileRank(mined, view.metrics.minedPerDay) +
          percentileRank(deposited, view.metrics.depositedPerDay)) /
        3;
      view.metrics.progressIndex = Math.round(progressIndex);
      const staleness = clamp(view.metrics.daysSinceLastSeen / 14, 0, 1);
      const inactivity = clamp(1 - view.metrics.activeDays30 / WINDOW_DAYS, 0, 1);
      const slow = view.metrics.ageDays >= 7 ? clamp(1 - view.metrics.progressIndex / 100, 0, 1) : 0;
      view.metrics.churnRisk = Math.round(100 * (0.45 * staleness + 0.35 * inactivity + 0.2 * slow));
      view.metrics.segment = segmentOf(view.metrics);
    }
  }

  return { players: views, historyDays };
}

/** Запись кэша метрик одной базы. */
type MetricsCache = { at: number; players: PlayerView[]; historyDays: number };

/**
 * Кэш живёт по экземпляру базы: у разных баз свои игроки и свой TTL.
 * Общий кэш отдавал бы экрану данные чужой базы, пока не истекла минута.
 */
let cache = new WeakMap<Db, MetricsCache>();

/** Кэш метрик на минуту: пересчёт при каждом запросе не нужен, после синхронизации кэш сбрасывается. */
export function readPlayerViews(db: Db, now: number): { players: PlayerView[]; historyDays: number } {
  const cached = cache.get(db);
  if (cached && now - cached.at < 60_000) return { players: cached.players, historyDays: cached.historyDays };
  const result = computeMetrics(db, now);
  cache.set(db, { at: now, players: result.players, historyDays: result.historyDays });
  return result;
}

/** Сброс кэша всех баз — после синхронизации зеркало изменилось. */
export function invalidateMetricsCache(): void {
  cache = new WeakMap<Db, MetricsCache>();
}
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/metrics.test.ts`
Expected: PASS — 11 тестов (7 из брифа плюс 3 на кэш и регрессию на чужую базу).

- [ ] **Step 5: Закоммитить**

```bash
git add apps/admin/server/metrics.ts apps/admin/test/metrics.test.ts
git commit -m "feat(admin): метрики игроков, когорты и сегменты"
```

---

### Task 6: Фильтры, сортировка, пагинация и CSV

**Files:**
- Create: `apps/admin/server/queries.ts`
- Create: `apps/admin/test/queries.test.ts`

**Interfaces:**
- Consumes: `PlayerView` из `apps/admin/server/metrics.ts`.
- Produces:
  - `Range` — `{ min?: number; max?: number }`.
  - `PlayerFilters` — набор фильтров по всем параметрам игрока.
  - `parseFilters(query: Record<string, unknown>): PlayerFilters` — разбор query-параметров.
  - `matchesFilters(view: PlayerView, filters: PlayerFilters): boolean`.
  - `queryPlayers(players, filters, sort, dir, page, pageSize): { rows; total; page; pageSize }`.
  - `selectPlayers(players, filters, sort, dir): PlayerView[]` — вся отфильтрованная и отсортированная выборка без пагинации (для выгрузки CSV).
  - `toCsv(players: PlayerView[]): string` — CSV с разделителем `;` и BOM.

**Решения контроллера (задача 6, по итогам ревью коммита 354f71a):**

1. Код брифа не компилировался под `strict: true` (индексированная запись `filters[field] = …` → TS2322): типы исправлены без изменения поведения, `Range` и `PlayerFilters` остались как в брифе.
2. `parseFilters` принимает и единственное, и множественное число (`faction`/`factions`, `platform`/`platforms`, `segment`/`segments`); в `PlayerFilters` ключи всегда во множественном числе. Канон для HTTP-слоя (задачи 7 и 9) — множественное число.
3. `queries.ts` ре-экспортирует тип `PlayerView` (`export type { PlayerView }`) — тест брифа импортирует его оттуда.
4. Выгрузка CSV не ограничена размером страницы: добавлена `selectPlayers(players, filters, sort, dir): PlayerView[]` — вся отфильтрованная и отсортированная выборка без пагинации. `queryPlayers` сохраняет клэмп в 500 строк для постраничного списка и переиспользует `selectPlayers` внутри себя. Роут `/players.csv` (задача 7) вызывает `selectPlayers` и `toCsv`, а не `queryPlayers` с `pageSize = 100000`: иначе выгрузка молча обрезалась до 500 строк.
5. В `SORTABLE` добавлен ключ `lastActiveAt` — колонка «Активность» в таблице задачи 9 сортируема, иначе запрос молча откатывался на `contribution`.
6. Устойчивость разбора: `toList` принимает массив query-параметров (Express отдаёт `?factions=a&factions=b` массивом), `toNumber` принимает только десятичные числа (`0x10`, `1e3` — не границы), `matchesFilters` приводит искомую строку к нижнему регистру, `csvCell` экранирует и `\r` наряду с `"`, `;` и `\n`.
7. Код в шаге 3 ниже — базовая версия; перечисленные выше решения обязательны к применению поверх неё.

- [ ] **Step 1: Написать падающий тест `apps/admin/test/queries.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import { matchesFilters, parseFilters, queryPlayers, toCsv, type PlayerView } from '../server/queries';

function view(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: 0,
    lastActiveAt: 0,
    drill: 2,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    logins30d: 5,
    minedByLevel: {},
    stockByLevel: {},
    weapons: [],
    metrics: {
      ageDays: 10,
      daysSinceLastSeen: 1,
      activeDays30: 5,
      drillPerDay: 0.5,
      minedPerDay: 100,
      depositedPerDay: 20,
      progressIndex: 60,
      churnRisk: 10,
      segment: 'regular',
      estimated: false
    },
    ...overrides
  };
}

describe('фильтры', () => {
  it('разбирает диапазоны и списки из query', () => {
    const filters = parseFilters({
      faction: 'crystal,vortex',
      ageDaysMin: '5',
      ageDaysMax: '30',
      q: 'ivan'
    });
    expect(filters.factions).toEqual(['crystal', 'vortex']);
    expect(filters.ageDays?.min).toBe(5);
    expect(filters.ageDays?.max).toBe(30);
    expect(filters.q).toBe('ivan');
  });

  it('фильтрует по фракции', () => {
    expect(matchesFilters(view(), { factions: ['crystal'] })).toBe(true);
    expect(matchesFilters(view(), { factions: ['shadow'] })).toBe(false);
  });

  it('фильтрует по диапазону чисел', () => {
    expect(matchesFilters(view(), { totalMined: { min: 500 } })).toBe(true);
    expect(matchesFilters(view(), { totalMined: { min: 2000 } })).toBe(false);
    expect(matchesFilters(view(), { drill: { max: 2 } })).toBe(true);
  });

  it('фильтрует по сегменту и риску оттока', () => {
    expect(matchesFilters(view(), { segments: ['regular'] })).toBe(true);
    expect(matchesFilters(view(), { segments: ['dormant_7d'] })).toBe(false);
    expect(matchesFilters(view(), { churnRisk: { min: 60 } })).toBe(false);
  });

  it('ищет по имени', () => {
    expect(matchesFilters(view({ name: 'Иван' }), { q: 'иван' })).toBe(true);
    expect(matchesFilters(view({ name: 'Иван' }), { q: 'пётр' })).toBe(false);
  });

  it('сортирует и разбивает на страницы', () => {
    const players = [
      view({ id: 'a', totalMined: 10 }),
      view({ id: 'b', totalMined: 30 }),
      view({ id: 'c', totalMined: 20 })
    ];
    const result = queryPlayers(players, {}, 'totalMined', 'desc', 1, 2);
    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.id)).toEqual(['b', 'c']);
  });

  it('CSV содержит заголовок и строки', () => {
    const csv = toCsv([view()]);
    expect(csv).toContain('id;name;faction');
    expect(csv).toContain('p1');
  });
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `bunx vitest run apps/admin/test/queries.test.ts`
Expected: FAIL — `Cannot find module '../server/queries'`.

- [ ] **Step 3: Написать `apps/admin/server/queries.ts`**

```ts
import type { PlayerView } from './metrics';

export interface Range {
  min?: number;
  max?: number;
}

export interface PlayerFilters {
  q?: string;
  platforms?: string[];
  factions?: string[];
  segments?: string[];
  ageDays?: Range;
  daysSinceLastSeen?: Range;
  churnRisk?: Range;
  drill?: Range;
  radar?: Range;
  storage?: Range;
  reactor?: Range;
  comm?: Range;
  teleport?: Range;
  processorAuto?: Range;
  processorSmelt?: Range;
  totalMined?: Range;
  totalStock?: Range;
  rareMined?: Range;
  processed?: Range;
  deposited?: Range;
  contribution?: Range;
  activeDays30?: Range;
  dailyStreak?: Range;
  dailyTaps?: Range;
  dailyMined?: Range;
  dailyProcessed?: Range;
  dailyDeposited?: Range;
  logins30d?: Range;
  drillPerDay?: Range;
  minedPerDay?: Range;
  depositedPerDay?: Range;
}

/** Числовые фильтры: пары «полеMin»/«полеMax». */
const RANGE_FIELDS: (keyof PlayerFilters)[] = [
  'ageDays',
  'daysSinceLastSeen',
  'churnRisk',
  'drill',
  'radar',
  'storage',
  'reactor',
  'comm',
  'teleport',
  'processorAuto',
  'processorSmelt',
  'totalMined',
  'totalStock',
  'rareMined',
  'processed',
  'deposited',
  'contribution',
  'activeDays30',
  'dailyStreak',
  'dailyTaps',
  'dailyMined',
  'dailyProcessed',
  'dailyDeposited',
  'logins30d',
  'drillPerDay',
  'minedPerDay',
  'depositedPerDay'
];

const LIST_FIELDS: (keyof PlayerFilters)[] = ['platforms', 'factions', 'segments'];

function toNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toList(value: unknown): string[] | undefined {
  if (typeof value !== 'string' || value === '') return undefined;
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  return items.length > 0 ? items : undefined;
}

/** Разбирает query-параметры в набор фильтров. */
export function parseFilters(query: Record<string, unknown>): PlayerFilters {
  const filters: PlayerFilters = {};
  const q = query.q;
  if (typeof q === 'string' && q.trim() !== '') filters.q = q.trim().toLowerCase();
  for (const field of LIST_FIELDS) {
    const list = toList(query[field]);
    if (list) filters[field] = list;
  }
  for (const field of RANGE_FIELDS) {
    const min = toNumber(query[`${field}Min`]);
    const max = toNumber(query[`${field}Max`]);
    if (min !== undefined || max !== undefined) filters[field] = { min, max };
  }
  return filters;
}

function inRange(value: number, range: Range | undefined): boolean {
  if (!range) return true;
  if (range.min !== undefined && value < range.min) return false;
  if (range.max !== undefined && value > range.max) return false;
  return true;
}

/** Проверяет, что игрок подходит под все фильтры. */
export function matchesFilters(view: PlayerView, filters: PlayerFilters): boolean {
  if (filters.q) {
    const needle = filters.q;
    if (!view.name.toLowerCase().includes(needle) && !view.id.toLowerCase().includes(needle)) return false;
  }
  if (filters.platforms && !filters.platforms.includes(view.platform)) return false;
  if (filters.factions && !filters.factions.includes(view.faction)) return false;
  if (filters.segments && !filters.segments.includes(view.metrics.segment)) return false;
  const metrics = view.metrics;
  const checks: [number, Range | undefined][] = [
    [metrics.ageDays, filters.ageDays],
    [metrics.daysSinceLastSeen, filters.daysSinceLastSeen],
    [metrics.churnRisk, filters.churnRisk],
    [view.drill, filters.drill],
    [view.radar, filters.radar],
    [view.storage, filters.storage],
    [view.reactor, filters.reactor],
    [view.comm, filters.comm],
    [view.teleport, filters.teleport],
    [view.processorAuto, filters.processorAuto],
    [view.processorSmelt, filters.processorSmelt],
    [view.totalMined, filters.totalMined],
    [view.totalStock, filters.totalStock],
    [view.rareMined, filters.rareMined],
    [view.processed, filters.processed],
    [view.deposited, filters.deposited],
    [view.contribution, filters.contribution],
    [metrics.activeDays30, filters.activeDays30],
    [view.dailyStreak, filters.dailyStreak],
    [view.dailyTaps, filters.dailyTaps],
    [view.dailyMined, filters.dailyMined],
    [view.dailyProcessed, filters.dailyProcessed],
    [view.dailyDeposited, filters.dailyDeposited],
    [view.logins30d, filters.logins30d],
    [metrics.drillPerDay, filters.drillPerDay],
    [metrics.minedPerDay, filters.minedPerDay],
    [metrics.depositedPerDay, filters.depositedPerDay]
  ];
  for (const [value, range] of checks) {
    if (!inRange(value, range)) return false;
  }
  return true;
}

/** Значение колонки для сортировки. */
export const SORTABLE: Record<string, (view: PlayerView) => number | string> = {
  id: (view) => view.id,
  name: (view) => view.name,
  faction: (view) => view.faction,
  platform: (view) => view.platform,
  segment: (view) => view.metrics.segment,
  createdAt: (view) => view.createdAt,
  ageDays: (view) => view.metrics.ageDays,
  daysSinceLastSeen: (view) => view.metrics.daysSinceLastSeen,
  activeDays30: (view) => view.metrics.activeDays30,
  drill: (view) => view.drill,
  radar: (view) => view.radar,
  totalMined: (view) => view.totalMined,
  totalStock: (view) => view.totalStock,
  rareMined: (view) => view.rareMined,
  processed: (view) => view.processed,
  deposited: (view) => view.deposited,
  contribution: (view) => view.contribution,
  dailyStreak: (view) => view.dailyStreak,
  drillPerDay: (view) => view.metrics.drillPerDay,
  minedPerDay: (view) => view.metrics.minedPerDay,
  depositedPerDay: (view) => view.metrics.depositedPerDay,
  progressIndex: (view) => view.metrics.progressIndex,
  churnRisk: (view) => view.metrics.churnRisk
};

export interface PlayerListResult {
  rows: PlayerView[];
  total: number;
  page: number;
  pageSize: number;
}

/** Фильтрует, сортирует и разбивает выборку на страницы. */
export function queryPlayers(
  players: PlayerView[],
  filters: PlayerFilters,
  sort: string,
  dir: 'asc' | 'desc',
  page: number,
  pageSize: number
): PlayerListResult {
  const filtered = players.filter((view) => matchesFilters(view, filters));
  const accessor = SORTABLE[sort] ?? SORTABLE.contribution;
  const factor = dir === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    const left = accessor(a);
    const right = accessor(b);
    if (typeof left === 'number' && typeof right === 'number') return (left - right) * factor;
    return String(left).localeCompare(String(right), 'ru') * factor;
  });
  const safePage = Math.max(1, page);
  const safeSize = Math.min(500, Math.max(1, pageSize));
  const start = (safePage - 1) * safeSize;
  return {
    rows: filtered.slice(start, start + safeSize),
    total: filtered.length,
    page: safePage,
    pageSize: safeSize
  };
}

const CSV_COLUMNS: { header: string; value: (view: PlayerView) => number | string }[] = [
  { header: 'id', value: (view) => view.id },
  { header: 'name', value: (view) => view.name },
  { header: 'faction', value: (view) => view.faction },
  { header: 'platform', value: (view) => view.platform },
  { header: 'createdAt', value: (view) => new Date(view.createdAt).toISOString() },
  { header: 'ageDays', value: (view) => view.metrics.ageDays },
  { header: 'daysSinceLastSeen', value: (view) => view.metrics.daysSinceLastSeen },
  { header: 'activeDays30', value: (view) => view.metrics.activeDays30 },
  { header: 'segment', value: (view) => view.metrics.segment },
  { header: 'drill', value: (view) => view.drill },
  { header: 'totalMined', value: (view) => view.totalMined },
  { header: 'totalStock', value: (view) => view.totalStock },
  { header: 'rareMined', value: (view) => view.rareMined },
  { header: 'processed', value: (view) => view.processed },
  { header: 'deposited', value: (view) => view.deposited },
  { header: 'contribution', value: (view) => view.contribution },
  { header: 'dailyStreak', value: (view) => view.dailyStreak },
  { header: 'drillPerDay', value: (view) => view.metrics.drillPerDay.toFixed(3) },
  { header: 'minedPerDay', value: (view) => view.metrics.minedPerDay.toFixed(3) },
  { header: 'depositedPerDay', value: (view) => view.metrics.depositedPerDay.toFixed(3) },
  { header: 'progressIndex', value: (view) => view.metrics.progressIndex },
  { header: 'churnRisk', value: (view) => view.metrics.churnRisk }
];

function csvCell(value: number | string): string {
  const text = String(value);
  if (/[";\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV выгрузки: разделитель `;` и BOM, чтобы Excel открыл файл в UTF-8. */
export function toCsv(players: PlayerView[]): string {
  const header = CSV_COLUMNS.map((column) => column.header).join(';');
  const lines = players.map((view) => CSV_COLUMNS.map((column) => csvCell(column.value(view))).join(';'));
  return `\uFEFF${[header, ...lines].join('\n')}\n`;
}
```

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/queries.test.ts`
Expected: PASS — 7 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add apps/admin/server/queries.ts apps/admin/test/queries.test.ts
git commit -m "feat(admin): фильтры, сортировка, пагинация и выгрузка CSV"
```

---

### Task 7: API дашборда и сборка сервера

**Files:**
- Create: `apps/admin/src/types.ts` — типы ответов, общие для сервера и SPA
- Create: `apps/admin/server/api.ts` — маршруты `/api/*`
- Create: `apps/admin/server/app.ts` — сборка Express-приложения (Basic, API, статика) без запуска сервера
- Create: `apps/admin/server/index.ts` — запуск: конфиг, база, upstream, `app.listen`, планировщик
- Create: `apps/admin/test/api.test.ts`

**Interfaces:**
- Consumes: `Db`, `AdminConfig`, `Upstream`, `runSync`, `readSyncState`, `readPlayerViews`, `invalidateMetricsCache`, `parseFilters`, `queryPlayers`, `selectPlayers`, `toCsv`, `SEGMENT_LABELS`.
- Produces:
  - `createApiRouter(deps: ApiDeps): Router` с маршрутами `/status`, `/refresh`, `/overview`, `/factions`, `/factions/:id`, `/players`, `/players.csv`, `/players/:id`, `/segments`.
  - `ApiDeps = { db: Db; config: AdminConfig; upstream: Upstream; now: () => number }`.
  - Типы из `apps/admin/src/types.ts` — общий контракт для сервера и SPA.

**Решения контроллера (задача 7, по итогам ревью задач 4 и 6):**

1. `guard` (HTTP Basic) применяется ко ВСЕМ маршрутам, а не только к `/api`: `app.use(guard)` перед API-роутером и статикой. По ограничению плана «если `ADMIN_PASSWORD` не задан — все маршруты отдают `503`» и требованию «дашборд доступен только по HTTP Basic» статика не отдаётся без пароля.
2. Защита от параллельного `runSync`: тик планировщика и ручной `POST /refresh` не должны запускать два цикла одновременно — завершившийся позже откатил бы `lastSyncAt` назад и переписал дневные срезы более старыми значениями. Реализуется общим «в полёте» промисом на базу: второй вызов ждёт текущий цикл, а не стартует новый.
3. Тест полноты CSV-выгрузки: `/players.csv` при более чем 500 игроках в зеркале отдаёт больше 500 строк — защита от возврата к `queryPlayers` с клэмпом.
4. После каждого успешного `runSync` — и в `/refresh`, и в планировщике — вызывается `invalidateMetricsCache()`, иначе до минуты отдаются прежние метрики.
5. Сборка приложения вынесена в `apps/admin/server/app.ts` (`createAdminApp(deps)`), `apps/admin/server/index.ts` — только запуск: конфиг, база, upstream, `app.listen`, планировщик. Точка входа не поднимает сервер при импорте, поэтому требование «Basic на всех маршрутах» проверяется тестом, а не чтением кода.
6. Ошибка `listen` (занятый порт) обрабатывается: понятное сообщение и ненулевой код выхода. Вызовы синхронизации в планировщике не дают unhandled rejection, а `readSyncState` читается внутри `try` в `runSync`.
7. Catch-all отдаёт `404` в JSON для неизвестных путей `/api/*`, иначе — HTML SPA: опечатка в маршруте не должна возвращать HTML вместо ошибки.
8. Код в шагах 4–5 ниже — базовая версия; решения 5–7 обязательны к применению поверх неё, а ожидаемое число тестов и состав `git add` приведены в соответствие с фактической реализацией.

- [ ] **Step 1: Написать `apps/admin/src/types.ts`**

```ts
export interface SyncStateResponse {
  lastSyncAt: number;
  lastFullSyncAt: number;
  lastError: string | null;
  lastErrorAt: number;
  players: number;
  historySince: number | null;
}

export interface GameStateResponse {
  serverTime: number;
  season: { state: string; startedAt: number | null; endedAt: number | null };
  ranking: { faction: string; place: number; score: number; multiplier: number }[];
  factions: { id: string; pot: number; seasonScore: number; drill5Count: number; scoreReachedAt: number }[];
  chipwars: { ranAt: number }[];
  constants: {
    factionNames: Record<string, string>;
    quotaByLevel: Record<string, Record<string, number>>;
    maxDrillLevel: number;
  };
}

export interface StatusResponse {
  sync: SyncStateResponse;
  historyDays: number;
  estimated: boolean;
  segments: Record<string, number>;
  game: GameStateResponse | null;
}

export interface FactionSummary {
  faction: string;
  name: string;
  players: number;
  active1d: number;
  active7d: number;
  mined: number;
  deposited: number;
  contribution: number;
  pot: number;
  seasonScore: number;
  drill5: number;
  place: number | null;
  multiplier: number;
  drillDistribution: { drill: number; count: number }[];
}

export interface OverviewResponse {
  kpi: {
    playersTotal: number;
    active1d: number;
    active7d: number;
    newToday: number;
    dormant7d: number;
    dormant30d: number;
    highRisk: number;
  };
  series: {
    day: number;
    date: string;
    active: number;
    new: number;
    mined: number;
    deposited: number;
    contribution: number;
    playersTotal: number;
  }[];
  drillDistribution: { drill: number; count: number }[];
  funnel: { step: string; count: number }[];
  factions: FactionSummary[];
}

export interface FactionsResponse {
  factions: FactionSummary[];
}

export interface FactionDetailResponse extends FactionSummary {
  topPlayers: {
    id: string;
    name: string;
    contribution: number;
    deposited: number;
    drill: number;
    segment: string;
  }[];
  potTimeline: { day: number; date: string; pot: number; seasonScore: number }[];
}

export interface PlayerRowResponse {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  radar: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  ageDays: number;
  daysSinceLastSeen: number;
  activeDays30: number;
  drillPerDay: number;
  minedPerDay: number;
  depositedPerDay: number;
  progressIndex: number;
  churnRisk: number;
  segment: string;
  estimated: boolean;
}

export interface PlayersResponse {
  rows: PlayerRowResponse[];
  total: number;
  page: number;
  pageSize: number;
  segments: Record<string, number>;
  historyDays: number;
  estimated: boolean;
}

export interface PlayerDetailResponse {
  player: PlayerRowResponse & {
    pendingDrill: number;
    storage: number;
    reactor: number;
    comm: number;
    teleport: number;
    processorAuto: number;
    processorSmelt: number;
    dailyTaps: number;
    dailyMined: number;
    dailyProcessed: number;
    dailyDeposited: number;
    logins30d: number;
    minedByLevel: Record<string, number>;
    stockByLevel: Record<string, number>;
    weapons: string[];
    enhancerCount: number;
    enhancerPower: number;
  };
  daily: { day: number; date: string; drill: number; mined: number; deposited: number; active: boolean }[];
  faction: { faction: string; name: string; pot: number; seasonScore: number } | null;
}

export interface SegmentsResponse {
  segments: { id: string; label: string; count: number }[];
}
```

- [ ] **Step 2: Написать падающий тест `apps/admin/test/api.test.ts`**

```ts
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiRouter } from '../server/api';
import { openDb } from '../server/db';
import { upsertPlayers, saveGameState } from '../server/ingest';
import type { AdminPlayerRow, GameResponse, Upstream } from '../server/upstream';
import { configFromEnv } from '../server/config';

const NOW = Date.UTC(2026, 0, 31, 12);
const DAY = 86_400_000;

function row(overrides: Partial<AdminPlayerRow> = {}): AdminPlayerRow {
  return {
    id: 'p1',
    name: 'Игрок',
    platform: 'tg',
    faction: 'crystal',
    createdAt: NOW - 40 * DAY,
    lastActiveAt: NOW,
    drill: 3,
    pendingDrill: 0,
    radar: 1,
    processorAuto: 1,
    processorSmelt: 1,
    storage: 1,
    reactor: 1,
    comm: 1,
    teleport: 1,
    totalMined: 1000,
    totalStock: 100,
    rareMined: 10,
    minedByLevel: { '1': 1000 },
    stockByLevel: { '1': 100 },
    processed: 300,
    deposited: 200,
    contribution: 50,
    dailyStreak: 3,
    dailyDay: Math.floor(NOW / DAY),
    dailyTaps: 120,
    dailyMined: 500,
    dailyProcessed: 40,
    dailyDeposited: 30,
    dailyCommands: 1,
    enhancerCount: 2,
    enhancerPower: 4,
    weapons: ['crystal-cutter'],
    logins30d: 5,
    ...overrides
  };
}

const game: GameResponse = {
  serverTime: NOW,
  season: { state: 'active', startedAt: NOW - 10 * DAY, endedAt: null },
  ranking: [{ faction: 'crystal', place: 1, score: 500, multiplier: 1.5 }],
  factions: [
    { id: 'crystal', pot: 100, seasonScore: 500, drill5Count: 2, scoreReachedAt: NOW },
    { id: 'vortex', pot: 50, seasonScore: 200, drill5Count: 1, scoreReachedAt: NOW },
    { id: 'shadow', pot: 0, seasonScore: 0, drill5Count: 0, scoreReachedAt: 0 }
  ],
  chipwars: [{ ranAt: NOW - DAY }],
  constants: { factionNames: { crystal: 'Кристалл', vortex: 'Вихрь', shadow: 'Тень' }, quotaByLevel: {}, maxDrillLevel: 5 }
};

function setup() {
  const db = openDb(':memory:');
  upsertPlayers(db, [row(), row({ id: 'p2', faction: 'vortex', name: 'Вихрь', contribution: 10 })], NOW);
  saveGameState(db, game, NOW);
  const upstream: Upstream = { game: async () => game, snapshot: async () => ({ serverTime: NOW, since: null, total: 2, players: [] }) };
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter({ db, config: configFromEnv({}), upstream, now: () => NOW }));
  return { app, db };
}

describe('API дашборда', () => {
  it('отдаёт статус с числом игроков', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/status');
    expect(res.status).toBe(200);
    expect(res.body.sync.players).toBe(0);
    expect(res.body.game.factions).toHaveLength(3);
  });

  it('отдаёт обзор с KPI и воронкой', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/overview?days=30');
    expect(res.status).toBe(200);
    expect(res.body.kpi.playersTotal).toBe(2);
    expect(res.body.factions).toHaveLength(3);
    expect(res.body.funnel.length).toBeGreaterThan(0);
  });

  it('фильтрует игроков по фракции', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players?factions=crystal');
    expect(res.body.total).toBe(1);
    expect(res.body.rows[0].faction).toBe('crystal');
  });

  it('отдаёт CSV выгрузки', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('id;name;faction');
  });

  it('отдаёт карточку игрока', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/players/p1');
    expect(res.status).toBe(200);
    expect(res.body.player.name).toBe('Игрок');
    expect(res.body.player.minedByLevel['1']).toBe(1000);
  });

  it('отдаёт детали фракции с топом по вкладу', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/factions/crystal');
    expect(res.status).toBe(200);
    expect(res.body.topPlayers.length).toBe(1);
    expect(res.body.topPlayers[0].id).toBe('p1');
  });

  it('перечисляет сегменты с размерами', async () => {
    const { app } = setup();
    const res = await request(app).get('/api/segments');
    expect(res.status).toBe(200);
    expect(res.body.segments.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 3: Убедиться, что тест падает**

Run: `bunx vitest run apps/admin/test/api.test.ts`
Expected: FAIL — `Cannot find module '../server/api'`.

- [ ] **Step 4: Написать `apps/admin/server/api.ts`**

```ts
import { Router } from 'express';
import type { AdminConfig } from './config';
import type { Db } from './db';
import { dayOf, readSyncState, runSync } from './ingest';
import { SEGMENT_LABELS, invalidateMetricsCache, readPlayerViews, type PlayerView, type SegmentId } from './metrics';
import { parseFilters, queryPlayers, selectPlayers, toCsv } from './queries';
import type { GameResponse, Upstream } from './upstream';
import type {
  FactionDetailResponse,
  FactionSummary,
  GameStateResponse,
  OverviewResponse,
  PlayerDetailResponse,
  PlayerRowResponse,
  PlayersResponse,
  SegmentsResponse,
  StatusResponse
} from '../src/types';

const DAY_MS = 86_400_000;

export interface ApiDeps {
  db: Db;
  config: AdminConfig;
  upstream: Upstream;
  now: () => number;
}

function readGameState(db: Db): GameStateResponse | null {
  const row = db.prepare("SELECT value FROM game_state WHERE key = 'game'").get() as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as GameStateResponse;
  } catch {
    return null;
  }
}

function toPlayerRow(view: PlayerView): PlayerRowResponse {
  return {
    id: view.id,
    name: view.name,
    platform: view.platform,
    faction: view.faction,
    createdAt: view.createdAt,
    lastActiveAt: view.lastActiveAt,
    drill: view.drill,
    radar: view.radar,
    totalMined: view.totalMined,
    totalStock: view.totalStock,
    rareMined: view.rareMined,
    processed: view.processed,
    deposited: view.deposited,
    contribution: view.contribution,
    dailyStreak: view.dailyStreak,
    ageDays: view.metrics.ageDays,
    daysSinceLastSeen: view.metrics.daysSinceLastSeen,
    activeDays30: view.metrics.activeDays30,
    drillPerDay: view.metrics.drillPerDay,
    minedPerDay: view.metrics.minedPerDay,
    depositedPerDay: view.metrics.depositedPerDay,
    progressIndex: view.metrics.progressIndex,
    churnRisk: view.metrics.churnRisk,
    segment: view.metrics.segment,
    estimated: view.metrics.estimated
  };
}

function countSegments(players: PlayerView[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of Object.keys(SEGMENT_LABELS)) counts[key] = 0;
  for (const view of players) counts[view.metrics.segment] = (counts[view.metrics.segment] ?? 0) + 1;
  return counts;
}

function factionSummaries(players: PlayerView[], game: GameStateResponse | null): FactionSummary[] {
  const names = game?.constants.factionNames ?? {};
  const ranking = new Map((game?.ranking ?? []).map((row) => [row.faction, row]));
  const states = new Map((game?.factions ?? []).map((row) => [row.id, row]));
  const ids = new Set<string>([...states.keys(), ...players.map((view) => view.faction)]);
  const summaries: FactionSummary[] = [];
  for (const id of ids) {
    const members = players.filter((view) => view.faction === id);
    const state = states.get(id);
    const place = ranking.get(id);
    const drills = new Map<number, number>();
    for (const view of members) drills.set(view.drill, (drills.get(view.drill) ?? 0) + 1);
    summaries.push({
      faction: id,
      name: names[id] ?? id,
      players: members.length,
      active1d: members.filter((view) => view.metrics.daysSinceLastSeen <= 1).length,
      active7d: members.filter((view) => view.metrics.daysSinceLastSeen <= 7).length,
      mined: members.reduce((sum, view) => sum + view.totalMined, 0),
      deposited: members.reduce((sum, view) => sum + view.deposited, 0),
      contribution: members.reduce((sum, view) => sum + view.contribution, 0),
      pot: state?.pot ?? 0,
      seasonScore: state?.seasonScore ?? 0,
      drill5: state?.drill5Count ?? 0,
      place: place?.place ?? null,
      multiplier: place?.multiplier ?? 1,
      drillDistribution: [...drills.entries()].map(([drill, count]) => ({ drill, count })).sort((a, b) => a.drill - b.drill)
    });
  }
  return summaries.sort((a, b) => b.contribution - a.contribution);
}

export function createApiRouter(deps: ApiDeps): Router {
  const router = Router();
  const { db, upstream } = deps;

  router.get('/status', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const payload: StatusResponse = {
      sync: readSyncState(db),
      historyDays: views.historyDays,
      estimated: views.historyDays < 30,
      segments: countSegments(views.players),
      game: readGameState(db)
    };
    res.json(payload);
  });

  router.post('/refresh', async (_req, res) => {
    const now = deps.now();
    const sync = await runSync(db, upstream, now, { full: true });
    invalidateMetricsCache();
    res.json({ sync });
  });

  router.get('/overview', (req, res) => {
    const now = deps.now();
    const days = Math.min(365, Math.max(7, Number(req.query.days ?? 30) || 30));
    const views = readPlayerViews(db, now);
    const game = readGameState(db);
    const series = (
      db.prepare('SELECT * FROM daily_overview WHERE day >= ? ORDER BY day').all(dayOf(now) - days + 1) as Record<
        string,
        number
      >[]
    ).map((row) => ({
      day: Number(row.day),
      date: new Date(Number(row.day) * DAY_MS).toISOString().slice(0, 10),
      active: Number(row.active_1d),
      new: Number(row.new_players),
      mined: Number(row.mined),
      deposited: Number(row.deposited),
      contribution: Number(row.contribution),
      playersTotal: Number(row.players_total)
    }));
    const drills = new Map<number, number>();
    for (const view of views.players) drills.set(view.drill, (drills.get(view.drill) ?? 0) + 1);
    const segments = countSegments(views.players);
    const payload: OverviewResponse = {
      kpi: {
        playersTotal: views.players.length,
        active1d: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 1).length,
        active7d: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 7).length,
        newToday: views.players.filter((view) => view.metrics.ageDays === 0).length,
        dormant7d: segments.dormant_7d ?? 0,
        dormant30d: segments.dormant_30d ?? 0,
        highRisk: views.players.filter((view) => view.metrics.churnRisk >= 60).length
      },
      series,
      drillDistribution: [...drills.entries()].map(([drill, count]) => ({ drill, count })).sort((a, b) => a.drill - b.drill),
      funnel: [
        { step: 'Зарегистрированы', count: views.players.length },
        { step: 'Активны за сутки', count: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 1).length },
        { step: 'Активны за 7 дней', count: views.players.filter((view) => view.metrics.daysSinceLastSeen <= 7).length },
        { step: 'Обычные', count: segments.regular ?? 0 },
        { step: 'Ушли 30+ дней', count: segments.dormant_30d ?? 0 }
      ],
      factions: factionSummaries(views.players, game)
    };
    res.json(payload);
  });

  router.get('/factions', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    res.json({ factions: factionSummaries(views.players, readGameState(db)) });
  });

  router.get('/factions/:id', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const game = readGameState(db);
    const summary = factionSummaries(views.players, game).find((item) => item.faction === req.params.id);
    if (!summary) {
      res.status(404).json({ error: 'faction not found' });
      return;
    }
    const members = views.players.filter((view) => view.faction === req.params.id);
    const timeline = (
      db
        .prepare('SELECT day, pot, season_score FROM daily_faction WHERE faction = ? ORDER BY day')
        .all(req.params.id) as { day: number; pot: number; season_score: number }[]
    ).map((row) => ({
      day: row.day,
      date: new Date(row.day * DAY_MS).toISOString().slice(0, 10),
      pot: row.pot,
      seasonScore: row.season_score
    }));
    const payload: FactionDetailResponse = {
      ...summary,
      topPlayers: [...members]
        .sort((a, b) => b.contribution - a.contribution)
        .slice(0, 20)
        .map((view) => ({
          id: view.id,
          name: view.name,
          contribution: view.contribution,
          deposited: view.deposited,
          drill: view.drill,
          segment: view.metrics.segment
        })),
      potTimeline: timeline
    };
    res.json(payload);
  });

  router.get('/players', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const filters = parseFilters(req.query as Record<string, unknown>);
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'contribution';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    const page = Number(req.query.page ?? 1) || 1;
    const pageSize = Number(req.query.pageSize ?? 50) || 50;
    const result = queryPlayers(views.players, filters, sort, dir, page, pageSize);
    const payload: PlayersResponse = {
      rows: result.rows.map(toPlayerRow),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      segments: countSegments(views.players),
      historyDays: views.historyDays,
      estimated: views.historyDays < 30
    };
    res.json(payload);
  });

  router.get('/players.csv', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const filters = parseFilters(req.query as Record<string, unknown>);
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'contribution';
    const dir = req.query.dir === 'asc' ? 'asc' : 'desc';
    // Выгрузка отдаёт всю отфильтрованную выборку: пагинация списка не применяется.
    const rows = selectPlayers(views.players, filters, sort, dir);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="players.csv"');
    res.send(toCsv(rows));
  });

  router.get('/players/:id', (req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const view = views.players.find((item) => item.id === req.params.id);
    if (!view) {
      res.status(404).json({ error: 'player not found' });
      return;
    }
    const game = readGameState(db);
    const faction = game?.factions.find((item) => item.id === view.faction);
    const daily = (
      db
        .prepare(
          `SELECT day, drill, total_mined, deposited, active FROM player_daily WHERE player_id = ? ORDER BY day`
        )
        .all(view.id) as { day: number; drill: number; total_mined: number; deposited: number; active: number }[]
    ).map((row) => ({
      day: row.day,
      date: new Date(row.day * DAY_MS).toISOString().slice(0, 10),
      drill: row.drill,
      mined: row.total_mined,
      deposited: row.deposited,
      active: row.active === 1
    }));
    const payload: PlayerDetailResponse = {
      player: {
        ...toPlayerRow(view),
        pendingDrill: view.pendingDrill,
        storage: view.storage,
        reactor: view.reactor,
        comm: view.comm,
        teleport: view.teleport,
        processorAuto: view.processorAuto,
        processorSmelt: view.processorSmelt,
        dailyTaps: view.dailyTaps,
        dailyMined: view.dailyMined,
        dailyProcessed: view.dailyProcessed,
        dailyDeposited: view.dailyDeposited,
        logins30d: view.logins30d,
        minedByLevel: view.minedByLevel,
        stockByLevel: view.stockByLevel,
        weapons: view.weapons
      },
      daily,
      faction: faction
        ? {
            faction: faction.id,
            name: game?.constants.factionNames[faction.id] ?? faction.id,
            pot: faction.pot,
            seasonScore: faction.seasonScore
          }
        : null
    };
    res.json(payload);
  });

  router.get('/segments', (_req, res) => {
    const now = deps.now();
    const views = readPlayerViews(db, now);
    const counts = countSegments(views.players);
    const payload: SegmentsResponse = {
      segments: (Object.keys(SEGMENT_LABELS) as SegmentId[]).map((id) => ({
        id,
        label: SEGMENT_LABELS[id],
        count: counts[id] ?? 0
      }))
    };
    res.json(payload);
  });

  return router;
}
```

- [ ] **Step 5: Написать `apps/admin/server/index.ts`**

```ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type RequestHandler } from 'express';
import { createApiRouter } from './api';
import { basicAuth } from './auth';
import { configFromEnv } from './config';
import { openDb } from './db';
import { runSync } from './ingest';
import { invalidateMetricsCache } from './metrics';
import { createUpstream } from './upstream';

const config = configFromEnv(process.env);
const db = openDb(config.dbPath);
const upstream = createUpstream(config);
const app = express();

app.use(express.json({ limit: '64kb' }));

if (!config.adminPassword) {
  console.warn('ADMIN_PASSWORD не задан: дашборд закрыт, все маршруты отвечают 503');
}
if (!config.adminToken) {
  console.warn('ADMIN_API_TOKEN не задан: игровой сервер не отдаст данные дашборду (503 на /api/admin/*)');
}

/** Без пароля дашборд не открывается вовсе — это осознанное закрытие. */
const guard: RequestHandler = (req, res, next) => {
  if (!config.adminPassword) {
    res.status(503).json({ error: 'admin password not configured' });
    return;
  }
  basicAuth(config.adminUser, config.adminPassword)(req, res, next);
};

// Basic закрывает все маршруты, включая статику: без пароля дашборд не открывается вовсе.
app.use(guard);
app.use('/api', createApiRouter({ db, config, upstream, now: () => Date.now() }));

const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => {
    res.sendFile(join(dist, 'index.html'));
  });
}

async function syncOnce(): Promise<void> {
  await runSync(db, upstream, Date.now());
  invalidateMetricsCache();
}

app.listen(config.port, () => {
  console.log(`novus admin on :${config.port}`);
});

void syncOnce();
setInterval(() => {
  void syncOnce();
}, config.syncIntervalMs);
```

- [ ] **Step 6: Убедиться, что тест проходит**

Run: `bunx vitest run apps/admin/test/api.test.ts`
Expected: PASS — 13 тестов в `api.test.ts` и 6 в `app.test.ts`.

Run: `bun run test`
Expected: PASS — все тесты репозитория.

- [ ] **Step 7: Закоммитить**

```bash
git add apps/admin/src/types.ts apps/admin/server/api.ts apps/admin/server/app.ts apps/admin/server/index.ts apps/admin/test/api.test.ts apps/admin/test/app.test.ts
git commit -m "feat(admin): API дашборда и сборка сервера"
```

---

### Task 8: Каркас SPA

**Files:**
- Create: `apps/admin/vite.config.ts`
- Create: `apps/admin/src/index.html`
- Create: `apps/admin/src/main.tsx`
- Create: `apps/admin/src/App.tsx`
- Create: `apps/admin/src/api.ts`
- Create: `apps/admin/src/format.ts`
- Create: `apps/admin/src/theme.ts`
- Create: `apps/admin/src/styles.css`
- Create: `apps/admin/src/components/Layout.tsx`
- Create: `apps/admin/src/pages/Overview.tsx` — временная заглушка, заменяется в Task 10
- Create: `apps/admin/src/pages/Factions.tsx` — заглушка
- Create: `apps/admin/src/pages/Players.tsx` — заглушка
- Create: `apps/admin/src/pages/PlayerCard.tsx` — заглушка
- Create: `apps/admin/src/pages/DataStatus.tsx` — заглушка

**Interfaces:**
- Consumes: типы из `apps/admin/src/types.ts`.
- Produces: клиент `api` из `apps/admin/src/api.ts`; компонент `Layout` с навигацией; роуты `/`, `/factions`, `/players`, `/players/:id`, `/data`.

**Решения контроллера (задача 8, по итогам ревью коммита 11a03dc):**

1. Ключ прокси в `vite.config.ts` — с завершающим слэшем (`/api/`), а не без него. Префиксное совпадение по `/api` перехватывало и собственный модуль приложения `/api.ts`: в dev-режиме модуль уходил на :3100 вместо отдачи, React не монтировался, страница была пустой. Прод-сборка не затрагивалась, но рабочий сценарий `dev:admin` + `dev:admin:web` был сломан.
2. Сетевая ошибка в API-клиенте показывается по-русски (браузерное «Failed to fetch» в интерфейсе не выводится).
3. Неизвестный маршрут SPA рендерит «Страница не найдена», а не пустую страницу.
4. Активная вкладка навигации помечается `aria-current`.
5. Сообщение об ошибке берётся только из `Error` (неизвестный тип отказа не даёт пустой бейдж).
6. В `styles.css` не остаётся захардкоженных цветов руды и уровней: `:root` содержит только токены интерфейса, а цвета руды и уровней приходят из палитры игры через `applyTheme()`.
7. Код в шаге 8 ниже — базовая версия; решения 1–6 обязательны к применению поверх неё. Автотестов у SPA в проекте нет (jsdom не подключён) — проверки интерфейса выполняются вживую в браузере.

- [ ] **Step 1: Написать `apps/admin/vite.config.ts`**

```ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src',
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      // Слэш в конце обязателен: ключ '/api' перехватывал бы и модуль приложения '/api.ts' —
      // в dev-режиме React не монтировался бы, страница оставалась пустой.
      '/api/': 'http://localhost:3100'
    }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true
  }
});
```

- [ ] **Step 2: Написать `apps/admin/src/index.html`**

```html
<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Новус-9 — админ-дашборд</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 3: Написать `apps/admin/src/main.tsx`**

```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { applyTheme } from './theme';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('не найден корневой элемент #root');

applyTheme();

createRoot(container).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
```

Также создать `apps/admin/src/theme.ts` — мост к палитре игры, чтобы цвета руды и уровней не дублировались вручную:

```ts
import { LEVEL_HEX, ORE_HEX, UI_COLORS } from '@novus/shared';

/** Цвета руды и уровней берём из палитры игры. */
export const ORE_COLORS = ORE_HEX;
export const LEVEL_COLORS = LEVEL_HEX;

/** Переносит палитру игры в CSS-переменные документа: тема дашборда совпадает с игрой. */
export function applyTheme(): void {
  const root = document.documentElement;
  const tokens: Record<string, string> = {
    accent: UI_COLORS.primary,
    ink: UI_COLORS.ink,
    muted: UI_COLORS.muted,
    surface: UI_COLORS.surface,
    bg: UI_COLORS.canvas,
    line: UI_COLORS.hairline,
    success: UI_COLORS.success,
    warning: UI_COLORS.warning,
    danger: UI_COLORS.danger,
    rare: ORE_HEX.rare
  };
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  for (const [color, hex] of Object.entries(ORE_HEX)) root.style.setProperty(`--ore-${color}`, hex);
  for (const [level, hex] of Object.entries(LEVEL_HEX)) root.style.setProperty(`--lvl-${level}`, hex);
}
```

- [ ] **Step 4: Написать `apps/admin/src/format.ts`**

```ts
/** Число с разделителями: 12345 → «12 345». */
export function num(value: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value);
}

/** Процент от целого: 12 из 100 → «12%». */
export function percent(value: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((value / total) * 100)}%`;
}

/** Дата из миллисекунд в формате «15.01.2026». */
export function date(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString('ru-RU');
}

/** Дата и время из миллисекунд: «15.01.2026, 12:00». */
export function dateTime(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ru-RU');
}

/** «3 дня назад» — короткая подпись для дат в прошлом. */
export function ago(ms: number, now = Date.now()): string {
  if (!ms) return '—';
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

/** Склонение существительного: 1 игрок, 2 игрока, 5 игроков. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}
```

- [ ] **Step 5: Написать `apps/admin/src/api.ts`**

```ts
import type {
  FactionDetailResponse,
  FactionsResponse,
  OverviewResponse,
  PlayerDetailResponse,
  PlayersResponse,
  SegmentsResponse,
  StatusResponse
} from './types';

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`запрос ${path} не удался: ${response.status}`);
  return (await response.json()) as T;
}

async function postJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { method: 'POST', headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`запрос ${path} не удался: ${response.status}`);
  return (await response.json()) as T;
}

export const api = {
  status: () => getJson<StatusResponse>('/api/status'),
  overview: (days = 30) => getJson<OverviewResponse>(`/api/overview?days=${days}`),
  factions: () => getJson<FactionsResponse>('/api/factions'),
  faction: (id: string) => getJson<FactionDetailResponse>(`/api/factions/${encodeURIComponent(id)}`),
  players: (query: string) => getJson<PlayersResponse>(`/api/players?${query}`),
  player: (id: string) => getJson<PlayerDetailResponse>(`/api/players/${encodeURIComponent(id)}`),
  segments: () => getJson<SegmentsResponse>('/api/segments'),
  refresh: () => postJson<{ sync: StatusResponse['sync'] }>('/api/refresh')
};

/** Ссылка на CSV-выгрузку с теми же фильтрами, что и таблица. */
export function csvUrl(query: string): string {
  return `/api/players.csv?${query}`;
}
```

- [ ] **Step 6: Написать `apps/admin/src/components/Layout.tsx`**

```tsx
import { NavLink, Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ago } from '../format';
import type { StatusResponse } from '../types';

const TABS = [
  { to: '/', label: 'Обзор', end: true },
  { to: '/factions', label: 'Фракции', end: false },
  { to: '/players', label: 'Игроки', end: false },
  { to: '/data', label: 'Данные', end: false }
];

export function Layout() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .status()
      .then((value) => {
        if (alive) setStatus(value);
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Новус-9 · админ-дашборд</div>
        <nav className="tabs">
          {TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>
              {tab.label}
            </NavLink>
          ))}
        </nav>
        <div className="sync">
          {error ? <span className="badge danger">{error}</span> : null}
          {status ? (
            <span className="badge">
              обновлено {ago(status.sync.lastSyncAt)} · игроков {status.sync.players}
            </span>
          ) : null}
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
```

- [ ] **Step 7: Написать `apps/admin/src/App.tsx`**

```tsx
import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { DataStatus } from './pages/DataStatus';
import { Factions } from './pages/Factions';
import { Overview } from './pages/Overview';
import { PlayerCard } from './pages/PlayerCard';
import { Players } from './pages/Players';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Overview />} />
        <Route path="/factions" element={<Factions />} />
        <Route path="/players" element={<Players />} />
        <Route path="/players/:id" element={<PlayerCard />} />
        <Route path="/data" element={<DataStatus />} />
      </Route>
    </Routes>
  );
}
```

- [ ] **Step 8: Написать страницы-заглушки**

`apps/admin/src/pages/Overview.tsx`:

```tsx
export function Overview() {
  return <section className="card">Обзор — будет собран в задаче 10.</section>;
}
```

`apps/admin/src/pages/Factions.tsx`:

```tsx
export function Factions() {
  return <section className="card">Фракции — будут собраны в задаче 11.</section>;
}
```

`apps/admin/src/pages/Players.tsx`:

```tsx
export function Players() {
  return <section className="card">Игроки — будут собраны в задаче 9.</section>;
}
```

`apps/admin/src/pages/PlayerCard.tsx`:

```tsx
export function PlayerCard() {
  return <section className="card">Карточка игрока — будет собрана в задаче 12.</section>;
}
```

`apps/admin/src/pages/DataStatus.tsx`:

```tsx
export function DataStatus() {
  return <section className="card">Данные — будут собраны в задаче 13.</section>;
}
```

- [ ] **Step 9: Написать `apps/admin/src/styles.css`**

```css
:root {
  --bg: #0c131d;
  --surface: #172333;
  --surface-2: #1e2c3e;
  --line: #313f51;
  --ink: #edf3fa;
  --muted: #8fa4bc;
  --accent: #3ca7d6;
  --success: #3cc68a;
  --warning: #d98a3c;
  --danger: #d15a52;
  --rare: #e6b85c;
  --radius: 10px;
  --gap: 16px;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font: 14px/1.5 'Segoe UI', Roboto, system-ui, sans-serif;
}

a {
  color: var(--accent);
  text-decoration: none;
}

.shell {
  min-height: 100vh;
}

.topbar {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 12px 24px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
  position: sticky;
  top: 0;
  z-index: 10;
}

.brand {
  font-weight: 700;
  letter-spacing: 0.02em;
}

.tabs {
  display: flex;
  gap: 8px;
}

.tab {
  padding: 6px 12px;
  border-radius: var(--radius);
  color: var(--muted);
}

.tab:hover {
  background: var(--surface-2);
  color: var(--ink);
}

.tab.active {
  background: var(--accent);
  color: #06121b;
}

.sync {
  margin-left: auto;
  display: flex;
  gap: 8px;
}

.badge {
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--muted);
  font-size: 12px;
}

.badge.danger {
  border-color: var(--danger);
  color: var(--danger);
}

.content {
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: var(--gap);
}

.card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 16px;
}

.grid {
  display: grid;
  gap: var(--gap);
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.kpi-value {
  font-size: 26px;
  font-weight: 700;
}

.kpi-label {
  color: var(--muted);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  text-align: right;
  white-space: nowrap;
}

th:first-child,
td:first-child,
th.left,
td.left {
  text-align: left;
}

th {
  color: var(--muted);
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}

tbody tr:hover {
  background: var(--surface-2);
}

.filters {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field label {
  color: var(--muted);
  font-size: 12px;
}

input,
select {
  background: var(--surface-2);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 6px 8px;
  font: inherit;
}

.row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.pager {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
  color: var(--muted);
}

.button {
  background: var(--surface-2);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 6px 12px;
  cursor: pointer;
  font: inherit;
}

.button:hover {
  border-color: var(--accent);
}

.seg {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--line);
  font-size: 12px;
}

.seg.dormant_30d,
.seg.dormant_7d,
.seg.at_risk {
  border-color: var(--danger);
  color: var(--danger);
}

.seg.veteran_slow,
.seg.slow_progress {
  border-color: var(--warning);
  color: var(--warning);
}

.seg.active {
  border-color: var(--success);
  color: var(--success);
}

.muted {
  color: var(--muted);
}

.note {
  color: var(--muted);
  font-size: 12px;
}
```

- [ ] **Step 10: Собрать SPA и запустить**

Run: `bun run build:admin`
Expected: сборка проходит, в `apps/admin/dist` появляются `index.html` и `assets/`.

Run: `bun run dev:admin` — в отдельном окне; `bun run dev:admin:web` — второе окно.
Expected: `http://localhost:5174` отдаёт страницу дашборда, вкладка «Игроки» показывает заглушку.

- [ ] **Step 11: Закоммитить**

```bash
git add apps/admin/vite.config.ts apps/admin/src
git commit -m "feat(admin): каркас SPA дашборда"
```

---

### Task 9: Экран «Игроки» — таблица с фильтрами

**Files:**
- Create: `apps/admin/src/components/DataTable.tsx`
- Create: `apps/admin/src/components/FilterBar.tsx`
- Create: `apps/admin/src/pages/Players.tsx` (заменить заглушку)

**Interfaces:**
- Consumes: `api.players(query)`, `api.segments()`, `csvUrl(query)` из `apps/admin/src/api.ts`; типы из `apps/admin/src/types.ts`.
- Produces:
  - `PlayerRow` — плоская строка игрока для таблицы.
  - `FilterState` — состояние фильтров `{ text: string; multi: Record<string, string[]>; range: Record<string, { min?: number; max?: number }> }`.
  - `buildQuery(state: FilterState, sort: string, dir: 'asc' | 'desc', page: number, pageSize: number): string`.
  - `DataTable` — обёртка над TanStack Table с ручной сортировкой и пагинацией.
  - `FilterBar` — панель фильтров по всем группам.

**Решения контроллера (задача 9, по итогам ревью коммита 1ae8b47):**

1. В таблице показываются русские подписи: фракция — тем же названием, что и в фильтрах («Тень», а не `shadow`), сегмент — подпись из ответа `api.segments()` («Не заходил 30+ дней», а не `dormant_30d`), с откатом на исходный код сегмента, если подписи нет. Клиент не импортирует серверные модули: подписи сегментов приходят из API, названия фракций — из общего словаря клиента. CSS-класс сегмента для окраски сохраняется. Один словарь используется и в фильтрах, и в таблице — путаницы значений быть не должно.
2. При ошибке API таблица не показывает прошлую выборку как результат текущих фильтров: данные очищаются, показывается ошибка.
3. Доступность таблицы: заголовок сортируется с клавиатуры (фокус + Enter/Space), у отсортированной колонки `aria-sort`, у заголовков `scope="col"`, у таблицы `caption`, строка открывается с клавиатуры.
4. Поиск по `q` дебаунсится (около 300 мс), а не отправляет запрос на каждый ввод.
5. Пустое состояние описывается одной формулировкой, а не двумя разными.
6. Баннер ошибки не содержит полную строку запроса — только путь.
7. Есть кнопка «Сбросить фильтры» — вернуться к полной выборке можно без перезагрузки страницы.
8. Разрешённые отклонения от кода брифа: `accessor` в колонках (TanStack Table v8 требует его, иначе клик по заголовку не делает ничего), вычисляемое начало диапазона в пейджере («51–100 из 120», а не «1–100 из 120»), группа фильтров по сегментам через `api.segments()`, правка переполнения панели фильтров.
9. Код в шагах 1–3 ниже — базовая версия; решения 1–8 обязательны к применению поверх неё.
10. Ошибка загрузки сегментов не выглядит как провал загрузки игроков: состояния ошибок раздельные, а отсутствие поля `label` у сегмента не роняет страницу.
11. Словари подписей устойчивы к прототипным ключам: значение вроде `__proto__` в ответе `/api/segments` или в строке игрока не должно возвращать член прототипа и ронять страницу. Используется `Map` либо объект без прототипа, а неизвестное значение показывается исходным кодом.

- [ ] **Step 1: Написать `apps/admin/src/components/DataTable.tsx`**

```tsx
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState
} from '@tanstack/react-table';
import type { ReactNode } from 'react';

export interface ColumnSpec<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: 'left' | 'right';
}

export interface DataTableProps<T> {
  columns: ColumnSpec<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sorting: SortingState;
  onSortingChange: (sorting: SortingState) => void;
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onRowClick?: (row: T) => void;
}

export function DataTable<T>(props: DataTableProps<T>) {
  const definitions: ColumnDef<T>[] = props.columns.map((column) => ({
    id: column.id,
    header: column.header,
    cell: (context) => column.cell(context.row.original),
    enableSorting: true
  }));

  const table = useReactTable({
    data: props.rows,
    columns: definitions,
    state: { sorting: props.sorting },
    manualSorting: true,
    manualPagination: true,
    pageCount: Math.ceil(props.total / props.pageSize),
    getCoreRowModel: getCoreRowModel(),
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(props.sorting) : updater;
      props.onSortingChange(next);
    }
  });

  const align = (id: string): string => {
    const column = props.columns.find((item) => item.id === id);
    return column?.align === 'left' ? 'left' : 'right';
  };

  return (
    <>
      <table>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  className={align(header.column.id)}
                  onClick={header.column.getToggleSortingHandler()}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                  {{ asc: ' ↑', desc: ' ↓' }[header.column.getIsSorted() as string] ?? ''}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              onClick={() => props.onRowClick?.(row.original)}
              style={props.onRowClick ? { cursor: 'pointer' } : undefined}
            >
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id} className={align(cell.column.id)}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pager">
        <span>
          {props.total === 0 ? 'ничего не найдено' : `1–${Math.min(props.page * props.pageSize, props.total)} из ${props.total}`}
        </span>
        <button className="button" onClick={() => props.onPageChange(props.page - 1)} disabled={props.page <= 1}>
          Назад
        </button>
        <button
          className="button"
          onClick={() => props.onPageChange(props.page + 1)}
          disabled={props.page * props.pageSize >= props.total}
        >
          Вперёд
        </button>
      </div>
    </>
  );
}
```

- [ ] **Step 2: Написать `apps/admin/src/components/FilterBar.tsx`**

```tsx
export interface RangeValue {
  min?: number;
  max?: number;
}

export interface FilterState {
  text: string;
  multi: Record<string, string[]>;
  range: Record<string, RangeValue>;
}

export interface MultiOption {
  value: string;
  label: string;
}

export interface FilterGroup {
  title: string;
  multi: { key: string; label: string; options: MultiOption[] }[];
  ranges: { key: string; label: string }[];
}

interface FilterBarProps {
  groups: FilterGroup[];
  state: FilterState;
  onChange: (state: FilterState) => void;
}

export function FilterBar({ groups, state, onChange }: FilterBarProps) {
  const toggleMulti = (key: string, value: string) => {
    const current = state.multi[key] ?? [];
    const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
    onChange({ ...state, multi: { ...state.multi, [key]: next } });
  };

  const setRange = (key: string, edge: 'min' | 'max', raw: string) => {
    const value = raw === '' ? undefined : Number(raw);
    const current = state.range[key] ?? {};
    onChange({
      ...state,
      range: { ...state.range, [key]: { ...current, [edge]: value } }
    });
  };

  return (
    <div className="filters">
      <div className="field">
        <label htmlFor="filter-q">Поиск по имени или id</label>
        <input
          id="filter-q"
          value={state.text}
          placeholder="например, ivan"
          onChange={(event) => onChange({ ...state, text: event.target.value })}
        />
      </div>
      {groups.map((group) => (
        <div key={group.title} className="card">
          <div className="kpi-label">{group.title}</div>
          {group.multi.map((filter) => (
            <div key={filter.key} className="field">
              <label>{filter.label}</label>
              <div className="row">
                {filter.options.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={state.multi[filter.key]?.includes(option.value) ? 'button active' : 'button'}
                    onClick={() => toggleMulti(filter.key, option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {group.ranges.map((filter) => (
            <div key={filter.key} className="field">
              <label>{filter.label}</label>
              <div className="row">
                <input
                  type="number"
                  placeholder="от"
                  value={state.range[filter.key]?.min ?? ''}
                  onChange={(event) => setRange(filter.key, 'min', event.target.value)}
                />
                <input
                  type="number"
                  placeholder="до"
                  value={state.range[filter.key]?.max ?? ''}
                  onChange={(event) => setRange(filter.key, 'max', event.target.value)}
                />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 3: Написать `apps/admin/src/pages/Players.tsx`**

```tsx
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SortingState } from '@tanstack/react-table';
import { api, csvUrl } from '../api';
import { DataTable, type ColumnSpec } from '../components/DataTable';
import { FilterBar, type FilterGroup, type FilterState } from '../components/FilterBar';
import { ago, num } from '../format';
import type { PlayerRowResponse, PlayersResponse } from '../types';

const EMPTY: FilterState = { text: '', multi: {}, range: {} };

const GROUPS: FilterGroup[] = [
  {
    title: 'Кто',
    multi: [
      {
        key: 'factions',
        label: 'Фракция',
        options: [
          { value: 'crystal', label: 'Кристалл' },
          { value: 'vortex', label: 'Вихрь' },
          { value: 'shadow', label: 'Тень' }
        ]
      },
      {
        key: 'platforms',
        label: 'Платформа',
        options: [
          { value: 'tg', label: 'Telegram' },
          { value: 'vk', label: 'VK' },
          { value: 'dev', label: 'Dev' }
        ]
      }
    ],
    ranges: []
  },
  {
    title: 'Время',
    multi: [],
    ranges: [
      { key: 'ageDays', label: 'В игре, дней' },
      { key: 'daysSinceLastSeen', label: 'Не заходил, дней' },
      { key: 'activeDays30', label: 'Активных дней за 30' },
      { key: 'logins30d', label: 'Авторизаций за 30 дней' }
    ]
  },
  {
    title: 'Прогресс',
    multi: [],
    ranges: [
      { key: 'drill', label: 'Уровень бура' },
      { key: 'radar', label: 'Радар' },
      { key: 'storage', label: 'Хранилище' },
      { key: 'reactor', label: 'Реактор' },
      { key: 'comm', label: 'Связь' },
      { key: 'teleport', label: 'Телепорт' },
      { key: 'processorAuto', label: 'Переработка: авто' },
      { key: 'processorSmelt', label: 'Переработка: плавка' }
    ]
  },
  {
    title: 'Экономика',
    multi: [],
    ranges: [
      { key: 'totalMined', label: 'Добыто всего' },
      { key: 'totalStock', label: 'В наличии' },
      { key: 'rareMined', label: 'Редкой руды' },
      { key: 'processed', label: 'Переработано' },
      { key: 'deposited', label: 'Сдано' },
      { key: 'contribution', label: 'Вклад' }
    ]
  },
  {
    title: 'Скорость и риск',
    multi: [],
    ranges: [
      { key: 'drillPerDay', label: 'Буров в активный день' },
      { key: 'minedPerDay', label: 'Добыча в активный день' },
      { key: 'depositedPerDay', label: 'Сдача в активный день' },
      { key: 'churnRisk', label: 'Риск оттока' },
      { key: 'dailyStreak', label: 'Стрик дней' }
    ]
  }
];

function buildQuery(state: FilterState, sort: string, dir: 'asc' | 'desc', page: number, pageSize: number): string {
  const params = new URLSearchParams();
  if (state.text.trim()) params.set('q', state.text.trim());
  for (const [key, values] of Object.entries(state.multi)) {
    if (values.length > 0) params.set(key, values.join(','));
  }
  for (const [key, range] of Object.entries(state.range)) {
    if (range.min !== undefined) params.set(`${key}Min`, String(range.min));
    if (range.max !== undefined) params.set(`${key}Max`, String(range.max));
  }
  params.set('sort', sort);
  params.set('dir', dir);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  return params.toString();
}

const COLUMNS: ColumnSpec<PlayerRowResponse>[] = [
  { id: 'name', header: 'Игрок', align: 'left', cell: (row) => row.name },
  { id: 'faction', header: 'Фракция', align: 'left', cell: (row) => row.faction },
  { id: 'ageDays', header: 'В игре, дней', cell: (row) => row.ageDays },
  { id: 'daysSinceLastSeen', header: 'Не заходил', cell: (row) => `${row.daysSinceLastSeen} дн` },
  { id: 'activeDays30', header: 'Активных дней', cell: (row) => row.activeDays30 },
  { id: 'drill', header: 'Бур', cell: (row) => row.drill },
  { id: 'totalMined', header: 'Добыто', cell: (row) => num(row.totalMined) },
  { id: 'deposited', header: 'Сдано', cell: (row) => num(row.deposited) },
  { id: 'contribution', header: 'Вклад', cell: (row) => num(row.contribution) },
  { id: 'drillPerDay', header: 'Буров/день', cell: (row) => row.drillPerDay.toFixed(2) },
  { id: 'progressIndex', header: 'Прогресс, %', cell: (row) => row.progressIndex },
  { id: 'churnRisk', header: 'Риск оттока', cell: (row) => row.churnRisk },
  { id: 'segment', header: 'Сегмент', align: 'left', cell: (row) => <span className={`seg ${row.segment}`}>{row.segment}</span> },
  { id: 'lastActiveAt', header: 'Активность', align: 'left', cell: (row) => ago(row.lastActiveAt) }
];

export function Players() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FilterState>(EMPTY);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'contribution', desc: true }]);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(50);
  const [data, setData] = useState<PlayersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sort = sorting[0]?.id ?? 'contribution';
  const dir: 'asc' | 'desc' = sorting[0]?.desc ? 'desc' : 'asc';
  const query = useMemo(
    () => buildQuery(filters, sort, dir, page, pageSize),
    [filters, sort, dir, page, pageSize]
  );

  useEffect(() => {
    let alive = true;
    api
      .players(query)
      .then((value) => {
        if (alive) {
          setData(value);
          setError(null);
        }
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [filters, sorting]);

  return (
    <>
      <section className="card">
        <h2>Игроки</h2>
        <FilterBar
          groups={GROUPS}
          state={filters}
          onChange={(state) => {
            setFilters(state);
          }}
        />
      </section>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <span className="muted">
            {data ? `Найдено ${data.total}` : 'Загрузка…'}
            {data?.estimated ? ' · метрики скорости — оценка, истории пока мало' : ''}
          </span>
          <div className="row">
            <button
              className="button"
              onClick={() => {
                void navigator.clipboard.writeText(
                  (data?.rows ?? []).map((row) => row.id).join('\n')
                );
              }}
            >
              Скопировать id страницы
            </button>
            <a className="button" href={csvUrl(buildQuery(filters, sort, dir, 1, 1).replace(/&?page=\d+/, '').replace(/&?pageSize=\d+/, ''))} download>
              Выгрузить CSV
            </a>
          </div>
        </div>
        {error ? <p className="badge danger">{error}</p> : null}
        {data ? (
          <DataTable
            columns={COLUMNS}
            rows={data.rows}
            rowKey={(row) => row.id}
            sorting={sorting}
            onSortingChange={(next) => setSorting(next)}
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={setPage}
            onRowClick={(row) => navigate(`/players/${row.id}`)}
          />
        ) : null}
      </section>
    </>
  );
}
```

- [ ] **Step 4: Проверить сборку**

Run: `bun run build:admin`
Expected: сборка проходит без ошибок TypeScript.

- [ ] **Step 5: Проверить в браузере**

Run: `bun run dev:admin` и `bun run dev:admin:web`.
Expected: на `http://localhost:5174/players` видна таблица с фильтрами; фильтр «Фракция → Тень» сужает выборку; клик по строке открывает `/players/<id>` (страница ещё заглушка — это ожидаемо до задачи 12); кнопка «Выгрузить CSV» отдаёт файл с теми же фильтрами.

- [ ] **Step 6: Закоммитить**

```bash
git add apps/admin/src/components apps/admin/src/pages/Players.tsx
git commit -m "feat(admin): таблица игроков с фильтрами и сортировкой"
```

---

### Task 10: Экран «Обзор»

**Files:**
- Modify: `apps/admin/src/pages/Overview.tsx` (заменить заглушку)
- Create: `apps/admin/src/labels.ts` — общий словарь названий фракций и кэш ответа `/api/status`
- Modify: `apps/admin/src/pages/Players.tsx` — брать названия из общего словаря
- Modify: `apps/admin/src/theme.ts` — экспорт `CHART_COLORS` для графиков
- Modify: `apps/admin/src/components/Layout.tsx` — брать статус из общего кэша, а не свой запрос

**Interfaces:**
- Consumes: `api.overview(days)` из `apps/admin/src/api.ts`; `OverviewResponse` из `apps/admin/src/types.ts`; `useFactionNames()`, `useDashboardStatus()` из `apps/admin/src/labels.ts`; `CHART_COLORS`, `LEVEL_COLORS` из `apps/admin/src/theme.ts`.
- Produces: страница обзора с KPI, графиками активности и экономики, распределением по бурам, воронкой и сводкой по фракциям.

**Решения контроллера (задача 10, по итогам ревью задачи 9):**

1. Названия фракций в клиенте берутся из данных, а не из захардкоженного словаря. Создаётся общий клиентский модуль `apps/admin/src/labels.ts`:
   - `useFactionNames()` отдаёт `Map` «код фракции → русское название»; источники по убыванию приоритета: (1) `/api/status` → `game.constants.factionNames` — сервер знает игровые названия, включая фракции, добавленные позже; (2) `FACTION_NAMES` из `@novus/shared` — та же константа, что у игрового сервера, нужна, пока в зеркале нет состояния игры; (3) исходный код фракции — если названия нет ни там, ни там.
   - Словарь — `Map`, а не объект: ключ из строки игрока не должен доставать член прототипа. Прототипные ключи (`__proto__`, `constructor`, …) подписи не получают — показывается исходный код (правило задачи 9).
   - `useDashboardStatus()` отдаёт `{ status, error }` из того же ответа `/api/status`.
2. Экран «Игроки» берёт названия из общего модуля — в таблице и в фильтрах одни и те же слова; локальный захардкоженный словарь `FACTION_LABELS` удаляется.
3. `/api/status` запрашивается один раз за жизнь страницы: промис ответа кэшируется на уровне модуля `labels.ts`, `Layout.tsx` переводится на тот же хук, поэтому дашборд не шлёт два одинаковых запроса. Сброс кэша после ручного обновления — задача 13.
4. Экран «Обзор» показывает русские названия фракций (из общего словаря — те же слова, что на «Игроки») и ключевые числа текстом: у каждого графика есть подпись или `aria-label` и текстовая сводка (итог и максимум за период) — график не единственный носитель информации.
5. Цвета графиков — конкретные значения из палитры игры, а не `var(--…)` и не свои hex: `apps/admin/src/theme.ts` экспортирует `CHART_COLORS` (значения `UI_COLORS` из `@novus/shared`) и уже содержит `LEVEL_COLORS`. Recharts пишет цвет в SVG-атрибут, где `var(--accent)` не разрешается. Распределение по бурам окрашивается по уровню бура через `LEVEL_COLORS` (для уровня вне 1–5 — нейтральный цвет темы).
6. У серий графиков русские подписи (`name="Активные"`, `name="Новые"`, …): по умолчанию Recharts показывает ключи данных (`active`, `new`, `mined`, `deposited`).
7. Состояния экрана «Обзор» разделены: загрузка, ошибка загрузки (с сообщением — экран не остаётся пустым) и пустые данные (в зеркале нет игроков) — разные тексты. При смене периода (7/30/90) ошибка прошлого запроса сбрасывается, а данные прошлого периода не показываются как текущие.
8. При неполной истории (меньше 30 дней) показывается подсказка, что метрики оценочные. Источник — `status.estimated` и `status.historyDays` из `/api/status`; контракт `/api/overview` не меняется.
9. Код в шаге 1 ниже — базовая версия; решения 1–8 обязательны к применению поверх неё. Автотестов у SPA в проекте нет (jsdom не подключён) — проверки интерфейса выполняются вживую в браузере.

- [ ] **Step 1: Написать `apps/admin/src/pages/Overview.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { api } from '../api';
import { num, percent } from '../format';
import { LEVEL_COLORS } from '../theme';
import type { OverviewResponse } from '../types';

export function Overview() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .overview(days)
      .then((value) => {
        if (alive) setData(value);
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, [days]);

  if (error) return <section className="card badge danger">{error}</section>;
  if (!data) return <section className="card">Загрузка…</section>;

  const kpis = [
    { label: 'Игроков', value: num(data.kpi.playersTotal) },
    { label: 'Активны за сутки', value: num(data.kpi.active1d) },
    { label: 'Активны за 7 дней', value: num(data.kpi.active7d) },
    { label: 'Новых сегодня', value: num(data.kpi.newToday) },
    { label: 'Не заходили 7+ дней', value: num(data.kpi.dormant7d) },
    { label: 'Не заходили 30+ дней', value: num(data.kpi.dormant30d) },
    { label: 'Риск оттока', value: num(data.kpi.highRisk) }
  ];

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Обзор</h2>
          <div className="row">
            {[7, 30, 90].map((value) => (
              <button
                key={value}
                className={days === value ? 'button active' : 'button'}
                onClick={() => setDays(value)}
              >
                {value} дней
              </button>
            ))}
          </div>
        </div>
        <div className="grid" style={{ marginTop: 12 }}>
          {kpis.map((kpi) => (
            <div key={kpi.label} className="card kpi">
              <span className="kpi-value">{kpi.value}</span>
              <span className="kpi-label">{kpi.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h3>Активность по дням</h3>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data.series}>
            <CartesianGrid stroke="#313f51" />
            <XAxis dataKey="date" tick={{ fill: '#8fa4bc', fontSize: 11 }} />
            <YAxis tick={{ fill: '#8fa4bc', fontSize: 11 }} allowDecimals={false} />
            <Tooltip
              contentStyle={{ background: '#172333', border: '1px solid #313f51', borderRadius: 8 }}
              labelStyle={{ color: '#edf3fa' }}
            />
            <Line type="monotone" dataKey="active" stroke="#3ca7d6" dot={false} />
            <Line type="monotone" dataKey="new" stroke="#3cc68a" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </section>

      <section className="card">
        <h3>Экономика по дням</h3>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data.series}>
            <CartesianGrid stroke="#313f51" />
            <XAxis dataKey="date" tick={{ fill: '#8fa4bc', fontSize: 11 }} />
            <YAxis tick={{ fill: '#8fa4bc', fontSize: 11 }} />
            <Tooltip
              contentStyle={{ background: '#172333', border: '1px solid #313f51', borderRadius: 8 }}
              labelStyle={{ color: '#edf3fa' }}
            />
            <Bar dataKey="mined" fill="#3ca7d6" />
            <Bar dataKey="deposited" fill="#e6b85c" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="grid">
        <div className="card">
          <h3>Распределение по бурам</h3>
          <table>
            <thead>
              <tr>
                <th className="left">Бур</th>
                <th>Игроков</th>
              </tr>
            </thead>
            <tbody>
              {data.drillDistribution.map((row) => (
                <tr key={row.drill}>
                  <td className="left">{row.drill}</td>
                  <td>{num(row.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>Воронка</h3>
          <table>
            <thead>
              <tr>
                <th className="left">Этап</th>
                <th>Игроков</th>
              </tr>
            </thead>
            <tbody>
              {data.funnel.map((row) => (
                <tr key={row.step}>
                  <td className="left">{row.step}</td>
                  <td>
                    {num(row.count)} <span className="muted">({percent(row.count, data.kpi.playersTotal)})</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>Фракции</h3>
        <table>
          <thead>
            <tr>
              <th className="left">Фракция</th>
              <th>Игроков</th>
              <th>Активных</th>
              <th>Добыто</th>
              <th>Сдано</th>
              <th>Вклад</th>
              <th>Котёл</th>
              <th>Очки сезона</th>
              <th>Место</th>
            </tr>
          </thead>
          <tbody>
            {data.factions.map((faction) => (
              <tr key={faction.faction}>
                <td className="left">
                  <Link to={`/factions#${faction.faction}`}>{faction.name}</Link>
                </td>
                <td>{num(faction.players)}</td>
                <td>{num(faction.active1d)}</td>
                <td>{num(faction.mined)}</td>
                <td>{num(faction.deposited)}</td>
                <td>{num(faction.contribution)}</td>
                <td>{num(faction.pot)}</td>
                <td>{num(faction.seasonScore)}</td>
                <td>{faction.place ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
```

- [ ] **Step 2: Проверить сборку и страницу**

Run: `bun run build:admin`
Expected: сборка проходит.

Run: `bun run dev:admin` и `bun run dev:admin:web`.
Expected: на `http://localhost:5174/` видны KPI-карточки, графики активности и экономики, распределение по бурам, воронка и таблица фракций.

- [ ] **Step 3: Закоммитить**

```bash
git add apps/admin/src/pages/Overview.tsx
git commit -m "feat(admin): экран обзора с KPI и графиками"
```

---

### Task 11: Экран «Фракции»

**Files:**
- Modify: `apps/admin/src/pages/Factions.tsx` (заменить заглушку)

**Interfaces:**
- Consumes: `api.factions()`, `api.faction(id)` из `apps/admin/src/api.ts`; `FactionsResponse`, `FactionDetailResponse` из `apps/admin/src/types.ts`.
- Produces: страница фракций — сравнение трёх фракций и детали каждой с топом по вкладу и динамикой котла.

**Решения контроллера (задача 11, по итогам ревью задачи 10):**

1. Названия фракций — из общего словаря `useFactionNames()` (`apps/admin/src/labels.ts`), а не из поля `name` ответа сервера: пока в зеркале нет игрового состояния, сервер отдаёт там код, а у клиента есть откат на `@novus/shared`. «Фракции», «Обзор» и «Игроки» показывают одни и те же слова.
2. Цвета графиков — из `CHART_COLORS` (`apps/admin/src/theme.ts`): не `var(--…)` и не свои hex; оси и их деления — цветом `CHART_COLORS.grid` (дефолтный серый Recharts не остаётся). У серий русские `name` («Котёл», «Очки сезона») — по умолчанию в подсказке видны ключи `pot` и `seasonScore`.
3. Состояния разделены: загрузка списка, ошибка загрузки списка (сообщение есть, таблицы нет), пустой список (в зеркале нет фракций) — разные тексты. Ошибка загрузки ДЕТАЛЕЙ не убирает таблицу сравнения: детали — отдельная карточка со своим сообщением.
4. Выбор фракции — по `useLocation().hash` из react-router, а не по `window.location.hash`: переход по ссылке на другую фракцию обязан перезапрашивать детали. Детали предыдущей фракции при этом не показываются как текущие (правило задачи 10: данные прошлого запроса не выдаются за текущие).
5. У графика динамики котла — `role="img"` с `aria-label` и текстовая сводка (последнее значение и максимум котла за период): график не единственный носитель числа. Пустая история котла — понятное сообщение, а не пустой график.
6. Подписи сегментов в топе по вкладу — по-русски, из словаря `/api/segments` (как на экране «Игроки»), с откатом на исходный код сегмента.
7. Топ по вкладу: строка игрока ведёт на его карточку `/players/<id>`; таблицы — с `scope="col"` и текстовыми заголовками (доступность как на экране «Игроки»).
8. Нестандартный ответ сервера не роняет страницу: отсутствующие или нестроковые поля приводят к понятному состоянию, а не к исключению (правило задачи 10 после фикс-раунда 1).
9. Код в шаге 1 ниже — базовая версия; решения 1–8 обязательны к применению поверх неё. Автотестов у SPA в проекте нет (jsdom не подключён) — проверки интерфейса выполняются вживую в браузере.

**Решения контроллера по фикс-раунду 1 задачи 11 (по итогам ревью задачи 11):**

1. **И-1 — сводка по остаткам, а не по потокам.** Котёл (`pot`) и очки сезона (`seasonScore`) — остатки: котёл копится из взносов и обнуляется на ЧВ, очки сезона накапливаются. Сумма дневных остатков доменного смысла не имеет: «всего» выходило в 30 раз больше «максимума» и противоречило колонке «Котёл» в таблице сравнения. Сводка по остаткам — **последнее значение с датой и максимум с датой**, суммы нет: «Котёл: на 24.12.2026 — 11 700; максимум 11 700 (24.12.2026)». Тот же текст — в видимой сводке и в `aria-label`. Сумма остаётся только там, где метрика действительно поток (на «Обзоре» — mined/deposited/active).
2. **И-2 — `daily_faction.pot` заполнялся нулём.** `recomputeDailyAggregates` читал `pot`/`season_score`/`drill5` из той же строки `daily_faction`, куда их и писал, поэтому остатки фракций всегда были нулевыми: на боевых данных график котла шёл по нулю, а «динамика котла» не показывала ничего. Источник остатков — состояние игры (`game.factions`: `pot`, `seasonScore`, `drill5Count`); цикл синхронизации получает его до пересчёта агрегатов. Требование: `recomputeDailyAggregates(db, day, game?)` принимает состояние игры и пишет остатки из него; если состояния нет или в нём нет этой фракции — прежнее значение строки сохраняется (пересчёт не обнуляет историю), а не затирается нулём. Код-образец задачи 4 выше приведён в соответствие.
3. **Тест на И-2 обязателен:** после `runSync` с поддельным upstream (`pot: 100`, `seasonScore: 10`, `drill5Count: 2`) в `daily_faction` лежат эти значения; при повторной синхронизации с изменившимся котлом значение обновляется; если фракции нет в состоянии игры — прежнее значение сохраняется.
4. **М-1/М-3 — общие помощники клиента.** `toNumber` (три копии) и `isPrototypeKey` (в react-модуле `labels.ts`) переносятся в один модуль без react — `apps/admin/src/sanitize.ts`; `labels.ts`, `factions.ts`, `segments.ts`, `pages/Overview.tsx` импортируют оттуда. Перед удалением — grep по `isPrototypeKey` и `toNumber`: все импорты поправлены.
5. **М-2 — конец файла.** `factions.ts`, `segments.ts`, `pages/Factions.tsx` заканчиваются переводом строки.
6. **М-4 — подписи таблиц.** У таблиц экрана «Фракции» (сравнение, распределение по бурам, топ по вкладу) — `<caption>` для скринридера, визуально скрытый, как в `DataTable`. Способ скрытия на клиенте один: класс в `styles.css` вместо инлайн-стиля `CAPTION_STYLE`, `DataTable` переводится на тот же класс. Тот же пробел на «Обзоре» (таблицы без подписи) закрывается в этом же раунде.
7. **М-5 — подсказка без таблицы.** Текст «Выберите фракцию в таблице…» показывается только когда таблица сравнения на экране есть; в состояниях «список не загрузился» и «ответ неполный» его нет.
8. **М-6 — `FactionSummary.name` остаётся:** поле входит в контракт ответа сервера, клиент его не использует — это норма, правка не требуется.

**Решения контроллера по фикс-раунду 2 задачи 11 (по итогам повторного ревью):**

1. **Важная находка — фракция без игроков в зеркале остаётся без истории котла.** Строки `daily_faction` писались только по фракциям, которые есть в зеркале игроков, а список фракций в таблице сравнения собирается из состояния игры. Фракция с котлом, но без игроков в зеркале, показывалась в таблице со своим котлом, а на карточке — только «История котла появится после первых дневных срезов»: ни графика, ни сводки, ни `aria-label`. Требование: строки истории получают **все** фракции — из зеркала и из состояния игры; у фракций без игроков потоковые агрегаты нулевые (`players: 0`, `active: 0`, `mined: 0`, `deposited: 0`, `contribution: 0`), остатки — из состояния игры. Тест обязателен: фракция в состоянии игры без игроков в зеркале получает строку `daily_faction` с остатками из состояния игры и нулевыми потоками.
2. **Латентный риск — пересчёт за прошлый день записал бы сегодняшний котёл в прошлую строку.** Сейчас недостижимо (единственный вызов — за текущий день), но функция экспортируется и принимает любой день. Защита: остатки из состояния игры пишутся только за день, соответствующий текущему времени. Требование: `recomputeDailyAggregates(db, day, game?, now?)`; остатки из состояния игры записываются, только если `now` задан и `day === dayOf(now)`; иначе сохраняются прежние значения строки. `performSync` передаёт `now`.
3. **Minor — пустая дата в сводке.** Нестандартный ответ без даты давал «Котёл: на  — 0». Требование: если у точки нет даты, дата в сводке не печатается — без пустого «на  » и без пустых скобок.
4. **Minor — `apps/admin/src/styles.css` без завершающего перевода строки.** Дописать LF (закрывает отложенную находку задачи 8).
5. **Minor (отложено) — расхождение колонки «Котёл» и хвоста истории, когда фракции нет в состоянии игры.** Колонка показывает 0, история — последнее известное значение. Отложено: в игре строка фракции есть всегда, а живая колонка и снимок истории расходятся по своей природе (котёл растёт между синхронизациями).

**Решения контроллера по фикс-раунду 3 задачи 11 (по итогам скоуп-ревью фикс-раунда 2):**

1. **Minor — тест «без `now` остатки остаются прежними» не различает перезапись и сохранение.** Тест повторно вызывал `recomputeDailyAggregates` с тем же состоянием игры (`pot = 100`), которым был записан прежний остаток, поэтому «перезаписать остатки из состояния игры» и «сохранить прежние значения» давали одинаковый результат. Мутация «`now` не задан — можно перезаписывать» проходила весь набор тестов. Требование: тест обязан использовать **другое** состояние игры и ждать прежнего значения — например, `recomputeDailyAggregates(db, dayOf(NOW), gameWithPot(250))` при прежнем остатке 100, и ожидать `pot === 100`.
2. **Minor (отчётность) — код-образец задачи 4 расходился с реализацией порядком блоков.** В образце блок остатков стоял до вставки дневных агрегатов, в реализации — после. Поведение одинаковое (операторы независимы), но образец приведён в соответствие с реализацией. Отчёт исполнителя утверждал «расхождений нет» — после правки плана это так и есть, но в отчёте фикс-раунда 2 формулировку нужно уточнить.

- [ ] **Step 1: Написать `apps/admin/src/pages/Factions.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { num } from '../format';
import type { FactionDetailResponse, FactionsResponse } from '../types';

export function Factions() {
  const [list, setList] = useState<FactionsResponse | null>(null);
  const [detail, setDetail] = useState<FactionDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .factions()
      .then((value) => {
        if (alive) setList(value);
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const hash = window.location.hash.replace('#', '');
    if (!hash || !list) return;
    let alive = true;
    api
      .faction(hash)
      .then((value) => {
        if (alive) setDetail(value);
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, [list]);

  if (error) return <section className="card badge danger">{error}</section>;
  if (!list) return <section className="card">Загрузка…</section>;

  return (
    <>
      <section className="card">
        <h2>Сравнение фракций</h2>
        <table>
          <thead>
            <tr>
              <th className="left">Фракция</th>
              <th>Игроков</th>
              <th>Активных за сутки</th>
              <th>Активных за 7 дней</th>
              <th>Добыто</th>
              <th>Сдано</th>
              <th>Вклад</th>
              <th>Котёл</th>
              <th>Очки сезона</th>
              <th>Бур-5</th>
              <th>Место</th>
              <th>Множитель</th>
            </tr>
          </thead>
          <tbody>
            {list.factions.map((faction) => (
              <tr key={faction.faction}>
                <td className="left">
                  <Link to={`/factions#${faction.faction}`}>{faction.name}</Link>
                </td>
                <td>{num(faction.players)}</td>
                <td>{num(faction.active1d)}</td>
                <td>{num(faction.active7d)}</td>
                <td>{num(faction.mined)}</td>
                <td>{num(faction.deposited)}</td>
                <td>{num(faction.contribution)}</td>
                <td>{num(faction.pot)}</td>
                <td>{num(faction.seasonScore)}</td>
                <td>{num(faction.drill5)}</td>
                <td>{faction.place ?? '—'}</td>
                <td>{faction.multiplier.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {detail ? (
        <>
          <section className="card" id={detail.faction}>
            <h3>{detail.name}: динамика котла</h3>
            {detail.potTimeline.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={detail.potTimeline}>
                  <CartesianGrid stroke="#313f51" />
                  <XAxis dataKey="date" tick={{ fill: '#8fa4bc', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#8fa4bc', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#172333', border: '1px solid #313f51', borderRadius: 8 }}
                    labelStyle={{ color: '#edf3fa' }}
                  />
                  <Line type="monotone" dataKey="pot" stroke="#e6b85c" dot={false} />
                  <Line type="monotone" dataKey="seasonScore" stroke="#3ca7d6" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="note">История котла появится после первых снимков.</p>
            )}
          </section>

          <section className="card">
            <h3>Распределение по бурам</h3>
            <table>
              <thead>
                <tr>
                  <th className="left">Бур</th>
                  <th>Игроков</th>
                </tr>
              </thead>
              <tbody>
                {detail.drillDistribution.map((row) => (
                  <tr key={row.drill}>
                    <td className="left">{row.drill}</td>
                    <td>{num(row.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h3>Топ по вкладу</h3>
            <table>
              <thead>
                <tr>
                  <th className="left">Игрок</th>
                  <th>Вклад</th>
                  <th>Сдано</th>
                  <th>Бур</th>
                  <th className="left">Сегмент</th>
                </tr>
              </thead>
              <tbody>
                {detail.topPlayers.map((row) => (
                  <tr key={row.id}>
                    <td className="left">
                      <Link to={`/players/${row.id}`}>{row.name}</Link>
                    </td>
                    <td>{num(row.contribution)}</td>
                    <td>{num(row.deposited)}</td>
                    <td>{row.drill}</td>
                    <td className="left">
                      <span className={`seg ${row.segment}`}>{row.segment}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <section className="card note">Выберите фракцию в таблице, чтобы увидеть детали.</section>
      )}
    </>
  );
}
```

- [ ] **Step 2: Проверить сборку и страницу**

Run: `bun run build:admin`
Expected: сборка проходит.

Expected на странице «Фракции»: таблица сравнения трёх фракций; переход по ссылке на фракцию показывает динамику котла, распределение по бурам и топ-20 по вкладу.

- [ ] **Step 3: Закоммитить**

```bash
git add apps/admin/src/pages/Factions.tsx
git commit -m "feat(admin): экран фракций с динамикой котла"
```

---

### Task 12: Экран «Карточка игрока»

**Files:**
- Modify: `apps/admin/src/pages/PlayerCard.tsx` (заменить заглушку)

**Interfaces:**
- Consumes: `api.player(id)` из `apps/admin/src/api.ts`; `PlayerDetailResponse` из `apps/admin/src/types.ts`; `LEVEL_COLORS` из `apps/admin/src/theme.ts`.
- Produces: страница игрока с полным профилем, составом и дневной историей.

**Решения контроллера (задача 12, по итогам ревью задач 10–11):**

1. Название фракции — из общего словаря `useFactionNames()` / `factionLabel()` (`apps/admin/src/labels.ts`), а не из локальной карты `FACTION_NAMES` внутри файла: свои копии на трёх экранах разъезжаются с игровыми названиями (уже ловили такое расхождение в коммите `8b72293`). Источники словаря — по убыванию приоритета: состояние игры (`/api/status` → `game.constants.factionNames`) → `FACTION_NAMES` из `@novus/shared` → исходный код фракции. Исходный код показывается, только если названия нет ни в состоянии игры, ни в константах игры.
2. Подпись сегмента — по-русски из `/api/segments` через общий модуль `apps/admin/src/segments.ts` (`sanitizeSegments`, `buildSegmentLabels`, `segmentLabel`), с откатом на исходный код. Класс `seg <код>` для цвета остаётся прежним.
3. Ответ сервера санитайзится новым общим модулем `apps/admin/src/player.ts` (`sanitizePlayerDetail`): нечисловые значения → 0, нестроковые → пустая строка, отсутствующие поля → понятное состояние «Ответ сервера неполный — карточка игрока не показана», а не исключение. Серверные модули `apps/admin/server/*` клиент не импортирует.
4. Состояния разделены: загрузка, ошибка загрузки, неполный ответ, пустая история — разные тексты. Ошибка загрузки карточки не должна выглядеть как «карточка есть, но пустая».
5. Цвета графиков — из `CHART_COLORS` (`apps/admin/src/theme.ts`): свои hex и `var(--…)` в атрибутах SVG не остаются. У серий русские `name` («Добыто», «Сдано», «Уровень бура»), оси, деления, курсор и активная точка — цветом палитры. У каждого графика `role="img"` с `aria-label` и текстовая сводка рядом: график не единственный носитель числа.
6. **Две шкалы — два графика.** В коде-образце три серии (`drill`, `mined`, `deposited`) на одной оси Y: уровень бура (1–5) прижат к нулю, две серии не читаются. Требование: отдельный график «Добыча и сдача по дням» (две серии сопоставимого масштаба) и отдельный «Уровень бура по дням» (целые значения, `allowDecimals={false}`).
7. **Сводка по накопленным значениям — без суммы.** `player_daily.mined` и `deposited` — это накопленные итоги (`total_mined`, `deposited`), а не дневные потоки; суммировать их по дням бессмысленно — ровно та ошибка, что закрыта в задаче 11 для котла. Сводка — последнее значение с датой и максимум с датой. Рядом — сколько дней в истории и сколько из них активных (`plural` из `apps/admin/src/format.ts`).
8. Таблицы: `scope="col"`, текстовые заголовки и визуально скрытая `<caption>` (класс `.visually-hidden`, как в задаче 11) — и у таблиц с колонками («Руда по уровням»), и у таблиц «База»/«Активность», где колонок-заголовков нет.
9. Цвет уровня в таблице руды — `LEVEL_COLORS[level] ?? CHART_COLORS.muted` (для уровня вне 1–5 не должно быть пустого цвета).
10. Если `player.estimated` — подсказка «метрики оценочные: истории в зеркале меньше 30 дней» (как на «Обзоре»).
11. Блок «Вклад в котёл фракции» — из `data.faction` (живое состояние игры) с русским названием из общего словаря; если состояния игры нет, блок не показывается.
12. Код в шаге 1 ниже — базовая версия; решения 1–11 обязательны к применению поверх неё. Автотестов у SPA в проекте нет (jsdom не подключён) — проверки интерфейса выполняются вживую в браузере.

**Решения контроллера по фикс-раунду 1 задачи 12 (по итогам ревью задачи 12):**

1. **Minor — формулировка решения 1 уточнена** (см. пункт 1 выше): поведение кода правильное — оно следует общему словарю `labels.ts` с тремя источниками по убыванию приоритета (состояние игры → `FACTION_NAMES` из `@novus/shared` → исходный код). Правки кода не требуются.
2. **Minor — поля профиля, которые санитайзились, но не показывались.** Ответ `GET /api/players/:id` содержит поля, которых не было на карточке: `totalStock`, `rareMined`, `processed`, `pendingDrill`, `dailyProcessed`, `drillPerDay`, `minedPerDay`, `depositedPerDay`, `daysSinceLastSeen`. Карточка задумана как полный профиль, поэтому они должны быть видны. Требование: в блоке «База» добавить строки «Всего в наличии» (`totalStock`), «Обработано» (`processed`), «Редкой руды добыто» (`rareMined`), «Бур в очереди» (`pendingDrill`); в блоке «Активность» — «Дней без захода» (`daysSinceLastSeen`), «Обработано за день» (`dailyProcessed`), «В среднем за день: бур» (`drillPerDay`), «В среднем за день: добыто» (`minedPerDay`), «В среднем за день: сдано» (`depositedPerDay`). Названия — русские, значения через `num()`.
3. **Minor — ось графика «Уровень бура по дням» занимает треть пустотой.** Recharts добавляет к домену отступы, из-за чего при максимуме 5 шкала уходила в 8. Требование: для этого графика домен `[0, максимум уровня в истории]` (минимум 1), чтобы линия читалась. График «Добыча и сдача по дням» остаётся с автоматическим доменом.
4. **Minor (отложено) — текст ошибки вида «запрос /api/players/<id> не удался: 404».** Формат общий для всего клиента (`apps/admin/src/api.ts`, решение задачи 8): сообщение русское и понятное, отдельная правка ради одной карточки не нужна.

**Решения контроллера по фикс-раунду 2 задачи 12 (по итогам скоуп-ревью фикс-раунда 1):**

1. **Minor — деления оси «Уровень бура по дням» неравномерны.** При домене `[0, 5]` Recharts рисует деления `0, 2, 5` — шаг прыгает, уровни 1–4 не подписаны, шкала выглядит сломанной. Требование: для этого графика задать **явные деления** — целые числа от 0 до максимума уровня в истории включительно (например `[0,1,2,3,4,5]`). Если максимум больше 10, деления не задаём (ось останется автоматической, иначе подписи слипятся). График «Добыча и сдача по дням» не трогаем — у него автоматический домен.
2. **Minor (отложено) — поведение домена оси не защищено автотестом.** У SPA в проекте нет тестовой инфраструктуры (jsdom не подключён) — проверка только живая. Общая задача проекта, не эта.

- [ ] **Step 1: Написать `apps/admin/src/pages/PlayerCard.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { date, dateTime, num } from '../format';
import { LEVEL_COLORS } from '../theme';
import type { PlayerDetailResponse } from '../types';

const FACTION_NAMES: Record<string, string> = {
  crystal: 'Кристалл',
  vortex: 'Вихрь',
  shadow: 'Тень'
};

export function PlayerCard() {
  const { id = '' } = useParams();
  const [data, setData] = useState<PlayerDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .player(id)
      .then((value) => {
        if (alive) setData(value);
      })
      .catch((cause: Error) => {
        if (alive) setError(cause.message);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) return <section className="card badge danger">{error}</section>;
  if (!data) return <section className="card">Загрузка…</section>;

  const player = data.player;
  const levels = Object.keys(player.minedByLevel).sort((a, b) => Number(a) - Number(b));

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2 style={{ margin: 0 }}>{player.name}</h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              {FACTION_NAMES[player.faction] ?? player.faction} · {player.platform} · в игре {player.ageDays} дн ·{' '}
              <span className={`seg ${player.segment}`}>{player.segment}</span>
            </p>
          </div>
          <Link className="button" to="/players">
            К списку игроков
          </Link>
        </div>
        <div className="grid" style={{ marginTop: 12 }}>
          <div className="card kpi">
            <span className="kpi-value">{player.drill}</span>
            <span className="kpi-label">Бур</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{num(player.totalMined)}</span>
            <span className="kpi-label">Добыто</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{num(player.contribution)}</span>
            <span className="kpi-label">Вклад</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{num(player.deposited)}</span>
            <span className="kpi-label">Сдано</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{player.activeDays30}</span>
            <span className="kpi-label">Активных дней за 30</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{player.progressIndex}%</span>
            <span className="kpi-label">Прогресс в когорте</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{player.churnRisk}</span>
            <span className="kpi-label">Риск оттока</span>
          </div>
          <div className="card kpi">
            <span className="kpi-value">{player.dailyStreak}</span>
            <span className="kpi-label">Стрик дней</span>
          </div>
        </div>
      </section>

      <section className="grid">
        <div className="card">
          <h3>Руда по уровням</h3>
          <table>
            <thead>
              <tr>
                <th className="left">Уровень</th>
                <th>Добыто</th>
                <th>В наличии</th>
              </tr>
            </thead>
            <tbody>
              {levels.map((level) => (
                <tr key={level}>
                  <td className="left" style={{ color: LEVEL_COLORS[level] }}>
                    +{level}
                  </td>
                  <td>{num(player.minedByLevel[level] ?? 0)}</td>
                  <td>{num(player.stockByLevel[level] ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>База</h3>
          <table>
            <tbody>
              <tr>
                <td className="left">Хранилище</td>
                <td>{player.storage}</td>
              </tr>
              <tr>
                <td className="left">Реактор</td>
                <td>{player.reactor}</td>
              </tr>
              <tr>
                <td className="left">Связь</td>
                <td>{player.comm}</td>
              </tr>
              <tr>
                <td className="left">Телепорт</td>
                <td>{player.teleport}</td>
              </tr>
              <tr>
                <td className="left">Переработка: авто / плавка</td>
                <td>
                  {player.processorAuto} / {player.processorSmelt}
                </td>
              </tr>
              <tr>
                <td className="left">Радар</td>
                <td>{player.radar}</td>
              </tr>
              <tr>
                <td className="left">Усилители</td>
                <td>
                  {player.enhancerCount} (сумма уровней {player.enhancerPower})
                </td>
              </tr>
              <tr>
                <td className="left">Оружие</td>
                <td>{player.weapons.length > 0 ? player.weapons.join(', ') : '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>Активность</h3>
          <table>
            <tbody>
              <tr>
                <td className="left">Регистрация</td>
                <td>{date(player.createdAt)}</td>
              </tr>
              <tr>
                <td className="left">Последний заход</td>
                <td>{dateTime(player.lastActiveAt)}</td>
              </tr>
              <tr>
                <td className="left">Авторизаций за 30 дней</td>
                <td>{player.logins30d}</td>
              </tr>
              <tr>
                <td className="left">Тапов сегодня</td>
                <td>{num(player.dailyTaps)}</td>
              </tr>
              <tr>
                <td className="left">Добыча за день</td>
                <td>{num(player.dailyMined)}</td>
              </tr>
              <tr>
                <td className="left">Сдано за день</td>
                <td>{num(player.dailyDeposited)}</td>
              </tr>
            </tbody>
          </table>
          {data.faction ? (
            <p className="note">
              Вклад в котёл фракции «{data.faction.name}»: {num(data.faction.pot)}, очки сезона{' '}
              {num(data.faction.seasonScore)}.
            </p>
          ) : null}
        </div>
      </section>

      <section className="card">
        <h3>История по дням</h3>
        {data.daily.length > 0 ? (
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={data.daily}>
              <CartesianGrid stroke="#313f51" />
              <XAxis dataKey="date" tick={{ fill: '#8fa4bc', fontSize: 11 }} />
              <YAxis tick={{ fill: '#8fa4bc', fontSize: 11 }} />
              <Tooltip
                contentStyle={{ background: '#172333', border: '1px solid #313f51', borderRadius: 8 }}
                labelStyle={{ color: '#edf3fa' }}
              />
              <Line type="monotone" dataKey="drill" stroke="#3ca7d6" dot={false} />
              <Line type="monotone" dataKey="mined" stroke="#3cc68a" dot={false} />
              <Line type="monotone" dataKey="deposited" stroke="#e6b85c" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <p className="note">История появится после первых снимков: каждый день делается срез активности.</p>
        )}
      </section>
    </>
  );
}
```

- [ ] **Step 2: Проверить сборку и страницу**

Run: `bun run build:admin`
Expected: сборка проходит.

Expected: переход по игроку из таблицы открывает карточку с KPI, рудой по уровням, базой, активностью и дневным графиком.

- [ ] **Step 3: Закоммитить**

```bash
git add apps/admin/src/pages/PlayerCard.tsx
git commit -m "feat(admin): карточка игрока с историей"
```

---

### Task 13: Экран «Данные» и ручное обновление

**Files:**
- Modify: `apps/admin/src/pages/DataStatus.tsx` (заменить заглушку)

**Interfaces:**
- Consumes: `api.status()`, `api.refresh()`, `api.segments()` из `apps/admin/src/api.ts`.
- Produces: страница состояния данных — последняя синхронизация, ошибка, начало истории, размеры сегментов, кнопка «Обновить сейчас».

**Решения контроллера (задача 13, по итогам ревью задач 10–12):**

1. **Экран берёт статус из общего кэша.** Статус — из `useDashboardStatus()` (`apps/admin/src/labels.ts`), а не из отдельного запроса `api.status()`: страница иначе шлёт второй запрос и может показать данные, расходящиеся с шапкой. Общий кэш отдаёт уже санитайзенный ответ — свой санитайз на экране не нужен.
2. **Сброс общего кэша после ручного обновления (отложенная находка задачи 10).** В `apps/admin/src/labels.ts` добавить экспорт `resetDashboardStatus()`: он сбрасывает запомненный промис ответа и перезапрашивает статус, раздавая свежий ответ всем подписчикам (шапка, «Обзор», «Данные»). После успешного `POST /api/refresh` экран вызывает его — иначе после обновления и шапка, и страница показывали бы прежние данные. Кэш должен перезапрашиваться один раз, а не по подписчику.
3. **Состояния разделены:** загрузка, ошибка загрузки статуса (в том числе неполный ответ — сообщение приходит из общего кэша), данные есть. В коде-образце при ошибке `status` остаётся `null`, и экран бесконечно показывает «Загрузка…» — так быть не должно.
4. **Сегменты — через общий модуль `apps/admin/src/segments.ts`** (`sanitizeSegments`, `buildSegmentLabels`, `segmentLabel`): подпись по-русски, при отсутствии — исходный код. При сбое `/api/segments` — заметка с причиной и коды сегментов, а не падение.
5. **Состояние сезона — по-русски.** `status.game.season.state` приходит английским (`pending` / `active` / `ended`): показывать «ожидает» / «идёт» / «завершён», а не сырой код.
6. **Ошибка синхронизации в ответе на обновление.** Сервер отдаёт `200 OK` даже тогда, когда синхронизация не удалась: ошибка лежит в `sync.lastError` (цикл синхронизации перехватывает сбой сам). Клиент обязан смотреть `sync.lastError` в ответе `api.refresh()` и показывать «Обновление не удалось: <текст ошибки>», а не рапортовать об успехе.
7. **Кнопка «Обновить сейчас»:** состояния — «Обновить сейчас», «Обновляю…» (кнопка заблокирована, повторное нажатие невозможно), успех («Данные обновлены») и ошибка (бейдж с причиной). Ошибка обновления показывается рядом с кнопкой и не стирает таблицу состояния: таблица описывает последнее известное состояние зеркала, а не результат обновления.
8. **Последняя ошибка синхронизации** — показывать и текст, и время (`sync.lastErrorAt`): когда именно обновление падало.
9. **Таблицы** — с визуально скрытой `<caption>` (класс `.visually-hidden`), как в задачах 11–12; числа и даты — через `format.ts` (`num`, `date`, `dateTime`, `ago`).
10. **Подсказка про оценочные метрики** — в том же духе, что на «Обзоре» и в карточке игрока: «Метрики оценочные: истории в зеркале меньше 30 дней».
11. Код в шаге 1 ниже — базовая версия; решения 1–10 обязательны к применению поверх неё. Автотестов у SPA в проекте нет (jsdom не подключён) — проверки интерфейса выполняются вживую в браузере.

**Решения контроллера по фикс-раунду 1 задачи 13 (по итогам ревью задачи 13):**

1. **Important — устаревшее состояние показывалось как актуальное.** После успешной загрузки сбой повторного запроса `/api/status` оставлял на экране прежние значения, а бейдж ошибки рисовался только в ветке «статуса нет»: оператор читал состояние игры как актуальное, без пометки. Требование: ошибка загрузки статуса видна на экране «Данные» **всегда** (не только когда статуса нет), а если статус показан вместе с ошибкой — рядом явная пометка «Показаны последние известные данные». В шапке (`components/Layout.tsx`) бейдж состояния при ошибке тоже помечается как прежний (например «обновлено N назад · игроков N · прежние данные»): правка задачи 10 — данные прошлого запроса не выдаются за текущие.
2. **Important — неполный вложенный объект `game` ронял весь SPA.** `sanitizeStatus` (`labels.ts`) проверяет `sync`, но `game` пробрасывает как есть; экран читает `status.game.season.state` и `status.game.chipwars.length` — ответ с битым `game` давал белый экран. Требование: в `sanitizeStatus` состояние игры проверяется — если это не объект либо в нём нет корректных `season` (объект) и `chipwars` (массив), состояние игры считается отсутствующим (`null`), и экран показывает «—», как при пустом зеркале. Экран дополнительно читает эти поля безопасно (`status.game?.season?.state`), чтобы изменение санитайза не роняло страницу.
3. **Minor — дублирование текста ошибки.** Экран определяет свой `errorMessage`, почти такой же, как в `labels.ts`. Требование: использовать общий помощник — экспортировать текст ошибки из `labels.ts` и импортировать его в экран, локальную копию удалить.
4. **Minor — мёртвое поле в запасном списке сегментов.** При сбое `/api/segments` экран строит запасной список с пустой подписью, которая нигде не читается. Требование: в этом случае показывать коды и числа прямо из `status.segments`, без фабрики с пустой подписью.
5. **Minor (отложено) — `/api/segments` не кэшируется:** его запрашивают все экраны (четыре запроса за тур по вкладкам). Это заметка об избыточности, а не дефект приёмки; общий кэш сегментов затрагивает экраны «Игроки» и «Фракции» с их раздельной обработкой ошибок — отложено до финального ревью ветки.
6. **Minor (отложено) — текст ошибки синхронизации приходит по-английски** («fetch failed»): это серверный текст Node из `apps/admin/server/ingest.ts`, задача 13 сервер не трогает.

**Решения контроллера по фикс-раунду 2 задачи 13 (по итогам скоуп-ревью фикс-раунда 1):**

1. **Minor — локальные копии помощника текста ошибки остались на двух экранах.** `apps/admin/src/pages/Factions.tsx` и `apps/admin/src/pages/PlayerCard.tsx` содержат свои `errorMessage(cause, fallback)` — ту же логику, что теперь в общем помощнике `dashboardErrorMessage` из `labels.ts`. Требование: обе страницы импортируют общий помощник, локальные копии удаляются. Правка правки R3 доводится до конца по всему клиенту.
2. **Minor — `sanitizeGame` принимает массив за `season`.** Проверка `typeof value.season !== "object"` для массива даёт `"object"`, поэтому `season: []` проходит санитайз. Требование: в условии отбраковки добавить `Array.isArray(value.season)` — состояние игры считается непригодным и показывается как отсутствующее.
3. **Minor (текст) — «Данные обновлены» рядом с ошибкой статуса читается как подтверждение актуальности чисел.** Когда обновление прошло, а следующий ответ статуса не прочитан, на экране стоят оба бейджа. Требование: бейдж успеха называется «Обновление выполнено» — он говорит о результате запроса, а не о свежести показанных чисел (свежесть помечается отдельно — «прежние данные»).
4. **Minor (отложено) — запасная таблица сегментов при сбое `/api/segments` показывает значения из прежнего статуса без отдельной пометки.** Пометка «Показаны последние известные данные» стоит над таблицей зеркала и относится к статусу целиком, включая эту таблицу.

- [ ] **Step 1: Написать `apps/admin/src/pages/DataStatus.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { api } from '../api';
import { date, dateTime, num } from '../format';
import type { SegmentsResponse, StatusResponse } from '../types';

export function DataStatus() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [segments, setSegments] = useState<SegmentsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = () => {
    api
      .status()
      .then((value) => setStatus(value))
      .catch((cause: Error) => setError(cause.message));
    api
      .segments()
      .then((value) => setSegments(value))
      .catch((cause: Error) => setError(cause.message));
  };

  useEffect(reload, []);

  const refresh = async () => {
    setBusy(true);
    try {
      await api.refresh();
      reload();
      setError(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <section className="card">Загрузка…</section>;

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Данные</h2>
          <button className="button" onClick={() => void refresh()} disabled={busy}>
            {busy ? 'Обновляю…' : 'Обновить сейчас'}
          </button>
        </div>
        {error ? <p className="badge danger">{error}</p> : null}
        <table style={{ marginTop: 12 }}>
          <tbody>
            <tr>
              <td className="left">Последняя синхронизация</td>
              <td>{dateTime(status.sync.lastSyncAt)}</td>
            </tr>
            <tr>
              <td className="left">Полный снимок</td>
              <td>{dateTime(status.sync.lastFullSyncAt)}</td>
            </tr>
            <tr>
              <td className="left">Игроков в зеркале</td>
              <td>{num(status.sync.players)}</td>
            </tr>
            <tr>
              <td className="left">История с</td>
              <td>
                {status.sync.historySince === null ? '—' : date(status.sync.historySince * 86_400_000)}{' '}
                <span className="muted">({status.historyDays} дн)</span>
              </td>
            </tr>
            <tr>
              <td className="left">Метрики скорости</td>
              <td>
                {status.estimated
                  ? 'оценка: истории пока меньше 30 дней'
                  : 'точные: окно 30 дней закрыто'}
              </td>
            </tr>
            <tr>
              <td className="left">Последняя ошибка</td>
              <td>{status.sync.lastError ? status.sync.lastError : '—'}</td>
            </tr>
            <tr>
              <td className="left">Сезон</td>
              <td>{status.game ? `${status.game.season.state}, старт ${date(status.game.season.startedAt ?? 0)}` : '—'}</td>
            </tr>
            <tr>
              <td className="left">Чип-войн проведено</td>
              <td>{status.game ? status.game.chipwars.length : 0}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Сегменты</h3>
        <table>
          <thead>
            <tr>
              <th className="left">Сегмент</th>
              <th>Игроков</th>
            </tr>
          </thead>
          <tbody>
            {(segments?.segments ?? []).map((segment) => (
              <tr key={segment.id}>
                <td className="left">{segment.label}</td>
                <td>{num(segment.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
```

- [ ] **Step 2: Проверить сборку и страницу**

Run: `bun run build:admin`
Expected: сборка проходит.

Expected: на странице «Данные» видны дата последней синхронизации, размеры сегментов и «история с N дн»; кнопка «Обновить сейчас» перезапрашивает игровой сервер (проверяется по изменившемуся времени синхронизации).

- [ ] **Step 3: Закоммитить**

```bash
git add apps/admin/src/pages/DataStatus.tsx
git commit -m "feat(admin): экран состояния данных и ручное обновление"
```

---

### Task 14: Обвязка — переменные окружения, документация, финальная проверка

**Files:**
- Modify: `.env.example`
- Create: `apps/admin/README.md`
- Modify: `AGENTS.md`
- Modify: `package.json` — корневые скрипты переводятся на bun
- Create: `apps/admin/src/ErrorBoundary.tsx` — граница ошибок для SPA
- Modify: `apps/admin/src/components/Layout.tsx` — граница вокруг `<Outlet />`
- Create: `apps/admin/src/players.ts` — приведение ответа `/api/players` к ожидаемому виду
- Modify: `apps/admin/src/pages/Players.tsx` — применение приведения ответа
- Modify: `apps/admin/server/config.ts` — порт дашборда из `ADMIN_PORT`
- Modify: `apps/admin/vite.config.ts` — прокси dev-сервера на порт дашборда
- Create: `apps/admin/test/config.test.ts`
- `docs/wiki/` — не трогаем, см. решение 5
- Modify: `README.md` — корневой README переводится на bun
- Create: `apps/admin/port.ts` — общее правило выбора порта дашборда

**Interfaces:**
- Consumes: всё, что собрано в Tasks 1–13.
- Produces: документированный запуск дашборда, обновлённая карта проекта и SPA, которая не гаснет целиком при падении одной страницы.

**Решения контроллера (задача 14):**

1. В SPA нет границы ошибок: падение любой страницы (например, из-за нестандартного ответа сервера) гасит всё приложение — вместо экрана с сообщением получается белый лист без навигации. Добавляется `apps/admin/src/ErrorBoundary.tsx` — класс-компонент с `getDerivedStateFromError` и `componentDidCatch`; при ошибке показывается русское сообщение «Что-то пошло не так» и кнопка «Обновить страницу». Граница оборачивает `<Outlet />` в `apps/admin/src/components/Layout.tsx`, а не всё приложение: шапка с навигацией и статусом синхронизации остаётся доступной, упавшая страница не уносит остальные экраны. `App.tsx` при этом не меняется.

2. Граница ошибок — страховка, а не исправление: она ловит падение при рендере, но не объясняет причину и не спасает страницу от повреждённых данных. Поэтому отложенная находка ревью задачи 10 «нестандартное тело `/api/players` не санитайзится» закрывается санитайзом ответа списка игроков: новый модуль `apps/admin/src/players.ts` приводит ответ к ожидаемому виду (числа — через `toNumber` из `sanitize.ts`, строки — проверкой типа, `rows` — только массив), а `Players.tsx` применяет его к ответу. Нестандартный или неполный ответ должен давать понятное состояние на экране («неполный ответ»/ошибка), а не исключение. Ответ карточки игрока уже приводится к виду в `apps/admin/src/player.ts` — общие числа берутся из `sanitize.ts`, копия `toNumber` в новом модуле недопустима.

3. Порт дашборда: план и `.env.example` пишут `ADMIN_PORT`, а код читал только `PORT`. Один `.env` на оба процесса не годится: игровой сервер занимает `PORT=3000`, и дашборд на том же `PORT` не поднимется. Поэтому `apps/admin/server/config.ts` читает порт как `ADMIN_PORT` → `PORT` → `3100`, а `apps/admin/vite.config.ts` строит прокси dev-сервера по тому же правилу — иначе смена порта разъедется с прокси и Vite будет стучаться не туда. Добавляется `apps/admin/test/config.test.ts` на все три ветки выбора порта.

4. Проект живёт на bun (`bun.lock`), npm-реестр в этом окружении недоступен, а корневые скрипты `package.json` до сих пор вызывают `npm run … -w`. Они переводятся на `bun run --filter <workspace> <script>`; `bun run --filter` проверен на bun 1.5.0. `AGENTS.md` и `apps/admin/README.md` показывают только bun-команды. После правки нужно убедиться, что стартуют все корневые скрипты: `test`, `build`, `build:admin`, `dev:admin`, `dev:admin:web`, `start:admin`, `e2e` (последний требует собранного клиента).

5. Вики обновляются в Qoder, а содержимое страниц генерируется в его GUI — из репозитория это сделать нельзя. База Qoder сейчас содержит 88 страниц, ни одной про `apps/admin`, а последний её прогон сделан на коммите до дашборда; экспорт `node scripts/export-repowiki.mjs` поэтому даст тот же старый набор страниц и просто перезапишет `docs/wiki/`. Значит `docs/wiki/` в этой ветке не трогаем — правило «производная от Qoder» действует. В `AGENTS.md` и `apps/admin/README.md` добавляется короткая заметка: страницы вики про дашборд появятся после перегенерации в Qoder и экспорта `node scripts/export-repowiki.mjs`. Это ручной шаг владельца и задачу он не блокирует.

6. `apps/admin/README.md` — пример запуска в PowerShell (`$env:ADMIN_API_TOKEN='…'; $env:ADMIN_PASSWORD='…'; bun run dev:admin`), а не POSIX-форма: `VAR=value bun run` в PowerShell 5.1 не работает. Отдельно указать, что `.env` автоматически не читается — сервер дашборда берёт переменные из окружения процесса.

7. Приёмка задачи 14 — живой прогон целиком, а не только тесты:
   - `bun run dev:server` (игровой сервер, `PORT=3000`) и `bun run dev:admin` (дашборд, `ADMIN_PORT=3100`) с одним и тем же `ADMIN_API_TOKEN`;
   - dev-вход в игру: `POST /api/auth` с `{"platform":"dev","devUid":"<uid>","name":"<имя>"}` — создать 2–3 игрока;
   - на странице «Данные» нажать «Обновить сейчас»: игроки появляются в таблице «Игроки», а `energy_at` игроков обновляется;
   - открыть вживую прод-сборку: `bun run build:admin`, затем `bun run start:admin` и страница `http://localhost:3100/` под HTTP Basic — интерфейс открывается и страницы работают (отложенная находка ревью задачи 10: до этого прод-сборка не открывалась);
   - без `ADMIN_PASSWORD` дашборд отвечает 503 на всех маршрутах; `/api/admin/*` игрового сервера отдаёт 401 без токена и 503, если токен не настроен;
   - расхождение по Node: план требовал Node 22, проверка идёт на Node 24.22.2 — фиксируется в отчёте и задачу не блокирует.

8. База-зеркало дашборда не должна пересекаться с базой игры. Сейчас переменная `DB_PATH` называется одинаково у обоих процессов, а `.env.example` задаёт её один раз — `DB_PATH=data/novus.sqlite` для игры. Оператор, задавший `DB_PATH` один раз на оба процесса, получит дашборд, который откроет игровую базу и напишет в неё свои таблицы — прямое нарушение глобального ограничения «дашборд не открывает игровую базу и не пишет в неё». Поэтому у дашборда своя переменная: `ADMIN_DB_PATH` (по умолчанию `apps/admin/data/admin.sqlite`), а `DB_PATH` дашборд не читает вовсе — запасного варианта нет, иначе опасность вернётся. Игровой сервер продолжает читать `DB_PATH` как раньше. В `.env.example` блок дашборда дополняется строкой `ADMIN_DB_PATH=`, в `apps/admin/README.md` строка `DB_PATH` заменяется на `ADMIN_DB_PATH` с пометкой «путь к базе-зеркалу дашборда, не должен совпадать с путём базы игры». Образец README в шаге 2 ниже в этом месте заменён этим решением.

9. Корневой `README.md` переводится на bun вместе с `AGENTS.md`: в нём остались `npm test`, `npm run dev:server`, `npm run build`, `npm run e2e`, `npm i -D playwright`, а `AGENTS.md` отсылает читателя именно к разделу «Команды» в `README.md`. В этом окружении npm-реестр недоступен — команды из README не выполнятся. В `README.md` заменяются npm-команды на bun-команды и добавляются команды админ-дашборда (`bun run dev:admin`, `bun run dev:admin:web`, `bun run build:admin`, `bun run start:admin`).

10. Правило выбора порта живёт в двух копиях — в `apps/admin/server/config.ts` и в `apps/admin/vite.config.ts`, — и расхождение между ними никем не проверяется. Правило выносится в общий модуль `apps/admin/port.ts` с экспортом `resolveAdminPort(env)`, который импортируют и серверный конфиг, и Vite-конфиг; клиентский бандл при этом серверные модули не тянет (в `apps/admin/src` импорта нет). Если импорт из Vite-конфига даёт предупреждение сборщика или конфликтует с `tsc`, разрешается оставить правило в двух местах, но тогда в `apps/admin/test/config.test.ts` добавляется проверка, что оба правила дают одинаковый порт на одинаковых наборах переменных. Тест покрывает три обязательные ветки (`ADMIN_PORT` важнее `PORT`, `PORT` как запасной, 3100 по умолчанию) и граничные значения: нечисловая строка, `0`, пробелы, пустая строка.

11. Граница ошибок не должна запирать пользователя на экране ошибки: сейчас она остаётся в состоянии сбоя при переходе на другую вкладку, и единственный выход — полная перезагрузка. Граница получает `resetKey` (текущий маршрут), и при его смене состояние ошибки сбрасывается: переход на другую вкладку снова показывает её содержимое. Кнопка «Обновить страницу» продолжает работать.

12. `total` в ответе `/api/players` при отсутствии поля не должен превращаться в ноль: иначе шапка таблицы сообщает «ничего не найдено», хотя строки нарисованы. Если поле отсутствует или не является конечным числом, берётся число строк на странице; если поле есть — значение сервера.

13. `apps/admin/README.md` должен быть точным: цикл синхронизации тянет не только `/api/admin/snapshot?since=…`, но и `/api/admin/game` (сезон, рейтинг и котлы фракций для экранов «Обзор» и «Фракции»); в быстром старте порт `:3100` подаётся как значение по умолчанию, а не как гарантия (порядок переменных — `ADMIN_PORT` → `PORT` → 3100).

- [ ] **Step 1: Дополнить `.env.example`**

Добавить в конец файла:

```
# --- Админ-дашборд (apps/admin) ---
# Токен доступа дашборда к /api/admin/* игрового сервера. Один и тот же в обоих
# процессах. Без него игровой сервер отдаёт 503 на админ-эндпоинты.
ADMIN_API_TOKEN=

# Логин и пароль администратора для HTTP Basic. Без пароля дашборд отвечает 503
# на все маршруты и не открывается вовсе.
ADMIN_USER=admin
ADMIN_PASSWORD=

# Адрес игрового сервера для опроса данных.
GAME_API_URL=http://localhost:3000

# Порт дашборда. Свой, чтобы не мешать игровому серверу на PORT=3000.
ADMIN_PORT=3100

# Как часто дашборд опрашивает игровой сервер, мс.
SYNC_INTERVAL_MS=300000
```

- [ ] **Step 2: Написать `apps/admin/README.md`**

```markdown
# Админ-дашборд «Новус-9»

Отдельное приложение для администраторов: экономика фракций и игроков, активность,
скорость прогресса, сегменты и фильтры по всем параметрам. Только чтение.

Приложение не связано с игровым клиентом: другой порт, другой процесс, своя база.
Игровой сервер отдаёт данные через read-only `/api/admin/*` по токену `ADMIN_API_TOKEN`.

## Запуск

PowerShell:

```powershell
$env:ADMIN_API_TOKEN='secret'
$env:ADMIN_PASSWORD='secret'
bun run dev:admin      # API дашборда на :3100
bun run dev:admin:web  # Vite дашборда на :5174
```

Переменные задаются в окружении процесса: `.env` автоматически не читается.

Без `ADMIN_PASSWORD` дашборд отвечает 503 на все маршруты. Без `ADMIN_API_TOKEN` игровой
сервер не отдаст данные (503 на `/api/admin/*`).

В бою: `bun run build:admin` кладёт SPA в `apps/admin/dist`, затем
`bun run start:admin` — Express отдаёт и API, и собранный интерфейс на одном порту.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `ADMIN_API_TOKEN` | нет | токен доступа к `/api/admin/*` игрового сервера |
| `ADMIN_USER` | `admin` | логин для HTTP Basic |
| `ADMIN_PASSWORD` | нет | пароль; без него дашборд закрыт (503) |
| `GAME_API_URL` | `http://localhost:3000` | адрес игрового сервера |
| `ADMIN_PORT` | `3100` | порт дашборда; если не задан, берётся `PORT` |
| `SYNC_INTERVAL_MS` | `300000` | период опроса игрового API |
| `ADMIN_DB_PATH` | `apps/admin/data/admin.sqlite` | база-зеркало дашборда; `DB_PATH` (база игры) дашборд не читает |

## Как работают данные

- Раз в `SYNC_INTERVAL_MS` дашборд тянет `/api/admin/snapshot?since=…` и раскладывает
  строки в `mirror_players` и дневные срезы `player_daily`.
- Полный снимок (без `since`) делается при первом запуске и раз в сутки.
- Скорость прогресса и активность считаются по окну в 30 суток. Пока истории меньше,
  метрики помечены как оценка — это видно на странице «Данные».
- Игра в базу дашборда не пишет и в игровую базу не пишет.

## Экраны

- **Обзор** — KPI, активность и экономика по дням, распределение по бурам, воронка.
- **Фракции** — сравнение фракций, динамика котла, топ по вкладу.
- **Игроки** — таблица со всеми фильтрами, сортировкой и выгрузкой CSV.
- **Карточка игрока** — профиль, состав, дневная история.
- **Данные** — статус синхронизации, сегменты, ручное обновление.

## Вики

Страницы вики про дашборд появятся в `docs/wiki/` после перегенерации вики в Qoder
и экспорта `node scripts/export-repowiki.mjs` из корня репозитория.
```

- [ ] **Step 3: Обновить `AGENTS.md`**

В таблицу задач добавить строку:

```
| админ-дашборд экономики и игроков | `apps/admin/README.md`, `docs/superpowers/specs/2026-12-24-admin-dashboard-design.md` |
```

В раздел «Команды» заменить устаревшие npm-команды на bun и добавить команды дашборда:

```bash
bun install
bun test                                 # Vitest: shared, server, client, admin
bun run dev:server && bun run dev:client # сервер :3000, Vite :5173
bun run dev:admin                        # сервер дашборда :3100
bun run dev:admin:web                    # Vite дашборда :5174
bun run build && bun run e2e             # браузерный прогон требует собранного клиента
```

Node.js 22 или новее (проверено на 24). В разделе «Правила работы с docs/wiki» добавить
абзац: страницы про админ-дашборд появятся после перегенерации вики в Qoder и экспорта
`node scripts/export-repowiki.mjs`.

- [ ] **Step 4: Перевести корневые скрипты `package.json` на bun**

Заменить `npm run … -w <workspace>` на `bun run --filter <workspace> …`:

```json
"dev:server": "bun run --filter @novus/server dev",
"dev:client": "bun run --filter @novus/client dev",
"dev:admin": "bun run --filter @novus/admin dev",
"dev:admin:web": "bun run --filter @novus/admin dev:web",
"build": "bun run --filter @novus/client build",
"build:admin": "bun run --filter @novus/admin build",
"start:admin": "bun run --filter @novus/admin start"
```

Проверить, что каждый корневой скрипт стартует: `test`, `build`, `build:admin`,
`dev:admin`, `dev:admin:web`, `start:admin`, `e2e` (e2e требует собранного клиента).

- [ ] **Step 5: Граница ошибок и приведение ответа `/api/players`**

- Создать `apps/admin/src/ErrorBoundary.tsx`: класс-компонент с состоянием ошибки,
  `getDerivedStateFromError` и `componentDidCatch` (ошибка пишется в консоль браузера).
  Сброс состояния ошибки — по кнопке «Обновить страницу» (`window.location.reload()`).
  Сообщение на экране — «Что-то пошло не так», без технических деталей.
- Обернуть `<Outlet />` в `apps/admin/src/components/Layout.tsx` границей: шапка с
  навигацией и статусом синхронизации остаётся доступной.
- Создать `apps/admin/src/players.ts`: приведение ответа `/api/players` к ожидаемому виду
  (числа — `toNumber`, строки — проверкой типа, `rows` — только массив, `total`, `page`,
  `pageSize` — числа). Нестандартный ответ даёт `null`, экран показывает понятное
  состояние, а не падает.
- Применить приведение в `apps/admin/src/pages/Players.tsx` ко всем данным ответа,
  включая `segments`, `historyDays` и `estimated`.

- [ ] **Step 6: Порт дашборда, база-зеркала и прокси**

- `apps/admin/port.ts` — общее правило выбора порта: `ADMIN_PORT` → `PORT` → `3100`.
- `apps/admin/server/config.ts` — порт берётся из этого правила; путь базы-зеркала — только из `ADMIN_DB_PATH`
  (по умолчанию `apps/admin/data/admin.sqlite`), `DB_PATH` дашборд не читает.
- `apps/admin/vite.config.ts` — прокси `/api/` собирается по тому же правилу.
- `apps/admin/test/config.test.ts` — три обязательные ветки выбора порта плюс граничные значения; отдельная
  проверка, что серверное правило и правило прокси дают одинаковый порт.

- [ ] **Step 7: Прогнать все тесты**

Run: `bun run test`
Expected: PASS — весь набор репозитория, включая `apps/server/test/admin.test.ts` и семь файлов `apps/admin/test/` плюс новый `apps/admin/test/config.test.ts`.

- [ ] **Step 8: Проверить сборку и живой прогон**

Run: `bun run build && bun run build:admin`
Expected: обе сборки проходят.

Живой прогон — по решению 7: игровой сервер и дашборд с общим `ADMIN_API_TOKEN`,
dev-вход, «Обновить сейчас», проверка таблицы игроков и `energy_at`, затем прод-сборка
`bun run start:admin` под HTTP Basic. Без `ADMIN_PASSWORD` — 503 на всех маршрутах.

- [ ] **Step 9: Закоммитить**

```bash
git add .env.example apps/admin/README.md AGENTS.md package.json apps/admin
git commit -m "docs(admin): переменные окружения и документация дашборда"
```
---

## Финальная волна правок (по итогам ревью ветки)

Ревью ветки: Critical — нет, блокирующих Important — нет, ветка готова к слиянию. Ниже — решения
контроллера по находкам, которые закрываются до слияния, и по находкам, которые осознанно
откладываются.

14. Порт дашборда не должен подаваться как гарантия. `AGENTS.md` и корневой `README.md` пишут
«сервер дашборда :3100» — при `PORT=3000` игрового сервера (типичная конфигурация) дашборд
займёт 3000 и упадёт с «Не удалось занять порт». Формулировка приводится к порядку
`ADMIN_PORT` → `PORT` → 3100, как в `apps/admin/README.md`.

15. Путь к базе-зеркалу должен быть однозначным. Сейчас дефолт — абсолютный путь от модуля
(`apps/admin/server/config.ts`), а `ADMIN_DB_PATH` из окружения берётся как есть и разрешается
от рабочего каталога: `bun run --filter` ставит cwd = каталог пакета, поэтому скопированное из
документации значение даёт `apps/admin/apps/admin/data/admin.sqlite`. Относительный
`ADMIN_DB_PATH` резолвится от каталога модуля — так же, как дефолт; в документации путь
указывается как «<каталог приложения>/data/admin.sqlite».

16. Тест согласия портов должен уметь падать. Сейчас `expect(configFromEnv(env).port).toBe(resolveAdminPort(env))` тавтологичен: `configFromEnv` вызывает `resolveAdminPort`. Тест проверяет, что порт прокси в Vite-конфиге следует общему правилу (порт из `resolveAdminPort` попадает в `server.proxy['/api/']`), и падает, если прокси снова получит зашитый порт.

17. Граница ошибок сбрасывается и при смене query-строки: `resetKey` = `pathname + search`, иначе
смена фильтра на странице «Игроки» оставляет экран ошибки до перехода на другую вкладку.

18. Ручное обновление должно честно говорить, каким снимком оно закончилось. `/api/refresh`
возвращает признак полноты снимка (`full`), и экран «Данные» показывает «полный снимок» или
«инкрементально»: сейчас кнопка всегда пишет «Обновление выполнено», даже если снимок был
инкрементальным или совпал с уже идущим циклом планировщика.

19. Текст ошибки синхронизации — по-русски. `apps/admin/server/ingest.ts` кладёт в
`sync_state.lastError` текст Node («fetch failed»), и он показывается в русском интерфейсе.
Ошибка приводится к русской формулировке.

Отложено (parked) с решением контроллера:

- I1 (Important, слияние не блокирует): сводные запросы снапшота считаются по всему окну на
  каждой странице обхода (`apps/server/src/admin.ts`), поэтому нагрузка на игровой сервер
  умножается на число страниц. Это следует контракту задачи 1 (агрегаты по окну); менять
  контракт в финальной волне — значит переписать задачу 1 и логику агрегации в ингесте.
  Решение: завести отдельную задачу после слияния — считать агрегаты один раз на окно либо
  поднять `SNAPSHOT_PAGE_SIZE`. До слияния не трогаем.
- Остальные minor-находки отчёта ревью — отложены как сознательные решения: мёртвый флаг
  `baseline`, дублирование `safeEqual` в двух воркспейсах, отсутствие кэша `/api/segments`,
  клиентских автотестов нет, отсутствие лимита частоты и регистрозависимость схемы Bearer в
  админ-роутере, отсутствие предела страниц в обходе снапшота, сортировка всей выборки ради
  одной страницы.

## Чек-лист приёмки

- [ ] `bun run test` зелёный, включая новые тесты игрового сервера и дашборда.
- [ ] `bun run build:admin` собирает SPA, `bun run build` собирает игру.
- [ ] Дашборд открывается только по HTTP Basic; без `ADMIN_PASSWORD` отдаёт 503.
- [ ] `/api/admin/*` игрового сервера отдаёт 401 без токена и 503, если токен не настроен.
- [ ] Таблица игроков фильтруется по всем группам, сортируется по любой колонке, выгружается в CSV.
- [ ] Видны экономика каждой фракции, динамика по дням, сегменты и карточка игрока.
- [ ] На странице «Данные» видно дату начала истории и честную пометку «оценка», пока истории мало.
- [ ] Дашборд не пишет в игровую базу, игровой сервер не хранит состояние дашборда.
- [ ] Порт дашборда и путь к базе-зеркала в документации совпадают с фактическим поведением.
- [ ] Ручное обновление показывает, каким снимком оно закончилось.
- [ ] Порт дашборда задаётся `ADMIN_PORT`; игровой сервер на `PORT=3000` работает рядом без конфликта.
- [ ] Прод-сборка дашборда открывается вживую под HTTP Basic, страницы работают.
- [ ] Нестандартный ответ `/api/players` не роняет страницу: вместо белого листа — понятный экран.
- [ ] Падение страницы не уносит шапку с навигацией: показан экран «Что-то пошло не так» и кнопка «Обновить страницу».
