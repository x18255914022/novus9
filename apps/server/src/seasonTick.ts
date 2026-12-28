import type { Db } from './db';
import { runChipWar, type ClosedMicroSeason, type RankRow } from './season';

export interface ChipWarMessage {
  type: 'chipwar';
  ranking: RankRow[];
  microSeason?: ClosedMicroSeason | null;
}

/** Один тик сезона: запускает ЧВ и рассылает рейтинг, если ЧВ прошла или сезон закрылся. */
export function runSeasonTick(
  db: Db,
  now: number,
  broadcast: (message: ChipWarMessage) => void,
  onError: (error: unknown) => void = (error) => console.error('chip war tick failed:', error)
): void {
  try {
    const result = runChipWar(db, now);
    if (result.ran || result.ended) {
      const message: ChipWarMessage = { type: 'chipwar', ranking: result.ranking };
      if (result.microSeason) message.microSeason = result.microSeason;
      broadcast(message);
    }
  } catch (error) {
    onError(error);
  }
}
