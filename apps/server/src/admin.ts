import { createHash, timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppContext } from './app';
import type { AdminPlayerRow, SnapshotQuery } from './persistence/competition-store';

export type { AdminPlayerRow, SnapshotQuery };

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

/**
 * Read-only доступ к данным игры для админ-дашборда.
 * Роутер монтируется до bearer-миддлвара /api и проверяет собственный токен.
 * Форма ответов /game и /snapshot сохранена 1:1 (контракт AdminPlayerRow/GameResponse).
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

  const wrap = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

  router.get(
    '/game',
    wrap(async (_req: Request, res: Response) => {
      res.json(await ctx.competition.gameInfo(ctx.now()));
    })
  );

  router.get(
    '/snapshot',
    wrap(async (req: Request, res: Response) => {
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
      const result = await ctx.competition.snapshot({ since, until, limit, offset, now });
      res.json({
        serverTime: now,
        since: since ?? null,
        until,
        total: result.total,
        players: result.players
      });
    })
  );

  return router;
}
