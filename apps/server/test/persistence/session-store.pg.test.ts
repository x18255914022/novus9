import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPlayerState } from '@novus/shared';
import { SESSION_TTL_MS } from '../../src/config';
import { sessions } from '../../src/persistence/db/schema';
import { createDrizzlePlayerStore } from '../../src/persistence/drizzle-player-store';
import { createDrizzleSessionStore } from '../../src/persistence/drizzle-session-store';
import { hashSessionToken } from '../../src/persistence/session-store';
import { hasTestDatabase, withTestDb, type TestDb } from '../helpers/pg';

describe.skipIf(!hasTestDatabase)('SessionStore (Postgres)', () => {
  let testDb!: TestDb;
  beforeAll(async () => {
    testDb = await withTestDb();
  });
  afterAll(async () => {
    await testDb.close();
  });
  beforeEach(async () => {
    await testDb.reset();
  });

  async function seedPlayer(): Promise<string> {
    const id = randomUUID();
    const state = createPlayerState(id, 'Тест', 'crystal', 0);
    await createDrizzlePlayerStore(testDb.db).create(
      { id, platform: 'dev', platformUid: `u-${id}`, name: state.name, faction: 'crystal', state },
      0
    );
    return id;
  }

  it('хранит sha256 токена и находит игрока', async () => {
    const store = createDrizzleSessionStore(testDb.db);
    const id = await seedPlayer();
    const hash = hashSessionToken('raw-token');
    await store.create(id, hash, 1000);
    expect(await store.findPlayerId(hash, 1000)).toBe(id);
    expect(await store.findPlayerId('raw-token', 1000)).toBeNull();
    const rows = await testDb.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hash);
    expect(rows[0].tokenHash).not.toBe('raw-token');
  });

  it('истёкшая сессия не находится, а создание новой чистит старые', async () => {
    const store = createDrizzleSessionStore(testDb.db);
    const id = await seedPlayer();
    const oldHash = hashSessionToken('old');
    await store.create(id, oldHash, 0);
    expect(await store.findPlayerId(oldHash, SESSION_TTL_MS)).toBe(id);
    expect(await store.findPlayerId(oldHash, SESSION_TTL_MS + 1)).toBeNull();
    const newHash = hashSessionToken('new');
    await store.create(id, newHash, SESSION_TTL_MS + 1);
    const rows = await testDb.db.select().from(sessions);
    expect(rows.map((row) => row.tokenHash)).toEqual([newHash]);
  });

  it('revoke удаляет сессию', async () => {
    const store = createDrizzleSessionStore(testDb.db);
    const id = await seedPlayer();
    const hash = hashSessionToken('revoke-me');
    await store.create(id, hash, 1000);
    await store.revoke(hash);
    expect(await store.findPlayerId(hash, 1000)).toBeNull();
  });
});
