import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import { createDb } from '../../src/persistence/db/client';
import { hasTestDatabase, TEST_DATABASE_URL, withTestDb, type TestDb } from '../helpers/pg';

describe.skipIf(!hasTestDatabase)('схема PostgreSQL', () => {
  let testDb!: TestDb;
  beforeAll(async () => {
    testDb = await withTestDb();
  });
  afterAll(async () => {
    await testDb.close();
  });

  it('накатывает миграции и создаёт все таблицы', async () => {
    const res = await testDb.pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    expect(res.rows.map((row) => row.table_name)).toEqual([
      'chipwars',
      'factions',
      'microseason_gains',
      'microseasons',
      'players',
      'rate_buckets',
      'season',
      'sessions'
    ]);
  });

  it('создаёт индексы и ограничения', async () => {
    const indexes = await testDb.pool.query(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('players', 'sessions')"
    );
    const names = indexes.rows.map((row) => row.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        'idx_players_faction_drill',
        'idx_players_last_active',
        'idx_sessions_player',
        'idx_sessions_created'
      ])
    );
    const constraints = await testDb.pool.query(
      "SELECT conname, contype FROM pg_constraint WHERE conrelid IN ('players'::regclass, 'sessions'::regclass, 'season'::regclass)"
    );
    const constraintNames = constraints.rows.map((row) => row.conname);
    expect(constraintNames).toContain('players_platform_uid_unique');
    expect(constraintNames).toContain('season_single_row');
    expect(constraints.rows.some((row) => row.contype === 'f')).toBe(true);
  });

  it('сидирует три фракции', async () => {
    const res = await testDb.pool.query('SELECT id, pot, season_score, drill5_count, score_reached_at FROM factions ORDER BY id');
    expect(res.rows.map((row) => row.id)).toEqual(['crystal', 'shadow', 'vortex']);
    for (const row of res.rows) {
      expect(Number(row.pot)).toBe(0);
      expect(Number(row.season_score)).toBe(0);
      expect(Number(row.drill5_count)).toBe(0);
      expect(Number(row.score_reached_at)).toBe(0);
    }
  });

  it('повторный накат миграций идемпотентен', async () => {
    const before = await testDb.pool.query('SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations');
    await testDb.migrate();
    await testDb.migrate();
    const after = await testDb.pool.query('SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations');
    expect(after.rows[0].count).toBe(before.rows[0].count);
    expect(before.rows[0].count).toBeGreaterThanOrEqual(2);
    const factions = await testDb.pool.query('SELECT count(*)::int AS count FROM factions');
    expect(factions.rows[0].count).toBe(3);
  });

  it('season допускает только единственную строку id = 1', async () => {
    await testDb.pool.query("INSERT INTO season (id, state, created_at) VALUES (1, 'pending', 0)");
    await expect(
      testDb.pool.query("INSERT INTO season (id, state, created_at) VALUES (2, 'pending', 0)")
    ).rejects.toThrow();
    await testDb.pool.query('DELETE FROM season');
  });

  it('createDb проходит SELECT 1 и закрывается без висящих соединений', async () => {
    const name = `novus_conn_${randomBytes(4).toString('hex')}`;
    const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(TEST_DATABASE_URL);
    url.pathname = `/${name}`;
    try {
      const client = await createDb(url.toString(), { poolSize: 2 });
      const res = await client.pool.query('SELECT 1 AS ok');
      expect(res.rows[0].ok).toBe(1);
      await client.close();
      let active = -1;
      for (let i = 0; i < 20; i++) {
        const stats = await admin.query(
          'SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
          [name]
        );
        active = stats.rows[0].count as number;
        if (active === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(active).toBe(0);
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.end();
    }
  });

  it('createDb без URL бросает понятную ошибку', async () => {
    await expect(createDb('')).rejects.toThrow('DATABASE_URL');
  });
});
