import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALL_COLORS,
  MAX_TAP_BATCH,
  ORE_LEVELS,
  PROCESS_BATCH,
  STRUCTURES,
  WEAPONS,
  acceptCommand,
  applyTap,
  claimCommand,
  commandSlots,
  equipEnhancer,
  mergeEnhancers,
  oreKey,
  processOre,
  receiveDrill,
  rollTap,
  sendOre,
  setAutoTap,
  syncPendingDrill,
  trackProgress,
  unequipEnhancer,
  upgradeStructure,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type Rng,
  type StructureId,
  type TapDrop
} from '@novus/shared';
import { settle } from './actions';
import { authenticate, type AuthPayload } from './auth';
import { isDepositWindow, nextChipWarAt } from './chipwar';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { makeDesantToken } from './desant';
import { addToPot, read as readFactions } from './factions';
import { TokenBucket } from './limiter';
import { load, newId, playerIdByToken, save } from './repo';
import { ranking, readSeason } from './season';

export interface Hub {
  broadcast(message: object): void;
  add(token: string, socket: unknown): void;
}

export interface AppContext {
  db: Db;
  config: ServerConfig;
  rng: Rng;
  now: () => number;
  hub: Hub;
  limiter: TokenBucket;
}

export function createApp(ctx: AppContext): express.Express {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/auth', (req: Request, res: Response) => {
    try {
      const result = authenticate(ctx.db, ctx.config, req.body as AuthPayload, ctx.now());
      res.json({ token: result.token, player: result.state, isNew: result.isNew });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'error';
      res.status(message === 'faction required' || message === 'invalid faction' ? 400 : 401).json({ error: message });
    }
  });

  app.use('/api', (req: Request, res: Response, next) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const playerId = token ? playerIdByToken(ctx.db, token) : null;
    if (!playerId) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    (req as any).playerId = playerId;
    (req as any).token = token;
    next();
  });

  app.get('/api/state', (req: Request, res: Response) => {
    const state = settle(load(ctx.db, (req as any).playerId), ctx.now(), ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, serverTime: ctx.now() });
  });

  app.post('/api/mine', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    // Тап — это штука: строки, булевы и дробные значения отклоняются, а не приводятся молча.
    const taps = req.body?.taps as unknown;
    if (!Number.isInteger(taps) || (taps as number) <= 0 || (taps as number) > MAX_TAP_BATCH) {
      res.status(400).json({ error: 'bad taps' });
      return;
    }
    const requested = taps as number;
    let state = settle(load(ctx.db, playerId), now, ctx.rng, newId);
    const allowed = ctx.limiter.take(playerId, requested, now);
    if (allowed < requested) {
      save(ctx.db, state);
      res.status(429).json({ error: 'rate limit', allowed });
      return;
    }
    const beforeTaps = state;
    const drops: TapDrop[] = [];
    for (let i = 0; i < allowed; i++) {
      const result = rollTap(state, ctx.rng);
      state = applyTap(state, result);
      drops.push(result.base);
      if (result.rare) drops.push(result.rare);
    }
    // Ручные тапы тоже продвигают принятые приказы: прирост считается от состояния до тапов.
    state = syncPendingDrill(trackProgress(beforeTaps, state));
    save(ctx.db, state);
    res.json({ player: state, drops, accepted: allowed });
  });

  /** Общий обработчик: загрузить, привести к текущему моменту, применить действие, сохранить. */
  function act(
    req: Request,
    res: Response,
    apply: (state: PlayerState, body: any, now: number) => PlayerState | { state: PlayerState; data: object } | null
  ): void {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const before = settle(load(ctx.db, playerId), now, ctx.rng, newId);
    const result = apply(before, req.body ?? {}, now);
    if (!result) {
      save(ctx.db, before);
      res.status(400).json({ error: 'invalid action' });
      return;
    }
    const isWrapped = typeof result === 'object' && 'state' in result;
    const state = isWrapped ? (result as { state: PlayerState }).state : (result as PlayerState);
    const data = isWrapped ? (result as { data: object }).data : {};
    // Действие тоже продвигает принятые приказы: прирост считается от состояния до действия.
    const tracked = syncPendingDrill(trackProgress(before, state));
    save(ctx.db, tracked);
    res.json({ player: tracked, ...data });
  }

  app.post('/api/upgrade', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      if (!STRUCTURES.includes(body.structure as StructureId)) return null;
      return upgradeStructure(state, body.structure as StructureId);
    })
  );

  app.post('/api/teleport/send', (req: Request, res: Response) => {
    const now = ctx.now();
    if (!isDepositWindow(now)) {
      res.status(403).json({ error: 'deposit window closed' });
      return;
    }
    const before = settle(load(ctx.db, (req as any).playerId), now, ctx.rng, newId);
    const after = sendOre(before, Number(req.body?.amount ?? 0), now);
    if (!after) {
      save(ctx.db, before);
      res.status(400).json({ error: 'invalid action' });
      return;
    }
    const units = after.deposited - before.deposited;
    // Котёл и игрок меняются вместе: иначе при сбое записи руда остаётся у игрока, а котёл уже пополнен.
    let tracked = after;
    ctx.db.transaction(() => {
      addToPot(ctx.db, after.faction, units);
      // Сдача тоже продвигает принятые приказы: прирост считается от состояния до отправки.
      tracked = syncPendingDrill(trackProgress(before, after));
      save(ctx.db, tracked);
    })();
    const pot = readFactions(ctx.db).find((f) => f.id === tracked.faction)?.pot ?? 0;
    ctx.hub.broadcast({ type: 'faction', faction: tracked.faction, pot });
    res.json({ player: tracked, sent: units });
  });

  app.post('/api/teleport/receive-drill', (req: Request, res: Response) => act(req, res, (state, _body, now) => receiveDrill(state, now)));

  app.post('/api/process', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      // Меньше партии перерабатывать нечего: без руды действие отклоняется, а не «проходит впустую».
      if ((state.stock[oreKey(level as OreLevel, color)] ?? 0) < PROCESS_BATCH) return null;
      const result = processOre(state, level as OreLevel, color, ctx.rng, newId);
      return { state: result.state, data: { enhancer: result.enhancer } };
    })
  );

  app.post('/api/merge', (req: Request, res: Response) => act(req, res, (state, body) => mergeEnhancers(state, String(body.a), String(body.b))));
  app.post('/api/equip', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      if (!Number.isInteger(body.slot)) return null;
      return equipEnhancer(state, body.slot as number, String(body.id));
    })
  );
  app.post('/api/unequip', (req: Request, res: Response) => act(req, res, (state, body) => unequipEnhancer(state, String(body.id))));
  app.post('/api/autotap', (req: Request, res: Response) =>
    act(req, res, (state, body) => (typeof body.on === 'boolean' ? setAutoTap(state, body.on) : null))
  );

  app.get('/api/commands', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const state = settle(load(ctx.db, playerId), ctx.now(), ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, commands: state.commands, slots: commandSlots(state) });
  });

  app.post('/api/commands/accept', (req: Request, res: Response) => act(req, res, (state, body, now) => acceptCommand(state, String(body.id), now)));
  app.post('/api/commands/claim', (req: Request, res: Response) => act(req, res, (state, body) => claimCommand(state, String(body.id))));

  app.post('/api/buy-weapon', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const weapon = WEAPONS.find((w) => w.id === body.weaponId && w.faction === state.faction);
      if (!weapon) return null;
      if (state.weapons.includes(weapon.id) || state.contribution < weapon.cost) return null;
      return { ...state, weapons: [...state.weapons, weapon.id], contribution: state.contribution - weapon.cost };
    })
  );

  app.get('/api/faction', (_req: Request, res: Response) => {
    res.json({ factions: readFactions(ctx.db), ranking: ranking(ctx.db) });
  });

  app.get('/api/season', (_req: Request, res: Response) => {
    const season = readSeason(ctx.db);
    res.json({
      // createdAt — внутренний якорь сервера: наружу отдаём только состояние сезона.
      season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
      ranking: ranking(ctx.db),
      nextChipWarAt: nextChipWarAt(ctx.now()),
      depositOpen: isDepositWindow(ctx.now())
    });
  });

  app.get('/api/desant', (req: Request, res: Response) => {
    if (!ctx.config.desantSecret) {
      res.status(503).json({ error: 'desant secret not configured' });
      return;
    }
    const season = readSeason(ctx.db);
    if (season.state === 'pending' || season.startedAt === null) {
      res.status(409).json({ error: 'season not started', nextChipWarAt: nextChipWarAt(ctx.now()) });
      return;
    }
    const state = load(ctx.db, (req as any).playerId);
    const rank = ranking(ctx.db).find((r) => r.faction === state.faction)!;
    const final = season.state === 'ended';
    res.json({
      token: makeDesantToken(state, rank, { id: season.startedAt, final }, ctx.config.desantSecret, ctx.now()),
      place: rank.place,
      multiplier: rank.multiplier,
      final,
      secondGameUrl: ctx.config.secondGameUrl
    });
  });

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
    console.error('request failed:', error);
    res.status(500).json({ error: 'server error' });
  });

  return app;
}
