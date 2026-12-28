import { FACTION_NAMES, MAX_DRILL_LEVEL, QUOTA_BY_LEVEL } from '@novus/shared';
import type { AdminPlayerRow, CompetitionStore, SnapshotQuery, SnapshotResult } from '../persistence/competition-store';
import {
  checkFinal,
  listChipWars,
  ranking,
  readMicroSeasonState,
  readSeason,
  runChipWar,
  start,
  type ChipWarResult,
  type FactionRow,
  type MicroSeasonState,
  type RankRow,
  type SeasonRow,
  type SeasonState
} from '../season';

export interface GameInfo {
  serverTime: number;
  season: { state: SeasonState; startedAt: number | null; endedAt: number | null };
  ranking: RankRow[];
  factions: FactionRow[];
  chipwars: { ranAt: number }[];
  constants: {
    factionNames: typeof FACTION_NAMES;
    quotaByLevel: typeof QUOTA_BY_LEVEL;
    maxDrillLevel: number;
  };
}

/** Доменный фасад соревновательных систем: сезон, фракции, ЧВ, микросезоны, админ-снапшот. */
export interface CompetitionService {
  start(now: number): Promise<void>;
  season(): Promise<SeasonRow>;
  ranking(): Promise<RankRow[]>;
  factions(): Promise<FactionRow[]>;
  microSeasonState(now: number): Promise<MicroSeasonState>;
  runChipWar(now: number): Promise<ChipWarResult>;
  checkFinal(now: number): Promise<{ ended: boolean }>;
  gameInfo(now: number): Promise<GameInfo>;
  snapshot(query: SnapshotQuery): Promise<SnapshotResult>;
}

export function createCompetitionService(store: CompetitionStore): CompetitionService {
  return {
    start: (now) => start(store, now),
    season: () => readSeason(store),
    ranking: () => ranking(store),
    factions: () => store.readFactions(),
    microSeasonState: (now) => readMicroSeasonState(store, now),
    runChipWar: (now) => runChipWar(store, now),
    checkFinal: (now) => checkFinal(store, now),
    async gameInfo(now) {
      const [season, rank, factions, chipwars] = await Promise.all([
        readSeason(store),
        ranking(store),
        store.readFactions(),
        listChipWars(store)
      ]);
      return {
        serverTime: now,
        // createdAt — внутренний якорь сервера: наружу отдаём только состояние сезона.
        season: { state: season.state, startedAt: season.startedAt, endedAt: season.endedAt },
        ranking: rank,
        factions,
        chipwars: chipwars.map((ranAt) => ({ ranAt })),
        constants: { factionNames: FACTION_NAMES, quotaByLevel: QUOTA_BY_LEVEL, maxDrillLevel: MAX_DRILL_LEVEL }
      };
    },
    snapshot: (query) => store.snapshot(query)
  };
}

export type { AdminPlayerRow, SnapshotQuery, SnapshotResult };
