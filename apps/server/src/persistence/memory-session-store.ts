import { SESSION_TTL_MS } from '../config';
import type { MemoryBackend } from './memory-backend';
import type { SessionStore } from './session-store';

export function createMemorySessionStore(backend: MemoryBackend): SessionStore {
  return {
    async create(playerId, tokenHash, now) {
      const cutoff = now - SESSION_TTL_MS;
      for (const [key, row] of backend.sessions) {
        if (row.createdAt < cutoff) backend.sessions.delete(key);
      }
      backend.sessions.set(tokenHash, { playerId, createdAt: now });
    },

    async findPlayerId(tokenHash, now) {
      const row = backend.sessions.get(tokenHash);
      if (!row || row.createdAt < now - SESSION_TTL_MS) return null;
      return row.playerId;
    },

    async revoke(tokenHash) {
      backend.sessions.delete(tokenHash);
    }
  };
}
