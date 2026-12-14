import { FACTIONS, PLACE_MULTIPLIER, SEASON_DRILL5_TARGET, SEASON_MAX_DAYS, type FactionId } from '@novus/shared';
import { nextChipWarAt } from './chipwar';
import type { Db } from './db';
import { read } from './factions';

export interface SeasonRow {
  state: 'active' | 'ended';
  startedAt: number;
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
  if (!row) return { state: 'active', startedAt: 0, endedAt: null };
  return { state: row.state, startedAt: row.started_at, endedAt: row.ended_at ?? null };
}

export function start(db: Db, now: number): void {
  db.prepare('INSERT OR IGNORE INTO season (id, state, started_at) VALUES (1, ?, ?)').run('active', now);
}

export function ranking(db: Db): RankRow[] {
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

/** Переносит котлы в сезонный зачёт. Запускается не чаще одного раза в сутки. */
export function runChipWar(db: Db, now: number): { ran: boolean; ranking: RankRow[] } {
  if (readSeason(db).state === 'ended') return { ran: false, ranking: ranking(db) };
  const last = db.prepare('SELECT MAX(ran_at) AS last FROM chipwars').get() as { last: number | null };
  const anchor = last.last ?? readSeason(db).startedAt;
  if (now < nextChipWarAt(anchor)) return { ran: false, ranking: ranking(db) };
  db.transaction(() => {
    db.prepare('UPDATE factions SET season_score = season_score + pot, score_reached_at = ? WHERE pot > 0').run(now);
    db.prepare('UPDATE factions SET pot = 0').run();
    db.prepare(
      'UPDATE factions SET drill5_count = (SELECT COUNT(*) FROM players WHERE faction = factions.id AND drill = 5)'
    ).run();
    db.prepare('INSERT INTO chipwars (ran_at) VALUES (?)').run(now);
  })();
  checkFinal(db, now);
  return { ran: true, ranking: ranking(db) };
}

export function checkFinal(db: Db, now: number): { ended: boolean } {
  if (readSeason(db).state === 'ended') return { ended: true };
  const rows = read(db);
  const everyone = FACTIONS.every((faction) => (rows.find((r) => r.id === faction)?.drill5Count ?? 0) >= SEASON_DRILL5_TARGET);
  const expired = now >= readSeason(db).startedAt + SEASON_MAX_DAYS * 24 * 3600 * 1000;
  if (!everyone && !expired) return { ended: false };
  db.prepare("UPDATE season SET state = 'ended', ended_at = ? WHERE id = 1").run(now);
  return { ended: true };
}
