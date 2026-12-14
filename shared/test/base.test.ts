import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/rng';
import {
  accrueEnergy,
  applyAutoTaps,
  contributionFor,
  energyCapacity,
  receiveDrill,
  sendOre,
  setAutoTap,
  upgradeCost,
  upgradeStructure
} from '../src/sim/base';
import { createPlayerState, oreKey, storageCapacity, storageUsed } from '../src/sim/mining';
import type { PlayerState } from '../src/types';

function player(now = 0): PlayerState {
  return createPlayerState('p1', 'Тест', 'crystal', now);
}

describe('энергия', () => {
  it('копится по выработке и не выше ёмкости', () => {
    const state = accrueEnergy(player(0), 10_000);
    expect(state.energy).toBe(10);
    expect(energyCapacity(state)).toBe(100);
    const capped = accrueEnergy(state, 1_000_000);
    expect(capped.energy).toBe(100);
  });

  it('энергия выше ёмкости не сгорает', () => {
    const state = accrueEnergy({ ...player(0), energy: 350 }, 10_000);
    expect(state.energy).toBe(350);
  });
});

describe('прокачка сооружений', () => {
  it('уровень 2 стоит 100 чёрной руды +1', () => {
    const cost = upgradeCost(player(), 'storage');
    expect(cost).toEqual({ level: 1, color: 'black', amount: 100 });
  });

  it('без руды прокачка не проходит', () => {
    expect(upgradeStructure(player(), 'storage')).toBeNull();
  });

  it('списывает руду и поднимает уровень', () => {
    const state = { ...player(), stock: { [oreKey(1, 'black')]: 120 } };
    const next = upgradeStructure(state, 'storage');
    expect(next?.structures.storage).toBe(2);
    expect(next?.stock[oreKey(1, 'black')]).toBe(20);
    expect(storageCapacity(next!)).toBe(1000);
  });

  it('пятого уровня не бывает', () => {
    const state = { ...player(), structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 } };
    expect(upgradeCost(state, 'storage')).toBeNull();
  });
});

describe('телепорт', () => {
  it('отправка списывает руду младшего уровня и энергию, начисляет вклад', () => {
    const state: PlayerState = {
      ...player(0),
      stock: { [oreKey(1, 'red')]: 60, [oreKey(2, 'blue')]: 60 },
      energy: 500,
      energyAt: 0
    };
    const next = sendOre(state, 100, 0)!;
    expect(next.stock[oreKey(1, 'red')]).toBe(0);
    expect(next.stock[oreKey(2, 'blue')]).toBe(20);
    expect(next.energy).toBe(300);
    expect(next.deposited).toBe(100);
    expect(next.contribution).toBe(contributionFor(100));
  });

  it('больше лимита одной передачи отправить нельзя', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 400 }, energy: 5000, energyAt: 0 };
    const next = sendOre(state, 400, 0)!;
    expect(next.deposited).toBe(100);
  });

  it('без энергии отправка не проходит', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 10, energyAt: 0 };
    expect(sendOre(state, 50, 0)).toBeNull();
  });

  it('нечисловое количество не отправляется', () => {
    const state: PlayerState = { ...player(0), stock: { [oreKey(1, 'red')]: 50 }, energy: 500, energyAt: 0 };
    expect(sendOre(state, Number.NaN, 0)).toBeNull();
    expect(sendOre(state, Number.POSITIVE_INFINITY, 0)).toBeNull();
  });

  it('приём бура стоит 100 энергии за первый уровень', () => {
    const state: PlayerState = { ...player(0), pendingDrill: 1, energy: 150, energyAt: 0 };
    const next = receiveDrill(state, 0)!;
    expect(next.drill).toBe(1);
    expect(next.pendingDrill).toBe(0);
    expect(next.energy).toBe(50);
  });

  it('бур нельзя принять без энергии и без ожидающего бура', () => {
    expect(receiveDrill({ ...player(0), pendingDrill: 1, energy: 10 }, 0)).toBeNull();
    expect(receiveDrill({ ...player(0), energy: 500 }, 0)).toBeNull();
  });
});

describe('авто-тап', () => {
  it('выключенный тумблер не добывает', () => {
    const state = { ...player(0), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(setAutoTap(state, false), 10_000, mulberry32(1));
    expect(result.taps).toBe(0);
  });

  it('тратит энергию и добывает руду', () => {
    const state = { ...player(0), energy: 100, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(20);
    // За 10 с установка выработала 10 энергии, авто-тап потратил 20: 100 + 10 − 20 = 90.
    expect(result.state.energy).toBe(90);
    // Базовая руда — ровно одна единица за тап; редкая руда падает сверху отдельным ключом `L:rare`.
    const base = Object.entries(result.state.stock)
      .filter(([key]) => !key.endsWith(':rare'))
      .reduce((sum, [, n]) => sum + n, 0);
    expect(base).toBe(20);
  });

  it('останавливается на полном хранилище', () => {
    const state = { ...player(0), energy: 100, stock: { [oreKey(1, 'red')]: 495 }, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBeLessThanOrEqual(5);
  });

  it('быстрее выработки — ограничено энергией', () => {
    const state = { ...player(0), energy: 0, enhancers: [{ id: 'e1', type: 'flow' as const, level: 5, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    expect(result.taps).toBe(10);
  });

  it('офлайн: до 2 часов, дальше потолок', () => {
    const state = {
      ...player(0),
      structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 },
      enhancers: [{ id: 'e1', type: 'flow' as const, level: 1, slot: 0 }]
    };
    const twoHours = applyAutoTaps(state, 2 * 3600 * 1000, mulberry32(1));
    const threeHours = applyAutoTaps(state, 3 * 3600 * 1000, mulberry32(1));
    expect(twoHours.taps).toBe(7200);
    expect(threeHours.taps).toBe(7200);
    expect(twoHours.state.energy).toBe(0);
    expect(storageUsed(twoHours.state)).toBeLessThanOrEqual(storageCapacity(twoHours.state));
  });

  it('энергия выше ёмкости переживает авто-тап', () => {
    const state = { ...player(0), energy: 350, enhancers: [{ id: 'e1', type: 'flow' as const, level: 2, slot: 0 }] };
    const result = applyAutoTaps(state, 10_000, mulberry32(1));
    // 20 тапов по 1 энергии, выработка 10 за интервал, ёмкость 100: 350 − 20 = 330, накопление сверх ёмкости не добавляется.
    expect(result.state.energy).toBe(330);
  });
});
