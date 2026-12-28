import type { PlayerStore } from './player-store';
import type { MemoryBackend } from './memory-backend';

/**
 * In-memory адаптер PlayerStore для тестов маршрутов и сервиса.
 * Глубокая копия (structuredClone) на входе и выходе исключает алиасинг состояния;
 * критические секции update() не содержат await и потому выполняются атомарно.
 */
export function createMemoryPlayerStore(backend: MemoryBackend): PlayerStore {
  return {
    async create(input, now) {
      for (const existing of backend.players.values()) {
        if (existing.id === input.id) return;
        if (existing.platform === input.platform && existing.platformUid === input.platformUid) return;
      }
      backend.players.set(input.id, {
        id: input.id,
        platform: input.platform,
        platformUid: input.platformUid,
        name: input.name,
        faction: input.faction,
        state: structuredClone(input.state),
        version: 1,
        createdAt: now
      });
    },

    async findId(platform, platformUid) {
      for (const existing of backend.players.values()) {
        if (existing.platform === platform && existing.platformUid === platformUid) return existing.id;
      }
      return null;
    },

    async read(playerId) {
      const row = backend.players.get(playerId);
      return row ? structuredClone(row) : null;
    },

    async update(playerId, decide) {
      const row = backend.players.get(playerId);
      if (!row) return null;
      const current = structuredClone(row);
      const decision = decide(current);
      if (decision.state !== null) {
        row.state = structuredClone(decision.state);
        row.name = decision.state.name;
        row.version += 1;
      }
      if (decision.potDelta) {
        const faction = backend.factions.get(decision.potDelta.faction);
        if (faction) faction.pot += decision.potDelta.units;
      }
      return { player: structuredClone(decision.state ?? current.state), data: decision.data };
    }
  };
}
