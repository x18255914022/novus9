import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import { equipEnhancer, mergeEnhancers, processChance, processOre, slotCount, unequipEnhancer } from '../src/sim/enhancers';
import { createPlayerState, oreKey, tapPower } from '../src/sim/mining';
import type { Enhancer, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

function withStock(units: number): PlayerState {
  return { ...player(), stock: { [oreKey(1, 'red')]: units } };
}

describe('переработка', () => {
  it('шанс растёт с уровнем руды', () => {
    expect(processChance(1, 'red')).toBeCloseTo(0.14, 5);
    expect(processChance(5, 'red')).toBeCloseTo(0.22, 5);
    expect(processChance(3, 'rare')).toBeCloseTo(0.3, 5);
  });

  it('без 10 единиц руды попытка не проходит', () => {
    const result = processOre(withStock(9), 1, 'red', mulberry32(1), () => 'e1');
    expect(result.enhancer).toBeNull();
    expect(result.state.stock[oreKey(1, 'red')]).toBe(9);
  });

  it('списывает 10 единиц и иногда даёт усилитель цвета руды', () => {
    let made = 0;
    const rng = mulberry32(5);
    let state = withStock(1000);
    for (let i = 0; i < 50; i++) {
      const result = processOre(state, 1, 'red', rng, () => `e${i}`);
      state = result.state;
      if (result.enhancer) {
        made++;
        expect(result.enhancer.type).toBe('might');
        expect(result.enhancer.level).toBe(1);
      }
    }
    expect(state.stock[oreKey(1, 'red')]).toBe(500);
    expect(state.processed).toBe(500);
    expect(made).toBeGreaterThan(2);
    expect(made).toBeLessThan(14);
  });

  it('редкая руда даёт усилитель 2 уровня', () => {
    const state: PlayerState = { ...player(), stock: { [oreKey(2, 'rare')]: 1000 } };
    let found: Enhancer | null = null;
    const rng = mulberry32(3);
    for (let i = 0; i < 100 && !found; i++) found = processOre(state, 2, 'rare', rng, () => `r${i}`).enhancer;
    expect(found?.level).toBe(2);
  });
});

describe('слияние и слоты', () => {
  const two: Enhancer[] = [
    { id: 'a', type: 'might', level: 1, slot: null },
    { id: 'b', type: 'might', level: 1, slot: null },
    { id: 'c', type: 'flow', level: 1, slot: null }
  ];

  it('два одинаковых сливаются в уровень выше', () => {
    const next = mergeEnhancers({ ...player(), enhancers: two }, 'a', 'b')!;
    expect(next.enhancers).toHaveLength(2);
    expect(next.enhancers.find((e) => e.id === 'b')?.level).toBe(2);
  });

  it('разные типы и уровни не сливаются', () => {
    expect(mergeEnhancers({ ...player(), enhancers: two }, 'a', 'c')).toBeNull();
  });

  it('пятый уровень не сливается дальше', () => {
    const maxed: Enhancer[] = [
      { id: 'a', type: 'might', level: 5, slot: null },
      { id: 'b', type: 'might', level: 5, slot: null }
    ];
    expect(mergeEnhancers({ ...player(), enhancers: maxed }, 'a', 'b')).toBeNull();
  });

  it('слоты открываются по уровню бура', () => {
    expect(slotCount(player())).toBe(1);
    expect(slotCount({ ...player(), drill: 3 })).toBe(2);
    expect(slotCount({ ...player(), drill: 5 })).toBe(3);
  });

  it('надетый усилитель влияет на силу тапа, снятый — нет', () => {
    const state: PlayerState = { ...player(), drill: 1, enhancers: [{ id: 'a', type: 'might', level: 2, slot: null }] };
    expect(tapPower(state)).toBe(1);
    const equipped = equipEnhancer(state, 0, 'a')!;
    expect(tapPower(equipped)).toBe(3);
    expect(unequipEnhancer(equipped, 'a')!.enhancers[0].slot).toBeNull();
  });

  it('в закрытый слот поставить нельзя', () => {
    const state: PlayerState = { ...player(), drill: 1, enhancers: [{ id: 'a', type: 'might', level: 1, slot: null }] };
    expect(equipEnhancer(state, 1, 'a')).toBeNull();
  });
});
