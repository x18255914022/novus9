import { and, eq, sql } from 'drizzle-orm';
import type { PlayerState } from '@novus/shared';
import type { Database } from './db/client';
import { factions, players } from './db/schema';
import { isUuid, playerFromRow } from './mapping';
import type { PlayerDecision, PlayerStore, StoredPlayer } from './player-store';
import { stateToProjections } from './projections';

/**
 * PostgreSQL/Drizzle адаптер PlayerStore. update() — короткая транзакция с
 * SELECT … FOR UPDATE по строке игрока: decide() вызывается синхронно под
 * блокировкой, затем одним UPDATE пишутся state, проекции и version + 1;
 * potDelta меняет котёл фракции в той же транзакции.
 */
export function createDrizzlePlayerStore(db: Database): PlayerStore {
  return {
    async create(input, now) {
      await db
        .insert(players)
        .values({
          id: input.id,
          platform: input.platform,
          platformUid: input.platformUid,
          name: input.name,
          faction: input.faction,
          state: input.state,
          version: 1,
          createdAt: now,
          updatedAt: now,
          ...stateToProjections(input.state)
        })
        .onConflictDoNothing();
    },

    async findId(platform, platformUid) {
      const rows = await db
        .select({ id: players.id })
        .from(players)
        .where(and(eq(players.platform, platform), eq(players.platformUid, platformUid)))
        .limit(1);
      return rows[0]?.id ?? null;
    },

    async read(playerId) {
      if (!isUuid(playerId)) return null;
      const rows = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
      return rows[0] ? playerFromRow(rows[0]) : null;
    },

    async update<T>(
      playerId: string,
      decide: (current: StoredPlayer) => PlayerDecision<T>
    ): Promise<{ player: PlayerState; data: T } | null> {
      if (!isUuid(playerId)) return null;
      return db.transaction(async (tx) => {
        const rows = await tx.select().from(players).where(eq(players.id, playerId)).for('update');
        if (rows.length === 0) return null;
        const current = playerFromRow(rows[0]);
        const decision = decide(current);
        if (decision.state !== null) {
          await tx
            .update(players)
            .set({
              state: decision.state,
              name: decision.state.name,
              ...stateToProjections(decision.state),
              version: sql`${players.version} + 1`,
              updatedAt: Date.now()
            })
            .where(eq(players.id, playerId));
        }
        if (decision.potDelta) {
          await tx
            .update(factions)
            .set({ pot: sql`${factions.pot} + ${decision.potDelta.units}` })
            .where(eq(factions.id, decision.potDelta.faction));
        }
        return { player: decision.state ?? current.state, data: decision.data };
      });
    }
  };
}
