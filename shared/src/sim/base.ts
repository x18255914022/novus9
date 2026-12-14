import {
  ALL_COLORS,
  AUTOTAP_ENERGY,
  CONTRIBUTION_RATE,
  DRILL_RECEIVE_ENERGY,
  MIN_CONTRIBUTION_PER_SEND,
  OFFLINE_AUTOTAP_CAP_MS,
  ORE_LEVELS,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  STRUCTURE_COLOR,
  STRUCTURE_COST,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND
} from '../config';
import type { Rng } from '../rng';
import type { BaseColor, OreLevel, PlayerState, StructureId } from '../types';
import { applyTap, autoTapRate, oreKey, rollTap, storageCapacity, storageUsed } from './mining';

// STRUCTURE_COST[0] не используется: текущий уровень 1..4 даёт стоимость, значит максимум — длина таблицы.
const MAX_STRUCTURE_LEVEL = STRUCTURE_COST.length;

export function energyCapacity(state: PlayerState): number {
  return REACTOR_CAPACITY[state.structures.reactor];
}

export function accrueEnergy(state: PlayerState, now: number): PlayerState {
  const seconds = Math.max(0, (now - state.energyAt) / 1000);
  const gained = seconds * REACTOR_GEN[state.structures.reactor];
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия (например, награда за приказ) не сгорает.
  const room = Math.max(0, energyCapacity(state) - state.energy);
  return { ...state, energy: state.energy + Math.min(gained, room), energyAt: now };
}

function deduct(state: PlayerState, amount: number): PlayerState | null {
  if (!(state.energy >= amount)) return null;
  return { ...state, energy: state.energy - amount };
}

export function upgradeCost(state: PlayerState, id: StructureId): { level: OreLevel; color: BaseColor; amount: number } | null {
  const current = state.structures[id];
  if (current >= MAX_STRUCTURE_LEVEL) return null;
  return { level: current as OreLevel, color: STRUCTURE_COLOR[id], amount: STRUCTURE_COST[current] };
}

export function upgradeStructure(state: PlayerState, id: StructureId): PlayerState | null {
  const cost = upgradeCost(state, id);
  if (!cost) return null;
  const key = oreKey(cost.level, cost.color);
  if ((state.stock[key] ?? 0) < cost.amount) return null;
  return {
    ...state,
    stock: { ...state.stock, [key]: state.stock[key] - cost.amount },
    structures: { ...state.structures, [id]: state.structures[id] + 1 }
  };
}

export function contributionFor(units: number): number {
  return Math.max(MIN_CONTRIBUTION_PER_SEND, Math.floor(units * CONTRIBUTION_RATE));
}

/** Списывает руду из хранилища, начиная с младшего уровня. */
function takeFromStock(stock: Record<string, number>, units: number): Record<string, number> {
  const next = { ...stock };
  let left = units;
  for (const level of ORE_LEVELS) {
    for (const color of ALL_COLORS) {
      if (left <= 0) return next;
      const key = oreKey(level, color);
      const have = next[key] ?? 0;
      if (have === 0) continue;
      const taken = Math.min(have, left);
      next[key] = have - taken;
      left -= taken;
    }
  }
  return next;
}

export function sendOre(state: PlayerState, amount: number, now: number): PlayerState | null {
  if (!Number.isFinite(amount)) return null;
  const settled = accrueEnergy(state, now);
  const units = Math.min(Math.floor(amount), TELEPORT_MAX_SEND[settled.structures.teleport], storageUsed(settled));
  if (units <= 0) return null;
  const cost = units * TELEPORT_ENERGY_PER_UNIT[settled.structures.teleport];
  const paid = deduct(settled, cost);
  if (!paid) return null;
  return {
    ...paid,
    stock: takeFromStock(paid.stock, units),
    deposited: paid.deposited + units,
    contribution: paid.contribution + contributionFor(units)
  };
}

export function receiveDrill(state: PlayerState, now: number): PlayerState | null {
  if (state.pendingDrill <= state.drill) return null;
  const settled = accrueEnergy(state, now);
  const paid = deduct(settled, DRILL_RECEIVE_ENERGY[state.pendingDrill]);
  if (!paid) return null;
  return { ...paid, drill: state.pendingDrill, pendingDrill: 0 };
}

export function setAutoTap(state: PlayerState, on: boolean): PlayerState {
  return { ...state, autoTap: on };
}

/**
 * Авто-тапы за прошедшее время. Офлайн они идут на энергии, выработанной за этот интервал,
 * поэтому ёмкость аккумулятора их не ограничивает: пределы — хранилище, энергия и офлайн-потолок.
 */
export function applyAutoTaps(state: PlayerState, now: number, rng: Rng): { state: PlayerState; taps: number } {
  const elapsed = Math.min(Math.max(0, now - state.autoTapAt), OFFLINE_AUTOTAP_CAP_MS);
  const rate = state.autoTap ? autoTapRate(state) : 0;
  const wanted = Math.floor((elapsed / 1000) * rate);
  const generated = (elapsed / 1000) * REACTOR_GEN[state.structures.reactor];
  const available = state.energy + generated;
  const limit = Math.min(wanted, Math.floor(available / AUTOTAP_ENERGY));
  let next: PlayerState = { ...state, energy: available, energyAt: now };
  let taps = 0;
  for (let i = 0; i < limit; i++) {
    if (storageUsed(next) >= storageCapacity(next)) break;
    const paid = deduct(next, AUTOTAP_ENERGY);
    if (!paid) break;
    next = applyTap(paid, rollTap(paid, rng));
    taps++;
  }
  // Ёмкость ограничивает только накопление: уже имеющаяся энергия не сгорает, даже если она выше ёмкости.
  const spent = taps * AUTOTAP_ENERGY;
  const afterSpend = Math.max(0, state.energy - spent);
  return { state: { ...next, energy: Math.max(afterSpend, Math.min(energyCapacity(next), next.energy)), autoTapAt: now }, taps };
}
