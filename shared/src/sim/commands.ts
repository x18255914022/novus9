import {
  BASE_COLORS,
  COMMAND_ENERGY_COST,
  COMMAND_REWARD_CONTRIBUTION_RATE,
  COMMAND_REWARD_ENERGY,
  COMMAND_TARGET_RANGE,
  COMMAND_TTL_MS,
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  MIN_COMMAND_REWARD_CONTRIBUTION,
  ORE_LEVELS
} from '../config';
import type { Rng } from '../rng';
import type { Command, CommandKind, OreLevel, PlayerState } from '../types';
import { accrueEnergy } from './base';
import { oreKey } from './mining';

const KINDS: CommandKind[] = ['mine', 'mineRare', 'process', 'deposit'];

// Диапазон из конфига: кортеж [min, max] либо пара чисел (в config.ts часть диапазонов без аннотации кортежа).
function between(rng: Rng, [min, max]: number[]): number {
  return Math.floor(min + rng.next() * (max - min + 1));
}

export function commandIntervalMs(state: PlayerState): number {
  return COMM_INTERVAL_MIN[state.structures.comm] * 60_000;
}

export function commandSlots(state: PlayerState): number {
  return COMM_SLOTS[state.structures.comm];
}

export function generateCommand(state: PlayerState, rng: Rng, now: number, newId: () => string): Command {
  const kind = KINDS[Math.floor(rng.next() * KINDS.length)];
  const target = between(rng, COMMAND_TARGET_RANGE[kind]);
  const topLevel = Math.min(state.drill + 1, ORE_LEVELS.length) as OreLevel;
  const oreLevel = (1 + Math.floor(rng.next() * topLevel)) as OreLevel;
  const color = kind === 'mine' ? BASE_COLORS[Math.floor(rng.next() * BASE_COLORS.length)] : null;
  const rate =
    COMMAND_REWARD_CONTRIBUTION_RATE[0] +
    rng.next() * (COMMAND_REWARD_CONTRIBUTION_RATE[1] - COMMAND_REWARD_CONTRIBUTION_RATE[0]);
  return {
    id: newId(),
    kind,
    color,
    oreLevel,
    target,
    progress: 0,
    rewardContribution: Math.max(MIN_COMMAND_REWARD_CONTRIBUTION, Math.floor(target * rate)),
    rewardEnergy: between(rng, COMMAND_REWARD_ENERGY),
    expiresAt: now + COMMAND_TTL_MS,
    accepted: false
  };
}

export function acceptCommand(state: PlayerState, id: string, now: number): PlayerState | null {
  const command = state.commands.find((c) => c.id === id);
  if (!command || command.accepted) return null;
  const settled = accrueEnergy(state, now);
  if (settled.energy < COMMAND_ENERGY_COST) return null;
  return {
    ...settled,
    energy: settled.energy - COMMAND_ENERGY_COST,
    commands: settled.commands.map((c) => (c.id === id ? { ...c, accepted: true } : c))
  };
}

/** Ключ источника прогресса: переработка, сдача или конкретная руда. */
function poolKey(command: Command): string {
  if (command.kind === 'process') return 'process';
  if (command.kind === 'deposit') return 'deposit';
  const color = command.kind === 'mineRare' ? 'rare' : command.color;
  return `mined:${oreKey(command.oreLevel ?? 1, color ?? 'rare')}`;
}

/**
 * Начисляет прогресс принятым приказам по разнице между двумя состояниями.
 * Каждая единица прироста считается один раз: приказы одного вида делят прирост
 * в порядке списка, приказы разных видов и разной руды не мешают друг другу.
 */
export function trackProgress(prev: PlayerState, next: PlayerState): PlayerState {
  if (next.commands.length === 0) return next;
  const pools = new Map<string, number>();
  pools.set('process', Math.max(0, next.processed - prev.processed));
  pools.set('deposit', Math.max(0, next.deposited - prev.deposited));
  for (const key of new Set([...Object.keys(prev.mined), ...Object.keys(next.mined)])) {
    const amount = (next.mined[key] ?? 0) - (prev.mined[key] ?? 0);
    if (amount > 0) pools.set(`mined:${key}`, amount);
  }
  const commands = next.commands.map((command) => {
    if (!command.accepted) return command;
    const key = poolKey(command);
    const available = pools.get(key) ?? 0;
    const gain = Math.min(available, command.target - command.progress);
    if (gain <= 0) return command;
    pools.set(key, available - gain);
    return { ...command, progress: command.progress + gain };
  });
  return { ...next, commands };
}

export function claimCommand(state: PlayerState, id: string): PlayerState | null {
  const command = state.commands.find((c) => c.id === id);
  if (!command || !command.accepted || command.progress < command.target) return null;
  return {
    ...state,
    // Награда выдаётся полностью и может превысить ёмкость энергоустановки.
    energy: state.energy + command.rewardEnergy,
    contribution: state.contribution + command.rewardContribution,
    commands: state.commands.filter((c) => c.id !== id),
    daily: { ...state.daily, commandsClaimed: state.daily.commandsClaimed + 1 }
  };
}

export function expireCommands(state: PlayerState, now: number): PlayerState {
  const commands = state.commands.filter((c) => c.expiresAt > now);
  return commands.length === state.commands.length ? state : { ...state, commands };
}
