import {
  ALL_COLORS, AUTO_PROCESS_CATCHUP_MS, AUTO_PROCESS_INTERVAL_MIN, ORE_LEVELS,
  PROCESS_BATCH, SMELT_RATE
} from '../config';
import type { Rng } from '../rng';
import type { AutoProcessChoice, OreColor, OreLevel, PlayerState, ProcessorBranch } from '../types';
import { processOre } from './enhancers';
import { startBuild } from './timers';

export function branchOf(branch: ProcessorBranch): 'processor-auto' | 'processor-smelt' {
  return branch === 'auto' ? 'processor-auto' : 'processor-smelt';
}

export function startBranchUpgrade(state: PlayerState, branch: ProcessorBranch, now: number): PlayerState | null {
  return startBuild(state, branchOf(branch), now);
}

export function autoProcessIntervalMs(state: PlayerState): number {
  return AUTO_PROCESS_INTERVAL_MIN[state.processor.auto] * 60_000;
}

export function setAutoProcess(state: PlayerState, choice: AutoProcessChoice | null): PlayerState {
  return { ...state, autoProcess: choice };
}

function pickAuto(state: PlayerState): { level: OreLevel; color: OreColor } | null {
  let best: { level: OreLevel; color: OreColor; amount: number } | null = null;
  for (const level of ORE_LEVELS) {
    for (const color of ALL_COLORS) {
      const amount = state.stock[`${level}:${color}`] ?? 0;
      if (amount >= PROCESS_BATCH && (!best || amount > best.amount)) best = { level, color, amount };
    }
  }
  return best ? { level: best.level, color: best.color } : null;
}

export function runAutoProcess(state: PlayerState, now: number, rng: Rng, newId: () => string): PlayerState {
  if (!state.autoProcess) return state;
  const anchor = state.autoProcessAt;
  const rawElapsed = Math.max(0, now - anchor);
  const elapsed = Math.min(rawElapsed, AUTO_PROCESS_CATCHUP_MS);
  const interval = autoProcessIntervalMs(state);
  let due = Math.floor(elapsed / interval);
  if (due <= 0) return state;
  let next = state;
  let left = due;
  while (left > 0) {
    const choice = next.autoProcess;
    if (!choice) break;
    const pick = 'mode' in choice ? pickAuto(next) : choice;
    if (!pick) break;
    const key = `${pick.level}:${pick.color}`;
    if ((next.stock[key] ?? 0) < PROCESS_BATCH) break;
    next = processOre(next, pick.level, pick.color, rng, newId).state;
    left--;
  }
  // Остаток сохраняем только если все положенные попытки выполнены и офлайн-потолок не сработал.
  const remainder = left === 0 && rawElapsed <= AUTO_PROCESS_CATCHUP_MS ? elapsed % interval : 0;
  return { ...next, autoProcessAt: now - remainder };
}

export function canSmelt(state: PlayerState, level: number, color: OreColor, times = 1): boolean {
  if (!Number.isInteger(times) || times < 1) return false;
  if (level < 1 || level > 4 || level > state.processor.smelt) return false;
  return (state.stock[`${level}:${color}`] ?? 0) >= times * SMELT_RATE;
}

/** Переплавка руды +N в +(N+1) тем же цветом; в квоту и processed не идёт. */
export function smelt(state: PlayerState, level: number, color: OreColor, times = 1): PlayerState | null {
  if (!canSmelt(state, level, color, times)) return null;
  const source = `${level}:${color}`;
  const target = `${level + 1}:${color}`;
  return {
    ...state,
    stock: {
      ...state.stock,
      [source]: state.stock[source] - times * SMELT_RATE,
      [target]: (state.stock[target] ?? 0) + times
    }
  };
}
