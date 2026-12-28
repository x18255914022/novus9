import { describe, expect, it } from 'vitest';
import { DRILL_LEVEL_BONUS, ENHANCER_RESONANCE_PER_LEVEL } from '../src/config';
import { mulberry32 } from '../src/rng';
import {
  applyTap,
  applyTapCredited,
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

  it('резонанс повышает шанс следующего уровня относительно базового', () => {
    const base = { ...player(), drill: 2 };
    const resonating: PlayerState = {
      ...base,
      enhancers: [{ id: 'r', type: 'resonance', level: 2, slot: 0 }]
    };
    expect(levelChance(resonating, 3)).toBeCloseTo(0.1 * (1 + 2 * ENHANCER_RESONANCE_PER_LEVEL), 5);
    expect(levelChance(resonating, 2)).toBeCloseTo(0.4, 5);
    expect(ENHANCER_RESONANCE_PER_LEVEL).toBe(0.25);
  });

  it('на максимальном буре резонанс ускоряет верхний уровень', () => {
    const maxed: PlayerState = { ...player(), drill: 5 };
    expect(levelChance(maxed, 5)).toBeCloseTo(0.015 + DRILL_LEVEL_BONUS, 5);
    const resonating: PlayerState = {
      ...maxed,
      enhancers: [{ id: 'r', type: 'resonance', level: 2, slot: 0 }]
    };
    expect(levelChance(resonating, 5)).toBeCloseTo(
      (0.015 + DRILL_LEVEL_BONUS) * (1 + 2 * ENHANCER_RESONANCE_PER_LEVEL),
      5
    );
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

  it('редкая руда выпадает примерно в 12% тапов и не заменяет базовую', () => {
    const state = player();
    const rng = mulberry32(99);
    let rare = 0;
    const total = 20000;
    for (let i = 0; i < total; i++) {
      const result = rollTap(state, rng);
      expect(result.base.color).not.toBe('rare');
      if (result.rare) rare++;
    }
    expect(rare / total).toBeGreaterThan(0.105);
    expect(rare / total).toBeLessThan(0.135);
  });

  it('цветная жила даёт руду своего цвета и максимального доступного уровня', () => {
    const state = { ...player(), drill: 2 };
    // rng 0.99: редкой руды нет; уровень и цвет не бросаются, берутся из жилы.
    const result = rollTap(state, { next: () => 0.99 }, 'black');
    expect(result.base).toEqual({ level: 3, color: 'black', amount: 1 });
    expect(result.rare).toBeNull();
    // На максимальном буре уровень не уходит выше пятого.
    const top = rollTap({ ...player(), drill: 5 }, { next: () => 0.99 }, 'red');
    expect(top.base.level).toBe(5);
    expect(top.base.color).toBe('red');
  });
});

describe('начисленная добыча', () => {
  it('при полном хранилище тап не начисляет ничего', () => {
    const full: PlayerState = { ...player(), stock: { '1:red': storageCapacity(player()) } };
    const applied = applyTapCredited(full, rollTap(full, mulberry32(1)));
    expect(applied.drops).toEqual([]);
    expect(applied.state).toBe(full);
  });

  it('в частично заполненное хранилище приходит только то, что поместилось', () => {
    const capacity = storageCapacity(player());
    const state: PlayerState = { ...player(), stock: { '1:red': capacity - 1 } };
    const applied = applyTapCredited(state, { base: { level: 1, color: 'red', amount: 5 }, rare: null });
    expect(applied.drops).toEqual([{ level: 1, color: 'red', amount: 1 }]);
    expect(storageUsed(applied.state)).toBe(capacity);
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

  it('квоты растут с уровнем руды', () => {
    const state = { ...player(), mined: { '2:red': 400, '2:rare': 200 } };
    const progress = quotaProgress(state, 2);
    expect(progress.find((p) => p.color === 'red')).toEqual({ color: 'red', have: 250, need: 250 });
    expect(progress.find((p) => p.color === 'rare')).toEqual({ color: 'rare', have: 125, need: 125 });
    expect(isQuotaComplete(state, 2)).toBe(false);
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
describe('недельный календарь добычи', () => {
  const monday = Date.UTC(2026, 11, 21, 12);
  const thursday = Date.UTC(2026, 11, 24, 12);
  const friday = Date.UTC(2026, 11, 25, 12);
  const sunday = Date.UTC(2026, 11, 27, 12);

  it('цветной день удваивает руду своего цвета и не трогает редкую', () => {
    const state = player();
    const red = rollTap(state, { next: () => 0.99 }, 'red', 1, thursday);
    expect(red.base).toEqual({ level: 1, color: 'red', amount: 2 });
    expect(red.rare).toBeNull();
    expect(rollTap(state, { next: () => 0.99 }, 'blue', 1, thursday).base.amount).toBe(1);
    expect(rollTap(state, { next: () => 0.99 }, 'black', 1, monday).base.amount).toBe(2);
    // Без now недельные множители не применяются.
    expect(rollTap(state, { next: () => 0.99 }, 'red').base.amount).toBe(1);
  });

  it('пятница умножает шанс редкой руды на 1.5 до дневного лимита', () => {
    const state = player();
    const rng = { next: () => 0.15 }; // 15%: выше 12%, но ниже 18%
    expect(rollTap(state, rng, null, 1, thursday).rare).toBeNull();
    expect(rollTap(state, rng, null, 1, friday).rare).not.toBeNull();
    // После 2-й сессии лимит 0.5: 18% × 0.5 = 9%; бросок 8.5% проходит только в пятницу.
    const half = { next: () => 0.085 };
    expect(rollTap(state, half, null, 0.5, thursday).rare).toBeNull();
    expect(rollTap(state, half, null, 0.5, friday).rare).not.toBeNull();
  });

  it('воскресенье даёт +25% ко всем базовым цветам, шанс редкой не меняет', () => {
    const state = player();
    expect(rollTap(state, { next: () => 0.99 }, 'red', 1, sunday).base.amount).toBe(1.25);
    expect(rollTap(state, { next: () => 0.99 }, 'blue', 1, sunday).base.amount).toBe(1.25);
    expect(rollTap(state, { next: () => 0.15 }, null, 1, sunday).rare).toBeNull();
  });
});
