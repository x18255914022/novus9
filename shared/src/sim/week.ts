import {
  COLOR_DAY_BY_WEEKDAY,
  COLOR_DAY_MULT,
  DAY_MS,
  MICROSEASON_ANCHOR_MS,
  RARE_DAY_MULT,
  SUNDAY_BASE_MULT,
  WEEKDAY_OFFSET,
  WEEK_MS,
  WINNER_CONTRIBUTION_MULT
} from '../config';
import type { BaseColor } from '../types';

/** День недели по UTC, Пн = 0 … Вс = 6. Граница дня — 00:00 UTC. */
export function weekdayOf(now: number): number {
  const day = Math.floor(now / DAY_MS);
  return (((day + WEEKDAY_OFFSET) % 7) + 7) % 7;
}

/** Цветной день Пн–Чт: чёрная, синяя, зелёная, красная. В Пт–Вс цвета нет. */
export function colorDayOf(now: number): BaseColor | null {
  const weekday = weekdayOf(now);
  return weekday < COLOR_DAY_BY_WEEKDAY.length ? COLOR_DAY_BY_WEEKDAY[weekday] : null;
}

/** Пятница — день редкой руды. */
export function isRareDay(now: number): boolean {
  return weekdayOf(now) === 4;
}

/** Воскресенье — день изобилия (00:00–24:00 UTC). */
export function isSunday(now: number): boolean {
  return weekdayOf(now) === 6;
}

/**
 * Номер микросезона: неделя суточных ЧВ от субботы 17:00 UTC до следующей субботы
 * 17:00 UTC. Якорь — первая такая суббота от эпохи (03.01.1970 17:00 UTC); до неё
 * номер отрицательный.
 */
export function microSeasonIndexOf(now: number): number {
  return Math.floor((now - MICROSEASON_ANCHOR_MS) / WEEK_MS);
}

/** Множитель добычи базовой руды цвета в этот день: цветной день ×2, воскресенье ×1.25. */
export function baseOreMultiplier(color: BaseColor, now: number): number {
  const colorDay = colorDayOf(now) === color ? COLOR_DAY_MULT : 1;
  const sunday = isSunday(now) ? SUNDAY_BASE_MULT : 1;
  return colorDay * sunday;
}

/** Множитель шанса редкой руды: в пятницу ×1.5, в остальные дни ×1. */
export function rareChanceMultiplier(now: number): number {
  return isRareDay(now) ? RARE_DAY_MULT : 1;
}

/** Множитель вклада за сдачу: фракции-победителю микросезона в воскресенье +25%. */
export function contributionMultiplier(now: number, isWinner: boolean): number {
  return isSunday(now) && isWinner ? WINNER_CONTRIBUTION_MULT : 1;
}
