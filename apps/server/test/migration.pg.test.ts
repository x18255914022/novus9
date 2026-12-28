import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPlayerState, generateContracts, oreKey, type PlayerState } from '@novus/shared';
import { save } from '../scripts/legacy/load-legacy-state';
import { migrateSqliteToPostgres } from '../scripts/migrate-sqlite-to-postgres';
import { chipwars, factions, microseasonGains, microseasons, players, season as seasonTable, sessions } from '../src/persistence/db/schema';
import { createDrizzlePlayerStore } from '../src/persistence/drizzle-player-store';
import { createDrizzleSessionStore } from '../src/persistence/drizzle-session-store';
import { stateToProjections } from '../src/persistence/projections';
import { hashSessionToken } from '../src/persistence/session-store';
import { hasTestDatabase, withTestDb, type TestDb } from './helpers/pg';

/** Схема старой SQLite-базы (итоговое состояние legacy openDb со всеми ALTER-колонками). */
const LEGACY_SCHEMA = `
  CREATE TABLE players (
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
    drill_ready_at INTEGER NOT NULL DEFAULT 0,
    processor_auto INTEGER NOT NULL DEFAULT 1,
    processor_smelt INTEGER NOT NULL DEFAULT 1,
    processor_auto_ready_at INTEGER NOT NULL DEFAULT 0,
    processor_smelt_ready_at INTEGER NOT NULL DEFAULT 0,
    auto_process TEXT,
    auto_process_at INTEGER NOT NULL DEFAULT 0,
    daily_day INTEGER NOT NULL DEFAULT 0,
    daily_taps REAL NOT NULL DEFAULT 0,
    daily_mined REAL NOT NULL DEFAULT 0,
    daily_processed REAL NOT NULL DEFAULT 0,
    daily_deposited REAL NOT NULL DEFAULT 0,
    daily_commands_claimed INTEGER NOT NULL DEFAULT 0,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    daily_last_completed INTEGER NOT NULL DEFAULT 0,
    daily_contracts TEXT,
    UNIQUE (platform, platform_uid)
  );
  CREATE TABLE ore (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    level INTEGER NOT NULL,
    color TEXT NOT NULL,
    mined INTEGER NOT NULL DEFAULT 0,
    stock INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, level, color)
  );
  CREATE TABLE structures (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    structure TEXT NOT NULL,
    level INTEGER NOT NULL,
    ready_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, structure)
  );
  CREATE TABLE enhancers (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    level INTEGER NOT NULL,
    slot INTEGER
  );
  CREATE TABLE commands (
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
  CREATE TABLE weapons (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    weapon_id TEXT NOT NULL,
    PRIMARY KEY (player_id, weapon_id)
  );
  CREATE TABLE mega_veins (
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
  CREATE TABLE veins (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    spot INTEGER NOT NULL,
    taps_left INTEGER NOT NULL,
    max_taps INTEGER NOT NULL,
    big INTEGER NOT NULL DEFAULT 0,
    color TEXT,
    PRIMARY KEY (player_id, spot)
  );
  CREATE TABLE sessions (
    token TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE factions (
    id TEXT PRIMARY KEY,
    pot INTEGER NOT NULL DEFAULT 0,
    season_score INTEGER NOT NULL DEFAULT 0,
    drill5_count INTEGER NOT NULL DEFAULT 0,
    score_reached_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE season (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    ended_at INTEGER
  );
  CREATE TABLE chipwars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ran_at INTEGER NOT NULL
  );
  CREATE TABLE microseasons (
    idx INTEGER PRIMARY KEY,
    started_at INTEGER NOT NULL,
    closed_at INTEGER,
    winner TEXT
  );
  CREATE TABLE microseason_gains (
    idx INTEGER NOT NULL,
    faction TEXT NOT NULL,
    gain INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (idx, faction)
  );
`;

interface LegacyFixture {
  p1: string;
  p2: string;
  p3: string;
  states: { p1: PlayerState; p2: PlayerState; p3: PlayerState };
}

function createLegacyFixture(path: string): LegacyFixture {
  const db = new Database(path);
  try {
    db.exec(LEGACY_SCHEMA);
    const p1 = randomUUID();
    const p2 = randomUUID();
    const p3 = randomUUID();

    const state1: PlayerState = {
      ...createPlayerState(p1, 'Аристарх', 'crystal', 1_000),
      drill: 2,
      pendingDrill: 1,
      energy: 42.5,
      energyAt: 1_500,
      autoTapAt: 1_600,
      lastCommandAt: 1_700,
      mined: { [oreKey(1, 'red')]: 150, [oreKey(1, 'rare')]: 7, [oreKey(2, 'blue')]: 20 },
      // legacy save пишет строку ore при mined>0, поэтому load возвращает ключи с нулевым stock
      stock: { [oreKey(1, 'red')]: 50, [oreKey(1, 'rare')]: 0, [oreKey(2, 'blue')]: 0 },
      structures: { storage: 2, reactor: 3, comm: 4, teleport: 2 },
      processor: { auto: 3, smelt: 2 },
      buildReadyAt: { storage: 1_800, 'processor-auto': 1_900 },
      drillReadyAt: 2_000,
      autoProcess: { level: 2, color: 'red' },
      autoProcessAt: 2_100,
      daily: {
        day: 5,
        taps: 12,
        mined: 30,
        processed: 9,
        deposited: 4,
        commandsClaimed: 2,
        contracts: generateContracts(2),
        streak: 3,
        lastCompletedDay: 4
      },
      radar: 2,
      enhancers: [
        { id: 'e1', type: 'might', level: 2, slot: 0 },
        { id: 'e2', type: 'flow', level: 1, slot: null }
      ],
      commands: [
        {
          id: 'c1',
          kind: 'mine',
          color: 'red',
          oreLevel: 1,
          target: 100,
          progress: 20,
          rewardContribution: 5,
          rewardEnergy: 100,
          expiresAt: 5_000,
          accepted: true
        }
      ],
      contribution: 17,
      processed: 30,
      deposited: 200,
      weapons: ['crystal-cutter'],
      autoTap: false,
      autoScan: false,
      veins: [
        { spot: 1, tapsLeft: 4, maxTaps: 9 },
        { spot: 3, tapsLeft: 12, maxTaps: 40, big: true },
        { spot: 4, tapsLeft: 5, maxTaps: 6, color: 'green' }
      ],
      megaVein: { id: 'm1', spot: 2, spawnAt: 10, expiresAt: 20, tapsLeft: 3, maxTaps: 5, hp: 4, maxHp: 5 }
    };

    const state2: PlayerState = {
      ...createPlayerState(p2, 'Борей', 'vortex', 2_000),
      drill: 5,
      pendingDrill: 2,
      energy: 10,
      energyAt: 2_500,
      mined: { [oreKey(5, 'black')]: 300 },
      stock: { [oreKey(5, 'black')]: 100 },
      contribution: 250,
      processed: 5,
      deposited: 7,
      weapons: ['vortex-blade'],
      enhancers: [{ id: 'e3', type: 'resonance', level: 3, slot: 0 }],
      buildReadyAt: { 'processor-smelt': 2_600 }
    };

    const state3: PlayerState = {
      ...createPlayerState(p3, 'Тень', 'shadow', 3_000),
      pendingDrill: 1,
      energy: 120,
      energyAt: 3_000,
      contribution: 3,
      mined: { [oreKey(1, 'green')]: 9 },
      stock: { [oreKey(1, 'green')]: 4 }
    };

    const insertPlayer = db.prepare(
      `INSERT INTO players (id, platform, platform_uid, name, faction, energy_at, auto_tap_at, last_command_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const rows: Array<[string, string, string, PlayerState, number]> = [
      [p1, 'tg', 'tg-1', state1, 1_000],
      [p2, 'vk', 'vk-1', state2, 2_000],
      [p3, 'dev', 'dev-1', state3, 3_000]
    ];
    for (const [id, platform, platformUid, state, createdAt] of rows) {
      insertPlayer.run(id, platform, platformUid, state.name, state.faction, state.energyAt, state.autoTapAt, state.lastCommandAt, createdAt);
      save(db, state);
    }

    const insertSession = db.prepare('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)');
    insertSession.run('legacy-token-1', p1, 1_500);
    insertSession.run('legacy-token-2', p2, 2_500);

    const insertFaction = db.prepare(
      'INSERT INTO factions (id, pot, season_score, drill5_count, score_reached_at) VALUES (?, ?, ?, ?, ?)'
    );
    insertFaction.run('crystal', 120, 480, 1, 2_000);
    insertFaction.run('vortex', 35, 210, 0, 0);
    // shadow намеренно отсутствует: миграция обязана досоздать три фракции.

    db.prepare('INSERT INTO season (id, state, created_at, started_at, ended_at) VALUES (1, ?, ?, ?, ?)').run(
      'active',
      1_000,
      2_000,
      null
    );

    const insertChipwar = db.prepare('INSERT INTO chipwars (id, ran_at) VALUES (?, ?)');
    insertChipwar.run(3, 2_000_000);
    insertChipwar.run(7, 2_604_000);

    const insertMicroseason = db.prepare('INSERT INTO microseasons (idx, started_at, closed_at, winner) VALUES (?, ?, ?, ?)');
    insertMicroseason.run(20, 100, 200, 'crystal');
    insertMicroseason.run(21, 300, null, null);

    const insertGain = db.prepare('INSERT INTO microseason_gains (idx, faction, gain) VALUES (?, ?, ?)');
    insertGain.run(20, 'crystal', 480);
    insertGain.run(20, 'vortex', 210);
    insertGain.run(21, 'crystal', 50);

    return { p1, p2, p3, states: { p1: state1, p2: state2, p3: state3 } };
  } finally {
    db.close();
  }
}

describe.skipIf(!hasTestDatabase)('миграция SQLite → PostgreSQL', () => {
  let testDb!: TestDb;
  let workDir: string;
  let sourcePath: string;
  let fixture: LegacyFixture;

  beforeAll(async () => {
    testDb = await withTestDb();
    workDir = mkdtempSync(join(tmpdir(), 'novus-migration-'));
    sourcePath = join(workDir, 'legacy.sqlite');
    fixture = createLegacyFixture(sourcePath);
  });

  afterAll(async () => {
    await testDb.close();
    rmSync(workDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await testDb.reset();
  });

  it('dry-run считает данные и ничего не пишет в PostgreSQL', async () => {
    const lines: string[] = [];
    const report = await migrateSqliteToPostgres({ sourcePath, dryRun: true, log: (line) => lines.push(line) });
    expect(report).toMatchObject({
      dryRun: true,
      players: 3,
      sessions: 2,
      factions: 3,
      season: 'active',
      chipwars: 2,
      microseasons: 2,
      microseasonGains: 3,
      contributionSum: 270,
      ok: true,
      mismatches: []
    });
    expect(lines.join('\n')).toContain('dry-run');
    const counts = await testDb.pool.query(
      `SELECT
         (SELECT count(*) FROM players)::int AS players,
         (SELECT count(*) FROM sessions)::int AS sessions,
         (SELECT count(*) FROM chipwars)::int AS chipwars,
         (SELECT count(*) FROM microseasons)::int AS microseasons,
         (SELECT count(*) FROM microseason_gains)::int AS gains,
         (SELECT count(*) FROM season)::int AS season`
    );
    expect(counts.rows[0]).toEqual({ players: 0, sessions: 0, chipwars: 0, microseasons: 0, gains: 0, season: 0 });
    const faction = await testDb.pool.query("SELECT pot FROM factions WHERE id = 'crystal'");
    expect(Number(faction.rows[0].pot)).toBe(0);
  });

  it('переносит игроков, сессии, фракции, сезон, ЧВ и микросезоны', async () => {
    const lines: string[] = [];
    const report = await migrateSqliteToPostgres({
      sourcePath,
      databaseUrl: testDb.url,
      now: 5_000_000,
      random: () => 0,
      log: (line) => lines.push(line)
    });
    expect(report).toMatchObject({
      dryRun: false,
      players: 3,
      sessions: 2,
      factions: 3,
      season: 'active',
      chipwars: 2,
      microseasons: 2,
      microseasonGains: 3,
      contributionSum: 270,
      deepChecked: 3,
      verifiedPlayers: 3,
      ok: true,
      mismatches: []
    });
    expect(lines.join('\n')).toContain('отчёт миграции');

    const playerRows = await testDb.db.select().from(players);
    expect(playerRows).toHaveLength(3);
    const row1 = playerRows.find((row) => row.id === fixture.p1)!;
    expect(row1.platform).toBe('tg');
    expect(row1.platformUid).toBe('tg-1');
    expect(row1.name).toBe('Аристарх');
    expect(row1.faction).toBe('crystal');
    expect(row1.version).toBe(1);
    expect(Number(row1.createdAt)).toBe(1_000);
    expect(Number(row1.updatedAt)).toBe(5_000_000);
    expect(row1.state).toEqual(fixture.states.p1);
    const rowRecord = row1 as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(stateToProjections(fixture.states.p1))) {
      expect(rowRecord[key], key).toEqual(value);
    }
    const row3 = playerRows.find((row) => row.id === fixture.p3)!;
    expect(row3.faction).toBe('shadow');
    expect(row3.state).toEqual(fixture.states.p3);

    const sessionRows = await testDb.db.select().from(sessions);
    expect(sessionRows).toHaveLength(2);
    expect(sessionRows.map((row) => row.tokenHash).sort()).toEqual(
      [hashSessionToken('legacy-token-1'), hashSessionToken('legacy-token-2')].sort()
    );
    for (const row of sessionRows) {
      expect(row.tokenHash).not.toBe('legacy-token-1');
      expect(row.tokenHash).not.toBe('legacy-token-2');
    }
    const sessionStore = createDrizzleSessionStore(testDb.db);
    expect(await sessionStore.findPlayerId(hashSessionToken('legacy-token-1'), 3_000)).toBe(fixture.p1);
    expect(await sessionStore.findPlayerId(hashSessionToken('legacy-token-2'), 3_000)).toBe(fixture.p2);

    const factionRows = await testDb.db.select().from(factions);
    const factionById = new Map(factionRows.map((row) => [row.id, row]));
    expect(factionById.get('crystal')).toMatchObject({ pot: 120, seasonScore: 480, drill5Count: 1, scoreReachedAt: 2_000 });
    expect(factionById.get('vortex')).toMatchObject({ pot: 35, seasonScore: 210, drill5Count: 0, scoreReachedAt: 0 });
    expect(factionById.get('shadow')).toMatchObject({ pot: 0, seasonScore: 0, drill5Count: 0, scoreReachedAt: 0 });

    const seasonRows = await testDb.db.select().from(seasonTable);
    expect(seasonRows).toHaveLength(1);
    expect(seasonRows[0]).toMatchObject({ id: 1, state: 'active', createdAt: 1_000, startedAt: 2_000, endedAt: null });

    const chipwarRows = await testDb.db.select().from(chipwars).orderBy(chipwars.id);
    expect(chipwarRows.map((row) => ({ id: row.id, ranAt: row.ranAt }))).toEqual([
      { id: 3, ranAt: 2_000_000 },
      { id: 7, ranAt: 2_604_000 }
    ]);
    const inserted = await testDb.db.insert(chipwars).values({ ranAt: 2_700_000 }).returning();
    expect(inserted[0].id).toBe(8);

    const microRows = await testDb.db.select().from(microseasons).orderBy(microseasons.idx);
    expect(microRows).toEqual([
      { idx: 20, startedAt: 100, closedAt: 200, winner: 'crystal' },
      { idx: 21, startedAt: 300, closedAt: null, winner: null }
    ]);

    const gainRows = await testDb.db
      .select()
      .from(microseasonGains)
      .orderBy(microseasonGains.idx, microseasonGains.faction);
    expect(gainRows.map((row) => ({ idx: row.idx, faction: row.faction, gain: row.gain }))).toEqual([
      { idx: 20, faction: 'crystal', gain: 480 },
      { idx: 20, faction: 'vortex', gain: 210 },
      { idx: 21, faction: 'crystal', gain: 50 }
    ]);
  });

  it('повторный запуск идемпотентен и сохраняет version', async () => {
    const log = () => {};
    await migrateSqliteToPostgres({ sourcePath, databaseUrl: testDb.url, now: 5_000_000, log });
    const store = createDrizzlePlayerStore(testDb.db);
    const updated = await store.update(fixture.p1, (current) => ({
      state: { ...current.state, contribution: 999 },
      data: null
    }));
    expect(updated?.player.contribution).toBe(999);

    const report = await migrateSqliteToPostgres({
      sourcePath,
      databaseUrl: testDb.url,
      now: 6_000_000,
      random: () => 0,
      log
    });
    expect(report).toMatchObject({
      players: 3,
      sessions: 2,
      chipwars: 2,
      microseasons: 2,
      microseasonGains: 3,
      contributionSum: 270,
      deepChecked: 3,
      verifiedPlayers: 3,
      ok: true,
      mismatches: []
    });

    const counts = await testDb.pool.query(
      `SELECT
         (SELECT count(*) FROM players)::int AS players,
         (SELECT count(*) FROM sessions)::int AS sessions,
         (SELECT count(*) FROM chipwars)::int AS chipwars,
         (SELECT count(*) FROM microseasons)::int AS microseasons,
         (SELECT count(*) FROM microseason_gains)::int AS gains`
    );
    expect(counts.rows[0]).toEqual({ players: 3, sessions: 2, chipwars: 2, microseasons: 2, gains: 3 });

    const rows = await testDb.db.select().from(players).where(eq(players.id, fixture.p1));
    expect(rows[0].version).toBe(2);
    expect(rows[0].state).toEqual(fixture.states.p1);
    expect(Number(rows[0].updatedAt)).toBe(6_000_000);

    const faction = await testDb.pool.query("SELECT pot FROM factions WHERE id = 'crystal'");
    expect(Number(faction.rows[0].pot)).toBe(120);
  });
});
