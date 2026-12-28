import { describe, expect, it } from 'vitest';
import { SEASON_MAX_DAYS } from '@novus/shared';
import { nextChipWarAt } from '../src/chipwar';
import type { CompetitionService } from '../src/game/competition-service';
import { runSeasonTick, type ChipWarMessage } from '../src/seasonTick';
import { buildTestApp } from './helpers/app';

const DAY = 24 * 3600 * 1000;

describe('тик сезона', () => {
  it('рассылает chipwar при ЧВ и завершении сезона, но молчит на пустом тике', async () => {
    const startedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    const t = buildTestApp({ clock: startedAt });
    await t.competition.start(startedAt);
    const messages: unknown[] = [];
    const errors: unknown[] = [];
    const broadcast = (message: unknown): void => {
      messages.push(message);
    };
    const onError = (error: unknown): void => {
      errors.push(error);
    };

    // До первой ЧВ сезон ещё pending: тик молчит.
    await runSeasonTick(t.competition, startedAt + 1000, broadcast, onError);
    expect(messages).toEqual([]);

    // Первая ЧВ начинает сезон и рассылает рейтинг.
    const first = nextChipWarAt(startedAt);
    await runSeasonTick(t.competition, first, broadcast, onError);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'chipwar', ranking: expect.any(Array) });

    // Тик между ЧВ ничего не рассылает.
    await runSeasonTick(t.competition, first + 1000, broadcast, onError);
    expect(messages).toHaveLength(1);

    // Дедлайн сезона закрывает его: тик снова рассылает сообщение.
    await runSeasonTick(t.competition, first + SEASON_MAX_DAYS * DAY, broadcast, onError);
    expect(messages).toHaveLength(2);
    expect((await t.competition.season()).state).toBe('ended');

    // Ошибка внутри тика не всплывает и уходит в onError.
    const broken = {
      runChipWar: async () => {
        throw new Error('db down');
      }
    } as unknown as CompetitionService;
    await runSeasonTick(broken, first + SEASON_MAX_DAYS * DAY + 1000, broadcast, onError);
    expect(errors).toHaveLength(1);
    expect(messages).toHaveLength(2);
  });

  it('на закрывающей субботней ЧВ рассылает победителя микросезона', async () => {
    const startedAt = Date.UTC(2026, 0, 3, 12, 0, 0); // суббота
    const t = buildTestApp({ clock: startedAt });
    await t.competition.start(startedAt);
    t.backend.factions.get('crystal')!.pot += 50;
    const messages: ChipWarMessage[] = [];
    await runSeasonTick(t.competition, nextChipWarAt(startedAt), (message) => messages.push(message));
    expect(messages).toHaveLength(1);
    expect(messages[0].microSeason).toMatchObject({ winner: 'crystal', gains: { crystal: 50, vortex: 0, shadow: 0 } });
  });
});
