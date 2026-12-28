import {
  ALL_COLORS,
  BASE_AUTOTAP_RATE,
  BASE_COLORS,
  BASE_TAP_POWER,
  DRILL_LEVEL_BONUS,
  ENHANCER_AUTOTAP_PER_LEVEL,
  ENHANCER_POWER_PER_LEVEL,
  ENHANCER_RARE_PER_LEVEL,
  ENHANCER_RESONANCE_PER_LEVEL,
  LEVEL_BASE_CHANCE,
  ORE_LEVELS,
  RARE_BASE_CHANCE,
  RARE_DROP_AMOUNT,
  STORAGE_CAPACITY,
  WEAPONS,
  quotaFor
} from '../config';
import type { Rng } from '../rng';
import type { BaseColor, EnhancerType, OreColor, OreLevel, PlayerState, TapDrop, TapResult } from '../types';
import { baseOreMultiplier, rareChanceMultiplier } from './week';

export { createPlayerState } from './state';

export function oreKey(level: OreLevel, color: OreColor): string {
  return `${level}:${color}`;
}

export function enhancerLevel(state: PlayerState, type: EnhancerType): number {
  return state.enhancers
    .filter((e) => e.type === type && e.slot !== null)
    .reduce((sum, e) => sum + e.level, 0);
}

export function weaponBonus(state: PlayerState): { power: number; rare: number; auto: number } {
  const owned = WEAPONS.filter((w) => state.weapons.includes(w.id));
  return {
    power: owned.reduce((s, w) => s + w.power, 0),
    rare: owned.reduce((s, w) => s + w.rare, 0),
    auto: owned.reduce((s, w) => s + w.auto, 0)
  };
}

export function tapPower(state: PlayerState): number {
  return BASE_TAP_POWER + enhancerLevel(state, 'might') * ENHANCER_POWER_PER_LEVEL + weaponBonus(state).power;
}

export function rareChance(state: PlayerState): number {
  return Math.min(1, RARE_BASE_CHANCE + enhancerLevel(state, 'precision') * ENHANCER_RARE_PER_LEVEL + weaponBonus(state).rare);
}

/** Тапов в секунду: базовая скорость плюс ускорение от «Потока» и оружия. */
export function autoTapRate(state: PlayerState): number {
  return BASE_AUTOTAP_RATE + enhancerLevel(state, 'flow') * ENHANCER_AUTOTAP_PER_LEVEL + weaponBonus(state).auto;
}

/** Шанс, что тап даст руду этого уровня. Уровни выше (бур + 1) закрыты. */
export function levelChance(state: PlayerState, level: OreLevel): number {
  if (level > state.drill + 1) return 0;
  const top = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  let chance = LEVEL_BASE_CHANCE[level];
  if (level === state.drill) chance += DRILL_LEVEL_BONUS;
  if (level === top) chance *= 1 + enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
  return Math.min(1, chance);
}

/** Каскад: от самого высокого открытого уровня вниз, в конце всегда +1. */
export function rollOreLevel(state: PlayerState, rng: Rng): OreLevel {
  const top = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  for (let level = top; level >= 2; level--) {
    if (rng.next() < levelChance(state, level as OreLevel)) return level as OreLevel;
  }
  return 1;
}

/**
 * Бросок добычи с тапа. Цветная жила (veinColor) даёт руду строго её цвета
 * и максимального доступного уровня (бур + 1), не бросая ни цвет, ни уровень.
 * yieldMul — множитель дневного лимита: масштабирует шанс редкой руды.
 * now — время сервера для недельного календаря (§11 GDD): цветной день ×2 к руде
 * своего цвета, воскресенье +25% к базовой руде, пятница ×1.5 к шансу редкой
 * (до дневного yieldMul). Без now недельные множители не применяются.
 */
export function rollTap(
  state: PlayerState,
  rng: Rng,
  veinColor?: BaseColor | null,
  yieldMul = 1,
  now?: number
): TapResult {
  const level = veinColor ? (Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel) : rollOreLevel(state, rng);
  const color: BaseColor =
    veinColor ?? BASE_COLORS[Math.min(BASE_COLORS.length - 1, Math.floor(rng.next() * BASE_COLORS.length))];
  const baseMul = now === undefined ? 1 : baseOreMultiplier(color, now);
  const base = { level, color, amount: tapPower(state) * baseMul };
  const rareMul = now === undefined ? 1 : rareChanceMultiplier(now);
  const rare =
    rng.next() < rareChance(state) * rareMul * yieldMul
      ? { level, color: 'rare' as OreColor, amount: RARE_DROP_AMOUNT }
      : null;
  return { base, rare };
}

export function storageCapacity(state: PlayerState): number {
  return STORAGE_CAPACITY[state.structures.storage];
}

export function storageUsed(state: PlayerState): number {
  return Object.values(state.stock).reduce((sum, n) => sum + n, 0);
}

/** Кладёт руду в добытое и на склад; возвращает, сколько реально поместилось. */
function addOre(state: PlayerState, level: OreLevel, color: OreColor, amount: number): { state: PlayerState; added: number } {
  const free = storageCapacity(state) - storageUsed(state);
  const added = Math.max(0, Math.min(amount, free));
  if (added === 0) return { state, added: 0 };
  const key = oreKey(level, color);
  return {
    state: {
      ...state,
      mined: { ...state.mined, [key]: (state.mined[key] ?? 0) + added },
      stock: { ...state.stock, [key]: (state.stock[key] ?? 0) + added }
    },
    added
  };
}

/** Добавляет пачку добычи (например, удар по мега-жиле) в добытое и в хранилище. */
export function addDrops(state: PlayerState, drops: TapDrop[]): PlayerState {
  let next = state;
  for (const drop of drops) next = addOre(next, drop.level, drop.color, drop.amount).state;
  return next;
}

/**
 * То же, что addDrops, но возвращает только реально начисленное. При полном хранилище
 * добыча не начисляется — и надпись «+N» показывать нельзя, игрок решит, что руда пришла.
 */
export function addDropsCredited(state: PlayerState, drops: TapDrop[]): { state: PlayerState; drops: TapDrop[] } {
  let next = state;
  const credited: TapDrop[] = [];
  for (const drop of drops) {
    const result = addOre(next, drop.level, drop.color, drop.amount);
    next = result.state;
    if (result.added > 0) credited.push({ ...drop, amount: result.added });
  }
  return { state: next, drops: credited };
}

export function applyTap(state: PlayerState, result: TapResult): PlayerState {
  if (storageUsed(state) >= storageCapacity(state)) return state;
  let next = addOre(state, result.base.level, result.base.color, result.base.amount).state;
  if (result.rare) next = addOre(next, result.rare.level, result.rare.color, result.rare.amount).state;
  return next;
}

/**
 * То же, что applyTap, но возвращает только реально начисленную добычу: при полном
 * хранилище список пуст, а при частично заполненном — ровно то, что поместилось.
 */
export function applyTapCredited(state: PlayerState, result: TapResult): { state: PlayerState; drops: TapDrop[] } {
  if (storageUsed(state) >= storageCapacity(state)) return { state, drops: [] };
  const credited: TapDrop[] = [];
  const base = addOre(state, result.base.level, result.base.color, result.base.amount);
  let next = base.state;
  if (base.added > 0) credited.push({ ...result.base, amount: base.added });
  if (result.rare) {
    const rare = addOre(next, result.rare.level, result.rare.color, result.rare.amount);
    next = rare.state;
    if (rare.added > 0) credited.push({ ...result.rare, amount: rare.added });
  }
  return { state: next, drops: credited };
}

export function quotaProgress(state: PlayerState, level: OreLevel): { color: OreColor; have: number; need: number }[] {
  return ALL_COLORS.map((color) => ({
    color,
    have: Math.min(state.mined[oreKey(level, color)] ?? 0, quotaFor(level, color)),
    need: quotaFor(level, color)
  }));
}

export function isQuotaComplete(state: PlayerState, level: OreLevel): boolean {
  return quotaProgress(state, level).every((p) => p.have >= p.need);
}

/** Если квота следующего уровня выполнена, бур становится доступен к приёму. */
export function syncPendingDrill(state: PlayerState): PlayerState {
  const next = state.drill + 1;
  if (next > ORE_LEVELS.length) return state;
  if (state.pendingDrill >= next) return state;
  if (!isQuotaComplete(state, next as OreLevel)) return state;
  return { ...state, pendingDrill: next };
}
