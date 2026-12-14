import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import {
  applyTap,
  createPlayerState,
  isQuotaComplete,
  levelChance,
  oreKey,
  quotaProgress,
  rollTap,
  storageCapacity,
  storageUsed,
  syncPendingDrill,
  tapPower
} from '../src/sim/mining';
import type { OreLevel, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

describe('каскад уровней', () => {
  it('без бура выпадает только руда +1', () => {
    const state = player();
    expect(levelChance(state, 1)).toBe(1);
    expect(levelChance(state, 2)).toBe(0);
    const rng = mulberry32(7);
    for (let i = 0; i < 500; i++) expect(rollTap(state, rng).base.level).toBe(1);
  });

  it('бур 1 открывает руду +2 с шансом 25%', () => {
    const state = { ...player(), drill: 1 };
    expect(levelChance(state, 2)).toBeCloseTo(0.25, 5);
    const rng = mulberry32(42);
    let hits = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) if (rollTap(state, rng).base.level === 2) hits++;
    expect(hits / total).toBeGreaterThan(0.23);
    expect(hits / total).toBeLessThan(0.27);
  });

  it('бур 2 даёт +15% к руде +2 и открывает +3', () => {
    const state = { ...player(), drill: 2 };
    expect(levelChance(state, 2)).toBeCloseTo(0.4, 5);
    expect(levelChance(state, 3)).toBeCloseTo(0.1, 5);
    expect(levelChance(state, 4)).toBe(0);
  });
});

describe('добыча', () => {
  it('сила тапа без усилителей равна 1', () => {
    expect(tapPower(player())).toBe(1);
  });

  it('тап добавляет руду в добытое и в хранилище', () => {
    const rng = mulberry32(1);
    const state = applyTap(player(), rollTap(player(), rng));
    const total = Object.values(state.stock).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(state.mined).toEqual(state.stock);
  });

  it('при полном хранилище тап не даёт руды', () => {
    const full: PlayerState = { ...player(), stock: { '1:red': storageCapacity(player()) } };
    const rng = mulberry32(1);
    const after = applyTap(full, rollTap(full, rng));
    expect(after).toBe(full);
    expect(storageUsed(after)).toBe(storageCapacity(full));
  });

  it('редкая руда выпадает примерно в 10% тапов и не заменяет базовую', () => {
    const state = player();
    const rng = mulberry32(99);
    let rare = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) {
      const result = rollTap(state, rng);
      expect(result.base.color).not.toBe('rare');
      if (result.rare) rare++;
    }
    expect(rare / total).toBeGreaterThan(0.085);
    expect(rare / total).toBeLessThan(0.115);
  });
});

describe('квота', () => {
  it('показывает прогресс по пяти видам', () => {
    const state = { ...player(), mined: { '1:red': 40, '1:rare': 3 } };
    const progress = quotaProgress(state, 1);
    expect(progress).toHaveLength(5);
    expect(progress.find((p) => p.color === 'red')).toEqual({ color: 'red', have: 40, need: 100 });
    expect(progress.find((p) => p.color === 'rare')).toEqual({ color: 'rare', have: 3, need: 50 });
  });

  it('выполненная квота ставит бур в ожидание приёма', () => {
    const mined: Record<string, number> = {};
    for (const color of ['red', 'blue', 'green', 'black'] as const) mined[oreKey(1, color)] = 100;
    mined[oreKey(1, 'rare')] = 50;
    const state = { ...player(), mined };
    expect(isQuotaComplete(state, 1)).toBe(true);
    expect(syncPendingDrill(state).pendingDrill).toBe(1);
    expect(isQuotaComplete(state, 2 as OreLevel)).toBe(false);
  });
});
