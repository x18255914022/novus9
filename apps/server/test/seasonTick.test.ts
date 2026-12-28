import { describe, expect, it } from 'vitest';
import { SEASON_MAX_DAYS } from '@novus/shared';
import { nextChipWarAt } from '../src/chipwar';
import { openDb, type Db } from '../src/db';
import { addToPot } from '../src/factions';
import { readSeason, start } from '../src/season';
import { runSeasonTick } from '../src/seasonTick';

const DAY = 24 * 3600 * 1000;

describe('тик сезона', () => {
  it('рассылает chipwar при ЧВ и завершении сезона, но молчит на пустом тике', () => {
    const db = openDb(':memory:');
    const startedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    start(db, startedAt);
    const messages: unknown[] = [];
    const errors: unknown[] = [];
    const broadcast = (message: unknown): void => {
      messages.push(message);
    };
    const onError = (error: unknown): void => {
      errors.push(error);
    };

    // До первой ЧВ сезон ещё pending: тик молчит.
    runSeasonTick(db, startedAt + 1000, broadcast, onError);
    expect(messages).toEqual([]);

    // Первая ЧВ начинает сезон и рассылает рейтинг.
    const first = nextChipWarAt(startedAt);
    runSeasonTick(db, first, broadcast, onError);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'chipwar', ranking: expect.any(Array) });

    // Тик между ЧВ ничего не рассылает.
    runSeasonTick(db, first + 1000, broadcast, onError);
    expect(messages).toHaveLength(1);

    // Дедлайн сезона закрывает его: тик снова рассылает сообщение.
    runSeasonTick(db, first + SEASON_MAX_DAYS * DAY, broadcast, onError);
    expect(messages).toHaveLength(2);
    expect(readSeason(db).state).toBe('ended');

    // Ошибка внутри тика не всплывает и уходит в onError.
    const broken = {
      prepare() {
        throw new Error('db down');
      }
    } as unknown as Db;
    runSeasonTick(broken, first + SEASON_MAX_DAYS * DAY + 1000, broadcast, onError);
    expect(errors).toHaveLength(1);
    expect(messages).toHaveLength(2);
  });

  it('на закрывающей субботней ЧВ рассылает победителя микросезона', () => {
    const db = openDb(':memory:');
    const startedAt = Date.UTC(2026, 0, 3, 12, 0, 0); // суббота
    start(db, startedAt);
    addToPot(db, 'crystal', 50);
    const messages: any[] = [];
    runSeasonTick(db, nextChipWarAt(startedAt), (message) => messages.push(message));
    expect(messages).toHaveLength(1);
    expect(messages[0].microSeason).toMatchObject({ winner: 'crystal', gains: { crystal: 50, vortex: 0, shadow: 0 } });
  });
});
