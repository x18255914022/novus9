import type { FactionId } from '@novus/shared';
import type { FactionRow, MicroSeasonInfo, SeasonRow } from '../season';

/** Строка ответа /api/admin/snapshot (контракт с apps/admin/server/upstream.ts). */
export interface AdminPlayerRow {
  id: string;
  name: string;
  platform: string;
  faction: string;
  createdAt: number;
  lastActiveAt: number;
  drill: number;
  pendingDrill: number;
  radar: number;
  processorAuto: number;
  processorSmelt: number;
  storage: number;
  reactor: number;
  comm: number;
  teleport: number;
  totalMined: number;
  totalStock: number;
  rareMined: number;
  minedByLevel: Record<string, number>;
  stockByLevel: Record<string, number>;
  processed: number;
  deposited: number;
  contribution: number;
  dailyStreak: number;
  dailyDay: number;
  dailyTaps: number;
  dailyMined: number;
  dailyProcessed: number;
  dailyDeposited: number;
  dailyCommands: number;
  enhancerCount: number;
  enhancerPower: number;
  weapons: string[];
  logins30d: number;
}

export interface SnapshotQuery {
  since?: number;
  until: number;
  limit: number;
  offset: number;
  now: number;
}

export interface SnapshotResult {
  total: number;
  players: AdminPlayerRow[];
}

/** Примитивы, доступные внутри одной транзакции с advisory-блокировкой ЧВ. */
export interface CompetitionTx {
  readSeason(): Promise<SeasonRow>;
  readFactions(): Promise<FactionRow[]>;
  readMicroSeason(idx: number): Promise<MicroSeasonInfo>;
  lastChipWarAt(): Promise<number | null>;
  /** pending→active + started_at=now; котлы pot>0 переносятся в season_score (score_reached_at=now); pot=0. */
  applyChipWar(now: number): Promise<void>;
  refreshDrill5(): Promise<void>;
  insertChipWar(now: number): Promise<void>;
  ensureMicroSeason(idx: number, startedAt: number): Promise<void>;
  addMicroSeasonGain(idx: number, faction: FactionId, gain: number): Promise<void>;
  closeMicroSeason(idx: number, closedAt: number, winner: FactionId): Promise<void>;
  drill5Counts(): Promise<Record<FactionId, number>>;
  closeSeason(now: number): Promise<void>;
}

/**
 * Хранилище соревновательных данных: фракции, сезон, ЧВ, микросезоны.
 * runExclusive() выполняет переданную функцию в одной транзакции под межпроцессной
 * блокировкой (PostgreSQL: pg_advisory_xact_lock; memory: очередь промисов), поэтому
 * два инстанса не проведут ЧВ дважды.
 */
export interface CompetitionStore {
  ensureSeason(now: number): Promise<void>;
  readSeason(): Promise<SeasonRow>;
  readFactions(): Promise<FactionRow[]>;
  readMicroSeason(idx: number): Promise<MicroSeasonInfo>;
  lastClosedMicroSeason(): Promise<MicroSeasonInfo | null>;
  lastChipWarAt(): Promise<number | null>;
  listChipWars(): Promise<number[]>;
  runExclusive<T>(fn: (tx: CompetitionTx) => Promise<T>): Promise<T>;
  snapshot(query: SnapshotQuery): Promise<SnapshotResult>;
}
