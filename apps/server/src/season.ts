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
import type { Db } from './db';
import { read } from './factions';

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

function emptyGains(): Record<FactionId, number> {
  return { crystal: 0, vortex: 0, shadow: 0 };
}

function readMicroSeason(db: Db, idx: number): MicroSeasonInfo {
  const row = db
    .prepare('SELECT idx, started_at, closed_at, winner FROM microseasons WHERE idx = ?')
    .get(idx) as { idx: number; started_at: number; closed_at: number | null; winner: string | null } | undefined;
  const gains = emptyGains();
  if (row) {
    const gainRows = db
      .prepare('SELECT faction, gain FROM microseason_gains WHERE idx = ?')
      .all(idx) as { faction: string; gain: number }[];
    for (const gain of gainRows) {
      if (gain.faction in gains) gains[gain.faction as FactionId] = gain.gain;
    }
  }
  return {
    idx,
    startedAt: row?.started_at ?? MICROSEASON_ANCHOR_MS + idx * WEEK_MS,
    closedAt: row?.closed_at ?? null,
    winner: (row?.winner as FactionId | null) ?? null,
    gains
  };
}

function lastClosedMicroSeason(db: Db): MicroSeasonInfo | null {
  const row = db
    .prepare('SELECT idx FROM microseasons WHERE closed_at IS NOT NULL ORDER BY closed_at DESC, idx DESC LIMIT 1')
    .get() as { idx: number } | undefined;
  return row ? readMicroSeason(db, row.idx) : null;
}

function pickMicroSeasonWinner(db: Db, gains: Record<FactionId, number>): FactionId {
  const best = Math.max(...FACTIONS.map((faction) => gains[faction]));
  const tied = FACTIONS.filter((faction) => gains[faction] === best);
  if (tied.length === 1) return tied[0];
  // При равенстве — порядок сезонного рейтинга (зачёт, буры 5 ур., время достижения).
  const ranked = ranking(db).map((row) => row.faction);
  return ranked.find((faction) => tied.includes(faction)) ?? tied[0];
}

/** Состояние недельного микросезона для API: итоги текущего, победитель последнего закрытого. */
export function readMicroSeasonState(db: Db, now: number): MicroSeasonState {
  const current = readMicroSeason(db, microSeasonIndexOf(now));
  const closed = lastClosedMicroSeason(db);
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

export function readSeason(db: Db): SeasonRow {
  const row = db.prepare('SELECT * FROM season WHERE id = 1').get() as any;
  if (!row) return { state: 'pending', createdAt: 0, startedAt: null, endedAt: null };
  return { state: row.state, createdAt: row.created_at, startedAt: row.started_at ?? null, endedAt: row.ended_at ?? null };
}

/** Создаёт строку сезона. Сам сезон начинается не здесь, а с первой ЧВ. */
export function start(db: Db, now: number): void {
  db.prepare(`INSERT OR IGNORE INTO season (id, state, created_at) VALUES (1, 'pending', ?)`).run(now);
}

/** Места назначаются только после первой ЧВ: до неё сезон не начат. */
export function ranking(db: Db): RankRow[] {
  if (readSeason(db).state === 'pending') return [];
  const rows = read(db).sort((a, b) => {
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

function refreshDrill5(db: Db): void {
  db.prepare(
    'UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = ?)'
  ).run(MAX_DRILL_LEVEL);
}

/**
 * Переносит котлы в сезонный зачёт. Первая ЧВ после запуска начинает сезон.
 * Закрывающая субботняя ЧВ (17:00 UTC) дополнительно подводит итоги микросезона:
 * выигрывает фракция с максимальным приростом season_score за 7 зачётных ЧВ (Вс..Сб).
 */
export function runChipWar(
  db: Db,
  now: number
): { ran: boolean; ended: boolean; ranking: RankRow[]; microSeason: ClosedMicroSeason | null } {
  const season = readSeason(db);
  if (season.state === 'ended' || season.createdAt === 0) {
    return { ran: false, ended: false, ranking: ranking(db), microSeason: null };
  }
  const last = db.prepare('SELECT MAX(ran_at) AS last FROM chipwars').get() as { last: number | null };
  const anchor = last.last ?? season.createdAt;
  const scheduled = nextChipWarAt(anchor);
  if (now < scheduled) {
    // Сезон может закрыться между ЧВ: проверяем порог/дедлайн на каждом тике.
    const final = checkFinal(db, now);
    return { ran: false, ended: final.ended, ranking: ranking(db), microSeason: null };
  }
  let closed: ClosedMicroSeason | null = null;
  db.transaction(() => {
    const pots = db.prepare('SELECT id, pot FROM factions WHERE pot > 0').all() as { id: FactionId; pot: number }[];
    db.prepare(`UPDATE season SET state = 'active', started_at = ? WHERE id = 1 AND state = 'pending'`).run(now);
    db.prepare('UPDATE factions SET season_score = season_score + pot, score_reached_at = ? WHERE pot > 0').run(now);
    db.prepare('UPDATE factions SET pot = 0').run();
    refreshDrill5(db);
    db.prepare('INSERT INTO chipwars (ran_at) VALUES (?)').run(now);

    // Субботняя ЧВ закрывает микросезон, начавшийся прошлой субботой в 17:00 UTC:
    // её котёл входит в закрываемую неделю, текущий индекс уже следующий.
    const closing = weekdayOf(scheduled) === 5;
    const targetIdx = closing ? microSeasonIndexOf(scheduled - 1) : microSeasonIndexOf(scheduled);
    db.prepare('INSERT OR IGNORE INTO microseasons (idx, started_at) VALUES (?, ?)')
      .run(targetIdx, MICROSEASON_ANCHOR_MS + targetIdx * WEEK_MS);
    const addGain = db.prepare(
      `INSERT INTO microseason_gains (idx, faction, gain) VALUES (?, ?, ?)
       ON CONFLICT(idx, faction) DO UPDATE SET gain = gain + excluded.gain`
    );
    for (const row of pots) addGain.run(targetIdx, row.id, row.pot);
    if (closing) {
      const finished = readMicroSeason(db, targetIdx);
      const winner = pickMicroSeasonWinner(db, finished.gains);
      db.prepare('UPDATE microseasons SET closed_at = ?, winner = ? WHERE idx = ?')
        .run(scheduled, winner, targetIdx);
      const nextIdx = targetIdx + 1;
      db.prepare('INSERT OR IGNORE INTO microseasons (idx, started_at) VALUES (?, ?)')
        .run(nextIdx, MICROSEASON_ANCHOR_MS + nextIdx * WEEK_MS);
      closed = { idx: targetIdx, winner, closedAt: scheduled, gains: finished.gains };
    }
  })();
  // ЧВ на дедлайне должна успеть перенести котёл: финал проверяем после транзакции.
  const final = checkFinal(db, now);
  return { ran: true, ended: final.ended, ranking: ranking(db), microSeason: closed };
}

export function checkFinal(db: Db, now: number): { ended: boolean } {
  const season = readSeason(db);
  if (season.state === 'ended') return { ended: true };
  if (season.state !== 'active' || season.startedAt === null) return { ended: false };
  const counts = db
    .prepare('SELECT faction, COUNT(*) AS count FROM players WHERE drill = ? GROUP BY faction')
    .all(MAX_DRILL_LEVEL) as { faction: FactionId; count: number }[];
  const everyone = FACTIONS.every(
    (faction) => (counts.find((row) => row.faction === faction)?.count ?? 0) >= SEASON_DRILL5_TARGET
  );
  const expired = now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000;
  if (!everyone && !expired) return { ended: false };
  db.transaction(() => {
    refreshDrill5(db);
    db.prepare(`UPDATE season SET state = 'ended', ended_at = ? WHERE id = 1`).run(now);
  })();
  return { ended: true };
}
