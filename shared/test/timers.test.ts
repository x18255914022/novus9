import { describe, expect, it } from 'vitest';
import { DRILL_BUILD_MS, STRUCTURE_BUILD_MS, oreKey } from '../src';
import { createPlayerState } from '../src/sim/state';
import { buildLevel, canAffordUpgrade, completeTimers, isBuilding, startBuild, startDrillInstall, upgradeCostFor } from '../src/sim/timers';
import type { PlayerState } from '../src/types';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', 0), ...overrides };
}

describe('цены и таймеры строек', () => {
  it('лестница цен и второстепенный цвет по кругу', () => {
    expect(upgradeCostFor(player(), 'comm')).toEqual({ main: { level: 1, color: 'green', amount: 100 } });
    const lvl2 = player({ structures: { storage: 1, reactor: 1, comm: 2, teleport: 1 } });
    expect(upgradeCostFor(lvl2, 'comm')).toEqual({
      main: { level: 2, color: 'green', amount: 200 },
      secondary: { level: 1, color: 'black', amount: 50 }
    });
    expect(upgradeCostFor(player(), 'processor-auto')).toEqual({ main: { level: 1, color: 'rare', amount: 100 } });
    expect(upgradeCostFor(player(), 'processor-smelt')).toEqual({ main: { level: 1, color: 'rare', amount: 100 } });
  });

  it('переплавка упирается в 4 уровень, авто-ветка — в 5', () => {
    const maxed = player({ processor: { auto: 5, smelt: 4 } });
    expect(upgradeCostFor(maxed, 'processor-auto')).toBeNull();
    expect(upgradeCostFor(maxed, 'processor-smelt')).toBeNull();
  });

  it('апгрейд списывает обе руды и запускает таймер; повторный запуск запрещён', () => {
    const state = player({
      structures: { storage: 1, reactor: 1, comm: 2, teleport: 1 },
      stock: { [oreKey(2, 'green')]: 250, [oreKey(1, 'black')]: 60 }
    });
    expect(canAffordUpgrade(state, 'comm')).toBe(true);
    const started = startBuild(state, 'comm', 1000)!;
    expect(started.stock[oreKey(2, 'green')]).toBe(50);
    expect(started.stock[oreKey(1, 'black')]).toBe(10);
    expect(started.structures.comm).toBe(2);
    expect(started.buildReadyAt.comm).toBe(1000 + STRUCTURE_BUILD_MS[3]);
    expect(isBuilding(started, 'comm')).toBe(true);
    expect(startBuild(started, 'comm', 1000)).toBeNull();
  });

  it('стройка завершается только по достижении срока', () => {
    const state = player({ stock: { [oreKey(1, 'black')]: 100 } });
    const started = startBuild(state, 'storage', 0)!;
    expect(completeTimers(started, STRUCTURE_BUILD_MS[2] - 1).structures.storage).toBe(1);
    const done = completeTimers(started, STRUCTURE_BUILD_MS[2]);
    expect(done.structures.storage).toBe(2);
    expect(done.buildReadyAt.storage).toBeUndefined();
  });

  it('ветки станции качаются независимо', () => {
    const state = player({ stock: { [oreKey(1, 'rare')]: 100 } });
    const started = startBuild(state, 'processor-auto', 0)!;
    expect(started.processor).toEqual({ auto: 1, smelt: 1 });
    const done = completeTimers(started, STRUCTURE_BUILD_MS[2]);
    expect(done.processor).toEqual({ auto: 2, smelt: 1 });
    expect(buildLevel(done, 'processor-auto')).toBe(2);
  });
});

describe('установка бура', () => {
  it('списывает энергию и ставит таймер, бур растёт по завершении', () => {
    const state = player({ pendingDrill: 2, energy: 500 });
    const started = startDrillInstall(state, 0)!;
    expect(started.energy).toBe(300);
    expect(started.drill).toBe(0);
    expect(started.drillReadyAt).toBe(DRILL_BUILD_MS[2]);
    expect(startDrillInstall(started, 0)).toBeNull();
    expect(completeTimers(started, DRILL_BUILD_MS[2] - 1).drill).toBe(0);
    expect(completeTimers(started, DRILL_BUILD_MS[2]).drill).toBe(2);
  });

  it('без ожидающего бура или энергии — null', () => {
    expect(startDrillInstall(player({ pendingDrill: 0, energy: 1000 }), 0)).toBeNull();
    expect(startDrillInstall(player({ pendingDrill: 1, energy: 50 }), 0)).toBeNull();
  });
});
