import {
  BASE_COLORS,
  ENHANCER_BY_COLOR,
  MAX_ENHANCER_LEVEL,
  PROCESS_BASE_CHANCE,
  PROCESS_BATCH,
  PROCESS_CHANCE_PER_LEVEL,
  PROCESS_RARE_CHANCE,
  PROCESS_RARE_LEVEL,
  PROCESS_STATION_CHANCE_PER_LEVEL,
  SLOT_UNLOCK_DRILL
} from '../config';
import type { Rng } from '../rng';
import type { Enhancer, EnhancerType, OreColor, OreLevel, PlayerState } from '../types';
import { oreKey } from './mining';

export function slotCount(state: PlayerState): number {
  return SLOT_UNLOCK_DRILL.filter((drill) => state.drill >= drill).length;
}

export function processChance(level: OreLevel, color: OreColor, stationLevel = 1): number {
  const bonus = PROCESS_STATION_CHANCE_PER_LEVEL * stationLevel;
  if (color === 'rare') return Math.min(1, PROCESS_RARE_CHANCE + bonus);
  return Math.min(1, PROCESS_BASE_CHANCE + PROCESS_CHANCE_PER_LEVEL * level + bonus);
}

export function processOre(
  state: PlayerState,
  level: OreLevel,
  color: OreColor,
  rng: Rng,
  newId: () => string
): { state: PlayerState; enhancer: Enhancer | null } {
  const key = oreKey(level, color);
  const have = state.stock[key] ?? 0;
  if (have < PROCESS_BATCH) return { state, enhancer: null };
  const spent: PlayerState = {
    ...state,
    stock: { ...state.stock, [key]: have - PROCESS_BATCH },
    processed: state.processed + PROCESS_BATCH,
    daily: { ...state.daily, processed: state.daily.processed + PROCESS_BATCH }
  };
  if (rng.next() >= processChance(level, color, state.processor.auto)) return { state: spent, enhancer: null };
  const type: EnhancerType =
    color === 'rare' ? ENHANCER_BY_COLOR[BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)]] : ENHANCER_BY_COLOR[color];
  const enhancer: Enhancer = { id: newId(), type, level: color === 'rare' ? PROCESS_RARE_LEVEL : 1, slot: null };
  return { state: { ...spent, enhancers: [...spent.enhancers, enhancer] }, enhancer };
}

export function mergeEnhancers(state: PlayerState, aId: string, bId: string): PlayerState | null {
  if (aId === bId) return null;
  const a = state.enhancers.find((e) => e.id === aId);
  const b = state.enhancers.find((e) => e.id === bId);
  if (!a || !b) return null;
  if (a.type !== b.type || a.level !== b.level) return null;
  if (a.level >= MAX_ENHANCER_LEVEL) return null;
  if (a.slot !== null || b.slot !== null) return null;
  const enhancers = state.enhancers
    .filter((e) => e.id !== a.id)
    .map((e) => (e.id === b.id ? { ...e, level: e.level + 1 } : e));
  return { ...state, enhancers };
}

export function equipEnhancer(state: PlayerState, slot: number, id: string): PlayerState | null {
  if (slot < 0 || slot >= slotCount(state)) return null;
  const target = state.enhancers.find((e) => e.id === id);
  if (!target) return null;
  const sameTypeConflict = state.enhancers.some(
    (e) => e.id !== id && e.slot !== null && e.slot !== slot && e.type === target.type
  );
  if (sameTypeConflict) return null;
  const enhancers = state.enhancers.map((e) => {
    if (e.id === id) return { ...e, slot };
    if (e.slot === slot) return { ...e, slot: null };
    return e;
  });
  return { ...state, enhancers };
}

export function unequipEnhancer(state: PlayerState, id: string): PlayerState | null {
  if (!state.enhancers.some((e) => e.id === id)) return null;
  return { ...state, enhancers: state.enhancers.map((e) => (e.id === id ? { ...e, slot: null } : e)) };
}
