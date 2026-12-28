import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createPlayerState, oreKey, type FactionId, type PlayerState } from '@novus/shared';
import { hashSessionToken } from '../src/persistence/session-store';
import { buildTestApp, type TestApp } from './helpers/app';

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 86_400_000;

/** Эталон контракта AdminPlayerRow из apps/admin/server/upstream.ts. */
const ADMIN_PLAYER_FIELDS = [
  'id',
  'name',
  'platform',
  'faction',
  'createdAt',
  'lastActiveAt',
  'drill',
  'pendingDrill',
  'radar',
  'processorAuto',
  'processorSmelt',
  'storage',
  'reactor',
  'comm',
  'teleport',
  'totalMined',
  'totalStock',
  'rareMined',
  'minedByLevel',
  'stockByLevel',
  'processed',
  'deposited',
  'contribution',
  'dailyStreak',
  'dailyDay',
  'dailyTaps',
  'dailyMined',
  'dailyProcessed',
  'dailyDeposited',
  'dailyCommands',
  'enhancerCount',
  'enhancerPower',
  'weapons',
  'logins30d'
] as const;

function setup(adminToken?: string) {
  return buildTestApp({ clock: NOW, adminToken });
}

async function seed(
  t: TestApp,
  faction: FactionId,
  createdAt: number,
  energyAt: number,
  patch: Partial<PlayerState> = {}
): Promise<string> {
  const id = randomUUID();
  const name = `Игрок ${id}`;
  const state: PlayerState = { ...createPlayerState(id, name, faction, 0), drill: 2, energyAt, ...patch };
  await t.players.create({ id, platform: 'dev', platformUid: id, name, faction, state }, createdAt);
  return id;
}

describe('админ-API', () => {
  it('без токена отвечает 401', async () => {
    const t = setup('secret');
    expect((await request(t.app).get('/api/admin/game')).status).toBe(401);
  });

  it('с чужим токеном отвечает 401', async () => {
    const t = setup('secret');
    const res = await request(t.app).get('/api/admin/game').set('Authorization', 'Bearer other');
    expect(res.status).toBe(401);
  });

  it('когда токен не настроен, отвечает 503', async () => {
    const t = setup(undefined);
    const res = await request(t.app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(503);
  });

  it('с верным токеном отдаёт состояние игры', async () => {
    const t = setup('secret');
    const res = await request(t.app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.factions).toHaveLength(3);
    expect(res.body.season.state).toBe('pending');
    expect(res.body.ranking).toEqual([]);
  });

  it('снапшот отдаёт всех игроков', async () => {
    const t = setup('secret');
    const oldId = await seed(t, 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    const freshId = await seed(t, 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(t.app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.players).toHaveLength(2);
    expect(res.body.players[0].id).toBe(freshId);
    expect(res.body.players[1].id).toBe(oldId);
    expect(res.body.players[0].drill).toBe(2);
  });

  it('фильтр since отсекает неактивных', async () => {
    const t = setup('secret');
    await seed(t, 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    const freshId = await seed(t, 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(t.app).get(`/api/admin/snapshot?since=${NOW - 3600_000}`).set('Authorization', 'Bearer secret');
    expect(res.body.players.map((p: { id: string }) => p.id)).toEqual([freshId]);
    expect(res.body.total).toBe(1);
  });

  it('limit и offset режут страницу', async () => {
    const t = setup('secret');
    await seed(t, 'crystal', NOW - DAY, NOW);
    await seed(t, 'crystal', NOW - DAY, NOW);
    const res = await request(t.app).get('/api/admin/snapshot?limit=1&offset=1').set('Authorization', 'Bearer secret');
    expect(res.body.players).toHaveLength(1);
    expect(res.body.total).toBe(2);
  });

  it('в ответе нет platform_uid', async () => {
    const t = setup('secret');
    await seed(t, 'shadow', NOW, NOW);
    const res = await request(t.app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.body.players[0].platform_uid).toBeUndefined();
    expect(res.body.players[0].platform).toBe('dev');
  });

  it('окно until ограничивает выборку', async () => {
    const t = setup('secret');
    await seed(t, 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    const freshId = await seed(t, 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(t.app)
      .get(`/api/admin/snapshot?since=${NOW - 3600_000}&until=${NOW}`)
      .set('Authorization', 'Bearer secret');
    expect(res.body.players.map((player: { id: string }) => player.id)).toEqual([freshId]);
    expect(res.body.until).toBe(NOW);
  });

  it('некорректные числа отвечают 400, а не 500', async () => {
    const t = setup('secret');
    for (const query of ['limit=1.5', 'offset=1.5', 'since=abc', 'until=abc']) {
      const res = await request(t.app).get(`/api/admin/snapshot?${query}`).set('Authorization', 'Bearer secret');
      expect(res.status, query).toBe(400);
    }
  });

  it('снапшот отдаёт проекции состояния и logins30d за 30 дней', async () => {
    const t = setup('secret');
    const id = await seed(t, 'crystal', NOW - 5 * DAY, NOW, {
      drill: 2,
      pendingDrill: 1,
      radar: 2,
      processor: { auto: 3, smelt: 2 },
      structures: { storage: 4, reactor: 2, comm: 3, teleport: 5 },
      mined: { [oreKey(1, 'red')]: 10, [oreKey(1, 'rare')]: 5, [oreKey(2, 'blue')]: 7 },
      stock: { [oreKey(1, 'red')]: 3 },
      processed: 4,
      deposited: 9,
      contribution: 12,
      daily: {
        day: 3,
        taps: 15,
        mined: 22,
        processed: 4,
        deposited: 9,
        commandsClaimed: 1,
        contracts: [],
        streak: 2,
        lastCompletedDay: 2
      },
      enhancers: [
        { id: 'e1', type: 'might', level: 2, slot: null },
        { id: 'e2', type: 'flow', level: 1, slot: 0 }
      ],
      weapons: ['crystal-cutter']
    });
    await t.sessions.create(id, hashSessionToken('recent-token'), NOW - 1000);
    // Старая сессия создана вне 30-дневного окна и не должна попасть в logins30d.
    await t.sessions.create(id, hashSessionToken('old-token'), NOW - 31 * DAY);
    const res = await request(t.app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    const row = res.body.players[0];
    expect(row.id).toBe(id);
    expect(row.logins30d).toBe(1);
    expect(row).toMatchObject({
      drill: 2,
      pendingDrill: 1,
      radar: 2,
      processorAuto: 3,
      processorSmelt: 2,
      storage: 4,
      reactor: 2,
      comm: 3,
      teleport: 5,
      lastActiveAt: NOW,
      totalMined: 22,
      totalStock: 3,
      rareMined: 5,
      minedByLevel: { '1': 15, '2': 7 },
      stockByLevel: { '1': 3 },
      processed: 4,
      deposited: 9,
      contribution: 12,
      dailyStreak: 2,
      dailyDay: 3,
      dailyTaps: 15,
      dailyMined: 22,
      dailyProcessed: 4,
      dailyDeposited: 9,
      dailyCommands: 1,
      enhancerCount: 2,
      enhancerPower: 3,
      weapons: ['crystal-cutter']
    });
  });

  it('AdminPlayerRow снапшота совпадает по набору и типам полей с контрактом админки', async () => {
    const source = readFileSync(new URL('../../admin/server/upstream.ts', import.meta.url), 'utf8');
    const block = source.match(/export interface AdminPlayerRow \{([\s\S]*?)\n\}/)?.[1] ?? '';
    const upstreamFields = [...block.matchAll(/^\s*([A-Za-z0-9_]+):/gm)].map((match) => match[1]);
    expect(upstreamFields).toEqual([...ADMIN_PLAYER_FIELDS]);

    const t = setup('secret');
    await seed(t, 'shadow', NOW, NOW);
    const res = await request(t.app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    const row = res.body.players[0] as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual([...ADMIN_PLAYER_FIELDS].sort());
    const stringFields = ['id', 'name', 'platform', 'faction'];
    const numberFields = [
      'createdAt',
      'lastActiveAt',
      'drill',
      'pendingDrill',
      'radar',
      'processorAuto',
      'processorSmelt',
      'storage',
      'reactor',
      'comm',
      'teleport',
      'totalMined',
      'totalStock',
      'rareMined',
      'processed',
      'deposited',
      'contribution',
      'dailyStreak',
      'dailyDay',
      'dailyTaps',
      'dailyMined',
      'dailyProcessed',
      'dailyDeposited',
      'dailyCommands',
      'enhancerCount',
      'enhancerPower',
      'logins30d'
    ];
    for (const field of stringFields) expect(typeof row[field], field).toBe('string');
    for (const field of numberFields) expect(typeof row[field], field).toBe('number');
    for (const field of ['minedByLevel', 'stockByLevel']) {
      expect(typeof row[field], field).toBe('object');
      expect(row[field], field).not.toBeNull();
      expect(Array.isArray(row[field]), field).toBe(false);
    }
    expect(Array.isArray(row.weapons)).toBe(true);
  });
});
