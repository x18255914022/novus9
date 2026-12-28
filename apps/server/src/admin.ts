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
