import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from '../src/persistence/db/client';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL не задан: накатывать миграции некуда');
  process.exit(1);
}

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
const client = await createDb(url, { poolSize: 1 });
try {
  await migrate(client.db, { migrationsFolder });
  console.log(`миграции применены: ${migrationsFolder}`);
} catch (error) {
  console.error('миграции не применены:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.close();
}
