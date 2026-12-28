import { describe, expect, it } from 'vitest';
import {
  ENHANCER_AUTOTAP_PER_LEVEL,
  ENHANCER_DESCRIPTIONS,
  ENHANCER_POWER_PER_LEVEL,
  ENHANCER_RARE_PER_LEVEL,
  ENHANCER_RESONANCE_PER_LEVEL
} from '../src/config';
import { mulberry32 } from '../src/rng';
import { equipEnhancer, mergeEnhancers, processChance, processOre, slotCount, unequipEnhancer } from '../src/sim/enhancers';
import { createPlayerState, oreKey, tapPower } from '../src/sim/mining';
import type { Enhancer, EnhancerType, PlayerState } from '../src/types';

function player(): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', 0);
}

function withStock(units: number): PlayerState {
  return { ...player(), stock: { [oreKey(1, 'red')]: units } };
}

describe('переработка', () => {
  it('шанс растёт с уровнем руды', () => {
    expect(processChance(1, 'red')).toBeCloseTo(0.17, 5);
    expect(processChance(5, 'red')).toBeCloseTo(0.25, 5);
    expect(processChance(3, 'rare')).toBeCloseTo(0.33, 5);
  });

  it('станция переработки повышает шанс усилителя', () => {
    expect(processChance(1, 'red', 3)).toBeCloseTo(0.23, 5);
    expect(processChance(3, 'rare', 5)).toBeCloseTo(0.45, 5);
  });

  it('уровень станции учитывается при попытке переработки', () => {
    const rng = { next: () => 0.18 };
    const base = withStock(10);
    expect(processOre(base, 1, 'red', rng, () => 'e1').enhancer).toBeNull();
    const upgraded = { ...base, processor: { ...base.processor, auto: 2 } };
    expect(processOre(upgraded, 1, 'red', rng, () => 'e2').enhancer?.type).toBe('might');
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
    expect(state.daily.processed).toBe(500);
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

  it('усилитель того же типа нельзя надеть во второй слот', () => {
    const state: PlayerState = {
      ...player(),
      drill: 3,
      enhancers: [
        { id: 'a', type: 'might', level: 1, slot: 0 },
        { id: 'b', type: 'might', level: 3, slot: null }
      ]
    };
    expect(equipEnhancer(state, 1, 'b')).toBeNull();
    // Замена в том же слоте разрешена: старый Might снимается.
    const replaced = equipEnhancer(state, 0, 'b')!;
    expect(replaced.enhancers.find((e) => e.id === 'b')?.slot).toBe(0);
    expect(replaced.enhancers.find((e) => e.id === 'a')?.slot).toBeNull();
  });
});
describe('описания усилителей', () => {
  it('у каждого типа есть описание', () => {
    for (const type of ['might', 'precision', 'flow', 'resonance'] as EnhancerType[]) {
      expect(ENHANCER_DESCRIPTIONS[type].length).toBeGreaterThan(10);
    }
  });

  it('описание совпадает с константами баланса', () => {
    expect(ENHANCER_DESCRIPTIONS.might).toContain(`+${ENHANCER_POWER_PER_LEVEL}`);
    expect(ENHANCER_DESCRIPTIONS.flow).toContain(`+${ENHANCER_AUTOTAP_PER_LEVEL}`);
    expect(ENHANCER_DESCRIPTIONS.precision).toContain(`${Math.round(ENHANCER_RARE_PER_LEVEL * 100)}%`);
    expect(ENHANCER_DESCRIPTIONS.resonance).toContain(`${Math.round(ENHANCER_RESONANCE_PER_LEVEL * 100)}%`);
  });
});
