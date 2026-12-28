import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import Database from 'better-sqlite3';
import { inArray, sql } from 'drizzle-orm';
import { FACTIONS, type FactionId, type PlayerState } from '@novus/shared';
import { createDb, type DbClient } from '../src/persistence/db/client';
import {
  chipwars,
  factions,
  microseasonGains,
  microseasons,
  players,
  season as seasonTable,
  sessions
} from '../src/persistence/db/schema';
import { isUuid, normalizePlayerState } from '../src/persistence/mapping';
import { stateToProjections } from '../src/persistence/projections';
import { hashSessionToken } from '../src/persistence/session-store';
import { load, type LegacyDb } from './legacy/load-legacy-state';

/**
 * Перенос данных SQLite (legacy) → PostgreSQL. Читает старую базу только на чтение
 * замороженной копией маппера legacy/load-legacy-state.ts, пишет батчами по 500 в
 * транзакциях и идемпотентен за счёт ON CONFLICT DO UPDATE. В конце сверяет
 * количество строк, сумму contribution и выборочно (10 случайных игроков) PlayerState.
 */

const BATCH_SIZE = 500;
const SAMPLE_SIZE = 10;
const PLATFORMS = ['tg', 'vk', 'dev'] as const;
type Platform = (typeof PLATFORMS)[number];
type SeasonState = 'pending' | 'active' | 'ended';
const SEASON_STATES: SeasonState[] = ['pending', 'active', 'ended'];

export const DEFAULT_SOURCE_PATH = process.env.DB_PATH ?? 'data/novus.sqlite';

const USAGE = `Использование: tsx scripts/migrate-sqlite-to-postgres.ts [--source <путь>] [--dry-run]
  --source <путь>  SQLite-база-источник (по умолчанию DB_PATH или data/novus.sqlite)
  --dry-run        только подсчёт и отчёт, без записи в PostgreSQL
Целевая база задаётся переменной окружения DATABASE_URL.`;

export interface MigrateOptions {
  sourcePath: string;
  /** Обязателен для реального прогона; dry-run в целевую БД не подключается. */
  databaseUrl?: string;
  dryRun?: boolean;
  /** Время записи updated_at и сезона-заглушки; по умолчанию Date.now(). */
  now?: number;
  random?: () => number;
  log?: (line: string) => void;
}

export interface MigrationReport {
  dryRun: boolean;
  players: number;
  sessions: number;
  factions: number;
  season: string;
  chipwars: number;
  microseasons: number;
  microseasonGains: number;
  contributionSum: number;
  /** Сколько случайных игроков участвовало в глубоком сравнении. */
  deepChecked: number;
  /** Сколько из них совпало с исходным состоянием. */
  verifiedPlayers: number;
  ok: boolean;
  mismatches: string[];
}

interface LegacyPlayerRow {
  id: string;
  platform: string;
  platform_uid: string;
  name: string;
  faction: string;
  drill: number;
  created_at: number;
}

interface LegacySessionRow {
  token: string;
  player_id: string;
  created_at: number;
}

interface LegacyFactionRow {
  id: string;
  pot: number;
  season_score: number;
  drill5_count: number;
  score_reached_at: number;
}

interface LegacySeasonRow {
  state: string;
  created_at: number;
  started_at: number | null;
  ended_at: number | null;
}

interface LegacyChipWarRow {
  id: number;
  ran_at: number;
}

interface LegacyMicroseasonRow {
  idx: number;
  started_at: number;
  closed_at: number | null;
  winner: string | null;
}

interface LegacyGainRow {
  idx: number;
  faction: string;
  gain: number;
}

interface SourcePlayer {
  id: string;
  platform: Platform;
  platformUid: string;
  name: string;
  faction: FactionId;
  createdAt: number;
  state: PlayerState;
}

interface SourceSession {
  tokenHash: string;
  playerId: string;
  createdAt: number;
}

interface SourceFaction {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
  scoreReachedAt: number;
}

interface SourceSeason {
  state: SeasonState;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
}

interface SourceChipWar {
  id: number;
  ranAt: number;
}

interface SourceMicroseason {
  idx: number;
  startedAt: number;
  closedAt: number | null;
  winner: FactionId | null;
}

interface SourceGain {
  idx: number;
  faction: FactionId;
  gain: number;
}

interface SourceData {
  players: SourcePlayer[];
  sessions: SourceSession[];
  factions: SourceFaction[];
  season: SourceSeason | null;
  chipwars: SourceChipWar[];
  microseasons: SourceMicroseason[];
  gains: SourceGain[];
}

function readSource(sourcePath: string): SourceData {
  if (!existsSync(sourcePath)) throw new Error(`SQLite-база не найдена: ${sourcePath}`);
  const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    return readLegacy(db);
  } finally {
    db.close();
  }
}

function readLegacy(db: LegacyDb): SourceData {
  const playerRows = db
    .prepare('SELECT id, platform, platform_uid, name, faction, drill, created_at FROM players ORDER BY id')
    .all() as LegacyPlayerRow[];
  const sourcePlayers: SourcePlayer[] = [];
  const playerIds = new Set<string>();
  for (const row of playerRows) {
    if (!isUuid(row.id)) throw new Error(`невалидный UUID игрока в SQLite: ${row.id}`);
    if (!PLATFORMS.includes(row.platform as Platform)) {
      throw new Error(`неизвестная платформа «${row.platform}» у игрока ${row.id}`);
    }
    if (!FACTIONS.includes(row.faction as FactionId)) {
      throw new Error(`неизвестная фракция «${row.faction}» у игрока ${row.id}`);
    }
    const faction = row.faction as FactionId;
    const loaded = load(db, row.id);
    const state = normalizePlayerState(loaded, { id: row.id, name: row.name, faction, drill: row.drill });
    sourcePlayers.push({
      id: row.id,
      platform: row.platform as Platform,
      platformUid: row.platform_uid,
      name: row.name,
      faction,
      createdAt: Number(row.created_at),
      state
    });
    playerIds.add(row.id);
  }

  const sessionRows = db.prepare('SELECT token, player_id, created_at FROM sessions ORDER BY created_at, token').all() as LegacySessionRow[];
  const sourceSessions: SourceSession[] = sessionRows.map((row) => {
    if (!playerIds.has(row.player_id)) {
      throw new Error(`сессия ссылается на неизвестного игрока ${row.player_id}`);
    }
    return { tokenHash: hashSessionToken(row.token), playerId: row.player_id, createdAt: Number(row.created_at) };
  });

  const factionRows = db.prepare('SELECT id, pot, season_score, drill5_count, score_reached_at FROM factions').all() as LegacyFactionRow[];
  const factionById = new Map<string, LegacyFactionRow>();
  for (const row of factionRows) {
    if (!FACTIONS.includes(row.id as FactionId)) throw new Error(`неизвестная фракция в таблице factions: ${row.id}`);
    factionById.set(row.id, row);
  }
  // Три фракции гарантируются даже если в старой базе какой-то строки нет.
  const sourceFactions: SourceFaction[] = FACTIONS.map((id) => {
    const row = factionById.get(id);
    return {
      id,
      pot: Number(row?.pot ?? 0),
      seasonScore: Number(row?.season_score ?? 0),
      drill5Count: Number(row?.drill5_count ?? 0),
      scoreReachedAt: Number(row?.score_reached_at ?? 0)
    };
  });

  const seasonRow = db.prepare('SELECT state, created_at, started_at, ended_at FROM season WHERE id = 1').get() as LegacySeasonRow | undefined;
  let sourceSeason: SourceSeason | null = null;
  if (seasonRow) {
    if (!SEASON_STATES.includes(seasonRow.state as SeasonState)) {
      throw new Error(`неизвестное состояние сезона: ${seasonRow.state}`);
    }
    sourceSeason = {
      state: seasonRow.state as SeasonState,
      createdAt: Number(seasonRow.created_at),
      startedAt: seasonRow.started_at === null ? null : Number(seasonRow.started_at),
      endedAt: seasonRow.ended_at === null ? null : Number(seasonRow.ended_at)
    };
  }

  const chipwarRows = db.prepare('SELECT id, ran_at FROM chipwars ORDER BY id').all() as LegacyChipWarRow[];
  const sourceChipwars: SourceChipWar[] = chipwarRows.map((row) => ({ id: Number(row.id), ranAt: Number(row.ran_at) }));

  const microRows = db.prepare('SELECT idx, started_at, closed_at, winner FROM microseasons ORDER BY idx').all() as LegacyMicroseasonRow[];
  const sourceMicroseasons: SourceMicroseason[] = microRows.map((row) => {
    if (row.winner !== null && !FACTIONS.includes(row.winner as FactionId)) {
      throw new Error(`неизвестная фракция-победитель «${row.winner}» в микросезоне ${row.idx}`);
    }
    return {
      idx: Number(row.idx),
      startedAt: Number(row.started_at),
      closedAt: row.closed_at === null ? null : Number(row.closed_at),
      winner: row.winner === null ? null : (row.winner as FactionId)
    };
  });

  const gainRows = db.prepare('SELECT idx, faction, gain FROM microseason_gains ORDER BY idx, faction').all() as LegacyGainRow[];
  const sourceGains: SourceGain[] = gainRows.map((row) => {
    if (!FACTIONS.includes(row.faction as FactionId)) {
      throw new Error(`неизвестная фракция «${row.faction}» в microseason_gains`);
    }
    return { idx: Number(row.idx), faction: row.faction as FactionId, gain: Number(row.gain) };
  });

  return {
    players: sourcePlayers,
    sessions: sourceSessions,
    factions: sourceFactions,
    season: sourceSeason,
    chipwars: sourceChipwars,
    microseasons: sourceMicroseasons,
    gains: sourceGains
  };
}

function chunked<T>(items: T[]): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += BATCH_SIZE) {
    batches.push(items.slice(index, index + BATCH_SIZE));
  }
  return batches;
}

function playerValues(player: SourcePlayer, now: number) {
  return {
    id: player.id,
    platform: player.platform,
    platformUid: player.platformUid,
    name: player.name,
    faction: player.faction,
    state: player.state,
    version: 1,
    createdAt: player.createdAt,
    updatedAt: now,
    ...stateToProjections(player.state)
  };
}

/**
 * ON CONFLICT (id) DO UPDATE: обновляет state, проекции и метаданные, но
 * сохраняет version (его могли увеличить после первого прогона) и created_at.
 */
const playerConflictSet = {
  platform: sql`excluded.platform`,
  platformUid: sql`excluded.platform_uid`,
  name: sql`excluded.name`,
  faction: sql`excluded.faction`,
  state: sql`excluded.state`,
  updatedAt: sql`excluded.updated_at`,
  lastActiveAt: sql`excluded.last_active_at`,
  drill: sql`excluded.drill`,
  pendingDrill: sql`excluded.pending_drill`,
  radar: sql`excluded.radar`,
  processorAuto: sql`excluded.processor_auto`,
  processorSmelt: sql`excluded.processor_smelt`,
  storage: sql`excluded.storage`,
  reactor: sql`excluded.reactor`,
  comm: sql`excluded.comm`,
  teleport: sql`excluded.teleport`,
  contribution: sql`excluded.contribution`,
  processed: sql`excluded.processed`,
  deposited: sql`excluded.deposited`,
  totalMined: sql`excluded.total_mined`,
  totalStock: sql`excluded.total_stock`,
  rareMined: sql`excluded.rare_mined`,
  minedByLevel: sql`excluded.mined_by_level`,
  stockByLevel: sql`excluded.stock_by_level`,
  dailyStreak: sql`excluded.daily_streak`,
  dailyDay: sql`excluded.daily_day`,
  dailyTaps: sql`excluded.daily_taps`,
  dailyMined: sql`excluded.daily_mined`,
  dailyProcessed: sql`excluded.daily_processed`,
  dailyDeposited: sql`excluded.daily_deposited`,
  dailyCommands: sql`excluded.daily_commands`,
  enhancerCount: sql`excluded.enhancer_count`,
  enhancerPower: sql`excluded.enhancer_power`,
  weapons: sql`excluded.weapons`
};

async function writeSource(client: DbClient, data: SourceData, now: number): Promise<void> {
  const { db, pool } = client;

  for (const batch of chunked(data.players)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(players)
        .values(batch.map((player) => playerValues(player, now)))
        .onConflictDoUpdate({ target: players.id, set: playerConflictSet });
    });
  }

  for (const batch of chunked(data.sessions)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(sessions)
        .values(batch)
        .onConflictDoUpdate({
          target: sessions.tokenHash,
          set: { playerId: sql`excluded.player_id`, createdAt: sql`excluded.created_at` }
        });
    });
  }

  await db.transaction(async (tx) => {
    for (const faction of data.factions) {
      await tx
        .insert(factions)
        .values(faction)
        .onConflictDoUpdate({
          target: factions.id,
          set: {
            pot: sql`excluded.pot`,
            seasonScore: sql`excluded.season_score`,
            drill5Count: sql`excluded.drill5_count`,
            scoreReachedAt: sql`excluded.score_reached_at`
          }
        });
    }
    if (data.season) {
      const season = data.season;
      await tx
        .insert(seasonTable)
        .values({
          id: 1,
          state: season.state,
          createdAt: season.createdAt,
          startedAt: season.startedAt,
          endedAt: season.endedAt
        })
        .onConflictDoUpdate({
          target: seasonTable.id,
          set: {
            state: sql`excluded.state`,
            createdAt: sql`excluded.created_at`,
            startedAt: sql`excluded.started_at`,
            endedAt: sql`excluded.ended_at`
          }
        });
    } else {
      await tx.insert(seasonTable).values({ id: 1, state: 'pending', createdAt: now }).onConflictDoNothing();
    }
  });

  for (const batch of chunked(data.chipwars)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(chipwars)
        .values(batch)
        .onConflictDoUpdate({ target: chipwars.id, set: { ranAt: sql`excluded.ran_at` } });
    });
  }
  // Сохраняем явные id из SQLite — сдвигаем bigserial-последовательность за максимум.
  await pool.query(`SELECT setval(pg_get_serial_sequence('chipwars', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM chipwars`);

  for (const batch of chunked(data.microseasons)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(microseasons)
        .values(batch)
        .onConflictDoUpdate({
          target: microseasons.idx,
          set: {
            startedAt: sql`excluded.started_at`,
            closedAt: sql`excluded.closed_at`,
            winner: sql`excluded.winner`
          }
        });
    });
  }

  for (const batch of chunked(data.gains)) {
    await db.transaction(async (tx) => {
      await tx
        .insert(microseasonGains)
        .values(batch)
        .onConflictDoUpdate({
          target: [microseasonGains.idx, microseasonGains.faction],
          set: { gain: sql`excluded.gain` }
        });
    });
  }
}

function pickSample<T>(items: T[], size: number, random: () => number): T[] {
  const pool = [...items];
  const count = Math.min(size, pool.length);
  for (let index = 0; index < count; index++) {
    const swapWith = index + Math.floor(random() * (pool.length - index));
    [pool[index], pool[swapWith]] = [pool[swapWith], pool[index]];
  }
  return pool.slice(0, count);
}

async function queryNumber(client: DbClient, text: string): Promise<number> {
  const res = await client.pool.query<{ value: string | number }>(text);
  return Number(res.rows[0]?.value ?? 0);
}

async function verifySource(client: DbClient, data: SourceData, report: MigrationReport, random: () => number): Promise<void> {
  const mismatches = report.mismatches;
  const targetPlayers = await queryNumber(client, 'SELECT count(*)::int AS value FROM players');
  if (targetPlayers !== data.players.length) mismatches.push(`игроков: в PostgreSQL ${targetPlayers}, в SQLite ${data.players.length}`);
  const targetSessions = await queryNumber(client, 'SELECT count(*)::int AS value FROM sessions');
  if (targetSessions !== data.sessions.length) mismatches.push(`сессий: в PostgreSQL ${targetSessions}, в SQLite ${data.sessions.length}`);
  const targetFactions = await queryNumber(client, 'SELECT count(*)::int AS value FROM factions');
  if (targetFactions !== data.factions.length) mismatches.push(`фракций: в PostgreSQL ${targetFactions}, в SQLite ${data.factions.length}`);
  const targetChipwars = await queryNumber(client, 'SELECT count(*)::int AS value FROM chipwars');
  if (targetChipwars !== data.chipwars.length) mismatches.push(`ЧВ: в PostgreSQL ${targetChipwars}, в SQLite ${data.chipwars.length}`);
  const targetMicroseasons = await queryNumber(client, 'SELECT count(*)::int AS value FROM microseasons');
  if (targetMicroseasons !== data.microseasons.length) {
    mismatches.push(`микросезонов: в PostgreSQL ${targetMicroseasons}, в SQLite ${data.microseasons.length}`);
  }
  const targetGains = await queryNumber(client, 'SELECT count(*)::int AS value FROM microseason_gains');
  if (targetGains !== data.gains.length) {
    mismatches.push(`приростов микросезонов: в PostgreSQL ${targetGains}, в SQLite ${data.gains.length}`);
  }
  const targetContribution = await queryNumber(client, 'SELECT COALESCE(SUM(contribution), 0)::text AS value FROM players');
  if (targetContribution !== report.contributionSum) {
    mismatches.push(`сумма contribution: в PostgreSQL ${targetContribution}, в SQLite ${report.contributionSum}`);
  }
  if (data.season) {
    const res = await client.pool.query<{ state: string; started_at: string | null; ended_at: string | null }>(
      'SELECT state, started_at, ended_at FROM season WHERE id = 1'
    );
    const row = res.rows[0];
    if (!row) {
      mismatches.push('сезон не перенесён');
    } else {
      if (row.state !== data.season.state) mismatches.push(`состояние сезона: в PostgreSQL ${row.state}, в SQLite ${data.season.state}`);
      const startedAt = row.started_at === null ? null : Number(row.started_at);
      const endedAt = row.ended_at === null ? null : Number(row.ended_at);
      if (startedAt !== data.season.startedAt) mismatches.push(`started_at сезона: в PostgreSQL ${startedAt}, в SQLite ${data.season.startedAt}`);
      if (endedAt !== data.season.endedAt) mismatches.push(`ended_at сезона: в PostgreSQL ${endedAt}, в SQLite ${data.season.endedAt}`);
    }
  }

  const sample = pickSample(data.players, SAMPLE_SIZE, random);
  report.deepChecked = sample.length;
  if (sample.length > 0) {
    const rows = await client.db
      .select({ id: players.id, state: players.state })
      .from(players)
      .where(inArray(players.id, sample.map((player) => player.id)));
    const stored = new Map(rows.map((row) => [row.id, row.state]));
    for (const expected of sample) {
      const actual = stored.get(expected.id);
      if (actual === undefined) {
        mismatches.push(`игрок ${expected.id} не найден в PostgreSQL при сверке`);
      } else if (!isDeepStrictEqual(actual, expected.state)) {
        mismatches.push(`PlayerState игрока ${expected.id} не совпадает с исходным`);
      } else {
        report.verifiedPlayers += 1;
      }
    }
  }
  report.ok = mismatches.length === 0;
}

function formatReport(report: MigrationReport): string[] {
  const lines = [
    report.dryRun ? 'dry-run миграции SQLite → PostgreSQL' : 'отчёт миграции SQLite → PostgreSQL',
    `игроки: ${report.players}, сумма contribution: ${report.contributionSum}`,
    `сессии: ${report.sessions}`,
    `фракции: ${report.factions}`,
    `сезон: ${report.season}`,
    `ЧВ: ${report.chipwars}`,
    `микросезоны: ${report.microseasons}, приросты: ${report.microseasonGains}`,
    report.dryRun
      ? 'dry-run: в целевую БД ничего не записано'
      : `глубокое сравнение PlayerState: ${report.verifiedPlayers}/${report.deepChecked} совпали, расхождений: ${report.mismatches.length}`
  ];
  for (const mismatch of report.mismatches) lines.push(`  расхождение: ${mismatch}`);
  return lines;
}

/**
 * Переносит SQLite-базу в PostgreSQL. При dryRun=true целевая БД не открывается
 * и не изменяется: считается только отчёт по исходным данным.
 */
export async function migrateSqliteToPostgres(options: MigrateOptions): Promise<MigrationReport> {
  const dryRun = options.dryRun ?? false;
  const now = options.now ?? Date.now();
  const random = options.random ?? Math.random;
  const log = options.log ?? ((line: string) => console.log(line));
  const data = readSource(options.sourcePath);
  const contributionSum = data.players.reduce((sum, player) => sum + player.state.contribution, 0);
  const report: MigrationReport = {
    dryRun,
    players: data.players.length,
    sessions: data.sessions.length,
    factions: data.factions.length,
    season: data.season ? data.season.state : 'pending',
    chipwars: data.chipwars.length,
    microseasons: data.microseasons.length,
    microseasonGains: data.gains.length,
    contributionSum,
    deepChecked: 0,
    verifiedPlayers: 0,
    ok: true,
    mismatches: []
  };

  if (!dryRun) {
    if (!options.databaseUrl) {
      throw new Error('DATABASE_URL не задан: укажите строку подключения к PostgreSQL или запустите с --dry-run');
    }
    const client = await createDb(options.databaseUrl, { poolSize: 1 });
    try {
      await writeSource(client, data, now);
      await verifySource(client, data, report, random);
    } finally {
      await client.close();
    }
  }

  for (const line of formatReport(report)) log(line);
  if (!report.ok) throw new Error(`сверка миграции не прошла: ${report.mismatches.length} расхождений`);
  return report;
}

interface CliOptions {
  sourcePath: string;
  dryRun: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  let sourcePath = DEFAULT_SOURCE_PATH;
  let dryRun = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--source') {
      const value = argv[++index];
      if (!value) throw new Error('флаг --source требует путь к SQLite-базе');
      sourcePath = value;
      continue;
    }
    if (arg.startsWith('--source=')) {
      sourcePath = arg.slice('--source='.length);
      if (!sourcePath) throw new Error('флаг --source требует путь к SQLite-базе');
      continue;
    }
    throw new Error(`неизвестный аргумент: ${arg}\n${USAGE}`);
  }
  return { sourcePath, dryRun };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }
  const { sourcePath, dryRun } = parseCliArgs(argv);
  await migrateSqliteToPostgres({ sourcePath, databaseUrl: process.env.DATABASE_URL, dryRun });
}

const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error('миграция не выполнена:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
