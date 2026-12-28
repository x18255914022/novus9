import {
  DAILY_ALL_ENERGY, DAILY_CONTRACT_TARGETS, DAILY_FULL_SESSIONS, DAILY_HALF_SESSIONS,
  DAILY_REWARDS, DAILY_STREAK_CONTRIBUTION, DAILY_STREAK_DAYS, DAILY_STREAK_RARE, DAY_MS,
  MAX_DRILL_LEVEL, REACTOR_CAPACITY, REACTOR_SESSION_SHARE, SESSION_TAPS_PER_ENERGY, quotaFor
} from '../config';
import type { DailyContract, DailyContractKind, DailyState, OreColor, PlayerState } from '../types';
import { oreKey } from './mining';

export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS);
}

export function generateContracts(drill: number): DailyContract[] {
  const index = Math.max(0, Math.min(drill, MAX_DRILL_LEVEL - 1));
  const mine = DAILY_REWARDS.mine;
  const process = DAILY_REWARDS.process;
  const deposit = DAILY_REWARDS.deposit;
  return [
    { kind: 'mine', target: DAILY_CONTRACT_TARGETS.mine[index], claimed: false, rewardEnergy: mine.energy, rewardRare: mine.rare, rewardContribution: mine.contribution },
    { kind: 'process', target: DAILY_CONTRACT_TARGETS.process[index], claimed: false, rewardEnergy: process.energy, rewardRare: process.rare, rewardContribution: process.contribution },
    { kind: 'deposit', target: DAILY_CONTRACT_TARGETS.deposit, claimed: false, rewardEnergy: deposit.energy, rewardRare: deposit.rare, rewardContribution: deposit.contribution }
  ];
}

export function createDailyState(now: number, drill: number): DailyState {
  return {
    day: dayOf(now), taps: 0, mined: 0, processed: 0, deposited: 0, commandsClaimed: 0,
    contracts: generateContracts(drill), streak: 0, lastCompletedDay: 0
  };
}

export function sessionTaps(state: PlayerState): number {
  return (REACTOR_CAPACITY[state.structures.reactor] / REACTOR_SESSION_SHARE) * SESSION_TAPS_PER_ENERGY;
}

/** 1 — полная отдача, 0.5 — вторая ступень, 0.25 — третья. */
export function dailyYield(state: PlayerState): number {
  const boundary = sessionTaps(state);
  if (state.daily.taps < boundary * DAILY_FULL_SESSIONS) return 1;
  if (state.daily.taps < boundary * DAILY_HALF_SESSIONS) return 0.5;
  return 0.25;
}

export function contractProgress(state: PlayerState, contract: DailyContract): number {
  if (contract.kind === 'mine') return Math.min(contract.target, state.daily.mined);
  if (contract.kind === 'process') return Math.min(contract.target, state.daily.processed);
  return Math.min(contract.target, state.daily.deposited + state.daily.commandsClaimed * DAILY_CONTRACT_TARGETS.deposit);
}

export function quotaLevel(state: PlayerState): 1 | 2 | 3 | 4 | 5 {
  return Math.min(5, state.drill + 1) as 1 | 2 | 3 | 4 | 5;
}

export function rolloverDaily(state: PlayerState, now: number): PlayerState {
  const day = dayOf(now);
  if (state.daily.day === day) return state;
  return {
    ...state,
    daily: {
      ...state.daily, day, taps: 0, mined: 0, processed: 0, deposited: 0, commandsClaimed: 0,
      contracts: generateContracts(state.drill)
    }
  };
}

export function claimDailyContract(state: PlayerState, kind: DailyContractKind): PlayerState | null {
  const contract = state.daily.contracts.find((c) => c.kind === kind);
  if (!contract || contract.claimed) return null;
  if (contractProgress(state, contract) < contract.target) return null;
  let next: PlayerState = {
    ...state,
    energy: state.energy + contract.rewardEnergy,
    contribution: state.contribution + contract.rewardContribution,
    stock: { ...state.stock },
    daily: { ...state.daily, contracts: state.daily.contracts.map((c) => (c.kind === kind ? { ...c, claimed: true } : c)) }
  };
  if (contract.rewardRare > 0) {
    const key = oreKey(quotaLevel(state), 'rare');
    next = { ...next, stock: { ...next.stock, [key]: (next.stock[key] ?? 0) + contract.rewardRare } };
  }
  if (next.daily.contracts.every((c) => c.claimed)) {
    const streak = next.daily.lastCompletedDay === next.daily.day - 1 ? next.daily.streak + 1 : 1;
    next = {
      ...next,
      energy: next.energy + DAILY_ALL_ENERGY,
      daily: { ...next.daily, streak, lastCompletedDay: next.daily.day }
    };
    if (streak % DAILY_STREAK_DAYS === 0) {
      const key = oreKey(quotaLevel(state), 'rare');
      next = {
        ...next,
        stock: { ...next.stock, [key]: (next.stock[key] ?? 0) + DAILY_STREAK_RARE },
        contribution: next.contribution + DAILY_STREAK_CONTRIBUTION
      };
    }
  }
  return next;
}

export { quotaFor, REACTOR_CAPACITY };
export type { OreColor };
