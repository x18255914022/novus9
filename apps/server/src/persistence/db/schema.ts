import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid
} from 'drizzle-orm/pg-core';
import type { PlayerState } from '@novus/shared';

/**
 * Игрок: личность + плоские проекции для запросов + всё игровое состояние в JSONB.
 * Источник истины — state; проекции пересчитываются из него при каждой записи
 * (см. persistence/projections.ts) и нужны админке/рейтингам.
 */
export const players = pgTable(
  'players',
  {
    id: uuid('id').primaryKey(),
    platform: text('platform').notNull(),
    platformUid: text('platform_uid').notNull(),
    name: text('name').notNull(),
    faction: text('faction').notNull(),
    state: jsonb('state').$type<PlayerState>().notNull(),
    version: bigint('version', { mode: 'number' }).notNull().default(1),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    lastActiveAt: bigint('last_active_at', { mode: 'number' }).notNull(),
    drill: integer('drill').notNull(),
    pendingDrill: integer('pending_drill').notNull(),
    radar: integer('radar').notNull(),
    processorAuto: integer('processor_auto').notNull(),
    processorSmelt: integer('processor_smelt').notNull(),
    storage: integer('storage').notNull(),
    reactor: integer('reactor').notNull(),
    comm: integer('comm').notNull(),
    teleport: integer('teleport').notNull(),
    contribution: bigint('contribution', { mode: 'number' }).notNull(),
    processed: bigint('processed', { mode: 'number' }).notNull(),
    deposited: bigint('deposited', { mode: 'number' }).notNull(),
    totalMined: bigint('total_mined', { mode: 'number' }).notNull(),
    totalStock: bigint('total_stock', { mode: 'number' }).notNull(),
    rareMined: bigint('rare_mined', { mode: 'number' }).notNull(),
    minedByLevel: jsonb('mined_by_level').$type<Record<string, number>>().notNull(),
    stockByLevel: jsonb('stock_by_level').$type<Record<string, number>>().notNull(),
    dailyStreak: integer('daily_streak').notNull(),
    dailyDay: integer('daily_day').notNull(),
    dailyTaps: doublePrecision('daily_taps').notNull(),
    dailyMined: doublePrecision('daily_mined').notNull(),
    dailyProcessed: doublePrecision('daily_processed').notNull(),
    dailyDeposited: doublePrecision('daily_deposited').notNull(),
    dailyCommands: integer('daily_commands').notNull(),
    enhancerCount: integer('enhancer_count').notNull(),
    enhancerPower: integer('enhancer_power').notNull(),
    weapons: jsonb('weapons').$type<PlayerState['weapons']>().notNull()
  },
  (table) => [
    unique('players_platform_uid_unique').on(table.platform, table.platformUid),
    index('idx_players_faction_drill').on(table.faction, table.drill),
    index('idx_players_last_active').on(table.lastActiveAt)
  ]
);

export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull()
  },
  (table) => [index('idx_sessions_player').on(table.playerId), index('idx_sessions_created').on(table.createdAt)]
);

export const factions = pgTable('factions', {
  id: text('id').primaryKey(),
  pot: bigint('pot', { mode: 'number' }).notNull().default(0),
  seasonScore: bigint('season_score', { mode: 'number' }).notNull().default(0),
  drill5Count: integer('drill5_count').notNull().default(0),
  scoreReachedAt: bigint('score_reached_at', { mode: 'number' }).notNull().default(0)
});

export const season = pgTable(
  'season',
  {
    id: smallint('id').primaryKey(),
    state: text('state').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    startedAt: bigint('started_at', { mode: 'number' }),
    endedAt: bigint('ended_at', { mode: 'number' })
  },
  (table) => [check('season_single_row', sql`${table.id} = 1`)]
);

export const chipwars = pgTable('chipwars', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  ranAt: bigint('ran_at', { mode: 'number' }).notNull()
});

export const microseasons = pgTable('microseasons', {
  idx: integer('idx').primaryKey(),
  startedAt: bigint('started_at', { mode: 'number' }).notNull(),
  closedAt: bigint('closed_at', { mode: 'number' }),
  winner: text('winner')
});

export const microseasonGains = pgTable(
  'microseason_gains',
  {
    idx: integer('idx').notNull(),
    faction: text('faction').notNull(),
    gain: bigint('gain', { mode: 'number' }).notNull().default(0)
  },
  (table) => [primaryKey({ columns: [table.idx, table.faction] })]
);

/** Общий лимитер для нескольких инстансов (T2.3). */
export const rateBuckets = pgTable('rate_buckets', {
  key: text('key').primaryKey(),
  tokens: doublePrecision('tokens').notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
});
