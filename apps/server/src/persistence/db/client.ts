import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

/** Транзакционный исполнитель drizzle: тот же API запросов, что и у Database. */
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Общий тип для запросов вне и внутри транзакции. */
export type DbExecutor = Database | DbTransaction;

export interface DbClient {
  db: Database;
  pool: pg.Pool;
  close(): Promise<void>;
}

export interface CreateDbOptions {
  /** Максимум соединений в pg.Pool (по умолчанию 15). */
  poolSize?: number;
  /** Таймаут установления соединения, мс (по умолчанию 5000). */
  connectionTimeoutMs?: number;
}

/**
 * Фабрика клиента PostgreSQL: pg.Pool + drizzle. При старте проверяет соединение
 * (SELECT 1) и при ошибке закрывает пул, чтобы не оставлять висящих соединений.
 */
export async function createDb(url: string, options: CreateDbOptions = {}): Promise<DbClient> {
  if (!url) throw new Error('DATABASE_URL не задан');
  const pool = new pg.Pool({
    connectionString: url,
    max: options.poolSize ?? 15,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 5000,
    idleTimeoutMillis: 30_000
  });
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
  const db = drizzle(pool, { schema });
  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    }
  };
}
