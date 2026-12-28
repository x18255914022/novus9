import { describe, expect, it } from 'vitest';
import { DAILY_ALL_ENERGY, DAILY_STREAK_DAYS, DAY_MS, oreKey } from '../src';
import { claimDailyContract, contractProgress, createDailyState, dailyYield, quotaLevel, rolloverDaily, sessionTaps } from '../src/sim/daily';
import { createPlayerState } from '../src/sim/state';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

describe('дневной ролловер и лимит', () => {
  it('новый день сбрасывает счётчики и пересобирает контракты, серия остаётся', () => {
    const state = player({ daily: { ...createDailyState(0, 0), taps: 3000, mined: 999, streak: 4, lastCompletedDay: 1 } });
    const next = rolloverDaily(state, DAY_MS);
    expect(next.daily.day).toBe(1);
    expect(next.daily.taps).toBe(0);
    expect(next.daily.mined).toBe(0);
    expect(next.daily.streak).toBe(4);
    expect(next.daily.lastCompletedDay).toBe(1);
    expect(next.daily.contracts).toHaveLength(3);
  });

  it('порог ступеней считается от сессий текущего реактора', () => {
    expect(sessionTaps(player())).toBeCloseTo(1560, 5);
    const at = (taps: number) => player({ daily: { ...createDailyState(0, 0), taps } });
    expect(dailyYield(at(3119))).toBe(1);
    expect(dailyYield(at(3120))).toBe(0.5);
    expect(dailyYield(at(4679))).toBe(0.5);
    expect(dailyYield(at(4680))).toBe(0.25);
  });

  it('цели контрактов зависят от бура', () => {
    const c0 = createDailyState(0, 0);
    expect(c0.contracts.map((c) => c.target)).toEqual([500, 100, 300]);
    const c2 = createDailyState(0, 2);
    expect(c2.contracts.map((c) => c.target)).toEqual([2000, 250, 300]);
    const c4 = createDailyState(0, 4);
    expect(c4.contracts.map((c) => c.target)).toEqual([4000, 450, 300]);
    expect(quotaLevel(player({ drill: 4 }))).toBe(5);
  });
});

describe('ежедневные контракты', () => {
  it('невыполненный и повторно забранный контракт отклоняются', () => {
    expect(claimDailyContract(player(), 'mine')).toBeNull();
    const done = player({ daily: { ...createDailyState(0, 0), mined: 500 } });
    expect(contractProgress(done, done.daily.contracts[0])).toBe(500);
    const claimed = claimDailyContract(done, 'mine')!;
    expect(claimed.energy).toBe(300 + 150);
    expect(claimDailyContract(claimed, 'mine')).toBeNull();
  });

  it('приказ или сдача 300 руды закрывают третий контракт', () => {
    const byDeposit = player({ daily: { ...createDailyState(0, 0), deposited: 300 } });
    expect(claimDailyContract(byDeposit, 'deposit')).not.toBeNull();
    const byCommand = player({ daily: { ...createDailyState(0, 0), commandsClaimed: 1 } });
    expect(claimDailyContract(byCommand, 'deposit')).not.toBeNull();
  });

  it('все три контракта дают бонус, серию и редкую награду', () => {
    const state = player({ drill: 1, daily: { ...createDailyState(0, 1), mined: 1200, processed: 200, deposited: 300 } });
    const a = claimDailyContract(state, 'mine')!;
    const b = claimDailyContract(a, 'process')!;
    expect(b.stock[oreKey(2, 'rare')]).toBe(15);
    const c = claimDailyContract(b, 'deposit')!;
    expect(c.energy).toBe(state.energy + 150 + DAILY_ALL_ENERGY);
    expect(c.contribution).toBe(10);
    expect(c.daily.streak).toBe(1);
    expect(c.daily.lastCompletedDay).toBe(0);
  });

  it('пропуск дня сбрасывает серию, 7-й день даёт усиленную награду', () => {
    const base = player({ daily: { ...createDailyState(0, 0), day: 5, lastCompletedDay: 4, streak: 2 } });
    const missed = claimAll({ ...base, daily: { ...base.daily, day: 6 } });
    expect(missed.daily.streak).toBe(1);
    const sixth = claimAll(player({ daily: { ...createDailyState(0, 0), day: 6, lastCompletedDay: 5, streak: 6 } }));
    expect(sixth.daily.streak).toBe(DAILY_STREAK_DAYS);
    expect(sixth.contribution).toBe(10 + 30);
  });
});

function claimAll(state: PlayerState): PlayerState {
  const withCounters: PlayerState = { ...state, daily: { ...state.daily, mined: 4000, processed: 500, deposited: 300 } };
  return claimDailyContract(claimDailyContract(claimDailyContract(withCounters, 'mine')!, 'process')!, 'deposit')!;
}
