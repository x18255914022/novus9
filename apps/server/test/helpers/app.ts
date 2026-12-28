import { randomUUID } from 'node:crypto';
import type express from 'express';
import request from 'supertest';
import { createPlayerState, mulberry32, type FactionId, type PlayerState, type Rng } from '@novus/shared';
import { createApp, type AppContext } from '../../src/app';
import type { ServerConfig } from '../../src/config';
import { createCompetitionService, type CompetitionService } from '../../src/game/competition-service';
import { createPlayerService } from '../../src/game/player-service';
import { silentLogger, type Logger } from '../../src/observability/logger';
import type { CompetitionStore } from '../../src/persistence/competition-store';
import { MemoryBackend } from '../../src/persistence/memory-backend';
import { createMemoryCompetitionStore } from '../../src/persistence/memory-competition-store';
import { createMemoryPlayerStore } from '../../src/persistence/memory-player-store';
import { createMemorySessionStore } from '../../src/persistence/memory-session-store';
import type { Platform, PlayerStore } from '../../src/persistence/player-store';
import { createTokenBucketRateLimiter, WindowRateLimiter, type RateLimiter } from '../../src/persistence/rate-limiter';
import { hashSessionToken, type SessionStore } from '../../src/persistence/session-store';

export interface TestAppOptions {
  /** Начальное значение управляемых часов, мс. */
  clock?: number;
  rng?: Rng;
  config?: Partial<ServerConfig>;
  adminToken?: string;
  desantSecret?: string;
  limiter?: RateLimiter;
  authLimiter?: RateLimiter;
}

export interface SeedPlayerInput {
  id?: string;
  platform?: Platform;
  platformUid?: string;
  name?: string;
  faction?: FactionId;
  /** Готовое состояние; если не задано — createPlayerState от имени и фракции. */
  state?: PlayerState;
  /** Правки поверх базового состояния. */
  patch?: Partial<PlayerState>;
  createdAt?: number;
}

export interface TestApp {
  app: express.Express;
  ctx: AppContext;
  backend: MemoryBackend;
  players: PlayerStore;
  sessions: SessionStore;
  competitionStore: CompetitionStore;
  competition: CompetitionService;
  config: ServerConfig;
  limiter: RateLimiter;
  authLimiter: RateLimiter;
  broadcasts: object[];
  logger: Logger;
  now(): number;
  setClock(ms: number): void;
  tick(ms: number): void;
  readState(playerId: string): PlayerState;
  saveState(state: PlayerState): void;
  playerIdByToken(token: string): string | null;
  seedPlayer(input?: SeedPlayerInput): Promise<PlayerState>;
  login(devUid?: string, faction?: FactionId, name?: string): Promise<{ token: string; id: string }>;
}

/**
 * Собирает приложение с in-memory адаптерами, управляемыми часами и детерминированным rng.
 * Каждый вызов — независимая игра: backend, лимитеры и сессии свои.
 */
export function buildTestApp(options: TestAppOptions = {}): TestApp {
  let clock = options.clock ?? 0;
  const backend = new MemoryBackend();
  const players = createMemoryPlayerStore(backend);
  const sessions = createMemorySessionStore(backend);
  const competitionStore = createMemoryCompetitionStore(backend);
  const competition = createCompetitionService(competitionStore);
  const rng = options.rng ?? mulberry32(123);
  const newId = () => randomUUID();
  const limiter = options.limiter ?? createTokenBucketRateLimiter(20);
  const authLimiter = options.authLimiter ?? new WindowRateLimiter(20, 60_000);
  const config: ServerConfig = {
    tgBotToken: '',
    vkAppSecret: '',
    desantSecret: 's',
    secondGameUrl: '',
    allowDevAuth: true,
    databaseUrl: 'postgres://test/novus',
    dbPoolSize: 15,
    port: 3000,
    trustProxy: 0,
    logLevel: 'info',
    ...options.config,
    ...(options.adminToken !== undefined ? { adminToken: options.adminToken } : {}),
    ...(options.desantSecret !== undefined ? { desantSecret: options.desantSecret } : {})
  };
  const broadcasts: object[] = [];
  const logger = silentLogger;
  const playerService = createPlayerService({ store: players, limiter, competition, rng, newId });
  const ctx: AppContext = {
    playerService,
    competition,
    players,
    sessions,
    config,
    now: () => clock,
    rng,
    newId,
    limiter,
    authLimiter,
    hub: {
      broadcast(message: object) {
        broadcasts.push(message);
      },
      add() {}
    },
    logger
  };
  const app = createApp(ctx);

  const seedPlayer = async (input: SeedPlayerInput = {}): Promise<PlayerState> => {
    const id = input.id ?? randomUUID();
    const faction = input.faction ?? 'crystal';
    const name = input.name ?? 'Тест';
    const base = input.state ?? createPlayerState(id, name, faction, clock);
    const state: PlayerState = { ...base, ...input.patch };
    await players.create(
      { id, platform: input.platform ?? 'dev', platformUid: input.platformUid ?? id, name: input.name ?? state.name, faction, state },
      input.createdAt ?? clock
    );
    return state;
  };

  const login = async (devUid = 'dev-1', faction: FactionId = 'crystal', name = 'Тест') => {
    const res = await request(app).post('/api/auth').send({ platform: 'dev', devUid, name, faction });
    if (res.status !== 200) {
      throw new Error(`вход не удался: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return { token: res.body.token as string, id: res.body.player.id as string };
  };

  return {
    app,
    ctx,
    backend,
    players,
    sessions,
    competitionStore,
    competition,
    config,
    limiter,
    authLimiter,
    broadcasts,
    logger,
    now: () => clock,
    setClock: (ms: number) => {
      clock = ms;
    },
    tick: (ms: number) => {
      clock += ms;
    },
    readState(playerId: string): PlayerState {
      const stored = backend.players.get(playerId);
      if (!stored) throw new Error(`player not found: ${playerId}`);
      return structuredClone(stored.state);
    },
    saveState(state: PlayerState): void {
      const stored = backend.players.get(state.id);
      if (!stored) throw new Error(`player not found: ${state.id}`);
      stored.state = structuredClone(state);
      stored.name = state.name;
    },
    playerIdByToken(token: string): string | null {
      return backend.sessions.get(hashSessionToken(token))?.playerId ?? null;
    },
    seedPlayer,
    login
  };
}
