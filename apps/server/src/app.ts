import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALL_COLORS,
  ORE_LEVELS,
  PROCESS_BATCH,
  PROCESSOR_BRANCHES,
  STRUCTURES,
  WEAPONS,
  acceptCommand,
  claimCommand,
  claimDailyContract,
  commandSlots,
  dailyYield,
  equipEnhancer,
  mergeEnhancers,
  oreKey,
  processOre,
  radarBlock,
  scanVein,
  setAutoProcess,
  setAutoScan,
  setAutoTap,
  smelt,
  startBuild,
  startDrillInstall,
  unequipEnhancer,
  upgradeRadar,
  type DailyContractKind,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type ProcessorBranch,
  type Rng,
  type StructureId
} from '@novus/shared';
import type { SettleOptions } from './actions';
import { createAdminRouter } from './admin';
import { authenticate, type AuthDeps } from './auth';
import { isDepositWindow, nextChipWarAt } from './chipwar';
import type { ServerConfig } from './config';
import { makeDesantToken } from './desant';
import type { CompetitionService } from './game/competition-service';
import { PlayerNotFoundError } from './game/errors';
import type { PlayerService } from './game/player-service';
import { parseAuthPayload } from './game/validation';
import type { Logger } from './observability/logger';
import type { PlayerStore } from './persistence/player-store';
import type { RateLimiter } from './persistence/rate-limiter';
import { hashSessionToken, type SessionStore } from './persistence/session-store';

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

interface AuthedRequest extends Request {
  playerId?: string;
  token?: string;
}

function playerIdOf(req: Request): string {
  return (req as AuthedRequest).playerId ?? '';
}

type WrapHandler = (req: Request, res: Response) => Promise<void>;

/** Express 4 не ловит rejected promise: оборачиваем async-обработчики в next(error). */
function wrap(fn: WrapHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

export function createApp(ctx: AppContext): express.Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const authDeps: AuthDeps = {
    config: ctx.config,
    players: ctx.players,
    sessions: ctx.sessions,
    playerService: ctx.playerService,
    newId: ctx.newId
  };

  app.post(
    '/api/auth',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
      const allowed = await ctx.authLimiter.take(`auth:${ip}`, 1, now);
      if (allowed < 1) {
        res.status(429).json({ error: 'rate limit' });
        return;
      }
      const parsed = parseAuthPayload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: 'bad request' });
        return;
      }
      try {
        const result = await authenticate(authDeps, parsed.payload, now);
        res.json({ token: result.token, player: result.state, isNew: result.isNew, serverTime: now });
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'faction required' || message === 'invalid faction') {
          res.status(400).json({ error: message });
          return;
        }
        if (message === 'unauthorized') {
          res.status(401).json({ error: 'unauthorized' });
          return;
        }
        ctx.logger.error('auth failed', { error: message });
        res.status(500).json({ error: 'server error' });
      }
    })
  );

  // Админ-роутер монтируется до общего bearer-миддлвара: у него своя проверка токена.
  app.use('/api/admin', createAdminRouter(ctx));

  async function resolveSession(req: Request, res: Response): Promise<boolean> {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
      res.status(401).json({ error: 'unauthorized' });
      return false;
    }
    const playerId = await ctx.sessions.findPlayerId(hashSessionToken(token), ctx.now());
    if (!playerId) {
      res.status(401).json({ error: 'unauthorized' });
      return false;
    }
    const authed = req as AuthedRequest;
    authed.playerId = playerId;
    authed.token = token;
    return true;
  }

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    resolveSession(req, res).then(
      (ok) => {
        if (ok) next();
      },
      (error) => next(error)
    );
  });

  app.get(
    '/api/state',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      const state = await ctx.playerService.sync(playerIdOf(req), now);
      res.json({ player: state, serverTime: now });
    })
  );

  app.post(
    '/api/mine',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      const result = await ctx.playerService.mine(playerIdOf(req), req.body ?? {}, now);
      if (!result.ok) {
        if (result.error === 'rate_limited') {
          res.status(429).json({ error: 'rate limit', allowed: result.allowed });
          return;
        }
        if (result.error === 'not_found') {
          res.status(401).json({ error: 'unauthorized' });
          return;
        }
        res.status(400).json({ error: 'bad taps' });
        return;
      }
      res.json({ player: result.player, drops: result.drops, accepted: result.accepted, serverTime: now });
    })
  );

  /** Общий обработчик действий: тело запроса уходит в apply, результат — в JSON или ошибку. */
  function actRoute<T = undefined>(
    apply: (state: PlayerState, body: any, now: number) => { state: PlayerState; data?: T } | PlayerState | null,
    settleOptions?: SettleOptions
  ) {
    return wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      const result = await ctx.playerService.act<T>(
        playerIdOf(req),
        now,
        (state, at) => apply(state, req.body ?? {}, at),
        settleOptions
      );
      if (!result.ok) {
        if (result.error === 'not_found') {
          res.status(401).json({ error: 'unauthorized' });
          return;
        }
        res.status(400).json({ error: 'invalid action' });
        return;
      }
      const data = (result.data ?? {}) as object;
      res.json({ player: result.player, ...data, serverTime: now });
    });
  }

  app.post(
    '/api/upgrade',
    actRoute((state, body, now) => {
      if (!STRUCTURES.includes(body.structure as StructureId)) return null;
      return startBuild(state, body.structure as StructureId, now);
    })
  );

  app.post(
    '/api/processor/upgrade',
    actRoute((state, body, now) => {
      if (!PROCESSOR_BRANCHES.includes(body.branch as ProcessorBranch)) return null;
      return startBuild(state, `processor-${body.branch}` as 'processor-auto' | 'processor-smelt', now);
    })
  );

  app.post(
    '/api/teleport/send',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      if (!isDepositWindow(now)) {
        res.status(403).json({ error: 'deposit window closed' });
        return;
      }
      const result = await ctx.playerService.deposit(playerIdOf(req), Number(req.body?.amount ?? 0), now);
      if (!result.ok) {
        if (result.error === 'not_found') {
          res.status(401).json({ error: 'unauthorized' });
          return;
        }
        res.status(400).json({ error: 'invalid action' });
        return;
      }
      ctx.hub.broadcast({ type: 'faction', faction: result.player.faction, pot: result.pot });
      res.json({ player: result.player, sent: result.sent, serverTime: now });
    })
  );

  app.post(
    '/api/teleport/receive-drill',
    actRoute((state, _body, now) => startDrillInstall(state, now))
  );

  app.post(
    '/api/processor/auto',
    actRoute((state, body, now) => {
      // Смена выбора перезапускает отсчёт авто-переработки: иначе старая метка времени
      // дала бы разовый догоняющий залп попыток за всё прошедшее время.
      if (body.mode === 'auto') return { ...setAutoProcess(state, { mode: 'auto' }), autoProcessAt: now };
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return { ...setAutoProcess(state, { level: level as OreLevel, color }), autoProcessAt: now };
    })
  );

  app.post(
    '/api/smelt',
    actRoute((state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      const times = body.times === undefined ? 1 : Number(body.times);
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return smelt(state, level, color, Math.min(100, times));
    })
  );

  app.post(
    '/api/daily/claim',
    actRoute((state, body) => {
      if (!['mine', 'process', 'deposit'].includes(body.kind)) return null;
      return claimDailyContract(state, body.kind as DailyContractKind);
    })
  );

  app.post(
    '/api/process',
    actRoute((state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      // Меньше партии перерабатывать нечего: без руды действие отклоняется, а не «проходит впустую».
      if ((state.stock[oreKey(level as OreLevel, color)] ?? 0) < PROCESS_BATCH) return null;
      const result = processOre(state, level as OreLevel, color, ctx.rng, ctx.newId);
      return { state: result.state, data: { enhancer: result.enhancer } };
    })
  );

  app.post(
    '/api/merge',
    actRoute((state, body) => mergeEnhancers(state, String(body.a), String(body.b)))
  );
  app.post(
    '/api/equip',
    actRoute((state, body) => {
      if (!Number.isInteger(body.slot)) return null;
      return equipEnhancer(state, body.slot as number, String(body.id));
    })
  );
  app.post(
    '/api/unequip',
    actRoute((state, body) => unequipEnhancer(state, String(body.id)))
  );
  app.post(
    '/api/autotap',
    actRoute((state, body) => (typeof body.on === 'boolean' ? setAutoTap(state, body.on) : null))
  );
  app.post(
    '/api/autoscan',
    // Тумблер применяется до авто-скана: иначе выключение успевало бы потратить энергию на скан.
    actRoute((state, body) => (typeof body.on === 'boolean' ? setAutoScan(state, body.on) : null), { autoScan: false })
  );

  app.post(
    '/api/radar',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      let radarError: string | null = null;
      // Ручной скан идёт раньше авто-скана: иначе на 2 уровне автоматика потратила бы
      // энергию и заняла место до нажатия кнопки.
      const result = await ctx.playerService.act(
        playerIdOf(req),
        now,
        (before) => {
          const block = radarBlock(before);
          if (block !== null) {
            radarError = block === 'energy' ? 'not enough energy' : block === 'limit' ? 'max veins' : 'no free spot';
            return null;
          }
          const after = scanVein(before, ctx.rng, dailyYield(before));
          if (!after) {
            radarError = 'no free spot';
            return null;
          }
          return after;
        },
        { autoScan: false }
      );
      if (!result.ok) {
        if (result.error === 'not_found') {
          res.status(401).json({ error: 'unauthorized' });
          return;
        }
        res.status(400).json({ error: radarError ?? 'invalid action' });
        return;
      }
      res.json({ player: result.player, serverTime: now });
    })
  );

  app.post(
    '/api/radar/upgrade',
    actRoute((state) => upgradeRadar(state))
  );

  app.get(
    '/api/commands',
    wrap(async (req: Request, res: Response) => {
      const now = ctx.now();
      const state = await ctx.playerService.sync(playerIdOf(req), now);
      res.json({ player: state, commands: state.commands, slots: commandSlots(state), serverTime: now });
    })
  );

  app.post(
    '/api/commands/accept',
    actRoute((state, body, now) => acceptCommand(state, String(body.id), now))
  );
  app.post(
    '/api/commands/claim',
    actRoute((state, body) => claimCommand(state, String(body.id)))
  );

  app.post(
    '/api/buy-weapon',
    actRoute((state, body) => {
      const weapon = WEAPONS.find((w) => w.id === body.weaponId && w.faction === state.faction);
      if (!weapon) return null;
      if (state.weapons.includes(weapon.id) || state.contribution < weapon.cost) return null;
      return { ...state, weapons: [...state.weapons, weapon.id], contribution: state.contribution - weapon.cost };
    })
  );

  app.get(
    '/api/faction',
    wrap(async (_req: Request, res: Response) => {
      const [factions, ranking] = await Promise.all([ctx.competition.factions(), ctx.competition.ranking()]);
      res.json({ factions, ranking });
    })
  );

  app.get(
    '/api/season',
    wrap(async (_req: Request, res: Response) => {
      const now = ctx.now();
      const [season, ranking, microSeason] = await Promise.all([
        ctx.competition.season(),
        ctx.competition.ranking(),
        ctx.competition.microSeasonState(now)
      ]);
      res.json({
        // createdAt — внутренний якорь сервера: наружу отдаём только состояние сезона.
        season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
        ranking,
        nextChipWarAt: nextChipWarAt(now),
        depositOpen: isDepositWindow(now),
        microSeason,
        serverTime: now
      });
    })
  );

  app.get(
    '/api/desant',
    wrap(async (req: Request, res: Response) => {
      if (!ctx.config.desantSecret) {
        res.status(503).json({ error: 'desant secret not configured' });
        return;
      }
      const now = ctx.now();
      const season = await ctx.competition.season();
      if (season.state === 'pending' || season.startedAt === null) {
        res.status(409).json({ error: 'season not started', nextChipWarAt: nextChipWarAt(now) });
        return;
      }
      const stored = await ctx.players.read(playerIdOf(req));
      if (!stored) {
        res.status(401).json({ error: 'unauthorized' });
        return;
      }
      const state = stored.state;
      const [ranking] = await Promise.all([ctx.competition.ranking()]);
      const rank = ranking.find((r) => r.faction === state.faction);
      if (!rank) {
        res.status(409).json({ error: 'season not started', nextChipWarAt: nextChipWarAt(now) });
        return;
      }
      const final = season.state === 'ended';
      res.json({
        token: makeDesantToken(state, rank, { id: season.startedAt, final }, ctx.config.desantSecret, now),
        place: rank.place,
        multiplier: rank.multiplier,
        final,
        secondGameUrl: ctx.config.secondGameUrl
      });
    })
  );

  /**
   * Финальный обработчик ошибок: разбор тела запроса — ошибка клиента, всё остальное — ошибка сервера.
   * Стеков и HTML в ответе нет: клиент всегда получает короткий JSON-код.
   */
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const type = (error as { type?: string } | null)?.type;
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'bad request' });
      return;
    }
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload too large' });
      return;
    }
    if (error instanceof PlayerNotFoundError) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    ctx.logger.error('request failed', { error: error instanceof Error ? error.message : String(error) });
    res.status(500).json({ error: 'server error' });
  });

  return app;
}
