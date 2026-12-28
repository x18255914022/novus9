import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDailyState, createPlayerState, generateContracts, oreKey, type Enhancer, type PlayerState } from '@novus/shared';
import { SESSION_TTL_MS } from '../src/config';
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
      processor: { auto: 3, smelt: 2 },
      buildReadyAt: { storage: 5000, 'processor-auto': 7000 },
      drillReadyAt: 6000,
      autoProcess: { level: 2, color: 'red' },
      autoProcessAt: 8000,
      daily: createDailyState(0, 2),
      radar: 2,
      enhancers: [enhancer],
      commands: [
        { id: 'c1', kind: 'mine', color: 'red', oreLevel: 1, target: 100, progress: 20, rewardContribution: 5, rewardEnergy: 100, expiresAt: 5000, accepted: true }
      ],
      contribution: 17,
      processed: 30,
      deposited: 200,
      weapons: ['crystal-cutter'],
      autoTap: false,
      autoScan: false,
      veins: [
        { spot: 1, tapsLeft: 4, maxTaps: 9 },
        { spot: 3, tapsLeft: 12, maxTaps: 40, big: true },
        { spot: 4, tapsLeft: 5, maxTaps: 6, color: 'green' }
      ]
    };
    save(db, state);
    expect(load(db, 'p1')).toEqual(state);
  });

  it('мигрирует старую станцию processor в ветку auto и убирает её из structures', () => {
    const dir = mkdtempSync(join(tmpdir(), 'novus-'));
    const file = join(dir, 'old.sqlite');
    const old = new Database(file);
    old.exec(`
    CREATE TABLE players (id TEXT PRIMARY KEY, platform TEXT NOT NULL, platform_uid TEXT NOT NULL, name TEXT NOT NULL, faction TEXT NOT NULL,
      drill INTEGER NOT NULL DEFAULT 0, pending_drill INTEGER NOT NULL DEFAULT 0, energy REAL NOT NULL DEFAULT 0, energy_at INTEGER NOT NULL,
      auto_tap_at INTEGER NOT NULL, last_command_at INTEGER NOT NULL, auto_tap INTEGER NOT NULL DEFAULT 1, contribution INTEGER NOT NULL DEFAULT 0,
      processed INTEGER NOT NULL DEFAULT 0, deposited INTEGER NOT NULL DEFAULT 0, radar INTEGER NOT NULL DEFAULT 1, auto_scan INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL, UNIQUE (platform, platform_uid));
    CREATE TABLE structures (player_id TEXT NOT NULL, structure TEXT NOT NULL, level INTEGER NOT NULL, PRIMARY KEY (player_id, structure));
    INSERT INTO players (id, platform, platform_uid, name, faction, energy_at, auto_tap_at, last_command_at, created_at)
      VALUES ('p1', 'dev', 'u1', 'Старатель', 'crystal', 0, 0, 0, 0);
    INSERT INTO structures (player_id, structure, level) VALUES ('p1', 'processor', 3), ('p1', 'storage', 2);
  `);
    old.close();
    const db = openDb(file);
    const loaded = load(db, 'p1');
    expect(loaded.processor).toEqual({ auto: 3, smelt: 1 });
    expect(loaded.structures.storage).toBe(2);
    expect(db.prepare("SELECT 1 FROM structures WHERE structure = 'processor'").get()).toBeUndefined();
  });

  it('битый JSON в дневных контрактах и авто-переработке не роняет загрузку', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    db.prepare("UPDATE players SET daily_contracts = '{битый', auto_process = '{битый' WHERE id = 'p1'").run();
    const loaded = load(db, 'p1');
    expect(loaded.daily.contracts).toEqual(generateContracts(0));
    expect(loaded.autoProcess).toBeNull();
  });

  it('валидный JSON неверной формы заменяется значениями по умолчанию', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'crystal', 0);
    for (const raw of ['null', '123', '{}']) {
      db.prepare('UPDATE players SET daily_contracts = ?, auto_process = ? WHERE id = ?').run(raw, raw, 'p1');
      const loaded = load(db, 'p1');
      expect(loaded.daily.contracts, `raw=${raw}`).toEqual(generateContracts(0));
      expect(loaded.autoProcess, `raw=${raw}`).toBeNull();
    }
    db.prepare('UPDATE players SET auto_process = ? WHERE id = ?').run(JSON.stringify({ mode: 'auto' }), 'p1');
    expect(load(db, 'p1').autoProcess).toEqual({ mode: 'auto' });
  });

  it('сессия связывает токен с игроком', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'shadow', 0);
    createSession(db, 'tok', 'p1', 0);
    expect(playerIdByToken(db, 'tok')).toBe('p1');
    expect(playerIdByToken(db, 'nope')).toBeNull();
  });

  it('просроченная сессия не принимается, а новая чистит старые', () => {
    const db = openDb(':memory:');
    createPlayer(db, 'p1', 'dev', 'uid1', 'Старатель', 'shadow', 0);
    createSession(db, 'old', 'p1', 0);
    expect(playerIdByToken(db, 'old', SESSION_TTL_MS)).toBe('p1');
    expect(playerIdByToken(db, 'old', SESSION_TTL_MS + 1)).toBeNull();
    createSession(db, 'new', 'p1', SESSION_TTL_MS + 1);
    expect(db.prepare('SELECT token FROM sessions ORDER BY token').all()).toEqual([{ token: 'new' }]);
  });

  it('создаёт индексы для подсчёта буров и очистки сессий', () => {
    const db = openDb(':memory:');
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map(
      (row) => row.name
    );
    expect(indexes).toEqual(expect.arrayContaining(['idx_players_faction_drill', 'idx_sessions_created_at']));
  });
});
