import { MAX_DRILL_LEVEL, MICROSEASON_ANCHOR_MS, WEEK_MS, type FactionId } from '@novus/shared';
import type { FactionRow, MicroSeasonInfo, SeasonRow } from '../season';
import type { AdminPlayerRow, CompetitionStore, CompetitionTx, SnapshotQuery, SnapshotResult } from './competition-store';
import type { MemoryBackend } from './memory-backend';
import { stateToProjections } from './projections';

const LOGIN_WINDOW_MS = 30 * 24 * 3600 * 1000;

function emptyGains(): Record<FactionId, number> {
  return { crystal: 0, vortex: 0, shadow: 0 };
}

function defaultSeason(): SeasonRow {
  return { state: 'pending', createdAt: 0, startedAt: null, endedAt: null };
}

/**
 * In-memory адаптер CompetitionStore: те же примитивы над MemoryBackend.
 * runExclusive() сериализует вызовы очередью промисов, имитируя advisory-блокировку.
 */
export function createMemoryCompetitionStore(backend: MemoryBackend): CompetitionStore {
  const readSeasonSync = (): SeasonRow => (backend.season ? { ...backend.season } : defaultSeason());
  const readFactionsSync = (): FactionRow[] => [...backend.factions.values()].map((row) => ({ ...row }));

  const readMicroSeasonSync = (idx: number): MicroSeasonInfo => {
    const row = backend.microseasons.get(idx);
    if (!row) {
      return { idx, startedAt: MICROSEASON_ANCHOR_MS + idx * WEEK_MS, closedAt: null, winner: null, gains: emptyGains() };
    }
    return structuredClone(row);
  };

  const lastChipWarAtSync = (): number | null => {
    let max: number | null = null;
    for (const ranAt of backend.chipwars) {
      if (max === null || ranAt > max) max = ranAt;
    }
    return max;
  };

  const drill5CountsSync = (): Record<FactionId, number> => {
    const counts: Record<FactionId, number> = { crystal: 0, vortex: 0, shadow: 0 };
    for (const stored of backend.players.values()) {
      if (stored.state.drill === MAX_DRILL_LEVEL && stored.faction in counts) counts[stored.faction] += 1;
    }
    return counts;
  };

  const tx: CompetitionTx = {
    async readSeason() {
      return readSeasonSync();
    },
    async readFactions() {
      return readFactionsSync();
    },
    async readMicroSeason(idx) {
      return readMicroSeasonSync(idx);
    },
    async lastChipWarAt() {
      return lastChipWarAtSync();
    },
    async applyChipWar(now) {
      if (!backend.season) return;
      if (backend.season.state === 'pending') {
        backend.season.state = 'active';
        backend.season.startedAt = now;
      }
      for (const row of backend.factions.values()) {
        if (row.pot > 0) {
          row.seasonScore += row.pot;
          row.scoreReachedAt = now;
        }
        row.pot = 0;
      }
    },
    async refreshDrill5() {
      const counts = drill5CountsSync();
      for (const row of backend.factions.values()) row.drill5Count = counts[row.id] ?? 0;
    },
    async insertChipWar(now) {
      backend.chipwars.push(now);
    },
    async ensureMicroSeason(idx, startedAt) {
      if (!backend.microseasons.has(idx)) {
        backend.microseasons.set(idx, { idx, startedAt, closedAt: null, winner: null, gains: emptyGains() });
      }
    },
    async addMicroSeasonGain(idx, faction, gain) {
      let row = backend.microseasons.get(idx);
      if (!row) {
        row = { idx, startedAt: MICROSEASON_ANCHOR_MS + idx * WEEK_MS, closedAt: null, winner: null, gains: emptyGains() };
        backend.microseasons.set(idx, row);
      }
      row.gains[faction] += gain;
    },
    async closeMicroSeason(idx, closedAt, winner) {
      const row = backend.microseasons.get(idx);
      if (row) {
        row.closedAt = closedAt;
        row.winner = winner;
      }
    },
    async drill5Counts() {
      return drill5CountsSync();
    },
    async closeSeason(now) {
      if (!backend.season) return;
      backend.season.state = 'ended';
      backend.season.endedAt = now;
    }
  };

  let tail: Promise<unknown> = Promise.resolve();

  return {
    async ensureSeason(now) {
      if (!backend.season) backend.season = { state: 'pending', createdAt: now, startedAt: null, endedAt: null };
    },
    async readSeason() {
      return readSeasonSync();
    },
    async readFactions() {
      return readFactionsSync();
    },
    async readMicroSeason(idx) {
      return readMicroSeasonSync(idx);
    },
    async lastClosedMicroSeason() {
      let best: MicroSeasonInfo | null = null;
      for (const row of backend.microseasons.values()) {
        if (row.closedAt === null) continue;
        if (
          best === null ||
          row.closedAt > (best.closedAt ?? 0) ||
          (row.closedAt === best.closedAt && row.idx > best.idx)
        ) {
          best = row;
        }
      }
      return best ? structuredClone(best) : null;
    },
    async lastChipWarAt() {
      return lastChipWarAtSync();
    },
    async listChipWars() {
      return [...backend.chipwars].sort((a, b) => a - b);
    },
    runExclusive<T>(fn: (tx: CompetitionTx) => Promise<T>): Promise<T> {
      const run = tail.then(() => fn(tx));
      tail = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    async snapshot(query: SnapshotQuery): Promise<SnapshotResult> {
      const inWindow = [...backend.players.values()].filter((stored) => {
        const at = stored.state.energyAt;
        return query.since === undefined ? at <= query.until : at > query.since && at <= query.until;
      });
      inWindow.sort((a, b) => b.state.energyAt - a.state.energyAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const page = inWindow.slice(query.offset, query.offset + query.limit);
      const rows: AdminPlayerRow[] = page.map((stored) => {
        const p = stateToProjections(stored.state);
        let logins30d = 0;
        for (const session of backend.sessions.values()) {
          if (session.playerId === stored.id && session.createdAt >= query.now - LOGIN_WINDOW_MS) logins30d += 1;
        }
        return {
          id: stored.id,
          name: stored.name,
          platform: stored.platform,
          faction: stored.faction,
          createdAt: stored.createdAt,
          lastActiveAt: p.lastActiveAt,
          drill: p.drill,
          pendingDrill: p.pendingDrill,
          radar: p.radar,
          processorAuto: p.processorAuto,
          processorSmelt: p.processorSmelt,
          storage: p.storage,
          reactor: p.reactor,
          comm: p.comm,
          teleport: p.teleport,
          totalMined: p.totalMined,
          totalStock: p.totalStock,
          rareMined: p.rareMined,
          minedByLevel: p.minedByLevel,
          stockByLevel: p.stockByLevel,
          processed: p.processed,
          deposited: p.deposited,
          contribution: p.contribution,
          dailyStreak: p.dailyStreak,
          dailyDay: p.dailyDay,
          dailyTaps: p.dailyTaps,
          dailyMined: p.dailyMined,
          dailyProcessed: p.dailyProcessed,
          dailyDeposited: p.dailyDeposited,
          dailyCommands: p.dailyCommands,
          enhancerCount: p.enhancerCount,
          enhancerPower: p.enhancerPower,
          weapons: p.weapons,
          logins30d
        };
      });
      return { total: inWindow.length, players: rows };
    }
  };
}
