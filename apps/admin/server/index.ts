import { createAdminApp } from './app';
import { configFromEnv } from './config';
import { openDb } from './db';
import { runSync } from './ingest';
import { invalidateMetricsCache } from './metrics';
import { createUpstream } from './upstream';

const config = configFromEnv(process.env);
const db = openDb(config.dbPath);
const upstream = createUpstream(config);
const app = createAdminApp({ config, db, upstream, now: () => Date.now() });

if (!config.adminPassword) {
  console.warn('ADMIN_PASSWORD не задан: дашборд закрыт, все маршруты отвечают 503');
}
if (!config.adminToken) {
  console.warn('ADMIN_API_TOKEN не задан: игровой сервер не отдаст данные дашборду (503 на /api/admin/*)');
}

/** Ошибка цикла синхронизации не должна валить процесс: пишем в лог и ждём следующего тика. */
function logSyncFailure(error: unknown): void {
  console.error('Цикл синхронизации не удался:', error);
}

async function syncOnce(): Promise<void> {
  try {
    await runSync(db, upstream, Date.now());
  } finally {
    // Зеркало изменилось — метрики считаются заново.
    invalidateMetricsCache();
  }
}

const server = app.listen(config.port, () => {
  console.log(`novus admin on :${config.port}`);
});

server.on('error', (error: Error) => {
  console.error(`Не удалось занять порт ${config.port}: ${error.message}`);
  process.exit(1);
});

void syncOnce().catch(logSyncFailure);
setInterval(() => {
  void syncOnce().catch(logSyncFailure);
}, config.syncIntervalMs);
