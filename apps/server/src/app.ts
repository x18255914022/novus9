import express, { type Request, type Response } from 'express';
import { MAX_TAP_BATCH, applyTap, rollTap, syncPendingDrill, trackProgress, type Rng, type TapDrop } from '@novus/shared';
import { settle } from './actions';
import { authenticate, type AuthPayload } from './auth';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { TokenBucket } from './limiter';
import { load, playerIdByToken, save } from './repo';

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

  return app;
}
