import {
  BASE_COLORS,
  MEGA_VEIN_HP,
  MEGA_VEIN_MAX_TAPS,
  MEGA_VEIN_MIN_TAPS,
  MEGA_VEIN_SPAWN_CHANCE,
  MEGA_VEIN_TAP_BONUS,
  MEGA_VEIN_TTL_MS,
  ORE_LEVELS
} from '../config';
import type { Rng } from '../rng';
import { addDropsCredited } from './mining';
import { freeVeinSpots } from './veins';
import { baseOreMultiplier } from './week';
import type { MegaVein, OreLevel, PlayerState, TapDrop } from '../types';

/** Сколько руды даёт удар по мега-жиле: 1 + уровень бура. */
export function megaVeinAmount(drill: number): number {
  return MEGA_VEIN_TAP_BONUS + drill;
}

/** Уровень руды, в который идёт добыча мега-жилы: текущая квота, то есть бур + 1. */
export function megaVeinLevel(drill: number): OreLevel {
  return Math.min(drill + 1, ORE_LEVELS.length) as OreLevel;
}

/**
 * Добыча за удар по мега-жиле: гарантированная руда всех базовых цветов, редкой руды нет.
 * С now применяется недельный календарь: цветной день удваивает долю своего цвета,
 * воскресенье даёт +25% всем базовым цветам.
 */
export function megaVeinDrops(state: PlayerState, now?: number): TapDrop[] {
  const amount = megaVeinAmount(state.drill);
  const level = megaVeinLevel(state.drill);
  return BASE_COLORS.map((color) => ({
    level,
    color,
    amount: amount * (now === undefined ? 1 : baseOreMultiplier(color, now))
  }));
}

/**
 * Создаёт мега-жилу: случайное число тапов (5–15), свободный узел астероида и 5 HP.
 */
export function createMegaVein(rng: Rng, now: number, id: string, allowedSpots: number[]): MegaVein {
  const span = MEGA_VEIN_MAX_TAPS - MEGA_VEIN_MIN_TAPS + 1;
  const maxTaps = MEGA_VEIN_MIN_TAPS + Math.floor(rng.next() * span);
  const spot = allowedSpots[Math.min(allowedSpots.length - 1, Math.floor(rng.next() * allowedSpots.length))];
  return {
    id,
    spot,
    spawnAt: now,
    expiresAt: now + MEGA_VEIN_TTL_MS,
    tapsLeft: maxTaps,
    maxTaps,
    hp: MEGA_VEIN_HP,
    maxHp: MEGA_VEIN_HP
  };
}

/** Жива ли мега-жила: не истекла, не исчерпана и ещё держит удар. */
export function megaVeinActive(vein: MegaVein | null, now: number): boolean {
  return !!vein && now < vein.expiresAt && vein.tapsLeft > 0 && vein.hp > 0;
}

/** Убирает мега-жилу, если она истекла, исчерпана или рассыпалась от промахов. */
export function settleMegaVein(state: PlayerState, now: number): PlayerState {
  const vein = state.megaVein;
  if (!vein) return state;
  if (megaVeinActive(vein, now)) return state;
  return { ...state, megaVein: null };
}

/** Шанс появления за пачку тапов: 1 - (1 - p)^taps. */
export function megaVeinSpawnChance(taps: number): number {
  if (taps <= 0) return 0;
  return 1 - Math.pow(1 - MEGA_VEIN_SPAWN_CHANCE, taps);
}

/** Пытается поднять мега-жилу. Пока у игрока есть живая жила, новая не появляется. */
export function rollMegaVein(state: PlayerState, taps: number, rng: Rng, now: number, newId: () => string): PlayerState {
  if (state.megaVein || taps <= 0) return state;
  if (rng.next() >= megaVeinSpawnChance(taps)) return state;
  const spots = freeVeinSpots(state);
  if (spots.length === 0) return state;
  return { ...state, megaVein: createMegaVein(rng, now, newId(), spots) };
}

/**
 * Удар по мега-жиле: гарантированная добыча и минус один доступный тап. Возвращается
 * только то, что реально поместилось в хранилище: при полном складе добыча не начисляется.
 */
export function applyMegaHit(state: PlayerState, now: number): { state: PlayerState; drops: TapDrop[] } {
  const vein = state.megaVein;
  if (!vein || !megaVeinActive(vein, now)) return { state, drops: [] };
  const credited = addDropsCredited(state, megaVeinDrops(state, now));
  const tapsLeft = vein.tapsLeft - 1;
  const next: PlayerState = {
    ...credited.state,
    megaVein: tapsLeft > 0 ? { ...vein, tapsLeft } : null
  };
  return { state: next, drops: credited.drops };
}

/** Промах мимо мега-жилы: минус один HP. HP кончился — жила рассыпается. */
export function applyMegaMiss(state: PlayerState, now: number): PlayerState {
  const vein = state.megaVein;
  if (!vein || !megaVeinActive(vein, now)) return state;
  const hp = vein.hp - 1;
  return { ...state, megaVein: hp > 0 ? { ...vein, hp } : null };
}
