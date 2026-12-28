import { createPlayerState } from '@novus/shared';
import { MemoryBackend } from '../../src/persistence/memory-backend';
import { createMemoryPlayerStore } from '../../src/persistence/memory-player-store';
import { runPlayerStoreContract } from './player-store.contract';

runPlayerStoreContract('memory', () => {
  const backend = new MemoryBackend();
  const store = createMemoryPlayerStore(backend);
  return {
    store,
    readPot: async (faction) => backend.factions.get(faction)?.pot ?? 0,
    newState: (id, faction = 'crystal', at = 0) => createPlayerState(id, 'Тест', faction, at)
  };
});
