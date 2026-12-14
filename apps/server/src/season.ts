import { FACTIONS, MAX_DRILL_LEVEL, PLACE_MULTIPLIER, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, type FactionId } from '@novus/shared';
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

/** Переносит котлы в сезонный зачёт. Первая ЧВ после запуска начинает сезон. */
export function runChipWar(db: Db, now: number): { ran: boolean; ranking: RankRow[] } {
  const season = readSeason(db);
  if (season.state === 'ended' || season.createdAt === 0) return { ran: false, ranking: ranking(db) };
  const last = db.prepare('SELECT MAX(ran_at) AS last FROM chipwars').get() as { last: number | null };
  const anchor = last.last ?? season.createdAt;
  if (now < nextChipWarAt(anchor)) return { ran: false, ranking: ranking(db) };
  db.transaction(() => {
    db.prepare(`UPDATE season SET state = 'active', started_at = ? WHERE id = 1 AND state = 'pending'`).run(now);
    db.prepare('UPDATE factions SET season_score = season_score + pot, score_reached_at = ? WHERE pot > 0').run(now);
    db.prepare('UPDATE factions SET pot = 0').run();
    db.prepare(
      'UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = ?)'
    ).run(MAX_DRILL_LEVEL);
    db.prepare('INSERT INTO chipwars (ran_at) VALUES (?)').run(now);
  })();
  checkFinal(db, now);
  return { ran: true, ranking: ranking(db) };
}

export function checkFinal(db: Db, now: number): { ended: boolean } {
  const season = readSeason(db);
  if (season.state === 'ended') return { ended: true };
  if (season.state !== 'active' || season.startedAt === null) return { ended: false };
  const rows = read(db);
  const everyone = FACTIONS.every((faction) => (rows.find((r) => r.id === faction)?.drill5Count ?? 0) >= SEASON_DRILL5_TARGET);
  const expired = now >= season.startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000;
  if (!everyone && !expired) return { ended: false };
  db.prepare(`UPDATE season SET state = 'ended', ended_at = ? WHERE id = 1`).run(now);
  return { ended: true };
}
