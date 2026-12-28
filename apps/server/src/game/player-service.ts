import {
  applyMegaHit,
  applyMegaMiss,
  applyTapCredited,
  asteroidNodeCount,
  asteroidSeed,
  consumeAnyVein,
  consumeVein,
  createPlayerState,
  dailyYield,
  megaVeinActive,
  rollMegaVein,
  rollTap,
  sendOre,
  storageCapacity,
  storageUsed,
  syncPendingDrill,
  trackProgress,
  veinAt,
  type BaseColor,
  type FactionId,
  type PlayerState,
  type Rng,
  type TapDrop
} from '@novus/shared';
import { settle, type SettleOptions } from '../actions';
import type { CompetitionService } from './competition-service';
import { PlayerNotFoundError } from './errors';
import { parseMineInput } from './validation';
import type { PlayerStore, Platform } from '../persistence/player-store';
import type { RateLimiter } from '../persistence/rate-limiter';

export type { Platform };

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

/**
 * Глубокий модуль игрового жизненного цикла: settle, лимитер, прогресс приказов,
 * транзакция и ретраи скрыты за маленьким интерфейсом. Маршруты только разбирают
 * HTTP и транслируют результат в статусы.
 */
export function createPlayerService(deps: PlayerServiceDeps): PlayerService {
  const { store, limiter, competition, rng, newId } = deps;

  async function sync(playerId: string, now: number, options: SettleOptions = {}): Promise<PlayerState> {
    const result = await store.update(playerId, (current) => ({
      state: settle(current.state, now, rng, newId, options),
      data: undefined
    }));
    if (!result) throw new PlayerNotFoundError(playerId);
    return result.player;
  }

  return {
    async create(input, now) {
      const state = createPlayerState(input.id, input.name, input.faction, now);
      await store.create(
        { id: input.id, platform: input.platform, platformUid: input.platformUid, name: input.name, faction: input.faction, state },
        now
      );
      return state;
    },

    sync,

    async act<T>(playerId: string, now: number, apply: PlayerAction<T>, options: SettleOptions = {}): Promise<PlayerOpResult<T>> {
      type ActData = { invalid: boolean; data?: T };
      const result = await store.update<ActData>(playerId, (current) => {
        const before = settle(current.state, now, rng, newId, options);
        const applied = apply(before, now);
        if (applied === null) return { state: before, data: { invalid: true } };
        const isWrapped = typeof applied === 'object' && 'state' in applied;
        const nextState = isWrapped ? (applied as { state: PlayerState }).state : (applied as PlayerState);
        const data = isWrapped ? (applied as { data?: T }).data : undefined;
        // Действие продвигает принятые приказы: прирост считается от состояния до действия.
        const tracked = syncPendingDrill(trackProgress(before, nextState));
        return { state: tracked, data: { invalid: false, data } };
      });
      if (!result) return { ok: false, error: 'not_found' };
      if (result.data.invalid) return { ok: false, error: 'invalid' };
      return { ok: true, player: result.player, data: result.data.data as T };
    },

    async mine(playerId: string, input: MineInput, now: number): Promise<MineResult> {
      // Сколько узлов на астероиде игрока: столько номеров жилы принимает сервер.
      const nodeCount = asteroidNodeCount(asteroidSeed(playerId));
      const parsed = parseMineInput(input, nodeCount);
      if (!parsed.ok) return { ok: false, error: 'invalid' };
      const { taps: requested, megaHits: claimedMega, claims } = parsed.input;

      const allowed = await limiter.take(playerId, requested, now);

      type MineData = { rateLimited: true; allowed: number } | { rateLimited: false; drops: TapDrop[]; accepted: number };
      const result = await store.update<MineData>(playerId, (current) => {
        let state = settle(current.state, now, rng, newId);
        if (allowed < requested) {
          return { state, data: { rateLimited: true, allowed } };
        }
        const beforeTaps = state;
        const drops: TapDrop[] = [];
        let megaLeft = claimedMega;
        let claimIndex = 0;
        // Сколько тапов реально дошло до жил: по ним бросается шанс мега-жилы.
        let performed = 0;
        const activeClaims = claims ? claims.map((claim) => ({ ...claim })) : null;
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
          if (activeClaims) {
            if (megaLeft > 0) {
              // Заявленный удар по уже пропавшей мега-жиле становится обычным тапом.
              megaLeft--;
              const any = consumeAnyVein(state);
              tapped = any?.state ?? null;
              tappedColor = any?.vein.color;
            } else {
              while (claimIndex < activeClaims.length && activeClaims[claimIndex].left === 0) claimIndex++;
              if (claimIndex >= activeClaims.length) break;
              const claim = activeClaims[claimIndex];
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
          const applied = applyTapCredited(tapped, rollTap(tapped, rng, tappedColor, dailyYield(rollState), now));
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
        state = rollMegaVein(state, performed, rng, now, newId);
        return { state, data: { rateLimited: false, drops, accepted: allowed } };
      });
      if (!result) return { ok: false, error: 'not_found' };
      if (result.data.rateLimited) return { ok: false, error: 'rate_limited', allowed: result.data.allowed };
      return { ok: true, player: result.player, drops: result.data.drops, accepted: result.data.accepted };
    },

    async deposit(playerId: string, amount: number, now: number): Promise<DepositResult> {
      const micro = await competition.microSeasonState(now);
      type DepositData = { ok: true; sent: number } | { ok: false };
      const result = await store.update<DepositData>(playerId, (current) => {
        const before = settle(current.state, now, rng, newId);
        const isWinner = micro.winnerActive && micro.winner === before.faction;
        const after = sendOre(before, amount, now, isWinner);
        if (!after) return { state: before, data: { ok: false } };
        const units = after.deposited - before.deposited;
        // Сдача тоже продвигает принятые приказы: прирост считается от состояния до отправки.
        const tracked = syncPendingDrill(trackProgress(before, after));
        // Котёл и игрок меняются вместе: иначе при сбое записи руда остаётся у игрока, а котёл уже пополнен.
        return { state: tracked, data: { ok: true, sent: units }, potDelta: { faction: after.faction, units } };
      });
      if (!result) return { ok: false, error: 'not_found' };
      if (!result.data.ok) return { ok: false, error: 'invalid' };
      const factions = await competition.factions();
      const pot = factions.find((row) => row.id === result.player.faction)?.pot ?? 0;
      return { ok: true, player: result.player, sent: result.data.sent, pot };
    }
  };
}
