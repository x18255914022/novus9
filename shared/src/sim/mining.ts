import {
  ALL_COLORS,
  BASE_COLORS,
  BASE_TAP_POWER,
  DRILL_LEVEL_BONUS,
  ENHANCER_AUTOTAP_PER_LEVEL,
  ENHANCER_POWER_PER_LEVEL,
  ENHANCER_RARE_PER_LEVEL,
  ENHANCER_RESONANCE_PER_LEVEL,
  LEVEL_BASE_CHANCE,
  ORE_LEVELS,
  QUOTA,
  RARE_BASE_CHANCE,
  RARE_DROP_AMOUNT,
  STORAGE_CAPACITY,
  WEAPONS
} from '../config';
import type { Rng } from '../rng';
import type { EnhancerType, OreColor, OreLevel, PlayerState, TapResult } from '../types';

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

export function autoTapRate(state: PlayerState): number {
  return enhancerLevel(state, 'flow') * ENHANCER_AUTOTAP_PER_LEVEL + weaponBonus(state).auto;
}

/** Шанс, что тап даст руду этого уровня. Уровни выше (бур + 1) закрыты. */
export function levelChance(state: PlayerState, level: OreLevel): number {
  if (level > state.drill + 1) return 0;
  let chance = LEVEL_BASE_CHANCE[level];
  if (level === state.drill) chance += DRILL_LEVEL_BONUS;
  if (level === state.drill + 1) chance += enhancerLevel(state, 'resonance') * ENHANCER_RESONANCE_PER_LEVEL;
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

export function rollTap(state: PlayerState, rng: Rng): TapResult {
  const level = rollOreLevel(state, rng);
  const color = BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)];
  const base = { level, color, amount: tapPower(state) };
  const rare = rng.next() < rareChance(state) ? { level, color: 'rare' as OreColor, amount: RARE_DROP_AMOUNT } : null;
  return { base, rare };
}

export function storageCapacity(state: PlayerState): number {
  return STORAGE_CAPACITY[state.structures.storage];
}

export function storageUsed(state: PlayerState): number {
  return Object.values(state.stock).reduce((sum, n) => sum + n, 0);
}

function addOre(state: PlayerState, level: OreLevel, color: OreColor, amount: number): PlayerState {
  const free = storageCapacity(state) - storageUsed(state);
  const added = Math.max(0, Math.min(amount, free));
  if (added === 0) return state;
  const key = oreKey(level, color);
  return {
    ...state,
    mined: { ...state.mined, [key]: (state.mined[key] ?? 0) + added },
    stock: { ...state.stock, [key]: (state.stock[key] ?? 0) + added }
  };
}

export function applyTap(state: PlayerState, result: TapResult): PlayerState {
  if (storageUsed(state) >= storageCapacity(state)) return state;
  let next = addOre(state, result.base.level, result.base.color, result.base.amount);
  if (result.rare) next = addOre(next, result.rare.level, result.rare.color, result.rare.amount);
  return next;
}

export function quotaProgress(state: PlayerState, level: OreLevel): { color: OreColor; have: number; need: number }[] {
  return ALL_COLORS.map((color) => ({
    color,
    have: Math.min(state.mined[oreKey(level, color)] ?? 0, QUOTA[color]),
    need: QUOTA[color]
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
