import { basename, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAdminPort } from '../port.ts';
import { isMemoryDbPath } from './memory-db';

export interface AdminConfig {
  /** Порт дашборда. */
  port: number;
  /** Адрес игрового сервера без слеша на конце. */
  gameApiUrl: string;
  /** Токен доступа к /api/admin/* игрового сервера. */
  adminToken: string;
  /** Логин администратора для HTTP Basic. */
  adminUser: string;
  /** Пароль администратора. Пусто — дашборд закрыт (503). */
  adminPassword: string;
  /** Период опроса игрового API, мс. */
  syncIntervalMs: number;
  /** Файл базы-зеркала. */
  dbPath: string;
}

/** Каталог приложения дашборда: от него считаются путь по умолчанию и относительный ADMIN_DB_PATH. */
const APP_DIR = fileURLToPath(new URL('../', import.meta.url));

/**
 * Каталог приложения относительно корня репозитория — «apps/admin».
 * Путь из прежней документации начинается с него: такой путь ведёт в тот же файл,
 * а не в apps/admin/apps/admin.
 */
const APP_RELATIVE = `${basename(dirname(APP_DIR))}/${basename(APP_DIR)}`;

/** Файл базы по умолчанию — рядом с приложением, независимо от рабочего каталога. */
const DEFAULT_DB_PATH = fileURLToPath(new URL('../data/admin.sqlite', import.meta.url));

/**
 * Путь к базе-зеркалу дашборда: только ADMIN_DB_PATH.
 * DB_PATH — это база игры, дашборд её не читает вовсе: иначе он открыл бы игровую
 * базу и записал в неё свои таблицы.
 *
 * Относительный путь считается от каталога приложения, а не от рабочего каталога
 * процесса: `bun run --filter` запускает дашборд из каталога пакета, и путь из
 * документации иначе вёл бы в apps/admin/apps/admin/data.
 *
 * База в памяти («:memory:», «file::memory:…») — не путь: значение уходит в SQLite
 * как есть, путь из него не строится.
 */
function mirrorDbPath(env: NodeJS.ProcessEnv): string {
  const raw = env.ADMIN_DB_PATH?.trim();
  if (!raw) return DEFAULT_DB_PATH;
  // База в памяти: значение уходит в SQLite как есть, путь из него не строится.
  if (isMemoryDbPath(raw)) return raw;
  if (isAbsolute(raw)) return raw;
  const normalized = raw.split(/[\\/]+/).join('/');
  // Путь, начинающийся с каталога приложения («apps/admin/...»), ведёт в тот же файл:
  // префикс отбрасывается, остаток считается от каталога приложения.
  return resolve(APP_DIR, stripAppPrefix(normalized));
}

/**
 * Префикс каталога приложения срезается независимо от регистра: пути на Windows
 * регистронезависимы, и «Apps/Admin/…» должен вести в тот же файл, что «apps/admin/…».
 * Ровно «apps/admin» — сам каталог приложения: остаток пустой.
 */
function stripAppPrefix(normalized: string): string {
  const lower = normalized.toLowerCase();
  const app = APP_RELATIVE.toLowerCase();
  if (lower === app) return '';
  const prefix = `${app}/`;
  return lower.startsWith(prefix) ? normalized.slice(prefix.length) : normalized;
}

export function configFromEnv(env: NodeJS.ProcessEnv): AdminConfig {
  return {
    port: resolveAdminPort(env),
    gameApiUrl: (env.GAME_API_URL ?? 'http://localhost:3000').replace(/\/+$/, ''),
    adminToken: env.ADMIN_API_TOKEN ?? '',
    adminUser: env.ADMIN_USER ?? 'admin',
    adminPassword: env.ADMIN_PASSWORD ?? '',
    syncIntervalMs: Number(env.SYNC_INTERVAL_MS ?? 300_000),
    dbPath: mirrorDbPath(env)
  };
}
