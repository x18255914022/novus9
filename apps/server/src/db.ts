import Database from 'better-sqlite3';

export type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      platform_uid TEXT NOT NULL,
      name TEXT NOT NULL,
      faction TEXT NOT NULL,
      drill INTEGER NOT NULL DEFAULT 0,
      pending_drill INTEGER NOT NULL DEFAULT 0,
      energy REAL NOT NULL DEFAULT 0,
      energy_at INTEGER NOT NULL,
      auto_tap_at INTEGER NOT NULL,
      last_command_at INTEGER NOT NULL,
      auto_tap INTEGER NOT NULL DEFAULT 1,
      contribution INTEGER NOT NULL DEFAULT 0,
      processed INTEGER NOT NULL DEFAULT 0,
      deposited INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      UNIQUE (platform, platform_uid)
    );
    CREATE TABLE IF NOT EXISTS ore (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      level INTEGER NOT NULL,
      color TEXT NOT NULL,
      mined INTEGER NOT NULL DEFAULT 0,
      stock INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, level, color)
    );
    CREATE TABLE IF NOT EXISTS structures (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      structure TEXT NOT NULL,
      level INTEGER NOT NULL,
      PRIMARY KEY (player_id, structure)
    );
    CREATE TABLE IF NOT EXISTS enhancers (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      level INTEGER NOT NULL,
      slot INTEGER
    );
    CREATE TABLE IF NOT EXISTS commands (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      color TEXT,
      ore_level INTEGER,
      target INTEGER NOT NULL,
      progress INTEGER NOT NULL,
      reward_contribution INTEGER NOT NULL,
      reward_energy INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      accepted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS weapons (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      weapon_id TEXT NOT NULL,
      PRIMARY KEY (player_id, weapon_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS factions (
      id TEXT PRIMARY KEY,
      pot INTEGER NOT NULL DEFAULT 0,
      season_score INTEGER NOT NULL DEFAULT 0,
      drill5_count INTEGER NOT NULL DEFAULT 0,
      score_reached_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS season (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      ended_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS chipwars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ran_at INTEGER NOT NULL
    );
  `);
  const insertFaction = db.prepare('INSERT OR IGNORE INTO factions (id) VALUES (?)');
  for (const faction of ['crystal', 'vortex', 'shadow']) insertFaction.run(faction);
  return db;
}
