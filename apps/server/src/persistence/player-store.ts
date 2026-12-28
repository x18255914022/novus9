import type { FactionId, PlayerState } from '@novus/shared';

export type Platform = 'tg' | 'vk' | 'dev';

export interface StoredPlayer {
  id: string;
  platform: Platform;
  platformUid: string;
  name: string;
  faction: FactionId;
  state: PlayerState;
  version: number;
  createdAt: number;
}

export interface PlayerDecision<T> {
  /** Новое состояние; null — не писать (изменений нет). */
  state: PlayerState | null;
  data: T;
  /** Атомарное изменение котла в той же транзакции. */
  potDelta?: { faction: FactionId; units: number };
}

export interface CreatePlayerInput {
  id: string;
  platform: Platform;
  platformUid: string;
  name: string;
  faction: FactionId;
  state: PlayerState;
}

/**
 * Шов между игровым сервисом и хранилищем игрока.
 * update(): блокирует строку, читает состояние, синхронно вызывает decide и сохраняет
 * state/проекции/potDelta одной транзакцией. Возвращает null только если игрока нет;
 * при state === null UPDATE не выполняется (версия не растёт), но { player, data } возвращается.
 */
export interface PlayerStore {
  create(input: CreatePlayerInput, now: number): Promise<void>;
  findId(platform: Platform, platformUid: string): Promise<string | null>;
  update<T>(
    playerId: string,
    decide: (current: StoredPlayer) => PlayerDecision<T>
  ): Promise<{ player: PlayerState; data: T } | null>;
  read(playerId: string): Promise<StoredPlayer | null>;
}
