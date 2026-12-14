import { describe, expect, it } from 'vitest';
import { COMMAND_TARGET_RANGE, COMMAND_TTL_MS } from '../src/config';
import { mulberry32 } from '../src/rng';
import { acceptCommand, claimCommand, commandIntervalMs, commandSlots, expireCommands, generateCommand, trackProgress } from '../src/sim/commands';
import { createPlayerState, oreKey } from '../src/sim/mining';
import type { Command, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

describe('приказы', () => {
  it('генерируются с целью в заданном диапазоне и наградой', () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 40; i++) {
      const command = generateCommand(player(), rng, 0, () => `c${i}`);
      const [min, max] = COMMAND_TARGET_RANGE[command.kind];
      expect(command.target).toBeGreaterThanOrEqual(min);
      expect(command.target).toBeLessThanOrEqual(max);
      expect(command.rewardContribution).toBeGreaterThanOrEqual(1);
      expect(command.rewardEnergy).toBeGreaterThanOrEqual(50);
      expect(command.rewardEnergy).toBeLessThanOrEqual(300);
      expect(command.expiresAt).toBe(COMMAND_TTL_MS);
      expect(command.accepted).toBe(false);
    }
    const later = generateCommand(player(), rng, 1_700_000_000, () => 'later');
    expect(later.expiresAt).toBe(1_700_000_000 + COMMAND_TTL_MS);
  });

  it('приём стоит 20 энергии', () => {
    const command = generateCommand(player(), mulberry32(1), 0, () => 'c1');
    const state: PlayerState = { ...player(), energy: 100, energyAt: 0, commands: [command] };
    const next = acceptCommand(state, 'c1', 0)!;
    expect(next.energy).toBe(80);
    expect(next.commands[0].accepted).toBe(true);
  });

  it('без энергии приказ не принять', () => {
    const command = generateCommand(player(), mulberry32(1), 0, () => 'c1');
    const state: PlayerState = { ...player(), energy: 5, energyAt: 0, commands: [command] };
    expect(acceptCommand(state, 'c1', 0)).toBeNull();
  });

  it('прогресс считается по приросту добычи после принятия', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const prev: PlayerState = { ...player(), commands: [command] };
    const next: PlayerState = { ...prev, mined: { [oreKey(1, 'red')]: 6 } };
    expect(trackProgress(prev, next).commands[0].progress).toBe(6);
  });

  it('одно действие не закрывает два приказа одного вида', () => {
    const first: Command = {
      id: 'c1',
      kind: 'deposit',
      color: null,
      oreLevel: 1,
      target: 100,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const second: Command = { ...first, id: 'c2', target: 500 };
    const prev: PlayerState = { ...player(), deposited: 0, commands: [first, second] };
    const next: PlayerState = { ...prev, deposited: 500 };
    const tracked = trackProgress(prev, next);
    // 500 единиц делятся по порядку списка: первый приказ закрыт, второй получает остаток 400.
    expect(tracked.commands[0].progress).toBe(100);
    expect(tracked.commands[1].progress).toBe(400);
  });

  it('прогресс по переработке и редкой руде', () => {
    const process: Command = {
      id: 'c1',
      kind: 'process',
      color: null,
      oreLevel: 1,
      target: 50,
      progress: 0,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const rare: Command = { ...process, id: 'c2', kind: 'mineRare', oreLevel: 2, target: 5 };
    const prev: PlayerState = { ...player(), processed: 0, mined: {}, commands: [process, rare] };
    const next: PlayerState = { ...prev, processed: 30, mined: { [oreKey(2, 'rare')]: 7 } };
    const tracked = trackProgress(prev, next);
    expect(tracked.commands[0].progress).toBe(30);
    expect(tracked.commands[1].progress).toBe(5);
  });

  it('слоты и интервал зависят от уровня станции связи', () => {
    const state = { ...player(), structures: { storage: 1, reactor: 1, comm: 3, teleport: 1 } };
    expect(commandSlots(state)).toBe(3);
    expect(commandIntervalMs(state)).toBe(15 * 60_000);
  });

  it('награда выдаётся один раз и только по выполненному приказу', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 10,
      rewardContribution: 5,
      rewardEnergy: 100,
      expiresAt: 1_000_000,
      accepted: true
    };
    const state: PlayerState = { ...player(), energy: 0, energyAt: 0, commands: [command] };
    const claimed = claimCommand(state, 'c1')!;
    expect(claimed.contribution).toBe(5);
    expect(claimed.energy).toBe(100);
    expect(claimed.commands).toHaveLength(0);
    expect(claimCommand(claimed, 'c1')).toBeNull();
    const unfinished = { ...state, commands: [{ ...command, progress: 3 }] };
    expect(claimCommand(unfinished, 'c1')).toBeNull();
  });

  it('награда энергией выдаётся полностью, даже выше ёмкости', () => {
    const command: Command = {
      id: 'c1',
      kind: 'mine',
      color: 'red',
      oreLevel: 1,
      target: 10,
      progress: 10,
      rewardContribution: 5,
      rewardEnergy: 300,
      expiresAt: 1_000_000,
      accepted: true
    };
    const state: PlayerState = { ...player(), energy: 100, energyAt: 0, commands: [command] };
    const claimed = claimCommand(state, 'c1')!;
    expect(claimed.energy).toBe(400);
  });

  it('просроченный приказ освобождает слот', () => {
    const command = { ...generateCommand(player(), mulberry32(1), 0, () => 'c1'), expiresAt: 100 };
    const state: PlayerState = { ...player(), commands: [command] };
    expect(expireCommands(state, 200).commands).toHaveLength(0);
    expect(expireCommands(state, 50).commands).toHaveLength(1);
  });
});
