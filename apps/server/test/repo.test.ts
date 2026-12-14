import { describe, expect, it } from 'vitest';
import { createPlayerState, oreKey, type Enhancer, type PlayerState } from '@novus/shared';
import { openDb } from '../src/db';
import { createPlayer, createSession, findPlayerId, load, playerIdByToken, save } from '../src/repo';

describe('репозиторий', () => {
  it('создаёт игрока и читает его обратно', () => {
    const db = openDb(':memory:');
    const created = createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'vortex', 1000);
    expect(load(db, 'p1')).toEqual(created);
    expect(findPlayerId(db, 'dev', 'uid1')).toBe('p1');
    expect(findPlayerId(db, 'vk', 'uid1')).toBeNull();
  });

  it('сохраняет руду, сооружения, усилители, приказы и оружие', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    const enhancer: Enhancer = { id: 'e1', type: 'might', level: 2, slot: 0 };
    const state: PlayerState = {
      ...createPlayerState('p1', 'Старатель', 'crystal', 0),
      drill: 2,
      pendingDrill: 3,
      mined: { [oreKey(1, 'red')]: 150 },
      stock: { [oreKey(1, 'red')]: 50 },
      energy: 42.5,
      structures: { storage: 2, reactor: 3, comm: 1, teleport: 4 },
      enhancers: [enhancer],
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 100, progress: 20, rewardContribution: 5, rewardEnergy: 100, expiresAt: 5000, accepted: true }
      ],
      contribution: 17,
      processed: 30,
      deposited: 200,
      weapons: ['crystal-cutter'],
      autoTap: false
    };
    save(db, state);
    expect(load(db, 'p1')).toEqual(state);
  });

  it('сессия связывает токен с игроком', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'shadow', 0);
    createSession(db, 'tok', 'p1', 0);
    expect(playerIdByToken(db, 'tok')).toBe('p1');
    expect(playerIdByToken(db, 'nope')).toBeNull();
  });
});
