import { FACTIONS, type FactionId } from '@novus/shared';
import type { FactionRow, MicroSeasonInfo, SeasonRow } from '../season';
import type { StoredPlayer } from './player-store';

export interface MemorySessionRecord {
  playerId: string;
  createdAt: number;
}

/**
 * Общее in-memory хранилище для тестовых адаптеров (PlayerStore, SessionStore,
 * CompetitionStore). Один экземпляр на приложение/тест; reset() возвращает пустое
 * состояние с тремя фракциями.
 */
export class MemoryBackend {
  readonly players = new Map<string, StoredPlayer>();
  readonly factions = new Map<FactionId, FactionRow>();
  readonly sessions = new Map<string, MemorySessionRecord>();
  readonly chipwars: number[] = [];
  readonly microseasons = new Map<number, MicroSeasonInfo>();
  season: SeasonRow | null = null;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.players.clear();
    this.sessions.clear();
    this.chipwars.length = 0;
    this.microseasons.clear();
    this.season = null;
    this.factions.clear();
    for (const id of FACTIONS) {
      this.factions.set(id, { id, pot: 0, seasonScore: 0, drill5Count: 0, scoreReachedAt: 0 });
    }
  }
}
