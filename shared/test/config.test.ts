import { describe, expect, it } from 'vitest';
import {
  COLORED_VEIN_CHANCE,
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  DAILY_CONTRACT_TARGETS,
  DRILL_BUILD_MS,
  MAX_BUILD_LEVEL,
  PLACE_MULTIPLIER,
  QUOTA_BY_LEVEL,
  REACTOR_CAPACITY,
  REACTOR_GEN_PER_HOUR,
  STORAGE_CAPACITY,
  STRUCTURE_BUILD_MS,
  STRUCTURE_SECONDARY_COLOR,
  STRUCTURE_UPGRADE_COSTS,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  WEAPONS,
  quotaFor
} from '../src/config';

describe('config', () => {
  it('таблицы сооружений покрывают уровни 1..5', () => {
    for (const table of [STORAGE_CAPACITY, REACTOR_CAPACITY, REACTOR_GEN_PER_HOUR, COMM_SLOTS, COMM_INTERVAL_MIN, TELEPORT_MAX_SEND, TELEPORT_ENERGY_PER_UNIT]) {
      expect(table).toHaveLength(6);
      expect(table[0]).toBe(0);
    }
  });

  it('квоты по уровням: 450 / 1125 / 2700 / 6300 / 11250', () => {
    const totals = ([1, 2, 3, 4, 5] as const).map((level) => Object.values(QUOTA_BY_LEVEL[level]).reduce((s, n) => s + n, 0));
    expect(totals).toEqual([450, 1125, 2700, 6300, 11250]);
    expect(quotaFor(2, 'red')).toBe(250);
    expect(quotaFor(5, 'red')).toBe(2500);
    expect(quotaFor(5, 'rare')).toBe(1250);
  });

  it('лестница цен зданий: 100 → 200+50 → 400+100 → 600+200', () => {
    expect(STRUCTURE_UPGRADE_COSTS).toEqual([
      { main: 100, secondary: 0 }, { main: 200, secondary: 50 },
      { main: 400, secondary: 100 }, { main: 600, secondary: 200 }
    ]);
    expect(STRUCTURE_SECONDARY_COLOR).toEqual({
      storage: 'red', reactor: 'green', comm: 'black', teleport: 'blue',
      'processor-auto': 'red', 'processor-smelt': 'red'
    });
    expect(MAX_BUILD_LEVEL['processor-auto']).toBe(5);
    expect(MAX_BUILD_LEVEL['processor-smelt']).toBe(4);
  });

  it('таймеры строек и бура', () => {
    expect(STRUCTURE_BUILD_MS).toEqual({ 2: 15 * 60_000, 3: 3_600_000, 4: 4 * 3_600_000, 5: 12 * 3_600_000 });
    expect(DRILL_BUILD_MS).toEqual([0, 15 * 60_000, 2 * 3_600_000, 8 * 3_600_000, 24 * 3_600_000, 36 * 3_600_000]);
  });

  it('множители мест и оружие не изменились', () => {
    expect(PLACE_MULTIPLIER).toEqual([1.5, 1.2, 1.0]);
    for (const faction of ['crystal', 'vortex', 'shadow'] as const) {
      expect(WEAPONS.filter((w) => w.faction === faction)).toHaveLength(3);
    }
    expect(DAILY_CONTRACT_TARGETS.mine).toHaveLength(5);
  });

  it('шанс цветной жилы — 12%', () => {
    expect(COLORED_VEIN_CHANCE).toBe(0.12);
  });
});
