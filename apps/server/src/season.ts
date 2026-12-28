import {
  DAY_MS,
  FACTIONS,
  MAX_DRILL_LEVEL,
  MICROSEASON_ANCHOR_MS,
  PLACE_MULTIPLIER,
  SEASON_DRILL5_TARGET,
  SEASON_MAX_DAYS,
  WEEK_MS,
  isSunday,
  microSeasonIndexOf,
  weekdayOf,
  type FactionId
} from '@novus/shared';
import { nextChipWarAt } from './chipwar';
import type { CompetitionStore, CompetitionTx } from './persistence/competition-store';

export type SeasonState = 'pending' | 'active' | 'ended';

export interface SeasonRow {
  state: SeasonState;
  /** Время запуска сервера — якорь для первой ЧВ. */
  createdAt: number;
  /** Время первой ЧВ; null, пока сезон не начался. */
  startedAt: number | null;
  endedAt: number | null;
}

export interface RankRow {
  faction: FactionId;
  place: number;
  score: number;
  multiplier: number;
}

export interface FactionRow {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
  scoreReachedAt: number;
}

/** Итоги одного микросезона: прирост season_score по фракциям за 7 зачётных ЧВ. */
export interface MicroSeasonInfo {
  idx: number;
  startedAt: number;
  closedAt: number | null;
  winner: FactionId | null;
  gains: Record<FactionId, number>;
}

/** Недельное состояние для GET /api/season. */
export interface MicroSeasonState {
  idx: number;
  gains: Record<FactionId, number>;
  winner: FactionId | null;
  winnerClosedAt: number | null;
  winnerActive: boolean;
  /** 00:00 UTC следующих суток — момент смены дневного бонуса. */
  nextBonusAt: number;
}

/** Закрытый микросезон — для ответа runChipWar и WS-рассылки. */
export interface ClosedMicroSeason {
  idx: number;
  winner: FactionId;
  closedAt: number;
  gains: Record<FactionId, number>;
}

export interface ChipWarResult {
  ran: boolean;
  ended: boolean;
  ranking: RankRow[];
  microSeason: ClosedMicroSeason | null;
}

function emptyGains(): Record<FactionId, number> {
  return { crystal: 0, vortex: 0, shadow: 0 };
}

/**
 * Места по фракциям: очки зачёта, число буров 5 ур., затем время достижения очков.
 * До первой ЧВ (pending) мест нет.
 */
export function computeRanking(season: SeasonRow, factions: FactionRow[]): RankRow[] {
  if (season.state === 'pending') return [];
  const rows = [...factions].sort((a, b) => {
    if (b.seasonScore !== a.seasonScore) return b.seasonScore - a.seasonScore;
    if (b.drill5Count !== a.drill5Count) return b.drill5Count - a.drill5Count;
    return a.scoreReachedAt - b.scoreReachedAt;
  });
  return rows.map((row, index) => ({
    faction: row.id,
    place: index + 1,
    score: row.seasonScore,
    multiplier: PLACE_MULTIPLIER[index] ?? 1
  }));
}

function pickMicroSeasonWinner(ranking: RankRow[], gains: Record<FactionId, number>): FactionId {
  const best = Math.max(...FACTIONS.map((faction) => gains[faction]));
  const tied = FACTIONS.filter((faction) => gains[faction] === best);
  if (tied.length === 1) return tied[0];
  // При равенстве — порядок сезонного рейтинга (зачёт, буры 5 ур., время достижения).
  const ranked = ranking.map((row) => row.faction);
  return ranked.find((faction) => tied.includes(faction)) ?? tied[0];
}

/** Состояние недельного микросезона для API: итоги текущего, победитель последнего закрытого. */
export async function readMicroSeasonState(store: CompetitionStore, now: number): Promise<MicroSeasonState> {
  const [current, closed] = await Promise.all([store.readMicroSeason(microSeasonIndexOf(now)), store.lastClosedMicroSeason()]);
  const winner = closed?.winner ?? null;
  return {
    idx: current.idx,
    gains: current.gains,
    winner,
    winnerClosedAt: closed?.closedAt ?? null,
    winnerActive: winner !== null && isSunday(now),
    nextBonusAt: (Math.floor(now / DAY_MS) + 1) * DAY_MS
  };
}

export function readSeason(store: CompetitionStore): Promise<SeasonRow> {
  return store.readSeason();
}

/** Создаёт строку сезона. Сам сезон начинается не здесь, а с первой ЧВ. */
export async function start(store: CompetitionStore, now: number): Promise<void> {
  await store.ensureSeason(now);
}

export async function ranking(store: CompetitionStore): Promise<RankRow[]> {
  const [season, factions] = await Promise.all([store.readSeason(), store.readFactions()]);
  return computeRanking(season, factions);
}

export async function listChipWars(store: CompetitionStore): Promise<number[]> {
  return store.listChipWars();
}

async function checkFinalTx(tx: CompetitionTx, now: number): Promise<{ ended: boolean }> {
  const season = await tx.readSeason();
  if (season.state === 'ended') return { ended: true };
  if (season.state !== 'active' || season.startedAt === null) return { ended: false };
  const counts = await tx.drill5Counts();
  const everyone = FACTIONS.every((faction) => (counts[faction] ?? 0) >= SEASON_DRILL5_TARGET);
  const expired = now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000;
  if (!everyone && !expired) return { ended: false };
  await tx.refreshDrill5();
  await tx.closeSeason(now);
  return { ended: true };
}

export async function checkFinal(store: CompetitionStore, now: number): Promise<{ ended: boolean }> {
  return store.runExclusive((tx) => checkFinalTx(tx, now));
}

/**
 * Переносит котлы в сезонный зачёт. Первая ЧВ после запуска начинает сезон.
 * Закрывающая субботняя ЧВ (17:00 UTC) дополнительно подводит итоги микросезона:
 * выигрывает фракция с максимальным приростом season_score за 7 зачётных ЧВ (Вс..Сб).
 * Вся логика выполняется в одной транзакции под advisory-блокировкой.
 */
export async function runChipWar(store: CompetitionStore, now: number): Promise<ChipWarResult> {
  return store.runExclusive(async (tx) => {
    const season = await tx.readSeason();
    if (season.state === 'ended' || season.createdAt === 0) {
      return { ran: false, ended: false, ranking: computeRanking(season, await tx.readFactions()), microSeason: null };
    }
    const last = await tx.lastChipWarAt();
    const anchor = last ?? season.createdAt;
    const scheduled = nextChipWarAt(anchor);
    if (now < scheduled) {
      // Сезон может закрыться между ЧВ: проверяем порог/дедлайн на каждом тике.
      const final = await checkFinalTx(tx, now);
      const [freshSeason, factions] = await Promise.all([tx.readSeason(), tx.readFactions()]);
      return { ran: false, ended: final.ended, ranking: computeRanking(freshSeason, factions), microSeason: null };
    }
    const factionsBefore = await tx.readFactions();
    const pots = factionsBefore.filter((row) => row.pot > 0).map((row) => ({ faction: row.id, pot: row.pot }));

    // Субботняя ЧВ закрывает микросезон, начавшийся прошлой субботой в 17:00 UTC:
    // её котёл входит в закрываемую неделю, текущий индекс уже следующий.
    const closing = weekdayOf(scheduled) === 5;
    const targetIdx = closing ? microSeasonIndexOf(scheduled - 1) : microSeasonIndexOf(scheduled);

    await tx.applyChipWar(now);
    await tx.refreshDrill5();
    await tx.insertChipWar(now);
    await tx.ensureMicroSeason(targetIdx, MICROSEASON_ANCHOR_MS + targetIdx * WEEK_MS);
    for (const row of pots) await tx.addMicroSeasonGain(targetIdx, row.faction, row.pot);

    let closed: ClosedMicroSeason | null = null;
    if (closing) {
      const finished = await tx.readMicroSeason(targetIdx);
      const [freshSeason, freshFactions] = await Promise.all([tx.readSeason(), tx.readFactions()]);
      const winner = pickMicroSeasonWinner(computeRanking(freshSeason, freshFactions), finished.gains);
      await tx.closeMicroSeason(targetIdx, scheduled, winner);
      const nextIdx = targetIdx + 1;
      await tx.ensureMicroSeason(nextIdx, MICROSEASON_ANCHOR_MS + nextIdx * WEEK_MS);
      closed = { idx: targetIdx, winner, closedAt: scheduled, gains: finished.gains };
    }

    // ЧВ на дедлайне должна успеть перенести котёл: финал проверяем после неё.
    const final = await checkFinalTx(tx, now);
    const [finalSeason, finalFactions] = await Promise.all([tx.readSeason(), tx.readFactions()]);
    return { ran: true, ended: final.ended, ranking: computeRanking(finalSeason, finalFactions), microSeason: closed };
  });
}
