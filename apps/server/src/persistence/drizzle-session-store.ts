import { and, eq, gte, lt } from 'drizzle-orm';
import { SESSION_TTL_MS } from '../config';
import type { Database } from './db/client';
import { sessions } from './db/schema';
import type { SessionStore } from './session-store';

export function createDrizzleSessionStore(db: Database): SessionStore {
  return {
    async create(playerId, tokenHash, now) {
      await db.transaction(async (tx) => {
        await tx.delete(sessions).where(lt(sessions.createdAt, now - SESSION_TTL_MS));
        await tx.insert(sessions).values({ tokenHash, playerId, createdAt: now }).onConflictDoNothing();
      });
    },

    async findPlayerId(tokenHash, now) {
      const rows = await db
        .select({ playerId: sessions.playerId })
        .from(sessions)
        .where(and(eq(sessions.tokenHash, tokenHash), gte(sessions.createdAt, now - SESSION_TTL_MS)))
        .limit(1);
      return rows[0]?.playerId ?? null;
    },

    async revoke(tokenHash) {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    }
  };
}
