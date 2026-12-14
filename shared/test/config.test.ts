import { describe, expect, it } from 'vitest';
import {
  COMM_INTERVAL_MIN,
  COMM_SLOTS,
  PLACE_MULTIPLIER,
  QUOTA,
  REACTOR_CAPACITY,
  REACTOR_GEN,
  STORAGE_CAPACITY,
  STRUCTURE_COST,
  TELEPORT_ENERGY_PER_UNIT,
  TELEPORT_MAX_SEND,
  WEAPONS
} from '../src/config';

describe('config', () => {
  it('таблицы сооружений покрывают уровни 1..5', () => {
    for (const table of [STORAGE_CAPACITY, REACTOR_GEN, REACTOR_CAPACITY, COMM_SLOTS, COMM_INTERVAL_MIN, TELEPORT_MAX_SEND, TELEPORT_ENERGY_PER_UNIT]) {
      expect(table).toHaveLength(6);
      expect(table[0]).toBe(0);
    }
  });

  it('стоимость прокачки 100/150/200/250', () => {
    expect(STRUCTURE_COST).toEqual([0, 100, 150, 200, 250]);
  });

  it('квота одного уровня равна 450', () => {
    expect(Object.values(QUOTA).reduce((sum, n) => sum + n, 0)).toBe(450);
  });

  it('множители мест: 1.5, 1.2, 1.0', () => {
    expect(PLACE_MULTIPLIER).toEqual([1.5, 1.2, 1.0]);
  });

  it('у каждой фракции три предмета оружия', () => {
    for (const faction of ['crystal', 'vortex', 'shadow'] as const) {
      expect(WEAPONS.filter((w) => w.faction === faction)).toHaveLength(3);
    }
  });
});
