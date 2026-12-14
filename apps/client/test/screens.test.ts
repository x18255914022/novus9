import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DRILL_LEVEL, PROCESS_BATCH, TELEPORT_MAX_SEND, createPlayerState, type PlayerState } from '@novus/shared';

const { requests } = vi.hoisted(() => ({ requests: [] as string[] }));

vi.mock('../src/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api')>();
  return {
    ...actual,
    request: vi.fn(async (_method: string, path: string) => {
      requests.push(path);
      if (path === '/api/faction') {
        return {
          factions: [
            { id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 },
            { id: 'vortex', pot: 0, seasonScore: 0, drill5Count: 0 },
            { id: 'shadow', pot: 0, seasonScore: 0, drill5Count: 0 }
          ],
          ranking: []
        };
      }
      if (path === '/api/season') return { season: { state: 'pending' }, nextChipWarAt: Date.now() + 3_600_000, depositOpen: false };
      throw new actual.ApiError(404, { error: 'unexpected' });
    })
  };
});

import { ApiError } from '../src/api';
import { store } from '../src/store';
import { errorText } from '../src/ui/format';
import { html, renderScreen } from '../src/ui/screens';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return { ...createPlayerState('p1', 'Тест', 'crystal', Date.now()), ...overrides };
}

/** Заглушка корня экрана: разметки нет, обработчикам нечего привязывать. */
function fakeRoot(): HTMLElement {
  return { dataset: {}, innerHTML: '', querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
}

beforeEach(() => {
  requests.length = 0;
});

describe('экраны', () => {
  it('до первой ЧВ на экране Высадки нет жетона', () => {
    const markup = html(player(), 'desant', { seasonState: 'pending', nextChipWarAt: Date.now() + 1000 });
    expect(markup).not.toContain('desant-token');
    expect(markup).toContain('Сезон начнётся с первой чип-войны');
  });

  it('до первой ЧВ экран Высадки не запрашивает жетон', async () => {
    store.setPlayer(player());
    await renderScreen('desant', fakeRoot());
    expect(requests).toContain('/api/faction');
    expect(requests).not.toContain('/api/desant');
  });

  it('пока в рейтинге нет мест, профиль не показывает место', () => {
    const markup = html(player(), 'profile', { factions: [{ id: 'crystal', pot: 10, seasonScore: 0, drill5Count: 0 }], ranking: [] });
    expect(markup).not.toContain('место');
    expect(markup).toContain(`буров ${MAX_DRILL_LEVEL} ур.`);
  });

  it('кнопка улучшения неактивна без руды и при максимуме', () => {
    expect(html(player(), 'base', { depositOpen: false })).toContain('data-upgrade="storage" disabled');
    const rich = player({ stock: { '1:black': 100 } });
    expect(html(rich, 'base', { depositOpen: false })).not.toContain('data-upgrade="storage" disabled');
    const maxed = player({ structures: { storage: 5, reactor: 1, comm: 1, teleport: 1 } });
    const markup = html(maxed, 'base', { depositOpen: false });
    expect(markup).toContain('data-upgrade="storage" disabled');
    expect(markup).toContain('максимум');
  });

  it('подписи берут числа из конфига', () => {
    const markup = html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: true });
    expect(markup).toContain(`Переработать ${PROCESS_BATCH}`);
    expect(markup).toContain(`Отправить до ${TELEPORT_MAX_SEND[1]} руды`);
  });

  it('сдача недоступна вне окна и с пустым хранилищем', () => {
    expect(html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: false })).toContain('data-action="send" disabled');
    expect(html(player(), 'base', { depositOpen: true })).toContain('data-action="send" disabled');
    expect(html(player({ stock: { '1:red': 10 } }), 'base', { depositOpen: true })).not.toContain('data-action="send" disabled');
  });

  it('имя игрока не ломает разметку', () => {
    const markup = html(player({ name: '<b>Вася</b>' }), 'profile', { factions: [], ranking: [] });
    expect(markup).toContain('&lt;b&gt;Вася&lt;/b&gt;');
    expect(markup).not.toContain('<b>Вася</b>');
  });

  it('без свободного слота «Надеть» неактивна', () => {
    const full = player({
      drill: 1,
      enhancers: [
        { id: 'e1', type: 'might', level: 1, slot: 0 },
        { id: 'e2', type: 'flow', level: 1, slot: null }
      ]
    });
    expect(html(full, 'drill', {})).toContain('data-equip="e2" disabled');
    const free = player({ drill: 1, enhancers: [{ id: 'e2', type: 'flow', level: 1, slot: null }] });
    expect(html(free, 'drill', {})).not.toContain('data-equip="e2" disabled');
  });

  it('текст отказа понятен игроку', () => {
    expect(errorText(new ApiError(403, { error: 'deposit window closed' }))).toContain('Окно сдачи закрыто');
    expect(errorText(new ApiError(400, { error: 'invalid action' }))).toContain('Не хватает ресурсов');
    expect(errorText(new TypeError('network'))).toContain('соединение');
  });
});
