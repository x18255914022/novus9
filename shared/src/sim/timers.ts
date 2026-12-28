import {
  DRILL_BUILD_MS, DRILL_RECEIVE_ENERGY, MAX_BUILD_LEVEL, STRUCTURE_BUILD_MS,
  STRUCTURE_COLOR, STRUCTURE_SECONDARY_COLOR, STRUCTURE_UPGRADE_COSTS
} from '../config';
import type { BuildTarget, OreColor, OreLevel, PlayerState } from '../types';
import { accrueEnergy } from './base';
import { oreKey } from './mining';

export interface OreRequirement { level: OreLevel; color: OreColor; amount: number }
export interface UpgradeCost { main: OreRequirement; secondary?: OreRequirement }

export function buildLevel(state: PlayerState, target: BuildTarget): number {
  if (target === 'processor-auto') return state.processor.auto;
  if (target === 'processor-smelt') return state.processor.smelt;
  return state.structures[target];
}

export function isBuilding(state: PlayerState, target: BuildTarget): boolean {
  return (state.buildReadyAt[target] ?? 0) > 0;
}

export function upgradeCostFor(state: PlayerState, target: BuildTarget): UpgradeCost | null {
  const level = buildLevel(state, target);
  if (level >= MAX_BUILD_LEVEL[target]) return null;
  const step = STRUCTURE_UPGRADE_COSTS[level - 1];
  const main: OreRequirement = { level: level as OreLevel, color: STRUCTURE_COLOR[target], amount: step.main };
  const secondary = step.secondary > 0
    ? { level: (level - 1) as OreLevel, color: STRUCTURE_SECONDARY_COLOR[target], amount: step.secondary }
    : undefined;
  return secondary ? { main, secondary } : { main };
}

function has(state: PlayerState, req: OreRequirement): boolean {
  return (state.stock[oreKey(req.level, req.color)] ?? 0) >= req.amount;
}

export function canAffordUpgrade(state: PlayerState, target: BuildTarget): boolean {
  const cost = upgradeCostFor(state, target);
  if (!cost) return false;
  return has(state, cost.main) && (!cost.secondary || has(state, cost.secondary));
}

function take(stock: Record<string, number>, req: OreRequirement): Record<string, number> {
  const key = oreKey(req.level, req.color);
  return { ...stock, [key]: stock[key] - req.amount };
}

export function startBuild(state: PlayerState, target: BuildTarget, now: number): PlayerState | null {
  if (isBuilding(state, target)) return null;
  const cost = upgradeCostFor(state, target);
  if (!cost || !canAffordUpgrade(state, target)) return null;
  let stock = take(state.stock, cost.main);
  if (cost.secondary) stock = take(stock, cost.secondary);
  const nextLevel = buildLevel(state, target) + 1;
  return { ...state, stock, buildReadyAt: { ...state.buildReadyAt, [target]: now + STRUCTURE_BUILD_MS[nextLevel] } };
}

export function completeBuilds(state: PlayerState, now: number): PlayerState {
  const due = (Object.entries(state.buildReadyAt) as [BuildTarget, number][]).filter(([, endsAt]) => endsAt > 0 && endsAt <= now);
  if (due.length === 0) return state;
  let next: PlayerState = { ...state, buildReadyAt: { ...state.buildReadyAt } };
  for (const [target] of due) {
    delete next.buildReadyAt[target];
    if (target === 'processor-auto') next = { ...next, processor: { ...next.processor, auto: next.processor.auto + 1 } };
    else if (target === 'processor-smelt') next = { ...next, processor: { ...next.processor, smelt: next.processor.smelt + 1 } };
    else next = { ...next, structures: { ...next.structures, [target]: next.structures[target] + 1 } };
  }
  return next;
}

export function startDrillInstall(state: PlayerState, now: number): PlayerState | null {
  if (state.pendingDrill <= state.drill) return null;
  if (state.drillReadyAt > 0) return null;
  const settled = accrueEnergy(state, now);
  const cost = DRILL_RECEIVE_ENERGY[settled.pendingDrill];
  if (settled.energy < cost) return null;
  return { ...settled, energy: settled.energy - cost, drillReadyAt: now + DRILL_BUILD_MS[settled.pendingDrill] };
}

export function completeDrillInstall(state: PlayerState, now: number): PlayerState {
  if (state.drillReadyAt <= 0 || now < state.drillReadyAt) return state;
  return { ...state, drill: state.pendingDrill, drillReadyAt: 0 };
}

export function completeTimers(state: PlayerState, now: number): PlayerState {
  return completeDrillInstall(completeBuilds(state, now), now);
}
