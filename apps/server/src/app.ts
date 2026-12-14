import express, { type Request, type Response } from 'express';
import {
  ALL_COLORS,
  MAX_TAP_BATCH,
  ORE_LEVELS,
  STRUCTURES,
  WEAPONS,
  acceptCommand,
  applyTap,
  claimCommand,
  commandIntervalMs,
  commandSlots,
  equipEnhancer,
  generateCommand,
  mergeEnhancers,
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
import { TokenBucket } from './limiter';
import { load, newId, playerIdByToken, save } from './repo';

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
    const state = settle(load(ctx.db, (req as any).playerId), ctx.now(), ctx.rng);
    save(ctx.db, state);
    res.json({ player: state, serverTime: ctx.now() });
  });

  app.post('/api/mine', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const requested = Math.floor(Number(req.body?.taps ?? 0));
    if (!Number.isFinite(requested) || requested <= 0 || requested > MAX_TAP_BATCH) {
      res.status(400).json({ error: 'bad taps' });
      return;
    }
    let state = settle(load(ctx.db, playerId), now, ctx.rng);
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
    const before = settle(load(ctx.db, playerId), now, ctx.rng);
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
    if (!isDepositWindow(ctx.now())) {
      res.status(403).json({ error: 'deposit window closed' });
      return;
    }
    act(req, res, (state, body, now) => sendOre(state, Number(body.amount ?? 0), now));
  });

  app.post('/api/teleport/receive-drill', (req: Request, res: Response) => act(req, res, (state, _body, now) => receiveDrill(state, now)));

  app.post('/api/process', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      const result = processOre(state, level as OreLevel, color, ctx.rng, newId);
      return { state: result.state, data: { enhancer: result.enhancer } };
    })
  );

  app.post('/api/merge', (req: Request, res: Response) => act(req, res, (state, body) => mergeEnhancers(state, String(body.a), String(body.b))));
  app.post('/api/equip', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const slot = Number(body.slot);
      if (!Number.isInteger(slot)) return null;
      return equipEnhancer(state, slot, String(body.id));
    })
  );
  app.post('/api/unequip', (req: Request, res: Response) => act(req, res, (state, body) => unequipEnhancer(state, String(body.id))));
  app.post('/api/autotap', (req: Request, res: Response) => act(req, res, (state, body) => setAutoTap(state, Boolean(body.on))));

  app.get('/api/commands', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    let state = settle(load(ctx.db, playerId), now, ctx.rng);
    if (state.commands.length < commandSlots(state) && now - state.lastCommandAt >= commandIntervalMs(state)) {
      state = { ...state, lastCommandAt: now, commands: [...state.commands, generateCommand(state, ctx.rng, now, newId)] };
    }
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

  return app;
}
