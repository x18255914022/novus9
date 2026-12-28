import { and, asc, desc, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm';
import { MAX_DRILL_LEVEL, MICROSEASON_ANCHOR_MS, WEEK_MS, type FactionId } from '@novus/shared';
import type { FactionRow, MicroSeasonInfo, SeasonRow } from '../season';
import type { AdminPlayerRow, CompetitionStore, CompetitionTx, SnapshotQuery, SnapshotResult } from './competition-store';
import type { Database, DbExecutor } from './db/client';
import { chipwars, factions, microseasonGains, microseasons, players, season as seasonTable, sessions } from './db/schema';

const LOGIN_WINDOW_MS = 30 * 24 * 3600 * 1000;

function emptyGains(): Record<FactionId, number> {
  return { crystal: 0, vortex: 0, shadow: 0 };
}

async function readSeasonFrom(db: DbExecutor): Promise<SeasonRow> {
  const rows = await db.select().from(seasonTable).where(eq(seasonTable.id, 1)).limit(1);
  const row = rows[0];
  if (!row) return { state: 'pending', createdAt: 0, startedAt: null, endedAt: null };
  return {
    state: row.state as SeasonRow['state'],
    createdAt: Number(row.createdAt),
    startedAt: row.startedAt === null ? null : Number(row.startedAt),
    endedAt: row.endedAt === null ? null : Number(row.endedAt)
  };
}

async function readFactionsFrom(db: DbExecutor): Promise<FactionRow[]> {
  const rows = await db.select().from(factions);
  return rows.map((row) => ({
    id: row.id as FactionId,
    pot: Number(row.pot),
    seasonScore: Number(row.seasonScore),
    drill5Count: Number(row.drill5Count),
    scoreReachedAt: Number(row.scoreReachedAt)
  }));
}

async function readMicroSeasonFrom(db: DbExecutor, idx: number): Promise<MicroSeasonInfo> {
  const rows = await db.select().from(microseasons).where(eq(microseasons.idx, idx)).limit(1);
  const row = rows[0];
  const info: MicroSeasonInfo = {
    idx,
    startedAt: MICROSEASON_ANCHOR_MS + idx * WEEK_MS,
    closedAt: null,
    winner: null,
    gains: emptyGains()
  };
  if (!row) return info;
  info.startedAt = Number(row.startedAt);
  info.closedAt = row.closedAt === null ? null : Number(row.closedAt);
  info.winner = (row.winner as FactionId | null) ?? null;
  const gainRows = await db.select().from(microseasonGains).where(eq(microseasonGains.idx, idx));
  for (const gain of gainRows) {
    if (gain.faction in info.gains) info.gains[gain.faction as FactionId] = Number(gain.gain);
  }
  return info;
}

async function lastChipWarAtFrom(db: DbExecutor): Promise<number | null> {
  const rows = await db.select({ last: sql<string | null>`max(${chipwars.ranAt})::text` }).from(chipwars);
  const last = rows[0]?.last;
  return last === null || last === undefined ? null : Number(last);
}

function createTx(exec: DbExecutor): CompetitionTx {
  return {
    readSeason: () => readSeasonFrom(exec),
    readFactions: () => readFactionsFrom(exec),
    readMicroSeason: (idx) => readMicroSeasonFrom(exec, idx),
    lastChipWarAt: () => lastChipWarAtFrom(exec),

    async applyChipWar(now) {
      await exec
        .update(seasonTable)
        .set({ state: 'active', startedAt: now })
        .where(and(eq(seasonTable.id, 1), eq(seasonTable.state, 'pending')));
      await exec
        .update(factions)
        .set({ seasonScore: sql`${factions.seasonScore} + ${factions.pot}`, scoreReachedAt: now })
        .where(gt(factions.pot, 0));
      await exec.update(factions).set({ pot: 0 });
    },

    async refreshDrill5() {
      await exec.execute(
        sql`UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = ${MAX_DRILL_LEVEL})`
      );
    },

    async insertChipWar(now) {
      await exec.insert(chipwars).values({ ranAt: now });
    },

    async ensureMicroSeason(idx, startedAt) {
      await exec.insert(microseasons).values({ idx, startedAt }).onConflictDoNothing();
    },

    async addMicroSeasonGain(idx, faction, gain) {
      await exec
        .insert(microseasonGains)
        .values({ idx, faction, gain })
        .onConflictDoUpdate({
          target: [microseasonGains.idx, microseasonGains.faction],
          set: { gain: sql`${microseasonGains.gain} + excluded.gain` }
        });
    },

    async closeMicroSeason(idx, closedAt, winner) {
      await exec.update(microseasons).set({ closedAt, winner }).where(eq(microseasons.idx, idx));
    },

    async drill5Counts() {
      const rows = await exec
        .select({ faction: players.faction, count: sql<number>`count(*)::int` })
        .from(players)
        .where(eq(players.drill, MAX_DRILL_LEVEL))
        .groupBy(players.faction);
      const counts: Record<FactionId, number> = { crystal: 0, vortex: 0, shadow: 0 };
      for (const row of rows) {
        if (row.faction in counts) counts[row.faction as FactionId] = Number(row.count);
      }
      return counts;
    },

    async closeSeason(now) {
      await exec.update(seasonTable).set({ state: 'ended', endedAt: now }).where(eq(seasonTable.id, 1));
    }
  };
}

/**
 * PostgreSQL/Drizzle адаптер CompetitionStore. runExclusive() открывает транзакцию
 * и берёт pg_advisory_xact_lock(hashtext('novus:chipwar')): вся логика ЧВ и финала
 * выполняется под блокировкой, поэтому второй инстанс не повторит ЧВ.
 */
export function createDrizzleCompetitionStore(db: Database): CompetitionStore {
  return {
    async ensureSeason(now) {
      await db.insert(seasonTable).values({ id: 1, state: 'pending', createdAt: now }).onConflictDoNothing();
    },

    readSeason: () => readSeasonFrom(db),
    readFactions: () => readFactionsFrom(db),
    readMicroSeason: (idx) => readMicroSeasonFrom(db, idx),
    lastChipWarAt: () => lastChipWarAtFrom(db),

    async lastClosedMicroSeason() {
      const rows = await db
        .select()
        .from(microseasons)
        .where(sql`${microseasons.closedAt} IS NOT NULL`)
        .orderBy(desc(microseasons.closedAt), desc(microseasons.idx))
        .limit(1);
      const row = rows[0];
      if (!row) return null;
      return readMicroSeasonFrom(db, row.idx);
    },

    async listChipWars() {
      const rows = await db.select({ ranAt: chipwars.ranAt }).from(chipwars).orderBy(asc(chipwars.ranAt));
      return rows.map((row) => Number(row.ranAt));
    },

    runExclusive<T>(fn: (tx: CompetitionTx) => Promise<T>): Promise<T> {
      return db.transaction(async (rawTx) => {
        await rawTx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('novus:chipwar'))`);
        return fn(createTx(rawTx));
      });
    },

    async snapshot(query: SnapshotQuery): Promise<SnapshotResult> {
      const windowCondition =
        query.since === undefined
          ? lte(players.lastActiveAt, query.until)
          : and(gt(players.lastActiveAt, query.since), lte(players.lastActiveAt, query.until));

      const totalRows = await db.select({ count: sql<number>`count(*)::int` }).from(players).where(windowCondition);
      const total = Number(totalRows[0]?.count ?? 0);

      const rows = await db
        .select({
          id: players.id,
          name: players.name,
          platform: players.platform,
          faction: players.faction,
          createdAt: players.createdAt,
          lastActiveAt: players.lastActiveAt,
          drill: players.drill,
          pendingDrill: players.pendingDrill,
          radar: players.radar,
          processorAuto: players.processorAuto,
          processorSmelt: players.processorSmelt,
          storage: players.storage,
          reactor: players.reactor,
          comm: players.comm,
          teleport: players.teleport,
          totalMined: players.totalMined,
          totalStock: players.totalStock,
          rareMined: players.rareMined,
          minedByLevel: players.minedByLevel,
          stockByLevel: players.stockByLevel,
          processed: players.processed,
          deposited: players.deposited,
          contribution: players.contribution,
          dailyStreak: players.dailyStreak,
          dailyDay: players.dailyDay,
          dailyTaps: players.dailyTaps,
          dailyMined: players.dailyMined,
          dailyProcessed: players.dailyProcessed,
          dailyDeposited: players.dailyDeposited,
          dailyCommands: players.dailyCommands,
          enhancerCount: players.enhancerCount,
          enhancerPower: players.enhancerPower,
          weapons: players.weapons
        })
        .from(players)
        .where(windowCondition)
        .orderBy(desc(players.lastActiveAt), asc(players.id))
        .limit(query.limit)
        .offset(query.offset);

      const ids = rows.map((row) => row.id);
      const logins = new Map<string, number>();
      if (ids.length > 0) {
        const loginRows = await db
          .select({ playerId: sessions.playerId, count: sql<number>`count(*)::int` })
          .from(sessions)
          .where(and(inArray(sessions.playerId, ids), gte(sessions.createdAt, query.now - LOGIN_WINDOW_MS)))
          .groupBy(sessions.playerId);
        for (const row of loginRows) logins.set(row.playerId, Number(row.count));
      }

      const result: AdminPlayerRow[] = rows.map((row) => ({
        id: row.id,
        name: row.name,
        platform: row.platform,
        faction: row.faction,
        createdAt: Number(row.createdAt),
        lastActiveAt: Number(row.lastActiveAt),
        drill: row.drill,
        pendingDrill: row.pendingDrill,
        radar: row.radar,
        processorAuto: row.processorAuto,
        processorSmelt: row.processorSmelt,
        storage: row.storage,
        reactor: row.reactor,
        comm: row.comm,
        teleport: row.teleport,
        totalMined: Number(row.totalMined),
        totalStock: Number(row.totalStock),
        rareMined: Number(row.rareMined),
        minedByLevel: row.minedByLevel,
        stockByLevel: row.stockByLevel,
        processed: Number(row.processed),
        deposited: Number(row.deposited),
        contribution: Number(row.contribution),
        dailyStreak: row.dailyStreak,
        dailyDay: row.dailyDay,
        dailyTaps: row.dailyTaps,
        dailyMined: row.dailyMined,
        dailyProcessed: row.dailyProcessed,
        dailyDeposited: row.dailyDeposited,
        dailyCommands: row.dailyCommands,
        enhancerCount: row.enhancerCount,
        enhancerPower: row.enhancerPower,
        weapons: row.weapons,
        logins30d: logins.get(row.id) ?? 0
      }));

      return { total, players: result };
    }
  };
}
