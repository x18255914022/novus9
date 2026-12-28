import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALL_COLORS,
  MAX_TAP_BATCH,
  ORE_LEVELS,
  PROCESS_BATCH,
  PROCESSOR_BRANCHES,
  STRUCTURES,
  WEAPONS,
  acceptCommand,
  applyMegaHit,
  applyMegaMiss,
  applyTapCredited,
  asteroidNodeCount,
  asteroidSeed,
  claimCommand,
  claimDailyContract,
  commandSlots,
  consumeAnyVein,
  consumeVein,
  dailyYield,
  equipEnhancer,
  megaVeinActive,
  mergeEnhancers,
  oreKey,
  processOre,
  radarBlock,
  rollMegaVein,
  rollTap,
  scanVein,
  sendOre,
  setAutoProcess,
  setAutoScan,
  setAutoTap,
  smelt,
  startBuild,
  startDrillInstall,
  storageCapacity,
  storageUsed,
  syncPendingDrill,
  trackProgress,
  unequipEnhancer,
  upgradeRadar,
  veinAt,
  type BaseColor,
  type DailyContractKind,
  type OreColor,
  type OreLevel,
  type PlayerState,
  type ProcessorBranch,
  type Rng,
  type StructureId,
  type TapDrop
} from '@novus/shared';
import { settle, type SettleOptions } from './actions';
import { createAdminRouter } from './admin';
import { authenticate, type AuthPayload } from './auth';
import { isDepositWindow, nextChipWarAt } from './chipwar';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { makeDesantToken } from './desant';
import { addToPot, read as readFactions } from './factions';
import { TokenBucket } from './limiter';
import { load, newId, playerIdByToken, save } from './repo';
import { ranking, readMicroSeasonState, readSeason } from './season';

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
    const now = ctx.now();
    try {
      const result = authenticate(ctx.db, ctx.config, req.body as AuthPayload, now);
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
      console.error('auth failed:', error);
      res.status(500).json({ error: 'server error' });
    }
  });

  // Админ-роутер монтируется до общего bearer-миддлвара: у него своя проверка токена.
  app.use('/api/admin', createAdminRouter(ctx));

  app.use('/api', (req: Request, res: Response, next) => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const playerId = token ? playerIdByToken(ctx.db, token, ctx.now()) : null;
    if (!playerId) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    (req as any).playerId = playerId;
    (req as any).token = token;
    next();
  });

  app.get('/api/state', (req: Request, res: Response) => {
    const now = ctx.now();
    const state = settle(load(ctx.db, (req as any).playerId), now, ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, serverTime: now });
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
    // Сколько тапов пачки пришлись на мега-жилу: клиент считает их сам, сервер проверяет лимит.
    const rawMega: unknown = req.body?.megaHits;
    let claimedMega = 0;
    if (rawMega !== undefined) {
      if (
        typeof rawMega !== 'number' ||
        !Number.isInteger(rawMega) ||
        rawMega < 0 ||
        rawMega > requested
      ) {
        res.status(400).json({ error: 'bad taps' });
        return;
      }
      claimedMega = rawMega;
    }
    // Обычные тапы раскладываются по жилам: каждая жила тратит только свои тапы.
    // Старый клиент без veinTaps тапает по любой найденной жиле по порядку.
    const rawVeinTaps = req.body?.veinTaps;
    // Сколько узлов на астероиде игрока: столько номеров жила принимает сервер.
    const nodeCount = asteroidNodeCount(asteroidSeed(playerId));
    let claims: { spot: number; left: number }[] | null = null;
    if (rawVeinTaps !== undefined) {
      if (!Array.isArray(rawVeinTaps) || rawVeinTaps.length > requested) {
        res.status(400).json({ error: 'bad taps' });
        return;
      }
      let claimed = 0;
      const parsed: { spot: number; left: number }[] = [];
      for (const item of rawVeinTaps as unknown[]) {
        const spot = (item as { spot?: unknown } | null)?.spot;
        const count = (item as { count?: unknown } | null)?.count;
        if (!Number.isInteger(spot) || (spot as number) < 0 || (spot as number) >= nodeCount) {
          res.status(400).json({ error: 'bad taps' });
          return;
        }
        if (!Number.isInteger(count) || (count as number) <= 0) {
          res.status(400).json({ error: 'bad taps' });
          return;
        }
        claimed += count as number;
        parsed.push({ spot: spot as number, left: count as number });
      }
      // Каждый тап пачки — либо удар по мега-жиле, либо тап по конкретной жиле.
      if (claimed + claimedMega !== requested) {
        res.status(400).json({ error: 'bad taps' });
        return;
      }
      claims = parsed;
    }
    let state = settle(load(ctx.db, playerId), now, ctx.rng, newId);
    const allowed = ctx.limiter.take(playerId, requested, now);
    if (allowed < requested) {
      save(ctx.db, state);
      res.status(429).json({ error: 'rate limit', allowed });
      return;
    }
    const beforeTaps = state;
    const drops: TapDrop[] = [];
    let megaLeft = claimedMega;
    let claimIndex = 0;
    // Сколько тапов реально дошло до жил: по ним бросается шанс мега-жилы.
    let performed = 0;
    for (let i = 0; i < allowed; i++) {
      // Полное хранилище: тапы не тратят ни жилы, ни мега-жилу и не дают добычи.
      if (storageUsed(state) >= storageCapacity(state)) break;
      // Удар по мега-жиле: гарантированная добыча всех базовых руд, редкой руды нет.
      if (megaLeft > 0 && megaVeinActive(state.megaVein, now)) {
        const hit = applyMegaHit(state, now);
        state = hit.state;
        megaLeft--;
        drops.push(...hit.drops);
        performed++;
        continue;
      }
      // Какой жиле принадлежит тап: явный список клиента или любая жила для старых клиентов.
      let tapped: PlayerState | null = null;
      // Цвет жилы до списания тапа: цветная жила даёт руду строго своего цвета.
      let tappedColor: BaseColor | undefined;
      if (claims) {
        if (megaLeft > 0) {
          // Заявленный удар по уже пропавшей мега-жиле становится обычным тапом.
          megaLeft--;
          const any = consumeAnyVein(state);
          tapped = any?.state ?? null;
          tappedColor = any?.vein.color;
        } else {
          while (claimIndex < claims.length && claims[claimIndex].left === 0) claimIndex++;
          if (claimIndex >= claims.length) break;
          const claim = claims[claimIndex];
          claim.left--;
          const vein = veinAt(state, claim.spot);
          if (vein) {
            tapped = consumeVein(state, claim.spot);
            tappedColor = vein.color;
          }
        }
      } else {
        const any = consumeAnyVein(state);
        tapped = any?.state ?? null;
        tappedColor = any?.vein.color;
      }
      // Жилы нет — тап пропускается без добычи.
      if (!tapped) continue;
      // В ответ уходит только реально начисленное: при полном хранилище добыча не приходит.
      const rollState = { ...state, daily: { ...state.daily, taps: state.daily.taps + performed } };
      const applied = applyTapCredited(tapped, rollTap(tapped, ctx.rng, tappedColor, dailyYield(rollState), now));
      state = applied.state;
      drops.push(...applied.drops);
      // Тап мимо мега-жилы отнимает у неё HP.
      state = applyMegaMiss(state, now);
      performed++;
    }
    // Дневные счётчики: число реально дошедших тапов и начисленная руда.
    state = {
      ...state,
      daily: { ...state.daily, taps: state.daily.taps + performed, mined: state.daily.mined + drops.reduce((sum, d) => sum + d.amount, 0) }
    };
    // Ручные тапы тоже продвигают принятые приказы: прирост считается от состояния до тапов.
    state = syncPendingDrill(trackProgress(beforeTaps, state));
    // Мега-жила появляется с шансом на каждый ручной тап, но не чаще одной на игрока.
    state = rollMegaVein(state, performed, ctx.rng, now, newId);
    save(ctx.db, state);
    res.json({ player: state, drops, accepted: allowed, serverTime: now });
  });

  /** Общий обработчик: загрузить, привести к текущему моменту, применить действие, сохранить. */
  function act(
    req: Request,
    res: Response,
    apply: (state: PlayerState, body: any, now: number) => PlayerState | { state: PlayerState; data: object } | null,
    settleOptions: SettleOptions = {}
  ): void {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const before = settle(load(ctx.db, playerId), now, ctx.rng, newId, settleOptions);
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
    res.json({ player: tracked, ...data, serverTime: now });
  }

  app.post('/api/upgrade', (req: Request, res: Response) =>
    act(req, res, (state, body, now) => {
      if (!STRUCTURES.includes(body.structure as StructureId)) return null;
      return startBuild(state, body.structure as StructureId, now);
    })
  );

  app.post('/api/processor/upgrade', (req: Request, res: Response) =>
    act(req, res, (state, body, now) => {
      if (!PROCESSOR_BRANCHES.includes(body.branch as ProcessorBranch)) return null;
      return startBuild(state, `processor-${body.branch}` as 'processor-auto' | 'processor-smelt', now);
    })
  );

  app.post('/api/teleport/send', (req: Request, res: Response) => {
    const now = ctx.now();
    if (!isDepositWindow(now)) {
      res.status(403).json({ error: 'deposit window closed' });
      return;
    }
    const before = settle(load(ctx.db, (req as any).playerId), now, ctx.rng, newId);
    const seasonInfo = readMicroSeasonState(ctx.db, now);
    const isWinner = seasonInfo.winnerActive && seasonInfo.winner === before.faction;
    const after = sendOre(before, Number(req.body?.amount ?? 0), now, isWinner);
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
    res.json({ player: tracked, sent: units, serverTime: now });
  });

  app.post('/api/teleport/receive-drill', (req: Request, res: Response) => act(req, res, (state, _body, now) => startDrillInstall(state, now)));

  app.post('/api/processor/auto', (req: Request, res: Response) =>
    act(req, res, (state, body, now) => {
      // Смена выбора перезапускает отсчёт авто-переработки: иначе старая метка времени
      // дала бы разовый догоняющий залп попыток за всё прошедшее время.
      if (body.mode === 'auto') return { ...setAutoProcess(state, { mode: 'auto' }), autoProcessAt: now };
      const level = Number(body.level);
      const color = body.color as OreColor;
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return { ...setAutoProcess(state, { level: level as OreLevel, color }), autoProcessAt: now };
    })
  );

  app.post('/api/smelt', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      const level = Number(body.level);
      const color = body.color as OreColor;
      const times = body.times === undefined ? 1 : Number(body.times);
      if (!ORE_LEVELS.includes(level as OreLevel) || !ALL_COLORS.includes(color)) return null;
      return smelt(state, level, color, Math.min(100, times));
    })
  );

  app.post('/api/daily/claim', (req: Request, res: Response) =>
    act(req, res, (state, body) => {
      if (!['mine', 'process', 'deposit'].includes(body.kind)) return null;
      return claimDailyContract(state, body.kind as DailyContractKind);
    })
  );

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
  app.post('/api/autoscan', (req: Request, res: Response) =>
    // Тумблер применяется до авто-скана: иначе выключение успевало бы потратить энергию на скан.
    act(req, res, (state, body) => (typeof body.on === 'boolean' ? setAutoScan(state, body.on) : null), { autoScan: false })
  );

  app.post('/api/radar', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    // Ручной скан идёт раньше авто-скана: иначе на 2 уровне автоматика потратила бы
    // энергию и заняла место до нажатия кнопки.
    const before = settle(load(ctx.db, playerId), now, ctx.rng, newId, { autoScan: false });
    const block = radarBlock(before);
    if (block !== null) {
      save(ctx.db, before);
      const error = block === 'energy' ? 'not enough energy' : block === 'limit' ? 'max veins' : 'no free spot';
      res.status(400).json({ error });
      return;
    }
    const after = scanVein(before, ctx.rng, dailyYield(before));
    if (!after) {
      save(ctx.db, before);
      res.status(400).json({ error: 'no free spot' });
      return;
    }
    // Действие тоже продвигает принятые приказы: прирост считается от состояния до радара.
    const tracked = syncPendingDrill(trackProgress(before, after));
    save(ctx.db, tracked);
    res.json({ player: tracked, serverTime: now });
  });

  app.post('/api/radar/upgrade', (req: Request, res: Response) => act(req, res, (state) => upgradeRadar(state)));

  app.get('/api/commands', (req: Request, res: Response) => {
    const playerId = (req as any).playerId as string;
    const now = ctx.now();
    const state = settle(load(ctx.db, playerId), now, ctx.rng, newId);
    save(ctx.db, state);
    res.json({ player: state, commands: state.commands, slots: commandSlots(state), serverTime: now });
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
    const now = ctx.now();
    const season = readSeason(ctx.db);
    res.json({
      // createdAt — внутренний якорь сервера: наружу отдаём только состояние сезона.
      season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
      ranking: ranking(ctx.db),
      nextChipWarAt: nextChipWarAt(now),
      depositOpen: isDepositWindow(now),
      microSeason: readMicroSeasonState(ctx.db, now),
      serverTime: now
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
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload too large' });
      return;
    }
    console.error('request failed:', error);
    res.status(500).json({ error: 'server error' });
  });

  return app;
}
