import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPlayerState, generateContracts, type PlayerState } from '@novus/shared';
import {
  CorruptedPlayerStateError,
  isUuid,
  normalizePlayerState,
  playerFromRow
} from '../../src/persistence/mapping';
import { stateToProjections } from '../../src/persistence/projections';

describe('маппер состояния', () => {
  it('распознаёт UUID', () => {
    expect(isUuid(randomUUID())).toBe(true);
    expect(isUuid('00000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('p1')).toBe(false);
    expect(isUuid('')).toBe(false);
    expect(isUuid('00000000-0000-4000-8000-00000000000g')).toBe(false);
  });

  it('нормализует полное состояние без потерь', () => {
    const id = randomUUID();
    const base = createPlayerState(id, 'Игрок', 'crystal', 1234);
    const state: PlayerState = {
      ...base,
      drill: 2,
      pendingDrill: 1,
      mined: { '1:red': 150, '2:rare': 7 },
      stock: { '1:red': 50 },
      energy: 42.5,
      energyAt: 2000,
      autoTapAt: 3000,
      lastCommandAt: 4000,
      structures: { storage: 2, reactor: 3, comm: 1, teleport: 4 },
      processor: { auto: 3, smelt: 2 },
      buildReadyAt: { storage: 5000, 'processor-auto': 7000 },
      drillReadyAt: 6000,
      autoProcess: { level: 2, color: 'red' },
      autoProcessAt: 8000,
      daily: {
        day: 1,
        taps: 2,
        mined: 3,
        processed: 4,
        deposited: 5,
        commandsClaimed: 1,
        contracts: generateContracts(2),
        streak: 1,
        lastCompletedDay: 0
      },
      radar: 2,
      enhancers: [{ id: 'e1', type: 'might', level: 2, slot: 0 }],
      commands: [
        {
          id: 'c1',
          kind: 'mine',
          color: 'red',
          oreLevel: 1,
          target: 100,
          progress: 20,
          rewardContribution: 5,
          rewardEnergy: 100,
          expiresAt: 5000,
          accepted: true
        }
      ],
      contribution: 17,
      processed: 30,
      deposited: 200,
      weapons: ['crystal-cutter'],
      autoTap: false,
      autoScan: false,
      veins: [
        { spot: 1, tapsLeft: 4, maxTaps: 9 },
        { spot: 3, tapsLeft: 12, maxTaps: 40, big: true },
        { spot: 4, tapsLeft: 5, maxTaps: 6, color: 'green' }
      ],
      megaVein: { id: 'm1', spot: 2, spawnAt: 10, expiresAt: 20, tapsLeft: 3, maxTaps: 5, hp: 4, maxHp: 5 }
    };
    const round = normalizePlayerState(JSON.parse(JSON.stringify(state)), {
      id: state.id,
      name: state.name,
      faction: state.faction,
      drill: state.drill
    });
    expect(round).toEqual(state);
  });

  it('не-объект в состоянии даёт понятную ошибку с id игрока', () => {
    for (const raw of [null, 'строка', 123, []]) {
      expect(() => normalizePlayerState(raw, { id: 'p1', name: 'Тест', faction: 'crystal' })).toThrow(CorruptedPlayerStateError);
      expect(() => normalizePlayerState(raw, { id: 'p1', name: 'Тест', faction: 'crystal' })).toThrow(/p1/);
    }
  });

  it('битые дневные контракты и авто-переработка не роняют чтение', () => {
    const id = randomUUID();
    const broken = '{broken';
    const cases = [{ daily: { contracts: broken }, autoProcess: broken, drill: 2 }, { daily: { contracts: {} }, autoProcess: { mode: 'nope' }, drill: 2 }];
    for (const raw of cases) {
      const loaded = normalizePlayerState(raw, { id, name: 'Тест', faction: 'crystal' });
      expect(loaded.daily.contracts).toEqual(generateContracts(2));
      expect(loaded.autoProcess).toBeNull();
    }
    const withChoice = normalizePlayerState(
      { drill: 1, autoProcess: { level: 2, color: 'red' } },
      { id, name: 'Тест', faction: 'crystal' }
    );
    expect(withChoice.autoProcess).toEqual({ level: 2, color: 'red' });
    const withMode = normalizePlayerState({ autoProcess: { mode: 'auto' } }, { id, name: 'Тест', faction: 'crystal' });
    expect(withMode.autoProcess).toEqual({ mode: 'auto' });
    const badLevel = normalizePlayerState({ autoProcess: { level: 9, color: 'red' } }, { id, name: 'Тест', faction: 'crystal' });
    expect(badLevel.autoProcess).toBeNull();
  });

  it('заменяет отсутствующие и неверные поля значениями по умолчанию', () => {
    const loaded = normalizePlayerState(
      { name: 'Новое имя', structures: { storage: 7, reactor: 'x' }, weapons: ['a', 5, null], radar: 'bad' },
      { id: 'p1', name: 'Старое', faction: 'shadow', drill: 3 }
    );
    expect(loaded.id).toBe('p1');
    expect(loaded.name).toBe('Новое имя');
    expect(loaded.faction).toBe('shadow');
    expect(loaded.drill).toBe(3);
    expect(loaded.structures).toEqual({ storage: 7, reactor: 1, comm: 1, teleport: 1 });
    expect(loaded.weapons).toEqual(['a']);
    expect(loaded.radar).toBe(1);
  });

  it('playerFromRow собирает StoredPlayer из строки с фолбэком id/имени/фракции/бура', () => {
    const row = {
      id: randomUUID(),
      platform: 'dev',
      platformUid: 'uid-1',
      name: 'Имя из строки',
      faction: 'shadow',
      state: { energy: 42, structures: { storage: 3 } },
      version: 3,
      createdAt: 123,
      drill: 4
    };
    const stored = playerFromRow(row);
    expect(stored.id).toBe(row.id);
    expect(stored.platform).toBe('dev');
    expect(stored.platformUid).toBe('uid-1');
    expect(stored.name).toBe('Имя из строки');
    expect(stored.faction).toBe('shadow');
    expect(stored.version).toBe(3);
    expect(stored.createdAt).toBe(123);
    expect(stored.state.energy).toBe(42);
    expect(stored.state.structures.storage).toBe(3);
    expect(stored.state.drill).toBe(4);
    expect(stored.state.name).toBe('Имя из строки');
    expect(stored.state.daily.contracts).toEqual(generateContracts(4));
  });
});

describe('проекции игрока', () => {
  it('считает плоские колонки и карты по уровням без нулевых уровней', () => {
    const base = createPlayerState(randomUUID(), 'Игрок', 'vortex', 0);
    const state: PlayerState = {
      ...base,
      drill: 3,
      pendingDrill: 1,
      radar: 2,
      processor: { auto: 4, smelt: 3 },
      structures: { storage: 5, reactor: 2, comm: 4, teleport: 3 },
      energyAt: 777,
      mined: { '1:red': 10, '1:blue': 5, '1:rare': 4, '2:green': 7 },
      stock: { '1:red': 3, '1:rare': 2, '3:black': 9 },
      processed: 11,
      deposited: 12,
      contribution: 13,
      daily: {
        day: 2,
        taps: 5,
        mined: 6,
        processed: 7,
        deposited: 8,
        commandsClaimed: 9,
        contracts: [],
        streak: 4,
        lastCompletedDay: 1
      },
      enhancers: [
        { id: 'e1', type: 'might', level: 2, slot: null },
        { id: 'e2', type: 'flow', level: 3, slot: 0 }
      ],
      weapons: ['vortex-blade']
    };
    const projections = stateToProjections(state);
    expect(projections).toEqual({
      lastActiveAt: 777,
      drill: 3,
      pendingDrill: 1,
      radar: 2,
      processorAuto: 4,
      processorSmelt: 3,
      storage: 5,
      reactor: 2,
      comm: 4,
      teleport: 3,
      contribution: 13,
      processed: 11,
      deposited: 12,
      totalMined: 26,
      totalStock: 14,
      rareMined: 4,
      minedByLevel: { '1': 19, '2': 7 },
      stockByLevel: { '1': 5, '3': 9 },
      dailyStreak: 4,
      dailyDay: 2,
      dailyTaps: 5,
      dailyMined: 6,
      dailyProcessed: 7,
      dailyDeposited: 8,
      dailyCommands: 9,
      enhancerCount: 2,
      enhancerPower: 5,
      weapons: ['vortex-blade']
    });
    projections.weapons.push('другое');
    expect(state.weapons).toEqual(['vortex-blade']);
  });
});
