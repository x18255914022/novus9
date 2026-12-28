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
      radar INTEGER NOT NULL DEFAULT 1,
      auto_scan INTEGER NOT NULL DEFAULT 1,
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
    CREATE TABLE IF NOT EXISTS mega_veins (
      player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      spot INTEGER NOT NULL,
      spawn_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      taps_left INTEGER NOT NULL,
      max_taps INTEGER NOT NULL,
      hp INTEGER NOT NULL,
      max_hp INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS veins (
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      spot INTEGER NOT NULL,
      taps_left INTEGER NOT NULL,
      max_taps INTEGER NOT NULL,
      big INTEGER NOT NULL DEFAULT 0,
      color TEXT,
      PRIMARY KEY (player_id, spot)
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
    CREATE TABLE IF NOT EXISTS microseasons (
      idx INTEGER PRIMARY KEY,
      started_at INTEGER NOT NULL,
      closed_at INTEGER,
      winner TEXT
    );
    CREATE TABLE IF NOT EXISTS microseason_gains (
      idx INTEGER NOT NULL,
      faction TEXT NOT NULL,
      gain INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (idx, faction)
    );
    -- Индексы для checkFinal/refreshDrill5 и очистки сессий в createSession.
    CREATE INDEX IF NOT EXISTS idx_players_faction_drill ON players (faction, drill);
    CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON sessions (created_at);
    CREATE INDEX IF NOT EXISTS idx_players_energy_at ON players (energy_at);
    CREATE INDEX IF NOT EXISTS idx_enhancers_player_id ON enhancers (player_id);
  `);
  // Миграции баз, созданных до новых механик: колонки добавляются, если их ещё нет.
  const veinColumns = db.pragma('table_info(veins)') as { name: string }[];
  if (!veinColumns.some((column) => column.name === 'big')) {
    db.exec('ALTER TABLE veins ADD COLUMN big INTEGER NOT NULL DEFAULT 0');
  }
  if (!veinColumns.some((column) => column.name === 'color')) {
    db.exec('ALTER TABLE veins ADD COLUMN color TEXT');
  }
  const playerColumns = db.pragma('table_info(players)') as { name: string }[];
  if (!playerColumns.some((column) => column.name === 'radar')) {
    db.exec('ALTER TABLE players ADD COLUMN radar INTEGER NOT NULL DEFAULT 1');
  }
  if (!playerColumns.some((column) => column.name === 'auto_scan')) {
    db.exec('ALTER TABLE players ADD COLUMN auto_scan INTEGER NOT NULL DEFAULT 1');
  }
  const structureColumns = db.pragma('table_info(structures)') as { name: string }[];
  if (!structureColumns.some((column) => column.name === 'ready_at')) {
    db.exec('ALTER TABLE structures ADD COLUMN ready_at INTEGER NOT NULL DEFAULT 0');
  }
  const addPlayerColumn = (name: string, ddl: string) => {
    if (!playerColumns.some((column) => column.name === name)) db.exec(`ALTER TABLE players ADD COLUMN ${ddl}`);
  };
  addPlayerColumn('drill_ready_at', 'drill_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('processor_auto', 'processor_auto INTEGER NOT NULL DEFAULT 1');
  addPlayerColumn('processor_smelt', 'processor_smelt INTEGER NOT NULL DEFAULT 1');
  addPlayerColumn('processor_auto_ready_at', 'processor_auto_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('processor_smelt_ready_at', 'processor_smelt_ready_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('auto_process', 'auto_process TEXT');
  addPlayerColumn('auto_process_at', 'auto_process_at INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_day', 'daily_day INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_taps', 'daily_taps REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_mined', 'daily_mined REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_processed', 'daily_processed REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_deposited', 'daily_deposited REAL NOT NULL DEFAULT 0');
  addPlayerColumn('daily_commands_claimed', 'daily_commands_claimed INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_streak', 'daily_streak INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_last_completed', 'daily_last_completed INTEGER NOT NULL DEFAULT 0');
  addPlayerColumn('daily_contracts', 'daily_contracts TEXT');
  // Старый уровень processor переносится в авто-ветку, сама строка из structures удаляется.
  const legacyProcessors = db.prepare("SELECT player_id, level FROM structures WHERE structure = 'processor'").all() as { player_id: string; level: number }[];
  const setLegacy = db.prepare('UPDATE players SET processor_auto = ? WHERE id = ?');
  for (const row of legacyProcessors) setLegacy.run(Math.max(1, Math.min(5, row.level)), row.player_id);
  db.prepare("DELETE FROM structures WHERE structure = 'processor'").run();
  const insertFaction = db.prepare('INSERT OR IGNORE INTO factions (id) VALUES (?)');
  for (const faction of ['crystal', 'vortex', 'shadow']) insertFaction.run(faction);
  return db;
}
