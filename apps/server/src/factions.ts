import type { FactionId } from '@novus/shared';
import type { Db } from './db';

export interface FactionRow {
  id: FactionId;
  pot: number;
  seasonScore: number;
  drill5Count: number;
  scoreReachedAt: number;
}

export function read(db: Db): FactionRow[] {
  return (db.prepare('SELECT * FROM factions').all() as any[]).map((row) => ({
    id: row.id,
    pot: row.pot,
    seasonScore: row.season_score,
    drill5Count: row.drill5_count,
    scoreReachedAt: row.score_reached_at
  }));
}

export function addToPot(db: Db, faction: FactionId, units: number): void {
  db.prepare('UPDATE factions SET pot = pot + ? WHERE id = ?').run(units, faction);
}
