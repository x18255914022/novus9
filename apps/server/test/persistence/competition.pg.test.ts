import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPlayerState } from '@novus/shared';
import { nextChipWarAt } from '../../src/chipwar';
import { createCompetitionService } from '../../src/game/competition-service';
import { factions, players, season as seasonTable } from '../../src/persistence/db/schema';
import { createDrizzleCompetitionStore } from '../../src/persistence/drizzle-competition-store';
import { createDrizzlePlayerStore } from '../../src/persistence/drizzle-player-store';
import { createDrizzleSessionStore } from '../../src/persistence/drizzle-session-store';
import { hashSessionToken } from '../../src/persistence/session-store';
import { hasTestDatabase, withTestDb, type TestDb } from '../helpers/pg';

describe.skipIf(!hasTestDatabase)('CompetitionStore (Postgres)', () => {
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

  it('два параллельных runChipWar в одном окне: одна запись и один перенос котла', async () => {
    const service = createCompetitionService(createDrizzleCompetitionStore(testDb.db));
    const startedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    await service.start(startedAt);
    await testDb.db.update(factions).set({ pot: 500 }).where(eq(factions.id, 'crystal'));
    const first = nextChipWarAt(startedAt);
    const [a, b] = await Promise.all([service.runChipWar(first), service.runChipWar(first)]);
    expect([a.ran, b.ran].filter(Boolean)).toHaveLength(1);
    const chipRows = await testDb.pool.query('SELECT ran_at FROM chipwars');
    expect(chipRows.rows).toHaveLength(1);
    expect(Number(chipRows.rows[0].ran_at)).toBe(first);
    const factionRows = await testDb.db.select().from(factions);
    const crystal = factionRows.find((row) => row.id === 'crystal')!;
    expect(Number(crystal.seasonScore)).toBe(500);
    expect(Number(crystal.pot)).toBe(0);
    const seasonRows = await testDb.db.select().from(seasonTable).where(eq(seasonTable.id, 1));
    expect(seasonRows[0].state).toBe('active');
    expect(Number(seasonRows[0].startedAt)).toBe(first);
    const gains = await testDb.pool.query('SELECT faction, gain FROM microseason_gains');
    const totalGain = gains.rows.reduce((sum, row) => sum + Number(row.gain), 0);
    expect(totalGain).toBe(500);
  });

  it('закрывающая субботняя ЧВ закрывает микросезон и выбирает победителя', async () => {
    const service = createCompetitionService(createDrizzleCompetitionStore(testDb.db));
    const startedAt = Date.UTC(2026, 0, 3, 12, 0, 0); // суббота
    await service.start(startedAt);
    await testDb.db.update(factions).set({ pot: 50 }).where(eq(factions.id, 'crystal'));
    const scheduled = nextChipWarAt(startedAt);
    const result = await service.runChipWar(scheduled);
    expect(result.ran).toBe(true);
    expect(result.microSeason).toMatchObject({ winner: 'crystal', closedAt: scheduled });
    const closed = await testDb.pool.query('SELECT idx, closed_at, winner FROM microseasons WHERE closed_at IS NOT NULL');
    expect(closed.rows).toHaveLength(1);
    expect(closed.rows[0].winner).toBe('crystal');
    expect(Number(closed.rows[0].closed_at)).toBe(scheduled);
    const gains = await testDb.pool.query('SELECT idx, faction, gain FROM microseason_gains');
    expect(gains.rows).toHaveLength(1);
    expect(gains.rows[0].faction).toBe('crystal');
    expect(Number(gains.rows[0].gain)).toBe(50);
  });

  it('snapshot читает проекции из players, сортирует по активности и считает logins30d', async () => {
    const playerStore = createDrizzlePlayerStore(testDb.db);
    const sessionStore = createDrizzleSessionStore(testDb.db);
    const store = createDrizzleCompetitionStore(testDb.db);
    const now = Date.UTC(2026, 0, 15, 12);
    const p1 = randomUUID();
    const p2 = randomUUID();
    await playerStore.create(
      {
        id: p1,
        platform: 'dev',
        platformUid: 'u1',
        name: 'Игрок 1',
        faction: 'crystal',
        state: {
          ...createPlayerState(p1, 'Игрок 1', 'crystal', 0),
          drill: 2,
          energyAt: now - 1000,
          mined: { '1:red': 10 },
          contribution: 5
        }
      },
      now - 5000
    );
    await playerStore.create(
      {
        id: p2,
        platform: 'dev',
        platformUid: 'u2',
        name: 'Игрок 2',
        faction: 'vortex',
        state: { ...createPlayerState(p2, 'Игрок 2', 'vortex', 0), drill: 1, energyAt: now - 2000 }
      },
      now - 5000
    );
    await sessionStore.create(p1, hashSessionToken('r1'), now - 1000);
    await sessionStore.create(p1, hashSessionToken('r2'), now - 2000);
    await sessionStore.create(p1, hashSessionToken('old'), now - 31 * 24 * 3600 * 1000);
    const result = await store.snapshot({ until: now, limit: 10, offset: 0, now });
    expect(result.total).toBe(2);
    expect(result.players.map((row) => row.id)).toEqual([p1, p2]);
    expect(result.players[0].logins30d).toBe(2);
    expect(result.players[0].totalMined).toBe(10);
    expect(result.players[0].contribution).toBe(5);
    expect(result.players[1].logins30d).toBe(0);
    const filtered = await store.snapshot({ since: now - 1500, until: now, limit: 10, offset: 0, now });
    expect(filtered.total).toBe(1);
    expect(filtered.players.map((row) => row.id)).toEqual([p1]);
  });
});
