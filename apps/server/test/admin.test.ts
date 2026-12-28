import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@novus/shared';
import { buildSnapshotSql } from '../src/admin';
import { createApp } from '../src/app';
import { openDb, type Db } from '../src/db';
import { TokenBucket } from '../src/limiter';

const NOW = Date.UTC(2026, 0, 15, 12);
const DAY = 86_400_000;

function setup(adminToken?: string) {
  const db = openDb(':memory:');
  const app = createApp({
    db,
    config: { tgBotToken: '', vkAppSecret: '', desantSecret: '', secondGameUrl: '', allowDevAuth: true, adminToken },
    rng: mulberry32(1),
    now: () => NOW,
    hub: { broadcast() {}, add() {} },
    limiter: new TokenBucket(20)
  });
  return { app, db };
}

function seedPlayer(db: Db, id: string, faction: string, createdAt: number, energyAt: number): void {
  db.prepare(
    `INSERT INTO players (id, platform, platform_uid, name, faction, drill, energy_at, auto_tap_at, last_command_at, created_at)
     VALUES (?, 'test', ?, ?, ?, 2, ?, 0, 0, ?)`
  ).run(id, id, `Игрок ${id}`, faction, energyAt, createdAt);
}

describe('админ-API', () => {
  it('без токена отвечает 401', async () => {
    const { app } = setup('secret');
    expect((await request(app).get('/api/admin/game')).status).toBe(401);
  });

  it('с чужим токеном отвечает 401', async () => {
    const { app } = setup('secret');
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer other');
    expect(res.status).toBe(401);
  });

  it('когда токен не настроен, отвечает 503', async () => {
    const { app } = setup(undefined);
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(503);
  });

  it('с верным токеном отдаёт состояние игры', async () => {
    const { app } = setup('secret');
    const res = await request(app).get('/api/admin/game').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.factions).toHaveLength(3);
    expect(res.body.season.state).toBe('pending');
    expect(res.body.ranking).toEqual([]);
  });

  it('снапшот отдаёт всех игроков', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'p2', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(200);
    expect(res.body.players).toHaveLength(2);
    expect(res.body.players[0].drill).toBe(2);
  });

  it('фильтр since отсекает неактивных', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'old', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'fresh', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app).get(`/api/admin/snapshot?since=${NOW - 3600_000}`).set('Authorization', 'Bearer secret');
    expect(res.body.players.map((p: { id: string }) => p.id)).toEqual(['fresh']);
    expect(res.body.total).toBe(1);
  });

  it('limit и offset режут страницу', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'crystal', NOW - DAY, NOW);
    seedPlayer(db, 'p2', 'crystal', NOW - DAY, NOW);
    const res = await request(app).get('/api/admin/snapshot?limit=1&offset=1').set('Authorization', 'Bearer secret');
    expect(res.body.players).toHaveLength(1);
    expect(res.body.total).toBe(2);
  });

  it('в ответе нет platform_uid', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'p1', 'shadow', NOW, NOW);
    const res = await request(app).get('/api/admin/snapshot').set('Authorization', 'Bearer secret');
    expect(res.body.players[0].platform_uid).toBeUndefined();
    expect(res.body.players[0].platform).toBe('test');
  });

  it('окно until ограничивает выборку', async () => {
    const { app, db } = setup('secret');
    seedPlayer(db, 'old', 'crystal', NOW - 10 * DAY, NOW - 10 * DAY);
    seedPlayer(db, 'fresh', 'vortex', NOW - 2 * DAY, NOW - 60_000);
    const res = await request(app)
      .get(`/api/admin/snapshot?since=${NOW - 3600_000}&until=${NOW}`)
      .set('Authorization', 'Bearer secret');
    expect(res.body.players.map((player: { id: string }) => player.id)).toEqual(['fresh']);
    expect(res.body.until).toBe(NOW);
  });

  it('некорректные числа отвечают 400, а не 500', async () => {
    const { app } = setup('secret');
    for (const query of ['limit=1.5', 'offset=1.5', 'since=abc', 'until=abc']) {
      const res = await request(app).get(`/api/admin/snapshot?${query}`).set('Authorization', 'Bearer secret');
      expect(res.status, query).toBe(400);
    }
  });

  it('сводные выборы идут по индексу, а не сканируют таблицы', () => {
    const db = openDb(':memory:');
    const sql = buildSnapshotSql('energy_at > ? AND energy_at <= ?');
    const params: Record<string, unknown[]> = {
      oreByLevel: [0, NOW],
      rareOre: [0, NOW],
      structures: [0, NOW],
      enhancers: [0, NOW],
      weapons: [0, NOW],
      sessions: [0, 0, NOW]
    };
    for (const key of Object.keys(params)) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql[key as keyof typeof sql]}`).all(...params[key]) as { detail: string }[];
      const details = plan.map((row) => row.detail).join(' | ');
      expect(details, key).not.toContain('SCAN');
    }
  });
});
