import { describe, expect, it } from 'vitest';
import { mulberry32, oreKey } from '../src';
import { applyAutoTaps, sendOre } from '../src/sim/base';
import { claimCommand } from '../src/sim/commands';
import { createDailyState } from '../src/sim/daily';
import { rollTap } from '../src/sim/mining';
import { createPlayerState } from '../src/sim/state';
import { scanVein } from '../src/sim/veins';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    ...createPlayerState('p1', 'Тест', 'crystal', 0),
    veins: [{ spot: 0, tapsLeft: 100_000, maxTaps: 100_000 }],
    ...overrides
  };
}

describe('дневные лимиты в симуляции', () => {
  it('yieldMul масштабирует шанс редкой руды', () => {
    const state = player({ drill: 0 });
    const rng = { next: () => 0.09 }; // 9% < 10% базы, но 9% > 10% × 0.5
    expect(rollTap(state, rng, null, 1).rare).not.toBeNull();
    expect(rollTap(state, rng, null, 0.5).rare).toBeNull();
  });

  it('yieldMul масштабирует шанс большой жилы', () => {
    const state = player({ veins: [], energy: 100 });
    const seq = (values: number[]) => { let i = 0; return { next: () => values[i++] ?? 0 }; };
    // место 0; бросок 0.05 < 10% большой, но > 10% × 0.25 = 2.5%.
    expect(scanVein(state, seq([0, 0.05, 0.5]), 1)!.veins[0].big).toBe(true);
    expect(scanVein(state, seq([0, 0.05, 0.5, 0.5]), 0.25)!.veins[0].big).toBeUndefined();
  });

  it('авто-тап увеличивает дневные счётчики тапов и добытой руды', () => {
    const state = player({ energy: 1200 });
    const before = state.daily.mined;
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.state.daily.taps).toBe(result.taps);
    expect(result.state.daily.mined).toBeGreaterThan(before);
  });

  it('завершение приказа увеличивает дневной счётчик приказов', () => {
    const state = player({
      commands: [{ id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 1, progress: 1, rewardContribution: 1, rewardEnergy: 50, expiresAt: 999999, accepted: true }]
    });
    const next = claimCommand(state, 'c1')!;
    expect(next.daily.commandsClaimed).toBe(1);
  });

  it('отправка руды увеличивает дневной счётчик сдачи', () => {
    const state = player({ stock: { [oreKey(1, 'red')]: 100 }, energy: 1000, daily: createDailyState(0, 0) });
    const next = sendOre(state, 100, 0)!;
    expect(next.daily.deposited).toBe(100);
  });
});
