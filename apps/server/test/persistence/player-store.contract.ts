import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPlayerState, type FactionId, type PlayerState } from '@novus/shared';
import type { PlayerStore, StoredPlayer } from '../../src/persistence/player-store';

export interface ContractEnv {
  store: PlayerStore;
  readPot(faction: FactionId): Promise<number>;
  newState(id: string, faction?: FactionId, at?: number): PlayerState;
}

export function runPlayerStoreContract(name: string, makeEnv: () => ContractEnv | Promise<ContractEnv>): void {
  describe(`контракт PlayerStore (${name})`, () => {
    it('создаёт игрока и находит его по платформе и uid', async () => {
      const { store, newState } = await makeEnv();
      const id = randomUUID();
      const state = newState(id, 'vortex', 1000);
      await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: state.name, faction: 'vortex', state }, 1000);
      const stored = await store.read(id);
      expect(stored).not.toBeNull();
      expect(stored!.state).toEqual(state);
      expect(stored!.platform).toBe('dev');
      expect(stored!.platformUid).toBe('uid-1');
      expect(stored!.name).toBe(state.name);
      expect(stored!.faction).toBe('vortex');
      expect(stored!.version).toBe(1);
      expect(stored!.createdAt).toBe(1000);
      expect(await store.findId('dev', 'uid-1')).toBe(id);
      expect(await store.findId('vk', 'uid-1')).toBeNull();
      expect(await store.findId('dev', 'other')).toBeNull();
    });

    it('повторное создание с тем же id или платформенным uid не падает и не перезаписывает', async () => {
      const { store, newState } = await makeEnv();
      const id = randomUUID();
      const original = newState(id, 'crystal', 0);
      await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: original.name, faction: 'crystal', state: original }, 0);
      await store.create(
        { id, platform: 'dev', platformUid: 'uid-1', name: 'Другое', faction: 'shadow', state: newState(id, 'shadow', 10) },
        10
      );
      expect((await store.read(id))!.state.faction).toBe('crystal');
      const otherId = randomUUID();
      await store.create(
        { id: otherId, platform: 'dev', platformUid: 'uid-1', name: 'Другое', faction: 'shadow', state: newState(otherId, 'shadow', 10) },
        10
      );
      expect(await store.read(otherId)).toBeNull();
      expect(await store.findId('dev', 'uid-1')).toBe(id);
    });

    it('update сохраняет состояние, растит версию и вызывает decide один раз', async () => {
      const { store, newState } = await makeEnv();
      const id = randomUUID();
      const state = newState(id, 'crystal', 0);
      await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: state.name, faction: 'crystal', state }, 0);
      const seen: StoredPlayer[] = [];
      const result = await store.update(id, (current) => {
        seen.push(current);
        return { state: { ...current.state, contribution: current.state.contribution + 7 }, data: { ok: true } };
      });
      expect(seen).toHaveLength(1);
      expect(seen[0].version).toBe(1);
      expect(result).not.toBeNull();
      expect(result!.player.contribution).toBe(7);
      expect(result!.data).toEqual({ ok: true });
      const stored = await store.read(id);
      expect(stored!.state.contribution).toBe(7);
      expect(stored!.version).toBe(2);
    });

    it('state: null не пишет состояние и не растит версию, но возвращает player и data', async () => {
      const { store, newState } = await makeEnv();
      const id = randomUUID();
      const state = newState(id, 'crystal', 0);
      await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: state.name, faction: 'crystal', state }, 0);
      const before = (await store.read(id))!;
      const result = await store.update(id, () => ({ state: null, data: 42 }));
      expect(result).not.toBeNull();
      expect(result!.player).toEqual(before.state);
      expect(result!.data).toBe(42);
      const after = (await store.read(id))!;
      expect(after.version).toBe(before.version);
      expect(after.state).toEqual(before.state);
    });

    it('update несуществующего игрока возвращает null и не вызывает decide', async () => {
      const { store } = await makeEnv();
      let called = false;
      const result = await store.update(randomUUID(), (current) => {
        called = true;
        return { state: current.state, data: 1 };
      });
      expect(result).toBeNull();
      expect(called).toBe(false);
      expect(await store.read(randomUUID())).toBeNull();
    });

    it('potDelta меняет котёл в той же операции update', async () => {
      const { store, readPot, newState } = await makeEnv();
      const id = randomUUID();
      const state = newState(id, 'crystal', 0);
      await store.create({ id, platform: 'dev', platformUid: 'uid-1', name: state.name, faction: 'crystal', state }, 0);
      const beforePot = await readPot('crystal');
      const result = await store.update(id, (current) => ({
        state: { ...current.state, contribution: current.state.contribution + 5 },
        data: undefined,
        potDelta: { faction: 'crystal', units: 25 }
      }));
      expect(result!.player.contribution).toBe(5);
      expect(await readPot('crystal')).toBe(beforePot + 25);
      expect((await store.read(id))!.version).toBe(2);
    });
  });
}
