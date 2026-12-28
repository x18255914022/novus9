import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { basicAuth, safeEqual } from '../server/auth';

function setup() {
  const app = express();
  app.get('/secret', basicAuth('admin', 'pass'), (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('HTTP Basic', () => {
  it('без заголовка отвечает 401', async () => {
    expect((await request(setup()).get('/secret')).status).toBe(401);
  });

  it('с неверным паролем отвечает 401', async () => {
    expect((await request(setup()).get('/secret').auth('admin', 'wrong')).status).toBe(401);
  });

  it('с неверным логином отвечает 401', async () => {
    expect((await request(setup()).get('/secret').auth('root', 'pass')).status).toBe(401);
  });

  it('с верным паролем пропускает запрос', async () => {
    const res = await request(setup()).get('/secret').auth('admin', 'pass');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('сравнение строк корректно при разной длине', () => {
    expect(safeEqual('a', 'a')).toBe(true);
    expect(safeEqual('a', 'b')).toBe(false);
    expect(safeEqual('', 'x')).toBe(false);
  });

  it('с незаданным паролем отвечает 503, а не пускает с пустым паролем', async () => {
    const app = express();
    app.get('/secret', basicAuth('admin', ''), (_req, res) => {
      res.json({ ok: true });
    });
    const res = await request(app).get('/secret').auth('admin', '');
    expect(res.status).toBe(503);
  });

  it('мусорный base64 и payload без двоеточия отвечают 401', async () => {
    const res1 = await request(setup()).get('/secret').set('Authorization', 'Basic ###');
    expect(res1.status).toBe(401);
    const res2 = await request(setup())
      .get('/secret')
      .set('Authorization', `Basic ${Buffer.from('admin').toString('base64')}`);
    expect(res2.status).toBe(401);
  });

  it('чужая схема авторизации отвечает 401', async () => {
    const res = await request(setup()).get('/secret').set('Authorization', 'Bearer secret');
    expect(res.status).toBe(401);
  });
});
