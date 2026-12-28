import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb, type Database, type DbClient } from '../../src/persistence/db/client';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';
export const hasTestDatabase = TEST_DATABASE_URL.length > 0;
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

export interface TestDb {
  name: string;
  url: string;
  db: Database;
  pool: pg.Pool;
  client: DbClient;
  /** Очищает все таблицы и сбрасывает фракции/сезон к исходному состоянию. */
  reset(): Promise<void>;
  /** Повторный программный накат миграций (проверка идемпотентности). */
  migrate(): Promise<void>;
  /** Закрывает пул и удаляет временную базу. Идемпотентно. */
  close(): Promise<void>;
}

function urlForDatabase(base: string, dbName: string): string {
  const url = new URL(base);
  url.pathname = `/${dbName}`;
  return url.toString();
}

/**
 * Создаёт отдельную временную базу на сервере TEST_DATABASE_URL, накатывает миграции
 * из apps/server/drizzle и возвращает адаптер с очисткой. В конце close() удаляет базу
 * (WITH FORCE), поэтому тесты не зависят от порядка запуска и не засоряют сервер.
 */
export async function withTestDb(): Promise<TestDb> {
  if (!hasTestDatabase) throw new Error('TEST_DATABASE_URL не задан');
  const name = `novus_t_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await admin.end().catch(() => {});
    throw error;
  }
  const url = urlForDatabase(TEST_DATABASE_URL, name);
  let client: DbClient | null = null;
  try {
    client = await createDb(url, { poolSize: 5 });
    const db = client.db;
    const pool = client.pool;
    const runMigrations = async () => {
      await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    };
    await runMigrations();
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await client?.close().catch(() => {});
      try {
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } finally {
        await admin.end().catch(() => {});
      }
    };
    // При ошибке инициализации базу надо удалить, чтобы не оставлять мусор на сервере.
    const reset = async () => {
      await pool.query(
        'TRUNCATE TABLE sessions, players, chipwars, microseasons, microseason_gains, rate_buckets RESTART IDENTITY CASCADE'
      );
      await pool.query('UPDATE factions SET pot = 0, season_score = 0, drill5_count = 0, score_reached_at = 0');
      await pool.query('DELETE FROM season');
    };
    return { name, url, db, pool, client, reset, migrate: runMigrations, close };
  } catch (error) {
    await client?.close().catch(() => {});
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end().catch(() => {});
    throw error;
  }
}
