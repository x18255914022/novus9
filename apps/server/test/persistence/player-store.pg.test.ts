import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPlayerState, oreKey, type FactionId, type PlayerState } from '@novus/shared';
import { factions, players } from '../../src/persistence/db/schema';
import { createDrizzlePlayerStore } from '../../src/persistence/drizzle-player-store';
import { stateToProjections } from '../../src/persistence/projections';
import { runPlayerStoreContract } from './player-store.contract';
import { hasTestDatabase, withTestDb, type TestDb } from '../helpers/pg';

describe.skipIf(!hasTestDatabase)('PlayerStore (Postgres)', () => {
  let testDb!: TestDb;
  beforeAll(async () => {
    testDb = await withTestDb();
  });
  afterAll(async () => {
    await testDb.close();
  });
  beforeEach(async () => {
    await testDb.reset();
  });

  async function potOf(faction: FactionId): Promise<number> {
    const rows = await testDb.db.select().from(factions).where(eq(factions.id, faction));
    return Number(rows[0]?.pot ?? 0);
  }

  runPlayerStoreContract('Postgres/Drizzle', () => ({
    store: createDrizzlePlayerStore(testDb.db),
    readPot: potOf,
    newState: (id, faction = 'crystal', at = 0) => createPlayerState(id, 'Тест', faction, at)
  }));

  it('пишет проекции в колонки players и обновляет их при update', async () => {
    const store = createDrizzlePlayerStore(testDb.db);
    const id = randomUUID();
    const base = createPlayerState(id, 'Игрок', 'vortex', 0);
    const state: PlayerState = {
      ...base,
      drill: 2,
      pendingDrill: 1,
      radar: 2,
      processor: { auto: 3, smelt: 2 },
      structures: { storage: 4, reactor: 2, comm: 3, teleport: 2 },
      energyAt: 900,
      mined: { [oreKey(1, 'red')]: 10, [oreKey(1, 'rare')]: 5, [oreKey(2, 'blue')]: 7 },
      stock: { [oreKey(1, 'red')]: 3 },
      processed: 4,
      deposited: 9,
      contribution: 12,
      daily: {
        day: 1,
        taps: 2,
        mined: 3,
        processed: 4,
        deposited: 5,
        commandsClaimed: 1,
        contracts: [],
        streak: 1,
        lastCompletedDay: 0
      },
      enhancers: [
        { id: 'e1', type: 'might', level: 2, slot: null },
        { id: 'e2', type: 'flow', level: 1, slot: 0 }
      ],
      weapons: ['vortex-blade']
    };
    await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: state.name, faction: 'vortex', state }, 500);
    const rows = await testDb.db.select().from(players).where(eq(players.id, id));
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.state).toEqual(state);
    expect(row.version).toBe(1);
    expect(Number(row.createdAt)).toBe(500);
    expect(Number(row.updatedAt)).toBe(500);
    const rowRecord = row as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(stateToProjections(state))) {
      expect(rowRecord[key], key).toEqual(value);
    }
    const updated = await store.update(id, (current) => ({
      state: { ...current.state, contribution: 99, energyAt: 1500 },
      data: undefined
    }));
    expect(updated!.player.contribution).toBe(99);
    const after = (await testDb.db.select().from(players).where(eq(players.id, id)))[0];
    expect(Number(after.contribution)).toBe(99);
    expect(Number(after.lastActiveAt)).toBe(1500);
    expect(after.version).toBe(2);
    expect(Number(after.updatedAt)).toBeGreaterThanOrEqual(500);
  });

  it('несуществующий или невалидный id не пишет и возвращает null', async () => {
    const store = createDrizzlePlayerStore(testDb.db);
    let called = false;
    const missing = randomUUID();
    expect(await store.read(missing)).toBeNull();
    expect(
      await store.update('p1', (current) => {
        called = true;
        return { state: current.state, data: 1 };
      })
    ).toBeNull();
    expect(
      await store.update(missing, (current) => {
        called = true;
        return { state: current.state, data: 1 };
      })
    ).toBeNull();
    expect(called).toBe(false);
  });

  it('конкурентные update одного игрока сериализуются и не теряют изменения', async () => {
    const store = createDrizzlePlayerStore(testDb.db);
    const id = randomUUID();
    const base = createPlayerState(id, 'Игрок', 'crystal', 0);
    await store.create({ id, platform: 'dev', platformUid: 'uid-c', name: base.name, faction: 'crystal', state: base }, 0);
    const [a, b] = await Promise.all([
      store.update(id, (current) => ({
        state: {
          ...current.state,
          contribution: current.state.contribution + 1,
          weapons: [...current.state.weapons, 'w1']
        },
        data: 'a'
      })),
      store.update(id, (current) => ({
        state: {
          ...current.state,
          contribution: current.state.contribution + 1,
          weapons: [...current.state.weapons, 'w2']
        },
        data: 'b'
      }))
    ]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    const stored = (await store.read(id))!;
    expect(stored.state.contribution).toBe(2);
    expect([...stored.state.weapons].sort()).toEqual(['w1', 'w2']);
    expect(stored.version).toBe(3);
  });

  it('ошибка в potDelta откатывает запись игрока: обе записи в одной транзакции', async () => {
    const store = createDrizzlePlayerStore(testDb.db);
    const id = randomUUID();
    const base = createPlayerState(id, 'Игрок', 'crystal', 0);
    await store.create({ id, platform: 'dev', platformUid: 'uid-r', name: base.name, faction: 'crystal', state: base }, 0);
    await testDb.pool.query(`
      CREATE OR REPLACE FUNCTION novus_fail_faction_update() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'faction update failed';
      END;
      $$ LANGUAGE plpgsql
    `);
    await testDb.pool.query(
      'CREATE TRIGGER novus_fail_faction_update BEFORE UPDATE ON factions FOR EACH ROW EXECUTE FUNCTION novus_fail_faction_update()'
    );
    try {
      await expect(
        store.update(id, (current) => ({
          state: { ...current.state, contribution: 99 },
          data: null,
          potDelta: { faction: 'crystal', units: 10 }
        }))
      ).rejects.toThrow();
    } finally {
      await testDb.pool.query('DROP TRIGGER IF EXISTS novus_fail_faction_update ON factions');
      await testDb.pool.query('DROP FUNCTION IF EXISTS novus_fail_faction_update()');
    }
    const stored = (await store.read(id))!;
    expect(stored.state.contribution).toBe(0);
    expect(stored.version).toBe(1);
    expect(await potOf('crystal')).toBe(0);
  });
});
