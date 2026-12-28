import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { isMemoryDbPath } from './memory-db';

export type Db = Database.Database;

/**
 * База дашборда: зеркало игроков, дневные срезы и служебное состояние.
 * Схема создаётся при первом открытии, миграций нет: состав таблиц стабилен.
 */
export function openDb(path: string): Db {
  // URI-формы базы в памяти драйвер не понимает: «file::memory:» открылся бы как имя
  // файла, а на Windows такое имя запрещено — приводим их к «:memory:».
  const file = isMemoryDbPath(path) ? ':memory:' : path;
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS mirror_players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      faction TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_active_at INTEGER NOT NULL,
      drill INTEGER NOT NULL,
      pending_drill INTEGER NOT NULL,
      radar INTEGER NOT NULL,
      processor_auto INTEGER NOT NULL,
      processor_smelt INTEGER NOT NULL,
      storage INTEGER NOT NULL,
      reactor INTEGER NOT NULL,
      comm INTEGER NOT NULL,
      teleport INTEGER NOT NULL,
      total_mined REAL NOT NULL,
      total_stock REAL NOT NULL,
      rare_mined REAL NOT NULL,
      mined_by_level TEXT NOT NULL,
      stock_by_level TEXT NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      daily_streak INTEGER NOT NULL,
      daily_day INTEGER NOT NULL,
      daily_taps REAL NOT NULL,
      daily_mined REAL NOT NULL,
      daily_processed REAL NOT NULL,
      daily_deposited REAL NOT NULL,
      daily_commands INTEGER NOT NULL,
      enhancer_count INTEGER NOT NULL,
      enhancer_power INTEGER NOT NULL,
      weapons TEXT NOT NULL,
      logins_30d INTEGER NOT NULL,
      synced_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mirror_faction ON mirror_players (faction);
    CREATE INDEX IF NOT EXISTS idx_mirror_active ON mirror_players (last_active_at);
    CREATE TABLE IF NOT EXISTS player_daily (
      player_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      drill INTEGER NOT NULL,
      total_mined REAL NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      active INTEGER NOT NULL,
      baseline INTEGER NOT NULL DEFAULT 0,
      last_active_at INTEGER NOT NULL,
      PRIMARY KEY (player_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_player_daily_day ON player_daily (day);
    CREATE TABLE IF NOT EXISTS daily_faction (
      day INTEGER NOT NULL,
      faction TEXT NOT NULL,
      players INTEGER NOT NULL,
      active INTEGER NOT NULL,
      mined REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      pot INTEGER NOT NULL,
      season_score INTEGER NOT NULL,
      drill5 INTEGER NOT NULL,
      PRIMARY KEY (day, faction)
    );
    CREATE TABLE IF NOT EXISTS daily_overview (
      day INTEGER PRIMARY KEY,
      players_total INTEGER NOT NULL,
      active_1d INTEGER NOT NULL,
      active_7d INTEGER NOT NULL,
      new_players INTEGER NOT NULL,
      mined REAL NOT NULL,
      processed REAL NOT NULL,
      deposited REAL NOT NULL,
      contribution REAL NOT NULL,
      taps REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS game_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      synced_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sync_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  return db;
}
